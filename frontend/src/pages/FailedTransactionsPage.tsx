import React, { useEffect, useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, ChevronUp, Search } from "lucide-react";
import { StatusBadge, formatDateTime, formatINR, humanizeLabel } from "../components/StatusBadge";
import { api } from "../services/api";
import type { FailurePolicy, PageKey, Payment } from "../types";

export const FailedTransactionsPage: React.FC<{
  onNavigate: (page: PageKey) => void;
  onOpenCase: (caseId?: string | null) => void;
}> = ({ onNavigate, onOpenCase }) => {
  const [failedPayments, setFailedPayments] = useState<Payment[]>([]);
  const [policies, setPolicies] = useState<Record<string, FailurePolicy>>({});
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showMatrix, setShowMatrix] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [rows, pols] = await Promise.all([
        api.getPayments({ status: "failed", failure_category: categoryFilter, search }),
        api.getFailurePolicies(),
      ]);
      setFailedPayments(rows);
      const map: Record<string, FailurePolicy> = {};
      for (const p of pols) map[p.category] = p;
      setPolicies(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [categoryFilter]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search failed TXN, customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-56 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by failure category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All failure categories</option>
            {Object.values(policies).map((pol) => (
              <option key={pol.category} value={pol.category}>
                {pol.display_name}
              </option>
            ))}
          </select>
          <button
            onClick={load}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Apply
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowMatrix((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <BookOpen className="h-3.5 w-3.5 text-slate-500" />
            Eligibility Policy Rules
            {showMatrix ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => onNavigate("recovery")}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium"
          >
            Open Recovery Queue
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Deterministic Policy Matrix */}
      {showMatrix && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 font-medium">Severity</th>
                <th className="px-4 py-2.5 font-medium">Auto-Retry</th>
                <th className="px-4 py-2.5 font-medium">Max Retries</th>
                <th className="px-4 py-2.5 font-medium">Default Strategy</th>
                <th className="px-4 py-2.5 font-medium">Rule Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {Object.values(policies).map((pol) => (
                <tr key={pol.category}>
                  <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                    {pol.display_name}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge value={pol.severity} />
                  </td>
                  <td className="px-4 py-2.5">
                    {pol.auto_retry_eligible ? "Permitted" : "Blocked"}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{pol.max_retries}</td>
                  <td className="px-4 py-2.5">{humanizeLabel(pol.default_strategy)}</td>
                  <td className="px-4 py-2.5 text-slate-500">{pol.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Failed Transactions Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Transaction ID</th>
              <th className="px-4 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
              <th className="px-4 py-3 font-medium">Method</th>
              <th className="px-4 py-3 font-medium">Failure Category</th>
              <th className="px-4 py-3 font-medium">Eligibility</th>
              <th className="px-4 py-3 font-medium">Recovery Status</th>
              <th className="px-4 py-3 font-medium">Timestamp</th>
              <th className="px-4 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  Loading failed transactions...
                </td>
              </tr>
            ) : failedPayments.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  No failed transactions match the current filter.
                </td>
              </tr>
            ) : (
              failedPayments.map((p) => {
                const pol = p.failure_category ? policies[p.failure_category] : undefined;
                return (
                  <tr key={p.transaction_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {p.transaction_id}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium">{p.customer_ref}</div>
                      <div className="text-[11px] text-slate-500">{p.customer_name}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                      {formatINR(p.amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{p.payment_method_label}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {humanizeLabel(p.failure_category)}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {pol ? (
                        <span className="text-slate-600 dark:text-slate-400">
                          {pol.auto_retry_eligible ? "Auto-retry eligible" : "Approval / customer action"}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge value={p.recovery_status || "detected"} />
                    </td>
                    <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(p.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => onOpenCase(p.recovery_case_id)}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
