"""Lightweight ML training, evaluation, and inference engine (Scikit-learn with pure-NumPy serverless fallback)."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

from app.ml.dataset_generator import SYNTHETIC_CSV_PATH, generate_synthetic_rows
from app.ml.numpy_models import (
    NumpyLogisticRegression,
    NumpyPreprocessor,
    NumpyRandomForest,
    compute_binary_metrics,
    stratified_split,
)
from app.services.failure_classifier import check_retry_eligibility, classify_failure

try:
    import joblib
    import pandas as pd
    from sklearn.compose import ColumnTransformer
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import (
        accuracy_score,
        confusion_matrix,
        f1_score,
        precision_score,
        recall_score,
        roc_auc_score,
    )
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler

    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False

IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
ARTIFACTS_DIR = (
    Path("/tmp/recoverai_ml_artifacts")
    if IS_SERVERLESS
    else (Path(__file__).resolve().parent / "artifacts")
)
METRICS_PATH = ARTIFACTS_DIR / "evaluation_metrics.json"
NUMPY_BUNDLE_PATH = ARTIFACTS_DIR / "numpy_models.json"
MODEL_PATHS = {
    "logistic_regression": ARTIFACTS_DIR / "logistic_regression.joblib",
    "random_forest": ARTIFACTS_DIR / "random_forest.joblib",
}

NUMERIC_FEATURES = [
    "transaction_amount",
    "previous_attempts",
    "hours_since_last_attempt",
    "transaction_hour",
    "customer_success_rate",
    "past_recoveries",
]
CATEGORICAL_FEATURES = ["payment_method", "failure_category"]
FEATURE_COLUMNS = NUMERIC_FEATURES + CATEGORICAL_FEATURES
MODEL_VERSION = "1.0.0-synthetic"
SYNTHETIC_DISCLAIMER = (
    "Predictions and evaluation metrics are generated using a synthetic simulation dataset "
    "and do not represent guaranteed real-world recovery accuracy."
)

_LOADED_SKLEARN_MODELS: Dict[str, Any] = {}
_LOADED_NUMPY_BUNDLE: Optional[Dict[str, Any]] = None


def _build_sklearn_preprocessor():
    return ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES),
        ]
    )


def _evaluate_sklearn_model(pipeline: Any, X_test: Any, y_test: Any) -> Dict[str, Any]:
    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1]
    cm = confusion_matrix(y_test, y_pred).tolist()
    return {
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
        "confusion_matrix": cm,
    }


def _extract_sklearn_feature_importance(pipeline: Any, model_name: str) -> List[Dict[str, Any]]:
    preprocessor = pipeline.named_steps["preprocessor"]
    estimator = pipeline.named_steps["classifier"]
    names = list(preprocessor.get_feature_names_out())

    if model_name == "random_forest":
        raw_scores = estimator.feature_importances_
    else:
        raw_scores = abs(estimator.coef_[0])

    paired = [
        {"feature": name.replace("num__", "").replace("cat__", ""), "importance": round(float(score), 4)}
        for name, score in zip(names, raw_scores)
    ]
    paired.sort(key=lambda item: item["importance"], reverse=True)
    return paired[:8]


def _extract_numpy_feature_importance(
    feature_names: List[str],
    raw_scores: np.ndarray,
) -> List[Dict[str, Any]]:
    paired = [
        {"feature": name, "importance": round(float(score), 4)}
        for name, score in zip(feature_names, raw_scores)
    ]
    paired.sort(key=lambda item: item["importance"], reverse=True)
    return paired[:8]


def _train_numpy_models(rows: List[Dict[str, Any]], seed: int = 42, save_artifacts: bool = True) -> Dict[str, Any]:
    global _LOADED_NUMPY_BUNDLE
    y_all = np.array([int(r["recovered"]) for r in rows], dtype=int)
    train_rows, test_rows, y_train, y_test = stratified_split(rows, y_all, test_size=0.20, seed=seed)

    # Fit preprocessor strictly on train_rows to prevent data leakage
    preprocessor = NumpyPreprocessor(NUMERIC_FEATURES, CATEGORICAL_FEATURES)
    X_train = preprocessor.fit_transform(train_rows)
    X_test = preprocessor.transform(test_rows)

    lr = NumpyLogisticRegression().fit(X_train, y_train.astype(np.float64))
    rf = NumpyRandomForest(n_estimators=25, max_depth=6, min_samples_leaf=8, seed=seed).fit(X_train, y_train)

    lr_probs = lr.predict_proba(X_test)[:, 1]
    rf_probs = rf.predict_proba(X_test)[:, 1]

    lr_eval = compute_binary_metrics(y_test, lr_probs)
    lr_eval["top_features"] = _extract_numpy_feature_importance(
        preprocessor.feature_names_, np.abs(lr.weights_)
    )
    rf_eval = compute_binary_metrics(y_test, rf_probs)
    rf_eval["top_features"] = _extract_numpy_feature_importance(
        preprocessor.feature_names_, rf.feature_importances_
    )

    metrics_report: Dict[str, Any] = {
        "model_version": f"{MODEL_VERSION}-numpy",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "source": str(SYNTHETIC_CSV_PATH.name),
            "total_rows": int(len(rows)),
            "train_rows": int(len(train_rows)),
            "test_rows": int(len(test_rows)),
            "positive_rate": round(float(y_all.mean()), 4),
            "is_synthetic": True,
        },
        "disclaimer": SYNTHETIC_DISCLAIMER,
        "models": {
            "logistic_regression": lr_eval,
            "random_forest": rf_eval,
        },
    }

    bundle = {
        "preprocessor": preprocessor,
        "logistic_regression": lr,
        "random_forest": rf,
    }
    _LOADED_NUMPY_BUNDLE = bundle

    if save_artifacts:
        ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        NUMPY_BUNDLE_PATH.write_text(
            json.dumps(
                {
                    "preprocessor": preprocessor.to_dict(),
                    "logistic_regression": lr.to_dict(),
                    "random_forest": rf.to_dict(),
                }
            ),
            encoding="utf-8",
        )
        METRICS_PATH.write_text(json.dumps(metrics_report, indent=2), encoding="utf-8")

    return metrics_report


def train_and_evaluate_models(seed: int = 42, force_numpy: bool = False) -> Dict[str, Any]:
    """Train Logistic Regression & Random Forest on strictly split synthetic data."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    rows = generate_synthetic_rows(n_samples=2400, seed=seed, save_files=True)

    if not HAS_SKLEARN or force_numpy:
        return _train_numpy_models(rows, seed=seed, save_artifacts=not force_numpy)

    df = pd.DataFrame(rows)
    X = df[FEATURE_COLUMNS]
    y = df["recovered"]

    # Strict train/test separation before any scaler/encoder fitting to prevent data leakage
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, stratify=y, random_state=seed
    )

    models = {
        "logistic_regression": Pipeline(
            steps=[
                ("preprocessor", _build_sklearn_preprocessor()),
                ("classifier", LogisticRegression(max_iter=1000, random_state=seed)),
            ]
        ),
        "random_forest": Pipeline(
            steps=[
                ("preprocessor", _build_sklearn_preprocessor()),
                (
                    "classifier",
                    RandomForestClassifier(
                        n_estimators=120, max_depth=8, min_samples_leaf=4, random_state=seed, n_jobs=1
                    ),
                ),
            ]
        ),
    }

    metrics_report: Dict[str, Any] = {
        "model_version": MODEL_VERSION,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "source": str(SYNTHETIC_CSV_PATH.name),
            "total_rows": int(len(df)),
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "positive_rate": round(float(y.mean()), 4),
            "is_synthetic": True,
        },
        "disclaimer": SYNTHETIC_DISCLAIMER,
        "models": {},
    }

    for name, pipeline in models.items():
        pipeline.fit(X_train, y_train)
        eval_scores = _evaluate_sklearn_model(pipeline, X_test, y_test)
        eval_scores["top_features"] = _extract_sklearn_feature_importance(pipeline, name)
        metrics_report["models"][name] = eval_scores

        joblib.dump(pipeline, MODEL_PATHS[name])
        _LOADED_SKLEARN_MODELS[name] = pipeline

    METRICS_PATH.write_text(json.dumps(metrics_report, indent=2), encoding="utf-8")
    return metrics_report


