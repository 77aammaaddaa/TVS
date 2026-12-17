import React, { useState } from 'react';
import { Plus, RotateCcw, Search } from 'lucide-react';
import { fmtMoney, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const LedgerPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const activeScopeId = useAuthStore((s) => s.activeScopeId);
  const setQuickTxOpen = useAuthStore((s) => s.setQuickTxOpen);

  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Income' | 'Expense' | 'Transfer' | 'Equity'>('ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;

  // Resolve scope members
  const groupMemberIds = new Set(
    workbook.entities.filter((e) => e.groupId === activeScopeId).map((e) => e.id),
  );
  const isGroup = workbook.entityGroups.some((g) => g.id === activeScopeId);

  const filtered = [...workbook.transactions]
    .reverse()
    .filter((tx) => {
      if (activeScopeId !== 'TOTAL_PORTFOLIO') {
        if (isGroup && !groupMemberIds.has(tx.resolvedEntityId)) return false;
        if (!isGroup && tx.resolvedEntityId !== activeScopeId) return false;
      }
      if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          tx.code.toLowerCase().includes(q) ||
          tx.category.toLowerCase().includes(q) ||
          tx.note.toLowerCase().includes(q) ||
          tx.assetUsedName.toLowerCase().includes(q)
        );
      }
      return true;
    });

  const handleReverse = async (txId: string, code: string) => {
    const reason = window.prompt(`سبب القيد العكسي للحركة ${code}:`, 'تصحيح قيد محاسبي');
    if (!reason) return;
    setBusyId(txId);
    try {
      await api.reverseTransaction(txId, reason);
      await refreshWorkbook();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'تعذر عكس الحركة');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">دفتر اليومية الذري وموجه عزل الكيانات (LOG)</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            جميع الأرصدة في الأصول والديون والقوائم تُشتق لحظياً من هذا السجل؛ التصحيحات تتم بقيود عكسية موثقة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setQuickTxOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 text-xs"
        >
          <Plus size={16} />
          <span>حركة جديدة</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'ALL', label: 'الكل' },
              { id: 'Income', label: 'إيرادات' },
              { id: 'Expense', label: 'مصروفات' },
              { id: 'Transfer', label: 'تحويلات' },
              { id: 'Equity', label: 'حقوق ملكية' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTypeFilter(f.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                typeFilter === f.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#0d1421] border border-slate-800 text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={15} className="absolute top-1/2 -translate-y-1/2 end-3 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالكود، الفئة، الخزنة، البيان..."
            className="w-full rounded-xl bg-[#0d1421] border border-slate-800 ps-3 pe-9 py-2 text-xs text-white"
          />
        </div>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs text-start">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكود</th>
              <th className="p-3.5 text-start">التاريخ</th>
              <th className="p-3.5 text-start">النوع</th>
              <th className="p-3.5 text-start">الخزنة / المسار</th>
              <th className="p-3.5 text-start">الكيان المحسوب</th>
              <th className="p-3.5 text-start">الفئة / الارتباط</th>
              <th className="p-3.5 text-start">المبلغ</th>
              <th className="p-3.5 text-start">البيان</th>
              <th className="p-3.5 text-center">قيد عكسي</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  لا توجد حركات مسجلة في هذا النطاق.
                </td>
              </tr>
            ) : (
              filtered.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-900/40">
                  <td className="p-3.5 num-mono font-bold text-slate-300">{tx.code}</td>
                  <td className="p-3.5 num-mono text-slate-400">{tx.transDate}</td>
                  <td className="p-3.5">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        tx.type === 'Income'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : tx.type === 'Expense'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {tx.type}
                    </span>
                  </td>
                  <td className="p-3.5 font-semibold text-white">
                    {tx.assetUsedName}
                    {tx.toAssetName ? ` ➔ ${tx.toAssetName}` : ''}
                  </td>
                  <td className="p-3.5 text-sky-300 font-semibold">{tx.resolvedEntityName}</td>
                  <td className="p-3.5">
                    <span className="text-slate-200">{tx.category || '—'}</span>
                    {tx.incomeNature && (
                      <span className="ms-1.5 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-300">
                        {tx.incomeNature}
                      </span>
                    )}
                    {tx.liabilityCreditor && (
                      <span className="block text-[10px] text-amber-300">
                        سداد: {tx.liabilityCreditor}
                      </span>
                    )}
                  </td>
                  <td
                    className={`p-3.5 num-mono font-bold ${
                      tx.type === 'Income'
                        ? 'text-emerald-400'
                        : tx.type === 'Expense'
                          ? 'text-rose-300'
                          : 'text-sky-300'
                    }`}
                  >
                    {tx.type === 'Income' ? '+' : tx.type === 'Expense' ? '-' : ''}
                    {fmtMoney(tx.amount, cur)}
                  </td>
                  <td className="p-3.5 text-slate-400 max-w-[220px] truncate" title={tx.note}>
                    {tx.note || '—'}
                  </td>
                  <td className="p-3.5 text-center">
                    {tx.reversedByTxId || tx.reversalOfTxId ? (
                      <span className="text-[10px] text-slate-500">معكوسة</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === tx.id}
                        onClick={() => handleReverse(tx.id, tx.code)}
                        className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-300"
                        title="إنشاء قيد عكسي"
                      >
                        <RotateCcw size={14} />
                      </button>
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
