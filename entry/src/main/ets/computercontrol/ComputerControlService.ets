// Copyright (c) 2024 Huawei Device Co., Ltd. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.


// DSHM 本机电脑控制（Computer Use）ArkTS 执行端（仅 entry / 2in1）。
// 语义与 op 白名单来自 JD/DSHM-本机电脑控制CUA-开发设计与落地方案-20261216.md；
// 结构参考 ZCodeX 的 ComputerControlService：文件桥服务 + inputEventClient 输入注入 +
// @ohos.screenshot 截屏 + 连续帧录制 + 拉起应用 + 权限状态回流。
// 本文件只按白名单解释 op 列表，保持薄解释器，不承载业务判断（Node 侧 dshm-computer-control.cjs 负责编排）。
import { inputEventClient, Button, Axis, KeyCode } from '@kit.InputKit';
import { screenshot, window } from '@kit.ArkUI';
import { image } from '@kit.ImageKit';
import { textRecognition } from '@kit.CoreVisionKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { abilityAccessCtrl, bundleManager, common, Permissions, StartOptions, Want } from '@kit.AbilityKit';
import { BusinessError } from '@ohos.base';
import { hilog } from '@kit.PerformanceAnalysisKit';
import fs from '@ohos.file.fs';
import util from '@ohos.util';

const TAG: string = 'ComputerControl';
const BRIDGE_DIR_NAME: string = 'computer-control';
const TOKEN_FILENAME: string = 'token.json';
const STATUS_FILENAME: string = 'status.json';
const PERMISSION_REQUEST_FILENAME: string = 'permission.request';
// 截屏产物目录（impl-06）。
const SHOTS_DIR_NAME: string = 'shots';
// 真屏 3120x2080 在 q80 下单帧可达 500KB+，Node 桥/IPC 容易卡住；
// 降到 60 保持可读性，同时让 Agent 连续观察稳定。
const SCREENSHOT_JPEG_QUALITY: number = 60;
// 真屏 3120×2080 原图会把 Node/模型侧撑爆。
// 截图缩到 1280 宽，坐标由 Node 侧按 display_width / width 反算。
const SCREENSHOT_MAX_WIDTH: number = 1280;
// 局部放大：最近截图内圈选小区域后放大，长边上限 1600，避免模型看不清小字/小图标。
const ZOOM_DEFAULT: number = 2;
const ZOOM_MIN: number = 1;
const ZOOM_MAX: number = 4;
const ZOOM_MAX_SIDE: number = 1600;
const ZOOM_JPEG_QUALITY: number = 80;
// 录屏（帧流）：不申请系统录屏权限；用公开截屏 API 的连续帧实现，只依赖截屏权限。
const RECORDINGS_DIR_NAME: string = 'recordings';
const RECORD_FPS_MIN: number = 1;
const RECORD_FPS_MAX: number = 5;
const RECORD_MAX_FRAMES_DEFAULT: number = 300;
const CMD_PREFIX: string = 'cmd-';
const ACK_PREFIX: string = 'ack-';
// 桥轮询间隔：注入延迟上限（Node 侧 10ms 轮询 ack，先把等待压到 ~25ms 量级）。
const POLL_INTERVAL_MS: number = 15;
// 权限轮询间隔：设置页门控的状态回流上限（impl-04 全盘文件同款常驻轮询范式）。
const PERMISSION_POLL_INTERVAL_MS: number = 1000;
const CONTROL_DEVICE_PERMISSION: Permissions = 'ohos.permission.CONTROL_DEVICE';
// 屏幕捕获（impl-06）：AVScreenCapture 的自定义录制要求该 user_grant 权限；缺失时取帧
// 调用永不返回（系统日志 Verify custom screen recording failed）。
const SCREEN_CAPTURE_PERMISSION: Permissions = 'ohos.permission.CUSTOM_SCREEN_CAPTURE';
// PC 开发全流程权限：状态只用于诊断/环境检测展示，不参与电脑控制门禁。
const ALLOW_USE_BM_PERMISSION: Permissions = 'ohos.permission.ALLOW_USE_BM';
const LOCAL_DEBUG_OTHER_APPS_PERMISSION: Permissions = 'ohos.permission.LOCAL_DEBUG_OTHER_APPS';
const ACCESS_USER_FULL_DISK_PERMISSION: Permissions = 'ohos.permission.ACCESS_USER_FULL_DISK';
// 拉起应用时的默认 entry ability（鸿蒙应用约定；可用 launch 参数覆盖）。
const DEFAULT_LAUNCH_ABILITY: string = 'EntryAbility';
// 需要显式 EntryAbility 启动的浏览器包：走 launcher home want 会得到不开放 9222 CDP 的实例。
const BROWSER_CDP_BUNDLES: string[] = ['com.haitai.htbrowser'];

// Node 侧 ohos-computer-use.js 编排的 op；字段按 op 类型部分使用。
interface ControlOp {
  op?: string;
  x?: number;
  y?: number;
  button?: number;
  axis?: string;
  value?: number;
  key?: string;
  text?: string;
  ms?: number;
}

interface BridgeCommand {
  id?: string;
  token?: string;
  type?: string;
  args?: Record<string, Object>;
}

interface BridgeAckOk {
  id: string;
  ok: boolean;
  data: Object;
}

interface BridgeAckErr {
  id: string;
  ok: boolean;
  error: BridgeAckError;
}

interface ExecResult {
  done: boolean;
}

interface AppEntry {
  bundle_id: string;
  name: string;
}

interface AppListResult {
  apps: AppEntry[];
  enumeration: string;
  reason: string;
}

interface RecordSession {
  id: string;
  dir: string;
  fps: number;
  maxFrames: number;
  frames: number;
  bytes: number;
  startedAt: number;
  timer: number;
  capturing: boolean;
  // 实时视觉变化门控：开启时每帧额外写内容区低分辨率灰度指纹 sidecar（默认关闭）。
  digest: boolean;
  // 首帧缩放后把实际像素尺寸与整屏显示尺寸写入 meta.json，供实时视觉共享坐标换算。
  metaWritten: boolean;
}

interface RecordResult {
  sessionId: string;
  dir: string;
  frames: number;
  bytes: number;
  durationMs: number;
}

interface ShotResult {
  path: string;
  bytes: number;
  width: number;
  height: number;
  display_width?: number;
  display_height?: number;
  mime_type?: string;
  provider: string;
}

interface CropImageResult {
  path: string;
  bytes: number;
  width: number;
  height: number;
  source_width: number;
  source_height: number;
  crop_x: number;
  crop_y: number;
  crop_width: number;
  crop_height: number;
  scale: number;
  mime_type: string;
}

interface WindowLayoutResult {
  ownWindowRect: window.Rect | null;
  windows: window.Rect[];
}

interface OcrBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface OcrWordResult extends OcrBox {
  text: string;
}

interface OcrLineResult extends OcrBox {
  text: string;
  words: OcrWordResult[];
}

interface OcrLocateResult {
  width: number;
  height: number;
  lines: OcrLineResult[];
}

interface ScreenDigestResult {
  hash: string;
  width: number;
  height: number;
  bytes: number;
  display_width: number;
  display_height: number;
  region_left: number;
  region_top: number;
  region_right: number;
  region_bottom: number;
  sampled_pixels: number;
}

