/**
 * 实况窗（Live View Kit）调试接入层。
 *
 * 目的：让「AI 会话后台任务进度」能以 进度类型（PROGRESS）实况窗在真机上跑通，
 * 供权益申请前做联调取证；本层只做机制封装，不参与产品文案与业务判定。
 *
 * 纪律：
 *   · 仅 Phone / Tablet 生效（2in1 不在实况窗支持范围），其余设备直接拒绝；
 *   · 开关 `isLiveViewEnabled` 未打开时一律不创建，避免抛 1003500004；
 *   · 不吞错：失败原因落 lastError，调试面板原样展示，便于对照错误码表；
 *   · 会话 id 每次创建重新生成，sequence 单调递增（系统按序号保序）。
 */

import { liveViewManager } from '@kit.LiveViewKit';
import { pushService } from '@kit.PushKit';
import { common, Want, WantAgent, wantAgent } from '@kit.AbilityKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A4;
const TAG: string = 'platform/liveview';

/** 进度条主色（#ARGB，长度必须为 9） */
const BAR_COLOR: string = '#FF317AF7';
/** 进度条底色 */
const BAR_BG_COLOR: string = '#19000000';
/** 胶囊图标：必须位于各 entry 模块 /resources/rawfile 根目录 */
const CAPSULE_ICON: string = 'tray_color.png';
/** 进度类型场景固定取值 */
const EVENT_PROGRESS: string = 'PROGRESS';
/** 点击落地页所属 Ability（phone / tablet 两个壳同名） */
const ABILITY_NAME: string = 'EntryAbility';
/** 点击后落在应用内的页面标记 */
const LANDING_PAGE: string = 'LiveViewDebug';

/** 调试面板展示的快照 */
export interface LiveViewDebugFacts {
  supported: boolean;
  hasContext: boolean;
  activeId: number;
  sequence: number;
  pushToken: string;
  lastResult: string;
  lastError: string;
}

export class LiveViewDebug {
  private static abilityContext?: common.UIAbilityContext;
  private static activeId: number = 0;
  private static sequence: number = 0;
  private static token: string = '';
  private static lastResult: string = '';
  private static lastError: string = '';

  static attach(ctx: common.UIAbilityContext): void {
    LiveViewDebug.abilityContext = ctx;
  }

  /** 实况窗只对 Phone / Tablet 开放，其余形态返回 false（调用方据此隐藏入口） */
  static supported(): boolean {
    const kind: string = deviceInfo.deviceType;
    return kind === 'phone' || kind === 'tablet';
  }

  static facts(): LiveViewDebugFacts {
    return {
      supported: LiveViewDebug.supported(),
      hasContext: LiveViewDebug.abilityContext !== undefined,
      activeId: LiveViewDebug.activeId,
      sequence: LiveViewDebug.sequence,
      pushToken: LiveViewDebug.token,
      lastResult: LiveViewDebug.lastResult,
      lastError: LiveViewDebug.lastError
    };
  }

  static async enabled(): Promise<boolean> {
    try {
      const on: boolean = await liveViewManager.isLiveViewEnabled();
      LiveViewDebug.lastResult = on ? '实况窗开关：已打开' : '实况窗开关：已关闭（设置 > 应用和元服务 > 应用名 > 实况窗）';
      LiveViewDebug.lastError = '';
      return on;
    } catch (e) {
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return false;
    }
  }

  /** 取 Push Token：调测设备白名单按 Token 添加，拿到才能豁免本地创建权限校验 */
  static async requestPushToken(): Promise<string> {
    try {
      const value: string = await pushService.getToken();
      LiveViewDebug.token = value;
      LiveViewDebug.lastResult = `Push Token 已获取（${value.length} 位）`;
      LiveViewDebug.lastError = '';
      hilog.info(DOMAIN, TAG, 'push token acquired, length=%{public}d', value.length);
      return value;
    } catch (e) {
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return '';
    }
  }

