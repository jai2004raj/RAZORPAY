import React, { useEffect, useState } from "react";
import { api } from "../services/api";
import {
  AlertCircle,
  BarChart3,
  BrainCircuit,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { BrandMark, BrandWatermark } from "../components/BrandSymbol";
import type { PageKey, User } from "../types";

interface Props {
  activePage: PageKey;
  onSelectPage: (page: PageKey, infoSection?: "overview" | "methodology" | "security") => void;
  user: User;
  onLogout: () => void;
  dark: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_GROUPS: {
  heading: string;
  items: { key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    heading: "Operations",
    items: [
      { key: "overview", label: "Overview", icon: LayoutDashboard },
      { key: "payments", label: "Payments", icon: CreditCard },
      { key: "failed", label: "Failed Transactions", icon: AlertCircle },
      { key: "recovery", label: "Recovery Management", icon: RefreshCw },
    ],
  },
  {
    heading: "Intelligence & Comms",
    items: [
      { key: "ml", label: "AI Prediction Centre", icon: BrainCircuit },
      { key: "agent", label: "Agent Activity", icon: ClipboardList },
      { key: "notifications", label: "Notifications", icon: Mail },
    ],
  },
  {
    heading: "Reporting & Control",
    items: [
      { key: "analytics", label: "Analytics & Reports", icon: BarChart3 },
      { key: "settings", label: "Settings", icon: Settings },
    ],
  },
];

const PAGE_TITLES: Record<PageKey, { title: string; subtitle: string }> = {
  overview: {
    title: "Overview",
    subtitle: "Monitor payment volume, failed transactions, and recovery performance.",
  },
  payments: {
    title: "Payments",
    subtitle: "Search transactions, inspect status histories, and simulate payment flows.",
  },
  failed: {
    title: "Failed Transactions",
    subtitle: "Review payment failures classified by recovery eligibility and policy rules.",
  },
  recovery: {
    title: "Recovery Management",
    subtitle: "Inspect recovery cases, run analysis, and approve or stop scheduled actions.",
  },
  ml: {
    title: "AI Prediction Centre",
    subtitle: "Estimate recovery likelihood and compare synthetic model evaluation metrics.",
  },
  agent: {
    title: "Agent Activity",
    subtitle: "Operational log of recovery case evaluations, rule checks, and executed tools.",
  },
  notifications: {
    title: "Notifications",
    subtitle: "Manage simulated customer reminders with channel consent verification.",
  },
  analytics: {
    title: "Analytics & Reports",
    subtitle: "Track simulated recovered revenue separately from projected recovery estimates.",
  },
  settings: {
    title: "Settings",
    subtitle: "Configure retry limits, approval thresholds, and inspect the audit trail.",
  },
  info: {
    title: "System Info & Compliance",
    subtitle: "Review platform architecture, simulation boundaries, ML methodology, and security controls.",
  },
};

export const DashboardLayout: React.FC<Props> = ({
  activePage,
  onSelectPage,
  user,
  onLogout,
  dark,
  onToggleTheme,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [gatewayState, setGatewayState] = useState<"checking" | "simulated" | "adapter" | "offline">(
    "checking"
  );

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const res = await api.getHealth();
        if (!active) return;
        if (res.status === "ok") {
          setGatewayState(res.simulated_payment_mode ? "simulated" : "adapter");
        } else {
          setGatewayState("offline");
        }
      } catch {
        if (active) setGatewayState("offline");
      }
    };

    checkHealth();
    const timer = window.setInterval(checkHealth, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activePage]);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800">
      <div>
        {/* Workspace Brand */}
        <div className="flex items-center gap-3 px-4 min-h-[4rem] py-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 dark:bg-blue-600 text-white shrink-0">
            <BrandMark className="h-5 w-5" strokeWidth={4.8} />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              RevivePay
            </span>
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Sandbox
            </span>
          </div>
        </div>

        {/* Navigation Groups */}
        <nav className="px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {group.heading}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        onSelectPage(item.key);
                        setMobileOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition ${
                        active
                          ? "bg-slate-100 text-slate-900 dark:bg-slate-900 dark:text-white"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-blue-600 dark:text-blue-400" : "text-slate-400 dark:text-slate-500"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* User & Environment Footer */}
      <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onSelectPage("settings");
            setMobileOpen(false);
          }}
          title="View gateway mode and policy settings"
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs text-slate-600 dark:text-slate-400 transition text-left"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
              gatewayState === "simulated"
                ? "bg-emerald-600"
                : gatewayState === "adapter"
                ? "bg-amber-500"
                : gatewayState === "offline"
                ? "bg-rose-600"
                : "bg-slate-400"
            }`}
          />
          <span className="truncate">
            {gatewayState === "simulated"
              ? "Simulated gateway online"
              : gatewayState === "adapter"
              ? "Adapter mode configured"
              : gatewayState === "offline"
              ? "Backend disconnected"
              : "Checking gateway..."}
          </span>
        </button>
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
              {user.full_name}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400 capitalize">
              {user.role} access
            </p>
          </div>
          <button
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const meta = PAGE_TITLES[activePage];

  return (
    <div className="min-h-screen flex bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 sticky top-0 h-screen relative z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64 max-w-xs">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="relative flex flex-1 flex-col min-w-0">
        <BrandWatermark activePage={activePage} variant="dashboard" />
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur px-4 sm:px-6 min-h-[4rem] py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle navigation"
              className="lg:hidden rounded-md p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
                {meta.title}
              </h1>
              <p className="hidden sm:block text-sm text-slate-500 dark:text-slate-400 truncate">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={onToggleTheme}
              aria-label="Toggle colour theme"
              className="rounded-md border border-slate-200 dark:border-slate-800 p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 transition"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="relative z-10 flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>

        <footer className="relative z-10 border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 px-4 sm:px-6 lg:px-8 py-3.5 text-xs text-slate-500 dark:text-slate-400">
          <div className="max-w-[1400px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                RevivePay v1.0.0
              </span>
              <span>Track 3 · AI Revenue Recovery</span>
              <span>Simulated mode — no live payments processed</span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onSelectPage("info", "overview")}
                className="hover:text-slate-900 dark:hover:text-white transition"
              >
                System Info
              </button>
              <button
                type="button"
                onClick={() => onSelectPage("info", "methodology")}
                className="hover:text-slate-900 dark:hover:text-white transition"
              >
                ML Methodology
              </button>
              <button
                type="button"
                onClick={() => onSelectPage("info", "security")}
                className="hover:text-slate-900 dark:hover:text-white transition"
              >
                Security & Compliance
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
