/**
 * R55-1：通用设置「语言」行的原生只读目录源（lite 共享数据源优先）。
 *
 * 旧路径 `DesktopLocaleProvider` 会另起一份 1×1 ArkWeb 加载宿主**全量** DSH WebUI
 * （`/?token=`），只为了用 `runJavaScript` 读语言目录；设置常驻 C 已走 lite 后这份
 * 第二份全量页成为纯浪费。这里改为原生 HTTP 读取宿主插件 `dshm-settings-lite`
 * 新增的只读同源路由 `/__dshm/settings-lite/locale`：
 *   · 同源鉴权沿用 webserver 会话 cookie：用 `WebCookieManager.fetchCookie` 读 ArkWeb
 *     共享存储里的会话 cookie 放进请求头（不拼进 URL、不落日志）；
 *   · 只接受 200 + 合法 `LocaleSnapshot` 形 JSON（`parseDesktopLocaleCatalog` 校验），
 *     `Accept-Language` 用系统语言顺序帮助宿主在偏好缺省时推导 active；
 *   · 任何 401/404/网络/解析失败 → 立即停表并通知调用方回退 `DesktopLocaleProvider`
 *     （回退只挂一份，本组件卸载后不再有计时器）；
 *   · 5s 稳定轮询，隐藏 / 卸载停表，单飞请求，组件内无任何 `Web` 节点。
 */
import { http } from '@kit.NetworkKit';
import { webview } from '@kit.ArkWeb';
import { i18n } from '@kit.LocalizationKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { DesktopLocaleCatalog, parseDesktopLocaleCatalog, sameDesktopLocaleCatalog } from './DesktopLocaleCatalog';
import {
  DESKTOP_SETTINGS_LOCALE_ROUTE, desktopSettingsLocaleRouteTarget
} from './DesktopSettingsLite';

const DOMAIN: number = 0xD5D1;
const TAG: string = 'DshLocaleRoute';
/** 与既有 WebUI 探针一致的 5s 目录更新口径。 */
const POLL_MS: number = 5000;
/** 单次原生 HTTP 请求超时（连接 + 读取）；失败即回退，不无限重试。 */
const REQUEST_TIMEOUT_MS: number = 2500;
/** 目录响应体上限（8 条内置语言 + title 远小于 64KB）。 */
const RESPONSE_MAX_BYTES: number = 64 * 1024;
/** 会话 cookie 头长度上限（防止异常超长头）。 */
const MAX_COOKIE_BYTES: number = 8192;
/** 与调用方原 1×1 叠放占位一致。 */
const SOURCE_SIZE: number = 1;

@Component
export struct DesktopLocaleRouteSource {
  /** 同源只读语言目录路由地址（由 `desktopSettingsLocaleRouteUrl` 派生，不含 token/query）。 */
  @Prop @Watch('routeChanged') routeUrl: string = '';
  /** 调用方给的世代号；变化即整轮重启，回调里原样带回。 */
  @Prop @Watch('routeChanged') launchGeneration: number = 0;
  /** 每次拿到**内容有变化**的目录时回调；相同内容（revision 会变）不重复触发。 */
  onCatalog: (catalog: DesktopLocaleCatalog | undefined, generation: number) => void = () => {};
  /** 路由不可用（401/404/超时/非法响应）：调用方据此回退既有 Provider。 */
  onUnavailable: (generation: number) => void = () => {};

  private alive: boolean = false;
  private hostVisible: boolean = true;
  /** 每次重启 +1：在飞请求 / 迟到回调据此作废。 */
  private revision: number = 0;
  private busy: boolean = false;
  private activeRequest: http.HttpRequest | undefined = undefined;
  private requests: number = 0;
  private successes: number = 0;
  private timer: number = -1;
  private origin: string = '';
  private target: string = '';
  private lastCatalog: DesktopLocaleCatalog | undefined = undefined;
  private lastGeneration: number = -1;

  aboutToAppear(): void {
    this.alive = true;
    this.restart();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.stop();
  }

  private routeChanged(): void {
    this.restart();
  }

  private restart(): void {
    this.stop();
    this.lastCatalog = undefined;
    this.lastGeneration = -1;
    if (!this.alive) {
      this.origin = '';
      this.target = '';
      return;
    }
    const target: string = desktopSettingsLocaleRouteTarget(this.routeUrl);
    if (target.length === 0) {
      this.origin = '';
      this.target = '';
      this.unavailable(this.launchGeneration);
      return;
    }
    this.target = target;
    this.origin = target.substring(0, target.length - DESKTOP_SETTINGS_LOCALE_ROUTE.length);
    if (this.origin.length === 0) {
      this.target = '';
      this.unavailable(this.launchGeneration);
      return;
    }
    this.schedule();
    this.sample().catch((): void => {});
  }

  private current(run: number): boolean {
    return this.alive && run === this.revision;
  }

