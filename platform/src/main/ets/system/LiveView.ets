/**
 * 实况窗（Live View Kit 本地实况窗）壳层服务（issue #32；2026-12-30 UI/UX 重构）。
 *
 * 与闪控球同一数据源：宿主 `/dshm-floating/api/status`（hostcore/app/dshm-floating.cjs，
 * 基于会话事件 turn/start · step/start|end · tool/call|result · todo/write ·
 * approval/asked|decided · turn/end 聚合）。全应用一张聚合卡（固定 id）：
 *   · running → 会话标题 + 当前 todo/工具动作 + 运行计时 + 任务清单进度 + 三节点进度条 + 计时胶囊；
 *   · waiting → 需要授权 + 授权工具动作 + 运行计时 + 待授权胶囊（强提醒）；
 *   · done    → 完成/失败 + 用时 + 进度条满格 + 完成/失败胶囊；
 *   · idle    → 收卡（stopLiveView + cancel 通知）。
 * 点击 → wantAgent 拉起 EntryAbility 回主窗（聚合卡语义：回应用当前状态）。
 *
 * 视觉全部由 LiveViewDesign 统一构建（系统原生进度模板 + SVG 节点图标 + 品牌色胶囊），
 * 产品卡与调试面板共用一份设计；卡片底板/模糊由系统实况窗材质提供，不伪造自定义材质。
 *
 * 纪律：
 *   · 本地创建要求应用在前台（官方约束）：创建失败不记 started，下一轮轮询自然重试；
 *   · isLiveViewEnabled() 门禁：系统开关关 → 跳过本轮（下一轮重查，用户可随时打开）；
 *   · 错误码 1003500004 / 1003500005 → 本进程永久降级不再重试；
 *   · start/update/stop 串行 + sequence 严格递增；版本号被拒（1003500011）加版本重试；
 *   · 启动清扫固定 id 上上个进程遗留的卡片（getActiveLiveView + stop + cancel）；
 *   · AUTO_STOP_WHEN_APP_TERMINATE + aliveTime 8h 兜底：进程被杀系统也会收卡；
 *   · 隐私模式复用宿主 privacy：锁屏只显示 DSHM 与通用状态，不泄露会话标题/工具。
 *
 * 仅 Phone / Tablet 启用，PC / 2in1 不接线。
 */
import { liveViewManager } from '@kit.LiveViewKit';
import { common, Want, WantAgent, wantAgent } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { fetchFloatingStatus, FloatingStatus } from './FloatingBall';
import { LIVEVIEW_FIXED_ID, LiveViewDesign, LiveViewDesignInput } from './LiveViewDesign';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/liveview';

/** 固定实况窗 id（全应用聚合单卡）；实况窗 id 即通知 id（官方 FAQ），撤通知用同一个。 */
const LIVE_ID: number = LIVEVIEW_FIXED_ID;
/** 空闲/等待轮询周期：与闪控球同节奏；运行中加快到 1.2s 以切换鲸鱼娘奔跑帧。 */
const POLL_IDLE_MS: number = 3000;
const POLL_ANIM_MS: number = 1200;
/** 实况窗开关关闭 / 权益未申请：永久降级，不再重试（避免刷屏报错）。 */
const ERR_SWITCH: number = 1003500004;
const ERR_RIGHTS: number = 1003500005;
/** 同 id 的实况窗已存在（系统开关关闭后未 cancel 就重新 start 会命中）。 */
const ERR_ALREADY: number = 1003500006;
/** getActiveLiveView 查不到该 id（正常：没有遗留卡片）。 */
const ERR_NOT_EXIST: number = 1003500009;
/** 更新/结束版本号不大于当前值：加版本重试。 */
const ERR_BAD_SEQUENCE: number = 1003500011;

