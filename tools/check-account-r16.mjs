// R16 任务 5 门禁：R15 审计（视觉 V15-02/V15-04/V15-05、无障碍 F4、深色 D15-04/D15-05）落地回钉。
// 只读源码与资源，不修改任何文件；--self-test 对每个锚点做变异并确认判红。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const R = 'entry/src/main/resources/';
const FILES = {
  palette: D + 'DesktopCommandPalette.ets',
  onboarding: D + 'DesktopAccountOnboarding.ets',
  jobs: D + 'DesktopJobsControl.ets',
  guide: D + 'DesktopPresetGuide.ets',
  baseColor: R + 'base/element/color.json',
  darkColor: R + 'dark/element/color.json',
  baseSurface: R + 'base/element/desktop_surface_tokens.json',
  darkSurface: R + 'dark/element/desktop_surface_tokens.json',
  baseSchedule: R + 'base/element/desktop_schedule_colors.json',
  darkSchedule: R + 'dark/element/desktop_schedule_colors.json'
};
const PLUGIN_ADD_APPEARANCE = [
  R + 'base/element/desktop_plugin_add_appearance.json',
  R + 'dark/element/desktop_plugin_add_appearance.json'
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function entry(text, name) {
  const re = new RegExp('"name"\\s*:\\s*"' + name + '"[\\s\\S]{0,80}?"value"\\s*:\\s*"([^"]*)"');
  const m = text.match(re);
  return m ? m[1] : undefined;
}
function slice(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  return b < 0 ? text.slice(a) : text.slice(a, b);
}

const DEAD_KEYS = [
  'desktop_plugin_add_fill', 'desktop_plugin_add_ink', 'desktop_plugin_add_divider',
  'desktop_schedule_glyph', 'desktop_code_caption_ink',
  'desktop_surface_caret', 'desktop_surface_hover_accent', 'desktop_scrollbar_thumb_hover'
];

function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ ' + msg); };

  // A. V15-02 CommandPalette：风险确认主钮 hover 状态必须被赋值（R14 死代码修复）。
  {
    const block = slice(t.palette, ".key('desktopPermissionRiskConfirm')", '.focusBox(desktopFocusBox())');
    need(block.includes('.onHover((hovered: boolean): void => { this.riskConfirmHovered = hovered; })'),
      'CommandPalette 风险确认钮缺 onHover 赋值 riskConfirmHovered（V15-02 死 hover）');
    need((t.palette.match(/riskConfirmHovered/g) ?? []).length >= 3,
      'CommandPalette riskConfirmHovered 需同时具备声明/赋值/消费（V15-02）');
    need(block.includes('this.riskConfirmHovered && this.agreed ?\n                $r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\')'),
      'CommandPalette 风险确认钮 hover 底色 primary-hover 分支回退（V15-02）');
  }

  // B. V15-04 Onboarding：描边 border-l3 + 左右 24 内距（高度 44 保持）。
  {
    const action = slice(t.onboarding, 'private Action(', 'private Artwork()');
    need(action.includes('.border({ width: primary ? 0 : 0.5, color: $r(\'app.color.desktop_hairline_l3\') })'),
      'Onboarding Action 描边未取 desktop_hairline_l3（V15-04）');
    need(action.includes('.key(key).width(\'100%\').height(44).padding({ left: 24, right: 24 }).borderRadius(Radius.M)'),
      'Onboarding Action 缺 padding 0 24 或高度 44 回退（V15-04）');
    need(!action.includes('app.color.workspace_border'), 'Onboarding Action 残留 workspace_border（V15-04）');
    need(action.includes('$r(\'app.color.onboarding_secondary_fill\')'), 'Onboarding Action secondary 底回退（V15-04/R14 V-14）');
  }

  // C. V15-05 / D15-05 Jobs：停止确认态 12% error 新 token（亮暗成对）。
  {
    need(entry(t.baseColor, 'desktop_state_error_background_armed') === '#1FEC1313',
      'base color.json 缺 desktop_state_error_background_armed=#1FEC1313');
    need(entry(t.darkColor, 'desktop_state_error_background_armed') === '#1FF25A5A',
      'dark color.json 缺 desktop_state_error_background_armed=#1FF25A5A');
    need(t.jobs.includes('.backgroundColor(this.stopState === \'armed\' ?\n        $r(\'app.color.desktop_state_error_background_armed\') : Color.Transparent)'),
      'JobsControl 停止确认态未取 desktop_state_error_background_armed（V15-05/D15-05）');
    need(!t.jobs.includes('desktop_state_error_background_strong'),
      'JobsControl 仍残留 10% desktop_state_error_background_strong（V15-05/D15-05）');
  }

  // D. a11y F4 PresetGuide：隐藏分页退出读屏树（enabled + no-hide-descendants），既有 focusable 保留。
  {
    const explanation = slice(t.guide, ".key('desktopPresetGuideExplanationPage')", ".key('desktopPresetGuideUsagePage')");
    const usage = slice(t.guide, ".key('desktopPresetGuideUsagePage')", '}.width(\'100%\').layoutWeight(1)');
    need(explanation.includes('.focusable(!this.showingUsage).enabled(!this.showingUsage)')
      && explanation.includes(".accessibilityLevel(this.showingUsage ? 'no-hide-descendants' : 'auto')"),
      'PresetGuide 说明页隐藏时未退出读屏树（F4）');
    need(usage.includes('.focusable(this.showingUsage).enabled(this.showingUsage)')
      && usage.includes(".accessibilityLevel(this.showingUsage ? 'auto' : 'no-hide-descendants')"),
      'PresetGuide 用例页隐藏时未退出读屏树（F4）');
    need(usage.includes('.focusable(this.showingUsage)') && explanation.includes('.focusable(!this.showingUsage)'),
      'PresetGuide 原有 focusable 分页门禁回退（F4）');
  }

  // E. D15-04：8 个死色键清理（含 desktop_code_caption_ink 与 3 个门禁点名计划令牌）。
  {
    for (const [key, text, label] of [
      ['baseColor', t.baseColor, 'base color.json'], ['darkColor', t.darkColor, 'dark color.json'],
      ['baseSurface', t.baseSurface, 'base desktop_surface_tokens.json'], ['darkSurface', t.darkSurface, 'dark desktop_surface_tokens.json'],
      ['baseSchedule', t.baseSchedule, 'base desktop_schedule_colors.json'], ['darkSchedule', t.darkSchedule, 'dark desktop_schedule_colors.json']
    ]) {
      for (const dead of DEAD_KEYS) {
        need(!text.includes('"' + dead + '"'), label + ' 仍残留死色键 ' + dead + '（D15-04）');
      }
    }
    for (const rel of PLUGIN_ADD_APPEARANCE) {
      need(!existsSync(join(ROOT, rel)), '死资源文件仍存在 ' + rel + '（D15-04）');
    }
    // 同文件内仍在用的兄弟令牌不得误删。
    need(entry(t.baseColor, 'desktop_state_error_background') === '#14EC1313', 'base color.json desktop_state_error_background 误删/漂移');
    need(entry(t.darkColor, 'desktop_state_error_background') === '#14F25A5A', 'dark color.json desktop_state_error_background 误删/漂移');
    need(entry(t.baseSchedule, 'desktop_schedule_tile') === '#f5f7fa', 'base desktop_schedule_colors.json desktop_schedule_tile 误删/漂移');
    need(entry(t.darkSchedule, 'desktop_schedule_tile') === '#2c2c2e', 'dark desktop_schedule_colors.json desktop_schedule_tile 误删/漂移');
    need(entry(t.baseSurface, 'desktop_scrollbar_thumb') === '#FFE5E5E5', 'base surface tokens desktop_scrollbar_thumb 误删/漂移');
    need(entry(t.darkSurface, 'desktop_scrollbar_thumb') === '#FF3C3C3D', 'dark surface tokens desktop_scrollbar_thumb 误删/漂移');
  }
  return problems;
}

