#!/usr/bin/env node
/**
 * 门禁：原生壳表面令牌与随包 WebUI 的 `--dsw-*` 取值一致 + 插件槽承载面不再写死色值。
 *
 * 【为什么需要】插件槽承载面、浮层和环境面板过去各写各的底色/hover/描边/墨色，
 *   与随包 WebUI 的主题变量对不上：深浅模式一切换，原生侧要么发灰、要么浮层挡不住
 *   底下的内容。颜色真源收敛到两组资源
 *   `entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json`，
 *   不随深浅变化的数值档收敛到 `DesktopSurfaceTokens.ets`；本门禁把"取值一致、
 *   承载面走 token、旧裸色不得回流"变成可判红的断言，而不是靠人眼对照。
 *
 * 【钉什么】
 *   1. 两组令牌 JSON 合法、`color` 数组，base/dark 名字集合完全一致；
 *   2. 每条令牌取值等于下表终值（允许 #AARRGGBB 八位十六进制，大小写不敏感）；
 *   3. `DesktopSurfaceTokens.ets` 的数值档与上表逐项相等，抽不到名字也判红；
 *   4. 深色缺口：`dark/element/color.json` 保留 `workspace_timeline_done`，
 *      `desktop_hairline_l2` 必须是 `#1FFFFFFF`（旧值 `#0FFFFFFF` 判红）；
 *   4b. 新会话主视图沿用 WebBrand 的品牌图和固定标题，禁止回到会话标题与预览徽章。
 *   5. `DesktopConversationPane.ets` 不得残留十个写死浮层色（注释里也不行），
 *      必须 import 令牌文件并引用四个表面资源；
 *   5b. 菜单材料浮层的描边取 `desktop_hairline_l3`（`[data-menu-material]` 把描边降档）；
 *   6. `DesktopPluginSettings.ets` 三张原生卡与 WebUI `.card` 同档：import 令牌、
 *      `DESKTOP_RADIUS_XL` ≥ 3 处、含 `desktop_hairline_l4`，不得回到 `.padding(16).borderRadius(12)`；
 *   7. 系统高亮只留在插件设置保存钮（1 处），设置页 / 桌面 chrome 为 0 处；会话提交钮
 *      改**受控 hover 契约**：`HoverEffect.None` + `controlHover('composerSubmit', …)` +
 *      禁用只降不透明度，发送中保持亮度。材质与实底取同一套品牌令牌，移出清理悬停。
 *      会话区不得再出现 `.hoverEffect(HoverEffect.Highlight)`；
 *   8. 插件槽承载面（原生菜单卡 / 空态卡 / 状态卡）走 glass 浮层材料；
 *   9. 桌面 chrome 的 hover wash 取 `desktop_surface_hover`，不回实色 `workspace_selection`；
 *   10. 危险菜单行（插件槽菜单 + 原生右键菜单）取 `desktop_surface_hover_danger`；
 *   11. 右坞浮板外壳对齐 WebUI `.float`（28 圆角 / bg-layer-2 / 0.5 l2 描边 / prominent 阴影）；
 *   12. 会话 `.header` 的底部分隔线取 border-l3（desktop_chrome_divider）；
 *   13. PEND-01：API<26 自定义弹窗回退卡片面口径（layer2 + l4 发丝描边 + prominent
 *       阴影 + panel 28 圆角）在 platform Kit 与表面令牌单源里成对登记；
 *   14. 设置导航格（`.navCell`，含窄窗紧凑页签）几何对齐 WebUI：高 40 / r12 / gap8 /
 *       14-22 / 选中底 / 紧凑 minWidth 108；
 *   15. `--root <目录>` 指定受检根目录（默认脚本所在目录的上级）；`--self-test`
 *      在临时目录复制受检文件、逐个变异并断言判红，用完自清。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-native-surface-tokens.mjs
 *   node tools/check-native-surface-tokens.mjs --root <仓库根目录>
 *   node tools/check-native-surface-tokens.mjs --self-test
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

/** 受检文件相对根目录的路径。 */
const FILES = {
  webBrand: 'dshcompat/src/main/ets/WebBrand.ets',
  baseStrings: 'entry/src/main/resources/base/element/string.json',
  enStrings: 'entry/src/main/resources/en_US/element/string.json',
  baseTokens: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkTokens: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  tokensEts: 'entry/src/main/ets/desktop/DesktopSurfaceTokens.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  pluginSettings: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
  settingsPane: 'entry/src/main/ets/view/SettingsPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pluginSurface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  menuList: 'entry/src/main/ets/desktop/DesktopMenuList.ets',
  materialKit: 'platform/src/main/ets/ui/ImmersiveMaterialKit.ets',
  notices: 'entry/src/main/ets/desktop/DesktopTranscriptNotices.ets',
  planChip: 'entry/src/main/ets/desktop/DesktopPlanModeChip.ets',
  modelPicker: 'entry/src/main/ets/desktop/DesktopModelPicker.ets',
  voiceInput: 'entry/src/main/ets/desktop/DesktopVoiceInput.ets',
  queueDock: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
  todoDock: 'entry/src/main/ets/desktop/DesktopTodoDock.ets',
  contextMeter: 'entry/src/main/ets/desktop/DesktopContextMeter.ets',
  fileCard: 'entry/src/main/ets/desktop/DesktopMessageFileCard.ets',
  markdownRenderer: 'entry/src/main/ets/view/MarkdownRenderer.ets',
};

/**
 * 颜色令牌真源表：name / base 终值 / dark 终值 / WebUI 出处注释。
 *
 * WebUI 出处（随包主题 `dsh-client-ui-theme`）：
 *   · layer2/layer3  → `--dsw-alias-bg-layer-2` / `--dsw-alias-bg-layer-3`（承载面底色层级）
 *   · menu_fill      → `--dsw-menu-surface-fill`：base rgba(252,253,254,0.7)，
 *                       dark rgba(48,49,54,0.64)
 *   · hover          → `--dsw-alias-interactive-bg-hover`：base rgba(38,49,72,0.06)，
 *                       dark rgba(255,255,255,0.08)
 *   · active         → `--dsw-alias-interactive-bg-active`（按压档）
 *   · hover_solid    → `--dsw-alias-interactive-bg-solid`（无透明度的实色 hover 底）
 *   · shadow_prominent→ elevation 投影色（WebUI `box-shadow` prominent 档）
 *   · label_*        → `--dsw-alias-label-primary/secondary/tertiary`
 *
 * R16 D15-04：零引用计划令牌 desktop_surface_hover_accent / desktop_surface_caret /
 * desktop_scrollbar_thumb_hover 已从 base/dark `desktop_surface_tokens.json` 与下表同步删除，
 * 避免“定义存在但无 UI 消费”的审计盲区；若后续需要 caret/滚动条 hover 接线再加回。
 */
const TOKENS = [
  { name: 'desktop_surface_layer2', base: '#FFFFFF', dark: '#2C2C2E',
    webui: 'WebUI `--dsw-alias-bg-layer-2`（卡片/浮层承载面底色）' },
  { name: 'desktop_surface_layer3', base: '#FFFFFF', dark: '#353638',
    webui: 'WebUI `--dsw-alias-bg-layer-3`（上浮层底色）' },
  { name: 'desktop_surface_menu_fill', base: '#B3FCFDFE', dark: '#A3303136',
    webui: 'WebUI `--dsw-menu-surface-fill`：base rgba(252,253,254,0.7) / dark rgba(48,49,54,0.64)' },
  { name: 'desktop_menu_icon', base: '#353638', dark: '#EBEEF2',
    webui: 'Menu.module.css --dsw-alias-menu-icon, neutral-bluish-800 / neutral-bluish-100' },
  { name: 'desktop_surface_hover', base: '#0F263148', dark: '#14FFFFFF',
    webui: 'WebUI `--dsw-alias-interactive-bg-hover`：base rgba(38,49,72,0.06) / dark rgba(255,255,255,0.08)' },
  { name: 'desktop_surface_hover_danger', base: '#0DEC1313', dark: '#26F25A5A',
    webui: 'WebUI `--dsw-alias-interactive-bg-hover-danger`：base rgba(236,19,19,0.05) / dark rgba(242,90,90,0.15)'
      + '（Menu.module.css `.danger:hover`）' },
  { name: 'desktop_surface_warn_tertiary', base: '#FEF5E7', dark: '#27241F',
    webui: 'WebUI `--dsw-alias-state-warn-tertiary`：base amber-100 rgb(254,245,231) / dark amber-900 rgb(39,36,31)'
      + '（design-platform.css:300/455；PlanReviewPanel.module.css `.strip` 警示带底）' },
  { name: 'desktop_surface_warn_tint', base: '#1FF59E0B', dark: '#1FF59E0B',
    webui: 'WebUI warning Tag 12% 底：`color-mix(in srgb, state-warn-primary 12%, transparent)` = rgba(245,158,11,0.12)'
      + '（Tag.module.css:49-52；ApprovalPanel.module.css:67-74 的警告胶囊静止档）' },
  { name: 'desktop_surface_warn_tint_hover', base: '#2EF59E0B', dark: '#2EF59E0B',
    webui: 'WebUI warning Tag hover 18% 底：rgba(245,158,11,0.18)（ApprovalPanel.module.css:67-69）' },
  { name: 'desktop_surface_warn_tint_active', base: '#38F59E0B', dark: '#38F59E0B',
    webui: 'WebUI warning Tag active 22% 底：rgba(245,158,11,0.22)（ApprovalPanel.module.css:72-74）' },
  { name: 'desktop_surface_active', base: '#1A263148', dark: '#24FFFFFF',
    webui: 'WebUI `--dsw-alias-interactive-bg-active`（按压档）' },
  { name: 'desktop_dock_tab_active', base: '#F1F3F5', dark: '#2C2C2E',
    webui: 'WebUI dockkit `.tabActive` 的 `--dsw-alias-markdown-tag`'
      + '（base bluish-75 rgb(241,243,245) / dark bluish-850 rgb(44,44,46)）' },
  { name: 'desktop_surface_hover_solid', base: '#F1F3F5', dark: '#353638',
    webui: 'WebUI `--dsw-alias-interactive-bg-solid`（无透明度实色 hover 底）' },
  { name: 'desktop_surface_shadow_prominent', base: '#0D000000', dark: '#0D000000',
    webui: 'WebUI elevation prominent 投影色（`box-shadow` 浮层阴影）' },
  { name: 'desktop_plugin_ink_light', base: '#FFFFFF', dark: '#FFFFFF',
    webui: 'Plugin foreground when the button requests light ink' },
  { name: 'desktop_plugin_ink_dark', base: '#10131A', dark: '#10131A',
    webui: 'Plugin foreground when the button requests dark ink' },
  { name: 'desktop_plugin_neutral_fill', base: '#1F808490', dark: '#1F808490',
    webui: '兼容插件中性控件（neutralTint filled button / select）静止底：rgba(128,132,144,0.12)' },
  { name: 'desktop_plugin_neutral_hover', base: '#38808490', dark: '#38808490',
    webui: '兼容插件中性控件（neutralTint filled button）hover 底：rgba(128,132,144,0.22)' },
  { name: 'desktop_plugin_toolbar_fill', base: '#80545557', dark: '#80545557',
    webui: 'WebUI `--dsw-alias-button-tool-bar-fill`：rgba(84,85,87,0.5)（design-platform.css:221/376）' },
  { name: 'desktop_plugin_toolbar_hover', base: '#99545557', dark: '#99545557',
    webui: 'WebUI `--dsw-alias-button-tool-bar-hover`：rgba(84,85,87,0.6)（design-platform.css:222/377）' },
  { name: 'desktop_plugin_remove_border', base: '#4DEC1313', dark: '#4DF25A5A',
    webui: '插件管理页移除钮描边：base rgba(236,19,19,0.30) / dark rgba(242,90,90,0.30)（危险色系）' },
  { name: 'desktop_plugin_remove_hover', base: '#14EC1313', dark: '#14F25A5A',
    webui: '插件管理页移除钮 hover 底：base rgba(236,19,19,0.08) / dark rgba(242,90,90,0.08)（危险色系）' },
  { name: 'desktop_surface_label_primary', base: '#0F1115', dark: '#F9FAFB',
    webui: 'WebUI `--dsw-alias-label-primary`' },
  { name: 'desktop_surface_label_primary_dimmed', base: '#151517', dark: '#EBEEF2',
    webui: 'WebUI `--dsw-alias-label-primary-dimmed`（design-platform.css:259/414）' },
  { name: 'desktop_surface_label_primary_foreground', base: '#FFFFFF', dark: '#0F1115',
    webui: 'WebUI `--dsw-alias-label-primary-foreground`（design-platform.css:260/415）' },
  { name: 'desktop_surface_label_secondary', base: '#61666B', dark: '#CFD3D6',
    webui: 'WebUI `--dsw-alias-label-secondary`' },
  { name: 'desktop_surface_label_tertiary', base: '#81858C', dark: '#ADB2B8',
    webui: 'WebUI `--dsw-alias-label-tertiary`' },
  { name: 'desktop_surface_label_dimmed', base: '#E1E5EE', dark: '#43454A',
    webui: 'WebUI `--dsw-alias-label-dimmed`（design-platform.css:256/411，禁用态文字）' },
  { name: 'desktop_surface_focus_ring', base: '#FF4176E6', dark: '#FF7AAAFF',
    webui: 'WebUI `--dsw-focus-ring-color` = `--dsw-alias-state-business-primary`'
      + '（focus.css:11；business-primary design-platform.css:280/435）' },
  { name: 'desktop_scrollbar_thumb', base: '#FFE5E5E5', dark: '#FF3C3C3D',
    webui: 'WebUI `--dsw-alias-scrollbar-bg-l1`（design-platform.css:276/431；scrollbar.css:32）' },
  { name: 'desktop_surface_layer1', base: '#FFFFFF', dark: '#232324',
    webui: 'WebUI `--dsw-alias-bg-layer-1`（design-platform.css:182/337；SessionPanel.module.css:83）' },
  { name: 'desktop_surface_shadow_panel', base: '#08000000', dark: '#08000000',
    webui: 'WebUI elevation-panel 近层 `0 3px 8px rgba(0,0,0,.03)`（gradient-shadow-text.css:35）' },
  { name: 'desktop_composer_submit_hover', base: '#FF7AAAFF', dark: '#FF4176E6',
    webui: 'WebUI `--dsw-alias-button-info-hover`（InputBar.module.css:417；design-platform.css:216/371）' },
  { name: 'desktop_markdown_inline_code', base: '#FFFAFAFA', dark: '#FF292929',
    webui: 'WebUI `--dsw-alias-markdown-inline-code`（MarkdownText.module.css:184；design-platform.css:273/428）' },
];

/**
 * 数值档真源（不随深浅变化，落在 DesktopSurfaceTokens.ets）。
 * 圆角六档 + 胶囊见 WebUI `--dsw-radius-xs/sm/md/lg/xl/panel`；
 * 字号档见 `--dsw-font-*`；描边 0.5px 见 `border: 0.5px solid --dsw-alias-border-l*`。
 */
