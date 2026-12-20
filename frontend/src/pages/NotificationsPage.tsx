import React, { useEffect, useMemo, useState } from "react";
import { Eye, Mail, MessageSquare, Send, X } from "lucide-react";
import { StatusBadge, formatDateTime, formatINR } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { api } from "../services/api";
import type { NotificationItem, Payment, User } from "../types";

export const NotificationsPage: React.FC<{ user: User }> = ({ user }) => {
  const { notify } = useToast();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [failedPayments, setFailedPayments] = useState<Payment[]>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>("");
  const [channel, setChannel] = useState<"email" | "sms">("email");
  const [strategy, setStrategy] = useState("send_notification");
  const [channelFilter, setChannelFilter] = useState("all");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [previewItem, setPreviewItem] = useState<NotificationItem | null>(null);

  const canSend = user.role === "admin" || user.role === "operator";

  const load = async () => {
    setLoading(true);
    try {
      const [notifs, failed] = await Promise.all([
        api.getNotifications(),
        api.getPayments({ status: "failed" }),
      ]);
      setNotifications(notifs);
      setFailedPayments(failed);
      if (failed.length > 0 && !selectedPaymentId) {
        setSelectedPaymentId(String(failed[0].id));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Unable to load notifications.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (channelFilter === "all") return notifications;
    return notifications.filter((n) => n.channel === channelFilter);
  }, [notifications, channelFilter]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPaymentId) return;
    setSending(true);
    try {
      const created = await api.generateNotification(Number(selectedPaymentId), channel, strategy);
      notify(
        created.status === "blocked_no_consent"
          ? `Notification ${created.notification_id} blocked because customer opted out of ${channel}.`
          : `Simulated ${channel.toUpperCase()} reminder ${created.notification_id} logged.`,
        created.status === "blocked_no_consent" ? "info" : "success"
      );
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to generate notification.", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Composer Column */}
        <div className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Simulated Reminder Composer
            </h2>
            <p className="mt-1 text-slate-500">
              Customer opt-in (`consent_email`, `consent_sms`) is checked before delivery. No external messages are sent.
            </p>
          </div>

          {canSend ? (
            <form onSubmit={handleGenerate} className="space-y-3.5">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Failed Transaction
                </label>
                <select
                  value={selectedPaymentId}
                  onChange={(e) => setSelectedPaymentId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                >
                  {failedPayments.length === 0 ? (
                    <option value="">No failed transactions available</option>
                  ) : (
                    failedPayments.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.transaction_id} · {p.customer_name} ({formatINR(p.amount)})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as "email" | "sms")}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                >
                  <option value="email">Email Reminder</option>
                  <option value="sms">SMS Reminder</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Message Template
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value)}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                >
                  <option value="send_notification">Temporary Payment Issue</option>
                  <option value="suggest_alt_method">Alternative Payment Method</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={sending || failedPayments.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-2 font-medium transition"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? "Generating..." : "Generate Simulated Message"}
              </button>
            </form>
          ) : (
            <div className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-slate-500">
              Viewer access is read-only. Switch to Operator or Admin to simulate reminders.
            </div>
          )}
        </div>

        {/* Communication Log Table */}
        <div className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Communication History ({filtered.length})
            </h2>
            <select
              aria-label="Filter notifications by channel"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
            >
              <option value="all">All channels</option>
              <option value="email">Email</option>
              <option value="sms">SMS</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">ID</th>
                  <th className="px-4 py-2.5 font-medium">Channel</th>
                  <th className="px-4 py-2.5 font-medium">Recipient</th>
                  <th className="px-4 py-2.5 font-medium">Transaction</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium text-right">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Loading communication history...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No notifications recorded yet.
                    </td>
                  </tr>
                ) : (
                  filtered.map((n) => (
                    <tr key={n.notification_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono font-medium whitespace-nowrap">
                        {n.notification_id}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 uppercase text-[11px] font-medium">
                          {n.channel === "email" ? (
                            <Mail className="h-3.5 w-3.5 text-blue-600" />
                          ) : (
                            <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                          {n.channel}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium">{n.customer_name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{n.recipient_masked}</div>
                      </td>
                      <td className="px-4 py-3 font-mono whitespace-nowrap">{n.transaction_id}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={n.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(n.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setPreviewItem(n)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-3 w-3" />
                          Preview
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Message Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold">
                  {previewItem.notification_id} · {previewItem.channel.toUpperCase()}
                </h3>
                <p className="text-xs text-slate-500">
                  To: {previewItem.customer_name} ({previewItem.recipient_masked})
                </p>
              </div>
              <button onClick={() => setPreviewItem(null)} aria-label="Close message preview">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            {previewItem.subject && (
              <div className="text-xs">
                <span className="text-slate-500">Subject: </span>
                <span className="font-semibold text-slate-900 dark:text-white">{previewItem.subject}</span>
              </div>
            )}
            <div className="whitespace-pre-line rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {previewItem.message_body}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Template: {previewItem.template_name}</span>
              <StatusBadge value={previewItem.status} variant="pill" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
