#!/usr/bin/env node
/**
 * 门禁：华为账号应用级登录（Account Kit）全链路。
 *
 * 覆盖：
 *   ① 三端 module.json5 都配置正式 App Client ID（entry 2in1 曾缺失）；
 *   ② build-beta 同步替换 entry/phone/tablet 的 client_id 并校验；
 *   ③ platform 共享 HuaweiAccountCenter 统一承担确认框登录、profile-only HuaweiCloud、
 *      展示名回填与退出；HuaweiAccountPanel / CloudSyncSettings 不再各自实现登录流程；
 *   ④ 三端通过共享 HuaweiAccountOverlay 挂载统一浮层，壳里不再保留分立状态与调度方法；
 *   ⑤ entry/tablet 原生账号菜单、phone「我的」页/云同步页、Web 菜单兜底与桥/methodList 全部接线；
 *   ⑥ platform 导出共享中心、浮层与面板。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const FILES = {
  entryModule: 'entry/src/main/module.json5',
  tabletModule: 'tablet/src/main/module.json5',
  phoneModule: 'phone/src/main/module.json5',
  buildBeta: 'tools/build-beta.mjs',
  center: 'platform/src/main/ets/account/HuaweiAccountCenter.ets',
  overlay: 'platform/src/main/ets/view/HuaweiAccountOverlay.ets',
  panel: 'platform/src/main/ets/view/HuaweiAccountPanel.ets',
  cloudSettings: 'platform/src/main/ets/view/CloudSyncSettings.ets',
  platformIndex: 'platform/src/main/ets/Index.ets',
  entryWeb: 'entry/src/main/ets/pages/WebApp.ets',
  tabletWeb: 'tablet/src/main/ets/pages/WebApp.ets',
  phoneWeb: 'phone/src/main/ets/pages/WebApp.ets',
  mobileShell: 'phone/src/main/ets/mobile/MobileShell.ets',
  accountMenu: 'dshcompat/src/main/ets/WebAccountMenu.ets',
};

const PROD_APP_ID = '6917614360926110054';

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) out[key] = readFileSync(rel, 'utf8');
  return out;
}

function judgeModuleClientId(text, label, problems) {
  if (!text.includes('"name": "client_id"')) problems.push(`${label} module.json5 缺 client_id metadata`);
  if (!text.includes(`"value": "${PROD_APP_ID}"`)) problems.push(`${label} module.json5 client_id 不是正式 App ID ${PROD_APP_ID}`);
}

function judgeBuildBeta(text, problems) {
  if (!text.includes("rel === 'entry/src/main/module.json5'")) {
    problems.push('build-beta 未把 entry module.json5 纳入 client_id 来源文件（beta 包 account kit 会拿到正式 ID）');
  }
  if (!text.includes("['entry', entrySrc]")) {
    problems.push('build-beta 未校验 entry HAP 的 client_id');
  }
}

function judgeCenter(text, problems) {
  if (!/export\s+class\s+HuaweiAccountCenter/.test(text)) problems.push('HuaweiAccountCenter 未导出');
  const confirmAt = text.indexOf('static confirmSignIn(');
  const confirmEnd = confirmAt >= 0 ? text.indexOf('private static async signIn(', confirmAt) : -1;
  const confirmBody = confirmAt >= 0 && confirmEnd > confirmAt ? text.slice(confirmAt, confirmEnd) : '';
  if (!/showAlertDialog\s*\(/.test(confirmBody)) problems.push('账号中心登录缺少确认框');
  if (!confirmBody.includes("value: '取消'")) problems.push('账号中心登录确认框缺取消按钮');
  if (!confirmBody.includes("value: '登录'")) problems.push('账号中心登录确认框缺登录按钮');
  for (const needle of ['silentSignIn(ctx)', 'fetchAccountDisplayName(ctx)', 'SyncEngine.adoptLogin',
    'SyncEngine.adoptAccountLabel', 'SyncEngine.signOut', 'static confirmSignOut(', 'static openPanel(', 'static stateJson(',
    'static dispatchCloudAction(', 'static openCloudBackup(']) {
    if (!text.includes(needle)) problems.push('HuaweiAccountCenter 缺关键路径：' + needle);
  }
}

function judgePanel(text, problems) {
  if (!/export\s+struct\s+HuaweiAccountPanel/.test(text)) problems.push('HuaweiAccountPanel 未导出');
  if (!text.includes('HuaweiAccountCenter.confirmSignIn(')) problems.push('HuaweiAccountPanel 未委托共享登录流程');
  if (!text.includes('HuaweiAccountCenter.confirmSignOut(')) problems.push('HuaweiAccountPanel 未委托共享退出流程');
  if (text.includes('silentSignIn(') || text.includes('SyncEngine.adoptLogin(')) {
    problems.push('HuaweiAccountPanel 仍自行实现登录流程（应统一走 HuaweiAccountCenter）');
  }
  if (/maskedUnionId/.test(text)) problems.push('HuaweiAccountPanel 展示了 maskedUnionId（内部代号不得上 UI）');
  if (/credential\./.test(text) || /request\.permissions\s*=/.test(text)) {
    problems.push('HuaweiAccountPanel 直接读取账号凭据（违反 profile-only / 不取 authorizationCode 纪律）');
  }
  if (/request\.scopes\s*=/.test(text) && !/request\.scopes\s*=\s*\['profile'\]/.test(text)) {
    problems.push('HuaweiAccountPanel 自行申请了非 profile scope');
  }
}

function judgeCloudSettings(text, problems) {
  if (text.includes('silentSignIn(') || text.includes('SyncEngine.adoptLogin(')) {
    problems.push('CloudSyncSettings 仍自行实现登录流程（应统一走 HuaweiAccountCenter）');
  }
  if (!text.includes('HuaweiAccountCenter.confirmSignIn(')) problems.push('CloudSyncSettings 未委托共享登录流程');
  if (!text.includes('HuaweiAccountCenter.confirmSignOut(')) problems.push('CloudSyncSettings 未委托共享退出流程');
  if (text.includes('autoLogin: boolean')) problems.push('CloudSyncSettings 仍保留废弃 autoLogin 开关');
}

function judgeOverlay(text, problems) {
  if (!/export\s+struct\s+HuaweiAccountOverlay/.test(text)) problems.push('HuaweiAccountOverlay 未导出');
  for (const needle of ['HuaweiAccountPanel(', 'CloudSyncSettings(', 'pluginOnly: true', 'pluginOnly: false',
    'ACCOUNT_PANEL_ACCOUNT', 'ACCOUNT_PANEL_CLOUD', 'ACCOUNT_PANEL_PLUGIN_RESTORE']) {
    if (!text.includes(needle)) problems.push('HuaweiAccountOverlay 缺关键分支：' + needle);
  }
}

function judgeShell(text, label, problems) {
  if (!text.includes('HuaweiAccountOverlay')) problems.push(`${label} 未引入 HuaweiAccountOverlay`);
  if (!text.includes('HuaweiAccountCenter')) problems.push(`${label} 未引入 HuaweiAccountCenter`);
  if (!text.includes('@State private accountCenterMode')) problems.push(`${label} 缺统一 accountCenterMode 状态`);
  if (!text.includes("'openHuaweiAccount': (): string => this.openHuaweiAccountPanel()")) {
    problems.push(`${label} 缺 openHuaweiAccount 桥`);
  }
  if (!/methodList:\s*\[[^\]]*'openHuaweiAccount'/.test(text)) problems.push(`${label} methodList 缺 openHuaweiAccount`);
  if (!text.includes('HuaweiAccountOverlay({')) problems.push(`${label} 未挂载共享账号中心浮层`);
  if (!text.includes('mode: this.accountCenterMode')) problems.push(`${label} 未把统一浮层模式传给 HuaweiAccountOverlay`);
  /*
   * 防回退：三端壳里不允许再出现各自维护的账号/云同步面板状态、登录确认或动作分派方法。
   */
  for (const stale of ['@State cloudSyncOpen', '@State huaweiAccountOpen', 'cloudSyncPluginOnly',
    'cloudSyncAutoLogin', 'private confirmCloudLogin(', 'private cloudSyncStateJson(',
    'private cloudSyncAction(', 'private attachSyncRoot(', 'private applyCloudEnabled(',
    'private runCloudTask(', 'private refreshCloudStats(']) {
    if (text.includes(stale)) problems.push(`${label} 仍有分立调度残留：${stale}`);
  }
  if (!text.includes('HuaweiAccountCenter.attach(this.getUIContext(), this.launchUrl)')) {
    problems.push(`${label} 启动时未走共享账号恢复（HuaweiAccountCenter.attach）`);
  }
}

