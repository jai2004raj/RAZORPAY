"""Deterministic payment failure classification and recovery eligibility policy."""

from dataclasses import dataclass
from typing import Dict, List, Optional


@dataclass(frozen=True)
class FailurePolicy:
    category: str
    display_name: str
    severity: str  # "soft" | "medium" | "hard"
    auto_retry_eligible: bool
    requires_manual_approval: bool
    recommended_wait_minutes: int
    max_retries: int
    default_strategy: str
    description: str


FAILURE_TAXONOMY: Dict[str, FailurePolicy] = {
    "network_timeout": FailurePolicy(
        category="network_timeout",
        display_name="Network Timeout",
        severity="soft",
        auto_retry_eligible=True,
        requires_manual_approval=False,
        recommended_wait_minutes=5,
        max_retries=3,
        default_strategy="auto_retry",
        description="Temporary network latency or timeout; safe for automated retry.",
    ),
    "temporary_gateway_failure": FailurePolicy(
        category="temporary_gateway_failure",
        display_name="Temporary Gateway Failure",
        severity="soft",
        auto_retry_eligible=True,
        requires_manual_approval=False,
        recommended_wait_minutes=10,
        max_retries=3,
        default_strategy="auto_retry",
        description="Transient payment processor glitch; eligible for controlled retry.",
    ),
    "bank_server_unavailable": FailurePolicy(
        category="bank_server_unavailable",
        display_name="Bank Server Unavailable",
        severity="soft",
        auto_retry_eligible=True,
        requires_manual_approval=False,
        recommended_wait_minutes=20,
        max_retries=3,
        default_strategy="delayed_retry",
        description="Issuing bank server unreachable; schedule delayed retry after cooldown.",
    ),
    "expired_payment_session": FailurePolicy(
        category="expired_payment_session",
        display_name="Expired Payment Session",
        severity="medium",
        auto_retry_eligible=False,
        requires_manual_approval=False,
        recommended_wait_minutes=0,
        max_retries=2,
        default_strategy="send_notification",
        description="Customer checkout session timed out; send personalized payment link reminder.",
    ),
    "insufficient_funds": FailurePolicy(
        category="insufficient_funds",
        display_name="Insufficient Funds",
        severity="medium",
        auto_retry_eligible=False,
        requires_manual_approval=True,
        recommended_wait_minutes=1440,
        max_retries=2,
        default_strategy="suggest_alt_method",
        description="Balance insufficient; do not immediately retry—notify and suggest alternate payment method.",
    ),
    "authentication_failure": FailurePolicy(
        category="authentication_failure",
        display_name="Authentication Failure",
        severity="hard",
        auto_retry_eligible=False,
        requires_manual_approval=True,
        recommended_wait_minutes=0,
        max_retries=1,
        default_strategy="send_notification",
        description="3DS/OTP/UPI PIN failure requires customer re-authentication; never auto-retry silently.",
    ),
    "card_decline": FailurePolicy(
        category="card_decline",
        display_name="Card Decline",
        severity="hard",
        auto_retry_eligible=False,
        requires_manual_approval=True,
        recommended_wait_minutes=0,
        max_retries=1,
        default_strategy="manual_verification",
        description="Hard issuer decline; block automatic retries and route to manual review or alternate method.",
    ),
}

KEYWORD_RULES = [
    (("timeout", "timed out", "latency", "socket"), "network_timeout"),
    (("503", "bank server", "issuer down", "bank unavailable", "unreachable"), "bank_server_unavailable"),
    (("gateway", "processor", "routing", "transient"), "temporary_gateway_failure"),
    (("expired", "session", "ttl"), "expired_payment_session"),
    (("insufficient", "low balance", "funds", "limit exceeded"), "insufficient_funds"),
    (("3ds", "otp", "pin", "auth", "authentication", "verification failed"), "authentication_failure"),
    (("decline", "declined", "do not honor", "restricted card"), "card_decline"),
]


def classify_failure(
    failure_category: Optional[str] = None,
    failure_reason: Optional[str] = None,
) -> FailurePolicy:
    """Classify a payment failure deterministically into the RecoverAI taxonomy."""
    if failure_category:
        normalized = failure_category.strip().lower().replace(" ", "_")
        if normalized in FAILURE_TAXONOMY:
            return FAILURE_TAXONOMY[normalized]

    reason_text = (failure_reason or "").lower()
    for keywords, category in KEYWORD_RULES:
        if any(kw in reason_text for kw in keywords):
            return FAILURE_TAXONOMY[category]

    return FAILURE_TAXONOMY["temporary_gateway_failure"]


def check_retry_eligibility(
    *,
    failure_category: str,
    attempts_count: int,
    max_retries: int,
    amount: float,
    high_value_threshold: float = 50000.0,
) -> Dict[str, object]:
    """Deterministic business rules governing whether a failed payment may be retried."""
    policy = classify_failure(failure_category=failure_category)

    if attempts_count >= max_retries:
        return {
            "eligible": False,
            "auto_retry_allowed": False,
            "requires_manual_approval": False,
            "reason": f"Retry limit reached ({attempts_count}/{max_retries} attempts).",
            "policy": policy,
        }

    if policy.severity == "hard":
        return {
            "eligible": False,
            "auto_retry_allowed": False,
            "requires_manual_approval": True,
            "reason": f"Hard failure '{policy.display_name}' cannot be retried automatically.",
            "policy": policy,
        }

    if not policy.auto_retry_eligible:
        return {
            "eligible": True,
            "auto_retry_allowed": False,
            "requires_manual_approval": True,
            "reason": (
                f"'{policy.display_name}' requires customer action or operator approval "
                "before any retry."
            ),
            "policy": policy,
        }

    high_value_gate = amount >= high_value_threshold
    return {
        "eligible": True,
        "auto_retry_allowed": not high_value_gate,
        "requires_manual_approval": high_value_gate,
        "reason": (
            f"High-value transaction (>= ₹{high_value_threshold:,.0f}) requires operator approval before retry."
            if high_value_gate
            else f"Soft failure '{policy.display_name}' is eligible for controlled retry."
        ),
        "policy": policy,
    }


def list_failure_policies() -> List[FailurePolicy]:
    return list(FAILURE_TAXONOMY.values())
