/**
 * 手机会话输入栏 · 系统端侧离线语音听写（2026-12-27）。
 *
 * 语音引擎与进程内互斥复用 speech/SystemSpeechRecognizer：
 * SDK（@hms.ai.speechRecognizer.d.ts）已确认 CreateEngineParams.online 仅支持 **1 = 离线**，
 * 因此这里没有云端兜底，也不新增任何权限清单或旧语音文件改动。
 *
 * 本文件只负责：
 *   · 运行时按需获取 ohos.permission.MICROPHONE：先用 getSelfPermissionStatus 查询，
 *     已授权直接使用；仅未决定（NOT_DETERMINED）时调用一次 requestPermissionsFromUser；
 *     已拒绝/受限时绝不再重复弹窗，交由上层由用户主动调用 requestPermissionOnSetting；
 *   · AudioCapturer 按 16k / 单声道 / S16LE(RAW) 采集，按 640B 对齐送入引擎；
 *   · 显式状态（requesting → starting → recording → finishing → idle）与超时释放；
 *   · 代际令牌丢弃迟到回调：取消、切换会话/主机、后台、返回时绝不写入草稿；
 *   · 永远只产出文本，不调用发送接口。
 *
 * 自测（tools/check-mobile-dictation.mjs）只加载 PURE 区间的纯状态机并注入离线桩，
 * 不触碰真实设备、麦克风、识别服务或用户数据。
 */
import { audio } from '@kit.AudioKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import type { PermissionRequestResult, Permissions } from '@kit.AbilityKit';
import { isSystemSpeechBusy, SystemSpeechRecognizer } from '../speech/SystemSpeechRecognizer';
import type { SystemSpeechEvents } from '../speech/SystemSpeechRecognizer';

// ==== MOBILE_DICTATION_PURE_BEGIN ====
export const MOBILE_DICTATION_IDLE: string = 'idle';
export const MOBILE_DICTATION_REQUESTING: string = 'requesting';
export const MOBILE_DICTATION_STARTING: string = 'starting';
export const MOBILE_DICTATION_RECORDING: string = 'recording';
export const MOBILE_DICTATION_FINISHING: string = 'finishing';

export const MOBILE_DICTATION_CODE_EMPTY: string = 'empty';
export const MOBILE_DICTATION_CODE_BUSY: string = 'busy';
export const MOBILE_DICTATION_CODE_PERMISSION_DENIED: string = 'permission-denied';
export const MOBILE_DICTATION_CODE_PERMISSION_BLOCKED: string = 'permission-blocked';
export const MOBILE_DICTATION_CODE_PERMISSION_FAILED: string = 'permission-failed';

/** 权限查询结果（getSelfPermissionStatus）：已授权直接使用。 */
export const MOBILE_DICTATION_PERMISSION_GRANTED: string = 'granted';
/** 权限查询结果：尚未申请过，可调用一次 requestPermissionsFromUser。 */
export const MOBILE_DICTATION_PERMISSION_NOT_DETERMINED: string = 'not-determined';
/** 权限查询结果：已被拒绝，系统不会再弹首次授权框。 */
export const MOBILE_DICTATION_PERMISSION_DENIED: string = 'denied';
/** 权限查询结果：无效或受限（未声明/系统策略），无法走首次授权框。 */
export const MOBILE_DICTATION_PERMISSION_INVALID: string = 'invalid';
/** 首次申请结果：弹窗未能展示（永久拒绝/受限），只能由用户主动去设置重新授权。 */
export const MOBILE_DICTATION_PERMISSION_BLOCKED: string = 'blocked';
export const MOBILE_DICTATION_CODE_UNAVAILABLE: string = 'unavailable';
export const MOBILE_DICTATION_CODE_ERROR: string = 'error';
export const MOBILE_DICTATION_CODE_TIMEOUT: string = 'timeout';

