/**
 * R28-1：工作台级「设置面共享/保活池」状态机与跨组件握手协议。
 *
 * 【为什么放在工作台】设置面板是 bindSheet 的 ComponentContent；关闭设置时旧实现立刻
 * `disposeOverlayContent`，连同 SettingsPane 里的常驻设置原版面 C（整份 DSH WebUI ArkWeb）
 * 一起销毁，下次再开又要重新 attach + loadUrl（真机 ~7s 冷启）。关闭后短时间内用户常常
 * 又点回设置看插件分区，因此把这份 ComponentContent 的所有权交给 DesktopWorkspace 的保活池：
 *   · 关闭设置（settingsDismissed）不立即销毁，满足全部闸门时「停放」（隐藏停表、不销毁暖实例）；
 *   · 30–60s 窗口内再次打开设置且目标仍是同一宿主 / owner / 插件代次：直接复挂同一份 content，
 *     不新建 ComponentContent、不重建 IndexContent / C（attach / loadUrl = 0）；
 *   · 超时 / 页面后台 / 换宿主 / owner 变化 / 插件启停升级 / 进入零第三方 / 内存压力 / 宿主失配 /
 *     跳去 Web 设置 → 立即释放并 dispose，无僵尸 WebView / 定时器 / 回调。
 *
 * 【与 SettingsPane 的握手】SettingsPane 在 bindSheet 内容树里，无法新增 Props（IndexContent /
 * DesktopSettingsSurface 不在本轮改动范围）。沿用本仓 AppStorage 镜像范式（dshPluginCompatible 等）：
 *   · `dshSettingsSurfacePoolParked`   = `<windowOwner>|1` 停放 / `<windowOwner>|0` 恢复；
 *   · `dshSettingsSurfacePoolCommand`  = `<windowOwner>|<serial>|<section>` 复用重开时驱动分区选择。
 * 两者都带窗口名归属 token，多窗口互不串扰；旧宿主 / 未登记 / 归属不符的信号一律忽略。
 *
 * 【不做的事】不用 enabled 假属性 / Visibility 冻结隐藏 ArkWeb（会冻结文档加载与脚本，R24 F1）；
 * 零第三方（真实清单 `pluginCompatible=false`）不预热、不保活；停放只停表（轮询 / 补拍定时器），
 * 不销毁暖实例。
 */

import { ComponentContent } from '@kit.ArkUI';
import { AbilityConstant, common, Configuration, EnvironmentCallback } from '@kit.AbilityKit';
import type { DesktopSettingsSurfaceParams } from './DesktopSettingsSurface';

/** 关闭设置后的默认保活窗口（毫秒）：30–60s 档位取中值 45s。 */
export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;
/** 保活窗口可配置上下界（毫秒）：过短无复用价值，过长违背短时保活与内存约束。 */
export const SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS: number = 5000;
export const SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS: number = 120000;
/** AppStorage 信号键。 */
export const SETTINGS_SURFACE_POOL_PARKED_KEY: string = 'dshSettingsSurfacePoolParked';
export const SETTINGS_SURFACE_POOL_COMMAND_KEY: string = 'dshSettingsSurfacePoolCommand';
/**
 * R39-2：设置 overlay 透明预热 / 停放期信号键（与停放信号同口径 `<windowOwner>|1` 休眠 / `<windowOwner>|0` 恢复）。
 * 透明态期间 SettingsPane 据此停域槽轮询并给整棵面板加祖先焦点 / 命中隔离；可见 open/closing 与 bindSheet 恒为 0。
 */
export const SETTINGS_OVERLAY_DORMANT_KEY: string = 'dshSettingsOverlayDormant';
/** R39-2：真实清单确认存在第三方兼容插件（预热硬门禁）；legacy fail-open 只放行 UI，不置真。 */
export const PLUGIN_COMPATIBLE_CONFIRMED_KEY: string = 'dshPluginCompatibleConfirmed';
/** 可选的 AppStorage 数值覆盖键（毫秒）；缺省 / 非法时回落 SETTINGS_SURFACE_POOL_KEEPALIVE_MS。 */
export const SETTINGS_SURFACE_POOL_TIMEOUT_KEY: string = 'dshSettingsSurfacePoolKeepaliveMs';

