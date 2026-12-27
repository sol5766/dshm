#!/usr/bin/env node
/**
 * 门禁：Composer 预设选择器对齐随包 WebUI AgentPresetSeat（2026-12-16 第 4 轮，a11y 审计 #7）。
 *
 * 真源：`dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/`
 * `dsh-client-ui-agent-preset/src/client/AgentPresetSeat.module.css`
 *   - `.menuAnchor:13-16`：min-width 54；`.seat:18-35`：gap 4、max-width min(100%,240px)、
 *     min-height 28、padding 0 8、border-radius radius-sm(8)、color label-primary、13/20、weight 500；
 *   - `.seat[aria-expanded='true']:37-39` 与 `@media(hover:hover) .seat:not(:disabled):hover:41-45`
 *     背景 interactive-bg-hover（原生镜像 `desktop_surface_hover`）；
 *   - `.seat:disabled:47-50` color label-quaternary（随包 design-platform.css 未定义该变量，局部落回
 *     继承；原生取既有弱化档 `desktop_surface_label_tertiary`）；
 *   - `.chevron:119-122` color label-caption（原生镜像 `desktop_surface_label_caption`）。
 *   - 图标尺寸：`PresetPicker.tsx:139-141` 两个图标不传 size，取 `dsh-client-ui-primitives/src/client/icons/artwork.ts`
 *     默认 `agent-preset-outline` 16、`chevron-down-outline` 14（原生 Caption 图标 16×16、chevron 14×14）。
 * 交互/无障碍/协议不回退：focusOnTouch(false)、accessibilityGroup/Selected/Text、
 * bindMenu + desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG) 沉浸材质入口
 * （PresetPicker.tsx:104 <Menu> 不传 compact → MenuSurface 默认 --dsw-radius-lg 16 外框）、
 * agentPresets/select 写回。
 *
 * 用法：
 *   node tools/check-agent-preset-picker.mjs
 *   node tools/check-agent-preset-picker.mjs --self-test
 *
 * 退出码：0 通过；1 判红；3 自检变异体没判红或变异锚点未命中。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PICKER = 'entry/src/main/ets/desktop/DesktopAgentPresetPicker.ets';
const TOKENS = 'entry/src/main/ets/desktop/DesktopSurfaceTokens.ets';

/** 从 `text` 中找所有 `name(` 的调用实参（支持嵌套括号与字符串）。 */
function callArgs(text, name) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf(`${name}(`, from);
    if (at < 0) break;
    const open = at + name.length;
    let depth = 0;
    let end = -1;
    for (let j = open; j < text.length; j++) {
      const c = text[j];
      if (c === "'" || c === '"') {
        const q = c; j++;
        while (j < text.length && text[j] !== q) { if (text[j] === '\\') j++; j++; }
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end < 0) break;
    out.push(text.slice(open + 1, end));
    from = end + 1;
  }
  return out;
}

function callArg(text, name) {
  const args = callArgs(text, name);
  return args.length ? args[0] : '';
}

/** 触发器 Button 的整条属性链（从 `Button({` 到 `.bindMenu(...)` 行尾）。 */
function triggerChain(src) {
  const keyAt = src.indexOf(".key('desktopAgentPresetPicker')");
  if (keyAt < 0) return '';
  const start = src.lastIndexOf('Button({', keyAt);
  if (start < 0) return '';
  const bindAt = src.indexOf('.bindMenu(', keyAt);
  if (bindAt < 0) return src.slice(start);
  const lineEnd = src.indexOf('\n', bindAt);
  return src.slice(start, lineEnd < 0 ? src.length : lineEnd);
}

/** @Builder Caption 段（从 `@Builder` 到 `build()`）。 */
function captionSection(src) {
  const a = src.indexOf('private Caption(');
  if (a < 0) return '';
  const start = src.lastIndexOf('@Builder', a);
  const b = src.indexOf('build()', a);
  return src.slice(start < 0 ? a : start, b < 0 ? src.length : b);
}

