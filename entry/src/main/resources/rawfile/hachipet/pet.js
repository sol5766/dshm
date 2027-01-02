import { GL } from './gl.js';
import { Body } from './body.js';
import { Brain, METER, GROWS, clock } from './brain.js';
import { Toy } from './toy.js';
import { sound, createSpeakingBrain } from './sound.js';
import { ui } from './ui.js';
import { noodleMesh, sitRows, shadowRows, shadowCanvas, zCanvas, zRows } from './draw.js';
import { SKINS, loadSkin, dropSkin, loadPics } from './skins.js';
import { SKITS, Skit, foamCanvas } from './skits.js';
import { LONG_ACTS } from './acts.js';
import { openDance } from './dance.js';
import { Doll, dollMesh } from './doll.js';
import { Fx, fxCanvas } from './fx.js';

const host = window.webkit?.messageHandlers?.pet ?? window.chrome?.webview;     // macOS / Windows 外壳，见 BRIDGE.md
const post = m => host?.postMessage(m);
if (!host) document.body.classList.add('preview');
const canvas = document.getElementById('c'), gl = new GL(canvas), shadow = gl.texture(shadowCanvas()), zed = gl.texture(zCanvas()), foam = gl.texture(foamCanvas()), glyphs = gl.texture(fxCanvas());

const store = { raw: k => { try { return localStorage.getItem(k); } catch { return null; } }, get: k => +store.raw(k) || 0, set: (k, v) => { try { localStorage.setItem(k, typeof v === 'string' ? v : +v); } catch { } } };
let cfg = await loadSkin(gl, store.raw('skin')).catch(() => loadSkin(gl, SKINS[0]));
let size = store.get('size') || 1, best = store.get('best'), sS, sN, body, toy, W, H;
let time = 0, happy = 0, blink = 3, tagT = 0, rec = 0, press = null, mouse = { x: -999, y: -999 }, see = false, touchT = 0, near = false;
const doll = new Doll(), fx = new Fx(); let hoverT = 0, loveT = 0, hops = 0;
const brain = createSpeakingBrain(Brain, ui.bubble, ui.removeReports);
sound.on = store.raw('muted') === '0';
brain.grow = GROWS.includes(store.raw('grow')) ? store.raw('grow') : store.get('alone') ? 'none' : 'little';     // alone 是 0.2 的"不跟着变长"

function build() {
  const old = body, on = toy?.on; W = innerWidth; H = innerHeight; const n = cfg.noodle, s = cfg.sit;
  sS = 150 * size / (s.foot - s.top); sN = sS * cfg.headRatio;                   // 两套图的头一样大
  body = new Body({ nat: (n.foot - n.pit) * sN, sitH: (s.foot - s.top) * sS, half: n.bodyW * sN / 2, head: (cfg.doll ? n.pit - n.top : n.pit) * sN, side: cfg.doll ? cfg.side * sS + 6 : n.headW * sN * .62, crown: cfg.doll ? 0 : (cfg.hang.pit - cfg.hang.top) * sN, doll: !!cfg.doll });
  brain.doll = !!cfg.doll; brain.mood = null; fx.clear(); fx.k = size;
  if (old && Math.abs(old.F.x - old.wall()) > 24) body.F.x = old.F.x; else if (old) { body.w = W; body.F.x = body.wall(old.F.x / old.w * W); } body.setWorld(W, H - 6);   // 换分辨率后，靠墙的还靠墙
  toy = new Toy(cfg.toy, 118 * size / (cfg.toy.foot - cfg.toy.ring)); if (on) toy.show(mouse.x, mouse.y);
}
addEventListener('resize', build); build();
const paw = () => (cfg.reach.pit - cfg.reach.top) * sN;
const state = () => post({ type: 'state', muted: !sound.on, follow: brain.grow !== 'none', grow: brain.grow, toy: toy.on, asleep: brain.asleep, skin: cfg.skin, size, acts: acts(), long: !cfg.doll });       // long：这套皮肤会不会变长