/**
 * R37-1：设置面板「可见态」页面树 overlay 承载开关（R32-3 E1/E2；R38-1 起默认启用）。
 *
 * true ：打开设置时优先走工作台 Stack 上的页面树 overlay（同一份 buildDesktopSettingsSurface /
 *        方案 B 单 C）；R38-1 起配合 DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED 支持 opacity(0)
 *        空闲预热与关闭后原位透明停放 45s（保持挂载 / 布局，不用 Visibility.None / Hidden /
 *        enabled(false)），打开失败 / 状态不满足时安全回退既有 bindSheet。
 * false：完全走既有 bindSheet 路径（R28-1 关闭→45s 重开保活语义不变）。
 *
 * 【默认值说明】R37 真机已验证可见态页面树 overlay 不透明实底 / 焦点 / DevEco Code 正常，
 * R38-1 默认开启 overlay + opacity(0) 预热（lead 真机验收）；若真机失败，把本常量改 false
 * 即一行回退到既有 bindSheet + R28-1 45s 暖池（R36 行为）；运行期 overlay 状态不满足 /
 * 打开异常仍自动回退 bindSheet 且不产生双 C。
 */
export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED: boolean = false;
/**
 * R38-1：页面树 overlay opacity(0) 空闲预热 + 关闭后原位透明停放开关（R32-3 第二步 E2）。
 *
 * true ：工作台就绪 / 可见且真实第三方兼容清单为真时，空闲 `SETTINGS_OVERLAY_PREWARM_DELAY_MS`
 *        后把 R37 同一 overlay 以 opacity(0)（保持布局 / 挂载，不可命中 / 不可聚焦 / 不读屏、
 *        非模态隔离）预挂到工作台；SettingsPane 内 R26-1 900ms 预热启动加载同一份 C。首开复用
 *        同一 overlay / 同一 C（不新建整页）；关闭后原位透明停放 `SETTINGS_SURFACE_POOL_KEEPALIVE_MS`
 *        （45s，等效 R28 暖池）再卸载；零第三方不挂 / 不预热。
 * false：退回 R37 仅可见态 overlay（打开才挂 / 关闭即卸载，无预热）。
 */
export const DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED: boolean = false;
/** R38-1：工作台就绪 / 可见且有真实第三方兼容插件后的空闲预热延迟（毫秒）。 */
export const SETTINGS_OVERLAY_PREWARM_DELAY_MS: number = 1200;
/**
 * R40-1：真实清单已确认（confirmed）后的快速预热延迟（毫秒）。
 * 确认前不排队（R39-2 硬门禁）；确认到达后短延时挂载，不再叠加完整 1.2s 空闲等待。
 */
export const SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS: number = 80;
/** R37-1：页面树可见态 overlay 打开 / 关闭动画时长（毫秒），与 R30 诊断一致。 */
export const SETTINGS_OVERLAY_MOTION_MS: number = 200;
/** R37-1：关闭动画结束到卸载 overlay 的收口余量（毫秒），保证淡出完成后才卸载整棵子树。 */
export const SETTINGS_OVERLAY_CLOSE_SETTLE_MS: number = 80;

export type DesktopSettingsSurfacePoolState = 'idle' | 'opening' | 'open' | 'parking' | 'parked';

export type DesktopSettingsSurfacePoolReleaseReason = 'timeout' | 'background' | 'host-change' | 'owner-change' |
  'plugin-change' | 'zero-thirdparty' | 'memory-pressure' | 'reopen-failed' | 'destroy' | 'replaced' |
  'not-eligible' | 'web-intent';

/** 是否把关闭后的设置面交给工作台保活池的纯判据（全部条件都满足才保活）。 */
export interface DesktopSettingsSurfacePoolKeepInput {
  compatibleClientPlugins: boolean;
  pageActive: boolean;
  pageVisible: boolean;
  hostUrl: string;
  pooledHostUrl: string;
  ownerEpoch: number;
  pooledOwnerEpoch: number;
  pluginRevision: number;
  pooledPluginRevision: number;
  sharedProbeReported: boolean;
  sharedProbeFallback: boolean;
  leavingToWeb: boolean;
  poolReadyToPark: boolean;
}

/**
 * 关闭设置后能否保活：零第三方 / 后台 / 换宿主 / owner 或插件代次变化 / C 未回报过 / 已掉落 /
 * 跳去 Web 设置 / 池已被释放 —— 任一成立都不保活（照旧立即销毁）。
 */
