import { todayIso } from './money.js';
import { z } from 'zod';
import { MEMBER_ROLES, MODULE_KEYS, PERMISSION_KEYS, PLAN_CODES } from './permissions.js';

// ============================================================================
// 1. Common Primitives & Enums
// ============================================================================

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD');
export const CurrencyCodeSchema = z.enum(['EGP', 'USD', 'SAR', 'AED', 'EUR']);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const EntityTypeSchema = z.enum(['Personal', 'Business']);
export type EntityType = z.infer<typeof EntityTypeSchema>;

export const ValuationMethodSchema = z.enum([
  'Liquid',
  'Investment',
  'Hardware',
  'Digital',
  'Knowledge',
  'Audience',
]);
export type ValuationMethod = z.infer<typeof ValuationMethodSchema>;

export const LiquidTypeSchema = z.enum([
  'Cash',
  'Visa',
  'E_Wallet',
  'Investment',
  'Receivable',
  'Asset_Hardware',
  'Asset_Digital',
  'Knowledge',
  'Audience',
  'Unclassified',
]);
export type LiquidType = z.infer<typeof LiquidTypeSchema>;

export const LiquidityTierSchema = z.enum(['Cash', 'Investment_Asset', 'Illiquid']);
export type LiquidityTier = z.infer<typeof LiquidityTierSchema>;

export const AssetSubTypeSchema = z.enum([
  'Cash_Wallet',
  'PC',
  'Mobile',
  'Battery',
  'Medical',
  'Used_Market',
  'Software_IP',
  'Brand',
  'Broker_Account',
  'Other',
]);
export type AssetSubType = z.infer<typeof AssetSubTypeSchema>;

export const AssetStateSchema = z.enum(['Active', 'Sold', 'Archived', 'Usufruct']);
export type AssetState = z.infer<typeof AssetStateSchema>;

export const IfrsLevelSchema = z.enum(['L1', 'L2', 'L3']);
export type IfrsLevel = z.infer<typeof IfrsLevelSchema>;

export const TransTypeSchema = z.enum(['Income', 'Expense', 'Transfer', 'Equity']);
export type TransType = z.infer<typeof TransTypeSchema>;

export const IncomeNatureSchema = z.enum(['Active', 'System']);
export type IncomeNature = z.infer<typeof IncomeNatureSchema>;

export const LiabilityTypeSchema = z.enum(['Debt', 'Commitment', 'RoSCA']);
export type LiabilityType = z.infer<typeof LiabilityTypeSchema>;

export const LiabilityStatusSchema = z.enum(['Unpaid', 'Partial', 'Urgent', 'Paid']);
export type LiabilityStatus = z.infer<typeof LiabilityStatusSchema>;

export const InvestmentAssetClassSchema = z.enum([
  'Crypto',
  'US_Stock',
  'EGX_Stock',
  'Gold_Fund',
  'Fixed_Income',
  'Equity_Fund',
  'Stablecoin',
  'Cash',
]);
export type InvestmentAssetClass = z.infer<typeof InvestmentAssetClassSchema>;

export const InvestmentOrderTypeSchema = z.enum(['Opening', 'Buy', 'Sell', 'Dividend']);
export type InvestmentOrderType = z.infer<typeof InvestmentOrderTypeSchema>;

export const DominoTierSchema = z.enum(['D1', 'D2', 'D3', 'D4']);
export type DominoTier = z.infer<typeof DominoTierSchema>;

export const GoalStatusInputSchema = z.enum([
  'Active',
  'Postponed',
  'Completed',
  'Cancelled',
  'Failed',
]);
export type GoalStatusInput = z.infer<typeof GoalStatusInputSchema>;

export const GoalFundingPoolSchema = z.enum([
  'Free_Cash',
  'Linked_Asset',
  'Combined_90_Invest',
]);
export type GoalFundingPool = z.infer<typeof GoalFundingPoolSchema>;

export const ForecastSourceTypeSchema = z.enum([
  'Receivable',
  'Installment',
  'RoSCA',
  'Contract',
]);
export type ForecastSourceType = z.infer<typeof ForecastSourceTypeSchema>;

