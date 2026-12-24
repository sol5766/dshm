#!/usr/bin/env node
/**
 * R39-4 门禁：R34-2 P3 #7 —— 9 个 R33-1 新 Normal 按钮补齐自绘 2px 键盘焦点环
 * `focusBox(desktopFocusBox())` + `focusOnTouch(false)`。
 *
 * 背景：R34-2 审计 #7 指出 9 个按钮在 R33-1 改为 `ButtonType.Normal` 时仍缺
 * `focusBox(desktopFocusBox())`，键盘 Tab 聚焦看不到统一的 2px
 * `state-business-primary` 内缩焦点环。R39-4 只补焦点环，不改按钮形状/半径/高度/
 * 配色/事件/禁用逻辑，也不得误改同文件里的设计豁免（ConnectPane 图标返回钮仍为胶囊）。
 *
 * 受检契约：
 *   LIST      4 个受检文件全部存在且可读；无未登记 Button（10 目标 + 1 豁免 = 11）。
 *   IMPORT    4 文件均从共享 `DesktopFocus` 导入 `desktopFocusBox`。
 *   TARGET    9 个目标按钮逐条按锚点命中且恰好 1 处：
 *               - 选项仍是 `type: ButtonType.Normal`（不得回退缺省 Capsule/其它 ButtonType）；
 *               - 顶层链恰好 1 处 `borderRadius(Radius.M)`（不得缺失/覆盖/改半径）；
 *               - 顶层链恰好 1 处 `focusBox(desktopFocusBox())` + 1 处 `focusOnTouch(false)`；
 *               - 原有 onClick 事件、enabled 条件、高度/字号/宽度/配色/layoutWeight 保留；
 *               - 无 `.enabled(false)`。
 *   EXEMPT    ConnectPane 图标返回钮为设计豁免：保持缺省胶囊、无 type/半径/焦点环，
 *             锚点（buttonStyle/accessibilityText/Image/onBack）不得被误改。
 *   NO_TWEAK  受检文件去注释后不得出现 `.enabled(false)`。
 *
 * 只读源码断言 + `--self-test` 注入旧缺 focusBox / 旧覆盖半径或事件 / 误改豁免必须判红。
 * 不登记 gates.yml。
 * 用法：node tools/check-settings-button-focusbox-r39.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PLUGIN_FIELDS = 'entry/src/main/ets/view/SettingsPluginFields.ets';
const FOLDER_PICKER = 'entry/src/main/ets/view/FolderPicker.ets';
const ABOUT = 'entry/src/main/ets/view/AboutPanel.ets';
const CONNECT = 'entry/src/main/ets/view/ConnectPane.ets';

/** R39-4 任务指定 4 个受检文件（权威清单）。 */
export const TASK_FILES = [PLUGIN_FIELDS, FOLDER_PICKER, ABOUT, CONNECT];
export const CHECKED_FILES = [...TASK_FILES];

export const IMPORT_LINE = "import { desktopFocusBox } from '../desktop/DesktopFocus';";
const FOCUS_BOX_CALL = '.focusBox(desktopFocusBox())';
const FOCUS_TOUCH_CALL = '.focusOnTouch(false)';

