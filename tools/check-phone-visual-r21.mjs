#!/usr/bin/env node
/**
 * 第 21 轮任务 5 门禁：手机 WebApp 暗色/系统蓝残留 + R20 手机 P3 覆盖。
 *
 * 【钉什么】
 *   WEB-BG      phone WebApp.ets 不再出现 sys.color.background_* / comp_background_* / sys.color.brand；
 *               工作区目录弹层 7 处系统背景改为现有 app 语义表面 token：
 *               SemanticColor.BG（platform_surface_1）4 处、BG_SECONDARY（platform_surface_2）3 处，
 *               ERROR 页整页底改 app.color.start_window_background（app 画布 #FFFFFF/#151517）。
 *   WEB-PRIMARY “使用此文件夹”主按钮不再走默认系统蓝胶囊：显式反色主按钮底/字，
 *               保留原 onClick 关闭回调、对话框无障碍语义与安全区扩展。
 *   TOKEN       phone color.json 仍只有 3 个既有键（本轮不新增颜色资源）；
 *               platform base/dark 的 surface_1/2 取值为 #FFFFFF/#FFFFFF 与 #232324/#2C2C2E。
 *   F11         UsageCard.ets 四档 token 条只包在 if (!this.useBalance) 内；
 *               check-usage-card.mjs 不再保留“四档用量条形图始终显示”旧断言，并钉住 !useBalance。
 *   F8          AgentExtAbility 保留 'new chat' / 'new session' 等口语命中，且无裸 '新建'。
 *   F3          appstate Notify 走 platform 资源（6 个标题 + 正文/占位/脱敏），
 *               phone EntryAbility attach notifier，platform NotificationCenter attach 绑定 strings context；
 *               base/en platform_cross_r16.json 含对应键。
 *   F10         rawfile 未引用项仅 notify_done.wav + 两个许可证文本文件；代码/profile 不得重新引用 notify_done.wav，
 *               代码引用的 rawfile 必须真实存在（probe-speech-16k.wav）。
 *
 * 用法：
 *   node tools/check-phone-visual-r21.mjs
 *   node tools/check-phone-visual-r21.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

const FILES = {
  web: 'phone/src/main/ets/pages/WebApp.ets',
  usageCard: 'phone/src/main/ets/form/pages/UsageCard.ets',
  usageGate: 'tools/check-usage-card.mjs',
  agentExt: 'phone/src/main/ets/agentextability/AgentExtAbility.ets',
  notify: 'appstate/src/main/ets/model/Notify.ets',
  notificationCenter: 'platform/src/main/ets/notify/NotificationCenter.ets',
  phoneEntry: 'phone/src/main/ets/entryability/EntryAbility.ets',
  platformTokens: 'platform/src/main/ets/ui/Tokens.ets',
  phoneBaseColor: 'phone/src/main/resources/base/element/color.json',
  phoneDarkColor: 'phone/src/main/resources/dark/element/color.json',
  platformBaseColor: 'platform/src/main/resources/base/element/color.json',
  platformDarkColor: 'platform/src/main/resources/dark/element/color.json',
  platformBaseNotify: 'platform/src/main/resources/base/element/platform_cross_r16.json',
  platformEnNotify: 'platform/src/main/resources/en_US/element/platform_cross_r16.json',
};

const TITLE_KEYS = ['approval', 'question', 'turn_done', 'task_done', 'failure', 'disconnected'];
const NOTIFY_KEYS = [
  ...TITLE_KEYS.map((k) => `platform_notify_title_${k}`),
  'platform_notify_untitled_session',
  'platform_notify_body_summary',
  'platform_notify_action_prefix',
  'platform_notify_redacted',
];
const EXPECTED_PHONE_COLORS = {
  base: {
    start_window_background: '#FFFFFF',
    desktop_state_warn_label: '#DD8629',
    desktop_state_business_primary: '#4176E6',
  },
  dark: {
    start_window_background: '#151517',
    desktop_state_warn_label: '#DD8629',
    desktop_state_business_primary: '#7AAAFF',
  },
};
const DEAD_RAWFILE_ALLOWLIST = [
  'licenses/LICENSES.txt',
  'licenses/OSS-NOTICES.txt',
  'notify_done.wav',
];

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少文件：${rel}`);
  return readFileSync(abs, 'utf8');
}

function parseJson(rel) {
  return JSON.parse(read(rel));
}

function colorMap(parsed) {
  const out = new Map();
  const rows = parsed && Array.isArray(parsed.color) ? parsed.color : [];
  for (const row of rows) {
    if (row && typeof row.name === 'string') out.set(row.name, String(row.value || '').toUpperCase());
  }
  return out;
}

function stringNameSet(parsed) {
  const out = new Set();
  const rows = parsed && (parsed.string || parsed.str) || [];
  for (const row of rows) {
    if (row && typeof row.name === 'string') out.add(row.name);
  }
  return out;
}

function listFiles(dir, predicate, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) listFiles(full, predicate, out);
    else if (predicate(full)) out.push(full);
  }
  return out;
}

function listRawfiles() {
  const root = join(ROOT, 'phone/src/main/resources/rawfile');
  return listFiles(root, () => true).map((p) => relative(root, p).replace(/\\/g, '/')).sort();
}

function phoneRuntimeText() {
  const parts = [];
  for (const file of listFiles(join(ROOT, 'phone/src/main/ets'), (p) => p.endsWith('.ets'))) {
    parts.push(readFileSync(file, 'utf8'));
  }
  parts.push(read('phone/src/main/module.json5'));
  for (const file of listFiles(
    join(ROOT, 'phone/src/main/resources/base/profile'),
    (p) => p.endsWith('.json'),
  )) {
    parts.push(readFileSync(file, 'utf8'));
  }
  return parts.join('\n');
}

function load() {
  return {
    web: read(FILES.web),
    usageCard: read(FILES.usageCard),
    usageGate: read(FILES.usageGate),
    agentExt: read(FILES.agentExt),
    notify: read(FILES.notify),
    notificationCenter: read(FILES.notificationCenter),
    phoneEntry: read(FILES.phoneEntry),
    platformTokens: read(FILES.platformTokens),
    phoneBaseColor: colorMap(parseJson(FILES.phoneBaseColor)),
    phoneDarkColor: colorMap(parseJson(FILES.phoneDarkColor)),
    platformBaseColor: colorMap(parseJson(FILES.platformBaseColor)),
    platformDarkColor: colorMap(parseJson(FILES.platformDarkColor)),
    platformBaseNotify: stringNameSet(parseJson(FILES.platformBaseNotify)),
    platformEnNotify: stringNameSet(parseJson(FILES.platformEnNotify)),
    rawfiles: listRawfiles(),
    phoneRuntime: phoneRuntimeText(),
  };
}

function extractBalanced(src, startMarker) {
  const at = src.indexOf(startMarker);
  if (at < 0) return '';
  const brace = src.indexOf('{', at + startMarker.length - 1);
  if (brace < 0) return '';
  let depth = 0;
  let quote = null;
  for (let i = brace; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); i = nl < 0 ? src.length : nl; continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { web } = data;

  /* ---------- WEB-BG：7 处系统背景 + 品牌系统蓝 ---------- */
  const systemBg = web.match(/sys\.color\.(?:background_[A-Za-z0-9_]+|comp_background_[A-Za-z0-9_]+)/g) || [];
  need('WEB-BG', systemBg.length === 0,
    `phone WebApp 仍残留系统背景色 ${systemBg.length} 处：${[...new Set(systemBg)].join(', ')}`);
  need('WEB-BG', !/sys\.color\.brand\b/.test(web), 'phone WebApp 仍引用 sys.color.brand（应为 app.color.desktop_state_business_primary）');
  need('WEB-BG', /import\s*\{[^}]*\bSemanticColor\b[^}]*\}\s*from\s*'platform'/.test(web),
    'phone WebApp 未从 platform 引入 SemanticColor（app 语义表面 token）');

  const overlay = extractBalanced(web, '@Builder\n  WorkspaceBrowserOverlay()');
  need('WEB-BG', overlay.length > 0, '未能切取 WorkspaceBrowserOverlay（锚点缺失）');
  const bgCount = (overlay.match(/SemanticColor\.BG\b/g) || []).length;
  const raisedCount = (overlay.match(/SemanticColor\.BG_SECONDARY\b/g) || []).length;
  need('WEB-BG', bgCount === 4, `WorkspaceBrowserOverlay 中 SemanticColor.BG 应为 4 处，实际 ${bgCount}`);
  need('WEB-BG', raisedCount === 3, `WorkspaceBrowserOverlay 中 SemanticColor.BG_SECONDARY 应为 3 处，实际 ${raisedCount}`);
  need('WEB-BG', !/sys\.color\.(?:background_|comp_background_)/.test(overlay), '目录选择弹层仍用系统背景色');

  /* ---------- ERROR 整页底走 app 画布 token ---------- */
  const errorRegion = (() => {
    const start = web.indexOf('if (this.phase === WebPhase.ERROR)');
    const end = web.indexOf('if (this.workspaceBrowserOpen)', start);
    return start >= 0 && end > start ? web.slice(start, end) : '';
  })();
  need('WEB-BG', errorRegion.length > 0, '未能切取 ERROR 覆盖层（锚点缺失）');
  need('WEB-BG', /\.backgroundColor\(\$r\('app\.color\.start_window_background'\)\)/.test(errorRegion),
    'ERROR 覆盖层底色未用 app.color.start_window_background（app 画布 token）');
  need('WEB-BG', !/sys\.color\.background_/.test(errorRegion), 'ERROR 覆盖层仍用系统背景色');

  /* ---------- WEB-PRIMARY：使用此文件夹主按钮显式反色主按钮 ---------- */
  const primaryRe = /Button\(\$r\('app\.string\.desktop_webapp_use_this_folder'\)\)([\s\S]*?)\.onClick\(\(\) => \{([\s\S]*?)\}\)(?:\.[A-Za-z0-9_]+\([^()]*\))*\s*\n\s*\}/;
  const primary = primaryRe.exec(overlay);
  need('WEB-PRIMARY', primary !== null, '未找到“使用此文件夹”按钮（锚点缺失）');
  if (primary) {
    const attrs = primary[1];
    const body = primary[2];
    need('WEB-PRIMARY', /\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\)/.test(attrs),
      '“使用此文件夹”缺少显式主按钮底色（仍会回落默认系统蓝胶囊）');
    need('WEB-PRIMARY', /\.fontColor\(\$r\('app\.color\.start_window_background'\)\)/.test(attrs),
      '“使用此文件夹”缺少显式反色前景（应取 app.color.start_window_background）');
    need('WEB-PRIMARY', /this\.closeWorkspaceBrowser\(\{ path: this\.workspaceBrowserPath, error: '' \}\);/.test(body),
      '“使用此文件夹”点击关闭/回传路径行为被改动');
  }
  need('WEB-A11Y', overlay.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)')
    && overlay.includes(".accessibilityText($r('app.string.desktop_webapp_pick_workspace'))")
    && overlay.includes('.expandSafeArea('),
    '工作区目录弹层的对话框语义/可读名称/安全区扩展被破坏');

  /* ---------- TOKEN：不新增 phone 颜色资源；platform surface 值成立 ---------- */
  const expectColorMap = (tag, map, expected, where) => {
    const keys = [...map.keys()].sort();
    const wantKeys = Object.keys(expected).sort();
    need(tag, keys.length === wantKeys.length && keys.every((k, i) => k === wantKeys[i]),
      `${where} 颜色键集合漂移（实际 ${keys.join(',')}；期望 ${wantKeys.join(',')}）`);
    for (const [k, v] of Object.entries(expected)) {
      need(tag, map.get(k) === v, `${where} ${k} 期望 ${v}，实际 ${map.get(k) || '缺失'}`);
    }
  };
  expectColorMap('TOKEN', data.phoneBaseColor, EXPECTED_PHONE_COLORS.base, 'phone base color.json');
  expectColorMap('TOKEN', data.phoneDarkColor, EXPECTED_PHONE_COLORS.dark, 'phone dark color.json');
  expectColorMap('TOKEN', data.platformBaseColor, {
    platform_brand: '#4176E6',
    platform_warning: '#F59E0B',
    platform_alert: '#EC1313',
    platform_confirm: '#22C55E',
    platform_surface_1: '#FFFFFF',
    platform_surface_2: '#FFFFFF',
    platform_divider: '#1A000000',
    platform_confirm_text: '#15803D',
    platform_warning_text: '#B45309',
    platform_alert_text: '#EC1313',
  }, 'platform base color.json');
  expectColorMap('TOKEN', data.platformDarkColor, {
    platform_brand: '#7AAAFF',
    platform_warning: '#F59E0B',
    platform_alert: '#F25A5A',
    platform_confirm: '#22C55E',
    platform_surface_1: '#232324',
    platform_surface_2: '#2C2C2E',
    platform_divider: '#1FFFFFFF',
    platform_confirm_text: '#4ED17E',
    platform_warning_text: '#F59E0B',
    platform_alert_text: '#F87171',
  }, 'platform dark color.json');
  need('TOKEN', /static readonly BG: Resource = \$r\('app\.color\.platform_surface_1'\);/.test(data.platformTokens)
    && /static readonly BG_SECONDARY: Resource = \$r\('app\.color\.platform_surface_2'\);/.test(data.platformTokens),
    'platform SemanticColor 表面 token 未映射到 platform_surface_1/2');

  /* ---------- F11：UsageCard 分支 + check-usage-card 旧断言 ---------- */
  const usagePattern = /if \(!this\.useBalance\) \{\s*Divider\(\)\.color\(HarmonyColor\.DIVIDER\)\s*this\.usageBar\(\$r\('app\.string\.platform_card_today'\), this\.usageNumber\(this\.usageToday\)\)\s*this\.usageBar\(\$r\('app\.string\.platform_card_5h'\), this\.usageNumber\(this\.usage5h\)\)\s*this\.usageBar\(\$r\('app\.string\.platform_card_7d'\), this\.usageNumber\(this\.usage7d\)\)\s*this\.usageBar\(\$r\('app\.string\.platform_card_30d'\), this\.usageNumber\(this\.usage30d\)\)\s*\}/;
  need('F11', /if \(this\.useBalance\)/.test(data.usageCard), 'UsageCard 缺余额分支 if (this.useBalance)');
  need('F11', usagePattern.test(data.usageCard),
    'UsageCard 四档 token 条未包在 if (!this.useBalance) 内（旧行为：始终显示或漏包）');
  need('F11-GATE', !data.usageGate.includes('四档用量条形图始终显示'),
    'check-usage-card.mjs 仍保留过时断言“四档用量条形图始终显示”');
  need('F11-GATE', data.usageGate.includes('!this\\.useBalance'),
    'check-usage-card.mjs 未钉住 !this.useBalance 条件');
  need('F11-GATE', /name:\s*'M：/.test(data.usageGate) && /if \(true\) \{/.test(data.usageGate),
    'check-usage-card.mjs 缺“拆掉 !useBalance 条件”对照臂');

  /* ---------- F8：AgentExt 口语命中 ---------- */
  need('F8', data.agentExt.includes("indexOf('新建会话')"), 'AgentExtAbility 缺中文“新建会话”命中');
  need('F8', data.agentExt.includes("indexOf('new chat')"), "AgentExtAbility 缺英文口语 'new chat' 命中");
  need('F8', data.agentExt.includes("indexOf('new session')") && data.agentExt.includes("indexOf('start a new session')"),
    'AgentExtAbility 缺 new session / start a new session 命中');
  need('F8', !/indexOf\('新建'\)/.test(data.agentExt), "AgentExtAbility 回退裸 '新建'（过宽，R16 F8 已移除）");

  /* ---------- F3：Notify 资源化 + strings context 绑定 ---------- */
  for (const k of TITLE_KEYS) {
    need('F3', data.notify.includes(`$r('app.string.platform_notify_title_${k}')`),
      `Notify.ets 缺标题资源 platform_notify_title_${k}`);
  }
  need('F3', /title:\s*t\(undefined, policy\.title, policy\.titleFallback\),/.test(data.notify),
    'Notify.ets 标题未走 t(undefined, policy.title, policy.titleFallback)');
  need('F3', !/titleFallback:\s*'[^']*[\u3400-\u9fff\uf900-\ufaff]/.test(data.notify),
    'Notify.ets titleFallback 仍含中文（应英文回落，展示走资源）');
  need('F3', data.notify.includes("tf(undefined, $r('app.string.platform_notify_body_summary')"),
    'Notify.ets 正文摘要未走 platform_notify_body_summary 资源');
  need('F3', data.notify.includes("$r('app.string.platform_notify_untitled_session')")
    && data.notify.includes("$r('app.string.platform_notify_redacted')"),
    'Notify.ets 未命名会话/脱敏占位未走 platform 资源');
  need('F3', data.phoneEntry.includes('this.notifier.attach(this.context);'),
    'phone EntryAbility 未 attach NotificationCenter');
  need('F3', /^\s*bindStringsContext\(context\);\s*$/m.test(data.notificationCenter),
    'platform NotificationCenter.attach 未绑定共享 strings context');
  for (const k of NOTIFY_KEYS) {
    need('F3', data.platformBaseNotify.has(k), `platform base platform_cross_r16.json 缺 ${k}`);
    need('F3', data.platformEnNotify.has(k), `platform en_US platform_cross_r16.json 缺 ${k}`);
  }

  /* ---------- F10：rawfile 死资源与引用完整性 ---------- */
  const rawSet = new Set(data.rawfiles);
  need('F10', rawSet.has('licenses/OSS-NOTICES.json') &&
    data.phoneRuntime.includes("getRawFileContentSync('licenses/OSS-NOTICES.json')"),
  '关于页必须读取随包的开源声明清单');
  need('F10', rawSet.has('notify_done.wav'), 'phone rawfile 缺受保护既有资产 notify_done.wav（需 lead 决策后处理）');
  need('F10', rawSet.has('probe-speech-16k.wav'), 'phone rawfile 缺 probe-speech-16k.wav（语音探针声源）');
  need('F10', !data.phoneRuntime.includes('notify_done.wav'),
    'phone 代码/配置重新引用 notify_done.wav（2026-11-05 起提示音归系统通知渠道）');
  need('F10', data.phoneRuntime.includes('probe-speech-16k.wav'),
    'phone 代码未引用 probe-speech-16k.wav（rawfile 引用锚点漂移）');
  for (const m of data.phoneRuntime.matchAll(/getRawFileContent\(\s*['"]([^'"]+)['"]/g)) {
    need('F10', rawSet.has(m[1]), `getRawFileContent 引用了不存在的 rawfile：${m[1]}`);
  }
  const dead = data.rawfiles.filter((rel) => !data.phoneRuntime.includes(rel)
    && !data.phoneRuntime.includes(rel.split('/').pop()));
  need('F10', JSON.stringify(dead.slice().sort()) === JSON.stringify(DEAD_RAWFILE_ALLOWLIST.slice().sort()),
    `phone rawfile 未引用集合漂移：实际 [${dead.join(', ')}]；允许 [${DEAD_RAWFILE_ALLOWLIST.join(', ')}]`);

  return fails;
}

