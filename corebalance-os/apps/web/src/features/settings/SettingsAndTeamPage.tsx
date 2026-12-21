import React, { useEffect, useState } from 'react';
import { Building2, Plus, Users } from 'lucide-react';
import { useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const SettingsAndTeamPage: React.FC = () => {
  const { workbook, refreshWorkbook } = useWorkbook();

  // Settings
  const [sysToday, setSysToday] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [pinDate, setPinDate] = useState(false);
  const [reserve30, setReserve30] = useState(true);
  const [baseSalary, setBaseSalary] = useState('0');

  // New Entity Group & Entity
  const [grpCode, setGrpCode] = useState('');
  const [grpName, setGrpName] = useState('');

  const [entCode, setEntCode] = useState('');
  const [entName, setEntName] = useState('');
  const [entType, setEntType] = useState<'Personal' | 'Business'>('Business');
  const [entGroupId, setEntGroupId] = useState('');

  // New Category
  const [catName, setCatName] = useState('');
  const [isCirc, setIsCirc] = useState(false);
  const [isCharity, setIsCharity] = useState(false);

  // Team Members (RBAC)
  const [members, setMembers] = useState<
    Array<{ membershipId: string; email: string; fullName: string; role: string }>
  >([]);
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<'admin' | 'accountant' | 'operator' | 'viewer'>('accountant');
  const [invitedTempPwd, setInvitedTempPwd] = useState('');

  useEffect(() => {
    if (workbook) {
      setSysToday(workbook.settings.sysToday);
      setPinDate(Boolean(workbook.settings.sysTodayPinned));
      setReserve30(workbook.settings.reserve30DayObligations ?? true);
      setBaseSalary(String(workbook.settings.salaryForecast.baseAmount));
    }
    api
      .listMembers()
      .then(setMembers)
      .catch(() => {});
  }, [workbook?.workspaceId]);

  if (!workbook) return null;

  const handleSaveClock = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateSettings({
      sysToday,
      sysTodayPinned: pinDate,
      reserve30DayObligations: reserve30,
      salaryForecast: {
        ...workbook.settings.salaryForecast,
        baseAmount: Number(baseSalary) || 0,
      },
    });
    await refreshWorkbook();
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertEntityGroup({ code: grpCode, name: grpName });
    await refreshWorkbook();
    setGrpCode('');
    setGrpName('');
  };

  const handleAddEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertEntity({
      code: entCode,
      name: entName,
      entityType: entType,
      groupId: entGroupId || null,
      currency: workbook.settings.baseCurrency,
    });
    await refreshWorkbook();
    setEntCode('');
    setEntName('');
  };

  const handleAddCat = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertCategory({
      name: catName,
      kind: 'Both',
      isCirculationPassThrough: isCirc,
      isCharity,
      isSystemIncome: false,
    });
    await refreshWorkbook();
    setCatName('');
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.inviteMember({
      email: invEmail,
      fullName: invName,
      role: invRole,
      allowedEntityIds: null,
    });
    setInvitedTempPwd(
      `تمت دعوة ${res.email} بدور (${res.role}) — كلمة المرور المؤقتة (تتطلب التغيير عند أول دخول): ${res.tempPasswordIssued}`,
    );
    setInvEmail('');
    setInvName('');
    setMembers(await api.listMembers());
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">
          مركز الإعدادات السيادية، الكيانات والمجموعات، وإدارة أعضاء الفريق (SET + RBAC)
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          تحكم كامل في الكيانات، المجموعات القابضة، شجرة الفئات، ساعة النظام المركزية SYS_TODAY، وصلاحيات الفريق.
        </p>
      </div>

      {/* Master Clock SYS_TODAY & Salary Model */}
      <form
        onSubmit={handleSaveClock}
        className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5 grid sm:grid-cols-3 gap-3 text-xs items-end"
      >
        <div>
          <label className="block text-slate-400 mb-1">ساعة النظام المركزية (SYS_TODAY)</label>
          <input
            type="date"
            value={sysToday}
            onChange={(e) => setSysToday(e.target.value)}
            disabled={!pinDate}
            className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono disabled:opacity-60"
          />
          <label className="mt-2 flex items-center gap-2 text-slate-400">
            <input type="checkbox" checked={pinDate} onChange={(e) => setPinDate(e.target.checked)} />
            تثبيت التاريخ (بدونها يتبع تاريخ اليوم)
          </label>
          <label className="mt-1 flex items-center gap-2 text-slate-400">
            <input type="checkbox" checked={reserve30} onChange={(e) => setReserve30(e.target.checked)} />
            حجز التزامات 30 يوم قبل حساب الكاش الحر
          </label>
        </div>
        <div>
          <label className="block text-slate-400 mb-1">راتب/دخل الأساس الشهري لتوقعات FCST</label>
          <input
            type="number"
            value={baseSalary}
            onChange={(e) => setBaseSalary(e.target.value)}
            className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
        >
          تحديث إعدادات المحرك
        </button>
      </form>

      {/* Dynamic Entities & Holding Groups */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4 text-xs">
          <h2 className="font-bold text-sm text-white flex items-center gap-2">
            <Building2 size={16} className="text-emerald-400" />
            <span>الكيانات المالية المستقلة ({workbook.entities.length})</span>
          </h2>
          <div className="space-y-2">
            {workbook.entities.map((e) => (
              <div
                key={e.id}
                className="flex items-center justify-between rounded-xl bg-slate-900 px-3.5 py-2.5"
              >
                <span className="font-bold text-white">
                  [{e.code}] {e.name}
                </span>
                <span className="text-sky-300">{e.entityType}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddEntity} className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={entCode}
              onChange={(e) => setEntCode(e.target.value)}
              placeholder="الكود (مثال: SaaS-CO)"
              className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              required
            />
            <input
              type="text"
              value={entName}
              onChange={(e) => setEntName(e.target.value)}
              placeholder="اسم الكيان المالي"
              className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              required
            />
            <select
              value={entType}
              onChange={(e) => setEntType(e.target.value as 'Personal' | 'Business')}
              className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
            >
              <option value="Business">Business — نشاط تجاري</option>
              <option value="Personal">Personal — ذمة شخصية</option>
            </select>
            <select
              value={entGroupId}
              onChange={(e) => setEntGroupId(e.target.value)}
              className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
            >
              <option value="">— بدون مجموعة قابضة —</option>
              {workbook.entityGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  مجموعة: {g.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-2 rounded-xl bg-emerald-500 text-slate-950 font-bold py-2 flex items-center justify-center gap-1"
            >
              <Plus size={14} />
              <span>إضافة كيان مالي جديد</span>
            </button>
          </form>
        </div>

        {/* Holding Groups & Categories */}
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-5 text-xs">
          <div className="space-y-3">
            <h2 className="font-bold text-sm text-white">المجموعات القابضة (Holding Groups)</h2>
            <form onSubmit={handleAddGroup} className="flex gap-2">
              <input
                type="text"
                value={grpCode}
                onChange={(e) => setGrpCode(e.target.value)}
                placeholder="كود (TVH)"
                className="w-28 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
                required
              />
              <input
                type="text"
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
                placeholder="اسم المجموعة القابضة"
                className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                required
              />
              <button
                type="submit"
                className="rounded-xl bg-amber-400 text-slate-950 font-bold px-3.5 py-2"
              >
                إضافة
              </button>
            </form>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-800">
            <h2 className="font-bold text-sm text-white">إضافة فئة تصنيف جديدة (Category)</h2>
            <form onSubmit={handleAddCat} className="space-y-2.5">
              <input
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="اسم الفئة"
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                required
              />
              <div className="flex flex-wrap gap-4 text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCirc}
                    onChange={(e) => setIsCirc(e.target.checked)}
                  />
                  <span>فئة تدوير/سلف مشتركة (تُعزل عن التدفق الصافي)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCharity}
                    onChange={(e) => setIsCharity(e.target.checked)}
                  />
                  <span>صدقات وزكاة (تدخل في مؤشر GSR%)</span>
                </label>
              </div>
              <button
                type="submit"
                className="rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2"
              >
                حفظ الفئة
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Team Members & RBAC */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4 text-xs">
        <h2 className="font-bold text-sm text-white flex items-center gap-2">
          <Users size={16} className="text-sky-400" />
          <span>أعضاء مساحة العمل والصلاحيات (Team RBAC — EcoFin Pro Standard)</span>
        </h2>

        {invitedTempPwd && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-200 num-mono">
            {invitedTempPwd}
          </div>
        )}

        <form onSubmit={handleInvite} className="grid sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={invName}
            onChange={(e) => setInvName(e.target.value)}
            placeholder="اسم العضو"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
            required
          />
          <input
            type="email"
            value={invEmail}
            onChange={(e) => setInvEmail(e.target.value)}
            placeholder="البريد الإلكتروني"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
            required
          />
          <select
            value={invRole}
            onChange={(e) => setInvRole(e.target.value as typeof invRole)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
          >
            <option value="admin">Admin — مدير مالي كامل</option>
            <option value="accountant">Accountant — محاسب ومراجع</option>
            <option value="operator">Operator — مدخل حركات يومية</option>
            <option value="viewer">Viewer — مراقب قراءة فقط</option>
          </select>
          <button
            type="submit"
            className="rounded-xl bg-emerald-500 text-slate-950 font-bold py-2"
          >
            دعوة عضو جديد
          </button>
        </form>

        <div className="divide-y divide-slate-800">
          {members.map((m) => (
            <div key={m.membershipId} className="py-2.5 flex items-center justify-between">
              <div>
                <span className="font-bold text-white">{m.fullName}</span>
                <span className="text-slate-400 num-mono ms-2">({m.email})</span>
              </div>
              <span className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-0.5 num-mono text-emerald-300">
                {m.role}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
