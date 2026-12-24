"""Comprehensive test suite for RecoverAI backend modules and APIs."""

from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.security import rate_limiter
from app.database.seed import seed_demo_data
from app.database.session import Base, get_db
from app.main import create_app
from app.ml.engine import get_evaluation_metrics, predict_recovery
from app.models.entities import Customer, RecoveryCase
from app.services.failure_classifier import check_retry_eligibility, classify_failure
from app.services.notification_service import generate_and_record_notification


@pytest.fixture()
def test_client(tmp_path):
    """Create an isolated SQLite DB and FastAPI TestClient per test."""
    db_file = tmp_path / "test_recoverai.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    seed_db = TestingSessionLocal()
    try:
        seed_demo_data(seed_db)
    finally:
        seed_db.close()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    rate_limiter.reset()
    app = create_app()
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, TestingSessionLocal


def _get_token(client: TestClient, role: str = "operator") -> str:
    resp = client.post(f"/api/v1/auth/demo-login?role={role}")
    assert resp.status_code == 200
    return resp.json()["access_token"]


def test_payment_creation_and_failure_case(test_client):
    client, _ = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1001",
            "amount": 999.0,
            "payment_method": "upi",
            "payment_type": "subscription",
            "simulated_outcome": "failed",
            "failure_category": "network_timeout",
        },
        headers=headers,
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "failed"
    assert data["failure_category"] == "network_timeout"
    assert len(data["status_history"]) == 1

    detail = client.get(f"/api/v1/payments/{data['transaction_id']}")
    assert detail.status_code == 200
    detail_json = detail.json()
    assert detail_json["recovery_case_id"] is not None
    assert len(detail_json["attempts"]) == 1


def test_failure_classification_and_eligibility():
    soft = classify_failure(failure_reason="Upstream bank server returned 503 unreachable")
    assert soft.category == "bank_server_unavailable"
    assert soft.auto_retry_eligible is True

    hard = classify_failure(failure_category="card_decline")
    assert hard.severity == "hard"
    assert hard.auto_retry_eligible is False

    elig_soft = check_retry_eligibility(
        failure_category="network_timeout", attempts_count=1, max_retries=3, amount=999.0
    )
    assert elig_soft["eligible"] is True
    assert elig_soft["auto_retry_allowed"] is True

    elig_limit = check_retry_eligibility(
        failure_category="network_timeout", attempts_count=3, max_retries=3, amount=999.0
    )
    assert elig_limit["eligible"] is False
    assert "limit" in str(elig_limit["reason"]).lower()


def test_ml_prediction_and_evaluation_metrics():
    metrics = get_evaluation_metrics()
    assert metrics["dataset"]["is_synthetic"] is True
    for model_key in ("logistic_regression", "random_forest"):
        m = metrics["models"][model_key]
        assert 0.5 <= m["roc_auc"] <= 1.0
        assert len(m["confusion_matrix"]) == 2
        assert len(m["confusion_matrix"][0]) == 2

    pred = predict_recovery(
        transaction_amount=999.0,
        payment_method="upi",
        failure_category="network_timeout",
        previous_attempts=1,
        hours_since_last_attempt=0.5,
        transaction_hour=14,
        customer_success_rate=0.88,
        past_recoveries=2,
        model_name="random_forest",
    )
    assert 0.0 < pred["predicted_probability"] < 1.0
    assert pred["is_synthetic_model"] is True
    assert pred["recovery_eligible"] is True


