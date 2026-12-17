import type {
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  AuthenticatedPrincipal,
  ComputedWorkbook,
  PlanSpec,
  PurchaseDecisionResult,
  WorkspaceRawData,
  WorkspaceSummary,
} from '@corebalance/contracts';
import { useAuthStore } from '@/store/authStore';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipWorkspace?: boolean } = {},
): Promise<T> {
  const { accessToken, activeWorkspaceId, clearSession } = useAuthStore.getState();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (activeWorkspaceId && !options.skipWorkspace) {
    headers['x-workspace-id'] = activeWorkspaceId;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const json = (await res.json()) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;
  if (!res.ok || !json.ok) {
    const errEnv = json as ApiErrorEnvelope;
    const code = errEnv.error?.code ?? 'INTERNAL_ERROR';
    if (res.status === 401 && code === 'UNAUTHORIZED') {
      clearSession();
    }
    throw new ApiClientError(res.status, code, errEnv.error?.message ?? 'خطأ في الاتصال بالخادم');
  }
  return json.data;
}

export const api = {
  // Auth & Workspaces
  register: (body: {
    email: string;
    password: string;
    fullName: string;
    workspaceName: string;
    workspaceSlug: string;
    baseCurrency: string;
    licenseKey?: string;
  }) =>
    apiFetch<{ accessToken: string; principal: AuthenticatedPrincipal; workspaceId: string }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(body), skipWorkspace: true },
    ),

  login: (body: { email: string; password: string; workspaceSlug?: string }) =>
    apiFetch<{ accessToken: string; principal: AuthenticatedPrincipal }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
      skipWorkspace: true,
    }),

  me: () => apiFetch<AuthenticatedPrincipal>('/api/auth/me', { skipWorkspace: true }),

  changePassword: (newPassword: string) =>
    apiFetch<AuthenticatedPrincipal>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
      skipWorkspace: true,
    }),

  createWorkspace: (body: { name: string; slug: string; baseCurrency: string; seedDemo: boolean }) =>
    apiFetch<WorkspaceSummary>('/api/auth/workspaces', {
      method: 'POST',
      body: JSON.stringify(body),
      skipWorkspace: true,
    }),

  getPublicPlans: () => apiFetch<PlanSpec[]>('/api/public/plans', { skipWorkspace: true }),

  // Core 13-Module Workbook
  getWorkbook: () => apiFetch<ComputedWorkbook>('/api/workbook'),

  evaluateDecision: (body: { itemName: string; costAmount: number; targetScopeId: string }) =>
    apiFetch<PurchaseDecisionResult>('/api/workbook/decision', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateSettings: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/settings', { method: 'PATCH', body: JSON.stringify(body) }),

  upsertEntityGroup: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/entity-groups', { method: 'POST', body: JSON.stringify(body) }),

  upsertEntity: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/entities', { method: 'POST', body: JSON.stringify(body) }),

  upsertCategory: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/categories', { method: 'POST', body: JSON.stringify(body) }),

  upsertSVEAsset: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/sve-assets', { method: 'POST', body: JSON.stringify(body) }),

  postTransaction: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/transactions', { method: 'POST', body: JSON.stringify(body) }),

  reverseTransaction: (id: string, reason: string) =>
    apiFetch(`/api/workbook/transactions/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  upsertLiability: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/liabilities', { method: 'POST', body: JSON.stringify(body) }),

  upsertHolding: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/investments/holdings', { method: 'POST', body: JSON.stringify(body) }),

  postInvestmentOrder: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/investments/orders', { method: 'POST', body: JSON.stringify(body) }),

  updateMarketRates: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/investments/market-rates', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  upsertBudget: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/budgets', { method: 'POST', body: JSON.stringify(body) }),

  upsertGoal: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/goals', { method: 'POST', body: JSON.stringify(body) }),

  upsertForecast: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/forecasts', { method: 'POST', body: JSON.stringify(body) }),

  upsertMilestone: (body: Record<string, unknown>) =>
    apiFetch('/api/workbook/milestones', { method: 'POST', body: JSON.stringify(body) }),

  takeSnapshot: (note: string) =>
    apiFetch('/api/workbook/snapshots', { method: 'POST', body: JSON.stringify({ note }) }),

  // Platform Services (Team, Billing, Migration, Reset, Demo, Offline, API Keys, Support, Audit)
  listMembers: () =>
    apiFetch<
      Array<{
        membershipId: string;
        email: string;
        fullName: string;
        role: string;
        allowedEntityIds: string[] | null;
        isActive: boolean;
      }>
    >('/api/platform/members'),

  inviteMember: (body: Record<string, unknown>) =>
    apiFetch<{ email: string; role: string; tempPasswordIssued: string }>(
      '/api/platform/members',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  activateLicense: (licenseKey: string) =>
    apiFetch<{ planCode: string; subscriptionStatus: string }>(
      '/api/platform/subscription/activate',
      { method: 'POST', body: JSON.stringify({ licenseKey }) },
    ),

  factoryReset: (takeBackupSnapshot = true) =>
    apiFetch<ComputedWorkbook>('/api/platform/migration/factory-reset', {
      method: 'POST',
      body: JSON.stringify({ takeBackupSnapshot }),
    }),

  loadDemoSandbox: () =>
    apiFetch<ComputedWorkbook>('/api/platform/migration/load-demo', { method: 'POST' }),

  importJson: (payload: unknown) =>
    apiFetch<ComputedWorkbook>('/api/platform/migration/import-json', {
      method: 'POST',
      body: JSON.stringify({ payload }),
    }),

  importCsv: (csvText: string) =>
    apiFetch<ComputedWorkbook>('/api/platform/migration/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    }),

  exportJson: () => apiFetch<WorkspaceRawData>('/api/platform/migration/export-json'),

  listHeadlessKeys: () =>
    apiFetch<Array<{ id: string; label: string; keyPrefix: string; lastUsedAt: string | null; createdAt: string }>>(
      '/api/platform/headless-keys',
    ),

  createHeadlessKey: (label: string) =>
    apiFetch<{ rawApiKey: string; record: { id: string; label: string; keyPrefix: string } }>(
      '/api/platform/headless-keys',
      { method: 'POST', body: JSON.stringify({ label }) },
    ),

  listDevices: () =>
    apiFetch<Array<{ id: string; deviceName: string; deviceFingerprint: string; lastSyncAt: string | null }>>(
      '/api/platform/devices',
    ),

  pairDevice: (deviceName: string) =>
    apiFetch<{ deviceToken: string }>('/api/platform/devices', {
      method: 'POST',
      body: JSON.stringify({ deviceName }),
    }),

  syncOfflineBatch: (items: Array<Record<string, unknown>>) =>
    apiFetch<{ processedCount: number }>('/api/platform/offline/process', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  listSupportGrants: () =>
    apiFetch<Array<{ id: string; reason: string; expiresAt: string; revokedAt: string | null }>>(
      '/api/platform/support-access',
    ),

  grantSupportAccess: (reason: string, durationHours: number) =>
    apiFetch('/api/platform/support-access', {
      method: 'POST',
      body: JSON.stringify({ reason, durationHours }),
    }),

  revokeSupportAccess: (id: string) =>
    apiFetch(`/api/platform/support-access/${id}/revoke`, { method: 'POST' }),

  listAuditLogs: () =>
    apiFetch<
      Array<{
        id: string;
        actorEmail: string;
        action: string;
        resourceType: string;
        createdAt: string;
        metadata: Record<string, unknown>;
      }>
    >('/api/platform/audit'),

  listAnnouncements: () =>
    apiFetch<Array<{ id: string; title: string; body: string; severity: string }>>(
      '/api/platform/announcements',
    ),

  // Super Admin Console (/api/admin)
  getAdminOverview: () =>
    apiFetch<{
      storageDriver: string;
      totalUsers: number;
      totalWorkspaces: number;
      activeSubscriptions: number;
      totalLicenses: number;
      activeLicenses: number;
      usedLicenses: number;
      workspaces: Array<{
        id: string;
        name: string;
        slug: string;
        planCode: string;
        subscriptionStatus: string;
        entitiesCount: number;
        assetsCount: number;
        transactionsCount: number;
      }>;
      licenses: Array<{
        id: string;
        licenseKey: string;
        planCode: string;
        status: string;
        workspaceName?: string | null;
        partnerCode?: string | null;
      }>;
      announcements: Array<{ id: string; title: string; body: string; severity: string }>;
      recentAudits: Array<{ id: string; actorEmail: string; action: string; createdAt: string }>;
    }>('/api/admin/overview', { skipWorkspace: true }),

  adminGenerateLicense: (body: { planCode: string; partnerCode?: string; notes?: string }) =>
    apiFetch<{ licenseKey: string; planCode: string }>('/api/admin/licenses', {
      method: 'POST',
      body: JSON.stringify(body),
      skipWorkspace: true,
    }),

  adminToggleLicense: (id: string) =>
    apiFetch(`/api/admin/licenses/${id}/toggle`, { method: 'POST', skipWorkspace: true }),

  adminCreateAnnouncement: (body: { title: string; body: string; severity: string }) =>
    apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(body),
      skipWorkspace: true,
    }),
};