export function shouldKeepDesktopSettingsSurfacePool(input: DesktopSettingsSurfacePoolKeepInput): boolean {
  if (!input.compatibleClientPlugins) { return false; }
  if (!input.pageActive || !input.pageVisible) { return false; }
  if (input.hostUrl.length === 0 || input.hostUrl !== input.pooledHostUrl) { return false; }
  if (input.ownerEpoch !== input.pooledOwnerEpoch) { return false; }
  if (input.pluginRevision !== input.pooledPluginRevision) { return false; }
  if (!input.sharedProbeReported || input.sharedProbeFallback) { return false; }
  if (input.leavingToWeb) { return false; }
  return input.poolReadyToPark;
}

/** 规整保活窗口：非法值回落默认，合法值夹在上下界内。 */
export function resolveSettingsSurfacePoolKeepAliveMs(override: number | undefined): number {
  if (override === undefined || typeof override !== 'number' || !isFinite(override)) {
    return SETTINGS_SURFACE_POOL_KEEPALIVE_MS;
  }
  const rounded: number = Math.floor(override);
  if (rounded < SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS) { return SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS; }
  if (rounded > SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS) { return SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS; }
  return rounded;
}

/** 窗口归属 token：与工作台 / SettingsPane 同一口径（窗口名，缺省 default）。 */
export function settingsSurfacePoolOwnerToken(windowName: string | undefined): string {
  return windowName !== undefined && windowName.length > 0 ? windowName : 'default';
}

export function encodeSettingsSurfacePoolParkedSignal(owner: string, parked: boolean): string {
  return owner + '|' + (parked ? '1' : '0');
}

export function settingsSurfacePoolParkedForOwner(signal: string, owner: string): boolean {
  return signal === encodeSettingsSurfacePoolParkedSignal(owner, true);
}

export function encodeSettingsSurfacePoolCommandSignal(owner: string, serial: number, section: string): string {
  return owner + '|' + serial.toString() + '|' + section;
}

export interface DesktopSettingsSurfacePoolCommand {
  owner: string;
  serial: number;
  section: string;
}

/** 解析分区选择命令：归属必须逐字匹配，serial 必须为正整数，分区 id 非空且有界。 */
export function parseSettingsSurfacePoolCommand(signal: string,
  owner: string): DesktopSettingsSurfacePoolCommand | undefined {
  const first: number = signal.indexOf('|');
  if (first <= 0) { return undefined; }
  if (signal.substring(0, first) !== owner) { return undefined; }
  const rest: string = signal.substring(first + 1);
  const second: number = rest.indexOf('|');
  if (second <= 0) { return undefined; }
  const serialText: string = rest.substring(0, second);
  const serial: number = Number(serialText);
  if (!Number.isInteger(serial) || serial <= 0) { return undefined; }
  const section: string = rest.substring(second + 1);
  if (section.length === 0 || section.length > 128 || section.indexOf('|') >= 0) { return undefined; }
  return { owner: owner, serial: serial, section: section };
}

export function publishSettingsSurfacePoolParked(signal: string): void {
  AppStorage.setOrCreate<string>(SETTINGS_SURFACE_POOL_PARKED_KEY, signal);
}

export function publishSettingsSurfacePoolCommand(signal: string): void {
  AppStorage.setOrCreate<string>(SETTINGS_SURFACE_POOL_COMMAND_KEY, signal);
}

/** R39-2：透明休眠信号编解码（窗口名归属，多窗口互不串扰）。 */
export function encodeSettingsOverlayDormantSignal(owner: string, dormant: boolean): string {
  return owner + '|' + (dormant ? '1' : '0');
}

export function settingsOverlayDormantForOwner(signal: string, owner: string): boolean {
  return signal === encodeSettingsOverlayDormantSignal(owner, true);
}

export function publishSettingsOverlayDormant(signal: string): void {
  AppStorage.setOrCreate<string>(SETTINGS_OVERLAY_DORMANT_KEY, signal);
}

