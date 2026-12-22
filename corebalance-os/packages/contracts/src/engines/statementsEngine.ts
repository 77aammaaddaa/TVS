import { D, dDiv, round2, round4 } from '../money.js';
import type { CategoryDef, EntityGroup, FinancialEntity } from '../schemas.js';
import type {
  DerivedAsset,
  DerivedLiability,
  DerivedTransaction,
} from './ledgerEngine.js';

export interface BalanceSheetRow {
  scopeId: string;
  scopeKind: 'entity' | 'group' | 'total';
  scopeName: string;
  entityType: 'Personal' | 'Business' | 'Group' | 'Portfolio';
  cashAndBanks: number;
  receivables: number;
  currentAssets: number;
  hardware: number;
  digitalIp: number;
  investAndKnowledge: number;
  liquidTotal: number;
  ipAndKnowledgeTotal: number;
  totalAssets: number;
  totalLiabilities: number;
  shortTermLiabilities90d: number;
  netEquity: number;
  workingCapital: number;
  quickRatio: number | null;
  cashPct: number;
  receivablesPct: number;
  investPct: number;
  digitalPct: number;
  hardwarePct: number;
  debtRatio: number;
  equityRatio: number;
  financialHealthBadgeAr: string;
  financialHealthSeverity: 'safe' | 'strong' | 'moderate' | 'critical';
}

export interface PnlRow {
  scopeId: string;
  scopeKind: 'entity' | 'group' | 'total';
  scopeName: string;
  revenues: number;
  expenses: number;
  netProfit: number;
  systemIncome: number;
  systemIncomePct: number;
}

export interface ExecutiveWealthBenchmarkRow {
  code: string;
  metricAr: string;
  actualValue: number | null;
  actualFormatted: string;
  targetBenchmark: string;
  status: 'strong' | 'moderate' | 'critical';
  statusBadgeAr: string;
}

export interface ComputedFinancialStatements {
  balanceSheet: BalanceSheetRow[];
  pnl: PnlRow[];
  totalPortfolioRow: BalanceSheetRow;
  totalPnlRow: PnlRow;
  executiveBenchmarks: ExecutiveWealthBenchmarkRow[];
}

/**
 * Multi-Entity & Holding Group Balance Sheet (EQTY) + Income Statement (PNL)
 * Supports arbitrary N entities and M holding groups dynamically (zero hardcoded 3-entity limit).
 */
