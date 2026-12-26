/**
 * @file 耳机语音控制器（2026-12-23）
 *
 * 三端共享能力：
 *   · AVSession 方式一监听耳机媒体键（play / pause 都视为“按键按下”）；
 *   · Core Speech Kit 听写 + 按下开始/再按结束，识别完成自动发送当前选中会话；
 *   · 模型 turn 完成后 Core TTS 自动播报回复；
 *   · 按阶段申请/释放 audioRecording / audioPlayback 长时任务，空闲只保留休眠 AVSession；
 *   · AudioKit 输出设备变更保护（摘耳机/断连时不误开麦、不继续播报）；
 *   · 与宿主 /dshm-headset/* 交互（状态、心跳、ask、阶段上报）。
 *
 * 设计约束（P0 实测）：
 *   - TextReader 会占用 AVSession，进入本模式前必须 releaseForVoice；
 *   - 手机后台冻结后 AVSession 按键可 thaw 进程，因此空闲无需音频长时任务；
 *   - 系统可能把耳机键统一下发为 play，不能靠回调名判断当前状态。
 */
import { abilityAccessCtrl, common, wantAgent, WantAgent } from '@kit.AbilityKit';
import type { Permissions, PermissionRequestResult } from '@kit.AbilityKit';
import { avSession as AVSessionManager } from '@kit.AVSessionKit';
import { audio } from '@kit.AudioKit';
import { backgroundTaskManager } from '@kit.BackgroundTasksKit';
import { http } from '@kit.NetworkKit';
import { textToSpeech } from '@kit.CoreSpeechKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ReadAloud } from '../system/ReadAloud';
import { HeadsetSpeechRecognizer } from './HeadsetSpeechRecognizer';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/headset-voice';
const MIC_PERMISSION: Permissions = 'ohos.permission.MICROPHONE';
const GRANTED_CODE: number = 0;
const CHUNK_BYTES: number = 640;
const MAX_RECORD_MS: number = 60000;
const POLL_MS: number = 500;
const HEARTBEAT_MS: number = 2500;
const ROUTE_GUARD_MS: number = 1200;
const MAX_TTS_CHARS: number = 6000;
/** 引擎启动前最多暂存的预录音频（3 秒，16k/单声道/S16LE，避免首字被丢弃）。 */
const MAX_PREROLL_BYTES: number = 96000;

export interface HeadsetVoiceStatus {
  supported: boolean;
  enabled: boolean;
  phase: string;
  sessionId: string;
  sessionTitle: string;
  userText: string;
  reply: string;
  error: string;
  updatedAt: number;
}

interface HeadsetHostStatus {
  ok?: boolean;
  supported?: boolean;
  enabled?: boolean;
  phase?: string;
  sessionId?: string;
  sessionTitle?: string;
  userText?: string;
  reply?: string;
  speechText?: string;
  replySeq?: number;
  error?: string;
  message?: string;
  code?: string;
  updatedAt?: number;
}

interface HeadsetControlRequest {
  action: string;
  phase?: string;
  sessionId?: string;
  sessionTitle?: string;
  text?: string;
}

interface HeadsetAudioRouteState {
  lastDropAt: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout(resolve, ms);
  });
}

function isHeadsetOutputType(type: audio.DeviceType): boolean {
  return type === audio.DeviceType.WIRED_HEADSET
    || type === audio.DeviceType.WIRED_HEADPHONES
    || type === audio.DeviceType.BLUETOOTH_SCO
    || type === audio.DeviceType.BLUETOOTH_A2DP
    || type === audio.DeviceType.USB_HEADSET;
}