const NUMERIC_TOKENS = [
  { name: 'DESKTOP_RADIUS_XS', expect: 4, webui: 'WebUI `--dsw-radius-xs`（4px）' },
  { name: 'DESKTOP_RADIUS_SM', expect: 8, webui: 'WebUI `--dsw-radius-sm`（8px）' },
  { name: 'DESKTOP_RADIUS_MD', expect: 12, webui: 'WebUI `--dsw-radius-md`（12px）' },
  { name: 'DESKTOP_RADIUS_LG', expect: 16, webui: 'WebUI `--dsw-radius-lg`（16px）' },
  { name: 'DESKTOP_RADIUS_XL', expect: 20, webui: 'WebUI `--dsw-radius-xl`（20px）' },
  { name: 'DESKTOP_RADIUS_PANEL', expect: 28, webui: 'WebUI `--dsw-radius-panel`（28px）' },
  { name: 'DESKTOP_RADIUS_PILL', expect: 999, webui: 'WebUI 胶囊控件（`border-radius: 999px`）' },
  { name: 'DESKTOP_HAIRLINE_BORDER', expect: 0.5, webui: 'WebUI 描边常见宽度 0.5px' },
  { name: 'DESKTOP_MENU_BLUR', expect: 12, webui: '菜单玻璃模糊半径（对齐 `--dsw-menu-backdrop-filter`）' },
  { name: 'DESKTOP_TYPE_TABLE', expect: 13, webui: 'WebUI `--dsw-font-xs-13`' },
  { name: 'DESKTOP_TYPE_TABLE_LINE', expect: 22, webui: 'WebUI 表格行高 22px' },
  { name: 'DESKTOP_TYPE_SMALL', expect: 12, webui: 'WebUI `--dsw-font-xxs-12`' },
  { name: 'DESKTOP_TYPE_SMALL_LINE', expect: 20, webui: 'WebUI 小字行高 20px' },
  { name: 'DESKTOP_TYPE_BADGE_LINE', expect: 18, webui: 'WebUI `--dsw-font-xxs-line-height`（18px，徽章专用）' },
  { name: 'DESKTOP_TYPE_BODY', expect: 14, webui: 'WebUI `--dsw-font-s-14`' },
  { name: 'DESKTOP_TYPE_BODY_LINE', expect: 24, webui: 'WebUI 正文行高 24px' },
  { name: 'DESKTOP_ELEVATION_PANEL_RADIUS', expect: 8, webui: 'WebUI elevation 面板内圆角 8px' },
  { name: 'DESKTOP_ELEVATION_PANEL_OFFSET_Y', expect: 3, webui: 'WebUI elevation 面板 Y 偏移 3px' },
  { name: 'DESKTOP_FOCUS_RING_WIDTH', expect: 2, webui: 'WebUI `--dsw-focus-ring-width: 2px`（focus.css:3）' },
  { name: 'DESKTOP_SCROLLBAR_WIDTH', expect: 5, webui: 'WebUI `--dsh-scrollbar-width: 5px`（scrollbar.css:40）' },
];

/** 插件槽承载面不得再出现的写死浮层色（注释里也不行，会误导下一次改动）。 */
const FORBIDDEN_PANE_COLORS = [
  '#FFFFFF', '#232324', '#17000000', '#0D000000', '#E4EDFD',
  '#34415B', '#0E3074', '#F9FAFB', '#ECEDF0', '#33343A',
];

/** 会话承载面必须引用的四个表面资源。 */
const REQUIRED_PANE_RESOURCES = [
  'app.color.desktop_surface_layer2',
  'app.color.desktop_surface_shadow_prominent',
  'app.color.desktop_surface_label_primary',
  'app.color.desktop_surface_hover_solid',
];

function normHex(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^#[0-9a-fA-F]{8}$/.test(trimmed)) return trimmed.toLowerCase();
  return trimmed.toLowerCase();
}

/** 读取受检文件；缺文件记一条问题并给空串，后续判定不会抛栈。 */
function loadSources(root) {
  const texts = {};
  const problems = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`✗ 缺少受检文件：${rel}`);
      texts[key] = '';
      continue;
    }
    texts[key] = readFileSync(abs, 'utf8');
  }
  return { texts, problems };
}

/** 解析令牌/颜色 JSON，返回 name→value 映射；解析失败记问题并返回 null。 */
function parseColorEntries(text, rel, problems) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${rel}：不是合法 JSON（${err.message}）`);
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.color)) {
    problems.push(`✗ ${rel}：顶层必须是含 \`color\` 数组的对象`);
    return null;
  }
  const map = {};
  for (const entry of parsed.color) {
    if (entry === null || typeof entry !== 'object'
      || typeof entry.name !== 'string' || typeof entry.value !== 'string') {
      problems.push(`✗ ${rel}：存在格式非法的颜色条目（需要 { name, value } 字符串）`);
      continue;
    }
    map[entry.name] = entry.value;
  }
  return map;
}

/** 判据 1 + 2：令牌 JSON 合法、名字集合一致、取值逐档比对。 */
function checkTokens(texts, problems) {
  const baseRel = FILES.baseTokens;
  const darkRel = FILES.darkTokens;
  const baseMap = parseColorEntries(texts.baseTokens, baseRel, problems);
  const darkMap = parseColorEntries(texts.darkTokens, darkRel, problems);

  const expectedNames = TOKENS.map((t) => t.name);

  if (baseMap) checkNameSet(baseMap, expectedNames, baseRel, problems);
  if (darkMap) checkNameSet(darkMap, expectedNames, darkRel, problems);

  // base/dark 名字集合必须一一对应（少一个或多一个都判红）。
  if (baseMap && darkMap) {
    const baseNames = new Set(Object.keys(baseMap));
    const darkNames = new Set(Object.keys(darkMap));
    const onlyBase = [...baseNames].filter((n) => !darkNames.has(n));
    const onlyDark = [...darkNames].filter((n) => !baseNames.has(n));
    if (onlyBase.length) {
      problems.push(`✗ ${baseRel} 相对 ${darkRel} 多出令牌：${onlyBase.join('、')}`);
    }
    if (onlyDark.length) {
      problems.push(`✗ ${darkRel} 相对 ${baseRel} 多出令牌：${onlyDark.join('、')}`);
    }
  }

  // 取值比对：缺名已在上面报过，这里只报能取到值的条目。
  for (const token of TOKENS) {
    for (const [scheme, rel, map, field] of [
      ['base', baseRel, baseMap, 'base'],
      ['dark', darkRel, darkMap, 'dark'],
    ]) {
      if (!map || !(token.name in map)) continue;
      const actual = normHex(map[token.name]);
      const expect = normHex(token[field]);
      if (actual !== expect) {
        problems.push(`✗ ${rel}：令牌 ${token.name} 取值 ${map[token.name]}，期望 ${token[field]}`
          + `（${token.webui}；${scheme} 档）`);
      }
    }
  }
}

function checkNameSet(map, expectedNames, rel, problems) {
  const names = new Set(Object.keys(map));
  const missing = expectedNames.filter((n) => !names.has(n));
  const extra = [...names].filter((n) => !expectedNames.includes(n));
  if (missing.length) {
    problems.push(`✗ ${rel}：缺少令牌 ${missing.join('、')}`);
  }
  if (extra.length) {
    problems.push(`✗ ${rel}：多出未登记令牌 ${extra.join('、')}（真源表里没有这一项）`);
  }
}

/** 判据 3：DesktopSurfaceTokens.ets 数值档逐项相等。 */
function checkNumericTokens(texts, problems) {
  const text = texts.tokensEts;
  const rel = FILES.tokensEts;
  for (const token of NUMERIC_TOKENS) {
    const re = new RegExp(`export\\s+const\\s+${token.name}\\s*:\\s*number\\s*=\\s*`
      + `([0-9]+(?:\\.[0-9]+)?)`);
    const match = text.match(re);
    if (!match) {
      problems.push(`✗ ${rel}：抽不到 \`${token.name}\` 的 number 常量（${token.webui}）`);
      continue;
    }
    const actual = Number(match[1]);
    if (actual !== token.expect) {
      problems.push(`✗ ${rel}：\`${token.name}\` = ${match[1]}，期望 ${token.expect}`
        + `（${token.webui}）`);
    }
  }
}

/** 判据 4：深色缺口补齐登记。 */
function checkDarkColor(texts, problems) {
  const rel = FILES.darkColor;
  const map = parseColorEntries(texts.darkColor, rel, problems);
  if (!map) return;

  if (!('workspace_timeline_done' in map)) {
    problems.push(`✗ ${rel}：缺少 \`workspace_timeline_done\`（深色时间线完成态底色）`);
  }
  const hairline = map.desktop_hairline_l2;
  if (hairline === undefined) {
    problems.push(`✗ ${rel}：缺少 \`desktop_hairline_l2\``);
  } else if (normHex(hairline) !== normHex('#1FFFFFFF')) {
    problems.push(`✗ ${rel}：\`desktop_hairline_l2\` = ${hairline}，期望 #1FFFFFFF`
      + '（WebUI `--dsw-alias-border-l2` dark rgba(255,255,255,0.12)；旧值 #0FFFFFFF 偏淡）');
  }
}

/** 判断 ets 文件是否 import 了 DesktopSurfaceTokens（允许单行/多行 import 语句）。 */
function importsTokens(text) {
  const statements = text.split(';');
  return statements.some((stmt) => /\bimport\b/.test(stmt) && /DesktopSurfaceTokens/.test(stmt));
}

/** 判据 4b：主会话 Hero 显示 WebBrand 的固定品牌标题。 */
function checkBrandHero(texts, problems) {
  const brand = texts.webBrand.match(/^const HERO_LINE: string = "([^"\r\n]+)";/m)?.[1];
  const retired = /\bdesktop_(?:new_session_hero_(?:headline|preview)|preview_badge_fill|question_recommend_(?:ink|stroke))\b/;
  for (const key of ['baseStrings', 'enStrings']) {
    try {
      const entries = JSON.parse(texts[key]).string;
      const welcome = entries.filter(item => item.name === 'desktop_experiment_welcome');
      if (!brand || welcome.length !== 1 || welcome[0].value !== brand) {
        problems.push('✗ ' + FILES[key] + ' 的 desktop_experiment_welcome 必须与 WebBrand.HERO_LINE 一致');
      }
    } catch {
      problems.push('✗ 无法读取 ' + FILES[key] + ' 的标题资源');
    }
  }
  for (const key of ['baseStrings', 'enStrings', 'baseColor', 'darkColor', 'baseTokens', 'darkTokens', 'pane']) {
    if (retired.test(texts[key])) problems.push('✗ ' + FILES[key] + ' 仍含已退役的空会话标题或预览徽章资源');
  }
  const hero = bodyOfFunction(texts.pane, 'private NewSessionHero()').replace(/\/\/[^\n]*/g, '');
  const compact = bodyOfFunction(texts.pane, 'private compactHero()');
  if (!compact.includes('(this.heroWindowWidth > 0 ? this.heroWindowWidth : this.transcriptWidth) <= 640') ||
    !hero.includes('Row({ space: this.compactHero() ? 15 : 17 })') ||
    !hero.includes(".width(this.compactHero() ? 26 : 32).height(this.compactHero() ? 26 : 32)") ||
    !hero.includes('.fontSize(this.compactHero() ? 21 : 26).lineHeight(this.compactHero() ? 26 : 32)')) {
    problems.push('✗ Hero 品牌图、间距和标题行高应与 WebBrand 的 640px 断点一致');
  }
  if (!hero.includes("Text($r('app.string.desktop_experiment_welcome'))") ||
    !hero.includes(".fontColor($r('app.color.desktop_surface_label_primary'))") ||
    !hero.includes("Image($r('app.media.logo_dark'))") || !hero.includes('.fontWeight(FontWeight.Medium)')) {
    problems.push('✗ NewSessionHero 缺少品牌图、标题资源、字重或主文字颜色');
  }
  if (/\bthis\.(title|heroHeadline)\b/.test(hero) || (hero.match(/\bText\(/g) ?? []).length !== 1 ||
    hero.includes('desktop_question_recommend_fill')) {
    problems.push('✗ NewSessionHero 不能改用会话标题或额外显示预览徽章');
  }
}

/** 判据 5b：菜单材料浮层描边取 l3（`[data-menu-material]` 把 elevation-stroke-color 降档）。 */
function checkMenuStroke(texts, problems) {
  const text = texts.pane;
  if (!text.includes("app.color.desktop_hairline_l3")) {
    problems.push(`✗ ${FILES.pane}：菜单材料浮层描边必须取 \`app.color.desktop_hairline_l3\``
      + '（gradient-shadow-text.css:23-25 把菜单材料的描边降到 l3，比 l4 淡）');
  }
}

/** 判据 4c：时间线完成态两档都取 WebUI green-500（`state-success-primary`）。 */
function checkTimelineDone(texts, problems) {
  for (const [key, rel] of [['baseColor', FILES.baseColor], ['darkColor', FILES.darkColor]]) {
    const map = parseColorEntries(texts[key], rel, problems);
    if (!map) continue;
    const value = map.workspace_timeline_done;
    if (value === undefined) {
      problems.push(`✗ ${rel}：缺少 \`workspace_timeline_done\``);
      continue;
    }
    if (normHex(value) !== normHex('#22C55E')) {
      problems.push(`✗ ${rel}：\`workspace_timeline_done\` = ${value}，期望 #22C55E`
        + '（WebUI `--dsw-alias-state-success-primary` = green-500，两档同值）');
    }
  }
}

