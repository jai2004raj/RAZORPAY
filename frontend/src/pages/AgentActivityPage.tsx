import React, { useEffect, useMemo, useState } from "react";
import { Code2, RefreshCw, Search, X } from "lucide-react";
import { StatusBadge, formatDateTime, humanizeLabel } from "../components/StatusBadge";
import { api } from "../services/api";
import type { AgentLog } from "../types";

export const AgentActivityPage: React.FC = () => {
  const [logs, setLogs] = useState<AgentLog[]>([]);
  const [search, setSearch] = useState("");
  const [stepFilter, setStepFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [inspectLog, setInspectLog] = useState<AgentLog | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const rows = await api.getAgentLogs();
      setLogs(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (stepFilter !== "all" && l.step_name !== stepFilter) return false;
      if (!q) return true;
      return (
        l.run_id.toLowerCase().includes(q) ||
        (l.case_id || "").toLowerCase().includes(q) ||
        (l.transaction_id || "").toLowerCase().includes(q) ||
        l.reasoning.toLowerCase().includes(q) ||
        (l.tool_name || "").toLowerCase().includes(q)
      );
    });
  }, [logs, search, stepFilter]);

  return (
    <div className="space-y-4">
      {/* Search & Step Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search run ID, case, tool, summary..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-64 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by workflow step"
            value={stepFilter}
            onChange={(e) => setStepFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All workflow steps</option>
            <option value="detection">1. Detection</option>
            <option value="failure_analysis">2. Failure Analysis</option>
            <option value="ml_prediction">3. ML Prediction</option>
            <option value="recovery_decision">4. Recovery Decision</option>
            <option value="action_execution">5. Action Execution</option>
            <option value="outcome_tracking">6. Outcome Tracking</option>
          </select>
        </div>

        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Operational Log Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Run / Case</th>
              <th className="px-4 py-3 font-medium">Step</th>
              <th className="px-4 py-3 font-medium">Tool</th>
              <th className="px-4 py-3 font-medium">Operational Summary</th>
              <th className="px-4 py-3 font-medium">Engine</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Timestamp</th>
              <th className="px-4 py-3 font-medium text-right">Payload</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  Loading execution activity...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  No execution logs match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-mono font-medium text-slate-900 dark:text-white">
                      {log.case_id || `Case #${log.recovery_case_id}`}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{log.run_id}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                    {log.step_number}. {humanizeLabel(log.step_name)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    {log.tool_name || "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-md">
                    {log.reasoning}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                    {log.used_llm ? "LLM Assisted" : "Policy Rules"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <StatusBadge value={log.status} />
                  </td>
                  <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateTime(log.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => setInspectLog(log)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Code2 className="h-3 w-3" />
                      JSON
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Payload Inspector Modal */}
      {inspectLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold">
                  {inspectLog.run_id} · Step {inspectLog.step_number}: {humanizeLabel(inspectLog.step_name)}
                </h3>
                <p className="text-xs text-slate-500">Tool: {inspectLog.tool_name || "—"}</p>
              </div>
              <button onClick={() => setInspectLog(null)} aria-label="Close payload modal">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-medium text-slate-500 mb-1">Input Payload</div>
                <pre className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 overflow-x-auto font-mono text-[11px]">
                  {JSON.stringify(inspectLog.input_payload, null, 2)}
                </pre>
              </div>
              <div>
                <div className="font-medium text-slate-500 mb-1">Output Payload</div>
                <pre className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 overflow-x-auto font-mono text-[11px] max-h-60">
                  {JSON.stringify(inspectLog.output_payload, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
