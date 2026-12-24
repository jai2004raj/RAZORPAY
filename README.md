# RevivePay — Agentic AI-Powered Intelligent Payment Recovery and Revenue Optimisation System

**Track 3 – AI Revenue Recovery**

RevivePay is a full-stack, lightweight AI engineering system that helps online businesses analyse failed payments, predict recovery probability using Machine Learning, and orchestrate controlled, auditable payment recovery strategies through a safe simulated payment gateway.

---

## 1. Problem Statement & Objectives

Traditional payment systems notify merchants when a payment fails without explaining *why* it is recoverable, *how likely* a retry is to succeed, or *which* recovery action is safe. Blind retries on hard declines waste processing attempts and degrade customer experience.

**Objectives:**
- Classify payment failures into actionable categories with deterministic recovery eligibility policies.
- Train and compare lightweight ML models (Logistic Regression and Random Forest) without data leakage on a reproducible synthetic dataset.
- Coordinate a 6-step **Agentic AI Recovery Engine** using 7 controlled tools and deterministic financial guardrails.
- Execute safe simulated retries, personalized notifications (with consent checks), and human-in-the-loop approvals with full idempotency and audit logging.
- Clearly separate **verified simulated recovery revenue** from **ML-estimated recoverable revenue**.

---

## 2. Key Features

- **Payment Management & Simulator**: Create simulated payments, generate sample batches, search/filter transactions, inspect gateway attempts, and view full status histories.
- **Failure Classification**: Deterministic taxonomy covering `network_timeout`, `temporary_gateway_failure`, `bank_server_unavailable`, `expired_payment_session`, `insufficient_funds`, `authentication_failure`, and `card_decline`.
- **ML Prediction Centre**: Live probability scorer + Logistic Regression vs. Random Forest comparison (Accuracy, Precision, Recall, F1, ROC-AUC, Confusion Matrix, top drivers).
- **6-Step Agentic Recovery Engine**: Failure Detection → Failure Analysis → ML Prediction → Policy Decision → Controlled Action Execution → Outcome Tracking.
- **Intelligent Recovery Strategies**: `auto_retry`, `delayed_retry`, `send_notification`, `suggest_alt_method`, `manual_verification`, and `stop_recovery`.
- **Simulated Notification System**: Personalized Email & SMS templates enforcing customer `consent_email` / `consent_sms` preferences.
- **Revenue Analytics & Audit Trail**: Interactive Recharts dashboards, RBAC demo access (`admin`, `operator`, `viewer`), idempotency protection, configurable retry limits, and immutable audit logs.

---

## 3. Technology Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Recharts, Lucide React
- **Backend**: Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.0, Uvicorn
- **Machine Learning**: Scikit-learn, Pandas, NumPy, Joblib
- **Database**: SQLite (`recoverai.db` default) with configurable `DATABASE_URL` for PostgreSQL
- **Testing**: Pytest + FastAPI TestClient

---

## 4. System Architecture

See [documentation/architecture.md](documentation/architecture.md), [documentation/methodology.md](documentation/methodology.md), [documentation/database-design.md](documentation/database-design.md), and [documentation/evaluation.md](documentation/evaluation.md) for detailed architecture, ER, and workflow diagrams.

```
recoverai/
├── backend/
│   ├── app/
│   │   ├── api/          # Versioned REST endpoints (/api/v1)
│   │   ├── agents/       # 6-step Recovery Agent & 7 controlled tools
│   │   ├── core/         # Config, PBKDF2/HMAC auth, RBAC, rate limiter
│   │   ├── database/     # SQLAlchemy engine & demo seed loader
│   │   ├── ml/           # Synthetic generator, LR & RF pipelines, metrics
│   │   ├── models/       # 11 relational ORM tables
│   │   ├── payments/     # SimulatedPaymentGateway & Razorpay Test stub
│   │   ├── schemas/      # Pydantic request/response contracts
│   │   └── services/     # Payments, classifier, recovery, notifications, analytics, audit
│   ├── tests/            # Pytest suite
│   └── requirements.txt
├── frontend/             # React + Vite + TypeScript + Tailwind dashboard
├── data/                 # Synthetic CSV & processed summary
├── documentation/        # Architecture, methodology, DB design, evaluation docs
├── screenshots/          # UI screenshots directory
├── .env.example
└── README.md
```

---

## 5. Installation & Local Setup (Windows PowerShell)

### Prerequisites
- Python 3.13+
- Node.js 20+ (verified on v24.10.0)

### Step 1: Environment Configuration
Copy `.env.example` to `.env` if customizing settings (default SQLite & simulation settings work out of the box):
```powershell
Copy-Item recoverai/.env.example recoverai/.env
```

