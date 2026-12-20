import React, { useState } from "react";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { BrandMark, BrandWatermark } from "../components/BrandSymbol";
import { api, saveAuthSession } from "../services/api";
import type { User } from "../types";

interface Props {
  onAuthenticated: (user: User) => void;
}

const DEMO_ROLES: {
  role: "operator" | "admin" | "viewer";
  label: string;
  desc: string;
}[] = [
  { role: "operator", label: "Operator", desc: "Analyze cases & approve retries" },
  { role: "admin", label: "Admin", desc: "Full policy & system control" },
  { role: "viewer", label: "Viewer", desc: "Read-only dashboard access" },
];

export const LoginPage: React.FC<Props> = ({ onAuthenticated }) => {
  const [email, setEmail] = useState("operator@recoverai.demo");
  const [password, setPassword] = useState("Operator@2026");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter both email and password.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(email.trim(), password);
      saveAuthSession(res.access_token, res.user);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  };

  const handleDemoAccess = async (role: "admin" | "operator" | "viewer") => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.demoLogin(role);
      saveAuthSession(res.access_token, res.user);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col justify-center bg-slate-50 dark:bg-slate-950 px-4 py-12">
      <BrandWatermark variant="auth" />
      <div className="relative z-10 mx-auto w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 dark:bg-blue-600 text-white">
              <BrandMark className="h-5 w-5" strokeWidth={4.8} />
            </div>
            <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              RevivePay
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Monitor failed payments and manage recovery attempts.
          </p>
        </div>

        {/* Auth Surface */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-[1px] p-6 sm:p-7 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Sign in to workspace
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Enter your account credentials or choose a demo role below.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Work email
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium py-2.5 transition"
            >
              <span>{loading ? "Signing in..." : "Continue"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Demo Access */}
          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2.5">
              Quick demo access
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DEMO_ROLES.map((item) => (
                <button
                  key={item.role}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoAccess(item.role)}
                  className="text-left rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 p-2.5 transition disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {item.label}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-tight text-slate-500 dark:text-slate-400">
                    {item.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Compliance Footer */}
        <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Simulated environment
          </span>
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            No live charges processed
          </span>
        </div>
      </div>
    </div>
  );
};
