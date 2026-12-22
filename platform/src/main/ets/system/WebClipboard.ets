/**
 * Web 输入框的原生剪贴板桥：文字 / HTML / 图片。
 *
 * ArkWeb 自带的上下文菜单粘贴依赖 READ_PASTEBOARD 运行时授权和 Web 内核焦点；
 * 在平板壳里两者都不可靠——菜单一点，Web 控件就失去焦点，未授权时内核还静默忽略。
 * 这里由原生侧读取系统剪贴板，再通过合成 ClipboardEvent 交回官方输入框自己的
 * paste 路由（Lexical PASTE_COMMAND / document 级 file intake），不改上游代码。
 *
 * 图片走官方已有的 file intake：把 PixelMap 编码为 PNG，再作为 ClipboardEvent
 * 的 File item 注入。文字同时携带 text/plain 与 text/html；官方编辑器读纯文本，
 * 普通输入框在未接管合成事件时回退到 execCommand('insertText')。
 */

import { pasteboard } from '@kit.BasicServicesKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import type { PermissionRequestResult, Permissions } from '@kit.AbilityKit';
import { image } from '@kit.ImageKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { Environment, fileIo as fs, fileUri } from '@kit.CoreFileKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/webclipboard';
const GRANTED_CODE: number = 0;
const PASTE_PERMISSION: Permissions = 'ohos.permission.READ_PASTEBOARD';

/** 一次粘贴要送进 Web 的内容；空字符串表示该类型不存在。 */
export interface WebClipboardPayload {
  text: string;
  html: string;
  imageBase64: string;
  imageMime: string;
  imageName: string;
  /** 本次读剪贴板的 MIME/记录摘要，仅用于原生诊断落盘。 */
  diag: string;
  /** text / html / image / text+image 等，仅供原生日志判断。 */
  kind: string;
}

function emptyPayload(): WebClipboardPayload {
  return {
    text: '',
    html: '',
    imageBase64: '',
    imageMime: '',
    imageName: '',
    diag: '',
    kind: 'empty'
  };
}

/** 从文件头识别常见图片格式；剪贴板的 raw record 不一定自带标准 image/* MIME。 */
function sniffImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return 'image/jpeg';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) {
    return 'image/bmp';
  }
  return '';
}

function imageNameForMime(mime: string): string {
  if (mime === 'image/jpeg') { return 'clipboard.jpg'; }
  if (mime === 'image/gif') { return 'clipboard.gif'; }
  if (mime === 'image/webp') { return 'clipboard.webp'; }
  if (mime === 'image/bmp') { return 'clipboard.bmp'; }
  return 'clipboard.png';
}

interface ClipboardUriBytes {
  buffer: ArrayBuffer | undefined;
  note: string;
}

/**
 * 桌面/文件管理器「复制图片文件」给的是 text/uri（如 file://docs/storage/Users/.../a.jpg），
 * 不是 PixelMap 也不是 raw image record。这里按候选路径尝试读取：
 * ① file://docs URI 本身（系统授权可直达文档提供方）；
 * ② FileUri.path 的路径；
 * ③ 把 /storage/Users/currentUser/ 虚拟路径映射到 Environment 的用户文档目录。
 * 仅接受 ≤32MB 的普通文件，读到后由调用方按文件头确认确实是图片。
 */
function readClipboardImageUri(uri: string): ClipboardUriBytes {
  let note: string = '';
  const candidates: Array<string> = [];
  try {
    const p: string = new fileUri.FileUri(uri).path;
    if (p.length > 0 && p !== uri) { candidates.push(p); }
  } catch (e) {
    note += 'path-miss;';
  }
  candidates.push(uri);
  const virtualPrefix: string = '/storage/Users/currentUser/';
  const existing: number = candidates.length;
  for (let i: number = 0; i < existing; i++) {
    const at: number = candidates[i].indexOf(virtualPrefix);
    if (at >= 0) {
      try {
        const docs: string = Environment.getUserDocumentDir();
        if (docs.length > 0) {
          candidates.push(`${docs}/${candidates[i].substring(at + virtualPrefix.length)}`);
        }
      } catch (eDocs) {
        note += 'docs-miss;';
      }
    }
  }
  for (let c: number = 0; c < candidates.length; c++) {
    let file: fs.File | undefined = undefined;
    try {
      file = fs.openSync(candidates[c], fs.OpenMode.READ_ONLY);
      const st: fs.Stat = fs.statSync(file.fd);
      const size: number = st.size;
      if (size <= 0 || size > 32 * 1024 * 1024) {
        note += `c${c}:size=${size};`;
        continue;
      }
      const buffer: ArrayBuffer = new ArrayBuffer(size);
      const read: number = fs.readSync(file.fd, buffer);
      if (read > 0) {
        note += `c${c}:ok=${read};`;
        return { buffer: read === size ? buffer : buffer.slice(0, read), note: note };
      }
      note += `c${c}:empty;`;
    } catch (eRead) {
      const err = eRead as Error;
      note += `c${c}:miss=${err.message};`;
    } finally {
      if (file !== undefined) {
        try { fs.closeSync(file); } catch (eClose) { /* 已关闭 */ }
      }
    }
  }
  return { buffer: undefined, note: note };
}

