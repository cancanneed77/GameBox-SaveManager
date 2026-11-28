'use strict';
const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

// 部分电脑的系统配置/安全软件会破坏 Chromium 沙箱初始化导致启动崩溃，关闭沙箱保证可用性
// （本应用只加载本地界面，不加载远程内容，风险可控）；禁用硬件加速以降低负担、规避驱动问题
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.disableHardwareAcceleration();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  main();
}

function main() {
  let win = null;

  function createWindow() {
    win = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 1000,
      minHeight: 660,
      title: 'Game Box',
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
      backgroundColor: '#10131a',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false
      }
    });
    Menu.setApplicationMenu(null);
    win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
    win.on('closed', function () { win = null; });
  }

  app.whenReady().then(function () {
    if (process.env.GAMEBOX_USER_DATA) {
      app.setPath('userData', process.env.GAMEBOX_USER_DATA);
    }
    const { Store } = require('./services/store');
    const { Library } = require('./services/library');
    const { Cloud } = require('./services/cloud');
    const { registerIpc } = require('./ipc');
    const store = new Store(app.getPath('userData'));
    const library = new Library(store);
    const cloud = new Cloud(store, library);
    registerIpc({ store, library, cloud });
    createWindow();
    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('second-instance', function () {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
  });
}
