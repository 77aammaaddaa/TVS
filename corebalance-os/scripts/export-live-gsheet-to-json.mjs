#!/usr/bin/env node
/**
 * CoreBalance OS v5.0 — Google Sheet (v4.5.0) to Web Platform JSON Converter
 * Usage:
 *   node scripts/export-live-gsheet-to-json.mjs <SPREADSHEET_ID> [output-file.json]
 *
 * Uses the authenticated `gsheets` CLI (readonly) to read SET, SVE, LOG, DEBT,
 * INVST, INVLOG, GOAL, FCST tabs and outputs a ready-to-import CoreBalance JSON file.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

const spreadsheetId = process.argv[2];
const outPath = process.argv[3] || './corebalance-sheet-export.local.json';

if (!spreadsheetId) {
  process.stderr.write(
    'Usage: node scripts/export-live-gsheet-to-json.mjs <SPREADSHEET_ID> [out.json]\n',
  );
  process.exit(1);
}

function readTabRows(range) {
  try {
    const raw = execFileSync(
      'gsheets',
      ['readonly', 'read', '--json', spreadsheetId, range],
      { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 },
    );
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (parsed.values ?? []);
  } catch {
    return [];
  }
}

function toIsoDate(val, fallback = '2026-12-13') {
  if (!val) return fallback;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const num = Number(s);
  if (Number.isFinite(num) && num > 40000 && num < 60000) {
    const utcMs = (num - 25569) * 86400 * 1000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  return fallback;
}

function toNum(val) {
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

const setRows = readTabRows('SET!A1:Z60');
const sveRows = readTabRows('SVE!A2:AE120');
const logRows = readTabRows('LOG!A2:Q2050');
const debtRows = readTabRows('DEBT!A2:K160');
const goalRows = readTabRows('GOAL!A4:W70');
const invstRows = readTabRows('INVST!A6:T35');
const invlogRows = readTabRows('INVLOG!A2:K150');

const sysToday = toIsoDate(setRows[0]?.[24], '2026-12-13');

const entities = [];
const entityIdByName = new Map();
const groupId = 'grp-imported-holding';
const entityGroups = [];

for (let i = 1; i < setRows.length; i++) {
  const row = setRows[i] || [];
  const entName = String(row[0] || '').trim();
  if (!entName) continue;
  const entTypeRaw = String(row[11] || 'Personal').trim();
  const grpName = String(row[12] || '').trim();
  if (grpName && grpName !== 'Personal' && entityGroups.length === 0) {
    entityGroups.push({
      id: groupId,
      code: grpName.toUpperCase().slice(0, 16),
      name: grpName,
      description: 'مستورد من شيت CoreBalance 4.5.0',
    });
  }
  const id = crypto.randomUUID();
  const isBiz = entTypeRaw.toLowerCase() === 'business';
  entities.push({
    id,
    code: entName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 20) || `ENT-${i}`,
    name: entName,
    entityType: isBiz ? 'Business' : 'Personal',
    groupId: isBiz && entityGroups.length > 0 ? groupId : null,
    currency: 'EGP',
    color: isBiz ? '#7c3aed' : '#2563eb',
  });
  entityIdByName.set(entName.toLowerCase(), id);
}

if (entities.length === 0) {
  const defId = crypto.randomUUID();
  entities.push({
    id: defId,
    code: 'PERSONAL',
    name: 'Personal',
    entityType: 'Personal',
    groupId: null,
    currency: 'EGP',
    color: '#2563eb',
  });
  entityIdByName.set('personal', defId);
}

const defaultEntId = entities[0].id;

const categories = [];
const catSeen = new Set();
for (let i = 1; i < setRows.length; i++) {
  const cName = String(setRows[i]?.[6] || '').trim();
  if (!cName || catSeen.has(cName.toLowerCase())) continue;
  catSeen.add(cName.toLowerCase());
  categories.push({
    id: crypto.randomUUID(),
    name: cName,
    kind: 'Both',
    isCirculationPassThrough: cName.toLowerCase() === 'relation',
    isCharity: cName.toLowerCase() === 'for god',
    isSystemIncome: cName.toLowerCase() === 'invest' || cName.toLowerCase() === 'technically',
  });
}

const sveAssets = [];
const assetIdByCode = new Map();
for (const r of sveRows) {
  const code = String(r[0] || '').trim();
  const name = String(r[1] || '').trim();
  if (!code || !name) continue;
  const rawMethod = String(r[2] || 'Liquid').trim();
  const validMethods = ['Liquid', 'Investment', 'Hardware', 'Digital', 'Knowledge', 'Audience'];
  const valuationMethod = validMethods.includes(rawMethod) ? rawMethod : 'Liquid';
  const entName = String(r[15] || '').trim().toLowerCase();
  const id = crypto.randomUUID();
  assetIdByCode.set(code.toUpperCase(), id);

  const rawLiquidType = String(r[16] || '').trim();
  const validLiquidTypes = [
    'Cash', 'Visa', 'E_Wallet', 'Investment', 'Receivable',
    'Asset_Hardware', 'Asset_Digital', 'Knowledge', 'Audience', 'Unclassified',
  ];
  const rawSubType = String(r[21] || 'Cash_Wallet').trim();
  const validSubTypes = [
    'Cash_Wallet', 'PC', 'Mobile', 'Battery', 'Medical',
    'Used_Market', 'Software_IP', 'Brand', 'Broker_Account', 'Other',
  ];
  const rawState = String(r[22] || 'Active').trim();
  const validStates = ['Active', 'Sold', 'Archived', 'Usufruct'];

  sveAssets.push({
    id,
    code,
    name,
    entityId: entityIdByName.get(entName) || defaultEntId,
    valuationMethod,
    liquidType: validLiquidTypes.includes(rawLiquidType) ? rawLiquidType : (valuationMethod === 'Liquid' ? 'Cash' : 'Asset_Hardware'),
    liquidityTierOverride: null,
    subType: validSubTypes.includes(rawSubType) ? rawSubType : 'Cash_Wallet',
    historicalCost: toNum(r[3]),
    replacementCost: toNum(r[4]),
    docScore: toNum(r[5]),
    transferScore: toNum(r[6]),
    autoScore: toNum(r[7]),
    incomeScore: toNum(r[8]),
    conditionScore: Math.min(5, Math.max(1, Math.round(toNum(r[11]) || 4))),
    acquisitionDate: toIsoDate(r[13], '2026-01-01'),
    lastAuditDate: toIsoDate(r[19], sysToday),
    assetState: validStates.includes(rawState) ? rawState : 'Active',
    ifrsLevel: ['L1', 'L2', 'L3'].includes(String(r[23] || '')) ? String(r[23]) : 'L1',
    certaintyPct: 1,
    expectedCollectionDate: null,
    moatScalability: Math.max(0.5, toNum(r[24]) || 1),
    prodImpact: Math.min(5, Math.max(1, Math.round(toNum(r[25]) || 3))),
    mentalLoad: Math.min(5, Math.max(1, Math.round(toNum(r[26]) || 1))),
    note: String(r[14] || ''),
  });
}

const liabilities = [];
const liabIdByCode = new Map();
for (const r of debtRows) {
  const code = String(r[0] || '').trim();
  const creditor = String(r[1] || '').trim();
  const amount = toNum(r[2]);
  if (!code || !creditor || amount <= 0) continue;
  const id = crypto.randomUUID();
  liabIdByCode.set(code.toUpperCase(), id);
  const entName = String(r[5] || '').trim().toLowerCase();
  const rawType = String(r[10] || 'Debt').trim();
  liabilities.push({
    id,
    code,
    creditor,
    amount,
    dueDate: toIsoDate(r[4], sysToday),
    entityId: entityIdByName.get(entName) || defaultEntId,
    liabilType: ['Debt', 'Commitment', 'RoSCA'].includes(rawType) ? rawType : 'Debt',
    note: String(r[6] || ''),
  });
}

const goals = [];
const goalIdByCode = new Map();
for (const r of goalRows) {
  const code = String(r[0] || '').trim();
  const name = String(r[1] || '').trim();
  const cost = toNum(r[2]);
  if (!code || !name || cost <= 0) continue;
  const id = crypto.randomUUID();
  goalIdByCode.set(code.toUpperCase(), id);
  const rawDomino = String(r[12] || 'D2').trim();
  const rawPool = String(r[14] || 'Free_Cash').trim();
  const goalEntName = String(r[22] || '').trim().toLowerCase();
  goals.push({
    id,
    code,
    name,
    estimatedCost: cost,
    targetDate: toIsoDate(r[3], sysToday),
    priority: Math.min(9, Math.max(1, Math.round(toNum(r[4]) || 2))),
    dominoTier: ['D1', 'D2', 'D3', 'D4'].includes(rawDomino) ? rawDomino : 'D2',
    fundingPool: ['Free_Cash', 'Linked_Asset', 'Combined_90_Invest'].includes(rawPool) ? rawPool : 'Free_Cash',
    linkedAssetId: null,
    entityId: entityIdByName.get(goalEntName) || null,
    status: 'Active',
    note: String(r[20] || ''),
  });
}

// Investments (INVST + INVLOG)
const investmentHoldings = [];
const holdingIdByCode = new Map();
const validAssetClasses = ['Crypto', 'US_Stock', 'EGX_Stock', 'Gold_Fund', 'Fixed_Income', 'Equity_Fund', 'Stablecoin', 'Cash'];
for (const r of invstRows) {
  const code = String(r[0] || '').trim();
  const platform = String(r[1] || '').trim();
  const ticker = String(r[3] || '').trim();
  const name = String(r[4] || '').trim();
  if (!code || !ticker || !name) continue;
  const linkedCode = String(r[2] || '').trim().toUpperCase();
  const linkedAssetId = assetIdByCode.get(linkedCode) || sveAssets[0]?.id || '';
  if (!linkedAssetId) continue;
  const id = crypto.randomUUID();
  holdingIdByCode.set(code.toUpperCase(), id);
  const rawCls = String(r[5] || 'Equity_Fund').trim();
  const rawCurr = String(r[6] || 'EGP').trim().toUpperCase();
  investmentHoldings.push({
    id,
    code,
    platform: platform || 'Portfolio',
    linkedAssetId,
    ticker,
    name,
    assetClass: validAssetClasses.includes(rawCls) ? rawCls : 'Equity_Fund',
    currency: ['EGP', 'USD', 'SAR', 'AED', 'EUR'].includes(rawCurr) ? rawCurr : 'EGP',
    manualPrice: toNum(r[9]) > 0 ? toNum(r[9]) : null,
    lastPricedDate: toIsoDate(r[16], sysToday),
    priceSource: 'manual',
    shariahNote: String(r[18] || ''),
    status: String(r[19] || '').toLowerCase() === 'archived' ? 'Archived' : 'Active',
  });
}

const investmentOrders = [];
for (const r of invlogRows) {
  const hCode = String(r[1] || '').trim().toUpperCase();
  const holdingId = holdingIdByCode.get(hCode);
  const rawOrderType = String(r[3] || '').trim();
  const quantity = toNum(r[4]);
  if (!holdingId || quantity <= 0 || !['Opening', 'Buy', 'Sell', 'Dividend'].includes(rawOrderType)) continue;
  const rawCurr = String(r[7] || 'EGP').trim().toUpperCase();
  investmentOrders.push({
    id: crypto.randomUUID(),
    holdingId,
    orderDate: toIsoDate(r[0], sysToday),
    orderType: rawOrderType,
    quantity,
    unitPrice: toNum(r[5]),
    fee: toNum(r[6]),
    currency: ['EGP', 'USD', 'SAR', 'AED', 'EUR'].includes(rawCurr) ? rawCurr : 'EGP',
    amountBaseEgp: toNum(r[8]),
    costBasisSoldEgp: toNum(r[9]),
    idempotencyKey: `gsheet-inv-${investmentOrders.length + 1}`,
    note: String(r[10] || ''),
  });
}

const transactions = [];
for (const r of logRows) {
  const code = String(r[0] || '').trim();
  const srcCode = String(r[1] || '').trim().toUpperCase();
  const rawType = String(r[3] || '').trim();
  const amount = toNum(r[4]);
  const srcId = assetIdByCode.get(srcCode);
  if (!srcId || amount <= 0 || !['Income', 'Expense', 'Transfer', 'Equity'].includes(rawType)) {
    continue;
  }
  const dstCode = String(r[8] || '').trim().toUpperCase();
  const liabCode = String(r[9] || '').trim().toUpperCase();
  const wishCode = String(r[16] || '').trim().toUpperCase();

  transactions.push({
    id: crypto.randomUUID(),
    code: code || `T${String(transactions.length + 1).padStart(4, '0')}`,
    assetUsedId: srcId,
    toAssetId: dstCode ? (assetIdByCode.get(dstCode) || null) : null,
    transDate: toIsoDate(r[2], sysToday),
    type: rawType,
    amount,
    category: String(r[7] || ''),
    liabilityId: liabCode ? (liabIdByCode.get(liabCode) || null) : null,
    goalId: wishCode ? (goalIdByCode.get(wishCode) || null) : null,
    beneficiaryEntityId: null,
    note: String(r[12] || ''),
    attachmentUrl: null,
    idempotencyKey: `gsheet-${code || transactions.length}`,
    reversalOfTxId: null,
    reversedByTxId: null,
    source: 'import',
    createdAt: new Date().toISOString(),
  });
}

const exported = {
  workspaceId: 'imported',
  settings: {
    baseCurrency: 'EGP',
    fiscalYearStart: `${sysToday.slice(0, 4)}-01-01`,
    sysToday,
    zakatGoldGrams: 85,
    zakatRate: 0.025,
    stalePriceDays: 7,
    staleAuditDays: 90,
    urgentDebtDays: 10,
    livingBaselineMonthly: 7000,
    strategicHorizonMonths: 20,
    salaryForecast: {
      baseAmount: 13500,
      startMonth: `${sysToday.slice(0, 7)}-01`,
      monthlyGrowthRate: 0.01,
      roundingMultiple: 100,
      certaintyPct: 0.9,
      salaryCategoryName: 'Salary',
    },
  },
  entityGroups,
  entities,
  categories,
  sveAssets,
  transactions,
  liabilities,
  investmentHoldings,
  investmentOrders,
  budgetCeilings: [],
  goals,
  forecastItems: [],
  incomeMilestones: [],
  snapshots: [],
};

fs.writeFileSync(outPath, JSON.stringify(exported, null, 2), 'utf8');
process.stdout.write(
  `Exported ${entities.length} entities, ${sveAssets.length} assets, ${liabilities.length} liabilities, ${transactions.length} transactions, ${investmentHoldings.length} holdings, and ${investmentOrders.length} orders to ${outPath}\n`,
);
