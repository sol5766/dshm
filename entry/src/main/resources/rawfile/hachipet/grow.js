// 干活时自己长高：从脚往上长，碰到屏幕顶就拱过去，再倒挂着垂下来
// 路径用"离脚多远"（弧长 l）表示，单位 pt
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Track {
  constructor({ x, floor, w, half, head, side = 60 }) {      // half 身体半宽，head 腋下到头顶，side 离屏幕边最近能站多近
    const R = this.R = Math.max(half * 2.7, 80);   // 拱得紧一点：整个人缩在屏幕边上一窄条里
    this.side = side;
    this.floor = floor; this.head = head; this.w = w;
    this.dir = x > w / 2 ? -1 : 1;                 // 往屏幕中间那边拱
    this.yc = 12 + half + R;                       // 拱顶刚好贴着屏幕上沿
    this.up = floor - this.yc; this.arc = Math.PI * R;
    this.max = this.up + this.arc + Math.max(60, this.up - head - 150);
    this.mid = Math.min(this.max, this.up + this.arc + Math.max(60, floor * .4 - this.yc - head));    // 平常最多垂到屏幕四成高
    this.setX(x);
  }
  setX(x) { this.x = clamp(x, this.dir < 0 ? 2 * this.R + 130 : this.side, this.dir < 0 ? this.w - this.side : this.w - 2 * this.R - 130); }

  // l 处的位置，以及"从头朝脚"的方向
  at(l, time = 0) {
    const { x, R, dir, up, yc, arc } = this;
    if (l <= up) {                                 // 直着往上；晃得很小很慢，余光里不闹
      const a = 4 * clamp(l / 700, 0, 1) ** 2 * clamp((up - l) / 160, 0, 1);
      return [x + a * Math.sin(time * .7 - l * .004), this.floor - l, 0, 1];
    }
    if (l <= up + arc) {
      const t = (l - up) / R;
      return [x + dir * R * (1 - Math.cos(t)), yc - R * Math.sin(t), -dir * Math.sin(t), Math.cos(t)];
    }
    const d = l - up - arc, a = 5 * clamp(d / 300, 0, 1);
    return [x + dir * 2 * R + a * Math.sin(time * .8 + d * .005), yc + d, 0, -1];
  }
  hanging(l) { return l > this.up + this.arc * .56; }

  // 干了 t 秒该有多长：45 秒站起来，6 分钟到顶，9 分钟拱过去，25 分钟垂到四成高就停。full（快进演示）才一直垂到底。
  // 为什么停：回放真实的 7 天，她每天有 7 个多小时是倒挂着的，一垂到底太挡东西
  goal(t, nat, full) {
    const P = [[45, nat * .9], [360, this.up], [540, Math.min(this.mid, this.up + this.arc + 60)], [1500, this.mid]]; if (full) P.push([5400, this.max]);
    if (t <= P[0][0]) return P[0][1];
    for (let i = 1; i < P.length; i++) if (t < P[i][0]) {
      const [t0, a] = P[i - 1], [t1, b] = P[i]; return Math.max(P[0][1], a + (b - a) * (t - t0) / (t1 - t0));
    }
    return P.at(-1)[1];
  }
  // 停住以后多出来的身子算在屏幕外面：看不见，但米数照涨（每 10 分钟约 0.2 米）
  spare(t, full) { return full ? 0 : Math.max(0, t - 1500) * .17; }
}

// 长度自己会追目标：平时慢慢长（top 是最快多快）；有人回来就唰地缩到目标；收工时收回去坐下
export class Grow {
  constructor(track, from) { this.track = track; this.L = from; this.v = 0; this.back = false; this.rush = false; this.top = 260; this.t = 0; }
  step(dt, goal, floorLen) {
    this.t += dt;
    if (this.back) { this.v -= (900 + this.L * 9) * dt; this.L += this.v * dt; return this.L <= floorLen; }
    const want = this.rush ? clamp((goal - this.L) * 9, -2600, 0) : clamp((goal - this.L) * 2.2, -400, this.top);       // rush：唰地缩回来
    this.v += (want - this.v) * (1 - Math.exp(-(this.rush ? 16 : 7) * dt)); this.L += this.v * dt;
    return false;
  }
}
