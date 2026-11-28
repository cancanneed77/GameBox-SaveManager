'use strict';
const { ipcMain, dialog, shell, app } = require('electron');
const path = require('path');
const platforms = require('./services/platforms');

function wrap(handler) {
  return async function (event, payload) {
    try {
      const data = await handler(payload || {});
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  };
}

function registerIpc(ctx) {
  const { store, library, cloud } = ctx;

  ipcMain.handle('gbx:state:get', wrap(async function () {
    return {
      version: app.getVersion(),
      settings: store.data.settings,
      games: store.data.games.map(function (g) { return library.summarize(g); }),
      customPlatforms: store.data.customPlatforms,
      platforms: platforms.listPlatforms(store.data.customPlatforms),
      cloudConfigured: cloud.isConfigured(),
      cloudProvider: store.data.settings.cloud.provider || 'none'
    };
  }));

  // ---------- 游戏管理 ----------
  ipcMain.handle('gbx:games:add', wrap(async function (p) {
    return library.addGame(p);
  }));

  ipcMain.handle('gbx:games:backup', wrap(async function (p) {
    return library.backup(p.id, p.note);
  }));

  ipcMain.handle('gbx:games:restore', wrap(async function (p) {
    return library.restore({
      gameId: p.id, snapshotId: p.snapshotId,
      targetPath: p.targetPath, safetyFirst: p.safetyFirst
    });
  }));

  ipcMain.handle('gbx:games:delete', wrap(async function (p) {
    library.deleteGame(p.id);
    return true;
  }));

  ipcMain.handle('gbx:games:deleteSnapshot', wrap(async function (p) {
    return library.deleteSnapshot(p.id, p.snapshotId);
  }));

  ipcMain.handle('gbx:games:rename', wrap(async function (p) {
    return library.renameGame(p.id, p.name);
  }));

  ipcMain.handle('gbx:games:updateSource', wrap(async function (p) {
    return library.updateSource(p.id, p.path);
  }));

  ipcMain.handle('gbx:games:openDir', wrap(async function (p) {
    const game = store.findGame(p.id);
    if (!game) throw new Error('找不到游戏记录');
    const dir = p.snapshotId
      ? path.join(library.snapDirOf(game, p.snapshotId), 'files')
      : library.gameDirOf(game);
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
    return true;
  }));

  // ---------- 设置 ----------
  ipcMain.handle('gbx:settings:setLibrary', wrap(async function (p) {
    return library.moveLibrary(p.path);
  }));

  ipcMain.handle('gbx:settings:set', wrap(async function (p) {
    const patch = p.patch || {};
    if (typeof patch.maxVersions !== 'undefined') {
      store.data.settings.maxVersions = Math.max(0, parseInt(patch.maxVersions, 10) || 0);
    }
    store.save();
    return store.data.settings;
  }));

  // ---------- 对话框 ----------
  ipcMain.handle('gbx:dialog:chooseFile', wrap(async function () {
    const res = await dialog.showOpenDialog({
      title: '选择存档文件', properties: ['openFile']
    });
    return res.canceled ? null : (res.filePaths[0] || null);
  }));

  ipcMain.handle('gbx:dialog:chooseDir', wrap(async function (p) {
    const res = await dialog.showOpenDialog({
      title: p.title || '选择文件夹',
      defaultPath: p.defaultPath || undefined,
      properties: ['openDirectory']
    });
    return res.canceled ? null : (res.filePaths[0] || null);
  }));

  ipcMain.handle('gbx:shell:open', wrap(async function (p) {
    const err = await shell.openPath(p.path);
    if (err) throw new Error(err);
    return true;
  }));

  // ---------- 网盘（坚果云 WebDAV：账号 + 应用密码直连） ----------
  ipcMain.handle('gbx:cloud:webdavConnect', wrap(async function (p) {
    const url = String(p.url || '').trim();
    const username = String(p.username || '').trim();
    const password = String(p.password || '');
    if (!url) throw new Error('请填写服务器地址');
    if (!username) throw new Error('请填写账号');
    if (!password) throw new Error('请填写应用密码');
    return await cloud.connect({ url: url, username: username, password: password });
  }));

  ipcMain.handle('gbx:cloud:disconnect', wrap(async function () {
    await cloud.disconnect();
    return true;
  }));

  ipcMain.handle('gbx:cloud:syncState', wrap(async function () {
    return await cloud.syncState();
  }));

  ipcMain.handle('gbx:cloud:upload', wrap(async function (p) {
    const game = store.findGame(p.id);
    if (!game) throw new Error('找不到游戏记录');
    const entry = await cloud.uploadGame(game, p.snapshotId || null);
    return { entry: entry, state: await cloud.syncState() };
  }));

  ipcMain.handle('gbx:cloud:download', wrap(async function (p) {
    const r = await cloud.downloadEntry(p.entry);
    return { game: r.game, snapshotId: r.snapshotId, state: await cloud.syncState() };
  }));

  ipcMain.handle('gbx:cloud:exportAll', wrap(async function () {
    return await cloud.exportAll(null);
  }));

  ipcMain.handle('gbx:cloud:importAll', wrap(async function () {
    return await cloud.importAll(null);
  }));
}

module.exports = { registerIpc };
