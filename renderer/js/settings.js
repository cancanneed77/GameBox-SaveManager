'use strict';

async function renderSettings() {
  const view = document.getElementById('view-settings');
  try {
    await loadState();
    const s = state.settings;
    view.innerHTML =
      '<div class="settings-grid">' +
        '<div class="panel">' +
          '<h3>存档库位置</h3>' +
          '<p class="desc">所有保管的存档都存放在这里，按 平台/游戏 分类保存。</p>' +
          '<div class="path-row"><code>' + esc(s.libraryPath) + '</code></div>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' +
            '<button class="btn primary" id="s-lib-change">更改位置…</button>' +
            '<button class="btn" id="s-lib-open">打开文件夹</button>' +
          '</div>' +
        '</div>' +
        '<div class="panel">' +
          '<h3>备份快照</h3>' +
          '<p class="desc">每个游戏保留的快照数量，超出后自动删除最旧的快照。</p>' +
          '<div class="field">' +
            '<label>每游戏保留快照数（0 = 不限制）</label>' +
            '<input type="number" id="s-maxv" min="0" value="' + esc(String(s.maxVersions || 0)) + '">' +
          '</div>' +
          '<button class="btn primary" id="s-save-max">保存</button>' +
        '</div>' +
      '</div>';
    bindSettings(view);
  } catch (e) {
    view.innerHTML = '<div class="panel"><h3>出错了</h3><p class="desc">' + esc(e.message) + '</p></div>';
  }
}

function bindSettings(view) {
  view.querySelector('#s-lib-change').addEventListener('click', async function () {
    const p = await api('dialog:chooseDir', { title: '选择新的存档库文件夹（空文件夹）' });
    if (!p) return;
    openConfirm('更改存档库位置', '确定把现有保管文件移动到：<br><b>' + esc(p) + '</b> ？', async function () {
      const r = await api('settings:setLibrary', { path: p });
      toast('存档库已移动到 ' + r, 'ok');
      await loadState();
      renderSettings();
    });
  });
  view.querySelector('#s-lib-open').addEventListener('click', async function () {
    try { await api('shell:open', { path: state.settings.libraryPath }); }
    catch (e) { toast(e.message, 'err'); }
  });
  view.querySelector('#s-save-max').addEventListener('click', async function (e) {
    const btn = e.target;
    btn.disabled = true;
    try {
      await api('settings:set', { patch: { maxVersions: parseInt(view.querySelector('#s-maxv').value, 10) || 0 } });
      toast('已保存', 'ok');
    } catch (err) { toast(err.message, 'err'); }
    btn.disabled = false;
  });
}

window.renderSettings = renderSettings;