// ============================================================================
// 2. Auth, Multi-Tenancy, RBAC & Commercial Platform Schemas (EcoFin Pro DNA)
// ============================================================================

export const NistPasswordSchema = z
  .string()
  .min(8, 'كلمة المرور يجب ألا تقل عن 8 أحرف')
  .max(128, 'كلمة المرور يجب ألا تتجاوز 128 حرفاً');

export const RegisterSchema = z.object({
  email: z.string().email('البريد الإلكتروني غير صالح'),
  password: NistPasswordSchema,
  fullName: z.string().min(2).max(100),
  workspaceName: z.string().min(2).max(100),
  workspaceSlug: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'المعرف يقبل حروف إنجليزية صغيرة وأرقام وشرطة فقط'),
  baseCurrency: CurrencyCodeSchema.default('EGP'),
  licenseKey: z.string().optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  workspaceSlug: z.string().optional(),
});

export const ChangePasswordSchema = z.object({
  newPassword: NistPasswordSchema,
});

export const ActivateLicenseSchema = z.object({
  licenseKey: z.string().min(10).max(40),
});

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9-]+$/),
  baseCurrency: CurrencyCodeSchema.default('EGP'),
  seedDemo: z.boolean().default(false),
});

export const InviteMemberSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(100),
  role: z.enum(MEMBER_ROLES),
  allowedEntityIds: z.array(z.string()).nullable().default(null),
  tempPassword: NistPasswordSchema.optional(),
});

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  baseCurrency: CurrencyCode;
  planCode: (typeof PLAN_CODES)[number];
  subscriptionStatus: 'ACTIVE' | 'TRIALING' | 'PAST_DUE' | 'SUSPENDED';
  role: (typeof MEMBER_ROLES)[number];
  enabledModules: Array<(typeof MODULE_KEYS)[number]>;
  permissions: Array<(typeof PERMISSION_KEYS)[number]>;
  allowedEntityIds: string[] | null;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface AuthenticatedPrincipal {
  userId: string;
  email: string;
  fullName: string;
  mustChangePassword: boolean;
  isSuperAdmin: boolean;
  mfaVerified: boolean;
  workspaces: WorkspaceSummary[];
}

export interface LicenseRecord {
  id: string;
  licenseKey: string;
  planCode: (typeof PLAN_CODES)[number];
  status: 'ACTIVE' | 'USED' | 'SUSPENDED';
  workspaceId: string | null;
  workspaceName?: string | null;
  partnerCode?: string | null;
  notes?: string | null;
  createdAt: string;
  activatedAt?: string | null;
  expiresAt?: string | null;
}

export interface SupportGrantRecord {
  id: string;
  workspaceId: string;
  grantedByUserId: string;
  reason: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'success';
  isActive: boolean;
  createdAt: string;
}

export interface PairedDeviceRecord {
  id: string;
  workspaceId: string;
  deviceName: string;
  deviceFingerprint: string;
  lastSyncAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface HeadlessApiKeyRecord {
  id: string;
  workspaceId: string;
  label: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

// ============================================================================
// 3. Financial Domain Schemas (100% CoreBalance 4.5.0 Workbook Coverage)
// ============================================================================

export const SalaryForecastConfigSchema = z.object({
  baseAmount: z.number().min(0).default(0),
  startMonth: IsoDateSchema.default('2026-12-01'),
  monthlyGrowthRate: z.number().min(-0.5).max(2).default(0.01),
  roundingMultiple: z.number().min(1).default(100),
  certaintyPct: z.number().min(0).max(1).default(0.9),
  salaryCategoryName: z.string().default('Salary'),
});

export const WorkspaceSettingsSchema = z.object({
  baseCurrency: CurrencyCodeSchema.default('EGP'),
  fiscalYearStart: IsoDateSchema.default('2026-01-01'),
  sysToday: IsoDateSchema.default(() => todayIso()),
  zakatGoldGrams: z.number().positive().default(85),
  zakatRate: z.number().min(0).max(1).default(0.025),
  stalePriceDays: z.number().int().positive().default(7),
  staleAuditDays: z.number().int().positive().default(90),
  urgentDebtDays: z.number().int().positive().default(10),
  // Sheet GOAL!N2: keep money for everything due within 30 days before calling it free
  reserve30DayObligations: z.boolean().default(true),
  // false = follow the real calendar (sheet =TODAY()); true = keep sysToday as entered
  sysTodayPinned: z.boolean().default(false),
  livingBaselineMonthly: z.number().min(0).default(7000),
  strategicHorizonMonths: z.number().int().min(1).max(120).default(20),
  salaryForecast: SalaryForecastConfigSchema.default({}),
});
export type WorkspaceSettings = z.infer<typeof WorkspaceSettingsSchema>;

export const EntityGroupInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(80),
  description: z.string().max(240).optional(),
});
export type EntityGroup = Required<Pick<z.infer<typeof EntityGroupInputSchema>, 'id' | 'code' | 'name'>> & {
  description?: string;
};

