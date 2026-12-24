/**
 * 详情栏分区（D3 §3.6）：从**真实轨迹**派生「工具 / 子代理 / 交付物 / 目标 / 任务」。
 *
 * 【为什么必须派生，不能是固定几行】
 *   旧实现这里是 `stubDetailSections()`：固定的「read · 成功 · 42ms」「reviewer · 26s」
 *   等示例行。它在**任何**会话里都显示同样内容，包括空会话——
 *   于是「这个会话调了哪些工具」这个问题得到的是**别人会话的答案**。
 *   详情栏的全部价值就是回答这个问题，编造它等于把这一栏变成装饰。
 *
 * 【为什么只取尾部若干条】轨迹可以很长，而详情栏是**摘要**。
 *   `count` 给真实总数（用户知道有多少），`lines` 给最近若干条（用户知道最近发生了什么）。
 *   只给尾部而不给总数会让用户以为「就这么多」；只给总数而不给内容则等于没说。
 *
 * 【为什么给 `kind` 机器字段】标题已经是本地化资源（`ResourceStr`），
 *   视图不能再拿显示文案当标识（`title === '工具调用'` 会在英文下全部失效）。
 *   因此每区带一个稳定的 `kind`，折叠态 / 图标 / 行点击都按它判定。
 */

import { formatBytes, formatDuration, toolStateLabel } from './Present';
import { TrajectoryItem, TrajectoryKind } from './Trajectory';

/** 详情栏分区的稳定标识（与显示标题解耦，禁止用本地化文案做比较） */
export enum DetailKind {
  TOOL = 'tool',
  SUBAGENT = 'subagent',
  DELIVERABLE = 'deliverable',
  GOAL = 'goal',
  JOB = 'job',
}

/**
 * 一行摘要：`parts` 按顺序拼接即为该行正文。
 *
 * 模型层没有 UI 上下文，解析不了 `Resource`，也无法把多个 `Resource` 拼成字符串，
 * 所以只带出已本地化的片段，由视图解析后拼接（与 `SettingEditors` 的 `hintParts` 同一做法）。
 * 片段之间自带分隔符（「 · 」），因此拼接时不需要再加连接词。
 */
export interface DetailLine {
  parts: ResourceStr[];
}

/** 详情栏分区 */
export interface DetailSection {
  /** 稳定标识（视图判定用，不随语言变化） */
  kind: DetailKind;
  title: ResourceStr;
  /** 真实条数（0 = 显示空态） */
  count: number;
  /** 每行摘要（最多 `DETAIL_LINE_LIMIT` 行，取最近者） */
  lines: DetailLine[];
  /** 空态说明（D3 §4：空态要说明「可以做什么」） */
  emptyHint: ResourceStr;
}

/** 每区最多展示的行数 */
const DETAIL_LINE_LIMIT: number = 8;

/** 五个分区：该区关心的条目类型 + 展示顺序 */
interface SectionSpec {
  kind: DetailKind;
  trajectory: TrajectoryKind;
  /** 是否反向展示（最近在上） */
  newestFirst: boolean;
}

const SECTION_SPECS: SectionSpec[] = [
  { kind: DetailKind.TOOL, trajectory: TrajectoryKind.TOOL, newestFirst: true },
  { kind: DetailKind.SUBAGENT, trajectory: TrajectoryKind.SUBAGENT, newestFirst: true },
  { kind: DetailKind.DELIVERABLE, trajectory: TrajectoryKind.DELIVERABLE, newestFirst: false },
  { kind: DetailKind.GOAL, trajectory: TrajectoryKind.GOAL, newestFirst: false },
  { kind: DetailKind.JOB, trajectory: TrajectoryKind.JOB, newestFirst: true }
];

/** 分区标题（按稳定 kind 取资源） */
function detailTitleOf(kind: DetailKind): Resource {
  if (kind === DetailKind.TOOL) {
    return $r('app.string.model_detail_tool_call');
  }
  if (kind === DetailKind.SUBAGENT) {
    return $r('app.string.model_detail_subagent');
  }
  if (kind === DetailKind.DELIVERABLE) {
    return $r('app.string.model_detail_deliverable');
  }
  if (kind === DetailKind.GOAL) {
    return $r('app.string.model_detail_goal');
  }
  return $r('app.string.model_detail_job');
}

