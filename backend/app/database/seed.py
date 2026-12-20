"""Initial database creation and realistic demo data seeding."""

from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.agents.recovery_agent import run_recovery_agent
from app.core.security import hash_password
from app.database.session import Base, engine
from app.ml.engine import ensure_models_ready
from app.models.entities import Customer, Payment, User
from app.services.audit_service import ensure_default_settings
from app.services.payment_service import create_payment
from app.services.recovery_service import approve_or_reject_recovery_case


def init_db_schema() -> None:
    """Create all SQLAlchemy tables if they do not exist."""
    Base.metadata.create_all(bind=engine)


def seed_demo_data(db: Session) -> None:
    """Populate realistic demo users, customers, transactions, ML scores, and agent runs."""
    ensure_default_settings(db)
    ensure_models_ready()

    if db.query(User).count() == 0:
        demo_users = [
            User(
                email="admin@recoverai.demo",
                full_name="Aarav Mehta (Admin)",
                role="admin",
                hashed_password=hash_password("RecoverAI@2026"),
            ),
            User(
                email="operator@recoverai.demo",
                full_name="Priya Nair (Recovery Ops)",
                role="operator",
                hashed_password=hash_password("Operator@2026"),
            ),
            User(
                email="viewer@recoverai.demo",
                full_name="Rohan Kapoor (Analyst)",
                role="viewer",
                hashed_password=hash_password("Viewer@2026"),
            ),
        ]
        db.add_all(demo_users)
        db.commit()

    if db.query(Payment).count() > 0:
        return

    customers_spec = [
        ("CUST-1001", "Ananya Sharma", "ananya.sharma@example.in", "+919820112233", "enterprise", "upi", True, True, 0.88, 12, 11, 2),
        ("CUST-1002", "Vikram Malhotra", "vikram.m@example.in", "+919811445566", "smb", "card", True, True, 0.74, 8, 6, 1),
        ("CUST-1003", "Sneha Iyer", "sneha.iyer@example.in", "+919845778899", "individual", "upi", True, False, 0.81, 10, 8, 2),
        ("CUST-1004", "Kabir Verma", "kabir.v@example.in", "+919900223344", "smb", "netbanking", True, True, 0.56, 7, 4, 0),
        ("CUST-1005", "Meera Krishnan", "meera.k@example.in", "+919740556677", "enterprise", "card", True, True, 0.91, 16, 15, 3),
        ("CUST-1006", "Arjun Deshmukh", "arjun.d@example.in", "+919822889900", "individual", "wallet", False, True, 0.63, 5, 3, 1),
        ("CUST-1007", "Divya Menon", "divya.menon@example.in", "+919847334455", "smb", "upi", True, True, 0.79, 9, 7, 1),
        ("CUST-1008", "Siddharth Joshi", "sid.joshi@example.in", "+919823667788", "individual", "card", True, True, 0.48, 6, 3, 0),
    ]
    customers = []
    for ref, name, email, phone, seg, method, ce, cs, rate, tot, succ, rec in customers_spec:
        c = Customer(
            customer_ref=ref,
            full_name=name,
            email=email,
            phone=phone,
            segment=seg,
            preferred_method=method,
            consent_email=ce,
            consent_sms=cs,
            historical_success_rate=rate,
            total_payments=tot,
            successful_payments=succ,
            past_recoveries=rec,
        )
        db.add(c)
        customers.append(c)
    db.commit()
    for c in customers:
        db.refresh(c)

    now = datetime.now(timezone.utc)
    # (cust_idx, amount, method, type, outcome, failure_cat, days_ago, run_agent, retry_outcome)
    tx_specs = [
        (0, 999.0, "upi", "subscription", "failed", "network_timeout", 4, True, "success"),
        (1, 4999.0, "card", "subscription", "failed", "temporary_gateway_failure", 4, True, "success"),
        (2, 1499.0, "upi", "checkout", "failed", "bank_server_unavailable", 3, True, "success"),
        (3, 7999.0, "netbanking", "subscription", "failed", "insufficient_funds", 3, True, None),
        (4, 12500.0, "card", "subscription", "failed", "card_decline", 2, True, None),
        (5, 2499.0, "wallet", "checkout", "failed", "expired_payment_session", 2, True, None),
        (6, 999.0, "upi", "subscription", "failed", "network_timeout", 1, True, None),
        (7, 3499.0, "card", "one_time", "failed", "authentication_failure", 1, True, None),
        (1, 6499.0, "card", "subscription", "failed", "bank_server_unavailable", 1, True, "failed"),
        (0, 1999.0, "upi", "subscription", "failed", "temporary_gateway_failure", 0, False, None),
        (4, 24999.0, "card", "subscription", "failed", "bank_server_unavailable", 0, True, None),
        # Successful & pending baseline payments across the week
        (0, 999.0, "upi", "subscription", "success", None, 6, False, None),
        (1, 2999.0, "card", "subscription", "success", None, 6, False, None),
        (2, 1499.0, "upi", "checkout", "success", None, 5, False, None),
        (4, 15999.0, "card", "subscription", "success", None, 5, False, None),
        (5, 799.0, "wallet", "one_time", "success", None, 4, False, None),
        (6, 4499.0, "upi", "subscription", "success", None, 3, False, None),
        (1, 5999.0, "card", "checkout", "success", None, 2, False, None),
        (2, 1299.0, "upi", "subscription", "success", None, 1, False, None),
        (4, 8999.0, "netbanking", "subscription", "success", None, 0, False, None),
        (3, 2199.0, "netbanking", "checkout", "pending", None, 0, False, None),
    ]

    for idx, amount, method, ptype, outcome, fcat, days_ago, do_agent, retry_outcome in tx_specs:
        ts = now - timedelta(days=days_ago, hours=(idx % 6))
        payment, case = create_payment(
            db,
            customer=customers[idx],
            amount=amount,
            payment_method=method,
            payment_type=ptype,
            simulated_outcome=outcome,
            failure_category=fcat,
            actor="seed_loader",
            created_at=ts,
        )
        if case and do_agent:
            run_recovery_agent(
                db,
                case=case,
                auto_execute_permitted=False,
                actor="seed_loader",
            )
            if retry_outcome in ("success", "failed"):
                approve_or_reject_recovery_case(
                    db,
                    case=case,
                    decision="approve",
                    actor="operator@recoverai.demo",
                    execute_now=True,
                    forced_retry_outcome=retry_outcome,
                    note="Seeded simulated retry verification.",
                )
