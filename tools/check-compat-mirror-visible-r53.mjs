#!/usr/bin/env node
/**
 * R53-3（P0）门禁：flag=true 已进入 mirror tree ready 但页面空白（C 已隐藏 + 原生镜像未绘制）。
 *
 * 根因（R53-3 定位）：`compatShadowCovering()` 首行短路 `if (!this.compatSubscribed || !this.compatShadowMirror)`
 * 里的 `compatSubscribed` 曾是**普通字段**（非状态）。首帧渲染时它恒为 false，短路导致
 * `@Prop compatShadowMirror / compatShadowSurfaceId / compatShadowGeneration / compatShadowTree`
 * **根本没被读取**，于是 build 里挂载 `CompatMirrorSurface` 的 `if (this.compatShadowCovering())`
 * 元素与 Web 的 `opacity/hitTest/a11y` 元素都没有订阅这些 `@Prop`；之后订阅成功 + mirror=true +
 * 树 ready 时 `@Watch` 日志打印 `covering=1`，但挂载分支永不重建（原生 Stack 从未上屏），
 * 而 Web 因页面就绪等其它状态刷新时 `webOpacity()` 读到 covering=true 被 opacity(0) 摘掉 → 整面空白。
 *
 * 覆盖：
 *   DEPS       `compatSubscribed` 必须是 @State；`compatShadowCovering()` 校验项完整（订阅/镜像/sid/世代/ready/非空）。
 *   MOUNT      镜像仍由 `if (this.compatShadowCovering()) { Stack() { CompatMirrorSurface({ ... }) } }`
 *              挂在同一 Stack 内、位于 pageWeb 之后（同尺寸覆盖 C，不新建第二 WebView）。
 *   VISIBLE    运行时夹具（编译真实 `compatShadowCovering` 方法体 + 真实协议 `compatParseTree/compatRenderRows`）：
 *              模拟 ArkUI V1 元素依赖收集 + 脏标重建：
 *                初始（未订阅）→ 记录 tracked 依赖；随后按两种顺序（先订阅后 mirror/先 mirror 后订阅）
 *                更新到 mirror=true + ready 树 → 挂载 if 必须变脏重建、covering=true、rows>0、首行 kind=heading；
 *                patch 后再重建 rows 增长；
 *                旧缺陷（compatSubscribed 非状态 → 初始依赖为空）→ 挂载分支永不重建 + Web opacity=0 → 判红空白；
 *                ready 树但 compatRenderRows 产出 0 行 → 判红空白。
 *   COMPONENT  CompatMirrorSurface：`@Prop @Watch('onSourceChanged') tree/mirrorEnabled`、aboutToAppear→syncTree→
 *              compatRenderRows→applyRows（`this.slots = next`）、ready 分支 `Scroll > Column > ForEach(this.slots, ...)`；
 *              CompatNodeView：`@Observed CompatNodeSlot` + `@ObjectLink slot` + `applyRow`。
 *   FALLBACK   镜像回退：`compatShadowMirror=false`（或 unsupported 回退树）后 covering 必须为假、
 *              Web 恢复 opacity(1)；C 可见性摘除/恢复四处守卫保持；SettingsPane 写 `compatShadowMirror = outcome.mirrored`。
 *   DIAG       R53-3 有界渲染诊断：子组件 aboutToAppear/@Watch 同步树后经 `onCompatMirrorRender` 上报，
 *              宿主去重输出 `mirror.render enabled= status= rows= first= covering=`（只含计数/枚举/布尔）。
 *   PRIVACY    渲染诊断不得输出节点文案（.label / .textValue / .description / JSON.stringify）。
 *   SCOPE      镜像组件不新建 WebView / 无定时器；不按插件名分支；全仓唯一 CompatMirrorSurface 挂载点。
 *
 * 用法：
 *   node tools/check-compat-mirror-visible-r53.mjs
 *   node tools/check-compat-mirror-visible-r53.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  node: 'entry/src/main/ets/desktop/CompatNodeView.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets'
};
const SURFACE_ID = 'compat:third-party-account';

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

// ───────────────────────────── 源码切片工具 ─────────────────────────────

function matchBrace(src, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') { i += 1; }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (ch === '{') { depth += 1; } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return i; }
    }
    i += 1;
  }
  return -1;
}

function extractMethod(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) { return ''; }
  const open = src.indexOf('{', start);
  if (open < 0) { return ''; }
  const close = matchBrace(src, open);
  if (close < 0) { return ''; }
  return src.slice(start, close + 1);
}

function removeModuleSyntax(code) {
  const lines = code.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && /^\s*import\s/.test(line)) {
      if (/from\s+['"][^'"]+['"]\s*;?\s*$/.test(line) || /^\s*import\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
        continue;
      }
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/from\s+['"][^'"]+['"]/.test(line)) { skipping = false; }
      continue;
    }
    if (/^\s*export\s*\{[^}]*\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
      continue;
    }
    out.push(line.replace(/^(\s*)export\s+/, '$1'));
  }
  return out.join('\n').replace(/\*\/\s*export\s+/g, '*/ ');
}

