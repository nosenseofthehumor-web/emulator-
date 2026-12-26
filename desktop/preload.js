'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => {
    try {
      callback(payload);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`[preload] ${channel} listener failed`, error);
    }
  };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('vela', {
  platform: process.platform,

  info: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openPath: (target) => ipcRenderer.invoke('app:openPath', target),
  showItemInFolder: (target) => ipcRenderer.invoke('app:showItem', target),

  shields: {
    set: (payload) => ipcRenderer.invoke('shield:set', payload),
    stats: (webContentsId) => ipcRenderer.invoke('shield:stats', webContentsId),
    resetStats: (webContentsId) => ipcRenderer.invoke('shield:resetStats', webContentsId),
  },

  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    action: (id, action) => ipcRenderer.invoke('downloads:action', { id, action }),
    clear: () => ipcRenderer.invoke('downloads:clear'),
    onUpdate: (callback) => subscribe('downloads:update', callback),
  },

  media: {
    available: () => ipcRenderer.invoke('media:available'),
    repair: () => ipcRenderer.invoke('media:repair'),
    onRepairProgress: (callback) => subscribe('media:repair-progress', callback),
    probe: (url, options) =>
      ipcRenderer.invoke('media:probe', {
        url,
        cookiesFromBrowser: (options && options.cookiesFromBrowser) || '',
      }),
    download: (payload) => ipcRenderer.invoke('media:download', payload),
    cancel: (id) => ipcRenderer.invoke('media:cancel', id),
    onProgress: (callback) => subscribe('media:progress', callback),
  },

  proxy: {
    set: (payload) => ipcRenderer.invoke('proxy:set', payload),
  },

  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
  },

  onOpenUrl: (callback) => subscribe('open-url', callback),
});
