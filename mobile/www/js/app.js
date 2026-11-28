'use strict';

let searchText = '';
let platformFilter = '全部';

const VIEW_TITLES = { home: '游戏列表', cloud: '云盘', settings: '设置' };

function showView(name) {
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.view === name);
  });
  document.querySelectorAll('.view').forEach(function (v) {
    v.classList.toggle('active', v.id === 'view-' + name);
  });
  document.getElementById('view-title').textContent = VIEW_TITLES[name] || '';
  document.getElementById('btn-add').style.display = name === 'home' ? '' : 'none';
  if (name === 'home') renderHome();
  if (name === 'cloud') window.renderCloud();
  if (name === 'settings') window.renderSettings();
}

async function refreshAll() {
  await loadState();
  renderPlatformChips();
  renderHome();
  const footer = document.getElementById('sidebar-footer');
  footer.textContent = 'Game Box v' + state.version;
}

function renderPlatformChips() {
  const used = {};
  state.games.forEach(function (g) { used[g.platform] = true; });
  const ids = ['全部'];
  state.platforms.forEach(function (p) { if (used[p.id] && ids.indexOf(p.id) < 0) ids.push(p.id); });
  state.games.forEach(function (g) { if (ids.indexOf(g.platform) < 0) ids.push(g.platform); });
  const box = document.getElementById('platform-filter');
  box.innerHTML = ids.map(function (id) {
    return '<span class="chip' + (platformFilter === id ? ' active' : '') + '" data-chip="' + esc(id) + '">' + esc(id) + '</span>';
  }).join('');
  box.querySelectorAll('[data-chip]').forEach(function (c) {
    c.addEventListener('click', function () {
      platformFilter = c.dataset.chip;
      renderPlatformChips();
      renderHome();
    });
  });
}

function filteredGames() {
  const kw = searchText.trim().toLowerCase();
  return state.games
    .filter(function (g) {
      if (platformFilter !== '全部' && g.platform !== platformFilter) return false;
      if (!kw) return true;
      return (g.name || '').toLowerCase().indexOf(kw) >= 0 || (g.sourcePath || '').toLowerCase().indexOf(kw) >= 0;
    })
    .sort(function (a, b) { return String(b.addedAt || '').localeCompare(String(a.addedAt || '')); });
}

