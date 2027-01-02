// 物理：坐着一小团（sit）→ 拎起来（held）→ 松手弹回去（free）→ 又坐下
// 另外几种自己站起来的样子：干活长高（grow，曲线在 grow.js）、够逗猫棒（reach）、自己玩（act，动作在 acts.js）
// H = 腋下（手拎的点），F = 脚底；单位 pt / 秒
import { Track, Grow } from './grow.js';
import { LONG_ACTS } from './acts.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const G = 2600, K_FREE = 110;
// 拎着：身子缩到自然长的 SHORT，被脚坠长 GIVE 就离地；再往上越拉越软（SOFT），所以轻轻一提脚就起来，猛地一拉靠脚的惯性照样能拉很长
const SHORT = .78, GIVE = 70, SOFT = .24, RECOIL = 7;
// 地是滑的：脚追着手跑，会甩过头再荡回来（SLIP 追得多紧、GRIP 多快停稳）；悬空时松一些
const SLIP = 58, GRIP = 4.6, SWAY = 9;
const REACH = 403;                               // 踮起来够逗猫棒，最多比自然长再伸这么多
// 坐着被推着走：HAUL 多跟手；松手以后靠 ICE 慢慢停，低于 SLOW 就当没甩
const HAUL = 420, ICE = 2, SLOW = 110, FAST = 2800;

export class Body {
  constructor(dim) {            // dim: { nat 腋下到脚的自然长度, sitH 坐高, half 身体半宽, head 腋下到头顶, side 贴边站时离屏幕边多远, doll 不变长 }
    this.dim = dim; this.mode = 'sit';
    this.H = { x: 0, y: 0, vx: 0, vy: 0 }; this.F = { x: 0, y: 0, vx: 0, vy: 0 };
    this.q = 1; this.qv = 0; this.shear = 0; this.tilt = 0; this.jelly = 0; this.jt = 0;
    this.hold = 0; this.sv = 0; this.dent = 0; this.thrown = false; this.pull = null; this.aim = null; this.grow = this.act = null; this.events = [];
  }
  setWorld(w, floor) { this.w = w; this.floor = floor; this.F.x = clamp(this.F.x || this.wall(w), 80, w - 80); if (this.mode === 'sit') this.F.y = floor; }
  wall(x = this.F.x) { const s = this.dim.side ?? 80; return x > this.w / 2 ? this.w - s : s; }   // 离 x 近的那边屏幕边
  get len() { return Math.hypot(this.F.x - this.H.x, this.F.y - this.H.y); }
  get size() { return this.act ? this.act.L : this.grow ? this.grow.L : this.len; }
  get planted() { return this.F.y >= this.floor - .5; }
  get edge() { return this.dim.sitH * .5; }          // 坐着时离屏幕边这么近，身子就贴上了
  get sliding() { return this.mode === 'sit' && this.planted && Math.abs(this.F.vx) > 1; }
  get wobbly() { return this.sliding || Math.abs(this.shear) > .004 || Math.abs(this.sv) > .02; }

  grab(x, y) {
    this.thrown = false;
    if (this.mode === 'sit') this.pull = { x0: x, y0: y, x, y, at: this.F.x };
    else { this.grow = this.aim = this.act = this.dangle = null; this.pull = { x0: x, y0: y, x, y }; this.mode = 'held'; }
  }
  drag(x, y) { if (this.pull) { this.pull.x = x; this.pull.y = y; } }
  release() {
    if (!this.pull) return;
    this.pull = null; const v = this.mode === 'held' ? this.H.vx : this.F.vx; this.thrown = Math.abs(v) > SLOW;      // 看手的速度：手停了脚还在荡，不算甩
    if (this.mode === 'held') {
      this.mode = 'free'; this.rest = this.dim.nat;
      // 拉得很长又站在地上：先自己愣一下，再弹回去
      this.hold = this.planted && !this.thrown ? clamp((this.len / this.dim.nat - 1.3) * .28, 0, .4) : 0;
      this.jelly = clamp(this.len * .02, 3, 14); this.jt = 0;
      this.events.push('release');
    }
  }
  poke() { this.qv -= 5; }

  halt() { this.F.vx = this.dent = this.bump = 0; this.thrown = false; }       // 别滑了

