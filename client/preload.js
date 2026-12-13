'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coms', {
  isElectron: true,
  platform: process.platform,
  getSources: () => ipcRenderer.invoke('get-sources'),
  setShareSource: (id, audio) => ipcRenderer.invoke('set-share-source', { id, audio }),
  attention: () => ipcRenderer.send('attention')
});
