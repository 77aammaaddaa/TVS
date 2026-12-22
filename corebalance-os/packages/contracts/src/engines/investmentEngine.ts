import { D, daysBetween, dDiv, round2, round4, round8 } from '../money.js';
import type {
  InvestmentHoldingRecord,
  InvestmentOrderRecord,
  MarketRates,
} from '../schemas.js';
import type { DerivedAsset } from './ledgerEngine.js';

export interface DerivedHolding extends InvestmentHoldingRecord {
  netQuantity: number;
  liveUnitPrice: number;
  costBasisEgp: number;
  marketValueEgp: number;
  marketValueUsd: number;
  unrealizedPnlEgp: number;
  roiPct: number;
  weightPct: number;
  effectiveLastPricedDate: string | null;
  effectivePriceSource: 'live_feed' | 'manual' | 'fallback';
  isStalePrice: boolean;
  isUnpricedOne: boolean;
}

export interface PlatformReconciliationRow {
  platform: string;
  linkedAssetId: string;
  linkedAssetCode: string;
  linkedAssetName: string;
  bookValueEgp: number;
  costBasisEgp: number;
  marketValueEgp: number;
  marketValueUsd: number;
  unrealizedPnlEgp: number;
  roiPct: number;
  revaluationDiffEgp: number;
  bookVsMarketDiffPct: number;
}

export interface AssetClassAllocationRow {
  assetClass: string;
  costBasisEgp: number;
  marketValueEgp: number;
  unrealizedPnlEgp: number;
  roiPct: number;
  weightPct: number;
}

export interface DerivedInvestmentOrder extends InvestmentOrderRecord {
  holdingCode: string;
  holdingTicker: string;
  holdingName: string;
  platform: string;
}

export interface InvestmentPortfolioDocSnapshot {
  asOfDate: string;
  usdEgpRate: number;
  gold24kEgp: number;
  totalMarketValueEgp: number;
  totalMarketValueUsd: number;
  totalCostBasisEgp: number;
  totalUnrealizedPnlEgp: number;
  totalRoiPct: number;
  realizedPnlEgp: number;
  totalBookValueEgp: number;
  markToMarketDiffEgp: number;
  activeHoldingsCount: number;
  stalePricesCount: number;
  platformsCount: number;
  topHoldings: Array<{
    code: string;
    ticker: string;
    name: string;
    platform: string;
    assetClass: string;
    marketValueEgp: number;
    marketValueUsd: number;
    roiPct: number;
    weightPct: number;
  }>;
}

export interface ComputedInvestmentPortfolio {
  holdings: DerivedHolding[];
  orders: DerivedInvestmentOrder[];
  platforms: PlatformReconciliationRow[];
  assetClasses: AssetClassAllocationRow[];
  invSnap: InvestmentPortfolioDocSnapshot;
  totalMarketValueEgp: number;
  totalMarketValueUsd: number;
  totalCostBasisEgp: number;
  totalUnrealizedPnlEgp: number;
  totalRoiPct: number;
  totalBookValueEgp: number;
  markToMarketDiffEgp: number;
  realizedPnlEgp: number;
  goldHoldingsValueEgp: number;
}

/**
 * CoreBalance 4.5.0 Investment Engine (INVST + INVLOG)
 * Aggregates buy/sell/opening orders, computes live/fallback/manual valuations,
 * and reconciles platform market values against ASST book balances.
 */