def test_agent_execution_and_recovery_success_and_idempotency(test_client):
    client, _ = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    # Create a failed payment eligible for recovery
    pay_resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1001",
            "amount": 999.0,
            "payment_method": "upi",
            "payment_type": "subscription",
            "simulated_outcome": "failed",
            "failure_category": "network_timeout",
        },
        headers=headers,
    )
    tx_id = pay_resp.json()["transaction_id"]
    case_id = client.get(f"/api/v1/payments/{tx_id}").json()["recovery_case_id"]

    # Run 6-step agent analysis
    agent_resp = client.post(
        f"/api/v1/recovery/cases/{case_id}/analyze",
        json={"auto_execute_permitted": False, "model_name": "random_forest"},
        headers=headers,
    )
    assert agent_resp.status_code == 200
    agent_data = agent_resp.json()
    assert len(agent_data["steps"]) == 6
    assert [s["step_name"] for s in agent_data["steps"]] == [
        "detection",
        "failure_analysis",
        "ml_prediction",
        "recovery_decision",
        "action_execution",
        "outcome_tracking",
    ]

    # Approve and simulate successful recovery
    dec_resp = client.post(
        f"/api/v1/recovery/cases/{case_id}/decision",
        json={"decision": "approve", "execute_now": True, "forced_retry_outcome": "success"},
        headers=headers,
    )
    assert dec_resp.status_code == 200
    assert dec_resp.json()["status"] == "recovered"

    # Attempt duplicate approval -> idempotency prevents duplicate retry
    dup_resp = client.post(
        f"/api/v1/recovery/cases/{case_id}/decision",
        json={"decision": "approve", "execute_now": True, "forced_retry_outcome": "success"},
        headers=headers,
    )
    assert dup_resp.status_code == 200
    assert dup_resp.json()["duplicate_prevented"] is True


def test_unsuccessful_recovery_and_retry_limit_stop(test_client):
    client, SessionLocal = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    pay_resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1002",
            "amount": 2500.0,
            "payment_method": "card",
            "payment_type": "checkout",
            "simulated_outcome": "failed",
            "failure_category": "temporary_gateway_failure",
        },
        headers=headers,
    )
    tx_id = pay_resp.json()["transaction_id"]
    case_id = client.get(f"/api/v1/payments/{tx_id}").json()["recovery_case_id"]

    # Simulate 3 failed retries to trigger retry limit stop
    for _ in range(3):
        res = client.post(
            f"/api/v1/recovery/cases/{case_id}/decision",
            json={"decision": "approve", "execute_now": True, "forced_retry_outcome": "failed"},
            headers=headers,
        )
        assert res.status_code == 200

    db = SessionLocal()
    try:
        case = db.query(RecoveryCase).filter(RecoveryCase.case_id == case_id).first()
        assert case.attempts_count == 3
        assert case.status == "stopped"
    finally:
        db.close()


def test_notification_generation_and_consent(test_client):
    client, SessionLocal = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    # CUST-1006 has consent_email=False, consent_sms=True in seed
    pay_resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1006",
            "amount": 999.0,
            "payment_method": "wallet",
            "payment_type": "subscription",
            "simulated_outcome": "failed",
            "failure_category": "expired_payment_session",
        },
        headers=headers,
    )
    payment_id = pay_resp.json()["id"]

    blocked = client.post(
        "/api/v1/notifications/generate",
        json={"payment_id": payment_id, "channel": "email"},
        headers=headers,
    )
    assert blocked.status_code == 201
    assert blocked.json()["status"] == "blocked_no_consent"

    allowed = client.post(
        "/api/v1/notifications/generate",
        json={"payment_id": payment_id, "channel": "sms"},
        headers=headers,
    )
    assert allowed.status_code == 201
    assert allowed.json()["status"] == "simulated_sent"
    assert "999" in allowed.json()["message_body"]


