// 第 19 轮任务 2 门禁：Cordis 文字型动作胶囊 + Schedule「新建」split 右箭头菜单行为/无障碍。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// WebUI 真源：
//   1) CordisPanel.module.css:290-310 `.transitionActions button` = padding 2 8、
//      0.5px solid border-l3、999px 胶囊、透明底、label-secondary、11/18、hover interactive-bg-hover、
//      disabled opacity .4；:320-339 `.actionButton` 保持 R17 的 28×28 / padding 0 / 999 圆钮。
//      （CordisPanel.tsx:465-489：文字钮仅 retry / rollback。）
//   2) TaskManagerPage.tsx:289-305 `.createGroup`：右箭头锚点 aria-label + aria-haspopup=menu +
//      aria-expanded={createMenuOpen} + onClick={toggleCreateMenu}；菜单选项仍可点击/键盘选择。
//      R17 的 32×32 / 圆角 0,0,12,12 / 0.5px 30% 分隔线 / 主钮直接新建 / 左右独立焦点与材质不得回退。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  cordis: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // 1. Cordis Action：图标钮（R17 保留） + 文字胶囊（R19 对齐 .transitionActions button）
  const cordis = t.cordis ?? '';
  const action = slice(cordis, 'private Action(label: Resource', ['private Plugin(row: DesktopCordisRow) {']);
  need(action !== undefined, '✗ Cordis：找不到 Action builder');
  if (action !== undefined) {
    const iconStart = action.indexOf('if (icon !== undefined) {');
    const elseAt = action.indexOf('} else {', iconStart);
    const iconBranch = iconStart >= 0 && elseAt > iconStart ? action.slice(iconStart, elseAt) : '';
    const textBranch = elseAt >= 0 ? action.slice(elseAt) : '';

    need(iconBranch.length > 0, '✗ Cordis：找不到图标型动作分支');
    need(textBranch.length > 0, '✗ Cordis：找不到文字型动作分支');
    need(cordis.includes('@State private hoveredAction: string = \'\';'), '✗ Cordis：缺少文字动作 hover 状态 hoveredAction');

    if (iconBranch.length > 0) {
      need(iconBranch.includes('.key(key).width(28).height(28).padding(0).borderRadius(Radius.PILL)'),
        '✗ Cordis 图标钮：应为 28×28 / padding 0 / 999 圆钮');
      need(iconBranch.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))'),
        '✗ Cordis 图标钮：colorFilter(label-tertiary) 回退');
      need(iconBranch.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') && iconBranch.includes('.accessibilityText(label)'),
        '✗ Cordis 图标钮：焦点环/读屏名回退');
      need(iconBranch.includes('.enabled(!disabled).onClick(action)'), '✗ Cordis 图标钮：disabled/点击行为回退');
      need(!iconBranch.includes('.fillColor(') && !iconBranch.includes('.height(30)'),
        '✗ Cordis 图标钮：残留 fillColor 或旧 h30');
    }

    if (textBranch.length > 0) {
      need(textBranch.includes('Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r(\'sys.color.font_secondary\'))'),
        '✗ Cordis 文字钮：应为 label-secondary 11/18（Fs.MICRO + lineHeight 18 + font_secondary）');
      need(!/Text\(label\)[\s\S]{0,80}?Fs\.CAPTION/.test(textBranch) &&
        !/Text\(label\)[\s\S]{0,80}?font_primary/.test(textBranch),
        '✗ Cordis 文字钮：残留旧 12/400 或 font_primary 字色');
      need(textBranch.includes('.padding({ top: 2, bottom: 2, left: 8, right: 8 }).borderRadius(Radius.PILL)'),
        '✗ Cordis 文字钮：应为 padding 2 8 / 999 胶囊');
      need(!textBranch.includes('.height(28)') && !textBranch.includes('.height(30)'),
        '✗ Cordis 文字钮：不得残留固定 h28/h30（WebUI 由 2 8 + 18 行高撑开）');
      need(textBranch.includes('.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })'),
        '✗ Cordis 文字钮：缺少 WebUI 0.5px border-l3 描边');
      need(textBranch.includes("$r('app.color.desktop_surface_hover') : Color.Transparent"),
        '✗ Cordis 文字钮：hover interactive-bg-hover（desktop_surface_hover）底回退');
      need(textBranch.includes('.hoverEffect(HoverEffect.None)') && textBranch.includes('.onHover((hovered: boolean): void => {'),
        '✗ Cordis 文字钮：自绘 hover 处理回退');
      need(textBranch.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
        textBranch.includes('.accessibilityText(label)') && textBranch.includes('.accessibilityDescription('),
        '✗ Cordis 文字钮：焦点环/读屏名/说明回退');
      need(textBranch.includes('.enabled(!disabled).opacity(disabled ? 0.4 : 1).onClick(action)'),
        '✗ Cordis 文字钮：disabled opacity .4 / 点击行为回退');
      need(!textBranch.includes('.hoverEffect(HoverEffect.Auto)'), '✗ Cordis 文字钮：残留旧 HoverEffect.Auto');
    }
  }

  // 2. Schedule 新建 split 右箭头：真实 toggle + aria-expanded + 键盘打开
  const schedule = t.schedule ?? '';
  need(schedule.includes("import { KeyCode } from '@kit.InputKit';"),
    '✗ Schedule：缺少 KeyCode 导入（键盘展开菜单）');
  const create = slice(schedule, 'private CreateButtons()', ['private CreationMenu() {']);
  need(create !== undefined, '✗ Schedule：找不到 CreateButtons builder');
  if (create !== undefined) {
    need(create.includes('.accessibilitySelected(this.createMenuOpen)'),
      '✗ Schedule 右箭头：缺少展开状态 accessibilitySelected(this.createMenuOpen)');
    need(create.includes('.onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })'),
      '✗ Schedule 右箭头：onClick 应为 toggle（createMenuOpen = !createMenuOpen）');
    need(!/\.onClick\(\(\): void => \{ this\.createMenuOpen = true; \}\)/.test(create),
      '✗ Schedule 右箭头：残留旧 onClick 恒置 true');
    need(create.includes('.bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())'),
      '✗ Schedule 右箭头：bindMenu 受控菜单锚点回退');
    need(create.includes('if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN)') &&
      create.includes('this.createMenuOpen = true;\n            return true;'),
      '✗ Schedule 右箭头：缺少键盘 DPAD_DOWN 打开菜单');
    need(create.includes('.onKeyEvent((event: KeyEvent): boolean => {'), '✗ Schedule 右箭头：缺少 onKeyEvent 键盘处理');
    // R17 几何/材质/焦点/主按钮行为不得回退
    need(create.includes(".key('desktopScheduleNewMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })"),
      '✗ Schedule 右箭头：R17 32×32 / 0,0,12,12 几何回退');
    need(create.includes("Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')"),
      '✗ Schedule：split 0.5px 30% 分隔线回退');
    need(create.includes('.systemMaterial(this.createMoreMaterial)') && create.includes('.systemMaterial(this.createMaterial)'),
      '✗ Schedule：左右独立沉浸材质回退');
    need(create.includes(".accessibilityText($r('app.string.desktop_schedule_creation_create_method'))"),
      '✗ Schedule 右箭头：读屏名称回退');
    need(create.includes(".onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); })"),
      '✗ Schedule：主按钮直接新建回退');
    need(!create.includes('createButtonWidth') && !create.includes('onAreaChange'),
      '✗ Schedule：不得回退整颗命中区宽度分流');
    need(create.split('.focusBox(desktopFocusBox()).focusOnTouch(false)').length - 1 >= 2,
      '✗ Schedule：左右两段焦点环回退');
  }
  need(schedule.includes('options.onDisappear = (): void => { this.createMenuOpen = false; };'),
    '✗ Schedule：菜单 onDisappear 复位回退');
  need(schedule.includes('this.createMenuOpen = false;\n        this.creationActions()[index]?.action();'),
    '✗ Schedule：菜单项选择后关闭菜单回退');

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