/** 引擎只吃 640 / 1280 字节整块；这里固定 20ms（640B）节奏，尾块补零。 */
export const MOBILE_DICTATION_CHUNK_BYTES: number = 640;
/** 单次听写上限：到点自动收尾并释放麦克风与引擎。 */
export const MOBILE_DICTATION_MAX_MS: number = 60000;
/** 授权后等待引擎/采集启动的上限。 */
export const MOBILE_DICTATION_START_TIMEOUT_MS: number = 6000;
/** 交给 SystemSpeechRecognizer.finish 的等待上限（超时会返回已定稿文本并释放）。 */
export const MOBILE_DICTATION_FINISH_WAIT_MS: number = 4000;
/** 收尾硬上限：即使识别层卡死也必须释放设备。 */
export const MOBILE_DICTATION_FINISH_GUARD_MS: number = 6000;

export interface MobileDictationEvents {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
}

export interface MobileDictationRecognizer {
  start(): Promise<void>;
  appendPcm(chunk: Uint8Array): Promise<void>;
  finish(timeoutMs: number): Promise<string>;
  cancel(): void;
  release(): void;
  currentText(): string;
}

export interface MobileDictationCapture {
  start(onChunk: (chunk: Uint8Array) => void): Promise<void>;
  stop(): Promise<void>;
  release(): Promise<void>;
}

export interface MobileDictationEnv {
  /** 同步查询当前麦克风权限状态（不触发任何系统弹窗）。 */
  checkMicPermission(): string;
  /** 仅在未决定时发起一次系统首次授权弹窗，返回授权结果状态。 */
  requestMicPermission(): Promise<string>;
  isEngineBusy(): boolean;
  createRecognizer(events: MobileDictationEvents): MobileDictationRecognizer;
  createCapture(): MobileDictationCapture;
}

export interface MobileDictationListener {
  onState: (state: string, detail: string) => void;
  onTranscript: (text: string) => void;
  onFinished: (text: string, cancelled: boolean, code: string) => void;
}

/**
 * 纯状态机：不直接碰 SDK，所有副作用都经注入的 env 完成。
 * 每个异步回调都携带 generation；取消或收尾后旧代际一律丢弃。
 */
export class MobileDictationController {
  private readonly env: MobileDictationEnv;
  private readonly listener: MobileDictationListener;
  private state: string = MOBILE_DICTATION_IDLE;
  private generation: number = 0;
  private recognizer: MobileDictationRecognizer | undefined = undefined;
  private capture: MobileDictationCapture | undefined = undefined;
  private transcript: string = '';
  private pending: Uint8Array = new Uint8Array(0);
  private writeChain: Promise<void> = Promise.resolve();
  private startTimer: number = -1;
  private maxTimer: number = -1;
  private finishGuard: number = -1;
  private finished: boolean = true;
  private finishing: boolean = false;
  private timedOut: boolean = false;
  private failureCode: string = '';

  constructor(env: MobileDictationEnv, listener: MobileDictationListener) {
    this.env = env;
    this.listener = listener;
  }

  currentState(): string {
    return this.state;
  }

  transcriptText(): string {
    return this.transcript;
  }

