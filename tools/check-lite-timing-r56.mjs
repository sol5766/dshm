#!/usr/bin/env node
/**
 * R56-4 门禁：lite 首开时序诊断（有界 / 脱敏 / 阶段齐全 / 默认期限不盲改 / 回退不变式）。
 *
 * 锁定：
 *   NO-BLIND-TIMEOUT  8s 默认期限（DESKTOP_SETTINGS_LITE_TIMEOUT_MS=8000）与 prop 默认值保持不变，
 *                     本轮只加观测不改默认；
 *   BUDGET            时序诊断独立预算（48 行 / 单组件）+ 单行 200 字符上限 + 毫秒上限 999999；
 *   PRIVACY           诊断只经 desktopSettingsLiteTimingLine 净化：小写 ASCII，其它字符替换 `_`；
 *                     调用点只允许内部阶段字面量与布尔/枚举/计数插值，禁止 URL / href / token / 文案 / 快照；
 *   STAGES            arm/ctl/start/url/page.begin/page.end/doc.accept/probe/snap/poll.<first|blocked|err>/ready/timeout/
 *                     fallback/vis 等阶段挂点齐全，且 probe 去重、首拍 snap 只记一次；
 *   NO-NEW-TIMER      新增 liteTiming* 方法不建任何定时器 / 轮询 / WebView / 代理 / 脚本执行；
 *   SINGLE-WEB        仍单 WebViewController / 单 javaScriptProxy / 单 setInterval / 原 onVisibleAreaChange；
 *   FALLBACK          超时仍走 tryLiteSettingsFallback('timeout') → exhausted → 同一 C restart 原地址，
 *                     fallback 无 await / 无 setTimeout / 只 restart 一次 / 不循环；R59-1 起 restart 先登记
 *                     lite 尝试/shellUrl/8s 期限，再启动 cookie 预置，最后 loadSurface；
 *   SESSION           restart 清 liteTimingSession（非 lite 重启不残留），arm 时 begin 复位 t=0 与计数；
 *   SUMMARY           timeout / fallback / ready 三行都带 summary 字段（含 vis/hpoll/pb/pe/snap/probes/polls）；
 *   DYNAMIC           真方法体离线 harness：gate 关卡、预算封顶、首拍去重、ready 判定字段、脱敏输出。
 *
 * 用法：
 *   node tools/check-lite-timing-r56.mjs
 *   node tools/check-lite-timing-r56.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  helper: 'entry/src/main/ets/desktop/DesktopSettingsLite.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  slot: 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets'
};

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      out += ch;
      i += 1;
      while (i < src.length) {
        const c = src[i];
        out += c;
        i += 1;
        if (c === '\\') {
          if (i < src.length) { out += src[i]; i += 1; }
          continue;
        }
        if (c === q) { break; }
      }
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') { i += 1; }
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { i += 1; }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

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
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return i + 1; }
    }
    i += 1;
  }
  return -1;
}

function methodSource(src, signature) {
  const start = src.indexOf(signature);
  if (start < 0) { return ''; }
  const open = src.indexOf('{', start);
  if (open < 0) { return ''; }
  const end = matchBrace(src, open);
  if (end < 0) { return ''; }
  return src.slice(start, end);
}

function methodBody(src, signature) {
  const full = methodSource(src, signature);
  if (!full) { return ''; }
  const open = full.indexOf('{');
  return full.slice(open + 1, full.length - 1);
}

function methodByPrefix(src, prefix) {
  const start = src.indexOf(prefix);
  if (start < 0) { return ''; }
  const open = src.indexOf('{', start);
  if (open < 0) { return ''; }
  const end = matchBrace(src, open);
  return end < 0 ? '' : src.slice(start, end);
}

function methodBodyByStart(src, startIndex) {
  const open = src.indexOf('{', startIndex);
  if (open < 0) { return ''; }
  const end = matchBrace(src, open);
  if (end < 0) { return ''; }
  return src.slice(open + 1, end - 1);
}

function readCall(src, startIndex) {
  const open = src.indexOf('(', startIndex);
  if (open < 0) { return null; }
  let depth = 0;
  let i = open;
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
    if (ch === '(') { depth += 1; }
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { text: src.slice(open + 1, i), end: i + 1 };
      }
    }
    i += 1;
  }
  return null;
}

function splitTopLevel(text) {
  const parts = [];
  let current = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      current += ch;
      i += 1;
      while (i < text.length) {
        const c = text[i];
        current += c;
        i += 1;
        if (c === '\\') {
          if (i < text.length) { current += text[i]; i += 1; }
          continue;
        }
        if (c === q) { break; }
      }
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      let depth = 0;
      // 简单处理：整个嵌套块原样收入当前参数
      const pair = ch === '(' ? ')' : (ch === '[' ? ']' : '}');
      while (i < text.length) {
        const c = text[i];
        current += c;
        i += 1;
        if (c === '\'' || c === '"' || c === '`') {
          const q = c;
          while (i < text.length) {
            const d = text[i];
            current += d;
            i += 1;
            if (d === '\\') { if (i < text.length) { current += text[i]; i += 1; } continue; }
            if (d === q) { break; }
          }
          continue;
        }
        if (c === ch) { depth += 1; }
        else if (c === pair) {
          depth -= 1;
          if (depth === 0) { break; }
        }
      }
      continue;
    }
    if (ch === ',') {
      parts.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim().length > 0) { parts.push(current.trim()); }
  return parts;
}

const ALLOWED_STAGES = new Set([
  'arm', 'ctl', 'start', 'url', 'url.throw', 'page.begin', 'page.end', 'page.err', 'page.http',
  'page.exit', 'doc.accept', 'probe', 'probe.deadline', 'poll.first', 'poll.blocked', 'poll.err',
  'snap', 'ready', 'timeout', 'fallback', 'nav.timeout', 'vis'
]);
const REQUIRED_STAGES = [
  'arm', 'ctl', 'start', 'url', 'page.begin', 'page.end', 'doc.accept', 'probe', 'probe.deadline',
  'poll.first', 'poll.blocked', 'snap', 'ready', 'timeout', 'fallback', 'vis'
];
const ALLOWED_INTERP = new Set([
  'this.hostVisible ? 1 : 0',
  'this.hiddenPollActive ? 1 : 0',
  'this.poolParked ? 1 : 0',
  'this.controllerAttached ? 1 : 0',
  'this.surfaceState',
  'this.canMeasureDocument() ? 1 : 0',
  'this.liteTimingBlockTag()',
  'timeoutMs',
  'initial.length > 0 ? 1 : 0',
  "this.liteTimingViaAccept ? 'accept' : 'poll'",
  'ready ? 1 : 0',
  'hasError ? 1 : 0',
  'sections ? 1 : 0',
  'seen ? 1 : 0',
  'accepted ? 1 : 0',
  'this.liteTimingProbeCount',
  'this.liteTimingPollCount',
  'event.error.getErrorCode()',
  'event.response.getResponseCode()',
  'this.compatShadowCovering?.() === true ? 1 : 0',
  'this.acceptDocument(event.url) ? 1 : 0',
  'ratio > 0 ? 1 : 0',
  'desktopSettingsLiteTimingStage(clean)'
]);

function collectDiagCalls(surface) {
  const calls = [];
  const needle = 'this.liteTimingDiag(';
  let from = 0;
  while (true) {
    const at = surface.indexOf(needle, from);
    if (at < 0) { break; }
    const parsed = readCall(surface, at + needle.length - 1);
    if (!parsed) { break; }
    const args = splitTopLevel(parsed.text);
    calls.push({ args, raw: parsed.text });
    from = parsed.end;
  }
  return calls;
}

function transpileHelper(helper) {
  const stripped = helper
    .replace(/^\s*import[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const js = stripTypeScriptTypes(stripped) +
    '\n;globalThis.__LITE_HELPER__ = { DESKTOP_SETTINGS_LITE_ENABLED, DESKTOP_SETTINGS_LITE_TIMEOUT_MS,' +
    ' DESKTOP_SETTINGS_LITE_TIMING_BUDGET, DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS,' +
    ' desktopSettingsLiteEnabled, desktopSettingsLiteReason, desktopSettingsLiteUrl,' +
    ' desktopSettingsLiteTarget, desktopSettingsLiteTimingMs, desktopSettingsLiteTimingStage,' +
    ' desktopSettingsLiteTimingLine };';
  const sandbox = {
    url: { URL: { parseURL: (value) => new URL(value) } },
    console
  };
  vm.runInNewContext(js, sandbox, { filename: 'DesktopSettingsLite.ets' });
  return sandbox.__LITE_HELPER__;
}

function makeHarness(surface, helper, options = {}) {
  const prefixes = [
    'private liteTimingGateOpen(',
    'private liteTimingDiag(',
    'private liteTimingBegin(',
    'private liteTimingBlockTag(',
    'private liteTimingProbeNote(',
    'private liteTimingSnapNote(',
    'private liteTimingSummaryFields('
  ];
  let methods = '';
  for (const prefix of prefixes) {
    const body = methodByPrefix(surface, prefix);
    if (!body) { throw new Error('missing method ' + prefix); }
    methods += '\n' + body + '\n';
  }
  const classCode = `class LiteTimingHarness {
  canMeasureDocument() { return this.canMeasure === true; }
  shellBarMode() { return false; }
  inlineMode() { return false; }
  compatShadowCovering() { return false; }
  ${methods}
}
LiteTimingHarness;`;
  const js = stripTypeScriptTypes(classCode);
  const lines = [];
  const sandbox = {
    DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS: 'settings',
    desktopSettingsLiteEnabled: options.enabled === false ? () => false : helper.desktopSettingsLiteEnabled,
    desktopSettingsLiteTimingLine: helper.desktopSettingsLiteTimingLine,
    desktopSettingsLiteTimingStage: helper.desktopSettingsLiteTimingStage,
    DESKTOP_SETTINGS_LITE_TIMING_BUDGET: helper.DESKTOP_SETTINGS_LITE_TIMING_BUDGET,
    hilog: {
      info(domain, tag, format, line) {
        lines.push({ domain, tag, format, line });
      }
    },
    Date
  };
  const Harness = vm.runInNewContext(js, sandbox, { filename: 'LiteTimingHarness.js' });
  const host = new Harness();
  Object.assign(host, {
    alive: true,
    mode: 'settings',
    shareOriginalWebStorage: true,
    liteTimingSession: false,
    liteTimingBudget: helper.DESKTOP_SETTINGS_LITE_TIMING_BUDGET,
    liteTimingStartedAt: 0,
    liteTimingLastAt: 0,
    liteTimingCount: 0,
    liteTimingPageBegin: false,
    liteTimingPageEnd: false,
    liteTimingSnapLogged: false,
    liteTimingSnapReady: false,
    liteTimingSnapError: false,
    liteTimingViaAccept: false,
    liteTimingProbeCount: 0,
    liteTimingPollCount: 0,
    liteTimingProbeLogKey: '',
    revision: 3,
    controllerAttached: true,
    hostVisible: true,
    hiddenPollActive: true,
    poolParked: false,
    shellBarPaused: false,
    readyDoc: false,
    surfaceState: 'loading',
    liteSettingsAttempt: true,
    canMeasure: true
  });
  return { host, lines, sandbox, Harness };
}

function analyze(src) {
  const problems = [];
  const bad = (tag, message) => problems.push(tag + ' ' + message);
  const { helper, surface } = src;
  const helperClean = stripComments(helper);
  const surfaceClean = stripComments(surface);

  // ── NO-BLIND-TIMEOUT：8s 默认值与 prop 默认不变 ──
  if (!/export const DESKTOP_SETTINGS_LITE_ENABLED: boolean = true;/.test(helper)) {
    bad('[NO-BLIND-TIMEOUT]', 'lite 特征开关默认 true 被改动');
  }
  if (!/export const DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;/.test(helper)) {
    bad('[NO-BLIND-TIMEOUT]', 'DESKTOP_SETTINGS_LITE_TIMEOUT_MS 必须保持 8000（本轮不盲改默认期限）');
  }
  if (!/@Prop liteSettingsTimeoutMs: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;/.test(surface)) {
    bad('[NO-BLIND-TIMEOUT]', 'surface liteSettingsTimeoutMs 默认值必须仍取 DESKTOP_SETTINGS_LITE_TIMEOUT_MS');
  }
  if (/liteSettingsTimeoutMs\s*=\s*(?!DESKTOP_SETTINGS_LITE_TIMEOUT_MS)\d+/.test(surfaceClean)) {
    bad('[NO-BLIND-TIMEOUT]', 'surface 不得硬编码新的 lite 超时常量');
  }
  // R60-1：域槽 lite 首屏期限必须复用同一 8s 常量并清理定时器（不得另起硬编码期限 / 常驻计时）。
  const slotClean = stripComments(src.slot ?? '');
  if (!slotClean.includes('const delay: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;') ||
    !/private clearLiteTimer\(\): void \{[\s\S]*?clearTimeout\(this\.liteTimer\);/.test(slotClean)) {
    bad('[NO-BLIND-TIMEOUT]', 'R60 域槽 lite 首屏期限必须复用 DESKTOP_SETTINGS_LITE_TIMEOUT_MS 并清理定时器');
  }
  if (/liteDeadline\s*=\s*[^;\n]*Date\.now\(\)\s*\+\s*\d+/.test(slotClean)) {
    bad('[NO-BLIND-TIMEOUT]', 'R60 域槽 lite 期限不得硬编码数值（必须复用 8s 期限常量）');
  }

  // ── BUDGET：常量与上限 ──
  if (!/export const DESKTOP_SETTINGS_LITE_TIMING_BUDGET: number = 48;/.test(helper)) {
    bad('[BUDGET]', 'DESKTOP_SETTINGS_LITE_TIMING_BUDGET 必须为 48');
  }
  if (!/export const DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS: number = 200;/.test(helper)) {
    bad('[BUDGET]', 'DESKTOP_SETTINGS_LITE_TIMING_MAX_CHARS 必须为 200');
  }
  for (const fn of ['desktopSettingsLiteTimingMs', 'desktopSettingsLiteTimingStage', 'desktopSettingsLiteTimingLine']) {
    if (!new RegExp('export function ' + fn + '\\(').test(helper)) {
      bad('[BUDGET]', '缺 helper 函数 ' + fn);
    }
  }
  if (/1000000|9999999/.test(helperClean)) {
    bad('[BUDGET]', '毫秒上限疑似被放大');
  }
  if (!/private liteTimingBudget: number = DESKTOP_SETTINGS_LITE_TIMING_BUDGET;/.test(surface)) {
    bad('[BUDGET]', 'surface 未使用独立预算 DESKTOP_SETTINGS_LITE_TIMING_BUDGET');
  }
  if (/@(?:State|Prop|Watch)[^\n]*liteTiming/.test(surface)) {
    bad('[BUDGET]', 'liteTiming 状态不得成为 @State/@Prop/@Watch（避免额外重建/重置）');
  }

  // ── PRIVACY：净化 helper 与调用点 ──
  const helperDanger = ['hilog', 'setTimeout', 'setInterval', 'webview', 'fetch(', 'WebviewController'];
  for (const word of helperDanger) {
    if (helperClean.includes(word)) {
      bad('[PRIVACY]', 'helper 不应引用 ' + word);
    }
  }
  const diagBody = methodBody(surface, 'private liteTimingDiag(stage: string, fields: string): void {');
  if (!diagBody) {
    bad('[PRIVACY]', '缺 liteTimingDiag');
  } else {
    const cleanDiag = stripComments(diagBody);
    if (!cleanDiag.includes("hilog.info(0x0D5A, 'DshLiteTiming', 'surface.lite.%{public}s', line);")) {
      bad('[PRIVACY]', '时序诊断必须走 DshLiteTiming / surface.lite.%{public}s 单行输出');
    }
    if (!cleanDiag.includes('desktopSettingsLiteTimingLine(stage, offset, delta,')) {
      bad('[PRIVACY]', '诊断行必须经 desktopSettingsLiteTimingLine 净化');
    }
    for (const word of ['JSON.stringify', 'shellUrl', 'launchUrl', 'href', 'token', 'snapshot', 'event.', 'loadUrl', 'runJavaScript']) {
      if (cleanDiag.includes(word)) {
        bad('[PRIVACY]', 'liteTimingDiag 不得触碰 ' + word);
      }
    }
    if (!cleanDiag.includes('this.liteTimingBudget <= 0')) {
      bad('[BUDGET]', 'liteTimingDiag 缺预算耗尽早退');
    }
    if (!cleanDiag.includes('this.liteTimingBudget -= 1;')) {
      bad('[BUDGET]', 'liteTimingDiag 缺预算递减');
    }
    if (!cleanDiag.includes('Date.now()')) {
      bad('[STAGES]', 'liteTimingDiag 缺时间戳');
    }
  }
  const gateBody = methodBody(surface, 'private liteTimingGateOpen(): boolean {');
  if (!gateBody) {
    bad('[PRIVACY]', '缺 liteTimingGateOpen');
  } else {
    for (const piece of ['desktopSettingsLiteEnabled()', "this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS",
      '!this.shareOriginalWebStorage', 'this.alive', 'this.liteTimingSession']) {
      if (!gateBody.includes(piece)) {
        bad('[PRIVACY]', 'liteTimingGateOpen 缺关卡 ' + piece);
      }
    }
  }

  // 所有 liteTiming* 方法：无新增定时器 / WebView / 代理 / 脚本执行
  const timingMethodNames = [...surface.matchAll(/private (liteTiming\w+)\(/g)].map((m) => m[1]);
  if (timingMethodNames.length < 7) {
    bad('[NO-NEW-TIMER]', 'liteTiming 方法不足（实际 ' + timingMethodNames.length + '）');
  }
  for (const name of new Set(timingMethodNames)) {
    const at = surface.indexOf('private ' + name + '(');
    if (at < 0) { continue; }
    const body = stripComments(methodBodyByStart(surface, at));
    for (const word of ['setTimeout', 'setInterval', 'webview', 'WebviewController', 'javaScriptProxy',
      'loadUrl', 'runJavaScript', 'fetch(']) {
      if (body.includes(word)) {
        bad('[NO-NEW-TIMER]', name + ' 不得包含 ' + word);
      }
    }
  }

  // 调用点：阶段字面量白名单 + 字段插值白名单 + 禁止外部数据
  const diagCalls = collectDiagCalls(surface);
  const stages = new Set();
  for (const call of diagCalls) {
    const [stageArg, ...rest] = call.args;
    if (!/^'[a-z][a-z0-9.]*'$/.test(stageArg || '')) {
      bad('[STAGES]', 'liteTimingDiag 阶段必须是内部字面量: ' + (stageArg || ''));
      continue;
    }
    const stage = stageArg.slice(1, -1);
    if (!ALLOWED_STAGES.has(stage)) {
      bad('[STAGES]', '未知时序阶段 ' + stage);
    }
    stages.add(stage);
    const expr = rest.join(',');
    if (!expr) {
      bad('[PRIVACY]', stage + ' 缺字段表达式');
      continue;
    }
    let scan = expr
      .replace(/event\.error\.getErrorCode\(\)/g, '0')
      .replace(/event\.response\.getResponseCode\(\)/g, '0')
      .replace(/this\.acceptDocument\(event\.url\) \? 1 : 0/g, '0');
    for (const word of ['url', 'Url', 'href', 'token', 'secret', 'label', 'text', 'snapshot',
      'event.', 'JSON', 'String(', 'launch', 'shellUrl', 'origin', '.error', 'getErrorCode', 'getResponseCode']) {
      if (scan.includes(word)) {
        bad('[PRIVACY]', stage + ' 字段表达式含禁止标记 ' + word);
      }
    }
    const interps = [...expr.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1].trim());
    for (const inner of interps) {
      if (!ALLOWED_INTERP.has(inner)) {
        bad('[PRIVACY]', stage + ' 插值不在白名单: ' + inner);
      }
    }
    if (stage === 'fallback' && !expr.includes('desktopSettingsLiteTimingStage(clean)')) {
      bad('[PRIVACY]', 'fallback 原因必须经 desktopSettingsLiteTimingStage 净化');
    }
    if ((stage === 'timeout' || stage === 'fallback' || stage === 'ready') &&
      !expr.includes('this.liteTimingSummaryFields()')) {
      bad('[SUMMARY]', stage + ' 必须带 summary 字段');
    }
  }
  for (const stage of REQUIRED_STAGES) {
    if (!stages.has(stage)) {
      bad('[STAGES]', '缺阶段 ' + stage);
    }
  }

  // summary 字段集合
  const summary = methodBody(surface, 'private liteTimingSummaryFields(): string {');
  for (const key of ['att=', 'vis=', 'hpoll=', 'pool=', 'pb=', 'pe=', 'ap=', 'snap=', 'sready=', 'serr=',
    'can=', 'sb=', 'probes=', 'polls=']) {
    if (!summary.includes(key)) {
      bad('[SUMMARY]', 'summary 缺字段 ' + key);
    }
  }
  if (!/liteTimingSummaryFields\(\): string \{[\s\S]*?return/.test(surface)) {
    bad('[SUMMARY]', '缺 liteTimingSummaryFields 返回');
  }

  // ── STAGES：挂点位置与 ready 判定 ──
  if (!/this\.liteTimingBegin\(revision, timeoutMs\);\s*\n\s*this\.liteSettingsTimer = setTimeout/.test(
    methodBody(surface, 'private armLiteSettingsDeadline(revision: number, liteTarget: string): void {'))) {
    bad('[STAGES]', 'armLiteSettingsDeadline 必须先用 begin 建立 t=0 基准再武装 timer');
  }
  const timeoutBody = methodBody(surface, 'private armLiteSettingsDeadline(revision: number, liteTarget: string): void {');
  if (!timeoutBody.includes("this.liteTimingDiag('timeout',")) {
    bad('[STAGES]', 'timeout 回调缺时序总结');
  }
  if (!/liteSettingsAttempt = false;[\s\S]*?clearLiteSettingsDeadline\(\);[\s\S]*?this\.liteTimingDiag\('ready'/.test(
    methodBody(surface, 'private confirmLiteSettingsReady(): void {'))) {
    bad('[STAGES]', 'confirmLiteSettingsReady 必须先停期限并清 attempt，再记 ready 时序');
  }
  const probeBody = methodBody(surface, 'private async probeSurfaceBridge(run: number, epoch: number, serial: number): Promise<void> {');
  if (!probeBody.includes('this.liteTimingProbeCount += 1;') ||
    !probeBody.includes('this.liteTimingProbeNote(probeSeen, probeReady, probeError, probeSections, accepted.length > 0);')) {
    bad('[STAGES]', 'probeSurfaceBridge 缺探针计数/首拍记录');
  }
  const consumeBody = methodBody(surface, 'private consume(text: string, moveAck: number = 0): void {');
  if (!consumeBody.includes('this.liteTimingSnapNote(snapshot.ready === true, snapshot.error.length > 0,') ||
    !consumeBody.includes('snapshot.sections.length > 0);')) {
    bad('[STAGES]', 'consume 首拍必须记录 snap（ready/err/sections 布尔）');
  }
  if (!consumeBody.includes('this.confirmLiteSettingsReady();')) {
    bad('[STAGES]', 'consume 仍必须调用 confirmLiteSettingsReady()');
  }
  const pollBody = methodBody(surface, 'private async poll(): Promise<void> {');
  if (!pollBody.includes("this.liteTimingDiag('poll.blocked',")) {
    bad('[STAGES]', 'poll 闸门挡住时必须记 poll.blocked（只首次）');
  }
  if (!pollBody.includes('this.liteTimingPollCount += 1;') || !pollBody.includes("this.liteTimingDiag('poll.first',")) {
    bad('[STAGES]', 'poll 首拍必须计数并记 poll.first');
  }
  if (!pollBody.includes('if (!this.alive || (!this.canMeasureDocument() && !coverProbeAllowed) || !this.readyDoc) {')) {
    bad('[STAGES]', 'poll 原测量闸门被改动');
  }
  const visBlock = surface.slice(surface.indexOf('.onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {'));
  if (!visBlock.startsWith('.onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {') ||
    !visBlock.includes('this.hostVisible = isVisible || ratio > 0;') ||
    !visBlock.includes("this.liteTimingDiag('vis',") ||
    !visBlock.includes('if (this.canMeasureDocument()) {') ||
    !visBlock.includes('this.startPolling();')) {
    bad('[STAGES]', 'onVisibleAreaChange 可见性/轮询语义或 vis 时序挂点缺失');
  }
  if (!surface.includes("this.liteTimingDiag('snap',") || !surface.includes("this.liteTimingSnapLogged = true;")) {
    bad('[STAGES]', '首拍快照必须去重（liteTimingSnapLogged）');
  }
  if (!surface.includes('this.liteTimingProbeLogKey = key;')) {
    bad('[STAGES]', '探针日志必须按状态去重（liteTimingProbeLogKey）');
  }

  // ── SINGLE-WEB ──
  const count = (needle) => surface.split(needle).length - 1;
  if (count('new webview.WebviewController') !== 1) {
    bad('[SINGLE-WEB]', '必须仍是单 WebViewController（实际 ' + count('new webview.WebviewController') + '）');
  }
  if (count('.javaScriptProxy(') !== 1) {
    bad('[SINGLE-WEB]', '必须仍是单 javaScriptProxy（实际 ' + count('.javaScriptProxy(') + '）');
  }
  if (count('setInterval(') !== 1) {
    bad('[SINGLE-WEB]', '不得新增第二份持续轮询（setInterval 数量 ' + count('setInterval(') + '）');
  }
  if (count('.onVisibleAreaChange([0.0, 1.0],') !== 1) {
    bad('[SINGLE-WEB]', 'onVisibleAreaChange 数量异常');
  }

  // ── FALLBACK / SESSION ──
  const restartBody = methodBody(surface, 'private restart(): void {');
  if (!restartBody.includes('this.liteTimingSession = false;')) {
    bad('[SESSION]', 'restart 必须清 liteTimingSession');
  }
  const restartBranch = /if \(liteTarget\.length > 0\) \{\s*\n\s*this\.liteSettingsAttempt = true;\s*\n\s*this\.shellUrl = liteTarget;\s*\n\s*this\.armLiteSettingsDeadline\(this\.revision, liteTarget\);\s*\n\s*\} else \{\s*\n\s*this\.shellUrl = target;\s*\n\s*\}/.exec(restartBody);
  if (!restartBranch) {
    bad('[FALLBACK]', 'restart lite/原地址分支被改动');
  }
  const authCallAt = restartBody.indexOf('this.startLiteSettingsAuth(this.revision, liteTarget);');
  const branchEndAt = restartBranch ? restartBranch.index + restartBranch[0].length : -1;
  const restartLoadAt = restartBody.indexOf('this.loadSurface();');
  if (!(authCallAt > branchEndAt && restartLoadAt > authCallAt)) {
    bad('[FALLBACK]', 'restart 必须先登记 lite 尝试/shellUrl/8s 期限，再启动 cookie 预置，最后 loadSurface（R59-1）');
  }
  const fallbackBody = methodBody(surface, 'private tryLiteSettingsFallback(reason: string): boolean {');
  if (!fallbackBody) {
    bad('[FALLBACK]', '缺 tryLiteSettingsFallback');
  } else {
    if (!fallbackBody.includes('this.liteSettingsExhausted = true;') ||
      !fallbackBody.includes('this.liteSettingsAttempt = false;')) {
      bad('[FALLBACK]', 'fallback 必须置 exhausted 并清 attempt');
    }
    const exhaustedAt = fallbackBody.indexOf('this.liteSettingsExhausted = true;');
    const restartAt = fallbackBody.indexOf('this.restart();');
    if (restartAt < 0 || exhaustedAt < 0 || exhaustedAt > restartAt) {
      bad('[FALLBACK]', 'fallback 必须先置 exhausted 再 restart');
    }
    if ((fallbackBody.match(/this\.restart\(\);/g) || []).length !== 1) {
      bad('[FALLBACK]', 'fallback 只允许 restart 一次（无循环）');
    }
    if (/\bawait\b|\basync\b|setTimeout|setInterval|loadUrl|WebviewController/.test(fallbackBody)) {
      bad('[FALLBACK]', 'fallback 必须同步快速（无 await/timer/新加载器）');
    }
    if (!fallbackBody.includes("this.liteTimingDiag('fallback',")) {
      bad('[FALLBACK]', 'fallback 缺时序总结行');
    }
    if (!fallbackBody.includes("desktopSettingsLiteReason('lite-' + reason)")) {
      bad('[FALLBACK]', 'fallback 原因净化缺失');
    }
  }
  const timeoutCb = methodBody(surface, 'private armLiteSettingsDeadline(revision: number, liteTarget: string): void {');
  if (!timeoutCb.includes("this.tryLiteSettingsFallback('timeout');")) {
    bad('[FALLBACK]', '超时仍必须调用 tryLiteSettingsFallback(timeout)');
  }

  // ── DYNAMIC：真方法体离线 harness ──
  try {
    const helperExports = transpileHelper(helper);
    const { host, lines } = makeHarness(surface, helperExports);
    host.liteTimingBegin(3, 8000);
    if (lines.length !== 1) {
      bad('[DYNAMIC]', 'begin 应输出 1 行 arm（实际 ' + lines.length + '）');
    } else {
      const first = lines[0];
      if (first.tag !== 'DshLiteTiming' || first.format !== 'surface.lite.%{public}s') {
        bad('[DYNAMIC]', '日志 tag/format 不符合 DshLiteTiming / surface.lite.%{public}s');
      }
      if (!/^arm t=\d+ d=\d+ rev=3 n=1 att=1 vis=1 hpoll=1 pool=0 can=1 to=8000$/.test(first.line)) {
        bad('[DYNAMIC]', 'arm 行格式不符: ' + first.line);
      }
    }
    // 预算封顶
    const capped = makeHarness(surface, helperExports);
    capped.host.liteTimingBudget = 2;
    capped.host.liteTimingBegin(3, 8000);
    capped.host.liteTimingDiag('ctl', 'vis=1');
    capped.host.liteTimingDiag('start', 'vis=1');
    capped.host.liteTimingDiag('url', 'vis=1');
    if (capped.lines.length !== 2) {
      bad('[DYNAMIC]', '预算封顶失效（期望 2 行，实际 ' + capped.lines.length + '）');
    }
    // gate 关卡
    for (const [label, mutate] of [
      ['mode', (h) => { h.mode = 'sidebar'; }],
      ['share', (h) => { h.shareOriginalWebStorage = false; }],
      ['alive', (h) => { h.alive = false; }],
      ['session', (h) => { h.liteTimingSession = false; }]
    ]) {
      const off = makeHarness(surface, helperExports);
      off.host.liteTimingSession = true;
      mutate(off.host);
      off.host.liteTimingDiag('ctl', 'vis=1');
      if (off.lines.length !== 0) {
        bad('[DYNAMIC]', 'gate 关卡失效: ' + label);
      }
    }
    const disabled = makeHarness(surface, helperExports, { enabled: false });
    disabled.host.liteTimingSession = true;
    disabled.host.liteTimingDiag('ctl', 'vis=1');
    if (disabled.lines.length !== 0) {
      bad('[DYNAMIC]', '特征开关关闭仍输出时序诊断');
    }
    // 探针去重 + 状态变化 + 次数
    const probe = makeHarness(surface, helperExports);
    probe.host.liteTimingSession = true;
    probe.host.liteTimingStartedAt = Date.now();
    probe.host.liteTimingProbeCount = 1;
    probe.host.liteTimingProbeNote(false, false, false, false, false);
    probe.host.liteTimingProbeNote(false, false, false, false, false);
    if (probe.lines.length !== 1) {
      bad('[DYNAMIC]', 'probe 相同状态必须去重（实际 ' + probe.lines.length + ' 行）');
    }
    probe.host.liteTimingProbeCount = 2;
    probe.host.liteTimingProbeNote(true, false, true, false, false);
    if (probe.lines.length !== 2 || !/^probe t=\d+ d=\d+ rev=3 n=\d+ n=2 seen=1 ready=0 err=1 sec=0 ok=0/.test(probe.lines[1].line)) {
      bad('[DYNAMIC]', 'probe 状态变化未输出或字段不符: ' + (probe.lines[1] && probe.lines[1].line));
    }
    probe.host.liteSettingsAttempt = false;
    probe.host.liteTimingProbeNote(true, true, false, true, true);
    if (probe.lines.length !== 2) {
      bad('[DYNAMIC]', '非 lite 尝试不得输出 probe');
    }
    // 首拍 snap 只记一次
    const snap = makeHarness(surface, helperExports);
    snap.host.liteTimingSession = true;
    snap.host.liteTimingStartedAt = Date.now();
    snap.host.liteTimingSnapNote(false, true, false);
    snap.host.liteTimingSnapNote(true, false, true);
    if (snap.lines.length !== 1 || !snap.lines[0].line.includes('snap ') ||
      !snap.lines[0].line.includes('via=poll ready=0 err=1 sec=0')) {
      bad('[DYNAMIC]', 'snap 首拍去重/字段不符: ' + (snap.lines[0] && snap.lines[0].line));
    }
    const snapAccept = makeHarness(surface, helperExports);
    snapAccept.host.liteTimingSession = true;
    snapAccept.host.liteTimingStartedAt = Date.now();
    snapAccept.host.liteTimingViaAccept = true;
    snapAccept.host.liteTimingSnapNote(false, false, false);
    if (snapAccept.lines.length !== 1 || !snapAccept.lines[0].line.includes('via=accept')) {
      bad('[DYNAMIC]', 'accept 路径 via 枚举不符');
    }
    // ready 判定 summary 字段
    const ready = makeHarness(surface, helperExports);
    ready.host.liteTimingSession = true;
    ready.host.liteTimingStartedAt = Date.now();
    ready.host.liteSettingsAttempt = false;
    ready.host.liteTimingSnapLogged = true;
    ready.host.liteTimingSnapReady = true;
    ready.host.liteTimingPageBegin = true;
    ready.host.liteTimingPageEnd = true;
    ready.host.liteTimingProbeCount = 3;
    ready.host.liteTimingPollCount = 2;
    ready.host.liteTimingDiag('ready', ready.host.liteTimingSummaryFields());
    if (ready.lines.length !== 1 || !/^ready t=\d+ d=\d+ rev=3 n=1 att=1 vis=1 hpoll=1 pool=0 pb=1 pe=1 ap=0 snap=1 sready=1 serr=0 can=1 sb=other probes=3 polls=2$/
      .test(ready.lines[0].line)) {
      bad('[DYNAMIC]', 'ready summary 字段不符: ' + (ready.lines[0] && ready.lines[0].line));
    }
    // 脱敏：注入 URL / 大小写 / 中文 / 控制字符 / 超长
    const dirty = helperExports.desktopSettingsLiteTimingLine(
      'ARM/恶意', 12.6, -5,
      'why=https://user:PASS@host.example/path?token=SECRET&x=1 文案\u0007 ' + 'a'.repeat(400));
    if (!/^arm t=13 d=0 /.test(dirty)) {
      bad('[PRIVACY]', 'helper 阶段/毫秒净化不符: ' + dirty.slice(0, 40));
    }
    if (dirty.length > 200) {
      bad('[PRIVACY]', 'helper 未截断到 200 字符（实际 ' + dirty.length + '）');
    }
    if (/[A-Z\u4e00-\u9fff@?&"'\n\u0007]/.test(dirty)) {
      bad('[PRIVACY]', 'helper 输出仍含大写/中文/URL 标点/控制字符: ' + dirty.slice(0, 80));
    }
    if (!/^[a-z0-9 .=:_-]+$/.test(dirty)) {
      bad('[PRIVACY]', 'helper 输出字符集越界: ' + dirty.slice(0, 80));
    }
    if (dirty.includes('://') || dirty.includes('token=secret')) {
      bad('[PRIVACY]', 'helper 输出仍像 URL/凭据对');
    }
    const clamps = [
      helperExports.desktopSettingsLiteTimingMs(Infinity),
      helperExports.desktopSettingsLiteTimingMs(NaN),
      helperExports.desktopSettingsLiteTimingMs(-3),
      helperExports.desktopSettingsLiteTimingMs(1e12),
      helperExports.desktopSettingsLiteTimingMs(2.5)
    ];
    if (JSON.stringify(clamps) !== JSON.stringify([0, 0, 0, 999999, 3])) {
      bad('[PRIVACY]', '毫秒归一不符: ' + JSON.stringify(clamps));
    }
    if (helperExports.desktopSettingsLiteTimingStage('') !== 'unknown' ||
      helperExports.desktopSettingsLiteTimingStage('../Up') !== '..up' ||
      helperExports.desktopSettingsLiteTimingStage('x'.repeat(40)).length !== 24) {
      bad('[PRIVACY]', '阶段名净化不符');
    }
  } catch (error) {
    bad('[DYNAMIC]', '离线 harness 执行失败: ' + (error && error.message ? error.message : error));
  }

  return problems;
}

const MUTATIONS = [
  ['timeout-default-changed', '[NO-BLIND-TIMEOUT]', (s) => {
    s.helper = s.helper.replace('DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 8000;', 'DESKTOP_SETTINGS_LITE_TIMEOUT_MS: number = 3000;');
  }],
  ['timing-budget-constant-changed', '[BUDGET]', (s) => {
    s.helper = s.helper.replace('DESKTOP_SETTINGS_LITE_TIMING_BUDGET: number = 48;', 'DESKTOP_SETTINGS_LITE_TIMING_BUDGET: number = 999;');
  }],
  ['budget-guard-removed', '[BUDGET]', (s) => {
    s.surface = s.surface.replace('if (!this.liteTimingGateOpen() || this.liteTimingBudget <= 0) { return; }',
      'if (!this.liteTimingGateOpen()) { return; }');
  }],
  ['privacy-url-added', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace("this.liteTimingDiag('start', `vis=${this.hostVisible ? 1 : 0}` +",
      "this.liteTimingDiag('start', `vis=${this.hostVisible ? 1 : 0} url=${this.shellUrl}` +");
  }],
  ['privacy-unlisted-interp', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace("this.liteTimingDiag('ctl', `vis=${this.hostVisible ? 1 : 0}` +",
      "this.liteTimingDiag('ctl', `vis=${this.hostVisible ? 1 : 0} x=${this.launchUrl}` +");
  }],
  ['timer-added-in-diag', '[NO-NEW-TIMER]', (s) => {
    s.surface = s.surface.replace('this.liteTimingBudget -= 1;',
      'this.liteTimingBudget -= 1;\n    setTimeout((): void => {}, 1);');
  }],
  ['second-interval-added', '[SINGLE-WEB]', (s) => {
    s.surface = s.surface.replace('this.startPolling();\n    if (initial.length > 0) {',
      'setInterval((): void => {}, 1000);\n    this.startPolling();\n    if (initial.length > 0) {');
  }],
  ['probe-stage-removed', '[STAGES]', (s) => {
    s.surface = s.surface.replace('this.liteTimingProbeNote(probeSeen, probeReady, probeError, probeSections, accepted.length > 0);', '');
  }],
  ['vis-hook-removed', '[STAGES]', (s) => {
    s.surface = s.surface.replace("this.liteTimingDiag('vis', `v=${this.hostVisible ? 1 : 0} ratio=${ratio > 0 ? 1 : 0}` +",
      "void (0 +");
  }],
  ['fallback-timing-removed', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace("this.liteTimingDiag('fallback', `why=${desktopSettingsLiteTimingStage(clean)} ` +\n        this.liteTimingSummaryFields());",
      '');
  }],
  ['timeout-summary-dropped', '[SUMMARY]', (s) => {
    s.surface = s.surface.replace("this.liteTimingDiag('timeout', `to=${timeoutMs} ` + this.liteTimingSummaryFields());",
      "this.liteTimingDiag('timeout', `to=${timeoutMs}`);");
  }],
  ['session-reset-removed', '[SESSION]', (s) => {
    // R57-1 在 restart 的 attempt 复位后新增 liteSettingsDeferred 复位；变异仍只删 liteTimingSession 复位。
    s.surface = s.surface.replace('this.liteSettingsAttempt = false;\n    this.liteSettingsDeferred = false;\n    this.liteTimingSession = false;',
      'this.liteSettingsAttempt = false;\n    this.liteSettingsDeferred = false;');
  }],
  ['fallback-async-added', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace('private tryLiteSettingsFallback(reason: string): boolean {',
      'private async tryLiteSettingsFallback(reason: string): Promise<boolean> {');
  }],
  ['restart-auth-order-regressed', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace(
      '    const liteTarget: string = this.liteSettingsTarget();\n    if (liteTarget.length > 0) {',
      '    const liteTarget: string = this.liteSettingsTarget();\n    this.startLiteSettingsAuth(this.revision, liteTarget);\n    if (liteTarget.length > 0) {');
  }],
  ['r60-domain-timeout-hardcoded', '[NO-BLIND-TIMEOUT]', (s) => {
    s.slot = s.slot.replace('const delay: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;', 'const delay: number = 8000;');
  }]
];

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const src = loadSources();
  const problems = analyze(src);
  if (problems.length > 0) {
    console.error('FAIL check-lite-timing-r56（' + problems.length + ' 项）');
    for (const problem of problems.slice(0, 40)) { console.error('  ✗ ' + problem); }
    process.exit(1);
  }
  if (!selfTest) {
    console.log('PASS check-lite-timing-r56（R56-4：lite 首开时序诊断有界/脱敏/阶段齐全，8s 默认期限未盲改，单 Web/单 proxy/单 interval 与 fallback 不变式保留）');
    return;
  }
  const failed = [];
  for (const [name, tag, mutate] of MUTATIONS) {
    const clone = { helper: src.helper, surface: src.surface, slot: src.slot };
    mutate(clone);
    if (clone.helper === src.helper && clone.surface === src.surface && clone.slot === src.slot) {
      failed.push(name + ': 变异未命中');
      continue;
    }
    const found = analyze(clone);
    if (!found.some((problem) => problem.startsWith(tag))) {
      failed.push(name + ': 未命中期望标签 ' + tag + '（actual=' + (found.slice(0, 2).join(' | ') || 'clean') + '）');
    }
  }
  if (failed.length > 0) {
    console.error('FAIL check-lite-timing-r56 --self-test（' + failed.length + '/' + MUTATIONS.length + ' 变异失守）');
    for (const line of failed) { console.error('  ✗ 自检变异未命中( ' + line + ' )'); }
    process.exit(1);
  }
  console.log('PASS check-lite-timing-r56 --self-test（' + MUTATIONS.length + ' 个脱敏/阶段/预算/超时/回退变异全部判红）');
}

main().catch((error) => {
  console.error('FAIL check-lite-timing-r56: ' + (error && error.stack ? error.stack : error));
  process.exit(1);
});