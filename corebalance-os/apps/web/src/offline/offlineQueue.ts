import Dexie, { type Table } from 'dexie';

export interface OfflineQueuedTx {
  localId?: number;
  workspaceId: string;
  assetUsedId: string;
  toAssetId: string | null;
  transDate: string;
  type: 'Income' | 'Expense' | 'Transfer' | 'Equity';
  amount: number;
  category: string;
  liabilityId: string | null;
  goalId: string | null;
  note: string;
  idempotencyKey: string;
  queuedAt: string;
}

class CoreBalanceOfflineDB extends Dexie {
  public pendingTx!: Table<OfflineQueuedTx, number>;

  constructor() {
    super('CoreBalanceV5OfflineQueue');
    this.version(1).stores({
      pendingTx: '++localId, workspaceId, idempotencyKey, queuedAt',
    });
  }
}

export const offlineDb = new CoreBalanceOfflineDB();

export async function enqueueOfflineTransaction(item: Omit<OfflineQueuedTx, 'localId'>): Promise<void> {
  await offlineDb.pendingTx.add(item);
}

export async function listOfflineTransactions(workspaceId: string): Promise<OfflineQueuedTx[]> {
  return offlineDb.pendingTx.where('workspaceId').equals(workspaceId).toArray();
}

export async function clearSyncedOfflineTransactions(workspaceId: string): Promise<void> {
  await offlineDb.pendingTx.where('workspaceId').equals(workspaceId).delete();
}