function renderHome() {
  const grid = document.getElementById('game-grid');
  const empty = document.getElementById('home-empty');
  const games = filteredGames();
  if (state.games.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  if (games.length === 0) {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><p class="empty-title">没有匹配的游戏</p></div>';
    return;
  }
  grid.innerHTML = games.map(cardHtml).join('');
}

function cardHtml(g) {
  const snaps = g.snapshots || [];
  const pathLine = g.sourcePath
    ? '来源：<b>' + esc(g.sourcePath) + '</b>'
    : '来源：<b style="color:var(--danger)">未设置本机存档位置</b>';
  const primaryBtn = g.sourcePath
    ? '<button class="btn primary small" data-act="backup">一键备份</button>'
    : '<button class="btn primary small" data-act="set-src">设置本机位置</button>';
  return '<div class="game-card" data-id="' + esc(g.id) + '">' +
    '<div class="card-head">' +
      '<div class="game-name">' + esc(g.name) + '</div>' +
      badgeHtml(g.platform) +
    '</div>' +
    '<div class="card-path">' + pathLine + '</div>' +
    '<div class="card-stats">' +
      '<span>快照 <b>' + snaps.length + '</b></span>' +
      '<span>最近备份 <b>' + fmtTime(g.lastBackup) + '</b></span>' +
      '<span>体积 <b>' + fmtSize(g.totalSize) + '</b></span>' +
    '</div>' +
    '<div class="card-actions">' +
      primaryBtn +
      '<button class="btn small" data-act="restore">恢复</button>' +
      '<button class="btn small" data-act="snapshots">快照</button>' +
      '<button class="btn small" data-act="upload">上传网盘</button>' +
      '<button class="btn small" data-act="more">更多</button>' +
    '</div>' +
  '</div>';
}

function findGame(id) { return state.games.find(function (g) { return g.id === id; }) || null; }

async function handleCardAction(id, act, btn) {
  const game = findGame(id);
  if (!game) return;
  try {
    if (act === 'backup') {
      btn.disabled = true;
      const r = await api('games:backup', { id: id });
      toast('已备份「' + game.name + '」，快照 ' + r.snapshot.id, 'ok');
      await loadState(); renderHome();
    } else if (act === 'restore') {
      openRestoreModal(game, null);
    } else if (act === 'snapshots') {
      openSnapshotsModal(game);
    } else if (act === 'upload') {
      if (!state.cloudConfigured) {
        toast('尚未登录网盘，请先到「云盘」页登录', 'err');
        return;
      }
      btn.disabled = true;
      const r = await api('cloud:upload', { id: id });
      toast('已上传「' + game.name + '」到网盘', 'ok');
      btn.disabled = false;
      if (document.getElementById('view-cloud').classList.contains('active')) window.renderCloud();
    } else if (act === 'more') {
      openMoreModal(game);
    } else if (act === 'set-src') {
      openChangeSourceModal(game);
    } else if (act === 'open-lib') {
      await api('games:openDir', { id: id });
    } else if (act === 'open-src') {
      await api('shell:open', { path: game.sourcePath });
    } else if (act === 'change-src') {
      openChangeSourceModal(game);
    } else if (act === 'rename') {
      openRenameModal(game);
    } else if (act === 'delete') {
      openConfirm('删除游戏', '确定删除「' + game.name + '」吗？保管目录中的快照也会一并删除（不会动游戏本身的存档文件）。', async function () {
        await api('games:delete', { id: id });
        toast('已删除「' + game.name + '」', 'ok');
        await loadState();
        renderPlatformChips(); renderHome();
      });
    }
  } catch (e) {
    if (btn) btn.disabled = false;
    toast(e.message, 'err');
  }
}

/* ---------- 恢复模态框 ---------- */
function openRestoreModal(game, presetSnapId) {
  const snaps = (game.snapshots || []).slice().reverse();
  if (!snaps.length) { toast('该游戏还没有快照', 'err'); return; }
  const rows = snaps.map(function (s) {
    const sel = (presetSnapId || snaps[0].id) === s.id;
    return '<label class="snap-item' + (sel ? ' selected' : '') + '">' +
      '<input type="radio" name="rsnap" value="' + esc(s.id) + '"' + (sel ? ' checked' : '') + '>' +
      '<div class="si-main">' +
        '<div class="si-time">' + fmtTime(s.time) + '</div>' +
        '<div class="si-meta">' + fmtSize(s.size) + ' · ' + (s.files || 0) + ' 个文件' + (s.note ? ' · ' + esc(s.note) : '') + '</div>' +
      '</div></label>';
  }).join('');
  const html =
    '<div class="modal-box">' +
      '<div class="modal-head"><h2>恢复存档 — ' + esc(game.name) + '</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label>选择要恢复的快照</label><div class="snap-list">' + rows + '</div></div>' +
        '<div class="field"><label>恢复到（默认原存档路径）</label>' +
          '<div style="display:flex;gap:8px">' +
            '<input type="text" id="restore-target" value="' + esc(game.sourcePath) + '">' +
            '<button class="btn" id="restore-browse">浏览…</button>' +
          '</div>' +
          '<div class="hint">恢复 = 把快照内容复制回该位置（覆盖同名文件）</div>' +
        '</div>' +
        '<label class="checkbox-row"><input type="checkbox" id="restore-safety"' + (state.settings.restoreSafetyBackup ? ' checked' : '') + '>恢复前先把当前存档备份到保管库（推荐）</label>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn" data-close>取消</button>' +
        '<button class="btn primary" id="restore-go">开始恢复</button>' +
      '</div>' +
    '</div>';
  openModal(html);
  document.querySelectorAll('input[name=rsnap]').forEach(function (r) {
    r.addEventListener('change', function () {
      document.querySelectorAll('.snap-item').forEach(function (n) { n.classList.remove('selected'); });
      r.closest('.snap-item').classList.add('selected');
    });
  });
  document.getElementById('restore-browse').addEventListener('click', async function () {
    const d = await api('dialog:chooseDir', { title: '选择恢复目标文件夹' });
    if (d) document.getElementById('restore-target').value = (typeof d === 'object' ? d.path : d);
  });
  document.getElementById('restore-go').addEventListener('click', async function (e) {
    const root = document.getElementById('modal-root');
    root.dataset.locked = '1';
    const btn = e.target; btn.disabled = true; btn.textContent = '恢复中…';
    try {
      const snapId = document.querySelector('input[name=rsnap]:checked').value;
      const target = document.getElementById('restore-target').value.trim();
      const safety = document.getElementById('restore-safety').checked;
      const r = await api('games:restore', { id: game.id, snapshotId: snapId, targetPath: target, safetyFirst: safety });
      await loadState(); renderHome();
      closeModal();
      toast('已恢复「' + game.name + '」到 ' + r.target, 'ok');
      if (r.safetyBackup) toast('恢复前的旧存档已安全备份', 'info');
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false; btn.textContent = '开始恢复';
      root.dataset.locked = '';
    }
  });
}

/* ---------- 快照管理 ---------- */
function openSnapshotsModal(game) {
  const snaps = (game.snapshots || []).slice().reverse();
  const rows = snaps.length ? snaps.map(function (s) {
    return '<div class="snap-item">' +
      '<div class="si-main">' +
        '<div class="si-time">' + fmtTime(s.time) + '</div>' +
        '<div class="si-meta">' + fmtSize(s.size) + ' · ' + (s.files || 0) + ' 个文件' + (s.note ? ' · ' + esc(s.note) : '') + '</div>' +
      '</div>' +
      '<button class="btn small" data-snap-restore="' + esc(s.id) + '">恢复</button>' +
      '<button class="btn small danger" data-snap-del="' + esc(s.id) + '">删除</button>' +
    '</div>';
  }).join('') : '<p class="muted">暂无快照</p>';
  const html =
    '<div class="modal-box">' +
      '<div class="modal-head"><h2>快照 — ' + esc(game.name) + '</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body"><div class="snap-list">' + rows + '</div></div>' +
      '<div class="modal-foot"><button class="btn" data-close>关闭</button></div>' +
    '</div>';
  openModal(html);
  document.querySelectorAll('[data-snap-restore]').forEach(function (b) {
    b.addEventListener('click', function () { closeModal(); openRestoreModal(game, b.dataset.snapRestore); });
  });
  document.querySelectorAll('[data-snap-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      openConfirm('删除快照', '确定删除该快照吗？', async function () {
        await api('games:deleteSnapshot', { id: game.id, snapshotId: b.dataset.snapDel });
        await loadState();
        closeModal();
        toast('快照已删除', 'ok');
        openSnapshotsModal(findGame(game.id));
      });
    });
  });
}

