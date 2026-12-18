#!/usr/bin/env node
/**
 * R33-2 门禁：DesktopNativePluginSurface.ets 原生壳按钮显式 ButtonType.Normal（R32-4 UI 1:1 审计 #4）。
 *
 * 背景：ArkUI `Button(label, options)` 未显式写 `type` 时缺省 `ButtonType.Capsule`（药丸形），
 * `.borderRadius(...)` 不会把胶囊改回矩形。WebUI Button.module.css 是 r12/r8 圆角矩形，
 * 因此本文件内所有普通矩形文字按钮（失败卡重试 / 外壳关闭 / 重试 / 助手关闭 / 重载 /
 * 右坞菜单 / 主关闭 / 分区 chip）都必须显式 `type: ButtonType.Normal`，且保留既有
 * buttonStyle / height / borderRadius / border / 颜色 / focusBox / 事件 不变。
 *
 * 受检契约：
 *   TYPE     文件内全部 Button(...) 选项显式 `type: ButtonType.Normal`，无 ButtonType.Capsule，
 *            Button 数量固定为 9（与 R23 check-native-focus-poll-r23 的 9 处一致）。
 *   INVENTORY 9 个按钮逐个锚点命中（key / 文案资源 / 动态 key / 分区 chip），不增不减。
 *   STYLE    逐按钮保留既有高度、字号、圆角、内边距、描边、底色、前景、约束尺寸。
 *   EVENT    逐按钮保留既有 onClick 动作、focusBox(desktopFocusBox()) + focusOnTouch(false)、
 *            key/无障碍语义。
 *
 * 只读源码断言 + `--self-test` 变异体自检。不登记 gates.yml。
 * 用法：node tools/check-plugin-surface-buttons-r33.mjs [--self-test]
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

/**
 * 逐 Button 链提取：从 `Button(` 行起，累计花括号/圆括号深度（忽略引号与行注释），
 * 直到深度归零且下一非空行不以 `.` 续链。返回 args（括号内选项参数字面量）与 chain 文本。
 */
export function buttonChains(text) {
  const lines = text.split('\n');
  const chains = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*(?:\}\s*)?Button\s*\(/.test(lines[i])) { continue; }
    let depth = 0;
    let args = '';
    let argsDone = false;
    let chain = '';
    let j = i;
    for (; j < lines.length; j += 1) {
      const line = lines[j];
      chain += line + '\n';
      let inSingle = false;
      let inDouble = false;
      for (let k = 0; k < line.length; k += 1) {
        const ch = line[k];
        if (inSingle) { if (ch === "'" && line[k - 1] !== '\\') { inSingle = false; } continue; }
        if (inDouble) { if (ch === '"' && line[k - 1] !== '\\') { inDouble = false; } continue; }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '/' && line[k + 1] === '/') { break; }
        if (ch === '{' || ch === '(') { depth += 1; }
        else if (ch === '}' || ch === ')') { depth -= 1; }
      }
      if (!argsDone) { args += line + '\n'; }
      if (!argsDone && depth === 0) { argsDone = true; }
      if (argsDone && depth === 0) {
        let next = j + 1;
        while (next < lines.length && (lines[next].trim() === '' || lines[next].trim().startsWith('//'))) { next += 1; }
        if (next < lines.length && lines[next].trim().startsWith('.')) { continue; }
        break;
      }
    }
    chains.push({
      startLine: i + 1,
      endLine: j + 1,
      args: extractOptions(args),
      text: chain
    });
    i = j;
  }
  return chains;
}

/** 从 Button(...) 的括号片段里取出选项对象字面量（第一个顶层 `{ ... }`；struct 形式直接返回全部）。 */
function extractOptions(raw) {
  const open = raw.indexOf('{');
  if (open < 0) return raw;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = open; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inSingle) { if (ch === "'" && raw[i - 1] !== '\\') { inSingle = false; } continue; }
    if (inDouble) { if (ch === '"' && raw[i - 1] !== '\\') { inDouble = false; } continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return raw.slice(open, i + 1);
    }
  }
  return raw.slice(open);
}

