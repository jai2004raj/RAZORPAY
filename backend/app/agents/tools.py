"""Controlled deterministic tools invoked by the RecoverAI Recovery Agent."""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import (
    Customer,
    MLModelPrediction,
    Payment,
    PaymentAttempt,
    RecoveryAction,
    RecoveryCase,
)
from app.payments.gateway import get_payment_gateway
from app.services.audit_service import (
    get_setting_bool,
    get_setting_int,
    get_setting_str,
    record_audit_event,
)
from app.services.failure_classifier import check_retry_eligibility, classify_failure
from app.services.notification_service import generate_and_record_notification
from app.ml.engine import MODEL_VERSION, predict_recovery


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def payment_analysis_tool(db: Session, *, case: RecoveryCase, payment: Payment, customer: Customer) -> Dict[str, Any]:
    """Tool 1: Inspect failure taxonomy, transaction context, and customer payment history."""
    policy = classify_failure(payment.failure_category, payment.failure_reason)
    last_attempt = (
        db.query(PaymentAttempt)
        .filter(PaymentAttempt.payment_id == payment.id)
        .order_by(PaymentAttempt.attempt_number.desc())
        .first()
    )
    hours_since = 0.25
    if last_attempt and last_attempt.created_at:
        created = last_attempt.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        hours_since = max(0.1, round((_utcnow() - created).total_seconds() / 3600.0, 2))

    return {
        "transaction_id": payment.transaction_id,
        "amount": payment.amount,
        "currency": payment.currency,
        "payment_method": payment.payment_method,
        "payment_type": payment.payment_type,
        "failure_category": policy.category,
        "failure_severity": policy.severity,
        "policy_default_strategy": policy.default_strategy,
        "customer_ref": customer.customer_ref,
        "customer_success_rate": customer.historical_success_rate,
        "past_recoveries": customer.past_recoveries,
        "hours_since_last_attempt": hours_since,
        "transaction_hour": payment.created_at.hour if payment.created_at else _utcnow().hour,
        "attempts_so_far": case.attempts_count,
    }


