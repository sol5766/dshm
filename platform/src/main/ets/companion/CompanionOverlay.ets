import { common, ConfigurationConstant } from '@kit.AbilityKit';
import { abilityAccessCtrl } from '@kit.AbilityKit';
import type { Permissions, PermissionRequestResult } from '@kit.AbilityKit';
import { http } from '@kit.NetworkKit';
import { audio } from '@kit.AudioKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { uiMaterial } from '@kit.ArkUI';
import { ReadAloud } from '../system/ReadAloud';
import { LocalPrefs } from '../system/LocalPrefs';
import { HeadsetVoiceController } from '../voice/HeadsetVoiceController';
import { tintedMaterial } from '../ui/ImmersiveMaterialKit';
import { Border, Dur, Fs, Lh, Radius, Sp } from '../ui/Tokens';
import { HarmonyColor, HarmonyAppColor } from './CompanionTheme';
import { SystemSpeechRecognizer, forceReleaseSystemSpeech } from '../voice/SystemSpeechRecognizer';
import type { SystemSpeechEvents } from '../voice/SystemSpeechRecognizer';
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
/* 播报兜底超时：按文本长度估算（避免长回复在念完前被 watchdog 打断），下限 60s、上限 300s。 */
const SPEECH_WAITDOG_MIN_MS: number = 60000;
const SPEECH_WAITDOG_BASE_MS: number = 30000;
const SPEECH_WAITDOG_PER_CHAR_MS: number = 250;
const SPEECH_WAITDOG_MAX_MS: number = 300000;
const SPEECH_MAX_CHARS: number = 9000;
const AUTO_LISTEN_DELAY_MS: number = 180;
/* P1-1：partial 阶段稳定命中才提前提交的短命令（避免半句误触发）。 */
const EARLY_PARTIAL_STABLE_MS: number = 350;
const EARLY_STOP_PHRASES: string[] = ['停止', '停下', '停一下', '暂停', '取消', '算了', '不用了', '先这样', '可以了', '停下吧'];
const EARLY_COMMANDS: string[] = ['向上滚动', '向下滚动', '回到桌面', '打开设置', '打开浏览器', '打开文件',
  '打开终端', '打开计算器', '打开音乐', '打开相机', '最小化窗口', '关闭当前窗口', '后退', '返回'];
/** 引擎启动前最多暂存的预录音频（3 秒，16k/单声道/S16LE，避免首字被丢弃）。 */
const MAX_PREROLL_BYTES: number = 96000;
/** 实时视觉每分钟 Token 限额滑杆范围与默认值。 */
const LIVE_BUDGET_MIN: number = 1000;
const LIVE_BUDGET_MAX: number = 1000000;
const LIVE_BUDGET_STEP: number = 1000;
const LIVE_BUDGET_DEFAULT: number = 120000;
/** Skydive 风格实时波形：7 条竖条权重与刷新节拍。 */
const WAVE_WEIGHTS: number[] = [0.42, 0.63, 0.84, 1, 0.82, 0.61, 0.42];
const WAVE_TICK_MS: number = 110;
const WAVE_MIN_HEIGHT: number = 4;
const WAVE_MAX_HEIGHT: number = 28;
/** 与 EntryAbility / WebApp 共享的实际外观键（'light' | 'dark'）；缺省按应用配置兜底。 */
const APPEARANCE_KEY: string = 'dshAppearanceMode';

function formatTokenCount(value: number): string {
  const count: number = Math.max(0, Math.round(value));
  if (count >= 1000000) {
    return (count / 1000000).toFixed(count >= 10000000 ? 0 : 1) + 'M';
  }
  if (count >= 1000) {
    return (count / 1000).toFixed(count >= 100000 ? 0 : 1) + 'k';
  }
  return count.toString();
}
const MODE_KEYS: string[] = ['dry-run', 'guide', 'drive'];
const VOICE_KEYS: string[] = ['female', 'moss', 'online'];

/** 去掉标点/空白并小写，用于短命令模板和回声比对。 */
function normalizeCommandText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout(resolve, ms);
  });
}

interface CompanionStatus {
  ok?: boolean;
  platform?: string;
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
  sessionId?: string;
}

/** 实时视觉预算快照（GET /dshm-live/status 的 budget 子集）。 */
interface LiveBudgetStatus {
  minuteLimitEnabled?: boolean;
  minuteLimit?: number;
  sessionLimit?: number;
  usedMinute?: number;
  usedSession?: number;
  degraded?: boolean;
  paused?: boolean;
  notice?: string;
}

/** 实时视觉状态快照（GET /dshm-live/status 的子集）。 */
interface LiveStatus {
  ok?: boolean;
  supported?: boolean;
  active?: boolean;
  phase?: string;
  visionText?: string;
  answerText?: string;
  answerDone?: boolean;
  visionSeq?: number;
  answerSeq?: number;
  paused?: boolean;
  pauseReason?: string;
  notice?: string;
  error?: string;
  code?: string;
  message?: string;
  budget?: LiveBudgetStatus;
}

interface LiveControlBody {
  action: string;
  text?: string;
  enabled?: boolean;
  minuteLimitEnabled?: boolean;
  minuteLimit?: number;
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
@Component
export struct CompanionOverlay {
  embedded: boolean = false;
  @StorageProp('dshAppearanceMode') @Watch('onAppearanceModeChanged')
  private appearanceMode: string = '';
  @State private themeDark: boolean = false;
  @State private mode: string = 'drive';
  @State private platform: string = 'pc';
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
  @State private settingsOpen: boolean = false;
  @State private bubbleExpanded: boolean = false;
  @State private waveLevel: number = 0;
  @State private speaking: boolean = false;
  @State private fullDuplex: boolean = false;
  @State private pinned: boolean = false;
  @State private speakEnabled: boolean = true;
  /* 实时视觉：默认关闭；关闭时不发任何 /dshm-live 请求，既有 UI 与行为完全不变。 */
  @State private visionOn: boolean = false;
  @State private visionText: string = '';
  @State private visionAnswer: string = '';
  @State private visionError: string = '';
  @State private visionBusy: boolean = false;
  /* 实时视觉回答播报：默认关闭；只播 answer，被动 caption 永不自动播。 */
  @State private visionSpeech: boolean = false;
  /* 实时视觉 Token 限额：设置页内可调；数值/开关持久化到 LocalPrefs。 */
  @State private budgetEnabled: boolean = true;
  @State private budgetMinuteLimit: number = LIVE_BUDGET_DEFAULT;
  @State private budgetBusy: boolean = false;
  @State private budgetNotice: string = '';
  @State private budgetUsedMinute: number = 0;
  @State private budgetUsedSession: number = 0;
  @State private budgetSessionLimit: number = 1500000;

  private abilityCtx: common.UIAbilityContext | undefined = undefined;
  private waitingSpeechEnd: boolean = false;
  private autoListenTimer: number = -1;
  private speechWaitTimer: number = -1;
  private earlyPartialTimer: number = -1;
  private earlyPartialCandidate: string = '';
  private earlyPartialRaw: string = '';
  private earlyCommandFired: boolean = false;
  /** 当前正在播报的纯文本，用于全双工回声比对。 */
  private speechText: string = '';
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
  private speechReady: boolean = false;
  private drainingPcm: boolean = false;
  private lastSpokenReply: string = '';
  private localError: string = '';
  private hostError: string = '';
  private pendingAsk: Promise<void> | null = null;
  private opacitySaveTimer: number = -1;
  private budgetSaveTimer: number = -1;
  private waveTimer: number = -1;
  private wavePhase: number = 0;
  private lastWaveAt: number = 0;
  private lastWindowMode: number = 0;
  private readAloud: ReadAloud = ReadAloud.sharedInstance();
  /* 沉浸光感材质（API 26 uiMaterial）：失败/低版本返回 undefined，由实底语义色兜底。 */
  private readonly capsuleMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('thin', false, '', true);
  private readonly bubbleMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('regular', false, '', true);
  private readonly panelMaterial: uiMaterial.ImmersiveMaterial | undefined =
    tintedMaterial('thick', false, '', true);
  /* 视觉回答播报状态与去重（与伴随播报的 lastSpokenReply 完全独立，互不影响）。 */
  private visionSpeaking: boolean = false;
  /* P1-1：实时视觉回答按句流式播报（每 300ms 状态更新只追加新完成句子）。 */
  private visionSpeechQueue: string[] = [];
  private visionSpeechCursor: number = 0;
  private visionSpeechFinal: boolean = false;
  private visionSpeechLastText: string = '';