/* ---------- 其他小模态框 ---------- */
function openConfirm(title, msg, onOk) {
  const html =
    '<div class="modal-box" style="width:440px">' +
      '<div class="modal-head"><h2>' + esc(title) + '</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body"><p style="line-height:1.7">' + esc(msg) + '</p></div>' +
      '<div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn danger" id="confirm-ok">确定</button></div>' +
    '</div>';
  openModal(html);
  document.getElementById('confirm-ok').addEventListener('click', async function (e) {
    e.target.disabled = true;
    try { await onOk(); closeModal(); } catch (err) { toast(err.message, 'err'); closeModal(); }
  });
}

function openRenameModal(game) {
  const html =
    '<div class="modal-box" style="width:440px">' +
      '<div class="modal-head"><h2>重命名游戏</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body"><div class="field"><label>游戏名称</label><input type="text" id="rename-input" value="' + esc(game.name) + '"></div></div>' +
      '<div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="rename-ok">保存</button></div>' +
    '</div>';
  openModal(html);
  const input = document.getElementById('rename-input');
  input.focus(); input.select();
  const save = async function () {
    const v = input.value.trim();
    if (!v) { toast('名称不能为空', 'err'); return; }
    await api('games:rename', { id: game.id, name: v });
    await loadState(); renderHome(); renderPlatformChips();
    closeModal();
    toast('已重命名', 'ok');
  };
  document.getElementById('rename-ok').addEventListener('click', save);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
}

