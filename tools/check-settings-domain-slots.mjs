#!/usr/bin/env node
/**
 * 门禁：settings / connectors 域台账 ↔ 槽位契约 ↔ 原版渲染点 的三边对账。
 *
 * 【解决什么】本域 17 槽分布在四类真实宿主里（设置窗口 chrome / 设置分区正文 /
 * 插件管理器页签 / 首启弹窗）。只靠"槽名像设置"就标 native，会把原生自绘冒充原版承载；
 * 反过来，把已有对应位置的分区正文也一并回退，则白丢已经能做的承载面。这里把
 * `tools/lib/settings-domain-slots.mjs` 的事实表当唯一台账：
 *
 *   · 契约里本域每一槽都必须有台账行（新增/改名的槽会判红，逼着先写清宿主与锚点）；
 *   · 台账判 `fallback` ⇒ 契约必须是 `webui-fallback`（且 note 非空）；
 *     台账判 `native`   ⇒ 契约必须 `native`、有 mode，并且 anchor 同时写宿主 `client.js`
 *     与 ArkUI 挂载文件（与 check-webui-slot-contract 的双登记同口径）；
 *   · 有的解包核心树时，台账 `anchor` 必须在所声明的 stock 文件里**恰好命中一次**——
 *     上游换版 / 改名会立刻判红，而不是让原生挂在已经不存在的点上。
 *
 * 【怎么查】`node tools/check-settings-domain-slots.mjs`
 *           `--self-test` 变异体：台账与契约矛盾、漏登、重复、锚点漂移、native 缺 target、
 *           契约多出本域槽、mode 缺一侧，七类都必须判红。
 *   · 另对最近 settings 实现做源码级 / 行为级断言：`settings.section.icon` 必须在
 *     `desktopNavCell` 的已注册行（空态保留原生图标）、原生分区 id 到原版行 id 与
 *     `plugin-section:` 映射、provider-card 精确 key 不许回退其他 key、设置入口限定在
 *     原版账号菜单链路而非全页第一个 dialog 按钮。
 *
 *   核心树查找顺序：`DSHM_CORE_ROOT` → 本仓 `dist/core/work` → 同级原仓
 *   `../dshm-native-web-menus`。都没有时**只跳过锚点存在性**，台账/契约对账照跑。
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import {
  SETTINGS_DOMAIN_SLOTS,
  settingsDomainSlotIds
} from './lib/settings-domain-slots.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const HOST_CLIENT = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const SURFACE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets');
const SETTINGS_PANE = join(ROOT, 'entry', 'src', 'main', 'ets', 'view', 'SettingsPane.ets');
const SETTINGS_DOMAIN_ETS = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopSettingsDomainSlot.ets');
const PLUGIN_SECTIONS_ETS = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginSections.ets');

/** 本域 id 的形状：settings.* / connectors.* / connector.account（工厂）。 */
const DOMAIN_ID = /^(settings\.|connectors\.|connector\.account$)/;
const DOMAIN_MODES = new Set(['settings-domain']);

function readModes() {
  const host = readFileSync(HOST_CLIENT, 'utf8');
  const surface = readFileSync(SURFACE, 'utf8');
  const hostModes = new Set();
  for (const hit of host.matchAll(/const MODE_[A-Z0-9_]+\s*=\s*'([^']+)'/g)) { hostModes.add(hit[1]); }
  const surfaceModes = new Set();
  for (const hit of surface.matchAll(/export const DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+:\s*string\s*=\s*'([^']+)'/g)) {
    surfaceModes.add(hit[1]);
  }
  return { hostModes, surfaceModes };
}

/** 找到一个可读的解包核心树根（只在做锚点存在性时用）。 */
function findCoreRoot() {
  const bases = [];
  if (typeof process.env.DSHM_CORE_ROOT === 'string' && process.env.DSHM_CORE_ROOT.length > 0) {
    bases.push(process.env.DSHM_CORE_ROOT);
  }
  bases.push(join(ROOT, 'dist', 'core', 'work'));
  // 同级只读原仓（本仓是它的域快照时，核心树只在原仓里）。
  bases.push(join(ROOT, '..', '..', 'dshm-native-web-menus', 'dist', 'core', 'work'));
  for (const base of bases) {
    if (!existsSync(base)) continue;
    // 允许直接给 @deepseek-ai 目录。
    if (existsSync(join(base, 'dsh-client-ui-settings-general'))) return base;
    let names = [];
    try { names = readdirSync(base); } catch (error) { continue; }
    for (const name of names) {
      if (!name.startsWith('dsh-core-')) continue;
      const scoped = join(base, name, 'node_modules', '@deepseek-ai');
      if (existsSync(join(scoped, 'dsh-client-ui-settings-general'))) return scoped;
    }
  }
  return '';
}

/**
 * 纯校验：台账自洽 + 与契约对账 + （可选）原版锚点存在性。
 * @param ledger - 台账数组。
 * @param contract - 已解析的契约对象。
 * @param modes - 宿主/ArkUI 两侧的模式常量集合。
 * @param coreRoot - 解包核心树根；空串 = 跳过锚点存在性。
 * @returns {string[]} 错误串数组（空 = 通过）。
 */
export function validate(ledger, contract, modes, coreRoot) {
  const errors = [];
  if (!Array.isArray(ledger) || ledger.length === 0) { return ['台账为空']; }
  if (contract === null || typeof contract !== 'object') { return ['契约不是对象']; }

  const seen = new Set();
  for (const row of ledger) {
    const id = typeof row?.id === 'string' ? row.id : '';
    if (id.length === 0) { errors.push('台账行缺 id'); continue; }
    if (!DOMAIN_ID.test(id)) { errors.push(`台账 ${id} 不属于本域（settings.* / connectors.* / connector.account）`); }
    if (seen.has(id)) { errors.push(`台账 ${id} 重复`); }
    seen.add(id);
    if (typeof row.stock !== 'string' || row.stock.length === 0) { errors.push(`台账 ${id} 缺 stock 文件`); }
    if (typeof row.anchor !== 'string' || row.anchor.trim().length < 8) { errors.push(`台账 ${id} 的 anchor 过短`); }
    if (row.verdict !== 'native' && row.verdict !== 'fallback' && row.verdict !== 'pending') {
      errors.push(`台账 ${id} 的 verdict 非法：${String(row.verdict)}`);
    }
    if (typeof row.reason !== 'string' || row.reason.trim().length < 8) { errors.push(`台账 ${id} 没写清理由（reason）`); }
    if ((row.verdict === 'native' || row.verdict === 'pending') &&
      (typeof row.target !== 'string' || row.target.trim().length < 4)) {
      errors.push(`台账 ${id} 判 ${row.verdict} 却没写原生位置（target）`);
    }
  }

  const rows = [...(contract.slots ?? []), ...(contract.factories ?? [])];
  const byId = new Map();
  for (const row of rows) {
    if (typeof row?.id === 'string') { byId.set(row.id, row); }
  }
  for (const [id, row] of byId.entries()) {
    // 已经由既有 settings 模式承载的 settings.section / settings.general.* 不归本台账；
    // 本台账要求两类槽都必须有台账行：
    //   · 仍在回退的本域槽（webui-fallback）；
    //   · 已由本域 settings-domain 模式承载的 native 槽。
    // 只查回退行会漏掉“契约已是 native、台账却没登记”的整槽，等于把宿主与锚点证据丢了。
    const ownedByLedger = row.surface === 'webui-fallback'
      || (row.surface === 'native' && DOMAIN_MODES.has(row.mode));
    if (DOMAIN_ID.test(id) && ownedByLedger && !seen.has(id)) {
      const kind = row.surface === 'native' ? `native/${String(row.mode)}` : 'webui-fallback';
      errors.push(`契约有本域槽 ${id}（${kind}），台账里没有（先登记宿主与锚点）`);
    }
  }

  for (const row of ledger) {
    const entry = byId.get(row.id);
    if (entry === undefined) { errors.push(`台账 ${row.id} 不在契约里`); continue; }
    if (row.verdict === 'fallback' || row.verdict === 'pending') {
      // pending = 原生位置已认定、挂载未接：契约仍必须是回退，直到挂载与断言一起落地。
      if (entry.surface !== 'webui-fallback') {
        errors.push(`台账 ${row.id} 判 ${row.verdict}，契约却是 ${String(entry.surface)}（未挂载前不许标 native）`);
      }
      if (typeof entry.note !== 'string' || entry.note.trim().length < 6) {
        errors.push(`契约 ${row.id} 标了回退却没写理由（note）`);
      }
      continue;
    }
    if (entry.surface !== 'native') {
      errors.push(`台账 ${row.id} 判 native，契约却是 ${String(entry.surface)}`);
      continue;
    }
    const mode = typeof entry.mode === 'string' ? entry.mode : '';
    if (mode.length === 0) { errors.push(`契约 ${row.id} 缺 mode`); }
    else if (!DOMAIN_MODES.has(mode)) { errors.push(`契约 ${row.id} 的 mode ${mode} 不属于本域（应为 settings-domain）`); }
    else {
      if (!modes.hostModes.has(mode)) { errors.push(`本域 mode ${mode} 不在宿主 client.js 里`); }
      if (!modes.surfaceModes.has(mode)) { errors.push(`本域 mode ${mode} 不在 ArkUI 模式常量里`); }
    }
    const anchor = typeof entry.anchor === 'string' ? entry.anchor : '';
    if (!anchor.includes('client.js') || !anchor.includes('DesktopSettingsDomainSlot.ets')) {
      errors.push(`契约 ${row.id} 的 anchor 必须同时引用宿主 client.js 与 ArkUI 挂载点 DesktopSettingsDomainSlot.ets`);
    }
  }

  if (coreRoot.length > 0) {
    const cache = new Map();
    for (const row of ledger) {
      const file = join(coreRoot, ...String(row.stock).split('/'));
      if (!existsSync(file)) { errors.push(`台账 ${row.id} 的 stock 文件不存在：${row.stock}`); continue; }
      let text = cache.get(file);
      if (text === undefined) { text = readFileSync(file, 'utf8'); cache.set(file, text); }
      const expected = Number.isInteger(row.hits) && row.hits > 0 ? row.hits : 1;
      const hits = text.split(row.anchor).length - 1;
      if (hits !== expected) { errors.push(`台账 ${row.id} 的锚点在 ${row.stock} 命中 ${hits} 次（应为 ${expected}）`); }
    }
  }
  return errors;
}

/** 从 start 的 `{` 起按括号配平截取整段（跳过字符串与注释）。 */
function sliceBalanced(text, start) {
  if (start < 0 || text[start] !== '{') return '';
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const nl = text.indexOf('\n', i + 2);
      if (nl < 0) return '';
      i = nl;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return '';
      i = end + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === quote) break;
        i++;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

/** 抽取具名函数 / 方法 / @Builder 方法源码（含外层花括号）。 */
function extractCallable(text, name) {
  const re = new RegExp('^[ \\t]*(?:@Builder[ \\t]*\\r?\\n[ \\t]*)?(?:export[ \\t]+)?' +
    '(?:private[ \\t]+|public[ \\t]+)?(?:async[ \\t]+)?(?:function[ \\t]+)?' + name + '[ \\t]*\\(', 'm');
  const hit = re.exec(text);
  if (hit === null) return '';
  const open = text.indexOf('{', hit.index + hit[0].length);
  if (open < 0) return '';
  const block = sliceBalanced(text, open);
  return block.length === 0 ? '' : text.slice(hit.index, open + block.length);
}

/** 在源码里原地变换一个具名函数 / 方法（供自检构造变异体）。 */
function replaceCallable(text, name, transform) {
  const fn = extractCallable(text, name);
  if (!fn) return text;
  const at = text.indexOf(fn);
  if (at < 0) return text;
  return text.slice(0, at) + transform(fn) + text.slice(at + fn.length);
}

/** 把此处用到的纯函数 ArkTS 子集剥掉类型标注，交给 JS 引擎做真实行为断言。 */
function stripArkTsTypes(source) {
  const atom = '(?:string|number|boolean|void|Object|undefined|null|[A-Z][A-Za-z0-9_$]*)(?:\\[\\])?';
  const typeExpr = '(?:Array<[^<>]+>|' + atom + ')(?:\\s*\\|\\s*' + atom + ')*';
  return source
    .replace(/\bexport\s+/g, '')
    .replace(new RegExp('\\b(const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*:\\s*' + typeExpr + '(?=\\s*=)', 'g'), '$1 $2')
    .replace(new RegExp('([,(])\\s*([A-Za-z_$][\\w$]*)\\s*\\??\\s*:\\s*' + typeExpr + '(?=\\s*[,)=])', 'g'), '$1 $2')
    .replace(new RegExp('\\)\\s*:\\s*' + typeExpr + '(?=\\s*(?:\\{|=>))', 'g'), ')')
    .replace(/\s+as\s+[A-Za-z_$][\w$.]*(?:<[^<>]*>)?(?:\[\])?(?:\s*\|\s*[A-Za-z_$][\w$.]*)*/g, '');
}