// ---- 命中区：告诉外壳哪里能点，其余地方鼠标直接穿过去 ----
const headBox = () => { const hw = cfg.noodle.headW * sN, h = body.dim.head, up = body.grow?.track.hanging(body.grow.L); return [body.H.x - hw / 2, up ? body.H.y - h * .2 : body.H.y - h, hw, h * 1.2]; };
function rects() {
  if (skit?.on && skit.hits) return skit.hits(body, sS);                        // 跳舞：命中框跟着身形走
  if (body.mode === 'sit') { const c = brain.asleep ? cfg.sleep : cfg.sit, h = (c.foot - c.top) * sS * body.q, w = c.bodyW * sS; return [[body.F.x - w / 2 + body.shear * h * .4, body.F.y - h, w, h]]; }      // 滑起来身子歪，框也跟着偏
  if (body.act) { const h = body.dim.head, [x, y, tx, ty] = body.act.at(body.act.L), cx = x - tx * h * .5, cy = y - ty * h * .5; return [[cx - h * .6, cy - h * .6, h * 1.2, h * 1.2]]; }      // 自己玩的时候也只有头能抓
  if (body.grow) return [headBox()];                                            // 干活时只有头能抓，身子不挡鼠标
  const bw = cfg.noodle.bodyW * sN, r = [headBox()];
  for (let i = 0; i < 6; i++) { const t = (i + .5) / 6, x = body.H.x + (body.F.x - body.H.x) * t, y = body.H.y + (body.F.y - body.H.y) * t, h = body.len / 6; r.push([x - bw / 2, y - h / 2 - 2, bw, h + 4]); }
  return r;
}
const inside = (x, y, r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
const hit = (x, y) => rects().some(r => inside(x, y, r));
let last = '', lastWant = null;
function report() {
  const r = rects().map(a => a.map(v => Math.round(v / 2) * 2)), k = JSON.stringify(r); if (k !== last) { last = k; post({ type: 'hit', rects: r }); }
  const w = toy.on ? 16 : fx.soapy ? 33 : body.mode === 'grow' ? 100 : 0; if (w !== lastWant) { lastWant = w; post({ type: 'want', pointer: w > 0, every: w }); }
  // 干活时光标碰到长身子：变透明，不挡你看东西
  let s = false; if (body.grow && !press && !hit(mouse.x, mouse.y)) { const T = body.grow.track, R = body.dim.half + 26; for (let l = 0; l < body.grow.L && !s; l += 30) { const p = T.at(l, body.grow.t); s = Math.hypot(p[0] - mouse.x, p[1] - mouse.y) < R; } }
  if (s !== see) { see = s; document.body.classList.toggle('see', s); }
}

// ---- 鼠标 ----
addEventListener('mousedown', e => {
  if (e.button || !hit(e.clientX, e.clientY)) return;
  sound.init(); touchT = 4; press = { x: e.clientX, y: e.clientY, moved: false, slept: brain.asleep, tall: !!body.grow && !body.grow.back }; brain.wake(true);
  if (!press.tall) body.grab(e.clientX, e.clientY);                             // 长着的时候：点一下是收起来，按住拖才是拎
  document.body.classList.add('grabbing'); wake();
});
addEventListener('mousemove', e => {
  mouse = { x: e.clientX, y: e.clientY }; const on = hit(mouse.x, mouse.y); document.body.classList.toggle('hover', on); if (on) hoverT = 1.5; if (toy.on) wake();
  if (cfg.doll && on && !press && body.mode === 'sit' && !skit && !brain.asleep && !toy.on && doll.rub(mouse.x, e.timeStamp / 1000)) { fx.hearts(4); body.poke(); wake(); }      // 摸头
  if (!press) return;
  if (!press.moved && Math.hypot(mouse.x - press.x, mouse.y - press.y) > 5) {
    press.moved = true; brain.home = false;                                     // 你亲手挪的：放哪儿就待哪儿
    if (press.tall) body.grab(press.x, press.y);
  }
  body.drag(mouse.x, mouse.y); wake();
});
// 人形被戳：冒两颗爱心；睡着被戳会吓醒；戳烦了扭头不理你
function poked(slept) {
  if (slept) { happy = 0; doll.feel('startle', 1.6); body.qv = 9; fx.mark('bang', 48, -2, .85, 21); }
  else if (doll.poke(performance.now() / 1000)) { happy = 0; fx.clear(); fx.mark('angry', 48, 20, 1.5, 16); ui.bubble('哼！', '别戳啦', 2.4); } else if (doll.faceT <= 0) fx.hearts(2);
}
const up = e => {
  if (!press) return;
  if (!press.moved && body.mode === 'sit') {
    happy = 1.6; body.poke();
    if (e.type === 'mouseup') { sound.hop(); if (!press.slept) sound.poked(); }
    if (cfg.doll) poked(press.slept);
  }
  // 按下时在工作才允许下拖收起。用松手时的总位移判断，上拎和横移仍是普通拖拽。
  if (press.tall) {
    const down = e.type === 'mouseup' && e.clientY - press.y > Math.max(5, Math.abs(e.clientX - press.x));
    if (!press.moved || down) brain.tuck();
  }
  press = null; body.release(); document.body.classList.remove('grabbing'); wake();
};
addEventListener('mouseup', up);
addEventListener('blur', e => { sound.cancelInteraction(); up(e); });
addEventListener('contextmenu', e => { e.preventDefault(); if (hit(e.clientX, e.clientY)) { state(); post({ type: 'menu' }); } });

// ---- 小动作 ----
let skit = null, loading = false, lastAct = '', soon = null;
const acts = () => [...(cfg.doll ? [] : Object.keys(LONG_ACTS)), ...Object.keys(cfg.skits ?? {})];      // 这套皮肤会哪些
function endSkit() { if (!skit) return; if (skit.close) { skit.close(); fx.clear(); } else for (const n in skit.tex) gl.g.deleteTexture(skit.tex[n]); skit = null; brain.busy = false; }
// 演一个：to 只对滚圈圈、弹簧步有用；full 只对跳舞有用（跳完整一段）。图用到了才加载，演完就丢，平时不占内存
async function act(name, to, full) {
  if (body.mode !== 'sit' || press || body.pull || !body.planted || skit || soon || loading || toy.on || !acts().includes(name)) return false;
  brain.wake(); lastAct = name; body.halt();
  if (LONG_ACTS[name]) {                                                        // 贴着屏幕边就先往里蹦一下，翻过去时脚才不会甩出屏幕
    const right = to === undefined ? body.F.x < W / 2 : to > body.F.x, gap = right ? body.F.x : W - body.F.x, need = LONG_ACTS[name].room * body.dim.nat;
    soon = { name, to: to ?? (right ? W : 0) }; brain.busy = true; if (gap < need) body.hopTo(body.F.x + (right ? 1 : -1) * (need - gap), 200); wake(); return true;
  }
  const now = cfg, c = cfg.skits[name]; loading = brain.busy = true;
  if (c.pack) {
    const d = await openDance(gl, now.skin, name, c, full).catch(() => null); loading = false;
    if (!d || now !== cfg || body.mode !== 'sit' || press || toy.on) { d?.close(); brain.busy = false; return false; }
    skit = d; d.need = Math.max(c.cx, c.w - c.cx) * sS + 4; brain.home = Math.abs(body.F.x - body.wall()) < 24; wake(); return true;
  }
  const pics = [...new Set(SKITS[name].keys.map(k => k[1]))];
  const tex = await loadPics(gl, now.skin, pics).catch(() => null); loading = false;
  if (!tex || now !== cfg || body.mode !== 'sit' || press) { if (tex) for (const n in tex) gl.g.deleteTexture(tex[n]); brain.busy = false; return false; }
  skit = new Skit(name, cfg.skits[name]); skit.tex = tex; skit.need = skit.cfg.bodyW * sS / 2 + 10; brain.home = Math.abs(body.F.x - body.wall()) < 24;      // 本来在墙边的，演完回墙边；你放在中间的就留在中间
   wake(); return true;
}
function pick(kind) { const l = acts().filter(n => n !== lastAct && (kind === 'any' || !LONG_ACTS[n])); if (!l.length) lastAct = ''; return l[Math.random() * l.length | 0]; }      // 只会一个的（糖猫跳舞）：隔一次跳一次

// ---- 一帧 ----
const ratio = () => body.size / body.dim.nat;
function sim(dt) {
  brain.step(dt, body, toy, paw()); if (brain.cheer) { happy = brain.cheer; brain.cheer = 0; if (cfg.doll) { doll.cheer = 2.3; fx.confetti(body.F.x, headTop()); } }
  if (skit && (body.mode !== 'sit' || body.pull?.slip || toy.on || brain.secs !== null || skit.step(dt, body, ui, cue))) endSkit();       // 被拎起来、被推着走、来活了：不演了
  if (soon && (body.mode !== 'sit' || press || body.planted)) { if (!press && body.play(soon.name, soon.to)) brain.home = true; soon = null; brain.busy = false; }
  if (brain.wants) { const n = pick(brain.wants); brain.wants = null; if (n) act(n); }
  if (toy.on) { toy.step(dt, mouse.x, mouse.y); if (toy.still > 180) window.PET.toy(false); }     // 拿出来忘了收：三分钟没动就自己收起，免得一直满帧跑
  const n = Math.max(1, Math.round(dt * 240)); for (let i = 0; i < n; i++) body.step(dt / n);
  time += dt; if (cfg.doll) feelings(dt); else if (fx.on) fx.step(dt, body.F.x, 0); hoverT -= dt; if (body.sliding) happy = Math.max(happy, .25); touchT = press || toy.on || brain.demoT >= 0 ? 4 : touchT - dt; happy -= dt; blink -= dt; tagT -= dt; rec -= dt;
  if (blink < -.17) blink = 2.4 + Math.random() * 3.6;
  const loud = touchT > 0;                                                      // 你在逗她才有音效；她自己起身、坐下、溜达都不出声
  for (const e of body.events.splice(0)) {
    if (e === 'sit') happy = Math.max(happy, .5);
    if (e === 'stop' && Math.abs(body.F.x - body.wall()) > 24) { brain.home = true; brain.hopT = 1.4; }      // 甩出去停在半路：歇一下，自己蹦回墙边，不挡着你
    if (cfg.doll) { if (e === 'land') fx.dust(body.F.x, body.floor); else if (e === 'hop' && !loud && !brain.home && doll.cheer <= 0 && ++hops % 2) fx.note(); }     // 自己溜达时哼着歌
    if (!loud) continue;
    if (e === 'sit') sound.boing(); else if (e === 'pop') { sound.pop(); sound.lifted(); }
    else if (e === 'stand') sound.pop(); else if (e === 'zip') sound.zip(); else if (e === 'hop' || e === 'bump') sound.hop();
  }
}
// ---- 人形的小特效 ----
const headTop = () => { const c = cfg.poses?.[look()] ?? cfg.sleep; return body.mode === 'sit' ? body.F.y - (c.foot - c.top) * sS * body.q : body.H.y - body.dim.head; };
const spot = (n, [u, v]) => { const c = cfg.poses[n]; return [body.F.x + (u - c.cx) * sS, body.F.y - (c.foot - v) * sS * body.q]; };       // 图上某个像素现在在屏幕哪儿
function feelings(dt) {
  if (doll.step(dt, body) === 'dizzy') { fx.dizzy = 3.6; ui.bubble('转、转圈圈……', '', 2.6); }
  if (doll.cheer > 1 && body.mode === 'sit' && body.planted && !press) body.hopTo(body.F.x, 150);
  if (brain.hug > 3.5 && (loveT -= dt) < 0) { loveT = .75; fx.hearts(1); }
  const p = time % 4.4; if (brain.mood === 'work' && p >= 3.5 && p - dt < 3.5 && doll.faceT <= 0) fx.mark(Math.random() < .3 ? 'ask' : 'dots', 48, 8, .85, 13);     // 敲累了停下来想一想
  if (fx.soapy && fx.touch(mouse.x, mouse.y)) sound.blip(900, 1700, .06, .07);
  if (fx.on) fx.step(dt, body.mode === 'sit' ? body.F.x : body.H.x, headTop());
}
const CUES = {
  pop() { const [x, y] = spot('doze', cfg.spots.nose); fx.pow(x + 12, y + 8, 6, 'drop', 90); sound.pop(); }, bang() { fx.mark('bang', 48, -2, .85, 21); }, angry() { fx.mark('angry', 48, 22, 1.1, 16); }, note() { fx.note(); },
  tap() { fx.pow(...spot('magic_a', cfg.spots.hat), 5, 'spark', 80); }, puff() { const [x, y] = spot('magic_a', cfg.spots.hat); fx.dust(x, y, 6); fx.pow(x, y, 10); sound.pop(); },
  trail() { fx.pow(body.F.x, body.F.y - body.dim.sitH * .7, 5, 'spark', 150); }, pow() { fx.pow(body.F.x, body.F.y - body.dim.sitH * .8, 10, 'spark', 190); }, soap() { fx.soap(...spot('blow', cfg.spots.wand)); },
};
// 踩着拍子冒音符：左一个右一个，每四拍一个大的
const beat = i => { const d = i % 2 ? 1 : -1, k = size; fx.add('note', body.F.x + d * (66 + Math.random() * 22) * k, skit.top(body, sS) + (34 + Math.random() * 22) * k, { vx: d * 9, vy: -36, sway: 5, r: i % 4 ? 10 : 14, rot: d * .16, life: 1.15 }); };
const cue = (n, i) => { if (n === 'beat') beat(i); else if (cfg.doll) CUES[n](); };
function look() {
  if (skit?.on) return skit.look;
  if (cfg.doll) return doll.look(body, brain, { happy, blink, time });
  if (body.mode === 'sit') return brain.hug > 0 ? 'sit_hug' : brain.asleep ? 'sit_sleep' : body.pull || happy > 0 ? 'sit_happy' : blink < 0 && cfg.tex.sit_blink ? 'sit_blink' : 'sit';     // 糖猫不眨眼：两条横线就是她的眼睛
  if (body.grow) return body.grow.back ? 'noodle_free' : body.grow.track.hanging(body.grow.L) ? 'hang' : brain.live === null && brain.demoT < 0 ? 'noodle_free' : 'noodle_work';                      // 没活干、偷偷长的时候不戴眼镜
  if (body.act) return body.act.look;
  if (body.mode === 'reach') return 'noodle_reach';
  if (body.mode === 'free') return 'noodle_free';
  return ratio() > 2 ? 'noodle_panic' : 'noodle_held';
}
const boxOf = (...m) => { let a = 1e9, b = -1e9; for (const g of m) for (const r of g) for (const p of [r[0], r[r.length - 1]]) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); } return [Math.max(0, Math.floor(a / 64) * 64), Math.min(W, Math.ceil(b / 64) * 64)]; };
function draw() {
  const l = look(), c = cfg.poses?.[l] ?? (skit?.on ? skit.cfg : l === 'sit_sleep' ? cfg.sleep : cfg.sit), dolls = toy.on && brain.hug <= 0 ? [toy.rows()] : [];
  const sit = body.mode === 'sit', wide = sit ? c.bodyW * sS * 1.05 : body.act ? body.act.wide : cfg.noodle.bodyW * sN * 2;
  const seat = sit ? sitRows(body, skit?.layers ? cfg.sit : c, sS, time, cfg.doll ? doll.rock : 0) : null, dance = sit && skit?.on && skit.layers?.(body, sS, seat, cfg.tex.sit);
  const mesh = dance ? dance.map(l => l[0]) : sit ? [seat] : cfg.doll ? [dollMesh(body, l === 'reach' ? cfg.reach : cfg.noodle, sN)] : noodleMesh(body, l === 'hang' ? cfg.hang : l === 'noodle_reach' ? cfg.reach : cfg.noodle, sN, cfg.fur), sh = shadowRows(body, wide, dance ? skit.lift(sS) : 0);
  const zs = l === 'sit_sleep' ? zRows(body.F.x + cfg.sit.bodyW * sS * .3, body.F.y - (cfg.sleep.foot - cfg.sleep.top) * sS + 2, time) : [];
  const fs = skit?.on ? skit.bubbles(body, c.bodyW * sS, (c.foot - c.top) * sS) : [], ps = fx.on ? fx.rows() : []; if (skit?.snot && skit.on) ps.push(Fx.snot(...spot(l, cfg.spots.nose), skit.snot * size));
  const [x0, x1] = boxOf(sh, ...mesh, ...dolls, ...zs.map(z => z[0]), ...fs.map(f => f[0]), ...ps.map(f => f[0])), tall = sit && !dolls.length ? Math.min(H, Math.ceil(cfg.sit.h * sS * (cfg.doll ? fx.lively || skit || !body.planted ? 3.4 : 2 : skit ? 2.2 : 1.6))) : H;   // 画布只盖住用得到的地方，省电
  gl.begin(x0, H - tall, Math.max(64, x1 - x0), tall, devicePixelRatio || 1);
  gl.mesh(shadow, sh); if (dance) for (const d of dance) gl.mesh(d[1], d[0], d[2]); else for (const m of mesh) gl.mesh((skit?.on ? skit.tex : cfg.tex)[l], m); for (const [q, a] of fs) gl.mesh(foam, q, a); for (const d of dolls) gl.mesh(cfg.tex.toy_fish, d); for (const [q, a] of ps) gl.mesh(glyphs, q, a); for (const [q, a] of zs) gl.mesh(zed, q, a);
}
let lastCrew = '', crewT = 0;
function label(dt) {
  if (cfg.doll) return dollLabel(dt);
  const G = body.grow, held = body.mode === 'held', m = (ratio() + (G?.spare ?? 0) / body.dim.nat) * METER;
  if (held) {
    if (m > best + .005) { best = m; store.set('best', best); rec = 1.2; } tagT = 1.1;
    if (ratio() > 2.05) sound.pulled();
  }
  const hang = G?.track.hanging(G.L), side = hang ? G.track.dir : body.H.x > W - 330 ? -1 : 1, x = body.H.x + side * cfg.noodle.headW * sN * .72;
  const y = Math.min(H - 60, Math.max(8, hang ? body.H.y + body.dim.head * .4 : body.H.y - body.dim.head * .75));
  // 干活时牌子平时收着：刚站起来、人数变了、光标凑到头边才亮
  const crew = brain.who; if (crew !== lastCrew) { lastCrew = crew; crewT = 6; } crewT -= dt;
  near = !!G && Math.hypot(body.H.x - mouse.x, body.H.y - mouse.y) < cfg.noodle.headW * sN * 1.1;
  if (G && !G.back) ui.tag(brain.demoT >= 0 || near || crewT > 0, x, y, side, [`${crew}  `, [clock(brain.clock)], ` · ${m.toFixed(2)} 米${near && brain.demoT < 0 ? ' · 点我收起' : ''}`]);
  else ui.tag(!body.grow && body.mode !== 'sit' && body.mode !== 'reach' && !body.act && tagT > 0, x, y, side, ['本喵 ', [m.toFixed(2)], ` 米${rec > 0 && m > .9 ? ' · 新纪录！' : ''}`]);
  if (body.mode === 'reach' || body.mode === 'held') ui.hush();                 // 玩起来就收掉旧气泡
  const top = body.mode === 'sit' ? skit?.on && skit.top ? skit.top(body, sS) : body.F.y - body.dim.sitH * body.q : body.H.y - body.dim.head;
  ui.step(dt, body.mode === 'sit' ? body.F.x : body.H.x, top, W);
}
// 人形不变长，不报米数：干活时头边挂个牌子，写谁在忙、忙了多久
function dollLabel(dt) {
  const crew = brain.mood === 'work' ? brain.who : '', side = body.F.x > W - 330 ? -1 : 1, top = headTop();       // 气泡跟着现在这张图的头顶
  if (crew !== lastCrew) { lastCrew = crew; crewT = 6; } crewT -= dt; near = hoverT > 0;
  ui.tag(!!crew && body.mode === 'sit' && (near || crewT > 0), body.F.x + side * cfg.sit.bodyW * sS * .5, body.F.y - body.dim.sitH * .8, side, [`${crew}  `, [clock(brain.clock)]]);
  if (body.mode === 'reach' || body.mode === 'held') ui.hush();
  ui.step(dt, body.mode === 'sit' ? body.F.x : body.H.x, top, W);
}
let slept = false;
function frame(dt) { for (let left = dt; left > 1e-6; left -= .25) sim(Math.min(.25, left)); draw(); label(dt); report(); if (slept !== brain.asleep) { slept = brain.asleep; state(); } }

