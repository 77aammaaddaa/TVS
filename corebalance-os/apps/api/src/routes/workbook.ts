import { Router } from 'express';
import { z } from 'zod';
import {
  BudgetCeilingInputSchema,
  CategoryDefInputSchema,
  EntityGroupInputSchema,
  FinancialEntityInputSchema,
  FinancialGoalInputSchema,
  ForecastItemInputSchema,
  IncomeMilestoneInputSchema,
  InvestmentHoldingInputSchema,
  InvestmentOrderInputSchema,
  LedgerTransactionInputSchema,
  LiabilityInputSchema,
  PurchaseDecisionQuerySchema,
  runPurchaseDecisionOnWorkbook,
  SVEAssetInputSchema,
  WorkspaceSettingsSchema,
} from '@corebalance/contracts';
import {
  authenticate,
  requireModule,
  requirePasswordChanged,
  requirePermission,
  requireWorkspace,
} from '../middleware/auth.js';
import { platformStore } from '../services/platformStore.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Errors } from '../utils/errors.js';

export const workbookRouter = Router();

const tenantBase = [authenticate, requirePasswordChanged, requireWorkspace] as const;

// Full Computed 13-Module Workbook State
workbookRouter.get(
  '/',
  ...tenantBase,
  requirePermission('workspace.read'),
  asyncHandler(async (req, res) => {
    const wb = await platformStore.getComputedWorkbook(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    res.json({ ok: true, data: wb, requestId: req.requestId });
  }),
);

// Purchase Decision Calculator (DASH)
workbookRouter.post(
  '/decision',
  ...tenantBase,
  requireModule('executive_dash'),
  requirePermission('workspace.read'),
  asyncHandler(async (req, res) => {
    const q = PurchaseDecisionQuerySchema.parse(req.body);
    const wb = await platformStore.getComputedWorkbook(
      req.accessToken!,
      req.activeWorkspace!.id,
      req.requestMeta,
    );
    const decision = runPurchaseDecisionOnWorkbook(
      wb,
      q.itemName,
      q.costAmount,
      q.targetScopeId,
    );
    res.json({ ok: true, data: decision, requestId: req.requestId });
  }),
);

// Settings (SET)
workbookRouter.patch(
  '/settings',
  ...tenantBase,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const patch = WorkspaceSettingsSchema.partial().parse(req.body);
    const updated = await platformStore.updateSettings(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      patch,
      req.requestMeta,
    );
    res.json({ ok: true, data: updated, requestId: req.requestId });
  }),
);

