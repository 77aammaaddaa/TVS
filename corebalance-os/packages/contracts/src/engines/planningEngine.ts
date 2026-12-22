import {
  addDaysIso,
  addMonthsIso,
  eDateIso,
  D,
  daysBetween,
  dDiv,
  dMax0,
  endOfMonthIso,
  mround,
  round2,
  round4,
  startOfMonthIso,
} from '../money.js';
import type {
  BudgetCeilingRecord,
  CategoryDef,
  FinancialEntity,
  FinancialGoalRecord,
  ForecastItemRecord,
  IncomeMilestoneRecord,
  WorkspaceSettings,
} from '../schemas.js';
import type {
  DerivedAsset,
  DerivedLiability,
  DerivedTransaction,
} from './ledgerEngine.js';
import { dueWithin30Days } from './ledgerEngine.js';
import type { ComputedSVEAsset } from './sveEngine.js';

export interface DerivedBudgetRow {
  category: string;
  entityId: string;
  entityName: string;
  monthlyCeiling: number;
  actualSpent: number;
  remaining: number;
  utilizationPct: number;
  status: 'safe' | 'approaching' | 'exceeded' | 'unpriced_breach' | 'unset';
  statusTextAr: string;
}

export interface DerivedGoalRow extends FinancialGoalRecord {
  entityName: string;
  paidActual: number;
  allocatedAmount: number;
  remaining: number;
  progressPct: number;
  monthlyRequired: number;
  isCompleted: boolean;
  daysRemaining: number;
  goalStatusAr: string;
  feasibilityAr: string;
  projectedCashThroughTarget: number;
  reservedDebtsPlus3Months: number;
  availablePlus3Months: number;
  coveragePlus3MonthsAr: string;
}

export interface DerivedForecastItem {
  id: string;
  code: string;
  sourceName: string;
  entityId: string;
  entityName: string;
  sourceType: ForecastItemRecord['sourceType'];
  expectedDate: string;
  baseAmount: number;
  certaintyPct: number;
  weightedAmount: number;
  realizedAmount: number;
  remainingAmount: number;
  status: 'Realized' | 'Overdue' | 'Pending';
}

export interface SalaryForecastRow {
  monthStart: string;
  expectedSalary: number;
  certaintyPct: number;
  weightedSalary: number;
  realizedSalary: number;
  remainingMonth: number;
  collectionPct: number;
  statusAr: string;
}

export interface MonthlyHistoricalFlowRow {
  monthStart: string;
  grossIn: number;
  grossOut: number;
  grossNet: number;
  coreIn: number;
  coreOut: number;
  coreNet: number;
  coreSavingsRatePct: number;
  personalNet: number;
  businessNet: number;
}

export interface ForwardLiquidityRow {
  periodLabel: string;
  monthStart: string | null;
  forecastReceivablesIn: number;
  expectedOperatingIn: number;
  totalExpectedIn: number;
  scheduledDebtsOut: number;
  expectedOperatingOut: number;
  totalExpectedOut: number;
  netExpectedFlow: number;
  cumulativeCashBalance: number;
  solvencyBadgeAr: string;
}

export interface CashFlowReconciliationBridge {
  openingCurrentCashBalance: number;
  netOperatingCashFlow: number;
  fixedAssetLiquidationInflows: number;
  netInvestmentAccountTransfers: number;
  calculatedEndingLiquid: number;
  actualBalanceSheetLiquid: number;
  reconciliationVariance: number;
  isReconciled: boolean;
}

export interface CategoryFlowRow {
  category: string;
  inflow: number;
  outflow: number;
  netImpact: number;
  shareOfExpensesPct: number;
  natureAr: string;
}

export interface IncomeGapRow {
  id: string;
  label: string;
  currentIncome: number;
  targetIncome: number;
  monthlyGap: number;
  coveragePct: number;
  statusOrStrategyAr: string;
}

export interface ComputedPlanningAndFlow {
  budgetMonth: string;
  budgets: DerivedBudgetRow[];
  totalBudgetCeiling: number;
  totalBudgetActual: number;
  goals: DerivedGoalRow[];
  totalFreeCashForGoals: number;
  investPool90: number;
  networkLiquidity90Invest: number;
  fundedFromInvestments90: number;
  due30DaysNonUrgent: number;
  activePaidAndAllocatedTotal: number;
  unallocatedGoalCash: number;
  totalActiveGoalsCost: number;
  totalAllocatedGoals: number;
  forecasts: DerivedForecastItem[];
  salaryProjection: SalaryForecastRow[];
  historicalFlow: MonthlyHistoricalFlowRow[];
  forwardLiquidity: ForwardLiquidityRow[];
  reconciliationBridge: CashFlowReconciliationBridge;
  categoryAnatomy: CategoryFlowRow[];
  incomeGaps: IncomeGapRow[];
  avgCoreMonthlyIncome90d: number;
  avgCoreMonthlyBurn90d: number;
}

