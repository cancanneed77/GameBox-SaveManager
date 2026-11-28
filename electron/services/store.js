'use strict';
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fsutil = require('./fsutil');

function defaultSettings() {
  return {
    deviceId: crypto.randomUUID(),
    libraryPath: path.join(os.homedir(), 'Documents', 'GameBox', 'SaveLibrary'),
    maxVersions: 0,          // 0 = 不限制每个游戏的快照数量
    restoreSafetyBackup: true,
    cloud: { provider: 'none' }
  };
}

function migrateData(data) {
  if (!data || typeof data !== 'object') return null;
  const out = {
    settings: Object.assign(defaultSettings(), data.settings || {}),
    games: Array.isArray(data.games) ? data.games : [],
    customPlatforms: Array.isArray(data.customPlatforms) ? data.customPlatforms : []
  };
  if (!out.settings.cloud || typeof out.settings.cloud !== 'object') out.settings.cloud = { provider: 'none' };
  return out;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'store.json');
    fsutil.ensureDir(dir);
    const loaded = fsutil.readJson(this.file);
    this.data = migrateData(loaded) || { settings: defaultSettings(), games: [], customPlatforms: [] };
  }

  save() {
    fsutil.writeJsonAtomic(this.file, this.data);
  }

  findGame(id) {
    return this.data.games.find(function (g) { return g.id === id; }) || null;
  }
}

module.exports = { Store, defaultSettings };