  aboutToAppear(): void {
    try {
      this.abilityCtx = getContext(this) as common.UIAbilityContext;
    } catch (_e) {
      this.abilityCtx = undefined;
    }
    CompanionWindowHolder.setEmbedded(this.embedded);
    this.themeDark = this.resolveThemeDark();
    this.loadSavedVoice();
    this.loadSavedBudget();
    this.pinned = CompanionWindowHolder.pinned;
    this.readAloud.setFinishHook((): void => {
      this.onSpeechFinished();
    });
    this.syncWindowMode();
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
      this.prefStore.loadCompanionFullDuplex().then((enabled: boolean): void => {
        if (!this.closed) {
          this.fullDuplex = enabled;
          this.readAloud.setFullDuplex(enabled);
        }
      }).catch((): void => { /* 读取失败默认关闭全双工 */ });
      this.prefStore.loadCompanionVoice().then((savedRaw: string): void => {
        /* 旧版本存的是 male；现在 MOSS 档位复用系统离线男声。 */
        const saved: string = savedRaw === 'male' ? 'moss' : savedRaw;
        if (this.closed || VOICE_KEYS.indexOf(saved) < 0) {
          return;
        }
        if (this.readAloud.getVoice() === saved) {
          this.voice = saved;
          return;
        }
        this.voiceBusy = true;
        this.voiceNotice = saved === 'moss' ? '正在准备 MOSS 音色…'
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

  /** 读取实时视觉 Token 限额偏好（缺失时与宿主默认一致：开启、120000/分钟）。 */
  private loadSavedBudget(): void {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined) {
      return;
    }
    this.prefStore.attach(ctx).then((): void => {
      this.prefStore.loadLiveBudgetEnabled().then((enabled: boolean): void => {
        if (!this.closed) {
          this.budgetEnabled = enabled;
        }
      }).catch((): void => { /* 读取失败按默认开启 */ });
      this.prefStore.loadLiveBudgetMinute().then((limit: number): void => {
        if (!this.closed) {
          this.budgetMinuteLimit = Math.min(LIVE_BUDGET_MAX, Math.max(LIVE_BUDGET_MIN, Math.round(limit)));
        }
      }).catch((): void => { /* 读取失败按默认 120000 */ });
    }).catch((): void => { /* 偏好库不可用按默认值 */ });
  }

  aboutToDisappear(): void {
    this.closed = true;
    if (this.embedded) {
      AppStorage.setOrCreate<boolean>('dshCompanionInline', false);
    }
    if (this.opacitySaveTimer >= 0) {
      clearTimeout(this.opacitySaveTimer);
      this.opacitySaveTimer = -1;
      void this.prefStore.saveCompanionOpacity(this.opacityPercent);
    }
    if (this.budgetSaveTimer >= 0) {
      clearTimeout(this.budgetSaveTimer);
      this.budgetSaveTimer = -1;
    }
    this.waitingSpeechEnd = false;
    this.speaking = false;
    this.visionSpeaking = false;
    this.speechText = '';
    this.cancelEarlyPartial();
    this.readAloud.setFullDuplex(false);
    this.readAloud.setFinishHook(undefined);
    this.stopTimers();
    this.cancelRecording();
    this.readAloud.stop();
    /* 开启着实时视觉时，关闭悬浮条即停采样；未开启时零 live 请求。 */
    if (this.visionOn) {
      this.visionOn = false;
      void this.postLiveControl('stop');
    }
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
    if (this.budgetSaveTimer >= 0) {
      clearTimeout(this.budgetSaveTimer);
      this.budgetSaveTimer = -1;
    }
    this.cancelAutoFinish();
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.cancelEarlyPartial();
    if (this.waveTimer >= 0) {
      clearInterval(this.waveTimer);
      this.waveTimer = -1;
    }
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
    const activeSession: string = AppStorage.get<string>('dshActiveSessionId') ?? '';
    if (activeSession.length > 0) {
      body.sessionId = activeSession;
    }
    return this.httpJson('/dshm-companion/control', http.RequestMethod.POST, JSON.stringify(body));
  }

  /* ————————————————————— 实时视觉（默认关闭，独立请求路径） ————————————————————— */

  private async getLiveStatus(): Promise<LiveStatus | null> {
    const origin: string = this.origin();
    if (origin.length === 0) {
      return null;
    }
    const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: { 'x-dshm-token': token },
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 2000,
        readTimeout: 4000
      };
      const response = await request.request(origin + '/dshm-live/status', options);
      const text: string = String(response.result ?? '');
      if (text.length === 0) {
        return null;
      }
      try {
        return JSON.parse(text) as LiveStatus;
      } catch (_e) {
        return null;
      }
    } catch (_e) {
      return null;
    } finally {
      request.destroy();
    }
  }

  private async postLiveControl(action: string): Promise<LiveStatus | null> {
    const body: LiveControlBody = { action: action };
    return this.postLiveBody(body);
  }

  /** 视觉提问：POST /dshm-live/control {action:'ask', text}。 */
  private async postLiveAsk(text: string): Promise<LiveStatus | null> {
    const body: LiveControlBody = { action: 'ask', text: text };
    return this.postLiveBody(body);
  }

  /** 视觉回答播报开关：POST /dshm-live/control {action:'setSpeech', enabled}。 */
  private async postLiveSpeech(enabled: boolean): Promise<LiveStatus | null> {
    const body: LiveControlBody = { action: 'setSpeech', enabled: enabled };
    return this.postLiveBody(body);
  }

  /** 实时视觉 Token 限额：POST /dshm-live/control {action:'setBudget', minuteLimitEnabled, minuteLimit}。 */
  private async postLiveBudget(enabled: boolean, minuteLimit: number): Promise<LiveStatus | null> {
    const body: LiveControlBody = {
      action: 'setBudget',
      minuteLimitEnabled: enabled,
      minuteLimit: minuteLimit
    };
    return this.postLiveBody(body);
  }

  /** 打断当前视觉回答（保留画面通道，只取消在途 answer）。 */
  private async postLiveStopAnswer(): Promise<LiveStatus | null> {
    const body: LiveControlBody = { action: 'stopAnswer' };
    return this.postLiveBody(body);
  }