export function computeFinancialStatements(params: {
  entities: FinancialEntity[];
  entityGroups: EntityGroup[];
  derivedAssets: DerivedAsset[];
  derivedLiabilities: DerivedLiability[];
  derivedTransactions: DerivedTransaction[];
  categories: CategoryDef[];
}): ComputedFinancialStatements {
  const { entities, entityGroups, derivedAssets, derivedLiabilities, derivedTransactions } = params;

  // Sheet PNL excludes pass-through money ("Relation") from revenue and expense
  const circulation = new Set(
    params.categories.filter((c) => c.isCirculationPassThrough).map((c) => c.name.toLowerCase()),
  );
  const pnlTransactions = derivedTransactions.filter(
    (t) => !circulation.has(t.category.toLowerCase()),
  );

  function buildBalanceRow(
    scopeId: string,
    scopeKind: 'entity' | 'group' | 'total',
    scopeName: string,
    entityType: BalanceSheetRow['entityType'],
    memberEntityIds: Set<string> | null,
  ): BalanceSheetRow {
    const assets = memberEntityIds
      ? derivedAssets.filter((a) => memberEntityIds.has(a.entityId))
      : derivedAssets;
    const liabs = memberEntityIds
      ? derivedLiabilities.filter((l) => memberEntityIds.has(l.entityId))
      : derivedLiabilities;

    const sumWhere = (pred: (a: DerivedAsset) => boolean) =>
      round2(assets.filter(pred).reduce((acc, a) => acc.plus(a.currentValue), D(0)));

    const cashAndBanks = sumWhere((a) => a.liquidityTier === 'Cash');
    const receivables = sumWhere(
      (a) => a.valuationMethod === 'Liquid' && a.liquidType === 'Receivable',
    );
    const currentAssets = round2(D(cashAndBanks).plus(receivables));
    const hardware = sumWhere((a) => a.valuationMethod === 'Hardware');
    const digitalIp = sumWhere((a) => a.valuationMethod === 'Digital');
    const investAndKnowledge = sumWhere(
      (a) =>
        a.valuationMethod === 'Knowledge' ||
        a.valuationMethod === 'Audience' ||
        a.liquidityTier === 'Investment_Asset',
    );

    const liquidTotal = sumWhere((a) => a.valuationMethod === 'Liquid');
    const ipAndKnowledgeTotal = sumWhere(
      (a) =>
        a.valuationMethod === 'Digital' ||
        a.valuationMethod === 'Knowledge' ||
        a.valuationMethod === 'Audience',
    );
    const totalAssets = round2(assets.reduce((acc, a) => acc.plus(a.currentValue), D(0)));

    // Off-balance-sheet Commitments excluded per EQTY!C1 rule (<>Commitment)
    const totalLiabilities = round2(
      liabs
        .filter((l) => l.liabilType !== 'Commitment')
        .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
    );
    // ERR-23 (EQTY!L10:L15): Quick Ratio uses 90-day short-term liabilities only
    const shortTermLiabilities90d = round2(
      liabs
        .filter(
          (l) =>
            l.liabilType !== 'Commitment' &&
            l.remainingBalance > 0 &&
            l.daysRemaining <= 90,
        )
        .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
    );

    const netEquity = round2(D(totalAssets).minus(totalLiabilities));
    const workingCapital = round2(D(currentAssets).minus(totalLiabilities));
    const quickRatio =
      shortTermLiabilities90d > 0 ? round4(dDiv(cashAndBanks, shortTermLiabilities90d, 0)) : null;

    const debtRatio =
      totalAssets === 0
        ? totalLiabilities > 0
          ? 1
          : 0
        : round4(dDiv(totalLiabilities, totalAssets, 0));
    const equityRatio = totalAssets !== 0 ? round4(dDiv(netEquity, totalAssets, 0)) : 0;

    let financialHealthBadgeAr = '✅ ملاءة قوية (<40%)';
    let financialHealthSeverity: BalanceSheetRow['financialHealthSeverity'] = 'strong';
    if (netEquity < 0) {
      financialHealthBadgeAr = '🚨 عسر مالي (ملكية سالبة)';
      financialHealthSeverity = 'critical';
    } else if (totalLiabilities === 0) {
      financialHealthBadgeAr = '🟢 أمان تام (بلا ديون)';
      financialHealthSeverity = 'safe';
    } else if (debtRatio > 0.7) {
      financialHealthBadgeAr = '🚨 رفع مالي حرج (>70%)';
      financialHealthSeverity = 'critical';
    } else if (debtRatio > 0.4) {
      financialHealthBadgeAr = '⚠️ رفع مالي متوسط';
      financialHealthSeverity = 'moderate';
    }

    return {
      scopeId,
      scopeKind,
      scopeName,
      entityType,
      cashAndBanks,
      receivables,
      currentAssets,
      hardware,
      digitalIp,
      investAndKnowledge,
      liquidTotal,
      ipAndKnowledgeTotal,
      totalAssets,
      totalLiabilities,
      shortTermLiabilities90d,
      netEquity,
      workingCapital,
      quickRatio,
      cashPct: totalAssets > 0 ? round4(dDiv(cashAndBanks, totalAssets, 0)) : 0,
      receivablesPct: totalAssets > 0 ? round4(dDiv(receivables, totalAssets, 0)) : 0,
      investPct: totalAssets > 0 ? round4(dDiv(investAndKnowledge, totalAssets, 0)) : 0,
      digitalPct: totalAssets > 0 ? round4(dDiv(digitalIp, totalAssets, 0)) : 0,
      hardwarePct: totalAssets > 0 ? round4(dDiv(hardware, totalAssets, 0)) : 0,
      debtRatio,
      equityRatio,
      financialHealthBadgeAr,
      financialHealthSeverity,
    };
  }

  function buildPnlRow(
    scopeId: string,
    scopeKind: 'entity' | 'group' | 'total',
    scopeName: string,
    memberEntityIds: Set<string> | null,
  ): PnlRow {
    const txs = memberEntityIds
      ? pnlTransactions.filter((t) => memberEntityIds.has(t.resolvedEntityId))
      : pnlTransactions;

    const revenues = round2(
      txs.filter((t) => t.type === 'Income').reduce((acc, t) => acc.plus(t.amount), D(0)),
    );
    const expenses = round2(
      txs.filter((t) => t.type === 'Expense').reduce((acc, t) => acc.plus(t.amount), D(0)),
    );
    const systemIncome = round2(
      txs
        .filter((t) => t.type === 'Income' && t.incomeNature === 'System')
        .reduce((acc, t) => acc.plus(t.amount), D(0)),
    );

    return {
      scopeId,
      scopeKind,
      scopeName,
      revenues,
      expenses,
      netProfit: round2(D(revenues).minus(expenses)),
      systemIncome,
      systemIncomePct: revenues > 0 ? round4(dDiv(systemIncome, revenues, 0)) : 0,
    };
  }

  const balanceSheet: BalanceSheetRow[] = [];
  const pnl: PnlRow[] = [];

  for (const ent of entities) {
    const set = new Set([ent.id]);
    balanceSheet.push(buildBalanceRow(ent.id, 'entity', ent.name, ent.entityType, set));
    pnl.push(buildPnlRow(ent.id, 'entity', ent.name, set));
  }

  for (const grp of entityGroups) {
    const groupMembers = new Set(entities.filter((e) => e.groupId === grp.id).map((e) => e.id));
    balanceSheet.push(buildBalanceRow(grp.id, 'group', grp.name, 'Group', groupMembers));
    pnl.push(buildPnlRow(grp.id, 'group', grp.name, groupMembers));
  }

  const totalPortfolioRow = buildBalanceRow(
    'TOTAL_PORTFOLIO',
    'total',
    'Total Portfolio',
    'Portfolio',
    null,
  );
  const totalPnlRow = buildPnlRow('TOTAL_PORTFOLIO', 'total', 'Total Portfolio', null);

  balanceSheet.push(totalPortfolioRow);
  pnl.push(totalPnlRow);

  // Executive Wealth Benchmarks (EQTY!A36:D42)
  const investAndIpPct = round4(
    D(totalPortfolioRow.investPct).plus(totalPortfolioRow.digitalPct),
  );
  const executiveBenchmarks: ExecutiveWealthBenchmarkRow[] = [
    {
      code: 'CASH_PCT',
      metricAr: 'نسبة السيولة النقدية (Cash %)',
      actualValue: totalPortfolioRow.cashPct,
      actualFormatted: `${(totalPortfolioRow.cashPct * 100).toFixed(1)}%`,
      targetBenchmark: '15% – 30%',
      status:
        totalPortfolioRow.cashPct >= 0.15
          ? 'strong'
          : totalPortfolioRow.cashPct >= 0.08
            ? 'moderate'
            : 'critical',
      statusBadgeAr:
        totalPortfolioRow.cashPct >= 0.15
          ? '✅ سيولة متوازنة'
          : totalPortfolioRow.cashPct >= 0.08
            ? '⚠️ سيولة محدودة'
            : '🚨 سيولة منخفضة',
    },
    {
      code: 'DEBT_RATIO',
      metricAr: 'نسبة المديونية إلى الأصول (Debt Ratio)',
      actualValue: totalPortfolioRow.debtRatio,
      actualFormatted: `${(totalPortfolioRow.debtRatio * 100).toFixed(1)}%`,
      targetBenchmark: '< 40%',
      status:
        totalPortfolioRow.debtRatio <= 0.4
          ? 'strong'
          : totalPortfolioRow.debtRatio <= 0.7
            ? 'moderate'
            : 'critical',
      statusBadgeAr:
        totalPortfolioRow.debtRatio === 0
          ? '🟢 بلا ديون'
          : totalPortfolioRow.debtRatio <= 0.4
            ? '✅ ضمن النطاق الآمن'
            : totalPortfolioRow.debtRatio <= 0.7
              ? '⚠️ رفع مالي متوسط'
              : '🚨 مديونية حرجة',
    },
    {
      code: 'EQUITY_RATIO',
      metricAr: 'نسبة حقوق الملكية الصافية (Equity Ratio)',
      actualValue: totalPortfolioRow.equityRatio,
      actualFormatted: `${(totalPortfolioRow.equityRatio * 100).toFixed(1)}%`,
      targetBenchmark: '≥ 60%',
      status:
        totalPortfolioRow.equityRatio >= 0.6
          ? 'strong'
          : totalPortfolioRow.equityRatio >= 0.3
            ? 'moderate'
            : 'critical',
      statusBadgeAr:
        totalPortfolioRow.equityRatio >= 0.6
          ? '✅ ملاءة ملكية قوية'
          : totalPortfolioRow.equityRatio >= 0.3
            ? '⚠️ ملاءة متوسطة'
            : '🚨 ملكية ضعيفة',
    },
    {
      code: 'QUICK_RATIO_90D',
      metricAr: 'نسبة السيولة السريعة — التزامات 90 يوم (Quick Ratio)',
      actualValue: totalPortfolioRow.quickRatio,
      actualFormatted:
        totalPortfolioRow.quickRatio === null ? '— (لا التزامات 90 يوم)' : `${totalPortfolioRow.quickRatio.toFixed(2)}x`,
      targetBenchmark: '≥ 1.50x',
      status:
        totalPortfolioRow.quickRatio === null || totalPortfolioRow.quickRatio >= 1.5
          ? 'strong'
          : totalPortfolioRow.quickRatio >= 1
            ? 'moderate'
            : 'critical',
      statusBadgeAr:
        totalPortfolioRow.quickRatio === null
          ? '🟢 لا التزامات قصيرة الأجل'
          : totalPortfolioRow.quickRatio >= 1.5
            ? '✅ تغطية فورية ممتازة'
            : totalPortfolioRow.quickRatio >= 1
              ? '⚠️ تغطية كافية بالكاد'
              : '🚨 عجز تغطية 90 يوم',
    },
    {
      code: 'WORKING_CAPITAL',
      metricAr: 'رأس المال العامل (Working Capital)',
      actualValue: totalPortfolioRow.workingCapital,
      actualFormatted: totalPortfolioRow.workingCapital.toLocaleString('en-US'),
      targetBenchmark: '> 0',
      status: totalPortfolioRow.workingCapital >= 0 ? 'strong' : 'critical',
      statusBadgeAr:
        totalPortfolioRow.workingCapital >= 0
          ? '✅ رأس مال عامل موجب'
          : '🚨 رأس مال عامل سالب',
    },
    {
      code: 'INVEST_IP_PCT',
      metricAr: 'حصة الأصول الاستثمارية والملكية الرقمية (Invest + IP %)',
      actualValue: investAndIpPct,
      actualFormatted: `${(investAndIpPct * 100).toFixed(1)}%`,
      targetBenchmark: '≥ 35%',
      status: investAndIpPct >= 0.35 ? 'strong' : investAndIpPct >= 0.15 ? 'moderate' : 'critical',
      statusBadgeAr:
        investAndIpPct >= 0.35
          ? '✅ نمو أصول منتجة قوي'
          : investAndIpPct >= 0.15
            ? '⚠️ متوسط — وسّع الأصول المنتجة'
            : '🚨 تركّز منخفض في الأصول المنتجة',
    },
  ];

  return {
    balanceSheet,
    pnl,
    totalPortfolioRow,
    totalPnlRow,
    executiveBenchmarks,
  };
}
