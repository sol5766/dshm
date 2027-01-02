/**
 * 闪控球（悬浮球）壳层服务（2026-12-07）。
 *
 * 数据源：宿主 `/dshm-floating/api/status`（由 hostcore/app/dshm-floating.cjs 提供，
 * 基于会话事件 turn/start · turn/end · approval/asked · approval/decided 统计）。
 * 本服务只做三件事：
 *   1. 轮询宿主状态：普通闪控球和用户主动开启的实时操控使用各自的开关；
 *   2. 内容变化时 updateFloatingBall（模板不可变）；
 *   3. 点击 → restoreMainWindow 回到 DSHM 主窗。
 *
 * 约束：
 *   · 闪控球是系统模板窗口 —— 只支持标题/内容文本，**没有拖入事件**；
 *   · 2in1 上 `create` 需要 API 26（低版本返回 801），这里全部 try/catch 降级；
 *   · 用户在系统层删除闪控球时，回写开关为关闭，避免被自动拉起。
 */
import { floatingBall, window } from '@kit.ArkUI';
import { common, Want, StartOptions } from '@kit.AbilityKit';
import { http } from '@kit.NetworkKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/floating';

/** 主应用是否在前台（AppStorage 键）：自绘悬浮球据此在应用内隐藏、切后台恢复。 */
export const FLOATING_MAIN_FOREGROUND_KEY: string = 'dshFloatingMainForeground';

/** 宿主 /dshm-floating/api/status 的响应。 */
export interface FloatingStatus {
  ok?: boolean;
  enabled?: boolean;
  realtime?: boolean;
  state?: string;
  running?: number;
  waiting?: number;
  title?: string;
  content?: string;
  deviceIntent?: string;
  deviceHint?: string;
  deviceRunning?: boolean;
  voiceTarget?: string;
  moveAside?: boolean;
  sessionTitle?: string;
  bgColor?: string;
  fgColor?: string;
  opacity?: number;
  privacy?: boolean;
  /** 实况窗面板开关（宿主 settings 持久化，默认关）。 */
  liveViewEnabled?: boolean;
  /** 最早运行中任务的起点毫秒时间戳（实况窗计时胶囊用；空闲为 0）。 */
  runningSince?: number;
  /** 当前实况窗活动会话 id / 当前任务开始时间。 */
  activeSessionId?: string;
  taskStartedAt?: number;
  /** 当前步骤 / 正在执行的工具名（壳层负责映射成中文动作）。 */
  step?: number;
  toolName?: string;
  /** 当前任务清单进度（todo/write 的真实完成项 / 总数）。 */
  todoTitle?: string;
  todoDone?: number;
  todoTotal?: number;
  /** 待授权详情（phase=waiting 时由 approval/asked 聚合）。 */
  approvalPending?: boolean;
  approvalTool?: string;
  approvalReason?: string;
  approvalSince?: number;
  /** 阶段进度（done=100；有 todo 时用完成占比；否则为阶段值）。 */
  progress?: number;
  /** 最近完成任务耗时毫秒。 */
  durationMs?: number;
  /** 完成帧是否失败（宿主 lastDone.failed）。 */
  failed?: boolean;
}

/**
 * 拉取宿主任务状态：端点字面量只保留这一处。失败/非 200/空响应一律返回 null（调用方静默跳过本轮）。
 */
export async function fetchFloatingStatus(origin: string, withVoice: boolean = false): Promise<FloatingStatus | null> {
  if (origin.length === 0) return null;
  const request = http.createHttp();
  try {
    const headers: Record<string, string> = {};
    if (withVoice && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
      headers['x-dshm-token'] = AppStorage.get<string>('dshLastHostToken') ?? '';
    }
    const response = await request.request(origin + '/dshm-floating/api/status', {
      method: http.RequestMethod.GET,
      header: headers,
      usingCache: false,
      expectDataType: http.HttpDataType.STRING,
      connectTimeout: 2000,
      readTimeout: 2000,
    });
    if (response.responseCode !== 200) return null;
    const text: string = String(response.result ?? '');
    if (text.length === 0) return null;
    return JSON.parse(text) as FloatingStatus;
  } catch (e) {
    return null;
  } finally {
    request.destroy();
  }
}

