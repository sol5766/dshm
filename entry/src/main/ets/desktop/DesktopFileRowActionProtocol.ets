/**
 * R265 candidate — trusted Native file-row protocol boundary.
 *
 * 这个模块只做「纯校验 + 规范 JSON 重建」，不触碰 WebView / 代理 / UI / 文件系统。
 * 由 `DesktopNativePluginSurface.ets` 在 `conversation-node` 且上游显式 opt-in
 * （`nativeFileRowHost === true`）时复用；默认路径（包括 settings 与所有既有业务桥）不受影响。
 *
 * 协议（页面 bridge / 单一既有代理 / 既有 WebView）：
 *   · Native → 页面：`window.__DSHM_NATIVE_PLUGIN_SURFACE__.fileRowRequest(json)`
 *       入参 `{ kind: 'lease' | 'cancel', leaseId, sessionId, root, path, isDir }`
 *       与 `fileRowInvoke(json)` 入参 `{ leaseId, requestId, actionId }`。
 *       仅在上游显式 opt-in 且当前文档就绪、同源、同会话、同世代时派发。
 *   · 页面 → Native：沿用同一 `javaScriptProxy` 的 `compatPush(json)`，信封
 *       `{ kind: 'dshm-file-row-v1', event: 'ready' | 'rows' | 'result' | 'overlay',
 *          sessionId, leaseId, requestId?, rows?, ok?, error?,
 *          overlayVisible?, overlayInteractive?, overlayCloseRequested? }`。
 *       `overlay` 必须携带有效 leaseId、requestId 与三个布尔字段，由 Native 仅在当前
 *       已核验 invoke 的同一 lease/request 上接纳；同模式下 settings 信封一律拒绝，
 *       settings 模式也不接受本信封。
 *   · `rows` 至多 4 条，每条规范 JSON 的 UTF-8 字节数 ≤ 12 KiB；
 *       整条信封 / 请求正文 UTF-8 字节数 ≤ 64 KiB / 16 KiB。
 *   · 行内 `iconData`（idle）与可选 `hoverIconData`（仅 currentColor 悬停态）沿用同一
 *     SVG base64 data URI 白名单与 12 KiB 单行上限；`iconTone === 'fixed'` 的行只保留
 *     idle 图标字段，不携带 hoverIconData / iconIdle / iconHover。
 *
 * 这里只输出强类型结果（boolean / string / number），不暴露 `any` / `unknown` /
 * 结构化对象，也不把页面原文直接透传：只有白名单字段经过重新序列化后才交给宿主。
 */

import { getArray, getBoolean, getField, getString, isRecord, parseJson } from 'connection';

/** 文档开始注入给页面的显式宿主能力标记（仅 conversation-node + opt-in 时为 true）。 */
export const DESKTOP_FILE_ROW_HOST_GLOBAL: string = '__DSHM_NATIVE_FILE_ROW_HOST__';
/** 唯一允许的 file-row compatPush 信封 kind。 */
export const DESKTOP_FILE_ROW_ENVELOPE_KIND: string = 'dshm-file-row-v1';
/** 请求正文（fileRowRequest / fileRowInvoke 的规范 JSON）上限：16 KiB。 */
export const DESKTOP_FILE_ROW_MAX_REQUEST_BYTES: number = 16 * 1024;
/** compatPush 信封（含 rows）上限：64 KiB。 */
export const DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES: number = 64 * 1024;
/** rows 单条规范 JSON 上限：12 KiB。 */
export const DESKTOP_FILE_ROW_MAX_ROW_BYTES: number = 12 * 1024;
/** rows 数组最大条数。 */
export const DESKTOP_FILE_ROW_MAX_ROWS: number = 4;
/** leaseId / requestId / actionId 最大字符数。 */
export const DESKTOP_FILE_ROW_MAX_ID_CHARS: number = 128;
/** sessionId 最大字符数。 */
export const DESKTOP_FILE_ROW_MAX_SESSION_CHARS: number = 256;
/** root / path 最大字符数。 */
export const DESKTOP_FILE_ROW_MAX_PATH_CHARS: number = 4096;
/** error 文本最大字符数。 */
export const DESKTOP_FILE_ROW_MAX_ERROR_CHARS: number = 2048;
/** 行内图标沿用 R262 的 SVG base64 data URI 白名单前缀，不因 hoverIconData 放宽。 */
const FILE_ROW_ICON_DATA_PREFIX: string = 'data:image/svg+xml;base64,';