/** 9 个目标按钮：锚点 + 不可回退的半径/焦点/事件/状态锁。 */
export const TARGETS = [
  {
    id: 'plugin-fields-all',
    file: PLUGIN_FIELDS,
    line: 297,
    why: '插件原生字段「全部字段」返回分组按钮（TEXTUAL）',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.desktop_plugin_fields_all')"),
    options: [
      { text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' },
      { text: 'buttonStyle: ButtonStyleMode.TEXTUAL', code: 'STATE', label: '保持 TEXTUAL 样式' },
    ],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: ".key('desktopPluginNativeGroupsBack')", code: 'STATE', label: 'key 保留' },
      {
        text: ".onClick((): void => { this.fieldsScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false }); this.selectedGroup = ''; })",
        code: 'EVENT',
        label: 'onClick 返回分组事件保留',
      },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'plugin-fields-group',
    file: PLUGIN_FIELDS,
    line: 353,
    why: '插件原生字段分组头按钮（TEXTUAL h36）',
    match: (call) => call.args.length >= 1
      && call.args[0].includes('group.moduleName.length > 0 ? group.moduleName : group.title'),
    options: [
      { text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' },
      { text: 'buttonStyle: ButtonStyleMode.TEXTUAL', code: 'STATE', label: '保持 TEXTUAL 样式' },
    ],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: ".key('desktopPluginNativeGroup-' + group.title)", code: 'STATE', label: 'key 保留' },
      { text: ".width('100%').height(36).align(Alignment.Start)", code: 'STATE', label: '全宽 36 高左对齐保留' },
      { text: '.padding({ left: 8, right: 8 })', code: 'STATE', label: '左右 8 内边距保留' },
      {
        text: ".onClick((): void => { this.fieldsScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false }); this.selectedGroup = group.title; })",
        code: 'EVENT',
        label: 'onClick 选中分组事件保留',
      },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'folder-picker-up',
    file: FOLDER_PICKER,
    line: 263,
    why: '目录选择「上一级」按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.workspace_folder_up')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.layoutWeight(1)', code: 'STATE', label: '等宽布局保留' },
      { text: ".backgroundColor($r('sys.color.background_primary'))", code: 'STATE', label: '背景色保留' },
      { text: ".fontColor($r('sys.color.font_primary'))", code: 'STATE', label: '文字色保留' },
      { text: '.onClick(() => { this.goUp(); })', code: 'EVENT', label: 'onClick 上一级事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'folder-picker-new',
    file: FOLDER_PICKER,
    line: 271,
    why: '目录选择「新建文件夹」按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.workspace_folder_new')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.layoutWeight(1)', code: 'STATE', label: '等宽布局保留' },
      { text: ".backgroundColor($r('sys.color.background_primary'))", code: 'STATE', label: '背景色保留' },
      { text: ".fontColor($r('sys.color.font_primary'))", code: 'STATE', label: '文字色保留' },
      { text: '.onClick(() => { this.create(); })', code: 'EVENT', label: 'onClick 新建事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'folder-picker-cancel',
    file: FOLDER_PICKER,
    line: 283,
    why: '目录选择「取消」按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.desktop_common_cancel')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.layoutWeight(1)', code: 'STATE', label: '等宽布局保留' },
      { text: ".backgroundColor($r('sys.color.background_secondary'))", code: 'STATE', label: '背景色保留' },
      { text: ".fontColor($r('sys.color.font_primary'))", code: 'STATE', label: '文字色保留' },
      { text: '.onClick(() => { this.close(); })', code: 'EVENT', label: 'onClick 关闭事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'folder-picker-choose',
    file: FOLDER_PICKER,
    line: 291,
    why: '目录选择「选择此文件夹」确认按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.workspace_folder_choose')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.layoutWeight(1)', code: 'STATE', label: '等宽布局保留' },
      {
        text: '.onClick(() => { const chosen: string = this.path; this.close(); this.onChoose(chosen); })',
        code: 'EVENT',
        label: 'onClick 选择回调事件保留',
      },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'about-close',
    file: ABOUT,
    line: 630,
    why: '关于弹层「关闭」按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.desktop_about_close')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.fontSize(13)', code: 'STATE', label: '字号 13 保留' },
      { text: '.height(30)', code: 'STATE', label: '高度 30 保留' },
      { text: '.backgroundColor(HarmonyAppColor.groupSurface(this.themeDark))', code: 'STATE', label: '主题底色保留' },
      { text: '.fontColor(this.textStrong())', code: 'STATE', label: '文字色保留' },
      { text: '.onClick((): void => { this.onClose(); })', code: 'EVENT', label: 'onClick 关闭事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'about-page-toggle',
    file: ABOUT,
    line: 621,
    why: '关于弹层内版本信息 / 开源组件声明切换按钮（账号菜单单一「关于DSHM」入口后保留两页可达）',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.desktop_about_oss')")
      && call.args[0].includes("$r('app.string.desktop_about_version')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: null,
    chainLocks: [
      { text: '.fontSize(13)', code: 'STATE', label: '字号 13 保留' },
      { text: '.height(30)', code: 'STATE', label: '高度 30 保留' },
      { text: '.backgroundColor(HarmonyAppColor.groupSurface(this.themeDark))', code: 'STATE', label: '主题底色保留' },
      { text: '.fontColor(this.textStrong())', code: 'STATE', label: '文字色保留' },
      { text: ".onClick((): void => { this.activeTab = this.activeTab === 'version' ? 'oss' : 'version'; })", code: 'EVENT', label: 'onClick 两页切换事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'connect-submit',
    file: CONNECT,
    line: 113,
    why: '连接页「连接并授权/连接中」主按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.connect_connect_authorize')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: '!this.busy && this.address.trim().length > 0',
    chainLocks: [
      { text: ".width('100%')", code: 'STATE', label: '全宽保留' },
      { text: '.onClick(() => { this.onSubmit(); })', code: 'EVENT', label: 'onClick 提交授权事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
  {
    id: 'connect-discovery',
    file: CONNECT,
    line: 210,
    why: '连接页「开始发现本地 Host」按钮',
    match: (call) => call.args.length >= 1
      && call.args[0].includes("$r('app.string.connect_start_discovery')"),
    options: [{ text: 'type: ButtonType.Normal', code: 'TYPE', label: '保持 type: ButtonType.Normal' }],
    radius: 'Radius.M',
    enabled: 'this.discoveryAvailable && !this.busy',
    chainLocks: [
      { text: ".width('100%')", code: 'STATE', label: '全宽保留' },
      { text: '.onClick(() => { this.onStartDiscovery(); })', code: 'EVENT', label: 'onClick 发现事件保留' },
      { text: '.borderRadius(Radius.M)', code: 'RADIUS', label: '圆角保持 Radius.M' },
    ],
  },
];

/** 设计豁免：ConnectPane 图标返回钮保持胶囊，不得补 Normal / 半径 / 焦点环。 */
export const EXEMPTIONS = [
  {
    id: 'connect-back-icon',
    file: CONNECT,
    why: '图标返回钮：Button(){Image} + TEXTUAL（与 DiagnosticsPane / WorkspacePane / MainHeaderShell 同形态）',
    match: (call) => call.args.length === 0
      && call.block.includes('Image(')
      && call.chain.includes("accessibilityText($r('app.string.a11y_go_back'))"),
    locks: [
      { text: '.buttonStyle(ButtonStyleMode.TEXTUAL)', label: '保持 TEXTUAL 样式' },
      { text: "accessibilityText($r('app.string.a11y_go_back'))", label: '无障碍文本保留' },
      { text: '.onClick(() => { this.onBack(); })', label: 'onClick 返回事件保留' },
    ],
    blockNeed: "$r('app.media.dsh_browser_chevron_left_outline')",
  },
];

/** 去掉 // 与 /* *\/ 注释（保留字符串字面量）。 */
export function stripComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += c;
      i += 1;
      while (i < n) {
        if (text[i] === '\\') { out += text[i] + (text[i + 1] ?? ''); i += 2; continue; }
        out += text[i];
        if (text[i] === q) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const norm = (s) => s.replace(/\s+/g, '');

/**
 * 括号配对扫描所有组件 `Button(...)` 调用（跳过注释/字符串与 xxxButton( 前缀），
 * 并记录顶层链式修饰符段 `chain` 及其绝对区间 `[chainStart, chainEnd)`。
 */
export function scanButtons(src) {
  const calls = [];
  const n = src.length;
  const skipString = (j) => {
    const q = src[j];
    j += 1;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === q) return j + 1;
      j += 1;
    }
    return j;
  };
  const skipComment = (j) => {
    if (src[j] === '/' && src[j + 1] === '/') {
      j += 2;
      while (j < n && src[j] !== '\n') j += 1;
      return j;
    }
    if (src[j] === '/' && src[j + 1] === '*') {
      j += 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j += 1;
      return j + 2;
    }
    return -1;
  };
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;

  let i = 0;
  while (i < n) {
    if (src[i] === '\'' || src[i] === '"' || src[i] === '`') { i = skipString(i); continue; }
    const sc = skipComment(i);
    if (sc !== -1) { i = sc; continue; }
    if (src.startsWith('Button', i)
      && !/[A-Za-z0-9_$]/.test(src[i - 1] ?? '')
      && !/[A-Za-z0-9_$]/.test(src[i + 6] ?? '')) {
      let j = i + 6;
      while (j < n && /\s/.test(src[j])) j += 1;
      if (src[j] === '(') {
        const open = j;
        let depth = 0;
        let k = j;
        while (k < n) {
          const cc = skipComment(k);
          if (cc !== -1) { k = cc; continue; }
          if (src[k] === '\'' || src[k] === '"' || src[k] === '`') { k = skipString(k); continue; }
          if (src[k] === '(') depth += 1;
          else if (src[k] === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          k += 1;
        }
        const inner = src.slice(open + 1, k);
        const args = [];
        let d = 0;
        let start = 0;
        let p = 0;
        while (p < inner.length) {
          const ch = inner[p];
          if (ch === '\'' || ch === '"' || ch === '`') {
            const q = ch;
            p += 1;
            while (p < inner.length) {
              if (inner[p] === '\\') { p += 2; continue; }
              if (inner[p] === q) { p += 1; break; }
              p += 1;
            }
            continue;
          }
          if (ch === '/' && inner[p + 1] === '/') {
            while (p < inner.length && inner[p] !== '\n') p += 1;
            continue;
          }
          if (ch === '/' && inner[p + 1] === '*') {
            p += 2;
            while (p < inner.length && !(inner[p] === '*' && inner[p + 1] === '/')) p += 1;
            p += 2;
            continue;
          }
          if (ch === '(' || ch === '[' || ch === '{') d += 1;
          else if (ch === ')' || ch === ']' || ch === '}') d -= 1;
          else if (ch === ',' && d === 0) {
            args.push(inner.slice(start, p));
            start = p + 1;
          }
          p += 1;
        }
        args.push(inner.slice(start));
        if (args.length === 1 && args[0].trim() === '') args.length = 0;

        let after = k + 1;
        let q = after;
        while (q < n && /\s/.test(src[q])) q += 1;
        let block = '';
        if (src[q] === '{') {
          let bd = 0;
          let m = q;
          while (m < n) {
            const cc = skipComment(m);
            if (cc !== -1) { m = cc; continue; }
            if (src[m] === '\'' || src[m] === '"' || src[m] === '`') { m = skipString(m); continue; }
            if (src[m] === '{') bd += 1;
            else if (src[m] === '}') {
              bd -= 1;
              if (bd === 0) break;
            }
            m += 1;
          }
          block = src.slice(q + 1, m);
          after = m + 1;
        }

        const chainStart = after;
        let chainEnd = after;
        let cursor = after;
        while (cursor < n) {
          let c2 = cursor;
          let moving = true;
          while (moving && c2 < n) {
            moving = false;
            while (c2 < n && /\s/.test(src[c2])) c2 += 1;
            const ccSkip = skipComment(c2);
            if (ccSkip !== -1) { c2 = ccSkip; moving = true; }
          }
          if (src[c2] !== '.') break;
          c2 += 1;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          moving = true;
          while (moving && c2 < n) {
            moving = false;
            while (c2 < n && /\s/.test(src[c2])) c2 += 1;
            const ccSkip = skipComment(c2);
            if (ccSkip !== -1) { c2 = ccSkip; moving = true; }
          }
          if (src[c2] === '(') {
            let pd = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '(') pd += 1;
              else if (src[m2] === ')') {
                pd -= 1;
                if (pd === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
          } else if (src[c2] === '{') {
            let bd2 = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '{') bd2 += 1;
              else if (src[m2] === '}') {
                bd2 -= 1;
                if (bd2 === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
            chainEnd = cursor;
            break;
          } else {
            break;
          }
          chainEnd = cursor;
        }
        const chain = src.slice(chainStart, chainEnd);
        calls.push({
          pos: i,
          line: lineOf(i),
          args,
          block,
          chain,
          chainStart,
          chainEnd,
        });
        i = k + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
}

function checkTarget(file, target, call, fails) {
  const cleanChain = stripComments(call.chain);
  const chainNorm = norm(cleanChain);
  const rawOptions = call.args.length >= 2
    ? call.args[1]
    : (call.args.length === 1 && call.args[0].trim().startsWith('{') ? call.args[0] : '');
  const optionsClean = stripComments(rawOptions);
  const optionsNorm = norm(optionsClean);
  const where = `${file}:${target.line}（${target.id}）`;

  // 选项类型与状态锁
  if (!optionsNorm.includes('type:ButtonType.Normal')) {
    fails.push(`[TYPE] ${where} 选项缺少 type: ButtonType.Normal：${target.why}`);
  }
  for (const lock of target.options) {
    if (!optionsNorm.includes(norm(lock.text))) {
      fails.push(`[${lock.code}] ${where} ${lock.label} 丢失（期望 ${lock.text}）`);
    }
  }
  for (const m of `${optionsClean}\n${cleanChain}`.matchAll(/ButtonType\.([A-Za-z0-9_]+)/g)) {
    if (m[1] !== 'Normal') {
      fails.push(`[TYPE] ${where} 出现非 Normal 类型 ButtonType.${m[1]}`);
    }
  }

  // 焦点环：共享 desktopFocusBox + focusOnTouch(false)，恰好各 1 处，禁止本地复制
  const anyFocusBox = chainNorm.match(/\.focusBox\(/g) ?? [];
  if (anyFocusBox.length !== 1 || !chainNorm.includes(FOCUS_BOX_CALL)) {
    fails.push(`[FOCUS] ${where} 缺少且仅有一处 ${FOCUS_BOX_CALL}（当前 ${anyFocusBox.length} 处）`);
  }
  const touchCount = (chainNorm.match(/\.focusOnTouch\(false\)/g) ?? []).length;
  if (touchCount !== 1) {
    fails.push(`[FOCUS] ${where} 缺少且仅有一处 ${FOCUS_TOUCH_CALL}（当前 ${touchCount} 处）`);
  }

  // 半径：顶层链恰好 1 处，值不得缺失/覆盖/改写
  const radiusMatches = [...cleanChain.matchAll(/\.borderRadius\(\s*([^()]+?)\s*\)/g)].map((m) => norm(m[1]));
  if (radiusMatches.length !== 1) {
    fails.push(`[RADIUS] ${where} 顶层 borderRadius 应恰好 1 处（当前 ${radiusMatches.length} 处：${radiusMatches.join('|') || '无'}）`);
  } else if (radiusMatches[0] !== target.radius) {
    fails.push(`[RADIUS] ${where} 圆角被改动：期望 ${target.radius}，实际 ${radiusMatches[0]}`);
  }
  if (/borderRadius\s*:/.test(optionsClean)) {
    fails.push(`[RADIUS] ${where} 选项内 borderRadius 覆盖链式半径`);
  }

  // 禁用逻辑：保留原条件，禁止新增/改成 enabled(false)
  const enabledCount = (chainNorm.match(/\.enabled\(/g) ?? []).length;
  if (target.enabled === null) {
    if (enabledCount !== 0) {
      fails.push(`[STATE] ${where} 原按钮无 enabled 条件，现出现 ${enabledCount} 处`);
    }
  } else {
    if (enabledCount !== 1) {
      fails.push(`[STATE] ${where} enabled 条件应恰好 1 处（当前 ${enabledCount} 处）`);
    } else if (!chainNorm.includes(norm(`.enabled(${target.enabled})`))) {
      fails.push(`[STATE] ${where} enabled 逻辑被改动：期望 .enabled(${target.enabled})`);
    }
  }

  // 事件与度量/配色锁
  for (const lock of target.chainLocks) {
    if (!chainNorm.includes(norm(lock.text))) {
      fails.push(`[${lock.code}] ${where} ${lock.label} 丢失（期望 ${lock.text}）`);
    }
  }
}

function checkExempt(file, exemption, call, fails) {
  const where = `${file}:${call.line}（${exemption.id}）`;
  const cleanChain = stripComments(call.chain);
  const chainNorm = norm(cleanChain);
  if (call.args.length !== 0) {
    fails.push(`[EXEMPT] ${where} 图标返回钮应保持 Button(){Image} 块形态，不得加选项/文字：${exemption.why}`);
  }
  if (!norm(stripComments(call.block)).includes(norm(exemption.blockNeed))) {
    fails.push(`[EXEMPT] ${where} 图标返回钮 Image 锚点变化（期望 ${exemption.blockNeed}）`);
  }
  for (const lock of exemption.locks) {
    if (!chainNorm.includes(norm(lock.text))) {
      fails.push(`[EXEMPT] ${where} ${lock.label} 丢失（期望 ${lock.text}）`);
    }
  }
  if (/ButtonType|\.type\(/.test(cleanChain)) {
    fails.push(`[EXEMPT] ${where} 设计豁免被误改：图标返回钮不得声明 type / ButtonType.Normal`);
  }
  if (/\.borderRadius\(|\.focusBox\(|\.focusOnTouch\(|\.enabled\(/.test(chainNorm)) {
    fails.push(`[EXEMPT] ${where} 设计豁免被误改：图标返回钮不得追加半径/焦点环/enabled`);
  }
}

/**
 * 核心判定。
 * @param {Record<string,string>} sources 相对路径 -> 源码文本
 * @param {string[]} checkedFiles 实际受检文件清单
 * @returns {string[]} 失败列表（空数组 = 通过）
 */
export function evaluate(sources, checkedFiles = CHECKED_FILES) {
  const fails = [];
  const checked = new Set(checkedFiles);

  for (const file of TASK_FILES) {
    if (!checked.has(file)) fails.push(`[LIST] 受检文件清单漏项：${file} 不在 CHECKED_FILES 中`);
    else if (typeof sources[file] !== 'string') fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
  }

  const targetHits = new Map(TARGETS.map((t) => [t.id, 0]));
  const exemptHits = new Map(EXEMPTIONS.map((e) => [e.id, 0]));

  for (const file of TASK_FILES) {
    if (!checked.has(file) || typeof sources[file] !== 'string') continue;
    const src = sources[file];
    if (!src.includes(IMPORT_LINE)) {
      fails.push(`[IMPORT] ${file} 缺少共享焦点环导入：${IMPORT_LINE}`);
    }
    const cleanSrc = stripComments(src);
    if (/\.enabled\(\s*false\s*\)/.test(cleanSrc)) {
      fails.push(`[NO_TWEAK] ${file} 禁止出现 .enabled(false)`);
    }

    const calls = scanButtons(src);
    if (calls.length === 0) {
      fails.push(`[LIST] ${file} 未扫描到任何 Button(...) 调用（扫描器/文件可疑）`);
      continue;
    }
    for (const call of calls) {
      const exemption = EXEMPTIONS.find((e) => e.file === file && e.match(call));
      const target = TARGETS.find((t) => t.file === file && t.match(call));
      if (exemption && target) {
        fails.push(`[EXEMPT] ${file}:${call.line} 同一按钮同时命中目标 ${target.id} 与豁免 ${exemption.id}`);
        continue;
      }
      if (exemption) {
        exemptHits.set(exemption.id, exemptHits.get(exemption.id) + 1);
        checkExempt(file, exemption, call, fails);
        continue;
      }
      if (!target) {
        const preview = src.slice(call.pos, call.pos + 110).replace(/\s+/g, ' ');
        fails.push(`[EXTRA] ${file}:${call.line} 出现未登记 Button（10 目标 + 1 豁免之外）：${preview}`);
        continue;
      }
      targetHits.set(target.id, targetHits.get(target.id) + 1);
      checkTarget(file, target, call, fails);
    }
  }

  for (const target of TARGETS) {
    const hits = targetHits.get(target.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[MISS] ${target.file} 目标按钮 ${target.id}（${target.why}）应命中且仅命中 1 处，实际 ${hits}`);
    }
  }
  for (const exemption of EXEMPTIONS) {
    const hits = exemptHits.get(exemption.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[EXEMPT] ${exemption.file} 豁免 ${exemption.id}（${exemption.why}）应命中且仅命中 1 处，实际 ${hits}`);
    }
  }
  return fails;
}

export function loadSources() {
  const sources = {};
  for (const file of TASK_FILES) {
    const full = resolve(ROOT, file);
    if (existsSync(full)) sources[file] = readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  }
  return sources;
}

function mutateChain(sources, id, fn) {
  const target = TARGETS.find((t) => t.id === id);
  if (!target) throw new Error(`未知目标 ${id}`);
  const src = sources[target.file];
  const call = scanButtons(src).find((c) => target.match(c));
  if (!call) throw new Error(`找不到目标 ${id}`);
  const nextChain = fn(call.chain);
  if (nextChain === call.chain) throw new Error(`变异臂未产生变化：${id}`);
  const out = { ...sources };
  out[target.file] = src.slice(0, call.chainStart) + nextChain + src.slice(call.chainEnd);
  return out;
}

function mutateText(sources, file, oldText, newText) {
  const src = sources[file];
  if (!src.includes(oldText)) throw new Error(`变异锚点不存在：${file} :: ${oldText}`);
  const out = { ...sources };
  out[file] = src.replace(oldText, newText);
  return out;
}

function buildArms() {
  const arms = [];

  // 1) 旧缺 focusBox：9 个目标逐一去掉焦点环 → 必须判红 [FOCUS]
  for (const target of TARGETS) {
    arms.push({
      name: `旧缺 focusBox：${target.id}`,
      expect: 'FOCUS',
      mutate: (src) => mutateChain(src, target.id, (c) => c.replace(`${FOCUS_BOX_CALL}${FOCUS_TOUCH_CALL}`, '')),
    });
  }
  // 缺 focusOnTouch(false) / 本地复制错误环
  arms.push({
    name: '缺 focusOnTouch(false)：connect-submit',
    expect: 'FOCUS',
    mutate: (src) => mutateChain(src, 'connect-submit', (c) => c.replace(FOCUS_TOUCH_CALL, '')),
  });
  arms.push({
    name: '本地复制非共享焦点环：plugin-fields-group',
    expect: 'FOCUS',
    mutate: (src) => mutateChain(src, 'plugin-fields-group', (c) => c.replace(FOCUS_BOX_CALL, '.focusBox({ strokeWidth: LengthMetrics.vp(1) })')),
  });
  arms.push({
    name: '缺少共享导入：AboutPanel',
    expect: 'IMPORT',
    mutate: (src) => mutateText(src, ABOUT, `${IMPORT_LINE}\n`, ''),
  });

  // 2) 旧覆盖半径或事件 / 状态回退 → 必须判红对应分类
  arms.push({
    name: '旧缺半径：plugin-fields-all',
    expect: 'RADIUS',
    mutate: (src) => mutateChain(src, 'plugin-fields-all', (c) => c.replace('.borderRadius(Radius.M)', '')),
  });
  arms.push({
    name: '旧覆盖半径（追加 Radius.L）：about-close',
    expect: 'RADIUS',
    mutate: (src) => mutateChain(src, 'about-close', (c) => c.replace('\n', '\n.borderRadius(Radius.L)\n')),
  });
  arms.push({
    name: '半径改小：folder-picker-up',
    expect: 'RADIUS',
    mutate: (src) => mutateChain(src, 'folder-picker-up', (c) => c.replace('.borderRadius(Radius.M)', '.borderRadius(Radius.S)')),
  });
  arms.push({
    name: '旧事件改动：connect-discovery',
    expect: 'EVENT',
    mutate: (src) => mutateChain(src, 'connect-discovery', (c) => c.replace('this.onStartDiscovery();', 'this.onSubmit();')),
  });
  arms.push({
    name: '旧事件删除：folder-picker-choose',
    expect: 'EVENT',
    mutate: (src) => mutateChain(src, 'folder-picker-choose', (c) => c.replace('this.onChoose(chosen);', '')),
  });
  arms.push({
    name: '禁用逻辑改动：connect-submit enabled 条件变化',
    expect: 'STATE',
    mutate: (src) => mutateChain(src, 'connect-submit', (c) => c.replace('!this.busy && this.address.trim().length > 0', '!this.busy')),
  });
  arms.push({
    name: '禁用逻辑回退：folder-picker-up 加 enabled(false)',
    expect: 'NO_TWEAK',
    mutate: (src) => mutateChain(src, 'folder-picker-up', (c) => `${c}\n.enabled(false)`),
  });
  arms.push({
    name: '高度改动：plugin-fields-group h36→h40',
    expect: 'STATE',
    mutate: (src) => mutateChain(src, 'plugin-fields-group', (c) => c.replace('.height(36)', '.height(40)')),
  });
  arms.push({
    name: 'Normal 回退：about-close 去掉 type',
    expect: 'TYPE',
    mutate: (src) => mutateText(src, ABOUT, "Button($r('app.string.desktop_about_close'), { type: ButtonType.Normal })", "Button($r('app.string.desktop_about_close'))"),
  });
  arms.push({
    name: '非 Normal 类型：folder-picker-new 改 Capsule',
    expect: 'TYPE',
    mutate: (src) => mutateText(src, FOLDER_PICKER, "Button($r('app.string.workspace_folder_new'), { type: ButtonType.Normal })", "Button($r('app.string.workspace_folder_new'), { type: ButtonType.Capsule })"),
  });

  // 3) 旧误改豁免 → 必须判红 [EXEMPT]
  arms.push({
    name: '误改豁免：ConnectPane 返回图标钮加 ButtonType.Normal',
    expect: 'EXEMPT',
    mutate: (src) => mutateText(
      src,
      CONNECT,
      ".accessibilityText($r('app.string.a11y_go_back'))",
      ".type(ButtonType.Normal)\n        .accessibilityText($r('app.string.a11y_go_back'))",
    ),
  });
  arms.push({
    name: '误改豁免：ConnectPane 返回图标钮加 focusBox',
    expect: 'EXEMPT',
    mutate: (src) => mutateText(
      src,
      CONNECT,
      `.buttonStyle(ButtonStyleMode.TEXTUAL)\n        .accessibilityText($r('app.string.a11y_go_back'))`,
      `.buttonStyle(ButtonStyleMode.TEXTUAL)\n        .focusBox(desktopFocusBox())\n        .accessibilityText($r('app.string.a11y_go_back'))`,
    ),
  });
  arms.push({
    name: '误改豁免：ConnectPane 返回图标钮加 Radius',
    expect: 'EXEMPT',
    mutate: (src) => mutateText(
      src,
      CONNECT,
      `.accessibilityText($r('app.string.a11y_go_back'))`,
      `.accessibilityText($r('app.string.a11y_go_back')).borderRadius(Radius.M)`,
    ),
  });
  return arms;
}

function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const baseFails = evaluate(sources);
  if (baseFails.length > 0) {
    console.error(`FAIL R39-4 设置按钮 focusBox 门禁（${TASK_FILES.length} 文件，${TARGETS.length} 目标 + ${EXEMPTIONS.length} 豁免）`);
    for (const f of baseFails) console.error(`  - ${f}`);
    process.exit(1);
  }
  if (!selfTest) {
    console.log(`PASS R39-4 设置按钮 focusBox 门禁（4 文件，10 目标按钮均带 focusBox + focusOnTouch(false)，半径/事件/禁用锁与 1 处图标豁免保持）`);
    return;
  }
  const arms = buildArms();
  let red = 0;
  const problems = [];
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.mutate(sources);
    } catch (err) {
      problems.push(`变异臂构造失败 [${arm.name}]：${err.message}`);
      continue;
    }
    const fails = evaluate(mutated);
    const codeHit = fails.some((f) => f.startsWith(`[${arm.expect}]`));
    if (fails.length > 0 && codeHit) {
      red += 1;
    } else {
      problems.push(`变异臂未按预期判红 [${arm.name}]：期望 [${arm.expect}]，实际 ${fails.length === 0 ? '0 条失败' : fails.join(' | ')}`);
    }
  }
  if (problems.length > 0) {
    console.error(`FAIL R39-4 自检：${red}/${arms.length} 条变异臂判红`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`自检：${red}/${arms.length} 条变异臂判红（旧缺 focusBox / 旧覆盖半径或事件 / 旧误改豁免）`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}