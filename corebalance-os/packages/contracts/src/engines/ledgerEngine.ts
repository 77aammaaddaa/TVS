import { D, daysBetween, dMax0, round2 } from '../money.js';
import type {
  CategoryDef,
  FinancialEntity,
  IncomeNature,
  LedgerTransactionRecord,
  LiabilityRecord,
  LiabilityStatus,
  LiquidityTier,
} from '../schemas.js';
import type { ComputedSVEAsset } from './sveEngine.js';

export interface DerivedAsset {
  id: string;
  code: string;
  name: string;
  entityId: string;
  entityName: string;
  valuationMethod: ComputedSVEAsset['valuationMethod'];
  assetType: 'Current' | 'Non-Current';
  liquidType: ComputedSVEAsset['liquidType'];
  liquidityTier: LiquidityTier;
  liquidityTierLabelAr: 'كاش' | 'أصل استثماري' | 'غير سائل';
  openingBalance: number;
  netTransactions: number;
  currentValue: number;
  liquidationValue: number;
  strategicValue: number;
  zakatClassAr: string;
  moatScalability: number;
  prodImpact: number;
  mentalLoad: number;
  valuationModel: string;
  lastAuditDate: string | null;
  auditAlert: ComputedSVEAsset['auditAlert'];
  auditAlertTextAr: string;
  subType: ComputedSVEAsset['subType'];
  assetState: ComputedSVEAsset['assetState'];
  note: string;
}

export interface DerivedTransaction extends LedgerTransactionRecord {
  resolvedEntityId: string;
  resolvedEntityName: string;
  assetUsedName: string;
  toAssetName: string | null;
  liabilityCreditor: string | null;
  incomeNature: IncomeNature | null;
  isOrphanAsset: boolean;
  isBrokenTransfer: boolean;
  isUncategorized: boolean;
}

export interface DerivedLiability extends LiabilityRecord {
  entityName: string;
  paidAmount: number;
  remainingBalance: number;
  daysRemaining: number;
  status: LiabilityStatus;
  isOverpaid: boolean;
}

/** A reversed entry and its reversal cancel out: neither counts as a flow. */
export function isEffectiveTx(t: {
  reversalOfTxId?: string | null;
  reversedByTxId?: string | null;
}): boolean {
  return !t.reversalOfTxId && !t.reversedByTxId;
}

/** Money already owed within 30 days (sheet GOAL!N1 + urgent debts). */
export function dueWithin30Days(
  liabilities: DerivedLiability[],
  memberIds: Set<string> | null = null,
): number {
  return round2(
    liabilities
      .filter(
        (l) =>
          l.remainingBalance > 0 &&
          l.daysRemaining <= 30 &&
          (!memberIds || memberIds.has(l.entityId)),
      )
      .reduce((acc, l) => acc.plus(l.remainingBalance), D(0)),
  );
}

/**
 * Pure Derived Ledger Engine (ASST + LOG + DEBT)
 * Zero mutable balances, zero personal asset codes (no hardcoded A06/A08).
 */
