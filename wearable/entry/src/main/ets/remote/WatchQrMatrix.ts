// 手表使用固定的 QR Model 2 版本 10-H。119 字节容量覆盖带 IPv4 的配对 URI，
// H 级为中间的大号数字预留纠错空间。无法编码时交给系统标准码。
export const WATCH_QR_SIZE = 57;
const DATA_WORDS = 122;
const BLOCKS = 8;
const SHORT_BLOCKS = 6;
const BLOCK_LENGTH = 15;
const VERSION_BITS = 0xa4d3;
const FORMAT_BITS = [0x1689, 0x13be, 0x1ce7, 0x19d0, 0x0762, 0x0255, 0x0d0c, 0x083b];

// 版本 10-H 每块的 28 个纠错码字对应的生成多项式，省略首项 x^28。
const PARITY_POLY = [252, 9, 28, 13, 18, 251, 208, 150, 103, 174, 100, 41, 167, 12,
  247, 56, 117, 119, 233, 127, 181, 100, 121, 147, 176, 74, 58, 197];

function product(a: number, b: number): number {
  let value = 0;
  while (b > 0) {
    if (b & 1) value ^= a;
    a = (a << 1) ^ ((a & 0x80) ? 0x11d : 0);
    b >>= 1;
  }
  return value;
}

function qrWords(text: string): number[] {
  // 字节模式，版本 10 起长度字段为 16 位。
  const data = [0x40, text.length >> 4];
  let bits = text.length << 4;
  for (let i = 0; i < text.length; i++) {
    const value = text.charCodeAt(i);
    data.push((bits & 0xff) | (value >> 4));
    bits = value << 4;
  }
  data.push(bits & 0xff);
  for (let n = 0; data.length < DATA_WORDS; n++) data.push(n % 2 ? 0x11 : 0xec);

  const interleaved: number[] = [];
  let offset = 0;
  // 六块各 15 个数据码字，最后两块各 16 个。先交错共有列，再补两块长列。
  for (let b = 0; b < BLOCKS; b++) {
    const length = b < SHORT_BLOCKS ? BLOCK_LENGTH : BLOCK_LENGTH + 1;
    const parity = new Array<number>(PARITY_POLY.length).fill(0);
    for (let i = 0; i < length; i++) {
      const word = data[offset++];
      interleaved[i * BLOCKS + b - (i === BLOCK_LENGTH ? SHORT_BLOCKS : 0)] = word;
      const lead = word ^ parity[0];
      for (let j = 0; j < PARITY_POLY.length; j++) {
        parity[j] = (parity[j + 1] ?? 0) ^ product(lead, PARITY_POLY[j]);
      }
    }
    for (let i = 0; i < PARITY_POLY.length; i++) interleaved[DATA_WORDS + i * BLOCKS + b] = parity[i];
  }
  return interleaved;
}

function marker(cells: number[], x: number, y: number, finder: boolean): void {
  const span = finder ? 4 : 2;
  for (let dy = -span; dy <= span; dy++) {
    for (let dx = -span; dx <= span; dx++) {
      if (x + dx < 0 || x + dx >= WATCH_QR_SIZE || y + dy < 0 || y + dy >= WATCH_QR_SIZE) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      const dark = finder ? d === 3 || d <= 1 : d !== 1;
      cells[(y + dy) * WATCH_QR_SIZE + x + dx] = dark ? 1 : 0;
    }
  }
}

function template(mask: number): number[] {
  const side = WATCH_QR_SIZE;
  const cells = new Array<number>(side * side).fill(-1);
  for (let i = 0; i < side; i++) {
    cells[6 * side + i] = cells[i * side + 6] = 1 - i % 2;
  }
  marker(cells, 3, 3, true);
  marker(cells, 53, 3, true);
  marker(cells, 3, 53, true);
  for (const pos of [6, 28, 50]) {
    marker(cells, pos, 28, false);
    if (pos !== 28) marker(cells, 28, pos, false);
  }
  marker(cells, 50, 50, false);
  for (let i = 0; i < 18; i++) {
    const x = 46 + i % 3;
    const y = Math.floor(i / 3);
    cells[y * side + x] = cells[x * side + y] = (VERSION_BITS >> i) & 1;
  }
  for (let i = 0; i < 15; i++) {
    const bit = (FORMAT_BITS[mask] >> i) & 1;
    const y = i < 6 ? i : (i < 8 ? i + 1 : 42 + i);
    const x = i < 8 ? 56 - i : (i === 8 ? 7 : 14 - i);
    cells[y * side + 8] = cells[8 * side + x] = bit;
  }
  cells[49 * side + 8] = 1;
  return cells;
}

function masked(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return x * y % 2 + x * y % 3 === 0;
    case 6: return (x * y % 2 + x * y % 3) % 2 === 0;
    default: return ((x + y) % 2 + x * y % 3) % 2 === 0;
  }
}

function fill(words: number[], mask: number): number[] {
  const cells = template(mask);
  let bit = 0;
  let up = true;
  for (let right = WATCH_QR_SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < WATCH_QR_SIZE; i++) {
      const y = up ? WATCH_QR_SIZE - 1 - i : i;
      for (let x = right; x > right - 2; x--) {
        const pos = y * WATCH_QR_SIZE + x;
        if (cells[pos] !== -1) continue;
        const value = (words[bit >> 3] >> (7 - (bit & 7))) & 1;
        cells[pos] = masked(mask, x, y) ? 1 - value : value;
        bit++;
      }
    }
    up = !up;
  }
  return cells;
}

// 抑制连续长条、成块区域和可能被误认成定位图案的序列。
function penalty(cells: number[]): number {
  let score = 0;
  let dark = 0;
  const n = WATCH_QR_SIZE;
  for (let axis = 0; axis < 2; axis++) {
    for (let i = 0; i < n; i++) {
      let run = 0;
      let prev = -1;
      let pattern = 0;
      for (let j = 0; j < n; j++) {
        const pos = axis === 0 ? i * n + j : j * n + i;
        const cell = cells[pos];
        run = prev === cell ? run + 1 : 1;
        prev = cell;
        if (run >= 5) score += run === 5 ? 3 : 1;
        pattern = ((pattern << 1) | cell) & 0x7ff;
        if (j >= 10 && (pattern === 0x5d0 || pattern === 0x05d)) score += 40;
        if (axis !== 0) continue;
        dark += cell;
        if (i && j && cells[pos - 1] === cell && cells[pos - n] === cell && cells[pos - n - 1] === cell) score += 3;
      }
    }
  }
  return score + 10 * Math.floor(Math.abs(dark * 20 / cells.length - 10));
}

export function watchQrMatrix(text: string): number[] {
  if (!text || text.length > DATA_WORDS - 3 || /[^ -~]/.test(text)) return [];
  const words = qrWords(text);
  let result: number[] = [];
  let lowest = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const cells = fill(words, mask);
    const score = penalty(cells);
    if (score < lowest) {
      lowest = score;
      result = cells;
    }
  }
  return result;
}
