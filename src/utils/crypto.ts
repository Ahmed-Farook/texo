// Web Crypto API Zero-Knowledge End-to-End Encryption (E2EE)
// Uses PBKDF2 (SHA-256) for Key Derivation and AES-GCM (256-bit) for Encryption
import type { SupabaseClient } from '@supabase/supabase-js';

const ENCRYPTION_PREFIX = 'enc:v1:';
/** What accounts made before v0.4.5 use, and recovery keys (which are too random to guess anyway) */
const EARLIER_ROUNDS = 100_000;
/** For everything locked with a password from now on: guessing one takes six times as long */
export const PASSWORD_ROUNDS = 600_000;
/** For new account passwords. Shorter ones chosen earlier still work. */
export const MIN_PASSWORD_LENGTH = 10;

export function isEncrypted(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.startsWith(ENCRYPTION_PREFIX);
}

/**
 * Derives a 256-bit AES-GCM CryptoKey from the user's password and email/salt.
 */
export const deriveKeyFromPassword = (password: string, email: string): Promise<CryptoKey> =>
  derivePasswordKey(password, email.toLowerCase().trim(), EARLIER_ROUNDS);

export async function derivePasswordKey(password: string, saltString: string, rounds: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const passwordKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey', 'deriveBits']
  );

  const salt = enc.encode(saltString);

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: rounds,
      hash: 'SHA-256',
    },
    passwordKey,
    { name: 'AES-GCM', length: 256 },
    true, // extractable for secure local device persistence
    ['encrypt', 'decrypt']
  );
}

/**
 * Export CryptoKey to Base64 string for local device storage.
 */
export async function exportKeyToString(key: CryptoKey): Promise<string> {
  const exported = await window.crypto.subtle.exportKey('raw', key);
  return bytesToBase64(new Uint8Array(exported));
}

/**
 * Import CryptoKey from Base64 string.
 */
