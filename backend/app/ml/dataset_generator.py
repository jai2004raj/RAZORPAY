"""Reproducible synthetic dataset generator for payment recovery ML training."""

from collections import Counter
import csv
import json
import os
from pathlib import Path
from typing import Any, Dict, List

import numpy as np

IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
PROJECT_ROOT = Path(__file__).resolve().parents[3]
DATA_BASE = Path("/tmp/recoverai_data") if IS_SERVERLESS else (PROJECT_ROOT / "data")
SYNTHETIC_CSV_PATH = DATA_BASE / "synthetic" / "payment_recovery_synthetic.csv"
PROCESSED_SUMMARY_PATH = DATA_BASE / "processed" / "dataset_summary.json"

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


def generate_synthetic_rows(
    n_samples: int = 2400,
    seed: int = 42,
    save_files: bool = True,
) -> List[Dict[str, Any]]:
    """Generate a reproducible synthetic dataset as row dictionaries using pure NumPy."""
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
        if 1 <= transaction_hour[i] <= 4:
            score -= 0.25
        if hours_since_last_attempt[i] > 36 and failure_category[i] != "insufficient_funds":
            score -= 0.25
        elif hours_since_last_attempt[i] >= 12 and failure_category[i] == "insufficient_funds":
            score += 0.35
        logits[i] = score

    logits += rng.normal(0.0, 0.45, size=n_samples)
    probs = 1.0 / (1.0 + np.exp(-logits))
    recovered = (rng.random(n_samples) < probs).astype(int)

    rows: List[Dict[str, Any]] = []
    for i in range(n_samples):
        rows.append(
            {
                "transaction_amount": float(transaction_amount[i]),
                "payment_method": str(payment_method[i]),
                "failure_category": str(failure_category[i]),
                "previous_attempts": int(previous_attempts[i]),
                "hours_since_last_attempt": float(hours_since_last_attempt[i]),
                "transaction_hour": int(transaction_hour[i]),
                "customer_success_rate": float(customer_success_rate[i]),
                "past_recoveries": int(past_recoveries[i]),
                "recovered": int(recovered[i]),
            }
        )

    if save_files:
        SYNTHETIC_CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
        PROCESSED_SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)

        fieldnames = list(rows[0].keys())
        with SYNTHETIC_CSV_PATH.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(rows)

        cat_counts = Counter(r["failure_category"] for r in rows)
        method_counts = Counter(r["payment_method"] for r in rows)
        summary: Dict[str, object] = {
            "dataset_type": "synthetic_simulation",
            "seed": seed,
            "row_count": int(len(rows)),
            "positive_recovery_rate": round(float(recovered.mean()), 4),
            "failure_category_counts": dict(cat_counts),
            "payment_method_counts": dict(method_counts),
            "note": (
                "Reproducible synthetic training dataset for RevivePay MVP. "
                "Does not represent real merchant transaction distributions."
            ),
        }
        PROCESSED_SUMMARY_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    return rows


def generate_synthetic_recovery_dataset(
    n_samples: int = 2400,
    seed: int = 42,
    save_files: bool = True,
):
    """Return synthetic dataset as a pandas DataFrame when pandas is installed."""
    import pandas as pd

    return pd.DataFrame(generate_synthetic_rows(n_samples=n_samples, seed=seed, save_files=save_files))
