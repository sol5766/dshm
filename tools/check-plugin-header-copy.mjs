#!/usr/bin/env node
/**
 * 门禁：插件安装向导 / 更新与卸载弹层的精确文案键与 Modal 无障碍语义（2026-12-16 第 4 轮，任务 11）。
 *
 * 【解决什么】第 3 轮头部结构门禁钉住了向导头/Hero/底栏、更新弹层 header 与市场详情，但文案仍复用
 * 既有近似键，且维护弹层根没有 Modal 角色/无障碍标题。本门禁钉住：
 *   1. 五个缺失文案键在 base / en_US 同名同存、取值与 WebUI 真源逐字一致、占位符顺序一致、英文无中文；
 *   2. 使用点：向导返回钮（busy → 取消安装并返回编辑 / 否则 → 编辑，aria busy 同上 / 否则 → 返回编辑）、
 *      done 整宽主钮 → 完成、更新弹层标题 → 更新 {name}、运行中 footer → 禁用的「正在更新」；
 *   3. Modal 语义：卸载确认根 → ALERT_DIALOG + 标题无障碍名；更新弹层根 → DIALOG + 标题无障碍名；
 *   4. 不回退：既有键值不变、新键均被实际引用、卸载确认视觉标题仍保留。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · `dsh-client-ui-plugin-manager/src/client/locales.ts:167-199,272`（updateTitle / updateRunning /
 *     installEdit / installEditAria / installCancelAndEdit / installClose）与 :480-585 英文对照
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:1479-1486,1604-1608`
 *   · `dsh-client-ui-plugin-manager/src/client/versions.tsx:413-430`
 *   · `dsh-client-ui-primitives/src/client/Modal.tsx:60-69`（role="dialog" aria-modal aria-label={title}）
 *
 * 每条断言都带一个 `--self-test` 变异体，证明回退会被判红。
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  install: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets'),
  maintenance: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets'),
  base: join(ROOT, 'entry/src/main/resources/base/element/string.json'),
  en: join(ROOT, 'entry/src/main/resources/en_US/element/string.json')
};

/** 新键 → [中文, 英文]（逐字取自 WebUI locales.ts）。 */
const COPY = {
  desktop_plugin_install_edit: ['编辑', 'Edit'],
  desktop_plugin_install_cancel_and_edit: ['取消安装并返回编辑', 'Cancel installation and return to editing'],
  desktop_plugin_install_finish: ['完成', 'Done'],
  desktop_plugin_maintenance_updating: ['正在更新', 'Updating'],
  desktop_plugin_maintenance_update_title: ['更新 %1$s', 'Update %1$s']
};

/** 既有键值不得改动。 */
const KEPT = {
  desktop_plugin_install_back: ['返回编辑', 'Back to edit'],
  desktop_plugin_install_close: ['关闭', 'Close'],
  desktop_plugin_maintenance_update: ['更新插件', 'Update plugin'],
  desktop_plugin_maintenance_close: ['完成', 'Done']
};

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/u;

function block(text, anchor) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = text.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

function hasAll(text, needles) {
  return needles.every((needle) => text.includes(needle));
}

function valuesOf(jsonText) {
  const parsed = JSON.parse(jsonText);
  const map = new Map();
  for (const row of parsed.string) {
    if (typeof row.name === 'string' && typeof row.value === 'string') { map.set(row.name, row.value); }
  }
  return map;
}

function placeholders(value) {
  return [...value.matchAll(/%(\d+)\$s/gu)].map((match) => match[1]);
}

