const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronPlatform', {
  isDesktopApp: true,
  platform: process.platform,
  appVersion: '1.0.0',
  isFullscreen: () => ipcRenderer.invoke('desktop:is-fullscreen'),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggle-fullscreen'),
  quitApp: () => ipcRenderer.invoke('desktop:quit-app'),
});