  static async start(progress: number, title: string, text: string): Promise<string> {
    if (!LiveViewDebug.supported()) {
      LiveViewDebug.lastError = '当前设备类型不在实况窗支持范围（仅 Phone / Tablet）';
      return LiveViewDebug.lastError;
    }
    if (LiveViewDebug.abilityContext === undefined) {
      LiveViewDebug.lastError = '缺少 UIAbility 上下文，无法构造点击动作';
      return LiveViewDebug.lastError;
    }
    if (LiveViewDebug.activeId !== 0) {
      LiveViewDebug.lastError = '已有活动的实况窗，请先完成或立即结束再创建';
      return LiveViewDebug.lastError;
    }
    if (!await LiveViewDebug.enabled()) {
      return LiveViewDebug.lastError;
    }
    try {
      LiveViewDebug.activeId = LiveViewDebug.newId();
      LiveViewDebug.sequence = 1;
      const view: liveViewManager.LiveView = await LiveViewDebug.buildView(progress, title, text, 10, true);
      const result: liveViewManager.LiveViewResult = await liveViewManager.startLiveView(view);
      LiveViewDebug.lastResult = `创建：resultCode=${result.resultCode}`;
      LiveViewDebug.lastError = result.resultCode === 0 ? '' : `创建失败片段 resultCode=${result.resultCode}`;
      return LiveViewDebug.lastResult;
    } catch (e) {
      /* startLiveView 抛异常时尚未登记成功，清掉预分配的 id/sequence，允许直接重试。 */
      LiveViewDebug.activeId = 0;
      LiveViewDebug.sequence = 0;
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return LiveViewDebug.lastError;
    }
  }

  static async update(progress: number, title: string, text: string, mute: boolean): Promise<string> {
    if (LiveViewDebug.activeId === 0) {
      LiveViewDebug.lastError = '还没有活动的实况窗，先创建';
      return LiveViewDebug.lastError;
    }
    try {
      LiveViewDebug.sequence += 1;
      const view: liveViewManager.LiveView = await LiveViewDebug.buildView(progress, title, text, 10, mute);
      const result: liveViewManager.LiveViewResult = await liveViewManager.updateLiveView(view);
      LiveViewDebug.lastResult = `更新：resultCode=${result.resultCode}（${progress}%）`;
      LiveViewDebug.lastError = result.resultCode === 0 ? '' : `更新失败片段 resultCode=${result.resultCode}`;
      return LiveViewDebug.lastResult;
    } catch (e) {
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return LiveViewDebug.lastError;
    }
  }

  /** 完成：先推终态，再按 keepTime 存档（通知中心保留，胶囊消失） */
  static async finish(): Promise<string> {
    if (LiveViewDebug.activeId === 0) {
      LiveViewDebug.lastError = '还没有活动的实况窗，先创建';
      return LiveViewDebug.lastError;
    }
    try {
      LiveViewDebug.sequence += 1;
      const view: liveViewManager.LiveView =
        await LiveViewDebug.buildView(100, 'AI 会话已完成', '全部步骤已完成', 300, false);
      const result: liveViewManager.LiveViewResult = await liveViewManager.stopLiveView(view);
      LiveViewDebug.lastResult = `完成并结束：resultCode=${result.resultCode}（存档 5 分钟）`;
      LiveViewDebug.lastError = result.resultCode === 0 ? '' : `结束失败片段 resultCode=${result.resultCode}`;
      LiveViewDebug.activeId = 0;
      LiveViewDebug.sequence = 0;
      return LiveViewDebug.lastResult;
    } catch (e) {
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return LiveViewDebug.lastError;
    }
  }