  start(): void {
    if (this.state !== MOBILE_DICTATION_IDLE) {
      return;
    }
    this.generation++;
    const gen: number = this.generation;
    this.finished = false;
    this.finishing = false;
    this.timedOut = false;
    this.failureCode = '';
    this.transcript = '';
    this.pending = new Uint8Array(0);
    this.writeChain = Promise.resolve();
    if (this.env.isEngineBusy()) {
      this.failBeforeStart(gen, MOBILE_DICTATION_CODE_BUSY);
      return;
    }
    this.setState(MOBILE_DICTATION_REQUESTING, '');
    let status: string;
    try {
      status = this.env.checkMicPermission();
    } catch (e) {
      this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_FAILED);
      return;
    }
    if (status === MOBILE_DICTATION_PERMISSION_GRANTED) {
      this.beginEngine(gen);
      return;
    }
    if (status !== MOBILE_DICTATION_PERMISSION_NOT_DETERMINED) {
      // 已拒绝/受限：不再调用首次授权接口（会被系统立即拒绝），等待用户主动重新授权。
      this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_BLOCKED);
      return;
    }
    let permission: Promise<string>;
    try {
      permission = this.env.requestMicPermission();
    } catch (e) {
      this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_FAILED);
      return;
    }
    permission
      .then((result: string): void => {
        if (gen !== this.generation || this.finished || this.state !== MOBILE_DICTATION_REQUESTING) {
          return;
        }
        if (result === MOBILE_DICTATION_PERMISSION_GRANTED) {
          this.beginEngine(gen);
          return;
        }
        if (result === MOBILE_DICTATION_PERMISSION_BLOCKED) {
          this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_BLOCKED);
          return;
        }
        this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_DENIED);
      })
      .catch((_err: Object): void => {
        if (gen !== this.generation || this.finished || this.state !== MOBILE_DICTATION_REQUESTING) {
          return;
        }
        this.failBeforeStart(gen, MOBILE_DICTATION_CODE_PERMISSION_FAILED);
      });
  }

  /** 停止：录音中走收尾拿定稿；启动/授权中直接取消。收尾中忽略重复点击。 */
  stop(): void {
    if (this.state === MOBILE_DICTATION_IDLE || this.state === MOBILE_DICTATION_FINISHING) {
      return;
    }
    if (this.state === MOBILE_DICTATION_RECORDING) {
      this.beginFinish(this.generation, '');
      return;
    }
    this.cancel();
  }

  /** 取消：立即释放设备，丢弃识别文本，不产生任何草稿写入。 */
  cancel(): void {
    if (this.state === MOBILE_DICTATION_IDLE) {
      return;
    }
    this.generation++;
    this.finished = true;
    this.finishing = false;
    this.clearTimers();
    const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
    this.recognizer = undefined;
    if (recognizer !== undefined) {
      try {
        recognizer.cancel();
      } catch (e) { /* 取消路径只求释放 */ }
      try {
        recognizer.release();
      } catch (e) { /* release 幂等，失败不改变结论 */ }
    }
    this.releaseCaptureNow();
    this.setState(MOBILE_DICTATION_IDLE, '');
    this.listener.onFinished('', true, '');
  }

  private failBeforeStart(gen: number, code: string): void {
    if (gen !== this.generation || this.finished) {
      return;
    }
    this.finished = true;
    this.clearTimers();
    this.setState(MOBILE_DICTATION_IDLE, '');
    this.listener.onFinished('', false, code);
  }

  private beginEngine(gen: number): void {
    this.setState(MOBILE_DICTATION_STARTING, '');
    this.startTimer = setTimeout((): void => {
      this.startTimer = -1;
      if (gen !== this.generation || this.finished) {
        return;
      }
      this.abortSession(gen, MOBILE_DICTATION_CODE_UNAVAILABLE);
    }, MOBILE_DICTATION_START_TIMEOUT_MS);
    let recognizer: MobileDictationRecognizer;
    try {
      const events: MobileDictationEvents = {
        onTranscript: (text: string): void => {
          this.handleTranscript(gen, text);
        },
        onError: (_message: string): void => {
          this.handleRecognizerError(gen);
        }
      };
      recognizer = this.env.createRecognizer(events);
    } catch (e) {
      this.abortSession(gen, MOBILE_DICTATION_CODE_UNAVAILABLE);
      return;
    }
    this.recognizer = recognizer;
    recognizer.start()
      .then((): void => {
        if (gen !== this.generation || this.finished || this.state !== MOBILE_DICTATION_STARTING) {
          return;
        }
        this.beginCapture(gen);
      })
      .catch((_err: Object): void => {
        if (gen !== this.generation || this.finished) {
          return;
        }
        const code: string = this.env.isEngineBusy() ? MOBILE_DICTATION_CODE_BUSY : MOBILE_DICTATION_CODE_ERROR;
        this.abortSession(gen, code);
      });
  }

  private beginCapture(gen: number): void {
    if (gen !== this.generation || this.finished || this.state !== MOBILE_DICTATION_STARTING) {
      return;
    }
    let capture: MobileDictationCapture;
    try {
      capture = this.env.createCapture();
    } catch (e) {
      this.abortSession(gen, MOBILE_DICTATION_CODE_ERROR);
      return;
    }
    this.capture = capture;
    capture.start((chunk: Uint8Array): void => {
      this.handlePcm(gen, chunk);
    })
      .then((): void => {
        if (gen !== this.generation || this.finished || this.state !== MOBILE_DICTATION_STARTING) {
          this.releaseCaptureIfCurrent(capture);
          return;
        }
        this.clearStartTimer();
        this.setState(MOBILE_DICTATION_RECORDING, '');
        this.maxTimer = setTimeout((): void => {
          this.maxTimer = -1;
          if (gen !== this.generation || this.finished) {
            return;
          }
          this.timedOut = true;
          this.beginFinish(gen, '');
        }, MOBILE_DICTATION_MAX_MS);
      })
      .catch((_err: Object): void => {
        if (gen !== this.generation || this.finished) {
          return;
        }
        this.abortSession(gen, MOBILE_DICTATION_CODE_ERROR);
      });
  }

  private handlePcm(gen: number, chunk: Uint8Array): void {
    if (gen !== this.generation || this.finished || this.finishing) {
      return;
    }
    if (this.state !== MOBILE_DICTATION_STARTING && this.state !== MOBILE_DICTATION_RECORDING) {
      return;
    }
    if (chunk.length === 0) {
      return;
    }
    const total: number = this.pending.length + chunk.length;
    const merged: Uint8Array = new Uint8Array(total);
    merged.set(this.pending, 0);
    merged.set(chunk, this.pending.length);
    let offset: number = 0;
    while (total - offset >= MOBILE_DICTATION_CHUNK_BYTES) {
      const piece: Uint8Array = new Uint8Array(MOBILE_DICTATION_CHUNK_BYTES);
      piece.set(merged.subarray(offset, offset + MOBILE_DICTATION_CHUNK_BYTES), 0);
      offset += MOBILE_DICTATION_CHUNK_BYTES;
      this.enqueuePcm(gen, piece);
    }
    const restLength: number = total - offset;
    const rest: Uint8Array = new Uint8Array(restLength);
    if (restLength > 0) {
      rest.set(merged.subarray(offset, total), 0);
    }
    this.pending = rest;
  }

  private enqueuePcm(gen: number, piece: Uint8Array): void {
    const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
    if (recognizer === undefined) {
      return;
    }
    this.writeChain = this.writeChain.then((): Promise<void> => {
      if (gen !== this.generation || this.finished || recognizer !== this.recognizer) {
        return Promise.resolve();
      }
      return recognizer.appendPcm(piece).catch((_err: Object): void => {
        if (gen === this.generation && !this.finished && recognizer === this.recognizer) {
          this.handleRecognizerError(gen);
        }
      });
    });
  }

  private handleTranscript(gen: number, text: string): void {
    if (gen !== this.generation || this.finished) {
      return;
    }
    if (this.state !== MOBILE_DICTATION_STARTING && this.state !== MOBILE_DICTATION_RECORDING
      && this.state !== MOBILE_DICTATION_FINISHING) {
      return;
    }
    if (text.length === 0 || text === this.transcript) {
      return;
    }
    this.transcript = text;
    this.listener.onTranscript(text);
  }

  private handleRecognizerError(gen: number): void {
    if (gen !== this.generation || this.finished) {
      return;
    }
    if (this.state === MOBILE_DICTATION_STARTING) {
      this.abortSession(gen, MOBILE_DICTATION_CODE_ERROR);
      return;
    }
    if (this.state === MOBILE_DICTATION_RECORDING) {
      this.beginFinish(gen, MOBILE_DICTATION_CODE_ERROR);
      return;
    }
    if (this.state === MOBILE_DICTATION_FINISHING) {
      this.failureCode = MOBILE_DICTATION_CODE_ERROR;
    }
  }

  private beginFinish(gen: number, failure: string): void {
    if (gen !== this.generation || this.finished || this.finishing) {
      return;
    }
    if (this.state !== MOBILE_DICTATION_RECORDING) {
      return;
    }
    this.finishing = true;
    if (failure.length > 0) {
      this.failureCode = failure;
    }
    this.clearMaxTimer();
    this.setState(MOBILE_DICTATION_FINISHING, failure);
    const stopTask: Promise<void> = this.stopCaptureIfCurrent();
    const flushTask: Promise<void> = this.flushTail(gen);
    this.finishGuard = setTimeout((): void => {
      this.finishGuard = -1;
      if (gen !== this.generation || this.finished) {
        return;
      }
      const fallback: string = this.currentTranscript(gen);
      this.completeFinish(gen, fallback, this.finishCode(fallback, MOBILE_DICTATION_CODE_ERROR), true);
    }, MOBILE_DICTATION_FINISH_GUARD_MS);
    Promise.all([stopTask, flushTask])
      .then((): Promise<string> => {
        if (gen !== this.generation || this.finished) {
          return Promise.resolve('');
        }
        const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
        if (recognizer === undefined) {
          return Promise.resolve(this.currentTranscript(gen));
        }
        return recognizer.finish(MOBILE_DICTATION_FINISH_WAIT_MS);
      })
      .then((text: string): void => {
        if (gen !== this.generation || this.finished) {
          return;
        }
        const result: string = text.length > 0 ? text : this.currentTranscript(gen);
        this.completeFinish(gen, result, this.finishCode(result, ''), false);
      })
      .catch((_err: Object): void => {
        if (gen !== this.generation || this.finished) {
          return;
        }
        const fallback: string = this.currentTranscript(gen);
        this.completeFinish(gen, fallback, this.finishCode(fallback, MOBILE_DICTATION_CODE_ERROR), false);
      });
  }

  private finishCode(text: string, fallback: string): string {
    if (this.failureCode.length > 0) {
      return this.failureCode;
    }
    if (this.timedOut) {
      return MOBILE_DICTATION_CODE_TIMEOUT;
    }
    if (text.length === 0) {
      return MOBILE_DICTATION_CODE_EMPTY;
    }
    return fallback;
  }

  private stopCaptureIfCurrent(): Promise<void> {
    const capture: MobileDictationCapture | undefined = this.capture;
    if (capture === undefined) {
      return Promise.resolve();
    }
    try {
      return capture.stop().catch((_err: Object): void => {});
    } catch (e) {
      return Promise.resolve();
    }
  }

  private flushTail(gen: number): Promise<void> {
    const tail: Uint8Array = this.pending;
    this.pending = new Uint8Array(0);
    if (tail.length > 0) {
      const padded: Uint8Array = new Uint8Array(MOBILE_DICTATION_CHUNK_BYTES);
      padded.set(tail, 0);
      this.enqueuePcm(gen, padded);
    }
    return this.writeChain;
  }

  private currentTranscript(gen: number): string {
    if (gen !== this.generation) {
      return '';
    }
    const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
    if (recognizer !== undefined) {
      const text: string = recognizer.currentText();
      if (text.length > this.transcript.length) {
        return text;
      }
    }
    return this.transcript;
  }

  private completeFinish(gen: number, text: string, code: string, forced: boolean): void {
    if (gen !== this.generation || this.finished) {
      return;
    }
    this.finished = true;
    this.finishing = false;
    this.clearTimers();
    const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
    this.recognizer = undefined;
    if (recognizer !== undefined) {
      if (forced) {
        try {
          recognizer.cancel();
        } catch (e) { /* 强制收尾先取消 */ }
      }
      try {
        recognizer.release();
      } catch (e) { /* fail only this session */ }
    }
    this.releaseCaptureNow();
    if (text.length > 0) {
      this.transcript = text;
    }
    this.setState(MOBILE_DICTATION_IDLE, '');
    this.listener.onFinished(text, false, code);
  }

  private abortSession(gen: number, code: string): void {
    if (gen !== this.generation || this.finished) {
      return;
    }
    this.finished = true;
    this.finishing = false;
    this.clearTimers();
    const recognizer: MobileDictationRecognizer | undefined = this.recognizer;
    this.recognizer = undefined;
    if (recognizer !== undefined) {
      try {
        recognizer.cancel();
      } catch (e) { /* 取消只求释放 */ }
      try {
        recognizer.release();
      } catch (e) { /* release 幂等 */ }
    }
    this.releaseCaptureNow();
    this.setState(MOBILE_DICTATION_IDLE, '');
    this.listener.onFinished('', false, code);
  }

  private releaseCaptureNow(): void {
    const capture: MobileDictationCapture | undefined = this.capture;
    this.capture = undefined;
    if (capture === undefined) {
      return;
    }
    try {
      capture.release().catch((_err: Object): void => {});
    } catch (e) { /* 释放只求尽力 */ }
  }

  private releaseCaptureIfCurrent(capture: MobileDictationCapture): void {
    if (this.capture === capture) {
      this.capture = undefined;
    }
    try {
      capture.release().catch((_err: Object): void => {});
    } catch (e) { /* 释放只求尽力 */ }
  }

  private setState(state: string, detail: string): void {
    this.state = state;
    this.listener.onState(state, detail);
  }

  private clearTimers(): void {
    this.clearStartTimer();
    this.clearMaxTimer();
    if (this.finishGuard >= 0) {
      clearTimeout(this.finishGuard);
      this.finishGuard = -1;
    }
  }

  private clearStartTimer(): void {
    if (this.startTimer >= 0) {
      clearTimeout(this.startTimer);
      this.startTimer = -1;
    }
  }

  private clearMaxTimer(): void {
    if (this.maxTimer >= 0) {
      clearTimeout(this.maxTimer);
      this.maxTimer = -1;
    }
  }
}
// ==== MOBILE_DICTATION_PURE_END ====

