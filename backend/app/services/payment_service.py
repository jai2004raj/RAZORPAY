"""Payment creation, search, sample generation, and status history management."""

from datetime import datetime, timezone
import random
import uuid
from typing import List, Optional, Tuple

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import Customer, Payment, PaymentAttempt, RecoveryCase
from app.payments.gateway import FAILURE_REASON_MESSAGES, get_payment_gateway
from app.services.audit_service import get_setting_bool, get_setting_int, record_audit_event
from app.services.failure_classifier import classify_failure


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_tx_id() -> str:
    stamp = _utcnow().strftime("%Y%m%d")
    return f"TXN-{stamp}-{uuid.uuid4().hex[:6].upper()}"


def _new_case_id() -> str:
    stamp = _utcnow().strftime("%Y%m%d")
    return f"REC-{stamp}-{uuid.uuid4().hex[:6].upper()}"


def _default_method_label(method: str, customer: Customer) -> str:
    if method == "upi":
        handle = customer.email.split("@")[0][:8]
        return f"UPI ({handle}@okaxis)"
    if method == "card":
        suffix = f"{(customer.id * 1379) % 9000 + 1000}"
        return f"Card •••• {suffix}"
    if method == "netbanking":
        return "NetBanking (HDFC Retail)"
    return "Wallet (PaySim Wallet)"


def create_recovery_case_for_payment(
    db: Session,
    *,
    payment: Payment,
    customer: Customer,
    actor: str,
) -> RecoveryCase:
    """Create a recovery case when a payment fails (idempotent per payment)."""
    existing = db.query(RecoveryCase).filter(RecoveryCase.payment_id == payment.id).first()
    if existing is not None:
        return existing

    policy = classify_failure(payment.failure_category, payment.failure_reason)
    max_retries = min(policy.max_retries, get_setting_int(db, "max_retries", 3))

    case = RecoveryCase(
        case_id=_new_case_id(),
        payment_id=payment.id,
        customer_id=customer.id,
        original_amount=payment.amount,
        failure_category=policy.category,
        recommended_strategy=policy.default_strategy,
        status="detected",
        attempts_count=0,
        max_retries=max_retries,
        eligible_for_auto_retry=policy.auto_retry_eligible,
    )
    db.add(case)
    db.flush()

    record_audit_event(
        db,
        actor=actor,
        event_type="failure_classified",
        entity_type="recovery_case",
        entity_id=case.case_id,
        details={
            "transaction_id": payment.transaction_id,
            "failure_category": policy.category,
            "severity": policy.severity,
            "auto_retry_eligible": policy.auto_retry_eligible,
        },
    )
    return case


