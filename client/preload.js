'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coms', {
  isElectron: true,
  platform: process.platform,
  getSources: () => ipcRenderer.invoke('get-sources'),
  setShareSource: (id, audio) => ipcRenderer.invoke('set-share-source', { id, audio }),
  attention: () => ipcRenderer.send('attention'),
  idleSeconds: () => ipcRenderer.invoke('idle-seconds'),
  setBadge: (count, image) => ipcRenderer.send('set-badge', { count, image }),
  focusWindow: () => ipcRenderer.send('focus-window'),
  checkUpdate: (manual) => ipcRenderer.invoke('check-update', !!manual),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdate: (cb) => ipcRenderer.on('update-status', (_e, msg) => cb(msg))
});
