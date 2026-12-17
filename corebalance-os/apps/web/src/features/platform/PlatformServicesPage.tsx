import React, { useEffect, useState } from 'react';
import { Code2, KeyRound, LifeBuoy, Shield, Smartphone } from 'lucide-react';
import { useWorkbook } from '@/hooks/useWorkbook';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const PlatformServicesPage: React.FC = () => {
  const { workbook } = useWorkbook();
  const { getActiveWorkspace, updatePrincipal } = useAuthStore();
  const activeWs = getActiveWorkspace();

  const [licenseKey, setLicenseKey] = useState('');
  const [licMsg, setLicMsg] = useState('');

  const [keyLabel, setKeyLabel] = useState('Agent GEMI Read-Only Connector');
  const [issuedRawKey, setIssuedRawKey] = useState('');
  const [apiKeys, setApiKeys] = useState<Array<{ id: string; label: string; keyPrefix: string }>>([]);

  const [deviceName, setDeviceName] = useState('Mobile PWA Companion');
  const [devices, setDevices] = useState<Array<{ id: string; deviceName: string; deviceFingerprint: string }>>([]);

  const [supportReason, setSupportReason] = useState('مراجعة مطابقة أرصدة');
  const [grants, setGrants] = useState<Array<{ id: string; reason: string; expiresAt: string; revokedAt: string | null }>>([]);

  const [audits, setAudits] = useState<Array<{ id: string; actorEmail: string; action: string; createdAt: string }>>([]);

  const loadAll = () => {
    api.listHeadlessKeys().then(setApiKeys).catch(() => {});
    api.listDevices().then(setDevices).catch(() => {});
    api.listSupportGrants().then(setGrants).catch(() => {});
    api.listAuditLogs().then(setAudits).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, [activeWs?.id]);

  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    setLicMsg('');
    try {
      const res = await api.activateLicense(licenseKey);
      const freshMe = await api.me();
      updatePrincipal(freshMe);
      setLicMsg(`✅ تم تفعيل الباقة (${res.planCode}) بنجاح!`);
      setLicenseKey('');
    } catch (err) {
      setLicMsg(err instanceof Error ? err.message : 'فشل التفعيل');
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.createHeadlessKey(keyLabel);
    setIssuedRawKey(res.rawApiKey);
    loadAll();
  };

  const handlePairDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.pairDevice(deviceName);
    loadAll();
  };

  const handleGrantSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.grantSupportAccess(supportReason, 4);
    loadAll();
  };

  return (
    <div className="space-y-6 text-xs">
      <div>
        <h1 className="text-xl font-bold text-white">
          خدمات المنصة السحابية: الاشتراك، واجهة Headless API، الأجهزة، الدعم، وسجل التدقيق
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          كامل خدمات البنية التحتية لمنصة EcoFin Pro مطبقة على مساحتك المالية الحالية.
        </p>
      </div>

      {/* Subscription & License Upgrade */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4">
          <h2 className="font-bold text-sm text-white flex items-center gap-2">
            <KeyRound size={16} className="text-emerald-400" />
            <span>الباقة الحالية وتفعيل التراخيص التجارية (P03)</span>
          </h2>
          <div className="rounded-2xl bg-slate-900 p-4 flex items-center justify-between">
            <div>
              <p className="text-slate-400">الباقة النشطة</p>
              <p className="font-bold text-lg text-emerald-300 num-mono mt-0.5">
                {activeWs?.planCode} ({activeWs?.subscriptionStatus})
              </p>
            </div>
            <span className="text-slate-400">
              {activeWs?.enabledModules.length} موديول مفعل
            </span>
          </div>
          <form onSubmit={handleActivateLicense} className="flex gap-2">
            <input
              type="text"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
              placeholder="CBOS-XXXX-XXXX-XXXX"
              className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white num-mono"
              required
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2"
            >
              تفعيل كود
            </button>
          </form>
          {licMsg && <p className="text-amber-300">{licMsg}</p>}
        </div>

        {/* Headless API (Sheet `api` tab replacement) */}
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-4">
          <h2 className="font-bold text-sm text-white flex items-center gap-2">
            <Code2 size={16} className="text-sky-400" />
            <span>مفاتيح القراءة الآلية Headless API (بديل تبويب api)</span>
          </h2>
          <form onSubmit={handleCreateApiKey} className="flex gap-2">
            <input
              type="text"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              required
            />
            <button
              type="submit"
              className="rounded-xl bg-sky-400 text-slate-950 font-bold px-4 py-2"
            >
              توليد مفتاح
            </button>
          </form>
          {issuedRawKey && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 num-mono text-emerald-300 break-all">
              انسخ المفتاح الآن (يظهر مرة واحدة): {issuedRawKey}
              <span className="block text-[10px] text-slate-400 mt-1">
                GET /api/v1/headless/snapshot (Header: x-api-key)
              </span>
            </div>
          )}
          <div className="space-y-1.5">
            {apiKeys.map((k) => (
              <div key={k.id} className="flex justify-between rounded-xl bg-slate-900 px-3 py-2">
                <span className="text-white">{k.label}</span>
                <span className="num-mono text-slate-400">{k.keyPrefix}...</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Headless API JSON Preview */}
      {workbook && (
        <details className="rounded-3xl border border-slate-800 bg-[#0d1421] p-5">
          <summary className="font-bold text-sm text-white cursor-pointer">
            معاينة مخرج واجهة القراءة الآلية الحي (Headless API JSON Payload)
          </summary>
          <pre className="mt-3 rounded-2xl bg-slate-950 p-4 overflow-x-auto num-mono text-[11px] text-emerald-300 max-h-72">
            {JSON.stringify(workbook.dashboard.headlessApi, null, 2)}
          </pre>
        </details>
      )}

      {/* Paired Devices & Consent Support Access */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3">
          <h2 className="font-bold text-sm text-white flex items-center gap-2">
            <Smartphone size={16} className="text-purple-400" />
            <span>الأجهزة الموثوقة لمزامنة الأوفلاين (Paired Devices)</span>
          </h2>
          <form onSubmit={handlePairDevice} className="flex gap-2">
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              required
            />
            <button
              type="submit"
              className="rounded-xl bg-purple-400 text-slate-950 font-bold px-4 py-2"
            >
              ربط جهاز
            </button>
          </form>
          {devices.map((d) => (
            <div key={d.id} className="flex justify-between rounded-xl bg-slate-900 px-3 py-2">
              <span className="text-white">{d.deviceName}</span>
              <span className="num-mono text-slate-400">{d.deviceFingerprint}</span>
            </div>
          ))}
        </div>

        <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3">
          <h2 className="font-bold text-sm text-white flex items-center gap-2">
            <LifeBuoy size={16} className="text-amber-400" />
            <span>بوابة تصاريح الدعم الفني المؤقتة (Support Access — 4 ساعات)</span>
          </h2>
          <form onSubmit={handleGrantSupport} className="flex gap-2">
            <input
              type="text"
              value={supportReason}
              onChange={(e) => setSupportReason(e.target.value)}
              className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
              required
            />
            <button
              type="submit"
              className="rounded-xl bg-amber-400 text-slate-950 font-bold px-4 py-2"
            >
              منح تصريح مؤقت
            </button>
          </form>
          {grants.map((g) => (
            <div key={g.id} className="flex items-center justify-between rounded-xl bg-slate-900 px-3 py-2">
              <div>
                <span className="text-white">{g.reason}</span>
                <span className="block text-[10px] num-mono text-slate-400">
                  ينتهي: {g.expiresAt.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
              {g.revokedAt ? (
                <span className="text-slate-500">ملغي</span>
              ) : (
                <button
                  type="button"
                  onClick={() => api.revokeSupportAccess(g.id).then(loadAll)}
                  className="text-rose-400 font-bold"
                >
                  إلغاء فوري
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Immutable Security Audit Log */}
      <div className="rounded-3xl border border-slate-800 bg-[#0d1421] p-6 space-y-3">
        <h2 className="font-bold text-sm text-white flex items-center gap-2">
          <Shield size={16} className="text-emerald-400" />
          <span>سجل التدقيق الأمني غير القابل للتعديل (Immutable Audit Trail)</span>
        </h2>
        <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70">
          {audits.map((a) => (
            <div key={a.id} className="py-2 flex items-center justify-between">
              <div>
                <span className="num-mono font-bold text-emerald-300">{a.action}</span>
                <span className="text-slate-400 ms-2">بواسطة {a.actorEmail}</span>
              </div>
              <span className="num-mono text-slate-500 text-[11px]">
                {a.createdAt.slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
