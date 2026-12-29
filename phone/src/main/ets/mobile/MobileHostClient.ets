/**
 * 移动端原生 UI 的本机 Host 管理接口客户端。
 *
 * 只调用本机 Host 的 `/dshm-hosts/api/*`（配对主机列表 / 连接 / 重命名 / 移除）。
 * 认证与 SessionHub 同源：用启动 URL 里的 token 在站点根换签名 cookie，再带 cookie
 * 访问同源接口；不接触任何远端主机凭据。
 */

import {
  AuthSession,
  CookieJar,
  getArray,
  getBoolean,
  getNumber,
  getString,
  HostAddress,
  HttpClient,
  HttpOutcome,
  isRecord,
  parseTarget
} from 'connection';

/** 配对主机展示行（与 Host 的 publicHost 契约一致） */
export interface MobileHostInfo {
  id: string;
  provider: string;
  name: string;
  status: string;
  lastConnectedAt: number;
  remoteCoreVersion: string;
}

export interface MobileHostsResult {
  ok: boolean;
  hosts: MobileHostInfo[];
  localName: string;
  error: string;
}

export interface MobileHostActionResult {
  ok: boolean;
  error: string;
  host: MobileHostInfo | undefined;
  hosts: MobileHostInfo[];
}

/** 本机 Host 原生功能接口通用回复（配对 / 设备控制 / 悬浮球等） */
export interface MobileJsonResult {
  ok: boolean;
  status: number;
  body: Record<string, Object> | undefined;
  error: string;
}

function parseHostRow(value: Object): MobileHostInfo | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id: string = getString(value, 'id') ?? '';
  if (id.length === 0) {
    return undefined;
  }
  return {
    id: id,
    provider: getString(value, 'provider') ?? 'oss',
    name: getString(value, 'name') ?? id,
    status: getString(value, 'status') ?? 'unknown',
    lastConnectedAt: getNumber(value, 'lastConnectedAt') ?? 0,
    remoteCoreVersion: getString(value, 'remoteCoreVersion') ?? ''
  };
}

function parseHostRows(value: Object | undefined): MobileHostInfo[] {
  const out: MobileHostInfo[] = [];
  if (value === undefined) {
    return out;
  }
  const list: Object[] = getArray(value, 'hosts') ?? [];
  for (let i = 0; i < list.length; i++) {
    const row: MobileHostInfo | undefined = parseHostRow(list[i]);
    if (row !== undefined) {
      out.push(row);
    }
  }
  return out;
}

export class MobileHostClient {
  private launchUrl: string = '';
  private address: HostAddress | undefined = undefined;
  private jar: CookieJar = new CookieJar();
  private http: HttpClient = new HttpClient(this.jar);
  private auth: AuthSession | undefined = undefined;
  private token: string = '';

  /** 绑定或更新本机启动 URL；URL 变化时重建 cookie 会话 */
  configure(launchUrl: string): boolean {
    const trimmed: string = launchUrl.trim();
    if (trimmed.length === 0) {
      return false;
    }
    if (trimmed === this.launchUrl && this.address !== undefined) {
      return true;
    }
    const target = parseTarget(trimmed);
    if (target === undefined) {
      return false;
    }
    this.launchUrl = trimmed;
    this.address = target.address;
    this.token = target.token ?? '';
    this.jar = new CookieJar();
    this.http = new HttpClient(this.jar);
    this.auth = new AuthSession(this.jar, this.http, target.address);
    return true;
  }

  isConfigured(): boolean {
    return this.address !== undefined && this.auth !== undefined;
  }

  /** 用 token 重新换 cookie；已持有 cookie 时直接成功 */
  private async ensureAuth(force: boolean = false): Promise<boolean> {
    const auth: AuthSession | undefined = this.auth;
    const address: HostAddress | undefined = this.address;
    if (auth === undefined || address === undefined) {
      return false;
    }
    if (!force && this.jar.hasFor(address.authority)) {
      return true;
    }
    if (this.token.length === 0) {
      return false;
    }
    const outcome = await auth.exchange(this.token);
    return outcome.ok;
  }

