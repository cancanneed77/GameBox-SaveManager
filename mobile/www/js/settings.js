'use strict';

async function renderSettings() {
  const view = document.getElementById('view-settings');
  try {
    await loadState();
    const s = state.settings;
    const isAndroid = !!state.android;
    let allFilesPanel = '';
    if (isAndroid) {
      let af = false;
      try { const r = await api('android:hasAllFiles'); af = r.value; } catch (e) { /* ignore */ }
      allFilesPanel =
        '<div class="panel">' +
          '<h3>存储权限</h3>' +
          '<p class="desc">授予「所有文件访问」后可直接访问 /storage/emulated/0 下任意目录（如 PPSSPP 的应用数据目录）。未授权时也可通过系统选择器选取文件与文件夹。</p>' +
          '<div class="cloud-status"><span class="dot ' + (af ? 'ok' : 'bad') + '"></span>' + (af ? '已授予' : '未授予') + '</div>' +
          '<div style="margin-top:10px"><button class="btn primary" id="s-allfiles">' + (af ? '重新打开系统设置页' : '去授权') + '</button></div>' +
        '</div>';
    }
    view.innerHTML =
      '<div class="settings-grid">' +
        '<div class="panel">' +
          '<h3>存档库位置</h3>' +
          '<p class="desc">' + (isAndroid ? '安卓版保管库固定为应用私有目录：' : '所有保管的存档都存放在这里，按 平台/游戏 分类保存。') + '</p>' +
          '<div class="path-row"><code>' + esc(s.libraryPath) + '</code></div>' +
          (isAndroid
            ? '<div class="hint" style="margin-top:10px">注意：卸载应用会清除私有目录中的保管文件，请定期用坚果云备份。</div>'
            : '<div style="display:flex;gap:8px;margin-top:12px">' +
                '<button class="btn primary" id="s-lib-change">更改位置…</button>' +
                '<button class="btn" id="s-lib-open">打开文件夹</button>' +
              '</div>') +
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
        allFilesPanel +
      '</div>';
    bindSettings(view);
  } catch (e) {
    view.innerHTML = '<div class="panel"><h3>出错了</h3><p class="desc">' + esc(e.message) + '</p></div>';
  }
}

function bindSettings(view) {
  const libChange = view.querySelector('#s-lib-change');
  if (libChange) libChange.addEventListener('click', async function () {
    const p = await api('dialog:chooseDir', { title: '选择新的存档库文件夹（空文件夹）' });
    if (!p) return;
    const path = typeof p === 'object' ? p.path : p;
    openConfirm('更改存档库位置', '确定把现有保管文件移动到：<br><b>' + esc(path) + '</b> ？', async function () {
      const r = await api('settings:setLibrary', { path: path });
      toast('存档库已移动到 ' + r, 'ok');
      await loadState();
      renderSettings();
    });
  });
  const libOpen = view.querySelector('#s-lib-open');
  if (libOpen) libOpen.addEventListener('click', async function () {
    try { await api('shell:open', { path: state.settings.libraryPath }); }
    catch (e) { toast(e.message, 'err'); }
  });
  const afBtn = view.querySelector('#s-allfiles');
  if (afBtn) afBtn.addEventListener('click', async function () {
    try {
      const r = await api('android:requestAllFiles');
      if (r.granted) toast('已授予所有文件访问权限', 'ok');
      else toast('请在弹出的系统设置页中开启「所有文件访问」，然后返回本页刷新', 'info');
    } catch (e) { toast(e.message, 'err'); }
    renderSettings();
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
