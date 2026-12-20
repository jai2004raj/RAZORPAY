import React, { useEffect, useState } from "react";
import { Database, FileText, Lock, ShieldCheck } from "lucide-react";
import { StatusBadge } from "../components/StatusBadge";
import { api } from "../services/api";
import type { MLMetricsReport, PageKey } from "../types";

export const FooterInfoPage: React.FC<{
  initialSection?: "overview" | "methodology" | "security";
  onNavigate: (page: PageKey) => void;
}> = ({ initialSection = "overview", onNavigate }) => {
  const [section, setSection] = useState<"overview" | "methodology" | "security">(initialSection);
  const [health, setHealth] = useState<{
    status: string;
    service: string;
    mode: string;
    simulated_payment_mode: boolean;
  } | null>(null);
  const [metrics, setMetrics] = useState<MLMetricsReport | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    api.getHealth().then(setHealth).catch(() => setHealth(null));
    api.getMLMetrics().then(setMetrics).catch(() => setMetrics(null));
  }, []);

  return (
    <div className="space-y-6">
      {/* Section Switcher */}
      <div className="flex flex-wrap border-b border-slate-200 dark:border-slate-800 gap-6 text-xs">
        <button
          onClick={() => setSection("overview")}
          className={`pb-2.5 font-medium border-b-2 transition ${
            section === "overview"
              ? "border-blue-600 text-slate-900 dark:text-white"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          System & Compliance Overview
        </button>
        <button
          onClick={() => setSection("methodology")}
          className={`pb-2.5 font-medium border-b-2 transition ${
            section === "methodology"
              ? "border-blue-600 text-slate-900 dark:text-white"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          ML Methodology & Limitations
        </button>
        <button
          onClick={() => setSection("security")}
          className={`pb-2.5 font-medium border-b-2 transition ${
            section === "security"
              ? "border-blue-600 text-slate-900 dark:text-white"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Security, Privacy & Guardrails
        </button>
      </div>

      {section === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <FileText className="h-4 w-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                RevivePay System Information
              </h2>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <dt className="text-slate-500">Product Name</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  RevivePay — Intelligent Payment Recovery
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Project Track & Version</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  Track 3 – AI Revenue Recovery · v1.0.0
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Frontend Stack</dt>
                <dd className="mt-0.5 text-slate-700 dark:text-slate-300">
                  React 18, TypeScript, Vite, Tailwind CSS, Recharts
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Backend & ML Stack</dt>
                <dd className="mt-0.5 text-slate-700 dark:text-slate-300">
                  Python 3.13, FastAPI, SQLAlchemy, Scikit-learn
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Gateway Execution Mode</dt>
                <dd className="mt-1">
                  <StatusBadge
                    value={health?.simulated_payment_mode ? "simulated" : "pending"}
                    variant="pill"
                  />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">API Health Status</dt>
                <dd className="mt-1">
                  <StatusBadge value={health?.status === "ok" ? "success" : "failed"} variant="pill" />
                </dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Simulation Boundary Notice
              </h2>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              RevivePay operates in a controlled simulation sandbox. All initial charges, recovery retries, and customer email/SMS reminders are simulated locally and never move real funds or transmit live messages.
            </p>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              An extension adapter (<code className="font-mono">RazorpayTestModeAdapter</code>) is included for future Test Mode integration using verified official API credentials.
            </p>
            <div className="pt-2 flex flex-wrap gap-3">
              <button
                onClick={() => onNavigate("settings")}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
              >
                Inspect Guardrail Settings
              </button>
              <button
                onClick={() => onNavigate("overview")}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                Return to Overview
              </button>
            </div>
          </div>
        </div>
      )}

      {section === "methodology" && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <Database className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              ML Methodology & Evaluation Limitations
            </h2>
          </div>
          <div className="space-y-3 text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              <strong>Dataset & Leakage Prevention:</strong> Recovery probabilities are scored using Logistic Regression and Random Forest pipelines trained on a reproducible synthetic dataset (
              <span className="font-mono">
                {metrics ? `${metrics.dataset.total_rows} rows, ${metrics.dataset.train_rows} train / ${metrics.dataset.test_rows} test` : "2,400 rows, 80/20 stratified split"}
              </span>
              ). Feature scaling and one-hot encoding are fit strictly on the training split inside Scikit-learn pipelines.
            </p>
            <p>
              <strong>Actual vs. Projected Separation:</strong> Dashboards and reports separate verified simulated recoveries (transactions whose simulated retry succeeded) from ML-estimated recoverable revenue (open cases multiplied by predicted recovery probability).
            </p>
            <p>
              <strong>Limitations:</strong> Synthetic training distributions illustrate workflow behavior and model comparison methodology; they do not represent guaranteed real-world bank or card-network recovery rates.
            </p>
          </div>
        </div>
      )}

      {section === "security" && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <Lock className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Security, Privacy & Deterministic Controls
            </h2>
          </div>
          <ul className="space-y-2.5 text-slate-600 dark:text-slate-300 list-disc pl-5 leading-relaxed">
            <li>
              <strong>No Sensitive Payment Credentials:</strong> Raw card numbers, CVVs, and banking credentials are never collected or persisted. Only masked labels (e.g., <span className="font-mono">Card •••• 4242</span>) are stored.
            </li>
            <li>
              <strong>Deterministic Financial Guardrails:</strong> Retry eligibility, retry caps, cooldown windows, hard-decline blocks, and high-value approval thresholds are enforced in deterministic backend rules—never delegated to an LLM.
            </li>
            <li>
              <strong>Idempotency & Audit Trail:</strong> Every retry and manual decision uses a unique idempotency key to prevent duplicate execution and is recorded in the immutable audit log.
            </li>
            <li>
              <strong>Consent-Checked Notifications:</strong> Simulated Email and SMS reminders validate customer opt-in preferences (<span className="font-mono">consent_email</span>, <span className="font-mono">consent_sms</span>) and mask recipient details.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
};
