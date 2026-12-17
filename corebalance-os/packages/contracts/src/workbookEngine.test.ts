import { describe, expect, it } from 'vitest';
import {
  buildCleanWorkspaceData,
  buildCommercialDemoData,
  computeFullWorkbook,
  runPurchaseDecisionOnWorkbook,
} from './index.js';

describe('CoreBalance OS v5.0 Pure Workbook Engine (100% CoreBalance 4.5.0 Parity)', () => {
  it('evaluates clean factory-reset workspace with zero errors and zero variance', () => {
    const clean = buildCleanWorkspaceData('ws-clean', 'EGP', '2026-12-13');
    const wb = computeFullWorkbook(clean);

    expect(wb.statements.totalPortfolioRow.totalAssets).toBe(0);
    expect(wb.statements.totalPortfolioRow.totalLiabilities).toBe(0);
    expect(wb.statements.totalPortfolioRow.netEquity).toBe(0);
    expect(wb.planning.reconciliationBridge.isReconciled).toBe(true);
    expect(wb.planning.reconciliationBridge.reconciliationVariance).toBe(0);
    expect(wb.dashboard.auditChecks).toHaveLength(26);
    expect(wb.dashboard.auditAlertsCount).toBe(0);
    expect(wb.dashboard.auditHealthScorePct).toBe(100);
  });

  it('computes commercial demo dataset with balanced EQTY, 0.00 cashflow bridge variance, and 26 passing audit checks', () => {
    const demo = buildCommercialDemoData('ws-demo', 'EGP', '2026-12-13');
    const wb = computeFullWorkbook(demo);

    // 1. Balance sheet equilibrium across every entity, holding group, and total portfolio
    for (const row of wb.statements.balanceSheet) {
      expect(Number((row.totalAssets - row.totalLiabilities).toFixed(2))).toBe(row.netEquity);
    }

    // 2. Debt auto-deduction from LOG (8200 - 3200 = 5000 remaining)
    const serverDebt = wb.liabilities.find((l) => l.id === 'liab-01');
    expect(serverDebt?.paidAmount).toBe(3200);
    expect(serverDebt?.remainingBalance).toBe(5000);
    expect(serverDebt?.status).toBe('Partial');

    // 3. Cash flow reconciliation bridge MUST have 0.00 variance
    expect(wb.planning.reconciliationBridge.reconciliationVariance).toBe(0);
    expect(wb.planning.reconciliationBridge.isReconciled).toBe(true);

    // 4. Waterfall goals allocation prioritizes D1 priority-1 goal first
    const g1 = wb.planning.goals.find((g) => g.id === 'goal-01');
    expect(g1?.allocatedAmount).toBe(45000);
    expect(g1?.progressPct).toBe(1);

    // 5. All 26 audit checks pass on demo data
    expect(wb.dashboard.auditChecks).toHaveLength(26);
    expect(wb.dashboard.auditAlertsCount).toBe(0);

    // 6. Purchase Decision Calculator approves safe purchase & rejects deficit purchase
    const okDecision = runPurchaseDecisionOnWorkbook(wb, 'شاشة عمل', 5000, 'ent-studio');
    expect(okDecision.finalVerdict).toBe('approved');

    const deficitDecision = runPurchaseDecisionOnWorkbook(wb, 'مقر إداري', 950000, 'ent-studio');
    expect(deficitDecision.finalVerdict).toBe('rejected_deficit');
  });
});