/** 判据 5：会话承载面禁裸色 + 走表面资源。 */
function checkConversationPane(texts, problems) {
  const text = texts.pane;
  const rel = FILES.pane;

  for (const color of FORBIDDEN_PANE_COLORS) {
    const count = text.match(new RegExp(color.replace(/[#]/g, '\\#'), 'gi'))?.length ?? 0;
    if (count > 0) {
      problems.push(`✗ ${rel}：残留写死浮层色 \`${color}\`（${count} 处，注释里也不许留，会误导下次改动）`);
    }
  }

  if (!importsTokens(text)) {
    problems.push(`✗ ${rel}：必须 import DesktopSurfaceTokens（圆角/模糊/描边数值档走单源）`);
  }

  for (const resource of REQUIRED_PANE_RESOURCES) {
    if (!text.includes(resource)) {
      problems.push(`✗ ${rel}：缺少表面资源引用 \`$r('${resource}')\``);
    }
  }
}

/** 判据 6：插件设置三张卡与 WebUI `.card` 同档。 */
function checkPluginSettings(texts, problems) {
  const text = texts.pluginSettings;
  const rel = FILES.pluginSettings;

  if (!importsTokens(text)) {
    problems.push(`✗ ${rel}：必须 import DesktopSurfaceTokens（卡片圆角走 `
      + '`DESKTOP_RADIUS_XL` 单源）');
  }

  const radiusXlCount = text.match(/\bDESKTOP_RADIUS_XL\b/g)?.length ?? 0;
  if (radiusXlCount < 3) {
    problems.push(`✗ ${rel}：\`DESKTOP_RADIUS_XL\` 仅 ${radiusXlCount} 处，至少 3 处`
      + '（三张原生卡对齐 WebUI `.card` 的 `--dsw-radius-xl`）');
  }

  if (!text.includes('desktop_hairline_l4')) {
    problems.push(`✗ ${rel}：缺少 \`desktop_hairline_l4\`（0.5px 描边，对齐 WebUI \`.card\` 边框）`);
  }

  // 卡片的旧形态是「四周 16 内边距 + 12 圆角」；字段里的 TextInput 仍可以是 12 档（WebUI 输入框就是 md），
  // 所以这里只钉卡片那一串，不搞全文件禁用。
  const oldBorder = text.match(/\.padding\(\s*16\s*\)\.borderRadius\(\s*12\s*\)/g)?.length ?? 0;
  if (oldBorder > 0) {
    problems.push(`✗ ${rel}：回到旧的 12 档卡片圆角 \`.padding(16).borderRadius(12)\`（${oldBorder} 处），`
      + '应换 `DESKTOP_RADIUS_XL` + `desktop_hairline_l4` 描边');
  }

  // 第 14 轮（R14-3）：三处保存钮（web / subagent / worktree）按 WebUI `.save` md 主按钮落地，
  // 不再用系统 Highlight；缺一个就判红。
  const savePrimary = text.match(/\.backgroundColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/g)?.length ?? 0;
  if (savePrimary < 3) {
    problems.push(`✗ ${rel}：md 主按钮底 \`desktop_surface_label_primary\` 仅 ${savePrimary} 处，至少 3 处`
      + '（web / subagent / worktree 保存钮，WebUI `SettingsForm.module.css:16-21`）');
  }
  if (!text.includes(".height(32)") || !text.includes('desktop_surface_layer3')) {
    problems.push(`✗ ${rel}：保存钮缺少 md 主按钮尺寸/前景（height 32 / desktop_surface_layer3）`);
  }
}

/** 判据 8：插件槽承载面（原生菜单卡 / 空态卡 / 状态卡）走同一套浮层材料。
 *
 * WebUI 的菜单浮层是「半透明填充 + backdrop blur + 0.5px 描边 + prominent 阴影」
 * （MenuSurface.module.css:21-23、Menu.module.css:7-15、gradient-shadow-text.css:20/36-37）。
 * 插件槽承载面此前是 `workspace_panel` 实底 + 裸黑阴影，深色下发死、亮色下挡不住底下内容。
 */
function checkPluginSurface(texts, problems) {
  const text = texts.pluginSurface;
  const rel = FILES.pluginSurface;
  if (text.length === 0) return;

  if (!importsTokens(text)) {
    problems.push(`✗ ${rel}：必须 import DesktopSurfaceTokens（圆角/模糊/描边单源）`);
  }

  const menuFill = text.match(/app\.color\.desktop_surface_menu_fill/g)?.length ?? 0;
  if (menuFill < 3) {
    problems.push(`✗ ${rel}：\`desktop_surface_menu_fill\` 仅 ${menuFill} 处，至少 3 处`
      + '（菜单卡 + 空态卡 + 加载/失败卡都要玻璃底，WebUI `--dsw-menu-surface-fill`）');
  }

  const blur = text.match(/\.backdropBlur\(DESKTOP_MENU_BLUR\)/g)?.length ?? 0;
  if (blur < 3) {
    problems.push(`✗ ${rel}：\`.backdropBlur(DESKTOP_MENU_BLUR)\` 仅 ${blur} 处，至少 3 处`
      + '（三张浮层卡都要模糊，WebUI `--dsw-menu-backdrop-filter`）');
  }

  for (const dead of ['#17000000', '#1A000000']) {
    const count = text.match(new RegExp(`'${dead}'`, 'gi'))?.length ?? 0;
    if (count > 0) {
      problems.push(`✗ ${rel}：残留裸黑阴影 \`${dead}\`（${count} 处），`
        + '应取 `desktop_surface_shadow_prominent`');
    }
  }

  if (!text.includes('app.color.desktop_surface_shadow_prominent')) {
    problems.push(`✗ ${rel}：缺少 \`desktop_surface_shadow_prominent\`（prominent elevation 色档）`);
  }

  // 菜单行 hover/focus 必须是半透明的 interactive-bg-hover，不是旧的实色 desktop_hover_fill。
  if (text.includes('app.color.desktop_hover_fill')) {
    problems.push(`✗ ${rel}：菜单行 hover 仍取实色 \`desktop_hover_fill\`，`
      + 'WebUI `--dsw-alias-interactive-bg-hover` 是半透明档（desktop_surface_hover）');
  }
  if (!text.includes('app.color.desktop_surface_hover')) {
    problems.push(`✗ ${rel}：缺少 \`desktop_surface_hover\`（菜单行 hover/focus 铺底）`);
  }

  if (!text.includes('app.color.desktop_hairline_l1')) {
    problems.push(`✗ ${rel}：菜单卡描边应取 \`desktop_hairline_l1\`（Menu.module.css:15 的 border-l1）`);
  }
}

/** 判据 9：桌面 chrome 的 hover wash 取半透明 hover 令牌，不是实色 `workspace_selection`。
 *
 * WebUI 的 `--dsw-alias-interactive-bg-hover` 是「亮 rgba(38,49,72,0.06) / 暗
 * rgba(255,255,255,0.08)」的薄纱（SidebarRoot.module.css:377-380,792-796、
 * dockkit.module.css:475-477,531-533）。原生侧此前把标题菜单钮、侧栏搜索/筛选、
 * 导航钮、坞关闭/更多/加号/拆分/全屏/收起、两条分隔条的 hover 全铺成不透明的
 * `workspace_selection`（亮 #ECEEF0 / 暗 #2D2D2E），深色下把底下内容盖住。
 */
function bodyOfFunction(text, signature) {
  const at = text.indexOf(signature);
  if (at < 0) return '';
  const start = text.indexOf('{', at);
  if (start < 0) return '';
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

function checkChromeHover(texts, problems) {
  const text = texts.workspace;
  const rel = FILES.workspace;
  if (text.length === 0) return;

  const chromeHover = bodyOfFunction(text, 'private chromeHoverFill(id: string): ResourceColor {');
  if (chromeHover.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`chromeHoverFill\`（hover 铺底的单源函数）`);
  } else if (!chromeHover.includes('app.color.desktop_surface_hover')) {
    problems.push(`✗ ${rel}：\`chromeHoverFill\` 未取 \`desktop_surface_hover\`（WebUI `
      + '`--dsw-alias-interactive-bg-hover` 的半透明 wash）');
  }

  // 阈值 4 = chromeHoverFill + newSessionFill 收起臂 + 侧栏分隔条 + 坞分隔条。
  const hoverCount = text.match(/app\.color\.desktop_surface_hover/g)?.length ?? 0;
  if (hoverCount < 4) {
    problems.push(`✗ ${rel}：\`desktop_surface_hover\` 仅 ${hoverCount} 处，至少 4 处`
      + '（chromeHoverFill / newSessionFill 收起臂 / 侧栏分隔条 / 坞分隔条）');
  }
}

/** 判据 7：系统高亮只允许留在插件设置保存钮上；会话提交钮按受控 hover 契约钉死。
 *
 * 2026-12-14 第二轮定稿：会话提交钮也是**品牌实底**（亮 #4176E6 / 暗 #7AAAFF），
 * 但系统 Highlight 是灰档，压在品牌蓝上会把色压灰；而 WebUI 的
 * `--dsw-alias-button-info-hover`（InputBar.module.css:415-419）是**同色系加深**，
 * 所以提交钮与加号/权限/hero 一样在**非沉浸分支**改受控铺底；tabBar 形态的沉浸材质
 * 保持基线（品牌 tint）不动，hover 不换 tint。
 * 第 14 轮（R14-3）：插件设置三处保存钮已按 WebUI `SettingsForm.module.css:16-21`
 * 改成 md 主按钮（`desktop_surface_label_primary` 底 / `desktop_surface_layer3` 字 /
 * 禁用 opacity .4 / `HoverEffect.None`），不再借用系统 Highlight；因此全站系统高亮均为 0 处。
 */
const HIGHLIGHT_BUDGET = {
  pluginSettings: 0,
  settingsPane: 0,
  workspace: 0,
};

/** 提交钮锚点：受控 hover 契约的窗口中心（key 唯一）。 */
const SUBMIT_ANCHOR = ".key('desktopComposerSubmit')";

function checkHoverEffect(texts, problems) {
  for (const [key, budget] of Object.entries(HIGHLIGHT_BUDGET)) {
    const count = texts[key].match(/\.hoverEffect\(HoverEffect\.Highlight\)/g)?.length ?? 0;
    if (count !== budget) {
      problems.push(`✗ ${FILES[key]}：系统高亮 ${count} 处，应为 ${budget} 处`
        + '（只有品牌实底钮可留系统高亮，其余走 `desktop_surface_hover` wash）');
    }
  }
  checkComposerSubmitHover(texts, problems);
}

/**
 * 判据 7-2：会话提交钮的受控 hover 契约（替掉旧的「提交钮必须保留 1 处系统高亮」）。
 *
 * 逐项钉死，缺一项都判红：
 *   · 系统高亮显式关掉（`HoverEffect.None`），会话区整体 0 处 Highlight；
 *   · 接线 `controlHover('composerSubmit', …)`，移出由 false 分支清 `hoveredControl`；
 *   · 禁用和发送中不进入 hover，普通禁用降至 0.4，发送中保持全亮；
 *   · 实底和沉浸材质的普通、悬停两档取一致的品牌令牌。
 */
function checkComposerSubmitHover(texts, problems) {
  const text = texts.pane;
  const rel = FILES.pane;
  if (text.length === 0) return;

  const highlight = text.match(/\.hoverEffect\(HoverEffect\.Highlight\)/g)?.length ?? 0;
  if (highlight > 0) {
    problems.push(`✗ ${rel}：会话区仍有 ${highlight} 处 \`HoverEffect.Highlight\``
      + '（提交钮已改受控 hover；系统灰档会与品牌底叠两层）');
  }

  const at = text.indexOf(SUBMIT_ANCHOR);
  if (at < 0) {
    problems.push(`✗ ${rel}：找不到提交钮锚点 \`${SUBMIT_ANCHOR}\`（无法核对受控 hover 契约）`);
    return;
  }
  // 断言限定在 desktopComposerSubmit 锚点之后的提交钮属性链，避免同材质的停止钮替它满足断言。
  const block = text.slice(at, at + 1700);

  if (!block.includes('.hoverEffect(HoverEffect.None)')) {
    problems.push(`✗ ${rel}：提交钮未显式关系统高亮（缺 \`.hoverEffect(HoverEffect.None)\`）`);
  }
  if (!block.includes("this.controlHover('composerSubmit', hovered)")) {
    problems.push(`✗ ${rel}：提交钮 hover 未接 \`controlHover('composerSubmit', hovered)\``);
  }

  // 禁用态（R12-1 #19）：WebUI InputBar.module.css:392-424 `.primary` 恒为 button-info-fill（品牌蓝），
  // 禁用只加整钮 opacity .4，不换灰底；sending 分支不计 disabled 淡化（:428-430）。
  // 底色：tabBar 材质态（且未禁用；禁用态回落实底，V-02 R14）透明 → 指针门（且未禁用）hover → 品牌 desktop_state_business_primary。
  const paint = /inTabBar\s*&&\s*this\.composerSendMaterial !== undefined\s*&&\s*!this\.primaryShowsDisabledStyle\(\)\s*\?\s*Color\.Transparent\s*:\s*\(\s*this\.primaryHovered\(\)\s*\?\s*\$r\('app\.color\.desktop_composer_submit_hover'\)\s*:\s*\$r\('app\.color\.desktop_state_business_primary'\)\s*\)/;
  if (!paint.test(block) || !text.includes("return this.hoverPointer && this.hoveredControl === 'composerSubmit' && !this.primaryDisabled();")) {
    problems.push(`✗ ${rel}：提交钮底色契约不全（应为「tabBar 材质态且未禁用→Color.Transparent（禁用回落实底）；`
      + '指针 hover（未禁用）→desktop_composer_submit_hover；否则 desktop_state_business_primary」）');
  }
  const doubleFade = block.includes('.opacity(');
  if (doubleFade || !block.includes('.enabled(!this.primaryDisabled())') || !text.includes("return !this.promptSending() && this.primaryDisabled();")) {
    problems.push(`✗ ${rel}：提交钮由 ArkUI disabled 单次淡化，`
      + '不得换 composer_selector_fill 灰底或 icon_tertiary 图标');
  }
  if (block.includes("app.color.composer_selector_fill") || block.includes('sys.color.icon_tertiary')) {
    problems.push(`✗ ${rel}：提交钮禁用态仍回退灰底/灰图标（WebUI .primary:disabled 只降 opacity 保持品牌蓝）`);
  }

  const material = '.systemMaterial(inTabBar && !this.primaryShowsDisabledStyle() ? '
    + '(this.primaryHovered() && this.composerSendMaterialHover !== undefined ? '
    + 'this.composerSendMaterialHover : this.composerSendMaterial) : undefined)';
  if (!block.replace(/\s+/g, ' ').includes(material)) {
    problems.push('提交钮的沉浸分支须保留禁用保护，悬停材质不可用时回落常驻品牌材质');
  }
  for (const [field, token] of [['composerSendMaterial', 'desktop_state_business_primary'],
    ['composerSendMaterialHover', 'desktop_composer_submit_hover']]) {
    if (!text.includes("private readonly " + field + " = composerButtonMaterial($r('app.color." + token + "'));")) {
      problems.push('提交钮材质未绑定 ' + token);
    }
  }

  // 移出：controlHover 的 false 分支必须清自己的 id，否则指针离开后 hover 底留在原地。
  const hoverFn = bodyOfFunction(text, 'private controlHover(id: string, hovered: boolean): void {');
  if (hoverFn.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`controlHover\`（受控 hover 的单源写入点）`);
  } else if (!/else if\s*\(this\.hoveredControl === id\)\s*\{\s*this\.hoveredControl = '';/.test(hoverFn)) {
    problems.push(`✗ ${rel}：\`controlHover\` 移出时不清 \`hoveredControl\`（hover 底会留在原地）`);
  }
}

/** 判据 7b：坞页签的激活底与 hover 面。
 *
 * WebUI dockkit `.tabActive{background:var(--dsw-alias-markdown-tag)}`（markdown-tag =
 * bluish-75/850），`.tab:hover{background:var(--dsw-alias-interactive-bg-hover)}` 且被
 * `.tabActive` 覆盖 ⇒ 激活 chip 不叠 wash、非激活 chip 才铺半透明档。原生原先两者同用
 * `workspace_selection`（亮 #ECEEF0 / 暗 #2D2D2E）+ 系统高亮，两档都对不上。
 */
function checkDockTab(texts, problems) {
  const text = texts.workspace;
  const rel = FILES.workspace;
  if (text.length === 0) return;

  if (!text.includes('app.color.desktop_dock_tab_active')) {
    problems.push(`✗ ${rel}：坞页签激活底未取 \`desktop_dock_tab_active\`（WebUI dockkit `
      + '`.tabActive` 的 `--dsw-alias-markdown-tag`）');
  }
  const dockTabBody = bodyOfFunction(text, 'private DockTab(index: number, tab: DesktopDockTab) {');
  const rowWash = /\.backgroundColor\(this\.dockTabQuiet\(index, tab\.id\)\s*\?\s*Color\.Transparent\s*:\s*this\.dockTabHovered\(index, tab\.id\)\s*\?\s*\$r\('app\.color\.desktop_surface_hover'\)\s*:\s*this\.rightDock\.panes\[index\]\?\.active\s*===\s*tab\.id\s*\?\s*\$r\('app\.color\.desktop_dock_tab_active'\)\s*:\s*Color\.Transparent\)/;
  if (!rowWash.test(dockTabBody)) {
    problems.push(`✗ ${rel}：坞页签外层 Row 底色未按「quiet→透明；dockTabHovered→`
      + '`desktop_surface_hover`；active→`desktop_dock_tab_active`；其余→透明」精确顺序落地');
  }
  if (!/chromeHover\('dockTab-'/g.test(text)) {
    problems.push(`✗ ${rel}：坞页签 hover 未写回 \`chromeHover('dockTab-…')\`（铺底不会生效）`);
  }
  if (!text.includes("chromeHoverFill('sidebarToggle')")) {
    problems.push(`✗ ${rel}：侧栏折叠钮未接 \`chromeHoverFill('sidebarToggle')\`（WebUI 用同一档 wash）`);
  }
  // 激活 chip 不允许再借选中态实底（那是会话行的口径，不是坞页签的）。
  const legacy = text.match(/rightDock\.panes\[index\]\?\.active === tab\.id \? \$r\('app\.color\.workspace_selection'\)/g)
    ?.length ?? 0;
  if (legacy > 0) {
    problems.push(`✗ ${rel}：坞页签激活底回到 \`workspace_selection\`（${legacy} 处）`);
  }
}

/** 判据 7c：设置页的 wash 单源（导航格 + 紧凑页签 chip）。 */
function checkSettingsHover(texts, problems) {
  const text = texts.settingsPane;
  const rel = FILES.settingsPane;
  if (text.length === 0) return;
  if (!text.includes('@State private hoveredNavId: string')) {
    problems.push(`✗ ${rel}：缺少 \`hoveredNavId\` 状态（导航格 hover 归属）`);
  }
  if (!text.includes('@State private hoveredChipId: string')) {
    problems.push(`✗ ${rel}：缺少 \`hoveredChipId\` 状态（紧凑页签 chip hover 归属）`);
  }
  const hover = text.match(/app\.color\.desktop_surface_hover/g)?.length ?? 0;
  if (hover < 2) {
    problems.push(`✗ ${rel}：\`desktop_surface_hover\` 仅 ${hover} 处，至少 2 处`
      + '（导航格 + 紧凑页签 chip）');
  }
}

/** 判据 10：危险菜单行的 hover/focus 取 danger wash。
 *
 * WebUI `Menu.module.css:357-360` `.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}`
 * （base rgba(236,19,19,0.05) / dark rgba(242,90,90,0.15)）。插件槽菜单行原先只把墨色转红，
 * hover 仍走通用 wash；原生右键菜单（DesktopMenuList）的 danger 行也只用系统高亮。
 */
function checkMenuDanger(texts, problems) {
  const surface = texts.pluginSurface;
  if (surface.length > 0) {
    if (!/item\.danger\s*\?\s*\$r\('app\.color\.desktop_surface_hover_danger'\)/.test(surface)) {
      problems.push(`✗ ${FILES.pluginSurface}：菜单行 hover 没有 danger 分支`
        + '（应为 `item.danger ? $r(\'app.color.desktop_surface_hover_danger\') : …`）');
    }
  }
  const list = texts.menuList;
  if (list.length > 0) {
    if (!list.includes('app.color.desktop_surface_hover_danger')) {
      problems.push(`✗ ${FILES.menuList}：危险行的 hover 未取 \`desktop_surface_hover_danger\``);
    }
    // R388+：普通菜单行同样按键盘焦点可见性亮 wash，active = 可用 && (hovered ||
    // (focused && (focusVisible || fileFocusVisible)))，再在 active 内按 danger 分两档。
    const rowBg = bodyOfFunction(list, 'private rowBackground(): ResourceColor {');
    if (rowBg.length === 0) {
      problems.push(`✗ ${FILES.menuList}：找不到 \`rowBackground\`（危险行 hover wash 承载点）`);
    } else {
      if (!/@State private hovered: boolean/.test(list) ||
        !/const active: boolean = this\.rowEnabled && \(this\.hovered \|\|[\s\S]{0,80}?this\.focused && \(this\.focusVisible \|\| this\.fileFocusVisible\)\)\);/.test(rowBg)) {
        problems.push(`✗ ${FILES.menuList}：危险行没有按 \`hovered\` / 键盘焦点可见性分 danger / 普通两档 wash`);
      }
      if (!/return active \?\s*\(this\.danger \? \$r\('app\.color\.desktop_surface_hover_danger'\) : \$r\('app\.color\.desktop_surface_hover'\)\) :\s*Color\.Transparent;/.test(rowBg)) {
        problems.push(`✗ ${FILES.menuList}：危险行没有按 \`hovered\` 状态分 danger / 普通两档 wash`);
      }
    }
  }
}

/** 判据 11：右坞浮板外壳对齐 WebUI dockkit `.float`。
 *
 * `dockkit.module.css:767-775`：`background: --dsw-alias-bg-layer-2`、
 * `border-radius: --dsw-radius-panel`（28）、无独立边框（外沿由 prominent elevation 的
 * l2 描边给出）、`box-shadow: --dsw-elevation-prominent`；激活浮板保持同一外壳。
 * 原生此前是 12 圆角 + 1px 实线（聚焦时系统蓝）+ 22px/25% 黑影。
 */
function checkFloatPane(texts, problems) {
  const rel = FILES.workspace;
  if (texts.workspace.length === 0) return;
  const body = bodyOfFunction(texts.workspace, 'private FloatingDockPane(panel: DesktopDockFloat) {');
  if (body.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`FloatingDockPane\`（右坞浮板外壳）`);
    return;
  }
  if (!body.includes('.borderRadius(DESKTOP_RADIUS_PANEL)')) {
    problems.push(`✗ ${rel}：浮板圆角未取 \`DESKTOP_RADIUS_PANEL\`（WebUI \`.float\` 是 28）`);
  }
  if (!body.includes('app.color.desktop_surface_layer2')) {
    problems.push(`✗ ${rel}：浮板底色未取 \`desktop_surface_layer2\`（WebUI \`bg-layer-2\`）`);
  }
  if (!body.includes('DESKTOP_HAIRLINE_BORDER') || !body.includes('app.color.desktop_hairline_l2')) {
    problems.push(`✗ ${rel}：浮板描边未取 0.5 / \`desktop_hairline_l2\``
      + '（WebUI elevation-stroke-color 回绑 border-l2）');
  }
  if (!body.includes('app.color.desktop_surface_shadow_prominent')) {
    problems.push(`✗ ${rel}：浮板阴影未取 \`desktop_surface_shadow_prominent\``);
  }
  if (body.includes('#40000000') || body.includes('radius: 22')) {
    problems.push(`✗ ${rel}：浮板阴影回旧的 22px / #40000000 裸黑`);
  }
  if (body.includes('sys.color.ohos_id_color_activated')) {
    problems.push(`✗ ${rel}：浮板聚焦又画系统蓝边（WebUI 激活浮板保持同一外壳）`);
  }
}

/** 判据 12：会话 `.header` 的底部分隔线取 border-l3。
 *
 * WebUI `ConversationRoot.module.css:30`：`.header{border-bottom:0.5px solid var(--dsw-alias-border-l3)}`；
 * 原生页签行已用 `desktop_chrome_divider`（#1F000000 / #29FFFFFF = 0.12 / 0.16），
 * 无页签分支却还用 `workspace_border`（#1A191C20 / #33FFFFFF = 0.10 / 0.20）。
 */
function checkHeaderHairline(texts, problems) {
  const rel = FILES.pane;
  if (texts.pane.length === 0) return;
  const block = texts.pane.match(
    /width: \{ bottom: this\.blankHeaderChrome\(\)[\s\S]{0,260}color: \$r\('app\.color\.([a-z_]+)'\)/);
  if (block === null) {
    problems.push(`✗ ${rel}：找不到会话头的底部分隔线块（blankHeaderChrome 分支）`);
  } else if (block[1] !== 'desktop_chrome_divider') {
    problems.push(`✗ ${rel}：会话头分隔线取的是 \`${block[1]}\`，应为 \`desktop_chrome_divider\`（border-l3）`);
  }
}

/** 判据 16：Hero 原版选项钮对齐 WebUI `.workspace`。
 *
 * WebUI `HeroShell.module.css:152-167`：`min-height: 28px`、`padding: 0 8px`、
 * `border-radius: var(--dsw-radius-sm)`（8）、`font-size: 13px / line-height: 20px /
 * font-weight: 500`、透明底；hover/展开取 `interactive-bg-hover`（:169-176）。
 * 原生按钮 key `desktopHeroOriginalOptions`；字号档 `DESKTOP_TYPE_TABLE`=13、行高
 * `DESKTOP_TYPE_SMALL_LINE`=20、圆角 `DESKTOP_RADIUS_SM`=8 已在共享数值档。
 */
function checkHeroWorkspaceButton(texts, problems) {
  const text = bodyOfFunction(texts.pane, 'private HeroWorkspaceRow()');
  const rel = FILES.pane;
  const at = text.indexOf("'desktopHeroOriginalOptions'");
  if (at < 0) {
    problems.push(`✗ ${rel}：找不到 Hero 原版选项钮 \`desktopHeroOriginalOptions\``);
    return;
  }
  // 窗口取 key 两侧：字号/行高/字重落在按钮内部的 Text（ButtonAttribute 没有 lineHeight），
  // 在 key 之前；几何/hover 在 key 之后。两侧各留足余量，仍以 key 为唯一锚点。
  const block = text.slice(Math.max(0, at - 700), at + 1200);
  const anchors = [
    [/\.fontSize\(DESKTOP_TYPE_TABLE\)/, '字号 13（xs-strong-13）'],
    [/\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/, '行高 20px'],
    [/\.fontWeight\(FontWeight\.Medium\)/, '字重 500'],
    [/\.height\(28\)/, '高度 28px'],
    [/\.padding\(\{\s*left:\s*8,\s*right:\s*8\s*\}\)/, '内边距 0 8px'],
    [/\.borderRadius\(DESKTOP_RADIUS_SM\)/, '圆角 sm=8'],
    [/\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/, '文字色显式绑 label-primary'],
  ];
  for (const [re, label] of anchors) {
    if (!re.test(block)) {
      problems.push(`✗ ${rel}：Hero 选项钮缺 ${label}（WebUI HeroShell.module.css:152-167 .workspace）`);
    }
  }
}

/** 判据 17：输入框右内边距对齐 WebUI `.input`。
 *
 * WebUI `InputBar.module.css:196`：`.input { padding: 4px 8px 0 14px }`；右内边距 8px，
 * 滚动条沟槽由外层 `.scroll` 的 `margin-right: 4px`（:145-151）承担。原生此前右内边距 12，
 * 比参考多留 4vp。
 */
function checkComposerEditorPadding(texts, problems) {
  const text = texts.pane;
  const rel = FILES.pane;
  if (text.length === 0) return;
  if (!/\.padding\(\{\s*left:\s*14,\s*right:\s*8,\s*top:\s*7\s*\}\)/.test(text)) {
    problems.push(`✗ ${rel}：输入框内边距未补偿原生行高差 WebUI \`.input\`（InputBar.module.css:196）：`
      + '应为 `{ left: 14, right: 8, top: 7 }`');
  }
  if (/\.padding\(\{\s*left:\s*14,\s*right:\s*12,\s*top:\s*4\s*\}\)/.test(text)) {
    problems.push(`✗ ${rel}：输入框右内边距仍为 12（WebUI \`.input\` 右内边距是 8）`);
  }
}

/** 判据 18：第二轮会话区几何（G-4 卡描边 / G-5 页签行高 / G-2 附件条 / G-3 通知 pill）。 */
function checkRound2ConversationGeometry(texts, problems) {
  const text = texts.pane;
  const rel = FILES.pane;
  if (text.length === 0) return;

  // G-4：输入卡描边走 elevation-soft 的 0.5px l2 发丝，悬浮拖入才改品牌色。
  if (!/\.border\(\{\s*width:\s*DESKTOP_HAIRLINE_BORDER,\s*radius:\s*28,\s*color: this\.attachmentOver \? \$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/.test(text)) {
    problems.push(`✗ ${rel}：输入卡描边未走 0.5px \`DESKTOP_HAIRLINE_BORDER\` + \`desktop_hairline_l2\``
      + '（WebUI InputBar.module.css:68-69 / gradient-shadow-text.css:33,38-39）');
  }
  if (/\.border\(\{\s*width:\s*1,\s*radius:\s*28/.test(text)) {
    problems.push(`✗ ${rel}：输入卡仍是 1px 实边（WebUI 描边是 0.5px l2 发丝档）`);
  }

  // G-5：页签字行高 16px（ConversationRoot.module.css:257）。
  if (!/\.fontSize\(Fs\.COMPACT\)\.lineHeight\(16\)\.fontWeight\(FontWeight\.Medium\)/.test(text)) {
    problems.push(`✗ ${rel}：视图页签 Text 缺行高 16（WebUI \`.tab\` line-height 16px）`);
  }

  // G-2：附件条容器 padding `2px 10px 0`（ComposerAttachments.module.css:3）；−6 负 margin 记平台限制。
  if (!/\.padding\(\{\s*left:\s*10,\s*right:\s*10,\s*top:\s*2\s*\}\)/.test(text)) {
    problems.push(`✗ ${rel}：附件条容器内边距未对齐 \`.rail\`（应为 { left: 10, right: 10, top: 2 }）`);
  }
  if (/\.padding\(\{\s*left:\s*12,\s*right:\s*12,\s*top:\s*10\s*\}\)/.test(text)) {
    problems.push(`✗ ${rel}：附件条容器内边距仍是旧档 12/12/10（WebUI \`.rail\` 是 2/10/0）`);
  }

  // G-3：通知行收成 pill —— Column 内边距 4/8、圆角 md 12、hover 铺底，文字 12/18。
  const noticeAt = text.indexOf("'desktopComposerSendNotice'");
  if (noticeAt < 0) {
    problems.push(`✗ ${rel}：找不到通知行 \`desktopComposerSendNotice\``);
  } else {
    const noticeBlock = text.slice(noticeAt - 500, noticeAt + 1200);
    const noticeAnchors = [
      [/\.padding\(\{\s*left:\s*8,\s*right:\s*8,\s*top:\s*4,\s*bottom:\s*4\s*\}\)/, 'pill 内边距 4/8'],
      [/\.borderRadius\(Radius\.M\)/, 'pill 圆角 md=12'],
      [/app\.color\.desktop_surface_hover/, 'pill hover 铺底'],
      [/\.fontSize\(DESKTOP_TYPE_SMALL\)\.lineHeight\(DESKTOP_TYPE_BADGE_LINE\)/, '通知字 12/18'],
    ];
    for (const [re, label] of noticeAnchors) {
      if (!re.test(noticeBlock)) {
        problems.push(`✗ ${rel}：通知行缺 ${label}（WebUI InputBar.module.css:42-52 .notice）`);
      }
    }
  }
}

/** 判据 19：第二轮共享控件几何（G-6 重试缩进 / G-10a 计划模式 / G-10b 模型选择 / G-10c 语音圆钮）。 */
function checkRound2SharedControls(texts, problems) {
  const notices = texts.notices;
  if (notices.length > 0) {
    // G-6：`.retryDetails` 左缩进 `22px + body delta`（MessageItem.module.css:247）。
    if (!/private\s+retryDetailIndent\(\):\s*number\s*\{\s*return 22 \+ \(this\.fontSize - 14\);/.test(notices)) {
      problems.push(`✗ ${FILES.notices}：缺 \`retryDetailIndent()\`（应为 22 + body delta，WebUI :247）`);
    }
    if (!/\.padding\(\{\s*left: this\.retryDetailIndent\(\) \}\)/.test(notices)) {
      problems.push(`✗ ${FILES.notices}：重试详情缩进未接 \`retryDetailIndent()\``);
    }
    if (/\.padding\(\{\s*left: 14 \}\)/.test(notices)) {
      problems.push(`✗ ${FILES.notices}：重试详情缩进仍是写死 14（WebUI 是 22 + body delta）`);
    }
  }

  const planChip = texts.planChip;
  if (planChip.length > 0) {
    // G-10a：计划模式 chip 行高 20（PlanModeControl.module.css:21-22）。
    if (!/\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/.test(planChip)) {
      problems.push(`✗ ${FILES.planChip}：chip Text 缺行高 20（WebUI \`.chip\` line-height 20px）`);
    }
  }

  const modelPicker = texts.modelPicker;
  if (modelPicker.length > 0) {
    // G-10b：模型选择 trigger 两条文案行高 20（ModelSelect.module.css:29）。
    // 只认 trigger 的两条具体 Text，不按全文件同名常量计数（DrillRow 也用该常量）。
    const triggerLines = [
      ['modelCaption', /Text\(this\.modelCaption\(\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/],
      ['triggerEffortCaption', /Text\(this\.triggerEffortCaption\(\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/],
    ];
    for (const [label, pattern] of triggerLines) {
      if (!pattern.test(modelPicker)) {
        problems.push(`✗ ${FILES.modelPicker}：trigger 的 ${label} 文案缺行高 20（应 \`.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)\``
          + '，WebUI `.trigger` line-height 20px）');
      }
    }
  }

  const voiceInput = texts.voiceInput;
  if (voiceInput.length > 0) {
    // G-10c：语音 Action 圆钮常驻选择器底色（VoiceInput.module.css:4）。
    if (!/app\.color\.composer_selector_fill/.test(voiceInput)) {
      problems.push(`✗ ${FILES.voiceInput}：语音圆钮缺 \`composer_selector_fill\` 底色`
        + '（WebUI `.roundButton` background --dsw-specific-selector）');
    }
  }
}

/** 判据 20：第三轮收口几何（G-11a 队列坞 / G-11b 上下文计量 / R-1 文件卡 / R-3·R-4 语音）。 */
function checkRound3Geometry(texts, problems) {
  const queueDock = texts.queueDock;
  if (queueDock.length > 0) {
    // G-11a：`.header` 与 `.row` 圆角 md 12（QueueDock.module.css:72,130）；`.count` 行高 24（:101）。
    const radiusMd = queueDock.match(/\.borderRadius\(Radius\.M\)/g)?.length ?? 0;
    if (radiusMd < 2) {
      problems.push(`✗ ${FILES.queueDock}：header / row 的 md 圆角 12 仅 ${radiusMd} 处，至少 2 处`
        + '（WebUI `.header`/`.row` radius-md）');
    }
    if (!/\.lineHeight\(DESKTOP_TYPE_BODY_LINE\)/.test(queueDock)) {
      problems.push(`✗ ${FILES.queueDock}：计数文字缺行高 24（WebUI \`.count\` line-height 24px）`);
    }
  }

  const contextMeter = texts.contextMeter;
  if (contextMeter.length > 0) {
    // G-11b：`.trigger` 竖向 padding 1px（ContextMeter.module.css:14）；行高 20 已在 Text 上。
    if (!/\.padding\(\{\s*left:\s*8,\s*right:\s*8,\s*top:\s*1,\s*bottom:\s*1\s*\}\)/.test(contextMeter)) {
      problems.push(`✗ ${FILES.contextMeter}：trigger 缺竖向 padding 1（WebUI \`.trigger\` padding 1px 8px）`);
    }
  }

  const fileCard = texts.fileCard;
  if (fileCard.length > 0) {
    // R-1：`.fileCard` 描边 border-l2、底 input-major（MessageItem.module.css:314,316）。
    if (!/app\.color\.desktop_hairline_l2/.test(fileCard)) {
      problems.push(`✗ ${FILES.fileCard}：文件卡描边未取 \`desktop_hairline_l2\`（WebUI border-l2）`);
    }
    if (!/app\.color\.desktop_surface_layer2/.test(fileCard)) {
      problems.push(`✗ ${FILES.fileCard}：文件卡底色未取 \`desktop_surface_layer2\`（WebUI input-major）`);
    }
    if (/app\.color\.workspace_border/.test(fileCard)) {
      problems.push(`✗ ${FILES.fileCard}：文件卡描边仍用偏重的 \`workspace_border\`（应回 border-l2）`);
    }
    if (/app\.color\.workspace_panel/.test(fileCard)) {
      problems.push(`✗ ${FILES.fileCard}：文件卡底色仍用 \`workspace_panel\`（应回 input-major 档）`);
    }
  }

  const voiceInput = texts.voiceInput;
  if (voiceInput.length > 0) {
    // R-3：圆钮 hover 换 hover-solid（VoiceInput.module.css:6）。
    if (!/app\.color\.desktop_surface_hover_solid/.test(voiceInput)) {
      problems.push(`✗ ${FILES.voiceInput}：圆钮缺 hover-solid 档（WebUI \`.roundButton:hover\`）`);
    }
    // R-4：静止 `.trigger` 盒 28（VoiceInput.module.css:1）。
    const idleBlock = voiceInput.slice(voiceInput.indexOf("'desktopVoiceStart'") - 220,
      voiceInput.indexOf("'desktopVoiceStart'") + 120);
    if (!/\.width\(28\)\.height\(28\)/.test(idleBlock)) {
      problems.push(`✗ ${FILES.voiceInput}：静止入口钮盒未对齐 28（WebUI \`.trigger\` width 28px）`);
    }
  }
}

/**
 * 判据 21：assistant-render 正文槽注册计数接线（方案 A：surface 回调 ⇒ Workspace @State ⇒ pane @Prop）。
 *
 * 链路：`DesktopNativePluginSurface` 把快照 `chatBodySlotCount` 落成 @State 并经 `onChatBodySlots`
 * 回调上提；`DesktopWorkspace` 收为 `@State chatBodySlotCount` 并透传 pane；`DesktopConversationPane`
 * 的 `showsOriginalAssistantRender` 判定为「围栏 OR count>0」。count 默认 0，无插件场景行为不变。
 */
function checkRound5ChatBodySlots(texts, problems) {
  const pane = texts.pane;
  const surface = texts.pluginSurface;
  const workspace = texts.workspace;

  if (!/@Prop\s+chatBodySlotCount:\s*number\s*=\s*0/.test(pane)) {
    problems.push(`✗ ${FILES.pane}：缺 ` + '`@Prop chatBodySlotCount: number = 0`（计数未透传到面板）');
  }
  if (!/replyHasMarkdownFence\(tail\.text\)\s*\|\|\s*this\.chatBodySlotCount\s*>\s*0/.test(pane)) {
    problems.push(`✗ ${FILES.pane}：原版渲染入口判定未含「围栏 || count>0」臂`);
  }

  if (!/onChatBodySlots:\s*\(count:\s*number,\s*names:\s*string\[\]\)/.test(surface)) {
    problems.push(`✗ ${FILES.pluginSurface}：缺 ` + '`onChatBodySlots(count, names)` 回调声明');
  }
  if (!/this\.onChatBodySlots\(/.test(surface)) {
    problems.push(`✗ ${FILES.pluginSurface}：回调未被调用（计数没有上提到宿主）`);
  }
  if (!/snapshot\.chatBodySlotCount/.test(surface)) {
    problems.push(`✗ ${FILES.pluginSurface}：未读快照 ` + '`chatBodySlotCount`');
  }

  if (!/@State private chatBodySlotCount:\s*number\s*=\s*0/.test(workspace)) {
    problems.push(`✗ ${FILES.workspace}：缺 ` + '`@State chatBodySlotCount`（宿主未收计数）');
  }
  if (!/chatBodySlotCount:\s*this\.chatBodySlotCount/.test(workspace)) {
    problems.push(`✗ ${FILES.workspace}：计数未作为 ` + '`chatBodySlotCount` prop 透传给 pane');
  }
  if (!/onChatBodySlots:/.test(workspace)) {
    problems.push(`✗ ${FILES.workspace}：会话视图面未接 ` + '`onChatBodySlots` 回填');
  }
}

/**
 * 判据 13：PEND-01 API<26 弹窗回退卡片面口径在单源里成对登记。
 *
 * WebUI `dsh-client-ui-primitives/src/client/Modal.module.css:33-48` `.dialog`：
 * `background: --dsw-alias-bg-layer-2`、描边由 elevation-prominent 的 l4 发丝承担、
 * `box-shadow: --dsw-elevation-prominent`、`border-radius: --dsw-radius-panel`（28）。
 * platform Kit 定回退口径（三端共用），entry 表面令牌文件登记同款配方引用；
 * 回退不许再落不透明 `workspace_panel`。
 */
function checkDialogFallbackContract(texts, problems) {
  const kit = texts.materialKit;
  const kitRel = FILES.materialKit;
  const kitAnchors = [
    'desktop_surface_layer2',
    'desktop_hairline_l4',
    'desktop_surface_shadow_prominent',
    'DESKTOP_RADIUS_PANEL',
    'DESKTOP_HAIRLINE_BORDER',
  ];
  if (kit.length > 0) {
    for (const anchor of kitAnchors) {
      if (!kit.includes(anchor)) {
        problems.push(`✗ ${kitRel}：回退卡片口径缺 \`${anchor}\`（PEND-01：layer2 底 + l4 描边 + `
          + 'prominent 阴影 + panel 28 圆角）');
      }
    }
    if (!kit.includes('Modal.module.css')) {
      problems.push(`✗ ${kitRel}：回退口径未挂 WebUI 真源锚点 \`Modal.module.css\``);
    }
  }

  const tokens = texts.tokensEts;
  const tokensRel = FILES.tokensEts;
  const recipeAnchors = [
    'desktop_surface_layer2',
    'desktop_hairline_l4',
    'desktop_surface_shadow_prominent',
    'DESKTOP_RADIUS_PANEL',
  ];
  if (tokens.length > 0) {
    for (const anchor of recipeAnchors) {
      if (!tokens.includes(anchor)) {
        problems.push(`✗ ${tokensRel}：回退配方登记缺 \`${anchor}\`（PEND-01 卡片面口径）`);
      }
    }
  }
}

/**
 * 判据 14：设置导航格几何对齐 WebUI `.navCell`（含窄窗紧凑页签）。
 *
 * WebUI `SettingsRoot.module.css:173-190`：高 40、gap 8、`--dsw-radius-md`（12）、
 * 14/22、选中 `--dsw-specific-sidebar-nav-item-active`；紧凑档 `:327-331`：
 * min-width 108、padding 0 14px。
 */
function checkSettingsNavCell(texts, problems) {
  const text = texts.settingsPane;
  const rel = FILES.settingsPane;
  if (text.length === 0) return;

  const anchors = [
    [/\.width\(this\.settingsCompact \? LayoutPolicy\.wrapContent : '100%'\)\.height\(40\)/, '高度 40px'],
    [/\.borderRadius\(12\)/, '圆角 md=12'],
    [/Row\(\{ space: 8 \}\)/, '格内 gap 8'],
    [/fontSize\(14\)\.lineHeight\(22\)/, '字号 14 / 行高 22'],
    [/app\.color\.desktop_settings_nav_selected/, '选中底 nav_selected'],
    [/minWidth: this\.settingsCompact \? 108 : 0/, '紧凑档 minWidth 108'],
    [/\.constraintSize\(\{ minWidth: this\.settingsCompact \? 80 : 0 \}\)\s*\n\s*\.justifyContent\(this\.settingsCompact \? FlexAlign\.Center : FlexAlign\.Start\)/, '紧凑格内容居中（内层 minWidth 80 抵扣左右内距 28）'],
  ];
  for (const [re, label] of anchors) {
    if (!re.test(text)) {
      problems.push(`✗ ${rel}：导航格缺 ${label}（WebUI \`.navCell\` 对齐锚点）`);
    }
  }
  const cell = bodyOfFunction(text, 'private desktopNavCell(id: string, index: number) {');
  if (/measureText\(|compactNavCellWidth\(|navLabelMeasure\(/.test(cell)) {
    problems.push(`✗ ${rel}：紧凑导航格应纯布局（wrapContent + minWidth），不得逐格测量/缓存宽度`);
  }
}

/** 判据 22：嵌入坞主机（非浮板）外壳对齐 WebUI `.tabHost:not(.float)`。
 *
 * dockkit.module.css:170-173 `.tabHost:not(.float), .emptyTabHost { background: var(--dsw-alias-bg-base) }`；
 * SidebarRight.module.css:37-55 `.panel` 无背景 / 描边 / 圆角 / 投影。原生此前把嵌入坞也套成浮动卡：
 * radius 16 + workspace_panel 底 + shadow r8/#0A000000/offsetY3 + 顶 12/右 8 内边距；浮动卡外壳只属于
 * `.float`（判据 11 FloatingDockPane），嵌入坞不应当有。
 */
function checkDockedHostShell(texts, problems) {
  const rel = FILES.workspace;
  if (texts.workspace.length === 0) return;
  const body = bodyOfFunction(texts.workspace, 'private RightDock() {');
  if (body.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`RightDock\`（嵌入坞主机外壳）`);
    return;
  }
  if (!body.includes('app.color.start_window_background')) {
    problems.push(`✗ ${rel}：嵌入坞主机底色未取 bg-base（start_window_background；dockkit.module.css:170-173）`);
  }
  if (body.includes('app.color.workspace_panel')) {
    problems.push(`✗ ${rel}：嵌入坞主机仍套卡片底 \`workspace_panel\`（WebUI 非浮板 tabHost 取 bg-base）`);
  }
  if (/\.shadow\(/.test(body)) {
    problems.push(`✗ ${rel}：嵌入坞主机仍带投影（WebUI 非浮板 tabHost 无 elevation 阴影）`);
  }
  if (/\.borderRadius\(/.test(body)) {
    problems.push(`✗ ${rel}：嵌入坞主机仍带卡片圆角（WebUI 非浮板 tabHost 无独立圆角）`);
  }
  if (/\.padding\(\{\s*top:\s*12/.test(body)) {
    problems.push(`✗ ${rel}：嵌入坞主机仍保留浮动卡内边距（顶 12 / 右 8；WebUI \`.panel\` 边缘对齐）`);
  }
  if (body.includes('#0A000000')) {
    problems.push(`✗ ${rel}：嵌入坞主机残留裸黑投影 \`#0A000000\``);
  }
}

/** 判据 23：坞页签字号取正文下一档 secondary（13px 基线）。
 *
 * dockkit.module.css:367 `.tab { font-size: var(--dsh-content-font-size-secondary, 13px) }`；
 * 二级字号公式 min(body − 1, max(13, body − 2))（design-platform.css:58），由
 * `desktopSecondaryFontSize` 单源给出。原生此前写死 12，既不是 13 基线也不随字号设置缩放。
 */
function checkDockTabTypography(texts, problems) {
  const rel = FILES.workspace;
  if (texts.workspace.length === 0) return;
  const body = bodyOfFunction(texts.workspace, 'private DockTab(index: number, tab: DesktopDockTab) {');
  if (body.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`DockTab\`（坞页签）`);
    return;
  }
  if (!/\.fontSize\(desktopSecondaryFontSize\(this\.typography\.textSize\)\)/.test(body)) {
    problems.push(`✗ ${rel}：坞页签字号未取 \`desktopSecondaryFontSize\`（WebUI \`.tab\` secondary 13px）`);
  }
  if (/\.fontSize\(12\)/.test(body)) {
    problems.push(`✗ ${rel}：坞页签字号仍写死 12（WebUI secondary 基线是 13，且要随字号设置缩放）`);
  }
}

/** 判据 24：行内 code 回退档字号对齐 WebUI 12px（+code 增量）。
 *
 * gradient-shadow-text.css:163/167 `--dsw-font-markdown-code: calc(12px + code-delta)`；胶囊用法
 * MarkdownText.module.css:177-188；代码块 11px（gradient-shadow-text.css:170）。
 * 原生已配 typography 时走 codeSize + 1；未配 typography 的回退档此前沿用正文字号 size，
 * 应为 12 = CODE_BASE_SIZE + 1。
 */
function checkMarkdownInlineCode(texts, problems) {
  const rel = FILES.markdownRenderer;
  const text = texts.markdownRenderer;
  if (text.length === 0) return;
  if (!/\(this\.typography === undefined \? CODE_BASE_SIZE : this\.typography\.codeSize\) \+ 1/.test(text)) {
    problems.push(`✗ ${rel}：行内 code 回退档未取 12（CODE_BASE_SIZE + 1；WebUI inline code 12px）`);
  }
  if (/this\.typography === undefined \?\s*size\s*:\s*this\.typography\.codeSize \+ 1/.test(text)) {
    problems.push(`✗ ${rel}：行内 code 回退档仍沿用正文字号（未配 typography 时应为 12px）`);
  }
}

/** 判据 25：表格正文行线色取 border-l2（表头 l3）。
 *
 * MarkdownText.module.css:263 th `border-bottom: 0.5px solid border-l3`；:273 td `border-bottom:
 * 0.5px solid border-l2`。原生正文行此前用 `workspace_border`（亮 0.10 暖灰 / 暗 0.20），
 * 应回 `desktop_hairline_l2`（亮 #1A000000 / 暗 #1FFFFFFF）。
 */
function checkMarkdownTableBorder(texts, problems) {
  const rel = FILES.markdownRenderer;
  const text = texts.markdownRenderer;
  if (text.length === 0) return;
  const rowLine = text.match(/color: header \? \$r\('app\.color\.([a-z0-9_]+)'\) : \$r\('app\.color\.([a-z0-9_]+)'\)/);
  if (rowLine === null) {
    problems.push(`✗ ${rel}：找不到表格行线块（th/td border-bottom 0.5px）`);
    return;
  }
  if (rowLine[1] !== 'markdown_table_header_border') {
    problems.push(`✗ ${rel}：表头行线取的是 \`${rowLine[1]}\`，应为 \`markdown_table_header_border\`（border-l3）`);
  }
  if (rowLine[2] !== 'desktop_hairline_l2') {
    problems.push(`✗ ${rel}：表格正文行线取的是 \`${rowLine[2]}\`，应为 \`desktop_hairline_l2\`（border-l2）`);
  }
}


/** 判据 27：Markdown 会话代码块工具栏对齐 CodeToolbar.tsx / CodeCard.module.css。
 *
 * 头部 gap 12（:14），语言取 label-tertiary 且不支持高亮时回退 codeLabel（CodeToolbar.tsx:44；
 * CodeCard.module.css:30-34），动作组 gap 4（:43-48），头部 padding 恒为 10/18/8/22（:15，
 * diff 围栏只改正文 pre 的 16 行内距，CodeBlock.module.css:149-151）；按钮 24×24 / r8 /
 * label-secondary / hover interactive-bg-hover / focus-visible 1px 外扩 2px 品牌色（:56-79）。
 */
function checkMarkdownCodeToolbar(texts, problems) {
  const rel = FILES.markdownRenderer;
  const text = texts.markdownRenderer;
  if (text.length === 0) return;
  const toolbar = bodyOfFunction(text, 'private codeToolbar(block: MdBlock, index: string) {');
  if (toolbar.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`codeToolbar\`（CodeCard 头部）`);
    return;
  }
  const outer = toolbar.match(/Row\(\{\s*space:\s*Sp\.M\s*\}\)\s*\{([\s\S]*)\n\s*\}\.width\('100%'\)/);
  if (outer === null) {
    problems.push(`✗ ${rel}：代码块工具栏标题区与动作组 gap 应为 12（Sp.M；CodeCard.module.css:14）`);
  } else {
    const actions = outer[1].match(/Row\(\{\s*space:\s*CODE_ACTION_GAP\s*\}\)\s*\{([\s\S]*?)\n\s*\}\s*$/);
    if (actions === null || (actions[1].match(/MarkdownCodeActionButton\(/g) ?? []).length !== 2) {
      problems.push(`✗ ${rel}：复制/换行按钮应成组放在 gap 4 的 .actions 内（CodeCard.module.css:43-48；CodeToolbar.tsx:47-59）`);
    }
    if (!/Text\(\s*this\.codeLanguageLabel\(block\.lang\)\s*\)/.test(outer[1])) {
      problems.push(`✗ ${rel}：语言标签应经 \`codeLanguageLabel\` 取首个语言词（render.tsx \`/^[\\w-]+/\`）并在不支持高亮时回退 codeLabel（CodeToolbar.tsx:44）`);
    }
  }
  const label = bodyOfFunction(text, 'private codeLanguageLabel(lang: string): ResourceStr {');
  if (label.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`codeLanguageLabel\`（代码块语言回退，CodeToolbar.tsx:44）`);
  } else {
    for (const [needle, why] of [
      ['lang.trimStart().toLowerCase()', '语言词应忽略前导空白并小写（render.tsx:461）'],
      ['code === 45', '首个语言词按 [\\w-] 截断（c++/c# 显示 c；render.tsx:432）'],
      ['supportsDesktopMarkdownCodeLanguage(language) ? language : $r(\'app.string.desktop_markdown_code_label\')', '仅支持高亮时显示语言词，否则 codeLabel（CodeToolbar.tsx:44）'],
    ]) {
      if (!label.includes(needle)) problems.push(`✗ ${rel}：codeLanguageLabel 缺少 ${why}`);
    }
  }
  if (!toolbar.includes(".fontColor($r('app.color.desktop_surface_label_tertiary'))")) {
    problems.push(`✗ ${rel}：语言标签墨色应为 label-tertiary（desktop_surface_label_tertiary；CodeCard.module.css:30-34）`);
  }
  if (toolbar.includes('SemanticColor.TEXT_TERTIARY')) {
    problems.push(`✗ ${rel}：语言标签仍用系统 TEXT_TERTIARY，未取 label-tertiary`);
  }
  if (!/\.padding\(\{\s*top:\s*CODE_HEADER_PAD_TOP,\s*bottom:\s*CODE_HEADER_PAD_BOTTOM,\s*left:\s*CODE_HEADER_PAD_LEFT,\s*right:\s*CODE_HEADER_PAD_RIGHT\s*\}\)/.test(toolbar)
    || toolbar.includes('desktopMarkdownDiffFence(block.lang) ? Sp.L')) {
    problems.push(`✗ ${rel}：工具栏 padding 应为 10/18/8/22，diff 围栏也不得改成 16（CodeCard.module.css:15）`);
  }
  for (const [name, value] of [['CODE_HEADER_PAD_TOP', 10], ['CODE_HEADER_PAD_BOTTOM', 8], ['CODE_HEADER_PAD_LEFT', 22], ['CODE_HEADER_PAD_RIGHT', 18], ['CODE_ACTION_SIZE', 24], ['CODE_ACTION_GAP', 4]]) {
    if (!new RegExp(`const ${name}: number = ${value};`).test(text)) {
      problems.push(`✗ ${rel}：${name} 应为 ${value}（CodeCard.module.css）`);
    }
  }
  const button = bodyOfFunction(text, 'struct MarkdownCodeActionButton {');
  if (button.length === 0) {
    problems.push(`✗ ${rel}：找不到 \`MarkdownCodeActionButton\``);
    return;
  }
  const required = [
    ['.width(CODE_ACTION_SIZE).height(CODE_ACTION_SIZE).padding(0)', '24×24 命中区（CodeCard.module.css:60-62）'],
    ['.borderRadius(Radius.S)', '圆角 sm 8（CodeCard.module.css:64）'],
    [".colorFilter($r('app.color.desktop_surface_label_secondary'))", '图标墨色 label-secondary（CodeCard.module.css:65）'],
    [".backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'hover 底 interactive-bg-hover（CodeCard.module.css:70-74）'],
    ['.hoverEffect(HoverEffect.None).stateEffect(false)', '禁用系统按压/高亮'],
    ['.focusOnTouch(false)', '仅键盘焦点显示 focus-visible 环'],
    ["strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))", '焦点环 state-business-primary（CodeCard.module.css:76-79）'],
    ['strokeWidth: LengthMetrics.vp(1)', '焦点环 1px'],
    ['margin: LengthMetrics.vp(2)', '焦点环 outline-offset 2px'],
  ];
  for (const [needle, why] of required) {
    if (!button.includes(needle)) problems.push(`✗ ${rel}：MarkdownCodeActionButton 缺少 ${why}`);
  }
}

/** 判据 26：输入区待办面板（DesktopTodoDock）对齐 TodoPanel.tsx / TodoPanel.module.css。
 *
 * .root 菜单回退底取 --dsw-specific-menu；.header 无 hover 底色、图标/摘要/加载态
 * 取 label-tertiary；标题 label-primary，行 label-secondary；.list 无渐隐边，标题/摘要/
 * 行文本单行省略，16px 状态槽 + 10px 间距，保留 6/12 内边距、180 上限与焦点/展开契约。
 */
function checkTodoPanel(texts, problems) {
  const rel = FILES.todoDock;
  const text = texts.todoDock;
  if (text.length === 0) return;
  const need = (cond, msg) => { if (!cond) problems.push(`✗ ${rel}：${msg}`); };
  need(text.includes('.hoverEffect(HoverEffect.None)')
    && !text.includes('.hoverEffect(HoverEffect.Auto)')
    && !text.includes('.hoverEffect(HoverEffect.Highlight)'),
    '头部开关未关闭系统 hover 高亮（WebUI .header 无 hover 底，应 HoverEffect.None）');
  need((text.match(/app\.color\.desktop_surface_label_tertiary/g) ?? []).length === 4
    && !/sys\.color\.font_(?:primary|secondary|tertiary)/.test(text),
    '图标/摘要/加载态未统一取 desktop_surface_label_tertiary（或仍用系统字体色）');
  need(/Text\(\$r\('app\.string\.desktop_todo_title'\)\)[\s\S]*?\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/.test(text),
    '标题未取 desktop_surface_label_primary');
  need(/Text\(this\.progressLabel\(\)\)[\s\S]*?\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(text),
    '进度摘要未取 desktop_surface_label_tertiary');
  need(/Text\(item\.content\)[\s\S]*?\.fontColor\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/.test(text),
    '待办行文字未取 desktop_surface_label_secondary');
  need(/this\.dockMaterial === undefined\s*\?\s*\$r\('app\.color\.desktop_surface_menu_fill'\)\s*:\s*Color\.Transparent/.test(text)
    && !text.includes('app.color.workspace_panel'),
    '面板回退底未取 desktop_surface_menu_fill（--dsw-specific-menu）');
  need(!text.includes('.fadingEdge(true)'), '列表启用了 WebUI .list 不存在的渐隐边');
  need(text.includes('Column({ space: 8 })') && text.includes('Row({ space: 10 })')
    && text.includes('.padding({ top: 6, bottom: 6, left: 12, right: 12 })')
    && text.includes('.constraintSize({ maxHeight: 180 })'),
    '列表间距/内边距/180 高度上限偏离 TodoPanel.module.css');
  need((text.match(/\.maxLines\(1\)\.textOverflow\(\{ overflow: TextOverflow\.Ellipsis \}\)/g) ?? []).length >= 2,
    '摘要或待办行未单行省略');
  need(text.includes('Circle({ width: 6, height: 6 })') && text.includes('app.color.desktop_todo_done')
    && text.includes('app.color.desktop_todo_idle') && text.includes('.width(16).height(16)'),
    '状态圆点/16px 状态槽偏离 StateDot 与 .glyph');
  need(text.includes('.focusBox(desktopFocusBox())') && text.includes('.accessibilitySelected(this.expanded)')
    && text.includes('.onClick((): void => { this.expanded = !this.expanded; })'),
    '头部焦点/展开语义丢失');
}

/** 跑全部判据，返回问题字符串数组；空数组即通过。 */
function judge(root) {
  const { texts, problems } = loadSources(root);
  checkTokens(texts, problems);
  checkNumericTokens(texts, problems);
  checkDarkColor(texts, problems);
  checkBrandHero(texts, problems);
  checkTimelineDone(texts, problems);
  checkMenuStroke(texts, problems);
  checkConversationPane(texts, problems);
  checkPluginSettings(texts, problems);
  checkPluginSurface(texts, problems);
  checkChromeHover(texts, problems);
  checkHoverEffect(texts, problems);
  checkDockTab(texts, problems);
  checkSettingsHover(texts, problems);
  checkMenuDanger(texts, problems);
  checkFloatPane(texts, problems);
  checkHeaderHairline(texts, problems);
  checkHeroWorkspaceButton(texts, problems);
  checkComposerEditorPadding(texts, problems);
  checkRound2ConversationGeometry(texts, problems);
  checkRound2SharedControls(texts, problems);
  checkRound3Geometry(texts, problems);
  checkRound5ChatBodySlots(texts, problems);
  checkDialogFallbackContract(texts, problems);
  checkSettingsNavCell(texts, problems);
  checkDockedHostShell(texts, problems);
  checkDockTabTypography(texts, problems);
  checkMarkdownInlineCode(texts, problems);
  checkMarkdownTableBorder(texts, problems);
  checkMarkdownCodeToolbar(texts, problems);
  checkTodoPanel(texts, problems);
  return problems;
}

/* ── 命令行入口 ─────────────────────────────────────────────────── */

function parseArgv(argv) {
  const result = { root: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      result.root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--self-test') {
      result.selfTest = true;
    }
  }
  return result;
}

/** 自检：把受检文件复制到临时目录，逐个变异后必须判红，用完自清。 */
function selfTest(sourceRoot) {
  const mutants = [
    {
      name: '① 改一个令牌色值（base layer2 写成 #EEEEEE）',
      fileKey: 'baseTokens',
      mutate: (text) => text.replace(
        /("name":\s*"desktop_surface_layer2",\s*"value":\s*)"#[0-9A-Fa-f]+"/,
        '$1"#EEEEEE"'),
    },
    {
      name: '② 删 dark 里一个令牌名（label_tertiary 整条移除）',
      fileKey: 'darkTokens',
      mutate: (text) => text.replace(
        /\s*\{\s*"name":\s*"desktop_surface_label_tertiary",\s*"value":\s*"[^"]+"\s*,?\}/, ''),
    },
    {
      name: '③ DesktopSurfaceTokens 的 RADIUS_XL 改回 12',
      fileKey: 'tokensEts',
      mutate: (text) => text.replace(
        /(DESKTOP_RADIUS_XL:\s*number\s*=\s*)20/, '$112'),
    },
    {
      name: '③a dark focus ring 写成中性灰',
      fileKey: 'darkTokens',
      mutate: (text) => text.replace(
        /("name":\s*"desktop_surface_focus_ring",\s*"value":\s*)"#[0-9A-Fa-f]+"/,
        '$1"#FF81858C"'),
    },
    {
      name: '③b 删 dark 里的 scrollbar 滑块令牌',
      fileKey: 'darkTokens',
      mutate: (text) => text.replace(
        /\s*\{\s*"name":\s*"desktop_scrollbar_thumb",\s*"value":\s*"[^"]+"\s*,?\}/, ''),
    },
    {
      name: '③c 焦点环宽度改回 1px',
      fileKey: 'tokensEts',
      mutate: (text) => text.replace(
        /(DESKTOP_FOCUS_RING_WIDTH:\s*number\s*=\s*)2/, '$11'),
    },
    {
      name: '③d 滚动条宽度改回 4px',
      fileKey: 'tokensEts',
      mutate: (text) => text.replace(
        /(DESKTOP_SCROLLBAR_WIDTH:\s*number\s*=\s*)5/, '$14'),
    },
    {
      name: '④ 会话承载面塞回旧裸色 #232324（注释里回流也算）',
      fileKey: 'pane',
      mutate: (text) => `${text}\n// 回归：旧浮层底色 '#232324'\n`,
    },
    {
      name: '⑤ dark 的 desktop_hairline_l2 改回旧值 #0FFFFFFF',
      fileKey: 'darkColor',
      mutate: (text) => text.replace(
        /("name":\s*"desktop_hairline_l2",\s*"value":\s*)"#[0-9A-Fa-f]+"/,
        '$1"#0FFFFFFF"'),
    },
    {
      name: '⑥ 设置卡回到旧的 .padding(16).borderRadius(12)',
      fileKey: 'pluginSettings',
      mutate: (text) => `${text}\n.padding(16).borderRadius(12)\n`,
    },
    {
      name: '⑦ 空会话重新显示预览徽章',
      fileKey: 'pane',
      mutate: text => text.replace('private NewSessionHero() {',
        "private NewSessionHero() {\n    Text($r('app.string.desktop_new_session_hero_preview'))"),
    },
    {
      name: '⑦b 会话标题覆盖 WebBrand 标题',
      fileKey: 'pane',
      mutate: text => text.replace("Text($r('app.string.desktop_experiment_welcome'))", 'Text(this.title)'),
    },
    {
      name: '⑦c 空会话恢复按标题分支',
      fileKey: 'pane',
      mutate: text => text.replace('private NewSessionHero() {',
        'private NewSessionHero() {\n    if (this.heroHeadline()) { this.Title() }'),
    },
    {
      name: '⑦d 品牌图退回固定宽度',
      fileKey: 'pane',
      mutate: text => text.replace('.width(this.compactHero() ? 26 : 32)', '.width(34)'),
    },
    {
      name: '⑦e Hero 字号未适配窄窗口',
      fileKey: 'pane',
      mutate: text => text.replace('.fontSize(this.compactHero() ? 21 : 26)', '.fontSize(26)'),
    },
    {
      name: '⑦f Hero 错用列宽而非窗口宽度',
      fileKey: 'pane',
      mutate: text => text.replace('(this.heroWindowWidth > 0 ? this.heroWindowWidth : this.transcriptWidth) <= 640',
        'this.transcriptWidth <= 640'),
    },
    {
      name: '⑧ 菜单材料浮层描边回 l4',
      fileKey: 'pane',
      mutate: (text) => text.replace(/app\.color\.desktop_hairline_l3/g, 'app.color.desktop_hairline_l4'),
    },
    {
      name: '⑨ 暗色资源重新引入退役徽章底色',
      fileKey: 'darkColor',
      mutate: text => text.replace('"color": [', '"color": [{"name":"desktop_preview_badge_fill","value":"#34415B"},'),
    },
    {
      name: '⑨b 英文标题与 WebBrand 分叉',
      fileKey: 'enStrings',
      mutate: text => text.replace(/("name":\s*"desktop_experiment_welcome",\s*"value":\s*)"[^"]+"/, '$1"Old headline"'),
    },
    {
      name: '⑨c 亮色资源重新引入已退役的预览标题',
      fileKey: 'baseStrings',
      mutate: text => text.replace('"string": [', '"string": [{"name":"desktop_new_session_hero_preview","value":"Preview"},'),
    },
    {
      name: '⑩ 徽章行高常量改回 20（与 SMALL_LINE 混档）',
      fileKey: 'tokensEts',
      mutate: (text) => text.replace(
        /(DESKTOP_TYPE_BADGE_LINE:\s*number\s*=\s*)18/, '$120'),
    },
    {
      name: '⑪ 时间线完成态亮档回到旧绿 #28A568',
      fileKey: 'baseColor',
      mutate: (text) => text.replace(
        /("name":\s*"workspace_timeline_done",\s*"value":\s*)"#[0-9A-Fa-f]+"/,
        '$1"#28A568"'),
    },
    {
      name: '⑫ 插件槽菜单卡底色回旧的 workspace_panel 实底',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replace(
        /app\.color\.desktop_surface_menu_fill/g, 'app.color.workspace_panel'),
    },
    {
      name: '⑬ 插件槽浮层去掉 backdropBlur（玻璃取消）',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replace(
        /\.backdropBlur\(DESKTOP_MENU_BLUR\)/g, ''),
    },
    {
      name: '⑭ 菜单行 hover 回实色 desktop_hover_fill',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replace(
        /app\.color\.desktop_surface_hover'/g, "app.color.desktop_hover_fill'"),
    },
    {
      name: '⑮ 插件槽浮层阴影回裸黑 #17000000',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replace(
        /app\.color\.desktop_surface_shadow_prominent/g, "'#17000000'"),
    },
    {
      name: '⑯ chromeHoverFill 回实色 workspace_selection',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private chromeHoverFill(id: string): ResourceColor {');
        if (body.length === 0) return text;
        return text.replace(body,
          body.replace('app.color.desktop_surface_hover', 'app.color.workspace_selection'));
      },
    },
    {
      name: '⑰ 分隔条 hover 回实色 workspace_selection（wash 档整体回退）',
      fileKey: 'workspace',
      mutate: (text) => text.replace(
        /app\.color\.desktop_surface_hover/g, 'app.color.workspace_selection'),
    },
    {
      name: '⑱ 坞页签激活底回 workspace_selection',
      fileKey: 'workspace',
      mutate: (text) => text.replace(
        /app\.color\.desktop_dock_tab_active/g, 'app.color.workspace_selection'),
    },
    {
      name: '⑲ 坞页签 hover 回系统高亮（wash 撤掉）',
      fileKey: 'workspace',
      mutate: (text) => {
        // R167 起 chip hover 底色落在 DockTab 外层 Row 的受控 wash，标题 Button 链末尾
        // 仍是 `.hoverEffect(HoverEffect.None).borderRadius(Radius.S)`。变异必须同时撤掉
        // 该受控 wash 并把标题链切回系统 Highlight，确保真实源码改动且被门禁判红。
        const body = bodyOfFunction(text, 'private DockTab(index: number, tab: DesktopDockTab) {');
        if (body.length === 0) return text;
        let next = body.replace(
          /this\.dockTabHovered\(index, tab\.id\) \? \$r\('app\.color\.desktop_surface_hover'\) :\s*\n\s*/,
          '');
        next = next.replace(
          /\.hoverEffect\(HoverEffect\.None\)\.borderRadius\(Radius\.S\)/,
          '.hoverEffect(HoverEffect.Highlight).borderRadius(Radius.S)');
        if (next === body) return text;
        return text.replace(body, next);
      },
    },
    {
      name: '⑳ 侧栏折叠钮 hover 回系统高亮',
      fileKey: 'workspace',
      mutate: (text) => text.replace(
        /this\.chromeHoverFill\('sidebarToggle'\)/g, 'Color.Transparent')
        .replace(".onHover((hovered: boolean): void => { this.chromeHover('sidebarToggle', hovered); })",
          '.hoverEffect(HoverEffect.Highlight)'),
    },
    {
      name: '㉑ 设置页紧凑页签 chip 回系统高亮',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace(
        /(\.hoverEffect\()HoverEffect\.None(\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\s*\n\s*\.focusOnTouch\(false\)\s*\n\s*\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\s*\n\s*\.accessibilitySelected\(this\.section === key\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*if \(hovered\) \{ this\.hoveredChipId = key; \})/g,
        '$1HoverEffect.Highlight$2'),
    },
    {
      name: '㉒a 提交钮系统高亮回流（Highlight 与品牌底叠两层）',
      fileKey: 'pane',
      mutate: (text) => {
        const at = text.indexOf(SUBMIT_ANCHOR);
        if (at < 0) return text;
        return text.slice(0, at) + text.slice(at).replace(
          '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Highlight)');
      },
    },
    {
      name: '㉒b 提交钮重复淡化',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        '.enabled(!this.primaryDisabled())',
        '.opacity(0.4).enabled(!this.primaryDisabled())'),
    },
    {
      name: '㉒b2 提交钮禁用态仍透明（V-02：tabBar 禁用丢实底）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        'inTabBar && this.composerSendMaterial !== undefined && !this.primaryShowsDisabledStyle() ? Color.Transparent :',
        'inTabBar && this.composerSendMaterial !== undefined ? Color.Transparent :'),
    },
    {
      name: '㉒c 提交钮 hover 丢掉 hoverPointer 门（触屏也留 hover 底）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        "this.hoverPointer && this.hoveredControl === 'composerSubmit' && !this.primaryDisabled();",
        "this.hoveredControl === 'composerSubmit' && !this.primaryDisabled();"),
    },
    {
      name: '㉒d 提交钮品牌回退被 wash 覆盖（品牌蓝被洗淡）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        "$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')",
        "$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_surface_hover')"),
    },
    {
      name: '㉒e 提交钮材质不再判禁用（禁用态仍挂沉浸材质）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        '.systemMaterial(inTabBar && !this.primaryShowsDisabledStyle() ?',
        '.systemMaterial(inTabBar ?'),
    },
    {
      name: '㉒f 提交钮沉浸分支丢失 hover tint',
      fileKey: 'pane',
      mutate: (text) => {
        const at = text.indexOf(SUBMIT_ANCHOR);
        if (at < 0) return text;
        return text.slice(0, at) + text.slice(at).replace(
          'this.composerSendMaterialHover : this.composerSendMaterial)',
          'this.composerSendMaterial : this.composerSendMaterial)');
      },
    },
    {
      name: '㉒g 提交钮常驻材质 tint 被换掉（不再是 desktop_state_business_primary）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        "composerButtonMaterial($r('app.color.desktop_state_business_primary'))",
        "composerButtonMaterial($r('app.color.desktop_surface_hover'))"),
    },
    {
      name: '㉒h 移出时不清 hoveredControl（hover 底留在原地）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        "\n    } else if (this.hoveredControl === id) {\n      this.hoveredControl = '';\n    }",
        '\n    }'),
    },
    {
      name: '㉓ 插件设置保存钮系统高亮回流（md 主按钮应 HoverEffect.None）',
      fileKey: 'pluginSettings',
      mutate: (text) => text.replace(
        /\.hoverEffect\(HoverEffect\.None\)/g, '.hoverEffect(HoverEffect.Highlight)'),
    },
    {
      name: '㉔ 浮板圆角回 12（WebUI .float 是 28）',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private FloatingDockPane(panel: DesktopDockFloat) {');
        if (body.length === 0) return text;
        return text.replace(body, body.replace('DESKTOP_RADIUS_PANEL', '12'));
      },
    },
    {
      name: '㉕ 浮板底色回 workspace_canvas（不是 bg-layer-2）',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private FloatingDockPane(panel: DesktopDockFloat) {');
        if (body.length === 0) return text;
        return text.replace(body,
          body.replace(/app\.color\.desktop_surface_layer2/g, 'app.color.workspace_canvas'));
      },
    },
    {
      name: '㉖ 浮板阴影回 22px / #40000000',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private FloatingDockPane(panel: DesktopDockFloat) {');
        if (body.length === 0) return text;
        return text.replace(body, body.replace(
          /\.shadow\(\{ radius: 20, color: \$r\('app\.color\.desktop_surface_shadow_prominent'\),\s*\n\s*offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y \}\)/,
          ".shadow({ radius: 22, color: '#40000000', offsetY: 6 })"));
      },
    },
    {
      name: '㉗ 插件槽菜单危险行回通用 wash',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replace(
        /item\.danger \? \$r\('app\.color\.desktop_surface_hover_danger'\) : \$r\('app\.color\.desktop_surface_hover'\)/,
        "$r('app.color.desktop_surface_hover')"),
    },
    {
      name: '㉘ 原生右键菜单危险行回通用 wash',
      fileKey: 'menuList',
      mutate: (text) => text.replace(
        /this\.danger \? \$r\('app\.color\.desktop_surface_hover_danger'\) : \$r\('app\.color\.desktop_surface_hover'\)/,
        "$r('app.color.desktop_surface_hover')"),
    },
    {
      name: '㉘b 原生右键菜单危险行失去 hovered 激活（active 只看焦点）',
      fileKey: 'menuList',
      mutate: (text) => text.replace(
        /const active: boolean = this\.rowEnabled && \(this\.hovered \|\|/,
        'const active: boolean = this.rowEnabled && (false ||'),
    },
    {
      name: '㉘c 原生右键菜单危险行 active 不再判 rowEnabled',
      fileKey: 'menuList',
      mutate: (text) => text.replace(
        /const active: boolean = this\.rowEnabled && \(this\.hovered \|\|/,
        'const active: boolean = (this.hovered ||'),
    },
    {
      name: '㉙ 会话头分隔线回 workspace_border（不是 border-l3）',
      fileKey: 'pane',
      mutate: (text) => {
        const block = text.match(
          /width: \{ bottom: this\.blankHeaderChrome\(\)[\s\S]{0,260}?color: \$r\('app\.color\.desktop_chrome_divider'\)/);
        if (block === null) return text;
        return text.replace(block[0],
          block[0].replace("$r('app.color.desktop_chrome_divider')", "$r('app.color.workspace_border')"));
      },
    },
    {
      name: '㉚ 回退卡片底色锚点从 layer2 撤下（落回不透明实底口径）',
      fileKey: 'materialKit',
      mutate: (text) => text.replace('desktop_surface_layer2', 'desktop_surface_layer3'),
    },
    {
      name: '㉛ 表面令牌单源里回退投影锚点换成 panel 阴影（prominent 漏登记）',
      fileKey: 'tokensEts',
      mutate: (text) => text.replace('desktop_surface_shadow_prominent', 'desktop_surface_shadow_panel'),
    },
    {
      name: '㉜ 设置导航格高度回 44（WebUI .navCell 是 40）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace(
        ".width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%').height(40)",
        ".width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%').height(44)"),
    },
    {
      name: '㉜b 紧凑导航格内容不居中（WebUI .navCell justify-content:center）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace('FlexAlign.Center : FlexAlign.Start', 'FlexAlign.Start : FlexAlign.Start'),
    },
    {
      name: '㉜c 紧凑导航格内层最小宽回 0（minWidth 108 时内容不居中）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace('minWidth: this.settingsCompact ? 80 : 0', 'minWidth: this.settingsCompact ? 0 : 0'),
    },
    {
      name: '㉜d 紧凑导航格恢复逐格 measureText（O(n²)/冗余测量）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace(
        '.justifyContent(this.settingsCompact ? FlexAlign.Center : FlexAlign.Start)',
        '.justifyContent(this.settingsCompact ? FlexAlign.Center : FlexAlign.Start).onAreaChange((_o: Area, a: Area): void => { this.getUIContext().getMeasureUtils().measureText({ textContent: id, fontSize: 14 }); })'),
    },
    {
      name: '㉝ 紧凑页签 minWidth 回 96（WebUI 紧凑档是 108）',
      fileKey: 'settingsPane',
      mutate: (text) => text.replace('? 108 : 0', '? 96 : 0'),
    },
    {
      name: '㉞ Hero 选项钮回旧档（12 号字 / 30 高 / 无左右内边距，WebUI .workspace 是 13/20/28/0 8）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.fontSize\(DESKTOP_TYPE_TABLE\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)\.fontWeight\(FontWeight\.Medium\)/,
        '.fontSize(DESKTOP_TYPE_SMALL)'),
    },
    {
      name: '㉟ 输入框右内边距回 12（WebUI .input 右内边距是 8）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.padding\(\{\s*left:\s*14,\s*right:\s*8,\s*top:\s*7\s*\}\)/,
        '.padding({ left: 14, right: 12, top: 4 })'),
    },
    {
      name: '㊱ 输入卡描边回 1px workspace_border（WebUI 是 0.5px l2 发丝）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.border\(\{\s*width:\s*DESKTOP_HAIRLINE_BORDER,\s*radius:\s*28,\s*color: this\.attachmentOver \? \$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/,
        ".border({ width: 1, radius: 28, color: $r('app.color.workspace_border') })"),
    },
    {
      name: '㊲ 页签文字去掉行高 16（WebUI .tab line-height 16px）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.fontSize\(Fs\.COMPACT\)\.lineHeight\(16\)\.fontWeight\(FontWeight\.Medium\)/,
        '.fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)'),
    },
    {
      name: '㊳ 附件条内边距回旧档 12/12/10（WebUI .rail 是 2/10/0）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.padding\(\{\s*left:\s*10,\s*right:\s*10,\s*top:\s*2\s*\}\)/,
        '.padding({ left: 12, right: 12, top: 10 })'),
    },
    {
      name: '㊴ 通知行 pill 文字回 13/20（WebUI .notice 是 12/18 pill）',
      fileKey: 'pane',
      mutate: (text) => text.replaceAll(
        /\.fontSize\(DESKTOP_TYPE_SMALL\)\.lineHeight\(DESKTOP_TYPE_BADGE_LINE\)/g,
        '.fontSize(Fs.COMPACT).lineHeight(20)'),
    },
    {
      name: '㊵ 重试详情缩进回写死 14（WebUI 是 22 + body delta）',
      fileKey: 'notices',
      mutate: (text) => text.replace(
        /\.padding\(\{\s*left: this\.retryDetailIndent\(\) \}\)/,
        '.padding({ left: 14 })'),
    },
    {
      name: '㊶ Hero 选项钮去掉显式 label-primary 字色',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\.fontSize\(DESKTOP_TYPE_TABLE\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)\.fontWeight\(FontWeight\.Medium\)\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/,
        '.fontSize(DESKTOP_TYPE_TABLE).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)'),
    },
    {
      name: '㊷ 计划模式 chip 去掉行高 20（WebUI .chip line-height 20px）',
      fileKey: 'planChip',
      mutate: (text) => text.replace(
        /\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)\.fontWeight\(FontWeight\.Medium\)/,
        '.fontWeight(FontWeight.Medium)'),
    },
    {
      name: '㊸ 模型选择 trigger 去掉一条行高 20（应保留 2 处）',
      fileKey: 'modelPicker',
      mutate: (text) => text.replace(
        /\.fontSize\(Fs\.COMPACT\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)(\r?\n\s*\.maxLines\(1\)\.textOverflow)/,
        '.fontSize(Fs.COMPACT)$1'),
    },
    {
      name: '㊸b 模型选择 trigger 推理强度文案去掉行高 20（别处同名常量不能顶替）',
      fileKey: 'modelPicker',
      mutate: (text) => text.replace(
        /Text\(this\.triggerEffortCaption\(\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/,
        'Text(this.triggerEffortCaption()).fontSize(Fs.COMPACT)'),
    },
    {
      name: '㊹ 语音圆钮去掉选择器底色（WebUI .roundButton 有 selector 底）',
      fileKey: 'voiceInput',
      mutate: (text) => text.replaceAll(
        /app\.color\.composer_selector_fill/g, 'Color.Transparent'),
    },
    {
      name: '㊺ 队列坞 header / row 圆角回 S8（WebUI 是 md12）',
      fileKey: 'queueDock',
      mutate: (text) => text.replaceAll(/\.borderRadius\(Radius\.M\)/g, '.borderRadius(Radius.S)'),
    },
    {
      name: '㊻ 队列坞计数文字去掉行高 24（WebUI .count 行高 24px）',
      fileKey: 'queueDock',
      mutate: (text) => text.replace(/\.lineHeight\(DESKTOP_TYPE_BODY_LINE\)/, ''),
    },
    {
      name: '㊼ 上下文计量 trigger 去掉竖向 padding 1（WebUI .trigger 是 1px 8px）',
      fileKey: 'contextMeter',
      mutate: (text) => text.replace(
        /\.padding\(\{\s*left:\s*8,\s*right:\s*8,\s*top:\s*1,\s*bottom:\s*1\s*\}\)/,
        '.padding({ left: 8, right: 8 })'),
    },
    {
      name: '㊽ 文件卡描边 / 底色回 workspace_border / workspace_panel（WebUI 是 border-l2 / input-major）',
      fileKey: 'fileCard',
      mutate: (text) => text
        .replace(/app\.color\.desktop_hairline_l2/g, 'app.color.workspace_border')
        .replace(/app\.color\.desktop_surface_layer2/g, 'app.color.workspace_panel'),
    },
    {
      name: '㊾ 语音圆钮去掉 hover-solid 档（WebUI .roundButton:hover 换 hover-solid）',
      fileKey: 'voiceInput',
      mutate: (text) => text.replaceAll(
        /app\.color\.desktop_surface_hover_solid/g, 'app.color.composer_selector_fill'),
    },
    {
      name: '㊿ 语音静止入口钮盒回 32（WebUI .trigger 是 28）',
      fileKey: 'voiceInput',
      mutate: (text) => text.replace(
        /\.width\(28\)\.height\(28\)/, '.width(32).height(32)'),
    },
    {
      name: '51 原版渲染入口删掉 count 臂（回退成只看 Markdown 围栏）',
      fileKey: 'pane',
      mutate: (text) => text.replace(
        /\(this\.replyHasMarkdownFence\(tail\.text\)\s*\|\|\s*this\.chatBodySlotCount\s*>\s*0\)/,
        'this.replyHasMarkdownFence(tail.text)'),
    },
    {
      name: '52 surface 不再回调 onChatBodySlots（计数上提链路断开）',
      fileKey: 'pluginSurface',
      mutate: (text) => text.replaceAll(/this\.onChatBodySlots\([^;]*\);/g, ''),
    },
    {
      name: '53 Workspace 不再把 chatBodySlotCount 透传给 pane（prop 断链）',
      fileKey: 'workspace',
      // R26-3：Workspace→Host 与 Host→Pane 两处透传都摘掉，才算真正断链。
      mutate: (text) => text.replaceAll(/\s*chatBodySlotCount:\s*this\.chatBodySlotCount,/g, ''),
    },
    {
      name: '54 嵌入坞主机又套回浮动卡（workspace_panel 底 + 圆角 + 投影 + 12/8 内边距）',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private RightDock() {');
        if (body.length === 0) return text;
        const bad = body.slice(0, -1)
          + '\n      .borderRadius(16).clip(true)\n'
          + '      .padding({ top: 12, right: 8, bottom: 0, left: 0 })\n'
          + "      .shadow({ radius: 8, color: '#0A000000', offsetY: 3 })\n"
          + "      .backgroundColor($r('app.color.workspace_panel'))\n"
          + '}';
        return text.replace(body, bad);
      },
    },
    {
      name: '55 坞页签字号回写死 12（WebUI .tab 是 secondary 13px）',
      fileKey: 'workspace',
      mutate: (text) => {
        const body = bodyOfFunction(text, 'private DockTab(index: number, tab: DesktopDockTab) {');
        if (body.length === 0) return text;
        return text.replace(body,
          body.replace(/\.fontSize\(desktopSecondaryFontSize\(this\.typography\.textSize\)\)/, '.fontSize(12)'));
      },
    },
    {
      name: '56 行内 code 回退档沿用正文字号（WebUI 回退应是 12px）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        /\(this\.typography === undefined \? CODE_BASE_SIZE : this\.typography\.codeSize\) \+ 1/,
        'this.typography === undefined ? size : this.typography.codeSize + 1'),
    },
    {
      name: '57 表格正文行线回 workspace_border（WebUI td 是 border-l2）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        /color: header \? \$r\('app\.color\.markdown_table_header_border'\) : \$r\('app\.color\.desktop_hairline_l2'\)/,
        "color: header ? $r('app.color.markdown_table_header_border') : $r('app.color.workspace_border')"),
    },
    {
      name: '58 插件工具栏填充令牌回退透明（WebUI 是 rgba(84,85,87,0.5)）',
      fileKey: 'baseTokens',
      mutate: (text) => text.replace(
        /("name":\s*"desktop_plugin_toolbar_fill",\s*"value":\s*)"#[0-9A-Fa-f]+"/,
        '$1"#00000000"'),
    },
    {
      name: '59 dark 缺插件工具栏 hover 令牌（WebUI 是 rgba(84,85,87,0.6)）',
      fileKey: 'darkTokens',
      mutate: (text) => text.replace(
        /\s*\{\s*"name":\s*"desktop_plugin_toolbar_hover",\s*"value":\s*"[^"]+"\s*,?\}/, ''),
    },
    {
      name: '60 待办头部回退系统 hover 高亮（Auto）',
      fileKey: 'todoDock',
      mutate: (text) => text.replace('.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)'),
    },
    {
      name: '61 待办图标/摘要改回次级色',
      fileKey: 'todoDock',
      mutate: (text) => text.replaceAll('desktop_surface_label_tertiary', 'desktop_surface_label_secondary'),
    },
    {
      name: '62 待办面板回退底改回 workspace_panel',
      fileKey: 'todoDock',
      mutate: (text) => text.replaceAll('desktop_surface_menu_fill', 'workspace_panel'),
    },
    {
      name: '63 待办列表恢复渐隐边',
      fileKey: 'todoDock',
      mutate: (text) => text.replace('.scrollBar(BarState.Auto).align(Alignment.TopStart)',
        '.fadingEdge(true)\n      .scrollBar(BarState.Auto).align(Alignment.TopStart)'),
    },
    {
      name: '64 待办行文字回退系统次要色',
      fileKey: 'todoDock',
      mutate: (text) => text.replace(
        /(Text\(item\.content\)[\s\S]*?\.fontColor\(\$r\(')app\.color\.desktop_surface_label_secondary('\)\))/,
        "$1sys.color.font_secondary$2"),
    },
    {
      name: '65 代码块工具栏标题区与动作组间距回退 4（WebUI header gap 12）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace('Row({ space: Sp.M }) {', 'Row({ space: CODE_ACTION_GAP }) {'),
    },
    {
      name: '66 代码块语言标签回退系统三级字色',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        ".fontColor($r('app.color.desktop_surface_label_tertiary'))",
        '.fontColor(SemanticColor.TEXT_TERTIARY)'),
    },
    {
      name: '67 代码块语言回退为原始 info string（未截断语言词）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        'Text(this.codeLanguageLabel(block.lang))',
        "Text((block.lang || $r('app.string.desktop_markdown_code_label')) as ResourceStr)"),
    },
    {
      name: '67b 代码块语言保留大小写（WebUI ChatView 语言标签小写）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace('lang.trimStart().toLowerCase()', 'lang.trimStart()'),
    },
    {
      name: '67c 语言词不保留连字符（system-verilog 被截成 system 而失去高亮标签）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(' || code === 45;', ';'),
    },
    {
      name: '67d 不支持高亮的语言仍显示语言词而非 codeLabel',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        "supportsDesktopMarkdownCodeLanguage(language) ? language : $r('app.string.desktop_markdown_code_label')",
        "language || $r('app.string.desktop_markdown_code_label')"),
    },
    {
      name: '68 diff 围栏工具栏内距回退 16（WebUI 头部仍 22/18）',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        'left: CODE_HEADER_PAD_LEFT, right: CODE_HEADER_PAD_RIGHT',
        'left: desktopMarkdownDiffFence(block.lang) ? Sp.L : CODE_HEADER_PAD_LEFT, right: desktopMarkdownDiffFence(block.lang) ? Sp.L : CODE_HEADER_PAD_RIGHT'),
    },
    {
      name: '69 代码块动作按钮 hover 底回退 workspace_selection',
      fileKey: 'markdownRenderer',
      mutate: (text) => text.replace(
        ".backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
        ".backgroundColor(this.hovered ? $r('app.color.workspace_selection') : Color.Transparent)"),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-surface-tokens-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetRel = FILES[mutant.fileKey];
      const targetAbs = join(dir, targetRel);
      const original = readFileSync(targetAbs, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        // 锚点没命中：不能算"判红"，更不能靠文件缺失侥幸通过。
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const problems = judge(dir);
      const red = problems.length > 0;
      if (red) {
        console.log(`  ✅ ${mutant.name} ⇒ 判红（${problems.length} 处）`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ 未判红（变异没被任何断言抓住）`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红。');
    process.exit(0);
  }
  console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
  process.exit(3);
}

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);

if (runSelfTest) {
  selfTest(root);
}

console.log('# 原生壳表面令牌门禁');
console.log(`根目录：${root}\n`);

const problems = judge(root);
if (problems.length === 0) {
  console.log('✅ 通过：表面令牌与 WebUI `--dsw-*` 同档，承载面未残留写死浮层色。');
  process.exit(0);
}

console.error(`❌ 判红 ${problems.length} 条：\n`);
for (const problem of problems) console.error(`  ${problem}`);
console.error('\n处置：对齐令牌真源表取值；承载面换 `$r(...)` 表面资源；'
  + '卡片圆角换 `DESKTOP_RADIUS_XL`；提交钮按受控 hover 契约接线'
  + '（`HoverEffect.None` + 禁用臂 + 指针门 + `desktop_composer_submit_hover` + `sys.color.brand` 回退）。');
process.exit(1);