const original = load();
for (const [k, rel] of Object.entries(FILES)) {
  if (!original[k]) {
    console.error('✗ 缺少受检文件/资源：' + rel);
    process.exit(2);
  }
}
const problems = judge(original);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R16 任务 5：CommandPalette hover / Onboarding 描边内距 / Jobs 12% token / PresetGuide 隐藏分页 / D15-04 死色键清理');

if (process.argv.includes('--self-test')) {
  const rep = (key, from, to) => (t) => ({ ...t, [key]: t[key].replace(from, to) });
  const mutations = [
    ['V15-02 风险确认 onHover 丢失', rep('palette', "\n              .onHover((hovered: boolean): void => { this.riskConfirmHovered = hovered; })", ''), /riskConfirmHovered|onHover/],
    ['V15-02 风险确认三处消费回退', rep('palette', '.backgroundColor(this.riskConfirmHovered && this.agreed ?', '.backgroundColor(false ?'), /riskConfirmHovered|hover 底色/],
    ['V15-04 描边回 workspace_border', rep('onboarding', "color: $r('app.color.desktop_hairline_l3') })", "color: $r('app.color.workspace_border') })"), /workspace_border|desktop_hairline_l3/],
    ['V15-04 内距回 0', rep('onboarding', ".key(key).width('100%').height(44).padding({ left: 24, right: 24 })", ".key(key).width('100%').height(44).padding(0)"), /padding 0 24/],
    ['V15-04 高度回 36', rep('onboarding', ".key(key).width('100%').height(44).padding", ".key(key).width('100%').height(36).padding"), /height\(44\)|padding 0 24/],
    ['V15-05 base token 拆档漂移', rep('baseColor', '"name": "desktop_state_error_background_armed",\n      "value": "#1FEC1313"', '"name": "desktop_state_error_background_armed",\n      "value": "#1AEC1313"'), /desktop_state_error_background_armed/],
    ['V15-05 dark token 拆档漂移', rep('darkColor', '"name": "desktop_state_error_background_armed",\n      "value": "#1FF25A5A"', '"name": "desktop_state_error_background_armed",\n      "value": "#1AF25A5A"'), /desktop_state_error_background_armed/],
    ['V15-05 Jobs 回 10% 强档', rep('jobs', "$r('app.color.desktop_state_error_background_armed')", "$r('app.color.desktop_state_error_background_strong')"), /desktop_state_error_background_armed/],
    ['F4 说明页丢 enabled', rep('guide', '.focusable(!this.showingUsage).enabled(!this.showingUsage)', '.focusable(!this.showingUsage)'), /说明页/],
    ['F4 说明页丢 no-hide-descendants', rep('guide', ".accessibilityLevel(this.showingUsage ? 'no-hide-descendants' : 'auto')", ".accessibilityLevel('auto')"), /说明页/],
    ['F4 用例页丢 enabled', rep('guide', '.focusable(this.showingUsage).enabled(this.showingUsage)', '.focusable(this.showingUsage)'), /用例页/],
    ['F4 用例页丢 no-hide-descendants', rep('guide', ".accessibilityLevel(this.showingUsage ? 'auto' : 'no-hide-descendants')", ".accessibilityLevel('auto')"), /用例页/],
    ['D15-04 color.json 残留 caption ink', rep('baseColor',
      '"name": "desktop_todo_idle",\n      "value": "#D4D4D4"\n    },',
      '"name": "desktop_todo_idle",\n      "value": "#D4D4D4"\n    },\n    {\n      "name": "desktop_code_caption_ink",\n      "value": "#ADB2B8"\n    },'), /desktop_code_caption_ink/],
    ['D15-04 surface tokens 残留 caret', rep('baseSurface', '"name": "desktop_scrollbar_thumb", "value": "#FFE5E5E5" },', '"name": "desktop_surface_caret", "value": "#FF4176E6" },\n    { "name": "desktop_scrollbar_thumb", "value": "#FFE5E5E5" },'), /desktop_surface_caret/],
    ['D15-04 schedule 残留 glyph', rep('darkSchedule', '"name": "desktop_schedule_tile",\n      "value": "#2c2c2e"', '"name": "desktop_schedule_tile",\n      "value": "#2c2c2e"\n    },\n    {\n      "name": "desktop_schedule_glyph",\n      "value": "#7aaaff"'), /desktop_schedule_glyph/],
    ['D15-04 误删兄弟令牌', rep('baseColor', '"name": "desktop_state_error_background",\n      "value": "#14EC1313"', '"name": "desktop_state_error_background_removed",\n      "value": "#14EC1313"'), /desktop_state_error_background/]
  ];
  let missed = 0;
  for (const [name, mutate, expect] of mutations) {
    const mutated = mutate({ ...original });
    const changed = Object.keys(original).some((k) => mutated[k] !== original[k]);
    if (!changed) {
      console.error('✗ 自检：变异锚点未命中（' + name + '）');
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error('✗ 自检：变异体未判红（' + name + '）');
      missed += 1;
    }
  }
  if (missed) process.exit(1);
  console.log('PASS check-account-r16 --self-test（' + mutations.length + ' 个变异体全部判红）');
}