interface DigestRegion {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface LaunchResult {
  bundleName: string;
  ability?: string;
  launched: boolean;
}

interface TokenFile {
  token: string;
  updatedAt: number;
}

interface PermissionRequestFile {
  requestedAt?: number;
  permission?: string;
}

interface BridgeAckError {
  message: string;
  code: string;
}

// 「电脑控制」聚合门禁：辅助操作 + 截屏两个权限全部授予才允许开启（impl-06/impl-11）。
// 录屏走截屏 API 的连续帧，不依赖系统录屏权限。
interface ControlPermissions {
  controlDevice: boolean;
  screenCapture: boolean;
  allowUseBm: boolean;
  localDebugOtherApps: boolean;
}

interface ControlStatus {
  apiAvailable: boolean;
  permission: string;
  permissions: ControlPermissions;
  bridgeAlive: boolean;
  capture: string;
  updatedAt: number;
}

// 基键名 → 键码数值。别名/大小写/shift 组合由 Node 侧归一，这里只收基键；
// 用数值表规避 ArkTS 对枚举算术的限制，使用点统一 as KeyCode。
const KEY_TABLE: Record<string, number> = {
  'enter': KeyCode.KEYCODE_ENTER as number,
  'escape': KeyCode.KEYCODE_ESCAPE as number,
  'tab': KeyCode.KEYCODE_TAB as number,
  'backspace': KeyCode.KEYCODE_DEL as number,
  'delete': KeyCode.KEYCODE_FORWARD_DEL as number,
  'space': KeyCode.KEYCODE_SPACE as number,
  'dpad_up': KeyCode.KEYCODE_DPAD_UP as number,
  'dpad_down': KeyCode.KEYCODE_DPAD_DOWN as number,
  'dpad_left': KeyCode.KEYCODE_DPAD_LEFT as number,
  'dpad_right': KeyCode.KEYCODE_DPAD_RIGHT as number,
  'move_home': KeyCode.KEYCODE_MOVE_HOME as number,
  'move_end': KeyCode.KEYCODE_MOVE_END as number,
  'page_up': KeyCode.KEYCODE_PAGE_UP as number,
  'page_down': KeyCode.KEYCODE_PAGE_DOWN as number,
  'ctrl_left': KeyCode.KEYCODE_CTRL_LEFT as number,
  'alt_left': KeyCode.KEYCODE_ALT_LEFT as number,
  'shift_left': KeyCode.KEYCODE_SHIFT_LEFT as number,
  'meta_left': KeyCode.KEYCODE_META_LEFT as number,
  // mac/文档常见写法（模型按上游键名发送）：统一映射到左修饰键。
  'control_l': KeyCode.KEYCODE_CTRL_LEFT as number,
  'ctrl_l': KeyCode.KEYCODE_CTRL_LEFT as number,
  'shift_l': KeyCode.KEYCODE_SHIFT_LEFT as number,
  'alt_l': KeyCode.KEYCODE_ALT_LEFT as number,
  'option_l': KeyCode.KEYCODE_ALT_LEFT as number,
  'meta_l': KeyCode.KEYCODE_META_LEFT as number,
  'cmd_l': KeyCode.KEYCODE_META_LEFT as number,
  'super': KeyCode.KEYCODE_META_LEFT as number,
  'win': KeyCode.KEYCODE_META_LEFT as number,
  'return': KeyCode.KEYCODE_ENTER as number,
  'esc': KeyCode.KEYCODE_ESCAPE as number,
  'del': KeyCode.KEYCODE_FORWARD_DEL as number,
  'arrow_up': KeyCode.KEYCODE_DPAD_UP as number,
  'arrow_down': KeyCode.KEYCODE_DPAD_DOWN as number,
  'arrow_left': KeyCode.KEYCODE_DPAD_LEFT as number,
  'arrow_right': KeyCode.KEYCODE_DPAD_RIGHT as number,
  '-': KeyCode.KEYCODE_MINUS as number,
  '=': KeyCode.KEYCODE_EQUALS as number,
  '[': KeyCode.KEYCODE_LEFT_BRACKET as number,
  ']': KeyCode.KEYCODE_RIGHT_BRACKET as number,
  '\\': KeyCode.KEYCODE_BACKSLASH as number,
  ';': KeyCode.KEYCODE_SEMICOLON as number,
  "'": KeyCode.KEYCODE_APOSTROPHE as number,
  ',': KeyCode.KEYCODE_COMMA as number,
  '.': KeyCode.KEYCODE_PERIOD as number,
  '/': KeyCode.KEYCODE_SLASH as number,
  '`': KeyCode.KEYCODE_GRAVE as number,
  'a': KeyCode.KEYCODE_A as number,
  'b': KeyCode.KEYCODE_B as number,
  'c': KeyCode.KEYCODE_C as number,
  'd': KeyCode.KEYCODE_D as number,
  'e': KeyCode.KEYCODE_E as number,
  'f': KeyCode.KEYCODE_F as number,
  'g': KeyCode.KEYCODE_G as number,
  'h': KeyCode.KEYCODE_H as number,
  'i': KeyCode.KEYCODE_I as number,
  'j': KeyCode.KEYCODE_J as number,
  'k': KeyCode.KEYCODE_K as number,
  'l': KeyCode.KEYCODE_L as number,
  'm': KeyCode.KEYCODE_M as number,
  'n': KeyCode.KEYCODE_N as number,
  'o': KeyCode.KEYCODE_O as number,
  'p': KeyCode.KEYCODE_P as number,
  'q': KeyCode.KEYCODE_Q as number,
  'r': KeyCode.KEYCODE_R as number,
  's': KeyCode.KEYCODE_S as number,
  't': KeyCode.KEYCODE_T as number,
  'u': KeyCode.KEYCODE_U as number,
  'v': KeyCode.KEYCODE_V as number,
  'w': KeyCode.KEYCODE_W as number,
  'x': KeyCode.KEYCODE_X as number,
  'y': KeyCode.KEYCODE_Y as number,
  'z': KeyCode.KEYCODE_Z as number,
  '0': KeyCode.KEYCODE_0 as number,
  '1': KeyCode.KEYCODE_1 as number,
  '2': KeyCode.KEYCODE_2 as number,
  '3': KeyCode.KEYCODE_3 as number,
  '4': KeyCode.KEYCODE_4 as number,
  '5': KeyCode.KEYCODE_5 as number,
  '6': KeyCode.KEYCODE_6 as number,
  '7': KeyCode.KEYCODE_7 as number,
  '8': KeyCode.KEYCODE_8 as number,
  '9': KeyCode.KEYCODE_9 as number,
};

function sameRect(a: window.Rect | undefined, b: window.Rect | undefined): boolean {
  if (a === undefined || b === undefined) {
    return false;
  }
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

// ArkTS 限制 throw 只能是 Error 实例：桥内错误统一用带 code 的 Error 子类。
class ControlError extends Error {
  readonly errorCode: number;

  constructor(code: number, message: string) {
    super(message);
    this.errorCode = code;
  }
}

function fail(code: number, message: string): ControlError {
  return new ControlError(code, message);
}

function buttonOf(value: number): Button {
  if (value === 1) {
    return Button.MIDDLE;
  }
  if (value === 2) {
    return Button.RIGHT;
  }
  return Button.LEFT;
}

function axisOf(value: string): Axis {
  if (value === 'horizontal') {
    return Axis.SCROLL_HORIZONTAL;
  }
  return Axis.SCROLL_VERTICAL;
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export class ComputerControlService {
  private static readonly instance: ComputerControlService = new ComputerControlService();

  static getInstance(): ComputerControlService {
    return ComputerControlService.instance;
  }

  private bridgeDir: string = '';
  private lastShotWidth: number = 0;
  private lastShotHeight: number = 0;
  private lastDisplayWidth: number = 0;
  private lastDisplayHeight: number = 0;
  private ocrReady: boolean = false;

  private token: string = '';
  private pollTimer: number = -1;
  // 单飞行：15ms tick 会重叠，重入会让两条命令的按键事件交错（真机实证 4300001）。
  private consuming: boolean = false;
  private permissionTimer: number = -1;
  private accessTokenId: number = -1;
  private mouse: inputEventClient.MouseController | undefined = undefined;
  private keyboard: inputEventClient.KeyboardController | undefined = undefined;
  private status: ControlStatus = {
    apiAvailable: false,
    permission: 'unknown',
    permissions: { controlDevice: false, screenCapture: false, allowUseBm: false, localDebugOtherApps: false },
    bridgeAlive: false,
    capture: 'unsupported',
    updatedAt: 0,
  };

  async init(context: common.Context): Promise<void> {
    this.bridgeDir = `${context.filesDir}/${BRIDGE_DIR_NAME}`;
    this.setContext(context);
    try {
      if (!fs.accessSync(this.bridgeDir)) {
        fs.mkdirSync(this.bridgeDir);
      }
      this.cleanStaleBridgeFiles();
      this.pruneArtifacts();
      this.token = util.generateRandomUUID();
      const tokenFile: TokenFile = { token: this.token, updatedAt: Date.now() };
      this.writeText(`${this.bridgeDir}/${TOKEN_FILENAME}`, `${JSON.stringify(tokenFile)}\n`);
      this.status.apiAvailable = this.probeApiAvailable();
      // 启动即写一次聚合权限快照（key 用于首帧 UI 不出现"未知"态），但不触发任何授权弹窗。
      const initialPermissions = this.probePermissions();
      this.status.permissions = initialPermissions;
      this.status.permission = this.allPermissionsGranted(initialPermissions) ? 'granted' : 'needs-grant';
      this.startPolling();
      this.startPermissionPoll();
      this.checkScreenCapturePermission();
      this.status.bridgeAlive = true;
      this.flushStatus();
      hilog.info(0x0000, TAG, 'bridge ready: api=%{public}s permission=%{public}s',
        `${this.status.apiAvailable}`, this.status.permission);
      // 授权触发收敛到设置页请求文件（impl-06 M2）；启动期不自动弹授权（impl-04）。
      if (this.status.apiAvailable && this.status.permission === 'granted') {
        this.warmUpControllers();
      }
    } catch (err) {
      hilog.error(0x0000, TAG, 'init failed: %{public}s', JSON.stringify(err));
    }
  }

  // 停止/空闲退出：清定时器与桥文件后结束 :cua 进程（token/status 不留，下次按需重新拉起）。
  private exitRequested: boolean = false;

  private exitHelper(): void {
    if (this.exitRequested) {
      return;
    }
    this.exitRequested = true;
    this.clearTimers();
    try {
      this.unlinkQuietly(`${this.bridgeDir}/${TOKEN_FILENAME}`);
      this.unlinkQuietly(`${this.bridgeDir}/${STATUS_FILENAME}`);
    } catch (err) {
      // 清理失败不影响退出
    }
    const ctx = this.contextForPermission as common.UIAbilityContext | undefined;
    if (ctx !== undefined && typeof ctx.terminateSelf === 'function') {
      ctx.terminateSelf().catch((err: Error): void => {
        hilog.warn(0x0000, TAG, 'terminate helper failed: %{public}s', err.message ?? String(err));
      });
    }
  }

  private clearTimers(): void {
    if (this.pollTimer !== -1) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
    if (this.permissionTimer !== -1) {
      clearInterval(this.permissionTimer);
      this.permissionTimer = -1;
    }
  }

  dispose(): void {
    this.clearTimers();
    if (this.bridgeDir === '') {
      return;
    }
    this.status.bridgeAlive = false;
    if (!this.exitRequested) {
      this.flushStatus();
    }
  }

  // ————————————————————————— 桥轮询 —————————————————————————

  private startPolling(): void {
    // 单飞行：每 tick 至多消费一条命令，天然串行（impl-06 D2）。
    this.pollTimer = setInterval(() => {
      this.consumeOneCommand().catch((err: BusinessError) => {
        hilog.warn(0x0000, TAG, 'bridge command failed: %{public}s', JSON.stringify(err));
      });
    }, POLL_INTERVAL_MS);
  }

  private async consumeOneCommand(): Promise<void> {
    if (this.consuming) {
      return;
    }
    this.consuming = true;
    try {
      await this.consumeNextCommand();
    } finally {
      this.consuming = false;
    }
  }

  private async consumeNextCommand(): Promise<void> {
    const names = fs.listFileSync(this.bridgeDir).sort();
    const cmdName = names.find((name) => name.startsWith(CMD_PREFIX) && name.endsWith('.json'));
    if (cmdName === undefined) {
      return;
    }
    const cmdPath = `${this.bridgeDir}/${cmdName}`;
    let command: BridgeCommand | undefined = undefined;
    try {
      command = JSON.parse(fs.readTextSync(cmdPath)) as BridgeCommand;
    } catch (err) {
      const id = cmdName.slice(CMD_PREFIX.length).replace(/\.json$/, '');
      const detail: BridgeAckError = {
        message: `malformed command: ${JSON.stringify(err)}`,
        code: 'invalid_request',
      };
      this.writeAck(id, false, detail);
      this.unlinkQuietly(cmdPath);
      return;
    }
    if (command.token !== this.token) {
      // 伪造/过期 token：拒绝且不留任何副作用（impl-06 D6）。
      hilog.warn(0x0000, TAG, 'bridge token mismatch, command refused');
      this.unlinkQuietly(cmdPath);
      return;
    }
    let shouldExit = false;
    try {
      const data = await this.dispatch(command);
      this.writeAck(command.id ?? '', true, data);
      shouldExit = command.type === 'shutdown';
    } catch (err) {
      const error = err as Error;
      const detail: BridgeAckError = {
        message: `${error.message ?? JSON.stringify(err)}`.trim(),
        code: this.errorCodeOf(error),
      };
      this.writeAck(command.id ?? '', false, detail);
    } finally {
      this.unlinkQuietly(cmdPath);
    }
    if (shouldExit) {
      setTimeout((): void => {
        this.exitHelper();
      }, 60);
    }
  }

  private async dispatch(command: BridgeCommand): Promise<Object> {
    // 诊断用：记录桥收到的命令类型（不含参数值）。缺少该行时无法区分模型没传 app 引用
    // 与桥没收到 launch，故常驻。
    hilog.info(0x0000, TAG, 'bridge command: type=%{public}s', command.type ?? '(none)');
    if (command.type === 'record_start') {
      return this.startRecording(command.args);
    }
    if (command.type === 'record_stop') {
      return this.stopRecording();
    }
    if (command.type === 'screenshot') {
      // 鸿蒙公开截屏 API（@ohos.screenshot，impl-06）：要求 CUSTOM_SCREEN_CAPTURE。
      // 不走 AVScreenCapture「自定义录屏」——那条在本厂商端口被系统拒绝（真机实证）。
      return await this.captureScreen(command.args);
    }
    if (command.type === 'screen_digest') {
      return await this.screenDigest(command.args);
    }
    if (command.type === 'ocr_locate') {
      return await this.ocrLocate(command.args);
    }
    if (command.type === 'crop_image') {
      return await this.cropImage(command.args);
    }
    if (command.type === 'list_apps') {
      return this.listApps();
    }
    if (command.type === 'window_layout') {
      return await this.windowLayout();
    }
    if (command.type === 'launch') {
      return await this.launchApp(command.args);
    }
    if (command.type === 'shutdown') {
      // 退出由 consumeNextCommand 在 ack 落盘后统一收尾，避免先删桥目录导致 ack 写不出去。
      const result: ExecResult = { done: true };
      return result;
    }
    if (command.type !== 'exec') {
      throw fail(999999, `unknown command type: ${command.type ?? '(none)'}`);
    }
    const ops = (command.args?.['ops'] as Object[] | undefined) ?? [];
    const displayId = this.targetDisplayId(command.args?.['displayId']);
    const coordSpace = command.args?.['coordSpace'];
    let shouldShutdown = false;
    for (const rawOp of ops) {
      let op = rawOp as ControlOp;
      // 截图为 1280 宽时，模型坐标是图片坐标；注入前按最近一次截图比例还原到显示坐标。
      if (coordSpace === 'image' && this.lastShotWidth > 0 && this.lastDisplayWidth > 0 &&
        (typeof op.x === 'number' || typeof op.y === 'number')) {
        const sx = this.lastDisplayWidth / this.lastShotWidth;
        const sy = this.lastDisplayHeight / this.lastShotHeight;
        op = {
          op: op.op,
          x: typeof op.x === 'number' ? Math.round(op.x * sx) : op.x,
          y: typeof op.y === 'number' ? Math.round(op.y * sy) : op.y,
          button: op.button,
          axis: op.axis,
          value: op.value,
          key: op.key,
          text: op.text,
          ms: op.ms,
        };
      }
      await this.runOp(op, displayId);
    }
    // reset 只清输入状态；进程退出由 host 显式发 shutdown（ack 落盘后统一收尾）。
    const result: ExecResult = { done: true };
    return result;
  }

  // ————————————————————————— 应用拉起（impl-06） —————————————————————————

  // 枚举已安装应用**不可行**：bundleManager.getAllBundleInfo / queryAbilityInfo 在公开 SDK 里
  // 不存在（后者还需要 ohos.permission.GET_ABILITY_INFO 系统权限）。所以这里如实报"不支持"，
  // 由 Node 侧回落已知候选与桌面模型，并提示用 app_ref 传 bundle id —— 不编造完整列表。
  private listApps(): Object {
    const result: AppListResult = {
      apps: [],
      enumeration: 'unsupported',
      reason: 'public bundle API cannot enumerate installed apps; use a known bundle id or app alias',
    };
    return result;
  }

  // 窗口矩形（P1）：getAllWindowLayoutInfo 三方可用但只有矩形、没有身份；排除自身窗口后
  // 由 Node 侧按面积挑目标窗口。失败时返回空列表，模型按整屏坐标操作（不猜偏移）。
  private async windowLayout(): Promise<WindowLayoutResult> {
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      throw fail(801, 'ability context unavailable');
    }
    let ownRect: window.Rect | undefined;
    try {
      const own = await window.getLastWindow(ctx);
      const props = own.getWindowProperties();
      ownRect = props.windowRect;
    } catch (err) {
      hilog.warn(0x0000, TAG, 'window layout: own rect unavailable: %{public}s', JSON.stringify(err));
    }
    let rects: window.Rect[] = [];
    try {
      const infos = await window.getAllWindowLayoutInfo(0, { excludeSystemWindows: true });
      rects = infos.map((info: window.WindowLayoutInfo) => info.windowRect);
    } catch (err) {
      hilog.warn(0x0000, TAG, 'window layout: excludeSystemWindows unsupported, retry plain: %{public}s',
        JSON.stringify(err));
      try {
        const infos = await window.getAllWindowLayoutInfo(0);
        rects = infos.map((info: window.WindowLayoutInfo) => info.windowRect);
      } catch (retryErr) {
        hilog.warn(0x0000, TAG, 'window layout failed: %{public}s', JSON.stringify(retryErr));
      }
    }
    const own = ownRect as window.Rect | undefined;
    const others = rects.filter((rect: window.Rect) => !sameRect(rect, own));
    hilog.info(0x0000, TAG, 'window layout: own=%{public}s others=%{public}d',
      JSON.stringify(ownRect ?? null), others.length);
    const result: WindowLayoutResult = { ownWindowRect: ownRect ?? null, windows: others };
    return result;
  }

  // 拉起语义与上游一致：get_app_state 的透明拉起。
  // 用 launcher want（action=home + entity.system.home）而不是只给 bundleName：后者缺
  // action/abilityName 会以 16000001「ability not found」失败；也不做 getBundleInfo 预检——
  // 跨应用查询 bundle 信息需要特权权限，预检会把存在的应用误判成"不存在"（真机实证）。
  private async launchApp(args: Record<string, Object> | undefined, displayId?: number): Promise<Object> {
    const bundleName = args?.['bundleName'];
    const target = typeof bundleName === 'string' ? bundleName.trim() : '';
    if (target.length === 0) {
      throw fail(999999, 'launch needs bundleName');
    }
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      throw fail(801, 'ability context unavailable');
    }
    const abilityArg = args?.['ability'];
    const requestedAbility = typeof abilityArg === 'string' && abilityArg.trim().length > 0
      ? abilityArg.trim()
      : undefined;
    /* 海泰浏览器必须显式 EntryAbility 启动才会开放内置 CDP(127.0.0.1:9222)；
     * 系统 launcher home want 启动的实例不开放调试端口，官方 browser_* 工具会不可用。 */
    const ability = requestedAbility !== undefined
      ? requestedAbility
      : (BROWSER_CDP_BUNDLES.indexOf(target) >= 0 ? DEFAULT_LAUNCH_ABILITY : undefined);
    // 真机实证（2026-11-16）：显式 EntryAbility 对多数三方应用不成立（浏览器报 ability not
    // found）；launcher want（action=home + entity.system.home）能命中启动入口，且只在栈顶
    // 已存在时前置，不重启。显式 ability 仅作为调用方指定/回退路径。
    // 必须用 startAbility 而不是 startAbilityForResult —— 后者要等目标返回结果才 resolve。
    hilog.info(0x0000, TAG, 'launch request: %{public}s ability=%{public}s display=%{public}d',
      target, ability ?? '(launcher)', displayId ?? -1);
    try {
      if (ability !== undefined) {
        await this.startAbilityOn(ctx, {
          bundleName: target,
          abilityName: ability,
        }, displayId);
      } else {
        const want: Want = {
          bundleName: target,
          action: 'ohos.want.action.home',
          entities: ['entity.system.home'],
        };
        await this.startAbilityOn(ctx, want, displayId);
      }
      hilog.info(0x0000, TAG, 'launch dispatched: %{public}s', target);
    } catch (err) {
      const be = err as BusinessError<void>;
      hilog.error(0x0000, TAG, 'launch rejected: code=%{public}d msg=%{public}s',
        be.code ?? -1, `${be.message ?? JSON.stringify(err)}`);
      // launcher want 失败时再试一次显式入口：部分应用没有 entity.system.home 声明。
      if (ability === undefined) {
        try {
          await this.startAbilityOn(ctx, {
            bundleName: target,
            abilityName: DEFAULT_LAUNCH_ABILITY,
          }, displayId);
          hilog.info(0x0000, TAG, 'launch dispatched via fallback ability: %{public}s', target);
          const fallbackAck: LaunchResult = {
            bundleName: target,
            ability: DEFAULT_LAUNCH_ABILITY,
            launched: true,
          };
          return fallbackAck;
        } catch (fallbackErr) {
          const fe = fallbackErr as BusinessError<void>;
          hilog.error(0x0000, TAG, 'launch fallback rejected: code=%{public}d msg=%{public}s',
            fe.code ?? -1, `${fe.message ?? JSON.stringify(fallbackErr)}`);
        }
      }
      throw fail(be.code ?? 999999, `startAbility failed for ${target}: ${JSON.stringify(err)}`);
    }
    const ack: LaunchResult = { bundleName: target, launched: true };
    if (ability !== undefined) {
      ack.ability = ability;
    }
    return ack;
  }

  // displayId 缺省时保持原路径（不传 StartOptions），避免真实屏拉起语义被改写。
  private async startAbilityOn(ctx: common.Context, want: Want, displayId?: number): Promise<void> {
    const uiCtx = ctx as common.UIAbilityContext;
    if (displayId === undefined) {
      await uiCtx.startAbility(want);
      return;
    }
    // 默认用自由窗口拉起：让桌面/壁纸仍然可见，而不是整屏盖住。
    // Stage 模型不支持 windowMode=102（FA 语义）；API 14+ 用 supportWindowModes 声明 FLOATING。
    const options: StartOptions = {
      displayId: displayId,
      supportWindowModes: [bundleManager.SupportWindowMode.FLOATING],
      // windowWidth/Height 单位是 vp；1280px 在 2x 密度下约 640vp，
      // 900vp 会被系统夹到整屏，看起来仍是全屏。用 420x300vp 留出桌面。
      windowLeft: 80,
      windowTop: 80,
      windowWidth: 420,
      windowHeight: 300,
    };
    await uiCtx.startAbility(want, options);
  }

  // 输入/截图目标 display：只接受显式 displayId，默认真实屏。
  private targetDisplayId(requested: Object | undefined): number {
    return typeof requested === 'number' ? requested : 0;
  }

  // ————————————————————————— 自检（impl-06） —————————————————————————

  /** 录屏自检：录 3 秒后停止并落 hilog（`--ps zcode.selftest record`）。 */
  async runRecordSelfTest(): Promise<void> {
    try {
      const started = this.startRecording({ 'fps': 2 });
      hilog.info(0x0000, TAG, 'selftest record started: %{public}s', JSON.stringify(started));
      await new Promise<void>((resolve) => setTimeout(resolve, 3000));
      const result = this.stopRecording();
      hilog.info(0x0000, TAG, 'selftest record ok: %{public}s', JSON.stringify(result));
    } catch (err) {
      hilog.error(0x0000, TAG, 'selftest record failed: %{public}s', JSON.stringify(err));
    }
  }

  /** 截屏自检：直接走生产截屏路径并落 hilog（`--ps zcode.selftest screenshot`）。 */
  async runScreenshotSelfTest(): Promise<void> {
    try {
      const result = await this.captureScreen({ 'displayId': 0 });
      hilog.info(0x0000, TAG, 'selftest screenshot ok: %{public}s', JSON.stringify(result));
    } catch (err) {
      hilog.error(0x0000, TAG, 'selftest screenshot failed: %{public}s', JSON.stringify(err));
    }
  }

  /** 直接调用拉起路径并落 hilog（宿主可用 `aa start --ps zcode.selftest launch:<bundle>` 触发）。 */
  async runLaunchSelfTest(bundleName: string): Promise<void> {
    const args: Record<string, Object> = { 'bundleName': bundleName };
    try {
      const result = await this.launchApp(args);
      hilog.info(0x0000, TAG, 'selftest launch ok: %{public}s', JSON.stringify(result));
    } catch (err) {
      hilog.error(0x0000, TAG, 'selftest launch failed: %{public}s', JSON.stringify(err));
    }
  }

  // ————————————————————————— 授权自检（impl-06） —————————————————————————

  // 验证两条授权路径：截屏走系统弹窗（user_grant）；辅助操作走设置页（manual_settings）。
  async runPermissionSelfTest(): Promise<void> {
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      hilog.error(0x0000, TAG, 'selftest perm: no ability context');
      return;
    }
    const atManager = abilityAccessCtrl.createAtManager();
    try {
      const captureResult = await atManager.requestPermissionsFromUser(
        ctx as common.UIAbilityContext, [SCREEN_CAPTURE_PERMISSION]);
      hilog.info(0x0000, TAG, 'selftest perm capture authResults=%{public}s',
        JSON.stringify(captureResult.authResults));
    } catch (err) {
      hilog.error(0x0000, TAG, 'selftest perm capture request failed: %{public}s', JSON.stringify(err));
    }
    // manual_settings 正确入口是 openPermissionOnSetting（API 22+，直接打开该权限的设置页）；
    // requestPermissionOnSetting 只收 user_grant，传 manual_settings 必报 12100014（SDK 契约）。
    this.openPermissionPanel(ctx);
    hilog.info(0x0000, TAG, 'selftest perm: control settings page dispatched');
  }

