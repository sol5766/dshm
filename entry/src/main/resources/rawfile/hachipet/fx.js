// 小特效：爱心、音符、星星、问号、怒气、彩纸、灰尘……都用代码画，拼在一张贴图里，和她画在同一张画布上
const INK = '#2b2155', S = 128, COL = 4;
const NAMES = ['heart', 'note', 'spark', 'star', 'ask', 'bang', 'angry', 'dots', 'puff', 'paper0', 'paper1', 'paper2', 'bubble', 'snot', 'drop'];
const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), pick = l => l[Math.random() * l.length | 0];

// 每个图案画在 128 的格子中间；和立绘一样：深紫粗描边 + 亮色填充 + 一点高光
const ink = (g, p, fill, w = 15) => { g.lineJoin = g.lineCap = 'round'; g.lineWidth = w; g.strokeStyle = INK; g.stroke(p); g.fillStyle = fill; g.fill(p); };
const burst = (n, R, r) => { const p = new Path2D(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n - Math.PI / 2, q = i % 2 ? r : R; p[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } p.closePath(); return p; };
const shine = (g, x, y, a = 8, b = 5) => { g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(x, y, a, b, -.7, 0, TAU); g.fill(); };
const word = (g, t, fill) => { g.font = '900 92px "PingFang SC","Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 20; g.strokeStyle = INK; g.strokeText(t, 0, 4); g.fillStyle = fill; g.fillText(t, 0, 4); };
const round = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };
const ART = {
  heart(g) { ink(g, new Path2D('M0 40C-62 -2 -44 -46 -20 -42C-8 -40 -2 -30 0 -22C2 -30 8 -40 20 -42C44 -46 62 -2 0 40Z'), '#ff7fb6'); shine(g, -22, -22); },
  note(g) { ink(g, new Path2D('M-8 -40L30 -48L30 20A17 13 0 1 1 18 8L18 -26L4 -23L4 30A17 13 0 1 1 -8 18Z'), '#b79bff', 13); },
  spark(g) { const p = new Path2D('M0 -48Q7 -7 48 0Q7 7 0 48Q-7 7 -48 0Q-7 -7 0 -48Z'); g.lineJoin = 'round'; g.lineWidth = 15; g.strokeStyle = '#b9862d'; g.stroke(p); g.lineWidth = 7; g.strokeStyle = '#ffd96b'; g.stroke(p); g.fillStyle = '#fff6ff'; g.fill(p); },
  star(g) { ink(g, burst(5, 44, 21), '#ffd552'); shine(g, -10, -12, 7, 4); },
  ask(g) { word(g, '?', '#8fd0ff'); },
  bang(g) { word(g, '!', '#ffb43d'); },
  angry(g) { const p = new Path2D(); for (let i = 0; i < 4; i++) { const m = new DOMMatrix().rotate(i * 90 + 8), q = new Path2D('M10 -42Q10 -10 42 -10'); p.addPath(q, m); } g.lineCap = 'round'; g.lineWidth = 27; g.strokeStyle = INK; g.stroke(p); g.lineWidth = 13; g.strokeStyle = '#ff5b7f'; g.stroke(p); },
  dots(g) { ink(g, round(-50, -26, 100, 48, 24), '#fff', 10); g.fillStyle = '#7d6cd0'; for (const x of [-24, 0, 24]) { g.beginPath(); g.arc(x, -2, 7.5, 0, TAU); g.fill(); } },
  puff(g) { const p = new Path2D(); for (const [x, y, r] of [[-22, 8, 20], [20, 10, 19], [0, -10, 25]]) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); } g.lineWidth = 12; g.strokeStyle = '#8f86c4'; g.stroke(p); g.fillStyle = '#f6f3ff'; g.fill(p); },
  paper0(g) { ink(g, round(-26, -15, 52, 30, 5), '#ff8fc0', 9); }, paper1(g) { ink(g, round(-26, -15, 52, 30, 5), '#ffd552', 9); }, paper2(g) { ink(g, round(-26, -15, 52, 30, 5), '#86d8ff', 9); },
  bubble(g) { const r = g.createRadialGradient(-12, -14, 6, 0, 0, 52); r.addColorStop(0, 'rgba(255,255,255,.12)'); r.addColorStop(.62, 'rgba(190,214,255,.3)'); r.addColorStop(.86, 'rgba(236,178,255,.62)'); r.addColorStop(1, 'rgba(150,196,255,.85)'); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 50, 0, TAU); g.fill(); g.lineWidth = 4; g.strokeStyle = 'rgba(82,72,160,.75)'; g.stroke(); shine(g, -20, -22, 12, 7); shine(g, 22, 24, 5, 3); },
  snot(g) { g.fillStyle = 'rgba(176,220,255,.72)'; g.beginPath(); g.arc(0, 0, 48, 0, TAU); g.fill(); g.lineWidth = 9; g.strokeStyle = INK; g.stroke(); shine(g, -18, -20, 11, 7); },
  drop(g) { ink(g, new Path2D('M0 -48C9 -24 30 -6 30 15A30 30 0 1 1 -30 15C-30 -6 -9 -24 0 -48Z'), '#8fdcff', 13); shine(g, -9, 18, 6, 9); },
};
export function fxCanvas() {
  const c = document.createElement('canvas'); c.width = S * COL; c.height = S * COL; const g = c.getContext('2d');
  NAMES.forEach((n, i) => { g.save(); g.translate((i % COL + .5) * S, (Math.floor(i / COL) + .5) * S); ART[n](g); g.restore(); }); return c;
}
// 一个图案 → 一小片网格。r 是半径；flat 0–1：侧过来看（彩纸翻面）
function quad(name, x, y, r, rot = 0, flat = 1) {
  const i = NAMES.indexOf(name), e = 1 / S, u0 = (i % COL + e) / COL, v0 = (Math.floor(i / COL) + e) / COL, d = (1 - 2 * e) / COL, c = Math.cos(rot) * r, s = Math.sin(rot) * r;
  const P = (a, b) => [x + a * c * flat - b * s, y + a * s * flat + b * c, u0 + (a + 1) / 2 * d, v0 + (b + 1) / 2 * d]; return [[P(-1, -1), P(1, -1)], [P(-1, 1), P(1, 1)]];
}

