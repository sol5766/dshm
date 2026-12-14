/**
 * 实况窗（Live View Kit 本地实况窗）壳层服务（2026-12-11，issue #32）。
 *
 * 与闪控球同一数据源：宿主 `/dshm-floating/api/status`（hostcore/app/dshm-floating.cjs，
 * 基于会话事件 turn/start · turn/end · approval/asked · approval/decided 聚合）。
 * v1 是**全应用一张聚合卡**（固定 id），不做每会话一卡：
 *   · running → 会话标题 +「任务进行中 · N 个会话」+ 系统计时胶囊（runningSince 起算，
 *     正文带 ${placeholder.timer}，系统自己走秒，不需要每秒 update）；
 *   · waiting → 「待授权」文字胶囊（优先于 running，与闪控球同口径）；
 *   · done    → 「已完成 / 任务失败」帧（宿主 8s 完成窗口即停留时长）；
 *   · idle    → 收卡（stopLiveView + cancel 通知）。
 * 点击 → wantAgent 拉起 EntryAbility 回主窗（聚合卡语义：回应用当前状态）。
 *
 * 纪律（提炼自 Agent Remote 的 per-session 实况窗落地，讨论见 issue #32）：
 *   · 本地创建要求应用在前台（官方约束）：创建失败不记 started，下一轮轮询自然重试；
 *   · isLiveViewEnabled() 门禁：系统开关关 → 跳过本轮（下一轮重查，用户可随时打开）；
 *   · 错误码 1003500004 / 1003500005（权益未开通 / 开关关闭）→ 本进程永久降级不再重试；
 *   · start/update/stop 串行 + sequence 严格递增；版本号被拒（1003500011）加版本重试；
 *   · 启动清扫固定 id 上上个进程遗留的卡片（getActiveLiveView + stop + cancel）；
 *   · keepTime 实测不按时收卡：完成帧靠宿主完成窗口停留，idle 时主动 stop + cancel；
 *   · AUTO_STOP_WHEN_APP_TERMINATE + aliveTime 8h 兜底：进程被杀系统也会收卡。
 *
 * AGC 权益：PROGRESS 场景需维护者在 AGC 申请场景权益（与 AgentExtAbility 的 AGC
 * 关联同类）。未获批的构建上本服务静默无操作，对现有功能零影响。
 * v1 不做锁屏沉浸扩展（需新扩展能力 + 单独 AGC 审批，留后续）。
 */
import { liveViewManager } from '@kit.LiveViewKit';
import { common, Want, WantAgent, wantAgent } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { fetchFloatingStatus, FloatingStatus } from './FloatingBall';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/liveview';

/** 固定实况窗 id（v1 聚合单卡）；实况窗 id 即通知 id（官方 FAQ），撤通知用同一个。 */
const LIVE_ID: number = 7300;
/** 轮询周期：与闪控球同节奏。 */
const POLL_MS: number = 3000;
/** 系统兜底存活上限（秒，范围 15–28800）：结束调用没送达时系统按此自动收卡。 */
const ALIVE_TIME_S: number = 28800;
/** 胶囊图标：rawfile 文件名（LiveView API 按名引用，三壳各放一份）。 */
const CAPSULE_ICON: string = 'dshm_live_capsule.png';
/** 实况窗开关关闭 / 权益未申请：永久降级，不再重试（避免刷屏报错）。 */
const ERR_SWITCH: number = 1003500004;
const ERR_RIGHTS: number = 1003500005;
/** 同 id 的实况窗已存在（系统开关关闭后未 cancel 就重新 start 会命中）。 */
const ERR_ALREADY: number = 1003500006;
/** getActiveLiveView 查不到该 id（正常：没有遗留卡片）。 */
const ERR_NOT_EXIST: number = 1003500009;
/** 更新/结束版本号不大于当前值：加版本重试。 */
const ERR_BAD_SEQUENCE: number = 1003500011;
/** 胶囊背景色的 alpha 前缀（实况窗吃 #AARRGGBB；宿主 settings 给的是 #RRGGBB）。 */
const HEX_RE: RegExp = /^#[0-9a-fA-F]{6}$/;

