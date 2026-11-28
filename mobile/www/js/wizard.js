'use strict';

let wizard = null;

function openWizard() {
  wizard = { step: 1, platform: '', sourcePath: '', sourceKind: 'dir', name: '', note: '' };
  renderWizard();
}

function guessNameFromPath(p) {
  const parts = String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/);
  let name = parts[parts.length - 1] || '';
  name = name.replace(/\.(exe|bin|dat|sav|json|xml|ini|cfg)$/i, '');
  name = name.replace(/_/g, ' ').replace(/[©®™]/g, '').trim();
  return name || '';
}

function renderWizard() {
  const titles = ['选择平台', '选择存档', '确认信息'];
  let stepBar = '';
  titles.forEach(function (t, i) {
    const n = i + 1;
    const cls = wizard.step === n ? ' active' : (wizard.step > n ? ' done' : '');
    const num = wizard.step > n ? '✓' : String(n);
    stepBar += (i > 0 ? '<div class="wstep-line"></div>' : '') +
      '<div class="wstep' + cls + '"><span class="num">' + num + '</span>' + t + '</div>';
  });

  let body = '';
  let foot = '';
  if (wizard.step === 1) {
    body = step1Html();
    foot = '<button class="btn" data-close>取消</button><button class="btn primary" id="w-next" disabled>下一步</button>';
  } else if (wizard.step === 2) {
    body = step2Html();
    foot = '<button class="btn" id="w-prev">上一步</button><button class="btn primary" id="w-next" disabled>下一步</button>';
  } else if (wizard.step === 3) {
    body = step3Html();
    foot = '<button class="btn" id="w-prev">上一步</button><button class="btn primary" id="w-confirm">确认保管</button>';
  } else {
    body = '<div style="text-align:center;padding:26px">' +
      '<p style="font-size:16px;font-weight:700;margin-bottom:6px">已加入保管库</p>' +
      '<p class="muted" style="font-size:13px">存档已<u>复制</u>到 Game Box 保管库，原文件保持原样<br>已记住存档路径，之后可以「一键备份」</p></div>';
    foot = '<button class="btn" id="w-again">继续加入存档</button><button class="btn primary" id="w-done">完成</button>';
  }

  const html =
    '<div class="modal-box">' +
      '<div class="modal-head"><h2>加入存档</h2><button class="modal-close" data-close>✕</button></div>' +
      '<div class="wizard-steps">' + stepBar + '</div>' +
      '<div class="modal-body">' + body + '</div>' +
      '<div class="modal-foot">' + foot + '</div>' +
    '</div>';
  openModal(html);

  if (wizard.step === 1) bindStep1();
  else if (wizard.step === 2) bindStep2();
  else if (wizard.step === 3) bindStep3();
  else {
    document.getElementById('w-done').addEventListener('click', function () { closeModal(); App.refreshAll(); });
    document.getElementById('w-again').addEventListener('click', function () {
      wizard = { step: 1, platform: '', sourcePath: '', sourceKind: 'dir', name: '', note: '' };
      renderWizard();
    });
  }
}

function step1Html() {
  const myPlatforms = state.customPlatforms || [];
  let grid = '';
  if (myPlatforms.length) {
    grid = '<div class="platform-grid">' + myPlatforms.map(function (id) {
      const sel = wizard.platform === id;
      return '<div class="platform-opt' + (sel ? ' selected' : '') + '" data-pid="' + esc(id) + '">' +
        esc(id) + '</div>';
    }).join('') + '</div>';
  } else {
    grid = '<p class="muted" style="margin-bottom:12px">还没有平台分类，请在下方输入并创建第一个（会记住，之后直接点选）</p>';
  }
  return grid +
    '<div class="custom-platform-row">' +
      '<input type="text" id="w-custom" placeholder="输入平台名，如：Steam、PPSSPP、Switch模拟器">' +
      '<button class="btn primary" id="w-custom-use">创建并选择</button>' +
    '</div>';
}

function bindStep1() {
  const next = document.getElementById('w-next');
  document.querySelectorAll('.platform-opt').forEach(function (o) {
    o.addEventListener('click', function () {
      wizard.platform = o.dataset.pid;
      document.querySelectorAll('.platform-opt').forEach(function (x) { x.classList.remove('selected'); });
      o.classList.add('selected');
      next.disabled = false;
    });
  });
  document.getElementById('w-custom-use').addEventListener('click', function () {
    const v = document.getElementById('w-custom').value.trim();
    if (!v) { toast('请输入平台名', 'err'); return; }
    wizard.platform = v;
    next.disabled = false;
  });
  document.getElementById('w-custom').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') document.getElementById('w-custom-use').click();
  });
  next.addEventListener('click', function () {
    wizard.step = 2;
    renderWizard();
  });
}

