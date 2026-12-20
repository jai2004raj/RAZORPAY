# RevivePay — Database Design

RevivePay uses SQLAlchemy 2.0 ORM models (`backend/app/models/entities.py`) backed by SQLite by default (`recoverai.db`) and configurable to PostgreSQL via `DATABASE_URL`.

## Entity-Relationship Diagram

```mermaid
erDiagram
    USERS {
        int id PK
        string email UK
        string full_name
        string role
        string hashed_password
    }
    CUSTOMERS {
        int id PK
        string customer_ref UK
        string full_name
        string email
        string phone
        bool consent_email
        bool consent_sms
        float historical_success_rate
    }
    PAYMENTS {
        int id PK
        string transaction_id UK
        int customer_id FK
        float amount
        string payment_method
        string status
        string failure_category
    }
    PAYMENT_ATTEMPTS {
        int id PK
        int payment_id FK
        int attempt_number
        string status
        string gateway_tx_ref
        bool is_recovery_retry
    }
    RECOVERY_CASES {
        int id PK
        string case_id UK
        int payment_id FK
        int customer_id FK
        float ml_probability
        string recommended_strategy
        string status
        int attempts_count
        int max_retries
    }
    RECOVERY_ACTIONS {
        int id PK
        int recovery_case_id FK
        string idempotency_key UK
        string action_type
        string status
    }
    AGENT_EXECUTION_LOGS {
        int id PK
        string run_id
        int recovery_case_id FK
        int step_number
        string step_name
        string tool_name
    }
    NOTIFICATIONS {
        int id PK
        string notification_id UK
        int customer_id FK
        int payment_id FK
        int recovery_case_id FK
        string channel
        string status
    }
    ML_MODEL_PREDICTIONS {
        int id PK
        int payment_id FK
        int recovery_case_id FK
        string model_name
        float predicted_probability
    }
    AUDIT_LOGS {
        int id PK
        string event_id UK
        string actor
        string event_type
        string entity_id
    }

    CUSTOMERS ||--o{ PAYMENTS : makes
    PAYMENTS ||--o{ PAYMENT_ATTEMPTS : records
    PAYMENTS ||--o| RECOVERY_CASES : opens
    CUSTOMERS ||--o{ RECOVERY_CASES : owns
    RECOVERY_CASES ||--o{ RECOVERY_ACTIONS : tracks
    RECOVERY_CASES ||--o{ AGENT_EXECUTION_LOGS : logs
    CUSTOMERS ||--o{ NOTIFICATIONS : receives
    PAYMENTS ||--o{ NOTIFICATIONS : triggers
    RECOVERY_CASES ||--o{ ML_MODEL_PREDICTIONS : scores
```

## Security Notes

- Real card numbers, CVVs, and banking credentials are **never** stored; only masked method labels (e.g., `Card •••• 4242`, `UPI (ananya@okaxis)`) are persisted.
- Notification recipients are stored masked in `notifications.recipient_masked`.
