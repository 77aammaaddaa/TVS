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

export function getDefaultMarketRates(sysToday = '2026-12-13'): MarketRates {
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
      'CURRENCY:BTCUSD': { price: 73770, source: 'live_feed', updatedAt: sysToday },
      'CURRENCY:QNTUSD': { price: 117.49, source: 'live_feed', updatedAt: sysToday },
      'CURRENCY:BNBUSD': { price: 447.63, source: 'live_feed', updatedAt: sysToday },
      'NASDAQ:NVDA': { price: 145.5, source: 'live_feed', updatedAt: sysToday },
      'NASDAQ:INTC': { price: 55.55, source: 'live_feed', updatedAt: sysToday },
      'NASDAQ:QQQ': { price: 643.33, source: 'live_feed', updatedAt: sysToday },
      'GOLD:24K_EGP': { price: gold24kEgp, source: 'live_feed', updatedAt: sysToday },
      'EGX:SWDY': { price: 114.91, source: 'fallback', updatedAt: sysToday },
      'EGX:TMGH': { price: 88.05, source: 'fallback', updatedAt: sysToday },
      'EGX:JUFO': { price: 22.87, source: 'fallback', updatedAt: sysToday },
    },
    updatedAt: `${sysToday}T12:00:00Z`,
  };
}

/**
 * Pure Reactive Workbook Engine
 * Evaluates all 13 financial domain modules (22 Sheet Tabs + 26 Audit Checks) deterministically.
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
    derivedTransactions,
  });

  // 5. Planning, Budgets, Waterfall Goals & Cash Flow Reconciliation (BUDG + GOAL + FCST + FLOW)
  const planning = computePlanningAndFlow({
    settings,
    entities: rawData.entities,
    categories: rawData.categories,
    computedSveAssets: sveAssets,
    derivedAssets,
    derivedLiabilities,
    derivedTransactions,
    budgetCeilings: rawData.budgetCeilings,
    goals: rawData.goals,
    forecastItems: rawData.forecastItems,
    incomeMilestones: rawData.incomeMilestones,
    actualEqtyLiquidTotal: statements.totalPortfolioRow.liquidTotal,
  });

  // 6. Executive Dashboard, Zakat Guard, Silos, All 26 Live Audit Checks & Headless API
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
  });
}
