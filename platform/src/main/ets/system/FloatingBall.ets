/**
 * 闪控球（悬浮球）壳层服务（2026-12-07）。
 *
 * 数据源：宿主 `/dshm-floating/api/status`（由 hostcore/app/dshm-floating.cjs 提供，
 * 基于会话事件 turn/start · turn/end · approval/asked · approval/decided 统计）。
 * 本服务只做三件事：
 *   1. 轮询宿主状态（3 s）：开关打开时创建/启动闪控球，关闭时停止；
 *   2. 内容变化时 updateFloatingBall（模板不可变）；
 *   3. 点击 → restoreMainWindow 回到 DSHM 主窗。
 *
 * 约束：
 *   · 闪控球是系统模板窗口 —— 只支持标题/内容文本，**没有拖入事件**；
 *   · 2in1 上 `create` 需要 API 26（低版本返回 801），这里全部 try/catch 降级；
 *   · 用户在系统层删除闪控球时，回写开关为关闭，避免被自动拉起。
 */
import { floatingBall, window } from '@kit.ArkUI';
import { common, Want } from '@kit.AbilityKit';
import { http } from '@kit.NetworkKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { t } from './Strings';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/floating';

/** 主应用是否在前台（AppStorage 键）：自绘悬浮球据此在应用内隐藏、切后台恢复。 */
export const FLOATING_MAIN_FOREGROUND_KEY: string = 'dshFloatingMainForeground';

/** 宿主 /dshm-floating/api/status 的响应。 */
export interface FloatingStatus {
  ok?: boolean;
  enabled?: boolean;
  state?: string;
  running?: number;
  waiting?: number;
  title?: string;
  content?: string;
  sessionTitle?: string;
  bgColor?: string;
  fgColor?: string;
  opacity?: number;
  privacy?: boolean;
  /** 完成帧是否失败（宿主 lastDone.failed）。 */
  failed?: boolean;
}

/**
 * 拉取宿主任务状态：端点字面量只保留这一处。失败/非 200/空响应一律返回 null（调用方静默跳过本轮）。
 */
export async function fetchFloatingStatus(origin: string): Promise<FloatingStatus | null> {
  if (origin.length === 0) return null;
  const request = http.createHttp();
  try {
    const response = await request.request(origin + '/dshm-floating/api/status', {
      method: http.RequestMethod.GET,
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

  /**
   * 传入 UIAbilityContext 与宿主 launchUrl（形如 http://127.0.0.1:3120/?token=…）。
   * customAbilityName 非空时优先拉起应用自绘悬浮球（沉浸光感 + 握姿）；
   * 未存活时仍用系统闪控球兜底，杜绝无球可用。
   */
  static startPolling(context: common.UIAbilityContext, launchUrl: string,
    customAbilityName: string = ''): void {
    if (context === undefined || launchUrl.length === 0) return;
    const match: RegExpMatchArray | null = launchUrl.match(/^https?:\/\/[^/]+/);
    if (match === null) return;
    FloatingBallService.ctx = context;
    FloatingBallService.origin = match[0];
    FloatingBallService.bundleName = context.abilityInfo.bundleName;
    FloatingBallService.moduleName = context.abilityInfo.moduleName;
    if (customAbilityName.length > 0) {
      FloatingBallService.customAbilityName = customAbilityName;
      /* 首次启动未收到生命周期回调前按前台处理：避免应用内先弹出自绘球。 */
      if (AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY) === undefined) {
        AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
      }
    }
    if (FloatingBallService.timer >= 0) return;
    void FloatingBallService.tick();
    FloatingBallService.timer = setInterval((): void => { void FloatingBallService.tick(); }, 3000);
  }

  static stopPolling(): void {
    if (FloatingBallService.timer >= 0) {
      clearInterval(FloatingBallService.timer);
      FloatingBallService.timer = -1;
    }
  }

  /** 主应用回前台：自绘球页面监听同一键后自行结束，前台周期内不再拉起。 */
  static noteMainForeground(): void {
    AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
  }

  /** 主应用切后台：立即按上一轮状态同步一次，尽快拉起自绘球（系统球由 framework 隐藏）。 */
  static noteMainBackground(): void {
    AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, false);
    FloatingBallService.customLaunchAt = 0;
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
      const status: FloatingStatus | null = await FloatingBallService.fetchStatus();
      if (status === null) return;
      /*
       * 2026-12-07 修复：防截屏与闪控球能力**解耦**。此前先判 supported()（PC/旧系统
       * 不支持闪控球时直接 return），导致面板开启防截屏后永不生效。现在先应用隐私模式，
       * 再决定是否启停闪控球。
       */
      if (typeof status.privacy === 'boolean') await FloatingBallService.applyPrivacy(status.privacy);
      if (FloatingBallService.customAbilityName.length > 0) {
        if (status.enabled !== true) {
          await FloatingBallService.syncOff();
          return;
        }
        const foreground: boolean =
          AppStorage.get<boolean>(FLOATING_MAIN_FOREGROUND_KEY) === true;
        if (foreground) {
          /* 主应用在前台：自绘球页面自行结束；保持系统模板球关闭，避免双球/前台弹球。 */
          await FloatingBallService.syncOff();
          return;
        }
        const alive: boolean = AppStorage.get<boolean>('dshFloatingCustomAlive') === true;
        if (!alive) {
          FloatingBallService.ensureCustomBall(force);
        } else {
          // 自绘球已存活：停掉系统模板球，避免同时出现两个悬浮球。
          await FloatingBallService.syncOff();
        }
        return;
      }
      if (!FloatingBallService.supported()) {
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

  private static async fetchStatus(): Promise<FloatingStatus | null> {
    return fetchFloatingStatus(FloatingBallService.origin);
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
      ctx.startAbility(want).catch((e: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, '拉起自绘悬浮球失败（回退系统球）：%{public}s', e.message ?? String(e));
      });
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '拉起自绘悬浮球异常（回退系统球）：%{public}s',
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
        /* App 在前台时隐藏球（后台/其他应用可见）——低版本没有该接口时忽略。 */
        try { await FloatingBallService.controller.setFloatingBallVisibilityInApp(false); } catch (e) { /* ignore */ }
      } catch (e) {
        hilog.warn(DOMAIN, TAG, '创建闪控球失败（本机可能不支持）：%{public}s', (e as BusinessError).message ?? String(e));
        FloatingBallService.controller = undefined;
        return;
      }
    }
    const title: string = status.title !== undefined && status.title.length > 0
      ? status.title : t(ctx, $r('app.string.platform_floating_idle'), 'Idle');
    const content: string = status.content !== undefined ? status.content : '';
    const isHex = (value: string): boolean => /^#[0-9a-fA-F]{6}$/.test(value);
    /* R16（D15-09）：兜底品牌蓝改用 platform_brand 亮暗成对资源（不再亮暗同值 #1769df）。 */
    const brandHex = (): string => {
      try {
        const value: number = ctx.resourceManager.getColorSync($r('app.color.platform_brand').id);
        return '#' + (value & 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0');
      } catch (e) {
        return '#4176E6'; // token-exempt: getColorSync 失败兜底（platform_brand 亮档值）
      }
    };
    const bg: string = status.bgColor !== undefined && isHex(status.bgColor) ? status.bgColor : brandHex();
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
      /* 已停止/窗口异常：忽略 */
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
        if (Date.now() - FloatingBallService.lastSelfStopAt < 2000) return;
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
