/**
 * 呈现层纯函数（无 UI 依赖，可单测）。
 *
 * 这些函数把模型值翻译成界面文字，是 D3 §4「状态与文案规范」与 §3 各表格的实现依据。
 */

import { PendingKind, PendingItem, RiskLevel, ToolState, TrajectoryItem, TrajectoryKind } from './Trajectory';

/** 相对时间（D3 §3.1） */
export function relativeTime(atMs: number, nowMs: number): string {
  if (atMs <= 0) {
    return '';
  }
  const diff = nowMs - atMs;
  if (diff < 60 * 1000) {
    return 'now';
  }
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < hour) {
    return `${Math.floor(diff / minute)}m`;
  }
  if (diff < day) {
    return `${Math.floor(diff / hour)}h`;
  }
  if (diff < 30 * day) {
    return `${Math.floor(diff / day)}d`;
  }
  return formatDate(atMs);
}

/**
 * 相对时间的可渲染结果：一分钟以内用资源里的「刚刚」/ "now"，其余沿用 `relativeTime`。
 *
 * `relativeTime` 是纯计算函数（有 fixture 覆盖），拿不到资源环境；而 `'now'` 是英文字面量，
 * 中文界面上会直接露出来。这里只在最近一分钟这一档做替换，其余档位是数字模板，跨语言成立。
 */
export function relativeTimeText(atMs: number, nowMs: number): ResourceStr {
  if (atMs > 0 && nowMs - atMs < 60 * 1000) {
    return $r('app.string.desktop_sidebar_time_now');
  }
  return relativeTime(atMs, nowMs);
}

/** 绝对日期 YYYY-MM-DD */
export function formatDate(atMs: number): string {
  const d: Date = new Date(atMs);
  const y: number = d.getFullYear();
  const m: number = d.getMonth() + 1;
  const day: number = d.getDate();
  return `${y}-${pad2(m)}-${pad2(day)}`;
}

