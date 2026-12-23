import { Capacitor } from '@capacitor/core';
import { base64ToBytes, bytesToBase64 } from './crypto';

/**
 * Lets a fingerprint or Touch ID open a locked note: the note's key is kept by the system (Android's
 * Keystore, the Mac's Keychain) and only handed back after it has recognised you. Browsers have
 * nothing like that for texō to use, so there locked notes always ask for their password.
 */
export interface DeviceUnlock {
  label: string;
}

interface KeyVault {
  has(id: string): Promise<boolean>;
  save(id: string, key: string): Promise<void>;
  /** Asks for the fingerprint. Null if it was cancelled or the key is gone. */
  read(id: string, reason: string): Promise<string | null>;
  remove(id: string): Promise<void>;
  label: string;
}

function getVault(): KeyVault | null {
  const mac = window.electronAPI?.noteKeys;
  if (mac) return { ...mac, label: 'Touch ID' };
  const android = Capacitor.isNativePlatform() ? (window as any).Capacitor?.Plugins?.BiometricAuth : null;
  if (!android) return null;
  return {
    label: 'fingerprint',
    has: async (id) => Boolean((await android.hasKey({ id })).value),
    save: (id, key) => android.saveKey({ id, key }),
    read: async (id, reason) => (await android.readKey({ id, reason })).key ?? null,
    remove: (id) => android.removeKey({ id }),
  };
}

/** Whether this note can be opened here without typing its password. */
export async function getDeviceUnlock(noteId: string): Promise<DeviceUnlock | null> {
  try {
    const vault = getVault();
    return vault && (await vault.has(noteId)) ? { label: vault.label } : null;
  } catch (_) {
    return null;
  }
}

export async function saveNoteKey(noteId: string, key: CryptoKey): Promise<void> {
  try {
    const raw = await window.crypto.subtle.exportKey('raw', key);
    await getVault()?.save(noteId, bytesToBase64(new Uint8Array(raw)));
  } catch (err) {
    console.warn("Couldn't keep the note's key on this device:", err); // The password still works
  }
}

export async function readNoteKey(noteId: string, reason: string): Promise<CryptoKey | null> {
  const raw = await getVault()?.read(noteId, reason);
  if (!raw) return null;
  return window.crypto.subtle.importKey('raw', base64ToBytes(raw) as BufferSource, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export async function forgetNoteKey(noteId: string): Promise<void> {
  try {
    await getVault()?.remove(noteId);
  } catch (_) {}
}
