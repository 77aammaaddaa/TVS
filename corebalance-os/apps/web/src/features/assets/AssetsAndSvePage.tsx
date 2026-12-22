import React, { useState } from 'react';
import { Eye, Plus, Sparkles, X } from 'lucide-react';
import { fmtMoney, useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const AssetsAndSvePage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();
  const activeScopeId = useAuthStore((s) => s.activeScopeId);

  const [tierFilter, setTierFilter] = useState<'ALL' | 'Cash' | 'Investment_Asset' | 'Illiquid'>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [selectedVaultId, setSelectedVaultId] = useState<string | null>(null);

  // SVE 4.5 Form State
  const [name, setName] = useState('');
  const [entityId, setEntityId] = useState('');
  const [valuationMethod, setValuationMethod] = useState<'Liquid' | 'Investment' | 'Hardware' | 'Digital' | 'Knowledge' | 'Audience'>('Liquid');
  const [liquidType, setLiquidType] = useState('Cash');
  const [subType, setSubType] = useState('Cash_Wallet');
  const [historicalCost, setHistoricalCost] = useState('0');
  const [replacementCost, setReplacementCost] = useState('0');
  const [conditionScore, setConditionScore] = useState('5');
  const [docScore, setDocScore] = useState('80');
  const [transferScore, setTransferScore] = useState('80');
  const [autoScore, setAutoScore] = useState('80');
  const [incomeScore, setIncomeScore] = useState('0');
  const [ifrsLevel, setIfrsLevel] = useState<'L1' | 'L2' | 'L3'>('L1');
  const [acquisitionDate, setAcquisitionDate] = useState('2026-01-01');
  const [moatScalability, setMoatScalability] = useState('1');
  const [prodImpact, setProdImpact] = useState('3');
  const [mentalLoad, setMentalLoad] = useState('1');
  const [saving, setSaving] = useState(false);

  if (!workbook) return null;
  const cur = workbook.settings.baseCurrency;

  const groupMemberIds = new Set(
    workbook.entities.filter((e) => e.groupId === activeScopeId).map((e) => e.id),
  );
  const isGroup = workbook.entityGroups.some((g) => g.id === activeScopeId);

  const assets = workbook.assets.filter((a) => {
    if (activeScopeId !== 'TOTAL_PORTFOLIO') {
      if (isGroup && !groupMemberIds.has(a.entityId)) return false;
      if (!isGroup && a.entityId !== activeScopeId) return false;
    }
    if (tierFilter !== 'ALL' && a.liquidityTier !== tierFilter) return false;
    return true;
  });

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.upsertSVEAsset({
        name,
        entityId: entityId || workbook.entities[0]?.id,
        valuationMethod,
        liquidType,
        subType,
        historicalCost: Number(historicalCost) || 0,
        replacementCost: Number(replacementCost) || 0,
        conditionScore: Number(conditionScore) || 4,
        docScore: Number(docScore) || 0,
        transferScore: Number(transferScore) || 0,
        autoScore: Number(autoScore) || 0,
        incomeScore: Number(incomeScore) || 0,
        ifrsLevel,
        acquisitionDate,
        moatScalability: Number(moatScalability) || 1,
        prodImpact: Number(prodImpact) || 3,
        mentalLoad: Number(mentalLoad) || 1,
        lastAuditDate: workbook.settings.sysToday,
      });
      await refreshWorkbook();
      setName('');
      setHistoricalCost('0');
      setShowForm(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'تعذر حفظ الأصل');
    } finally {
      setSaving(false);
    }
  };

  const selectedVault = selectedVaultId
    ? workbook.assets.find((a) => a.id === selectedVaultId)
    : null;
  const vaultStatement = selectedVaultId
    ? workbook.transactions.filter(
        (t) => t.assetUsedId === selectedVaultId || t.toAssetId === selectedVaultId,
      )
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">
            سجل الأصول الموحد ومحرك التقييم الذكي (ASST + SVE 4.5)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            تقييم لحظي وفق IAS 38 و IFRS 13 مع تصنيف السيولة الموحد (كاش / أصل استثماري / غير سائل) واشتقاق الرصيد من اليومية.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!entityId && workbook.entities[0]) setEntityId(workbook.entities[0].id);
            setShowForm(!showForm);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 text-xs"
        >
          <Plus size={16} />
          <span>إضافة أصل / خزنة في SVE</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSaveAsset}
          className="rounded-3xl border border-emerald-500/30 bg-[#0d1421] p-6 space-y-4 text-xs"
        >
          <h2 className="font-bold text-sm text-emerald-300 flex items-center gap-2">
            <Sparkles size={16} />
            <span>استوديو تعريف وتقييم أصل جديد (SVE 4.5)</span>
          </h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">اسم الأصل / الخزنة</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: حساب البنك التجاري / لابتوب العمل"
                className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
                required
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">الكيان المالك</label>
              <select
                value={entityId}
                onChange={(e) => setEntityId(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
              >
                {workbook.entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.entityType})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">منهجية التقييم (SVE Method)</label>
              <select
                value={valuationMethod}
                onChange={(e) => {
                  const m = e.target.value as typeof valuationMethod;
                  setValuationMethod(m);
                  if (m === 'Liquid') {
                    setLiquidType('Cash');
                    setSubType('Cash_Wallet');
                  } else if (m === 'Investment') {
                    setLiquidType('Investment');
                    setSubType('Broker_Account');
                  } else if (m === 'Hardware') {
                    setLiquidType('Asset_Hardware');
                    setSubType('PC');
                  } else {
                    setLiquidType('Asset_Digital');
                    setSubType('Software_IP');
                  }
                }}
                className="w-full rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
              >
                <option value="Liquid">Liquid — خزنة نقدية / محفظة / مستحقات</option>
                <option value="Investment">Investment — حساب محفظة استثمارية</option>
                <option value="Hardware">Hardware — أجهزة ومعدات بإهلاك سنوي</option>
                <option value="Digital">Digital — أنظمة وبرمجيات وملكية فكرية</option>
                <option value="Knowledge">Knowledge — علامة تجارية وأصول معرفية</option>
                <option value="Audience">Audience — جمهور وقنوات توزيع</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">التكلفة التاريخية / الرصيد الافتتاحي</label>
              <input
                type="number"
                step="0.01"
                value={historicalCost}
                onChange={(e) => setHistoricalCost(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">تكلفة الاستبدال (للأجهزة والـ IP)</label>
              <input
                type="number"
                step="0.01"
                value={replacementCost}
                onChange={(e) => setReplacementCost(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">نوع الوعاء الفرعي</label>
              <select
                value={liquidType}
                onChange={(e) => setLiquidType(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              >
                <option value="Cash">Cash (نقدي)</option>
                <option value="Visa">Visa / Bank</option>
                <option value="E_Wallet">E-Wallet (محفظة إلكترونية)</option>
                <option value="Receivable">Receivable (مستحق عند الغير)</option>
                <option value="Investment">Investment</option>
                <option value="Asset_Hardware">Asset Hardware</option>
                <option value="Asset_Digital">Asset Digital</option>
                <option value="Knowledge">Knowledge</option>
                <option value="Audience">Audience</option>
                <option value="Unclassified">Unclassified</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">تاريخ الاقتناء</label>
              <input
                type="date"
                value={acquisitionDate}
                onChange={(e) => setAcquisitionDate(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
            </div>
          </div>

          {valuationMethod === 'Hardware' && (
            <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
              <div>
                <label className="block text-slate-400 mb-1">فئة إهلاك الجهاز</label>
                <select
                  value={subType}
                  onChange={(e) => setSubType(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                >
                  <option value="PC">PC / Laptop (إهلاك 18% سنوياً)</option>
                  <option value="Mobile">Mobile (إهلاك 25% سنوياً)</option>
                  <option value="Battery">Battery / Power (إهلاك 35% سنوياً)</option>
                  <option value="Medical">Medical (إهلاك 30% سنوياً)</option>
                  <option value="Used_Market">Used Market (تقييم سوقي ثابت)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">حالة الجهاز الفنية (1 إلى 5)</label>
                <select
                  value={conditionScore}
                  onChange={(e) => setConditionScore(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                >
                  <option value="5">5 — ممتاز كالجديد (100%)</option>
                  <option value="4">4 — جيد جداً (85%)</option>
                  <option value="3">3 — متوسط (70%)</option>
                  <option value="2">2 — مقبول (50%)</option>
                  <option value="1">1 — متهالك (30%)</option>
                </select>
              </div>
            </div>
          )}

          {(valuationMethod === 'Digital' || valuationMethod === 'Knowledge' || valuationMethod === 'Audience') && (
            <div className="grid sm:grid-cols-5 gap-3 pt-2 border-t border-slate-800">
              <div>
                <label className="block text-slate-400 mb-1">التوثيق %</label>
                <input
                  type="number"
                  value={docScore}
                  onChange={(e) => setDocScore(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">قابلية النقل %</label>
                <input
                  type="number"
                  value={transferScore}
                  onChange={(e) => setTransferScore(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">الأتمتة %</label>
                <input
                  type="number"
                  value={autoScore}
                  onChange={(e) => setAutoScore(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">توليد الدخل % (IAS 38)</label>
                <input
                  type="number"
                  value={incomeScore}
                  onChange={(e) => setIncomeScore(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">مستوى IFRS 13</label>
                <select
                  value={ifrsLevel}
                  onChange={(e) => setIfrsLevel(e.target.value as 'L1' | 'L2' | 'L3')}
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                >
                  <option value="L1">L1 (100%)</option>
                  <option value="L2">L2 (90%)</option>
                  <option value="L3">L3 (75%)</option>
                </select>
              </div>
            </div>
          )}

          {/* SVE!Y:AA Strategic Moat, Productivity Impact & Mental Load */}
          <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
            <div>
              <label className="block text-slate-400 mb-1">معامل التوسع الاستراتيجي (Moat Multiplier)</label>
              <input
                type="number"
                step="0.25"
                min="0.5"
                max="10"
                value={moatScalability}
                onChange={(e) => setMoatScalability(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">أثر الإنتاجية (1 إلى 5)</label>
              <input
                type="number"
                min="1"
                max="5"
                value={prodImpact}
                onChange={(e) => setProdImpact(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">العبء الذهني / الصيانة (1 إلى 5)</label>
              <input
                type="number"
                min="1"
                max="5"
                value={mentalLoad}
                onChange={(e) => setMentalLoad(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-500 text-slate-950 font-bold px-5 py-2.5"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ وحساب القيمة العادلة'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-xl bg-slate-800 text-slate-300 px-4 py-2.5"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Liquidity Tier Filter */}
      <div className="flex gap-2 overflow-x-auto">
        {(
          [
            { id: 'ALL', label: 'كل الأصول' },
            { id: 'Cash', label: '💵 كاش سائل' },
            { id: 'Investment_Asset', label: '📈 أصل استثماري' },
            { id: 'Illiquid', label: '🧱 غير سائل / أجهزة / IP / مستحقات' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTierFilter(t.id)}
            className={`rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap ${
              tierFilter === t.id
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-[#0d1421] border border-slate-800 text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Derived Assets Table */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-slate-900/50">
            <tr>
              <th className="p-3.5 text-start">الكود</th>
              <th className="p-3.5 text-start">الأصل / الخزنة</th>
              <th className="p-3.5 text-start">الكيان</th>
              <th className="p-3.5 text-start">طبقة السيولة (O)</th>
              <th className="p-3.5 text-start">تقييم SVE الافتتاحي</th>
              <th className="p-3.5 text-start">صافي حركات LOG</th>
              <th className="p-3.5 text-start">القيمة الحالية</th>
              <th className="p-3.5 text-start">التصفية / الاستراتيجية</th>
              <th className="p-3.5 text-start">تصنيف الزكاة</th>
              <th className="p-3.5 text-start">حالة التدقيق</th>
              <th className="p-3.5 text-center">كشف حساب</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {assets.length === 0 ? (
              <tr>
                <td colSpan={11} className="p-8 text-center text-slate-500">
                  لا توجد أصول مسجلة في هذا التصنيف.
                </td>
              </tr>
            ) : (
              assets.map((a) => (
                <tr key={a.id} className="hover:bg-slate-900/40">
                  <td className="p-3.5 num-mono font-bold text-slate-300">{a.code}</td>
                  <td className="p-3.5 font-bold text-white">
                    {a.name}
                    <span className="block text-[10px] text-slate-500 font-normal">
                      {a.valuationModel}
                    </span>
                  </td>
                  <td className="p-3.5 text-sky-300">{a.entityName}</td>
                  <td className="p-3.5">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        a.liquidityTier === 'Cash'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : a.liquidityTier === 'Investment_Asset'
                            ? 'bg-purple-500/15 text-purple-300'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {a.liquidityTierLabelAr}
                    </span>
                  </td>
                  <td className="p-3.5 num-mono text-slate-300">{fmtMoney(a.openingBalance, cur)}</td>
                  <td
                    className={`p-3.5 num-mono ${
                      a.netTransactions >= 0 ? 'text-emerald-400' : 'text-rose-300'
                    }`}
                  >
                    {a.netTransactions >= 0 ? '+' : ''}
                    {fmtMoney(a.netTransactions, cur)}
                  </td>
                  <td className="p-3.5 num-mono font-bold text-white">
                    {fmtMoney(a.currentValue, cur)}
                  </td>
                  <td className="p-3.5 num-mono text-[11px]">
                    <span className="text-amber-300">تصفية: {fmtMoney(a.liquidationValue, cur)}</span>
                    <span className="block text-purple-300">استراتيجي: {fmtMoney(a.strategicValue, cur)}</span>
                  </td>
                  <td className="p-3.5 text-[11px] text-slate-300">{a.zakatClassAr}</td>
                  <td className="p-3.5 text-[11px]">{a.auditAlertTextAr}</td>
                  <td className="p-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => setSelectedVaultId(a.id)}
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-300"
                    >
                      <Eye size={14} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Vault Ledger Statement Modal */}
      {selectedVault && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-slate-800 bg-[#0e1625] p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white">
                  كشف حساب الخزنة: [{selectedVault.code}] {selectedVault.name}
                </h3>
                <p className="text-xs text-slate-400 num-mono">
                  الافتتاحي: {fmtMoney(selectedVault.openingBalance, cur)} | الرصيد الحالي:{' '}
                  {fmtMoney(selectedVault.currentValue, cur)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVaultId(null)}
                className="text-slate-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-800 text-xs">
              {vaultStatement.length === 0 ? (
                <p className="py-6 text-center text-slate-500">لا توجد حركات مسجلة على هذا الأصل.</p>
              ) : (
                vaultStatement.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <span className="num-mono text-slate-400 me-2">{t.transDate}</span>
                      <span className="font-semibold text-white">{t.category || t.type}</span>
                      {t.note && <span className="text-slate-400 ms-2">— {t.note}</span>}
                    </div>
                    <span className="num-mono font-bold text-emerald-300">
                      {fmtMoney(t.amount, cur)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