function cleanSpeechText(text: string): string {
  const clean: string = text.replace(/[\x60*#>]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > MAX_TTS_CHARS ? clean.substring(0, MAX_TTS_CHARS) : clean;
}

export class HeadsetVoiceController {
  private static shared: HeadsetVoiceController | undefined = undefined;

  static sharedInstance(): HeadsetVoiceController {
    if (HeadsetVoiceController.shared === undefined) {
      HeadsetVoiceController.shared = new HeadsetVoiceController();
    }
    return HeadsetVoiceController.shared;
  }

  private ctx: common.UIAbilityContext | undefined = undefined;
  private attached: boolean = false;

  private enabled: boolean = false;
  private phase: string = 'disabled';
  private sessionId: string = '';
  private sessionTitle: string = '';
  private userText: string = '';
  private reply: string = '';
  private error: string = '';
  private updatedAt: number = Date.now();

  private session: AVSessionManager.AVSession | undefined = undefined;
  private lastHostReplySeq: number = 0;
  private pollTimer: number = -1;
  private heartbeatTimer: number = -1;
  private hostBusy: boolean = false;
  private hostReenableTried: boolean = false;

  private speech: HeadsetSpeechRecognizer | undefined = undefined;
  private capturer: audio.AudioCapturer | undefined = undefined;
  private pendingPcm: Uint8Array = new Uint8Array(0);
  private feedWork: Promise<void> = Promise.resolve();
  private speechReady: boolean = false;
  private drainingPcm: boolean = false;
  private micGranted: boolean = false;
  private maxRecordTimer: number = -1;
  private starting: boolean = false;

  private tts: textToSpeech.TextToSpeechEngine | undefined = undefined;
  private ttsResolve: ((ok: boolean) => void) | undefined = undefined;
  private speechGeneration: number = 0;

  private recordingTaskId: number = -1;
  private playbackTaskId: number = -1;
  private cancelListenerReady: boolean = false;

  private routeBound: boolean = false;
  private routeState: HeadsetAudioRouteState = { lastDropAt: 0 };
  private lastButtonAt: number = 0;

  attach(context: common.UIAbilityContext): void {
    if (this.attached && this.ctx !== undefined) {
      return;
    }
    this.ctx = context;
    this.attached = true;
    this.bindAudioRoute();
    this.log('controller attached');
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  status(): HeadsetVoiceStatus {
    return {
      supported: this.ctx !== undefined,
      enabled: this.enabled,
      phase: this.phase,
      sessionId: this.sessionId,
      sessionTitle: this.sessionTitle,
      userText: this.userText,
      reply: this.reply,
      error: this.error,
      updatedAt: this.updatedAt
    };
  }

  statusJson(): string {
    return JSON.stringify(this.status());
  }

  /** WebView 桥入口：'1' / 'true' / 'on' 开启，其余关闭；返回当前状态 JSON（异步结果靠轮询）。 */
  toggle(value: string): string {
    const on: string = String(value || '').trim().toLowerCase();
    if (on === '1' || on === 'true' || on === 'on') {
      if (!this.enabled) {
        void this.enable();
      }
    } else if (this.enabled) {
      void this.disable();
    }
    return this.statusJson();
  }

  /** WebView 桥入口：立即返回当前状态 JSON。 */
  stateJson(): string {
    return this.statusJson();
  }

  async enable(): Promise<void> {
    if (this.enabled) {
      return;
    }
    const ctx = this.ctx;
    if (ctx === undefined) {
      this.setError('应用尚未就绪，请稍后重试');
      return;
    }
    if (this.origin().length === 0) {
      this.setError('未连接宿主，请等待 DSHM 启动完成');
      return;
    }
    this.error = '';
    const granted: boolean = await this.ensureMicReady();
    if (!granted) {
      this.setError('需要麦克风权限才能使用耳机语音');
      return;
    }
    try {
      await ReadAloud.sharedInstance().releaseForVoice();
    } catch (e) {
      this.log(`release ReadAloud failed: ${String(e)}`);
    }
    try {
      await this.createSession();
    } catch (e) {
      const err = e as BusinessError;
      this.setError(`创建媒体会话失败：${err.message ?? String(e)}`);
      this.log(`createSession failed code=${String(err.code)} message=${String(err.message)}`);
      return;
    }
    this.enabled = true;
    this.phase = 'idle';
    this.userText = '';
    this.reply = '';
    this.syncCurrentSession();
    try {
      const host: HeadsetHostStatus | null = await this.postControl('enable');
      if (host === null) {
        throw new Error('宿主未响应');
      }
      this.lastHostReplySeq = typeof host.replySeq === 'number' ? host.replySeq : 0;
    } catch (e) {
      this.log(`enable host failed: ${String(e)}`);
      await this.destroySession();
      this.enabled = false;
      this.phase = 'disabled';
      this.setError('未连接宿主，请等待 DSHM 启动完成');
      return;
    }
    this.updateMetadata('DSHM 语音 · 按耳机键说话');
    this.setPlaybackState(false);
    this.startPolling();
    this.publish();
    this.log('enabled');
  }

  async disable(): Promise<void> {
    if (!this.enabled && this.phase === 'disabled') {
      return;
    }
    this.enabled = false;
    this.speechGeneration++;
    this.stopPolling();
    if (this.maxRecordTimer >= 0) {
      clearTimeout(this.maxRecordTimer);
      this.maxRecordTimer = -1;
    }
    this.cancelListeningInternal();
    this.stopSpeakingInternal(false);
    await this.releaseTask('recording');
    await this.releaseTask('playback');
    await this.destroySession();
    try {
      await this.postControl('disable');
    } catch (_e) { /* ignore */ }
    this.phase = 'disabled';
    this.userText = '';
    this.reply = '';
    this.error = '';
    this.updatedAt = Date.now();
    this.publish();
    this.log('disabled');
  }

  async dispose(): Promise<void> {
    await this.disable();
    this.attached = false;
    this.ctx = undefined;
  }

  private log(message: string): void {
    try {
      hilog.info(DOMAIN, TAG, '%{public}s', message);
    } catch (_e) { /* ignore */ }
  }

  private setError(message: string): void {
    this.error = message;
    this.updatedAt = Date.now();
    this.publish();
  }

  private publish(): void {
    this.updatedAt = Date.now();
    try {
      AppStorage.setOrCreate<string>('dshHeadsetVoiceStatus', this.statusJson());
    } catch (_e) { /* ignore */ }
  }

  private syncCurrentSession(): void {
    const sid: string = this.currentSessionId();
    if (sid.length > 0) {
      this.sessionId = sid;
      this.sessionTitle = this.currentSessionTitle();
    }
  }

  private currentSessionId(): string {
    try {
      const raw: string = AppStorage.get<string>('dshActiveSessionId') ?? '';
      const clean: string = raw.trim();
      return clean.length > 128 ? clean.substring(0, 128) : clean;
    } catch (_e) {
      return '';
    }
  }

  private currentSessionTitle(): string {
    try {
      const raw: string = AppStorage.get<string>('dshActiveSessionTitle') ?? '';
      return raw.trim().substring(0, 120);
    } catch (_e) {
      return '';
    }
  }

  private origin(): string {
    try {
      const raw: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
      const match: RegExpMatchArray | null = raw.trim().match(/^http:\/\/127\.0\.0\.1:[0-9]+/);
      return match === null ? '' : match[0];
    } catch (_e) {
      return '';
    }
  }

  private async httpCall(pathName: string, method: http.RequestMethod,
    body: string): Promise<HeadsetHostStatus | null> {
    const origin: string = this.origin();
    if (origin.length === 0) {
      return null;
    }
    let token: string = '';
    try {
      token = AppStorage.get<string>('dshLastHostToken') ?? '';
    } catch (_e) {
      token = '';
    }
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = body.length > 0
        ? {
          method: method,
          header: { 'content-type': 'application/json', 'x-dshm-token': token },
          extraData: body,
          expectDataType: http.HttpDataType.STRING,
          connectTimeout: 2000,
          readTimeout: 5000
        }
        : {
          method: method,
          header: { 'x-dshm-token': token },
          expectDataType: http.HttpDataType.STRING,
          connectTimeout: 2000,
          readTimeout: 3000
        };
      const response: http.HttpResponse = await request.request(origin + pathName, options);
      const text: string = typeof response.result === 'string' ? response.result : String(response.result);
      if (text.length === 0) {
        return null;
      }
      try {
        return JSON.parse(text) as HeadsetHostStatus;
      } catch (_e) {
        return null;
      }
    } catch (_e) {
      return null;
    } finally {
      request.destroy();
    }
  }

  private async postControl(action: string, phase: string = '', text: string = '',
    sessionId: string = '', sessionTitle: string = ''): Promise<HeadsetHostStatus | null> {
    const body: HeadsetControlRequest = { action: action };
    if (phase.length > 0) {
      body.phase = phase;
    }
    if (text.length > 0) {
      body.text = text;
    }
    if (sessionId.length > 0) {
      body.sessionId = sessionId;
    }
    if (sessionTitle.length > 0) {
      body.sessionTitle = sessionTitle;
    }
    return this.httpCall('/dshm-headset/control', http.RequestMethod.POST, JSON.stringify(body));
  }

  private async postPhase(phase: string): Promise<void> {
    if (!this.enabled) {
      return;
    }
    this.syncCurrentSession();
    await this.postControl('phase', phase, '', this.sessionId, this.sessionTitle);
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval((): void => { void this.pollHost(); }, POLL_MS);
    this.heartbeatTimer = setInterval((): void => { void this.heartbeatHost(); }, HEARTBEAT_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
    if (this.heartbeatTimer >= 0) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = -1;
    }
  }

  private async heartbeatHost(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    this.syncCurrentSession();
    try {
      await this.postControl('heartbeat', this.phase, '', this.sessionId, this.sessionTitle);
    } catch (_e) { /* ignore */ }
  }

  private async pollHost(): Promise<void> {
    if (!this.enabled || this.hostBusy) {
      return;
    }
    this.hostBusy = true;
    try {
      const host: HeadsetHostStatus | null = await this.httpCall('/dshm-headset/status', http.RequestMethod.GET, '');
      if (host === null) {
        return;
      }
      if (host.ok === false) {
        return;
      }
      if (this.phase !== 'thinking') {
        return;
      }
      if (host.phase === 'done' && typeof host.replySeq === 'number' && host.replySeq > this.lastHostReplySeq) {
        this.lastHostReplySeq = host.replySeq;
        const reply: string = typeof host.reply === 'string' ? host.reply : '';
        const speech: string = typeof host.speechText === 'string' && host.speechText.length > 0
          ? host.speechText : reply;
        this.reply = reply;
        const clean: string = cleanSpeechText(speech);
        if (clean.length > 0) {
          void this.speakReply(clean);
        } else {
          this.phase = 'idle';
          this.updateMetadata('DSHM 语音 · 按耳机键说话');
          this.setPlaybackState(false);
          void this.postPhase('idle');
          this.publish();
        }
      } else if (host.phase === 'error') {
        const detail: string = typeof host.error === 'string' && host.error.length > 0 ? host.error : '本轮执行失败';
        this.phase = 'idle';
        this.setError(detail);
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      } else if (host.phase === 'stopped') {
        this.phase = 'idle';
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
        this.publish();
      } else if (host.enabled === false && !this.hostReenableTried) {
        this.hostReenableTried = true;
        void this.postControl('enable');
      }
    } finally {
      this.hostBusy = false;
    }
  }

  private async ensureMicPermission(): Promise<boolean> {
    const ctx = this.ctx;
    if (ctx === undefined) {
      return false;
    }
    try {
      const at = abilityAccessCtrl.createAtManager();
      const result: PermissionRequestResult = await at.requestPermissionsFromUser(ctx, [MIC_PERMISSION]);
      return result.authResults.length > 0 && result.authResults[0] === GRANTED_CODE;
    } catch (_e) {
      return false;
    }
  }

  /** 同一进程内已授予就直接复用，避免每次按键都再走一次权限请求 IPC。 */
  private async ensureMicReady(): Promise<boolean> {
    if (this.micGranted) {
      return true;
    }
    const granted: boolean = await this.ensureMicPermission();
    if (granted) {
      this.micGranted = true;
    }
    return granted;
  }

  private async makeWantAgent(): Promise<WantAgent | undefined> {
    const ctx = this.ctx;
    if (ctx === undefined) {
      return undefined;
    }
    try {
      const info: wantAgent.WantAgentInfo = {
        wants: [
          {
            bundleName: ctx.abilityInfo.bundleName,
            abilityName: ctx.abilityInfo.name
          }
        ],
        actionType: wantAgent.OperationType.START_ABILITY,
        requestCode: 1
      };
      return await wantAgent.getWantAgent(info);
    } catch (_e) {
      return undefined;
    }
  }

  private async createSession(): Promise<void> {
    const ctx = this.ctx;
    if (ctx === undefined) {
      throw new Error('no context');
    }
    await this.destroySession();
    const session: AVSessionManager.AVSession = await AVSessionManager.createAVSession(ctx, 'dshm-headset-voice', 'audio');
    this.session = session;
    const metadata: AVSessionManager.AVMetadata = {
      assetId: 'dshm-headset',
      title: 'DSHM 语音 · 按耳机键说话',
      artist: 'DSHM'
    };
    await session.setAVMetadata(metadata);
    session.on('play', (): void => { this.onHeadsetButton('play'); });
    session.on('pause', (): void => { this.onHeadsetButton('pause'); });
    const state: AVSessionManager.AVPlaybackState = {
      state: AVSessionManager.PlaybackState.PLAYBACK_STATE_PAUSE
    };
    await session.setAVPlaybackState(state);
    const agent: WantAgent | undefined = await this.makeWantAgent();
    if (agent !== undefined) {
      try {
        await session.setLaunchAbility(agent);
      } catch (_e) { /* ignore */ }
    }
    await session.activate();
    this.log(`session created id=${session.sessionId}`);
  }

  private async destroySession(): Promise<void> {
    const session = this.session;
    this.session = undefined;
    if (session === undefined) {
      return;
    }
    try {
      await session.deactivate();
    } catch (_e) { /* ignore */ }
    try {
      await session.destroy();
    } catch (_e) { /* ignore */ }
    this.log('session destroyed');
  }

  private updateMetadata(title: string): void {
    const session = this.session;
    if (session === undefined) {
      return;
    }
    const metadata: AVSessionManager.AVMetadata = {
      assetId: 'dshm-headset',
      title: title,
      artist: this.sessionTitle.length > 0 ? this.sessionTitle : 'DSHM'
    };
    session.setAVMetadata(metadata).catch((_e: Object): void => {});
  }

  private setPlaybackState(playing: boolean): void {
    const session = this.session;
    if (session === undefined) {
      return;
    }
    const state: AVSessionManager.AVPlaybackState = {
      state: playing
        ? AVSessionManager.PlaybackState.PLAYBACK_STATE_PLAY
        : AVSessionManager.PlaybackState.PLAYBACK_STATE_PAUSE
    };
    session.setAVPlaybackState(state).catch((_e: Object): void => {});
  }

  private onHeadsetButton(_name: string): void {
    if (!this.enabled) {
      return;
    }
    const now: number = Date.now();
    if (now - this.lastButtonAt < 280) {
      return;
    }
    if (now - this.routeState.lastDropAt < ROUTE_GUARD_MS) {
      this.log('ignore button during audio route drop guard');
      return;
    }
    this.lastButtonAt = now;
    void this.handleButtonAction();
  }

  private async handleButtonAction(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    if (this.phase === 'idle') {
      await this.startListening();
      return;
    }
    if (this.phase === 'listening') {
      if (this.starting) {
        this.log('ignore button while listening is starting');
        return;
      }
      await this.finishListening();
      return;
    }
    if (this.phase === 'speaking') {
      this.stopSpeakingInternal(true);
      return;
    }
    this.log(`button ignored in phase=${this.phase}`);
  }

  private async acquireTask(kind: string): Promise<number> {
    const ctx = this.ctx;
    if (ctx === undefined) {
      return -1;
    }
    const agent: WantAgent | undefined = await this.makeWantAgent();
    if (agent === undefined) {
      return -1;
    }
    try {
      const request = new backgroundTaskManager.ContinuousTaskRequest();
      if (kind === 'recording') {
        request.backgroundTaskModes = [backgroundTaskManager.BackgroundTaskMode.MODE_AUDIO_RECORDING];
        request.backgroundTaskSubmodes = [backgroundTaskManager.BackgroundTaskSubmode.SUBMODE_NORMAL_NOTIFICATION];
      } else {
        request.backgroundTaskModes = [backgroundTaskManager.BackgroundTaskMode.MODE_AUDIO_PLAYBACK];
        request.backgroundTaskSubmodes = [backgroundTaskManager.BackgroundTaskSubmode.SUBMODE_NORMAL_NOTIFICATION];
      }
      request.wantAgent = agent;
      request.combinedTaskNotification = false;
      request.continuousTaskId = -1;
      const result: backgroundTaskManager.ContinuousTaskNotification =
        await backgroundTaskManager.startBackgroundRunning(ctx, request);
      this.log(`continuous task ${kind} started id=${String(result.continuousTaskId)}`);
      return typeof result.continuousTaskId === 'number' ? result.continuousTaskId : -1;
    } catch (e) {
      const err = e as BusinessError;
      this.log(`continuous task ${kind} failed code=${String(err.code)} message=${String(err.message)}`);
      return -1;
    }
  }

  private async releaseTask(kind: string): Promise<void> {
    const ctx = this.ctx;
    if (ctx === undefined) {
      return;
    }
    const id: number = kind === 'recording' ? this.recordingTaskId : this.playbackTaskId;
    if (kind === 'recording') {
      this.recordingTaskId = -1;
    } else {
      this.playbackTaskId = -1;
    }
    if (id < 0) {
      return;
    }
    try {
      await backgroundTaskManager.stopBackgroundRunning(ctx, id);
      this.log(`continuous task ${kind} stopped id=${String(id)}`);
    } catch (e) {
      const err = e as BusinessError;
      this.log(`continuous task ${kind} stop failed code=${String(err.code)} message=${String(err.message)}`);
    }
  }

  private async startListening(): Promise<void> {
    if (!this.enabled || this.phase !== 'idle') {
      return;
    }
    const granted: boolean = await this.ensureMicReady();
    if (!granted) {
      this.setError('需要麦克风权限才能听写');
      return;
    }
    if (this.phase !== 'idle') {
      return;
    }
    this.error = '';
    this.userText = '';
    this.reply = '';
    this.starting = true;
    this.phase = 'listening';
    this.updateMetadata('DSHM 语音 · 正在听写');
    this.setPlaybackState(false);
    this.publish();
    void this.postPhase('listening');
    this.log('listening start');
    const startedAt: number = Date.now();
    try {
      /* 录音与语音引擎并行启动：录音先跑起来，引擎初始化期间 PCM 进预录缓冲，避免用户开口前 2-4 个字被丢掉。 */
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
      } as audio.AudioCapturerOptions;
      const taskWork: Promise<number> = this.acquireTask('recording');
      const rec: HeadsetSpeechRecognizer = new HeadsetSpeechRecognizer(
        (text: string, _final: boolean): void => {
          if (this.phase === 'listening' && text.length > 0) {
            this.userText = text;
          }
        },
        (state: string, detail: string): void => {
          this.log(`speech ${state} ${detail}`);
        });
      this.speech = rec;
      this.speechReady = false;
      this.drainingPcm = false;
      this.pendingPcm = new Uint8Array(0);
      this.feedWork = Promise.resolve();
      const speechWork: Promise<void> = rec.start();
      speechWork.catch((_e: Object): void => {});
      const capWork: Promise<audio.AudioCapturer> = audio.createAudioCapturer(options);
      this.recordingTaskId = await taskWork;
      if (this.phase !== 'listening') {
        this.starting = false;
        rec.cancel();
        this.speech = undefined;
        capWork.then((c: audio.AudioCapturer): void => { c.release().catch((_e: Object): void => {}); },
          (): void => {});
        await this.releaseTask('recording');
        return;
      }
      const cap: audio.AudioCapturer = await capWork;
      if (this.phase !== 'listening') {
        this.starting = false;
        try { await cap.release(); } catch (_e) { /* ignore */ }
        rec.cancel();
        this.speech = undefined;
        await this.releaseTask('recording');
        return;
      }
      this.capturer = cap;
      cap.on('readData', (buf: ArrayBuffer): void => {
        if (this.capturer !== cap) {
          return;
        }
        this.onPcm(buf);
      });
      await cap.start();
      const captureMs: number = Date.now() - startedAt;
      if (this.phase !== 'listening') {
        this.starting = false;
        await this.stopCapturer();
        rec.cancel();
        this.speech = undefined;
        await this.releaseTask('recording');
        return;
      }
      await speechWork;
      if (this.phase !== 'listening') {
        this.starting = false;
        await this.stopCapturer();
        rec.cancel();
        this.speech = undefined;
        await this.releaseTask('recording');
        return;
      }
      this.speechReady = true;
      const buffered: number = this.pendingPcm.length;
      this.kickPcmDrain();
      this.log(`listening ready capture=${captureMs}ms speech=${Date.now() - startedAt}ms buffered=${buffered}B`);
      this.maxRecordTimer = setTimeout((): void => {
        this.maxRecordTimer = -1;
        if (this.phase === 'listening' && !this.starting) {
          void this.finishListening();
        }
      }, MAX_RECORD_MS);
      this.starting = false;
    } catch (e) {
      const err = e as BusinessError;
      this.log(`listening start failed code=${String(err.code)} message=${String(err.message)}`);
      this.starting = false;
      this.micGranted = false;
      this.cancelListeningInternal();
      await this.releaseTask('recording');
      if (this.enabled) {
        this.phase = 'idle';
        this.setError(`听写启动失败：${err.message ?? String(e)}`);
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
    }
  }

  private onPcm(buf: ArrayBuffer): void {
    const incoming: Uint8Array = new Uint8Array(buf);
    if (incoming.length === 0) {
      return;
    }
    const merged: Uint8Array = new Uint8Array(this.pendingPcm.length + incoming.length);
    merged.set(this.pendingPcm, 0);
    merged.set(incoming, this.pendingPcm.length);
    this.pendingPcm = merged;
    if (!this.speechReady) {
      if (this.pendingPcm.length > MAX_PREROLL_BYTES) {
        this.pendingPcm = this.pendingPcm.slice(this.pendingPcm.length - MAX_PREROLL_BYTES);
      }
      return;
    }
    this.kickPcmDrain();
  }

  /** 把预录缓冲 + 实时 PCM 按 640B/20ms 块串行送入语音引擎。 */
  private kickPcmDrain(): void {
    const rec: HeadsetSpeechRecognizer | undefined = this.speech;
    if (!this.speechReady || this.drainingPcm || rec === undefined) {
      return;
    }
    this.drainingPcm = true;
    const run = async (): Promise<void> => {
      try {
        while (this.speechReady && this.speech === rec && this.pendingPcm.length >= CHUNK_BYTES) {
          const chunk: Uint8Array = new Uint8Array(CHUNK_BYTES);
          chunk.set(this.pendingPcm.subarray(0, CHUNK_BYTES), 0);
          this.pendingPcm = this.pendingPcm.slice(CHUNK_BYTES);
          const backlog: boolean = this.pendingPcm.length >= CHUNK_BYTES;
          await rec.appendPcm(chunk);
          /* 预录回放时稍作节流，避免短时间把数百毫秒音频一次性灌给引擎。 */
          if (backlog) {
            await sleep(4);
          }
        }
      } finally {
        this.drainingPcm = false;
      }
    };
    this.feedWork = this.feedWork.then(run).catch((_e: Object): void => {
      this.drainingPcm = false;
    });
  }

  private async stopCapturer(): Promise<void> {
    const cap = this.capturer;
    this.capturer = undefined;
    if (cap !== undefined) {
      try {
        cap.off('readData');
      } catch (_e) { /* ignore */ }
      try {
        await cap.stop();
      } catch (_e) { /* ignore */ }
      try {
        await cap.release();
      } catch (_e) { /* ignore */ }
    }
  }

  private cancelListeningInternal(): void {
    this.starting = false;
    if (this.maxRecordTimer >= 0) {
      clearTimeout(this.maxRecordTimer);
      this.maxRecordTimer = -1;
    }
    const cap = this.capturer;
    this.capturer = undefined;
    if (cap !== undefined) {
      try {
        cap.off('readData');
      } catch (_e) { /* ignore */ }
      cap.stop().catch((_e: Object): void => {});
      cap.release().catch((_e: Object): void => {});
    }
    const rec = this.speech;
    this.speech = undefined;
    if (rec !== undefined) {
      rec.cancel();
    }
    this.pendingPcm = new Uint8Array(0);
    this.feedWork = Promise.resolve();
    this.speechReady = false;
    this.drainingPcm = false;
  }

  private async finishListening(): Promise<void> {
    if (this.phase !== 'listening' || this.starting) {
      return;
    }
    this.phase = 'transcribing';
    if (this.maxRecordTimer >= 0) {
      clearTimeout(this.maxRecordTimer);
      this.maxRecordTimer = -1;
    }
    this.updateMetadata('DSHM 语音 · 正在识别');
    this.publish();
    void this.postPhase('transcribing');
    await this.stopCapturer();
    await this.releaseTask('recording');
    const rec = this.speech;
    let text: string = '';
    if (rec !== undefined) {
      try {
        /* 收尾时把不足 640B 的尾包补零后送入，避免最后半个字/尾音被截断。 */
        if (this.speechReady && this.pendingPcm.length > 0) {
          const paddedLen: number = Math.ceil(this.pendingPcm.length / CHUNK_BYTES) * CHUNK_BYTES;
          const padded: Uint8Array = new Uint8Array(paddedLen);
          padded.set(this.pendingPcm, 0);
          this.pendingPcm = padded;
          this.kickPcmDrain();
        }
        await this.feedWork;
        text = await rec.finish(8000);
      } catch (e) {
        const err = e as BusinessError;
        this.log(`speech finish failed code=${String(err.code)} message=${String(err.message)}`);
        rec.release();
      }
    }
    this.speech = undefined;
    this.speechReady = false;
    this.drainingPcm = false;
    const clean: string = text.trim();
    if (clean.length === 0) {
      if (this.enabled) {
        this.phase = 'idle';
        this.setError('没有识别到语音，请再试一次');
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
      return;
    }
    this.userText = clean;
    const sid: string = this.currentSessionId();
    const title: string = this.currentSessionTitle();
    if (sid.length === 0) {
      if (this.enabled) {
        this.phase = 'idle';
        this.setError('请先在 DSHM 中选择一个会话');
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
      return;
    }
    this.sessionId = sid;
    this.sessionTitle = title;
    this.reply = '';
    this.error = '';
    this.phase = 'thinking';
    this.updateMetadata('DSHM 语音 · 正在执行');
    this.setPlaybackState(false);
    this.publish();
    try {
      const host: HeadsetHostStatus | null = await this.postControl('ask', '', clean, sid, title);
      if (host === null || host.ok === false) {
        const msg: string = host !== null && typeof host.message === 'string' && host.message.length > 0
          ? host.message : (host !== null && typeof host.error === 'string' && host.error.length > 0
            ? host.error : '宿主未响应');
        throw new Error(msg);
      }
      this.log(`ask sent session=${sid} textLen=${clean.length}`);
    } catch (e) {
      const msg: string = e instanceof Error ? e.message : String(e);
      if (this.enabled) {
        this.phase = 'idle';
        this.setError(`发送失败：${msg}`);
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
    }
  }

  private async ensureTts(): Promise<textToSpeech.TextToSpeechEngine | undefined> {
    if (this.tts !== undefined) {
      return this.tts;
    }
    try {
      const params: textToSpeech.CreateEngineParams = {
        language: 'zh-CN',
        person: 13,
        online: 1
      };
      const engine: textToSpeech.TextToSpeechEngine = await textToSpeech.createEngine(params);
      this.tts = engine;
      engine.setListener({
        onStart: (_requestId: string, _response: textToSpeech.StartResponse): void => {
          this.log('tts onStart');
        },
        onComplete: (_requestId: string, _response: textToSpeech.CompleteResponse): void => {
          this.log('tts onComplete');
          this.resolveTts(true);
        },
        onStop: (_requestId: string, _response: textToSpeech.StopResponse): void => {
          this.log('tts onStop');
          this.resolveTts(true);
        },
        onError: (_requestId: string, errorCode: number, errorMessage: string): void => {
          this.log(`tts onError code=${String(errorCode)} message=${String(errorMessage)}`);
          this.resolveTts(false);
        }
      });
      return engine;
    } catch (e) {
      const err = e as BusinessError;
      this.log(`tts create failed code=${String(err.code)} message=${String(err.message)}`);
      return undefined;
    }
  }

  private resolveTts(ok: boolean): void {
    const resolve = this.ttsResolve;
    this.ttsResolve = undefined;
    if (resolve !== undefined) {
      resolve(ok);
    }
  }

  private async speakReply(text: string): Promise<void> {
    if (!this.enabled || this.phase !== 'thinking') {
      return;
    }
    const clean: string = cleanSpeechText(text);
    if (clean.length === 0) {
      this.phase = 'idle';
      this.updateMetadata('DSHM 语音 · 按耳机键说话');
      this.setPlaybackState(false);
      void this.postPhase('idle');
      this.publish();
      return;
    }
    this.phase = 'speaking';
    const gen: number = ++this.speechGeneration;
    this.updateMetadata('DSHM 语音 · 正在播报');
    this.setPlaybackState(true);
    this.publish();
    void this.postPhase('speaking');
    this.playbackTaskId = await this.acquireTask('playback');
    if (gen !== this.speechGeneration || !this.enabled) {
      await this.releaseTask('playback');
      return;
    }
    const engine = await this.ensureTts();
    if (engine === undefined) {
      await this.releaseTask('playback');
      if (gen === this.speechGeneration && this.enabled) {
        this.phase = 'idle';
        this.setError('语音播报不可用');
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
      return;
    }
    try {
      const requestId: string = `dshm-headset-tts-${Date.now()}`;
      const finished: Promise<boolean> = new Promise<boolean>((resolve: (ok: boolean) => void): void => {
        this.ttsResolve = resolve;
      });
      engine.speak(clean, { requestId: requestId });
      const timeoutMs: number = Math.max(30000, Math.min(180000, clean.length * 220));
      const timeout: Promise<boolean> = sleep(timeoutMs).then((): boolean => false);
      const ok: boolean = await Promise.race([finished, timeout]);
      if (!ok) {
        try {
          engine.stop();
        } catch (_e) { /* ignore */ }
      }
    } catch (e) {
      const err = e as BusinessError;
      this.log(`tts speak failed code=${String(err.code)} message=${String(err.message)}`);
    }
    if (gen !== this.speechGeneration) {
      return;
    }
    this.ttsResolve = undefined;
    await this.releaseTask('playback');
    if (this.enabled && gen === this.speechGeneration) {
      this.phase = 'idle';
      this.updateMetadata('DSHM 语音 · 按耳机键说话');
      this.setPlaybackState(false);
      void this.postPhase('idle');
      this.publish();
      this.log('speaking done');
    }
  }

  private stopSpeakingInternal(updateHost: boolean): void {
    if (this.phase !== 'speaking' && this.ttsResolve === undefined) {
      return;
    }
    this.speechGeneration++;
    const resolve = this.ttsResolve;
    this.ttsResolve = undefined;
    if (resolve !== undefined) {
      resolve(false);
    }
    const engine = this.tts;
    if (engine !== undefined) {
      try {
        engine.stop();
      } catch (_e) { /* ignore */ }
    }
    void this.releaseTask('playback');
    if (this.enabled) {
      this.phase = 'idle';
      this.updateMetadata('DSHM 语音 · 按耳机键说话');
      this.setPlaybackState(false);
      if (updateHost) {
        void this.postPhase('idle');
      }
      this.publish();
    }
  }

  private bindAudioRoute(): void {
    if (this.routeBound) {
      return;
    }
    this.routeBound = true;
    try {
      const mgr: audio.AudioManager = audio.getAudioManager();
      const routing: audio.AudioRoutingManager = mgr.getRoutingManager();
      routing.on('deviceChange', audio.DeviceFlag.ALL_DEVICES_FLAG, (action: audio.DeviceChangeAction): void => {
        if (action.type === audio.DeviceChangeType.DISCONNECT) {
          let headsetLost: boolean = false;
          for (const d of action.deviceDescriptors) {
            if (isHeadsetOutputType(d.deviceType)) {
              headsetLost = true;
              break;
            }
          }
          if (headsetLost) {
            this.onAudioRouteLost();
          }
        }
      });
    } catch (e) {
      const err = e as BusinessError;
      this.log(`route deviceChange bind failed code=${String(err.code)} message=${String(err.message)}`);
    }
    try {
      const mgr: audio.AudioManager = audio.getAudioManager();
      const sessionMgr: audio.AudioSessionManager = mgr.getSessionManager();
      sessionMgr.on('currentOutputDeviceChanged', (info: audio.CurrentOutputDeviceChangedEvent): void => {
        if (info.changeReason === audio.AudioStreamDeviceChangeReason.REASON_OLD_DEVICE_UNAVAILABLE) {
          this.onAudioRouteLost();
        }
      });
    } catch (e) {
      const err = e as BusinessError;
      this.log(`route currentOutputDeviceChanged bind failed code=${String(err.code)} message=${String(err.message)}`);
    }
  }

  private onAudioRouteLost(): void {
    this.routeState.lastDropAt = Date.now();
    this.log(`audio route lost phase=${this.phase}`);
    if (this.phase === 'listening') {
      this.cancelListeningInternal();
      void this.releaseTask('recording');
      if (this.enabled) {
        this.phase = 'idle';
        this.setError('耳机已断开，听写已取消');
        this.updateMetadata('DSHM 语音 · 按耳机键说话');
        this.setPlaybackState(false);
        void this.postPhase('idle');
      }
    } else if (this.phase === 'speaking') {
      this.stopSpeakingInternal(true);
    }
  }
}