/**
 * 原生上报给上游的原版 Modal 状态（供后续映射到既有 overlay，不新建 UI）。
 *
 * `overlayCloseRequested` 是页面在某次行内动作完成 / 原版菜单关闭后给出的按次关闭请求：
 * · `closeRequested === true` 只在该次请求的上升沿回调里出现一次；
 * · `closeRequestSerial` 每次新关闭请求单调 +1，普通状态更新（包括 false）保持当前序号，
 *   因而 UI 可以用「closeRequested === true && closeRequestSerial 变化」区分普通 false。
 */
export interface DesktopFileRowModalState {
  visible: boolean;
  interactive: boolean;
  closeRequested: boolean;
  closeRequestSerial: number;
}

/** `fileRowRequest(json)` 的强类型载荷（规范白名单字段）。 */
export interface DesktopFileRowRequestPayload {
  kind: string;
  leaseId: string;
  sessionId: string;
  root: string;
  path: string;
  isDir: boolean;
}

/** `fileRowInvoke(json)` 的强类型载荷（规范白名单字段）。 */
export interface DesktopFileRowInvokePayload {
  leaseId: string;
  requestId: string;
  actionId: string;
}

/** `fileRowRequest` 校验结果；ok=true 时 raw 是可安全交给页面的规范 JSON。 */
export interface DesktopFileRowRequestCheck {
  ok: boolean;
  code: string;
  raw: string;
  kind: string;
  leaseId: string;
  sessionId: string;
}

/** `fileRowInvoke` 校验结果；ok=true 时 raw 是可安全交给页面的规范 JSON。 */
export interface DesktopFileRowInvokeCheck {
  ok: boolean;
  code: string;
  raw: string;
  leaseId: string;
  requestId: string;
  actionId: string;
}

/** compatPush file-row 信封校验结果；raw 是白名单重建后的规范 JSON。 */
export interface DesktopFileRowEnvelopeCheck {
  ok: boolean;
  code: string;
  raw: string;
  event: string;
  sessionId: string;
  leaseId: string;
  requestId: string;
  rowCount: number;
  resultOk: boolean;
  hasResultOk: boolean;
  error: string;
  overlayVisible: boolean;
  overlayInteractive: boolean;
  overlayCloseRequested: boolean;
}