export const EXPECTED = [
  {
    id: 'assistant-empty-close',
    anchor: "'desktopNativePluginAssistantEmptyClose'",
    label: "Button($r('app.string.desktop_native_plugin_shell_close')",
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      ".key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION)",
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)',
      '.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.workspace_border\') })',
      ".fontColor($r('sys.color.font_primary')).onClick((): void => { this.onClose(); })"
    ]
  },
  {
    id: 'shell-retry',
    anchor: "'desktopNativePluginShellRetry'",
    label: "Button($r('app.string.desktop_native_plugin_surface_retry')",
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      ".key('desktopNativePluginShellRetry').height(32).fontSize(Fs.CAPTION)",
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)',
      '.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.workspace_border\') })',
      ".fontColor($r('sys.color.font_primary')).onClick((): void => { this.reload(); })"
    ]
  },
  {
    id: 'shell-close',
    anchor: "'desktopNativePluginShellClose'",
    label: "Button($r('app.string.desktop_native_plugin_shell_close')",
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      ".key('desktopNativePluginShellClose').height(32).fontSize(Fs.CAPTION)",
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)',
      '.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.workspace_border\') })',
      ".fontColor($r('sys.color.font_primary')).onClick((): void => { this.onClose(); })"
    ]
  },
  {
    id: 'assistant-close',
    anchor: "'desktopNativePluginHeroOptionsClose'",
    label: "Button($r('app.string.desktop_native_plugin_shell_close')",
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      ".key(this.heroOptionsMode() ? 'desktopNativePluginHeroOptionsClose' :",
      ".height(32).fontSize(Fs.CAPTION).focusBox(desktopFocusBox()).focusOnTouch(false)",
      '.constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)',
      ".backgroundColor($r('app.color.workspace_panel'))",
      ".border({ width: 0.5, color: $r('app.color.workspace_border') })",
      ".fontColor($r('sys.color.font_primary'))",
      ".onClick((): void => { this.onClose(); })",
      '.margin({ top: 56, right: 12 })'
    ]
  },
  {
    id: 'surface-retry',
    anchor: "'desktopNativePluginSurfaceRetry'",
    label: "Button($r('app.string.desktop_native_plugin_surface_retry')",
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.SECONDARY)",
      '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)',
      '.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.workspace_border\') })',
      ".fontColor($r('sys.color.font_primary'))",
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.onClick((): void => { this.reload(); })'
    ]
  },
  {
    id: 'surface-reload',
    anchor: "'desktopNativePluginSurfaceReload'",
    label: "Button($r('app.string.desktop_native_plugin_surface_reload')",
    style: 'ButtonStyleMode.TEXTUAL',
    keep: [
      ".key('desktopNativePluginSurfaceReload').height(32).fontSize(Fs.CAPTION)",
      '.padding({ left: 8, right: 8 }).borderRadius(Radius.S)',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.onClick((): void => { this.reload(); })'
    ]
  },
  {
    id: 'dock-tab-menu',
    anchor: "'desktopNativePluginDockTabMenu'",
    label: "Button($r('app.string.desktop_native_plugin_dock_tab_menu')",
    style: 'ButtonStyleMode.TEXTUAL',
    keep: [
      ".key('desktopNativePluginDockTabMenu').height(32).fontSize(Fs.CAPTION)",
      '.padding({ left: 8, right: 8 }).borderRadius(Radius.S)',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.onClick((): void => { this.openDockTabMenu(); })'
    ]
  },
  {
    id: 'main-close',
    anchor: '.key(this.backButtonId())',
    label: "Button($r('app.string.desktop_native_plugin_main_close')",
    style: 'ButtonStyleMode.TEXTUAL',
    keep: [
      '.key(this.backButtonId()).height(32).fontSize(Fs.CAPTION)',
      '.padding({ left: 8, right: 8 }).borderRadius(Radius.S)',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.onClick((): void => { this.onClose(); })'
    ]
  },
  {
    id: 'section-chip',
    anchor: "'desktopNativePluginSurfaceSection-'",
    label: 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {',
    style: 'ButtonStyleMode.NORMAL',
    keep: [
      'Text(safeDesktopNativePluginLabel(row.label, row.id))',
      ".fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)",
      ".key('desktopNativePluginSurfaceSection-' + row.id)",
      '.height(40)',
      '.constraintSize({ minWidth: 64, maxWidth: 220 })',
      '.padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)',
      '.backgroundColor(this.selected === row.id ? $r(\'app.color.desktop_settings_nav_selected\') :',
      '.hoverEffect(HoverEffect.None)',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.accessibilitySelected(this.selected === row.id)',
      '.accessibilityText(safeDesktopNativePluginLabel(row.label, row.id))',
      '.onClick((): void => { this.choose(row.id); })'
    ]
  }
];

