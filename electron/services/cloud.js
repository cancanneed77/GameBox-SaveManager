'use strict';
// 网盘服务：WebDAV（坚果云 / 自建 NAS 等，账号 + 应用密码直连，无浏览器授权）
// 统一远程目录结构：<根>/GameBox/entries/<平台>/<游戏>/<快照>/files/... + manifest.json
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fsutil = require('./fsutil');
const { XMLParser } = require('fast-xml-parser');

const BASE = 'GameBox';
const MANIFEST_REL = BASE + '/manifest.json';

function relJoin() {
  const parts = Array.prototype.slice.call(arguments).filter(function (x) { return x !== null && x !== undefined && x !== ''; }).map(String);
  return parts.join('/');
}

function sanitizeSeg(s) {
  return fsutil.safeName(String(s || '')).split('/').join(' ').trim() || '未命名';
}

function encPath(rel) {
  return String(rel || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

function stripPrefix(href, rel) {
  const prefix = String(rel || '');
  if (prefix && href.startsWith(prefix + '/')) return href.slice(prefix.length + 1);
  return href;
}

// ---------------- WebDAV ----------------
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  isArray: function (name) { return name === 'response' || name === 'propstat'; }
});

class WebDavProvider {
  constructor(cfg) {
    cfg = cfg || {};
    this.base = String(cfg.url || '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(this.base)) throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
    if (!cfg.username || !cfg.password) throw new Error('请填写账号和密码');
    this.auth = 'Basic ' + Buffer.from(String(cfg.username) + ':' + String(cfg.password)).toString('base64');
  }

  async init() { /* WebDAV 无需初始化令牌 */ }

  async _req(method, rel, body, headers) {
    const url = rel ? this.base + '/' + encPath(rel) : this.base;
    let res;
    try {
      res = await fetch(url, {
        method: method,
        headers: Object.assign({ Authorization: this.auth }, headers || {}),
        body: body
      });
    } catch (e) {
      throw new Error('无法连接 WebDAV 服务器：' + ((e && e.message) || e));
    }
    if (res.status >= 400) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
      if (res.status === 401) throw new Error('WebDAV 认证失败（HTTP 401）：请检查账号和「应用密码」是否正确');
      throw new Error('WebDAV ' + method + ' 失败: HTTP ' + res.status + (detail ? ' - ' + detail : ''));
    }
    return res;
  }

  async test() {
    // 先尝试根目录 PROPFIND，失败则尝试创建 GameBox 目录验证写权限
    try {
      await this._req('PROPFIND', '', null, { Depth: '1' });
    } catch (e) {
      if (String(e.message).indexOf('HTTP 401') >= 0) throw e;
      await this.mkdir(BASE);
      await this.writeText(BASE + '/.gbx-probe', String(Date.now()));
      await this.del(BASE + '/.gbx-probe');
    }
    return { type: 'webdav', url: this.base };
  }

  _stripBase(href) {
    let h = String(href || '');
    try { h = decodeURIComponent(h); } catch (e) { /* keep raw */ }
    const basePath = this.base.replace(/^https?:\/\/[^/]+/i, '');
    if (basePath && h.startsWith(basePath)) h = h.slice(basePath.length);
    h = h.replace(/^\/+/, '');
    return h;
  }

  async _propfind(rel, depth) {
    const res = await this._req('PROPFIND', rel, null, { Depth: depth });
    const text = await res.text();
    let doc = null;
    try { doc = xmlParser.parse(text); } catch (e) { return []; }
    const responses = (doc && doc.multistatus && doc.multistatus.response) || [];
    const out = [];
    for (const r of responses) {
      const href = this._stripBase(r.href);
      const props = {};
      for (const ps of r.propstat || []) {
        const status = String(ps.status || '').toLowerCase();
        if (status.indexOf('200') >= 0 && ps.prop) Object.assign(props, ps.prop);
      }
      const resType = props.resourcetype || {};
      out.push({
        name: href.split('/').filter(Boolean).pop() || '',
        href: href,
        isDir: resType.collection !== undefined,
        size: Number(props.getcontentlength) || 0,
        modified: props.getlastmodified || ''
      });
    }
    const self = String(rel || '').replace(/^\/+|\/+$/g, '');
    return out.filter(function (o) { return o.href !== self; });
  }