  // 只为自检：跳到应用信息设置页（manual_settings 权限只能这样授权）。
  async runControlPermissionSelfTest(): Promise<void> {
    this.openAppSettingsPage('computer control (manual_settings)');
  }

  // ————————————————————————— 录屏（帧流，impl-06） —————————————————————————

  // 为什么是帧流：不申请系统录屏权限；截屏 API 的连续帧足以覆盖"看屏幕变化"的产品诉求，
  // 且只需截屏权限（本应用在 2in1 上通过应用信息页手动开启）。
  private startRecording(args: Record<string, Object> | undefined): Object {
    if (this.recordSession !== undefined) {
      throw fail(999999, `a recording is already running: ${this.recordSession.id}`);
    }
    const fpsArg = args?.['fps'];
    const maxArg = args?.['maxFrames'];
    const fps = typeof fpsArg === 'number'
      ? Math.min(RECORD_FPS_MAX, Math.max(RECORD_FPS_MIN, Math.round(fpsArg))) : 2;
    const maxFrames = typeof maxArg === 'number'
      ? Math.max(1, Math.round(maxArg)) : RECORD_MAX_FRAMES_DEFAULT;
    // digest 默认 false：不写 sidecar、不多算，既有录制行为完全不变。
    const digest = args?.['digest'] === true;
    const id = `rec-${Date.now()}`;
    const dir = `${this.bridgeDir}/${RECORDINGS_DIR_NAME}/${id}`;
    try {
      fs.mkdirSync(dir, true);
    } catch (err) {
      throw fail(999999, `cannot create recording dir: ${JSON.stringify(err)}`);
    }
    const session: RecordSession = {
      id, dir, fps, maxFrames, frames: 0, bytes: 0, startedAt: Date.now(), timer: -1, capturing: false, digest,
      metaWritten: false,
    };
    session.timer = setInterval((): void => {
      void this.captureRecordFrame(session);
    }, Math.round(1000 / fps));
    this.recordSession = session;
    hilog.info(0x0000, TAG, 'record started: %{public}s fps=%{public}d', id, fps);
    const started: RecordResult = { sessionId: id, dir, frames: 0, bytes: 0, durationMs: 0 };
    return started;
  }

