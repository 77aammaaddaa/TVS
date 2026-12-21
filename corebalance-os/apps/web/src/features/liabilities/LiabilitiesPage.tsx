import React, { useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { fmtMoney, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const LiabilitiesPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const [showForm, setShowForm] = useState(false);

  const [creditor, setCreditor] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 30 * 86400_000).toLocaleDateString('en-CA'));
  const [entityId, setEntityId] = useState('');
  const [liabilType, setLiabilType] = useState<'Debt' | 'RoSCA' | 'Commitment'>('Debt');
  const [note, setNote] = useState('');

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertLiability({
      creditor,
      amount: Number(amount),
      dueDate,
      entityId: entityId || workbook.entities[0]?.id,
      liabilType,
      note,
    });
    await refreshWorkbook();
    setCreditor('');
    setAmount('');
    setShowForm(false);
  };

  const handleQuickPay = async (liabilityId: string, creditorName: string, rem: number) => {
    const cashAsset = workbook.assets.find((a) => a.liquidityTier === 'Cash' && a.currentValue > 0);
    if (!cashAsset) {
      alert('لا توجد خزنة كاش بها رصيد للسداد.');
      return;
    }
    const valStr = window.prompt(
      `سداد دفعة لـ (${creditorName}) من خزنة [${cashAsset.name}] — أدخل المبلغ:`,
      String(rem),
    );
    const payAmt = Number(valStr);
    if (!payAmt || payAmt <= 0) return;

    await api.postTransaction({
      assetUsedId: cashAsset.id,
      transDate: workbook.settings.sysToday,
      type: 'Expense',
      amount: payAmt,
      category: 'Shared Circulation',
      liabilityId,
      note: `سداد التزام: ${creditorName}`,
    });
    await refreshWorkbook();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            إدارة الديون والالتزامات والجمعيات الشهرية (DEBT)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            السداد يُحتسب آلياً من دفتر اليومية LOG؛ الالتزامات التعاقدية (Commitment) تُعزل عن خصوم الميزانية العمومية.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!entityId && workbook.entities[0]) setEntityId(workbook.entities[0].id);
            setShowForm(!showForm);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2.5 text-xs"
        >
          <Plus size={16} />
          <span>إضافة دين / جمعية</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 grid sm:grid-cols-3 gap-3 text-xs"
        >
          <input
            type="text"
            value={creditor}
            onChange={(e) => setCreditor(e.target.value)}
            placeholder="اسم الدائن أو الجمعية"
            className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
            required
          />
          <input
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="إجمالي المبلغ"
            className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
            required
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <select
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            className="rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
          >
            {workbook.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <select
            value={liabilType}
            onChange={(e) => setLiabilType(e.target.value as typeof liabilType)}
            className="rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
          >
            <option value="Debt">Debt — دين مباشر في الميزانية</option>
            <option value="RoSCA">RoSCA — جمعية ادخارية</option>
            <option value="Commitment">Commitment — التزام تشغيلي خارج الميزانية</option>
          </select>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ملاحظات"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          />
          <button
            type="submit"
            className="sm:col-span-3 rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
          >
            حفظ الالتزام
          </button>
        </form>
      )}

      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكود</th>
              <th className="p-3.5 text-start">الدائن / البيان</th>
              <th className="p-3.5 text-start">النوع</th>
              <th className="p-3.5 text-start">الكيان</th>
              <th className="p-3.5 text-start">أصل الدين</th>
              <th className="p-3.5 text-start">المسدد (LOG)</th>
              <th className="p-3.5 text-start">المتبقي</th>
              <th className="p-3.5 text-start">الاستحقاق</th>
              <th className="p-3.5 text-start">الحالة</th>
              <th className="p-3.5 text-center">سداد</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {workbook.liabilities.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-slate-500">
                  لا توجد ديون أو التزامات قائمة.
                </td>
              </tr>
            ) : (
              workbook.liabilities.map((l) => (
                <tr key={l.id} className="hover:bg-slate-900/40">
                  <td className="p-3.5 num-mono font-bold text-slate-300">{l.code}</td>
                  <td className="p-3.5 font-bold text-white">{l.creditor}</td>
                  <td className="p-3.5 text-slate-300">{l.liabilType}</td>
                  <td className="p-3.5 text-sky-300">{l.entityName}</td>
                  <td className="p-3.5 num-mono text-slate-300">{fmtMoney(l.amount, cur)}</td>
                  <td className="p-3.5 num-mono text-emerald-400">{fmtMoney(l.paidAmount, cur)}</td>
                  <td className="p-3.5 num-mono font-bold text-rose-300">
                    {fmtMoney(l.remainingBalance, cur)}
                  </td>
                  <td className="p-3.5 num-mono text-slate-300">
                    {l.dueDate} ({l.daysRemaining} يوم)
                  </td>
                  <td className="p-3.5">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        l.status === 'Paid'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : l.status === 'Urgent'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="p-3.5 text-center">
                    {l.remainingBalance > 0 ? (
                      <button
                        type="button"
                        onClick={() => handleQuickPay(l.id, l.creditor, l.remainingBalance)}
                        className="rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                      >
                        سداد دفعة
                      </button>
                    ) : (
                      <CheckCircle2 size={16} className="inline text-emerald-400" />
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
