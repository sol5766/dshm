/**
 * 原生菜单子菜单的侧向 / 内联落位计算（纯函数，不依赖 UI 状态，便于离线门禁覆盖）。
 *
 * 规则（与加号 / 命令菜单子菜单规格一致）：
 *   · 默认在父卡片右侧展开，父卡片与子卡片之间保留 4vp 间隙；
 *   · 右侧放不下整张子卡片时，改到更宽裕的左侧；左右两侧都放不下（都窄于子卡片宽度）时
 *     返回 inline，由调用方退回卡内钻取视图（返回行 + 子级行）；
 *   · 子卡片始终与视口左右 / 上下边缘保持 12vp 安全距离；纵向优先对齐父卡片里实际打开
 *     子菜单的那一行（rowOffset = 行顶 - 父卡片顶），夹在安全区内；未测到行偏移时退回卡片顶部。
 */

/** 父卡片与子卡片之间的侧向间隙（vp）。 */
export const DESKTOP_SUBMENU_SIDE_GAP: number = 4;
/** 子卡片与视口左 / 右 / 上 / 下边缘的最小安全距离（vp）。 */
export const DESKTOP_SUBMENU_VIEWPORT_EDGE: number = 12;

/** 侧向展开方向：右侧。 */
export const DESKTOP_SUBMENU_SIDE_RIGHT: string = 'right';
/** 侧向展开方向：左侧。 */
export const DESKTOP_SUBMENU_SIDE_LEFT: string = 'left';
/** 两侧都放不下整张子卡片：退回卡内钻取。 */
export const DESKTOP_SUBMENU_SIDE_INLINE: string = 'inline';

/** 视口坐标系（vp）内的矩形。 */
export interface DesktopSubmenuRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 子菜单落位结果。inline = true 时调用方必须退回内联钻取视图。 */
export interface DesktopSubmenuPlacement {
  inline: boolean;
  side: string;
  x: number;
  y: number;
}

function clampSubmenuY(anchorY: number, height: number, viewportHeight: number): number {
  const edge: number = DESKTOP_SUBMENU_VIEWPORT_EDGE;
  const maxY: number = viewportHeight - edge - Math.max(0, height);
  const minY: number = edge;
  if (maxY < minY) {
    return minY;
  }
  if (anchorY < minY) {
    return minY;
  }
  if (anchorY > maxY) {
    return maxY;
  }
  return anchorY;
}

/**
 * 计算子菜单卡片落位。
 * @param parent 父卡片在浮层视口坐标（vp）内的矩形。
 * @param viewportWidth 浮层视口宽度（vp）；未测量（<= 0）时按右侧展开处理。
 * @param viewportHeight 浮层视口高度（vp）。
 * @param submenuWidth 子卡片宽度（vp）；<= 0 时按右侧展开处理。
 * @param submenuHeight 子卡片实测高度（vp）；0 表示尚未测量（仅纵向夹取时忽略高度）。
 * @param rowOffset 父行顶部相对父卡片顶部的纵向偏移（vp）；负数按 0 处理。
 */
export function placeDesktopSubmenu(parent: DesktopSubmenuRect, viewportWidth: number, viewportHeight: number,
  submenuWidth: number, submenuHeight: number, rowOffset: number = 0): DesktopSubmenuPlacement {
  const edge: number = DESKTOP_SUBMENU_VIEWPORT_EDGE;
  const gap: number = DESKTOP_SUBMENU_SIDE_GAP;
  const rightX: number = parent.x + parent.width + gap;
  const rightRoom: number = viewportWidth - edge - rightX;
  const leftX: number = parent.x - gap - submenuWidth;
  const leftRoom: number = parent.x - gap - edge;

  let side: string = DESKTOP_SUBMENU_SIDE_RIGHT;
  let x: number = rightX;
  if (viewportWidth > 0 && viewportHeight > 0 && submenuWidth > 0) {
    if (rightRoom >= submenuWidth) {
      side = DESKTOP_SUBMENU_SIDE_RIGHT;
      x = rightX;
    } else if (leftRoom >= submenuWidth) {
      side = DESKTOP_SUBMENU_SIDE_LEFT;
      x = leftX;
    } else {
      return { inline: true, side: DESKTOP_SUBMENU_SIDE_INLINE, x: parent.x, y: parent.y };
    }
  }
  const anchorY: number = parent.y + Math.max(0, rowOffset);
  const y: number = viewportHeight > 0 ?
    clampSubmenuY(anchorY, submenuHeight, viewportHeight) : anchorY;
  return { inline: false, side: side, x: x, y: y };
}