export type PageKey =
  | "overview"
  | "payments"
  | "failed"
  | "recovery"
  | "ml"
  | "agent"
  | "notifications"
  | "analytics"
  | "settings"
  | "info";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: "admin" | "operator" | "viewer";
  is_active: boolean;
}

export interface Customer {
  id: number;
  customer_ref: string;
  full_name: string;
  email: string;
  phone: string;
  segment: string;
  preferred_method: string;
  consent_email: boolean;
  consent_sms: boolean;
  historical_success_rate: number;
  total_payments: number;
  successful_payments: number;
  past_recoveries: number;
}

export interface StatusHistoryEntry {
  status: string;
  timestamp: string;
  note: string;
}

export interface Payment {
  id: number;
  transaction_id: string;
  customer_id: number;
  customer_ref?: string | null;
  customer_name?: string | null;
  amount: number;
  currency: string;
  payment_method: string;
  payment_method_label: string;
  payment_type: string;
  status: "success" | "failed" | "pending" | "recovered";
  failure_category?: string | null;
  failure_reason?: string | null;
  gateway_reference?: string | null;
  recovery_case_id?: string | null;
  recovery_status?: string | null;
  status_history: StatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface PaymentAttempt {
  id: number;
  attempt_number: number;
  gateway_name: string;
  status: string;
  failure_category?: string | null;
  failure_reason?: string | null;
  latency_ms: number;
  gateway_tx_ref: string;
  is_recovery_retry: boolean;
  created_at: string;
}

export interface PaymentDetail extends Payment {
  customer?: Customer | null;
  attempts: PaymentAttempt[];
  recovery_case_id?: string | null;
}

export interface FailurePolicy {
  category: string;
  display_name: string;
  severity: "soft" | "medium" | "hard";
  auto_retry_eligible: boolean;
  requires_manual_approval: boolean;
  recommended_wait_minutes: number;
  max_retries: number;
  default_strategy: string;
  description: string;
}

export interface RecoveryAction {
  id: number;
  idempotency_key: string;
  action_type: string;
  strategy_name: string;
  status: string;
  approved_by?: string | null;
  result_summary?: string | null;
  created_at: string;
  executed_at?: string | null;
}

export interface AgentLog {
  id: number;
  run_id: string;
  recovery_case_id: number;
  case_id?: string | null;
  transaction_id?: string | null;
  step_number: number;
  step_name: string;
  tool_name?: string | null;
  input_payload: Record<string, unknown>;
  output_payload: Record<string, unknown>;
  reasoning: string;
  used_llm: boolean;
  status: string;
  created_at: string;
}

export interface RecoveryCase {
  id: number;
  case_id: string;
  payment_id: number;
  transaction_id?: string | null;
  customer_id: number;
  customer_ref?: string | null;
  customer_name?: string | null;
  original_amount: number;
  failure_category: string;
  ml_probability?: number | null;
  risk_category?: string | null;
  recommended_strategy?: string | null;
  status: string;
  attempts_count: number;
  max_retries: number;
  eligible_for_auto_retry: boolean;
  next_retry_at?: string | null;
  last_action_at?: string | null;
  resolution_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecoveryCaseDetail extends RecoveryCase {
  actions: RecoveryAction[];
  agent_logs: AgentLog[];
}

export interface MLPredictionResponse {
  model_name: string;
  model_version: string;
  predicted_probability: number;
  recovery_eligible: boolean;
  risk_category: string;
  recommended_strategy: string;
  eligibility_reason: string;
  is_synthetic_model: boolean;
  disclaimer: string;
}

export interface MLModelPredictionRecord {
  id: number;
  payment_id?: number | null;
  recovery_case_id?: number | null;
  model_name: string;
  model_version: string;
  input_features: Record<string, unknown>;
  predicted_probability: number;
  recovery_eligible: boolean;
  risk_category: string;
  recommended_strategy: string;
  is_synthetic_model: boolean;
  created_at: string;
}

export interface ModelEvalMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1_score: number;
  roc_auc: number;
  confusion_matrix: number[][];
  top_features: { feature: string; importance: number }[];
}

export interface MLMetricsReport {
  model_version: string;
  trained_at: string;
  dataset: {
    source: string;
    total_rows: number;
    train_rows: number;
    test_rows: number;
    positive_rate: number;
    is_synthetic: boolean;
  };
  disclaimer: string;
  models: Record<string, ModelEvalMetrics>;
}

export interface NotificationItem {
  id: number;
  notification_id: string;
  customer_id: number;
  customer_ref?: string | null;
  customer_name?: string | null;
  payment_id: number;
  transaction_id?: string | null;
  recovery_case_id?: number | null;
  channel: "email" | "sms";
  recipient_masked: string;
  subject?: string | null;
  message_body: string;
  template_name: string;
  status: string;
  created_at: string;
}

export interface AnalyticsDashboard {
  kpis: {
    total_transactions: number;
    total_payment_volume: number;
    successful_payments: number;
    failed_payments: number;
    pending_payments: number;
    eligible_recovery_cases: number;
    payments_recovered: number;
    recovery_success_rate: number;
    total_revenue_recovered: number;
    estimated_recoverable_revenue: number;
    total_at_risk_revenue: number;
    pending_recovery_cases: number;
    unsuccessful_recovery_attempts: number;
    notifications_sent: number;
  };
  comparison?: {
    window_days: number;
    previous_transactions: number;
    previous_payment_volume: number;
    previous_revenue_recovered: number;
    previous_recovery_success_rate: number;
  } | null;
  charts: {
    timeline: {
      date: string;
      successful: number;
      failed: number;
      recovered: number;
      recovered_revenue: number;
      estimated_recoverable: number;
    }[];
    failure_categories: {
      category: string;
      count: number;
      amount: number;
      recovered: number;
    }[];
    strategy_performance: {
      strategy: string;
      cases: number;
      recovered: number;
      pending: number;
      unsuccessful: number;
      recovered_amount: number;
    }[];
    recovery_outcomes: {
      status: string;
      count: number;
    }[];
  };
  recent_failures: {
    transaction_id: string;
    customer_ref?: string | null;
    customer_name?: string | null;
    amount: number;
    payment_method: string;
    failure_category?: string | null;
    failure_reason?: string | null;
    recovery_case_id?: string | null;
    recovery_status?: string | null;
    created_at?: string | null;
  }[];
  recent_agent_activity: {
    id: number;
    run_id: string;
    case_id?: string | null;
    transaction_id?: string | null;
    step_number: number;
    step_name: string;
    tool_name?: string | null;
    reasoning: string;
    status: string;
    created_at?: string | null;
  }[];
  methodology_note: string;
}

export interface SettingItem {
  key: string;
  value: string;
  description: string;
}

export interface AuditLogItem {
  id: number;
  event_id: string;
  actor: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  status: string;
  created_at: string;
}
