#!/usr/bin/env node
/**
 * R16 任务 4：设置 / Provider / 模型 / 语音 / 主题 / 诊断（R15 修复回归门禁）。
 *
 * 覆盖：
 *  A. dark D15-06：11 个 live 设置页 + SettingsPane 不再用系统 background_secondary /
 *     background_primary / comp_background_list_card / comp_divider，改用 bg-layer-1/2 与
 *     border-l2 令牌。
 *  B. dark D15-07：DesktopDeepSeekKeyDialog / DesktopFileSearchSettings 发丝线取 border-l2；
 *     R55-5 B-07（WebUI FilesBody.module.css .rule/addRule）：FileSearch 规则行与输入行未聚焦走 border-l3。
 *  C. 回归 R15-REG-03：DiagnosticsPane 两句长说明显式 lineHeight(12/18)。
 *  D. 本地化 LOC15-07 / a11y F8：DesktopThemeSettings 恢复/关闭/写入失败提示跟随 locale，
 *     不再硬编码中文；desktop_settings_r16.json base/en_US 键一致、英文无中文。
 *
 * 用法：node tools/check-settings-r16.mjs [--self-test]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ETS = 'entry/src/main/ets/';
const RES = 'entry/src/main/resources/';

function read(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { throw new Error(`文件不存在：${rel}`); }
  return fs.readFileSync(full, 'utf8');
}

const LIVE_SETTINGS = {
  device: `${ETS}view/SettingsDevice.ets`,
  diagnostics: `${ETS}view/DiagnosticsPane.ets`,
  usage: `${ETS}view/SettingsUsage.ets`,
  skills: `${ETS}view/SettingsSkills.ets`,
  credential: `${ETS}view/CredentialSheet.ets`,
  struct: `${ETS}view/SettingStructSheet.ets`,
  text: `${ETS}view/SettingTextSheet.ets`,
  core: `${ETS}view/SettingsCore.ets`,
  provider: `${ETS}view/PiAiProviderSheet.ets`,
  shell: `${ETS}view/shell/MainShell.ets`,
  pane: `${ETS}view/SettingsPane.ets`,
  deepseekKey: `${ETS}desktop/DesktopDeepSeekKeyDialog.ets`,
  fileSearch: `${ETS}desktop/DesktopFileSearchSettings.ets`,
  theme: `${ETS}desktop/DesktopThemeSettings.ets`,
};

function loadSources(overrides = {}) {
  const out = {};
  for (const [key, rel] of Object.entries(LIVE_SETTINGS)) {
    out[key] = Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key]
      : read(rel);
  }
  return out;
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function judge(s) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) { problems.push(msg); } };

  // A. D15-06 系统色清零（仅 live 设置页；不含 SettingsPlugins.ets——属插件任务文件）。
  const d15Files = ['device', 'diagnostics', 'usage', 'skills', 'credential', 'struct', 'text', 'core', 'provider', 'shell', 'pane'];
  for (const key of d15Files) {
    for (const token of ['sys.color.background_secondary', 'sys.color.background_primary', 'sys.color.comp_background_list_card']) {
      need(!s[key].includes(token), `[A] ${key} 仍残留系统色 ${token}`);
    }
    }
  for (const key of ['diagnostics', 'pane']) {
    need(!stripComments(s[key]).includes('sys.color.comp_divider'), `[A] ${key} 仍残留 sys.color.comp_divider`);
  }
  need(s.device.includes("$r('app.color.desktop_surface_layer2')"), '[A] SettingsDevice 卡片底色应走 desktop_surface_layer2');
  need(s.skills.includes("$r('app.color.desktop_surface_layer2')"), '[A] SettingsSkills 卡片底色应走 desktop_surface_layer2');
  need(s.usage.includes("$r('app.color.desktop_surface_layer2')"), '[A] SettingsUsage 卡片底色应走 desktop_surface_layer2');
  need(s.provider.includes("$r('app.color.desktop_surface_layer1')"), '[A] PiAiProviderSheet 协议行底色应走 desktop_surface_layer1');
  need(s.shell.includes("$r('app.color.desktop_surface_layer2')"), '[A] MainShell 诊断面板底色应走 desktop_surface_layer2');
  need(s.pane.includes("$r('app.color.desktop_hairline_l2')"), '[A] SettingsPane 分隔线应走 desktop_hairline_l2');

  // B. D15-07 发丝线。
  need(!stripComments(s.deepseekKey).includes('sys.color.comp_divider'), '[B] DeepSeekKeyDialog 仍残留系统 comp_divider');
  need(s.deepseekKey.includes("color: $r('app.color.desktop_hairline_l2')"), '[B] DeepSeekKeyDialog 帮助钮描边应为 desktop_hairline_l2');
  need(!stripComments(s.fileSearch).includes('sys.color.comp_divider'), '[B] FileSearchSettings 仍残留系统 comp_divider');
  need(s.fileSearch.includes(".borderColor(this.inputFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l3'))"),
    '[B] FileSearchSettings 输入框未聚焦描边应为 desktop_hairline_l3（R55-5 B-07）');
  need(s.fileSearch.includes(".borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l3'))"), '[B] FileSearchSettings 规则行分隔应为 desktop_hairline_l3（R55-5 B-07）');
  need(!stripComments(s.fileSearch).includes('desktop_hairline_l2'), '[B] FileSearchSettings 不得残留旧 desktop_hairline_l2');

  // C. 回归 R15-REG-03：两句说明显式行高（只看各自 Text 到下一个 Text 之间）。
  const diag = s.diagnostics;
  const lineHeightIn = (needle) => {
    const at = diag.indexOf(needle);
    if (at < 0) { return false; }
    const next = diag.indexOf('Text(', at + needle.length);
    const block = diag.slice(at, next < 0 ? diag.length : next);
    return /\.lineHeight\(Fs\.CAPTION \* Lh\.BODY\)/.test(block);
  };
  need(lineHeightIn("$r('app.string.diagnostics_export_note')"), '[C] diagnostics_export_note 缺 lineHeight(Fs.CAPTION * Lh.BODY)');
  need(lineHeightIn("$r('app.string.desktop_settings_r14_diagnostics_note')"), '[C] desktop_settings_r14_diagnostics_note 缺 lineHeight(Fs.CAPTION * Lh.BODY)');
  need(/import\s*\{[\s\S]*?\bLh\b[\s\S]*?\}\s*from\s*'appstate'/.test(diag), '[C] DiagnosticsPane 未从 appstate 导入 Lh');

  // D. LOC15-07 / a11y F8：主题提示跟随 locale（与 DesktopThemeCopy 同源的 zh/en 分支，未知语言回退英文）。
  const themeCode = stripComments(s.theme);
  need((themeCode.match(/const zh: boolean = \(this\.locale \?\? ''\)\.toLowerCase\(\)\.replaceAll\('_', '-'\)\.startsWith\('zh'\);/g) || []).length >= 4,
    '[D] 恢复/关闭/写入提示必须按 this.locale 分支（4 处）');
  need(themeCode.includes("this.problem = zh ? `${this.fieldTitle(field)}：${message}` : `${this.fieldTitle(field)}: ${message}`;"),
    '[D] showProblem 必须按 locale 选择中英文冒号/格式');
  need(themeCode.includes("zh ? '上次关闭设置时这项改动未确认' :\n      'This change was not confirmed when settings closed'"),
    '[D] 恢复提示缺 zh/en 文案配对');
  need(themeCode.includes("const unwritable: string = zh ? '关闭设置时这个字段已不可写，草稿没有提交。'"),
    '[D] 关闭期不可写提示缺 locale 分支');
  need(themeCode.includes("const missing: string = zh ? '关闭设置时 Host 快照里没有这个字段，草稿没有提交。'"),
    '[D] 关闭期缺字段提示缺 locale 分支');
  need(themeCode.includes("this.showProblem(field, zh ? '写入没有完成：连接层返回了异常。请重试。' :\n        'The write did not complete: the connection layer returned an error. Please try again.');"),
    '[D] 写入失败重试提示缺 locale 分支');
  for (const enText of [
    'This change was not confirmed when settings closed',
    'This field was no longer writable when settings closed, so the draft was not submitted.',
    'The Host snapshot had no such field when settings closed, so the draft was not submitted.',
    'The write did not complete: the connection layer returned an error.',
    'The write did not complete: the connection layer returned an error. Please try again.',
  ]) {
    need(themeCode.includes(`'${enText}'`), `[D] 缺英文提示：${enText}`);
  }
  // 直接写死中文传给恢复记录/界面提示的旧写法不得回来。
  for (const bare of [
    "'关闭设置时这个字段已不可写，草稿没有提交。', generation",
    "'关闭设置时 Host 快照里没有这个字段，草稿没有提交。', generation",
    "'写入没有完成：连接层返回了异常。', generation",
    'this.showProblem(field, \'写入没有完成：连接层返回了异常。请重试。\');',
    'messages.push(`设置项 ${field}：',
  ]) {
    need(!themeCode.includes(bare), `[D] 仍有绕过 locale 的硬编码提示：${bare}`);
  }
  need(themeCode.includes('desktopThemeHostChangeCopy(this.locale).refocusAfterHostChange'), '[D] 宿主变更提示不得回退硬编码');

  const base = JSON.parse(read(`${RES}base/element/desktop_settings_r16.json`));
  const en = JSON.parse(read(`${RES}en_US/element/desktop_settings_r16.json`));
  const baseMap = new Map(base.string.map((e) => [e.name, e.value]));
  const enMap = new Map(en.string.map((e) => [e.name, e.value]));
  need(baseMap.size === 6 && enMap.size === 6, '[D] desktop_settings_r16.json 应各含 6 条文案');
  for (const [name, value] of baseMap) {
    need(enMap.has(name), `[D] en_US 缺键 ${name}`);
    need(typeof value === 'string' && value.trim().length > 0, `[D] base 空文案 ${name}`);
  }
  for (const [name, value] of enMap) {
    need(baseMap.has(name), `[D] base 缺键 ${name}`);
    need(!/[\u3400-\u9fff]/.test(value), `[D] en_US ${name} 含中文`);
  }
  return problems;
}

function runSelfTest() {
  const base = loadSources();
  const cases = [
    ['D15-06 SettingsDevice 回 background_secondary', { device: base.device.replace("$r('app.color.desktop_surface_layer2')", "$r('sys.color.background_secondary')") }, /\[A\] device/],
    ['D15-06 PiAiProviderSheet 协议行回 background_primary', { provider: base.provider.replace("$r('app.color.desktop_surface_layer1')", "$r('sys.color.background_primary')") }, /\[A\] provider/],
    ['D15-06 SettingsPane 分隔回 comp_divider', { pane: base.pane.replace("$r('app.color.desktop_hairline_l2')", "$r('sys.color.comp_divider')") }, /\[A\] pane/],
    ['D15-07 FileSearch 输入框回 comp_divider', { fileSearch: base.fileSearch.replace(": $r('app.color.desktop_hairline_l3'))", ": $r('sys.color.comp_divider'))") }, /\[B\] FileSearchSettings/],
    ['D15-07 FileSearch 规则行回 l2', { fileSearch: base.fileSearch.replace(".borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l3'))", ".borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l2'))") }, /\[B\] FileSearchSettings 规则行/],
    ['D15-07 DeepSeekKeyDialog 帮助钮回 comp_divider', { deepseekKey: base.deepseekKey.replace("color: $r('app.color.desktop_hairline_l2')", "color: $r('sys.color.comp_divider')") }, /\[B\] DeepSeekKeyDialog/],
    ['REG-03 删掉导出说明行高', { diagnostics: base.diagnostics.replace(/Text\(\$r\('app\.string\.diagnostics_export_note'\)\)\n        \.fontSize\(Fs\.CAPTION\)\n        \.lineHeight\(Fs\.CAPTION \* Lh\.BODY\)/, "Text($r('app.string.diagnostics_export_note'))\n        .fontSize(Fs.CAPTION)") }, /\[C\] diagnostics_export_note/],
    ['REG-03 删掉 r14 说明行高', { diagnostics: base.diagnostics.replace(/Text\(\$r\('app\.string\.desktop_settings_r14_diagnostics_note'\)\)\n        \.fontSize\(Fs\.CAPTION\)\n        \.lineHeight\(Fs\.CAPTION \* Lh\.BODY\)/, "Text($r('app.string.desktop_settings_r14_diagnostics_note'))\n        .fontSize(Fs.CAPTION)") }, /\[C\] desktop_settings_r14_diagnostics_note/],
    ['LOC15-07 恢复提示配对损坏', { theme: base.theme.replace("'This change was not confirmed when settings closed'", "'x'") }, /\[D\] 恢复提示缺 zh\/en 文案配对|\[D\] 缺英文提示/],
    ['LOC15-07 showProblem 去掉 locale 分支', { theme: base.theme.replace('this.problem = zh ? `${this.fieldTitle(field)}：${message}` : `${this.fieldTitle(field)}: ${message}`;', 'this.problem = `${this.fieldTitle(field)}：${message}`;') }, /\[D\] showProblem 必须按 locale/],
    ['LOC15-07 写入失败重试回硬编码中文', { theme: base.theme.replace("this.showProblem(field, zh ? '写入没有完成：连接层返回了异常。请重试。' :\n        'The write did not complete: the connection layer returned an error. Please try again.');", "this.showProblem(field, '写入没有完成：连接层返回了异常。请重试。');") }, /\[D\] 写入失败重试提示缺 locale 分支/],
    ['LOC15-07 关闭期提示回直接字面量', { theme: base.theme.replace("SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,\n          unwritable, generation);", "SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,\n          '关闭设置时这个字段已不可写，草稿没有提交。', generation);") }, /\[D\] 关闭期不可写提示缺 locale 分支|\[D\] 仍有绕过 locale/],
  ];
  let missed = 0;
  for (const [name, overrides, expect] of cases) {
    for (const [k, v] of Object.entries(overrides)) {
      if (v === base[k]) {
        console.error(`✗ 自检：变异锚点未命中（${name} / ${k}）`);
        missed += 1;
      }
    }
    const hits = judge(loadSources(overrides));
    if (!hits.some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${name}）：${hits.join(' | ')}`);
      missed += 1;
    }
  }
  if (missed > 0) { process.exit(3); }
  console.log(`自检通过：${cases.length} 个变异体全部判红。`);
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
} else {
  const problems = judge(loadSources());
  if (problems.length > 0) {
    for (const p of problems) { console.error('✗ ' + p); }
    console.error(`R16 settings 门禁失败：${problems.length} 项`);
    process.exit(1);
  }
  console.log('R16 settings 门禁通过：D15-06/D15-07 令牌、诊断行高、主题提示本地化全部符合。');
}