function step2Html() {
  const picked = wizard.sourcePath
    ? '<div class="source-pick-box">' +
        '<div class="picked-path">' + esc(wizard.sourcePath) + '</div>' +
        '<div class="muted" style="font-size:12.5px">（' + (wizard.sourceKind === 'dir' ? '文件夹' : '文件') + '）</div>' +
        '<button class="btn" id="w2-redo">重新选择</button>' +
      '</div>'
    : '<div class="source-pick-box">' +
        '<p class="muted">选择游戏存档的文件或文件夹（软件只复制保管，不移动原文件）</p>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">' +
          '<button class="btn primary" id="w2-dir">选择文件夹</button>' +
          '<button class="btn" id="w2-file">选择文件</button>' +
          '<button class="btn" id="w2-path">手动输入路径</button>' +
        '</div>' +
        '<div id="w2-path-row" class="hidden" style="width:100%">' +
          '<div class="field"><input type="text" id="w2-path-input" placeholder="/storage/emulated/0/PSP/SAVEDATA"></div>' +
          '<button class="btn primary" id="w2-path-ok">使用此路径</button>' +
        '</div>' +
        '<p class="hint" style="text-align:left">安卓常见存档位置：<br>' +
          'PPSSPP 外置目录：/storage/emulated/0/PSP/SAVEDATA<br>' +
          'PPSSPP 应用目录（需先授予所有文件访问权限）：/storage/emulated/0/Android/data/org.ppsspp.ppsspp/files/PSP/SAVEDATA<br>' +
          '其他应用私有目录同理，或在设置页授权后手动输入</p>' +
      '</div>';
  return picked;
}

function bindStep2() {
  const next = document.getElementById('w-next');
  function updateNext() { next.disabled = !wizard.sourcePath; }
  updateNext();

  const applyPick = function (p, fallbackKind) {
    if (!p) return;
    if (typeof p === 'object') {
      wizard.sourcePath = p.path;
      wizard.sourceKind = p.kind || fallbackKind;
      wizard.name = p.name || '';
    } else {
      wizard.sourcePath = p;
      wizard.sourceKind = fallbackKind;
      wizard.name = guessNameFromPath(p);
    }
    renderWizard();
  };
  const pickDir = async function () {
    applyPick(await api('dialog:chooseDir', { title: '选择存档文件夹' }), 'dir');
  };
  const pickFile = async function () {
    applyPick(await api('dialog:chooseFile'), 'file');
  };
  const dirBtn = document.getElementById('w2-dir');
  if (dirBtn) dirBtn.addEventListener('click', pickDir);
  const fileBtn = document.getElementById('w2-file');
  if (fileBtn) fileBtn.addEventListener('click', pickFile);
  const pathBtn = document.getElementById('w2-path');
  if (pathBtn) pathBtn.addEventListener('click', function () {
    document.getElementById('w2-path-row').classList.toggle('hidden');
  });
  const pathOk = document.getElementById('w2-path-ok');
  if (pathOk) pathOk.addEventListener('click', function () {
    const v = document.getElementById('w2-path-input').value.trim();
    if (!v) { toast('请输入路径', 'err'); return; }
    wizard.sourcePath = v;
    wizard.sourceKind = 'dir';
    wizard.name = guessNameFromPath(v);
    renderWizard();
  });
  const redo = document.getElementById('w2-redo');
  if (redo) redo.addEventListener('click', function () {
    wizard.sourcePath = '';
    renderWizard();
  });

  document.getElementById('w-prev').addEventListener('click', function () {
    wizard.step = 1;
    renderWizard();
  });
  next.addEventListener('click', function () {
    wizard.step = 3;
    renderWizard();
  });
}

function step3Html() {
  return '<div class="field"><label>平台</label><div>' + badgeHtml(wizard.platform) + '</div></div>' +
    '<div class="field"><label>游戏名称</label>' +
      '<input type="text" id="w-name" value="' + esc(wizard.name) + '" placeholder="游戏名称">' +
      '<div class="hint">自动从路径取的名字，可以修改</div></div>' +
    '<div class="field"><label>存档来源</label>' +
      '<div class="path-row"><code>' + esc(wizard.sourcePath) + '</code></div>' +
      '<div class="hint">确定后会把该位置<u>复制</u>一份到保管库（不移动原文件），并记住此路径用于一键备份</div></div>' +
    '<div class="field"><label>备注（可选）</label><input type="text" id="w-note" placeholder="如：二周目通关前"></div>';
}

function bindStep3() {
  document.getElementById('w-prev').addEventListener('click', function () {
    wizard.step = 2;
    renderWizard();
  });
  const confirm = document.getElementById('w-confirm');
  confirm.addEventListener('click', async function () {
    const name = document.getElementById('w-name').value.trim();
    if (!name) { toast('请填写游戏名称', 'err'); return; }
    if (!wizard.sourcePath) { toast('请选择存档', 'err'); return; }
    const root = document.getElementById('modal-root');
    root.dataset.locked = '1';
    confirm.disabled = true;
    confirm.textContent = '复制中…';
    try {
      await api('games:add', {
        platform: wizard.platform || '未分类',
        name: name,
        sourcePath: wizard.sourcePath,
        sourceKind: wizard.sourceKind,
        note: document.getElementById('w-note').value.trim()
      });
      await App.loadState();
      window.renderHome();
      wizard.step = 4;
      renderWizard();
    } catch (e) {
      toast(e.message, 'err');
      confirm.disabled = false;
      confirm.textContent = '确认保管';
      root.dataset.locked = '';
    }
  });
}

window.openWizard = openWizard;