export function judge(source) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };

  // ---------- TYPE：全部 Button 显式 ButtonType.Normal ----------
  const chains = buttonChains(source);
  need('TYPE', chains.length === EXPECTED.length,
    `Button 数量应为 ${EXPECTED.length}，实际 ${chains.length}（受检清单变化）`);
  need('TYPE', !/ButtonType\.Capsule\b/.test(source), '源码不得出现 ButtonType.Capsule');
  chains.forEach((c) => {
    need('TYPE', /\btype\s*:\s*ButtonType\.Normal\b/.test(c.args),
      `:${c.startLine} Button 缺省胶囊：选项未显式 type: ButtonType.Normal（${c.text.split('\n')[0].trim().slice(0, 72)}…）`);
  });

  // ---------- INVENTORY / STYLE / EVENT：逐按钮锚点 + 保留声明 ----------
  const used = new Set();
  for (const exp of EXPECTED) {
    const hits = chains.filter((c) => !used.has(c) && c.text.includes(exp.anchor));
    need('INVENTORY', hits.length === 1,
      `${exp.id}：受检锚点 ${exp.anchor} 命中 ${hits.length} 次（应为 1，受检清单回退）`);
    if (hits.length !== 1) { continue; }
    const chain = hits[0];
    used.add(chain);
    need('STYLE', chain.text.includes(exp.label),
      `${exp.id}：按钮文案/构造回退（缺 ${exp.label}）`);
    need('STYLE', chain.args.includes(`buttonStyle: ${exp.style}`),
      `${exp.id}：buttonStyle 应为 ${exp.style}`);
    for (const s of exp.keep) {
      const code = s.includes('onClick') ? 'EVENT' : 'STYLE';
      need(code, chain.text.includes(s), `${exp.id}：既有${code === 'EVENT' ? '事件/焦点' : '样式'}回退，缺 ${s.slice(0, 72)}`);
    }
    need('EVENT', chain.text.includes('.focusBox(desktopFocusBox())') &&
      chain.text.includes('.focusOnTouch(false)'),
      `${exp.id}：焦点环 desktopFocusBox()/focusOnTouch(false) 回退`);
  }
  need('INVENTORY', used.size === EXPECTED.length,
    `受检清单未覆盖全部 Button（覆盖 ${used.size}/${EXPECTED.length}）`);

  return problems;
}

