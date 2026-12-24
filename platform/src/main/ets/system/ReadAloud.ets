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
 *   · female：系统默认「小艺」女声（TextReader tone=0；Core TTS 13 聆小珊）；
 *   · male：离线男声（TextReader tone=21；Core TTS 21 凌飞哲，首次切换时下载语音包）；
 *   · online：TextReader 在线合成（online=0，tone=0），网络/服务不可用时回退离线女声。
 *   TextReader 的 person/tone 值来自设备真机日志：默认 tone=0，离线语音列表为
 *   person 13（已装女声）与 person 21（可下载男声）；TextReader 进程内单例，切换
 *   音色必须先 stop + release 再以新参数 init。
 *
 * 【边界】文本由调用方负责（Web 侧已剥掉 Markdown 标记）；本模块只做长度保护：
 * textToSpeech 单次上限 10,000 字符，超长截断；TextReader 走单篇正文。
 */

import { ReadStateCode, TextReader, WindowManager } from '@kit.SpeechKit';
import { window } from '@kit.ArkUI';
import { textToSpeech } from '@kit.CoreSpeechKit';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { t } from './Strings';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/readaloud';
/** textToSpeech.speak 的硬上限（文档：不超过 10,000 字符） */
const TTS_MAX_CHARS: number = 9800;
const FEMALE_PERSON: number = 13;
const MALE_PERSON: number = 21;
const READER_FEMALE_TONE: number = 0;
const READER_MALE_TONE: number = 21;
const READER_STYLE: string = 'interaction-broadcast';
const VOICE_DOWNLOAD_TIMEOUT_MS: number = 90000;

/**
 * 中文兜底音色（SDK 明示：13 = 凌晓珊女声，推荐值；0 也可用）。
 *
 * 【为什么不是"小艺"字面量】Core Speech Kit 的 `VoiceInfo.person` 没有名为"小艺"的
 * 枚举值（zh-CN 只有 13 女声 / 21 男声，男声需下载）。但系统朗读的默认音色就是
 * 小艺同款中文女声，13 是 SDK 的推荐值，因此把它作为"小艺音色"的等价默认。
 */
const XIAOYI_FALLBACK_PERSON: number = FEMALE_PERSON;

/** 音色探测结果缓存：一次启动只查一次，避免每次朗读都走一次 listVoices */
let xiaoyiPersonPromise: Promise<number> | null = null;

/**
 * 解析本机已安装的"小艺"音色编号。
 *
 * 策略（按优先级）：
 *   1. `listVoices` 返回的音色里 description 含「小艺」/「Xiaoyi」且 `status === 'INSTALLED'`
 *      ⇒ 用它的 `person`（设备真有这个音色时尊重设备）；
 *   2. 没有明确命名的小艺音色 ⇒ 用 13（SDK 推荐的中文女声，等价于系统默认朗读音色）。
 *
 * 【为什么不下载 21 男声】`downloadVoice` 会有网络与存储成本，朗读是系统能力，
 * 不该为了一个音色让首次朗读变慢或依赖网络。
 * 【失败安全】任何异常都回落到 13 —— 音色选择绝不能阻断朗读。
 */
