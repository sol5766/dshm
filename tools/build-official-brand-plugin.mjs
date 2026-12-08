#!/usr/bin/env node
/**
 * 构建 dsh-official-brand 的浏览器半边：把图标灌进模板，产出 `lib/client.js`。
 *
 * 【为什么要这一步】`client.js` 要以 `window.__ModuleLoader__.load({...})` 的
 * 形式被 dsh 的客户端加载器直接求值，运行期拿不到文件系统，也不能指望插件的
 * 静态资源路由一定可用。页面图标因此内联成 data URI —— 一份自足的脚本，
 * 不依赖任何一条外部 URL。
 *
 * 【为什么不写死 base64 进源码】图标是设计产物，会换。原始件放
 * `assets/icon-128.png`，base64 由本脚本生成；换图只重跑构建，不动逻辑，
 * 也不会出现"图换了但码没换"这种最难查的不一致。
 *
 * 用法：node tools/build-official-brand-plugin.mjs
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PLUGIN = join(ROOT, 'plugins-external', 'dsh-official-brand');
const TEMPLATE = join(PLUGIN, 'lib', 'client.src.js');
const OUTPUT = join(PLUGIN, 'lib', 'client.js');
const ICON = join(PLUGIN, 'assets', 'icon-128.png');
const PLACEHOLDER = '__BRAND_ICON_DATA_URI__';

for (const path of [TEMPLATE, ICON]) {
  if (!existsSync(path)) {
    console.error(`[build-official-brand] 缺文件：${path.replace(ROOT + '/', '')}`);
    process.exit(1);
  }
}

const iconBytes = readFileSync(ICON);
const iconUri = `data:image/png;base64,${iconBytes.toString('base64')}`;
const template = readFileSync(TEMPLATE, 'utf8');

if (!template.includes(PLACEHOLDER)) {
  console.error(`[build-official-brand] 模板里找不到 ${PLACEHOLDER}（模板被改过？）`);
  process.exit(1);
}
if (template.split(PLACEHOLDER).length - 1 !== 1) {
  console.error(`[build-official-brand] ${PLACEHOLDER} 出现多次，只会替换一处会导致半成品`);
  process.exit(1);
}

const bundle = template.split(PLACEHOLDER).join(iconUri);
writeFileSync(OUTPUT, bundle);

const leftovers = bundle.includes(PLACEHOLDER);
const kb = (bytes) => (bytes / 1024).toFixed(1) + 'KB';
console.log('构建 dsh-official-brand 浏览器半边');
console.log(`  ok  ：图标源件 assets/icon-128.png ${kb(iconBytes.length)}（sha256 ${createHash('sha256').update(iconBytes).digest('hex').slice(0, 16)}）`);
console.log(`  ok  ：内联 data URI ${kb(iconUri.length)}`);
console.log(`  ok  ：lib/client.js ${kb(bundle.length)}（${statSync(OUTPUT).size} 字节）`);
console.log(`  ok  ：bundle 标识 ${bundle.includes('__ModuleLoader__.load') ? 'window.__ModuleLoader__.load' : '缺失'}`);

if (leftovers) {
  console.error('  ✗ 占位符残留：产物里仍有 __BRAND_ICON_DATA_URI__');
  process.exit(1);
}
