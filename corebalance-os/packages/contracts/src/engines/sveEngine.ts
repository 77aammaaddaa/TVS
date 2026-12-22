import { D, daysBetween, round2, round4 } from '../money.js';
import type { LiquidType, SVEAssetRecord } from '../schemas.js';

export interface ComputedSVEAsset extends SVEAssetRecord {
  effectiveLiquidType: LiquidType;
  moatScalability: number;
  prodImpact: number;
  mentalLoad: number;
  confidenceScore: number;
  ageYears: number;
  fairValue: number;
  liquidationValue: number;
  strategicValue: number;
  zakatClassAr: string;
  valuationModel: string;
  unifiedQuality: number;
  auditAlert: 'verified' | 'stale' | 'unaudited';
  auditAlertTextAr: string;
  daysSinceAudit: number | null;
}

const VALID_LIQUID_KINDS = new Set<LiquidType>([
  'Cash',
  'Visa',
  'E_Wallet',
  'Investment',
  'Receivable',
]);

/**
 * Sheet SVE!Q1 auto-classifier: validates Liquid accounts and classifies non-liquid methods.
 */
export function resolveEffectiveLiquidType(asset: SVEAssetRecord): LiquidType {
  if (asset.valuationMethod === 'Liquid') {
    return VALID_LIQUID_KINDS.has(asset.liquidType) ? asset.liquidType : 'Unclassified';
  }
  if (asset.valuationMethod === 'Investment') return 'Investment';
  if (asset.valuationMethod === 'Hardware') return 'Asset_Hardware';
  if (asset.valuationMethod === 'Digital') return 'Asset_Digital';
  if (asset.valuationMethod === 'Knowledge') return 'Knowledge';
  if (asset.valuationMethod === 'Audience') return 'Audience';
  return asset.liquidType;
}

const CONDITION_FACTOR: Record<number, number> = {
  1: 0.3,
  2: 0.5,
  3: 0.7,
  4: 0.85,
  5: 1.0,
};

const SUBTYPE_DEPRECIATION: Record<string, number> = {
  PC: 0.18,
  Mobile: 0.25,
  Battery: 0.35,
  Medical: 0.3,
};

const IFRS_HAIRCUT: Record<string, number> = {
  L1: 1.0,
  L2: 0.9,
  L3: 0.75,
};

/**
 * CoreBalance 4.5.0 Smart Valuation Engine (IAS 38 & IFRS 13 Fair Value Hierarchy)
 * Exact mathematical parity with SVE!J1, SVE!K1, SVE!M1, SVE!R1, SVE!S1, SVE!U1.
 */
