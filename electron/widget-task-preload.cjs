const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('task', {
  submit: (text) => ipcRenderer.send('widget-task:submit', text),
  cancel: () => ipcRenderer.send('widget-task:cancel'),
});