  /** 立即结束：keepTime=0，通知中心也不留 */
  static async stop(): Promise<string> {
    if (LiveViewDebug.activeId === 0) {
      LiveViewDebug.lastError = '还没有活动的实况窗，先创建';
      return LiveViewDebug.lastError;
    }
    try {
      LiveViewDebug.sequence += 1;
      const view: liveViewManager.LiveView =
        await LiveViewDebug.buildView(0, 'AI 会话已结束', '任务已取消', 0, true);
      const result: liveViewManager.LiveViewResult = await liveViewManager.stopLiveView(view);
      LiveViewDebug.lastResult = `立即结束：resultCode=${result.resultCode}`;
      LiveViewDebug.lastError = result.resultCode === 0 ? '' : `结束失败片段 resultCode=${result.resultCode}`;
      LiveViewDebug.activeId = 0;
      LiveViewDebug.sequence = 0;
      return LiveViewDebug.lastResult;
    } catch (e) {
      LiveViewDebug.lastError = LiveViewDebug.describe(e);
      return LiveViewDebug.lastError;
    }
  }

  private static newId(): number {
    const stamp: number = Date.now();
    return stamp % 1000000 + 1000;
  }

  private static clamp(value: number): number {
    const rounded: number = Math.round(value);
    if (rounded < 0) {
      return 0;
    }
    if (rounded > 100) {
      return 100;
    }
    return rounded;
  }

  private static async buildView(progress: number, title: string,
    text: string, keepTime: number, mute: boolean): Promise<liveViewManager.LiveView> {
    const action: WantAgent | undefined = await LiveViewDebug.buildClickAction();
    const percent: number = LiveViewDebug.clamp(progress);
    const view: liveViewManager.LiveView = {
      id: LiveViewDebug.activeId,
      event: EVENT_PROGRESS,
      sequence: LiveViewDebug.sequence,
      isMute: mute,
      liveViewData: {
        primary: {
          title: title,
          content: [
            { text: text, textColor: BAR_COLOR }
          ],
          keepTime: keepTime,
          clickAction: action,
          layoutData: {
            layoutType: liveViewManager.LayoutType.LAYOUT_TYPE_PROGRESS,
            progress: percent,
            color: BAR_COLOR,
            backgroundColor: BAR_BG_COLOR,
            /* API 26 真机校验：PROGRESS 模板的 nodeIcons 必填，数组长度 [2,5]。 */
            nodeIcons: [CAPSULE_ICON, CAPSULE_ICON]
          }
        },
        capsule: {
          type: liveViewManager.CapsuleType.CAPSULE_TYPE_PROGRESS,
          status: 1,
          icon: CAPSULE_ICON,
          /* API 26 真机校验：capsule.backgroundColor 必填（#ARGB）。 */
          backgroundColor: BAR_COLOR,
          max: 100,
          progress: percent,
          indeterminate: true,
          content: text
        }
      }
    };
    return view;
  }

  private static async buildClickAction(): Promise<WantAgent | undefined> {
    const ctx: common.UIAbilityContext | undefined = LiveViewDebug.abilityContext;
    if (ctx === undefined) {
      return undefined;
    }
    try {
      const info: wantAgent.WantAgentInfo = {
        wants: [
          {
            bundleName: ctx.abilityInfo.bundleName,
            abilityName: ABILITY_NAME,
            parameters: { 'page': LANDING_PAGE } as Record<string, Object>
          } as Want
        ],
        actionType: wantAgent.OperationType.START_ABILITIES,
        requestCode: 0,
        actionFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
      };
      const agent: WantAgent = await wantAgent.getWantAgent(info);
      return agent;
    } catch (e) {
      LiveViewDebug.lastError = `构造点击动作失败：${LiveViewDebug.describe(e)}`;
      return undefined;
    }
  }

  private static describe(error: Object): string {
    const err: BusinessError = error as BusinessError;
    const code: number = typeof err.code === 'number' ? err.code : -1;
    const message: string = typeof err.message === 'string' ? err.message : '未知错误';
    hilog.error(DOMAIN, TAG, 'liveview failed: %{public}d %{public}s', code, message);
    return `${code} ${message}`;
  }
}
