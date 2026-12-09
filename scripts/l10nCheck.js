#!/usr/bin/env node
// 本地化覆盖自检:src 里每个 l10n.t 字面量都要有中文 bundle 条目;
// package.json 里每个 %key% 都要在 package.nls.json / package.nls.zh-cn.json 里,且不能有多余 key。
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const failed = [];

// 源码里的转义(\n、\` 等)还原成真实字符,才能和 bundle 的 key 对上。
function decodeLiteral(literal) {
  return literal.replace(/\\(.)/g, (_, ch) => {
    const map = { n: '\n', t: '\t', r: '\r', '`': '`', '"': '"', "'": "'", '\\': '\\' };
    return map[ch] ?? `\\${ch}`;
  });
}

const bundle = JSON.parse(fs.readFileSync(path.join(root, 'l10n', 'bundle.l10n.zh-cn.json'), 'utf8'));
const pattern = /l10n\.t\(("|')((?:\\.|(?!\1)[^\\])*)\1/g;
const literals = new Set();
for (const file of fs.readdirSync(path.join(root, 'src')).filter((name) => name.endsWith('.ts'))) {
  const src = fs.readFileSync(path.join(root, 'src', file), 'utf8');
  for (const match of src.matchAll(pattern)) {
    literals.add(decodeLiteral(match[2]));
  }
}
for (const literal of literals) {
  if (!(literal in bundle)) failed.push(`bundle 缺条目: ${literal}`);
}
for (const key of Object.keys(bundle)) {
  if (!literals.has(key)) failed.push(`bundle 多余条目: ${key}`);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const nlsEn = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.json'), 'utf8'));
const nlsZh = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.zh-cn.json'), 'utf8'));
const keys = new Set();
const walk = (value) => {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/%([A-Za-z0-9.]+)%/g)) keys.add(match[1]);
  } else if (Array.isArray(value)) {
    value.forEach(walk);
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach(walk);
  }
};
walk(pkg.contributes);
for (const key of keys) {
  if (!(key in nlsEn)) failed.push(`package.nls.json 缺条目: ${key}`);
  if (!(key in nlsZh)) failed.push(`package.nls.zh-cn.json 缺条目: ${key}`);
}
for (const key of Object.keys(nlsEn)) {
  if (!keys.has(key)) failed.push(`package.nls.json 多余条目: ${key}`);
}
for (const key of Object.keys(nlsZh)) {
  if (!keys.has(key)) failed.push(`package.nls.zh-cn.json 多余条目: ${key}`);
}

if (failed.length) {
  console.error(failed.join('\n'));
  process.exit(1);
}
console.log(`✔ 本地化覆盖(${literals.size} 条运行时字符串、${keys.size} 条清单字符串)`);
