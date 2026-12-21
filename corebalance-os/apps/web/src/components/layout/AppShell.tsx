import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CloudOff,
  FolderKanban,
  Globe,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { NAV_ITEMS } from '@/config/navigation';
import { useWorkbook } from '@/hooks/useWorkbook';
import { DICT } from '@/i18n/translations';
import {
  clearSyncedOfflineTransactions,
  enqueueOfflineTransaction,
  listOfflineTransactions,
} from '@/offline/offlineQueue';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    principal,
    activeScopeId,
    setActiveScopeId,
    lang,
    setLang,
    isQuickTxOpen,
    setQuickTxOpen,
    clearSession,
    getActiveWorkspace,
  } = useAuthStore();
  const activeWorkspace = getActiveWorkspace();
  const { workbook, refreshWorkbook } = useWorkbook();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [announcements, setAnnouncements] = useState<
    Array<{ id: string; title: string; body: string; severity: string }>
  >([]);

  // Quick Tx Form State
  const [txType, setTxType] = useState<'Expense' | 'Income' | 'Transfer'>('Expense');
  const [txAssetId, setTxAssetId] = useState('');
  const [txToAssetId, setTxToAssetId] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [txLiabilityId, setTxLiabilityId] = useState('');
  const [txGoalId, setTxGoalId] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState('');
  const [txSaving, setTxSaving] = useState(false);

  const t = DICT[lang];

  const reloadOfflineCount = async () => {
    if (!activeWorkspace) return;
    const items = await listOfflineTransactions(activeWorkspace.id);
    setOfflineCount(items.length);
  };

  useEffect(() => {
    reloadOfflineCount();
    api
      .listAnnouncements()
      .then(setAnnouncements)
      .catch(() => {});
  }, [activeWorkspace?.id]);

  useEffect(() => {
    if (workbook) {
      setTxDate(workbook.settings.sysToday);
      if (!txAssetId && workbook.assets[0]) {
        setTxAssetId(workbook.assets[0].id);
      }
      if (!txCategory && workbook.categories[0]) {
        setTxCategory(workbook.categories[0].name);
      }
    }
  }, [workbook]);

  if (!principal || !activeWorkspace) {
    return null;
  }

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.moduleKey && !activeWorkspace.enabledModules.includes(item.moduleKey)) {
      return false;
    }
    if (
      item.permissionKey &&
      activeWorkspace.role !== 'owner' &&
      !activeWorkspace.permissions.includes(item.permissionKey)
    ) {
      return false;
    }
    return true;
  });

  const groupedNav = (['executive', 'operations', 'financials', 'platform'] as const).map((gk) => ({
    groupKey: gk,
    title: t.navGroups[gk],
    items: visibleNav.filter((i) => i.groupKey === gk),
  }));

  const handleSyncOffline = async () => {
    if (!activeWorkspace) return;
    setSyncingOffline(true);
    try {
      const queued = await listOfflineTransactions(activeWorkspace.id);
      if (queued.length > 0) {
        await api.syncOfflineBatch(
          queued.map((q) => ({
            assetUsedId: q.assetUsedId,
            toAssetId: q.toAssetId,
            transDate: q.transDate,
            type: q.type,
            amount: q.amount,
            category: q.category,
            liabilityId: q.liabilityId,
            goalId: q.goalId,
            note: q.note,
            idempotencyKey: q.idempotencyKey,
          })),
        );
        await clearSyncedOfflineTransactions(activeWorkspace.id);
        await reloadOfflineCount();
        await refreshWorkbook();
      }
    } finally {
      setSyncingOffline(false);
    }
  };

  const handleQuickTxSubmit = async (e: React.FormEvent, forceOffline = false) => {
    e.preventDefault();
    setTxError('');
    const num = Number(txAmount);
    if (!txAssetId || !Number.isFinite(num) || num <= 0) {
      setTxError('اختر الخزنة وأدخل مبلغاً صحيحاً أكبر من صفر.');
      return;
    }
    if (txType === 'Transfer' && (!txToAssetId || txToAssetId === txAssetId)) {
      setTxError('حدد حساباً مستلماً مختلفاً عن حساب المصدر.');
      return;
    }

    const idempotencyKey = `qtx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setTxSaving(true);
    try {
      if (forceOffline || !navigator.onLine) {
        await enqueueOfflineTransaction({
          workspaceId: activeWorkspace.id,
          assetUsedId: txAssetId,
          toAssetId: txType === 'Transfer' ? txToAssetId : null,
          transDate: txDate,
          type: txType,
          amount: num,
          category: txType === 'Transfer' ? '' : txCategory,
          liabilityId: txLiabilityId || null,
          goalId: txGoalId || null,
          note: txNote,
          idempotencyKey,
          queuedAt: new Date().toISOString(),
        });
        await reloadOfflineCount();
      } else {
        await api.postTransaction({
          assetUsedId: txAssetId,
          toAssetId: txType === 'Transfer' ? txToAssetId : null,
          transDate: txDate,
          type: txType,
          amount: num,
          category: txType === 'Transfer' ? '' : txCategory,
          liabilityId: txLiabilityId || null,
          goalId: txGoalId || null,
          note: txNote,
          idempotencyKey,
        });
        await refreshWorkbook();
      }
      setTxAmount('');
      setTxNote('');
      setTxLiabilityId('');
      setTxGoalId('');
      setQuickTxOpen(false);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'تعذر تسجيل الحركة');
    } finally {
      setTxSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row text-slate-100">
      {/* Desktop Institutional Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-72 lg:flex-col border-e border-slate-800/80 bg-[#0a101b]/95 backdrop-blur-xl sticky top-0 h-screen">
        <div className="p-5 border-b border-slate-800/80 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_#10b981]" />
              <span className="font-bold text-lg tracking-tight text-white">{t.brand}</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
              {activeWorkspace.name} • {activeWorkspace.planCode}
            </p>
          </div>
          <span className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
            {activeWorkspace.baseCurrency}
          </span>
        </div>

        <div className="p-3 border-b border-slate-800/70">
          <button
            type="button"
            onClick={() => setQuickTxOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 text-sm shadow-lg shadow-emerald-950/50 transition"
          >
            <Plus size={18} strokeWidth={2.5} />
            <span>{t.newTx}</span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groupedNav.map((group) =>
            group.items.length === 0 ? null : (
              <div key={group.groupKey}>
                <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  {group.title}
                </p>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname === item.path;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                        }`}
                      >
                        <Icon size={16} />
                        <span className="truncate">{t.nav[item.labelKey]}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ),
          )}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/workspaces')}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 py-2 text-slate-300"
            >
              <FolderKanban size={14} />
              <span>{t.switchWorkspace}</span>
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 px-2.5 py-2 text-slate-300 font-mono"
              title="AR / EN"
            >
              <Globe size={14} />
            </button>
          </div>

          {principal.isSuperAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 py-2 text-amber-300 font-semibold"
            >
              <ShieldAlert size={14} />
              <span>{t.superAdmin} (/admin)</span>
            </button>
          )}

          <div className="flex items-center justify-between pt-1 px-1 text-slate-400">
            <span className="truncate max-w-[165px]" title={principal.email}>
              {principal.fullName} ({activeWorkspace.role})
            </span>
            <button
              type="button"
              onClick={() => {
                clearSession();
                navigate('/login');
              }}
              className="text-rose-400 hover:text-rose-300 flex items-center gap-1"
            >
              <LogOut size={14} />
              <span>{t.logout}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-24 lg:pb-8">
        {/* Top Dynamic Entity / Group / Portfolio Isolation Bar */}
        <header className="no-print sticky top-0 z-30 border-b border-slate-800/80 bg-[#0a101b]/90 backdrop-blur-xl px-4 lg:px-8 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300"
              >
                <Menu size={18} />
              </button>

              {/* Dynamic Scope Switcher (Replaces hardcoded Person/TVS/Mkank Store!) */}
              <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 max-w-[72vw] lg:max-w-none">
                <button
                  type="button"
                  onClick={() => setActiveScopeId('TOTAL_PORTFOLIO')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                    activeScopeId === 'TOTAL_PORTFOLIO'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {t.totalPortfolio}
                </button>

                {workbook?.entityGroups.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setActiveScopeId(grp.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                      activeScopeId === grp.id
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'bg-slate-900/90 text-amber-300/90 border border-amber-500/25 hover:border-amber-400/50'
                    }`}
                  >
                    🏢 {grp.name}
                  </button>
                ))}

                {workbook?.entities.map((ent) => (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => setActiveScopeId(ent.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                      activeScopeId === ent.id
                        ? 'bg-sky-400 text-slate-950 shadow'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {ent.entityType === 'Personal' ? '👤' : '🏛️'} {ent.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {offlineCount > 0 && (
                <button
                  type="button"
                  onClick={handleSyncOffline}
                  disabled={syncingOffline}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 text-amber-300 font-semibold"
                >
                  <CloudOff size={14} />
                  <span>
                    {t.offlineQueue}: {offlineCount} ({t.syncNow})
                  </span>
                </button>
              )}

              {workbook && (
                <div className="hidden sm:flex items-center gap-2 rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                  <span>SYS_TODAY: {workbook.settings.sysToday}</span>
                  <span className="text-slate-600">|</span>
                  <span
                    className={
                      workbook.dashboard.auditAlertsCount === 0
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }
                  >
                    AUDT: {workbook.dashboard.auditHealthScorePct}%
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => refreshWorkbook()}
                className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:text-white"
                title="تحديث لحظي"
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>
        </header>

        {/* Platform Broadcast Banner */}
        {announcements.length > 0 && location.pathname === '/dashboard' && (
          <div className="no-print mx-4 lg:mx-8 mt-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
            <Sparkles size={15} className="text-emerald-400 shrink-0" />
            <div>
              <strong className="font-bold">{announcements[0]?.title}:</strong>{' '}
              <span className="text-emerald-100/90">{announcements[0]?.body}</span>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-8 max-w-[1480px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm lg:hidden">
          <div className="h-full w-72 bg-[#0b1220] border-e border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <span className="font-bold text-white">{activeWorkspace.name}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-400"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                  >
                    <Icon size={16} />
                    <span>{t.nav[item.labelKey]}</span>
                  </Link>
                );
              })}
            </div>
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/workspaces');
                }}
                className="w-full rounded-xl bg-slate-900 border border-slate-800 py-2 text-xs text-slate-200"
              >
                {t.switchWorkspace}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearSession();
                  navigate('/login');
                }}
                className="w-full rounded-xl bg-rose-500/10 border border-rose-500/30 py-2 text-xs text-rose-300"
              >
                {t.logout}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-800 bg-[#0a101b]/95 backdrop-blur-xl px-3 py-2 flex items-center justify-around">
        {visibleNav
          .filter((i) => i.mobileQuick)
          .map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-col items-center gap-1 px-3 py-1 rounded-xl text-[10px] font-bold ${
                  active ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                <Icon size={18} />
                <span>{t.nav[item.labelKey].split(' ')[0]}</span>
              </Link>
            );
          })}
        <button
          type="button"
          onClick={() => setQuickTxOpen(true)}
          className="rounded-2xl bg-emerald-500 text-slate-950 p-3 shadow-lg"
          aria-label={t.newTx}
        >
          <Plus size={20} strokeWidth={2.5} />
        </button>
      </nav>

      {/* Quick Atomic Transaction Modal (Online + Offline Queue Support) */}
      {isQuickTxOpen && workbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl border border-slate-800 bg-[#0e1625] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">تسجيل حركة يومية ذرية (LOG)</h3>
              <button
                type="button"
                onClick={() => setQuickTxOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {workbook.assets.length === 0 ? (
              <div className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4">
                لا توجد خزائن أو أصول مسجلة بعد في هذه المساحة. أضف أول خزنة من شاشة{' '}
                <Link
                  to="/assets"
                  onClick={() => setQuickTxOpen(false)}
                  className="underline font-bold"
                >
                  الأصول (SVE/ASST)
                </Link>{' '}
                أو حمّل بيانات تجربة من{' '}
                <Link
                  to="/migration"
                  onClick={() => setQuickTxOpen(false)}
                  className="underline font-bold"
                >
                  استوديو الترحيل والديمو
                </Link>
                .
              </div>
            ) : (
              <form onSubmit={(e) => handleQuickTxSubmit(e, false)} className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'Expense', label: 'مصروف (Expense)' },
                      { id: 'Income', label: 'إيراد (Income)' },
                      { id: 'Transfer', label: 'تحويل (Transfer)' },
                    ] as const
                  ).map((tp) => (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => setTxType(tp.id)}
                      className={`py-2.5 rounded-xl font-bold border transition ${
                        txType === tp.id
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-slate-900 text-slate-300 border-slate-800'
                      }`}
                    >
                      {tp.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">الخزنة / الأصل المصدر</label>
                    <select
                      value={txAssetId}
                      onChange={(e) => setTxAssetId(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white"
                    >
                      {workbook.assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          [{a.code}] {a.name} ({a.entityName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">المبلغ ({activeWorkspace.baseCurrency})</label>
                    <input
                      type="number"
                      step="0.01"
                      value={txAmount}
                      onChange={(e) => setTxAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl bg-slate-900 border border-amber-500/30 px-3 py-2 text-white num-mono"
                      required
                    />
                  </div>
                </div>

                {txType === 'Transfer' ? (
                  <div>
                    <label className="block text-slate-400 mb-1">الحساب المستلم (To Asset)</label>
                    <select
                      value={txToAssetId}
                      onChange={(e) => setTxToAssetId(e.target.value)}
                      className="w-full rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
                    >
                      <option value="">— اختر الحساب المستلم —</option>
                      {workbook.assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          [{a.code}] {a.name} ({a.entityName})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">الفئة (Category)</label>
                      <select
                        value={txCategory}
                        onChange={(e) => setTxCategory(e.target.value)}
                        className="w-full rounded-xl bg-slate-900 border border-purple-500/30 px-3 py-2 text-white"
                      >
                        {workbook.categories.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">التاريخ</label>
                      <input
                        type="date"
                        value={txDate}
                        onChange={(e) => setTxDate(e.target.value)}
                        className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-white num-mono"
                      />
                    </div>
                  </div>
                )}

                {txType === 'Expense' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">ربط بسداد دين / جمعية (اختياري)</label>
                      <select
                        value={txLiabilityId}
                        onChange={(e) => setTxLiabilityId(e.target.value)}
                        className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                      >
                        <option value="">— بدون ربط بدين —</option>
                        {workbook.liabilities
                          .filter((l) => l.remainingBalance > 0)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              [{l.code}] {l.creditor} (متبقي {l.remainingBalance})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">ربط بهدف مالي GOAL (اختياري)</label>
                      <select
                        value={txGoalId}
                        onChange={(e) => setTxGoalId(e.target.value)}
                        className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                      >
                        <option value="">— بدون ربط بهدف —</option>
                        {workbook.planning.goals.map((g) => (
                          <option key={g.id} value={g.id}>
                            [{g.code}] {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-slate-400 mb-1">البيان / الملاحظة</label>
                  <input
                    type="text"
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                    placeholder="تفاصيل العملية..."
                    className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-white"
                  />
                </div>

                {txError && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-rose-300">
                    {txError}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={txSaving}
                    className="flex-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5"
                  >
                    {txSaving ? 'جاري الترحيل...' : 'ترحيل فوري للدفتر'}
                  </button>
                  <button
                    type="button"
                    disabled={txSaving}
                    onClick={(e) => handleQuickTxSubmit(e, true)}
                    className="rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 px-3 py-2.5 font-semibold"
                    title="حفظ في طابور الأوفلاين IndexedDB"
                  >
                    حفظ أوفلاين
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