export class FloatingBallService {
  private static controller: floatingBall.FloatingBallController | undefined = undefined;
  private static started: boolean = false;
  private static ticking: boolean = false;
  private static timer: number = -1;
  private static ctx: common.UIAbilityContext | undefined = undefined;
  private static origin: string = '';
  private static bundleName: string = '';
  private static moduleName: string = '';
  private static lastTitle: string = '';
  private static lastContent: string = '';
  private static lastBg: string = '';
  private static lastFg: string = '';
  /** 系统是否接受带 alpha 的背景色（不接受时回退不透明，避免反复失败）。 */
  private static alphaOk: boolean = true;
  private static lastPrivacy: boolean = false;
  private static privacyApplied: boolean = false;
  /** 本服务主动停止的时间：紧随其后的 STOPPED 事件不当作“用户删除”。 */
  private static lastSelfStopAt: number = 0;
  /** PC/平板应用自绘悬浮球 Ability 名（空 = 使用系统闪控球模板） */
  private static customAbilityName: string = '';
  private static customLaunchAt: number = 0;
  private static customTried: boolean = false;
  private static trackedWindow: window.Window | undefined = undefined;
  // 全屏平板由主界面接入语音，主界面前台显示卡片，后台由系统闪控球承接。
  private static inlineRefresh: ((status: FloatingStatus | null) => string) | undefined = undefined;
  private static inlineExit: (() => void) | undefined = undefined;
  private static inline: boolean = false;
  /** 本端支持实时操控浮球（平板/手机本机；entry/远程连接不启用）。 */
  private static realtimeCapable: boolean = false;
  /** 系统是否支持“应用内隐藏闪控球”（不支持时前台不预启动，避免与内嵌卡片双球）。 */
  private static hideInAppSupported: boolean = true;

  static setInlineHandler(refresh?: (status: FloatingStatus | null) => string, exit?: () => void): void {
    FloatingBallService.inlineRefresh = refresh;
    FloatingBallService.inlineExit = exit;
  }

  private static setInline(enabled: boolean, visible: boolean = false): void {
    // 切后台只隐藏卡片，保留同一组件的收音和心跳。
    if (AppStorage.get<boolean>('dshRealtimeCardVisible') !== visible) {
      AppStorage.setOrCreate<boolean>('dshRealtimeCardVisible', visible);
    }
    if (FloatingBallService.inline === enabled) return;
    FloatingBallService.inline = enabled;
    if (!enabled) {
      FloatingBallService.inlineRefresh?.(null);
      FloatingBallService.setInlineHandler();
    }
    AppStorage.setOrCreate<boolean>('dshRealtimeInline', enabled);
  }

  private static freeWindowMode(): boolean {
    // 只有带独立自绘 Ability 的平板/PC 才有自由窗口模式；手机走内嵌卡片 + 系统闪控球。
    if (FloatingBallService.customAbilityName.length === 0) return false;
    // 最大化、最小化和切后台会改变窗口状态，不能据此把电脑模式切回平板模式。
    try {
      const win = FloatingBallService.trackedWindow;
      if (win !== undefined && typeof win.isInFreeWindowMode === 'function') return win.isInFreeWindowMode();
    } catch (_e) { /* 窗口重建中，沿用已有模式 */ }
    if (FloatingBallService.inline) return false;
    return FloatingBallService.customTried || AppStorage.get<boolean>('dshPcMode') === true;
  }
  // 换边回调属于同进程的 Ability，不能交给 ArkUI 的响应式存储代理。
  private static moveBall: (() => void) | undefined = undefined;

  static setMoveHandler(move?: () => void): void {
    FloatingBallService.moveBall = move;
  }

  static moveAside(): void {
    FloatingBallService.moveBall?.();
  }

  // Ability 异步创建。等子窗准备好时，用户可能已切回全屏或退出实时操控。
  static claimCustomBall(): boolean {
    if (!FloatingBallService.customTried || FloatingBallService.inline || FloatingBallService.started ||
      FloatingBallService.timer < 0) return false;
    AppStorage.setOrCreate<boolean>('dshFloatingCustomAlive', true);
    return true;
  }

