/**
 * 桌面壳的帧节奏采样器（**仅在 DEBUG 构建武装**）。
 *
 * 【为什么需要】长会话（2 万 / 6 万步）的性能判据里，「帧间隔 p95」「主线程阻塞」
 * 一直只能靠外部 `hitrace` + 仓内分析器事后圈窗（见 `docs/native-workbench.md` 的性能段），
 * 应用内没有常驻读数。本类补的就是这一条：`displaySync` 的 vsync 节拍给帧间隔，
 * 主窗 `frameMetricsMeasured` 给手势/布局分段，按 5 s 窗聚合成一行 JSONL。
 *
 * 【口径三条，别混用】
 *   1. `displaySync` 的 `timestamp` 是 **vsync 到达时刻**（ns），相邻差 = 帧间隔；
 *   2. `FrameMetrics.inputHandlingDuration` / `layoutMeasureDuration` 是 **ns**，
 *      只在「客户端 UI 内容重绘」时触发（页面跳转 / 响应式组件交互等），空闲不触发；
 *      因此它的样本数天然少于帧样本，报告里单列 `metrics` 计数，不能拿它当帧总数；
 *   3. 本类是 **ArkTS 主线程** 读数，与 ArkWeb 页面 rAF、hitrace 的 RenderService 上屏栅栏
 *      是三个不同口径，结论不能互相替代。
 *
 * 【不碰的东西】
 *   - 不加权限：`@ohos.graphics.displaySync` 与 `window.on('frameMetricsMeasured')`
 *     的 d.ts 均无 `@permission`，`check-permission-surface` 不吃这条；
 *   - 不加桥方法：完全在 ArkTS 侧，不经 `__DSHM_BRIDGES__`，`check-bridge-methodlist` 不动；
 *   - 不碰业务 DOM / 插件槽：只读度量。
 *
 * 【落点】`<filesDir>/perf-frame-sampler.jsonl`，一个窗口一行（追加写，TRUNC 不参与）。
 * 选文件而不是 hilog：本机 hilog 对本应用 ArkTS 输出不可读（`hilog -D 0xd5d5` 恒 0 行，
 * `hilog -x | grep -i dshm` 却有数千行），文件是主通道，hilog 只做并行兜底。
 *
 * 【每帧成本】回调里只做「减一次 + 压一个数」，排序与序列化都在 5 s 窗口边界上做一次，
 * 单帧不进 I/O、不进字符串拼接（对照 `WebApp.ets` 记的「高频桥调用 → 写放大」事故）。
 */

import { displaySync } from '@kit.ArkGraphics2D';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import fs from '@ohos.file.fs';

const DOMAIN: number = 0xD5D5;
const TAG: string = 'DshFrameSampler';
/** 聚合窗口：5 s 一行。窗口太短会让 I/O 占比变大，太长则看不出长卡顿落在哪一段。 */
const WINDOW_MS: number = 5000;
/** 单窗口保留的帧间隔样本上限（5 s @120Hz ≈ 600 帧，4096 足够且不会让排序变贵）。 */
const FRAME_SAMPLE_LIMIT: number = 4096;
/** 单窗口保留的分段样本上限（重绘帧才有，量本来就小）。 */
const SEGMENT_SAMPLE_LIMIT: number = 1024;
const NANOS_PER_MS: number = 1000000;
/** 采样产物文件名（与其它诊断标记同目录，便于 `hdc file recv` 一次拿走）。 */
const MARKER_FILE: string = 'perf-frame-sampler.jsonl';

/** 一帧的预算：60 Hz 下 16.67 ms；两倍 / 四倍 / 阻塞三档按判据表取。 */
const BUDGET_FRAME_MS: number = 16.67;
const BUDGET_DOUBLE_MS: number = 33.33;
const BUDGET_QUADRUPLE_MS: number = 66.67;
/** 主线程阻塞：>50 ms 可疑、>200 ms 必处理；这里只把「必处理」档单独计数。 */
const BUDGET_BLOCK_MS: number = 200;

/** 一个采样窗口的读数（时长均为毫秒，未取到样本的档记 -1）。 */
export interface DesktopFrameSamplerTick {
  /** 窗口结束时刻（ISO，墙钟；与 ns 时钟的对齐偏差沿用 perf-latency 轮的 ~3 s 教训）。 */
  at: string;
  /** 本窗口的帧数（相邻 vsync 间隔样本数 + 1 的那一档：这里记间隔样本数）。 */
  frames: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /** 超过一帧 / 两帧 / 四帧预算的帧数。 */
  overFrame: number;
  overDouble: number;
  overQuad: number;
  /** 超过 200 ms 的帧数（主线程「必处理」阻塞档）。 */
  overBlock: number;
  /** 手势处理耗时 p95（仅重绘帧有样本）。 */
  inputP95: number;
  /** 布局测量耗时 p95（仅重绘帧有样本）。 */
  layoutP95: number;
  /** `frameMetricsMeasured` 的样本条数。 */
  metrics: number;
  /** 订阅 `frameMetricsMeasured` 的失败次数（801 能力不支持 / 1300002 窗口异常都记这里）。 */
  metricsErrors: number;
}

