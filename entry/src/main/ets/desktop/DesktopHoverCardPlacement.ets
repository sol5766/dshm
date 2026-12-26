/**
 * 侧栏工作区行 HoverCard（compact）落位：WebUI `HoverCard.module.css:20-60` 的同一回退顺序。
 *
 * 上游 `.compact`（`position-area: inline-end span-block-end; inset: 0 8px 8px`）以及
 * `position-try-fallbacks` 的顺序：
 *   1. 右顶（锚点 inline-end 之外 8vp，顶对齐锚点顶，再夹进 8vp 安全边界）
 *   2. 左顶（flip-inline）
 *   3. 右底（--low：贴视口底部 8vp）
 *   4. 左底（--low flip-inline）
 *   5. 下（--below：锚点 inline-start 起 8vp 之下）
 *   6. 上（--above：锚点 inline-start 起 8vp 之上）
 *   7. 右下保持（--held：贴视口 bottom/end 8vp，允许盖住锚点）
 * 前六项都要求整张卡落在视口 8vp 安全边界内且不覆盖锚点；第 7 项是 stock 的最终兜底。
 * 纯几何函数：输入锚点/视口/真实卡高（均为 vp），输出最终卡左上角与相对 ArkUI `Placement`
 * （targetSpace = 8vp）默认落点的 offset。Node 门禁 `tools/check-workspace-hover-placement-r268.mjs`
 * 直接执行本文件核对几何。
 */
export const DESKTOP_HOVER_CARD_WIDTH: number = 244;
export const DESKTOP_HOVER_CARD_SAFE_INSET: number = 8;
export const DESKTOP_HOVER_CARD_GAP: number = 8;

export type DesktopHoverCardPlacementKind =
  'right-top' | 'left-top' | 'right-bottom' | 'left-bottom' | 'below' | 'above' | 'held';

export interface DesktopHoverCardAnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DesktopHoverCardViewport {
  width: number;
  height: number;
}

export interface DesktopHoverCardOffset {
  x: number;
  y: number;
}

export interface DesktopHoverCardPlacementResult {
  kind: DesktopHoverCardPlacementKind;
  /** 最终卡片左上角（工作区视口 vp）。 */
  x: number;
  y: number;
  /** 相对 ArkUI popup（placement + targetSpace 8vp）默认落点的偏移。 */
  offset: DesktopHoverCardOffset;
}

const EPSILON: number = 0.01;

/**
 * ArkUI CustomPopupOptions 默认落点在 targetSpace = 8vp 时的左上角（相对锚点左上角）。
 * 'held' 复用 Placement.RightBottom，再靠 offset 移到视口右下 8vp。
 */
function hoverCardPopupDefaultOrigin(kind: DesktopHoverCardPlacementKind, ax: number, ay: number,
  ar: number, ab: number, cardWidth: number, cardHeight: number): DesktopHoverCardOffset {
  switch (kind) {
    case 'right-top':
      return { x: ar + DESKTOP_HOVER_CARD_GAP, y: ay };
    case 'left-top':
      return { x: ax - DESKTOP_HOVER_CARD_GAP - cardWidth, y: ay };
    case 'right-bottom':
      return { x: ar + DESKTOP_HOVER_CARD_GAP, y: ab - cardHeight };
    case 'left-bottom':
      return { x: ax - DESKTOP_HOVER_CARD_GAP - cardWidth, y: ab - cardHeight };
    case 'below':
      return { x: ax, y: ab + DESKTOP_HOVER_CARD_GAP };
    case 'above':
      return { x: ax, y: ay - DESKTOP_HOVER_CARD_GAP - cardHeight };
    default:
      return { x: ar + DESKTOP_HOVER_CARD_GAP, y: ab - cardHeight };
  }
}

function hoverCardPlacementResult(kind: DesktopHoverCardPlacementKind, x: number, y: number,
  ax: number, ay: number, ar: number, ab: number, cardWidth: number, cardHeight: number):
  DesktopHoverCardPlacementResult {
  const origin: DesktopHoverCardOffset =
    hoverCardPopupDefaultOrigin(kind, ax, ay, ar, ab, cardWidth, cardHeight);
  return { kind: kind, x: x, y: y, offset: { x: x - origin.x, y: y - origin.y } };
}

