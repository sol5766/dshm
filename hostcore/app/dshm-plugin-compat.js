'use strict';

/**
 * 插件桥兼容层（宿主侧单源）。
 *
 * 【它解决什么】DSHM 的插件是**浏览器半边**插件（`lib/client.js`），能力全在原生壳注册的
 * `__DSHM_BRIDGES__` 桥方法上。今天的写法是每个插件各自写一遍
 *
 *     if (typeof b.readAloud === 'function') { b.readAloud(text) } else { b.shareText(text) }
 *
 * 三个后果：
 *   ① 探测逻辑散落各处，**哪些能力在哪种设备上可用**没有单源（entry/phone/tablet 三套壳的
 *      methodList 本来就不一样，见 tools/check-bridge-parity.mjs 的矩阵）；
 *   ② 失败被吞掉：插件不知道自己"降级了"，用户也看不到为什么按钮点了没反应；
 *   ③ 版本差异只能靠作者自己写死（`apiLevel >= 26` 之类），写错就是真机才炸。
 *
 * 【本模块的口径】
 *   · 一次 `createPluginCompat()` 拿到 `has / call / report`：调用**永不抛**，缺能力返回
 *     `{ ok:false, reason, fallback }`，`reason` 区分 `missing`（这台设备/这套壳没有）、
 *     `api-level`（系统版本不够）、`unknown`（名字拼错 / 未登记）三种；
 *   · 能力表 `PLUGIN_BRIDGE_CAPABILITIES` 是**唯一真源**：哪些能力三端都有、哪些只有
 *     桌面壳有、最低 API 是多少、降级用什么替代，都写在这里；门禁
 *     `tools/check-plugin-compat.mjs` 会拿它跟三个壳的 methodList 对账，防止两处漂移；
 *   · 宿主插件的 peer 版本差异复用 `dshm-compat.js` 的精确版本豁免口径：
 *     `engineIssue()` 只负责"判"（要不要豁免、豁免 token 长什么样），**写**仍交给上游。
 *
 * 【为什么是纯函数 + 注入】`main.js` 末尾会真的起 Host，PC 侧无法回归；本文件不 require
 * 任何宿主模块，桥对象、API 版本、核心版本都由调用方注入，所以门禁能在 Node 里跑全部分支。
 *
 * 【本文件不随包分发】它不在 `tools/place-host-app.mjs` 的 `FILES` 里，只作为**构建期单一
 * 真源**存在：页面里真正执行的是由这张表生成、注入到三个壳的 `PLUGIN_COMPAT_JS` 垫片，
 * `tools/check-plugin-compat.mjs` 负责把两者钉死。宿主侧若将来要用（例如插件面板直接展示
 * 能力报告），把本文件加进 `FILES` 并重跑 `place-host-app` 即可，不必改协议。
 *
 * @module dshm-plugin-compat
 */

/** 兼容层自身版本：插件/壳侧可据此判断行为差异（未来若改返回结构要升这个数）。 */
const COMPAT_VERSION = 2;

/**
 * 能力表。
 *
 * 字段：
 *   bridge    桥方法名（必须与壳的 methodList 逐字一致）
 *   shells    哪些壳注册了它：['entry'] / ['entry','phone','tablet']
 *   minApi    最低系统 API（缺省 0 = 不设限）
 *   fallback  缺能力时插件应有的降级说明（给人看，也进诊断报告）
 *   note      口径备注（为什么只有一端有）
 */