export function computePlanningAndFlow(params: {
  settings: WorkspaceSettings;
  entities: FinancialEntity[];
  categories: CategoryDef[];
  computedSveAssets: ComputedSVEAsset[];
  derivedAssets: DerivedAsset[];
  derivedLiabilities: DerivedLiability[];
  derivedTransactions: DerivedTransaction[];
  budgetCeilings: BudgetCeilingRecord[];
  goals: FinancialGoalRecord[];
  forecastItems: ForecastItemRecord[];
  incomeMilestones: IncomeMilestoneRecord[];
  actualEqtyLiquidTotal: number;
}): ComputedPlanningAndFlow {
  const {
    settings,
    entities,
    categories,
    computedSveAssets,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions,
    budgetCeilings,
    goals,
    forecastItems,
    incomeMilestones,
    actualEqtyLiquidTotal,
  } = params;

  const sysToday = settings.sysToday;
  const entityById = new Map(entities.map((e) => [e.id, e]));
  const assetById = new Map(derivedAssets.map((a) => [a.id, a]));
  const circulationCats = new Set(
    categories.filter((c) => c.isCirculationPassThrough).map((c) => c.name.toLowerCase()),
  );

  // ==========================================================================
  // 1. BUDG — Monthly Budget Matrix
  // ==========================================================================
  const budgetMonthStart = startOfMonthIso(sysToday);
  const budgetMonthEnd = endOfMonthIso(sysToday);

  const pairKeys = new Set<string>();
  const ceilingMap = new Map<string, number>();
  for (const bc of budgetCeilings) {
    const key = `${bc.category}::${bc.entityId}`;
    pairKeys.add(key);
    ceilingMap.set(key, round2(D(ceilingMap.get(key) ?? 0).plus(bc.monthlyCeiling)));
  }
  for (const tx of derivedTransactions) {
    if (
      tx.type === 'Expense' &&
      tx.category &&
      tx.resolvedEntityId &&
      tx.transDate >= budgetMonthStart &&
      tx.transDate <= budgetMonthEnd
    ) {
      pairKeys.add(`${tx.category}::${tx.resolvedEntityId}`);
    }
  }

  const budgets: DerivedBudgetRow[] = Array.from(pairKeys).map((pair) => {
    const [category = '', entityId = ''] = pair.split('::');
    const monthlyCeiling = ceilingMap.get(pair) ?? 0;
    const actualSpent = round2(
      derivedTransactions
        .filter(
          (t) =>
            t.type === 'Expense' &&
            t.category === category &&
            t.resolvedEntityId === entityId &&
            t.transDate >= budgetMonthStart &&
            t.transDate <= budgetMonthEnd,
        )
        .reduce((acc, t) => acc.plus(t.amount), D(0)),
    );
    const remaining = round2(D(monthlyCeiling).minus(actualSpent));
    const utilizationPct =
      monthlyCeiling > 0 ? round4(dDiv(actualSpent, monthlyCeiling, 0)) : 0;

    let status: DerivedBudgetRow['status'] = 'safe';
    let statusTextAr = '✅ آمن';
    if (monthlyCeiling === 0) {
      if (actualSpent > 0) {
        status = 'unpriced_breach';
        statusTextAr = '🚨 غير مسعر (تجاوز)';
      } else {
        status = 'unset';
        statusTextAr = 'غير محدد';
      }
    } else if (actualSpent > monthlyCeiling) {
      status = 'exceeded';
      statusTextAr = '🚨 تجاوز السقف';
    } else if (actualSpent >= monthlyCeiling * 0.85) {
      status = 'approaching';
      statusTextAr = '⚠️ اقتراب من السقف';
    }

    return {
      category,
      entityId,
      entityName: entityById.get(entityId)?.name ?? entityId,
      monthlyCeiling,
      actualSpent,
      remaining,
      utilizationPct,
      status,
      statusTextAr,
    };
  });

  const totalBudgetCeiling = round2(budgets.reduce((a, b) => a.plus(b.monthlyCeiling), D(0)));
  const totalBudgetActual = round2(budgets.reduce((a, b) => a.plus(b.actualSpent), D(0)));

  // ==========================================================================
  // 2. FCST — Receivables / Installments Forecast & Salary Growth Model
  // ==========================================================================
  const explicitForecastAssetIds = new Set(
    forecastItems.map((f) => f.linkedAssetId).filter((v): v is string => !!v),
  );

  // Auto-include Receivable assets from SVE/ASST unless already modeled in forecastItems (FND-11: include transfer-funded receivables)
  const autoReceivableItems: ForecastItemRecord[] = computedSveAssets
    .filter((sve) => {
      const da = assetById.get(sve.id);
      const hasIncomingTransfer = derivedTransactions.some(
        (t) => t.type === 'Transfer' && t.toAssetId === sve.id,
      );
      return (
        sve.liquidType === 'Receivable' &&
        !explicitForecastAssetIds.has(sve.id) &&
        (sve.historicalCost > 0 || (da?.currentValue ?? 0) > 0 || hasIncomingTransfer)
      );
    })
    .map((sve, idx) => {
      const da = assetById.get(sve.id);
      const expDate =
        sve.expectedCollectionDate && sve.expectedCollectionDate > '2026-01-01'
          ? sve.expectedCollectionDate
          : addDaysIso(sysToday, 30);
      // What is still owed + what already came back through transfers
      const transferredOut = derivedTransactions
        .filter((t) => t.type === 'Transfer' && t.assetUsedId === sve.id)
        .reduce((acc, t) => acc.plus(t.amount), D(0));
      const certainty = sve.certaintyPct ?? 0.85;
      return {
        id: `auto-fcst-${sve.id}`,
        code: `FA${String(idx + 1).padStart(2, '0')}`,
        sourceName: sve.name,
        entityId: sve.entityId,
        sourceType: (/جمعي|rosca/i.test(sve.name) ? 'RoSCA' : 'Receivable') as ForecastItemRecord['sourceType'],
        expectedDate: expDate,
        baseAmount: round2(D(dMax0(da?.currentValue ?? 0)).plus(transferredOut)),
        certaintyPct: expDate < sysToday ? Math.min(certainty, 0.6) : certainty,
        linkedAssetId: sve.id,
        linkedCategory: sve.name,
        note: sve.note,
      };
    })
    .filter((item) => item.baseAmount > 0);

  const allForecastInputs = [...autoReceivableItems, ...forecastItems].sort((a, b) =>
    a.expectedDate.localeCompare(b.expectedDate),
  );

  const forecasts: DerivedForecastItem[] = allForecastInputs.map((f, idx) => {
    const weightedAmount = round2(D(f.baseAmount).times(f.certaintyPct));
    const realizedIncome = derivedTransactions
      .filter(
        (t) =>
          t.type === 'Income' &&
          ((f.linkedCategory && t.category === f.linkedCategory) || t.category === f.sourceName),
      )
      .reduce((acc, t) => acc.plus(t.amount), D(0));

    const realizedTransfers = f.linkedAssetId
      ? derivedTransactions
          .filter((t) => t.type === 'Transfer' && t.assetUsedId === f.linkedAssetId)
          .reduce((acc, t) => acc.plus(t.amount), D(0))
      : D(0);

    const realizedAmount = round2(realizedIncome.plus(realizedTransfers));
    const remainingAmount = dMax0(D(f.baseAmount).minus(realizedAmount));

    let status: DerivedForecastItem['status'] = 'Pending';
    if (realizedAmount >= f.baseAmount) status = 'Realized';
    else if (f.expectedDate < sysToday) status = 'Overdue';

    return {
      id: f.id,
      code: f.code || `F${String(idx + 1).padStart(3, '0')}`,
      sourceName: f.sourceName,
      entityId: f.entityId,
      entityName: entityById.get(f.entityId)?.name ?? '',
      sourceType: f.sourceType,
      expectedDate: f.expectedDate,
      baseAmount: f.baseAmount,
      certaintyPct: f.certaintyPct,
      weightedAmount,
      realizedAmount,
      remainingAmount,
      status,
    };
  });

  // 12-Month Recurring Salary / Revenue Growth Engine (FCST!L1:S17)
  const salCfg = settings.salaryForecast;
  const salaryProjection: SalaryForecastRow[] = [];
  let prevExpected = mround(salCfg.baseAmount, salCfg.roundingMultiple);
  const currentMonthEnd = endOfMonthIso(sysToday);

  for (let i = 0; i < 12; i++) {
    const monthStart = addMonthsIso(salCfg.startMonth, i);
    const monthEnd = endOfMonthIso(monthStart);
    const expectedSalary =
      i === 0
        ? prevExpected
        : mround(
            Number(D(prevExpected).times(1 + salCfg.monthlyGrowthRate).toFixed(4)),
            salCfg.roundingMultiple,
          );
    prevExpected = expectedSalary;

    const weightedSalary = mround(
      Number(D(expectedSalary).times(salCfg.certaintyPct).toFixed(4)),
      salCfg.roundingMultiple,
    );
    const realizedSalary = round2(
      derivedTransactions
        .filter(
          (t) =>
            t.type === 'Income' &&
            t.category.toLowerCase() === salCfg.salaryCategoryName.toLowerCase() &&
            t.transDate >= monthStart &&
            t.transDate <= monthEnd,
        )
        .reduce((acc, t) => acc.plus(t.amount), D(0)),
    );
    const remainingMonth = dMax0(D(expectedSalary).minus(realizedSalary));
    const collectionPct = expectedSalary > 0 ? round4(dDiv(realizedSalary, expectedSalary, 0)) : 0;

    let statusAr = '⚠️ متأخر';
    if (expectedSalary > 0 && realizedSalary >= expectedSalary) statusAr = '✅ مكتمل';
    else if (realizedSalary > 0) statusAr = '⏳ جزئي';
    else if (monthStart > currentMonthEnd) statusAr = '📅 قادم';

    salaryProjection.push({
      monthStart,
      expectedSalary,
      certaintyPct: salCfg.certaintyPct,
      weightedSalary,
      realizedSalary,
      remainingMonth,
      collectionPct,
      statusAr,
    });
  }

  // ==========================================================================
  // 3. GOAL — Waterfall Priority Allocator & +3-Month Debt-Reserved Coverage
  // ==========================================================================
  const totalCash = round2(
    derivedAssets
      .filter((a) => a.liquidityTier === 'Cash')
      .reduce((acc, a) => acc.plus(a.currentValue), D(0)),
  );
  const totalInvestAssets = round2(
    derivedAssets
      .filter((a) => a.liquidityTier === 'Investment_Asset')
      .reduce((acc, a) => acc.plus(a.currentValue), D(0)),
  );
  const urgentDebts = round2(
    derivedLiabilities
      .filter((l) => l.status === 'Urgent' && l.liabilType !== 'Commitment')
      .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
  );
  const reserved = settings.reserve30DayObligations ?? true
    ? Math.max(urgentDebts, dueWithin30Days(derivedLiabilities))
    : urgentDebts;
  const freeCashPool = dMax0(D(totalCash).minus(reserved));
  const investPool = round2(D(totalInvestAssets).times(0.9));

  const prelimGoals = goals.map((g, idx) => {
    const paidActual = round2(
      derivedTransactions
        .filter((t) => t.goalId === g.id && t.type !== 'Income')
        .reduce((acc, t) => acc.plus(t.amount), D(0)),
    );
    const isInactive = g.status === 'Cancelled' || g.status === 'Failed';
    const isCompleted =
      !isInactive &&
      (g.status === 'Completed' || (g.estimatedCost > 0 && paidActual >= g.estimatedCost));
    const isEligible = !isInactive && g.status !== 'Postponed' && !isCompleted;
    const netNeed = isEligible ? dMax0(D(g.estimatedCost).minus(paidActual)) : 0;

    const prioRank = g.priority <= 0 ? 9 : g.priority;
    const daysFromEpoch = Math.max(0, daysBetween(g.targetDate, '2020-01-01'));
    const score =
      !isEligible
        ? Number.MAX_SAFE_INTEGER
        : prioRank * 10_000_000_000 + daysFromEpoch * 100_000 + Math.round(netNeed) * 10 + idx;

    // +3-Month Cash + Forecast Inflows - Debts Due (+3m)
    const pendingForecastsToTarget = round2(
      forecasts
        .filter((f) => f.status !== 'Realized' && f.expectedDate <= g.targetDate)
        .reduce((acc, f) => acc.plus(f.remainingAmount), D(0)),
    );
    const projectedCashThroughTarget = round2(
      D(totalCash).plus(pendingForecastsToTarget),
    );
    const bufferDate = eDateIso(g.targetDate, 3);
    const reservedDebtsPlus3Months = round2(
      derivedLiabilities
        .filter(
          (l) =>
            l.remainingBalance > 0 &&
            l.liabilType !== 'Commitment' &&
            l.dueDate <= bufferDate,
        )
        .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
    );

    return {
      goal: g,
      paidActual,
      isInactive,
      isCompleted,
      isEligible,
      netNeed,
      score,
      projectedCashThroughTarget,
      reservedDebtsPlus3Months,
    };
  });

  // Sheet GOAL!G3: what each goal may take from cash and from investments.
  // A linked fund helps only if it is an investment (cash accounts are already in free cash).
  const claims = prelimGoals.map((item) => {
    const { goal: g, netNeed, score, isEligible } = item;
    const combined = g.fundingPool === 'Combined_90_Invest';
    const linked = g.linkedAssetId ? assetById.get(g.linkedAssetId) : undefined;
    const fund =
      g.fundingPool === 'Linked_Asset' && linked?.liquidityTier === 'Investment_Asset'
        ? Math.max(0, round2(D(linked.currentValue).times(0.9)))
        : 0;
    return {
      score,
      combined,
      fund,
      invest: isEligible ? (combined ? netNeed : Math.min(netNeed, fund)) : 0,
      cash: isEligible ? (combined ? netNeed : Math.max(0, netNeed - fund)) : 0,
    };
  });

  const allocate = (idx: number, cashPool: number, need: number): number => {
    const me = claims[idx]!;
    const ahead = claims.filter((c) => c.score < me.score);
    const cashLeft = dMax0(ahead.reduce((a, c) => a.minus(c.cash), D(cashPool)));
    const investLeft = dMax0(ahead.reduce((a, c) => a.minus(c.invest), D(investPool)));
    const fromInvest = me.combined ? investLeft : Math.min(me.fund, investLeft);
    return round2(Math.min(need, D(cashLeft).plus(fromInvest).toNumber()));
  };

  const derivedGoals: DerivedGoalRow[] = prelimGoals.map((item, idx) => {
    const { goal: g, paidActual, isInactive, isCompleted, isEligible, netNeed } = item;

    let allocatedAmount = 0;
    let availablePlus3Months = 0;

    if (isEligible) {
      allocatedAmount = allocate(idx, freeCashPool, netNeed);
      const forwardPool = dMax0(
        D(item.projectedCashThroughTarget).minus(item.reservedDebtsPlus3Months),
      );
      availablePlus3Months = allocate(idx, forwardPool, netNeed);
    }

    const remaining =
      isCompleted || isInactive
        ? 0
        : dMax0(D(g.estimatedCost).minus(paidActual).minus(allocatedAmount));
    const progressPct = isInactive
      ? 0
      : isCompleted
        ? 1
        : Math.min(1, round4(dDiv(paidActual + allocatedAmount, g.estimatedCost, 0)));

    const daysRemaining =
      isCompleted || g.targetDate <= sysToday ? 0 : Math.max(0, daysBetween(g.targetDate, sysToday));
    const monthsLeft = Math.max(1, round2(D(daysRemaining).div(30)));
    const monthlyRequired =
      !isEligible || remaining <= 0 ? 0 : round2(dDiv(remaining, monthsLeft, 0));

    let goalStatusAr = '💤 في الانتظار';
    if (isInactive) goalStatusAr = '❌ هدف ملغي / لم يدفع';
    else if (g.status === 'Postponed') goalStatusAr = '⏸️ مؤجل';
    else if (isCompleted) goalStatusAr = '🎉 تم الإنجاز (مسدد)';
    else if (paidActual + allocatedAmount >= g.estimatedCost) goalStatusAr = '🎉 تم التغطية 100%';
    else if (paidActual + allocatedAmount > 0) goalStatusAr = '⏳ ممول جزئياً';
    else if (g.targetDate < sysToday) goalStatusAr = '⏰ متأخر';

    let feasibilityAr = '🧱 ادخار تراكمي';
    if (isInactive) feasibilityAr = '❌ ملغي';
    else if (g.status === 'Postponed') feasibilityAr = '⏸️ مؤجل';
    else if (isCompleted) feasibilityAr = '✅ منجز';
    else if (g.priority === 1 && daysRemaining <= 30) feasibilityAr = '🚨 أولوية قصوى عاجلة';
    else if (g.estimatedCost <= 1000) feasibilityAr = '⚡ صيد سريع (Quick Win)';
    else if (g.estimatedCost <= 5000) feasibilityAr = '🎯 تمويل ميسر';

    let coveragePlus3MonthsAr = '🔴 محجوز للديون (+3 شهور)';
    if (isInactive) coveragePlus3MonthsAr = '❌ هدف ملغي';
    else if (g.status === 'Postponed') coveragePlus3MonthsAr = '⏸️ مؤجل';
    else if (isCompleted) coveragePlus3MonthsAr = '✅ منجز (مسدد في LOG)';
    else if (paidActual + availablePlus3Months >= g.estimatedCost) {
      coveragePlus3MonthsAr = '🟢 مغطى 100% (بأمان +3 شهور)';
    } else if (paidActual + availablePlus3Months > 0) {
      const pct = Math.round(((paidActual + availablePlus3Months) / g.estimatedCost) * 100);
      coveragePlus3MonthsAr = `⏳ تغطية جزئية (${pct}%)`;
    }

    return {
      ...g,
      entityName: g.entityId ? entityById.get(g.entityId)?.name ?? 'عام / شخصي' : 'عام / شخصي',
      paidActual,
      allocatedAmount,
      remaining,
      progressPct,
      monthlyRequired,
      isCompleted,
      daysRemaining,
      goalStatusAr,
      feasibilityAr,
      projectedCashThroughTarget: item.projectedCashThroughTarget,
      reservedDebtsPlus3Months: item.reservedDebtsPlus3Months,
      availablePlus3Months,
      coveragePlus3MonthsAr,
    };
  });

  // ==========================================================================
  // 4. FLOW — 12-Month Historical Cash Flow, 6-Month Runway & Zero-Variance Bridge
  // ==========================================================================
  const personalEntityIds = new Set(
    entities.filter((e) => e.entityType === 'Personal').map((e) => e.id),
  );
  const businessEntityIds = new Set(
    entities.filter((e) => e.entityType === 'Business').map((e) => e.id),
  );

  // Rolling 90-day Core Income & Burn averages (using SYS_TODAY, never volatile TODAY())
  const ninetyDaysAgoDate = new Date(Date.parse(sysToday + 'T00:00:00Z') - 90 * 86400_000)
    .toISOString()
    .slice(0, 10);

  const coreIn90 = derivedTransactions
    .filter(
      (t) =>
        t.type === 'Income' &&
        !circulationCats.has(t.category.toLowerCase()) &&
        t.transDate >= ninetyDaysAgoDate &&
        t.transDate <= sysToday,
    )
    .reduce((acc, t) => acc.plus(t.amount), D(0));

  const coreOut90 = derivedTransactions
    .filter(
      (t) =>
        t.type === 'Expense' &&
        !circulationCats.has(t.category.toLowerCase()) &&
        t.transDate >= ninetyDaysAgoDate &&
        t.transDate <= sysToday,
    )
    .reduce((acc, t) => acc.plus(t.amount), D(0));

  const avgCoreMonthlyIncome90d = round2(coreIn90.div(3));
  const avgCoreMonthlyBurn90d = round2(coreOut90.div(3));

  const historicalFlow: MonthlyHistoricalFlowRow[] = [];
  for (let m = 0; m < 12; m++) {
    const monthStart = addMonthsIso(settings.fiscalYearStart, m);
    const monthEnd = endOfMonthIso(monthStart);
    const mTxs = derivedTransactions.filter(
      (t) => t.transDate >= monthStart && t.transDate <= monthEnd,
    );

    const grossIn = round2(
      mTxs.filter((t) => t.type === 'Income').reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const grossOut = round2(
      mTxs.filter((t) => t.type === 'Expense').reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const coreIn = round2(
      mTxs
        .filter((t) => t.type === 'Income' && !circulationCats.has(t.category.toLowerCase()))
        .reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const coreOut = round2(
      mTxs
        .filter((t) => t.type === 'Expense' && !circulationCats.has(t.category.toLowerCase()))
        .reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const coreNet = round2(D(coreIn).minus(coreOut));
    const personalNet = round2(
      mTxs
        .filter((t) => personalEntityIds.has(t.resolvedEntityId))
        .reduce(
          (a, t) =>
            t.type === 'Income' ? a.plus(t.amount) : t.type === 'Expense' ? a.minus(t.amount) : a,
          D(0),
        ),
    );
    const businessNet = round2(
      mTxs
        .filter((t) => businessEntityIds.has(t.resolvedEntityId))
        .reduce(
          (a, t) =>
            t.type === 'Income' ? a.plus(t.amount) : t.type === 'Expense' ? a.minus(t.amount) : a,
          D(0),
        ),
    );

    historicalFlow.push({
      monthStart,
      grossIn,
      grossOut,
      grossNet: round2(D(grossIn).minus(grossOut)),
      coreIn,
      coreOut,
      coreNet,
      coreSavingsRatePct: coreIn > 0 ? round4(dDiv(coreNet, coreIn, 0)) : 0,
      personalNet,
      businessNet,
    });
  }

  // 6-Month Forward Cumulative Liquidity Forecast (FLOW!A22:J28)
  const forwardStartMonth = startOfMonthIso(sysToday);
  const forwardLiquidity: ForwardLiquidityRow[] = [];

  // FND-08: weighted remaining inflow = (Base - Realized) * Certainty
  const overdueFcstIn = round2(
    forecasts
      .filter((f) => f.status !== 'Realized' && f.expectedDate < forwardStartMonth)
      .reduce(
        (a, f) => a.plus(round2(D(dMax0(D(f.baseAmount).minus(f.realizedAmount))).times(f.certaintyPct))),
        D(0),
      ),
  );
  const overdueDebtsOut = round2(
    derivedLiabilities
      .filter(
        (l) =>
          l.remainingBalance > 0 &&
          l.liabilType !== 'Commitment' &&
          l.dueDate < forwardStartMonth,
      )
      .reduce((a, l) => a.plus(l.remainingBalance), D(0)),
  );
  let runningCash = round2(D(totalCash).plus(overdueFcstIn).minus(overdueDebtsOut));

  const solvencyBadge = (bal: number) =>
    bal >= 45_000
      ? '🛡️ صومعة طوارئ مؤمنة (>45k)'
      : bal >= 25_000
        ? '🟢 سيولة قوية ومستقرة'
        : bal > 0
          ? '⚠️ ضغط سيولة'
          : '🚨 عجز متوقع';

  forwardLiquidity.push({
    periodLabel: 'متأخرات سابقة للشهر الجاري',
    monthStart: null,
    forecastReceivablesIn: Math.max(0, overdueFcstIn),
    expectedOperatingIn: 0,
    totalExpectedIn: Math.max(0, overdueFcstIn),
    scheduledDebtsOut: overdueDebtsOut,
    expectedOperatingOut: 0,
    totalExpectedOut: overdueDebtsOut,
    netExpectedFlow: round2(D(Math.max(0, overdueFcstIn)).minus(overdueDebtsOut)),
    cumulativeCashBalance: runningCash,
    solvencyBadgeAr: solvencyBadge(runningCash),
  });

  const salMap = new Map(salaryProjection.map((s) => [s.monthStart, s.weightedSalary]));
  for (let i = 0; i < 6; i++) {
    const mStart = addMonthsIso(forwardStartMonth, i);
    const mEnd = endOfMonthIso(mStart);
    const fcstIn = round2(
      forecasts
        .filter(
          (f) => f.status !== 'Realized' && f.expectedDate >= mStart && f.expectedDate <= mEnd,
        )
        .reduce(
          (a, f) =>
            a.plus(round2(D(dMax0(D(f.baseAmount).minus(f.realizedAmount))).times(f.certaintyPct))),
          D(0),
        ),
    );
    const baseOpIn = salMap.get(mStart) ?? avgCoreMonthlyIncome90d;
    let opIn = baseOpIn;
    let opOut = avgCoreMonthlyBurn90d;
    // FLOW!C23, F23: for current month (i === 0), subtract already-realized core inflows/outflows so only remaining is projected
    if (i === 0) {
      const currRealizedIn = derivedTransactions
        .filter(
          (t) =>
            t.type === 'Income' &&
            !circulationCats.has(t.category.toLowerCase()) &&
            t.transDate >= mStart &&
            t.transDate <= mEnd,
        )
        .reduce((a, t) => a.plus(t.amount), D(0));
      const currRealizedOut = derivedTransactions
        .filter(
          (t) =>
            t.type === 'Expense' &&
            !circulationCats.has(t.category.toLowerCase()) &&
            t.transDate >= mStart &&
            t.transDate <= mEnd,
        )
        .reduce((a, t) => a.plus(t.amount), D(0));
      opIn = dMax0(D(baseOpIn).minus(currRealizedIn));
      opOut = dMax0(D(avgCoreMonthlyBurn90d).minus(currRealizedOut));
    }
    const debtOut = round2(
      derivedLiabilities
        .filter(
          (l) =>
            l.remainingBalance > 0 &&
            l.liabilType !== 'Commitment' &&
            l.dueDate >= mStart &&
            l.dueDate <= mEnd,
        )
        .reduce((a, l) => a.plus(l.remainingBalance), D(0)),
    );
    const totalIn = round2(D(fcstIn).plus(opIn));
    const totalOut = round2(D(debtOut).plus(opOut));
    const netFlow = round2(D(totalIn).minus(totalOut));
    runningCash = round2(D(runningCash).plus(netFlow));

    forwardLiquidity.push({
      periodLabel: mStart.slice(0, 7),
      monthStart: mStart,
      forecastReceivablesIn: fcstIn,
      expectedOperatingIn: opIn,
      totalExpectedIn: totalIn,
      scheduledDebtsOut: debtOut,
      expectedOperatingOut: opOut,
      totalExpectedOut: totalOut,
      netExpectedFlow: netFlow,
      cumulativeCashBalance: runningCash,
      solvencyBadgeAr: solvencyBadge(runningCash),
    });
  }

  // Unified Cash Flow Reconciliation Bridge (Zero hardcoded A20/A22/A60 — purely structural!)
  // Current Assets = valuationMethod === 'Liquid'
  const currentAssetIds = new Set(
    derivedAssets.filter((a) => a.assetType === 'Current').map((a) => a.id),
  );
  const openingCurrentCashBalance = round2(
    derivedAssets
      .filter((a) => currentAssetIds.has(a.id))
      .reduce((acc, a) => acc.plus(a.openingBalance), D(0)),
  );

  // Operating cash flow across Current assets
  let opCf = D(0);
  let fixedLiquidationIn = D(0);
  let netInvestTransfersOut = D(0);

  for (const tx of derivedTransactions) {
    const srcIsCurrent = currentAssetIds.has(tx.assetUsedId);
    const dstIsCurrent = tx.toAssetId ? currentAssetIds.has(tx.toAssetId) : false;
    const srcAsset = assetById.get(tx.assetUsedId);
    const dstAsset = tx.toAssetId ? assetById.get(tx.toAssetId) : undefined;

    if (tx.type === 'Income' && srcIsCurrent) {
      opCf = opCf.plus(tx.amount);
    } else if ((tx.type === 'Expense' || tx.type === 'Equity') && srcIsCurrent) {
      opCf = opCf.minus(tx.amount);
    } else if (tx.type === 'Transfer') {
      if (!srcIsCurrent && dstIsCurrent) {
        // Transfer from Non-Current asset into Current cash
        if (srcAsset?.liquidityTier === 'Investment_Asset') {
          netInvestTransfersOut = netInvestTransfersOut.minus(tx.amount);
        } else {
          fixedLiquidationIn = fixedLiquidationIn.plus(tx.amount);
        }
      } else if (srcIsCurrent && !dstIsCurrent) {
        // Transfer from Current cash into Non-Current asset (or broken transfer)
        if (dstAsset?.liquidityTier === 'Investment_Asset') {
          netInvestTransfersOut = netInvestTransfersOut.plus(tx.amount);
        } else {
          fixedLiquidationIn = fixedLiquidationIn.minus(tx.amount);
        }
      }
    }
  }

  const netOperatingCashFlow = round2(opCf);
  const fixedAssetLiquidationInflows = round2(fixedLiquidationIn);
  const netInvestmentAccountTransfers = round2(netInvestTransfersOut);
  const calculatedEndingLiquid = round2(
    D(openingCurrentCashBalance)
      .plus(netOperatingCashFlow)
      .plus(fixedAssetLiquidationInflows)
      .minus(netInvestmentAccountTransfers),
  );
  const reconciliationVariance = round2(D(actualEqtyLiquidTotal).minus(calculatedEndingLiquid));

  const reconciliationBridge: CashFlowReconciliationBridge = {
    openingCurrentCashBalance,
    netOperatingCashFlow,
    fixedAssetLiquidationInflows,
    netInvestmentAccountTransfers,
    calculatedEndingLiquid,
    actualBalanceSheetLiquid: actualEqtyLiquidTotal,
    reconciliationVariance,
    isReconciled: Math.abs(reconciliationVariance) < 0.01,
  };

  // Category Inflow vs Outflow Anatomy
  const totalExpensesAll = round2(
    derivedTransactions
      .filter((t) => t.type === 'Expense')
      .reduce((a, t) => a.plus(t.amount), D(0)),
  );
  const catSet = new Set<string>(categories.map((c) => c.name));
  for (const t of derivedTransactions) {
    if (t.category) catSet.add(t.category);
  }
  const categoryAnatomy: CategoryFlowRow[] = Array.from(catSet).map((cat) => {
    const inflow = round2(
      derivedTransactions
        .filter((t) => t.type === 'Income' && t.category === cat)
        .reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const outflow = round2(
      derivedTransactions
        .filter((t) => t.type === 'Expense' && t.category === cat)
        .reduce((a, t) => a.plus(t.amount), D(0)),
    );
    const isCirc = circulationCats.has(cat.toLowerCase());
    return {
      category: cat,
      inflow,
      outflow,
      netImpact: round2(D(inflow).minus(outflow)),
      shareOfExpensesPct: totalExpensesAll > 0 ? round4(dDiv(outflow, totalExpensesAll, 0)) : 0,
      natureAr: isCirc
        ? '🔄 تدوير وسلف مشتركة'
        : inflow > outflow
          ? '🟢 مولد نقدية صافي'
          : '💸 مركز تكلفة واستهلاك',
    };
  });

  // Income Gap Engine (Current month + configurable Milestones + Goal-driven Strategic Horizon)
  const currMonthIn = round2(
    derivedTransactions
      .filter(
        (t) =>
          t.type === 'Income' &&
          !circulationCats.has(t.category.toLowerCase()) &&
          t.transDate >= budgetMonthStart &&
          t.transDate <= budgetMonthEnd,
      )
      .reduce((a, t) => a.plus(t.amount), D(0)),
  );

  const firstMilestoneTarget = incomeMilestones[0]?.targetMonthlyIncome ?? 18_000;
  const incomeGaps: IncomeGapRow[] = [
    {
      id: 'current-month',
      label: 'الدخل التشغيلي للشهر الجاري',
      currentIncome: currMonthIn,
      targetIncome: firstMilestoneTarget,
      monthlyGap: dMax0(D(firstMilestoneTarget).minus(currMonthIn)),
      coveragePct:
        firstMilestoneTarget > 0 ? round4(dDiv(currMonthIn, firstMilestoneTarget, 0)) : 0,
      statusOrStrategyAr:
        currMonthIn >= firstMilestoneTarget
          ? '✅ هدف الشهر محقق'
          : currMonthIn >= firstMilestoneTarget * 0.75
            ? '⚠️ قريب — أغلق الفجوة'
            : '🚨 فجوة عالية — كثّف المبيعات',
    },
    ...incomeMilestones.map((ms) => ({
      id: ms.id,
      label: `${ms.title} (${ms.targetYear})`,
      currentIncome: avgCoreMonthlyIncome90d,
      targetIncome: ms.targetMonthlyIncome,
      monthlyGap: dMax0(D(ms.targetMonthlyIncome).minus(avgCoreMonthlyIncome90d)),
      coveragePct:
        ms.targetMonthlyIncome > 0
          ? round4(dDiv(avgCoreMonthlyIncome90d, ms.targetMonthlyIncome, 0))
          : 0,
      statusOrStrategyAr: ms.strategyNote || 'مرحلة نمو استراتيجية',
    })),
  ];

  const topGoalsRemaining = derivedGoals
    .filter((g) => !g.isCompleted && g.status === 'Active' && g.priority <= 3)
    .reduce((a, g) => a.plus(g.remaining), D(0));
  const strategicRequired = round2(
    D(settings.livingBaselineMonthly).plus(
      topGoalsRemaining.div(Math.max(1, settings.strategicHorizonMonths)),
    ),
  );
  incomeGaps.push({
    id: 'strategic-goals-horizon',
    label: `الدخل المطلوب للأهداف الاستراتيجية (أفق ${settings.strategicHorizonMonths} شهراً)`,
    currentIncome: avgCoreMonthlyIncome90d,
    targetIncome: strategicRequired,
    monthlyGap: dMax0(D(strategicRequired).minus(avgCoreMonthlyIncome90d)),
    coveragePct:
      strategicRequired > 0 ? round4(dDiv(avgCoreMonthlyIncome90d, strategicRequired, 0)) : 0,
    statusOrStrategyAr: 'ربط حي مع شلال الأهداف GOAL',
  });

  const totalAllocatedGoals = round2(
    derivedGoals.reduce((a, g) => a.plus(g.allocatedAmount), D(0)),
  );
  const due30DaysNonUrgent = round2(
    derivedLiabilities
      .filter(
        (l) =>
          l.remainingBalance > 0 &&
          l.daysRemaining <= 30 &&
          l.status !== 'Urgent',
      )
      .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
  );
  const activePaidAndAllocatedTotal = round2(
    derivedGoals
      .filter((g) => g.status === 'Active')
      .reduce((a, g) => a.plus(g.paidActual).plus(g.allocatedAmount), D(0)),
  );

  return {
    budgetMonth: budgetMonthStart.slice(0, 7),
    budgets,
    totalBudgetCeiling,
    totalBudgetActual,
    goals: derivedGoals,
    totalFreeCashForGoals: freeCashPool,
    investPool90: investPool,
    networkLiquidity90Invest: round2(D(totalCash).plus(investPool)),
    fundedFromInvestments90: dMax0(D(totalAllocatedGoals).minus(freeCashPool)),
    due30DaysNonUrgent,
    activePaidAndAllocatedTotal,
    unallocatedGoalCash: dMax0(
      derivedGoals.reduce((a, g) => a.minus(g.allocatedAmount), D(freeCashPool)),
    ),
    totalActiveGoalsCost: round2(
      derivedGoals
        .filter((g) => g.status === 'Active')
        .reduce((a, g) => a.plus(g.estimatedCost), D(0)),
    ),
    totalAllocatedGoals,
    forecasts,
    salaryProjection,
    historicalFlow,
    forwardLiquidity,
    reconciliationBridge,
    categoryAnatomy,
    incomeGaps,
    avgCoreMonthlyIncome90d,
    avgCoreMonthlyBurn90d,
  };
}