/** 申请 READ_PASTEBOARD 运行时权限（仅用户点「粘贴」时调用）。 */
export async function requestClipboardReadPermission(ctx: common.Context): Promise<boolean> {
  try {
    const atManager = abilityAccessCtrl.createAtManager();
    const result: PermissionRequestResult =
      await atManager.requestPermissionsFromUser(ctx, [PASTE_PERMISSION]);
    return result.authResults.length > 0 && result.authResults[0] === GRANTED_CODE;
  } catch (err) {
    const e = err as Error;
    hilog.warn(DOMAIN, TAG, 'request READ_PASTEBOARD failed: %{public}s', e.message);
    return false;
  }
}

/**
 * 读取系统剪贴板并转成可供 Web 注入的载荷。
 * 失败（权限、空剪贴板、不支持的 MIME）返回空载荷，不抛异常。
 */
export async function readWebClipboardPayload(): Promise<WebClipboardPayload> {
  const payload: WebClipboardPayload = emptyPayload();
  let pixelMap: image.PixelMap | undefined = undefined;
  let diag: string = '';
  try {
    const data: pasteboard.PasteData = await pasteboard.getSystemPasteboard().getData();
    const mimes: Array<string> = data.getMimeTypes();
    diag = `mimes=${mimes.join('|')} records=${data.getRecordCount()}`;

    if (mimes.indexOf(pasteboard.MIMETYPE_TEXT_PLAIN) >= 0
      || mimes.indexOf(pasteboard.MIMETYPE_TEXT_HTML) >= 0) {
      try {
        const text: string = data.getPrimaryText();
        if (text.length > 0) { payload.text = text; }
      } catch (err) {
        // 主记录不是纯文本时忽略。
      }
      try {
        const html: string = data.getPrimaryHtml();
        if (html.length > 0) { payload.html = html; }
      } catch (err) {
        // 主记录不是 HTML 时忽略。
      }
    }

    // 先试标准 PixelMap（即使 mime 列表里没有字面量 pixelMap，有些复制源只填了 image/*）。
    try {
      const primaryPm: image.PixelMap | undefined = data.getPrimaryPixelMap();
      if (primaryPm !== undefined) { pixelMap = primaryPm; }
    } catch (err) {
      diag += ' primary-px-miss';
    }

    /*
     * 逐条扫记录：文字/HTML/PixelMap 之外，鸿蒙图库/浏览器/截图常把图片原始编码放在
     * record.data（MIME→ArrayBuffer）。只读 pixelMap 会把这种剪贴板误判空。这里直接读
     * PNG/JPEG/GIF/WebP/BMP 原始字节转 base64；没有标准 MIME 时按文件头识别。
     */
    const count: number = data.getRecordCount();
    for (let i: number = 0; i < count; i++) {
      try {
        const rec: pasteboard.PasteDataRecord = data.getRecord(i);
        let recMime: string = '';
        try { recMime = rec.mimeType !== undefined ? rec.mimeType : ''; } catch (eMime) { /* 无 MIME */ }
        diag += ` r${i}:${recMime}`;
        if (payload.text.length === 0 && rec.plainText !== undefined && rec.plainText.length > 0) {
          payload.text = rec.plainText;
        }
        if (payload.html.length === 0 && rec.htmlText !== undefined && rec.htmlText.length > 0) {
          payload.html = rec.htmlText;
        }
        if (pixelMap === undefined && rec.pixelMap !== undefined) {
          pixelMap = rec.pixelMap;
        }
        let recUri: string = '';
        try { recUri = rec.uri !== undefined ? rec.uri : ''; } catch (eUri) { /* 无 URI */ }
        if (recUri.length > 0) {
          diag += ` uri=${recUri.slice(0, 96)}`;
        }
        if (payload.imageBase64.length === 0) {
          try {
            const raw: Record<string, ArrayBuffer> = rec.data;
            if (raw !== undefined && raw !== null) {
              const keys: Array<string> = Object.keys(raw);
              if (keys.length > 0) { diag += ` data=${keys.join(',')}`; }
              for (let k: number = 0; k < keys.length; k++) {
                const key: string = keys[k];
                const buf: ArrayBuffer | undefined = raw[key];
                if (buf === undefined || buf.byteLength === 0) { continue; }
                const view: Uint8Array = new Uint8Array(buf);
                let detected: string = sniffImageMime(view);
                if (detected.length === 0 && key.indexOf('image/') === 0) { detected = key; }
                if (detected.length > 0 && payload.imageBase64.length === 0) {
                  payload.imageBase64 = new util.Base64Helper().encodeToStringSync(view);
                  payload.imageMime = detected;
                  payload.imageName = imageNameForMime(detected);
                  diag += ` raw-image=${detected}:${buf.byteLength}`;
                }
              }
            }
          } catch (errRaw) {
            diag += ' raw-miss';
          }
        }
        if (payload.imageBase64.length === 0 && recUri.length > 0) {
          const byUri: ClipboardUriBytes = readClipboardImageUri(recUri);
          diag += ` uri-read=${byUri.note}`;
          if (byUri.buffer !== undefined) {
            const uriBytes: Uint8Array = new Uint8Array(byUri.buffer);
            const uriMime: string = sniffImageMime(uriBytes);
            if (uriMime.length > 0) {
              payload.imageBase64 = new util.Base64Helper().encodeToStringSync(uriBytes);
              payload.imageMime = uriMime;
              payload.imageName = imageNameForMime(uriMime);
              diag += ` uri-image=${uriMime}:${byUri.buffer.byteLength}`;
            } else {
              diag += ' uri-not-image';
            }
          }
        }
      } catch (err) {
        diag += ` r${i}-unreadable`;
      }
    }
  } catch (err) {
    const e = err as Error;
    payload.diag = diag + ` getData-error=${e.message}`;
    payload.kind = 'empty';
    hilog.warn(DOMAIN, TAG, 'getData failed: %{public}s', e.message);
    return payload;
  }

  if (payload.imageBase64.length === 0 && pixelMap !== undefined) {
    let packer: image.ImagePacker | undefined = undefined;
    try {
      packer = image.createImagePacker();
      const options: image.PackingOption = { format: 'image/png', quality: 100 };
      const buffer: ArrayBuffer = await packer.packToData(pixelMap, options);
      payload.imageBase64 = new util.Base64Helper().encodeToStringSync(new Uint8Array(buffer));
      payload.imageMime = 'image/png';
      payload.imageName = 'clipboard.png';
    } catch (err) {
      const e = err as Error;
      hilog.warn(DOMAIN, TAG, 'encode clipboard image failed: %{public}s', e.message);
    } finally {
      if (packer !== undefined) {
        try { await packer.release(); } catch (err) { /* 已释放 */ }
      }
      try { await pixelMap.release(); } catch (err) { /* 已被系统回收 */ }
    }
  } else if (pixelMap !== undefined) {
    try { await pixelMap.release(); } catch (err) { /* 已被系统回收 */ }
  }

  let kinds: string = '';
  if (payload.text.length > 0) { kinds += 'text'; }
  if (payload.html.length > 0) { kinds += (kinds.length > 0 ? '+' : '') + 'html'; }
  if (payload.imageBase64.length > 0) { kinds += (kinds.length > 0 ? '+' : '') + 'image'; }
  payload.kind = kinds.length > 0 ? kinds : 'empty';
  payload.diag = diag;
  if (payload.kind !== 'empty') {
    hilog.info(DOMAIN, TAG, 'clipboard kind=%{public}s text=%{public}d html=%{public}d image=%{public}d',
      payload.kind, payload.text.length, payload.html.length, payload.imageBase64.length);
  }
  return payload;
}

