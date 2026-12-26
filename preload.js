'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoAPI', {
  load: () => ipcRenderer.invoke('state:load'),
  save: (state) => ipcRenderer.invoke('state:save', state),
  setWindowLevel: (v) => ipcRenderer.invoke('win:setLevel', v),
  setAutoLaunch: (v) => ipcRenderer.invoke('win:autoLaunch', !!v),
  collapse: (ballPos) => ipcRenderer.invoke('win:collapse', ballPos || null),
  expand: () => ipcRenderer.invoke('win:expand'),
  getPosition: () => ipcRenderer.invoke('win:getPosition'),
  setPosition: (x, y) => ipcRenderer.invoke('win:setPosition', x, y),
  notify: (title, body) => ipcRenderer.invoke('win:notify', title, body),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close')
});