function sanitizeTs(source) {
  return stripTypeScriptTypes(removeModuleSyntax(source), { mode: 'transform' });
}

function stripAllComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
}

// ───────────────────────────── 协议装载（真实 compatParseTree / compatRenderRows / patch） ─────────────────────────────

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      return v !== null && (typeof v === 'object' || typeof v === 'string') ? v : undefined;
    } catch (_) {
      return undefined;
    }
  };
  conn.getString = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'string') ? o[k] : undefined;
  conn.getNumber = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'number' && Number.isFinite(o[k])) ? o[k] : undefined;
  conn.getBoolean = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'boolean') ? o[k] : undefined;
  conn.getArray = (o, k) => (o && typeof o === 'object' && Array.isArray(o[k])) ? o[k] : undefined;
  conn.getRecord = (o, k) => (o && typeof o === 'object' && conn.isRecord(o[k])) ? o[k] : undefined;
  conn.getField = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined;
  return conn;
}

const CONN_NAMES = ['getArray', 'getBoolean', 'getNumber', 'getString', 'isRecord', 'parseJson', 'getField', 'getRecord'];
const PROTO_NAMES = ['COMPAT_ACTION_TYPES', 'COMPAT_UI_MAX_ID', 'COMPAT_UI_PROTOCOL_VERSION',
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatParsePatch', 'compatParseTree',
  'compatRenderRows', 'compatRowKey', 'CompatControl', 'compatControlOf', 'compatControlIsField'];

