'use strict';
// 安卓版桥接层：实现 window.gamebox.call，与 Win 版渲染层使用同一套 UI 代码
// 文件与网络操作全部由原生插件 GameBoxNative 完成

(async function () {
  const GB = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GameBoxNative;
  if (!GB) {
    window.gamebox = {
      call: async function () { throw new Error('原生插件未加载（请通过 GameBox 安卓应用运行）'); }
    };
    return;
  }

  // 安卓 9/10 需要旧式存储权限（安卓 11+ 走所有文件访问权限）
  GB.ensurePermissions({}).catch(function () {});

  // 顶部安全区：用原生测得的真实高度（状态栏+挖孔）给页面让位
  async function applySafeTop() {
    try {
      const r = await GB.getTopInset({});
      const v = (r && r.topDp) || 0;
      document.documentElement.style.setProperty('--safe-top', v + 'px');
    } catch (e) { /* ignore */ }
  }
  applySafeTop();
  window.addEventListener('resize', applySafeTop);
  window.addEventListener('orientationchange', function () { setTimeout(applySafeTop, 300); });

  const services = window.GameBoxServices;
  if (!services) {
    window.gamebox = { call: async function () { throw new Error('服务层未加载'); } };
    return;
  }

  const ok = function (data) { return { ok: true, data: data }; };
  const err = function (e) { return { ok: false, error: (e && e.message) || String(e) }; };

  window.gamebox = {
    call: async function (channel, payload) {
      payload = payload || {};
      try {
        if (channel === 'state:get') return ok(await services.getState());
        if (channel === 'games:add') return ok(await services.library.addGame(payload));
        if (channel === 'games:backup') return ok(await services.library.backup(payload.id, payload.note));
        if (channel === 'games:restore') return ok(await services.library.restore({
          gameId: payload.id, snapshotId: payload.snapshotId,
          targetPath: payload.targetPath, safetyFirst: payload.safetyFirst
        }));
        if (channel === 'games:delete') { await services.library.deleteGame(payload.id); return ok(true); }
        if (channel === 'games:deleteSnapshot') return ok(await services.library.deleteSnapshot(payload.id, payload.snapshotId));
        if (channel === 'games:rename') return ok(await services.library.renameGame(payload.id, payload.name));
        if (channel === 'games:updateSource') return ok(await services.library.updateSource(payload.id, payload.path));
        if (channel === 'games:openDir') { await services.revealLibrary(payload.id); return ok(true); }
        if (channel === 'settings:set') return ok(await services.setSettings(payload.patch || {}));
        if (channel === 'settings:setLibrary') throw new Error('安卓版保管库固定存储在应用私有目录，不支持更改');
        if (channel === 'dialog:chooseDir') return ok(await services.pickFolder());
        if (channel === 'dialog:chooseFile') return ok(await services.pickFile());
        if (channel === 'shell:open') { await services.revealPath(payload.path); return ok(true); }
        if (channel === 'cloud:webdavConnect') return ok(await services.cloud.connect(payload));
        if (channel === 'cloud:disconnect') { await services.cloud.disconnect(); return ok(true); }
        if (channel === 'cloud:syncState') return ok(await services.cloud.syncState());
        if (channel === 'cloud:upload') {
          const game = services.store.findGame(payload.id);
          if (!game) throw new Error('找不到游戏记录');
          const entry = await services.cloud.uploadGame(game, payload.snapshotId || null);
          return ok({ entry: entry, state: await services.cloud.syncState() });
        }
        if (channel === 'cloud:download') {
          const r = await services.cloud.downloadEntry(payload.entry);
          return ok({ game: r.game, snapshotId: r.snapshotId, state: await services.cloud.syncState() });
        }
        if (channel === 'cloud:exportAll') return ok(await services.cloud.exportAll(null));
        if (channel === 'cloud:importAll') return ok(await services.cloud.importAll(null));
        if (channel === 'android:hasAllFiles') return ok(await services.hasAllFiles());
        if (channel === 'android:requestAllFiles') return ok(await services.requestAllFiles());
        if (channel === 'android:listDir') return ok(await services.listDir(payload.path));
        if (channel === 'android:pickPathQuick') return ok(await services.pickPathQuick());
        throw new Error('未知操作: ' + channel);
      } catch (e) {
        return err(e);
      }
    }
  };
})();
