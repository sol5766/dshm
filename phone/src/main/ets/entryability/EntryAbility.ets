/*
 * Copyright (c) 2026 Huawei Device Co., Ltd.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * 应用唯一的 UIAbility：既承载主窗，也承载每一个会话窗（D1 §7.7.5 / §7.7.5b）。
 *
 * 实例模型（与 platform/window/WindowRegistry.ets 的文件头注释配套阅读）：
 *   module.json5 里 launchType = specified，配合 AppAbilityStage.onAcceptWant 的 key 方案，
 *   得到「一个会话一个实例、其余一切复用同一个主实例」。**所有实例同进程**，所以
 *   appstate 的模块级单例（连接池 / 会话状态机 / 待发队列）天然被所有窗口共享——
 *   这是 §7.7.5b 验收点「开 3 个窗口仍只有 1 条 mux 连接、1 条 $events」的实现基础。
 *   本文件因此**不做任何连接或会话状态**：窗口只是视图，这不是自律，而是分层的硬边界。
 *
 * 本文件负责四件事：
 *   1. 启动参数 → AppStorage（能力层与页面之间的约定交接通道，见 applyLaunchParams）；
 *   2. 窗口台账登记/注销（RuntimeSingleton 是「一个共享运行时而共享单例」的证据面，
 *      登记必须准确，宁可日志报警也不要漏登记）；
 *   3. 窗口记忆（仅主窗）：几何恢复与节流落盘；
 *   4. 窗口生命周期里**只清理本实例自己的东西**——关任一窗口不得影响其他窗口。
 */

