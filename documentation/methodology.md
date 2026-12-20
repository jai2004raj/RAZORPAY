# RevivePay — ML & Agentic Methodology

## 1. Failure Classification Taxonomy

RevivePay classifies every failed payment into one of seven categories via `backend/app/services/failure_classifier.py`:

| Category | Severity | Auto-Retry Eligible | Default Strategy |
|---|---|---|---|
| `network_timeout` | Soft | Yes | `auto_retry` |
| `temporary_gateway_failure` | Soft | Yes | `auto_retry` |
| `bank_server_unavailable` | Soft | Yes | `delayed_retry` |
| `expired_payment_session` | Medium | No | `send_notification` |
| `insufficient_funds` | Medium | No | `suggest_alt_method` |
| `authentication_failure` | Hard | No | `send_notification` |
| `card_decline` | Hard | No | `manual_verification` |

## 2. Reproducible Synthetic Dataset & Leakage Prevention

- **Dataset Generator**: `backend/app/ml/dataset_generator.py` creates 2,400 synthetic samples (`seed=42`) saved to `data/synthetic/payment_recovery_synthetic.csv`.
- **Input Features**:
  - `transaction_amount`, `previous_attempts`, `hours_since_last_attempt`, `transaction_hour`, `customer_success_rate`, `past_recoveries` (numerical)
  - `payment_method`, `failure_category` (categorical)
- **Leakage Prevention**:
  - `train_test_split(..., test_size=0.20, stratify=y, random_state=42)` runs **before** any preprocessing.
  - `StandardScaler` and `OneHotEncoder` inside a `scikit-learn` `ColumnTransformer` + `Pipeline` are fit strictly on `X_train`.
  - No post-recovery outcome columns are included in `X`.

## 3. Lightweight Models Compared

1. **Logistic Regression** (`max_iter=1000`) — interpretable linear baseline.
2. **Random Forest** (`n_estimators=120, max_depth=8, min_samples_leaf=4, n_jobs=1`) — non-linear ensemble tuned for low memory usage on 8 GB RAM systems.

> **Important**: All training metrics come from simulated synthetic data and must not be represented as real-world payment recovery accuracy.
