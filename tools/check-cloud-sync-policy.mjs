#!/usr/bin/env node
/**
 * 门禁：云同步的**产品口径**不许被改回去。
 *
 * ① **不默认登录**：登录必须先弹确认框，用户点"登录"后才可拉起华为账号登录/授权页。
 *    entry / phone 两个壳的 `WebApp.ets` 都必须有 `confirmCloudLogin()`，
 *    且其内部是 `showAlertDialog` + 「取消 / 登录」两个按钮；确认文案须说明系统登录页与返回应用，
 *    Account Kit 请求必须使用 `forceLogin=true` 并校验 state，用户取消不得按登录失败提示。
 *
 * ② **恢复不覆盖本机**：`ImportRunner` 遇到目标已存在时必须
 *    "同内容幂等跳过 / 不同内容拒绝覆盖"，即"合并、按会话去重、保留本机"。
 *
 * ③ **账号显示必须脱敏**：`SyncEngine` 只暴露 `maskedUnionId`，不得把原始 unionId 给 UI。
 *
 * ④ **账号显示不是内部代号（docs/378）**：UI 一律读 `accountLabel`（昵称 / 匿名
 *    手机号 / 匿名邮箱），绝不把 `****abcd`（脱敏 UnionID）拼进 subtitle / hint；
 *    读不到资料时说人话「已登录」；状态桥必须把 `accountLabel` 序列化出去。
 *
 * ⑤ **权限面铁律**：读取账号展示名只能用 `profile` scope（官方《获取头像昵称》
 *    指南明文「此场景无需申请账号权限」）。`phone` / `email` /
 *    `quickLoginAnonymousPhone` 等需 AGC 单独审批的 scope 一律不接、不预留分支；
 *    也不申请 `permissions`（不取 authorizationCode / idToken）。
 *
 * ⑥ **确认框文案必须如实**：不能保留「不会获取头像、昵称等资料」的旧承诺，
 *    因为现在确实会请求一次 profile 授权。
 *
 * ⑦ **正式包报错不得出现 beta 身份（2026-11-06 用户口径）**：CLOUD_DISABLED 的
 *    可操作提示只会出现在 AGC 正式/邀请测试包里，出现另一套包名会让用户误判装错包。
 *    提示必须给出正确契约：容器 DSHM / 数据类型 sync_units / 12 列逐字一致。
 *
 * 用法：
 *   node tools/check-cloud-sync-policy.mjs
 *   node tools/check-cloud-sync-policy.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SHELLS = [
  'entry/src/main/ets/pages/WebApp.ets',
  'phone/src/main/ets/pages/WebApp.ets',
  /* 2026-11-12：pc 独立壳已于 2026-11-08 并入 entry（tablet+2in1），不再存在 pc/ 目录；
     留在这里会让本门禁 ENOENT 崩溃、整条云同步口径失去判据。 */
];
const IMPORT = 'platform/src/main/ets/sync/ImportRunner.ets';
const ENGINE = 'platform/src/main/ets/sync/SyncEngine.ets';
const STATE = 'platform/src/main/ets/sync/SyncState.ets';
const ACCOUNT = 'platform/src/main/ets/system/HuaweiCloud.ets';
const PANEL = 'platform/src/main/ets/view/CloudSyncSettings.ets';
/* R14（LOC-08）：原生面板文案已资源化到 platform HAR。确认框判据跟到 platform 资源值上
   （base 必须如实告知登录/授权页、返回本应用、profile 授权且无旧承诺；en_US 必须英文且非空），
   源码侧只判 showAlertDialog + 取消/登录/正文三个资源键，不能因为只剩 $r 就误判或无牙。 */
const PANEL_BASE = 'platform/src/main/resources/base/element/string.json';
const PANEL_EN = 'platform/src/main/resources/en_US/element/string.json';
const STORE = 'platform/src/main/ets/sync/SyncStore.ets';
const CONTRACT = 'platform/src/main/ets/sync/SyncContract.ets';
const PLUGIN_SRC = 'hostcore/plugins/dshm-cloud-sync/src/client.src.js';
const PLUGIN_LIB = 'hostcore/plugins/dshm-cloud-sync/lib/client.js';
const UI_FILES = [PANEL, PLUGIN_SRC, PLUGIN_LIB];
/* 确认框文案已资源化（2026-12-07 i18n 批次）：正文在 string.json 里，判据必须跟到资源值上，
   否则源码里只剩 $r(...) 键名，门禁会既误报（缺「取消」/缺返回应用）又失去变异体（改回旧承诺不判红）。 */
