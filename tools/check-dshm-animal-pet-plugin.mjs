#!/usr/bin/env node
/**
 * 门禁：dshm-animal-pet 插件是否真的能被 DSHM 原生桌宠窗用上。
 *
 * 这个插件不会进 HAP 编译，也没有 ArkTS 静态检查覆盖；写错的表现是
 * “装上了但桌面什么都不出现”，所以这里离线跑真实行为：
 *   A. 包结构：ESM、main/files 指向真实文件、声明 dsh.bundle.patch、
 *      cordis.patch.yml 的 id/name 与包名一致；
 *   B. 宿主半边：apply() 在 fake ctx 上注册 `/dsh-pet-native` 前缀；
 *   C. 静态路由：probe.html 与六张动物图 200、内容类型正确；
 *      越界/不存在的路径 404，POST 405；
 *   D. 配置：首装写 `$DSH_HOME/dsh-pet/main-config.jsonc` 且含
 *      `"display": "desktop"`；已有配置文件绝不覆盖；
 *   E. 渲染页：引用六张图 + `__DSHM_PET_BRIDGE__` + setBounds 契约。
 *
 * 用法：node tools/check-dshm-animal-pet-plugin.mjs
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PLUGIN = join(ROOT, 'dshm-animal-pet');
const MANIFEST = join(PLUGIN, 'package.json');
const HOST = join(PLUGIN, 'lib', 'index.js');
const PATCH = join(PLUGIN, 'cordis.patch.yml');
const PROBE = join(PLUGIN, 'web', 'probe.html');
const PETS = ['pet_orca', 'pet_robot', 'pet_blue_fish', 'pet_blue_orca', 'pet_amber', 'pet_ice'];

let passed = 0;
const failures = [];
function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(label);
  console.log(`  FAIL  ${label}${detail === '' ? '' : `（${detail}）`}`);
}

for (const path of [MANIFEST, HOST, PATCH, PROBE]) {
  check(`存在 ${path.replace(ROOT + '/', '')}`, existsSync(path));
}
if (!existsSync(MANIFEST) || !existsSync(HOST) || !existsSync(PATCH) || !existsSync(PROBE)) {
  console.log(`\n门禁未通过：${failures.length} 项失败`);
  process.exit(1);
}

/* ── A. 包结构 ── */
const pkg = JSON.parse(readFileSync(MANIFEST, 'utf8'));
check('type = module', pkg.type === 'module');
check('main 指向真实文件', typeof pkg.main === 'string' && existsSync(join(PLUGIN, pkg.main)));
check('声明 dsh.bundle.patch', pkg.dsh?.bundle?.patch === './cordis.patch.yml');
check('files 包含 lib/web/patch', Array.isArray(pkg.files)
  && ['lib', 'web', 'cordis.patch.yml'].every((x) => pkg.files.includes(x)));