// 省电：画面动多快就画多快。坐着喘气、站着慢慢长一秒最多挪 3 个点，8 帧就看不出断，睡着 6 帧；被逗、在跳、在收回去时满帧
let prev = performance.now(), raf = 0, timer = 0, manual = false;
const calm = () => (body.mode === 'sit' && !body.pull && body.planted && !body.wobbly && Math.abs(body.qv) < .05 || body.grow && !body.grow.back && Math.abs(body.grow.v) < 16 && body.jelly < .3) && !toy.on && !skit && !fx.lively && happy <= 0 && brain.demoT < 0;
function tick(now) {
  raf = 0; if (manual || document.hidden) return;                                // 熄屏、锁屏、躲起来：一笔都不画
  frame(Math.min(2, Math.max(.001, (now - prev) / 1000))); prev = now;          // 系统有时把定时器压到一秒一两次：时间照真的走，拆成小步算，不然她的钟会越走越慢
  if (calm()) timer = setTimeout(() => tick(performance.now()), brain.asleep ? 160 : 120); else raf = requestAnimationFrame(tick);   // 慢的时候不用 rAF：它会让屏幕时钟按 120 赫兹一直走
}
addEventListener('pagehide', () => sound.silence());
addEventListener('visibilitychange', () => {
  if (document.hidden) sound.silence();
  else { prev = performance.now(); wake(); }
});
function wake() { if (manual || raf || document.hidden) return; clearTimeout(timer); raf = requestAnimationFrame(tick); }
raf = requestAnimationFrame(tick);
let swap = 0;
async function skin(v) {
  sound.cancelInteraction();
  const n = ++swap, c = await loadSkin(gl, v); if (n !== swap) return dropSkin(gl, c);       // 连点两下只认最后一次
  endSkit();
  if (soon) {
    soon = null;
    brain.busy = false;
  }
  if (body.act) body.sitDown();
  const old = cfg;
  cfg = c;
  store.set('skin', c.skin);
  build();
  state();
  wake();
  dropSkin(gl, old);
}