def test_api_error_handling_and_rbac(test_client):
    client, _ = test_client

    # Missing auth on write endpoint -> 401
    unauth = client.post("/api/v1/payments/generate", json={"count": 2, "failure_ratio": 0.5})
    assert unauth.status_code == 401

    # Viewer role cannot execute sensitive payment/recovery writes -> 403
    viewer_token = _get_token(client, "viewer")
    forbidden = client.post(
        "/api/v1/payments/generate",
        json={"count": 2, "failure_ratio": 0.5},
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert forbidden.status_code == 403

    # Non-existent transaction -> 404
    missing = client.get("/api/v1/payments/TXN-DOES-NOT-EXIST")
    assert missing.status_code == 404

    # Invalid amount -> 422
    op_token = _get_token(client, "operator")
    bad_payload = client.post(
        "/api/v1/payments",
        json={"amount": -50, "payment_method": "upi"},
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert bad_payload.status_code == 422

    # Unknown customer_ref -> 404 (no silent fallback)
    bad_cust = client.post(
        "/api/v1/payments",
        json={"customer_ref": "CUST-9999", "amount": 500, "payment_method": "upi"},
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert bad_cust.status_code == 404


def test_normal_payment_and_manual_verification_hard_decline(test_client):
    client, _ = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    # Scenario A: Normal successful payment creates no recovery case
    ok_pay = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1001",
            "amount": 1499.0,
            "payment_method": "upi",
            "payment_type": "subscription",
            "simulated_outcome": "success",
        },
        headers=headers,
    )
    assert ok_pay.status_code == 201
    assert ok_pay.json()["status"] == "success"
    assert ok_pay.json()["recovery_case_id"] is None

    # Scenario J: Hard card_decline routes to manual_review
    hard_pay = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1002",
            "amount": 12000.0,
            "payment_method": "card",
            "payment_type": "one_time",
            "simulated_outcome": "failed",
            "failure_category": "card_decline",
        },
        headers=headers,
    )
    assert hard_pay.status_code == 201
    case_id = hard_pay.json()["recovery_case_id"]
    analyze = client.post(
        f"/api/v1/recovery/cases/{case_id}/analyze",
        json={"auto_execute_permitted": True},
        headers=headers,
    )
    assert analyze.status_code == 200
    assert analyze.json()["status"] == "manual_review"
    assert analyze.json()["recommended_strategy"] == "manual_verification"


def test_agent_sms_fallback_and_standalone_ml_prediction_logging(test_client):
    client, _ = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    # CUST-1006 has consent_email=False, consent_sms=True -> agent should fall back to SMS
    pay_resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1006",
            "amount": 1999.0,
            "payment_method": "wallet",
            "payment_type": "subscription",
            "simulated_outcome": "failed",
            "failure_category": "expired_payment_session",
        },
        headers=headers,
    )
    case_id = pay_resp.json()["recovery_case_id"]
    analyze = client.post(
        f"/api/v1/recovery/cases/{case_id}/analyze",
        json={"auto_execute_permitted": False},
        headers=headers,
    )
    assert analyze.status_code == 200
    step5 = next(s for s in analyze.json()["steps"] if s["step_name"] == "action_execution")
    assert step5["output_payload"]["channel"] == "sms"
    assert step5["output_payload"]["status"] == "simulated_sent"

    # Standalone ML prediction persists to MLModelPrediction table
    before_count = len(client.get("/api/v1/ml/predictions").json())
    pred_resp = client.post(
        "/api/v1/ml/predict",
        json={
            "payment_id": pay_resp.json()["id"],
            "transaction_amount": 1999.0,
            "payment_method": "wallet",
            "failure_category": "expired_payment_session",
            "previous_attempts": 1,
            "hours_since_last_attempt": 0.5,
            "transaction_hour": 14,
            "customer_success_rate": 0.63,
            "past_recoveries": 1,
            "model_name": "random_forest",
        },
    )
    assert pred_resp.status_code == 200
    after_preds = client.get("/api/v1/ml/predictions").json()
    assert len(after_preds) == before_count + 1


