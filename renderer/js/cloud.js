'use strict';

let cloudLogs = [];

function cloudLog(msg) {
  cloudLogs.unshift(fmtTime(new Date().toISOString()) + '  ' + msg);
  if (cloudLogs.length > 200) cloudLogs.pop();
  const box = document.getElementById('cloud-log');
  if (box) box.textContent = cloudLogs.join('\n');
}

async function renderCloud() {
  const view = document.getElementById('view-cloud');
  try {
    await loadState();
    if (!state.cloudConfigured) {
      view.innerHTML = connectHtml();
      bindConnect(view);
      return;
    }
    let st;
    try {
      st = await api('cloud:syncState');
    } catch (e) {
      view.innerHTML = errHtml('无法连接网盘：' + e.message);
      return;
    }
    view.innerHTML = statusHtml(st);
    bindStatus(view, st);
  } catch (e) {
    view.innerHTML = errHtml(e.message);
  }
}

function errHtml(msg) {
  return '<div class="panel"><h3>出错了</h3><p class="desc">' + esc(msg) + '</p>' +
    '<button class="btn" id="retry-btn">重试</button></div>';
}

function providerName(id) {
  if (id === 'webdav') return '坚果云';
  return id || '';
}

function connectHtml() {
  return '<div class="panel"><h3>连接坚果云</h3>' +
    '<p class="desc" style="border:1px solid var(--border);border-radius:8px;padding:12px"><b>如何获取「应用密码」（只需一次）：</b><br>' +
    '1. 打开坚果云网页版（www.jianguoyun.com）并登录<br>' +
    '2. 右上角头像 → 账户信息 → 安全选项<br>' +
    '3. 在「第三方应用管理」里点「添加应用」，生成一个应用密码<br>' +
    '4. 把邮箱账号和这个应用密码填到下方</p>' +
    '<div class="field"><label>服务器地址</label><input type="text" id="wd-url" value="https://dav.jianguoyun.com/dav/"></div>' +
    '<div class="field"><label>账号（坚果云注册邮箱）</label><input type="text" id="wd-user"></div>' +
    '<div class="field"><label>应用密码</label><input type="password" id="wd-pass"></div>' +
    '<button class="btn primary" id="c-connect">连接</button>' +
  '</div>';
}

function bindConnect(view) {
  const retry = view.querySelector('#retry-btn');
  if (retry) retry.addEventListener('click', function () { renderCloud(); });
  const btn = view.querySelector('#c-connect');
  if (!btn) return;
  btn.addEventListener('click', async function (e) {
    btn.disabled = true;
    btn.textContent = '连接中…';
    try {
      await api('cloud:webdavConnect', {
        url: view.querySelector('#wd-url').value,
        username: view.querySelector('#wd-user').value,
        password: view.querySelector('#wd-pass').value
      });
      toast('坚果云连接成功', 'ok');
      await loadState();
      renderCloud();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.textContent = '连接';
    }
  });
}

/* ---------- 已连接视图 ---------- */
const STATE_LABELS = {
  localOnly: '仅本地',
  remoteOnly: '仅云端',
  same: '已同步',
  localNewer: '本地较新',
  remoteNewer: '云端较新'
};

function statusHtml(st) {
  const c = state.settings.cloud || {};
  const items = st.items || [];
  const rows = items.length
    ? items.map(rowHtml).join('')
    : '<tr><td colspan="5" class="muted" style="text-align:center;padding:26px">两端都没有存档，先在主页「加入存档」再上传</td></tr>';
  return '<div class="panel">' +
      '<h3><span class="dot ok"></span> ' + esc(providerName(c.provider)) + ' 已连接</h3>' +
      '<div class="cloud-status">' +
        '<span class="muted">' + esc(c.url || '') + '</span>' +
        '<span class="muted">云端清单更新：' + fmtTime(st.updatedAt) + '</span>' +
        '<span style="flex:1"></span>' +
        '<button class="btn small" id="x-refresh">刷新</button>' +
        '<button class="btn small accent2" id="x-export">一键导出全部</button>' +
        '<button class="btn small primary" id="x-import">一键导入全部</button>' +
        '<button class="btn small danger" id="x-disc">断开连接</button>' +
      '</div>' +
    '</div>' +
    '<div class="panel">' +
      '<h3>同步状态</h3>' +
      '<table class="sync-table"><thead><tr>' +
        '<th>游戏</th><th>本地</th><th>云端</th><th>状态</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
    '</div>' +
    '<div class="panel"><h3>传输记录</h3><div class="log-box" id="cloud-log">' + esc(cloudLogs.join('\n') || '暂无记录') + '</div></div>';
}