const PLUGIN_BRIDGE_CAPABILITIES = {
  // ── 设备能力与通用能力────────────────────────────────
  platformBackgroundTransfer: { bridge: 'platformBackgroundTransfer', shells: ['phone', 'tablet'], minApi: 0,
    fallback: '不显示后台传输状态' },
  probeOfficePreview: { bridge: 'probeOfficePreview', shells: ['phone', 'tablet'], minApi: 0,
    fallback: '不显示手持端系统预览按钮' },
  reportActiveSession: { bridge: 'reportActiveSession', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不更新当前会话' },
  titleButtonInset: { bridge: 'titleButtonInset', shells: ['entry', 'tablet'], minApi: 0,
    fallback: '标题栏不额外预留系统按钮空间' },
  allowTitleDrag: { bridge: 'allowTitleDrag', shells: ['entry', 'tablet'], minApi: 0,
    fallback: '不请求原生标题栏拖动' },
  tabletSafeArea: { bridge: 'tabletSafeArea', shells: ['tablet'], minApi: 0,
    fallback: '使用网页安全区' },
  openProjectAbout: { bridge: 'openProjectAbout', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不显示原生关于入口' },
  openWebAccountMenu: { bridge: 'openWebAccountMenu', shells: ['tablet'], minApi: 0,
    fallback: '退化为 WebUI 自身菜单' },
  readAloud: { bridge: 'readAloud', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供朗读入口（插件侧隐藏按钮）' },
  stopReadAloud: { bridge: 'stopReadAloud', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '朗读无法中止（不展示停止入口）' },
  shareText: { bridge: 'shareText', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为复制文本' },
  openFilePreview: { bridge: 'openFilePreview', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为在浏览器内打开链接' },
  openFileLocation: { bridge: 'openFileLocation', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供「在文件夹显示」' },
  openExternal: { bridge: 'openExternal', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为 window.open' },
  cloudSyncState: { bridge: 'cloudSyncState', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不展示云同步状态' },
  cloudSyncAction: { bridge: 'cloudSyncAction', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供云同步操作' },
  platformForm: { bridge: 'platformForm', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '按 desktop 布局兜底' },
  platformViewWidth: { bridge: 'platformViewWidth', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '回退到 window.innerWidth' },
  platformPcMode: { bridge: 'platformPcMode', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '按 false 兜底（不当成 PC 形态）' },
  platformHandheld: { bridge: 'platformHandheld', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '按 false 兜底' },
  platformPhysicalKeyboard: { bridge: 'platformPhysicalKeyboard', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '按 false 兜底（不假设有实体键盘）' },
  platformNetworkType: { bridge: 'platformNetworkType', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '返回空串（未知网络）' },
  requestSystemBack: { bridge: 'requestSystemBack', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不接管返回键' },
  deviceControlDiscover: { bridge: 'deviceControlDiscover', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不展示设备控制入口' },
  deviceControlProbe: { bridge: 'deviceControlProbe', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不展示设备控制入口' },
  deviceControlScanQr: { bridge: 'deviceControlScanQr', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为手输配对码' },
  platformOcrStart: { bridge: 'platformOcrStart', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供图片取字' },
  startNativeCapture: { bridge: 'startNativeCapture', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供原生截图' },
  cancelNativeCapture: { bridge: 'cancelNativeCapture', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供原生截图' },
  nativeCaptureState: { bridge: 'nativeCaptureState', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '视为未在截图' },
  takeNativeCapture: { bridge: 'takeNativeCapture', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供原生截图' },
  openThemeMode: { bridge: 'onThemeMode', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '跟随系统深浅色' },

  // ── 只有手机壳注册（折叠屏 / 相机扫码）────────────────────────────────────
  startScan: { bridge: 'startScan', shells: ['phone'], minApi: 0,
    fallback: '退化为手输或粘贴', note: '扫码入口只在手机壳' },
  platformSingleScreen: { bridge: 'platformSingleScreen', shells: ['phone'], minApi: 0,
    fallback: '按非单屏兜底', note: '折叠单屏判定只与手机壳相关' },

  // ── 原生面板 / 云同步入口 / 诊断钩子─────────────────────
  openWebPicker: { bridge: 'openWebPicker', shells: ['entry'], minApi: 0,
    fallback: '退化为 <input type=file webkitdirectory> 或手输路径', note: '手机壳没有原生目录选择面板' },
  updateWebPicker: { bridge: 'updateWebPicker', shells: ['entry'], minApi: 0,
    fallback: '无（只在原生面板打开期间有意义）' },
  closeWebPicker: { bridge: 'closeWebPicker', shells: ['entry'], minApi: 0,
    fallback: '无（只在原生面板打开期间有意义）' },
  openWebActionMenu: { bridge: 'openWebActionMenu', shells: ['entry'], minApi: 0,
    fallback: '退化为 WebUI 自身菜单', note: '手机壳走 WebUI 菜单' },
  openCloudSync: { bridge: 'openCloudSync', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为 cloudSyncState/Action 两桥的状态展示' },
  writeGlassDiag: { bridge: 'writeGlassDiag', shells: ['entry', 'tablet'], minApi: 0,
    fallback: '不写诊断（只影响沉浸材质排查）' },
  startPick: { bridge: 'startPick', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '退化为手输路径' },

  // ── 相机 / 云备份直达 / 活动主机 / 横向手势─────────────────────────
  startCamera: { bridge: 'startCamera', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供原生相机（退化为网页 input 拍照）' },
  openCloudBackupSettings: { bridge: 'openCloudBackupSettings', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供直达系统云空间/云同步列表' },
  openUiStyleSwitch: { bridge: 'openUiStyleSwitch', shells: ['phone'], minApi: 0,
    fallback: '不提供界面风格切换入口', note: '移动端界面风格切换只在手机壳' },
  platformActiveHost: { bridge: 'platformActiveHost', shells: ['phone'], minApi: 0,
    fallback: '按本机处理', note: '活动主机标识只在手机壳' },
  platformActiveHostName: { bridge: 'platformActiveHostName', shells: ['phone'], minApi: 0,
    fallback: '活动主机名留空', note: '活动主机标识只在手机壳' },
  platformSetActiveHost: { bridge: 'platformSetActiveHost', shells: ['phone'], minApi: 0,
    fallback: '不切换活动主机', note: '活动主机标识只在手机壳' },
  setHorizontalGesture: { bridge: 'setHorizontalGesture', shells: ['phone'], minApi: 0,
    fallback: '不接管横向内容手势', note: '横向手势阻塞标记只在手机壳' },
  openCompanion: { bridge: 'openCompanion', shells: ['entry'], minApi: 0,
    fallback: '不提供语音伴随悬浮条入口', note: '语音伴随（CompanionAbility）只在桌面壳声明' },
  headsetVoiceState: { bridge: 'headsetVoiceState', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不展示耳机语音状态' },
  headsetVoiceToggle: { bridge: 'headsetVoiceToggle', shells: ['entry', 'phone', 'tablet'], minApi: 0,
    fallback: '不提供耳机语音开关' }
};

/** 调用失败原因（插件侧可据此决定 UI 文案，不必自己解析字符串）。 */
const PLUGIN_COMPAT_REASON = {
  OK: 'ok',
  MISSING: 'missing',
  API_LEVEL: 'api-level',
  THREW: 'threw',
  UNKNOWN: 'unknown'
};

function entryOf(name) {
  return Object.prototype.hasOwnProperty.call(PLUGIN_BRIDGE_CAPABILITIES, name) ?
    PLUGIN_BRIDGE_CAPABILITIES[name] : undefined;
}

/**
 * 新建一个兼容层实例。
 *
 * @param {object} bridge  `__DSHM_BRIDGES__`（缺省从 globalThis 取；只读探测，不写回）
 * @param {object} [options]
 *   shell      'entry' | 'phone' | 'tablet'（缺省 'entry'：探测不到时按桌面壳口径，最保守的"都有"）
 *   apiLevel   系统 API（缺省 0 = 不做版本门禁）
 *   onWarn     (message) => void，缺省 console.warn —— 降级可观测
 */
function createPluginCompat(bridge, options) {
  const opts = options || {};
  const target = bridge !== undefined ? bridge : (typeof globalThis !== 'undefined' ? globalThis.__DSHM_BRIDGES__ : undefined);
  const shell = (opts.shell === 'phone' || opts.shell === 'tablet') ? opts.shell : 'entry';
  const apiLevel = typeof opts.apiLevel === 'number' && Number.isFinite(opts.apiLevel) ? opts.apiLevel : 0;
  const warnings = [];
  const onWarn = typeof opts.onWarn === 'function' ? opts.onWarn : (message) => { warnings.push(message); };

  function present(name) {
    return target !== undefined && target !== null && typeof target[name] === 'function';
  }

  /** 只探测，不调用。 */
  function has(name) {
    const entry = entryOf(name);
    if (entry === undefined) { return false; }
    if (entry.shells.indexOf(shell) < 0) { return false; }
    if (entry.minApi > 0 && apiLevel > 0 && apiLevel < entry.minApi) { return false; }
    return present(entry.bridge);
  }

  /**
   * 调用一个桥能力。**任何分支都不抛**：缺能力时返回结构化失败，插件据此降级。
   *
   * @returns {{ ok: boolean, value?: any, reason?: string, fallback?: string, error?: string }}
   */
  function call(name, ...args) {
    const entry = entryOf(name);
    if (entry === undefined) {
      onWarn(`插件桥兼容层：未知能力「${name}」，已忽略调用`);
      return { ok: false, reason: PLUGIN_COMPAT_REASON.UNKNOWN };
    }
    if (entry.shells.indexOf(shell) < 0) {
      onWarn(`插件桥兼容层：「${name}」在 ${shell} 壳上没有实现，走降级：${entry.fallback}`);
      return { ok: false, reason: PLUGIN_COMPAT_REASON.MISSING, fallback: entry.fallback };
    }
    if (entry.minApi > 0 && apiLevel > 0 && apiLevel < entry.minApi) {
      onWarn(`插件桥兼容层：「${name}」需要 API ${entry.minApi}（当前 ${apiLevel}），走降级：${entry.fallback}`);
      return { ok: false, reason: PLUGIN_COMPAT_REASON.API_LEVEL, fallback: entry.fallback };
    }
    if (!present(entry.bridge)) {
      onWarn(`插件桥兼容层：桥方法「${entry.bridge}」未注册，走降级：${entry.fallback}`);
      return { ok: false, reason: PLUGIN_COMPAT_REASON.MISSING, fallback: entry.fallback };
    }
    try {
      return { ok: true, value: target[entry.bridge](...args) };
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      onWarn(`插件桥兼容层：「${entry.bridge}」调用失败（${message}），走降级：${entry.fallback}`);
      // 桥在、但调用抛了：与'没这个能力'分开报（reason=threw），插件才能区分"不该有入口"和"调用失败"。
      return { ok: false, reason: PLUGIN_COMPAT_REASON.THREW, fallback: entry.fallback, error: message };
    }
  }

  /** 诊断报告：哪些能力在**这台设备 + 这套壳**上可用（插件面板/日志可直接展示）。 */
  function report() {
    const available = [];
    const degraded = [];
    for (const name of Object.keys(PLUGIN_BRIDGE_CAPABILITIES)) {
      const entry = PLUGIN_BRIDGE_CAPABILITIES[name];
      if (entry.shells.indexOf(shell) < 0) {
        degraded.push({ name, reason: PLUGIN_COMPAT_REASON.MISSING, fallback: entry.fallback });
        continue;
      }
      if (entry.minApi > 0 && apiLevel > 0 && apiLevel < entry.minApi) {
        degraded.push({ name, reason: PLUGIN_COMPAT_REASON.API_LEVEL, fallback: entry.fallback });
        continue;
      }
      if (!present(entry.bridge)) {
        degraded.push({ name, reason: PLUGIN_COMPAT_REASON.MISSING, fallback: entry.fallback });
        continue;
      }
      available.push(name);
    }
    return { compatVersion: COMPAT_VERSION, shell, apiLevel, available, degraded, warnings: warnings.slice() };
  }

  return { version: COMPAT_VERSION, has, call, report, warnings: () => warnings.slice() };
}

/**
 * 宿主插件的版本差异判定（**只判不写**；写交给 dshm-compat.js 的上游豁免通道）。
 *
 * 上游从 0.2.0-rc.1 起会拒绝 peerDependencies 锁其它 dsh 版本的插件，唯一出路是
 * 精确版本豁免。这里把"要不要豁免、豁免 token 是什么"算出来，供插件管理器提示用户。
 *
 * @param {object} manifest 插件 package.json（只读）
 * @param {object} runtime  { version: 当前 dsh 运行时版本 }
 * @returns {{ ok, needsExemption, token?, reason? }}
 */
function engineIssue(manifest, runtime) {
  const version = runtime && typeof runtime.version === 'string' ? runtime.version : '';
  if (version.length === 0) {
    return { ok: false, needsExemption: false, reason: '运行版本未知，无法判定（沿用上游默认）' };
  }
  const peers = manifest && manifest.peerDependencies ? manifest.peerDependencies : {};
  const range = typeof peers['@deepseek-ai/dsh'] === 'string' ? peers['@deepseek-ai/dsh'] : '';
  if (range.length === 0) {
    return { ok: true, needsExemption: false };
  }
  if (satisfies(version, range)) {
    return { ok: true, needsExemption: false };
  }
  const name = manifest && typeof manifest.name === 'string' ? manifest.name : '';
  return {
    ok: false,
    needsExemption: true,
    token: name.length > 0 ? `${name}@${version}` : version,
    reason: `插件声明的 peer 范围 ${range} 不包含当前运行时 ${version}`
  };
}

/**
 * 极简 semver 范围判定（只覆盖插件常见的几种写法）。
 *
 * 【为什么不全量实现 semver】仓里已有上游权威实现（dshm-compat.js 走的是上游
 * `evaluatePluginCompatibility`）。这里只为"要不要提示豁免"做粗判：支持的写法是
 * 精确版本、`^x.y.z`、`~x.y.z`、`>=x.y.z`、`*`；无法识别的范围一律按"不满足"返回 false，
 * 由上游最终裁决 —— 宁可多提示一次豁免，也不要漏掉。
 */
function satisfies(version, range) {
  const core = String(version).split('-')[0];
  const parts = core.split('.').map((value) => Number(value));
  if (parts.length < 3 || parts.some((value) => !Number.isFinite(value))) { return false; }
  const text = String(range).trim();
  if (text === '' || text === '*' || text === 'x') { return true; }
  if (text.startsWith('^')) {
    const want = text.slice(1).split('.').map((value) => Number(value));
    if (want.length < 3 || want.some((value) => !Number.isFinite(value))) { return false; }
    if (parts[0] !== want[0]) { return false; }
    /*
     * 0.x 的插入符**锁次版本**（npm 口径：^0.1.0 = >=0.1.0 <0.2.0，^0.0.3 锁补丁）。
     * 这里必须分开处理：按 1.x 的"次版本可以变大"去算，会把 ^0.1.0 判成满足 0.2.3，
     * 于是插件被静默跳过而兼容层还报"不欠豁免"——正是本模块要避免的漏判。
     */
    if (want[0] === 0) {
      if (parts[1] !== want[1]) { return false; }
      return want[1] === 0 ? parts[2] === want[2] : parts[2] >= want[2];
    }
    if (parts[1] !== want[1]) { return parts[1] > want[1]; }
    return parts[2] >= want[2];
  }
  if (text.startsWith('~')) {
    const want = text.slice(1).split('.').map((value) => Number(value));
    if (want.length < 3 || want.some((value) => !Number.isFinite(value))) { return false; }
    return parts[0] === want[0] && parts[1] === want[1] && parts[2] >= want[2];
  }
  if (text.startsWith('>=')) {
    const want = text.slice(2).split('.').map((value) => Number(value));
    if (want.length < 3) { return false; }
    return compare(parts, want) >= 0;
  }
  const exact = text.split('.').map((value) => Number(value));
  if (exact.length < 3 || exact.some((value) => !Number.isFinite(value))) { return false; }
  return compare(parts, exact) === 0;
}

function compare(a, b) {
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) { return a[index] > b[index] ? 1 : -1; }
  }
  return 0;
}

module.exports = {
  COMPAT_VERSION,
  PLUGIN_BRIDGE_CAPABILITIES,
  PLUGIN_COMPAT_REASON,
  createPluginCompat,
  engineIssue,
  satisfies
};
