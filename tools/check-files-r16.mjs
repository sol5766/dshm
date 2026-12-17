#!/usr/bin/env node
/**
 * 第 16 轮任务 6：文件 / 预览 / 附件 / FileNavigator R15 修复门禁（R16-files）。
 *
 * 覆盖：
 *  A. DesktopPdfPreview（R15 a11y F7）：首次进入密码态也有初始焦点；refocusPassword 失败补拍重试；
 *     TextInput defaultFocus + onAppear；R13/R14 播报与 id 锚点保留。
 *  B. DesktopFilesPane（R15 a11y F10）：requestNavigatorFocus 返回 requestFocus 真实布尔；
 *     moveNavigatorFocus 先 scrollToIndex 再请求焦点，失败经 postFrameCallback 重试。
 *  C. DesktopFilesPane（R15 性能 F-02）：drawNavigator 等价快照且搜索态未切换时跳过 reset；
 *     FilesPaneNavigatorSource.reset 按共同前缀引用差分（onDataAdd/onDataChange/onDataDelete），
 *     整表不同才 onDataReloaded；LazyForEach + cachedCount(8) 保留。
 *  D. DesktopFileNavigator（R15 性能 F-01）：watch change 60ms 尾随防抖；rebuildRows 按 path 复用行对象；
 *     emit 内容等价短路；list() 已有子项时开始刷新不 emit；定时器在 stopWatches/collapse 清理。
 *  E. 本地化 LOC15-06：DesktopLogExport / DesktopTerminalRetentions / DesktopSessionReading / DesktopAttachments
 *     文案走 desktop_files_r16 资源（base+en_US 齐全、英文无中文、无旧硬编码中文残留）。
 *  F. WebPickerPanel（R15 a11y F5 同类）：行按钮补共享 2px 焦点环（focusBox + focusOnTouch(false)）。
 *
 * 用法：node tools/check-files-r16.mjs [--self-test]
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体未判红 / 锚点漂移。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const C = 'entry/src/main/ets/common/';
const TARGETS = {
  filesPane: D + 'DesktopFilesPane.ets',
  navigator: D + 'DesktopFileNavigator.ets',
  pdf: D + 'DesktopPdfPreview.ets',
  logExport: D + 'DesktopLogExport.ets',
  retentions: D + 'DesktopTerminalRetentions.ets',
  reading: D + 'DesktopSessionReading.ets',
  attachments: D + 'DesktopAttachments.ets',
  webPicker: C + 'WebPickerPanel.ets'
};
const STRINGS = {
  base: 'entry/src/main/resources/base/element/desktop_files_r16.json',
  en: 'entry/src/main/resources/en_US/element/desktop_files_r16.json'
};
const REQUIRED_KEYS = [
  'desktop_files_r16_log_save_failed',
  'desktop_files_r16_log_zip_incomplete',
  'desktop_files_r16_terminal_tab_closed',
  'desktop_files_r16_terminal_retain_failed',
  'desktop_files_r16_terminal_closed',
  'desktop_files_r16_reading_unavailable',
  'desktop_files_r16_reading_confirm_failed',
  'desktop_files_r16_attachment_image',
  'desktop_files_r16_attachment_file'
];
const OLD_CHINESE = [
  '无法保存会话日志', '宿主未返回完整的 ZIP 日志', '终端标签已关闭', '无法保留终端',
  '终端已关闭或不可用', '阅读状态暂不可用', '未能确认阅读状态，请重试',
  "picture ? '图片' : '附件'"
];

const norm = (text) => text.replace(/\r\n/g, '\n');

export function load() {
  const out = {};
  for (const [key, rel] of Object.entries(TARGETS)) {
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

export function judge(src) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };

  for (const [key, rel] of Object.entries(TARGETS)) {
    if (!src[key]) bad('FILES', `缺少受检文件 ${rel}`);
  }

  // ---- A. PDF 首进密码态初始焦点（F7） ----
  {
    const t = src.pdf;
    need('A', /this\.passwordFeedback = this\.passwordAttempt;\s*\n\s*this\.refocusPassword\(\);/.test(t),
      'PDF 进入 password 态后未无条件调用 refocusPassword（首次也应有初始焦点）');
    need('A', !t.includes('if (password.length > 0) { this.refocusPassword(); }'),
      'PDF 仍只在 password.length > 0 时恢复焦点（F7 回退）');
    const refocus = slice(t, 'private refocusPassword(', 'private release(): void {');
    need('A', refocus.includes('requestFocus(\'desktopPdfPassword\')') &&
      refocus.includes('let focused = false') &&
      refocus.includes('this.phase !== \'password\'') &&
      refocus.includes('if (!focused && remaining > 0) { this.refocusPassword(32, remaining - 1); }'),
      'refocusPassword 应取真实结果并在节点未就绪时补拍重试');
    const input = slice(t, "TextInput({ text: this.password", '.onSubmit(');
    need('A', input.includes('.defaultFocus(true)') && input.includes('.onAppear((): void => { this.refocusPassword(); })') &&
      input.includes(".id('desktopPdfPassword')") &&
      input.includes('.accessibilityDescription(this.wrongPassword ?'),
      'PDF 密码框缺 defaultFocus/onAppear/id/错误描述');
    need('A', t.includes('this.passwordAttempt += 1;') && t.includes('this.wrongPassword = password.length > 0;') &&
      t.includes('event.textResourceAnnouncedForAccessibility = this.wrongPassword ?') &&
      t.includes('announceForAccessibilityNotInterrupt'),
      'PDF 密码态动态播报逻辑回退');
  }

  // ---- B. FilesPane 键盘行焦点（F10） ----
  {
    const t = src.filesPane;
    const request = slice(t, 'private requestNavigatorFocus(id: string): boolean {', 'private moveNavigatorFocus(');
    need('B', /focus\.requestFocus\(id\);\s*\n\s*return true;\s*\n\s*\} catch \(_\) \{ return false; \}/.test(request) &&
      request.includes('抛错即焦点未落地'),
      'requestNavigatorFocus 应以 requestFocus 是否抛错作为真实结果（不能吞错后恒 true）');
    const move = slice(t, 'private moveNavigatorFocus(event: KeyEvent, path?: string): boolean {', 'private togglePreviewNavigator(): void {');
    need('B', /if \(target !== undefined\) \{ this\.navigatorScroller\.scrollToIndex\(next, false, ScrollAlign\.AUTO\); \}\s*\n\s*this\.requestNavigatorFocus\(id\);\s*\n\s*if \(target === undefined\) \{ return; \}/.test(move),
      'moveNavigatorFocus 应先 scrollToIndex 再请求焦点，并跳过非行目标');
    need('B', move.includes('postFrameCallback(new StartupFrameCallback(') &&
      move.includes('const settle = (remaining: number): void => {') && move.includes('settle(2)') &&
      move.includes('if (this.navigatorFocusedRow === target) { return; }') &&
      move.includes('if (this.navigatorFocusedRow !== target) { settle(remaining - 1); }'),
      'LazyForEach 行未挂载时应按 navigatorFocusedRow 逐帧核对并补发焦点');
  }

  // ---- C. FilesPane 懒加载数据源前缀差分 + drawNavigator 短路（F-02） ----
  {
    const t = src.filesPane;
    const source = slice(t, 'class FilesPaneNavigatorSource implements IDataSource {', 'interface DocumentOpenState {');
    need('C', source.includes('const previous = this.rows;') && source.includes('while (prefix < shared && previous[prefix] === rows[prefix]) { prefix++; }'),
      'FilesPaneNavigatorSource.reset 缺共同前缀引用差分');
    need('C', source.includes('listener.onDataAdd(index)') && source.includes('listener.onDataChange(index)') &&
      source.includes('listener.onDataDelete(index)') && source.includes('listener.onDataReloaded()'),
      '数据源差分应发 onDataAdd/onDataChange/onDataDelete 并保留整表 onDataReloaded 回退');
    const draw = slice(t, 'private drawNavigator(view: DesktopFileNavigatorView): void {', 'private announceSearch(');
    need('C', draw.includes('const changed = !sameDesktopFileNavigatorView(previous, view);') &&
      draw.includes('const searchChanged = (previous.query.trim().length > 0) !== (view.query.trim().length > 0);') &&
      /if \(changed \|\| searchChanged\) \{\s*\n\s*this\.navigatorSource\.reset\(view\.query\.trim\(\) \? view\.matches : view\.rows\);/.test(draw) &&
      (draw.match(/this\.navigatorSource\.reset\(/g) || []).length === 1,
      'drawNavigator 应在快照等价且搜索态未切换时跳过 reset（且仅保留 1 处受守卫 reset）');
    need('C', t.includes('LazyForEach(this.navigatorRows(), (row: DesktopFileNavigatorRow): void => {') &&
      t.includes('.cachedCount(8)'),
      'FilesPane 导航器 LazyForEach / cachedCount(8) 回退');
  }

  // ---- D. DesktopFileNavigator 防抖 / 行复用 / 去重 emit（F-01） ----
  {
    const t = src.navigator;
    need('D', t.includes('const NAVIGATOR_CHANGE_DEBOUNCE_MS: number = 60;'), '缺少目录变更防抖常量');
    need('D', /\{\s*\n\s*children: FileNode\[\];[\s\S]*?changeTimer: number;\s*\n\}/.test(t) &&
      t.includes("changeTimer: -1 };"), 'Directory 缺 changeTimer 字段或 expand 未初始化');
    const watch = slice(t, 'private watch(path: string, directory: Directory): void {', 'private collapse(');
    need('D', watch.includes('this.queueChange(path, directory);') &&
      !watch.includes('this.list(path, directory);'),
      'watch onItem 应走 queueChange 防抖而不是直接 list');
    need('D', t.includes('private queueChange(path: string, directory: Directory): void {') &&
      slice(t, 'private queueChange(', 'private watch(').includes('clearTimeout(directory.changeTimer)') &&
      slice(t, 'private queueChange(', 'private watch(').includes('NAVIGATOR_CHANGE_DEBOUNCE_MS'),
      'queueChange 缺按目录合并的 clearTimeout/setTimeout 防抖');
    const stop = slice(t, 'private stopWatches(): void {', 'private args(');
    need('D', stop.includes('if (directory.changeTimer >= 0) { clearTimeout(directory.changeTimer); directory.changeTimer = -1; }'),
      'stopWatches 未清理待触发的变更定时器');
    const collapse = slice(t, 'private collapse(path: string): void {', 'private async list(');
    need('D', collapse.includes('clearTimeout(directory.changeTimer)'), 'collapse 未清理待触发的变更定时器');
    const list = slice(t, 'private async list(path: string, directory: Directory): Promise<void> {', 'private rebuildRows(): void {');
    need('D', /directory\.loading = true;\s*\n(?:\s*\/\/[^\n]*\n)*\s*if \(directory\.children\.length === 0\) \{\s*\n\s*this\.rebuildRows\(\);\s*\n\s*this\.emit\(\);\s*\n\s*\}/.test(list),
      'list() 开始刷新时应有子项目录不重复 rebuild/emit');
    const emit = slice(t, 'private emit(): void {', 'refresh(): void {');
    need('D', emit.includes('const previous = this.view;') && emit.includes('previous.rows === current.rows') &&
      emit.includes('previous.matches === current.matches') && emit.includes('{ return; }'),
      'emit 缺内容等价短路（重复 emit 未跳过）');
    const rebuild = slice(t, 'private rebuildRows(): void {', 'private append(path: string, depth: number');
    need('D', rebuild.includes('this.rowReuse = reuse;') && rebuild.includes('if (!same) { this.state.rows = rows; }'),
      'rebuildRows 未按 path 复用行对象或未保持未变数组引用');
    const append = slice(t, 'private append(path: string, depth: number, rows: DesktopFileNavigatorRow[]): void {', 'private noteRow(');
    need('D', append.includes('const existing = this.rowReuse?.get(file.path);') && append.includes('reusable ? existing! :') &&
      append.includes('existing.spans === undefined'),
      'append 未复用未变行对象（引用复用被破坏）');
  }

  // ---- E. 本地化 LOC15-06 ----
  {
    let base = new Map();
    let en = new Map();
    try { base = parseStrings(src['string:base']); } catch (e) { bad('E', 'base desktop_files_r16.json 无法解析：' + e.message); }
    try { en = parseStrings(src['string:en']); } catch (e) { bad('E', 'en_US desktop_files_r16.json 无法解析：' + e.message); }
    for (const key of REQUIRED_KEYS) {
      need('E', (base.get(key) || '').length > 0, `base 缺 ${key} 或为空`);
      need('E', (en.get(key) || '').length > 0, `en_US 缺 ${key} 或为空`);
      need('E', !/[\u4e00-\u9fff]/.test(en.get(key) || ''), `en_US ${key} 含中文`);
    }
    const referenced = new Set();
    for (const key of ['logExport', 'retentions', 'reading', 'attachments']) {
      const re = /\$r\('app\.string\.(desktop_files_r16_[a-z0-9_]+)'/g;
      let m;
      while ((m = re.exec(src[key] || '')) !== null) referenced.add(m[1]);
      need('E', src[key].includes('AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY)') &&
        src[key].includes('context.resourceManager.getStringSync(key.id)'),
        `${TARGETS[key]} 缺 AppStorage/资源管理器读取（模型层本地化）`);
      for (const literal of OLD_CHINESE) {
        need('E', !src[key].includes(literal), `${TARGETS[key]} 仍残留硬编码中文：${literal}`);
      }
    }
    for (const name of referenced) {
      need('E', base.has(name) && en.has(name), `引用键 ${name} 未在 base/en_US 同时定义`);
    }
    const expected = new Set(REQUIRED_KEYS);
    need('E', [...referenced].sort().join(',') === [...expected].sort().join(','),
      `桌面文件本地化引用键不完整（实际 ${referenced.size}/${expected.size}）`);
  }

  // ---- F. WebPickerPanel 焦点环 ----
  {
    const t = src.webPicker;
    need('F', t.includes("import { desktopFocusBox } from '../desktop/DesktopFocus';"),
      'WebPickerPanel 未导入 desktopFocusBox');
    const row = slice(t, 'pickerRow(row: WebPickerRow, index: number) {', 'build() {');
    need('F', /\.enabled\(!row\.disabled\)\s*\n\s*\/\/[^\n]*\n\s*\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)\s*\n\s*\.onClick/.test(row),
      'WebPickerPanel 行按钮缺 focusBox/focusOnTouch(false)（R15 F5 同类）');
  }

  return problems;
}

const MUTANTS = [
  ['A', 'PDF 仅在重试时还焦点', (s) => ({ ...s, pdf: s.pdf.replace('        this.refocusPassword();\n', '        if (password.length > 0) { this.refocusPassword(); }\n') })],
  ['A', 'PDF refocus 丢掉重试', (s) => ({ ...s, pdf: s.pdf.replace('      if (!focused && remaining > 0) { this.refocusPassword(32, remaining - 1); }\n', '') })],
  ['A', 'PDF 密码框丢 defaultFocus', (s) => ({ ...s, pdf: s.pdf.replace('          .defaultFocus(true)\n', '') })],
  ['B', 'requestNavigatorFocus 退回吞错恒 true', (s) => ({ ...s, filesPane: s.filesPane.replace('      focus.requestFocus(id);\n      return true;\n    } catch (_) { return false; }', '      focus.requestFocus(id);\n      return true;\n    } catch (_) { return true; }') })],
  ['B', '键盘行焦点丢掉补发', (s) => ({ ...s, filesPane: s.filesPane.replace('      settle(2);\n', '') })],
  ['C', 'drawNavigator 无条件 reset', (s) => ({ ...s, filesPane: s.filesPane.replace('    const changed = !sameDesktopFileNavigatorView(previous, view);\n    const searchChanged = (previous.query.trim().length > 0) !== (view.query.trim().length > 0);\n    if (changed || searchChanged) {\n', '    {\n') })],
  ['C', '数据源差分退回全量 reload', (s) => ({ ...s, filesPane: s.filesPane.replace('    while (prefix < shared && previous[prefix] === rows[prefix]) { prefix++; }\n', '    prefix = 0;\n') })],
  ['D', 'watch 回调退回直接 list', (s) => ({ ...s, navigator: s.navigator.replace('this.queueChange(path, directory);', 'this.list(path, directory);') })],
  ['D', '停止 watch 不清理定时器', (s) => ({ ...s, navigator: s.navigator.replace('      if (directory.changeTimer >= 0) { clearTimeout(directory.changeTimer); directory.changeTimer = -1; }\n      directory.stop?.();\n      directory.stop = undefined;\n      directory.again = false;\n', '      directory.stop?.();\n      directory.stop = undefined;\n      directory.again = false;\n') })],
  ['D', 'emit 去掉等价短路', (s) => ({ ...s, navigator: s.navigator.replace('previous.open === current.open && previous.width === current.width && previous.rows === current.rows &&', 'previous.open === current.open && previous.width === current.width && previous.rows !== current.rows &&') })],
  ['D', '行对象不再复用', (s) => ({ ...s, navigator: s.navigator.replace('rows.push(reusable ? existing! : { path: file.path,', 'rows.push({ path: file.path,') })],
  ['E', '英文资源混入中文', (s) => ({ ...s, 'string:en': s['string:en'].replace('"value": "Image"', '"value": "图片"') })],
  ['E', '缺资源键', (s) => ({ ...s, 'string:base': s['string:base'].replace('"name": "desktop_files_r16_terminal_closed"', '"name": "desktop_files_r16_missing"') })],
  ['E', 'LogExport 退回硬编码中文', (s) => ({ ...s, logExport: s.logExport.replace('$r(\'app.string.desktop_files_r16_log_save_failed\')', '\'无法保存会话日志\'') })],
  ['E', 'SessionReading 丢资源读取', (s) => ({ ...s, reading: s.reading.replace('context.resourceManager.getStringSync(key.id)', 'key.id') })],
  ['F', 'WebPicker 行按钮丢焦点环', (s) => ({ ...s, webPicker: s.webPicker.replace('    .focusOnTouch(false).focusBox(desktopFocusBox())\n', '') })]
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
    console.log('✓ 第 16 轮文件/预览/附件/FileNavigator 修复门禁通过');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 门禁失败：${problems.length} 项`);
  return 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) { process.exit(main()); }