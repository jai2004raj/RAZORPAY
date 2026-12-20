import React, { useEffect, useMemo, useState } from "react";
import { Save, Search } from "lucide-react";
import { StatusBadge, formatDateTime, humanizeLabel } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { api } from "../services/api";
import type { AuditLogItem, SettingItem, User } from "../types";

export const SettingsPage: React.FC<{ user: User }> = ({ user }) => {
  const { notify } = useToast();
  const [tab, setTab] = useState<"policies" | "audit">("policies");
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const canEdit = user.role === "admin" || user.role === "operator";

  const load = async () => {
    try {
      const [s, a] = await Promise.all([api.getSettings(), api.getAuditLogs()]);
      setSettings(s);
      setAuditLogs(a);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load settings.", "error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleChange = (key: string, val: string) => {
    setSettings((prev) => prev.map((item) => (item.key === key ? { ...item, value: val } : item)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings(
        settings.map((s) => ({ key: s.key, value: s.value }))
      );
      setSettings(updated);
      setAuditLogs(await api.getAuditLogs());
      notify("Recovery policy settings updated.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save settings.", "error");
    } finally {
      setSaving(false);
    }
  };

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.event_type.toLowerCase().includes(q) ||
        a.actor.toLowerCase().includes(q) ||
        a.entity_id.toLowerCase().includes(q) ||
        a.event_id.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  return (
    <div className="space-y-5">
      {/* Segmented Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-6 text-xs">
        <button
          onClick={() => setTab("policies")}
          className={`pb-2.5 font-medium border-b-2 transition ${
            tab === "policies"
              ? "border-blue-600 text-slate-900 dark:text-white"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Recovery Policies & Guardrails
        </button>
        <button
          onClick={() => setTab("audit")}
          className={`pb-2.5 font-medium border-b-2 transition ${
            tab === "audit"
              ? "border-blue-600 text-slate-900 dark:text-white"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          System Audit Trail ({auditLogs.length})
        </button>
      </div>

      {tab === "policies" ? (
        <form
          onSubmit={handleSave}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Deterministic Policy Configuration
              </h2>
              <p className="text-xs text-slate-500">
                These thresholds constrain every automated and operator-initiated recovery action.
              </p>
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-3.5 py-1.5 text-xs font-medium transition"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save Changes"}
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {settings.map((s) => {
              const isBoolean = s.key === "auto_retry_enabled" || s.key === "simulated_payment_mode";
              const isModel = s.key === "active_ml_model";
              return (
                <div
                  key={s.key}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="max-w-xl">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {humanizeLabel(s.key)}
                    </div>
                    <div className="text-slate-500 mt-0.5">{s.description}</div>
                  </div>
                  <div className="sm:w-56 shrink-0">
                    {isBoolean ? (
                      <select
                        disabled={!canEdit}
                        value={s.value}
                        onChange={(e) => handleChange(s.key, e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 disabled:opacity-60"
                      >
                        <option value="true">Enabled (true)</option>
                        <option value="false">Disabled (false)</option>
                      </select>
                    ) : isModel ? (
                      <select
                        disabled={!canEdit}
                        value={s.value}
                        onChange={(e) => handleChange(s.key, e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 disabled:opacity-60"
                      >
                        <option value="random_forest">Random Forest</option>
                        <option value="logistic_regression">Logistic Regression</option>
                      </select>
                    ) : (
                      <input
                        type="number"
                        min={1}
                        disabled={!canEdit}
                        value={s.value}
                        onChange={(e) => handleChange(s.key, e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 tabular-nums disabled:opacity-60"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </form>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur-[1px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Immutable Audit Log
            </h2>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2" />
              <input
                type="text"
                placeholder="Search event, actor, entity..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="pl-8 pr-3 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 w-60"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Event</th>
                  <th className="px-4 py-2.5 font-medium">Actor</th>
                  <th className="px-4 py-2.5 font-medium">Target Entity</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredAudit.map((log) => (
                  <tr key={log.event_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {humanizeLabel(log.event_type)}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{log.event_id}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{log.actor}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {log.entity_type}:{log.entity_id}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge value={log.status} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(log.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