  private async send(path: string, post: boolean, body?: string,
    timeoutMs: number = 12000): Promise<HttpOutcome | undefined> {
    const address: HostAddress | undefined = this.address;
    if (address === undefined) {
      return undefined;
    }
    const url: string = `${address.origin}${path}`;
    let outcome: HttpOutcome = await this.http.send(url, address.authority, post, body, timeoutMs, true, address.origin);
    if (outcome.responded && outcome.status === 401) {
      if (await this.ensureAuth(true)) {
        outcome = await this.http.send(url, address.authority, post, body, timeoutMs, true, address.origin);
      }
    }
    return outcome;
  }

  private parseBody(outcome: HttpOutcome | undefined): Record<string, Object> | undefined {
    if (outcome === undefined || !outcome.responded || outcome.status !== 200) {
      return undefined;
    }
    try {
      const parsed: Object = JSON.parse(outcome.body) as Object;
      return isRecord(parsed) ? parsed as Record<string, Object> : undefined;
    } catch (e) {
      return undefined;
    }
  }

  private errorOf(record: Record<string, Object> | undefined, fallback: string): string {
    if (record !== undefined) {
      const message: string = getString(record, 'error') ?? '';
      if (message.length > 0) {
        return message;
      }
    }
    return fallback;
  }

  async listHosts(): Promise<MobileHostsResult> {
    if (!this.isConfigured()) {
      return { ok: false, hosts: [], localName: '本机', error: '本机核心尚未就绪' };
    }
    if (!(await this.ensureAuth())) {
      return { ok: false, hosts: [], localName: '本机', error: '本机令牌无效或已过期' };
    }
    const outcome = await this.send('/dshm-hosts/api/list', false);
    const record = this.parseBody(outcome);
    if (record === undefined) {
      return { ok: false, hosts: [], localName: '本机', error: '读取配对主机失败' };
    }
    const ok: boolean = getBoolean(record, 'ok') === true;
    if (!ok) {
      return { ok: false, hosts: [], localName: '本机', error: this.errorOf(record, '读取配对主机失败') };
    }
    return {
      ok: true,
      hosts: parseHostRows(record),
      localName: getString(record, 'localName') ?? '本机',
      error: ''
    };
  }

  private async postAction(path: string, body: Record<string, Object>): Promise<MobileHostActionResult> {
    if (!this.isConfigured()) {
      return { ok: false, error: '本机核心尚未就绪', host: undefined, hosts: [] };
    }
    if (!(await this.ensureAuth())) {
      return { ok: false, error: '本机令牌无效或已过期', host: undefined, hosts: [] };
    }
    const outcome = await this.send(path, true, JSON.stringify(body));
    const record = this.parseBody(outcome);
    if (record === undefined) {
      return { ok: false, error: '操作失败：本机接口无响应', host: undefined, hosts: [] };
    }
    const ok: boolean = getBoolean(record, 'ok') === true;
    const hosts: MobileHostInfo[] = parseHostRows(record);
    if (!ok) {
      return { ok: false, error: this.errorOf(record, '操作失败'), host: undefined, hosts: hosts };
    }
    const hostValue: Object | undefined = record['host'];
    const host: MobileHostInfo | undefined = hostValue === undefined ? undefined : parseHostRow(hostValue);
    return { ok: true, error: '', host: host, hosts: hosts };
  }