const MOBILE_MIC_PERMISSION: Permissions = 'ohos.permission.MICROPHONE';
/** 已发起但尚未结束的离线引擎启动：取消后旧启动仍可能迟到落地，先挡住下一次启动避免租约竞态。 */
let mobileDictationStartPending: boolean = false;

/**
 * SystemSpeechRecognizer 适配器：
 * · 使用 long 模式 + appendPcm 自动轮换（与旧听写链一致，避免 short 在首个停顿后丢后续句子）；
 * · SystemSpeechRecognizer.onResult 给的是累计合并文本，这里只转发合并后的完整 text，
 *   由上层整体替换而非追加，杜绝重复分句；
 * · 取消/释放后旧回调（active=false）一律不再转发；
 * · 若在 start 尚未落定时取消，start 完成后立即 cancel + release，回收迟到的引擎与租约。
 */
export class SystemDictationRecognizer implements MobileDictationRecognizer, SystemSpeechEvents {
  private readonly events: MobileDictationEvents;
  private readonly inner: SystemSpeechRecognizer;
  private active: boolean = true;
  private released: boolean = false;

  constructor(events: MobileDictationEvents) {
    this.events = events;
    this.inner = new SystemSpeechRecognizer('long', this);
  }

  onTranscript(_live: string, text: string): void {
    if (!this.active) {
      return;
    }
    this.events.onTranscript(text);
  }

