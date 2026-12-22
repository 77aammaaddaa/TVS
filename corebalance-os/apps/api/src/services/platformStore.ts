import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCleanWorkspaceData,
  buildCommercialDemoData,
  computeFullWorkbook,
  getDefaultMarketRates,
  todayIso,
  PLAN_CATALOG,
  ROLE_PERMISSIONS,
  type AnnouncementRecord,
  type AuditLogRecord,
  type AuthenticatedPrincipal,
  type BudgetCeilingRecord,
  type CategoryDef,
  type ComputedWorkbook,
  type CurrencyCode,
  type EntityGroup,
  type FinancialEntity,
  type FinancialGoalRecord,
  type ForecastItemRecord,
  type HeadlessApiKeyRecord,
  type IncomeMilestoneRecord,
  type InvestmentHoldingRecord,
  type InvestmentOrderRecord,
  type LedgerTransactionRecord,
  type LiabilityRecord,
  type LicenseRecord,
  type MarketRates,
  type MemberRole,
  type PairedDeviceRecord,
  type PlanCode,
  type PlanSpec,
  type SupportGrantRecord,
  type SVEAssetRecord,
  type WealthSnapshotRecord,
  type WorkspaceRawData,
  type WorkspaceSettings,
  type WorkspaceSummary,
} from '@corebalance/contracts';
import { getEnv, isSupabaseConfigured } from '../utils/env.js';
import { AppError, Errors } from '../utils/errors.js';
import {
  createAuthClient,
  supabaseAdmin,
  supabaseForRequest,
  type RequestMeta,
} from '../utils/supabase.js';
import { supabaseRepository } from './supabaseRepository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DB_FILE = path.resolve(__dirname, '../../../../.local-dev-db.json');

interface StoredUser {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  mustChangePassword: boolean;
  isDisabled: boolean;
  isSuperAdmin: boolean;
  mfaVerified: boolean;
  createdAt: string;
}

interface StoredWorkspace {
  id: string;
  name: string;
  slug: string;
  ownerUserId: string;
  baseCurrency: CurrencyCode;
  planCode: PlanCode;
  subscriptionStatus: 'ACTIVE' | 'TRIALING' | 'PAST_DUE' | 'SUSPENDED';
  onboardingCompleted: boolean;
  createdAt: string;
  rawData: WorkspaceRawData;
}

interface StoredMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: MemberRole;
  allowedEntityIds: string[] | null;
  isActive: boolean;
  createdAt: string;
}

interface StoredHeadlessKey extends HeadlessApiKeyRecord {
  keyHash: string;
}

interface StoredDevice extends PairedDeviceRecord {
  tokenHash: string;
}

interface LocalDbState {
  users: StoredUser[];
  workspaces: StoredWorkspace[];
  memberships: StoredMembership[];
  licenses: LicenseRecord[];
  supportGrants: SupportGrantRecord[];
  announcements: AnnouncementRecord[];
  devices: StoredDevice[];
  headlessKeys: StoredHeadlessKey[];
  auditLogs: AuditLogRecord[];
  marketRates: MarketRates;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, origHash] = stored.split(':');
  if (!salt || !origHash) return false;
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(origHash, 'hex'), Buffer.from(check, 'hex'));
}

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function signDevJwt(userId: string): string {
  const secret = getEnv().DEV_JWT_SECRET;
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `cbdev.${payload}.${sig}`;
}

