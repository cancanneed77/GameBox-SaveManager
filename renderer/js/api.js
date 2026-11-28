'use strict';

async function api(channel, payload) {
  const res = await window.gamebox.call(channel, payload || {});
  if (!res || !res.ok) throw new Error((res && res.error) || '未知错误');
  return res.data;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    const m = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return m[c];
  });
}

function fmtSize(n) {
  n = Number(n) || 0;
  if (n < 1024) return Math.round(n) + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return v.toFixed(v >= 100 ? 0 : (v >= 10 ? 1 : 2)) + ' ' + units[i];
}

function fmtTime(t) {
  if (!t) return '—';
  const d = new Date(t);
  if (isNaN(d.getTime())) return String(t);
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function toast(msg, kind) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || 'info');
  el.innerHTML = esc(msg);
  root.appendChild(el);
  setTimeout(function () {
    el.style.opacity = '0';
    el.style.transition = 'opacity .3s';
    setTimeout(function () { el.remove(); }, 350);
  }, 3800);
}

function openModal(html) {
  const root = document.getElementById('modal-root');
  root.innerHTML = html;
  root.classList.remove('hidden');
  const close = root.querySelector('[data-close]');
  if (close) close.addEventListener('click', closeModal);
  return root;
}

function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden');
  root.innerHTML = '';
}

document.addEventListener('click', function (e) {
  const root = document.getElementById('modal-root');
  if (!root || root.classList.contains('hidden')) return;
  if (e.target === root) closeModal();
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    const root = document.getElementById('modal-root');
    if (root && !root.classList.contains('hidden') && root.dataset.locked !== '1') closeModal();
  }
});

let state = {
  version: '1.0.0',
  settings: { cloud: { provider: 'none' } },
  games: [],
  platforms: [],
  customPlatforms: [],
  cloudConfigured: false,
  cloudProvider: 'none'
};

async function loadState() {
  state = await api('state:get');
  return state;
}

function platformInfo(id) {
  const hit = state.platforms.find(function (p) { return p.id === id; });
  return hit || { id: id, label: id };
}

function badgeHtml(platformId) {
  const p = platformInfo(platformId);
  return '<span class="badge">' + esc(p.label) + '</span>';
}
