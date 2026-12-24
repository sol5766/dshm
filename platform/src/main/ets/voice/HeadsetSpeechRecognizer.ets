/**
 * 耳机语音听写用的 Core Speech Kit 会话（2026-12-23）。
 *
 * 与三端 speech/SystemSpeechRecognizer 同源语义：短/long 模式、16k 单声道 PCM、
 * 18.75s 主动轮换、累计结果去重。这里是 platform 共享层独立实现，避免 platform 反向依赖壳模块。
 */
import { speechRecognizer } from '@kit.CoreSpeechKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/headset-speech';
const ROTATE_AT_BYTES: number = 600000;

interface TranscriptState {
  committed: string;
  live: string;
  text: string;
}

function emptyTranscript(): TranscriptState {
  return { committed: '', live: '', text: '' };
}

function appendSegment(committed: string, incoming: string): string {
  if (incoming.length === 0) {
    return committed;
  }
  if (committed.length === 0) {
    return incoming;
  }
  if (committed === incoming || committed.endsWith(incoming)) {
    return committed;
  }
  if (incoming.startsWith(committed)) {
    return incoming;
  }
  return `${committed}\n${incoming}`;
}

function mergeTranscript(previous: TranscriptState, incoming: string, isFinal: boolean): TranscriptState {
  if (incoming.length === 0) {
    return previous;
  }
  if (!isFinal) {
    return {
      committed: previous.committed,
      live: incoming,
      text: appendSegment(previous.committed, incoming)
    };
  }
  const committed: string = appendSegment(previous.committed, incoming);
  return { committed: committed, live: '', text: committed };
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout(resolve, ms);
  });
}

let engineBusy: boolean = false;

export function isHeadsetSpeechBusy(): boolean {
  return engineBusy;
}

export class HeadsetSpeechRecognizer {
  private sessionId: string = '';
  private engine: speechRecognizer.SpeechRecognitionEngine | undefined = undefined;
  private started: boolean = false;
  private finished: boolean = false;
  private written: number = 0;
  private state: TranscriptState = emptyTranscript();
  private lastError: string = '';
  private onText: (text: string, final: boolean) => void;
  private onState: (state: string, detail: string) => void;

  constructor(onText: (text: string, final: boolean) => void,
    onState: (state: string, detail: string) => void) {
    this.onText = onText;
    this.onState = onState;
    this.sessionId = `dshm_hs_${Date.now()}`;
  }

  currentText(): string {
    return this.state.text;
  }

  writtenBytes(): number {
    return this.written;
  }

  needsRotate(): boolean {
    return this.started && !this.finished && this.written >= ROTATE_AT_BYTES;
  }

  async rotate(): Promise<void> {
    if (!this.started || this.finished) {
      return;
    }
    this.onState('rotate', `at=${this.written}B session=${this.sessionId}`);
    try {
      this.engine?.finish(this.sessionId);
    } catch (_e) { /* ignore */ }
    const deadline: number = Date.now() + 2500;
    while (!this.finished && Date.now() < deadline) {
      await sleep(40);
    }
    this.shutdownEngine();
    this.started = false;
    this.finished = false;
    this.written = 0;
    this.sessionId = `dshm_hs_${Date.now()}`;
    await this.createAndStart();
    this.onState('rotated', `session=${this.sessionId}`);
  }

  async start(): Promise<void> {
    if (engineBusy) {
      throw new Error('语音识别正被占用（请稍后重试）');
    }
    engineBusy = true;
    try {
      await this.createAndStart();
      this.onState('started', `mode=long session=${this.sessionId}`);
    } catch (e) {
      this.release();
      throw e as Error;
    }
  }

  async appendPcm(chunk: Uint8Array): Promise<void> {
    if (chunk.length === 0) {
      return;
    }
    if (this.needsRotate()) {
      await this.rotate();
    }
    this.writePcm(chunk);
  }