/**
 * 工作台级保活池状态机（每个 DesktopWorkspace 一个实例）。
 *
 * 状态迁移：
 *   idle --beginOpen--> opening --markOpen--> open --markParking--> parking --park--> parked
 *   parked --takeForReuse--> opening（复挂同一份 content，attach / loadUrl = 0）
 *   parked --release--> idle（把 content 交还工作台 dispose）
 *   open / opening --release--> poisoned（本轮关闭不再停放；关闭时照旧销毁）
 * 任何状态 --release--> 清定时器并作废在飞超时回调（generation）。
 */
export class DesktopSettingsSurfacePool {
  private state: DesktopSettingsSurfacePoolState = 'idle';
  private parked?: ComponentContent<DesktopSettingsSurfaceParams>;
  private hostUrl: string = '';
  private ownerEpoch: number = -1;
  private pluginRevision: number = -1;
  private timer: number = -1;
  private timerGeneration: number = 0;
  /** 本轮打开期间是否已被释放 / 作废（被作废的一轮关闭时不得再停放）。 */
  private poisoned: boolean = false;

  reset(): void {
    this.clearTimer();
    this.timerGeneration++;
    this.parked = undefined;
    this.state = 'idle';
    this.hostUrl = '';
    this.ownerEpoch = -1;
    this.pluginRevision = -1;
    this.poisoned = false;
  }

  stateName(): DesktopSettingsSurfacePoolState {
    return this.state;
  }

  hostUrlValue(): string {
    return this.hostUrl;
  }

  ownerEpochValue(): number {
    return this.ownerEpoch;
  }

  pluginRevisionValue(): number {
    return this.pluginRevision;
  }

  isParked(): boolean {
    return this.state === 'parked' && this.parked !== undefined;
  }

  /** 开始一轮新的打开（新建 ComponentContent 前调用）。 */
  beginOpen(hostUrl: string, ownerEpoch: number, pluginRevision: number): void {
    this.clearTimer();
    this.timerGeneration++;
    this.parked = undefined;
    this.hostUrl = hostUrl;
    this.ownerEpoch = ownerEpoch;
    this.pluginRevision = pluginRevision;
    this.poisoned = false;
    this.state = 'opening';
  }

  markOpen(): void {
    if (this.state === 'opening') { this.state = 'open'; }
  }

  /** 关闭流程开始：把当前打开的实例标为「停放候选」。返回是否真的是候选。 */
  markParking(): boolean {
    if (this.state !== 'opening' && this.state !== 'open') { return false; }
    this.state = 'parking';
    return true;
  }

  /** 关闭失败（closeBindSheet 拒绝）：撤销停放候选，回到打开态（暖实例继续服务当前面板）。 */
  cancelParking(): void {
    if (this.state === 'parking') { this.state = 'open'; }
  }

  /** 打开失败（或复用实例失效）：清空本轮状态，不做保活。 */
  markFailed(): void {
    this.clearTimer();
    this.timerGeneration++;
    this.parked = undefined;
    this.state = 'idle';
    this.hostUrl = '';
    this.ownerEpoch = -1;
    this.pluginRevision = -1;
    this.poisoned = true;
  }

  /** 仅清状态（不返回 content；调用方已自行 dispose）。 */
  clear(): void {
    this.clearTimer();
    this.timerGeneration++;
    this.parked = undefined;
    this.state = 'idle';
    this.hostUrl = '';
    this.ownerEpoch = -1;
    this.pluginRevision = -1;
    this.poisoned = false;
  }

  /** 把关闭后的 content 放入保活池并开始超时计时；失败返回 false（调用方负责 dispose）。 */
  park(content: ComponentContent<DesktopSettingsSurfaceParams>, hostUrl: string, ownerEpoch: number,
    pluginRevision: number, keepAliveMs: number,
    onTimeout: (content: ComponentContent<DesktopSettingsSurfaceParams>) => void): boolean {
    if (this.state !== 'parking' || this.poisoned) { return false; }
    if (hostUrl.length === 0 || hostUrl !== this.hostUrl) { return false; }
    if (ownerEpoch !== this.ownerEpoch || pluginRevision !== this.pluginRevision) { return false; }
    this.clearTimer();
    this.timerGeneration++;
    const generation: number = this.timerGeneration;
    this.parked = content;
    this.state = 'parked';
    this.timer = setTimeout((): void => {
      this.timer = -1;
      if (generation !== this.timerGeneration || this.state !== 'parked') { return; }
      const expired: ComponentContent<DesktopSettingsSurfaceParams> | undefined = this.parked;
      this.parked = undefined;
      this.state = 'idle';
      this.hostUrl = '';
      this.ownerEpoch = -1;
      this.pluginRevision = -1;
      if (expired !== undefined) {
        try { onTimeout(expired); } catch (_) {}
      }
    }, resolveSettingsSurfacePoolKeepAliveMs(keepAliveMs));
    return true;
  }

