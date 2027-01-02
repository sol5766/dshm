// 小动作里靠"身子长"才做得出来的两个：滚圈圈、弹簧步
// 路径和 grow.js 一个写法：l = 离脚多远，at(l) → [x, y, 从头朝脚的方向]。只算位置，不碰贴图
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const out = t => 1 - (1 - clamp(t, 0, 1)) ** 3;

// 一条会弯的身子：给每一处的弯度，从脚往头积出来，再整条挪到指定位置
class Curve {
  constructor(n = 56) { this.n = n; this.X = new Float64Array(n + 1); this.Y = new Float64Array(n + 1); this.A = new Float64Array(n + 1); this.L = 1; }
  // bend(l) = 每 pt 转多少弧度；朝向 0 = 笔直朝上，正数往右倒
  set(L, bend) {
    const { n, X, Y, A } = this, d = L / n; this.L = L; X[0] = Y[0] = A[0] = 0;
    for (let i = 0; i < n; i++) { A[i + 1] = A[i] + bend((i + .5) * d) * d; const m = (A[i] + A[i + 1]) / 2; X[i + 1] = X[i] + Math.sin(m) * d; Y[i + 1] = Y[i] - Math.cos(m) * d; }
    return this;
  }
  // 第 i 个点放到 (x,y)、朝向 a，其余跟着转
  put(i, x, y, a) {
    const { n, X, Y, A } = this, r = a - A[i], c = Math.cos(r), s = Math.sin(r), px = X[i], py = Y[i];
    for (let k = 0; k <= n; k++) { const u = X[k] - px, v = Y[k] - py; X[k] = x + u * c - v * s; Y[k] = y + u * s + v * c; A[k] += r; }
    return this;
  }
  at(l) {
    const f = clamp(l / this.L, 0, 1) * this.n, i = Math.min(this.n - 1, Math.floor(f)), t = f - i, a = mix(this.A[i], this.A[i + 1], t);
    return [mix(this.X[i], this.X[i + 1], t), mix(this.Y[i], this.Y[i + 1], t), -Math.sin(a), Math.cos(a)];
  }
  // 整条最低的地方（算上身子和脑袋的宽度），贴着地面放
  ground(floor, dim) {
    const { n, X, Y, A } = this; let low = -1e9; const see = (x, y, a, w) => { low = Math.max(low, y + Math.abs(Math.sin(a)) * w); };
    for (let k = 0; k <= n; k += 2) see(X[k], Y[k], A[k], dim.half);
    for (const [d, w] of [[.25, 1], [.6, .95], [.92, .4]]) see(0, Y[n] - Math.cos(A[n]) * (Math.cos(A[n]) < 0 ? dim.crown ?? dim.head : dim.head) * d, A[n], dim.side * .72 * w);
    for (let k = 0; k <= n; k++) Y[k] += floor - low;
    return this;
  }
}

class Act {
  constructor(b, to) {
    this.dim = b.dim; this.floor = b.floor; this.x = b.F.x; this.t = 0; this.c = new Curve(); this.dir = to >= b.F.x ? 1 : -1; this.far = Math.abs(to - b.F.x); this.thump = 0;
    this.L = b.dim.nat * .55; this.pose();
  }
  at(l) { return this.c.at(l); }
  get foot() { return this.c.at(0); }
  get pit() { return this.c.at(this.L); }
  get lean() { return this.c.A[this.c.n]; }                    // 头朝哪：0 朝上，π 倒着
  get upside() { return Math.cos(this.lean) < 0; }
  // 返回 true = 演完了，坐下
  step(dt) { this.t += dt; this.pose(); return this.t >= this.end; }
}

