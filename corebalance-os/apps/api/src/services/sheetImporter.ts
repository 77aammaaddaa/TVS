import crypto from 'node:crypto';
import {
  buildCleanWorkspaceData,
  type CurrencyCode,
  type WorkspaceRawData,
} from '@corebalance/contracts';
import { Errors } from '../utils/errors.js';

/** RFC-4180 style split: quoted fields may hold the delimiter and doubled quotes. */
function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      out.push(field.trim());
      field = '';
    } else field += ch;
  }
  out.push(field.trim());
  return out;
}

/**
 * Parses Monefy CSV export (`date,account,category,amount,currency,converted amount,currency,description`)
 * or CoreBalance JSON backup into a full isolated `WorkspaceRawData` structure.
 */
export function parseMonefyCsvToWorkspace(
  workspaceId: string,
  csvText: string,
  baseCurrency: CurrencyCode = 'EGP',
): WorkspaceRawData {
  const base = buildCleanWorkspaceData(workspaceId, baseCurrency);
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw Errors.validation('ملف الـ CSV فارغ أو لا يحتوي على صفوف بيانات.');
  }

  const delimiter = lines[0]!.includes(';') ? ';' : ',';
  const personalEntity = base.entities[0]!;
  const assetByName = new Map<string, string>();
  const catNames = new Set(base.categories.map((c) => c.name.toLowerCase()));

  // Skip header line
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]!, delimiter);
    if (cols.length < 4) continue;

    const [rawDate = '', rawAccount = 'Cash', rawCategory = 'General', rawAmount = '0', , , , rawDesc = ''] = cols;
    // `;` exports may use a decimal comma (12,50); otherwise commas group thousands
    const amountText =
      delimiter === ';' && /,\d{1,2}$/.test(rawAmount) && !rawAmount.includes('.')
        ? rawAmount.replace(',', '.')
        : rawAmount;
    const parsedNum = Number(amountText.replace(/[^\d.-]/g, ''));
    if (!Number.isFinite(parsedNum) || parsedNum === 0) continue;

    // Normalize DD/MM/YYYY or YYYY-MM-DD
    let isoDate = base.settings.sysToday;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      isoDate = rawDate;
    } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(rawDate)) {
      const [d = '01', m = '01', y = '2026'] = rawDate.split('/');
      isoDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }

    let assetId = assetByName.get(rawAccount.toLowerCase());
    if (!assetId) {
      assetId = crypto.randomUUID();
      assetByName.set(rawAccount.toLowerCase(), assetId);
      base.sveAssets.push({
        id: assetId,
        code: `A${String(base.sveAssets.length + 1).padStart(2, '0')}`,
        name: rawAccount,
        entityId: personalEntity.id,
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
        acquisitionDate: base.settings.fiscalYearStart,
        lastAuditDate: base.settings.sysToday,
        assetState: 'Active',
        ifrsLevel: 'L1',
        certaintyPct: 1,
        expectedCollectionDate: null,
        note: 'مستورد تلقائياً من CSV',
      });
    }

    if (rawCategory && !catNames.has(rawCategory.toLowerCase())) {
      catNames.add(rawCategory.toLowerCase());
      base.categories.push({
        id: crypto.randomUUID(),
        name: rawCategory,
        kind: parsedNum > 0 ? 'Income' : 'Expense',
        isCirculationPassThrough: false,
        isCharity: false,
        isSystemIncome: false,
      });
    }

    base.transactions.push({
      id: crypto.randomUUID(),
      code: `T${String(base.transactions.length + 1).padStart(4, '0')}`,
      assetUsedId: assetId,
      toAssetId: null,
      transDate: isoDate,
      type: parsedNum > 0 ? 'Income' : 'Expense',
      amount: Math.abs(parsedNum),
      category: rawCategory || 'General',
      liabilityId: null,
      goalId: null,
      beneficiaryEntityId: null,
      note: rawDesc,
      attachmentUrl: null,
      idempotencyKey: `csv-row-${i}`,
      reversalOfTxId: null,
      reversedByTxId: null,
      source: 'import',
      createdAt: new Date().toISOString(),
    });
  }

  return base;
}

export function validateAndNormalizeWorkbookJson(
  workspaceId: string,
  payload: unknown,
): WorkspaceRawData {
  if (!payload || typeof payload !== 'object') {
    throw Errors.validation('ملف JSON غير صالح.');
  }
  const obj = payload as Partial<WorkspaceRawData>;
  if (!Array.isArray(obj.entities) || !Array.isArray(obj.sveAssets) || !Array.isArray(obj.transactions)) {
    throw Errors.validation('ملف النسخة الاحتياطية لا يطابق مخطط CoreBalance OS (entities, sveAssets, transactions).');
  }
  const clean = buildCleanWorkspaceData(workspaceId);
  return {
    workspaceId,
    settings: { ...clean.settings, ...(obj.settings ?? {}) },
    entityGroups: obj.entityGroups ?? [],
    entities: obj.entities,
    categories: obj.categories && obj.categories.length > 0 ? obj.categories : clean.categories,
    sveAssets: obj.sveAssets.map((a) => ({
      ...a,
      moatScalability: a.moatScalability ?? 1,
      prodImpact: a.prodImpact ?? 3,
      mentalLoad: a.mentalLoad ?? 1,
    })),
    transactions: obj.transactions,
    liabilities: obj.liabilities ?? [],
    investmentHoldings: obj.investmentHoldings ?? [],
    investmentOrders: obj.investmentOrders ?? [],
    budgetCeilings: obj.budgetCeilings ?? [],
    goals: (obj.goals ?? []).map((g) => ({
      ...g,
      entityId: g.entityId ?? null,
    })),
    forecastItems: obj.forecastItems ?? [],
    incomeMilestones: obj.incomeMilestones ?? [],
    snapshots: obj.snapshots ?? [],
  };
}
