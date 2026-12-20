# RevivePay — System Architecture

## 1. High-Level Architecture

RevivePay uses a decoupled three-tier architecture designed for lightweight local execution on 8 GB RAM without Docker or GPU dependencies:

```mermaid
flowchart LR
    UI["React + Vite + TypeScript UI\n(Tailwind + Recharts)"] -->|"/api/v1 REST (JSON)"| API["FastAPI Backend\n(Auth, Rate Limit, Validation)"]
    API --> SVC["Domain Services\n(Payments, Failure Classifier, Analytics, Notifications)"]
    API --> ML["Scikit-learn ML Engine\n(Logistic Regression & Random Forest)"]
    API --> AGENT["Agentic Recovery Engine\n(6-Step Workflow + 7 Controlled Tools)"]
    AGENT --> ML
    AGENT --> SVC
    AGENT --> GW["Payment Gateway Adapter\n(SimulatedPaymentGateway / Razorpay Test Stub)"]
    SVC --> DB[("SQLite (Default) / PostgreSQL\nvia SQLAlchemy ORM")]
    AGENT --> DB
```

## 2. Agentic AI Recovery Workflow

Every failed transaction goes through a deterministic-guarded 6-step orchestration pipeline:

```mermaid
flowchart TD
    S1["Step 1: Payment Failure Detection\nCreate/load RecoveryCase"] --> S2["Step 2: Failure Analysis\nClassify failure & inspect customer history"]
    S2 --> S3["Step 3: ML Prediction\nScore recovery probability & risk"]
    S3 --> S4["Step 4: Recovery Decision\nDeterministic policy guardrails + ML signal"]
    S4 --> S5["Step 5: Controlled Action Execution\nSchedule retry, simulate notification, or queue approval"]
    S5 --> S6["Step 6: Outcome Tracking\nUpdate case/payment state & immutable AuditLog"]
```

## 3. Safety & Control Boundaries

1. **Deterministic Policy Authority**: Retry limits (`max_retries`), cooldown windows, high-value thresholds (`>= ₹50,000`), and hard-decline blocks (`card_decline`, `authentication_failure`) are enforced strictly in Python code (`failure_classifier.py`).
2. **Idempotency Keys**: Every retry or approval action generates a unique `idempotency_key` stored in `recovery_actions` to prevent duplicate charges or retries.
3. **Optional LLM Layer**: External LLM APIs are disabled by default (`LLM_PROVIDER=none`) and only enrich decision explanation text when configured; they never modify financial limits or trigger unauthorized retries.
4. **Simulated Gateway Only**: `SimulatedPaymentGateway` handles all charges locally; `RazorpayTestModeAdapter` is provided as a clean extension boundary for future verified Test Mode integration.