### Step 2: Backend Setup
```powershell
python -m venv recoverai/backend/.venv
recoverai/backend/.venv/Scripts/pip.exe install -r recoverai/backend/requirements.txt
```

Start the FastAPI backend (auto-creates `recoverai.db`, trains synthetic ML models on first boot, and seeds realistic demo data):
```powershell
Set-Location recoverai/backend
./.venv/Scripts/uvicorn.exe app.main:app --reload --port 8000
```
API docs are available at `http://127.0.0.1:8000/docs`.

### Step 3: Frontend Setup
In a second PowerShell terminal:
```powershell
Set-Location recoverai/frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

### Demo Credentials
Use the one-click **Demo Access** buttons on the login screen or sign in with:
- **Operator**: `operator@recoverai.demo` / `Operator@2026`
- **Admin**: `admin@recoverai.demo` / `RecoverAI@2026`
- **Viewer**: `viewer@recoverai.demo` / `Viewer@2026`

---

## 6. ML Methodology & Agentic AI Workflow

- **Dataset**: 2,400 synthetic samples (`seed=42`) split 80/20 (`train_test_split` with stratification) *before* scaling and one-hot encoding inside a Scikit-learn `Pipeline` to avoid data leakage.
- **Models**: Logistic Regression vs. Random Forest evaluated via Accuracy, Precision, Recall, F1-Score, ROC-AUC, and Confusion Matrix.
- **Agentic Guardrails**: The 6-step Recovery Agent invokes `payment_analysis_tool`, `recovery_prediction_tool`, `retry_eligibility_checker_tool`, `retry_scheduling_tool`, `notification_generation_tool`, `recovery_status_tracking_tool`, and `audit_logging_tool`. LLMs never control retry limits or financial execution.

---

## 7. Key API Endpoints (`/api/v1`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Health & simulation status |
| `POST` | `/auth/login`, `/auth/demo-login` | Authenticate and obtain bearer token |
| `GET/POST` | `/payments`, `/payments/generate` | List, search, create, or batch-generate simulated payments |
| `GET` | `/payments/{transaction_id}` | Full payment detail, attempts, and status history |
| `GET/POST` | `/failures/policies`, `/failures/classify` | View taxonomy rules or classify failure text |
| `POST/GET` | `/ml/predict`, `/ml/metrics`, `/ml/retrain` | Score recovery probability & inspect LR vs RF evaluation |
| `GET/POST` | `/recovery/cases`, `/recovery/cases/{case_id}/analyze`, `/decision` | Inspect cases, run 6-step agent, approve/reject retries |
| `GET/POST` | `/notifications`, `/notifications/generate` | View and simulate Email/SMS recovery messages |
| `GET` | `/analytics/dashboard` | KPIs and chart data separating actuals from estimates |
| `GET/PUT` | `/audit-logs`, `/settings` | View audit trail & update recovery policy thresholds |

---

## 8. Running Tests

From the `recoverai` root (or workspace root):
```powershell
recoverai/backend/.venv/Scripts/python.exe -m pytest recoverai/backend/tests/test_recoverai.py -v
```

---

## 9. Cloud Deployment

### Option A: Unified Vercel Deployment (Frontend + Python Serverless Backend)
1. Import **`jai2004raj/RAZORPAY`** in [Vercel](https://vercel.com/new) with **Root Directory** left blank (`.`):
   - Root `vercel.json` builds `frontend/` into `frontend/dist` and routes `/api/*` and `/docs` to `api/index.py`.
   - Root `requirements.txt` installs lightweight runtime dependencies (`fastapi`, `sqlalchemy`, `pydantic`, `numpy`, `httpx`) to stay within Vercel's 250 MB serverless bundle limit, automatically activating the pure-NumPy Logistic Regression & Random Forest fallback and `/tmp/recoverai.db`.
2. Add environment variables if needed (defaults work out of the box): `SECRET_KEY`, `SIMULATED_PAYMENT_MODE=true`. *(Leave `VITE_API_BASE_URL` unset since frontend and API share one Vercel domain.)*

### Option B: Render Backend + Vercel Frontend
1. **Deploy Backend on Render** (using `render.yaml`, `rootDir: backend`, full Scikit-learn + Pandas):
   - `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, Health Check `/api/v1/health`.
2. **Deploy Frontend on Vercel** (`Root Directory: frontend`, `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`).
3. Update `CORS_ORIGINS` on Render with your live Vercel URL.

---

## 10. Limitations & Future Enhancements

- **Limitations**: Uses synthetic ML training data and a simulated gateway/notification adapter; metrics demonstrate pipeline behavior rather than production issuer authorization rates.
- **Future Enhancements**: Verified Razorpay Test Mode webhook integration, PostgreSQL migration scripts, Redis-backed distributed rate limiting, and scheduled background retry workers.
