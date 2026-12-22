import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildCleanWorkspaceData,
  todayIso,
  buildCommercialDemoData,
  computeFullWorkbook,
  getDefaultMarketRates,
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
import { Errors } from '../utils/errors.js';
import {
  supabaseAdmin,
  supabaseForRequest,
  type RequestMeta,
} from '../utils/supabase.js';

type Row = Record<string, unknown>;

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function asNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asStr(v: unknown, fallback = ''): string {
  if (v === null || v === undefined) return fallback;
  return String(v);
}

function isUuid(v: string | undefined | null): boolean {
  if (!v) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function throwIfError(err: { message: string } | null): void {
  if (err) {
    throw new Error(err.message);
  }
}

async function writeAuditRpc(
  db: SupabaseClient,
  workspaceId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await db.rpc('write_workspace_audit', {
    p_workspace_id: workspaceId,
    p_action: action,
    p_resource_type: resourceType,
    p_resource_id: resourceId,
    p_metadata: metadata,
  });
}

async function fetchWorkspaceRawWithClient(
  db: SupabaseClient,
  workspaceId: string,
): Promise<{ rawData: WorkspaceRawData; marketRates: MarketRates }> {
  const [
    wsRes,
    grpRes,
    entRes,
    catRes,
    sveRes,
    txRes,
    liabRes,
    holdRes,
    ordRes,
    budgRes,
    goalRes,
    fcstRes,
    msRes,
    snapRes,
    mktRes,
  ] = await Promise.all([
    db.from('workspaces').select('*').eq('id', workspaceId).single(),
    db.from('entity_groups').select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
    db.from('entities').select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
    db.from('categories').select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
    db.from('sve_assets').select('*').eq('workspace_id', workspaceId).order('code', { ascending: true }),
    db.from('transactions').select('*').eq('workspace_id', workspaceId).order('trans_date', { ascending: true }).order('created_at', { ascending: true }),
    db.from('liabilities').select('*').eq('workspace_id', workspaceId).order('due_date', { ascending: true }),
    db.from('investment_holdings').select('*').eq('workspace_id', workspaceId).order('code', { ascending: true }),
    db.from('investment_orders').select('*').eq('workspace_id', workspaceId).order('order_date', { ascending: true }),
    db.from('budget_ceilings').select('*').eq('workspace_id', workspaceId),
    db.from('goals').select('*').eq('workspace_id', workspaceId).order('priority', { ascending: true }),
    db.from('forecast_items').select('*').eq('workspace_id', workspaceId).order('expected_date', { ascending: true }),
    db.from('income_milestones').select('*').eq('workspace_id', workspaceId).order('target_year', { ascending: true }),
    db.from('wealth_snapshots').select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: false }),
    db.from('market_rates_cache').select('payload').eq('id', 'global').maybeSingle(),
  ]);

  throwIfError(wsRes.error);
  const ws = wsRes.data as Row;
  const baseCurrency = (asStr(ws.base_currency, 'EGP') as CurrencyCode);
  const defaultClean = buildCleanWorkspaceData(workspaceId, baseCurrency);
  const storedSettingsRaw = (ws.settings as Record<string, unknown> | null) ?? {};
  const extBag = (storedSettingsRaw._ext as {
    sveAssets?: Record<string, { moatScalability?: number; prodImpact?: number; mentalLoad?: number }>;
    goals?: Record<string, { entityId?: string | null }>;
  } | undefined) ?? {};
  const storedSettings = storedSettingsRaw as Partial<WorkspaceSettings>;
  const settings: WorkspaceSettings = {
    ...defaultClean.settings,
    ...storedSettings,
    baseCurrency,
    salaryForecast: {
      ...defaultClean.settings.salaryForecast,
      ...(storedSettings.salaryForecast ?? {}),
    },
  };
  if (!settings.sysTodayPinned) settings.sysToday = todayIso();

  const entityGroups: EntityGroup[] = ((grpRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    name: asStr(r.name),
    description: asStr(r.description),
  }));

  const entities: FinancialEntity[] = ((entRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    name: asStr(r.name),
    entityType: asStr(r.entity_type, 'Personal') as FinancialEntity['entityType'],
    groupId: r.group_id ? asStr(r.group_id) : null,
    currency: asStr(r.currency, baseCurrency) as CurrencyCode,
    color: asStr(r.color, '#4f46e5'),
  }));

  const categories: CategoryDef[] = ((catRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    name: asStr(r.name),
    kind: asStr(r.kind, 'Both') as CategoryDef['kind'],
    isCirculationPassThrough: Boolean(r.is_circulation_pass_through),
    isCharity: Boolean(r.is_charity),
    isSystemIncome: Boolean(r.is_system_income),
  }));

  const sveAssets: SVEAssetRecord[] = ((sveRes.data ?? []) as Row[]).map((r) => {
    const id = asStr(r.id);
    const ext = extBag.sveAssets?.[id];
    return {
      id,
      code: asStr(r.code),
      name: asStr(r.name),
      entityId: asStr(r.entity_id),
      valuationMethod: asStr(r.valuation_method, 'Liquid') as SVEAssetRecord['valuationMethod'],
      liquidType: asStr(r.liquid_type, 'Cash') as SVEAssetRecord['liquidType'],
      liquidityTierOverride: r.liquidity_tier_override
        ? (asStr(r.liquidity_tier_override) as SVEAssetRecord['liquidityTierOverride'])
        : null,
      subType: asStr(r.sub_type, 'Cash_Wallet') as SVEAssetRecord['subType'],
      historicalCost: asNum(r.historical_cost),
      replacementCost: asNum(r.replacement_cost),
      docScore: asNum(r.doc_score),
      transferScore: asNum(r.transfer_score),
      autoScore: asNum(r.auto_score),
      incomeScore: asNum(r.income_score),
      conditionScore: asNum(r.condition_score, 4),
      acquisitionDate: asStr(r.acquisition_date, settings.fiscalYearStart),
      lastAuditDate: r.last_audit_date ? asStr(r.last_audit_date) : null,
      assetState: asStr(r.asset_state, 'Active') as SVEAssetRecord['assetState'],
      ifrsLevel: asStr(r.ifrs_level, 'L1') as SVEAssetRecord['ifrsLevel'],
      certaintyPct: asNum(r.certainty_pct, 1),
      expectedCollectionDate: r.expected_collection_date ? asStr(r.expected_collection_date) : null,
      moatScalability:
        r.moat_scalability !== undefined && r.moat_scalability !== null
          ? asNum(r.moat_scalability, 1)
          : (ext?.moatScalability ?? 1),
      prodImpact:
        r.prod_impact !== undefined && r.prod_impact !== null
          ? asNum(r.prod_impact, 3)
          : (ext?.prodImpact ?? 3),
      mentalLoad:
        r.mental_load !== undefined && r.mental_load !== null
          ? asNum(r.mental_load, 1)
          : (ext?.mentalLoad ?? 1),
      note: asStr(r.note),
    };
  });

  const transactions: LedgerTransactionRecord[] = ((txRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    assetUsedId: asStr(r.asset_used_id),
    toAssetId: r.to_asset_id ? asStr(r.to_asset_id) : null,
    transDate: asStr(r.trans_date),
    type: asStr(r.type, 'Expense') as LedgerTransactionRecord['type'],
    amount: asNum(r.amount),
    category: asStr(r.category),
    liabilityId: r.liability_id ? asStr(r.liability_id) : null,
    goalId: r.goal_id ? asStr(r.goal_id) : null,
    beneficiaryEntityId: r.beneficiary_entity_id ? asStr(r.beneficiary_entity_id) : null,
    note: asStr(r.note),
    attachmentUrl: r.attachment_url ? asStr(r.attachment_url) : null,
    idempotencyKey: r.idempotency_key ? asStr(r.idempotency_key) : null,
    reversalOfTxId: r.reversal_of_tx_id ? asStr(r.reversal_of_tx_id) : null,
    reversedByTxId: r.reversed_by_tx_id ? asStr(r.reversed_by_tx_id) : null,
    source: asStr(r.source, 'web') as LedgerTransactionRecord['source'],
    createdAt: asStr(r.created_at),
  }));

  const liabilities: LiabilityRecord[] = ((liabRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    creditor: asStr(r.creditor),
    amount: asNum(r.amount),
    dueDate: asStr(r.due_date),
    entityId: asStr(r.entity_id),
    liabilType: asStr(r.liabil_type, 'Debt') as LiabilityRecord['liabilType'],
    note: asStr(r.note),
  }));

  const investmentHoldings: InvestmentHoldingRecord[] = ((holdRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    platform: asStr(r.platform),
    linkedAssetId: asStr(r.linked_asset_id),
    ticker: asStr(r.ticker),
    name: asStr(r.name),
    assetClass: asStr(r.asset_class, 'Equity_Fund') as InvestmentHoldingRecord['assetClass'],
    currency: asStr(r.currency, baseCurrency) as CurrencyCode,
    manualPrice: r.manual_price !== null && r.manual_price !== undefined ? asNum(r.manual_price) : null,
    lastPricedDate: r.last_priced_date ? asStr(r.last_priced_date) : null,
    priceSource: asStr(r.price_source, 'live_feed') as InvestmentHoldingRecord['priceSource'],
    shariahNote: asStr(r.shariah_note),
    status: asStr(r.status, 'Active') as InvestmentHoldingRecord['status'],
  }));

  const investmentOrders: InvestmentOrderRecord[] = ((ordRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    holdingId: asStr(r.holding_id),
    orderDate: asStr(r.order_date),
    orderType: asStr(r.order_type, 'Buy') as InvestmentOrderRecord['orderType'],
    quantity: asNum(r.quantity),
    unitPrice: asNum(r.unit_price),
    fee: asNum(r.fee),
    currency: asStr(r.currency, baseCurrency) as CurrencyCode,
    amountBaseEgp: asNum(r.amount_base_egp),
    costBasisSoldEgp: asNum(r.cost_basis_sold_egp),
    idempotencyKey: r.idempotency_key ? asStr(r.idempotency_key) : null,
    note: asStr(r.note),
  }));

  const budgetCeilings: BudgetCeilingRecord[] = ((budgRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    category: asStr(r.category),
    entityId: asStr(r.entity_id),
    monthlyCeiling: asNum(r.monthly_ceiling),
  }));

  const goals: FinancialGoalRecord[] = ((goalRes.data ?? []) as Row[]).map((r) => {
    const id = asStr(r.id);
    const ext = extBag.goals?.[id];
    return {
      id,
      code: asStr(r.code),
      name: asStr(r.name),
      estimatedCost: asNum(r.estimated_cost),
      targetDate: asStr(r.target_date),
      priority: asNum(r.priority, 2),
      dominoTier: asStr(r.domino_tier, 'D2') as FinancialGoalRecord['dominoTier'],
      fundingPool: asStr(r.funding_pool, 'Free_Cash') as FinancialGoalRecord['fundingPool'],
      linkedAssetId: r.linked_asset_id ? asStr(r.linked_asset_id) : null,
      entityId: r.entity_id ? asStr(r.entity_id) : (ext?.entityId ?? null),
      status: asStr(r.status, 'Active') as FinancialGoalRecord['status'],
      note: asStr(r.note),
    };
  });

  const forecastItems: ForecastItemRecord[] = ((fcstRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    code: asStr(r.code),
    sourceName: asStr(r.source_name),
    entityId: asStr(r.entity_id),
    sourceType: asStr(r.source_type, 'Receivable') as ForecastItemRecord['sourceType'],
    expectedDate: asStr(r.expected_date),
    baseAmount: asNum(r.base_amount),
    certaintyPct: asNum(r.certainty_pct, 0.85),
    linkedAssetId: r.linked_asset_id ? asStr(r.linked_asset_id) : null,
    linkedCategory: r.linked_category ? asStr(r.linked_category) : null,
    note: asStr(r.note),
  }));

  const incomeMilestones: IncomeMilestoneRecord[] = ((msRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    title: asStr(r.title),
    targetMonthlyIncome: asNum(r.target_monthly_income),
    targetYear: asNum(r.target_year, 2027),
    strategyNote: asStr(r.strategy_note),
  }));

  const snapshots: WealthSnapshotRecord[] = ((snapRes.data ?? []) as Row[]).map((r) => ({
    id: asStr(r.id),
    periodMonth: asStr(r.period_month),
    snapshotDate: asStr(r.snapshot_date),
    totalAssets: asNum(r.total_assets),
    totalLiabilities: asNum(r.total_liabilities),
    netWorth: asNum(r.net_worth),
    liquidCash: asNum(r.liquid_cash),
    auditHealthPct: asNum(r.audit_health_pct),
    note: asStr(r.note),
    entityBreakdown: Array.isArray(r.entity_breakdown)
      ? (r.entity_breakdown as WealthSnapshotRecord['entityBreakdown'])
      : [],
  }));

  const cachedPayload = (mktRes.data as { payload?: MarketRates } | null)?.payload;
  const marketRates: MarketRates = cachedPayload ?? getDefaultMarketRates(settings.sysToday);

  return {
    rawData: {
      workspaceId,
      settings,
      entityGroups,
      entities,
      categories,
      sveAssets,
      transactions,
      liabilities,
      investmentHoldings,
      investmentOrders,
      budgetCeilings,
      goals,
      forecastItems,
      incomeMilestones,
      snapshots,
    },
    marketRates,
  };
}