/** 时钟 HH:MM */
export function formatClock(atMs: number): string {
  const d: Date = new Date(atMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * 消息时间戳：同一天只给 HH:MM，同年给 M/D HH:MM，跨年给 YYYY/M/D HH:MM。
 *
 * WebUI 的 message-chrome 按这三档同理（同一屏里跨天的消息不能都读成钟点）。
 * 月份与日期用数字而非资源里的「年月日」字样：资源只有中文与英文两套，其余语种会
 * 回退成中文，数字模板对每种语言都成立。
 */
export function formatStamp(atMs: number, nowMs: number): string {
  if (atMs <= 0) {
    return '';
  }
  const at: Date = new Date(atMs);
  const now: Date = new Date(nowMs);
  const clock: string = formatClock(atMs);
  const sameDay: boolean = at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  if (sameDay) {
    return clock;
  }
  const monthDay: string = `${at.getMonth() + 1}/${at.getDate()}`;
  if (at.getFullYear() === now.getFullYear()) {
    return `${monthDay} ${clock}`;
  }
  return `${at.getFullYear()}/${monthDay} ${clock}`;
}

function pad2(v: number): string {
  return v < 10 ? `0${v}` : `${v}`;
}

/** 耗时（D3 §3.2「已思考 N 秒」/ §3.3 耗时列） */
export function formatDuration(ms: number): string {
  if (ms <= 0) {
    return '';
  }
  if (ms < 1000) {
    return `${ms} ms`;
  }
  if (ms < 60 * 1000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const totalSeconds: number = Math.floor(ms / 1000);
  const minutes: number = Math.floor(totalSeconds / 60);
  const seconds: number = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

/** 文件大小 */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return '';
  }
  const kb: number = 1024;
  if (bytes < kb) {
    return `${bytes} B`;
  }
  if (bytes < kb * kb) {
    return `${(bytes / kb).toFixed(1)} KB`;
  }
  return `${(bytes / (kb * kb)).toFixed(1)} MB`;
}

/** 工具状态徽标文字（D3 §3.3） */
export function toolStateLabel(state: ToolState): ResourceStr {
  if (state === ToolState.PENDING) {
    return $r('app.string.model_tool_state_pending');
  }
  if (state === ToolState.RUNNING) {
    return $r('app.string.model_tool_state_running');
  }
  if (state === ToolState.SUCCESS) {
    return $r('app.string.model_tool_state_success');
  }
  if (state === ToolState.FAILED) {
    return $r('app.string.model_tool_state_failed');
  }
  return $r('app.string.model_tool_state_rejected');
}

/** 工具状态是否属于「需要注意」的状态（决定是否默认展开结果） */
export function toolStateIsProblem(state: ToolState): boolean {
  return state === ToolState.FAILED || state === ToolState.REJECTED;
}

/** 大输出阈值（D3 §3.3：> 8 KB 只显示首 2 KB） */
export const LARGE_OUTPUT_BYTES: number = 8 * 1024;
export const LARGE_OUTPUT_PREVIEW: number = 2 * 1024;

/** 按 D3 §3.3 截断输出 */
export interface OutputPreview {
  shown: string;
  truncated: boolean;
  totalLength: number;
}

export function previewOutput(output: string): OutputPreview {
  if (output.length <= LARGE_OUTPUT_PREVIEW) {
    return { shown: output, truncated: false, totalLength: output.length };
  }
  return {
    shown: output.substring(0, LARGE_OUTPUT_PREVIEW),
    truncated: true,
    totalLength: output.length
  };
}

/** 待决聚合页排序键（D3 §3.7：危险动作 > 普通审批 > 提问 > 完成通知，再按时间） */
export function pendingSortKey(item: PendingItem): number {
  if (item.kind === PendingKind.APPROVAL) {
    if (item.risk === RiskLevel.DANGEROUS) {
      return 0;
    }
    if (item.risk === RiskLevel.ELEVATED) {
      return 1;
    }
    return 2;
  }
  return 3;
}

/** 按 D3 §3.7 排序（返回新数组，不改原数组） */
export function sortPending(items: PendingItem[]): PendingItem[] {
  const copy: PendingItem[] = items.slice();
  copy.sort((a: PendingItem, b: PendingItem) => {
    const ka: number = pendingSortKey(a);
    const kb: number = pendingSortKey(b);
    if (ka !== kb) {
      return ka - kb;
    }
    return a.at - b.at;
  });
  return copy;
}

/** 风险等级文案 */
export function riskLabel(risk: RiskLevel): ResourceStr {
  if (risk === RiskLevel.DANGEROUS) {
    return $r('app.string.model_risk_high');
  }
  if (risk === RiskLevel.ELEVATED) {
    return $r('app.string.model_risk_elevated');
  }
  return $r('app.string.model_risk_regular');
}

/** 轨迹条目的无障碍朗读文本（D3 §7）：片段按顺序拼接，视图解析后朗读 */
export function speakable(item: TrajectoryItem): ResourceStr[] {
  const parts: ResourceStr[] = [];
  if (item.kind === TrajectoryKind.MESSAGE) {
    const len: number = item.body.length;
    const head: string = item.body.length > 60 ? `${item.body.substring(0, 60)}…` : item.body;
    parts.push(item.speaker === 'user'
      ? $r('app.string.model_speak_message_user', head, len)
      : $r('app.string.model_speak_message_assistant', head, len));
    return parts;
  }
  if (item.kind === TrajectoryKind.TOOL) {
    parts.push($r('app.string.model_speak_tool_word'));
    parts.push(' ');
    parts.push(item.toolName);
    parts.push($r('app.string.model_speak_state_prefix'));
    parts.push(toolStateLabel(item.toolState));
    return parts;
  }
  if (item.kind === TrajectoryKind.SUBAGENT) {
    parts.push($r('app.string.model_speak_subagent', item.subagentName));
    return parts;
  }
  if (item.kind === TrajectoryKind.DELIVERABLE) {
    parts.push($r('app.string.model_speak_deliverable', item.fileName));
    return parts;
  }
  if (item.kind === TrajectoryKind.REASONING) {
    parts.push($r('app.string.model_speak_reasoning'));
    return parts;
  }
  if (item.kind === TrajectoryKind.ERROR) {
    parts.push($r('app.string.model_speak_error', item.body));
    return parts;
  }
  parts.push(item.title.length > 0 ? item.title : $r('app.string.model_speak_item'));
  return parts;
}

/** 会话列表项的副信息行（D3 §3.1） */
export function sessionSubtitle(workspace: string, updatedAt: number, nowMs: number): ResourceStr {
  const raw: string = relativeTime(updatedAt, nowMs);
  if (raw.length === 0) {
    return workspace;
  }
  const time: ResourceStr = relativeTimeText(updatedAt, nowMs);
  if (workspace.length === 0) {
    return time;
  }
  return $r('app.string.model_session_subtitle', workspace, time);
}