  onState(state: string, detail: string): void {
    if (!this.active) {
      return;
    }
    if (state === 'onError') {
      this.events.onError(detail);
    }
  }

  start(): Promise<void> {
    mobileDictationStartPending = true;
    return this.inner.start()
      .then((): void => {
        if (this.released || !this.active) {
          this.inner.cancel();
          this.inner.release();
        }
      })
      .finally((): void => {
        mobileDictationStartPending = false;
        if (this.released || !this.active) {
          this.inner.release();
        }
      });
  }

  appendPcm(chunk: Uint8Array): Promise<void> {
    return this.inner.appendPcm(chunk);
  }

  finish(timeoutMs: number): Promise<string> {
    return this.inner.finish(timeoutMs);
  }

  cancel(): void {
    this.active = false;
    this.released = true;
    this.inner.cancel();
  }

  release(): void {
    this.active = false;
    this.released = true;
    this.inner.release();
  }

  currentText(): string {
    return this.inner.currentText();
  }
}

/**
 * AudioCapturer 采集适配器：16k / 单声道 / S16LE RAW，与引擎 audioInfo 完全一致。
 * 回调里的 ArrayBuffer 会被系统复用，必须拷贝后再交给控制器（真机踩过）。
 */
export class SystemDictationCapture implements MobileDictationCapture {
  private capturer: audio.AudioCapturer | undefined = undefined;
  private active: boolean = false;

