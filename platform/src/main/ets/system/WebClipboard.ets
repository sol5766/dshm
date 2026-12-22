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

/**
 * document-start 全局滚动条：ArkWeb 原生滚动条在合成器层先吃掉 pointerdown，只加宽
 * CSS 视觉并不能让它真正可拖。因此隐藏原生 ::-webkit-scrollbar，给每个确实可滚的
 * 容器铺右侧/底部透明命中层并自绘 thumb；拖动由 pointermove 换算 scrollTop/scrollLeft。
 * 滚动/按住时 thumb 加粗、空闲 650ms 缩回；静态/动态容器由事件驱动扫描补齐，
 * 周期节拍静止时只回收断连覆盖层（避免每拍 querySelectorAll('*')），到兜底节拍才全量遍历。
 */
export const WEB_TOUCH_SCROLLBAR_SHIM_JS: string = `(function () {
  if (globalThis.__DSHM_TOUCH_SCROLLBAR__) { return; }
  var ACTIVE_ATTR = 'data-dshm-scrollbar-active';
  var STYLE_ID = 'dshm-touch-scrollbar-style';
  var IDLE_MS = 650;
  var ACTIVE_WIDTH = '14px';
  var HIT_SLOP = 24;
  var active = null;
  var hovered = null;
  var pressed = false;
  var drag = null;
  var idleTimer = 0;
  var overlays = [];
  var refreshTimer = 0;
  var sizeObserver = null;
  /* 布局在两次周期扫描之间发生过变化（滚动 / 悬停 / 缩放 / ResizeObserver 标记）：
     周期回调解锁全量 DOM 扫描；静止无变化时只做断连覆盖层回收，避免每拍 querySelectorAll('*')。 */
  var layoutDirty = false;
  var idleScanTicks = 0;
  /* 静止兜底：即使没有任何事件，每隔 N 个周期仍做一次全量扫描，补上事件漏报的新滚动容器。 */
  var FULL_SCAN_EVERY = 5;
  try {
    if (typeof ResizeObserver === 'function') {
      sizeObserver = new ResizeObserver(function (entries) {
        layoutDirty = true;
        var rootChanged = false;
        for (var i = 0; i < entries.length; i++) {
          var target = entries[i].target;
          if (target === document.documentElement || target === document.body) { rootChanged = true; break; }
        }
        if (rootChanged) {
          refreshOverlays();
        } else {
          for (var j = 0; j < entries.length; j++) { refreshHost(entries[j].target); }
        }
      });
    }
  } catch (eObserver) { sizeObserver = null; }
  function ensureStyle() {
    if (document.getElementById(STYLE_ID) !== null) { return; }
    var host = document.head || document.documentElement;
    if (!host) { return; }
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = '[' + ACTIVE_ATTR + ']::-webkit-scrollbar{width:' + ACTIVE_WIDTH
      + ' !important;height:' + ACTIVE_WIDTH + ' !important}'
      + '[' + ACTIVE_ATTR + ']::-webkit-scrollbar-thumb{background:var(--dsh-scrollbar-thumb-hover,'
      + 'var(--dsw-alias-scrollbar-hover-l1,rgba(127,127,127,.62))) !important}'
      /* 原生滚动条在合成器层先吃输入，DOM 无法在它上方收到 pointerdown。隐藏原生绘制，
         由覆盖层里的自绘 thumb 负责视觉 + 命中，真正滚动仍改容器的 scrollTop/scrollLeft。 */
      + '::-webkit-scrollbar{width:0 !important;height:0 !important;display:none !important}';
    host.appendChild(style);
  }
  function rootOf(el) {
    if (!el) { return null; }
    return el.nodeType === 1 ? el : (el.documentElement || null);
  }
  function clearActive() {
    var old = active;
    if (active !== null) {
      try { active.removeAttribute(ACTIVE_ATTR); } catch (e) { /* 节点已移除 */ }
    }
    active = null;
    pressed = false;
    drag = null;
    if (idleTimer !== 0) { clearTimeout(idleTimer); idleTimer = 0; }
    if (old !== null) { updateOverlayVisual(old); }
  }
  function scheduleIdle() {
    if (idleTimer !== 0) { clearTimeout(idleTimer); }
    idleTimer = setTimeout(function () {
      idleTimer = 0;
      if (!pressed) { clearActive(); }
    }, IDLE_MS);
  }
  function activate(el) {
    el = rootOf(el);
    if (el === null) { return; }
    if (active !== el) {
      if (active !== null) {
        try { active.removeAttribute(ACTIVE_ATTR); } catch (e) { /* 节点已移除 */ }
      }
      active = el;
      try { active.setAttribute(ACTIVE_ATTR, '1'); } catch (e2) { active = null; return; }
    }
    if (!pressed) { scheduleIdle(); }
    updateOverlayVisual(el);
  }
  function scrollable(el) {
    if (!el || el.nodeType !== 1) { return false; }
    return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  }
  function hitScrollbar(el, x, y) {
    try {
      if (!scrollable(el)) { return null; }
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      var bl = parseFloat(cs.borderLeftWidth) || 0;
      var br = parseFloat(cs.borderRightWidth) || 0;
      var bt = parseFloat(cs.borderTopWidth) || 0;
      var bb = parseFloat(cs.borderBottomWidth) || 0;
      var vw = el.offsetWidth - bl - br - el.clientWidth;
      var hh = el.offsetHeight - bt - bb - el.clientHeight;
      var lx = x - r.left - bl;
      var ly = y - r.top - bt;
      /* ArkWeb 是悬浮滚动条：offsetWidth-clientWidth 常常是 0，并没有可占用的槽宽。
         命中区必须有独立的最小抓取宽度（24 CSS px），否则只能点中视觉 5px 的细线。 */
      var hitW = Math.max(vw, HIT_SLOP);
      var hitH = Math.max(hh, HIT_SLOP);
      var vEnd = el.clientWidth + Math.max(vw, 0);
      var hEnd = el.clientHeight + Math.max(hh, 0);
      if (el.scrollHeight > el.clientHeight + 1
        && lx >= vEnd - hitW - 0.5 && lx <= vEnd + 0.5
        && ly >= 0 && ly <= el.clientHeight + hh) {
        return {
          el: el, axis: 'y', local: ly, trackStart: y - ly,
          trackSize: el.clientHeight, scrollSize: el.scrollHeight, position: el.scrollTop
        };
      }
      if (el.scrollWidth > el.clientWidth + 1
        && ly >= hEnd - hitH - 0.5 && ly <= hEnd + 0.5
        && lx >= 0 && lx <= el.clientWidth + vw) {
        return {
          el: el, axis: 'x', local: lx, trackStart: x - lx,
          trackSize: el.clientWidth, scrollSize: el.scrollWidth, position: el.scrollLeft
        };
      }
    } catch (e) { /* 非 HTMLElement / 已移除 */ }
    return null;
  }
  /*
   * 仅把 ::-webkit-scrollbar 加宽并不会扩大 ArkWeb 真正可拖动的滑块命中区，
   * 所以这里自己接管按住后的 pointermove：按滚动容器的轨道/视口/内容长度算出
   * 滑块（thumb）位置，再用指针位移换算 scrollTop/scrollLeft。点到滑块上保持
   * 抓取偏移；点到轨道空白处则把滑块中心移到指针下再继续拖。
   */
  function startScrollDrag(hit, e) {
    var view = hit.trackSize;
    var maxScroll = hit.scrollSize - hit.trackSize;
    if (view <= 0 || maxScroll <= 0) { return; }
    var thumb = Math.max(24, view * view / hit.scrollSize);
    if (thumb > view) { thumb = view; }
    var travel = view - thumb;
    var thumbTop = travel > 0 ? hit.position / maxScroll * travel : 0;
    var grab = hit.local - thumbTop;
    if (grab < 0 || grab > thumb) { grab = thumb / 2; }
    drag = {
      el: hit.el, axis: hit.axis, pointerId: e.pointerId, trackStart: hit.trackStart,
      trackSize: view, maxScroll: maxScroll, thumb: thumb, grab: grab
    };
  }
  function moveScrollDrag(e) {
    if (drag === null) { return; }
    if (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) { return; }
    var pos = drag.axis === 'y' ? e.clientY : e.clientX;
    if (typeof pos !== 'number' || !isFinite(pos)) { return; }
    var travel = drag.trackSize - drag.thumb;
    if (travel <= 0) { return; }
    var thumbTop = pos - drag.trackStart - drag.grab;
    if (thumbTop < 0) { thumbTop = 0; }
    if (thumbTop > travel) { thumbTop = travel; }
    var next = thumbTop / travel * drag.maxScroll;
    try {
      if (drag.axis === 'y') {
        drag.el.scrollTop = next;
      } else {
        drag.el.scrollLeft = next;
      }
    } catch (eSet) { /* 容器在拖动中被移除 */ }
    updateOverlayVisual(drag.el);
  }
  /*
   * 原生滚动条的 pointerdown 在 ArkWeb 合成器层就被消费，DOM/ArkUI onTouch 都收不到。
   * 隐藏原生条后，给每个确实可滚的容器在右侧/底部铺 pointer-events:auto 的命中层，
   * 层里的自绘 thumb 同时负责视觉与命中；输入先落到页面 DOM，再由同一套拖动逻辑滚动。
   */
  function axisScrolls(el, axis) {
    try {
      var dims = axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
      if (!dims) { return false; }
      var cs = getComputedStyle(el);
      var overflow = axis === 'y' ? cs.overflowY : cs.overflowX;
      if (el === document.scrollingElement) { return overflow !== 'hidden' && overflow !== 'clip'; }
      return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay';
    } catch (e) { return false; }
  }
  function placeOverlay(el, node, axis) {
    try {
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      var bl = parseFloat(cs.borderLeftWidth) || 0;
      var br = parseFloat(cs.borderRightWidth) || 0;
      var bt = parseFloat(cs.borderTopWidth) || 0;
      var bb = parseFloat(cs.borderBottomWidth) || 0;
      var vw = el.offsetWidth - bl - br - el.clientWidth;
      var hh = el.offsetHeight - bt - bb - el.clientHeight;
      var st = node.style;
      if (r.width <= 0 || r.height <= 0 || el.clientWidth <= 0 || el.clientHeight <= 0) {
        st.display = 'none';
        return;
      }
      if (axis === 'y') {
        var right = r.left + bl + el.clientWidth + Math.max(vw, 0);
        var hitW = Math.max(vw, HIT_SLOP);
        st.left = (right - hitW) + 'px';
        st.top = (r.top + bt) + 'px';
        st.width = hitW + 'px';
        st.height = el.clientHeight + 'px';
        var vThumb = node.__dshmScrollThumb;
        if (vThumb) {
          var vLen = Math.max(24, el.clientHeight * el.clientHeight / el.scrollHeight);
          if (vLen > el.clientHeight) { vLen = el.clientHeight; }
          var vTravel = Math.max(0, el.clientHeight - vLen);
          var vMax = Math.max(1, el.scrollHeight - el.clientHeight);
          var vPos = Math.max(0, Math.min(vTravel, el.scrollTop / vMax * vTravel));
          var vWidth = (active === el || hovered === el) ? 12 : 8;
          var vt = vThumb.style;
          vt.top = vPos + 'px';
          vt.left = 'auto';
          vt.right = '0px';
          vt.width = vWidth + 'px';
          vt.height = vLen + 'px';
        }
      } else {
        var bottom = r.top + bt + el.clientHeight + Math.max(hh, 0);
        var hitH = Math.max(hh, HIT_SLOP);
        st.left = (r.left + bl) + 'px';
        st.top = (bottom - hitH) + 'px';
        st.width = (el.clientWidth + Math.max(vw, 0)) + 'px';
        st.height = hitH + 'px';
        var hThumb = node.__dshmScrollThumb;
        if (hThumb) {
          var hLen = Math.max(24, el.clientWidth * el.clientWidth / el.scrollWidth);
          if (hLen > el.clientWidth) { hLen = el.clientWidth; }
          var hTravel = Math.max(0, el.clientWidth - hLen);
          var hMax = Math.max(1, el.scrollWidth - el.clientWidth);
          var hPos = Math.max(0, Math.min(hTravel, el.scrollLeft / hMax * hTravel));
          var hHeight = (active === el || hovered === el) ? 12 : 8;
          var ht = hThumb.style;
          ht.left = hPos + 'px';
          ht.top = 'auto';
          ht.bottom = '0px';
          ht.width = hLen + 'px';
          ht.height = hHeight + 'px';
        }
      }
      st.display = 'block';
    } catch (ePlace) {
      try { node.style.display = 'none'; } catch (eHide) { /* 已移除 */ }
    }
  }
  function ensureOverlay(el, axis) {
    var key = axis === 'y' ? '__dshmScrollOverlayY' : '__dshmScrollOverlayX';
    var node = el[key];
    if (!node || node.isConnected === false) {
      node = document.createElement('div');
      node.setAttribute('data-dshm-scroll-hit', axis);
      node.__dshmScrollHost = el;
      node.__dshmScrollAxis = axis;
      node.__dshmScrollOverlay = true;
      node.style.cssText = 'position:fixed;z-index:2147483647;background:transparent;'
        + 'pointer-events:auto;touch-action:none;-webkit-user-select:none;user-select:none;'
        + 'margin:0;padding:0;border:0;';
      var parent = document.body || document.documentElement;
      if (!parent) { return; }
      var thumb = document.createElement('div');
      thumb.__dshmScrollThumb = true;
      thumb.style.cssText = 'position:absolute;pointer-events:none;border-radius:999px;'
        + 'background:var(--dsh-scrollbar-thumb-hover,var(--dsw-alias-scrollbar-hover-l1,rgba(127,127,127,.62)));'
        + 'transition:width .22s cubic-bezier(.22,.61,.36,1),height .22s cubic-bezier(.22,.61,.36,1),'
        + 'background .18s ease;will-change:width,height;';
      node.appendChild(thumb);
      node.__dshmScrollThumb = thumb;
      node.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'touch') { return; }
        hovered = el;
        updateOverlayVisual(el);
      });
      node.addEventListener('pointerleave', function () {
        if (hovered === el) {
          hovered = null;
          updateOverlayVisual(el);
          scheduleRefresh();
        }
      });
      parent.appendChild(node);
      el[key] = node;
      overlays.push({ host: el, axis: axis, node: node });
    }
    observeLayout(el);
    placeOverlay(el, node, axis);
  }
  function observeLayout(el) {
    if (sizeObserver === null || !el) { return; }
    if (el.__dshmScrollSizeObserved === true) { return; }
    try {
      sizeObserver.observe(el);
      el.__dshmScrollSizeObserved = true;
    } catch (eObserve) { /* 非 Element / 已卸载 */ }
  }
  function updateOverlayVisual(el) {
    if (!el) { return; }
    try {
      if (el.__dshmScrollOverlayY) { placeOverlay(el, el.__dshmScrollOverlayY, 'y'); }
      if (el.__dshmScrollOverlayX) { placeOverlay(el, el.__dshmScrollOverlayX, 'x'); }
    } catch (eVisual) { /* 节点已卸载 */ }
  }
  function refreshHost(el) {
    if (!el || el.nodeType !== 1 || el.__dshmScrollOverlay === true) { return; }
    try {
      var engaged = isEngaged(el);
      if (axisScrolls(el, 'y') || (engaged && el.__dshmScrollOverlayY)) {
        ensureOverlay(el, 'y');
      } else if (el.__dshmScrollOverlayY) {
        el.__dshmScrollOverlayY.style.display = 'none';
      }
      if (axisScrolls(el, 'x') || (engaged && el.__dshmScrollOverlayX)) {
        ensureOverlay(el, 'x');
      } else if (el.__dshmScrollOverlayX) {
        el.__dshmScrollOverlayX.style.display = 'none';
      }
    } catch (eHost) { /* 节点移除/布局切换 */ }
  }
  function engaged() { return active !== null || hovered !== null || drag !== null || pressed; }

  function pruneOverlays() {
    for (var i = overlays.length - 1; i >= 0; i--) {
      var item = overlays[i];
      if (!item.host.isConnected || !item.node.isConnected) {
        try { item.node.parentElement.removeChild(item.node); } catch (eRemove) { /* 已移除 */ }
        if (hovered === item.host) { hovered = null; }
        overlays.splice(i, 1);
      }
    }
  }

  function refreshOverlays() {
    try {
      pruneOverlays();
      if (typeof document.querySelectorAll !== 'function') { return; }
      var all = document.querySelectorAll('*');
      for (var j = 0; j < all.length; j++) { refreshHost(all[j]); }
    } catch (eRefresh) { /* 布局切换/节点移除中：下个节拍重试 */ }
  }

  /* 周期节拍：静止时只回收断连覆盖层；有交互 / 布局脏标记 / 到兜底全量扫描节拍才遍历 DOM。 */
  function periodicTick() {
    pruneOverlays();
    if (engaged() || layoutDirty || idleScanTicks >= FULL_SCAN_EVERY) {
      layoutDirty = false;
      idleScanTicks = 0;
      refreshOverlays();
    } else {
      idleScanTicks++;
    }
  }
  function scheduleRefresh() {
    if (refreshTimer !== 0) { return; }
    if (typeof requestAnimationFrame === 'function') {
      refreshTimer = requestAnimationFrame(function () {
        refreshTimer = 0;
        refreshOverlays();
      });
    } else if (typeof setTimeout === 'function') {
      refreshTimer = setTimeout(function () {
        refreshTimer = 0;
        refreshOverlays();
      }, 16);
    }
  }
  function isEngaged(el) {
    return el === active || el === hovered || (drag !== null && drag.el === el);
  }
  /*
   * 官方宽表格（.md-table-wide）在 hover 前是 overflow-x:hidden，靠 :hover 才切到
   * scroll 才露出横向滚动条。等 900ms 周期扫描会慢半拍：鼠标一进入候选容器就立即
   * 补上命中层；进入覆盖层后即使底层 :hover 丢失，只要 engaged 就保持层和 thumb。
   */
  function revealScrollUnderPointer(target, e) {
    if (e && e.pointerType === 'touch') { return; }
    var el = target;
    if (el && el.__dshmScrollHost) { el = el.__dshmScrollHost; }
    var depth = 0;
    while (el && el.nodeType === 1 && depth < 48) {
      depth++;
      try {
        if (axisScrolls(el, 'y')) { ensureOverlay(el, 'y'); }
        if (axisScrolls(el, 'x')) {
          ensureOverlay(el, 'x');
        } else if (el.scrollWidth > el.clientWidth + 1) {
          var cs = getComputedStyle(el);
          var cls = typeof el.className === 'string' ? el.className : '';
          if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && cls.indexOf('md-table-wide') >= 0) {
            ensureOverlay(el, 'x');
          }
        }
      } catch (eReveal) { /* 非布局节点/已移除 */ }
      if (el.parentElement) {
        el = el.parentElement;
      } else {
        var root = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
        el = root && root.host ? root.host : null;
      }
    }
  }
  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) { return; }
    if (drag !== null) { return; }
    var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (var i = 0; i < path.length; i++) {
      var hit = hitScrollbar(path[i], e.clientX, e.clientY);
      if (hit === null && path[i] && path[i].__dshmScrollHost) {
        hit = hitScrollbar(path[i].__dshmScrollHost, e.clientX, e.clientY);
      }
      if (hit !== null) {
        pressed = true;
        activate(hit.el);
        startScrollDrag(hit, e);
        /* 阻断原生滚动条/文字选择与自绘拖动抢同一串指针。 */
        if (e.cancelable !== false && typeof e.preventDefault === 'function') { e.preventDefault(); }
        return;
      }
    }
  }
  function onPointerMove(e) {
    if (drag === null) { return; }
    moveScrollDrag(e);
    if (e.cancelable !== false && typeof e.preventDefault === 'function') { e.preventDefault(); }
  }
  function onPointerUp(e) {
    if (!pressed) { return; }
    if (drag !== null && e && e.pointerId !== undefined && drag.pointerId !== undefined
      && e.pointerId !== drag.pointerId) { return; }
    if (drag !== null && e && typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      moveScrollDrag(e);
    }
    drag = null;
    pressed = false;
    scheduleIdle();
  }
  function onScroll(e) {
    var t = e.target;
    var el = t === document ? (document.scrollingElement || document.documentElement) : rootOf(t);
    if (el === null) { return; }
    layoutDirty = true;
    activate(el);
    scheduleRefresh();
  }
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerUp, true);
  document.addEventListener('pointerover', function (e) {
    layoutDirty = true;
    revealScrollUnderPointer(e.target, e);
  }, true);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  ensureStyle();
  document.addEventListener('DOMContentLoaded', function () {
    ensureStyle();
    observeLayout(document.documentElement);
    observeLayout(document.body);
    refreshOverlays();
  });
  observeLayout(document.documentElement);
  try {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', function () { refreshOverlays(); });
      if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', function () { refreshOverlays(); });
      }
    }
  } catch (eResize) { /* 无窗口事件环境 */ }
  try {
    if (typeof setInterval === 'function') { setInterval(periodicTick, 900); }
  } catch (eInterval) { /* 无定时器环境 */ }
  scheduleRefresh();
  globalThis.__DSHM_TOUCH_SCROLLBAR__ = {
    active: function () { return active === null ? 'none' : String(active.tagName || 'node'); },
    pressed: function () { return pressed; }
  };
})();`
