'use strict';

// 平台分类完全由用户创建并记忆（无内置默认项），颜色按名称哈希分配
const PALETTE = ['#6c5ce7', '#0aa7a2', '#e67e22', '#e74c3c', '#2e86de', '#10ac84', '#a55eea', '#eb3b5a', '#f19066', '#38ada9'];

function hashId(s) {
  let h = 0;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

function platformInfo(id) {
  const label = String(id || '').trim() || '未分类';
  return {
    id: label,
    label: label,
    color: PALETTE[hashId(label) % PALETTE.length],
    icon: '📁'
  };
}

function listPlatforms(customPlatforms) {
  return (customPlatforms || []).map(function (id) { return platformInfo(id); });
}

// 规整用户输入：已有平台按原名返回，新平台记入 customPlatforms（记忆）
function normalizePlatform(input, customPlatforms) {
  const s = String(input || '').trim();
  if (!s) throw new Error('请选择或输入平台分类');
  const custom = customPlatforms || [];
  const hit = custom.find(function (c) { return c.toLowerCase() === s.toLowerCase(); });
  if (!hit) custom.push(s);
  return hit || s;
}

module.exports = { listPlatforms, normalizePlatform, platformInfo, PALETTE };
