import React from 'react';
import { Printer } from 'lucide-react';
import { fmtMoney, fmtPct, useWorkbook } from '@/hooks/useWorkbook';

export const StatementsPage: React.FC = () => {
  const { workbook } = useWorkbook();
  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { balanceSheet, pnl, executiveBenchmarks } = workbook.statements;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            القوائم المالية متعددة الكيانات والمجموعات القابضة (EQTY + PNL)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            تجميع ديناميكي لأي عدد من الكيانات الفردية والتجارية والمجموعات القابضة مع عزل تام للذمم المالية.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2 text-xs"
        >
          <Printer size={15} />
          <span>طباعة القوائم المالية</span>
        </button>
      </div>

      {/* Balance Sheet (EQTY) */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <div className="p-4 border-b border-slate-800 font-bold text-sm text-white">
          أولاً: الميزانية العمومية وحقوق الملكية والسيولة (EQTY)
        </div>
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكيان / المجموعة</th>
              <th className="p-3.5 text-start">نقدية وبنوك (K)</th>
              <th className="p-3.5 text-start">مستحقات</th>
              <th className="p-3.5 text-start">أجهزة (Hardware)</th>
              <th className="p-3.5 text-start">أنظمة وIP</th>
              <th className="p-3.5 text-start">استثمار ومعرفة</th>
              <th className="p-3.5 text-start">إجمالي الأصول</th>
              <th className="p-3.5 text-start">الخصوم</th>
              <th className="p-3.5 text-start">صافي الملكية</th>
              <th className="p-3.5 text-start">رأس المال العامل</th>
              <th className="p-3.5 text-start">السيولة السريعة (90d)</th>
              <th className="p-3.5 text-start">الرفع المالي</th>
              <th className="p-3.5 text-start">تقييم الملاءة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {balanceSheet.map((r) => (
              <tr
                key={r.scopeId}
                className={
                  r.scopeKind === 'total'
                    ? 'bg-emerald-950/25 font-bold'
                    : r.scopeKind === 'group'
                      ? 'bg-amber-950/15 font-semibold'
                      : 'hover:bg-slate-900/40'
                }
              >
                <td className="p-3.5 text-white">{r.scopeName}</td>
                <td className="p-3.5 num-mono text-sky-300">{fmtMoney(r.cashAndBanks, cur)}</td>
                <td className="p-3.5 num-mono text-slate-300">{fmtMoney(r.receivables, cur)}</td>
                <td className="p-3.5 num-mono text-slate-300">{fmtMoney(r.hardware, cur)}</td>
                <td className="p-3.5 num-mono text-slate-300">{fmtMoney(r.digitalIp, cur)}</td>
                <td className="p-3.5 num-mono text-purple-300">
                  {fmtMoney(r.investAndKnowledge, cur)}
                </td>
                <td className="p-3.5 num-mono text-white">{fmtMoney(r.totalAssets, cur)}</td>
                <td className="p-3.5 num-mono text-rose-300">
                  {fmtMoney(r.totalLiabilities, cur)}
                </td>
                <td className="p-3.5 num-mono font-bold text-emerald-400">
                  {fmtMoney(r.netEquity, cur)}
                </td>
                <td className={`p-3.5 num-mono ${r.workingCapital >= 0 ? 'text-sky-300' : 'text-rose-400'}`}>
                  {fmtMoney(r.workingCapital, cur)}
                </td>
                <td className="p-3.5 num-mono text-amber-300">
                  {r.quickRatio === null ? '—' : `${r.quickRatio.toFixed(2)}x`}
                </td>
                <td className="p-3.5 num-mono text-slate-300">{fmtPct(r.debtRatio)}</td>
                <td className="p-3.5 text-[11px]">{r.financialHealthBadgeAr}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Asset Structure % Matrix (EQTY!A18:I23) */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <div className="p-4 border-b border-slate-800 font-bold text-sm text-white">
          هيكل الأصول والملاءة النسبية لكل كيان (Asset Structure % — EQTY)
        </div>
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3 text-start">الكيان / المجموعة</th>
              <th className="p-3 text-start">نقدية %</th>
              <th className="p-3 text-start">مستحقات %</th>
              <th className="p-3 text-start">استثمار ومعرفة %</th>
              <th className="p-3 text-start">رقمي و IP %</th>
              <th className="p-3 text-start">أجهزة %</th>
              <th className="p-3 text-start">ديون %</th>
              <th className="p-3 text-start">ملكية %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {balanceSheet.map((r) => (
              <tr key={`struct-${r.scopeId}`} className={r.scopeKind === 'total' ? 'bg-emerald-950/20 font-bold' : ''}>
                <td className="p-3 text-white">{r.scopeName}</td>
                <td className="p-3 num-mono text-sky-300">{fmtPct(r.cashPct)}</td>
                <td className="p-3 num-mono text-slate-300">{fmtPct(r.receivablesPct)}</td>
                <td className="p-3 num-mono text-purple-300">{fmtPct(r.investPct)}</td>
                <td className="p-3 num-mono text-indigo-300">{fmtPct(r.digitalPct)}</td>
                <td className="p-3 num-mono text-slate-300">{fmtPct(r.hardwarePct)}</td>
                <td className="p-3 num-mono text-rose-300">{fmtPct(r.debtRatio)}</td>
                <td className="p-3 num-mono text-emerald-300">{fmtPct(r.equityRatio)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Executive Wealth Benchmarks (EQTY!A36:D42) */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">المعايير المرجعية للثروة والملاءة (Executive Wealth Benchmarks — EQTY)</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {executiveBenchmarks.map((bm) => (
            <div key={bm.code} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5">
              <p className="text-slate-400 text-[11px]">{bm.metricAr}</p>
              <div className="flex items-baseline justify-between">
                <span className="text-base font-bold num-mono text-white">{bm.actualFormatted}</span>
                <span className="text-[11px] num-mono text-slate-400">المعيار: {bm.targetBenchmark}</span>
              </div>
              <p className={`text-[11px] font-semibold ${
                bm.status === 'strong' ? 'text-emerald-400' : bm.status === 'moderate' ? 'text-amber-300' : 'text-rose-400'
              }`}>
                {bm.statusBadgeAr}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Income Statement (PNL) */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <div className="p-4 border-b border-slate-800 font-bold text-sm text-white">
          ثانياً: قائمة الدخل والأرباح والخسائر التشغيلية ونسبة الدخل المنظم (PNL)
        </div>
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكيان / المجموعة</th>
              <th className="p-3.5 text-start">إجمالي الإيرادات</th>
              <th className="p-3.5 text-start">إجمالي المصروفات</th>
              <th className="p-3.5 text-start">صافي الربح / الفائض</th>
              <th className="p-3.5 text-start">الدخل التلقائي المنظم (System)</th>
              <th className="p-3.5 text-start">نسبة الدخل المنظم %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {pnl.map((p) => (
              <tr
                key={p.scopeId}
                className={p.scopeKind === 'total' ? 'bg-emerald-950/25 font-bold' : ''}
              >
                <td className="p-3.5 text-white">{p.scopeName}</td>
                <td className="p-3.5 num-mono text-emerald-300">{fmtMoney(p.revenues, cur)}</td>
                <td className="p-3.5 num-mono text-rose-300">{fmtMoney(p.expenses, cur)}</td>
                <td
                  className={`p-3.5 num-mono font-bold ${
                    p.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {fmtMoney(p.netProfit, cur)}
                </td>
                <td className="p-3.5 num-mono text-purple-300">{fmtMoney(p.systemIncome, cur)}</td>
                <td className="p-3.5 num-mono text-slate-300">{fmtPct(p.systemIncomePct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
