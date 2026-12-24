/**
 * HTTP 载体（一元 RPC）。
 *
 * 事实基线（D2 §1.1 / §2.1）：
 *   - `POST <baseUrl>/api/<endpoint>`，`content-type: application/json`
 *   - 实现选择：**每个请求新建 HttpRequest 实例**。理由：
 *     ① 实例 cookie 自动共享（enableAutoCookie）对多 Host 与「绑定 authority」的 cookie 语义不安全，
 *        本项目按 D2 §2.1 自行管理 cookie（见 Cookies.ets）；
 *     ② 实例级配置（connectTimeout/readTimeout）与并发互不干扰，便于按请求定制超时。
 */

import { http } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import lazy { rcp } from '@kit.RemoteCommunicationKit';
import { isRecord } from './JsonValue';
import { CookieJar, parseCookieString, parseSetCookieHeader } from './Cookies';
import type { RpcCancellation } from './Types';

/** HTTP 调用返回（区分「已获响应」与「载体失败」） */
export interface HttpOutcome {
  /** HTTP 状态码；载体失败时为 0 */
  status: number;
  /** 响应体文本；无响应时为 '' */
  body: string;
  bytes?: ArrayBuffer;
  /** 是否已获得 HTTP 响应（false = 连接/DNS/TLS/超时等载体失败） */
  responded: boolean;
  /** 载体失败原因（responded=false 时有值） */
  transportError?: string;
  /** 响应头（用于提取 Set-Cookie） */
  responseHeader?: Object;
  /** 服务器返回的原始 cookie 字符串（诊断用） */
  rawCookies: string;
}

/** 从 HttpResponse 中安全取出响应头 */
function readHeader(response: http.HttpResponse): Object | undefined {
  const value: Object = response.header;
  return isRecord(value) ? value : undefined;
}

/** 读取响应体文本（expectDataType=STRING 时 result 为 string） */
function readBody(response: http.HttpResponse): string {
  const result: string | Object | ArrayBuffer = response.result;
  if (typeof result === 'string') {
    return result as string;
  }
  return '';
}

export class HttpClient {
  private jar: CookieJar;
  private readonly downloads = new Set<() => void>();

  constructor(jar: CookieJar) {
    this.jar = jar;
  }