/** 升序数组里取分位（p ∈ [0,1]）；空数组回 -1，避免把「没样本」写成 0 ms。 */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return -1;
  }
  const index: number = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function countOver(values: number[], limit: number): number {
  let count: number = 0;
  for (let i: number = 0; i < values.length; i++) {
    if (values[i] > limit) {
      count += 1;
    }
  }
  return count;
}

/**
 * 帧节奏采样器。生命周期：`start()` 后每 5 s 落一行，`stop()` 时把残窗补落一行。
 * 同一实例可以 `start → stop → start`，重复 `start` 是 no-op（防前后台抖动时重复订阅）。
 */
export class DesktopFrameSampler {
  private filesDir: string = '';
  private win: window.Window | undefined = undefined;
  /** 最近一次武装时的主窗引用：停采不清它，回前台 `resume()` 要靠它重新订阅。 */
  private windowRef: window.Window | undefined = undefined;
  private sync: displaySync.DisplaySync | undefined = undefined;
  private running: boolean = false;
  private lastTimestampNs: number = 0;
  private windowStartNs: number = 0;
  private frames: number = 0;
  private intervals: number[] = [];
  private inputs: number[] = [];
  private layouts: number[] = [];
  private metrics: number = 0;
  private metricsErrors: number = 0;
  private subscribed: boolean = false;

  private readonly frameCallback: (info: displaySync.IntervalInfo) => void =
    (info: displaySync.IntervalInfo): void => {
      this.onFrame(info);
    };

  private readonly metricsCallback: (metrics: window.FrameMetrics) => void =
    (metrics: window.FrameMetrics): void => {
      this.onFrameMetrics(metrics);
    };

  /**
   * 武装采样。
   * @param filesDir 应用沙箱 filesDir（产物落这里，`hdc file recv` 可取）。
   * @param win 主窗（只有主窗参与采样；会话窗重复武装会盖掉读数）。
   */
  start(filesDir: string, win: window.Window): void {
    if (this.running) {
      return;
    }
    if (filesDir.length === 0 || win === undefined) {
      return;
    }
    this.filesDir = filesDir;
    this.win = win;
    this.windowRef = win;
    this.frames = 0;
    this.intervals = [];
    this.inputs = [];
    this.layouts = [];
    this.metrics = 0;
    this.metricsErrors = 0;
    this.lastTimestampNs = 0;
    this.windowStartNs = 0;
    try {
      const sync: displaySync.DisplaySync = displaySync.create();
      sync.on('frame', this.frameCallback);
      sync.start();
      this.sync = sync;
      this.running = true;
    } catch (err) {
      // displaySync 在极端 syscap 缺失时会抛；采不到就如实记一次失败，不影响启动。
      hilog.warn(DOMAIN, TAG, 'displaySync 武装失败：%{public}s', (err as Error).message);
      return;
    }
    // 分段读数单独一条订阅；能力不支持（801）不致命，帧间隔照采。
    try {
      win.on('frameMetricsMeasured', this.metricsCallback);
      this.subscribed = true;
    } catch (err) {
      this.metricsErrors += 1;
      hilog.warn(DOMAIN, TAG, 'frameMetricsMeasured 订阅失败（帧间隔仍采）：%{public}s',
        (err as Error).message);
    }
    hilog.info(DOMAIN, TAG, '帧采样器已武装（窗口 %{public}d ms）', WINDOW_MS);
  }