export class LiveViewService {
  private static ctx: common.UIAbilityContext | undefined = undefined;
  private static origin: string = '';
  private static bundleName: string = '';
  private static timer: number = -1;
  private static ticking: boolean = false;
  private static started: boolean = false;
  /** 同一 id 上 start/update/stop 必须严格递增。 */
  private static seq: number = 0;
  /** 上一次已同步内容的指纹：未变化不重复 update。 */
  private static lastKey: string = '';
  private static swept: boolean = false;
  /** 权益未开通/开关永久关闭（本进程）：不再重试。 */
  private static degraded: boolean = false;
  private static stopping: boolean = false;
  /** 已尝试撤过通知（started=false 时避免每 3s 重复 cancel）。 */
  private static cleared: boolean = false;

  /** 传入 UIAbilityContext 与宿主 launchUrl（形如 http://127.0.0.1:3120/?token=…）。 */
  static startPolling(context: common.UIAbilityContext, launchUrl: string): void {
    if (context === undefined || launchUrl.length === 0) return;
    /* Live View Kit 只在 Phone / Tablet 生效；2in1 上不轮询，避免无意义系统调用。 */
    const form: string = deviceInfo.deviceType;
    if (form !== 'phone' && form !== 'tablet') return;
    const match: RegExpMatchArray | null = launchUrl.match(/^https?:\/\/[^/]+/);
    if (match === null) return;
    LiveViewService.ctx = context;
    LiveViewService.origin = match[0];
    LiveViewService.bundleName = context.abilityInfo.bundleName;
    if (LiveViewService.timer >= 0) return;
    void LiveViewService.tick();
    LiveViewService.timer = setInterval((): void => { void LiveViewService.tick(); }, POLL_MS);
  }

  /** 页面销毁：停轮询并尽力收卡（进程仍活着时不能把卡赖在通知中心）。 */
  static stopPolling(): void {
    if (LiveViewService.timer >= 0) {
      clearInterval(LiveViewService.timer);
      LiveViewService.timer = -1;
    }
    void LiveViewService.retract();
  }