  // 往 x 跳一小步；在跳或被拎着就不理
  hopTo(x, far = 46) {
    if (this.mode !== 'sit' || this.pull || !this.planted || this.sliding) return;
    const d = clamp(x - this.F.x, -far, far); this.F.vy = far > 100 ? -520 : -430; this.F.vx = d * G / (-2 * this.F.vy); this.F.y -= 1; this.qv += 2.5;
    this.events.push('hop');
  }
  startGrow() {
    if (this.mode !== 'sit' || this.pull || !this.planted || this.sliding) return false;      // 还在滑：停稳了再站
    this.grow = new Grow(new Track({ x: this.F.x, floor: this.floor, w: this.w, half: this.dim.half, head: this.dim.head, side: this.dim.side }), this.dim.nat * .55);
    this.mode = 'grow'; this.jelly = 7; this.jt = 0; this.events.push('stand'); return true;
  }
  stopGrow() { if (this.grow && !this.grow.back) { this.grow.back = true; this.events.push('zip'); } }
  // 站起来去够 (x,y)；y 是腋下该到的高度
  reach(x, y) {
    if (this.mode === 'sit' && !this.pull && this.planted && !this.sliding) {
      this.mode = 'reach'; this.H.x = this.F.x; this.H.y = this.floor - (this.tall = this.dim.nat * .6); this.H.vx = this.H.vy = 0; this.F.vx = this.F.vy = 0;
      this.jelly = 6; this.jt = 0; this.events.push('stand');
    }
    if (this.mode === 'reach') this.aim = { x, y };
  }
  letGo() { if (this.mode === 'reach') { this.aim = null; this.mode = 'free'; this.rest = this.dim.nat; this.hold = .08; } }
  // 自己玩：滚圈圈 / 弹簧步，演到 to 那里
  play(name, to = this.F.x) {
    if (this.mode !== 'sit' || this.pull || !this.planted || this.sliding || !LONG_ACTS[name]) return false;
    const x = this.F.x, room = this.dim.nat * 1.1 + 90, right = Math.abs(to - x) < 1 ? x < this.w / 2 : to > x, near = this.dim.nat * 1.2;      // room：松开时会往前弯出一截，给屏幕边留够地方；near：太近了玩不起来
    this.act = new LONG_ACTS[name](this, right ? Math.max(x + near, Math.min(to, this.w - room)) : Math.min(x - near, Math.max(to, room))); this.mode = 'act'; this.jelly = 6; this.jt = 0; this.events.push('stand'); return true;
  }
  sitDown(v = 4) { this.mode = 'sit'; this.grow = this.aim = this.act = null; this.F.y = this.floor; this.F.vx = this.F.vy = 0; this.q = .72; this.qv = -v; this.shear = this.sv = 0; this.events.push('sit'); }

  step(dt) {
    const { H, F } = this;
    if (this.mode === 'sit') this.stepSit(dt);
    else if (this.mode === 'held') this.stepHeld(dt);
    else if (this.mode === 'reach') this.stepReach(dt);
    else if (this.mode === 'grow') this.stepGrow(dt);
    else if (this.mode === 'act') this.stepAct(dt);
    else this.stepFree(dt);
    this.jt += dt; this.jelly *= Math.exp(-3.2 * dt);
    const lean = this.mode === 'sit' || this.mode === 'grow' || this.mode === 'act' ? 0 : this.dim.doll ? clamp(Math.atan2(F.x - H.x, F.y - H.y) * .5, -.5, .5) : clamp(-H.vx * .00035, -.4, .4);
    this.tilt += (lean - this.tilt) * (1 - Math.exp(-10 * dt));
    F.x = clamp(F.x, 40, this.w - 40);
  }