function selfTest(data) {
  const baseline = judge(data);
  if (baseline.length > 0) {
    console.error('FAIL 基线未通过，无法做自检：');
    for (const f of baseline) console.error('  ' + f);
    return 3;
  }
  const arms = [
    {
      name: '旧系统背景：目录行退回 sys.color.background_primary',
      expect: /\[WEB-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('.backgroundColor(SemanticColor.BG)\n                .accessibilityRole(AccessibilityRoleType.BUTTON)', ".backgroundColor($r('sys.color.background_primary'))\n                .accessibilityRole(AccessibilityRoleType.BUTTON)") }),
    },
    {
      name: '旧系统背景：根切换 chip 退回 background_secondary',
      expect: /\[WEB-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('? SemanticColor.BG : SemanticColor.BG_SECONDARY)', "? $r('sys.color.background_primary') : $r('sys.color.background_secondary'))") }),
    },
    {
      name: '旧系统蓝：主按钮删掉显式底色（回落默认蓝胶囊）',
      expect: /\[WEB-PRIMARY\]/,
      mutate: (d) => ({ ...d, web: d.web.replace("              .backgroundColor($r('sys.color.font_primary'))\n              .fontColor($r('app.color.start_window_background'))\n", '') }),
    },
    {
      name: '旧行为：主按钮字色退回系统默认（删 fontColor）',
      expect: /\[WEB-PRIMARY\]/,
      mutate: (d) => ({ ...d, web: d.web.replace("              .fontColor($r('app.color.start_window_background'))\n              .borderRadius(Radius.M)\n              .onClick(() => {\n                this.closeWorkspaceBrowser({ path: this.workspaceBrowserPath, error: '' });", "              .borderRadius(Radius.M)\n              .onClick(() => {\n                this.closeWorkspaceBrowser({ path: this.workspaceBrowserPath, error: '' });") }),
    },
    {
      name: '旧行为：UsageCard 拆掉 !useBalance 包裹（四档条始终显示）',
      expect: /\[F11\]/,
      mutate: (d) => ({ ...d, usageCard: d.usageCard.replace(/if \(!this\.useBalance\) \{\s*Divider/, 'if (true) {\n        Divider') }),
    },
    {
      name: '旧断言：check-usage-card 退回“四档用量条形图始终显示”',
      expect: /\[F11-GATE\]/,
      mutate: (d) => ({ ...d, usageGate: d.usageGate.replace('余额不可用（!useBalance）才显示四档 token 用量条形图（R16 F11）', '四档用量条形图始终显示') }),
    },
    {
      name: '旧行为：AgentExt 去掉 new chat 口语',
      expect: /\[F8\]/,
      mutate: (d) => ({ ...d, agentExt: d.agentExt.replace("indexOf('new chat')", "indexOf('newchat-removed')") }),
    },
    {
      name: '旧行为：AgentExt 恢复裸“新建”',
      expect: /\[F8\]/,
      mutate: (d) => ({ ...d, agentExt: d.agentExt.replace("indexOf('新建会话')", "indexOf('新建')") }),
    },
    {
      name: '旧行为：Notify 标题退回硬编码中文',
      expect: /\[F3\]/,
      mutate: (d) => ({ ...d, notify: d.notify.replace("$r('app.string.platform_notify_title_approval')", "'需要批准'") }),
    },
    {
      name: '旧行为：platform NotificationCenter 不再绑定 strings context',
      expect: /\[F3\]/,
      mutate: (d) => ({ ...d, notificationCenter: d.notificationCenter.replace('bindStringsContext(context);', '// bindStringsContext(context);') }),
    },
    {
      name: '关于页未加载开源声明',
      expect: /F10/,
      mutate: (d) => ({ ...d, phoneRuntime: d.phoneRuntime.replace("getRawFileContentSync('licenses/OSS-NOTICES.json')", 'undefined') }),
    },
    {
      name: '旧行为：phone 代码重新引用 notify_done.wav',
      expect: /\[F10\]/,
      mutate: (d) => ({ ...d, phoneRuntime: d.phoneRuntime + "\nconst dead = $rawfile('notify_done.wav');\n" }),
    },
    {
      name: '旧行为：phone rawfile 新增孤儿文件',
      expect: /\[F10\]/,
      mutate: (d) => ({ ...d, rawfiles: [...d.rawfiles, 'orphan.wav'].sort() }),
    },
    {
      name: '新增颜色资源：phone color.json 多出键',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ ...d, phoneBaseColor: new Map([...d.phoneBaseColor, ['new_surface', '#FFFFFF']]) }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const fails = judge(arm.mutate(data));
    const red = fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符合预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const data = load();
if (process.argv.includes('--self-test')) {
  process.exitCode = selfTest(data);
} else {
  const fails = judge(data);
  if (fails.length > 0) {
    for (const f of fails) console.error('FAIL ' + f);
    process.exitCode = 1;
  } else {
    console.log('PASS phone visual r21（系统背景 0、主按钮显式反色、F11/F8/F3/F10 覆盖成立）');
  }
}