  async list(rel) {
    await this.init();
    return this._propfind(rel, '1');
  }

  async listRecursive(rel) {
    await this.init();
    const all = await this._propfind(rel, 'infinity');
    const files = all.filter(function (o) { return !o.isDir; }).map(function (o) { return stripPrefix(o.href, rel); });
    if (files.length > 0) return files;
    // 服务器不支持 Depth: infinity 时逐层列出
    const out = [];
    const walk = async function (self, cur) {
      const entries = await self._propfind(cur, '1');
      for (const e of entries) {
        if (e.isDir) await walk(self, e.href);
        else out.push(stripPrefix(e.href, rel));
      }
    };
    await walk(this, rel);
    return out;
  }

  async mkdir(rel) {
    try { await this._req('MKCOL', rel); }
    catch (e) {
      const msg = String(e.message || '');
      if (msg.indexOf('405') < 0 && msg.indexOf('409') < 0 && msg.indexOf('412') < 0 && msg.indexOf('301') < 0) throw e;
    }
  }

  async mkdirp(rel) {
    const segs = String(rel).split('/').filter(Boolean);
    let cur = '';
    for (const s of segs) { cur = cur ? cur + '/' + s : s; await this.mkdir(cur); }
  }

  async put(rel, localFile) {
    const parent = String(rel).split('/').filter(Boolean).slice(0, -1).join('/');
    if (parent) await this.mkdirp(parent);
    const buf = fs.readFileSync(localFile);
    await this._req('PUT', rel, buf, { 'Content-Type': 'application/octet-stream' });
  }

  async get(rel, localFile) {
    const res = await this._req('GET', rel);
    const buf = Buffer.from(await res.arrayBuffer());
    fsutil.ensureDir(path.dirname(localFile));
    fs.writeFileSync(localFile, buf);
  }

  async del(rel) {
    try { await this._req('DELETE', rel); }
    catch (e) { if (String(e.message || '').indexOf('404') < 0) throw e; }
  }

  async readText(rel) {
    try {
      const res = await this._req('GET', rel);
      return await res.text();
    } catch (e) { return null; }
  }

  async writeText(rel, text) {
    const parent = String(rel).split('/').filter(Boolean).slice(0, -1).join('/');
    if (parent) await this.mkdirp(parent);
    await this._req('PUT', rel, Buffer.from(String(text), 'utf8'), { 'Content-Type': 'application/json; charset=utf-8' });
  }
}

// ---------------- 云端管理器 ----------------
class Cloud {
  constructor(store, library) {
    this.store = store;
    this.library = library;
    this._provider = null;
  }

  cfg() { return this.store.data.settings.cloud || { provider: 'none' }; }

  isConfigured() {
    const c = this.cfg();
    return c.provider === 'webdav' && !!c.url && !!c.username && !!c.password;
  }

  _buildProvider(c) {
    if (c.provider === 'webdav') return new WebDavProvider(c);
    throw new Error('未知网盘类型');
  }

  async ensure() {
    if (this._provider) return this._provider;
    const c = this.cfg();
    if (!this.isConfigured()) throw new Error('尚未连接网盘，请先在云盘页配置');
    this._provider = this._buildProvider(c);
    await this._provider.init();
    return this._provider;
  }

  async connect(cfg) {
    const provider = this._buildProvider({ provider: 'webdav', url: cfg.url, username: cfg.username, password: cfg.password });
    const info = await provider.test();
    this._provider = provider;
    this.store.data.settings.cloud = {
      provider: 'webdav',
      url: cfg.url,
      username: cfg.username,
      password: cfg.password
    };
    this.store.save();
    return info;
  }