function judgeNativeMenu(text, label, problems) {
  if (!text.includes("label: '华为账号'")) problems.push(`${label} 原生账号菜单缺「华为账号」入口`);
  if (!text.includes('accountMenuUserIcon()')) problems.push(`${label} 华为账号菜单项缺图标`);
  if (!text.includes('this.openAccountCenter(ACCOUNT_PANEL_ACCOUNT)')) {
    problems.push(`${label} 原生菜单华为账号入口未走统一 openAccountCenter`);
  }
}

function judgeAll(s) {
  const problems = [];
  judgeModuleClientId(s.entryModule, 'entry', problems);
  judgeModuleClientId(s.tabletModule, 'tablet', problems);
  judgeModuleClientId(s.phoneModule, 'phone', problems);
  judgeBuildBeta(s.buildBeta, problems);
  judgeCenter(s.center, problems);
  judgePanel(s.panel, problems);
  judgeCloudSettings(s.cloudSettings, problems);
  judgeOverlay(s.overlay, problems);
  if (!s.platformIndex.includes('HuaweiAccountPanel')) problems.push('platform Index 未导出 HuaweiAccountPanel');
  if (!s.platformIndex.includes('HuaweiAccountOverlay')) problems.push('platform Index 未导出 HuaweiAccountOverlay');
  if (!s.platformIndex.includes('HuaweiAccountCenter')) problems.push('platform Index 未导出 HuaweiAccountCenter');
  judgeShell(s.entryWeb, 'entry', problems);
  judgeShell(s.tabletWeb, 'tablet', problems);
  judgeShell(s.phoneWeb, 'phone', problems);
  judgeNativeMenu(s.entryWeb, 'entry', problems);
  judgeNativeMenu(s.tabletWeb, 'tablet', problems);
  if (!s.phoneWeb.includes('onOpenHuaweiAccountCenter:')) {
    problems.push('phone WebApp 未向 MobileShell 传 onOpenHuaweiAccountCenter');
  }
  if (!s.mobileShell.includes('onOpenHuaweiAccountCenter: (mode: string) => void')) {
    problems.push('phone MobileShell 缺 onOpenHuaweiAccountCenter 属性');
  }
  if (!s.mobileShell.includes("Text('华为账号')") ||
    !s.mobileShell.includes('this.onOpenHuaweiAccountCenter(ACCOUNT_PANEL_ACCOUNT)')) {
    problems.push('phone「我的」页华为账号入口未走统一模式回调');
  }
  if (!s.mobileShell.includes('this.onOpenHuaweiAccountCenter(ACCOUNT_PANEL_CLOUD)')) {
    problems.push('phone「云同步与云备份」入口未走统一模式回调');
  }
  if (!s.accountMenu.includes('function addHuaweiAccount') || !s.accountMenu.includes('b.openHuaweiAccount()')) {
    problems.push('Web 账号菜单兜底缺华为账号入口');
  }
  if (!s.accountMenu.includes('if (!accepted) { addAbout(trigger, menu); addHuaweiAccount(trigger, menu);')
    || !s.accountMenu.includes('addHuaweiAccount(entry.trigger, entry.menu)')
    || !s.accountMenu.includes('addHuaweiAccount(entry.trigger, menu)')) {
    problems.push('Web 菜单兜底调用链未接入 addHuaweiAccount');
  }
  if (!s.entryWeb.includes('if (!this.isTrustedBridgeCaller())')) {
    problems.push('entry openHuaweiAccount 入口缺可信调用方校验');
  }
  return problems;
}

