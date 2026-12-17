// 第 20 轮任务 J 门禁：R19 视觉审计（R18-2 之外）4 文件残差修复。
// 只读源码，不修改任何文件；--self-test 将各锚点变异回旧值并确认判红。
//
// 范围（仅 4 文件）：
//   1) DesktopScheduleRecommendations.ets：WebUI TaskManagerPage.module.css:1490-1515,1575-1589
//      推荐卡 radius-lg 16、40×40 磁贴 radius-md 12、悬停加号 state-business-primary、
//      时钟图标随 when 文字取 label-tertiary。
//   2) DesktopCordisCardView.ets：WebUI CordisRunRow.module.css:84-99（运行卡头 24×24 圆钮、
//      label-tertiary）、InspectButton.module.css:4-27（定义卡展开体 2 8 / 0.5px border-l3 /
//      999 胶囊 / bg-base / 11-16 / label-secondary +「查看」）、DisclosureRow.module.css:30-49（折叠行 24、
//      无灰底胶囊）、CordisDefineRow.module.css:27-58（名称 14/24、用途 13/24、分隔点 margin 0 8）。
//   3) DesktopAddModelProvider.ets：WebUI ModelsSection.module.css:1065-1077（目录选择 h32/r12）、
//      :316-324（字段标签 12/18/500）、:157-191,402（取消钮次级 h36/r12/0.5 border-l3/padding 0 14）。
//   4) DesktopQuestionHistoryView.ets：WebUI QuestionReplyView.module.css:41-67
//      （28×28 图标钮 radius-sm 8、图标 label-tertiary）。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  schedule: 'entry/src/main/ets/desktop/DesktopScheduleRecommendations.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisCardView.ets',
  addModel: 'entry/src/main/ets/view/DesktopAddModelProvider.ets',
  question: 'entry/src/main/ets/desktop/DesktopQuestionHistoryView.ets',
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
  const need = (cond, msg) => { if (!cond) problems.push('✗ ' + msg); };

  // ── 1. DesktopScheduleRecommendations ────────────────────────────────────────
  {
    const s = t.schedule ?? '';
    const tile = slice(s, 'private Tile(item: ScheduleRecommendation)', ['build() {']) ?? s;
    need(tile.includes('.constraintSize({ minHeight: 62 }).borderRadius(Radius.L)'),
      '推荐卡：外框应为 radius-lg 16（Radius.L）');
    need(!tile.includes('.borderRadius(10)'), '推荐卡：残留旧 borderRadius(10)');
    need(tile.includes('.width(40).height(40).borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_schedule_tile\'))'),
      '推荐卡：40×40 磁贴应为 radius-md 12（Radius.M）');
    need(!tile.includes('.height(40).borderRadius(Radius.S)'), '推荐卡：磁贴残留旧 Radius.S(8)');
    need(/Image\(\$r\('app\.media\.dsh_reference_menu_plus'\)\)\.width\(18\)\.height\(18\)\.supportSvg2\(true\)\n\s*\.colorFilter\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(tile),
      '推荐卡：悬停加号应按 state-business-primary 着色');
    need(/Image\(\$r\('app\.media\.dsh_clock_outline'\)\)\.width\(14\)\.height\(14\)\.supportSvg2\(true\)\n\s*\.colorFilter\(\$r\('sys\.color\.font_tertiary'\)\)/.test(tile),
      '推荐卡：时钟图标应随 when 文字取 label-tertiary（font_tertiary）');
  }

  // ── 2. DesktopCordisCardView ─────────────────────────────────────────────────
  {
    const c = t.cordis ?? '';
    const circle = slice(c, 'private InspectCircle()', ['private InspectPill()']) ?? '';
    const pill = slice(c, 'private InspectPill()', ['private Reading()']) ?? '';
    need(circle.length > 0, 'Cordis：缺少 InspectCircle（运行卡头圆钮）');
    need(pill.length > 0, 'Cordis：缺少 InspectPill（定义卡展开体胶囊）');
    if (circle.length > 0) {
      need(circle.includes(".key('desktopCordisInspect-' + this.card?.id).width(24).height(24).padding(0).borderRadius(Radius.PILL)"),
        'Cordis 运行卡检查钮：应为 24×24 / 999 圆钮');
      need(circle.includes('.colorFilter($r(\'sys.color.font_tertiary\'))'),
        'Cordis 运行卡检查钮：图标应为 label-tertiary');
      need(circle.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
        circle.includes('.accessibilityText($r(\'app.string.desktop_cordis_card_inspect\'))') &&
        circle.includes('this.onInspect(this.card.id)'),
        'Cordis 运行卡检查钮：焦点环/读屏名/点击回退');
      need(!circle.includes('.width(28).height(28)') && !circle.includes('.borderRadius(7)'),
        'Cordis 运行卡检查钮：残留旧 28×28 / r7');
    }
    if (pill.length > 0) {
      need(pill.includes('.padding({ top: 2, bottom: 2, left: 8, right: 8 })'), 'Cordis 定义卡检查胶囊：应为 padding 2 8');
      need(pill.includes('.borderRadius(Radius.PILL)'), 'Cordis 定义卡检查胶囊：应为 999 胶囊');
      need(pill.includes('.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })'),
        'Cordis 定义卡检查胶囊：缺少 0.5px border-l3 描边');
      need(pill.includes("$r('app.color.workspace_canvas')"), 'Cordis 定义卡检查胶囊：底色应为 bg-base（workspace_canvas）');
      need(pill.includes("Text($r('app.string.desktop_cordis_card_inspect')).fontSize(Fs.MICRO).lineHeight(16)"),
        'Cordis 定义卡检查胶囊：应带「查看」文字 11/16');
      need(pill.includes('.colorFilter(this.inspectHovered ? $r(\'sys.color.font_primary\') : $r(\'sys.color.font_secondary\'))'),
        'Cordis 定义卡检查胶囊：图标应为 label-secondary（hover label-primary）');
      need(pill.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
        pill.includes('.accessibilityText($r(\'app.string.desktop_cordis_card_inspect\'))') &&
        pill.includes('this.onInspect(this.card.id)'),
        'Cordis 定义卡检查胶囊：焦点环/读屏名/点击回退');
    }
    need(c.includes('if (this.inspectAvailable) { this.InspectPill() }'), 'Cordis 定义卡应调用 InspectPill');
    need(c.includes('if (this.inspectAvailable) { this.InspectCircle() }'), 'Cordis 运行卡应调用 InspectCircle');

    const def = slice(c, 'private Definition()', ['private ActionCard()']) ?? '';
    need(def.length > 0, 'Cordis：缺少 Definition builder');
    if (def.length > 0) {
      need(def.includes("Row({ space: 8 })"), 'Cordis 定义卡折叠行：分隔点间距应为 8');
      need(def.includes(".key('desktopCordisDefinitionToggle-' + this.card?.id).width('100%').height(24)"),
        'Cordis 定义卡折叠行：行高应为 24');
      need(!def.includes('.height(33)'), 'Cordis 定义卡折叠行：残留旧 height(33)');
      need(!def.includes('.borderRadius(7)'), 'Cordis 定义卡折叠行：不得残留灰底胶囊 borderRadius(7)');
      need(def.includes('.accessibilitySelected(this.expanded)') &&
        def.includes('this.expanded = !this.expanded') &&
        def.includes('.accessibilityText($r(\'app.string.desktop_a11y_cordis_definition_toggle\'))'),
        'Cordis 定义卡折叠行：展开态/点击/读屏语义回退');
      need(def.includes('.hoverEffect(HoverEffect.None)') && !def.includes('.hoverEffect(HoverEffect.Auto)'),
        'Cordis 定义卡折叠行：应关闭系统 hover 灰底胶囊');
    }
    need(c.includes("Text(this.summary()).fontSize(isDefine ? Fs.SECONDARY : Fs.COMPACT).lineHeight(24)"),
      'Cordis 定义卡名称：应为 14/24（运行卡摘要保持 13/24）');
    need(c.includes(".fontSize(Fs.COMPACT).lineHeight(24).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })"),
      'Cordis 定义卡用途：应为 13/24');
    need(!/desktop_cordis_purpose_missing'\)\)\s*\n\s*\.fontSize\(Fs\.CAPTION\)/.test(c),
      'Cordis 定义卡用途：残留旧 12 号（Fs.CAPTION）');
    const action = slice(c, 'private ActionCard()', ['build() {']) ?? '';
    need(action.includes('Row({ space: 8 })'), 'Cordis 运行卡头：分隔点间距应为 8');
  }

  // ── 3. DesktopAddModelProvider ───────────────────────────────────────────────
  {
    const a = t.addModel ?? '';
    const picker = slice(a, 'private CatalogPicker()', ['private AddCard()']) ?? '';
    need(picker.length > 0, 'AddModelProvider：缺少 CatalogPicker builder');
    if (picker.length > 0) {
      need(picker.includes('.fontSize(Fs.CAPTION).lineHeight(18)') && picker.includes('.fontWeight(FontWeight.Medium)'),
        'AddModelProvider 字段标签：应为 12/18/500');
      need(picker.includes(".id('desktopModelProviderAddCatalogSelect').width('100%').height(32)"),
        'AddModelProvider 目录选择框：应为 h32');
      need(picker.includes('.borderRadius(Radius.M).padding({ left: 10, right: 10 })'),
        'AddModelProvider 目录选择框：应为 r12（Radius.M）');
      need(!picker.includes('.height(36)') && !picker.includes('.borderRadius(10)'),
        'AddModelProvider 目录选择框：残留旧 h36 / r10');
    }
    const cancel = slice(a, 'Button($r(\'app.string.desktop_model_add_cancel\')', ['.width(\'100%\')']) ?? '';
    need(cancel.length > 0, 'AddModelProvider：缺少取消钮');
    if (cancel.length > 0) {
      need(cancel.includes(".key('desktopModelProviderAddCancel').id('desktopModelProviderAddCancel')"),
        'AddModelProvider 取消钮：key/id 锚点回退');
      need(cancel.includes('.height(36).borderRadius(Radius.M).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)'),
        'AddModelProvider 取消钮：应为 h36 / r12 / 14 / Normal');
      need(cancel.includes('.padding({ left: 14, right: 14 })'), 'AddModelProvider 取消钮：应为 padding 0 14');
      need(cancel.includes("border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })"),
        'AddModelProvider 取消钮：缺少 0.5px border-l3 描边');
      need(cancel.includes("$r('app.color.desktop_surface_hover_solid') : Color.Transparent"),
        'AddModelProvider 取消钮：hover 实底（desktop_surface_hover_solid）回退');
      need(cancel.includes('.hoverEffect(HoverEffect.None)') && cancel.includes('.onHover((hovered: boolean): void => { this.cancelHovered = hovered; })'),
        'AddModelProvider 取消钮：自绘 hover 处理回退');
      need(cancel.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
        cancel.includes('.enabled(!this.busy())') && cancel.includes('this.onCancel();'),
        'AddModelProvider 取消钮：焦点环/禁用/点击回退');
      need(!cancel.includes('.borderRadius(10)'), 'AddModelProvider 取消钮：残留旧 borderRadius(10)');
    }
  }

  // ── 4. DesktopQuestionHistoryView ────────────────────────────────────────────
  {
    const q = t.question ?? '';
    const icon = slice(q, 'private IconButton(', ['private ReviewHeader(']) ?? '';
    need(icon.length > 0, 'QuestionHistory：缺少 IconButton builder');
    if (icon.length > 0) {
      need(icon.includes('.colorFilter($r(\'sys.color.font_tertiary\'))'), 'QuestionHistory 图标钮：图标应为 label-tertiary');
      need(icon.includes('.width(28).height(28).padding(0).borderRadius(Radius.S)'), 'QuestionHistory 图标钮：应为 28×28 / r8');
      need(!icon.includes('.borderRadius(7)'), 'QuestionHistory 图标钮：残留旧 borderRadius(7)');
      need(!icon.includes("font_secondary"), 'QuestionHistory 图标钮：残留旧 font_secondary 着色');
    }
  }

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
console.log('PASS visual-r20（Schedule 推荐卡 r16/磁贴 r12/图标语义 + Cordis 圆钮/查看胶囊/24 行 + AddModel h32-r12/次级取消钮 + QuestionHistory r8/tertiary）');

