/**
 * Pairing-code lifecycle: a short-lived, single-use window in which exactly one device may obtain
 * authorization by presenting a fresh X25519 public key.
 *
 * Why this module exists: pairing is the *only* moment where hostkit grants trust, so it is the one
 * place where the L1 threat model can be broken by a sloppy implementation. The rules enforced here:
 *
 *  1. A pairing window is **time-boxed** (default 120 s, D1 §6.5 「短时配对码」).
 *  2. `pairToken` is 32 random bytes and compared with a **constant-time** comparison, so a LAN
 *     attacker cannot recover it byte-by-byte by timing `POST /pair`.
 *  3. `pairId` is **burned on first success** — a captured request cannot be replayed, and a second
 *     device cannot join the same window.
 *  4. Failure reasons are distinguished (`unknown` / `expired` / `consumed` / `token-mismatch`) so the
 *     audit log says what actually happened; only the caller-facing response stays vague.
 *  5. Pairing is only accepted when a window is *open* — i.e. the user explicitly ran `hostkit pair`.
 *     There is no ambient "pairing endpoint" that is always listening.
 */

import { constantTimeEqual, randomToken } from './crypto.mjs';

/** Default window: D1 §6.5 says "短时"; the task book for hostkit fixes 120 s. */
export const DEFAULT_PAIRING_WINDOW_MS = 120_000;

/** Machine-readable rejection reasons (audited, and mapped to a wire `code`). */
export const PAIR_REJECT = Object.freeze({
  NO_WINDOW: 'no-window',
  UNKNOWN_PAIR_ID: 'unknown-pair-id',
  EXPIRED: 'expired',
  CONSUMED: 'consumed',
  TOKEN_MISMATCH: 'token-mismatch',
  BAD_REQUEST: 'bad-request',
});

export class PairingService {
  /**
   * @param {{windowMs?: number, now?: () => number}} [options]
   */
  constructor(options = {}) {
    this.windowMs = options.windowMs ?? DEFAULT_PAIRING_WINDOW_MS;
    this.now = options.now ?? (() => Date.now());
    /** @type {Map<string, {pairId: string, pairToken: string, createdAt: number, expiresAt: number, consumedAt?: number, deviceId?: string}>} */
    this.windows = new Map();
    /** @type {string|null} id of the window the CLI/UI currently advertises, if any */
    this.activePairId = null;
    /** @type {((event: {type: string, [k: string]: unknown}) => void)|null} */
    this.onEvent = null;
  }

  /**
   * Open a new pairing window. Any previously open window is closed first: two simultaneously valid
   * pairing codes would double the attack surface for no product benefit.
   * @param {{name?: string}} [options]
   * @returns {{pairId: string, pairToken: string, createdAt: number, expiresAt: number, windowMs: number}}
   */
  openWindow(options = {}) {
    this.closeWindow('superseded');
    const pairId = randomToken(12);
    const window = {
      pairId,
      pairToken: randomToken(32),
      name: options.name ?? 'hostkit',
      createdAt: this.now(),
      expiresAt: this.now() + this.windowMs,
    };
    this.windows.set(pairId, window);
    this.activePairId = pairId;
    this.emit({ type: 'open', pairId, expiresAt: window.expiresAt });
    return window;
  }

  /**
   * @param {string} [reason]
   * @returns {void}
   */
  closeWindow(reason = 'closed') {
    if (this.activePairId !== null) {
      const window = this.windows.get(this.activePairId);
      if (window !== undefined) {
        this.windows.delete(this.activePairId);
        this.emit({ type: 'close', pairId: window.pairId, reason });
      }
    }
    this.activePairId = null;
  }

  /** Drop expired windows so a long-running process does not accumulate them. */
  prune() {
    const now = this.now();
    for (const [pairId, window] of this.windows) {
      if (window.consumedAt === undefined && window.expiresAt <= now) {
        this.windows.delete(pairId);
        if (this.activePairId === pairId) this.activePairId = null;
        this.emit({ type: 'expire', pairId });
      }
    }
  }