/** 设置分区 id 映射：原生 id → 原版导航行 id，以及 plugin-section: 前缀解析。 */
function checkSectionMapping(sources, errors) {
  const mapFn = extractCallable(sources.settingsDomainEts, 'desktopDomainSectionId');
  const pluginFn = extractCallable(sources.pluginSectionsEts, 'desktopPluginSectionId');
  if (!mapFn) { errors.push('DesktopSettingsDomainSlot.ets 缺 desktopDomainSectionId()'); return; }
  if (!pluginFn) { errors.push('DesktopPluginSections.ets 缺 desktopPluginSectionId()'); return; }
  const prefixHit = /export\s+const\s+PLUGIN_SECTION_ID_PREFIX\s*:\s*string\s*=\s*'([^']+)'/.exec(sources.pluginSectionsEts);
  if (prefixHit === null || prefixHit[1] !== 'plugin-section:') {
    errors.push("PLUGIN_SECTION_ID_PREFIX 应为 'plugin-section:'，实际 " +
      JSON.stringify(prefixHit === null ? null : prefixHit[1]));
    return;
  }
  let map;
  try {
    const sandbox = {};
    runInNewContext(
      'const PLUGIN_SECTION_ID_PREFIX = ' + JSON.stringify(prefixHit[1]) + ';\n' +
      stripArkTsTypes(pluginFn) + '\n' + stripArkTsTypes(mapFn) + '\nthis.__map = desktopDomainSectionId;',
      sandbox);
    map = sandbox.__map;
  } catch (error) {
    errors.push('无法执行 desktopDomainSectionId() 行为断言：' + error.message);
    return;
  }
  const cases = [
    ['settings.general', 'general'],
    ['settings.models', 'models'],
    ['settings.plugins', 'plugins'],
    ['settings.presets', 'agent-presets'],
    ['plugin-section:usage', 'usage'],
    ['plugin-section:agent-presets', 'agent-presets'],
    ['plugin-section:custom.usage', 'custom.usage'],
    ['account', 'account'],
    ['settings.about', 'settings.about'],
    ['', '']
  ];
  for (const [input, expected] of cases) {
    let actual;
    try { actual = map(input); } catch (error) { actual = 'THROW:' + error.message; }
    if (actual !== expected) {
      errors.push('desktopDomainSectionId(' + JSON.stringify(input) + ') = ' + JSON.stringify(actual) +
        '，应为 ' + JSON.stringify(expected));
    }
  }
}