function rowHtml(it) {
  const canUp = it.state === 'localOnly' || it.state === 'localNewer';
  const canDown = it.state === 'remoteOnly' || it.state === 'remoteNewer';
  let ops = '<span class="muted">—</span>';
  if (canUp && it.gameId) ops = '<button class="btn small accent2" data-op="up" data-id="' + esc(it.gameId) + '">上传</button>';
  if (canDown && it.entry) ops += '<button class="btn small primary" data-op="down" data-entry="' + esc(JSON.stringify(it.entry)) + '">下载</button>';
  if (it.state === 'same' && it.gameId) ops = '<button class="btn small" data-op="reup" data-id="' + esc(it.gameId) + '">重新上传</button>';
  return '<tr>' +
    '<td>' + badgeHtml(it.platform) + ' <b>' + esc(it.name) + '</b></td>' +
    '<td class="muted">' + fmtTime(it.localTime) + '<br>' + fmtSize(it.localSize) + '</td>' +
    '<td class="muted">' + fmtTime(it.remoteTime) + '<br>' + fmtSize(it.remoteSize) + '</td>' +
    '<td><span class="state-badge">' + esc(STATE_LABELS[it.state] || it.state) + '</span></td>' +
    '<td>' + ops + '</td></tr>';
}

function bindStatus(view, st) {
  view.querySelector('#x-refresh').addEventListener('click', function () { renderCloud(); });
  view.querySelector('#x-export').addEventListener('click', async function (e) {
    const btn = e.target; btn.disabled = true; btn.textContent = '导出中…';
    try {
      const r = await api('cloud:exportAll');
      cloudLog('一键导出：上传 ' + r.uploaded.length + ' 个，跳过 ' + r.skipped.length + ' 个' + (r.errors.length ? '，失败 ' + r.errors.length + ' 个' : ''));
      r.errors.forEach(function (x) { cloudLog('  ✗ ' + x); });
      toast('导出完成：上传 ' + r.uploaded.length + ' 个' + (r.errors.length ? '，失败 ' + r.errors.length + ' 个' : ''), r.errors.length ? 'err' : 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
    renderCloud();
  });
  view.querySelector('#x-import').addEventListener('click', async function (e) {
    const btn = e.target; btn.disabled = true; btn.textContent = '导入中…';
    try {
      const r = await api('cloud:importAll');
      cloudLog('一键导入：下载 ' + r.downloaded.length + ' 个，跳过 ' + r.skipped.length + ' 个' + (r.errors.length ? '，失败 ' + r.errors.length + ' 个' : ''));
      r.errors.forEach(function (x) { cloudLog('  ✗ ' + x); });
      toast('导入完成：下载 ' + r.downloaded.length + ' 个' + (r.errors.length ? '，失败 ' + r.errors.length + ' 个' : ''), r.errors.length ? 'err' : 'ok');
      await App.refreshAll();
    } catch (err) {
      toast(err.message, 'err');
    }
    renderCloud();
  });
  view.querySelector('#x-disc').addEventListener('click', function () {
    openConfirm('断开坚果云', '断开后可在任何时候重新连接，网盘里的 GameBox 存档不会被删除。', async function () {
      await api('cloud:disconnect');
      await loadState();
      closeModal();
      toast('已断开连接', 'info');
      renderCloud();
    });
  });
  view.querySelectorAll('[data-op=up], [data-op=reup]').forEach(function (b) {
    b.addEventListener('click', async function (e) {
      const btn = e.target;
      btn.disabled = true;
      try {
        const r = await api('cloud:upload', { id: btn.dataset.id });
        cloudLog('已上传「' + r.entry.game + '」(' + r.entry.platform + ')');
        toast('已上传「' + r.entry.game + '」', 'ok');
      } catch (err) { toast(err.message, 'err'); }
      renderCloud();
    });
  });
  view.querySelectorAll('[data-op=down]').forEach(function (b) {
    b.addEventListener('click', async function (e) {
      const btn = e.target;
      btn.disabled = true;
      try {
        const entry = JSON.parse(btn.dataset.entry);
        const r = await api('cloud:download', { entry: entry });
        cloudLog('已下载「' + r.game.name + '」(' + r.game.platform + ') 到本地保管库');
        toast('已下载「' + r.game.name + '」到本地', 'ok');
        await App.refreshAll();
      } catch (err) { toast(err.message, 'err'); }
      renderCloud();
    });
  });
}

window.renderCloud = renderCloud;
