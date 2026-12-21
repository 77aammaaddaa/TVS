import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';

export const MigrationStudioPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshWorkbook } = useWorkbook();
  const [csvText, setCsvText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleLoadDemo = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      await api.loadDemoSandbox();
      await refreshWorkbook();
      setStatusMsg('✅ تم حقن البيانات التجارية النموذجية (3 كيانات + مجموعة قابضة + SVE + محافظ + أهداف) بنجاح!');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'حدث خطأ');
    } finally {
      setBusy(false);
    }
  };

  const handleFactoryReset = async () => {
    const ok = window.confirm(
      'سيتم أخذ لقطة ثروة احتياطية (SNAP) تلقائياً ثم تصفير كافة الأصول والحركات والديون للبدء من الصفر كعميل تجاري جديد. هل أنت متأكد؟',
    );
    if (!ok) return;
    setBusy(true);
    setStatusMsg('');
    try {
      await api.factoryReset(true);
      await refreshWorkbook();
      setStatusMsg('✅ تم تصفير المصنع بأمان وحفظ نسخة اللقطة في أرشيف SNAP — النظام جاهز لإدخال بيانات تجربة جديدة!');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'حدث خطأ');
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    const raw = await api.exportJson();
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corebalance-backup-${raw.settings.sysToday}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      await api.importJson(parsed);
      await refreshWorkbook();
      setStatusMsg('✅ تم استيراد ملف CoreBalance JSON وتحديث كافة الموديولات الـ 13 بنجاح!');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'ملف JSON غير صالح');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg('');
    try {
      await api.importCsv(csvText);
      await refreshWorkbook();
      setCsvText('');
      setStatusMsg('✅ تم استيراد بيانات الـ CSV وبناء الخزائن والفئات والحركات تلقائياً!');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'تعذر استيراد الـ CSV');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">
          استوديو التهيئة التجارية، ترحيل الشيت، التصفير وبيئة الديمو (Onboarding & Sandbox)
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          صُمم خصيصاً لدعم دورة الاختبار التجاري: اختبر بياناتك الفعلية ➔ صدّر نسخة احتياطية ➔ صفّر المصنع ➔ جرّب رحلة العميل الجديد أو بيانات الديمو.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs font-semibold text-emerald-200 flex items-center justify-between">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="rounded-lg bg-emerald-500 text-slate-950 font-bold px-3 py-1"
          >
            عرض الداشبورد ←
          </button>
        </div>
      )}

      {/* Commercial Testing Cards */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="rounded-3xl border border-emerald-500/30 bg-[#0d1421] p-6 flex flex-col justify-between space-y-4">
          <div>
            <Sparkles size={24} className="text-emerald-400 mb-3" />
            <h2 className="font-bold text-white text-base">1. تحميل بيانات التجربة التجارية (Demo Sandbox)</h2>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              يحقن نموذج رائد أعمال متكامل (محفظة شخصية + شركة تقنية + متجر إلكتروني تحت مجموعة قابضة) لاختبار جميع الميزات والـ 29 فحص تدقيق.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleLoadDemo}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 text-xs"
          >
            حقن بيانات الديمو التجارية
          </button>
        </div>

        <div className="rounded-3xl border border-rose-500/30 bg-[#0d1421] p-6 flex flex-col justify-between space-y-4">
          <div>
            <RotateCcw size={24} className="text-rose-400 mb-3" />
            <h2 className="font-bold text-white text-base">2. تصفير المصنع لبدء تجربة جديدة (Factory Reset)</h2>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              يحفظ لقطة ثروة تلقائية في أرشيف SNAP، ثم يحذف جميع البيانات التشغيلية لتبدأ من الصفر تماماً وتختبر إدخال عميل جديد.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleFactoryReset}
            className="w-full rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold py-2.5 text-xs"
          >
            تصفير البيانات والبدء من جديد
          </button>
        </div>

        <div className="rounded-3xl border border-sky-500/30 bg-[#0d1421] p-6 flex flex-col justify-between space-y-4">
          <div>
            <Download size={24} className="text-sky-400 mb-3" />
            <h2 className="font-bold text-white text-base">3. نسخ احتياطي واستعادة (CoreBalance JSON)</h2>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              صدّر كامل بيانات مساحتك الحالية كملف JSON مهيكل، أو استورد ملف بيانات شيت CoreBalance 4.5.0 المحوّل في ثانية واحدة.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex-1 rounded-xl bg-sky-500 text-slate-950 font-bold py-2.5 text-xs"
            >
              تصدير JSON
            </button>
            <label className="flex-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 text-xs text-center cursor-pointer flex items-center justify-center gap-1">
              <Upload size={14} />
              <span>استيراد JSON</span>
              <input
                type="file"
                accept=".json"
                onChange={handleImportJsonFile}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {/* CSV / Monefy Importer */}
      <form
        onSubmit={handleImportCsv}
        className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3 text-xs"
      >
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <FileSpreadsheet size={17} className="text-amber-400" />
          <span>مستورد سريع من ملفات CSV / Monefy Pro</span>
        </h3>
        <p className="text-slate-400">
          الصق محتوى ملف الـ CSV بصيغة (<code className="num-mono text-slate-300">date,account,category,amount,currency,converted,currency,description</code>) لبناء الحسابات والفئات وسجل الحركات تلقائياً:
        </p>
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder={'date,account,category,amount,currency,converted,currency,description\n2026-12-01,Cash,Salary,15000,EGP,15000,EGP,December Salary\n2026-12-02,Cash,Grocery,-450,EGP,-450,EGP,Weekly Market'}
          className="w-full rounded-2xl bg-slate-900 border border-slate-800 p-3 text-white num-mono"
          required
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-amber-400 text-slate-950 font-bold px-5 py-2.5"
        >
          استيراد وبناء الدفتر من CSV
        </button>
      </form>
    </div>
  );
};