def ensure_models_ready() -> None:
    """Ensure trained model artifacts and evaluation metrics exist."""
    if HAS_SKLEARN:
        if all(path.exists() for path in MODEL_PATHS.values()) and METRICS_PATH.exists():
            return
    else:
        if NUMPY_BUNDLE_PATH.exists() and METRICS_PATH.exists():
            return
    train_and_evaluate_models()


def _get_numpy_bundle() -> Dict[str, Any]:
    global _LOADED_NUMPY_BUNDLE
    if _LOADED_NUMPY_BUNDLE is None:
        ensure_models_ready()
        if _LOADED_NUMPY_BUNDLE is None:
            raw = json.loads(NUMPY_BUNDLE_PATH.read_text(encoding="utf-8"))
            _LOADED_NUMPY_BUNDLE = {
                "preprocessor": NumpyPreprocessor.from_dict(raw["preprocessor"]),
                "logistic_regression": NumpyLogisticRegression.from_dict(raw["logistic_regression"]),
                "random_forest": NumpyRandomForest.from_dict(raw["random_forest"]),
            }
    return _LOADED_NUMPY_BUNDLE


def get_model(model_name: str = "random_forest") -> Any:
    """Load and cache a trained scikit-learn pipeline."""
    if model_name not in MODEL_PATHS:
        model_name = "random_forest"
    if model_name not in _LOADED_SKLEARN_MODELS:
        ensure_models_ready()
        _LOADED_SKLEARN_MODELS[model_name] = joblib.load(MODEL_PATHS[model_name])
    return _LOADED_SKLEARN_MODELS[model_name]


