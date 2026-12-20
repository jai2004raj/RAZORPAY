"""Recovery case inspection and manual approval/rejection service."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.agents.tools import retry_scheduling_tool
from app.models.entities import Customer, Payment, RecoveryAction, RecoveryCase
from app.services.audit_service import get_setting_int, record_audit_event
from app.services.failure_classifier import check_retry_eligibility, classify_failure


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def list_recovery_cases(
    db: Session,
    *,
    status: Optional[str] = None,
    failure_category: Optional[str] = None,
    limit: int = 100,
) -> List[RecoveryCase]:
    query = db.query(RecoveryCase)
    if status and status != "all":
        query = query.filter(RecoveryCase.status == status)
    if failure_category and failure_category != "all":
        query = query.filter(RecoveryCase.failure_category == failure_category)
    return query.order_by(RecoveryCase.updated_at.desc(), RecoveryCase.id.desc()).limit(limit).all()


def approve_or_reject_recovery_case(
    db: Session,
    *,
    case: RecoveryCase,
    decision: str,
    actor: str,
    execute_now: bool = True,
    forced_retry_outcome: Optional[str] = None,
    note: Optional[str] = None,
) -> Dict[str, Any]:
    """Process human-in-the-loop approval or rejection for a recovery case."""
    payment = db.query(Payment).filter(Payment.id == case.payment_id).first()
    customer = db.query(Customer).filter(Customer.id == case.customer_id).first()
    if payment is None or customer is None:
        raise ValueError("Missing payment or customer for recovery case.")

    if case.status == "recovered":
        return {
            "case_id": case.case_id,
            "status": case.status,
            "message": "Recovery case is already recovered; duplicate action skipped.",
            "duplicate_prevented": True,
        }

    if decision == "reject":
        pending_actions = (
            db.query(RecoveryAction)
            .filter(
                RecoveryAction.recovery_case_id == case.id,
                RecoveryAction.status == "pending_approval",
            )
            .all()
        )
        for act in pending_actions:
            act.status = "rejected"
            act.approved_by = actor
            act.executed_at = _utcnow()
            act.result_summary = note or "Rejected by operator."

        case.status = "stopped"
        case.last_action_at = _utcnow()
        case.resolution_notes = note or f"Recovery rejected by {actor}."
        record_audit_event(
            db,
            actor=actor,
            event_type="manual_rejection",
            entity_type="recovery_case",
            entity_id=case.case_id,
            details={"note": note or ""},
            status="warning",
        )
        db.commit()
        db.refresh(case)
        return {
            "case_id": case.case_id,
            "status": case.status,
            "message": "Recovery action rejected and case stopped.",
            "duplicate_prevented": False,
        }

    # Approve path: enforce live retry limits & high-value threshold deterministically
    policy = classify_failure(failure_category=case.failure_category)
    global_max = get_setting_int(db, "max_retries", case.max_retries)
    effective_max = min(1, global_max) if policy.severity == "hard" else global_max
    case.max_retries = effective_max
    high_value_threshold = get_setting_int(db, "high_value_approval_threshold", 50000)

    eligibility = check_retry_eligibility(
        failure_category=case.failure_category,
        attempts_count=case.attempts_count,
        max_retries=effective_max,
        amount=payment.amount,
        high_value_threshold=high_value_threshold,
    )
    if case.attempts_count >= effective_max:
        case.status = "stopped"
        case.resolution_notes = f"Cannot approve retry: max retry limit ({effective_max}) reached."
        db.commit()
        return {
            "case_id": case.case_id,
            "status": case.status,
            "message": case.resolution_notes,
            "duplicate_prevented": False,
        }

    record_audit_event(
        db,
        actor=actor,
        event_type="manual_approval",
        entity_type="recovery_case",
        entity_id=case.case_id,
        details={
            "execute_now": execute_now,
            "note": note or "",
            "policy_note": eligibility["reason"],
            "hard_decline_override": policy.severity == "hard",
        },
    )

    # Mark any pending action as approved before executing simulated retry
    pending_actions = (
        db.query(RecoveryAction)
        .filter(
            RecoveryAction.recovery_case_id == case.id,
            RecoveryAction.status == "pending_approval",
        )
        .all()
    )
    for act in pending_actions:
        act.status = "approved"
        act.approved_by = actor
        act.executed_at = _utcnow()

    if not execute_now:
        case.status = "retry_scheduled"
        case.last_action_at = _utcnow()
        case.resolution_notes = note or f"Approved by {actor}; scheduled for execution."
        db.commit()
        db.refresh(case)
        return {
            "case_id": case.case_id,
            "status": case.status,
            "message": "Recovery action approved and scheduled.",
            "duplicate_prevented": False,
        }

    idem_key = f"manual-exec:{case.case_id}:attempt:{case.attempts_count + 1}"
    retry_res = retry_scheduling_tool(
        db,
        case=case,
        payment=payment,
        customer=customer,
        strategy=case.recommended_strategy or "manual_approved_retry",
        execute_immediately=True,
        forced_outcome=forced_retry_outcome,
        actor=actor,
        idempotency_key=idem_key,
    )
    db.commit()
    db.refresh(case)
    return {
        "case_id": case.case_id,
        "status": case.status,
        **retry_res,
    }
