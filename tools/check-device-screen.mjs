// 真实截图/窗口协议解析，HDC 和图像编解码使用内存桩。不会连接设备或保存图像。
import assert from 'node:assert/strict';
import { createDeviceScreen, exitButtonRects } from '../hostcore/app/dshm-device-screen.cjs';

const app = 'demo0 0 315 21 1 102 0 120 0 [ 300 300 2000 1400 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const ball = 'DshFloatingBall 0 112 30 1 102 0 122 0 [ 1600 1200 300 160 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const mic = 'dshmdebug1 0 4112 244 1 102 0 121 0 [ 2677 1228 76 76 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const desktop = 'SCBDesktop5 0 123 8 2001 1 0 2 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
// GEM-W00 电脑模式，DSHM 主窗口下沿正好止于 Dock 上沿。
const dshm = 'dshmdebug0 0 46565 145 1 1 0 118 0 [ 0 78 3000 1793 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const dock = 'SCBSmartDock7 0 9975 12 2116 1 0 902 0 [ 0 1871 3000 129 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const bottom = 'SCBSmartDockMask6 0 9975 11 2116 1 0 901 0 [ 0 1990 3000 11 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
const table = [
  desktop,
  'SCBGestureBack20 0 123 25 2111 1 0 4102 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
  'SCBScreenLock14 0 123 19 2110 1 0 -1 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
  app, ball, 'Focus window: 21',
].join('\r\n');
const detail = [
  'WindowName: demo0', 'DisplayId: 0', 'WinId: 21', 'Pid: 315', 'Type: 1', 'Mode: 102', 'Flag: 0',
  'IsVisible: true', 'isRSVisible: true', 'Focusable: true', 'isPrivacyMode: false',
  'WindowRect: [ 300, 300, 2000, 1400 ]', 'scaleX: 1', 'scaleY: 1', 'Offset: [ 0, 0 ]', 'ParentWindowId: 0',
].join('\n');
const scope = { bundle: 'demo.ui', onDispatch: () => assert.fail('读取不应登记为输入') };

function fullScreen(frame) {
  assert.equal(frame.ok, true, frame.code);
  assert.deepEqual([frame.left, frame.top, frame.spanX, frame.spanY], [0, 0, 3000, 2000]);
  assert.deepEqual([frame.width, frame.height], [1280, 856]);
}

function pixelAt(image, x, y) {
  return image.bytes[(image.width * y + x) * 3];
}

function fixture() {
  const state = { table, detail, pid: '315', calls: [], images: [], encoded: '/9j/2Q==' };
  function sharp(bytes, options) {
    let raw = options.raw;
    let size = raw || state.size;
    const image = {
      metadata() { return { ...state.size, format: 'jpeg' }; },
      clone() { return sharp(bytes, options); },
      resize(width, height, opts) {
        if (opts.fit === 'fill') size = { width, height };
        else if (opts.fit === 'inside') assert.ok(Math.max(size.width, size.height) <= 1284);
        return this;
      },
      extract(box) { state.crop = box; size = box; return this; },
      removeAlpha() { return this; }, toColourspace() { return this; }, raw() { return this; },
      greyscale() { this.gray = true; return this; },
      jpeg() { this.jpegOutput = true; return this; },
      async toBuffer() {
        const { width, height } = size;
        if (this.jpegOutput) {
          state.images.push({ bytes, width, height });
          return { data: Buffer.from([255, 216, 1, 255, 217]), info: { width, height } };
        }
        const channels = this.gray ? 1 : 3;
        return { info: { width, height, channels }, data: Buffer.alloc(width * height * channels, 73) };
      },
    };
    return image;
  }
  const io = createDeviceScreen({ loadSharp: () => sharp, getExitRect: () => state.exitRect,
    observe: async () => assert.fail('全屏取图不应读取控件树'), async runShell(_port, cmd, opts) {
    state.calls.push(cmd);
    state.readMarkedAsWrite ||= !!opts.onDispatch;
    const capture = /snapshot_display -w (\d+) -h (\d+)/.exec(cmd);
    const out = [];
    if (capture) {
      state.size = { width: Number(capture[1]), height: Number(capture[2]) };
      state.onCapture?.();
      out.push('process: display 0, file type: jpeg, width: 3000, height: 2000',
        'DSHM_SAMPLE', state.encoded, 'DSHM_WINDOWS');
    }
    if (cmd.includes("'-a'")) out.push(state.table);
    if (cmd.includes('echo DSHM_DETAIL')) out.push('DSHM_DETAIL');
    if (cmd.includes("'-w ")) out.push(state.detail);
    if (cmd.includes('echo DSHM_PID')) out.push('DSHM_PID', state.pid);
    return { ok: true, output: out.join('\r\n') };
  } });
  return { state, ...io };
}

{
  const api = fixture();
  api.state.table += '\nsoftKeyboard1 0 13281 9 2105 102 0 3902 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0 0 ]';
  assert.equal((await api.focusScreen(5010, scope)).keyboard, true);
  fullScreen(await api.captureScreen(5010, scope));
  assert.equal(pixelAt(api.state.images[0], 400, 790), 73);
  assert.equal(api.state.calls.some(c => c.includes('dumpLayout')), false);
}
console.log('OK  键盘弹出时仍返回全屏和键盘区域，无额外控件树读取');

{
  const api = fixture(), { state } = api;
  const frame = await api.captureScreen(5010, scope);
  assert.equal(frame.ok, true, frame.code);
  assert.equal(frame.bundle, 'demo.ui');
  assert.equal(frame.window, '21');
  assert.equal(frame.masked, true);
  assert.equal(frame.samples.length, 60000);
  assert.deepEqual([frame.w, frame.h], [3000, 2000]);
  assert.equal(frame.samples[300 * 40 + 40], 73);
  assert.equal(frame.samples[300 * 125 + 165], 0);
  assert.equal(frame.samples[300 * 10 + 10], 0);
  fullScreen(frame);
  assert.deepEqual(state.crop, { left: 0, top: 0, width: 1280, height: 856 });
  assert.ok(Buffer.isBuffer(frame.image));
  assert.equal(pixelAt(state.images[0], 0, 0), 73);
  assert.equal(pixelAt(state.images[0], 740, 550), 0, '成图中也要遮住悬浮球');
  assert.equal(state.readMarkedAsWrite, false);
  const cmds = state.calls.filter(c => c.includes('snapshot_display'));
  assert.equal(cmds.length, 1, '同次截图复用缩小采样，不再发第二次截图');
  assert.match(cmds[0], /umask 077; trap .*dshm_screen_[0-9a-f]{32}\.jpeg.*EXIT/);
  assert.match(cmds[0], /toybox rm -f .* && echo && echo DSHM_WINDOWS/);
  const count = state.calls.length;
  const now = await api.focusScreen(5010, { ...scope, window: frame.window });
  assert.equal(state.calls.length, count + 1);
  assert.equal(now.geometry, frame.geometry);
  assert.deepEqual(now.ballRects, frame.ballRects);
  assert.equal(now.image, undefined);
  const small = await api.sampleScreen(5010, scope);
  assert.equal(small.geometry, frame.geometry);
  assert.deepEqual(small.samples, frame.samples);
  assert.equal(small.image, undefined);
}
console.log('OK  同一张原图生成全屏 JPEG 与焦点窗口小图，排除悬浮球，三种读取的几何一致');

{
  const api = fixture(), { state } = api;
  const opts = { ...scope, window: '21' };
  assert.equal((await api.captureScreen(5010, opts)).window, '21');
  assert.equal(state.calls.length, 2, '同窗回图合并窗口表与详情查询');
  state.table = table.replace(' 21 1 102 ', ' 22 1 102 ').replace('Focus window: 21', 'Focus window: 22');
  state.detail = detail.replace('WinId: 21', 'WinId: 22');
  assert.equal((await api.captureScreen(5010, opts)).window, '22');
  assert.equal(state.calls.length, 5, '导航后重新查询新窗口详情');
  assert.ok(state.calls[3].includes("'-w 22'"));
  assert.equal((await api.focusScreen(5010, opts)).ok, false);
  const region = { left: 400, top: 500, right: 800, bottom: 900 };
  assert.equal((await api.captureScreen(5010, { ...opts, region })).ok, false);
  assert.equal(state.images.length, 2);
}
console.log('OK  同窗口回图少一次往返，切窗后可看全图，旧局部坐标失效');

{
  const api = fixture();
  api.state.table = table.replace('300 300 2000 1400', '300 300 50 50');
  const frame = await api.captureScreen(5010, scope);
  assert.ok(frame.ok && frame.image);
  assert.equal(frame.samples, undefined);
  assert.equal((await api.sampleScreen(5010, scope)).code, 'screen_region');
}
console.log('OK  小窗口摘要不足不妨碍正常截图');

{
  const api = fixture();
  const region = { left: 400, top: 500, right: 800, bottom: 900 };
  const frame = await api.captureScreen(5010, { ...scope, region });
  assert.equal(frame.ok, true, frame.code);
  assert.deepEqual([frame.left, frame.top, frame.spanX, frame.spanY], [400, 500, 400, 400]);
  assert.deepEqual([frame.width, frame.height], [400, 400]);
  assert.equal(api.state.images[0].bytes[0], 73, '区域以外的球不应涂到区域内');
  assert.ok(api.state.calls.some(c => c.includes('snapshot_display -w 3000 -h 2000')));
  for (const patch of [{ left: -1 }, { right: 3001 }, { bottom: 2001 }, { bottom: NaN }, { right: 400 }, { top: '500' }]) {
    const result = await api.captureScreen(5010, { region: { ...region, ...patch } });
    assert.equal(result.ok, false);
  }
  assert.equal(api.state.calls.filter(c => c.includes('snapshot_display')).length, 1);
}
console.log('OK  局部放大使用物理坐标，越界或无效区域不截屏');

{
  const api = fixture(), { state } = api;
  state.table = [desktop, dshm, dock, bottom, mic, 'Focus window: 145'].join('\n');
  state.detail = 'WinId: 145\nPid: 46565\nisPrivacyMode: false';
  state.exitRect = { left: 10, right: 160, top: 790, bottom: 828, vw: 1500, vh: 860 };
  const frame = await api.captureScreen(5010);
  fullScreen(frame);
  const [image] = state.images;
  assert.equal(pixelAt(image, 64, 829), 73, 'DSHM 左下方 Dock 可见');
  assert.equal(pixelAt(image, 64, 854), 0, '仅底部遮罩保持遮盖');
  assert.equal(pixelAt(image, 1155, 540), 0, '语音小窗仍遮盖');
  assert.equal(pixelAt(image, 64, 760), 0, '退出开关遮盖');
  assert.equal(pixelAt(image, 176, 760), 73, '开关旁的内容仍可见');
  assert.deepEqual(frame.exitRects, [{ left: 17, top: 1728, right: 323, bottom: 1810 }]);
  assert.deepEqual(exitButtonRects(state.table, state.exitRect), frame.exitRects);
  const focus = await api.focusScreen(5010, { window: frame.window });
  assert.deepEqual(focus.exitRects, frame.exitRects);
  assert.equal(focus.ballRects.length, 1);
  const region = { left: 0, top: 1871, right: 600, bottom: 2000 };
  const zoom = await api.captureScreen(5010, { window: frame.window, region });
  assert.equal(zoom.ok, true, zoom.code);
  assert.deepEqual([zoom.left, zoom.top, zoom.spanX, zoom.spanY], [0, 1871, 600, 129]);
  assert.deepEqual([zoom.width, zoom.height], [600, 129]);
  assert.equal(pixelAt(state.images[1], 225, 50), 73);
  assert.equal(pixelAt(state.images[1], 225, 127), 0);
  assert.deepEqual(exitButtonRects(state.table + '\n' + app.replace('300 300 2000 1400', '0 0 3000 2000'),
    state.exitRect), [], '其他应用覆盖 DSHM 时不屏蔽其相同坐标');
}
console.log('OK  GEM-W00 任务栏可见并可独立放大，仅遮盖底部遮罩、悬浮球和退出开关');

{
  const shell = [desktop, dock, bottom, ball].join('\n');
  const desktopDetail = 'WinId: 8\nPid: 123\nisPrivacyMode: false';
  for (const focus of ['', '\nFocus window: 0']) {
    const api = fixture(), { state } = api;
    state.table = shell + focus;
    state.detail = desktopDetail;
    const frame = await api.captureScreen(5010);
    fullScreen(frame);
    assert.equal(frame.window, '8');
    assert.equal(state.calls.filter(c => c.includes("'-w 8'")).length, 2, '取图前后都要核对桌面详情');
    assert.equal(pixelAt(state.images[0], 500, 825), 73);
    assert.equal(pixelAt(state.images[0], 740, 550), 0);
    assert.equal((await api.focusScreen(5010, { window: '8' })).geometry, frame.geometry);
  }
  for (const [windows, info = desktopDetail, options = {}] of [
    [shell, desktopDetail, scope], [shell + '\n' + app], [dock],
    [shell + '\n' + desktop.replace(' 123 8 ', ' 123 9 ')],
    [shell, desktopDetail.replace('false', 'true')], [shell, detail],
    [shell + '\nSCBScreenLock14 0 123 19 2110 1 0 800 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0 0 ]'],
  ]) {
    const api = fixture();
    api.state.table = windows;
    api.state.detail = info;
    api.state.pid = '123';
    assert.equal((await api.captureScreen(5010, options)).ok, false);
    assert.equal(api.state.calls.some(c => c.includes('snapshot_display')), false);
  }
  const late = fixture();
  late.state.table = shell;
  late.state.detail = desktopDetail;
  late.state.onCapture = () => { late.state.detail = desktopDetail.replace('false', 'true'); };
  assert.equal((await late.captureScreen(5010)).ok, false);
  assert.equal(late.state.images.length, 0);
}
console.log('OK  无焦点只接受唯一且没有应用占用的桌面，保留包名、锁屏、隐私及归属限制');

{
  const api = fixture();
  api.state.table = table.replace('300 300 2000 1400', '0 78 3000 1793') + '\n' + mic;
  api.state.detail = detail.replace('300, 300, 2000, 1400', '0, 78, 3000, 1793');
  const current = await api.focusScreen(5010, scope);
  assert.ok(current.ballRects.some(r => r.left === 2677 && r.top === 1228 && r.right === 2753 && r.bottom === 1304));
  const shot = await api.captureScreen(5010, scope);
  assert.equal(shot.ok, true, shot.code);
  assert.equal(shot.samples[126 * 300 + 270], 0);
  api.state.table = api.state.table.replace('Focus window: 21', 'Focus window: 244');
  assert.equal((await api.focusScreen(5010)).ok, false);
}
console.log('OK  语音小窗作为遮挡区域，不能作为操控目标');

{
  // GEM-W00 的全屏窗口，系统底部的矩形超出显示边界一个像素。
  const api = fixture();
  const top = 'SCBGestureBar55 0 9975 65 2109 1 0 819 0 [ 0 0 3000 17 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
  api.state.table = table.replace('300 300 2000 1400', '0 0 3000 2000') + '\n' + top;
  api.state.detail = detail.replace('300, 300, 2000, 1400', '0, 0, 3000, 2000');
  api.state.onCapture = () => {
    api.state.table = api.state.table.replace(top, bottom) +
      '\nUnknownOverlay 0 212 200 1234 102 0 900 0 [ 900 900 200 100 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
  };
  const result = await api.captureScreen(5010, scope);
  assert.equal(result.ok, true, result.code);
  const { bytes, width, height } = api.state.images[0];
  const pixel = (x, y) => bytes[3 * (width * y + x)];
  assert.equal(pixel(25, 1), 0);
  assert.equal(pixel(25, height - 2), 0);
  assert.equal(pixel(428, 405), 0);
  assert.equal(pixel(25, 25), 73);
  assert.equal(pixel(550, 405), 73);
  assert.equal(result.ballRects.length, 1, '普通遮罩不参与悬浮球避让');
  assert.equal(result.samples[95 * 300 + 100], 0);
  assert.equal(api.state.calls.filter(c => c.includes('snapshot_display')).length, 1);
}
console.log('OK  全屏手势条、Dock 底部遮罩及未知上层区域仅局部遮挡，截图前后出现都能取图');

{
  const api = fixture();
  api.state.table = table.replace('demo0', 'Popup').replace(' 21 1 102 0 ', ' 21 1001 102 1 ');
  api.state.pid = '315 316';
  api.state.detail = 'WinId: 21\nPid: 315\nisPrivacyMode: false\nParentWindowId: 11';
  assert.ok((await api.captureScreen(5010, scope)).ok, '普通弹窗和非关键详情缺失不影响取图');
  api.state.table = table + '\n' + app.replace('demo0', 'Popup').replace(' 21 ', ' 22 ').replace(' 120 ', ' 121 ');
  assert.ok((await api.captureScreen(5010, scope)).ok, '同应用弹窗可见');
  api.state.table = table.replace(app, app.replace('[ 1 1 0.5 0.5 ]', '[ 0.9 1 0.5 0.5 ]'));
  const shot = await api.captureScreen(5010, scope);
  assert.ok(shot.ok);
  fullScreen(shot);
  assert.equal(shot.samples[300 * 45 + 35], 0, '缩放后的焦点区域以外不影响摘要');
  assert.equal(shot.samples[300 * 45 + 45], 73);
}
console.log('OK  多进程、同应用弹窗、缩放和详情附加字段不再拦截');

for (const mutate of [
  s => { s.pid = '316'; },
  s => { s.table = table.replace('Focus window: 21', 'Focus window: 19'); },
  s => { s.table = table.replace('SCBScreenLock14 0 123 19 2110 1 0 -1', 'SCBScreenLock14 0 123 19 2110 1 0 800'); },
  s => { s.table = table.replace('demo0', 'PasswordInput'); },
  s => { s.detail = detail.replace('isPrivacyMode: false', 'isPrivacyMode: true'); },
  s => { s.detail = detail.replace('isPrivacyMode: false', ''); },
  s => { s.detail = detail.replace('WinId: 21', 'WinId: 18'); },
  s => { s.detail = detail.replace('Pid: 315', 'Pid: 500'); },
]) {
  const api = fixture();
  mutate(api.state);
  assert.equal((await api.focusScreen(5010, scope)).ok, false);
  assert.equal((await api.captureScreen(5010, scope)).ok, false);
  assert.equal(api.state.calls.some(c => c.includes('snapshot_display')), false);
  const late = fixture();
  late.state.onCapture = () => mutate(late.state);
  assert.equal((await late.captureScreen(5010, scope)).ok, false);
  assert.equal(late.state.images.length, 0);
}
console.log('OK  锁屏、隐私窗和窗口归属不符时不返回图像');

{
  const api = fixture();
  assert.equal((await api.captureScreen(5010, { bundle: "a'; echo bad" })).ok, false);
  assert.equal(api.state.calls.length, 0);
  api.state.encoded = 'invalid';
  const failed = await api.captureScreen(5010, scope);
  assert.deepEqual(failed, { ok: false, code: 'screen_image' });
  const controller = new AbortController();
  api.state.onCapture = () => controller.abort();
  const aborted = await api.captureScreen(5010, { ...scope, signal: controller.signal });
  assert.deepEqual(aborted, { ok: false, code: 'screen_cancelled' });
  assert.equal(api.state.images.length, 0);
}
console.log('OK  非法包名不会进入命令，图片损坏和取消时只返回固定错误');
