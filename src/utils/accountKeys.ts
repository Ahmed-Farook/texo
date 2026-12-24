import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getKeyId, importKeyFromString, keyOpensNotes, LOST_KEY_RECORD, NotesKeyRecord } from './crypto';

const readRecord = (value: any): NotesKeyRecord | null => (value?.locked && value?.id ? value : null);

/** The notes key saved with the account, once its password has been changed (see crypto.ts) */
export const getKeyRecord = (user: User) => readRecord(user.user_metadata?.texo_key);

/** The same notes key, locked with the recovery key */
export const getRecoveryRecord = (user: User) => readRecord(user.user_metadata?.texo_recovery);

/** The notes key this device remembers, if it is really the one the account's notes use. */
export async function getDeviceKey(client: SupabaseClient, user: User): Promise<CryptoKey | null> {
  const saved = localStorage.getItem(`apple_notes_e2ee_${user.id}`);
  if (!saved) return null;
  const key = await importKeyFromString(saved);
  const record = getKeyRecord(user);
  if (record && record.id !== LOST_KEY_RECORD.id) return record.id === (await getKeyId(key)) ? key : null;
  return (await keyOpensNotes(client, key)) === 'yes' ? key : null;
}