import { AbilityConstant, bundleManager, common, Configuration, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { commonEventManager } from '@kit.BasicServicesKit';
import { appRecovery } from '@kit.AbilityKit';
import { process, util } from '@kit.ArkTS';
import fs from '@ohos.file.fs';
import {
  BundledCoreVerification,
  DshHost,
  HostModulePaths,
  HostStartResult,
  NodeRuntime,
  OpResult,
  probeNativeBindings,
  preverifyBundledCore,
  resolveHostDataDir,
  resolveHostModulePaths
} from 'hostruntime';
// HMS 语音识别桥（ArkTS 侧）：轮询 Host 写的请求文件并调 speechRecognizer
import { startHmsSpeechBridge, requestSpeechProbe } from '../speech/HmsSpeechBridge';
// 桌面卡片推送器（docs/178）：轮询宿主写出的 card-state.json → formProvider.updateForm
import { BackgroundTransfer } from 'platform';
import { startCardStateWatcher } from '../system/CardStateWatcher';
import {
  ensureLegacyEntryStorageMigration,
  initialLegacyStorageMigrationResult,
  LegacyStorageMigrationResult
} from '../system/LegacyStorageMigration';
import { emitter } from '@kit.BasicServicesKit';
import { window } from '@kit.ArkUI';
import { wantConstant } from '@kit.AbilityKit';
import { distributedDataObject, commonType } from '@kit.ArkData';
import { fileUri } from '@kit.CoreFileKit';
import {
  applyThemeMode,
  EVENT_HOST_CONNECTED,
  EVENT_KEY_HOST_TOKEN,
  EVENT_KEY_HOST_URL,
  followScreenRotationOnHandheld,
  applyFoldableOrientation,
  releaseFoldableOrientation,
  HostStore,
  isHandheldForm,
  KeepAlive,
  HeadsetVoiceController,
  KEY_ACTIVE_HOST_ID,
  KEY_ACTIVE_HOST_NAME,
  KEY_APP_FOREGROUND,
  KEY_APP_FOREGROUND_ACTIVE,
  KEY_ACCOUNT_BROWSER_LOGIN,
  KEY_LOCAL_HOST_WORKSPACE,
  KEY_NATIVE_DARK,
  KEY_THEME_MODE,
  KEY_UI_STYLE,
  KEY_UI_STYLE_NOTICE,
  UI_STYLE_POLICY_VERSION,
  LocalPrefs,
  NotificationCenter,
  parseWindowParams,
  PARAM_SESSION_ID,
  PARAM_TITLE,
  readDeviceFacts,
  registerWindow,
  relabelWindow,
  restoreFolderGrants,
  SecretLoadState,
  ThemeMode,
  UiStyle,
  unregisterWindow,
  windowCount,
  WindowKind,
  WindowMemory,
  WindowParams,
  windowChromeFor,
  statusBarOwnedByApp,
  SYSTEM_BAR_HANDOFF_BG,
} from 'platform';
import type { NotificationDraft, RememberedHost, RememberedToken } from 'platform';
import { assertNoSensitiveContent, notificationFor, SessionHub } from 'appstate';
import type { NotifyHooks, NotifyInput } from 'appstate';

const DOMAIN = 0x0000;
/** 本文件新增日志的 tag；既有日志沿用 'testTag' 不动，避免无意义的 diff 噪音 */
const TAG: string = 'entry/ability';

/** 整机冷启动后要拉起的 ability（见 module.json5 的 abilities 段） */
const ENTRY_ABILITY_NAME: string = 'EntryAbility';
/** DeepSeek 账号授权完成页回到原生客户端的固定 URI。 */
const AUTH_RETURN_URI: string = 'dsh://open';
/**
 * 「整机冷启动」的兜底等待窗口（ms）。
 *
 * 【为什么需要这个兜底】就算把平台的前置开关补上（见 AppAbilityStage.onCreate），
 * appRecovery.restartApp() 仍有三条**静默什么都不做**的路：
 *   ① 没调过 enableAppRecovery() ⇒ 平台内部直接 return false（不抛异常）——已补开关；
 *   ② 1 分钟限流：两次重启间隔 ≤ 1 分钟 ⇒ 只退出不重启；
 *   ③ 调用时**没有前台 ability** ⇒ 平台谁也不起。
 * 无论哪条，都不能把 App 留在「Host 已死、界面全灰」的死态。超过这个窗口进程还在，
 * 就走已验证的干净退出（exitApp），用户重开一次即生效。冷启动真生效时进程直接消失，
 * 这个定时器永远没机会触发。
 * 【为什么是 5 s 而不是 3 s】要给平台「杀进程 → 拉起新实例」留出余量，
 * 免得我们的兜底退出与它抢同一个进程。
 */
const RESTART_FALLBACK_MS: number = 5000;

/**
 * 冷启动监视器是否已挂（报告 4 ②）。
 *
 * 【为什么是模块级而不是实例字段】`launchType = specified` 下同一个 UIAbility 会被
 * 反复复用/重建（多窗），实例字段每建一次都会是 false ⇒ 挂出多个 1.5s 轮询、
 * 且可能对同一个 host-exit-mode 并发触发多次冷启动。模块级只挂一个。
 */
let restartWatcherStarted: boolean = false;

/**
 * ArkWeb 引擎是否已预热（2026-11-15 冷启动优化，与 entry 壳同口径）。
 *
 * 【为什么是模块级】`initializeWebEngine()` 是全局静态能力，SDK 明文"全局一次、
 * 早于任何 Web 组件初始化、只能 UI 线程同步调用"。多窗口实例下用实例字段会重复调用。
 */
let webEngineWarmed: boolean = false;
/** 引擎已成功初始化。原生界面（不预热 ArkWeb）收到 onMemoryLevel 时不能直接调 trim，否则会在未初始化的 NWeb 上空指针崩溃。 */
let webEngineReady: boolean = false;

/** 窗口几何落盘的最小间隔（ms）。拖动窗口会以帧级频率触发几何变化，直写会打爆 preferences。 */
const GEOMETRY_SAVE_INTERVAL_MS: number = 500;

/**
 * 宿主启动链（取核心 → 起 Host）在**首帧之后**延迟多久再跑（毫秒）。
 *
 * 【为什么要有这个延迟】`loadContent` 的回调只保证"页面树建好了"，首帧渲染提交还在其后
 * 一两帧里；而这条链的第一跳 `runtime.probe()` 之后紧接着就是建树/解包的**同步段**，
 * 一旦抢在首帧前执行，AGC 的「启动加载完成快」就会被拖长（`docs/146` 实测 9039 ms / 目标 4000 ms）。
 * 移动工程只保留 32 ms 的帧间让位：足够把重活排到 loadContent 回调之后的一到两帧，
 * 又不再人为吞掉旧版 400 ms 的启动时间。Host 自身的同步建树仍排在 UI 首帧之后。
 */
const HOST_START_DELAY_AFTER_FIRST_FRAME_MS: number = 32;

/**
 * 启动参数经 AppStorage 交给页面的键。
 *
 * 这是**跨 workstream 的契约**：键名一旦定下，能力层与页面两侧都不得各改各的。
 */
const KEY_LAUNCH_KIND: string = 'dshLaunchKind';
const KEY_LAUNCH_SESSION_ID: string = 'dshLaunchSessionId';
const KEY_LAUNCH_TITLE: string = 'dshLaunchTitle';
const KEY_LAUNCH_ROUTE_JSON: string = 'dshLaunchRouteJson';
/** 桌面快捷方式动作 id（`shortcuts_config.json` → want.parameters `dshAction`） */
const KEY_LAUNCH_ACTION: string = 'dshLaunchAction';
/**
 * 「由启动参数直接提供 Host」的两个键（`aa start --ps dshHost … --ps dshToken …`）。
 *
 * 用途：**开发期与自动化验收不需要手填地址与令牌**。
 * `tools/dev-host.mjs` 在自己这里起 dsh 核心（本项目持有该进程），
 * 拿到它打印的地址与令牌后随 `aa start` 一起传进来。
 */
const KEY_LAUNCH_HOST: string = 'dshHost';
const KEY_LAUNCH_TOKEN: string = 'dshToken';
/** 本机偏好「主题模式」经 AppStorage 交给页面的键（页面据此渲染当前值并写回） */
const KEY_THEME_APPLIED: string = 'dshThemeApplied';
/**
 * 「上次连上的 Host」经 AppStorage 交给页面的键。
 *
 * 为什么走这条通道而不是让页面自己去读存储：`HostStore` 需要
 * `UIAbilityContext` 才能打开偏好库，而页面拿不到 context；
 * 能力层本来就持有 context，顺手读完再交给页面是唯一不需要页面持有 context 的做法。
 *
 * 三个键对应三种**不同的**处置，不能合成一个字符串：
 *   - `HOST_URL` 非空 → 可以自动重连；
 *   - `HOST_TOKEN_STATE` = `'absent'` → 首次使用，提示粘贴 token；
 *   - `HOST_TOKEN_STATE` = `'unavailable'` → **有记录但读不到**（锁屏策略/系统故障），
 *     此时提示「重新粘贴 token」是错的——token 还在，只是这次读不出来。
 *     D3 §4 要求文案指出「发生了什么 + 可以做什么」，这两种情况的可做之事不同。
 */
const KEY_HOST_URL: string = 'dshLastHostUrl';
/** 内置核心正在解包（跨实例广播，见 autoStartHostForDiagnosis 的说明） */
const KEY_CORE_INSTALLING: string = 'dshm.core.installing';
const KEY_HOST_TOKEN: string = 'dshLastHostToken';
const KEY_HOST_TOKEN_STATE: string = 'dshLastHostTokenState';
const KEY_HOST_AUTOCONNECT: string = 'dshHostAutoConnect';
/**
 * Web 壳页（pages/WebApp）要加载的**完整**启动 URL（含 token）。
 *
 * 【为什么与上面那组键分开】dshLastHost* 是「记住的 Host」语义，token 对**本次进程**
 * 可能是旧的（dsh 每次启动换 token）；而本键只在「本次 Host 启动成功」
 * （adoptLocalHost，由 host.start() 的 then 触发）或「启动参数显式给出」
 * （applyHostLaunchParams）后才发布——消费方拿到的 token 一定有效，
 * 不需要 401 重试循环去猜时机。
 */
const KEY_HOST_LAUNCH_URL: string = 'dshHostLaunchUrl';
const KEY_HOST_BOOT_ERROR: string = 'dshHostBootError';
/**
 * 无 token 启动 URL 的**补票窗口**（2026-10-14 冷启动 401 的兜底）。
 *
 * 【为什么需要】`NodeRuntime.start()` 已经把 host-ready.json 的等待预算放宽到 15 s
 * （见那边的 AUTH_URL_RETRY），正常情况下 token 一定跟着句柄一起来。但那条链一旦
 * 真的超时，句柄里就只有**无 token** 的基址；把它当启动 URL 发布出去，Web 壳页
 * 会一直对着同一个无 token 地址重试，Host 的 browser-trust fence 恒定回 401
 * （用户看到的「host 拒绝了本次令牌 401」）。所以这里再补一层：**没 token 就不发布
 * 启动 URL**，按一拍一秒重读 host-ready.json（pid 守卫只认本次进程），读到再走正常发布。
 * 窗口取 15 s × 1 s：覆盖"文件落盘比预期更慢"的尾部；用尽才退回旧的降级行为。
 */
const TOKEN_REFILL_RETRY: number = 15;
const TOKEN_REFILL_INTERVAL_MS: number = 1000;
/**
 * 宿主启动的**恢复窗口**（2026-11-10，与 entry 端同口径，见那边的完整说明）。
 *
 * 失败分两种：宿主线程**已退出** ⇒ 真失败，立刻发布；宿主**仍在跑**、只是还没应答
 * ⇒ 只是没到，继续等。旧实现把第二种当终局失败发布，Web 壳页随即永久 ERROR，
 * 一次"慢"变成了"坏了"。
 */
const HOST_BOOT_RECOVERY_MS: number = 180000;
const HOST_BOOT_RETRY_INTERVAL_MS: number = 3000;
/**
 * 「窗口装饰里的三键（全屏 / 最小化 / 关闭）到底在不在」经 AppStorage 交给页面的键。
 *
 * 【为什么需要这个事实（2026-10-10，MatePad Edge 报「右上角三键与右侧边栏按钮重叠」）】
 * 手持档**不渲染自绘顶栏** ⇒ 窗口标题栏那 38vp 就没人画，而窗口仍在「自由窗口 + 三键可见」
 * 的状态，于是官方 Web 壳自己那排顶部按钮（最右侧那颗「面板 / 预览」）正好落在三键底下。
 * 页面得据此把整块 Web 内容按三键区高度下移。
 *
 * 【为什么不让页面自己去问系统】`getTitleButtonRect()` **不可靠**：MateBook 14 上三键
 * 明明可见，它却返回 width=0 / height=0（页面侧 `diag-decor-top` 原文
 * `handheld=false rect.w=0 rect.h=0 inset=0`）⇒ 拿它当"有没有三键"的判据必然漏判。
 *
 * 【2026-10-10 第二轮修：判据只能落在 setWindowDecorVisible(false) 的成败上】
 * 原实现把 `setWindowDecorVisible(false)` 与随后的 `setWindowDecorHeight(38)` /
 * `setDecorButtonStyle(...)` 塞进**同一个 try**，并推论"这一串调用成功 ⟺ 自由窗口 ⟺ 三键在"。
 * 真机（MatePad Edge **平板自由窗口**）证明这条推论**错了**：标题栏确实已隐藏（Web 内容顶到
 * 窗口第一行、系统三键浮在内容之上 —— 即"沉浸"已生效），但紧随其后的 `setWindowDecorHeight`
 * 抛 **801 Capability not supported**（SDK 明文：能力受限的设备上不支持该 API）⇒ 整串落进
 * catch ⇒ 这里发布 `false` ⇒ 页面让位 0 ⇒ 重叠照旧。真机读数 `diag-decor-top` 原文：
 * `2026-10-10T03:56:49.133Z handheld=true keys=false rect.w=0 rect.h=0 inset=0`。
 * ⇒ 现在**只有 `setWindowDecorVisible(false)` 的成败决定"标题栏是否已沉浸"**，再与窗口状态
 * 一起交给纯函数 `decorPresentOf()`；后两个调用降级为**各自独立的可选步骤**（各自吞自己的 801）。
 */
const KEY_DECOR_KEYS_VISIBLE: string = 'dshDecorKeysVisible';
const KEY_DECOR_STYLE_WRITABLE: string = 'dshDecorStyleWritable';
const KEY_DECOR_STYLE_WINDOW_ID: string = 'dshDecorStyleWindowId';
/**
 * 当前生效外观（`'light' | 'dark'`）—— 由**页面**在 `applySystemBarTheme` 里发布，
 * 能力层读它给三键配色取权威（见 `reassertDecorButtons`）。与 `KEY_DECOR_KEYS_VISIBLE`
 * 同款约定：两侧各写一份字面量，门禁 `check-decor-button-mode` 钉**同名同值**。
 */
const KEY_APPEARANCE_MODE: string = 'dshAppearanceMode';
/**
 * 平板自由窗口的 PC 模式（与 WebApp 的 @StorageProp 同名）。
 * Edge 等双形态平板仅在系统上报 desktop（如 PC 模式）时进入此模式；普通平板在 FLOATING 窗口下进入此模式，
 * 以桌面布局运行并保留系统装饰，退出自由窗口后自动恢复移动布局。
 */
const KEY_PC_MODE: string = 'dshPcMode';

/** 后台长时任务的真实会话状态来自 Host 写出的 card-state.json，轮询间隔取 1.5 s。 */
const HANDHELD_CARD_STATE_POLL_MS: number = 1500;

// 手机宿主随进程启动，忽略上次运行留下的聚合快照。
const PHONE_BOOT_MS: number = Date.now();

interface HandheldTaskProbe {
  anyActive?: boolean;
  updatedAt?: number;
}

interface HandheldCardSessionProbe {
  state?: string;
}

interface HandheldCardStateProbe {
  session?: HandheldCardSessionProbe;
}

/**
 * 窗口状态码 → 短名（只用于 `files/diag-decor-caps` 的自证行）。
 *
 * 【为什么要它】2026-10-10 那份平板「按钮反色」诊断报告里，刷新行只记 `FLOATING` / `other`
 * 两个词 —— "那个 other 到底是 MAXIMIZE 还是 SPLIT_SCREEN"无从判断（枚举口径：
 * 0=UNDEFINED、1=FULL_SCREEN、2=MAXIMIZE、3=MINIMIZE、4=FLOATING、5=SPLIT_SCREEN），
 * 报告只能停在猜测上。
 */
function windowStatusName(st: window.WindowStatusType): string {
  switch (st) {
    case window.WindowStatusType.UNDEFINED: return 'UNDEFINED';
    case window.WindowStatusType.FULL_SCREEN: return 'FULL_SCREEN';
    case window.WindowStatusType.MAXIMIZE: return 'MAXIMIZE';
    case window.WindowStatusType.MINIMIZE: return 'MINIMIZE';
    case window.WindowStatusType.FLOATING: return 'FLOATING';
    case window.WindowStatusType.SPLIT_SCREEN: return 'SPLIT_SCREEN';
    default: return 'OTHER';
  }
}
/**
 * 装饰探测的**落盘取证**（`files/diag-decor-caps`，追加写）。
 *
 * 【为什么必须落盘】本机 ArkTS 侧 hilog 读不到（`docs/50` E385：同域清缓冲后恒 0 行）⇒
 * "到底哪个调用抛了什么码"在真机上无从取证，只能靠截图反推 —— 2026-10-10 第一轮就是这么被
 * 打回来的。把这一串调用的逐项结果写成一行，装机后 `hdc shell cat` 即可自证。写失败静默
 * （诊断不碰业务路径）。
 */
function writeDecorCapsDiag(filesDir: string, line: string): void {
  try {
    const p: string = `${filesDir}/diag-decor-caps`;
    const f: fs.File = fs.openSync(p,
      fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.APPEND);
    fs.writeSync(f.fd, `${new Date().toISOString()} ${line}\n`);
    fs.closeSync(f);
  } catch (e) {
    hilog.warn(DOMAIN, TAG, '装饰诊断写入失败：%{public}s', (e as Error).message);
  }
}

/**
 * 给 Host 侧 VM 生命周期闸门写一份**同 pid**的前后台状态。
 *
 * 【为什么需要落文件】QEMU 在 worker 线程里做原生 abort 时，JS 完全 catch 不到；
 * 2026-10-17 APMS 1.1.3 的首例 `tcg_region_init` 崩溃发生在 `foreground=false`，
 * 与延迟静默预热的时间窗重合。Host 是同一进程里的 Node 线程，但拿不到 UIAbility
 * 生命周期，所以主窗只在这里覆写一行 JSON，vm.js 在冷启动前读取并 fail-closed。
 *
 * 只由主窗写：会话窗的前后台变化不代表整个应用的前后台状态。
 */
function writeAppLifecycle(filesDir: string, foreground: boolean, source: string): void {
  try {
    const dir: string = `${filesDir}/dsh/home`;
    if (!fs.accessSync(dir)) {
      fs.mkdirSync(dir, true);
    }
    const path: string = `${dir}/app-lifecycle.json`;
    const text: string = JSON.stringify({
      pid: process.pid,
      foreground,
      source,
      updatedAt: new Date().toISOString()
    });
    const f: fs.File = fs.openSync(path,
      fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(f.fd, text);
    } finally {
      fs.closeSync(f);
    }
  } catch (e) {
    hilog.warn(DOMAIN, TAG, '应用生命周期状态写入失败（VM 将按状态未知处理）：%{public}s',
      (e as Error).message);
  }
}

/**
 * 内存诊断的落盘点（`files/diag-mem`，追加写）。**写失败一律静默**。
 *
 * 【为什么要独立一个文件】2026-10-19 MatePad Edge 现场：应用启动 78 秒后系统 PSI、
 * 随后 97 条 LowMemoryKill / OomKiller / SwapFull。现有日志只有 host 侧读数、
 * 没有"应用自己收到了哪一档内存压力"，于是无法区分"系统全局紧"与"我们涨太快"。
 * 本文件每次 `onMemoryLevel` 一行（时间 + 档位 + 触发的动作），下一次复现能直接判读。
 */
function writeMemDiag(filesDir: string, line: string): void {
  try {
    const p: string = `${filesDir}/diag-mem`;
    const f: fs.File = fs.openSync(p,
      fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.APPEND);
    try {
      fs.writeSync(f.fd, `${new Date().toISOString()} ${line}\n`);
    } finally {
      fs.closeSync(f);
    }
  } catch (e) {
    /* 诊断失败不影响主流程 */
  }
}

/**
 * 落"曾经进入过内存危急档"的持久标记（`files/diag-mem-critical`）。
 *
 * 【为什么持久化】下一次冷启动时 Host 侧要在**插件加载之前**决定是否还做后台预热；
 * 进程内的 AppStorage 跨不过重启，只能落文件。Host 会读同一个路径（`DSHM_HOME/..`）。
 */
function markMemCritical(filesDir: string, reason: string): void {
  try {
    const f: fs.File = fs.openSync(`${filesDir}/diag-mem-critical`,
      fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(f.fd, `${new Date().toISOString()} ${reason}\n`);
    } finally {
      fs.closeSync(f);
    }
  } catch (e) {
    /* 写不进去不影响任何功能面 */
  }
}

/**
 * "系统三键此刻是否浮在窗口内容之上（因此页面必须让位）" 的**纯函数判据**。
 *
 * 四个输入各有明确语义，互不替代：
 *   · `decorHiddenOk` —— `setWindowDecorVisible(false)` 成功。**标题栏还留着时不必让位**：
 *     系统会自己占住那一条，内容从标题栏下方开始，压根不会重叠。（真机实测：手机是
 *     `visible=ok` + `FULL_SCREEN` ⇒ 由下面的状态判据给出 false；这条分支留给「调用真的失败」的形态。）
 *   · `titleButtonsHiddenOk` —— 手机 / 平板已用 `setWindowTitleButtonVisible(false,false,false)`
 *     明确隐藏系统三键。此时页面绝不需要让位，窗口状态读数不得覆盖这个结论。
 *   · `statusFloating` —— 窗口状态，`true` = 自由窗口（`WindowStatusType.FLOATING`）。
 *     **状态可读时它是唯一权威**：真机实证（MatePad Edge 同应用三张截图）**最大化态右上角
 *     没有系统按钮**（只有应用自己的两枚图标），只有自由窗口才浮出系统三键 ⇒ 最大化 / 全屏
 *     一律不让位（否则白白空出一条 38vp 的底色带）。
 *   · `decorHeightVp` —— `getWindowDecorHeight()` 的读数。**只在状态读不到（801）时**当保守
 *     兜底用：> 0 = 系统确实还画着一条装饰带 ⇒ 宁肯多让一条（页面按常量让位）也不让按钮被压住。
 *
 * 【为什么抽成纯函数】与 `decorTopInsetVp` 同一理由：抽出来才能被门禁
 * `tools/check-decor-button-mode.mjs` 直接求值断言（含"标题栏没隐藏 ⇒ 恒 false"与
 * "最大化态不让位"的负例）。
 */
function decorPresentOf(decorHiddenOk: boolean, titleButtonsHiddenOk: boolean, decorHeightVp: number,
  statusFloating: boolean | undefined): boolean {
  if (!decorHiddenOk) {
    return false;
  }
  if (titleButtonsHiddenOk) {
    return false;
  }
  if (statusFloating !== undefined) {
    return statusFloating;
  }
  return decorHeightVp > 0;
}

/**
 * 读窗口状态（`window.WindowStatusType` 的数字值），读不到（801 / 窗口未就绪）回 `undefined`。
 *
 * 【谁在用】`reassertWindowChrome()` 判"状态栏该不该由我们设"：手持档里只有
 * `FULL_SCREEN(1)` / `MAXIMIZE(2)` 才由我们设，其余（后台 MINIMIZE / 自由窗口 FLOATING /
 * 分屏 SPLIT_SCREEN）一律交还系统 —— 判据本体是 `platform` 的纯函数 `statusBarOwnedByApp`。
 */
function shouldRestoreFreeDecor(freeMode: boolean | undefined, status: window.WindowStatusType | undefined,
  foreground: boolean): boolean {
  return foreground && freeMode === true
    && (status === window.WindowStatusType.FLOATING || status === window.WindowStatusType.MAXIMIZE);
}

function readWindowStatusOf(win: window.Window): number | undefined {
  try {
    return win.getWindowStatus();
  } catch (e) {
    return undefined;
  }
}

/**
 * 页面 → 能力层：报告「刚刚连上了哪个 Host」的进程内事件。
 *
 * 【为什么用 emitter 而不是 AppStorage 订阅】`AppStorage` 没有变更订阅接口
 * （只有 `link`/`prop` 这类声明式双向绑定，能力层用不上）。而这条通路的语义本就是
 * 「一次通知」，不是「一份需要被订阅的状态」——事件总线才是对的工具。
 *
 * 【为什么不让页面直接调 `HostStore`】
 *   1. 页面拿不到 `UIAbilityContext`，而 `HostStore` 需要它才能打开偏好库；
 *   2. **零 UI 依赖**是本工程的架构纪律（`appstate` / `platform` 都不认识 UI），
 *      让页面直接碰平台存储会把存储细节漏进视图层。
 *   页面只报告「连上了哪个 Host」这个**事实**，由能力层决定怎么记。
 *
 * 事件 id 与载荷键来自 `platform`（唯一的契约定义处，见那里为何不能各写一份）。
 */

/** 工作区注册表（$DSH_HOME/storages/workspace.json）的最小投影。 */
interface ContinueWorkspaceRecord {
  path?: string;
  title?: string;
  sessionIds?: string[];
  createdAt?: string;
  updatedAt?: string;
}

interface ContinueWorkspaceGlobal {
  workspaceIds?: string[];
  archivedSessionIds?: string[];
  pinnedSessionIds?: string[];
}

interface ContinueWorkspaceTables {
  workspaces?: Record<string, ContinueWorkspaceRecord>;
}

interface ContinueWorkspaceUnit {
  name?: string;
  version?: number;
}

interface ContinueWorkspaceState {
  unit?: ContinueWorkspaceUnit;
  global?: ContinueWorkspaceGlobal;
  tables?: ContinueWorkspaceTables;
}

/** 应用接续·会话文件定位结果 */
interface ContinueSessionFile {
  projectKey: string;
  path: string;
  fileName: string;
  size: number;
}

/** 应用接续·会话迁移元数据（随分布式对象跨端传输） */
interface ContinueSessionMeta {
  sid?: string;
  title?: string;
  projectKey?: string;
  fileName?: string;
  size?: number;
}

/**
 * 应用接续·会话数据载体（分布式数据对象根属性）。
 * 【为什么是类】源端/对端必须用**同一组根属性名**建网：对端先以 undefined 属性建空对象
 * 加入组网，restored 后回填；属性名即跨端契约（官方「分布式对象迁移」流程）。
 */
class ContinuePayload {
  dshmContinueMeta: string | undefined = undefined;
  dshmSessionFile: commonType.Asset | undefined = undefined;
  /** 会话文件字节（base64）。主通道：会话日志通常几十 KB~几 MB，字符串属性同步最可靠。 */
  dshmSessionData: string | undefined = undefined;
}

/** 应用接续：落位完成后发给页面侧的直达通知（JSON 形态） */
class ContinueOpenNotice {
  sid: string;
  title: string;

  constructor(sid: string, title: string) {
    this.sid = sid;
    this.title = title;
  }
}

const CONTINUE_SESSION_FILE_RE: RegExp = new RegExp('^session(\\.[A-Za-z0-9]+)?\\.jsonl(\\.zstd)?$');
const CONTINUE_SANE_KEY_RE: RegExp = new RegExp('^[A-Za-z0-9._~-]{1,200}$');
/** 单会话文件迁移上限（超过就只迁移会话标识；会话日志极少到 64MB） */
const CONTINUE_MAX_FILE_BYTES: number = 64 * 1024 * 1024;
/** 对端等待分布式数据 restored 的上限（超时降级，不阻塞启动/打开） */
const CONTINUE_RESTORE_TIMEOUT_MS: number = 8000;
/** 会话字节内联上限：该尺寸内主通道走 DataObject 字符串（base64），绕开 hmdfs 资产可读性差异 */
const CONTINUE_MAX_INLINE_BYTES: number = 8 * 1024 * 1024;

export default class EntryAbility extends UIAbility {
  /**
   * 本实例的启动参数（onCreate/onNewWant 时刷新）。
   *
   * 初值取「无参数」的解析结果而不是留 undefined：窗口形态在 onCreate 之前就需要被引用
   * （标签、是否恢复几何），给一个安全默认值可以省掉每一个使用点的判空。
   */
  private launchParams: WindowParams = parseWindowParams(undefined);
  /** 本实例窗口的系统 id（字符串化）。空串 = 尚未取到（此时不登记台账）。 */
  private windowId: string = '';
  /** 本实例的主窗口对象；几何读写与监听释放都要用它 */
  private mainWindow: window.Window | undefined = undefined;
  private pendingAuthReturnWant: Want | undefined = undefined;
  /** 窗口记忆（preferences 句柄），onWindowStageCreate 时 attach */
  private memory: WindowMemory = new WindowMemory();
  /** Host 连接记忆（地址走 preferences、token 走加密存储），onWindowStageCreate 时 attach */
  private hostStore: HostStore = new HostStore();
  /**
   * 长时任务（后台保活）。
   *
   * 【为什么能力层必须持有并真正调用它】`platform/notify/KeepAlive.ets` 早就写好了
   * 申请/释放的完整实现，但**全仓无人调用**（只有 `platform/Index.ets` 的 re-export）。
   * 后果：应用退到后台（最小化 / 切到别的应用 / 关掉主窗但会话窗仍开着）后会被系统挂起，
   * 与 Host 的长连接随之中断，正在跑的任务也停摆。
   * 长时任务服务的是“窗口还在、只是不可见”的场景；手持档关闭主窗仍按系统默认退出。
   *
   * 申请时机：主窗窗口就绪后（此时 context 可用、且确认是主窗）。
   * 释放时机：`onDestroy`。申请失败只降级（日志警告），不阻断任何功能。
   */
  private keepAlive: KeepAlive = new KeepAlive();
  /** 系统已报告危急内存：禁止再申请后台保活，直到下次冷启动（反馈 #6）。 */
  private memoryCritical: boolean = false;
  /** 屏幕亮灭监听是否已注册（只注册一次）。 */
  private screenWatcherReady: boolean = false;
  /** 屏幕亮灭订阅句柄（保持引用，注销时要用）。 */
  private screenSubscriber: commonEventManager.CommonEventSubscriber | undefined = undefined;
  /**
   * 手持档的"这轮后台已经申请过保活"标记（见 `maybeAcquireHandheldKeepAlive()`）。
   *
   * 【为什么要单独一个布尔】`KeepAlive` 内部是**引用计数**（多窗口共用一份任务）——
   * 手持档的 `onBackground` / `onForeground` 会反复进出，用引用计数会出现"进两次后台 refs=2、
   * 回一次前台 refs=1 ⇒ 任务不释放、通知不消失"。这里用显式的"这轮已持有"保证一一对应。
   */
  private handheldKeepAliveHeld: boolean = false;
  /** 任务状态轮询定时器（任务完成通知的触发源，与 PC/平板同一套）。 */
  private taskWatchTimer: number = -1;
  /** 已发布过"进度通知"的 taskId（空=没有）。 */
  private progressTaskId: string = '';
  /** 已处理的那次任务结束（键 = taskId|at）。 */
  private lastDoneKey: string = '';
  /** 首轮轮询只对齐基线，不回放历史任务。 */
  private taskWatchPrimed: boolean = false;
  /** 上次写进 diag-taskwatch 的状态键：空闲轮询不再每 5s 追加日志。 */
  private lastTaskDiag: string = '';
  /** 当前 Ability 是否在后台；只有后台周期才做长时任务 reconcile。 */
  private appBackgrounded: boolean = false;
  /** 后台期间读取 Host 写出的真实会话状态；-1 = 未启动。 */
  private cardStateTimer: number = -1;
  private earlyStateTimer: number = -1;
  /** acquire 竞态代次：申请尚未返回时若已回前台，晚到结果必须立即回收。 */
  private keepAliveGeneration: number = 0;
  /** 失败节流，避免状态轮询导致反复申请。 */
  private keepAliveRetryAfterMs: number = 0;
  /** 宿主启动链是否已经排过（多窗口 / 多 stage 只会走到一次，见 `scheduleHostStartAfterFirstFrame()`）。 */
  private hostStartScheduled: boolean = false;
  /**
   * 目录授权恢复的完成信号。
   *
   * 工作区注册表在宿主启动时按 session header 的 cwd 做 realpath；授权尚未
   * activatePermission 时，用户目录返回的是 EPERM，不是 ENOENT。若宿主先起来，
   * 工作区会把这段时间解析不到的会话当成"不在成员里"，造成升级后看起来丢会话。
   * 所以首帧可以先画，但宿主启动链必须等这份恢复结束。
   */
  private folderGrantsReady: Promise<string> = Promise.resolve('尚未开始目录授权恢复');
  /**
   * 1.1.4 `entry/files` -> 1.1.6 `phone/files` 的会话/工作区/插件迁移完成信号。
   *
   * 首帧可以先画，但 Host 启动必须等迁移结束：否则 CoreStore 会先在新的空
   * `$DSH_HOME` 下建会话目录并读 workspace registry，用户就会再次看到"空数据"。
   */
  private legacyMigrationReady: Promise<LegacyStorageMigrationResult> =
    Promise.resolve(initialLegacyStorageMigrationResult());
  /**
   * 本次启动**自起**的本地核心（`autoStartHostForDiagnosis` 里创建）。
   *
   * 【为什么必须是字段而不是局部 const】退出时要先把核心停掉再结束应用：
   * 直接 `terminateSelf` 不保证回收应用自己起的 Node 线程，残留会占着回环端口，
   * 下次启动可能撞上「端口已占用」。停止入口是 `DshHost.stop()`（协作式：
   * 写 host-stop-request → 等 Node 线程退出），只有持有实例才调得到。
   */
  private host: DshHost | undefined = undefined;
  private bundledCoreVerification: Promise<BundledCoreVerification | undefined> | undefined = undefined;
  /**
   * 用户已请求「真正退出应用」。
   *
   * 这是一次性闩：退出链可能由多条生命周期路径触发，
   * 没有它就会并发走两遍「停核心 → terminateSelf」。
   */
  private exiting: boolean = false;
  /**
   * 本次启动是否由启动参数直接提供了 Host。
   *
   * 存在的理由：`publishRememberedHost()` 是**异步**读存储的，可能晚于
   * `applyLaunchParams` 完成。若不做标记，它读到的旧记录会**覆盖**刚由启动参数
   * 送进来的地址/令牌——症状是「用启动参数连上了，几秒后又跳回上一个 Host」。
   */
  private launchHostProvided: boolean = false;
  /**
   * 补票轮询是否在跑（见 `refillLocalHostToken`）。
   * `adoptLocalHost` 可能被多路径调用（重复 start 等），没有这个闩会排多条定时器，
   * 最后在同一个窗口里对 KEY_HOST_LAUNCH_URL 反复赋值。
   */
  private tokenRefillActive: boolean = false;
  /** 系统通知机制（能力层持有 context，故在此装配） */
  private notifier: NotificationCenter = new NotificationCenter();
  /** 本机偏好（主题模式等） */
  private prefs: LocalPrefs = new LocalPrefs();
  /** 界面风格是否已在建窗前完成同步引导（避免异步链重复判定/覆盖一次性提示） */
  private uiStyleBootstrapped: boolean = false;
  /** 通知授权是否已查过（只查/只弹一次） */
  private notifyChecked: boolean = false;
  private notifyReady: boolean = false;
  /** 窗口记忆就绪信号。几何恢复必须等它，否则会在 store 尚未打开时静默跳过。 */
  private memoryReady: Promise<void> = Promise.resolve();
  /** 节流定时器 id；-1 表示当前无待执行的落盘任务 */
  private geometryTimer: number = -1;
  /** 上一次几何落盘的时间戳 */
  private lastGeometrySaveAt: number = 0;
  /**
   * 几何变化回调。
   * 存成字段（而不是每次现写一个 lambda）是因为 `off()` 必须拿到**同一个函数引用**，
   * 否则解绑会静默失败、留下悬空回调。
   */
  private onGeometryChanged: () => void = () => {
    this.scheduleGeometrySave();
  };

  /**
   * 三键区能力（可见性 / 高度 / 窗口状态）的**本实例记忆**。
   *
   * 【为什么要在实例里留一份】`refreshDecorCaps()` 会被 `windowStatusChange` 触发多次，
   * 而 `getWindowDecorHeight()` / `getWindowStatus()` 在能力受限设备上会抛 801
   * （平板自由窗口实证）—— 那一下必须**沿用上一次读数**而不是归零，否则窗口状态切换的
   * 瞬间让位会闪一下（内容跳上跳下）。这三个值就是"上一次读数"（`decorFloating` 的
   * `undefined` = 还没读到过）。
   */
  private decorHiddenOk: boolean = false;

  private decorButtonsHidden: boolean = false;
  private decorHeightVp: number = 0;
  private decorFloating: boolean | undefined = undefined;
  /**
   * 上一次**落盘**的读数（`decorStatusRaw` = `diag-decor-caps` 里 status= 那一段、
   * `decorStyleRaw` = 三键配色那一步的结果）与上一次**发布**的让位结论。
   * 【为什么要记】同一次窗口状态变更会在**同一毫秒**里连来 3 次 `windowStatusChange`
   * （真机 `diag-decor-caps` 原文 07:30:59.165 ×2 + .166 ×1）⇒ 每次都发布会让内嵌 Web 容器的
   * `padding` 反复重排、并把诊断文件刷成噪声。三者**全都没变**才跳过（第一次刷新时
   * `decorPublished` 是 undefined ⇒ 必然发布，不会吃掉首帧结论）。
   */
  private decorStatusRaw: string = '';
  private decorStyleRaw: string = '';
  private decorPublished: boolean | undefined = undefined;
  /** 平板自由窗口是否处于 PC 模式；见 KEY_PC_MODE。 */
  private pcMode: boolean = false;
  /**
   * 窗口状态变化回调（自由窗口 ↔ 最大化 / 全屏时系统三键会跟着出现 / 消失）。
   * 与 `onGeometryChanged` 同理存成字段：`off()` 必须拿到**同一个函数引用**，
   * 否则解绑会静默失败、留下悬空回调。
   */
  private decorContentReady: boolean = false;
  private decorStyleWritable: boolean = false;
  private decorStyleWindowId: string = '';
  private decorForeground: boolean = false;
  private decorStage: window.WindowStage | undefined = undefined;
  /** 是否已完成窗口阶段初始化（应用接续目的端只建一次 UI；见 onWindowStageRestore）。 */
  private windowStageReady: boolean = false;
  /** 应用接续·会话数据迁移：分布式对象（源端保持引用至 save 完成；对端接收 restored） */
  private continueDataObject: distributedDataObject.DataObject | undefined = undefined;
  /** 应用接续·会话数据落位（宿主启动前等待，超时降级不阻塞） */
  private continueImport: Promise<void> | null = null;
  private freeWindowMode: boolean | undefined = undefined;
  private freeWindowStatus: window.WindowStatusType | undefined = undefined;
  private freeDecorShown: boolean = false;
  private freeButtonsShown: boolean = false;
  private onFreeWindowModeChanged: ((enabled: boolean) => void) | undefined = undefined;
  private onDecorStatusChanged: ((status: window.WindowStatusType) => void) | undefined = undefined;

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.handleAuthReturnWant(want);
    /* 第 14 轮 F11：把本模块沙箱目录发布给意图执行器（QueryTaskStatusImpl），不再写死 haps/phone 路径。 */
    try {
      AppStorage.setOrCreate<string>('dshHostFilesDir', this.context.filesDir);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '发布 dshHostFilesDir 失败：%{public}s', (e as Error).message);
    }
    try {
      HeadsetVoiceController.sharedInstance().attach(this.context);
    } catch (_e) { /* 耳机语音不可用不影响启动 */ }
    /*
     * 1.1.4 手机 HAP 名为 entry，1.1.6 改为 phone；必须先合并旧模块目录，
     * 否则下面任何一次 `filesDir/...` 写入都会把新的空目录固化成"正常首启"。
     * 迁移只复制且不覆盖，旧目录保留供回退。
     */
    this.legacyMigrationReady = ensureLegacyEntryStorageMigration(this.context.filesDir)
      .then((migrated: LegacyStorageMigrationResult) => {
        const summary: string = `status=${migrated.status} files=${migrated.files}`
          + ` dirs=${migrated.directories} bytes=${migrated.bytes}`
          + ` skipped=${migrated.skippedExisting} failures=${migrated.failures.length}`;
        if (migrated.ok) {
          hilog.info(DOMAIN, TAG, 'DSHM-MIGRATE 1.1.4 沙箱数据：%{public}s', summary);
        } else {
          hilog.error(DOMAIN, TAG, 'DSHM-MIGRATE 1.1.4 沙箱数据未完整迁移：%{public}s %{public}s',
            summary, migrated.failures.slice(0, 3).join(' | '));
        }
        return migrated;
      })
      .catch((error: Object) => {
        hilog.error(DOMAIN, TAG, 'DSHM-MIGRATE 迁移异常（不阻断启动）：%{public}s', String(error));
        const failed: LegacyStorageMigrationResult = initialLegacyStorageMigrationResult();
        failed.ok = false;
        failed.status = 'failed';
        failed.targetDir = this.context.filesDir;
        failed.failures = [String(error)];
        return failed;
      });
    /*
     * 2026-10-19 MatePad Edge 内存风暴的**第一道收口**：把 ArkWeb 切成单渲染进程。
     * 必须在任何 Web 组件创建之前调用（静态配置，后调不保证生效），故放在 onCreate 首行。
     * 失败只降级（打 diag-mem），不阻断启动。
     */
    this.applyWebMemoryProfile();
    /**
     * 主题模式从**本机偏好**读（D3 §8：「设置可覆盖」系统主题）。
     *
     * 此前这里无条件 `COLOR_MODE_NOT_SET`（= 跟随系统），也就是"覆盖"这一半从来不存在。
     * 读取是异步的（preferences），因此先用"跟随系统"起步，读到之后再改正——
     * 反过来（先等存储再设）会让启动多一次阻塞，而主题本来就是可以稍后生效的。
     * 依据 D1 §7.6.5 的判据（系统切换主题 1 秒内生效），这次修正必须在 1 秒内完成。
     */
    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
    }
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onCreate');
    /*
     * 最小探针（见 CMakeLists.txt）：先回答"hvigor 自己用 CMake 构建的原生模块能否绑上"。
     * 这一问的答案决定下一步：能绑 ⇒ 手工放 .so 是根因，把 dshhost 改成 CMake 构建即可；
     * 不能绑 ⇒ 问题在这条导入链本身，与 .so 从哪来无关。
     */
    const nativeProbe = probeNativeBindings();
    if (nativeProbe.probeOk) {
      hilog.info(DOMAIN, TAG, 'DSHM-PROBE cmake 构建的原生模块可绑定，返回值=%{public}s',
        nativeProbe.probeValue);
    } else {
      hilog.error(DOMAIN, TAG, 'DSHM-PROBE cmake 模块绑定失败：%{public}s',
        nativeProbe.probeError.length > 0 ? nativeProbe.probeError : '(空错误)');
    }
    /*
     * 阶段二的**运行时门**：直接问原生模块"链接进来的 Node 是哪个版本"。
     *
     * 为什么这就是门：只要 `runtimeVersion()` 返回非空，就同时证明了三件事——
     *   ① `libdshhost.so` 加载成功（NAPI 模块注册成功）；
     *   ② 它依赖的 `libnode.so.127` 在设备上**也**加载成功（否则动态链接就失败了）；
     *   ③ 我们自建的 Node 版本号可读。
     * 反过来，若这里报错或返回空，就说明运行时还不可用，**不能**往下声称 Host 能起。
     *
     * 位置刻意放在 onCreate 最前面：它要早于任何可能失败或退出的后续步骤，
     * 这样即使应用随后出问题，这条读数也已经进了 hilog（stdout 在设备上看不见，见 D6 E23）。
     */
    if (nativeProbe.runtimeVersion.length > 0) {
      hilog.info(DOMAIN, TAG, 'DSHM-RUNTIME libnode 版本 = %{public}s', nativeProbe.runtimeVersion);
    } else {
      hilog.error(DOMAIN, TAG, 'DSHM-RUNTIME 调用原生模块失败：%{public}s',
        nativeProbe.runtimeError.length > 0 ? nativeProbe.runtimeError : '(空错误)');
    }
    /*
     * 【2026-10-06 落成；2026-10-14 更正为**三端**】目录授权**跨启动恢复**
     * （"侧边栏工作区文件"重启后还能不能读的关键）。
     *
     * 现象：picker 给的目录授权是**进程级临时**的 —— 用户选完目录当场
     * `workspaceFiles/list` 能列出内容，进程一重启同一条调用就报
     * `cannot list "…": permission denied`，文件页整页读不出来
     * （手机与平板读数见 docs/105）。
     * 平台给的两步是 `persistPermission`（选完记下来）+ `activatePermission`（重启启用回来），
     * 本仓此前只做了第一步 ⇒ 记了却没人启用。这里在启动时补第二步。
     *
     * 【为什么放在最前】它必须在**宿主服务文件页之前**完成；而排在后面的宿主启动还要
     * probe → 解包核心 → spawn（秒级到十秒级），用户点开文件页时这份恢复早已到位。
     * 【为什么所有移动形态都做】进程重启后 picker 授权不会自动恢复；这里的恢复对
     * **已登记**的授权逐个 `activatePermission`，没有登记的目录直接跳过，幂等且无副作用。
     */
    this.folderGrantsReady = restoreFolderGrants(this.context).then((summary: string) => {
      hilog.info(DOMAIN, TAG, 'DSHM-GRANT 目录授权启动恢复：%{public}s', summary);
      return summary;
    }).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG,
        'DSHM-GRANT 目录授权启动恢复异常（降级：用户自选目录可能读不到）：%{public}s', err.message);
      return this.textRes($r('app.string.phone_restore_error'), '恢复异常：%s', [err.message]);
    });
    /*
     * 【2026-10-16：宿主启动链**不再在 onCreate 里跑**】
     *
     * 原实现在这里直接 `autoStartHostForDiagnosis()`：probe → 解包内置核心（95 MB / 4 万条目）
     * → `host.start()`。这些活的同步段（文档 `docs/146` 实测：`LOOP-GAP 1680 ms` + 同步调用
     * 1037 ms，主要在建树模块加载）与**首帧**抢同一个 ArkTS 线程 ⇒ AGC「启动加载完成快」
     * 读到 9039 ms（目标 4000 ms）。
     *
     * 官方《应用冷启动时延优化》把冷启动定义成"点击图标 → **首页首帧渲染完成**"，并明确
     * "ArkTS 单线程 EventLoop：异步调用会被同步逻辑挤到 UI 绘制之后" ⇒ 正确做法是
     * **先让首帧出来，再启动重活**。新的触发点在 `onWindowStageCreate()` 的 `loadContent`
     * 回调之后（见 `HOST_START_DELAY_AFTER_FIRST_FRAME_MS` 的注释）。
     */
    // 【报告 4 ②】整机冷启动通道：轮询 host-exit-mode（与 Host 的 host-stop-request 对称）
    this.startRestartWatcher();
    /*
     * HMS 语音识别桥（ArkTS 侧）。与上面的 restart watcher 同一手法：
     * Host（Node 进程）写请求文件，本侧轮询并执行**只有 ArkTS 才能做**的事
     * —— 调 `speechRecognizer`（HMOS 系统语音识别）。
     *
     * 【为什么必须常驻】`speechRecognizer` 是 ArkTS API，Node 进程调不到；
     * 而原生层（dshhost.cc）只暴露 startHost/isHostRunning/stopHost，
     * 没有消息通道。所以用文件队列当桥（项目既有先例且已验证：
     * host-stop-request / host-exit-mode / install-queue；两侧同 UID、
     * 同文件系统视图）。Host 侧的 provider 是**被动等**请求的：桥没起来
     * ⇒ `.req` 无人处理 ⇒ 识别超时。语音按钮是用户随时可能点的动作，
     * 所以桥必须常驻，不能等到点按钮才起。
     */
    startHmsSpeechBridge(this.context.filesDir, this.context);
    /* Task 1 探针：`aa start ... --ps dshProbe long --ps dshProbeSec 30`（人工诊断用） */
    this.handleSpeechProbeWant(want);
    // 桌面卡片推送器：只主窗挂一个（模块级守卫），没添加卡片时不做任何读取。
    if (this.launchParams.kind === WindowKind.MAIN) {
      startCardStateWatcher(this.context.filesDir, this.context.resourceManager);
    }
    /*
     * 应用接续（跨端迁移）·目的端标记（2026-12-08）。
     * 接续启动时声明「继续态」，并把恢复动作交给下面的 applyLaunchParams ——
     * 源端 onContinue 写入的 dshAction/dshSessionId 会经既有通道发布到 AppStorage，
     * 由 WebApp 的 @StorageProp('dshLaunchAction') 消费并直达对应会话。
     * 注意：接续启动系统**不调 onWindowStageCreate**，改调 onWindowStageRestore（见下）。
     */
    if (launchParam.launchReason === AbilityConstant.LaunchReason.CONTINUATION) {
      hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 接续启动（目的端），走启动参数通道恢复会话');
      try {
        this.context.setMissionContinueState(AbilityConstant.ContinueState.ACTIVE, (err: BusinessError): void => {
          if (err) {
            hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE setMissionContinueState 回调错误 code=%{public}d', err.code);
          }
        });
      } catch (e) {
        hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE setMissionContinueState 调用失败（降级）');
      }
    }
    this.setupContinueImport(want);
    /*
     * 启动期自愈（幂等，宿主启动前执行）：
     * ① 隔离上一版遗留的非法落点 sessions/workspace；
     * ② 校验工作区注册表结构，损坏则旁路备份（不改、不删任何会话日志）。
     */
    const startupHome: string = resolveHostDataDir(this.context.filesDir, !isHandheldForm()) + '/dsh/home';
    this.quarantineStaleContinueDir(startupHome);
    this.healWorkspaceRegistry(startupHome);
    // 先于 onWindowStageCreate 发布：窗口标签与「是否主窗」的判断都依赖它
    this.applyLaunchParams(want);
    /*
     * 界面风格同步引导：必须在 loadContent 之前把真实风格写入 AppStorage。
     * 此前风格在 prefs.attach().then(...) 异步读取，首帧默认 'dsh' 会先挂载
     * ArkWeb，即使随后切回 harmony 也已孵化 render 进程（出现第二个 DSHM 进程）。
     */
    this.bootstrapUiStyleSync();
    if (this.launchParams.kind === WindowKind.MAIN) {
      if (!this.launchHostProvided) {
        this.bundledCoreVerification = resolveHostModulePaths(this.context)
          .then((paths: HostModulePaths) => {
            let installation: string = '';
            try {
              const bundle: bundleManager.BundleInfo =
                bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
              if (bundle.installTime > 0 && bundle.updateTime > 0) {
                installation = JSON.stringify([bundle.name, bundle.installTime, bundle.updateTime]);
              }
            } catch (e) {
              // 安装身份读不到时仍做完整摘要校验。
            }
            return preverifyBundledCore(paths.resourceDir,
              this.context.cacheDir + '/dshm-bundled-core-identity-v1.txt', installation);
          })
          .catch((): undefined => undefined);
      }
      // 部分大屏移动形态没有把 onForeground 排在本回调之后；这里先落一次，
      // 保证 host 延迟启动时 vm.js 一定能读到同 pid 的前台状态。
      writeAppLifecycle(this.context.filesDir, true, 'onCreate');
    }
    this.prefs.attach(this.context).then(async () => {
      const mode: ThemeMode = await this.prefs.loadThemeMode();
      // 应用**并如实记录是否成功**：失败时页面会把这个事实说出来（见 Index 的主题写回路径），
      // 而不是让用户以为"设置生效了、只是看起来没变"。
      AppStorage.setOrCreate<boolean>(KEY_THEME_APPLIED, applyThemeMode(this.context, mode));
      // 界面据此渲染「本机偏好」分组里的当前值
      AppStorage.setOrCreate<string>(KEY_THEME_MODE, mode as string);
      let startupDark: boolean = mode === ThemeMode.DARK;
      if (mode === ThemeMode.SYSTEM) {
        try {
          startupDark = this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
        } catch (e) {
          startupDark = false;
        }
      }
      AppStorage.setOrCreate<boolean>(KEY_NATIVE_DARK, startupDark);

      if (!this.uiStyleBootstrapped) {
        /*
         * 手机端界面风格默认策略（2026-12-22 调整）：
         *   · 新装与升级统一默认官方 DSH 原生界面；
         *   · 旧版曾把新装默认的鸿蒙原生自动落盘，这里一次性归一为 DSH，
         *     落盘策略版本后保留用户后续手动切换的风格；
         *   · 升级用户首次给出一次性提示，可手动切换鸿蒙原生界面。
         * 用 bundle 的 installTime/updateTime 判断升级；判定结果落盘后不再重复计算。
         */
        let style: UiStyle | undefined = await this.prefs.loadUiStyle();
        let notice: string = '';
        const policy: string = this.prefs.loadUiStylePolicyVersionSync(this.context);
        const needsDefault: boolean = policy !== UI_STYLE_POLICY_VERSION || style === undefined;
        if (needsDefault) {
          let upgraded: boolean = false;
          try {
            const bundle: bundleManager.BundleInfo =
              bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
            upgraded = bundle.updateTime > bundle.installTime + 1000;
          } catch (e) {
            upgraded = false;
          }
          const previous: UiStyle | undefined = style;
          style = UiStyle.DSH;
          await this.prefs.saveUiStyle(style);
          if (policy !== UI_STYLE_POLICY_VERSION) {
            this.prefs.saveUiStylePolicyVersionSync(this.context, UI_STYLE_POLICY_VERSION);
            if (upgraded && previous !== UiStyle.DSH) {
              notice = '1';
            }
          }
        }
        AppStorage.setOrCreate<string>(KEY_UI_STYLE, style as string);
        AppStorage.setOrCreate<string>(KEY_UI_STYLE_NOTICE, notice);
      }

      const activeHost = await this.prefs.loadActiveHost();
      AppStorage.setOrCreate<string>(KEY_ACTIVE_HOST_ID, activeHost === undefined ? '' : activeHost.id);
      AppStorage.setOrCreate<string>(KEY_ACTIVE_HOST_NAME, activeHost === undefined ? '' : activeHost.name);
    }).catch((_error: Object) => {
      // attach 内部已兜底（失败时 store = undefined，读取返回 SYSTEM）
    });
  }

  /**
   * 整机冷启动通道（报告 4 ②，2026-09-26）。
   *
   * 【要解决什么】dsh 的"重启"（市场重启按钮 → `ctx.appExit`）语义是**整机冷启动**：
   * 完全退出 App 再拉起。它原本靠 `spawn(process.execPath, ['-e', RELAUNCH_HELPER])`
   * 等父进程退出后拉新实例——端侧 `process.execPath` 是 `/system/bin/appspawn`，
   * 那条路必然失败（Host 侧已把该形态转成"写 host-exit-mode=app-restart 后关闭"）。
   *
   * 【为什么由 ArkTS 做冷启动】"重新拉起应用"是 **Ability 层**的能力，Host（跑在
   * 进程内的 Node 线程）做不到自己重启整个应用。Host 负责把**意图**写清楚
   * （`$DSH_HOME/host-exit-mode = app-restart`），本函数负责读它并执行冷启动。
   *
   * 【为什么用 appRecovery.restartApp()】官方 API：重启当前进程并启动首个 ability
   * （SDK `@ohos.app.ability.appRecovery.d.ts`，since 9）。比"terminateSelf + startAbility"
   * 更贴合语义——我们要的就是"进程级重来"，而不是"关掉这个窗口再开一个"。
   * 注意其**限流**：两次重启间隔须 > 1 分钟，1 分钟内重复调用会"退出但不重启"
   * （SDK 原文）。这是平台行为，我们如实记录日志，不假装成功。
   *
   * 【为什么用轮询而不是回调】Host 是被 `node` 线程停掉的，ArkTS 侧没有它的退出回调；
   * 与 `host-stop-request` 那套"文件当落点"的既有做法保持一致（可观察、失败留痕）。
   *
   * 【为什么只在主窗跑】多窗（specified 实例）各自 onCreate 都会进来 ⇒ 会重复触发
   * 冷启动。用模块级标志 + 仅主窗注册，既避免打架，也让"谁触发了重启"在日志里唯一。
   */
  private startRestartWatcher(): void {
    if (this.launchParams.kind !== WindowKind.MAIN) {
      return;
    }
    if (restartWatcherStarted) {
      return; // 模块级：主窗可能被复用重建，只挂一个
    }
    restartWatcherStarted = true;
    const exitModePath: string = `${this.context.filesDir}/dsh/home/host-exit-mode`;
    hilog.info(DOMAIN, TAG, '冷启动通道已就绪，监视 %{public}s', exitModePath);
    const timer: number = setInterval(() => {
      let mode: string = '';
      try {
        if (!fs.accessSync(exitModePath)) {
          return; // 文件不在：一切正常
        }
        mode = fs.readTextSync(exitModePath).trim();
      } catch (e) {
        return; // 读失败下轮再试
      }
      if (mode !== 'app-restart') {
        // 其它取值（未来的模式）暂不处理，但清掉标记避免反复命中
        try { fs.unlinkSync(exitModePath); } catch (e) { /* 下轮再试 */ }
        hilog.info(DOMAIN, TAG, 'host-exit-mode=%{public}s：非 app-restart，忽略', mode);
        return;
      }
      // 先清标记再冷启动：否则新实例起来立刻又命中，变成重启风暴。
      try {
        fs.unlinkSync(exitModePath);
      } catch (e) {
        hilog.warn(DOMAIN, TAG, '清 host-exit-mode 失败（可能反复重启）：%{public}s', String(e));
      }
      hilog.info(DOMAIN, TAG, 'DSHM-RESTART 收到整机冷启动请求，转入整机冷启动');
      this.restartWholeApp();
    }, 1500);
    // 与 Host 侧 poller 同为 unref 语义（ArkTS 无 unref：作为模块级计时器存活，随进程结束而止）
    if (timer < 0) {
      hilog.warn(DOMAIN, TAG, '冷启动监视器未能启动');
    }
  }

  /**
   * 整机冷启动（插件/皮肤市场「重启后生效」的落点）。
   *
   * 【为什么不能只调 restartApp()（2026-10-09 真机实证）】原先的实现只有那一行。真机读数：
   * 「DSHM-RESTART 收到整机冷启动请求，调用 appRecovery.restartApp()」打出来了、**之后一行都没有**
   * （没有异常、没有报错），进程 pid 与 host-ready.json 的 pid/startedAt 全不变 —— 重启
   * **静默地什么也没发生**。而 Host 那边已经干净退出了（process.exit(0)，host-exit-mode 也写了）
   * ⇒ App 停在「连接已断开」的死态。皮肤装完点「使用」就落在这里，是本档最重的一处缺陷。
   *
   * 【真根因（对照平台源码后定案）】restartApp() 的前置条件是**先调过 enableAppRecovery()**：
   * OpenHarmony 的 AppRecovery::ScheduleRecoverApp() 在 isEnable_ 为假时直接 return false
   * （静默、不抛），而 isEnable_ 只由 EnableAppRecovery() 置真 ⇒ 那一行等于没写。
   * 开关已补在 AppAbilityStage.onCreate（见那里的长注释：为什么用 RESTART_WHEN_JS_CRASH、
   * 为什么放 AbilityStage 而不是本文件）。
   *
   * 【为什么必须整机冷启动，不能「同进程重起 Host」】原生引导层确实会在 node::Start 返回后
   * 复位 g_started（E119），所以"停掉再起"在原生层是允许的；但手持档还有一条更硬的约束：
   * **同一进程只能初始化一次 QEMU**（docs/119）⇒ 同进程重起的 Host 起不回 guest 虚拟机
   * bash 通道；再加上 WebView 侧的端口/令牌也要重新落地。整机冷启动是这里唯一正确的语义。
   *
   * 【平台口径（SDK @ohos.app.ability.appRecovery.d.ts）】restartApp() 重启当前进程并拉起
   * 「第一个 ability」，而**选哪个 ability** 有两条规则：
   *   · 没调过 setRestartWant ⇒ 只认「前台且**支持恢复**（enableAppRecovery）」的 ability，
   *     一个都没有时**谁也不起**；
   *   · 调过 setRestartWant ⇒ 就起指定的那个（本条优先）。
   * 开关已在 AppAbilityStage.onCreate 打开（因此上面的第一条规则也成立），这里再补
   * setRestartWant，把「起哪个」这件事变确定——两条规则里调过 setRestartWant 的那条优先。
   *
   * 【为什么还要兜底退出】就算开关补上了，restartApp() 仍有三条不生效的路（限流 / 无前台
   * ability / 平台侧失败），而且它**连失败都不抛**。无论哪种，都**不能把 App 留在宿主已死、
   * 界面全灰的死态**：窗口过去后进程还在 ⇒ 重启没生效 ⇒ 走已验证的干净退出
   * （exitApp：停核心 → terminateSelf），用户重开一次即生效。
   * 冷启动真的生效时进程直接消失，这个定时器永远没机会触发。
   */
  private restartWholeApp(): void {
    const bundleName: string = this.context.abilityInfo.bundleName;
    try {
      const want: Want = { bundleName, abilityName: ENTRY_ABILITY_NAME };
      appRecovery.setRestartWant(want);
      hilog.info(DOMAIN, TAG, 'DSHM-RESTART 已指定重启目标：%{public}s/%{public}s',
        bundleName, ENTRY_ABILITY_NAME);
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'DSHM-RESTART setRestartWant 失败（仍继续尝试重启）：%{public}s', err.message);
    }
    let requested: boolean = false;
    try {
      appRecovery.restartApp();
      requested = true;
      hilog.info(DOMAIN, TAG, 'DSHM-RESTART 已请求整机冷启动（进程应被平台重启）');
    } catch (e) {
      const err = e as BusinessError;
      hilog.error(DOMAIN, TAG, 'DSHM-RESTART 冷启动调用失败：%{public}s', err.message);
    }
    const fallback: number = setTimeout(() => {
      hilog.error(DOMAIN, TAG,
        'DSHM-RESTART 冷启动未生效（%{public}d ms 后进程仍在，调用已发出=%{public}s），退回干净退出以免停在死态',
        RESTART_FALLBACK_MS, requested ? 'true' : 'false');
      this.exitApp('整机冷启动未生效（兜底退出）');
    }, RESTART_FALLBACK_MS);
    if (fallback < 0) {
      hilog.warn(DOMAIN, TAG, 'DSHM-RESTART 兜底定时器未能启动');
    }
  }

  /**
   * 诊断用：不问 UI，直接把「安装内置核心 → 启动 Host」跑一遍并记录每一步结果。
   *
   * 【为什么把它放在 onCreate 而不是等用户点按钮】设备上的点击我无法自动化，
   * 而这一步要回答的是目标里"dsh web 最小可用"这半道门——必须有真机读数。
   * 它与核心页上的动作走的是**同一套实现**（`DshHost.installBundled` / `start` 与
   * `NodeRuntime`），所以这里跑通的路径就是用户在界面上按按钮的路径，不是另一条捷径。
   *
   * 【为什么每一步都打日志且不吞异常】`start()` 失败的原因（端口没应答 / 环境变量条数
   * 不对 / Node 线程已退出）只有这几种，全部来自真实状态；写清楚才能判断卡在哪一环。
   */
  private autoStartHostForDiagnosis(): void {
    const ctx = this.context;
    /*
     * 【首启阶段必须让界面看得见（E99）】内置核心的解包是**几十秒级**的操作（66 MB zip /
     * 2.5 万个文件），而它发生在一个**与页面不同的 `DshHost` 实例**里（这里一个，Index 里一个），
     * 所以 `installBundled` 设的 `transient = EXTRACTING` 页面根本看不到。
     * 结果是首启时会话页显示「还没有安装核心」——**事实正相反**，它正在解包。
     * 用一个 AppStorage 标志把这个阶段跨实例广播出去。
     */
    AppStorage.setOrCreate<boolean>(KEY_CORE_INSTALLING, true);
    AppStorage.setOrCreate<string>(KEY_HOST_BOOT_ERROR, '');
    // 入口脚本随包放在 resources/resfile/resources/app/main.js（见 coreHost 的注释）
    // 沙箱 HOME 用 filesDir：hdc 对 cacheDir 无读权限，而诊断日志要能被取回（见 NodeRuntime 注释）
    // 第 3 实参 = UIAbility 上下文（本类自身就是 UIAbility，`this.context` 即 UIAbilityContext）：
    // `NodeRuntime.start()` 要用它在 spawn 之前认领 `Download/<包名>/`（见 NodeRuntime 注释）。
    // 【为什么必须在这里传】本方法是**首启唯一实际执行的 Host 启动路径**：不传 ⇒ 认领被跳过、
    // `DSHM_PUBLIC_DOWNLOAD` 为空 ⇒ 默认工作区静默退回沙箱，用户可见存储上零足迹（40 轮真机实证）。
    const runtime = new NodeRuntime('', ctx.filesDir,
      this.context as common.UIAbilityContext);
    if (this.launchParams.kind === WindowKind.MAIN && !this.launchHostProvided) {
      runtime.setStartupListeningCallback((): void => {
        hilog.info(DOMAIN, TAG, 'DSHM-TRACE 手机主窗宿主端口已监听');
      });
    }
    const host = new DshHost(ctx.filesDir, runtime);
    // 存成字段：退出流程要调 `host.stop()` 干净地停掉宿主（见 host 字段的说明）
    this.host = host;
    hilog.warn(DOMAIN, TAG, 'DSHM-AUTO 开始：公共核心资源将由 hostruntime HSP 解析');
    // 把三个目录的**真实字符串**打出来：入口脚本的诊断日志要落在一个我们能用 hdc 取回的
    // 目录里，而 `filesDir` / `cacheDir` 在设备上到底映射到哪条路径，靠猜已经错过一次。
    hilog.info(DOMAIN, TAG, 'DSHM-AUTO 目录：files=%{public}s cache=%{public}s temp=%{public}s resource=%{public}s',
      ctx.filesDir, ctx.cacheDir, ctx.tempDir, ctx.resourceDir);
    /* 第 16 轮 F5：探测失败的文案已在上一环本地化，用标记避免 catch 再拼一层前缀。 */
    let probeUnavailable: boolean = false;
    runtime.probe().then((p) => {
      hilog.warn(DOMAIN, TAG, 'DSHM-AUTO 探测：available=%{public}s node=%{public}s note=%{public}s',
        p.available ? 'true' : 'false', p.nodeVersion, p.note);
      if (!p.available) {
        probeUnavailable = true;
        throw new Error(this.textRes($r('app.string.phone_host_runtime_unavailable'), '核心运行时不可用：%s', [p.note]));
      }
      return resolveHostModulePaths(this.context).then((paths: HostModulePaths) => {
        const verification = this.bundledCoreVerification;
        this.bundledCoreVerification = undefined;
        return host.installBundled(paths.resourceDir, ctx.cacheDir, verification);
      });
    }).then((r) => {
      AppStorage.setOrCreate<boolean>(KEY_CORE_INSTALLING, false);
      hilog.warn(DOMAIN, TAG, 'DSHM-AUTO 安装内置核心：installed=%{public}s failed=%{public}d note=%{public}s',
        JSON.stringify(r.installed), r.failed.length, r.note);
      return this.startHostWithRecovery(host, runtime);
    }).then((s: HostStartResult) => {
      hilog.warn(DOMAIN, TAG, 'DSHM-AUTO 启动 Host：ok=%{public}s url=%{public}s note=%{public}s',
        s.ok ? 'true' : 'false',
        s.handle === null ? '' : s.handle.url.split('?')[0].split('#')[0], this.hostNoteText(s.note));
      if (s.ok && s.handle !== null) {
        AppStorage.setOrCreate<string>(KEY_HOST_BOOT_ERROR, '');
        this.adoptLocalHost(s.handle.url);
      } else {
        const note: string = this.hostNoteText(s.note);
        const message: string = note.length > 0 ? note : this.textRes($r('app.string.phone_host_boot_failed'),
          '核心启动失败：%s', [this.textRes($r('app.string.phone_host_no_handle'), '未返回可用 Host')]);
        AppStorage.setOrCreate<string>(KEY_HOST_BOOT_ERROR, message);
        hilog.error(DOMAIN, TAG, 'DSHM-AUTO 失败已发布到页面：%{public}s', message);
      }
    }).catch((e: Object) => {
      AppStorage.setOrCreate<boolean>(KEY_CORE_INSTALLING, false);
      const detail: string = e instanceof Error ? e.message : String(e);
      const message: string = probeUnavailable ? detail
        : this.textRes($r('app.string.phone_host_boot_failed'), '核心启动失败：%s', [detail]);
      AppStorage.setOrCreate<string>(KEY_HOST_BOOT_ERROR, message);
      hilog.error(DOMAIN, TAG, 'DSHM-AUTO 异常：%{public}s', message);
    });
  }

  /**
   * 启动宿主；**宿主仍在跑就继续等**（与 entry 端同一实现，口径见那边的完整注释）。
   *
   * 判据用 `runtime.isRunning()`（进程级事实）：false ⇒ 线程没了，重试无意义；
   * true ⇒ 只是慢，继续等（每次重试都会重新尝试从 host-ready.json 取回地址）。
   */
  private startHostWithRecovery(host: DshHost, runtime: NodeRuntime): Promise<HostStartResult> {
    const deadline: number = Date.now() + HOST_BOOT_RECOVERY_MS;
    const attempt = (round: number): Promise<HostStartResult> => {
      return host.start().then((s: HostStartResult): Promise<HostStartResult> => {
        if (s.ok && s.handle !== null) {
          if (round > 1) {
            hilog.warn(DOMAIN, TAG, 'DSHM-AUTO 第 %{public}d 轮重试后拿到可用 Host（%{public}s）',
              round, this.hostNoteText(s.note));
          }
          return Promise.resolve(s);
        }
        const alive: boolean = runtime.isRunning();
        if (!alive) {
          hilog.error(DOMAIN, TAG, 'DSHM-AUTO 第 %{public}d 轮失败且宿主线程已退出，不再重试：%{public}s',
            round, this.hostNoteText(s.note));
          return Promise.resolve(s);
        }
        if (Date.now() >= deadline) {
          hilog.error(DOMAIN, TAG,
            'DSHM-AUTO 第 %{public}d 轮仍未就绪，恢复窗口 %{public}d ms 已用尽：%{public}s',
            round, HOST_BOOT_RECOVERY_MS, this.hostNoteText(s.note));
          return Promise.resolve(s);
        }
        hilog.warn(DOMAIN, TAG,
          'DSHM-AUTO 第 %{public}d 轮未就绪，但宿主仍在运行 ⇒ 等 %{public}d ms 后重试：%{public}s',
          round, HOST_BOOT_RETRY_INTERVAL_MS, this.hostNoteText(s.note));
        return new Promise<void>((resolve: () => void) => {
          setTimeout(() => {
            resolve();
          }, HOST_BOOT_RETRY_INTERVAL_MS);
        }).then((): Promise<HostStartResult> => attempt(round + 1));
      });
    };
    return attempt(1);
  }

  /**
   * 把 hostruntime 的 `ResourceStr` 取成当前语言文本。
   *
   * 【为什么需要它】`HostStartResult.note` 已放宽为 `ResourceStr`（跟随系统语言），
   * 而 `AppStorage<string>` 与 hilog 只收 string —— 这里经资源管理器取值（带 `%s` 的
   * Resource 也一并携带参数），取不到返回空串，**不抛**（文案取不到不该影响启动流程）。
   */
  private hostNoteText(value: ResourceStr): string {
    if (typeof value === 'string') {
      return value;
    }
    try {
      return this.context.resourceManager.getStringSync(value.id);
    } catch (e) {
      return '';
    }
  }

  /**
   * 第 14 轮 F4/LOC-13：取资源文案并按序替换 %s / %d 占位；资源取不到时退回给定兜底。
   */
  private textRes(value: Resource, fallback: string, args?: Array<string>): string {
    let text: string = fallback;
    try {
      const got: string = this.context.resourceManager.getStringSync(value.id);
      if (got.length > 0) {
        text = got;
      }
    } catch (e) {
      text = fallback;
    }
    if (args !== undefined) {
      for (let i = 0; i < args.length; i++) {
        text = text.replace(/%[sd]/, args[i]);
      }
    }
    return text;
  }

  /**
   * 把**本端自起 Host** 的地址接给客户端（含 token）。
   *
   * 【为什么需要这一步】端侧 Host 的地址只有两个来源：
   *   ① 用户粘贴/深链传入（`applyHostLaunchParams`）；
   *   ② 本端自己起的 Host —— dsh 会把**带 token 的**地址打到 stdout，入口脚本抓下来写成
   *      `host-ready.json`，`NodeRuntime.start()` 读出后放进句柄的 `url`。
   * 只有把 ② 也发布出去，界面才会真的连上本端 Host；否则页面拿着空 token 发请求，
   * Host 一律回 401（browser-trust fence），表现就是"端口通了但界面没有会话"。
   *
   * 启动参数给的 Host 优先级更高：那种情况下**不覆盖**用户明确指定的目标。
   */
  private adoptLocalHost(handleUrl: string): void {
    if (this.launchHostProvided) {
      hilog.info(DOMAIN, TAG, '本端 Host 已起，但启动参数指定了别的 Host：不覆盖');
      return;
    }
    if (handleUrl.length === 0) {
      return;
    }
    let baseUrl: string = this.stripTokenQuery(handleUrl);
    // 去掉结尾斜杠：`stripTokenQuery` 只切 `?`/`#`，会把 `…:3120/` 原样留下；
    // 而客户端 `parseTarget` 期望的是 `scheme://authority`（无路径）。
    // 实测（E56）：带尾斜杠时 `SessionHub.configure` 静默返回 false ⇒ **既不发请求也不报错**，
    // 外面只能看到"端口通了但界面没连上"，极难定位。
    while (baseUrl.endsWith('/')) {
      baseUrl = baseUrl.substring(0, baseUrl.length - 1);
    }
    this.publishLocalHostWorkspace();
    const cutToken: number = handleUrl.indexOf('token=');
    const token: string = cutToken >= 0 ? handleUrl.substring(cutToken + 'token='.length) : '';
    if (baseUrl.length === 0) {
      return;
    }
    /*
     * 【无 token ⇒ 先不发布启动 URL（2026-10-14 冷启动 401）】
     *
     * 发布无 token 的地址 = Web 壳页加载它 ⇒ browser-trust fence 恒回 401，
     * 且页面的自动重试对着**同一个**无 token 地址打 ⇒ 永远 401（真机实测
     * diag-web-load 连打 7 次）。这里的处置是把"等 token"从 NodeRuntime 的
     * 单点等待延续到发布端：不发布，等补票轮询读到本次进程的那份文件再发布；
     * Web 壳页此时停在启动页（launchUrl 为空是 BOOTING 的正常输入），
     * 补票成功后经 @Watch 自动进入加载 —— 用户全程只看一次冷启动。
     */
    if (token.length === 0) {
      hilog.warn(DOMAIN, TAG,
        '本端 Host 地址里没有 token（host-ready.json 尚未落盘）：不发布启动 URL，改走补票轮询');
      AppStorage.setOrCreate<string>(KEY_HOST_URL, baseUrl);
      AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'pending');
      if (!this.tokenRefillActive) {
        this.tokenRefillActive = true;
        this.refillLocalHostToken(baseUrl, TOKEN_REFILL_RETRY);
      }
      return;
    }
    AppStorage.setOrCreate<string>(KEY_HOST_URL, baseUrl);
    AppStorage.setOrCreate<string>(KEY_HOST_TOKEN, token);
    AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'found');
    AppStorage.setOrCreate<boolean>(KEY_HOST_AUTOCONNECT, true);
    // Web 壳页只认这个键：handleUrl 是本次进程拿到的完整启动 URL，token 必然有效
    AppStorage.setOrCreate<string>(KEY_HOST_LAUNCH_URL, handleUrl);
    this.persistConnectedHost(baseUrl, token);
    hilog.info(DOMAIN, TAG, 'DSHM-AUTO 已接入本端 Host：base=%{public}s tokenLen=%{public}d',
      baseUrl, token.length);
  }

  /**
   * 补票轮询：按一拍重读本端 host-ready.json，读到带 token 的链接就回到正常发布路径。
   *
   * 用尽预算时**退回旧的降级行为**（发布无 token 基址）：那时 Host 多半真的坏了，
   * 让页面如实报 401 比永远停在启动页更能说明问题（且保留手动重试入口）。
   */
  private refillLocalHostToken(baseUrl: string, remain: number): void {
    if (this.launchHostProvided) {
      this.tokenRefillActive = false;
      return;
    }
    const url: string = this.readLocalHostReadyUrl();
    if (url.length > 0 && url.includes('token=')) {
      this.tokenRefillActive = false;
      hilog.info(DOMAIN, TAG, '补票成功：host-ready.json 已补上本次进程的 token（第 %{public}d 拍）',
        TOKEN_REFILL_RETRY - remain + 1);
      this.adoptLocalHost(url);
      return;
    }
    if (remain <= 0) {
      this.tokenRefillActive = false;
      hilog.warn(DOMAIN, TAG,
        '补票窗口用尽（%{public}d ms）：退回无 token 基址，页面将如实报 401',
        TOKEN_REFILL_RETRY * TOKEN_REFILL_INTERVAL_MS);
      AppStorage.setOrCreate<string>(KEY_HOST_LAUNCH_URL, baseUrl);
      this.persistConnectedHost(baseUrl, '');
      return;
    }
    setTimeout((): void => {
      this.refillLocalHostToken(baseUrl, remain - 1);
    }, TOKEN_REFILL_INTERVAL_MS);
  }

  /**
   * 读本端 `host-ready.json` 的完整启动链接（含 token），**只认本次进程写下的那份**。
   *
   * pid 守卫与 `NodeRuntime.readAuthUrl` 同源：dsh 每次启动换 token，文件里若是上一次
   * 进程留下的（pid 不符），拿去只会换来 401。读不到一律返回空串，不猜。
   */
  /** 从本端 host-ready.json 发布沙箱默认工作区，供原生移动壳建会话时使用。 */
  private publishLocalHostWorkspace(): void {
    try {
      const path: string = `${this.context.filesDir}/dsh/home/host-ready.json`;
      if (!fs.accessSync(path)) {
        return;
      }
      const parsed = JSON.parse(fs.readTextSync(path)) as Record<string, string>;
      const workspace: string = typeof parsed.workspace === 'string' ? parsed.workspace : '';
      if (workspace.length > 0) {
        AppStorage.setOrCreate<string>(KEY_LOCAL_HOST_WORKSPACE, workspace);
        hilog.info(DOMAIN, TAG, '本端默认工作区已发布：%{public}s', workspace);
      }
    } catch (e) {
      // 读不到时保持空值，由原生壳提示用户选择工作空间
    }
  }

  private readLocalHostReadyUrl(): string {
    try {
      const path: string = `${this.context.filesDir}/dsh/home/host-ready.json`;
      if (!fs.accessSync(path)) {
        return '';
      }
      const parsed = JSON.parse(fs.readTextSync(path)) as Record<string, string>;
      const url: string = typeof parsed.url === 'string' ? parsed.url : '';
      if (url.length === 0 || `${parsed.pid}` !== `${process.pid}`) {
        return '';
      }
      const workspace: string = typeof parsed.workspace === 'string' ? parsed.workspace : '';
      if (workspace.length > 0) {
        AppStorage.setOrCreate<string>(KEY_LOCAL_HOST_WORKSPACE, workspace);
      }
      return url;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '读 host-ready.json 失败（补票窗口继续）：%{public}s', err.message);
      return '';
    }
  }

  /** 跟随系统主题模式下，系统深浅色切换时同步原生界面主题状态；同时收敛窗口外观并通知页面刷新。 */
  onConfigurationUpdate(newConfig: Configuration): void {
    try {
      const saved: string = AppStorage.get<string>(KEY_THEME_MODE) ?? (ThemeMode.SYSTEM as string);
      if (saved === (ThemeMode.SYSTEM as string) || saved.length === 0) {
        const dark: boolean = newConfig.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
        AppStorage.setOrCreate<boolean>(KEY_NATIVE_DARK, dark);
      }
    } catch (e) {
      // 忽略配置读取失败
    }
    this.reassertWindowChrome('configuration');
    const tick: number = AppStorage.get<number>('dshConfigTick') ?? 0;
    AppStorage.setOrCreate<number>('dshConfigTick', tick + 1);
    super.onConfigurationUpdate(newConfig);
  }

  onDestroy(): void {
    this.stopTaskWatch();
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onDestroy');
    this.stopCardStateWatch();
    /*
     * 释放长时任务。
     *
     * 【为什么必须在这里释放】长时任务若泄漏（申请了不释放），系统会一直认为
     * 本应用在做后台数据传输，既耗电、也可能被系统/审核侧判定为滥用。
     * `forceRelease` 而非 `release`：销毁是终局，不必再走引用计数——计数若因
     * 某条异常路径偏高，用 release 会留下一个永不释放的任务。
     *
     * 只在主窗释放：申请也只在主窗做（见 onWindowStageCreate），两者对称。
     */
    if (this.launchParams.kind === WindowKind.MAIN) {
      this.keepAlive.forceRelease().catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, '释放后台保活失败（任务可能残留）：%{public}s', err.message);
      });
    }
  }


  /**
   * Web 渲染内存档位（2026-10-19 MatePad Edge 内存风暴后的收口）。
   *
   * 【现场】应用启动后约 78 秒系统首次 PSI，随后 97 条 LowMemoryKill/OomKiller/SwapFull。
   * 启动期快照里 ArkWeb 是"主进程 + **2 个** :render"；多渲染进程模式下每个 Web 组件
   * 各起一个渲染子进程，常驻内存与 GPU 资源都翻倍。
   *
   * 【本档只做一件事】把 ArkWeb 切到**单渲染进程**（`RenderProcessMode.SINGLE`）。
   * 本应用只有一两个 Web 组件、没有渲染隔离需求，单进程可少一个 :render 的常驻与重复
   * GPU 资源。API 12 起可用，低版本直接跳过（不阻断启动）。
   *
   * 【为什么必须在 Web 创建之前】该 API 是静态配置，Web 组件初始化后再调不保证生效。
   * 故调用点放在 `onCreate` 最前面（早于任何页面/窗口创建）。
   */
  private applyWebMemoryProfile(): void {
    try {
      const api: number = deviceInfo.sdkApiVersion;
      if (api >= 12) {
        webview.WebviewController.setRenderProcessMode(webview.RenderProcessMode.SINGLE);
        hilog.info(DOMAIN, TAG, 'Web 渲染进程模式 = 单进程（sdkApi=%{public}d）', api);
        writeMemDiag(this.context.filesDir, `web-render-mode=single api=${api}`);
      } else {
        writeMemDiag(this.context.filesDir, `web-render-mode=skip api=${api}`);
      }
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'Web 渲染进程模式设置失败（保持默认）：%{public}s', err.message);
      writeMemDiag(this.context.filesDir, `web-render-mode=fail ${err.message}`);
    }
  }

  /**
   * 系统内存压力回调（UIAbility 生命周期，API 9 起）。
   *
   * 【为什么要接它】2026-10-19 的 MatePad Edge 现场只有系统侧 PSI/LowMemoryKill 记录，
   * 应用侧不知道"自己收到过哪一档压力"，也就无法区分"系统全局紧"与"我们涨太快"。
   * 现在每次回调都落 `files/diag-mem`（时间 + 档位），危急档再落持久标记
   * `files/diag-mem-critical` —— 下一次冷启动 Host 读到它就**关掉后台预热**。
   *
   * 【为什么调 trimMemoryByPressureLevel】API 14 起 ArkWeb 提供按压力档释放内核缓存的
   * 入口；它比"等系统来杀"早一步，且只释放 Web 内核可回收缓存，不影响页面状态。
   */
  onMemoryLevel(level: AbilityConstant.MemoryLevel): void {
    const critical: boolean = level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL;
    const low: boolean = level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW;
    const name: string = critical ? 'critical' : (low ? 'low' : 'moderate');
    hilog.warn(DOMAIN, TAG, '系统内存压力= %{public}s（level=%{public}d）', name, level as number);
    writeMemDiag(this.context.filesDir, `onMemoryLevel=${name} level=${level as number}`);
    try {
      if (deviceInfo.sdkApiVersion >= 14 && webEngineReady) {
        const pl: webview.PressureLevel = critical
          ? webview.PressureLevel.MEMORY_PRESSURE_LEVEL_CRITICAL
          : webview.PressureLevel.MEMORY_PRESSURE_LEVEL_MODERATE;
        webview.WebviewController.trimMemoryByPressureLevel(pl);
        writeMemDiag(this.context.filesDir, `trim=${critical ? 'critical' : 'moderate'}`);
      }
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'ArkWeb 内存回收调用失败：%{public}s', err.message);
      writeMemDiag(this.context.filesDir, `trim-fail ${err.message}`);
    }
    if (critical) {
      this.memoryCritical = true;
      markMemCritical(this.context.filesDir, 'onMemoryLevel=critical');
      try {
        this.handheldKeepAliveHeld = false;
        this.keepAliveGeneration++;
        this.keepAlive.forceRelease().catch((err: BusinessError) => {
          hilog.warn(DOMAIN, TAG, '危急内存释放保活失败：%{public}s', err.message);
        });
        writeMemDiag(this.context.filesDir, 'keepalive=force-release(memory-critical)');
      } catch (e) {
        const err = e as BusinessError;
        writeMemDiag(this.context.filesDir, `keepalive-release-fail ${err.message}`);
      }
    }
  }


  /**
   * specified 模式**复用**已有实例时的入口——「第二次打开同一会话只聚焦、不新开」的落点。
   *
   * 复用实例时页面不会重建，只有 AppStorage 这条通道能把新路由/新标题送进已有窗口，
   * 所以这里必须重新发布一次启动参数。
   */
  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onNewWant（复用已有实例）');
    this.applyLaunchParams(want);
    this.setupContinueImport(want);
    this.handleSpeechProbeWant(want);
    this.handleAuthReturnWant(want);
    if (this.windowId.length > 0) {
      // 会话被改名后再从通知点进来，任务栏/诊断页里的标签要跟上
      relabelWindow(this.windowId, this.ledgerLabel());
    }
  }

  /**
   * 账号授权完成页的 `dsh://open` 回跳。
   *
   * 官方页面在 desktop 模式下既会自动跳该 URI，也会把它挂在「返回 DeepSeek
   * Harness」按钮上。系统随后用 viewData 启动本 Ability；主实例通常是复用路径
   * （onNewWant），但窗口可能仍处于后台，所以这里显式 restore/show 一次。
   */
  private handleAuthReturnWant(want: Want): void {
    const uri: string = typeof want.uri === 'string' ? want.uri.trim().toLowerCase() : '';
    if (uri !== AUTH_RETURN_URI || this.launchParams.kind !== WindowKind.MAIN) {
      return;
    }
    hilog.info(DOMAIN, TAG, '账号授权完成：收到 dsh://open，唤回主窗');
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) {
      this.pendingAuthReturnWant = want;
      return;
    }
    try {
      win.restore().then(() => win.show()).catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, '账号回跳恢复主窗失败：%{public}s', err.message);
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, '账号回跳恢复主窗失败：%{public}s', (err as BusinessError).message);
    }
  }

  /**
   * Task 1 长语音探针的启动参数入口（2026-10-18，人工诊断用）。
   *
   * 触发：`hdc shell aa start -b com.dshm.mobileclient -a EntryAbility --ps dshProbe long --ps dshProbeSec 30`
   * 语义：只把参数转发给语音桥（探针在桥的轮询里跑），**不 await、不阻塞**生命周期；
   *       同一时刻只保留最新一条请求。真人不会用到，仅用于 Go/No-Go 取证。
   */
  private handleSpeechProbeWant(want: Want): void {
    const params: Record<string, Object> | undefined = want.parameters;
    if (params === undefined) {
      return;
    }
    const rawMode: Object | undefined = params['dshProbe'];
    if (rawMode === undefined) {
      return;
    }
    const mode: string = String(rawMode);
    const rawSecs: Object | undefined = params['dshProbeSec'];
    const parsed: number = rawSecs === undefined ? 30 : Number(String(rawSecs));
    const seconds: number = parsed > 0 ? parsed : 30;
    requestSpeechProbe(mode, seconds);
    hilog.info(DOMAIN, TAG, '语音探针请求：mode=%{public}s seconds=%{public}d', mode, seconds);
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    this.setupWindowStage(windowStage);
  }

  /**
   * 应用接续（目的端）：系统在接续启动时**不调 onWindowStageCreate**，改调本回调。
   * 首次建 UI 必须在这里完成与 onWindowStageCreate 相同的初始化（官方：迁移后需执行
   * 同样的初始化，否则页面/宿主链缺失）；热启动时窗口已就绪，只确保可见，
   * 会话由启动参数通道（dshLaunchAction）在页面侧打开。
   */
  onWindowStageRestore(windowStage: window.WindowStage): void {
    hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE onWindowStageRestore（接续目的端）');
    if (this.windowStageReady) {
      this.ensureWindowShown();
      return;
    }
    this.setupWindowStage(windowStage);
  }

  /**
   * 应用接续（源端）：把「当前会话」交给对端 —— 两层数据。
   *
   * ① 小数据：sid/title 放 wantParam（键位与卡片直达会话同构）；
   * ② 会话日志文件：>100KB 场景，按官方「文件资产迁移」路线 —— 会话文件拷进
   *    `distributedFilesDir`（hmdfs），包成 commonType.Asset 塞进分布式数据对象，
   *    经 save(targetDevice) 持久化；组网 id 经 wantParam 传对端。
   *
   * 【源端不退出】显式关闭系统默认的"接续后退出源端"：hmdfs 资产依赖源端在线可读，
   * 且正在跑的一轮任务在源端宿主进程里继续，接续不应把它杀掉。
   * 【失败不阻塞】任何一步失败都 AGREE —— 宁可只带应用过去，也不让接续失败。
   */
  async onContinue(wantParam: Record<string, Object>): Promise<AbilityConstant.OnContinueResult> {
    /*
     * 【时序（22:5x 二轮修正）】参数必须在本函数**任何 await 之前**写进 want（R2：
     * 返回时才序列化的实现会把 await 之后写的键丢掉）；但资产 save 又必须在返回前完成
     * （否则对端先 setSessionId、源端数据未落盘 ⇒ restored 不来 ⇒ 8s 超时）。
     * 两者同时满足的唯一写法：参数同步写完 → await 导出（setSessionId+save）→ 再返回。
     * API 18+ 的 onContinue 支持返回 Promise，本工程 targetSdk 26。
     */
    wantParam[wantConstant.Params.SUPPORT_CONTINUE_SOURCE_EXIT_KEY] = false;
    const sid: string = AppStorage.get<string>('dshActiveSessionId') ?? '';
    const title: string = AppStorage.get<string>('dshActiveSessionTitle') ?? '';
    if (sid.length === 0) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE onContinue：本端未上报当前会话，仅迁移应用');
      return AbilityConstant.OnContinueResult.AGREE;
    }
    wantParam[PARAM_SESSION_ID] = sid;
    wantParam[PARAM_TITLE] = title;
    const targetDevice: string = typeof wantParam['targetDevice'] === 'string'
      ? wantParam['targetDevice'] as string : '';
    if (targetDevice.length === 0) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 无 targetDevice，跳过文件迁移');
      return AbilityConstant.OnContinueResult.AGREE;
    }
    const distId: string = distributedDataObject.genSessionId();
    wantParam['dshmContinueDist'] = distId;
    try {
      await this.exportSessionForContinue(sid, title, targetDevice, distId);
      hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话数据导出完成（dist=%{public}s）', distId.slice(0, 6));
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 会话数据导出失败（降级：只迁移会话标识）');
    }
    return AbilityConstant.OnContinueResult.AGREE;
  }

  /**
   * 源端：定位当前会话日志 → 拷入分布式目录 → 以分布式对象+资产导出。
   * 文件位置：`<files>/dsh/home/sessions/<projectKey>/<sid>/session.v*.jsonl[.zstd]`。
   */
  private async exportSessionForContinue(sid: string, title: string,
    targetDevice: string, distId: string): Promise<void> {
    if (targetDevice.length === 0) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 无 targetDevice，跳过文件迁移');
      return;
    }
    const home: string = resolveHostDataDir(this.context.filesDir, !isHandheldForm()) + '/dsh/home';
    const located: ContinueSessionFile | undefined = this.locateSessionFile(home + '/sessions', sid);
    if (located === undefined) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 本端找不到会话日志文件 sid=%{public}s', sid);
      return;
    }
    if (located.size > CONTINUE_MAX_FILE_BYTES) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件过大（%{public}d 字节），跳过文件迁移', located.size);
      return;
    }
    const distDir: string = this.context.distributedFilesDir + '/dshm-continue';
    try {
      fs.mkdirSync(distDir);
    } catch (e) {
      /* 目录已存在 */
    }
    const distPath: string = distDir + '/' + sid + '-' + located.fileName;
    fs.copyFileSync(located.path, distPath);
    const stat: fs.Stat = fs.statSync(distPath);
    const asset: commonType.Asset = {
      name: located.fileName,
      uri: fileUri.getUriFromPath(distPath),
      path: distPath,
      createTime: String(stat.ctime),
      modifyTime: String(stat.mtime),
      size: String(stat.size)
    };
    const meta: ContinueSessionMeta = {
      sid: sid,
      title: title,
      projectKey: located.projectKey,
      fileName: located.fileName,
      size: located.size
    };
    const payload: ContinuePayload = new ContinuePayload();
    payload.dshmContinueMeta = JSON.stringify(meta);
    payload.dshmSessionFile = asset;
    /*
     * 【内联数据主通道（22:5x）】hmdfs 资产在第三方沙箱的跨机可读性依赖系统实现；
     * 现场存在「meta 到了、资产 path 读不到」的风险。会话日志通常几十 KB~几 MB，
     * 直接 base64 进对象字符串属性最稳；Asset 保留给超过内联上限的大文件。
     */
    if (located.size > 0 && located.size <= CONTINUE_MAX_INLINE_BYTES) {
      try {
        const rf: fs.File = fs.openSync(located.path, fs.OpenMode.READ_ONLY);
        const buf: ArrayBuffer = new ArrayBuffer(located.size);
        fs.readSync(rf.fd, buf);
        fs.closeSync(rf);
        payload.dshmSessionData = new util.Base64Helper().encodeToStringSync(new Uint8Array(buf));
      } catch (e) {
        hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 会话内联编码失败（降级走 Asset 通道）');
      }
    }
    this.continueDataObject = distributedDataObject.create(this.context, payload);
    await this.continueDataObject.setSessionId(distId);
    await this.continueDataObject.save(targetDevice);
    hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件已导出（%{public}d 字节），组网 id 已随参数传递',
      located.size);
  }

  /** 在 sessions/<projectKey>/<sid>/ 下定位会话日志（格式名有版本，用正则匹配）。 */
  private locateSessionFile(sessionsRoot: string, sid: string): ContinueSessionFile | undefined {
    if (sid.length === 0 || sid.indexOf('/') >= 0) {
      return undefined;
    }
    let keys: string[] = [];
    try {
      keys = fs.listFileSync(sessionsRoot);
    } catch (e) {
      return undefined;
    }
    for (let i: number = 0; i < keys.length; i++) {
      const dir: string = sessionsRoot + '/' + keys[i] + '/' + sid;
      let names: string[] = [];
      try {
        names = fs.listFileSync(dir);
      } catch (e) {
        continue;
      }
      let chosen: string = '';
      for (let j: number = 0; j < names.length; j++) {
        if (!CONTINUE_SESSION_FILE_RE.test(names[j])) {
          continue;
        }
        if (names[j].endsWith('.zstd')) {
          chosen = names[j];
          break;
        }
        if (chosen.length === 0) {
          chosen = names[j];
        }
      }
      if (chosen.length === 0) {
        continue;
      }
      const p: string = dir + '/' + chosen;
      try {
        const st: fs.Stat = fs.statSync(p);
        const out: ContinueSessionFile = {
          projectKey: keys[i], path: p, fileName: chosen, size: st.size
        };
        return out;
      } catch (e) {
        continue;
      }
    }
    return undefined;
  }

  /**
   * 目的端：加入组网接收会话文件（官方「分布式对象迁移」流程）。
   * 必须：先 on('status') 监听再 setSessionId；空对象属性保持 undefined，避免覆盖源端。
   * 落位完成后发布 dshContinueOpenJson，由页面直达该会话（页面侧处理首载/热载时序）。
   */
  private setupContinueImport(want: Want): void {
    const params: Record<string, Object> | undefined = want.parameters;
    if (params === undefined) {
      return;
    }
    const distRaw: Object | undefined = params['dshmContinueDist'];
    const distId: string = typeof distRaw === 'string' ? distRaw as string : '';
    if (distId.length === 0) {
      hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 非接续启动或缺少 dshmContinueDist，跳过导入');
      return;
    }
    const sidRaw: Object | undefined = params[PARAM_SESSION_ID];
    const titleRaw: Object | undefined = params[PARAM_TITLE];
    const sid: string = typeof sidRaw === 'string' ? sidRaw as string : '';
    const title: string = typeof titleRaw === 'string' ? titleRaw as string : '';
    hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 目的端开始接收会话数据 sid=%{public}s', sid.length > 0 ? sid : '(无)');
    this.continueImport = this.receiveSessionForContinue(distId, sid, title);
  }

  private async receiveSessionForContinue(distId: string, sid: string, title: string): Promise<void> {
    /*
     * 【对端根属性必须用「各字段为空的 Asset」】
     * 官方《应用接续开发指导·文件资产迁移》：对端创建分布式数据对象时，资产根属性不能为
     * undefined，必须给一个各字段为空串的 Asset，否则资产不会随 restored 同步过来
     * （现场表现：restored 到达后 asset 仍是 undefined → importContinueSession 直接返回）。
     */
    const emptyAsset: commonType.Asset = {
      name: '', uri: '', path: '', createTime: '', modifyTime: '', size: ''
    };
    const payload: ContinuePayload = new ContinuePayload();
    payload.dshmContinueMeta = undefined;
    payload.dshmSessionFile = emptyAsset;
    payload.dshmSessionData = undefined;
    const object: distributedDataObject.DataObject = distributedDataObject.create(this.context, payload);
    this.continueDataObject = object;
    const restored: Promise<void> = new Promise<void>((resolve): void => {
      const timer: number = setTimeout((): void => {
        hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 等待分布式数据 8s 超时（降级：只打开应用/本地会话）');
        resolve();
      }, CONTINUE_RESTORE_TIMEOUT_MS);
      object.on('status', (_sessionId: string, _networkId: string,
        status: 'online' | 'offline' | 'restored'): void => {
        if (status !== 'restored') {
          return;
        }
        clearTimeout(timer);
        this.importContinueSession(object, sid, title).then((): void => {
          resolve();
        }).catch((): void => {
          resolve();
        });
      });
    });
    try {
      await object.setSessionId(distId);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 加入组网失败（降级）');
      return;
    }
    await restored;
  }

  /** 目的端：把收到的会话文件写进本地 home/sessions（原子落位，不覆盖已有内容）。 */
  private async importContinueSession(object: distributedDataObject.DataObject,
    sid: string, title: string): Promise<void> {
    const typed: ContinuePayload = object as Object as ContinuePayload;
    const metaRaw: string | undefined = typed.dshmContinueMeta;
    const asset: commonType.Asset | undefined = typed.dshmSessionFile;
    const inline: string | undefined = typed.dshmSessionData;
    const hasInline: boolean = inline !== undefined && inline.length > 0;
    if (metaRaw === undefined || (!hasInline && (asset === undefined ||
      asset.path === undefined || asset.path.length === 0))) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 收到的接续数据不完整（meta=%{public}s inline=%{public}s asset=%{public}s）',
        metaRaw === undefined ? '无' : '有', hasInline ? '有' : '无',
        (asset !== undefined && asset.path !== undefined && asset.path.length > 0) ? '有' : '无');
      return;
    }
    let meta: ContinueSessionMeta;
    try {
      meta = JSON.parse(metaRaw) as ContinueSessionMeta;
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 接续 meta 解析失败');
      return;
    }
    const metaSid: string = meta.sid ?? '';
    const realSid: string = metaSid.length > 0 ? metaSid : sid;
    const fileName: string = meta.fileName ?? '';
    if (realSid.length === 0 || realSid.indexOf('/') >= 0 ||
      fileName.length === 0 || !CONTINUE_SESSION_FILE_RE.test(fileName)) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 接续数据字段不合法，放弃落位');
      return;
    }
    const home: string = resolveHostDataDir(this.context.filesDir, !isHandheldForm()) + '/dsh/home';
    const sessionsRoot: string = home + '/sessions';
    /*
     * 【L1 清理（23:2x）】上一版回退逻辑可能把会话写进 `sessions/workspace/` 这类
     * 非法目录：核心 listArtifacts 的身份校验失败会**整表抛错** ⇒ 会话列表为空 +
     * workspaceController 不可用。宿主启动前先整体挪进隔离区（保留数据、可回滚）。
     */
    this.quarantineStaleContinueDir(home);
    /*
     * 【2026-12-08 撤回：不再直接写 workspace.json（事故复盘）】
     * 上一版在热启动路径直接改写注册表，与宿主内存态竞态后结构不一致 ⇒ 核心
     * validateStoredState 抛错 ⇒ 整张注册表加载失败、workspaceController 不可用。
     * 正确方案是 docs/plans 第二轮的 B1（宿主内导入：解码/改 cwd/入册都由宿主完成），
     * 在它落地前这里只做「身份校验安全的落盘」，不碰注册表。
     *
     * 【必须用会话自己的 projectKey（22:5x 修复三）】
     * 官方 JSONL 持久化用 header.cwd 推导存储路径（encodeProjectKey(cwd)/<sid>/session.v4.jsonl.zstd）
     * 并做身份校验：日志不在「header 自己指的路径」上 ⇒ 判 corrupt ⇒ listArtifacts 抛错
     * ⇒ 整个会话列表为空、工作区服务不可用（现场：手机「暂无会话」+ workspace/create unavailable）。
     * 源端目录名就是 encodeProjectKey(cwd)，原样沿用即可；**绝不回退到别的工作区目录**。
     */
    const sourceKey: string = meta.projectKey ?? '';
    if (sourceKey.length === 0 || !CONTINUE_SANE_KEY_RE.test(sourceKey)) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 源会话 projectKey 不合法（%{public}s），放弃落位', sourceKey);
      return;
    }
    const projectKey: string = sourceKey;
    const dir: string = sessionsRoot + '/' + projectKey + '/' + realSid;
    const target: string = dir + '/' + fileName;
    try {
      if (fs.accessSync(target)) {
        hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 目标会话文件已存在（保留本机内容）');
      } else {
        try {
          fs.mkdirSync(dir, true);
        } catch (e) {
          /* 目录已存在 */
        }
        const staging: string = target + '.continue-tmp';
        let wrote: boolean = false;
        if (hasInline) {
          try {
            const bytes: Uint8Array = new util.Base64Helper().decodeSync(inline as string);
            const wf: fs.File = fs.openSync(staging,
              fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            fs.writeSync(wf.fd, bytes.buffer as ArrayBuffer);
            fs.closeSync(wf);
            wrote = true;
            hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件已内联落位（%{public}d 字节）', bytes.length);
          } catch (e) {
            hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 内联落位失败（尝试 Asset 通道）');
          }
        }
        if (!wrote && asset !== undefined && asset.path !== undefined && asset.path.length > 0) {
          try {
            fs.copyFileSync(asset.path, staging);
            wrote = true;
            hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件已经 Asset 通道落位');
          } catch (e) {
            hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE Asset 通道不可读（path 跨机不可达）');
          }
        }
        if (!wrote) {
          hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 落位失败：无可用数据通道（降级只打开应用）');
          return;
        }
        fs.renameSync(staging, target);
        hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件已落位 %{public}s', target);
      }
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 会话文件落位失败（降级）');
      return;
    }
    const metaTitle: string = meta.title ?? '';
    const openTitle: string = metaTitle.length > 0 ? metaTitle : title;
    AppStorage.setOrCreate<string>('dshContinueOpenJson',
      JSON.stringify(new ContinueOpenNotice(realSid, openTitle)));
  }

  /**
   * 把上一版可能留下的非法落点目录挪进隔离区。
   * 【为什么】`sessions/workspace/` 里的会话 header.cwd 与目录名不一致，核心持久化
   * 身份校验会抛 corrupt ⇒ 会话列表整表失败 ⇒ workspaceController 不可用（现场截图）。
   * 只 rename、不删数据，名字带时间戳可回滚。
   */
  private quarantineStaleContinueDir(home: string): void {
    const staleDir: string = home + '/sessions/workspace';
    if (!fs.accessSync(staleDir)) {
      return;
    }
    const quarantine: string = home + '/dshm-continue-quarantine';
    try {
      try {
        fs.mkdirSync(quarantine, true);
      } catch (e) {
        /* 已存在 */
      }
      fs.renameSync(staleDir, quarantine + '/workspace-' + Date.now());
      hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 已隔离旧落点目录 sessions/workspace（修复列表/工作区服务）');
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 隔离旧落点失败（继续）');
    }
  }

  /**
   * 自愈：启动时校验工作区注册表结构，损坏即旁路备份（不改、不删任何会话日志）。
   *
   * 【为什么需要】事故复盘：上一版在热启动路径直接改写 workspace.json，与宿主内存态
   * 竞态后结构不一致 ⇒ 核心 validateStoredState 抛错 ⇒ 注册表整表加载失败 ⇒
   * workspaceController 不可用、会话列表全空。自愈包把坏文件改名旁路，核心随后以
   * 空注册表启动；用户在手机上重新"选择工作区"即可，会话日志与文件原样还在。
   */
  private healWorkspaceRegistry(home: string): void {
    const file: string = home + '/storages/workspace.json';
    if (!fs.accessSync(file)) {
      return;
    }
    let text: string = '';
    try {
      text = fs.readTextSync(file);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 自愈：workspace.json 不可读');
      return;
    }
    let broken: string = '';
    let state: ContinueWorkspaceState | undefined = undefined;
    try {
      state = JSON.parse(text) as ContinueWorkspaceState;
    } catch (e) {
      broken = '无法解析';
    }
    if (broken.length === 0 && state !== undefined) {
      const unitName: string = state.unit?.name ?? '';
      const ids: string[] = state.global?.workspaceIds ?? [];
      const table: Record<string, ContinueWorkspaceRecord> | undefined = state.tables?.workspaces;
      if (unitName !== 'workspace') {
        broken = 'unit.name 异常';
      } else if (table === undefined) {
        broken = 'tables.workspaces 缺失';
      } else {
        const paths: Set<string> = new Set<string>();
        const accounted: Set<string> = new Set<string>();
        for (let i: number = 0; i < ids.length; i++) {
          const rec: ContinueWorkspaceRecord | undefined = table[ids[i]];
          if (rec === undefined) {
            broken = 'workspaceIds 引用缺失工作区';
            break;
          }
          const p: string = rec.path ?? '';
          if (p.length === 0) {
            broken = '工作区 path 为空';
            break;
          }
          if (paths.has(p)) {
            broken = '工作区 path 重复';
            break;
          }
          paths.add(p);
          const sids: string[] = rec.sessionIds ?? [];
          for (let j: number = 0; j < sids.length; j++) {
            if (accounted.has(sids[j])) {
              broken = '会话重复归属';
              break;
            }
            accounted.add(sids[j]);
          }
          if (broken.length > 0) {
            break;
          }
        }
      }
    }
    if (broken.length === 0) {
      return;
    }
    const backup: string = file + '.broken-' + Date.now();
    try {
      fs.renameSync(file, backup);
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 自愈：workspace.json 结构异常（%{public}s），已旁路备份 %{public}s',
        broken, backup);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 自愈：旁路失败（%{public}s）', broken);
    }
  }

  /**
   * 建窗前同步解析界面风格并写入 AppStorage。
   *
   * 鸿蒙原生界面不应创建主 ArkWeb：如果按异步默认值 'dsh' 先渲染首帧，
   * Web 组件和 render 进程会被拉起，即使随后切回 harmony 进程也已存在。
   */
  private bootstrapUiStyleSync(): void {
    let style: UiStyle | undefined = this.prefs.loadUiStyleSync(this.context);
    let notice: string = '';
    const policy: string = this.prefs.loadUiStylePolicyVersionSync(this.context);
    const needsDefault: boolean = policy !== UI_STYLE_POLICY_VERSION || style === undefined;
    if (needsDefault) {
      /*
       * 手机端界面风格默认策略（2026-12-22 调整）：
       *   · 新装与升级统一默认官方 DSH 原生界面；
       *   · 旧版曾把新装默认的鸿蒙原生自动落盘，这里一次性归一为 DSH，
       *     落盘策略版本后保留用户后续手动切换的风格；
       *   · 升级用户首次给出一次性提示，可手动切换鸿蒙原生界面。
       */
      let upgraded: boolean = false;
      try {
        const bundle: bundleManager.BundleInfo =
          bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
        upgraded = bundle.updateTime > bundle.installTime + 1000;
      } catch (e) {
        upgraded = false;
      }
      const previous: UiStyle | undefined = style;
      style = UiStyle.DSH;
      this.prefs.saveUiStyleSync(this.context, style);
      if (policy !== UI_STYLE_POLICY_VERSION) {
        this.prefs.saveUiStylePolicyVersionSync(this.context, UI_STYLE_POLICY_VERSION);
        if (upgraded && previous !== UiStyle.DSH) {
          notice = '1';
        }
      }
    }
    this.uiStyleBootstrapped = true;
    AppStorage.setOrCreate<string>(KEY_UI_STYLE, style as string);
    if (notice.length > 0) {
      AppStorage.setOrCreate<string>(KEY_UI_STYLE_NOTICE, notice);
    }
  }

  /** onWindowStageCreate / onWindowStageRestore 共用的窗口阶段初始化（接续目的端不重复建 UI）。 */
  private setupWindowStage(windowStage: window.WindowStage): void {
    this.windowStageReady = true;
    // Main window is created, set main page for this ability
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');

    // 不把生命周期方法改成 async：系统按「回调返回」判断阶段完成，async 会让它就绪判定
    // 与实际就绪错位；且 ArkTS 会对浮动 Promise 报警。改为记下 Promise，需要时再续接。
    this.memoryReady = this.memory.attach(this.context);
    this.memoryReady.then(() => {
      hilog.info(DOMAIN, TAG, '窗口记忆已就绪（preferences）');
    }).catch((_error: Object) => {
      // attach 内部已兜底（失败时 store = undefined），这里只防御意外；不影响任何功能
      hilog.warn(DOMAIN, TAG, '窗口记忆 attach 异常，几何记忆降级');
    });

    // Host 连接记忆：只在**主窗**上做自动重连的读取与发布。
    // 会话窗（specified 启动、key = session:<id>）是「打开某个会话」，不是「启动应用」，
    // 让它也去自动重连会造成多窗口同时发起认证竞争——而连接池本来就该是单例，
    // 主窗做完之后其它窗口直接复用即可。
    if (this.launchParams.kind === WindowKind.MAIN) {
      // 主窗 stage 已就绪：`dsh/home` 此时必已可写，再写一次作为 onForeground 的兜底。
      writeAppLifecycle(this.context.filesDir, true, 'onWindowStageCreate');
      this.publishRememberedHost();
      // 通知也只在主窗注册：`SessionHub` 的钩子只有一个槽位，
      // 若每个窗口都注册，多窗口下会出现"发 N 条同样的通知"。
      this.setupNotifications();
      this.setupScreenWatcher();

      /*
       * 申请长时任务（后台保活）：窗口**还在、只是不可见**时（最小化 / 切到别的应用 /
       * 只关了会话窗而主窗仍在后台）不让系统挂起本进程 —— 与 Host 的那条长连接与正在跑的
       * 任务都要靠它活着。关闭主窗按系统默认退出；切后台或最小化时，才按需申请保活。
       *
       * 只在主窗申请：与会话窗共享同一进程，一个长时任务就够；
       * 每个实例各申请一次会让引用计数虚高、且系统侧重复登记。
       */
      BackgroundTransfer.init();
      this.keepAlive.onTransferEvent = (event: string): void => BackgroundTransfer.record(event);
      this.keepAlive.attach(this.context);
      hilog.info(DOMAIN, TAG, '移动端：长时任务只在 onBackground 且有在途任务时按需申请');
    }

    // 主界面 = Web 壳页：官方 apps/desktop 的鸿蒙等价物（loadURL → Host web UI）。
    // 移动端只保留 WebApp 主页面；旧 Index/Poc1 原生页已移除。
    // 手持形态（手机/平板）先接上「跟随屏幕旋转」再载入 Web 壳页：官方 Web 界面按桌面宽度排布，
    // 竖屏放不下两栏（2026-10-06 手机真机：设置对话框宽 1113 px，右侧内容被裁到屏外），
    // 横过来才完整；朝向交给传感器**且受系统旋转锁定管辖**（口径：锁定不转、解锁才转）。判据与理由见
    // platform 的 followScreenRotationOnHandheld；平板 desktop 形态此处为空操作。
    followScreenRotationOnHandheld(windowStage);
    /*
     * 折叠屏再叠一层（2026-10-28，与 entry 模块同步）：手机档同样跑在折叠屏上
     * （折叠屏的 deviceType 就是 phone）—— 单屏锁竖屏、展开跟屏。
     * **非折叠屏直接早退**，直板手机的既有行为一个字节不变。
     */
    applyFoldableOrientation(windowStage);
    this.revokeDecorStyle();
    this.decorStage = windowStage;
    this.decorContentReady = false;
    /*
     * 【2026-11-21 启动期沉浸】深色系统下启动页显示期间状态栏仍是白的：
     * `enterHandheldImmersive()` 在 loadContent 回调**之后**才执行，且原先只设透明状态栏、
     * 没设窗口底色 ⇒ 透明后露出默认白底（APP 区深色、状态栏白）。
     * 这里在 loadContent **之前**先把 layout-fullscreen + 窗口底色 + 图标明暗设好，
     * 启动页首帧即与页面同色；失败由 afterWindowStageReady 的那次兜底。
     */
    if (isHandheldForm()) {
      try {
        const early: window.Window = windowStage.getMainWindowSync();
        const earlyChrome = windowChromeFor(this.appearanceMode());
        try {
          early.setWindowBackgroundColor(earlyChrome.bg);
        } catch (e) {
          // 窗口未就绪：忽略
        }
        early.setWindowLayoutFullScreen(true).then((): Promise<void> => {
          return early.setWindowSystemBarProperties({
            statusBarColor: SYSTEM_BAR_HANDOFF_BG,
            statusBarContentColor: earlyChrome.content,
            isStatusBarLightIcon: earlyChrome.lightIcon
          });
        }).then((): void => {
          hilog.info(DOMAIN, TAG, '启动期沉浸：基础色=%{public}s 图标=%{public}s',
            earlyChrome.bg, earlyChrome.lightIcon ? '浅色' : '深色');
        }).catch((e: BusinessError): void => {
          hilog.warn(DOMAIN, TAG, '启动期沉浸设置失败（afterWindowStageReady 兜底）：%{public}s', e.message);
        });
      } catch (e) {
        hilog.warn(DOMAIN, TAG, '启动期沉浸取窗失败（afterWindowStageReady 兜底）');
      }
    }
    windowStage.loadContent('pages/WebApp', (err) => {
      if (this.decorStage !== windowStage) {
        return;
      }
      this.decorContentReady = !err.code;
      if (err.code) {
        hilog.error(DOMAIN, 'testTag', 'Failed to load the content. Cause: %{public}s', JSON.stringify(err));
      } else {
        hilog.info(DOMAIN, 'testTag', 'Succeeded in loading the content.');
      }
      // 内容加载完成后再登记台账：台账是「窗口已可用」的证据面，登记过早会给出假阳性。
      // 加载失败也照常登记——台账要反映的是**窗口**，不是页面加载成功与否。
      this.afterWindowStageReady(windowStage);
      /* 【启动链埋点 2026-11-01】W 级：info 在端侧导出的日志里看不到（实证：本应用 0 条 I 级）。
       * 这一行是「页面树建好、准备调度宿主链」的证据点；没有它 ⇒ 连 loadContent 回调都没到。 */
      hilog.warn(DOMAIN, TAG, 'DSHM-TRACE loadContent 回调到达，准备调度宿主链');
      // 首帧之后再拉宿主（见 HOST_START_DELAY_AFTER_FIRST_FRAME_MS 与 onCreate 里的注释）
      this.scheduleHostStartAfterFirstFrame(err.code ? 0 : HOST_START_DELAY_AFTER_FIRST_FRAME_MS);
    });
  }

  /**
   * 把"取核心 + 起 Host"排到首帧之后（一次性）。
   *
   * 【为什么不在 onCreate 直接跑】见 `onCreate` 里那段注释：同步段会和首帧抢 ArkTS 线程，
   * 直接把 AGC 的启动时延指标顶穿。
   * 【为什么是一次性】同一个 Ability 实例可能多次走到 `onWindowStageCreate`（重建）；重复调度
   * 会让 `installBundled` 与 `host.start()` 排队跑第二遍（前者幂等但贵，后者会撞端口）。
   * 会话窗是**独立实例**，各自调度一次 —— 与改动前的 onCreate 口径逐字一致（`DshHost.start()`
   * 自己有 `isRunning()` 早退，第二份只会认领已存在的宿主，不会起第二个进程）。
   * 【失败兜底】`loadContent` 报错时按 0 延迟立刻跑 —— 页面已经不可用，此时优先把宿主拉起来。
   */
  private scheduleHostStartAfterFirstFrame(delayMs: number): void {
    if (this.hostStartScheduled) {
      return;
    }
    this.hostStartScheduled = true;
    setTimeout(async (): Promise<void> => {
      hilog.warn(DOMAIN, TAG, '首帧后启动宿主链（延迟 %{public}d ms）', delayMs);
      /*
       * 【启动链埋点 2026-11-01】3 秒心跳：区分"卡住"与"只是慢"。
       *
       * 为什么需要：下面两个 await（1.1.4 数据迁移、目录授权）都在启动页盖着的时候跑，
       * 任何一个不 resolve，就再也走不到 `autoStartHostForDiagnosis()`，
       * 而它里面才是 `startHost` —— 端侧表现就是"启动页永远不动、日志里一条 Host 记录都没有"。
       * 心跳在等待期间每 3 秒打一行 W，抓一次日志就能看出停在哪一段、等了多久。
       * 只在这两个 await 期间存在，进入 Host 链前就 clear，不留常驻开销。
       */
      const waitedFrom: number = Date.now();
      const ticker: number = setInterval(() => {
        hilog.warn(DOMAIN, TAG, 'DSHM-TRACE 宿主链仍在前置等待（已等 %{public}d ms）',
          Date.now() - waitedFrom);
      }, 3000);
      let migrated: LegacyStorageMigrationResult;
      let grants: string;
      try {
        migrated = await this.legacyMigrationReady;
        hilog.warn(DOMAIN, TAG, '宿主启动前确认 1.1.4 数据迁移：%{public}s（files=%{public}d）',
          migrated.status, migrated.files);
        grants = await this.folderGrantsReady;
        hilog.warn(DOMAIN, TAG, '宿主启动前确认目录授权：%{public}s', grants);
      } finally {
        clearInterval(ticker);
      }
      /* 应用接续：会话文件落位完成后再起宿主，保证首载会话列表已包含接续会话。 */
      if (this.continueImport !== null) {
        try {
          await this.continueImport;
          hilog.info(DOMAIN, TAG, 'DSHM-CONTINUE 会话数据落位完成，继续启动宿主');
        } catch (e) {
          hilog.warn(DOMAIN, TAG, 'DSHM-CONTINUE 会话数据落位异常（继续启动宿主）');
        }
      }
      this.autoStartHostForDiagnosis();
      // Web 仍在宿主完成鉴权导航后挂载，提前完成引擎初始化。
      this.warmWebEngineOnce();
    }, delayMs);
  }

  /**
   * 预热 ArkWeb 引擎（全局一次，与宿主启动并行）。
   *
   * 【为什么要抽成方法】静态全局能力 + 模块级 `webEngineWarmed` 守卫，保证多窗口只调一次。
   * 异常只记日志：引擎装载失败时 Web 组件首次挂载会自建，功能不受影响。
   */
  private warmWebEngineOnce(): void {
    if (AppStorage.get<string>(KEY_UI_STYLE) === UiStyle.HARMONY) {
      // 鸿蒙原生界面是本地遥控器，不启动 ArkWeb 引擎；切回 DSH 时由 Web 组件自行初始化。
      return;
    }
    if (webEngineWarmed) {
      return;
    }
    webEngineWarmed = true;
    const t0: number = Date.now();
    try {
      webview.WebviewController.initializeWebEngine();
      webEngineReady = true;
      hilog.warn(DOMAIN, TAG, 'DSHM-TRACE ArkWeb 引擎预热完成（%{public}d ms，与宿主启动并行）',
        Date.now() - t0);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'ArkWeb 引擎预热失败（降级：Web 组件首挂时自建）：%{public}s',
        (e as Error).message);
    }
  }

  onWindowStageDestroy(): void {
    this.revokeDecorStyle();
    // 折叠事件解绑（幂等；非折叠屏为空操作）。
    releaseFoldableOrientation();
    // Main window is destroyed, release UI related resources
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageDestroy');

    // 只清理**本实例**的东西。这里刻意不触碰任何共享资源，也不遍历其他窗口——
    // 「关任一窗口不影响其他窗口与其连接」这条验收，正是靠这里的克制成立的。
    if (this.geometryTimer !== -1) {
      clearTimeout(this.geometryTimer);
      this.geometryTimer = -1;
    }
    this.decorContentReady = false;
    this.decorStage = undefined;
    this.unbindGeometry(this.mainWindow);
    this.mainWindow = undefined;
    if (this.windowId.length > 0) {
      unregisterWindow(this.windowId);
      hilog.info(DOMAIN, TAG, '窗口已注销 id=%{public}s', this.windowId);
      this.windowId = '';
    }
  }

  /** 系统准备终止 Ability 时，先协作式停止当前进程内的本地 Host。 */
  onPrepareToTerminate(): boolean {
    if (this.launchParams.kind !== WindowKind.MAIN || windowCount() > 1) {
      return false;
    }
    if (this.exiting) {
      return false;
    }
    this.exiting = true;
    // 不 await：系统按本回调的返回值决定是否继续终止，回调必须立刻返回。
    // 收尾里 `host.stop()` 的"停止请求"文件是**同步**写下的（见 DshHost.stop），
    // 所以即使进程随后就被结束，宿主也已经收到停止请求。
    this.finalizeBeforeExit('系统关闭主窗（最后一个窗口）').catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, '系统关闭路径收尾异常（进程即将结束）：%{public}s', err.message);
    });
    return false;
  }

  /**
   * 返回（实体键 / 侧滑）—— 2026-11-07，与 entry 壳同款。
   * 手机壳只有手持档，一律接住并转发给页面做逐级返回；页面真的无可关的层时才最小化。
   */
  onBackPressed(): boolean {
    const tick: number = AppStorage.get<number>('dshBackTick') ?? 0;
    AppStorage.setOrCreate<number>('dshBackTick', tick + 1);
    return true;
  }

  /**
   * 系统配置变化（深浅色 / 语言等）—— 第 11 轮 N3，与 entry 壳对齐。
   * 前台实时切系统深浅：① 立即重放窗口外观（状态栏图标色 / 底键配色 / 窗口底色；
   * onForeground 只在回前台时收敛，切深浅那一刻不会触发）；② 递增 dshConfigTick
   * 通知页面刷新启动页 splashDark 与启动/错误页的窗口外观（页面此时可能还没收到 web 主题上报）。
   */

  onForeground(): void {
    // Ability has brought to foreground
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onForeground');
    this.revokeDecorStyle();
    this.appBackgrounded = false;
    this.decorForeground = true;
    this.refreshDecorCaps(this.mainWindow);
    if (this.launchParams.kind === WindowKind.MAIN) {
      writeAppLifecycle(this.context.filesDir, true, 'onForeground');
      AppStorage.setOrCreate<boolean>(KEY_APP_FOREGROUND_ACTIVE, true);
      // 通知原生壳刷新当前会话：后台期间 WebSocket/事件流可能挂起，回前台必须补拉历史。
      const fgTick: number = AppStorage.get<number>(KEY_APP_FOREGROUND) ?? 0;
      AppStorage.setOrCreate<number>(KEY_APP_FOREGROUND, fgTick + 1);
    }

    /*
     * 【手持档：回前台就释放长时任务】通知的生命周期与任务绑定（官方《长时任务(ArkTS)》）
     * ⇒ 释放即撤掉那条「正在运行数据传输任务」；同时清掉"用户停过"的标志，
     * 让**下一个**后台周期可以重新按需申请（官方接入规范只禁止"立即再申请"）。
     */
    this.keepAlive.noteForeground();
    /* 回前台重置授权缓存：用户可能就是在这之后才去设置里打开通知的。 */
    this.notifyChecked = false;
    /*
     * 【2026-10-29：回前台同时撤掉"本周期想保活"】`noteBackground(false)` 会 `clearRenew()`，
     * 否则"取消→续期"的退避链会带着上一次后台周期的意图跑到前台来。
     * 必须在 `releaseHandheldKeepAlive()` 之前调用（那里的注释解释了先置前台再释放的原因）。
     */
    this.keepAlive.noteBackground(false);
    this.stopCardStateWatch();
    this.releaseHandheldKeepAlive();
    // 回前台也收敛一次：切换外观 → 回前台这条路上，页面那条链可能还没跑完
    this.reassertWindowChrome('foreground');

    // 回到前台时确保主窗真的在屏上。
    //
    // 【为什么需要在 onForeground 里做】从任务列表唤回本应用时，系统只是把任务
    // 切到前台，并不一定撤销窗口的**最小化**状态（用户可能自己最小化过，或窗口停在别的虚拟桌面）。
    // 这里补一次恢复，点图标才真的看得到界面。
    if (this.launchParams.kind === WindowKind.MAIN) {
      this.ensureWindowShown();
    }
  }

  /**
   * 任务状态轮询（2026-11-04，任务完成通知/提示音的主链路）。
   *
   * 【为什么轮询文件、而不是听 WebView 事件】用户需求是「**不论 App 在前台还是后台**」。
   * WebView 的 turn 事件在后台会被节流/挂起，实测结果就是"完全没有通知"。
   * 宿主（Host）对前后台无感，它把 turn 生命周期写进 `task-state.json`；
   * ArkTS 每 5 s 读一次即可，恢复前台时也能补齐（不丢事件）。
   *
   * 【两条动作】
   *   · `active=true` 且 taskId 变了 ⇒ 发"任务进行中"进度通知（静默、ongoing）
   *   · `seq` 变新（一次新的结束）⇒ 撤进度 → 发"任务完成"（新 ID + 带声音渠道）
   *     → 发布失败才播随包提示音兜底
   */
  private startTaskWatch(): void {
    if (this.taskWatchTimer !== -1) {
      return;
    }
    this.taskWatchTimer = setInterval((): void => {
      this.pollTaskState();
    }, 5000);
    this.diagTaskWatch(`watch started filesDir=${this.context.filesDir}`);
    hilog.info(DOMAIN, TAG, '任务状态轮询已启动（5 s；源 task-state.json）');
  }

  private stopTaskWatch(): void {
    if (this.taskWatchTimer !== -1) {
      clearInterval(this.taskWatchTimer);
      this.taskWatchTimer = -1;
    }
  }

  /**
   * 轮询诊断（独立于通知权限，2026-11-04 复测反馈"连 diag-notify 都没有"）。
   *
   * 【为什么必须另开一个文件】`diag-notify` 只在**真的走到 publish** 时才写；一旦
   * 权限检查失败或 `task-state.json` 不存在，整条链静默 ⇒ 现场无法区分
   * "轮询没跑 / 文件没写 / 权限没开 / 发布失败" 四种情况。这个文件每次轮询都记一行事实。
   */
  private diagTaskWatch(line: string): void {
    try {
      const p: string = `${this.context.filesDir}/diag-taskwatch`;
      const f: fs.File = fs.openSync(p, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.APPEND);
      try {
        fs.writeSync(f.fd, `${new Date().toISOString()} ${line}\n`);
      } finally {
        fs.closeSync(f);
      }
    } catch (e) {
      /* 诊断失败不影响任务 */
    }
  }

  /** 仅在状态键变化时写诊断，避免空闲轮询每 5s 追加日志。 */
  private diagTaskWatchOnce(key: string, line: string): void {
    if (key === this.lastTaskDiag) {
      return;
    }
    this.lastTaskDiag = key;
    this.diagTaskWatch(line);
  }

  private pollTaskState(): void {
    let text: string = '';
    try {
      /*
       * 【路径必须与 Host 一致（2026-11-04 复测三）】
       * Host 写的是 `$DSH_HOME/task-state.json`，而 `DSH_HOME` 在端侧恒为
       * `<filesDir>/dsh/home`（见 hostcore/app/main.js 的 HOME_DIR）。
       * 上一版这里写成了 `<filesDir>/task-state.json` —— 两个目录，永远读不到，
       * 表现为"轮询在跑、文件不存在"。同目录下 `card-state.json` 证明这条路径是对的。
       */
      const p: string = `${this.context.filesDir}/dsh/home/task-state.json`;
      if (!fs.accessSync(p)) {
        this.diagTaskWatchOnce('missing', `poll: 读不到 ${p}（Host 还没写 / turn 事件没到？）`);
        return;
      }
      text = fs.readTextSync(p);
    } catch (e) {
      this.diagTaskWatchOnce(`readerr:${(e as Error).message}`,
        `poll: 读 task-state.json 失败 ${(e as Error).message}`);
      return;
    }
    let rec: Record<string, Object> = {};
    try {
      rec = JSON.parse(text) as Record<string, Object>;
    } catch (e) {
      return;
    }
    const active: boolean = rec.active === true;
    const taskId: string = String(rec.taskId ?? '');
    /*
     * 【2026-11-11 点击直达】task-state.json 本来就带 sessionId（hostcore 写入），
     * 但这里从没读过它 ⇒ 完成/进度通知挂不上路由，点击只能把应用拉到前台。
     */
    const taskSessionId: string = String(rec.sessionId ?? '');
    const title: string = String(rec.title ?? '').length > 0
      ? String(rec.title) : this.textRes($r('app.string.phone_task_notify_default_title'), 'DSHM 任务');
    const state: string = String(rec.state ?? '');
    const seq: number = Number(rec.seq);
    if (!Number.isFinite(seq)) {
      return;
    }
    const at: string = String(rec.at ?? '');
    const doneKey: string = `${taskId}|${at}`;
    const turn: number = Number(rec.turn);
    const durationMs: number = Number(rec.durationMs);
    /* "第 N 轮" + 耗时：让同一会话里反复跑的任务在通知栏可区分（用户反馈"内容都一样"）。 */
    const turnLabel: string = Number.isFinite(turn) && turn > 0
      ? this.textRes($r('app.string.phone_task_notify_turn'), '第 %d 轮', [String(turn)]) : '';
    const secs: number = Number.isFinite(durationMs) && durationMs > 0
      ? Math.max(1, Math.round(durationMs / 1000)) : 0;
    /* 首轮只对齐基线：装包后的第一次轮询不该把"上一个已完成任务"再弹一遍。 */
    if (!this.taskWatchPrimed) {
      this.taskWatchPrimed = true;
      this.lastDoneKey = active ? '' : doneKey;
      /*
       * 【基线不能吞掉"正在跑的任务"（2026-11-04 复测三）】旧写法在 active=true 时把
       * `progressTaskId` 直接设成本次 taskId，导致下一拍判定"taskId 没变" ⇒ **进度通知永远不发**
       * （复测里只看到了 completion）。置空后，下一拍就会为该任务发一次进度通知。
       */
      this.progressTaskId = '';
      this.diagTaskWatch(`primed: active=${active} taskId=${taskId} seq=${seq} state=${state} at=${at}`);
      return;
    }
    this.diagTaskWatchOnce(`state:${active}|${taskId}|${seq}|${state}|${at}`,
      `poll: active=${active} taskId=${taskId} seq=${seq} state=${state}`
      + ` lastDoneKey=${this.lastDoneKey.length > 0 ? 'set' : 'empty'}`
      + ` progressTaskId=${this.progressTaskId}`);
    /* ① 任务开始：发进度通知（同一 taskId 只发一次） */
    if (active && taskId.length > 0 && taskId !== this.progressTaskId) {
      this.progressTaskId = taskId;
      /*
       * 【不再"权限不就绪就 return"（2026-11-04 复测二的教训）】
       * 旧写法在 `ensureNotifyReady()` 假时直接返回，**一条日志都不留**，
       * 于是现场看到的是"什么都没有"，无法区分权限/渠道/发布哪个环节。
       * 现在：照常尝试申请，然后把发布交给 NotificationCenter —— 它内部会在
       * `enabled=false` 时写 `progress SKIP …`、失败时写 `completion FAIL code=…`。
       */
      this.ensureNotifyReady().then((_ok: boolean) => {
        const runningWord: string = this.textRes($r('app.string.phone_task_notify_running'), '正在执行');
        const progressTitle: string = this.textRes($r('app.string.phone_task_notify_progress_title'), 'DSHM 任务进行中');
        const progressText: string = turnLabel.length > 0
          ? `${title} · ${turnLabel} · ${runningWord}` : `${title} · ${runningWord}`;
        this.notifier.publishProgress(taskId, progressTitle, progressText, taskSessionId).then((pid: number) => {
          this.diagTaskWatch(`publishProgress → id=${pid}`);
        }).catch((_e: Object) => {
        });
      }).catch((_e: Object) => {
      });
      return;
    }
    /* ② 任务结束：seq 变新 ⇒ 完成通知 + 兜底提示音 */
    if (!active && doneKey !== this.lastDoneKey) {
      this.lastDoneKey = doneKey;
      this.progressTaskId = '';
      const failed: boolean = state === 'error';
      this.ensureNotifyReady().then((_ok: boolean) => {
        const head: string = failed
          ? this.textRes($r('app.string.phone_task_notify_failed'), '任务失败')
          : this.textRes($r('app.string.phone_task_notify_done'), '任务完成');
        const titleLine: string = turnLabel.length > 0 ? `${head} · ${turnLabel}` : head;
        const tail: string = secs > 0
          ? this.textRes($r('app.string.phone_task_notify_done_with_time'), '已完成 · 耗时 %d 秒', [String(secs)])
          : (failed
            ? this.textRes($r('app.string.phone_task_notify_exec_failed'), '执行失败')
            : this.textRes($r('app.string.phone_task_notify_completed'), '已完成'));
        const body: string = `${title} · ${tail}`;
        this.notifier.publishCompletion(taskId.length > 0 ? taskId : 'task', titleLine,
          body, failed, taskSessionId).then((id: number) => {
          this.diagTaskWatch(`publishCompletion → id=${id} failed=${failed}`);
          /*
           * 【2026-11-05 口径：提示音一律走**系统**提示音，不再播随包音频】
           *
           * 上一版（2026-11-04）在这里**无条件**播随包音频，理由是"渠道可能被静音，
           * 用户实测什么也没听到"。代价是与 PC/平板端相反（那边通知发出就静音），
           * 并且可能双响。现在统一为：**应用只发通知，声音由系统渠道负责**；
           * 渠道若被建成静音，由 `NotificationCenter.ensureSlots()` 重建渠道、
           * 必要时改走 `SOCIAL_COMMUNICATION`（系统保证有声），而不是自己播一份。
           */
          if (id <= 0) {
            this.diagTaskWatch('done-sound: 通知未发出 ⇒ 无提示音（随包音频已按口径停用）');
          } else {
            this.diagTaskWatch(`done-sound: 由系统通知渠道音负责 id=${id}`);
          }
        }).catch((_e: Object) => {
        });
      }).catch((_e: Object) => {
      });
    }
  }

  /** 通知就绪（授权 + 渠道）；失败不抛，交给调用方决定降级。 */
  private async ensureNotifyReady(): Promise<boolean> {
    try {
      return await this.prepareNotify();
    } catch (e) {
      return false;
    }
  }

  /**
   * 手持档进后台：**只有真有活干**才申请长时任务（没有就不申请 ⇒ 不弹那条通知）。
   *
   * 新版 Host 的 task-state.json 用 anyActive 表示所有会话的在途状态。
   * card-state 仅展示最近会话，不能用它的 done 判定其它会话也已结束。
   *
   * 【为什么放在 onBackground 而不是 onCreate】官方明文建议；且用户在 2026-10-16 明确反馈
   * 常驻通知"很吓人"。
   */
  /** 系统浏览器授权期间，即便没有运行中的任务也要临时保活 Host，确保 127.0.0.1 回调可达。 */
  private accountBrowserLoginPending(): boolean {
    return AppStorage.get<boolean>(KEY_ACCOUNT_BROWSER_LOGIN) === true;
  }

  /** 手持档是否需要保活：有在跑的任务，或正在等待系统浏览器登录回调。 */
  private handheldKeepAliveWanted(): boolean | undefined {
    const taskRunning: boolean | undefined = this.readCardStateRunning();
    if (this.accountBrowserLoginPending()) {
      return true;
    }
    return taskRunning;
  }

  private maybeAcquireHandheldKeepAlive(): void {
    this.startCardStateWatch();
    const running: boolean | undefined = this.handheldKeepAliveWanted();
    this.reconcileHandheldKeepAlive(running);
    // 发出消息立即切走时，Host 的卡片写入会合并 500ms。只在首读尚未运行时提前复查一次。
    if (running !== true && this.cardStateTimer >= 0 && this.earlyStateTimer < 0) {
      this.earlyStateTimer = setTimeout((): void => {
        this.earlyStateTimer = -1;
        if (this.appBackgrounded) {
          this.reconcileHandheldKeepAlive(this.handheldKeepAliveWanted());
        }
      }, 650);
    }
  }

  private startCardStateWatch(): void {
    if (this.cardStateTimer >= 0 || !isHandheldForm()) {
      return;
    }
    this.cardStateTimer = setInterval((): void => {
      this.reconcileHandheldKeepAlive(this.handheldKeepAliveWanted());
    }, HANDHELD_CARD_STATE_POLL_MS);
  }

  private stopCardStateWatch(): void {
    if (this.earlyStateTimer >= 0) {
      clearTimeout(this.earlyStateTimer);
      this.earlyStateTimer = -1;
    }
    if (this.cardStateTimer < 0) {
      return;
    }
    clearInterval(this.cardStateTimer);
    this.cardStateTimer = -1;
  }

  /**
   * task-state 直接覆写，遇到半写入等待下次轮询。读不到或形状未知时返回 undefined，保持当前保活状态；
   * 下一次轮询会继续尝试，避免一次临时读失败把仍在运行的任务提前释放。
   */
  private readCardStateRunning(): boolean | undefined {
    try {
      const taskPath: string = `${this.context.filesDir}/dsh/home/task-state.json`;
      if (fs.accessSync(taskPath)) {
        const task = JSON.parse(fs.readTextSync(taskPath)) as HandheldTaskProbe;
        if (task && typeof task.anyActive === 'boolean' && typeof task.updatedAt === 'number'
          && task.updatedAt >= PHONE_BOOT_MS && task.updatedAt <= Date.now()) {
          return task.anyActive;
        }
      }
      // 兼容未生成聚合状态的旧宿主。
      const path: string = `${this.context.filesDir}/dsh/home/card-state.json`;
      if (!fs.accessSync(path)) {
        return undefined;
      }
      const parsed = JSON.parse(fs.readTextSync(path)) as HandheldCardStateProbe;
      if (!parsed || typeof parsed !== 'object' || !parsed.session
        || typeof parsed.session.state !== 'string') {
        return undefined;
      }
      return parsed.session.state === 'running';
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, '读取后台任务快照失败（保持当前保活状态）：%{public}s', e.message);
      return undefined;
    }
  }

  private reconcileHandheldKeepAlive(running: boolean | undefined): void {
    if (!isHandheldForm() || !this.appBackgrounded || this.memoryCritical) {
      return;
    }
    /*
     * 【2026-10-29 修：本后台周期是否"想保活"必须告诉 KeepAlive】
     *
     * 系统取消后的**退避续期**（`KeepAlive.installCancelListener`）的判据是
     * `!userInitiated && backgroundWanted && refs > 0`；而 `backgroundWanted` 只由
     * `noteBackground()` 置位。phone 此前**一次都没调过**它 ⇒ 恒为初值 false ⇒
     * `DATA_TRANSFER` 超过官方 10 分钟期限被系统取消后只记一行 `renew 跳过`，
     * 随后 Host 被冻结 —— "熄屏就断"在 phone 上根本不会自愈（entry 已接，phone 漏了）。
     *
     * 判据与 entry 同源：**本后台周期有在跑的任务/待决事项**（`running`），
     * 并且此刻确实处于后台。读数未知（undefined）时保持既有值不动（别误清掉续期）。
     * `noteBackground(false)` 会顺手 `clearRenew()`，所以"任务跑完"也会停掉续期，不会空转。
     */
    if (running !== undefined) {
      this.keepAlive.noteBackground(running === true);
    }
    if (running === undefined) {
      return;
    }
    if (!running) {
      if (this.handheldKeepAliveHeld) {
        hilog.info(DOMAIN, TAG, '后台任务已结束 ⇒ 释放手持档长时任务');
        this.releaseHandheldKeepAlive();
      }
      return;
    }
    if (this.handheldKeepAliveHeld) {
      return;
    }
    if (this.keepAlive.facts().userStopped) {
      hilog.info(DOMAIN, TAG, '长时任务已被用户停止，本后台周期不重复申请');
      return;
    }
    if (Date.now() < this.keepAliveRetryAfterMs) {
      return;
    }
    this.handheldKeepAliveHeld = true;
    const generation: number = this.keepAliveGeneration;
    this.keepAlive.acquire().then((active: boolean) => {
      // 旧代已由 releaseHandheldKeepAlive 作废并释放。不能再释放新代的引用。
      if (generation !== this.keepAliveGeneration) { return; }
      if (!active) {
        this.handheldKeepAliveHeld = false;
        this.keepAliveRetryAfterMs = Date.now() + 30000;
        hilog.warn(DOMAIN, TAG, '手持档后台保活未授予（降级：任务可能被冻结，回前台补拉）');
        return;
      }
      this.keepAliveRetryAfterMs = 0;
      if (!this.appBackgrounded) {
        this.handheldKeepAliveHeld = false;
        this.keepAlive.release().catch((err: BusinessError) => {
          hilog.warn(DOMAIN, TAG, '晚到长时任务回收失败：%{public}s', err.message);
        });
        return;
      }
      hilog.info(DOMAIN, TAG, '手持档后台保活已就绪（有在跑的任务 / 待决事项）');
    }).catch((err: BusinessError) => {
      if (generation !== this.keepAliveGeneration) { return; }
      this.keepAliveRetryAfterMs = Date.now() + 30000;
      this.handheldKeepAliveHeld = false;
      hilog.warn(DOMAIN, TAG, '手持档后台保活申请异常（降级运行）：%{public}s', err.message);
    });
  }

  /** 手持档回前台：释放这轮后台保活（与 `maybeAcquireHandheldKeepAlive()` 一一对应）。 */
  private releaseHandheldKeepAlive(): void {
    this.keepAliveGeneration++;
    if (!this.handheldKeepAliveHeld) {
      return;
    }
    this.handheldKeepAliveHeld = false;
    this.keepAlive.release().then(() => {
      hilog.info(DOMAIN, TAG, '手持档回前台：长时任务已释放（通知随之消失）');
    }).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, '手持档释放长时任务异常：%{public}s', err.message);
    });
  }

  /**
   * 注册屏幕亮灭监听（2026-10-31，docs/326）。
   *
   * 【为什么必须监听屏幕】手持档的长时任务是 `DATA_TRANSFER`，官方契约是
   * "首次进度后 **10 分钟**没有更新即被系统取消"。而我们的续期靠 `setTimeout`，
   * **熄屏后 JS 定时器被系统冻结** ⇒ "被取消后再续期"这条路径在熄屏场景天然失效，
   * 用户看到的就是"熄屏后任务就不执行了"。
   *
   * 唯一可靠的做法是在**屏幕即将熄灭时主动把长时任务重申请一次**，
   * 让系统的 600s 无进度计时归零（见 `KeepAlive.noteScreenState`）。
   *
   * 失败只记日志：拿不到公共事件（老设备/权限）时降级为原来的行为，不影响其它功能。
   */
  private setupScreenWatcher(): void {
    if (this.screenWatcherReady) {
      return;
    }
    this.screenWatcherReady = true;
    const subscribe: commonEventManager.CommonEventSubscriber | undefined =
      commonEventManager.createSubscriberSync({
        events: [commonEventManager.Support.COMMON_EVENT_SCREEN_OFF,
          commonEventManager.Support.COMMON_EVENT_SCREEN_ON]
      });
    if (subscribe === undefined) {
      hilog.warn(DOMAIN, TAG, '屏幕监听订阅创建失败（降级：熄屏后不主动续期）');
      return;
    }
    this.screenSubscriber = subscribe;
    try {
      commonEventManager.subscribe(subscribe, (err: BusinessError, data: commonEventManager.CommonEventData) => {
        if (err) {
          hilog.warn(DOMAIN, TAG, '屏幕事件回调异常：%{public}s', err.message);
          return;
        }
        const off: boolean = data.event === commonEventManager.Support.COMMON_EVENT_SCREEN_OFF;
        hilog.info(DOMAIN, TAG, '屏幕事件：%{public}s ⇒ 校准长时任务',
          off ? '熄灭' : '点亮');
        this.keepAlive.noteScreenState(off).then(() => {
        }).catch((e: BusinessError) => {
          hilog.warn(DOMAIN, TAG, '屏幕校准长时任务失败：%{public}s', e.message);
        });
      });
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, '屏幕监听订阅失败：%{public}s', e.message);
    }
  }

  onBackground(): void {
    this.revokeDecorStyle();
    this.decorForeground = false;
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onBackground');
    this.appBackgrounded = true;
    if (this.launchParams.kind === WindowKind.MAIN) {
      AppStorage.setOrCreate<boolean>(KEY_APP_FOREGROUND_ACTIVE, false);
      writeAppLifecycle(this.context.filesDir, false, 'onBackground');
    }
    // 任务卡片取的是"切后台那一刻"的窗口快照 ⇒ 先按当前外观把三件套收敛一次（见方法注释）
    /* 第二个参数 false = "正在离开前台"：手持档在这条链上一律不碰系统状态栏（见函数头注）。 */
    this.reassertWindowChrome('background', false);
    // 只在进入后台时读取本机选择；关闭后也不启动轮询或走异常补申请。
    // 系统浏览器 OAuth 登录等待期间例外：Host 必须留在后台响应 127.0.0.1 回调。
    if (!BackgroundTransfer.enabled() && !this.accountBrowserLoginPending()) {
      this.stopCardStateWatch();
      this.keepAlive.noteBackground(false);
      this.releaseHandheldKeepAlive();
      return;
    }
    try {
      this.maybeAcquireHandheldKeepAlive();
    } catch (e) {
      // 读不到会话状态时按"有事"申请，不能让在途任务被冻死。
      hilog.warn(DOMAIN, TAG, '读取后台任务状态失败，按有事申请保活：%{public}s', (e as Error).message);
      this.reconcileHandheldKeepAlive(true);
    }
  }

  /**
   * 确保主窗在前台可见（从任务列表唤回时调用）。
   *
   * 优先 `restore()`：SDK 明确它"把主窗从最小化恢复到前台，回到最小化前的位置与尺寸"，
   * 且**仅对主窗有效**——正好是本函数的场景。`showWindow()` 只保证窗口可见，
   * 对已被最小化（WindowStatusType.MINIMIZE）的窗口不必然恢复。
   *
   * 两者都失败时只记日志：此时窗口仍是用户自己的状态，不会比"唤不回来"更糟。
   */
  private ensureWindowShown(): void {
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) {
      return;
    }
    // 取一个非空别名给异步回调用：ArkTS 不做跨回调的非空收窄
    const target: window.Window = win;
    target.restore().then(() => {
      hilog.info(DOMAIN, TAG, '主窗已恢复到前台');
    }).catch((restoreErr: BusinessError) => {
      hilog.debug(DOMAIN, TAG, 'restore 未生效（可能本就未最小化）：%{public}s', restoreErr.message);
      target.showWindow().catch((showErr: BusinessError) => {
        hilog.warn(DOMAIN, TAG, '唤回主窗失败：%{public}s', showErr.message);
      });
    });
  }

  /**
   * 退出前的收尾（幂等）：停止本地 Host。
   *
   * 【为什么要停核心】官方不保证 `terminateSelf()` 会清理应用自己拉起的 Node 线程。
   * 宿主是同进程线程（见 runtime/NodeRuntime.ets 文件头），进程真死时它自然一起死，
   * 但只要存在"进程没立刻死"的时序，残留的宿主就会占着回环端口，下次启动撞"端口已占用"。
   * 停一次是协作式且幂等的（`DshHost.stop()`），成本一个文件写入，收益是确定的下次启动。
   */
  private finalizeBeforeExit(reason: string): Promise<void> {
    hilog.info(DOMAIN, TAG, '退出收尾（停核心）：%{public}s', reason);
    return this.stopHostThenExit();
  }

  /** 真正退出应用：先停止本地 Host，再结束 Ability。 */
  private exitApp(reason: string): void {
    if (this.exiting) {
      return;
    }
    this.exiting = true;
    hilog.info(DOMAIN, TAG, '开始退出应用：%{public}s', reason);

    this.finalizeBeforeExit(reason).then(() => {
      this.context.terminateSelf().then(() => {
        hilog.info(DOMAIN, TAG, '已退出应用：%{public}s', reason);
      }).catch((err: BusinessError) => {
        // 退不出去比多退一步严重得多：如实报错，并允许用户再试一次
        this.exiting = false;
        hilog.error(DOMAIN, TAG, 'terminateSelf 失败：%{public}s', err.message);
      });
    }).catch((err: BusinessError) => {
      // 走到这里意味着收尾自己抛了（理论上不该，stopHostThenExit 内部已兜底）
      this.exiting = false;
      hilog.error(DOMAIN, TAG, '退出流程异常：%{public}s', err.message);
    });
  }

  /** 停明确宿主；超时或失败都**继续**退出（否则用户点了退出却出不去）。 */
  private stopHostThenExit(): Promise<void> {
    const host: DshHost | undefined = this.host;
    if (host === undefined) {
      return Promise.resolve();
    }
return host.stop('EntryAbility.stopHostThenExit：应用退出流程').then((res: OpResult) => {
      if (res.ok) {
        hilog.info(DOMAIN, TAG, '核心已停止：%{public}s',
          typeof res.message === 'string' ? res.message : '资源化文案（见界面）');
      } else {
        hilog.warn(DOMAIN, TAG, '停止核心失败（仍继续退出）：%{public}s',
          typeof res.message === 'string' ? res.message : '资源化文案（见界面）');
      }
    }).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, '停止核心异常（仍继续退出）：%{public}s', err.message);
    });
  }

  /**
   * 窗口就绪后的收尾：登记台账 →（仅主窗）恢复几何 → 监听几何变化。
   *
   * 顺序有讲究：几何恢复依赖 preferences，故挂在 memoryReady 之后而不是直接调用，
   * 否则会因为 store 尚未打开而被 restoreMainGeometry 静默跳过（表现为「记忆失效」）。
   */
  private afterWindowStageReady(windowStage: window.WindowStage): void {
    this.revokeDecorStyle();
    const win: window.Window | undefined = this.mainWindowOf(windowStage);
    if (win === undefined) {
      return;
    }
    this.mainWindow = win;
    if (this.launchParams.kind === WindowKind.MAIN) {
      const pendingAuthReturnWant: Want | undefined = this.pendingAuthReturnWant;
      this.pendingAuthReturnWant = undefined;
      if (pendingAuthReturnWant !== undefined) {
        this.handleAuthReturnWant(pendingAuthReturnWant);
      }
    }

    let windowId: string = '';
    try {
      // 直接用手上的 windowStage 取窗口 id，而不是 platform 的 currentWindowId()：
      // 后者要再走一次 getLastWindow，既多一次系统调用，也可能在极端时序下拿到别的窗口。
      windowId = String(win.getWindowProperties().id);
    } catch (err) {
      const e = err as BusinessError;
      hilog.error(DOMAIN, TAG, '读取窗口 id 失败，本次不登记台账：%{public}s', e.message);
    }
    if (windowId.length > 0) {
      this.windowId = windowId;
      registerWindow(windowId, this.ledgerLabel(), readDeviceFacts().form);
      hilog.info(DOMAIN, TAG, '窗口已登记 id=%{public}s label=%{public}s', windowId, this.ledgerLabel());
    }

    // 只有主窗参与几何记忆：saveMainGeometry 固定写 'main.rect'，若让会话窗也监听，
    // 会话窗一挪动就会把主窗的几何覆盖掉（用户会看到主窗位置被「偷走」）。
    if (this.launchParams.kind !== WindowKind.MAIN) {
      return;
    }
    /* 【2026-11-19 手机沉浸（用户报「多任务界面不沉浸」）】
       主窗已就绪（mainWindow 已赋值）才设，时序与 entry 的 enterTabletImmersive 同源：
       早于这一步调用时 mainWindow 还是 undefined，会直接 early-return。 */
    this.enterHandheldImmersive();
    // ── 自由窗口标题栏沉浸（2026-09-21 品牌对齐）──────────────────────────
    // 官方文档（窗口沉浸式·自由窗口标题栏沉浸案例）：setWindowDecorVisible(false)
    // 隐藏系统标题栏的应用图标+应用名（也就消除了与新应用图标不同步的旧图），
    // 保留右上角三键（全屏/最小化/关闭），页面扩展至原标题栏区域；透明标题栏
    // 区域保留系统默认的「拖动移动窗口 / 双击最大化」能力——自绘 TopBar（鲸鱼
    // 标识 + DSHM/编辑菜单）因此成为窗口第一行，其空白处天然可拖动窗口
    // （华为浏览器 Tab 页签同款方案）。三键避让由 WebApp 顶栏动态处理
    // （getTitleButtonRect + windowTitleButtonRectChange 监听）。
    // 【手机上的实际形态（2026-10-10 r9 真机实测 —— 与旧注释不同）】三条调用各自的结果是
    // `visible=ok / set=ok / style=err`，`getWindowDecorHeight()=0`，`getWindowStatus()=FULL_SCREEN(1)`
    // ⇒ `present=false`（全屏没有三键 ⇒ 不让位，与 r8 的可见行为一致）。旧注释写「手机全屏抛 801、
    // 吞掉即可」是**不准的**：手机上真正失败的是 `setDecorButtonStyle`，而 r8 之前把它和前面两条
    // 绑在同一个 try 里 ⇒ 那串的结论被它带走、发布 false —— 也就是「结果对、原因错」。
    //
    // 【2026-10-10 第二轮：三个调用必须各自独立捕获（MatePad Edge 平板自由窗口实证）】
    // 原实现把三行塞进同一个 try，并推论「这一串调用成功 ⟺ 自由窗口 ⟺ 三键在」。真机证明
    // 这条推论**错了**：标题栏确实已隐藏（Web 内容顶到窗口第一行、系统三键浮在内容之上
    // = 沉浸已生效），但紧随的 setWindowDecorHeight 抛 801 Capability not supported
    // （SDK 明文：能力受限设备不支持）⇒ 整串落进 catch ⇒ 发布 false ⇒ 页面让位 0 ⇒ 重叠
    // 照旧。真机原始读数 `diag-decor-top`：
    // `2026-10-10T03:56:49.133Z handheld=true keys=false rect.w=0 rect.h=0 inset=0`。
    // ⇒ 改法：**只有 setWindowDecorVisible(false) 的成败决定"标题栏是否已沉浸"**（它是这条
    // 沉浸链真正的那一跳），后两个降级为各自独立的**可选**步骤，各吞各的 801。
    if (isHandheldForm()) {
      const statusPre: number | undefined = readWindowStatusOf(win);
      this.pcMode = statusPre === window.WindowStatusType.FLOATING;
      AppStorage.setOrCreate<boolean>(KEY_PC_MODE, this.pcMode);
      this.publishDecorKeysVisible(false);
    } else {
    const statusPre: number | undefined = readWindowStatusOf(win);
    const pcMode: boolean = isHandheldForm() && statusPre === window.WindowStatusType.FLOATING;
    this.pcMode = pcMode;
    AppStorage.setOrCreate<boolean>(KEY_PC_MODE, pcMode);
    let decorHiddenOk: boolean = false;
    let decorVisibleRaw: string = '';
    if (pcMode) {
      decorVisibleRaw = 'kept-pc';
      hilog.info(DOMAIN, TAG, 'PC 模式（平板自由窗口）：保留系统装饰与四边缩放边框');
    } else {
      try {
        win.setWindowDecorVisible(false);
        decorHiddenOk = true;
        hilog.info(DOMAIN, TAG, '窗口标题栏已隐藏：内容接管原标题栏区域（沉浸第一步）');
      } catch (err) {
        const e = err as BusinessError;
        decorVisibleRaw = `err=${e.code}`;
        hilog.info(DOMAIN, TAG, '窗口装饰隐藏不适用（全屏模式属正常）：%{public}s', e.message);
      }
    }
    const titleButtonRaw: string = pcMode ? 'skip-pc' : this.hideHandheldTitleButtons(win);
    const decorButtonsHiddenOk: boolean = titleButtonRaw === 'ok';
    // 【三键区高度（2026-09-24）】官方《自由窗口适配》5.1.3 的沉浸式方案是两步：
    // setWindowDecorVisible(false) 隐藏图标+应用名后，**必须再调 setWindowDecorHeight
    // 控制右上角三键区显示及显示高度**——只调前者时三键区高度不保证（MateBook 14
    // 实测三键直接不可见，即用户报的"右上角三个按钮看不见"）。取 38 与自绘顶栏
    // TOP_BAR_HEIGHT 同值：三键叠在白底顶栏上（顶栏右侧 decorPadRight 已避让），
    // 白底衬托深色三键（2026-09-26 验收口径）。API 约束 [37,112]vp 整数，38 在界内。
    // 【为什么它现在是"可选步骤"】平板自由窗口上这一行抛 801（真机实证，见上）⇒ 失败
    // **不得**影响"三键在不在"的结论；它只决定"高度取哪个值"这一偏好。
    let decorSetRaw: string = 'skip';
    if (pcMode) {
      decorSetRaw = 'skip-pc';
    } else {
      try {
        win.setWindowDecorHeight(38);
        decorSetRaw = 'ok';
      } catch (err) {
        const e = err as BusinessError;
        decorSetRaw = `err=${e.code}`;
        hilog.info(DOMAIN, TAG, '三键区高度不可设（能力受限设备属正常）：%{public}s', e.message);
      }
    }
    // 【三键区高度（2026-10-10）】读一次 `getWindowDecorHeight()`（整数 vp [37,112]）：它是
    // `decorPresentOf` 在**窗口状态读不到（801）时**的保守兜底（高度 > 0 ⇒ 系统确实还画着一条
    // 装饰带），并逐项落在 `files/diag-decor-caps` 自证里。
    // 【第二轮起它不再经 AppStorage 交给页面】页面的让位量已定成常量（见 WebApp 的
    // `HANDHELD_DECOR_INSET_VP`）⇒ `dshDecorHeightVp` 这条通道整条撤掉（没人消费的通道 = E346b）。
    // 手机是"写成功但读回 0"这一路（真机 `set=ok get=H=0`，见 docs/134 §5）。
    let decorHeightVp: number = 0;
    let decorGetRaw: string = 'skip';
    try {
      decorHeightVp = win.getWindowDecorHeight();
      decorGetRaw = `H=${decorHeightVp}`;
    } catch (err) {
      const e = err as BusinessError;
      decorGetRaw = `err=${e.code}`;
    }
    // 【三键颜色（2026-09-26 立，2026-10-05 / 2026-10-10 两轮加固）】DecorButtonStyle.colorMode
    // 不设时三键**自动匹配系统深浅色**（SDK @ohos.window.d.ts DecorButtonStyle 注释原文）：
    // 系统深色模式下三键画成浅色图标，叠在浅色自绘顶栏上对比度归零 —— 用户报"三个按钮看不见"。
    // 自 2026-09-26 起自绘顶栏**跟随外观**（`applySystemBarTheme`：light→#FFFFFF / dark→#151517），
    // 所以三键必须跟着**同一个**外观走。这条路径原先写死 `COLOR_MODE_LIGHT`（给当年"恒白底顶栏"
    // 配的）—— 那正是 2026-10-05「深色外观下黑底黑键」回归的来源，也是 2026-10-10 平板
    // 「按钮反色」报告里唯一可归因到我们代码的那一半。现在收进 `reassertDecorButtons()`：
    // **本文件只有那一处**设三键配色，启动与状态刷新共用，权威取页面发布的 `KEY_APPEARANCE_MODE`。
    // 纯外观 ⇒ 失败只记不降级（**手机真机实测就是 `style=err`**；平板自由窗口上它同样可能抛 801）。
    const decorStyleRaw: string = this.reassertDecorButtons(win);
    // 【判据：窗口状态】真机实证（MatePad Edge 同应用三张截图）：**最大化态右上角没有
    // 系统按钮**（只有应用自己的两枚图标），只有**自由窗口**才浮出系统三键 ⇒ 状态可读时它是
    // 唯一权威；读不到（801）才退回"装饰高度 > 0"的保守推测（见 decorPresentOf 的注释）。
    let statusFloating: boolean | undefined = undefined;
    let statusRaw: string = 'unknown';
    try {
      const st: window.WindowStatusType = win.getWindowStatus();
      statusFloating = st === window.WindowStatusType.FLOATING;
      statusRaw = `${String(st)}:${windowStatusName(st)}`;
      this.decorStatusRaw = statusRaw;
    } catch (err) {
      statusRaw = `err=${(err as BusinessError).code}`;
    }
    // 发布结论：**"标题栏已隐藏" 且 "三键确实占位"** 才算三键在（纯函数，见其注释）。
    // 这一条必须**显式发布**（真或假都发）：AppStorage 是进程级的，会话窗或上一次发布会把
    // 旧结论留在仓里，不写就会留下上一次的结论。
    const decorPresent: boolean = decorPresentOf(
      decorHiddenOk, decorButtonsHiddenOk, decorHeightVp, statusFloating);
    this.publishDecorKeysVisible(decorPresent);
    this.decorHiddenOk = decorHiddenOk;
    this.decorButtonsHidden = decorButtonsHiddenOk;
    this.decorHeightVp = decorHeightVp;
    this.decorFloating = statusFloating;
    this.decorStyleRaw = decorStyleRaw;
    this.decorPublished = decorPresent;
    /*
     * 窗口形态变了 ⇒ 状态栏归属重判一次（自由窗口交还系统 / 回到全屏补设）。
     * 与页面侧 `onDecorKeysVisibleChanged` 是**同一件事的两条入口**：那条由 `@StorageProp` 触发，
     * 这条由能力层自己的刷新链触发；两边都幂等，谁先到都不会打架。
     */
    this.reassertWindowChrome('decor-caps');
    writeDecorCapsDiag(this.context.filesDir,
      `pc=${pcMode ? 'yes' : 'no'} visible=${decorVisibleRaw.length > 0 ? decorVisibleRaw : 'ok'} buttons=${titleButtonRaw} ` +
        `set=${decorSetRaw} get=${decorGetRaw} ` +
        `style=${decorStyleRaw} mode=${this.appearanceMode()} status=${statusRaw} -> present=${decorPresent} ` +
        /* sb= 状态栏归属（2026-10-16）：app = 由我们设；system = 交还系统（手持档非全屏 / 离开前台）。
           平板那边只要把这行发回来，就能证明"白条"那半是不是走到这条分支上了（见 docs/168）。 */
        `sb=${statusBarOwnedByApp(isHandheldForm(), readWindowStatusOf(win)) ? 'app' : 'system'}`);
    hilog.info(DOMAIN, TAG,
      '窗口装饰探测：visible=%{public}s height=%{public}d status=%{public}s ⇒ 三键在=%{public}s',
      decorVisibleRaw.length > 0 ? decorVisibleRaw : 'ok', decorHeightVp, statusRaw,
      decorPresent ? 'yes' : 'no');
    }
    this.memoryReady.then((): Promise<boolean> => {
      return this.memory.restoreMainGeometry(win);
    }).then((restored: boolean) => {
      if (restored) {
        hilog.info(DOMAIN, TAG, '已恢复主窗几何');
      }
    }).catch((_error: Object) => {
      // restoreMainGeometry 内部已吞掉全部异常，这里是纯防御
      hilog.debug(DOMAIN, TAG, '主窗几何恢复异常（已忽略）');
    });
    this.bindGeometry(win);

  }

  /** 取本阶段的窗口；失败返回 undefined（窗口尚未创建/已被销毁都是正常时序）。 */
  private mainWindowOf(windowStage: window.WindowStage): window.Window | undefined {
    try {
      return windowStage.getMainWindowSync();
    } catch (err) {
      const e = err as BusinessError;
      hilog.error(DOMAIN, TAG, '获取窗口失败：%{public}s', e.message);
      return undefined;
    }
  }

  /**
   * 把启动参数发布到 AppStorage——能力层与页面之间的**约定交接通道**。
   *
   * 为什么是 AppStorage：页面由 `loadContent` 内部实例化，能力层拿不到它的入口，无法直接
   * 传构造参数；而 AppStorage 是能力层与页面天然共享的键值仓，页面用
   * `@StorageProp('dshLaunchKind')` 之类即可声明式订阅，参数变化自动刷新。
   *
   * 为什么值一律是**字符串**：跨这条边界传对象字面量或枚举会同时撞上 ArkTS 的类型检查与
   * 取值后的窄化两重麻烦（枚举存进去取出来只剩 string，再 `as` 强转属于自欺）。
   * 统一降级为字符串后，边界上没有任何隐式转换，页面用 platform 侧的常量/枚举自行比对，
   * 路由 JSON 也由页面自己按需解析。
   *
   * 为什么 onCreate 与 onNewWant 都要发布：复用实例时页面**不会重建**，
   * 这条通道是唯一能把新路由送进已有窗口的路径。
   *
   * 已知代价（写下来，免得后来者以为它是免费的）：AppStorage 是**进程级**的，五个键名不带
   * 窗口标识，因此它承载的语义是「最近一次发布的启动参数」。正常情况下每个窗口在自己的
   * onCreate/onNewWant 里发布、紧接着自己的页面初始化时读取，时序自洽；但若两个窗口几乎
   * 同时启动（例如连续 startAbility 两个会话），后发布者会覆盖前者的值，理论上会出现
   * 「新窗口读到上一个窗口的会话」。真正无歧义的做法是**每窗一份**：把参数存进该窗口自己的
   * LocalStorage 并通过 `windowStage.loadContent(path, storage)` 注入，或把窗口 id 拼进键名。
   * 本层按约定只落这五个全局键（页面侧据此读取），故先把风险记在这里：一旦出现
   * 「新窗口显示的是上一个窗口的会话」这类反馈，就按上面的方向改成每窗一份，而不是加锁。
   */
  private applyLaunchParams(want: Want): void {
    const parsed: WindowParams = parseWindowParams(want.parameters);
    this.launchParams = parsed;
    // 真机判据（docs/172）：搜 DSHM-LAUNCH 可见参数是否解析出来（含 action 取值）
    hilog.info(DOMAIN, TAG, 'DSHM-LAUNCH 参数解析 kind=%{public}s sessionId=%{public}s action=%{public}s',
      kindText(parsed.kind), parsed.sessionId.length > 0 ? '(有)' : '(无)',
      parsed.action.length > 0 ? parsed.action : '(无)');
    AppStorage.setOrCreate<string>(KEY_LAUNCH_KIND, kindText(parsed.kind));
    AppStorage.setOrCreate<string>(KEY_LAUNCH_SESSION_ID, parsed.sessionId);
    AppStorage.setOrCreate<string>(KEY_LAUNCH_TITLE, parsed.title);
    AppStorage.setOrCreate<string>(KEY_LAUNCH_ROUTE_JSON, parsed.routeJson);
    AppStorage.setOrCreate<string>(KEY_LAUNCH_ACTION, parsed.action);
    this.applyHostLaunchParams(want.parameters);
  }

  /**
   * 从启动参数里取「本次要连的 Host」——**开发期零手填**的入口。
   *
   * 【为什么需要它】dsh 是 Host/Client 分离的：客户端必须知道一个地址和一个令牌。
   * 手工在界面上粘贴 `http://…/?token=…` 每换一次 Host（重启、换端口、换机器）
   * 就要重复一次，而**这些东西本来就在启动它的人手里**。
   * `tools/dev-host.mjs` 起核心后把这两项通过
   * `aa start --ps dshHost <url> --ps dshToken <token>` 直接带进来，
   * 客户端因此不需要任何手工输入。
   *
   * 【为什么还要落盘】启动参数只在这一次启动有效。把它交给 `persistConnectedHost`
   * 之后，下次冷启动会走已有的「记住上次 Host」自动重连路径——
   * 否则用户每启动一次应用都要重新提供一次地址。
   *
   * 【为什么不校验 token 形态】token 是 Host 生成的**不透明**字符串（长度/字符集都可能变），
   * 客户端只做「非空」判断；任何形态校验都可能在 Host 升级后误拒一个合法令牌。
   */
  private applyHostLaunchParams(params: Record<string, Object> | undefined): void {
    if (params === undefined) {
      return;
    }
    const rawUrl: Object | undefined = params[KEY_LAUNCH_HOST];
    const rawToken: Object | undefined = params[KEY_LAUNCH_TOKEN];
    if (typeof rawUrl !== 'string' || typeof rawToken !== 'string') {
      return;
    }
    const url: string = this.stripTokenQuery(rawUrl as string);
    const token: string = rawToken as string;
    if (url.length === 0 || token.length === 0) {
      return;
    }
    this.launchHostProvided = true;
    AppStorage.setOrCreate<string>(KEY_HOST_URL, url);
    AppStorage.setOrCreate<string>(KEY_HOST_TOKEN, token);
    AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'found');
    AppStorage.setOrCreate<boolean>(KEY_HOST_AUTOCONNECT, true);
    // 外部指定 Host 的场景同样发布完整启动 URL：去尾斜杠后拼 token，
    // Web 壳页对「本端自起 / 外部指定」无差别消费（Host 的 303+set-cookie 鉴权一致）
    let externalBase: string = url;
    while (externalBase.endsWith('/')) {
      externalBase = externalBase.substring(0, externalBase.length - 1);
    }
    AppStorage.setOrCreate<string>(KEY_HOST_LAUNCH_URL, `${externalBase}/?token=${token}`);
    // 落盘：地址进 preferences、token 进加密存储（与界面粘贴那条路径共用同一实现）
    this.persistConnectedHost(url, token);
    hilog.info(DOMAIN, TAG, '启动参数提供了 Host=%{public}s（已发布并落盘）', url);
  }

  /** 去掉 URL 上的 `?token=…`（令牌只经 `KEY_HOST_TOKEN` 传递，绝不留在 URL 里）。 */
  private stripTokenQuery(url: string): string {
    const cut: number = url.search(/[?#]/);
    return (cut >= 0 ? url.substring(0, cut) : url).trim();
  }

  /**
   * 把「发生了什么」接到「发一条系统通知」上（D3 §6）。
   *
   * 【为什么这段接线放在能力层，而不是 `appstate`】发通知需要 `UIAbilityContext`
   *   （授权申请、渠道创建都要它），只有能力层持有。策略（正文怎么写、什么优先级、
   *   去重键是什么）仍然在 `appstate/model/Notify.ets`；能力层只做两件事：
   *   把中枢的事件转成 `notificationFor()` 的入参，以及调用平台机制发布/撤回。
   *
   * 【为什么授权不在启动时就申请】首启就弹权限框，对一个用户可能一直用不到的功能
   *   是打扰。这里改为**第一次真的要发通知时**才申请（`prepareNotify` 里做一次并记住结果）——
   *   拒绝也只是降级：待决项在应用内照旧可见（`NotificationCenter` 的契约）。
   */
  private setupNotifications(): void {
    this.notifier.attach(this.context);
    const hooks: NotifyHooks = {
      onPending: (input: NotifyInput) => {
        this.publishNotice(input);
      },
      onPendingResolved: (keys: string[]) => {
        for (let i = 0; i < keys.length; i++) {
          this.notifier.withdraw(keys[i]).then(() => {
          }).catch((_error: Object) => {
          });
        }
      },
      onTurn: (input: NotifyInput) => {
        this.publishNotice(input);
      }
    };
    SessionHub.shared().setNotifyHooks(hooks);
    /* 任务生命周期轮询（与 PC/平板同一套：前后台都生效，见 startTaskWatch 注释）。 */
    this.startTaskWatch();
    /* 2026-11-05 起不再装配随包提示音：声音所有权交给系统通知渠道（同 entry 侧口径）。 */
    /* 启动就申请一次通知授权（否则链路一断永远走不到申请那一步）。 */
    this.prepareNotify().then((ready: boolean) => {
      hilog.info(DOMAIN, TAG, '通知授权预检：%{public}s', ready ? '已允许' : '未允许（可在设置里开启）');
    }).catch((_e: Object) => {
    });
  }

  /** 申请一次授权并发布；失败或未授权时**什么都不做**（不是错误） */
  private publishNotice(input: NotifyInput): void {
    this.prepareNotify().then((ok: boolean) => {
      if (!ok) {
        return;
      }
      const draft: NotificationDraft = notificationFor(input);
      if (assertNoSensitiveContent(draft)) {
        // 内容纪律自检不过就不发：宁可少一条通知，也不把可能含凭据/正文的文本送上锁屏。
        hilog.warn(DOMAIN, TAG, '通知内容未通过纪律自检，已丢弃（kind=%{public}s）', input.kind as string);
        return;
      }
      this.notifier.publish(draft).then(() => {
      }).catch((_error: Object) => {
      });
    }).catch((_error: Object) => {
    });
  }

  /** 惰性申请授权（只查/只弹一次） */
  private async prepareNotify(): Promise<boolean> {
    if (this.notifyChecked) {
      return this.notifyReady;
    }
    this.notifyChecked = true;
    this.notifyReady = await this.notifier.ensureEnabled();
    if (this.notifyReady) {
      await this.notifier.ensureSlots();
    }
    return this.notifyReady;
  }

  /**
   * 读取「上次连上的 Host」并发布给页面，供自动重连使用。
   *
   * 【为什么必须先发布 `autoConnect = false`】页面可能比这次异步读取更早就绪。
   * 若只发布最终结果，页面在「还没读到」的那一刻会看到空 URL，从而显示
   * 「请添加 Host」——用户明明上次连过，却被告知没有记录。
   * 因此先立一个明确的「尚未就绪」标志，页面据此**等待**而不是**下结论**。
   *
   * 【为什么 token 读不到时不自动重连】读不到只有两种可能：本次使用（没记录）
   * 或存储系统暂时不可用。后者的正确处置是**让用户看到真实原因**，
   * 而不是拿空 token 去认证——那会得到 401，而 401 的文案会把用户引向
   * 「token 无效」，与真实原因（读不出来）不符。
   */
  private publishRememberedHost(): void {
    /**
     * 【为什么由启动参数提供 Host 时不能清空这两个键】
     *   生命周期顺序是 `onCreate`（`applyLaunchParams` 发布启动参数）→
     *   `onWindowStageCreate`（本函数）。两者用的是**同一批 AppStorage 键**，
     *   因此这里无条件的「先立一个空的未就绪值」会把刚带进来的地址与令牌直接抹掉——
     *   实测症状正是「用 `--ps dshHost/dshToken` 启动，界面却说『未配置 Host 地址』」。
     *   这类"两条写入路径争同一个键"的顺序缺陷不会报错，只会让功能悄悄不生效。
     */
    if (!this.launchHostProvided) {
      AppStorage.setOrCreate<string>(KEY_HOST_URL, '');
      AppStorage.setOrCreate<string>(KEY_HOST_TOKEN, '');
      AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'pending');
      AppStorage.setOrCreate<boolean>(KEY_HOST_AUTOCONNECT, false);
    }

    // 页面连上之后会发事件报告「刚连上的 Host」，这里订阅并落盘
    // （地址走 preferences，token 走加密存储）。
    emitter.on({ eventId: EVENT_HOST_CONNECTED }, (data: emitter.EventData) => {
      const payload: Record<string, Object> = (data.data ?? {}) as Record<string, Object>;
      const url: string = typeof payload[EVENT_KEY_HOST_URL] === 'string'
        ? payload[EVENT_KEY_HOST_URL] as string : '';
      const token: string = typeof payload[EVENT_KEY_HOST_TOKEN] === 'string'
        ? payload[EVENT_KEY_HOST_TOKEN] as string : '';
      this.persistConnectedHost(url, token);
    });

    const ready: Promise<void> = this.hostStore.attach(this.context);
    ready.then(async () => {
      if (this.launchHostProvided) {
        // 启动参数已经给出本次要连的 Host，且已落盘；这里**不能**再用旧记录覆盖它
        hilog.info(DOMAIN, TAG, '跳过「记住的 Host」读取：本次由启动参数提供');
        return;
      }
      const host: RememberedHost | undefined = await this.hostStore.loadHost();
      if (host === undefined) {
        AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'absent');
        return;
      }
      // 【修复早期版本留下的明文凭据】早期版本把用户粘贴的整串启动 URL
      // （含 `?token=…`）当成 baseUrl 存进了明文 preferences。这里在读取时
      // 剥掉 query 并回写，避免那份明文一直留在设备上。
      // 剥掉之后 token 需要重新建立（旧记录的 token 没进加密存储），
      // 因此这次会走到「没有可用的访问令牌」分支，请用户重贴一次——
      // 这是**有意的**：宁可让用户重贴一次，也不留一份明文凭据在设备上。
      const cut: number = host.baseUrl.search(/[?#]/);
      if (cut >= 0) {
        const sanitized: string = host.baseUrl.substring(0, cut);
        hilog.warn(DOMAIN, TAG, '检测到旧版明文 URL 记录，已剥离凭据并回写');
        await this.hostStore.saveHost(sanitized, host.lastSessionId);
        AppStorage.setOrCreate<string>(KEY_HOST_URL, sanitized);
        AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'absent');
        return;
      }
      const token: RememberedToken = await this.hostStore.loadToken(host.baseUrl);
      AppStorage.setOrCreate<string>(KEY_HOST_URL, host.baseUrl);
      AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, token.state as string);
      if (token.state === SecretLoadState.FOUND) {
        AppStorage.setOrCreate<string>(KEY_HOST_TOKEN, token.value);
        AppStorage.setOrCreate<boolean>(KEY_HOST_AUTOCONNECT, true);
      }
      hilog.info(DOMAIN, TAG, '记住的 Host=%{public}s token 状态=%{public}s',
        host.baseUrl, token.state as string);
    }).catch((_error: Object) => {
      // attach 内部已兜底；这里只把状态标成「读不到」，页面会给出对应文案
      AppStorage.setOrCreate<string>(KEY_HOST_TOKEN_STATE, 'unavailable');
      hilog.warn(DOMAIN, TAG, 'Host 连接记忆读取异常，本次不自动重连');
    });
  }

  /** 把页面报告的「刚连上的 Host」落盘（地址明文、token 加密） */
  private persistConnectedHost(url: string, token: string): void {
    if (url.length === 0) {
      return;
    }
    this.hostStore.saveHost(url, '').then(() => {
      if (token.length > 0) {
        return this.hostStore.saveToken(url, token);
      }
      return false;
    }).then((saved: boolean) => {
      // token 保存失败**不是**连接失败：只影响「下次能否自动重连」。
      // 如实记日志，不弹错误——用户这次已经连上了，报错只会制造困惑。
      hilog.info(DOMAIN, TAG, 'Host 已记住 url=%{public}s tokenLen=%{public}d tokenSaved=%{public}s',
        url, token.length, saved ? 'true' : 'false');
    }).catch((_error: Object) => {
      hilog.warn(DOMAIN, TAG, 'Host 落盘异常（不影响本次连接）');
    });
  }

  /** 台账标签：主窗固定；会话窗带标题，方便在诊断页与任务栏之间对号入座。 */
  private ledgerLabel(): string {
    const p: WindowParams = this.launchParams;
    if (p.kind === WindowKind.SESSION) {
      const shown: string = p.title.length > 0 ? p.title : p.sessionId;
      return shown.length > 0
        ? this.textRes($r('app.string.phone_window_session_prefix'), '会话窗：%s', [shown])
        : this.textRes($r('app.string.phone_window_session'), '会话窗');
    }
    return this.textRes($r('app.string.phone_window_main'), '主窗');
  }

  /** 注册几何监听（仅主窗调用）。监听失败只降级为「不记忆几何」，不阻断窗口创建。 */
  private bindGeometry(win: window.Window): void {
    try {
      win.on('windowSizeChange', this.onGeometryChanged);
      win.on('windowRectChange', this.onGeometryChanged);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, '注册窗口几何监听失败，几何记忆降级：%{public}s', e.message);
    }
    // 三键让位的**动态跟随**只挂手持档；平板 desktop 形态的让位恒为 0
    // （见 WebApp 的 decorTopInsetVp 注释）⇒ 不重复注册监听。
    if (!isHandheldForm()) {
      return;
    }
    try {
      this.onDecorStatusChanged = (_status: window.WindowStatusType): void => {
        this.refreshDecorCaps(win);
      };
      win.on('windowStatusDidChange', this.onDecorStatusChanged);
    } catch (err) {
      const e = err as BusinessError;
      writeDecorCapsDiag(this.context.filesDir, `statusWatch err=${e.code} ${e.message}`);
      hilog.warn(DOMAIN, TAG,
        '三键让位跟随（windowStatusChange）未挂上，让位保持启动时的结论：%{public}s', e.message);
    }
    this.bindFreeWindowMode(win);
  }

  private bindFreeWindowMode(win: window.Window): void {
    try {
      this.onFreeWindowModeChanged = (enabled: boolean): void => {
        if (this.mainWindow !== win) {
          return;
        }
        this.freeWindowMode = enabled;
        this.refreshDecorCaps(win, false);
      };
      win.on('freeWindowModeChange', this.onFreeWindowModeChanged);
    } catch (err) {
      writeDecorCapsDiag(this.context.filesDir, `freeWatch error=${String(err)}`);
    }
    this.refreshDecorCaps(win);
  }

  /** 解绑几何监听；必须传同一个函数引用，否则会留下悬空回调。 */
  private unbindGeometry(win: window.Window | undefined): void {
    if (win === undefined) {
      return;
    }
    if (isHandheldForm()) {
      try {
        if (this.onFreeWindowModeChanged !== undefined) {
          win.off('freeWindowModeChange', this.onFreeWindowModeChanged);
        }
      } catch (err) {
        writeDecorCapsDiag(this.context.filesDir, `freeOff error=${String(err)}`);
      }
      try {
        if (this.onDecorStatusChanged !== undefined) {
          win.off('windowStatusDidChange', this.onDecorStatusChanged);
        }
      } catch (err) {
        writeDecorCapsDiag(this.context.filesDir, `statusOff error=${String(err)}`);
      }
      this.onFreeWindowModeChanged = undefined;
      this.onDecorStatusChanged = undefined;
      this.freeWindowMode = undefined;
      this.freeWindowStatus = undefined;
      this.freeDecorShown = false;
      this.freeButtonsShown = false;
    }
    try {
      win.off('windowSizeChange', this.onGeometryChanged);
      win.off('windowRectChange', this.onGeometryChanged);
    } catch (err) {
      const e = err as BusinessError;
      hilog.debug(DOMAIN, TAG, '解绑窗口几何监听失败：%{public}s', e.message);
    }
  }

  /**
   * 重算「系统三键此刻是否浮在内容上」并发布，同时按当前外观**重放三键配色**
   * （**只有手持档**会走到这里）。
   *
   * 【判据为什么与启动时完全同源】复用同一个纯函数 `decorPresentOf`，`decorHiddenOk` 用本
   * 实例记下的那次调用事实 —— 能挂上监听说明启动时 `setWindowDecorVisible(false)` 已成功
   * （标题栏已沉浸）；状态变化改的是"三键在不在"，不是"标题栏有没有隐藏"。
   * 【读失败为什么沿用旧值】801 是能力受限的正常回应（平板自由窗口实证）；归零会让让位在
   * 切换瞬间闪一下。真值与上次同量级 ⇒ 沿用最稳（见 decorHeightVp / decorFloating 的字段注释）。
   * 【为什么要在这里重放三键配色】见 `reassertDecorButtons` 的注释：装饰态会被平台重建/丢弃，
   * 只在主题变化时设一次的话，丢了就再也补不回来（深色顶栏 + 深色图标 = "按钮反色"）。
   */
  private revokeDecorStyle(): void {
    this.decorStyleWritable = false;
    if (isHandheldForm() && this.launchParams.kind === WindowKind.MAIN
      && this.decorStyleWindowId !== ''
      && AppStorage.get<string>(KEY_DECOR_STYLE_WINDOW_ID) === this.decorStyleWindowId) {
      AppStorage.setOrCreate<boolean>(KEY_DECOR_STYLE_WRITABLE, false);
    }
  }

  private publishDecorKeysVisible(value: boolean): void {
    if (isHandheldForm() && this.launchParams.kind === WindowKind.MAIN) {
      this.revokeDecorStyle();
    }
    AppStorage.setOrCreate<boolean>(KEY_DECOR_KEYS_VISIBLE, value);
  }

  private refreshDecorCaps(win: window.Window | undefined, readEnvironment: boolean = true): void {
    if (win !== this.mainWindow) {
      return;
    }
    this.revokeDecorStyle();
    if (!isHandheldForm() || win === undefined || win !== this.mainWindow
      || !this.decorContentReady || this.launchParams.kind !== WindowKind.MAIN) {
      return;
    }
    if (readEnvironment) {
      try {
        this.freeWindowMode = win.isInFreeWindowMode();
      } catch (err) {
        this.freeWindowMode = undefined;
      }
    }
    try {
      this.freeWindowStatus = win.getWindowStatus();
      this.decorFloating = this.freeWindowStatus === window.WindowStatusType.FLOATING;
    } catch (err) {
      this.freeWindowStatus = undefined;
    }
    const pcModeNow: boolean = this.decorFloating === true;
    if (pcModeNow !== this.pcMode) {
      this.pcMode = pcModeNow;
      AppStorage.setOrCreate<boolean>(KEY_PC_MODE, pcModeNow);
    }
    this.freeDecorShown = false;
    this.freeButtonsShown = false;
    const restore: boolean = shouldRestoreFreeDecor(this.freeWindowMode, this.freeWindowStatus,
      this.decorForeground && !this.appBackgrounded);
    if (restore) {
      try {
        const id: string = String(win.getWindowProperties().id);
        this.decorStyleWindowId = id;
        AppStorage.setOrCreate<string>(KEY_DECOR_STYLE_WINDOW_ID, id);
        this.decorStyleWritable = true;
        AppStorage.setOrCreate<boolean>(KEY_DECOR_STYLE_WRITABLE, true);
        this.reassertDecorButtons(win);
      } catch (err) {
        this.revokeDecorStyle();
      }
    }
    let decorResult: string = 'skip';
    let buttonsResult: string = 'skip';
    if (restore) {
      try {
        win.setWindowDecorVisible(true);
        this.freeDecorShown = true;
        decorResult = 'ok';
      } catch (err) {
        decorResult = `error=${String(err)}`;
      }
      try {
        win.setWindowTitleButtonVisible(true, true, true);
        this.freeButtonsShown = true;
        buttonsResult = 'ok';
      } catch (err) {
        buttonsResult = `error=${String(err)}`;
      }
    }
    writeDecorCapsDiag(this.context.filesDir,
      `free=${String(this.freeWindowMode)} status=${String(this.freeWindowStatus)} ` +
      `foreground=${this.decorForeground && !this.appBackgrounded} desired=${restore ? 'restore' : 'system'} ` +
      `decor=${decorResult} buttons=${buttonsResult} ` +
      `decorCallOk=${this.freeDecorShown} buttonsCallOk=${this.freeButtonsShown}`);
    if (this.decorForeground && !this.appBackgrounded) {
      this.reassertWindowChrome('decor-status');
    }
  }

  /**
   * 当前生效外观（`'light' | 'dark'`）—— **跨层唯一权威**：页面在 `applySystemBarTheme` 里
   * 用同名同值的键发布（门禁 `check-decor-button-mode` 钉住两侧字面量相等）。
   * 页面还没加载/还没上报 ⇒ 取不到 ⇒ 浅色：与官方 boot 的 `:root{color-scheme:light}`
   * 以及页面侧顶栏初值 `#FFFFFF` 一致（启动瞬间不会"反色闪烁"）。
   */
  private appearanceMode(): string {
    const v: string | undefined = AppStorage.get<string>(KEY_APPEARANCE_MODE);
    if (v === 'dark' || v === 'light') {
      return v;
    }
    /*
     * 【2026-11-21 启动白底修复】页面还没上报（冷启动首帧）时不再默认浅色，改按
     * **系统当前深浅色**取 —— 否则深色系统下建窗就是白底，首帧后才变深，用户看到白闪。
     * 应用 `setColorMode(NOT_SET)` 时这里读到的就是系统值；用户固定外观时读到的是应用值，
     * 两种都等于「当前实际显示」，与 `startWindowBackground` 的资源解析同源。
     */
    try {
      return this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK
        ? 'dark'
        : 'light';
    } catch (e) {
      return 'light';
    }
  }

  /**
   * 按**当前生效外观**重设三键（全屏/最小化/关闭）配色 —— 本文件**唯一**一处 `setDecorButtonStyle`。
   *
   * 【为什么是"重设"而不是"设一次"】三键是**系统画的**装饰，配色属于窗口装饰态。2026-10-10
   * 平板真机 `diag-decor-caps` 显示窗口状态在 `FLOATING` / 其它之间来回切、且同一次变更会在
   * **同一毫秒**里连出 3 条刷新 ⇒ 装饰态一旦被平台重建或丢弃，"只在主题变化时设一次"的写法
   * 就再也补不回来 —— 深色外观下自绘顶栏是 `#151517`、三键却退回深色图标 = **黑底黑键**，
   * 用户看到的就是"按钮反色 / 三个按钮看不见"。重设幂等且廉价，故**启动与每次窗口状态变化
   * 都调一遍**（这一条同时兜住"启动那次调用失败后永远不再补"）。
   *
   * 【权威唯一】配色取自页面发布的外观，**不在这里写死 LIGHT** —— 写死过一次，
   * 2026-10-05 的「深色外观下黑底黑键」就是那么来的（见调用点的注释）。
   * 【返回值】`ok` / `err=<code>`，供 `diag-decor-caps` 的自证行使用：手机全屏、平板某些
   * 窗口态抛 801 是**正常回应**，只记不降级。
   */
  private reassertDecorButtons(win: window.Window): string {
    if (isHandheldForm() && (!this.decorStyleWritable || win !== this.mainWindow
      || !this.decorContentReady || !this.decorForeground || this.appBackgrounded
      || this.launchParams.kind !== WindowKind.MAIN
      || !shouldRestoreFreeDecor(this.freeWindowMode, this.freeWindowStatus, true))) {
      return 'system-owned';
    }
    const mode: string = this.appearanceMode();
    try {
      win.setDecorButtonStyle({
        colorMode: mode === 'dark'
          ? ConfigurationConstant.ColorMode.COLOR_MODE_DARK
          : ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT
      });
      return 'ok';
    } catch (err) {
      hilog.info(DOMAIN, TAG, '三键配色设置不适用（全屏 / 能力受限属正常）：%{public}s',
        (err as BusinessError).message);
      return `err=${(err as BusinessError).code}`;
    }
  }

  /**
   * 手机 / 平板统一隐藏系统标题栏三键；平板 desktop 形态保留系统装饰。
   *
   * `setWindowDecorVisible(false)` 只接管标题区域，并不保证隐藏右上角三键；
   * 平板自由窗口尺寸变化时，三键会与 Web 侧栏顶部按钮重叠。这里使用官方
   * `setWindowTitleButtonVisible(false,false,false)`（API 14+）明确隐藏三键。
   *
   * 能力受限设备返回 `err=<code>`，调用方仍保留既有 24vp 顶部让位兜底；
   * 不能把“隐藏失败”伪装成“没有按钮”。
   */
  private hideHandheldTitleButtons(win: window.Window): string {
    if (!isHandheldForm()) {
      return 'desktop-skip';
    }
    try {
      win.setWindowTitleButtonVisible(false, false, false);
      return 'ok';
    } catch (err) {
      const e = err as BusinessError;
      hilog.info(DOMAIN, TAG, '系统三键隐藏不适用（能力受限属正常）：%{public}s', e.message);
      return `err=${e.code}`;
    }
  }

  /**
   * 手机沉浸式状态栏（2026-11-19，用户报「多任务界面不沉浸」）。
   *
   * 【做什么】把主窗切到 **layout-fullscreen**（内容铺到状态栏下方），状态栏底色置透明。
   * 页面侧按 `topInsetVp`（TYPE_SYSTEM.topRect）把内容下移同样的量 ⇒ 状态栏那一条由
   * 应用自己的底色画，文字不会被压住；最近任务里的窗口快照也就跟着铺满整卡，不再有
   * 一条与页面割裂的色带（与平板 `enterTabletImmersive()` 同一结构）。
   *
   * 【为什么手机现在才做】此前手机只做「切后台时把状态栏交还系统」（docs/170），
   * 前台仍由系统画一条独立底色；用户 1010018 复报最近任务界面不沉浸 ⇒ 需要窗口级沉浸。
   *
   * 【失败只降级】任何一步失败都只记日志：最坏情况就是回到改动前的普通布局。
   */
  private enterHandheldImmersive(): void {
    if (!isHandheldForm()) {
      return;
    }
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) {
      return;
    }
    const target: window.Window = win;
    /*
     * 【2026-11-21 启动白条】只设透明、不设窗口底色 ⇒ 透明后露出默认白底（APP 区深色、状态栏白）。
     * 这里按当前外观同时设窗口底色与图标明暗；启动更早处（onWindowStageCreate）还有一次同样设置。
     */
    const chrome = windowChromeFor(this.appearanceMode());
    try {
      target.setWindowBackgroundColor(chrome.bg);
    } catch (e) {
      // 窗口未就绪：忽略
    }
    target.setWindowLayoutFullScreen(true).then(() => {
      hilog.info(DOMAIN, TAG, '手机沉浸：layout-fullscreen 已开启');
      return target.setWindowSystemBarProperties({
        statusBarColor: SYSTEM_BAR_HANDOFF_BG,
        statusBarContentColor: chrome.content,
        isStatusBarLightIcon: chrome.lightIcon
      });
    }).then(() => {
      hilog.info(DOMAIN, TAG, '手机沉浸：状态栏透明 + 图标%{public}s + 窗口底色 %{public}s',
        chrome.lightIcon ? '浅色' : '深色', chrome.bg);
    }).catch((e: BusinessError) => {
      hilog.warn(DOMAIN, TAG, '手机沉浸设置失败（降级为普通布局）：%{public}s', e.message);
    });
  }

  /**
   * 按**当前生效外观**把窗口外观三件（状态栏配色 / 窗口底色 / 三键配色）再收敛一次。
   *
   * 【为什么要在前后台边界上做】任务卡片用的是**窗口快照**：用户"切浅色 → 立刻切后台"时，
   * 页面那条链（web 观测 → 桥 → `applySystemBarTheme`）可能还没跑完，快照就会带着上一套底色
   * （2026-10-16 用户报"浅色模式下 APP 卡片顶栏可能是黑色"）。取色与页面同一份
   * （`platform` 的 `windowChromeFor`），所以重放不会两处打架；失败只记日志
   * （全屏 / 受限窗口回 801 属正常）。
   */
  private reassertWindowChrome(why: string, foreground: boolean = true): void {
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) {
      return;
    }
    const chrome = windowChromeFor(this.appearanceMode());
    /*
     * 【手持档自由窗口：状态栏交还系统】（2026-10-16 平板实测，与页面侧 applySystemBarTheme 同一条判据）
     *
     * 平板真机：同一台 MatePad Pro 12.2 上，QQ 的自由窗口 → 系统状态栏跟着桌面（深色），
     * 我们的自由窗口 → 整条被涂成 `#FFFFFF`（浅色外观）。SDK 明文写着这套属性**只在全屏 /
     * 最大化态生效**（`setWindowSystemBarProperties` 的 "does not take effect … non-full-screen …"）
     * ⇒ 我们只在"窗口真的占满屏幕"时才设。判据 = 窗口当前状态（`statusBarOwnedByApp`）：
     * 手持档里只有 `FULL_SCREEN(1)` / `MAXIMIZE(2)` 由我们设；`MINIMIZE(3)` 后台（**用户报的
     * 第二种形态就是它**：切后台那一拍的重放也会去涂系统状态栏）、`FLOATING(4)` 自由窗口、
     * `SPLIT_SCREEN(5)` 分屏一律交还系统。平板 desktop 形态不进这条；
     * 状态读不到（801）⇒ 维持老行为（照旧设）。
     *
     * 【第二批真机读数（2026-10-16，手机 45880）】`onBackground` 那一刻窗口状态**还是
     * `FULL_SCREEN`**（MINIMIZE 是随后才发生的）⇒ 只看状态判不出"我正在离开前台"。
     * 而"离开前台还去写系统状态栏"正是用户报的第二种形态 ⇒ 该路径按**语义**判：
     * `foreground === false`（`onBackground` 传进来的）时手持档一律不写；
     * `onForeground` / 窗口状态变化两条链仍按状态判（回到前台立刻补上）。
     */
    const handheld: boolean = isHandheldForm();
    const winStatus: number | undefined = readWindowStatusOf(win);
    const ownStatusBar: boolean = statusBarOwnedByApp(handheld, winStatus) && (!handheld || foreground);
    if (!ownStatusBar) {
      /*
       * 【交还要**显式**做：底色置透明】（2026-10-16 用户第二次报障：多任务视图状态栏还是 `#151517`）
       *
       * 这套属性是窗口级一次写入、谁最后写谁说话。"切后台 / 自由窗口时什么都不做"只是**不覆盖** ⇒
       * 前台的深色底会一直留在系统状态栏上（多任务视图里就是"一条黑"）。所以这里把底色写成全透明，
       * 露出桌面 / 壁纸 / 多任务背景；**不动图标色**（那块背景不是我们的，正常路径里系统会自己重画）。
       * 详见 `platform/.../WindowChrome.ets` 的 `SYSTEM_BAR_HANDOFF_BG` 注释。
       */
      try {
        win.setWindowSystemBarProperties({ statusBarColor: SYSTEM_BAR_HANDOFF_BG })
          .catch((e: BusinessError): void => {
            hilog.debug(DOMAIN, TAG, '窗口外观重放（%{public}s）：交还底色的异步拒绝 code=%{public}d',
              why, e.code);
          });
        hilog.info(DOMAIN, TAG,
          '窗口外观重放（%{public}s）：手持档 %{public}s ⇒ 状态栏交还系统（底色置透明）', why,
          foreground
            ? ('非全屏 status=' + (winStatus === undefined ? 'unknown' : String(winStatus)))
            : '离开前台');
      } catch (e) {
        hilog.debug(DOMAIN, TAG, '窗口外观重放（%{public}s）：交还底色失败（忽略）', why);
      }
    } else {
      try {
        win.setWindowSystemBarProperties({
          /* 手持档已 layout-fullscreen：底色透明，让页面/窗口自己的底色透上来（与平板同口径）。 */
          statusBarColor: handheld ? SYSTEM_BAR_HANDOFF_BG : chrome.bg,
          statusBarContentColor: chrome.content,
          isStatusBarLightIcon: chrome.lightIcon
        }).catch((e: BusinessError): void => {
          // 这套 API 返回 Promise：同步 try/catch 抓不到异步拒绝（801 / 1300002 都很常见）。
          hilog.debug(DOMAIN, TAG, '窗口外观重放（%{public}s）：状态栏属性异步拒绝 code=%{public}d：%{public}s',
            why, e.code, e.message);
        });
      } catch (e) {
        hilog.debug(DOMAIN, TAG, '窗口外观重放（%{public}s）：状态栏属性不适用：%{public}s',
          why, (e as BusinessError).message);
      }
    }
    /* 第 12 轮 P9：页面采样到的真实页面底色（AppStorage 'dshPageBg'）优先于固定 chrome.bg，
       否则系统配置变化 / 切前后台重放会把状态栏同色的采样底色覆写回固定色（深色下出现色带）。 */
    let replayBg: string = chrome.bg;
    /* 第 14 轮 F9：优先读本窗专属键（dshPageBg:<windowId>），读不到再回落兼容全局键。 */
    let sampledBg: string | undefined = undefined;
    if (this.windowId && this.windowId.length > 0) {
      sampledBg = AppStorage.get<string>('dshPageBg:' + this.windowId);
    }
    if (sampledBg === undefined) {
      sampledBg = AppStorage.get<string>('dshPageBg');
    }
    if (sampledBg !== undefined && /^#[0-9A-Fa-f]{6}$/.test(sampledBg)) {
      replayBg = sampledBg;
    }
    try {
      win.setWindowBackgroundColor(replayBg);
    } catch (e) {
      hilog.debug(DOMAIN, TAG, '窗口外观重放（%{public}s）：窗口底色失败', why);
    }
    this.reassertDecorButtons(win);
  }

  /**
   * 几何变化节流：首次变化立即落盘，其后 500 ms 内的连续变化合并为一次**尾部**写入。
   *
   * 取舍：为什么保留尾部写入而不是只做「每 500 ms 采样一次」——用户拖动结束的那一次位置
   * 才是他真正想要的；若在拖动途中写下一个中间值就收工，进程随后被杀就会丢掉终点位置。
   * 立即写 + 合并尾部，两者都拿到了，代价只是一个最多 500 ms 的定时器。
   */
  private scheduleGeometrySave(): void {
    const now: number = Date.now();
    const elapsed: number = now - this.lastGeometrySaveAt;
    if (elapsed >= GEOMETRY_SAVE_INTERVAL_MS) {
      this.lastGeometrySaveAt = now;
      this.saveGeometryNow();
      return;
    }
    if (this.geometryTimer !== -1) {
      return;
    }
    this.geometryTimer = setTimeout(() => {
      this.geometryTimer = -1;
      this.lastGeometrySaveAt = Date.now();
      this.saveGeometryNow();
    }, GEOMETRY_SAVE_INTERVAL_MS - elapsed);
  }

  private saveGeometryNow(): void {
    const win: window.Window | undefined = this.mainWindow;
    if (win === undefined) {
      return;
    }
    this.memory.saveMainGeometry(win).then(() => {
      // 落盘成功无需处理：几何记忆不是关键路径，成功与否都不影响用户可见行为
    }).catch((_error: Object) => {
      hilog.debug(DOMAIN, TAG, '主窗几何落盘失败（已忽略）');
    });
  }
}

/**
 * 枚举 → 字符串。
 *
 * 单独抽出来的理由：`WindowKind` 是字符串枚举，但把它直接赋给 `string` 在 ArkTS 里
 * 依赖枚举的隐式兼容；显式转换让「AppStorage 里到底存的什么字面量」一目了然，
 * 也避免将来枚举值改动时静默改变跨层契约。
 */
function kindText(kind: WindowKind): string {
  return kind === WindowKind.SESSION ? 'session' : 'main';
}
