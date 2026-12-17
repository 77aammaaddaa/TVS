import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Copy, Key, Megaphone, PowerOff, ShieldAlert } from 'lucide-react';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const SuperAdminConsolePage: React.FC = () => {
  const navigate = useNavigate();
  const { principal, clearSession } = useAuthStore();
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof api.getAdminOverview>> | null>(
    null,
  );
  const [planCode, setPlanCode] = useState('ENTREPRENEUR');
  const [partnerCode, setPartnerCode] = useState('DIRECT');
  const [notes, setNotes] = useState('');

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const reload = () => {
    api.getAdminOverview().then(setOverview).catch(() => {});
  };

  useEffect(() => {
    reload();
  }, []);

  if (!principal?.isSuperAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center text-rose-400">
        غير مصرح بالوصول — هذه اللوحة لمشرفي المنصة فقط.
      </div>
    );
  }

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.adminGenerateLicense({ planCode, partnerCode, notes });
    setNotes('');
    reload();
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.adminCreateAnnouncement({ title: annTitle, body: annBody, severity: 'info' });
    setAnnTitle('');
    setAnnBody('');
    reload();
  };

  return (
    <div className="min-h-screen max-w-7xl mx-auto p-6 space-y-6 text-xs">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <ShieldAlert className="text-amber-400" size={26} />
            <span>مركز قيادة منصة CoreBalance OS السحابية (Super Admin)</span>
          </h1>
          <p className="text-slate-400 mt-1 num-mono">
            Storage Driver: {overview?.storageDriver ?? '...'} • {principal.email}
          </p>
        </div>

        <div className="flex gap-2">
          {principal.workspaces.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-white font-bold"
            >
              <ArrowRight size={14} />
              <span>مساحات العمل</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              clearSession();
              navigate('/login');
            }}
            className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2 text-rose-300 font-bold"
          >
            خروج
          </button>
        </div>
      </header>

      {overview && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
              <p className="text-slate-400">المستخدمون المسجلون</p>
              <p className="text-2xl font-bold text-white num-mono mt-1">{overview.totalUsers}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
              <p className="text-slate-400">مساحات العمل النشطة</p>
              <p className="text-2xl font-bold text-emerald-400 num-mono mt-1">
                {overview.totalWorkspaces}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
              <p className="text-slate-400">التراخيص المتاحة</p>
              <p className="text-2xl font-bold text-amber-300 num-mono mt-1">
                {overview.activeLicenses} / {overview.totalLicenses}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0d1421] p-5">
              <p className="text-slate-400">الاشتراكات المفعلة</p>
              <p className="text-2xl font-bold text-sky-300 num-mono mt-1">
                {overview.activeSubscriptions}
              </p>
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            {/* License Key Generator */}
            <form
              onSubmit={handleGenerate}
              className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4 h-fit"
            >
              <h2 className="font-bold text-sm text-white flex items-center gap-2">
                <Key size={16} className="text-emerald-400" />
                <span>توليد كود ترخيص تجاري جديد</span>
              </h2>
              <select
                value={planCode}
                onChange={(e) => setPlanCode(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 text-white"
              >
                <option value="PERSONAL">PERSONAL — الأفراد</option>
                <option value="ENTREPRENEUR">ENTREPRENEUR — رواد الأعمال</option>
                <option value="ENTERPRISE">ENTERPRISE — الشركات القابضة</option>
                <option value="LIFETIME">LIFETIME — مدى الحياة</option>
              </select>
              <input
                type="text"
                value={partnerCode}
                onChange={(e) => setPartnerCode(e.target.value)}
                placeholder="كود الشريك / الموزع"
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظة العميل..."
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
              >
                توليد كود CBOS
              </button>
            </form>

            {/* Licenses Table */}
            <div className="lg:col-span-2 rounded-3xl border border-slate-800 bg-[#0d1421] p-6 overflow-x-auto">
              <h2 className="font-bold text-sm text-white mb-4">سجل التراخيص والاشتراكات</h2>
              <table className="w-full">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="p-2.5 text-start">الكود</th>
                    <th className="p-2.5 text-start">الباقة</th>
                    <th className="p-2.5 text-start">الحالة</th>
                    <th className="p-2.5 text-start">المساحة المرتبطة</th>
                    <th className="p-2.5 text-center">إيقاف/تفعيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {overview.licenses.map((l) => (
                    <tr key={l.id}>
                      <td className="p-2.5 num-mono font-bold text-emerald-300 flex items-center gap-2">
                        <span>{l.licenseKey}</span>
                        <button
                          type="button"
                          onClick={() => navigator.clipboard.writeText(l.licenseKey)}
                          className="text-slate-400 hover:text-white"
                        >
                          <Copy size={13} />
                        </button>
                      </td>
                      <td className="p-2.5 num-mono text-white">{l.planCode}</td>
                      <td className="p-2.5">{l.status}</td>
                      <td className="p-2.5 text-slate-400">{l.workspaceName ?? 'غير مستخدم'}</td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => api.adminToggleLicense(l.id).then(reload)}
                          className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5 text-rose-300"
                        >
                          <PowerOff size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Workspaces Usage & Broadcast Announcements */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3">
              <h2 className="font-bold text-sm text-white">مساحات المشتركين ومؤشرات الاستهلاك</h2>
              {overview.workspaces.length === 0 ? (
                <p className="text-slate-500">لا توجد مساحات مشتركين بعد.</p>
              ) : (
                overview.workspaces.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-2xl bg-slate-900 p-3.5 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-bold text-white">
                        {w.name} <span className="num-mono text-slate-400">(/{w.slug})</span>
                      </p>
                      <p className="text-slate-400 mt-0.5">
                        كيانات: {w.entitiesCount} • أصول: {w.assetsCount} • حركات: {w.transactionsCount}
                      </p>
                    </div>
                    <span className="num-mono text-emerald-300 font-bold">{w.planCode}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleBroadcast}
              className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3"
            >
              <h2 className="font-bold text-sm text-white flex items-center gap-2">
                <Megaphone size={16} className="text-sky-400" />
                <span>بث إعلان عام لجميع المشتركين</span>
              </h2>
              <input
                type="text"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="عنوان الإعلان"
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                required
              />
              <textarea
                rows={3}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="نص التحديث أو التنبيه..."
                className="w-full rounded-xl bg-slate-900 border border-slate-800 p-3 text-white"
                required
              />
              <button
                type="submit"
                className="rounded-xl bg-sky-400 text-slate-950 font-bold px-5 py-2"
              >
                نشر الإعلان
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