  private async createAndStart(): Promise<void> {
    const params: speechRecognizer.CreateEngineParams = {
      language: 'zh-CN',
      online: 1
    };
    const extra: Record<string, Object> = {};
    extra.locate = 'CN';
    extra.recognizerMode = 'long';
    params.extraParams = extra;
    this.engine = await speechRecognizer.createEngine(params);
    this.attachListener();
    this.engine.startListening({
      sessionId: this.sessionId,
      audioInfo: {
        audioType: 'pcm',
        sampleRate: 16000,
        soundChannel: 1,
        sampleBit: 16
      } as speechRecognizer.AudioInfo
    } as speechRecognizer.StartParams);
    const deadline: number = Date.now() + 3000;
    while (!this.started && Date.now() < deadline) {
      await sleep(20);
    }
    if (!this.started) {
      throw new Error('系统语音引擎未在 3 秒内进入 onStart');
    }
  }

  private shutdownEngine(): void {
    const engine: speechRecognizer.SpeechRecognitionEngine | undefined = this.engine;
    this.engine = undefined;
    if (engine !== undefined) {
      try {
        engine.shutdown();
      } catch (_e) { /* ignore */ }
    }
  }

  writePcm(chunk: Uint8Array): void {
    if (!this.started || this.finished || this.engine === undefined) {
      return;
    }
    const len: number = chunk.length > 1280 ? 1280 : chunk.length;
    const send: Uint8Array = new Uint8Array(len);
    send.set(chunk.subarray(0, len));
    try {
      this.engine.writeAudio(this.sessionId, send);
      this.written += send.length;
    } catch (e) {
      const err = e as BusinessError;
      this.lastError = `writeAudio 失败 code=${err.code} ${err.message}`;
      hilog.warn(DOMAIN, TAG, '%{public}s', this.lastError);
    }
  }

  async finish(timeoutMs: number = 12000): Promise<string> {
    if (this.engine === undefined) {
      this.release();
      return this.state.text;
    }
    try {
      this.engine.finish(this.sessionId);
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'finish 调用失败 code=%{public}d', err.code);
    }
    const deadline: number = Date.now() + Math.max(1000, timeoutMs);
    while (!this.finished && Date.now() < deadline) {
      await sleep(50);
    }
    const text: string = this.state.text;
    this.onState(this.finished ? 'complete' : 'finish-timeout',
      `len=${text.length} written=${this.written}${this.lastError.length > 0 ? ' err=' + this.lastError : ''}`);
    this.release();
    return text;
  }

  cancel(): void {
    try {
      if (this.engine !== undefined && this.started) {
        this.engine.cancel(this.sessionId);
      }
    } catch (_e) { /* ignore */ }
    this.release();
  }

  release(): void {
    const engine: speechRecognizer.SpeechRecognitionEngine | undefined = this.engine;
    this.engine = undefined;
    this.started = false;
    this.finished = true;
    if (engine !== undefined) {
      try {
        engine.shutdown();
      } catch (_e) { /* ignore */ }
    }
    engineBusy = false;
  }

  private attachListener(): void {
    const engine: speechRecognizer.SpeechRecognitionEngine | undefined = this.engine;
    if (engine === undefined) {
      return;
    }
    engine.setListener({
      onStart: (sid: string, msg: string): void => {
        this.started = true;
        this.onState('onStart', msg);
      },
      onEvent: (sid: string, code: number, msg: string): void => {
        this.onState('onEvent', `code=${code} ${msg}`);
      },
      onResult: (sid: string, result: speechRecognizer.SpeechRecognitionResult): void => {
        this.state = mergeTranscript(this.state, result.result, result.isFinal === true);
        this.onText(this.state.text, result.isFinal === true);
      },
      onComplete: (sid: string, msg: string): void => {
        this.finished = true;
        this.onState('onComplete', msg);
      },
      onError: (sid: string, code: number, msg: string): void => {
        this.finished = true;
        this.lastError = `onError code=${code} ${msg}`;
        this.onState('onError', this.lastError);
      }
    } as speechRecognizer.RecognitionListener);
  }
}