export class Fx {
  constructor() { this.list = []; this.dizzy = 0; this.t = 0; this.head = [0, 0]; this.k = 1; }        // k：她现在放大了几倍，特效跟着一样大
  get on() { return this.list.length > 0 || this.dizzy > 0; }
  get lively() { return this.dizzy > 0 || this.list.some(p => p.k !== 'dots' && p.k !== 'ask'); }     // 干活时冒的省略号、问号不用满帧
  get soapy() { return this.list.some(p => p.pops); }
  clear() { this.list = []; this.dizzy = 0; }
  // stick：跟着她的头走（x、y 从头顶中间算起），否则是屏幕上的位置
  add(k, x, y, o = {}) {
    if (this.list.length >= 90) return; const p = { k, x, y, vx: 0, vy: 0, g: 0, drag: 0, r: 11, rot: 0, vr: 0, flip: 0, sway: 0, life: 1, t: -(o.wait ?? 0), stick: false, ...o };
    for (const q of p.stick ? ['x', 'y', 'vx', 'vy', 'g', 'r', 'sway'] : ['vx', 'vy', 'g', 'r', 'sway']) p[q] *= this.k; this.list.push(p);
  }
  hearts(n = 3) { for (let i = 0; i < n; i++) this.add('heart', rnd(-46, 46), rnd(-2, 22), { stick: true, vy: rnd(-46, -30), sway: rnd(4, 8), r: rnd(8, 13), rot: rnd(-.25, .25), life: rnd(1.1, 1.6), wait: i * .13 }); }
  note() { this.add('note', pick([-1, 1]) * rnd(34, 54), 14, { stick: true, vy: -30, sway: 6, r: 11, rot: rnd(-.2, .2), life: 1.3 }); }
  mark(k, x = 40, y = 2, life = 1.1, r = 15) { this.add(k, x, y, { stick: true, r, life, vy: -5, shake: k === 'angry' ? 1.6 : 0 }); }
  dust(x, y, n = 6) { for (let i = 0; i < n; i++) { const d = i % 2 ? 1 : -1; this.add('puff', x + d * rnd(18, 34), y - 5, { vx: d * rnd(40, 110), vy: rnd(-26, -8), drag: 3.4, r: rnd(7, 12), life: rnd(.4, .65), grow: .7 }); } }
  // 一圈星星炸开
  pow(x, y, n = 8, k = 'spark', v = 130) { for (let i = 0; i < n; i++) { const a = i / n * TAU + rnd(-.2, .2), w = v * rnd(.75, 1.15); this.add(k, x + Math.cos(a) * 16, y + Math.sin(a) * 16, { vx: Math.cos(a) * w, vy: Math.sin(a) * w, drag: 2.6, r: rnd(6, 11), vr: rnd(-3, 3), life: rnd(.55, .85) }); } }
  // 彩纸从头顶喷出来，翻着面往下飘
  confetti(x, y, n = 26) { for (let i = 0; i < n; i++) { const d = i % 2 ? 1 : -1; this.add('paper' + i % 3, x + d * 26, y + 10, { vx: d * rnd(20, 170), vy: rnd(-250, -120), g: 260, drag: 1.5, r: rnd(6, 9), rot: rnd(0, 6), vr: rnd(-5, 5), flip: rnd(6, 13), sway: 8, life: rnd(1.5, 2.3) }); } }
  // 肥皂泡：慢慢往上飘，碰到光标就破
  soap(x, y) { this.add('bubble', x, y, { vx: rnd(-92, -58), vy: rnd(-30, -14), drag: .55, r: rnd(7, 17), sway: rnd(5, 11), life: rnd(3, 4.6), pops: true, grow: .25 }); }
  // 返回这一帧碰破了几个
  touch(x, y) { let n = 0; for (const p of this.list) if (p.pops && p.t > .1 && p.t < p.life - .1 && Math.hypot(p.X - x, p.Y - y) < p.r + 9) { p.t = p.life; n++; this.pow(p.X, p.Y, 5, 'drop', 70); } return n; }
  step(dt, hx, hy) {
    this.t += dt; this.head = [hx, hy]; this.dizzy = Math.max(0, this.dizzy - dt);
    for (const p of this.list) { p.t += dt; if (p.t < 0) continue; const f = Math.exp(-p.drag * dt); p.vx *= f; p.vy = p.vy * f + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
    this.list = this.list.filter(p => p.t < p.life); for (const p of this.list) this.place(p);
  }
  place(p) { const w = p.sway * Math.sin(p.t * 3.2 + p.vr + p.life * 9); p.X = p.x + w + (p.stick ? this.head[0] : 0) + (p.shake ?? 0) * Math.sin(p.t * 42); p.Y = p.y + (p.stick ? this.head[1] : 0); }
  // [网格, 透明度]
  rows() {
    const out = [];
    for (const p of this.list) { if (p.t < 0) continue; this.place(p); const i = Math.min(1, p.t / .14), o = Math.min(1, (p.life - p.t) / .2), r = p.r * (i < 1 ? 1.25 * i : 1 + .25 * Math.max(0, 1 - (p.t - .14) / .1)) * (1 + (p.grow ?? 0) * p.t / p.life); out.push([quad(p.k, p.X, p.Y, Math.max(.1, r), p.rot, p.flip ? Math.cos(p.t * p.flip) : 1), o]); }
    if (this.dizzy > 0) for (let i = 0; i < 4; i++) { const a = this.t * 4.6 + i * TAU / 4, near = (Math.sin(a) + 1) / 2; out.push([quad('star', this.head[0] + Math.cos(a) * 46 * this.k, this.head[1] + (8 + Math.sin(a) * 9) * this.k, (7 + 4 * near) * this.k, Math.sin(a) * .3), Math.min(1, this.dizzy / .25) * (.55 + .45 * near)]); }
    return out;
  }
  // 鼻涕泡：贴在鼻子下面，跟着呼吸一大一小
  static snot(x, y, r) { return [quad('snot', x + r * .8, y + r * .5, Math.max(.1, r)), 1]; }
}
