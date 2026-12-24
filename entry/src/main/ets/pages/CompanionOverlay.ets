import { common } from '@kit.AbilityKit';
import { abilityAccessCtrl } from '@kit.AbilityKit';
import type { Permissions, PermissionRequestResult } from '@kit.AbilityKit';
import { http } from '@kit.NetworkKit';
import { audio } from '@kit.AudioKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { uiMaterial } from '@kit.ArkUI';
import { ReadAloud, LocalPrefs, tintedMaterial, HeadsetVoiceController } from 'platform';
import { Fs, HarmonyColor, Lh, Radius, Sp } from 'appstate';
import { SystemSpeechRecognizer, forceReleaseSystemSpeech } from '../speech/SystemSpeechRecognizer';
import type { SystemSpeechEvents } from '../speech/SystemSpeechRecognizer';
import { CompanionWindowHolder } from './CompanionWindowHolder';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'companion-overlay';
const MIC_PERMISSION: Permissions = 'ohos.permission.MICROPHONE';
const GRANTED_CODE: number = 0;
const CHUNK_BYTES: number = 640;
const MAX_RECORD_MS: number = 15000;
const POLL_MS: number = 300;
const AUTO_FINISH_DELAY_MS: number = 180;
const SPEECH_PEAK: number = 1200;
const SILENCE_PEAK: number = 500;
const SILENCE_HOLD_MS: number = 650;
const SPEECH_WAITDOG_MS: number = 30000;
const AUTO_LISTEN_DELAY_MS: number = 180;
const MODE_KEYS: string[] = ['dry-run', 'guide', 'drive'];
const VOICE_KEYS: string[] = ['female', 'male', 'online'];

interface CompanionStatus {
  ok?: boolean;
  supported?: boolean;
  armed?: boolean;
  mode?: string;
  modeLabel?: string;
  sessionId?: string;
  phase?: string;
  userText?: string;
  reply?: string;
  error?: string;
  code?: string;
  message?: string;
  updatedAt?: number;
}

interface CompanionControlBody {
  action: string;
  mode?: string;
  text?: string;
}

/** 识别事件只回调两个纯函数，避免页面 struct 作为类型跨模块引用。 */
class OverlaySpeechEvents implements SystemSpeechEvents {
  private readonly onText: (live: string, text: string) => void;
  private readonly onStateChange: (state: string, detail: string) => void;

  constructor(onText: (live: string, text: string) => void,
    onStateChange: (state: string, detail: string) => void) {
    this.onText = onText;
    this.onStateChange = onStateChange;
  }

  onTranscript(live: string, text: string): void {
    this.onText(live, text);
  }

  onState(state: string, detail: string): void {
    this.onStateChange(state, detail);
  }
}

/**
 * 语音/屏幕伴随悬浮条（方案 B 第一版）。
 *
 * 状态源是宿主 /dshm-companion/status；语音识别在进程内用 Core Speech Kit
 * （SystemSpeechRecognizer + AudioCapturer），回复用平台 ReadAloud 播报。
 * 没有 Python sidecar，也没有额外模型通道：识别文本直接交给宿主用 DSH 现有
 * sessionController + CUA 工具执行，宿主按 dry-run/guide/drive 做门禁。
 */
@Entry
@Component
struct CompanionOverlay {
  @State private mode: string = 'dry-run';
  @State private armed: boolean = false;
  @State private phase: string = 'idle';
  @State private userText: string = '';
  @State private reply: string = '';
  @State private liveText: string = '';
  @State private listening: boolean = false;
  @State private starting: boolean = false;
  @State private busy: boolean = false;
  @State private connected: boolean = false;
  @State private errorText: string = '';
  @State private voice: string = 'female';
  @State private voiceBusy: boolean = false;
  @State private voiceNotice: string = '';
  @State private opacityPercent: number = 100;
  @State private opacityOpen: boolean = false;
  @State private speaking: boolean = false;
  @State private pinned: boolean = false;
  @State private speakEnabled: boolean = true;

  private abilityCtx: common.UIAbilityContext | undefined = undefined;
  private waitingSpeechEnd: boolean = false;
  private autoListenTimer: number = -1;
  private speechWaitTimer: number = -1;
  private prefStore: LocalPrefs = new LocalPrefs();
  private pollTimer: number = -1;
  private recordTimer: number = -1;
  private autoFinishTimer: number = -1;
  private speechHeard: boolean = false;
  private lastVoiceAt: number = 0;
  private tickBusy: boolean = false;
  private closed: boolean = false;
  private lastArmAttemptAt: number = 0;
  private talkGeneration: number = 0;
  private recognizer: SystemSpeechRecognizer | undefined = undefined;
  private capturer: audio.AudioCapturer | undefined = undefined;
  private pending: Uint8Array = new Uint8Array(0);
  private feedWork: Promise<void> = Promise.resolve();
  private lastSpokenReply: string = '';
  private localError: string = '';
  private hostError: string = '';
  private pendingAsk: Promise<void> | null = null;
  private opacitySaveTimer: number = -1;
  private readAloud: ReadAloud = ReadAloud.sharedInstance();

  /* 沉浸光感材质（API 26 uiMaterial）：不支持时 helper 返回 undefined，由系统表面色兜底。 */
  private readonly panelMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('thick', true, '', true);
  private readonly modeTrackMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('thin', true, '', false);
  private readonly voiceTrackMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('thin', true, '', false);
  private readonly badgeMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('regular', true, '', true);
  private readonly primaryMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('regular', true, '', true);

  aboutToAppear(): void {
    try {
      this.abilityCtx = getContext(this) as common.UIAbilityContext;
    } catch (_e) {
      this.abilityCtx = undefined;
    }
    this.loadSavedVoice();
    this.pinned = CompanionWindowHolder.pinned;
    this.readAloud.setFinishHook((): void => {
      this.onSpeechFinished();
    });
    void this.tick();
    this.pollTimer = setInterval((): void => { void this.tick(); }, POLL_MS);
  }