export function computeLedgerState(params: {
  entities: FinancialEntity[];
  categories: CategoryDef[];
  computedSveAssets: ComputedSVEAsset[];
  transactions: LedgerTransactionRecord[];
  liabilities: LiabilityRecord[];
  sysToday: string;
  urgentDebtDays: number;
}): {
  derivedAssets: DerivedAsset[];
  derivedTransactions: DerivedTransaction[];
  derivedLiabilities: DerivedLiability[];
} {
  const {
    entities,
    categories,
    computedSveAssets,
    transactions,
    liabilities,
    sysToday,
    urgentDebtDays,
  } = params;

  const entityById = new Map(entities.map((e) => [e.id, e]));
  const entityByNameOrCode = new Map<string, FinancialEntity>();
  for (const e of entities) {
    entityByNameOrCode.set(e.name.toLowerCase(), e);
    entityByNameOrCode.set(e.code.toLowerCase(), e);
  }
  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
  const sveById = new Map(computedSveAssets.map((a) => [a.id, a]));
  const liabById = new Map(liabilities.map((l) => [l.id, l]));

  // 1. Resolve transactions (LOG!F1 Entity Router & LOG!N1 Income Nature)
  const derivedTransactions: DerivedTransaction[] = transactions.map((tx) => {
    const srcAsset = sveById.get(tx.assetUsedId);
    const dstAsset = tx.toAssetId ? sveById.get(tx.toAssetId) : undefined;
    const liab = tx.liabilityId ? liabById.get(tx.liabilityId) : undefined;
    const catMeta = categoryByName.get(tx.category.toLowerCase());
    const catEntity = entityByNameOrCode.get(tx.category.toLowerCase());

    let resolvedEntityId = srcAsset?.entityId ?? '';
    if (tx.beneficiaryEntityId && entityById.has(tx.beneficiaryEntityId)) {
      resolvedEntityId = tx.beneficiaryEntityId;
    } else if (liab && entityById.has(liab.entityId)) {
      resolvedEntityId = liab.entityId;
    } else if (catEntity) {
      resolvedEntityId = catEntity.id;
    }

    let incomeNature: IncomeNature | null = null;
    if (tx.type === 'Income') {
      const isBusinessCat = catEntity?.entityType === 'Business';
      incomeNature = catMeta?.isSystemIncome || isBusinessCat ? 'System' : 'Active';
    }

    return {
      ...tx,
      resolvedEntityId,
      resolvedEntityName: entityById.get(resolvedEntityId)?.name ?? '⚠️ غير معرف',
      assetUsedName: srcAsset?.name ?? '❌ أصل غير معروف',
      toAssetName: dstAsset?.name ?? null,
      liabilityCreditor: liab?.creditor ?? null,
      incomeNature,
      isOrphanAsset: !srcAsset || (tx.type === 'Transfer' && !!tx.toAssetId && !dstAsset),
      isBrokenTransfer: tx.type === 'Transfer' && !tx.toAssetId,
      isUncategorized: tx.type !== 'Transfer' && !tx.category.trim(),
    };
  });

  // 2. Accumulate Net_Trans per Asset (ASST!I1)
  const netByAsset = new Map<string, ReturnType<typeof D>>();
  for (const a of computedSveAssets) {
    netByAsset.set(a.id, D(0));
  }

  for (const tx of derivedTransactions) {
    const amt = D(tx.amount);
    if (tx.type === 'Income') {
      netByAsset.set(tx.assetUsedId, (netByAsset.get(tx.assetUsedId) ?? D(0)).plus(amt));
    } else if (tx.type === 'Expense' || tx.type === 'Equity') {
      netByAsset.set(tx.assetUsedId, (netByAsset.get(tx.assetUsedId) ?? D(0)).minus(amt));
    } else if (tx.type === 'Transfer') {
      netByAsset.set(tx.assetUsedId, (netByAsset.get(tx.assetUsedId) ?? D(0)).minus(amt));
      if (tx.toAssetId) {
        netByAsset.set(tx.toAssetId, (netByAsset.get(tx.toAssetId) ?? D(0)).plus(amt));
      }
    }
  }

  // 3. Derive Assets & Liquidity Tiers (ASST!A1:O1)
  const derivedAssets: DerivedAsset[] = computedSveAssets.map((sve) => {
    const openingBalance = sve.fairValue;
    const netTransactions = round2(netByAsset.get(sve.id) ?? 0);
    const currentValue = round2(D(openingBalance).plus(netTransactions));
    const assetType: 'Current' | 'Non-Current' =
      sve.valuationMethod === 'Liquid' ? 'Current' : 'Non-Current';

    let liquidityTier: LiquidityTier;
    if (sve.liquidityTierOverride) {
      liquidityTier = sve.liquidityTierOverride;
    } else if (
      sve.valuationMethod === 'Investment' ||
      sve.liquidType === 'Investment' ||
      sve.subType === 'Broker_Account'
    ) {
      liquidityTier = 'Investment_Asset';
    } else if (sve.valuationMethod !== 'Liquid' || sve.liquidType === 'Receivable') {
      liquidityTier = 'Illiquid';
    } else {
      liquidityTier = 'Cash';
    }

    const liquidityTierLabelAr =
      liquidityTier === 'Cash'
        ? 'كاش'
        : liquidityTier === 'Investment_Asset'
          ? 'أصل استثماري'
          : 'غير سائل';

    return {
      id: sve.id,
      code: sve.code,
      name: sve.name,
      entityId: sve.entityId,
      entityName: entityById.get(sve.entityId)?.name ?? '⚠️ غير معرف',
      valuationMethod: sve.valuationMethod,
      assetType,
      liquidType: sve.effectiveLiquidType,
      liquidityTier,
      liquidityTierLabelAr,
      openingBalance,
      netTransactions,
      currentValue,
      liquidationValue: sve.liquidationValue,
      strategicValue: sve.strategicValue,
      zakatClassAr: sve.zakatClassAr,
      moatScalability: sve.moatScalability,
      prodImpact: sve.prodImpact,
      mentalLoad: sve.mentalLoad,
      valuationModel: sve.valuationModel,
      lastAuditDate: sve.lastAuditDate,
      auditAlert: sve.auditAlert,
      auditAlertTextAr: sve.auditAlertTextAr,
      subType: sve.subType,
      assetState: sve.assetState,
      note: sve.note,
    };
  });

  // 4. Derive Liabilities (DEBT!A1:K1)
  const paidByLiability = new Map<string, ReturnType<typeof D>>();
  for (const tx of derivedTransactions) {
    if (tx.liabilityId && tx.type === 'Expense' && isEffectiveTx(tx)) {
      paidByLiability.set(
        tx.liabilityId,
        (paidByLiability.get(tx.liabilityId) ?? D(0)).plus(tx.amount),
      );
    }
  }

  const derivedLiabilities: DerivedLiability[] = liabilities.map((l) => {
    const paidAmount = round2(paidByLiability.get(l.id) ?? 0);
    const remainingBalance = dMax0(D(l.amount).minus(paidAmount));
    const daysRemaining = daysBetween(l.dueDate, sysToday);
    const isOverpaid = D(paidAmount).gt(l.amount) && l.amount > 0;

    let status: LiabilityStatus = 'Unpaid';
    if (D(paidAmount).gte(l.amount)) {
      status = 'Paid';
    } else if (daysRemaining <= urgentDebtDays) {
      status = 'Urgent';
    } else if (paidAmount > 0) {
      status = 'Partial';
    }

    return {
      ...l,
      entityName: entityById.get(l.entityId)?.name ?? '⚠️ غير معرف',
      paidAmount,
      remainingBalance,
      daysRemaining,
      status,
      isOverpaid,
    };
  });

  return { derivedAssets, derivedTransactions, derivedLiabilities };
}
