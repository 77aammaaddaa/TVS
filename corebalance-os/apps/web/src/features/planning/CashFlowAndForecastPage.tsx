import React, { useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { fmtMoney, fmtPct, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const CashFlowAndForecastPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const [sourceName, setSourceName] = useState('');
  const [baseAmount, setBaseAmount] = useState('');
  const [expectedDate, setExpectedDate] = useState('2027-01-15');
  const [certaintyPct, setCertaintyPct] = useState('0.85');
  const [entityId, setEntityId] = useState('');

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { planning } = workbook;
  const bridge = planning.reconciliationBridge;

  const handleAddForecast = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertForecast({
      sourceName,
      baseAmount: Number(baseAmount),
      expectedDate,
      certaintyPct: Number(certaintyPct),
      entityId: entityId || workbook.entities[0]?.id,
      sourceType: 'Receivable',
    });
    await refreshWorkbook();
    setSourceName('');
    setBaseAmount('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">
          التدفقات النقدية، التوقعات المرجحة بالمخاطر، وجسر المطابقة الموحد (FLOW + FCST)
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          متوسط الدخل التشغيلي (90 يوم): {fmtMoney(planning.avgCoreMonthlyIncome90d, cur)} | متوسط الحرق الشهري:{' '}
          {fmtMoney(planning.avgCoreMonthlyBurn90d, cur)}
        </p>
      </div>

      {/* Zero-Variance Cash Flow Reconciliation Bridge */}
      <div className="rounded-3xl border border-emerald-500/30 bg-[#0d1421] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">
            ⚖️ جسر مطابقة قائمة التدفقات النقدية الموحدة مع الميزانية (IFRS Cash Bridge)
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold ${
              bridge.isReconciled
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            <CheckCircle2 size={14} />
            {bridge.isReconciled
              ? 'تطابق محاسبي 100% بالمليم (Variance = 0.00)'
              : `يوجد فارق: ${bridge.reconciliationVariance}`}
          </span>
        </div>

        <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="rounded-2xl bg-slate-900 p-3.5">
            <p className="text-[10px] text-slate-400">1. رصيد السيولة أول المدة</p>
            <p className="num-mono font-bold text-white mt-1">
              {fmtMoney(bridge.openingCurrentCashBalance, cur)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900 p-3.5">
            <p className="text-[10px] text-slate-400">2. (+) صافي التدفق التشغيلي</p>
            <p className="num-mono font-bold text-emerald-300 mt-1">
              {fmtMoney(bridge.netOperatingCashFlow, cur)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900 p-3.5">
            <p className="text-[10px] text-slate-400">3. (+) تسييل أصول غير متداولة</p>
            <p className="num-mono font-bold text-sky-300 mt-1">
              {fmtMoney(bridge.fixedAssetLiquidationInflows, cur)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900 p-3.5">
            <p className="text-[10px] text-slate-400">4. (-) صافي تحويلات للاستثمار</p>
            <p className="num-mono font-bold text-purple-300 mt-1">
              {fmtMoney(bridge.netInvestmentAccountTransfers, cur)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900 p-3.5">
            <p className="text-[10px] text-slate-400">5. (=) الرصيد الدفتري المحسوب</p>
            <p className="num-mono font-bold text-white mt-1">
              {fmtMoney(bridge.calculatedEndingLiquid, cur)}
            </p>
          </div>
          <div className="rounded-2xl bg-emerald-950/30 border border-emerald-500/20 p-3.5">
            <p className="text-[10px] text-emerald-300">6. السيولة الفعلية في EQTY</p>
            <p className="num-mono font-bold text-emerald-300 mt-1">
              {fmtMoney(bridge.actualBalanceSheetLiquid, cur)}
            </p>
          </div>
        </div>
      </div>

      {/* Add Receivable / Installment Forecast (IFRS 9 Certainty Weighting) */}
      <form
        onSubmit={handleAddForecast}
        className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 grid sm:grid-cols-5 gap-3 text-xs"
      >
        <input
          type="text"
          value={sourceName}
          onChange={(e) => setSourceName(e.target.value)}
          placeholder="مصدر المستحق / الدفعة المتوقعة"
          className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
          required
        />
        <input
          type="number"
          value={baseAmount}
          onChange={(e) => setBaseAmount(e.target.value)}
          placeholder="المبلغ المتوقع"
          className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
          required
        />
        <input
          type="date"
          value={expectedDate}
          onChange={(e) => setExpectedDate(e.target.value)}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
          required
        />
        <input
          type="number"
          step="0.05"
          min="0"
          max="1"
          value={certaintyPct}
          onChange={(e) => setCertaintyPct(e.target.value)}
          placeholder="نسبة اليقين (0.85)"
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
        />
        <button
          type="submit"
          className="rounded-xl bg-emerald-500 text-slate-950 font-bold py-2 flex items-center justify-center gap-1"
        >
          <Plus size={15} />
          <span>إضافة توقع تحصيل</span>
        </button>
      </form>

      {/* 6-Month Forward Liquidity Runway */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <div className="p-4 border-b border-slate-800 font-bold text-sm text-white">
          مسار السيولة التراكمي لـ 6 أشهر قادمة (Forward Cumulative Runway)
        </div>
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الفترة</th>
              <th className="p-3.5 text-start">متحصلات مرجحة (FCST)</th>
              <th className="p-3.5 text-start">دخل تشغيلي متوقع</th>
              <th className="p-3.5 text-start">سداد ديون مجدولة</th>
              <th className="p-3.5 text-start">مصروف تشغيلي متوقع</th>
              <th className="p-3.5 text-start">صافي التدفق</th>
              <th className="p-3.5 text-start">الرصيد التراكمي المتوقع</th>
              <th className="p-3.5 text-start">تقييم الملاءة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {planning.forwardLiquidity.map((f) => (
              <tr key={f.periodLabel}>
                <td className="p-3.5 font-bold text-white num-mono">{f.periodLabel}</td>
                <td className="p-3.5 num-mono text-sky-300">
                  {fmtMoney(f.forecastReceivablesIn, cur)}
                </td>
                <td className="p-3.5 num-mono text-emerald-300">
                  {fmtMoney(f.expectedOperatingIn, cur)}
                </td>
                <td className="p-3.5 num-mono text-rose-300">
                  {fmtMoney(f.scheduledDebtsOut, cur)}
                </td>
                <td className="p-3.5 num-mono text-slate-300">
                  {fmtMoney(f.expectedOperatingOut, cur)}
                </td>
                <td
                  className={`p-3.5 num-mono font-bold ${
                    f.netExpectedFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {fmtMoney(f.netExpectedFlow, cur)}
                </td>
                <td className="p-3.5 num-mono font-bold text-white">
                  {fmtMoney(f.cumulativeCashBalance, cur)}
                </td>
                <td className="p-3.5 text-[11px]">{f.solvencyBadgeAr}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Income Gap Milestones */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <div className="p-4 border-b border-slate-800 font-bold text-sm text-white">
          محرك فجوة الدخل ومراحل النمو الاستراتيجية (Income Gap Engine)
        </div>
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">المرحلة</th>
              <th className="p-3.5 text-start">الدخل الحالي</th>
              <th className="p-3.5 text-start">المستهدف الشهري</th>
              <th className="p-3.5 text-start">الفجوة الشهرية</th>
              <th className="p-3.5 text-start">نسبة التغطية</th>
              <th className="p-3.5 text-start">المسار / التوصية</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {planning.incomeGaps.map((g) => (
              <tr key={g.id}>
                <td className="p-3.5 font-bold text-white">{g.label}</td>
                <td className="p-3.5 num-mono text-slate-200">{fmtMoney(g.currentIncome, cur)}</td>
                <td className="p-3.5 num-mono text-amber-300">{fmtMoney(g.targetIncome, cur)}</td>
                <td className="p-3.5 num-mono text-rose-300">{fmtMoney(g.monthlyGap, cur)}</td>
                <td className="p-3.5 num-mono font-bold text-emerald-300">
                  {fmtPct(g.coveragePct)}
                </td>
                <td className="p-3.5 text-slate-300">{g.statusOrStrategyAr}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