const patchText = readFileSync(PATCH, 'utf8');
check('patch 含 id', /id:\s*dshm-animal-pet/.test(patchText));
check('patch 含 name', /name:\s*['"]dshm-animal-pet['"]/.test(patchText));

/* ── B/C/D. 宿主半边真跑 ── */
const tempRoot = mkdtempSync(join(tmpdir(), 'dshm-animal-pet-'));
process.env.DSH_HOME = tempRoot;

const mod = await import(pathToFileURL(HOST).href);
check('导出 apply', typeof mod.apply === 'function');
check('导出 name', mod.name === 'dshm-animal-pet');
check('inject 含 webServer', Array.isArray(mod.inject) && mod.inject.includes('webServer'));

let handler;
const warnings = [];
const fakeCtx = {
  logger: { info() {}, warn(message) { warnings.push(String(message)); } },
  webServer: {
    register(spec) {
      check('注册 prefix 路由', spec.kind === 'prefix' && spec.path === '/dsh-pet-native');
      handler = spec.handler;
      return () => {};
    }
  },
  effect(fn) { fn(); }
};
mod.apply(fakeCtx);
check('注册后拿到 handler', typeof handler === 'function');

const configPath = join(tempRoot, 'dsh-pet', 'main-config.jsonc');
check('首装写入配置文件', existsSync(configPath));
const configText = existsSync(configPath) ? readFileSync(configPath, 'utf8') : '';
check('配置含 display desktop', /"display"\s*:\s*"desktop"/.test(configText));

/* 已有配置不得覆盖 */
const custom = '{\n  "pets": [],\n  "display": "off"\n}\n';
writeFileSync(configPath, custom, 'utf8');
mod.apply(fakeCtx);
check('已有配置不覆盖', readFileSync(configPath, 'utf8') === custom);

function request(url, method = 'GET') {
  return new Promise((resolvePromise) => {
    let body = Buffer.alloc(0);
    const res = {
      statusCode: 0,
      headers: {},
      destroyed: false,
      writableEnded: false,
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(data) {
        if (data !== undefined) {
          body = Buffer.concat([body, Buffer.isBuffer(data) ? data : Buffer.from(String(data))]);
        }
        this.writableEnded = true;
        resolvePromise({ status: this.statusCode, headers: this.headers, body });
      }
    };
    handler({ url, method }, res);
  });
}

const probe = await request('/dsh-pet-native/probe.html?token=x&scale=1.5');
check('probe.html 200', probe.status === 200, `status=${probe.status}`);
check('probe.html 内容类型', String(probe.headers['content-type'] ?? '').startsWith('text/html'));
const probeText = probe.body.toString('utf8');
check('probe 引用桥', probeText.includes('__DSHM_PET_BRIDGE__'));
check('probe 调用 setBounds', probeText.includes('setBounds'));
for (const pet of PETS) {
  const response = await request(`/dsh-pet-native/pets/${pet}.png`);
  check(`图片 ${pet}.png 200`, response.status === 200, `status=${response.status}`);
  check(`图片 ${pet}.png 为 png`, String(response.headers['content-type'] ?? '') === 'image/png');
  check(`probe 引用 ${pet}.png`, readFileSync(PROBE, 'utf8').includes(`pets/${pet}.png`));
}
check('越界路径 404', (await request('/dsh-pet-native/../package.json')).status === 404);
check('编码越界 404', (await request('/dsh-pet-native/%2e%2e/package.json')).status === 404);
check('非本前缀 404', (await request('/other/probe.html')).status === 404);
check('缺失资源 404', (await request('/dsh-pet-native/nope.png')).status === 404);
check('POST 405', (await request('/dsh-pet-native/probe.html', 'POST')).status === 405);

/* ── E. 卸载清理：只删本插件写的配置 ── */
const cleanupRoot = mkdtempSync(join(tmpdir(), 'dshm-animal-pet-cleanup-'));
process.env.DSH_HOME = cleanupRoot;
const disposers = [];
mod.apply({
  logger: { info() {}, warn() {} },
  webServer: { register() { return () => {}; } },
  effect(fn) { disposers.push(fn()); }
});
const cleanupConfig = join(cleanupRoot, 'dsh-pet', 'main-config.jsonc');
check('卸载用例：首装写入配置', existsSync(cleanupConfig));
for (const dispose of disposers) dispose();
check('卸载时删除本插件写入的配置', !existsSync(cleanupConfig));

mkdirSync(join(cleanupRoot, 'dsh-pet'), { recursive: true });
writeFileSync(cleanupConfig, custom, 'utf8');
const disposers2 = [];
mod.apply({
  logger: { info() {}, warn() {} },
  webServer: { register() { return () => {}; } },
  effect(fn) { disposers2.push(fn()); }
});
for (const dispose of disposers2) dispose();
check('卸载时保留用户自己的配置', existsSync(cleanupConfig) && readFileSync(cleanupConfig, 'utf8') === custom);
rmSync(cleanupRoot, { recursive: true, force: true });

rmSync(tempRoot, { recursive: true, force: true });

/* ── F. DSHM 专属插件市场登记 ── */
const catalogText = readFileSync(join(ROOT, 'hostcore', 'app', 'dshm-market-policy.cjs'), 'utf8');
check('市场目录已登记插件', catalogText.includes('"name": "dshm-animal-pet"'));
check('市场安装 spec 指向独立仓库', catalogText.includes('github:sol5766/dshm-animal-pet') && !catalogText.includes('&path:'));
check('市场版本与 package.json 一致', catalogText.includes(`"version": "${pkg.version}"`));
check('随包固定清单包含插件', /PINNED_BUNDLED_PLUGINS[\s\S]*?'dshm-animal-pet'/.test(catalogText));

if (failures.length > 0) {
  console.log(`\n门禁未通过：${failures.length} 项失败 / ${passed} 项通过`);
  process.exit(1);
}
console.log(`门禁通过：${passed} 项检查全部为真（dshm-animal-pet）`);
