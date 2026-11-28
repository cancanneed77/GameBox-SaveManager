'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fsutil = require('./fsutil');
const platforms = require('./platforms');

function nowIso() { return new Date().toISOString(); }

class Library {
  constructor(store) {
    this.store = store;
  }

  libDir() { return this.store.data.settings.libraryPath; }

  gameDirOf(game) {
    return path.join(this.libDir(), fsutil.safeName(game.platform), fsutil.safeName(game.name));
  }

  snapDirOf(game, snapId) {
    return path.join(this.gameDirOf(game), snapId);
  }

  summarize(game) {
    const snaps = game.snapshots || [];
    const copy = Object.assign({}, game);
    copy.snapshotCount = snaps.length;
    copy.lastBackup = snaps.length ? snaps[snaps.length - 1].time : null;
    copy.totalSize = snaps.reduce(function (a, s) { return a + (s.size || 0); }, 0);
    return copy;
  }

  createSnapshot(game, note) {
    if (!fsutil.exists(game.sourcePath)) {
      throw new Error('记录的存档路径已不存在：' + game.sourcePath);
    }
    const snapId = fsutil.timestampId();
    const dir = this.snapDirOf(game, snapId);
    const filesDir = path.join(dir, 'files');
    fsutil.ensureDir(dir);
    fsutil.copyRecursive(game.sourcePath, filesDir);
    const meta = {
      app: 'Game Box', version: '1.0.0',
      game: game.name, platform: game.platform,
      originalPath: game.sourcePath, sourceKind: game.sourceKind,
      createdAt: nowIso(), note: note || ''
    };
    fsutil.writeMeta(dir, meta);
    const snap = {
      id: snapId, time: meta.createdAt, note: meta.note,
      size: fsutil.sizeOf(filesDir), files: fsutil.countFiles(filesDir)
    };
    game.snapshots = (game.snapshots || []).concat([snap]);
    this._applyMaxVersions(game);
    return snap;
  }

  _applyMaxVersions(game) {
    const max = Number(this.store.data.settings.maxVersions) || 0;
    if (max > 0 && game.snapshots.length > max) {
      const keep = game.snapshots.length - max;
      const remove = game.snapshots.slice(0, keep);
      remove.forEach(function (s) { fsutil.deleteRecursive(this.snapDirOf(game, s.id)); }, this);
      game.snapshots = game.snapshots.slice(keep);
    }
  }

  _checkInsideLibrary(p) {
    const lib = path.resolve(this.libDir()).toLowerCase();
    const target = path.resolve(p).toLowerCase();
    return target === lib || target.startsWith(lib + path.sep);
  }

  addGame(input) {
    const platform = platforms.normalizePlatform(input.platform, this.store.data.customPlatforms);
    const name = String(input.name || '').trim();
    if (!name) throw new Error('请填写游戏名称');
    const sourcePath = input.sourcePath;
    if (!sourcePath || !fsutil.exists(sourcePath)) throw new Error('选择的存档路径不存在：' + sourcePath);
    if (this._checkInsideLibrary(sourcePath)) throw new Error('不能选择 Game Box 保管库内的路径作为来源');
    const dup = this.store.data.games.some(function (g) {
      return g.platform === platform && g.name.toLowerCase() === name.toLowerCase();
    });
    if (dup) throw new Error('该平台下已存在同名游戏「' + name + '」，可在列表中直接备份');
    const game = {
      id: crypto.randomUUID(), platform: platform, name: name,
      sourcePath: sourcePath,
      sourceKind: input.sourceKind || (fsutil.isDir(sourcePath) ? 'dir' : 'file'),
      addedAt: nowIso(), snapshots: []
    };
    const snap = this.createSnapshot(game, input.note || '首次保管');
    this.store.data.games.push(game);
    this.store.save();
    return { game: this.summarize(game), snapshot: snap };
  }

  backup(gameId, note) {
    const game = this.store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    if (!fsutil.exists(game.sourcePath)) {
      throw new Error('记录的存档路径已不存在：' + game.sourcePath);
    }
    const snap = this.createSnapshot(game, note || '手动备份');
    this.store.save();
    return { game: this.summarize(game), snapshot: snap };
  }

