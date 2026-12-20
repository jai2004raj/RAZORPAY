"""Reproducible synthetic dataset generator for payment recovery ML training."""

import json
from pathlib import Path
from typing import Dict

import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[3]
SYNTHETIC_CSV_PATH = PROJECT_ROOT / "data" / "synthetic" / "payment_recovery_synthetic.csv"
PROCESSED_SUMMARY_PATH = PROJECT_ROOT / "data" / "processed" / "dataset_summary.json"

PAYMENT_METHODS = ["upi", "card", "netbanking", "wallet"]
FAILURE_CATEGORIES = [
    "network_timeout",
    "temporary_gateway_failure",
    "bank_server_unavailable",
    "expired_payment_session",
    "insufficient_funds",
    "authentication_failure",
    "card_decline",
]


def generate_synthetic_recovery_dataset(
    n_samples: int = 2400,
    seed: int = 42,
    save_files: bool = True,
) -> pd.DataFrame:
    """Generate a reproducible synthetic dataset for payment recovery prediction.

    Note: Target labels are sampled from a probabilistic simulation model and must
    never be represented as real-world production recovery accuracy.
    """
    rng = np.random.default_rng(seed)

    failure_probs = [0.22, 0.18, 0.14, 0.14, 0.14, 0.10, 0.08]
    method_probs = [0.44, 0.30, 0.15, 0.11]

    failure_category = rng.choice(FAILURE_CATEGORIES, size=n_samples, p=failure_probs)
    payment_method = rng.choice(PAYMENT_METHODS, size=n_samples, p=method_probs)
    transaction_amount = np.round(rng.lognormal(mean=7.4, sigma=0.85, size=n_samples), 2)
    transaction_amount = np.clip(transaction_amount, 199.0, 75000.0)
    previous_attempts = rng.choice([0, 1, 2, 3, 4], size=n_samples, p=[0.20, 0.42, 0.22, 0.11, 0.05])
    hours_since_last_attempt = np.round(rng.exponential(scale=6.0, size=n_samples), 2)
    hours_since_last_attempt = np.clip(hours_since_last_attempt, 0.1, 72.0)
    transaction_hour = rng.integers(0, 24, size=n_samples)
    customer_success_rate = np.round(rng.beta(a=5.2, b=2.1, size=n_samples), 4)
    past_recoveries = rng.poisson(lam=1.2, size=n_samples)
    past_recoveries = np.clip(past_recoveries, 0, 6)

    category_logit = {
        "network_timeout": 1.35,
        "temporary_gateway_failure": 1.20,
        "bank_server_unavailable": 0.75,
        "expired_payment_session": 0.20,
        "insufficient_funds": -1.10,
        "authentication_failure": -1.35,
        "card_decline": -2.15,
    }
    method_logit = {
        "upi": 0.32,
        "wallet": 0.18,
        "card": 0.0,
        "netbanking": -0.15,
    }

    logits = np.zeros(n_samples, dtype=float)
    for i in range(n_samples):
        score = category_logit[failure_category[i]] + method_logit[payment_method[i]]
        score += 1.65 * (customer_success_rate[i] - 0.65)
        score += 0.18 * past_recoveries[i]
        score -= 0.48 * previous_attempts[i]
        score -= 0.000018 * transaction_amount[i]
        # Peak banking/business hours slightly more reliable than 2-4 AM maintenance
        if 1 <= transaction_hour[i] <= 4:
            score -= 0.25
        # Very stale retries (> 36h) decay slightly unless insufficient_funds
        if hours_since_last_attempt[i] > 36 and failure_category[i] != "insufficient_funds":
            score -= 0.25
        elif hours_since_last_attempt[i] >= 12 and failure_category[i] == "insufficient_funds":
            score += 0.35
        logits[i] = score

    # Add realistic unobserved variance
    logits += rng.normal(0.0, 0.45, size=n_samples)
    probs = 1.0 / (1.0 + np.exp(-logits))
    recovered = (rng.random(n_samples) < probs).astype(int)

    df = pd.DataFrame(
        {
            "transaction_amount": transaction_amount,
            "payment_method": payment_method,
            "failure_category": failure_category,
            "previous_attempts": previous_attempts,
            "hours_since_last_attempt": hours_since_last_attempt,
            "transaction_hour": transaction_hour,
            "customer_success_rate": customer_success_rate,
            "past_recoveries": past_recoveries,
            "recovered": recovered,
        }
    )

    if save_files:
        SYNTHETIC_CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
        PROCESSED_SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
        df.to_csv(SYNTHETIC_CSV_PATH, index=False)

        summary: Dict[str, object] = {
            "dataset_type": "synthetic_simulation",
            "seed": seed,
            "row_count": int(len(df)),
            "positive_recovery_rate": round(float(df["recovered"].mean()), 4),
            "failure_category_counts": {
                str(k): int(v) for k, v in df["failure_category"].value_counts().items()
            },
            "payment_method_counts": {
                str(k): int(v) for k, v in df["payment_method"].value_counts().items()
            },
            "note": (
                "Reproducible synthetic training dataset for RecoverAI MVP. "
                "Does not represent real merchant transaction distributions."
            ),
        }
        PROCESSED_SUMMARY_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    return df