window.PET = {
  get body() { return body; }, get toyNow() { return toy; }, get cfg() { return cfg; }, brain, sound,
  stopAgents(who) {
    brain.stopAgents(who);
    lastCrew = '';
    crewT = 0;
    wake();
  },
  agents(l) { brain.agents(l, Date.now() / 1000); }, pointer(x, y) { mouse = { x, y }; if (toy.on || (body.grow && see)) wake(); },
  setSize(v) { size = v; store.set('size', v); build(); state(); wake(); }, home() { if (body.mode === 'sit') { body.halt(); body.F.x = body.wall(W); body.F.y = H - 6; } wake(); }, skin,
  toy(v) { if (v) { sound.init(); toy.show(mouse.x < 0 ? W / 2 : mouse.x, mouse.y < 0 ? H / 2 : mouse.y); brain.rest = 0; } else toy.on = false; state(); wake(); },
  mute(v) { sound.on = !v; store.set('muted', v); state(); }, 
  grow(v) { if (GROWS.includes(v)) { brain.grow = v; brain.fold = null; store.set('grow', v); state(); wake(); } }, follow(v) { this.grow(v ? 'little' : 'none'); },
  user(still, watching) { const was = brain.away; brain.user(still, watching, Date.now() / 1000); if (was !== brain.away) wake(); },       // 键鼠静了几秒；在放视频 / 演示吗
  demo() { if (cfg.doll) return this.act(); endSkit(); brain.demo(); wake(); },       // 人形不会变长：来个小动作
  act(n, to) { sound.init(); touchT = 12; return act(n ?? pick('any'), to, !!n); }, get acts() { return acts(); }, get skit() { return skit; }, fx, doll,
  manual(v) { manual = v; if (!v) { prev = performance.now(); wake(); } }, frame, look, ratio,
};
sound.init(); state(); post({ type: 'ready' });
