#!/usr/bin/env node
/**
 * R23-17 门禁：DesktopExternalDirectory 桌面模态的焦点/读屏隔离（P2）。
 *
 * 旧缺陷（R22 审计）：
 *   - 外部目录模态是唯一直挂 DesktopWorkspace 顶层 Stack 的桌面模态，打开时底层工作台
 *     既没有 enabled(false)/no-hide-descendants，也没有焦点陷阱；
 *   - 加载中的 ArkWeb 仍可被 Tab/读屏命中；
 *   - 关闭后焦点不回到打开它的入口按钮。
 *
 * 本门禁只读受检源码并断言 R23-17 修复契约；`--self-test` 逐条注入回归变异臂必须判红。
 * 不登记 gates.yml（由 lead 收口）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const EXTERNAL = 'entry/src/main/ets/desktop/DesktopExternalDirectory.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { workspace: read(WORKSPACE), external: read(EXTERNAL) };
}

export function judge(data) {
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const ext = String(data?.external ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const count = (text, needle) => text.split(needle).length - 1;
  const between = (text, start, end) => {
    const a = text.indexOf(start);
    if (a < 0) return '';
    const b = text.indexOf(end, a + start.length);
    return b < 0 ? '' : text.slice(a + start.length, b);
  };

  // ---------- A. Workspace：模态边界内的底层 enabled/a11y 隔离 ----------
  need('ISO', ws.includes("const EXTERNAL_DIRECTORY_TRIGGER_ID: string = 'desktopWorkspaceAddWorkspace';"),
    '缺少打开入口稳定 id 常量');
  need('ISO', /private externalDirectoryOpen\(\): boolean \{\n    return this\.externalDirectoryVisit > 0 && this\.externalDirectoryCurrent\(this\.externalDirectoryVisit\);\n  \}/.test(ws),
    '缺少 externalDirectoryOpen()（挂载与底层隔离必须共用同一判定）');
  const workbenchCall = ws.indexOf('this.WorkbenchContent()');
  const wrapperWindow = workbenchCall < 0 ? '' : ws.slice(Math.max(0, workbenchCall - 240), workbenchCall + 300);
  need('ISO', wrapperWindow.includes('Stack() {') && wrapperWindow.includes('.enabled(!this.externalDirectoryOpen())'),
    '底层工作台打开外部目录模态时未 enabled(false)（旧无隔离）');
  need('ISO', wrapperWindow.includes(".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')"),
    '底层工作台打开外部目录模态时未移出无障碍树（旧无隔离）');
  need('ISO', ws.includes('.enabled(!this.externalDirectoryOpen())') &&
    ws.includes(".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')"),
    '外部目录模态底层隔离链缺失');
  need('ISO', ws.includes(
    ".visibility(this.accountOnboarding.visible && !this.retainOnboardingPreview() ? Visibility.Hidden : Visibility.Visible)\n" +
    "      .enabled(!this.accountOnboarding.visible)\n" +
    "      .accessibilityLevel(this.accountOnboarding.visible ? 'no-hide-descendants' : 'auto')"),
    '账号引导既有隔离链被改动（不得影响其它对话框）');
  need('ISO', ws.includes('if (this.externalDirectoryOpen()) {\n        DesktopExternalDirectory('),
    '外部目录模态挂载条件未与 externalDirectoryOpen() 对齐');

  // ---------- B. Workspace：关闭后焦点归还入口按钮 ----------
  need('FOCUS', ws.includes('.id(EXTERNAL_DIRECTORY_TRIGGER_ID).onClick(action)'),
    '打开外部目录的加号入口按钮缺稳定 id（旧无还焦目标）');
  need('FOCUS', /private openExternalDirectory\(\): void \{\n    if \(!this\.externalDirectoryAvailable\(\) \|\| !this\.readingFocused\) \{ return; \}\n    this\.externalDirectoryReturnFocus = EXTERNAL_DIRECTORY_TRIGGER_ID;\n    this\.externalDirectoryVisit = \+\+this\.externalDirectorySerial;\n  \}/.test(ws),
    'openExternalDirectory() 未记录还焦目标或打开守卫回退');
  need('FOCUS', ws.includes('this.openExternalDirectory();'),
    '外部目录入口未调用 openExternalDirectory()');
  need('FOCUS', /private closeExternalDirectory\(\): void \{\n    if \(this\.externalDirectoryVisit > 0\) \{\n      this\.externalDirectoryVisit = 0;\n      this\.restoreExternalDirectoryFocus\(\);\n(?:      \/\/ R40-1：[^\n]*\n      this\.prewarmTimingLog\('prewarm\.opportunity', 'reason=external-dir-closed'\);\n      this\.scheduleSettingsOverlayPrewarm\(\);\n)?    \}\n  \}/.test(ws),
    'closeExternalDirectory() 关闭后未归还焦点（旧无还焦）');
  need('FOCUS', ws.includes('private restoreExternalDirectoryFocus(): void {') &&
    ws.includes('this.getUIContext().getFocusController().requestFocus(target);'),
    '还焦未显式 requestFocus 到原入口');
  need('FOCUS', ws.includes('!this.pageActive || !this.pageVisible || !this.readingFocused || this.externalDirectoryVisit > 0'),
    '还焦缺少页面活动/窗口焦点/模态已关守卫');
  need('FOCUS', ws.includes('clearTimeout(this.externalDirectoryFocusTimer);') &&
    ws.includes('this.externalDirectoryFocusTimer = -1;'),
    '还焦定时器未清理');
  need('FOCUS', ws.includes('private restoreExternalDirectoryFocus(): void {') &&
    ws.includes('setTimeout((): void => {\n      this.externalDirectoryFocusTimer = -1;'),
    '还焦未延后到模态卸载/底层恢复交互之后');

  // ---------- C. DesktopExternalDirectory：模态焦点进入/循环/加载期不可聚焦 ----------
  need('MODAL', ext.includes("import { KeyCode } from '@kit.InputKit';"),
    '模态缺 KeyCode 导入（无法截获 Tab）');
  need('MODAL', ext.includes("const EXTERNAL_DIRECTORY_CLOSE_ID: string = 'desktopExternalDirectoryClose';") &&
    ext.includes("const EXTERNAL_DIRECTORY_PAGE_ID: string = 'desktopExternalDirectoryPage';"),
    '缺关闭钮/页面稳定焦点 id 常量');
  need('MODAL', /Button\(\$r\('app\.string\.desktop_common_close'\)\)\.key\('desktopExternalDirectoryClose'\)\n\s*\.defaultFocus\(true\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.id\(EXTERNAL_DIRECTORY_CLOSE_ID\)/.test(ext),
    '关闭钮缺默认焦点/焦点环/稳定 id');
  need('MODAL', ext.includes('.onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID; })'),
    '关闭钮未同步当前焦点标记');
  need('MODAL', ext.includes('.onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_PAGE_ID; })'),
    '外部页面未同步当前焦点标记');
  need('MODAL', count(ext, '.onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))') >= 2,
    '关闭钮与页面容器未挂 Tab 焦点陷阱');
  need('MODAL', ext.includes('.focusable(this.ready)'),
    '加载中的 Web 仍可聚焦（旧 Web 可聚焦；必须 focusable(this.ready)）');
  need('MODAL', !ext.includes('.focusable(true)'),
    'Web/模态内出现硬编码 focusable(true)，加载期会暴露 Tab');
  need('MODAL', ext.includes('.hitTestBehavior(this.ready ? HitTestMode.Default : HitTestMode.None)'),
    '加载中 Web 命中阻断回退');
  need('MODAL', ext.includes(".accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants')"),
    '加载中 Web 仍暴露读屏（旧读屏泄漏）');
  need('MODAL', /aboutToAppear\(\): void \{[\s\S]{0,320}?requestFocus\(EXTERNAL_DIRECTORY_CLOSE_ID\)/.test(ext),
    '打开后未显式把焦点送入模态关闭钮');
  const tabBody = between(ext, 'private externalDirectoryTabKey(event: KeyEvent): boolean {', '\n  private fail(): void {');
  need('MODAL', tabBody.includes('event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_TAB'),
    'Tab 陷阱未限定 KeyType.Down + KEYCODE_TAB');
  need('MODAL', tabBody.includes('this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :') &&
    tabBody.includes('[EXTERNAL_DIRECTORY_CLOSE_ID];'),
    'Tab 循环未按 ready 收敛候选（加载期不得含 Web）');
  need('MODAL', tabBody.includes("event.getModifierKeyState?.(['Shift']) === true"),
    'Tab 循环未处理 Shift+Tab');
  need('MODAL', tabBody.includes('this.getUIContext().getFocusController().requestFocus(ids[next]);') &&
    tabBody.includes('event.stopPropagation();') && tabBody.includes('return true;'),
    'Tab 陷阱未请求下一焦点/未消费事件（焦点可逃逸到底层）');
  need('BEHAVIOR', ext.includes('.onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n' +
    '        this.stop(); this.close(this.visit);\n      }))'),
    '模态根 Escape 关闭行为丢失');

  // ---------- D. 既有外部目录加载/失败/选择行为保留 ----------
  need('BEHAVIOR', ext.includes("this.page.loadUrl(AppStorage.get<string>('dshHostLaunchUrl') ?? '');") &&
    ext.includes('externalDirectoryOrigin(this.origin) !== this.origin'),
    '外部目录加载/来源校验回退');
  need('BEHAVIOR', ext.includes('response.setResponseCode(403)') &&
    ext.includes('this.timer = setTimeout((): void => { this.poll(); }, 120);') &&
    ext.includes("if (state === 'closed') { this.stop(); this.close(this.visit); return; }"),
    '外部目录拦截/轮询/关闭回调回退');
  need('BEHAVIOR', ext.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    ext.includes('.hitTestBehavior(HitTestMode.Default)'),
    '模态 DIALOG 角色/命中阻断回退');

  return fails;
}

function replaceOnce(text, search, replacement) {
  if (!text.includes(search)) return text;
  return text.replace(search, replacement);
}

function selfTest(data) {
  const arms = [
    {
      name: '旧无底层隔离：WorkbenchContent 包裹层去掉 enabled(false)',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '.enabled(!this.externalDirectoryOpen())', '.enabled(true)') }),
    },
    {
      name: '旧无底层读屏隔离：包裹层 accessibilityLevel 回 auto',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, ".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')", ".accessibilityLevel('auto')") }),
    },
    {
      name: '旧挂载条件硬编码：模态挂载不走 externalDirectoryOpen()',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, 'if (this.externalDirectoryOpen()) {\n        DesktopExternalDirectory(', 'if (this.externalDirectoryVisit > 0 && this.externalDirectoryCurrent(this.externalDirectoryVisit)) {\n        DesktopExternalDirectory(') }),
    },
    {
      name: '破坏账号引导既有隔离链（影响其它对话框）',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, ".enabled(!this.accountOnboarding.visible)\n      .accessibilityLevel(this.accountOnboarding.visible ? 'no-hide-descendants' : 'auto')", ".enabled(true)\n      .accessibilityLevel('auto')") }),
    },
    {
      name: '旧无还焦：closeExternalDirectory 去掉 restoreExternalDirectoryFocus',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '      this.restoreExternalDirectoryFocus();\n', '') }),
    },
    {
      name: '旧无还焦目标：openExternalDirectory 不记录入口 id',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '    this.externalDirectoryReturnFocus = EXTERNAL_DIRECTORY_TRIGGER_ID;\n', '') }),
    },
    {
      name: '旧无入口 id：加号按钮去掉稳定 id',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '.id(EXTERNAL_DIRECTORY_TRIGGER_ID).onClick(action)', '.onClick(action)') }),
    },
    {
      name: '还焦无守卫：关闭后无条件抢焦点',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '!this.pageActive || !this.pageVisible || !this.readingFocused || this.externalDirectoryVisit > 0', 'false') }),
    },
    {
      name: '还焦定时器不清理',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: d.workspace.split('clearTimeout(this.externalDirectoryFocusTimer);').join('') }),
    },
    {
      name: '旧 Web 可聚焦：focusable(this.ready) 改为 focusable(true)',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, '.focusable(this.ready)', '.focusable(true)') }),
    },
    {
      name: '旧加载期读屏暴露：accessibilityLevel 回 auto',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, ".accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants')", ".accessibilityLevel('auto')") }),
    },
    {
      name: '旧无 Tab 陷阱：去掉关闭钮与容器 onKeyEvent',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: d.external.split('.onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))').join('') }),
    },
    {
      name: '加载期即把 Web 纳入 Tab 循环',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :\n      [EXTERNAL_DIRECTORY_CLOSE_ID];', '[EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID];') }),
    },
    {
      name: 'Tab 陷阱不移动焦点（requestFocus 丢失）',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'this.getUIContext().getFocusController().requestFocus(ids[next]);', '') }),
    },
    {
      name: '打开后不把焦点送入模态',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID);', 'requestFocus(EXTERNAL_DIRECTORY_PAGE_ID);') }),
    },
    {
      name: '旧 Escape 关闭丢失',
      expect: /\[BEHAVIOR\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, "      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n        this.stop(); this.close(this.visit);\n      }))\n", '') }),
    },
    {
      name: '旧 DIALOG 角色丢失',
      expect: /\[BEHAVIOR\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, '      .accessibilityRole(AccessibilityRoleType.DIALOG)\n', '') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.workspace !== data.workspace || mutated.external !== data.external;
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  if (process.argv.includes('--self-test')) {
    process.exitCode = selfTest(data);
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL external-directory-modal-r23：${fails.length} 处`);
      process.exitCode = 1;
    } else {
      console.log('PASS R23-17 外部目录模态焦点/读屏隔离（底层 enabled/no-hide-descendants、模态焦点循环/Escape、加载期 Web 不可聚焦、关闭还焦入口）');
    }
  }
}