def recovery_prediction_tool(
    db: Session,
    *,
    case: RecoveryCase,
    payment: Payment,
    analysis: Dict[str, Any],
    model_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Tool 2: Run the ML prediction engine and persist the scored prediction."""
    chosen_model = model_name or get_setting_str(db, "active_ml_model", "random_forest")
    high_value_threshold = get_setting_int(db, "high_value_approval_threshold", 50000)
    prediction = predict_recovery(
        transaction_amount=analysis["amount"],
        payment_method=analysis["payment_method"],
        failure_category=analysis["failure_category"],
        previous_attempts=analysis["attempts_so_far"],
        hours_since_last_attempt=analysis["hours_since_last_attempt"],
        transaction_hour=analysis["transaction_hour"],
        customer_success_rate=analysis["customer_success_rate"],
        past_recoveries=analysis["past_recoveries"],
        model_name=chosen_model,
        max_retries=case.max_retries,
        high_value_threshold=high_value_threshold,
    )

    ml_row = MLModelPrediction(
        payment_id=payment.id,
        recovery_case_id=case.id,
        model_name=prediction["model_name"],
        model_version=MODEL_VERSION,
        input_features={
            "transaction_amount": analysis["amount"],
            "payment_method": analysis["payment_method"],
            "failure_category": analysis["failure_category"],
            "previous_attempts": analysis["attempts_so_far"],
            "hours_since_last_attempt": analysis["hours_since_last_attempt"],
            "transaction_hour": analysis["transaction_hour"],
            "customer_success_rate": analysis["customer_success_rate"],
            "past_recoveries": analysis["past_recoveries"],
        },
        predicted_probability=prediction["predicted_probability"],
        recovery_eligible=prediction["recovery_eligible"],
        risk_category=prediction["risk_category"],
        recommended_strategy=prediction["recommended_strategy"],
        is_synthetic_model=True,
    )
    db.add(ml_row)

    case.ml_probability = prediction["predicted_probability"]
    case.risk_category = prediction["risk_category"]
    case.recommended_strategy = prediction["recommended_strategy"]
    db.flush()

    record_audit_event(
        db,
        actor="recovery_agent",
        event_type="ml_prediction",
        entity_type="recovery_case",
        entity_id=case.case_id,
        details={
            "model_name": prediction["model_name"],
            "predicted_probability": prediction["predicted_probability"],
            "risk_category": prediction["risk_category"],
            "recommended_strategy": prediction["recommended_strategy"],
        },
    )
    return prediction


def retry_eligibility_checker_tool(db: Session, *, case: RecoveryCase, payment: Payment) -> Dict[str, Any]:
    """Tool 3: Enforce deterministic retry limits, cooldowns, and policy rules."""
    policy = classify_failure(failure_category=case.failure_category)
    global_max = get_setting_int(db, "max_retries", 3)
    max_retries = min(1, global_max) if policy.severity == "hard" else global_max
    case.max_retries = max_retries
    auto_retry_enabled = get_setting_bool(db, "auto_retry_enabled", True)
    high_value_threshold = get_setting_int(db, "high_value_approval_threshold", 50000)

    eligibility = check_retry_eligibility(
        failure_category=case.failure_category,
        attempts_count=case.attempts_count,
        max_retries=max_retries,
        amount=payment.amount,
        high_value_threshold=high_value_threshold,
    )
    auto_allowed = bool(eligibility["auto_retry_allowed"]) and auto_retry_enabled
    case.eligible_for_auto_retry = auto_allowed
    db.flush()

    return {
        "eligible": bool(eligibility["eligible"]),
        "auto_retry_allowed": auto_allowed,
        "requires_manual_approval": bool(eligibility["requires_manual_approval"]) or not auto_allowed,
        "attempts_count": case.attempts_count,
        "max_retries": max_retries,
        "high_value_threshold": high_value_threshold,
        "reason": str(eligibility["reason"]),
    }


def retry_scheduling_tool(
    db: Session,
    *,
    case: RecoveryCase,
    payment: Payment,
    customer: Customer,
    strategy: str,
    execute_immediately: bool = False,
    forced_outcome: Optional[str] = None,
    actor: str = "recovery_agent",
    idempotency_key: Optional[str] = None,
) -> Dict[str, Any]:
    """Tool 4: Schedule or execute a simulated payment retry with idempotency protection."""
    attempt_index = case.attempts_count + 1
    idem_key = idempotency_key or f"retry:{case.case_id}:attempt:{attempt_index}:{strategy}"

    existing_action = (
        db.query(RecoveryAction).filter(RecoveryAction.idempotency_key == idem_key).first()
    )
    if existing_action is not None:
        return {
            "duplicate_prevented": True,
            "action_id": existing_action.id,
            "status": existing_action.status,
            "message": f"Duplicate action blocked via idempotency key '{idem_key}'.",
        }

    cooldown_minutes = get_setting_int(db, "retry_cooldown_minutes", 15)
    if not execute_immediately:
        next_at = _utcnow() + timedelta(minutes=cooldown_minutes)
        case.next_retry_at = next_at
        case.last_action_at = _utcnow()
        case.status = "retry_scheduled"

        action = RecoveryAction(
            recovery_case_id=case.id,
            idempotency_key=idem_key,
            action_type="delayed_retry" if strategy == "delayed_retry" else "auto_retry",
            strategy_name=strategy,
            status="pending_approval",
            result_summary=f"Scheduled simulated retry window at {next_at.isoformat()} (awaiting execution/approval).",
        )
        db.add(action)
        db.flush()

        record_audit_event(
            db,
            actor=actor,
            event_type="retry_scheduled",
            entity_type="recovery_case",
            entity_id=case.case_id,
            details={"next_retry_at": next_at.isoformat(), "strategy": strategy, "idempotency_key": idem_key},
        )
        return {
            "duplicate_prevented": False,
            "executed": False,
            "action_id": action.id,
            "status": "retry_scheduled",
            "next_retry_at": next_at.isoformat(),
        }

    # Execute controlled simulated payment retry
    simulated_mode = get_setting_bool(db, "simulated_payment_mode", True)
    env_settings = get_settings()
    gateway = get_payment_gateway(
        simulated=simulated_mode,
        razorpay_key_id=env_settings.RAZORPAY_TEST_KEY_ID,
        razorpay_key_secret=env_settings.RAZORPAY_TEST_KEY_SECRET,
    )
    result = gateway.charge(
        transaction_id=payment.transaction_id,
        amount=payment.amount,
        currency=payment.currency,
        payment_method=payment.payment_method,
        is_retry=True,
        prior_failure_category=case.failure_category,
        forced_outcome=forced_outcome,
    )

    next_attempt_num = (
        db.query(PaymentAttempt).filter(PaymentAttempt.payment_id == payment.id).count() + 1
    )
    attempt = PaymentAttempt(
        payment_id=payment.id,
        attempt_number=next_attempt_num,
        gateway_name=result.gateway_name,
        status=result.status,
        failure_category=result.failure_category,
        failure_reason=result.failure_reason,
        latency_ms=result.latency_ms,
        gateway_tx_ref=result.gateway_tx_ref,
        is_recovery_retry=True,
    )
    db.add(attempt)

    case.attempts_count += 1
    case.last_action_at = _utcnow()
    case.next_retry_at = None

    history = list(payment.status_history or [])
    if result.success:
        payment.status = "recovered"
        payment.gateway_reference = result.gateway_tx_ref
        case.status = "recovered"
        case.resolution_notes = f"Recovered via simulated retry #{case.attempts_count} ({result.gateway_tx_ref})."
        customer.successful_payments += 1
        customer.past_recoveries += 1
        customer.historical_success_rate = round(
            customer.successful_payments / max(customer.total_payments, 1), 4
        )
        history.append(
            {
                "status": "recovered",
                "timestamp": _utcnow().isoformat(),
                "note": f"Simulated recovery retry #{case.attempts_count} succeeded ({result.gateway_tx_ref}).",
            }
        )
        action_status = "executed"
        summary = f"Simulated retry succeeded ({result.gateway_tx_ref}). Payment recovered."
    else:
        if case.attempts_count >= case.max_retries:
            case.status = "stopped"
            case.resolution_notes = f"Stopped after reaching max retry limit ({case.max_retries})."
        else:
            case.status = "unsuccessful"
            case.resolution_notes = f"Simulated retry #{case.attempts_count} remained unsuccessful."
        history.append(
            {
                "status": "retry_failed",
                "timestamp": _utcnow().isoformat(),
                "note": f"Simulated recovery retry #{case.attempts_count} failed: {result.failure_reason}",
            }
        )
        action_status = "failed"
        summary = f"Simulated retry failed: {result.failure_reason}"

    payment.status_history = history
    action = RecoveryAction(
        recovery_case_id=case.id,
        idempotency_key=idem_key,
        action_type="auto_retry",
        strategy_name=strategy,
        status=action_status,
        approved_by=actor,
        result_summary=summary,
        executed_at=_utcnow(),
    )
    db.add(action)
    db.flush()

    record_audit_event(
        db,
        actor=actor,
        event_type="simulated_retry_result",
        entity_type="recovery_case",
        entity_id=case.case_id,
        details={
            "success": result.success,
            "gateway_tx_ref": result.gateway_tx_ref,
            "attempts_count": case.attempts_count,
            "case_status": case.status,
        },
        status="success" if result.success else "warning",
    )

    return {
        "duplicate_prevented": False,
        "executed": True,
        "success": result.success,
        "gateway_tx_ref": result.gateway_tx_ref,
        "action_id": action.id,
        "case_status": case.status,
        "message": summary,
    }


def notification_generation_tool(
    db: Session,
    *,
    case: RecoveryCase,
    payment: Payment,
    customer: Customer,
    strategy: str,
    channel: str = "email",
) -> Dict[str, Any]:
    """Tool 5: Generate a simulated personalized customer recovery notification."""
    notif = generate_and_record_notification(
        db,
        customer=customer,
        payment=payment,
        recovery_case=case,
        channel=channel,
        strategy=strategy,
        actor="recovery_agent",
    )
    return {
        "notification_id": notif.notification_id,
        "channel": notif.channel,
        "status": notif.status,
        "template_name": notif.template_name,
        "subject": notif.subject,
        "message_preview": notif.message_body[:140],
    }


def recovery_status_tracking_tool(
    db: Session,
    *,
    case: RecoveryCase,
    new_status: str,
    notes: str,
) -> Dict[str, Any]:
    """Tool 6: Transition recovery case status and record timestamped notes."""
    previous = case.status
    case.status = new_status
    case.last_action_at = _utcnow()
    case.resolution_notes = notes
    db.flush()
    return {"previous_status": previous, "new_status": new_status, "notes": notes}


def audit_logging_tool(
    db: Session,
    *,
    actor: str,
    event_type: str,
    entity_id: str,
    details: Dict[str, Any],
    status: str = "success",
) -> Dict[str, Any]:
    """Tool 7: Write an explicit audit event from the agent workflow."""
    entry = record_audit_event(
        db,
        actor=actor,
        event_type=event_type,
        entity_type="recovery_case",
        entity_id=entity_id,
        details=details,
        status=status,
    )
    return {"audit_event_id": entry.event_id, "event_type": event_type}