  /**
   * 发起一次 HTTP 请求。
   * @param url 完整地址
   * @param authority 规范化 authority（cookie 隔离键）
   * @param post 是否 POST
   * @param body 请求体（POST 时提供）
   * @param timeoutMs 超时毫秒
   * @param collectCookies 是否解析并合并 Set-Cookie
   */
  async send(url: string, authority: string, post: boolean, body: string | ArrayBuffer | undefined,
    timeoutMs: number, collectCookies: boolean, responseLimit?: number, sensitiveBody?: boolean,
    byteAttachment: boolean = false, cancellation?: RpcCancellation, maxRedirects?: number,
    redactQuery: boolean = false, origin?: string): Promise<HttpOutcome> {
    const header: Record<string, string> = {};
    header['accept'] = byteAttachment ? 'multipart/form-data, application/json' : 'application/json, text/plain, */*';
    if (post && body !== undefined) {
      header['content-type'] = body instanceof ArrayBuffer ? 'application/octet-stream' : 'application/json';
    }
    if (origin !== undefined && origin.length > 0) {
      header['origin'] = origin;
    }
    const cookie: string | undefined = this.jar.headerFor(authority);
    if (cookie !== undefined) {
      header['cookie'] = cookie;
    }
    /*
     * 【为什么要显式给 content-length（E74）】dsh 的 `/api` 处理器是 **buffered** 模式
     * （`dsh-client-connection/lib/index.js:637`），而它内部只有两条 400 路径、**都会带非空响应体**
     * （`"body is not JSON"` 或 JSON 错误）。可我们实测到的 400 **响应体为空、dsh 无任何日志**
     * ⇒ 请求**根本没走到那个处理器**，是在 HTTP 层就被拒的。最可能的原因就是请求体的大小没被声明
     * （ArkTS 的 `extraData` 可能以 chunked 发送），libwebsockets 于是在处理前回空体 400。
     * 这里对**纯 ASCII** 体显式声明字节数（我们的 JSON 封装是 ASCII；含非 ASCII 时先不声明，
     * 避免写错长度反而更糟——那种情况需要按 UTF-8 计算字节数）。
     */
    if (body instanceof ArrayBuffer) {
      header['content-length'] = String(body.byteLength);
    } else if (body !== undefined && /^[\x00-\x7F]*$/.test(body)) {
      header['content-length'] = String(body.length);
    }

    let outcome: HttpOutcome;
    /*
     * 【请求侧取证（E73）】dsh 对 `session/list` 回 **400 且响应体为空**（E72 实测），
     * 说明拒绝发生在 **HTTP/WS 层或路由层**、进 JSON gateway 之前，响应侧已经取不到原因。
     * 于是把**请求本身**打出来：方法、完整 URL、头、体长度与前 120 字节。
     * 用 `console.info` 而不是 `hilog`：本文件没有 hilog 导入，而 console 同样进 hilog
     * （此前几轮因"用了没导入的 hilog"把构建打挂过两次，这里避开该坑）。
     */
    if (!(body instanceof ArrayBuffer)) {
      const safeUrl: string = redactQuery ? url.split('?')[0].split('#')[0]
        : url.replace(/([?&](?:token|dshToken|key|code)=)[^&]*/gi, '$1***');
      /* 日志纪律：配对 URI / 启动令牌 / 凭据请求体不得进日志；普通诊断体只保留前 120 字节。 */
      const bodySensitive: boolean = sensitiveBody === true || (body !== undefined &&
        (/token|secret|password|passwd|api[_-]?key|credential|authorization|dshkit:|qrText/i.test(body)
          || /"(?:key|value|uri)"\s*:/i.test(body)));
      const bodyForLog: string = body === undefined ? '' :
        (bodySensitive ? ' body=[redacted]' : ` body=${body.substring(0, 120)}`);
      console.info(`DSHM-REQ ${post ? 'POST' : 'GET'} ${safeUrl}`
        + ` content-type=${header['content-type'] ?? '(none)'}`
        + ` cookie=${cookie === undefined ? '(none)' : `${cookie.length}B`}`
        + ` bodyLen=${body === undefined ? 0 : body.length}`
        + bodyForLog);
    }
    if (cancellation !== undefined && typeof body === 'string' && post && !byteAttachment) {
      const reply = await this.sendCancellable(url, header, body, timeoutMs, responseLimit ?? 1024 * 1024, cancellation);
      if (reply.responded && collectCookies) { this.harvestCookies(reply.responseHeader, reply.rawCookies, authority); }
      return reply;
    }
    const request: http.HttpRequest = http.createHttp();
    let stopWatching: (() => void) | undefined;
    let destroyed: boolean = false;
    const destroyOnce = (): void => {
      if (destroyed) { return; }
      destroyed = true;
      try { request.destroy(); } catch (_) {}
    };
    try {
      if (cancellation !== undefined) {
        if (cancellation.cancelled) {
          return { status: 0, body: '', responded: false, transportError: '请求已取消', rawCookies: '' };
        }
        stopWatching = cancellation.watch(destroyOnce);
      }
      const options: http.HttpRequestOptions = {
        method: post ? http.RequestMethod.POST : http.RequestMethod.GET,
        header: header,
        readTimeout: timeoutMs,
        connectTimeout: timeoutMs,
        expectDataType: byteAttachment ? http.HttpDataType.ARRAY_BUFFER : http.HttpDataType.STRING,
        usingCache: false
      };
      if (maxRedirects !== undefined) { options.maxRedirects = maxRedirects; }
      if (responseLimit !== undefined) {
        options.maxLimit = responseLimit;
      }
      if (body !== undefined) {
        options.extraData = body;
      }
      const response: http.HttpResponse = await request.request(url, options);
      if (cancellation?.cancelled) {
        return { status: 0, body: '', responded: false, transportError: '请求已取消', rawCookies: '' };
      }
      outcome = {
        status: response.responseCode as number,
        body: readBody(response),
        responded: true,
        rawCookies: response.cookies ?? ''
      };
      if (byteAttachment && response.result instanceof ArrayBuffer) { outcome.bytes = response.result; }
      const responseHeader: Object | undefined = readHeader(response);
      if (responseHeader !== undefined) {
        outcome.responseHeader = responseHeader;
      }
      if (collectCookies) {
        this.harvestCookies(responseHeader, outcome.rawCookies, authority);
      }
    } catch (error) {
      const businessError: BusinessError = error as BusinessError;
      outcome = {
        status: 0,
        body: '',
        responded: false,
        transportError: cancellation?.cancelled ? '请求已取消' :
          `code=${businessError.code} message=${businessError.message}`,
        rawCookies: ''
      };
    } finally {
      // Single cleanup point: detach the watcher and destroy the request at most once.
      stopWatching?.();
      destroyOnce();
    }
    return outcome;
  }

