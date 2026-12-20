import React, { useEffect, useState } from "react";
import { ArrowUpRight, Calendar, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusBadge, formatDateTime, formatINR, humanizeLabel } from "../components/StatusBadge";
import { api } from "../services/api";
import type { AnalyticsDashboard, PageKey } from "../types";

const DATE_RANGES: { label: string; days?: number }[] = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 14 days", days: 14 },
  { label: "Last 30 days", days: 30 },
  { label: "All time", days: undefined },
];

export const OverviewPage: React.FC<{
  onNavigate: (page: PageKey) => void;
  onOpenCase: (caseId?: string | null) => void;
}> = ({ onNavigate, onOpenCase }) => {
  const [days, setDays] = useState<number | undefined>(undefined);
  const [data, setData] = useState<AnalyticsDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (windowDays?: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAnalyticsDashboard(windowDays);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load overview metrics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(days);
  }, [days]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] animate-pulse" />
        <div className="h-72 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-4 text-sm text-rose-700 dark:text-rose-300">
        {error || "Unable to load overview data."}
      </div>
    );
  }

  const { kpis, comparison, charts, recent_failures, recent_agent_activity } = data;

  const metrics = [
    {
      label: "Total Payment Volume",
      value: formatINR(kpis.total_payment_volume),
      note: comparison
        ? `Prior ${comparison.window_days}d: ${formatINR(comparison.previous_payment_volume)}`
        : `${kpis.total_transactions} total transactions`,
    },
    {
      label: "Successful Transactions",
      value: kpis.successful_payments.toLocaleString("en-IN"),
      note: `${kpis.pending_payments} pending settlement`,
    },
    {
      label: "Failed Transactions",
      value: kpis.failed_payments.toLocaleString("en-IN"),
      note: `${formatINR(kpis.total_at_risk_revenue)} total failed volume`,
    },
    {
      label: "Recovered Revenue",
      value: formatINR(kpis.total_revenue_recovered),
      note: `${kpis.payments_recovered} cases recovered (simulated)`,
      accent: "text-emerald-700 dark:text-emerald-400",
    },
    {
      label: "Recovery Success Rate",
      value: `${kpis.recovery_success_rate.toFixed(1)}%`,
      note: comparison
        ? `Prior ${comparison.window_days}d: ${comparison.previous_recovery_success_rate.toFixed(1)}%`
        : `${kpis.unsuccessful_recovery_attempts} unsuccessful or stopped`,
    },
    {
      label: "Pending Recovery Cases",
      value: kpis.pending_recovery_cases.toLocaleString("en-IN"),
      note: `Est. recoverable: ${formatINR(kpis.estimated_recoverable_revenue)}`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
          <span className="px-2.5 text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
          </span>
          {DATE_RANGES.map((opt) => {
            const active = days === opt.days;
            return (
              <button
                key={opt.label}
                onClick={() => setDays(opt.days)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white dark:bg-blue-600"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => load(days)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={() => onNavigate("recovery")}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium transition"
          >
            Review Recovery Queue
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Unified KPI Grid (single clean bordered strip rather than fragmented cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
        {metrics.map((m) => (
          <div key={m.label} className="p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</div>
            <div
              className={`mt-2 text-xl font-semibold tracking-tight tabular-nums ${
                m.accent || "text-slate-900 dark:text-white"
              }`}
            >
              {m.value}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {m.note}
            </div>
          </div>
        ))}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recovery Performance Over Time
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily successful, recovered, and unrecovered transaction counts
              </p>
            </div>
          </div>
          {charts.timeline.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No transactions in the selected period.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="successful" name="Successful" fill="#059669" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="recovered" name="Recovered" fill="#2563eb" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="failed" name="Failed" fill="#e11d48" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Payment Failure Categories
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total failure cases vs. recovered cases by root cause
            </p>
          </div>
          {charts.failure_categories.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No failure records in the selected period.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={charts.failure_categories.map((c) => ({
                    ...c,
                    label: humanizeLabel(c.category),
                  }))}
                  layout="vertical"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={145}
                    tick={{ fontSize: 11, fill: "#475569" }}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="count" name="Total Cases" fill="#64748b" radius={[0, 3, 3, 0]} />
                  <Bar dataKey="recovered" name="Recovered" fill="#059669" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Operational Split: Recent Payment Failures & Recent Agent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent Payment Failures
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest unrecovered failures awaiting action
              </p>
            </div>
            <button
              onClick={() => onNavigate("failed")}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              View all
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Transaction</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Recovery Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {recent_failures.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No active failed payments in this period.
                    </td>
                  </tr>
                ) : (
                  recent_failures.map((f) => (
                    <tr
                      key={f.transaction_id}
                      onClick={() => onOpenCase(f.recovery_case_id)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-2.5 font-mono text-slate-900 dark:text-slate-100">
                        {f.transaction_id}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                        {f.customer_ref}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                        {formatINR(f.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                        {humanizeLabel(f.failure_category)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge value={f.recovery_status || "detected"} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent Agent Activity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest recovery evaluations and policy checks
              </p>
            </div>
            <button
              onClick={() => onNavigate("agent")}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              View log
            </button>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {recent_agent_activity.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No agent activity recorded yet.
              </div>
            ) : (
              recent_agent_activity.map((item) => (
                <div key={item.id} className="px-5 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                      {item.case_id || item.run_id} · {humanizeLabel(item.step_name)}
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {formatDateTime(item.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.reasoning}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Methodology Footnote */}
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{data.methodology_note}</p>
    </div>
  );
};
