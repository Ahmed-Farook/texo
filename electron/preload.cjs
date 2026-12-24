const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  widget:
    process.platform === 'darwin'
      ? {
          call: (method, payload) => ipcRenderer.invoke('widget:call', method, payload),
          onWake: (callback) => {
            const listener = () => callback();
            ipcRenderer.on('widget:wake', listener);
            return () => ipcRenderer.removeListener('widget:wake', listener);
          },
          onLaunch: (callback) => {
            const listener = () => callback();
            ipcRenderer.on('widget:launch', listener);
            return () => ipcRenderer.removeListener('widget:launch', listener);
          },
        }
      : undefined,
  onWindowHidden: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window:hidden', listener);
    return () => ipcRenderer.removeListener('window:hidden', listener);
  },
  isMac: process.platform === 'darwin',
  sendNewNote: (callback) => ipcRenderer.on('action:new-note', callback),
  sendSearch: (callback) => ipcRenderer.on('action:search', callback),
  sendCheckUpdates: (callback) => ipcRenderer.on('action:check-updates', callback),
  checkForUpdates: (token) => ipcRenderer.invoke('updater:check', token),
  installUpdate: (downloadUrl) => ipcRenderer.invoke('updater:install-update', downloadUrl),
  noteKeys:
    process.platform === 'darwin'
      ? {
          has: (id) => ipcRenderer.invoke('note-keys:has', id),
          save: (id, key) => ipcRenderer.invoke('note-keys:save', id, key),
          read: (id, reason) => ipcRenderer.invoke('note-keys:read', id, reason),
          remove: (id) => ipcRenderer.invoke('note-keys:remove', id),
        }
      : undefined,
  loadPicture: (url) => ipcRenderer.invoke('picture:load', url),
  appLock:
    process.platform === 'darwin'
      ? {
          isAvailable: () => ipcRenderer.invoke('app-lock:available'),
          confirm: (reason) => ipcRenderer.invoke('app-lock:confirm', reason),
        }
      : undefined,
  onUpdateProgress: (callback) => {
    const listener = (_event, percent) => callback(percent);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
});

