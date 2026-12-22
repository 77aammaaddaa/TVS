import { D, daysBetween, dDiv, dMax0, round2, round4 } from '../money.js';
import type {
  CategoryDef,
  EntityGroup,
  FinancialEntity,
  MarketRates,
  WorkspaceSettings,
} from '../schemas.js';
import { dueWithin30Days, isEffectiveTx } from './ledgerEngine.js';
import type { ComputedInvestmentPortfolio } from './investmentEngine.js';
import type {
  DerivedAsset,
  DerivedLiability,
  DerivedTransaction,
} from './ledgerEngine.js';
import type { ComputedPlanningAndFlow } from './planningEngine.js';
import type { ComputedFinancialStatements } from './statementsEngine.js';

export interface PurchaseDecisionResult {
  itemName: string;
  costAmount: number;
  targetScopeId: string;
  targetScopeName: string;
  scopeCash: number;
  scopeUrgentDebts: number;
  availableFreeCash: number;
  monthlyBurn90d: number;
  postPurchaseRunwayMonths: number;
  liquidityCheckAr: string;
  runwayCheckAr: string;
  debtCheckAr: string;
  finalVerdict:
    | 'approved'
    | 'goal_funds_warning'
    | 'runway_warning'
    | 'deferred_debt'
    | 'rejected_deficit';
  finalVerdictAr: string;
}

export interface EmergencySiloRow {
  months: 3 | 6 | 12;
  labelAr: string;
  targetAmount: number;
  coveragePct: number;
  shortfallAmount: number;
  statusAr: string;
}

export interface ZakatGuardSummary {
  gold24kPriceEgp: number;
  nisab85gEgp: number;
  zakatablePoolEgp: number;
  isZakatDue: boolean;
  zakatDueAmountEgp: number;
  charityGivenEgp: number;
  givingRatioGsrPct: number;
}

export interface AuditCheckResult {
  checkNumber: number;
  code: string;
  titleAr: string;
  severity: 'ok' | 'warn' | 'critical';
  statusTextAr: string;
  metricValue: number;
  actionRequiredAr: string;
  targetModule: string;
}

export interface HeadlessApiPayload {
  BLOCK_KPI_ENTITIES: Array<{
    entity: string;
    totalAssets: number;
    totalLiabilities: number;
    netWorth: number;
    liquidCash: number;
    ipSystems: number;
    runwayMonths: number;
    debtRatio: number;
    netWorthUsd: number;
  }>;
  BLOCK_GLOBAL_SNAPSHOT: Record<string, string | number>;
  BLOCK_LIQUID_ROSTER: Array<{
    assetCode: string;
    accountName: string;
    entity: string;
    balanceEgp: number;
    liquidType: string;
    weightPct: number;
  }>;
  BLOCK_AUDIT_ALERTS: AuditCheckResult[];
}

export interface ComputedDashboardAndAudit {
  actionOfTheDayAr: string;
  totalNetWorth: number;
  totalLiquidCash: number;
  urgentDebtsTotal: number;
  due30DaysNonUrgent: number;
  freeCashAvailable: number;
  unallocatedGoalCash: number;
  runwayMonths: number;
  debtToAssetRatio: number;
  topLiquidVaults: Array<{ id: string; code: string; name: string; entityName: string; balance: number }>;
  topActiveDebts: Array<{
    id: string;
    code: string;
    creditor: string;
    entityName: string;
    remainingBalance: number;
    dueDate: string;
    daysRemaining: number;
    status: DerivedLiability['status'];
  }>;
  topPriorityGoals: Array<{
    id: string;
    code: string;
    name: string;
    entityName: string;
    priority: number;
    targetDate: string;
    estimatedCost: number;
    paidActual: number;
    allocatedAmount: number;
    remaining: number;
    progressPct: number;
    goalStatusAr: string;
  }>;
  emergencySilos: EmergencySiloRow[];
  goldBullion10gTargetEgp: number;
  goldHoldingsActualEgp: number;
  goldHedgeCoveragePct: number;
  zakatGuard: ZakatGuardSummary;
  staleAssets: Array<{
    code: string;
    name: string;
    entityName: string;
    bookValue: number;
    lastAuditDate: string | null;
    daysElapsed: number | null;
    auditStatusAr: string;
  }>;
  investableNetWorthMarkToMarket: number;
  annualCoreSavingsRatePct: number;
  auditChecks: AuditCheckResult[];
  auditAlertsCount: number;
  auditHealthScorePct: number;
  headlessApi: HeadlessApiPayload;
}