  stepGrow(dt) {
    const g = this.grow, T = g.track; this.F.x += (T.x - this.F.x) * (1 - Math.exp(-6 * dt));
    if (g.step(dt, this.goal ?? this.dim.nat, this.dim.nat * .55)) return this.sitDown(6);
    const p = T.at(g.L, g.t); this.H.x = p[0] + this.F.x - T.x; this.H.y = p[1]; this.H.vx = this.H.vy = 0;
  }
  stepAct(dt) {
    const a = this.act, n = a.thump, done = a.step(dt), f = a.foot, p = a.pit; this.F.x = f[0]; this.F.y = f[1]; this.H.x = p[0]; this.H.y = p[1]; this.H.vx = this.H.vy = 0;
    if (a.thump !== n) { this.jelly = 4; this.jt = 0; this.events.push('hop'); }
    if (done) this.sitDown(7);
  }
  stepReach(dt) {
    const { H, F, dim, aim } = this; if (!aim) return; if (dim.doll) return this.stepTiptoe(dt);
    const far = dim.nat + REACH, y = clamp(aim.y, this.floor - far, this.floor - dim.nat * .56);
    H.vx += ((aim.x - H.x) * 95 - H.vx * 12) * dt; H.vy += ((y - H.y) * 95 - H.vy * 12) * dt;
    H.x += H.vx * dt; H.y = Math.max(this.floor - far, H.y + H.vy * dt);
    const dx = H.x - F.x, max = Math.abs(H.y - F.y) * .5;
    F.x += dx * 1.8 * dt; if (Math.abs(dx) > max) F.x += (dx - Math.sign(dx) * max) * (1 - Math.exp(-10 * dt));
  }

  stepSit(dt) {
    const { F } = this;
    if (!this.planted) {                             // 小跳在空中
      F.vy += G * dt; F.x += F.vx * dt; F.y += F.vy * dt;
      if (this.planted) { F.y = this.floor; F.vx = F.vy = 0; this.qv -= 5; this.events.push('step'); }
    }
    let target = 1; const free = !this.pull && this.planted;
    if (this.pull) {
      const dx = this.pull.x - this.pull.x0, dy = this.pull.y0 - this.pull.y, S = this.dim.sitH;
      if (Math.hypot(dx, dy) > 5) this.pull.slip = true;                                    // 点一下手会抖，抖这么点不算拖
      const p = dy / S - Math.min(.4, Math.abs(dx) / S * .12);                              // 横着拖得远，手难免往上飘，多让一点
      target = 1 + clamp(p, -.25, .42) * .8; if (p > .42) return this.pop();
      const to = clamp(this.pull.at + (this.pull.slip ? dx : 0), 40, this.w - 40);
      F.vx += ((to - F.x) * HAUL - F.vx * 34) * dt; F.x += F.vx * dt;
    } else if (free && F.vx) this.coast(dt);
    target += this.dent * .3;
    const k = this.pull ? 900 : 480, c = this.pull ? 40 : 9;
    this.qv += (-(this.q - target) * k - this.qv * c) * dt;
    this.q = clamp(this.q + this.qv * dt, .5, 1.45);
    // 身子像果冻：往哪边滑就往反方向歪，一停又晃回来
    const lean = this.planted ? clamp(-F.vx * .00026, -.34, .34) : 0;
    this.sv += ((lean - this.shear) * 190 - this.sv * 10) * dt; this.shear = clamp(this.shear + this.sv * dt, -.42, .42);
  }

  // 松手以后自己滑：慢慢停；碰到屏幕边软软地压一下再弹开
  coast(dt) {
    const { F, edge } = this, over = Math.max(0, edge - F.x, F.x - this.w + edge), side = F.x < this.w / 2 ? 1 : -1, into = F.vx * side < 0;
    if (over && (into || this.dent)) {
      if (!this.bump) { this.bump = Math.max(17, Math.abs(F.vx) / 34); this.events.push('bump'); }      // 撞得越快压得越硬，最多压进去三十几点
      F.vx += side * over * this.bump ** 2 * (into ? 1 : .22) * dt; this.dent = Math.min(1, over / 34);
    } else { this.bump = 0; this.dent *= Math.exp(-30 * dt); if (this.dent < .01) this.dent = 0; }
    F.vx *= Math.exp(-ICE * dt); const drag = 140 * dt; F.vx = Math.abs(F.vx) < drag + (this.dent ? 0 : 5) ? 0 : clamp(F.vx - Math.sign(F.vx) * drag, -FAST, FAST);
    F.x += F.vx * dt;
    if (!F.vx) { this.dent = this.bump = 0; if (this.thrown) this.events.push('stop'); this.thrown = false; }
  }

  pop() {                       // 啵的一声，从一团变成一条
    const { H, F, dim } = this;
    this.mode = 'held'; this.grow = this.dangle = null; F.y = this.floor; F.vy = 0;       // 正滑着就带着这股劲
    H.x = F.x + (this.pull.x - F.x) * .5; H.y = this.floor - dim.nat * .6; H.vx = F.vx; H.vy = 0;
    this.jelly = 9; this.jt = 0; this.q = 1; this.qv = 0; this.shear = this.sv = this.dent = 0;
    this.events.push('pop');
  }

