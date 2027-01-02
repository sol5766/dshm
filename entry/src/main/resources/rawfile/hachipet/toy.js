// 大肥鱼逗猫棒：挂在光标下面晃的小布偶（单摆）
export class Toy {
  constructor(cfg, s) { this.cfg = cfg; this.s = s; this.len = (cfg.body - cfg.ring) * s + 46; this.on = false; this.a = 0; this.va = 0; this.x = this.y = 0; this.px = this.py = 0; this.vx = 0; this.still = 0; }
  show(x, y) { this.on = true; this.x = this.px = x; this.y = this.py = y; this.a = .5; this.va = 0; }
  // 光标在 (x,y)；布偶身子中心在 bob
  step(dt, x, y) {
    const ax = ((x - this.x) / dt - this.vx) / Math.max(dt, .004); this.vx = (x - this.x) / dt;
    this.still = Math.hypot(x - this.x, y - this.y) > 1.5 ? 0 : this.still + dt;
    this.x = x; this.y = y;
    this.va += (-2600 / this.len * Math.sin(this.a) - Math.max(-9000, Math.min(9000, ax)) / this.len * Math.cos(this.a) - this.va * 2.2) * dt;
    this.a = Math.max(-1.3, Math.min(1.3, this.a + this.va * dt));
  }
  get bob() { return [this.x + Math.sin(this.a) * this.len, this.y + Math.cos(this.a) * this.len]; }
  rows() {                                       // 整张图绕光标转；绳子上端多余的部分裁掉
    const { cfg, s, a } = this, c = Math.cos(a), n = Math.sin(a), [bx, by] = this.bob;
    const top = Math.max(0, cfg.body - this.len / s), P = (u, v) => { const X = (u * cfg.w - cfg.cx) * s, Y = (v - cfg.body) * s; return [bx + X * c + Y * n, by - X * n + Y * c, u, v / cfg.h]; };
    return [[P(0, top), P(1, top)], [P(0, cfg.h), P(1, cfg.h)]];
  }
}
