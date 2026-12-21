import type { MarketRates, WorkspaceRawData, WealthSnapshotRecord } from '../schemas.js';
import {
  computeDashboardAndAudit,
  evaluatePurchaseDecision,
  type ComputedDashboardAndAudit,
  type PurchaseDecisionResult,
} from './dashboardAndAuditEngine.js';
import {
  computeInvestmentPortfolio,
  type ComputedInvestmentPortfolio,
} from './investmentEngine.js';
import {
  computeLedgerState,
  isEffectiveTx,
  type DerivedAsset,
  type DerivedLiability,
  type DerivedTransaction,
} from './ledgerEngine.js';
import {
  computePlanningAndFlow,
  type ComputedPlanningAndFlow,
} from './planningEngine.js';
import {
  computeFinancialStatements,
  type ComputedFinancialStatements,
} from './statementsEngine.js';
import { computeSVEAsset, type ComputedSVEAsset } from './sveEngine.js';

export interface ComputedWorkbook {
  workspaceId: string;
  settings: WorkspaceRawData['settings'];
  marketRates: MarketRates;
  entityGroups: WorkspaceRawData['entityGroups'];
  entities: WorkspaceRawData['entities'];
  categories: WorkspaceRawData['categories'];
  sveAssets: ComputedSVEAsset[];
  assets: DerivedAsset[];
  transactions: DerivedTransaction[];
  liabilities: DerivedLiability[];
  investments: ComputedInvestmentPortfolio;
  statements: ComputedFinancialStatements;
  planning: ComputedPlanningAndFlow;
  dashboard: ComputedDashboardAndAudit;
  snapshots: WealthSnapshotRecord[];
}

/** Date the built-in reference prices were captured. */
export const DEFAULT_RATES_AS_OF = '2026-12-13';

/**
 * Offline reference prices. They are NOT a market feed: every entry is marked
 * `fallback` and dated, so the audit flags them until the user updates them.
 */
export function getDefaultMarketRates(_sysToday?: string): MarketRates {
  const asOf = DEFAULT_RATES_AS_OF;
  const ref = (price: number) => ({ price, source: 'fallback' as const, updatedAt: asOf });
  const gold24kEgp = 7160;
  return {
    gold24kEgp,
    gold21kEgp: Math.round(gold24kEgp * 0.875),
    gold18kEgp: Math.round(gold24kEgp * 0.75),
    usdEgp: 53.32,
    sarEgp: 14.18,
    aedEgp: 14.52,
    btcUsd: 73770,
    egx30: 51415,
    egx33Shariah: 6331,
    egx100: 24495,
    tickers: {
      'CURRENCY:BTCUSD': ref(73770),
      'CURRENCY:QNTUSD': ref(117.49),
      'CURRENCY:BNBUSD': ref(447.63),
      'NASDAQ:NVDA': ref(145.5),
      'NASDAQ:INTC': ref(55.55),
      'NASDAQ:QQQ': ref(643.33),
      'GOLD:24K_EGP': ref(gold24kEgp),
      'EGX:SWDY': ref(114.91),
      'EGX:TMGH': ref(88.05),
      'EGX:JUFO': ref(22.87),
    },
    updatedAt: `${asOf}T12:00:00Z`,
  };
}

/**
 * Pure Reactive Workbook Engine
 * Evaluates all 13 financial domain modules (22 Sheet Tabs + 29 Audit Checks) deterministically.
 */
export function computeFullWorkbook(
  rawData: WorkspaceRawData,
  marketRates: MarketRates = getDefaultMarketRates(rawData.settings.sysToday),
): ComputedWorkbook {
  const { settings } = rawData;

  // 1. SVE 4.5 Valuations
  const sveAssets = rawData.sveAssets.map((a) =>
    computeSVEAsset(a, settings.sysToday, settings.staleAuditDays),
  );

  // 2. Derived Ledger (ASST + LOG + DEBT)
  const { derivedAssets, derivedTransactions, derivedLiabilities } = computeLedgerState({
    entities: rawData.entities,
    categories: rawData.categories,
    computedSveAssets: sveAssets,
    transactions: rawData.transactions,
    liabilities: rawData.liabilities,
    sysToday: settings.sysToday,
    urgentDebtDays: settings.urgentDebtDays,
  });

  // Flows (P&L, budgets, goals, forecasts) ignore reversed pairs
  const flowTransactions = derivedTransactions.filter(isEffectiveTx);

  // 3. Investments (INVST + INVLOG)
  const investments = computeInvestmentPortfolio({
    holdings: rawData.investmentHoldings,
    orders: rawData.investmentOrders,
    derivedAssets,
    marketRates,
    sysToday: settings.sysToday,
    stalePriceDays: settings.stalePriceDays,
  });

  // 4. Multi-Entity Financial Statements (EQTY + PNL)
  const statements = computeFinancialStatements({
    entities: rawData.entities,
    entityGroups: rawData.entityGroups,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions: flowTransactions,
    categories: rawData.categories,
  });

  // 5. Planning, Budgets, Waterfall Goals & Cash Flow Reconciliation (BUDG + GOAL + FCST + FLOW)
  const planning = computePlanningAndFlow({
    settings,
    entities: rawData.entities,
    categories: rawData.categories,
    computedSveAssets: sveAssets,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions: flowTransactions,
    budgetCeilings: rawData.budgetCeilings,
    goals: rawData.goals,
    forecastItems: rawData.forecastItems,
    incomeMilestones: rawData.incomeMilestones,
    actualEqtyLiquidTotal: statements.totalPortfolioRow.liquidTotal,
  });

  // 6. Executive Dashboard, Zakat Guard, Silos, All 29 Live Audit Checks & Headless API
  const dashboard = computeDashboardAndAudit({
    settings,
    entities: rawData.entities,
    entityGroups: rawData.entityGroups,
    categories: rawData.categories,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions,
    investments,
    statements,
    planning,
    marketRates,
  });

  return {
    workspaceId: rawData.workspaceId,
    settings,
    marketRates,
    entityGroups: rawData.entityGroups,
    entities: rawData.entities,
    categories: rawData.categories,
    sveAssets,
    assets: derivedAssets,
    transactions: derivedTransactions,
    liabilities: derivedLiabilities,
    investments,
    statements,
    planning,
    dashboard,
    snapshots: rawData.snapshots,
  };
}

export function runPurchaseDecisionOnWorkbook(
  workbook: ComputedWorkbook,
  itemName: string,
  costAmount: number,
  targetScopeId: string,
): PurchaseDecisionResult {
  return evaluatePurchaseDecision({
    itemName,
    costAmount,
    targetScopeId,
    sysToday: workbook.settings.sysToday,
    entities: workbook.entities,
    entityGroups: workbook.entityGroups,
    derivedAssets: workbook.assets,
    derivedLiabilities: workbook.liabilities,
    derivedTransactions: workbook.transactions,
    categories: workbook.categories,
    reserve30Days: workbook.settings.reserve30DayObligations ?? true,
    unallocatedGoalCash: workbook.planning.unallocatedGoalCash,
  });
}
