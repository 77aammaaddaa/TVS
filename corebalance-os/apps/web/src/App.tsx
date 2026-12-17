import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { SuperAdminConsolePage } from '@/features/admin/SuperAdminConsolePage';
import { AssetsAndSvePage } from '@/features/assets/AssetsAndSvePage';
import { AuditAndSnapshotsPage } from '@/features/audit/AuditAndSnapshotsPage';
import {
  AuthLandingPage,
  ChangePasswordGatePage,
  WorkspacePickerPage,
} from '@/features/auth/AuthPages';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { InvestmentsPage } from '@/features/investments/InvestmentsPage';
import { LedgerPage } from '@/features/ledger/LedgerPage';
import { LiabilitiesPage } from '@/features/liabilities/LiabilitiesPage';
import { MigrationStudioPage } from '@/features/migration/MigrationStudioPage';
import { BudgetsPage, GoalsPage } from '@/features/planning/BudgetsAndGoalsPages';
import { CashFlowAndForecastPage } from '@/features/planning/CashFlowAndForecastPage';
import { PlatformServicesPage } from '@/features/platform/PlatformServicesPage';
import { SettingsAndTeamPage } from '@/features/settings/SettingsAndTeamPage';
import { StatementsPage } from '@/features/statements/StatementsPage';
import { useAuthStore } from '@/store/authStore';

const RequireAuthGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, principal } = useAuthStore();
  if (!accessToken || !principal) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

const RequireWorkspaceGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, principal, activeWorkspaceId } = useAuthStore();
  if (!accessToken || !principal) return <Navigate to="/login" replace />;
  if (principal.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (!activeWorkspaceId) {
    if (principal.isSuperAdmin && principal.workspaces.length === 0) {
      return <Navigate to="/admin" replace />;
    }
    return <Navigate to="/workspaces" replace />;
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<AuthLandingPage />} />
        <Route
          path="/change-password"
          element={
            <RequireAuthGuard>
              <ChangePasswordGatePage />
            </RequireAuthGuard>
          }
        />
        <Route
          path="/workspaces"
          element={
            <RequireAuthGuard>
              <WorkspacePickerPage />
            </RequireAuthGuard>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireAuthGuard>
              <SuperAdminConsolePage />
            </RequireAuthGuard>
          }
        />

        <Route
          element={
            <RequireWorkspaceGuard>
              <AppShell />
            </RequireWorkspaceGuard>
          }
        >
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="/assets" element={<AssetsAndSvePage />} />
          <Route path="/liabilities" element={<LiabilitiesPage />} />
          <Route path="/investments" element={<InvestmentsPage />} />
          <Route path="/statements" element={<StatementsPage />} />
          <Route path="/budgets" element={<BudgetsPage />} />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/cashflow" element={<CashFlowAndForecastPage />} />
          <Route path="/audit" element={<AuditAndSnapshotsPage />} />
          <Route path="/migration" element={<MigrationStudioPage />} />
          <Route path="/settings" element={<SettingsAndTeamPage />} />
          <Route path="/platform" element={<PlatformServicesPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
};
