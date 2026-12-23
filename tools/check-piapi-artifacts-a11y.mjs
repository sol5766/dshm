#!/usr/bin/env node
// PiAi 字段错误色 / Provider 行头 border-l3 / 交付物展开钮无障碍契约门禁（2026-12-16 第 4 轮任务 9）。
// 真源：随包 WebUI 0.3.0-rc.2+dshm.40 的
//   dsh-client-ui-settings-models/src/client/ModelsSection.module.css:29-34,98-106,1181-1186
//   dsh-client-ui-settings-models/src/client/ProviderEditor.tsx:566,720
//   dsh-client-ui-settings-models/src/client/ModelsSection.tsx:552-568,810
//   dsh-client-ui-deliverables/src/client/ChangedFiles.tsx:98-104
//   dsh-experimental-client-ui-forge/src/client/ChangedFiles.tsx:186-190 (对照)
// 原生实现：
//   entry/src/main/ets/view/PiAiProviderSheet.ets
//   entry/src/main/ets/view/DesktopModelProviderRowHead.ets
//   entry/src/main/ets/desktop/DesktopArtifactsPane.ets
//
// 退出码：0 通过；1 判红；2 缺少受检文件；3 自检有变异体没判红。
// 用法：
//   node tools/check-piapi-artifacts-a11y.mjs
//   node tools/check-piapi-artifacts-a11y.mjs --root <仓库根目录>
//   node tools/check-piapi-artifacts-a11y.mjs --self-test
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  sheet: 'entry/src/main/ets/view/PiAiProviderSheet.ets',
  rowHead: 'entry/src/main/ets/view/DesktopModelProviderRowHead.ets',
  artifacts: 'entry/src/main/ets/desktop/DesktopArtifactsPane.ets',
  baseColors: 'entry/src/main/resources/base/element/color.json',
  darkColors: 'entry/src/main/resources/dark/element/color.json',
};

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function judge(texts) {
  const problems = [];
  const { sheet, rowHead, artifacts, baseColors, darkColors } = texts;

  // ---- 1. PiAiProviderSheet：fieldError / notice 均为 WebUI `.error` → state-error-primary ----
  const fieldErrorAt = sheet.indexOf('if (this.fieldError.length > 0) {');
  if (fieldErrorAt < 0) {
    problems.push('✗ PiAiProviderSheet 缺少 fieldError 显示条件（this.fieldError.length > 0）');
  } else {
    const fieldBlock = sheet.slice(fieldErrorAt, fieldErrorAt + 420);
    if (!/Text\(this\.fieldError\)\.fontSize\(Fs\.CAPTION\)[\s\S]{0,160}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/.test(fieldBlock)) {
      problems.push('✗ fieldError 未取 desktop_state_error_primary（ModelsSection.module.css:1181-1186 .error）');
    }
    if (/sys\.color\.alert/.test(fieldBlock)) {
      problems.push('✗ fieldError 仍用 sys.color.alert');
    }
  }
  const noticeAt = sheet.indexOf("if (this.notice !== '') {");
  if (noticeAt < 0) {
    problems.push('✗ PiAiProviderSheet 缺少 notice 显示条件（this.notice !== \"\"）');
  } else {
    const noticeBlock = sheet.slice(noticeAt, noticeAt + 520);
    if (!/Text\(this\.notice\)\.key\('desktopCatalogProviderNotice'\)\.fontSize\(Fs\.CAPTION\)[\s\S]{0,220}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/.test(noticeBlock)) {
      problems.push('✗ notice 未取 desktop_state_error_primary（调用方传失败/校验文案，对应 ProviderEditor.tsx:566,720 .error）');
    }
    if (/sys\.color\.alert/.test(noticeBlock)) {
      problems.push('✗ notice 仍用 sys.color.alert');
    }
  }
  if (/sys\.color\.alert/.test(sheet)) {
    problems.push('✗ PiAiProviderSheet 仍残留 sys.color.alert（应为 semantic error-primary）');
  }
  if (!/if \(this\.noteOwned && this\.note\.length > 0\) \{\s*Text\(this\.note\)\.fontSize\(Fs\.CAPTION\)\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)\.width\('100%'\)\s*\}/.test(sheet)) {
    problems.push('✗ 回执 note 正常次要文案语义回退（应保留 font_secondary，不与错误色一刀切）');
  }
  // 不回退：密钥写回/清除/无障碍/提交条件
  const sheetKeep = [
    [/@Prop(?: @Watch\('noticeChanged'\))? notice: ResourceStr = '';/, 'notice 入参'],
    [/@Prop(?: @Watch\('fieldErrorChanged'\))? fieldError: string = '';/, 'fieldError 入参'],
    [/if \(this\.canTypeExistingKey\(\) && value !== this\.keyDraft\) \{ this\.onKeyChange\(value\); \}/, '既有密钥草稿写回'],
    [/onKey: \(event: KeyEvent\): boolean => \{[\s\S]{0,400}?this\.clearExistingKey\(\)\)/, '既有密钥删除清除按键透传'],
    [/accessibleLabel: \$r\('app\.string\.desktop_model_provider_editor_key'\), editable: this\.canTypeExistingKey\(\),/, '既有密钥无障碍标签与可编辑态'],
    [/editable: !this\.locked && !this\.busy, onEdit: \(value: string\): void => \{ this\.onKeyChange\(value\); \}/, '新密钥写回与可编辑态'],
  ];
  for (const [re, label] of sheetKeep) {
    if (!re.test(sheet)) problems.push(`✗ PiAiProviderSheet 回退：${label}`);
  }
  if ((sheet.match(/\.enabled\(this\.canSubmit\(\)\)/g) ?? []).length < 2) {
    problems.push('✗ PiAiProviderSheet 回退：提交/应用按钮 enabled 条件');
  }

  // ---- 2. 行头 rowTag / secondaryButton border-l3 ----
  const rowTagAt = rowHead.indexOf('.borderRadius(DESKTOP_RADIUS_XS)');
  if (rowTagAt < 0) {
    problems.push('✗ 行头缺少 rowTag 圆角锚点（DESKTOP_RADIUS_XS）');
  } else {
    const rowTagBlock = rowHead.slice(rowTagAt, rowTagAt + 420);
    if (!/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)/.test(rowTagBlock)) {
      problems.push('✗ rowTag 描边未取 desktop_hairline_l3（ModelsSection.module.css:98-106 border-l3）');
    }
  }
  if (/workspace_border/.test(rowHead)) {
    problems.push('✗ 行头仍残留 workspace_border（rowTag/secondaryButton 应为 border-l3）');
  }
  if (/sys\.color\.alert|workspace_status_error/.test(rowHead)) {
    problems.push('✗ 行头残留旧告警色');
  }
  const rowHeadKeep = [
    [/\.fill\(this\.credential === DesktopModelProviderBadge\.MISSING \?\s*\n\s+\$r\('app\.color\.desktop_state_error_primary'\) : \$r\('app\.color\.desktop_state_success_primary'\)\)/, '凭证圆点错误/确认色'],
    [/\.fontSize\(Fs\.CAPTION\)\s*\n\s+\/\/ WebUI `\.rowActions \.dangerButton`[\s\S]{0,200}?\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/, '移除按钮错误色'],
    [/\.accessibilityRole\(AccessibilityRoleType\.IMAGE\)\s*\n\s+\.accessibilityText\(this\.credential === DesktopModelProviderBadge\.MISSING \?\s*\n\s+\$r\('app\.string\.desktop_model_provider_row_credential_missing'\) :\s*\n\s+\$r\('app\.string\.desktop_model_provider_row_credential_configured'\)\)/, '凭证圆点无障碍'],
    [/\.accessibilitySelected\(this\.editing\)\.onClick\(this\.onEdit\)/, '编辑按钮选中态'],
    [/\.accessibilityText\(\$r\('app\.string\.desktop_model_provider_row_remove_named', this\.providerName\(\)\)\)\s*\n\s+\.enabled\(this\.writable\)\.onClick\(\(\): void => \{ if \(this\.writable\) \{ this\.onRemove\(\); \} \}\)/, '移除按钮无障碍与 writable 门控'],
  ];
  for (const [re, label] of rowHeadKeep) {
    if (!re.test(rowHead)) problems.push(`✗ 行头回退：${label}`);
  }

  // ---- 3. 交付物展开钮（变更卡 + 交付文件）展开态无障碍 ----
  const changes = sliceBetween(artifacts, 'private Changes(summary: DesktopChangeSummary)', 'private deliveryCaptionOrType(');
  const build = sliceBetween(artifacts, 'build() {', '\n  }\n}');
  const changeToggle = sliceBetween(changes, "this.hoverChangesToggle ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'this.expandedChanges = !this.expandedChanges;');
  if (!/\.accessibilitySelected\(this\.expandedChanges\)/.test(changeToggle)) {
    problems.push('✗ 变更展开钮缺 accessibilitySelected(this.expandedChanges)（ChangedFiles.tsx:98-100 aria-expanded）');
  }
  if (!/\.accessibilityStateDescription\(this\.expandedChanges \?[\s\S]{0,160}?\$r\('app\.string\.desktop_queue_expanded'\) :\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(changeToggle)) {
    problems.push('✗ 变更展开钮缺展开/收起 accessibilityStateDescription');
  }
  if (/\.accessibilityText\(/.test(changeToggle)) {
    problems.push('✗ 变更展开钮用 accessibilityText 重复朗读可见文案+计数');
  }
  if (!/\.onClick\(\(\): void => \{ this\.expandedChanges = !this\.expandedChanges; \}\)/.test(changes)) {
    problems.push('✗ 变更展开钮切换命令回退');
  }
  if (!/\.padding\(\{ left: 14, right: 18, top: 10, bottom: 10 \}\)/.test(changes)) {
    problems.push('✗ 变更展开钮布局 padding 回退');
  }

  const deliveredToggle = sliceBetween(build, 'desktop_artifacts_all_files', 'this.toggleDeliveredExpanded();');
  if (!/\.accessibilitySelected\(this\.expandedFiles\)/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮缺 accessibilitySelected(this.expandedFiles)');
  }
  if (!/\.accessibilityStateDescription\(this\.expandedFiles \?[\s\S]{0,160}?\$r\('app\.string\.desktop_queue_expanded'\) :\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮缺展开/收起 accessibilityStateDescription');
  }
  if (/\.accessibilityText\(/.test(deliveredToggle)) {
    problems.push('✗ 交付文件展开钮用 accessibilityText 重复朗读可见文案+计数');
  }
  if (!/Text\(this\.expandedChanges \? \$r\('app\.string\.desktop_artifacts_collapse'\) :\s*\$r\('app\.string\.desktop_artifacts_all_files', summary\.files\.length\)\)/.test(changes)) {
    problems.push('✗ 变更展开钮可见文案回退');
  }

  // ---- 4. 令牌取值（base / dark 均存在且不漂移）----
  const tokenValue = (json, name) => {
    const re = new RegExp(`"name"\\s*:\\s*"${name}"\\s*,\\s*"value"\\s*:\\s*"([^"]+)"`);
    return (json.match(re) ?? [])[1] ?? '';
  };
  const expectToken = (name, base, dark) => {
    const b = tokenValue(baseColors, name);
    const d = tokenValue(darkColors, name);
    if (b.toUpperCase() !== base.toUpperCase() || d.toUpperCase() !== dark.toUpperCase()) {
      problems.push(`✗ 令牌 ${name} 取值漂移（亮 ${b || '缺'} / 暗 ${d || '缺'}，期望 ${base} / ${dark}）`);
    }
  };
  expectToken('desktop_state_error_primary', '#EC1313', '#F25A5A');
  expectToken('desktop_hairline_l3', '#1F000000', '#29FFFFFF');
  expectToken('desktop_chrome_divider', '#1F000000', '#29FFFFFF');

  return problems;
}

const rootArg = process.argv.indexOf('--root');
const root = rootArg >= 0 && process.argv[rootArg + 1] !== undefined ? resolve(process.argv[rootArg + 1]) : DEFAULT_ROOT;
const texts = {};
for (const [key, rel] of Object.entries(FILES)) {
  const abs = join(root, rel);
  if (!existsSync(abs)) {
    console.error(`✗ 缺少目标文件 ${rel}`);
    process.exit(2);
  }
  texts[key] = readFileSync(abs, 'utf8');
}
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS PiAi 错误色 / 行头 border-l3 / 交付物展开钮无障碍契约');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['fieldError 回旧告警色', 'sheet', /Text\(this\.fieldError\)\.fontSize\(Fs\.CAPTION\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/, "Text(this.fieldError).fontSize(Fs.CAPTION).fontColor($r('sys.color.alert'))", /fieldError 未取 desktop_state_error_primary|fieldError 仍用/],
    ['notice 回旧告警色', 'sheet', /Text\(this\.notice\)\.key\('desktopCatalogProviderNotice'\)\.fontSize\(Fs\.CAPTION\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/, "Text(this.notice).key('desktopCatalogProviderNotice').fontSize(Fs.CAPTION).fontColor($r('sys.color.alert'))", /notice 未取 desktop_state_error_primary|notice 仍用/],
    ['fieldError 条件丢失', 'sheet', /if \(this\.fieldError\.length > 0\) \{/, 'if (false) {', /缺少 fieldError 显示条件/],
    ['错误色一刀切 note', 'sheet', /Text\(this\.note\)\.fontSize\(Fs\.CAPTION\)\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/, "Text(this.note).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))", /回执 note 正常次要文案语义回退/],
    ['既有密钥写回丢失', 'sheet', /if \(this\.canTypeExistingKey\(\) && value !== this\.keyDraft\) \{ this\.onKeyChange\(value\); \}/, 'if (false) {}', /既有密钥草稿写回/],
    ['提交条件丢失', 'sheet', /\.enabled\(this\.canSubmit\(\)\)/, '.enabled(true)', /提交\/应用按钮 enabled 条件/],
    ['rowTag 回 workspace_border', 'rowHead', /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)/, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", /残留 workspace_border|rowTag 描边/],
    ['凭证圆点错误色回退', 'rowHead', /\.fill\(this\.credential === DesktopModelProviderBadge\.MISSING \?\s*\n\s+\$r\('app\.color\.desktop_state_error_primary'\) :/, ".fill(this.credential === DesktopModelProviderBadge.MISSING ?\n          $r('sys.color.alert') :", /凭证圆点错误\/确认色/],
    ['移除钮错误色回退', 'rowHead', /\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)[\s\S]{0,80}?\.accessibilityText\(\$r\('app\.string\.desktop_model_provider_row_remove_named'/, ".fontColor($r('sys.color.alert'))\n              .accessibilityText($r('app.string.desktop_model_provider_row_remove_named')", /移除按钮错误色|旧告警色/],
    ['凭证圆点无障碍丢失', 'rowHead', /\.accessibilityRole\(AccessibilityRoleType\.IMAGE\)\s*\n\s+\.accessibilityText\(this\.credential === DesktopModelProviderBadge\.MISSING \?/, '.accessibilityRole(AccessibilityRoleType.IMAGE)\n        .accessibilityText($r(\'app.string.desktop_model_provider_row_custom\'))', /凭证圆点无障碍/],
    ['变更展开钮选中态丢失', 'artifacts', /\.accessibilitySelected\(this\.expandedChanges\)/, '', /变更展开钮缺 accessibilitySelected/],
    ['变更展开钮状态描述丢失', 'artifacts', /\.accessibilityStateDescription\(this\.expandedChanges \?/, '.accessibilityStateDescription(false ?', /变更展开钮缺展开\/收起 accessibilityStateDescription/],
    ['变更展开钮重复朗读', 'artifacts', /\.accessibilitySelected\(this\.expandedChanges\)/, ".accessibilityText($r('app.string.desktop_artifacts_all_files', summary.files.length)).accessibilitySelected(this.expandedChanges)", /变更展开钮用 accessibilityText 重复朗读/],
    ['变更展开钮命令回退', 'artifacts', /\.onClick\(\(\): void => \{ this\.expandedChanges = !this\.expandedChanges; \}\)/, '.onClick(() => {})', /变更展开钮切换命令回退/],
    ['变更展开钮 padding 回退', 'artifacts', /\.width\('100%'\)\.padding\(\{ left: 14, right: 18, top: 10, bottom: 10 \}\)/, ".width('100%').padding(0)", /变更展开钮布局 padding 回退/],
    ['交付展开钮选中态丢失', 'artifacts', /\.accessibilitySelected\(this\.expandedFiles\)/, '', /交付文件展开钮缺 accessibilitySelected/],
    ['交付展开钮状态描述丢失', 'artifacts', /\.accessibilityStateDescription\(this\.expandedFiles \?/, '.accessibilityStateDescription(false ?', /交付文件展开钮缺展开\/收起 accessibilityStateDescription/],
    ['交付展开钮重复朗读', 'artifacts', /\.accessibilitySelected\(this\.expandedFiles\)/, ".accessibilityText($r('app.string.desktop_artifacts_all_files', this.artifacts?.files.length ?? 0)).accessibilitySelected(this.expandedFiles)", /交付文件展开钮用 accessibilityText 重复朗读/],
    ['令牌取值漂移', 'baseColors', /("name":\s*"desktop_state_error_primary",\s*"value":\s*)"#EC1313"/, '$1"#FF0000"', /令牌 desktop_state_error_primary 取值漂移/],
  ];
  let missed = 0;
  for (const [name, key, find, repl, expect] of mutations) {
    const mutated = { ...texts };
    const next = texts[key].replace(find, repl);
    if (next === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    mutated[key] = next;
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}