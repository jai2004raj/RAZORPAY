"""Revenue analytics aggregation separating simulated actuals from ML estimates."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.entities import AgentExecutionLog, Notification, Payment, RecoveryCase


def _to_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def get_dashboard_analytics(db: Session, days: Optional[int] = None) -> Dict[str, Any]:
    """Compute KPIs, period comparisons, recent activity, and chart series."""
    all_payments = db.query(Payment).order_by(Payment.created_at.asc()).all()
    all_cases = db.query(RecoveryCase).all()
    all_notifications = db.query(Notification).all()

    now = datetime.now(timezone.utc)
    if days is not None:
        cutoff = now - timedelta(days=days)
        prev_cutoff = cutoff - timedelta(days=days)
        payments = [p for p in all_payments if (_to_utc(p.created_at) or now) >= cutoff]
        prev_payments = [
            p
            for p in all_payments
            if prev_cutoff <= (_to_utc(p.created_at) or now) < cutoff
        ]
        payment_ids = {p.id for p in payments}
        prev_payment_ids = {p.id for p in prev_payments}
        cases = [c for c in all_cases if c.payment_id in payment_ids]
        prev_cases = [c for c in all_cases if c.payment_id in prev_payment_ids]
        notifications_count = sum(
            1 for n in all_notifications if (_to_utc(n.created_at) or now) >= cutoff
        )
    else:
        payments = all_payments
        prev_payments = []
        cases = all_cases
        prev_cases = []
        notifications_count = len(all_notifications)

    total_transactions = len(payments)
    total_payment_volume = round(sum(p.amount for p in payments), 2)
    successful_payments = sum(1 for p in payments if p.status == "success")
    recovered_payments = sum(1 for p in payments if p.status == "recovered")
    failed_payments = sum(1 for p in payments if p.status == "failed")
    pending_payments = sum(1 for p in payments if p.status == "pending")

    hard_categories = {"card_decline", "authentication_failure"}
    eligible_cases = sum(
        1
        for c in cases
        if c.status not in ("recovered", "stopped", "unsuccessful", "manual_review")
        and c.failure_category not in hard_categories
        and c.attempts_count < c.max_retries
    )
    pending_recovery_cases = sum(
        1
        for c in cases
        if c.status
        in ("detected", "analyzed", "awaiting_approval", "retry_scheduled", "manual_review", "in_progress")
    )
    unsuccessful_recovery_attempts = sum(
        1 for c in cases if c.status in ("unsuccessful", "stopped")
    )

    total_cases = len(cases)
    recovery_success_rate = round((recovered_payments / total_cases) * 100.0, 2) if total_cases > 0 else 0.0

    # Actual simulated recovered revenue (verified from payment status == "recovered")
    total_revenue_recovered = round(
        sum(p.amount for p in payments if p.status == "recovered"), 2
    )

    # Estimated recoverable revenue (strictly from ML probabilities on unrecovered open cases)
    open_cases = [c for c in cases if c.status not in ("recovered", "stopped")]
    estimated_recoverable_revenue = round(
        sum(
            c.original_amount * (c.ml_probability if c.ml_probability is not None else 0.35)
            for c in open_cases
        ),
        2,
    )
    total_failed_volume = round(sum(c.original_amount for c in cases), 2)

    # Prior period comparison (computed only when a date window is selected)
    comparison: Optional[Dict[str, Any]] = None
    if days is not None:
        prev_volume = round(sum(p.amount for p in prev_payments), 2)
        prev_recovered_rev = round(
            sum(p.amount for p in prev_payments if p.status == "recovered"), 2
        )
        prev_recovered_cnt = sum(1 for p in prev_payments if p.status == "recovered")
        prev_cases_cnt = len(prev_cases)
        prev_rate = round((prev_recovered_cnt / prev_cases_cnt) * 100.0, 2) if prev_cases_cnt > 0 else 0.0
        comparison = {
            "window_days": days,
            "previous_transactions": len(prev_payments),
            "previous_payment_volume": prev_volume,
            "previous_revenue_recovered": prev_recovered_rev,
            "previous_recovery_success_rate": prev_rate,
        }

    # Daily time-series chart: Successful vs Failed & Revenue Recovered over time
    daily_buckets: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {
            "date": "",
            "successful": 0,
            "failed": 0,
            "recovered": 0,
            "recovered_revenue": 0.0,
            "estimated_recoverable": 0.0,
        }
    )
    case_by_payment_id = {c.payment_id: c for c in cases}
    for p in payments:
        day_key = p.created_at.strftime("%Y-%m-%d") if p.created_at else "unknown"
        bucket = daily_buckets[day_key]
        bucket["date"] = day_key
        if p.status == "success":
            bucket["successful"] += 1
        elif p.status == "recovered":
            bucket["recovered"] += 1
            bucket["recovered_revenue"] = round(bucket["recovered_revenue"] + p.amount, 2)
        elif p.status == "failed":
            bucket["failed"] += 1
            c = case_by_payment_id.get(p.id)
            if c:
                prob = c.ml_probability if c.ml_probability is not None else 0.35
                bucket["estimated_recoverable"] = round(
                    bucket["estimated_recoverable"] + p.amount * prob, 2
                )

    timeline = [daily_buckets[k] for k in sorted(daily_buckets.keys())]

    # Failure category breakdown
    cat_map: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {"category": "", "count": 0, "amount": 0.0, "recovered": 0}
    )
    for c in cases:
        entry = cat_map[c.failure_category]
        entry["category"] = c.failure_category
        entry["count"] += 1
        entry["amount"] = round(entry["amount"] + c.original_amount, 2)
        if c.status == "recovered":
            entry["recovered"] += 1
    failure_categories = sorted(cat_map.values(), key=lambda x: x["count"], reverse=True)

    # Strategy performance breakdown
    strat_map: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {
            "strategy": "",
            "cases": 0,
            "recovered": 0,
            "pending": 0,
            "unsuccessful": 0,
            "recovered_amount": 0.0,
        }
    )
    for c in cases:
        sname = c.recommended_strategy or "unassigned"
        s = strat_map[sname]
        s["strategy"] = sname
        s["cases"] += 1
        if c.status == "recovered":
            s["recovered"] += 1
            s["recovered_amount"] = round(s["recovered_amount"] + c.original_amount, 2)
        elif c.status in ("unsuccessful", "stopped"):
            s["unsuccessful"] += 1
        else:
            s["pending"] += 1
    strategy_performance = list(strat_map.values())

    # Recovery outcomes distribution
    outcome_counts: Dict[str, int] = defaultdict(int)
    for c in cases:
        outcome_counts[c.status] += 1
    recovery_outcomes = [{"status": k, "count": v} for k, v in outcome_counts.items()]

    # Recent failed payments (top 5 within active window)
    recent_failed = sorted(
        [p for p in payments if p.status == "failed"],
        key=lambda p: p.created_at or now,
        reverse=True,
    )[:5]
    recent_failures_out = [
        {
            "transaction_id": p.transaction_id,
            "customer_ref": p.customer.customer_ref if p.customer else None,
            "customer_name": p.customer.full_name if p.customer else None,
            "amount": p.amount,
            "payment_method": p.payment_method,
            "failure_category": p.failure_category,
            "failure_reason": p.failure_reason,
            "recovery_case_id": p.recovery_case.case_id if p.recovery_case else None,
            "recovery_status": p.recovery_case.status if p.recovery_case else None,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        }
        for p in recent_failed
    ]

    # Recent agent activity (latest 6 steps across recovery cases in active window)
    case_map = {c.id: c for c in all_cases}
    recent_logs_q = db.query(AgentExecutionLog)
    if days is not None:
        cutoff = now - timedelta(days=days)
        recent_logs_q = recent_logs_q.filter(AgentExecutionLog.created_at >= cutoff)
    recent_logs = (
        recent_logs_q
        .order_by(AgentExecutionLog.created_at.desc(), AgentExecutionLog.step_number.desc())
        .limit(6)
        .all()
    )
    recent_agent_activity = []
    for log in recent_logs:
        linked_case = case_map.get(log.recovery_case_id)
        recent_agent_activity.append(
            {
                "id": log.id,
                "run_id": log.run_id,
                "case_id": linked_case.case_id if linked_case else None,
                "transaction_id": (
                    linked_case.payment.transaction_id
                    if linked_case and linked_case.payment
                    else None
                ),
                "step_number": log.step_number,
                "step_name": log.step_name,
                "tool_name": log.tool_name,
                "reasoning": log.reasoning,
                "status": log.status,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
        )

    return {
        "kpis": {
            "total_transactions": total_transactions,
            "total_payment_volume": total_payment_volume,
            "successful_payments": successful_payments,
            "failed_payments": failed_payments,
            "pending_payments": pending_payments,
            "eligible_recovery_cases": eligible_cases,
            "payments_recovered": recovered_payments,
            "recovery_success_rate": recovery_success_rate,
            "total_revenue_recovered": total_revenue_recovered,
            "estimated_recoverable_revenue": estimated_recoverable_revenue,
            "total_at_risk_revenue": total_failed_volume,
            "pending_recovery_cases": pending_recovery_cases,
            "unsuccessful_recovery_attempts": unsuccessful_recovery_attempts,
            "notifications_sent": notifications_count,
        },
        "comparison": comparison,
        "charts": {
            "timeline": timeline,
            "failure_categories": failure_categories,
            "strategy_performance": strategy_performance,
            "recovery_outcomes": recovery_outcomes,
        },
        "recent_failures": recent_failures_out,
        "recent_agent_activity": recent_agent_activity,
        "methodology_note": (
            "Actual simulated revenue recovered reflects completed simulated retries only. "
            "Estimated recoverable revenue is a predictive projection from synthetic-trained ML probabilities."
        ),
    }
