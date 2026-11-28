const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (json) => ipcRenderer.invoke('data:save', json),
  saveImage: (mime, base64) => ipcRenderer.invoke('img:save', { mime, base64 }),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  setTitleBarOverlay: (opts) => ipcRenderer.invoke('titlebar-overlay', opts),
  onDataChanged: (cb) => ipcRenderer.on('data:changed', cb),
});