/** 每条断言：verify 通过返回 true；mutation 必须能让同一断言判红。 */
const CHECKS = [
  {
    id: 'copy-keys-exact',
    message: 'base / en_US 必须同名同存放五个缺失文案键，取值与 WebUI locales 逐字一致',
    verify: (s) => {
      const base = valuesOf(s.base);
      const en = valuesOf(s.en);
      for (const [key, [zh, english]] of Object.entries(COPY)) {
        if (base.get(key) !== zh || en.get(key) !== english) { return false; }
      }
      return true;
    },
    file: 'en', from: '"name": "desktop_plugin_maintenance_updating",\n      "value": "Updating"',
    to: '"name": "desktop_plugin_maintenance_updating",\n      "value": "Update now"'
  },
  {
    id: 'copy-placeholders',
    message: '新键占位符类型与顺序：仅 update_title 含 %1$s，且 base 与 en_US 的占位符序列一致',
    verify: (s) => {
      const base = valuesOf(s.base);
      const en = valuesOf(s.en);
      for (const key of Object.keys(COPY)) {
        const b = placeholders(base.get(key) ?? '');
        const e = placeholders(en.get(key) ?? '');
        const expected = key === 'desktop_plugin_maintenance_update_title' ? ['1'] : [];
        if (b.join(',') !== expected.join(',') || e.join(',') !== expected.join(',')) { return false; }
      }
      return true;
    },
    file: 'base', from: '"name": "desktop_plugin_maintenance_update_title",\n      "value": "更新 %1$s"',
    to: '"name": "desktop_plugin_maintenance_update_title",\n      "value": "更新 %2$s"'
  },
  {
    id: 'copy-en-no-cjk',
    message: 'en_US 中插件安装/维护相关文案不得残留中文（含新增五键）',
    verify: (s) => {
      const en = valuesOf(s.en);
      for (const [key, value] of en.entries()) {
        if (!/^desktop_plugin_(install|maintenance)_/u.test(key)) { continue; }
        if (CJK.test(value)) { return false; }
      }
      return true;
    },
    file: 'en', from: '"name": "desktop_plugin_install_edit",\n      "value": "Edit"',
    to: '"name": "desktop_plugin_install_edit",\n      "value": "编辑"'
  },
  {
    id: 'copy-usage-install-back',
    message: 'DesktopPluginInstallDialog：向导返回钮文案 pending→取消安装并返回编辑、否则→编辑；无障碍名 pending 同上、否则→返回编辑',
    verify: (s) => {
      const head = block(s.install, 'private WizardHead(');
      const label = block(s.install, 'private wizardBackLabel(');
      const aria = block(s.install, 'private wizardBackAria(');
      return head.length > 0 && hasAll(head, [
        'Text(this.wizardBackLabel()).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)',
        '.accessibilityText(this.wizardBackAria())'
      ]) && hasAll(label, [
        "if (this.installer.confirmed()) { return $r('app.string.desktop_plugin_install_cancel_short'); }",
        "return this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :",
        "$r('app.string.desktop_plugin_install_edit');"
      ]) && hasAll(aria, [
        "if (this.installer.confirmed()) { return $r('app.string.desktop_plugin_install_cancel_short'); }",
        "return this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :",
        "$r('app.string.desktop_plugin_install_back');"
      ]);
    },
    file: 'install', from: "Text(this.wizardBackLabel())", to: "Text(this.wizardBackAria())"
  },
  {
    id: 'copy-usage-install-finish',
    message: 'DesktopPluginInstallDialog：done 态整宽主钮使用「完成」（desktop_plugin_install_finish），不再复用「关闭」',
    verify: (s) => {
      const wide = block(s.install, 'private DoneWide(');
      return wide.length > 0 &&
        wide.includes("Button($r('app.string.desktop_plugin_install_finish'),") &&
        !wide.includes("desktop_plugin_install_close");
    },
    file: 'install', from: "$r('app.string.desktop_plugin_install_finish')", to: "$r('app.string.desktop_plugin_install_close')"
  },
  {
    id: 'copy-usage-update-title',
    message: 'DesktopPluginMaintenanceDialog：更新弹层标题使用「更新 {name}」并传入 model.title',
    verify: (s) => {
      const update = block(s.maintenance, 'private UpdateDialog(');
      return update.includes("Text($r('app.string.desktop_plugin_maintenance_update_title', this.model.title))") &&
        !update.includes("Text($r('app.string.desktop_plugin_maintenance_update'))");
    },
    file: 'maintenance', from: "$r('app.string.desktop_plugin_maintenance_update_title', this.model.title)",
    to: "$r('app.string.desktop_plugin_maintenance_update')"
  },
  {
    id: 'copy-usage-update-running',
    message: 'DesktopPluginMaintenanceDialog：更新运行中 footer 显示禁用 outline「正在更新」按钮（desktop_plugin_maintenance_updating）',
    verify: (s) => {
      const update = block(s.maintenance, 'private UpdateDialog(');
      return update.length > 0 && hasAll(update, [
        "if (this.model.phase === 'running') {",
        "Button($r('app.string.desktop_plugin_maintenance_updating'),",
        '{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })',
        ".key('desktopPluginMaintenanceUpdating').height(36)",
        '.enabled(false)'
      ]);
    },
    file: 'maintenance', from: "$r('app.string.desktop_plugin_maintenance_updating')",
    to: "$r('app.string.desktop_plugin_maintenance_check')"
  },
  {
    id: 'modal-remove-semantics',
    message: 'DesktopPluginMaintenanceDialog：卸载确认根必须有 ALERT_DIALOG 角色与标题无障碍名，同时保留视觉标题与描述',
    verify: (s) => {
      const remove = block(s.maintenance, 'private RemoveConfirmation(');
      return remove.length > 0 && hasAll(remove, [
        ".accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)",
        ".accessibilityText($r('app.string.desktop_plugin_remove_title', this.model.title))",
        "Text($r('app.string.desktop_plugin_remove_title', this.model.title)).key('desktopPluginRemoveTitle')",
        "Text($r('app.string.desktop_plugin_remove_description')).key('desktopPluginRemoveDescription')"
      ]);
    },
    file: 'maintenance', from: ".accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)",
    to: ".accessibilityRole(AccessibilityRoleType.DIALOG)"
  },
  {
    id: 'modal-update-semantics',
    message: 'DesktopPluginMaintenanceDialog：更新弹层根必须有 DIALOG 角色与「更新 {name}」标题无障碍名',
    verify: (s) => {
      const update = block(s.maintenance, 'private UpdateDialog(');
      return update.length > 0 && hasAll(update, [
        '.accessibilityRole(AccessibilityRoleType.DIALOG)',
        ".accessibilityText($r('app.string.desktop_plugin_maintenance_update_title', this.model.title))"
      ]) && !update.includes('ALERT_DIALOG');
    },
    file: 'maintenance', from: '.accessibilityRole(AccessibilityRoleType.DIALOG)',
    to: '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)'
  },
  {
    id: 'copy-kept-and-used',
    message: '既有键值不变，五个新键均在 .ets 中被实际引用（不新增无用键）',
    verify: (s) => {
      const base = valuesOf(s.base);
      const en = valuesOf(s.en);
      for (const [key, [zh, english]] of Object.entries(KEPT)) {
        if (base.get(key) !== zh || en.get(key) !== english) { return false; }
      }
      const all = s.install + '\n' + s.maintenance;
      for (const key of Object.keys(COPY)) {
        if (!all.includes(`app.string.${key}`)) { return false; }
      }
      return true;
    },
    file: 'base', from: '"name": "desktop_plugin_install_back",\n      "value": "返回编辑"',
    to: '"name": "desktop_plugin_install_back",\n      "value": "编辑"'
  }
];

