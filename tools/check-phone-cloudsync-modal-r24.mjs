#!/usr/bin/env node
/**
 * 第 24 轮任务 5 门禁：phone 壳云同步浮层（CloudSyncSettings wrapper）模态焦点 / 读屏隔离。
 *
 * 对应 R23 keyboard-focus audit #6（phone 侧；platform 组件自身语义由 R24-4 负责）：
 *   CS-ISOLATE  云同步浮层打开时，底层内容（Web / 启动页 / ERROR / 回退弹层）整体
 *               enabled(false) + hitTestBehavior(None) + accessibilityLevel('no-hide-descendants')；
 *               同时保留 R23-3 在 Web / 启动页 / ERROR 上的 workspaceBrowserOpen 隔离属性（不回归）。
 *   CS-MODAL    浮层根：hitTestBehavior(Default)、focusable(true)、defaultFocus(true)、
 *               accessibilityRole(DIALOG)、accessibilityText；@Watch 在打开时把焦点送入浮层根。
 *   CS-TRAP     Escape 走 closeCloudSync（与返回键同语义）；Tab / Shift+Tab 用
 *               「浮层根 + 尾哨」首尾闭环（root Shift+Tab -> tail；tail Tab -> root），
 *               不吞掉面板内部控件的原生 Tab 顺序。
 *   CS-RESTORE  关闭（onClose / 遮罩 / Escape / 系统返回）统一走 closeCloudSync，
 *               清状态后 60ms 把焦点还给 webAppWebView（其它浮层仍打开时不抢焦点）。
 *   CS-KEEP     保留同步/登录/恢复/开关/错误/6 语资源（CloudSyncSettings 渲染与桥方法未动）。
 *
 * 用法：
 *   node tools/check-phone-cloudsync-modal-r24.mjs
 *   node tools/check-phone-cloudsync-modal-r24.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = 'phone/src/main/ets/pages/WebApp.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少文件：${rel}`);
  return readFileSync(abs, 'utf8');
}

function load() {
  return { web: read(WEB) };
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

function sliceBetween(src, startMarker, endMarker) {
  const at = src.indexOf(startMarker);
  if (at < 0) return '';
  const end = src.indexOf(endMarker, at + startMarker.length);
  return end > at ? src.slice(at, end) : '';
}

function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { web } = data;

  /* 云同步浮层块：build 内的 if (this.cloudSyncOpen) { ... }（用紧跟其上的注释锚点避开方法里的同名判断） */
  const overlay = extractBalanced(web, '      /* 云同步设置页（生产界面） */\n      if (this.cloudSyncOpen) {');
  need('CS-MODAL', overlay.length > 0, '未找到云同步浮层渲染块（if (this.cloudSyncOpen)）');

  /* ================= CS-ISOLATE：底层隔离（包一层 + R23 保留） ================= */
  const innerAt = web.indexOf('/* R24-5：底层内容');
  need('CS-ISOLATE', innerAt >= 0, '未找到底层内容隔离包装注释锚点');
  const innerEnd = innerAt >= 0 ? web.indexOf('* 华为账号与云同步', innerAt) : -1;
  const innerRegion = innerAt >= 0 && innerEnd > innerAt ? web.slice(innerAt, innerEnd) : '';
  need('CS-ISOLATE', innerRegion.length > 0, '未能切取底层内容包装区域');
  need('CS-ISOLATE', innerRegion.includes('Stack() {'), '缺少底层内容包装 Stack');
  /* 包住 Web 与 ERROR / 回退弹层，且在云同步浮层之前闭合 */
  need('CS-ISOLATE', innerRegion.includes('Web({') && innerRegion.includes('this.WorkspaceBrowserOverlay()')
    && innerRegion.includes('this.phase === WebPhase.ERROR'),
    '底层包装 Stack 未覆盖 Web / ERROR / 回退弹层');
  need('CS-ISOLATE', !innerRegion.includes('if (this.cloudSyncOpen) {'),
    '云同步浮层不应位于底层包装 Stack 内部（应在其上层兄弟节点）');
  need('CS-ISOLATE', /\.enabled\(!this\.cloudSyncOpen\)/.test(innerRegion),
    '底层包装 Stack 缺 enabled(!this.cloudSyncOpen)');
  need('CS-ISOLATE', /\.hitTestBehavior\(this\.cloudSyncOpen \? HitTestMode\.None : HitTestMode\.Default\)/.test(innerRegion),
    '底层包装 Stack 缺 hitTestBehavior(None/Default) 切换');
  need('CS-ISOLATE', /\.accessibilityLevel\(this\.cloudSyncOpen \? 'no-hide-descendants' : 'auto'\)/.test(innerRegion),
    '底层包装 Stack 缺 accessibilityLevel(no-hide-descendants)');

  /* R23-3 回退弹层隔离属性原样保留（不回归） */
  const webAt = web.indexOf('        Web({');
  const webEnd = webAt >= 0 ? web.indexOf('.padding({ bottom: this.handheld ? WEB_BOTTOM_BREATH_VP : 0 })', webAt) : -1;
  const webRegion = webAt >= 0 && webEnd > webAt ? web.slice(webAt, webEnd) : '';
  need('CS-ISOLATE', webRegion.length > 0, '未能切取 Web 组件区域');
  need('CS-ISOLATE', webRegion.includes('.enabled(!this.workspaceBrowserOpen)')
    && webRegion.includes('.focusable(!this.workspaceBrowserOpen)')
    && webRegion.includes(".accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')"),
    'R23-3 Web 的三项 workspaceBrowserOpen 隔离属性被破坏');
  const errorAt = web.indexOf('this.phase === WebPhase.ERROR');
  const errorEnd = errorAt >= 0 ? web.indexOf('if (this.workspaceBrowserOpen) {', errorAt) : -1;
  const errorRegion = errorAt >= 0 && errorEnd > errorAt ? web.slice(errorAt, errorEnd) : '';
  need('CS-ISOLATE', errorRegion.includes('.enabled(!this.workspaceBrowserOpen)')
    && errorRegion.includes(".accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')"),
    'R23-3 ERROR 覆盖层隔离属性被破坏');
  need('CS-ISOLATE', /Button\(\$r\('app\.string\.desktop_web_error_retry'\)\)[\s\S]{0,240}?\.enabled\(!this\.workspaceBrowserOpen\)[\s\S]{0,160}?\.focusable\(!this\.workspaceBrowserOpen\)/.test(errorRegion),
    'R23-3 ERROR 重试按钮隔离属性被破坏');

  /* ================= CS-MODAL：浮层根模态属性 / 焦点入口 ================= */
  const rootIdAt = overlay.indexOf(".id('phoneCloudSyncOverlay')");
  need('CS-MODAL', rootIdAt >= 0, '浮层根缺 id(phoneCloudSyncOverlay)');
  const rootAttrs = rootIdAt >= 0 ? overlay.slice(rootIdAt) : '';
  need('CS-MODAL', rootAttrs.includes('.hitTestBehavior(HitTestMode.Default)'), '浮层根缺 hitTestBehavior(Default)');
  need('CS-MODAL', rootAttrs.includes('.focusable(true)'), '浮层根缺 focusable(true)');
  need('CS-MODAL', rootAttrs.includes('.defaultFocus(true)'), '浮层根缺 defaultFocus(true)');
  need('CS-MODAL', rootAttrs.includes('.onKeyEvent((event: KeyEvent): boolean => this.handleCloudSyncKey(event))'),
    '浮层根缺 onKeyEvent(handleCloudSyncKey)');
  need('CS-MODAL', rootAttrs.includes(".accessibilityRole(AccessibilityRoleType.DIALOG)"),
    '浮层根缺 accessibilityRole(DIALOG)');
  need('CS-MODAL', rootAttrs.includes(".accessibilityText($r('app.string.desktop_webapp_cloud_disabled'))"),
    '浮层根缺可读名称 accessibilityText（应复用 phone 既有本地化键，不新增资源）');
  need('CS-MODAL', rootAttrs.includes(".onFocus(() => {\n          this.cloudSyncFocusKey = 'phoneCloudSyncOverlay';"),
    '浮层根缺 onFocus 焦点跟踪');
  need('CS-MODAL', rootAttrs.includes(".onBlur(() => {"), '浮层根缺 onBlur 焦点锚点清理');
  need('CS-MODAL', /onClose: \(\): void => \{\s*this\.closeCloudSync\(\);\s*\}/.test(overlay),
    'CloudSyncSettings onClose 未统一走 closeCloudSync（缺还焦）');
  need('CS-MODAL', overlay.includes('autoLogin: this.cloudSyncAutoLogin,'), 'CloudSyncSettings autoLogin 传参丢失');

  need('CS-MODAL', /@State @Watch\('onCloudSyncOpenChanged'\) cloudSyncOpen: boolean = false;/.test(web),
    'cloudSyncOpen 缺 @Watch(onCloudSyncOpenChanged)（打开时送入焦点）');
  const watchFn = extractBalanced(web, '  private onCloudSyncOpenChanged(): void');
  need('CS-MODAL', watchFn.includes('this.cloudSyncOpen') && watchFn.includes("'phoneCloudSyncOverlay'")
    && watchFn.includes('this.cloudSyncRequestFocus('),
    'onCloudSyncOpenChanged 未在打开时把焦点送入浮层根');
  const reqFn = extractBalanced(web, '  private cloudSyncRequestFocus(id: string): void');
  need('CS-MODAL', reqFn.includes('getFocusController().requestFocus(id)') && reqFn.includes('try {'),
    'cloudSyncRequestFocus 未用 FocusController.requestFocus 且无异常保护');

  /* ================= CS-TRAP：Escape + Tab 首尾闭环 ================= */
  const tailAt = overlay.indexOf(".id('phoneCloudSyncTail')");
  need('CS-TRAP', tailAt >= 0, '浮层缺焦点循环尾哨 phoneCloudSyncTail');
  const tailBlock = tailAt >= 0 ? overlay.slice(Math.max(0, tailAt - 520), tailAt + 520) : '';
  need('CS-TRAP', tailBlock.includes('.focusable(true)') && tailBlock.includes('.accessibilityLevel(\'no\')'),
    '尾哨应 focusable(true) 且不进读屏树（accessibilityLevel no）');
  need('CS-TRAP', tailBlock.includes(".onFocus(() => {\n              this.cloudSyncFocusKey = 'phoneCloudSyncTail';"),
    '尾哨缺 onFocus 跟踪');
  need('CS-TRAP', tailAt > overlay.indexOf('CloudSyncSettings({'),
    '尾哨应在 CloudSyncSettings 之后（保证原生 Tab 顺序最后到达尾哨）');

  const keyFn = extractBalanced(web, '  private handleCloudSyncKey(event: KeyEvent): boolean');
  need('CS-TRAP', keyFn.length > 0, '未找到 handleCloudSyncKey');
  need('CS-TRAP', keyFn.includes('if (!this.cloudSyncOpen || event.type !== KeyType.Down)'),
    '键盘处理未受浮层打开状态/按下态约束');
  need('CS-TRAP', keyFn.includes('KeyCode.KEYCODE_ESCAPE') && keyFn.includes('this.closeCloudSync();')
    && keyFn.includes('event.stopPropagation();'),
    'Escape 未关闭云同步浮层（closeCloudSync）');
  need('CS-TRAP', keyFn.includes('KeyCode.KEYCODE_TAB')
    && keyFn.includes("event.getModifierKeyState?.(['Shift']) === true"),
    'Tab / Shift+Tab 分支缺失');
  need('CS-TRAP', keyFn.includes("if (shift && this.cloudSyncFocusKey === 'phoneCloudSyncOverlay') {")
    && keyFn.includes("this.cloudSyncRequestFocus('phoneCloudSyncTail');"),
    '根上 Shift+Tab 未回到尾哨（反向闭环缺口）');
  need('CS-TRAP', keyFn.includes("if (!shift && this.cloudSyncFocusKey === 'phoneCloudSyncTail') {")
    && keyFn.includes("this.cloudSyncRequestFocus('phoneCloudSyncOverlay');"),
    '尾哨上 Tab 未回到根（正向闭环缺口）');
  need('CS-TRAP', /if \(!shift[\s\S]*?return true;[\s\S]*?\}\s*return false;\s*\}/.test(keyFn),
    'Tab 处理不应吞掉面板内部原生 Tab 顺序（末尾应 return false）');

  /* ================= CS-RESTORE：关闭还焦 + 返回键同语义 ================= */
  const closeFn = extractBalanced(web, '  private closeCloudSync(): void');
  need('CS-RESTORE', closeFn.includes('if (!this.cloudSyncOpen)') && closeFn.includes('this.cloudSyncOpen = false;')
    && closeFn.includes('this.cloudSyncAutoLogin = false;') && closeFn.includes("this.cloudSyncFocusKey = '';")
    && closeFn.includes('this.restoreCloudSyncFocus();'),
    'closeCloudSync 未清状态/还焦');
  const restoreFn = extractBalanced(web, '  private restoreCloudSyncFocus(): void');
  need('CS-RESTORE', restoreFn.includes('setTimeout(') && restoreFn.includes('}, 60);'),
    'restoreCloudSyncFocus 未 60ms 还焦');
  need('CS-RESTORE', restoreFn.includes('if (this.workspaceBrowserOpen || this.cloudSyncOpen)')
    && restoreFn.includes("this.cloudSyncRequestFocus('webAppWebView')"),
    'restoreCloudSyncFocus 未回到 webAppWebView 或缺其它浮层守卫');
  const backFn = extractBalanced(web, '  private consumeNativeOverlayBack(): boolean');
  const cloudBack = /if \(this\.cloudSyncOpen\) \{([\s\S]*?)return true;\s*\}/.exec(backFn);
  need('CS-RESTORE', cloudBack !== null, 'consumeNativeOverlayBack 缺云同步关闭分支');
  if (cloudBack) {
    const body = cloudBack[1];
    need('CS-RESTORE', body.includes("writeDiagMarkerPublic('diag-web-back', 'native-cloud-sync')"),
      '系统返回关闭云同步浮层丢了诊断标记');
    need('CS-RESTORE', body.includes('this.cloudSyncOpen = false;') && body.includes('this.cloudSyncAutoLogin = false;')
      && body.includes("this.cloudSyncFocusKey = '';"),
      '系统返回关闭云同步浮层未清状态');
    need('CS-RESTORE', body.includes('setTimeout(') && body.includes('if (this.workspaceBrowserOpen || this.cloudSyncOpen)')
      && body.includes("requestFocus('webAppWebView')"),
      '系统返回关闭云同步浮层未还焦 webAppWebView（或丢其它浮层守卫）');
  }

  /* CS-KEEP：云同步状态/动作委托 platform 共享编码器（旧内联禁用桩已退役）。 */
  const stateBody = extractBalanced(web, '  private cloudSyncStateJson(): string');
  need('CS-KEEP', /encodeCloudState\(\)/.test(stateBody), 'cloudSyncStateJson 未委托 platform 共享编码器 encodeCloudState()');
  const actionBody = extractBalanced(web, '  private cloudSyncAction(action: string): string');
  need('CS-KEEP', /encodeCloudActionReply\(/.test(actionBody) && /decideCloudAction\(/.test(actionBody),
    'cloudSyncAction 未委托 platform 共享判定 encodeCloudActionReply()/decideCloudAction()');
  need('CS-KEEP', overlay.includes('CloudSyncSettings({') && overlay.includes('onClose: (): void => {'),
    'CloudSyncSettings 挂载/关闭回调丢失');
  need('CS-KEEP', /'cloudSyncState': \(\): string => this\.cloudSyncStateJson\(\)/.test(web)
    && /'cloudSyncAction': \(action: string\): string => this\.cloudSyncAction\(action\)/.test(web),
    '云同步桥方法注册丢失');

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
      name: '旧底层可聚焦：底层包装去掉 enabled(!this.cloudSyncOpen)',
      expect: /\[CS-ISOLATE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('      .enabled(!this.cloudSyncOpen)\n', '') }),
    },
    {
      name: '旧底层可命中：底层包装去掉 hitTestBehavior 切换',
      expect: /\[CS-ISOLATE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        '      .hitTestBehavior(this.cloudSyncOpen ? HitTestMode.None : HitTestMode.Default)\n', '') }),
    },
    {
      name: '旧底层可读：底层包装去掉 no-hide-descendants',
      expect: /\[CS-ISOLATE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "      .accessibilityLevel(this.cloudSyncOpen ? 'no-hide-descendants' : 'auto')\n", '') }),
    },
    {
      name: '旧无焦点入口：去掉 @Watch(onCloudSyncOpenChanged)',
      expect: /\[CS-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "@State @Watch('onCloudSyncOpenChanged') cloudSyncOpen: boolean = false;",
        'cloudSyncOpen: boolean = false;') }),
    },
    {
      name: '旧无 DIALOG 语义：去掉 accessibilityRole(DIALOG)',
      expect: /\[CS-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        '        .accessibilityRole(AccessibilityRoleType.DIALOG)\n', '') }),
    },
    {
      name: '旧无键盘陷阱：去掉浮层根 onKeyEvent',
      expect: /\[CS-MODAL\]|\[CS-TRAP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        '        .onKeyEvent((event: KeyEvent): boolean => this.handleCloudSyncKey(event))\n', '') }),
    },
    {
      name: '旧无正向闭环：去掉尾哨 Tab 回根分支',
      expect: /\[CS-TRAP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "    if (!shift && this.cloudSyncFocusKey === 'phoneCloudSyncTail') {\n      this.cloudSyncRequestFocus('phoneCloudSyncOverlay');\n      event.stopPropagation();\n      return true;\n    }\n", '') }),
    },
    {
      name: '旧无反向闭环：去掉根 Shift+Tab 到尾哨分支',
      expect: /\[CS-TRAP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "    if (shift && this.cloudSyncFocusKey === 'phoneCloudSyncOverlay') {\n      this.cloudSyncRequestFocus('phoneCloudSyncTail');\n      event.stopPropagation();\n      return true;\n    }\n", '') }),
    },
    {
      name: '旧无 Escape：去掉 KEYCODE_ESCAPE 分支',
      expect: /\[CS-TRAP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "    if (key === KeyCode.KEYCODE_ESCAPE) {\n      event.stopPropagation();\n      this.closeCloudSync();\n      return true;\n    }", '') }),
    },
    {
      name: '旧无还焦：closeCloudSync 去掉 restoreCloudSyncFocus',
      expect: /\[CS-RESTORE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('    this.restoreCloudSyncFocus();\n', '') }),
    },
    {
      name: '旧无还焦目标：restore 不再 requestFocus(webAppWebView)',
      expect: /\[CS-RESTORE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace("this.cloudSyncRequestFocus('webAppWebView');", '') }),
    },
    {
      name: '旧无返回键还焦：consumeNativeOverlayBack 退回仅清状态',
      expect: /\[CS-RESTORE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "      this.cloudSyncFocusKey = '';\n      setTimeout((): void => {\n        if (this.workspaceBrowserOpen || this.cloudSyncOpen) {\n          return;\n        }\n        try {\n          this.getUIContext().getFocusController().requestFocus('webAppWebView');\n        } catch (e) {\n          // 其它浮层/Web 尚未可聚焦时保持系统默认焦点\n        }\n      }, 60);\n",
        '') }),
    },
    {
      name: '旧 onClose 不还焦：onClose 退回内联清状态',
      expect: /\[CS-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        /onClose: \(\): void => \{\s*this\.closeCloudSync\(\);\s*\}/,
        'onClose: (): void => { this.cloudSyncOpen = false; this.cloudSyncAutoLogin = false; }') }),
    },
    {
      name: 'R23 回归：Web 去掉 workspaceBrowserOpen 隔离',
      expect: /\[CS-ISOLATE\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "          .accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')\n", '') }),
    },
    {
      name: 'CS-KEEP 回归：stateJson 退回内联禁用桩（丢 encodeCloudState 委托）',
      expect: /\[CS-KEEP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        'return encodeCloudState();', "return '{\"ready\":false,\"disabled\":true}'") }),
    },
    {
      name: 'CS-KEEP 回归：action 丢 decideCloudAction 共享判定委托',
      expect: /\[CS-KEEP\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        'const decision: CloudActionDecision = decideCloudAction(action,',
        'const decision: CloudActionDecision = decideCloudActionDisabled(action,') }),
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
    console.log('PASS phone cloud sync modal r24（底层隔离/R23 保留/焦点入口与首尾闭环/Escape/关闭还焦）');
  }
}