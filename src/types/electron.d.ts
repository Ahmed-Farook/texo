export interface ElectronAPI {
  /** Fetches a picture from a website, as base64. Null if that isn't possible. */
  loadPicture?: (url: string) => Promise<{ type: string; data: string } | null>;
  /** Mac: Touch ID or the Mac's password */
  appLock?: { isAvailable: () => Promise<boolean>; confirm: (reason: string) => Promise<boolean> };
  platform: string;
  isMac: boolean;
  /** Mac widget bridge; its methods match the Android NotesWidget plugin (see electron/widget.cjs) */
  widget?: {
    call: (method: string, payload?: unknown) => Promise<any>;
    onWake: (callback: () => void) => () => void;
    onLaunch: (callback: () => void) => () => void;
  };
  /** Keys of locked notes, behind Touch ID (Mac only) */
  noteKeys?: {
    has: (id: string) => Promise<boolean>;
    save: (id: string, key: string) => Promise<void>;
    read: (id: string, reason: string) => Promise<string | null>;
    remove: (id: string) => Promise<void>;
  };
  onWindowHidden?: (callback: () => void) => () => void;
  sendNewNote: (callback: () => void) => void;
  sendSearch: (callback: () => void) => void;
  sendCheckUpdates: (callback: () => void) => void;
  checkForUpdates?: (token?: string) => Promise<{
    latestVersion: string;
    name: string;
    body: string;
    publishedAt: string;
    releaseUrl: string;
    downloadUrl: string;
    assetName?: string;
    platform: string;
  }>;
  installUpdate?: (downloadUrl: string) => Promise<{ success: boolean; error?: string }>;
  onUpdateProgress?: (callback: (percent: number) => void) => () => void;
}

declare global {
  const __APP_VERSION__: string;
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

