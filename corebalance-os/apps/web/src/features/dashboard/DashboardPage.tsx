import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PurchaseDecisionResult } from '@corebalance/contracts';
import {
  AlertTriangle,
  Calculator,
  Coins,
  DatabaseBackup,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { fmtMoney, fmtPct, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const DashboardPage: React.FC = () => {
  const { workbook, isLoading } = useWorkbook();
  const activeScopeId = useAuthStore((s) => s.activeScopeId);

  const [itemName, setItemName] = useState('محطة عمل جديدة');
  const [costAmount, setCostAmount] = useState('5000');
  const [decisionScope, setDecisionScope] = useState('TOTAL_PORTFOLIO');
  const [decision, setDecision] = useState<PurchaseDecisionResult | null>(null);

  if (isLoading || !workbook) {
    return <div className="p-8 text-center text-slate-400 text-sm">جاري حساب المؤشرات التنفيذية...</div>;
  }

  const cur = workbook.settings.baseCurrency;
  const { dashboard, statements, planning, marketRates } = workbook;
  const activeRow =
    statements.balanceSheet.find((r) => r.scopeId === activeScopeId) ??
    statements.totalPortfolioRow;

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.evaluateDecision({
      itemName,
      costAmount: Number(costAmount) || 0,
      targetScopeId: decisionScope,
    });
    setDecision(res);
  };

  return (
    <div className="space-y-6">
      {/* Onboarding Empty State Prompt */}
      {workbook.assets.length === 0 && (
        <div className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-amber-300">
              مساحة العمل نظيفة وجاهزة للتهيئة التجارية!
            </h2>
            <p className="text-xs text-amber-100/80 mt-1">
              يمكنك استيراد بيانات شيت CoreBalance 4.5.0، أو تحميل بيانات التجربة التجارية (Demo Sandbox)، أو إضافة أصولك يدوياً.
            </p>
          </div>
          <Link
            to="/migration"
            className="inline-flex items-center gap-2 rounded-xl bg-amber-400 text-slate-950 font-bold px-4 py-2.5 text-xs"
          >
            <DatabaseBackup size={16} />
            <span>فتح استوديو الترحيل والديمو</span>
          </Link>
        </div>
      )}

      {/* Action of the Day + System Health */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0d1421] px-5 py-3.5">
        <div className="text-xs font-semibold text-slate-200">{dashboard.actionOfTheDayAr}</div>
        <Link
          to="/audit"
          className="text-xs font-mono font-bold text-emerald-400 hover:underline flex items-center gap-1.5"
        >
          <ShieldCheck size={15} />
          <span>
            سلامة AUDT: {dashboard.auditChecks.length - dashboard.auditAlertsCount}/{dashboard.auditChecks.length} فحص سليم ({dashboard.auditHealthScorePct}%)
          </span>
        </Link>
      </div>

      {/* Top Executive KPI Cards (Scoped dynamically to Selected Entity / Group / Portfolio!) */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-950/35 to-[#0d1421] p-5">
          <p className="text-[11px] text-slate-400">صافي حقوق الملكية ({activeRow.scopeName})</p>
          <p className="text-2xl font-bold text-white num-mono mt-2">
            {fmtMoney(activeRow.netEquity, cur)}
          </p>
          <p className="text-[11px] text-emerald-300 mt-2">{activeRow.financialHealthBadgeAr}</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
          <p className="text-[11px] text-slate-400">السيولة النقدية الفورية (كاش)</p>
          <p className="text-2xl font-bold text-sky-300 num-mono mt-2">
            {fmtMoney(activeRow.cashAndBanks, cur)}
          </p>
          <p className="text-[11px] text-slate-400 mt-2">
            الكاش الحر الشامل: <span className="num-mono text-white">{fmtMoney(dashboard.freeCashAvailable, cur)}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
          <p className="text-[11px] text-slate-400">مؤشر أمان الطوارئ (Runway 90d)</p>
          <p className="text-2xl font-bold text-amber-300 num-mono mt-2">
            {dashboard.runwayMonths.toFixed(1)} شهر
          </p>
          <p className="text-[11px] text-slate-400 mt-2">
            الديون العاجلة: <span className="num-mono text-rose-300">{fmtMoney(dashboard.urgentDebtsTotal, cur)}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
          <p className="text-[11px] text-slate-400">الثروة القابلة للاستثمار (Mark-to-Market)</p>
          <p className="text-2xl font-bold text-purple-300 num-mono mt-2">
            {fmtMoney(dashboard.investableNetWorthMarkToMarket, cur)}
          </p>
          <p className="text-[11px] text-slate-400 mt-2">
            معدل الادخار التشغيلي: <span className="num-mono text-emerald-300">{fmtPct(dashboard.annualCoreSavingsRatePct)}</span>
          </p>
        </div>
      </div>

      {/* Purchase Decision Calculator + Emergency Silos & Zakat Guard */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Interactive Purchase Decision Calculator */}
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Calculator size={18} className="text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              حاسبة القرار المالي وفحص القدرة الشرائية (شرط الـ Runway)
            </h2>
          </div>

          <form onSubmit={handleEvaluate} className="grid sm:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="البند المراد شراؤه"
              className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
            />
            <input
              type="number"
              value={costAmount}
              onChange={(e) => setCostAmount(e.target.value)}
              placeholder="التكلفة"
              className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
            />
            <select
              value={decisionScope}
              onChange={(e) => setDecisionScope(e.target.value)}
              className="rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
            >
              <option value="TOTAL_PORTFOLIO">المحفظة الشاملة</option>
              {workbook.entityGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  مجموعة: {g.name}
                </option>
              ))}
              {workbook.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  كيان: {e.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5"
            >
              فحص القرار المالي الآن
            </button>
          </form>

          {decision && (
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2 text-xs">
              <p className="font-bold text-sm text-white">{decision.finalVerdictAr}</p>
              <div className="grid sm:grid-cols-3 gap-2 pt-1 text-[11px] text-slate-300">
                <div className="rounded-xl bg-slate-900 p-2.5">{decision.liquidityCheckAr}</div>
                <div className="rounded-xl bg-slate-900 p-2.5">{decision.runwayCheckAr}</div>
                <div className="rounded-xl bg-slate-900 p-2.5">{decision.debtCheckAr}</div>
              </div>
            </div>
          )}
        </div>

        {/* Emergency Silos (3/6/12m) & Zakat Guard */}
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2 mb-3">
              <Coins size={18} className="text-amber-400" />
              <span>صوامع أمان الطوارئ (3 / 6 / 12 شهراً) ومرصد الزكاة الشرعي</span>
            </h2>
            <div className="space-y-3 text-xs">
              {dashboard.emergencySilos.map((s) => (
                <div key={s.months}>
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span>{s.labelAr}</span>
                    <span className="num-mono text-[11px] text-slate-400">{s.statusAr}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, s.coveragePct * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800 text-xs">
            <div className="rounded-xl bg-slate-900/90 p-3">
              <p className="text-[10px] text-slate-400">نصاب الذهب (85 جم 24K)</p>
              <p className="font-bold num-mono text-amber-300 mt-1">
                {fmtMoney(dashboard.zakatGuard.nisab85gEgp, cur)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/90 p-3">
              <p className="text-[10px] text-slate-400">الوعاء الزكوي الموحد</p>
              <p className="font-bold num-mono text-white mt-1">
                {fmtMoney(dashboard.zakatGuard.zakatablePoolEgp, cur)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/90 p-3">
              <p className="text-[10px] text-slate-400">الزكاة الواجبة (2.5%)</p>
              <p className="font-bold num-mono text-emerald-300 mt-1">
                {fmtMoney(dashboard.zakatGuard.zakatDueAmountEgp, cur)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/90 p-3">
              <p className="text-[10px] text-slate-400">مؤشر العطاء (GSR %)</p>
              <p className="font-bold num-mono text-sky-300 mt-1">
                {fmtPct(dashboard.zakatGuard.givingRatioGsrPct)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Live Market Ticker + Top Liquid Vaults + Alerts */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <TrendingUp size={16} className="text-emerald-400" />
            <span>رادار الأسعار والعملات</span>
          </h3>
          <div className="divide-y divide-slate-800/70 text-xs">
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">ذهب عيار 24 / 21</span>
              <span className="num-mono font-bold text-amber-300">
                {marketRates.gold24kEgp} / {marketRates.gold21kEgp} EGP
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">الدولار (USD / EGP)</span>
              <span className="num-mono font-bold text-white">{marketRates.usdEgp}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">الريال / الدرهم</span>
              <span className="num-mono text-slate-300">
                {marketRates.sarEgp} / {marketRates.aedEgp}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">بيتكوين (BTC / USD)</span>
              <span className="num-mono text-emerald-300">${marketRates.btcUsd.toLocaleString('en-US')}</span>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Wallet size={16} className="text-sky-400" />
            <span>أكبر الخزائن ومحافظ السيولة</span>
          </h3>
          <div className="space-y-2 text-xs">
            {dashboard.topLiquidVaults.length === 0 ? (
              <p className="text-slate-500">لا توجد خزائن مسجلة بعد.</p>
            ) : (
              dashboard.topLiquidVaults.map((v) => (
                <div key={v.id} className="flex items-center justify-between rounded-xl bg-slate-900/80 px-3 py-2">
                  <div>
                    <span className="font-semibold text-white">{v.name}</span>
                    <span className="text-[10px] text-slate-400 ms-2">({v.entityName})</span>
                  </div>
                  <span className="num-mono font-bold text-emerald-300">{fmtMoney(v.balance, cur)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-400" />
            <span>تنبيهات الميزانية وأقرب المتحصلات</span>
          </h3>
          <div className="space-y-2 text-xs">
            {planning.budgets
              .filter((b) => b.status === 'exceeded' || b.status === 'approaching' || b.status === 'unpriced_breach')
              .slice(0, 3)
              .map((b) => (
                <div
                  key={`${b.category}-${b.entityId}`}
                  className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 flex justify-between"
                >
                  <span>
                    {b.category} ({b.entityName})
                  </span>
                  <span className="text-rose-300 font-semibold">{b.statusTextAr}</span>
                </div>
              ))}
            {planning.forecasts
              .filter((f) => f.status !== 'Realized')
              .slice(0, 3)
              .map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl bg-slate-900/80 px-3 py-2 flex justify-between"
                >
                  <span className="truncate max-w-[170px]">{f.sourceName}</span>
                  <span className="num-mono text-emerald-300">{fmtMoney(f.weightedAmount, cur)}</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