def get_evaluation_metrics() -> Dict[str, Any]:
    """Return persisted train/test evaluation comparison for LR vs Random Forest."""
    ensure_models_ready()
    return json.loads(METRICS_PATH.read_text(encoding="utf-8"))


def choose_strategy_from_prediction(
    *,
    probability: float,
    failure_category: str,
    previous_attempts: int,
    max_retries: int,
    amount: float,
    high_value_threshold: float = 50000.0,
) -> Dict[str, Any]:
    """Combine ML probability with deterministic failure policy to recommend a strategy."""
    eligibility = check_retry_eligibility(
        failure_category=failure_category,
        attempts_count=previous_attempts,
        max_retries=max_retries,
        amount=amount,
        high_value_threshold=high_value_threshold,
    )
    policy = classify_failure(failure_category=failure_category)

    if previous_attempts >= max_retries:
        strategy = "stop_recovery"
        risk = "high"
    elif policy.severity == "hard":
        strategy = "manual_verification" if policy.category == "card_decline" else "send_notification"
        risk = "high"
    elif policy.category == "insufficient_funds":
        strategy = "suggest_alt_method" if probability < 0.55 else "delayed_retry"
        risk = "medium" if probability >= 0.4 else "high"
    elif policy.category == "expired_payment_session":
        strategy = "send_notification"
        risk = "medium" if probability >= 0.45 else "high"
    else:
        if probability >= 0.68 and eligibility["auto_retry_allowed"]:
            strategy = "auto_retry"
            risk = "low"
        elif probability >= 0.45:
            strategy = "delayed_retry"
            risk = "medium"
        else:
            strategy = "manual_verification"
            risk = "high"

    return {
        "recovery_eligible": bool(eligibility["eligible"]),
        "risk_category": risk,
        "recommended_strategy": strategy,
        "eligibility_reason": str(eligibility["reason"]),
    }


def predict_recovery(
    *,
    transaction_amount: float,
    payment_method: str,
    failure_category: str,
    previous_attempts: int,
    hours_since_last_attempt: float,
    transaction_hour: int,
    customer_success_rate: float,
    past_recoveries: int,
    model_name: str = "random_forest",
    max_retries: int = 3,
    high_value_threshold: float = 50000.0,
    force_numpy: bool = False,
) -> Dict[str, Any]:
    """Predict recovery probability and recommended recovery strategy."""
    resolved_model = model_name if model_name in MODEL_PATHS else "random_forest"
    row = {
        "transaction_amount": float(transaction_amount),
        "payment_method": payment_method.lower(),
        "failure_category": failure_category.lower(),
        "previous_attempts": int(previous_attempts),
        "hours_since_last_attempt": float(hours_since_last_attempt),
        "transaction_hour": int(transaction_hour),
        "customer_success_rate": float(customer_success_rate),
        "past_recoveries": int(past_recoveries),
    }

    if HAS_SKLEARN and not force_numpy:
        pipeline = get_model(resolved_model)
        features_df = pd.DataFrame([row])
        prob = float(pipeline.predict_proba(features_df)[0][1])
        version = MODEL_VERSION
    else:
        if _LOADED_NUMPY_BUNDLE is None and force_numpy:
            train_and_evaluate_models(force_numpy=True)
        bundle = _get_numpy_bundle()
        X_vec = bundle["preprocessor"].transform([row])
        prob = float(bundle[resolved_model].predict_proba(X_vec)[0][1])
        version = f"{MODEL_VERSION}-numpy"

    prob = round(min(max(prob, 0.01), 0.99), 4)

    decision = choose_strategy_from_prediction(
        probability=prob,
        failure_category=failure_category,
        previous_attempts=previous_attempts,
        max_retries=max_retries,
        amount=transaction_amount,
        high_value_threshold=high_value_threshold,
    )

    return {
        "model_name": resolved_model,
        "model_version": version,
        "predicted_probability": prob,
        "recovery_eligible": decision["recovery_eligible"],
        "risk_category": decision["risk_category"],
        "recommended_strategy": decision["recommended_strategy"],
        "eligibility_reason": decision["eligibility_reason"],
        "is_synthetic_model": True,
        "disclaimer": SYNTHETIC_DISCLAIMER,
    }
