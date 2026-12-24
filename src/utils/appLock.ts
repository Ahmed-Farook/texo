import { Capacitor } from '@capacitor/core';

/**
 * The app lock: texō asks for the phone's fingerprint, face or screen lock, or for Touch ID or the
 * Mac's password. It keeps out someone who picks up an unlocked device. It doesn't encrypt anything
 * itself; a note's own password does that.
 */
interface OwnerCheck {
  isAvailable(): Promise<boolean>;
  confirm(reason: string): Promise<boolean>;
  setRecentsPreview?(shown: boolean): void;
}

function getOwnerCheck(): OwnerCheck | null {
  const mac = window.electronAPI?.appLock;
  if (mac) return mac;
  const android = Capacitor.isNativePlatform() ? (window as any).Capacitor?.Plugins?.BiometricAuth : null;
  if (!android) return null;
  return {
    isAvailable: async () => Boolean((await android.canConfirmOwner()).value),
    confirm: async (reason) => Boolean((await android.confirmOwner({ reason })).value),
    setRecentsPreview: (shown) => void android.setRecentsPreview({ shown }).catch(() => {}),
  };
}

const KEY = 'texo_app_lock';
/** Coming back within this time doesn't ask again, so picking a photo or copying something isn't a chore. */
export const AWAY_MS = 60_000;

export const isAppLockOn = (): boolean => {
  try {
    return getOwnerCheck() !== null && localStorage.getItem(KEY) === '1';
  } catch (_) {
    return false;
  }
};

/** Whether this device can recognise its owner. A phone without a screen lock can't. */
export async function canUseAppLock(): Promise<boolean> {
  try {
    return Boolean(await getOwnerCheck()?.isAvailable());
  } catch (_) {
    return false;
  }
}

export async function confirmOwner(reason: string): Promise<boolean> {
  try {
    return Boolean(await getOwnerCheck()?.confirm(reason));
  } catch (err) {
    console.warn('Asking for the device owner failed:', err);
    return false;
  }
}

/** Turning it on or off needs the owner too. Returns whether it is on afterwards. */
export async function setAppLock(isOn: boolean): Promise<boolean> {
  const wasOn = isAppLockOn();
  if (!(await confirmOwner(getReason(isOn ? 'turn on the app lock' : 'turn off the app lock')))) return wasOn;
  localStorage.setItem(KEY, isOn ? '1' : '0');
  applyRecentsPreview();
  return isOn;
}

/** Hides the open note from the list of recent apps while the lock is on. */
export const applyRecentsPreview = (): void => getOwnerCheck()?.setRecentsPreview?.(!isAppLockOn());

/** A Mac puts "texō is trying to" in front of the reason; Android shows it as a title. */
export function getReason(action: string): string {
  return window.electronAPI ? action : action[0].toUpperCase() + action.slice(1);
}