/** settings.section.icon 必须从 chrome 挪到 desktopNavCell 的已注册行，空态保留原生图标兜底。 */
function checkSectionIconPlacement(sources, errors) {
  const pane = sources.settingsPane;
  const chrome = extractCallable(pane, 'settingsDomainChrome');
  if (!chrome) errors.push('SettingsPane.ets 缺 settingsDomainChrome()');
  else if (chrome.includes('settings.section.icon')) {
    errors.push('settings.section.icon 仍挂在 settingsDomainChrome 里（应挪到 desktopNavCell 已注册行）');
  }
  const navCell = extractCallable(pane, 'desktopNavCell');
  if (!navCell) { errors.push('SettingsPane.ets 缺 desktopNavCell()'); return; }
  const slotCount = (pane.match(/domainSlot\s*:\s*['"]settings\.section\.icon['"]/g) ?? []).length;
  if (slotCount !== 1) {
    errors.push("SettingsPane.ets 应恰好有 1 处 domainSlot: 'settings.section.icon'（desktopNavCell 内），实际 " + slotCount);
  }
  const registeredFn = extractCallable(pane, 'domainIconRegistered');
  if (!registeredFn) {
    errors.push('SettingsPane.ets 缺 domainIconRegistered()（desktopNavCell 的已注册行判定）');
  } else if (!/desktopDomainSlotHas\s*\(\s*this\.domainRegistrations\s*,\s*['"]settings\.section\.icon['"]\s*,\s*desktopDomainSectionId\s*\(\s*id\s*\)\s*\)/.test(registeredFn)) {
    errors.push('domainIconRegistered 未按 desktopDomainSectionId(id) 精确检查 settings.section.icon 注册项');
  }
  const readyFn = extractCallable(pane, 'domainIconReady');
  if (!readyFn || !/domainIconRegistered\s*\(\s*id\s*\)/.test(readyFn) ||
    !/domainIconReadyIds\.indexOf\s*\(\s*id\s*\)/.test(readyFn)) {
    errors.push('domainIconReady 必须同时要求已注册与槽已就绪，空态才回退原生图标');
  }
  const guard = /if\s*\(\s*this\.domainIconRegistered\s*\(\s*id\s*\)\s*\)\s*\{/.exec(navCell);
  const open = guard ? guard.index + guard[0].length - 1 : -1;
  const registered = sliceBalanced(navCell, open);
  const tail = navCell.slice(open + registered.length);
  const plain = /^\s*else\s*\{/.test(tail) ? sliceBalanced(tail, tail.indexOf('{')) : '';
  if (!registered) {
    errors.push('desktopNavCell 的 settings.section.icon 未按已注册行条件挂载（未注册行不应创建图标槽）');
  }
  if (!/domainSlot\s*:\s*['"]settings\.section\.icon['"]/.test(registered)) {
    errors.push("desktopNavCell 已注册分支缺 domainSlot: 'settings.section.icon' 挂载");
  }
  if (!/domainSection\s*:\s*desktopDomainSectionId\s*\(\s*id\s*\)/.test(navCell)) {
    errors.push('desktopNavCell 的图标槽 domainSection 必须传 desktopDomainSectionId(id)');
  }
  if (!/onSlotVisible\s*:\s*\(\s*visible\s*:\s*boolean\s*\)\s*:\s*void\s*=>/.test(navCell) ||
    !/onDomainIconVisible\s*\(\s*id\s*,\s*visible\s*\)/.test(navCell)) {
    errors.push('desktopNavCell 的图标槽必须把可见性回执接回 onDomainIconVisible(id, visible)');
  }
  const glyph = /Image\s*\(\s*this\.sectionGlyph\s*\(\s*id\s*\)\s*\)/;
  if (!glyph.test(registered)) {
    errors.push('desktopNavCell 已注册行缺原生兜底图标');
  }
  if (!glyph.test(plain) || /\b(?:Stack|DesktopSettingsDomainSlot|visibility)\s*\(/.test(plain) ||
    !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(plain)) {
    errors.push('desktopNavCell 未注册行应直接显示不参与命中的原生图标');
  }
  if (!/visibility\s*\(\s*this\.domainIconReady\s*\(\s*id\s*\)\s*\?\s*Visibility\.None\s*:\s*Visibility\.Visible\s*\)/.test(registered)) {
    errors.push('desktopNavCell 的原生图标必须按 domainIconReady(id) 兜底显示（只有槽就绪非空才隐藏）');
  }
  const build = extractCallable(pane, 'build');
  if (!/build\s*\(\s*\)\s*\{\s*Column\s*\(\s*\)\s*\{/.test(build) || !/this\.settingsDomainRegistry\s*\(\s*\)/.test(build) ||
    /\.overlay\s*\(/.test(build)) {
    errors.push('设置页应直接在根 Column 旁挂预检页，避免全尺寸覆层拦截导航点击');
  }
  const registry = extractCallable(pane, 'settingsDomainRegistry').replace(/\s/g, '');
  if (!registry.includes('.width(1).height(1)') || !registry.includes('.position({x:0,y:0})') ||
    !registry.includes('.hitTestBehavior(HitTestMode.None)') ||
    !registry.includes(".accessibilityLevel('no-hide-descendants')")) {
    errors.push('设置预检页需保持 1vp 绝对定位、禁用命中并隐藏无障碍子树');
  }
  if (!/activeSection\s*:\s*desktopDomainSectionId\s*\(\s*this\.section\s*\)/.test(navCell)) {
    errors.push('desktopNavCell 的图标槽 activeSection 必须传 desktopDomainSectionId(this.section)（与目标行 domainSection 分离）');
  }
  // 新机制：图标槽必须携带真实活动分区 activeSection，与 section 原目标（domainSection）分离。
  // ArkUI 把 activeSection 作为独立 @Prop 注入文档；SettingsPane 传当前真正活动行而不是目标行本身。
  const slotSurface = sources.settingsDomainEts;
  if (!/@Prop\s+(?:@Watch\([^)]*\)\s+)?activeSection\s*:\s*string\s*=\s*''/.test(slotSurface)) {
    errors.push('DesktopSettingsDomainSlot.ets 缺 activeSection 字段（应作为独立 @Prop 注入当前活动分区）');
  }
  const activeChangeFn = extractCallable(slotSurface, 'onActiveSectionChanged');
  if (!activeChangeFn || !/this\.activeSection/.test(activeChangeFn) ||
    !/pushActiveSection\s*\(/.test(activeChangeFn)) {
    errors.push('DesktopSettingsDomainSlot.ets 的 onActiveSectionChanged 未把新的 activeSection 同步进图标页');
  }
  const injection = readSettingsDomainInjection(slotSurface);
  if (injection.activeProp.length === 0 || injection.activeGlobal.length === 0) {
    errors.push('DesktopSettingsDomainSlot.ets 的 startScripts 未把 this.activeSection 作为独立全局注入文档');
  }
  if (injection.sectionGlobal.length === 0) {
    errors.push('DesktopSettingsDomainSlot.ets 的 startScripts 丢失了 section 原目标（domainSection）注入');
  }
  if (injection.activeGlobal.length > 0 && injection.activeGlobal === injection.sectionGlobal) {
    errors.push('activeSection 与 section 原目标共用了同一个注入全局，未分离');
  }
  if (injection.activeGlobal.length > 0 && injection.pushGlobal.length > 0 &&
    injection.pushGlobal !== injection.activeGlobal) {
    errors.push('运行时同步 activeSection 的全局与 document-start 注入不一致：' +
      injection.pushGlobal + ' != ' + injection.activeGlobal);
  }
  const pushFn = extractCallable(slotSurface, 'pushActiveSection');
  if (!pushFn || !/globalThis\./.test(pushFn)) {
    errors.push('DesktopSettingsDomainSlot.ets 缺 pushActiveSection() 运行时同步注入');
  }
}

/**
 * R60-1：设置域槽复用受控 lite profile 的单 Web / 单次回退 / 安全锚点（只加锁，不放宽既有断言）。
 * 域槽对模型分区白名单槽先载受控 lite 地址，401/404/网络/渲染退出/首屏期限/槽未渲染时在
 * 同一 controller 上回退原完整页一次；这里锁定该过程不得新增 WebView / controller，并保留
 * R22/R23/R24 的焦点、读屏、权限拒绝、存储隔离与零第三方门控。
 */
function checkDomainSlotLiteBoot(sources, errors) {
  const source = sources.settingsDomainEts ?? '';
  const countOf = (text, needle) => text.split(needle).length - 1;
  if (countOf(source, 'Web({') !== 2) {
    errors.push('R60 域槽应保持 2 处 Web（单槽 + 注册表预检），实际 ' + countOf(source, 'Web({'));
  }
  const slotStart = source.indexOf('export struct DesktopSettingsDomainSlot ');
  const registryStart = source.indexOf('export struct DesktopSettingsDomainRegistry');
  const slot = slotStart >= 0 && registryStart > slotStart ? source.slice(slotStart, registryStart) : '';
  if (countOf(slot, 'new webview.WebviewController()') !== 3) {
    errors.push('R60 域槽 controller 应保持既有 3 处（字段 / resetSurface / 目标变更），lite 回退不得新增');
  }
  const liteTarget = extractCallable(source, 'liteTarget');
  if (!liteTarget.includes("if (this.liteExhausted) { return ''; }") ||
    !liteTarget.includes('desktopSettingsDomainLiteUrl(') ||
    !liteTarget.includes('desktopSettingsDomainLiteTarget(')) {
    errors.push('R60 域槽 liteTarget 必须由白名单 helper 派生并受 exhausted 门控');
  }
  const loadSurface = extractCallable(source, 'loadSurface');
  for (const needle of [
    'const lite: string = this.liteTarget();',
    'this.liteAttempt = lite.length > 0;',
    'const target: string = this.liteAttempt ? lite : this.hostUrl();',
    'if (this.liteAttempt) { this.armLiteTimer(revision, surface); }',
    'this.controller.loadUrl(target);',
    'if (this.liteAttempt === true && this.tryLiteFallback()) { return; }',
  ]) {
    if (!loadSurface.includes(needle)) {
      errors.push('R60 域槽 loadSurface 缺少受控 lite 加载/回退锚点：' + needle);
    }
  }
  const fallback = extractCallable(source, 'tryLiteFallback');
  for (const needle of [
    'if (!this.alive || !this.controllerAttached || this.liteAttempt !== true) { return false; }',
    'this.liteExhausted = true;',
    'this.liteAttempt = false;',
    'this.controller.loadUrl(fullUrl);',
  ]) {
    if (!fallback.includes(needle)) {
      errors.push('R60 域槽 tryLiteFallback 缺少回退锚点：' + needle);
    }
  }
  if (/new webview\.WebviewController|Web\(\{/.test(fallback)) {
    errors.push('R60 域槽 lite 回退不得新建 WebView/controller');
  }
  if (countOf(source, 'this.tryLiteFallback()') < 7) {
    errors.push('R60 域槽 lite 回退需覆盖 load 抛错 / 首屏期限 / 轮询期限 / 槽未渲染 / onError / onHttpError / onRenderExited');
  }
  const httpAt = source.indexOf('.onHttpErrorReceive(');
  const httpBlock = httpAt >= 0 ? source.slice(httpAt, httpAt + 700) : '';
  if (!httpBlock.includes('this.liteAttempt === true && this.tryLiteFallback()')) {
    errors.push('R60 域槽 onHttpErrorReceive 主帧失败必须先 lite 回退再 fail');
  }
  const poll = extractCallable(source, 'poll');
  if (!poll.includes("snapshot.error === 'slot-unregistered' || snapshot.error === 'slot-not-rendered'")) {
    errors.push('R60 域槽轮询缺「lite 槽未渲染 → 回退」判据');
  }
  if (!poll.includes('this.liteDeadline > 0') || !poll.includes('this.clearLiteTimer();')) {
    errors.push('R60 域槽轮询缺 lite 首屏期限兜底 / 就绪撤表');
  }
  const arm = extractCallable(source, 'armLiteTimer');
  if (!arm.includes('DESKTOP_SETTINGS_LITE_TIMEOUT_MS') || !arm.includes('this.tryLiteFallback();')) {
    errors.push('R60 域槽 armLiteTimer 必须按 lite 首屏期限触发 tryLiteFallback');
  }
  for (const needle of [
    '.focusable(this.webFocusable())',
    '.enabled(this.webEnabled())',
    '.tabIndex(this.webTabIndex())',
    ".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')",
    '.hitTestBehavior(this.webHitTest())',
    '.onVisibleAreaChange([0.0, 1.0],',
    'event.request.deny()',
    '.runJavaScriptOnDocumentStart(this.startScripts())',
    'incognitoMode: !this.shareStorage',
    'return this.registered && this.hostUrl().length > 0',
  ]) {
    if (!source.includes(needle)) {
      errors.push('R60 域槽既有安全/焦点/a11y 锚点丢失：' + needle);
    }
  }
}
/** 解析 ArkUI document-start / 运行时注入：section 原目标与 activeSection 必须分离。 */
function readSettingsDomainInjection(slotSurface) {
  const startScripts = extractCallable(slotSurface, 'startScripts');
  const pushFn = extractCallable(slotSurface, 'pushActiveSection');
  const vars = new Map();
  const injected = new Map();
  if (startScripts) {
    for (const hit of startScripts.matchAll(
      /const\s+([A-Za-z_$][\w$]*)\s*:\s*string\s*=\s*JSON\.stringify\(\s*this\.([A-Za-z_$][\w$]*)\s*\)\s*;/g)) {
      vars.set(hit[1], hit[2]);
    }
    for (const hit of startScripts.matchAll(
      /globalThis\.([A-Z0-9_]+)\s*=\s*['"]\s*\+\s*([A-Za-z_$][\w$]*)\s*\+\s*['"]/g)) {
      injected.set(hit[1], hit[2]);
    }
  }
  const varFor = (prop) => {
    for (const [name, target] of vars.entries()) if (target === prop) return name;
    return '';
  };
  const globalFor = (prop) => {
    const name = varFor(prop);
    if (name.length === 0) return '';
    for (const [globalName, value] of injected.entries()) if (value === name) return globalName;
    return '';
  };
  let sectionGlobal = globalFor('domainSection');
  let activeGlobal = globalFor('activeSection');
  if (sectionGlobal.length === 0 && startScripts !== undefined && startScripts.length > 0) {
    const directSection = /globalThis\.([A-Z0-9_]*SECTION[A-Z0-9_]*)\s*=\s*['"]\s*\+\s*JSON\.stringify\(\s*this\.domainSection\s*\)/
      .exec(startScripts);
    if (directSection !== null) sectionGlobal = directSection[1];
  }
  let activeProp = activeGlobal.length > 0 ? 'activeSection' : '';
  if (activeGlobal.length === 0 && startScripts !== undefined && startScripts.length > 0) {
    const directActive = /globalThis\.([A-Z0-9_]*ACTIVE[A-Z0-9_]*)\s*=\s*['"]\s*\+\s*JSON\.stringify\(\s*this\.activeSection\s*\)/
      .exec(startScripts);
    if (directActive !== null) {
      activeGlobal = directActive[1];
      activeProp = 'activeSection';
    }
  }
  const pushGlobal = pushFn !== undefined && pushFn.length > 0
    ? (/globalThis\.([A-Z0-9_]*ACTIVE[A-Z0-9_]*)\s*=/.exec(pushFn)?.[1] ?? '') : '';
  return {
    sectionProp: varFor('domainSection'),
    activeProp,
    sectionGlobal,
    activeGlobal,
    pushGlobal
  };
}

/** 宿主侧槽位过滤：section.icon 按 activeSection 选真实活动行；provider-card keyed 槽绝不回退到其他 key。 */
function checkHostDomainSelection(sources, errors) {
  // 客户端请求必须带独立的 activeSection 字段，并与 ArkUI 注入的实际全局对齐；
  // section 继续表示原目标（导航行），两者不能合并。
  const readFn = extractCallable(sources.hostClient, 'readDomainRequest');
  if (!readFn) {
    errors.push('client.js 缺 readDomainRequest()');
  } else {
    const fieldExpr = (name) => {
      const re = new RegExp(name + '\\s*:\\s*([^\\n,}]+)');
      const hit = re.exec(readFn);
      return hit === null ? '' : hit[1].trim();
    };
    const sectionExpr = fieldExpr('section');
    const activeExpr = fieldExpr('activeSection');
    const hasSectionField = sectionExpr.length > 0 || /return\s*\{[\s\S]*\bsection\s*,/.test(readFn);
    if (!hasSectionField || !/\bsection\b/.test(readFn)) {
      errors.push('client.js readDomainRequest 缺 section 原目标字段');
    }
    if (activeExpr.length === 0) errors.push('client.js readDomainRequest 缺 activeSection 字段（需从独立注入全局读取）');
    if (activeExpr.length > 0 && activeExpr === sectionExpr) {
      errors.push('client.js readDomainRequest 的 activeSection 与 section 读取了同一个值，未分离');
    }
    const clientGlobals = new Map();
    for (const hit of sources.hostClient.matchAll(/const\s+(DOMAIN_[A-Z0-9_]+)\s*=\s*'([^']+)'/g)) {
      clientGlobals.set(hit[1], hit[2]);
    }
    const findGlobalValue = (text, expected) => {
      if (typeof text !== 'string' || text.length === 0) return '';
      for (const [name, value] of clientGlobals.entries()) {
        if (text.includes(name) && value === expected) return value;
      }
      if (expected.length === 0) {
        for (const hit of text.matchAll(/\b(DOMAIN_[A-Z0-9_]+)\b/g)) {
          const value = clientGlobals.get(hit[1]);
          if (value !== undefined && /SECTION/.test(hit[1])) return value;
        }
      }
      return '';
    };
    const injection = readSettingsDomainInjection(sources.settingsDomainEts);
    const activeReader = extractCallable(sources.hostClient, 'readDomainActiveSection');
    const usesActiveReader = /readDomainActiveSection\s*\(/.test(activeExpr);
    const directActive = findGlobalValue(activeExpr, injection.activeGlobal);
    if (!usesActiveReader && directActive.length === 0) {
      errors.push('client.js readDomainRequest 的 activeSection 未读取独立的活动分区全局：' + activeExpr);
    }
    const activeGlobalValue = usesActiveReader
      ? findGlobalValue(activeReader, injection.activeGlobal) : directActive;
    const sectionGlobalValue = findGlobalValue(readFn, injection.sectionGlobal);
    if (activeGlobalValue.length === 0 || activeGlobalValue !== injection.activeGlobal) {
      errors.push('client.js activeSection 注入全局与 ArkUI 不一致：' + activeGlobalValue + ' != ' + injection.activeGlobal);
    }
    if (sectionGlobalValue.length === 0 || sectionGlobalValue !== injection.sectionGlobal) {
      errors.push('client.js section 注入全局与 ArkUI 不一致：' + sectionGlobalValue + ' != ' + injection.sectionGlobal);
    }
    if (activeGlobalValue.length > 0 && activeGlobalValue === sectionGlobalValue) {
      errors.push('client.js activeSection 与 section 共用同一个注入全局，未分离');
    }
  }
  // settings.section.icon 不应无脑把目标行点成活动行：startDomainProbe 里任何 selectDomainSection 调用
  // 必须在 activeSection 条件内；空态（activeSection 为空）不触发自选。
  const probeFn = extractCallable(sources.hostClient, 'startDomainProbe');
  if (!probeFn) {
    errors.push('client.js 缺 startDomainProbe()');
  } else {
    if (/selectDomainSection\s*\(/.test(probeFn)) {
      errors.push('startDomainProbe 仍调用 selectDomainSection 自选目标行（图标槽不得无脑选中自身）');
    }
    if (!/alignDomainIconSection\s*\(/.test(probeFn)) {
      errors.push('startDomainProbe 未经过 alignDomainIconSection 对齐真实活动行');
    }
  }
  const alignFn = extractCallable(sources.hostClient, 'alignDomainIconSection');
  if (!alignFn) {
    errors.push('client.js 缺 alignDomainIconSection()');
  } else {
    if (!/__DSHM_OPEN_WORKSPACE_SETTINGS__/.test(alignFn)) {
      errors.push('alignDomainIconSection 必须走安全交接入口 __DSHM_OPEN_WORKSPACE_SETTINGS__ 打开期望分区');
    }
    if (/\.click\s*\(/.test(alignFn)) {
      errors.push('alignDomainIconSection 不得点击导航按钮自选分区');
    }
  }
  const keyFn = extractCallable(sources.hostClient, 'domainEntryKey');
  const requestFn = extractCallable(sources.hostClient, 'domainRequestEntries');
  if (!keyFn || !requestFn) {
    errors.push('client.js 缺 domainEntryKey() 或 domainRequestEntries()');
    return;
  }
  let requestEntries;
  try {
    const sandbox = {
      domainRegisteredEntries: (ctx, slot) => (ctx.slots !== undefined && ctx.slots[slot] !== undefined ? ctx.slots[slot] : [])
    };
    runInNewContext(keyFn + '\n' + requestFn + '\nthis.__entries = domainRequestEntries;', sandbox);
    requestEntries = sandbox.__entries;
  } catch (error) {
    errors.push('无法执行 domainRequestEntries() 行为断言：' + error.message);
    return;
  }
  const providerEntries = [
    { module: 'mod-deepseek', options: { key: 'deepseek' } },
    { module: 'mod-other', options: { key: 'other-plugin' } },
    { module: 'mod-prefixed', options: { key: 'deepseek-extra' } }
  ];
  const iconEntries = [
    { module: 'mod-model-icon', options: { id: 'models', key: 'decoy-key' } },
    { module: 'mod-general-icon', options: { id: 'general', key: 'models' } },
    { module: 'mod-plugin-icon', options: { id: 'usage', key: 'usage' } }
  ];
  const ctx = { slots: { 'settings.models.provider-card': providerEntries, 'settings.section.icon': iconEntries } };
  const providerRequest = (key, label) => ({
    slot: 'settings.models.provider-card', key, label: label ?? '', section: ''
  });
  const expectModules = (name, request, expected) => {
    let rows;
    try { rows = requestEntries(ctx, request); } catch (error) {
      errors.push(name + ' 抛错：' + error.message);
      return;
    }
    const modules = rows.map((row) => row.module);
    if (JSON.stringify(modules) !== JSON.stringify(expected)) {
      errors.push(name + ' 选出 ' + JSON.stringify(modules) + '，应为 ' + JSON.stringify(expected));
    }
  };
  expectModules('provider-card 精确 key deepseek',
    providerRequest('deepseek', 'DeepSeek'), ['mod-deepseek']);
  expectModules('provider-card 大小写不敏感精确 key',
    providerRequest('DEEPSEEK', 'DeepSeek'), ['mod-deepseek']);
  expectModules('provider-card 未精确匹配 key 不得回退其他 key',
    providerRequest('missing-key', 'Missing Label'), []);
  expectModules('provider-card 不得按前缀命中其他 key',
    providerRequest('deep', 'Deep'), []);
  expectModules('settings.section.icon 按 options.id 选中 models 行',
    { slot: 'settings.section.icon', key: '', label: '', section: 'models' }, ['mod-model-icon']);
  expectModules('settings.section.icon 不按 options.key 选行',
    { slot: 'settings.section.icon', key: '', label: '', section: 'usage' }, ['mod-plugin-icon']);
  // 新机制：图标槽真正按 ArkUI 注入的 activeSection 选择活动行；缺失/失效时安全落位，绝不点按目标行。
  const idsFn = extractCallable(sources.hostClient, 'domainSectionIds');
  const desiredFn = extractCallable(sources.hostClient, 'domainIconDesiredSection');
  if (!idsFn || !desiredFn) {
    errors.push('client.js 缺 domainSectionIds() 或 domainIconDesiredSection()（图标槽活动行判定）');
  } else {
    let desired;
    try {
      const sandbox = {};
      runInNewContext("const SECTION_SLOT = 'settings.section';\n" + idsFn + '\n' + desiredFn +
        '\nthis.__desired = domainIconDesiredSection;', sandbox);
      desired = sandbox.__desired;
    } catch (error) {
      errors.push('无法执行 domainIconDesiredSection() 行为断言：' + error.message);
      desired = null;
    }
    if (desired !== null) {
      const sectionEntries = [
        { options: { id: 'general', order: 1 } },
        { options: { id: 'models', order: 2 } },
        { options: { id: 'usage', order: 3 } }
      ];
      const iconCtx = { slots: { entries: (slot) => (slot === 'settings.section' ? sectionEntries : []) } };
      const cases = [
        ['优先真实活动行（activeSection=models 覆盖原目标 general）',
          { activeSection: 'models', section: 'general' }, 'models'],
        ['活动行与目标一致时仍选中真实活动行',
          { activeSection: 'models', section: 'models' }, 'models'],
        ['缺 activeSection 时安全落位到已注册目标分区',
          { activeSection: '', section: 'models' }, 'models'],
        ['activeSection 未注册时回退到已注册目标分区而非伪造活动行',
          { activeSection: 'ghost', section: 'models' }, 'models'],
        ['activeSection 与目标都未注册时保持安全空态',
          { activeSection: 'ghost', section: 'ghost' }, ''],
        ['activeSection 与目标都为空时保持安全空态', { activeSection: '', section: '' }, ''],
        ['缺字段请求不抛错且保持安全空态', {}, '']
      ];
      for (const [name, request, expected] of cases) {
        let actual;
        try { actual = desired(iconCtx, request); } catch (error) { actual = 'THROW:' + error.message; }
        if (actual !== expected) {
          errors.push('domainIconDesiredSection ' + name + ' = ' + JSON.stringify(actual) +
            '，应为 ' + JSON.stringify(expected));
        }
      }
    }
  }
}

/** 设置入口必须限定在原版账号菜单链路（launcher → menu → 精确 settings 菜单项），绝不能点全页第一个 dialog 按钮。 */
function checkSettingsEntryScope(sources, errors) {
  const host = sources.hostClient;
  const dialogFn = extractCallable(host, 'domainSettingsDialog');
  const triggerFn = extractCallable(host, 'domainAccountMenuTrigger');
  const itemFn = extractCallable(host, 'domainAccountMenuSettingsItem');
  const openFn = extractCallable(host, 'openSettingsSurface');
  if (!dialogFn || !triggerFn || !itemFn || !openFn) {
    errors.push('client.js 缺设置入口限定链路（domainSettingsDialog / domainAccountMenuTrigger / ' +
      'domainAccountMenuSettingsItem / openSettingsSurface）');
    return;
  }
  const combined = [dialogFn, triggerFn, itemFn, openFn].join('\n');
  if (/querySelector(?:All)?\s*\(\s*['"]button\[aria-haspopup\s*=\s*["']?dialog["']?\]/.test(combined) ||
    /button\[aria-haspopup\s*=\s*["']?dialog["']?\]/.test(combined)) {
    errors.push('设置入口仍在全页查询 button[aria-haspopup="dialog"]（必须限定在原版账号菜单）');
  }
  if (!/querySelector\s*\(\s*['"]\[role="dialog"\]\[data-shortcut-modal="settings"\]['"]\s*\)/.test(dialogFn)) {
    errors.push('domainSettingsDialog 必须精确限定 [role="dialog"][data-shortcut-modal="settings"]，不能取任意 dialog');
  }
  if (!/querySelector\s*\(\s*['"]\[data-slot="settings\.launcher"\]['"]\s*\)/.test(triggerFn) ||
    !/launcher\.querySelectorAll\s*\(\s*['"]button\[aria-haspopup="menu"\]['"]\s*\)/.test(triggerFn) ||
    !/buttons\.length\s*===\s*1/.test(triggerFn)) {
    errors.push('domainAccountMenuTrigger 必须限定在 settings.launcher 槽内唯一的 menu 触发钮');
  }
  if (!/querySelectorAll\s*\(\s*['"]\[role="menu"\]['"]\s*\)/.test(itemFn) ||
    !/querySelectorAll\s*\(\s*['"]button\[role="menuitem"\]['"]\s*\)/.test(itemFn) ||
    !/text\s*!==\s*label/.test(itemFn) || !/matches\.length\s*===\s*1/.test(itemFn)) {
    errors.push('domainAccountMenuSettingsItem 必须只在 role=menu 的 menuitem 里按 locale 文案精确匹配唯一设置项');
  }
  if (!/domainSettingsDialog\s*\(\s*\)\s*!==\s*null/.test(openFn) ||
    !/domainAccountMenuSettingsItem\s*\(\s*ctx\s*\)/.test(openFn) ||
    !/domainAccountMenuTrigger\s*\(\s*\)/.test(openFn)) {
    errors.push('openSettingsSurface 必须先判 settings modal 已开，并只走账号菜单设置项 / 账号菜单触发钮');
  }
  let sandbox;
  try {
    sandbox = {
      document: null,
      DOMAIN_PROBE_INTERVAL_MS: 500
    };
    runInNewContext(
      'const DOMAIN_PROBE_INTERVAL_MS = 500;\n' +
      dialogFn + '\n' + triggerFn + '\n' + itemFn + '\n' + openFn +
      '\nthis.__open = openSettingsSurface;',
      sandbox);
  } catch (error) {
    errors.push('无法执行设置入口行为断言：' + error.message);
    return;
  }
  const runCase = (options) => {
    const clicks = { item: 0, other: 0, trigger: 0, trap: 0 };
    const makeItem = (text, key) => ({
      textContent: text,
      querySelectorAll: (selector) => (selector === ':scope > span'
        ? [{ textContent: text, getAttribute: () => null }] : []),
      click: () => { clicks[key]++; }
    });
    const items = options.items.map(([text, key]) => makeItem(text, key));
    const menus = options.menus === false ? [] : [{
      querySelectorAll: (selector) => (selector === 'button[role="menuitem"]' ? items : [])
    }];
    const trigger = {
      getAttribute: (name) => {
        if (name === 'aria-expanded') return options.triggerExpanded === true ? 'true' : 'false';
        if (name === 'aria-haspopup') return 'menu';
        return null;
      },
      click: () => { clicks.trigger++; }
    };
    const trapButton = { getAttribute: () => 'dialog', click: () => { clicks.trap++; } };
    const doc = {
      querySelector(selector) {
        const sel = String(selector);
        if (sel === '[role="dialog"][data-shortcut-modal="settings"]') return options.modalOpen ? {} : null;
        if (sel === '[data-slot="settings.launcher"]') {
          if (options.launcher === false) return null;
          return { querySelectorAll: (s) => (s === 'button[aria-haspopup="menu"]' ? [trigger] : []) };
        }
        if (/aria-haspopup/.test(sel)) return trapButton;
        return null;
      },
      querySelectorAll(selector) {
        const sel = String(selector);
        if (sel === '[role="menu"]') return menus;
        if (/aria-haspopup|menuitem/.test(sel)) return [trapButton];
        return [];
      }
    };
    sandbox.document = doc;
    const ctx = {
      locale: {
        bind: (ns) => (key) => (ns === 'settings.account' && key === 'settings'
          ? (options.label ?? 'Settings') : '')
      }
    };
    try {
      sandbox.__open(ctx, null);
    } catch (error) {
      return '执行 openSettingsSurface() 失败：' + error.message;
    }
    return clicks;
  };
  const cases = [
    {
      name: '账号菜单有精确 settings 项：只点该项',
      options: { items: [['Profile', 'other'], ['Settings', 'item']], label: 'Settings' },
      expect: { item: 1, other: 0, trigger: 0, trap: 0 }
    },
    {
      name: '菜单项仅子串相似：不得命中，转点 launcher 触发钮',
      options: { items: [['Profile', 'other'], ['Settings Extra', 'other']], label: 'Settings' },
      expect: { item: 0, other: 0, trigger: 1, trap: 0 }
    },
    {
      name: 'settings modal 已开：不重复点击',
      options: { items: [['Settings', 'item']], label: 'Settings', modalOpen: true },
      expect: { item: 0, other: 0, trigger: 0, trap: 0 }
    },
    {
      name: 'trigger 已展开：不重复点触发钮',
      options: { items: [], menus: false, label: 'Settings', triggerExpanded: true },
      expect: { item: 0, other: 0, trigger: 0, trap: 0 }
    },
    {
      name: '没有 launcher 槽：不得回退点全局 dialog 按钮',
      options: { items: [], menus: false, label: 'Settings', launcher: false },
      expect: { item: 0, other: 0, trigger: 0, trap: 0 }
    }
  ];
  for (const entry of cases) {
    const result = runCase(entry.options);
    if (typeof result === 'string') { errors.push(entry.name + '：' + result); continue; }
    for (const key of ['item', 'other', 'trigger', 'trap']) {
      if (result[key] !== entry.expect[key]) {
        errors.push(entry.name + '：' + key + ' 点击 ' + result[key] + ' 次，应为 ' + entry.expect[key]);
        break;
      }
    }
  }
}

/** 从 host client.js 的 DOMAIN_CSS 模板字面量里剥出本域样式表（去注释）。 */
function readDomainCss(hostClient) {
  const hit = /const\s+DOMAIN_CSS\s*=\s*`([\s\S]*?)`;/.exec(hostClient);
  if (hit === null) return '';
  return hit[1].replace(/\/\*[\s\S]*?\*\//g, '');
}

/** 解析扁平 CSS 规则（本域 DOMAIN_CSS 不含嵌套 @media），返回 { selector, selectors, decls }。 */
function parseCssRules(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let hit;
  while ((hit = re.exec(css)) !== null) {
    const selectors = hit[1].split(',').map((part) => part.trim()).filter((part) => part.length > 0);
    const decls = new Map();
    for (const raw of hit[2].split(';')) {
      const at = raw.indexOf(':');
      if (at < 0) continue;
      const prop = raw.slice(0, at).trim().toLowerCase();
      const value = raw.slice(at + 1).trim().replace(/\s+/g, ' ').toLowerCase();
      if (prop.length > 0 && value.length > 0) decls.set(prop, value);
    }
    rules.push({ selector: hit[1].trim(), selectors, decls });
  }
  return rules;
}

/**
 * 解析图标槽同根选择器：mode 与 data-dshm-domain-slot 必须落在同一个 html 根元素上，
 * 属性之间不能出现后代空格。返回根节点（root）或其后代限定类型
 * （universal = * / span / svg）；不是图标槽同根规则返回空串。
 * 说明：`html[mode][slot] [data-dshm-domain-target] span` 中根组合在 html 上，
 * 空格只用于下钻到目标节点及其内嵌 span/svg，并不把 mode 与 slot 拆开。
 */
function isSameRootDomainSelector(selector) {
  const s = selector.trim();
  const hit = /^html((?:\[[^\]]+\])+)\s+\[data-dshm-domain-target\](?:\s+(\*|span|svg))?$/.exec(s);
  if (hit === null) return '';
  const attrs = [];
  for (const attr of hit[1].matchAll(/\[([^\]]+)\]/g)) attrs.push(attr[1]);
  const hasMode = attrs.some((attr) => /^data-dshm-native-plugin-surface\s*=\s*['"]?settings-domain['"]?$/.test(attr));
  const hasSlot = attrs.some((attr) => /^data-dshm-domain-slot\s*=\s*['"]?settings\.section\.icon['"]?$/.test(attr));
  if (!hasMode || !hasSlot) return '';
  if (hit[2] === undefined) return 'root';
  return hit[2] === '*' ? 'universal' : hit[2];
}

/**
 * 图标槽目标盒的 16x16 固定槽 / 行高 / 防裁切约束。
 * 真实宿主是 16vp 图标位：根盒必须精确 16x16、border-box、零内外边距、overflow:hidden，
 * 靠 flex 居中 + 行高 0 + 后代统一 16px 上限与 span/svg 各自盒模型保证图标完整落在
 * 16x16 内（不被裁切也不因 inline 行盒基线偏移），因此不再要求旧的 overflow:visible。
 */
function checkSectionIconDomainRule(sources, errors) {
  const css = readDomainCss(sources.hostClient);
  if (!css) { errors.push('client.js 缺 DOMAIN_CSS 模板字面量（settings.section.icon 尺寸约束无处落地）'); return; }
  const rules = parseCssRules(css);
  const matched = { root: [], universal: [], span: [], svg: [] };
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const kind = isSameRootDomainSelector(selector);
      if (kind.length > 0) { matched[kind].push({ rule, selector }); continue; }
      if (/\[data-dshm-domain-slot\s*=/.test(selector) && selector.includes('settings.section.icon')) {
        errors.push('DOMAIN_CSS 仍含非同一根组合的图标选择器（mode 与 data-dshm-domain-slot 必须同根组合，仅允许目标本身及 * / span / svg 后代）：' + selector);
      }
    }
  }
  const hasImportant = (value) => value !== undefined && /!important$/.test(value);
  const requireDecl = (rule, label, prop, expected, important) => {
    const value = rule.decls.get(prop);
    if (value === undefined) {
      errors.push(label + ' 缺 ' + prop + ': ' + expected);
      return;
    }
    const actual = value.replace(/\s*!important$/, '');
    if (!expected.test(actual)) {
      errors.push(label + ' 的 ' + prop + ' 为 ' + JSON.stringify(value) + '，应为 ' + expected);
      return;
    }
    if (important && !hasImportant(value)) {
      errors.push(label + ' 的 ' + prop + ' 必须带 !important 才能压住 inline 样式，实际 ' + JSON.stringify(value));
    }
  };
  /** 子规则若声明了会更局部的覆盖属性，也必须保持安全值（不能借更高优先级破坏 * 的统一约束）。 */
  const requireIfPresent = (rule, label, prop, expected, important) => {
    if (!rule.decls.has(prop)) return;
    requireDecl(rule, label, prop, expected, important);
  };
  const requireSingle = (kind, selectorText, label) => {
    const list = matched[kind];
    if (list.length === 0) {
      errors.push('DOMAIN_CSS 缺同一根组合选择器 ' + selectorText + '（' + label + '）');
      return null;
    }
    if (list.length > 1) {
      errors.push('DOMAIN_CSS 的同根图标规则重复 ' + list.length + ' 条（' + label + '）');
      return null;
    }
    return list[0].rule;
  };
  const base = 'html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target]';
  const rootRule = requireSingle('root', base, '16x16 固定槽目标盒');
  const universalRule = requireSingle('universal', base + ' *', '后代 16x16 上限与行高/基线统一约束');
  const spanRule = requireSingle('span', base + ' span', '内嵌 span 图标盒');
  const svgRule = requireSingle('svg', base + ' svg', '内嵌 svg 图标盒');
  if (rootRule === null || universalRule === null || spanRule === null || svgRule === null) return;

  const zero = /^0(?:px|em|%)?$/;
  const zeroBox = /^0(?:px)?$/;
  const lineZero = /^0(?:px|em|%)?$/;

  // 根盒：精确 16x16 固定槽；overflow:hidden 是边界，防裁切靠 border-box + 零内外边距 + flex 居中 + 行高 0。
  const rootLabel = '图标槽目标盒规则';
  requireDecl(rootRule, rootLabel, 'display', /^(?:inline-)?flex$/, true);
  requireDecl(rootRule, rootLabel, 'align-items', /^center$/, true);
  requireDecl(rootRule, rootLabel, 'justify-content', /^center$/, true);
  requireDecl(rootRule, rootLabel, 'width', /^16px$/, true);
  requireDecl(rootRule, rootLabel, 'max-width', /^16px$/, true);
  requireDecl(rootRule, rootLabel, 'height', /^16px$/, true);
  requireDecl(rootRule, rootLabel, 'max-height', /^16px$/, true);
  requireDecl(rootRule, rootLabel, 'min-width', /^(?:0|0px|16px)$/, true);
  requireDecl(rootRule, rootLabel, 'min-height', /^(?:0|0px|16px)$/, true);
  requireDecl(rootRule, rootLabel, 'overflow', /^hidden$/, true);
  requireDecl(rootRule, rootLabel + '（固定槽防裁切边界）', 'box-sizing', /^border-box$/, true);
  requireDecl(rootRule, rootLabel + '（固定槽防裁切边界）', 'margin', zeroBox, true);
  requireDecl(rootRule, rootLabel + '（固定槽防裁切边界）', 'padding', zeroBox, true);
  requireDecl(rootRule, rootLabel + '（去除 inline 行高偏移）', 'line-height', lineZero, true);

  // 后代统一约束：16x16 上限 + 零最小尺寸/零内外边距/行高 0/顶对齐/border-box，避免任何子节点撑破或基线偏移。
  const universalLabel = '图标槽后代 * 规则';
  requireDecl(universalRule, universalLabel, 'visibility', /^visible$/, true);
  requireDecl(universalRule, universalLabel, 'min-width', /^(?:0|0px)$/, true);
  requireDecl(universalRule, universalLabel, 'min-height', /^(?:0|0px)$/, true);
  requireDecl(universalRule, universalLabel, 'max-width', /^16px$/, true);
  requireDecl(universalRule, universalLabel, 'max-height', /^16px$/, true);
  requireDecl(universalRule, universalLabel + '（防溢出）', 'margin', zeroBox, true);
  requireDecl(universalRule, universalLabel + '（防溢出）', 'padding', zeroBox, true);
  requireDecl(universalRule, universalLabel + '（防行高偏移）', 'line-height', lineZero, true);
  requireDecl(universalRule, universalLabel + '（防 inline 基线偏移）', 'vertical-align', /^top$/, true);
  requireDecl(universalRule, universalLabel + '（防溢出）', 'box-sizing', /^border-box$/, true);

  // 内嵌 span：flex 化消除 inline 行盒；宽高固定 16、hidden 裁边；不允许局部覆盖引入非零行高/偏移/溢出。
  const spanLabel = '图标槽 span 规则';
  requireDecl(spanRule, spanLabel, 'display', /^flex$/, true);
  requireDecl(spanRule, spanLabel, 'align-items', /^center$/, true);
  requireDecl(spanRule, spanLabel, 'justify-content', /^center$/, true);
  requireDecl(spanRule, spanLabel, 'width', /^16px$/, true);
  requireDecl(spanRule, spanLabel, 'height', /^16px$/, true);
  requireDecl(spanRule, spanLabel + '（防溢出）', 'overflow', /^hidden$/, true);
  requireIfPresent(spanRule, spanLabel, 'max-width', /^16px$/, true);
  requireIfPresent(spanRule, spanLabel, 'max-height', /^16px$/, true);
  requireIfPresent(spanRule, spanLabel + '（防行高偏移）', 'line-height', lineZero, true);
  requireIfPresent(spanRule, spanLabel + '（防 inline 基线偏移）', 'vertical-align', /^top$/, true);
  requireIfPresent(spanRule, spanLabel + '（防溢出）', 'margin', zeroBox, true);
  requireIfPresent(spanRule, spanLabel + '（防溢出）', 'padding', zeroBox, true);
  requireIfPresent(spanRule, spanLabel, 'min-width', /^(?:0|0px|16px)$/, true);
  requireIfPresent(spanRule, spanLabel, 'min-height', /^(?:0|0px|16px)$/, true);

  // 内嵌 svg：block 去基线、精确 16x16 且 max 16 封顶、flex:none 不被压缩/撑开。
  const svgLabel = '图标槽 svg 规则';
  requireDecl(svgRule, svgLabel, 'display', /^block$/, true);
  requireDecl(svgRule, svgLabel, 'width', /^16px$/, true);
  requireDecl(svgRule, svgLabel, 'height', /^16px$/, true);
  requireDecl(svgRule, svgLabel + '（防溢出）', 'max-width', /^16px$/, true);
  requireDecl(svgRule, svgLabel + '（防溢出）', 'max-height', /^16px$/, true);
  requireDecl(svgRule, svgLabel + '（不被固定槽压缩/撑开）', 'flex', /^(?:none|0 0 auto)$/, true);
  requireIfPresent(svgRule, svgLabel + '（防行高偏移）', 'line-height', lineZero, true);
  requireIfPresent(svgRule, svgLabel + '（防 inline 基线偏移）', 'vertical-align', /^top$/, true);
  requireIfPresent(svgRule, svgLabel + '（防溢出）', 'margin', zeroBox, true);
  requireIfPresent(svgRule, svgLabel + '（防溢出）', 'padding', zeroBox, true);
  requireIfPresent(svgRule, svgLabel + '（防溢出）', 'overflow', /^hidden$/, true);
  requireIfPresent(svgRule, svgLabel, 'min-width', /^(?:0|0px|16px)$/, true);
  requireIfPresent(svgRule, svgLabel, 'min-height', /^(?:0|0px|16px)$/, true);
}

/** 从 start 起按括号/字符串/注释配平截取到顶层分号（供提取顶层常量初始化）。 */
function sliceStatementToSemicolon(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const nl = text.indexOf('\n', i + 2);
      if (nl < 0) return '';
      i = nl;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return '';
      i = end + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || text.charCodeAt(i) === 96) {
      const quote = ch;
      i++;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === quote) break;
        i++;
      }
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ';' && depth === 0) return text.slice(start, i + 1);
  }
  return '';
}

/** 列出源码里的顶层函数声明与顶层 const 声明原文（含类型标注，稍后统一剥离）。 */
function listTopLevelDeclarations(text) {
  const functions = new Map();
  const constants = new Map();
  const fnRe = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm;
  let hit;
  while ((hit = fnRe.exec(text)) !== null) {
    const open = text.indexOf('{', hit.index + hit[0].length);
    if (open < 0) continue;
    const block = sliceBalanced(text, open);
    if (block.length === 0) continue;
    functions.set(hit[1], text.slice(hit.index, open + block.length));
  }
  const constRe = /^const\s+([A-Za-z_$][\w$]*)\b[^=;\n]*=\s*/gm;
  while ((hit = constRe.exec(text)) !== null) {
    const initStart = hit.index + hit[0].length;
    const stmt = sliceStatementToSemicolon(text, initStart);
    if (stmt.length === 0) continue;
    constants.set(hit[1], text.slice(hit.index, initStart) + stmt);
    constRe.lastIndex = initStart + stmt.length;
  }
  return { functions, constants };
}

/**
 * 抽出 settings-domain 两个解析器及其传递依赖（同文件顶层辅助函数 / 常量），
 * 在隔离沙箱里按 connection 的只读解析语义执行。
 * @param slotSurface - DesktopSettingsDomainSlot.ets 源码。
 * @returns 执行后的两个解析器与可变异声明列表；缺函数时 errors 非空。
 */
function loadDomainParserRuntime(slotSurface) {
  const errors = [];
  const { functions, constants } = listTopLevelDeclarations(slotSurface);
  const seeds = ['parseDomainRegistrySnapshot', 'parseDomainSnapshot'];
  for (const seed of seeds) {
    if (!functions.has(seed)) {
      errors.push('DesktopSettingsDomainSlot.ets 缺 ' + seed + '()（注册表/单槽运行时行为门禁需要）');
    }
  }
  if (errors.length > 0) return { errors, registry: undefined, snapshot: undefined, declarations: [] };

  const pickedFunctions = new Map();
  const pickedConsts = new Map();
  const pending = [...seeds];
  const seen = new Set();
  while (pending.length > 0) {
    const name = pending.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const decl = functions.get(name);
    if (decl !== undefined) {
      pickedFunctions.set(name, decl);
    } else {
      const constDecl = constants.get(name);
      if (constDecl === undefined) continue;
      pickedConsts.set(name, constDecl);
    }
    const body = decl !== undefined ? decl : constants.get(name);
    for (const id of scanTopLevelIdentifiers(body)) {
      const fnDecl = functions.get(id);
      if (fnDecl !== undefined) {
        if (!seen.has(id)) pending.push(id);
        continue;
      }
      const constDecl = constants.get(id);
      if (constDecl !== undefined) {
        const init = constDecl.slice(constDecl.indexOf('=') + 1);
        // 箭头函数常量按声明参与传递依赖；纯字面量常量只作数据注入。
        const callable = /=>|\bfunction\b/.test(init);
        if (callable) {
          if (!pickedConsts.has(id)) pickedConsts.set(id, constDecl);
          if (!seen.has(id)) pending.push(id);
        } else if (!pickedConsts.has(id)) {
          pickedConsts.set(id, constDecl);
        }
      }
    }
  }

  const declarations = [];
  const chunks = [];
  for (const [name, source] of pickedFunctions.entries()) {
    declarations.push({ name, kind: 'function', source });
    chunks.push(stripArkTsTypes(source));
  }
  for (const [name, source] of pickedConsts.entries()) {
    declarations.push({ name, kind: 'const', source });
    chunks.push(stripArkTsTypes(source));
  }
  chunks.push('this.__domainParsers = { registry: parseDomainRegistrySnapshot, snapshot: parseDomainSnapshot };');

  const sandbox = {
    parseJson: (value) => {
      if (typeof value !== 'string') return undefined;
      try {
        const parsed = JSON.parse(value);
        if (parsed === null || parsed === undefined) return undefined;
        return parsed;
      } catch (_) {
        return undefined;
      }
    },
    getString: (value, key) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const field = value[key];
      return typeof field === 'string' ? field : undefined;
    },
    getBoolean: (value, key) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const field = value[key];
      return typeof field === 'boolean' ? field : undefined;
    },
    getNumber: (value, key) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const field = value[key];
      return typeof field === 'number' ? field : undefined;
    },
    getArray: (value, key) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const field = value[key];
      return Array.isArray(field) ? field : undefined;
    }
  };
  try {
    runInNewContext(chunks.join('\n'), sandbox);
  } catch (error) {
    return {
      errors: ['无法执行 DesktopSettingsDomainSlot.ets 解析器行为断言：' + error.message],
      registry: undefined,
      snapshot: undefined,
      declarations
    };
  }
  const parsers = sandbox.__domainParsers ?? {};
  return {
    errors,
    registry: typeof parsers.registry === 'function' ? parsers.registry : undefined,
    snapshot: typeof parsers.snapshot === 'function' ? parsers.snapshot : undefined,
    declarations
  };
}

/** 提取标识符（用于解析器传递依赖收集，字符串/注释里的词不会命中同文件声明名）。 */
function scanTopLevelIdentifiers(text) {
  const clean = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/\x60(?:\\.|[^\x60\\])*\x60/g, '\x60\x60');
  const ids = new Set();
  for (const hit of clean.matchAll(/[A-Za-z_$][\w$]*/g)) ids.add(hit[0]);
  return ids;
}

/** 在源码里只变换解析器相关声明（供自检构造变异体，不动文件）。 */
function transformDomainParserDeclarations(slotSurface, transform) {
  const runtime = loadDomainParserRuntime(slotSurface);
  let text = slotSurface;
  for (const decl of runtime.declarations) {
    const next = transform(decl.source, decl);
    if (typeof next !== 'string' || next === decl.source) continue;
    if (!text.includes(decl.source)) continue;
    text = text.split(decl.source).join(next);
  }
  return text;
}

/**
 * 运行时行为门禁：ArkWeb runJavaScript 在部分情况下会把 JSON 字符串再包一层引号
 * （即页面返回 JSON.stringify(...) 字符串时，原生拿到的是一层转义引号包裹的字符串）。
 * 对照 DesktopConversationRegionSurface.ets:66-67 的双层解析：注册表预检与单槽快照
 * 都必须同时接受「原始 JSON」与「再包一层引号」，畸形输入安全拒绝且不抛异常。
 */
function checkDomainSnapshotParsing(sources, errors) {
  const runtime = loadDomainParserRuntime(sources.settingsDomainEts);
  if (runtime.errors.length > 0) {
    for (const error of runtime.errors) errors.push(error);
    return;
  }
  if (runtime.registry === undefined || runtime.snapshot === undefined) {
    errors.push('DesktopSettingsDomainSlot.ets 注册表/单槽解析器不可执行（行为门禁无法验证）');
    return;
  }
  const call = (fn, input) => {
    try {
      return { ok: true, value: fn(input) };
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : String(error) };
    }
  };
  const describe = (outcome) => {
    if (!outcome.ok) return 'THROW:' + outcome.error;
    try { return JSON.stringify(outcome.value); } catch (_) { return String(outcome.value); }
  };

  // ---------- 注册表预检解析器 ----------
  const registryData = {
    ready: true,
    error: '',
    slots: [
      { slot: 'settings.models.footer', count: 2, keys: [' z-key ', 'a-key', 'z-key'] },
      { slot: 'settings.models.footer', count: 9, keys: ['duplicate-slot'] },
      { slot: 'settings.unknown.synthetic', count: 1, keys: ['x'] },
      { slot: 'settings.section.icon', count: 1, keys: ['general'] }
    ]
  };
  const registryRaw = JSON.stringify(registryData);
  const registryWrapped = JSON.stringify(registryRaw);
  const registryShapeOk = (value) => {
    if (value === null || typeof value !== 'object') return false;
    if (value.ready !== true || value.error !== '') return false;
    if (!Array.isArray(value.slots) || value.slots.length !== 2) return false;
    const first = value.slots[0];
    const second = value.slots[1];
    if (first === null || typeof first !== 'object' || second === null || typeof second !== 'object') return false;
    if (first.slot !== 'settings.models.footer' || first.count !== 2) return false;
    if (!Array.isArray(first.keys) || first.keys.join(',') !== 'z-key,a-key') return false;
    if (second.slot !== 'settings.section.icon' || second.count !== 1) return false;
    if (!Array.isArray(second.keys) || second.keys.join(',') !== 'general') return false;
    return true;
  };
  const registryRawOutcome = call(runtime.registry, registryRaw);
  if (!registryRawOutcome.ok || !registryShapeOk(registryRawOutcome.value)) {
    errors.push('DesktopSettingsDomainSlot.ets 注册表解析器未正确处理原始 JSON 返回值：' + describe(registryRawOutcome));
  }
  const registryWrappedOutcome = call(runtime.registry, registryWrapped);
  if (!registryWrappedOutcome.ok || !registryShapeOk(registryWrappedOutcome.value)) {
    errors.push('DesktopSettingsDomainSlot.ets 注册表解析器未解出 runJavaScript 在 JSON 外层多包的一层引号' +
      '（对照 DesktopConversationRegionSurface.ets:66-67 双层解析；应得到与原始 JSON 相同结果）：' +
      describe(registryWrappedOutcome));
  }
  const registryMalformed = [
    ['空串', ''],
    ['纯空白', '   '],
    ['非 JSON 文本', 'not-json'],
    ['截断 JSON', '{"ready":true,"slots":['],
    ['外层多包引号的畸形文本', JSON.stringify('{"ready":true')],
    ['超长输入', '{"ready":true,"slots":[]}' + 'x'.repeat(262145)]
  ];
  for (const [label, input] of registryMalformed) {
    const outcome = call(runtime.registry, input);
    const safe = outcome.ok && (outcome.value === undefined ||
      (outcome.value !== null && typeof outcome.value === 'object' &&
        outcome.value.ready === false && Array.isArray(outcome.value.slots) && outcome.value.slots.length === 0));
    if (!safe) {
      errors.push('DesktopSettingsDomainSlot.ets 注册表解析器对畸形输入（' + label +
        '）未安全拒绝（应返回 undefined 或 ready=false 的空快照，且不抛异常）：' + describe(outcome));
    }
  }

  // ---------- 单槽快照解析器 ----------
  const snapshotData = {
    slot: 'settings.models.footer',
    key: 'deepseek',
    target: 'https://host.local/?a=1',
    ready: true,
    height: 52,
    error: '',
    empty: false
  };
  const snapshotRaw = JSON.stringify(snapshotData);
  const snapshotWrapped = JSON.stringify(snapshotRaw);
  const snapshotShapeOk = (value) => {
    if (value === null || typeof value !== 'object') return false;
    return value.slot === 'settings.models.footer' && value.key === 'deepseek' &&
      value.target === 'https://host.local/?a=1' && value.ready === true && value.empty === false &&
      value.clipped === false && value.height === 52 && value.error === '' &&
      value.hasSlot === true && value.hasKey === true && value.hasTarget === true;
  };
  const snapshotRawOutcome = call(runtime.snapshot, snapshotRaw);
  if (!snapshotRawOutcome.ok || !snapshotShapeOk(snapshotRawOutcome.value)) {
    errors.push('DesktopSettingsDomainSlot.ets 单槽快照解析器未正确处理原始 JSON 返回值：' + describe(snapshotRawOutcome));
  }
  const snapshotWrappedOutcome = call(runtime.snapshot, snapshotWrapped);
  if (!snapshotWrappedOutcome.ok || !snapshotShapeOk(snapshotWrappedOutcome.value)) {
    errors.push('DesktopSettingsDomainSlot.ets 单槽快照解析器未解出 runJavaScript 在 JSON 外层多包的一层引号' +
      '（对照 DesktopConversationRegionSurface.ets:66-67 双层解析；应得到与原始 JSON 相同结果）：' +
      describe(snapshotWrappedOutcome));
  }
  // sidebar-footer 形状（无 slot/key/target 回显，只有 contentHeight）也必须支持外层多包引号。
  const footerRaw = JSON.stringify({ ready: true, contentHeight: 96 });
  const footerWrapped = JSON.stringify(footerRaw);
  for (const [label, input] of [['原始回复', footerRaw], ['外层多包引号', footerWrapped]]) {
    const outcome = call(runtime.snapshot, input);
    const value = outcome.ok ? outcome.value : undefined;
    const ok = outcome.ok && value !== null && typeof value === 'object' && value.ready === true &&
      value.height === 96 && value.empty === false && value.hasSlot === false &&
      value.hasKey === false && value.hasTarget === false;
    if (!ok) {
      errors.push('DesktopSettingsDomainSlot.ets 单槽快照解析器未正确处理 sidebar-footer 形状的' + label +
        '（contentHeight 应归一化为 height=96）：' + describe(outcome));
    }
  }
  // 高度上限钳制在原始与多包一层两条路径上必须一致。
  const tallData = { ready: true, slot: 'settings.models.footer', height: 999999 };
  const tallRaw = JSON.stringify(tallData);
  const tallWrapped = JSON.stringify(tallRaw);
  for (const [label, input] of [['原始回复', tallRaw], ['外层多包引号', tallWrapped]]) {
    const outcome = call(runtime.snapshot, input);
    const value = outcome.ok ? outcome.value : undefined;
    const ok = outcome.ok && value !== null && typeof value === 'object' && value.ready === true &&
      value.height === 12000 && value.clipped === true;
    if (!ok) {
      errors.push('DesktopSettingsDomainSlot.ets 单槽快照解析器未正确处理超高快照的' + label +
        '（height 应钳制到 12000 且 clipped=true）：' + describe(outcome));
    }
  }
  const snapshotMalformed = [
    ['空串', ''],
    ['纯空白', '   '],
    ['非 JSON 文本', 'not-json'],
    ['截断 JSON', '{"ready":true,"height":52'],
    ['外层多包引号的畸形文本', JSON.stringify('{broken')],
    ['超长输入', JSON.stringify({ ready: true, error: 'x'.repeat(4100) })]
  ];
  for (const [label, input] of snapshotMalformed) {
    const outcome = call(runtime.snapshot, input);
    const safe = outcome.ok && (outcome.value === undefined ||
      (outcome.value !== null && typeof outcome.value === 'object' &&
        outcome.value.ready === false && outcome.value.height === 0 &&
        outcome.value.slot === '' && outcome.value.key === '' && outcome.value.target === ''));
    if (!safe) {
      errors.push('DesktopSettingsDomainSlot.ets 单槽快照解析器对畸形输入（' + label +
        '）未安全拒绝（应返回 undefined 或 ready=false 的空快照，且不抛异常）：' + describe(outcome));
    }
  }
}

/** 实现事实校验：最近 settings 变更的源码级 / 行为级断言。 */
// Replay the actual state transitions. A registration alone cannot reserve a row,
// and a late slot callback must not revive a discarded registration.
function checkChromeLayout(sources, errors) {
  const pane = sources.settingsPane;
  const chrome = extractCallable(pane, 'settingsDomainChrome');
  const fixed = ['settings.header', 'settings.trigger', 'settings.action', 'settings.close'];
  const automatic = ['settings.notice', 'settings.onboarding'];
  try {
    for (const slot of [...fixed, ...automatic]) {
      const node = chrome.slice(chrome.indexOf("domainSlot: '" + slot + "'")).split(' })')[0];
      assert.ok(node.includes('onSlotVisible:') && node.includes("this.noteChromeSlot('" + slot + "', visible)"), slot);
    }
    assert.ok(chrome.includes('.height(this.chromeRowHeight())'), 'chrome row height');
    assert.ok(!chrome.includes('Column({ space:'), 'no unconditional vertical gap');
    for (const slot of automatic) assert.ok(chrome.includes("this.chromeTopGap('" + slot + "')"), slot);
    const slots = extractCallable(sources.settingsDomainEts, 'desktopDomainSlotHas').replace('export ', '');
    const methods = ['noteChromeSlot', 'chromeRowHeight', 'chromeTopGap', 'applyDomainRegistrations']
      .map(name => extractCallable(pane, name)).join('\n');
    const script = stripTypeScriptTypes(slots + '\nclass Pane { ' + methods + ' }\nnew Pane()');
    const view = runInNewContext(script);
    view.visibleChromeSlots = [];
    view.domainIconReadyIds = [];
    const rows = [...fixed, ...automatic].map(slot => ({ slot, count: 1, keys: [] }));
    view.applyDomainRegistrations(rows);
    assert.equal(view.chromeRowHeight(), 0, 'pending row');
    for (const slot of fixed) {
      view.noteChromeSlot(slot, true);
      assert.equal(view.chromeRowHeight(), 32, slot);
      assert.equal(view.chromeTopGap(automatic[0]), 0, 'empty notice');
      const previous = view.visibleChromeSlots;
      view.noteChromeSlot(slot, true);
      assert.equal(view.visibleChromeSlots, previous, 'duplicate feedback');
      view.noteChromeSlot(slot, false);
      assert.equal(view.chromeRowHeight(), 0, 'empty row');
    }
    view.noteChromeSlot(automatic[1], true);
    assert.equal(view.chromeTopGap(automatic[1]), 0, 'onboarding only');
    view.noteChromeSlot(automatic[0], true);
    assert.equal(view.chromeTopGap(automatic[0]), 0, 'notice first');
    assert.equal(view.chromeTopGap(automatic[1]), 4, 'notice and onboarding');
    view.noteChromeSlot(fixed[1], true);
    view.noteChromeSlot(fixed[2], true);
    view.noteChromeSlot(fixed[1], false);
    assert.equal(view.chromeRowHeight(), 32, 'remaining action');
    assert.equal(view.chromeTopGap(automatic[0]), 4, 'fixed and auto');
    view.applyDomainRegistrations([]);
    view.noteChromeSlot(fixed[1], true);
    assert.equal(view.chromeRowHeight(), 0, 'stale callback');
    assert.equal(view.visibleChromeSlots.length, 0, 'registration reset');
  } catch (error) {
    errors.push('设置顶部槽位未按实际可见性布局 ' + error.message);
  }
}

export function validateImplementation(sources) {
  const errors = [];
  checkSectionIconPlacement(sources, errors);
  checkChromeLayout(sources, errors);
  checkSectionIconDomainRule(sources, errors);
  checkDomainSlotLiteBoot(sources, errors);
  checkSectionMapping(sources, errors);
  checkHostDomainSelection(sources, errors);
  checkSettingsEntryScope(sources, errors);
  checkDomainSnapshotParsing(sources, errors);
  return errors;
}

/** 以契约里的本域行覆盖/追加台账（供自检构造变异体，不写盘）。 */
function cloneLedger() {
  return SETTINGS_DOMAIN_SLOTS.map((row) => ({ ...row }));
}

/** 执行两种真实宿主的轮询和生命周期。用手动完成的桥请求与虚拟时钟控制返回顺序。 */
async function checkDomainPolling(source) {
  const parsers = loadDomainParserRuntime(source);
  assert.deepEqual(parsers.errors, []);
  const constants = [...listTopLevelDeclarations(source).constants.values()].join('\n');
  for (const registry of [false, true]) {
    const name = registry ? 'DesktopSettingsDomainRegistry' : 'DesktopSettingsDomainSlot';
    // 只取首个 UI Builder 前的成员和方法，保留生产字段初始化及实际通知去重逻辑。
    const start = source.indexOf('export struct ' + name + ' ');
    const end = source.indexOf('\n  @Builder', start);
    assert.ok(start >= 0 && end > start, name);
    const body = source.slice(start, end).replace('export struct', 'class')
      .replace(/@(State|Prop|Watch\('[^']+'\))\s+/g, '');
    const script = stripTypeScriptTypes(constants + '\n' + body + '\n}\nnew ' + name + '()');
    let now = 1000;
    let parses = 0;
    const host = runInNewContext(script, {
      Date: { now: () => now }, webview: { WebviewController: class {} },
      parseDomainSnapshot: raw => { parses++; return parsers.snapshot(raw); },
      parseDomainRegistrySnapshot: raw => { parses++; return parsers.registry(raw); }
    });
    const events = [];
    const requests = [];
    Object.assign(host, {
      registered: true, domainSlot: 'settings.header', launchUrl: 'https://unit.invalid/',
      documentReady: true, pollDeadline: Infinity,
      onContentHeight: height => events.push(height),
      onRegistrations: rows => events.push(rows[0]?.count)
    });
    host.controller.runJavaScript = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
    const read = () => {
      const index = requests.length;
      const done = host.poll();
      assert.equal(requests.length, index + 1, name + ' 必须能发起下一次读取');
      return { ...requests[index], done };
    };
    const overlap = async () => {
      const count = requests.length;
      const done = host.poll();
      assert.equal(requests.length, count, name + ' 不得重叠读取');
      await done;
    };
    const finish = async (request, value) => {
      request.resolve(JSON.stringify(registry ?
        { ready: true, slots: [{ slot: host.domainSlot, count: value }] } :
        { ready: true, slot: host.domainSlot, height: value }));
      await request.done;
    };
    const first = read();
    await overlap();
    await finish(first, 12);
    let writes = 0;
    for (const key of registry ? ['registryState'] : ['slotState', 'contentHeight']) {
      let current = host[key];
      Object.defineProperty(host, key, {
        get: () => current, set: value => { writes++; current = value; }
      });
    }
    await finish(read(), 12);
    assert.equal(parses, 1, name + ' 同值复用');
    assert.equal(writes, 0, name + ' 同值不重复写入状态');
    await finish(read(), 24);
    assert.deepEqual(events, [12, 24]);
    const rejected = read();
    rejected.reject(new Error('bridge unavailable'));
    await rejected.done;
    const expired = read();
    now += 60000;
    const replacement = read();
    await finish(expired, 36);
    await overlap();
    await finish(replacement, 48);
    const previous = read();
    host.stopPolling();
    host.documentEpoch++;
    const fresh = read();
    await finish(previous, 60);
    await overlap();
    await finish(fresh, 48);
    assert.equal(parses, 4, name + ' 换页后重新校验同值，忽略旧请求');
    assert.deepEqual(events, [12, 24, 48]);
    const late = read();
    host.aboutToDisappear();
    const before = events.slice();
    await finish(late, 72);
    assert.deepEqual(events, before, name + ' 卸载后不得回写');
    assert.equal(parses, 4);
  }
}

async function main() {
  for (const file of [CONTRACT, HOST_CLIENT, SURFACE, SETTINGS_PANE, SETTINGS_DOMAIN_ETS, PLUGIN_SECTIONS_ETS]) {
    if (!existsSync(file)) { console.error(`❌ 缺少前置文件：${file}`); process.exit(3); }
  }
  let contract;
  try {
    contract = JSON.parse(readFileSync(CONTRACT, 'utf8'));
  } catch (error) {
    console.error(`❌ 契约不是合法 JSON：${error.message}`);
    process.exit(1);
  }
  const modes = readModes();
  const coreRoot = findCoreRoot();
  const args = process.argv.slice(2);
  const sources = {
    settingsPane: readFileSync(SETTINGS_PANE, 'utf8'),
    settingsDomainEts: readFileSync(SETTINGS_DOMAIN_ETS, 'utf8'),
    pluginSectionsEts: readFileSync(PLUGIN_SECTIONS_ETS, 'utf8'),
    hostClient: readFileSync(HOST_CLIENT, 'utf8')
  };

  await checkDomainPolling(sources.settingsDomainEts);
  console.log('✅ 设置单槽及注册表轮询复用、超时接管和旧请求隔离');
  if (args.includes('--self-test')) {
    const noReuse = sources.settingsDomainEts.replaceAll('raw === this.acceptedRaw', 'false');
    await assert.rejects(checkDomainPolling(noReuse), /同值复用/);
    console.log('  ok    判红：移除轮询同值复用');
    const failures = [];
    const expectFail = (name, ledger, mutatedContract = contract, scan = coreRoot) => {
      const errors = validate(ledger, mutatedContract, modes, scan);
      if (errors.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${errors[0]}`); }
    };
    const cloneContract = () => JSON.parse(JSON.stringify(contract));
    const nativeId = 'settings.models.footer';
    const fallbackId = 'settings.action';

    // 先造一份"footer 已转正"的契约 + 台账，后续变异体都在这个前提下破坏单条判据。
    const nativeContract = cloneContract();
    const nativeRow = nativeContract.slots.find((row) => row.id === nativeId);
    nativeRow.surface = 'native';
    nativeRow.mode = 'settings-domain';
    nativeRow.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1 / '
      + 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets:1';
    nativeRow.note = '测试用：footer 已按 settings-domain 承载';
    const nativeLedger = cloneLedger();
    const nativeEntry = nativeLedger.find((row) => row.id === nativeId);
    nativeEntry.verdict = 'native';
    nativeEntry.target = '测试用原生位置';

    const flipped = cloneLedger();
    const flippedRow = flipped.find((row) => row.id === nativeId);
    flippedRow.verdict = 'fallback';
    flippedRow.reason = '测试用：把已判 native 的槽退回回退';
    delete flippedRow.target;
    expectFail('台账把 native 槽退回 fallback（契约是 native）', flipped, nativeContract);

    const missing = cloneLedger().filter((row) => row.id !== 'connectors.custom');
    expectFail('台账漏登一个契约里存在的本域槽', missing);

    const duplicated = cloneLedger();
    duplicated.push({ ...duplicated[0] });
    expectFail('台账重复登记同一槽', duplicated);

    const badVerdict = cloneLedger();
    // 去掉 target 才能真的命中“native 却缺原生位置”的判据；只改 verdict 时，
    // 原本就带 target 的行仍然合法，变异体永远不会被判红。
    const badTarget = badVerdict[0];
    badTarget.verdict = 'native';
    delete badTarget.target;
    expectFail('台账 native 行缺 target', badVerdict);

    const dropped = cloneContract();
    dropped.slots = dropped.slots.filter((row) => row.id !== fallbackId);
    expectFail('契约删掉一个本域槽（台账还在）', cloneLedger(), dropped);

    const extra = cloneContract();
    extra.slots.push({ id: 'settings.synthetic.extra', kind: 'single', scope: '', owner: 'synthetic',
      surface: 'webui-fallback', note: '测试用：契约多出一个本域槽' });
    expectFail('契约多出一个台账没有的本域槽', cloneLedger(), extra);

    // native + anchor 只写宿主侧：双登记必须判红（有 mode 才走到 anchor 判定）。
    const halfAnchor = cloneContract();
    const target = halfAnchor.slots.find((row) => row.id === nativeId);
    target.surface = 'native';
    target.mode = 'settings-domain';
    target.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1';
    target.note = '测试用：只登记宿主侧';
    expectFail('native 行 anchor 缺少 ArkUI 挂载点', nativeLedger, halfAnchor);

    const wrongMode = cloneContract();
    const wrong = wrongMode.slots.find((row) => row.id === nativeId);
    wrong.surface = 'native';
    wrong.mode = 'no-such-mode';
    wrong.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1 / DesktopSettingsDomainSlot.ets:1';
    wrong.note = '测试用：mode 不存在';
    expectFail('native 行 mode 两侧都不存在', nativeLedger, wrongMode);

    // 锚点漂移只在有核心树时验证：拿一条肯定不存在的 anchor 去扫。
    if (coreRoot.length > 0) {
      const drift = cloneLedger();
      drift[0].anchor = 'renderSlot(\'settings.no-such-slot\', {})';
      expectFail('台账 anchor 在原版文件里命中 0 次', drift);
    } else {
      console.log('  skip  锚点漂移变异体（没有解包核心树）');
    }

    // 最近 settings 变更的源码级 / 行为级断言：先断言基线成立，再证明每类退化都会判红。
    const baselineErrors = validateImplementation(sources);
    if (baselineErrors.length > 0) {
      failures.push('基线实现未满足新增断言');
      for (const error of baselineErrors.slice(0, 20)) {
        console.log(`  FAIL  基线实现：${error}`);
      }
    } else {
      console.log('  ok    基线：settings 实现事实全部成立');
    }
    const expectSourceFail = (name, mutate) => {
      const changed = mutate({ ...sources });
      const mutatedErrors = validateImplementation(changed);
      if (mutatedErrors.length === 0) {
        failures.push('source:' + name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${mutatedErrors[0]}`);
      }
    };
    expectSourceFail('加载中的空槽多占 32vp', input => ({
      ...input, settingsPane: replaceCallable(input.settingsPane, 'chromeRowHeight', fn => fn.replace('? 32 : 0', '? 32 : 32'))
    }));
    expectSourceFail('自动槽空载留间距', input => ({
      ...input, settingsPane: replaceCallable(input.settingsPane, 'chromeTopGap', fn => fn.replace('return 0;', 'return 4;'))
    }));
    expectSourceFail('退订后旧回调恢复空槽', input => ({
      ...input, settingsPane: replaceCallable(input.settingsPane, 'noteChromeSlot',
        fn => fn.replace('if (!desktopDomainSlotHas(this.domainRegistrations, slot)) { return; }', ''))
    }));
    expectSourceFail('丢失 action 可见回执', input => ({
      ...input, settingsPane: input.settingsPane.replace("this.noteChromeSlot('settings.action', visible)", '')
    }));
    expectSourceFail('settings.section.icon 退回 chrome 条', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'settingsDomainChrome',
        (fn) => fn.slice(0, -1) + " DesktopSettingsDomainSlot({ domainSlot: 'settings.section.icon' })\n}")
    }));
    expectSourceFail('desktopNavCell 图标槽脱离注册判断', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.split('desktopDomainSectionId(id)').join('id'))
    }));
    expectSourceFail('desktopNavCell 图标槽换错槽名', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/domainSlot\s*:\s*'settings\.section\.icon'/, "domainSlot: 'settings.wrong'"))
    }));
    expectSourceFail('desktopNavCell 图标槽脱离已注册行判断', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/if\s*\(\s*this\.domainIconRegistered\s*\(\s*id\s*\)\s*\)/, 'if (true)'))
    }));
    expectSourceFail('domainIconRegistered 漏掉原生 id 映射', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'domainIconRegistered',
        (fn) => fn.replace(/desktopDomainSectionId\s*\(\s*id\s*\)/, 'id'))
    }));
    expectSourceFail('desktopNavCell 空态缺原生图标兜底', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/\.visibility\([^\n]+\)/, '.visibility(Visibility.None)'))
    }));
    expectSourceFail('desktopNavCell 已注册行兜底图标被换掉', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/Image\s*\(\s*this\.sectionGlyph\s*\(\s*id\s*\)\s*\)/, "Image($r('app.media.dsh_settings_general'))"))
    }));
    expectSourceFail('desktopNavCell 未注册行图标被换掉', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/(else\s*\{\s*)Image\(/, '$1Text('))
    }));
    expectSourceFail('desktopNavCell 未注册行恢复多余 Stack', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/(else\s*\{\s*)(Image\([^}]+)/, '$1Stack() { $2 }'))
    }));
    expectSourceFail('预检页恢复全尺寸 overlay', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'build',
        (fn) => fn.replace('this.settingsDomainRegistry()', '').replace('.onAppear(', '.overlay(this.settingsDomainRegistry()).onAppear('))
    }));
    for (const attribute of ['position', 'hitTestBehavior', 'accessibilityLevel']) {
      expectSourceFail('预检页丢失 ' + attribute, (input) => ({
        ...input,
        settingsPane: replaceCallable(input.settingsPane, 'settingsDomainRegistry',
          (fn) => fn.replace('.' + attribute, '.removed'))
      }));
    }
    expectSourceFail('原生 id → models 映射漂移', (input) => ({
      ...input,
      settingsDomainEts: replaceCallable(input.settingsDomainEts, 'desktopDomainSectionId',
        (fn) => fn.replace("return 'models';", "return 'modelz';"))
    }));
    expectSourceFail('原生 id → agent-presets 映射缺失', (input) => ({
      ...input,
      settingsDomainEts: replaceCallable(input.settingsDomainEts, 'desktopDomainSectionId',
        (fn) => fn.replace("return 'agent-presets';", "return 'presets';"))
    }));
    expectSourceFail('plugin-section 前缀解析失效', (input) => ({
      ...input,
      pluginSectionsEts: replaceCallable(input.pluginSectionsEts, 'desktopPluginSectionId',
        (fn) => fn.replace(/return\s+section\.substring\([^;]+;/, "return '';"))
    }));
    expectSourceFail('R60 域槽 lite 回退新建第二个 controller', (input) => ({
      ...input,
      settingsDomainEts: replaceCallable(input.settingsDomainEts, 'tryLiteFallback',
        (fn) => fn.replace('this.liteExhausted = true;',
          'const extra = new webview.WebviewController();\n    this.liteExhausted = true;'))
    }));
    expectSourceFail('R60 域槽去掉 HTTP 失败的 lite 回退', (input) => ({
      ...input,
      settingsDomainEts: input.settingsDomainEts.replace(
        /\.onHttpErrorReceive\([\s\S]*?(?=\.onRenderExited\()/,
        (hook) => hook.replace('if (this.liteAttempt === true && this.tryLiteFallback()) { return; }', ''))
    }));
    expectSourceFail('R60 域槽去掉零第三方门控（registered 未注册也挂 Web）', (input) => ({
      ...input,
      settingsDomainEts: input.settingsDomainEts.replace(
        'return this.registered && this.hostUrl().length > 0 && this.slotState !== STATE_FAILED;',
        'return true;')
    }));
    expectSourceFail('R60 域槽丢掉焦点锚点', (input) => ({
      ...input,
      settingsDomainEts: input.settingsDomainEts.replace('.focusable(this.webFocusable())', '')
    }));
    expectSourceFail('provider-card 精确匹配守卫被删', (input) => ({
      ...input,
      hostClient: input.hostClient.replace(
        /if\s*\(\s*request\.slot\s*===\s*'settings\.models\.provider-card'\s*\)\s*return exact;/, '')
    }));
    expectSourceFail('provider-card 未精确匹配回退到其他 key', (input) => ({
      ...input,
      hostClient: input.hostClient.replace(
        "if (request.slot === 'settings.models.provider-card') return exact;",
        "if (request.slot === 'settings.models.provider-card') return exact.length > 0 ? exact : rows;")
    }));
    expectSourceFail('设置入口退回全页第一个 dialog 按钮', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'openSettingsSurface',
        () => 'function openSettingsSurface() {\n' +
          '\tif (typeof document === \'undefined\' || document === null) return;\n' +
          '\tconst button = document.querySelector(\'button[aria-haspopup="dialog"]\');\n' +
          '\tif (button !== null && button !== undefined) button.click();\n' +
          '}')
    }));
    expectSourceFail('账号菜单触发钮脱离 settings.launcher 槽', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'domainAccountMenuTrigger',
        (fn) => fn.replace('[data-slot="settings.launcher"]', 'body'))
    }));
    expectSourceFail('设置菜单项不再精确匹配文案', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'domainAccountMenuSettingsItem',
        (fn) => fn.replace(/if\s*\(\s*text\s*!==\s*label\s*\)\s*continue;/, ''))
    }));
    expectSourceFail('settings modal 定位退回任意 dialog', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'domainSettingsDialog',
        (fn) => fn.replace('[role="dialog"][data-shortcut-modal="settings"]', '[role="dialog"]'))
    }));

    // 新机制：activeSection 字段独立注入、与 section 原目标分离；客户端只按真实活动行选座，空态安全。
    expectSourceFail('ArkUI 图标槽缺少 activeSection @Prop', (input) => ({
      ...input,
      settingsDomainEts: input.settingsDomainEts.replace(
        /@Prop\s+(?:@Watch\([^)]*\)\s+)?activeSection\s*:\s*string\s*=\s*''/, '')
    }));
    expectSourceFail('ArkUI 把 activeSection 与 section 原目标合并注入', (input) => ({
      ...input,
      settingsDomainEts: replaceCallable(input.settingsDomainEts, 'startScripts',
        (fn) => fn.replace(/JSON\.stringify\(\s*this\.activeSection\s*\)/, 'JSON.stringify(this.domainSection)'))
    }));
    expectSourceFail('ArkUI onActiveSectionChanged 漏掉运行时同步', (input) => ({
      ...input,
      settingsDomainEts: replaceCallable(input.settingsDomainEts, 'onActiveSectionChanged',
        (fn) => fn.replace(/this\.pushActiveSection\s*\([^)]*\)\s*;/, ''))
    }));
    expectSourceFail('alignDomainIconSection 退回直接点击导航行自选', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'alignDomainIconSection',
        (fn) => fn.replace('if (desired.length === 0) return modal !== null;',
          'if (desired.length === 0) return modal !== null; current.click();'))
    }));
    expectSourceFail('desktopNavCell 的 activeSection 误传目标行 id', (input) => ({
      ...input,
      settingsPane: replaceCallable(input.settingsPane, 'desktopNavCell',
        (fn) => fn.replace(/activeSection\s*:\s*desktopDomainSectionId\s*\(\s*this\.section\s*\)/,
          'activeSection: desktopDomainSectionId(id)'))
    }));
    expectSourceFail('client readDomainRequest 丢掉 activeSection 字段', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'readDomainRequest',
        (fn) => fn.replace(/\n\s*activeSection\s*:\s*[^,\n]+,?/, ''))
    }));
    expectSourceFail('client readDomainRequest 把 activeSection 与 section 读成同一值', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'readDomainRequest',
        (fn) => fn.replace(/(activeSection\s*:\s*)[^\n,}]+/,
          "$1typeof globalThis[DOMAIN_SECTION_GLOBAL] === 'string' ? globalThis[DOMAIN_SECTION_GLOBAL] : ''"))
    }));
    expectSourceFail('settings.section.icon 选择退回按 section 原目标无脑选自身', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'domainIconDesiredSection',
        (fn) => fn.replace(/activeSection/g, 'section'))
    }));
    expectSourceFail('settings.section.icon 空态不安全落到任意其他行', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'domainIconDesiredSection',
        (fn) => fn.replace(/return '';/, "return ids[0] ?? '';"))
    }));
    expectSourceFail('startDomainProbe 在未校验 activeSection 时自选目标行', (input) => ({
      ...input,
      hostClient: replaceCallable(input.hostClient, 'startDomainProbe',
        (fn) => fn.replace('const tick = () => {',
          'const tick = () => {\n\t\tselectDomainSection(ctx, request.section, domain);'))
    }));

    // 解析器运行时行为门禁：原始 / 外层多包一层引号 / 畸形（含抛异常）都必须判红对应退化。
    const expectParserFail = (name, mutate) => {
      const changedEts = transformDomainParserDeclarations(sources.settingsDomainEts,
        (source, decl) => mutate(source, decl));
      if (changedEts === sources.settingsDomainEts) {
        failures.push('parser:' + name);
        console.log('  FAIL  解析器变异体未生效（实现结构变化，需更新自检）：' + name);
        return;
      }
      const mutatedErrors = validateImplementation({ ...sources, settingsDomainEts: changedEts });
      if (mutatedErrors.length === 0) {
        failures.push('parser:' + name);
        console.log('  FAIL  变异体未被判红：' + name);
      } else {
        console.log('  ok    判红：' + name + ' → ' + mutatedErrors[0]);
      }
    };
    const dropExtraQuoteUnwrap = (source) => {
      const ternary = source.replace(
        /typeof\s+([A-Za-z_$][\w$]*)\s*===\s*'string'\s*\?\s*parseJson\s*\([^)]*\)\s*:\s*([A-Za-z_$][\w$]*)/g,
        '$2');
      if (ternary !== source) return ternary;
      // early-return 风格：非字符串直接返回首层对象后立即截断，外层多包引号的字符串层不再二次解析。
      const guard = source.replace(
        /(if\s*\(\s*typeof\s+[A-Za-z_$][\w$]*\s*!==\s*'string'\s*\)\s*\{\s*return\s+[A-Za-z_$][\w$]*\s*;\s*\})/g,
        '$1 return undefined;');
      if (guard !== source) return guard;
      return source.replace(
        /(while\s*\(\s*)typeof\s+([A-Za-z_$][\w$]*)\s*===\s*'string'[^)]*\)\s*\{[^}]*\}/g,
        '$1false) {}');
    };
    const dropParseJsonInput = (source) =>
      source.replace(/parseJson\s*\(\s*[^()]*\)/g, "parseJson('')");

    expectParserFail('注册表解析器不再解外层引号（只解一层）', (source, decl) =>
      decl.name === 'parseDomainSnapshot' ? source : dropExtraQuoteUnwrap(source));
    expectParserFail('单槽快照解析器不再解外层引号（只解一层）', (source, decl) =>
      decl.name === 'parseDomainRegistrySnapshot' ? source : dropExtraQuoteUnwrap(source));
    expectParserFail('注册表解析器丢失原始返回文本解析', (source, decl) =>
      decl.name === 'parseDomainSnapshot' ? source : dropParseJsonInput(source));
    expectParserFail('单槽快照解析器丢失原始返回文本解析', (source, decl) =>
      decl.name === 'parseDomainRegistrySnapshot' ? source : dropParseJsonInput(source));
    expectParserFail('注册表解析器把畸形输入当就绪快照接受', (source, decl) =>
      decl.name !== 'parseDomainRegistrySnapshot' ? source :
        source.replace(/return\s+undefined\s*;/,
          "return { ready: true, slots: [], error: '' };"));
    expectParserFail('单槽快照解析器把畸形输入当就绪快照接受', (source, decl) =>
      decl.name !== 'parseDomainSnapshot' ? source :
        source.replace(/return\s+undefined\s*;/,
          "return { slot: '', key: '', target: '', ready: true, empty: false, clipped: false, " +
          "height: 1, error: '', hasSlot: false, hasKey: false, hasTarget: false };"));
    expectParserFail('单槽快照解析器遇到畸形输入直接抛异常', (source, decl) =>
      decl.name !== 'parseDomainSnapshot' ? source :
        source.replace(/return\s+undefined\s*;/, "throw new Error('malformed-json');"));

    const mutateDomainCss = (input, transform) => ({
      ...input,
      hostClient: input.hostClient.replace(/(const\s+DOMAIN_CSS\s*=\s*`)([\s\S]*?)(`;)/,
        (all, open, css, close) => open + transform(css) + close)
    });
    expectSourceFail('图标规则退回旧的后代空格选择器', (input) => mutateDomainCss(input, (css) =>
      css.replace(/html(\[data-dshm-native-plugin-surface="settings-domain"\])\s*(\[data-dshm-domain-slot="settings\.section\.icon"\])/,
        'html$1 $2')));
    expectSourceFail('图标槽根规则丢失 16x16 高度约束', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)height:\s*16px\s*!important;/,
        '$1height: auto !important;')));
    expectSourceFail('图标槽根规则宽高约束被放宽', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)width:\s*16px\s*!important;/,
        '$1width: 100% !important;')));
    expectSourceFail('图标槽去掉 inline 行高 0 覆盖', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)line-height:\s*0\s*!important;/,
        '$1line-height: 22px !important;')));
    expectSourceFail('图标槽行高 0 丢失 !important（压不住 inline 行高）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)line-height:\s*0\s*!important;/,
        '$1line-height: 0;')));
    expectSourceFail('图标槽后代 * 解除 16px 上限', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*\*\s*\{[^}]*?)max-width:\s*16px\s*!important;/,
        '$1max-width: none !important;')));
    expectSourceFail('图标槽根规则 overflow 不再裁边', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)overflow:\s*hidden\s*!important;/,
        '$1overflow: visible !important;')));
    expectSourceFail('图标槽根规则出现非零 padding（固定槽内会裁切图标）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)padding:\s*0\s*!important;/,
        '$1padding: 2px !important;')));
    expectSourceFail('图标槽根规则丢失 border-box（16x16 内容盒会溢出被裁）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-slot="settings\.section\.icon"\]\s*\[data-dshm-domain-target\]\s*\{[^}]*?)box-sizing:\s*border-box\s*!important;/,
        '$1box-sizing: content-box !important;')));
    expectSourceFail('图标槽后代 * 去掉行高 0 覆盖（span/svg 可能被行高撑开）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*\*\s*\{[^}]*?)line-height:\s*0\s*!important;/,
        '$1line-height: 22px !important;')));
    expectSourceFail('图标槽后代 * 去掉 vertical-align: top（inline 基线偏移）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*\*\s*\{[^}]*?)vertical-align:\s*top\s*!important;/,
        '$1vertical-align: baseline !important;')));
    expectSourceFail('图标槽 span 规则退化为 inline（行盒基线偏移）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*span\s*\{[^}]*?)display:\s*flex\s*!important;/,
        '$1display: inline !important;')));
    expectSourceFail('图标槽 span 规则放开 overflow（内嵌图标可能溢出）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*span\s*\{[^}]*?)overflow:\s*hidden\s*!important;/,
        '$1overflow: visible !important;')));
    expectSourceFail('图标槽 span 规则被非零行高覆盖', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*span\s*\{[^}]*?)(\})/,
        '$1line-height: 22px !important; $2')));
    expectSourceFail('图标槽 svg 规则尺寸失控', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*svg\s*\{[^}]*?)width:\s*16px\s*!important;/,
        '$1width: 32px !important;')));
    expectSourceFail('图标槽 svg 规则 flex none 丢失（固定槽内被压缩/撑开）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*svg\s*\{[^}]*?)flex:\s*none\s*!important;/,
        '$1flex: 1 1 auto !important;')));
    expectSourceFail('图标槽 svg 规则被非零行高覆盖', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*svg\s*\{[^}]*?)(\})/,
        '$1line-height: 22px !important; $2')));
    expectSourceFail('图标槽 svg 规则放开 overflow', (input) => mutateDomainCss(input, (css) =>
      css.replace(/(\[data-dshm-domain-target\]\s*svg\s*\{[^}]*?)(\})/,
        '$1overflow: visible !important; $2')));
    expectSourceFail('图标槽 span 选择器把根属性拆成后代空格', (input) => mutateDomainCss(input, (css) =>
      css.replace('html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] span',
        'html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] span')));
    expectSourceFail('图标槽 span 规则缺失（无法约束内嵌 span）', (input) => mutateDomainCss(input, (css) =>
      css.replace(/\nhtml\[data-dshm-native-plugin-surface="settings-domain"\]\[data-dshm-domain-slot="settings\.section\.icon"\] \[data-dshm-domain-target\] span \{[^}]*\}/,
        '')));

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${failures.length === 0 ? '全部' : failures.length} 类变异体判红`);
    return;
  }

  const errors = validate(SETTINGS_DOMAIN_SLOTS, contract, modes, coreRoot);
  const implErrors = validateImplementation(sources);
  const allErrors = [...errors, ...implErrors];
  if (allErrors.length > 0) {
    for (const error of allErrors.slice(0, 40)) { console.log(`  FAIL  ${error}`); }
    if (allErrors.length > 40) { console.log(`  … 还有 ${allErrors.length - 40} 条`); }
    console.error(`❌ settings 域台账 / 实现事实 ${allErrors.length} 项不成立`);
    process.exit(1);
  }
  const natives = SETTINGS_DOMAIN_SLOTS.filter((row) => row.verdict === 'native').length;
  console.log(`✅ settings 域台账：${SETTINGS_DOMAIN_SLOTS.length} 槽，native ${natives} / fallback ` +
    `${SETTINGS_DOMAIN_SLOTS.length - natives}；原版锚点对账 ${coreRoot.length > 0 ? '通过（' + coreRoot.split(/[\\/]/).slice(-1)[0] + '）' : '跳过（无核心树）'}`);
  console.log(`   id：${settingsDomainSlotIds().join(', ')}`);
  console.log('✅ settings 实现断言：desktopNavCell 图标槽与 activeSection 独立注入 / 图标槽同根选择器与16×16及行高约束 / 分区 id 映射 / provider-card 精确 key / 设置入口限定');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-settings-domain-slots.mjs')) { await main(); }
