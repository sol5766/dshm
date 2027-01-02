'use strict';

// HDC 的屏幕采样、视觉定位和派发前窗口复核。原图仅在内存中解码，不交给调用方。
const { randomBytes } = require('node:crypto');
const SAMPLE_WIDTH = 300, SAMPLE_HEIGHT = 200;
const WMS = 'hidumper -s WindowManagerService -a ';
const ALL_WINDOWS = WMS + "'-a'";
const MAX_PIXELS = 16 * 1024 * 1024;
const sensitive = /password|passcode|keyguard|screenlock|lockscreen|secureinput|securitydialog|pinentry|fingerprint|biometric|authdialog|permissionmanager|payment|wallet|密码|锁屏|支付|验证码/i;
const background = /^SCB(?:ScenePanel|Desktop|Wallpaper)\d*$/;
const systemBar = /^SCB(?:SmartDock|Dock|TaskBar|StatusBar|Launcher|AppCenter|AppLauncher|Recent|MultiTask|DesktopSwitcher|GlobalSearch)\d*$/i;
const transparent = /^SCB(?:CompanionView|FormCenter|GestureBack|GestureNavBar)\d*$/;
const fail = code => ({ ok: false, code });

function validBundleFilter(filter) {
  return filter === undefined || (typeof filter === 'string' && filter.length <= 128 &&
    /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/.test(filter));
}

function clipped(a, b) {
  const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
  return left < right && top < bottom ? { left, top, right, bottom } : null;
}

