/**
 * 原生壳的表面令牌（对齐随包 WebUI 的 `--dsw-*` 取值）。
 *
 * 口径来自随包 WebUI 的 CSS 单一真源 `dsh-client-ui-theme/src/styles/`
 * （`base.css` 的 `--dsw-radius-*`、`gradient-shadow-text.css` 的阴影/玻璃、
 * `design-platform.css` 的 `--dsw-alias-*`）。颜色走资源
 * `entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json`，
 * 打包时按深浅模式自动选值；本文件只放**不随深浅变化**的数值档，
 * 避免同一档在两处各写一遍。
 *
 * 为什么要这层：插件槽承载面、浮层和环境面板过去各写各的圆角（20/16/12/8/6/5）、
 * 各写各的阴影色（`#17000000` / `#0D000000` / `#1A000000`），和 WebUI 的
 * 圆角六档 + elevation 三件套对不上。收敛到一处后再谈"对齐"才有判据。
 */

/** 固定强调色按钮和选中项使用的白色前景，明暗模式一致。 */
export const DESKTOP_ON_ACCENT: Color = Color.White;

/** WebUI `--dsw-radius-xs`（4px）：菜单行内小按钮、键帽。 */
export const DESKTOP_RADIUS_XS: number = 4;
/** WebUI `--dsw-radius-sm`（8px）：工具条图标钮、页签。 */
export const DESKTOP_RADIUS_SM: number = 8;
/** WebUI `--dsw-radius-md`（12px）：侧栏行、内嵌卡片。 */
export const DESKTOP_RADIUS_MD: number = 12;
/** WebUI `--dsw-radius-lg`（16px）：菜单/浮层承载、坞面板。 */
export const DESKTOP_RADIUS_LG: number = 16;
/** WebUI `--dsw-radius-xl`（20px）：设置卡片、空态/失败卡。 */
export const DESKTOP_RADIUS_XL: number = 20;
/** WebUI `--dsw-radius-panel`（28px）：整块面板（设置 sheet、输入卡外框）。 */
export const DESKTOP_RADIUS_PANEL: number = 28;
/** WebUI 胶囊控件（`border-radius: 999px`）：圆形按钮与徽章。 */
export const DESKTOP_RADIUS_PILL: number = 999;

/** WebUI 描边的常见宽度是 `0.5px`，不是 1px（`border: 0.5px solid --dsw-alias-border-l*`）。 */
export const DESKTOP_HAIRLINE_BORDER: number = 0.5;

/**
 * WebUI 键盘焦点环宽度（`--dsw-focus-ring-width: 2px`，`focus.css:3`）。
 * 颜色走 `app.color.desktop_surface_focus_ring`；指针输入（`data-input-modality='pointer'`）
 * 下 WebUI 不画环（`focus.css:18-21`），原生侧只在键盘可见焦点态用这一档。
 */
export const DESKTOP_FOCUS_RING_WIDTH: number = 2;

/** WebUI 滚动条滑块轨道宽度（`scrollbar-width: 5px`，`scrollbar.css:40`）；轨道透明，只画滑块。 */
export const DESKTOP_SCROLLBAR_WIDTH: number = 5;

/**
 * 玻璃模糊半径（vp）。WebUI 的 `--dsw-menu-backdrop-filter` 是
 * `blur(40px) saturate(150%)`；ArkUI 的 `backdropBlur` 没有 saturate 档，
 * 取 12 与本工程 `AboutPanel` 已有的 `backdropBlur(12)` 同档，
 * 保证观感一致且不把整屏模糊拖慢。
 */
export const DESKTOP_MENU_BLUR: number = 12;

/** WebUI 字号档（默认 14px 内容字号下）：`--dsw-font-xs-13`。 */
export const DESKTOP_TYPE_TABLE: number = 13;
export const DESKTOP_TYPE_TABLE_LINE: number = 22;
/** WebUI `--dsw-font-xxs-12`。 */
export const DESKTOP_TYPE_SMALL: number = 12;
export const DESKTOP_TYPE_SMALL_LINE: number = 20;
/**
 * WebUI `--dsw-font-xxs-line-height`（18px）：xx 小字的行高，与 `SMALL_LINE`（20）是两档。
 * 只给预览徽章（`HeroShell.module.css:72`）这类按 12/18 排版的小胶囊用。
 */
export const DESKTOP_TYPE_BADGE_LINE: number = 18;
/** WebUI `--dsw-font-s-14` / `--dsw-font-markdown-base`。 */
export const DESKTOP_TYPE_BODY: number = 14;
export const DESKTOP_TYPE_BODY_LINE: number = 24;

/** WebUI elevation 三件套在原生侧的固定参数（描边由 `desktop_hairline_l4` 承担）。 */
export const DESKTOP_ELEVATION_PANEL_RADIUS: number = 8;
export const DESKTOP_ELEVATION_PANEL_OFFSET_Y: number = 3;

/**
 * 【PEND-01：API<26 弹窗回退卡片面】配方全部复用上面既有档位，不单列新数值：
 *   · 底色 `app.color.desktop_surface_layer2`（= `--dsw-alias-bg-layer-2`）；
 *   · 描边 0.5px `app.color.desktop_hairline_l4`（宽度 `DESKTOP_HAIRLINE_BORDER`）；
 *   · 投影 `app.color.desktop_surface_shadow_prominent`（offsetY `DESKTOP_ELEVATION_PANEL_OFFSET_Y`、
 *     模糊 `DESKTOP_ELEVATION_PANEL_RADIUS`）；
 *   · 圆角 `DESKTOP_RADIUS_PANEL`（28，= `--dsw-radius-panel`）。
 * 真源：`dsh-client-ui-primitives/src/client/Modal.module.css:33-48` `.dialog`。
 */
