const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  request: (payload) => ipcRenderer.invoke('http:request', payload),
});

contextBridge.exposeInMainWorld('store', {
  init: () => ipcRenderer.invoke('store:init'),
  create: (payload) => ipcRenderer.invoke('store:create', payload),
  save: (payload) => ipcRenderer.invoke('store:save', payload),
  remove: (filePath) => ipcRenderer.invoke('store:remove', filePath),
  renameFile: (payload) => ipcRenderer.invoke('store:rename-file', payload),
  setDir: (payload) => ipcRenderer.invoke('store:set-dir', payload),
  openDir: () => ipcRenderer.invoke('store:open-dir'),
});
