#!/usr/bin/env node
/**
 * R24-4 门禁：entry / tablet 回退目录弹层 + 三壳 CloudSync 模态焦点/读屏隔离。
 *
 * 钉住的修复（R23 keyboard-focus audit #5 / #6）：
 *   #5 entry / tablet 的 WorkspaceBrowserOverlay：
 *      - 目录行由不可聚焦 Row.onClick 改为可聚焦 Button（role/text/id/onFocus）；
 *      - 弹层根具备 DIALOG 语义、焦点入口（id/onFocus）、键盘循环与 Escape；
 *      - 打开后焦点移入标题、关闭后还焦 Web 壳；
 *      - 底层 Web / 启动页 / ERROR / 顶栏 / 返回胶囊在模态打开时禁焦并移出读屏树。
 *   #6 CloudSyncSettings（platform 组件）+ entry/tablet 壳：
 *      - 组件根具备 DIALOG 语义、focusable/defaultFocus、Tab 循环、Escape 返回；
 *      - 返回/登录/登出/开关/上传/拉取/插件/检查/安装/复选框均有焦点锚点；
 *      - entry/tablet 打开时隔离底层，关闭时还焦 Web 壳。
 *   保留行为：目录选择/回传/新建/取消/错误、R21-1 entry 本地化、既有 AR-14 读屏语义。
 *
 * 用法：
 *   node tools/check-entry-tablet-modals-r24.mjs
 *   node tools/check-entry-tablet-modals-r24.mjs --self-test
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const FILES = {
  entry: 'entry/src/main/ets/pages/WebApp.ets',
  tablet: 'tablet/src/main/ets/pages/WebApp.ets',
  about: 'entry/src/main/ets/view/AboutPanel.ets',
  cloud: 'platform/src/main/ets/view/CloudSyncSettings.ets',
}

function load() {
  return {
    entry: readFileSync(resolve(ROOT, FILES.entry), 'utf8'),
    tablet: readFileSync(resolve(ROOT, FILES.tablet), 'utf8'),
    about: readFileSync(resolve(ROOT, FILES.about), 'utf8'),
    cloud: readFileSync(resolve(ROOT, FILES.cloud), 'utf8'),
  }
}

function sliceBetween(text, from, to) {
  const a = text.indexOf(from)
  if (a < 0) return ''
  const b = text.indexOf(to, a + from.length)
  return text.slice(a, b < 0 ? text.length : b)
}

function extractMethod(src, name) {
  const re = new RegExp('\\n  (?:private )?(?:async )?' + name + '\\([^\\n]*\\)[^{\\n]*\\{')
  const m = re.exec(src)
  if (!m) return ''
  const start = m.index + 1
  let depth = 0
  let quote = null
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (quote) {
      if (c === '\\') { i++; continue }
      if (c === quote) quote = null
      continue
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); i = nl < 0 ? src.length : nl; continue }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1) }
  }
  return ''
}

function overlayRegion(src) {
  const at = src.indexOf('WorkspaceBrowserOverlay() {')
  if (at < 0) return ''
  const end = src.indexOf('  private async runScanQr', at)
  return src.slice(at, end < 0 ? src.length : end)
}

function judgeShell(tag, src, fails) {
  const need = (name, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`) }
  const overlay = overlayRegion(src)

  need('overlay', overlay.length > 0, '找不到 WorkspaceBrowserOverlay 区域')
  if (overlay.length === 0) return

  /* ---------- #5 弹层模态语义 / 焦点入口 ---------- */
  need('modal', /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)/.test(overlay), '弹层根缺 DIALOG 语义')
  need('modal', /\.hitTestBehavior\(HitTestMode\.Default\)/.test(overlay), '弹层根未拦截触控穿透')
  need('modal', /\.focusable\(true\)/.test(overlay) && /\.defaultFocus\(true\)/.test(overlay),
    '弹层根缺焦点入口（focusable/defaultFocus）')
  need('modal', /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.handleWorkspaceBrowserKey\(event\)\)/.test(overlay),
    '弹层根未接键盘处理（Tab 循环 / Escape）')
  need('modal', /\.accessibilityText\(/.test(overlay), '弹层根缺可读名称')
  need('title', /\.id\('workspaceBrowserTitle'\)/.test(overlay), '标题缺焦点锚点 id')
  need('title', /\.accessibilityRole\(AccessibilityRoleType\.TEXT\)/.test(overlay), '标题缺可读 role')

  /* ---------- #5 目录行可聚焦 + 可读 ---------- */
  const dirAt = overlay.indexOf('ForEach(this.workspaceBrowserDirs, (name: string, index: number) => {')
  need('dirs', dirAt >= 0, '目录列表 ForEach 缺 index 参数')
  const dirRegion = dirAt >= 0 ? overlay.slice(dirAt, overlay.indexOf('}, (name: string) => name)', dirAt)) : ''
  need('dirs', dirRegion.includes('Button() {'), '目录行仍不是 Button（旧 Row.onClick 不可聚焦）')
  need('dirs', /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)/.test(dirRegion), '目录行缺 BUTTON role')
  need('dirs', /\.accessibilityText\(name\)/.test(dirRegion), '目录行缺可读目录名')
  need('dirs', /\.id\('workspaceBrowserDir-' \+ index\)/.test(dirRegion), '目录行缺焦点 id')
  need('dirs', /\.focusable\(true\)/.test(dirRegion), '目录行不可聚焦')
  need('dirs', /\.onFocus\(\(\) => \{\s*this\.workspaceBrowserFocusKey = 'workspaceBrowserDir-' \+ index;/.test(dirRegion),
    '目录行未跟踪焦点')
  need('dirs', /\.onClick\(\(\) => \{\s*this\.workspaceBrowserEnter\(name\);/.test(dirRegion), '目录行点击进入子目录行为丢失')

  /* ---------- #5 其他控件焦点锚点 ---------- */
  for (const [id, label] of [
    ['workspaceBrowserRoot-', '根切换'],
    ['workspaceBrowserUp', '上一级'],
    ['workspaceBrowserNewFolder', '新建目录'],
    ['workspaceBrowserCancel', '取消'],
    ['workspaceBrowserConfirm', '确认'],
  ]) {
    need('controls', overlay.includes(`.id('${id}'`), `${label}按钮缺焦点 id（${id}）`)
  }
  const focusHooks = overlay.match(/\.onFocus\(\(\) => \{/g) || []
  need('controls', focusHooks.length >= 7, `弹层焦点跟踪回调不足（${focusHooks.length} < 7）`)

  /* ---------- #5 键盘循环 / Escape / 焦点进入 / 关闭还焦 ---------- */
  const idsFn = extractMethod(src, 'workspaceBrowserFocusIds')
  need('keys', idsFn.length > 0, '缺少 workspaceBrowserFocusIds()')
  for (const key of ["'workspaceBrowserTitle'", 'workspaceBrowserRoot-', 'workspaceBrowserDir-',
    "'workspaceBrowserUp'", "'workspaceBrowserNewFolder'", "'workspaceBrowserCancel'", "'workspaceBrowserConfirm'"]) {
    need('keys', idsFn.includes(key), `焦点循环 id 列表缺 ${key}`)
  }
  const keyFn = extractMethod(src, 'handleWorkspaceBrowserKey')
  need('keys', keyFn.length > 0, '缺少 handleWorkspaceBrowserKey()')
  need('keys', /KeyCode\.KEYCODE_ESCAPE/.test(keyFn) && /this\.closeWorkspaceBrowser\(\{ path: null, error: '' \}\)/.test(keyFn),
    'Escape 未按取消语义关闭弹层')
  need('keys', /KeyCode\.KEYCODE_TAB/.test(keyFn) && /getModifierKeyState\?\.\(\['Shift'\]\)/.test(keyFn)
    && /requestFocus\(ids\[next\]\)/.test(keyFn) && /stopPropagation\(\)/.test(keyFn),
    'Tab / Shift+Tab 未在弹层内循环拦截')

  const openFn = extractMethod(src, 'requestWorkspaceBrowser')
  need('focus', /this\.workspaceBrowserFocusKey = 'workspaceBrowserTitle'/.test(openFn), '打开弹层未复位焦点跟踪')
  need('focus', /requestFocus\('workspaceBrowserTitle'\)/.test(openFn), '打开弹层未把焦点移入标题')

  const closeFn = extractMethod(src, 'closeWorkspaceBrowser')
  need('focus', /this\.workspaceBrowserFocusKey = 'workspaceBrowserTitle'/.test(closeFn), '关闭弹层未复位焦点跟踪')
  need('focus', /path === null \? 'diag-workspace-browser-cancel' : 'diag-workspace-browser-choice'/.test(closeFn)
    && /resolve\(result\)/.test(closeFn), '关闭弹层的结果回传/诊断行为被改动')
  need('focus', /this\.restoreShellFocus\(\)/.test(closeFn), '关闭弹层后未还焦')

  const restoreFn = extractMethod(src, 'restoreShellFocus')
  need('focus', restoreFn.length > 0, '缺少 restoreShellFocus()')
  need('focus', restoreFn.includes('if (this.nativeModalOpen())'), '还焦未守卫其它原生模态')
  need('focus', /requestFocus\('dshm-web-view'\)/.test(restoreFn), '还焦目标不是 Web 壳（dshm-web-view）')

  const modalFn = extractMethod(src, 'nativeModalOpen')
  need('isolate', modalFn.includes('return this.workspaceBrowserOpen || this.cloudSyncOpen || this.aboutOpen;'),
    'nativeModalOpen() 必须覆盖目录、云同步与关于')
  const consume = extractMethod(src, 'consumeNativeOverlayBack')
  need('about', consume.includes('this.aboutOpen') && consume.includes('this.closeProjectAbout();'),
    '关于关闭未接入模态返回')
  for (const method of ['onBackPress', 'onBackTickRequest', 'requestWebRootBack']) {
    const fn = extractMethod(src, method)
    need('about', fn.includes('this.consumeNativeOverlayBack()'),
      method + ' 未优先关闭关于面板')
  }
  const close = extractMethod(src, 'closeProjectAbout')
  need('about', close.includes('this.aboutOpen = false;') && (tag === 'entry' ?
    close.includes('this.restoreShellFocus();') :
    src.includes('onDisappear: (): void => { this.aboutOpen = false; this.restoreShellFocus(); }')), '关于关闭未还焦')

  /* ---------- #5 底层隔离：Web / 启动页 / ERROR / 顶栏 ---------- */
  need('isolate', /\.id\('dshm-web-view'\)[\s\S]{0,500}?\.enabled\(!this\.nativeModalOpen\(\)\)[\s\S]{0,200}?\.focusable\(!this\.nativeModalOpen\(\)\)[\s\S]{0,200}?\.accessibilityLevel\(this\.nativeModalOpen\(\) \? 'no-hide-descendants' : 'auto'\)/.test(src),
    '底层 Web 未在模态打开时禁交互/禁焦/移出读屏树')
  need('isolate', /\.id\('dshm-startup-progress'\)[\s\S]{0,200}?\.enabled\(!this\.nativeModalOpen\(\)\)[\s\S]{0,120}?\.accessibilityLevel\(this\.nativeModalOpen\(\) \? 'no-hide-descendants' : 'auto'\)/.test(src),
    '启动页未在模态打开时移出读屏/禁交互')
  const errorRegion = sliceBetween(src, 'if (this.phase === WebPhase.ERROR) {', 'if (this.workspaceBrowserOpen) {')
  need('isolate', errorRegion.length > 0, '找不到 ERROR 覆盖层区域')
  need('isolate', (errorRegion.match(/\.enabled\(!this\.nativeModalOpen\(\)\)/g) || []).length >= 2
    && (errorRegion.match(/\.focusable\(!this\.nativeModalOpen\(\)\)/g) || []).length >= 1
    && /\.accessibilityLevel\(this\.nativeModalOpen\(\) \? 'no-hide-descendants' : 'auto'\)/.test(errorRegion),
    'ERROR 层/重试按钮未在模态打开时隔离')
  // 主线已把标题栏移到 Web；同一 Web 节点的焦点和读屏隔离也覆盖标题。
  need('isolate', !src.includes('this.TopBar()') && src.includes('script: WEB_TITLE_SURFACE_JS'),
    '旧顶栏回流或 Web 标题垫片未注入')
  if (tag === 'entry') {
    const capsule = sliceBetween(src, 'if (this.webCameFromNative) {', '// 错误覆盖层')
    need('isolate', capsule.length > 0 && /\.enabled\(!this\.nativeModalOpen\(\)\)/.test(capsule)
      && /\.accessibilityLevel\(this\.nativeModalOpen\(\) \? 'no-hide-descendants' : 'auto'\)/.test(capsule),
      '返回原生工作台胶囊未在模态打开时隔离')
  }

  /* ---------- #6 CloudSync 壳侧：底层隔离 + 打开聚焦 + 关闭还焦 ---------- */
  need('cloud-shell', /@State @Watch\('onCloudSyncOpenChanged'\) cloudSyncOpen: boolean = false;/.test(src),
    'cloudSyncOpen 未监听打开以移入焦点')
  const cloudWatch = extractMethod(src, 'onCloudSyncOpenChanged')
  need('cloud-shell', cloudWatch.length > 0 && /requestFocus\('cloudSyncBack'\)/.test(cloudWatch),
    '云同步浮层打开后未把焦点移入返回钮')
  const cloudMountAt = src.lastIndexOf('if (this.cloudSyncOpen) {')
  const cloudMount = cloudMountAt >= 0 ? src.slice(cloudMountAt, cloudMountAt + 600) : ''
  need('cloud-shell', cloudMount.includes('CloudSyncSettings({'), '找不到 CloudSyncSettings 挂载')
  need('cloud-shell', /this\.cloudSyncOpen = false;[\s\S]{0,160}this\.cloudSyncAutoLogin = false;[\s\S]{0,160}this\.restoreShellFocus\(\);/.test(cloudMount),
    '云同步浮层关闭后未还焦 Web 壳')

  /* ---------- 保留行为 / 本地化 / 视觉 ---------- */
  for (const fn of ['workspaceBrowserList', 'workspaceBrowserSwitchRoot', 'workspaceBrowserEnter',
    'workspaceBrowserUp', 'workspaceBrowserCreate']) {
    need('keep', extractMethod(src, fn).length > 0, `目录选择/新建行为方法丢失：${fn}`)
  }
  if (tag === 'entry') {
    for (const key of ['desktop_webapp_pick_workspace', 'desktop_webapp_api_no_folder_picker',
      'desktop_webapp_no_subfolders', 'desktop_webapp_up_one_level', 'desktop_webapp_new_folder',
      'desktop_webapp_use_this_folder', 'desktop_common_cancel']) {
      need('l10n', overlay.includes(`app.string.${key}`), `entry 弹层本地化键丢失：${key}`)
    }
  } else {
    for (const text of ['选择工作区', '上一级', '新建目录', '取消', '就选这个目录']) {
      need('keep', overlay.includes(text), `tablet 弹层既有文案丢失：${text}`)
    }
  }
  need('keep', overlay.includes('workspaceBrowserNote'), '弹层错误/提示显示丢失')
  need('keep', overlay.includes("closeWorkspaceBrowser({ path: this.workspaceBrowserPath, error: '' })"),
    '确认选择回传路径行为丢失')
}

function judgeCloud(src, fails) {
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`) }
  const build = sliceBetween(src, '  build() {', '  private panelHeight()')
  need('cloud-modal', build.length > 0, '找不到 CloudSyncSettings build()')
  need('cloud-modal', /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)/.test(build), '面板根缺 DIALOG 语义')
  need('cloud-modal', /\.accessibilityText\(\$r\('app\.string\.platform_sync_title'\)\)/.test(build), '面板根缺可读标题')
  need('cloud-modal', /\.hitTestBehavior\(HitTestMode\.Default\)/.test(build), '面板根未拦截触控穿透')
  need('cloud-modal', /\.focusable\(true\)/.test(build) && /\.defaultFocus\(true\)/.test(build), '面板根缺焦点入口')
  need('cloud-modal', /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.handleCloudSyncKey\(event\)\)/.test(build),
    '面板根未接键盘处理')

  const keyFn = extractMethod(src, 'handleCloudSyncKey')
  need('cloud-keys', keyFn.length > 0, '缺少 handleCloudSyncKey()')
  need('cloud-keys', /KeyCode\.KEYCODE_ESCAPE/.test(keyFn) && /this\.goBack\(\)/.test(keyFn), 'Escape 未返回关闭')
  need('cloud-keys', /KeyCode\.KEYCODE_TAB/.test(keyFn) && /getModifierKeyState\?\.\(\['Shift'\]\)/.test(keyFn)
    && /requestFocus\(ids\[next\]\)/.test(keyFn) && /stopPropagation\(\)/.test(keyFn), 'Tab/Shift+Tab 未在面板内循环')
  const idsFn = extractMethod(src, 'cloudSyncFocusIds')
  need('cloud-keys', idsFn.length > 0, '缺少 cloudSyncFocusIds()')
  for (const id of ["'cloudSyncBack'", "'cloudSyncLogin'", "'cloudSyncSignOut'", "'cloudSyncToggle'",
    "'cloudSyncUpload'", "'cloudSyncPull'", "'cloudSyncPluginToggle'", "'cloudSyncCheck'",
    'cloudSyncPlugin-${i}', "'cloudSyncInstall'"]) {
    need('cloud-keys', idsFn.includes(id), `焦点循环缺控件 ${id}`)
  }
  for (const id of ['cloudSyncBack', 'cloudSyncLogin', 'cloudSyncSignOut', 'cloudSyncToggle',
    'cloudSyncUpload', 'cloudSyncPull', 'cloudSyncPluginToggle', 'cloudSyncCheck',
    'cloudSyncPlugin-', 'cloudSyncInstall']) {
    need('cloud-anchors', src.includes(`.id('${id}`), `控件缺焦点 id：${id}`)
  }
  need('cloud-anchors', (src.match(/\.onFocus\(/g) || []).length >= 8, '控件焦点跟踪回调不足')

  /* 既有 AR-14 / AR-15 读屏语义不回退（开关/复选框已统一为 API 26 沉浸光感控件） */
  need('cloud-keep', /\.accessibilityLevel\('no'\)/.test(src), '遮罩未移出无障碍焦点树')
  need('cloud-keep', /@State @Watch\('onNoticeChanged'\) private noticeSeq: number = 0/.test(src), '提示播报序号丢失')
  need('cloud-keep', /announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(src), '播报语气丢失')
  need('cloud-keep', /import \{ ImmersiveCheckbox, ImmersiveSwitch \} from '\.\.\/ui\/ImmersiveControls'/.test(src),
    '云同步开关/复选框未走沉浸光感控件')
  need('cloud-keep', /ImmersiveSwitch\(\{\s*isOn: this\.engineState\.enabled,\s*isEnabled: !this\.busy,\s*onChange: \(on: boolean\): void => \{\s*this\.toggleSync\(on\);/.test(src)
    && /\.accessibilityText\(this\.syncA11yEnable\)/.test(src), '开启云同步开关或可读名丢失')
  need('cloud-keep', /ImmersiveSwitch\(\{\s*isOn: this\.pluginSyncOn,\s*isEnabled: !this\.busy && this\.engineState\.pluginCount > 0,\s*onChange: \(on: boolean\): void => \{\s*this\.pluginSyncOn = on;/.test(src)
    && /\.accessibilityText\(this\.syncA11yPlugins\)/.test(src), '同步已装插件开关或可读名丢失')
  need('cloud-keep', /ImmersiveCheckbox\(\{\s*checked: this\.pluginPicked\.has\(p\.name\),\s*onChange: \(checked: boolean\): void => \{/.test(src)
    && /\.accessibilityText\(p\.name\)/.test(src), '插件复选框或可读名丢失')
  need('cloud-keep', /private confirmSignIn\(\): void \{[\s\S]{0,600}?showAlertDialog/.test(src), '登录确认框丢失')
}

function evaluate(sources) {
  const fails = []
  judgeShell('entry', sources.entry, fails)
  judgeShell('tablet', sources.tablet, fails)
  judgeCloud(sources.cloud, fails)
  const modal = sources.about.slice(sources.about.indexOf('if (this.embedded) {'))
  for (const marker of ['.defaultFocus(true)', 'AccessibilityRoleType.DIALOG', 'KeyCode.KEYCODE_ESCAPE',
    'event.stopPropagation()', '.hitTestBehavior(HitTestMode.Default)']) {
    if (!modal.includes(marker)) fails.push('[about] 缺少 ' + marker)
  }
  return fails
}

function replaceOnce(src, from, to, label) {
  if (!src.includes(from)) throw new Error(`自检夹具失效：${label}`)
  return src.replace(from, to)
}

function mutateMethod(src, name, edit, label) {
  const body = extractMethod(src, name)
  if (body.length === 0) throw new Error(`自检夹具失效：找不到方法 ${name}（${label}）`)
  const next = edit(body)
  if (next === body) throw new Error(`自检夹具失效：方法 ${name} 未变化（${label}）`)
  return src.replace(body, next)
}

function selfTest(base) {
  const baseFails = evaluate(base)
  if (baseFails.length > 0) {
    console.error('自检前置失败：当前源码本就判红，无法区分变异臂：\n' + baseFails.map((x) => '  ' + x).join('\n'))
    return 3
  }
  const arms = []
  const arm = (name, edit) => {
    const copy = { ...base }
    try {
      edit(copy)
    } catch (e) {
      arms.push({ name, red: false, error: String(e.message || e) })
      return
    }
    const fails = evaluate(copy)
    arms.push({ name, red: fails.length > 0, fails })
  }

  /* 旧 Row 非聚焦（entry / tablet） */
  arm('旧 entry Row 目录行非聚焦', (s) => {
    s.entry = replaceOnce(s.entry,
      '              Button() {\n                Row({ space: Sp.S }) {',
      '              Row({ space: Sp.S }) {', 'entry 目录 Button')
  })
  arm('旧 tablet Row 目录行非聚焦', (s) => {
    s.tablet = replaceOnce(s.tablet,
      '              Button() {\n                Row({ space: Sp.S }) {',
      '              Row({ space: Sp.S }) {', 'tablet 目录 Button')
  })
  arm('旧 entry 目录行缺读屏/焦点属性', (s) => {
    s.entry = replaceOnce(s.entry, "              .accessibilityText(name)\n", '', 'entry 目录 accessibilityText')
  })

  /* 旧无模态语义 */
  arm('旧 entry 弹层无 DIALOG', (s) => {
    s.entry = replaceOnce(s.entry,
      "    .accessibilityRole(AccessibilityRoleType.DIALOG)\n    .accessibilityText($r('app.string.desktop_webapp_pick_workspace'))\n  }",
      '  }', 'entry 弹层 DIALOG')
  })
  arm('旧 tablet 弹层无键盘陷阱', (s) => {
    s.tablet = replaceOnce(s.tablet,
      '    .onKeyEvent((event: KeyEvent): boolean => this.handleWorkspaceBrowserKey(event))\n',
      '', 'tablet 弹层 onKeyEvent')
  })
  arm('旧 entry 弹层无 Escape 分支', (s) => {
    s.entry = mutateMethod(s.entry, 'handleWorkspaceBrowserKey',
      (b) => b.replace('if (key === KeyCode.KEYCODE_ESCAPE) {', 'if (false) {'), 'entry Escape')
  })
  arm('旧 tablet 弹层关闭不还焦', (s) => {
    s.tablet = mutateMethod(s.tablet, 'closeWorkspaceBrowser',
      (b) => b.replace('    this.restoreShellFocus();\n', ''), 'tablet close restore')
  })
  arm('旧 entry 弹层打开不聚焦标题', (s) => {
    s.entry = mutateMethod(s.entry, 'requestWorkspaceBrowser',
      (b) => b.replace("requestFocus('workspaceBrowserTitle')", "requestFocus('other')"), 'entry open focus')
  })

  /* 旧底层可聚焦 / 可读 */
  arm('旧 entry 底层 Web 可聚焦', (s) => {
    s.entry = replaceOnce(s.entry,
      "          .enabled(!this.nativeModalOpen())\n          .focusable(!this.nativeModalOpen())\n          .accessibilityLevel(this.nativeModalOpen() ? 'no-hide-descendants' : 'auto')\n          .onTouch",
      "          .accessibilityLevel(this.nativeModalOpen() ? 'no-hide-descendants' : 'auto')\n          .onTouch",
      'entry Web isolation')
  })
  arm('旧 tablet 底层 Web 可读', (s) => {
    s.tablet = replaceOnce(s.tablet,
      "          .accessibilityLevel(this.nativeModalOpen() ? 'no-hide-descendants' : 'auto')\n          .attributeModifier(WEB_CONTEXT_MENU_COMPAT)",
      '          .attributeModifier(WEB_CONTEXT_MENU_COMPAT)', 'tablet Web isolation')
  })
  arm('旧 entry 顶栏回流', (s) => { s.entry += '\nthis.TopBar()' })
  arm('tablet 丢失标题注入', (s) => {
    s.tablet = replaceOnce(s.tablet, 'script: WEB_TITLE_SURFACE_JS', 'script: missing', 'tablet title')
  })
  arm('关于面板没隔离', (s) => {
    s.entry = replaceOnce(s.entry, ' || this.aboutOpen;', ';', 'entry about isolation')
  })
  arm('弹层拦截子控件点击', (s) => {
    s.tablet = s.tablet.replaceAll('HitTestMode.Default', 'HitTestMode.Block')
  })
  arm('关于面板无法 Escape 关闭', (s) => { s.about = s.about.replace('KeyCode.KEYCODE_ESCAPE', '0') })

  /* 旧 CloudSync 无隔离 / 无循环 / 关闭不还焦 */
  arm('旧 CloudSync 根无 DIALOG/焦点', (s) => {
    s.cloud = replaceOnce(s.cloud,
      "    .hitTestBehavior(HitTestMode.Default)\n    .focusable(true)\n    .defaultFocus(true)\n    .onKeyEvent((event: KeyEvent): boolean => this.handleCloudSyncKey(event))\n    .accessibilityRole(AccessibilityRoleType.DIALOG)\n    .accessibilityText($r('app.string.platform_sync_title'))\n  }",
      '  }', 'CloudSync root modal')
  })
  arm('旧 CloudSync 无 Escape', (s) => {
    s.cloud = mutateMethod(s.cloud, 'handleCloudSyncKey',
      (b) => b.replace('if (key === KeyCode.KEYCODE_ESCAPE) {', 'if (false) {'), 'CloudSync Escape')
  })
  arm('旧 CloudSync 控件无焦点 id', (s) => {
    s.cloud = replaceOnce(s.cloud, "            .id('cloudSyncBack')\n", '', 'CloudSync back id')
  })
  arm('CloudSync 开启云同步开关绑定丢失', (s) => {
    s.cloud = replaceOnce(s.cloud, 'isOn: this.engineState.enabled,', 'isOn: false,', 'CloudSync enabled binding')
  })
  arm('CloudSync 插件同步开关绑定丢失', (s) => {
    s.cloud = replaceOnce(s.cloud, 'isOn: this.pluginSyncOn,', 'isOn: false,', 'CloudSync plugins binding')
  })
  arm('CloudSync 插件复选框绑定丢失', (s) => {
    s.cloud = replaceOnce(s.cloud, 'checked: this.pluginPicked.has(p.name),', 'checked: false,', 'CloudSync checkbox binding')
  })
  arm('CloudSync 开启云同步开关丢可读名', (s) => {
    s.cloud = replaceOnce(s.cloud, "                    .accessibilityText(this.syncA11yEnable)\n", '', 'CloudSync enabled a11y')
  })
  arm('CloudSync 插件复选框丢可读名', (s) => {
    s.cloud = replaceOnce(s.cloud, "                        .accessibilityText(p.name)\n", '', 'CloudSync checkbox a11y')
  })
  arm('CloudSync 开关回暖为原生 Toggle', (s) => {
    s.cloud = replaceOnce(s.cloud, 'ImmersiveSwitch({', 'Toggle({ type: ToggleType.Switch,', 'CloudSync immersive switch')
  })
  arm('旧 entry 云同步关闭不还焦', (s) => {
    s.entry = replaceOnce(s.entry,
      "            this.cloudSyncAutoLogin = false;\n            this.restoreShellFocus();\n          }\n        })",
      "            this.cloudSyncAutoLogin = false;\n          }\n        })", 'entry cloud close restore')
  })
  arm('旧 tablet 云同步打开不移焦', (s) => {
    s.tablet = mutateMethod(s.tablet, 'onCloudSyncOpenChanged',
      (b) => b.replace("requestFocus('cloudSyncBack')", "requestFocus('other')"), 'tablet cloud open focus')
  })

  let bad = 0
  for (const a of arms) {
    if (a.red) {
      console.log(`  ✅ ${a.name} 变异 ⇒ 判红（${a.fails.length} 条）`)
    } else {
      bad++
      console.error(`  ❌ ${a.name} 变异未判红${a.error ? '：' + a.error : ''}`)
      if (a.fails) console.error('     ' + a.fails.join('\n     '))
    }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 个变异臂未判红。`)
    return 3
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异臂全部判红。`)
  return 0
}

const src = load()
if (process.argv.includes('--self-test')) {
  process.exit(selfTest(src))
}
const fails = evaluate(src)
if (fails.length > 0) {
  console.error(`❌ check-entry-tablet-modals-r24 判红 ${fails.length} 条：`)
  for (const f of fails) console.error('  ✗ ' + f)
  process.exit(1)
}
console.log('✅ 通过：entry/tablet 回退目录弹层模态焦点隔离 + CloudSync 面板/壳隔离。')