  // PC 模式切换应用时前一个窗口仍可处于前台。只在主窗有焦点时首次拉起子窗。
  private static focusChanged(event: window.WindowEventType): void {
    if (event === window.WindowEventType.WINDOW_ACTIVE) {
      AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
    } else if (event === window.WindowEventType.WINDOW_INACTIVE || event === window.WindowEventType.WINDOW_HIDDEN) {
      AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, false);
    }
  }

  private static watchFocus(win?: window.Window): void {
    if (FloatingBallService.trackedWindow === win) return;
    try {
      FloatingBallService.trackedWindow?.off('windowEvent', FloatingBallService.focusChanged);
      FloatingBallService.trackedWindow = win;
      win?.on('windowEvent', FloatingBallService.focusChanged);
    } catch (_e) { /* 旧版本仍走前后台事件 */ }
  }

  /**
   * 传入 UIAbilityContext 与宿主 launchUrl（形如 http://127.0.0.1:3120/?token=…）。
   * 移动端实时操控接入悬浮球：平板带自绘 Ability 时电脑模式拉起子窗，全屏/手机使用主界面内嵌卡片，
   * 后台由系统闪控球承接；普通悬浮球仍走原系统模板。
   */
  static startPolling(context: common.UIAbilityContext, launchUrl: string,
    customAbilityName: string = '', inlineRealtime: boolean = false): void {
    if (context === undefined || launchUrl.length === 0) return;
    const match: RegExpMatchArray | null = launchUrl.match(/^https?:\/\/[^/]+/);
    if (match === null) return;
    const capable: boolean = customAbilityName.length > 0 || inlineRealtime;
    if (FloatingBallService.origin !== match[0] || !capable) FloatingBallService.setInline(false);
    FloatingBallService.ctx = context;
    FloatingBallService.origin = match[0];
    FloatingBallService.bundleName = context.abilityInfo.bundleName;
    FloatingBallService.moduleName = context.abilityInfo.moduleName;
    FloatingBallService.customAbilityName = customAbilityName;
    FloatingBallService.realtimeCapable = capable;
    try {
      FloatingBallService.watchFocus(capable ? context.windowStage.getMainWindowSync() : undefined);
    } catch (_e) { /* 窗口重建中 */ }
    if (capable) {
      /* 首次启动未收到生命周期回调前按前台处理：避免应用内先弹出自绘球。 */
      if (AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY) === undefined) {
        AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
      }
    }
    if (FloatingBallService.timer >= 0) return;
    void FloatingBallService.tick();
    FloatingBallService.timer = setInterval((): void => { void FloatingBallService.tick(); },
      capable ? 700 : 3000);
  }

  static stopPolling(): void {
    FloatingBallService.setInline(false);
    FloatingBallService.watchFocus();
    FloatingBallService.realtimeCapable = false;
    if (FloatingBallService.timer >= 0) {
      clearInterval(FloatingBallService.timer);
      FloatingBallService.timer = -1;
    }
  }

  /** 主应用回前台。 */
  static noteMainForeground(): void {
    AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
    if (FloatingBallService.inline) void FloatingBallService.tick();
  }

  /** 主应用切后台。后台不能再启动独立 Ability，自绘窗必须预先创建。 */
  static noteMainBackground(): void {
    AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, false);
    if (FloatingBallService.inline) FloatingBallService.setInline(true, false);
    if (FloatingBallService.timer >= 0) {
      void FloatingBallService.tick(true);
    }
  }

  private static supported(): boolean {
    try {
      return floatingBall.isFloatingBallEnabled();
    } catch (e) {
      return false;
    }
  }

  private static async tick(force: boolean = false): Promise<void> {
    if (FloatingBallService.ticking) return;
    FloatingBallService.ticking = true;
    try {
      const origin = FloatingBallService.origin;
      const inline = FloatingBallService.inlineRefresh;
      const status: FloatingStatus | null = await fetchFloatingStatus(origin, inline !== undefined);
      if (FloatingBallService.timer < 0 || origin !== FloatingBallService.origin) return;
      if (status === null) {
        inline?.(null);
        return;
      }
      /*
       * 2026-12-07 修复：防截屏与闪控球能力**解耦**。此前先判 supported()（PC/旧系统
       * 不支持闪控球时直接 return），导致面板开启防截屏后永不生效。现在先应用隐私模式，
       * 再决定是否启停闪控球。
       */
      if (typeof status.privacy === 'boolean') await FloatingBallService.applyPrivacy(status.privacy);
      const realtime = FloatingBallService.realtimeCapable && status.realtime === true;
      const alive = AppStorage.get<boolean>('dshFloatingCustomAlive') === true;
      if (realtime && !FloatingBallService.freeWindowMode()) {
        FloatingBallService.customTried = false;
        FloatingBallService.customLaunchAt = 0;
        const foreground = AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY) === true;
        // 实时操控在应用内只显示卡片：系统支持“应用内隐藏”时保留系统球供后台展示；
        // 不支持该接口的旧系统则在前台收起，切后台再拉起。
        if (!FloatingBallService.inline || alive || (foreground && !FloatingBallService.hideInAppSupported)) {
          await FloatingBallService.syncOff();
        }
        FloatingBallService.setInline(true, foreground && !alive);
        // 首次挂载后再带令牌取状态。只有已挂载的语音界面才能续期、接收目标。
        if (!inline || inline !== FloatingBallService.inlineRefresh) return;
        status.title = status.deviceIntent || 'MOSS伴随';
        status.content = inline(status);
        if (alive) return;
        // 手机/全屏平板必须在前台先创建系统闪控球；切后台只更新文案，后台新建窗口会被系统拒绝。
        if (FloatingBallService.supported()) await FloatingBallService.syncOn(status);
        if (!FloatingBallService.started && !AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY)) {
          FloatingBallService.inlineExit?.();
        }
        return;
      }
      FloatingBallService.setInline(false);
      if (realtime) {
        await FloatingBallService.syncOff();
        if (!alive && !FloatingBallService.started && !FloatingBallService.customTried &&
          AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY)) {
          FloatingBallService.customTried = true;
          FloatingBallService.ensureCustomBall(force);
        }
        return;
      }
      FloatingBallService.customTried = false;
      FloatingBallService.customLaunchAt = 0;
      if (alive || !FloatingBallService.supported()) {
        await FloatingBallService.syncOff();
        return;
      }
      if (status.enabled === true) await FloatingBallService.syncOn(status);
      else await FloatingBallService.syncOff();
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '闪控球状态同步失败：%{public}s', (e as BusinessError).message ?? String(e));
    } finally {
      FloatingBallService.ticking = false;
    }
  }

  /** 会话防截屏（隐私模式）：对主窗生效；低版本/失败静默。 */
  private static async applyPrivacy(privacy: boolean): Promise<void> {
    if (FloatingBallService.privacyApplied && privacy === FloatingBallService.lastPrivacy) return;
    const ctx = FloatingBallService.ctx;
    if (ctx === undefined) return;
    try {
      /* 2026-12-07：必须作用在**主窗**上（悬浮球窗口会抢 getLastWindow 的 topmost）。 */
      let win: window.Window | undefined = undefined;
      try { win = ctx.windowStage.getMainWindowSync(); } catch (e) { win = undefined; }
      if (win === undefined) {
        win = await window.getLastWindow(ctx);
      }
      await win.setWindowPrivacyMode(privacy);
      FloatingBallService.lastPrivacy = privacy;
      FloatingBallService.privacyApplied = true;
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '设置防截屏失败：%{public}s', (e as BusinessError).message ?? String(e));
    }
  }

  /** 拉起应用自绘悬浮球 Ability（节流；force 用于切后台立即拉起）。 */
  private static ensureCustomBall(force: boolean = false): void {
    const ctx = FloatingBallService.ctx;
    if (ctx === undefined || FloatingBallService.customAbilityName.length === 0) return;
    const now: number = Date.now();
    if (!force && now - FloatingBallService.customLaunchAt < 5000) return;
    FloatingBallService.customLaunchAt = now;
    try {
      const want: Want = {
        bundleName: FloatingBallService.bundleName,
        abilityName: FloatingBallService.customAbilityName,
        moduleName: FloatingBallService.moduleName
      };
      const options: StartOptions = { windowCreateParams: { needAnimation: false } };
      ctx.startAbility(want, options).catch((e: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, '拉起实时操控窗口失败：%{public}s', e.message ?? String(e));
      });
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '拉起实时操控窗口异常：%{public}s',
        (e as BusinessError).message ?? String(e));
    }
  }

  private static async syncOn(status: FloatingStatus): Promise<void> {
    const ctx = FloatingBallService.ctx;
    if (ctx === undefined) return;
    if (FloatingBallService.controller === undefined) {
      try {
        FloatingBallService.controller = await floatingBall.create({ context: ctx });
        FloatingBallService.bindEvents();
        /* App 在前台时隐藏球（后台/其他应用可见）。系统不支持时记下来，前台不预启动以免双球。 */
        try {
          await FloatingBallService.controller.setFloatingBallVisibilityInApp(false);
          FloatingBallService.hideInAppSupported = true;
        } catch (e) {
          FloatingBallService.hideInAppSupported = false;
        }
      } catch (e) {
        hilog.warn(DOMAIN, TAG, '创建闪控球失败（本机可能不支持）：%{public}s', (e as BusinessError).message ?? String(e));
        FloatingBallService.controller = undefined;
        return;
      }
    }
    if (FloatingBallService.inline && !FloatingBallService.hideInAppSupported &&
      AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY) === true) {
      return;
    }
    const title: string = status.title !== undefined && status.title.length > 0 ? status.title : '空闲';
    const content: string = status.content !== undefined ? status.content : '';
    const isHex = (value: string): boolean => /^#[0-9a-fA-F]{6}$/.test(value);
    const bg: string = status.bgColor !== undefined && isHex(status.bgColor) ? status.bgColor : '#1769df';
    const fg: string = status.fgColor !== undefined && isHex(status.fgColor) ? status.fgColor : '#ffffff';
    /*
     * 透明度（2026-12-07）：floatingBall 没有独立的 opacity 参数，只能用 #AARRGGBB 的 alpha
     * 近似；系统若不接受带 alpha 的颜色（1300019），自动回退到不透明，绝不因此起不来。
     */
    const rawOpacity: number = typeof status.opacity === 'number' && Number.isFinite(status.opacity) ? status.opacity : 100;
    const opacity: number = Math.min(100, Math.max(10, Math.round(rawOpacity)));
    let effectiveBg: string = bg;
    if (opacity < 100 && FloatingBallService.alphaOk) {
      const alpha: string = Math.round(opacity * 2.55).toString(16).padStart(2, '0').toUpperCase();
      effectiveBg = '#' + alpha + bg.slice(1).toUpperCase();
    }
    /*
     * 2026-12-07 样式调整（用户反馈）：不再显示品牌名，球面直接展示
     * 「任务进行中 / 待授权 + 运行中会话数 + 当前会话标题」。
     * 用 NORMAL（标题+内容、无图标）避免空图标位显得突兀；品牌蓝底 + 自动反白文字。
     */
    const params: floatingBall.FloatingBallParams = {
      template: floatingBall.FloatingBallTemplate.NORMAL,
      title: title,
      content: content,
      backgroundColor: effectiveBg,
    };
    /* 文字色（titleColor/contentColor）是 API 26 起的能力；低版本忽略、走系统自动取色。 */
    if (deviceInfo.sdkApiVersion >= 26) {
      params.titleColor = fg;
      params.contentColor = fg;
    }
    const controller = FloatingBallService.controller;
    if (controller === undefined) return;
    try {
      const apply = async (target: floatingBall.FloatingBallParams): Promise<void> => {
        if (!FloatingBallService.started) {
          await controller.startFloatingBall(target);
          FloatingBallService.started = true;
        } else {
          await controller.updateFloatingBall(target);
        }
      };
      const changed: boolean = !FloatingBallService.started || title !== FloatingBallService.lastTitle
        || content !== FloatingBallService.lastContent || effectiveBg !== FloatingBallService.lastBg
        || fg !== FloatingBallService.lastFg;
      if (changed) {
        try {
          await apply(params);
          FloatingBallService.lastTitle = title;
          FloatingBallService.lastContent = content;
          FloatingBallService.lastBg = effectiveBg;
          FloatingBallService.lastFg = fg;
        } catch (e) {
          if (effectiveBg !== bg) {
            /* 系统不接受 alpha：记住并回退为不透明。 */
            FloatingBallService.alphaOk = false;
            const fallback: floatingBall.FloatingBallParams = {
              template: floatingBall.FloatingBallTemplate.NORMAL,
              title: title,
              content: content,
              backgroundColor: bg,
            };
            if (deviceInfo.sdkApiVersion >= 26) {
              fallback.titleColor = fg;
              fallback.contentColor = fg;
            }
            await apply(fallback);
            FloatingBallService.lastTitle = title;
            FloatingBallService.lastContent = content;
            FloatingBallService.lastBg = bg;
            FloatingBallService.lastFg = fg;
          } else {
            throw new Error((e as BusinessError).message ?? String(e));
          }
        }
      }
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '启停闪控球失败：%{public}s', (e as BusinessError).message ?? String(e));
    }
  }

  private static async syncOff(): Promise<void> {
    if (FloatingBallService.controller === undefined || !FloatingBallService.started) return;
    FloatingBallService.lastSelfStopAt = Date.now();
    try {
      await FloatingBallService.controller.stopFloatingBall();
    } catch (e) {
      // 停止未确认时不创建第二个球，下一轮继续同步。
      return;
    }
    FloatingBallService.started = false;
    FloatingBallService.lastTitle = '';
    FloatingBallService.lastContent = '';
    FloatingBallService.lastBg = '';
    FloatingBallService.lastFg = '';
  }

  private static bindEvents(): void {
    const controller = FloatingBallService.controller;
    if (controller === undefined) return;
    try {
      controller.on('click', (): void => { void FloatingBallService.restoreMainWindow(); });
    } catch (e) { /* ignore */ }
    try {
      controller.on('stateChange', (state: floatingBall.FloatingBallState): void => {
        if (state !== floatingBall.FloatingBallState.STOPPED) return;
        FloatingBallService.started = false;
        FloatingBallService.lastTitle = '';
        FloatingBallService.lastContent = '';
        /* 主动停止（开关关闭）不当作“用户删除”；其余 STOPPED 视为用户删除/挤占，回写开关。 */
        if (Date.now() - FloatingBallService.lastSelfStopAt < 2000) {
          FloatingBallService.lastSelfStopAt = 0;
          return;
        }
        if (FloatingBallService.inline) {
          FloatingBallService.inlineExit?.();
          return;
        }
        void FloatingBallService.disableFromShell();
      });
    } catch (e) { /* ignore */ }
  }

  private static async restoreMainWindow(): Promise<void> {
    const controller = FloatingBallService.controller;
    if (controller === undefined) return;
    const want: Want = {
      bundleName: FloatingBallService.bundleName,
      abilityName: 'EntryAbility',
      moduleName: FloatingBallService.moduleName,
    };
    try {
      await controller.restoreMainWindow(want);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '闪控球返回主窗失败：%{public}s', (e as BusinessError).message ?? String(e));
    }
  }

  /** 用户在系统层删除闪控球后，把面板开关回写为关闭。 */
  private static async disableFromShell(): Promise<void> {
    if (FloatingBallService.origin.length === 0) return;
    const request = http.createHttp();
    try {
      await request.request(FloatingBallService.origin + '/dshm-floating/api/settings', {
        method: http.RequestMethod.POST,
        header: { 'content-type': 'application/json' },
        extraData: '{"enabled":false}',
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 2000,
        readTimeout: 2000,
      });
    } catch (e) {
      /* 回写失败不影响球已停止这一事实 */
    } finally {
      request.destroy();
    }
  }
}