export const FinancialEntityInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(80),
  entityType: EntityTypeSchema,
  groupId: z.string().nullable().optional(),
  currency: CurrencyCodeSchema.default('EGP'),
  color: z.string().default('#4f46e5'),
});
export type FinancialEntity = {
  id: string;
  code: string;
  name: string;
  entityType: EntityType;
  groupId: string | null;
  currency: CurrencyCode;
  color: string;
};

export const CategoryDefInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(60),
  kind: z.enum(['Income', 'Expense', 'Both']).default('Both'),
  isCirculationPassThrough: z.boolean().default(false),
  isCharity: z.boolean().default(false),
  isSystemIncome: z.boolean().default(false),
});
export type CategoryDef = {
  id: string;
  name: string;
  kind: 'Income' | 'Expense' | 'Both';
  isCirculationPassThrough: boolean;
  isCharity: boolean;
  isSystemIncome: boolean;
};

export const SVEAssetInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(120),
  entityId: z.string().min(1),
  valuationMethod: ValuationMethodSchema,
  liquidType: LiquidTypeSchema.default('Cash'),
  liquidityTierOverride: LiquidityTierSchema.nullable().optional(),
  subType: AssetSubTypeSchema.default('Cash_Wallet'),
  historicalCost: z.number().min(0).default(0),
  replacementCost: z.number().min(0).default(0),
  docScore: z.number().min(0).max(100).default(0),
  transferScore: z.number().min(0).max(100).default(0),
  autoScore: z.number().min(0).max(100).default(0),
  incomeScore: z.number().min(0).max(100).default(0),
  conditionScore: z.number().int().min(1).max(5).default(4),
  acquisitionDate: IsoDateSchema.default('2026-01-01'),
  lastAuditDate: IsoDateSchema.nullable().optional(),
  assetState: AssetStateSchema.default('Active'),
  ifrsLevel: IfrsLevelSchema.default('L1'),
  certaintyPct: z.number().min(0).max(1).optional(),
  expectedCollectionDate: IsoDateSchema.nullable().optional(),
  moatScalability: z.number().min(0.5).max(10).default(1),
  prodImpact: z.number().int().min(1).max(5).default(3),
  mentalLoad: z.number().int().min(1).max(5).default(1),
  note: z.string().max(400).optional(),
});
export type SVEAssetRecord = {
  id: string;
  code: string;
  name: string;
  entityId: string;
  valuationMethod: ValuationMethod;
  liquidType: LiquidType;
  liquidityTierOverride: LiquidityTier | null;
  subType: AssetSubType;
  historicalCost: number;
  replacementCost: number;
  docScore: number;
  transferScore: number;
  autoScore: number;
  incomeScore: number;
  conditionScore: number;
  acquisitionDate: string;
  lastAuditDate: string | null;
  assetState: AssetState;
  ifrsLevel: IfrsLevel;
  certaintyPct: number;
  expectedCollectionDate: string | null;
  moatScalability?: number;
  prodImpact?: number;
  mentalLoad?: number;
  note: string;
};