export class LiveViewService {
  private static ctx: common.UIAbilityContext | undefined = undefined;
  private static origin: string = '';
  private static bundleName: string = '';
  private static timer: number = -1;
  private static polling: boolean = false;
  private static ticking: boolean = false;
  /** 运行帧游标（0..3）：每次运行中轮询切换鲸鱼娘奔跑姿态，进度位置由 progress 决定。 */
  private static animFrame: number = 0;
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
    if (LiveViewService.polling) return;
    LiveViewService.polling = true;
    void LiveViewService.tick();
  }

  /** 页面销毁：停轮询并尽力收卡（进程仍活着时不能把卡赖在通知中心）。 */
  static stopPolling(): void {
    LiveViewService.polling = false;
    if (LiveViewService.timer >= 0) {
      clearTimeout(LiveViewService.timer);
      LiveViewService.timer = -1;
    }
    void LiveViewService.retract();
  }

  /** 递推定时器：运行态 1.2s 一帧，空闲/等待 3s 一轮。 */
  private static arm(ms: number): void {
    if (!LiveViewService.polling) return;
    if (LiveViewService.timer >= 0) {
      clearTimeout(LiveViewService.timer);
    }
    LiveViewService.timer = setTimeout((): void => {
      LiveViewService.timer = -1;
      void LiveViewService.tick();
    }, ms);
  }

  private static async tick(): Promise<void> {
    if (LiveViewService.ticking) {
      LiveViewService.arm(POLL_IDLE_MS);
      return;
    }
    LiveViewService.ticking = true;
    let nextMs: number = POLL_IDLE_MS;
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
      if (phase === 'running') nextMs = POLL_ANIM_MS;
      const input: LiveViewDesignInput = LiveViewService.taskInput(status, phase);
      const key: string = phase + '|' + (input.title ?? '') + '|' + (input.action ?? '')
        + '|' + (input.toolName ?? '') + '|' + (input.approvalTool ?? '')
        + '|' + String(input.todoDone ?? 0) + '/' + String(input.todoTotal ?? 0)
        + '|' + String(input.runningCount ?? 1) + '|' + String(input.progress ?? 0)
        + '|' + (input.privacy === true ? '1' : '0') + '|' + (input.failed === true ? '1' : '0')
        + (phase === 'running' ? '|f' + String(input.frame ?? 0) : '');
      if (LiveViewService.started && key === LiveViewService.lastKey) return;
      await LiveViewService.sync(input, key);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '实况窗状态同步失败：%{public}s', (e as BusinessError).message ?? String(e));
    } finally {
      LiveViewService.ticking = false;
      LiveViewService.arm(nextMs);
    }
  }

  /** 宿主状态 → 统一设计输入（所有字段缺失时都有安全兜底，不把 undefined 交给系统校验）。 */
  private static taskInput(status: FloatingStatus, phase: string): LiveViewDesignInput {
    const privacy: boolean = status.privacy === true;
    const title: string = typeof status.sessionTitle === 'string' ? status.sessionTitle.trim() : '';
    const todoTitle: string = typeof status.todoTitle === 'string' ? status.todoTitle.trim() : '';
    const toolName: string = typeof status.toolName === 'string' ? status.toolName.trim() : '';
    const approvalTool: string = typeof status.approvalTool === 'string' ? status.approvalTool.trim() : '';
    const toolAction: string = LiveViewDesign.actionLabel(toolName);
    const action: string = todoTitle.length > 0 ? todoTitle : toolAction;
    let startAt: number = 0;
    if (typeof status.taskStartedAt === 'number' && status.taskStartedAt > 0) startAt = status.taskStartedAt;
    else if (typeof status.runningSince === 'number' && status.runningSince > 0) startAt = status.runningSince;
    else if (typeof status.approvalSince === 'number' && status.approvalSince > 0) startAt = status.approvalSince;
    const elapsedMs: number = startAt > 0 ? Math.max(0, Date.now() - startAt) : 0;
    const todoDone: number = typeof status.todoDone === 'number' ? status.todoDone : 0;
    const todoTotal: number = typeof status.todoTotal === 'number' ? status.todoTotal : 0;
    let progress: number = typeof status.progress === 'number' ? status.progress : 0;
    if (phase === 'done') progress = 100;
    else if (phase === 'waiting' && progress <= 0) progress = 50;
    else if (phase === 'running' && progress <= 0) progress = todoTotal > 0 ? Math.round((todoDone * 100) / Math.max(1, todoTotal)) : 15;
    const durationMs: number = typeof status.durationMs === 'number' ? status.durationMs : 0;
    const frame: number = phase === 'running' ? LiveViewService.animFrame : 0;
    if (phase === 'running') {
      LiveViewService.animFrame = (LiveViewService.animFrame + 1) % 4;
    }
    return {
      phase: phase,
      title: privacy ? 'DSHM' : title,
      action: action,
      toolName: toolName,
      todoDone: todoDone,
      todoTotal: todoTotal,
      runningCount: typeof status.running === 'number' ? status.running : 1,
      elapsedMs: elapsedMs,
      durationMs: durationMs,
      progress: progress,
      failed: status.failed === true,
      privacy: privacy,
      accentHex: typeof status.bgColor === 'string' ? status.bgColor : undefined,
      approvalTool: approvalTool,
      approvalReason: typeof status.approvalReason === 'string' ? status.approvalReason : '',
      frame: frame
    };
  }

  /** 串行同步：创建/更新一帧。版本号被拒时加版本重试（最多 3 次）。 */
  private static async sync(input: LiveViewDesignInput, key: string): Promise<void> {
    for (let attempt: number = 0; attempt < 3; attempt++) {
      LiveViewService.seq = LiveViewService.seq + 1;
      const click: WantAgent | undefined = await LiveViewService.buildWantAgent();
      const view: liveViewManager.LiveView = LiveViewDesign.build(LIVE_ID, LiveViewService.seq, input, click);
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
          const click: WantAgent | undefined = await LiveViewService.buildWantAgent();
          const view: liveViewManager.LiveView = LiveViewDesign.build(LIVE_ID, LiveViewService.seq, {
            phase: 'end',
            accentHex: '#1769df'
          }, click);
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