/** 文本的 UTF-8 字节数（不依赖平台编码 API，越界/代理项按 UTF-8 规则计 3 / 4 字节）。 */
export function desktopFileRowUtf8Bytes(text: string): number {
  let bytes: number = 0;
  for (let i = 0; i < text.length; i++) {
    const code: number = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xD800 && code <= 0xDBFF) {
      if (i + 1 < text.length) {
        const next: number = text.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          bytes += 4;
          i += 1;
          continue;
        }
      }
      bytes += 3;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** ID 字段：非空、≤128、无控制字符、首尾无空白。 */
export function desktopFileRowIdValid(value: string | undefined): boolean {
  if (value === undefined) {
    return false;
  }
  if (value.length === 0 || value.length > DESKTOP_FILE_ROW_MAX_ID_CHARS) {
    return false;
  }
  if (value.trim() !== value) {
    return false;
  }
  return !/[\u0000-\u001f\u007f]/.test(value);
}

/** 会话 id：非空、≤256、无控制字符、首尾无空白。 */
export function desktopFileRowSessionIdValid(value: string | undefined): boolean {
  if (value === undefined) {
    return false;
  }
  if (value.length === 0 || value.length > DESKTOP_FILE_ROW_MAX_SESSION_CHARS) {
    return false;
  }
  if (value.trim() !== value) {
    return false;
  }
  return !/[\u0000-\u001f\u007f]/.test(value);
}

/** 路径：无控制字符且不超过 4096；非空时必须为绝对路径（`/…` 或 `X:\…` / `X:/…`）。 */
export function desktopFileRowPathValid(value: string | undefined, allowEmpty: boolean): boolean {
  if (value === undefined) {
    return false;
  }
  if (value.length === 0) {
    return allowEmpty;
  }
  if (value.length > DESKTOP_FILE_ROW_MAX_PATH_CHARS) {
    return false;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  return /^(?:\/|[a-zA-Z]:[\\/])/.test(value);
}

function fileRowRequestReject(code: string): DesktopFileRowRequestCheck {
  const result: DesktopFileRowRequestCheck = {
    ok: false, code: code, raw: '', kind: '', leaseId: '', sessionId: ''
  };
  return result;
}

function fileRowInvokeReject(code: string): DesktopFileRowInvokeCheck {
  const result: DesktopFileRowInvokeCheck = {
    ok: false, code: code, raw: '', leaseId: '', requestId: '', actionId: ''
  };
  return result;
}

function fileRowEnvelopeReject(code: string): DesktopFileRowEnvelopeCheck {
  const result: DesktopFileRowEnvelopeCheck = {
    ok: false, code: code, raw: '', event: '', sessionId: '', leaseId: '', requestId: '',
    rowCount: 0, resultOk: false, hasResultOk: false, error: '',
    overlayVisible: false, overlayInteractive: false, overlayCloseRequested: false
  };
  return result;
}

/** 行内图标：与 R262 file-actions 同一 SVG base64 data URI 白名单与长度上限。 */
function fileRowIconDataValid(value: string | undefined): boolean {
  if (value === undefined || value.length <= FILE_ROW_ICON_DATA_PREFIX.length ||
    value.length > DESKTOP_FILE_ROW_MAX_ROW_BYTES || !value.startsWith(FILE_ROW_ICON_DATA_PREFIX)) {
    return false;
  }
  const payload: string = value.slice(FILE_ROW_ICON_DATA_PREFIX.length);
  return payload.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(payload);
}

/**
 * 重建单行白名单 JSON：只保留 id / actionId / label / iconData / hoverIconData /
 * iconTone / iconIdle / iconHover，不透传页面额外字段。
 * · idle `iconData` 必须存在且通过 SVG 白名单；
 * · `hoverIconData` 仅在非 fixed 行出现且同样通过 SVG 白名单；
 * · `iconTone === 'fixed'` 时只输出 idle 图标字段（丢弃 hoverIconData / iconIdle / iconHover）。
 */
interface DesktopFileRowRowCanonical {
  ok: boolean;
  code: string;
  raw: string;
}

function fileRowRowReject(code: string): DesktopFileRowRowCanonical {
  const result: DesktopFileRowRowCanonical = { ok: false, code: code, raw: '' };
  return result;
}

function fileRowCanonicalJson(row: Object): DesktopFileRowRowCanonical {
  const idRaw: string | undefined = getString(row, 'id');
  if (!desktopFileRowIdValid(idRaw)) {
    return fileRowRowReject('invalid-row');
  }
  const id: string = idRaw !== undefined ? idRaw : '';
  const actionRaw: string | undefined = getString(row, 'actionId');
  if (getField(row, 'actionId') !== undefined && !desktopFileRowIdValid(actionRaw)) {
    return fileRowRowReject('invalid-row');
  }
  const labelRaw: string | undefined = getString(row, 'label');
  if (getField(row, 'label') !== undefined && labelRaw === undefined) {
    return fileRowRowReject('invalid-row');
  }
  const iconRaw: string | undefined = getString(row, 'iconData');
  if (!fileRowIconDataValid(iconRaw)) {
    return fileRowRowReject('invalid-row');
  }
  const iconData: string = iconRaw !== undefined ? iconRaw : '';
  const toneRaw: string | undefined = getString(row, 'iconTone');
  if (getField(row, 'iconTone') !== undefined &&
    (toneRaw === undefined || (toneRaw !== 'currentColor' && toneRaw !== 'fixed'))) {
    return fileRowRowReject('invalid-row');
  }
  const tone: string = toneRaw !== undefined ? toneRaw : '';
  const fixed: boolean = tone === 'fixed';
  let hoverData: string = '';
  if (!fixed && getField(row, 'hoverIconData') !== undefined) {
    const hoverRaw: string | undefined = getString(row, 'hoverIconData');
    if (!fileRowIconDataValid(hoverRaw)) {
      return fileRowRowReject('invalid-row');
    }
    hoverData = hoverRaw !== undefined ? hoverRaw : '';
  }
  let iconIdle: string = '';
  let iconHover: string = '';
  if (!fixed) {
    if (getField(row, 'iconIdle') !== undefined) {
      const idleRaw: string | undefined = getString(row, 'iconIdle');
      if (idleRaw === undefined) {
        return fileRowRowReject('invalid-row');
      }
      iconIdle = idleRaw;
    }
    if (getField(row, 'iconHover') !== undefined) {
      const hoverRoleRaw: string | undefined = getString(row, 'iconHover');
      if (hoverRoleRaw === undefined) {
        return fileRowRowReject('invalid-row');
      }
      iconHover = hoverRoleRaw;
    }
  }
  let text: string = '{"id":' + JSON.stringify(id);
  if (actionRaw !== undefined) {
    text += ',"actionId":' + JSON.stringify(actionRaw);
  }
  if (labelRaw !== undefined) {
    text += ',"label":' + JSON.stringify(labelRaw);
  }
  text += ',"iconData":' + JSON.stringify(iconData);
  if (hoverData.length > 0) {
    text += ',"hoverIconData":' + JSON.stringify(hoverData);
  }
  if (toneRaw !== undefined) {
    text += ',"iconTone":' + JSON.stringify(tone);
  }
  if (iconIdle.length > 0) {
    text += ',"iconIdle":' + JSON.stringify(iconIdle);
  }
  if (iconHover.length > 0) {
    text += ',"iconHover":' + JSON.stringify(iconHover);
  }
  text += '}';
  if (text.length > DESKTOP_FILE_ROW_MAX_ROW_BYTES ||
    desktopFileRowUtf8Bytes(text) > DESKTOP_FILE_ROW_MAX_ROW_BYTES) {
    return fileRowRowReject('row-limit');
  }
  const accepted: DesktopFileRowRowCanonical = { ok: true, code: 'ok', raw: text };
  return accepted;
}

/**
 * 校验 `fileRowRequest(json)` 载荷并重建规范 JSON。
 * `sessionId` 必须逐字等于 Native 当前注入的会话；`root` 可为空，`path` 对 lease 必须为绝对路径，
 * cancel 允许空 `path`（仍要求字段存在且为字符串）。
 */
export function desktopFileRowRequestCheck(raw: string, expectedSessionId: string): DesktopFileRowRequestCheck {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowRequestReject('payload-limit');
  }
  if (desktopFileRowUtf8Bytes(raw) > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowRequestReject('payload-limit');
  }
  if (!desktopFileRowSessionIdValid(expectedSessionId)) {
    return fileRowRequestReject('session-invalid');
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return fileRowRequestReject('invalid-json');
  }
  const kindRaw: string | undefined = getString(parsed, 'kind');
  if (kindRaw !== 'lease' && kindRaw !== 'cancel') {
    return fileRowRequestReject('invalid-kind');
  }
  const kind: string = kindRaw === 'cancel' ? 'cancel' : 'lease';
  const leaseRaw: string | undefined = getString(parsed, 'leaseId');
  if (!desktopFileRowIdValid(leaseRaw)) {
    return fileRowRequestReject('invalid-lease-id');
  }
  const leaseId: string = leaseRaw !== undefined ? leaseRaw : '';
  const sessionRaw: string | undefined = getString(parsed, 'sessionId');
  if (!desktopFileRowSessionIdValid(sessionRaw) || sessionRaw !== expectedSessionId) {
    return fileRowRequestReject('session-mismatch');
  }
  const sessionId: string = sessionRaw !== undefined ? sessionRaw : '';
  const rootRaw: string | undefined = getString(parsed, 'root');
  if (!desktopFileRowPathValid(rootRaw, true)) {
    return fileRowRequestReject('invalid-root');
  }
  const root: string = rootRaw !== undefined ? rootRaw : '';
  const pathRaw: string | undefined = getString(parsed, 'path');
  if (!desktopFileRowPathValid(pathRaw, kind === 'cancel')) {
    return fileRowRequestReject('invalid-path');
  }
  const path: string = pathRaw !== undefined ? pathRaw : '';
  const isDirRaw: boolean | undefined = getBoolean(parsed, 'isDir');
  if (isDirRaw === undefined) {
    return fileRowRequestReject('invalid-is-dir');
  }
  const isDir: boolean = isDirRaw === true;
  // 所有字段都来自上方已收窄的局部变量；重新序列化，绝不透传页面原文或额外字段。
  const canonical: string = '{"kind":' + JSON.stringify(kind) +
    ',"leaseId":' + JSON.stringify(leaseId) +
    ',"sessionId":' + JSON.stringify(sessionId) +
    ',"root":' + JSON.stringify(root) +
    ',"path":' + JSON.stringify(path) +
    ',"isDir":' + (isDir ? 'true' : 'false') + '}';
  if (canonical.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES ||
    desktopFileRowUtf8Bytes(canonical) > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowRequestReject('canonical-limit');
  }
  const accepted: DesktopFileRowRequestCheck = {
    ok: true, code: 'ok', raw: canonical, kind: kind, leaseId: leaseId, sessionId: sessionId
  };
  return accepted;
}

/** 校验 `fileRowInvoke(json)` 载荷并重建规范 JSON（仅 leaseId / requestId / actionId 白名单字段）。 */
export function desktopFileRowInvokeCheck(raw: string): DesktopFileRowInvokeCheck {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowInvokeReject('payload-limit');
  }
  if (desktopFileRowUtf8Bytes(raw) > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowInvokeReject('payload-limit');
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return fileRowInvokeReject('invalid-json');
  }
  const leaseRaw: string | undefined = getString(parsed, 'leaseId');
  if (!desktopFileRowIdValid(leaseRaw)) {
    return fileRowInvokeReject('invalid-lease-id');
  }
  const leaseId: string = leaseRaw !== undefined ? leaseRaw : '';
  const requestRaw: string | undefined = getString(parsed, 'requestId');
  if (!desktopFileRowIdValid(requestRaw)) {
    return fileRowInvokeReject('invalid-request-id');
  }
  const requestId: string = requestRaw !== undefined ? requestRaw : '';
  const actionRaw: string | undefined = getString(parsed, 'actionId');
  if (!desktopFileRowIdValid(actionRaw)) {
    return fileRowInvokeReject('invalid-action-id');
  }
  const actionId: string = actionRaw !== undefined ? actionRaw : '';
  const canonical: string = '{"leaseId":' + JSON.stringify(leaseId) +
    ',"requestId":' + JSON.stringify(requestId) +
    ',"actionId":' + JSON.stringify(actionId) + '}';
  if (canonical.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES ||
    desktopFileRowUtf8Bytes(canonical) > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) {
    return fileRowInvokeReject('canonical-limit');
  }
  const accepted: DesktopFileRowInvokeCheck = {
    ok: true, code: 'ok', raw: canonical, leaseId: leaseId, requestId: requestId, actionId: actionId
  };
  return accepted;
}

