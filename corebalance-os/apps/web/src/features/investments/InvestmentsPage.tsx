import React, { useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { fmtMoney, fmtPct, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const InvestmentsPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();

  const [activeTab, setActiveTab] = useState<'invst' | 'invlog' | 'inv_snap'>('invst');
  const [showHoldingForm, setShowHoldingForm] = useState(false);
  const [showOrderForm, setShowOrderForm] = useState(false);

  // Holding State
  const [platform, setPlatform] = useState('Thndr');
  const [linkedAssetId, setLinkedAssetId] = useState('');
  const [ticker, setTicker] = useState('GOLD:24K_EGP');
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState('Gold_Fund');
  const [currency, setCurrency] = useState<'EGP' | 'USD'>('EGP');
  const [manualPrice, setManualPrice] = useState('');
  const [shariahNote, setShariahNote] = useState('');

  // Order State (INVLOG)
  const [holdingId, setHoldingId] = useState('');
  const [orderType, setOrderType] = useState<'Buy' | 'Sell' | 'Opening' | 'Dividend'>('Buy');
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [amountBaseEgp, setAmountBaseEgp] = useState('');

  // Market Ticker Update
  const [gold24, setGold24] = useState('');
  const [usdRate, setUsdRate] = useState('');
  const [egx30, setEgx30] = useState('');
  const [egx33Shariah, setEgx33Shariah] = useState('');
  const [egx100, setEgx100] = useState('');

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { investments, marketRates } = workbook;

  const handleSaveHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertHolding({
      platform,
      linkedAssetId: linkedAssetId || workbook.assets[0]?.id,
      ticker,
      name,
      assetClass,
      currency,
      manualPrice: manualPrice ? Number(manualPrice) : null,
      lastPricedDate: workbook.settings.sysToday,
      priceSource: manualPrice ? 'manual' : 'live_feed',
      shariahNote,
    });
    await refreshWorkbook();
    setName('');
    setShariahNote('');
    setShowHoldingForm(false);
  };

  const handlePostOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.postInvestmentOrder({
      holdingId: holdingId || investments.holdings[0]?.id,
      orderDate: workbook.settings.sysToday,
      orderType,
      quantity: Number(quantity),
      unitPrice: Number(unitPrice),
      fee: 0,
      currency: 'EGP',
      amountBaseEgp: Number(amountBaseEgp),
      costBasisSoldEgp: 0,
    });
    await refreshWorkbook();
    setQuantity('');
    setAmountBaseEgp('');
    setShowOrderForm(false);
  };

  const handleUpdateRates = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateMarketRates({
      gold24kEgp: gold24 ? Number(gold24) : undefined,
      usdEgp: usdRate ? Number(usdRate) : undefined,
      egx30: egx30 ? Number(egx30) : undefined,
      egx33Shariah: egx33Shariah ? Number(egx33Shariah) : undefined,
      egx100: egx100 ? Number(egx100) : undefined,
    });
    await refreshWorkbook();
    setGold24('');
    setUsdRate('');
    setEgx30('');
    setEgx33Shariah('');
    setEgx100('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            محرك المحافظ الاستثمارية وسجل التداول والتوثيق (INVST + INVLOG + INV_SNAP)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            الكميات ومتوسط التكلفة والأرباح المحققة تُشتق من INVLOG، ومطابقة حية مع القيمة الدفترية في ASST.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              if (!linkedAssetId && workbook.assets[0]) setLinkedAssetId(workbook.assets[0].id);
              setShowHoldingForm(!showHoldingForm);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold px-3.5 py-2 text-xs"
          >
            <Plus size={15} />
            <span>ورقة مالية / صندوق</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!holdingId && investments.holdings[0]) setHoldingId(investments.holdings[0].id);
              setShowOrderForm(!showOrderForm);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold px-3.5 py-2 text-xs"
          >
            <Plus size={15} />
            <span>أمر شراء / بيع (INVLOG)</span>
          </button>
        </div>
      </div>

      {/* Portfolio KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">القيمة السوقية الحية</p>
          <p className="text-xl font-bold text-white num-mono mt-1">
            {fmtMoney(investments.totalMarketValueEgp, cur)}
          </p>
          <p className="text-[11px] num-mono text-slate-400 mt-1">
            ${investments.totalMarketValueUsd.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">التكلفة الشرائية (INVLOG)</p>
          <p className="text-xl font-bold text-slate-200 num-mono mt-1">
            {fmtMoney(investments.totalCostBasisEgp, cur)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">الربح/الخسارة غير المحققة</p>
          <p
            className={`text-xl font-bold num-mono mt-1 ${
              investments.totalUnrealizedPnlEgp >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {fmtMoney(investments.totalUnrealizedPnlEgp, cur)} ({fmtPct(investments.totalRoiPct)})
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">فرق السوق عن الدفتر (Mark-to-Market)</p>
          <p className="text-xl font-bold text-amber-300 num-mono mt-1">
            {fmtMoney(investments.markToMarketDiffEgp, cur)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            محقق: {fmtMoney(investments.realizedPnlEgp, cur)}
          </p>
        </div>
      </div>

      {/* Update Market Feed Bar */}
      <form
        onSubmit={handleUpdateRates}
        className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4 flex flex-wrap items-center gap-3 text-xs"
      >
        <span className="font-bold text-slate-300 flex items-center gap-1.5">
          <RefreshCw size={14} className="text-emerald-400" />
          تحديث أسعار السوق المرجعية:
        </span>
        <input
          type="number"
          step="0.01"
          value={gold24}
          onChange={(e) => setGold24(e.target.value)}
          placeholder={`ذهب 24K (الحالي: ${marketRates.gold24kEgp})`}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-white num-mono"
        />
        <input
          type="number"
          step="0.01"
          value={usdRate}
          onChange={(e) => setUsdRate(e.target.value)}
          placeholder={`USD/EGP (${marketRates.usdEgp})`}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-white num-mono w-36"
        />
        <input
          type="number"
          step="0.01"
          value={egx30}
          onChange={(e) => setEgx30(e.target.value)}
          placeholder={`EGX30 (${marketRates.egx30})`}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-white num-mono w-36"
        />
        <input
          type="number"
          step="0.01"
          value={egx33Shariah}
          onChange={(e) => setEgx33Shariah(e.target.value)}
          placeholder={`EGX33 (${marketRates.egx33Shariah})`}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-white num-mono w-36"
        />
        <input
          type="number"
          step="0.01"
          value={egx100}
          onChange={(e) => setEgx100(e.target.value)}
          placeholder={`EGX100 (${marketRates.egx100})`}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-white num-mono w-36"
        />
        <button
          type="submit"
          className="rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold px-3.5 py-1.5"
        >
          تحديث التسعير اللحظي
        </button>
      </form>

      {/* 3-Tab Switcher: INVST | INVLOG | INV_SNAP */}
      <div className="flex gap-2 overflow-x-auto">
        {(
          [
            { id: 'invst', label: `📊 المحفظة والمقتنيات (INVST: ${investments.holdings.length})` },
            { id: 'invlog', label: `🧾 سجل أوامر التداول (INVLOG: ${investments.orders.length})` },
            { id: 'inv_snap', label: '📑 وثيقة لقطة المحفظة (INV_SNAP)' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-[#0d1421] border border-slate-800 text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {showHoldingForm && (
        <form
          onSubmit={handleSaveHolding}
          className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 grid sm:grid-cols-4 gap-3 text-xs"
        >
          <input
            type="text"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            placeholder="المنصة (Thndr / Binance / Telda)"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
            required
          />
          <select
            value={linkedAssetId}
            onChange={(e) => setLinkedAssetId(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            {workbook.assets.map((a) => (
              <option key={a.id} value={a.id}>
                ربط بأصل ASST: [{a.code}] {a.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            placeholder="Ticker (NASDAQ:NVDA / GOLD:24K_EGP)"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم الأصل / الصندوق"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
            required
          />
          <select
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="Gold_Fund">Gold Fund</option>
            <option value="EGX_Stock">EGX Stock</option>
            <option value="US_Stock">US Stock</option>
            <option value="Crypto">Crypto</option>
            <option value="Equity_Fund">Equity Fund</option>
            <option value="Fixed_Income">Fixed Income</option>
            <option value="Stablecoin">Stablecoin</option>
            <option value="Cash">Cash</option>
          </select>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as 'EGP' | 'USD')}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
          >
            <option value="EGP">EGP</option>
            <option value="USD">USD</option>
          </select>
          <input
            type="number"
            step="0.0001"
            value={manualPrice}
            onChange={(e) => setManualPrice(e.target.value)}
            placeholder="سعر وحدة يدوي (اختياري)"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
          />
          <input
            type="text"
            value={shariahNote}
            onChange={(e) => setShariahNote(e.target.value)}
            placeholder="ملاحظة التوافق الشرعي (اختياري)"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white sm:col-span-3"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-500 text-slate-950 font-bold py-2"
          >
            حفظ الأصل الاستثماري
          </button>
        </form>
      )}

      {showOrderForm && investments.holdings.length > 0 && (
        <form
          onSubmit={handlePostOrder}
          className="rounded-3xl border border-emerald-500/30 bg-[#0d1421] p-5 grid sm:grid-cols-5 gap-3 text-xs"
        >
          <select
            value={holdingId}
            onChange={(e) => setHoldingId(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            {investments.holdings.map((h) => (
              <option key={h.id} value={h.id}>
                [{h.code}] {h.name} ({h.platform})
              </option>
            ))}
          </select>
          <select
            value={orderType}
            onChange={(e) => setOrderType(e.target.value as typeof orderType)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="Buy">شراء (Buy)</option>
            <option value="Sell">بيع (Sell)</option>
            <option value="Opening">رصيد افتتاحي (Opening)</option>
            <option value="Dividend">توزيع أرباح (Dividend)</option>
          </select>
          <input
            type="number"
            step="0.000001"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="الكمية / الوثائق"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <input
            type="number"
            step="0.0001"
            value={unitPrice}
            onChange={(e) => setUnitPrice(e.target.value)}
            placeholder="سعر الوحدة"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <input
            type="number"
            step="0.01"
            value={amountBaseEgp}
            onChange={(e) => setAmountBaseEgp(e.target.value)}
            placeholder={`الإجمالي بـ ${cur}`}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <button
            type="submit"
            className="sm:col-span-5 rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
          >
            ترحيل الأمر في INVLOG
          </button>
        </form>
      )}

      {/* TAB 1: INVST Holdings + Asset Classes + Platform Reconciliation */}
      {activeTab === 'invst' && (
        <>
          <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
                <tr>
                  <th className="p-3.5 text-start">الكود</th>
                  <th className="p-3.5 text-start">المنصة</th>
                  <th className="p-3.5 text-start">الأصل / الصندوق</th>
                  <th className="p-3.5 text-start">الكمية (INVLOG)</th>
                  <th className="p-3.5 text-start">السعر الحالي</th>
                  <th className="p-3.5 text-start">التكلفة</th>
                  <th className="p-3.5 text-start">القيمة السوقية</th>
                  <th className="p-3.5 text-start">الربح / العائد</th>
                  <th className="p-3.5 text-start">مصدر وتاريخ السعر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {investments.holdings.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-500">
                      لا توجد مقتنيات استثمارية مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  investments.holdings.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-900/40">
                      <td className="p-3.5 num-mono font-bold text-slate-300">{h.code}</td>
                      <td className="p-3.5 font-semibold text-sky-300">{h.platform}</td>
                      <td className="p-3.5 font-bold text-white">
                        {h.name}
                        <span className="block text-[10px] num-mono text-slate-500">
                          {h.ticker} • {h.assetClass}{h.shariahNote ? ` • ${h.shariahNote}` : ''}
                        </span>
                      </td>
                      <td className="p-3.5 num-mono text-slate-200">{h.netQuantity}</td>
                      <td className="p-3.5 num-mono text-slate-200">
                        {h.liveUnitPrice} {h.currency}
                      </td>
                      <td className="p-3.5 num-mono text-slate-300">{fmtMoney(h.costBasisEgp, cur)}</td>
                      <td className="p-3.5 num-mono font-bold text-white">
                        {fmtMoney(h.marketValueEgp, cur)}
                        <span className="block text-[10px] text-slate-400 font-normal">
                          ${h.marketValueUsd.toLocaleString('en-US')} • {fmtPct(h.weightPct)}
                        </span>
                      </td>
                      <td
                        className={`p-3.5 num-mono font-semibold ${
                          h.unrealizedPnlEgp >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {fmtMoney(h.unrealizedPnlEgp, cur)} ({fmtPct(h.roiPct)})
                      </td>
                      <td className="p-3.5 text-[11px] text-slate-400">
                        {h.effectivePriceSource} • {h.effectiveLastPricedDate ?? '—'}
                        {h.isStalePrice && <span className="block text-amber-400">⚠️ سعر قديم</span>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Asset Class Allocation */}
          {investments.assetClasses.length > 0 && (
            <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">توزيع المحفظة حسب فئة الأصل (Asset Class Allocation)</h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {investments.assetClasses.map((ac) => (
                  <div key={ac.assetClass} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1">
                    <div className="flex justify-between font-bold text-white">
                      <span>{ac.assetClass}</span>
                      <span className="num-mono text-emerald-300">{fmtPct(ac.weightPct)}</span>
                    </div>
                    <p className="num-mono text-slate-200 font-bold">{fmtMoney(ac.marketValueEgp, cur)}</p>
                    <p className={`text-[11px] num-mono ${ac.unrealizedPnlEgp >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      P&L: {fmtMoney(ac.unrealizedPnlEgp, cur)} ({fmtPct(ac.roiPct)})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Platform Reconciliation vs ASST Book Balance */}
          {investments.platforms.length > 0 && (
            <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">
                مطابقة المنصات الاستثمارية مع الرصيد الدفتري في ASST (Book vs Market — EGP / USD)
              </h3>
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                {investments.platforms.map((p) => (
                  <div
                    key={`${p.platform}-${p.linkedAssetId}`}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5"
                  >
                    <div className="flex justify-between font-bold text-white">
                      <span>{p.platform}</span>
                      <span className="num-mono text-sky-300">[{p.linkedAssetCode}]</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>الدفتر (ASST):</span>
                      <span className="num-mono text-slate-200">{fmtMoney(p.bookValueEgp, cur)}</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>السوق الحي:</span>
                      <span className="num-mono text-emerald-300">
                        {fmtMoney(p.marketValueEgp, cur)} (${p.marketValueUsd.toLocaleString('en-US')})
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>فارق التقييم:</span>
                      <span className="num-mono text-amber-300">
                        {fmtMoney(p.revaluationDiffEgp, cur)} ({fmtPct(p.bookVsMarketDiffPct)})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: INVLOG Full Orders Table */}
      {activeTab === 'invlog' && (
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
              <tr>
                <th className="p-3.5 text-start">التاريخ</th>
                <th className="p-3.5 text-start">الأصل / المنصة</th>
                <th className="p-3.5 text-start">النوع</th>
                <th className="p-3.5 text-start">الكمية</th>
                <th className="p-3.5 text-start">سعر الوحدة</th>
                <th className="p-3.5 text-start">الإجمالي ({cur})</th>
                <th className="p-3.5 text-start">ملاحظة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {investments.orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    لا توجد أوامر مسجلة في INVLOG بعد.
                  </td>
                </tr>
              ) : (
                investments.orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-900/40">
                    <td className="p-3.5 num-mono text-slate-300">{o.orderDate}</td>
                    <td className="p-3.5 font-bold text-white">
                      [{o.holdingCode}] {o.holdingName}
                      <span className="block text-[10px] text-slate-400">{o.platform} • {o.holdingTicker}</span>
                    </td>
                    <td className="p-3.5">
                      <span className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        o.orderType === 'Sell' ? 'bg-rose-500/15 text-rose-300' :
                        o.orderType === 'Dividend' ? 'bg-amber-500/15 text-amber-300' :
                        'bg-emerald-500/15 text-emerald-300'
                      }`}>
                        {o.orderType}
                      </span>
                    </td>
                    <td className="p-3.5 num-mono text-slate-200">{o.quantity}</td>
                    <td className="p-3.5 num-mono text-slate-300">{o.unitPrice} {o.currency}</td>
                    <td className="p-3.5 num-mono font-bold text-white">{fmtMoney(o.amountBaseEgp, cur)}</td>
                    <td className="p-3.5 text-slate-400">{o.note || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: INV_SNAP Executive Portfolio Snapshot Document */}
      {activeTab === 'inv_snap' && (
        <div className="rounded-3xl border border-emerald-500/25 bg-[#0d1421] p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">وثيقة لقطة المحفظة الاستثمارية (INV_SNAP)</h2>
              <p className="text-slate-400 num-mono mt-0.5">
                تاريخ اللقطة: {investments.invSnap.asOfDate} • سعر الصرف: {investments.invSnap.usdEgpRate} EGP/USD • ذهب 24K: {investments.invSnap.gold24kEgp}
              </p>
            </div>
            <div className="flex gap-2 num-mono">
              <span className="rounded-xl bg-slate-900 px-3 py-1.5 text-emerald-300">
                مقتنيات نشطة: {investments.invSnap.activeHoldingsCount}
              </span>
              <span className="rounded-xl bg-slate-900 px-3 py-1.5 text-sky-300">
                منصات: {investments.invSnap.platformsCount}
              </span>
              <span className="rounded-xl bg-slate-900 px-3 py-1.5 text-amber-300">
                أسعار قديمة: {investments.invSnap.stalePricesCount}
              </span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-slate-900/80 p-4">
              <p className="text-slate-400">إجمالي القيمة السوقية</p>
              <p className="text-lg font-bold num-mono text-white mt-1">{fmtMoney(investments.invSnap.totalMarketValueEgp, cur)}</p>
              <p className="text-[11px] num-mono text-slate-400">${investments.invSnap.totalMarketValueUsd.toLocaleString('en-US')}</p>
            </div>
            <div className="rounded-2xl bg-slate-900/80 p-4">
              <p className="text-slate-400">إجمالي التكلفة</p>
              <p className="text-lg font-bold num-mono text-slate-200 mt-1">{fmtMoney(investments.invSnap.totalCostBasisEgp, cur)}</p>
            </div>
            <div className="rounded-2xl bg-slate-900/80 p-4">
              <p className="text-slate-400">الأرباح غير المحققة / المحققة</p>
              <p className="text-lg font-bold num-mono text-emerald-400 mt-1">
                {fmtMoney(investments.invSnap.totalUnrealizedPnlEgp, cur)} ({fmtPct(investments.invSnap.totalRoiPct)})
              </p>
              <p className="text-[11px] num-mono text-slate-400">محقق: {fmtMoney(investments.invSnap.realizedPnlEgp, cur)}</p>
            </div>
            <div className="rounded-2xl bg-slate-900/80 p-4">
              <p className="text-slate-400">الدفتر مقابل السوق</p>
              <p className="text-lg font-bold num-mono text-amber-300 mt-1">{fmtMoney(investments.invSnap.markToMarketDiffEgp, cur)}</p>
              <p className="text-[11px] num-mono text-slate-400">دفتر ASST: {fmtMoney(investments.invSnap.totalBookValueEgp, cur)}</p>
            </div>
          </div>

          {investments.invSnap.topHoldings.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-bold text-white">أكبر المراكز الاستثمارية (Top Holdings)</h3>
              <div className="divide-y divide-slate-800/70 rounded-2xl border border-slate-800 bg-slate-950/40">
                {investments.invSnap.topHoldings.map((th) => (
                  <div key={th.code} className="px-4 py-2.5 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-white">[{th.code}] {th.name}</span>
                      <span className="text-slate-400 ms-2">({th.platform} • {th.assetClass})</span>
                    </div>
                    <div className="text-end num-mono">
                      <span className="font-bold text-white">{fmtMoney(th.marketValueEgp, cur)}</span>
                      <span className="text-slate-400 ms-2">({fmtPct(th.weightPct)})</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