  private static async tick(): Promise<void> {
    if (LiveViewService.ticking) return;
    LiveViewService.ticking = true;
    try {
      const status: FloatingStatus | null = await fetchFloatingStatus(LiveViewService.origin);
      if (status === null) return;
      if (LiveViewService.degraded) return;
      let systemOn: boolean = false;
      try { systemOn = await liveViewManager.isLiveViewEnabled(); } catch (e) { systemOn = false; }
      if (!systemOn) {
        /* 系统开关关掉后卡片由系统收起：本地复位，开关重开时下一轮重建。 */
        if (LiveViewService.started) {
          LiveViewService.started = false;
          LiveViewService.lastKey = '';
        }
        return;
      }
      /*
       * 清扫必须在“面板开关是否打开”之前：用户关掉开关/升级旧进程时，上一条卡片
       * 仍可能挂在系统里；不能因为本进程没 start 过就跳过清理。
       */
      if (!LiveViewService.swept) {
        LiveViewService.swept = true;
        LiveViewService.seq = Math.max(LiveViewService.seq, await LiveViewService.sweepStale());
      }
      /* 面板开关（默认关）：关闭时收卡，不触碰任何系统实况窗 API。 */
      if (status.liveViewEnabled !== true) {
        await LiveViewService.retract();
        return;
      }
      const phase: string = status.state ?? 'idle';
      if (phase === 'idle') {
        await LiveViewService.retract();
        return;
      }
      const since: number = typeof status.runningSince === 'number' ? status.runningSince : 0;
      const key: string = phase + '|' + (status.title ?? '') + '|' + (status.content ?? '')
        + '|' + (phase === 'running' ? String(since) : '');
      if (LiveViewService.started && key === LiveViewService.lastKey) return;
      await LiveViewService.sync(status, phase, key);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '实况窗状态同步失败：%{public}s', (e as BusinessError).message ?? String(e));
    } finally {
      LiveViewService.ticking = false;
    }
  }

  /** 串行同步：创建/更新一帧。版本号被拒时加版本重试（最多 3 次）。 */
  private static async sync(status: FloatingStatus, phase: string, key: string): Promise<void> {
    for (let attempt: number = 0; attempt < 3; attempt++) {
      LiveViewService.seq = LiveViewService.seq + 1;
      const view: liveViewManager.LiveView = await LiveViewService.build(status, phase, LiveViewService.seq);
      try {
        if (!LiveViewService.started) {
          await liveViewManager.startLiveView(view);
          LiveViewService.started = true;
          LiveViewService.cleared = false;
        } else {
          await liveViewManager.updateLiveView(view);
        }
        LiveViewService.lastKey = key;
        return;
      } catch (e) {
        const be: BusinessError = e as BusinessError;
        if (be.code === ERR_RIGHTS || be.code === ERR_SWITCH) {
          LiveViewService.degraded = true;
          LiveViewService.started = false;
          LiveViewService.lastKey = '';
          hilog.info(DOMAIN, TAG, '实况窗权益未开通或开关关闭：静默降级，本进程不再重试');
          return;
        }
        if (be.code === ERR_BAD_SEQUENCE) {
          continue;
        }
        if (be.code === ERR_ALREADY) {
          /* 旧卡还在（系统开关关闭后未 cancel）：先清扫再重试 start。 */
          LiveViewService.seq = Math.max(LiveViewService.seq, await LiveViewService.sweepStale());
          continue;
        }
        /* 创建失败（含后台创建被拒）不记 started：下一轮轮询重试。日志不打会话内容。 */
        hilog.warn(DOMAIN, TAG, '实况窗同步失败（%{public}d）：%{public}s', be.code, be.message ?? String(e));
        return;
      }
    }
  }

  /** 收卡：stop（keepTime=0）+ 撤通知。版本号被拒加版本重试；已结束的 id 直接撤通知。 */
  private static async retract(): Promise<void> {
    if (LiveViewService.stopping) return;
    if (!LiveViewService.started) {
      /* 本进程没 start 过，但系统里可能还有上一条卡：只撤一次通知，避免每 3s 重复。 */
      if (!LiveViewService.cleared) {
        LiveViewService.cleared = true;
        await LiveViewService.cancelCard();
      }
      return;
    }
    LiveViewService.stopping = true;
    try {
      for (let attempt: number = 0; attempt < 3; attempt++) {
        LiveViewService.seq = LiveViewService.seq + 1;
        try {
          const view: liveViewManager.LiveView = await LiveViewService.build(undefined, 'end', LiveViewService.seq);
          await liveViewManager.stopLiveView(view);
          break;
        } catch (e) {
          const be: BusinessError = e as BusinessError;
          if (be.code === ERR_BAD_SEQUENCE) continue;
          break;
        }
      }
      await LiveViewService.cancelCard();
      LiveViewService.started = false;
      LiveViewService.lastKey = '';
      LiveViewService.cleared = true;
    } finally {
      LiveViewService.stopping = false;
    }
  }

  /** 清掉上个进程遗留在固定 id 上的卡片（直接结束，不留存）。 */
  private static async sweepStale(): Promise<number> {
    let lastSeq: number = 0;
    try {
      const view: liveViewManager.LiveView = await liveViewManager.getActiveLiveView(LIVE_ID);
      lastSeq = typeof view.sequence === 'number' ? view.sequence : 0;
      view.sequence = lastSeq + 1;
      const primary: liveViewManager.PrimaryData | undefined = view.liveViewData.primary;
      if (primary !== undefined) primary.keepTime = 0;
      await liveViewManager.stopLiveView(view);
      hilog.info(DOMAIN, TAG, '已清扫遗留实况窗卡片');
    } catch (e) {
      const be: BusinessError = e as BusinessError;
      if (be.code !== ERR_NOT_EXIST) {
        hilog.warn(DOMAIN, TAG, '清扫遗留卡片失败（%{public}d）', be.code);
      }
    }
    await LiveViewService.cancelCard();
    return lastSeq;
  }

  /** 直接从通知中心撤卡（官方 FAQ：实况窗 id 即通知 id；cancel 后该 id 不能再 update）。 */
  private static async cancelCard(): Promise<void> {
    try {
      await notificationManager.cancel(LIVE_ID);
    } catch (e) {
      /* 通知不存在/无权限：忽略 */
    }
  }

  private static capsuleBg(status: FloatingStatus | undefined): string {
    const bg: string = status !== undefined && typeof status.bgColor === 'string' && HEX_RE.test(status.bgColor)
      ? status.bgColor : '#1769df';
    return '#FF' + bg.slice(1).toUpperCase();
  }

  /**
   * 构建一帧。v1 不带 layoutData（扩展区不显示，API 声明为可选）：聚合卡没有可靠的
   * 进度语义，不做假进度条；信息全部在固定区标题/正文 + 胶囊。
   * 结束帧（phase='end'）用纯静态文字：实测带计时占位符的完成帧正文不被系统采用。
   */
  private static async build(status: FloatingStatus | undefined, phase: string, seq: number): Promise<liveViewManager.LiveView> {
    const click: WantAgent = await LiveViewService.buildWantAgent();
    /*
     * 隐私：实况窗会出现在锁屏/通知中心，会话标题可能是文件名或提示词片段。
     * 复用宿主 privacy（防截屏）开关：开启时只显示应用名与通用状态。
     */
    const privacy: boolean = status !== undefined && status.privacy === true;
    const sessionTitle: string = privacy ? 'DSHM'
      : (status !== undefined && typeof status.title === 'string' && status.title.length > 0
        ? status.title : 'DSHM');
    const stateText: string = privacy ? ''
      : (status !== undefined && typeof status.content === 'string' && status.content.length > 0
        ? status.content : '');
    const failed: boolean = status !== undefined && status.failed === true
      ? true : stateText.indexOf('失败') >= 0;
    let title: string = sessionTitle;
    let content: liveViewManager.RichText[] = [];
    let capsule: liveViewManager.TextCapsule | liveViewManager.TimerCapsule;
    let timer: liveViewManager.LiveViewTimer | undefined = undefined;
    const bg: string = LiveViewService.capsuleBg(status);
    if (phase === 'running') {
      const since: number = status !== undefined && typeof status.runningSince === 'number' && status.runningSince > 0
        ? status.runningSince : Date.now();
      const elapsed: number = Math.max(0, Date.now() - since);
      content = [{ text: (stateText.length > 0 ? stateText : '任务进行中') + ' · ' }, { text: '${placeholder.timer}' }];
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TIMER,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: bg,
        time: elapsed,
        isCountdown: false,
        isPaused: false
      };
      timer = { time: elapsed, isCountdown: false, isPaused: false };
    } else if (phase === 'waiting') {
      content = [{ text: stateText.length > 0 ? stateText : '待授权' }];
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: bg,
        title: '待授权',
        content: privacy ? 'DSHM' : sessionTitle
      };
    } else if (phase === 'done') {
      content = [{ text: stateText.length > 0 ? stateText : '任务完成' }];
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: bg,
        title: failed ? '任务失败' : '已完成',
        content: 'DSHM'
      };
    } else {
      title = 'DSHM';
      content = [{ text: '任务已结束' }];
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: -1,
        icon: CAPSULE_ICON,
        backgroundColor: bg,
        title: '已结束',
        content: 'DSHM'
      };
    }
    /*
     * 真机（API 26）实测：event=PROGRESS 时 primary.layoutData 是**必填**的，
     * 不传会报 401「The type of primary.layoutData must be LayoutData」。
     * 聚合卡没有可靠进度语义，也不造假进度条：用 DEFAULT 模板（不显示扩展区），
     * 信息全部留在固定区标题/正文 + 胶囊。
     */
    const primary: liveViewManager.PrimaryData = {
      title: title,
      content: content,
      keepTime: 0,
      clickAction: click,
      layoutData: {
        layoutType: liveViewManager.LayoutType.LAYOUT_TYPE_DEFAULT
      }
    };
    /*
     * 字段有版本门槛：aliveTime 自 API 24、lifeCycleMode 自 API 26。低版本不传，
     * 避免把未知字段交给老系统；代价是进程被杀时没有系统兜底（由启动清扫兜住）。
     */
    const api: number = deviceInfo.sdkApiVersion;
    if (api >= 24) {
      primary.aliveTime = ALIVE_TIME_S;
    }
    const view: liveViewManager.LiveView = {
      id: LIVE_ID,
      event: 'PROGRESS',
      sequence: seq,
      isMute: true,
      liveViewData: {
        primary: primary,
        capsule: capsule
      }
    };
    if (api >= 26) {
      view.lifeCycleMode = liveViewManager.LifeCycleMode.AUTO_STOP_WHEN_APP_TERMINATE;
    }
    if (timer !== undefined) {
      view.timer = timer;
    }
    return view;
  }

  /** 点击动作：拉起 EntryAbility 回主窗（聚合卡不带 sessionId，回应用当前状态）。 */
  private static async buildWantAgent(): Promise<WantAgent> {
    const want: Want = {
      bundleName: LiveViewService.bundleName,
      abilityName: 'EntryAbility'
    };
    const info: wantAgent.WantAgentInfo = {
      wants: [want],
      actionType: wantAgent.OperationType.START_ABILITY,
      requestCode: LIVE_ID,
      actionFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
    };
    return await wantAgent.getWantAgent(info);
  }
}
