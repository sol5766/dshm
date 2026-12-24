#!/usr/bin/env node
// 交付物网格 / ChangedFiles 摘要卡 / 图标底板描边 像素契约门禁（2026-12-16 任务 O）。
// 真源：随包 WebUI 0.3.0-rc.2+dshm.40 的
//   dsh-client-ui-deliverables/src/client/Deliverables.module.css:2,7-8,9-11,15,18-25,32
//   dsh-client-ui-deliverables/src/client/ChangedFiles.module.css:2,4,9,13,32-37,41-46
// 原生实现：entry/src/main/ets/desktop/DesktopArtifactsPane.ets
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = 'entry/src/main/ets/desktop/DesktopArtifactsPane.ets';

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function judge(text) {
  const problems = [];
  const changes = sliceBetween(text, 'private Changes(summary: DesktopChangeSummary)', 'private deliveryCaptionOrType(');
  const delivered = sliceBetween(text, 'private Delivered(file: DesktopDeliveredFile)', 'build() {');
  const build = sliceBetween(text, 'build() {', '\n  }\n}');
  const reload = sliceBetween(text, 'private async reload()', 'private syncDeliveredLayout(');
  const widthFn = sliceBetween(text, 'private updatePaneWidth(', 'private toggleDeliveredExpanded(');

  // ---- 交付物容器查询：>620px 两列 gap 10，单文件或 ≤620px 单列（Deliverables.module.css:7-8,32）----
  if (!/\.onAreaChange\(\(_old: Area, area: Area\): void => \{ this\.updatePaneWidth\(Number\(area\.width\)\); \}\)/.test(build)) {
    problems.push('✗ 根容器未记录宽度（missing onAreaChange → updatePaneWidth，Deliverables.module.css:2 container-type）');
  }
  if (!/this\.paneWidth > 620 && all\.length > 1/.test(text)) {
    problems.push('✗ 两列判定未按 >620px 且多文件（Deliverables.module.css:7-8,32）');
  }
  if (!/Row\(\{ space: 10 \}\)/.test(build) || !/ForEach\(this\.deliveredRows/.test(build)) {
    problems.push('✗ 交付物网格未按缓存行数据渲染（两列 gap 10，Deliverables.module.css:7）');
  }
  if (!/this\.deliveredTwoColumn && row\.length < 2/.test(build) || !/Blank\(\)\.layoutWeight\(1\)/.test(build)) {
    problems.push('✗ 两列奇数尾行未保留半宽占位（minmax(0,1fr) 网格语义，Deliverables.module.css:7）');
  }
  if (!/private syncDeliveredLayout\(\): void \{/.test(text) || !/this\.syncDeliveredLayout\(\);/.test(reload)) {
    problems.push('✗ 交付行未在 reload 时缓存派生（避免 build 重复切片）');
  }
  if (!/if \(after !== before\) \{ this\.syncDeliveredLayout\(\); \}/.test(widthFn)) {
    problems.push('✗ onAreaChange 未按列模式切换才重算（性能等价约束）');
  }
  if (/artifacts\?\.files\.slice\(0, COLLAPSED_FILES\)/.test(build)) {
    problems.push('✗ build 仍在每次重算交付文件切片（性能回退）');
  }

  // ---- 外层间距：根 gap 16、margin-top 4（Deliverables.module.css:2）----
  if (!/Column\(\{ space: 16 \}\)/.test(build)) {
    problems.push('✗ 外层根容器间距不是 16（Deliverables.module.css:2 gap:16）');
  }
  if (!/\.margin\(\{ top: 4 \}\)/.test(build)) {
    problems.push('✗ 根容器缺少 margin-top 4（Deliverables.module.css:2）');
  }
  if (!/Column\(\{ space: 10 \}\)\s*\{\s*ForEach\(this\.deliveredRows/.test(build)) {
    problems.push('✗ 交付网格行/列间距不是 10（Deliverables.module.css:7 gap:10）');
  }

  // ---- ChangedFiles 卡壳（ChangedFiles.module.css:2）----
  if (!/\.width\('100%'\)\.borderRadius\(Radius\.L\)\.clip\(true\)/.test(changes)) {
    problems.push('✗ 变更卡未取 r16 + overflow hidden 裁切（ChangedFiles.module.css:2）');
  }
  if (!/private changesCardStroke\(summary: DesktopChangeSummary\): ResourceColor \{\s*return summary\.total === 1 \? \$r\('app\.color\.desktop_hairline_l1'\) : \$r\('app\.color\.desktop_hairline_l2'\);/.test(text)) {
    problems.push('✗ 单文件变更卡外框未取 border-l1 / 多文件仍 border-l2（ChangedFiles.module.css:2-3）');
  }
  if (!/\.border\(\{ width: 0\.5, color: this\.changesCardStroke\(summary\) \}\)/.test(changes)) {
    problems.push('✗ 变更卡外框未按单/多文件选择 border-l1/l2（ChangedFiles.module.css:2-3）');
  }
  if (!/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/.test(changes)) {
    problems.push('✗ 变更卡底色不是 bg-layer-1（ChangedFiles.module.css:2）');
  }
  if (/\.padding\(4\)/.test(changes) || /workspace_panel/.test(changes)) {
    problems.push('✗ 变更卡仍是 padding 4 + workspace_panel 旧面板（ChangedFiles.module.css:2）');
  }

  // ---- ChangedFiles 头部：60 高 / padding 8 10 / card-fill + hover（ChangedFiles.module.css:4,9）----
  if (!/\.width\('100%'\)\.height\(60\)\.padding\(\{ left: 10, right: 10, top: 8, bottom: 8 \}\)/.test(changes)) {
    problems.push('✗ 变更头未取 height 60 + padding 8 10（ChangedFiles.module.css:4）');
  }
  if (!/\.backgroundColor\(this\.hoverChangeHeader \? \$r\('app\.color\.desktop_card_fill_hover'\) : \$r\('app\.color\.desktop_card_fill'\)\)/.test(changes)) {
    problems.push('✗ 变更头未取 card-fill / hover card-fill-hover（ChangedFiles.module.css:4,9）');
  }
  if (!/\.onHover\(\(isHover: boolean\): void => \{ this\.hoverChangeHeader = isHover; \}\)/.test(changes) ||
    !/\.hoverEffect\(HoverEffect\.None\)\s*\.onHover\(\(isHover: boolean\): void => \{ this\.hoverChangeHeader = isHover; \}\)/.test(changes)) {
    problems.push('✗ 变更头 hover 态未关闭系统高亮并自绘（hover-policy；ChangedFiles.module.css:9）');
  }

  // ---- 列表顶线 / 行墨色与 hover / 展开钮（ChangedFiles.module.css:32-37,41-46）----
  if (!/\.border\(\{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/.test(changes)) {
    problems.push('✗ 变更文件列表缺少 0.5px 顶部分隔线 border-l2（ChangedFiles.module.css:32）');
  }
  if (!/Text\(file\.display\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(CHANGE_ROW_LINE\)\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/.test(changes)) {
    problems.push('✗ 变更行路径未取 12/18 label-tertiary（ChangedFiles.module.css:33,41）');
  }
  if (!/\.backgroundColor\(this\.hoverChangeRow === file\.path \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(changes)) {
    problems.push('✗ 变更行 hover/focus 未取 interactive-bg-hover（ChangedFiles.module.css:34,37）');
  }
  if (!/\.padding\(\{ left: 14, right: 18, top: 10, bottom: 10 \}\)/.test(changes) ||
    !/\.backgroundColor\(this\.hoverChangesToggle \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(changes)) {
    problems.push('✗ 变更展开钮未取 padding 10 18 10 14 + hover wash（ChangedFiles.module.css:43-46）');
  }
  if (!/Text\(this\.expandedChanges \? \$r\('app\.string\.desktop_artifacts_collapse'\) :\s*\$r\('app\.string\.desktop_artifacts_all_files', summary\.files\.length\)\)\s*\.fontSize\(Fs\.CAPTION\)\.lineHeight\(CHANGE_ROW_LINE\)\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/.test(changes)) {
    problems.push('✗ 变更展开钮文字不是 12/18 tertiary（ChangedFiles.module.css:43）');
  }
  if (!/const CHANGE_ROW_LINE: number = 18;/.test(text)) {
    problems.push('✗ 变更行高 18 未集中命名（design-tokens 棘轮）');
  }
  // ---- 变更展开钮无障碍：aria-expanded 等价展开态（ChangedFiles.tsx:98-104）----
  const changeToggle = sliceBetween(changes, "this.hoverChangesToggle ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'this.expandedChanges = !this.expandedChanges;');
  if (!/\.accessibilitySelected\(this\.expandedChanges\)/.test(changeToggle)) {
    problems.push('✗ 变更展开钮缺已展开选中态语义（accessibilitySelected，ChangedFiles.tsx:98-100 aria-expanded）');
  }
  if (!/\.accessibilityStateDescription\(this\.expandedChanges \?[\s\S]{0,160}?\$r\('app\.string\.desktop_queue_expanded'\) :\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(changeToggle)) {
    problems.push('✗ 变更展开钮缺展开/收起状态描述（aria-expanded 等价语义）');
  }
  if (/\.accessibilityText\(/.test(changeToggle)) {
    problems.push('✗ 变更展开钮用 accessibilityText 重复可见文案+计数（应保留可见 Text 作为名称）');
  }
  if (!/\.onClick\(\(\): void => \{ this\.expandedChanges = !this\.expandedChanges; \}\)/.test(changes)) {
    problems.push('✗ 变更展开钮切换命令回退');
  }

  // ---- 交付文件展开钮无障碍（Deliverables aria-expanded）----
  const deliveredToggle = sliceBetween(build, 'desktop_artifacts_all_files', 'this.toggleDeliveredExpanded();');
  if (!/\.accessibilitySelected\(this\.expandedFiles\)/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮缺已展开选中态语义（accessibilitySelected）');
  }
  if (!/\.accessibilityStateDescription\(this\.expandedFiles \?[\s\S]{0,160}?\$r\('app\.string\.desktop_queue_expanded'\) :\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮缺展开/收起状态描述');
  }
  if (/\.accessibilityText\(/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮用 accessibilityText 重复可见文案+计数');
  }

  // ---- 交付卡 hover 底色 + 说明→预览提示切换（Deliverables.module.css:11,21-25）----
  if (!/\.backgroundColor\(this\.hoverDeliveryId === file\.id \? \$r\('app\.color\.desktop_card_fill_hover'\) :\s*\$r\('app\.color\.desktop_card_fill'\)\)/.test(delivered)) {
    problems.push('✗ 交付卡 hover 未取 card-fill-hover（Deliverables.module.css:11）');
  }
  if (!/Text\(this\.hoverDeliveryId === file\.id \? \$r\('app\.string\.desktop_artifacts_menu_preview'\) :\s*this\.deliveryCaptionOrType\(file\)\)/.test(delivered) ||
    !/if \(this\.hoverDeliveryId === file\.id\) \{\s*Text\(\$r\('app\.string\.desktop_artifacts_menu_preview'\)\)/.test(delivered)) {
    problems.push('✗ 交付卡 hover 时说明未切换为预览提示（Deliverables.module.css:21-25）');
  }
  if (!/\.onHover\(\(isHover: boolean\): void => \{\s*if \(isHover\) \{\s*this\.hoverDeliveryId = file\.id;/.test(delivered) ||
    !/\.hoverEffect\(HoverEffect\.None\)\s*\.onHover\(/.test(delivered)) {
    problems.push('✗ 交付卡 hover 态未接管系统高亮（Deliverables.module.css:11）');
  }

  // ---- 三处描边：desktop_hairline_l1（ChangedFiles.module.css:13；Deliverables.module.css:9,15）----
  const l1 = text.match(/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/g) ?? [];
  if (l1.length < 3) {
    problems.push(`✗ 图标底板/交付卡描边应为 3 处 border-l1（实际 ${l1.length}）`);
  }
  if (/workspace_border/.test(text)) {
    problems.push('✗ 本文件仍残留 workspace_border（应为 desktop_hairline_l1）');
  }

  // ---- 不回退：点击/打开/删除/上下文菜单/焦点/无障碍读法 ----
  const keep = [
    [/\.accessibilityDescription\(\$r\('app\.string\.desktop_artifacts_preview_path', file\.path\)\)/, '交付卡预览无障碍读法'],
    [/\.key\('desktopDeliveredFile-' \+ file\.id\)\.layoutWeight\(1\)\.borderRadius\(Radius\.S\)\.padding\(0\)/, '交付卡焦点/按键身份与布局'],
    [/\.bindContextMenu\(this\.deliveryContext\?\.file\.id === file\.id, this\.DeliveryMenu\(\), this\.deliveryMenuOptions\(file\)\)/, '交付卡上下文菜单'],
    [/\.onClick\(\(\): void => \{ this\.dismissDeliveryContext\(\); this\.onFile\(file\.path, file\.name\); \}\)/, '交付卡点击预览'],
    [/DesktopArtifactFileOpenButton\(\{/, '交付卡打开按钮'],
    [/\.bindMenu\(this\.fileOptions\(file\), desktopMenuOptions\(Placement\.BottomRight\)\)/, '交付卡更多操作菜单'],
    [/\.accessibilityText\(\$r\('app\.string\.a11y_more_actions'\)\)/, '更多操作无障碍标签'],
    [/desktop_artifacts_menu_system/, '系统打开/删除菜单项'],
    [/\.accessibilityDescription\(\$r\('app\.string\.desktop_artifacts_open_review'\)\)/, '变更头评审无障碍读法'],
    [/\.accessibilityDescription\(\$r\('app\.string\.desktop_artifacts_view_change', file\.display\)\)/, '变更行无障碍读法'],
  ];
  for (const [re, label] of keep) {
    if (!re.test(text)) problems.push(`✗ 交互/无障碍回退：${label}`);
  }
  return problems;
}

const target = join(ROOT, TARGET);
if (!existsSync(target)) {
  console.error(`✗ 缺少目标文件 ${TARGET}`);
  process.exit(2);
}
const original = readFileSync(target, 'utf8');
const problems = judge(original);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 交付物网格 / ChangedFiles 卡 / 描边像素契约');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['两列阈值', /this\.paneWidth > 620 && all\.length > 1/, 'this.paneWidth > 400 && all.length > 1', /两列判定/],
    ['onAreaChange', /\.onAreaChange\(\(_old: Area, area: Area\): void => \{ this\.updatePaneWidth\(Number\(area\.width\)\); \}\)/, '', /onAreaChange/],
    ['网格间距', /Column\(\{ space: 10 \}\)\s*\{\s*ForEach\(this\.deliveredRows/, "Column({ space: 8 }) { ForEach(this.deliveredRows", /网格行\/列间距/],
    ['根间距', /Column\(\{ space: 16 \}\)/, 'Column({ space: 6 })', /根容器间距/],
    ['根 margin', /\.margin\(\{ top: 4 \}\)/, '', /margin-top 4/],
    ['尾行占位', /Blank\(\)\.layoutWeight\(1\)/, '', /奇数尾行/],
    ['缓存派生', /this\.syncDeliveredLayout\(\);[\r\n]+\s*const revision/, 'const revision', /缓存派生/],
    ['列切换重算', /if \(after !== before\) \{ this\.syncDeliveredLayout\(\); \}/, 'this.syncDeliveredLayout();', /按列模式切换才重算/],
    ['build 切片回退', /Column\(\{ space: 10 \}\) \{\s*ForEach\(this\.deliveredRows/, "Column({ space: 10 }) {\n        ForEach(this.artifacts?.files.slice(0, COLLAPSED_FILES) ?? [], (file: DesktopDeliveredFile): void => { this.Delivered(file) }, (file: DesktopDeliveredFile): string => file.id)\n        ForEach(this.deliveredRows", /build 仍在每次重算/],
    ['卡壳圆角裁切', /\.width\('100%'\)\.borderRadius\(Radius\.L\)\.clip\(true\)/, ".width('100%').padding(4).borderRadius(Radius.M)", /变更卡未取 r16/],
    ['卡壳描边', /\.border\(\{ width: 0\.5, color: this\.changesCardStroke\(summary\) \}\)/, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", /变更卡外框未按单\/多文件/],
    ['单文件外框 l1 回退 l2', /summary\.total === 1 \? \$r\('app\.color\.desktop_hairline_l1'\)/, "summary.total === 1 ? $r('app.color.desktop_hairline_l2')", /单文件变更卡外框未取 border-l1/],
    ['多文件外框 l2 误改 l1', /: \$r\('app\.color\.desktop_hairline_l2'\);/, ": $r('app.color.desktop_hairline_l1');", /多文件仍 border-l2/],
    ['卡壳底色', /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)\s*\}/, ".backgroundColor($r('app.color.workspace_panel'))\n  }", /变更卡底色/],
    ['头部 hover', /this\.hoverChangeHeader \? \$r\('app\.color\.desktop_card_fill_hover'\) : \$r\('app\.color\.desktop_card_fill'\)/, "$r('app.color.desktop_card_fill')", /变更头未取 card-fill/],
    ['列表顶线', /\.width\('100%'\)\.border\(\{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/, ".width('100%')", /顶部分隔线/],
    ['行墨色', /Text\(file\.display\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(CHANGE_ROW_LINE\)\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/, "Text(file.display).fontSize(Fs.CAPTION).lineHeight(CHANGE_ROW_LINE).fontColor($r('sys.color.font_primary'))", /label-tertiary/],
    ['行 hover', /this\.hoverChangeRow === file\.path \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/, 'Color.Transparent', /变更行 hover/],
    ['展开钮', /\.padding\(\{ left: 14, right: 18, top: 10, bottom: 10 \}\)/, '.padding(0)', /展开钮未取 padding/],
    ['变更展开钮选中态', /\.accessibilitySelected\(this\.expandedChanges\)/, '', /变更展开钮缺已展开选中态语义/],
    ['变更展开钮状态描述', /\.accessibilityStateDescription\(this\.expandedChanges \?/, '.accessibilityStateDescription(false ?', /变更展开钮缺展开\/收起状态描述/],
    ['变更展开钮重复朗读', /\.accessibilitySelected\(this\.expandedChanges\)/, ".accessibilityText($r('app.string.desktop_artifacts_all_files', summary.files.length)).accessibilitySelected(this.expandedChanges)", /重复可见文案\+计数/],
    ['变更展开钮命令', /\.onClick\(\(\): void => \{ this\.expandedChanges = !this\.expandedChanges; \}\)/, '.onClick(() => {})', /切换命令回退/],
    ['交付展开钮选中态', /\.accessibilitySelected\(this\.expandedFiles\)/, '', /交付文件展开钮缺已展开选中态语义/],
    ['交付展开钮状态描述', /\.accessibilityStateDescription\(this\.expandedFiles \?/, '.accessibilityStateDescription(false ?', /交付文件展开钮缺展开\/收起状态描述/],
    ['交付卡 hover 底色', /this\.hoverDeliveryId === file\.id \? \$r\('app\.color\.desktop_card_fill_hover'\) :\s*\$r\('app\.color\.desktop_card_fill'\)/, "$r('app.color.desktop_card_fill')", /交付卡 hover 未取/],
    ['预览提示切换', /Text\(this\.hoverDeliveryId === file\.id \? \$r\('app\.string\.desktop_artifacts_menu_preview'\) :\s*this\.deliveryCaptionOrType\(file\)\)/, 'Text(this.deliveryCaptionOrType(file))', /说明未切换为预览提示/],
    ['描述区提示切换', /if \(this\.hoverDeliveryId === file\.id\) \{\s*Text\(\$r\('app\.string\.desktop_artifacts_menu_preview'\)\)/, 'if (false) {\n                  Text($r(\'app.string.desktop_artifacts_menu_preview\'))', /说明未切换为预览提示/],
    ['描边 l1', /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", /3 处 border-l1|残留 workspace_border/],
    ['上下文菜单回退', /\.bindContextMenu\(this\.deliveryContext\?\.file\.id === file\.id, this\.DeliveryMenu\(\), this\.deliveryMenuOptions\(file\)\)/, '', /上下文菜单/],
    ['打开按钮回退', /DesktopArtifactFileOpenButton\(\{/, '', /打开按钮/],
    ['更多菜单回退', /\.bindMenu\(this\.fileOptions\(file\), desktopMenuOptions\(Placement\.BottomRight\)\)/, '', /更多操作菜单/],
  ];
  let missed = 0;
  for (const [name, find, repl, expect] of mutations) {
    const mutated = original.replace(find, repl);
    if (mutated === original) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}