function resolveXiaoyiPerson(): Promise<number> {
  if (xiaoyiPersonPromise !== null) {
    return xiaoyiPersonPromise;
  }
  xiaoyiPersonPromise = textToSpeech.listVoices({
    requestId: 'dshmvoices' + Date.now().toString(),
    online: 1
  }).then((voices: Array<textToSpeech.VoiceInfo>): number => {
    for (const voice of voices) {
      const desc: string = voice.description === undefined ? '' : voice.description;
      const installed: boolean = voice.status === 'INSTALLED';
      if (installed && (desc.indexOf('小艺') >= 0 || desc.toLowerCase().indexOf('xiaoyi') >= 0)) {
        hilog.info(DOMAIN, TAG, '已选用小艺音色 person=%{public}d（%{public}s）', voice.person, desc);
        return voice.person;
      }
    }
    hilog.info(DOMAIN, TAG, '本机无显式「小艺」音色，使用 SDK 推荐中文女声 person=%{public}d',
      XIAOYI_FALLBACK_PERSON);
    return XIAOYI_FALLBACK_PERSON;
  }).catch((e: BusinessError): number => {
    hilog.warn(DOMAIN, TAG, '音色探测失败（回退推荐音色）：%{public}s', e.message);
    return XIAOYI_FALLBACK_PERSON;
  });
  return xiaoyiPersonPromise;
}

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
  private requestSeq: number = 0;
  /** 当前音色：female（默认女声）/ male（离线男声）/ online（在线小艺） */
  private voice: string = 'female';
  /** 播报自然结束回调（连续对话据此自动重新开始收音）；只保留一个消费者。 */
  private finishHook: (() => void) | undefined = undefined;
  /** 单消费者结束回调（桌面工作台直建实例使用；`failed` 表示失败结束）。 */
  private notifyEnded: ((failed: boolean) => void) | undefined = undefined;
  /** 本次朗读的标题（TextReader 正文标题；空串走资源串默认值）。 */
  private pendingTitle: string = '';
  private readerListenerAttached: boolean = false;

  /** 当前音色（供界面显示/确认）。 */
  getVoice(): string {
    return this.voice;
  }

  /** 设置播报结束回调（传 undefined 清除）。 */
  setFinishHook(hook: (() => void) | undefined): void {
    this.finishHook = hook;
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

  private notifyEndedHook(failed: boolean): void {
    const hook: ((failed: boolean) => void) | undefined = this.notifyEnded;
    this.notifyEnded = undefined;
    if (hook === undefined) {
      return;
    }
    try {
      hook(failed);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '朗读结束回调异常：%{public}s',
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
        if (state.state === ReadStateCode.COMPLETED || state.state === ReadStateCode.NOT_IN_READ_LIST) {
          this.notifyFinished();
          this.notifyEndedHook(false);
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
    const next: string = voice === 'male' || voice === 'online' ? voice : (voice === 'female' ? 'female' : '');
    if (next.length === 0) {
      return false;
    }
    if (next === this.voice) {
      return true;
    }
    if (next === 'male') {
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
   * 把窗口注册给系统 TextReader（PC/2in1 主窗 stage 就绪后调用一次）。
   * 能力缺席时直接返回，不打断启动链。
   */
  static attachWindow(stage: window.WindowStage): void {
    let available: boolean = false;
    try {
      available = canIUse('SystemCapability.AI.Component.TextReader');
    } catch (_) {
      available = false;
    }
    if (!available) {
      return;
    }
    try {
      WindowManager.setWindowStage(stage);
    } catch (_) {
      hilog.warn(DOMAIN, TAG, 'TextReader 窗口注册失败');
    }
  }

  /**
   * 开始朗读一段纯文本。
   *
   * @param context UIAbility 上下文（TextReader.init 与 textToSpeech 都需要）
   * @param text 已剥掉 Markdown 标记的正文
   * @param onEnded 可选结束回调（失败结束时 `failed=true`）；桌面工作台直建实例使用
   * @param title 可选 TextReader 正文标题；缺省走 `platform_readaloud_title` 资源串
   * @returns `started` / `fallback` / `empty`
   */
  start(context: common.UIAbilityContext, text: string, onEnded?: (failed: boolean) => void,
    title?: string): string {
    const clean: string = text.trim();
    if (clean.length === 0) {
      return 'empty';
    }
    this.stop();
    this.notifyEnded = onEnded;
    this.pendingTitle = title !== undefined ? title : '';
    this.requestSeq++;
    const requestId: string = 'dshm-read-' + Date.now().toString() + '-' + this.requestSeq.toString();
    if (this.textReaderAvailable()) {
      hilog.info(DOMAIN, TAG, '朗读走系统 TextReader（音色=%{public}s）', this.voice);
      this.startTextReader(context, clean, requestId);
      return 'started';
    }
    hilog.warn(DOMAIN, TAG, '本机无 TextReader 能力，回退离线 TTS（音色=%{public}s）', this.voice);
    this.startFallback(clean, requestId);
    return 'fallback';
  }

  /** 停止当前朗读（TextReader.stop / TTS.stop 都是幂等的） */
  stop(): void {
    if (this.textReaderReady) {
      try {
        TextReader.stop().catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, 'TextReader.stop 拒绝 code=%{public}d', e.code);
        });
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TextReader.stop 不适用：%{public}s', (err as BusinessError).message);
      }
    }
    const engine: textToSpeech.TextToSpeechEngine | null = this.ttsEngine;
    if (engine !== null) {
      try {
        engine.stop();
      } catch (err) {
        hilog.debug(DOMAIN, TAG, 'TTS.stop 不适用：%{public}s', (err as BusinessError).message);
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
  }

  /** 按当前音色构造 TextReader 初始化参数；offline=true 表示离线合成。 */
  private readerParams(offline: boolean): TextReader.ReaderParam {
    const person: TextReader.Person = {
      tone: this.voice === 'male' ? READER_MALE_TONE : READER_FEMALE_TONE,
      style: READER_STYLE
    };
    const params: TextReader.ReaderParam = {
      isVoiceBrandVisible: false,
      online: offline ? 1 : 0,
      keepBackgroundRunning: true,
      isMinibarNeeded: true,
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
    const wantOnline: boolean = this.voice === 'online';
    this.textReaderInit = this.tryInitTextReader(context, this.readerParams(!wantOnline), wantOnline)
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

  /** 尝试 init；在线模式初始化失败时自动回退离线 TextReader（在线功能不可用不阻断朗读）。 */
  private async tryInitTextReader(context: common.UIAbilityContext,
    params: TextReader.ReaderParam, allowOfflineFallback: boolean): Promise<boolean> {
    try {
      await TextReader.init(context, params);
      this.attachReaderStateListener();
      hilog.info(DOMAIN, TAG, 'TextReader 已初始化 voice=%{public}s online=%{public}d', this.voice, params.online);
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
      if (allowOfflineFallback) {
        hilog.warn(DOMAIN, TAG, 'TextReader 在线合成初始化失败，回退离线 TextReader：%{public}s', message);
        return await this.tryInitTextReader(context, this.readerParams(true), false);
      }
      hilog.warn(DOMAIN, TAG, 'TextReader.init 失败，降级 textToSpeech：%{public}s', message);
      return false;
    }
  }

  private startTextReader(context: common.UIAbilityContext, text: string, requestId: string): void {
    this.ensureTextReader(context).then((ready: boolean): void => {
      if (!ready) {
        this.startFallback(text, requestId);
        return;
      }
      const titleText: string = this.pendingTitle.length > 0
        ? this.pendingTitle
        : t(context, $r('app.string.platform_readaloud_title'), 'DSHM answer');
      const title: TextReader.TextInfo = { text: titleText, isClickable: false };
      const info: TextReader.ReadInfo = {
        id: requestId,
        title: title,
        bodyInfo: text
      };
      const list: TextReader.ReadInfo[] = [info];
      const params: TextReader.StartParams = { startPercent: 0 };
      try {
        TextReader.start(list, requestId, params).catch((e: BusinessError): void => {
          hilog.warn(DOMAIN, TAG, 'TextReader.start 失败，降级 textToSpeech：%{public}s', e.message);
          this.startFallback(text, requestId);
        });
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'TextReader.start 同步失败，降级 textToSpeech：%{public}s',
          (err as BusinessError).message);
        this.startFallback(text, requestId);
      }
    });
  }

  /** 无面板兜底：Core Speech Kit 直接合成并播报（离线、中文） */
  private startFallback(text: string, requestId: string): void {
    const clipped: string = text.length > TTS_MAX_CHARS ? text.substring(0, TTS_MAX_CHARS) : text;
    if (this.ttsEngine !== null) {
      this.speakWithEngine(this.ttsEngine, clipped, requestId);
      return;
    }
    void this.createFallbackEngine(clipped, requestId);
  }

  /** 兜底引擎创建：女声先探测本机已装的「小艺」音色，男声按 21 号音色包。 */
  private async createFallbackEngine(clipped: string, requestId: string): Promise<void> {
    const person: number = this.voice === 'male' ? MALE_PERSON : await resolveXiaoyiPerson();
    const params: textToSpeech.CreateEngineParams = {
      language: 'zh-CN',
      person: person,
      online: 1
    };
    try {
      const engine: textToSpeech.TextToSpeechEngine = await textToSpeech.createEngine(params);
      this.ttsEngine = engine;
      engine.setListener({
        onStart: (_requestId: string, _response: textToSpeech.StartResponse): void => {
        },
        onComplete: (_requestId: string, _response: textToSpeech.CompleteResponse): void => {
          this.notifyFinished();
          this.notifyEndedHook(false);
        },
        onStop: (_requestId: string, _response: textToSpeech.StopResponse): void => {
        },
        onError: (_requestId: string, errorCode: number, errorMessage: string): void => {
          hilog.warn(DOMAIN, TAG, 'TTS 错误 %{public}d：%{public}s', errorCode, errorMessage);
          this.notifyFinished();
          this.notifyEndedHook(true);
        }
      });
      this.speakWithEngine(engine, clipped, requestId);
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'TTS 引擎创建失败：%{public}s',
        err.message === undefined ? String(e) : err.message);
    }
  }

  private speakWithEngine(engine: textToSpeech.TextToSpeechEngine, text: string, requestId: string): void {
    try {
      const params: textToSpeech.SpeakParams = { requestId: requestId };
      engine.speak(text, params);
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
