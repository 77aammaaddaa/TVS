import { describe, expect, it } from 'vitest';
import {
  buildCleanWorkspaceData,
  computeFullWorkbook,
  getDefaultMarketRates,
  runPurchaseDecisionOnWorkbook,
  type WorkspaceRawData,
} from './index.js';

/**
 * Regression tests for parity with the CoreBalance 4.5.0 Google Sheet formulas.
 * All names and amounts are synthetic.
 */
const TODAY = '2026-12-13';

type Asset = WorkspaceRawData['sveAssets'][number];
type Tx = WorkspaceRawData['transactions'][number];

function base(): WorkspaceRawData {
  const raw = buildCleanWorkspaceData('ws-parity', 'EGP', TODAY);
  raw.categories.push({
    id: 'cat-circ',
    name: 'PassThrough',
    kind: 'Both',
    isCirculationPassThrough: true,
    isCharity: false,
    isSystemIncome: false,
  });
  return raw;
}

function asset(raw: WorkspaceRawData, id: string, patch: Partial<Asset> = {}): Asset {
  const rec: Asset = {
    id,
    code: id.toUpperCase(),
    name: id,
    entityId: raw.entities[0]!.id,
    valuationMethod: 'Liquid',
    liquidType: 'Cash',
    liquidityTierOverride: null,
    subType: 'Cash_Wallet',
    historicalCost: 0,
    replacementCost: 0,
    docScore: 0,
    transferScore: 0,
    autoScore: 0,
    incomeScore: 0,
    conditionScore: 5,
    acquisitionDate: '2026-01-01',
    lastAuditDate: TODAY,
    assetState: 'Active',
    ifrsLevel: 'L1',
    certaintyPct: 0.85,
    expectedCollectionDate: null,
    note: '',
    ...patch,
  };
  raw.sveAssets.push(rec);
  return rec;
}

let txSeq = 0;
function tx(raw: WorkspaceRawData, patch: Partial<Tx> & Pick<Tx, 'assetUsedId' | 'type' | 'amount'>): Tx {
  txSeq += 1;
  const rec: Tx = {
    id: `tx-${txSeq}`,
    code: `T${String(txSeq).padStart(4, '0')}`,
    toAssetId: null,
    transDate: '2026-12-01',
    category: 'Home',
    liabilityId: null,
    goalId: null,
    beneficiaryEntityId: null,
    note: '',
    attachmentUrl: null,
    idempotencyKey: null,
    reversalOfTxId: null,
    reversedByTxId: null,
    source: 'web',
    createdAt: '2026-12-01T00:00:00Z',
    ...patch,
  };
  raw.transactions.push(rec);
  return rec;
}

function goal(raw: WorkspaceRawData, id: string, patch: Partial<WorkspaceRawData['goals'][number]>) {
  raw.goals.push({
    id,
    code: id.toUpperCase(),
    name: id,
    estimatedCost: 1000,
    targetDate: '2027-06-01',
    priority: 2,
    fundingPool: 'Free_Cash',
    linkedAssetId: null,
    status: 'Active',
    dominoTier: 'D1',
    entityId: raw.entities[0]!.id,
    note: '',
    ...patch,
  } as WorkspaceRawData['goals'][number]);
}

function debt(raw: WorkspaceRawData, id: string, amount: number, dueDate: string) {
  raw.liabilities.push({
    id,
    code: id.toUpperCase(),
    creditor: id,
    amount,
    dueDate,
    entityId: raw.entities[0]!.id,
    liabilType: 'Debt',
    note: '',
  });
}