def test_dynamic_settings_validation_and_gateway_guard(test_client):
    client, _ = test_client
    token = _get_token(client, "admin")
    headers = {"Authorization": f"Bearer {token}"}

    # Invalid settings rejected
    bad_int = client.put(
        "/api/v1/settings",
        json={"updates": [{"key": "max_retries", "value": "not-a-number"}]},
        headers=headers,
    )
    assert bad_int.status_code == 400

    bad_bool = client.put(
        "/api/v1/settings",
        json={"updates": [{"key": "auto_retry_enabled", "value": "maybe"}]},
        headers=headers,
    )
    assert bad_bool.status_code == 400

    # Lowering high_value_approval_threshold to 1000 affects ML eligibility policy
    ok_thresh = client.put(
        "/api/v1/settings",
        json={"updates": [{"key": "high_value_approval_threshold", "value": "1000"}]},
        headers=headers,
    )
    assert ok_thresh.status_code == 200
    pred = client.post(
        "/api/v1/ml/predict",
        json={
            "transaction_amount": 2500.0,
            "payment_method": "upi",
            "failure_category": "network_timeout",
            "previous_attempts": 0,
            "hours_since_last_attempt": 0.2,
            "transaction_hour": 12,
            "customer_success_rate": 0.9,
            "past_recoveries": 2,
            "model_name": "random_forest",
        },
    )
    assert pred.status_code == 200
    assert "1,000" in pred.json()["eligibility_reason"]

    # Disabling simulated_payment_mode without Razorpay keys fails safely (no silent fake charge)
    disable_sim = client.put(
        "/api/v1/settings",
        json={"updates": [{"key": "simulated_payment_mode", "value": "false"}]},
        headers=headers,
    )
    assert disable_sim.status_code == 200
    blocked_pay = client.post(
        "/api/v1/payments",
        json={"customer_ref": "CUST-1001", "amount": 500.0, "payment_method": "upi"},
        headers=headers,
    )
    assert blocked_pay.status_code == 400


def test_scheduled_retry_and_analytics_consistency(test_client):
    client, _ = test_client
    token = _get_token(client, "operator")
    headers = {"Authorization": f"Bearer {token}"}

    # Verify seeded dataset includes unsuccessful retry scenario
    dash = client.get("/api/v1/analytics/dashboard").json()
    kpis = dash["kpis"]
    assert kpis["unsuccessful_recovery_attempts"] >= 1
    assert kpis["total_payment_volume"] > 0

    # Scenario E: auto_execute_permitted=False schedules retry with next_retry_at
    pay_resp = client.post(
        "/api/v1/payments",
        json={
            "customer_ref": "CUST-1001",
            "amount": 999.0,
            "payment_method": "upi",
            "payment_type": "subscription",
            "simulated_outcome": "failed",
            "failure_category": "network_timeout",
        },
        headers=headers,
    )
    case_id = pay_resp.json()["recovery_case_id"]
    analyze = client.post(
        f"/api/v1/recovery/cases/{case_id}/analyze",
        json={"auto_execute_permitted": False},
        headers=headers,
    )
    assert analyze.status_code == 200
    assert analyze.json()["status"] == "retry_scheduled"
    case_detail = client.get(f"/api/v1/recovery/cases/{case_id}").json()
    assert case_detail["next_retry_at"] is not None


def test_numpy_serverless_ml_fallback_and_vercel_entrypoint():
    from app.ml.engine import predict_recovery as ml_predict, train_and_evaluate_models

    report = train_and_evaluate_models(force_numpy=True)
    assert report["dataset"]["is_synthetic"] is True
    for model_key in ("logistic_regression", "random_forest"):
        m = report["models"][model_key]
        assert 0.65 <= m["roc_auc"] <= 1.0
        assert len(m["confusion_matrix"]) == 2
        assert len(m["top_features"]) > 0

    pred = ml_predict(
        transaction_amount=999.0,
        payment_method="upi",
        failure_category="network_timeout",
        previous_attempts=1,
        hours_since_last_attempt=0.5,
        transaction_hour=14,
        customer_success_rate=0.88,
        past_recoveries=2,
        model_name="random_forest",
        force_numpy=True,
    )
    assert 0.0 < pred["predicted_probability"] < 1.0
    assert pred["model_version"].endswith("-numpy")

    project_root = BACKEND_ROOT.parent
    if str(project_root) not in sys.path:
        sys.path.insert(0, str(project_root))
    from api.index import app as vercel_app

    assert vercel_app is not None