const sources = load();
const problems = judge(sources);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`判红 ${problems.length} 条。`);
  process.exit(1);
}
console.log('PASS cordis-schedule-r19（Cordis 文字动作胶囊 0.5px/l3/secondary/11-18 + Schedule 新建右箭头 toggle/aria/键盘）');

if (process.argv.includes('--self-test')) {
  const C = 'cordis';
  const S = 'schedule';
  const mutations = [
    ['Cordis 文字钮回 Fs.CAPTION', C, (t) => t.replace("Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary'))", "Text(label).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary'))"), /Cordis 文字钮/],
    ['Cordis 文字钮丢 18 行高', C, (t) => t.replace("Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary'))", "Text(label).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))"), /Cordis 文字钮/],
    ['Cordis 文字钮回 label-primary', C, (t) => t.replace("Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary'))", "Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_primary'))"), /Cordis 文字钮/],
    ['Cordis 文字钮丢 0.5px border-l3', C, (t) => t.replace("        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })\n", ''), /Cordis 文字钮/],
    ['Cordis 文字钮丢 hover 底', C, (t) => t.replace("$r('app.color.desktop_surface_hover') : Color.Transparent", "Color.Transparent : Color.Transparent"), /Cordis 文字钮/],
    ['Cordis 文字钮回高度 28', C, (t) => t.replace(".key(key).fontSize(Fs.MICRO).padding(", ".key(key).fontSize(Fs.MICRO).height(28).padding("), /Cordis 文字钮/],
    ['Cordis 文字钮丢 disabled opacity', C, (t) => t.replace(".enabled(!disabled).opacity(disabled ? 0.4 : 1).onClick(action)", ".enabled(!disabled).onClick(action)"), /Cordis 文字钮/],
    ['Cordis 文字钮回 HoverEffect.Auto', C, (t) => t.replace("        .hoverEffect(HoverEffect.None)\n        .onHover((hovered: boolean): void => {\n          if (hovered && !disabled) { this.hoveredAction = key; }\n          else if (this.hoveredAction === key) { this.hoveredAction = ''; }\n        })", "        .hoverEffect(HoverEffect.Auto)\n        .onHover((hovered: boolean): void => {\n          if (hovered && !disabled) { this.hoveredAction = key; }\n          else if (this.hoveredAction === key) { this.hoveredAction = ''; }\n        })"), /Cordis 文字钮/],
    ['Cordis 图标钮回 h30', C, (t) => t.replace(".key(key).width(28).height(28).padding(0).borderRadius(Radius.PILL)", ".key(key).height(30).padding({ left: 8, right: 8 }).borderRadius(Radius.PILL)"), /Cordis 图标钮/],
    ['Cordis 图标钮填色回退', C, (t) => t.replace(".colorFilter($r('app.color.desktop_surface_label_tertiary'))", ".fillColor($r('app.color.desktop_surface_label_tertiary'))"), /Cordis 图标钮/],
    ['Schedule 右箭头回旧 onClick 恒 true', S, (t) => t.replace(".onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })", ".onClick((): void => { this.createMenuOpen = true; })"), /toggle|恒置 true/],
    ['Schedule 右箭头丢 accessibilitySelected', S, (t) => t.replace("        .accessibilitySelected(this.createMenuOpen)\n", ''), /展开状态|accessibilitySelected/],
    ['Schedule 右箭头丢键盘 DPAD_DOWN', S, (t) => t.replace("event.keyCode === KeyCode.KEYCODE_DPAD_DOWN", "event.keyCode === KeyCode.KEYCODE_UNKNOWN"), /键盘|DPAD_DOWN/],
    ['Schedule 右箭头丢 onKeyEvent', S, (t) => t.replace("        .onKeyEvent((event: KeyEvent): boolean => {\n          if (event.type !== KeyType.Down) { return false; }\n          if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {\n            this.createMenuOpen = true;\n            return true;\n          }\n          return false;\n        })\n", ''), /onKeyEvent|键盘/],
    ['Schedule 丢 KeyCode 导入', S, (t) => t.replace("import { KeyCode } from '@kit.InputKit';\n", ''), /KeyCode/],
    ['Schedule 右箭头丢 bindMenu', S, (t) => t.replace("        .bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())\n", ''), /bindMenu/],
    ['Schedule 右箭头回单个焦点环不足', S, (t) => t.replace("        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .accessibilityText($r('app.string.desktop_schedule_creation_create_method'))", "        .accessibilityText($r('app.string.desktop_schedule_creation_create_method'))"), /焦点环|右箭头/],
    ['Schedule 主钮丢直接新建', S, (t) => t.replace(".onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); })", ".onClick((): void => { this.createMenuOpen = true; })"), /主按钮直接新建/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    const orig = sources[key];
    const changed = mutate(orig);
    if (changed === orig) { console.error(`✗ 自检：变异锚点未命中（${name}）`); missed += 1; continue; }
    const hit = judge({ ...sources, [key]: changed }).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}