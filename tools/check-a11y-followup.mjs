#!/usr/bin/env node
/**
 * 第 7 轮无障碍 follow-up 落地门禁（任务 11）。
 *
 * 覆盖：
 *  A. 弹层/灯箱/归档：DIALOG/ALERT_DIALOG 语义、物理 Escape（守卫 + 不触发主操作）、初始焦点、错误播报、焦点环；
 *  B. 浏览器：地址栏读屏名/错误描述、加载/错误单次播报；
 *  C. 文件面板：搜索框读屏名、结果/空态/失败单次播报；
 *  D. 文件搜索设置：dialog 语义、无效规则播报、工具/规则/gitignore 按钮焦点环；
 *  E. 命令面板：风险勾选/搜索框读屏名、选项选中态、错误播报、按钮焦点环；
 *  F. 焦点环批次：Process/Jobs/Subagents/Interaction/ActionCard；
 *  G. Trajectory：工具栏/搜索/空态/页签选中态/播报/焦点环（Inspector 文件不在本任务授权内，见报告）；
 *  H. Workflow 折叠/成员按钮焦点环；
 *  I. 文案资源（base/en_US 同名、英文无中文）；
 *  J. 既有行为不回退（视觉/键盘/终端等旧断言由各自门禁覆盖，这里钉住本轮改动旁边的关键锚点）。
 *
 * 用法：node tools/check-a11y-followup.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  deepseek: D + 'DesktopDeepSeekKeyDialog.ets',
  attachments: D + 'DesktopAttachments.ets',
  markdown: D + 'DesktopMarkdownImage.ets',
  archive: D + 'DesktopSessionArchive.ets',
  browser: D + 'DesktopBrowserPane.ets',
  files: D + 'DesktopFilesPane.ets',
  fileSettings: D + 'DesktopFileSearchSettings.ets',
  palette: D + 'DesktopCommandPalette.ets',
  process: D + 'DesktopProcessPane.ets',
  jobs: D + 'DesktopJobsControl.ets',
  subagents: D + 'DesktopSubagentsControl.ets',
  action: D + 'DesktopActionCardPane.ets',
  interaction: D + 'DesktopInteractionPane.ets',
  trajectory: D + 'DesktopTrajectoryPane.ets',
  workflow: D + 'DesktopWorkflowPane.ets',
  baseStrings: 'entry/src/main/resources/base/element/string.json',
  enStrings: 'entry/src/main/resources/en_US/element/string.json'
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8');
  }
  return out;
}

function count(text, re) {
  return (text.match(re) || []).length;
}

function slice(text, startAnchor, endAnchors) {
  const start = text.indexOf(startAnchor);
  if (start < 0) { return ''; }
  let end = text.length;
  for (const anchor of endAnchors) {
    const at = text.indexOf(anchor, start + startAnchor.length);
    if (at >= 0 && at < end) { end = at; }
  }
  return text.slice(start, end);
}

function judge(src) {
  const problems = [];
  const fail = (code, msg) => { problems.push(`[${code}] ${msg}`); };
  const need = (code, text, needle, label) => {
    if (!text.includes(needle)) { fail(code, `${label} 缺失：${needle}`); }
  };
  const needRe = (code, text, re, label) => {
    if (!re.test(text)) { fail(code, `${label} 缺失或不匹配：${re}`); }
  };

  // ── A1. DeepSeek Key 弹层 ──
  {
    const t = src.deepseek;
    need('A1', t, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';", 'DeepSeek 弹层');
    need('A1', t, "import { desktopFocusBox } from './DesktopFocus';", 'DeepSeek 弹层');
    needRe('A1', t, /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_deepseek_setup_title'\)\)\s*\n\s*\.focusable\(true\)\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.dialogEscape\(event\)\)/, 'DeepSeek DIALOG 语义 + 物理 Escape 根节点');
    const esc = slice(t, 'private dialogEscape(event: KeyEvent): boolean {', ['\n  }']);
    if (!esc) { fail('A1', '找不到 DeepSeek dialogEscape'); }
    else {
      need('A1', esc, 'if (this.busy) { return false; }', 'DeepSeek Escape 忙碌守卫');
      need('A1', esc, 'desktopDialogEscapeClose(event, (): void => { this.helpOpen = false; this.onLater(); })', 'DeepSeek Escape 走当前关闭回调（不保存）');
    }
    need('A1', t, '.onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))', 'DeepSeek 输入框 IME 前 Escape');
    if (!/private syncFeedbackAnnouncement\(\): void \{[\s\S]*?announceForAccessibilityNotInterrupt[\s\S]*?sendAccessibilityEvent/.test(t)) {
      fail('A1', 'DeepSeek 错误未接 announceForAccessibilityNotInterrupt 单次播报');
    }
    if (count(t, /this\.syncFeedbackAnnouncement\(\);/g) < 3) {
      fail('A1', 'DeepSeek 校验/保存失败/输入清空未同步播报状态');
    }
    if (count(t, /(?<![A-Za-z])Button\(/g) !== 2 || count(t, /\.focusBox\(desktopFocusBox\(\)\)/g) < 2) {
      fail('A1', 'DeepSeek 帮助/显示按钮焦点环覆盖不足（期望 2 Button / ≥2 focusBox）');
    }
    need('A1', t, '.accessibilityText(this.revealed ? $r(\'app.string.desktop_deepseek_setup_key_hide\') :', 'R6-14 眼睛按钮读屏名保留');
  }

  // ── A2. 附件图片查看器 ──
  {
    const t = src.attachments;
    const viewer = slice(t, 'export struct DesktopAttachmentViewer', ['\n@Component', '\nexport struct']);
    if (!viewer) { fail('A2', '找不到 DesktopAttachmentViewer'); }
    else {
      if (!t.includes("import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';")) {
        fail('A2', 'Attachments 未导入 desktopDialogEscapeClose');
      }
      needRe('A2', viewer, /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_image_view_original'\)\)\s*\n\s*\.accessibilityDescription\(this\.attachment\?\.name \?\? ''\)/, '查看器 DIALOG 语义/名称');
      needRe('A2', viewer, /\.focusable\(true\)\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.dialogEscape\(event\)\)/, '查看器根节点 Escape');
      const esc = slice(viewer, 'private dialogEscape(event: KeyEvent): boolean {', ['\n  }']);
      if (!esc || !esc.includes('desktopDialogEscapeClose(event, (): void => { this.onClose(); })')) {
        fail('A2', '查看器 Escape 未走 onClose');
      }
      if (!/private announceState\(resource\?: Resource\): void \{[\s\S]*?announceForAccessibilityNotInterrupt[\s\S]*?sendAccessibilityEvent/.test(viewer)) {
        fail('A2', '查看器加载/失败播报缺失');
      }
      need('A2', viewer, "this.announceState($r('app.string.desktop_image_loading'))", '查看器加载态播报');
      need('A2', viewer, "this.announceState(picture === undefined ? $r('app.string.desktop_image_failed') : undefined)", '查看器失败态播报');
      needRe('A2', viewer, /\.key\('desktopImageViewerClose'\)[\s\S]{0,260}?\.defaultFocus\(true\)/, '查看器关闭按钮初始焦点');
      needRe('A2', viewer, /\.key\('desktopImageViewerClose'\)[\s\S]{0,260}?\.focusBox\(desktopFocusBox\(\)\)/, '查看器关闭按钮焦点环');
      const zoomBoxes = count(viewer, /\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)/g);
      if (zoomBoxes < 3) { fail('A2', `查看器缩放按钮焦点环结构回退（${zoomBoxes} < 3）`); }
    }
  }

  // ── A3. Markdown 图片灯箱 ──
  {
    const t = src.markdown;
    need('A3', t, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';", '灯箱');
    need('A3', t, "import { desktopFocusBox } from './DesktopFocus';", '灯箱');
    needRe('A3', t, /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_markdown_image_dialog'\)\)\s*\n\s*\.focusable\(true\)\.defaultFocus\(true\)\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.dialogEscape\(event\)\)/, '灯箱 DIALOG 语义/初始焦点/Escape');
    const esc = slice(t, 'private dialogEscape(event: KeyEvent): boolean {', ['\n  }']);
    if (!esc) { fail('A3', '找不到灯箱 dialogEscape'); }
    else {
      need('A3', esc, 'if (this.imageMenu.keyboard(event, this.transfer)) { return true; }', '灯箱 Escape 先让图片右键菜单消费');
      need('A3', esc, 'desktopDialogEscapeClose(event, (): void => { this.onClose(); })', '灯箱 Escape 未关闭灯箱');
    }
    if (count(t, /(?<![A-Za-z])Button\(/g) !== 4 || count(t, /\.focusBox\(desktopFocusBox\(\)\)/g) < 5) {
      fail('A3', '灯箱按钮/图片焦点环覆盖不足（4 Button + 图片 ≥5 focusBox）');
    }
    if (count(t, /\.focusOnTouch\(false\)/g) < count(t, /\.focusBox\(desktopFocusBox\(\)\)/g)) {
      fail('A3', '灯箱 focusBox 缺少配套 focusOnTouch(false)');
    }
  }

  // ── A4. 会话归档确认 ──
  {
    const t = src.archive;
    need('A4', t, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';", '归档确认');
    need('A4', t, "import { desktopFocusBox } from './DesktopFocus';", '归档确认');
    needRe('A4', t, /\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_archive_title'\)\)\s*\n\s*\.focusable\(true\)\.defaultFocus\(true\)\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.dialogEscape\(event\)\)/, '归档 ALERT_DIALOG 语义/初始焦点/Escape');
    const esc = slice(t, 'private dialogEscape(event: KeyEvent): boolean {', ['\n  }']);
    if (!esc) { fail('A4', '找不到归档 dialogEscape'); }
    else {
      need('A4', esc, 'if (this.busy) { return false; }', '归档 Escape 忙碌守卫');
      need('A4', esc, 'desktopDialogEscapeClose(event, (): void => { this.onClose(); })', '归档 Escape 只取消不确认');
    }
    if (count(t, /(?<![A-Za-z])Button\(/g) !== 3 || count(t, /\.focusBox\(desktopFocusBox\(\)\)/g) < 3) {
      fail('A4', '归档 3 个按钮焦点环覆盖不足');
    }
    need('A4', t, '.accessibilityText($r(\'app.string.desktop_archive_activity_list\'))', '归档活动列表标签');
  }

  // ── B. 浏览器面板 ──
  {
    const t = src.browser;
    need('B', t, "import { accessibility } from '@kit.AccessibilityKit';", 'BrowserPane');
    const address = slice(t, ".key('desktopBrowserAddress')", ['\n            }']);
    if (!address) { fail('B', '找不到 Browser 地址栏'); }
    else {
      need('B', address, ".accessibilityText($r('app.string.desktop_browser_address'))", '地址栏读屏名');
    }
    needRe('B', t, /Progress\(\{ value: 25, total: 100, type: ProgressType\.Linear \}\)[\s\S]{0,200}?\.accessibilityText\(\$r\('app\.string\.desktop_browser_loading'\)\)/, '加载进度条读屏名');
    if (count(t, /@Watch\('addressStateChanged'\)/g) < 2) {
      fail('B', 'Browser 错误/加载态未接 @Watch 单次播报');
    }
    if (!/private addressStateChanged\(\): void \{[\s\S]*?announceForAccessibilityNotInterrupt[\s\S]*?sendAccessibilityEvent/.test(t)) {
      fail('B', 'Browser 错误/加载播报 helper 缺失');
    }
    need('B', t, "this.announce($r('app.string.desktop_browser_loading'))", 'Browser 加载播报');
    needRe('B', t, /if \(key !== this\.announcedProblem\)/, 'Browser 同一错误去重');
    if (!t.includes('.accessibilityText(this.label).enabled(this.usable).onClick(this.activate)')) {
      fail('B', 'Browser 工具钮既有兼容性锚点回退');
    }
  }

  // ── C. 文件面板 ──
  {
    const t = src.files;
    need('C', t, "import { accessibility } from '@kit.AccessibilityKit';", 'FilesPane');
    needRe('C', t, /\.key\('desktopFileSearchInput'\)[\s\S]{0,400}?\.accessibilityText\(\$r\('app\.string\.desktop_file_results_placeholder'\)\)/, '文件搜索框读屏名');
    need('C', t, 'this.announceSearch(view);', '文件搜索播报调用');
    const helper = slice(t, 'private announceSearch(view: DesktopFileNavigatorView): void {', ['\n  }', '\n  private ']);
    if (!helper) { fail('C', '找不到 announceSearch'); }
    else {
      need('C', helper, "desktop_file_results_failed", '文件搜索失败播报');
      need('C', helper, "desktop_file_results_count", '文件搜索结果数播报');
      need('C', helper, "desktop_file_results_empty", '文件搜索空态播报');
      need('C', helper, 'announceForAccessibilityNotInterrupt', '文件搜索礼貌播报');
      need('C', helper, 'if (key === this.announcedSearch) { return; }', '文件搜索播报去重');
    }
  }

  // ── D. 文件搜索设置 ──
  {
    const t = src.fileSettings;
    need('D', t, "import { accessibility } from '@kit.AccessibilityKit';", 'FileSearchSettings');
    need('D', t, "import { desktopFocusBox } from './DesktopFocus';", 'FileSearchSettings');
    needRe('D', t, /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_file_search_settings_title'\)\)/, '设置弹层 DIALOG 语义');
    if (count(t, /(?<![A-Za-z])Button\(/g) !== 3 || count(t, /\.focusBox\(desktopFocusBox\(\)\)/g) < 3) {
      fail('D', '设置弹层 3 个按钮焦点环覆盖不足');
    }
    needRe('D', t, /@State @Watch\('invalidChanged'\) private invalid: string = '';/, '无效规则 @Watch');
    if (!/private invalidChanged\(\): void \{[\s\S]*?announceForAccessibilityNotInterrupt[\s\S]*?sendAccessibilityEvent/.test(t)) {
      fail('D', '无效规则播报缺失');
    }
    need('D', t, 'private dismissFromKeyboard(event: KeyEvent): boolean {', '既有 Escape 关闭回退');
  }

  // ── E. 命令面板 ──
  {
    const t = src.palette;
    need('E', t, "import { accessibility } from '@kit.AccessibilityKit';", 'CommandPalette');
    needRe('E', t, /Checkbox\(\)\.key\('desktopPermissionRiskAck'\)[\s\S]{0,220}?\.accessibilityText\(\$r\('app\.string\.desktop_permission_risk_ack'\)\)/, '风险勾选读屏名');
    needRe('E', t, /\.accessibilityText\(this\.viewMode === 'model' \? \$r\('app\.string\.desktop_palette_search_model'\) :/, '命令面板搜索框读屏名');
    if (count(t, /@Watch\('syncErrorAnnouncement'\)/g) < 2) {
      fail('E', '命令面板 error/skillError 未接 @Watch 播报');
    }
    if (!/private syncErrorAnnouncement\(\): void \{[\s\S]*?announceForAccessibilityNotInterrupt[\s\S]*?sendAccessibilityEvent/.test(t)) {
      fail('E', '命令面板错误播报 helper 缺失');
    }
    if (count(t, /\.accessibilitySelected\(this\.highlight === index\)/g) < 2) {
      fail('E', '命令面板选项 selected 态不足（引用行 + 斜杠选项）');
    }
    const buttons = count(t, /(?<![A-Za-z])Button\(/g);
    const checks = count(t, /(?<![A-Za-z])Checkbox\(/g);
    const boxes = count(t, /\.focusBox\(desktopFocusBox\(\)\)/g);
    if (boxes < buttons + checks) {
      fail('E', `命令面板焦点环覆盖不足（Button ${buttons} + Checkbox ${checks} / focusBox ${boxes}）`);
    }
    if (count(t, /\.focusOnTouch\(false\)/g) < boxes) {
      fail('E', '命令面板存在 focusBox 未配套 focusOnTouch(false)');
    }
    need('E', t, '.onChange(this.onFilter).onKeyPreIme(this.onKey)', '命令面板既有键盘路径回退');
  }

  // ── F. 焦点环批次 ──
  {
    const plain = [
      ['process', 'DesktopProcessPane'],
      ['jobs', 'DesktopJobsControl'],
      ['action', 'DesktopActionCardPane'],
      ['interaction', 'DesktopInteractionPane'],
      ['trajectory', 'DesktopTrajectoryPane'],
      ['workflow', 'DesktopWorkflowPane']
    ];
    for (const [key, name] of plain) {
      const t = src[key];
      if (!t.includes("import { desktopFocusBox } from './DesktopFocus';")) {
        fail('F', `${name} 未导入共享 desktopFocusBox`);
      }
      const buttons = count(t, /(?<![A-Za-z])Button\(/g);
      const boxes = count(t, /\.focusBox\(desktopFocusBox\(\)\)/g);
      const touch = count(t, /\.focusOnTouch\(false\)/g);
      if (buttons === 0 || boxes < buttons) {
        fail('F', `${name} 仍有按钮未接 focusBox（Button ${buttons} / focusBox ${boxes}）`);
      }
      if (touch < boxes) {
        fail('F', `${name} 有 focusBox 缺少配套 focusOnTouch(false)（${boxes} vs ${touch}）`);
      }
    }
    const sub = src.subagents;
    if (!sub.includes("import { desktopFocusBox } from './DesktopFocus';")) {
      fail('F', 'DesktopSubagentsControl 未导入共享 desktopFocusBox');
    }
    const subButtons = count(sub, /(?<![A-Za-z])Button\(/g);
    const subBoxes = count(sub, /\.focusBox\(desktopFocusBox\(\)\)/g);
    if (subBoxes !== subButtons - 1) {
      fail('F', `DesktopSubagentsControl focusBox 覆盖回退（Button ${subButtons} / focusBox ${subBoxes}，装饰 chevron 豁免 1 处）`);
    }
    const chevron = slice(sub, ".key('desktopSubagentExpand-' + this.row.entry.id)", ['\n      } else']);
    if (!chevron || !chevron.includes('.focusable(false)')) {
      fail('F', 'Subagents 装饰 chevron 的 focusable(false) 刻意设计回退');
    }
    if (chevron.includes('.focusBox(desktopFocusBox())')) {
      fail('F', 'Subagents 装饰 chevron 不应接焦点环');
    }
    if (count(sub, /\.focusOnTouch\(false\)/g) < subBoxes) {
      fail('F', 'Subagents focusBox 缺少配套 focusOnTouch(false)');
    }
    const action = src.action;
    need('F', action, '.focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)', 'ActionCard 插件详情既有 hover/focus 链');
  }

  // ── G. Trajectory ──
  {
    const t = src.trajectory;
    need('G', t, "import { accessibility } from '@kit.AccessibilityKit';", 'TrajectoryPane');
    needRe('G', t, /TextInput\(\{ text: this\.query, placeholder: \$r\('app\.string\.desktop_trace_search'\) \}\)[\s\S]{0,320}?\.accessibilityText\(\$r\('app\.string\.desktop_trace_search'\)\)/, 'Trajectory 搜索框读屏名');
    need('G', t, 'this.announceTraceState();', 'Trajectory 空态/无匹配播报调用');
    const helper = slice(t, 'private announceTraceState(): void {', ['\n  }', '\n  private ']);
    if (!helper) { fail('G', '找不到 announceTraceState'); }
    else {
      need('G', helper, 'desktop_trace_empty', 'Trajectory 空态播报');
      need('G', helper, 'desktop_trace_no_matches', 'Trajectory 无匹配播报');
      need('G', helper, 'announceForAccessibilityNotInterrupt', 'Trajectory 播报通道');
      need('G', helper, 'if (key === this.announcedTrace) { return; }', 'Trajectory 播报去重');
    }
    need('G', t, '.accessibilitySelected(this.turnsCollapsed())', 'Trajectory 轮次总开关选中态');
    need('G', t, '.accessibilitySelected(!this.closedTurns.has(item.turn))', 'Trajectory 单轮页签选中态保留');
    const buttons = count(t, /(?<![A-Za-z])Button\(/g);
    const boxes = count(t, /\.focusBox\(desktopFocusBox\(\)\)/g);
    if (buttons !== 8 || boxes < 8) {
      fail('G', `TrajectoryPane 按钮焦点环覆盖不足（Button ${buttons} / focusBox ${boxes}）`);
    }
    if (count(t, /\.focusOnTouch\(false\)/g) < boxes) {
      fail('G', 'TrajectoryPane focusBox 缺少配套 focusOnTouch(false)');
    }
  }

  // ── I. 字符串资源 ──
  {
    let base = [];
    let en = [];
    try { base = JSON.parse(src.baseStrings).string; } catch (_) { fail('I', 'base string.json 解析失败'); }
    try { en = JSON.parse(src.enStrings).string; } catch (_) { fail('I', 'en_US string.json 解析失败'); }
    const baseMap = new Map(base.map((entry) => [entry.name, entry.value]));
    const enMap = new Map(en.map((entry) => [entry.name, entry.value]));
    for (const key of ['desktop_browser_loading', 'desktop_archive_activity_list']) {
      if (!baseMap.has(key)) { fail('I', `base 缺少 ${key}`); }
      if (!enMap.has(key)) { fail('I', `en_US 缺少 ${key}`); }
      else if (/[\u4e00-\u9fff]/.test(String(enMap.get(key)))) { fail('I', `en_US ${key} 含中文`); }
    }
    for (const { name, value } of base) {
      if (/%(?:\d+\$)?[sd]/.test(String(value)) && enMap.has(name)) {
        const baseArgs = (String(value).match(/%[sd]/g) || []).sort().join(',');
        const enArgs = (String(enMap.get(name)).match(/%[sd]/g) || []).sort().join(',');
        if (baseArgs !== enArgs) { fail('I', `占位符不一致：${name} (${baseArgs} vs ${enArgs})`); }
      }
    }
  }

  return problems;
}

function runMain() {
  const sources = load();
  const problems = judge(sources);
  if (problems.length === 0) {
    console.log('✓ 第 7 轮无障碍 follow-up 检查通过（弹层语义/Escape/播报/焦点环 15 个组件 + 文案资源）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 无障碍 follow-up 检查失败：${problems.length} 项`);
  return 1;
}

if (process.argv.includes('--self-test')) {
  const sources = load();
  const mutations = [
    ['DeepSeek 去掉 Escape 守卫', (s) => ({ ...s, deepseek: s.deepseek.replace('if (this.busy) { return false; }\n    return desktopDialogEscapeClose', 'return desktopDialogEscapeClose') }), /\[A1\]/],
    ['DeepSeek 去掉错误播报', (s) => ({ ...s, deepseek: s.deepseek.replace('accessibility.sendAccessibilityEvent(event).catch((): void => {});', '') }), /\[A1\]/],
    ['查看器去掉 DIALOG 角色', (s) => ({ ...s, attachments: s.attachments.replace(".accessibilityRole(AccessibilityRoleType.DIALOG)\n      .accessibilityText($r('app.string.desktop_image_view_original'))", ".accessibilityText($r('app.string.desktop_image_view_original'))") }), /\[A2\]/],
    ['查看器去掉失败播报', (s) => ({ ...s, attachments: s.attachments.replace("this.announceState(picture === undefined ? $r('app.string.desktop_image_failed') : undefined);", '') }), /\[A2\]/],
    ['灯箱 Escape 跳过右键菜单', (s) => ({ ...s, markdown: s.markdown.replace('if (this.imageMenu.keyboard(event, this.transfer)) { return true; }\n    ', '') }), /\[A3\]/],
    ['归档 Escape 不守卫忙碌', (s) => ({ ...s, archive: s.archive.replace('if (this.busy) { return false; }\n    return desktopDialogEscapeClose', 'return desktopDialogEscapeClose') }), /\[A4\]/],
    ['归档按钮丢焦点环', (s) => ({ ...s, archive: s.archive.replace('.focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)\n      }.width(\'100%\').justifyContent(FlexAlign.End)', ".borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)\n      }.width('100%').justifyContent(FlexAlign.End)") }), /\[A4\]/],
    ['浏览器地址栏丢读屏名', (s) => ({ ...s, browser: s.browser.replace(".accessibilityText($r('app.string.desktop_browser_address'))", '') }), /\[B\]/],
    ['浏览器错误不去重', (s) => ({ ...s, browser: s.browser.replace('if (key !== this.announcedProblem) {', 'if (true) {') }), /\[B\]/],
    ['文件搜索框丢读屏名', (s) => ({ ...s, files: s.files.replace(".accessibilityText($r('app.string.desktop_file_results_placeholder'))\n        .padding({ left: 1, right: 1 })", '.padding({ left: 1, right: 1 })') }), /\[C\]/],
    ['文件搜索播报去掉空态分支', (s) => ({ ...s, files: s.files.replace("message = $r('app.string.desktop_file_results_empty');", "message = $r('app.string.desktop_file_results_count');") }), /\[C\]/],
    ['搜索设置丢 DIALOG 角色', (s) => ({ ...s, fileSettings: s.fileSettings.replace('.accessibilityRole(AccessibilityRoleType.DIALOG)\n      .accessibilityText($r(\'app.string.desktop_file_search_settings_title\'))', ".accessibilityText($r('app.string.desktop_file_search_settings_title'))") }), /\[D\]/],
    ['命令面板勾选丢读屏名', (s) => ({ ...s, palette: s.palette.replace(/Checkbox\(\)\.key\('desktopPermissionRiskAck'\)\.select\(this\.agreed\)\.onChange\(this\.onAgree\)\r?\n\s+\.accessibilityText\(\$r\('app\.string\.desktop_permission_risk_ack'\)\)/, "Checkbox().key('desktopPermissionRiskAck').select(this.agreed).onChange(this.onAgree)") }), /\[E\]/],
    ['命令面板丢选中态', (s) => ({ ...s, palette: s.palette.replace('.focusBox(desktopFocusBox()).accessibilitySelected(this.highlight === index)', '.focusBox(desktopFocusBox())') }), /\[E\]/],
    ['Process 按钮丢焦点环', (s) => ({ ...s, process: s.process.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '') }), /\[F\]/],
    ['Subagents chevron 被错误改成可聚焦', (s) => ({ ...s, subagents: s.subagents.replace('.focusable(false).accessibilitySelected(this.branchExpanded)', '.focusable(true).accessibilitySelected(this.branchExpanded)') }), /\[F\]/],
    ['ActionCard 既有链回退', (s) => ({ ...s, action: s.action.replace('.focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)', '.focusOnTouch(false).hoverEffect(HoverEffect.None)') }), /\[F\]/],
    ['Trajectory 丢空态播报', (s) => ({ ...s, trajectory: s.trajectory.replace('this.announceTraceState();\n  }', '}') }), /\[G\]/],
    ['Trajectory 轮次总开关丢选中态', (s) => ({ ...s, trajectory: s.trajectory.replace('.accessibilitySelected(this.turnsCollapsed()).focusBox(desktopFocusBox())', '.focusBox(desktopFocusBox())') }), /\[G\]/],
    ['英文文案混入中文', (s) => ({ ...s, enStrings: s.enStrings.replace('"value": "Loading page"', '"value": "加载中"') }), /\[I\]/]
  ];
  let failed = 0;
  for (const [name, mutate, expected] of mutations) {
    let mutated;
    try { mutated = mutate(sources); } catch (error) { console.log(`  FAIL 自检异常 ${name}: ${error.message}`); failed++; continue; }
    if (Object.keys(sources).every((key) => mutated[key] === sources[key])) {
      console.log(`  FAIL 自检变异未命中：${name}`);
      failed++;
      continue;
    }
    const problems = judge(mutated);
    if (problems.length === 0 || !problems.some((problem) => expected.test(problem))) {
      console.log(`  FAIL 自检未判红：${name}`);
      failed++;
    } else {
      console.log(`  PASS 自检判红：${name}`);
    }
  }
  if (failed > 0) {
    console.log(`✗ 自检失败：${failed} / ${mutations.length}`);
    process.exit(1);
  }
  console.log(`✓ 自检通过：${mutations.length} / ${mutations.length} 项变异均判红`);
}

process.exit(runMain());