function presetMenuSection(src) {
  const a = src.indexOf('private PresetMenu()');
  if (a < 0) return '';
  const b = src.indexOf('private Caption(', a);
  return src.slice(a, b < 0 ? src.length : b);
}

function selectSection(src) {
  const a = src.indexOf('private async select(');
  if (a < 0) return '';
  const b = src.indexOf('@Builder', a);
  return src.slice(a, b < 0 ? src.length : b);
}

function blockOf(src, signature) {
  const a = src.indexOf(signature);
  if (a < 0) return '';
  const open = src.indexOf('{', a);
  if (open < 0) return '';
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(open + 1, j); }
  }
  return '';
}

export function judge(texts) {
  const problems = [];
  const missing = [];
  const req = (ok, msg) => { if (!ok) problems.push(`✗ ${msg}`); };

  const src = texts[PICKER];
  if (typeof src !== 'string') {
    problems.push(`✗ 文件缺失：${PICKER}`);
    return problems;
  }
  const tokensSrc = texts[TOKENS];
  if (typeof tokensSrc !== 'string') {
    problems.push(`✗ 文件缺失：${TOKENS}`);
  }

  const chain = triggerChain(src);
  const caption = captionSection(src);
  const menu = presetMenuSection(src);
  const select = selectSection(src);
  const colorFn = blockOf(src, 'private captionColor(');
  const disabledFn = blockOf(src, 'private pickerDisabled(');

  // ── 度量 / 几何 ──────────────────────────────────────────────
  req(typeof tokensSrc === 'string' && /export const DESKTOP_TYPE_SMALL_LINE: number = 20;/.test(tokensSrc),
    'DesktopSurfaceTokens：缺少 DESKTOP_TYPE_SMALL_LINE = 20（13/20 行高档）');
  req(/import \{ DESKTOP_RADIUS_LG, DESKTOP_TYPE_SMALL_LINE \} from '\.\/DesktopSurfaceTokens';/.test(src),
    '未从 ./DesktopSurfaceTokens 引入 DESKTOP_RADIUS_LG 与 DESKTOP_TYPE_SMALL_LINE');
  req(/\.fontSize\(Fs\.COMPACT\)/.test(caption), '主文字字号应使用 Fs.COMPACT（13）');
  req(/\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/.test(caption),
    '主文字缺少行高 20（lineHeight(DESKTOP_TYPE_SMALL_LINE)）');
  req(/\.fontWeight\(FontWeight\.Medium\)/.test(caption), '主文字字重应为 500（FontWeight.Medium）');
  req(/\.maxLines\(1\)/.test(caption) && /\.textOverflow\(\{ overflow: TextOverflow\.Ellipsis \}\)/.test(caption) &&
    /\.flexShrink\(1\)/.test(caption), '主文字缺少 maxLines(1)+Ellipsis+flexShrink(1) 截断链');
  req(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\)/.test(chain),
    '触发器需保留 ButtonType.Normal + ButtonStyleMode.TEXTUAL');
  const keyCount = (src.match(/\.key\('desktopAgentPresetPicker'\)/g) || []).length;
  req(keyCount === 1, `触发器 key('desktopAgentPresetPicker') 出现 ${keyCount} 次，期望 1 次`);
  req(/\.height\(28\)/.test(chain), '触发器高度应为 28');
  req(/\.padding\(\{\s*left:\s*8\s*,\s*right:\s*8\s*\}\)/.test(chain), '触发器左右内边距应为 8');
  req(/\.borderRadius\(Radius\.S\)/.test(chain), '触发器圆角应为 Radius.S（radius-sm 8）');
  const csArgs = callArgs(chain, '.constraintSize');
  const csBody = csArgs.length ? csArgs[csArgs.length - 1] : '';
  req(/\bminWidth:\s*54\b/.test(csBody) && /\bmaxWidth:\s*240\b/.test(csBody),
    '触发器约束应为 constraintSize({ minWidth: 54, maxWidth: 240 })（54 下限 / 240 上限）');
  req(/Row\(\{ space: 4 \}\)\s*\{\s*this\.Caption\(\{ disabled: this\.pickerDisabled\(\) \}\)/.test(chain),
    '触发器 Row gap 应为 4 且 Caption 传入禁用态');
  const chevAt = chain.indexOf('dsh_queue_chevron_down_outline');
  const chev = chevAt < 0 ? '' : chain.slice(chevAt, chevAt + 260);
  req(/\.width\(14\)\.height\(14\)/.test(chev), 'chevron 尺寸应为 14×14');
  req(/\.colorFilter\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/.test(chev),
    'chevron 需使用 label-caption（desktop_surface_label_caption）');
  const iconAt = caption.indexOf('dsh_agent_preset_outline');
  const icon = iconAt < 0 ? '' : caption.slice(iconAt, iconAt + 160);
  req(/\.width\(16\)\.height\(16\)/.test(icon), '预设图标尺寸应为 16×16（artwork.ts agent-preset-outline default 16）');

  // ── 状态 / 颜色 ──────────────────────────────────────────────
  req(/@State private hovered: boolean = false;/.test(src),
    '缺少 hovered 状态（@State private hovered: boolean = false）');
  req(/\.onHover\(\(hovered: boolean\): void => \{ this\.hovered = hovered && !this\.pickerDisabled\(\); \}\)/.test(chain),
    'onHover 受控状态缺失（应为 hovered && !pickerDisabled()）');
  const bg = callArg(chain, '.backgroundColor');
  req(/desktop_surface_hover/.test(bg), '触发器缺少 hover/open 背景 desktop_surface_hover');
  req(/Color\.Transparent/.test(bg), '触发器背景需以 Color.Transparent 兜底');
  req(/this\.open/.test(bg), '触发器背景需包含展开态（this.open）');
  req(/this\.hovered/.test(bg), '触发器背景需包含悬停态（this.hovered）');
  req(/\.hoverEffect\(HoverEffect\.None\)/.test(chain),
    '触发器需关闭系统 hover 叠加（hoverEffect(HoverEffect.None)）');
  req(!/HoverEffect\.Auto/.test(src), '触发器不得回退到 HoverEffect.Auto');
  req(/desktop_surface_label_primary/.test(colorFn), '主文字色应为 label-primary（desktop_surface_label_primary）');
  req(/disabled \? \$r\('app\.color\.desktop_surface_label_tertiary'\)/.test(colorFn),
    '禁用色应为弱化档（desktop_surface_label_tertiary）');
  req(!/sys\.color\.font_secondary/.test(src), '不得回退到 sys.color.font_secondary');
  req(/\.fontColor\(this\.captionColor\(\$\$\.disabled\)\)/.test(caption),
    '主文字需按禁用态取色（fontColor(this.captionColor($$.disabled))）');
  req(/return this\.busy \|\| this\.available\(\)\.length === 0;/.test(disabledFn),
    '禁用态判定应为 pickerDisabled()：busy 或无可选项');
  req(/\.enabled\(!this\.pickerDisabled\(\)\)/.test(chain), 'enabled 应绑定 !pickerDisabled()');
  req(/this\.busy = true;\s*this\.hovered = false;/.test(select),
    'select 忙时应清 hover 状态（this.busy = true; this.hovered = false）');

  // ── 不回退：focus / 无障碍 / 菜单 / 写回协议 ────────────────
  req(/\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)/.test(chain),
    '需保留 focusOnTouch(false) 并接入共享 focusBox(desktopFocusBox())（focus.css:2-13）');
  req(/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(src),
    '未导入共享 desktopFocusBox（DesktopFocus）');
  req(/\.selectIcon\(true\)\.selected\(this\.currentId\(\) === choice\.id\)\s*\n\s*(?:\/\/[^\n]*\n\s*)?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(menu),
    '预设菜单行缺少共享键盘焦点环（Menu.module.css:232-235 + focus.css:2-13）');
  req(/\.accessibilityGroup\(true\)/.test(chain), '需保留 accessibilityGroup(true)');
  req(/\.accessibilitySelected\(this\.open\)/.test(chain), '需保留 accessibilitySelected(this.open)');
  req(/\.accessibilityText\(\$r\('app\.string\.desktop_a11y_agent_preset_picker'\)\)/.test(chain),
    '需保留 accessibilityText(desktop_a11y_agent_preset_picker)');
  req(/this\.open = !this\.open;\s*if \(this\.open\) \{ this\.load\(\); \}/.test(chain),
    'onClick 需切换展开并在打开时 load()');
  req(/\.bindMenu\(this\.open, this\.PresetMenu, this\.menuOptions\(\)\)/.test(chain),
    '需保留 bindMenu(this.open, this.PresetMenu, this.menuOptions())');
  req(/const options = desktopMenuOptions\(Placement\.BottomLeft, DESKTOP_RADIUS_LG\);\s*options\.onDisappear = \(\): void => \{ this\.closeMenu\(\); \};/.test(src),
    '需保留 desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG) 外框 16 与 onDisappear closeMenu');
  req(/ForEach\(this\.available\(\),[\s\S]*?MenuItem\(\{ content: desktopAgentPresetName\(choice\.id, choice\.name\), labelInfo: displayDescription\(choice\) \}\)[\s\S]*?\.key\('desktopAgentPreset-' \+ choice\.id\)\.selectIcon\(true\)\.selected\(this\.currentId\(\) === choice\.id\)[\s\S]*?\.onChange\(\(\): void => \{ this\.select\(choice\); \}\)/.test(menu),
    '菜单项需保留可用预设过滤、名称/描述、选中态与 select 回调');
  req(/host\.call\('agentPresets\/select', \{ 'agentId': owner, 'agentPreset': choice\.id \}\)/.test(select),
    '需保留 agentPresets/select 写回协议');
  req(/if \(reply\.ok && typeof reply\.value === 'string' && reply\.value\) \{\s*this\.accepted = reply\.value;\s*\} else \{[\s\S]*?desktop_agent_preset_selection_failed/.test(select),
    '需保留写回成功 accepted 与失败 toast');
  req(/Row\(\{ space: 6 \}\) \{ this\.Caption\(\{ disabled: false \}\) \}\s*\.key\('desktopAgentPresetLabel'\)\.accessibilityGroup\(true\)/.test(src),
    '需保留只读标签分支（desktopAgentPresetLabel）');

  req(/interface DesktopAgentPresetChoice \{\s*id: string;\s*name\?: string;\s*description\?: string;\s*broken\?: string;\s*\}/.test(src),
    '候选需按原协议携带可选 broken?: string');
  req(/rows\.push\(\{ id: id, name: getString\(item, 'name'\), description: getString\(item, 'description'\),\s*broken: getString\(item, 'broken'\) \}\);/.test(src),
    'roster 需正常读取 host 的 broken 字段');
  req(/return roster\?\.some\(\(preset: DesktopAgentPresetChoice\): boolean =>\s*preset\.id === 'cordis' && preset\.broken === undefined\);/.test(src),
    'Creator 可用性仅对 id=cordis 且 broken 未定义返回 true');
  // ── 令牌纪律 ────────────────────────────────────────────────
  req(!/\.fontSize\(\s*\d/.test(src), '不得出现裸字号字面量（应使用 Fs 令牌）');
  req(!/\.lineHeight\(\s*\d/.test(src), '不得出现裸行高字面量（应使用 DESKTOP_TYPE_SMALL_LINE）');
  req(!/\.borderRadius\(\s*\d/.test(src), '不得出现裸圆角字面量（应使用 Radius 令牌）');

  return problems;
}

function load() {
  const out = {};
  for (const rel of [PICKER, TOKENS]) {
    const abs = join(ROOT, rel);
    out[rel] = existsSync(abs) ? readFileSync(abs, 'utf8') : undefined;
  }
  return out;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS agent-preset-picker（度量 13/20/500/28/8/radius-sm/gap4/54..240 + hover/open/禁用/caption + 交互/无障碍/写回不回退）');

if (process.argv.includes('--self-test')) {
  const rep = (file, from, to) => (all) => ({ ...all, [file]: all[file].replace(from, to) });
  const mutations = [
    [PICKER, rep(PICKER, '.height(28).constraintSize', '.height(30).constraintSize'), /高度应为 28/],
    [PICKER, rep(PICKER, 'constraintSize({ minWidth: 54, maxWidth: 240 })', "constraintSize({ minWidth: 54, maxWidth: '100%' })"), /54 下限 \/ 240 上限/],
    [PICKER, rep(PICKER, '.padding({ left: 8, right: 8 })', '.padding({ left: 6, right: 6 })'), /左右内边距应为 8/],
    [PICKER, rep(PICKER, '.borderRadius(Radius.S)', '.borderRadius(Radius.M)'), /圆角应为 Radius\.S/],
    [PICKER, rep(PICKER, 'Row({ space: 4 })', 'Row({ space: 6 })'), /gap 应为 4/],
    [PICKER, rep(PICKER, '.fontSize(Fs.COMPACT)', '.fontSize(Fs.SECONDARY)'), /字号应使用 Fs\.COMPACT/],
    [PICKER, rep(PICKER, '.lineHeight(DESKTOP_TYPE_SMALL_LINE)', '.lineHeight(22)'), /行高 20/],
    [TOKENS, rep(TOKENS, 'export const DESKTOP_TYPE_SMALL_LINE: number = 20;', 'export const DESKTOP_TYPE_SMALL_LINE: number = 18;'), /DESKTOP_TYPE_SMALL_LINE = 20/],
    [PICKER, rep(PICKER, '.fontWeight(FontWeight.Medium)', '.fontWeight(FontWeight.Regular)'), /字重应为 500/],
    [PICKER, rep(PICKER, '.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })', '.maxLines(1)'), /截断链/],
    [PICKER, rep(PICKER, '.fontColor(this.captionColor($$.disabled)).flexShrink(1)', '.fontColor(this.captionColor($$.disabled))'), /截断链/],
    [PICKER, rep(PICKER, "$r('app.color.desktop_surface_label_primary')", "$r('sys.color.font_secondary')"), /主文字色应为 label-primary/],
    [PICKER, rep(PICKER, "$r('app.color.desktop_surface_label_tertiary')", "$r('sys.color.font_tertiary')"), /禁用色应为弱化档/],
    [PICKER, rep(PICKER, '.fontColor(this.captionColor($$.disabled))', '.fontColor(this.captionColor(false))'), /按禁用态取色/],
    [PICKER, rep(PICKER, ".colorFilter($r('app.color.desktop_surface_label_caption'))", ".colorFilter($r('sys.color.font_tertiary'))"), /chevron 需使用 label-caption/],
    [PICKER, rep(PICKER, ".dsh_agent_preset_outline')).width(16).height(16)", ".dsh_agent_preset_outline')).width(14).height(14)"), /预设图标尺寸应为 16×16/],
    [PICKER, rep(PICKER, ".dsh_queue_chevron_down_outline')).width(14).height(14)", ".dsh_queue_chevron_down_outline')).width(12).height(12)"), /chevron 尺寸应为 14×14/],
    [PICKER, rep(PICKER, '@State private hovered: boolean = false;\n', ''), /hovered 状态/],
    [PICKER, rep(PICKER, 'this.hovered = hovered && !this.pickerDisabled();', 'this.hovered = hovered;'), /onHover 受控状态/],
    [PICKER, rep(PICKER, "$r('app.color.desktop_surface_hover')", 'Color.Transparent'), /hover\/open 背景 desktop_surface_hover/],
    [PICKER, rep(PICKER, '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)'), /关闭系统 hover 叠加/],
    [PICKER, rep(PICKER, 'return this.busy || this.available().length === 0;', 'return this.busy;'), /禁用态判定应为 pickerDisabled/],
    [PICKER, rep(PICKER, '.enabled(!this.pickerDisabled())', '.enabled(!this.busy && this.available().length > 0)'), /enabled 应绑定/],
    [PICKER, rep(PICKER, 'this.busy = true;\n    this.hovered = false;', 'this.busy = true;'), /清 hover 状态/],
    [PICKER, rep(PICKER, '.focusOnTouch(false).focusBox(desktopFocusBox())', '.focusBox(desktopFocusBox())'), /focusOnTouch\(false\)/],
    [PICKER, rep(PICKER, '.focusOnTouch(false).focusBox(desktopFocusBox())', '.focusOnTouch(false)'), /focusBox\(desktopFocusBox\(\)\)/],
    [PICKER, rep(PICKER, "import { desktopFocusBox } from './DesktopFocus';\n", ''), /未导入共享 desktopFocusBox/],
    [PICKER, rep(PICKER, '.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onChange((): void => { this.select(choice); })', '.focusOnTouch(false)\n          .onChange((): void => { this.select(choice); })'), /预设菜单行缺少共享键盘焦点环/],
    [PICKER, rep(PICKER, '.accessibilityGroup(true).accessibilitySelected(this.open)', '.accessibilitySelected(this.open)'), /accessibilityGroup\(true\)/],
    [PICKER, rep(PICKER, '.accessibilitySelected(this.open)', '.accessibilitySelected(false)'), /accessibilitySelected\(this\.open\)/],
    [PICKER, rep(PICKER, 'desktop_a11y_agent_preset_picker', 'desktop_agent_preset_standard'), /desktop_a11y_agent_preset_picker/],
    [PICKER, rep(PICKER, 'this.open = !this.open;\n            if (this.open) { this.load(); }', 'this.open = true;'), /onClick 需切换/],
    [PICKER, rep(PICKER, '.bindMenu(this.open, this.PresetMenu, this.menuOptions())', ''), /bindMenu\(this\.open/],
    [PICKER, rep(PICKER, 'desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG)', 'desktopMenuOptions(Placement.TopLeft, DESKTOP_RADIUS_LG)'), /Placement\.BottomLeft/],
    [PICKER, rep(PICKER, 'desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG)', 'desktopMenuOptions(Placement.BottomLeft)'), /DESKTOP_RADIUS_LG/],
    [PICKER, rep(PICKER, "import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';", "import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';"), /未从 \.\/DesktopSurfaceTokens 引入 DESKTOP_RADIUS_LG/],
    [PICKER, rep(PICKER, ".selectIcon(true).selected(this.currentId() === choice.id)", '.selected(this.currentId() === choice.id)'), /菜单项需保留/],
    [PICKER, rep(PICKER, "host.call('agentPresets/select', { 'agentId': owner, 'agentPreset': choice.id })", "host.call('agentPresets/set', { 'agentId': owner, 'agentPreset': choice.id })"), /agentPresets\/select/],
    [PICKER, rep(PICKER, 'this.accepted = reply.value;', "this.accepted = '';"), /写回成功 accepted/],
    [PICKER, rep(PICKER, "desktopAgentPresetLabel", "desktopAgentPresetNone"), /desktopAgentPresetLabel/],
    [PICKER, rep(PICKER, '.fontSize(Fs.COMPACT)', '.fontSize(13)'), /字号应使用 Fs\.COMPACT/],
    [PICKER, rep(PICKER, "preset.id === 'cordis' && preset.broken === undefined", "preset.id === 'cordis'"), /Creator 可用性仅对/],
    [PICKER, rep(PICKER, "broken: getString(item, 'broken')", ''), /roster 需正常读取/],
  ];

  let missed = 0;
  for (const [file, mutate, expect] of mutations) {
    const mutated = mutate(texts);
    if (mutated[file] === texts[file]) {
      console.error(`✗ 自检：变异锚点未命中（${file} ${expect}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${file} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}