/**
 * 按锚点矩形、工作区视口与真实卡高计算 compact 落位。
 * 输入不合法（尚未布局 / 视口或卡高非正）返回 undefined，调用方回退到旧 Placement.Right。
 */
export function desktopHoverCardCompactPlacement(anchor: DesktopHoverCardAnchorRect,
  viewport: DesktopHoverCardViewport, cardHeight: number,
  cardWidth: number = DESKTOP_HOVER_CARD_WIDTH): DesktopHoverCardPlacementResult | undefined {
  const ax: number = anchor.left;
  const ay: number = anchor.top;
  const aw: number = anchor.width;
  const ah: number = anchor.height;
  const vw: number = viewport.width;
  const vh: number = viewport.height;
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(aw) || !Number.isFinite(ah) ||
    !Number.isFinite(vw) || !Number.isFinite(vh) || !Number.isFinite(cardHeight) ||
    !Number.isFinite(cardWidth) || !(aw > 0) || !(ah > 0) || !(vw > 0) || !(vh > 0) ||
    !(cardHeight > 0) || !(cardWidth > 0)) {
    return undefined;
  }
  const inset: number = DESKTOP_HOVER_CARD_SAFE_INSET;
  const gap: number = DESKTOP_HOVER_CARD_GAP;
  const ar: number = ax + aw;
  const ab: number = ay + ah;
  const safeRight: number = vw - inset;
  const safeBottom: number = vh - inset;
  const rightX: number = ar + gap;
  const leftX: number = ax - gap - cardWidth;
  const topY: number = Math.max(inset, ay);
  const bottomY: number = safeBottom - cardHeight;
  const rightSideFits: boolean = rightX >= inset - EPSILON && rightX + cardWidth <= safeRight + EPSILON;
  const leftSideFits: boolean = leftX >= inset - EPSILON && leftX + cardWidth <= safeRight + EPSILON;
  const topFits: boolean = topY + cardHeight <= safeBottom + EPSILON;
  const bottomFits: boolean = bottomY >= inset - EPSILON;
  // 1. 右顶
  if (rightSideFits && topFits) {
    return hoverCardPlacementResult('right-top', rightX, topY, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  // 2. 左顶（flip-inline）
  if (leftSideFits && topFits) {
    return hoverCardPlacementResult('left-top', leftX, topY, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  // 3. 右底（--low：贴视口底部 8vp）
  if (rightSideFits && bottomFits) {
    return hoverCardPlacementResult('right-bottom', rightX, bottomY, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  // 4. 左底（--low flip-inline）
  if (leftSideFits && bottomFits) {
    return hoverCardPlacementResult('left-bottom', leftX, bottomY, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  const widthFits: boolean = cardWidth <= safeRight - inset + EPSILON;
  const clampedX: number = Math.max(inset, Math.min(safeRight - cardWidth, ax));
  // 5. 下（锚点 inline-start 起，8vp 间隔；横向夹进 8vp 安全边界）
  if (widthFits && ab + gap >= inset - EPSILON && ab + gap + cardHeight <= safeBottom + EPSILON) {
    return hoverCardPlacementResult('below', clampedX, ab + gap, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  // 6. 上（锚点 inline-start 起，8vp 间隔；横向夹进 8vp 安全边界）
  const aboveY: number = ay - gap - cardHeight;
  if (widthFits && aboveY >= inset - EPSILON && aboveY + cardHeight <= safeBottom + EPSILON) {
    return hoverCardPlacementResult('above', clampedX, aboveY, ax, ay, ar, ab, cardWidth, cardHeight);
  }
  // 7. 右下保持（--held）：贴视口 bottom/end 8vp；允许盖住锚点，与 stock 注释一致。
  const heldX: number = Math.max(inset, safeRight - cardWidth);
  const heldY: number = Math.max(inset, safeBottom - cardHeight);
  return hoverCardPlacementResult('held', heldX, heldY, ax, ay, ar, ab, cardWidth, cardHeight);
}