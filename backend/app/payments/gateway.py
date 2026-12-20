"""Simulated payment gateway adapter with extensible Razorpay Test Mode interface."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
import random
import uuid
from typing import Optional


@dataclass
class GatewayChargeResult:
    """Standardized response returned by any payment gateway adapter."""

    success: bool
    gateway_name: str
    gateway_tx_ref: str
    status: str  # "success" | "failed" | "pending"
    failure_category: Optional[str] = None
    failure_reason: Optional[str] = None
    latency_ms: int = 140


class PaymentGatewayAdapter(ABC):
    """Abstract gateway adapter so Razorpay Test Mode can be plugged in later."""

    @abstractmethod
    def charge(
        self,
        *,
        transaction_id: str,
        amount: float,
        currency: str,
        payment_method: str,
        is_retry: bool = False,
        prior_failure_category: Optional[str] = None,
        forced_outcome: Optional[str] = None,
        forced_failure_category: Optional[str] = None,
    ) -> GatewayChargeResult:
        """Execute a payment or retry against the configured gateway."""


FAILURE_REASON_MESSAGES = {
    "network_timeout": "Upstream payment switch timed out while awaiting bank acknowledgement.",
    "bank_server_unavailable": "Issuing bank host returned HTTP 503 during authorization.",
    "temporary_gateway_failure": "Transient gateway routing error at acquiring processor.",
    "expired_payment_session": "Checkout session token expired before 3DS/UPI approval completed.",
    "insufficient_funds": "Account balance or available credit limit was insufficient.",
    "card_decline": "Issuing bank declined the card transaction (do not retry automatically).",
    "authentication_failure": "3D Secure / UPI PIN verification failed or was cancelled by payer.",
}


class SimulatedPaymentGateway(PaymentGatewayAdapter):
    """Safe offline simulator; never stores card numbers/CVVs or moves real money."""

    def __init__(self, seed: Optional[int] = None) -> None:
        self._rng = random.Random(seed)

    def charge(
        self,
        *,
        transaction_id: str,
        amount: float,
        currency: str,
        payment_method: str,
        is_retry: bool = False,
        prior_failure_category: Optional[str] = None,
        forced_outcome: Optional[str] = None,
        forced_failure_category: Optional[str] = None,
    ) -> GatewayChargeResult:
        ref = f"sim_gw_{uuid.uuid4().hex[:12]}"
        latency = self._rng.randint(85, 340)

        if forced_outcome == "success":
            return GatewayChargeResult(
                success=True,
                gateway_name="simulated_gateway",
                gateway_tx_ref=ref,
                status="success",
                latency_ms=latency,
            )

        if forced_outcome == "pending":
            return GatewayChargeResult(
                success=False,
                gateway_name="simulated_gateway",
                gateway_tx_ref=ref,
                status="pending",
                latency_ms=latency,
            )

        if forced_outcome == "failed":
            cat = forced_failure_category or prior_failure_category or "network_timeout"
            return GatewayChargeResult(
                success=False,
                gateway_name="simulated_gateway",
                gateway_tx_ref=ref,
                status="failed",
                failure_category=cat,
                failure_reason=FAILURE_REASON_MESSAGES.get(cat, "Simulated gateway failure."),
                latency_ms=latency,
            )

        # Realistic probabilistic recovery behavior for simulated retries
        if is_retry and prior_failure_category:
            recovery_odds = {
                "network_timeout": 0.84,
                "temporary_gateway_failure": 0.80,
                "bank_server_unavailable": 0.72,
                "expired_payment_session": 0.55,
                "insufficient_funds": 0.28,
                "authentication_failure": 0.22,
                "card_decline": 0.08,
            }.get(prior_failure_category, 0.45)

            if amount > 25000:
                recovery_odds = max(0.05, recovery_odds - 0.15)

            if self._rng.random() < recovery_odds:
                return GatewayChargeResult(
                    success=True,
                    gateway_name="simulated_gateway",
                    gateway_tx_ref=ref,
                    status="success",
                    latency_ms=latency,
                )
            cat = prior_failure_category
            return GatewayChargeResult(
                success=False,
                gateway_name="simulated_gateway",
                gateway_tx_ref=ref,
                status="failed",
                failure_category=cat,
                failure_reason=FAILURE_REASON_MESSAGES.get(cat, "Retry remained unsuccessful."),
                latency_ms=latency,
            )

        # Initial charge simulation (~72% success baseline)
        if self._rng.random() < 0.72:
            return GatewayChargeResult(
                success=True,
                gateway_name="simulated_gateway",
                gateway_tx_ref=ref,
                status="success",
                latency_ms=latency,
            )

        cat = forced_failure_category or self._rng.choice(list(FAILURE_REASON_MESSAGES.keys()))
        return GatewayChargeResult(
            success=False,
            gateway_name="simulated_gateway",
            gateway_tx_ref=ref,
            status="failed",
            failure_category=cat,
            failure_reason=FAILURE_REASON_MESSAGES[cat],
            latency_ms=latency,
        )


class RazorpayTestModeAdapter(PaymentGatewayAdapter):
    """Extension stub for Razorpay Test Mode API integration (never processes live payments)."""

    def __init__(self, key_id: str, key_secret: str) -> None:
        self.key_id = key_id
        self.key_secret = key_secret

    def charge(
        self,
        *,
        transaction_id: str,
        amount: float,
        currency: str,
        payment_method: str,
        is_retry: bool = False,
        prior_failure_category: Optional[str] = None,
        forced_outcome: Optional[str] = None,
        forced_failure_category: Optional[str] = None,
    ) -> GatewayChargeResult:
        raise NotImplementedError(
            "Razorpay Test Mode adapter requires explicit test credentials and verified SDK/API wiring. "
            "Keep SIMULATED_PAYMENT_MODE=true for local simulation."
        )


def get_payment_gateway(
    simulated: bool = True,
    seed: Optional[int] = None,
    razorpay_key_id: str = "",
    razorpay_key_secret: str = "",
) -> PaymentGatewayAdapter:
    """Factory returning SimulatedPaymentGateway or RazorpayTestModeAdapter when configured."""
    if simulated:
        return SimulatedPaymentGateway(seed=seed)
    if razorpay_key_id.strip() and razorpay_key_secret.strip():
        return RazorpayTestModeAdapter(razorpay_key_id.strip(), razorpay_key_secret.strip())
    raise RuntimeError(
        "Simulated payment mode is disabled and Razorpay Test credentials are not configured."
    )