function readAll() {
  const sources = {};
  for (const [key, file] of Object.entries(FILES)) {
    sources[key] = readFileSync(file, 'utf8');
  }
  return sources;
}

function failuresFor(sources) {
  const failures = [];
  for (const check of CHECKS) {
    let ok = false;
    try { ok = check.verify(sources) === true; } catch (_) { ok = false; }
    if (!ok) { failures.push(`[${check.id}] ${check.message}`); }
  }
  return failures;
}

for (const [label, file] of Object.entries(FILES)) {
  if (!existsSync(file)) {
    console.error(`缺少前置文件：${label} -> ${file}`);
    process.exit(3);
  }
}

const baseline = readAll();
const problems = failuresFor(baseline);

if (process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    console.error('基线本身不绿，先修源码再跑对照臂：');
    for (const message of problems) { console.error('  ✗ ' + message); }
    process.exit(1);
  }
  let failures = 0;
  for (const check of CHECKS) {
    const mutant = { ...baseline };
    const source = mutant[check.file];
    const changed = check.all ? source.split(check.from).join(check.to) : source.replace(check.from, check.to);
    if (changed === source) {
      failures += 1;
      console.log(`  ✗ 对照臂变异锚点不存在：${check.id}（${check.file} / ${check.from.split('\n')[0]}）`);
      continue;
    }
    mutant[check.file] = changed;
    const hit = failuresFor(mutant).some((message) => message.startsWith(`[${check.id}]`));
    if (!hit) {
      failures += 1;
      console.log(`  ✗ 对照臂没判红：${check.id}`);
    }
  }
  if (failures > 0) {
    console.log(`# 对照臂 ${CHECKS.length - failures}/${CHECKS.length} 通过`);
    process.exit(1);
  }
  console.log(`插件头精确文案 / Modal 语义门禁 self-test 通过（${CHECKS.length} 条断言，${CHECKS.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const message of problems) { console.error('  ✗ ' + message); }
  console.error(`插件头精确文案 / Modal 语义门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log(`插件头精确文案 / Modal 语义门禁通过：${CHECKS.length} 条断言（新键取值/占位符/英文无中文/使用点/Modal 角色与标题）。`);