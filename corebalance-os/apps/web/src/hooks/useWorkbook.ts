import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/apiClient';
import { useAuthStore } from '@/store/authStore';

export function useWorkbook() {
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['workbook', activeWorkspaceId],
    queryFn: () => api.getWorkbook(),
    enabled: Boolean(activeWorkspaceId),
  });

  const refreshWorkbook = () =>
    queryClient.invalidateQueries({ queryKey: ['workbook', activeWorkspaceId] });

  return {
    workbook: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refreshWorkbook,
  };
}

export function fmtMoney(val: number | undefined | null, currency = 'EGP'): string {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;
}

export function fmtPct(ratio: number | undefined | null): string {
  const n = typeof ratio === 'number' && Number.isFinite(ratio) ? ratio * 100 : 0;
  return `${n.toFixed(1)}%`;
}