describe('Reversals cancel the original everywhere (not only the asset balance)', () => {
  function reversedPayment() {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    debt(raw, 'loan', 3000, '2027-06-01');
    const orig = tx(raw, { assetUsedId: 'cash', type: 'Expense', amount: 3000, liabilityId: 'loan' });
    const rev = tx(raw, { assetUsedId: 'cash', type: 'Income', amount: 3000 });
    rev.reversalOfTxId = orig.id;
    orig.reversedByTxId = rev.id;
    return computeFullWorkbook(raw);
  }

  it('re-opens the liability', () => {
    const loan = reversedPayment().liabilities[0]!;
    expect(loan.paidAmount).toBe(0);
    expect(loan.remainingBalance).toBe(3000);
    expect(loan.status).not.toBe('Paid');
  });

  it('leaves no revenue, expense or budget spend behind, and keeps both rows visible', () => {
    const wb = reversedPayment();
    expect(wb.statements.totalPnlRow.revenues).toBe(0);
    expect(wb.statements.totalPnlRow.expenses).toBe(0);
    expect(wb.planning.totalBudgetActual).toBe(0);
    expect(wb.transactions).toHaveLength(2);
    expect(wb.assets[0]!.currentValue).toBe(10000);
  });
});

describe('Circulation (pass-through) money is excluded like the sheet "Relation" category', () => {
  function withCirculation() {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    tx(raw, { assetUsedId: 'cash', type: 'Income', amount: 5000, category: 'PassThrough' });
    tx(raw, { assetUsedId: 'cash', type: 'Expense', amount: 5000, category: 'PassThrough' });
    tx(raw, { assetUsedId: 'cash', type: 'Expense', amount: 900, category: 'Home' });
    return computeFullWorkbook(raw);
  }

  it('income statement', () => {
    const pnl = withCirculation().statements.totalPnlRow;
    expect(pnl.revenues).toBe(0);
    expect(pnl.expenses).toBe(900);
  });

  it('runway, emergency silos and purchase calculator burn', () => {
    const wb = withCirculation();
    // burn = 900 / 3 = 300; cash = 9100
    expect(wb.dashboard.runwayMonths).toBeCloseTo(30.33, 2);
    expect(wb.dashboard.emergencySilos[0]!.targetAmount).toBe(900);
    expect(runPurchaseDecisionOnWorkbook(wb, 'x', 100, 'TOTAL_PORTFOLIO').monthlyBurn90d).toBe(300);
  });
});

describe('30-day obligations are reserved before money is called free', () => {
  function withUpcomingDebt() {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    debt(raw, 'soon', 4000, '2027-01-05'); // 23 days: not urgent, but inside 30
    goal(raw, 'g1', { estimatedCost: 9000 });
    return computeFullWorkbook(raw);
  }

  it('dashboard free cash, goals and purchase calculator all subtract them', () => {
    const wb = withUpcomingDebt();
    expect(wb.dashboard.freeCashAvailable).toBe(6000);
    expect(wb.planning.goals[0]!.allocatedAmount).toBe(6000);
    const d = runPurchaseDecisionOnWorkbook(wb, 'x', 7000, 'TOTAL_PORTFOLIO');
    expect(d.finalVerdict).toBe('rejected_deficit');
  });

  it('purchase calculator warns when the money is already allocated to goals', () => {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    goal(raw, 'g1', { estimatedCost: 8000 });
    const d = runPurchaseDecisionOnWorkbook(computeFullWorkbook(raw), 'x', 5000, 'TOTAL_PORTFOLIO');
    expect(d.finalVerdict).toBe('goal_funds_warning');
  });
});

describe('Goal waterfall (sheet GOAL!G3)', () => {
  it('a goal is complete only when fully paid, not at 75%', () => {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    goal(raw, 'g1', { estimatedCost: 1000 });
    tx(raw, { assetUsedId: 'cash', type: 'Expense', amount: 800, goalId: 'g1' });
    const g = computeFullWorkbook(raw).planning.goals[0]!;
    expect(g.isCompleted).toBe(false);
    expect(g.allocatedAmount).toBe(200);
  });

  it('does not count a linked cash account twice', () => {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 1000 });
    goal(raw, 'g1', { estimatedCost: 5000, fundingPool: 'Linked_Asset', linkedAssetId: 'cash' });
    expect(computeFullWorkbook(raw).planning.goals[0]!.allocatedAmount).toBe(1000);
  });

  it('never allocates the same investment money to two goals', () => {
    const raw = base();
    asset(raw, 'broker', {
      historicalCost: 10000,
      valuationMethod: 'Investment',
      liquidType: 'Investment',
    });
    goal(raw, 'g1', { estimatedCost: 9000, fundingPool: 'Combined_90_Invest', priority: 1 });
    goal(raw, 'g2', { estimatedCost: 9000, fundingPool: 'Combined_90_Invest', priority: 2 });
    const goals = computeFullWorkbook(raw).planning.goals;
    expect(goals.reduce((a, g) => a + g.allocatedAmount, 0)).toBe(9000);
  });
});