  stepHeld(dt) {
    if (this.dim.doll) return this.stepDangle(dt);
    const { H, F, dim } = this, ox = H.x, oy = H.y, f = 1 - Math.exp(-26 * dt);
    H.x += (this.pull.x - H.x) * f;
    H.y += (Math.min(this.pull.y, this.floor - dim.nat * .55) - H.y) * f;
    H.vx += ((H.x - ox) / dt - H.vx) * .1; H.vy += ((H.y - oy) / dt - H.vy) * .1;
    const dx = H.x - F.x, dy = H.y - F.y, L = Math.hypot(dx, dy) || 1, ext = L - dim.nat * SHORT, ux = dx / L, uy = dy / L, g = this.touch;
    const back = Math.max(0, (F.vx - H.vx) * ux + (F.vy - H.vy) * uy);                      // 正在往回缩：只在这时候刹一点，回弹才顺
    const a = (ext > 0 ? G * (ext < GIVE ? ext / GIVE : 1 + SOFT * (ext / GIVE - 1)) : 40 * ext) - RECOIL * back;
    F.vy += (G + a * uy) * dt; F.vx += ((ext > 0 ? a * ux : a * ux * (1 - g)) + (g * SLIP + (1 - g) * SWAY) * dx - g * GRIP * F.vx) * dt;
    F.vy *= Math.exp(-1.2 * dt); F.vx *= Math.exp(-1.7 * dt);
    F.x += F.vx * dt; F.y += F.vy * dt;
    if (F.y >= this.floor) { if (F.vy > 500) this.events.push('land'); F.y = this.floor; F.vy = 0; }
  }
  get touch() { return clamp(1 - (this.floor - this.F.y) / 70, 0, 1); }                     // 脚挨着地 = 1，离地 70 以上 = 0，中间慢慢过渡

  // 不变长的（人形）：像拎着布偶，腿脚在手下面荡（一根不会伸长的摆）；手放低了就站着、蹲着
  stepDangle(dt) {
    const { H, F, dim } = this, ox = H.x, oy = H.y, f = 1 - Math.exp(-26 * dt), R = dim.nat, air = !this.planted;
    H.x += (this.pull.x - H.x) * f; H.y += (Math.min(this.pull.y, this.floor - R * .55) - H.y) * f;
    const hx = (H.x - ox) / dt, hy = (H.y - oy) / dt, d = this.dangle ??= { a: Math.atan2(F.x - H.x, F.y - H.y), w: 0, hx, hy };
    d.w += (-G * Math.sin(d.a) * dt - (hx - d.hx) * Math.cos(d.a) + (hy - d.hy) * Math.sin(d.a)) / R; d.w *= Math.exp(-2.4 * dt); d.hx = hx; d.hy = hy;
    d.a += d.w * dt; if (Math.abs(d.a) > 1.1) { d.a = 1.1 * Math.sign(d.a); d.w = 0; }
    H.vx += (hx - H.vx) * .1; H.vy += (hy - H.vy) * .1;
    let x = H.x + Math.sin(d.a) * R, y = H.y + Math.cos(d.a) * R;
    if (y >= this.floor) {                            // 踩到地了：脚底是滑的，追着手跑，会滑过头再回来；腿就这么长，再远就被拖着走
      if (air && hy > 500) this.events.push('land'); y = this.floor; const far = Math.sqrt(Math.max(0, R * R - (y - H.y) ** 2));
      let v = air ? F.vx : d.v ?? F.vx; v += ((H.x - F.x) * SLIP - v * GRIP * 1.5) * dt; x = F.x + v * dt;
      const gap = x - H.x; if (Math.abs(gap) > far) { x = H.x + Math.sign(gap) * far; if ((v - hx) * gap > 0) v += (hx - v) * (1 - Math.exp(-40 * dt)); }
      d.v = v; d.a = Math.atan2(x - H.x, y - H.y); d.w = (v - hx) * Math.cos(d.a) / R;
    }
    F.vx = (x - F.x) / dt; F.vy = (y - F.y) / dt; F.x = x; F.y = y;
  }
  // 踮着脚够逗猫棒，够不着就蹦
  stepTiptoe(dt) {
    const { H, F, dim, aim } = this, up = this.floor - dim.nat - aim.y, dx = aim.x - F.x, on = this.planted;
    this.gap = on ? (this.gap ?? 0) - dt : .14; F.x += clamp(dx * 6, -300, 300) * dt;
    if (on && up > 6 && Math.abs(dx) < 90 && this.gap < 0) { F.vy = -Math.sqrt(2 * G * clamp(up, 24, 110)); F.y -= 1; this.events.push('hop'); }
    else if (!on) { F.vy += G * dt; F.y += F.vy * dt; if (F.y >= this.floor) { F.y = this.floor; F.vy = 0; this.jelly = 3; this.jt = 0; } }
    this.tall += (dim.nat * (on && this.gap > 0 ? .86 : 1) - this.tall) * (1 - Math.exp(-22 * dt)); H.y = F.y - this.tall; H.vy = F.vy;
    H.x += (F.x + clamp(dx, -20, 20) * .6 - H.x) * (1 - Math.exp(-16 * dt)); H.vx = 0;
  }

