#!/usr/bin/env node
/*
 * 门禁：问题反馈（本地脱敏日志 + 飞书表单链接，2026-12-24）。
 *
 * 校验点：
 *   1. Host 模块只在本机抓取脱敏日志并返回飞书表单链接，不再直接上传/提交飞书；
 *      日志必须包含版本 / 系统信息 / 环境 / 工具 / 插件情况 / 最近日志；
 *   2. Host 路由 /dshm-feedback/{status,prepare} 鉴权（loopback + host token）、
 *      prepare 能在临时目录生成报告并返回预览；main.js / place-host-app / assert-resfile-sync 接线；
 *   3. ArkTS FeedbackController / FeedbackView / 平台类型契约：仅抓日志 + 打开飞书表单，
 *      UI 不再包含问题描述、设备机型、系统版本输入与提交到飞书按钮；
 *   4. 三端 WebApp 注入 openProblemFeedback 桥与关于式系统 Sheet；WebAccountMenu shim 把
 *      「意见反馈」规范化为「问题反馈」；手机原生「关于」分组提供问题反馈入口。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
let failed = 0;
function check(label, ok) {
  if (ok) {
    console.log(`PASS  ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${label}`);
  }
}

const FORM_URL = 'https://my.feishu.cn/share/base/form/shrcnEf3XifGs9zEmw6lczQ2rDr';
const FORM_TOKEN = 'shrcnEf3XifGs9zEmw6lczQ2rDr';
const hostFeedback = read('hostcore/app/dshm-feedback.cjs');
const mainJs = read('hostcore/app/main.js');
const place = read('tools/place-host-app.mjs');
const sync = read('tools/assert-resfile-sync.mjs');
const platformTypes = read('platform/src/main/ets/feedback/FeedbackTypes.ets');
const controller = read('hostruntime/src/main/ets/feedback/FeedbackController.ets');
const view = read('platform/src/main/ets/view/FeedbackView.ets');
const aboutPanel = read('phone/src/main/ets/view/AboutPanel.ets');
const shim = read('dshcompat/src/main/ets/WebAccountMenu.ets');
const platformIndex = read('platform/src/main/ets/Index.ets');
const hostIndex = read('hostruntime/src/main/ets/Index.ets');

check('Host 反馈模块只保留本地日志抓取与飞书表单链接',
  hostFeedback.includes(`'${FORM_URL}'`) && !hostFeedback.includes('FEISHU_SHARE_TOKEN')
  && hostFeedback.includes('function buildFeedbackReport') && hostFeedback.includes('function writeReport')
  && hostFeedback.includes('/dshm-feedback/status') && hostFeedback.includes('/dshm-feedback/prepare')
  && hostFeedback.includes("sections: ['版本', '系统信息', '环境', '工具', '插件情况', '最近日志']")
  && !hostFeedback.includes('/dshm-feedback/submit')
  && !hostFeedback.includes('bitable/share/content') && !hostFeedback.includes('upload/merge_block')
  && !hostFeedback.includes('openGuestSession') && !hostFeedback.includes('submitReportToFeishu')
  && !hostFeedback.includes('https.request') && !hostFeedback.includes('buildFormPayload'));
check('Host 报告包含版本/系统/环境/工具/插件/最近日志并脱敏',
  hostFeedback.includes('version: {') && hostFeedback.includes('systemInfo: {')
  && hostFeedback.includes('environment: {') && hostFeedback.includes('tools: {')
  && hostFeedback.includes('plugins: {') && hostFeedback.includes('logs: {')
  && hostFeedback.includes('redactFeedbackText') && hostFeedback.includes('sanitizeValue')
  && hostFeedback.includes('[REDACTED]') && hostFeedback.includes('<user>')
  && !hostFeedback.includes('description: description')
  && !hostFeedback.includes('userReport: {'));
check('Host 路由/主入口/快照清单接线',
  hostFeedback.includes("path: '/dshm-feedback/status'")
  && hostFeedback.includes("path: '/dshm-feedback/prepare'")
  && !hostFeedback.includes("path: '/dshm-feedback/submit'")
  && mainJs.includes("require('./dshm-feedback.cjs')") && mainJs.includes('feedback.registerFeedback(ctx, {')
  && place.includes("FILES.push('dshm-feedback.cjs')") && sync.includes("'dshm-feedback.cjs'"));
check('ArkTS 契约/控制器/原生视图仅抓日志并打开飞书表单',
  platformTypes.includes('export interface FeedbackControllerApi')
  && platformTypes.includes(`'${FORM_URL}'`) && platformTypes.includes('prepareReport(): Promise<FeedbackReportPreview>')
  && !platformTypes.includes('FeedbackSubmitResult') && !platformTypes.includes('osOptions')
  && controller.includes('export class FeedbackController implements FeedbackControllerApi')
  && controller.includes('/dshm-feedback/prepare') && !controller.includes('/dshm-feedback/submit')
  && !controller.includes('async submit(') && controller.includes('async prepareReport(): Promise<FeedbackReportPreview>')
  && controller.includes('publicDownloadFolder(this.context, false)') && controller.includes('readDeviceFacts')
  && controller.includes('readAppVersionText')
  && controller.includes("header['content-length'] = String(body.length)")
  && view.includes("Text('问题反馈')") && view.includes('抓取本地日志') && view.includes('打开飞书反馈表单')
  && view.includes('重新抓取日志') && view.includes('复制日志路径') && view.includes('prepareReport()')
  && view.includes('prepareWithTimeout') && view.includes('FEEDBACK_CAPTURE_TIMEOUT_MS')
  && view.includes('抓取超时')
  && view.includes('captureLogs') && !view.includes('TextArea(') && !view.includes('TextInput(')
  && !view.includes('提交到飞书') && !view.includes('描述出现问题当时的场景')
  && !view.includes('请填写设备机型') && !view.includes('请选择系统版本')
  && platformIndex.includes("export { FeedbackView } from './view/FeedbackView'")
  && hostIndex.includes("export { FeedbackController } from './feedback/FeedbackController'"));
const picker = read('platform/src/main/ets/system/FilePicker.ets');
check('公共下载目录支持非交互调用（反馈抓日志不弹权限/系统 picker，避免永久卡抓取中）',
  picker.includes('allowInteractive: boolean = true')
  && picker.includes('if (!allowInteractive)')
  && picker.includes('非交互调用跳过授权'));

check('Web 账号菜单 shim 把「意见反馈」规范化为「问题反馈」并拦截为原生反馈',
  shim.includes('isFeedbackLabel') && shim.includes('nativeFeedbackLabel')
  && shim.includes("return text.replace('意见反馈', '问题反馈')")
  && shim.includes('data-dshm-feedback') && shim.includes("typeof feedbackBridge.openProblemFeedback !== 'function'")
  && shim.includes('feedbackBridge.openProblemFeedback();') && shim.includes("'问题反馈'"));
for (const mod of ['entry', 'tablet', 'phone']) {
  const web = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  check(`${mod}: WebApp 注入 openProblemFeedback 桥、控制器与关于式 FeedbackView Sheet`,
    web.includes('FeedbackView') && web.includes('FeedbackController')
    && web.includes("'openProblemFeedback'") && web.includes('private prepareFeedbackController')
    && web.includes('new FeedbackController') && web.includes('FeedbackView({')
    && web.includes('this.feedbackOpen = true') && web.includes("methodList: [")
    && web.includes('ProjectFeedbackSheet')
    && web.includes('.bindSheet($$this.feedbackOpen, this.ProjectFeedbackSheet()'));
  if (mod !== 'phone') {
    check(`${mod}: 原生账号菜单把反馈项显示为问题反馈并打开原生面板`,
      web.includes('private isFeedbackMenuLabel') && web.includes('const feedbackIndex')
      && web.includes("'问题反馈'") && web.includes('this.openProblemFeedback();')
      && web.includes('this.selectWebAccountMenuItem(id, -1)'));
  }
  if (mod === 'phone') {
    check('phone: 反馈/恢复 Sheet 复用关于面板的材质与居中宽度策略',
      web.includes('feedbackSheetOptions') && web.includes('recoverySheetOptions')
      && web.includes('systemMaterial: this.aboutSheetMaterial()')
      && web.includes('dragHandle: this.aboutSheetIsBottom()')
      && web.includes('solidSurface: this.aboutSheetMaterial() === undefined')
      && web.includes('opts.width = 360;'));
    const aboutOpts = web.substring(web.indexOf('private aboutSheetOptions()'),
      web.indexOf('private aboutMaterialBuilt'));
    const feedbackOpts = web.substring(web.indexOf('private feedbackSheetOptions()'),
      web.indexOf('private recoverySheetOptions()'));
    check('phone: 关于/问题反馈 Sheet 为固定高度底部浮窗（不设 detents，不可拖动拉大）',
      aboutOpts.length > 0 && feedbackOpts.length > 0
      && !aboutOpts.includes('detents') && !feedbackOpts.includes('detents')
      && aboutOpts.includes('preferType: wide ? SheetType.CENTER : SheetType.BOTTOM')
      && aboutOpts.includes('height: wide ? 448 : 600')
      && feedbackOpts.includes('preferType: wide ? SheetType.CENTER : SheetType.BOTTOM')
      && feedbackOpts.includes('height: wide ? 620 : 600'));
  }
}
const mobileShell = read('phone/src/main/ets/mobile/MobileShell.ets');
const aboutMobileOpts = mobileShell.substring(mobileShell.indexOf('private aboutSheetOptions()'),
  mobileShell.indexOf('private openAboutFromSettings()'));
check('phone: 关于 DSHM 浮层为固定高度底部半模态（不设 detents，高度对齐其他浮窗）',
  aboutMobileOpts.length > 0 && !aboutMobileOpts.includes('detents')
  && aboutMobileOpts.includes('preferType: SheetType.BOTTOM')
  && aboutMobileOpts.includes('height: 600'));
check('phone: 原生设置「关于」分组新增问题反馈入口并打开同一 Sheet',
  mobileShell.includes('onOpenFeedback: () => void')
  && mobileShell.includes("MeFeatureRow('feedback', '问题反馈'")
  && mobileShell.includes('openFeedbackFromSettings')
  && mobileShell.includes('this.onOpenFeedback();')
  && read('phone/src/main/ets/pages/WebApp.ets').includes('onOpenFeedback:'));
check('FeedbackView 采用关于式标题栏/关闭按钮/透明材质底与可滚动内容',
  view.includes('dragHandle') && view.includes('solidSurface')
  && view.includes("Text('问题反馈')") && view.includes("SymbolGlyph($r('sys.symbol.xmark'))")
  && view.includes('Scroll()') && view.includes('Color.Transparent'));
check('FeedbackView 次要操作按钮沿用黑底白字紧凑样式（36vp/14字号/12圆角）',
  view.includes('themeDark')
  && view.includes('private captureButton()') && view.includes('private copyPathButton()')
  && view.includes("Button(this.capturing ? '抓取中…' : (this.preview.ok ? '重新抓取日志' : '抓取日志'))")
  && view.includes('private previewStateText()') && view.includes("'本地日志尚未生成'")
  && view.includes('.height(36)') && view.includes('.padding({ left: 14, right: 14 })')
  && view.includes('.fontSize(Fs.SECONDARY)') && view.includes(".fontColor('#FFFFFF')")
  && view.includes(".backgroundColor('#1F2329')") && view.includes('.borderRadius(12)')
  && view.includes('Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center })'));
check('FeedbackView 关闭按钮与底部主操作改用沉浸光感材质（HdsTabs 承载）',
  view.includes("import { HdsTabs } from '@kit.UIDesignKit'")
  && view.includes('immersiveMaterialSupported()') && view.includes('actionButtonMaterial(')
  && view.includes('tintedMaterial(') && view.includes('barBackgroundBlurStyle(BlurStyle.NONE)')
  && view.includes('private SheetCloseTabBar()') && view.includes('private BottomActionTabBar()')
  && view.includes('private primaryActionBar()') && view.includes("Text('打开飞书反馈表单')")
  && view.includes('dragHandle: boolean') && view.includes("Text('问题反馈')"));
check('问题反馈/关于 DSHM 标题行距浮窗顶部对齐其他浮窗（拖拽条后留 10vp）',
  aboutPanel.includes('.margin({ top: 8, bottom: 10 })')
  && view.includes('.margin({ top: Sp.S, bottom: 10 })')
  && mobileShell.includes('Column({ space: 10 })'));
check('FeedbackView 内嵌飞书表单并在附件选择时自动附带本地日志',
  view.includes("import { webview } from '@kit.ArkWeb'")
  && view.includes("import { uriFromPath } from '../system/FilePreview'")
  && view.includes('Web({ src: this.webUrl, controller: this.webController })')
  && view.includes('.javaScriptAccess(true)') && view.includes('.domStorageAccess(true)')
  && view.includes('onShowFileSelector') && view.includes('event.result.handleFileList([uri])')
  && view.includes('FEISHU_AUTO_ATTACH_JS') && view.includes('runJavaScript(FEISHU_AUTO_ATTACH_JS)')
  && view.includes('private logFileUri()') && view.includes('uriFromPath(this.preview.localPath)')
  && view.includes('private async openFormExternal()') && view.includes("Button('浏览器打开')"));

// ── 纯函数与路由功能测试 ────────────────────────────────────────────────
const fb = require(join(ROOT, 'hostcore/app/dshm-feedback.cjs'));
check('脱敏覆盖 URL/日志/JSON/Bearer/用户目录',
  !/\babc123\b/.test(fb.redactFeedbackText('line token=abc123\nAuthorization: Bearer xyz'))
  && fb.redactFeedbackText('http://127.0.0.1:3121/?token=abc&x=1').includes('token=[REDACTED]')
  && fb.redactFeedbackText('{"token":"secret","url":"http://x/?token=y"}').includes('"token":"[REDACTED]"')
  && fb.redactFeedbackText('/storage/Users/alice/Download/foo') === '/storage/Users/<user>/Download/foo');

const tmp = mkdtempSync(join(tmpdir(), 'dshm-feedback-check-'));
try {
  const home = join(tmp, 'dsh', 'home');
  const profileDir = join(home, 'profiles', 'ondevice');
  mkdirSync(join(profileDir, '.dsh-market'), { recursive: true });
  mkdirSync(join(tmp, 'dsh', 'cores', '0.3.0-rc.4+dshm.50'), { recursive: true });
  mkdirSync(join(tmp, 'toolchain', 'python'), { recursive: true });
  writeFileSync(join(home, 'host-ready.json'), JSON.stringify({
    token: 'host-secret-token', profile: 'ondevice', url: 'http://127.0.0.1:3121/?token=host-secret-token',
    bootIdentity: { coreVersion: '0.3.0-rc.4+dshm.50' },
    runtime: { nodeVersion: 'v26.13.0', platform: 'openharmony/arm64', jitless: false, toolchain: { clt: { root: '/opt/clt' } }, natives: [] },
  }), 'utf8');
  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ dependencies: { dshmarket: '1.88.4' } }), 'utf8');
  writeFileSync(join(profileDir, '.dshm-plugin-rows.yml'), '# rows\n- id: dshmarket\n  disabled: false\n', 'utf8');
  writeFileSync(join(profileDir, '.dsh-market', 'state.json'), JSON.stringify({ disabled: [], installTimes: {} }), 'utf8');
  writeFileSync(join(tmp, 'node-output.log'), 'boot ok\ntoken=log-secret\nAuthorization: Bearer bearer-secret\n', 'utf8');
  writeFileSync(join(tmp, 'dshm-host.log'), 'host ready\ncookie: session=abc\n', 'utf8');

  const routes = new Map();
  const ctx = {
    webServer: {
      register(route) { routes.set(route.path, route); },
    },
  };
  const diag = [];
  const registered = fb.registerFeedback(ctx, {
    home, sandboxHome: tmp, workspace: '/storage/Users/alice/Download/com.dshm.dshmbeta',
    diag: (line) => diag.push(line),
  });
  check('registerFeedback 只注册 status/prepare 两个本地日志路由',
    registered !== null && routes.has('/dshm-feedback/status')
    && routes.has('/dshm-feedback/prepare') && !routes.has('/dshm-feedback/submit')
    && routes.size === 2);

  function fakeReq(method, body, token) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method;
    req.url = '/dshm-feedback/test';
    req.headers = { host: '127.0.0.1:3121', 'content-type': 'application/json' };
    if (token !== undefined) req.headers['x-dshm-token'] = token;
    req.socket = { remoteAddress: '127.0.0.1' };
    return req;
  }
  function fakeRes() {
    const chunks = [];
    return {
      destroyed: false, status: 0, headers: null, done: false,
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      end(data) { if (data) chunks.push(Buffer.from(data)); this.done = true; },
      json() { return JSON.parse(Buffer.concat(chunks).toString('utf8')); },
    };
  }
  const statusHandler = routes.get('/dshm-feedback/status').handler;
  const denied = fakeRes();
  await statusHandler(fakeReq('GET', undefined, undefined), denied);
  const allowed = fakeRes();
  await statusHandler(fakeReq('GET', undefined, 'host-secret-token'), allowed);
  check('反馈路由要求 loopback + host token，status 只返回飞书表单链接',
    denied.status === 401 && allowed.status === 200
    && allowed.json().ok === true && allowed.json().formUrl === FORM_URL
    && allowed.json().fields === undefined && allowed.json().osOptions === undefined);

  const prepareHandler = routes.get('/dshm-feedback/prepare').handler;
  const prepareRes = fakeRes();
  await prepareHandler(fakeReq('POST', {
    appVersion: '1.2.1 (1010042)', bundleName: 'com.dshm.dshmbeta', moduleName: 'entry',
    deviceModel: 'Mate80', osVersion: '7.0',
    deviceFacts: { brand: 'HUAWEI', model: 'Mate80', osFullName: 'OpenHarmony-7.0.0.130', form: 'desktop' },
  }, 'host-secret-token'), prepareRes);
  const prepared = prepareRes.json();
  const reportText = prepared.ok ? readFileSync(prepared.localPath, 'utf8') : '';
  const report = prepared.ok ? JSON.parse(reportText) : null;
  check('prepare 只生成本地脱敏日志并返回预览（无问题描述字段）',
    prepareRes.status === 200 && prepared.ok === true
    && prepared.name.startsWith('dshm-feedback-') && prepared.sizeBytes > 0
    && prepared.sections.length === 6 && prepared.sections.includes('版本')
    && prepared.sections.includes('系统信息') && prepared.sections.includes('环境')
    && prepared.sections.includes('工具') && prepared.sections.includes('插件情况')
    && prepared.sections.includes('最近日志') && !prepared.sections.includes('问题描述')
    && report !== null && report.userReport === undefined
    && report.version.app === '1.2.1 (1010042)'
    && report.version.core === '0.3.0-rc.4+dshm.50'
    && report.systemInfo.deviceModel === 'Mate80' && report.systemInfo.selectedSystemVersion === '7.0'
    && report.environment.runtime.nodeVersion === 'v26.13.0'
    && report.tools.toolchainEntries.includes('python')
    && report.plugins.userRows.includes('dshmarket')
    && report.logs.files['node-output.log'].includes('boot ok')
    && !reportText.includes('host-secret-token') && !reportText.includes('log-secret')
    && !reportText.includes('bearer-secret') && !reportText.includes('session=abc')
    && !reportText.includes('/storage/Users/alice'));
  const fallbackRes = fakeRes();
  await prepareHandler(fakeReq('POST', {
    appVersion: '1.2.1 (1010042)',
    deviceFacts: { model: 'FallbackPhone', osFullName: 'OpenHarmony-6.1.1.130' },
  }, 'host-secret-token'), fallbackRes);
  const fallback = fallbackRes.json();
  const fallbackReport = fallback.ok ? JSON.parse(readFileSync(fallback.localPath, 'utf8')) : null;
  check('prepare 缺省机型/系统版本时自动从 deviceFacts 推导',
    fallbackRes.status === 200 && fallbackReport !== null
    && fallbackReport.systemInfo.deviceModel === 'FallbackPhone'
    && fallbackReport.systemInfo.selectedSystemVersion === '6.1.1');
  const badPrepare = fakeRes();
  await prepareHandler(fakeReq('POST', {}, 'wrong-token'), badPrepare);
  check('prepare 拒绝错误 token', badPrepare.status === 401);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
}

if (failed > 0) {
  console.log(`FAILED: ${failed} 项`);
  process.exit(1);
}
console.log('OK：问题反馈（本地脱敏日志/飞书链接/简化 UI 与三端入口）检查通过');
