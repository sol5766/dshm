// 跳舞：按时间排好的图，跳到哪读到哪、解到哪，放过就丢。平时一个字节都不占
// dance0.bin、dance1.bin … 每包 60 张 WebP 首尾相接；dance.json 写着每张从第几帧开始放、多大、身形在哪
// 和 skits.js 里的 Skit 一个用法：step 返回 true = 演完了
const AHEAD = 5, NEXT = 24,                     // 提前解好几张；离下一包还有几张时就去读
  SWAP = .15,                                   // 坐姿和站姿换图，几秒内淡完
  UP = .56, HOLD = [.4, .8], DOWN = .46;        // 起身、最后定格（短版 / 完整）、坐回去，各几秒
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const spring = t => t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.cos(t * 5.6) * Math.exp(-t * 3.2) * (1 - t);        // 站起来时冲过头一点点再回来

export async function openDance(gl, skin, name, cfg, full) {
  const get = async tail => { const r = await fetch(`art/${skin}/${cfg.pack}${tail}`); if (!r.ok) throw new Error(`缺 ${cfg.pack}${tail}`); return r; };
  const d = new Dance(gl, name, cfg, await (await get('.json')).json(), async i => (await get(`${i}.bin`)).arrayBuffer(), full);
  try { await d.ready(); } catch (e) { d.close(); throw e; }
  return d;
}

export class Dance {
  // full：点菜单跳完整一段；她自己想跳时只跳短的
  constructor(gl, name, cfg, info, load, full) {
    this.gl = gl; this.name = name; this.cfg = cfg; this.info = info; this.load = load; this.parts = new Map(); this.from = full ? 0 : info.short[0]; this.to = full ? info.frames - 1 : info.short[1];
    this.off = []; let sum = 0; info.size.forEach((n, i) => { if (i % info.part === 0) sum = 0; this.off.push(sum); sum += n; }); this.len = (this.to - this.from) / info.fps; this.hold = HOLD[+!!full]; this.secs = this.end + DOWN;
    this.pics = new Map(); this.k = -1; this.t = -1; this.wait = true; this.need = 0; this.beat = 0; this.bad = false; this.tex = { dance: null };
  }
  get on() { return this.t >= 0; }              // 还在往里蹦：先用平常的图
  get look() { return 'dance'; }
  get snot() { return 0; }
  bubbles() { return []; }