  private releaseRequest(): void {
    const request: http.HttpRequest | undefined = this.activeRequest;
    this.activeRequest = undefined;
    this.busy = false;
    if (request !== undefined) {
      try {
        request.destroy();
      } catch (_) { /* already closed */ }
    }
  }

  private stop(): void {
    // 作废仍在读会话的任务，并释放当前请求。旧任务的 finally 不能释放新世代的连接。
    this.revision++;
    this.releaseRequest();
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
      hilog.info(DOMAIN, TAG, 'stop requests=%{public}d successes=%{public}d', this.requests, this.successes);
    }
  }

  private schedule(): void {
    if (this.timer >= 0 || !this.alive || !this.hostVisible || this.origin.length === 0) {
      return;
    }
    this.requests = 0;
    this.successes = 0;
    this.timer = setInterval((): void => { this.sample().catch((): void => {}); }, POLL_MS);
  }

  /** 系统语言顺序 → `Accept-Language`（只传语言 tag，供宿主在无显式偏好时推导 active）。 */
  private acceptLanguage(): string {
    try {
      const languages: string[] = i18n.System.getPreferredLanguageList()
        .concat([i18n.System.getSystemLanguage()]);
      let out: string = '';
      for (let index = 0; index < languages.length && out.length < 240 && index < 16; index++) {
        const tag: string = languages[index].trim();
        if (tag.length === 0 || tag.length > 35) {
          continue;
        }
        out += (out.length > 0 ? ',' : '') + tag;
      }
      return out;
    } catch (_) {
      return '';
    }
  }

  /** 读取 ArkWeb 共享存储里当前 origin 的会话 cookie；没有/异常返回空串（宿主会回 401 → 回退）。 */
  private async readCookie(): Promise<string> {
    try {
      const cookie: string = await webview.WebCookieManager.fetchCookie(this.origin + '/');
      if (typeof cookie === 'string' && cookie.length > 0 && cookie.length <= MAX_COOKIE_BYTES) {
        return cookie;
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  private unavailable(generation: number): void {
    this.stop();
    this.origin = '';
    this.target = '';
    hilog.warn(DOMAIN, TAG, '只读语言目录路由不可用，回退 WebUI 探针');
    this.onUnavailable(generation);
  }

  private async sample(): Promise<void> {
    if (!this.alive || !this.hostVisible || this.busy || this.origin.length === 0 || this.target.length === 0) {
      return;
    }
    const run: number = this.revision;
    const generation: number = this.launchGeneration;
    const requestUrl: string = this.target;
    this.busy = true;
    try {
      const cookie: string = await this.readCookie();
      if (!this.current(run) || !this.hostVisible) {
        return;
      }
      const header: Record<string, string> = {
        'accept': 'application/json',
        'sec-fetch-site': 'same-origin'
      };
      if (cookie.length > 0) {
        header['cookie'] = cookie;
      }
      const languages: string = this.acceptLanguage();
      if (languages.length > 0) {
        header['accept-language'] = languages;
      }
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: header,
        connectTimeout: REQUEST_TIMEOUT_MS,
        readTimeout: REQUEST_TIMEOUT_MS,
        expectDataType: http.HttpDataType.STRING,
        usingCache: false
      };
      options.maxLimit = RESPONSE_MAX_BYTES;
      const request: http.HttpRequest = http.createHttp();
      this.activeRequest = request;
      this.requests++;
      const response: http.HttpResponse = await request.request(requestUrl, options);
      if (!this.current(run) || !this.hostVisible) {
        return;
      }
      const status: number = response.responseCode as number;
      if (status !== 200) {
        this.unavailable(generation);
        return;
      }
      const result: string | Object | ArrayBuffer = response.result;
      const text: string = typeof result === 'string' ? result as string : '';
      const catalog: DesktopLocaleCatalog | undefined = parseDesktopLocaleCatalog(text);
      if (catalog === undefined) {
        this.unavailable(generation);
        return;
      }
      this.successes++;
      if (this.successes === 1) {
        hilog.info(DOMAIN, TAG, 'ready status=200');
      }
      if (sameDesktopLocaleCatalog(this.lastCatalog, catalog) && this.lastGeneration === generation) {
        return;
      }
      this.lastCatalog = catalog;
      this.lastGeneration = generation;
      this.onCatalog(catalog, generation);
    } catch (_) {
      if (this.current(run)) {
        this.unavailable(generation);
      }
    } finally {
      if (this.current(run)) { this.releaseRequest(); }
    }
  }

  /** 窗口 / 分区可见性：隐藏立即停表，重新可见先采一拍再恢复 5s 周期。 */
  private hostVisibility(isVisible: boolean): void {
    if (!this.alive || this.hostVisible === isVisible) {
      return;
    }
    this.hostVisible = isVisible;
    if (!isVisible) {
      this.stop();
      return;
    }
    this.schedule();
    this.sample().catch((): void => {});
  }

  build() {
    Stack() {
    }
    .width(SOURCE_SIZE)
    .height(SOURCE_SIZE)
    .accessibilityLevel('no')
    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {
      this.hostVisibility(isVisible);
    })
  }
}