const SHELL_COPIES = ['entry/src/main/resources/base/element/string.json'];
/* phone 壳尚未资源化：同样是这套文案就以字面量判，见 judgeShell 的键名或字面量兜底。 */
const ALL = [...SHELLS, IMPORT, ENGINE, STATE, ACCOUNT, STORE, CONTRACT, ...UI_FILES, ...SHELL_COPIES];

function judgeShell(rel, src) {
  const out = [];
  const tag = rel.split('/')[0];
  const at = src.indexOf('private confirmCloudLogin(');
  if (at < 0) {
    out.push(`[${tag}] 缺 confirmCloudLogin()：登录必须在用户点击后弹确认框`);
    return out;
  }
  const body = src.slice(at, at + 1800);
  if (!/showAlertDialog\s*\(/.test(body)) out.push(`[${tag}] confirmCloudLogin 没有弹确认框`);
  if (!/desktop_common_cancel|['"]取消['"]/.test(body)) out.push(`[${tag}] 确认框缺「取消」按钮（用户必须能反悔）`);
  if (!/desktop_cloud_login_submit|['"]登录['"]/.test(body)) out.push(`[${tag}] 确认框缺「登录」按钮`);
  /* ⑥ 文案如实：旧承诺与 docs/378 的实际行为矛盾 */
  if (/不会获取头像/.test(body)) {
    out.push(`[${tag}] 确认框仍承诺「不会获取头像、昵称等资料」，与实际 profile 授权矛盾`);
  }
  /* ① 用户确认后必须如实告知交互式登录及返回应用 —— 正文在资源里，由 judgeConfirmCopy 判 */
  const copyInResources = /desktop_cloud_login_confirm/.test(body);
  if (!copyInResources && (!/系统会打开华为账号登录/.test(body) || !/返回本应用/.test(body))) {
    out.push(`[${tag}] 确认框没有说明系统登录/授权页及完成后返回应用`);
  }
  if (/不会获取头像/.test(body)) {
    out.push(`[${tag}] 确认框仍承诺「不会获取头像、昵称等资料」，与实际 profile 授权矛盾`);
  }
  if (!/result\.kind === SilentSignInKind\.CANCELED/.test(src)) {
    out.push(`[${tag}] 用户取消华为账号登录后未静默结束`);
  }
  /* ④ 登录后必须尽力读展示名，且回填中枢 */
  if (!/fetchAccountDisplayName\s*\(/.test(src)) {
    out.push(`[${tag}] 登录成功后未读取账号展示名`);
  }
  if (!/SyncEngine\.adoptAccountLabel\s*\(/.test(src)) {
    out.push(`[${tag}] 未把账号展示名回填 SyncEngine`);
  }
  return out;
}

/* R14-10（LOC-09）：sync/* 用户可见文案已迁到 platform HAR 资源。
   判据跟到「资源键 + 资源值」：源码必须引用对应 platform_sync_* 键，
   base 必须保留真实口径（拒绝覆盖 / 已登录兜底 / 本地表名称 / 实施变更到生产环境 / 非 beta），
   en_US 必须非空且无中文。只改源码字面量或只改资源都能判红。 */
function judgeImport(src, baseOverride, enOverride) {
  const out = [];
  const baseSrc = baseOverride ?? readFileSync(join(ROOT, PANEL_BASE), 'utf8');
  const enSrc = enOverride ?? readFileSync(join(ROOT, PANEL_EN), 'utf8');
  const key = 'platform_sync_import_conflict_no_overwrite';
  const keyRef = new RegExp('UnitOutcome\\.FAILED,\\s*t\\(undefined,\\s*\\$r\\(\'app\\.string\\.' + key + '\'\\)');
  if (!keyRef.test(src)) {
    out.push('[ImportRunner] 丢了"内容不同拒绝覆盖本机"的拒绝分支（须 UnitOutcome.FAILED + app.string.' + key + '）');
  }
  const zh = stringValue(baseSrc, key);
  const en = stringValue(enSrc, key);
  if (!/本机已有内容不同/.test(zh) || !/不覆盖/.test(zh)) {
    out.push('[strings] ' + key + ' 中文口径不再是「本机已有内容不同的会话文件（不覆盖）」');
  }
  if (en.length === 0 || /[\u4e00-\u9fff]/.test(en) || !/not overwritten/i.test(en)) {
    out.push('[strings] ' + key + ' 英文缺失、含中文或丢了 not overwritten');
  }
  if (!/SKIPPED/.test(src)) out.push('[ImportRunner] 丢了"同内容幂等跳过"');
  if (!/unions?|sessionId/.test(src)) out.push('[ImportRunner] 找不到按会话去重的键');
  return out;
}

function judgeEngine(src, baseOverride, enOverride) {
  const out = [];
  const baseSrc = baseOverride ?? readFileSync(join(ROOT, PANEL_BASE), 'utf8');
  const enSrc = enOverride ?? readFileSync(join(ROOT, PANEL_EN), 'utf8');
  /* ③ 原始 unionId 仍必须只以脱敏形态存在 */
  if (!/maskedUnionId/.test(src)) out.push('[SyncEngine] 没有 maskedUnionId 字段');
  if (!/maskUnionId\s*\(/.test(src)) out.push('[SyncEngine] 未对 unionId 做脱敏');
  /* ④ accountLabel 链路 */
  if (!/accountLabel:\s*string/.test(src)) out.push('[SyncEngine] 状态里没有 accountLabel 字段');
  if (!/static adoptAccountLabel\s*\(/.test(src)) out.push('[SyncEngine] 缺 adoptAccountLabel()');
  const key = 'platform_sync_account_label_fallback';
  const fallbackRef = new RegExp('SyncEngine\\.accountLabel\\.length > 0 \\? SyncEngine\\.accountLabel\\s*:\\s*' +
    't\\(undefined,\\s*\\$r\\(\'app\\.string\\.' + key + '\'\\)');
  if (!fallbackRef.test(src)) {
    out.push('[SyncEngine] 丢了「读不到资料就显示已登录、不退回 ****abcd」的兜底（须走 app.string.' + key + '）');
  }
  const zh = stringValue(baseSrc, key);
  const en = stringValue(enSrc, key);
  if (zh !== '已登录') {
    out.push('[strings] ' + key + ' 中文必须是「已登录」——不得是 ****abcd 之类的内部代号');
  }
  if (en.length === 0 || /[\u4e00-\u9fff]/.test(en) || !/signed in/i.test(en)) {
    out.push('[strings] ' + key + ' 英文缺失、含中文或丢了 Signed in');
  }
  return out;
}

function judgeState(src) {
  const out = [];
  if (!/,"accountLabel":/.test(src)) {
    out.push('[SyncState] 状态桥没有把 accountLabel 序列化给网页插件');
  }
  return out;
}

function stringValue(src, name) {
  const re = new RegExp('"name":\\s*"' + name + '",\\s*"value":\\s*"((?:[^"\\\\]|\\\\.)*)"');
  const m = re.exec(src);
  return m === null ? '' : m[1];
}

function judgePanelLogin(src, baseOverride) {
  const out = [];
  const at = src.indexOf('private confirmSignIn(): void {');
  const body = at < 0 ? '' : src.slice(at, at + 1400);
  if (at < 0 || !/showAlertDialog\s*\(/.test(body)
    || !/app\.string\.platform_sync_cancel/.test(body)
    || !/app\.string\.platform_sync_login['"]/.test(body)
    || !/app\.string\.platform_sync_login_confirm/.test(body)) {
    out.push('[CloudSyncSettings] 原生登录入口缺少交互式告知与可取消确认框');
  }
  const baseSrc = baseOverride ?? readFileSync(join(ROOT, PANEL_BASE), 'utf8');
  const enSrc = readFileSync(join(ROOT, PANEL_EN), 'utf8');
  const copy = stringValue(baseSrc, 'platform_sync_login_confirm');
  const copyEn = stringValue(enSrc, 'platform_sync_login_confirm');
  if (copy.length === 0 || !/系统会打开华为账号登录\/授权页面/.test(copy) || !/返回本应用/.test(copy)
    || !/profile/.test(copy) || /不会获取头像/.test(copy)) {
    out.push('[CloudSyncSettings] 确认框（platform_sync_login_confirm）未如实说明系统登录/授权页、返回本应用与 profile 授权');
  }
  if (copyEn.length === 0 || !/Huawei Account/i.test(copyEn) || !/return to this app/i.test(copyEn)
    || /[\u4e00-\u9fff]/.test(copyEn)) {
    out.push('[CloudSyncSettings] 确认框英文文案（platform_sync_login_confirm en_US）缺失或仍含中文');
  }
  if (!/onLogin:\s*\(\): void => \{\s*this\.confirmSignIn\(\);/.test(src)) {
    out.push('[CloudSyncSettings] 原生登录按钮绕过确认框');
  }
  if (!/result\.kind !== SilentSignInKind\.CANCELED/.test(src)) {
    out.push('[CloudSyncSettings] 原生面板没有静默处理用户取消');
  }
  const appearAt = src.indexOf('aboutToAppear(): void {');
  const appearEnd = appearAt < 0 ? -1 : src.indexOf('\n  }', appearAt);
  const appearBody = appearAt < 0 || appearEnd < 0 ? '' : src.slice(appearAt, appearEnd);
  if (appearBody.includes('this.signIn();') || !appearBody.includes('this.confirmSignIn();')) {
    out.push('[CloudSyncSettings] autoLogin 信号绕过交互确认框');
  }
  return out;
}

function judgeUi(rel, src) {
  const out = [];
  const tag = rel.split('/').pop();
  if (src.includes('云同步功能开发中，后续开放')) {
    if (/maskedUnionId|accountLabel/.test(src)) out.push(`[${tag}] 开发中占位仍展示账号信息`);
    if (/华为账号登录|上传本机数据|拉取并导入|开启云同步/.test(src)) {
      out.push(`[${tag}] 开发中占位仍暴露云同步交互入口`);
    }
    return out;
  }
  /* ④ 三处 UI 都不许再拼 maskedUnionId（含资源化后的 trf/platform_sync_account_line 形态） */
  if (/subtitle:.*maskedUnionId|hint:.*maskedUnionId|华为账号 \$\{this\.engineState\.maskedUnionId\}|platform_sync_account_line[^\n]*maskedUnionId|account\.label['"]?\s*:[^\n]*maskedUnionId|account\.label',\s*\{\s*label:\s*state\.maskedUnionId/.test(src)) {
    out.push(`[${tag}] 账号显示又退回 ****abcd（脱敏 UnionID）`);
  }
  if (!/accountLabel/.test(src)) {
    out.push(`[${tag}] 没有消费 accountLabel`);
  }
  return out;
}

function judgeAccount(src) {
  const out = [];
  /* ⑤ 只看 scopes 赋值行，不误伤注释里对这些词的说明 */
  const m = /request\.scopes\s*=\s*\[([^\]]*)\]/.exec(src);
  if (m === null) {
    out.push('[HuaweiCloud] 找不到 request.scopes 赋值（展示名读取链路被改掉了？）');
  } else {
    const list = m[1];
    if (!/'profile'/.test(list)) out.push('[HuaweiCloud] scopes 没有 profile（拿不到昵称/匿名手机号）');
    if (/'(phone|email|quickLoginAnonymousPhone|riskLevel|realNameAgeRange)'/.test(list)) {
      out.push('[HuaweiCloud] 申请了需要 AGC 审批的 scope：违反「没有的权限就不要接入」');
    }
  }
  if (/request\.permissions\s*=/.test(src)) {
    out.push('[HuaweiCloud] 设置了 permissions：会拿到 authorizationCode / idToken，违反凭据纪律');
  }
  /* 二次脱敏必须存在，且不出口明文 */
  if (!/export function maskAccountLabel\s*\(/.test(src)) {
    out.push('[HuaweiCloud] 缺 maskAccountLabel()：不能把上游返回值直接上 UI');
  }
  if (!/request\.forceLogin\s*=\s*true/.test(src)) {
    out.push('[HuaweiCloud] 用户确认后的登录未设置 forceLogin=true');
  }
  if (!/if\s*\(\s*(?:returned|returnedState)\s*!==\s*String\(request\.state\)\s*\)/.test(src)) {
    out.push('[HuaweiCloud] 没有校验登录响应 state');
  }
  if (!/code === 1001502012/.test(src) || !/SilentSignInKind\.CANCELED/.test(src)) {
    out.push('[HuaweiCloud] 没有将 Account Kit 用户取消码映射为 CANCELED');
  }
  return out;
}

/** ⑦ 正式包的 CLOUD_DISABLED 提示：不带 beta 身份，且给出正确的云侧契约。 */
function judgeStore(src, baseOverride, enOverride) {
  const out = [];
  const at = src.indexOf('function syncHint(');
  if (at < 0) { out.push('[SyncStore] 找不到 CLOUD_DISABLED 可操作提示（syncHint）'); return out; }
  const body = src.slice(at, at + 3600);
  const baseSrc = baseOverride ?? readFileSync(join(ROOT, PANEL_BASE), 'utf8');
  const enSrc = enOverride ?? readFileSync(join(ROOT, PANEL_EN), 'utf8');
  const zhKey = 'platform_sync_hint_cloud_disabled';
  const internalKey = 'platform_sync_hint_internal_error';
  const zhHint = stringValue(baseSrc, zhKey);
  const zhInternal = stringValue(baseSrc, internalKey);
  const enHint = stringValue(enSrc, zhKey);
  const enInternal = stringValue(enSrc, internalKey);
  if (!/app\.string\.platform_sync_hint_cloud_disabled/.test(body)
    || !/app\.string\.platform_sync_hint_internal_error/.test(body)) {
    out.push('[SyncStore] CLOUD_DISABLED / UNKNOWN_ERROR 提示必须来自 platform 资源（app.string.platform_sync_hint_*）');
  }
  if (/dshmbeta|beta\s*包|Beta\s*包/i.test(body + '\n' + zhHint + '\n' + zhInternal + '\n' + enHint + '\n' + enInternal)) {
    out.push('[SyncStore] 正式包报错里出现 beta 包名/身份（用户会误判装错包）');
  }
  if (!/本地表名称/.test(zhHint) || !/local table name/i.test(enHint)) {
    out.push('[SyncStore] 提示没有区分「本地表名称」与「数据类型名称」——数据类产品名有字符校验，会误导用户去改本地表名');
  }
  /*
   * 云侧配置必须**同源于 SyncContract**（2026-12-09 起）：提示里若再写一份字面量，
   * 换自建 AGC 项目 / 换容器后提示就会指向一个不存在的配置，把人带偏。
   * R14-10：参数已移入资源化 tf(...) 的实参数组，判据跟到实参数组（不能用 fallback 里的同名符号充数）。
   */
  const cloudCall = /app\.string\.platform_sync_hint_cloud_disabled'\),\s*\[([^\]]*)\]/.exec(body);
  const argList = cloudCall === null ? '' : cloudCall[1];
  if (cloudCall === null) {
    out.push('[SyncStore] CLOUD_DISABLED 提示必须以 tf(..., [pkg, SYNC_CONTAINER, ...]) 同源传参');
  }
  for (const sym of ['SYNC_CONTAINER', 'SYNC_CLOUD_OBJECT_TYPE', 'SYNC_TABLE_NAME', 'SYNC_COLUMNS']) {
    if (!new RegExp(`\\b${sym}\\b`).test(argList)) {
      out.push(`[SyncStore] 提示没有引用契约常量 ${sym}（云侧配置必须与 SyncContract 同源，不许另写一份）`);
    }
  }
  if (!/实施变更到生产环境|重新部署/.test(zhHint)) {
    out.push('[SyncStore] 提示里没有「实施变更到生产环境」（正式 release 包连生产环境，不实施不生效）');
  }
  if (!/deploy changes to production/i.test(enHint)) {
    out.push('[strings] platform_sync_hint_cloud_disabled 英文丢了 deploy changes to production');
  }
  if (zhHint.length === 0 || enHint.length === 0 || enInternal.length === 0) {
    out.push('[strings] syncHint 资源（platform_sync_hint_*）中英文不得为空');
  }
  if (/[\u4e00-\u9fff]/.test(enHint + '\n' + enInternal)) {
    out.push('[strings] syncHint 英文资源仍含中文');
  }
  /* 占位必须与代码传入的 6 个参数一一对应，否则提示会把配置名拼丢 */
  for (const [name, value] of [['base', zhHint], ['en_US', enHint]]) {
    for (let i = 1; i <= 6; i++) {
      if (!value.includes('%' + i + '$')) {
        out.push(`[strings] platform_sync_hint_cloud_disabled ${name} 缺少占位 %${i}$s`);
      }
    }
  }
  return out;
}

function judgeConfirmCopy(src) {
  const out = [];
  const m = /"name":\s*"desktop_cloud_login_confirm",\s*"value":\s*"((?:[^"\\]|\\.)*)"/.exec(src);
  if (m === null) {
    out.push('[strings] 找不到 desktop_cloud_login_confirm 的正文');
    return out;
  }
  const copy = m[1];
  if (/不会获取头像/.test(copy)) {
    out.push('[strings] 确认框仍承诺「不会获取头像、昵称等资料」，与实际 profile 授权矛盾');
  }
  if (!/系统会打开华为账号登录/.test(copy)) {
    out.push('[strings] 确认框没有说明会打开华为账号登录/授权页面');
  }
  if (!/返回本应用/.test(copy)) {
    out.push('[strings] 确认框没有说明完成后返回本应用');
  }
  return out;
}

/**
 * 契约本身（`SyncContract.ets`）：12 列 / 主键 unit_id / payload=Asset / 无 NOT NULL /
 * 云侧数据类型名合法。它是云侧配置的唯一事实源，错了就是"同步失败但编译通过"。
 */
function judgeContract(src) {
  const out = [];
  if (!/SYNC_CONTAINER: string = 'DSHM'/.test(src)) out.push('[SyncContract] 容器名不是 DSHM');
  if (!/SYNC_TABLE_NAME: string = 'sync_units'/.test(src)) out.push('[SyncContract] 本地表名不是 sync_units');
  if (!/SYNC_COLUMN_COUNT: number = 12/.test(src)) out.push('[SyncContract] 列数不是 12');
  if (!/name: 'workspace_id'/.test(src)) out.push('[SyncContract] 缺 workspace_id 列');
  if (!/name: 'payload', type: SyncColumnType\.ASSET/.test(src)) out.push('[SyncContract] payload 必须是 Asset');
  if (!/name: 'unit_id'[\s\S]{0,80}primaryKey: true/.test(src)) out.push('[SyncContract] unit_id 必须是端侧去重主键');
  if (!/SYNC_CLOUD_OBJECT_TYPE: string = '[A-Za-z0-9]+'/.test(src)) {
    out.push('[SyncContract] 云侧数据类型名不是纯字母数字（含下划线会让 AnalysisSchema 报 -1003）');
  }
  const defAt = src.indexOf('function columnDef(');
  const defBody = defAt < 0 ? '' : src.slice(defAt, defAt + 400);
  if (defAt < 0) {
    out.push('[SyncContract] 找不到 columnDef()（列定义必须由契约统一生成）');
  } else if (/NOT NULL/.test(defBody)) {
    out.push('[SyncContract] 列定义里出现 NOT NULL（官方明文：端云同步不接受）');
  }
  if (!/export function contractProblems\s*\(/.test(src)) {
    out.push('[SyncContract] 缺 contractProblems() 自检（契约漂移必须在开库前拦住）');
  }
  return out;
}

function judgeFile(rel, src) {
  if (SHELL_COPIES.includes(rel)) return judgeConfirmCopy(src);
  if (SHELLS.includes(rel)) return judgeShell(rel, src);
  if (rel === PANEL) return [...judgePanelLogin(src), ...judgeUi(rel, src)];
  if (rel === IMPORT) return judgeImport(src);
  if (rel === ENGINE) return judgeEngine(src);
  if (rel === STATE) return judgeState(src);
  if (rel === ACCOUNT) return judgeAccount(src);
  if (rel === STORE) return judgeStore(src);
  if (rel === CONTRACT) return judgeContract(src);
  if (UI_FILES.includes(rel)) return judgeUi(rel, src);
  return [];
}

const texts = {};
const problems = [];
for (const rel of ALL) {
  texts[rel] = readFileSync(join(ROOT, rel), 'utf8');
  for (const p of judgeFile(rel, texts[rel])) problems.push(p);
}

if (!process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    console.error(`❌ 云同步产品口径被破坏（${problems.length} 处）：`);
    for (const p of problems) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log('✅ 通过：登录须经确认框（可取消）、恢复不覆盖本机、账号显示非内部代号、只用 profile scope、确认框文案如实。');
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
let ok = problems.length === 0;
console.log(`  基线：${problems.length} 处问题（应为 0）`);
for (const p of problems) console.log(`     · ${p}`);

const arms = [
  ['entry 去掉确认框（改成启动即登录）', SHELLS[0],
    (s) => s.replace('private confirmCloudLogin(', 'private confirmCloudLoginRemoved(')],
  ['entry 去掉「取消」按钮（用户无法反悔）', SHELLS[0],
    (s) => {
      const at = s.indexOf('private confirmCloudLogin(');
      return s.slice(0, at) + s.slice(at).replace("value: $r('app.string.desktop_common_cancel')",
        "value: $r('app.string.desktop_common_close')");
    }],
  ['ImportRunner 把"拒绝覆盖"改成"覆盖"', IMPORT,
    (s) => s.replace("UnitOutcome.FAILED, t(undefined, $r('app.string.platform_sync_import_conflict_no_overwrite')",
      "UnitOutcome.OK, t(undefined, $r('app.string.platform_sync_import_conflict_no_overwrite')")],
  ['确认框恢复「不获取资料」的旧承诺（说谎）', SHELL_COPIES[0],
    (s) => s.replace('应用还会请求资料授权以显示昵称或脱敏手机号',
      '本应用不会获取头像、昵称等资料')],
  ['原生面板把账号显示退回 ****abcd', PANEL,
    (s) => s.replace('this.trf($r(\'app.string.platform_sync_account_line\'), [this.engineState.accountLabel])',
      'this.trf($r(\'app.string.platform_sync_account_line\'), [this.engineState.maskedUnionId])')],
  ['原生面板 autoLogin 绕过确认框', PANEL,
    (s) => {
      const at = s.indexOf('aboutToAppear(): void {');
      return s.slice(0, at) + s.slice(at).replace('this.confirmSignIn();', 'this.signIn();');
    }],
  ['网页插件把账号显示退回 ****abcd', PLUGIN_SRC,
    (s) => s.replace("children: t('section.status')", "children: state.maskedUnionId")],
  ['HuaweiCloud 越权申请 phone scope', ACCOUNT,
    (s) => s.replace("request.scopes = ['profile'];", "request.scopes = ['profile', 'phone'];")],
  ['华为登录退回静默模式', ACCOUNT,
    (s) => s.replace('request.forceLogin = true;', 'request.forceLogin = false;')],
  ['华为登录删除响应 state 校验', ACCOUNT,
    (s) => s.replace('if (returnedState !== String(request.state)) {', 'if (returnedState === String(request.state)) {')],
  ['entry 确认框隐去登录页返回路径', SHELL_COPIES[0],
    (s) => s.replace('完成后返回本应用。', '完成后继续。')],
  ['HuaweiCloud 顺手取 authorizationCode', ACCOUNT,
    (s) => s.replace("request.scopes = ['profile'];", "request.scopes = ['profile'];\n    request.permissions = ['serviceauthcode'];")],
  ['SyncEngine 去掉「已登录」兜底（回到内部代号）', ENGINE,
    (s) => s.replace('t(undefined, $r(\'app.string.platform_sync_account_label_fallback\'), "Signed in")',
      'maskUnionId(SyncEngine.unionId)')],
  ['SyncState 停止序列化 accountLabel', STATE,
    (s) => s.replace('+ `,"accountLabel":${JSON.stringify(st.accountLabel)}`', '+ ``')],
  ['SyncStore 提示脱离契约另写一份云侧配置', STORE,
    (s) => s.replace('[pkg, SYNC_CONTAINER, SYNC_CLOUD_OBJECT_TYPE, SYNC_TABLE_NAME, String(SYNC_COLUMNS.length), fieldList]',
      "[pkg, 'DSHM', SYNC_CLOUD_OBJECT_TYPE, SYNC_TABLE_NAME, String(SYNC_COLUMNS.length), fieldList]")],
  ['SyncStore 绕过 platform 资源直接引用别的键', STORE,
    (s) => s.replace("tf(undefined, $r('app.string.platform_sync_hint_cloud_disabled')",
      "tf(undefined, $r('app.string.platform_sync_enabled')")],
  ['SyncContract 把 payload 从 Asset 降级成 TEXT', CONTRACT,
    (s) => s.replace("name: 'payload', type: SyncColumnType.ASSET", "name: 'payload', type: SyncColumnType.TEXT")],
  ['SyncContract 偷偷给列加 NOT NULL', CONTRACT,
    (s) => s.replace('return `${c.name} ${c.type}${c.primaryKey ? \' PRIMARY KEY\' : \'\'}`;',
      () => 'return `${c.name} ${c.type} NOT NULL${c.primaryKey ? \' PRIMARY KEY\' : \'\'}`;')],
  ['SyncContract 云侧数据类型名带下划线', CONTRACT,
    (s) => s.replace("SYNC_CLOUD_OBJECT_TYPE: string = 'dshmsyncunits'", "SYNC_CLOUD_OBJECT_TYPE: string = 'dshm_sync_units'")],
];
for (const [label, rel, mutate] of arms) {
  const mutated = mutate(texts[rel]);
  const reds = mutated === texts[rel] ? [] : judgeFile(rel, mutated);
  const red = reds.length > 0;
  if (!red) ok = false;
  console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${mutated === texts[rel] ? '变异未生效' : `判红（${reds.length} 处）`}`);
}
console.log(ok ? '' : '');
/* R14：资源侧也要有牙——把 platform 确认框 base 里的「返回本应用」删掉必须判红；
   把 en_US 正文换成中文必须判红（防止资源化后门禁只剩键名检查）。 */
{
  const baseRes = readFileSync(join(ROOT, PANEL_BASE), 'utf8');
  const enRes = readFileSync(join(ROOT, PANEL_EN), 'utf8');
  const armsRes = [
    ['platform 确认框资源隐去登录页返回路径', baseRes, (s) => s.replace('完成后返回本应用。', '完成后继续。'),
      (m) => judgePanelLogin(texts[PANEL], m)],
    ['platform 确认框资源退回「不获取资料」旧承诺', baseRes,
      (s) => s.replace('应用还会请求 profile 授权以显示昵称或脱敏手机号/邮箱；可以取消，取消后不会登录。',
        '应用不会获取头像、昵称等资料；可以取消。'),
      (m) => judgePanelLogin(texts[PANEL], m)],
    ['platform 资源把「拒绝覆盖」口径改成覆盖本机', baseRes,
      (s) => s.replace('本机已有内容不同的会话文件（不覆盖）', '本机已有内容不同的会话文件（覆盖）'),
      (m) => judgeImport(texts[IMPORT], m)],
    ['platform 资源 en 把冲突文案换成中文', enRes,
      (s) => s.replace('A different session file already exists locally (not overwritten)', '本机已有内容不同的会话文件（不覆盖）'),
      (m) => judgeImport(texts[IMPORT], undefined, m)],
    ['platform 资源把账号兜底退回脱敏内部代号', baseRes,
      (s) => s.replace('"name": "platform_sync_account_label_fallback",\n      "value": "已登录"',
        '"name": "platform_sync_account_label_fallback",\n      "value": "****abcd"'),
      (m) => judgeEngine(texts[ENGINE], m)],
    ['platform 资源 en 把账号兜底换成中文', enRes,
      (s) => s.replace('"name": "platform_sync_account_label_fallback",\n      "value": "Signed in"',
        '"name": "platform_sync_account_label_fallback",\n      "value": "已登录"'),
      (m) => judgeEngine(texts[ENGINE], undefined, m)],
    ['platform 资源把 beta 包名写回正式包报错', baseRes,
      (s) => s.replace('AGC 已为 %1$s 开启云空间服务并启用端云同步，且已配置本应用签名证书指纹；',
        '使用 AGC 正式包 %1$s —— beta 包 com.dshm.dshmbeta 未在 AGC 注册，必然禁用；'),
      (m) => judgeStore(texts[STORE], m)],
    ['platform 资源把提示退回「数据类型名称 = 本地表名」旧错误口径', baseRes,
      (s) => s.replace('「本地表名称」必须填 %4$s；', '数据类型名称必须为 %4$s；'),
      (m) => judgeStore(texts[STORE], m)],
    ['platform 资源删掉「实施变更到生产环境」', baseRes,
      (s) => s.replace('须「实施变更到生产环境」', '须「保存配置」'),
      (m) => judgeStore(texts[STORE], m)],
    ['platform 资源 en 的提示混入中文', enRes,
      (s) => s.replace('deploy changes to production', '实施变更到生产环境'),
      (m) => judgeStore(texts[STORE], undefined, m)],
  ];
  for (const [label, src, mutate, judge] of armsRes) {
    const m = mutate(src);
    const reds = m === src ? [] : judge(m);
    const red = reds.length > 0;
    if (!red) ok = false;
    console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${m === src ? '变异未生效' : `判红（${reds.length} 处）`}`);
  }
  if (/[\u4e00-\u9fff]/.test(stringValue(readFileSync(join(ROOT, PANEL_EN), 'utf8'), 'platform_sync_login_confirm'))) ok = false;
}
console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败（门禁没牙）。');
process.exit(ok ? 0 : 3);
