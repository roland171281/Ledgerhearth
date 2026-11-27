const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (json) => ipcRenderer.invoke('data:save', json),
  saveImage: (mime, base64) => ipcRenderer.invoke('img:save', { mime, base64 }),
  onDataChanged: (cb) => ipcRenderer.on('data:changed', cb),
});