describe('Receivable forecast', () => {
  it('keeps the outstanding balance of a loan that was funded by a transfer', () => {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 10000 });
    asset(raw, 'friend', { liquidType: 'Receivable' });
    tx(raw, { assetUsedId: 'cash', toAssetId: 'friend', type: 'Transfer', amount: 5000, category: '' });
    tx(raw, { assetUsedId: 'friend', toAssetId: 'cash', type: 'Transfer', amount: 2000, category: '' });
    const f = computeFullWorkbook(raw).planning.forecasts[0]!;
    expect(f.realizedAmount).toBe(2000);
    expect(f.remainingAmount).toBe(3000);
  });

  it('defaults the expected date to today + 30 days', () => {
    const raw = base();
    asset(raw, 'friend', { liquidType: 'Receivable', historicalCost: 500 });
    expect(computeFullWorkbook(raw).planning.forecasts[0]!.expectedDate).toBe('2027-01-12');
  });
});

describe('Investments', () => {
  it('a sale without an explicit cost uses average cost', () => {
    const raw = base();
    asset(raw, 'broker', { valuationMethod: 'Investment', liquidType: 'Investment' });
    raw.investmentHoldings.push({
      id: 'h1',
      code: 'INV-01',
      platform: 'Broker',
      linkedAssetId: 'broker',
      ticker: 'TEST:ABC',
      name: 'ABC',
      assetClass: 'EGX_Stock',
      currency: 'EGP',
      manualPrice: 20,
      lastPricedDate: TODAY,
      priceSource: 'manual',
      shariahNote: '',
      status: 'Active',
    });
    const order = { holdingId: 'h1', fee: 0, currency: 'EGP' as const, idempotencyKey: null, note: '' };
    raw.investmentOrders.push(
      { ...order, id: 'o1', orderDate: '2026-11-01', orderType: 'Buy', quantity: 10, unitPrice: 10, amountBaseEgp: 100, costBasisSoldEgp: 0 },
      { ...order, id: 'o2', orderDate: '2026-12-01', orderType: 'Sell', quantity: 5, unitPrice: 30, amountBaseEgp: 150, costBasisSoldEgp: 0 },
    );
    const inv = computeFullWorkbook(raw).investments;
    expect(inv.holdings[0]!.netQuantity).toBe(5);
    expect(inv.holdings[0]!.costBasisEgp).toBe(50);
    expect(inv.realizedPnlEgp).toBe(100);
  });

  it('built-in prices are reported as fallback, never as live', () => {
    const rates = getDefaultMarketRates('2030-01-01');
    expect(Object.values(rates.tickers).every((t) => t.source === 'fallback')).toBe(true);
    expect(Object.values(rates.tickers).every((t) => t.updatedAt === '2026-12-13')).toBe(true);
  });
});

describe('Audit checks 27-29 from the sheet', () => {
  it('flags undefined categories, unclassified liquid accounts and duplicate codes', () => {
    const raw = base();
    asset(raw, 'cash', { historicalCost: 100 });
    asset(raw, 'odd', { code: 'CASH', liquidType: 'Asset_Hardware' });
    tx(raw, { assetUsedId: 'cash', type: 'Expense', amount: 1, category: 'NotInSettings' });
    const checks = computeFullWorkbook(raw).dashboard.auditChecks;
    expect(checks).toHaveLength(29);
    const metric = (n: number) => checks.find((c) => c.checkNumber === n)!.metricValue;
    expect(metric(27)).toBe(1);
    expect(metric(28)).toBe(1);
    expect(metric(29)).toBe(1);
  });
});