export function computeInvestmentPortfolio(params: {
  holdings: InvestmentHoldingRecord[];
  orders: InvestmentOrderRecord[];
  derivedAssets: DerivedAsset[];
  marketRates: MarketRates;
  sysToday: string;
  stalePriceDays: number;
}): ComputedInvestmentPortfolio {
  const { holdings, orders, derivedAssets, marketRates, sysToday, stalePriceDays } = params;

  const usdEgp = marketRates.usdEgp > 0 ? marketRates.usdEgp : 53.32;
  const assetById = new Map(derivedAssets.map((a) => [a.id, a]));

  // 1. Aggregate INVLOG per holding + total realized P&L
  const qtyByHolding = new Map<string, ReturnType<typeof D>>();
  const costByHolding = new Map<string, ReturnType<typeof D>>();
  let realizedPnlAcc = D(0);

  const chronological = [...orders].sort((a, b) => a.orderDate.localeCompare(b.orderDate));
  for (const ord of chronological) {
    const q = D(ord.quantity);
    const amtEgp = D(ord.amountBaseEgp);
    const costSold = D(ord.costBasisSoldEgp);

    if (ord.orderType === 'Sell') {
      const heldQty = qtyByHolding.get(ord.holdingId) ?? D(0);
      const heldCost = costByHolding.get(ord.holdingId) ?? D(0);
      // No explicit cost: remove the average cost of the units sold
      let removed = costSold;
      if (!removed.gt(0) && heldQty.gt(0)) {
        removed = heldCost.times(q.gt(heldQty) ? heldQty : q).div(heldQty).round(2);
      }
      qtyByHolding.set(ord.holdingId, heldQty.minus(q));
      costByHolding.set(ord.holdingId, heldCost.minus(removed));
      realizedPnlAcc = realizedPnlAcc.plus(amtEgp.minus(removed));
    } else if (ord.orderType === 'Dividend') {
      realizedPnlAcc = realizedPnlAcc.plus(amtEgp);
    } else {
      // Opening or Buy
      qtyByHolding.set(ord.holdingId, (qtyByHolding.get(ord.holdingId) ?? D(0)).plus(q));
      costByHolding.set(ord.holdingId, (costByHolding.get(ord.holdingId) ?? D(0)).plus(amtEgp));
    }
  }

  // 2. Price each holding
  const prelimHoldings = holdings.map((h) => {
    const netQuantity = round8(qtyByHolding.get(h.id) ?? 0);
    const costBasisEgp = Math.max(0, round2(costByHolding.get(h.id) ?? 0));

    const feed = marketRates.tickers[h.ticker];
    let liveUnitPrice = 1;
    let effectivePriceSource: 'live_feed' | 'manual' | 'fallback' = h.priceSource;
    let effectiveLastPricedDate = h.lastPricedDate;

    if (h.assetClass === 'Cash' || h.assetClass === 'Stablecoin') {
      liveUnitPrice = h.manualPrice && h.manualPrice > 0 ? h.manualPrice : 1;
      effectivePriceSource = 'live_feed';
      effectiveLastPricedDate = sysToday;
    } else {
      // Newest real price wins; built-in fallback prices only fill the gaps
      const hasManual = (h.manualPrice ?? 0) > 0;
      const feedDate = feed?.updatedAt.slice(0, 10) ?? '';
      const feedIsReal = !!feed && feed.price > 0 && feed.source !== 'fallback';
      const manualIsNewer = hasManual && (h.lastPricedDate ?? '') > feedDate;
      if (feedIsReal && !manualIsNewer) {
        liveUnitPrice = feed!.price;
        effectivePriceSource = feed!.source;
        effectiveLastPricedDate = feedDate || null;
      } else if (hasManual) {
        liveUnitPrice = h.manualPrice!;
        effectivePriceSource = h.priceSource === 'fallback' ? 'fallback' : 'manual';
      } else if (feed && feed.price > 0) {
        liveUnitPrice = feed.price;
        effectivePriceSource = 'fallback';
        effectiveLastPricedDate = feedDate || null;
      }
    }

    const fxMultiplier =
      h.currency === 'USD'
        ? usdEgp
        : h.currency === 'SAR'
          ? marketRates.sarEgp
          : h.currency === 'AED'
            ? marketRates.aedEgp
            : 1;

    const marketValueEgp = round2(D(netQuantity).times(liveUnitPrice).times(fxMultiplier));
    const marketValueUsd =
      h.currency === 'USD'
        ? round2(D(netQuantity).times(liveUnitPrice))
        : round2(dDiv(marketValueEgp, usdEgp, 0));
    const unrealizedPnlEgp = round2(D(marketValueEgp).minus(costBasisEgp));
    const roiPct = costBasisEgp > 0 ? round4(dDiv(unrealizedPnlEgp, costBasisEgp, 0)) : 0;

    const isStalePrice =
      netQuantity !== 0 &&
      h.assetClass !== 'Cash' &&
      h.assetClass !== 'Stablecoin' &&
      (!effectiveLastPricedDate || daysBetween(sysToday, effectiveLastPricedDate) > stalePriceDays);

    const isUnpricedOne =
      netQuantity !== 0 &&
      h.assetClass !== 'Cash' &&
      h.assetClass !== 'Stablecoin' &&
      liveUnitPrice === 1;

    return {
      ...h,
      netQuantity,
      liveUnitPrice,
      costBasisEgp,
      marketValueEgp,
      marketValueUsd,
      unrealizedPnlEgp,
      roiPct,
      weightPct: 0,
      effectiveLastPricedDate,
      effectivePriceSource,
      isStalePrice,
      isUnpricedOne,
    };
  });

  const totalMarketValueEgp = round2(
    prelimHoldings.reduce((acc, h) => acc.plus(h.marketValueEgp), D(0)),
  );
  const totalMarketValueUsd = round2(
    prelimHoldings.reduce((acc, h) => acc.plus(h.marketValueUsd), D(0)),
  );
  const totalCostBasisEgp = round2(
    prelimHoldings.reduce((acc, h) => acc.plus(h.costBasisEgp), D(0)),
  );

  const derivedHoldings: DerivedHolding[] = prelimHoldings.map((h) => ({
    ...h,
    weightPct: totalMarketValueEgp > 0 ? round4(dDiv(h.marketValueEgp, totalMarketValueEgp, 0)) : 0,
  }));

  // 3. Platform Reconciliation vs ASST Book Balance (Dynamic platforms, zero hardcoded Binance/Thndr/Telda!)
  const platformsMap = new Map<
    string,
    { linkedAssetId: string; cost: ReturnType<typeof D>; mktEgp: ReturnType<typeof D>; mktUsd: ReturnType<typeof D> }
  >();
  for (const h of derivedHoldings) {
    const key = `${h.platform}::${h.linkedAssetId}`;
    const curr = platformsMap.get(key) ?? {
      linkedAssetId: h.linkedAssetId,
      cost: D(0),
      mktEgp: D(0),
      mktUsd: D(0),
    };
    curr.cost = curr.cost.plus(h.costBasisEgp);
    curr.mktEgp = curr.mktEgp.plus(h.marketValueEgp);
    curr.mktUsd = curr.mktUsd.plus(h.marketValueUsd);
    platformsMap.set(key, curr);
  }

  const countedBookAssets = new Set<string>();
  let totalBookAcc = D(0);

  const platforms: PlatformReconciliationRow[] = Array.from(platformsMap.entries()).map(
    ([key, val]) => {
      const platform = key.split('::')[0] ?? 'Portfolio';
      const linkedAsset = assetById.get(val.linkedAssetId);
      const bookValueEgp = linkedAsset?.currentValue ?? 0;
      if (linkedAsset && !countedBookAssets.has(linkedAsset.id)) {
        countedBookAssets.add(linkedAsset.id);
        totalBookAcc = totalBookAcc.plus(bookValueEgp);
      }
      const costBasisEgp = round2(val.cost);
      const marketValueEgp = round2(val.mktEgp);
      const marketValueUsd = round2(val.mktUsd);
      const unrealizedPnlEgp = round2(D(marketValueEgp).minus(costBasisEgp));
      const revaluationDiffEgp = round2(D(marketValueEgp).minus(bookValueEgp));
      const bookVsMarketDiffPct =
        bookValueEgp > 0 ? round4(Math.abs(dDiv(revaluationDiffEgp, bookValueEgp, 0))) : 0;

      return {
        platform,
        linkedAssetId: val.linkedAssetId,
        linkedAssetCode: linkedAsset?.code ?? '—',
        linkedAssetName: linkedAsset?.name ?? platform,
        bookValueEgp,
        costBasisEgp,
        marketValueEgp,
        marketValueUsd,
        unrealizedPnlEgp,
        roiPct: costBasisEgp > 0 ? round4(dDiv(unrealizedPnlEgp, costBasisEgp, 0)) : 0,
        revaluationDiffEgp,
        bookVsMarketDiffPct,
      };
    },
  );

  // 4. Asset Class Allocation
  const classMap = new Map<string, { cost: ReturnType<typeof D>; mkt: ReturnType<typeof D> }>();
  for (const h of derivedHoldings) {
    const c = classMap.get(h.assetClass) ?? { cost: D(0), mkt: D(0) };
    c.cost = c.cost.plus(h.costBasisEgp);
    c.mkt = c.mkt.plus(h.marketValueEgp);
    classMap.set(h.assetClass, c);
  }
  const assetClasses: AssetClassAllocationRow[] = Array.from(classMap.entries()).map(
    ([assetClass, c]) => {
      const costBasisEgp = round2(c.cost);
      const marketValueEgp = round2(c.mkt);
      const unrealizedPnlEgp = round2(D(marketValueEgp).minus(costBasisEgp));
      return {
        assetClass,
        costBasisEgp,
        marketValueEgp,
        unrealizedPnlEgp,
        roiPct: costBasisEgp > 0 ? round4(dDiv(unrealizedPnlEgp, costBasisEgp, 0)) : 0,
        weightPct:
          totalMarketValueEgp > 0 ? round4(dDiv(marketValueEgp, totalMarketValueEgp, 0)) : 0,
      };
    },
  );

  const totalBookValueEgp = round2(totalBookAcc);
  const totalUnrealizedPnlEgp = round2(D(totalMarketValueEgp).minus(totalCostBasisEgp));
  const goldHoldingsValueEgp = round2(
    derivedHoldings
      .filter((h) => h.assetClass === 'Gold_Fund')
      .reduce((acc, h) => acc.plus(h.marketValueEgp), D(0)),
  );

  const holdingById = new Map(holdings.map((h) => [h.id, h]));
  const derivedOrders: DerivedInvestmentOrder[] = [...orders]
    .sort((a, b) => b.orderDate.localeCompare(a.orderDate))
    .map((o) => {
      const h = holdingById.get(o.holdingId);
      return {
        ...o,
        holdingCode: h?.code ?? '—',
        holdingTicker: h?.ticker ?? '—',
        holdingName: h?.name ?? o.holdingId,
        platform: h?.platform ?? '—',
      };
    });

  const totalRoiPct =
    totalCostBasisEgp > 0 ? round4(dDiv(totalUnrealizedPnlEgp, totalCostBasisEgp, 0)) : 0;
  const markToMarketDiffEgp = round2(D(totalMarketValueEgp).minus(totalBookValueEgp));
  const realizedPnlEgp = round2(realizedPnlAcc);

  // 5. INV_SNAP — Portfolio Executive Documentation Snapshot (20th Sheet Tab)
  const invSnap: InvestmentPortfolioDocSnapshot = {
    asOfDate: sysToday,
    usdEgpRate: usdEgp,
    gold24kEgp: marketRates.gold24kEgp,
    totalMarketValueEgp,
    totalMarketValueUsd,
    totalCostBasisEgp,
    totalUnrealizedPnlEgp,
    totalRoiPct,
    realizedPnlEgp,
    totalBookValueEgp,
    markToMarketDiffEgp,
    activeHoldingsCount: derivedHoldings.filter((h) => h.status === 'Active' && h.netQuantity > 0).length,
    stalePricesCount: derivedHoldings.filter((h) => h.isStalePrice).length,
    platformsCount: platforms.length,
    topHoldings: [...derivedHoldings]
      .filter((h) => h.marketValueEgp > 0)
      .sort((a, b) => b.marketValueEgp - a.marketValueEgp)
      .slice(0, 10)
      .map((h) => ({
        code: h.code,
        ticker: h.ticker,
        name: h.name,
        platform: h.platform,
        assetClass: h.assetClass,
        marketValueEgp: h.marketValueEgp,
        marketValueUsd: h.marketValueUsd,
        roiPct: h.roiPct,
        weightPct: h.weightPct,
      })),
  };

  return {
    holdings: derivedHoldings,
    orders: derivedOrders,
    platforms,
    assetClasses,
    invSnap,
    totalMarketValueEgp,
    totalMarketValueUsd,
    totalCostBasisEgp,
    totalUnrealizedPnlEgp,
    totalRoiPct,
    totalBookValueEgp,
    markToMarketDiffEgp,
    realizedPnlEgp,
    goldHoldingsValueEgp,
  };
}
