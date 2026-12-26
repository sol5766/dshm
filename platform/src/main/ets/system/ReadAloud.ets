/**
 * 原生朗读（2026-11-15；2026-12-22 增加音色选择与进程单例）。
 *
 * 【为什么单独一层】朗读是**系统能力**，不是页面状态：Speech Kit 的 `TextReader`
 * 自带播放面板 / Minibar / 通知 / AVSession / 后台播放；Core Speech Kit 的
 * `textToSpeech` 是无面板兜底。两套都要求「同一进程只初始化一次」的引擎语义，
 * 放在页面里会被重建/重复 init 打穿，因此收成平台层单例，各入口共用。
 *
 * 【首选 TextReader，失败降级 textToSpeech】
 *   · TextReader 需要 `SystemCapability.AI.Component.TextReader`（phone/tablet 5.0.0、
 *     2in1 5.0.1 起），且 `init` 要求已声明的 `KEEP_BACKGROUND_RUNNING`；
 *   · 能力不存在 / init 失败 / start 失败 ⇒ 退回 textToSpeech（无面板、仅播报）。
 *   · 默认 `online: 1` 离线合成（文本不出设备）；「在线」音色用 `online: 0` 在线合成，
 *     初始化失败时自动回退离线，不阻断朗读。
 *
 * 【音色】
 *   · female：系统默认「小艺」女声（TextReader tone=0 / interaction-broadcast；Core TTS 13 聆小珊）；
 *   · moss / male：系统离线男声（Core TTS 21 凌飞哲，首次切换时下载语音包）；
 *     TextReader 官方文档 person 仅支持 { tone: 0, style: 'interaction-broadcast' }（0=女声），
 *     因此 MOSS 男声走 Core TTS，不再把非法 tone=21 传给 TextReader。
 *   · online：官方 TextReader.online 仅支持 1（离线，0 在线暂不支持），Core TTS 亦仅支持离线；
 *     保留历史音色名，实际按系统默认离线女声播报。
 *   TextReader 进程内单例，切换音色必须先 stop + release 再以新参数 init。
 *
 * 【边界】文本由调用方负责（Web 侧已剥掉 Markdown 标记）；本模块只做长度保护：
 * textToSpeech 单次上限 10,000 字符，超长截断；TextReader 走单篇正文。
 */

import { TextReader, ReadStateCode } from '@kit.SpeechKit';
import { textToSpeech } from '@kit.CoreSpeechKit';
import { audio } from '@kit.AudioKit';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/readaloud';
/** textToSpeech.speak 的硬上限（文档：不超过 10,000 字符） */
const TTS_MAX_CHARS: number = 9800;
const FEMALE_PERSON: number = 13;
const MALE_PERSON: number = 21;
/** TextReader 官方仅支持 tone=0（女声）与 interaction-broadcast 播音风格。 */
const READER_TONE: number = 0;
const READER_STYLE: string = 'interaction-broadcast';
const VOICE_DOWNLOAD_TIMEOUT_MS: number = 90000;

/** 朗读控制器（进程内单例；由页面的桥持有） */
export class ReadAloud {
  private static shared: ReadAloud | undefined = undefined;

  /**
   * 取得进程内唯一实例。
   *
   * 【为什么不能各页面 new】Speech Kit 的 TextReader 是进程级单例：第二个实例再调
   * TextReader.init 会直接报 TextReader has already initialized，旧实现把这当成
   * 初始化失败而退回离线 textToSpeech，结果伴随悬浮条等新入口听到的是机械播报音。
   */
  static sharedInstance(): ReadAloud {
    if (ReadAloud.shared === undefined) {
      ReadAloud.shared = new ReadAloud();
    }
    return ReadAloud.shared;
  }

  private textReaderReady: boolean = false;
  private textReaderInit: Promise<boolean> | null = null;
  private ttsEngine: textToSpeech.TextToSpeechEngine | null = null;
  /** P2-2 实验性全双工：Core TTS onData PCM → AudioRenderer(VOICE_COMMUNICATION)，配合 VOICE_COMMUNICATION 采集启用系统 3A。 */
  private fullDuplex: boolean = false;
  private duplexEngine: textToSpeech.TextToSpeechEngine | null = null;
  private duplexRenderer: audio.AudioRenderer | null = null;
  private duplexRendererRunning: boolean = false;
  /** 正在进行的 AudioRenderer.stop Promise：下一次 start 前先等它结束，避免旧 stop 掐断新播报。 */
  private duplexStopPromise: Promise<void> | null = null;
  private duplexRequestId: string = '';
  private duplexQueue: Uint8Array[] = [];
  private duplexPending: Map<number, Uint8Array> = new Map();
  private duplexNextSeq: number = 0;
  private duplexReceivedBytes: number = 0;
  private duplexPlayedBytes: number = 0;
  private duplexTtsComplete: boolean = false;
  private duplexFinishScheduled: boolean = false;
  /** 最近一次 Core TTS speak 的发起时间，用于在回调里记录实际播报时长。 */
  private ttsStartedAt: number = 0;
  private requestSeq: number = 0;
  /** 当前正在朗读的文章/请求 ID；用于过滤停止或上一轮朗读的迟到状态事件。 */
  private currentRequestId: string = '';
  /** 当前请求是否已经收到 PLAYING（TextReader 启动前的 NOT_IN_READ_LIST 不能当作播报结束）。 */
  private readerPlayingId: string = '';
  /** 正在进行的 TextReader.stop Promise：新一次 start 必须等它完成，避免旧 stop 把新播报掐断。 */
  private readerStopPromise: Promise<void> | null = null;
  /** 当前音色：female（默认女声）/ moss（MOSS 档，系统离线男声）/ male（旧别名）/ online（在线小艺） */
  private voice: string = 'female';
  /** 播报自然结束回调（连续对话据此自动重新开始收音）；只保留一个消费者。 */
  private finishHook: (() => void) | undefined = undefined;
  private readerListenerAttached: boolean = false;