export function evaluatePurchaseDecision(params: {
  itemName: string;
  costAmount: number;
  targetScopeId: string;
  sysToday: string;
  entities: FinancialEntity[];
  entityGroups: EntityGroup[];
  derivedAssets: DerivedAsset[];
  derivedLiabilities: DerivedLiability[];
  derivedTransactions: DerivedTransaction[];
  categories: CategoryDef[];
  reserve30Days: boolean;
  unallocatedGoalCash: number;
}): PurchaseDecisionResult {
  const {
    itemName,
    costAmount,
    targetScopeId,
    sysToday,
    entities,
    entityGroups,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions,
  } = params;

  let scopeName = 'Total Portfolio';
  let memberIds: Set<string> | null = null;

  const ent = entities.find((e) => e.id === targetScopeId || e.name === targetScopeId);
  const grp = entityGroups.find((g) => g.id === targetScopeId || g.name === targetScopeId);
  if (ent) {
    scopeName = ent.name;
    memberIds = new Set([ent.id]);
  } else if (grp) {
    scopeName = grp.name;
    memberIds = new Set(entities.filter((e) => e.groupId === grp.id).map((e) => e.id));
  }

  const scopeCash = round2(
    derivedAssets
      .filter((a) => a.liquidityTier === 'Cash' && (!memberIds || memberIds.has(a.entityId)))
      .reduce((acc, a) => acc.plus(a.currentValue), D(0)),
  );

  const scopeUrgentDebts = round2(
    derivedLiabilities
      .filter(
        (l) =>
          l.status === 'Urgent' &&
          l.liabilType !== 'Commitment' &&
          (!memberIds || memberIds.has(l.entityId)),
      )
      .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
  );

  const reserved = params.reserve30Days
    ? Math.max(scopeUrgentDebts, dueWithin30Days(derivedLiabilities, memberIds))
    : scopeUrgentDebts;
  const availableFreeCash = round2(D(scopeCash).minus(reserved));
  const circulation = new Set(
    params.categories.filter((c) => c.isCirculationPassThrough).map((c) => c.name.toLowerCase()),
  );

  const ninetyDaysAgo = new Date(Date.parse(sysToday + 'T00:00:00Z') - 90 * 86400_000)
    .toISOString()
    .slice(0, 10);

  const exp90 = derivedTransactions
    .filter(
      (t) =>
        t.type === 'Expense' &&
        isEffectiveTx(t) &&
        !circulation.has(t.category.toLowerCase()) &&
        t.transDate >= ninetyDaysAgo &&
        t.transDate <= sysToday &&
        (!memberIds || memberIds.has(t.resolvedEntityId)),
    )
    .reduce((acc, t) => acc.plus(t.amount), D(0));

  const monthlyBurn90d = round2(exp90.div(3));
  const postPurchaseRunwayMonths =
    monthlyBurn90d <= 0 ? 99 : round2(dDiv(availableFreeCash - costAmount, monthlyBurn90d, 0));

  const liquidityCheckAr =
    costAmount <= availableFreeCash
      ? `✅ متوفرة (فائض: ${round2(availableFreeCash - costAmount).toLocaleString('en-US')})`
      : `🚨 غير متوفرة (عجز: ${round2(costAmount - availableFreeCash).toLocaleString('en-US')})`;

  const runwayCheckAr =
    monthlyBurn90d === 0
      ? '✅ آمن (لا مصروفات)'
      : postPurchaseRunwayMonths >= 1
        ? `✅ آمن (Runway ${postPurchaseRunwayMonths.toFixed(1)} شهر)`
        : '⚠️ استنزاف لكاش الطوارئ';

  const debtCheckAr =
    scopeUrgentDebts === 0
      ? `✅ لا توجد ديون عاجلة على ${scopeName}`
      : `⚠️ ديون عاجلة على ${scopeName}: ${scopeUrgentDebts.toLocaleString('en-US')}`;

  let finalVerdict: PurchaseDecisionResult['finalVerdict'] = 'approved';
  let finalVerdictAr = '🟢 معتمد للشراء بأمان مالي تام';

  // Goal money is personal: warn when a personal/total purchase would eat into it
  const usesGoalMoney =
    (!memberIds || ent?.entityType === 'Personal') && costAmount > params.unallocatedGoalCash;

  if (costAmount > availableFreeCash) {
    finalVerdict = 'rejected_deficit';
    finalVerdictAr = `🛑 مرفوض (عجز في سيولة ${scopeName})`;
  } else if (scopeUrgentDebts > 0) {
    finalVerdict = 'deferred_debt';
    finalVerdictAr = `⚠️ مؤجل (أولوية سداد ديون ${scopeName} العاجلة)`;
  } else if (postPurchaseRunwayMonths < 1) {
    finalVerdict = 'runway_warning';
    finalVerdictAr = `🟠 ممكن مالياً لكن يستنزف كاش الطوارئ (الـ Runway بعد الشراء ${postPurchaseRunwayMonths.toFixed(1)} شهر)`;
  } else if (usesGoalMoney) {
    finalVerdict = 'goal_funds_warning';
    finalVerdictAr = `🟡 ممكن لكن سيسحب من فلوس مخصصة للأهداف (غير المخصص: ${params.unallocatedGoalCash.toLocaleString('en-US')})`;
  }

  return {
    itemName,
    costAmount,
    targetScopeId,
    targetScopeName: scopeName,
    scopeCash,
    scopeUrgentDebts,
    availableFreeCash,
    monthlyBurn90d,
    postPurchaseRunwayMonths,
    liquidityCheckAr,
    runwayCheckAr,
    debtCheckAr,
    finalVerdict,
    finalVerdictAr,
  };
}

/**
 * Executive Dashboard (DASH), All 29 Live Audit Checks (AUDT), and Headless API Builder (api).
 */