  /** 读取上次选择的播报音色并同步给共享 ReadAloud。 */
  private loadSavedVoice(): void {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined) {
      return;
    }
    this.prefStore.attach(ctx).then((): void => {
      this.prefStore.loadCompanionOpacity().then((value: number): void => {
        if (!this.closed && value >= 35 && value <= 100) {
          this.opacityPercent = value;
        }
      }).catch((): void => { /* 读取失败保持 100% */ });
      this.prefStore.loadCompanionSpeak().then((enabled: boolean): void => {
        if (!this.closed) {
          this.speakEnabled = enabled;
        }
      }).catch((): void => { /* 读取失败默认播报 */ });
      this.prefStore.loadCompanionVoice().then((saved: string): void => {
        if (this.closed || VOICE_KEYS.indexOf(saved) < 0) {
          return;
        }
        if (this.readAloud.getVoice() === saved) {
          this.voice = saved;
          return;
        }
        this.voiceBusy = true;
        this.voiceNotice = saved === 'male' ? '正在准备男声音色…'
          : (saved === 'online' ? '正在准备在线小艺音色…' : '正在切换音色…');
        this.readAloud.setVoice(saved).then((ok: boolean): void => {
          if (this.closed) {
            return;
          }
          this.voiceBusy = false;
          this.voiceNotice = '';
          if (ok) {
            this.voice = saved;
          }
        }).catch((): void => {
          this.voiceBusy = false;
          this.voiceNotice = '';
        });
      }).catch((): void => { /* 读取失败按默认女声 */ });
    }).catch((): void => { /* 偏好库不可用按默认女声 */ });
  }

  aboutToDisappear(): void {
    this.closed = true;
    if (this.opacitySaveTimer >= 0) {
      clearTimeout(this.opacitySaveTimer);
      this.opacitySaveTimer = -1;
      void this.prefStore.saveCompanionOpacity(this.opacityPercent);
    }
    this.waitingSpeechEnd = false;
    this.speaking = false;
    this.readAloud.setFinishHook(undefined);
    this.stopTimers();
    this.cancelRecording();
    this.readAloud.stop();
    /* 异常销毁路径也尽力通知宿主解除武装；正常关闭已在 closeOverlay 中等待完成。 */
    void this.postControl('close');
  }

  private stopTimers(): void {
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
    if (this.recordTimer >= 0) {
      clearInterval(this.recordTimer);
      this.recordTimer = -1;
    }
    this.cancelAutoFinish();
    this.cancelAutoListen();
    this.cancelSpeechWait();
  }

  private origin(): string {
    const raw: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
    const match: RegExpMatchArray | null = raw.trim().match(/^http:\/\/127\.0\.0\.1:[0-9]+/);
    return match === null ? '' : match[0];
  }

  private async httpJson(path: string, method: http.RequestMethod, body: string): Promise<CompanionStatus | null> {
    const origin: string = this.origin();
    if (origin.length === 0) {
      return null;
    }
    const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = body.length > 0
        ? {
          method: method,
          header: { 'content-type': 'application/json', 'x-dshm-token': token },
          extraData: body,
          expectDataType: http.HttpDataType.STRING,
          connectTimeout: 2000,
          readTimeout: 8000
        }
        : {
          method: method,
          header: { 'x-dshm-token': token },
          expectDataType: http.HttpDataType.STRING,
          connectTimeout: 2000,
          readTimeout: 4000
        };
      const response = await request.request(origin + path, options);
      const text: string = String(response.result ?? '');
      if (text.length === 0) {
        return null;
      }
      try {
        return JSON.parse(text) as CompanionStatus;
      } catch (_e) {
        return null;
      }
    } catch (_e) {
      return null;
    } finally {
      request.destroy();
    }
  }

  private async postControl(action: string, mode: string = '', text: string = ''): Promise<CompanionStatus | null> {
    const body: CompanionControlBody = { action: action };
    if (mode.length > 0) {
      body.mode = mode;
    }
    if (text.length > 0) {
      body.text = text;
    }
    return this.httpJson('/dshm-companion/control', http.RequestMethod.POST, JSON.stringify(body));
  }

  private async tick(): Promise<void> {
    if (this.closed || this.tickBusy) {
      return;
    }
    this.tickBusy = true;
    try {
      const status: CompanionStatus | null = await this.httpJson('/dshm-companion/status', http.RequestMethod.GET, '');
      if (this.closed) {
        return;
      }
      if (status === null) {
        this.connected = false;
        this.localError = '';
        this.hostError = '未连接宿主';
        this.errorText = this.hostError;
        return;
      }
      this.connected = true;
      this.applyStatus(status);
      if (status.supported === false) {
        this.setLocalError('当前设备形态不支持语音伴随（仅 PC / 2in1）');
        return;
      }
      /* 宿主重启或心跳超时解除武装后，悬浮条仍在轮询时自动重新进入当前模式。 */
      if (!this.armed && Date.now() - this.lastArmAttemptAt > 3000) {
        this.lastArmAttemptAt = Date.now();
        const armedStatus: CompanionStatus | null = await this.postControl('mode', this.mode);
        if (armedStatus !== null && !this.closed) {
          this.applyStatus(armedStatus);
        }
      }
    } finally {
      this.tickBusy = false;
    }
  }

  private applyStatus(status: CompanionStatus): void {
    const previousPhase: string = this.phase;
    if (typeof status.mode === 'string' && MODE_KEYS.indexOf(status.mode) >= 0) {
      this.mode = status.mode;
    }
    this.armed = status.armed === true;
    if (typeof status.phase === 'string' && status.phase.length > 0) {
      this.phase = status.phase;
    }
    this.userText = typeof status.userText === 'string' ? status.userText : '';
    const reply: string = typeof status.reply === 'string' ? status.reply : '';
    this.reply = reply;
    let nextHostError: string = '';
    if (typeof status.error === 'string' && status.error.length > 0) {
      nextHostError = status.error;
    } else if (status.ok === false && typeof status.message === 'string' && status.message.length > 0) {
      nextHostError = status.message;
    } else if (status.ok === false) {
      nextHostError = '宿主拒绝了本次操作';
    }
    this.hostError = nextHostError;
    if (nextHostError.length > 0) {
      this.localError = '';
      this.errorText = nextHostError;
    } else if (this.localError.length > 0) {
      this.errorText = this.localError;
    } else {
      this.errorText = '';
    }
    if (this.armed && this.phase === 'done' && !this.busy) {
      if (reply.length > 0 && reply !== this.lastSpokenReply) {
        this.lastSpokenReply = reply;
        const started: boolean = this.speak(reply);
        if (!started) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
      } else if (previousPhase !== 'done' && !this.speaking && !this.waitingSpeechEnd) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
    }
  }

  /** 本地错误（权限、识别为空等）不被 800ms 状态轮询冲掉；下一次用户动作或宿主错误再清除。 */
  private setLocalError(message: string): void {
    this.localError = message;
    this.hostError = '';
    this.errorText = message;
  }

  private clearErrors(): void {
    this.localError = '';
    this.hostError = '';
    this.errorText = '';
  }

  private plainText(text: string): string {
    /* 反引号用 \x60 表示：避免死代码门禁的字符串剥离器把正则里的反引号误当模板串起点。 */
    return text.replace(/[\x60*#>]/g, '').replace(/\s+/g, ' ').trim();
  }

  private speak(text: string): boolean {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined || this.closed || !this.speakEnabled) {
      return false;
    }
    const clean: string = this.plainText(text);
    if (clean.length === 0) {
      return false;
    }
    /* 播报前立刻停掉麦克风与识别，避免把自己的 TTS 声音重新接进下一轮指令。 */
    this.cancelAutoListen();
    this.cancelAutoFinish();
    if (this.listening || this.starting) {
      this.cancelRecording();
    }
    this.liveText = '';
    this.speechHeard = false;
    try {
      /* 语音伴随独占音频：隐藏 TextReader 的播放控制条，不弹出网页播放按钮。 */
      const outcome: string = this.readAloud.start(ctx, clean, true);
      if (outcome === 'started' || outcome === 'fallback') {
        this.speaking = true;
        this.waitingSpeechEnd = true;
        this.armSpeechWaitdog();
        return true;
      }
    } catch (_e) {
      /* 播报失败不影响文字回复 */
    }
    return false;
  }

  /** 播报结束（系统 TextReader 或 TTS 回调）后，连续对话自动重新开始收音。 */
  private onSpeechFinished(): void {
    this.cancelSpeechWait();
    if (!this.waitingSpeechEnd && !this.speaking) {
      return;
    }
    this.waitingSpeechEnd = false;
    this.speaking = false;
    if (this.closed) {
      return;
    }
    if (this.phase === 'done') {
      this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
    }
  }

  /** 安全兜底：播报结束事件异常丢失时，超时后也恢复连续收音。 */
  private armSpeechWaitdog(): void {
    this.cancelSpeechWait();
    this.speechWaitTimer = setTimeout((): void => {
      this.speechWaitTimer = -1;
      if (this.waitingSpeechEnd) {
        this.onSpeechFinished();
      }
    }, SPEECH_WAITDOG_MS);
  }

  private cancelSpeechWait(): void {
    if (this.speechWaitTimer >= 0) {
      clearTimeout(this.speechWaitTimer);
      this.speechWaitTimer = -1;
    }
  }

  private scheduleAutoListen(delayMs: number): void {
    if (this.closed || this.autoListenTimer >= 0) {
      return;
    }
    this.autoListenTimer = setTimeout((): void => {
      this.autoListenTimer = -1;
      if (this.closed || !this.connected || !this.armed) {
        return;
      }
      if (this.listening || this.starting || this.busy || this.voiceBusy || this.phase === 'thinking') {
        return;
      }
      if (this.speaking || this.waitingSpeechEnd) {
        return;
      }
      if (this.phase !== 'done') {
        return;
      }
      void this.startTalk();
    }, delayMs);
  }

  private cancelAutoListen(): void {
    if (this.autoListenTimer >= 0) {
      clearTimeout(this.autoListenTimer);
      this.autoListenTimer = -1;
    }
  }

  private modeLabel(mode: string = this.mode): string {
    if (mode === 'drive') {
      return '执行';
    }
    if (mode === 'guide') {
      return '引导';
    }
    return '预览';
  }

  private modeColor(mode: string): Resource {
    if (mode === 'drive') {
      return HarmonyColor.ALERT;
    }
    return HarmonyColor.BRAND;
  }

  private voiceLabel(voice: string): string {
    if (voice === 'male') {
      return '男声';
    }
    if (voice === 'online') {
      return '在线';
    }
    return '女声';
  }

  /** 切换播报音色（男声首次会下载系统语音包；允许在自动聆听时切换，会先结束本次收音）。 */
  private async changeVoice(voice: string): Promise<void> {
    if (this.voiceBusy || this.busy || this.phase === 'thinking'
      || VOICE_KEYS.indexOf(voice) < 0 || voice === this.voice) {
      return;
    }
    this.opacityOpen = false;
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.waitingSpeechEnd = false;
    this.speaking = false;
    if (this.listening || this.starting) {
      this.cancelRecording();
    }
    this.readAloud.stop();
    this.voiceBusy = true;
    this.voiceNotice = voice === 'male' ? '正在准备男声音色…（首次需下载语音包）'
      : (voice === 'online' ? '正在切换在线小艺音色…' : '正在切换女声音色…');
    this.clearErrors();
    try {
      const ok: boolean = await this.readAloud.setVoice(voice);
      if (this.closed) {
        return;
      }
      if (!ok) {
        this.setLocalError('音色切换失败：男声音色包下载失败或不可用');
        return;
      }
      this.voice = voice;
      await this.prefStore.saveCompanionVoice(voice);
      if (this.phase === 'done') {
        this.scheduleAutoListen(250);
      }
    } catch (e) {
      const err = e as BusinessError;
      this.setLocalError('音色切换失败：' + (err.message ?? String(e)));
    } finally {
      this.voiceBusy = false;
      this.voiceNotice = '';
    }
  }

  private async changeMode(mode: string): Promise<void> {
    if (this.busy || this.voiceBusy || MODE_KEYS.indexOf(mode) < 0) {
      return;
    }
    this.opacityOpen = false;
    this.busy = true;
    try {
      this.lastArmAttemptAt = Date.now();
      const status: CompanionStatus | null = await this.postControl('mode', mode);
      if (status === null) {
        this.setLocalError('切换模式失败：未连接宿主');
        return;
      }
      this.connected = true;
      this.applyStatus(status);
    } finally {
      this.busy = false;
    }
  }

  private async ensureMicPermission(): Promise<boolean> {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined) {
      return false;
    }
    try {
      const manager = abilityAccessCtrl.createAtManager();
      const result: PermissionRequestResult =
        await manager.requestPermissionsFromUser(ctx as common.Context, [MIC_PERMISSION]);
      return result.authResults.length > 0 && result.authResults[0] === GRANTED_CODE;
    } catch (_e) {
      return false;
    }
  }

  private toggleTalk(): void {
    if (this.busy || this.starting || this.voiceBusy) {
      return;
    }
    this.opacityOpen = false;
    this.cancelAutoListen();
    if (this.listening) {
      void this.finishTalk();
      return;
    }
    if (this.speaking || this.waitingSpeechEnd) {
      /* 用户主动打断播报，立刻进入下一轮收音。 */
      this.readAloud.stop();
      this.cancelSpeechWait();
      this.waitingSpeechEnd = false;
      this.speaking = false;
      void this.startTalk();
      return;
    }
    if (this.phase === 'thinking') {
      this.setLocalError('上一轮还在执行，请先点停止');
      return;
    }
    void this.startTalk();
  }

  private async startTalk(): Promise<void> {
    if (this.closed || this.listening || this.starting) {
      return;
    }
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.waitingSpeechEnd = false;
    this.speaking = false;
    /* 确保上一轮播报已停，再打开麦克风，避免提示音被识别成新指令。 */
    this.readAloud.stop();
    this.starting = true;
    this.clearErrors();
    this.liveText = '';
    this.speechHeard = false;
    this.lastVoiceAt = 0;
    this.cancelAutoFinish();
    const generation: number = ++this.talkGeneration;
    try {
      if (this.origin().length === 0) {
        this.setLocalError('未连接宿主，请先打开 DSHM');
        return;
      }
      const granted: boolean = await this.ensureMicPermission();
      if (generation !== this.talkGeneration || this.closed) {
        return;
      }
      if (!granted) {
        this.setLocalError('需要麦克风权限才能语音说话');
        return;
      }
      /*
       * 与耳机语音互斥：两者都持有系统语音引擎 + AudioCapturer，同时开会抢麦；
       * 伴随要收音时先把耳机语音关掉，保证语音伴随独占音频。
       */
      try {
        const headset = HeadsetVoiceController.sharedInstance();
        if (headset.isEnabled()) {
          await headset.disable();
          if (generation !== this.talkGeneration || this.closed) {
            return;
          }
          hilog.info(DOMAIN, TAG, '已关闭耳机语音，让出麦克风给语音伴随');
        }
      } catch (_e) { /* 耳机语音不可用时忽略 */ }
      forceReleaseSystemSpeech();
      const events: SystemSpeechEvents = new OverlaySpeechEvents(
        (live: string, text: string): void => {
          if (this.closed) {
            return;
          }
          if (live.length > 0 || text.length > 0) {
            this.speechHeard = true;
          }
          this.liveText = live.length > 0 ? live : text;
        },
        (state: string, detail: string): void => {
          if (this.closed) {
            return;
          }
          /*
           * 系统语音识别 VAD 事件：code=1 说话开始，code=3 说话结束。
           * 原生听写就是说完自动结束，这里不再要求用户再点一次发送。
           */
          if (state === 'onEvent') {
            if (detail.indexOf('code=1') === 0) {
              this.speechHeard = true;
              this.lastVoiceAt = Date.now();
            } else if (detail.indexOf('code=3') === 0 && this.speechHeard) {
              this.scheduleAutoFinish(AUTO_FINISH_DELAY_MS);
            }
            return;
          }
          if (state === 'onError' || state === 'finish-timeout') {
            hilog.warn(DOMAIN, TAG, '识别状态 %{public}s %{public}s', state, detail);
          }
        }
      );
      /* long 模式在停顿处不会提前收尾丢句；15s 上限小于 18.75s 自动轮换阈值。 */
      const recognizer: SystemSpeechRecognizer = new SystemSpeechRecognizer('long', events);
      this.recognizer = recognizer;
      await recognizer.start();
      if (generation !== this.talkGeneration || this.closed) {
        recognizer.cancel();
        if (this.recognizer === recognizer) {
          this.recognizer = undefined;
        }
        return;
      }
      const options = {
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
      const cap: audio.AudioCapturer = await audio.createAudioCapturer(options);
      if (generation !== this.talkGeneration || this.closed) {
        await this.releaseCapturer(cap);
        recognizer.cancel();
        if (this.recognizer === recognizer) {
          this.recognizer = undefined;
        }
        return;
      }
      this.pending = new Uint8Array(0);
      this.feedWork = Promise.resolve();
      this.capturer = cap;
      cap.on('readData', (buf: ArrayBuffer): void => {
        if (this.capturer !== cap || this.closed) {
          return;
        }
        this.onPcm(buf);
      });
      await cap.start();
      if (generation !== this.talkGeneration || this.closed) {
        await this.releaseCapturer(cap);
        return;
      }
      this.listening = true;
      this.recordTimer = setInterval((): void => {
        if (this.listening) {
          void this.finishTalk();
        }
      }, MAX_RECORD_MS);
    } catch (e) {
      const err = e as BusinessError;
      this.setLocalError('语音启动失败：' + (err.message ?? String(e)));
      this.cancelRecording();
    } finally {
      if (generation === this.talkGeneration) {
        this.starting = false;
      }
    }
  }

  private peakOf(pcm: Uint8Array): number {
    const samples: number = Math.floor(pcm.length / 2);
    if (samples <= 0) {
      return 0;
    }
    const view: DataView = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let peak: number = 0;
    for (let i: number = 0; i < samples; i += 2) {
      const value: number = Math.abs(view.getInt16(i * 2, true));
      if (value > peak) {
        peak = value;
      }
    }
    return peak;
  }

  /** 说完自动收尾：优先用系统 VAD，另以本地音量静音兜底（某些设备只出识别文本不出 VAD 事件）。 */
  private scheduleAutoFinish(delayMs: number): void {
    if (this.closed || !this.listening || this.autoFinishTimer >= 0) {
      return;
    }
    this.autoFinishTimer = setTimeout((): void => {
      this.autoFinishTimer = -1;
      if (!this.closed && this.listening) {
        void this.finishTalk();
      }
    }, delayMs);
  }

  private cancelAutoFinish(): void {
    if (this.autoFinishTimer >= 0) {
      clearTimeout(this.autoFinishTimer);
      this.autoFinishTimer = -1;
    }
  }

  private onPcm(buf: ArrayBuffer): void {
    const incoming: Uint8Array = new Uint8Array(buf);
    if (incoming.length === 0) {
      return;
    }
    const peak: number = this.peakOf(incoming);
    const now: number = Date.now();
    if (peak >= SPEECH_PEAK) {
      this.speechHeard = true;
      this.lastVoiceAt = now;
      this.cancelAutoFinish();
    } else if (this.speechHeard && peak < SILENCE_PEAK && now - this.lastVoiceAt >= SILENCE_HOLD_MS) {
      this.scheduleAutoFinish(AUTO_FINISH_DELAY_MS);
    }
    const merged: Uint8Array = new Uint8Array(this.pending.length + incoming.length);
    merged.set(this.pending, 0);
    merged.set(incoming, this.pending.length);
    this.pending = merged;
    while (this.pending.length >= CHUNK_BYTES) {
      const chunk: Uint8Array = new Uint8Array(CHUNK_BYTES);
      chunk.set(this.pending.subarray(0, CHUNK_BYTES), 0);
      this.pending = this.pending.slice(CHUNK_BYTES);
      const recognizer: SystemSpeechRecognizer | undefined = this.recognizer;
      if (recognizer === undefined) {
        break;
      }
      this.feedWork = this.feedWork
        .then((): Promise<void> => recognizer.appendPcm(chunk))
        .catch((_e: Object): void => {});
    }
  }

  private async finishTalk(): Promise<void> {
    if (!this.listening) {
      return;
    }
    const generation: number = this.talkGeneration;
    const heard: boolean = this.speechHeard;
    this.listening = false;
    this.cancelAutoFinish();
    if (this.recordTimer >= 0) {
      clearInterval(this.recordTimer);
      this.recordTimer = -1;
    }
    const cap: audio.AudioCapturer | undefined = this.capturer;
    this.capturer = undefined;
    if (cap !== undefined) {
      try {
        cap.off('readData');
      } catch (_e) { /* ignore */ }
      await this.releaseCapturer(cap);
    }
    const recognizer: SystemSpeechRecognizer | undefined = this.recognizer;
    this.recognizer = undefined;
    if (recognizer === undefined || this.closed) {
      return;
    }
    if (generation !== this.talkGeneration) {
      recognizer.cancel();
      return;
    }
    if (!heard) {
      /* 这段音频没有检测到人声（纯静音/底噪）：系统识别在静音尾仍可能吐出臆造文本，
       * 丢弃且不推送给 Agent，回到待命。 */
      recognizer.cancel();
      this.liveText = '';
      if (this.armed && !this.closed && !this.speaking && !this.waitingSpeechEnd) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
      return;
    }
    let text: string = '';
    try {
      await this.feedWork;
      text = await recognizer.finish(8000);
    } catch (e) {
      const err = e as BusinessError;
      this.setLocalError('识别失败：' + (err.message ?? String(e)));
      recognizer.release();
      return;
    }
    const clean: string = text.trim();
    if (generation !== this.talkGeneration || this.closed) {
      /* 已被播报/停止/新一轮收音取消：丢弃这段识别结果，避免把旧音频发给 Agent。 */
      return;
    }
    this.liveText = clean;
    if (clean.length === 0) {
      /* 空识别不推给 Agent，回到待命。 */
      if (this.armed && !this.closed) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      } else {
        this.setLocalError('没有识别到语音，请再试一次');
      }
      return;
    }
    const pending: Promise<void> = this.sendAsk(clean);
    this.pendingAsk = pending;
    try {
      await pending;
    } finally {
      if (this.pendingAsk === pending) {
        this.pendingAsk = null;
      }
    }
  }

  private async sendAsk(text: string): Promise<void> {
    if (this.closed) {
      return;
    }
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.waitingSpeechEnd = false;
    this.speaking = false;
    /* 新一轮回复可能与上一轮文案相同，清空去重键保证仍会朗读。 */
    this.lastSpokenReply = '';
    this.busy = true;
    this.clearErrors();
    try {
      const status: CompanionStatus | null = await this.postControl('ask', this.mode, text);
      if (this.closed) {
        return;
      }
      if (status === null) {
        this.setLocalError('发送失败：宿主未响应');
        return;
      }
      this.connected = true;
      this.applyStatus(status);
    } finally {
      this.busy = false;
    }
  }

  private async stopTurn(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.waitingSpeechEnd = false;
    this.speaking = false;
    this.cancelRecording();
    this.readAloud.stop();
    const status: CompanionStatus | null = await this.postControl('stop');
    if (status !== null && !this.closed) {
      this.connected = true;
      this.applyStatus(status);
    }
  }

  private cancelRecording(): void {
    this.talkGeneration++;
    this.listening = false;
    this.starting = false;
    this.speechHeard = false;
    this.cancelAutoFinish();
    if (this.recordTimer >= 0) {
      clearInterval(this.recordTimer);
      this.recordTimer = -1;
    }
    const cap: audio.AudioCapturer | undefined = this.capturer;
    this.capturer = undefined;
    if (cap !== undefined) {
      try {
        cap.off('readData');
      } catch (_e) { /* ignore */ }
      void this.releaseCapturer(cap);
    }
    const recognizer: SystemSpeechRecognizer | undefined = this.recognizer;
    this.recognizer = undefined;
    if (recognizer !== undefined) {
      recognizer.cancel();
    }
    this.pending = new Uint8Array(0);
  }

  private async releaseCapturer(cap: audio.AudioCapturer): Promise<void> {
    try {
      await cap.stop();
    } catch (_e) {
      /* 可能尚未启动 */
    }
    try {
      await cap.release();
    } catch (_e) {
      /* ignore */
    }
  }

  private async closeOverlay(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.waitingSpeechEnd = false;
    this.speaking = false;
    this.stopTimers();
    this.cancelRecording();
    this.readAloud.setFinishHook(undefined);
    this.readAloud.stop();
    /* 正在发送的 ask 先等它落地，再发 close，避免乱序重武装。 */
    const pending: Promise<void> | null = this.pendingAsk;
    if (pending !== null) {
      try {
        await pending;
      } catch (_e) { /* ignore */ }
    }
    await this.postControl('close');
    try {
      const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
      if (ctx !== undefined) {
        await ctx.terminateSelf();
      }
    } catch (_e) { /* ignore */ }
  }

  private talkLabel(): string {
    if (this.listening) {
      return '正在听，说完自动发送';
    }
    if (this.starting) {
      return '正在启动…';
    }
    if (this.speaking || this.waitingSpeechEnd) {
      return '正在播报，点击说话';
    }
    if (this.phase === 'thinking') {
      return '正在思考…';
    }
    return '点击说话';
  }

  private talkColor(): Resource {
    if (this.listening) {
      return HarmonyColor.ALERT;
    }
    return HarmonyColor.BRAND;
  }

  /** 开关助手回复播报；关闭时立即停止当前播报并直接进入连续收音。 */
  private async toggleSpeak(): Promise<void> {
    this.opacityOpen = false;
    const next: boolean = !this.speakEnabled;
    this.speakEnabled = next;
    await this.prefStore.saveCompanionSpeak(next);
    if (!next) {
      this.readAloud.stop();
      this.cancelSpeechWait();
      const wasSpeaking: boolean = this.speaking || this.waitingSpeechEnd;
      this.speaking = false;
      this.waitingSpeechEnd = false;
      if (wasSpeaking && this.phase === 'done') {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
    }
  }

  /** 切换窗口手动置顶（默认不置顶；开启后保持最上层）。 */
  private async togglePin(): Promise<void> {
    this.opacityOpen = false;
    const next: boolean = await CompanionWindowHolder.togglePinned();
    if (!this.closed) {
      this.pinned = next;
    }
  }

  /** 调整背景透明度（35-100），拖动时防抖落盘，不等待写盘完成。 */
  private setOpacity(value: number): void {
    const next: number = Math.min(100, Math.max(35, Math.round(value)));
    if (next === this.opacityPercent) {
      return;
    }
    this.opacityPercent = next;
    if (this.opacitySaveTimer >= 0) {
      clearTimeout(this.opacitySaveTimer);
    }
    this.opacitySaveTimer = setTimeout((): void => {
      this.opacitySaveTimer = -1;
      void this.prefStore.saveCompanionOpacity(this.opacityPercent);
    }, 250);
  }

  private statusSummary(): string {
    if (!this.connected) {
      return '未连接宿主';
    }
    if (this.voiceBusy) {
      return '正在切换音色';
    }
    if (!this.armed) {
      return '待机';
    }
    if (this.speaking || this.waitingSpeechEnd) {
      return '正在播报';
    }
    if (this.listening) {
      return '正在聆听';
    }
    if (this.starting) {
      return '准备麦克风';
    }
    if (this.phase === 'thinking') {
      return '正在执行';
    }
    if (this.phase === 'done') {
      return '已完成';
    }
    if (this.phase === 'stopped') {
      return '已停止';
    }
    if (this.phase === 'error') {
      return '执行失败';
    }
    return '已就绪';
  }

  private displayUserText(): string {
    if (this.listening) {
      return this.liveText.length > 0 ? '识别中：' + this.liveText : '正在听，请说话…';
    }
    if (this.userText.length > 0) {
      return '你：' + this.userText;
    }
    return '语音伴随 · 默认预览只看屏幕不动手';
  }

  private displayReplyText(): string {
    if (this.voiceBusy) {
      return this.voiceNotice.length > 0 ? this.voiceNotice : '正在准备音色…';
    }
    if (this.errorText.length > 0) {
      return this.errorText;
    }
    if (this.listening) {
      return this.liveText.length > 0 ? this.liveText : '请说话，说完会自动发送（也可点击提前结束）…';
    }
    if (this.starting) {
      return '正在准备麦克风…';
    }
    if (this.phase === 'thinking') {
      return '正在观察屏幕并思考…';
    }
    if (this.phase === 'stopped') {
      return this.reply.length > 0 ? this.reply : '已停止本轮';
    }
    if (this.reply.length > 0) {
      return this.reply;
    }
    return '切换到「引导」获取分步提示，或切到「执行」让它代你操作。';
  }

  @Builder
  headerBar() {
    Row({ space: Sp.S }) {
      Row({ space: Sp.S }) {
        Stack() {
          SymbolGlyph($r('sys.symbol.mic_fill'))
            .fontSize(15)
            .fontColor([HarmonyColor.ON_BRAND_ICON])
        }
        .width(28)
        .height(28)
        .borderRadius(14)
        .backgroundColor(HarmonyColor.BRAND)
        .systemMaterial(this.badgeMaterial)

        Column({ space: 1 }) {
          Text('语音伴随')
            .fontSize(Fs.SECONDARY)
            .fontWeight(600)
            .fontColor(HarmonyColor.TEXT_PRIMARY)
          Row({ space: 4 }) {
            Text('●')
              .fontSize(7) // token-exempt: 悬浮条状态圆点固定小字号
              .fontColor(this.connected ? HarmonyColor.CONFIRM : HarmonyColor.WARNING)
            Text(this.statusSummary())
              .fontSize(Fs.CAPTION)
              .fontColor(HarmonyColor.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(VerticalAlign.Center)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .layoutWeight(1)
      .alignItems(VerticalAlign.Center)
      .gesture(
        PanGesture({ direction: PanDirection.All, distance: 4 })
          .onActionStart((): void => {
            CompanionWindowHolder.beginMove();
          })
          .onActionUpdate((event: GestureEvent): void => {
            CompanionWindowHolder.updateMove(event.offsetX, event.offsetY);
          })
          .onActionEnd((): void => {
            CompanionWindowHolder.endMove();
          })
      )

      Text('透明 ' + this.opacityPercent.toString() + '%')
        .fontSize(Fs.CAPTION)
        .fontColor(this.opacityOpen ? HarmonyColor.BRAND : HarmonyColor.TEXT_SECONDARY)
        .height(26)
        .padding({ left: Sp.S, right: Sp.S })
        .borderRadius(Radius.M)
        .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
        .onClick((): void => {
          this.opacityOpen = !this.opacityOpen;
        })

      Stack() {
        if (this.speakEnabled) {
          SymbolGlyph($r('sys.symbol.speaker_wave_3'))
            .fontSize(14)
            .fontColor([HarmonyColor.BRAND])
        } else {
          SymbolGlyph($r('sys.symbol.speaker_slash'))
            .fontSize(14)
            .fontColor([HarmonyColor.TEXT_TERTIARY])
        }
      }
      .width(28)
      .height(28)
      .borderRadius(14)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .onClick((): void => {
        void this.toggleSpeak();
      })

      Stack() {
        SymbolGlyph(this.pinned ? $r('sys.symbol.pin_fill') : $r('sys.symbol.pin'))
          .fontSize(14)
          .fontColor([this.pinned ? HarmonyColor.BRAND : HarmonyColor.TEXT_SECONDARY])
      }
      .width(28)
      .height(28)
      .borderRadius(14)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .onClick((): void => {
        void this.togglePin();
      })

      Stack() {
        SymbolGlyph($r('sys.symbol.xmark'))
          .fontSize(14)
          .fontColor([HarmonyColor.TEXT_SECONDARY])
      }
      .width(28)
      .height(28)
      .borderRadius(14)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .onClick((): void => {
        void this.closeOverlay();
      })
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  settingsBar() {
    Row({ space: Sp.S }) {
      Row({ space: 2 }) {
        ForEach(MODE_KEYS, (mode: string): void => {
          Text(this.modeLabel(mode))
            .fontSize(Fs.CAPTION)
            .fontWeight(this.mode === mode ? 600 : 400)
            .fontColor(this.mode === mode ? HarmonyColor.ON_BRAND_TEXT : HarmonyColor.TEXT_SECONDARY)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(24)
            .borderRadius(Radius.S)
            .backgroundColor(this.mode === mode ? this.modeColor(mode) : Color.Transparent)
            .onClick((): void => {
              void this.changeMode(mode);
            })
        }, (mode: string): string => mode)
      }
      .layoutWeight(3)
      .padding(2)
      .borderRadius(Radius.M)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .systemMaterial(this.modeTrackMaterial)

      Row({ space: 2 }) {
        SymbolGlyph($r('sys.symbol.speaker_wave_3'))
          .fontSize(12)
          .fontColor([HarmonyColor.TEXT_SECONDARY])
          .padding({ left: 4 })
        ForEach(VOICE_KEYS, (voice: string): void => {
          Text(this.voiceLabel(voice))
            .fontSize(Fs.CAPTION)
            .fontWeight(this.voice === voice ? 600 : 400)
            .fontColor(this.voice === voice ? HarmonyColor.ON_BRAND_TEXT : HarmonyColor.TEXT_SECONDARY)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(24)
            .borderRadius(Radius.S)
            .backgroundColor(this.voice === voice ? HarmonyColor.BRAND : Color.Transparent)
            .opacity(this.voiceBusy ? 0.55 : 1)
            .onClick((): void => {
              void this.changeVoice(voice);
            })
        }, (voice: string): string => voice)
      }
      .layoutWeight(2)
      .padding(2)
      .borderRadius(Radius.M)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .systemMaterial(this.voiceTrackMaterial)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  contentPanel() {
    Column({ space: 2 }) {
      Text(this.displayUserText())
        .fontSize(Fs.CAPTION)
        .fontColor(HarmonyColor.TEXT_SECONDARY)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
      Text(this.displayReplyText())
        .fontSize(Fs.SECONDARY)
        .lineHeight(Fs.SECONDARY * Lh.TIGHT)
        .fontColor(this.errorText.length > 0 ? HarmonyColor.ALERT : HarmonyColor.TEXT_PRIMARY)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .textAlign(TextAlign.Start)
    }
    .width('100%')
    .height('100%')
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
    .borderRadius(Radius.M)
    .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
    .alignItems(HorizontalAlign.Start)
    .justifyContent(FlexAlign.Center)
    .clip(true)
  }

  @Builder
  opacityPanel() {
    Column({ space: 2 }) {
      Row() {
        Text('背景透明度')
          .fontSize(Fs.CAPTION)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
        Blank()
        Text(this.opacityPercent.toString() + '%')
          .fontSize(Fs.CAPTION)
          .fontColor(HarmonyColor.TEXT_SECONDARY)
        Text('完成')
          .fontSize(Fs.CAPTION)
          .fontColor(HarmonyColor.BRAND)
          .padding({ left: Sp.S })
          .onClick((): void => {
            this.opacityOpen = false;
          })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({ value: this.opacityPercent, min: 35, max: 100, step: 5 })
        .width('100%')
        .blockColor(HarmonyColor.BRAND)
        .trackColor(HarmonyColor.SURFACE_TERTIARY)
        .selectedColor(HarmonyColor.BRAND)
        .onChange((value: number, _mode: SliderChangeMode): void => {
          this.setOpacity(value);
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
    .borderRadius(Radius.M)
    .backgroundColor(HarmonyColor.SURFACE_RAISED)
    .border({ width: 1, color: HarmonyColor.DIVIDER })
    .alignItems(HorizontalAlign.Start)
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  actionBar() {
    Row({ space: Sp.S }) {
      Row({ space: 5 }) {
        SymbolGlyph(this.listening ? $r('sys.symbol.square_fill') : $r('sys.symbol.mic_fill'))
          .fontSize(14)
          .fontColor([HarmonyColor.ON_BRAND_TEXT])
        Text(this.talkLabel())
          .fontSize(Fs.CAPTION)
          .fontWeight(500)
          .fontColor(HarmonyColor.ON_BRAND_TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .height(40)
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .borderRadius(Radius.L)
      .backgroundColor(this.talkColor())
      .opacity(this.busy || this.starting || this.phase === 'thinking' || this.voiceBusy ? 0.55 : 1)
      .systemMaterial(this.primaryMaterial)
      .onClick((): void => {
        this.toggleTalk();
      })

      Row({ space: 4 }) {
        SymbolGlyph($r('sys.symbol.stop_circle_fill'))
          .fontSize(14)
          .fontColor([HarmonyColor.TEXT_PRIMARY])
        Text('停止')
          .fontSize(Fs.CAPTION)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
      }
      .height(40)
      .padding({ left: Sp.M, right: Sp.M })
      .justifyContent(FlexAlign.Center)
      .borderRadius(Radius.L)
      .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
      .opacity(this.listening || this.phase === 'thinking' ? 1 : 0.45)
      .onClick((): void => {
        if (this.listening || this.phase === 'thinking') {
          void this.stopTurn();
        }
      })
    }
    .width('100%')
    .padding({ right: 14 })
    .alignItems(VerticalAlign.Center)
  }

  build() {
    Stack({ alignContent: Alignment.BottomEnd }) {
      /* 背景层单独承载材质与透明度：文字/按钮保持不透明，只让卡片背景变透。 */
      Row()
        .width('100%')
        .height('100%')
        .borderRadius(20)
        .backgroundColor(HarmonyColor.SURFACE_RAISED)
        .border({ width: 1, color: HarmonyColor.DIVIDER })
        .shadow({ radius: 16, color: '#26000000', offsetX: 0, offsetY: 6 })
        .systemMaterial(this.panelMaterial)
        .opacity(this.opacityPercent / 100)
        .hitTestBehavior(HitTestMode.None)

      Column({ space: Sp.S }) {
        this.headerBar()
        this.settingsBar()
        Stack() {
          this.contentPanel()
          if (this.opacityOpen) {
            this.opacityPanel()
          }
        }
        .width('100%')
        .layoutWeight(1)
        this.actionBar()
      }
      .width('100%')
      .height('100%')
      .padding(Sp.M)

      /* 右下角缩放手柄：拖动改变窗口宽高。 */
      Stack() {
        SymbolGlyph($r('sys.symbol.arrow_up_left_and_arrow_down_right'))
          .fontSize(12)
          .fontColor([HarmonyColor.TEXT_TERTIARY])
      }
      .width(24)
      .height(24)
      .borderRadius(12)
      .gesture(
        PanGesture({ direction: PanDirection.All, distance: 2 })
          .onActionStart((): void => {
            CompanionWindowHolder.beginResize();
          })
          .onActionUpdate((event: GestureEvent): void => {
            CompanionWindowHolder.updateResize(event.offsetX, event.offsetY);
          })
          .onActionEnd((): void => {
            CompanionWindowHolder.endResize();
          })
      )
    }
    .width('100%')
    .height('100%')
    .padding(4)
    .backgroundColor(Color.Transparent)
  }
}