  private async sendCancellable(url: string, headers: Record<string, string>, body: string, timeoutMs: number,
    limit: number, cancellation: RpcCancellation): Promise<HttpOutcome> {
    const failure = (message: string): HttpOutcome =>
      ({ status: 0, body: '', responded: false, transportError: message, rawCookies: '' });
    if (cancellation.cancelled) { return failure('请求已取消'); }
    const chunks: ArrayBuffer[] = [];
    let bytes = 0;
    let exceeded = false;
    let session: rcp.Session | undefined;
    let stopWatching: (() => void) | undefined;
    let stopResponse: () => void = (): void => {};
    try {
      session = rcp.createSession();
      const transport = session;
      const options: rcp.Configuration = {
        transfer: { autoRedirect: false, timeout: { connectMs: timeoutMs, transferMs: timeoutMs } },
        tracing: { httpEventsHandler: { onDataReceive: (chunk: ArrayBuffer, request?: rcp.Request): void => {
          if (exceeded || cancellation.cancelled) { return; }
          if (bytes + chunk.byteLength > limit) {
            exceeded = true;
            stopResponse();
            try { transport.cancel(request); } catch (_) {}
            return;
          }
          bytes += chunk.byteLength;
          chunks.push(chunk);
        } } }
      };
      const request = new rcp.Request(url, 'POST', headers, body, undefined, undefined, options);
      const interrupted = new Promise<rcp.Response | undefined>((resolve): void => {
        stopResponse = (): void => { resolve(undefined); };
        stopWatching = cancellation.watch((): void => {
          stopResponse();
          try { transport.cancel(request); } catch (_) {}
        });
      });
      const response = cancellation.cancelled ? undefined :
        await Promise.race<rcp.Response | undefined>([transport.fetch(request), interrupted]);
      if (exceeded) { return failure('宿主响应超过大小限制'); }
      if (response === undefined || cancellation.cancelled) { return failure('请求已取消'); }
      const payload = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) {
        payload.set(new Uint8Array(chunk), offset);
        offset += chunk.byteLength;
      }
      const text = util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(payload);
      return { status: response.statusCode, body: text, responded: true,
        responseHeader: response.headers, rawCookies: '' };
    } catch (_) {
      return failure(exceeded ? '宿主响应超过大小限制' : (cancellation.cancelled ? '请求已取消' : '请求失败'));
    } finally {
      stopWatching?.();
      try { session?.close(); } catch (_) {}
    }
  }

  /** Stream an authenticated download to the caller's private staging file. */
  async download(url: string, authority: string, onData: (chunk: ArrayBuffer) => void): Promise<string> {
    const request = http.createHttp();
    const cookie = this.jar.headerFor(authority);
    if (cookie === undefined) {
      request.destroy();
      return '宿主会话未认证';
    }
    let writeError = '';
    let stopped = false;
    let finishStream: () => void = (): void => {};
    let stopStream: (reason: string) => void = (_reason: string): void => {};
    const drained = new Promise<void>((resolve): void => { finishStream = resolve; });
    const interrupted = new Promise<string>((resolve): void => { stopStream = resolve; });
    const cancel = (): void => {
      stopped = true;
      stopStream('下载已停止');
    };
    this.downloads.add(cancel);
    try {
      request.on('dataReceive', (chunk: ArrayBuffer): void => {
        if (stopped || writeError) { return; }
        try {
          onData(chunk);
        } catch (_) {
          writeError = '无法写入下载缓存';
        }
      });
      request.on('dataEnd', (): void => { finishStream(); });
      const header: Record<string, string> = { 'accept': 'application/zip', 'cookie': cookie };
      const outcome = request.requestInStream(url, { method: http.RequestMethod.GET, header: header,
        readTimeout: 120000, connectTimeout: 15000, usingCache: false }).then(async (status: number): Promise<string> => {
        if (status !== 200) { return `下载失败（HTTP ${status}）`; }
        await drained;
        return writeError;
      });
      return await Promise.race<string>([outcome, interrupted]);
    } catch (_) {
      return writeError || '下载连接中断';
    } finally {
      stopped = true;
      finishStream();
      this.downloads.delete(cancel);
      request.destroy();
    }
  }

  cancelDownloads(): void {
    this.downloads.forEach((cancel: () => void): void => { cancel(); });
  }

  /** 从响应头或原始 cookie 字符串中收获 cookie 并合并进 jar */
  private harvestCookies(responseHeader: Object | undefined, rawCookies: string, authority: string): void {
    let records = parseSetCookieHeader(responseHeader, authority);
    if (records.length === 0 && rawCookies.length > 0) {
      records = parseCookieString(rawCookies, authority);
    }
    if (records.length > 0) {
      this.jar.merge(records);
    }
  }
}
