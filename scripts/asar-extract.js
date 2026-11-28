'use strict';
// 极简 asar 解包器：直接搜索 JSON 头定位
const fs = require('fs');
const path = require('path');

const asarFile = process.argv[2];
const outDir = process.argv[3];
if (!asarFile || !outDir) { console.error('usage'); process.exit(1); }

const buf = fs.readFileSync(asarFile);
const marker = Buffer.from('{"files"');
let idx = buf.indexOf(marker);
if (idx < 0) { console.error('未找到 JSON 头'); process.exit(1); }
const jsonLen = buf.readUInt32LE(idx - 4);
const jsonStr = buf.toString('utf8', idx, idx + jsonLen);
let header;
try {
  header = JSON.parse(jsonStr);
} catch (e) {
  console.error('JSON 解析失败: ' + e.message + '（尝试偏移 -8 再试）');
  idx = idx - 8;
  const len2 = buf.readUInt32LE(idx - 4);
  header = JSON.parse(buf.toString('utf8', idx, idx + len2));
}
const dataStart = 8 + buf.readUInt32LE(4);

let count = 0;
function walk(node, rel) {
  const files = node.files || {};
  for (const name of Object.keys(files)) {
    const entry = files[name];
    const childRel = rel ? rel + '/' + name : name;
    if (entry.files) {
      walk(entry, childRel);
    } else {
      const abs = dataStart + Number(entry.offset);
      const size = Number(entry.size);
      const outPath = path.join(outDir, childRel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, buf.subarray(abs, abs + size));
      count++;
    }
  }
}
walk(header, '');
console.log('EXTRACTED ' + count + ' files');
