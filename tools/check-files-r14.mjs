#!/usr/bin/env node
/**
 * 第 14 轮任务 6：文件 / 预览 / 附件 / 变更 R13 修复门禁（R14-files）。
 *
 * 覆盖：
 *  A. DesktopFilesPane：导航器列表 LazyForEach + IDataSource（R13 性能 P-11）、快照同步重置、
 *     cachedCount、预览容器 tabStop(false)（R177；禁用 focusable(false)/focusable(true)）、预览失败单次播报；
 *  B. DesktopPdfPreview：密码重试后焦点回到新挂载 TextInput（R13 a11y #15）、旧播报触发序列保留；
 *  C. DesktopDelimitedPreview / WebPickerPanel：输入框补 accessibilityText（R13 a11y #12）；
 *  D. DesktopImageFilePreview / DesktopHtmlPreview / DesktopChangesPane：非激活 / 未就绪 / 隐藏态退出焦点与读屏树；
 *  E. DesktopExternalDirectory：根节点本地处理 Escape（R13 a11y #18）；
 *  F. 文案资源 desktop_files_r14.json（base/en_US）键存在、非空、英文无中文，引用键存在；
 *  G. 目标文件所有 LoadingProgress 均带 .color（深色不回退）。
 *
 * 用法：node tools/check-files-r14.mjs [--self-test]
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体未判红 / 锚点漂移。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const C = 'entry/src/main/ets/common/';
const FILES = {
  filesPane: D + 'DesktopFilesPane.ets',
  pdf: D + 'DesktopPdfPreview.ets',
  delimited: D + 'DesktopDelimitedPreview.ets',
  webPicker: C + 'WebPickerPanel.ets',
  image: D + 'DesktopImageFilePreview.ets',
  html: D + 'DesktopHtmlPreview.ets',
  changes: D + 'DesktopChangesPane.ets',
  external: D + 'DesktopExternalDirectory.ets',
  attachments: D + 'DesktopAttachments.ets',
  plan: D + 'DesktopPlanPreviewPane.ets',
  workbook: D + 'DesktopWorkbookPreview.ets',
  picker: D + 'DesktopWorkspacePicker.ets'
};
const STRINGS = {
  base: 'entry/src/main/resources/base/element/desktop_files_r14.json',
  en: 'entry/src/main/resources/en_US/element/desktop_files_r14.json'
};
const norm = (text) => text.replace(/\r\n/g, '\n');

export function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  for (const [key, rel] of Object.entries(STRINGS)) {
    const abs = join(ROOT, rel);
    out['string:' + key] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return out;
}

function slice(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = endAnchor === undefined ? text.length : text.indexOf(endAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

function parseStrings(text) {
  const map = new Map();
  const data = JSON.parse(text);
  for (const entry of (data.string || [])) {
    if (entry && typeof entry.name === 'string') map.set(entry.name, entry.value || '');
  }
  return map;
}

function uncoloredSpinners(text) {
  const bad = [];
  let at = 0;
  while ((at = text.indexOf('LoadingProgress()', at)) >= 0) {
    let end = text.indexOf('LoadingProgress()', at + 1);
    if (end < 0) end = text.length;
    const chain = text.slice(at, Math.min(end, at + 260));
    if (!chain.includes('.color(')) bad.push(chain.split('\n')[0].trim());
    at += 'LoadingProgress()'.length;
  }
  return bad;
}

export function judge(src) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };

  for (const [key, rel] of Object.entries(FILES)) {
    if (!src[key]) bad('FILES', `缺少受检文件 ${rel}`);
  }

  // ---- A. FilesPane ----
  {
    const t = src.filesPane;
    need('A', /class FilesPaneNavigatorSource implements IDataSource \{[\s\S]*?totalCount\(\): number \{ return this\.rows\.length; \}/.test(t),
      'FilesPane 缺懒加载数据源 FilesPaneNavigatorSource');
    need('A', t.includes('private readonly navigatorSource: FilesPaneNavigatorSource = new FilesPaneNavigatorSource();'),
      'FilesPane 缺 navigatorSource 字段');
    need('A', /LazyForEach\(this\.navigatorRows\(\), \(row: DesktopFileNavigatorRow\): void => \{\n\s*ListItem\(\) \{ this\.FileLine\(row\) \}/.test(t),
      '文件树列表未改用 LazyForEach（R13 P-11）');
    need('A', t.includes('.cachedCount(8)'), '文件树 List 缺 cachedCount 缓存窗口');
    need('A', t.includes('this.navigatorSource.reset(view.query.trim() ? view.matches : view.rows);'),
      'drawNavigator 未把最新行同步到懒加载数据源');
    need('A', t.includes('this.navigatorSource.reset([]);'), 'reset() 未清空懒加载数据源');
    const preview = slice(t, 'private PreviewWithNavigator()', 'if (this.navigatorView.open) {');
    need('A', preview.includes('.enabled(!this.previewCoveredByNavigator())') && preview.includes('.tabStop(false)') &&
      preview.includes(".accessibilityLevel(this.previewCoveredByNavigator() ? 'no-hide-descendants' : 'auto')") &&
      !preview.includes('.focusable(false)') && !preview.includes('.focusable(true)') &&
      !preview.includes('.focusable(!this.previewCoveredByNavigator())'),
      '隐藏预览容器焦点/读屏门禁回退（R177：须 tabStop(false)，拒绝 focusable(false) 阻断子输入与 focusable(true) 无名停靠）');
    need('A', /@State @Watch\('previewProblemChanged'\) private previewError: string = '';/.test(t) &&
      /@State @Watch\('previewProblemChanged'\) private previewUnreachable: boolean = false;/.test(t) &&
      /@State @Watch\('previewProblemChanged'\) private previewTextFailure: DesktopFilePreviewFailure \| undefined = undefined;/.test(t),
      'FilesPane 预览失败字段未接 previewProblemChanged');
    const announce = slice(t, 'private previewProblemChanged(): void {', 'private restoreNavigatorScroll(');
    need('A', announce.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt'") &&
      announce.includes('event.textAnnouncedForAccessibility = message;') && announce.includes('sendAccessibilityEvent'),
      'FilesPane 预览失败未单次播报');
    need('A', /private navigatorRowList\(\): DesktopFileNavigatorRow\[\] \{/.test(t) &&
      t.includes('const rows = this.navigatorRowList();') && t.includes('this.navigatorRowList()[next]?.path === target'),
      '键盘遍历应继续走行数组 navigatorRowList()');
  }

  // ---- B. PdfPreview ----
  {
    const t = src.pdf;
    need('B', t.includes(".key('desktopPdfPassword').id('desktopPdfPassword')"), 'PDF 密码框缺 id（无法恢复焦点）');
    need('B', /this\.passwordFeedback = this\.passwordAttempt;\s*\n\s*this\.refocusPassword\(\);/.test(t) &&
      !t.includes('if (password.length > 0) { this.refocusPassword(); }'),
      '进入 password 态后应无条件请求焦点（首次与重试都要：R13 a11y #15 + R15 F7）');
    const refocus = slice(t, 'private refocusPassword(', 'private release(): void {');
    need('B', refocus.includes("requestFocus('desktopPdfPassword')") && refocus.includes("this.phase !== 'password'"),
      'refocusPassword 未在密码态对 desktopPdfPassword 请求焦点');
    need('B', /this\.passwordAttempt \+= 1;\n\s*this\.wrongPassword = password\.length > 0;\n\s*this\.phase = 'password';\n\s*this\.passwordFeedback = this\.passwordAttempt;/.test(t),
      'PDF 播报触发顺序回退');
  }

  // ---- C. DelimitedPreview / WebPickerPanel ----
  {
    const d = src.delimited;
    const input = slice(d, ".key('desktopDelimitedAddress')", '.focusBox({ strokeWidth: LengthMetrics.vp(0) })');
    need('C', input.includes(".accessibilityText($r('app.string.desktop_files_r14_delimited_address'))"),
      'DelimitedPreview 地址框缺字段名 accessibilityText');
    const w = src.webPicker;
    need('C', /TextInput\(\{ text: this\.model\.page\.query, placeholder: this\.model\.page\.search \}\)[\s\S]{0,220}?\.accessibilityText\(this\.model\.page\.search\)[\s\S]{0,80}?\.onChange\(/.test(w),
      'WebPickerPanel 搜索框缺 accessibilityText 字段名');
  }

  // ---- D. 图片 / HTML / 变更隐藏态 ----
  {
    const image = src.image;
    need('D', image.includes('.enabled(this.active)') &&
      image.includes(".accessibilityLevel(this.active ? 'auto' : 'no-hide-descendants')") &&
      image.includes('.hitTestBehavior(this.active ? HitTestMode.Default : HitTestMode.None)'),
      'DesktopImageFilePreview 非激活态未退出焦点/读屏树');
    const html = src.html;
    need('D', html.includes('.enabled(this.loaded)') &&
      html.includes(".accessibilityLevel(this.loaded ? 'auto' : 'no-hide-descendants')") &&
      html.includes('.hitTestBehavior(this.loaded ? HitTestMode.Default : HitTestMode.None)'),
      'DesktopHtmlPreview 未加载完的 Web 未退出焦点/读屏树');
    const changes = src.changes;
    need('D', changes.includes('.enabled(this.shown)') &&
      changes.includes(".accessibilityLevel(this.shown ? 'auto' : 'no-hide-descendants')") &&
      changes.includes('.hitTestBehavior(this.shown ? HitTestMode.Default : HitTestMode.None)'),
      'DesktopChangesPane 隐藏态未退出焦点/读屏树');
  }

  // ---- E. ExternalDirectory Escape ----
  {
    const t = src.external;
    need('E', t.includes("import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';"),
      'ExternalDirectory 未导入 desktopDialogEscapeClose');
    need('E', t.includes('.onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n        this.stop(); this.close(this.boundVisit);\n      }))'),
      'ExternalDirectory 根节点未本地处理 Escape');
    need('E', t.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
      t.includes(".accessibilityText($r('app.string.desktop_experiment_add_workspace'))"),
      'ExternalDirectory DIALOG 角色/标题回退');
  }

  // ---- F. 文案资源 ----
  {
    let base = new Map();
    let en = new Map();
    try { base = parseStrings(src['string:base']); } catch (e) { bad('F', 'base desktop_files_r14.json 无法解析：' + e.message); }
    try { en = parseStrings(src['string:en']); } catch (e) { bad('F', 'en_US desktop_files_r14.json 无法解析：' + e.message); }
    need('F', (base.get('desktop_files_r14_delimited_address') || '').length > 0, 'base 缺 desktop_files_r14_delimited_address 或为空');
    need('F', (en.get('desktop_files_r14_delimited_address') || '').length > 0, 'en_US 缺 desktop_files_r14_delimited_address 或为空');
    need('F', !/[\u4e00-\u9fff]/.test(en.get('desktop_files_r14_delimited_address') || ''),
      'en_US desktop_files_r14_delimited_address 含中文');
    const referenced = new Set();
    for (const key of ['filesPane', 'pdf', 'delimited', 'webPicker', 'image', 'html', 'changes', 'external', 'attachments', 'plan', 'workbook', 'picker']) {
      const re = /\$r\('app\.string\.(desktop_files_r14_[a-z0-9_]+)'/g;
      let m;
      while ((m = re.exec(src[key] || '')) !== null) referenced.add(m[1]);
    }
    for (const name of referenced) {
      need('F', base.has(name) && en.has(name), `引用键 ${name} 未在 base/en_US 同时定义`);
    }
  }

  // ---- G. LoadingProgress 全部着色 ----
  for (const key of ['filesPane', 'pdf', 'image', 'html', 'changes', 'plan', 'workbook', 'delimited']) {
    const badSpinners = uncoloredSpinners(src[key] || '');
    need('G', badSpinners.length === 0, `${FILES[key]} 有未设色 LoadingProgress：${badSpinners.join(' | ')}`);
  }

  return problems;
}

const MUTANTS = [
  ['A', 'LazyForEach 退回 ForEach', (s) => ({ ...s, filesPane: s.filesPane.replace('LazyForEach(this.navigatorRows(),', 'ForEach(this.navigatorRows(),') })],
  ['A', 'drawNavigator 不同步数据源', (s) => ({ ...s, filesPane: s.filesPane.replace('    this.navigatorSource.reset(view.query.trim() ? view.matches : view.rows);\n', '') })],
  ['A', '预览容器改用 focusable(false) 阻断子输入', (s) => ({ ...s, filesPane: s.filesPane.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .focusable(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()') })],
  ['A', '可见预览容器退回 focusable(true)', (s) => ({ ...s, filesPane: s.filesPane.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .focusable(true)\n          .accessibilityLevel(this.previewCoveredByNavigator()') })],
  ['A', '预览容器丢 tabStop(false)', (s) => ({ ...s, filesPane: s.filesPane.replace('          .tabStop(false)\n          .accessibilityLevel(this.previewCoveredByNavigator()', '          .accessibilityLevel(this.previewCoveredByNavigator()') })],
  ['A', '预览失败不播报', (s) => ({ ...s, filesPane: s.filesPane.replace('      event.textAnnouncedForAccessibility = message;\n      accessibility.sendAccessibilityEvent(event).catch((): void => {});\n', '') })],
  ['B', 'PDF 密码态不请求焦点', (s) => ({ ...s, pdf: s.pdf.replace('        this.passwordFeedback = this.passwordAttempt;\n        this.refocusPassword();\n', '        this.passwordFeedback = this.passwordAttempt;\n') })],
  ['B', 'PDF 密码框丢 id', (s) => ({ ...s, pdf: s.pdf.replace(".id('desktopPdfPassword')", '') })],
  ['C', 'Delimited 地址框丢字段名', (s) => ({ ...s, delimited: s.delimited.replace("          .accessibilityText($r('app.string.desktop_files_r14_delimited_address'))\n", '') })],
  ['C', 'WebPicker 搜索框丢字段名', (s) => ({ ...s, webPicker: s.webPicker.replace('          .accessibilityText(this.model.page.search)\n', '') })],
  ['D', '图片预览隐藏态读屏回退', (s) => ({ ...s, image: s.image.replace("      .accessibilityLevel(this.active ? 'auto' : 'no-hide-descendants')\n", '') })],
  ['D', 'Html 未就绪 Web 读屏回退', (s) => ({ ...s, html: s.html.replace("        .accessibilityLevel(this.loaded ? 'auto' : 'no-hide-descendants')\n", '') })],
  ['D', 'Changes 隐藏态焦点回退', (s) => ({ ...s, changes: s.changes.replace('    .enabled(this.shown)\n', '') })],
  ['E', 'ExternalDirectory 丢本地 Escape', (s) => ({ ...s, external: s.external.replace('      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n        this.stop(); this.close(this.boundVisit);\n      }))\n', '') })],
  ['F', '英文资源混入中文', (s) => ({ ...s, 'string:en': s['string:en'].replace('"value": "Address"', '"value": "地址"') })],
  ['F', '缺少资源键', (s) => ({ ...s, 'string:base': s['string:base'].replace('"name": "desktop_files_r14_delimited_address"', '"name": "desktop_files_r14_missing"') })],
  ['G', 'spinner 漏色', (s) => ({ ...s, pdf: s.pdf.replace(".color($r('sys.color.font_tertiary')).accessibilityLevel('no')", ".accessibilityLevel('no')") })]
];

export function selfTest(src) {
  const failures = [];
  const original = judge(src);
  if (original.length > 0) { failures.push('基线源码未通过：' + original[0]); }
  for (const [code, name, mutate] of MUTANTS) {
    const mutated = mutate({ ...src });
    const changed = Object.keys(src).some((key) => mutated[key] !== src[key]);
    if (!changed) { failures.push(`变异体未生效（锚点漂移）：${name}`); continue; }
    const result = judge(mutated);
    if (result.length === 0 || !result.some((p) => p.startsWith(`[${code}]`))) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function main() {
  const src = load();
  if (process.argv.includes('--self-test')) {
    const { failures, count } = selfTest(src);
    if (failures.length === 0) {
      console.log(`✓ 自检通过：${count} 个变异体全部判红`);
      return 0;
    }
    for (const failure of failures) console.log('✗ ' + failure);
    console.log(`✗ 自检失败：${failures.length} 项`);
    return 2;
  }
  const problems = judge(src);
  if (problems.length === 0) {
    console.log('✓ 第 14 轮文件/预览/附件/变更修复门禁通过');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 门禁失败：${problems.length} 项`);
  return 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) { process.exit(main()); }