"""Pydantic schemas for RecoverAI API requests and responses."""

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=4, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool

    model_config = {"from_attributes": True}


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class CustomerOut(BaseModel):
    id: int
    customer_ref: str
    full_name: str
    email: str
    phone: str
    segment: str
    preferred_method: str
    consent_email: bool
    consent_sms: bool
    historical_success_rate: float
    total_payments: int
    successful_payments: int
    past_recoveries: int

    model_config = {"from_attributes": True}


class PaymentAttemptOut(BaseModel):
    id: int
    attempt_number: int
    gateway_name: str
    status: str
    failure_category: Optional[str] = None
    failure_reason: Optional[str] = None
    latency_ms: int
    gateway_tx_ref: str
    is_recovery_retry: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class PaymentCreateRequest(BaseModel):
    customer_ref: Optional[str] = None
    amount: float = Field(..., gt=0, le=10_000_000)
    currency: str = Field(default="INR", max_length=8)
    payment_method: str = Field(default="upi", pattern="^(upi|card|netbanking|wallet)$")
    payment_method_label: Optional[str] = Field(default=None, max_length=120)
    payment_type: str = Field(default="subscription", pattern="^(subscription|one_time|checkout)$")
    simulated_outcome: Optional[str] = Field(default=None, pattern="^(success|failed|pending)$")
    failure_category: Optional[str] = None


class PaymentGenerateRequest(BaseModel):
    count: int = Field(default=5, ge=1, le=50)
    failure_ratio: float = Field(default=0.5, ge=0.0, le=1.0)


class PaymentOut(BaseModel):
    id: int
    transaction_id: str
    customer_id: int
    customer_ref: Optional[str] = None
    customer_name: Optional[str] = None
    amount: float
    currency: str
    payment_method: str
    payment_method_label: str
    payment_type: str
    status: str
    failure_category: Optional[str] = None
    failure_reason: Optional[str] = None
    gateway_reference: Optional[str] = None
    recovery_case_id: Optional[str] = None
    recovery_status: Optional[str] = None
    status_history: List[Dict[str, Any]]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class PaymentDetailOut(PaymentOut):
    customer: Optional[CustomerOut] = None
    attempts: List[PaymentAttemptOut] = []


class FailurePolicyOut(BaseModel):
    category: str
    display_name: str
    severity: str
    auto_retry_eligible: bool
    requires_manual_approval: bool
    recommended_wait_minutes: int
    max_retries: int
    default_strategy: str
    description: str


class MLPredictionRequest(BaseModel):
    payment_id: Optional[int] = None
    transaction_amount: float = Field(..., gt=0)
    payment_method: str = Field(default="upi")
    failure_category: str = Field(default="network_timeout")
    previous_attempts: int = Field(default=1, ge=0, le=20)
    hours_since_last_attempt: float = Field(default=1.0, ge=0.0, le=720.0)
    transaction_hour: int = Field(default=14, ge=0, le=23)
    customer_success_rate: float = Field(default=0.75, ge=0.0, le=1.0)
    past_recoveries: int = Field(default=1, ge=0, le=100)
    model_name: str = Field(default="random_forest", pattern="^(logistic_regression|random_forest)$")


class MLPredictionOut(BaseModel):
    model_name: str
    model_version: str
    predicted_probability: float
    recovery_eligible: bool
    risk_category: str
    recommended_strategy: str
    eligibility_reason: str
    is_synthetic_model: bool = True
    disclaimer: str


class MLModelPredictionRecordOut(BaseModel):
    id: int
    payment_id: Optional[int] = None
    recovery_case_id: Optional[int] = None
    model_name: str
    model_version: str
    input_features: Dict[str, Any]
    predicted_probability: float
    recovery_eligible: bool
    risk_category: str
    recommended_strategy: str
    is_synthetic_model: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class RecoveryActionOut(BaseModel):
    id: int
    idempotency_key: str
    action_type: str
    strategy_name: str
    status: str
    approved_by: Optional[str] = None
    result_summary: Optional[str] = None
    created_at: datetime
    executed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class AgentLogOut(BaseModel):
    id: int
    run_id: str
    recovery_case_id: int
    case_id: Optional[str] = None
    transaction_id: Optional[str] = None
    step_number: int
    step_name: str
    tool_name: Optional[str] = None
    input_payload: Dict[str, Any]
    output_payload: Dict[str, Any]
    reasoning: str
    used_llm: bool
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class RecoveryCaseOut(BaseModel):
    id: int
    case_id: str
    payment_id: int
    transaction_id: Optional[str] = None
    customer_id: int
    customer_ref: Optional[str] = None
    customer_name: Optional[str] = None
    original_amount: float
    failure_category: str
    ml_probability: Optional[float] = None
    risk_category: Optional[str] = None
    recommended_strategy: Optional[str] = None
    status: str
    attempts_count: int
    max_retries: int
    eligible_for_auto_retry: bool
    next_retry_at: Optional[datetime] = None
    last_action_at: Optional[datetime] = None
    resolution_notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class RecoveryCaseDetailOut(RecoveryCaseOut):
    actions: List[RecoveryActionOut] = []
    agent_logs: List[AgentLogOut] = []


class AgentAnalyzeRequest(BaseModel):
    auto_execute_permitted: bool = False
    model_name: Optional[str] = Field(default=None, pattern="^(logistic_regression|random_forest)$")


class RecoveryApprovalRequest(BaseModel):
    decision: str = Field(..., pattern="^(approve|reject)$")
    execute_now: bool = True
    forced_retry_outcome: Optional[str] = Field(default=None, pattern="^(success|failed)$")
    note: Optional[str] = Field(default=None, max_length=500)


class NotificationGenerateRequest(BaseModel):
    payment_id: int
    channel: str = Field(default="email", pattern="^(email|sms)$")
    template_type: Optional[str] = None


class NotificationOut(BaseModel):
    id: int
    notification_id: str
    customer_id: int
    customer_ref: Optional[str] = None
    customer_name: Optional[str] = None
    payment_id: int
    transaction_id: Optional[str] = None
    recovery_case_id: Optional[int] = None
    channel: str
    recipient_masked: str
    subject: Optional[str] = None
    message_body: str
    template_name: str
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class SettingUpdateItem(BaseModel):
    key: str
    value: str


class SettingsUpdateRequest(BaseModel):
    updates: List[SettingUpdateItem]


class AuditLogOut(BaseModel):
    id: int
    event_id: str
    actor: str
    event_type: str
    entity_type: str
    entity_id: str
    details: Dict[str, Any]
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}