  /** 复用判据：停放中 + 同一宿主 / owner / 插件代次 + 仍在工作台前台 + 真实清单确认有第三方兼容插件。 */
  canReuse(hostUrl: string, ownerEpoch: number, pluginRevision: number, compatibleClientPlugins: boolean,
    pageActive: boolean, pageVisible: boolean): boolean {
    if (this.state !== 'parked' || this.parked === undefined) { return false; }
    if (!compatibleClientPlugins || !pageActive || !pageVisible) { return false; }
    if (hostUrl.length === 0 || hostUrl !== this.hostUrl) { return false; }
    return ownerEpoch === this.ownerEpoch && pluginRevision === this.pluginRevision;
  }

  /** 取出停放中的暖实例（清定时器，状态进入 opening）。 */
  takeForReuse(): ComponentContent<DesktopSettingsSurfaceParams> | undefined {
    if (this.state !== 'parked' || this.parked === undefined) { return undefined; }
    this.clearTimer();
    this.timerGeneration++;
    const content: ComponentContent<DesktopSettingsSurfaceParams> = this.parked;
    this.parked = undefined;
    this.poisoned = false;
    this.state = 'opening';
    return content;
  }

  /**
   * 释放：停放中返回待 dispose 的暖实例；正在打开 / 打开中仅作废本轮（本轮关闭不再停放）；
   * 关闭收尾中则取消停放候选；其余空操作。任何路径都停掉定时器并作废迟到回调。
   */
  release(_reason: DesktopSettingsSurfacePoolReleaseReason): ComponentContent<DesktopSettingsSurfaceParams> | undefined {
    this.clearTimer();
    this.timerGeneration++;
    if (this.state === 'parked') {
      const content: ComponentContent<DesktopSettingsSurfaceParams> | undefined = this.parked;
      this.parked = undefined;
      this.state = 'idle';
      this.hostUrl = '';
      this.ownerEpoch = -1;
      this.pluginRevision = -1;
      this.poisoned = false;
      return content;
    }
    if (this.state === 'opening' || this.state === 'open') {
      this.poisoned = true;
      return undefined;
    }
    this.poisoned = true;
    if (this.state === 'parking') { this.state = 'idle'; }
    return undefined;
  }

  private clearTimer(): void {
    if (this.timer !== -1) {
      clearTimeout(this.timer);
      this.timer = -1;
    }
  }
}

/** 系统内存压力回调适配（低 / 严重档由监听方转成 release('memory-pressure')）。 */
class DesktopSettingsSurfacePoolMemoryCallback extends EnvironmentCallback {
  private readonly listener: (level: AbilityConstant.MemoryLevel) => void;

  constructor(listener: (level: AbilityConstant.MemoryLevel) => void) {
    super();
    this.listener = listener;
  }

  onConfigurationUpdated(_config: Configuration): void {
  }

  onMemoryLevel(level: AbilityConstant.MemoryLevel): void {
    try { this.listener(level); } catch (_) {}
  }
}

/** 注册应用级内存压力监听；返回回调 id（-1 = 不可用 / 失败）。 */
export function attachSettingsSurfacePoolMemoryGuard(context: common.UIAbilityContext | undefined,
  listener: (level: AbilityConstant.MemoryLevel) => void): number {
  if (context === undefined) { return -1; }
  try {
    const callback = new DesktopSettingsSurfacePoolMemoryCallback(listener);
    return context.getApplicationContext().on('environment', callback);
  } catch (_) {
    return -1;
  }
}

/** 注销内存压力监听（页面销毁时调用，避免回调悬空）。 */
export function detachSettingsSurfacePoolMemoryGuard(context: common.UIAbilityContext | undefined,
  callbackId: number): void {
  if (context === undefined || callbackId < 0) { return; }
  try {
    context.getApplicationContext().off('environment', callbackId).catch((): void => {});
  } catch (_) {}
}
