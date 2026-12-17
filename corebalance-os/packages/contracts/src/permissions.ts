export const MODULE_KEYS = [
  'core_ledger',
  'sve_engine',
  'investments_live',
  'financial_statements',
  'budget_control',
  'goals_waterfall',
  'cashflow_forecast',
  'executive_dash',
  'audit_inspector',
  'headless_api',
  'offline_sync',
  'team_rbac',
  'migration_studio',
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export const PERMISSION_KEYS = [
  'workspace.read',
  'workspace.manage',
  'members.read',
  'members.manage',
  'settings.manage',
  'entities.manage',
  'categories.manage',
  'sve.read',
  'sve.write',
  'ledger.read',
  'ledger.write',
  'ledger.reverse',
  'liabilities.read',
  'liabilities.write',
  'investments.read',
  'investments.write',
  'budgets.read',
  'budgets.write',
  'goals.read',
  'goals.write',
  'forecasts.read',
  'forecasts.write',
  'statements.read',
  'audit.read',
  'snapshots.manage',
  'headless.manage',
  'devices.manage',
  'offline.sync',
  'migration.manage',
  'support.manage',
  'subscription.manage',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const MEMBER_ROLES = ['owner', 'admin', 'accountant', 'operator', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const ROLE_PERMISSIONS: Record<MemberRole, readonly PermissionKey[]> = {
  owner: PERMISSION_KEYS,
  admin: PERMISSION_KEYS.filter((p) => p !== 'subscription.manage'),
  accountant: [
    'workspace.read',
    'members.read',
    'sve.read',
    'sve.write',
    'ledger.read',
    'ledger.write',
    'ledger.reverse',
    'liabilities.read',
    'liabilities.write',
    'investments.read',
    'investments.write',
    'budgets.read',
    'budgets.write',
    'goals.read',
    'forecasts.read',
    'forecasts.write',
    'statements.read',
    'audit.read',
    'snapshots.manage',
  ],
  operator: [
    'workspace.read',
    'sve.read',
    'ledger.read',
    'ledger.write',
    'liabilities.read',
    'investments.read',
    'budgets.read',
    'goals.read',
    'forecasts.read',
    'offline.sync',
  ],
  viewer: [
    'workspace.read',
    'sve.read',
    'ledger.read',
    'liabilities.read',
    'investments.read',
    'budgets.read',
    'goals.read',
    'forecasts.read',
    'statements.read',
    'audit.read',
  ],
};

export const PLAN_CODES = ['TRIAL', 'PERSONAL', 'ENTREPRENEUR', 'ENTERPRISE', 'LIFETIME'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export interface PlanSpec {
  code: PlanCode;
  nameAr: string;
  nameEn: string;
  priceMonthlyEgp: number;
  priceAnnualEgp: number;
  maxEntities: number;
  maxAssets: number;
  maxMembers: number;
  maxMonthlyTx: number;
  modules: readonly ModuleKey[];
}

export const PLAN_CATALOG: Record<PlanCode, PlanSpec> = {
  TRIAL: {
    code: 'TRIAL',
    nameAr: 'تجريبية مجانية (14 يوم)',
    nameEn: '14-Day Free Trial',
    priceMonthlyEgp: 0,
    priceAnnualEgp: 0,
    maxEntities: 3,
    maxAssets: 25,
    maxMembers: 2,
    maxMonthlyTx: 300,
    modules: MODULE_KEYS,
  },
  PERSONAL: {
    code: 'PERSONAL',
    nameAr: 'الأفراد والادخار الذكي',
    nameEn: 'Personal Wealth',
    priceMonthlyEgp: 199,
    priceAnnualEgp: 1990,
    maxEntities: 2,
    maxAssets: 30,
    maxMembers: 2,
    maxMonthlyTx: 1000,
    modules: [
      'core_ledger',
      'sve_engine',
      'investments_live',
      'financial_statements',
      'budget_control',
      'goals_waterfall',
      'executive_dash',
      'audit_inspector',
      'migration_studio',
    ],
  },
  ENTREPRENEUR: {
    code: 'ENTREPRENEUR',
    nameAr: 'رواد الأعمال وتعدد الكيانات',
    nameEn: 'Entrepreneur Multi-Entity',
    priceMonthlyEgp: 499,
    priceAnnualEgp: 4990,
    maxEntities: 10,
    maxAssets: 150,
    maxMembers: 10,
    maxMonthlyTx: 10000,
    modules: MODULE_KEYS,
  },
  ENTERPRISE: {
    code: 'ENTERPRISE',
    nameAr: 'الشركات القابضة والمكاتب العائلية',
    nameEn: 'Holding & Family Office',
    priceMonthlyEgp: 1299,
    priceAnnualEgp: 12990,
    maxEntities: 100,
    maxAssets: 2000,
    maxMembers: 50,
    maxMonthlyTx: 100000,
    modules: MODULE_KEYS,
  },
  LIFETIME: {
    code: 'LIFETIME',
    nameAr: 'ترخيص مدى الحياة (المؤسسون)',
    nameEn: 'Founder Lifetime License',
    priceMonthlyEgp: 0,
    priceAnnualEgp: 0,
    maxEntities: 100,
    maxAssets: 2000,
    maxMembers: 50,
    maxMonthlyTx: 100000,
    modules: MODULE_KEYS,
  },
};