export async function importKeyFromString(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key);
  return window.crypto.subtle.importKey(
    'raw',
    raw as BufferSource,
    { name: 'AES-GCM' },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * The key that encrypts the notes never changes. When the password is changed, that key is saved
 * with the account, locked with a key made from the new password. So old notes, other signed-in
 * devices and widgets keep working. Accounts that never changed their password have no record: their
 * notes key is the one made from the password.
 */
export interface NotesKeyRecord {
  locked: string;
  /** Fingerprint of the notes key, to notice a device that holds a different one */
  id: string;
  /** Rounds used to make the password's key; missing in earlier records */
  rounds?: number;
}

/** New accounts get a random notes key, so the password can only be guessed through its slow record. */
export async function generateNotesKey(): Promise<CryptoKey> {
  return window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/** The key made from a password that opens a record (or that a new record is locked with). */
export const derivePasswordLock = (password: string, email: string, record?: NotesKeyRecord | null): Promise<CryptoKey> =>
  derivePasswordKey(password, email.toLowerCase().trim(), record ? record.rounds ?? EARLIER_ROUNDS : PASSWORD_ROUNDS);

/** Locks the notes key with a password. `passwordLock` comes from derivePasswordLock without a record. */
export async function lockWithPassword(notesKey: CryptoKey, passwordLock: CryptoKey): Promise<NotesKeyRecord> {
  return { ...(await lockNotesKey(notesKey, passwordLock)), rounds: PASSWORD_ROUNDS };
}

export async function getKeyId(key: CryptoKey): Promise<string> {
  const raw = await window.crypto.subtle.exportKey('raw', key);
  const hash = await window.crypto.subtle.digest('SHA-256', raw);
  return bytesToBase64(new Uint8Array(hash)).slice(0, 16);
}

export async function lockNotesKey(notesKey: CryptoKey, passwordKey: CryptoKey): Promise<NotesKeyRecord> {
  return { locked: await encryptText(await exportKeyToString(notesKey), passwordKey), id: await getKeyId(notesKey) };
}

/** Null if the password isn't the one this record was locked with. */
export async function openNotesKey(record: NotesKeyRecord, passwordKey: CryptoKey): Promise<CryptoKey | null> {
  try {
    return await importKeyFromString(await decryptText(record.locked, passwordKey));
  } catch (_) {
    return null;
  }
}

/**
 * After a forgotten password is reset without anything that opens the notes, an account without a
 * record gets this one. It opens with nothing, so no device mistakes the new password's key for the
 * notes key. A device that still holds the real key replaces it (see AuthContext).
 */
export const LOST_KEY_RECORD: NotesKeyRecord = { locked: 'reset', id: 'reset' };

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 characters, none easily confused

/** A random key like "K7QXM-..." (25 characters, 125 bits) that opens the notes if the password is forgotten. */
export function generateRecoveryKey(): string {
  const bytes = window.crypto.getRandomValues(new Uint8Array(25));
  const chars = Array.from(bytes, (b) => RECOVERY_ALPHABET[b % 32]).join('');
  return chars.match(/.{5}/g)!.join('-');
}

/** Null if the text can't be a recovery key. Spaces, dashes and small letters don't matter. */
export async function deriveKeyFromRecovery(text: string, email: string): Promise<CryptoKey | null> {
  const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length === 25 ? deriveKeyFromPassword(clean, email) : null;
}

/** Whether a key opens this account's notes: 'none' when there are no encrypted notes to check against. */
export async function keyOpensNotes(client: SupabaseClient, key: CryptoKey): Promise<'yes' | 'no' | 'none'> {
  const { data, error } = await client
    .from('notes')
    .select('content')
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  const locked = (data || []).map((r) => r.content as string).filter(isEncrypted);
  if (locked.length === 0) return 'none';
  const opens = await Promise.all(locked.map((c) => decryptText(c, key).then(() => true, () => false)));
  return opens.includes(true) ? 'yes' : 'no';
}

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Output format: "enc:v1:<base64-iv>:<base64-ciphertext>"
 */
export async function encryptText(plainText: string, key: CryptoKey | null): Promise<string> {
  if (!key || !plainText) return plainText;

  const enc = new TextEncoder();
  const iv = window.crypto.getRandomValues(new Uint8Array(12)); // 96-bit standard IV for GCM

  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    enc.encode(plainText)
  );

  const ivBase64 = bytesToBase64(iv);
  const cipherBase64 = bytesToBase64(new Uint8Array(ciphertextBuffer));

  return `${ENCRYPTION_PREFIX}${ivBase64}:${cipherBase64}`;
}

/**
 * Decrypt an AES-256-GCM ciphertext string.
 * If text is not encrypted (e.g. legacy notes), it returns the string as-is.
 * Throws if the key doesn't open it, so unreadable text can never be mistaken for a note's content.
 */
export async function decryptText(cipherText: string, key: CryptoKey | null): Promise<string> {
  if (!cipherText || !cipherText.startsWith(ENCRYPTION_PREFIX)) {
    return cipherText;
  }
  if (!key) throw new Error('Encrypted text needs a key');

  const parts = cipherText.slice(ENCRYPTION_PREFIX.length).split(':');
  if (parts.length !== 2) return cipherText;

  const iv = base64ToBytes(parts[0]);
  const cipherBytes = base64ToBytes(parts[1]);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
    },
    key,
    cipherBytes as BufferSource
  );

  const dec = new TextDecoder();
  return dec.decode(decryptedBuffer);
}

/** Older versions saved this text in place of notes they couldn't open. The cloud copy is intact. */
const UNREADABLE_TEXT = '[🔒 Encrypted note - Please sign in to decrypt]';
export const isUnreadableText = (text: string | undefined): boolean =>
  (text || '').replace(/<[^>]*>/g, '').trim() === UNREADABLE_TEXT;

// Byte conversion helpers
export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return window.btoa(parts.join(''));
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