  restore(input) {
    const game = this.store.findGame(input.gameId);
    if (!game) throw new Error('找不到游戏记录');
    const snap = (game.snapshots || []).find(function (s) { return s.id === input.snapshotId; });
    if (!snap) throw new Error('找不到快照');
    const filesDir = path.join(this.snapDirOf(game, snap.id), 'files');
    if (!fsutil.isDir(filesDir) && !fsutil.isFile(filesDir)) throw new Error('快照文件缺失：' + filesDir);
    const target = input.targetPath || game.sourcePath;
    if (!target) throw new Error('请指定恢复目标路径');
    if (this._checkInsideLibrary(target)) throw new Error('不能把存档恢复到 Game Box 保管库内');
    let safetyDir = null;
    if (input.safetyFirst && fsutil.exists(target)) {
      safetyDir = path.join(this.gameDirOf(game), '_restore-safety', fsutil.timestampId());
      fsutil.ensureDir(safetyDir);
      fsutil.copyRecursive(target, path.join(safetyDir, 'before-restore'));
    }
    if (fsutil.isDir(target)) {
      const st = fs.statSync(filesDir);
      if (st.isDirectory()) {
        fs.cpSync(filesDir, target, { recursive: true });
      } else {
        fs.copyFileSync(filesDir, path.join(target, path.basename(filesDir)));
      }
    } else {
      if (fsutil.isDir(filesDir)) {
        fsutil.ensureDir(path.dirname(target));
        fs.cpSync(filesDir, target, { recursive: true });
      } else {
        fsutil.ensureDir(path.dirname(target));
        fs.copyFileSync(filesDir, target);
      }
    }
    game.sourcePath = target;
    game.sourceKind = fsutil.isDir(target) ? 'dir' : 'file';
    this.store.save();
    return {
      target: target,
      files: snap.files,
      safetyBackup: safetyDir ? path.join(safetyDir, 'before-restore') : null
    };
  }

  deleteGame(gameId) {
    const game = this.store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    fsutil.deleteRecursive(this.gameDirOf(game));
    this.store.data.games = this.store.data.games.filter(function (g) { return g.id !== gameId; });
    this.store.save();
  }

  deleteSnapshot(gameId, snapshotId) {
    const game = this.store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    const idx = (game.snapshots || []).findIndex(function (s) { return s.id === snapshotId; });
    if (idx < 0) throw new Error('找不到快照');
    fsutil.deleteRecursive(this.snapDirOf(game, snapshotId));
    game.snapshots.splice(idx, 1);
    this.store.save();
    return this.summarize(game);
  }

  renameGame(gameId, newName) {
    const game = this.store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    const name = String(newName || '').trim();
    if (!name) throw new Error('游戏名不能为空');
    const dup = this.store.data.games.some(function (g) {
      return g.id !== gameId && g.platform === game.platform && g.name.toLowerCase() === name.toLowerCase();
    });
    if (dup) throw new Error('该平台下已存在同名游戏');
    const oldDir = this.gameDirOf(game);
    game.name = name;
    const newDir = this.gameDirOf(game);
    if (fsutil.exists(oldDir) && oldDir !== newDir) fsutil.moveTree(oldDir, newDir);
    this.store.save();
    return this.summarize(game);
  }

  updateSource(gameId, sourcePath) {
    const game = this.store.findGame(gameId);
    if (!game) throw new Error('找不到游戏记录');
    if (!sourcePath || !fsutil.exists(sourcePath)) throw new Error('路径不存在：' + sourcePath);
    if (this._checkInsideLibrary(sourcePath)) throw new Error('不能选择保管库内的路径作为来源');
    game.sourcePath = sourcePath;
    game.sourceKind = fsutil.isDir(sourcePath) ? 'dir' : 'file';
    this.store.save();
    return this.summarize(game);
  }

  moveLibrary(newPath) {
    const old = this.libDir();
    const next = path.resolve(String(newPath || ''));
    if (!next) throw new Error('新路径无效');
    if (path.resolve(old) === next) return old;
    if (fsutil.exists(next) && fs.readdirSync(next).length > 0) {
      throw new Error('目标目录不是空目录：' + next);
    }
    fsutil.ensureDir(next);
    if (fsutil.exists(old)) {
      for (const e of fs.readdirSync(old)) {
        fsutil.moveTree(path.join(old, e), path.join(next, e));
      }
    }
    this.store.data.settings.libraryPath = next;
    this.store.save();
    return next;
  }
}

module.exports = { Library };
