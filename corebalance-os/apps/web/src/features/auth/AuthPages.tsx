import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, KeyRound, Lock, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const AuthLandingPage: React.FC = () => {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [workspaceSlug, setWorkspaceSlug] = useState('');
  const [baseCurrency, setBaseCurrency] = useState('EGP');
  const [licenseKey, setLicenseKey] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setSession(res.accessToken, res.principal);
        if (res.principal.mustChangePassword) {
          navigate('/change-password');
        } else if (res.principal.isSuperAdmin && res.principal.workspaces.length === 0) {
          navigate('/admin');
        } else {
          navigate('/dashboard');
        }
      } else {
        const res = await api.register({
          email,
          password,
          fullName,
          workspaceName,
          workspaceSlug,
          baseCurrency,
          licenseKey: licenseKey.trim() || undefined,
        });
        setSession(res.accessToken, res.principal, res.workspaceId);
        navigate('/migration');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام العملية');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid lg:grid-cols-5 rounded-3xl border border-slate-800 bg-[#0c1320]/95 shadow-2xl overflow-hidden">
        {/* Brand Architecture Panel */}
        <div className="lg:col-span-2 bg-gradient-to-b from-emerald-950/40 via-slate-900/60 to-slate-950 p-8 border-b lg:border-b-0 lg:border-e border-slate-800 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 mb-6">
              <ShieldCheck size={16} />
              <span>CoreBalance OS v5.0 SaaS</span>
            </div>
            <h1 className="text-2xl font-bold text-white leading-snug">
              نظام التشغيل المالي وعزل الكيانات وإدارة الثروات
            </h1>
            <p className="text-xs text-slate-400 mt-3 leading-relaxed">
              منصة سحابية متعددة المستخدمين مبنية بمعمارية EcoFin Pro الصارمة (عزل المستأجرين RLS،
              حسابات عشرية دقيقة، محرك تقييم الأصول SVE 4.5، شلال الأهداف، ومركز التدقيق اللحظي بـ 29 فحصاً).
            </p>
          </div>

          <div className="mt-8 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-[11px] text-slate-400 space-y-1.5">
            <p className="font-bold text-amber-300 flex items-center gap-1.5">
              <KeyRound size={13} />
              <span>بيانات تجربة قيادة المنصة (Super Admin):</span>
            </p>
            <p className="num-mono text-slate-300">admin@corebalance.os</p>
            <p className="num-mono text-slate-300">Admin@CoreBalance2026</p>
            <p className="text-slate-500 pt-1">
              أو أنشئ حساب مشترك جديد واستخدم كود التفعيل:{' '}
              <code className="text-emerald-300">CBOS-FOUNDER-2026-PRO1</code>
            </p>
          </div>
        </div>

        {/* Form Panel */}
        <div className="lg:col-span-3 p-8">
          <div className="flex rounded-2xl bg-slate-900 p-1 border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition ${
                mode === 'login' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition ${
                mode === 'register' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              إنشاء مساحة عمل جديدة
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {mode === 'register' && (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">الاسم الكامل</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="محمد خالد"
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">العملة الأساسية للمساحة</label>
                    <select
                      value={baseCurrency}
                      onChange={(e) => setBaseCurrency(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white num-mono"
                    >
                      <option value="EGP">EGP — الجنيه المصري</option>
                      <option value="USD">USD — الدولار الأمريكي</option>
                      <option value="SAR">SAR — الريال السعودي</option>
                      <option value="AED">AED — الدرهم الإماراتي</option>
                    </select>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">اسم المساحة المالية / القابضة</label>
                    <input
                      type="text"
                      value={workspaceName}
                      onChange={(e) => {
                        setWorkspaceName(e.target.value);
                        if (!workspaceSlug) {
                          setWorkspaceSlug(
                            e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')
                              .replace(/^-|-$/g, ''),
                          );
                        }
                      }}
                      placeholder="TVH Holding"
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">المعرف الفريد (Workspace Slug)</label>
                    <input
                      type="text"
                      value={workspaceSlug}
                      onChange={(e) => setWorkspaceSlug(e.target.value.toLowerCase())}
                      placeholder="tvh-holding"
                      className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white num-mono"
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-slate-400 mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white num-mono"
                required
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">كلمة المرور (8 أحرف على الأقل)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white"
                required
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-slate-400 mb-1">
                  كود التفعيل التجاري (اختياري — اتركه فارغاً لباقة التجربة المجانية 14 يوماً)
                </label>
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder="CBOS-XXXX-XXXX-XXXX"
                  className="w-full rounded-xl bg-slate-900 border border-emerald-500/30 px-3.5 py-2.5 text-emerald-300 num-mono tracking-widest"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 text-sm transition"
            >
              {loading
                ? 'جاري المعالجة...'
                : mode === 'login'
                  ? 'دخول إلى المنصة'
                  : 'إنشاء المساحة والبدء'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export const ChangePasswordGatePage: React.FC = () => {
  const navigate = useNavigate();
  const updatePrincipal = useAuthStore((s) => s.updatePrincipal);
  const [newPassword, setNewPassword] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      const updated = await api.changePassword(newPassword);
      updatePrincipal(updated);
      navigate('/dashboard');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'فشل تغيير كلمة المرور');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4 text-xs"
      >
        <div className="flex items-center gap-2 text-amber-400 font-bold text-base">
          <Lock size={18} />
          <span>تغيير كلمة المرور المؤقتة إلزامي</span>
        </div>
        <p className="text-slate-400">
          وفق سياسة أمان المنصة (ADR-0004 D5)، يجب تعيين كلمة مرور شخصية جديدة قبل الوصول للبيانات المالية.
        </p>
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="كلمة المرور الجديدة (8 أحرف فأكثر)"
          className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2.5 text-white"
          required
        />
        {err && <p className="text-rose-400">{err}</p>}
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-emerald-500 text-slate-950 font-bold py-2.5"
        >
          {saving ? 'جاري التحديث...' : 'حفظ ومتابعة'}
        </button>
      </form>
    </div>
  );
};

export const WorkspacePickerPage: React.FC = () => {
  const navigate = useNavigate();
  const { principal, activeWorkspaceId, setActiveWorkspaceId, updatePrincipal } = useAuthStore();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [currency, setCurrency] = useState('EGP');
  const [seedDemo, setSeedDemo] = useState(true);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');

  if (!principal) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setCreating(true);
    try {
      const ws = await api.createWorkspace({
        name,
        slug,
        baseCurrency: currency,
        seedDemo,
      });
      const freshPrincipal = await api.me();
      updatePrincipal(freshPrincipal);
      setActiveWorkspaceId(ws.id);
      navigate('/dashboard');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر إنشاء المساحة');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">مساحات العمل المالية (Workspaces)</h1>
          <p className="text-xs text-slate-400 mt-1">
            كل مساحة معزولة محاسبياً بالكامل — يمكنك الاحتفاظ بمساحتك الحقيقية وإنشاء مساحة ثانية لتجربة المنتج التجاري.
          </p>
        </div>
        {principal.isSuperAdmin && (
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="rounded-xl bg-amber-500/15 border border-amber-500/30 px-4 py-2 text-xs font-bold text-amber-300"
          >
            لوحة قيادة المنصة (/admin)
          </button>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {principal.workspaces.map((ws) => (
          <button
            key={ws.id}
            type="button"
            onClick={() => {
              setActiveWorkspaceId(ws.id);
              navigate('/dashboard');
            }}
            className={`text-start rounded-2xl border p-5 transition ${
              activeWorkspaceId === ws.id
                ? 'border-emerald-500 bg-emerald-500/10'
                : 'border-slate-800 bg-[#0d1421] hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-2">
                <Building2 size={16} className="text-emerald-400" />
                {ws.name}
              </span>
              <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-[10px] num-mono text-emerald-300">
                {ws.planCode}
              </span>
            </div>
            <p className="text-xs text-slate-400 num-mono mt-2">
              /{ws.slug} • {ws.baseCurrency} • دورك: {ws.role}
            </p>
          </button>
        ))}
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4 text-xs"
      >
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Plus size={16} className="text-emerald-400" />
          <span>إنشاء مساحة مالية جديدة (للاختبار التجاري أو لكيان مستقل)</span>
        </h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم المساحة (مثال: نسخة اختبار الديمو)"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 text-white"
            required
          />
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            placeholder="demo-sandbox-2027"
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 text-white num-mono"
            required
          />
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5 text-white num-mono"
          >
            <option value="EGP">EGP</option>
            <option value="USD">USD</option>
            <option value="SAR">SAR</option>
            <option value="AED">AED</option>
          </select>
        </div>

        <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={seedDemo}
            onChange={(e) => setSeedDemo(e.target.checked)}
            className="rounded accent-emerald-500"
          />
          <Sparkles size={14} className="text-amber-400" />
          <span>حقن بيانات تجارية نموذجية متكاملة فوراً لاختبار الـ 21 موديولاً</span>
        </label>

        {err && <p className="text-rose-400">{err}</p>}

        <button
          type="submit"
          disabled={creating}
          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-5 py-2.5"
        >
          {creating ? 'جاري الإنشاء...' : 'إنشاء وفتح المساحة'}
        </button>
      </form>
    </div>
  );
};
