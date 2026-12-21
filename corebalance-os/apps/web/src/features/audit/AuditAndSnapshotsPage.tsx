import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ShieldCheck } from 'lucide-react';
import { fmtMoney, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const AuditAndSnapshotsPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [snapNote, setSnapNote] = useState('لقطة إغلاق شهرية معتمدة');
  const [savingSnap, setSavingSnap] = useState(false);

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { dashboard, snapshots } = workbook;

  const checks = onlyAlerts
    ? dashboard.auditChecks.filter((c) => c.severity !== 'ok')
    : dashboard.auditChecks;

  const handleSnapshot = async () => {
    setSavingSnap(true);
    try {
      await api.takeSnapshot(snapNote);
      await refreshWorkbook();
    } finally {
      setSavingSnap(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <ShieldCheck size={22} className="text-emerald-400" />
            <span>مركز الرقابة والتدقيق المالي اللحظي ({dashboard.auditChecks.length} فحصاً) ولقطات الثروة (AUDT + SNAP)</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            مؤشر صحة النظام الشامل: {dashboard.auditHealthScorePct}% ({dashboard.auditChecks.length - dashboard.auditAlertsCount} سليم من {dashboard.auditChecks.length})
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setOnlyAlerts(!onlyAlerts)}
            className={`rounded-xl px-3.5 py-2 font-bold border ${
              onlyAlerts
                ? 'bg-amber-400 text-slate-950 border-amber-400'
                : 'bg-[#0d1421] text-slate-300 border-slate-800'
            }`}
          >
            {onlyAlerts ? `عرض كل الـ ${dashboard.auditChecks.length} فحصاً` : `التنبيهات فقط (${dashboard.auditAlertsCount})`}
          </button>
          <button
            type="button"
            disabled={savingSnap}
            onClick={handleSnapshot}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2"
          >
            <Camera size={15} />
            <span>{savingSnap ? 'جاري الأرشفة...' : 'حفظ لقطة ثروة (SNAP)'}</span>
          </button>
        </div>
      </div>

      {/* All Live Audit Checks */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">#</th>
              <th className="p-3.5 text-start">فحص السلامة المحاسبية</th>
              <th className="p-3.5 text-start">الحالة اللحظية</th>
              <th className="p-3.5 text-start">القيمة المقاسة</th>
              <th className="p-3.5 text-start">الإجراء التصحيحي</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {checks.map((c) => (
              <tr key={c.code} className="hover:bg-slate-900/40">
                <td className="p-3.5 num-mono font-bold text-slate-400">{c.code}</td>
                <td className="p-3.5 font-bold text-white">{c.titleAr}</td>
                <td
                  className={`p-3.5 font-semibold ${
                    c.severity === 'ok'
                      ? 'text-emerald-400'
                      : c.severity === 'critical'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                  }`}
                >
                  {c.statusTextAr}
                </td>
                <td className="p-3.5 num-mono text-slate-300">{c.metricValue}</td>
                <td className="p-3.5 text-slate-400">
                  {c.severity === 'ok' ? (
                    'لا يتطلب إجراء'
                  ) : (
                    <Link
                      to={`/${c.targetModule}`}
                      className="text-sky-300 hover:underline font-semibold"
                    >
                      {c.actionRequiredAr} ←
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Historical Wealth Snapshots (SNAP) */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">📸 أرشيف لقطات تطور الثروة (SNAP)</h2>
          <input
            type="text"
            value={snapNote}
            onChange={(e) => setSnapNote(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white w-64"
            placeholder="ملاحظة اللقطة..."
          />
        </div>
        {snapshots.length === 0 ? (
          <p className="text-xs text-slate-500">لم يتم أخذ لقطات تاريخية بعد في هذه المساحة.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {snapshots.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5"
              >
                <div className="flex justify-between font-mono text-slate-400 text-[11px]">
                  <span>{s.snapshotDate}</span>
                  <span className="text-emerald-400">صحة {s.auditHealthPct}%</span>
                </div>
                <p className="font-bold text-base text-white num-mono">
                  {fmtMoney(s.netWorth, cur)}
                </p>
                <p className="text-slate-400">
                  كاش: {fmtMoney(s.liquidCash, cur)} | خصوم: {fmtMoney(s.totalLiabilities, cur)}
                </p>
                <p className="text-[11px] text-slate-500">{s.note}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
