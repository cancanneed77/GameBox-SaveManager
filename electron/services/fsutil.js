'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

function pad(n, l) { return String(n).padStart(l || 2, '0'); }

function timestampId(date) {
  date = date || new Date();
  return 'snap-' + date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) +
    '-' + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds()) +
    '-' + pad(date.getMilliseconds(), 3);
}

function safeName(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80) || '未命名';
}

function exists(p) { try { return fs.existsSync(p); } catch (e) { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }
function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }

function statSafe(p) { try { return fs.statSync(p); } catch (e) { return null; } }

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.cpSync(src, dst, { recursive: true });
  } else {
    ensureDir(path.dirname(dst));
    fs.copyFileSync(src, dst);
  }
}

function sizeOf(p) {
  const st = statSafe(p);
  if (!st) return 0;
  if (st.isFile()) return st.size;
  let total = 0;
  try {
    const walk = function (d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const fp = path.join(d, e.name);
        if (e.isDirectory()) walk(fp);
        else if (e.isFile()) total += fs.statSync(fp).size;
      }
    };
    walk(p);
  } catch (e) { /* ignore */ }
  return total;
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n < 1024) return Math.round(n) + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return v.toFixed(v >= 100 ? 0 : (v >= 10 ? 1 : 2)) + ' ' + units[i];
}

function deleteRecursive(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {} }

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { return fallback === undefined ? null : fallback; }
}

function writeJsonAtomic(p, obj) {
  ensureDir(path.dirname(p));
  const tmp = p + '.tmp-' + crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

function readMeta(snapDir) { return readJson(path.join(snapDir, 'meta.json')); }
function writeMeta(snapDir, meta) { writeJsonAtomic(path.join(snapDir, 'meta.json'), meta); }

function countFiles(p) {
  const st = statSafe(p);
  if (!st) return 0;
  if (st.isFile()) return 1;
  let n = 0;
  try {
    const walk = function (d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const fp = path.join(d, e.name);
        if (e.isDirectory()) walk(fp);
        else if (e.isFile()) n++;
      }
    };
    walk(p);
  } catch (e) { /* ignore */ }
  return n;
}

function listFilesRecursive(p) {
  const out = [];
  const base = path.resolve(p);
  const walk = function (d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp);
      else if (e.isFile()) out.push(path.relative(base, fp));
    }
  };
  try { walk(base); } catch (e) { /* ignore */ }
  return out;
}

function moveTree(src, dst) {
  try {
    fs.renameSync(src, dst);
  } catch (e) {
    copyRecursive(src, dst);
    deleteRecursive(src);
  }
}

module.exports = {
  ensureDir, pad, timestampId, safeName, exists, isDir, isFile, statSafe,
  copyRecursive, sizeOf, formatBytes, deleteRecursive, readJson, writeJsonAtomic,
  readMeta, writeMeta, countFiles, listFilesRecursive, moveTree
};
