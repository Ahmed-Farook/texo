export interface ElectronAPI {
  platform: string;
  isMac: boolean;
  /** Mac widget bridge; its methods match the Android NotesWidget plugin (see electron/widget.cjs) */
  widget?: {
    call: (method: string, payload?: unknown) => Promise<any>;
    onWake: (callback: () => void) => () => void;
    onLaunch: (callback: () => void) => () => void;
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