export const supabaseRepository = {
  async getComputedWorkbook(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { rawData, marketRates } = await fetchWorkspaceRawWithClient(db, workspaceId);
    return computeFullWorkbook(rawData, marketRates);
  },

  async exportWorkspaceRawData(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<WorkspaceRawData> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { rawData } = await fetchWorkspaceRawWithClient(db, workspaceId);
    return rawData;
  },

  async getMarketRates(): Promise<MarketRates> {
    const admin = supabaseAdmin();
    const { data } = await admin
      .from('market_rates_cache')
      .select('payload')
      .eq('id', 'global')
      .maybeSingle();
    const payload = (data as { payload?: MarketRates } | null)?.payload;
    return payload ?? getDefaultMarketRates();
  },

  async updateMarketTicker(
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
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const current = await this.getMarketRates();
    const now = new Date().toISOString();

    if (gold24kEgp && gold24kEgp > 0) {
      current.gold24kEgp = gold24kEgp;
      current.gold21kEgp = Math.round(gold24kEgp * 0.875);
      current.gold18kEgp = Math.round(gold24kEgp * 0.75);
      current.tickers['GOLD:24K_EGP'] = {
        price: gold24kEgp,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    if (usdEgp && usdEgp > 0) {
      current.usdEgp = usdEgp;
    }
    if (extra?.sarEgp && extra.sarEgp > 0) current.sarEgp = extra.sarEgp;
    if (extra?.aedEgp && extra.aedEgp > 0) current.aedEgp = extra.aedEgp;
    if (extra?.btcUsd && extra.btcUsd > 0) {
      current.btcUsd = extra.btcUsd;
      current.tickers['CURRENCY:BTCUSD'] = {
        price: extra.btcUsd,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    if (extra?.egx30 && extra.egx30 > 0) current.egx30 = extra.egx30;
    if (extra?.egx33Shariah && extra.egx33Shariah > 0) current.egx33Shariah = extra.egx33Shariah;
    if (extra?.egx100 && extra.egx100 > 0) current.egx100 = extra.egx100;
    if (ticker) {
      current.tickers[ticker] = {
        price,
        source: 'manual',
        updatedAt: now.slice(0, 10),
      };
    }
    current.updatedAt = now;

    const { error } = await db
      .from('market_rates_cache')
      .upsert({ id: 'global', payload: current, updated_at: now });
    throwIfError(error);
    return current;
  },

  async createAdditionalWorkspace(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    input: { name: string; slug: string; baseCurrency: CurrencyCode; seedDemo: boolean },
    meta?: RequestMeta,
  ): Promise<WorkspaceSummary> {
    const db = supabaseForRequest(accessToken, undefined, meta);
    const clean = buildCleanWorkspaceData('pending', input.baseCurrency);
    const { data: wsRow, error: wsErr } = await db
      .from('workspaces')
      .insert({
        slug: input.slug.trim().toLowerCase(),
        name: input.name,
        owner_user_id: principal.userId,
        base_currency: input.baseCurrency,
        plan_code: 'ENTREPRENEUR',
        subscription_status: 'TRIALING',
        onboarding_completed: input.seedDemo,
        settings: clean.settings,
      })
      .select('*')
      .single();
    throwIfError(wsErr);

    const wsId = asStr((wsRow as Row).id);
    const { error: memErr } = await db.from('workspace_members').insert({
      workspace_id: wsId,
      user_id: principal.userId,
      role: 'owner',
      permissions: [...ROLE_PERMISSIONS.owner],
    });
    throwIfError(memErr);

    if (input.seedDemo) {
      await this.loadDemoSandboxIntoWorkspace(accessToken, wsId, meta);
    } else {
      const wsDb = supabaseForRequest(accessToken, wsId, meta);
      await wsDb.from('entities').insert({
        workspace_id: wsId,
        code: 'PERSONAL',
        name: 'الذمة الشخصية',
        entity_type: 'Personal',
        currency: input.baseCurrency,
        color: '#2563eb',
      });
      await wsDb.from('categories').insert(
        clean.categories.map((c) => ({
          workspace_id: wsId,
          name: c.name,
          kind: c.kind,
          is_circulation_pass_through: c.isCirculationPassThrough,
          is_charity: c.isCharity,
          is_system_income: c.isSystemIncome,
        })),
      );
    }

    const plan = PLAN_CATALOG.ENTREPRENEUR;
    return {
      id: wsId,
      name: input.name,
      slug: input.slug.trim().toLowerCase(),
      baseCurrency: input.baseCurrency,
      planCode: 'ENTREPRENEUR',
      subscriptionStatus: 'TRIALING',
      role: 'owner',
      enabledModules: [...plan.modules],
      permissions: [...ROLE_PERMISSIONS.owner],
      allowedEntityIds: null,
      onboardingCompleted: input.seedDemo,
      createdAt: asStr((wsRow as Row).created_at),
    };
  },

  async activateLicenseOnWorkspace(
    accessToken: string,
    workspaceId: string,
    licenseKey: string,
    meta?: RequestMeta,
  ): Promise<{ planCode: PlanCode; subscriptionStatus: string }> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db.rpc('activate_workspace_license', {
      p_license_key: licenseKey,
      p_workspace_id: workspaceId,
    });
    throwIfError(error);
    const row = (data ?? {}) as Row;
    return {
      planCode: asStr(row.plan_code, 'ENTREPRENEUR') as PlanCode,
      subscriptionStatus: asStr(row.status, 'ACTIVE'),
    };
  },

  async listWorkspaceMembers(accessToken: string, workspaceId: string, meta?: RequestMeta) {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db
      .from('workspace_members')
      .select('id, user_id, role, allowed_entity_ids, is_active, created_at')
      .eq('workspace_id', workspaceId);
    throwIfError(error);

    const rows = (data ?? []) as Row[];
    const userIds = rows.map((r) => asStr(r.user_id));
    const admin = supabaseAdmin(meta);
    const { data: profiles } =
      userIds.length > 0
        ? await admin.from('user_profiles').select('user_id, email, full_name').in('user_id', userIds)
        : { data: [] };
    const profileMap = new Map(
      ((profiles ?? []) as Row[]).map((p) => [asStr(p.user_id), p]),
    );

    return rows.map((m) => {
      const prof = profileMap.get(asStr(m.user_id));
      return {
        membershipId: asStr(m.id),
        userId: asStr(m.user_id),
        email: asStr(prof?.email),
        fullName: asStr(prof?.full_name),
        role: asStr(m.role) as MemberRole,
        allowedEntityIds: (m.allowed_entity_ids as string[] | null) ?? null,
        isActive: Boolean(m.is_active),
        createdAt: asStr(m.created_at),
      };
    });
  },

  async inviteWorkspaceMember(
    accessToken: string,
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
    const emailNorm = input.email.trim().toLowerCase();
    const generatedTempPassword = input.tempPassword ?? 'Temp@Core2026';
    const admin = supabaseAdmin(meta);

    const { data: existingProf } = await admin
      .from('user_profiles')
      .select('user_id')
      .eq('email', emailNorm)
      .maybeSingle();

    let targetUserId = existingProf ? asStr((existingProf as Row).user_id) : '';
    let mustChange = false;

    if (!targetUserId) {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: emailNorm,
        password: generatedTempPassword,
        email_confirm: true,
      });
      throwIfError(createErr);
      if (!created.user) {
        throw Errors.validation('تعذر إنشاء حساب العضو الجديد في Supabase Auth.');
      }
      targetUserId = created.user.id;
      mustChange = true;
      await admin.from('user_profiles').upsert({
        user_id: targetUserId,
        email: emailNorm,
        full_name: input.fullName,
        must_change_password: true,
      });
    }

    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data: mem, error: memErr } = await db
      .from('workspace_members')
      .insert({
        workspace_id: workspaceId,
        user_id: targetUserId,
        role: input.role,
        permissions: [...ROLE_PERMISSIONS[input.role]],
        allowed_entity_ids: input.allowedEntityIds,
        is_active: true,
      })
      .select('id')
      .single();
    throwIfError(memErr);

    await writeAuditRpc(db, workspaceId, 'member.invited', 'workspace_member', asStr((mem as Row).id), {
      invitedEmail: emailNorm,
      role: input.role,
    });

    return {
      membershipId: asStr((mem as Row).id),
      email: emailNorm,
      role: input.role,
      mustChangePassword: mustChange,
      tempPasswordIssued: generatedTempPassword,
    };
  },

  async updateSettings(
    accessToken: string,
    workspaceId: string,
    patch: Partial<WorkspaceSettings>,
    meta?: RequestMeta,
  ): Promise<WorkspaceSettings> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { rawData } = await fetchWorkspaceRawWithClient(db, workspaceId);
    const nextSettings: WorkspaceSettings = {
      ...rawData.settings,
      ...patch,
      salaryForecast: {
        ...rawData.settings.salaryForecast,
        ...(patch.salaryForecast ?? {}),
      },
    };
    const { error } = await db
      .from('workspaces')
      .update({
        settings: nextSettings,
        base_currency: nextSettings.baseCurrency,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', workspaceId);
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'settings.updated', 'settings', workspaceId);
    return nextSettings;
  },

  async upsertEntityGroup(
    accessToken: string,
    workspaceId: string,
    group: Omit<EntityGroup, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<EntityGroup> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(group.id) ? group.id! : crypto.randomUUID();
    const { error } = await db.from('entity_groups').upsert({
      id,
      workspace_id: workspaceId,
      code: group.code.toUpperCase(),
      name: group.name,
      description: group.description ?? '',
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'entity_group.upserted', 'entity_group', id);
    return { id, code: group.code.toUpperCase(), name: group.name, description: group.description ?? '' };
  },

  async upsertEntity(
    accessToken: string,
    workspaceId: string,
    entity: Omit<FinancialEntity, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<FinancialEntity> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(entity.id) ? entity.id! : crypto.randomUUID();
    const { error } = await db.from('entities').upsert({
      id,
      workspace_id: workspaceId,
      code: entity.code.toUpperCase(),
      name: entity.name,
      entity_type: entity.entityType,
      group_id: isUuid(entity.groupId) ? entity.groupId : null,
      currency: entity.currency,
      color: entity.color || '#4f46e5',
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'entity.upserted', 'entity', id);
    return { ...entity, id, code: entity.code.toUpperCase(), groupId: entity.groupId ?? null };
  },

  async upsertCategory(
    accessToken: string,
    workspaceId: string,
    cat: Omit<CategoryDef, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<CategoryDef> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(cat.id) ? cat.id! : crypto.randomUUID();
    const { data, error } = await db
      .from('categories')
      .upsert(
        {
          id,
          workspace_id: workspaceId,
          name: cat.name,
          kind: cat.kind,
          is_circulation_pass_through: cat.isCirculationPassThrough,
          is_charity: cat.isCharity,
          is_system_income: cat.isSystemIncome,
        },
        { onConflict: 'workspace_id,name' },
      )
      .select('id')
      .single();
    throwIfError(error);
    const savedId = asStr((data as Row | null)?.id, id);
    await writeAuditRpc(db, workspaceId, 'category.upserted', 'category', savedId);
    return { ...cat, id: savedId };
  },

  async upsertSVEAsset(
    accessToken: string,
    workspace: WorkspaceSummary,
    input: Partial<SVEAssetRecord> & Pick<SVEAssetRecord, 'name' | 'entityId' | 'valuationMethod'>,
    meta?: RequestMeta,
  ): Promise<SVEAssetRecord> {
    if (workspace.allowedEntityIds && !workspace.allowedEntityIds.includes(input.entityId)) {
      throw Errors.entityAccessDenied();
    }
    const db = supabaseForRequest(accessToken, workspace.id, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();

    let code = input.code;
    if (!code) {
      const { count } = await db
        .from('sve_assets')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspace.id);
      code = `A${String((count ?? 0) + 1).padStart(2, '0')}`;
    }

    const today = todayIso();
    const rec: SVEAssetRecord = {
      id,
      code,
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
      acquisitionDate: input.acquisitionDate ?? today,
      lastAuditDate: input.lastAuditDate ?? today,
      assetState: input.assetState ?? 'Active',
      ifrsLevel: input.ifrsLevel ?? 'L1',
      certaintyPct:
        input.certaintyPct ??
        (input.liquidType !== 'Receivable' ? 1 : /جمعي|rosca/i.test(input.name) ? 0.95 : 0.85),
      expectedCollectionDate: input.expectedCollectionDate ?? null,
      moatScalability: input.moatScalability ?? 1,
      prodImpact: input.prodImpact ?? 3,
      mentalLoad: input.mentalLoad ?? 1,
      note: input.note ?? '',
    };

    const { error } = await db.from('sve_assets').upsert({
      id: rec.id,
      workspace_id: workspace.id,
      entity_id: rec.entityId,
      code: rec.code,
      name: rec.name,
      valuation_method: rec.valuationMethod,
      liquid_type: rec.liquidType === 'Audience' || rec.liquidType === 'Unclassified' ? 'Knowledge' : rec.liquidType,
      liquidity_tier_override: rec.liquidityTierOverride,
      sub_type: rec.subType,
      historical_cost: rec.historicalCost,
      replacement_cost: rec.replacementCost,
      doc_score: rec.docScore,
      transfer_score: rec.transferScore,
      auto_score: rec.autoScore,
      income_score: rec.incomeScore,
      condition_score: rec.conditionScore,
      acquisition_date: rec.acquisitionDate,
      last_audit_date: rec.lastAuditDate,
      asset_state: rec.assetState,
      ifrs_level: rec.ifrsLevel,
      certainty_pct: rec.certaintyPct,
      expected_collection_date: rec.expectedCollectionDate,
      note: rec.note,
      updated_at: new Date().toISOString(),
    });
    throwIfError(error);
    // Zero-downtime persistence of v5.1 extended SVE fields in workspaces.settings._ext
    const { data: wsRow } = await db.from('workspaces').select('settings').eq('id', workspace.id).maybeSingle();
    const curSettings = ((wsRow as Row | null)?.settings as Record<string, unknown> | null) ?? {};
    const curExt = (curSettings._ext as { sveAssets?: Record<string, unknown>; goals?: Record<string, unknown> } | undefined) ?? {};
    await db
      .from('workspaces')
      .update({
        settings: {
          ...curSettings,
          _ext: {
            ...curExt,
            sveAssets: {
              ...(curExt.sveAssets ?? {}),
              [rec.id]: {
                moatScalability: rec.moatScalability,
                prodImpact: rec.prodImpact,
                mentalLoad: rec.mentalLoad,
              },
            },
          },
        },
      })
      .eq('id', workspace.id);
    await writeAuditRpc(db, workspace.id, 'sve.asset_upserted', 'sve_asset', rec.id, { code: rec.code });
    return rec;
  },

  async postTransaction(
    accessToken: string,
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
      source?: LedgerTransactionRecord['source'];
    },
    meta?: RequestMeta,
  ): Promise<LedgerTransactionRecord> {
    const db = supabaseForRequest(accessToken, workspace.id, meta);
    const { data, error } = await db.rpc('post_ledger_transaction', {
      p_asset_used_id: input.assetUsedId,
      p_to_asset_id: input.toAssetId ?? null,
      p_trans_date: input.transDate,
      p_type: input.type,
      p_amount: input.amount,
      p_category: input.category ?? '',
      p_liability_id: input.liabilityId ?? null,
      p_goal_id: input.goalId ?? null,
      p_beneficiary_entity_id: input.beneficiaryEntityId ?? null,
      p_note: input.note ?? '',
      p_attachment_url: input.attachmentUrl ?? null,
      p_idempotency_key: input.idempotencyKey ?? null,
      p_source: input.source ?? 'web',
    });
    throwIfError(error);
    const r = data as Row;
    return {
      id: asStr(r.id),
      code: asStr(r.code),
      assetUsedId: asStr(r.asset_used_id),
      toAssetId: r.to_asset_id ? asStr(r.to_asset_id) : null,
      transDate: asStr(r.trans_date),
      type: asStr(r.type) as LedgerTransactionRecord['type'],
      amount: asNum(r.amount),
      category: asStr(r.category),
      liabilityId: r.liability_id ? asStr(r.liability_id) : null,
      goalId: r.goal_id ? asStr(r.goal_id) : null,
      beneficiaryEntityId: r.beneficiary_entity_id ? asStr(r.beneficiary_entity_id) : null,
      note: asStr(r.note),
      attachmentUrl: r.attachment_url ? asStr(r.attachment_url) : null,
      idempotencyKey: r.idempotency_key ? asStr(r.idempotency_key) : null,
      reversalOfTxId: r.reversal_of_tx_id ? asStr(r.reversal_of_tx_id) : null,
      reversedByTxId: r.reversed_by_tx_id ? asStr(r.reversed_by_tx_id) : null,
      source: asStr(r.source, 'web') as LedgerTransactionRecord['source'],
      createdAt: asStr(r.created_at),
    };
  },

  async reverseTransaction(
    accessToken: string,
    workspaceId: string,
    txId: string,
    reason: string,
    meta?: RequestMeta,
  ): Promise<LedgerTransactionRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db.rpc('reverse_ledger_transaction', {
      p_tx_id: txId,
      p_reason: reason,
    });
    throwIfError(error);
    const r = data as Row;
    return {
      id: asStr(r.id),
      code: asStr(r.code),
      assetUsedId: asStr(r.asset_used_id),
      toAssetId: r.to_asset_id ? asStr(r.to_asset_id) : null,
      transDate: asStr(r.trans_date),
      type: asStr(r.type) as LedgerTransactionRecord['type'],
      amount: asNum(r.amount),
      category: asStr(r.category),
      liabilityId: r.liability_id ? asStr(r.liability_id) : null,
      goalId: r.goal_id ? asStr(r.goal_id) : null,
      beneficiaryEntityId: r.beneficiary_entity_id ? asStr(r.beneficiary_entity_id) : null,
      note: asStr(r.note),
      attachmentUrl: null,
      idempotencyKey: r.idempotency_key ? asStr(r.idempotency_key) : null,
      reversalOfTxId: r.reversal_of_tx_id ? asStr(r.reversal_of_tx_id) : null,
      reversedByTxId: null,
      source: 'web',
      createdAt: asStr(r.created_at),
    };
  },

  async upsertLiability(
    accessToken: string,
    workspaceId: string,
    input: Omit<LiabilityRecord, 'id' | 'code' | 'note'> & { id?: string; code?: string; note?: string },
    meta?: RequestMeta,
  ): Promise<LiabilityRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    let code = input.code;
    if (!code) {
      const { count } = await db
        .from('liabilities')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId);
      code = `L${String((count ?? 0) + 1).padStart(2, '0')}`;
    }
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
    const { error } = await db.from('liabilities').upsert({
      id: rec.id,
      workspace_id: workspaceId,
      entity_id: rec.entityId,
      code: rec.code,
      creditor: rec.creditor,
      amount: rec.amount,
      due_date: rec.dueDate,
      liabil_type: rec.liabilType,
      note: rec.note,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'liability.upserted', 'liability', id);
    return rec;
  },

  async upsertInvestmentHolding(
    accessToken: string,
    workspaceId: string,
    input: Omit<InvestmentHoldingRecord, 'id' | 'code' | 'shariahNote' | 'manualPrice' | 'lastPricedDate'> & {
      id?: string;
      code?: string;
      manualPrice?: number | null;
      lastPricedDate?: string | null;
      shariahNote?: string;
    },
    meta?: RequestMeta,
  ): Promise<InvestmentHoldingRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    let code = input.code;
    if (!code) {
      const { count } = await db
        .from('investment_holdings')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId);
      code = `INV-${String((count ?? 0) + 1).padStart(2, '0')}`;
    }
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
      lastPricedDate: input.lastPricedDate ?? new Date().toISOString().slice(0, 10),
      priceSource: input.priceSource,
      shariahNote: input.shariahNote ?? '',
      status: input.status,
    };
    const { error } = await db.from('investment_holdings').upsert({
      id: rec.id,
      workspace_id: workspaceId,
      linked_asset_id: rec.linkedAssetId,
      code: rec.code,
      platform: rec.platform,
      ticker: rec.ticker,
      name: rec.name,
      asset_class: rec.assetClass,
      currency: rec.currency,
      manual_price: rec.manualPrice,
      last_priced_date: rec.lastPricedDate,
      price_source: rec.priceSource,
      shariah_note: rec.shariahNote,
      status: rec.status,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'investment.holding_upserted', 'investment_holding', id);
    return rec;
  },

  async postInvestmentOrder(
    accessToken: string,
    workspaceId: string,
    input: Omit<InvestmentOrderRecord, 'id' | 'idempotencyKey' | 'note'> & {
      idempotencyKey?: string;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<InvestmentOrderRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = crypto.randomUUID();
    const rec: InvestmentOrderRecord = {
      id,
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
    const { error } = await db.from('investment_orders').insert({
      id: rec.id,
      workspace_id: workspaceId,
      holding_id: rec.holdingId,
      order_date: rec.orderDate,
      order_type: rec.orderType,
      quantity: rec.quantity,
      unit_price: rec.unitPrice,
      fee: rec.fee,
      currency: rec.currency,
      amount_base_egp: rec.amountBaseEgp,
      cost_basis_sold_egp: rec.costBasisSoldEgp,
      idempotency_key: rec.idempotencyKey,
      note: rec.note,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'investment.order_posted', 'investment_order', id);
    return rec;
  },

  async upsertBudgetCeiling(
    accessToken: string,
    workspaceId: string,
    input: Omit<BudgetCeilingRecord, 'id'> & { id?: string },
    meta?: RequestMeta,
  ): Promise<BudgetCeilingRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    const { data, error } = await db
      .from('budget_ceilings')
      .upsert(
        {
          id,
          workspace_id: workspaceId,
          entity_id: input.entityId,
          category: input.category,
          monthly_ceiling: input.monthlyCeiling,
        },
        { onConflict: 'workspace_id,entity_id,category' },
      )
      .select('id')
      .single();
    throwIfError(error);
    const savedId = asStr((data as Row | null)?.id, id);
    await writeAuditRpc(db, workspaceId, 'budget.upserted', 'budget_ceiling', savedId);
    return { ...input, id: savedId };
  },

  async upsertGoal(
    accessToken: string,
    workspaceId: string,
    input: Omit<FinancialGoalRecord, 'id' | 'code' | 'note' | 'linkedAssetId'> & {
      id?: string;
      code?: string;
      linkedAssetId?: string | null;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<FinancialGoalRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    let code = input.code;
    if (!code) {
      const { count } = await db
        .from('goals')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId);
      code = `W${String((count ?? 0) + 1).padStart(2, '0')}`;
    }
    const rec: FinancialGoalRecord = {
      id,
      code,
      name: input.name,
      estimatedCost: input.estimatedCost,
      targetDate: input.targetDate,
      priority: input.priority,
      dominoTier: input.dominoTier,
      fundingPool: input.fundingPool,
      linkedAssetId: isUuid(input.linkedAssetId) ? input.linkedAssetId! : null,
      entityId: isUuid(input.entityId) ? input.entityId! : null,
      status: input.status,
      note: input.note ?? '',
    };
    const { error } = await db.from('goals').upsert({
      id: rec.id,
      workspace_id: workspaceId,
      code: rec.code,
      name: rec.name,
      estimated_cost: rec.estimatedCost,
      target_date: rec.targetDate,
      priority: rec.priority,
      domino_tier: rec.dominoTier,
      funding_pool: rec.fundingPool,
      linked_asset_id: rec.linkedAssetId,
      status: rec.status,
      note: rec.note,
    });
    throwIfError(error);
    // Zero-downtime persistence of v5.1 goal.entityId in workspaces.settings._ext
    const { data: wsRow } = await db.from('workspaces').select('settings').eq('id', workspaceId).maybeSingle();
    const curSettings = ((wsRow as Row | null)?.settings as Record<string, unknown> | null) ?? {};
    const curExt = (curSettings._ext as { sveAssets?: Record<string, unknown>; goals?: Record<string, unknown> } | undefined) ?? {};
    await db
      .from('workspaces')
      .update({
        settings: {
          ...curSettings,
          _ext: {
            ...curExt,
            goals: {
              ...(curExt.goals ?? {}),
              [rec.id]: { entityId: rec.entityId ?? null },
            },
          },
        },
      })
      .eq('id', workspaceId);
    await writeAuditRpc(db, workspaceId, 'goal.upserted', 'goal', id);
    return rec;
  },

  async upsertForecastItem(
    accessToken: string,
    workspaceId: string,
    input: Omit<ForecastItemRecord, 'id' | 'code' | 'note' | 'linkedAssetId' | 'linkedCategory'> & {
      id?: string;
      code?: string;
      linkedAssetId?: string | null;
      linkedCategory?: string | null;
      note?: string;
    },
    meta?: RequestMeta,
  ): Promise<ForecastItemRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    let code = input.code;
    if (!code) {
      const { count } = await db
        .from('forecast_items')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId);
      code = `F${String((count ?? 0) + 1).padStart(3, '0')}`;
    }
    const rec: ForecastItemRecord = {
      id,
      code,
      sourceName: input.sourceName,
      entityId: input.entityId,
      sourceType: input.sourceType,
      expectedDate: input.expectedDate,
      baseAmount: input.baseAmount,
      certaintyPct: input.certaintyPct,
      linkedAssetId: isUuid(input.linkedAssetId) ? input.linkedAssetId! : null,
      linkedCategory: input.linkedCategory ?? null,
      note: input.note ?? '',
    };
    const { error } = await db.from('forecast_items').upsert({
      id: rec.id,
      workspace_id: workspaceId,
      entity_id: rec.entityId,
      code: rec.code,
      source_name: rec.sourceName,
      source_type: rec.sourceType,
      expected_date: rec.expectedDate,
      base_amount: rec.baseAmount,
      certainty_pct: rec.certaintyPct,
      linked_asset_id: rec.linkedAssetId,
      linked_category: rec.linkedCategory,
      note: rec.note,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'forecast.upserted', 'forecast_item', id);
    return rec;
  },

  async upsertIncomeMilestone(
    accessToken: string,
    workspaceId: string,
    input: Omit<IncomeMilestoneRecord, 'id' | 'strategyNote'> & { id?: string; strategyNote?: string },
    meta?: RequestMeta,
  ): Promise<IncomeMilestoneRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = isUuid(input.id) ? input.id! : crypto.randomUUID();
    const rec: IncomeMilestoneRecord = {
      id,
      title: input.title,
      targetMonthlyIncome: input.targetMonthlyIncome,
      targetYear: input.targetYear,
      strategyNote: input.strategyNote ?? '',
    };
    const { error } = await db.from('income_milestones').upsert({
      id: rec.id,
      workspace_id: workspaceId,
      title: rec.title,
      target_monthly_income: rec.targetMonthlyIncome,
      target_year: rec.targetYear,
      strategy_note: rec.strategyNote,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'milestone.upserted', 'income_milestone', id);
    return rec;
  },

  async takeWealthSnapshot(
    accessToken: string,
    workspaceId: string,
    note: string,
    meta?: RequestMeta,
  ): Promise<WealthSnapshotRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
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
    const latest = wb.snapshots[0];
    if (
      latest &&
      latest.snapshotDate === snap.snapshotDate &&
      latest.totalAssets === snap.totalAssets &&
      latest.totalLiabilities === snap.totalLiabilities &&
      latest.netWorth === snap.netWorth &&
      latest.liquidCash === snap.liquidCash
    ) {
      const { error: updErr } = await db
        .from('wealth_snapshots')
        .update({ note: snap.note, audit_health_pct: snap.auditHealthPct })
        .eq('id', latest.id)
        .eq('workspace_id', workspaceId);
      throwIfError(updErr);
      return { ...latest, note: snap.note, auditHealthPct: snap.auditHealthPct };
    }

    const { error } = await db.from('wealth_snapshots').insert({
      id: snap.id,
      workspace_id: workspaceId,
      period_month: snap.periodMonth,
      snapshot_date: snap.snapshotDate,
      total_assets: snap.totalAssets,
      total_liabilities: snap.totalLiabilities,
      net_worth: snap.netWorth,
      liquid_cash: snap.liquidCash,
      audit_health_pct: snap.auditHealthPct,
      note: snap.note,
      entity_breakdown: snap.entityBreakdown,
    });
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'snapshot.created', 'wealth_snapshot', snap.id);
    return snap;
  },

  async factoryResetWorkspace(
    accessToken: string,
    workspaceId: string,
    takeBackupSnapshot: boolean,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    if (takeBackupSnapshot) {
      const { count } = await db
        .from('sve_assets')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId);
      if ((count ?? 0) > 0) {
        await this.takeWealthSnapshot(
          accessToken,
          workspaceId,
          'نسخة احتياطية تلقائية قبل تصفير المصنع (Factory Reset)',
          meta,
        );
      }
    }
    const { error } = await db.rpc('factory_reset_workspace');
    throwIfError(error);
    return this.getComputedWorkbook(accessToken, workspaceId, meta);
  },

  async replaceWorkspaceRawData(
    accessToken: string,
    workspaceId: string,
    importedRaw: WorkspaceRawData,
    sourceLabel: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { error: resetErr } = await db.rpc('factory_reset_workspace');
    throwIfError(resetErr);

    // Clear the default entity created by factory_reset so imported entities take over cleanly
    await db.from('entities').delete().eq('workspace_id', workspaceId);
    await db.from('categories').delete().eq('workspace_id', workspaceId);

    const mapId = (store: Map<string, string>, oldId: string | null | undefined): string | null => {
      if (!oldId) return null;
      let mapped = store.get(oldId);
      if (!mapped) {
        mapped = isUuid(oldId) ? oldId : crypto.randomUUID();
        store.set(oldId, mapped);
      }
      return mapped;
    };

    const grpMap = new Map<string, string>();
    const entMap = new Map<string, string>();
    const assetMap = new Map<string, string>();
    const liabMap = new Map<string, string>();
    const goalMap = new Map<string, string>();
    const holdMap = new Map<string, string>();

    await db
      .from('workspaces')
      .update({
        settings: importedRaw.settings,
        base_currency: importedRaw.settings.baseCurrency,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', workspaceId);

    if (importedRaw.entityGroups.length > 0) {
      const { error } = await db.from('entity_groups').insert(
        importedRaw.entityGroups.map((g) => ({
          id: mapId(grpMap, g.id),
          workspace_id: workspaceId,
          code: g.code,
          name: g.name,
          description: g.description ?? '',
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.entities.length > 0) {
      const { error } = await db.from('entities').insert(
        importedRaw.entities.map((e) => ({
          id: mapId(entMap, e.id),
          workspace_id: workspaceId,
          group_id: mapId(grpMap, e.groupId),
          code: e.code,
          name: e.name,
          entity_type: e.entityType,
          currency: e.currency,
          color: e.color,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.categories.length > 0) {
      const { error } = await db.from('categories').insert(
        importedRaw.categories.map((c) => ({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          name: c.name,
          kind: c.kind,
          is_circulation_pass_through: c.isCirculationPassThrough,
          is_charity: c.isCharity,
          is_system_income: c.isSystemIncome,
        })),
      );
      throwIfError(error);
    }

    const fallbackEntId = Array.from(entMap.values())[0] ?? null;

    if (importedRaw.sveAssets.length > 0 && fallbackEntId) {
      const { error } = await db.from('sve_assets').insert(
        importedRaw.sveAssets.map((a) => ({
          id: mapId(assetMap, a.id),
          workspace_id: workspaceId,
          entity_id: mapId(entMap, a.entityId) ?? fallbackEntId,
          code: a.code,
          name: a.name,
          valuation_method: a.valuationMethod,
          liquid_type: a.liquidType,
          liquidity_tier_override: a.liquidityTierOverride,
          sub_type: a.subType,
          historical_cost: a.historicalCost,
          replacement_cost: a.replacementCost,
          doc_score: a.docScore,
          transfer_score: a.transferScore,
          auto_score: a.autoScore,
          income_score: a.incomeScore,
          condition_score: a.conditionScore,
          acquisition_date: a.acquisitionDate,
          last_audit_date: a.lastAuditDate,
          asset_state: a.assetState,
          ifrs_level: a.ifrsLevel,
          certainty_pct: a.certaintyPct,
          expected_collection_date: a.expectedCollectionDate,
          note: a.note,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.liabilities.length > 0 && fallbackEntId) {
      const { error } = await db.from('liabilities').insert(
        importedRaw.liabilities.map((l) => ({
          id: mapId(liabMap, l.id),
          workspace_id: workspaceId,
          entity_id: mapId(entMap, l.entityId) ?? fallbackEntId,
          code: l.code,
          creditor: l.creditor,
          amount: l.amount,
          due_date: l.dueDate,
          liabil_type: l.liabilType,
          note: l.note,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.goals.length > 0) {
      const { error } = await db.from('goals').insert(
        importedRaw.goals.map((g) => ({
          id: mapId(goalMap, g.id),
          workspace_id: workspaceId,
          code: g.code,
          name: g.name,
          estimated_cost: g.estimatedCost,
          target_date: g.targetDate,
          priority: g.priority,
          domino_tier: g.dominoTier,
          funding_pool: g.fundingPool,
          linked_asset_id: mapId(assetMap, g.linkedAssetId),
          status: g.status,
          note: g.note,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.transactions.length > 0) {
      const validTxs = importedRaw.transactions
        .map((t) => {
          const src = mapId(assetMap, t.assetUsedId);
          if (!src) return null;
          return {
            id: crypto.randomUUID(),
            workspace_id: workspaceId,
            code: t.code,
            asset_used_id: src,
            to_asset_id: mapId(assetMap, t.toAssetId),
            trans_date: t.transDate,
            type: t.type,
            amount: t.amount,
            category: t.category,
            liability_id: mapId(liabMap, t.liabilityId),
            goal_id: mapId(goalMap, t.goalId),
            beneficiary_entity_id: mapId(entMap, t.beneficiaryEntityId),
            note: t.note,
            attachment_url: t.attachmentUrl,
            idempotency_key: t.idempotencyKey,
            source: t.source,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (validTxs.length > 0) {
        const { error } = await db.from('transactions').insert(validTxs);
        throwIfError(error);
      }
    }

    if (importedRaw.investmentHoldings.length > 0) {
      const validHolds = importedRaw.investmentHoldings
        .map((h) => {
          const linked = mapId(assetMap, h.linkedAssetId);
          if (!linked) return null;
          return {
            id: mapId(holdMap, h.id),
            workspace_id: workspaceId,
            linked_asset_id: linked,
            code: h.code,
            platform: h.platform,
            ticker: h.ticker,
            name: h.name,
            asset_class: h.assetClass,
            currency: h.currency,
            manual_price: h.manualPrice,
            last_priced_date: h.lastPricedDate,
            price_source: h.priceSource,
            shariah_note: h.shariahNote,
            status: h.status,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (validHolds.length > 0) {
        const { error } = await db.from('investment_holdings').insert(validHolds);
        throwIfError(error);
      }
    }

    if (importedRaw.investmentOrders.length > 0) {
      const validOrders = importedRaw.investmentOrders
        .map((o) => {
          const hid = mapId(holdMap, o.holdingId);
          if (!hid) return null;
          return {
            id: crypto.randomUUID(),
            workspace_id: workspaceId,
            holding_id: hid,
            order_date: o.orderDate,
            order_type: o.orderType,
            quantity: o.quantity,
            unit_price: o.unitPrice,
            fee: o.fee,
            currency: o.currency,
            amount_base_egp: o.amountBaseEgp,
            cost_basis_sold_egp: o.costBasisSoldEgp,
            idempotency_key: o.idempotencyKey,
            note: o.note,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (validOrders.length > 0) {
        const { error } = await db.from('investment_orders').insert(validOrders);
        throwIfError(error);
      }
    }

    if (importedRaw.budgetCeilings.length > 0 && fallbackEntId) {
      const { error } = await db.from('budget_ceilings').insert(
        importedRaw.budgetCeilings.map((b) => ({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          entity_id: mapId(entMap, b.entityId) ?? fallbackEntId,
          category: b.category,
          monthly_ceiling: b.monthlyCeiling,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.forecastItems.length > 0 && fallbackEntId) {
      const { error } = await db.from('forecast_items').insert(
        importedRaw.forecastItems.map((f) => ({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          entity_id: mapId(entMap, f.entityId) ?? fallbackEntId,
          code: f.code,
          source_name: f.sourceName,
          source_type: f.sourceType,
          expected_date: f.expectedDate,
          base_amount: f.baseAmount,
          certainty_pct: f.certaintyPct,
          linked_asset_id: mapId(assetMap, f.linkedAssetId),
          linked_category: f.linkedCategory,
          note: f.note,
        })),
      );
      throwIfError(error);
    }

    if (importedRaw.incomeMilestones.length > 0) {
      const { error } = await db.from('income_milestones').insert(
        importedRaw.incomeMilestones.map((m) => ({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          title: m.title,
          target_monthly_income: m.targetMonthlyIncome,
          target_year: m.targetYear,
          strategy_note: m.strategyNote,
        })),
      );
      throwIfError(error);
    }

    await writeAuditRpc(db, workspaceId, 'migration.imported', 'workspace', workspaceId, {
      source: sourceLabel,
    });
    return this.getComputedWorkbook(accessToken, workspaceId, meta);
  },

  async loadDemoSandboxIntoWorkspace(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<ComputedWorkbook> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data: ws } = await db
      .from('workspaces')
      .select('base_currency')
      .eq('id', workspaceId)
      .single();
    const cur = (asStr((ws as Row | null)?.base_currency, 'EGP') as CurrencyCode);
    const demo = buildCommercialDemoData(workspaceId, cur);
    return this.replaceWorkspaceRawData(accessToken, workspaceId, demo, 'commercial_demo', meta);
  },

  async createHeadlessApiKey(
    accessToken: string,
    workspaceId: string,
    label: string,
    meta?: RequestMeta,
  ): Promise<{ record: HeadlessApiKeyRecord; rawApiKey: string }> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const rawApiKey = `cbos_live_${crypto.randomBytes(20).toString('hex')}`;
    const keyPrefix = rawApiKey.slice(0, 16);
    const id = crypto.randomUUID();
    const { data, error } = await db
      .from('headless_api_keys')
      .insert({
        id,
        workspace_id: workspaceId,
        label,
        key_prefix: keyPrefix,
        key_hash: sha256Hex(rawApiKey),
        is_active: true,
      })
      .select('id, workspace_id, label, key_prefix, last_used_at, is_active, created_at')
      .single();
    throwIfError(error);
    const r = data as Row;
    await writeAuditRpc(db, workspaceId, 'headless_key.created', 'headless_api_key', id);
    return {
      rawApiKey,
      record: {
        id: asStr(r.id),
        workspaceId: asStr(r.workspace_id),
        label: asStr(r.label),
        keyPrefix: asStr(r.key_prefix),
        lastUsedAt: r.last_used_at ? asStr(r.last_used_at) : null,
        isActive: Boolean(r.is_active),
        createdAt: asStr(r.created_at),
      },
    };
  },

  async listHeadlessApiKeys(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<HeadlessApiKeyRecord[]> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db
      .from('headless_api_keys')
      .select('id, workspace_id, label, key_prefix, last_used_at, is_active, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
    throwIfError(error);
    return ((data ?? []) as Row[]).map((r) => ({
      id: asStr(r.id),
      workspaceId: asStr(r.workspace_id),
      label: asStr(r.label),
      keyPrefix: asStr(r.key_prefix),
      lastUsedAt: r.last_used_at ? asStr(r.last_used_at) : null,
      isActive: Boolean(r.is_active),
      createdAt: asStr(r.created_at),
    }));
  },

  async resolveHeadlessApiKey(rawKey: string): Promise<ComputedWorkbook> {
    // Strictly gated admin lookup for external read-only API key authentication
    const admin = supabaseAdmin();
    const { data: keyRow } = await admin
      .from('headless_api_keys')
      .select('id, workspace_id, is_active')
      .eq('key_hash', sha256Hex(rawKey.trim()))
      .eq('is_active', true)
      .maybeSingle();
    if (!keyRow) throw Errors.unauthorized('مفتاح Headless API غير صالح أو موقوف.');

    const wsId = asStr((keyRow as Row).workspace_id);
    await admin
      .from('headless_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', asStr((keyRow as Row).id));

    const { rawData, marketRates } = await fetchWorkspaceRawWithClient(admin, wsId);
    return computeFullWorkbook(rawData, marketRates);
  },

  async grantSupportAccess(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    reason: string,
    durationHours: number,
    meta?: RequestMeta,
  ): Promise<SupportGrantRecord> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + durationHours * 3600_000).toISOString();
    const { data, error } = await db
      .from('support_grants')
      .insert({
        id,
        workspace_id: workspaceId,
        granted_by_user_id: principal.userId,
        reason,
        expires_at: expiresAt,
      })
      .select('*')
      .single();
    throwIfError(error);
    const r = data as Row;
    await writeAuditRpc(db, workspaceId, 'support_access.granted', 'support_grant', id, { durationHours });
    return {
      id: asStr(r.id),
      workspaceId: asStr(r.workspace_id),
      grantedByUserId: asStr(r.granted_by_user_id),
      reason: asStr(r.reason),
      expiresAt: asStr(r.expires_at),
      revokedAt: null,
      createdAt: asStr(r.created_at),
    };
  },

  async revokeSupportAccess(
    accessToken: string,
    workspaceId: string,
    grantId: string,
    meta?: RequestMeta,
  ): Promise<void> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { error } = await db
      .from('support_grants')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', grantId)
      .eq('workspace_id', workspaceId);
    throwIfError(error);
    await writeAuditRpc(db, workspaceId, 'support_access.revoked', 'support_grant', grantId);
  },

  async listSupportGrants(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<SupportGrantRecord[]> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db
      .from('support_grants')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
    throwIfError(error);
    return ((data ?? []) as Row[]).map((r) => ({
      id: asStr(r.id),
      workspaceId: asStr(r.workspace_id),
      grantedByUserId: asStr(r.granted_by_user_id),
      reason: asStr(r.reason),
      expiresAt: asStr(r.expires_at),
      revokedAt: r.revoked_at ? asStr(r.revoked_at) : null,
      createdAt: asStr(r.created_at),
    }));
  },

  async pairDevice(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    workspaceId: string,
    deviceName: string,
    meta?: RequestMeta,
  ): Promise<{ device: PairedDeviceRecord; deviceToken: string }> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const deviceToken = `cbdev_tok_${crypto.randomBytes(18).toString('hex')}`;
    const id = crypto.randomUUID();
    const { data, error } = await db
      .from('paired_devices')
      .insert({
        id,
        workspace_id: workspaceId,
        user_id: principal.userId,
        device_name: deviceName,
        device_fingerprint: deviceToken.slice(0, 14),
        token_hash: sha256Hex(deviceToken),
        last_sync_at: new Date().toISOString(),
        is_active: true,
      })
      .select('id, workspace_id, device_name, device_fingerprint, last_sync_at, is_active, created_at')
      .single();
    throwIfError(error);
    const r = data as Row;
    await writeAuditRpc(db, workspaceId, 'device.paired', 'paired_device', id);
    return {
      deviceToken,
      device: {
        id: asStr(r.id),
        workspaceId: asStr(r.workspace_id),
        deviceName: asStr(r.device_name),
        deviceFingerprint: asStr(r.device_fingerprint),
        lastSyncAt: r.last_sync_at ? asStr(r.last_sync_at) : null,
        isActive: Boolean(r.is_active),
        createdAt: asStr(r.created_at),
      },
    };
  },

  async listDevices(
    accessToken: string,
    workspaceId: string,
    meta?: RequestMeta,
  ): Promise<PairedDeviceRecord[]> {
    const db = supabaseForRequest(accessToken, workspaceId, meta);
    const { data, error } = await db
      .from('paired_devices')
      .select('id, workspace_id, device_name, device_fingerprint, last_sync_at, is_active, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
    throwIfError(error);
    return ((data ?? []) as Row[]).map((r) => ({
      id: asStr(r.id),
      workspaceId: asStr(r.workspace_id),
      deviceName: asStr(r.device_name),
      deviceFingerprint: asStr(r.device_fingerprint),
      lastSyncAt: r.last_sync_at ? asStr(r.last_sync_at) : null,
      isActive: Boolean(r.is_active),
      createdAt: asStr(r.created_at),
    }));
  },

  async listAuditLogs(
    accessToken: string,
    workspaceId: string | null,
    meta?: RequestMeta,
  ): Promise<AuditLogRecord[]> {
    const db = supabaseForRequest(accessToken, workspaceId ?? undefined, meta);
    let query = db
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (workspaceId) {
      query = query.eq('workspace_id', workspaceId);
    }
    const { data, error } = await query;
    throwIfError(error);
    return ((data ?? []) as Row[]).map((r) => ({
      id: asStr(r.id),
      workspaceId: r.workspace_id ? asStr(r.workspace_id) : null,
      actorUserId: r.actor_user_id ? asStr(r.actor_user_id) : null,
      actorEmail: asStr(r.actor_email),
      action: asStr(r.action),
      resourceType: asStr(r.resource_type),
      resourceId: r.resource_id ? asStr(r.resource_id) : null,
      ipAddress: r.ip_address ? asStr(r.ip_address) : null,
      userAgent: r.user_agent ? asStr(r.user_agent) : null,
      requestId: r.request_id ? asStr(r.request_id) : null,
      metadata: (r.metadata as Record<string, unknown> | null) ?? {},
      createdAt: asStr(r.created_at),
    }));
  },

  async listActiveAnnouncements(
    accessToken: string,
    meta?: RequestMeta,
  ): Promise<AnnouncementRecord[]> {
    const db = supabaseForRequest(accessToken, undefined, meta);
    const { data, error } = await db
      .from('announcements')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    throwIfError(error);
    return ((data ?? []) as Row[]).map((r) => ({
      id: asStr(r.id),
      title: asStr(r.title),
      body: asStr(r.body),
      severity: asStr(r.severity, 'info') as AnnouncementRecord['severity'],
      isActive: Boolean(r.is_active),
      createdAt: asStr(r.created_at),
    }));
  },

  async listPublicPlans(): Promise<PlanSpec[]> {
    const admin = supabaseAdmin();
    const { data } = await admin.from('plans').select('*').eq('is_public', true);
    if (!data || data.length === 0) return Object.values(PLAN_CATALOG);
    return (data as Row[]).map((r) => ({
      code: asStr(r.code) as PlanCode,
      nameAr: asStr(r.name_ar),
      nameEn: asStr(r.name_en),
      priceMonthlyEgp: asNum(r.price_monthly_egp),
      priceAnnualEgp: asNum(r.price_annual_egp),
      maxEntities: asNum(r.max_entities),
      maxAssets: asNum(r.max_assets),
      maxMembers: asNum(r.max_members),
      maxMonthlyTx: asNum(r.max_monthly_tx),
      modules: (r.enabled_modules as PlanSpec['modules']) ?? [],
    }));
  },

  async getPlatformOverview(meta?: RequestMeta) {
    const admin = supabaseAdmin(meta);
    const [usersRes, wsRes, licRes, annRes, audRes] = await Promise.all([
      admin.from('user_profiles').select('user_id', { count: 'exact', head: true }),
      admin.from('workspaces').select('id, name, slug, plan_code, subscription_status, created_at').order('created_at', { ascending: false }),
      admin.from('licenses').select('*').order('created_at', { ascending: false }),
      admin.from('announcements').select('*').order('created_at', { ascending: false }),
      admin.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
    ]);
    const wsRows = (wsRes.data ?? []) as Row[];
    const licRows = (licRes.data ?? []) as Row[];
    const wsNameMap = new Map(wsRows.map((w) => [asStr(w.id), asStr(w.name)]));

    return {
      storageDriver: 'supabase_postgres_rls',
      totalUsers: usersRes.count ?? 0,
      totalWorkspaces: wsRows.length,
      activeSubscriptions: wsRows.filter((w) => w.subscription_status === 'ACTIVE').length,
      totalLicenses: licRows.length,
      activeLicenses: licRows.filter((l) => l.status === 'ACTIVE').length,
      usedLicenses: licRows.filter((l) => l.status === 'USED').length,
      workspaces: wsRows.map((w) => ({
        id: asStr(w.id),
        name: asStr(w.name),
        slug: asStr(w.slug),
        planCode: asStr(w.plan_code) as PlanCode,
        subscriptionStatus: asStr(w.subscription_status),
        entitiesCount: 0,
        assetsCount: 0,
        transactionsCount: 0,
        createdAt: asStr(w.created_at),
      })),
      licenses: licRows.map((l) => ({
        id: asStr(l.id),
        licenseKey: asStr(l.license_key),
        planCode: asStr(l.plan_code) as PlanCode,
        status: asStr(l.status) as LicenseRecord['status'],
        workspaceId: l.workspace_id ? asStr(l.workspace_id) : null,
        workspaceName: l.workspace_id ? (wsNameMap.get(asStr(l.workspace_id)) ?? null) : null,
        partnerCode: l.partner_code ? asStr(l.partner_code) : null,
        notes: l.notes ? asStr(l.notes) : null,
        createdAt: asStr(l.created_at),
        activatedAt: l.activated_at ? asStr(l.activated_at) : null,
        expiresAt: l.expires_at ? asStr(l.expires_at) : null,
      })),
      announcements: ((annRes.data ?? []) as Row[]).map((r) => ({
        id: asStr(r.id),
        title: asStr(r.title),
        body: asStr(r.body),
        severity: asStr(r.severity, 'info') as AnnouncementRecord['severity'],
        isActive: Boolean(r.is_active),
        createdAt: asStr(r.created_at),
      })),
      recentAudits: ((audRes.data ?? []) as Row[]).map((r) => ({
        id: asStr(r.id),
        workspaceId: r.workspace_id ? asStr(r.workspace_id) : null,
        actorUserId: r.actor_user_id ? asStr(r.actor_user_id) : null,
        actorEmail: asStr(r.actor_email),
        action: asStr(r.action),
        resourceType: asStr(r.resource_type),
        resourceId: r.resource_id ? asStr(r.resource_id) : null,
        ipAddress: r.ip_address ? asStr(r.ip_address) : null,
        userAgent: r.user_agent ? asStr(r.user_agent) : null,
        requestId: r.request_id ? asStr(r.request_id) : null,
        metadata: (r.metadata as Record<string, unknown> | null) ?? {},
        createdAt: asStr(r.created_at),
      })),
    };
  },

  async generateLicense(
    accessToken: string,
    planCode: PlanCode,
    partnerCode?: string,
    notes?: string,
    meta?: RequestMeta,
  ): Promise<LicenseRecord> {
    const db = supabaseForRequest(accessToken, undefined, meta);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = () =>
      Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const licenseKey = `CBOS-${seg()}-${seg()}-${seg()}`;
    const id = crypto.randomUUID();
    const expiresAt =
      planCode === 'LIFETIME' ? null : new Date(Date.now() + 365 * 86400_000).toISOString();

    const { data, error } = await db
      .from('licenses')
      .insert({
        id,
        license_key: licenseKey,
        plan_code: planCode,
        status: 'ACTIVE',
        partner_code: partnerCode ?? 'DIRECT',
        notes: notes ?? '',
        expires_at: expiresAt,
      })
      .select('*')
      .single();
    throwIfError(error);
    const r = data as Row;
    await writeAuditRpc(db, null, 'admin.license_generated', 'license', id, { licenseKey, planCode });
    return {
      id: asStr(r.id),
      licenseKey: asStr(r.license_key),
      planCode: asStr(r.plan_code) as PlanCode,
      status: asStr(r.status) as LicenseRecord['status'],
      workspaceId: null,
      partnerCode: asStr(r.partner_code),
      notes: asStr(r.notes),
      createdAt: asStr(r.created_at),
      expiresAt: r.expires_at ? asStr(r.expires_at) : null,
    };
  },

  async toggleLicenseStatus(
    accessToken: string,
    licenseId: string,
    meta?: RequestMeta,
  ): Promise<LicenseRecord> {
    const db = supabaseForRequest(accessToken, undefined, meta);
    const { data: curr, error: getErr } = await db
      .from('licenses')
      .select('*')
      .eq('id', licenseId)
      .single();
    throwIfError(getErr);
    const row = curr as Row;
    const nextStatus =
      row.status === 'SUSPENDED' ? (row.workspace_id ? 'USED' : 'ACTIVE') : 'SUSPENDED';

    const { error } = await db
      .from('licenses')
      .update({ status: nextStatus })
      .eq('id', licenseId);
    throwIfError(error);

    if (row.workspace_id) {
      await db
        .from('workspaces')
        .update({ subscription_status: nextStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE' })
        .eq('id', asStr(row.workspace_id));
    }

    await writeAuditRpc(db, row.workspace_id ? asStr(row.workspace_id) : null, 'admin.license_toggled', 'license', licenseId, {
      status: nextStatus,
    });

    return {
      id: asStr(row.id),
      licenseKey: asStr(row.license_key),
      planCode: asStr(row.plan_code) as PlanCode,
      status: nextStatus as LicenseRecord['status'],
      workspaceId: row.workspace_id ? asStr(row.workspace_id) : null,
      createdAt: asStr(row.created_at),
    };
  },

  async createAnnouncement(
    accessToken: string,
    principal: AuthenticatedPrincipal,
    input: { title: string; body: string; severity: AnnouncementRecord['severity'] },
    meta?: RequestMeta,
  ): Promise<AnnouncementRecord> {
    const db = supabaseForRequest(accessToken, undefined, meta);
    const id = crypto.randomUUID();
    const { data, error } = await db
      .from('announcements')
      .insert({
        id,
        title: input.title,
        body: input.body,
        severity: input.severity,
        is_active: true,
        created_by: principal.userId,
      })
      .select('*')
      .single();
    throwIfError(error);
    const r = data as Row;
    await writeAuditRpc(db, null, 'admin.announcement_created', 'announcement', id);
    return {
      id: asStr(r.id),
      title: asStr(r.title),
      body: asStr(r.body),
      severity: asStr(r.severity, 'info') as AnnouncementRecord['severity'],
      isActive: Boolean(r.is_active),
      createdAt: asStr(r.created_at),
    };
  },
};
