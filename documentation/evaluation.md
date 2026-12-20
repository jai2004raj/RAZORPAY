# RevivePay — Evaluation Framework & Limitations

## 1. ML Evaluation Metrics

Both Logistic Regression and Random Forest are evaluated on a 20% stratified hold-out split (`480` test rows out of `2,400` synthetic rows) using:
- **Accuracy**
- **Precision**
- **Recall**
- **F1-Score**
- **ROC-AUC**
- **Confusion Matrix** (`[[TN, FP], [FN, TP]]`)

Runtime metrics and top feature importances are persisted to `backend/app/ml/artifacts/evaluation_metrics.json` and displayed in the **AI Prediction Centre** UI.

## 2. Separation of Actual vs. Estimated Results

- **Actual Simulated Revenue Recovered**: Sum of `payments.amount` where `payments.status == "recovered"` after a simulated retry succeeded.
- **Estimated Recoverable Revenue**: Sum of `original_amount * ml_probability` across open, unrecovered cases.

## 3. Known Limitations

1. Synthetic training data reflects modeled domain priors rather than real issuer/PSP authorization telemetry.
2. Gateway retries and customer email/SMS notifications are simulated locally; production deployment requires verified gateway webhooks, SMTP/SMS provider credentials, and formal compliance controls.
3. Single-process in-memory rate limiting is suited for local MVP deployment; multi-worker production setups should move rate limiting to Redis.