function main() {
  const source = read(FILE);
  const problems = judge(source);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(`判红 ${problems.length} 条。`);
    process.exit(1);
  }
  console.log('PASS plugin-surface-buttons-r33（DesktopNativePluginSurface 9 个 Button 显式 ButtonType.Normal，样式/事件/焦点/受检清单保留）');

  if (process.argv.includes('--self-test')) {
    const base = source;
    const replaceOnce = (text, needle, replacement) => {
      const i = text.indexOf(needle);
      if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
      return text.slice(0, i) + replacement + text.slice(i + needle.length);
    };
    const removeType = (text, labelNeedle) => {
      const i = text.indexOf(labelNeedle);
      if (i < 0) throw new Error(`self-test 锚点未命中：${labelNeedle.slice(0, 80)}`);
      const seg = text.slice(i, i + 260);
      const next = seg.replace('{ type: ButtonType.Normal, buttonStyle:', '{ buttonStyle:');
      if (next === seg) throw new Error('self-test 未找到 type: ButtonType.Normal');
      return text.slice(0, i) + next + text.slice(i + 260);
    };
    const mutations = [
      ['旧缺省胶囊：失败重试去掉 ButtonType.Normal',
        (t) => removeType(t, "Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n              .key('desktopNativePluginSurfaceRetry')"),
        /缺省胶囊|TYPE/],
      ['旧缺省胶囊：空态关闭去掉 ButtonType.Normal',
        (t) => removeType(t, "Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n          .key('desktopNativePluginAssistantEmptyClose')"),
        /缺省胶囊|TYPE/],
      ['旧缺省胶囊：重载文本钮去掉 ButtonType.Normal',
        (t) => removeType(t, "Button($r('app.string.desktop_native_plugin_surface_reload'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })"),
        /缺省胶囊|TYPE/],
      ['旧缺省胶囊：分区 chip 去掉 ButtonType.Normal',
        (t) => replaceOnce(t, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {',
          'Button({ buttonStyle: ButtonStyleMode.NORMAL }) {'),
        /缺省胶囊|TYPE/],
      ['旧胶囊：出现 ButtonType.Capsule',
        (t) => replaceOnce(t, 'ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL',
          'ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL'),
        /Capsule|缺省胶囊/],
      ['旧改变样式：失败重试高度回 32（旧 32/CAPTION）',
        (t) => replaceOnce(t, ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.SECONDARY)",
          ".key('desktopNativePluginSurfaceRetry').height(32).fontSize(Fs.CAPTION)"),
        /surface-retry.*样式回退|STYLE/],
      ['旧改变样式：失败重试圆角回 Radius.S',
        (t) => replaceOnce(t, '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)',
          '.constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.S)'),
        /surface-retry.*样式回退/],
      ['旧改变样式：失败重试去掉 0.5 描边',
        (t) => replaceOnce(t, ".backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })\n              .fontColor($r('sys.color.font_primary'))\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick((): void => { this.reload(); })",
          ".backgroundColor(Color.Transparent)\n              .fontColor($r('sys.color.font_primary'))\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick((): void => { this.reload(); })"),
        /surface-retry.*样式回退/],
      ['旧改变事件：失败重试 onClick 改 onClose',
        (t) => replaceOnce(t, ".focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick((): void => { this.reload(); })",
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick((): void => { this.onClose(); })"),
        /surface-retry.*事件|EVENT/],
      ['旧改变事件：外壳失败重试 onClick 改 onClose',
        (t) => replaceOnce(t, ".fontColor($r('sys.color.font_primary')).onClick((): void => { this.reload(); })",
          ".fontColor($r('sys.color.font_primary')).onClick((): void => { this.onClose(); })"),
        /shell-retry.*事件|EVENT/],
      ['旧改变事件：重载钮 onClick 改 choose',
        (t) => replaceOnce(t, ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.reload(); })",
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.choose(''); })"),
        /surface-reload.*事件|EVENT/],
      ['旧改变事件：右坞菜单 onClick 改 reload',
        (t) => replaceOnce(t, '.onClick((): void => { this.openDockTabMenu(); })',
          '.onClick((): void => { this.reload(); })'),
        /dock-tab-menu.*事件|EVENT/],
      ['旧改变焦点：空态关闭去掉 focusBox',
        (t) => replaceOnce(t, '.key(\'desktopNativePluginAssistantEmptyClose\').height(32).fontSize(Fs.CAPTION)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)',
          ".key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION)\n          .focusOnTouch(false)"),
        /assistant-empty-close.*焦点|EVENT/],
      ['旧改变样式：分区 chip hoverEffect 回 Auto',
        (t) => replaceOnce(t, '.hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }',
          '.hoverEffect(HoverEffect.Auto)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }'),
        /section-chip.*样式回退/],
      ['旧受检清单：失败重试 key 被改名',
        (t) => replaceOnce(t, ".key('desktopNativePluginSurfaceRetry')", ".key('desktopNativePluginRetry')"),
        /surface-retry.*受检锚点|INVENTORY/],
      ['旧受检清单：主关闭钮动态 key 丢失',
        (t) => replaceOnce(t, ".key(this.backButtonId()).height(32).fontSize(Fs.CAPTION)",
          ".key('desktopNativePluginMainClose').height(32).fontSize(Fs.CAPTION)"),
        /main-close.*受检锚点|INVENTORY/],
      ['旧受检清单：新增未受检 Button',
        (t) => t.replace("@Builder\n  private assistantEmptyCard() {",
          "@Builder\n  private extraCapsuleButton() {\n    Button($r('app.string.desktop_native_plugin_shell_close'), { buttonStyle: ButtonStyleMode.NORMAL })\n      .focusBox(desktopFocusBox()).focusOnTouch(false)\n  }\n\n  @Builder\n  private assistantEmptyCard() {"),
        /Button 数量|缺省胶囊/]
    ];

    let failed = 0;
    for (const [name, mutate, expect] of mutations) {
      const mutated = mutate(base);
      const out = judge(mutated);
      const hit = out.length > 0;
      if (!hit || !expect.test(out.join('\n'))) {
        failed += 1;
        console.error(`✗ 自检未判红：${name}`);
        if (!hit) console.error('  变异后 gate 仍通过');
        else console.error(`  判红信息未命中预期 ${expect}：\n  ${out.join('\n  ')}`);
      } else {
        console.log(`✓ 判红 ${name}`);
      }
    }
    if (failed > 0) {
      console.error(`自检失败：${failed}/${mutations.length} 条变异体未按预期判红。`);
      process.exit(3);
    }
    console.log(`自检通过：${mutations.length}/${mutations.length} 条变异体全部判红。`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}