/**
 * document-start 注入：记住最后的可编辑焦点并暴露 __DSHM_WEB_PASTE__.paste。
 * 原生右键菜单/系统编辑菜单点击时 Web 控件可能已失焦，因此不只看 activeElement。
 * 所有事件都只在页面存在时按文档加载一次；动态新增的输入框自动适用。
 */
export const WEB_CLIPBOARD_PASTE_SHIM_JS: string = `(function () {
  if (globalThis.__DSHM_WEB_PASTE__) { return; }
  var lastEditable = null;
  function ownsPaste(el) {
    if (!el || el.nodeType !== 1) { return false; }
    var tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      return el.disabled !== true && el.readOnly !== true;
    }
    return el.isContentEditable === true;
  }
  function findEditable(node) {
    var el = node && node.nodeType === 1 ? node : (node && node.parentElement ? node.parentElement : null);
    while (el) {
      if (ownsPaste(el)) { return el; }
      el = el.parentElement;
    }
    return null;
  }
  function deepActive() {
    var el = document.activeElement;
    try {
      while (el && el.shadowRoot && el.shadowRoot.activeElement) { el = el.shadowRoot.activeElement; }
    } catch (e) { /* 无权访问的 shadow root */ }
    return el;
  }
  function remember(node) {
    var el = findEditable(node);
    if (el !== null) { lastEditable = el; }
  }
  document.addEventListener('focusin', function (e) { remember(e.target); }, true);
  document.addEventListener('pointerdown', function (e) {
    if (e.button === undefined || e.button === 0) { remember(e.target); }
  }, true);
  document.addEventListener('keydown', function (e) { remember(e.target); }, true);
  function toBytes(b64) {
    var bin = atob(String(b64 || ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { bytes[i] = bin.charCodeAt(i); }
    return bytes;
  }
  function transfer(p) {
    var dt = new DataTransfer();
    var text = typeof p.text === 'string' ? p.text : '';
    var html = typeof p.html === 'string' ? p.html : '';
    if (text.length === 0 && html.length > 0) { text = plainFromHtml(html); }
    if (text.length > 0) { dt.setData('text/plain', text); }
    if (html.length > 0) { dt.setData('text/html', html); }
    if (typeof p.imageBase64 === 'string' && p.imageBase64.length > 0) {
      var name = typeof p.imageName === 'string' && p.imageName.length > 0 ? p.imageName : 'clipboard.png';
      var mime = typeof p.imageMime === 'string' && p.imageMime.length > 0 ? p.imageMime : 'image/png';
      dt.items.add(new File([toBytes(p.imageBase64)], name, { type: mime }));
    }
    return dt;
  }
  function editable() {
    var el = deepActive();
    if (ownsPaste(el)) { return el; }
    if (lastEditable !== null && lastEditable.isConnected) { return lastEditable; }
    return null;
  }
  function plainFromHtml(html) {
    try {
      var box = document.createElement('div');
      box.innerHTML = html;
      return box.textContent || '';
    } catch (e) { return ''; }
  }
  function paste(p) {
    var dt;
    try { dt = transfer(p); } catch (e) {
      return 'transfer-error:' + (e && e.message ? e.message : 'unknown');
    }
    var target = editable();
    var text = typeof p.text === 'string' ? p.text : '';
    if (text.length === 0 && typeof p.html === 'string') { text = plainFromHtml(p.html); }
    var ev = null;
    try {
      ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
    } catch (e2) { ev = null; }
    var prevented = false;
    if (ev !== null && ev.clipboardData) {
      try {
        if (target !== null) {
          target.focus({ preventScroll: true });
          target.dispatchEvent(ev);
        } else {
          document.dispatchEvent(ev);
        }
        prevented = ev.defaultPrevented === true;
      } catch (e3) { prevented = false; }
    }
    var fallback = '';
    if (!prevented && text.length > 0 && target !== null) {
      try {
        target.focus({ preventScroll: true });
        fallback = document.execCommand('insertText', false, text) ? 'insertText' : 'insert-failed';
      } catch (e4) { fallback = 'insert-exception'; }
    }
    var hasImage = typeof p.imageBase64 === 'string' && p.imageBase64.length > 0;
    return 'prevented=' + (prevented ? '1' : '0')
      + ' target=' + (target !== null ? String(target.tagName || '') : 'none')
      + ' text=' + text.length + ' image=' + (hasImage ? '1' : '0')
      + (fallback.length > 0 ? ' fallback=' + fallback : '');
  }
  globalThis.__DSHM_WEB_PASTE__ = { paste: paste };
})();`

/** 生成调用 document-start 垫片的一段一次性 runJavaScript 源码。 */
export function buildWebClipboardPasteScript(payload: WebClipboardPayload): string {
  return `(function () {
  try {
    var api = globalThis.__DSHM_WEB_PASTE__;
    if (!api || typeof api.paste !== 'function') { return 'no-shim'; }
    return String(api.paste(${JSON.stringify(payload)}));
  } catch (e) {
    return 'exception:' + (e && e.message ? e.message : 'unknown');
  }
})()`;
}