  start(onChunk: (chunk: Uint8Array) => void): Promise<void> {
    this.active = true;
    const options: audio.AudioCapturerOptions = {
      streamInfo: {
        samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
        channels: audio.AudioChannel.CHANNEL_1,
        sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
        encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
      },
      capturerInfo: {
        source: audio.SourceType.SOURCE_TYPE_MIC,
        capturerFlags: 0
      }
    };
    return audio.createAudioCapturer(options)
      .then(async (capturer: audio.AudioCapturer): Promise<void> => {
        if (!this.active) {
          await this.releaseCapturer(capturer);
          return;
        }
        this.capturer = capturer;
        capturer.on('readData', (buffer: ArrayBuffer): void => {
          if (!this.active || this.capturer !== capturer) {
            return;
          }
          const view: Uint8Array = new Uint8Array(buffer);
          const copy: Uint8Array = new Uint8Array(view.length);
          copy.set(view);
          onChunk(copy);
        });
        await capturer.start();
      });
  }

  async stop(): Promise<void> {
    this.active = false;
    const capturer: audio.AudioCapturer | undefined = this.capturer;
    if (capturer === undefined) {
      return;
    }
    try {
      capturer.off('readData');
    } catch (e) { /* 已解绑不影响停止 */ }
    try {
      await capturer.stop();
    } catch (e) { /* 已停止视为成功 */ }
  }