  /** 当前音色（供界面显示/确认）。 */
  getVoice(): string {
    return this.voice;
  }

  /** 设置播报结束回调（传 undefined 清除）。 */
  setFinishHook(hook: (() => void) | undefined): void {
    this.finishHook = hook;
  }

  /**
   * P2-2 实验性全双工开关（默认关闭，仅 MOSS 伴随开启）。
   * 开启后走 Core TTS onData PCM + AudioRenderer(STREAM_USAGE_VOICE_COMMUNICATION)；
   * 官方 SDK 说明：采集 SOURCE_TYPE_VOICE_COMMUNICATION 且同用 VOICE_COMMUNICATION
   * 播放流时系统才启用 3A（AEC/NS/AGC）。关闭时保持 TextReader / 内置 Core TTS 播放。
   */
  setFullDuplex(enabled: boolean): void {
    if (this.fullDuplex === enabled) {
      return;
    }
    this.stop();
    this.fullDuplex = enabled;
    this.releaseDuplexEngines();
    hilog.info(DOMAIN, TAG, '全双工 PCM 输出 %{public}s', enabled ? '开启' : '关闭');
  }

  isFullDuplex(): boolean {
    return this.fullDuplex;
  }

  private notifyFinished(): void {
    const hook: (() => void) | undefined = this.finishHook;
    if (hook === undefined) {
      return;
    }
    try {
      hook();
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '播报结束回调异常：%{public}s',
        (e as BusinessError).message === undefined ? String(e) : (e as BusinessError).message);
    }
  }

  private attachReaderStateListener(): void {
    if (this.readerListenerAttached) {
      return;
    }
    this.readerListenerAttached = true;
    try {
      TextReader.on('stateChange', (state: TextReader.ReadState): void => {
        if (state.id.length > 0 && state.id === this.currentRequestId) {
          hilog.info(DOMAIN, TAG, 'TextReader state=%{public}d last=%{public}s',
            state.state, String(state.isLastArticle));
        }
        if (state.id.length === 0 || state.id !== this.currentRequestId) {
          return;
        }
        if (state.state === ReadStateCode.PLAYING) {
          this.readerPlayingId = state.id;
          return;
        }
        const completed: boolean = state.state === ReadStateCode.COMPLETED;
        const leftListAfterPlaying: boolean = state.state === ReadStateCode.NOT_IN_READ_LIST &&
          this.readerPlayingId === state.id;
        if (completed || leftListAfterPlaying) {
          this.currentRequestId = '';
          this.readerPlayingId = '';
          this.notifyFinished();
        }
      });
    } catch (e) {
      this.readerListenerAttached = false;
      hilog.warn(DOMAIN, TAG, '注册 TextReader 状态监听失败：%{public}s',
        (e as BusinessError).message === undefined ? String(e) : (e as BusinessError).message);
    }
  }

  /**
   * 切换音色。
   *
   * @returns true 表示已切换；false 表示未知音色或男声音色包下载失败（保留原音色）。
   */
  async setVoice(voice: string): Promise<boolean> {
    const next: string = voice === 'male' || voice === 'online' || voice === 'moss'
      ? voice : (voice === 'female' ? 'female' : '');
    if (next.length === 0) {
      return false;
    }
    if (next === this.voice) {
      return true;
    }
    if (next === 'male' || next === 'moss') {
      const ready: boolean = await this.ensureVoicePack(MALE_PERSON, READER_STYLE);
      if (!ready) {
        return false;
      }
    }
    this.voice = next;
    await this.resetEngines();
    hilog.info(DOMAIN, TAG, '朗读音色已切换为 %{public}s', this.voice);
    return true;
  }

  /**
   * 开始朗读一段纯文本。
   *
   * @param context UIAbility 上下文（TextReader.init 与 textToSpeech 都需要）
   * @param text 已剥掉 Markdown 标记的正文
   * @param hideMinibar 是否隐藏系统 TextReader 的悬浮播放控制条（语音伴随需要独占音频且不弹出播放按钮）
   * @returns `started` / `fallback` / `empty` / `unavailable`
   */
  start(context: common.UIAbilityContext, text: string, hideMinibar: boolean = false): string {
    const clean: string = text.trim();
    if (clean.length === 0) {
      return 'empty';
    }
    this.stop();
    this.requestSeq++;
    const requestId: string = 'dshmread' + Date.now().toString() + 'r' + this.requestSeq.toString();
    this.currentRequestId = requestId;
    this.readerPlayingId = '';
    if (this.fullDuplex) {
      hilog.info(DOMAIN, TAG, '朗读走全双工 PCM 输出（音色=%{public}s len=%{public}d）',
        this.voice, clean.length);
      this.startPcmTts(clean, requestId);
      return 'fallback';
    }
    if (this.isMaleVoice()) {
      /* TextReader 官方仅支持 tone=0 女声；MOSS/男声走 Core TTS 21 凌飞哲 PCM 流播放。 */
      hilog.info(DOMAIN, TAG, '朗读走 Core TTS 男声 PCM 输出（音色=%{public}s hideMinibar=%{public}s len=%{public}d）',
        this.voice, String(hideMinibar), clean.length);
      this.startFallback(clean, requestId);
      return 'fallback';
    }
    if (this.textReaderAvailable()) {
      hilog.info(DOMAIN, TAG, '朗读走系统 TextReader（音色=%{public}s hideMinibar=%{public}s len=%{public}d）',
        this.voice, String(hideMinibar), clean.length);
      this.startTextReader(context, clean, requestId, hideMinibar);
      return 'started';
    }
    hilog.warn(DOMAIN, TAG, '本机无 TextReader 能力，回退离线 TTS（音色=%{public}s len=%{public}d）',
      this.voice, clean.length);
    this.startFallback(clean, requestId);
    return 'fallback';
  }

  /** 停止当前朗读（TextReader.stop / TTS.stop 都是幂等的） */
  stop(): void {
    // 先作废当前请求，避免 stop 自身产生的 NOT_IN_READ_LIST/COMPLETED 被当成自然播报结束。
    this.currentRequestId = '';
    this.readerPlayingId = '';
    if (this.textReaderReady) {
      try {
        /* 保存 stop Promise，下一次 startTextReader 会等它完成后再 start；
         * 否则旧请求的异步 stop 可能晚于新 start 执行，把新播报在开头就掐断。 */
        const stopTask: Promise<void> = TextReader.stop().catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, 'TextReader.stop 拒绝 code=%{public}d', e.code);
        });
        this.readerStopPromise = stopTask;
        stopTask.finally((): void => {
          if (this.readerStopPromise === stopTask) {
            this.readerStopPromise = null;
          }
        }).catch((): void => {});
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TextReader.stop 不适用：%{public}s', (err as BusinessError).message);
      }
    }
    const wasActive: boolean = this.ttsStartedAt > 0;
    this.stopDuplexPlayback();
    if (wasActive) {
      const engine: textToSpeech.TextToSpeechEngine | null = this.ttsEngine;
      if (engine !== null) {
        try {
          engine.stop();
        } catch (err) {
          hilog.debug(DOMAIN, TAG, 'TTS.stop 不适用：%{public}s', (err as BusinessError).message);
        }
      }
      const duplex: textToSpeech.TextToSpeechEngine | null = this.duplexEngine;
      if (duplex !== null) {
        try {
          duplex.stop();
        } catch (err) {
          hilog.debug(DOMAIN, TAG, '双工 TTS.stop 不适用：%{public}s', (err as BusinessError).message);
        }
      }
    }
  }

  /** 页面销毁/Ability 退出时释放引擎资源（幂等） */
  release(): void {
    this.stop();
    if (this.textReaderReady) {
      try {
        TextReader.release().catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, 'TextReader.release 拒绝 code=%{public}d', e.code);
        });
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TextReader.release 不适用：%{public}s', (err as BusinessError).message);
      }
      this.textReaderReady = false;
    }
    this.textReaderInit = null;
    const engine: textToSpeech.TextToSpeechEngine | null = this.ttsEngine;
    if (engine !== null) {
      try {
        engine.shutdown();
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TTS.shutdown 不适用：%{public}s', (err as BusinessError).message);
      }
      this.ttsEngine = null;
    }
    this.releaseDuplexEngines();
  }

  /**
   * 进入耳机语音模式前释放 TextReader/TTS 占用（2026-12-23）。
   * 等待 TextReader.release 完成，确保其内部 AVSession 已销毁；否则随后的
   * createAVSession 会报 session is existed（P0 实测 code=1010600011）。
   */
  async releaseForVoice(): Promise<void> {
    this.stop();
    if (this.textReaderInit !== null) {
      try {
        await this.textReaderInit;
      } catch (_e) { /* ignore */ }
    }
    if (this.textReaderReady) {
      try {
        await TextReader.release();
      } catch (e) {
        const err = e as BusinessError;
        hilog.debug(DOMAIN, TAG, 'TextReader.release 失败（耳机模式继续）：%{public}s',
          err.message === undefined ? String(e) : err.message);
      }
    }
    this.textReaderReady = false;
    this.textReaderInit = null;
    const engine: textToSpeech.TextToSpeechEngine | null = this.ttsEngine;
    this.ttsEngine = null;
    if (engine !== null) {
      try {
        engine.shutdown();
      } catch (_e) { /* ignore */ }
    }
    this.releaseDuplexEngines();
  }

  /** 设备是否有 TextReader 系统能力（按 syscap 判定，不猜型号） */
  private textReaderAvailable(): boolean {
    try {
      return canIUse('SystemCapability.AI.Component.TextReader');
    } catch (err) {
      return false;
    }
  }

  /** 切换音色前先停播并释放旧引擎；下次 start 按新音色重新初始化。 */
  private async resetEngines(): Promise<void> {
    this.stop();
    if (this.textReaderInit !== null) {
      try {
        await this.textReaderInit;
      } catch (_e) { /* ignore */ }
    }
    if (this.textReaderReady) {
      try {
        await TextReader.release();
      } catch (e) {
        const err = e as BusinessError;
        hilog.debug(DOMAIN, TAG, 'TextReader.release 失败：%{public}s',
          err.message === undefined ? String(e) : err.message);
      }
    }
    this.textReaderReady = false;
    this.textReaderInit = null;
    const engine: textToSpeech.TextToSpeechEngine | null = this.ttsEngine;
    this.ttsEngine = null;
    if (engine !== null) {
      try {
        engine.shutdown();
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TTS.shutdown 失败：%{public}s', (err as BusinessError).message);
      }
    }
    this.releaseDuplexEngines();
  }

  private isMaleVoice(): boolean {
    return this.voice === 'male' || this.voice === 'moss';
  }

  /**
   * 构造 TextReader 初始化参数。
   * 官方文档（TextReader.Person）：tone 仅支持 0（女声）；style 仅支持 interaction-broadcast；
   * ReaderParam.online 仅支持 1（离线，0 在线暂不支持）。传非法值会 401 并导致整段降级。
   */
  private readerParams(): TextReader.ReaderParam {
    const person: TextReader.Person = {
      tone: READER_TONE,
      style: READER_STYLE
    };
    const params: TextReader.ReaderParam = {
      isVoiceBrandVisible: false,
      online: 1,
      keepBackgroundRunning: true,
      /* Minibar 就是播报时叠在网页/应用上的系统播放控制条；必须关闭整个能力，
       * 仅靠 StartParams.isMinibarHidden 实测长文本播报中途仍会 Attach。 */
      isMinibarNeeded: false,
      person: person
    };
    return params;
  }

  /** 首次用到时才 init；并发调用共享同一个 Promise */
  private ensureTextReader(context: common.UIAbilityContext): Promise<boolean> {
    if (this.textReaderReady) {
      return Promise.resolve(true);
    }
    if (this.textReaderInit !== null) {
      return this.textReaderInit;
    }
    this.textReaderInit = this.tryInitTextReader(context, this.readerParams())
      .then((ok: boolean): boolean => {
        if (ok) {
          this.textReaderReady = true;
        } else {
          this.textReaderInit = null;
        }
        return ok;
      });
    return this.textReaderInit;
  }

  /** 尝试 init；失败时降级 Core TTS。 */
  private async tryInitTextReader(context: common.UIAbilityContext,
    params: TextReader.ReaderParam): Promise<boolean> {
    try {
      await TextReader.init(context, params);
      this.attachReaderStateListener();
      hilog.info(DOMAIN, TAG, 'TextReader 已初始化 voice=%{public}s online=%{public}d tone=%{public}d',
        this.voice, params.online, params.person === undefined ? -1 : params.person.tone);
      return true;
    } catch (e) {
      const err = e as BusinessError;
      const message: string = err.message === undefined ? String(e) : err.message;
      /*
       * 其它入口（如主 WebApp 的朗读按钮）可能已在本进程初始化过 TextReader。
       * 这是可复用的成功态，不能降级成离线机械音；直接标记 ready 走系统朗读。
       */
      if (message.toLowerCase().indexOf('already initialized') >= 0) {
        this.textReaderReady = true;
        this.attachReaderStateListener();
        hilog.info(DOMAIN, TAG, 'TextReader 已由进程内其它入口初始化，复用系统朗读');
        return true;
      }
      hilog.warn(DOMAIN, TAG, 'TextReader.init 失败，降级 textToSpeech：%{public}s', message);
      return false;
    }
  }

  private startTextReader(context: common.UIAbilityContext, text: string, requestId: string,
    hideMinibar: boolean): void {
    this.ensureTextReader(context).then((ready: boolean): void => {
      if (requestId !== this.currentRequestId) {
        return;
      }
      if (!ready) {
        this.startFallback(text, requestId);
        return;
      }
      const launch = (): void => {
        if (requestId !== this.currentRequestId) {
          return;
        }
        if (hideMinibar) {
          try {
            TextReader.hideMinibar();
          } catch (_e) { /* minibar 未显示或系统版本不支持时忽略 */ }
        }
        const title: TextReader.TextInfo = { text: 'DSHM 回答', isClickable: false };
        const info: TextReader.ReadInfo = {
          id: requestId,
          title: title,
          bodyInfo: text
        };
        const list: TextReader.ReadInfo[] = [info];
        const params: TextReader.StartParams = { startPercent: 0, isMinibarHidden: hideMinibar };
        try {
          TextReader.start(list, requestId, params).catch((e: BusinessError): void => {
            if (requestId !== this.currentRequestId) {
              return;
            }
            hilog.warn(DOMAIN, TAG, 'TextReader.start 失败，降级 textToSpeech：%{public}s', e.message);
            this.startFallback(text, requestId);
          });
        } catch (err) {
          if (requestId !== this.currentRequestId) {
            return;
          }
          hilog.warn(DOMAIN, TAG, 'TextReader.start 同步失败，降级 textToSpeech：%{public}s',
            (err as BusinessError).message);
          this.startFallback(text, requestId);
        }
      };
      /* 等上一次 TextReader.stop 落定再 start，消除 stop/start 竞态导致的“只播一个字”。 */
      const pendingStop: Promise<void> | null = this.readerStopPromise;
      if (pendingStop !== null) {
        pendingStop.then(launch).catch(launch);
      } else {
        launch();
      }
    });
  }

  /** 清理全双工 PCM 输出状态（不释放引擎，便于复用）。 */
  private stopDuplexPlayback(): void {
    this.duplexRequestId = '';
    this.duplexTtsComplete = false;
    this.duplexFinishScheduled = false;
    this.duplexQueue = [];
    this.duplexPending.clear();
    this.duplexNextSeq = 0;
    this.duplexReceivedBytes = 0;
    this.duplexPlayedBytes = 0;
    this.ttsStartedAt = 0;
    if (this.duplexRendererRunning && this.duplexRenderer !== null) {
      this.duplexRendererRunning = false;
      try {
        const stopTask: Promise<void> = this.duplexRenderer.stop().catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, '双工 AudioRenderer.stop 拒绝 code=%{public}d', e.code);
        });
        this.duplexStopPromise = stopTask;
        stopTask.finally((): void => {
          if (this.duplexStopPromise === stopTask) {
            this.duplexStopPromise = null;
          }
        }).catch((): void => {});
      } catch (err) {
        hilog.debug(DOMAIN, TAG, '双工 AudioRenderer.stop 异常：%{public}s', (err as BusinessError).message);
      }
    }
  }

  private releaseDuplexEngines(): void {
    this.stopDuplexPlayback();
    const engine: textToSpeech.TextToSpeechEngine | null = this.duplexEngine;
    this.duplexEngine = null;
    if (engine !== null) {
      try {
        engine.shutdown();
      } catch (_e) { /* ignore */ }
    }
    const renderer: audio.AudioRenderer | null = this.duplexRenderer;
    this.duplexRenderer = null;
    this.duplexRendererRunning = false;
    this.duplexStopPromise = null;
    if (renderer !== null) {
      try {
        renderer.release().catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, '双工 AudioRenderer.release 拒绝 code=%{public}d', e.code);
        });
      } catch (_e) { /* ignore */ }
    }
  }

  private async ensureDuplexEngine(): Promise<textToSpeech.TextToSpeechEngine> {
    if (this.duplexEngine !== null) {
      return this.duplexEngine;
    }
    const person: number = this.isMaleVoice() ? MALE_PERSON : FEMALE_PERSON;
    const extraParam: Record<string, Object> = {
      'style': READER_STYLE,
      'locate': 'CN',
      'isBackStage': true
    };
    const params: textToSpeech.CreateEngineParams = {
      language: 'zh-CN',
      person: person,
      online: 1,
      extraParams: extraParam
    };
    const engine: textToSpeech.TextToSpeechEngine = await textToSpeech.createEngine(params);
    engine.setListener({
      onStart: (rid: string, response: textToSpeech.StartResponse): void => {
        hilog.info(DOMAIN, TAG, '双工 TTS onStart rid=%{public}s rate=%{public}d ch=%{public}d',
          rid, response.sampleRate, response.audioChannel);
      },
      onComplete: (rid: string, _response: textToSpeech.CompleteResponse): void => {
        if (rid !== this.duplexRequestId) {
          return;
        }
        const elapsed: number = this.ttsStartedAt > 0 ? Date.now() - this.ttsStartedAt : -1;
        hilog.info(DOMAIN, TAG, '双工 TTS onComplete rid=%{public}s elapsedMs=%{public}d received=%{public}d',
          rid, elapsed, this.duplexReceivedBytes);
        this.duplexTtsComplete = true;
        this.drainDuplexSequences();
        this.maybeFinishDuplex();
      },
      onStop: (rid: string, _response: textToSpeech.StopResponse): void => {
        hilog.info(DOMAIN, TAG, '双工 TTS onStop rid=%{public}s', rid);
      },
      onError: (rid: string, errorCode: number, errorMessage: string): void => {
        hilog.warn(DOMAIN, TAG, '双工 TTS 错误 rid=%{public}s code=%{public}d：%{public}s',
          rid, errorCode, errorMessage);
        if (rid === this.currentRequestId) {
          this.currentRequestId = '';
          this.stopDuplexPlayback();
          this.notifyFinished();
        }
      },
      onData: (rid: string, data: ArrayBuffer, response: textToSpeech.SynthesisResponse): void => {
        if (rid !== this.duplexRequestId) {
          return;
        }
        const copy: Uint8Array = new Uint8Array(data.byteLength);
        copy.set(new Uint8Array(data));
        this.duplexPending.set(response.sequence, copy);
        this.duplexReceivedBytes += copy.length;
        this.drainDuplexSequences();
      }
    });
    this.duplexEngine = engine;
    return engine;
  }

  private async ensureDuplexRenderer(): Promise<audio.AudioRenderer> {
    if (this.duplexRenderer !== null) {
      return this.duplexRenderer;
    }
    const streamInfo: audio.AudioStreamInfo = {
      samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
      channels: audio.AudioChannel.CHANNEL_1,
      sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
      encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
    };
    const usage: audio.StreamUsage = this.fullDuplex
      ? audio.StreamUsage.STREAM_USAGE_VOICE_COMMUNICATION
      : audio.StreamUsage.STREAM_USAGE_VOICE_ASSISTANT;
    const rendererInfo: audio.AudioRendererInfo = {
      usage: usage,
      rendererFlags: 0
    };
    const options: audio.AudioRendererOptions = {
      streamInfo: streamInfo,
      rendererInfo: rendererInfo
    };
    const renderer: audio.AudioRenderer = await audio.createAudioRenderer(options);
    renderer.on('writeData', (data: ArrayBuffer): audio.AudioDataCallbackResult => this.writeDuplexData(data));
    this.duplexRenderer = renderer;
    this.duplexRendererRunning = false;
    hilog.info(DOMAIN, TAG, 'PCM AudioRenderer 已创建 fullDuplex=%{public}s rate=16000', String(this.fullDuplex));
    return renderer;
  }

  private drainDuplexSequences(): void {
    while (this.duplexPending.has(this.duplexNextSeq)) {
      const chunk: Uint8Array | undefined = this.duplexPending.get(this.duplexNextSeq);
      if (chunk === undefined) {
        break;
      }
      this.duplexPending.delete(this.duplexNextSeq);
      this.duplexQueue.push(chunk);
      this.duplexNextSeq++;
    }
  }

  private writeDuplexData(buffer: ArrayBuffer): audio.AudioDataCallbackResult {
    const out: Uint8Array = new Uint8Array(buffer);
    let offset: number = 0;
    while (offset < out.length && this.duplexQueue.length > 0) {
      const head: Uint8Array | undefined = this.duplexQueue[0];
      if (head === undefined) {
        break;
      }
      const take: number = Math.min(head.length, out.length - offset);
      out.set(head.subarray(0, take), offset);
      offset += take;
      this.duplexPlayedBytes += take;
      if (take >= head.length) {
        this.duplexQueue.shift();
      } else {
        this.duplexQueue[0] = head.slice(take);
      }
    }
    if (offset < out.length) {
      out.fill(0, offset);
    }
    this.maybeFinishDuplex();
    return audio.AudioDataCallbackResult.VALID;
  }

  private maybeFinishDuplex(): void {
    if (!this.duplexTtsComplete || this.duplexFinishScheduled || this.duplexRequestId.length === 0) {
      return;
    }
    if (this.duplexQueue.length > 0 || this.duplexPlayedBytes < this.duplexReceivedBytes) {
      return;
    }
    this.duplexFinishScheduled = true;
    const requestId: string = this.duplexRequestId;
    setTimeout((): void => {
      if (requestId !== this.currentRequestId) {
        return;
      }
      hilog.info(DOMAIN, TAG, '双工 PCM 播放完成 rid=%{public}s bytes=%{public}d',
        requestId, this.duplexPlayedBytes);
      this.currentRequestId = '';
      this.stopDuplexPlayback();
      this.notifyFinished();
    }, 120);
  }

  private async startPcmTts(text: string, requestId: string): Promise<void> {
    const clipped: string = text.length > TTS_MAX_CHARS ? text.substring(0, TTS_MAX_CHARS) : text;
    try {
      const renderer: audio.AudioRenderer = await this.ensureDuplexRenderer();
      if (requestId !== this.currentRequestId) {
        return;
      }
      const engine: textToSpeech.TextToSpeechEngine = await this.ensureDuplexEngine();
      if (requestId !== this.currentRequestId) {
        return;
      }
      this.duplexRequestId = requestId;
      this.duplexTtsComplete = false;
      this.duplexFinishScheduled = false;
      this.duplexQueue = [];
      this.duplexPending.clear();
      this.duplexNextSeq = 0;
      this.duplexReceivedBytes = 0;
      this.duplexPlayedBytes = 0;
      const pendingStop: Promise<void> | null = this.duplexStopPromise;
      if (pendingStop !== null) {
        try {
          await pendingStop;
        } catch (_e) { /* ignore */ }
      }
      if (requestId !== this.currentRequestId) {
        return;
      }
      if (!this.duplexRendererRunning) {
        await renderer.start();
        this.duplexRendererRunning = true;
      }
      if (requestId !== this.currentRequestId) {
        return;
      }
      const speakExtra: Record<string, Object> = {
        'queueMode': 0,
        'speed': 1,
        'volume': 2,
        'pitch': 1,
        'languageContext': 'zh-CN',
        'audioType': 'pcm',
        'soundChannel': 1,
        'playType': 0
      };
      const speakParams: textToSpeech.SpeakParams = { requestId: requestId, extraParams: speakExtra };
      this.ttsStartedAt = Date.now();
      engine.speak(clipped, speakParams);
      hilog.info(DOMAIN, TAG, '双工 TTS speak rid=%{public}s 文本长度=%{public}d', requestId, clipped.length);
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'PCM TTS 启动失败，降级内置 TTS：%{public}s',
        err.message === undefined ? String(e) : err.message);
      if (requestId === this.currentRequestId) {
        this.startLegacyFallback(clipped, requestId);
      }
    }
  }

  /**
   * Core TTS 统一走 PCM 流：onComplete 只代表合成完成（实测 120 字约 0.8s 回调，但音频仍在播），
   * 直接当播报结束会触发自动续听并 stop 引擎，造成只吐几个字。这里由 AudioRenderer 播放字节
   * 进度判断真正播完；普通模式用 VOICE_ASSISTANT，全双工用 VOICE_COMMUNICATION 启用 3A。
   */
  private startFallback(text: string, requestId: string): void {
    const clipped: string = text.length > TTS_MAX_CHARS ? text.substring(0, TTS_MAX_CHARS) : text;
    this.startPcmTts(clipped, requestId);
  }

  /** 最后兜底：Core Speech Kit 内置播放（仅 PCM 管线启动失败时用）。 */
  private startLegacyFallback(text: string, requestId: string): void {

    const clipped: string = text.length > TTS_MAX_CHARS ? text.substring(0, TTS_MAX_CHARS) : text;
    if (this.ttsEngine !== null) {
      this.speakWithEngine(this.ttsEngine, clipped, requestId);
      return;
    }
    const person: number = this.isMaleVoice() ? MALE_PERSON : FEMALE_PERSON;
    const extraParam: Record<string, Object> = {
      'style': READER_STYLE,
      'locate': 'CN',
      'isBackStage': true
    };
    const params: textToSpeech.CreateEngineParams = {
      language: 'zh-CN',
      person: person,
      online: 1,
      extraParams: extraParam
    };
    hilog.info(DOMAIN, TAG, '创建 Core TTS 引擎 person=%{public}d 文本长度=%{public}d', person, clipped.length);
    try {
      textToSpeech.createEngine(params).then((engine: textToSpeech.TextToSpeechEngine): void => {
        this.ttsEngine = engine;
        engine.setListener({
          onStart: (rid: string, _response: textToSpeech.StartResponse): void => {
            hilog.info(DOMAIN, TAG, 'TTS onStart requestId=%{public}s', rid);
          },
          onComplete: (rid: string, _response: textToSpeech.CompleteResponse): void => {
            const elapsed: number = this.ttsStartedAt > 0 ? Date.now() - this.ttsStartedAt : -1;
            hilog.info(DOMAIN, TAG, 'TTS onComplete requestId=%{public}s elapsedMs=%{public}d', rid, elapsed);
            if (rid !== this.currentRequestId) {
              return;
            }
            this.currentRequestId = '';
            this.ttsStartedAt = 0;
            this.notifyFinished();
          },
          onStop: (rid: string, _response: textToSpeech.StopResponse): void => {
            hilog.info(DOMAIN, TAG, 'TTS onStop requestId=%{public}s', rid);
          },
          onError: (rid: string, errorCode: number, errorMessage: string): void => {
            hilog.warn(DOMAIN, TAG, 'TTS 错误 requestId=%{public}s code=%{public}d：%{public}s',
              rid, errorCode, errorMessage);
            if (rid !== this.currentRequestId) {
              return;
            }
            this.currentRequestId = '';
            this.ttsStartedAt = 0;
            this.notifyFinished();
          }
        });
        if (requestId === this.currentRequestId) {
          this.speakWithEngine(engine, clipped, requestId);
        }
      }).catch((e: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, 'TTS 引擎创建失败 code=%{public}d：%{public}s', e.code, e.message);
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'TTS 引擎创建同步失败：%{public}s', (err as BusinessError).message);
    }
  }

  private speakWithEngine(engine: textToSpeech.TextToSpeechEngine, text: string, requestId: string): void {
    try {
      const speakExtra: Record<string, Object> = { 'isBackStage': true };
      const params: textToSpeech.SpeakParams = { requestId: requestId, extraParams: speakExtra };
      this.ttsStartedAt = Date.now();
      engine.speak(text, params);
      hilog.info(DOMAIN, TAG, 'TTS speak requestId=%{public}s 文本长度=%{public}d', requestId, text.length);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'TTS.speak 失败：%{public}s', (err as BusinessError).message);
    }
  }

  /** 确保指定音色已安装；未安装则调用系统 downloadVoice 并等待完成。 */
  private async ensureVoicePack(person: number, styleHint: string): Promise<boolean> {
    let voices: textToSpeech.VoiceInfo[] = [];
    try {
      const query: textToSpeech.VoiceQuery = {
        requestId: 'dshm-voice-list-' + Date.now().toString(),
        online: 1
      };
      voices = await textToSpeech.listVoices(query);
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '查询音色列表失败：%{public}s',
        err.message === undefined ? String(e) : err.message);
      return false;
    }
    let target: textToSpeech.VoiceInfo | undefined = undefined;
    for (const voice of voices) {
      const language: string = voice.language === undefined ? '' : voice.language.toLowerCase();
      if (voice.person === person && language.indexOf('zh') === 0) {
        target = voice;
        break;
      }
    }
    if (target !== undefined && target.status === 'INSTALLED') {
      return true;
    }
    const language: string = target !== undefined ? target.language : 'zh_CN';
    const style: string = target !== undefined && target.style !== undefined && target.style.length > 0
      ? target.style : styleHint;
    hilog.info(DOMAIN, TAG, '下载音色包 person=%{public}d language=%{public}s style=%{public}s',
      person, language, style);
    const ok: boolean = await this.downloadVoicePack(language, person, style);
    hilog.info(DOMAIN, TAG, '音色包下载结果 person=%{public}d ok=%{public}s', person, String(ok));
    return ok;
  }

  private downloadVoicePack(language: string, person: number, style: string): Promise<boolean> {
    return new Promise<boolean>((resolve: (value: boolean) => void): void => {
      let settled: boolean = false;
      let timer: number = -1;
      const finish = (ok: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer >= 0) {
          clearTimeout(timer);
          timer = -1;
        }
        resolve(ok);
      };
      timer = setTimeout((): void => {
        hilog.warn(DOMAIN, TAG, '音色包下载超时 person=%{public}d', person);
        finish(false);
      }, VOICE_DOWNLOAD_TIMEOUT_MS);
      const downloadParams: textToSpeech.VoiceDownload = {
        requestId: 'dshm-voice-download-' + Date.now().toString(),
        language: language,
        person: person,
        style: style
      };
      try {
        textToSpeech.downloadVoice(downloadParams,
          (err: BusinessError, response: textToSpeech.DownloadResponse): void => {
            if (err) {
              /* 1002300010 = 该音色已经下载过，按成功处理。 */
              if (err.code === 1002300010) {
                finish(true);
                return;
              }
              hilog.warn(DOMAIN, TAG, 'downloadVoice 调用失败 code=%{public}d：%{public}s', err.code, err.message);
              finish(false);
              return;
            }
            if (response === undefined || response === null) {
              finish(false);
              return;
            }
            try {
              response.on('complete', (_voice: textToSpeech.VoiceInfo): void => {
                finish(true);
              });
              response.on('error', (error: BusinessError): void => {
                hilog.warn(DOMAIN, TAG, '音色包下载错误 code=%{public}d：%{public}s', error.code, error.message);
                finish(false);
              });
              response.on('cancel', (_message: string): void => {
                finish(false);
              });
            } catch (e) {
              hilog.warn(DOMAIN, TAG, '监听音色包下载事件失败：%{public}s',
                (e as BusinessError).message === undefined ? String(e) : (e as BusinessError).message);
              finish(false);
            }
          });
      } catch (e) {
        hilog.warn(DOMAIN, TAG, 'downloadVoice 同步失败：%{public}s',
          (e as BusinessError).message === undefined ? String(e) : (e as BusinessError).message);
        finish(false);
      }
    });
  }
}
