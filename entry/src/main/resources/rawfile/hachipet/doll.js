// 不变长的皮肤（人形）：art.json 里写 "doll": true。坐着的都是整张换图；被拎起来、够东西时整张图跟着身子晃，不拉长
import { spine } from './draw.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// 整张图贴在脊柱上：腋下往上照直画，往下按身子现在的长短压一压
export function dollMesh(b, cfg, s) {
  const { w, h, cx, pit, foot } = cfg, L = Math.max(1, b.size), at = spine(b), k = L / ((foot - pit) * s), n = 32;
  return Array.from({ length: n + 1 }, (_, i) => {
    const v = i / n * h, l = (v - pit) * s * (v > pit ? k : 1), [x, y, nx, ny] = at(clamp(l / L, 0, 1)), over = l < 0 ? l : Math.max(0, l - L);
    return Array.from({ length: 13 }, (_, j) => { const d = (j / 12 * w - cx) * s; return [x + nx * d - ny * over, y + ny * d + nx * over, j / 12, v / h]; });
  });
}

const DIZZY = 9;                                 // 拎着甩来甩去，一共转过多少弧度就晕（来回大甩六七下）
export class Doll {
  constructor() { this.walk = 0; this.foot = 1; this.rock = 0; this.air = 0; this.face = null; this.faceT = this.cheer = this.spun = 0; this.pokes = []; this.rubN = this.rubDir = 0; this.rubT = -9; }
  feel(face, secs) { this.face = face; this.faceT = secs; }        // 换个表情待一会儿：shy 害羞 / pout 闹别扭 / dizzy 头晕 / startle 吓醒
  // 戳了一下。三秒半里戳到第四下就烦了
  poke(t) { this.pokes = this.pokes.filter(p => t - p < 3.5); this.pokes.push(t); if (this.pokes.length < 4) return false; this.pokes = []; this.feel('pout', 2.8); return true; }
  // 光标在她身上来回蹭四趟 = 摸头
  rub(x, t) {
    if (t - this.rubT > .6) { this.rubN = this.rubDir = 0; this.rubX = x; } this.rubT = t; const d = x - this.rubX; if (Math.abs(d) < 12) return false;
    const w = Math.sign(d); if (w !== this.rubDir) { this.rubDir = w; this.rubN++; } this.rubX = x; if (this.rubN < 5) return false; this.rubN = 1; this.feel('shy', 2.4); return true;
  }
  // 走路 = 站着的图一步一歪；隔 0.32 秒没再迈步才坐回去。air：被拎着、脚离地多久了
  step(dt, b) {
    const sit = b.mode === 'sit'; if (sit && !b.planted) { if (this.walk <= 0 || this.down) this.foot = -this.foot; this.walk = .32; this.down = false; } else { this.walk -= dt; this.down = true; }
    this.rock += ((sit && this.walk > 0 ? this.foot * .07 : 0) - this.rock) * (1 - Math.exp(-14 * dt));
    this.air = b.mode === 'held' && !b.planted ? this.air + dt : 0; this.faceT -= dt; this.cheer -= dt;
    if (b.mode === 'held') { this.faceT = 0; this.spun = Math.max(0, this.spun + Math.abs(b.dangle?.w ?? 0) * dt - 1.2 * dt); } else if (sit && b.planted && this.spun) { const s = this.spun; this.spun = 0; if (s > DIZZY) { this.feel('dizzy', 3.6); return 'dizzy'; } }      // 甩得够多，放下来就晕
  }
  look(b, brain, { happy, blink, time }) {
    if (b.mode === 'reach') return 'reach';
    if (b.mode === 'held' || b.mode === 'free') { if (b.planted) return 'stand'; const t = this.air % 2.8; return b.mode === 'held' && t < 1.2 && Math.floor(t / .15) % 2 ? 'held_b' : 'held_a'; }      // 蹬一阵，歇一阵
    if (this.faceT > 0 && b.planted && this.walk <= 0 && brain.hug <= 0) return this.face;
    if (brain.hug > 0) return 'sit_hug';
    if (brain.asleep) return 'sit_sleep';
    if (brain.mood === 'hide') return 'hide';
    if (b.pull) return 'sit_happy';
    if (this.walk > 0) return this.cheer > 0 ? 'reach' : 'stand';       // 收工了举着手蹦
    if (happy > 0) return 'sit_happy';
    if (brain.mood === 'work') { const t = time % 4.4; return t < 3.5 && Math.floor(t / .18) % 2 ? 'work_b' : 'work_a'; }         // 噼里啪啦一阵，停下来想一想
    if (brain.mood === 'lazy') return time % 9 < 5.6 ? 'lazy_a' : 'lazy_b';
    return blink < 0 ? 'sit_blink' : 'sit';
  }
}
