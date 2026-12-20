import React, { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, Eye, Plus, Search, Shuffle, X } from "lucide-react";
import { StatusBadge, formatDateTime, formatINR, humanizeLabel } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { api } from "../services/api";
import type { Customer, Payment, PaymentDetail, User } from "../types";

type SortKey = "created_at" | "amount" | "status";

export const PaymentsPage: React.FC<{
  user: User;
  onOpenCase: (caseId?: string | null) => void;
}> = ({ user, onOpenCase }) => {
  const { notify } = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [failureFilter, setFailureFilter] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("created_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<PaymentDetail | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [customerRef, setCustomerRef] = useState("CUST-1001");
  const [amount, setAmount] = useState("999");
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [paymentType, setPaymentType] = useState("subscription");
  const [simulatedOutcome, setSimulatedOutcome] = useState("failed");
  const [failureCategory, setFailureCategory] = useState("network_timeout");

  const canWrite = user.role === "admin" || user.role === "operator";

  const fetchPayments = async () => {
    setLoading(true);
    setError(null);
    try {
      const [payRows, custRows] = await Promise.all([
        api.getPayments({
          status: statusFilter,
          payment_method: methodFilter,
          failure_category: failureFilter,
          search,
        }),
        api.getCustomers(),
      ]);
      setPayments(payRows);
      setCustomers(custRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payments.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, [statusFilter, methodFilter, failureFilter]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const sortedPayments = useMemo(() => {
    const copy = [...payments];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "amount") cmp = a.amount - b.amount;
      else if (sortKey === "status") cmp = a.status.localeCompare(b.status);
      else cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [payments, sortKey, sortDir]);

  const handleGenerateBatch = async () => {
    setBusy(true);
    try {
      const created = await api.generatePayments(5, 0.6);
      notify(`Generated ${created.length} simulated payments.`, "success");
      await fetchPayments();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not generate sample payments.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createPayment({
        customer_ref: customerRef,
        amount: numericAmount,
        payment_method: paymentMethod,
        payment_type: paymentType,
        simulated_outcome: simulatedOutcome,
        failure_category: simulatedOutcome === "failed" ? failureCategory : undefined,
      });
      setShowCreateModal(false);
      notify(`Created simulated payment ${created.transaction_id} (${created.status}).`, "success");
      await fetchPayments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create simulated payment.");
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (txId: string) => {
    try {
      const detail = await api.getPaymentDetail(txId);
      setSelectedDetail(detail);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Unable to load transaction details.", "error");
    }
  };

  return (
    <div className="space-y-4">
      {/* Search, Filter & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search TXN ID, customer ref, reason..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchPayments()}
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-64 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by payment status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
            <option value="recovered">Recovered</option>
            <option value="pending">Pending</option>
          </select>
          <select
            aria-label="Filter by payment method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All methods</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="netbanking">NetBanking</option>
            <option value="wallet">Wallet</option>
          </select>
          <select
            aria-label="Filter by failure category"
            value={failureFilter}
            onChange={(e) => setFailureFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All failure categories</option>
            <option value="network_timeout">Network Timeout</option>
            <option value="temporary_gateway_failure">Temporary Gateway Failure</option>
            <option value="bank_server_unavailable">Bank Server Unavailable</option>
            <option value="expired_payment_session">Expired Payment Session</option>
            <option value="insufficient_funds">Insufficient Funds</option>
            <option value="authentication_failure">Authentication Failure</option>
            <option value="card_decline">Card Decline</option>
          </select>
          <button
            onClick={fetchPayments}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            Filter
          </button>
        </div>

        {canWrite && (
          <div className="flex items-center gap-2">
            <button
              onClick={handleGenerateBatch}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Generate 5 Samples
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium transition"
            >
              <Plus className="h-3.5 w-3.5" />
              New Simulated Payment
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Transaction Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Transaction ID</th>
              <th className="px-4 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium text-right">
                <button
                  onClick={() => toggleSort("amount")}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                >
                  Amount
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 font-medium">Method</th>
              <th className="px-4 py-3 font-medium">Failure Reason</th>
              <th className="px-4 py-3 font-medium">
                <button
                  onClick={() => toggleSort("status")}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                >
                  Tx Status
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 font-medium">Recovery Status</th>
              <th className="px-4 py-3 font-medium">
                <button
                  onClick={() => toggleSort("created_at")}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                >
                  Timestamp
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 font-medium text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  Loading payment transactions...
                </td>
              </tr>
            ) : sortedPayments.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  No transactions match the current search or filter criteria.
                </td>
              </tr>
            ) : (
              sortedPayments.map((p) => (
                <tr key={p.transaction_id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                  <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {p.transaction_id}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{p.customer_ref}</div>
                    <div className="text-[11px] text-slate-500">{p.customer_name}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                    {formatINR(p.amount)}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {p.payment_method_label}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                    {p.failure_category ? humanizeLabel(p.failure_category) : "—"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <StatusBadge value={p.status} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {p.recovery_status ? <StatusBadge value={p.recovery_status} /> : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateTime(p.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => openDetail(p.transaction_id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      <Eye className="h-3 w-3" />
                      View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create Simulated Payment Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Simulate Payment Transaction</h3>
              <button onClick={() => setShowCreateModal(false)} aria-label="Close modal">
                <X className="h-4 w-4 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleCreatePayment} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Customer
                </label>
                <select
                  value={customerRef}
                  onChange={(e) => setCustomerRef(e.target.value)}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  {customers.map((c) => (
                    <option key={c.customer_ref} value={c.customer_ref}>
                      {c.customer_ref} — {c.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Amount (INR)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="netbanking">NetBanking</option>
                    <option value="wallet">Wallet</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Type
                  </label>
                  <select
                    value={paymentType}
                    onChange={(e) => setPaymentType(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="subscription">Subscription</option>
                    <option value="checkout">Checkout</option>
                    <option value="one_time">One Time</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Simulated Outcome
                  </label>
                  <select
                    value={simulatedOutcome}
                    onChange={(e) => setSimulatedOutcome(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="failed">Failed</option>
                    <option value="success">Success</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>
              {simulatedOutcome === "failed" && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Failure Category
                  </label>
                  <select
                    value={failureCategory}
                    onChange={(e) => setFailureCategory(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="network_timeout">Network Timeout</option>
                    <option value="temporary_gateway_failure">Temporary Gateway Failure</option>
                    <option value="bank_server_unavailable">Bank Server Unavailable</option>
                    <option value="expired_payment_session">Expired Payment Session</option>
                    <option value="insufficient_funds">Insufficient Funds</option>
                    <option value="authentication_failure">Authentication Failure</option>
                    <option value="card_decline">Card Decline</option>
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 font-medium disabled:opacity-50"
                >
                  {busy ? "Creating..." : "Create Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transaction Detail Drawer */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 h-full overflow-y-auto p-6 shadow-2xl border-l border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                  {selectedDetail.transaction_id}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedDetail.customer_name} ({selectedDetail.customer_ref})
                </p>
              </div>
              <button onClick={() => setSelectedDetail(null)} aria-label="Close drawer">
                <X className="h-4 w-4 text-slate-400 hover:text-slate-600" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 text-xs">
              <div>
                <dt className="text-slate-500">Amount</dt>
                <dd className="font-semibold text-sm mt-0.5 tabular-nums">
                  {formatINR(selectedDetail.amount)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Transaction Status</dt>
                <dd className="mt-1">
                  <StatusBadge value={selectedDetail.status} variant="pill" />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Method</dt>
                <dd className="font-medium mt-0.5">{selectedDetail.payment_method_label}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Recovery Case</dt>
                <dd className="font-mono mt-0.5 flex items-center gap-2">
                  <span>{selectedDetail.recovery_case_id || "—"}</span>
                  {selectedDetail.recovery_case_id && (
                    <button
                      type="button"
                      onClick={() => {
                        const cid = selectedDetail.recovery_case_id;
                        setSelectedDetail(null);
                        onOpenCase(cid);
                      }}
                      className="font-sans text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                    >
                      Open Case →
                    </button>
                  )}
                </dd>
              </div>
            </dl>

            {selectedDetail.failure_reason && (
              <div className="rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 text-xs text-rose-800 dark:text-rose-300">
                <span className="font-semibold">Failure detail: </span>
                {selectedDetail.failure_reason}
              </div>
            )}

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Status History
              </h4>
              <div className="space-y-2">
                {selectedDetail.status_history.map((h, i) => (
                  <div
                    key={i}
                    className="rounded-md border border-slate-200 dark:border-slate-800 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <StatusBadge value={h.status} />
                      <span className="text-slate-400 tabular-nums">{formatDateTime(h.timestamp)}</span>
                    </div>
                    <p className="mt-1.5 text-slate-600 dark:text-slate-300">{h.note}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Gateway Attempts ({selectedDetail.attempts.length})
              </h4>
              <div className="space-y-2">
                {selectedDetail.attempts.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-md border border-slate-200 dark:border-slate-800 p-3 text-xs flex items-center justify-between"
                  >
                    <div>
                      <div className="font-mono font-medium">
                        #{a.attempt_number} · {a.gateway_tx_ref}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {a.is_recovery_retry ? "Recovery Retry" : "Initial Charge"} · {a.latency_ms}ms
                      </div>
                    </div>
                    <StatusBadge value={a.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
