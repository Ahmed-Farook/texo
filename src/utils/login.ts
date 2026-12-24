import { createClient, type AuthTokenResponsePassword, type SupabaseClient, type User } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabase';
import { bytesToBase64, derivePasswordKey, PASSWORD_ROUNDS } from './crypto';

/**
 * The password also unlocks the notes, so the cloud shouldn't get to see it. Signing in sends a code
 * made from it instead. The code can't be turned back into the password, and it doesn't open the notes:
 * the key for those is made with a different salt (see derivePasswordLock).
 *
 * Accounts from before v0.4.8 signed in with the password itself. They switch when their password is
 * changed or reset, because that is also when the cloud stops knowing it.
 */
const LOGIN_VERSION = 2;

/** Saved with the account whenever its password is set. */
export const LOGIN_MARK = { texo_login: LOGIN_VERSION };

export const sendsPassword = (user: User): boolean => user.user_metadata?.texo_login !== LOGIN_VERSION;

const cleanEmail = (email: string) => email.toLowerCase().trim();

export async function makeLoginCode(password: string, email: string): Promise<string> {
  const key = await derivePasswordKey(password, `texo-login:${cleanEmail(email)}`, PASSWORD_ROUNDS);
  const raw = await window.crypto.subtle.exportKey('raw', key);
  // The start keeps it valid if the cloud asks for capitals, digits and symbols
  return `Tx2-${bytesToBase64(new Uint8Array(raw))}`;
}

// Once this device has signed in with a code, it never offers the password for that account again
const KEY = 'texo_login_codes';
function usesCode(email: string): boolean {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]').includes(cleanEmail(email));
  } catch (_) {
    return false;
  }
}
export function rememberCode(email: string): void {
  if (usesCode(email)) return;
  try {
    const known = JSON.parse(localStorage.getItem(KEY) || '[]');
    localStorage.setItem(KEY, JSON.stringify([...known, cleanEmail(email)].slice(-20)));
  } catch (_) {}
}

export async function signInWith(client: SupabaseClient, email: string, password: string): Promise<AuthTokenResponsePassword> {
  const result = await client.auth.signInWithPassword({ email, password: await makeLoginCode(password, email) });
  if (!result.error) {
    rememberCode(email);
    return result;
  }
  if (result.error.code !== 'invalid_credentials' || usesCode(email)) return result;
  return client.auth.signInWithPassword({ email, password });
}

/** Asks the cloud, with a login of its own, so nothing changes for the one in use. */
export async function checkPassword(email: string, password: string): Promise<'right' | 'wrong' | 'offline'> {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'texo-check' },
  });
  const { error } = await signInWith(client, email, password);
  if (!error) {
    client.auth.signOut({ scope: 'local' }).catch(() => {});
    return 'right';
  }
  return error.code === 'invalid_credentials' ? 'wrong' : 'offline';
}