  /** 通用 JSON 调用（原生配对 / 设备控制 / 鸿蒙特性接口共用） */
  async callJson(path: string, post: boolean, body?: Record<string, Object>,
    timeoutMs: number = 12000): Promise<MobileJsonResult> {
    if (!this.isConfigured()) {
      return { ok: false, status: 0, body: undefined, error: '本机核心尚未就绪' };
    }
    if (!(await this.ensureAuth())) {
      return { ok: false, status: 0, body: undefined, error: '本机令牌无效或已过期' };
    }
    const payload: string | undefined = post ? JSON.stringify(body ?? {}) : undefined;
    const outcome: HttpOutcome | undefined = await this.send(path, post, payload, timeoutMs);
    if (outcome === undefined || !outcome.responded) {
      const transport: string = outcome === undefined || outcome.transportError === undefined ? '' : outcome.transportError;
      return { ok: false, status: 0, body: undefined, error: transport.length > 0 ? `请求失败：${transport}` : '请求失败：本机接口无响应' };
    }
    let record: Record<string, Object> | undefined = undefined;
    try {
      if (outcome.body.length > 0) {
        const parsed: Object = JSON.parse(outcome.body) as Object;
        record = isRecord(parsed) ? parsed as Record<string, Object> : undefined;
      }
    } catch (e) {
      record = undefined;
    }
    const flag: boolean = record === undefined || getBoolean(record, 'ok') !== false;
    const ok: boolean = outcome.status >= 200 && outcome.status < 300 && flag;
    let error: string = '';
    if (!ok) {
      error = record !== undefined ? (getString(record, 'error') ?? '') : '';
      if (error.length === 0) {
        error = `HTTP ${outcome.status}`;
      }
    }
    return { ok: ok, status: outcome.status, body: record, error: error };
  }

  async connectRemote(uri: string, token: string): Promise<MobileJsonResult> {
    const body: Record<string, Object> = { 'uri': uri, 'token': token };
    return this.callJson('/dshm-remote/api/connect', true, body);
  }

  async hostPair(includeToken: boolean): Promise<MobileJsonResult> {
    const body: Record<string, Object> = { 'includeToken': includeToken };
    return this.callJson('/dshm-remote/api/host/pair', true, body);
  }

  async hostPairState(): Promise<MobileJsonResult> {
    return this.callJson('/dshm-remote/api/host/state', false);
  }

  async hostStop(): Promise<MobileJsonResult> {
    const body: Record<string, Object> = {};
    return this.callJson('/dshm-remote/api/host/stop', true, body);
  }

  async ossPairStart(qrText: string): Promise<MobileJsonResult> {
    const body: Record<string, Object> = { 'qrText': qrText };
    return this.callJson('/dshm-oss/api/pair', true, body);
  }

  async ossPairStatus(): Promise<MobileJsonResult> {
    return this.callJson('/dshm-oss/api/pair/status', false);
  }

  async deviceControlState(): Promise<MobileJsonResult> {
    return this.callJson('/dshm-device-control/state', false);
  }

  async deviceControlSave(body: Record<string, Object>): Promise<MobileJsonResult> {
    return this.callJson('/dshm-device-control/state', true, body);
  }

  async deviceAuthorize(port: number): Promise<MobileJsonResult> {
    const body: Record<string, Object> = { 'port': port };
    // 系统 HDC 授权握手在端侧可能持续数十秒，Host 侧上限 60s。
    return this.callJson('/dshm-device-control/auth', true, body, 45000);
  }

  async deviceDiscover(): Promise<MobileJsonResult> {
    // 端口扫描预算 22s（已知端口会秒回），避免沿用普通接口的 12s 超时。
    return this.callJson('/dshm-device-control/discover', true, {}, 32000);
  }

  async startRealtime(sessionId: string): Promise<MobileJsonResult> {
    const body: Record<string, Object> = { 'enabled': true, 'sessionId': sessionId };
    return this.callJson('/dshm-floating/api/realtime', true, body);
  }

  async floatingStatus(): Promise<MobileJsonResult> {
    return this.callJson('/dshm-floating/api/status', false);
  }

  async floatingSave(body: Record<string, Object>): Promise<MobileJsonResult> {
    return this.callJson('/dshm-floating/api/settings', true, body);
  }

  async connectHost(hostId: string): Promise<MobileHostActionResult> {
    const body: Record<string, Object> = { 'hostId': hostId };
    return this.postAction('/dshm-hosts/api/connect', body);
  }

  async renameHost(hostId: string, name: string): Promise<MobileHostActionResult> {
    const body: Record<string, Object> = { 'hostId': hostId, 'name': name };
    return this.postAction('/dshm-hosts/api/rename', body);
  }

  async removeHost(hostId: string): Promise<MobileHostActionResult> {
    const body: Record<string, Object> = { 'hostId': hostId };
    return this.postAction('/dshm-hosts/api/remove', body);
  }
}
