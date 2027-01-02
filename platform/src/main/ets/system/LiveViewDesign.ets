/**
 * 实况窗（Live View Kit）统一视觉与内容构建器（2026-12-30 重构，参照华为开发者联盟官方样例）。
 *
 * 官方「即时配送 / 计时」样例的视觉配方：
 *   · 固定区：会话标题 + 当前动作 / 状态 + 已运行时间（强调色只给关键值）；
 *   · 辅助区（extensionData）：右侧展示 44vp 鲸鱼娘插画（运行 / 授权盾牌 / 完成 / 失败）；
 *   · 扩展区：进度可视化模板，点状进度线 + 20vp 彩色圆形节点图标（蓝=已完成，灰=未完成）
 *     + 鲸鱼娘指示角色直接落在进度位置上（进度到哪，她就在哪）；
 *   · 胶囊：居中挖孔设备由系统渲染，运行中计时胶囊、待授权/完成文本胶囊；
 *   · 配色沿用官方示例：品牌蓝 #0A59F7 负责正文强调与进度，完成绿、失败红、待授权琥珀。
 *
 * 鲸鱼娘素材来自 MIT 许可的 dsh-pet（Copyright (c) 2026 PC2005-cloud），
 * 见 third_party/dsh-pet/NOTICE.md；运行帧在 96px 透明画布上由系统按进度定位。
 *
 * 卡片底板/毛玻璃由系统实况窗材质提供，不伪造自定义材质；只在系统允许的模板字段内
 * 做视觉与信息编排。API 24/26 的 aliveTime / lifeCycleMode / nodeIcons 均按版本门槛下发。
 */
import { liveViewManager } from '@kit.LiveViewKit';
import { WantAgent } from '@kit.AbilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';

export const LIVEVIEW_FIXED_ID: number = 7300;
/** 系统兜底存活上限（秒，范围 15–28800）。 */
export const LIVEVIEW_ALIVE_TIME_S: number = 28800;
/** 胶囊图标：rawfile 根目录；白色品牌标，由系统叠加品牌色圆形底板。 */
const CAPSULE_ICON: string = 'dshm_live_capsule.png';
/** 官方样例式圆形节点图标（20vp；蓝=已完成/进行中，灰=未完成）。 */
const NODE_TASK_BLUE: string = 'dshm_live_node_task_blue.png';
const NODE_TASK_GRAY: string = 'dshm_live_node_task_gray.png';
const NODE_RUN_BLUE: string = 'dshm_live_node_run_blue.png';
const NODE_RUN_GRAY: string = 'dshm_live_node_run_gray.png';
const NODE_DONE_BLUE: string = 'dshm_live_node_done_blue.png';
const NODE_DONE_GRAY: string = 'dshm_live_node_done_gray.png';
/** 进度线上的鲸鱼娘（侧面奔跑帧循环，系统按 progress 定位）；待授权时停在原地举盾。 */
const WHALE_RUN_0: string = 'dshm_live_whale_run_0.png';
const WHALE_RUN_1: string = 'dshm_live_whale_run_1.png';
const WHALE_RUN_2: string = 'dshm_live_whale_run_2.png';
const WHALE_RUN_3: string = 'dshm_live_whale_run_3.png';
const WHALE_WAIT: string = 'dshm_live_whale_wait.png';
/** 右侧插画（44vp 辅助区）：鲸鱼娘运行 / 授权 / 完成 / 失败状态。 */
const ILL_WHALE_RUN: string = 'dshm_live_ill_whale_run.png';
const ILL_WHALE_AUTH: string = 'dshm_live_ill_whale_auth.png';
const ILL_WHALE_DONE: string = 'dshm_live_ill_whale_done.png';
const ILL_WHALE_FAIL: string = 'dshm_live_ill_whale_fail.png';
const ACCENT_BLUE: string = '#0A59F7';
const ACCENT_WAITING: string = '#D97706';
const ACCENT_DONE: string = '#1E9B62';
const ACCENT_FAILED: string = '#C93B3B';
const HEX6_RE: RegExp = /^#[0-9a-fA-F]{6}$/;
const TIMER_PLACEHOLDER: string = '${placeholder.timer}';

