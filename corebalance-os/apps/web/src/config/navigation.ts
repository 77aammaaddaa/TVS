import type { ModuleKey, PermissionKey } from '@corebalance/contracts';
import {
  Activity,
  ArrowRightLeft,
  Building2,
  CreditCard,
  DatabaseBackup,
  Gauge,
  KeyRound,
  Landmark,
  LineChart,
  PieChart,
  ShieldCheck,
  Target,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { DICT } from '@/i18n/translations';

export interface NavItemConfig {
  path: string;
  labelKey: keyof typeof DICT.ar.nav;
  groupKey: keyof typeof DICT.ar.navGroups;
  icon: LucideIcon;
  moduleKey?: ModuleKey;
  permissionKey?: PermissionKey;
  mobileQuick?: boolean;
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    path: '/dashboard',
    labelKey: 'dashboard',
    groupKey: 'executive',
    icon: Gauge,
    moduleKey: 'executive_dash',
    permissionKey: 'workspace.read',
    mobileQuick: true,
  },
  {
    path: '/audit',
    labelKey: 'audit',
    groupKey: 'executive',
    icon: ShieldCheck,
    moduleKey: 'audit_inspector',
    permissionKey: 'audit.read',
  },
  {
    path: '/ledger',
    labelKey: 'ledger',
    groupKey: 'operations',
    icon: ArrowRightLeft,
    moduleKey: 'core_ledger',
    permissionKey: 'ledger.read',
    mobileQuick: true,
  },
  {
    path: '/assets',
    labelKey: 'assets',
    groupKey: 'operations',
    icon: Landmark,
    moduleKey: 'sve_engine',
    permissionKey: 'sve.read',
    mobileQuick: true,
  },
  {
    path: '/liabilities',
    labelKey: 'liabilities',
    groupKey: 'operations',
    icon: CreditCard,
    moduleKey: 'core_ledger',
    permissionKey: 'liabilities.read',
    mobileQuick: true,
  },
  {
    path: '/investments',
    labelKey: 'investments',
    groupKey: 'operations',
    icon: LineChart,
    moduleKey: 'investments_live',
    permissionKey: 'investments.read',
  },
  {
    path: '/statements',
    labelKey: 'statements',
    groupKey: 'financials',
    icon: Activity,
    moduleKey: 'financial_statements',
    permissionKey: 'statements.read',
  },
  {
    path: '/budgets',
    labelKey: 'budgets',
    groupKey: 'financials',
    icon: PieChart,
    moduleKey: 'budget_control',
    permissionKey: 'budgets.read',
  },
  {
    path: '/goals',
    labelKey: 'goals',
    groupKey: 'financials',
    icon: Target,
    moduleKey: 'goals_waterfall',
    permissionKey: 'goals.read',
  },
  {
    path: '/cashflow',
    labelKey: 'cashflow',
    groupKey: 'financials',
    icon: Waves,
    moduleKey: 'cashflow_forecast',
    permissionKey: 'forecasts.read',
  },
  {
    path: '/migration',
    labelKey: 'migration',
    groupKey: 'platform',
    icon: DatabaseBackup,
    moduleKey: 'migration_studio',
    permissionKey: 'migration.manage',
  },
  {
    path: '/settings',
    labelKey: 'settings',
    groupKey: 'platform',
    icon: Building2,
    permissionKey: 'workspace.read',
  },
  {
    path: '/platform',
    labelKey: 'platformServices',
    groupKey: 'platform',
    icon: KeyRound,
    permissionKey: 'workspace.read',
  },
];
