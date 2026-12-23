'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('whale', {
  platform: 'electron',
  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  version: () => ipcRenderer.invoke('app:version'),
  // 打开独立的 AI 陪伴聊天浮窗（桌面版专用；轻量版走 window.open）
  openAiChat: () => ipcRenderer.invoke('ai:open-chat'),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  onWindowState: (cb) => ipcRenderer.on('win:state', (_e, s) => cb(s)),
});