function loadProtocol(protocolSrc) {
  const conn = makeConnection();
  const protocolJs = sanitizeTs(protocolSrc);
  return new Function(...CONN_NAMES,
    `${protocolJs}\nreturn { ${PROTO_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]));
}

// ───────────────────────────── 真实第三方设置页同构夹具（通用结构，不按插件名分支） ─────────────────────────────

const BASE_NODES = [
  { id: 'n1', parentId: '', kind: 'heading', label: 'DevEco Code' },
  { id: 'n2', parentId: '', kind: 'text', label: '在 DSH 里直接使用账号的模型与额度。' },
  { id: 'n3', parentId: '', kind: 'section', label: '华为账号' },
  { id: 'n4', parentId: 'n3', kind: 'text', label: '已登录' },
  { id: 'n5', parentId: 'n3', kind: 'button', label: '退出登录' },
  { id: 'n6', parentId: '', kind: 'section', label: '账号额度' },
  { id: 'n7', parentId: 'n6', kind: 'text', label: '剩余额度 100' },
  { id: 'n8', parentId: 'n6', kind: 'button', label: '查询额度' }
];

function treeJson(surfaceId, seq, generation, nodes) {
  return JSON.stringify({ v: 1, surfaceId, seq, generation, status: 'ready', nodes });
}

function patchJson(surfaceId, seq, generation, upserts) {
  return JSON.stringify({ v: 1, surfaceId, seq, generation, upserts, removedIds: [] });
}

// ───────────────────────────── compatShadowCovering 夹具（编译真实方法体 + 依赖收集模拟） ─────────────────────────────

const TRACKED = ['compatSubscribed', 'compatShadowMirror', 'compatShadowSurfaceId', 'compatShadowGeneration', 'compatShadowTree'];

function buildCoverHarness(surfaceSrc) {
  const raw = extractMethod(surfaceSrc, 'private compatShadowCovering(');
  if (!raw) { return undefined; }
  const body = raw.replace(/^private\s+/, '');
  let js;
  try {
    js = sanitizeTs(`class CoverHarness {\n${body}\n}`);
  } catch (_) {
    return undefined;
  }
  try {
    const factory = new Function(`
      const DESKTOP_COMPAT_SHADOW_ENABLED = true;
      const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS = 'settings';
      ${js}
      return CoverHarness;
    `);
    return factory();
  } catch (_) {
    return undefined;
  }
}

function trackedFieldsOf(surfaceSrc) {
  const src = stripAllComments(surfaceSrc);
  const out = new Set();
  for (const name of TRACKED) {
    const reState = new RegExp(`@State[^\\n]*\\b${name}\\b`);
    const reProp = new RegExp(`@Prop[^\\n]*\\b${name}\\b`);
    if (reState.test(src) || reProp.test(src)) { out.add(name); }
  }
  return out;
}

function evalCover(Harness, state) {
  const inst = new Harness();
  inst.mode = 'settings';
  for (const k of TRACKED) { inst[k] = state[k]; }
  const accessed = [];
  const proxy = new Proxy(inst, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && TRACKED.indexOf(prop) >= 0) { accessed.push(prop); }
      return Reflect.get(target, prop, receiver);
    }
  });
  const result = proxy.compatShadowCovering() === true;
  return { result, accessed };
}

// ───────────────────────────── 静态检查 ─────────────────────────────

function staticChecks(src) {
  const problems = [];
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);
  const check = (cond, tag, msg) => { if (!cond) { push(tag, msg); } };
  const { surface, pane, mirror, node, coordinator } = src;
  const surfaceCode = stripAllComments(surface);

  // DEPS
  const stateDecl = /@State\s+private\s+compatSubscribed\s*:\s*boolean\s*=\s*false\s*;/.test(surfaceCode);
  const plainDecls = (surfaceCode.match(/(^|[^\w])private\s+compatSubscribed\s*:/g) || []).length;
  check(stateDecl, '[DEPS]', 'compatSubscribed 必须是 @State（参与 compatShadowCovering 渲染判定，否则首帧短路不订阅 @Prop）');
  check(plainDecls === 1, '[DEPS]', `compatSubscribed 必须唯一声明，实际 ${plainDecls}`);
  const covering = extractMethod(surface, 'private compatShadowCovering(');
  check(covering.includes('if (!this.compatSubscribed || !this.compatShadowMirror) { return false; }'),
    '[DEPS]', 'compatShadowCovering 须校验订阅 + 镜像开关');
  check(covering.includes('if (this.compatShadowSurfaceId.length === 0) { return false; }') &&
    covering.includes('if (this.compatShadowTree.surfaceId !== this.compatShadowSurfaceId) { return false; }') &&
    covering.includes('if (this.compatShadowTree.generation !== this.compatShadowGeneration) { return false; }') &&
    covering.includes("if (this.compatShadowTree.status !== 'ready' || this.compatShadowTree.nodes.length === 0) { return false; }"),
  '[DEPS]', 'compatShadowCovering 须校验 sid / 世代 / ready / 非空');

  // MOUNT：同一 Stack、位于 pageWeb 之后、唯一挂载点
  check(surface.includes('if (this.compatShadowCovering()) {\n          Stack() {\n            CompatMirrorSurface({'),
    '[MOUNT]', '镜像必须由 compatShadowCovering() 守卫挂在与 pageWeb 同一 Stack 内');
  check(surface.includes('.backgroundColor($r(\'app.color.desktop_surface_layer1\'))'),
    '[MOUNT]', '镜像宿主须有不透明底（C opacity0 之上不能透出透明层）');
  const webCallAt = surface.indexOf('this.pageWeb()');
  const mountAt = surface.indexOf('CompatMirrorSurface({');
  check(webCallAt > 0 && mountAt > webCallAt, '[MOUNT]', '镜像挂载点必须位于 pageWeb() 之后（Stack 后方子节点在上层）');
  const mountCount = (surface.match(/CompatMirrorSurface\(\{/g) || []).length;
  check(mountCount === 1, '[MOUNT]', `CompatMirrorSurface 只允许一处挂载，实际 ${mountCount}`);
  check(!pane.includes('CompatMirrorSurface') && !pane.includes('CompatNodeView'),
    '[MOUNT]', 'SettingsPane 不得直接引用镜像组件');
  const mountBlock = surface.slice(mountAt, mountAt + 900);
  check(mountBlock.includes('mirrorEnabled: true') && mountBlock.includes('tree: this.compatShadowTree'),
    '[MOUNT]', '镜像挂载必须显式开启 mirrorEnabled: true 并传入当前 compatShadowTree');

  // VISIBLE：镜像组件 ready 分支必须真实产出槽位行
  check(mirror.includes('@Prop @Watch(\'onSourceChanged\') tree: CompatTree = compatIdleTree();'),
    '[VISIBLE]', 'CompatMirrorSurface.tree 必须是 @Prop @Watch(onSourceChanged)');
  check(mirror.includes('@Prop @Watch(\'onSourceChanged\') mirrorEnabled: boolean = COMPAT_UI_MIRROR_DEFAULT_ENABLED;'),
    '[VISIBLE]', 'CompatMirrorSurface.mirrorEnabled 必须是 @Prop @Watch(onSourceChanged)');
  check(mirror.includes('ForEach(this.slots, (slot: CompatNodeSlot): void => {') && mirror.includes('CompatNodeView({') &&
    mirror.includes('slot: slot,'), '[VISIBLE]', 'ready 分支必须 ForEach(this.slots) 渲染 CompatNodeView({ slot })');
  const readyBranchAt = mirror.indexOf('} else {\n      Scroll() {');
  check(readyBranchAt > 0 && mirror.slice(readyBranchAt).includes('ForEach(this.slots,'),
    '[VISIBLE]', 'ready 状态分支必须是 Scroll > Column > ForEach(this.slots)（不能渲染空容器）');
  const applyRows = extractMethod(mirror, 'private applyRows(');
  check(applyRows.includes('this.slots = next;'), '[VISIBLE]', 'applyRows 必须把新行数组赋给 @State slots');
  const syncTree = extractMethod(mirror, 'private syncTree(');
  check(syncTree.includes('this.applyRows(compatRenderRows(this.tree));'),
    '[VISIBLE]', 'syncTree 必须用 compatRenderRows(this.tree) 生成渲染行并 applyRows');
  check(extractMethod(mirror, 'aboutToAppear(): void {').includes('this.syncTree();'),
    '[VISIBLE]', 'aboutToAppear 必须 syncTree（首帧 tree 已 ready 时立即产出行）');
  check(extractMethod(mirror, 'private onSourceChanged(): void {').includes('this.syncTree();'),
    '[VISIBLE]', 'onSourceChanged(@Watch) 必须 syncTree（patch 后原地更新槽位）');
  // COMPONENT：CompatNodeView 槽位观察链
  check(node.includes('@Observed\nexport class CompatNodeSlot') && node.includes('@ObjectLink slot: CompatNodeSlot;'),
    '[COMPONENT]', 'CompatNodeSlot 必须 @Observed 且 CompatNodeView 以 @ObjectLink slot 订阅');
  check(node.includes('applyRow(row: CompatRenderRow): void'), '[COMPONENT]', 'CompatNodeSlot 必须提供 applyRow 原地更新');

  // FALLBACK：回退时 C 恢复可见
  check(pane.includes('this.compatShadowMirror = outcome.mirrored;'),
    '[FALLBACK]', 'SettingsPane 必须按协调器 outcome.mirrored 写 compatShadowMirror');
  check(coordinator.includes('mirrored: this.shouldMirror()') && coordinator.includes('acceptSurfaceFallback('),
    '[FALLBACK]', '协调器回退必须产出 mirrored=false');
  check((surface.match(/if \(this\.compatShadowCovering\?\.\(\) === true\) \{ return 0; \}/g) || []).length === 1 &&
    (surface.match(/if \(this\.compatShadowCovering\?\.\(\) === true\) \{ return HitTestMode\.None; \}/g) || []).length === 1 &&
    (surface.match(/if \(this\.compatShadowCovering\?\.\(\) === true\) \{ return false; \}/g) || []).length === 2,
  '[FALLBACK]', 'C 可见性摘除/恢复四处守卫（opacity/hitTest/accessible/focusable）必须保持');
  check(!/\.enabled\s*\(\s*!this\.compatShadow/.test(surface),
    '[FALLBACK]', '镜像接管期不得用 enabled(false) 冻结 C');

  // DIAG：有界渲染诊断
  const renderDiag = extractMethod(surface, 'private compatMirrorRenderChanged(');
  check(renderDiag.length > 0, '[DIAG]', 'surface 缺少 compatMirrorRenderChanged 渲染诊断');
  check(renderDiag.includes('if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }') &&
    renderDiag.includes('if (key === this.compatMirrorRenderKey) { return; }'),
  '[DIAG]', 'compatMirrorRenderChanged 须 flag 守卫 + 去重键');
  check(renderDiag.includes('mirror.render enabled=') && renderDiag.includes('status=') &&
    renderDiag.includes('rows=') && renderDiag.includes('first=') && renderDiag.includes('covering='),
  '[DIAG]', '渲染诊断须输出 mirror.render enabled/status/rows/first/covering');
  check(renderDiag.includes('this.compatShadowDiag?.(') && renderDiag.includes('this.compatDiagTag?.('),
    '[DIAG]', '渲染诊断须经有界通道 compatShadowDiag 且枚举净化');
  check(surface.includes('onCompatMirrorRender: (rows: number, firstKind: string, status: string, enabled: boolean): void => {') &&
    surface.includes('this.compatMirrorRenderChanged(rows, firstKind, status, enabled);'),
  '[DIAG]', 'surface 挂载 CompatMirrorSurface 须注入 onCompatMirrorRender 回调');
  check(mirror.includes('onCompatMirrorRender: (rows: number, firstKind: string, status: string, enabled: boolean) => void'),
    '[DIAG]', 'CompatMirrorSurface 须声明 onCompatMirrorRender 回调 prop');
  const reportRender = extractMethod(mirror, 'private reportRender(');
  check(reportRender.includes('this.onCompatMirrorRender(rows, firstKind, this.tree.status, this.mirrorEnabled);') &&
    reportRender.includes('this.slots[0].kind'), '[DIAG]', 'reportRender 须上报 rows/firstKind(kind)/status/enabled');
  check((syncTree.match(/this\.reportRender\(/g) || []).length >= 4,
    '[DIAG]', 'syncTree 每个返回路径都须 reportRender（disabled / 非 ready / 空 sid / ready 行数）');

  // PRIVACY：诊断只含计数/枚举/布尔，绝不输出节点文案
  const diagRegions = renderDiag + '\n' + reportRender;
  const leakPatterns = [/\.label\b/, /\.textValue\b/, /\.description\b/, /JSON\.stringify/];
  for (const re of leakPatterns) {
    check(!re.test(diagRegions), '[PRIVACY]', `渲染诊断禁止输出节点文案（命中 ${re}）`);
  }

  // SCOPE：不新建 WebView / 无定时器 / 不按插件名分支
  const mirrorCode = stripAllComments(mirror);
  const nodeCode = stripAllComments(node);
  check(!/\bWeb\s*\(/.test(mirrorCode) && !/\bWeb\s*\(/.test(nodeCode),
    '[SCOPE]', '镜像组件不得创建 WebView');
  check(!/\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(mirrorCode) && !/\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(nodeCode),
    '[SCOPE]', '镜像组件不得起定时器/轮询');
  check(!/deveco/i.test(mirrorCode) && !/deveco/i.test(nodeCode),
    '[SCOPE]', '镜像组件不得按插件名分支');
  const surfaceCompat = extractMethod(surface, 'private compatShadowCovering(') +
    extractMethod(surface, 'private compatMirrorRenderChanged(');
  check(!/deveco/i.test(surfaceCompat), '[SCOPE]', 'compat 渲染判定/诊断不得含插件名分支');

  return problems;
}

// ───────────────────────────── 运行时夹具：依赖追踪 + 行数（判红空白） ─────────────────────────────

function runtimeChecks(src) {
  const problems = [];
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);

  let protocol;
  try {
    protocol = loadProtocol(src.protocol);
  } catch (err) {
    push('[ROWS]', `协议装载失败: ${err && err.message ? err.message : String(err)}`);
    return problems;
  }

  const readyRes = protocol.compatParseTree(treeJson(SURFACE_ID, 1, 1, BASE_NODES));
  if (!readyRes.ok || readyRes.tree.status !== 'ready') {
    push('[ROWS]', `夹具 ready 树解析失败: code=${readyRes.code} reason=${readyRes.reason}`);
    return problems;
  }
  const readyTree = readyRes.tree;
  const patchRes = protocol.compatParsePatch(patchJson(SURFACE_ID, 2, 1,
    [{ id: 'n9', parentId: 'n6', kind: 'button', label: '重新载入' }]));
  if (!patchRes.ok) {
    push('[ROWS]', `夹具 patch 解析失败: code=${patchRes.code} reason=${patchRes.reason}`);
    return problems;
  }
  const patchedTree = protocol.compatApplyPatch(readyTree, patchRes.patch);
  if (patchedTree === undefined) {
    push('[ROWS]', '夹具 patch 合并失败');
    return problems;
  }
  const fallbackTree = protocol.compatFallbackTree(SURFACE_ID, 3, 1, 'mirror:unsupported');
  const idleTree = protocol.compatIdleTree();

  const rowsOf = (tree) => {
    const rows = protocol.compatRenderRows(tree);
    const firstKind = rows.length > 0 && rows[0].node ? rows[0].node.kind : '';
    const kinds = rows.map((r) => (r.node ? r.node.kind : ''));
    return { rows, count: rows.length, firstKind, kinds };
  };

  const rowsReady = rowsOf(readyTree);
  if (rowsReady.count <= 0) {
    push('[VISIBLE]', '树 status=ready/nodes=8 但 compatRenderRows 产出 0 行（原生镜像空白）');
  }
  if (rowsReady.count > 0 && rowsReady.firstKind !== 'heading') {
    push('[ROWS]', `夹具首行 kind 应为 heading，实际 ${rowsReady.firstKind}`);
  }
  if (rowsReady.count > 0) {
    const controls = rowsReady.rows.map((r) => r.control);
    if (controls.indexOf(protocol.CompatControl.Heading) < 0 ||
      controls.indexOf(protocol.CompatControl.Text) < 0 ||
      controls.indexOf(protocol.CompatControl.Section) < 0 ||
      controls.indexOf(protocol.CompatControl.Button) < 0) {
      push('[ROWS]', '夹具渲染行缺少 heading/text/section/button 任一控件类别映射');
    }
  }

  const Harness = buildCoverHarness(src.surface);
  if (!Harness) {
    push('[VISIBLE]', '无法编译 compatShadowCovering（方法缺失或语法异常）');
    return problems;
  }
  const tracked = trackedFieldsOf(src.surface);
  if (tracked.size === 0) {
    push('[DEPS]', 'surface 渲染追踪字段集合为空（compatSubscribed 非 @State 且无 @Prop？）');
  }

  const init = {
    compatSubscribed: false,
    compatShadowMirror: false,
    compatShadowSurfaceId: SURFACE_ID,
    compatShadowGeneration: 1,
    compatShadowTree: idleTree
  };

  function runSequence(updates) {
    const state = Object.assign({}, init);
    let ifDeps = new Set();
    let webDeps = new Set();
    let ifMounted = false;
    let renderedRows = 0;
    let firstKind = '';
    let renderedTree = null;
    let webOpacity = 1;

    const renderIf = () => {
      const r = evalCover(Harness, state);
      ifDeps = new Set(r.accessed.filter((n) => tracked.has(n)));
      ifMounted = r.result;
      if (r.result) {
        const rr = rowsOf(state.compatShadowTree);
        renderedRows = rr.count;
        firstKind = rr.firstKind;
        renderedTree = state.compatShadowTree;
      } else {
        renderedRows = 0;
        firstKind = '';
        renderedTree = null;
      }
    };
    const renderWeb = () => {
      const r = evalCover(Harness, state);
      webDeps = new Set(r.accessed.filter((n) => tracked.has(n)));
      webOpacity = r.result ? 0 : 1;
    };

    renderIf();
    const initialDeps = Array.from(ifDeps);
    const initialCover = ifMounted;
    renderWeb();

    for (const patch of updates) {
      const changed = [];
      for (const k of Object.keys(patch)) {
        if (state[k] !== patch[k]) { state[k] = patch[k]; changed.push(k); }
      }
      if (changed.some((k) => ifDeps.has(k))) { renderIf(); }
      if (changed.some((k) => webDeps.has(k))) { renderWeb(); }
    }
    // 模拟与 compat 无关的其它状态（如 doc.ready/bodyReady）触发 Web 重建：
    // 旧缺陷下这里会把 Web 刷成 opacity(0)，而镜像挂载 if 从未重建 → 空白。
    {
      const r = evalCover(Harness, state);
      webOpacity = r.result ? 0 : 1;
    }
    return {
      state, initialDeps, initialCover, ifDeps: Array.from(ifDeps), ifMounted,
      renderedRows, firstKind, renderedTree, webOpacity
    };
  }

  const sequences = [
    ['subscribe-then-mirror', [
      { compatSubscribed: true }, { compatShadowMirror: true }, { compatShadowTree: readyTree }
    ]],
    ['mirror-before-subscribe', [
      { compatShadowMirror: true }, { compatShadowTree: readyTree }, { compatSubscribed: true }
    ]],
    ['ready-then-patch', [
      { compatSubscribed: true }, { compatShadowMirror: true }, { compatShadowTree: readyTree },
      { compatShadowTree: patchedTree }
    ]]
  ];

  for (const [name, updates] of sequences) {
    const res = runSequence(updates);
    if (res.initialCover !== false) {
      push('[DEPS]', `${name}: 初始未订阅状态 covering 必须为 false`);
    }
    if (res.initialDeps.length === 0) {
      push('[DEPS]', `${name}: 首帧渲染未收集到任何 tracked 依赖（compatSubscribed 非 @State？短路吞掉 @Prop 读取）`);
    }
    if (!res.ifMounted) {
      push('[VISIBLE]',
        `${name}: tree ready(${readyTree.nodes.length} 节点) 但镜像挂载 if 从未重建/挂载` +
        `（首帧依赖=[${res.initialDeps.join(',')}]）→ Web opacity=${res.webOpacity}，rendered rows=0（空白）`);
      continue;
    }
    if (res.renderedRows <= 0) {
      push('[VISIBLE]', `${name}: 镜像已挂载但渲染行数为 0（空白）`);
      continue;
    }
    if (res.firstKind !== 'heading') {
      push('[VISIBLE]', `${name}: 镜像首行 kind 应为 heading，实际 ${res.firstKind}`);
    }
    if (res.webOpacity !== 0) {
      push('[VISIBLE]', `${name}: covering=true 时 C 必须 opacity(0)，实际 ${res.webOpacity}`);
    }
    if (name === 'ready-then-patch') {
      const patchedRows = rowsOf(patchedTree).count;
      if (res.renderedRows !== patchedRows || res.renderedRows <= rowsReady.count) {
        push('[VISIBLE]', `${name}: patch 后镜像行数应增长到 ${patchedRows}，实际 ${res.renderedRows}`);
      }
    }
  }

  // FALLBACK：mirror=false（含仅 mirror 置假、ready 树仍在）与 unsupported 回退树都必须卸载镜像并恢复 C 可见
  {
    const base = [
      { compatSubscribed: true }, { compatShadowMirror: true }, { compatShadowTree: readyTree }
    ];
    const mirrorOff = runSequence(base.concat([{ compatShadowMirror: false }]));
    if (mirrorOff.ifMounted || mirrorOff.webOpacity !== 1) {
      push('[FALLBACK]', `compatShadowMirror=false 后必须卸载镜像并恢复 C 可见（mounted=${mirrorOff.ifMounted} opacity=${mirrorOff.webOpacity}）`);
    }
    const fb = runSequence(base.concat([{ compatShadowMirror: false, compatShadowTree: fallbackTree }]));
    if (fb.ifMounted || fb.webOpacity !== 1) {
      push('[FALLBACK]', `unsupported 回退树后必须卸载镜像并恢复 C 可见（mounted=${fb.ifMounted} opacity=${fb.webOpacity}）`);
    }
  }

  return problems;
}

// ───────────────────────────── 统一校验 ─────────────────────────────

function validate(src) {
  const problems = [];
  for (const p of staticChecks(src)) { problems.push(p); }
  try {
    for (const p of runtimeChecks(src)) { problems.push(p); }
  } catch (err) {
    problems.push(`[RUNTIME] 夹具异常: ${err && err.stack ? err.stack : String(err)}`);
  }
  return problems;
}

// ───────────────────────────── 自检：变异必红 ─────────────────────────────

const SELF_TEST_ARMS = [
  ['plain-subscribed-field', '[DEPS]', (s) => {
    s.surface = s.surface.replace('@State private compatSubscribed: boolean = false;',
      'private compatSubscribed: boolean = false;');
  }],
  ['covering-ready-check-dropped', '[DEPS]', (s) => {
    s.surface = s.surface.replace(
      "if (this.compatShadowTree.status !== 'ready' || this.compatShadowTree.nodes.length === 0) { return false; }",
      'if (this.compatShadowTree.status.length === 0) { return false; }');
  }],
  ['mirror-mount-dropped', '[MOUNT]', (s) => {
    s.surface = s.surface.replace('CompatMirrorSurface({', 'Column({');
  }],
  ['mirror-before-web', '[MOUNT]', (s) => {
    s.surface = s.surface.replace('if (this.surfaceState !== STATE_UNAVAILABLE) {\n          this.pageWeb()\n        }', '');
  }],
  ['ready-branch-not-slots', '[VISIBLE]', (s) => {
    s.mirror = s.mirror.replace('ForEach(this.slots, (slot: CompatNodeSlot): void => {',
      'ForEach([], (slot: CompatNodeSlot): void => {');
  }],
  ['rows-zero', '[VISIBLE]', (s) => {
    s.protocol = s.protocol.replace('if (visual) {', 'if (false) {');
  }],
  ['tree-watch-dropped', '[VISIBLE]', (s) => {
    s.mirror = s.mirror.replace("@Prop @Watch('onSourceChanged') tree: CompatTree",
      '@Prop tree: CompatTree');
  }],
  ['apply-rows-assign-dropped', '[VISIBLE]', (s) => {
    s.mirror = s.mirror.replace('this.slots = next;\n  }', '\n  }');
  }],
  ['nodeslot-not-observed', '[COMPONENT]', (s) => {
    s.node = s.node.replace('@Observed\nexport class CompatNodeSlot', 'export class CompatNodeSlot');
  }],
  ['fallback-mirror-ignored', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace('if (!this.compatSubscribed || !this.compatShadowMirror) { return false; }',
      'if (!this.compatSubscribed) { return false; }');
  }],
  ['vis-guard-dropped', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace('if (this.compatShadowCovering?.() === true) { return 0; }',
      'if (this.compatShadowCovering?.() === true) { return 0.5; }');
  }],
  ['render-diag-dropped', '[DIAG]', (s) => {
    s.surface = s.surface.replace('`mirror.render enabled=${enabled ? 1 : 0} status=${statusTag}`',
      '`mirror.diag enabled=${enabled ? 1 : 0} status=${statusTag}`');
  }],
  ['mirror-callback-dropped', '[DIAG]', (s) => {
    s.mirror = s.mirror.replace('this.onCompatMirrorRender(rows, firstKind, this.tree.status, this.mirrorEnabled);', '');
  }],
  ['diag-label-leak', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace('const rowCount: number = rows > 0 ? rows : 0;',
      'const rowCount: number = rows > 0 ? rows : 0;\n    const leakLabel: string = this.compatShadowTree.nodes.length > 0 ? this.compatShadowTree.nodes[0].label : \'\';\n    if (leakLabel.length < 0) { return; }');
  }],
  ['second-web-in-mirror', '[SCOPE]', (s) => {
    s.mirror += '\nconst __badWeb = Web({});\n';
  }]
];

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const problems = validate(sources);

  if (!selfTest) {
    if (problems.length > 0) {
      console.error(`✗ check-compat-mirror-visible-r53 FAIL（${problems.length} 项）`);
      for (const p of problems) { console.error(`  ${p}`); }
      process.exit(1);
    }
    console.log('PASS check-compat-mirror-visible-r53（tracked @State 订阅修复 + ready 树行数>0 + 挂载 if 脏标重建 +' +
      ' 回退恢复 C + 有界 mirror.render 诊断；旧缺陷/0 行空白均判红）');
    return;
  }

  if (problems.length > 0) {
    console.error('✗ 自检基线未通过：');
    for (const p of problems) { console.error(`  ${p}`); }
    process.exit(1);
  }
  let failed = 0;
  for (const [name, expectedTag, mutate] of SELF_TEST_ARMS) {
    const mutated = {};
    for (const key of Object.keys(sources)) { mutated[key] = sources[key]; }
    mutate(mutated);
    let out;
    try {
      out = validate(mutated);
    } catch (err) {
      out = [`[RUNTIME] harness throw: ${err && err.message ? err.message : String(err)}`];
    }
    const hit = out.some((p) => p.startsWith(expectedTag));
    if (!hit) {
      failed += 1;
      console.error(`✗ 自检变异未命中 ${expectedTag}: ${name}（actual=${out.slice(0, 3).join(' | ') || 'clean'}）`);
    }
  }
  if (failed > 0) {
    console.error(`✗ self-test 失败 ${failed}/${SELF_TEST_ARMS.length}`);
    process.exit(1);
  }
  console.log(`PASS check-compat-mirror-visible-r53 --self-test（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main().catch((err) => {
  console.error(`✗ check-compat-mirror-visible-r53 异常: ${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
});