/** 分区空态说明（按稳定 kind 取资源） */
function detailEmptyHintOf(kind: DetailKind): Resource {
  if (kind === DetailKind.TOOL) {
    return $r('app.string.model_detail_tool_empty');
  }
  if (kind === DetailKind.SUBAGENT) {
    return $r('app.string.model_detail_subagent_empty');
  }
  if (kind === DetailKind.DELIVERABLE) {
    return $r('app.string.model_detail_deliverable_empty');
  }
  if (kind === DetailKind.GOAL) {
    return $r('app.string.model_detail_goal_empty');
  }
  return $r('app.string.model_detail_job_empty');
}

/**
 * 从轨迹派生分区。
 *
 * 纯函数：同样的轨迹必然得到同样的分区（不依赖「当前时间」等外部状态），
 * 因此可以直接单测，也可以在多次渲染间复用。
 */
export function projectDetailSections(trajectory: TrajectoryItem[]): DetailSection[] {
  const out: DetailSection[] = [];
  for (let s = 0; s < SECTION_SPECS.length; s++) {
    const spec: SectionSpec = SECTION_SPECS[s];
    const matched: TrajectoryItem[] = [];
    for (let i = 0; i < trajectory.length; i++) {
      if (trajectory[i].kind === spec.trajectory) {
        matched.push(trajectory[i]);
      }
    }
    // 轨迹本身按时间递增排列；`newestFirst` 只影响「取哪几条」。
    const start: number = spec.newestFirst && matched.length > DETAIL_LINE_LIMIT
      ? matched.length - DETAIL_LINE_LIMIT : 0;
    const stop: number = spec.newestFirst ? matched.length
      : Math.min(matched.length, DETAIL_LINE_LIMIT);
    const lines: DetailLine[] = [];
    for (let i = start; i < stop; i++) {
      const line: DetailLine = summarize(matched[i]);
      if (line.parts.length > 0) {
        lines.push(line);
      }
    }
    out.push({
      kind: spec.kind,
      title: detailTitleOf(spec.kind),
      count: matched.length,
      lines: lines,
      emptyHint: detailEmptyHintOf(spec.kind)
    });
  }
  return out;
}

/** 单条轨迹的摘要行（按类型取该类型真正有意义的字段） */
function summarize(item: TrajectoryItem): DetailLine {
  const parts: ResourceStr[] = [];
  if (item.kind === TrajectoryKind.TOOL) {
    parts.push(item.toolName.length > 0 ? item.toolName : $r('app.string.model_detail_unnamed_tool'));
    parts.push(' · ');
    parts.push(toolStateLabel(item.toolState));
    appendElapsed(parts, item.elapsedMs);
    return { parts: parts };
  }
  if (item.kind === TrajectoryKind.SUBAGENT) {
    parts.push(item.subagentName.length > 0 ? item.subagentName : $r('app.string.model_detail_unnamed_subagent'));
    if (item.toolState !== undefined) {
      parts.push(' · ');
      parts.push(toolStateLabel(item.toolState));
    }
    appendElapsed(parts, item.elapsedMs);
    return { parts: parts };
  }
  if (item.kind === TrajectoryKind.DELIVERABLE) {
    parts.push(item.fileName.length > 0 ? item.fileName : item.title);
    if (item.fileSize > 0) {
      parts.push(' · ');
      parts.push(formatBytes(item.fileSize));
    }
    return { parts: parts };
  }
  // GOAL / JOB
  parts.push(item.title.length > 0 ? item.title : $r('app.string.model_detail_untitled'));
  if (item.progress.length > 0) {
    parts.push(' · ');
    parts.push(item.progress);
  } else if (item.percent >= 0) {
    parts.push(' · ');
    parts.push(`${item.percent}%`);
  }
  return { parts: parts };
}

/** 耗时后缀（0 = 不显示；不显示比显示「0ms」诚实） */
function appendElapsed(parts: ResourceStr[], ms: number): void {
  if (ms > 0) {
    parts.push(' · ');
    parts.push(formatDuration(ms));
  }
}