if (process.argv.includes('--self-test')) {
  const S = 'schedule';
  const C = 'cordis';
  const A = 'addModel';
  const Q = 'question';
  const mutations = [
    ['Schedule 推荐卡回 r10', S, (t) => t.replace(".constraintSize({ minHeight: 62 }).borderRadius(Radius.L)", ".constraintSize({ minHeight: 62 }).borderRadius(10)"), /推荐卡/],
    ['Schedule 磁贴回 Radius.S', S, (t) => t.replace(".width(40).height(40).borderRadius(Radius.M)", ".width(40).height(40).borderRadius(Radius.S)"), /磁贴/],
    ['Schedule 悬停加号丢着色', S, (t) => t.replace(".colorFilter($r('app.color.desktop_state_business_primary'))", ''), /悬停加号/],
    ['Schedule 时钟丢着色', S, (t) => t.replace(".colorFilter($r('sys.color.font_tertiary'))", ''), /时钟图标/],
    ['Cordis 圆钮回 28×28/r7', C, (t) => t.replace(".width(24).height(24).padding(0).borderRadius(Radius.PILL)", ".width(28).height(28).padding(0).borderRadius(7)"), /运行卡检查钮/],
    ['Cordis 查看胶囊丢描边', C, (t) => t.replace("      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })\n", ''), /检查胶囊/],
    ['Cordis 查看胶囊丢「查看」文字', C, (t) => t.replace("Text($r('app.string.desktop_cordis_card_inspect')).fontSize(Fs.MICRO).lineHeight(16) // token-exempt: WebUI InspectButton 11/16\n          .fontColor(this.inspectHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))", 'Blank()'), /查看/],
    ['Cordis 折叠行回 height(33)', C, (t) => t.replace(".width('100%').height(24)\n      // WebUI `DisclosureRow.module.css:30-49`：行高 24、无灰底胶囊，hover 不叠底色。", ".width('100%').height(33)\n      // WebUI `DisclosureRow.module.css:30-49`：行高 24、无灰底胶囊，hover 不叠底色。"), /折叠行/],
    ['Cordis 折叠行回灰底胶囊', C, (t) => t.replace(".padding({ left: 6, right: 6 }).accessibilitySelected(this.expanded)", ".padding({ left: 6, right: 6 }).borderRadius(7).accessibilitySelected(this.expanded)"), /灰底胶囊/],
    ['Cordis 折叠行回 hover Auto', C, (t) => t.replace(".onClick((): void => { if (this.expandable()) { this.expanded = !this.expanded; } }).hoverEffect(HoverEffect.None)", ".onClick((): void => { if (this.expandable()) { this.expanded = !this.expanded; } }).hoverEffect(HoverEffect.Auto)"), /hover/],
    ['Cordis 名称回 13', C, (t) => t.replace("fontSize(isDefine ? Fs.SECONDARY : Fs.COMPACT).lineHeight(24)", "fontSize(Fs.COMPACT).lineHeight(24)"), /名称/],
    ['Cordis 用途回 12', C, (t) => t.replace(".fontSize(Fs.COMPACT).lineHeight(24).maxLines(1)", ".fontSize(Fs.CAPTION).lineHeight(24).maxLines(1)"), /用途/],
    ['Cordis 分隔点回 7', C, (t) => t.replace("Row({ space: 8 })", "Row({ space: 7 })"), /间距/],
    ['AddModel 选择框回 h36', A, (t) => t.replace(".width('100%').height(32)\n        .borderRadius(Radius.M).padding({ left: 10, right: 10 })", ".width('100%').height(36)\n        .borderRadius(10).padding({ left: 10, right: 10 })"), /目录选择框/],
    ['AddModel 字段标签丢 500', A, (t) => t.replace(".fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))\n      // 值框统一挂沉浸光感材质", ".fontColor($r('sys.color.font_secondary'))\n      // 值框统一挂沉浸光感材质"), /字段标签/],
    ['AddModel 取消钮回 r10', A, (t) => t.replace(".height(36).borderRadius(Radius.M).fontSize(Fs.SECONDARY)", ".height(36).borderRadius(10).fontSize(Fs.SECONDARY)"), /取消钮/],
    ['AddModel 取消钮丢描边', A, (t) => t.replace("            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })\n", ''), /取消钮/],
    ['Question 图标钮回 r7', Q, (t) => t.replace(".width(28).height(28).padding(0).borderRadius(Radius.S)", ".width(28).height(28).padding(0).borderRadius(7)"), /图标钮/],
    ['Question 图标回 font_secondary', Q, (t) => t.replace(".colorFilter($r('sys.color.font_tertiary'))", ".colorFilter($r('sys.color.font_secondary'))"), /图标钮/],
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