  /** @returns {boolean} whether a pairing window is currently advertised and unexpired */
  get isOpen() {
    this.prune();
    if (this.activePairId === null) return false;
    const window = this.windows.get(this.activePairId);
    return window !== undefined && window.expiresAt > this.now();
  }

  /**
   * Validate a `POST /pair` body without consuming it. Split from {@link consume} so the caller can
   * audit a rejection before deciding to burn the window.
   * @param {{pairId?: unknown, pairToken?: unknown, deviceId?: unknown, devicePub?: unknown}} body
   * @returns {{ok: true, window: object} | {ok: false, reason: string}}
   */
  verify(body) {
    if (typeof body?.pairId !== 'string' || typeof body?.pairToken !== 'string') {
      return { ok: false, reason: PAIR_REJECT.BAD_REQUEST };
    }
    if (typeof body?.deviceId !== 'string' || body.deviceId.length === 0) {
      return { ok: false, reason: PAIR_REJECT.BAD_REQUEST };
    }
    if (typeof body?.devicePub !== 'string' || body.devicePub.length === 0) {
      return { ok: false, reason: PAIR_REJECT.BAD_REQUEST };
    }
    const window = this.windows.get(body.pairId);
    if (window === undefined) {
      return { ok: false, reason: this.isOpen ? PAIR_REJECT.UNKNOWN_PAIR_ID : PAIR_REJECT.NO_WINDOW };
    }
    if (window.consumedAt !== undefined) return { ok: false, reason: PAIR_REJECT.CONSUMED };
    if (window.expiresAt <= this.now()) return { ok: false, reason: PAIR_REJECT.EXPIRED };
    if (!constantTimeEqual(window.pairToken, body.pairToken)) {
      return { ok: false, reason: PAIR_REJECT.TOKEN_MISMATCH };
    }
    return { ok: true, window };
  }

  /**
   * Verify and burn. On success the window is marked consumed and cannot be reused, even if the same
   * request is replayed byte-for-byte.
   *
   * The consumed window is **retained** (until the process exits) so a replay reports `consumed` rather
   * than the misleading `no-window` — the audit log should say "someone replayed a burned pairing code",
   * which is a different event from "someone knocked while no window was open".
   * @param {{pairId?: unknown, pairToken?: unknown, deviceId?: unknown, devicePub?: unknown}} body
   * @returns {{ok: true, window: object} | {ok: false, reason: string}}
   */
  consume(body) {
    const result = this.verify(body);
    if (!result.ok) return result;
    result.window.consumedAt = this.now();
    result.window.deviceId = String(body.deviceId);
    this.emit({ type: 'consume', pairId: result.window.pairId, deviceId: result.window.deviceId });
    if (this.activePairId === result.window.pairId) {
      this.emit({ type: 'close', pairId: result.window.pairId, reason: 'consumed' });
      this.activePairId = null;
    }
    return result;
  }

  /**
   * The exact object a client receives over the `dshkit://` URI (or the QR payload).
   * Keeping this function as the single source of truth means the QR image and the printed URI can
   * never disagree.
   * @param {{host: string, port: number, hostkitPub: string, tls?: boolean, pairId?: string, pairToken?: string, name?: string, expiresAt?: number}} input
   * @returns {{v: number, name: string, host: string, port: number, hostkitPub: string, pairId: string, pairToken: string, expiresAt: number, tls: boolean}}
   */
  static payload(input) {
    /*
     * v2 增加三个可选字段，目标是「扫一次 = 地址 + token + 指纹」，端侧不用再手抄：
     *   dshUrl     —— Host 的 base URL（去掉 query）。诊所用，不参与连接。
     *   dshToken   —— dsh 启动时的一次性 token。**只有显式要求才带**（见 toUri 的说明）。
     *   certFp     —— hostkit TLS 证书指纹（sha256 十六进制前 32 位）。仅 tls=true 时有意义。
     * v1 客户端不认识这三个字段，因此 v 保持字段但值升为 2；fromUri 仍接受 v1。
     */
    const v = input.v ?? 2;
    return {
      v,
      name: input.name ?? 'hostkit',
      host: input.host,
      port: input.port,
      hostkitPub: input.hostkitPub,
      pairId: input.pairId ?? '',
      pairToken: input.pairToken ?? '',
      expiresAt: input.expiresAt ?? 0,
      tls: input.tls === true,
      dshUrl: input.dshUrl ?? '',
      dshToken: input.dshToken ?? '',
      certFp: input.certFp ?? '',
    };
  }

