import React, { useEffect, useState } from "react";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge, formatDateTime, formatINR, humanizeLabel } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { api } from "../services/api";
import type {
  Customer,
  MLMetricsReport,
  MLModelPredictionRecord,
  MLPredictionResponse,
  Payment,
  User,
} from "../types";

export const AIPredictionCentrePage: React.FC<{ user: User }> = ({ user }) => {
  const { notify } = useToast();
  const [metrics, setMetrics] = useState<MLMetricsReport | null>(null);
  const [prediction, setPrediction] = useState<MLPredictionResponse | null>(null);
  const [recentPreds, setRecentPreds] = useState<MLModelPredictionRecord[]>([]);
  const [failedPayments, setFailedPayments] = useState<Payment[]>([]);
  const [customersById, setCustomersById] = useState<Record<number, Customer>>({});
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>("");
  const [loadingPred, setLoadingPred] = useState(false);
  const [retraining, setRetraining] = useState(false);
  const [confirmRetrain, setConfirmRetrain] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [amount, setAmount] = useState("999");
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [failureCategory, setFailureCategory] = useState("network_timeout");
  const [prevAttempts, setPrevAttempts] = useState("1");
  const [hoursSince, setHoursSince] = useState("0.5");
  const [txHour, setTxHour] = useState("14");
  const [successRate, setSuccessRate] = useState("0.85");
  const [pastRecoveries, setPastRecoveries] = useState("2");
  const [modelName, setModelName] = useState("random_forest");

  const canRetrain = user.role === "admin" || user.role === "operator";

  const loadPageData = async () => {
    try {
      const [m, preds, failed, custs] = await Promise.all([
        api.getMLMetrics(),
        api.getMLPredictions(),
        api.getPayments({ status: "failed" }),
        api.getCustomers(),
      ]);
      setMetrics(m);
      setRecentPreds(preds);
      setFailedPayments(failed);
      const map: Record<number, Customer> = {};
      for (const c of custs) map[c.id] = c;
      setCustomersById(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load ML centre data.");
    }
  };

  useEffect(() => {
    loadPageData();
  }, []);

  const handleLoadFromPayment = (paymentIdStr: string) => {
    setSelectedPaymentId(paymentIdStr);
    if (!paymentIdStr) return;
    const p = failedPayments.find((item) => String(item.id) === paymentIdStr);
    if (!p) return;
    const cust = customersById[p.customer_id];
    setAmount(String(p.amount));
    setPaymentMethod(p.payment_method);
    setFailureCategory(p.failure_category || "network_timeout");
    setTxHour(String(new Date(p.created_at).getHours()));
    if (cust) {
      setSuccessRate(String(cust.historical_success_rate));
      setPastRecoveries(String(cust.past_recoveries));
    }
  };

  const handlePredict = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    const rate = Number(successRate);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Transaction amount must be greater than zero.");
      return;
    }
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      setError("Customer success rate must be between 0 and 1.");
      return;
    }
    setLoadingPred(true);
    setError(null);
    try {
      const res = await api.predictML({
        payment_id: selectedPaymentId ? Number(selectedPaymentId) : undefined,
        transaction_amount: numericAmount,
        payment_method: paymentMethod,
        failure_category: failureCategory,
        previous_attempts: Number(prevAttempts),
        hours_since_last_attempt: Number(hoursSince),
        transaction_hour: Number(txHour),
        customer_success_rate: rate,
        past_recoveries: Number(pastRecoveries),
        model_name: modelName,
      });
      setPrediction(res);
      setRecentPreds(await api.getMLPredictions());
      notify("Prediction computed and logged.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Prediction failed.", "error");
    } finally {
      setLoadingPred(false);
    }
  };

  const handleRetrainConfirmed = async () => {
    setRetraining(true);
    try {
      const report = await api.retrainML();
      setMetrics(report);
      setConfirmRetrain(false);
      notify("Synthetic ML models retrained and evaluated.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Retraining failed.", "error");
    } finally {
      setRetraining(false);
    }
  };

  const lr = metrics?.models?.logistic_regression;
  const rf = metrics?.models?.random_forest;

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-white">Synthetic Data Notice: </span>
        {metrics?.disclaimer ||
          "Models are trained on a reproducible synthetic dataset with strict train/test separation. Metrics reflect synthetic evaluation and do not guarantee live recovery accuracy."}
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Feature Input Panel */}
        <form
          onSubmit={handlePredict}
          className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <SlidersHorizontal className="h-4 w-4 text-blue-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recovery Probability Estimator
              </h2>
              <p className="text-[11px] text-slate-500">
                Score an individual failed payment scenario
              </p>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Pre-fill from Failed Transaction (optional)
            </label>
            <select
              value={selectedPaymentId}
              onChange={(e) => handleLoadFromPayment(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
            >
              <option value="">Custom scenario</option>
              {failedPayments.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.transaction_id} · {p.customer_ref} · {formatINR(p.amount)} (
                  {humanizeLabel(p.failure_category)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Model
              </label>
              <select
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="random_forest">Random Forest</option>
                <option value="logistic_regression">Logistic Regression</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Amount (INR)
              </label>
              <input
                type="number"
                min={1}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="netbanking">NetBanking</option>
                <option value="wallet">Wallet</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Failure Category
              </label>
              <select
                value={failureCategory}
                onChange={(e) => setFailureCategory(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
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
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Prior Attempts
              </label>
              <input
                type="number"
                min={0}
                max={10}
                value={prevAttempts}
                onChange={(e) => setPrevAttempts(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hours Elapsed
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                value={hoursSince}
                onChange={(e) => setHoursSince(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hour (0–23)
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={txHour}
                onChange={(e) => setTxHour(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Customer Success Rate (0–1)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={successRate}
                onChange={(e) => setSuccessRate(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Past Recoveries
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={pastRecoveries}
                onChange={(e) => setPastRecoveries(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loadingPred}
            className="w-full rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-2 text-xs font-medium transition"
          >
            {loadingPred ? "Calculating..." : "Estimate Recovery Likelihood"}
          </button>
        </form>

        {/* Right: Prediction Readout + Model Evaluation Comparison Table */}
        <div className="lg:col-span-7 space-y-5">
          {/* Prediction Result */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5">
            {!prediction ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Submit transaction parameters on the left to estimate recovery probability and policy eligibility.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">Predicted Recovery Likelihood</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                      {(prediction.predicted_probability * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge value={prediction.risk_category} variant="pill" />
                    <span className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium">
                      {humanizeLabel(prediction.recommended_strategy)}
                    </span>
                  </div>
                </div>

                {/* Probability Bar */}
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all"
                    style={{ width: `${Math.round(prediction.predicted_probability * 100)}%` }}
                  />
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {prediction.eligibility_reason}
                </p>
              </div>
            )}
          </div>

          {/* Model Comparison Table */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Model Evaluation Comparison
                </h2>
                <p className="text-xs text-slate-500">
                  {metrics
                    ? `${metrics.dataset.train_rows} train / ${metrics.dataset.test_rows} held-out test rows (${metrics.dataset.source})`
                    : "Loading evaluation metrics..."}
                </p>
              </div>
              {canRetrain && (
                <button
                  onClick={() => setConfirmRetrain(true)}
                  disabled={retraining}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${retraining ? "animate-spin" : ""}`} />
                  Retrain Models
                </button>
              )}
            </div>

            {lr && rf && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Metric</th>
                      <th className="px-4 py-2.5 font-medium text-right">Logistic Regression</th>
                      <th className="px-4 py-2.5 font-medium text-right">Random Forest</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Accuracy</td>
                      <td className="px-4 py-2.5 text-right">{(lr.accuracy * 100).toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{(rf.accuracy * 100).toFixed(2)}%</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Precision</td>
                      <td className="px-4 py-2.5 text-right">{(lr.precision * 100).toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{(rf.precision * 100).toFixed(2)}%</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Recall</td>
                      <td className="px-4 py-2.5 text-right">{(lr.recall * 100).toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{(rf.recall * 100).toFixed(2)}%</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">F1-Score</td>
                      <td className="px-4 py-2.5 text-right">{(lr.f1_score * 100).toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{(rf.f1_score * 100).toFixed(2)}%</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">ROC-AUC</td>
                      <td className="px-4 py-2.5 text-right">{lr.roc_auc.toFixed(4)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{rf.roc_auc.toFixed(4)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-medium">Confusion Matrix [TN, FP / FN, TP]</td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px]">
                        [{lr.confusion_matrix[0].join(", ")}] / [{lr.confusion_matrix[1].join(", ")}]
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px]">
                        [{rf.confusion_matrix[0].join(", ")}] / [{rf.confusion_matrix[1].join(", ")}]
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/30">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-2">
                    Top Drivers (Random Forest)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    {rf.top_features.slice(0, 4).map((f) => (
                      <div
                        key={f.feature}
                        className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                      >
                        <div className="truncate text-slate-500">{f.feature}</div>
                        <div className="font-mono font-semibold tabular-nums">{f.importance}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Logged Predictions History */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Logged Predictions ({recentPreds.length})
            </h2>
            <p className="text-xs text-slate-500">
              Persisted predictions from both Recovery Agent evaluations and manual scoring
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Model</th>
                <th className="px-4 py-2.5 font-medium">Failure Category</th>
                <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                <th className="px-4 py-2.5 font-medium text-right">Probability</th>
                <th className="px-4 py-2.5 font-medium">Risk</th>
                <th className="px-4 py-2.5 font-medium">Recommended Strategy</th>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {recentPreds.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No predictions logged yet.
                  </td>
                </tr>
              ) : (
                recentPreds.slice(0, 10).map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-medium">{humanizeLabel(item.model_name)}</td>
                    <td className="px-4 py-2.5">
                      {humanizeLabel(String(item.input_features?.failure_category || "—"))}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {item.input_features?.transaction_amount
                        ? formatINR(Number(item.input_features.transaction_amount))
                        : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {(item.predicted_probability * 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge value={item.risk_category} />
                    </td>
                    <td className="px-4 py-2.5">{humanizeLabel(item.recommended_strategy)}</td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(item.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRetrain}
        title="Retrain synthetic ML models?"
        description="This regenerates the reproducible synthetic training split and updates the saved Logistic Regression and Random Forest artifacts."
        confirmLabel="Retrain Models"
        busy={retraining}
        onConfirm={handleRetrainConfirmed}
        onCancel={() => setConfirmRetrain(false)}
      />
    </div>
  );
};