export const LedgerTransactionInputSchema = z.object({
  id: z.string().optional(),
  assetUsedId: z.string().min(1),
  toAssetId: z.string().nullable().optional(),
  transDate: IsoDateSchema,
  type: TransTypeSchema,
  amount: z.number().positive('المبلغ يجب أن يكون أكبر من صفر'),
  category: z.string().max(80).default(''),
  liabilityId: z.string().nullable().optional(),
  goalId: z.string().nullable().optional(),
  beneficiaryEntityId: z.string().nullable().optional(),
  note: z.string().max(500).optional(),
  attachmentUrl: z.string().max(500).nullable().optional(),
  idempotencyKey: z.string().max(120).optional(),
  enforceEntityIsolation: z.string().optional(),
});
export type LedgerTransactionRecord = {
  id: string;
  code: string;
  assetUsedId: string;
  toAssetId: string | null;
  transDate: string;
  type: TransType;
  amount: number;
  category: string;
  liabilityId: string | null;
  goalId: string | null;
  beneficiaryEntityId: string | null;
  note: string;
  attachmentUrl: string | null;
  idempotencyKey: string | null;
  reversalOfTxId: string | null;
  reversedByTxId: string | null;
  source: 'web' | 'offline' | 'import';
  createdAt: string;
};

export const LiabilityInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().max(20).optional(),
  creditor: z.string().min(1).max(120),
  amount: z.number().positive(),
  dueDate: IsoDateSchema,
  entityId: z.string().min(1),
  liabilType: LiabilityTypeSchema.default('Debt'),
  note: z.string().max(400).optional(),
});
export type LiabilityRecord = {
  id: string;
  code: string;
  creditor: string;
  amount: number;
  dueDate: string;
  entityId: string;
  liabilType: LiabilityType;
  note: string;
};

export const InvestmentHoldingInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().max(20).optional(),
  platform: z.string().min(1).max(60),
  linkedAssetId: z.string().min(1),
  ticker: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  assetClass: InvestmentAssetClassSchema,
  currency: CurrencyCodeSchema.default('EGP'),
  manualPrice: z.number().min(0).nullable().optional(),
  lastPricedDate: IsoDateSchema.nullable().optional(),
  priceSource: z.enum(['live_feed', 'manual', 'fallback']).default('live_feed'),
  shariahNote: z.string().max(200).optional(),
  status: z.enum(['Active', 'Archived']).default('Active'),
});
export type InvestmentHoldingRecord = {
  id: string;
  code: string;
  platform: string;
  linkedAssetId: string;
  ticker: string;
  name: string;
  assetClass: InvestmentAssetClass;
  currency: CurrencyCode;
  manualPrice: number | null;
  lastPricedDate: string | null;
  priceSource: 'live_feed' | 'manual' | 'fallback';
  shariahNote: string;
  status: 'Active' | 'Archived';
};

export const InvestmentOrderInputSchema = z.object({
  id: z.string().optional(),
  holdingId: z.string().min(1),
  orderDate: IsoDateSchema,
  orderType: InvestmentOrderTypeSchema,
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  fee: z.number().min(0).default(0),
  currency: CurrencyCodeSchema.default('EGP'),
  amountBaseEgp: z.number().min(0),
  costBasisSoldEgp: z.number().min(0).default(0),
  idempotencyKey: z.string().max(120).optional(),
  note: z.string().max(300).optional(),
});
export type InvestmentOrderRecord = {
  id: string;
  holdingId: string;
  orderDate: string;
  orderType: InvestmentOrderType;
  quantity: number;
  unitPrice: number;
  fee: number;
  currency: CurrencyCode;
  amountBaseEgp: number;
  costBasisSoldEgp: number;
  idempotencyKey: string | null;
  note: string;
};

