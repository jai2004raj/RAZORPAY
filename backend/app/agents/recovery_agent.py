"""Controlled 6-step Agentic AI Recovery Engine with optional LLM explanation fallback."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid

import httpx
from sqlalchemy.orm import Session

from app.agents.tools import (
    audit_logging_tool,
    notification_generation_tool,
    payment_analysis_tool,
    recovery_prediction_tool,
    recovery_status_tracking_tool,
    retry_eligibility_checker_tool,
    retry_scheduling_tool,
)
from app.core.config import get_settings
from app.models.entities import (
    AgentExecutionLog,
    Customer,
    Payment,
    RecoveryAction,
    RecoveryCase,
)
from app.services.failure_classifier import classify_failure


def _optional_llm_reasoning(context: Dict[str, Any], fallback_text: str) -> tuple[str, bool]:
    """Optionally enrich reasoning text via configured external LLM; fallback deterministically."""
    settings = get_settings()
    if not settings.llm_enabled:
        return fallback_text, False

    try:
        # OpenAI-compatible chat completions call only when explicitly configured
        if settings.LLM_PROVIDER.lower() in ("openai", "openrouter", "groq"):
            base_url = "https://api.openai.com/v1/chat/completions"
            model = settings.LLM_MODEL or "gpt-4o-mini"
            prompt = (
                "Summarize this payment recovery decision concisely in 2 sentences without altering policy limits: "
                f"{context}"
            )
            with httpx.Client(timeout=8.0) as client:
                resp = client.post(
                    base_url,
                    headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
                    json={
                        "model": model,
                        "messages": [{"role": "user", "content": prompt}],
                        "max_tokens": 120,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"].strip()
                    if content:
                        return content, True
    except Exception:
        pass
    return fallback_text, False


def _log_step(
    db: Session,
    *,
    run_id: str,
    case: RecoveryCase,
    step_number: int,
    step_name: str,
    tool_name: Optional[str],
    input_payload: Dict[str, Any],
    output_payload: Dict[str, Any],
    reasoning: str,
    used_llm: bool = False,
    status: str = "completed",
) -> AgentExecutionLog:
    entry = AgentExecutionLog(
        run_id=run_id,
        recovery_case_id=case.id,
        step_number=step_number,
        step_name=step_name,
        tool_name=tool_name,
        input_payload=input_payload,
        output_payload=output_payload,
        reasoning=reasoning,
        used_llm=used_llm,
        status=status,
    )
    db.add(entry)
    db.flush()
    return entry


def run_recovery_agent(
    db: Session,
    *,
    case: RecoveryCase,
    auto_execute_permitted: bool = False,
    model_name: Optional[str] = None,
    actor: str = "operator",
) -> Dict[str, Any]:
    """Execute the 6-step RecoverAI agent pipeline on a recovery case."""
    payment: Payment = db.query(Payment).filter(Payment.id == case.payment_id).first()
    customer: Customer = db.query(Customer).filter(Customer.id == case.customer_id).first()
    if payment is None or customer is None:
        raise ValueError("Recovery case is missing linked payment or customer.")

    run_id = f"RUN-{uuid.uuid4().hex[:8].upper()}"
    steps: List[AgentExecutionLog] = []

    # Step 1: Payment Failure Detection
    step1_out = {
        "case_id": case.case_id,
        "transaction_id": payment.transaction_id,
        "current_status": case.status,
        "amount": payment.amount,
    }
    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=1,
            step_name="detection",
            tool_name="payment_failure_detector",
            input_payload={"payment_id": payment.id},
            output_payload=step1_out,
            reasoning=f"Failure logged for {payment.transaction_id} (₹{payment.amount:,.2f}). Recovery case {case.case_id} opened.",
        )
    )

    # Step 2: Failure Analysis
    analysis = payment_analysis_tool(db, case=case, payment=payment, customer=customer)
    policy = classify_failure(analysis["failure_category"])
    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=2,
            step_name="failure_analysis",
            tool_name="payment_analysis_tool",
            input_payload={"transaction_id": payment.transaction_id},
            output_payload=analysis,
            reasoning=(
                f"Payment failure analysed as {policy.display_name} ({policy.severity} severity). "
                f"Customer payment history shows a {analysis['customer_success_rate']*100:.1f}% success rate "
                f"and {analysis['past_recoveries']} prior recoveries."
            ),
        )
    )

    # Step 3: ML Prediction
    prediction = recovery_prediction_tool(
        db, case=case, payment=payment, analysis=analysis, model_name=model_name
    )
    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=3,
            step_name="ml_prediction",
            tool_name="recovery_prediction_tool",
            input_payload={"model": prediction["model_name"]},
            output_payload=prediction,
            reasoning=(
                f"Predicted recovery likelihood is {prediction['predicted_probability']*100:.1f}% "
                f"({prediction['risk_category']} risk) using {prediction['model_name'].replace('_', ' ')}."
            ),
        )
    )

    # Step 4: Recovery Decision (Deterministic Guardrails + ML Signal)
    eligibility = retry_eligibility_checker_tool(db, case=case, payment=payment)
    strategy = prediction["recommended_strategy"]
    if not eligibility["eligible"] and case.attempts_count >= case.max_retries:
        strategy = "stop_recovery"

    case.recommended_strategy = strategy
    fallback_decision_reason = (
        f"{eligibility['reason']} Recommended strategy: {strategy.replace('_', ' ')}."
    )
    decision_reasoning, used_llm = _optional_llm_reasoning(
        {
            "case_id": case.case_id,
            "failure_category": case.failure_category,
            "ml_probability": prediction["predicted_probability"],
            "strategy": strategy,
            "eligibility": eligibility["reason"],
        },
        fallback_decision_reason,
    )
    decision_out = {
        "selected_strategy": strategy,
        "eligible": eligibility["eligible"],
        "auto_retry_allowed": eligibility["auto_retry_allowed"],
        "requires_manual_approval": eligibility["requires_manual_approval"],
        "reason": eligibility["reason"],
    }
    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=4,
            step_name="recovery_decision",
            tool_name="retry_eligibility_checker_tool",
            input_payload={"failure_category": case.failure_category, "attempts": case.attempts_count},
            output_payload=decision_out,
            reasoning=decision_reasoning,
            used_llm=used_llm,
        )
    )

    audit_logging_tool(
        db,
        actor="recovery_agent",
        event_type="agent_decision",
        entity_id=case.case_id,
        details={"run_id": run_id, "strategy": strategy, "probability": prediction["predicted_probability"]},
    )

    # Step 5: Action Execution (Controlled Tools + Human Approval Gate)
    action_out: Dict[str, Any] = {}
    tool_used = "recovery_status_tracking_tool"
    next_status = "awaiting_approval"
    action_reasoning = ""

    if case.status == "recovered":
        next_status = "recovered"
        action_out = {"skipped": True, "reason": "Case already recovered."}
        action_reasoning = "Payment is already recovered; no further action executed."
    elif strategy == "stop_recovery":
        next_status = "stopped"
        idem = f"stop:{case.case_id}:{case.attempts_count}"
        if not db.query(RecoveryAction).filter(RecoveryAction.idempotency_key == idem).first():
            db.add(
                RecoveryAction(
                    recovery_case_id=case.id,
                    idempotency_key=idem,
                    action_type="stop_recovery",
                    strategy_name="stop_recovery",
                    status="executed",
                    approved_by="policy_guardrail",
                    result_summary="Retry limit reached; recovery stopped automatically.",
                    executed_at=datetime.now(timezone.utc),
                )
            )
        action_out = {"stopped": True, "reason": eligibility["reason"]}
        action_reasoning = "Retry limit reached; stopped further recovery attempts."
    elif strategy in ("auto_retry", "delayed_retry"):
        tool_used = "retry_scheduling_tool"
        if auto_execute_permitted and eligibility["auto_retry_allowed"] and strategy == "auto_retry":
            action_out = retry_scheduling_tool(
                db,
                case=case,
                payment=payment,
                customer=customer,
                strategy=strategy,
                execute_immediately=True,
                actor=f"agent:{actor}",
            )
            next_status = action_out.get("case_status", case.status)
            action_reasoning = action_out.get("message", "Executed permitted simulated retry.")
        else:
            action_out = retry_scheduling_tool(
                db,
                case=case,
                payment=payment,
                customer=customer,
                strategy=strategy,
                execute_immediately=False,
                actor=f"agent:{actor}",
            )
            next_status = "awaiting_approval" if eligibility["requires_manual_approval"] else "retry_scheduled"
            action_reasoning = (
                "Scheduled simulated retry window and queued action for operator approval/execution."
            )
    elif strategy in ("send_notification", "suggest_alt_method"):
        tool_used = "notification_generation_tool"
        preferred_channel = (
            "email"
            if customer.consent_email
            else "sms"
            if customer.consent_sms
            else "email"
        )
        notif_out = notification_generation_tool(
            db,
            case=case,
            payment=payment,
            customer=customer,
            strategy=strategy,
            channel=preferred_channel,
        )
        idem = f"notify:{case.case_id}:{run_id}"
        db.add(
            RecoveryAction(
                recovery_case_id=case.id,
                idempotency_key=idem,
                action_type=strategy,
                strategy_name=strategy,
                status="executed" if notif_out["status"] == "simulated_sent" else "skipped",
                approved_by="agent_policy",
                result_summary=(
                    f"Generated simulated {notif_out['channel']} notification ({notif_out['notification_id']})."
                    if notif_out["status"] == "simulated_sent"
                    else f"Notification blocked: customer opted out of email and SMS ({notif_out['notification_id']})."
                ),
                executed_at=datetime.now(timezone.utc),
            )
        )
        action_out = notif_out
        if notif_out["status"] == "simulated_sent":
            next_status = "awaiting_approval"
            action_reasoning = (
                f"Sent simulated {notif_out['channel'].upper()} reminder ({notif_out['template_name']}) "
                f"based on customer consent; no unauthorized payment retry triggered."
            )
        else:
            next_status = "manual_review"
            action_reasoning = (
                "Customer has opted out of email and SMS reminders; escalated case to manual review."
            )
    else:  # manual_verification
        next_status = "manual_review"
        idem = f"manual:{case.case_id}:{case.attempts_count}"
        if not db.query(RecoveryAction).filter(RecoveryAction.idempotency_key == idem).first():
            db.add(
                RecoveryAction(
                    recovery_case_id=case.id,
                    idempotency_key=idem,
                    action_type="manual_verification",
                    strategy_name="manual_verification",
                    status="pending_approval",
                    result_summary="Flagged for operator manual verification due to hard decline or low recovery score.",
                )
            )
        action_out = {"manual_review_required": True}
        action_reasoning = "Hard failure or low predicted probability; routed to operator manual verification."

    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=5,
            step_name="action_execution",
            tool_name=tool_used,
            input_payload={"strategy": strategy, "auto_execute_permitted": auto_execute_permitted},
            output_payload=action_out,
            reasoning=action_reasoning,
        )
    )

    # Step 6: Outcome Tracking
    tracking = recovery_status_tracking_tool(
        db,
        case=case,
        new_status=next_status,
        notes=action_reasoning,
    )
    steps.append(
        _log_step(
            db,
            run_id=run_id,
            case=case,
            step_number=6,
            step_name="outcome_tracking",
            tool_name="recovery_status_tracking_tool",
            input_payload={"target_status": next_status},
            output_payload=tracking,
            reasoning=(
                f"Case {case.case_id} status updated from "
                f"{tracking['previous_status'].replace('_', ' ')} to {tracking['new_status'].replace('_', ' ')}."
            ),
        )
    )

    db.commit()
    db.refresh(case)
    return {
        "run_id": run_id,
        "case_id": case.case_id,
        "status": case.status,
        "ml_probability": case.ml_probability,
        "risk_category": case.risk_category,
        "recommended_strategy": case.recommended_strategy,
        "steps": steps,
    }