  async disconnect() {
    this._provider = null;
    this.store.data.settings.cloud = { provider: 'none' };
    this.store.save();
  }

  async readManifest() {
    const p = await this.ensure();
    const text = await p.readText(MANIFEST_REL);
    if (!text) return { version: 1, entries: [] };
    try { return JSON.parse(text); } catch (e) { return { version: 1, entries: [] }; }
  }

  async writeManifest(m) {
    const p = await this.ensure();
    m.version = 1;
    m.updatedAt = new Date().toISOString();
    await p.writeText(MANIFEST_REL, JSON.stringify(m));
  }

  entryRel(e) {
    return relJoin(BASE, 'entries', sanitizeSeg(e.platform), sanitizeSeg(e.game), e.snapshotId);
  }

  entryKey(e) {
    return sanitizeSeg(e.platform).toLowerCase() + '/' + sanitizeSeg(e.game).toLowerCase();
  }

  async listRemote() {
    await this.ensure();
    const man = await this.readManifest();
    return { manifest: man, entries: man.entries || [] };
  }

  async uploadGame(game, snapshotId) {
    const p = await this.ensure();
    const snaps = game.snapshots || [];
    const snap = snapshotId
      ? snaps.find(function (s) { return s.id === snapshotId; })
      : snaps[snaps.length - 1];
    if (!snap) throw new Error('「' + game.name + '」还没有快照，请先备份');
    const snapDir = this.library.snapDirOf(game, snap.id);
    const filesDir = path.join(snapDir, 'files');
    if (!fsutil.exists(filesDir)) throw new Error('快照文件缺失：' + filesDir);
    const meta = fsutil.readMeta(snapDir) || {};
    const entry = {
      platform: game.platform, game: game.name, snapshotId: snap.id,
      time: snap.time, size: snap.size, files: snap.files,
      originalPath: meta.originalPath || game.sourcePath,
      sourceKind: meta.sourceKind || game.sourceKind
    };
    const rel = this.entryRel(entry);
    const files = fsutil.listFilesRecursive(filesDir);
    for (const f of files) {
      await p.put(relJoin(rel, 'files', f.split(path.sep).join('/')), path.join(filesDir, f));
    }
    await p.writeText(relJoin(rel, 'meta.json'), JSON.stringify(meta, null, 2));
    const man = await this.readManifest();
    const key = this.entryKey(entry);
    // 同一游戏的多端位置：云端只存一份存档，按设备记录各自的本机路径
    const deviceId = this.store.data.settings.deviceId || 'unknown-device';
    const existing = (man.entries || []).find(function (x) {
      return sanitizeSeg(x.platform).toLowerCase() + '/' + sanitizeSeg(x.game).toLowerCase() === key;
    }) || null;
    const paths = Object.assign({}, (existing && existing.paths) || {});
    paths[deviceId] = { path: game.sourcePath, kind: game.sourceKind, updatedAt: new Date().toISOString() };
    entry.paths = paths;
    entry.originalPath = game.sourcePath;
    man.entries = (man.entries || []).filter(function (x) {
      return sanitizeSeg(x.platform).toLowerCase() + '/' + sanitizeSeg(x.game).toLowerCase() !== key;
    });
    entry.uploadedAt = new Date().toISOString();
    man.entries.push(entry);
    await this.writeManifest(man);
    return entry;
  }

  async _findLocalGame(entry) {
    const key = this.entryKey(entry);
    return this.store.data.games.find(function (g) {
      return sanitizeSeg(g.platform).toLowerCase() + '/' + sanitizeSeg(g.name).toLowerCase() === key;
    }) || null;
  }