  // 时间线上现在是第几帧 → 包里第几张
  get frame() { return clamp(this.from + Math.floor((this.t - UP) * this.info.fps + 1e-6), this.from, this.to); }
  at(f) { const a = this.info.at; let lo = 0, hi = a.length - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (a[m] <= f) lo = m; else hi = m - 1; } return lo; }
  // 第几小包：没读过就去读，长度不对就算坏了
  part(i) {
    if (!this.parts.has(i)) this.parts.set(i, this.load(i).then(d => { const { size, part } = this.info; if (d.byteLength !== size.slice(i * part, (i + 1) * part).reduce((a, n) => a + n, 0)) throw new Error('舞蹈的图包不完整'); return d; }));
    return this.parts.get(i);
  }
  decode(k) {
    const p = { pic: null }; this.pics.set(k, p);
    p.done = this.part(Math.floor(k / this.info.part)).then(d => createImageBitmap(new Blob([new Uint8Array(d, this.off[k], this.info.size[k])], { type: 'image/webp' }))).then(b => { if (this.pics.get(k) === p) p.pic = b; else b.close(); }, () => { this.bad = true; });
    return p.done;
  }
  // 解好接下来几张，放过的丢掉；该换图就把新的一张传给显卡（一直是同一张贴图）
  feed() {
    if (!this.load) return; const k = this.at(this.frame), end = this.at(this.to);
    for (let i = k; i <= Math.min(end, k + AHEAD); i++) if (!this.pics.has(i) && i !== this.k) this.decode(i);
    let best = -1; for (const [i, p] of this.pics) if (p.pic && i <= k && i > best) best = i;        // 还没解完就先停在上一张，不闪
    if (best > this.k) { this.tex.dance = this.gl.refill(this.tex.dance, this.pics.get(best).pic); this.k = best; }
    for (const [i, p] of this.pics) if (i <= this.k) { p.pic?.close(); this.pics.delete(i); }
    const n = this.info.part, now = Math.floor(Math.max(0, this.k) / n), next = Math.floor(Math.min(end, k + NEXT) / n); if (next > now) this.part(next).catch(() => { this.bad = true; }); for (const i of this.parts.keys()) if (i < now) this.parts.delete(i);
  }
  // 等现在这一张解好（开演前、录样片时用）
  async ready() { this.feed(); const k = this.at(this.frame); await this.pics.get(k)?.done; this.feed(); if (this.bad || this.k < 0) throw new Error('舞蹈的图解不开'); }
  close() { for (const p of this.pics.values()) p.pic?.close(); this.pics.clear(); if (this.tex.dance) this.gl.g.deleteTexture(this.tex.dance); this.parts.clear(); this.tex.dance = this.load = null; }

  step(dt, b, ui, cue) {
    if (this.wait) {                                                              // 靠墙太近，转圈时辫子会甩出屏幕：先往里蹦一下
      const x = clamp(b.F.x, this.need, b.w - this.need);
      if (this.t === -1 && Math.abs(x - b.F.x) > 3) { b.hopTo(x, 200); this.t = -.9; } else if (b.planted) { this.wait = false; this.t = 0; b.qv -= 3; }
      return false;
    }
    const end = this.end, was = this.t; this.t += dt;
    if (this.bad && this.t < end) this.t = end;                                   // 有图解不开：不硬撑，就从现在这张坐回去
    if (was < end && this.t >= end || was < this.secs - SWAP && this.t >= this.secs - SWAP) b.qv -= 1.8;       // 往下坐、坐稳，各弹一下
    const n = this.info.beat / this.info.fps; while (this.t - UP >= this.beat * n && this.beat * n < this.len - .1 && !this.bad) cue?.('beat', this.beat++);
    this.feed(); return this.t >= this.secs;
  }

  // 蹲着的程度：1 = 头和坐着时一样高，0 = 站直。换图都在蹲着的时候换：先换好再站起来，坐到底了再换回去
  get end() { return UP + this.len + this.hold; }
  get squat() { return this.t < UP ? 1 - spring((this.t - SWAP) / (UP - SWAP)) : this.t > this.end ? ease((this.t - this.end) / (DOWN - SWAP)) : 0; }
  // 图上的高度（离脚多远）→ 实际高度：下巴以上原样往下挪，只压短身子
  rise(up) { const { low, sit } = this.cfg, chin = this.t > this.end ? low : this.cfg.chin, k = 1 + (sit / chin - 1) * this.squat; return up < chin ? up * k : up + chin * (k - 1); }
  // [网格, 贴图, 透明度]：坐姿和站姿的头叠在同一个地方淡过去；底下那张先不撤，才不会透出桌面
  layers(b, s, seat, sit) {
    const { w, h, cx, foot } = this.cfg, n = 30, q = b.q, x = b.F.x, y = b.F.y, wide = 1 / Math.sqrt(Math.max(.45, q)), rows = [];
    for (let i = 0; i <= n; i++) { const v = i / n * h, Y = y - this.rise(foot - v) * s * q; rows.push([[x - cx * s * wide, Y, 0, i / n], [x + (w - cx) * s * wide, Y, 1, i / n]]); }
    const t = this.t < UP ? this.t : this.secs - this.t, a = ease(t / (SWAP * .55)), under = 1 - ease((t - SWAP * .5) / (SWAP * .5));
    return [...(under > 0 ? [[seat, sit, under]] : []), ...(a > 0 && this.tex.dance ? [[rows, this.tex.dance, a]] : [])];
  }
  // 头顶现在多高（气泡、音符跟着它）
  top(b, s) { return b.F.y - this.rise(this.cfg.foot - this.cfg.top) * s * b.q; }
  // 离地多高：起跳时影子要变小
  lift(s) { return Math.max(0, this.cfg.foot - this.info.shape[Math.max(0, this.k)][1] / 1000 * this.cfg.h - 60) * s; }
  // 能点的地方：跟着现在这一张的身形走，一条一条的
  hits(b, s) {
    const { w, h, cx, foot } = this.cfg, [t, e, ...x] = this.info.shape[Math.max(0, this.k)], n = x.length / 2, r = [], Y = v => b.F.y - this.rise(foot - v / 1000 * h) * s * b.q;
    for (let i = 0; i < n; i++) if (x[i * 2 + 1] > x[i * 2]) { const y0 = Y(t + (e - t) * i / n), y1 = Y(t + (e - t) * (i + 1) / n); r.push([b.F.x + (x[i * 2] / 1000 * w - cx) * s, y0, (x[i * 2 + 1] - x[i * 2]) / 1000 * w * s, y1 - y0]); }
    return r;
  }
}
