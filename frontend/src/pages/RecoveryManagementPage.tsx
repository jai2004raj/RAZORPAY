import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Play, RefreshCw, Search, XCircle } from "lucide-react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge, formatDateTime, formatINR, humanizeLabel } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { api } from "../services/api";
import type { RecoveryCase, RecoveryCaseDetail, User } from "../types";

export const RecoveryManagementPage: React.FC<{
  user: User;
  initialCaseId?: string | null;
}> = ({ user, initialCaseId }) => {
  const { notify } = useToast();
  const [cases, setCases] = useState<RecoveryCase[]>([]);
  const [selected, setSelected] = useState<RecoveryCaseDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [inspectorTab, setInspectorTab] = useState<"steps" | "actions">("steps");
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmDecision, setConfirmDecision] = useState<"approve" | "reject" | null>(null);
  const [simOutcome, setSimOutcome] = useState<"auto" | "success" | "failed">("auto");
  const [operatorNote, setOperatorNote] = useState("");

  const canOperate = user.role === "admin" || user.role === "operator";

  const loadCases = async (preserveSelectedId?: string) => {
    setLoading(true);
    try {
      const rows = await api.getRecoveryCases({ status: statusFilter });
      setCases(rows);
      const targetId = preserveSelectedId || selected?.case_id || rows[0]?.case_id;
      if (targetId && rows.some((r) => r.case_id === targetId)) {
        const refreshed = await api.getRecoveryCaseDetail(targetId);
        setSelected(refreshed);
      } else if (rows.length > 0) {
        const first = await api.getRecoveryCaseDetail(rows[0].case_id);
        setSelected(first);
      } else {
        setSelected(null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load recovery cases.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCases(initialCaseId || undefined);
  }, [statusFilter, initialCaseId]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.case_id.toLowerCase().includes(q) ||
        (c.transaction_id || "").toLowerCase().includes(q) ||
        (c.customer_ref || "").toLowerCase().includes(q) ||
        (c.customer_name || "").toLowerCase().includes(q) ||
        c.failure_category.toLowerCase().includes(q)
    );
  }, [cases, search]);

  const selectCase = async (caseId: string) => {
    try {
      const detail = await api.getRecoveryCaseDetail(caseId);
      setSelected(detail);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not load recovery case.", "error");
    }
  };

  const handleAnalyze = async (caseId: string) => {
    setActionBusy(true);
    try {
      const res = await api.analyzeRecoveryCase(caseId, false);
      const pct = ((res.ml_probability || 0) * 100).toFixed(1);
      notify(
        `Case ${caseId} analysed (${pct}% predicted likelihood, strategy: ${humanizeLabel(
          res.recommended_strategy
        )}).`,
        "success"
      );
      await loadCases(caseId);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Case analysis failed.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmedDecision = async () => {
    if (!selected || !confirmDecision) return;
    setActionBusy(true);
    const caseId = selected.case_id;
    try {
      const res = await api.decideRecoveryCase(caseId, {
        decision: confirmDecision,
        execute_now: true,
        forced_retry_outcome:
          confirmDecision === "approve" && simOutcome !== "auto" ? simOutcome : undefined,
        note:
          operatorNote.trim() ||
          (confirmDecision === "approve"
            ? "Approved from Recovery Management console"
            : "Stopped by operator"),
      });
      notify(String(res.message || `Case ${caseId} updated (${res.status}).`), "success");
      setConfirmDecision(null);
      setSimOutcome("auto");
      setOperatorNote("");
      await loadCases(caseId);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Unable to update recovery case.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search case, TXN, customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-60 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter recovery cases by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All case statuses</option>
            <option value="detected">Detected</option>
            <option value="awaiting_approval">Awaiting Approval</option>
            <option value="retry_scheduled">Retry Scheduled</option>
            <option value="manual_review">Manual Review</option>
            <option value="recovered">Recovered</option>
            <option value="unsuccessful">Unsuccessful</option>
            <option value="stopped">Stopped</option>
          </select>
        </div>

        <button
          onClick={() => loadCases(selected?.case_id)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Queue
        </button>
      </div>

      {/* Master-Detail Operations Console */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Case Queue */}
        <div className="xl:col-span-7 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Case / Transaction</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Failure Cause</th>
                <th className="px-4 py-3 font-medium text-right">Likelihood</th>
                <th className="px-4 py-3 font-medium">Strategy</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Loading recovery cases...
                  </td>
                </tr>
              ) : filteredCases.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No recovery cases match the current filter.
                  </td>
                </tr>
              ) : (
                filteredCases.map((c) => {
                  const active = selected?.case_id === c.case_id;
                  return (
                    <tr
                      key={c.case_id}
                      onClick={() => selectCase(c.case_id)}
                      className={`cursor-pointer transition ${
                        active
                          ? "bg-blue-50/70 dark:bg-blue-950/30"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {c.case_id}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.transaction_id} · {c.customer_ref}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                        {formatINR(c.original_amount)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {humanizeLabel(c.failure_category)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {c.ml_probability !== null && c.ml_probability !== undefined
                          ? `${(c.ml_probability * 100).toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {humanizeLabel(c.recommended_strategy)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={c.status} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Operational Case Inspector */}
        <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-5">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a recovery case from the queue to inspect details and actions.
            </div>
          ) : (
            <>
              {/* Case Header */}
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="font-mono text-xs text-blue-600 dark:text-blue-400 font-medium">
                    {selected.case_id}
                  </div>
                  <h2 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-white">
                    {selected.customer_name} · <span className="tabular-nums">{formatINR(selected.original_amount)}</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selected.transaction_id} · {selected.customer_ref} · Attempts {selected.attempts_count}/{selected.max_retries}
                  </p>
                </div>
                <StatusBadge value={selected.status} variant="pill" />
              </div>

              {/* Structured Assessment Grid */}
              <dl className="grid grid-cols-2 gap-3 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5">
                <div>
                  <dt className="text-slate-500">Failure Category</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {humanizeLabel(selected.failure_category)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">ML Recovery Score</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-white">
                    {selected.ml_probability !== null && selected.ml_probability !== undefined
                      ? `${(selected.ml_probability * 100).toFixed(1)}%`
                      : "Pending evaluation"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Eligibility & Risk</dt>
                  <dd className="mt-0.5 flex items-center gap-2">
                    <span>{selected.eligible_for_auto_retry ? "Auto-retry eligible" : "Manual / notify"}</span>
                    {selected.risk_category && <StatusBadge value={selected.risk_category} />}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Selected Strategy</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {humanizeLabel(selected.recommended_strategy)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Next Scheduled Action</dt>
                  <dd className="mt-0.5 font-medium tabular-nums text-slate-900 dark:text-white">
                    {selected.next_retry_at ? formatDateTime(selected.next_retry_at) : "Immediate / On approval"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Last Updated</dt>
                  <dd className="mt-0.5 tabular-nums text-slate-600 dark:text-slate-300">
                    {formatDateTime(selected.last_action_at || selected.updated_at)}
                  </dd>
                </div>
              </dl>

              {selected.resolution_notes && (
                <div className="rounded-md border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium text-slate-900 dark:text-white">Outcome note: </span>
                  {selected.resolution_notes}
                </div>
              )}

              {/* Operator Controls */}
              {canOperate && (
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={actionBusy}
                    onClick={() => handleAnalyze(selected.case_id)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium transition"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${actionBusy ? "animate-spin" : ""}`} />
                    Analyse Case
                  </button>
                  {selected.status !== "recovered" && selected.status !== "stopped" && (
                    <>
                      <button
                        disabled={actionBusy}
                        onClick={() => setConfirmDecision("approve")}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium transition"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Approve & Execute Retry
                      </button>
                      <button
                        disabled={actionBusy}
                        onClick={() => setConfirmDecision("reject")}
                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-3 py-1.5 text-xs font-medium transition"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Stop Recovery
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Inspector Tabs: Execution Steps vs Action Audit */}
              <div>
                <div className="flex border-b border-slate-200 dark:border-slate-800 gap-4 text-xs">
                  <button
                    onClick={() => setInspectorTab("steps")}
                    className={`pb-2 font-medium border-b-2 transition ${
                      inspectorTab === "steps"
                        ? "border-blue-600 text-slate-900 dark:text-white"
                        : "border-transparent text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    Evaluation Steps ({selected.agent_logs.length})
                  </button>
                  <button
                    onClick={() => setInspectorTab("actions")}
                    className={`pb-2 font-medium border-b-2 transition ${
                      inspectorTab === "actions"
                        ? "border-blue-600 text-slate-900 dark:text-white"
                        : "border-transparent text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    Action Audit ({selected.actions.length})
                  </button>
                </div>

                {inspectorTab === "steps" ? (
                  <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {selected.agent_logs.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No evaluation recorded yet. Select "Analyse Case" to run policy and ML scoring.
                      </div>
                    ) : (
                      selected.agent_logs.map((log) => (
                        <div key={log.id} className="py-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {log.step_number}. {humanizeLabel(log.step_name)}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTime(log.created_at)}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {log.reasoning}
                          </p>
                          {log.tool_name && (
                            <div className="font-mono text-[10px] text-slate-400">
                              Tool: {log.tool_name}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {selected.actions.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No recovery actions executed yet.
                      </div>
                    ) : (
                      selected.actions.map((act) => (
                        <div key={act.id} className="py-2.5 text-xs flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                              <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span>{humanizeLabel(act.strategy_name)}</span>
                            </div>
                            <p className="text-slate-500 dark:text-slate-400">{act.result_summary}</p>
                            <div className="font-mono text-[10px] text-slate-400 truncate">
                              {act.idempotency_key}
                            </div>
                          </div>
                          <StatusBadge value={act.status} />
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDecision !== null}
        title={
          confirmDecision === "approve"
            ? "Approve and execute simulated retry?"
            : "Stop recovery for this case?"
        }
        description={
          confirmDecision === "approve" && selected
            ? `This will run an idempotent simulated payment retry for ${selected.case_id} (${formatINR(
                selected.original_amount
              )}) and log the result in the audit trail.`
            : selected
            ? `This will mark ${selected.case_id} as stopped and prevent further automatic or manual retries.`
            : ""
        }
        confirmLabel={confirmDecision === "approve" ? "Execute Simulated Retry" : "Stop Recovery"}
        tone={confirmDecision === "reject" ? "danger" : "primary"}
        busy={actionBusy}
        onConfirm={handleConfirmedDecision}
        onCancel={() => {
          setConfirmDecision(null);
          setSimOutcome("auto");
          setOperatorNote("");
        }}
      >
        <div className="space-y-3 text-xs">
          {confirmDecision === "approve" && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Simulated Retry Outcome
              </label>
              <select
                value={simOutcome}
                onChange={(e) => setSimOutcome(e.target.value as "auto" | "success" | "failed")}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="auto">Automatic (gateway probability)</option>
                <option value="success">Force Success (test recovery)</option>
                <option value="failed">Force Failure (test retry limit / escalation)</option>
              </select>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Operator Note (optional)
            </label>
            <input
              type="text"
              value={operatorNote}
              onChange={(e) => setOperatorNote(e.target.value)}
              placeholder={
                confirmDecision === "approve"
                  ? "e.g., Customer confirmed retry eligibility"
                  : "e.g., Hard decline verified; stopping retries"
              }
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            />
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
};