const sources = load();
const problems = judgeAll(sources);
if (problems.length > 0) {
  console.error('❌ 华为账号门禁失败：');
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}

if (process.argv.includes('--self-test')) {
  const mutants = [
    ['entry 缺 client_id', { ...sources, entryModule: sources.entryModule.replace('"name": "client_id"', '"name": "client_id_removed"') }],
    ['build-beta 漏 entry 替换', { ...sources, buildBeta: sources.buildBeta.replace("rel === 'entry/src/main/module.json5' || ", '') }],
    ['共享账号中心缺确认框', { ...sources, center: sources.center.replace('showAlertDialog(', 'showSheet(') }],
    ['共享账号中心漏 profile 展示名', { ...sources, center: sources.center.replace('fetchAccountDisplayName(ctx)', 'fetchAccountDisplayNameRemoved(ctx)') }],
    ['账号面板仍自行登录', { ...sources, panel: sources.panel.replace('HuaweiAccountCenter.confirmSignIn(', 'this.signIn(').replace('HuaweiAccountCenter.confirmSignOut(', 'SyncEngine.signOut(') }],
    ['账号面板显示 maskedUnionId', { ...sources, panel: sources.panel.replace('this.engineState.accountLabel', 'this.engineState.maskedUnionId') }],
    ['entry 菜单漏华为账号', { ...sources, entryWeb: sources.entryWeb.replace("label: '华为账号',", "label: '账号中心',") }],
    ['tablet 桥漏 methodList', { ...sources, tabletWeb: sources.tabletWeb.replace("'openHuaweiAccount', ", '') }],
    ['entry 恢复分立调度残留', { ...sources, entryWeb: sources.entryWeb.replace('@State private accountCenterMode', '@State cloudSyncOpen: boolean = false;\n  @State private accountCenterMode') }],
    ['phone 我的页漏入口', { ...sources, mobileShell: sources.mobileShell.replace('this.onOpenHuaweiAccountCenter(ACCOUNT_PANEL_ACCOUNT);', '') }],
    ['Web 菜单兜底漏调用', { ...sources, accountMenu: sources.accountMenu.replace('if (!accepted) { addAbout(trigger, menu); addHuaweiAccount(trigger, menu);', 'if (!accepted) { addAbout(trigger, menu);') }],
  ];
  let failed = 0;
  for (const [name, mutated] of mutants) {
    if (judgeAll(mutated).length === 0) {
      failed++;
      console.error('自检变异漏检：' + name);
    }
  }
  assert.equal(failed, 0, `${failed} 个变异体未被检出`);
  console.log(`HuaweiAccount --self-test：OK（${mutants.length} 个变异体全判红）`);
}

console.log('✅ 通过：三端 client_id、beta 替换/校验、共享账号中心/浮层确认登录、菜单/桥/Web 兜底全部接线。');
