// 布局以一个码点的间距为单位，原点在表盘中心。57 格为实际二维码，外围延展到圆边。
export const WATCH_PAIR_DIAMETER = 87;
export const WATCH_PAIR_RADIUS = 0.47;
export const WATCH_PAIR_EYES = [-25, -25, 25, -25, -25, 25];
export const WATCH_PAIR_TITLE_Y = -5.35;
export const WATCH_PAIR_TITLE_SIZE = 5.1;
export const WATCH_PAIR_DIGIT_Y = 2.8;
export const WATCH_PAIR_DIGIT_SIZE = 9.35;
export const WATCH_PAIR_SPACE = 3.3;
const SIDE = 57;
const EDGE = 28;
const RIM = 40;
const HALF_WIDTH = 24;
export const WATCH_PAIR_GROUP = HALF_WIDTH - 1.4 - WATCH_PAIR_SPACE / 2;

function behindText(x: number, y: number): boolean {
  if (x <= WATCH_PAIR_TITLE_SIZE * 1.55 + 1.2 && y >= WATCH_PAIR_TITLE_Y - WATCH_PAIR_TITLE_SIZE / 2 - 1.25 &&
    y <= WATCH_PAIR_DIGIT_Y) return true;
  const halfHeight = WATCH_PAIR_DIGIT_SIZE * 0.38 + 1.35;
  const dx = Math.max(0, x - HALF_WIDTH + 2);
  const dy = Math.max(0, Math.abs(y - WATCH_PAIR_DIGIT_Y) - halfHeight + 2);
  return dx * dx + dy * dy <= 4;
}

// 返回扁平坐标，Canvas 一次填充。定位点单独画，外圈装饰点不携带额外数据。
export function watchPairDots(matrix: number[]): number[] {
  const dots: number[] = [];
  if (matrix.length !== SIDE * SIDE) return dots;
  for (let y = -RIM; y <= RIM; y++) {
    for (let x = -RIM; x <= RIM; x++) {
      if (x * x + y * y > (RIM + 0.5) * (RIM + 0.5)) continue;
      const dx = Math.abs(x);
      const dy = Math.abs(y);
      const shell = Math.max(dx, dy);
      const finder = x < 0 || y < 0;
      if (shell <= EDGE) {
        if (finder && dx >= 22 && dy >= 22) continue;
        if (matrix[(y + EDGE) * SIDE + x + EDGE] && !behindText(dx, y)) dots.push(x, y);
      } else if (shell > EDGE + 1) {
        if (finder && (dx - 25) * (dx - 25) + (dy - 25) * (dy - 25) < 5.15 * 5.15) continue;
        const offset = (x + RIM) * 127 + (y + RIM) * 239 + (x * y) % 53;
        if (matrix[offset % matrix.length]) dots.push(x, y);
      }
    }
  }
  return dots;
}