export interface LiveViewDesignInput {
  phase: string;
  title?: string;
  /** 当前具体动作（todo/write 当前项或已映射的工具动作）。 */
  action?: string;
  toolName?: string;
  todoDone?: number;
  todoTotal?: number;
  runningCount?: number;
  elapsedMs?: number;
  durationMs?: number;
  progress?: number;
  failed?: boolean;
  privacy?: boolean;
  accentHex?: string;
  approvalTool?: string;
  approvalReason?: string;
  /** 运行帧序号（0..3）：客户端轮询时循环切换鲸鱼娘奔跑姿态。 */
  frame?: number;
  mute?: boolean;
  keepTime?: number;
}

export class LiveViewDesign {
  /** 工具名 → 鸿蒙用户能一眼看懂的中文动作。未知工具不编造，只显示精简原名。 */
  static actionLabel(toolName: string): string {
    const raw: string = typeof toolName === 'string' ? toolName.trim() : '';
    if (raw.length === 0) return '';
    const n: string = raw.toLowerCase();
    if (/apply_patch|patch/.test(n)) return '应用代码修改';
    if (/bash|shell|terminal|exec|command|run_code|python|node|powershell/.test(n)) return '运行命令';
    if (/write|create|save/.test(n)) return '写入文件';
    if (/edit|replace|modify/.test(n)) return '修改文件';
    if (/read|open|cat|view/.test(n)) return '读取文件';
    if (/glob|grep|search|find|list_dir|^ls$/.test(n)) return '搜索文件';
    if (/web|fetch|http|browser/.test(n)) return '查询网页';
    if (/todo|plan/.test(n)) return '更新任务清单';
    if (/computer|device|cua|screen|click|tap|adb|hdc/.test(n)) return '操作设备';
    if (/agent|subagent|delegate/.test(n)) return '调用子代理';
    if (/image|vision|camera|photo|ocr/.test(n)) return '处理图片';
    if (/remove|delete|drop/.test(n)) return '删除文件';
    if (/ask|question/.test(n)) return '向你确认';
    return raw.length <= 12 ? raw : '调用工具';
  }