  private async captureRecordFrame(session: RecordSession): Promise<void> {
    if (session.capturing || session.frames >= session.maxFrames) {
      return;
    }
    session.capturing = true;
    let pixelMap: image.PixelMap | undefined;
    try {
      pixelMap = await screenshot.capture({ displayId: 0 });
      const sourceInfo = await pixelMap.getImageInfo();
      const displayWidth: number = sourceInfo.size.width;
      const displayHeight: number = sourceInfo.size.height;
      /* 录制帧与单张截图一致缩到最宽 1280：降低实时视觉的模型图片 token 与传输延迟。 */
      if (displayWidth > SCREENSHOT_MAX_WIDTH) {
        const shotScale: number = SCREENSHOT_MAX_WIDTH / displayWidth;
        await pixelMap.scale(shotScale, shotScale);
      }
      const frameInfo = await pixelMap.getImageInfo();
      if (!session.metaWritten) {
        try {
          const metaPath = `${session.dir}/meta.json`;
          const metaFile = fs.openSync(metaPath, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
          try {
            fs.writeSync(metaFile.fd, JSON.stringify({
              width: frameInfo.size.width,
              height: frameInfo.size.height,
              display_width: displayWidth,
              display_height: displayHeight,
              max_width: SCREENSHOT_MAX_WIDTH,
              quality: SCREENSHOT_JPEG_QUALITY,
            }));
          } finally {
            fs.closeSync(metaFile);
          }
          session.metaWritten = true;
        } catch (metaErr) {
          hilog.warn(0x0000, TAG, 'record frame meta failed: %{public}s', JSON.stringify(metaErr));
        }
      }
      const packer: image.ImagePacker = image.createImagePacker();
      const buffer: ArrayBuffer = await packer.packing(pixelMap, {
        format: 'image/jpeg', quality: SCREENSHOT_JPEG_QUALITY,
      });
      const frameSeq: number = session.frames;
      const frameName: string = `frame-${String(frameSeq).padStart(4, '0')}`;
      const framePath = `${session.dir}/${frameName}.jpeg`;
      const file = fs.openSync(framePath, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(file.fd, buffer);
      } finally {
        fs.closeSync(file);
      }
      session.frames += 1;
      session.bytes += buffer.byteLength;
      // digest=true 时写内容区低分辨率灰度指纹 sidecar（frame-0000.digest），供宿主变化门控。
      if (session.digest) {
        try {
          const digest: string = await this.recordFrameDigest(pixelMap);
          if (digest.length > 0) {
            const digestPath = `${session.dir}/${frameName}.digest`;
            const digestFile = fs.openSync(digestPath, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            try {
              fs.writeSync(digestFile.fd, digest);
            } finally {
              fs.closeSync(digestFile);
            }
          }
        } catch (digestErr) {
          hilog.warn(0x0000, TAG, 'record frame digest failed: %{public}s', JSON.stringify(digestErr));
        }
      }
    } catch (err) {
      hilog.warn(0x0000, TAG, 'record frame failed: %{public}s', JSON.stringify(err));
    } finally {
      session.capturing = false;
      if (pixelMap !== undefined) {
        try {
          await pixelMap.release();
        } catch (err) {
          // 释放失败不影响已写入的帧
        }
      }
    }
  }

  /**
   * 计算帧的内容区低分辨率灰度指纹：忽略顶部 1.5%、底部 0.5%（状态栏/标题栏/手势条），
   * 把内容区切成 32×32 网格逐格取灰度均值后哈希。低分辨率天然忽略时钟跳秒、光标闪烁等
   * 高频噪声，供宿主判定"画面是否实质变化"（US2 静止不烧 token）。
   */
  private async recordFrameDigest(pixelMap: image.PixelMap): Promise<string> {
    const info = await pixelMap.getImageInfo();
    const width: number = info.size.width;
    const height: number = info.size.height;
    if (!(width > 0) || !(height > 0)) {
      return '';
    }
    const byteCount: number = pixelMap.getPixelBytesNumber();
    const buffer: ArrayBuffer = new ArrayBuffer(byteCount);
    await pixelMap.readPixelsToBuffer(buffer);
    const bytes: Uint8Array = new Uint8Array(buffer);
    const rowBytes: number = height > 0 ? Math.floor(byteCount / height) : width * 4;
    const top: number = Math.min(height - 1, Math.max(0, Math.floor(height * 0.015)));
    const bottom: number = Math.max(top + 1, Math.min(height, Math.floor(height * 0.995)));
    const gridW: number = 32;
    const gridH: number = 32;
    const cellW: number = Math.max(1, Math.floor(width / gridW));
    const cellH: number = Math.max(1, Math.floor((bottom - top) / gridH));
    let h1: number = 0x811c9dc5;
    let h2: number = 0x9e3779b9;
    let cells: number = 0;
    for (let gy: number = 0; gy < gridH; gy++) {
      const y0: number = top + gy * cellH;
      if (y0 >= bottom) {
        break;
      }
      const y1: number = Math.min(bottom, y0 + cellH);
      const yStep: number = Math.max(1, Math.floor((y1 - y0) / 5));
      for (let gx: number = 0; gx < gridW; gx++) {
        const x0: number = gx * cellW;
        if (x0 >= width) {
          break;
        }
        const x1: number = Math.min(width, x0 + cellW);
        const xStep: number = Math.max(1, Math.floor((x1 - x0) / 5));
        let sum: number = 0;
        let count: number = 0;
        for (let y: number = y0; y < y1; y += yStep) {
          const rowBase: number = y * rowBytes;
          for (let x: number = x0; x < x1; x += xStep) {
            const idx: number = rowBase + x * 4;
            if (idx + 2 >= bytes.length) {
              continue;
            }
            const gray: number = Math.floor((bytes[idx] * 3 + bytes[idx + 1] * 6 + bytes[idx + 2]) / 10);
            sum += gray;
            count++;
          }
        }
        const avg: number = count > 0 ? Math.floor(sum / count) : 0;
        h1 = Math.imul(h1 ^ avg, 16777619) >>> 0;
        h2 = Math.imul(h2 ^ (avg << 1), 16777619) >>> 0;
        cells++;
      }
    }
    return `${this.hex32(h1)}${this.hex32(h2)}-${cells.toString()}`;
  }

  private stopRecording(): Object {
    const session = this.recordSession;
    if (session === undefined) {
      throw fail(999999, 'no recording is running');
    }
    this.recordSession = undefined;
    clearInterval(session.timer);
    const result: RecordResult = {
      sessionId: session.id,
      dir: session.dir,
      frames: session.frames,
      bytes: session.bytes,
      durationMs: Date.now() - session.startedAt,
    };
    hilog.info(0x0000, TAG, 'record stopped: %{public}s frames=%{public}d bytes=%{public}d',
      result.sessionId, result.frames, result.bytes);
    return result;
  }

  // ————————————————————————— 截屏（impl-06） —————————————————————————

  // 用鸿蒙公开截屏 API 抓整屏并编码 JPEG 落盘到桥目录；失败按 BusinessError 码回传。
  // 权限：ohos.permission.CUSTOM_SCREEN_CAPTURE（user_grant / normal，module.json5 已声明）。
  private async captureScreen(args: Record<string, Object> | undefined): Promise<Object> {
    const displayArg = args?.['displayId'];
    const displayId = typeof displayArg === 'number' ? displayArg : 0;
    // 官方 Computer Use provider 要求 PNG；既有 computer_* 工具保持 JPEG 默认。
    const formatArg = args?.['format'];
    const usePng = formatArg === 'png';
    const mimeType = usePng ? 'image/png' : 'image/jpeg';
    const option: screenshot.CaptureOption = {
      displayId: displayId,
    };
    let pixelMap: image.PixelMap | undefined;
    try {
      pixelMap = await screenshot.capture(option);
      const sourceInfo = await pixelMap.getImageInfo();
      const displayWidth = sourceInfo.size.width;
      const displayHeight = sourceInfo.size.height;
      if (displayWidth > SCREENSHOT_MAX_WIDTH) {
        const shotScale = SCREENSHOT_MAX_WIDTH / displayWidth;
        await pixelMap.scale(shotScale, shotScale);
      }
      const packer: image.ImagePacker = image.createImagePacker();
      const buffer: ArrayBuffer = await packer.packToData(pixelMap, {
        format: usePng ? 'image/png' : 'image/jpeg',
        quality: usePng ? 100 : SCREENSHOT_JPEG_QUALITY,
      });
      const info = await pixelMap.getImageInfo();
      this.lastShotWidth = info.size.width;
      this.lastShotHeight = info.size.height;
      this.lastDisplayWidth = displayWidth;
      this.lastDisplayHeight = displayHeight;
      const shotsDir = `${this.bridgeDir}/${SHOTS_DIR_NAME}`;
      try {
        fs.mkdirSync(shotsDir, true);
      } catch (err) {
        // 目录已存在属预期
      }
      const shotPath = `${shotsDir}/shot-${Date.now()}.${usePng ? 'png' : 'jpeg'}`;
      const file = fs.openSync(shotPath, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(file.fd, buffer);
      } finally {
        fs.closeSync(file);
      }
      const result: ShotResult = {
        path: shotPath,
        bytes: buffer.byteLength,
        width: info.size.width,
        height: info.size.height,
        display_width: displayWidth,
        display_height: displayHeight,
        mime_type: mimeType,
        provider: 'arkts-screenshot',
      };
      if (this.status.capture !== 'ready') {
        this.status.capture = 'ready';
        this.flushStatus();
      }
      hilog.info(0x0000, TAG, 'screenshot ok: %{public}dx%{public}d %{public}d bytes',
        result.width, result.height, result.bytes);
      return result;
    } catch (err) {
      const be = err as BusinessError<void>;
      hilog.error(0x0000, TAG, 'screenshot failed: code=%{public}d msg=%{public}s',
        be.code ?? -1, `${be.message ?? JSON.stringify(err)}`);
      // 201 = 权限未授予：把用户引导到系统设置（requestPermissionsFromUser 在 PC 上会秒拒）。
      if (be.code === 201) {
        if (this.status.capture !== 'denied') {
          this.status.capture = 'denied';
          this.flushStatus();
        }
        this.openScreenCaptureSetting();
      }
      throw fail(be.code ?? 999999, `screenshot failed: ${JSON.stringify(err)}`);
    } finally {
      if (pixelMap !== undefined) {
        try {
          await pixelMap.release();
        } catch (err) {
          // 释放失败不影响已落盘的结果
        }
      }
    }
  }

  private hex32(value: number): string {
    const text: string = (value >>> 0).toString(16);
    let out: string = text;
    while (out.length < 8) {
      out = '0' + out;
    }
    return out;
  }

  private digestRegionOf(rawInput: Object | undefined, width: number, height: number): DigestRegion {
    const full: DigestRegion = { left: 0, top: 0, right: width, bottom: height };
    if (rawInput === undefined || rawInput === null || typeof rawInput !== 'object') {
      return full;
    }
    const raw = rawInput as Record<string, Object>;
    let left: number = 0;
    let top: number = 0;
    let right: number = width;
    let bottom: number = height;
    const x = raw['x'];
    const y = raw['y'];
    const w = raw['width'];
    const h = raw['height'];
    const l = raw['left'];
    const t = raw['top'];
    const r = raw['right'];
    const b = raw['bottom'];
    if (typeof x === 'number' && typeof y === 'number' && typeof w === 'number' && typeof h === 'number') {
      left = x;
      top = y;
      right = x + w;
      bottom = y + h;
    } else if (typeof l === 'number' && typeof t === 'number' && typeof r === 'number' && typeof b === 'number') {
      left = l;
      top = t;
      right = r;
      bottom = b;
    } else {
      return full;
    }
    const clampLeft: number = Math.min(Math.max(Math.floor(left), 0), Math.max(0, width - 1));
    const clampTop: number = Math.min(Math.max(Math.floor(top), 0), Math.max(0, height - 1));
    const clampRight: number = Math.min(Math.max(Math.floor(right), clampLeft + 1), width);
    const clampBottom: number = Math.min(Math.max(Math.floor(bottom), clampTop + 1), height);
    if (clampRight <= clampLeft || clampBottom <= clampTop) {
      return full;
    }
    const region: DigestRegion = { left: clampLeft, top: clampTop, right: clampRight, bottom: clampBottom };
    return region;
  }

  /**
   * 截取当前屏幕并返回像素采样摘要，用于动作后的 changed/stable 校验（不落盘）。
   *
   * P0-3：args.region 支持只对内容区做摘要（image 坐标，不含状态栏/标题栏），
   * 避免时钟跳秒、光标闪烁把整屏 hash 打成假变化。
   * region = { x, y, width, height } 或 { left, top, right, bottom }；越界自动裁剪。
   */
  private async screenDigest(args: Record<string, Object> | undefined): Promise<Object> {
    const displayArg = args?.['displayId'];
    const displayId = typeof displayArg === 'number' ? displayArg : 0;
    const option: screenshot.CaptureOption = { displayId: displayId };
    let pixelMap: image.PixelMap | undefined = undefined;
    try {
      pixelMap = await screenshot.capture(option);
      const info = await pixelMap.getImageInfo();
      const width: number = info.size.width;
      const height: number = info.size.height;
      const byteCount: number = pixelMap.getPixelBytesNumber();
      const buffer: ArrayBuffer = new ArrayBuffer(byteCount);
      await pixelMap.readPixelsToBuffer(buffer);
      const bytes: Uint8Array = new Uint8Array(buffer);
      const rowBytes: number = height > 0 ? Math.floor(byteCount / height) : width * 4;
      const region = this.digestRegionOf(args?.['region'], width, height);
      let h1: number = 0x811c9dc5;
      let h2: number = 0x9e3779b9;
      let sampled: number = 0;
      for (let y: number = region.top; y < region.bottom; y++) {
        const rowStart: number = y * rowBytes + region.left * 4;
        const rowEnd: number = y * rowBytes + region.right * 4;
        for (let i: number = rowStart; i + 2 < rowEnd && i + 2 < bytes.length; i += 4) {
          h1 = Math.imul(h1 ^ bytes[i], 16777619) >>> 0;
          h1 = Math.imul(h1 ^ bytes[i + 1], 16777619) >>> 0;
          h1 = Math.imul(h1 ^ bytes[i + 2], 16777619) >>> 0;
          h2 = Math.imul(h2 ^ bytes[i + 2], 16777619) >>> 0;
          h2 = Math.imul(h2 ^ bytes[i + 1], 16777619) >>> 0;
          h2 = Math.imul(h2 ^ bytes[i], 16777619) >>> 0;
          sampled += 1;
        }
      }
      const result: ScreenDigestResult = {
        hash: this.hex32(h1) + this.hex32(h2),
        width: width,
        height: height,
        bytes: byteCount,
        display_width: width,
        display_height: height,
        region_left: region.left,
        region_top: region.top,
        region_right: region.right,
        region_bottom: region.bottom,
        sampled_pixels: sampled,
      };
      return result;
    } catch (err) {
      const be = err as BusinessError<void>;
      hilog.error(0x0000, TAG, 'screen_digest failed: code=%{public}d msg=%{public}s',
        be.code ?? -1, `${be.message ?? JSON.stringify(err)}`);
      if (be.code === 201) {
        if (this.status.capture !== 'denied') {
          this.status.capture = 'denied';
          this.flushStatus();
        }
        this.openScreenCaptureSetting();
      }
      throw fail(be.code ?? 999999, `screen_digest failed: ${JSON.stringify(err)}`);
    } finally {
      if (pixelMap !== undefined) {
        try {
          await pixelMap.release();
        } catch (_e) {
          /* ignore */
        }
      }
    }
  }

  private boxOfPoints(points: textRecognition.PixelPoint[]): OcrBox {
    if (points === undefined || points.length === 0) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    let minX: number = points[0].x;
    let maxX: number = points[0].x;
    let minY: number = points[0].y;
    let maxY: number = points[0].y;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /** 对已保存的截图做 CoreVisionKit 文字识别，返回 image 坐标系下的行/词框。 */
  private async ocrLocate(args: Record<string, Object> | undefined): Promise<Object> {
    const imagePathArg = args?.['imagePath'];
    const imagePath: string = typeof imagePathArg === 'string' ? imagePathArg.trim() : '';
    if (imagePath.length === 0) {
      throw fail(999999, 'ocr_locate needs imagePath');
    }
    let source: image.ImageSource | undefined = undefined;
    let pixelMap: image.PixelMap | undefined = undefined;
    try {
      const file = fs.openSync(imagePath, fs.OpenMode.READ_ONLY);
      let width: number = 0;
      let height: number = 0;
      try {
        source = image.createImageSource(file.fd);
        if (source === undefined) {
          throw fail(999999, 'ocr_locate: createImageSource returned undefined');
        }
        pixelMap = await source.createPixelMap({
          editable: false,
          desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
        });
        const info = await pixelMap.getImageInfo();
        width = info.size.width;
        height = info.size.height;
      } finally {
        try {
          fs.closeSync(file);
        } catch (_e) {
          /* ignore */
        }
      }
      if (pixelMap === undefined) {
        throw fail(999999, 'ocr_locate: pixelMap unavailable');
      }
      if (!this.ocrReady) {
        const initialized: boolean = await textRecognition.init();
        this.ocrReady = initialized !== false;
      }
      if (!this.ocrReady) {
        throw fail(1001400002, 'ocr service init returned false');
      }
      const recognized: textRecognition.TextRecognitionResult =
        await textRecognition.recognizeText({ pixelMap: pixelMap }, { isDirectionDetectionSupported: false });
      const lines: OcrLineResult[] = [];
      const blocks = recognized.blocks ?? [];
      for (let bi = 0; bi < blocks.length; bi++) {
        const block = blocks[bi];
        const blockLines = block.lines ?? [];
        for (let li = 0; li < blockLines.length; li++) {
          const line = blockLines[li];
          const lineBox = this.boxOfPoints(line.cornerPoints);
          const words: OcrWordResult[] = [];
          const lineWords = line.words ?? [];
          for (let wi = 0; wi < lineWords.length; wi++) {
            const word = lineWords[wi];
            const wordBox = this.boxOfPoints(word.cornerPoints);
            words.push({
              text: word.value,
              x: wordBox.x,
              y: wordBox.y,
              width: wordBox.width,
              height: wordBox.height,
            });
          }
          lines.push({
            text: line.value,
            x: lineBox.x,
            y: lineBox.y,
            width: lineBox.width,
            height: lineBox.height,
            words: words,
          });
        }
      }
      const result: OcrLocateResult = { width: width, height: height, lines: lines };
      return result;
    } catch (err) {
      const be = err as BusinessError<void>;
      hilog.warn(0x0000, TAG, 'ocr_locate failed: %{public}s', JSON.stringify(err));
      if (err instanceof ControlError) {
        throw err;
      }
      throw fail(be.code ?? 1001400001, `ocr_locate failed: ${be.message ?? JSON.stringify(err)}`);
    } finally {
      if (pixelMap !== undefined) {
        try {
          await pixelMap.release();
        } catch (_e) {
          /* ignore */
        }
      }
      if (source !== undefined) {
        try {
          await source.release();
        } catch (_e) {
          /* ignore */
        }
      }
    }
  }

  /** 对已保存的整屏截图做局部裁剪并放大，返回 image 坐标下的 crop 与路径。 */
  private async cropImage(args: Record<string, Object> | undefined): Promise<Object> {
    const imagePathArg = args?.['imagePath'];
    const imagePath: string = typeof imagePathArg === 'string' ? imagePathArg.trim() : '';
    if (imagePath.length === 0) {
      throw fail(999999, 'crop_image needs imagePath');
    }
    const xArg = args?.['x'];
    const yArg = args?.['y'];
    const widthArg = args?.['width'];
    const heightArg = args?.['height'];
    const x: number = typeof xArg === 'number' ? xArg : NaN;
    const y: number = typeof yArg === 'number' ? yArg : NaN;
    const reqWidth: number = typeof widthArg === 'number' ? widthArg : NaN;
    const reqHeight: number = typeof heightArg === 'number' ? heightArg : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(reqWidth) || !Number.isFinite(reqHeight)
      || reqWidth <= 0 || reqHeight <= 0) {
      throw fail(999999, 'crop_image needs finite x/y/width/height');
    }
    const zoomArg = args?.['zoom'];
    const zoom: number = typeof zoomArg === 'number' && Number.isFinite(zoomArg)
      ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomArg)) : ZOOM_DEFAULT;
    let source: image.ImageSource | undefined = undefined;
    let pixelMap: image.PixelMap | undefined = undefined;
    let packer: image.ImagePacker | undefined = undefined;
    try {
      const file = fs.openSync(imagePath, fs.OpenMode.READ_ONLY);
      let sourceWidth: number = 0;
      let sourceHeight: number = 0;
      try {
        source = image.createImageSource(file.fd);
        if (source === undefined) {
          throw fail(999999, 'crop_image: createImageSource returned undefined');
        }
        pixelMap = await source.createPixelMap({
          editable: true,
          desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
        });
        const info = await pixelMap.getImageInfo();
        sourceWidth = info.size.width;
        sourceHeight = info.size.height;
      } finally {
        try {
          fs.closeSync(file);
        } catch (_e) {
          /* ignore */
        }
      }
      if (pixelMap === undefined) {
        throw fail(999999, 'crop_image: pixelMap unavailable');
      }
      if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
        throw fail(999999, 'crop_image: source image has no pixels');
      }
      const rx: number = Math.min(sourceWidth - 1, Math.max(0, Math.round(x)));
      const ry: number = Math.min(sourceHeight - 1, Math.max(0, Math.round(y)));
      const rw: number = Math.min(sourceWidth - rx, Math.max(1, Math.round(reqWidth)));
      const rh: number = Math.min(sourceHeight - ry, Math.max(1, Math.round(reqHeight)));
      const region: image.Region = { x: rx, y: ry, size: { width: rw, height: rh } };
      pixelMap.cropSync(region);
      const maxScaleX: number = ZOOM_MAX_SIDE / rw;
      const maxScaleY: number = ZOOM_MAX_SIDE / rh;
      let scale: number = Math.min(zoom, maxScaleX, maxScaleY);
      if (!(scale > 0.05)) {
        scale = 0.05;
      }
      if (Math.abs(scale - 1) > 0.001) {
        await pixelMap.scale(scale, scale);
      }
      const outInfo = await pixelMap.getImageInfo();
      const outWidth: number = outInfo.size.width;
      const outHeight: number = outInfo.size.height;
      packer = image.createImagePacker();
      const packOption: image.PackingOption = { format: 'image/jpeg', quality: ZOOM_JPEG_QUALITY };
      const buffer: ArrayBuffer = await packer.packToData(pixelMap, packOption);
      const shotsDir = `${this.bridgeDir}/${SHOTS_DIR_NAME}`;
      try {
        fs.mkdirSync(shotsDir, true);
      } catch (err) {
        // 目录已存在属预期
      }
      const outPath = `${shotsDir}/zoom-${Date.now()}.jpeg`;
      const outFile = fs.openSync(outPath, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(outFile.fd, buffer);
      } finally {
        fs.closeSync(outFile);
      }
      const result: CropImageResult = {
        path: outPath,
        bytes: buffer.byteLength,
        width: outWidth,
        height: outHeight,
        source_width: sourceWidth,
        source_height: sourceHeight,
        crop_x: rx,
        crop_y: ry,
        crop_width: rw,
        crop_height: rh,
        scale: Math.round((outWidth / rw) * 1000) / 1000,
        mime_type: 'image/jpeg',
      };
      return result;
    } catch (err) {
      const be = err as BusinessError<void>;
      hilog.warn(0x0000, TAG, 'crop_image failed: %{public}s', JSON.stringify(err));
      if (err instanceof ControlError) {
        throw err;
      }
      throw fail(be.code ?? 1001400002, `crop_image failed: ${be.message ?? JSON.stringify(err)}`);
    } finally {
      if (packer !== undefined) {
        try {
          await packer.release();
        } catch (_e) {
          /* ignore */
        }
      }
      if (pixelMap !== undefined) {
        try {
          await pixelMap.release();
        } catch (_e) {
          /* ignore */
        }
      }
      if (source !== undefined) {
        try {
          await source.release();
        } catch (_e) {
          /* ignore */
        }
      }
    }
  }

  // manual_settings 权限（电脑控制/录屏）在本运行时无法用 requestPermissionOnSetting 打开
  // （恒 12100014，真机实证），与全盘访问同一范式：跳应用信息设置页，用户手动开启。
  openAppSettingsPage(reason: string): void {
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      return;
    }
    hilog.info(0x0000, TAG, 'opening app settings for: %{public}s', reason);
    (ctx as common.UIAbilityContext).startAbility({
      bundleName: 'com.huawei.hmos.settings',
      abilityName: 'com.huawei.hmos.settings.MainAbility',
      uri: 'application_info_entry',
      // 包名取运行时 applicationInfo.name（即 app.json5 的 bundleName），不写死字面量。
      parameters: { pushParams: ctx.applicationInfo.name },
    }).catch((err: BusinessError<void>): void => {
      hilog.error(0x0000, TAG, 'jump to app settings failed: %{public}s', JSON.stringify(err));
    });
  }

  private openScreenCaptureSetting(): void {
    this.openAppSettingsPage('screen capture (user_grant denied)');
  }

  // ————————————————————————— op 解释器 —————————————————————————

  private async ensureControllers(): Promise<void> {
    if (this.mouse !== undefined && this.keyboard !== undefined) {
      return;
    }
    if (!this.status.apiAvailable) {
      throw fail(801, 'inputEventClient is unavailable on this device');
    }
    try {
      this.mouse = this.mouse ?? await inputEventClient.createMouseController();
      this.keyboard = this.keyboard ?? await inputEventClient.createKeyboardController();
      if (this.status.permission !== 'granted') {
        this.status.permission = 'granted';
        this.flushStatus();
      }
    } catch (err) {
      const be = err as BusinessError<void>;
      if (be.code === 201) {
        // 注入被拒说明用户尚未在设置页开启：刷新状态，回流交给常驻权限轮询。
        this.status.permission = 'needs-grant';
        this.flushStatus();
      }
      throw err as Error;
    }
  }

  private async runOp(op: ControlOp, displayId: number): Promise<void> {
    switch (op.op) {
      case 'move': {
        await this.ensureControllers();
        const x = op.x ?? 0;
        const y = op.y ?? 0;
        await this.mouse!.moveTo(displayId, x, y);
        break;
      }
      case 'button_down':
        await this.ensureControllers();
        await this.mouse!.pressButton(buttonOf(op.button ?? 0));
        break;
      case 'button_up':
        await this.ensureControllers();
        await this.mouse!.releaseButton(buttonOf(op.button ?? 0));
        break;
      case 'wheel': {
        await this.ensureControllers();
        const axis = axisOf(op.axis ?? 'vertical');
        await this.mouse!.beginAxis(axis, 0);
        await this.mouse!.updateAxis(axis, op.value ?? 0);
        await this.mouse!.endAxis(axis);
        break;
      }
      case 'key_down':
        await this.ensureControllers();
        await this.keyboard!.pressKey(this.keyCodeOf(op.key) as KeyCode);
        break;
      case 'key_up':
        await this.ensureControllers();
        await this.keyboard!.releaseKey(this.keyCodeOf(op.key) as KeyCode);
        break;
      case 'paste': {
        await this.ensureControllers();
        // 剪贴板写入必须先于组合键落地；op 串行保证了这一点（impl-06 D4）。
        const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, op.text ?? '');
        await pasteboard.getSystemPasteboard().setData(data);
        // 回读校验：setData 静默失败时 ctrl+v 会毫无反应（真机排查，impl-06 实施记录）。
        try {
          const check = await pasteboard.getSystemPasteboard().getData();
          hilog.debug(0x0000, TAG, 'paste clipboard chars: %{public}d',
            (check.getPrimaryText() ?? '').length);
        } catch (readErr) {
          hilog.warn(0x0000, TAG, 'paste clipboard read-back failed: %{public}s',
            JSON.stringify(readErr));
        }
        // 优先用系统 PASTE 键（KEYCODE_PASTE）：Ctrl+V 在部分 IME/输入框会被吞掉
        // （impl-06 实施记录）。PASTE 键不可用时再退回 Ctrl+V。
        try {
          await this.keyboard!.pressKey(KeyCode.KEYCODE_PASTE);
          await this.keyboard!.releaseKey(KeyCode.KEYCODE_PASTE);
        } catch (pasteErr) {
          hilog.warn(0x0000, TAG, 'KEYCODE_PASTE failed, fallback ctrl+v: %{public}s',
            JSON.stringify(pasteErr));
          await this.keyboard!.pressKey(KeyCode.KEYCODE_CTRL_LEFT);
          await this.keyboard!.pressKey(KeyCode.KEYCODE_V);
          await this.keyboard!.releaseKey(KeyCode.KEYCODE_V);
          await this.keyboard!.releaseKey(KeyCode.KEYCODE_CTRL_LEFT);
        }
        break;
      }
      case 'sleep':
        await sleep(Math.min(op.ms ?? 0, 10_000));
        break;
      case 'reset':
        break;
      default:
        throw fail(999999, `unknown op: ${op.op ?? '(none)'}`);
    }
  }

  private keyCodeOf(name: string | undefined): number {
    const code = name === undefined ? undefined : KEY_TABLE[name];
    if (code === undefined) {
      throw fail(999999, `unknown key: ${name ?? '(none)'}`);
    }
    return code;
  }

  // ————————————————————————— 状态与工具 —————————————————————————

  private probeApiAvailable(): boolean {
    try {
      return canIUse('SystemCapability.MultimodalInput.Input.InputSimulator');
    } catch (err) {
      return false;
    }
  }

  // 常驻权限 tick：①消费设置页落下的「去开启」请求文件（impl-04 同款通道）；
  // ②复查授权态、值变化才重写 status.json（PC 上 onForeground 不可靠，impl-04 实证，
  // 用户自行去系统设置开启也能回流）。1s 对 checkAccessTokenSync 是本地廉价调用。
  private startPermissionPoll(): void {
    if (this.permissionTimer !== -1) {
      return;
    }
    this.permissionTimer = setInterval((): void => {
      this.consumePermissionRequest();
      this.refreshPermissionState();
    }, PERMISSION_POLL_INTERVAL_MS);
  }

  private consumePermissionRequest(): void {
    const reqPath = `${this.bridgeDir}/${PERMISSION_REQUEST_FILENAME}`;
    const claimPath = `${reqPath}.${Date.now()}.${Math.floor(Math.random() * 1000000)}.claim`;
    let requested: string = '';
    try {
      if (!fs.accessSync(reqPath)) {
        return;
      }
      // 原子抢占：主进程 CuaLauncher 也在轮询 permission.request，只有 rename 成功的一方处理。
      fs.renameSync(reqPath, claimPath);
      try {
        const raw = fs.readTextSync(claimPath);
        const parsed = JSON.parse(raw) as PermissionRequestFile;
        const kind = parsed.permission;
        if (typeof kind === 'string') {
          requested = kind;
        }
      } catch (parseErr) {
        // 旧请求文件没有 permission 字段：按自动分流处理。
      }
    } catch (err) {
      // 文件不存在或已被主进程抢先处理：本拍跳过。
      return;
    }
    try {
      fs.unlinkSync(claimPath);
    } catch (err) {
      // 抢占文件清理失败不影响下一步。
    }
    const context = this.contextForPermission;
    if (context !== undefined) {
      this.openPermissionPanel(context, requested);
    }
  }

  // CONTROL_DEVICE 的 grantMode 是 manual_settings（PermissionDefinitions.json，真机实证
  // requestPermissionsFromUser 秒拒）：弹窗类 API 一律不可用——
  //   · requestPermissionOnSetting 只接受 user_grant 且被撤销的权限，传 manual_settings 必报
  //     12100014（SDK @ohos.abilityAccessCtrl.d.ts，since 21）；
  //   · manual_settings 的正确入口是 openPermissionOnSetting(context, permission)（since 22），
  //     直接打开该权限的系统设置页。
  // 老设备/未实现该 API 时回退到应用信息页（用户仍可手动开）。
  private openPermissionPanel(context: common.Context, requested?: string): void {
    // 「去开启」要落到真正缺的那一项：截屏（user_grant）没有专用设置页，
    // 且 PC 上 requestPermissionsFromUser 秒拒；应用信息页同时提供「截屏」「辅助操作」开关
    // （真机实证 2026-11-16，impl-06）。只缺辅助操作时才走它的专用设置页。
    // probePermissions 返回的是「已授予」；缺截屏时应用信息页才有开关。
    const granted = this.probePermissions();
    hilog.info(0x0000, TAG,
      'permission panel: control=%{public}s capture=%{public}s requested=%{public}s',
      `${granted.controlDevice}`, `${granted.screenCapture}`, requested ?? '');
    // 面板上点名哪一项就跳哪一项；旧请求（无 requested）继续按缺失项自动分流。
    if (requested === 'fullDisk') {
      this.openFullDiskPermissionSetting(context);
      return;
    }
    if (requested === 'screen') {
      this.openAppSettingsPage('screen capture permission');
      return;
    }
    if (requested === 'control') {
      this.openControlPermissionSetting(context);
      return;
    }
    if (!granted.screenCapture) {
      this.openAppSettingsPage('screen capture permission');
      return;
    }
    this.openControlPermissionSetting(context);
  }

  // 全盘文件（manual_settings，入口 HAP 已声明）：优先专用设置页，失败回退应用信息页。
  private openFullDiskPermissionSetting(context: common.Context): void {
    const atManager = abilityAccessCtrl.createAtManager();
    const fallback = (reason: string): void => {
      hilog.warn(0x0000, TAG, 'openPermissionOnSetting(fullDisk) unavailable: %{public}s', reason);
      this.openAppSettingsPage('full disk permission (manual_settings)');
    };
    try {
      atManager.openPermissionOnSetting(context, ACCESS_USER_FULL_DISK_PERMISSION)
        .then((result: abilityAccessCtrl.SelectedResult): void => {
          hilog.info(0x0000, TAG, 'openPermissionOnSetting(fullDisk) resolved: %{public}s',
            JSON.stringify(result));
        })
        .catch((err: BusinessError): void => {
          fallback(`code=${err.code}`);
        });
    } catch (err) {
      fallback(JSON.stringify(err));
    }
  }

  // 辅助操作（CONTROL_DEVICE，manual_settings）：优先专用设置页，失败回退应用信息页。
  private openControlPermissionSetting(context: common.Context): void {
    const atManager = abilityAccessCtrl.createAtManager();
    const fallback = (reason: string): void => {
      hilog.warn(0x0000, TAG, 'openPermissionOnSetting unavailable: %{public}s', reason);
      this.openAppSettingsPage('computer control (manual_settings)');
    };
    try {
      atManager.openPermissionOnSetting(context, CONTROL_DEVICE_PERMISSION)
        .then((result: abilityAccessCtrl.SelectedResult): void => {
          hilog.info(0x0000, TAG, 'openPermissionOnSetting resolved: %{public}s',
            JSON.stringify(result));
          this.refreshPermissionState();
        })
        .catch((err: BusinessError): void => {
          fallback(`code=${err.code}`);
        });
    } catch (err) {
      fallback(JSON.stringify(err));
    }
  }

  // 授权到位后预热控制器：既提前暴露 201/801，也让首个命令少一次冷启动。
  private warmUpControllers(): void {
    this.ensureControllers()
      .then(() => hilog.info(0x0000, TAG, 'controllers warmed up'))
      .catch((err: BusinessError) => hilog.warn(0x0000, TAG,
        'controller warm-up failed: %{public}d', err.code ?? -1));
  }

  private refreshPermissionState(): void {
    const next = this.probePermissions();
    const previous = this.status.permissions;
    const unchanged = previous !== undefined &&
      previous.controlDevice === next.controlDevice &&
      previous.screenCapture === next.screenCapture &&
      previous.allowUseBm === next.allowUseBm &&
      previous.localDebugOtherApps === next.localDebugOtherApps;
    if (unchanged) {
      return;
    }
    const allGranted = this.allPermissionsGranted(next);
    this.status.permissions = next;
    this.status.permission = allGranted ? 'granted' : 'needs-grant';
    this.flushStatus();
    hilog.info(0x0000, TAG,
      'permissions refreshed: control=%{public}s capture=%{public}s',
      `${next.controlDevice}`, `${next.screenCapture}`);
    if (allGranted) {
      this.warmUpControllers();
    }
  }

  // 屏幕捕获权限（user_grant，normal 级）状态检查：只记录，不主动弹窗。
  // 真机实证：PC 上 requestPermissionsFromUser 会秒拒（-1），有效路径是 201 时打开系统设置
  // （见 captureScreen 的 201 分支）。这里保留检查以便启动日志能看出权限状态。
  checkScreenCapturePermission(): void {
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      return;
    }
    try {
      const info = bundleManager.getBundleInfoForSelfSync(
        bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION);
      const granted = abilityAccessCtrl.createAtManager().checkAccessTokenSync(
        info.appInfo.accessTokenId, SCREEN_CAPTURE_PERMISSION);
      hilog.info(0x0000, TAG, 'screen capture permission: %{public}s',
        granted === 0 ? 'granted' : 'needs-grant (will open setting on first capture)');
    } catch (err) {
      hilog.error(0x0000, TAG, 'screen capture permission probe failed: %{public}s', JSON.stringify(err));
    }
  }

  // 一次读取两个权限（辅助操作 / 截屏），供聚合门禁与 UI 提示共用。
  // 任何一次查询失败都按未授予处理（fail-closed），避免门禁被异常状态绕过。
  private allPermissionsGranted(permissions: ControlPermissions): boolean {
    return permissions.controlDevice && permissions.screenCapture;
  }

  private probePermissions(): ControlPermissions {
    const denied: ControlPermissions = {
      controlDevice: false, screenCapture: false, allowUseBm: false, localDebugOtherApps: false,
    };
    const ctx = this.contextForPermission;
    if (ctx === undefined) {
      return denied;
    }
    try {
      if (this.accessTokenId < 0) {
        const info = bundleManager.getBundleInfoForSelfSync(
          bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION);
        this.accessTokenId = info.appInfo.accessTokenId;
      }
      const atManager = abilityAccessCtrl.createAtManager();
      const tokenId = this.accessTokenId;
      return {
        controlDevice: atManager.checkAccessTokenSync(tokenId, CONTROL_DEVICE_PERMISSION) === 0,
        screenCapture: atManager.checkAccessTokenSync(tokenId, SCREEN_CAPTURE_PERMISSION) === 0,
        allowUseBm: atManager.checkAccessTokenSync(tokenId, ALLOW_USE_BM_PERMISSION) === 0,
        localDebugOtherApps: atManager.checkAccessTokenSync(tokenId, LOCAL_DEBUG_OTHER_APPS_PERMISSION) === 0,
      };
    } catch (err) {
      hilog.warn(0x0000, TAG, 'probe permissions failed: %{public}s', JSON.stringify(err));
      return denied;
    }
  }

  // init 后保存的 context 引用，供运行期权限复查使用。
  private contextForPermission: common.Context | undefined = undefined;
  // 帧流录制会话（同一时刻只允许一个）。
  private recordSession: RecordSession | undefined = undefined;
  // 截屏授权弹窗每进程只请求一次。
  private capturePermissionRequested: boolean = false;

  private setContext(context: common.Context): void {
    this.contextForPermission = context;
  }

  private flushStatus(): void {
    this.status.updatedAt = Date.now();
    this.writeText(`${this.bridgeDir}/${STATUS_FILENAME}`, `${JSON.stringify(this.status)}\n`);
  }

  private errorCodeOf(err: Error): string {
    const code: number | undefined =
      err instanceof ControlError ? err.errorCode : (err as BusinessError<void>).code;
    if (code === 201) {
      return 'not_authorized';
    }
    if (code === 801) {
      return 'unavailable';
    }
    if (code === 999999) {
      return 'invalid_request';
    }
    return 'helper_unavailable';
  }

  private writeAck(id: string, ok: boolean, dataOrError: Object): void {
    let text: string;
    if (ok) {
      const ack: BridgeAckOk = { id, ok, data: dataOrError };
      text = `${JSON.stringify(ack)}\n`;
    } else {
      const detail = dataOrError as BridgeAckError;
      const ack: BridgeAckErr = { id, ok, error: detail };
      text = `${JSON.stringify(ack)}\n`;
    }
    this.writeText(`${this.bridgeDir}/${ACK_PREFIX}${id}.json`, text);
  }

  // @ohos.file.fs 无 writeTextSync（读有 readTextSync，写必须 fd，impl-04 先例）。
  private writeText(path: string, text: string): void {
    const file = fs.openSync(path, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(file.fd, text);
    } finally {
      fs.closeSync(file);
    }
  }

  private unlinkQuietly(path: string): void {
    try {
      fs.unlinkSync(path);
    } catch (err) {
      // 已被并发轮次删除属预期，不当作命令失败。
    }
  }

  // 截屏/录制产物只留近期：24h TTL + 最多 200 张截图（失败不影响启动）。
  private pruneArtifacts(): void {
    try {
      const shotsDir = `${this.bridgeDir}/${SHOTS_DIR_NAME}`;
      if (fs.accessSync(shotsDir)) {
        const names = fs.listFileSync(shotsDir).filter((name: string): boolean => name.endsWith('.jpeg'));
        const now = Date.now();
        const ttlMs = 24 * 60 * 60 * 1000;
        for (const name of names) {
          const full = `${shotsDir}/${name}`;
          try {
            const stat = fs.statSync(full);
            if (now - stat.mtime * 1000 > ttlMs) {
              fs.unlinkSync(full);
            }
          } catch (statErr) {
            // 单个产物清理失败不阻塞
          }
        }
        const remaining = fs.listFileSync(shotsDir)
          .filter((name: string): boolean => name.endsWith('.jpeg')).sort();
        if (remaining.length > 200) {
          for (const stale of remaining.slice(0, remaining.length - 200)) {
            this.unlinkQuietly(`${shotsDir}/${stale}`);
          }
        }
      }
    } catch (err) {
      // 目录不存在或权限异常：跳过清理
    }
  }

  private cleanStaleBridgeFiles(): void {
    try {
      for (const name of fs.listFileSync(this.bridgeDir)) {
        // permission.request 不在这里清：主进程 CuaLauncher 启动时已清理遗留请求，
        // 而运行中 host 刚写下的请求不能被 :cua 启动清理误删。
        if (name.startsWith(CMD_PREFIX) || name.startsWith(ACK_PREFIX)) {
          fs.unlinkSync(`${this.bridgeDir}/${name}`);
        }
      }
    } catch (err) {
      // 首次启动目录为空属预期。
    }
  }
}