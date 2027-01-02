// 小动作里要换图的那种：吃小鱼干、洗澡。几张图 + 身子的弹性，不逐帧画
// keys: [第几秒, 换哪张图, 这一下弹多重]；beat: [从, 到, 隔几秒, 弹多重]；foam: [从, 到] 冒泡泡
const twirl = (at, gap, n) => Array.from({ length: n * 4 }, (_, i) => [at + i * gap, ['spin_a', 'spin_b', 'spin_c', 'stand'][i % 4], 0]);      // 朝左、背对、朝右、朝前，一圈四张
export const SKITS = {
  eat: {
    secs: 8.4, say: [5.5, '嗝——'],
    keys: [[0, 'eat_a', 4], [1.7, 'eat_b', 6], [5.4, 'eat_c', -5]],
    beat: [2, 5.2, .34, 1.7],                       // 一口一口嚼
  },
  bath: {
    secs: 11.5, jump: true,                         // 先蹦起来，落进浴缸里；靠边太近装不下，就往里蹦一点
    keys: [[0, 'bath_a', 6], [2.6, 'bath_b', 3], [7.6, 'bath_a', -2]],
    beat: [2.7, 7.4, .3, 1.1], foam: [0, 9.5],
  },
  stretch: { secs: 3.4, keys: [[0, 'stretch', 5]], beat: [1.5, 2.6, .5, -.8], say: [.7, '哈啊——'] },
  spin: { secs: 4.9, keys: [[0, 'stand', 5], ...twirl(.3, .085, 3), [1.32, 'pose', 4]], say: [1.6, '好看吗？'], cues: [[.45, 'trail'], [.8, 'trail'], [1.32, 'pow']] },      // 转三圈，停下来摆个姿势
  doze: { secs: 7.6, keys: [[0, 'doze', -2], [4.7, 'startle', -10]], beat: [.8, 4.4, 1.25, -1], snot: [.5, 4.7], say: [5.65, '没睡！本喵没睡！'], cues: [[4.7, 'pop'], [4.75, 'bang']] },      // 打瞌睡，鼻涕泡一破，吓醒
  game: { secs: 8.6, keys: [[0, 'game_a', 4], [4.6, 'game_b', 11], ...[5.1, 5.5, 5.9, 6.3].map(t => [t, 'game_b', 6])], beat: [.5, 4.3, .27, .8], say: [5, '再来一局！'], cues: [[1.4, 'note'], [3, 'note'], [4.7, 'angry'], [5.9, 'angry']] },      // 打输了，气急败坏
  magic: { secs: 7.6, keys: [[0, 'magic_a', 4], ...[1, 1.4, 1.8].map(t => [t, 'magic_a', 3]), [2.5, 'magic_b', -10]], say: [3.6, '怎么是你？！'], cues: [[1, 'tap'], [1.4, 'tap'], [1.8, 'tap'], [2.5, 'puff'], [2.75, 'bang']] },      // 点三下帽子，冒出来一只大肥鱼
  blow: { secs: 10, keys: [[0, 'blow', 3]], beat: [.7, 8, .9, -.7], soap: [.7, 8], say: [1.6, '快戳泡泡！'] },      // 泡泡碰到光标就破
};

export class Skit {
  constructor(name, cfg) { this.name = name; this.cfg = cfg; this.def = SKITS[name]; this.t = this.def.jump ? -1 : 0; this.wait = this.def.jump; this.i = -1; this.next = this.def.beat?.[0] ?? 1e9; this.foam = []; this.puff = 0; this.said = false; this.need = 0; this.cue = 0; }
  get on() { return this.t >= 0; }                  // 还在往浴缸里蹦：先用平常的图
  get look() { return this.def.keys[Math.max(0, this.i)][1]; }
  // 返回 true = 演完了
  // cue(名字)：到点了，让外面放一个小特效
  step(dt, b, ui, cue) {
    if (this.wait) { if (this.t === -1) { b.hopTo(Math.min(b.w - this.need, Math.max(this.need, b.F.x)), 200); this.t = -.9; } else if (b.planted) { this.wait = false; this.t = 0; } return false; }
    this.t += dt; const { keys, beat, foam, secs, say, cues, soap } = this.def;
    while (this.i + 1 < keys.length && this.t >= keys[this.i + 1][0]) b.qv -= keys[++this.i][2];
    if (beat && this.t >= this.next && this.t < beat[1]) { this.next += beat[2]; b.qv -= beat[3]; }
    if (say && !this.said && this.t >= say[0]) { this.said = true; ui.bubble(say[1], '', 1.8); }
    while (cues && this.cue < cues.length && this.t >= cues[this.cue][0]) { const n = cues[this.cue++][1]; cue?.(n); }
    if (soap && this.t > soap[0] && this.t < soap[1] && (this.puff -= dt) < 0) { this.puff = .2 + Math.random() * .45; cue?.('soap'); }
    if (foam && this.t > foam[0] && this.t < foam[1] && (this.puff -= dt) < 0) { this.puff = .16 + Math.random() * .3; this.foam.push({ x: (Math.random() - .5) * .8, y: .45 + Math.random() * .25, r: 3 + Math.random() * 6, v: 16 + Math.random() * 22, w: Math.random() * 6, t: 0, life: 1.4 + Math.random() * 1.6 }); }
    for (const f of this.foam) { f.t += dt; } this.foam = this.foam.filter(f => f.t < f.life);
    return this.t >= secs;
  }
  // 鼻涕泡现在多大（0 = 没有）：越吹越大，跟着呼吸一胀一缩
  get snot() { const s = this.def.snot; if (!s || this.t < s[0] || this.t > s[1]) return 0; const p = (this.t - s[0]) / (s[1] - s[0]); return 3 + 13 * p + 3.5 * Math.sin((this.t - s[0]) * 3.6) * (1 - p * .4); }
  // 泡泡：[网格, 透明度]
  bubbles(b, w, h) {
    return this.foam.map(f => { const x = b.F.x + f.x * w + Math.sin(f.t * 2.4 + f.w) * 5, y = b.F.y - f.y * h - f.v * f.t, r = f.r * Math.min(1, f.t / .2) * (f.t > f.life - .08 ? 1.35 : 1); return [[[[x - r, y - r, 0, 0], [x + r, y - r, 1, 0]], [[x - r, y + r, 0, 1], [x + r, y + r, 1, 1]]], Math.min(1, (f.life - f.t) / .12)]; });
  }
}
export function foamCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(26, 24, 4, 32, 32, 29);
  r.addColorStop(0, 'rgba(255,255,255,.95)'); r.addColorStop(.55, 'rgba(226,238,255,.62)'); r.addColorStop(1, 'rgba(178,196,255,.85)');
  g.fillStyle = r; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(92,84,170,.7)'; g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(23, 21, 7, 5, -.7, 0, 7); g.fill(); return c;
}