  /**
   * Encode the payload as a compact `dshkit://` URI. Field order is fixed so the QR image is
   * deterministic for a given window (easier to eyeball in a terminal).
   * @param {ReturnType<typeof PairingService.payload>} payload
   * @returns {string}
   */
  static toUri(payload) {
    const params = new URLSearchParams();
    params.set('v', String(payload.v ?? 2));
    params.set('name', payload.name);
    params.set('host', payload.host);
    params.set('port', String(payload.port));
    params.set('pub', payload.hostkitPub);
    params.set('pairId', payload.pairId);
    params.set('token', payload.pairToken);
    params.set('exp', String(payload.expiresAt));
    params.set('tls', payload.tls ? '1' : '0');
    /*
     * dshToken 进不进入 URI 是一个**显式决定**，不是默认行为：
     *   · 带：扫码一次即可连（体验最好），但 token 会出现在终端回滚区与二维码里；
     *   · 不带：端侧仍需粘贴一次启动 URL（现状）。
     * 调用方必须自己决定，这里不替它做主；空字符串等价于不带。
     */
    if (typeof payload.dshUrl === 'string' && payload.dshUrl !== '') params.set('dsh', payload.dshUrl);
    if (typeof payload.dshToken === 'string' && payload.dshToken !== '') params.set('dshToken', payload.dshToken);
    if (typeof payload.certFp === 'string' && payload.certFp !== '') params.set('fp', payload.certFp);
    return `dshkit://pair?${params.toString()}`;
  }

  /**
   * 打日志/落盘前必须过这一层：把 token 换成固定长度占位，避免"调试时顺手 print 了 URI"变成泄露。
   * @param {string} uri @returns {string}
   */
  static redactUri(uri) {
    return String(uri)
      .replace(/([?&]token=)[^&]*/g, '$1***')
      .replace(/([?&]dshToken=)[^&]*/g, '$1***');
  }

  /** 判断一条 URI 是否携带 dsh token（供 doctor/CLI 提示用，不暴露值）。 */
  static uriCarriesDshToken(uri) {
    try {
      const value = new URL(String(uri)).searchParams.get('dshToken') ?? '';
      /* 脱敏后的占位不算"携带"：否则日志里那份会被误判成敏感件。 */
      return value.length > 0 && value !== '***';
    } catch {
      return false;
    }
  }

  /**
   * Parse a `dshkit://` URI back into a payload (used by the ArkTS side and by tests).
   * @param {string} uri @returns {object}
   */
  static fromUri(uri) {
    const text = String(uri);
    if (!text.startsWith('dshkit://')) throw new Error('not a dshkit:// URI');
    const url = new URL(text);
    if (url.hostname !== 'pair') throw new Error(`unknown dshkit action: ${url.hostname}`);
    const get = (key) => {
      const value = url.searchParams.get(key);
      if (value === null) throw new Error(`dshkit URI is missing ${key}`);
      return value;
    };
    const version = Number(get('v'));
    if (!Number.isInteger(version) || version < 1 || version > 2) {
      throw new Error(`unsupported dshkit URI version: ${version}`);
    }
    return PairingService.payload({
      v: version,
      name: get('name'),
      host: get('host'),
      port: Number(get('port')),
      hostkitPub: get('pub'),
      pairId: get('pairId'),
      pairToken: get('token'),
      expiresAt: Number(get('exp')),
      tls: get('tls') === '1',
      /* v1 没有这三个字段：缺省为空，不报错。 */
      dshUrl: url.searchParams.get('dsh') ?? '',
      dshToken: url.searchParams.get('dshToken') ?? '',
      certFp: url.searchParams.get('fp') ?? '',
    });
  }

  /** @param {object} event @returns {void} */
  emit(event) {
    if (typeof this.onEvent === 'function') this.onEvent(event);
  }
}
