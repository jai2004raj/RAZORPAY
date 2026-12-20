"""Audit logging and configurable runtime settings helpers."""

import uuid
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import AuditLog, SystemSetting


def record_audit_event(
    db: Session,
    *,
    actor: str,
    event_type: str,
    entity_type: str,
    entity_id: str,
    details: Optional[Dict[str, Any]] = None,
    status: str = "success",
) -> AuditLog:
    """Persist an immutable audit log entry."""
    entry = AuditLog(
        event_id=f"AUD-{uuid.uuid4().hex[:10].upper()}",
        actor=actor,
        event_type=event_type,
        entity_type=entity_type,
        entity_id=entity_id,
        details=details or {},
        status=status,
    )
    db.add(entry)
    db.flush()
    return entry


DEFAULT_SYSTEM_SETTINGS = {
    "max_retries": ("3", "Maximum recovery retry attempts per payment case"),
    "retry_cooldown_minutes": ("15", "Minimum cooldown window between scheduled retries"),
    "auto_retry_enabled": ("true", "Allow automatic simulated retries for eligible soft failures"),
    "simulated_payment_mode": ("true", "Use safe simulated payment gateway (never live charges)"),
    "high_value_approval_threshold": ("50000", "Amount (INR) above which retries require manual approval"),
    "active_ml_model": ("random_forest", "Default ML model for recovery scoring (logistic_regression or random_forest)"),
}


def ensure_default_settings(db: Session) -> None:
    """Seed default runtime policy settings if missing."""
    env_settings = get_settings()
    defaults = dict(DEFAULT_SYSTEM_SETTINGS)
    defaults["max_retries"] = (str(env_settings.DEFAULT_MAX_RETRIES), defaults["max_retries"][1])
    defaults["retry_cooldown_minutes"] = (
        str(env_settings.RETRY_COOLDOWN_MINUTES),
        defaults["retry_cooldown_minutes"][1],
    )
    defaults["simulated_payment_mode"] = (
        "true" if env_settings.SIMULATED_PAYMENT_MODE else "false",
        defaults["simulated_payment_mode"][1],
    )

    existing = {row.key for row in db.query(SystemSetting).all()}
    for key, (value, description) in defaults.items():
        if key not in existing:
            db.add(SystemSetting(key=key, value=value, description=description))
    db.commit()


def get_setting_int(db: Session, key: str, fallback: int) -> int:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if row is None:
        return fallback
    try:
        return int(row.value)
    except ValueError:
        return fallback


def get_setting_bool(db: Session, key: str, fallback: bool) -> bool:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if row is None:
        return fallback
    return row.value.strip().lower() in ("true", "1", "yes", "on")


def get_setting_str(db: Session, key: str, fallback: str) -> str:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    return row.value if row is not None else fallback