// Entity Groups & Entities (SET)
workbookRouter.post(
  '/entity-groups',
  ...tenantBase,
  requirePermission('entities.manage'),
  asyncHandler(async (req, res) => {
    const input = EntityGroupInputSchema.parse(req.body);
    const rec = await platformStore.upsertEntityGroup(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/entities',
  ...tenantBase,
  requirePermission('entities.manage'),
  asyncHandler(async (req, res) => {
    const input = FinancialEntityInputSchema.parse(req.body);
    const rec = await platformStore.upsertEntity(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      { ...input, groupId: input.groupId ?? null },
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/categories',
  ...tenantBase,
  requirePermission('categories.manage'),
  asyncHandler(async (req, res) => {
    const input = CategoryDefInputSchema.parse(req.body);
    const rec = await platformStore.upsertCategory(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// SVE 4.5 Assets (SVE + ASST)
workbookRouter.post(
  '/sve-assets',
  ...tenantBase,
  requireModule('sve_engine'),
  requirePermission('sve.write'),
  asyncHandler(async (req, res) => {
    const input = SVEAssetInputSchema.parse(req.body);
    const rec = await platformStore.upsertSVEAsset(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// Atomic Daily Ledger Transactions & Reversals (LOG)
workbookRouter.post(
  '/transactions',
  ...tenantBase,
  requireModule('core_ledger'),
  requirePermission('ledger.write'),
  asyncHandler(async (req, res) => {
    const input = LedgerTransactionInputSchema.parse(req.body);
    const tx = await platformStore.postTransaction(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: tx, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/transactions/:id/reverse',
  ...tenantBase,
  requireModule('core_ledger'),
  requirePermission('ledger.reverse'),
  asyncHandler(async (req, res) => {
    const body = z.object({ reason: z.string().min(2).max(240).default('تصحيح قيد محاسبي') }).parse(req.body ?? {});
    const rev = await platformStore.reverseTransaction(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      String(req.params.id),
      body.reason,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rev, requestId: req.requestId });
  }),
);

// Liabilities, Installments & RoSCA (DEBT)
workbookRouter.post(
  '/liabilities',
  ...tenantBase,
  requireModule('core_ledger'),
  requirePermission('liabilities.write'),
  asyncHandler(async (req, res) => {
    const input = LiabilityInputSchema.parse(req.body);
    const rec = await platformStore.upsertLiability(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// Investments & Market Pricing (INVST + INVLOG)
workbookRouter.post(
  '/investments/holdings',
  ...tenantBase,
  requireModule('investments_live'),
  requirePermission('investments.write'),
  asyncHandler(async (req, res) => {
    const input = InvestmentHoldingInputSchema.parse(req.body);
    const rec = await platformStore.upsertInvestmentHolding(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/investments/orders',
  ...tenantBase,
  requireModule('investments_live'),
  requirePermission('investments.write'),
  asyncHandler(async (req, res) => {
    const input = InvestmentOrderInputSchema.parse(req.body);
    if (input.orderType === 'Sell') {
      const wb = await platformStore.getComputedWorkbook(
        req.accessToken!,
        req.activeWorkspace!.id,
        req.requestMeta,
      );
      const holding = wb.investments.holdings.find((h) => h.id === input.holdingId);
      if (holding && input.quantity > holding.netQuantity) {
        throw Errors.validation(
          `لا يمكن بيع ${input.quantity} وأنت تملك ${holding.netQuantity} فقط.`,
        );
      }
    }
    const rec = await platformStore.postInvestmentOrder(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/investments/market-rates',
  ...tenantBase,
  requireModule('investments_live'),
  requirePermission('investments.write'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        ticker: z.string().default(''),
        price: z.number().min(0).default(0),
        gold24kEgp: z.number().positive().optional(),
        usdEgp: z.number().positive().optional(),
        sarEgp: z.number().positive().optional(),
        aedEgp: z.number().positive().optional(),
        btcUsd: z.number().positive().optional(),
        egx30: z.number().positive().optional(),
        egx33Shariah: z.number().positive().optional(),
        egx100: z.number().positive().optional(),
      })
      .parse(req.body);
    const rates = await platformStore.updateMarketTicker(
      req.accessToken!,
      req.activeWorkspace!.id,
      body.ticker,
      body.price,
      body.gold24kEgp,
      body.usdEgp,
      req.requestMeta,
      {
        sarEgp: body.sarEgp,
        aedEgp: body.aedEgp,
        btcUsd: body.btcUsd,
        egx30: body.egx30,
        egx33Shariah: body.egx33Shariah,
        egx100: body.egx100,
      },
    );
    res.json({ ok: true, data: rates, requestId: req.requestId });
  }),
);

// Budgets (BUDG)
workbookRouter.post(
  '/budgets',
  ...tenantBase,
  requireModule('budget_control'),
  requirePermission('budgets.write'),
  asyncHandler(async (req, res) => {
    const input = BudgetCeilingInputSchema.parse(req.body);
    const rec = await platformStore.upsertBudgetCeiling(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// Goals Waterfall (GOAL)
workbookRouter.post(
  '/goals',
  ...tenantBase,
  requireModule('goals_waterfall'),
  requirePermission('goals.write'),
  asyncHandler(async (req, res) => {
    const input = FinancialGoalInputSchema.parse(req.body);
    const rec = await platformStore.upsertGoal(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// Forecasts & Income Milestones (FCST + FLOW)
workbookRouter.post(
  '/forecasts',
  ...tenantBase,
  requireModule('cashflow_forecast'),
  requirePermission('forecasts.write'),
  asyncHandler(async (req, res) => {
    const input = ForecastItemInputSchema.parse(req.body);
    const rec = await platformStore.upsertForecastItem(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

workbookRouter.post(
  '/milestones',
  ...tenantBase,
  requireModule('cashflow_forecast'),
  requirePermission('forecasts.write'),
  asyncHandler(async (req, res) => {
    const input = IncomeMilestoneInputSchema.parse(req.body);
    const rec = await platformStore.upsertIncomeMilestone(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!,
      input,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: rec, requestId: req.requestId });
  }),
);

// Period Close & Wealth Snapshots (SNAP)
workbookRouter.post(
  '/snapshots',
  ...tenantBase,
  requireModule('audit_inspector'),
  requirePermission('snapshots.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().max(240).default('لقطة ثروة معتمدة') }).parse(req.body ?? {});
    const snap = await platformStore.takeWealthSnapshot(
      req.accessToken!,
      req.principal!,
      req.activeWorkspace!.id,
      body.note,
      req.requestMeta,
    );
    res.status(201).json({ ok: true, data: snap, requestId: req.requestId });
  }),
);