def create_payment(
    db: Session,
    *,
    customer: Customer,
    amount: float,
    currency: str = "INR",
    payment_method: str = "upi",
    payment_method_label: Optional[str] = None,
    payment_type: str = "subscription",
    simulated_outcome: Optional[str] = None,
    failure_category: Optional[str] = None,
    actor: str = "system",
    created_at: Optional[datetime] = None,
) -> Tuple[Payment, Optional[RecoveryCase]]:
    """Create and simulate a payment transaction, recording history and failures."""
    simulated_mode = get_setting_bool(db, "simulated_payment_mode", True)
    env_settings = get_settings()
    gateway = get_payment_gateway(
        simulated=simulated_mode,
        razorpay_key_id=env_settings.RAZORPAY_TEST_KEY_ID,
        razorpay_key_secret=env_settings.RAZORPAY_TEST_KEY_SECRET,
    )
    tx_id = _new_tx_id()
    label = payment_method_label or _default_method_label(payment_method, customer)
    timestamp = created_at or _utcnow()

    result = gateway.charge(
        transaction_id=tx_id,
        amount=amount,
        currency=currency,
        payment_method=payment_method,
        forced_outcome=simulated_outcome,
        forced_failure_category=failure_category,
    )

    classified_cat = None
    failure_reason = None
    if result.status == "failed":
        policy = classify_failure(result.failure_category, result.failure_reason)
        classified_cat = policy.category
        failure_reason = result.failure_reason or FAILURE_REASON_MESSAGES.get(policy.category)

    history = [
        {
            "status": result.status,
            "timestamp": timestamp.isoformat(),
            "note": (
                f"Initial {result.gateway_name} attempt: {failure_reason}"
                if result.status == "failed"
                else f"Initial {result.gateway_name} attempt completed with status '{result.status}'."
            ),
        }
    ]

    payment = Payment(
        transaction_id=tx_id,
        customer_id=customer.id,
        amount=round(float(amount), 2),
        currency=currency,
        payment_method=payment_method,
        payment_method_label=label,
        payment_type=payment_type,
        status=result.status,
        failure_category=classified_cat,
        failure_reason=failure_reason,
        gateway_reference=result.gateway_tx_ref,
        status_history=history,
        created_at=timestamp,
        updated_at=timestamp,
    )
    db.add(payment)
    db.flush()

    attempt = PaymentAttempt(
        payment_id=payment.id,
        attempt_number=1,
        gateway_name=result.gateway_name,
        status=result.status,
        failure_category=classified_cat,
        failure_reason=failure_reason,
        latency_ms=result.latency_ms,
        gateway_tx_ref=result.gateway_tx_ref,
        is_recovery_retry=False,
        created_at=timestamp,
    )
    db.add(attempt)

    customer.total_payments += 1
    if result.status == "success":
        customer.successful_payments += 1
    customer.historical_success_rate = round(
        customer.successful_payments / max(customer.total_payments, 1), 4
    )

    record_audit_event(
        db,
        actor=actor,
        event_type="payment_created",
        entity_type="payment",
        entity_id=payment.transaction_id,
        details={
            "amount": payment.amount,
            "payment_method": payment.payment_method,
            "status": payment.status,
            "failure_category": payment.failure_category,
        },
        status="warning" if payment.status == "failed" else "success",
    )

    recovery_case = None
    if payment.status == "failed":
        recovery_case = create_recovery_case_for_payment(
            db, payment=payment, customer=customer, actor=actor
        )

    db.commit()
    db.refresh(payment)
    return payment, recovery_case


def list_payments(
    db: Session,
    *,
    status: Optional[str] = None,
    payment_method: Optional[str] = None,
    failure_category: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 100,
) -> List[Payment]:
    """Query payments with search and status/method/failure filters."""
    query = db.query(Payment).join(Customer)
    if status and status != "all":
        query = query.filter(Payment.status == status)
    if payment_method and payment_method != "all":
        query = query.filter(Payment.payment_method == payment_method)
    if failure_category and failure_category != "all":
        query = query.filter(Payment.failure_category == failure_category)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Payment.transaction_id.ilike(term),
                Payment.failure_reason.ilike(term),
                Payment.payment_method_label.ilike(term),
                Customer.full_name.ilike(term),
                Customer.customer_ref.ilike(term),
            )
        )
    return query.order_by(Payment.created_at.desc(), Payment.id.desc()).limit(limit).all()


def generate_sample_payments(
    db: Session,
    *,
    count: int = 5,
    failure_ratio: float = 0.5,
    actor: str = "system",
) -> List[Payment]:
    """Generate realistic simulated payments across existing customers."""
    customers = db.query(Customer).all()
    if not customers:
        return []

    amounts = [499.0, 999.0, 1499.0, 2499.0, 4999.0, 7999.0, 12500.0, 29999.0]
    methods = ["upi", "card", "netbanking", "wallet"]
    types = ["subscription", "checkout", "one_time"]
    categories = list(FAILURE_REASON_MESSAGES.keys())
    created: List[Payment] = []

    for _ in range(count):
        customer = random.choice(customers)
        roll = random.random()
        if roll < failure_ratio:
            outcome = "failed"
            cat = random.choice(categories)
        elif roll < failure_ratio + 0.08:
            outcome = "pending"
            cat = None
        else:
            outcome = "success"
            cat = None

        payment, _ = create_payment(
            db,
            customer=customer,
            amount=random.choice(amounts),
            payment_method=random.choice(methods),
            payment_type=random.choice(types),
            simulated_outcome=outcome,
            failure_category=cat,
            actor=actor,
        )
        created.append(payment)
    return created