export function computeSVEAsset(
  asset: SVEAssetRecord,
  sysToday: string,
  staleAuditDays = 90,
): ComputedSVEAsset {
  // 1. Confidence Score (SVE!J1)
  let confidenceScore = 1;
  if (
    asset.valuationMethod === 'Digital' ||
    asset.valuationMethod === 'Knowledge' ||
    asset.valuationMethod === 'Audience'
  ) {
    const rawAvg = D(asset.docScore)
      .plus(D(asset.transferScore))
      .plus(D(asset.autoScore))
      .plus(D(asset.incomeScore))
      .div(4);
    confidenceScore = rawAvg.gt(1) ? round4(rawAvg.div(100)) : round4(rawAvg);
  }

  // 2. Age in Years from Acquisition Date to SYS_TODAY (SVE!K1)
  const diffDays = daysBetween(sysToday, asset.acquisitionDate);
  const ageYears = diffDays > 0 ? round2(D(diffDays).div(365.25)) : 0;

  // 3. Fair Value (SVE!M1)
  const cost = D(asset.historicalCost);
  const repl = D(asset.replacementCost);
  const effCost = repl.gt(0) ? repl : cost;
  const haircut = IFRS_HAIRCUT[asset.ifrsLevel] ?? 0.75;
  const condFactor = CONDITION_FACTOR[asset.conditionScore] ?? 0.85;
  const depRate = SUBTYPE_DEPRECIATION[asset.subType] ?? 0.18;

  let fairValue = 0;
  if (asset.assetState === 'Sold') {
    fairValue = round2(cost);
  } else if (asset.assetState === 'Archived' || asset.assetState === 'Usufruct') {
    fairValue = 0;
  } else {
    switch (asset.valuationMethod) {
      case 'Liquid':
        fairValue = round2(cost);
        break;
      case 'Investment':
        fairValue = round2(effCost);
        break;
      case 'Hardware': {
        if (asset.subType === 'Used_Market') {
          fairValue = round2(effCost);
        } else {
          const floor = effCost.times(0.12);
          const timeDecay = Math.pow(1 - depRate, ageYears);
          const depreciated = effCost.times(timeDecay).times(condFactor);
          fairValue = round2(depreciated.gt(floor) ? depreciated : floor);
        }
        break;
      }
      case 'Digital': {
        const qualityWeight = D(0.4).plus(D(0.6).times(confidenceScore));
        fairValue = round2(effCost.times(qualityWeight).times(haircut));
        break;
      }
      case 'Knowledge':
      case 'Audience': {
        const qualityWeight = D(0.5).plus(D(0.5).times(confidenceScore));
        fairValue = round2(effCost.times(qualityWeight).times(haircut));
        break;
      }
      default:
        fairValue = round2(effCost);
    }
  }

  // 4. Valuation Model & Unified Quality (SVE!R1 & SVE!S1)
  let valuationModel = 'General_Cost';
  if (asset.valuationMethod === 'Liquid') valuationModel = 'Cash_Ledger';
  else if (asset.valuationMethod === 'Investment') valuationModel = 'Market_Value';
  else if (asset.valuationMethod === 'Hardware') valuationModel = 'Depreciated_Cost_SVE4';
  else if (asset.valuationMethod === 'Digital') valuationModel = 'IFRS13_Replacement_Quality';
  else if (asset.valuationMethod === 'Knowledge' || asset.valuationMethod === 'Audience') {
    valuationModel = 'Brand_Audience_Equity';
  }

  let unifiedQuality = 1;
  if (asset.valuationMethod === 'Hardware') {
    unifiedQuality = condFactor;
  } else if (asset.valuationMethod !== 'Liquid' && asset.valuationMethod !== 'Investment') {
    unifiedQuality = confidenceScore > 0 ? confidenceScore : 0.5;
  }

  // 5. Audit Freshness Alert (SVE!U1)
  let auditAlert: 'verified' | 'stale' | 'unaudited' = 'unaudited';
  let auditAlertTextAr = '⚠️ غير مدقق';
  let daysSinceAudit: number | null = null;
  if (asset.lastAuditDate) {
    daysSinceAudit = Math.max(0, daysBetween(sysToday, asset.lastAuditDate));
    if (daysSinceAudit > staleAuditDays) {
      auditAlert = 'stale';
      auditAlertTextAr = `⚠️ يلزم التدقيق (>${staleAuditDays} يوم)`;
    } else {
      auditAlert = 'verified';
      auditAlertTextAr = '✅ مدقق';
    }
  }

  // 6. Extended SVE 4.5 Strategic, Liquidation & Zakat Metrics (SVE!Q1, Y1:AE1)
  const effectiveLiquidType = resolveEffectiveLiquidType(asset);
  const moatScalability = asset.moatScalability ?? 1;
  const prodImpact = asset.prodImpact ?? 3;
  const mentalLoad = asset.mentalLoad ?? 1;

  let liquidationValue = 0;
  if (asset.assetState === 'Active' && asset.subType !== 'Medical') {
    switch (asset.valuationMethod) {
      case 'Liquid':
        liquidationValue = fairValue;
        break;
      case 'Investment':
        liquidationValue = round2(D(fairValue).times(0.95));
        break;
      case 'Hardware':
        liquidationValue = round2(D(fairValue).times(0.65));
        break;
      case 'Digital':
        liquidationValue = round2(D(fairValue).times(0.45));
        break;
      case 'Knowledge':
      case 'Audience':
        liquidationValue = round2(D(fairValue).times(0.5));
        break;
      default:
        liquidationValue = 0;
    }
  }

  const strategicValue =
    asset.assetState === 'Sold' ||
    asset.assetState === 'Archived' ||
    asset.assetState === 'Usufruct'
      ? 0
      : round2(D(fairValue).times(Math.max(1, moatScalability)));

  let zakatClassAr = 'غير زكوي';
  if (asset.assetState === 'Usufruct') zakatClassAr = 'غير مملوك (لا زكاة)';
  else if (asset.assetState === 'Sold') zakatClassAr = 'مستبعد (تم البيع)';
  else if (asset.assetState === 'Archived') zakatClassAr = 'مؤرشف (لا زكاة)';
  else if (asset.valuationMethod === 'Liquid') zakatClassAr = 'نقدية زكوية (2.5%)';
  else if (asset.valuationMethod === 'Investment') zakatClassAr = 'أصل استثماري زكوي';
  else if (asset.valuationMethod === 'Hardware') zakatClassAr = 'عروض قنية (لا زكاة في الأصل)';
  else if (
    asset.valuationMethod === 'Digital' ||
    asset.valuationMethod === 'Knowledge' ||
    asset.valuationMethod === 'Audience'
  ) {
    zakatClassAr = 'عروض قنية (الزكاة في صافي الإيراد)';
  }

  return {
    ...asset,
    effectiveLiquidType,
    moatScalability,
    prodImpact,
    mentalLoad,
    confidenceScore,
    ageYears,
    fairValue,
    liquidationValue,
    strategicValue,
    zakatClassAr,
    valuationModel,
    unifiedQuality,
    auditAlert,
    auditAlertTextAr,
    daysSinceAudit,
  };
}