  async downloadEntry(entry) {
    const p = await this.ensure();
    const rel = this.entryRel(entry);
    let meta = {};
    try {
      const raw = await p.readText(relJoin(rel, 'meta.json'));
      if (raw) meta = JSON.parse(raw);
    } catch (e) { /* ignore */ }
    meta = Object.assign({}, entry, meta);
    const deviceId = this.store.data.settings.deviceId || 'unknown-device';
    const devPath = (meta.paths && meta.paths[deviceId]) || null;
    let game = await this._findLocalGame(entry);
    if (!game) {
      game = {
        id: crypto.randomUUID(),
        platform: entry.platform, name: entry.game,
        sourcePath: devPath ? devPath.path : '',
        sourceKind: devPath ? (devPath.kind || 'dir') : 'dir',
        addedAt: new Date().toISOString(), snapshots: []
      };
      this.store.data.games.push(game);
    }
    const idx = (game.snapshots || []).findIndex(function (s) { return s.id === entry.snapshotId; });
    if (idx >= 0) {
      fsutil.deleteRecursive(this.library.snapDirOf(game, entry.snapshotId));
      game.snapshots.splice(idx, 1);
    }
    const snapDir = this.library.snapDirOf(game, entry.snapshotId);
    const filesDir = path.join(snapDir, 'files');
    fsutil.ensureDir(snapDir);
    const files = await p.listRecursive(relJoin(rel, 'files'));
    for (const f of files) {
      await p.get(relJoin(rel, 'files', f), path.join(filesDir, f));
    }
    const finalMeta = Object.assign({}, meta, {
      app: 'Game Box', version: '1.0.0',
      game: entry.game, platform: entry.platform,
      originalPath: meta.originalPath || '', sourceKind: meta.sourceKind || 'dir',
      createdAt: entry.time || new Date().toISOString(),
      note: (meta.note || '') + '（来自网盘）'
    });
    fsutil.writeMeta(snapDir, finalMeta);
    game.snapshots = (game.snapshots || []).concat([{
      id: entry.snapshotId, time: finalMeta.createdAt, note: finalMeta.note,
      size: fsutil.sizeOf(filesDir), files: fsutil.countFiles(filesDir)
    }]);
    // 已存在的游戏保留本机路径；新游戏使用云端记录的本机路径（可能为空，由用户设置）
    this.store.save();
    return { game: this.library.summarize(game), snapshotId: entry.snapshotId };
  }

  async syncState() {
    await this.ensure();
    const remote = await this.listRemote();
    const map = new Map();
    for (const e of remote.entries) map.set(this.entryKey(e), e);
    const items = [];
    for (const g of this.store.data.games) {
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
  }

  async exportAll(progress) {
    await this.ensure();
    const st = await this.syncState();
    const out = { uploaded: [], skipped: [], errors: [] };
    for (const it of st.items) {
      if (it.state === 'localOnly' || it.state === 'localNewer') {
        const game = this.store.findGame(it.gameId);
        if (!game) continue;
        try {
          const e = await this.uploadGame(game, null);
          out.uploaded.push(e.game + ' (' + e.platform + ')');
          if (progress) progress('已上传：' + e.game);
        } catch (e) { out.errors.push(it.name + ': ' + e.message); }
      } else {
        out.skipped.push(it.name);
      }
    }
    return out;
  }

  async importAll(progress) {
    await this.ensure();
    const st = await this.syncState();
    const out = { downloaded: [], skipped: [], errors: [] };
    for (const it of st.items) {
      if (it.state === 'remoteOnly' || it.state === 'remoteNewer') {
        try {
          const r = await this.downloadEntry(it.entry);
          out.downloaded.push(r.game.name + ' (' + r.game.platform + ')');
          if (progress) progress('已下载：' + r.game.name);
        } catch (e) { out.errors.push(it.name + ': ' + e.message); }
      } else {
        out.skipped.push(it.name);
      }
    }
    return out;
  }
}

module.exports = { Cloud, WebDavProvider };
