#!/usr/bin/env node
/*
 * R28-2 宿主 client 清单只读 RPC（`dshmSurface/manifest`，M2 主机侧）门禁（2026-12-18）。
 *
 * 判什么：
 *   1. 插件形态：`hostcore/plugins/dshm-surface-manifest` 必须是纯宿主 ESM 插件，
 *      `extends TypertRemoteService` + `super(ctx, "dshmSurface")` + 无参 `async manifest()`，
 *      原型写入与 `@Remote()` 同形的 SRC 方法描述符；只 import `@deepseek-ai/dsh-typert-protocol`，
 *      不读文件/不联网/不读 env/无定时器。
 *   2. 核心配方登记：`tools/pack-core.mjs` 的 `DSHM_PLUGIN_PACKAGES` 含该项，且
 *      `hostcore/profile/ondevice/cordis.patch.yml` 有 `insert` 行让 Loader 装载。
 *   3. 输出最小元数据：返回值白名单键 + 黑名单子串，绝不带 url / bundle 路径 / 源码 / 用户数据 /
 *      密钥 / 凭据 / principal；`buildManifest` 只从 `graphFor(undefined)`（owner 视角）读。
 *   4. 第三方判定：只按**实际 entries** 过滤 stock `@deepseek-ai/dsh-*`、DSHM 自带
 *      `@deepseek-ai/dshm-*` 与随包内置 `ds-harness-remote`；其余（如 `dsh-cost-meter`）计入
 *      `hasThirdPartyClient` 并逐项标 `thirdParty:true`；只宿主半边/未启用不在 entries 里。
 *   5. 可执行验证（真实 Cordis + TypertRegistry + RemoteAccessService + TypertGatewayService）：
 *      owner `invokeRpc("dshmSurface/manifest", {args:{}})` 成功且返回期望载荷；非 owner 被
 *      `remote-access/denied` 拒绝；多余 args 被 `gateway/arguments-invalid` 拒绝；每次调用现读
 *      graph（换 rev 立即反映）；clientModules 缺席/图形异常时返回 `ok:false` 不抛。
 *
 * 用法：
 *   node tools/check-surface-manifest-rpc-r28.mjs            # 校验当前工作树
 *   node tools/check-surface-manifest-rpc-r28.mjs --self-test # 追加变异体判红（缺 RPC / 暴露凭据 /
 *                                                             #   错误 thirdParty 过滤 / 未登记核心配方）
 *
 * 本门禁不修改任何现有 gate 与 gates.yml；`--self-test` 只在系统临时目录里做变异舞台，
 * 不碰仓库与核心树。核心树缺失时静态项仍判，但可执行项判红（读不到真实网关 SRC 路径）。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pluginIndex: path.join(ROOT, 'hostcore', 'plugins', 'dshm-surface-manifest', 'lib', 'index.js'),
  pluginPkg: path.join(ROOT, 'hostcore', 'plugins', 'dshm-surface-manifest', 'package.json'),
  packCore: path.join(ROOT, 'tools', 'pack-core.mjs'),
  profile: path.join(ROOT, 'hostcore', 'profile', 'ondevice', 'cordis.patch.yml')
};
const EXPECTED_NAME = '@deepseek-ai/dshm-surface-manifest';
const EXPECTED_DIR = 'dshm-surface-manifest';
const EXPECTED_SERVICE_KEY = 'dshmSurface';
const EXPECTED_ENDPOINT = 'dshmSurface/manifest';

const read = (file) => fs.readFileSync(file, 'utf8');
const sourceOf = () => ({
  pluginIndex: read(FILES.pluginIndex),
  pluginPkg: read(FILES.pluginPkg),
  packCore: read(FILES.packCore),
  profile: read(FILES.profile)
});

/** 找到带 `@deepseek-ai/dsh-typert-protocol` 的核心树 node_modules（或 env 指定）。 */
function locateCoreNodeModules() {
  const hasCore = (dir) => fs.existsSync(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh-typert-protocol', 'package.json'));
  const env = process.env.DSHM_CORE_STAGE;
  if (env) {
    for (const candidate of [path.resolve(env), path.join(path.resolve(env), '..', '..')]) {
      if (hasCore(candidate)) return path.join(candidate, 'node_modules');
      if (path.basename(candidate) === 'node_modules' && fs.existsSync(path.join(candidate, '@deepseek-ai', 'dsh-typert-protocol', 'package.json'))) return candidate;
    }
  }
  const work = path.join(ROOT, 'dist', 'core', 'work');
  if (!fs.existsSync(work)) return undefined;
  const stages = fs.readdirSync(work).filter((name) => name.startsWith('dsh-core-')).sort().reverse();
  for (const stage of stages) {
    const dir = path.join(work, stage);
    if (hasCore(dir)) return path.join(dir, 'node_modules');
  }
  return undefined;
}

/** 取最短的注释剥离版本（够用于静态关键字检查；不追求完整词法）。 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 静态判定：返回问题列表（空 = 通过）。 */
function judgeStatic(src) {
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); };

  // ── 1. package.json ────────────────────────────────────────────────────────
  let pkg;
  try {
    pkg = JSON.parse(src.pluginPkg);
  } catch {
    problems.push('package.json 不是合法 JSON');
    return problems;
  }
  need(pkg.name === EXPECTED_NAME, `package.json name 必须是 ${EXPECTED_NAME}`);
  need(pkg.private === true, 'package.json 必须 private:true');
  need(pkg.type === 'module', 'package.json 必须 type:"module"（ESM，避免 exports.apply 静默失败）');
  need(pkg.main === 'lib/index.js', 'package.json main 必须是 lib/index.js');
  need(pkg.exports?.['.']?.default === './lib/index.js', 'package.json exports["."].default 必须是 ./lib/index.js');
  need(Array.isArray(pkg.files) && pkg.files.includes('lib/index.js'), 'package.json files 必须含 lib/index.js');
  need(typeof pkg.peerDependencies?.['@deepseek-ai/dsh-typert-protocol'] === 'string',
    'package.json peerDependencies 必须声明 @deepseek-ai/dsh-typert-protocol');
  need(!('dsh' in pkg), '本插件是纯宿主插件，不得声明 dsh.client（不得产生客户端条目）');

  // ── 2. 插件源码形态 ────────────────────────────────────────────────────────
  const code = stripComments(src.pluginIndex);
  const imports = [...code.matchAll(/^\s*import\s+[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  need(imports.length === 1 && imports[0] === '@deepseek-ai/dsh-typert-protocol',
    `插件只能 import @deepseek-ai/dsh-typert-protocol（实际：${JSON.stringify(imports)}）`);
  need(/import\s*\{[^}]*\bTypertRemoteService\b[^}]*\}\s*from\s*["']@deepseek-ai\/dsh-typert-protocol["']/.test(code),
    '必须从 @deepseek-ai/dsh-typert-protocol 导入 TypertRemoteService');
  need(/class\s+SurfaceManifestGateway\s+extends\s+TypertRemoteService\b/.test(code),
    'SurfaceManifestGateway 必须 extends TypertRemoteService');
  need(new RegExp(`const\\s+SERVICE_KEY\\s*=\\s*["']${EXPECTED_SERVICE_KEY}["']`).test(code),
    `SERVICE_KEY 必须是 "${EXPECTED_SERVICE_KEY}"（命名空间 ${EXPECTED_SERVICE_KEY}/manifest）`);
  need(/super\s*\(\s*ctx\s*,\s*SERVICE_KEY\s*\)/.test(code), '构造必须 super(ctx, SERVICE_KEY)');
  need(/async\s+manifest\s*\(\s*\)\s*\{/.test(code),
    '必须有无参 async manifest() 方法（SRC 网关按形参表解析，禁止默认值/解构/rest）');
  need(/const\s+REMOTE_METHOD_DESCRIPTOR\s*=\s*["']@deepseek-ai\/dsh-typert-protocol\/remote-methods["']/.test(code),
    '必须写入 @deepseek-ai/dsh-typert-protocol/remote-methods 描述符键');
  need(/Object\.defineProperty\s*\(\s*SurfaceManifestGateway\.prototype\s*,\s*REMOTE_METHOD_DESCRIPTOR/.test(code),
    '必须在 SurfaceManifestGateway.prototype 上 defineProperty SRC 描述符');
  need(/version:\s*1/.test(code) && /method:\s*["']manifest["']/.test(code) && /kind:\s*["']direct["']/.test(code),
    'SRC 描述符必须为 version:1 / method:"manifest" / invocation:{kind:"direct"}');
  need(/graphFor\s*\(\s*undefined\s*\)/.test(code),
    '必须调用 graphFor(undefined) 取 owner 视角图（不得接调用方 principal）');
  need(/this\.ctx\.get\(\s*["']clientModules["']\s*\)/.test(code),
    '每次调用必须现读 this.ctx.get("clientModules")');
  need(/export\s+default\s+SurfaceManifestGateway\s*;/.test(code),
    '必须 export default SurfaceManifestGateway（Cordis Loader 类插件）');

  // 副作用/凭据/全链路禁用项（去注释后查）
  for (const [pattern, label] of [
    [/\bprocess\s*\.\s*env\b/, '读取 process.env'],
    [/\b(?:readFileSync|readFile|writeFileSync|writeFile|createReadStream|createWriteStream)\b/, '文件读写'],
    [/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/, '网络访问'],
    [/\b(?:setTimeout|setInterval|setImmediate)\s*\(/, '定时器（应纯现读、无常驻任务）'],
    [/\bchild_process\b/, '子进程'],
    [/\bdocument\b|\bquerySelector\b/, 'DOM 读取']
  ]) {
    need(!pattern.test(code), `插件源码不得含：${label}`);
  }
  // 返回对象字面量不得出现敏感/路径字段名
  const forbiddenField = /\b(?:url|clientPath|manifestPath|sourceMap|sourceMapUrl|bundlePath|token|secret|password|cookie|authorization|credentials?|apiKey|api_key|headers|principal|content|contents)\s*:/i;
  const forbiddenHit = code.match(forbiddenField);
  need(forbiddenHit === null, `插件源码返回/对象字面量不得含敏感或路径字段：${forbiddenHit?.[0] ?? ''}`);

  // ── 3. 第三方判定常量（行为由 judgeBehavioral 复验） ─────────────────────────
  need(/const\s+STOCK_CLIENT_PREFIX\s*=\s*["']@deepseek-ai\/dsh-["']/.test(code),
    'STOCK_CLIENT_PREFIX 必须是 "@deepseek-ai/dsh-"');
  need(/const\s+DSHM_CLIENT_PREFIX\s*=\s*["']@deepseek-ai\/dshm-["']/.test(code),
    'DSHM_CLIENT_PREFIX 必须是 "@deepseek-ai/dshm-"');
  need(/BUNDLED_CLIENT_IDS\s*=\s*Object\.freeze\(\s*new\s+Set\(\s*\[\s*["']ds-harness-remote["']\s*\]\s*\)\s*\)/.test(code),
    'BUNDLED_CLIENT_IDS 必须且只含随包内置的 ds-harness-remote');

  // ── 4. 核心配方 / profile 登记 ─────────────────────────────────────────────
  const listBlock = src.packCore.match(/const DSHM_PLUGIN_PACKAGES = \[([\s\S]*?)\n\];/);
  need(listBlock !== null, 'pack-core.mjs 找不到 DSHM_PLUGIN_PACKAGES 清单块');
  if (listBlock !== null) {
    need(listBlock[1].includes(`{ name: '${EXPECTED_NAME}', dir: '${EXPECTED_DIR}' }`),
      `DSHM_PLUGIN_PACKAGES 缺少 { name: '${EXPECTED_NAME}', dir: '${EXPECTED_DIR}' }（否则不会进核心树）`);
  }
  const profileRow = /- insert:\s*\n\s+- id:\s*dshm-surface-manifest\s*\n\s+name:\s*['"]@deepseek-ai\/dshm-surface-manifest['"]/;
  need(profileRow.test(src.profile),
    'hostcore/profile/ondevice/cordis.patch.yml 缺少 insert 行（id: dshm-surface-manifest / name: @deepseek-ai/dshm-surface-manifest）');
  return problems;
}

const ALLOWED_KEYS = {
  root: new Set(['ok', 'schemaVersion', 'error', 'rev', 'release', 'hasThirdPartyClient',
    'thirdPartyClientIds', 'clientEntries', 'batches', 'entryCount', 'thirdPartyClientCount']),
  error: new Set(['code', 'message']),
  release: new Set(['version', 'commit']),
  entry: new Set(['id', 'thirdParty', 'inject', 'immediately', 'external', 'isolation']),
  batch: new Set(['phase', 'rev', 'entries'])
};

/** 深度检查业务返回载荷：键白名单 + 值黑名单（凭据/路径/源码）。 */
function inspectPayload(value) {
  const problems = [];
  if (value === null || typeof value !== 'object') return ['业务返回值不是对象'];
  const keys = Object.keys(value).sort();
  const expectKeys = [...ALLOWED_KEYS.root].sort();
  // 失败载荷可带 error 且空数组；成功载荷不应带 error。两者都必须在白名单内。
  for (const key of keys) if (!ALLOWED_KEYS.root.has(key)) problems.push(`返回载荷含白名单外字段：${key}`);
  if (keys.some((key) => !expectKeys.includes(key))) problems.push(`返回载荷字段集合异常：${keys.join(',')}`);
  if (value.error !== undefined) {
    if (value.ok !== false) problems.push('error 字段只应出现在 ok:false 载荷');
    for (const key of Object.keys(value.error ?? {})) {
      if (!ALLOWED_KEYS.error.has(key)) problems.push(`error 载荷含白名单外字段：${key}`);
    }
  }
  if (value.release !== null && value.release !== undefined) {
    for (const key of Object.keys(value.release)) {
      if (!ALLOWED_KEYS.release.has(key)) problems.push(`release 含白名单外字段：${key}`);
    }
  }
  for (const entry of value.clientEntries ?? []) {
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_KEYS.entry.has(key)) problems.push(`clientEntries 含白名单外字段：${key}`);
    }
  }
  for (const batch of value.batches ?? []) {
    for (const key of Object.keys(batch)) {
      if (!ALLOWED_KEYS.batch.has(key)) problems.push(`batches 含白名单外字段：${key}`);
    }
  }
  const json = JSON.stringify(value);
  for (const needle of ['/plugins/', 'clientPath', 'manifestPath', 'sourceMap', 'token', 'secret',
    'password', 'cookie', 'authorization', 'credential', 'http://', 'https://', 'principal', '.js']) {
    if (json.includes(needle)) problems.push(`返回载荷含禁止子串：${needle}`);
  }
  return problems;
}

/** 可执行验证的运行脚本（写进临时目录后由子 node 进程执行；只用真实核心包与插件源码拷贝）。 */
const HARNESS_SOURCE = String.raw`
import { Context } from '@deepseek-ai/cordis';
import TypertRegistry from '@deepseek-ai/dsh-typert-registry';
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access';
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway';
import SurfaceManifestGateway, { buildManifest, isThirdPartyClient } from './plugin/lib/index.js';

const graphFull = {
  rev: 'rev-r28-test',
  release: { version: '0.3.0-rc.2', commit: '7196f87' },
  entries: [
    { id: '@deepseek-ai/dsh-client-modules', url: '/plugins/a.js', rev: 'ra' },
    { id: '@deepseek-ai/dsh-web-app', url: '/plugins/b.js', rev: 'rb', inject: ['@deepseek-ai/dsh-client-ui-slots'] },
    { id: '@deepseek-ai/dshm-native-plugin-surface', url: '/plugins/c.js', rev: 'rc',
      inject: ['@deepseek-ai/dsh-client-ui-slots'], immediately: true, external: ['@deepseek-ai/dsh-client-ui-layout'], isolation: 'script' },
    { id: 'ds-harness-remote', url: '/plugins/d.js', rev: 'rd' },
    { id: 'dsh-cost-meter', url: '/plugins/e.js', rev: 're', inject: ['@deepseek-ai/dsh-client-connection'] },
    { id: '@smalltailqwq/dsh-client-ui-skin', url: '/plugins/f.js', rev: 'rf', external: ['react'] }
  ],
  batches: [
    { phase: 'bootstrap', url: '/plugins/batch-bootstrap.js', rev: 'bb', entries: ['@deepseek-ai/dsh-client-modules'] },
    { phase: 'application', url: '/plugins/batch-app.js', rev: 'ba', entries: ['@deepseek-ai/dsh-client-modules', 'dsh-cost-meter'] }
  ]
};
const graphZeroThird = {
  rev: 'rev-zero',
  release: { version: '0.3.0-rc.2', commit: '7196f87' },
  entries: [
    { id: '@deepseek-ai/dsh-client-modules', url: '/plugins/a.js', rev: 'r1' },
    { id: '@deepseek-ai/dsh-client-ui-settings', url: '/plugins/b.js', rev: 'r2' },
    { id: '@deepseek-ai/dshm-cloud-sync', url: '/plugins/c.js', rev: 'r3' },
    { id: 'ds-harness-remote', url: '/plugins/d.js', rev: 'r4' }
  ],
  batches: [{ phase: 'bootstrap', url: '/plugins/batch1.js', rev: 'rb', entries: ['@deepseek-ai/dsh-client-modules'] }]
};

async function waitFor(ContextInstance, names) {
  for (let i = 0; i < 200; i++) {
    if (names.every((name) => ContextInstance.get(name) !== undefined)) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

async function boot(clientModules) {
  const ctx = new Context();
  ctx.plugin(TypertRegistry);
  ctx.plugin(RemoteAccessService);
  if (clientModules !== undefined) ctx.provide('clientModules', clientModules);
  ctx.plugin(SurfaceManifestGateway);
  ctx.plugin(TypertGatewayService, {});
  const ready = await waitFor(ctx, ['typertGateway', 'dshmSurface']);
  return { ctx, ready };
}

const signal = new AbortController().signal;
const owner = { principal: { kind: 'owner' }, signal };
const guest = { principal: { kind: 'guest', id: 'gate-rc' }, signal };

const results = { health: {}, scenarios: {}, units: {} };

try {
  const graphForArgs = [];
  let live = graphFull;
  const full = await boot({
    graph() { return live; },
    graphFor(principal) { graphForArgs.push(principal === undefined ? 'undefined' : typeof principal); return live; }
  });
  const gw = full.ctx.get('typertGateway');
  results.health = { contextReady: full.ready, gateway: typeof gw, service: typeof full.ctx.get('dshmSurface') };
  results.scenarios.full = await gw.invokeRpc('dshmSurface/manifest', { args: {} }, signal, owner);
  results.scenarios.fullGraphForArgs = graphForArgs.slice();
  results.scenarios.guest = await gw.invokeRpc('dshmSurface/manifest', { args: {} }, signal, guest);
  results.scenarios.extraArgs = await gw.invokeRpc('dshmSurface/manifest', { args: { principal: 'owner' } }, signal, owner);
  results.scenarios.rawInvoke = await gw.invoke({ namespace: 'dshmSurface', method: 'manifest', args: {}, signal, peer: owner });

  // live read: rev 变化后第二次调用立刻反映（不缓存第二份真相）
  live = graphZeroThird;
  results.scenarios.zeroThird = await gw.invokeRpc('dshmSurface/manifest', { args: {} }, signal, owner);
  results.scenarios.liveReadRev = results.scenarios.zeroThird?.value?.rev;
  results.scenarios.allGraphForArgs = graphForArgs.slice();
} catch (error) {
  results.scenarios.bootError = String(error && error.stack || error);
}

try {
  const missing = await boot(undefined);
  const gw = missing.ctx.get('typertGateway');
  results.scenarios.missingService = await gw.invokeRpc('dshmSurface/manifest', { args: {} }, signal, owner);
} catch (error) {
  results.scenarios.missingServiceError = String(error && error.stack || error);
}

try {
  const broken = await boot({ graph() { return { rev: 'x', release: null }; }, graphFor() { return { rev: 'x', release: null }; } });
  const gw = broken.ctx.get('typertGateway');
  results.scenarios.invalidGraph = await gw.invokeRpc('dshmSurface/manifest', { args: {} }, signal, owner);
} catch (error) {
  results.scenarios.invalidGraphError = String(error && error.stack || error);
}

try {
  const direct = buildManifest({ graphFor() { return graphFull; } });
  results.units.directFull = direct;
  results.units.directMissing = buildManifest(undefined);
  results.units.classify = {
    'dsh-cost-meter': isThirdPartyClient('dsh-cost-meter'),
    '@smalltailqwq/x': isThirdPartyClient('@smalltailqwq/x'),
    '@deepseek-ai/dsh-client-modules': isThirdPartyClient('@deepseek-ai/dsh-client-modules'),
    '@deepseek-ai/dsh-web-app': isThirdPartyClient('@deepseek-ai/dsh-web-app'),
    '@deepseek-ai/dshm-native-plugin-surface': isThirdPartyClient('@deepseek-ai/dshm-native-plugin-surface'),
    'ds-harness-remote': isThirdPartyClient('ds-harness-remote'),
    '': isThirdPartyClient(''),
    null: isThirdPartyClient(null)
  };
} catch (error) {
  results.units.error = String(error && error.stack || error);
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;

/** 在临时目录跑可执行验证（拷贝插件源码 + 指向核心树 node_modules 的 junction）。 */
function runHarness(src, coreNodeModules) {
  if (coreNodeModules === undefined) return { error: '找不到核心树 node_modules（dist/core/work/dsh-core-*/node_modules）' };
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-r28-manifest-'));
  try {
    try {
      fs.symlinkSync(coreNodeModules, path.join(stage, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      return { error: `无法链接核心树 node_modules：${error.message}` };
    }
    const pluginDir = path.join(stage, 'plugin');
    fs.mkdirSync(path.join(pluginDir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'package.json'), src.pluginPkg);
    fs.writeFileSync(path.join(pluginDir, 'lib', 'index.js'), src.pluginIndex);
    fs.writeFileSync(path.join(stage, 'harness.mjs'), HARNESS_SOURCE);
    let stdout;
    try {
      stdout = execFileSync(process.execPath, [path.join(stage, 'harness.mjs')], {
        encoding: 'utf8',
        timeout: 60000,
        cwd: stage,
        windowsHide: true
      });
    } catch (error) {
      return { error: `harness 执行失败：${String(error.stdout || error.stderr || error.message).slice(0, 1200)}` };
    }
    try {
      return JSON.parse(stdout);
    } catch {
      return { error: `harness 输出不是 JSON：${stdout.slice(0, 400)}` };
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** 可执行结果判定：返回问题列表。 */
function judgeBehavioral(results) {
  const problems = [];
  if (results.error) return [results.error];
  const need = (ok, message) => { if (!ok) problems.push(message); };
  const { health = {}, scenarios = {}, units = {} } = results;
  need(health.contextReady === true, '可执行验证：Cordis/Typert 网关未就绪');
  need(health.gateway === 'object' && health.service === 'object',
    `可执行验证：typertGateway(${health.gateway}) 或 dshmSurface(${health.service}) 服务缺失`);
  if (scenarios.bootError) problems.push(`可执行验证：owner 调用抛出 ${scenarios.bootError}`);

  // owner 成功响应（网关 RpcResult 包裹）
  const full = scenarios.full;
  need(full?.ok === true, `owner RPC 应成功：${JSON.stringify(full?.error ?? null)}`);
  const v = full?.value;
  if (v === undefined || v === null) {
    problems.push('owner RPC 缺 value 载荷');
  } else {
    problems.push(...inspectPayload(v));
    need(v.ok === true, 'owner 载荷 ok 应为 true');
    need(v.schemaVersion === 1, 'owner 载荷 schemaVersion 应为 1');
    need(v.rev === 'rev-r28-test', `owner 载荷 rev 应为 rev-r28-test（实际 ${v.rev}）`);
    need(v.release?.version === '0.3.0-rc.2' && v.release?.commit === '7196f87', 'release 应为 {version,commit}');
    need(v.hasThirdPartyClient === true, 'full 图含 dsh-cost-meter/@smalltailqwq → hasThirdPartyClient 应为 true');
    need(JSON.stringify(v.thirdPartyClientIds) === JSON.stringify(['dsh-cost-meter', '@smalltailqwq/dsh-client-ui-skin']),
      `thirdPartyClientIds 应为 ['dsh-cost-meter','@smalltailqwq/dsh-client-ui-skin']（实际 ${JSON.stringify(v.thirdPartyClientIds)}）`);
    const byId = new Map((v.clientEntries ?? []).map((entry) => [entry.id, entry]));
    need(byId.get('@deepseek-ai/dsh-client-modules')?.thirdParty === false, 'stock @deepseek-ai/dsh-client-modules 必须 thirdParty:false');
    need(byId.get('@deepseek-ai/dsh-web-app')?.thirdParty === false, 'stock @deepseek-ai/dsh-web-app 必须 thirdParty:false');
    need(byId.get('@deepseek-ai/dshm-native-plugin-surface')?.thirdParty === false, 'DSHM 自带 @deepseek-ai/dshm-* 必须 thirdParty:false');
    need(byId.get('ds-harness-remote')?.thirdParty === false, '随包内置 ds-harness-remote 必须 thirdParty:false');
    need(byId.get('dsh-cost-meter')?.thirdParty === true, '第三方 dsh-cost-meter 必须 thirdParty:true');
    need(byId.get('@smalltailqwq/dsh-client-ui-skin')?.thirdParty === true, '第三方 @smalltailqwq/* 必须 thirdParty:true');
    const dshmRow = byId.get('@deepseek-ai/dshm-native-plugin-surface');
    need(dshmRow?.immediately === true && Array.isArray(dshmRow?.inject) && Array.isArray(dshmRow?.external) &&
      dshmRow?.isolation === 'script', 'clientEntries 必须保留 inject/immediately/external/isolation');
    need(Array.isArray(v.batches) && v.batches.length === 2 &&
      v.batches[0].phase === 'bootstrap' && v.batches[1].phase === 'application' &&
      JSON.stringify(v.batches[1].entries) === JSON.stringify(['@deepseek-ai/dsh-client-modules', 'dsh-cost-meter']),
      'batches 必须收敛为 {phase,rev,entries} 且内容正确');
    need((v.batches ?? []).every((batch) => !('url' in batch)), 'batches 不得携带 url');
    need(v.entryCount === 6 && v.thirdPartyClientCount === 2, 'entryCount/thirdPartyClientCount 应为 6/2');
  }
  need(JSON.stringify(scenarios.fullGraphForArgs) === JSON.stringify(['undefined']) &&
    Array.isArray(scenarios.allGraphForArgs) && scenarios.allGraphForArgs.length === 3 &&
    scenarios.allGraphForArgs.every((arg) => arg === 'undefined'),
    `必须且只用 graphFor(undefined) 读 owner 图（首次 ${JSON.stringify(scenarios.fullGraphForArgs)}，全部 ${JSON.stringify(scenarios.allGraphForArgs)}）`);

  // 零第三方图（stock + dshm + ds-harness-remote）：hasThirdPartyClient=false
  const zero = scenarios.zeroThird;
  need(zero?.ok === true && zero?.value?.ok === true, '零第三方图 owner RPC 应成功');
  need(zero?.value?.hasThirdPartyClient === false, '只有 stock/dshm/ds-harness-remote 时 hasThirdPartyClient 必须 false');
  need(JSON.stringify(zero?.value?.thirdPartyClientIds) === JSON.stringify([]), '零第三方图 thirdPartyClientIds 应为空');
  need(zero?.value?.thirdPartyClientCount === 0, '零第三方图 thirdPartyClientCount 应为 0');
  need(scenarios.liveReadRev === 'rev-zero', '第二次调用必须现读 graph（rev 立即变为 rev-zero，不得缓存）');

  // 非 owner 拒绝 / 多余参数拒绝
  need(scenarios.guest?.ok === false && scenarios.guest?.error?.code === 'remote-access/denied',
    `非 owner 必须被 remote-access/denied 拒绝（实际 ${JSON.stringify(scenarios.guest?.error?.code)}）`);
  need(scenarios.extraArgs?.ok === false && scenarios.extraArgs?.error?.code === 'gateway/arguments-invalid',
    `多余 args 必须被 gateway/arguments-invalid 拒绝（实际 ${JSON.stringify(scenarios.extraArgs?.error?.code)}）`);
  need(scenarios.rawInvoke?.ok === true && scenarios.rawInvoke?.hasThirdPartyClient === true &&
    scenarios.rawInvoke?.rev === 'rev-r28-test',
    `gateway.invoke 直调同一 SRC 方法应成功（实际 ${JSON.stringify(scenarios.rawInvoke?.ok ?? scenarios.rawInvoke?.error)}）`);

  // clientModules 缺席 / 图形异常：不抛，ok:false + 结构化错误码，且不能谎称有第三方
  const missing = scenarios.missingService;
  need(missing?.ok === true && missing?.value?.ok === false &&
    missing?.value?.error?.code === 'surface-manifest/client-modules-unavailable',
    `clientModules 缺席应返回 ok:false/client-modules-unavailable（实际 ${JSON.stringify(missing?.value?.error ?? missing?.error)}）`);
  need(missing?.value?.hasThirdPartyClient === false && Array.isArray(missing?.value?.clientEntries) &&
    missing?.value?.clientEntries.length === 0, 'clientModules 缺席载荷必须为空数组 + hasThirdPartyClient:false（由消费方按 ok:false 保守回退）');
  if (missing?.value !== undefined) problems.push(...inspectPayload(missing.value).map((p) => `缺席载荷：${p}`));
  const invalid = scenarios.invalidGraph;
  need(invalid?.ok === true && invalid?.value?.ok === false &&
    invalid?.value?.error?.code === 'surface-manifest/graph-invalid',
    `缺 entries 的图应返回 ok:false/graph-invalid（实际 ${JSON.stringify(invalid?.value?.error ?? invalid?.error)}）`);

  // 纯函数单测
  const classify = units.classify ?? {};
  const expectedClassify = {
    'dsh-cost-meter': true,
    '@smalltailqwq/x': true,
    '@deepseek-ai/dsh-client-modules': false,
    '@deepseek-ai/dsh-web-app': false,
    '@deepseek-ai/dshm-native-plugin-surface': false,
    'ds-harness-remote': false,
    '': false,
    null: false
  };
  for (const [key, want] of Object.entries(expectedClassify)) {
    if (classify[key] !== want) problems.push(`isThirdPartyClient(${JSON.stringify(key)}) 应为 ${want}（实际 ${classify[key]}）`);
  }
  need(units.directMissing?.ok === false && units.directMissing?.error?.code === 'surface-manifest/client-modules-unavailable',
    'buildManifest(undefined) 应返回 client-modules-unavailable');
  return problems;
}

/** 一次完整判定（静态 + 可执行）。 */
function judge(src, coreNodeModules) {
  const staticProblems = judgeStatic(src);
  // 静态问题明确时仍跑可执行（若源码语法可导入），便于报告两边结论；语法坏则直接记录。
  const results = runHarness(src, coreNodeModules);
  const behavioralProblems = judgeBehavioral(results);
  return { problems: [...staticProblems, ...behavioralProblems], staticProblems, behavioralProblems };
}

function main() {
  const selfTest = process.argv.includes('--self-test');
  const coreNodeModules = locateCoreNodeModules();
  const base = sourceOf();
  const baseResult = judge(base, coreNodeModules);
  const ok = baseResult.problems.length === 0;
  console.log(`[check-surface-manifest-rpc-r28] ${ok ? 'PASS' : 'FAIL'}`);
  console.log(`  core node_modules: ${coreNodeModules ?? '（未找到）'}`);
  for (const problem of baseResult.problems) console.log(`  ✗ ${problem}`);
  if (ok) {
    console.log('  ✓ 插件形态 / SRC 描述符 / 无副作用 / 元数据白名单');
    console.log('  ✓ 第三方过滤（stock dsh-* / dshm-* / ds-harness-remote 排除；实际 entries 口径）');
    console.log('  ✓ 真实 Cordis+Gateway owner 成功、非 owner 拒绝、多余 args 拒绝、现读 rev');
    console.log('  ✓ pack-core DSHM_PLUGIN_PACKAGES 与 ondevice profile insert 登记');
  }
  if (!selfTest) process.exit(ok ? 0 : 1);

  // ── --self-test：变异体必须判红 ─────────────────────────────────────────────
  console.log('\n[self-test] 变异体判红：');
  const mutations = [
    {
      label: '缺 RPC（方法改名 → 描述符指向不存在的方法）',
      apply: (s) => ({ ...s, pluginIndex: s.pluginIndex.replace('async manifest() {', 'async manifestData() {') })
    },
    {
      label: '缺 RPC（删掉 SRC 描述符 defineProperty）',
      apply: (s) => ({
        ...s,
        pluginIndex: s.pluginIndex.replace(/Object\.defineProperty\(SurfaceManifestGateway\.prototype, REMOTE_METHOD_DESCRIPTOR,[\s\S]*?\n\}\);/,
          '/* descriptor removed */')
      })
    },
    {
      label: '命名空间错误（dshmSurface → dshSurface）',
      apply: (s) => ({ ...s, pluginIndex: s.pluginIndex.replace('const SERVICE_KEY = "dshmSurface";', 'const SERVICE_KEY = "dshSurface";') })
    },
    {
      label: '暴露凭据（返回 token: process.env.DSHM_TEST_TOKEN || "gate-secret-token"）',
      apply: (s) => ({
        ...s,
        pluginIndex: s.pluginIndex.replace('    entryCount: clientEntries.length,',
          '    token: process.env.DSHM_TEST_TOKEN || "gate-secret-token",\n    entryCount: clientEntries.length,')
      })
    },
    {
      label: '暴露路径（返回 url: "/plugins/x.js"）',
      apply: (s) => ({
        ...s,
        pluginIndex: s.pluginIndex.replace('  const row = { id, thirdParty: isThirdPartyClient(id) };',
          '  const row = { id, url: entry.url, thirdParty: isThirdPartyClient(id) };')
      })
    },
    {
      label: '错误 thirdParty 过滤（stock 前缀被改坏 → stock 被算第三方）',
      apply: (s) => ({
        ...s,
        pluginIndex: s.pluginIndex.replace('const STOCK_CLIENT_PREFIX = "@deepseek-ai/dsh-";',
          'const STOCK_CLIENT_PREFIX = "@deepseek-ai/stock-";')
      })
    },
    {
      label: '错误 thirdParty 过滤（把随包 ds-harness-remote 算第三方）',
      apply: (s) => ({
        ...s,
        pluginIndex: s.pluginIndex.replace('new Set(["ds-harness-remote"])', 'new Set([])')
      })
    },
    {
      label: '未登记核心配方（pack-core 清单缺项）',
      apply: (s) => ({
        ...s,
        packCore: s.packCore.replace(
          "  { name: '@deepseek-ai/dshm-surface-manifest', dir: 'dshm-surface-manifest' },\n", '')
      })
    },
    {
      label: '未登记核心配方（profile 缺 insert 行）',
      apply: (s) => ({
        ...s,
        profile: s.profile.replace(
          "- insert:\n    - id: dshm-surface-manifest\n      name: '@deepseek-ai/dshm-surface-manifest'", '')
      })
    }
  ];
  let allRed = true;
  for (const mutation of mutations) {
    const mutated = mutation.apply(base);
    assert.notDeepEqual(mutated, base, `变异体未生效：${mutation.label}`);
    const result = judge(mutated, coreNodeModules);
    const red = result.problems.length > 0;
    if (!red) allRed = false;
    console.log(`  ${red ? '✓ 判红' : '✗ 漏检'} ${mutation.label}（static ${result.staticProblems.length} / behavioral ${result.behavioralProblems.length}）`);
    if (!red) console.log('    ⚠ 该变异体未被任何判据抓住');
  }
  if (!allRed) {
    console.log('[self-test] FAIL：存在漏检变异体');
    process.exit(1);
  }
  console.log('[self-test] PASS：全部变异体判红');
  process.exit(ok ? 0 : 1);
}

main();