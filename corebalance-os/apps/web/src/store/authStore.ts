import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthenticatedPrincipal, WorkspaceSummary } from '@corebalance/contracts';
import type { Lang } from '@/i18n/translations';

interface AuthUiState {
  accessToken: string | null;
  principal: AuthenticatedPrincipal | null;
  activeWorkspaceId: string | null;
  activeScopeId: string; // 'TOTAL_PORTFOLIO' | entity.id | group.id
  lang: Lang;
  isQuickTxOpen: boolean;
  setSession: (token: string, principal: AuthenticatedPrincipal, preferredWsId?: string) => void;
  updatePrincipal: (principal: AuthenticatedPrincipal) => void;
  setActiveWorkspaceId: (wsId: string) => void;
  setActiveScopeId: (scopeId: string) => void;
  setLang: (lang: Lang) => void;
  setQuickTxOpen: (open: boolean) => void;
  clearSession: () => void;
  getActiveWorkspace: () => WorkspaceSummary | null;
}

export const useAuthStore = create<AuthUiState>()(
  persist(
    (set, get) => ({
      accessToken: null,
      principal: null,
      activeWorkspaceId: null,
      activeScopeId: 'TOTAL_PORTFOLIO',
      lang: 'ar',
      isQuickTxOpen: false,

      setSession: (token, principal, preferredWsId) => {
        const wsId =
          preferredWsId ??
          principal.workspaces[0]?.id ??
          null;
        set({
          accessToken: token,
          principal,
          activeWorkspaceId: wsId,
          activeScopeId: 'TOTAL_PORTFOLIO',
        });
      },

      updatePrincipal: (principal) => {
        const currWs = get().activeWorkspaceId;
        const stillExists = principal.workspaces.some((w) => w.id === currWs);
        set({
          principal,
          activeWorkspaceId: stillExists ? currWs : (principal.workspaces[0]?.id ?? null),
        });
      },

      setActiveWorkspaceId: (wsId) =>
        set({ activeWorkspaceId: wsId, activeScopeId: 'TOTAL_PORTFOLIO' }),

      setActiveScopeId: (scopeId) => set({ activeScopeId: scopeId }),

      setLang: (lang) => {
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        set({ lang });
      },

      setQuickTxOpen: (open) => set({ isQuickTxOpen: open }),

      clearSession: () =>
        set({
          accessToken: null,
          principal: null,
          activeWorkspaceId: null,
          activeScopeId: 'TOTAL_PORTFOLIO',
        }),

      getActiveWorkspace: () => {
        const { principal, activeWorkspaceId } = get();
        if (!principal || !activeWorkspaceId) return null;
        return principal.workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
      },
    }),
    {
      name: 'corebalance-v5-session',
    },
  ),
);