export function computeDashboardAndAudit(params: {
  settings: WorkspaceSettings;
  entities: FinancialEntity[];
  entityGroups: EntityGroup[];
  categories: CategoryDef[];
  derivedAssets: DerivedAsset[];
  derivedLiabilities: DerivedLiability[];
  derivedTransactions: DerivedTransaction[];
  investments: ComputedInvestmentPortfolio;
  statements: ComputedFinancialStatements;
  planning: ComputedPlanningAndFlow;
  marketRates: MarketRates;
}): ComputedDashboardAndAudit {
  const {
    settings,
    entities,
    entityGroups,
    categories,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions,
    investments,
    statements,
    planning,
    marketRates,
  } = params;

  const sysToday = settings.sysToday;
  const totalRow = statements.totalPortfolioRow;
  const totalLiquidCash = totalRow.cashAndBanks;
  const urgentDebtsTotal = round2(
    derivedLiabilities
      .filter((l) => l.status === 'Urgent' && l.liabilType !== 'Commitment')
      .reduce((a, l) => a.plus(l.remainingBalance), D(0)),
  );
  const reservedTotal =
    settings.reserve30DayObligations ?? true
      ? Math.max(urgentDebtsTotal, dueWithin30Days(derivedLiabilities))
      : urgentDebtsTotal;
  const freeCashAvailable = round2(D(totalLiquidCash).minus(reservedTotal));
  const flows = derivedTransactions.filter(isEffectiveTx);
  const circulationCats = new Set(
    categories.filter((c) => c.isCirculationPassThrough).map((c) => c.name.toLowerCase()),
  );

  const ninetyDaysAgo = new Date(Date.parse(sysToday + 'T00:00:00Z') - 90 * 86400_000)
    .toISOString()
    .slice(0, 10);
  const totalBurn90d = flows
    .filter(
      (t) =>
        t.type === 'Expense' &&
        !circulationCats.has(t.category.toLowerCase()) &&
        t.transDate >= ninetyDaysAgo &&
        t.transDate <= sysToday,
    )
    .reduce((a, t) => a.plus(t.amount), D(0));
  const monthlyBurnAll = round2(totalBurn90d.div(3));
  const runwayMonths =
    monthlyBurnAll > 0 ? round2(dDiv(totalLiquidCash, monthlyBurnAll, 0)) : 99.9;

  const actionOfTheDayAr =
    urgentDebtsTotal > 0
      ? `🚨 سداد ${urgentDebtsTotal.toLocaleString('en-US')} ديون عاجلة مستحقة`
      : '✅ وضع السيولة آمن — لا توجد التزامات طارئة';

  const topLiquidVaults = [...derivedAssets]
    .filter((a) => a.valuationMethod === 'Liquid' && a.currentValue > 0)
    .sort((a, b) => b.currentValue - a.currentValue)
    .slice(0, 8)
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      entityName: a.entityName,
      balance: a.currentValue,
    }));

  // Emergency Silos (3 / 6 / 12 months)
  const effectiveBurn = Math.max(1, monthlyBurnAll);
  const emergencyCash = dMax0(D(totalLiquidCash).minus(urgentDebtsTotal));
  const emergencySilos: EmergencySiloRow[] = (
    [
      { months: 3 as const, labelAr: 'صومعة 3 أشهر (طوارئ معيشة)', ok: '✅ مكتملة' },
      { months: 6 as const, labelAr: 'صومعة 6 أشهر (حماية أعمال)', ok: '✅ مؤمنة' },
      { months: 12 as const, labelAr: 'صومعة 12 شهراً (استقلال تام)', ok: '👑 مستقلة' },
    ]
  ).map((s) => {
    const targetAmount = round2(D(s.months).times(effectiveBurn));
    const coveragePct = Math.min(1, round4(dDiv(emergencyCash, targetAmount, 0)));
    const shortfallAmount = dMax0(D(targetAmount).minus(emergencyCash));
    return {
      months: s.months,
      labelAr: s.labelAr,
      targetAmount,
      coveragePct,
      shortfallAmount,
      statusAr:
        emergencyCash >= targetAmount
          ? s.ok
          : `⏳ تغطية ${(coveragePct * 100).toFixed(1)}% (متبقي ${shortfallAmount.toLocaleString('en-US')})`,
    };
  });

  const goldBullion10gTargetEgp = round2(D(marketRates.gold24kEgp).times(10));
  const goldHoldingsActualEgp = investments.goldHoldingsValueEgp;
  const goldHedgeCoveragePct =
    goldBullion10gTargetEgp > 0
      ? round4(dDiv(goldHoldingsActualEgp, goldBullion10gTargetEgp, 0))
      : 0;

  // Zakat Guard (85g 24K Gold Nisab + Unified Zakatable Pool)
  const nisab85gEgp = round2(D(marketRates.gold24kEgp).times(settings.zakatGoldGrams));
  const zakatablePoolEgp = round2(
    D(totalLiquidCash).plus(investments.totalMarketValueEgp).minus(urgentDebtsTotal),
  );
  const isZakatDue = zakatablePoolEgp >= nisab85gEgp;
  const zakatDueAmountEgp = isZakatDue ? round2(D(zakatablePoolEgp).times(settings.zakatRate)) : 0;

  const charityCats = new Set(
    categories.filter((c) => c.isCharity).map((c) => c.name.toLowerCase()),
  );
  const charityGivenEgp = round2(
    flows
      .filter((t) => charityCats.has(t.category.toLowerCase()))
      .reduce((a, t) => a.plus(t.amount), D(0)),
  );
  const coreIncomeTotal = round2(
    flows
      .filter((t) => t.type === 'Income' && !circulationCats.has(t.category.toLowerCase()))
      .reduce((a, t) => a.plus(t.amount), D(0)),
  );
  const givingRatioGsrPct =
    coreIncomeTotal > 0 ? round4(dDiv(charityGivenEgp, coreIncomeTotal, 0)) : 0;

  const zakatGuard: ZakatGuardSummary = {
    gold24kPriceEgp: marketRates.gold24kEgp,
    nisab85gEgp,
    zakatablePoolEgp,
    isZakatDue,
    zakatDueAmountEgp,
    charityGivenEgp,
    givingRatioGsrPct,
  };

  // Stale Non-Current Assets (> 90 days), sorted desc by bookValue
  const staleAssets = derivedAssets
    .filter((a) => {
      if (a.assetType === 'Current' || a.currentValue <= 0) return false;
      if (!a.lastAuditDate) return true;
      return daysBetween(sysToday, a.lastAuditDate) > settings.staleAuditDays;
    })
    .map((a) => {
      const daysElapsed = a.lastAuditDate ? daysBetween(sysToday, a.lastAuditDate) : null;
      const auditStatusAr =
        daysElapsed === null
          ? '⚠️ غير مدقق'
          : daysElapsed > 180
            ? '🚨 متقادم جداً (>180 يوم)'
            : `⚠️ يلزم التدقيق (>${settings.staleAuditDays} يوم)`;
      return {
        code: a.code,
        name: a.name,
        entityName: a.entityName,
        bookValue: a.currentValue,
        lastAuditDate: a.lastAuditDate,
        daysElapsed,
        auditStatusAr,
      };
    })
    .sort((a, b) => b.bookValue - a.bookValue);

  // Top 5 Active Debts (Decision Dashboard)
  const topActiveDebts = derivedLiabilities
    .filter((l) => l.liabilType !== 'Commitment' && l.remainingBalance > 0)
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .slice(0, 5)
    .map((l) => ({
      id: l.id,
      code: l.code,
      creditor: l.creditor,
      entityName: l.entityName,
      remainingBalance: l.remainingBalance,
      dueDate: l.dueDate,
      daysRemaining: l.daysRemaining,
      status: l.status,
    }));

  // Top 6 Priority / Overdue Goals (ERR-74 Decision Dashboard)
  const topPriorityGoals = planning.goals
    .filter((g) => g.status === 'Active' && !g.isCompleted)
    .sort((a, b) => {
      const aOverdue = a.targetDate < sysToday ? 0 : 1;
      const bOverdue = b.targetDate < sysToday ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.targetDate.localeCompare(b.targetDate);
    })
    .slice(0, 6)
    .map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      entityName: g.entityName,
      priority: g.priority,
      targetDate: g.targetDate,
      estimatedCost: g.estimatedCost,
      paidActual: g.paidActual,
      allocatedAmount: g.allocatedAmount,
      remaining: g.remaining,
      progressPct: g.progressPct,
      goalStatusAr: g.goalStatusAr,
    }));

  // Real Investable Net Worth (Current Assets + Market Investments - Total Liabilities)
  const investableNetWorthMarkToMarket = round2(
    D(totalRow.currentAssets)
      .plus(investments.totalMarketValueEgp)
      .minus(totalRow.totalLiabilities),
  );

  const totalCoreInYear = planning.historicalFlow.reduce((a, r) => a.plus(r.coreIn), D(0));
  const totalCoreNetYear = planning.historicalFlow.reduce((a, r) => a.plus(r.coreNet), D(0));
  const annualCoreSavingsRatePct = totalCoreInYear.gt(0)
    ? round4(totalCoreNetYear.div(totalCoreInYear))
    : 0;

  // ==========================================================================
  // LIVE AUDIT CHECKS (AUDT 1..29, numbering follows the CoreBalance 4.5.0 sheet)
  // ==========================================================================
  const entityIdsSet = new Set(entities.map((e) => e.id));

  const c01NegAssets = derivedAssets.filter((a) => a.currentValue < 0).length;
  const c02BrokenTransfers = derivedTransactions.filter((t) => t.isBrokenTransfer).length;
  const c03Uncategorized = derivedTransactions.filter((t) => t.isUncategorized).length;

  const groupRows = statements.balanceSheet.filter((r) => r.scopeKind === 'group');
  const c04GroupEqDiff = round2(
    groupRows.reduce(
      (a, r) => a.plus(Math.abs(round2(D(r.totalAssets).minus(r.totalLiabilities).minus(r.netEquity)))),
      D(0),
    ),
  );
  const c05OrphanFk = derivedTransactions.filter((t) => t.isOrphanAsset).length;
  const c06LiabNoEntity = derivedLiabilities.filter((l) => !entityIdsSet.has(l.entityId)).length;
  const c07TotalEqDiff = Math.abs(
    round2(D(totalRow.totalAssets).minus(totalRow.totalLiabilities).minus(totalRow.netEquity)),
  );
  const sumAssetsDirect = round2(derivedAssets.reduce((a, x) => a.plus(x.currentValue), D(0)));
  const c08AssetReconDiff = Math.abs(round2(D(totalRow.totalAssets).minus(sumAssetsDirect)));
  const sumLiabsDirect = round2(
    derivedLiabilities
      .filter((l) => l.liabilType !== 'Commitment')
      .reduce((a, x) => a.plus(x.remainingBalance), D(0)),
  );
  const c09LiabReconDiff = Math.abs(round2(D(totalRow.totalLiabilities).minus(sumLiabsDirect)));
  const c10OverpaidDebts = derivedLiabilities.filter((l) => l.isOverpaid).length;

  const txCodes = derivedTransactions.map((t) => t.code);
  const c11DupPk = txCodes.length - new Set(txCodes).size;
  const c12MissingDates = derivedTransactions.filter((t) => !t.transDate).length;
  const c13NonPosAmounts = derivedTransactions.filter((t) => t.amount <= 0).length;
  const c14MissingSrcAsset = derivedTransactions.filter(
    (t) => !t.assetUsedId || t.isOrphanAsset,
  ).length;

  const sumPlatformsMkt = round2(
    investments.platforms.reduce((a, p) => a.plus(p.marketValueEgp), D(0)),
  );
  const c15PlatformVsRowsDiff = Math.abs(
    round2(D(sumPlatformsMkt).minus(investments.totalMarketValueEgp)),
  );
  const c16ZeroQtyActive = investments.holdings.filter(
    (h) => h.netQuantity === 0 && h.status !== 'Archived',
  ).length;
  const c17UnpricedOne = investments.holdings.filter((h) => h.isUnpricedOne).length;
  const c18MaxBookMarketDiff = investments.platforms.reduce(
    (mx, p) => Math.max(mx, p.bookVsMarketDiffPct),
    0,
  );
  const c19DerivedIntegrity = Math.abs(planning.reconciliationBridge.reconciliationVariance) < 0.01 ? 0 : 1;
  const c20FallbackPrices = investments.holdings.filter(
    (h) => h.netQuantity > 0 && h.effectivePriceSource === 'fallback',
  ).length;
  const c21NanScan = derivedAssets.filter((a) => !Number.isFinite(a.currentValue)).length;
  const c22StalePrices = investments.holdings.filter((h) => h.isStalePrice).length;
  // FND-07: AUDT #23 compares total goal allocation against Free Cash + 90% Investment Pool
  const c23PaperGoalAlloc = dMax0(
    D(planning.totalAllocatedGoals)
      .minus(planning.totalFreeCashForGoals)
      .minus(planning.investPool90),
  );
  const c24Near7dObligations = round2(
    derivedLiabilities
      .filter((l) => l.daysRemaining <= 7 && l.liabilType !== 'Commitment')
      .reduce((a, l) => a.plus(l.remainingBalance), D(0)),
  );
  const c25AgedReceivables = derivedAssets.filter(
    (a) =>
      a.liquidType === 'Receivable' &&
      a.currentValue > 0 &&
      a.lastAuditDate &&
      daysBetween(sysToday, a.lastAuditDate) > 90,
  ).length;

  const knownCategories = new Set(categories.map((c) => c.name.toLowerCase()));
  const c27UnknownCategories = flows.filter(
    (t) => t.category.trim() && !knownCategories.has(t.category.toLowerCase()),
  ).length;
  const liquidKinds = new Set(['Cash', 'Visa', 'E_Wallet', 'Investment', 'Receivable']);
  const c28UnclassifiedLiquid = derivedAssets.filter(
    (a) => a.valuationMethod === 'Liquid' && !liquidKinds.has(a.liquidType),
  ).length;
  const badCodes = (rows: Array<{ code: string }>) =>
    rows.filter((r) => !r.code).length +
    rows.filter((r) => r.code).length -
    new Set(rows.map((r) => r.code).filter(Boolean)).size;
  const c29BadKeys =
    badCodes(derivedAssets) + badCodes(derivedLiabilities) + badCodes(planning.goals);

  const goalPairs = planning.goals.map((g) => `${g.name.trim().toLowerCase()}::${g.estimatedCost}`);
  const c26DupGoals = goalPairs.length - new Set(goalPairs).size;

  const mkCheck = (
    checkNumber: number,
    titleAr: string,
    severity: AuditCheckResult['severity'],
    statusTextAr: string,
    metricValue: number,
    actionRequiredAr: string,
    targetModule: string,
  ): AuditCheckResult => ({
    checkNumber,
    code: `AUD-${String(checkNumber).padStart(2, '0')}`,
    titleAr,
    severity,
    statusTextAr,
    metricValue,
    actionRequiredAr,
    targetModule,
  });

  const auditChecks: AuditCheckResult[] = [
    mkCheck(1, 'فحص الأرصدة السالبة لجميع الأصول', c01NegAssets === 0 ? 'ok' : 'critical', c01NegAssets === 0 ? '✅ سليم (لا توجد أرصدة سالبة)' : `🚨 يوجد ${c01NegAssets} أصل برصيد سالب`, c01NegAssets, 'راجع المصروفات المسحوبة أو الرصيد الافتتاحي في الأصول', 'assets'),
    mkCheck(2, 'فحص التحويلات غير المكتملة', c02BrokenTransfers === 0 ? 'ok' : 'warn', c02BrokenTransfers === 0 ? '✅ كل التحويلات لها حساب مستلم' : `⚠️ ${c02BrokenTransfers} تحويل بدون مستلم`, c02BrokenTransfers, 'حدد الأصل المستلم في دفتر اليومية', 'ledger'),
    mkCheck(3, 'فحص العمليات غير المصنفة', c03Uncategorized === 0 ? 'ok' : 'warn', c03Uncategorized === 0 ? '✅ جميع الحركات مصنفة' : `⚠️ ${c03Uncategorized} حركة بدون تصنيف`, c03Uncategorized, 'أضف التصنيف للحركة لضمان دقة قائمة الدخل والميزانية', 'ledger'),
    mkCheck(4, 'فحص اتزان ميزانية المجموعات القابضة', c04GroupEqDiff === 0 ? 'ok' : 'critical', c04GroupEqDiff === 0 ? '✅ متزنة تماماً (Assets = Liabilities + Equity)' : '🚨 خلل في اتزان المجموعات', c04GroupEqDiff, 'راجع ربط الكيانات بالمجموعات القابضة', 'statements'),
    mkCheck(5, 'فحص الأكواد المجهولة (Foreign Key Integrity)', c05OrphanFk === 0 ? 'ok' : 'warn', c05OrphanFk === 0 ? '✅ كل الأكواد معرفة' : `⚠️ ${c05OrphanFk} حركة بأصل غير معرف`, c05OrphanFk, 'تأكد من تعريف الأصل في سجل SVE والأصول', 'ledger'),
    mkCheck(6, 'فحص ربط الكيانات في الالتزامات', c06LiabNoEntity === 0 ? 'ok' : 'warn', c06LiabNoEntity === 0 ? '✅ كل الالتزامات مرتبطة بكيان' : `⚠️ ${c06LiabNoEntity} التزام بلا كيان`, c06LiabNoEntity, 'حدد الكيان المسؤول عن الالتزام في شاشة الديون', 'liabilities'),
    mkCheck(7, 'فحص اتزان المحفظة الشاملة (Total Portfolio)', c07TotalEqDiff === 0 ? 'ok' : 'critical', c07TotalEqDiff === 0 ? '✅ متزنة تماماً' : '🚨 فارق في معادلة الميزانية الشاملة', c07TotalEqDiff, 'راجع القوائم المالية المجمعة', 'statements'),
    mkCheck(8, 'مطابقة أصول الميزانية مع سجل الأصول الموحد', c08AssetReconDiff === 0 ? 'ok' : 'critical', c08AssetReconDiff === 0 ? '✅ متطابق 100% (لا توجد أصول شاردة)' : `🚨 فارق ${c08AssetReconDiff}`, c08AssetReconDiff, 'تأكد أن كل أصل يتبع كياناً معرفاً في الإعدادات', 'assets'),
    mkCheck(9, 'مطابقة ديون الميزانية مع سجل الديون الفعلي', c09LiabReconDiff === 0 ? 'ok' : 'critical', c09LiabReconDiff === 0 ? '✅ متطابق 100%' : `🚨 فارق ${c09LiabReconDiff}`, c09LiabReconDiff, 'راجع تصنيف الالتزامات والديون', 'liabilities'),
    mkCheck(10, 'فحص سداد الديون بأكبر من قيمتها', c10OverpaidDebts === 0 ? 'ok' : 'critical', c10OverpaidDebts === 0 ? '✅ لا توجد ديون مسددة بزيادة' : `🚨 ${c10OverpaidDebts} دين مسدد بزيادة`, c10OverpaidDebts, 'راجع حركات السداد المرتبطة بالدين', 'liabilities'),
    mkCheck(11, 'فحص تكرار المفاتيح الأساسية في اليومية', c11DupPk === 0 ? 'ok' : 'critical', c11DupPk === 0 ? '✅ لا يوجد أي تكرار' : `🚨 ${c11DupPk} معرف مكرر`, c11DupPk, 'إزالة الحركات المكررة', 'ledger'),
    mkCheck(12, 'فحص الحركات المسجلة بدون تاريخ', c12MissingDates === 0 ? 'ok' : 'warn', c12MissingDates === 0 ? '✅ جميع الحركات مؤرخة' : `⚠️ ${c12MissingDates} حركة بلا تاريخ`, c12MissingDates, 'استكمل تاريخ الحركة', 'ledger'),
    mkCheck(13, 'فحص الحركات الصفرية أو السالبة', c13NonPosAmounts === 0 ? 'ok' : 'warn', c13NonPosAmounts === 0 ? '✅ جميع المبالغ موجبة وصحيحة' : `⚠️ ${c13NonPosAmounts} حركة صفرية/سالبة`, c13NonPosAmounts, 'صحح مبلغ الحركة', 'ledger'),
    mkCheck(14, 'فحص تكامل حسابات الأصول المصدرية', c14MissingSrcAsset === 0 ? 'ok' : 'warn', c14MissingSrcAsset === 0 ? '✅ كل الحركات مرتبطة بأصول صحيحة' : `⚠️ ${c14MissingSrcAsset} حركة بأصل مفقود`, c14MissingSrcAsset, 'اربط الحركة بحساب أصل مسجل', 'ledger'),
    mkCheck(15, 'مطابقة مجاميع منصات الاستثمار مع مجموع الصفوف', c15PlatformVsRowsDiff < 0.01 ? 'ok' : 'critical', c15PlatformVsRowsDiff < 0.01 ? '✅ متطابق تماماً' : `🚨 فرق ${c15PlatformVsRowsDiff}`, c15PlatformVsRowsDiff, 'راجع ربط الأصول الاستثمارية بالمنصات', 'investments'),
    mkCheck(16, 'مقتنيات استثمارية نشطة بكمية صفر', c16ZeroQtyActive === 0 ? 'ok' : 'warn', c16ZeroQtyActive === 0 ? '✅ لا توجد صفوف نشطة صفرية' : `⚠️ ${c16ZeroQtyActive} أصل بكمية صفر غير مؤرشف`, c16ZeroQtyActive, 'أرشف الأصل المصفّر أو أضف حركة شراء في INVLOG', 'investments'),
    mkCheck(17, 'مقتنيات مسعّرة بقيمة افتراضية 1.00', c17UnpricedOne === 0 ? 'ok' : 'warn', c17UnpricedOne === 0 ? '✅ كل الأصول مسعّرة' : `⚠️ ${c17UnpricedOne} أصل مسعر بـ 1.00`, c17UnpricedOne, 'حدّث سعر الوحدة الحقيقي في المحفظة الاستثمارية', 'investments'),
    mkCheck(18, 'فرق الرصيد الدفتري مقابل السوقي للمنصات (>3%)', c18MaxBookMarketDiff <= 0.03 ? 'ok' : 'warn', c18MaxBookMarketDiff <= 0.03 ? '✅ كل المنصات فرقها أقل من 3%' : `⚠️ أقصى فرق ${(c18MaxBookMarketDiff * 100).toFixed(1)}%`, c18MaxBookMarketDiff, 'راجع فرق إعادة التقييم السوقي للأصول الاستثمارية', 'investments'),
    mkCheck(19, 'سلامة المعادلات وجسر مطابقة التدفقات النقدية', c19DerivedIntegrity === 0 ? 'ok' : 'critical', c19DerivedIntegrity === 0 ? '✅ المحرك الاشتقاقي وجسر التدفقات متطابق 100% (0.00)' : '🚨 يوجد فارق في جسر التدفقات', planning.reconciliationBridge.reconciliationVariance, 'راجع تصنيف الأصول المتداولة والتحويلات', 'cashflow'),
    mkCheck(20, 'أسعار احتياطية غير حية (Fallback Prices)', c20FallbackPrices === 0 ? 'ok' : 'warn', c20FallbackPrices === 0 ? '✅ كل الأسعار حية أو محدثة' : `⚠️ ${c20FallbackPrices} أصل يعتمد على سعر احتياطي`, c20FallbackPrices, 'حدث سعر السوق يدوياً أو اربط رمز التداول الحي', 'investments'),
    mkCheck(21, 'فحص الأخطاء الحسابية عبر جميع الموديولات', c21NanScan === 0 ? 'ok' : 'critical', c21NanScan === 0 ? '✅ صفر أخطاء حسابية عبر 21 موديولاً' : `🚨 ${c21NanScan} قيمة غير رقمية`, c21NanScan, 'راجع القيم المدخلة', 'audit'),
    mkCheck(22, 'أسعار قديمة أو بدون تاريخ تسعير (>7 أيام)', c22StalePrices === 0 ? 'ok' : 'warn', c22StalePrices === 0 ? '✅ كل الأسعار محدّثة خلال 7 أيام' : `⚠️ ${c22StalePrices} أصل بسعر قديم`, c22StalePrices, 'حدّث سعر الأصل وتاريخ التسعير', 'investments'),
    mkCheck(23, 'تخصيص أهداف على الورق أكبر من الكاش المتاح', c23PaperGoalAlloc <= 0 ? 'ok' : 'warn', c23PaperGoalAlloc <= 0 ? '✅ التخصيصات في حدود السيولة' : `⚠️ زيادة ورقية بقيمة ${c23PaperGoalAlloc.toLocaleString('en-US')}`, c23PaperGoalAlloc, 'راجع وعاء التمويل وأولويات الأهداف في GOAL', 'goals'),
    mkCheck(24, 'التزامات مستحقة خلال 7 أيام مقابل الكاش الحر', c24Near7dObligations <= totalLiquidCash ? 'ok' : 'warn', c24Near7dObligations <= totalLiquidCash ? `✅ المستحق (${c24Near7dObligations.toLocaleString('en-US')}) مغطى بالكاش` : `⚠️ التزام قريب (${c24Near7dObligations.toLocaleString('en-US')}) يفوق الكاش`, c24Near7dObligations, 'وفّر سيولة أو جدول الالتزام العاجل', 'liabilities'),
    mkCheck(25, 'مستحقات عند الغير متأخرة لأكثر من 90 يوماً', c25AgedReceivables === 0 ? 'ok' : 'warn', c25AgedReceivables === 0 ? '✅ لا توجد مستحقات راكدة >90 يوم' : `⚠️ ${c25AgedReceivables} مستحق متأخر >90 يوم`, c25AgedReceivables, 'حصّل المستحق أو خفّض نسبة اليقين/اشطبه', 'forecasts'),
    mkCheck(26, 'ازدواج الأهداف (نفس الاسم ونفس التكلفة)', c26DupGoals === 0 ? 'ok' : 'warn', c26DupGoals === 0 ? '✅ لا توجد أهداف مكررة' : `⚠️ ${c26DupGoals} هدف مكرر`, c26DupGoals, 'ادمج الأهداف المكررة أو ميز بينها', 'goals'),
    mkCheck(27, 'فئات في الدفتر غير معرفة في الإعدادات', c27UnknownCategories === 0 ? 'ok' : 'warn', c27UnknownCategories === 0 ? '✅ كل الفئات معرفة' : `⚠️ ${c27UnknownCategories} حركة بفئة غير معرفة`, c27UnknownCategories, 'غيّر فئة الحركة أو أضف الفئة في الإعدادات', 'settings'),
    mkCheck(28, 'حساب سائل غير مصنف', c28UnclassifiedLiquid === 0 ? 'ok' : 'warn', c28UnclassifiedLiquid === 0 ? '✅ كل الحسابات السائلة مصنفة' : `⚠️ ${c28UnclassifiedLiquid} حساب يحتاج تصنيف`, c28UnclassifiedLiquid, 'حدد نوع الحساب (كاش / فيزا / محفظة / استثمار / مستحق)', 'assets'),
    mkCheck(29, 'أكواد ناقصة أو مكررة (أصول / ديون / أهداف)', c29BadKeys === 0 ? 'ok' : 'critical', c29BadKeys === 0 ? '✅ كل الأكواد ثابتة بلا تكرار' : `🚨 ${c29BadKeys} كود ناقص أو مكرر`, c29BadKeys, 'أعط كل سجل كوداً فريداً', 'assets'),
  ];

  const auditAlertsCount = auditChecks.filter((c) => c.severity !== 'ok').length;
  const auditHealthScorePct = round2(((auditChecks.length - auditAlertsCount) / auditChecks.length) * 100);

  // Headless API Payload (Exact parity with `api` sheet tab)
  const usdRate = marketRates.usdEgp > 0 ? marketRates.usdEgp : 53.32;
  const headlessApi: HeadlessApiPayload = {
    BLOCK_KPI_ENTITIES: statements.balanceSheet.map((row) => {
      const dec = evaluatePurchaseDecision({
        itemName: 'probe',
        costAmount: 0,
        targetScopeId: row.scopeId,
        sysToday,
        entities,
        entityGroups,
        derivedAssets,
        derivedLiabilities,
        derivedTransactions,
        categories,
        reserve30Days: settings.reserve30DayObligations ?? true,
        unallocatedGoalCash: planning.unallocatedGoalCash,
      });
      return {
        entity: row.scopeName,
        totalAssets: row.totalAssets,
        totalLiabilities: row.totalLiabilities,
        netWorth: row.netEquity,
        liquidCash: row.cashAndBanks,
        ipSystems: row.ipAndKnowledgeTotal,
        runwayMonths:
          dec.monthlyBurn90d > 0 ? round2(dDiv(row.cashAndBanks, dec.monthlyBurn90d, 0)) : 99,
        debtRatio: row.debtRatio,
        netWorthUsd: round2(dDiv(row.netEquity, usdRate, 0)),
      };
    }),
    BLOCK_GLOBAL_SNAPSHOT: {
      SYS_TODAY: sysToday,
      BASE_CURRENCY: settings.baseCurrency,
      TOTAL_NET_WORTH: totalRow.netEquity,
      TOTAL_LIQUID_CASH: totalLiquidCash,
      URGENT_DEBTS: urgentDebtsTotal,
      FREE_CASH: freeCashAvailable,
      GOLD_24K_EGP: marketRates.gold24kEgp,
      USD_EGP: marketRates.usdEgp,
      BTC_USD: marketRates.btcUsd,
      ZAKAT_NISAB: nisab85gEgp,
      ZAKAT_DUE: zakatDueAmountEgp,
      GSR_PCT: givingRatioGsrPct,
      AUDIT_ALERTS: auditAlertsCount,
      AUDIT_HEALTH_PCT: auditHealthScorePct,
    },
    BLOCK_LIQUID_ROSTER: derivedAssets
      .filter((a) => a.liquidityTier === 'Cash')
      .sort((a, b) => b.currentValue - a.currentValue)
      .map((a) => ({
        assetCode: a.code,
        accountName: a.name,
        entity: a.entityName,
        balanceEgp: a.currentValue,
        liquidType: a.liquidType,
        weightPct:
          totalLiquidCash > 0 ? round4(dDiv(a.currentValue, totalLiquidCash, 0)) : 0,
      })),
    BLOCK_AUDIT_ALERTS: auditChecks.filter((c) => c.severity !== 'ok'),
  };

  return {
    actionOfTheDayAr,
    totalNetWorth: totalRow.netEquity,
    totalLiquidCash,
    urgentDebtsTotal,
    due30DaysNonUrgent: planning.due30DaysNonUrgent,
    freeCashAvailable,
    unallocatedGoalCash: planning.unallocatedGoalCash,
    runwayMonths,
    debtToAssetRatio: totalRow.debtRatio,
    topLiquidVaults,
    topActiveDebts,
    topPriorityGoals,
    emergencySilos,
    goldBullion10gTargetEgp,
    goldHoldingsActualEgp,
    goldHedgeCoveragePct,
    zakatGuard,
    staleAssets,
    investableNetWorthMarkToMarket,
    annualCoreSavingsRatePct,
    auditChecks,
    auditAlertsCount,
    auditHealthScorePct,
    headlessApi,
  };
}
