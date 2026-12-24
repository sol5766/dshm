/**
 * 动作卡折叠预览（对齐随包 WebUI `dsh-client-ui-action-cards/src/client/Card.tsx:37-60`）。
 *
 * WebUI 判定：连续空白折叠成单个空格并 trim；按 Unicode 字素簇累计「拉丁宽度」：
 * Han / Hiragana / Katakana / Hangul、CJK 标点（U+3000-303F）与全角形式（U+FF00-FF60、U+FFE0-FFE6）
 * 计 2，其余计 1；累计首次超过 `FOLD_WIDTH = 260` 时取该字素之前的前缀 `trimEnd()` 后加 `…`；
 * 未超预算返回 undefined（不显示切换按钮，直接显示原文）。完整原文不被修改。
 */
export const ACTION_CARD_FOLD_WIDTH: number = 260;

/** 对应 WebUI `WIDE_GRAPHEME` 正则的 Unicode 范围（只看字素簇首码点）。 */
function desktopWideCodePoint(code: number): boolean {
  if (code >= 0x3000 && code <= 0x303f) { return true; }
  if (code >= 0x3040 && code <= 0x30ff) { return true; }
  if (code >= 0x31f0 && code <= 0x31ff) { return true; }
  if (code >= 0x32d0 && code <= 0x3357) { return true; }
  if (code >= 0x3400 && code <= 0x4dbf) { return true; }
  if (code >= 0x4e00 && code <= 0x9fff) { return true; }
  if (code >= 0xac00 && code <= 0xd7af) { return true; }
  if (code >= 0xf900 && code <= 0xfaff) { return true; }
  if (code >= 0xff00 && code <= 0xff60) { return true; }
  if (code >= 0xff66 && code <= 0xff9d) { return true; }
  if (code >= 0xffa0 && code <= 0xffdc) { return true; }
  if (code >= 0xffe0 && code <= 0xffe6) { return true; }
  if (code >= 0x2e80 && code <= 0x2fdf) { return true; }
  if (code >= 0x1100 && code <= 0x11ff) { return true; }
  if (code >= 0x3130 && code <= 0x318f) { return true; }
  if (code >= 0xa960 && code <= 0xa97f) { return true; }
  if (code >= 0xd7b0 && code <= 0xd7ff) { return true; }
  if (code >= 0x1b000 && code <= 0x1b16f) { return true; }
  if (code >= 0x20000 && code <= 0x2fa1f) { return true; }
  if (code >= 0x30000 && code <= 0x323af) { return true; }
  return false;
}

/** 字素簇内的延伸码点（组合符、变体选择符、表情修饰符与标签符）。 */
function desktopExtendCodePoint(code: number): boolean {
  if (code === 0x200c) { return true; }
  if (code >= 0x0300 && code <= 0x036f) { return true; }
  if (code >= 0x0483 && code <= 0x0489) { return true; }
  if (code >= 0x0591 && code <= 0x05bd) { return true; }
  if (code >= 0x0610 && code <= 0x061a) { return true; }
  if (code >= 0x064b && code <= 0x065f) { return true; }
  if (code >= 0x0900 && code <= 0x0903) { return true; }
  if (code >= 0x093a && code <= 0x094f) { return true; }
  if (code >= 0x0951 && code <= 0x0957) { return true; }
  if (code >= 0x0962 && code <= 0x0963) { return true; }
  if (code >= 0x0e31 && code <= 0x0e3a) { return true; }
  if (code >= 0x0e47 && code <= 0x0e4e) { return true; }
  if (code >= 0x1ab0 && code <= 0x1aff) { return true; }
  if (code >= 0x1dc0 && code <= 0x1dff) { return true; }
  if (code >= 0x20d0 && code <= 0x20ff) { return true; }
  if (code >= 0xfe00 && code <= 0xfe0f) { return true; }
  if (code >= 0xfe20 && code <= 0xfe2f) { return true; }
  if (code >= 0x1f3fb && code <= 0x1f3ff) { return true; }
  if (code >= 0xe0020 && code <= 0xe007f) { return true; }
  if (code >= 0xe0100 && code <= 0xe01ef) { return true; }
  return false;
}

function desktopRegionalIndicator(code: number): boolean {
  return code >= 0x1f1e6 && code <= 0x1f1ff;
}

/** 按 UAX #29 常用规则切分字素簇（组合延伸、ZWJ 连接、区域指示符成对、代理对整体）。 */
export function desktopGraphemes(text: string): string[] {
  const clusters: string[] = [];
  let current: string = '';
  let regionalRun: number = 0;
  let joined: boolean = false;
  let index: number = 0;
  while (index < text.length) {
    const code: number = text.codePointAt(index) ?? 0;
    const size: number = code > 0xffff ? 2 : 1;
    const part: string = text.slice(index, index + size);
    index += size;
    if (current.length === 0) {
      current = part;
      regionalRun = desktopRegionalIndicator(code) ? 1 : 0;
      joined = code === 0x200d;
      continue;
    }
    if (joined) {
      current += part;
      joined = code === 0x200d;
      continue;
    }
    if (code === 0x200d) {
      current += part;
      joined = true;
      continue;
    }
    if (desktopExtendCodePoint(code)) {
      current += part;
      continue;
    }
    if (desktopRegionalIndicator(code) && regionalRun === 1) {
      current += part;
      regionalRun = 0;
      continue;
    }
    clusters.push(current);
    current = part;
    regionalRun = desktopRegionalIndicator(code) ? 1 : 0;
    joined = code === 0x200d;
  }
  if (current.length > 0) { clusters.push(current); }
  return clusters;
}

/**
 * 折叠预览串：超预算返回带 `…` 的预览，未超预算返回 undefined。
 * 与 WebUI 一致，先在完整文本上折叠空白并 trim，再按字素簇累计宽度。
 */
export function desktopFoldPreview(text: string): string | undefined {
  const compact: string = text.replace(/\s+/g, ' ').trim();
  const clusters: string[] = desktopGraphemes(compact);
  let width: number = 0;
  for (let index = 0; index < clusters.length; index++) {
    const cluster: string = clusters[index];
    const code: number = cluster.codePointAt(0) ?? 0;
    width += desktopWideCodePoint(code) ? 2 : 1;
    if (width > ACTION_CARD_FOLD_WIDTH) {
      return clusters.slice(0, index).join('').trimEnd() + '…';
    }
  }
  return undefined;
}