import type { SyncStatus } from '../store/AuthContext';

const LABELS: Record<SyncStatus, string> = {
  syncing: 'Syncing...',
  synced: 'Synced',
  offline: 'Offline',
  error: 'Sync problem',
};

/** How syncing is going, in a word or two. */
export const syncLabel = (isSignedIn: boolean, status: SyncStatus): string => (isSignedIn ? LABELS[status] : 'Sign in to sync');