function windowRow(line) {
  // WindowName DisplayId Pid WinId Type Mode Flag ZOrd Orientation [x y w h] [offset] [scale pivot]
  const m = /^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(-?\d+)\s+(-?\d+)\s+\[\s*(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s*\]\s*\[\s*(-?\d+)\s+(-?\d+)\s*\]\s*\[\s*([\d.]+)\s+([\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]$/.exec(line.trim());
  if (!m) return null;
  const [, name, display, pid, id, type, mode, flag, z, orientation] = m;
  const [x, y, w, h, dx, dy, sx, sy, px, py] = m.slice(10).map(Number);
  if (!w || !h || ![x, y, w, h, dx, dy, sx, sy, px, py].every(Number.isFinite)) return null;
  const left = x + dx + w * (1 - sx) * px, top = y + dy + h * (1 - sy) * py;
  const box = { left: Math.floor(left), top: Math.floor(top),
    right: Math.ceil(left + w * sx), bottom: Math.ceil(top + h * sy) };
  return { name, display, pid, id, type, mode, flag, z: Number(z), orientation, box,
    transformed: !!(dx || dy || sx !== 1 || sy !== 1) };
}

function floating(row) {
  if (row.name === 'DshFloatingBall' || row.type === '2145') return true;
  // 实时语音球有时是应用自己的小型自由窗。分进程时只给同名小窗遮罩，绝不当成目标。
  const { left, top, right, bottom } = row.box;
  return row.type === '1' && row.mode === '102' && right - left <= 240 && bottom - top <= 240 &&
    (row.pid === String(process.pid) || /^dshm(?:debug)?\d+$/i.test(row.name));
}

// Web 内容从窗口底部向上布局，电脑模式的原生标题栏不含在 CSS 视口内。
// 只换算本机 DSHM 的真实按钮，不把整块侧栏或下方的系统 Dock 设为禁点区。
function exitBoxes(rows, exitRect) {
  if (!exitRect) return [];
  const { left, top, right, bottom, vw, vh } = exitRect;
  const boxes = [];
  for (const r of rows) {
    if (r.z < 0 || r.type !== '1' || floating(r) ||
        (r.pid !== String(process.pid) && !/^dshm(?:debug)?\d*$/i.test(r.name))) continue;
    const b = r.box;
    const scale = Math.min((b.right - b.left) / vw, (b.bottom - b.top) / vh);
    const box = clipped(b, {
      left: Math.floor(b.left + left * scale) - 3, right: Math.ceil(b.left + right * scale) + 3,
      top: Math.floor(b.bottom - (vh - top) * scale) - 3, bottom: Math.ceil(b.bottom - (vh - bottom) * scale) + 3,
    });
    if (box && !rows.some(w => w.z > r.z && w.display === r.display && w.type === '1' &&
        w.box.left <= box.left && w.box.top <= box.top && w.box.right >= box.right && w.box.bottom >= box.bottom)) boxes.push(box);
  }
  return boxes;
}

function exitButtonRects(table, exitRect) {
  return exitRect ? exitBoxes(table.split('\n').map(windowRow).filter(r => r?.display === '0'), exitRect) : [];
}

// 全屏截图与控件树共用相同的缩放与四像素对齐。分窗尺寸不能代替整个显示屏。
function viewport(w, h, area) {
  if (!(w > 0 && h > 0 && w * h <= MAX_PIXELS)) return;
  const edge = area ? Math.max(area.right - area.left, area.bottom - area.top) : Math.max(w, h);
  const scale = Math.min(1, 1280 / edge);
  return { left: 0, top: 0, spanX: w, spanY: h, w, h,
    width: Math.ceil(w * scale / 4) * 4, height: Math.ceil(h * scale / 4) * 4 };
}

function displayViewport(table) {
  const roots = table.split('\n').map(windowRow).filter(r => r?.display === '0' && r.z >= 0 &&
    background.test(r.name) && !r.transformed && !r.box.left && !r.box.top);
  const box = roots[0]?.box;
  return box && viewport(box.right, box.bottom);
}

function screenRegion(windows, bundlePid, header, exitRect) {
  const focus = [...windows.matchAll(/^Focus window:[ \t]*(\d+)[ \t]*\r?$/gm)];
  if (focus.length > 1) return null;
  let id = focus[0]?.[1];
  const rows = windows.split('\n').map(windowRow).filter(Boolean);
  if (!id || id === '0') {
    const desktop = rows.filter(r => r.z >= 0 && /^SCBDesktop\d*$/.test(r.name));
    if (bundlePid !== undefined || desktop.length !== 1 ||
        rows.some(r => r.z >= 0 && r.type === '1' && !floating(r))) return null;
    id = desktop[0].id;
  }
  const hits = rows.filter(r => r.id === id);
  if (hits.length !== 1) return null;
  const win = hits[0], rect = win.box;
  if (win.z < 0 || (bundlePid !== undefined && !bundlePid.split(/\s+/).includes(win.pid)) ||
      sensitive.test(win.name) || win.type === '2110' || floating(win)) return null;
  const same = rows.filter(r => r.display === win.display && r.z >= 0);
  const display = header && /^process: display (\d+), file type: jpeg, width: (\d+), height: (\d+)\s*$/m.exec(header);
  if (header !== undefined && (!display || display[1] !== win.display)) return null;
  const roots = same.filter(r => background.test(r.name) && !r.transformed && !r.box.left && !r.box.top);
  const w = display ? Number(display[2]) : roots[0]?.box.right;
  const h = display ? Number(display[3]) : roots[0]?.box.bottom;
  if (!(w > 0 && h > 0 && w * h <= MAX_PIXELS)) return null;
  const displayBounds = { left: 0, top: 0, right: w, bottom: h };
  const bounds = clipped(rect, displayBounds);
  if (!bounds) return null;
  const guards = exitBoxes(same, exitRect);
  const masks = guards.slice(), balls = [];
  let keyboard = false;
  for (const r of same) {
    if (r === win || background.test(r.name) || transparent.test(r.name) || systemBar.test(r.name)) continue;
    if (r.type === '2110' || /screenlock|lockscreen|keyguard/i.test(r.name)) return null;
    const ball = floating(r);
    const box = clipped(r.box, displayBounds);
    if (!box) continue;
    if (sensitive.test(r.name)) {
      masks.push(box);
    } else if ((r.type === '2105' && /^softKeyboard\d*$/.test(r.name)) ||
        (r.type === '2134' && r.name === 'SCBKeyboardPanel')) {
      keyboard = true;
    } else if (ball || (r.z >= win.z && r.pid !== win.pid && r.type !== '1')) {
      masks.push(box);
      if (ball) balls.push(box);
    }
  }
  const geometry = [win.display, w, h, rect.left, rect.top, rect.right, rect.bottom,
    win.pid, win.mode, win.orientation].join(',');
  return { id, w, h, rect, bounds, displayBounds, masks, balls, guards, geometry, win, keyboard };
}

// 只从目标窗口详情确认归属及系统隐私位，坐标一律用窗口表计算。
function safeWindow(region, detail) {
  const fields = new Map();
  for (const line of detail.split('\n')) {
    const pair = /^(WinId|Pid|isPrivacyMode):\s*(.*)$/.exec(line.trim());
    if (!pair) continue;
    if (fields.has(pair[1])) return false;
    fields.set(pair[1], pair[2]);
  }
  return fields.get('WinId') === region.id && fields.get('Pid') === region.win.pid &&
    fields.get('isPrivacyMode') === 'false';
}

function screenSamples(gray, region) {
  const { id, w, h, rect, masks, geometry } = region;
  const sx = w / SAMPLE_WIDTH, sy = h / SAMPLE_HEIGHT;
  const samples = new Uint8Array(SAMPLE_WIDTH * SAMPLE_HEIGHT);
  const left = Math.max(3, Math.ceil(rect.left / sx) + 1);
  const top = Math.max(7, Math.ceil(rect.top / sy) + 1);
  const right = Math.min(SAMPLE_WIDTH - 3, Math.floor(rect.right / sx) - 1);
  const bottom = Math.min(SAMPLE_HEIGHT - 7, Math.floor(rect.bottom / sy) - 1);
  let valid = 0;
  // 0 表示遮罩，真实黑色映射为 1。比较相邻两帧时只使用两帧都有效的位置。
  for (let y = top; y < bottom; y++) {
    const row = y * SAMPLE_WIDTH;
    for (let i = row + left; i < row + right; i++) {
      samples[i] = gray[i] || 1;
      valid++;
    }
  }
  for (const mask of masks) {
    const x1 = Math.max(left, Math.floor(mask.left / sx) - 2);
    const x2 = Math.min(right, Math.ceil(mask.right / sx) + 2);
    const y1 = Math.max(top, Math.floor(mask.top / sy) - 2);
    const y2 = Math.min(bottom, Math.ceil(mask.bottom / sy) + 2);
    for (let y = y1; y < y2; y++) {
      const row = y * SAMPLE_WIDTH;
      for (let i = row + x1; i < row + x2; i++) {
        if (samples[i]) valid--;
        samples[i] = 0;
      }
    }
  }
  if (valid < 64) return { ok: false, code: 'screen_region' };
  return { ok: true, window: id, geometry, w, h, masked: true, samples };
}

function areaOf(region, request) {
  if (request === undefined) return region.displayBounds;
  if (!request || !['left', 'top', 'right', 'bottom'].every(k => Number.isSafeInteger(request[k]))) return null;
  const area = clipped(request, region.displayBounds);
  if (!area || Object.keys(area).some(k => request[k] !== area[k])) return null;
  return area;
}

function metadata(r, bundle) {
  return { ok: true, window: r.id, geometry: r.geometry, w: r.w, h: r.h, keyboard: r.keyboard,
    ballRects: r.balls, exitRects: r.guards, ...(bundle ? { bundle } : {}) };
}

function scopeCommand(bundle) {
  return bundle ? " && echo DSHM_PID && toybox pidof '" + bundle + "'" : '';
}

function detailCommand(id) {
  return WMS + "'-w " + id + "'";
}

function captureCommand(width, height, limit) {
  // 唯一的临时路径由宿主生成。命令只输出 base64 到内存，正常和异常退出均清理当次文件。
  const file = '/data/local/tmp/dshm_screen_' + randomBytes(16).toString('hex') + '.jpeg';
  return "umask 077; trap 'toybox rm -f " + file + "' EXIT; trap 'exit 1' HUP INT TERM; " +
    'snapshot_display -w ' + width + ' -h ' + height + ' -f ' + file + ' && test -s ' + file +
    ' && test "$(toybox wc -c < ' + file + ')" -le ' + limit +
    ' && echo DSHM_SAMPLE && toybox base64 ' + file + ' && toybox rm -f ' + file +
    " && echo && echo DSHM_WINDOWS && " + ALL_WINDOWS;
}

function imageBuffer(encoded, limit) {
  const clean = encoded.replace(/\s/g, '');
  if (!clean || clean.length > 4 * Math.ceil(limit / 3) || clean.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
  const image = Buffer.from(clean, 'base64');
  if (image[0] !== 0xff || image[1] !== 0xd8 || image.at(-2) !== 0xff || image.at(-1) !== 0xd9) return null;
  return image;
}

// 整屏保持物理原点，只有主动放大才裁剪。遮罩向外多盖一圈，以免压缩边缘留下残影。
async function screenJpeg(sharp, source, frame, area, width, height, masks) {
  const sx = width / frame.w, sy = height / frame.h;
  const left = Math.ceil(area.left * sx), top = Math.ceil(area.top * sy);
  const dx = (area.right === frame.w ? width : Math.floor(area.right * sx)) - left;
  const dy = (area.bottom === frame.h ? height : Math.floor(area.bottom * sy)) - top;
  if (dx < 4 || dy < 4) return null;
  const { data, info } = await source.extract({ left, top, width: dx, height: dy })
    .removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  if (info.width !== dx || info.height !== dy || info.channels !== 3 || data.length !== dx * dy * 3) return null;
  for (const mask of masks) {
    const x1 = Math.max(0, Math.floor(mask.left * sx) - left - 3);
    const x2 = Math.min(dx, Math.ceil(mask.right * sx) - left + 3);
    if (x2 <= x1) continue;
    const y1 = Math.max(0, Math.floor(mask.top * sy) - top - 3);
    const y2 = Math.min(dy, Math.ceil(mask.bottom * sy) - top + 3);
    for (let y = y1; y < y2; y++) data.fill(0, 3 * (y * dx + x1), 3 * (y * dx + x2));
  }
  const result = await sharp(data, { raw: { width: dx, height: dy, channels: 3 } })
    .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
  const x = Math.round(left / sx), y = Math.round(top / sy);
  return { image: result.data, width: result.info.width, height: result.info.height,
    left: x, top: y, spanX: Math.round((left + dx) / sx) - x, spanY: Math.round((top + dy) / sy) - y };
}

function createDeviceScreen({ runShell, loadSharp, getExitRect }) {
  async function shell(port, cmd, opts) {
    opts.signal?.throwIfAborted();
    const reply = await runShell(port, cmd, { ...opts, onDispatch: undefined });
    opts.signal?.throwIfAborted();
    if (!reply.ok || typeof reply.output !== 'string') throw Error('hdc_read');
    return reply.output;
  }

  async function inspect(port, opts, followFocus = false) {
    // 可选窗口提示仅用于合并两次只读请求，仍以 -a 中唯一焦点为准。
    const id = typeof opts.window === 'string' && /^\d{1,10}$/.test(opts.window) ? opts.window : null;
    const report = await shell(port, ALL_WINDOWS + (id ? ' && echo DSHM_DETAIL && ' + detailCommand(id) : '') +
      scopeCommand(opts.bundle), opts);
    const [body, pid] = report.split(/^DSHM_PID\r?$/m);
    const [table, attached] = body.split(/^DSHM_DETAIL\r?$/m);
    const frame = screenRegion(table, opts.bundle ? pid?.trim() || '' : undefined, undefined, getExitRect?.());
    if (!frame || (id && id !== frame.id && !followFocus)) return null;
    const detail = id === frame.id ? attached : await shell(port, detailCommand(frame.id), opts);
    return detail && safeWindow(frame, detail) ? frame : null;
  }

  async function read(port, opts, visual) {
    const sharp = loadSharp();
    if (typeof sharp !== 'function' || sharp.dshmSharpLoadError) return fail('screen_decoder');
    // 全屏回图包含系统任务栏和软键盘。验证仍只采样焦点窗口，不额外读取控件树。
    const before = visual ? await inspect(port, opts, opts.region === undefined) : null;
    if (visual && !before) return fail('screen_window');
    const area = visual && areaOf(before, opts.region);
    if (visual && !area) return fail('screen_region');
    // 选择足够的物理分辨率，局部放大时增大源图。小图采样只读 300×200。
    const { width, height } = visual ? viewport(before.w, before.h, area) :
      { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT };
    const limit = visual ? 5 * 1024 * 1024 : 131072;
    const cmd = captureCommand(width, height, limit) +
      (visual ? ' && echo DSHM_DETAIL && ' + detailCommand(before.id) : '') + scopeCommand(opts.bundle);
    const reply = await shell(port, cmd, opts);
    const parts = reply.split(/^DSHM_(?:SAMPLE|WINDOWS|DETAIL|PID)\r?$/m);
    if (parts.length !== 3 + Number(visual) + Number(!!opts.bundle)) return fail('screen_capture');
    const frame = screenRegion(parts[2], opts.bundle ? parts.at(-1).trim() : undefined, parts[0], getExitRect?.());
    if (!frame || (visual && (frame.id !== before.id || frame.geometry !== before.geometry || frame.keyboard !== before.keyboard ||
        !safeWindow(frame, parts[3])))) return fail('screen_window');
    const image = imageBuffer(parts[1], limit);
    if (!image) return fail('screen_image');
    const source = sharp(image, { limitInputPixels: width * height });
    let gray = source;
    if (visual) {
      const info = await source.metadata();
      if (info.width !== width || info.height !== height || info.format !== 'jpeg') return fail('screen_size');
      gray = source.clone().resize(SAMPLE_WIDTH, SAMPLE_HEIGHT, { fit: 'fill' });
    }
    const { data, info } = await gray.greyscale().raw().toBuffer({ resolveWithObject: true });
    opts.signal?.throwIfAborted();
    if (info.width !== SAMPLE_WIDTH || info.height !== SAMPLE_HEIGHT || info.channels !== 1 ||
        data.length !== SAMPLE_WIDTH * SAMPLE_HEIGHT) return fail('screen_size');
    if (visual) frame.masks.push(...before.masks.filter(b => !frame.masks.some(r =>
      r.left === b.left && r.top === b.top && r.right === b.right && r.bottom === b.bottom)));
    const sample = screenSamples(data, frame);
    if (!visual) return sample;
    const crop = await screenJpeg(sharp, source, frame, area, width, height, frame.masks);
    opts.signal?.throwIfAborted();
    if (!crop) return fail('screen_region');
    // 小窗口可能不够提取变化摘要，仍可正常查看 JPEG。
    return { ...metadata(frame, opts.bundle), ...(sample.ok ? sample : {}), ...crop };
  }

  function protect(operation) {
    return async (port, opts = {}) => {
      try {
        opts.signal?.throwIfAborted();
        if (!validBundleFilter(opts.bundle) || sensitive.test(opts.bundle || '')) return fail('screen_scope');
        return await operation(port, opts);
      } catch {
        return fail(opts.signal?.aborted ? 'screen_cancelled' : 'screen_unavailable');
      }
    };
  }
  return {
    sampleScreen: protect((port, opts) => read(port, opts, false)),
    captureScreen: protect((port, opts) => read(port, opts, true)),
    focusScreen: protect(async (port, opts) => {
      if (opts.overlaysOnly) {
        const table = await shell(port, ALL_WINDOWS, opts);
        const rows = table.split('\n').map(windowRow).filter(r => r?.display === '0' && r.z >= 0);
        return { ok: true, ballRects: rows.filter(floating).map(r => r.box), exitRects: exitBoxes(rows, getExitRect?.()) };
      }
      const current = await inspect(port, opts);
      return current ? metadata(current, opts.bundle) : fail('screen_window');
    }),
  };
}

// 方向滑动复用窗口表，不需要截屏。无焦点的桌面没有应用窗口，取唯一的桌面尺寸。
function swipeBounds(table) {
  if (/^Focus window:[ \t]*\d+/m.test(table)) return screenRegion(table)?.bounds;
  const desktops = table.split('\n').map(windowRow).filter(r => r && /^SCBDesktop\d*$/.test(r.name) &&
    !r.transformed && r.z >= 0 && !r.box.left && !r.box.top);
  return desktops.length === 1 ? desktops[0].box : undefined;
}

module.exports = { createDeviceScreen, validBundleFilter, swipeBounds, exitButtonRects, ALL_WINDOWS,
  viewport, displayViewport };