  private async postLiveBody(body: LiveControlBody): Promise<LiveStatus | null> {
    const origin: string = this.origin();
    if (origin.length === 0) {
      return null;
    }
    const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.POST,
        header: { 'content-type': 'application/json', 'x-dshm-token': token },
        extraData: JSON.stringify(body),
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 2000,
        readTimeout: 8000
      };
      const response = await request.request(origin + '/dshm-live/control', options);
      const text: string = String(response.result ?? '');
      if (text.length === 0) {
        return null;
      }
      try {
        return JSON.parse(text) as LiveStatus;
      } catch (_e) {
        return null;
      }
    } catch (_e) {
      return null;
    } finally {
      request.destroy();
    }
  }

  private applyLiveStatus(live: LiveStatus): void {
    if (live.supported === false) {
      this.visionError = '当前设备不支持实时视觉（仅 PC / 2in1）';
      return;
    }
    const budget: LiveBudgetStatus | undefined = live.budget;
    if (budget !== undefined) {
      if (typeof budget.minuteLimitEnabled === 'boolean' && !this.budgetBusy) {
        this.budgetEnabled = budget.minuteLimitEnabled;
      }
      /* 拖动滑杆/本地保存期间不拿轮询回来的旧值覆盖 UI，避免滑块弹回。 */
      if (typeof budget.minuteLimit === 'number' && budget.minuteLimit > 0
        && !this.budgetBusy && this.budgetSaveTimer < 0) {
        this.budgetMinuteLimit = Math.round(budget.minuteLimit);
      }
      if (typeof budget.sessionLimit === 'number' && budget.sessionLimit > 0) {
        this.budgetSessionLimit = Math.round(budget.sessionLimit);
      }
      if (typeof budget.usedMinute === 'number' && budget.usedMinute >= 0) {
        this.budgetUsedMinute = Math.round(budget.usedMinute);
      }
      if (typeof budget.usedSession === 'number' && budget.usedSession >= 0) {
        this.budgetUsedSession = Math.round(budget.usedSession);
      }
    }
    if (typeof live.visionText === 'string') {
      this.visionText = live.visionText;
    }
    if (typeof live.answerText === 'string') {
      this.visionAnswer = live.answerText;
    }
    let nextError: string = '';
    if (typeof live.error === 'string' && live.error.length > 0) {
      nextError = live.error;
    } else if (live.ok === false && typeof live.message === 'string' && live.message.length > 0) {
      nextError = live.message;
    } else if (live.paused === true && typeof live.notice === 'string' && live.notice.length > 0) {
      /* 预算/敏感暂停的提示：让用户看到“为什么不再更新”，而不是静默停住。 */
      nextError = live.notice;
    }
    this.visionError = nextError;
    this.syncWindowMode();
    /* 仅开启视觉播报时按句增量朗读 answer；被动 caption 永不自动播。 */
    if (live.answerDone === true || this.visionSpeech) {
      if (this.visionSpeech && this.speakEnabled && this.visionOn) {
        this.feedVisionSpeech(live.answerDone === true);
      }
    }
  }

  /** 仅 visionOn 时轮询 /dshm-live/status；关闭时本研究方法不会被调用，保证零 live 请求。 */
  private async refreshVision(): Promise<void> {
    const live: LiveStatus | null = await this.getLiveStatus();
    if (this.closed || !this.visionOn || live === null) {
      return;
    }
    this.applyLiveStatus(live);
  }

  /** 切换实时视觉开关：start/stop 各发一次控制请求；关闭后停止轮询。 */
  private async toggleVision(): Promise<void> {
    if (this.visionBusy || this.closed) {
      return;
    }
    this.visionBusy = true;
    const next: boolean = !this.visionOn;
    try {
      if (!next) {
        /* 先本地关闭，确保即使请求失败也不再轮询。 */
        this.visionOn = false;
        this.visionText = '';
        this.visionAnswer = '';
        this.visionError = '';
        this.visionSpeech = false;
        this.budgetNotice = '';
        this.stopVisionSpeech();
      } else {
        /* 先把用户保存的限额同步给宿主，避免启动初始帧按旧默认值预扣。 */
        await this.postLiveBudget(this.budgetEnabled, this.budgetMinuteLimit);
      }
      const live: LiveStatus | null = await this.postLiveControl(next ? 'start' : 'stop');
      if (this.closed) {
        return;
      }
      if (next) {
        if (live === null) {
          this.visionOn = false;
          this.setLocalError('实时视觉启动失败：未连接宿主');
          return;
        }
        if (live.supported === false) {
          this.visionOn = false;
          this.setLocalError('当前设备不支持实时视觉（仅 PC / 2in1）');
          return;
        }
        if (live.ok === false) {
          this.visionOn = false;
          const msg: string = typeof live.message === 'string' && live.message.length > 0
            ? live.message : '实时视觉启动失败';
          this.setLocalError(msg);
          return;
        }
        this.visionOn = true;
        this.visionSpeech = false;
        this.applyLiveStatus(live);
        /* 明确把宿主侧播报开关同步到“关”，避免上一轮会话遗留 true。 */
        await this.postLiveSpeech(false);
      } else if (live !== null) {
        this.applyLiveStatus(live);
      }
    } finally {
      this.visionBusy = false;
    }
  }

  /** 实时文本行：优先回答，其次实时理解，最后提示等待或错误。 */
  private visionLineText(): string {
    if (this.visionError.length > 0) {
      return this.visionError;
    }
    if (this.visionAnswer.length > 0) {
      return this.visionAnswer;
    }
    if (this.visionText.length > 0) {
      return this.visionText;
    }
    return '实时视觉已开启，等待画面变化…';
  }

  /** 切换“每分钟 Token 限额”开关；关闭后本次会话累计上限仍由宿主保护。 */
  private async toggleBudgetEnabled(): Promise<void> {
    if (!this.visionOn || this.budgetBusy || this.closed) {
      return;
    }
    await this.pushBudget(!this.budgetEnabled, this.budgetMinuteLimit, true);
  }

  /** 拖动滑杆：先本地更新显示，停止拖动 350ms 后统一下发并持久化。 */
  private setBudgetMinuteLimit(value: number): void {
    if (!this.visionOn || this.closed) {
      return;
    }
    const snapped: number = Math.round(value / LIVE_BUDGET_STEP) * LIVE_BUDGET_STEP;
    const next: number = Math.min(LIVE_BUDGET_MAX, Math.max(LIVE_BUDGET_MIN, snapped));
    if (next === this.budgetMinuteLimit) {
      return;
    }
    this.budgetMinuteLimit = next;
    this.budgetNotice = '';
    if (this.budgetSaveTimer >= 0) {
      clearTimeout(this.budgetSaveTimer);
    }
    this.budgetSaveTimer = setTimeout((): void => {
      this.budgetSaveTimer = -1;
      void this.pushBudget(this.budgetEnabled, this.budgetMinuteLimit, true);
    }, 350);
  }

  private async pushBudget(enabled: boolean, minuteLimit: number, persist: boolean): Promise<void> {
    if (this.closed || this.budgetBusy) {
      return;
    }
    this.budgetBusy = true;
    this.budgetNotice = '';
    try {
      const live: LiveStatus | null = await this.postLiveBudget(enabled, minuteLimit);
      if (this.closed) {
        return;
      }
      if (live === null) {
        this.budgetNotice = '未连接宿主，限额未生效';
        return;
      }
      if (live.ok === false) {
        this.budgetNotice = typeof live.message === 'string' && live.message.length > 0
          ? live.message : '限额设置失败';
        return;
      }
      this.budgetEnabled = enabled;
      this.budgetMinuteLimit = minuteLimit;
      this.applyLiveStatus(live);
      if (persist) {
        void this.prefStore.saveLiveBudgetEnabled(enabled);
        void this.prefStore.saveLiveBudgetMinute(minuteLimit);
      }
    } finally {
      this.budgetBusy = false;
    }
  }

  private budgetUsageText(): string {
    if (this.budgetNotice.length > 0) {
      return this.budgetNotice;
    }
    if (!this.budgetEnabled) {
      return '本分钟不限额 · 本次 ' + formatTokenCount(this.budgetUsedSession)
        + ' / ' + formatTokenCount(this.budgetSessionLimit);
    }
    return '本分钟 ' + formatTokenCount(this.budgetUsedMinute) + ' / ' + formatTokenCount(this.budgetMinuteLimit)
      + ' · 本次 ' + formatTokenCount(this.budgetUsedSession);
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
        this.setLocalError('当前设备形态不支持MOSS（仅 PC / 2in1）');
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
      /* 仅在实时视觉开启时轮询 live 状态；关闭时完全不触碰 /dshm-live。 */
      if (this.visionOn) {
        await this.refreshVision();
      }
    } finally {
      this.syncWaveTimer();
      this.syncWindowMode();
      this.tickBusy = false;
    }
  }

  private applyStatus(status: CompanionStatus): void {
    const previousPhase: string = this.phase;
    if (typeof status.platform === 'string' && status.platform.length > 0) {
      this.platform = status.platform;
    }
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
    if (this.armed && this.phase === 'thinking' && !this.busy && !this.speaking && !this.waitingSpeechEnd) {
      /* P1-1：执行中继续收音（支持“停止”/明确纠偏），不等待执行结束。 */
      this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
    }
    if (this.armed && this.phase === 'done' && !this.busy) {
      /* 正在播报时绝不再起一轮 TTS（旧实现会先 stop 再 start，导致播报中途被掐断）。 */
      if (reply.length > 0 && reply !== this.lastSpokenReply && !this.speaking && !this.waitingSpeechEnd) {
        this.lastSpokenReply = reply;
        const started: boolean = this.speak(reply);
        if (!started) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
      } else if (previousPhase !== 'done' && !this.speaking && !this.waitingSpeechEnd) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
    }
    this.syncWindowMode();
    this.syncWaveTimer();
  }

  /** 本地错误（权限、识别为空等）不被 800ms 状态轮询冲掉；下一次用户动作或宿主错误再清除。 */
  private setLocalError(message: string): void {
    this.localError = message;
    this.hostError = '';
    this.errorText = message;
    this.syncWindowMode();
  }

  private clearErrors(): void {
    this.localError = '';
    this.hostError = '';
    this.errorText = '';
    this.syncWindowMode();
  }

  private plainText(text: string): string {
    /* 反引号用 \x60 表示：避免死代码门禁的字符串剥离器把正则里的反引号误当模板串起点。 */
    return text.replace(/[\x60*#>]/g, '').replace(/\s+/g, ' ').trim();
  }

  /**
   * P1-4：播报前隐私过滤——不念密码/验证码/超长数字/URL；
   * 只在 TTS 入口使用，不改界面上的文字回复本身。不按短长度截断，长回复交给 ReadAloud 完整播报。
   */
  private readableSpeech(text: string): string {
    let clean: string = this.plainText(text);
    clean = clean.replace(/(?:密码|支付密码|验证码|口令|CVV)\s*(?:是|为|:|：)?\s*\S+/g, '（敏感信息已省略）');
    clean = clean.replace(/\b\d{6,}\b/g, '（数字已省略）');
    clean = clean.replace(/https?:\/\/\S+/g, '（链接已省略）');
    if (clean.length > SPEECH_MAX_CHARS) {
      clean = clean.slice(0, SPEECH_MAX_CHARS) + '…';
    }
    return clean;
  }

  private cancelEarlyPartial(): void {
    if (this.earlyPartialTimer >= 0) {
      clearTimeout(this.earlyPartialTimer);
      this.earlyPartialTimer = -1;
    }
    this.earlyPartialCandidate = '';
    this.earlyPartialRaw = '';
  }

  private isStopPhrase(normalized: string): boolean {
    return normalized.length >= 2 && EARLY_STOP_PHRASES.indexOf(normalized) >= 0;
  }

  private isEarlyCommand(normalized: string): boolean {
    return EARLY_COMMANDS.indexOf(normalized) >= 0;
  }

  private isLikelyEcho(text: string): boolean {
    if (!this.fullDuplex || this.speechText.length === 0) {
      return false;
    }
    const candidate: string = normalizeCommandText(text);
    const spoken: string = normalizeCommandText(this.speechText);
    if (candidate.length === 0 || spoken.length === 0) {
      return false;
    }
    if (spoken.indexOf(candidate) >= 0 || candidate.indexOf(spoken) >= 0) {
      return true;
    }
    if (candidate.length >= 4 && spoken.length >= 4) {
      /* 识别结果与 TTS 原文常有少量错字：按相邻两字重合率做保守回声判定。 */
      let hit: number = 0;
      const total: number = candidate.length - 1;
      for (let i: number = 0; i < total; i++) {
        if (spoken.indexOf(candidate.slice(i, i + 2)) >= 0) {
          hit++;
        }
      }
      if (hit / total >= 0.6) {
        return true;
      }
    }
    return false;
  }

  /** 执行中/空闲时 partial 命中短命令模板；稳定 350ms 后提前提交。 */
  private onPartialTranscript(shown: string, full: string): void {
    const normalized: string = normalizeCommandText(full);
    if (this.earlyCommandFired) {
      return;
    }
    if (this.fullDuplex && (this.speaking || this.waitingSpeechEnd)) {
      if (this.isStopPhrase(normalized)) {
        this.stopSpeechForBargeIn();
        this.cancelRecording();
        this.talkGeneration++;
        this.liveText = '';
        if (this.armed && !this.closed) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
      }
      return;
    }
    if (this.phase === 'thinking' && !this.speaking && !this.waitingSpeechEnd) {
      if (this.isStopPhrase(normalized)) {
        /* 执行中停止是最高置信命令：不等待静音尾，partial 命中立即取消。 */
        this.fireEarlyCommand(shown, true);
      } else {
        this.cancelEarlyPartial();
      }
      return;
    }
    if (this.phase === 'done' && !this.speaking && !this.waitingSpeechEnd && this.isEarlyCommand(normalized)) {
      this.armEarlyPartial(shown, normalized);
      return;
    }
    this.cancelEarlyPartial();
  }

  private armEarlyPartial(raw: string, normalized: string): void {
    if (this.earlyPartialTimer >= 0 && this.earlyPartialCandidate === normalized) {
      return;
    }
    this.cancelEarlyPartial();
    this.earlyPartialCandidate = normalized;
    this.earlyPartialRaw = raw;
    this.earlyPartialTimer = setTimeout((): void => {
      this.earlyPartialTimer = -1;
      const rawCmd: string = this.earlyPartialRaw;
      const candidate: string = this.earlyPartialCandidate;
      this.earlyPartialRaw = '';
      this.earlyPartialCandidate = '';
      if (candidate.length > 0 && this.isEarlyCommand(candidate)) {
        this.fireEarlyCommand(rawCmd, false);
      }
    }, EARLY_PARTIAL_STABLE_MS);
  }

  private fireEarlyCommand(raw: string, stop: boolean): void {
    if (this.closed || this.earlyCommandFired) {
      return;
    }
    if (stop) {
      if (this.phase !== 'thinking' || this.speaking || this.waitingSpeechEnd) {
        return;
      }
    } else if (this.phase !== 'done' || this.speaking || this.waitingSpeechEnd) {
      return;
    }
    this.earlyCommandFired = true;
    this.cancelEarlyPartial();
    this.cancelAutoFinish();
    this.cancelAutoListen();
    this.cancelRecording();
    this.talkGeneration++;
    this.liveText = raw;
    this.speechHeard = false;
    hilog.info(DOMAIN, TAG, 'P1-1 partial 短命令提前提交：%{public}s stop=%{public}s',
      raw, String(stop));
    const pending: Promise<void> = this.sendAsk(raw);
    this.pendingAsk = pending;
    pending.finally((): void => {
      if (this.pendingAsk === pending) {
        this.pendingAsk = null;
      }
    }).catch((): void => {});
  }

  /** 全双工播报中被打断：停止当前播报/视觉播报，清空回声比对文本。 */
  private stopSpeechForBargeIn(): void {
    this.cancelSpeechWait();
    this.visionSpeaking = false;
    this.visionSpeechQueue = [];
    this.visionSpeechCursor = 0;
    this.visionSpeechFinal = false;
    this.visionSpeechLastText = '';
    this.speaking = false;
    this.waitingSpeechEnd = false;
    this.speechText = '';
    this.readAloud.stop();
    this.syncWindowMode();
    this.syncWaveTimer();
  }

  private speak(text: string): boolean {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined || this.closed || !this.speakEnabled) {
      return false;
    }
    const clean: string = this.readableSpeech(text);
    if (clean.length === 0) {
      return false;
    }
    /* 普通模式播报前立刻停麦；全双工模式保留麦克风，由 VOICE_COMMUNICATION+3A 消除回声。 */
    this.cancelAutoListen();
    this.cancelAutoFinish();
    this.cancelEarlyPartial();
    if (!this.fullDuplex && (this.listening || this.starting)) {
      this.cancelRecording();
    }
    if (!this.fullDuplex) {
      this.liveText = '';
      this.speechHeard = false;
    }
    try {
      /* MOSS独占音频：隐藏 TextReader 的播放控制条，不弹出网页播放按钮。 */
      const outcome: string = this.readAloud.start(ctx, clean, true);
      if (outcome === 'started' || outcome === 'fallback') {
        this.speechText = clean;
        this.speaking = true;
        this.waitingSpeechEnd = true;
        this.armSpeechWaitdog(clean.length);
        this.syncWaveTimer();
        if (this.fullDuplex) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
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
    this.speechText = '';
    if (this.visionSpeaking) {
      /* 视觉回答按句队列：还有下一句就继续播；队列空只收尾，不触发伴随自动收音。 */
      if (!this.closed && this.visionSpeech && this.speakEnabled && this.visionSpeechQueue.length > 0) {
        this.visionSpeaking = false;
        this.speaking = false;
        this.waitingSpeechEnd = false;
        this.pumpVisionSpeechQueue();
        return;
      }
      this.visionSpeaking = false;
      this.speaking = false;
      this.waitingSpeechEnd = false;
      return;
    }
    if (!this.waitingSpeechEnd && !this.speaking) {
      return;
    }
    this.waitingSpeechEnd = false;
    this.speaking = false;
    if (this.closed) {
      return;
    }
    if (this.phase === 'done' || this.phase === 'thinking') {
      this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
    }
    this.syncWindowMode();
    this.syncWaveTimer();
  }

  /**
   * P1-1 按句流式播报：随 answerText 增长，把已完成的句子入队；answerDone 时把尾句入队。
   * 不重新启一整段 TTS，避免新回答覆盖正在播的旧回答；新问题由 stopVisionSpeech 清队列。
   */
  private feedVisionSpeech(done: boolean): void {
    if (this.closed || !this.visionSpeech || !this.speakEnabled) {
      return;
    }
    const text: string = this.visionAnswer;
    if (text.length === 0) {
      if (this.visionSpeechLastText.length > 0) {
        this.stopVisionSpeech();
      }
      return;
    }
    if (this.visionSpeechLastText.length > 0 && !text.startsWith(this.visionSpeechLastText)) {
      /* 新的回答覆盖了旧文本：停旧播报，从新回答头部重新按句切。 */
      this.stopVisionSpeech();
    }
    this.visionSpeechLastText = text;
    if (this.visionSpeechCursor > text.length) {
      this.visionSpeechCursor = 0;
    }
    let cut: number = this.visionSpeechCursor;
    for (let i: number = cut; i < text.length; i++) {
      const ch: string = text.charAt(i);
      if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' || ch === ';' || ch === '；' || ch === '\n') {
        cut = i + 1;
      }
    }
    if (done && cut < text.length) {
      cut = text.length;
    }
    if (cut > this.visionSpeechCursor) {
      const piece: string = text.slice(this.visionSpeechCursor, cut).trim();
      this.visionSpeechCursor = cut;
      if (piece.length > 0) {
        this.visionSpeechQueue.push(piece);
      }
    }
    if (done) {
      this.visionSpeechFinal = true;
    }
    if (!this.visionSpeaking) {
      this.pumpVisionSpeechQueue();
    }
  }

  /** 播报视觉回答队列的下一句；只在上一句播完时调用。 */
  private pumpVisionSpeechQueue(): void {
    const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
    if (ctx === undefined || this.closed || !this.visionSpeech || !this.speakEnabled || this.visionSpeaking) {
      return;
    }
    while (this.visionSpeechQueue.length > 0) {
      const chunk: string | undefined = this.visionSpeechQueue.shift();
      if (chunk === undefined) {
        break;
      }
      const clean: string = this.readableSpeech(chunk);
      if (clean.length === 0) {
        continue;
      }
      try {
        const outcome: string = this.readAloud.start(ctx, clean, true);
        if (outcome === 'started' || outcome === 'fallback') {
          this.speechText = clean;
          this.visionSpeaking = true;
          this.speaking = true;
          this.waitingSpeechEnd = true;
          this.armSpeechWaitdog(clean.length);
          return;
        }
      } catch (_e) {
        /* 播报失败不影响文字回答，尝试下一句 */
      }
    }
  }

  /** 停止视觉回答播报（关闭开关 / 关闭视觉 / 用户再次开口时调用）；同时清空按句队列。 */
  private stopVisionSpeech(): void {
    this.visionSpeaking = false;
    this.visionSpeechQueue = [];
    this.visionSpeechCursor = 0;
    this.visionSpeechFinal = false;
    this.visionSpeechLastText = '';
    this.speechText = '';
    if (!this.waitingSpeechEnd && !this.speaking) {
      return;
    }
    /* 先清状态再 stop：避免 TextReader 的 finish 回调落进伴随路径触发自动续听。 */
    this.speaking = false;
    this.waitingSpeechEnd = false;
    this.cancelSpeechWait();
    this.readAloud.stop();
  }

  /** 切换视觉回答播报（默认关）；关闭时立即停止当前视觉播报并打断在途回答。 */
  private async toggleVisionSpeech(): Promise<void> {
    if (!this.visionOn || this.visionBusy) {
      return;
    }
    const next: boolean = !this.visionSpeech;
    this.visionSpeech = next;
    if (!next) {
      this.stopVisionSpeech();
      await this.postLiveStopAnswer();
      return;
    }
    const live: LiveStatus | null = await this.postLiveSpeech(true);
    if (this.closed) {
      return;
    }
    if (live === null || live.ok === false || live.supported === false) {
      this.visionSpeech = false;
      const msg: string = live !== null && typeof live.message === 'string' && live.message.length > 0
        ? live.message : '实时视觉播报切换失败：未连接宿主';
      this.setLocalError(msg);
      return;
    }
    this.applyLiveStatus(live);
  }

  /** 安全兜底：播报结束事件异常丢失时，按文本长度给足播报时间后再恢复连续收音。 */
  private armSpeechWaitdog(textLength: number): void {
    this.cancelSpeechWait();
    const waitMs: number = Math.min(SPEECH_WAITDOG_MAX_MS,
      Math.max(SPEECH_WAITDOG_MIN_MS, SPEECH_WAITDOG_BASE_MS + Math.max(0, textLength) * SPEECH_WAITDOG_PER_CHAR_MS));
    this.speechWaitTimer = setTimeout((): void => {
      this.speechWaitTimer = -1;
      if (this.waitingSpeechEnd) {
        this.onSpeechFinished();
      }
    }, waitMs);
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
      if (this.listening || this.starting || this.busy || this.voiceBusy) {
        return;
      }
      if ((this.speaking || this.waitingSpeechEnd) && !this.fullDuplex) {
        return;
      }
      if (this.phase !== 'done' && this.phase !== 'thinking') {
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

  private resolveThemeDark(): boolean {
    const mode: string = this.appearanceMode.length > 0
      ? this.appearanceMode : (AppStorage.get<string>(APPEARANCE_KEY) ?? '');
    if (mode === 'dark') {
      return true;
    }
    if (mode === 'light') {
      return false;
    }
    try {
      const ctx: common.UIAbilityContext | undefined = this.abilityCtx;
      if (ctx !== undefined
        && ctx.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK) {
        return true;
      }
    } catch (_e) { /* 取不到按浅色兜底 */ }
    return false;
  }

  private onAppearanceModeChanged(): void {
    const dark: boolean = this.resolveThemeDark();
    if (dark !== this.themeDark) {
      this.themeDark = dark;
    }
  }

  private txtPrimary(): string {
    return HarmonyAppColor.textPrimary(this.themeDark);
  }

  private txtSecondary(): string {
    return HarmonyAppColor.textSecondary(this.themeDark);
  }

  private txtFaint(): string {
    return HarmonyAppColor.textFaint(this.themeDark);
  }

  private groupBg(): string {
    return HarmonyAppColor.groupSurface(this.themeDark);
  }

  private dividerColor(): string {
    return HarmonyAppColor.divider(this.themeDark);
  }

  private surfaceFallback(): string {
    return HarmonyAppColor.surface(this.themeDark);
  }

  private surfaceBorder(): string {
    return HarmonyAppColor.surfaceBorder(this.themeDark);
  }

  private modeColor(mode: string): Resource {
    if (mode === 'drive') {
      return HarmonyColor.ALERT;
    }
    return HarmonyColor.BRAND;
  }

  private modeDescription(): string {
    if (this.mode === 'drive') {
      return '执行：允许 MOSS 直接操作电脑（仍受安全门禁保护）';
    }
    if (this.mode === 'guide') {
      return '引导：只给分步建议，不代替你操作';
    }
    return '预览：只观察屏幕并回答，不修改桌面';
  }

  private voiceLabel(voice: string): string {
    if (voice === 'moss' || voice === 'male') {
      return 'MOSS';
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
    this.cancelAutoListen();
    this.cancelSpeechWait();
    this.waitingSpeechEnd = false;
    this.speaking = false;
    if (this.listening || this.starting) {
      this.cancelRecording();
    }
    this.readAloud.stop();
    this.voiceBusy = true;
    const targetVoice: string = voice === 'male' ? 'moss' : voice;
    this.voiceNotice = targetVoice === 'moss' ? '正在准备 MOSS 音色…（首次需下载系统语音包）'
      : (targetVoice === 'online' ? '正在切换在线小艺音色…' : '正在切换女声音色…');
    this.clearErrors();
    try {
      const ok: boolean = await this.readAloud.setVoice(targetVoice);
      if (this.closed) {
        return;
      }
      if (!ok) {
        this.setLocalError('音色切换失败：MOSS/男声音色包下载失败或不可用');
        return;
      }
      this.voice = targetVoice;
      await this.prefStore.saveCompanionVoice(targetVoice);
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
    /* 全双工播报中因 15s 录音轮换/回声丢弃而重启麦克风时，必须保留在播 TTS 状态，
     * 否则 startTalk 会把正在播报的 PCM 流 stop 掉（真机实测 7s 处被截断）。 */
    const keepSpeaking: boolean = this.fullDuplex && (this.speaking || this.waitingSpeechEnd);
    if (!keepSpeaking) {
      this.cancelSpeechWait();
      this.waitingSpeechEnd = false;
      this.speaking = false;
      /* 确保上一轮播报已停，再打开麦克风，避免提示音被识别成新指令。 */
      this.readAloud.stop();
      /* 用户再次开口：停止视觉回答播报并清空按句队列，不改变伴随播报状态机。 */
      this.stopVisionSpeech();
    }
    this.starting = true;
    this.syncWaveTimer();
    this.syncWindowMode();
    this.clearErrors();
    this.liveText = '';
    this.speechHeard = false;
    this.lastVoiceAt = 0;
    this.earlyCommandFired = false;
    this.cancelEarlyPartial();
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
       * 伴随要收音时先把耳机语音关掉，保证MOSS独占音频。
       */
      try {
        const headset = HeadsetVoiceController.sharedInstance();
        if (headset.isEnabled()) {
          await headset.disable();
          if (generation !== this.talkGeneration || this.closed) {
            return;
          }
          hilog.info(DOMAIN, TAG, '已关闭耳机语音，让出麦克风给MOSS');
        }
      } catch (_e) { /* 耳机语音不可用时忽略 */ }
      forceReleaseSystemSpeech();
      const events: SystemSpeechEvents = new OverlaySpeechEvents(
        (live: string, text: string): void => {
          if (this.closed) {
            return;
          }
          const shown: string = live.length > 0 ? live : text;
          if (this.fullDuplex && (this.speaking || this.waitingSpeechEnd) && this.isLikelyEcho(shown)) {
            return;
          }
          if (live.length > 0 || text.length > 0) {
            this.speechHeard = true;
          }
          this.liveText = shown;
          this.syncWindowMode();
          this.onPartialTranscript(shown, text.length > 0 ? text : live);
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
      this.speechReady = false;
      this.drainingPcm = false;
      this.pending = new Uint8Array(0);
      this.feedWork = Promise.resolve();
      /* 录音与语音引擎并行启动：引擎初始化期间 PCM 先进预录缓冲，避免开头 2-4 个字丢失。 */
      const speechWork: Promise<void> = recognizer.start();
      speechWork.catch((_e: Object): void => {});
      const options = {
        streamInfo: {
          samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
          channels: audio.AudioChannel.CHANNEL_1,
          sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
          encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
        },
        capturerInfo: {
          source: this.fullDuplex ? audio.SourceType.SOURCE_TYPE_VOICE_COMMUNICATION
            : audio.SourceType.SOURCE_TYPE_MIC,
          capturerFlags: 0
        }
      } as audio.AudioCapturerOptions;
      const cap: audio.AudioCapturer = await audio.createAudioCapturer(options);
      if (generation !== this.talkGeneration || this.closed || this.recognizer !== recognizer) {
        await this.releaseCapturer(cap);
        recognizer.cancel();
        if (this.recognizer === recognizer) {
          this.recognizer = undefined;
        }
        return;
      }
      this.capturer = cap;
      cap.on('readData', (buf: ArrayBuffer): void => {
        if (this.capturer !== cap || this.closed) {
          return;
        }
        this.onPcm(buf);
      });
      await cap.start();
      if (generation !== this.talkGeneration || this.closed || this.recognizer !== recognizer) {
        await this.releaseCapturer(cap);
        recognizer.cancel();
        if (this.recognizer === recognizer) {
          this.recognizer = undefined;
        }
        return;
      }
      await speechWork;
      if (generation !== this.talkGeneration || this.closed || this.recognizer !== recognizer) {
        await this.releaseCapturer(cap);
        recognizer.cancel();
        if (this.recognizer === recognizer) {
          this.recognizer = undefined;
        }
        return;
      }
      this.speechReady = true;
      this.kickPcmDrain();
      this.listening = true;
      this.syncWaveTimer();
      this.syncWindowMode();
      this.recordTimer = setInterval((): void => {
        if (this.listening) {
          void this.finishTalk();
        }
      }, MAX_RECORD_MS);
      /* 启动期间已经说完且静音已够久：补一次收尾，避免开头语音只进预录却迟迟不发送。 */
      if (this.speechHeard && Date.now() - this.lastVoiceAt >= SILENCE_HOLD_MS) {
        this.scheduleAutoFinish(AUTO_FINISH_DELAY_MS);
      }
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

  private kickPcmDrain(): void {
    const rec: SystemSpeechRecognizer | undefined = this.recognizer;
    if (!this.speechReady || this.drainingPcm || rec === undefined) {
      return;
    }
    this.drainingPcm = true;
    const run = async (): Promise<void> => {
      try {
        while (this.speechReady && this.recognizer === rec && this.pending.length >= CHUNK_BYTES) {
          const chunk: Uint8Array = new Uint8Array(CHUNK_BYTES);
          chunk.set(this.pending.subarray(0, CHUNK_BYTES), 0);
          this.pending = this.pending.slice(CHUNK_BYTES);
          const backlog: boolean = this.pending.length >= CHUNK_BYTES;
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

  private onPcm(buf: ArrayBuffer): void {
    const incoming: Uint8Array = new Uint8Array(buf);
    if (incoming.length === 0) {
      return;
    }
    const peak: number = this.peakOf(incoming);
    const now: number = Date.now();
    if (now - this.lastWaveAt >= 80) {
      this.lastWaveAt = now;
      const normalized: number = Math.min(1, peak / 12000);
      this.waveLevel = this.waveLevel === 0 ? normalized : this.waveLevel * 0.55 + normalized * 0.45;
      this.syncWaveTimer();
    }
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
    if (!this.speechReady) {
      if (this.pending.length > MAX_PREROLL_BYTES) {
        this.pending = this.pending.slice(this.pending.length - MAX_PREROLL_BYTES);
      }
      return;
    }
    this.kickPcmDrain();
  }

  private async finishTalk(): Promise<void> {
    if (!this.listening) {
      return;
    }
    const generation: number = this.talkGeneration;
    const heard: boolean = this.speechHeard;
    this.listening = false;
    this.syncWindowMode();
    this.cancelAutoFinish();
    this.cancelEarlyPartial();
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
    if (recognizer === undefined || this.closed) {
      if (this.recognizer === recognizer) {
        this.recognizer = undefined;
        this.speechReady = false;
        this.drainingPcm = false;
      }
      return;
    }
    if (generation !== this.talkGeneration) {
      if (this.recognizer === recognizer) {
        this.recognizer = undefined;
        this.speechReady = false;
        this.drainingPcm = false;
        this.pending = new Uint8Array(0);
      }
      recognizer.cancel();
      return;
    }
    if (!heard) {
      /* 这段音频没有检测到人声（纯静音/底噪）：系统识别在静音尾仍可能吐出臆造文本，
       * 丢弃且不推送给 Agent，回到待命。 */
      if (this.recognizer === recognizer) {
        this.recognizer = undefined;
        this.speechReady = false;
        this.drainingPcm = false;
        this.pending = new Uint8Array(0);
      }
      recognizer.cancel();
      this.liveText = '';
      if (this.armed && !this.closed && ((!this.speaking && !this.waitingSpeechEnd) || this.fullDuplex)) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
      return;
    }
    let text: string = '';
    try {
      /* 收尾时把不足 640B 的尾包补零后送入，避免最后半个字/尾音被截断。 */
      if (this.speechReady && this.pending.length > 0) {
        const paddedLen: number = Math.ceil(this.pending.length / CHUNK_BYTES) * CHUNK_BYTES;
        const padded: Uint8Array = new Uint8Array(paddedLen);
        padded.set(this.pending, 0);
        this.pending = padded;
        this.kickPcmDrain();
      }
      await this.feedWork;
      if (this.recognizer === recognizer) {
        this.recognizer = undefined;
        this.speechReady = false;
        this.drainingPcm = false;
        this.pending = new Uint8Array(0);
      }
      text = await recognizer.finish(8000);
    } catch (e) {
      if (this.recognizer === recognizer) {
        this.recognizer = undefined;
        this.speechReady = false;
        this.drainingPcm = false;
        this.pending = new Uint8Array(0);
      }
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
    const normalized: string = normalizeCommandText(clean);
    if (this.fullDuplex && (this.speaking || this.waitingSpeechEnd)) {
      if (normalized.length >= 2 && EARLY_STOP_PHRASES.indexOf(normalized) >= 0) {
        /* 全双工播报中明确说“停止”：立即停播并恢复听音，不把停止词当成新问题。 */
        this.stopSpeechForBargeIn();
        this.liveText = '';
        if (this.armed && !this.closed) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
        return;
      }
      if (this.isLikelyEcho(clean)) {
        /* 3A 仍可能残留 TTS 自己的词：与当前播报重合的识别结果直接丢弃，避免自问自答。 */
        this.liveText = '';
        if (this.armed && !this.closed) {
          this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
        }
        return;
      }
      this.stopSpeechForBargeIn();
    }
    this.earlyCommandFired = false;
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
    /*
     * 实时视觉开启时：先向 live 提“基于最新已确认画面”的问题。
     * 只有 no_frame/not_ready/model_failed 才回退既有伴随提问，保证功能不退化；
     * budget_paused/sensitive_paused 等明确错误直接展示，不回退（避免预算/隐私越界）。
     * 视觉关闭时这一段完全跳过，既有路径一字未改。
     */
    if (this.visionOn) {
      this.stopVisionSpeech();
      const live: LiveStatus | null = await this.postLiveAsk(text);
      if (this.closed) {
        return;
      }
      if (live !== null) {
        if (live.ok === true && live.supported !== false) {
          this.applyLiveStatus(live);
          return;
        }
        if (live.ok === false && !this.liveAskShouldFallback(live.code)) {
          this.setLocalError(typeof live.message === 'string' && live.message.length > 0
            ? live.message : '实时画面提问失败');
          return;
        }
      }
      /* live 返回 null（宿主未响应）或落在回退码集合：继续走既有伴随提问。 */
    }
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
      if (!this.closed && this.armed && this.phase === 'thinking' && !this.speaking && !this.waitingSpeechEnd) {
        this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
      }
    }
  }

  /** 视觉提问可回退到既有伴随提问的错误码：仅在“能力不可用/没帧/模型失败”时。 */
  private liveAskShouldFallback(code: string | undefined): boolean {
    if (typeof code !== 'string') {
      return true;
    }
    return code === 'no_frame' || code === 'not_ready' || code === 'model_failed';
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
    this.visionSpeaking = false;
    /* 视觉开启时“停止”只打断在途回答与播报，不关闭画面通道。 */
    if (this.visionOn) {
      await this.postLiveStopAnswer();
    }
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
    this.syncWindowMode();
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
    this.feedWork = Promise.resolve();
    this.speechReady = false;
    this.drainingPcm = false;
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
    this.visionSpeaking = false;
    this.speechText = '';
    this.stopTimers();
    this.cancelRecording();
    this.readAloud.setFullDuplex(false);
    this.readAloud.setFinishHook(undefined);
    this.readAloud.stop();
    /* 正在发送的 ask 先等它落地，再发 close，避免乱序重武装。 */
    const pending: Promise<void> | null = this.pendingAsk;
    if (pending !== null) {
      try {
        await pending;
      } catch (_e) { /* ignore */ }
    }
    if (this.visionOn) {
      this.visionOn = false;
      await this.postLiveControl('stop');
    }
    await this.postControl('close');
    if (this.embedded) {
      AppStorage.setOrCreate<boolean>('dshCompanionInline', false);
      return;
    }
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

  /** 切换 P2-2 实验性全双工（VOICE_COMMUNICATION 采集 + PCM AudioRenderer 3A）。 */
  private async toggleFullDuplex(): Promise<void> {
    const next: boolean = !this.fullDuplex;
    this.fullDuplex = next;
    this.readAloud.setFullDuplex(next);
    this.clearErrors();
    if (!next && (this.speaking || this.waitingSpeechEnd)) {
      /* 关闭全双工时如果正在播报，恢复到普通静默拾音模式。 */
      this.cancelRecording();
      this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
    } else if (next && (this.phase === 'thinking' || this.speaking) && !this.listening && !this.starting) {
      this.scheduleAutoListen(AUTO_LISTEN_DELAY_MS);
    }
    await this.prefStore.saveCompanionFullDuplex(next);
  }

  /** 开关助手回复播报；关闭时立即停止当前播报并直接进入连续收音。 */
  private async toggleSpeak(): Promise<void> {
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

  /* ————————————————————— 桌面胶囊：波形 / 气泡 / 窗口布局 ————————————————————— */

  private isWaveActive(): boolean {
    return this.listening || this.starting || this.speaking || this.waitingSpeechEnd
      || this.phase === 'thinking' || this.busy || this.voiceBusy || this.visionBusy;
  }

  private waveHeight(index: number): number {
    const weight: number = WAVE_WEIGHTS[index] ?? 0.6;
    const active: boolean = this.isWaveActive();
    const level: number = active ? Math.max(0.08, Math.min(1, this.waveLevel)) : 0.1;
    const pulse: number = active ? 0.72 + 0.28 * Math.abs(Math.sin(this.wavePhase + index * 0.55)) : 1;
    return WAVE_MIN_HEIGHT + WAVE_MAX_HEIGHT * Math.min(1, level * pulse) * weight;
  }

  private startWaveTimer(): void {
    if (this.waveTimer >= 0 || this.closed) {
      return;
    }
    this.waveTimer = setInterval((): void => {
      if (this.closed) {
        if (this.waveTimer >= 0) {
          clearInterval(this.waveTimer);
          this.waveTimer = -1;
        }
        return;
      }
      if (!this.isWaveActive()) {
        if (this.waveTimer >= 0) {
          clearInterval(this.waveTimer);
          this.waveTimer = -1;
        }
        this.waveLevel = 0;
        return;
      }
      this.wavePhase = (this.wavePhase + 0.55) % 6.283185307;
      if (!this.listening) {
        const base: number = (this.speaking || this.waitingSpeechEnd) ? 0.52 : 0.34;
        this.waveLevel = base + 0.28 * Math.abs(Math.sin(this.wavePhase));
      } else if (Date.now() - this.lastWaveAt > 600) {
        /* 麦克风短暂无新 PCM 时自然回落，避免波形僵在高位。 */
        this.waveLevel = this.waveLevel * 0.72;
      }
    }, WAVE_TICK_MS);
  }

  private syncWaveTimer(): void {
    if (this.isWaveActive()) {
      this.startWaveTimer();
    } else if (this.waveTimer >= 0) {
      clearInterval(this.waveTimer);
      this.waveTimer = -1;
      this.waveLevel = 0;
    }
  }

  private hasBubbleContent(): boolean {
    if (this.errorText.length > 0 || this.voiceBusy || this.voiceNotice.length > 0) {
      return true;
    }
    if (this.starting || this.listening) {
      return true;
    }
    if (this.phase === 'thinking' && this.connected) {
      return true;
    }
    if (this.reply.length > 0) {
      return true;
    }
    if (this.visionOn && (this.visionBusy || this.visionText.length > 0
      || this.visionAnswer.length > 0 || this.visionError.length > 0)) {
      return true;
    }
    return false;
  }

  private bubbleMode(): number {
    if (!this.hasBubbleContent()) {
      return 0;
    }
    return this.bubbleExpanded ? 2 : 1;
  }

  private syncWindowMode(): void {
    if (this.closed) {
      return;
    }
    const mode: number = this.bubbleMode();
    if (mode === this.lastWindowMode && !this.settingsOpen) {
      return;
    }
    this.lastWindowMode = mode;
    CompanionWindowHolder.applyCompactMode(mode);
  }

  private openSettings(): void {
    if (this.settingsOpen || this.closed) {
      return;
    }
    this.settingsOpen = true;
    this.bubbleExpanded = false;
    CompanionWindowHolder.openSettingsPanel();
    CompanionWindowHolder.applyCompactMode(this.bubbleMode());
  }

  private closeSettings(): void {
    if (!this.settingsOpen) {
      return;
    }
    this.settingsOpen = false;
    this.lastWindowMode = this.bubbleMode();
    /* 先把最新气泡档位写回句柄（settingsOpen 仍为 true 时只记录不布局），
     * 再由 closeSettingsPanel 一次性恢复桌面尺寸，避免并发布局用旧矩形重算位置。 */
    CompanionWindowHolder.applyCompactMode(this.lastWindowMode);
    CompanionWindowHolder.closeSettingsPanel();
  }

  private toggleBubbleExpanded(): void {
    if (!this.hasBubbleContent()) {
      return;
    }
    this.bubbleExpanded = !this.bubbleExpanded;
    this.syncWindowMode();
  }

  private barStatusColor(): Resource {
    if (!this.connected) {
      return HarmonyColor.TEXT_TERTIARY;
    }
    if (this.errorText.length > 0) {
      return HarmonyColor.ALERT;
    }
    if (this.listening || this.starting || this.speaking || this.waitingSpeechEnd || this.voiceBusy) {
      return HarmonyColor.CONFIRM;
    }
    if (this.phase === 'thinking' || this.busy) {
      return HarmonyColor.WARNING;
    }
    if (this.armed) {
      return HarmonyColor.CONFIRM;
    }
    return HarmonyColor.TEXT_TERTIARY;
  }

  private canStop(): boolean {
    return this.listening || this.starting || this.speaking || this.waitingSpeechEnd
      || this.busy || this.phase === 'thinking' || this.visionBusy;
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
      return this.liveText.length > 0 ? '你：' + this.liveText : '';
    }
    if (this.userText.length > 0) {
      return '你：' + this.userText;
    }
    return '';
  }

  private displayReplyText(): string {
    if (this.voiceBusy) {
      return this.voiceNotice.length > 0 ? this.voiceNotice : '正在准备音色…';
    }
    if (this.errorText.length > 0) {
      return this.errorText;
    }
    if (this.listening) {
      return this.liveText.length > 0 ? this.liveText : '请说话，说完自动发送（点击可提前结束）…';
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
    return '';
  }

  @Builder
  replyBubble() {
    Stack() {
      if (this.bubbleMaterial !== undefined && !this.embedded) {
        Row()
          .width('100%')
          .height('100%')
          .borderRadius(Radius.XL)
          .systemMaterial(this.bubbleMaterial)
          .opacity(this.opacityPercent / 100)
          .hitTestBehavior(HitTestMode.None)
      } else {
        Row()
          .width('100%')
          .height('100%')
          .borderRadius(Radius.XL)
          .backgroundColor(this.surfaceFallback())
          .border({ width: Border.HAIRLINE, color: this.surfaceBorder() })
          .shadow({ radius: 16, color: HarmonyAppColor.shadow(), offsetX: 0, offsetY: 4 })
          .opacity(this.opacityPercent / 100)
          .hitTestBehavior(HitTestMode.None)
      }

      Column({ space: Sp.XS }) {
        Row({ space: Sp.S }) {
          Text('MOSS')
            .fontSize(Fs.CAPTION_XS)
            .fontWeight(600)
            .fontColor(HarmonyColor.BRAND)
          Text(this.modeLabel())
            .fontSize(Fs.CAPTION_XS)
            .fontColor(this.txtSecondary())
          Blank()
          Text(this.bubbleExpanded ? '收起' : '展开')
            .fontSize(Fs.CAPTION_XS)
            .fontColor(this.txtSecondary())
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        if (this.displayUserText().length > 0) {
          Text(this.displayUserText())
            .fontSize(Fs.CAPTION)
            .fontColor(this.txtSecondary())
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
        }

        Text(this.displayReplyText())
          .fontSize(Fs.SECONDARY)
          .lineHeight(Fs.SECONDARY * Lh.TIGHT)
          .fontColor(this.errorText.length > 0 ? HarmonyColor.ALERT : this.txtPrimary())
          .maxLines(this.bubbleExpanded ? 6 : 2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')

        if (this.visionOn) {
          Text(this.visionLineText())
            .fontSize(Fs.CAPTION)
            .fontColor(this.visionError.length > 0 ? HarmonyColor.ALERT : this.txtSecondary())
            .maxLines(this.bubbleExpanded ? 2 : 1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
        }
      }
      .width('100%')
      .height('100%')
      .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .layoutWeight(1)
    .onClick((): void => {
      this.toggleBubbleExpanded();
    })
    .accessibilityText('MOSS 回复，点击展开或收起')
  }

  @Builder
  liveWave() {
    Row({ space: 3 }) {
      ForEach(WAVE_WEIGHTS, (weight: number, index: number): void => {
        Row()
          .width(4)
          .height(this.waveHeight(index))
          .borderRadius(Radius.XS)
          .backgroundColor(HarmonyColor.BRAND)
          .opacity(this.isWaveActive() ? 1 : 0.4)
          .animation({ duration: Dur.FAST, curve: Curve.EaseOut })
      }, (weight: number, index: number): string => index.toString() + '-' + weight.toString())
    }
    .width(40)
    .height(32)
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  capsuleBar() {
    Stack() {
      if (this.capsuleMaterial !== undefined && !this.embedded) {
        Row()
          .width('100%')
          .height('100%')
          .borderRadius(Radius.XL)
          .systemMaterial(this.capsuleMaterial)
          .opacity(this.opacityPercent / 100)
          .hitTestBehavior(HitTestMode.None)
      } else {
        Row()
          .width('100%')
          .height('100%')
          .borderRadius(Radius.XL)
          .backgroundColor(this.surfaceFallback())
          .border({ width: Border.HAIRLINE, color: this.surfaceBorder() })
          .shadow({ radius: 16, color: HarmonyAppColor.shadow(), offsetX: 0, offsetY: 4 })
          .opacity(this.opacityPercent / 100)
          .hitTestBehavior(HitTestMode.None)
      }

      Row({ space: Sp.XS }) {
        Row({ space: Sp.S }) {
          Row()
            .width(8)
            .height(8)
            .borderRadius(Radius.PILL)
            .backgroundColor(this.barStatusColor())
          Column({ space: 1 }) {
            Text('MOSS')
              .fontSize(Fs.SECONDARY)
              .fontWeight(600)
              .fontColor(this.txtPrimary())
            Text(this.statusSummary())
              .fontSize(Fs.CAPTION_XS)
              .fontColor(this.txtSecondary())
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
        }
        .layoutWeight(1)
        .height(44)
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

        this.liveWave()

        Stack() {
          SymbolGlyph(this.listening ? $r('sys.symbol.square_fill') : $r('sys.symbol.mic_fill'))
            .fontSize(Fs.SECONDARY)
            .fontColor([HarmonyColor.ON_BRAND_ICON])
        }
        .width(36)
        .height(36)
        .borderRadius(Radius.PILL)
        .backgroundColor(HarmonyColor.BRAND)
        .opacity(this.busy || this.starting || this.voiceBusy ? 0.55 : 1)
        .onClick((): void => {
          this.toggleTalk();
        })
        .accessibilityText(this.talkLabel())

        Stack() {
          Row()
            .width(12)
            .height(12)
            .borderRadius(Radius.XS)
            .backgroundColor(this.canStop() ? HarmonyColor.ALERT : HarmonyColor.TEXT_TERTIARY)
        }
        .width(32)
        .height(32)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .opacity(this.canStop() ? 1 : 0.45)
        .onClick((): void => {
          if (this.canStop()) {
            void this.stopTurn();
          }
        })
        .accessibilityText('停止本轮')

        Stack() {
          SymbolGlyph(this.speakEnabled ? $r('sys.symbol.speaker_wave_3') : $r('sys.symbol.speaker_slash'))
            .fontSize(Fs.CAPTION)
            .fontColor([this.speakEnabled ? HarmonyColor.BRAND : HarmonyColor.TEXT_SECONDARY])
        }
        .width(32)
        .height(32)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          void this.toggleSpeak();
        })
        .accessibilityText(this.speakEnabled ? '关闭回复播报' : '开启回复播报')

        Stack() {
          SymbolGlyph($r('sys.symbol.gearshape'))
            .fontSize(Fs.CAPTION)
            .fontColor([HarmonyColor.TEXT_SECONDARY])
        }
        .width(32)
        .height(32)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          this.openSettings();
        })
        .accessibilityText('打开 MOSS 设置')

        Stack() {
          SymbolGlyph($r('sys.symbol.xmark'))
            .fontSize(Fs.CAPTION)
            .fontColor([HarmonyColor.TEXT_SECONDARY])
        }
        .width(32)
        .height(32)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          void this.closeOverlay();
        })
        .accessibilityText('关闭 MOSS')
      }
      .width('100%')
      .height('100%')
      .padding({ left: Sp.M, right: Sp.S })
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height(64)
  }

  @Builder
  desktopView() {
    Column({ space: Sp.S }) {
      if (this.hasBubbleContent()) {
        this.replyBubble()
      }
      this.capsuleBar()
    }
    .width('100%')
    .height('100%')
    .padding(Sp.XS)
    .justifyContent(FlexAlign.End)
  }

  @Builder
  settingsBar() {
    Column({ space: Sp.L }) {
      /* ── 工作模式 ── */
      Column({ space: Sp.S }) {
        Text('工作模式')
          .fontSize(Fs.CAPTION)
          .fontWeight(600)
          .fontColor(this.txtSecondary())
        Row({ space: 2 }) {
          ForEach(MODE_KEYS, (mode: string): void => {
            Text(this.modeLabel(mode))
              .fontSize(Fs.CAPTION)
              .fontWeight(this.mode === mode ? 600 : 400)
              .fontColor(this.mode === mode ? HarmonyColor.ON_BRAND_TEXT : this.txtSecondary())
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(32)
              .borderRadius(Radius.S)
              .backgroundColor(this.mode === mode ? this.modeColor(mode) : Color.Transparent)
              .onClick((): void => {
                void this.changeMode(mode);
              })
          }, (mode: string): string => mode)
        }
        .width('100%')
        .padding(2)
        .borderRadius(Radius.M)
        .backgroundColor(this.groupBg())
        Text(this.modeDescription())
          .fontSize(Fs.CAPTION)
          .fontColor(this.txtSecondary())
          .width('100%')
      }
      .width('100%')
      .padding(Sp.M)
      .borderRadius(Radius.L)
      .backgroundColor(this.groupBg())
      .border({ width: Border.HAIRLINE, color: this.dividerColor() })
      .alignItems(HorizontalAlign.Start)

      /* ── 语音 ── */
      Column({ space: Sp.S }) {
        Text('语音')
          .fontSize(Fs.CAPTION)
          .fontWeight(600)
          .fontColor(this.txtSecondary())
        Row({ space: 2 }) {
          ForEach(VOICE_KEYS, (voice: string): void => {
            Text(this.voiceLabel(voice))
              .fontSize(Fs.CAPTION)
              .fontWeight(this.voice === voice ? 600 : 400)
              .fontColor(this.voice === voice ? HarmonyColor.ON_BRAND_TEXT : this.txtSecondary())
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(32)
              .borderRadius(Radius.S)
              .backgroundColor(this.voice === voice ? HarmonyColor.BRAND : Color.Transparent)
              .opacity(this.voiceBusy ? 0.55 : 1)
              .onClick((): void => {
                void this.changeVoice(voice);
              })
          }, (voice: string): string => voice)
        }
        .width('100%')
        .padding(2)
        .borderRadius(Radius.M)
        .backgroundColor(this.groupBg())
        if (this.voiceNotice.length > 0) {
          Text(this.voiceNotice)
            .fontSize(Fs.CAPTION_XS)
            .fontColor(HarmonyColor.BRAND)
            .width('100%')
        }

        Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

        Row({ space: Sp.M }) {
          Column({ space: 2 }) {
            Text('播报回复')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text('朗读 MOSS 的文字回复')
              .fontSize(Fs.CAPTION)
              .fontColor(this.txtSecondary())
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          Toggle({ type: ToggleType.Switch, isOn: this.speakEnabled })
            .selectedColor(HarmonyColor.BRAND)
            .onChange((on: boolean): void => {
              if (on !== this.speakEnabled) {
                void this.toggleSpeak();
              }
            })
        }
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .alignItems(VerticalAlign.Center)

        Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

        Row({ space: Sp.M }) {
          Column({ space: 2 }) {
            Text('全双工')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text('播报时持续收音，可直接说话打断')
              .fontSize(Fs.CAPTION)
              .fontColor(this.txtSecondary())
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          Toggle({ type: ToggleType.Switch, isOn: this.fullDuplex })
            .selectedColor(HarmonyColor.BRAND)
            .onChange((on: boolean): void => {
              if (on !== this.fullDuplex) {
                void this.toggleFullDuplex();
              }
            })
        }
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .padding(Sp.M)
      .borderRadius(Radius.L)
      .backgroundColor(this.groupBg())
      .border({ width: Border.HAIRLINE, color: this.dividerColor() })
      .alignItems(HorizontalAlign.Start)

      /* ── 实时视觉（仅 PC 支持）── */
      if (this.platform !== 'mobile') {
      Column({ space: Sp.S }) {
        Text('实时视觉')
          .fontSize(Fs.CAPTION)
          .fontWeight(600)
          .fontColor(this.txtSecondary())

        Row({ space: Sp.M }) {
          Column({ space: 2 }) {
            Text('开启实时视觉')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text('共享屏幕画面，MOSS 只读理解，不执行操作')
              .fontSize(Fs.CAPTION)
              .fontColor(this.txtSecondary())
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          Toggle({ type: ToggleType.Switch, isOn: this.visionOn })
            .enabled(!this.visionBusy)
            .selectedColor(HarmonyColor.BRAND)
            .onChange((on: boolean): void => {
              if (on !== this.visionOn) {
                void this.toggleVision();
              }
            })
        }
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .alignItems(VerticalAlign.Center)
        .opacity(this.visionBusy ? 0.6 : 1)

        if (this.visionOn || this.visionError.length > 0) {
          Text(this.visionLineText())
            .fontSize(Fs.CAPTION)
            .fontColor(this.visionError.length > 0 ? HarmonyColor.ALERT : this.txtSecondary())
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
        }

        Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

        Row({ space: Sp.M }) {
          Column({ space: 2 }) {
            Text('回答播报')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text('只朗读实时回答，不朗读画面描述')
              .fontSize(Fs.CAPTION)
              .fontColor(this.txtSecondary())
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          Toggle({ type: ToggleType.Switch, isOn: this.visionSpeech })
            .enabled(this.visionOn && !this.visionBusy)
            .selectedColor(HarmonyColor.BRAND)
            .onChange((on: boolean): void => {
              if (on !== this.visionSpeech) {
                void this.toggleVisionSpeech();
              }
            })
        }
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .alignItems(VerticalAlign.Center)
        .opacity(this.visionOn ? 1 : 0.45)

        this.budgetPanel()
      }
      .width('100%')
      .padding(Sp.M)
      .borderRadius(Radius.L)
      .backgroundColor(this.groupBg())
      .border({ width: Border.HAIRLINE, color: this.dividerColor() })
      .alignItems(HorizontalAlign.Start)
      }

      /* ── 外观与窗口 ── */
      Column({ space: Sp.S }) {
        Text('外观与窗口')
          .fontSize(Fs.CAPTION)
          .fontWeight(600)
          .fontColor(this.txtSecondary())

        this.opacityPanel()

        Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

        if (!this.embedded) {
        Row({ space: Sp.M }) {
          Column({ space: 2 }) {
            Text('窗口置顶')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text('开启后 MOSS 始终显示在其他窗口上方')
              .fontSize(Fs.CAPTION)
              .fontColor(this.txtSecondary())
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          Toggle({ type: ToggleType.Switch, isOn: this.pinned })
            .selectedColor(HarmonyColor.BRAND)
            .onChange((on: boolean): void => {
              if (on !== this.pinned) {
                void this.togglePin();
              }
            })
        }
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .alignItems(VerticalAlign.Center)
        }

        Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

        Row({ space: Sp.S }) {
          SymbolGlyph($r('sys.symbol.xmark'))
            .fontSize(Fs.CAPTION)
            .fontColor([HarmonyColor.ALERT])
          Text('关闭 MOSS')
            .fontSize(Fs.SECONDARY)
            .fontWeight(500)
            .fontColor(HarmonyColor.ALERT)
        }
        .width('100%')
        .height(44)
        .justifyContent(FlexAlign.Center)
        .borderRadius(Radius.M)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          void this.closeOverlay();
        })
        .accessibilityText('关闭 MOSS')

        if (!this.embedded) {
          Text('拖动桌面胶囊左侧可移动窗口')
            .fontSize(Fs.CAPTION_XS)
            .fontColor(this.txtFaint())
            .width('100%')
        }
      }
      .width('100%')
      .padding(Sp.M)
      .borderRadius(Radius.L)
      .backgroundColor(this.groupBg())
      .border({ width: Border.HAIRLINE, color: this.dividerColor() })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
  }

  @Builder
  opacityPanel() {
    Column({ space: Sp.S }) {
      Row() {
        Text('背景透明度')
          .fontSize(Fs.SECONDARY)
          .fontColor(this.txtPrimary())
        Blank()
        Text(this.opacityPercent.toString() + '%')
          .fontSize(Fs.CAPTION)
          .fontColor(this.txtSecondary())
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({ value: this.opacityPercent, min: 35, max: 100, step: 5 })
        .width('100%')
        .blockColor(HarmonyColor.BRAND)
        .trackColor(this.dividerColor())
        .selectedColor(HarmonyColor.BRAND)
        .onChange((value: number, _mode: SliderChangeMode): void => {
          this.setOpacity(value);
        })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  budgetPanel() {
    Column({ space: Sp.S }) {
      Divider().strokeWidth(Border.HAIRLINE).color(this.dividerColor())

      Row({ space: Sp.S }) {
        Column({ space: 2 }) {
          Row({ space: Sp.S }) {
            Text('Token 限额')
              .fontSize(Fs.SECONDARY)
              .fontColor(this.txtPrimary())
            Text(this.budgetEnabled ? '限额·开' : '限额·关')
              .fontSize(Fs.CAPTION_XS)
              .fontWeight(500)
              .fontColor(this.budgetEnabled ? HarmonyColor.BRAND : this.txtSecondary())
              .padding({ left: Sp.S, right: Sp.S, top: 2, bottom: 2 })
              .borderRadius(Radius.PILL)
              .backgroundColor(this.groupBg())
          }
          Text('每分钟 ' + formatTokenCount(this.budgetMinuteLimit) + ' tokens')
            .fontSize(Fs.CAPTION)
            .fontColor(this.txtSecondary())
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.budgetEnabled })
          .enabled(this.visionOn && !this.budgetBusy)
          .selectedColor(HarmonyColor.BRAND)
          .onChange((on: boolean): void => {
            if (on !== this.budgetEnabled) {
              void this.toggleBudgetEnabled();
            }
          })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      .opacity(this.visionOn ? 1 : 0.45)

      Slider({ value: this.budgetMinuteLimit, min: LIVE_BUDGET_MIN, max: LIVE_BUDGET_MAX, step: LIVE_BUDGET_STEP })
        .width('100%')
        .blockColor(HarmonyColor.BRAND)
        .trackColor(this.dividerColor())
        .selectedColor(HarmonyColor.BRAND)
        .enabled(this.visionOn && !this.budgetBusy)
        .opacity(this.visionOn ? 1 : 0.55)
        .onChange((value: number, _mode: SliderChangeMode): void => {
          this.setBudgetMinuteLimit(value);
        })

      Text(this.budgetUsageText())
        .fontSize(Fs.CAPTION_XS)
        .fontColor(this.budgetNotice.length > 0 ? HarmonyColor.ALERT : this.txtSecondary())
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  settingsPage() {
    Column({ space: Sp.M }) {
      Row({ space: Sp.S }) {
        Stack() {
          SymbolGlyph($r('sys.symbol.chevron_left'))
            .fontSize(Fs.BODY)
            .fontColor([this.txtPrimary()])
        }
        .width(36)
        .height(36)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          this.closeSettings();
        })
        .accessibilityText('返回 MOSS 桌面')

        Column({ space: 1 }) {
          Text('MOSS 设置')
            .fontSize(Fs.TITLE_S)
            .fontWeight(600)
            .fontColor(this.txtPrimary())
          Text(this.statusSummary() + ' · ' + this.modeLabel())
            .fontSize(Fs.CAPTION_XS)
            .fontColor(this.txtSecondary())
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Stack() {
          SymbolGlyph($r('sys.symbol.xmark'))
            .fontSize(Fs.SECONDARY)
            .fontColor([this.txtSecondary()])
        }
        .width(36)
        .height(36)
        .borderRadius(Radius.PILL)
        .backgroundColor(this.groupBg())
        .onClick((): void => {
          void this.closeOverlay();
        })
        .accessibilityText('关闭 MOSS')
      }
      .width('100%')
      .height(44)
      .alignItems(VerticalAlign.Center)

      Scroll() {
        Column() {
          this.settingsBar()
        }
        .width('100%')
        .padding({ bottom: Sp.L })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None)
    }
    .width('100%')
    .height('100%')
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    WithTheme({ colorMode: this.themeDark ? ThemeColorMode.DARK : ThemeColorMode.LIGHT }) {
      Stack() {
        if (this.settingsOpen) {
          if (this.panelMaterial !== undefined && !this.embedded) {
            Row()
              .width('100%')
              .height('100%')
              .borderRadius(Radius.XL)
              .systemMaterial(this.panelMaterial)
              .opacity(this.opacityPercent / 100)
              .hitTestBehavior(HitTestMode.None)
          } else {
            Row()
              .width('100%')
              .height('100%')
              .borderRadius(Radius.XL)
              .backgroundColor(this.surfaceFallback())
              .border({ width: Border.HAIRLINE, color: this.surfaceBorder() })
              .shadow({ radius: 16, color: HarmonyAppColor.shadow(), offsetX: 0, offsetY: 4 })
              .opacity(this.opacityPercent / 100)
              .hitTestBehavior(HitTestMode.None)
          }

          this.settingsPage()
        } else {
          this.desktopView()
        }
      }
      .width('100%')
      .height('100%')
      .backgroundColor(Color.Transparent)
    }
  }
}