  stepFree(dt) {
    const { H, F, dim } = this;
    if (this.hold > 0) { this.hold -= dt; F.x += (H.x - F.x) * 3 * dt; return; }
    const dx = F.x - H.x, dy = F.y - H.y, L = Math.hypot(dx, dy) || 1;
    this.rest *= Math.exp(-3.5 * dt);               // 身子自己往回缩，保证总能坐下
    if (!this.planted) this.rest = Math.max(this.rest, dim.nat * (dim.doll ? 1 : .62));
    const ux = dx / L, uy = dy / L, on = this.planted, a = K_FREE * (L - this.rest) + 5 * ((F.vx - H.vx) * ux + (F.vy - H.vy) * uy);      // 头和脚互相拉：只刹两头的相对速度，整只往前冲的劲留着
    const calm = !this.thrown;                      // 不是甩：头留在手松开的地方，脚收回来，不被荡着的脚带跑
    H.vx += (a * ux - H.vx * (calm ? 14 : .6)) * dt; H.vy += (G + a * uy - H.vy * 1.2) * dt;
    F.vx -= (a * ux + F.vx * (calm ? 5 : on ? ICE : .6)) * dt; if (!on) { F.vy += (G - a * uy - F.vy * 1.2) * dt; F.y += F.vy * dt; } F.x += F.vx * dt;
    H.x += H.vx * dt; H.y += H.vy * dt; this.soft(H, dt); this.soft(F, dt);
    if (F.y >= this.floor) { F.y = this.floor; F.vy = 0; }
    if (dim.doll && this.len > dim.nat) { const l = this.len, k = dim.nat / l, vx = (H.vx + F.vx) / 2, vy = (H.vy + F.vy) / 2; F.x = H.x + (F.x - H.x) * k; F.y = Math.min(this.floor, H.y + (F.y - H.y) * k); H.vx = F.vx = vx; H.vy = F.vy = vy; }       // 甩出去也不拉长
    if (this.len < dim.nat * .6) {
      if (this.planted) {                           // 落地，压扁，坐好
        this.mode = 'sit'; F.y = this.floor; F.vy = 0; F.x += (H.x - F.x) * .5; F.vx = this.thrown ? clamp((H.vx + F.vx) / 2, -FAST, FAST) : 0;
        this.q = .72; this.qv = -clamp(H.vy / 500, 1, 7); this.shear = this.sv = 0;
        this.events.push('sit'); if (!F.vx) this.thrown = false;
      } else { const s = dim.nat * .6; H.x = F.x - ux * s; H.y = F.y - uy * s; H.vx = F.vx = (H.vx + F.vx) / 2; H.vy = F.vy = (H.vy + F.vy) / 2; }
    }
  }
  // 甩在半空碰到屏幕边：越往里压越吃力，再软软地推回来
  soft(p, dt) { const e = this.edge, over = p.x < e ? e - p.x : p.x > this.w - e ? this.w - e - p.x : 0; if (!over || this.hold > 0) return; if (p.vx * over < 0) p.vx *= Math.exp(-(10 + Math.abs(over) * 5) * dt); p.vx += over * 200 * dt; }
}