  /** 停采，并把残窗补落（后台切换时不能丢最后一段）。 */
  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    const sync: displaySync.DisplaySync | undefined = this.sync;
    this.sync = undefined;
    if (sync !== undefined) {
      try {
        sync.stop();
        sync.off('frame', this.frameCallback);
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'displaySync 停采异常：%{public}s', (err as Error).message);
      }
    }
    const win: window.Window | undefined = this.win;
    this.win = undefined;
    if (win !== undefined && this.subscribed) {
      try {
        win.off('frameMetricsMeasured', this.metricsCallback);
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'frameMetricsMeasured 退订异常：%{public}s', (err as Error).message);
      }
      this.subscribed = false;
    }
    this.flush(0);
    hilog.info(DOMAIN, TAG, '帧采样器已停采');
  }

  /**
   * 回前台恢复采样：复用最近一次武装的主窗引用，不重新 `getMainWindowSync`
   * （无窗阶段重取会抛，且主窗句柄本来就没变）。
   */
  resume(filesDir: string): void {
    if (this.running) {
      return;
    }
    const win: window.Window | undefined = this.windowRef;
    if (win === undefined) {
      return;
    }
    this.start(filesDir, win);
  }

  /** 一帧到期：只记相邻间隔。
   * `targetTimestamp - timestamp` 是「本帧还剩多少余量」，本轮不聚合（判据表里没用它）。
   */
  private onFrame(info: displaySync.IntervalInfo): void {
    if (!this.running) {
      return;
    }
    const now: number = info.timestamp;
    if (this.windowStartNs === 0) {
      this.windowStartNs = now;
      this.lastTimestampNs = now;
      return;
    }
    const deltaNs: number = now - this.lastTimestampNs;
    this.lastTimestampNs = now;
    if (deltaNs > 0 && this.intervals.length < FRAME_SAMPLE_LIMIT) {
      this.intervals.push(deltaNs / NANOS_PER_MS);
    }
    this.frames += 1;
    if (now - this.windowStartNs >= WINDOW_MS * NANOS_PER_MS) {
      this.flush(now);
    }
  }

  /** 一段重绘帧的分段读数（ns → ms）；样本上限内均值不取，只留分位。 */
  private onFrameMetrics(metrics: window.FrameMetrics): void {
    if (!this.running) {
      return;
    }
    this.metrics += 1;
    const input: number = metrics.inputHandlingDuration / NANOS_PER_MS;
    const layout: number = metrics.layoutMeasureDuration / NANOS_PER_MS;
    if (input >= 0 && this.inputs.length < SEGMENT_SAMPLE_LIMIT) {
      this.inputs.push(input);
    }
    if (layout >= 0 && this.layouts.length < SEGMENT_SAMPLE_LIMIT) {
      this.layouts.push(layout);
    }
  }

  /** 窗口边界：排序一次算分位，追加一行 JSONL，然后清样本。 */
  private flush(windowEndNs: number): void {
    const tick: DesktopFrameSamplerTick = this.summarize();
    this.intervals = [];
    this.inputs = [];
    this.layouts = [];
    this.frames = 0;
    this.metrics = 0;
    this.windowStartNs = windowEndNs;
    this.append(tick);
    hilog.info(DOMAIN, TAG, 'DSHM-FPS frames=%{public}d p50=%{public}s p95=%{public}s max=%{public}s',
      tick.frames, tick.p50.toFixed(2), tick.p95.toFixed(2), tick.max.toFixed(2));
  }

  private summarize(): DesktopFrameSamplerTick {
    const sorted: number[] = this.intervals.slice();
    sorted.sort((a: number, b: number): number => a - b);
    const sortedInput: number[] = this.inputs.slice();
    sortedInput.sort((a: number, b: number): number => a - b);
    const sortedLayout: number[] = this.layouts.slice();
    sortedLayout.sort((a: number, b: number): number => a - b);
    const tick: DesktopFrameSamplerTick = {
      at: new Date().toISOString(),
      frames: sorted.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted.length === 0 ? -1 : sorted[sorted.length - 1],
      overFrame: countOver(sorted, BUDGET_FRAME_MS),
      overDouble: countOver(sorted, BUDGET_DOUBLE_MS),
      overQuad: countOver(sorted, BUDGET_QUADRUPLE_MS),
      overBlock: countOver(sorted, BUDGET_BLOCK_MS),
      inputP95: percentile(sortedInput, 0.95),
      layoutP95: percentile(sortedLayout, 0.95),
      metrics: this.metrics,
      // 累计量：订阅失败次数在窗口之间不清零（一个窗口内为 0 但之前失败过，报告要能看见）。
      metricsErrors: this.metricsErrors
    };
    return tick;
  }

  /** 追加一行；写失败只告警一次本窗口，绝不因为诊断写把 UI 拖死。 */
  private append(tick: DesktopFrameSamplerTick): void {
    if (this.filesDir.length === 0) {
      return;
    }
    const path: string = `${this.filesDir}/${MARKER_FILE}`;
    try {
      const file: fs.File = fs.openSync(path,
        fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.APPEND);
      try {
        fs.writeSync(file.fd, `${JSON.stringify(tick)}\n`);
      } finally {
        fs.closeSync(file);
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, '帧采样产物写入失败：%{public}s', (err as Error).message);
    }
  }
}

/**
 * 进程级单例 + 给 EntryAbility 的三条极简入口。
 *
 * 为什么包一层：entry 与 tablet 两份 `EntryAbility.ets` 必须**逐字节一致**
 * （`check-triple-shell-parity` 只放行既有的平板迁移差异），接线越短越好；
 * 采样器实例放在本文件里，接线只剩「武装 / 停采 / 恢复」三行同构调用。
 */
const FRAME_SAMPLER: DesktopFrameSampler = new DesktopFrameSampler();

/** 武装（仅 DEBUG 构建调用；release 不执行）。 */
export function startDesktopFrameSampler(filesDir: string, win: window.Window): void {
  FRAME_SAMPLER.start(filesDir, win);
}

/** 停采（进后台时调用，残窗会补落一行）。 */
export function stopDesktopFrameSampler(): void {
  FRAME_SAMPLER.stop();
}

/**
 * 回前台时恢复采样。
 *
 * 复用 `start()` 时记下的主窗引用（见 `DesktopFrameSampler.resume` 的注释）：
 * 后台期间窗口句柄没变，重取一次只多一次系统调用、还可能在无窗阶段抛错。
 * 从未武装过（`windowRef` 为空）时这里是 no-op。
 */
export function resumeDesktopFrameSampler(filesDir: string): void {
  FRAME_SAMPLER.resume(filesDir);
}
