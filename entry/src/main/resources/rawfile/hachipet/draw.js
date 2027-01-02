// 把贴图铺到弯曲的身体上。cfg 来自 art.json（像素坐标），s 是像素→pt 的比例
const lerp = (a, b, t) => a + (b - a) * t;

// 身体的走向：t=0 腋下，t=1 脚底 → [x, y, 法线x, 法线y]
export function spine(b) {
  const L = b.size, wob = (x, y, tx, ty, t) => { const j = b.jelly * Math.sin(Math.PI * t) * Math.sin(b.jt * 26 - t * 5); return [x + j * ty, y - j * tx, ty, -tx]; };
  if (b.grow) {                                       // 干活长高：顺着 grow.js 的曲线
    const { track: T, t: time } = b.grow, ox = b.F.x - T.x;
    return t => { const [x, y, tx, ty] = T.at(L * (1 - t), time); return wob(x + ox, y, tx, ty, t); };
  }
  if (b.act) return t => { const [x, y, tx, ty] = b.act.at(L * (1 - t)); return wob(x, y, tx, ty, t); };
  const { H, F } = b, k = L / 3, top = [Math.sin(b.tilt), Math.cos(b.tilt)];
  const g = b.touch, bx = (F.x - H.x) / L * (1 - g), by = (F.y - H.y) / L * (1 - g) + g, bl = Math.hypot(bx, by) || 1, bot = [bx / bl, by / bl];   // 上端顺着头的歪向，脚踩地时下端竖直；离地时慢慢转过去，不突然一折
  const P = [[H.x, H.y], [H.x + top[0] * k, H.y + top[1] * k], [F.x - bot[0] * k, F.y - bot[1] * k], [F.x, F.y]];
  return t => {
    const u = 1 - t, c = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], d = [u * u, 2 * u * t, t * t];
    let x = 0, y = 0, tx = 0, ty = 0;
    for (let i = 0; i < 4; i++) { x += c[i] * P[i][0]; y += c[i] * P[i][1]; }
    for (let i = 0; i < 3; i++) { tx += d[i] * (P[i + 1][0] - P[i][0]); ty += d[i] * (P[i + 1][1] - P[i][1]); }
    const n = Math.hypot(tx, ty) || 1; return wob(x, y, tx / n, ty / n, t);
  };
}

// 返回三块网格：头和上半身 / 能拉长的中段 / 下摆和脚
// fur：毛绒皮肤的中段按原大小来回铺（拉伸会把绒毛拉成丝）；平涂皮肤直接拉长
const fold = (d, n) => { const m = d % (2 * n); return m < n ? m : 2 * n - m; };
export function noodleMesh(b, cfg, s, fur) {
  const L = b.size, { w, h, cx, pit, cut1, cut2, foot, bodyW } = cfg, at = spine(b);
  const a = (cut1 - pit) * s, z = (foot - cut2) * s, m0 = (cut2 - cut1) * s;
  const squash = Math.min(1, L / (a + z + m0 * .25)), A = a * squash, Z = z * squash, M = Math.max(0, L - A - Z);
  // 每行多放几个点：只放左右两个的话，弯曲处贴图会折成锯齿
  const row = (l, v, n, u0, u1, thin = 1) => {
    const [x, y, nx, ny] = at(Math.max(0, Math.min(1, l / L))), over = l < 0 ? l : Math.max(0, l - L), r = [];
    for (let i = 0; i <= n; i++) { const u = lerp(u0, u1, i / n), d = (u * w - cx) * s * thin; r.push([x + nx * d - ny * over, y + ny * d + nx * over, u, v / h]); }
    return r;
  };
  const seg = (n, l0, l1, v0, v1, f) => Array.from({ length: n + 1 }, (_, i) => f(lerp(l0, l1, i / n), lerp(v0, v1, i / n), i / n));
  const wide = (l, v) => row(l, v, 24, 0, 1), thin = Math.min(.14, Math.max(0, M / (m0 || 1) - 1) * .02);
  const e = bodyW * .56 / w, c = cx / w;               // 中段只画身体那一窄条；每一行都一样，短的时候只取一截
  const N = Math.max(40, Math.ceil(M / 12)), mid = Array.from({ length: N + 1 }, (_, i) => i / N);
  if (fur) { for (let k = 1; k * m0 < M; k++) mid.push(k * m0 / M); mid.sort((p, q) => p - q); }       // 来回铺：折返的地方一定要有一行，不然那一条会被拉宽
  const parts = [
    [row(-pit * s, 0, 24, 0, 1), ...seg(14, 0, A, pit, cut1, wide)],
    mid.map(t => [A + M * t, M / s * t, t]).map(([l, d, t]) => row(l, cut1 + (fur ? fold(d, cut2 - cut1) : Math.min(1, m0 / (M || 1)) * d), 6, c - e, c + e, 1 - thin * Math.sin(Math.PI * t))),
    [...seg(12, A + M, L, cut2, foot, wide), row(L + (h - foot) * s, h, 24, 0, 1)],
  ];
  return b.act ? parts.reverse() : parts;              // 滚成圈时头叠在脚上面
}

// lean：整个人歪一点（人形走路时一步一歪）
export function sitRows(b, cfg, s, time, lean = 0) {
  const { w, h, cx, foot } = cfg, n = 18, rows = [];
  const breath = Math.sin(time * (cfg.slow ? 1.3 : 2.1)) * (cfg.slow ? .025 : .009), sy = b.q + breath, sx = 1 / Math.sqrt(Math.max(.45, sy));
  for (let i = 0; i <= n; i++) {
    const r = [], up = (foot - i / n * h) * s, t = Math.max(0, up / (foot * s));
    const sway = Math.sin(time * 1.05) * 1.6 * t * t + b.shear * up * t + lean * up;
    for (let j = 0; j <= 8; j++) {
      const X = (j / 8 * w - cx) * s, wide = lerp(sx, 1, t * .45);
      r.push([b.F.x + X * wide + sway, b.F.y - up * sy, j / 8, i / n]);
    }
    rows.push(r);
  }
  return rows;
}

export function shadowRows(b, wide, up = 0) {
  const lift = b.act ? 0 : Math.max(0, b.floor - b.F.y) + up, W = wide * (1 - Math.min(.6, lift / 500)), H = W * .13;
  const x = b.act ? b.act.mid : b.F.x, y = b.floor - 1;
  return [[[x - W / 2, y - H / 2, 0, 0], [x + W / 2, y - H / 2, 1, 0]], [[x - W / 2, y + H / 2, 0, 1], [x + W / 2, y + H / 2, 1, 1]]];
}

export function shadowCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(60,45,110,.34)'); r.addColorStop(.6, 'rgba(60,45,110,.2)'); r.addColorStop(1, 'rgba(60,45,110,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); return c;
}

// 打呼噜的 Z：三个轮流从头边飘上去，和她画在同一张画布里（用网页元素做，每帧都要重排，睡着比醒着还费电）
export function zCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.font = '800 58px "PingFang SC","Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#7d6cd0'; g.fillText('Z', 32, 34); return c;
}
export const zRows = (x, y, time) => [0, 1, 2].map(i => {
  const p = (time / 3.6 + i / 3) % 1, r = (i === 1 ? 8 : 11) * (.6 + .65 * p), X = x + 22 * p, Y = y - 52 * p;
  return [[[[X - r, Y - r, 0, 0], [X + r, Y - r, 1, 0]], [[X - r, Y + r, 0, 1], [X + r, Y + r, 1, 1]]], Math.min(1, p / .2, (1 - p) / .2) * .85];
});