function verifyDevJwt(token: string): string | null {
  if (!token.startsWith('cbdev.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload = '', sig = ''] = parts;
  const expected = crypto
    .createHmac('sha256', getEnv().DEV_JWT_SECRET)
    .update(payload)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}

/** Sheet FCST!G: receivables are not certain money. */
function defaultCertainty(liquidType: string | undefined, name: string): number {
  if (liquidType !== 'Receivable') return 1;
  return /جمعي|rosca/i.test(name) ? 0.95 : 0.85;
}

function createInitialLocalState(): LocalDbState {
  const now = new Date().toISOString();
  const superAdminId = 'usr-platform-superadmin';
  return {
    users: [
      {
        id: superAdminId,
        email: 'admin@corebalance.os',
        fullName: 'CoreBalance Platform Admin',
        passwordHash: hashPassword('Admin@CoreBalance2026'),
        mustChangePassword: false,
        isDisabled: false,
        isSuperAdmin: true,
        mfaVerified: true,
        createdAt: now,
      },
    ],
    workspaces: [],
    memberships: [],
    licenses: [
      {
        id: 'lic-founder-001',
        licenseKey: 'CBOS-FOUNDER-2026-PRO1',
        planCode: 'LIFETIME',
        status: 'ACTIVE',
        workspaceId: null,
        partnerCode: 'DIRECT',
        notes: 'ترخيص مؤسسين مدى الحياة جاهز للتجربة',
        createdAt: now,
      },
      {
        id: 'lic-ent-002',
        licenseKey: 'CBOS-ENTR-2026-DEMO',
        planCode: 'ENTREPRENEUR',
        status: 'ACTIVE',
        workspaceId: null,
        partnerCode: 'TVS',
        notes: 'باقة رواد الأعمال وتعدد الكيانات',
        createdAt: now,
      },
    ],
    supportGrants: [],
    announcements: [
      {
        id: 'ann-01',
        title: 'مرحباً بك في منصة CoreBalance OS v5.0 التجارية',
        body: 'تم تفعيل محرك التقييم الذكي SVE 4.5 ومركز الرقابة المالي بـ 29 فحصاً لحظياً وعزل كامل للمساحات والكيانات.',
        severity: 'info',
        isActive: true,
        createdAt: now,
      },
    ],
    devices: [],
    headlessKeys: [],
    auditLogs: [],
    marketRates: getDefaultMarketRates('2026-12-13'),
  };
}

class PlatformStore {
  private state: LocalDbState;

  constructor() {
    this.state = this.loadState();
  }

  private loadState(): LocalDbState {
    if (getEnv().NODE_ENV === 'test') {
      return createInitialLocalState();
    }
    try {
      if (fs.existsSync(LOCAL_DB_FILE)) {
        const raw = fs.readFileSync(LOCAL_DB_FILE, 'utf8');
        return JSON.parse(raw) as LocalDbState;
      }
    } catch {
      // Fallback to fresh state if corrupted
    }
    const fresh = createInitialLocalState();
    this.persist(fresh);
    return fresh;
  }

  private persist(nextState = this.state): void {
    this.state = nextState;
    if (getEnv().NODE_ENV === 'test') return;
    try {
      fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only sandboxes
    }
  }

  public resetForTests(): void {
    this.state = createInitialLocalState();
  }

  private assertStorageReady(): void {
    if (getEnv().NODE_ENV === 'production' && !isSupabaseConfigured()) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'يرجى ضبط متغيرات البيئة SUPABASE_URL و SUPABASE_ANON_KEY و SUPABASE_SERVICE_ROLE_KEY في إعدادات النشر.',
      );
    }
  }

  public recordAudit(params: {
    workspaceId: string | null;
    actorUserId: string | null;
    actorEmail: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    meta?: RequestMeta;
    metadata?: Record<string, unknown>;
  }): void {
    this.state.auditLogs.unshift({
      id: crypto.randomUUID(),
      workspaceId: params.workspaceId,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      ipAddress: params.meta?.ip ?? null,
      userAgent: params.meta?.userAgent ?? null,
      requestId: params.meta?.requestId ?? null,
      metadata: params.metadata ?? {},
      createdAt: new Date().toISOString(),
    });
    if (this.state.auditLogs.length > 2000) {
      this.state.auditLogs.length = 2000;
    }
    this.persist();
  }

  // ==========================================================================
  // Auth, Registration, Principal Resolution & Multi-Workspace Membership
  // ==========================================================================

  private buildWorkspaceSummary(ws: StoredWorkspace, role: MemberRole, allowedEntityIds: string[] | null): WorkspaceSummary {
    const plan = PLAN_CATALOG[ws.planCode] ?? PLAN_CATALOG.TRIAL;
    return {
      id: ws.id,
      name: ws.name,
      slug: ws.slug,
      baseCurrency: ws.baseCurrency,
      planCode: ws.planCode,
      subscriptionStatus: ws.subscriptionStatus,
      role,
      enabledModules: [...plan.modules],
      permissions: [...ROLE_PERMISSIONS[role]],
      allowedEntityIds,
      onboardingCompleted: ws.onboardingCompleted,
      createdAt: ws.createdAt,
    };
  }

  public async registerAccount(
    input: {
      email: string;
      password: string;
      fullName: string;
      workspaceName: string;
      workspaceSlug: string;
      baseCurrency: CurrencyCode;
      licenseKey?: string;
    },
    meta?: RequestMeta,
  ): Promise<{ accessToken: string; principal: AuthenticatedPrincipal; workspaceId: string }> {
    this.assertStorageReady();
    const emailNorm = input.email.trim().toLowerCase();
    const slugNorm = input.workspaceSlug.trim().toLowerCase();

    if (isSupabaseConfigured()) {
      const authClient = createAuthClient();
      const admin = supabaseAdmin(meta);

      const { data: existingWs } = await admin
        .from('workspaces')
        .select('id')
        .eq('slug', slugNorm)
        .maybeSingle();
      if (existingWs) {
        throw Errors.validation('معرف المساحة (Slug) محجوز، اختر معرفاً آخر.');
      }

      const { data: createdAuth, error: createErr } = await admin.auth.admin.createUser({
        email: emailNorm,
        password: input.password,
        email_confirm: true,
      });
      if (createErr || !createdAuth.user) {
        throw Errors.validation(createErr?.message ?? 'تعذر إنشاء الحساب في Supabase Auth.');
      }

      const uid = createdAuth.user.id;
      await admin.from('user_profiles').upsert({
        user_id: uid,
        email: emailNorm,
        full_name: input.fullName,
      });

      const { count: saCount } = await admin
        .from('super_admins')
        .select('auth_user_id', { count: 'exact', head: true });
      if ((saCount ?? 0) === 0) {
        await admin.from('super_admins').insert({
          auth_user_id: uid,
          email: emailNorm,
          mfa_required: false,
        });
      }

      const clean = buildCleanWorkspaceData('pending', input.baseCurrency);
      const { data: wsRow, error: wsErr } = await admin
        .from('workspaces')
        .insert({
          slug: slugNorm,
          name: input.workspaceName,
          owner_user_id: uid,
          base_currency: input.baseCurrency,
          plan_code: 'TRIAL',
          subscription_status: 'TRIALING',
          settings: clean.settings,
        })
        .select('*')
        .single();

      if (wsErr || !wsRow) {
        throw Errors.validation(wsErr?.message ?? 'المعرف (slug) مستخدم مسبقاً.');
      }

      const wsId = String(wsRow.id);
      await admin.from('workspace_members').insert({
        workspace_id: wsId,
        user_id: uid,
        role: 'owner',
        permissions: [...ROLE_PERMISSIONS.owner],
      });

      await admin.from('entities').insert({
        workspace_id: wsId,
        code: 'PERSONAL',
        name: 'الذمة الشخصية',
        entity_type: 'Personal',
        currency: input.baseCurrency,
        color: '#2563eb',
      });

      await admin.from('categories').insert(
        clean.categories.map((c) => ({
          workspace_id: wsId,
          name: c.name,
          kind: c.kind,
          is_circulation_pass_through: c.isCirculationPassThrough,
          is_charity: c.isCharity,
          is_system_income: c.isSystemIncome,
        })),
      );

      const signIn = await authClient.auth.signInWithPassword({
        email: emailNorm,
        password: input.password,
      });
      const token = signIn.data.session?.access_token ?? '';
      if (!token) {
        throw Errors.validation('تم إنشاء الحساب لكن تعذر فتح الجلسة. يرجى تسجيل الدخول.');
      }

      if (input.licenseKey && token) {
        const userDb = supabaseForRequest(token, wsId, meta);
        const { error: licErr } = await userDb.rpc('activate_workspace_license', {
          p_license_key: input.licenseKey,
          p_workspace_id: wsId,
        });
        if (licErr) {
          throw Errors.validation(licErr.message);
        }
      }

      const principal = await this.resolvePrincipalFromToken(token);
      return { accessToken: token, principal, workspaceId: wsId };
    }

    // Local Multi-Tenant Store Execution
    if (this.state.users.some((u) => u.email === emailNorm)) {
      throw Errors.validation('البريد الإلكتروني مسجل مسبقاً.');
    }
    if (this.state.workspaces.some((w) => w.slug === slugNorm)) {
      throw Errors.validation('معرف المساحة (Slug) محجوز، اختر معرفاً آخر.');
    }

    let planCode: PlanCode = 'TRIAL';
    let subStatus: StoredWorkspace['subscriptionStatus'] = 'TRIALING';
    let matchedLicense: LicenseRecord | undefined;

    if (input.licenseKey && input.licenseKey.trim()) {
      const normKey = input.licenseKey.trim().toUpperCase();
      matchedLicense = this.state.licenses.find((l) => l.licenseKey === normKey);
      if (!matchedLicense) throw Errors.licenseInvalid();
      if (matchedLicense.status === 'USED') throw Errors.licenseUsed();
      if (matchedLicense.status === 'SUSPENDED') throw Errors.licenseSuspended();
      planCode = matchedLicense.planCode;
      subStatus = 'ACTIVE';
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const wsId = crypto.randomUUID();

    this.state.users.push({
      id: userId,
      email: emailNorm,
      fullName: input.fullName,
      passwordHash: hashPassword(input.password),
      mustChangePassword: false,
      isDisabled: false,
      isSuperAdmin: false,
      mfaVerified: false,
      createdAt: now,
    });

    const rawData = buildCleanWorkspaceData(wsId, input.baseCurrency);
    this.state.workspaces.push({
      id: wsId,
      name: input.workspaceName,
      slug: slugNorm,
      ownerUserId: userId,
      baseCurrency: input.baseCurrency,
      planCode,
      subscriptionStatus: subStatus,
      onboardingCompleted: false,
      createdAt: now,
      rawData,
    });

    this.state.memberships.push({
      id: crypto.randomUUID(),
      workspaceId: wsId,
      userId,
      role: 'owner',
      allowedEntityIds: null,
      isActive: true,
      createdAt: now,
    });

    if (matchedLicense) {
      matchedLicense.status = 'USED';
      matchedLicense.workspaceId = wsId;
      matchedLicense.workspaceName = input.workspaceName;
      matchedLicense.activatedAt = now;
    }

    this.recordAudit({
      workspaceId: wsId,
      actorUserId: userId,
      actorEmail: emailNorm,
      action: 'auth.registered',
      resourceType: 'workspace',
      resourceId: wsId,
      meta,
      metadata: { slug: slugNorm, planCode },
    });

    const accessToken = signDevJwt(userId);
    const principal = await this.resolvePrincipalFromToken(accessToken);
    return { accessToken, principal, workspaceId: wsId };
  }

  public async login(
    input: { email: string; password: string; workspaceSlug?: string },
    meta?: RequestMeta,
  ): Promise<{ accessToken: string; principal: AuthenticatedPrincipal }> {
    this.assertStorageReady();
    const emailNorm = input.email.trim().toLowerCase();

    if (isSupabaseConfigured()) {
      const authClient = createAuthClient();
      const { data, error } = await authClient.auth.signInWithPassword({
        email: emailNorm,
        password: input.password,
      });
      // ADR-0004 D8: Identical generic error for all invalid login modes
      if (error || !data.session) {
        throw Errors.invalidCredentials();
      }
      const principal = await this.resolvePrincipalFromToken(data.session.access_token);
      return { accessToken: data.session.access_token, principal };
    }

    const user = this.state.users.find((u) => u.email === emailNorm);
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw Errors.invalidCredentials();
    }
    if (user.isDisabled) {
      throw Errors.accountDisabled();
    }
    if (input.workspaceSlug) {
      const slugNorm = input.workspaceSlug.trim().toLowerCase();
      const ws = this.state.workspaces.find((w) => w.slug === slugNorm);
      if (!ws && !user.isSuperAdmin) {
        throw Errors.invalidCredentials();
      }
    }

    this.recordAudit({
      workspaceId: null,
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: user.id,
      meta,
    });

    const accessToken = signDevJwt(user.id);
    const principal = await this.resolvePrincipalFromToken(accessToken);
    return { accessToken, principal };
  }

  public async resolvePrincipalFromToken(accessToken: string): Promise<AuthenticatedPrincipal> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      const authClient = createAuthClient();
      const { data: userRes, error } = await authClient.auth.getUser(accessToken);
      if (error || !userRes.user) {
        throw Errors.unauthorized();
      }
      const uid = userRes.user.id;
      const userDb = supabaseForRequest(accessToken);

      const [{ data: profile }, { data: sa }, { data: memberships }] = await Promise.all([
        userDb.from('user_profiles').select('*').eq('user_id', uid).maybeSingle(),
        userDb.from('super_admins').select('*').eq('auth_user_id', uid).maybeSingle(),
        userDb
          .from('workspace_members')
          .select('role, permissions, allowed_entity_ids, workspaces(*)')
          .eq('user_id', uid)
          .eq('is_active', true),
      ]);

      if (profile?.is_disabled) {
        throw Errors.accountDisabled();
      }

      const workspaces: WorkspaceSummary[] = (memberships ?? [])
        .map((m: Record<string, unknown>) => {
          const ws = m.workspaces as Record<string, unknown> | null;
          if (!ws) return null;
          const planCode = (ws.plan_code as PlanCode) ?? 'TRIAL';
          const plan = PLAN_CATALOG[planCode] ?? PLAN_CATALOG.TRIAL;
          const role = (m.role as MemberRole) ?? 'viewer';
          return {
            id: String(ws.id),
            name: String(ws.name),
            slug: String(ws.slug),
            baseCurrency: (ws.base_currency as CurrencyCode) ?? 'EGP',
            planCode,
            subscriptionStatus:
              (ws.subscription_status as WorkspaceSummary['subscriptionStatus']) ?? 'TRIALING',
            role,
            enabledModules: [...plan.modules],
            permissions: [...ROLE_PERMISSIONS[role]],
            allowedEntityIds: (m.allowed_entity_ids as string[] | null) ?? null,
            onboardingCompleted: Boolean(ws.onboarding_completed),
            createdAt: String(ws.created_at),
          } satisfies WorkspaceSummary;
        })
        .filter((x): x is WorkspaceSummary => x !== null);

      return {
        userId: uid,
        email: String(profile?.email ?? userRes.user.email ?? ''),
        fullName: String(profile?.full_name ?? userRes.user.email ?? 'User'),
        mustChangePassword: Boolean(profile?.must_change_password),
        isSuperAdmin: Boolean(sa),
        mfaVerified: true,
        workspaces,
      };
    }

    const userId = verifyDevJwt(accessToken);
    if (!userId) throw Errors.unauthorized();
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) throw Errors.unauthorized();
    if (user.isDisabled) throw Errors.accountDisabled();

    const userMemberships = this.state.memberships.filter(
      (m) => m.userId === user.id && m.isActive,
    );
    const workspaces: WorkspaceSummary[] = [];
    for (const m of userMemberships) {
      const ws = this.state.workspaces.find((w) => w.id === m.workspaceId);
      if (ws) {
        workspaces.push(this.buildWorkspaceSummary(ws, m.role, m.allowedEntityIds));
      }
    }

    // Super Admins with active time-boxed Support Grants can inspect granted workspaces read-only
    if (user.isSuperAdmin) {
      const nowIso = new Date().toISOString();
      for (const grant of this.state.supportGrants) {
        if (!grant.revokedAt && grant.expiresAt > nowIso) {
          const ws = this.state.workspaces.find((w) => w.id === grant.workspaceId);
          if (ws && !workspaces.some((x) => x.id === ws.id)) {
            workspaces.push(this.buildWorkspaceSummary(ws, 'viewer', null));
          }
        }
      }
    }

    return {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      mustChangePassword: user.mustChangePassword,
      isSuperAdmin: user.isSuperAdmin,
      mfaVerified: user.mfaVerified,
      workspaces,
    };
  }

  public async changePassword(
    principal: AuthenticatedPrincipal,
    accessToken: string,
    newPassword: string,
    meta?: RequestMeta,
  ): Promise<void> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      const admin = supabaseAdmin(meta);
      const { error: pwErr } = await admin.auth.admin.updateUserById(principal.userId, {
        password: newPassword,
      });
      if (pwErr) {
        throw Errors.validation('فشل تحديث كلمة المرور في Supabase Auth.');
      }
      const userDb = supabaseForRequest(accessToken, undefined, meta);
      await userDb
        .from('user_profiles')
        .update({ must_change_password: false })
        .eq('user_id', principal.userId);
      return;
    }

    const user = this.state.users.find((u) => u.id === principal.userId);
    if (!user) throw Errors.notFound();
    user.passwordHash = hashPassword(newPassword);
    user.mustChangePassword = false;
    this.recordAudit({
      workspaceId: null,
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.password_changed',
      resourceType: 'user',
      resourceId: user.id,
      meta,
    });
  }

  // ==========================================================================
  // Workspaces, Team Members, Subscriptions & Licenses
  // ==========================================================================

  public async createAdditionalWorkspace(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    input: { name: string; slug: string; baseCurrency: CurrencyCode; seedDemo: boolean },
    meta?: RequestMeta,
  ): Promise<WorkspaceSummary> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.createAdditionalWorkspace(accessToken, principal, input, meta);
    }
    const slugNorm = input.slug.trim().toLowerCase();
    if (this.state.workspaces.some((w) => w.slug === slugNorm)) {
      throw Errors.validation('معرف المساحة (Slug) مستخدم بالفعل.');
    }
    const wsId = crypto.randomUUID();
    const now = new Date().toISOString();
    const rawData = input.seedDemo
      ? buildCommercialDemoData(wsId, input.baseCurrency)
      : buildCleanWorkspaceData(wsId, input.baseCurrency);

    const ws: StoredWorkspace = {
      id: wsId,
      name: input.name,
      slug: slugNorm,
      ownerUserId: principal.userId,
      baseCurrency: input.baseCurrency,
      planCode: 'ENTREPRENEUR',
      subscriptionStatus: 'TRIALING',
      onboardingCompleted: input.seedDemo,
      createdAt: now,
      rawData,
    };
    this.state.workspaces.push(ws);
    this.state.memberships.push({
      id: crypto.randomUUID(),
      workspaceId: wsId,
      userId: principal.userId,
      role: 'owner',
      allowedEntityIds: null,
      isActive: true,
      createdAt: now,
    });
    this.recordAudit({
      workspaceId: wsId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'workspace.created',
      resourceType: 'workspace',
      resourceId: wsId,
      meta,
      metadata: { slug: slugNorm, seedDemo: input.seedDemo },
    });
    return this.buildWorkspaceSummary(ws, 'owner', null);
  }

  public async activateLicenseOnWorkspace(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    licenseKey: string,
    meta?: RequestMeta,
  ): Promise<{ planCode: PlanCode; subscriptionStatus: string }> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.activateLicenseOnWorkspace(accessToken, workspaceId, licenseKey, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const normKey = licenseKey.trim().toUpperCase();
    const lic = this.state.licenses.find((l) => l.licenseKey === normKey);
    if (!lic) throw Errors.licenseInvalid();
    if (lic.status === 'USED') throw Errors.licenseUsed();
    if (lic.status === 'SUSPENDED') throw Errors.licenseSuspended();

    lic.status = 'USED';
    lic.workspaceId = ws.id;
    lic.workspaceName = ws.name;
    lic.activatedAt = new Date().toISOString();

    ws.planCode = lic.planCode;
    ws.subscriptionStatus = 'ACTIVE';

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'license.activated',
      resourceType: 'license',
      resourceId: lic.id,
      meta,
      metadata: { planCode: lic.planCode },
    });

    return { planCode: ws.planCode, subscriptionStatus: ws.subscriptionStatus };
  }

  public async listWorkspaceMembers(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ) {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listWorkspaceMembers(accessToken, workspaceId, meta);
    }
    const members = this.state.memberships.filter((m) => m.workspaceId === workspaceId);
    return members.map((m) => {
      const u = this.state.users.find((x) => x.id === m.userId);
      return {
        membershipId: m.id,
        userId: m.userId,
        email: u?.email ?? '',
        fullName: u?.fullName ?? '',
        role: m.role,
        allowedEntityIds: m.allowedEntityIds,
        isActive: m.isActive,
        createdAt: m.createdAt,
      };
    });
  }

  public async inviteWorkspaceMember(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    input: {
      email: string;
      fullName: string;
      role: MemberRole;
      allowedEntityIds: string[] | null;
      tempPassword?: string;
    },
    meta?: RequestMeta,
  ) {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.inviteWorkspaceMember(accessToken, workspaceId, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const plan = PLAN_CATALOG[ws.planCode];
    const activeCount = this.state.memberships.filter(
      (m) => m.workspaceId === workspaceId && m.isActive,
    ).length;
    if (activeCount >= plan.maxMembers) {
      throw Errors.planLimitExceeded('members');
    }

    const emailNorm = input.email.trim().toLowerCase();
    let user = this.state.users.find((u) => u.email === emailNorm);
    const generatedTempPassword = input.tempPassword ?? 'Temp@Core2026';

    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email: emailNorm,
        fullName: input.fullName,
        passwordHash: hashPassword(generatedTempPassword),
        mustChangePassword: true, // ADR-0004 D5 Server-enforced password change gate!
        isDisabled: false,
        isSuperAdmin: false,
        mfaVerified: false,
        createdAt: new Date().toISOString(),
      };
      this.state.users.push(user);
    }

    if (
      this.state.memberships.some(
        (m) => m.workspaceId === workspaceId && m.userId === user!.id,
      )
    ) {
      throw Errors.validation('هذا العضو مضاف بالفعل في مساحة العمل.');
    }

    const membership: StoredMembership = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: user.id,
      role: input.role,
      allowedEntityIds: input.allowedEntityIds,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.memberships.push(membership);

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'member.invited',
      resourceType: 'workspace_member',
      resourceId: membership.id,
      meta,
      metadata: { invitedEmail: emailNorm, role: input.role },
    });

    return {
      membershipId: membership.id,
      email: user.email,
      role: membership.role,
      mustChangePassword: user.mustChangePassword,
      tempPasswordIssued: generatedTempPassword,
    };
  }

  // ==========================================================================
  // Domain Workbook Computation & Mutations (Strictly Scoped to Workspace!)
  // ==========================================================================

  private getStoredWorkspaceOrThrow(workspaceId: string): StoredWorkspace {
    const ws = this.state.workspaces.find((w) => w.id === workspaceId);
    if (!ws) throw Errors.notFound('مساحة العمل غير موجودة.');
    // Sheet SET!Y1 = TODAY(), unless the user pinned a date
    if (!ws.rawData.settings.sysTodayPinned) ws.rawData.settings.sysToday = todayIso();
    return ws;
  }

  public async getComputedWorkbook(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.getComputedWorkbook(accessToken, workspaceId, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    return computeFullWorkbook(ws.rawData, this.state.marketRates);
  }

  public async getMarketRates(): Promise<MarketRates> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.getMarketRates();
    }
    return this.state.marketRates;
  }

  public async updateMarketTicker(
    accessToken: string,
    workspaceId: string,
    ticker: string,
    price: number,
    gold24kEgp?: number,
    usdEgp?: number,
    meta?: RequestMeta,
    extra?: {
      sarEgp?: number;
      aedEgp?: number;
      btcUsd?: number;
      egx30?: number;
      egx33Shariah?: number;
      egx100?: number;
    },
  ): Promise<MarketRates> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.updateMarketTicker(
        accessToken,
        workspaceId,
        ticker,
        price,
        gold24kEgp,
        usdEgp,
        meta,
        extra,
      );
    }
    const now = new Date().toISOString();
    if (gold24kEgp && gold24kEgp > 0) {
      this.state.marketRates.gold24kEgp = gold24kEgp;
      this.state.marketRates.gold21kEgp = Math.round(gold24kEgp * 0.875);
      this.state.marketRates.gold18kEgp = Math.round(gold24kEgp * 0.75);
      this.state.marketRates.tickers['GOLD:24K_EGP'] = {
        price: gold24kEgp,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    if (usdEgp && usdEgp > 0) {
      this.state.marketRates.usdEgp = usdEgp;
    }
    if (extra?.sarEgp && extra.sarEgp > 0) this.state.marketRates.sarEgp = extra.sarEgp;
    if (extra?.aedEgp && extra.aedEgp > 0) this.state.marketRates.aedEgp = extra.aedEgp;
    if (extra?.btcUsd && extra.btcUsd > 0) {
      this.state.marketRates.btcUsd = extra.btcUsd;
      this.state.marketRates.tickers['CURRENCY:BTCUSD'] = {
        price: extra.btcUsd,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    if (extra?.egx30 && extra.egx30 > 0) this.state.marketRates.egx30 = extra.egx30;
    if (extra?.egx33Shariah && extra.egx33Shariah > 0) this.state.marketRates.egx33Shariah = extra.egx33Shariah;
    if (extra?.egx100 && extra.egx100 > 0) this.state.marketRates.egx100 = extra.egx100;
    if (ticker) {
      this.state.marketRates.tickers[ticker] = {
        price,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    this.state.marketRates.updatedAt = now;
    this.persist();
    return this.state.marketRates;
  }

  public async updateSettings(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    patch: Partial<WorkspaceSettings>,
    meta?: RequestMeta,
  ): Promise<WorkspaceSettings> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.updateSettings(accessToken, workspaceId, patch, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    ws.rawData.settings = {
      ...ws.rawData.settings,
      ...patch,
      salaryForecast: {
        ...ws.rawData.settings.salaryForecast,
        ...(patch.salaryForecast ?? {}),
      },
    };
    if (patch.baseCurrency) {
      ws.baseCurrency = patch.baseCurrency;
    }
    ws.onboardingCompleted = true;
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'settings.updated',
      resourceType: 'settings',
      resourceId: workspaceId,
      meta,
    });
    return ws.rawData.settings;
  }

  public async upsertEntityGroup(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    group: Omit<EntityGroup, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<EntityGroup> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertEntityGroup(accessToken, workspaceId, group, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const id = group.id ?? crypto.randomUUID();
    const record: EntityGroup = {
      id,
      code: group.code.toUpperCase(),
      name: group.name,
      description: group.description ?? '',
    };
    const idx = ws.rawData.entityGroups.findIndex((g) => g.id === id);
    if (idx >= 0) ws.rawData.entityGroups[idx] = record;
    else ws.rawData.entityGroups.push(record);

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'entity_group.upserted',
      resourceType: 'entity_group',
      resourceId: id,
      meta,
    });
    return record;
  }

  public async upsertEntity(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    entity: Omit<FinancialEntity, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<FinancialEntity> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertEntity(accessToken, workspaceId, entity, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const plan = PLAN_CATALOG[ws.planCode];
    const existingIdx = entity.id
      ? ws.rawData.entities.findIndex((e) => e.id === entity.id)
      : -1;

    if (existingIdx < 0 && ws.rawData.entities.length >= plan.maxEntities) {
      throw Errors.planLimitExceeded('entities');
    }

    const id = entity.id ?? crypto.randomUUID();
    const record: FinancialEntity = {
      id,
      code: entity.code.toUpperCase(),
      name: entity.name,
      entityType: entity.entityType,
      groupId: entity.groupId ?? null,
      currency: entity.currency,
      color: entity.color || '#4f46e5',
    };
    if (existingIdx >= 0) ws.rawData.entities[existingIdx] = record;
    else ws.rawData.entities.push(record);

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'entity.upserted',
      resourceType: 'entity',
      resourceId: id,
      meta,
    });
    return record;
  }

  public async upsertCategory(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    cat: Omit<CategoryDef, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<CategoryDef> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertCategory(accessToken, workspaceId, cat, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const id = cat.id ?? crypto.randomUUID();
    const record: CategoryDef = { ...cat, id };
    const idx = ws.rawData.categories.findIndex(
      (c) => c.id === id || c.name.toLowerCase() === cat.name.toLowerCase(),
    );
    if (idx >= 0) ws.rawData.categories[idx] = { ...record, id: ws.rawData.categories[idx]!.id };
    else ws.rawData.categories.push(record);

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'category.upserted',
      resourceType: 'category',
      resourceId: record.id,
      meta,
    });
    return record;
  }

  public async upsertSVEAsset(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Partial<SVEAssetRecord> & Pick<SVEAssetRecord, 'name' | 'entityId' | 'valuationMethod'>,
    meta?: RequestMeta,
  ): Promise<SVEAssetRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertSVEAsset(accessToken, workspace, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    const plan = PLAN_CATALOG[ws.planCode];

    if (!ws.rawData.entities.some((e) => e.id === input.entityId)) {
      throw Errors.crossWorkspace();
    }
    if (
      workspace.allowedEntityIds &&
      !workspace.allowedEntityIds.includes(input.entityId)
    ) {
      throw Errors.entityAccessDenied();
    }

    const existingIdx = input.id
      ? ws.rawData.sveAssets.findIndex((a) => a.id === input.id)
      : -1;
    if (existingIdx < 0 && ws.rawData.sveAssets.length >= plan.maxAssets) {
      throw Errors.planLimitExceeded('assets');
    }

    const id = input.id ?? crypto.randomUUID();
    const nextCode =
      input.code ||
      (existingIdx >= 0
        ? ws.rawData.sveAssets[existingIdx]!.code
        : `A${String(ws.rawData.sveAssets.length + 1).padStart(2, '0')}`);

    const record: SVEAssetRecord = {
      id,
      code: nextCode,
      name: input.name,
      entityId: input.entityId,
      valuationMethod: input.valuationMethod,
      liquidType: input.liquidType ?? (input.valuationMethod === 'Liquid' ? 'Cash' : 'Asset_Hardware'),
      liquidityTierOverride: input.liquidityTierOverride ?? null,
      subType: input.subType ?? 'Cash_Wallet',
      historicalCost: input.historicalCost ?? 0,
      replacementCost: input.replacementCost ?? 0,
      docScore: input.docScore ?? 0,
      transferScore: input.transferScore ?? 0,
      autoScore: input.autoScore ?? 0,
      incomeScore: input.incomeScore ?? 0,
      conditionScore: input.conditionScore ?? 4,
      acquisitionDate: input.acquisitionDate ?? ws.rawData.settings.sysToday,
      lastAuditDate: input.lastAuditDate ?? ws.rawData.settings.sysToday,
      assetState: input.assetState ?? 'Active',
      ifrsLevel: input.ifrsLevel ?? 'L1',
      certaintyPct: input.certaintyPct ?? defaultCertainty(input.liquidType, input.name),
      expectedCollectionDate: input.expectedCollectionDate ?? null,
      moatScalability: input.moatScalability ?? 1,
      prodImpact: input.prodImpact ?? 3,
      mentalLoad: input.mentalLoad ?? 1,
      note: input.note ?? '',
    };

    if (existingIdx >= 0) ws.rawData.sveAssets[existingIdx] = record;
    else ws.rawData.sveAssets.push(record);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'sve.asset_upserted',
      resourceType: 'sve_asset',
      resourceId: id,
      meta,
      metadata: { code: record.code, name: record.name },
    });
    return record;
  }

  public async postTransaction(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: {
      assetUsedId: string;
      toAssetId?: string | null;
      transDate: string;
      type: LedgerTransactionRecord['type'];
      amount: number;
      category: string;
      liabilityId?: string | null;
      goalId?: string | null;
      beneficiaryEntityId?: string | null;
      note?: string;
      attachmentUrl?: string | null;
      idempotencyKey?: string;
      enforceEntityIsolation?: string;
      source?: LedgerTransactionRecord['source'];
    },
    meta?: RequestMeta,
  ): Promise<LedgerTransactionRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.postTransaction(accessToken, workspace, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);

    // 1. Idempotency guarantee (same key returns existing tx once)
    if (input.idempotencyKey) {
      const existing = ws.rawData.transactions.find(
        (t) => t.idempotencyKey === input.idempotencyKey,
      );
      if (existing) return existing;
    }

    // 2. Verify foreign keys strictly belong to this workspace
    const srcAsset = ws.rawData.sveAssets.find((a) => a.id === input.assetUsedId);
    if (!srcAsset) throw Errors.crossWorkspace();

    if (
      workspace.allowedEntityIds &&
      !workspace.allowedEntityIds.includes(srcAsset.entityId)
    ) {
      throw Errors.entityAccessDenied();
    }

    // 3. Entity Isolation Guard (prevents accidental cross-entity cash leakage)
    if (
      input.enforceEntityIsolation &&
      input.enforceEntityIsolation !== 'TOTAL_PORTFOLIO' &&
      srcAsset.entityId !== input.enforceEntityIsolation &&
      !input.beneficiaryEntityId
    ) {
      const srcEnt = ws.rawData.entities.find((e) => e.id === srcAsset.entityId);
      throw Errors.entityIsolation(
        `⚠️ جدار عزل الكيانات: الأصل (${srcAsset.name}) يتبع الكيان [${srcEnt?.name ?? srcAsset.entityId}]؛ اختر خزنة تابعة للكيان النشط أو حدد الكيان المستفيد صراحةً.`,
      );
    }

    if (input.type === 'Transfer') {
      if (!input.toAssetId) {
        throw Errors.validation('يجب تحديد الحساب المستلم في عمليات التحويل.');
      }
      const dstAsset = ws.rawData.sveAssets.find((a) => a.id === input.toAssetId);
      if (!dstAsset) throw Errors.crossWorkspace();
    }

    if (input.liabilityId && !ws.rawData.liabilities.some((l) => l.id === input.liabilityId)) {
      throw Errors.crossWorkspace();
    }
    if (input.goalId && !ws.rawData.goals.some((g) => g.id === input.goalId)) {
      throw Errors.crossWorkspace();
    }

    const code = `T${String(ws.rawData.transactions.length + 1).padStart(4, '0')}`;
    const tx: LedgerTransactionRecord = {
      id: crypto.randomUUID(),
      code,
      assetUsedId: input.assetUsedId,
      toAssetId: input.toAssetId ?? null,
      transDate: input.transDate,
      type: input.type,
      amount: input.amount,
      category: input.category,
      liabilityId: input.liabilityId ?? null,
      goalId: input.goalId ?? null,
      beneficiaryEntityId: input.beneficiaryEntityId ?? null,
      note: input.note ?? '',
      attachmentUrl: input.attachmentUrl ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      reversalOfTxId: null,
      reversedByTxId: null,
      source: input.source ?? 'web',
      createdAt: new Date().toISOString(),
    };

    ws.rawData.transactions.push(tx);
    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'ledger.transaction_posted',
      resourceType: 'transaction',
      resourceId: tx.id,
      meta,
      metadata: { code: tx.code, type: tx.type, amount: tx.amount },
    });
    return tx;
  }

  public async reverseTransaction(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    txId: string,
    reason: string,
    meta?: RequestMeta,
  ): Promise<LedgerTransactionRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.reverseTransaction(accessToken, workspace.id, txId, reason, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    const orig = ws.rawData.transactions.find((t) => t.id === txId);
    if (!orig) throw Errors.notFound('الحركة المالية غير موجودة.');
    if (orig.reversedByTxId || orig.reversalOfTxId) {
      throw new AppError(
        409,
        'REVERSAL_ALREADY_APPLIED',
        'تم تنفيذ قيد عكسي لهذه الحركة مسبقاً.',
      );
    }

    let revType: LedgerTransactionRecord['type'] = 'Income';
    let srcId = orig.assetUsedId;
    let dstId: string | null = null;

    if (orig.type === 'Income') {
      revType = 'Expense';
    } else if (orig.type === 'Expense' || orig.type === 'Equity') {
      revType = 'Income';
    } else if (orig.type === 'Transfer' && orig.toAssetId) {
      revType = 'Transfer';
      srcId = orig.toAssetId;
      dstId = orig.assetUsedId;
    }

    const rev = await this.postTransaction(
      accessToken,
      principal,
      workspace,
      {
        assetUsedId: srcId,
        toAssetId: dstId,
        transDate: ws.rawData.settings.sysToday,
        type: revType,
        amount: orig.amount,
        category: orig.category,
        beneficiaryEntityId: orig.beneficiaryEntityId,
        note: `🔄 قيد عكسي لـ ${orig.code}: ${reason}`,
        idempotencyKey: `rev-${orig.id}`,
      },
      meta,
    );

    rev.reversalOfTxId = orig.id;
    orig.reversedByTxId = rev.id;
    this.persist();
    return rev;
  }

  public async upsertLiability(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<LiabilityRecord, 'id' | 'code' | 'note'> & { id?: string; code?: string; note?: string },
    meta?: RequestMeta,
  ): Promise<LiabilityRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertLiability(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    if (!ws.rawData.entities.some((e) => e.id === input.entityId)) {
      throw Errors.crossWorkspace();
    }
    const idx = input.id ? ws.rawData.liabilities.findIndex((l) => l.id === input.id) : -1;
    const id = input.id ?? crypto.randomUUID();
    const code =
      input.code ||
      (idx >= 0
        ? ws.rawData.liabilities[idx]!.code
        : `L${String(ws.rawData.liabilities.length + 1).padStart(2, '0')}`);

    const rec: LiabilityRecord = {
      id,
      code,
      creditor: input.creditor,
      amount: input.amount,
      dueDate: input.dueDate,
      entityId: input.entityId,
      liabilType: input.liabilType,
      note: input.note ?? '',
    };
    if (idx >= 0) ws.rawData.liabilities[idx] = rec;
    else ws.rawData.liabilities.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'liability.upserted',
      resourceType: 'liability',
      resourceId: id,
      meta,
    });
    return rec;
  }

  public async upsertInvestmentHolding(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<InvestmentHoldingRecord, 'id' | 'code' | 'shariahNote' | 'manualPrice' | 'lastPricedDate'> & {
      id?: string;
      code?: string;
      manualPrice?: number | null;
      lastPricedDate?: string | null;
      shariahNote?: string;
    },
    meta?: RequestMeta,
  ): Promise<InvestmentHoldingRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertInvestmentHolding(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    if (!ws.rawData.sveAssets.some((a) => a.id === input.linkedAssetId)) {
      throw Errors.crossWorkspace();
    }
    const idx = input.id
      ? ws.rawData.investmentHoldings.findIndex((h) => h.id === input.id)
      : -1;
    const id = input.id ?? crypto.randomUUID();
    const code =
      input.code ||
      (idx >= 0
        ? ws.rawData.investmentHoldings[idx]!.code
        : `INV-${String(ws.rawData.investmentHoldings.length + 1).padStart(2, '0')}`);

    const rec: InvestmentHoldingRecord = {
      id,
      code,
      platform: input.platform,
      linkedAssetId: input.linkedAssetId,
      ticker: input.ticker,
      name: input.name,
      assetClass: input.assetClass,
      currency: input.currency,
      manualPrice: input.manualPrice ?? null,
      lastPricedDate: input.lastPricedDate ?? ws.rawData.settings.sysToday,
      priceSource: input.priceSource,
      shariahNote: input.shariahNote ?? '',
      status: input.status,
    };
    if (idx >= 0) ws.rawData.investmentHoldings[idx] = rec;
    else ws.rawData.investmentHoldings.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'investment.holding_upserted',
      resourceType: 'investment_holding',
      resourceId: id,
      meta,
    });
    return rec;
  }

  public async postInvestmentOrder(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<InvestmentOrderRecord, 'id' | 'idempotencyKey' | 'note'> & {
      idempotencyKey?: string;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<InvestmentOrderRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.postInvestmentOrder(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    if (input.idempotencyKey) {
      const ex = ws.rawData.investmentOrders.find(
        (o) => o.idempotencyKey === input.idempotencyKey,
      );
      if (ex) return ex;
    }
    if (!ws.rawData.investmentHoldings.some((h) => h.id === input.holdingId)) {
      throw Errors.crossWorkspace();
    }
    const rec: InvestmentOrderRecord = {
      id: crypto.randomUUID(),
      holdingId: input.holdingId,
      orderDate: input.orderDate,
      orderType: input.orderType,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      fee: input.fee,
      currency: input.currency,
      amountBaseEgp: input.amountBaseEgp,
      costBasisSoldEgp: input.costBasisSoldEgp,
      idempotencyKey: input.idempotencyKey ?? null,
      note: input.note ?? '',
    };
    ws.rawData.investmentOrders.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'investment.order_posted',
      resourceType: 'investment_order',
      resourceId: rec.id,
      meta,
    });
    return rec;
  }

  public async upsertBudgetCeiling(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<BudgetCeilingRecord, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<BudgetCeilingRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertBudgetCeiling(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    if (!ws.rawData.entities.some((e) => e.id === input.entityId)) {
      throw Errors.crossWorkspace();
    }
    const idx = ws.rawData.budgetCeilings.findIndex(
      (b) =>
        b.id === input.id ||
        (b.category === input.category && b.entityId === input.entityId),
    );
    const rec: BudgetCeilingRecord = {
      id: idx >= 0 ? ws.rawData.budgetCeilings[idx]!.id : (input.id ?? crypto.randomUUID()),
      category: input.category,
      entityId: input.entityId,
      monthlyCeiling: input.monthlyCeiling,
    };
    if (idx >= 0) ws.rawData.budgetCeilings[idx] = rec;
    else ws.rawData.budgetCeilings.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'budget.upserted',
      resourceType: 'budget_ceiling',
      resourceId: rec.id,
      meta,
    });
    return rec;
  }

  public async upsertGoal(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<FinancialGoalRecord, 'id' | 'code' | 'note' | 'linkedAssetId'> & {
      id?: string;
      code?: string;
      linkedAssetId?: string | null;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<FinancialGoalRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertGoal(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    const idx = input.id ? ws.rawData.goals.findIndex((g) => g.id === input.id) : -1;
    const id = input.id ?? crypto.randomUUID();
    const code =
      input.code ||
      (idx >= 0
        ? ws.rawData.goals[idx]!.code
        : `W${String(ws.rawData.goals.length + 1).padStart(2, '0')}`);

    const rec: FinancialGoalRecord = {
      id,
      code,
      name: input.name,
      estimatedCost: input.estimatedCost,
      targetDate: input.targetDate,
      priority: input.priority,
      dominoTier: input.dominoTier,
      fundingPool: input.fundingPool,
      linkedAssetId: input.linkedAssetId ?? null,
      entityId: input.entityId ?? null,
      status: input.status,
      note: input.note ?? '',
    };
    if (idx >= 0) ws.rawData.goals[idx] = rec;
    else ws.rawData.goals.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'goal.upserted',
      resourceType: 'goal',
      resourceId: id,
      meta,
    });
    return rec;
  }

  public async upsertForecastItem(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<ForecastItemRecord, 'id' | 'code' | 'note' | 'linkedAssetId' | 'linkedCategory'> & {
      id?: string;
      code?: string;
      linkedAssetId?: string | null;
      linkedCategory?: string | null;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<ForecastItemRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertForecastItem(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    if (!ws.rawData.entities.some((e) => e.id === input.entityId)) {
      throw Errors.crossWorkspace();
    }
    const idx = input.id ? ws.rawData.forecastItems.findIndex((f) => f.id === input.id) : -1;
    const id = input.id ?? crypto.randomUUID();
    const code =
      input.code ||
      (idx >= 0
        ? ws.rawData.forecastItems[idx]!.code
        : `F${String(ws.rawData.forecastItems.length + 1).padStart(3, '0')}`);

    const rec: ForecastItemRecord = {
      id,
      code,
      sourceName: input.sourceName,
      entityId: input.entityId,
      sourceType: input.sourceType,
      expectedDate: input.expectedDate,
      baseAmount: input.baseAmount,
      certaintyPct: input.certaintyPct,
      linkedAssetId: input.linkedAssetId ?? null,
      linkedCategory: input.linkedCategory ?? null,
      note: input.note ?? '',
    };
    if (idx >= 0) ws.rawData.forecastItems[idx] = rec;
    else ws.rawData.forecastItems.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'forecast.upserted',
      resourceType: 'forecast_item',
      resourceId: id,
      meta,
    });
    return rec;
  }

  public async upsertIncomeMilestone(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspace: WorkspaceSummary,
    input: Omit<IncomeMilestoneRecord, 'id' | 'strategyNote'> & { id?: string; strategyNote?: string },
    meta?: RequestMeta,
  ): Promise<IncomeMilestoneRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.upsertIncomeMilestone(accessToken, workspace.id, input, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspace.id);
    const idx = input.id
      ? ws.rawData.incomeMilestones.findIndex((m) => m.id === input.id)
      : -1;
    const rec: IncomeMilestoneRecord = {
      id: input.id ?? crypto.randomUUID(),
      title: input.title,
      targetMonthlyIncome: input.targetMonthlyIncome,
      targetYear: input.targetYear,
      strategyNote: input.strategyNote ?? '',
    };
    if (idx >= 0) ws.rawData.incomeMilestones[idx] = rec;
    else ws.rawData.incomeMilestones.push(rec);

    this.recordAudit({
      workspaceId: ws.id,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'milestone.upserted',
      resourceType: 'income_milestone',
      resourceId: rec.id,
      meta,
    });
    return rec;
  }

  public async takeWealthSnapshot(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    note = 'لقطة إغلاق شهرية معتمدة',
    meta?: RequestMeta,
  ): Promise<WealthSnapshotRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.takeWealthSnapshot(accessToken, workspaceId, note, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const wb = await this.getComputedWorkbook(accessToken, workspaceId, meta);
    const total = wb.statements.totalPortfolioRow;

    const snap: WealthSnapshotRecord = {
      id: crypto.randomUUID(),
      periodMonth: wb.settings.sysToday.slice(0, 7),
      snapshotDate: wb.settings.sysToday,
      totalAssets: total.totalAssets,
      totalLiabilities: total.totalLiabilities,
      netWorth: total.netEquity,
      liquidCash: total.cashAndBanks,
      auditHealthPct: wb.dashboard.auditHealthScorePct,
      note,
      entityBreakdown: wb.statements.balanceSheet.map((r) => ({
        entityName: r.scopeName,
        totalAssets: r.totalAssets,
        totalLiabilities: r.totalLiabilities,
        netEquity: r.netEquity,
        cash: r.cashAndBanks,
      })),
    };

    // FND-12: Deduplicate same-day unchanged snapshot (update note instead of inserting duplicate row)
    const latest = ws.rawData.snapshots[0];
    if (
      latest &&
      latest.snapshotDate === snap.snapshotDate &&
      latest.totalAssets === snap.totalAssets &&
      latest.totalLiabilities === snap.totalLiabilities &&
      latest.netWorth === snap.netWorth &&
      latest.liquidCash === snap.liquidCash
    ) {
      latest.note = note;
      latest.auditHealthPct = snap.auditHealthPct;
      this.persist();
      return latest;
    }

    ws.rawData.snapshots.unshift(snap);

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'snapshot.created',
      resourceType: 'wealth_snapshot',
      resourceId: snap.id,
      meta,
    });
    return snap;
  }

  // ==========================================================================
  // Migration, Factory Reset, Demo Sandbox, Headless API, Support, Devices, Admin
  // ==========================================================================

  public async factoryResetWorkspace(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    takeBackupSnapshot: boolean,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.factoryResetWorkspace(
        accessToken,
        workspaceId,
        takeBackupSnapshot,
        meta,
      );
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const preservedSnapshots = [...ws.rawData.snapshots];
    if (takeBackupSnapshot && ws.rawData.sveAssets.length > 0) {
      const preSnap = await this.takeWealthSnapshot(
        accessToken,
        principal,
        workspaceId,
        'نسخة احتياطية تلقائية قبل تصفير المصنع (Factory Reset)',
        meta,
      );
      preservedSnapshots.unshift(preSnap);
    }

    const clean = buildCleanWorkspaceData(ws.id, ws.baseCurrency, ws.rawData.settings.sysToday);
    clean.snapshots = preservedSnapshots;
    ws.rawData = clean;

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'workspace.factory_reset',
      resourceType: 'workspace',
      resourceId: workspaceId,
      meta,
    });
    return computeFullWorkbook(ws.rawData, this.state.marketRates);
  }

  public async loadDemoSandboxIntoWorkspace(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.loadDemoSandboxIntoWorkspace(accessToken, workspaceId, meta);
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    const preservedSnapshots = [...ws.rawData.snapshots];
    const demo = buildCommercialDemoData(ws.id, ws.baseCurrency, ws.rawData.settings.sysToday);
    demo.snapshots = preservedSnapshots;
    ws.rawData = demo;
    ws.onboardingCompleted = true;

    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'workspace.demo_loaded',
      resourceType: 'workspace',
      resourceId: workspaceId,
      meta,
    });
    return computeFullWorkbook(ws.rawData, this.state.marketRates);
  }

  public async replaceWorkspaceRawData(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    importedRaw: WorkspaceRawData,
    sourceLabel: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.replaceWorkspaceRawData(
        accessToken,
        workspaceId,
        importedRaw,
        sourceLabel,
        meta,
      );
    }
    const ws = this.getStoredWorkspaceOrThrow(workspaceId);
    ws.rawData = {
      ...importedRaw,
      workspaceId,
    };
    ws.onboardingCompleted = true;
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'migration.imported',
      resourceType: 'workspace',
      resourceId: workspaceId,
      meta,
      metadata: {
        source: sourceLabel,
        entities: importedRaw.entities.length,
        assets: importedRaw.sveAssets.length,
        transactions: importedRaw.transactions.length,
      },
    });
    return computeFullWorkbook(ws.rawData, this.state.marketRates);
  }

  public async exportWorkspaceRawData(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<WorkspaceRawData> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.exportWorkspaceRawData(accessToken, workspaceId, meta);
    }
    return this.getStoredWorkspaceOrThrow(workspaceId).rawData;
  }

  public async createHeadlessApiKey(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    label: string,
    meta?: RequestMeta,
  ): Promise<{ record: HeadlessApiKeyRecord; rawApiKey: string }> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.createHeadlessApiKey(accessToken, workspaceId, label, meta);
    }
    const rawApiKey = `cbos_live_${crypto.randomBytes(20).toString('hex')}`;
    const keyPrefix = rawApiKey.slice(0, 16);
    const stored: StoredHeadlessKey = {
      id: crypto.randomUUID(),
      workspaceId,
      label,
      keyPrefix,
      keyHash: sha256Hex(rawApiKey),
      lastUsedAt: null,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.headlessKeys.push(stored);
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'headless_key.created',
      resourceType: 'headless_api_key',
      resourceId: stored.id,
      meta,
    });
    const { keyHash: _unused, ...record } = stored;
    return { record, rawApiKey };
  }

  public async listHeadlessApiKeys(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<HeadlessApiKeyRecord[]> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listHeadlessApiKeys(accessToken, workspaceId, meta);
    }
    return this.state.headlessKeys
      .filter((k) => k.workspaceId === workspaceId)
      .map(({ keyHash: _h, ...rest }) => rest);
  }

  public async resolveHeadlessApiKey(rawKey: string): Promise<ComputedWorkbook> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.resolveHeadlessApiKey(rawKey);
    }
    const hash = sha256Hex(rawKey.trim());
    const found = this.state.headlessKeys.find((k) => k.keyHash === hash && k.isActive);
    if (!found) throw Errors.unauthorized('مفتاح Headless API غير صالح أو موقوف.');
    found.lastUsedAt = new Date().toISOString();
    this.persist();
    return this.getComputedWorkbook('', found.workspaceId);
  }

  public async grantSupportAccess(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    reason: string,
    durationHours: number,
    meta?: RequestMeta,
  ): Promise<SupportGrantRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.grantSupportAccess(
        accessToken,
        principal,
        workspaceId,
        reason,
        durationHours,
        meta,
      );
    }
    const grant: SupportGrantRecord = {
      id: crypto.randomUUID(),
      workspaceId,
      grantedByUserId: principal.userId,
      reason,
      expiresAt: new Date(Date.now() + durationHours * 3600_000).toISOString(),
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.state.supportGrants.unshift(grant);
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'support_access.granted',
      resourceType: 'support_grant',
      resourceId: grant.id,
      meta,
      metadata: { durationHours },
    });
    return grant;
  }

  public async revokeSupportAccess(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    grantId: string,
    meta?: RequestMeta,
  ): Promise<void> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.revokeSupportAccess(accessToken, workspaceId, grantId, meta);
    }
    const g = this.state.supportGrants.find(
      (x) => x.id === grantId && x.workspaceId === workspaceId,
    );
    if (!g) throw Errors.notFound();
    g.revokedAt = new Date().toISOString();
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'support_access.revoked',
      resourceType: 'support_grant',
      resourceId: grantId,
      meta,
    });
  }

  public async listSupportGrants(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<SupportGrantRecord[]> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listSupportGrants(accessToken, workspaceId, meta);
    }
    return this.state.supportGrants.filter((g) => g.workspaceId === workspaceId);
  }

  public async pairDevice(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    deviceName: string,
    meta?: RequestMeta,
  ): Promise<{ device: PairedDeviceRecord; deviceToken: string }> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.pairDevice(accessToken, principal, workspaceId, deviceName, meta);
    }
    const deviceToken = `cbdev_tok_${crypto.randomBytes(18).toString('hex')}`;
    const stored: StoredDevice = {
      id: crypto.randomUUID(),
      workspaceId,
      deviceName,
      deviceFingerprint: deviceToken.slice(0, 14),
      tokenHash: sha256Hex(deviceToken),
      lastSyncAt: new Date().toISOString(),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.devices.push(stored);
    this.recordAudit({
      workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'device.paired',
      resourceType: 'paired_device',
      resourceId: stored.id,
      meta,
    });
    const { tokenHash: _th, ...device } = stored;
    return { device, deviceToken };
  }

  public async listDevices(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<PairedDeviceRecord[]> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listDevices(accessToken, workspaceId, meta);
    }
    return this.state.devices
      .filter((d) => d.workspaceId === workspaceId)
      .map(({ tokenHash: _th, ...rest }) => rest);
  }

  public async listAuditLogs(
    accessToken: string,
    workspaceId: string | null,
    meta?: RequestMeta,
  ): Promise<AuditLogRecord[]> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listAuditLogs(accessToken, workspaceId, meta);
    }
    if (!workspaceId) return this.state.auditLogs.slice(0, 200);
    return this.state.auditLogs.filter((a) => a.workspaceId === workspaceId).slice(0, 200);
  }

  public async listActiveAnnouncements(
    accessToken: string,
    meta?: RequestMeta,
  ): Promise<AnnouncementRecord[]> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.listActiveAnnouncements(accessToken, meta);
    }
    return this.state.announcements.filter((a) => a.isActive);
  }

  public async listPublicPlans(): Promise<PlanSpec[]> {
    if (isSupabaseConfigured()) {
      return supabaseRepository.listPublicPlans();
    }
    return Object.values(PLAN_CATALOG);
  }

  // ==========================================================================
  // Super Admin Command Center Operations (`/api/admin/*`)
  // ==========================================================================

  public async getPlatformOverview(meta?: RequestMeta) {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.getPlatformOverview(meta);
    }
    return {
      storageDriver: isSupabaseConfigured() ? 'supabase_postgres_rls' : 'local_multi_tenant_store',
      totalUsers: this.state.users.length,
      totalWorkspaces: this.state.workspaces.length,
      activeSubscriptions: this.state.workspaces.filter(
        (w) => w.subscriptionStatus === 'ACTIVE',
      ).length,
      totalLicenses: this.state.licenses.length,
      activeLicenses: this.state.licenses.filter((l) => l.status === 'ACTIVE').length,
      usedLicenses: this.state.licenses.filter((l) => l.status === 'USED').length,
      workspaces: this.state.workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        slug: w.slug,
        planCode: w.planCode,
        subscriptionStatus: w.subscriptionStatus,
        entitiesCount: w.rawData.entities.length,
        assetsCount: w.rawData.sveAssets.length,
        transactionsCount: w.rawData.transactions.length,
        createdAt: w.createdAt,
      })),
      licenses: this.state.licenses,
      announcements: this.state.announcements,
      recentAudits: this.state.auditLogs.slice(0, 80),
    };
  }

  public async generateLicense(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    planCode: PlanCode,
    partnerCode?: string,
    notes?: string,
    meta?: RequestMeta,
  ): Promise<LicenseRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.generateLicense(accessToken, planCode, partnerCode, notes, meta);
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = () =>
      Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const licenseKey = `CBOS-${seg()}-${seg()}-${seg()}`;

    const lic: LicenseRecord = {
      id: crypto.randomUUID(),
      licenseKey,
      planCode,
      status: 'ACTIVE',
      workspaceId: null,
      partnerCode: partnerCode ?? 'DIRECT',
      notes: notes ?? '',
      createdAt: new Date().toISOString(),
      expiresAt:
        planCode === 'LIFETIME'
          ? null
          : new Date(Date.now() + 365 * 86400_000).toISOString(),
    };
    this.state.licenses.unshift(lic);
    this.recordAudit({
      workspaceId: null,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'admin.license_generated',
      resourceType: 'license',
      resourceId: lic.id,
      meta,
      metadata: { licenseKey, planCode },
    });
    return lic;
  }

  public async toggleLicenseStatus(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    licenseId: string,
    meta?: RequestMeta,
  ): Promise<LicenseRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.toggleLicenseStatus(accessToken, licenseId, meta);
    }
    const lic = this.state.licenses.find((l) => l.id === licenseId);
    if (!lic) throw Errors.notFound();
    lic.status = lic.status === 'SUSPENDED' ? (lic.workspaceId ? 'USED' : 'ACTIVE') : 'SUSPENDED';
    if (lic.workspaceId) {
      const ws = this.state.workspaces.find((w) => w.id === lic.workspaceId);
      if (ws) {
        ws.subscriptionStatus = lic.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
      }
    }
    this.recordAudit({
      workspaceId: lic.workspaceId,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'admin.license_toggled',
      resourceType: 'license',
      resourceId: lic.id,
      meta,
      metadata: { status: lic.status },
    });
    return lic;
  }

  public async createAnnouncement(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    input: { title: string; body: string; severity: AnnouncementRecord['severity'] },
    meta?: RequestMeta,
  ): Promise<AnnouncementRecord> {
    this.assertStorageReady();
    if (isSupabaseConfigured()) {
      return supabaseRepository.createAnnouncement(accessToken, principal, input, meta);
    }
    const ann: AnnouncementRecord = {
      id: crypto.randomUUID(),
      title: input.title,
      body: input.body,
      severity: input.severity,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.announcements.unshift(ann);
    this.recordAudit({
      workspaceId: null,
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'admin.announcement_created',
      resourceType: 'announcement',
      resourceId: ann.id,
      meta,
    });
    return ann;
  }
}

export const platformStore = new PlatformStore();