function openChangeSourceModal(game) {
  const html =
    '<div class="modal-box" style="width:460px">' +
      '<div class="modal-head"><h2>重新选择存档路径 — ' + esc(game.name) + '</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body">' +
        '<p class="muted" style="margin-bottom:14px">当前路径：<br><b style="color:var(--text)">' + esc(game.sourcePath) + '</b></p>' +
        '<div style="display:flex;gap:10px;justify-content:center">' +
          '<button class="btn" id="csrc-dir">选择文件夹</button>' +
          '<button class="btn" id="csrc-file">选择文件</button>' +
        '</div>' +
        '<div class="hint" style="text-align:center;margin-top:12px">只更新记住的路径，之后「一键备份」将使用新路径</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-close>取消</button></div>' +
    '</div>';
  openModal(html);
  const apply = async function (p) {
    const path = typeof p === 'object' ? p.path : p;
    try {
      await api('games:updateSource', { id: game.id, path: path });
      await loadState(); renderHome();
      closeModal();
      toast('已更新存档路径', 'ok');
    } catch (err) { toast(err.message, 'err'); }
  };
  document.getElementById('csrc-dir').addEventListener('click', async function () {
    const p = await api('dialog:chooseDir', { title: '选择存档文件夹' });
    if (p) apply(p);
  });
  document.getElementById('csrc-file').addEventListener('click', async function () {
    const p = await api('dialog:chooseFile');
    if (p) apply(p);
  });
}

/* ---------- 更多操作（弹窗代替下拉，避免被侧栏遮挡） ---------- */
function openMoreModal(game) {
  const html =
    '<div class="modal-box" style="width:380px">' +
      '<div class="modal-head"><h2>更多操作 — ' + esc(game.name) + '</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="modal-body" style="display:flex;flex-direction:column;gap:8px">' +
        '<button class="btn" data-more="open-lib">打开保管目录</button>' +
        '<button class="btn" data-more="open-src">打开存档位置</button>' +
        '<button class="btn" data-more="change-src">重新选择存档路径</button>' +
        '<button class="btn" data-more="rename">重命名</button>' +
        '<button class="btn danger" data-more="delete">删除游戏</button>' +
      '</div>' +
    '</div>';
  openModal(html);
  document.querySelectorAll('[data-more]').forEach(function (b) {
    b.addEventListener('click', function () {
      closeModal();
      handleCardAction(game.id, b.dataset.more, null);
    });
  });
}

/* ---------- 初始化 ---------- */
function init() {
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () { showView(b.dataset.view); });
  });
  document.getElementById('btn-add').addEventListener('click', function () { openWizard(); });
  document.getElementById('search-input').addEventListener('input', function (e) {
    searchText = e.target.value;
    renderHome();
  });
  document.getElementById('game-grid').addEventListener('click', function (e) {
    const card = e.target.closest('.game-card');
    if (!card) return;
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    handleCardAction(card.dataset.id, actEl.dataset.act, actEl);
  });
  refreshAll().catch(function (e) { toast('初始化失败：' + e.message, 'err'); });
}

window.App = { showView: showView, refreshAll: refreshAll, loadState: loadState };
window.renderHome = renderHome;

init();