export const BudgetCeilingInputSchema = z.object({
  id: z.string().optional(),
  category: z.string().min(1).max(80),
  entityId: z.string().min(1),
  monthlyCeiling: z.number().min(0),
});
export type BudgetCeilingRecord = {
  id: string;
  category: string;
  entityId: string;
  monthlyCeiling: number;
};

export const FinancialGoalInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(160),
  estimatedCost: z.number().positive(),
  targetDate: IsoDateSchema,
  priority: z.number().int().min(1).max(9).default(2),
  dominoTier: DominoTierSchema.default('D2'),
  fundingPool: GoalFundingPoolSchema.default('Free_Cash'),
  linkedAssetId: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  status: GoalStatusInputSchema.default('Active'),
  note: z.string().max(400).optional(),
});
export type FinancialGoalRecord = {
  id: string;
  code: string;
  name: string;
  estimatedCost: number;
  targetDate: string;
  priority: number;
  dominoTier: DominoTier;
  fundingPool: GoalFundingPool;
  linkedAssetId: string | null;
  entityId?: string | null;
  status: GoalStatusInput;
  note: string;
};

export const ForecastItemInputSchema = z.object({
  id: z.string().optional(),
  code: z.string().max(20).optional(),
  sourceName: z.string().min(1).max(140),
  entityId: z.string().min(1),
  sourceType: ForecastSourceTypeSchema.default('Receivable'),
  expectedDate: IsoDateSchema,
  baseAmount: z.number().positive(),
  certaintyPct: z.number().min(0).max(1).default(0.85),
  linkedAssetId: z.string().nullable().optional(),
  linkedCategory: z.string().nullable().optional(),
  note: z.string().max(300).optional(),
});
export type ForecastItemRecord = {
  id: string;
  code: string;
  sourceName: string;
  entityId: string;
  sourceType: ForecastSourceType;
  expectedDate: string;
  baseAmount: number;
  certaintyPct: number;
  linkedAssetId: string | null;
  linkedCategory: string | null;
  note: string;
};

export const IncomeMilestoneInputSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1).max(140),
  targetMonthlyIncome: z.number().positive(),
  targetYear: z.number().int().min(2024).max(2050),
  strategyNote: z.string().max(300).optional(),
});
export type IncomeMilestoneRecord = {
  id: string;
  title: string;
  targetMonthlyIncome: number;
  targetYear: number;
  strategyNote: string;
};

export interface MarketRates {
  gold24kEgp: number;
  gold21kEgp: number;
  gold18kEgp: number;
  usdEgp: number;
  sarEgp: number;
  aedEgp: number;
  btcUsd: number;
  egx30: number;
  egx33Shariah: number;
  egx100: number;
  tickers: Record<
    string,
    {
      price: number;
      source: 'live_feed' | 'manual' | 'fallback';
      updatedAt: string;
    }
  >;
  updatedAt: string;
}

export interface WealthSnapshotRecord {
  id: string;
  periodMonth: string;
  snapshotDate: string;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  liquidCash: number;
  auditHealthPct: number;
  note: string;
  entityBreakdown: Array<{
    entityName: string;
    totalAssets: number;
    totalLiabilities: number;
    netEquity: number;
    cash: number;
  }>;
}

export interface WorkspaceRawData {
  workspaceId: string;
  settings: WorkspaceSettings;
  entityGroups: EntityGroup[];
  entities: FinancialEntity[];
  categories: CategoryDef[];
  sveAssets: SVEAssetRecord[];
  transactions: LedgerTransactionRecord[];
  liabilities: LiabilityRecord[];
  investmentHoldings: InvestmentHoldingRecord[];
  investmentOrders: InvestmentOrderRecord[];
  budgetCeilings: BudgetCeilingRecord[];
  goals: FinancialGoalRecord[];
  forecastItems: ForecastItemRecord[];
  incomeMilestones: IncomeMilestoneRecord[];
  snapshots: WealthSnapshotRecord[];
}

export const PurchaseDecisionQuerySchema = z.object({
  itemName: z.string().default('بند شراء جديد'),
  costAmount: z.number().min(0),
  targetScopeId: z.string().default('TOTAL_PORTFOLIO'),
});
