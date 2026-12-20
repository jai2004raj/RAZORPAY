import type {
  AgentLog,
  AnalyticsDashboard,
  AuditLogItem,
  Customer,
  FailurePolicy,
  MLMetricsReport,
  MLModelPredictionRecord,
  MLPredictionResponse,
  NotificationItem,
  Payment,
  PaymentDetail,
  RecoveryCase,
  RecoveryCaseDetail,
  SettingItem,
  User,
} from "../types";

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
const API_BASE = RAW_API_BASE ? `${RAW_API_BASE}/api/v1` : "/api/v1";
const TOKEN_KEY = "recoverai_token";
const USER_KEY = "recoverai_user";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveAuthSession(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        message = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () =>
    request<{
      status: string;
      service: string;
      mode: string;
      simulated_payment_mode: boolean;
    }>("/health"),

  login: (email: string, password: string) =>
    request<{ access_token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  demoLogin: (role: "admin" | "operator" | "viewer") =>
    request<{ access_token: string; user: User }>(`/auth/demo-login?role=${role}`, {
      method: "POST",
    }),

  getCustomers: () => request<Customer[]>("/customers"),

  getPayments: (params?: { status?: string; payment_method?: string; failure_category?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "all") qs.set("status", params.status);
    if (params?.payment_method && params.payment_method !== "all") qs.set("payment_method", params.payment_method);
    if (params?.failure_category && params.failure_category !== "all") qs.set("failure_category", params.failure_category);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<Payment[]>(`/payments${suffix}`);
  },

  getPaymentDetail: (transactionId: string) =>
    request<PaymentDetail>(`/payments/${encodeURIComponent(transactionId)}`),

  createPayment: (payload: {
    customer_ref?: string;
    amount: number;
    payment_method: string;
    payment_type: string;
    simulated_outcome?: string;
    failure_category?: string;
  }) =>
    request<Payment>("/payments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  generatePayments: (count = 5, failure_ratio = 0.6) =>
    request<Payment[]>("/payments/generate", {
      method: "POST",
      body: JSON.stringify({ count, failure_ratio }),
    }),

  getFailurePolicies: () => request<FailurePolicy[]>("/failures/policies"),

  predictML: (payload: {
    payment_id?: number;
    transaction_amount: number;
    payment_method: string;
    failure_category: string;
    previous_attempts: number;
    hours_since_last_attempt: number;
    transaction_hour: number;
    customer_success_rate: number;
    past_recoveries: number;
    model_name: string;
  }) =>
    request<MLPredictionResponse>("/ml/predict", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMLPredictions: () => request<MLModelPredictionRecord[]>("/ml/predictions"),

  getMLMetrics: () => request<MLMetricsReport>("/ml/metrics"),

  retrainML: () => request<MLMetricsReport>("/ml/retrain", { method: "POST" }),

  getRecoveryCases: (params?: { status?: string; failure_category?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "all") qs.set("status", params.status);
    if (params?.failure_category && params.failure_category !== "all") qs.set("failure_category", params.failure_category);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<RecoveryCase[]>(`/recovery/cases${suffix}`);
  },

  getRecoveryCaseDetail: (caseId: string) =>
    request<RecoveryCaseDetail>(`/recovery/cases/${encodeURIComponent(caseId)}`),

  analyzeRecoveryCase: (caseId: string, autoExecutePermitted = false, modelName?: string) =>
    request<{
      run_id: string;
      case_id: string;
      status: string;
      ml_probability: number | null;
      risk_category: string | null;
      recommended_strategy: string | null;
      steps: AgentLog[];
    }>(`/recovery/cases/${encodeURIComponent(caseId)}/analyze`, {
      method: "POST",
      body: JSON.stringify({
        auto_execute_permitted: autoExecutePermitted,
        model_name: modelName ?? null,
      }),
    }),

  decideRecoveryCase: (
    caseId: string,
    payload: {
      decision: "approve" | "reject";
      execute_now?: boolean;
      forced_retry_outcome?: "success" | "failed";
      note?: string;
    }
  ) =>
    request<Record<string, unknown>>(`/recovery/cases/${encodeURIComponent(caseId)}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAgentLogs: () => request<AgentLog[]>("/agent/logs"),

  getNotifications: () => request<NotificationItem[]>("/notifications"),

  generateNotification: (paymentId: number, channel: "email" | "sms", templateType?: string) =>
    request<NotificationItem>("/notifications/generate", {
      method: "POST",
      body: JSON.stringify({ payment_id: paymentId, channel, template_type: templateType }),
    }),

  getAnalyticsDashboard: (days?: number) =>
    request<AnalyticsDashboard>(days ? `/analytics/dashboard?days=${days}` : "/analytics/dashboard"),

  getAuditLogs: () => request<AuditLogItem[]>("/audit-logs"),

  getSettings: () => request<SettingItem[]>("/settings"),

  updateSettings: (updates: { key: string; value: string }[]) =>
    request<SettingItem[]>("/settings", {
      method: "PUT",
      body: JSON.stringify({ updates }),
    }),
};
