'use strict';
// 安卓服务层：数据存储 / 保管库 / 坚果云 WebDAV
// 路径约定：'app:/x' = 应用私有目录；'saf:<uri>' = 系统授权目录/文件；'/storage/emulated/0/...' = 外部存储（需所有文件权限）

(function () {
  const GB = window.Capacitor.Plugins.GameBoxNative;

  const APP_LIB = 'app:/SaveLibrary';
  const APP_STORE = 'app:/store.json';

  // ---------- 工具 ----------
  function pad(n, l) { return String(n).padStart(l || 2, '0'); }
  function timestampId(date) {
    date = date || new Date();
    return 'snap-' + date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) +
      '-' + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds()) + '-' + pad(date.getMilliseconds(), 3);
  }
  function safeName(name) {
    return String(name || '')
      .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\.+|\.+$/g, '')
      .trim()
      .slice(0, 80) || '未命名';
  }
  function relJoin() {
    const parts = Array.prototype.slice.call(arguments).filter(function (x) { return x !== null && x !== undefined && x !== ''; }).map(String);
    return parts.join('/');
  }
  function sanitizeSeg(s) { return safeName(s).split('/').join(' ').trim() || '未命名'; }
  function nowIso() { return new Date().toISOString(); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  // ---------- 平台 ----------
  const PALETTE = ['#6c5ce7', '#0aa7a2', '#e67e22', '#e74c3c', '#2e86de', '#10ac84', '#a55eea', '#eb3b5a', '#f19066', '#38ada9'];
  function hashId(s) { let h = 0; for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0; return h; }
  function platformInfo(id) {
    const label = String(id || '').trim() || '未分类';
    return { id: label, label: label, color: PALETTE[hashId(label) % PALETTE.length] };
  }
  function listPlatforms(custom) { return (custom || []).map(function (id) { return platformInfo(id); }); }
  function normalizePlatform(input, custom) {
    const s = String(input || '').trim();
    if (!s) throw new Error('请选择或输入平台分类');
    const hit = (custom || []).find(function (c) { return c.toLowerCase() === s.toLowerCase(); });
    if (!hit) custom.push(s);
    return hit || s;
  }

  // ---------- 数据存储 ----------
  const store = {
    loaded: false,
    data: {
      settings: { deviceId: uuid(), libraryPath: APP_LIB, maxVersions: 0, restoreSafetyBackup: true, cloud: { provider: 'none' } },
      games: [],
      customPlatforms: []
    },
    async load() {
      if (this.loaded) return;
      try {
        const r = await GB.readText({ path: APP_STORE });
        if (r && r.text) {
          const d = JSON.parse(r.text);
          if (d.settings) Object.assign(this.data.settings, d.settings);
          this.data.settings.libraryPath = APP_LIB;
          this.data.games = Array.isArray(d.games) ? d.games : [];
          this.data.customPlatforms = Array.isArray(d.customPlatforms) ? d.customPlatforms : [];
        }
      } catch (e) { /* 首次运行 */ }
      this.loaded = true;
    },
    async save() { await GB.writeText({ path: APP_STORE, text: JSON.stringify(this.data) }); },
    findGame(id) { return this.data.games.find(function (g) { return g.id === id; }) || null; }
  };

  // ---------- 保管库 ----------
  const library = {
    libDir() { return APP_LIB; },
    gameDirOf(game) { return APP_LIB + '/' + safeName(game.platform) + '/' + safeName(game.name); },
    snapDirOf(game, snapId) { return this.gameDirOf(game) + '/' + snapId; },

    summarize(game) {
      const snaps = game.snapshots || [];
      const copy = Object.assign({}, game);
      copy.snapshotCount = snaps.length;
      copy.lastBackup = snaps.length ? snaps[snaps.length - 1].time : null;
      copy.totalSize = snaps.reduce(function (a, s) { return a + (s.size || 0); }, 0);
      return copy;
    },

    async pathExists(p) {
      if (!p) return false;
      const st = await GB.stat({ path: p });
      return !!st.exists;
    },

    async applyMaxVersions(game) {
      const max = Number(store.data.settings.maxVersions) || 0;
      if (max > 0 && (game.snapshots || []).length > max) {
        const keep = game.snapshots.length - max;
        const remove = game.snapshots.slice(0, keep);
        for (const s of remove) { await GB.deleteTree({ path: this.snapDirOf(game, s.id) }); }
        game.snapshots = game.snapshots.slice(keep);
      }
    },

    async createSnapshot(game, note) {
      if (!game.sourcePath) throw new Error('请先选择存档路径');
      const exists = await this.pathExists(game.sourcePath);
      if (!exists) throw new Error('记录的存档路径已不存在：' + game.sourcePath);
      const snapId = timestampId();
      const dir = this.snapDirOf(game, snapId);
      const filesDir = dir + '/files';
      await GB.mkdir({ path: dir });
      await GB.copyTree({ from: game.sourcePath, to: filesDir });
      const st = await GB.stat({ path: filesDir });
      const meta = {
        app: 'Game Box', version: '1.0.0',
        game: game.name, platform: game.platform,
        originalPath: game.sourcePath, sourceKind: game.sourceKind,
        createdAt: nowIso(), note: note || ''
      };
      await GB.writeText({ path: dir + '/meta.json', text: JSON.stringify(meta) });
      const snap = { id: snapId, time: meta.createdAt, note: meta.note, size: st.size || 0, files: st.fileCount || 0 };
      game.snapshots = (game.snapshots || []).concat([snap]);
      await this.applyMaxVersions(game);
      return snap;
    },

    async addGame(input) {
      const platform = normalizePlatform(input.platform, store.data.customPlatforms);
      const name = String(input.name || '').trim();
      if (!name) throw new Error('请填写游戏名称');
      if (!input.sourcePath) throw new Error('请选择存档文件或文件夹');
      const dup = store.data.games.some(function (g) {
        return g.platform === platform && g.name.toLowerCase() === name.toLowerCase();
      });
      if (dup) throw new Error('该平台下已存在同名游戏「' + name + '」，可在列表中直接备份');
      let sourceKind = input.sourceKind;
      if (!sourceKind) {
        const st = await GB.stat({ path: input.sourcePath });
        sourceKind = st.isDir ? 'dir' : 'file';
      }
      const game = {
        id: uuid(), platform: platform, name: name,
        sourcePath: input.sourcePath, sourceKind: sourceKind,
        addedAt: nowIso(), snapshots: []
      };
      const snap = await this.createSnapshot(game, input.note || '首次保管');
      store.data.games.push(game);
      await store.save();
      return { game: this.summarize(game), snapshot: snap };
    },

    async backup(gameId, note) {
      const game = store.findGame(gameId);
      if (!game) throw new Error('找不到游戏记录');
      const snap = await this.createSnapshot(game, note || '手动备份');
      await store.save();
      return { game: this.summarize(game), snapshot: snap };
    },

    async restore(input) {
      const game = store.findGame(input.gameId);
      if (!game) throw new Error('找不到游戏记录');
      const snap = (game.snapshots || []).find(function (s) { return s.id === input.snapshotId; });
      if (!snap) throw new Error('找不到快照');
      const filesDir = this.snapDirOf(game, snap.id) + '/files';
      const target = input.targetPath || game.sourcePath;
      if (!target) throw new Error('请指定恢复目标路径');
      if (target.indexOf('app:/') === 0) throw new Error('不能把存档恢复到保管库内部');
      if (input.safetyFirst && await this.pathExists(target)) {
        const safetyDir = this.gameDirOf(game) + '/_restore-safety/' + timestampId();
        await GB.mkdir({ path: safetyDir });
        await GB.copyTree({ from: target, to: safetyDir + '/before-restore' });
      }
      await GB.copyTree({ from: filesDir, to: target });
      game.sourcePath = target;
      game.sourceKind = game.sourceKind || 'dir';
      await store.save();
      return { target: target, files: snap.files };
    },

    async deleteGame(gameId) {
      const game = store.findGame(gameId);
      if (!game) throw new Error('找不到游戏记录');
      await GB.deleteTree({ path: this.gameDirOf(game) });
      store.data.games = store.data.games.filter(function (g) { return g.id !== gameId; });
      await store.save();
    },

    async deleteSnapshot(gameId, snapshotId) {
      const game = store.findGame(gameId);
      if (!game) throw new Error('找不到游戏记录');
      const idx = (game.snapshots || []).findIndex(function (s) { return s.id === snapshotId; });
      if (idx < 0) throw new Error('找不到快照');
      await GB.deleteTree({ path: this.snapDirOf(game, snapshotId) });
      game.snapshots.splice(idx, 1);
      await store.save();
      return this.summarize(game);
    },

    async renameGame(gameId, newName) {
      const game = store.findGame(gameId);
      if (!game) throw new Error('找不到游戏记录');
      const name = String(newName || '').trim();
      if (!name) throw new Error('游戏名不能为空');
      const dup = store.data.games.some(function (g) {
        return g.id !== gameId && g.platform === game.platform && g.name.toLowerCase() === name.toLowerCase();
      });
      if (dup) throw new Error('该平台下已存在同名游戏');
      const oldDir = this.gameDirOf(game);
      game.name = name;
      const newDir = this.gameDirOf(game);
      if (oldDir !== newDir) { await GB.moveTree({ from: oldDir, to: newDir }); }
      await store.save();
      return this.summarize(game);
    },

    async updateSource(gameId, sourcePath) {
      const game = store.findGame(gameId);
      if (!game) throw new Error('找不到游戏记录');
      if (!sourcePath) throw new Error('路径为空');
      const st = await GB.stat({ path: sourcePath });
      if (!st.exists) throw new Error('路径不存在');
      game.sourcePath = sourcePath;
      game.sourceKind = st.isDir ? 'dir' : 'file';
      await store.save();
      return this.summarize(game);
    }
  };

  // ---------- 坚果云 WebDAV ----------
  function encPath(rel) {
    return String(rel || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  function parseMultistatus(xmlText, basePath, selfRel) {
    const out = [];
    let doc;
    try { doc = new DOMParser().parseFromString(xmlText, 'text/xml'); } catch (e) { return out; }
    const responses = doc.getElementsByTagNameNS('*', 'response');
    for (let i = 0; i < responses.length; i++) {
      const r = responses[i];
      let href = '';
      const hrefs = r.getElementsByTagNameNS('*', 'href');
      if (hrefs.length) href = hrefs[0].textContent || '';
      try { href = decodeURIComponent(href); } catch (e) { /* keep */ }
      if (basePath && href.startsWith(basePath)) href = href.slice(basePath.length);
      href = href.replace(/^\/+/, '');
      const isDir = r.getElementsByTagNameNS('*', 'collection').length > 0;
      let size = 0;
      const sizes = r.getElementsByTagNameNS('*', 'getcontentlength');
      if (sizes.length) size = parseInt(sizes[0].textContent || '0', 10) || 0;
      out.push({ name: href.split('/').filter(Boolean).pop() || '', href: href, isDir: isDir, size: size, modified: '' });
    }
    const self = String(selfRel || '').replace(/^\/+|\/+$/g, '');
    return out.filter(function (o) { return o.href !== self; });
  }

  const cloud = {
    cfg() { return store.data.settings.cloud || { provider: 'none' }; },
    isConfigured() {
      const c = this.cfg();
      return c.provider === 'webdav' && !!c.url && !!c.username && !!c.password;
    },
    _provider() {
      const c = this.cfg();
      if (!this.isConfigured()) throw new Error('尚未连接坚果云，请先在云盘页配置');
      return {
        base: String(c.url).replace(/\/+$/, ''),
        auth: 'Basic ' + btoa(String(c.username) + ':' + String(c.password))
      };
    },
    async _req(method, rel, bodyBase64, headers) {
      const p = this._provider();
      const url = rel ? p.base + '/' + encPath(rel) : p.base;
      const r = await GB.webdav({
        method: method, url: url,
        headers: Object.assign({ Authorization: p.auth }, headers || {}),
        bodyBase64: bodyBase64 || null
      });
      if (r.status >= 400) {
        if (r.status === 401) throw new Error('坚果云认证失败（HTTP 401）：请检查账号和「应用密码」');
        throw new Error('WebDAV ' + method + ' 失败: HTTP ' + r.status + (r.bodyText ? ' - ' + r.bodyText.slice(0, 200) : ''));
      }
      return r;
    },
    async connect(input) {
      const url = String(input.url || '').trim();
      const username = String(input.username || '').trim();
      const password = String(input.password || '');
      if (!/^https?:\/\//i.test(url)) throw new Error('服务器地址必须以 http:// 或 https:// 开头');
      if (!username || !password) throw new Error('请填写账号和应用密码');
      store.data.settings.cloud = { provider: 'webdav', url: url, username: username, password: password };
      try {
        await this._req('PROPFIND', '', null, { Depth: '1' });
      } catch (e) {
        if (String(e.message).indexOf('401') >= 0) throw e;
        await this._req('MKCOL', 'GameBox', null, {});
        await this._req('PUT', 'GameBox/.gbx-probe', btoa(String(Date.now())), { 'Content-Type': 'text/plain' });
        await this._req('DELETE', 'GameBox/.gbx-probe', null, {});
      }
      await store.save();
      return { type: 'webdav', url: url };
    },
    async disconnect() {
      store.data.settings.cloud = { provider: 'none' };
      await store.save();
    },
    async _list(rel) {
      const p = this._provider();
      const r = await this._req('PROPFIND', rel, null, { Depth: '1' });
      const basePath = p.base.replace(/^https?:\/\/[^/]+/i, '');
      return parseMultistatus(r.bodyText || '', basePath, rel || '');
    },
    async _listRecursive(rel) {
      const p = this._provider();
      const r = await this._req('PROPFIND', rel, null, { Depth: 'infinity' });
      const basePath = p.base.replace(/^https?:\/\/[^/]+/i, '');
      const all = parseMultistatus(r.bodyText || '', basePath, '');
      const files = all.filter(function (o) { return !o.isDir; }).map(function (o) {
        const prefix = String(rel || '');
        return prefix && o.href.startsWith(prefix + '/') ? o.href.slice(prefix.length + 1) : o.href;
      });
      if (files.length > 0) return files;
      const out = [];
      const walk = async function (self, cur) {
        const entries = await self._list(cur);
        for (const e of entries) {
          if (e.isDir) await walk(self, e.href);
          else {
            const prefix = String(rel || '');
            out.push(prefix && e.href.startsWith(prefix + '/') ? e.href.slice(prefix.length + 1) : e.href);
          }
        }
      };
      await walk(this, rel);
      return out;
    },
    async _mkdirp(rel) {
      const segs = String(rel).split('/').filter(Boolean);
      let cur = '';
      for (const s of segs) {
        cur = cur ? cur + '/' + s : s;
        try { await this._req('MKCOL', cur, null, {}); }
        catch (e) { if (String(e.message).indexOf('405') < 0 && String(e.message).indexOf('409') < 0) throw e; }
      }
    },
    async readManifest() {
      try {
        const r = await this._req('GET', 'GameBox/manifest.json', null, {});
        return JSON.parse(r.bodyText || '{"version":1,"entries":[]}');
      } catch (e) { return { version: 1, entries: [] }; }
    },
    async writeManifest(m) {
      m.version = 1;
      m.updatedAt = nowIso();
      await this._req('PUT', 'GameBox/manifest.json', btoa(unescape(encodeURIComponent(JSON.stringify(m)))), { 'Content-Type': 'application/json; charset=utf-8' });
    },
    entryRel(e) { return relJoin('GameBox', 'entries', sanitizeSeg(e.platform), sanitizeSeg(e.game), e.snapshotId); },
    entryKey(e) { return sanitizeSeg(e.platform).toLowerCase() + '/' + sanitizeSeg(e.game).toLowerCase(); },
    async listRemote() {
      const man = await this.readManifest();
      return { manifest: man, entries: man.entries || [] };
    },
    async uploadGame(game, snapshotId) {
      const snaps = game.snapshots || [];
      const snap = snapshotId ? snaps.find(function (s) { return s.id === snapshotId; }) : snaps[snaps.length - 1];
      if (!snap) throw new Error('「' + game.name + '」还没有快照，请先备份');
      const snapDir = library.snapDirOf(game, snap.id);
      const filesDir = snapDir + '/files';
      const metaText = await GB.readText({ path: snapDir + '/meta.json' });
      const meta = JSON.parse((metaText && metaText.text) || '{}');
      const entry = {
        platform: game.platform, game: game.name, snapshotId: snap.id,
        time: snap.time, size: snap.size, files: snap.files,
        originalPath: meta.originalPath || game.sourcePath,
        sourceKind: meta.sourceKind || game.sourceKind
      };
      const rel = this.entryRel(entry);
      const files = await GB.listFiles({ path: filesDir });
      for (const f of files) {
        const b64 = await GB.readBase64({ path: filesDir + '/' + f });
        await this._req('PUT', rel + '/files/' + f.split('/').join('/'), b64.data, { 'Content-Type': 'application/octet-stream' });
      }
      await this._req('PUT', rel + '/meta.json', btoa(unescape(encodeURIComponent(JSON.stringify(meta)))), { 'Content-Type': 'application/json; charset=utf-8' });
      const man = await this.readManifest();
      const key = this.entryKey(entry);
      // 同一游戏的多端位置：云端只存一份存档，按设备记录各自的本机路径
      const deviceId = store.data.settings.deviceId || 'unknown-device';
      const existing = (man.entries || []).find(function (x) {
        return sanitizeSeg(x.platform).toLowerCase() + '/' + sanitizeSeg(x.game).toLowerCase() === key;
      }) || null;
      const paths = Object.assign({}, (existing && existing.paths) || {});
      paths[deviceId] = { path: game.sourcePath, kind: game.sourceKind, updatedAt: nowIso() };
      entry.paths = paths;
      entry.originalPath = game.sourcePath;
      man.entries = (man.entries || []).filter(function (x) {
        return sanitizeSeg(x.platform).toLowerCase() + '/' + sanitizeSeg(x.game).toLowerCase() !== key;
      });
      entry.uploadedAt = nowIso();
      man.entries.push(entry);
      await this.writeManifest(man);
      return entry;
    },
    async downloadEntry(entry) {
      const rel = this.entryRel(entry);
      let meta = {};
      try {
        const mr = await this._req('GET', rel + '/meta.json', null, {});
        meta = JSON.parse(mr.bodyText || '{}');
      } catch (e) { /* ignore */ }
      meta = Object.assign({}, entry, meta);
      const deviceId = store.data.settings.deviceId || 'unknown-device';
      const devPath = (meta.paths && meta.paths[deviceId]) || null;
      const key = this.entryKey(entry);
      let game = store.data.games.find(function (g) {
        return sanitizeSeg(g.platform).toLowerCase() + '/' + sanitizeSeg(g.name).toLowerCase() === key;
      }) || null;
      if (!game) {
        game = {
          id: uuid(), platform: entry.platform, name: entry.game,
          sourcePath: devPath ? devPath.path : '',
          sourceKind: devPath ? (devPath.kind || 'dir') : 'dir',
          addedAt: nowIso(), snapshots: []
        };
        store.data.games.push(game);
      }
      const idx = (game.snapshots || []).findIndex(function (s) { return s.id === entry.snapshotId; });
      if (idx >= 0) {
        await GB.deleteTree({ path: library.snapDirOf(game, entry.snapshotId) });
        game.snapshots.splice(idx, 1);
      }
      const snapDir = library.snapDirOf(game, entry.snapshotId);
      const filesDir = snapDir + '/files';
      await GB.mkdir({ path: snapDir });
      const files = await this._listRecursive(rel + '/files');
      for (const f of files) {
        const r = await this._req('GET', rel + '/files/' + f, null, {});
        await GB.writeBase64({ path: filesDir + '/' + f, data: r.bodyBase64 || '' });
      }
      const finalMeta = Object.assign({}, meta, {
        app: 'Game Box', version: '1.0.0',
        game: entry.game, platform: entry.platform,
        originalPath: meta.originalPath || '', sourceKind: meta.sourceKind || 'dir',
        createdAt: entry.time || nowIso(),
        note: (meta.note || '') + '（来自网盘）'
      });
      await GB.writeText({ path: snapDir + '/meta.json', text: JSON.stringify(finalMeta) });
      const st = await GB.stat({ path: filesDir });
      game.snapshots = (game.snapshots || []).concat([{
        id: entry.snapshotId, time: finalMeta.createdAt, note: finalMeta.note,
        size: st.size || 0, files: st.fileCount || 0
      }]);
      await store.save();
      return { game: library.summarize(game), snapshotId: entry.snapshotId };
    },
    async syncState() {
      const remote = await this.listRemote();
      const map = new Map();
      for (const e of remote.entries) map.set(this.entryKey(e), e);
      const items = [];
      for (const g of store.data.games) {
        const key = sanitizeSeg(g.platform).toLowerCase() + '/' + sanitizeSeg(g.name).toLowerCase();
        const r = map.get(key) || null;
        const snaps = g.snapshots || [];
        const localLast = snaps[snaps.length - 1] || null;
        let state;
        if (!r) state = 'localOnly';
        else if (!localLast) state = 'remoteOnly';
        else if (r.snapshotId === localLast.id) state = 'same';
        else {
          const lt = Date.parse(localLast.time) || 0;
          const rt = Date.parse(r.time) || 0;
          state = lt > rt ? 'localNewer' : (lt < rt ? 'remoteNewer' : 'same');
        }
        items.push({
          gameId: g.id, platform: g.platform, name: g.name,
          localTime: localLast ? localLast.time : null,
          localSize: localLast ? localLast.size : 0,
          remoteTime: r ? r.time : null,
          remoteSize: r ? r.size : 0,
          state: state, entry: r
        });
        if (r) map.delete(key);
      }
      for (const pair of map) {
        const r = pair[1];
        items.push({
          gameId: null, platform: r.platform, name: r.game,
          localTime: null, localSize: 0,
          remoteTime: r.time, remoteSize: r.size,
          state: 'remoteOnly', entry: r
        });
      }
      return {
        provider: this.cfg().provider,
        configured: this.isConfigured(),
        updatedAt: remote.manifest.updatedAt || null,
        items: items
      };
    },
    async exportAll(progress) {
      const st = await this.syncState();
      const out = { uploaded: [], skipped: [], errors: [] };
      for (const it of st.items) {
        if (it.state === 'localOnly' || it.state === 'localNewer') {
          const game = store.findGame(it.gameId);
          if (!game) continue;
          try {
            const e = await this.uploadGame(game, null);
            out.uploaded.push(e.game + ' (' + e.platform + ')');
          } catch (e) { out.errors.push(it.name + ': ' + e.message); }
        } else {
          out.skipped.push(it.name);
        }
      }
      return out;
    },
    async importAll(progress) {
      const st = await this.syncState();
      const out = { downloaded: [], skipped: [], errors: [] };
      for (const it of st.items) {
        if (it.state === 'remoteOnly' || it.state === 'remoteNewer') {
          try {
            const r = await this.downloadEntry(it.entry);
            out.downloaded.push(r.game.name + ' (' + r.game.platform + ')');
          } catch (e) { out.errors.push(it.name + ': ' + e.message); }
        } else {
          out.skipped.push(it.name);
        }
      }
      return out;
    }
  };

  // ---------- 对外接口 ----------
  async function getState() {
    await store.load();
    return {
      version: '1.0.0',
      settings: store.data.settings,
      games: store.data.games.map(function (g) { return library.summarize(g); }),
      customPlatforms: store.data.customPlatforms,
      platforms: listPlatforms(store.data.customPlatforms),
      cloudConfigured: cloud.isConfigured(),
      cloudProvider: store.data.settings.cloud.provider || 'none',
      android: true
    };
  }
  async function setSettings(patch) {
    if (typeof patch.maxVersions !== 'undefined') {
      store.data.settings.maxVersions = Math.max(0, parseInt(patch.maxVersions, 10) || 0);
    }
    await store.save();
    return store.data.settings;
  }
  async function pickFolder() {
    const r = await GB.pickFolder({});
    if (!r || !r.uri) return null;
    return { path: 'saf:' + r.uri, name: r.name || '已选择文件夹', kind: 'dir' };
  }
  async function pickFile() {
    const r = await GB.pickFiles({});
    if (!r || !r.items || !r.items.length) return null;
    const f = r.items[0];
    return { path: 'saf:' + f.uri, name: f.name || '已选择文件', kind: 'file' };
  }
  async function hasAllFiles() {
    const r = await GB.hasAllFiles({});
    return { value: !!(r && r.value) };
  }
  async function requestAllFiles() {
    const r = await GB.requestAllFiles({});
    return { granted: !!(r && r.granted) };
  }
  async function listDir(path) {
    const r = await GB.listDir({ path: path });
    return { items: (r && r.items) || [] };
  }
  async function pickPathQuick() {
    const r = await GB.pickPathQuick({});
    return r || { path: null };
  }
  async function revealPath(path) {
    const r = await GB.reveal({ path: path });
    if (r && r.opened === false) throw new Error('该位置无法在系统文件管理器中打开');
  }
  async function revealLibrary(gameId) {
    const game = store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    await revealPath(library.gameDirOf(game));
  }

  window.GameBoxServices = {
    store, library, cloud, getState, setSettings,
    pickFolder, pickFile, hasAllFiles, requestAllFiles, listDir, pickPathQuick,
    revealPath, revealLibrary
  };
})();