/** 滚圈圈：站起来 → 弯过去咬住自己的脚 → 像轮胎一样滚到另一头 → 松开坐下 */
export class Roll extends Act {
  static room = 0;                                              // 起步时离屏幕边至少几个身长
  pose() {
    const { dim, dir, t, floor } = this, UP = .34, CURL = .5, tall = dim.nat * 1.62, R = this.R = tall / 6.2832 * 1.06;
    const turns = Math.max(1, Math.round(this.far / (6.2832 * (R + dim.half)))), ROLL = this.ROLL = .55 + turns * .95; this.end = UP + CURL + ROLL + CURL * .9;
    const curl = t < UP ? 0 : t < UP + CURL ? ease((t - UP) / CURL) : t < UP + CURL + ROLL ? 1 : 1 - ease((t - UP - CURL - ROLL) / (CURL * .9));
    this.L = mix(dim.nat * .55, tall, out(t / UP)) * (t > UP + CURL + ROLL ? mix(1, .72, ease((t - UP - CURL - ROLL) / (CURL * .9))) : 1);
    const p = clamp((t - UP - CURL) / ROLL, 0, 1), go = this.go = p < .22 ? p * p / .44 / .78 * 1 : p > .78 ? 1 - (1 - p) ** 2 / .44 / .78 : (p - .11) / .78;   // 起步慢、中间匀、停得慢
    const k = curl * dir / R, spin = dir * go * turns * 6.2832, x = this.x + dir * go * this.far, cx = x + dir * R;
    this.c.set(this.L, () => k);
    if (curl === 1) this.c.put(0, cx - dir * R * Math.cos(spin), floor - dir * R * Math.sin(spin), spin); else this.c.put(0, x, floor, spin);
    this.c.ground(floor, dim); this.mid = curl === 1 ? cx : mix(x, cx, curl); this.wide = dim.half * 2 + R * curl;
  }
  get rolling() { return this.go > 0 && this.go < 1; }
  get look() { return 'noodle_free'; }
}

/** 弹簧步：像楼梯上的彩虹圈，头落地、脚翻过去，脚落地、头再翻过去 */
export class Slinky extends Act {
  static room = .82;
  pose() {
    const { dim, dir, t, floor } = this, UP = .32, SWING = .6, REST = .07, leg = dim.head, step = 2 * (dim.nat * 1.42 - leg) / Math.PI;
    const n = this.n = Math.max(2, 2 * Math.round(this.far / step / 2)), wide = this.far / n, L0 = leg + wide * Math.PI / 2;      // 翻偶数下，最后是脚着地；身子多长刚好够一步跨到
    this.end = UP + n * (SWING + REST) + SWING * .5; const k = Math.max(0, t - UP), i = Math.min(n, Math.floor(k / (SWING + REST))), p = clamp((k - i * (SWING + REST)) / SWING, 0, 1);
    if (i !== this.i) { if (this.i !== undefined) this.thump++; this.i = i; }
    const s = i === 0 ? mix(0, 1, p * p * (1.6 - .6 * p)) : i === n ? -1 + Math.min(1, out(p * 2)) : 2 * p - 1, b = (s * .5 + s * s * s * .5) * dir, air = 1 - s * s;     // 在头顶慢，落地快
    const L = this.L = (t < UP ? mix(dim.nat * .55, L0, out(t / UP)) : L0) * (1 + .07 * air * (i > 0 && i < n)) * (i === n ? mix(1, .74, p) : 1), full = Math.PI / (L - leg), headDown = i % 2 === 1;
    this.c.set(L, l => l < leg ? 0 : b * full * (headDown ? -1 : 1) * 1);
    // 头着地的那一下：头钉在地上、脚在天上翻；反过来也一样
    if (headDown) this.c.put(this.c.n, this.x + dir * wide * i, floor - (dim.crown ?? leg), Math.PI * dir); else this.c.put(0, this.x + dir * wide * i, floor, 0);
    this.c.ground(floor, dim); this.mid = this.x + dir * wide * (i + s * .5 * (i < n)); this.wide = dim.half * 2 + step * .6;
  }
  get look() { return this.upside ? 'hang' : 'noodle_reach'; }
}
export const LONG_ACTS = { roll: Roll, slinky: Slinky };
