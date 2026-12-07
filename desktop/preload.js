const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronBridge', {
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  readClipboardImage: () => ipcRenderer.invoke('read-clipboard-image'),
  launchScreenshot: () => ipcRenderer.invoke('launch-screenshot'),
  setTitleBarOverlay: (opts) => ipcRenderer.invoke('titlebar-overlay', opts),
  getServerUrl: () => ipcRenderer.invoke('config:get-server'),
  setServerUrl: (url) => ipcRenderer.invoke('config:set-server', url),
  openConnect: () => ipcRenderer.invoke('config:open-connect'),
});
