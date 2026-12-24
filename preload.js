'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoAPI', {
  load: () => ipcRenderer.invoke('state:load'),
  save: (state) => ipcRenderer.invoke('state:save', state),
  setWindowLevel: (v) => ipcRenderer.invoke('win:setLevel', v),
  setAutoLaunch: (v) => ipcRenderer.invoke('win:autoLaunch', !!v),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close')
});