  static formatDuration(ms: number): string {
    const total: number = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
    const h: number = Math.floor(total / 3600);
    const m: number = Math.floor((total % 3600) / 60);
    const s: number = total % 60;
    const mm: string = String(m).padStart(2, '0');
    const ss: string = String(s).padStart(2, '0');
    return h > 0 ? String(h) + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  /** 短文本：卡片固定区截断由系统兜底，这里先压掉换行与过长尾巴，避免挤掉状态。 */
  static clip(text: string, maxChars: number): string {
    const clean: string = (typeof text === 'string' ? text : '').replace(/\s+/g, ' ').trim();
    const limit: number = maxChars > 0 ? maxChars : 1;
    if (clean.length <= limit) return clean;
    return clean.slice(0, limit - 1) + '…';
  }

  private static clampPercent(value: number | undefined): number {
    const n: number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
    return Math.max(0, Math.min(100, n));
  }

  private static argb(hex6: string, alpha: string): string {
    const base: string = HEX6_RE.test(hex6) ? hex6.slice(1).toUpperCase() : ACCENT_BLUE.slice(1).toUpperCase();
    return '#' + alpha.toUpperCase() + base;
  }

  private static whaleRunFrame(frame: number | undefined): string {
    const n: number = typeof frame === 'number' && Number.isFinite(frame) ? Math.round(Math.abs(frame)) : 0;
    const frames: string[] = [WHALE_RUN_0, WHALE_RUN_1, WHALE_RUN_2, WHALE_RUN_3];
    return frames[n % frames.length];
  }

  /** 按进度切换官方样例式节点图标：蓝=已完成/当前，灰=未到达。 */
  private static nodeIcons(progress: number, phase: string): string[] {
    if (phase === 'end') return [NODE_TASK_GRAY, NODE_RUN_GRAY, NODE_DONE_GRAY];
    if (progress >= 100 || phase === 'done') return [NODE_TASK_BLUE, NODE_RUN_BLUE, NODE_DONE_BLUE];
    if (progress >= 45) return [NODE_TASK_BLUE, NODE_RUN_BLUE, NODE_DONE_GRAY];
    return [NODE_TASK_BLUE, NODE_RUN_GRAY, NODE_DONE_GRAY];
  }

  static build(id: number, sequence: number, input: LiveViewDesignInput,
    clickAction?: WantAgent): liveViewManager.LiveView {
    const phase: string = input.phase;
    const privacy: boolean = input.privacy === true;
    const rawTitle: string = typeof input.title === 'string' ? input.title.trim() : '';
    const actionRaw: string = typeof input.action === 'string' ? input.action.trim() : '';
    const title: string = privacy
      ? 'DSHM'
      : (rawTitle.length > 0 ? rawTitle
        : (actionRaw.length > 0 ? LiveViewDesign.clip(actionRaw, 20)
          : (LiveViewDesign.actionLabel(input.toolName ?? '') || 'DSHM')));
    const elapsedMs: number = Math.max(0, Number(input.elapsedMs) || 0);
    const durationMs: number = Math.max(0, Number(input.durationMs) || 0);
    const todoTotal: number = Math.max(0, Math.round(Number(input.todoTotal) || 0));
    const todoDone: number = Math.max(0, Math.min(todoTotal, Math.round(Number(input.todoDone) || 0)));
    const runningCount: number = Math.max(1, Math.round(Number(input.runningCount) || 1));
    const keepTime: number = Math.max(0, Math.min(3600, Math.round(Number(input.keepTime) || 0)));
    const brandBlue: string = ACCENT_BLUE;

    let accentHex: string = brandBlue;
    let lineHex: string = ACCENT_BLUE;
    let content: liveViewManager.RichText[] = [];
    let illustration: string = '';
    let indicatorIcon: string = '';
    let capsule: liveViewManager.TextCapsule | liveViewManager.TimerCapsule;
    let timer: liveViewManager.LiveViewTimer | undefined = undefined;
    let progress: number = LiveViewDesign.clampPercent(input.progress);
    let mute: boolean = true;
    let showIndicator: boolean = false;

    if (phase === 'running') {
      accentHex = brandBlue;
      lineHex = brandBlue;
      const actionText: string = privacy
        ? '执行任务'
        : (LiveViewDesign.clip(actionRaw, 16).length > 0
          ? LiveViewDesign.clip(actionRaw, 16)
          : (LiveViewDesign.actionLabel(input.toolName ?? '') || '思考分析'));
      content = [
        { text: '正在 ' },
        { text: actionText, textColor: LiveViewDesign.argb(accentHex, 'FF') },
        { text: ' | ' },
        { text: '已运行 ' },
        { text: TIMER_PLACEHOLDER, textColor: LiveViewDesign.argb(accentHex, 'FF') }
      ];
      if (!privacy && todoTotal > 0 && runningCount === 1) {
        content.push({ text: ' · ' });
        content.push({ text: String(todoDone) + '/' + String(todoTotal), textColor: LiveViewDesign.argb(accentHex, 'FF') });
      } else if (runningCount > 1) {
        content.push({ text: ' · ' });
        content.push({ text: String(runningCount) + '个任务', textColor: LiveViewDesign.argb(accentHex, 'FF') });
      }
      illustration = ILL_WHALE_RUN;
      indicatorIcon = LiveViewDesign.whaleRunFrame(input.frame);
      const capsuleTask: string = privacy
        ? '执行中'
        : (rawTitle.length > 0 ? LiveViewDesign.clip(rawTitle, 6)
          : (LiveViewDesign.clip(actionRaw, 6) || '执行中'));
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TIMER,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: LiveViewDesign.argb(accentHex, 'FF'),
        time: elapsedMs,
        isCountdown: false,
        isPaused: false,
        content: capsuleTask
      };
      timer = { time: elapsedMs, isCountdown: false, isPaused: false };
      if (progress <= 0) progress = todoTotal > 0 ? 0 : 15;
      showIndicator = progress < 100;
      mute = typeof input.mute === 'boolean' ? input.mute : true;
    } else if (phase === 'waiting') {
      accentHex = ACCENT_WAITING;
      lineHex = ACCENT_BLUE;
      const approvalLabel: string = LiveViewDesign.actionLabel(input.approvalTool ?? '')
        || LiveViewDesign.actionLabel(input.toolName ?? '') || '操作授权';
      const shown: string = privacy ? '需要你的授权' : LiveViewDesign.clip(approvalLabel, 14);
      content = [
        { text: '需要授权 ' },
        { text: shown, textColor: LiveViewDesign.argb(accentHex, 'FF') },
        { text: ' | ' },
        { text: '已运行 ' },
        { text: TIMER_PLACEHOLDER, textColor: LiveViewDesign.argb(accentHex, 'FF') }
      ];
      illustration = ILL_WHALE_AUTH;
      indicatorIcon = WHALE_WAIT;
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: LiveViewDesign.argb(accentHex, 'FF'),
        title: '待授权',
        content: privacy ? 'DSHM' : LiveViewDesign.clip(approvalLabel, 6)
      };
      timer = { time: elapsedMs, isCountdown: false, isPaused: false };
      if (progress <= 0) progress = 50;
      showIndicator = progress < 100;
      mute = typeof input.mute === 'boolean' ? input.mute : false;
    } else if (phase === 'done') {
      const failed: boolean = input.failed === true;
      accentHex = failed ? ACCENT_FAILED : ACCENT_DONE;
      lineHex = accentHex;
      const resultText: string = failed ? '任务失败' : '任务完成';
      content = [{ text: resultText, textColor: LiveViewDesign.argb(accentHex, 'FF') }];
      if (durationMs > 0) {
        content.push({ text: ' | 用时 ' });
        content.push({ text: LiveViewDesign.formatDuration(durationMs), textColor: LiveViewDesign.argb(accentHex, 'FF') });
      }
      illustration = failed ? ILL_WHALE_FAIL : ILL_WHALE_DONE;
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: 1,
        icon: CAPSULE_ICON,
        backgroundColor: LiveViewDesign.argb(accentHex, 'FF'),
        title: failed ? '失败' : '完成',
        content: privacy ? 'DSHM' : LiveViewDesign.clip(rawTitle.length > 0 ? rawTitle : 'DSHM', 6)
      };
      progress = 100;
      showIndicator = false;
      mute = typeof input.mute === 'boolean' ? input.mute : true;
    } else {
      accentHex = brandBlue;
      lineHex = brandBlue;
      content = [{ text: '任务已结束' }];
      capsule = {
        type: liveViewManager.CapsuleType.CAPSULE_TYPE_TEXT,
        status: -1,
        icon: CAPSULE_ICON,
        backgroundColor: LiveViewDesign.argb(accentHex, 'FF'),
        title: '已结束',
        content: 'DSHM'
      };
      progress = 0;
      showIndicator = false;
      mute = true;
    }

    const progressLayout: liveViewManager.ProgressLayout = {
      layoutType: liveViewManager.LayoutType.LAYOUT_TYPE_PROGRESS,
      progress: progress,
      color: LiveViewDesign.argb(lineHex, 'FF'),
      indicatorType: showIndicator
        ? liveViewManager.IndicatorType.INDICATOR_TYPE_OVERLAY
        : liveViewManager.IndicatorType.INDICATOR_TYPE_UNDISPLAYED,
      lineType: liveViewManager.LineType.LINE_TYPE_DOTTED_LINE,
      nodeIcons: LiveViewDesign.nodeIcons(progress, phase)
    };
    if (showIndicator && indicatorIcon.length > 0) {
      progressLayout.indicatorIcon = indicatorIcon;
    }
    const primary: liveViewManager.PrimaryData = {
      title: title,
      content: content,
      keepTime: keepTime,
      layoutData: progressLayout
    };
    if (illustration.length > 0) {
      primary.extensionData = {
        type: liveViewManager.ExtensionType.EXTENSION_TYPE_ICON,
        pic: illustration
      };
      if (clickAction !== undefined) primary.extensionData.clickAction = clickAction;
    }
    if (clickAction !== undefined) primary.clickAction = clickAction;

    const api: number = deviceInfo.sdkApiVersion;
    if (api >= 24) {
      primary.aliveTime = LIVEVIEW_ALIVE_TIME_S;
    }
    const view: liveViewManager.LiveView = {
      id: id,
      event: 'PROGRESS',
      sequence: sequence,
      isMute: mute,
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
}
