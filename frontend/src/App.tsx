import React, { useState } from "react";
import { ToastProvider } from "./components/Toast";
import { useTheme } from "./hooks/useTheme";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { AIPredictionCentrePage } from "./pages/AIPredictionCentrePage";
import { AgentActivityPage } from "./pages/AgentActivityPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { FailedTransactionsPage } from "./pages/FailedTransactionsPage";
import { FooterInfoPage } from "./pages/FooterInfoPage";
import { LoginPage } from "./pages/LoginPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PaymentsPage } from "./pages/PaymentsPage";
import { RecoveryManagementPage } from "./pages/RecoveryManagementPage";
import { SettingsPage } from "./pages/SettingsPage";
import { clearAuthSession, getStoredUser } from "./services/api";
import type { PageKey, User } from "./types";

export function App() {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [activePage, setActivePage] = useState<PageKey>("overview");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [infoSection, setInfoSection] = useState<"overview" | "methodology" | "security">("overview");
  const { dark, toggleTheme } = useTheme();

  const handleSelectPage = (
    page: PageKey,
    section?: "overview" | "methodology" | "security"
  ) => {
    if (section) setInfoSection(section);
    setActivePage(page);
  };

  const handleOpenCase = (caseId?: string | null) => {
    if (caseId) setSelectedCaseId(caseId);
    setActivePage("recovery");
  };

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
  };

  return (
    <ToastProvider>
      {!user ? (
        <LoginPage onAuthenticated={(u) => setUser(u)} />
      ) : (
        <DashboardLayout
          activePage={activePage}
          onSelectPage={handleSelectPage}
          user={user}
          onLogout={handleLogout}
          dark={dark}
          onToggleTheme={toggleTheme}
        >
          {activePage === "overview" && (
            <OverviewPage onNavigate={handleSelectPage} onOpenCase={handleOpenCase} />
          )}
          {activePage === "payments" && (
            <PaymentsPage user={user} onOpenCase={handleOpenCase} />
          )}
          {activePage === "failed" && (
            <FailedTransactionsPage onNavigate={handleSelectPage} onOpenCase={handleOpenCase} />
          )}
          {activePage === "recovery" && (
            <RecoveryManagementPage user={user} initialCaseId={selectedCaseId} />
          )}
          {activePage === "ml" && <AIPredictionCentrePage user={user} />}
          {activePage === "agent" && <AgentActivityPage />}
          {activePage === "notifications" && <NotificationsPage user={user} />}
          {activePage === "analytics" && <AnalyticsPage />}
          {activePage === "settings" && <SettingsPage user={user} />}
          {activePage === "info" && (
            <FooterInfoPage initialSection={infoSection} onNavigate={handleSelectPage} />
          )}
        </DashboardLayout>
      )}
    </ToastProvider>
  );
}

export default App;
