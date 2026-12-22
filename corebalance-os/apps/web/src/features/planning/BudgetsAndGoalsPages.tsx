import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { fmtMoney, fmtPct, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const BudgetsPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const [category, setCategory] = useState('');
  const [entityId, setEntityId] = useState('');
  const [monthlyCeiling, setMonthlyCeiling] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { planning } = workbook;
  const reviewMonth = selectedMonth || planning.budgetMonth;
  const isHistorical = reviewMonth !== planning.budgetMonth;

  // ERR-52 (BUDG!J1): compute historical month actuals on the fly when reviewing another YYYY-MM
  const displayedBudgets = !isHistorical
    ? planning.budgets
    : planning.budgets.map((b) => {
        const actualSpent = workbook.transactions
          .filter(
            (t) =>
              t.type === 'Expense' &&
              !t.reversalOfTxId &&
              !t.reversedByTxId &&
              t.category === b.category &&
              t.resolvedEntityId === b.entityId &&
              t.transDate.startsWith(reviewMonth),
          )
          .reduce((acc, t) => acc + t.amount, 0);
        const remaining = Number((b.monthlyCeiling - actualSpent).toFixed(2));
        const utilizationPct = b.monthlyCeiling > 0 ? actualSpent / b.monthlyCeiling : 0;
        let statusTextAr = '✅ آمن';
        if (b.monthlyCeiling === 0) statusTextAr = actualSpent > 0 ? '🚨 غير مسعر (تجاوز)' : 'غير محدد';
        else if (actualSpent > b.monthlyCeiling) statusTextAr = '🚨 تجاوز السقف';
        else if (actualSpent >= b.monthlyCeiling * 0.85) statusTextAr = '⚠️ اقتراب من السقف';
        return { ...b, actualSpent, remaining, utilizationPct, statusTextAr };
      });
  const totalActualForMonth = displayedBudgets.reduce((a, b) => a + b.actualSpent, 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertBudget({
      category: category || workbook.categories[0]?.name,
      entityId: entityId || workbook.entities[0]?.id,
      monthlyCeiling: Number(monthlyCeiling) || 0,
    });
    await refreshWorkbook();
    setMonthlyCeiling('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            مصفوفة الرقابة على الميزانية الشهرية ({reviewMonth}) — BUDG
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            إجمالي السقوف: {fmtMoney(planning.totalBudgetCeiling, cur)} | المنصرف الفعلي:{' '}
            {fmtMoney(totalActualForMonth, cur)}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <label className="text-slate-400">شهر المراجعة (BUDG!J1):</label>
          <input
            type="month"
            value={reviewMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl bg-[#0d1421] border border-slate-800 px-3 py-1.5 text-white num-mono"
          />
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 grid sm:grid-cols-4 gap-3 text-xs"
      >
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
        >
          {workbook.categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={entityId}
          onChange={(e) => setEntityId(e.target.value)}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
        >
          {workbook.entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <input
          type="number"
          step="0.01"
          value={monthlyCeiling}
          onChange={(e) => setMonthlyCeiling(e.target.value)}
          placeholder="السقف الشهري"
          className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
          required
        />
        <button
          type="submit"
          className="rounded-xl bg-emerald-500 text-slate-950 font-bold py-2 flex items-center justify-center gap-1"
        >
          <Plus size={15} />
          <span>ضبط السقف</span>
        </button>
      </form>

      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الفئة</th>
              <th className="p-3.5 text-start">الكيان</th>
              <th className="p-3.5 text-start">السقف الشهري</th>
              <th className="p-3.5 text-start">المنصرف الفعلي</th>
              <th className="p-3.5 text-start">المتبقي</th>
              <th className="p-3.5 text-start">نسبة الاستهلاك</th>
              <th className="p-3.5 text-start">الحالة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {displayedBudgets.map((b) => (
              <tr key={`${b.category}-${b.entityId}`}>
                <td className="p-3.5 font-bold text-white">{b.category}</td>
                <td className="p-3.5 text-sky-300">{b.entityName}</td>
                <td className="p-3.5 num-mono text-slate-300">{fmtMoney(b.monthlyCeiling, cur)}</td>
                <td className="p-3.5 num-mono text-rose-300">{fmtMoney(b.actualSpent, cur)}</td>
                <td className="p-3.5 num-mono text-emerald-300">{fmtMoney(b.remaining, cur)}</td>
                <td className="p-3.5 num-mono text-slate-200">{fmtPct(b.utilizationPct)}</td>
                <td className="p-3.5 font-semibold">{b.statusTextAr}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const GoalsPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [targetDate, setTargetDate] = useState('2027-06-01');
  const [priority, setPriority] = useState('1');
  const [dominoTier, setDominoTier] = useState<'D1' | 'D2' | 'D3' | 'D4'>('D1');
  const [fundingPool, setFundingPool] = useState<'Free_Cash' | 'Linked_Asset' | 'Combined_90_Invest'>('Free_Cash');
  const [goalEntityId, setGoalEntityId] = useState('');

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;
  const { planning } = workbook;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertGoal({
      name,
      estimatedCost: Number(estimatedCost),
      targetDate,
      priority: Number(priority),
      dominoTier,
      fundingPool,
      entityId: goalEntityId || null,
      status: 'Active',
    });
    await refreshWorkbook();
    setName('');
    setEstimatedCost('');
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            شلال الأهداف المالية والتخصيص الذكي للأولويات (GOAL Waterfall)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            الفائض الحر المتاح للتخصيص: {fmtMoney(planning.totalFreeCashForGoals, cur)} | إجمالي المخصص:{' '}
            {fmtMoney(planning.totalAllocatedGoals, cur)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2.5 text-xs"
        >
          <Plus size={16} />
          <span>هدف مالي جديد</span>
        </button>
      </div>

      {/* GOAL!A1:N2 Executive KPI Header Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">الكاش الحر للأهداف</p>
          <p className="text-lg font-bold num-mono text-emerald-300 mt-1">{fmtMoney(planning.totalFreeCashForGoals, cur)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">وعاء الاستثمار (90%)</p>
          <p className="text-lg font-bold num-mono text-purple-300 mt-1">{fmtMoney(planning.investPool90, cur)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">السيولة الشبكية (كاش+90%)</p>
          <p className="text-lg font-bold num-mono text-sky-300 mt-1">{fmtMoney(planning.networkLiquidity90Invest, cur)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">مموّل من الاستثمار / مدفوع+مخصص</p>
          <p className="text-lg font-bold num-mono text-white mt-1">{fmtMoney(planning.activePaidAndAllocatedTotal, cur)}</p>
          <p className="text-[10px] num-mono text-purple-300">من الاستثمار: {fmtMoney(planning.fundedFromInvestments90, cur)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-4">
          <p className="text-[11px] text-slate-400">التزامات 30 يوم (غير عاجل)</p>
          <p className="text-lg font-bold num-mono text-amber-300 mt-1">{fmtMoney(planning.due30DaysNonUrgent, cur)}</p>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 grid sm:grid-cols-3 gap-3 text-xs"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم الهدف المالي"
            className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
            required
          />
          <input
            type="number"
            value={estimatedCost}
            onChange={(e) => setEstimatedCost(e.target.value)}
            placeholder="التكلفة المقدرة"
            className="rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
            required
          />
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="1">الأولوية 1 (قصوى)</option>
            <option value="2">الأولوية 2 (عالية)</option>
            <option value="3">الأولوية 3 (متوسطة)</option>
            <option value="4">الأولوية 4 (تحسينية)</option>
          </select>
          <select
            value={dominoTier}
            onChange={(e) => setDominoTier(e.target.value as typeof dominoTier)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="D1">D1: حصانة وأمان</option>
            <option value="D2">D2: محركات الدخل والنمو</option>
            <option value="D3">D3: الأهداف الكبرى والاستقرار</option>
            <option value="D4">D4: تحسينات وجودة حياة</option>
          </select>
          <select
            value={fundingPool}
            onChange={(e) => setFundingPool(e.target.value as typeof fundingPool)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="Free_Cash">الفائض النقدي الحر (Waterfall)</option>
            <option value="Combined_90_Invest">الكاش + 90% من الأصول الاستثمارية</option>
          </select>
          <select
            value={goalEntityId}
            onChange={(e) => setGoalEntityId(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white sm:col-span-3"
          >
            <option value="">الكيان المالك للهدف (اختياري — عام/شخصي)</option>
            {workbook.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} ({e.entityType})
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="sm:col-span-3 rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
          >
            إضافة الهدف لشلال التخصيص
          </button>
        </form>
      )}

      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكود</th>
              <th className="p-3.5 text-start">الهدف والطبقة</th>
              <th className="p-3.5 text-start">الأولوية</th>
              <th className="p-3.5 text-start">التكلفة</th>
              <th className="p-3.5 text-start">مدفوع (LOG)</th>
              <th className="p-3.5 text-start">مخصص مائياً</th>
              <th className="p-3.5 text-start">القسط الشهري</th>
              <th className="p-3.5 text-start">الإنجاز</th>
              <th className="p-3.5 text-start">تغطية (+3 شهور بعد الديون)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {planning.goals.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  لا توجد أهداف مسجلة بعد.
                </td>
              </tr>
            ) : (
              planning.goals.map((g) => (
                <tr key={g.id} className="hover:bg-slate-900/40">
                  <td className="p-3.5 num-mono font-bold text-slate-300">{g.code}</td>
                  <td className="p-3.5 font-bold text-white">
                    {g.name}
                    <span className="block text-[10px] text-slate-400">
                      {g.entityName} • {g.dominoTier} • {g.targetDate} • {g.feasibilityAr}
                    </span>
                  </td>
                  <td className="p-3.5 num-mono text-amber-300">P{g.priority}</td>
                  <td className="p-3.5 num-mono text-slate-200">{fmtMoney(g.estimatedCost, cur)}</td>
                  <td className="p-3.5 num-mono text-sky-300">{fmtMoney(g.paidActual, cur)}</td>
                  <td className="p-3.5 num-mono font-bold text-emerald-300">
                    {fmtMoney(g.allocatedAmount, cur)}
                  </td>
                  <td className="p-3.5 num-mono text-slate-300">
                    {fmtMoney(g.monthlyRequired, cur)}
                  </td>
                  <td className="p-3.5 num-mono font-bold text-white">{fmtPct(g.progressPct)}</td>
                  <td className="p-3.5 text-[11px]">{g.coveragePlus3MonthsAr}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
