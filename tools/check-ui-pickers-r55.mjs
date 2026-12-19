#!/usr/bin/env node
/**
 * R55-4 门禁（R54-3B-08/09/13/14）：模型选择器 / 审批拒绝钮 / 工作区选择器 / 团队错误行对齐 WebUI。
 *
 * 受检文件（仅这 3 个）：
 *   model    entry/src/main/ets/desktop/DesktopModelPicker.ets
 *   approval entry/src/main/ets/desktop/DesktopApprovalCard.ets
 *   picker   entry/src/main/ets/desktop/DesktopWorkspacePicker.ets
 *
 * 标签：
 *   [B-08] ModelPicker DrillRow：值字色 font_tertiary（ModelSelect.module.css .cellValue），
 *          箭头 14→12 + colorFilter desktop_surface_label_tertiary（.cellChevron）；
 *          行高 34 / pad 0 8 / r12 / gap6 保留。
 *   [B-09] ApprovalCard 拒绝钮非 hover 描边由 workspace_border 换 desktop_hairline_l3
 *          （Button.module.css .outline → border-l3）；红 hover / 36 / r12 保留。
 *   [B-13] WorkspacePicker WorkspaceRow：标题 + 后缀收进内层 Row(space 4)
 *          （WorkspacePicker.module.css .disambiguated gap 4）；maxWidth / 点击 / 勾选保留。
 *   [B-14] ModelPicker TeamPane teamProblem：Row(space 6) + pad 6 7 + Radius.M +
 *          margin bottom 3 + lineHeight 16 + desktop_surface_hover_danger 底
 *          （ModelSelect.module.css .error，interactive-bg-hover-danger）。
 *   [REGRESS] 焦点 / a11y / hover / 键盘 / 回调 / 业务分支与尺寸不回退。
 *
 * 用法：
 *   node tools/check-ui-pickers-r55.mjs
 *   node tools/check-ui-pickers-r55.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  model: 'entry/src/main/ets/desktop/DesktopModelPicker.ets',
  approval: 'entry/src/main/ets/desktop/DesktopApprovalCard.ets',
  picker: 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

const DRILL_START = 'private DrillRow(id: string, label: ResourceStr, value: ResourceStr) {';
const TEAM_START = 'private TeamPane() {';
const REJECT_START = "Button($r('app.string.desktop_approval_reject'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })";
const ALLOW_START = 'Button(this.applicationAllowLabel || $r(\'app.string.desktop_approval_allow\'), {';
const ROW_START = 'private WorkspaceRow(entry: DesktopWorkspacePickerEntry, menu: number) {';

export function judge(data) {
  const model = String(data?.model ?? '');
  const approval = String(data?.approval ?? '');
  const picker = String(data?.picker ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── B-08：ModelPicker DrillRow 值色 / 箭头尺寸 + token 着色 ────────────────────────────────
  const drill = sliceBetween(model, DRILL_START, ['\n  @Builder']);
  need('B-08', drill.length > 0, '找不到 DrillRow Builder');
  need('B-08', drill.includes(
    "Text(value).fontSize(Fs.COMPACT).layoutWeight(1).maxLines(1).textAlign(TextAlign.End)\n" +
    "          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_tertiary'))"),
    'DrillRow 值字色不是 sys.color.font_tertiary（.cellValue label-tertiary）');
  need('B-08', !drill.includes("fontColor($r('sys.color.font_secondary'))"),
    'DrillRow 仍残留旧值字色 font_secondary');
  need('B-08', drill.includes(
    "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')"),
    'DrillRow 箭头未改为 12×12 + colorFilter(desktop_surface_label_tertiary)');
  need('B-08', !drill.includes('width(14).height(14)'), 'DrillRow 仍残留 14×14 箭头');
  need('REGRESS', drill.includes('Row({ space: 6 }) {') &&
    drill.includes('Text(label).fontSize(Fs.COMPACT).lineHeight(20).fontColor($r(\'sys.color.font_primary\'))') &&
    drill.includes(".key(this.pickerKey(id + '-entry')).width('100%').height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)") &&
    drill.includes(".focusable(true).defaultFocus(id === 'models').enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())") &&
    drill.includes(".onClick((): void => { this.drill(id); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)"),
    'DrillRow 行高 34 / pad 0 8 / r12 / gap6 / 焦点 / drill 回调回退');

  // ── B-09：ApprovalCard 拒绝钮描边 desktop_hairline_l3 ──────────────────────────────────────
  const reject = sliceBetween(approval, REJECT_START, [ALLOW_START]);
  need('B-09', reject.length > 0, '找不到审批拒绝钮 Button');
  need('B-09', reject.includes(
    ".border({ width: 0.5, radius: 12, color: this.rejectHoverActive() ? Color.Transparent : $r('app.color.desktop_hairline_l3') })"),
    '拒绝钮非 hover 描边不是 desktop_hairline_l3');
  need('B-09', !reject.includes('workspace_border'), '拒绝钮仍引用旧 workspace_border');
  need('REGRESS', reject.includes(".key(this.application === undefined ? 'desktopApprovalReject' : 'desktopCuaApprovalReject')") &&
    reject.includes(".height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).borderRadius(Radius.M).constraintSize({ maxWidth: '100%' })") &&
    reject.includes(".fontColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_ink') : $r('sys.color.font_primary'))") &&
    reject.includes(".backgroundColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_background') : Color.Transparent)") &&
    reject.includes(".enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)") &&
    reject.includes('.hoverEffect(HoverEffect.None)') &&
    reject.includes("this.hoverTransition((): void => { this.rejectHovered = hovered; });") &&
    reject.includes("this.handleApprovalKey(event, 'reject')") &&
    reject.includes("this.handleApprovalClick(event, 'reject')"),
    '拒绝钮红 hover / 36 / r12 / 焦点 / 键盘 / 点击行为回退');
  need('REGRESS', approval.includes(
    ".border({ width: this.allowPrimary() ? 0 : 0.5, radius: 12, color: $r('app.color.desktop_approval_outline_border') })") &&
    approval.includes(".backgroundColor($r('app.color.desktop_surface_layer2'))") &&
    approval.includes('OUTER_DEFAULT_MD') &&
    !approval.includes('HoverEffect.Auto'),
    '审批卡允许钮 outline / 卡壳 / 阴影 / hover 策略回退');

  // ── B-13：WorkspacePicker 重名行标题 + 后缀内层 Row(space 4) ────────────────────────────────
  const row = sliceBetween(picker, ROW_START, ['\n  @Builder']);
  need('B-13', row.length > 0, '找不到 WorkspaceRow Builder');
  need('B-13', row.includes('Row({ space: 6 }) {') && row.includes('Row({ space: 4 }) {'),
    'WorkspaceRow 缺少内层 Row({ space: 4 })（.disambiguated gap 4）');
  const innerAt = row.indexOf('Row({ space: 4 }) {');
  const innerEnd = row.indexOf('}.layoutWeight(1).alignItems(VerticalAlign.Center)', innerAt);
  const inner = innerAt >= 0 && innerEnd > innerAt ? row.slice(innerAt, innerEnd) : '';
  need('B-13', inner.length > 0 &&
    inner.includes('Text(entry.row.title).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)') &&
    inner.includes("if (entry.suffix) {") &&
    inner.includes('Text(entry.suffix).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })') &&
    inner.includes(".fontColor($r('app.color.desktop_surface_label_secondary')).constraintSize({ maxWidth: '75%' })"),
    'WorkspaceRow 标题 + 后缀未收进内层 Row(space 4) 或 maxWidth 75% 丢失');
  need('B-13', innerAt >= 0 && row.indexOf('Text(entry.row.title)') > innerAt &&
    row.indexOf('Image($r(\'app.media.dsh_dock_check\'))') > innerEnd,
    'WorkspaceRow 勾选图标/标题顺序异常（勾应在外层 Row 内、内层标题组之后）');
  need('REGRESS', row.includes(".key('desktopWorkspacePickerRow-' + entry.row.id).id('desktopWorkspacePickerRow-' + entry.row.id)") &&
    row.includes(".width('100%').height(ROW_HEIGHT).borderRadius(Radius.M)") &&
    row.includes(".padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)") &&
    row.includes(".accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)") &&
    row.includes(".onClick((): void => { this.choose(entry.row.id, entry, menu); })") &&
    row.includes(".onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered, menu); })") &&
    row.includes('.hoverEffect(HoverEffect.None)'),
    'WorkspaceRow 点击 / 勾选 / hover / 焦点 / a11y 回退');

  // ── B-14：ModelPicker teamProblem 错误行胶囊 ───────────────────────────────────────────────
  const team = sliceBetween(model, TEAM_START, ['\n  @Builder']);
  const teamError = sliceBetween(model, 'private TeamProblemRow() {', ['\n  }\n}']);
  need('B-14', team.length > 0 && team.includes('if (this.teamProblem) { this.TeamProblemRow() }'),
    'TeamPane teamProblem 未渲染 TeamProblemRow');
  need('B-14', teamError.length > 0 &&
    teamError.includes('Row({ space: 6 }) {') &&
    teamError.includes('Text(this.teamProblem).fontSize(Fs.MICRO).lineHeight(16).layoutWeight(1).fontColor($r(\'app.color.desktop_state_error_primary\'))') &&
    teamError.includes(".width('100%').alignItems(VerticalAlign.Top).padding({ left: 7, right: 7, top: 6, bottom: 6 })") &&
    teamError.includes(".borderRadius(Radius.M).margin({ bottom: 3 }).backgroundColor($r('app.color.desktop_surface_hover_danger'))"),
    'teamProblem 错误行不是 Row(space6)+pad6/7+Radius.M+margin bottom3+lineHeight16+hover-danger 底');
  need('B-14', !model.includes('Text(this.teamProblem).fontSize(Fs.CAPTION).padding(6)'),
    'teamProblem 仍为旧裸红字写法');
  need('REGRESS', team.includes("this.PaneTitle($r('app.string.desktop_model_team'))") &&
    team.includes('Toggle({ type: ToggleType.Switch, isOn: this.teamEnabled }).systemMaterial(controlMaterial())') &&
    team.includes('.enabled(this.teamReady && !this.busy && !this.teamSaving)') &&
    team.includes('.focusOnTouch(false).focusBox(desktopFocusBox())') &&
    team.includes('if (!enabled && this.teamUsed) { this.close(); }') &&
    team.includes('this.onTeamMode(enabled);') &&
    team.includes("Text($r('app.string.desktop_model_team_hint'))"),
    'TeamPane 开关 / 禁用 / 焦点 / 回调 / 提示回退');
  need('REGRESS', model.includes("@Prop @Watch('syncAnnouncement') teamProblem: ResourceStr = '';") &&
    model.includes("this.pane === 'team' && this.teamProblem !== ''") &&
    model.includes('.bindPopup(this.opened, { builder: this.Popup(), placement: this.placement, focusable: true, mask: false,') &&
    model.includes('systemMaterial: desktopMenuOptions(this.placement).systemMaterial') &&
    model.includes('focusBox(desktopFocusBox())'),
    'ModelPicker 团队失败播报 / 弹层材质 / 焦点环回退');

  // ── 全局回归：三文件 hover 策略 / 键盘可达性 ───────────────────────────────────────────────
  need('REGRESS', picker.includes("if (this.snapshot.ready) {\n          Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))") &&
    picker.includes(".margin({ top: 3, bottom: 3, left: 8, right: 8 })"),
    'WorkspacePicker 添加行分隔线不是 0.5 desktop_hairline_l2（Menu .separator）');
  need('REGRESS', !model.includes('workspace_border') && !picker.includes('workspace_border') &&
    !picker.includes('HoverEffect.Auto'),
    'ModelPicker / WorkspacePicker 残留旧描边或 hover 策略漂移');
  need('REGRESS', model.includes("import { desktopFocusBox } from './DesktopFocus';") &&
    picker.includes("import { desktopFocusBox } from './DesktopFocus';") &&
    approval.includes("import { desktopFocusBox } from './DesktopFocus';"),
    'desktopFocusBox 导入回退');

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'B-08 DrillRow 值色回退 font_secondary',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_tertiary'))",
        ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_secondary'))", 'drill value color') }),
    },
    {
      name: 'B-08 DrillRow 箭头回退 14',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)",
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)", 'drill chevron size') }),
    },
    {
      name: 'B-08 DrillRow 箭头丢 colorFilter',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')",
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).accessibilityLevel('no')", 'drill chevron filter') }),
    },
    {
      name: 'REGRESS DrillRow 行高被改 36',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".key(this.pickerKey(id + '-entry')).width('100%').height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)",
        ".key(this.pickerKey(id + '-entry')).width('100%').height(36).padding({ left: 8, right: 8 }).borderRadius(Radius.M)", 'drill height') }),
    },
    {
      name: 'B-09 拒绝钮描边回退 workspace_border',
      expect: /\[B-09\]/,
      mutate: (d) => ({ approval: replaceOnce(d.approval,
        "$r('app.color.desktop_hairline_l3') })",
        "$r('app.color.workspace_border') })", 'reject border') }),
    },
    {
      name: 'REGRESS 拒绝钮丢红 hover 底',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ approval: replaceOnce(d.approval,
        ".backgroundColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_background') : Color.Transparent)",
        ".backgroundColor(Color.Transparent)", 'reject hover bg') }),
    },
    {
      name: 'B-13 重名行内层 gap 回退 6',
      expect: /\[B-13\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker, 'Row({ space: 4 }) {', 'Row({ space: 6 }) {', 'row inner gap') }),
    },
    {
      name: 'B-13 后缀 maxWidth 丢失',
      expect: /\[B-13\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker, ".constraintSize({ maxWidth: '75%' })", '', 'row suffix maxWidth') }),
    },
    {
      name: 'REGRESS WorkspaceRow a11y 描述被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        '.accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)',
        '.accessibilitySelected(entry.row.id === this.snapshot.selectedId)', 'row a11y') }),
    },
    {
      name: 'B-14 错误行底回退透明',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".backgroundColor($r('app.color.desktop_surface_hover_danger'))",
        ".backgroundColor(Color.Transparent)", 'team error bg') }),
    },
    {
      name: 'B-14 错误行下距丢失',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, '.margin({ bottom: 3 })', '', 'team error margin') }),
    },
    {
      name: 'B-14 错误行字级回退 CAPTION',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Text(this.teamProblem).fontSize(Fs.MICRO).lineHeight(16).layoutWeight(1).fontColor($r('app.color.desktop_state_error_primary'))",
        "Text(this.teamProblem).fontSize(Fs.CAPTION).lineHeight(16).layoutWeight(1).fontColor($r('app.color.desktop_state_error_primary'))", 'team error font') }),
    },
    {
      name: 'B-14 TeamPane 未渲染 TeamProblemRow',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, 'if (this.teamProblem) { this.TeamProblemRow() }', '', 'team error render') }),
    },
    {
      name: 'REGRESS TeamPane onTeamMode 回调被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, 'this.onTeamMode(enabled);', '', 'team callback') }),
    },
    {
      name: 'REGRESS WorkspacePicker 分隔线回退 workspace_border',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        "Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))",
        "Divider().color($r('app.color.workspace_border'))", 'picker divider') }),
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
    console.error(`FAIL R55-4 UI P 选择器/审批（B-08/09/13/14）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R55-4 UI P：DrillRow 值/箭头 token + 拒绝钮 l3 描边 + 重名行 gap4 + 团队错误胶囊对齐 + 旧回归保留');
}