  async release(): Promise<void> {
    this.active = false;
    const capturer: audio.AudioCapturer | undefined = this.capturer;
    this.capturer = undefined;
    if (capturer === undefined) {
      return;
    }
    await this.releaseCapturer(capturer);
  }

  private async releaseCapturer(capturer: audio.AudioCapturer): Promise<void> {
    try {
      capturer.off('readData');
    } catch (e) { /* 已解绑 */ }
    try {
      await capturer.stop();
    } catch (e) { /* 可能尚未开始 */ }
    try {
      await capturer.release();
    } catch (e) { /* 尽量释放 */ }
  }
}

/** 真实环境装配：麦克风运行时按需授权（不修改权限清单）+ 离线识别 + 采集。 */
export class MobileDictationSystemEnv implements MobileDictationEnv {
  private readonly context: common.Context;

  constructor(context: common.Context) {
    this.context = context;
  }

  checkMicPermission(): string {
    const manager = abilityAccessCtrl.createAtManager();
    const status: abilityAccessCtrl.PermissionStatus = manager.getSelfPermissionStatus(MOBILE_MIC_PERMISSION);
    if (status === abilityAccessCtrl.PermissionStatus.GRANTED) {
      return MOBILE_DICTATION_PERMISSION_GRANTED;
    }
    if (status === abilityAccessCtrl.PermissionStatus.NOT_DETERMINED) {
      return MOBILE_DICTATION_PERMISSION_NOT_DETERMINED;
    }
    if (status === abilityAccessCtrl.PermissionStatus.DENIED) {
      return MOBILE_DICTATION_PERMISSION_DENIED;
    }
    return MOBILE_DICTATION_PERMISSION_INVALID;
  }

  requestMicPermission(): Promise<string> {
    const manager = abilityAccessCtrl.createAtManager();
    return manager.requestPermissionsFromUser(this.context, [MOBILE_MIC_PERMISSION])
      .then((result: PermissionRequestResult): string => {
        // authResults: 0 = 已授权（GRANTED），-1 = 未授权，2 = 无效请求（未声明等）。
        if (result.authResults.length > 0 && result.authResults[0] === 0) {
          return MOBILE_DICTATION_PERMISSION_GRANTED;
        }
        let shown: boolean = true;
        const shownResults: Array<boolean> | undefined = result.dialogShownResults;
        if (shownResults !== undefined && shownResults.length > 0) {
          shown = shownResults[0];
        }
        // 弹窗已展示仍被拒绝：用户本次明确拒绝；弹窗未能展示：系统不会再弹（永久拒绝/受限）。
        if (shown) {
          return MOBILE_DICTATION_PERMISSION_DENIED;
        }
        return MOBILE_DICTATION_PERMISSION_BLOCKED;
      });
  }

  /** 仅在用户主动确认重新授权后调用：拉起系统权限设置引导弹窗，不自动跳转设置。 */
  requestMicPermissionOnSetting(): Promise<boolean> {
    const manager = abilityAccessCtrl.createAtManager();
    return manager.requestPermissionOnSetting(this.context, [MOBILE_MIC_PERMISSION])
      .then((results: Array<abilityAccessCtrl.GrantStatus>): boolean => {
        return results.length > 0 && results[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      });
  }

  isEngineBusy(): boolean {
    return isSystemSpeechBusy() || mobileDictationStartPending;
  }

  createRecognizer(events: MobileDictationEvents): MobileDictationRecognizer {
    return new SystemDictationRecognizer(events);
  }

  createCapture(): MobileDictationCapture {
    return new SystemDictationCapture();
  }
}