/**
 * 校验页面经既有 compatPush 进入的 file-row 信封并重建规范 JSON。
 * 只接受 `kind === dshm-file-row-v1`：同模式下 settings 信封在这里直接 invalid-kind 拒绝。
 * rows 至多 4 条、每条为 JSON 对象且规范 JSON UTF-8 ≤12 KiB；整条信封 ≤64 KiB。
 */
export function desktopFileRowEnvelopeCheck(raw: string, expectedSessionId: string): DesktopFileRowEnvelopeCheck {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES) {
    return fileRowEnvelopeReject('payload-limit');
  }
  if (desktopFileRowUtf8Bytes(raw) > DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES) {
    return fileRowEnvelopeReject('payload-limit');
  }
  if (!desktopFileRowSessionIdValid(expectedSessionId)) {
    return fileRowEnvelopeReject('session-invalid');
  }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) {
    return fileRowEnvelopeReject('invalid-json');
  }
  const kindRaw: string | undefined = getString(parsed, 'kind');
  if (kindRaw !== DESKTOP_FILE_ROW_ENVELOPE_KIND) {
    return fileRowEnvelopeReject('invalid-kind');
  }
  const eventRaw: string | undefined = getString(parsed, 'event');
  if (eventRaw !== 'ready' && eventRaw !== 'rows' && eventRaw !== 'result' && eventRaw !== 'overlay') {
    return fileRowEnvelopeReject('invalid-event');
  }
  const event: string = eventRaw === 'overlay' ? 'overlay' :
    (eventRaw === 'rows' ? 'rows' : (eventRaw === 'result' ? 'result' : 'ready'));
  const sessionRaw: string | undefined = getString(parsed, 'sessionId');
  if (!desktopFileRowSessionIdValid(sessionRaw)) {
    return fileRowEnvelopeReject('invalid-session');
  }
  const sessionId: string = sessionRaw !== undefined ? sessionRaw : '';
  if (sessionId !== expectedSessionId) {
    return fileRowEnvelopeReject('session-mismatch');
  }
  const leaseRaw: string | undefined = getString(parsed, 'leaseId');
  // ready 信封在页面尚未持有 lease 时以空串占位（仍要求字段存在且为字符串）；
  // rows / result 必须携带有效 leaseId，避免不同 lease 的回包串线。
  const leaseAllowedEmpty: boolean = event === 'ready' && leaseRaw === '';
  if (leaseRaw === undefined || (!leaseAllowedEmpty && !desktopFileRowIdValid(leaseRaw))) {
    return fileRowEnvelopeReject('invalid-lease-id');
  }
  const leaseId: string = leaseRaw !== undefined ? leaseRaw : '';
  let requestId: string = '';
  if (getField(parsed, 'requestId') !== undefined) {
    const rawRequestId: string | undefined = getString(parsed, 'requestId');
    if (!desktopFileRowIdValid(rawRequestId)) {
      return fileRowEnvelopeReject('invalid-request-id');
    }
    requestId = rawRequestId !== undefined ? rawRequestId : '';
  }
  // overlay 必须绑定到某次具体 invoke 的 requestId；缺少则不可接纳（避免串到其他调用）。
  if (event === 'overlay' && requestId.length === 0) {
    return fileRowEnvelopeReject('overlay-missing-request-id');
  }
  let overlayVisible: boolean = false;
  let overlayInteractive: boolean = false;
  let overlayCloseRequested: boolean = false;
  if (event === 'overlay') {
    const rawVisible: boolean | undefined = getBoolean(parsed, 'overlayVisible');
    const rawInteractive: boolean | undefined = getBoolean(parsed, 'overlayInteractive');
    const rawClose: boolean | undefined = getBoolean(parsed, 'overlayCloseRequested');
    if (rawVisible === undefined || rawInteractive === undefined || rawClose === undefined) {
      return fileRowEnvelopeReject('invalid-overlay');
    }
    overlayVisible = rawVisible === true;
    overlayInteractive = rawInteractive === true;
    overlayCloseRequested = rawClose === true;
  }
  const rowsFieldPresent: boolean = getField(parsed, 'rows') !== undefined;
  const rowsOut: string[] = [];
  let rowCount: number = 0;
  if (rowsFieldPresent) {
    const rowsArray: Object[] | undefined = getArray(parsed, 'rows');
    if (rowsArray === undefined) {
      return fileRowEnvelopeReject('invalid-rows');
    }
    if (rowsArray.length > DESKTOP_FILE_ROW_MAX_ROWS) {
      return fileRowEnvelopeReject('rows-limit');
    }
    if (event !== 'rows' && rowsArray.length > 0) {
      return fileRowEnvelopeReject('rows-event-mismatch');
    }
    for (let i = 0; i < rowsArray.length; i++) {
      const row: Object = rowsArray[i];
      if (!isRecord(row)) {
        return fileRowEnvelopeReject('invalid-row');
      }
      const rowCheck: DesktopFileRowRowCanonical = fileRowCanonicalJson(row);
      if (!rowCheck.ok || rowCheck.raw.length === 0) {
        return fileRowEnvelopeReject(rowCheck.code.length > 0 ? rowCheck.code : 'invalid-row');
      }
      rowsOut.push(rowCheck.raw);
      rowCount += 1;
    }
  }
  if (event === 'rows' && !rowsFieldPresent) {
    return fileRowEnvelopeReject('rows-missing');
  }
  let hasResultOk: boolean = false;
  let resultOk: boolean = false;
  if (getField(parsed, 'ok') !== undefined) {
    const rawOk: boolean | undefined = getBoolean(parsed, 'ok');
    if (rawOk === undefined) {
      return fileRowEnvelopeReject('invalid-ok');
    }
    hasResultOk = true;
    resultOk = rawOk === true;
  }
  let error: string = '';
  if (getField(parsed, 'error') !== undefined) {
    const rawError: string | undefined = getString(parsed, 'error');
    if (rawError === undefined || rawError.length > DESKTOP_FILE_ROW_MAX_ERROR_CHARS) {
      return fileRowEnvelopeReject('invalid-error');
    }
    error = rawError !== undefined ? rawError : '';
  }
  if (event === 'result' && !hasResultOk && error.length === 0) {
    return fileRowEnvelopeReject('result-missing-outcome');
  }
  // 只重建白名单字段；rows 已逐条重新序列化，页面额外的顶层字段一律丢弃。
  let canonical: string = '{"kind":' + JSON.stringify(DESKTOP_FILE_ROW_ENVELOPE_KIND) +
    ',"event":' + JSON.stringify(event) +
    ',"sessionId":' + JSON.stringify(sessionId) +
    ',"leaseId":' + JSON.stringify(leaseId);
  if (requestId.length > 0) {
    canonical += ',"requestId":' + JSON.stringify(requestId);
  }
  if (event === 'rows') {
    canonical += ',"rows":[' + rowsOut.join(',') + ']';
  }
  if (event === 'overlay') {
    canonical += ',"overlayVisible":' + (overlayVisible ? 'true' : 'false') +
      ',"overlayInteractive":' + (overlayInteractive ? 'true' : 'false') +
      ',"overlayCloseRequested":' + (overlayCloseRequested ? 'true' : 'false');
  }
  if (hasResultOk) {
    canonical += ',"ok":' + (resultOk ? 'true' : 'false');
  }
  if (error.length > 0) {
    canonical += ',"error":' + JSON.stringify(error);
  }
  canonical += '}';
  if (canonical.length > DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES ||
    desktopFileRowUtf8Bytes(canonical) > DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES) {
    return fileRowEnvelopeReject('canonical-limit');
  }
  const accepted: DesktopFileRowEnvelopeCheck = {
    ok: true,
    code: 'ok',
    raw: canonical,
    event: event,
    sessionId: sessionId,
    leaseId: leaseId,
    requestId: requestId,
    rowCount: rowCount,
    resultOk: resultOk,
    hasResultOk: hasResultOk,
    error: error,
    overlayVisible: overlayVisible,
    overlayInteractive: overlayInteractive,
    overlayCloseRequested: overlayCloseRequested
  };
  return accepted;
}

/**
 * 在 Native 已认证同一文档 / 同会话 / 精确 mode 内，由快照 `fileRowReady:true`
 * 合成与页面 push ready 完全同形的规范 ready 信封，供父层只接收一次可验证握手。
 */
export function desktopFileRowReadyEnvelope(sessionId: string): DesktopFileRowEnvelopeCheck {
  if (!desktopFileRowSessionIdValid(sessionId)) {
    return fileRowEnvelopeReject('invalid-session-id');
  }
  const candidate: string = '{"kind":' + JSON.stringify(DESKTOP_FILE_ROW_ENVELOPE_KIND) +
    ',"event":"ready","sessionId":' + JSON.stringify(sessionId) + ',"leaseId":""}';
  return desktopFileRowEnvelopeCheck(candidate, sessionId);
}