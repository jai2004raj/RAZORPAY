import React, { useEffect, useState } from "react";
import { Calendar, Download } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatINR, humanizeLabel } from "../components/StatusBadge";
import { api } from "../services/api";
import type { AnalyticsDashboard } from "../types";

const DATE_RANGES: { label: string; days?: number }[] = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 14 days", days: 14 },
  { label: "Last 30 days", days: 30 },
  { label: "All time", days: undefined },
];

export const AnalyticsPage: React.FC = () => {
  const [days, setDays] = useState<number | undefined>(undefined);
  const [data, setData] = useState<AnalyticsDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getAnalyticsDashboard(days)
      .then(setData)
      .finally(() => setLoading(false));
  }, [days]);

  const handleExportCSV = () => {
    if (!data) return;
    const rows = [
      ["Date", "SuccessfulCount", "RecoveredCount", "FailedCount", "SimulatedRecoveredINR", "EstimatedRecoverableINR"],
      ...data.charts.timeline.map((t) => [
        t.date,
        String(t.successful),
        String(t.recovered),
        String(t.failed),
        String(t.recovered_revenue),
        String(t.estimated_recoverable),
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recoverai-analytics-${days ? `${days}d` : "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return <div className="py-10 text-center text-xs text-slate-500">Loading analytics report...</div>;
  }

  if (!data) {
    return <div className="py-10 text-center text-xs text-rose-600">Unable to load analytics.</div>;
  }

  const { kpis, charts } = data;

  return (
    <div className="space-y-6">
      {/* Report Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
          <span className="px-2.5 text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
          </span>
          {DATE_RANGES.map((opt) => (
            <button
              key={opt.label}
              onClick={() => setDays(opt.days)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                days === opt.days
                  ? "bg-slate-900 text-white dark:bg-blue-600"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          onClick={handleExportCSV}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
        >
          <Download className="h-3.5 w-3.5" />
          Export Timeline CSV
        </button>
      </div>

      {/* Actual vs Projected Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
        <div className="p-4">
          <div className="text-xs text-slate-500">Verified Simulated Recovered</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(kpis.total_revenue_recovered)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.payments_recovered} recovered ({kpis.recovery_success_rate}%)
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">ML Projected Recoverable</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-blue-700 dark:text-blue-400">
            {formatINR(kpis.estimated_recoverable_revenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Open cases weighted by synthetic ML score
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total At-Risk Failed Volume</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums">
            {formatINR(kpis.total_at_risk_revenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.eligible_recovery_cases} eligible cases tracked
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Simulated Notifications</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums">
            {kpis.notifications_sent}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Consent-checked email & SMS logs
          </div>
        </div>
      </div>

      {/* Revenue Over Time */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Simulated Recovered Revenue vs. ML Estimates Over Time
        </h2>
        <p className="text-xs text-slate-500 mt-0.5 mb-4">
          Verified simulated recovery amounts plotted separately from open-case ML estimates
        </p>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={charts.timeline}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#64748b" }} />
              <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area
                type="monotone"
                dataKey="recovered_revenue"
                name="Simulated Recovered (INR)"
                stroke="#059669"
                fill="#059669"
                fillOpacity={0.16}
              />
              <Area
                type="monotone"
                dataKey="estimated_recoverable"
                name="ML Projected Recoverable (INR)"
                stroke="#2563eb"
                fill="#2563eb"
                fillOpacity={0.12}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Strategy Performance Chart + Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Recovery Strategy Outcomes
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={charts.strategy_performance.map((s) => ({
                  ...s,
                  label: humanizeLabel(s.strategy),
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#64748b" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="recovered" name="Recovered" fill="#059669" />
                <Bar dataKey="pending" name="Pending / Active" fill="#2563eb" />
                <Bar dataKey="unsuccessful" name="Unsuccessful / Stopped" fill="#94a3b8" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Strategy Performance Summary
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Strategy</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cases</th>
                  <th className="px-4 py-2.5 font-medium text-right">Recovered</th>
                  <th className="px-4 py-2.5 font-medium text-right">Pending</th>
                  <th className="px-4 py-2.5 font-medium text-right">Recovered Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {charts.strategy_performance.map((s) => (
                  <tr key={s.strategy}>
                    <td className="px-4 py-2.5 font-medium">{humanizeLabel(s.strategy)}</td>
                    <td className="px-4 py-2.5 text-right">{s.cases}</td>
                    <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                      {s.recovered}
                    </td>
                    <td className="px-4 py-2.5 text-right">{s.pending}</td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatINR(s.recovered_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-slate-500">{data.methodology_note}</p>
    </div>
  );
};
