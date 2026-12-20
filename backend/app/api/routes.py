"""Versioned FastAPI routes for RecoverAI."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.agents.recovery_agent import run_recovery_agent
from app.core.security import (
    create_access_token,
    enforce_rate_limit,
    get_current_user_claims,
    require_operator_role,
    verify_password,
)
from app.database.session import get_db
from app.ml.engine import get_evaluation_metrics, predict_recovery, train_and_evaluate_models
from app.models.entities import (
    AgentExecutionLog,
    AuditLog,
    Customer,
    MLModelPrediction,
    Notification,
    Payment,
    RecoveryCase,
    SystemSetting,
    User,
)
from app.schemas.common import (
    AgentAnalyzeRequest,
    AgentLogOut,
    AuditLogOut,
    CustomerOut,
    FailurePolicyOut,
    LoginRequest,
    LoginResponse,
    MLModelPredictionRecordOut,
    MLPredictionOut,
    MLPredictionRequest,
    NotificationGenerateRequest,
    NotificationOut,
    PaymentCreateRequest,
    PaymentDetailOut,
    PaymentGenerateRequest,
    PaymentOut,
    RecoveryApprovalRequest,
    RecoveryCaseDetailOut,
    RecoveryCaseOut,
    SettingsUpdateRequest,
    UserOut,
)
from app.services.analytics_service import get_dashboard_analytics
from app.services.audit_service import get_setting_bool, get_setting_int, record_audit_event
from app.services.failure_classifier import classify_failure, list_failure_policies
from app.services.notification_service import generate_and_record_notification
from app.services.payment_service import create_payment, generate_sample_payments, list_payments
from app.services.recovery_service import approve_or_reject_recovery_case, list_recovery_cases

router = APIRouter(prefix="/api/v1")


def _serialize_payment(payment: Payment) -> PaymentOut:
    return PaymentOut(
        id=payment.id,
        transaction_id=payment.transaction_id,
        customer_id=payment.customer_id,
        customer_ref=payment.customer.customer_ref if payment.customer else None,
        customer_name=payment.customer.full_name if payment.customer else None,
        amount=payment.amount,
        currency=payment.currency,
        payment_method=payment.payment_method,
        payment_method_label=payment.payment_method_label,
        payment_type=payment.payment_type,
        status=payment.status,
        failure_category=payment.failure_category,
        failure_reason=payment.failure_reason,
        gateway_reference=payment.gateway_reference,
        recovery_case_id=payment.recovery_case.case_id if payment.recovery_case else None,
        recovery_status=payment.recovery_case.status if payment.recovery_case else None,
        status_history=payment.status_history or [],
        created_at=payment.created_at,
        updated_at=payment.updated_at,
    )


def _serialize_case(case: RecoveryCase) -> RecoveryCaseOut:
    return RecoveryCaseOut(
        id=case.id,
        case_id=case.case_id,
        payment_id=case.payment_id,
        transaction_id=case.payment.transaction_id if case.payment else None,
        customer_id=case.customer_id,
        customer_ref=case.customer.customer_ref if case.customer else None,
        customer_name=case.customer.full_name if case.customer else None,
        original_amount=case.original_amount,
        failure_category=case.failure_category,
        ml_probability=case.ml_probability,
        risk_category=case.risk_category,
        recommended_strategy=case.recommended_strategy,
        status=case.status,
        attempts_count=case.attempts_count,
        max_retries=case.max_retries,
        eligible_for_auto_retry=case.eligible_for_auto_retry,
        next_retry_at=case.next_retry_at,
        last_action_at=case.last_action_at,
        resolution_notes=case.resolution_notes,
        created_at=case.created_at,
        updated_at=case.updated_at,
    )


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> Dict[str, Any]:
    simulated = get_setting_bool(db, "simulated_payment_mode", True)
    return {
        "status": "ok",
        "service": "RevivePay API",
        "mode": "simulated" if simulated else "adapter_stub",
        "simulated_payment_mode": simulated,
    }


@router.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    token = create_access_token({"sub": user.email, "user_id": user.id, "role": user.role})
    return LoginResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/auth/demo-login", response_model=LoginResponse)
def demo_login(
    role: str = Query(default="operator", pattern="^(admin|operator|viewer)$"),
    db: Session = Depends(get_db),
) -> LoginResponse:
    user = db.query(User).filter(User.role == role, User.is_active.is_(True)).first()
    if user is None:
        raise HTTPException(status_code=404, detail="Demo user not available")
    token = create_access_token({"sub": user.email, "user_id": user.id, "role": user.role})
    return LoginResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/auth/me", response_model=UserOut)
def get_me(
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: Session = Depends(get_db),
) -> UserOut:
    user = db.query(User).filter(User.email == claims.get("sub")).first()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return UserOut.model_validate(user)


@router.get("/customers", response_model=List[CustomerOut])
def get_customers(db: Session = Depends(get_db)) -> List[CustomerOut]:
    rows = db.query(Customer).order_by(Customer.id.asc()).all()
    return [CustomerOut.model_validate(r) for r in rows]


@router.get("/payments", response_model=List[PaymentOut])
def get_payments(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    payment_method: Optional[str] = Query(default=None),
    failure_category: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[PaymentOut]:
    rows = list_payments(
        db,
        status=status_filter,
        payment_method=payment_method,
        failure_category=failure_category,
        search=search,
        limit=limit,
    )
    return [_serialize_payment(p) for p in rows]


@router.post("/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
def create_new_payment(
    request: Request,
    payload: PaymentCreateRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> PaymentOut:
    enforce_rate_limit(request, scope="create_payment")
    customer = None
    if payload.customer_ref:
        customer = db.query(Customer).filter(Customer.customer_ref == payload.customer_ref.strip()).first()
        if customer is None:
            raise HTTPException(
                status_code=404,
                detail=f"Customer '{payload.customer_ref}' not found",
            )
    else:
        customer = db.query(Customer).order_by(Customer.id.asc()).first()
    if customer is None:
        raise HTTPException(status_code=400, detail="No customers available")

    try:
        payment, _ = create_payment(
            db,
            customer=customer,
            amount=payload.amount,
            currency=payload.currency,
            payment_method=payload.payment_method,
            payment_method_label=payload.payment_method_label,
            payment_type=payload.payment_type,
            simulated_outcome=payload.simulated_outcome,
            failure_category=payload.failure_category,
            actor=str(claims.get("sub", "operator")),
        )
    except (RuntimeError, NotImplementedError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _serialize_payment(payment)


@router.post("/payments/generate", response_model=List[PaymentOut], status_code=status.HTTP_201_CREATED)
def generate_payments(
    request: Request,
    payload: PaymentGenerateRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> List[PaymentOut]:
    enforce_rate_limit(request, scope="generate_payments")
    created = generate_sample_payments(
        db,
        count=payload.count,
        failure_ratio=payload.failure_ratio,
        actor=str(claims.get("sub", "operator")),
    )
    return [_serialize_payment(p) for p in created]


@router.get("/payments/{transaction_id}", response_model=PaymentDetailOut)
def get_payment_detail(transaction_id: str, db: Session = Depends(get_db)) -> PaymentDetailOut:
    payment = db.query(Payment).filter(Payment.transaction_id == transaction_id).first()
    if payment is None:
        raise HTTPException(status_code=404, detail="Transaction not found")
    base = _serialize_payment(payment)
    return PaymentDetailOut(
        **base.model_dump(),
        customer=CustomerOut.model_validate(payment.customer) if payment.customer else None,
        attempts=payment.attempts,
    )


@router.get("/failures/policies", response_model=List[FailurePolicyOut])
def get_failure_policies() -> List[FailurePolicyOut]:
    return [FailurePolicyOut(**p.__dict__) for p in list_failure_policies()]


@router.post("/failures/classify", response_model=FailurePolicyOut)
def classify_failure_endpoint(
    failure_category: Optional[str] = Query(default=None),
    failure_reason: Optional[str] = Query(default=None),
) -> FailurePolicyOut:
    policy = classify_failure(failure_category=failure_category, failure_reason=failure_reason)
    return FailurePolicyOut(**policy.__dict__)


@router.post("/ml/predict", response_model=MLPredictionOut)
def run_ml_prediction(payload: MLPredictionRequest, db: Session = Depends(get_db)) -> MLPredictionOut:
    max_retries = get_setting_int(db, "max_retries", 3)
    high_value_threshold = get_setting_int(db, "high_value_approval_threshold", 50000)
    res = predict_recovery(
        transaction_amount=payload.transaction_amount,
        payment_method=payload.payment_method,
        failure_category=payload.failure_category,
        previous_attempts=payload.previous_attempts,
        hours_since_last_attempt=payload.hours_since_last_attempt,
        transaction_hour=payload.transaction_hour,
        customer_success_rate=payload.customer_success_rate,
        past_recoveries=payload.past_recoveries,
        model_name=payload.model_name,
        max_retries=max_retries,
        high_value_threshold=high_value_threshold,
    )
    linked_case_id = None
    if payload.payment_id is not None:
        pay = db.query(Payment).filter(Payment.id == payload.payment_id).first()
        if pay and pay.recovery_case:
            linked_case_id = pay.recovery_case.id
    db.add(
        MLModelPrediction(
            payment_id=payload.payment_id,
            recovery_case_id=linked_case_id,
            model_name=res["model_name"],
            model_version=res["model_version"],
            input_features={
                "transaction_amount": payload.transaction_amount,
                "payment_method": payload.payment_method,
                "failure_category": payload.failure_category,
                "previous_attempts": payload.previous_attempts,
                "hours_since_last_attempt": payload.hours_since_last_attempt,
                "transaction_hour": payload.transaction_hour,
                "customer_success_rate": payload.customer_success_rate,
                "past_recoveries": payload.past_recoveries,
            },
            predicted_probability=res["predicted_probability"],
            recovery_eligible=res["recovery_eligible"],
            risk_category=res["risk_category"],
            recommended_strategy=res["recommended_strategy"],
            is_synthetic_model=True,
        )
    )
    db.commit()
    return MLPredictionOut(**res)


@router.get("/ml/predictions", response_model=List[MLModelPredictionRecordOut])
def list_ml_predictions(
    limit: int = Query(default=25, ge=1, le=200),
    db: Session = Depends(get_db),
) -> List[MLModelPredictionRecordOut]:
    rows = (
        db.query(MLModelPrediction)
        .order_by(MLModelPrediction.created_at.desc(), MLModelPrediction.id.desc())
        .limit(limit)
        .all()
    )
    return [MLModelPredictionRecordOut.model_validate(r) for r in rows]


@router.get("/ml/metrics")
def get_ml_metrics() -> Dict[str, Any]:
    return get_evaluation_metrics()


@router.post("/ml/retrain")
def retrain_ml_models(
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    report = train_and_evaluate_models()
    record_audit_event(
        db,
        actor=str(claims.get("sub", "operator")),
        event_type="ml_retrained",
        entity_type="ml_pipeline",
        entity_id="synthetic_v1",
        details={"models": list(report["models"].keys())},
    )
    db.commit()
    return report


@router.get("/recovery/cases", response_model=List[RecoveryCaseOut])
def get_recovery_cases(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    failure_category: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[RecoveryCaseOut]:
    cases = list_recovery_cases(
        db, status=status_filter, failure_category=failure_category, limit=limit
    )
    return [_serialize_case(c) for c in cases]


@router.get("/recovery/cases/{case_id}", response_model=RecoveryCaseDetailOut)
def get_recovery_case_detail(case_id: str, db: Session = Depends(get_db)) -> RecoveryCaseDetailOut:
    case = db.query(RecoveryCase).filter(RecoveryCase.case_id == case_id).first()
    if case is None:
        raise HTTPException(status_code=404, detail="Recovery case not found")
    base = _serialize_case(case)
    actions = sorted(case.actions, key=lambda a: a.created_at, reverse=True)
    logs = sorted(case.agent_logs, key=lambda l: (l.created_at, l.step_number), reverse=True)
    return RecoveryCaseDetailOut(**base.model_dump(), actions=actions, agent_logs=logs)


@router.post("/recovery/cases/{case_id}/analyze")
def analyze_recovery_case(
    request: Request,
    case_id: str,
    payload: AgentAnalyzeRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    enforce_rate_limit(request, scope="agent_analyze")
    case = db.query(RecoveryCase).filter(RecoveryCase.case_id == case_id).first()
    if case is None:
        raise HTTPException(status_code=404, detail="Recovery case not found")
    result = run_recovery_agent(
        db,
        case=case,
        auto_execute_permitted=payload.auto_execute_permitted,
        model_name=payload.model_name,
        actor=str(claims.get("sub", "operator")),
    )
    return {
        "run_id": result["run_id"],
        "case_id": result["case_id"],
        "status": result["status"],
        "ml_probability": result["ml_probability"],
        "risk_category": result["risk_category"],
        "recommended_strategy": result["recommended_strategy"],
        "steps": [AgentLogOut.model_validate(s) for s in result["steps"]],
    }


@router.post("/recovery/cases/{case_id}/decision")
def decide_recovery_case(
    request: Request,
    case_id: str,
    payload: RecoveryApprovalRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    enforce_rate_limit(request, scope="recovery_decision")
    case = db.query(RecoveryCase).filter(RecoveryCase.case_id == case_id).first()
    if case is None:
        raise HTTPException(status_code=404, detail="Recovery case not found")
    try:
        return approve_or_reject_recovery_case(
            db,
            case=case,
            decision=payload.decision,
            actor=str(claims.get("sub", "operator")),
            execute_now=payload.execute_now,
            forced_retry_outcome=payload.forced_retry_outcome,
            note=payload.note,
        )
    except (RuntimeError, NotImplementedError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/agent/logs", response_model=List[AgentLogOut])
def get_agent_logs(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[AgentLogOut]:
    rows = (
        db.query(AgentExecutionLog)
        .order_by(AgentExecutionLog.created_at.desc(), AgentExecutionLog.step_number.desc())
        .limit(limit)
        .all()
    )
    case_map = {c.id: c for c in db.query(RecoveryCase).all()}
    out: List[AgentLogOut] = []
    for r in rows:
        linked_case = case_map.get(r.recovery_case_id)
        out.append(
            AgentLogOut(
                id=r.id,
                run_id=r.run_id,
                recovery_case_id=r.recovery_case_id,
                case_id=linked_case.case_id if linked_case else None,
                transaction_id=(
                    linked_case.payment.transaction_id
                    if linked_case and linked_case.payment
                    else None
                ),
                step_number=r.step_number,
                step_name=r.step_name,
                tool_name=r.tool_name,
                input_payload=r.input_payload,
                output_payload=r.output_payload,
                reasoning=r.reasoning,
                used_llm=r.used_llm,
                status=r.status,
                created_at=r.created_at,
            )
        )
    return out


@router.get("/notifications", response_model=List[NotificationOut])
def get_notifications(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[NotificationOut]:
    rows = db.query(Notification).order_by(Notification.created_at.desc()).limit(limit).all()
    cust_map = {c.id: c for c in db.query(Customer).all()}
    pay_map = {p.id: p for p in db.query(Payment).all()}
    result: List[NotificationOut] = []
    for n in rows:
        c = cust_map.get(n.customer_id)
        p = pay_map.get(n.payment_id)
        result.append(
            NotificationOut(
                id=n.id,
                notification_id=n.notification_id,
                customer_id=n.customer_id,
                customer_ref=c.customer_ref if c else None,
                customer_name=c.full_name if c else None,
                payment_id=n.payment_id,
                transaction_id=p.transaction_id if p else None,
                recovery_case_id=n.recovery_case_id,
                channel=n.channel,
                recipient_masked=n.recipient_masked,
                subject=n.subject,
                message_body=n.message_body,
                template_name=n.template_name,
                status=n.status,
                created_at=n.created_at,
            )
        )
    return result


@router.post("/notifications/generate", response_model=NotificationOut, status_code=status.HTTP_201_CREATED)
def generate_notification(
    payload: NotificationGenerateRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> NotificationOut:
    payment = db.query(Payment).filter(Payment.id == payload.payment_id).first()
    if payment is None:
        raise HTTPException(status_code=404, detail="Payment not found")
    customer = db.query(Customer).filter(Customer.id == payment.customer_id).first()
    if customer is None:
        raise HTTPException(status_code=404, detail="Customer not found")

    notif = generate_and_record_notification(
        db,
        customer=customer,
        payment=payment,
        recovery_case=payment.recovery_case,
        channel=payload.channel,
        strategy=payload.template_type or "send_notification",
        actor=str(claims.get("sub", "operator")),
    )
    db.commit()
    db.refresh(notif)
    return NotificationOut(
        id=notif.id,
        notification_id=notif.notification_id,
        customer_id=notif.customer_id,
        customer_ref=customer.customer_ref,
        customer_name=customer.full_name,
        payment_id=notif.payment_id,
        transaction_id=payment.transaction_id,
        recovery_case_id=notif.recovery_case_id,
        channel=notif.channel,
        recipient_masked=notif.recipient_masked,
        subject=notif.subject,
        message_body=notif.message_body,
        template_name=notif.template_name,
        status=notif.status,
        created_at=notif.created_at,
    )


@router.get("/analytics/dashboard")
def analytics_dashboard(
    days: Optional[int] = Query(default=None, ge=1, le=365),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    return get_dashboard_analytics(db, days=days)


@router.get("/audit-logs", response_model=List[AuditLogOut])
def get_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[AuditLogOut]:
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).all()
    return [AuditLogOut.model_validate(r) for r in rows]


@router.get("/settings")
def get_system_settings(db: Session = Depends(get_db)) -> List[Dict[str, str]]:
    rows = db.query(SystemSetting).order_by(SystemSetting.key.asc()).all()
    return [{"key": r.key, "value": r.value, "description": r.description} for r in rows]


@router.put("/settings")
def update_system_settings(
    payload: SettingsUpdateRequest,
    claims: Dict[str, Any] = Depends(require_operator_role),
    db: Session = Depends(get_db),
) -> List[Dict[str, str]]:
    allowed_keys = {
        "max_retries",
        "retry_cooldown_minutes",
        "auto_retry_enabled",
        "simulated_payment_mode",
        "high_value_approval_threshold",
        "active_ml_model",
    }
    int_bounds = {
        "max_retries": (1, 10),
        "retry_cooldown_minutes": (1, 1440),
        "high_value_approval_threshold": (100, 10_000_000),
    }
    bool_keys = {"auto_retry_enabled", "simulated_payment_mode"}
    for item in payload.updates:
        if item.key not in allowed_keys:
            raise HTTPException(status_code=400, detail=f"Unsupported setting key: {item.key}")
        val = item.value.strip().lower() if item.key in bool_keys or item.key == "active_ml_model" else item.value.strip()
        if item.key in int_bounds:
            lo, hi = int_bounds[item.key]
            try:
                num = int(val)
            except ValueError:
                raise HTTPException(status_code=400, detail=f"Setting '{item.key}' must be an integer.")
            if not (lo <= num <= hi):
                raise HTTPException(
                    status_code=400,
                    detail=f"Setting '{item.key}' must be between {lo} and {hi}.",
                )
            val = str(num)
        elif item.key in bool_keys:
            if val not in ("true", "false"):
                raise HTTPException(
                    status_code=400,
                    detail=f"Setting '{item.key}' must be 'true' or 'false'.",
                )
        elif item.key == "active_ml_model":
            if val not in ("logistic_regression", "random_forest"):
                raise HTTPException(
                    status_code=400,
                    detail="active_ml_model must be 'logistic_regression' or 'random_forest'.",
                )

        row = db.query(SystemSetting).filter(SystemSetting.key == item.key).first()
        if row:
            row.value = val

    record_audit_event(
        db,
        actor=str(claims.get("sub", "operator")),
        event_type="settings_updated",
        entity_type="system_settings",
        entity_id="global",
        details={"updates": [u.model_dump() for u in payload.updates]},
    )
    db.commit()
    rows = db.query(SystemSetting).order_by(SystemSetting.key.asc()).all()
    return [{"key": r.key, "value": r.value, "description": r.description} for r in rows]
