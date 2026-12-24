#!/usr/bin/env node
/**
 * R66-1 门禁（R65 终审 B6 残余）：清零最后两处旧 `workspace_border` 描边。
 *
 * 受检文件（仅这 2 个）：
 *   plugin entry/src/main/ets/desktop/DesktopPluginSettings.ets — R2-13 Provider 读取失败重试钮（sm）
 *   pane   entry/src/main/ets/view/SettingsPane.ets — “设为默认 Web 浏览器” outline 钮（md）
 *
 * 标签：
 *   [RETRY-OUTLINE]    重试钮描边由 0.5 `workspace_border` 改为 0.5 `desktop_hairline_l3`
 *                      （R54-3 §2 R2-13 口径；Button.module.css outline 0.5 border-l3）。
 *   [DEFAULT-OUTLINE]  “设为默认”钮描边由 0.5 `workspace_border` 改为 0.5 `desktop_hairline_l3`
 *                      （同页/同族 outline 口径，Button.module.css:56-59 border-l3）。
 *   [LEGACY-GONE]      两文件非注释代码中不再出现 `workspace_border`；SettingsPane 全文件 0 处。
 *   [REGRESS]          按钮尺寸/圆角/字号/事件/禁用/焦点/a11y 均未因仅换描边 token 而漂移。
 *
 * 用法：
 *   node tools/check-ui-last-outline-r66.mjs
 *   node tools/check-ui-last-outline-r66.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  mirror: 'entry/src/main/ets/desktop/CompatNodeView.ets',
  plugin: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
};
const L3_BORDER = ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })";

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function count(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = text.indexOf(needle);
  while (at >= 0) {
    n += 1;
    at = text.indexOf(needle, at + needle.length);
  }
  return n;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next + end.length < to) to = next + end.length;
  }
  return text.slice(at, to);
}

function replaceInside(text, start, end, needle, replacement, label) {
  const at = text.indexOf(start);
  if (at < 0) throw new Error(`self-test 区间未命中（${label}）：${start.slice(0, 80)}`);
  const to = text.indexOf(end, at + start.length);
  if (to < 0) throw new Error(`self-test 区间终点未命中（${label}）：${end.slice(0, 80)}`);
  const block = text.slice(at, to);
  const first = block.indexOf(needle);
  if (first < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (block.indexOf(needle, first + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  const nextBlock = block.slice(0, first) + replacement + block.slice(first + needle.length);
  return text.slice(0, at) + nextBlock + text.slice(to);
}

function executableCode(text) {
  return text.split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

// DesktopPluginSettings.ets — Provider 失败重试钮
const RETRY_START = "Button($r('app.string.desktop_web_provider_retry'),";
const RETRY_END = "hoverEffect(HoverEffect.Auto)";

// SettingsPane.ets — compatibilitySection “设为默认”按钮
const DEFAULT_START = "Button($r('app.string.settings_compatibility_default'),";
const DEFAULT_END = "Text($r('app.string.settings_compatibility_hint'))";

export function judge(data) {
  const plugin = String(data?.plugin ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (tag, ok, msg) => { if (!ok) fails.push(`[${tag}] ${msg}`); };

  // ── R2-13 Provider 失败重试钮（sm outline）──────────────────────────────────
  const retry = sliceBetween(plugin, RETRY_START, [RETRY_END]);
  need('RETRY-OUTLINE', retry.length > 0, '找不到 Provider 失败重试钮代码块');
  need('RETRY-OUTLINE', retry.includes(L3_BORDER),
    '重试钮描边必须为 0.5 desktop_hairline_l3');
  need('RETRY-OUTLINE', !retry.includes('workspace_border') && !retry.includes('desktop_hairline_l4'),
    '重试钮不得残留旧 workspace_border / 误换 l4');
  need('RETRY-OUTLINE', /\.border\(\{\s*width:\s*0\.5\s*,/.test(retry),
    '重试钮描边宽度必须保持 0.5');
  need('REGRESS', retry.includes(".key('pluginSettingProviderRetry-' + field)"),
    '重试钮 key 被改');
  need('REGRESS', retry.includes('.height(28)') && retry.includes('.padding({ left: 10, right: 10 })'),
    '重试钮高度/内距规格回退（sm h28 / padding 10）');
  need('REGRESS', retry.includes('.borderRadius(Radius.S)'),
    '重试钮圆角回退（sm Radius.S）');
  need('REGRESS', retry.includes('.fontSize(Fs.CAPTION)'),
    '重试钮字号回退（sm 12，Fs.CAPTION）');
  need('REGRESS', retry.includes("{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }"),
    '重试钮按钮类型/样式被改');
  need('REGRESS', retry.includes('.enabled(!this.saving)'),
    '重试钮禁用条件 enabled(!this.saving) 被改');
  need('REGRESS', retry.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
    '重试钮焦点环被改');
  need('REGRESS', retry.includes('.onClick((): void => { this.readProviders(); })'),
    '重试钮 onClick(readProviders) 被改');
  need('REGRESS', retry.includes('.hoverEffect(HoverEffect.Auto)'),
    '重试钮 hoverEffect 被改');
  need('REGRESS', plugin.includes("Text($r('app.string.desktop_web_provider_read_failed')).key('pluginSettingProviderFailure-' + field)")
    && plugin.includes('if (this.providerFailure) {'),
  'Provider 失败文案/key/分支被改');

  // ── SettingsPane “设为默认 Web 浏览器” outline 钮（md outline）───────────────
  const def = sliceBetween(pane, DEFAULT_START, [DEFAULT_END]);
  need('DEFAULT-OUTLINE', def.length > 0, '找不到“设为默认”按钮代码块');
  need('DEFAULT-OUTLINE', def.includes(L3_BORDER),
    '“设为默认”钮描边必须为 0.5 desktop_hairline_l3');
  need('DEFAULT-OUTLINE', def.includes('.backgroundColor(Color.Transparent)'),
    '“设为默认”钮透明底（outline 态）被改');
  need('DEFAULT-OUTLINE', !def.includes('workspace_border') && !def.includes('desktop_hairline_l4'),
    '“设为默认”钮不得残留旧 workspace_border / 误换 l4');
  need('DEFAULT-OUTLINE', /\.border\(\{\s*width:\s*0\.5\s*,/.test(def),
    '“设为默认”钮描边宽度必须保持 0.5');
  need('REGRESS', def.includes(".key('desktopSettingsMakeWebDefault')"),
    '“设为默认”钮 key 被改');
  need('REGRESS', def.includes(".height(36)") && def.includes('.fontSize(Fs.SECONDARY)'),
    '“设为默认”钮高度/字号回退（md h36 / Fs.SECONDARY）');
  need('REGRESS', def.includes('.constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)'),
    '“设为默认”钮 minWidth/padding/圆角（md Radius.M）回退');
  need('REGRESS', def.includes("{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }"),
    '“设为默认”钮按钮类型/样式被改');
  need('REGRESS', def.includes(".fontColor($r('sys.color.font_primary'))"),
    '“设为默认”钮字色被改');
  need('REGRESS', def.includes('.enabled(this.onOpenWebCompatibility !== undefined)'),
    '“设为默认”钮 enabled 条件被改');
  need('REGRESS', def.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
    '“设为默认”钮焦点环被改');
  need('REGRESS', def.includes('.onClick((): void => { this.onOpenWebCompatibility?.(true); })'),
    '“设为默认”钮 onClick(true) 语义被改');

  // ── 旧 token 清零（非注释代码）────────────────────────────────────────────
  need('LEGACY-GONE', !executableCode(plugin).includes('workspace_border'),
    'DesktopPluginSettings 非注释代码仍引用 workspace_border');
  need('LEGACY-GONE', count(pane, 'workspace_border') === 0,
    'SettingsPane 仍残留 workspace_border');
  need('LEGACY-GONE', pane.includes("Divider().color($r('app.color.desktop_hairline_l2'))"),
    'SettingsPane compatibilitySection 既有 l2 分隔线回归');

  const mirror = executableCode(data.mirror ?? '');
  const inputs = sliceBetween(mirror, 'private SelectControl()', ['private SliderControl()']);
  const buttons = mirror.replace(inputs, '');
  const helper = sliceBetween(mirror, 'private fieldBorderColor(): ResourceColor {', ['\n  }\n']);
  const select = sliceBetween(mirror, 'private SelectControl()', ['private TextInputControl()']);
  need('MIRROR', !mirror.includes('workspace_border'), '镜像仍使用旧 workspace_border');
  need('MIRROR', helper.includes('if (this.slot.invalid)') &&
    helper.includes("return $r('app.color.desktop_state_error_primary');") &&
    helper.indexOf('if (this.slot.invalid)') < helper.indexOf("return $r('app.color.desktop_state_error_primary');"),
  '字段描边校验错误色优先必须保留');
  need('MIRROR', helper.includes('if (this.slot.isEditable() && this.focused)') &&
    helper.includes("return $r('app.color.desktop_state_business_primary');"),
  '字段描边可编辑获焦业务色必须保留');
  need('MIRROR', helper.includes("return $r('app.color.desktop_hairline_l4');"),
  '字段描边普通态须回落到 l4');
  need('MIRROR', select.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })"),
  '选择框描边须为 0.5 desktop_hairline_l4');
  need('MIRROR', count(inputs, '.border({ width: DESKTOP_HAIRLINE_BORDER, color: this.fieldBorderColor() })') === 2,
  '文本输入框与多行框描边须分别走 fieldBorderColor（l4 / 无效错误色 / 聚焦业务色）');
  const buttonBorder = sliceBetween(mirror, 'private buttonBorderColor()', ['private rowPadding()']);
  need('MIRROR', buttonBorder.includes("if (tone === 'outline')") &&
    buttonBorder.includes("return $r('app.color.desktop_hairline_l3');"),
  '镜像 outline 按钮描边须走 desktop_hairline_l3（R198）');
  need('MIRROR', count(buttons, 'app.color.desktop_hairline_l3') === 4,
    '镜像普通按钮、两个回退按钮与 outline 按钮应使用 l3');
  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '镜像普通按钮误换 l4',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: d.mirror.replace('desktop_hairline_l3', 'desktop_hairline_l4') }),
    },
    {
      name: '镜像 outline 按钮描边丢失',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private buttonBorderColor()', 'private rowPadding()',
        "if (tone === 'outline') {\n      return $r('app.color.desktop_hairline_l3');\n    }",
        "if (tone === 'outline') {\n      return Color.Transparent;\n    }", 'outline border') }),
    },
    {
      name: '镜像输入框回退旧描边',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private fieldBorderColor()', 'private buttonFontColor()',
        "$r('app.color.desktop_hairline_l4')", "$r('app.color.workspace_border')", 'field border default') }),
    },
    {
      name: '镜像字段无效态错误色丢失',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private fieldBorderColor()', 'private buttonFontColor()',
        "$r('app.color.desktop_state_error_primary')", "$r('app.color.desktop_hairline_l4')", 'field invalid color') }),
    },
    {
      name: '镜像字段聚焦业务色丢失',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private fieldBorderColor()', 'private buttonFontColor()',
        "$r('app.color.desktop_state_business_primary')", "$r('app.color.desktop_hairline_l4')", 'field focus color') }),
    },
    {
      name: '镜像选择框描边误换 l3',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private SelectControl()', 'private TextInputControl()',
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })", 'select border') }),
    },
    {
      name: '镜像文本输入框绕过 fieldBorderColor',
      expect: /\[MIRROR\]/,
      mutate: (d) => ({ mirror: replaceInside(d.mirror, 'private TextInputControl()', 'private TextareaControl()',
        '.border({ width: DESKTOP_HAIRLINE_BORDER, color: this.fieldBorderColor() })',
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })", 'text input border') }),
    },
    {
      name: '旧描边：重试钮回退 workspace_border',
      expect: /\[RETRY-OUTLINE\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        L3_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'retry border') }),
    },
    {
      name: '旧描边：重试钮误换 l4',
      expect: /\[RETRY-OUTLINE\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        L3_BORDER, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })", 'retry border l2') }),
    },
    {
      name: '旧描边：重试钮描边宽度改成 1',
      expect: /\[RETRY-OUTLINE\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        L3_BORDER, ".border({ width: 1, color: $r('app.color.desktop_hairline_l3') })", 'retry width') }),
    },
    {
      name: '回归：重试钮枚举/尺寸被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        '.height(28)', '.height(36)', 'retry height') }),
    },
    {
      name: '回归：重试钮圆角/字号被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        '.borderRadius(Radius.S).fontSize(Fs.CAPTION)', '.borderRadius(Radius.M).fontSize(Fs.COMPACT)', 'retry radius font') }),
    },
    {
      name: '回归：重试钮禁用条件被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        '.enabled(!this.saving)', '', 'retry enabled') }),
    },
    {
      name: '回归：重试钮焦点环被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        '.focusBox(desktopFocusBox()).focusOnTouch(false)', '', 'retry focus') }),
    },
    {
      name: '回归：重试钮 onClick 被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ plugin: replaceInside(d.plugin, RETRY_START, RETRY_END,
        '.onClick((): void => { this.readProviders(); })', '.onClick((): void => {})', 'retry onClick') }),
    },
    {
      name: '旧描边：“设为默认”钮回退 workspace_border',
      expect: /\[DEFAULT-OUTLINE\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        L3_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'default border') }),
    },
    {
      name: '旧描边：“设为默认”钮误换 l4',
      expect: /\[DEFAULT-OUTLINE\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        L3_BORDER, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })", 'default border l4') }),
    },
    {
      name: '旧描边：“设为默认”钮透明底被改',
      expect: /\[DEFAULT-OUTLINE\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.backgroundColor(Color.Transparent)', '', 'default bg') }),
    },
    {
      name: '回归：“设为默认”钮尺寸/字号被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.height(36).fontSize(Fs.SECONDARY)', '.height(28).fontSize(Fs.CAPTION)', 'default size') }),
    },
    {
      name: '回归：“设为默认”钮圆角/内距被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)',
        '.constraintSize({ minWidth: 58 }).padding({ left: 10, right: 10 }).borderRadius(Radius.S)', 'default metrics') }),
    },
    {
      name: '回归：“设为默认”钮 enabled 被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.enabled(this.onOpenWebCompatibility !== undefined)', '', 'default enabled') }),
    },
    {
      name: '回归：“设为默认”钮焦点环被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.focusBox(desktopFocusBox()).focusOnTouch(false)', '', 'default focus') }),
    },
    {
      name: '回归：“设为默认”钮 onClick 语义被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceInside(d.pane, DEFAULT_START, DEFAULT_END,
        '.onClick((): void => { this.onOpenWebCompatibility?.(true); })',
        '.onClick((): void => { this.onOpenWebCompatibility?.(false); })', 'default onClick') }),
    },
    {
      name: '旧回归：SettingsPane 其它处重新引入 workspace_border',
      expect: /\[LEGACY-GONE\]/,
      mutate: (d) => ({
        pane: d.pane.replace("Divider().color($r('app.color.desktop_hairline_l2'))",
          "Divider().color($r('app.color.workspace_border'))"),
      }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R66-1 最后两处旧 outline 描边（R2-13 + SettingsPane 设为默认）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R66-1 旧 outline 清零：Provider 重试钮 + “设为默认”钮 0.5 desktop_hairline_l3 + 旧 workspace_border 清零 + 规格回归');
}