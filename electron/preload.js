'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gamebox', {
  call: function (channel, payload) {
    return ipcRenderer.invoke('gbx:' + channel, payload || {});
  }
});
