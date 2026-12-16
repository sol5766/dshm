#!/usr/bin/env node
/**
 * 门禁：插件安装向导 / 市场确认弹层 / 市场详情 / 更新卸载弹层的结构残差。
 *
 * 【解决什么】`check-plugin-surface-visuals` 钉住了提示条、弹层宽度、圆角、页内距、卡片 hover 与
 * 版本图标，但安装向导的 `.wizard` 分段内距、标准 Modal 的 header/body/footer 框、市场确认与
 * 详情的 `.facts` 行（min-height 44 / padding 8 2 / 底部分隔线 0.5 border-l2 / 13-20 行）以及
 * 市场详情的 gap 16 与版本行列表化一直没有门禁。这些值回退后界面不会报错，只能把 WebUI 真源
 * 的关键取值钉进断言。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · `dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:242-246` `.detail{gap:16}`、
 *     :290-296 `.detailDescription{14/22;label-secondary}`、:298-318 `.detailSection{gap:12;margin-top:16}`
 *     与 `.sectionTitle{14/20/500}`、:324-357 `.facts div/dt/dd/code`、:385-392 `.versionRow` 列表行、
 *     :421-425 `.confirmHead{gap:14}`、:366-374 `.dialogBody{gap:12}`
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css:1171-1198` `.wizard`、
 *     :1224-1236 `.wizardClose`、:1245-1284 `.wizardHero`、:2214-2297 `.updateBody/.updateVersions/
 *     .updateText/.updateOutput/.updateSteps`
 *   · `dsh-client-ui-primitives/src/client/Modal.module.css:33-151`（padding 0 0 24、gap 20、
 *     header 22/24/12、title 16/24/500、close 28×28 radius-sm、body 8 + 左右 24、description 14/22、
 *     footer 底距 24）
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
  confirm: join(ROOT, 'entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets'),
  detail: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
  maintenance: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets'),
  fact: join(ROOT, 'entry/src/main/ets/desktop/DesktopMarketFactRow.ets'),
  pane: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginsPane.ets')
};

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

function countOf(text, needle) {
  return text.split(needle).length - 1;
}

/** 每条断言：verify 通过返回 true；mutation 必须能让同一断言判红。 */
const CHECKS = [
  // ── 共享事实行 `DesktopMarketFactRow`（WebUI `.facts div/dt/dd/code`）────────────────────
  {
    id: 'fact-geometry',
    message: 'DesktopMarketFactRow：事实行必须是 gap 16 / min-height 44 / padding 8 2 且两端对齐（.facts div）',
    verify: (s) => {
      const f = s.fact;
      return hasAll(f, ['Row({ space: 16 })', 'constraintSize({ minHeight: 44 })',
        'padding({ left: 2, right: 2, top: 8, bottom: 8 })', '.justifyContent(FlexAlign.SpaceBetween)']);
    },
    file: 'fact', from: 'minHeight: 44', to: 'minHeight: 40'
  },
  {
    id: 'fact-hairline',
    message: 'DesktopMarketFactRow：事实行底部必须有 0.5px desktop_hairline_l2 分隔线（.facts div border-bottom）',
    verify: (s) => block(s.fact, 'export struct DesktopMarketFactRow')
      .includes('.border({ width: { bottom: 0.5 }, color: $r(\'app.color.desktop_hairline_l2\') })'),
    file: 'fact', from: 'color: $r(\'app.color.desktop_hairline_l2\')', to: 'color: $r(\'app.color.workspace_border\')'
  },
  {
    id: 'fact-typography',
    message: 'DesktopMarketFactRow：标签 13/20 label-secondary、值 13/20 右对齐可断行（.facts dt/dd）',
    verify: (s) => {
      const f = s.fact;
      return hasAll(f, ['fontSize(Fs.COMPACT).lineHeight(20)',
        'Text(this.factLabel).fontSize(Fs.COMPACT).lineHeight(20)',
        '.fontColor($r(\'sys.color.font_secondary\')).flexShrink(0)',
        '.textAlign(TextAlign.End)', 'wordBreak(WordBreak.BREAK_ALL)']);
    },
    file: 'fact', from: '.textAlign(TextAlign.End)', to: '.textAlign(TextAlign.Start)', all: true
  },
  {
    id: 'fact-code-chip',
    message: 'DesktopMarketFactRow：code 值必须是 12px 等宽 + 2/6 内距 + 4 圆角 + bg-module-platform（.facts code）',
    verify: (s) => {
      const f = s.fact;
      return hasAll(f, ['else if (this.mono)', '.fontFamily(this.codeFamily)',
        'padding({ left: 6, right: 6, top: 2, bottom: 2 }).borderRadius(Radius.XS)',
        '.backgroundColor($r(\'app.color.composer_selector_fill\'))']);
    },
    file: 'fact', from: '.borderRadius(Radius.XS)', to: '.borderRadius(Radius.S)'
  },
  {
    id: 'fact-link',
    message: 'DesktopMarketFactRow：链接值必须可点击打开外链并用 link 语义色（.link）',
    verify: (s) => {
      const f = s.fact;
      return hasAll(f, ['openExternalUrl(this.factValue)', 'fontColor($r(\'app.color.desktop_state_business_primary\'))',
        'TextDecorationType.Underline', '.accessibilityText(this.factValue)']);
    },
    file: 'fact', from: 'openExternalUrl(this.factValue)', to: 'void this.factValue'
  },

  // ── 市场确认弹层（标准 Modal + 共享事实行）──────────────────────────────────────────────
  {
    id: 'confirm-shared-facts',
    message: 'DesktopMarketInstallConfirm：必须复用 DesktopMarketFactRow，保留 6 个事实键且不再自建 Fact 行',
    verify: (s) => {
      const c = s.confirm;
      return hasAll(c, ['DesktopMarketFactRow(', 'desktopMarketInstallConfirmAuthor',
        'desktopMarketInstallConfirmPackage', 'desktopMarketInstallConfirmRegistry',
        'desktopMarketInstallConfirmRepository', 'desktopMarketInstallConfirmCommit',
        'desktopMarketInstallConfirmDirectory']) && !c.includes('Text(label).fontSize');
    },
    file: 'confirm', from: 'desktopMarketInstallConfirmPackage', to: 'desktopMarketInstallConfirmPkg'
  },
  {
    id: 'confirm-modal-frame',
    message: 'DesktopMarketInstallConfirm：弹层必须是 Modal 框（header 22/24/12、body 8 + 左右 24、footer 间隔 20 底距 24）',
    verify: (s) => {
      const c = s.confirm;
      return hasAll(c, ['padding({ left: 24, right: 24, top: 22, bottom: 12 })',
        '.padding({ left: 24, right: 24 }).margin({ top: 8 })',
        '.padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })']);
    },
    file: 'confirm', from: 'top: 22, bottom: 12', to: 'top: 16, bottom: 12'
  },
  {
    id: 'confirm-head-icon',
    message: 'DesktopMarketInstallConfirm：确认头图标框 48×48、radius-lg(16)、0.5 border-l3、gap 14（.confirmHead/.icon）',
    verify: (s) => {
      const c = s.confirm;
      return hasAll(c, ['Row({ space: 14 })', '.width(48).height(48).borderRadius(Radius.L)',
        '.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })',
        'fontColor($r(\'sys.color.font_tertiary\'))']);
    },
    file: 'confirm', from: '.width(48).height(48)', to: '.width(36).height(36)'
  },
  {
    id: 'confirm-modal-title-close',
    message: 'DesktopMarketInstallConfirm：Modal 标题 16/24/500、关闭按钮 28×28 radius-sm（Modal.module.css）',
    verify: (s) => {
      const c = s.confirm;
      return hasAll(c, ['fontSize(Fs.TITLE_S).lineHeight(24)',
        '.width(28).height(28).padding(0).borderRadius(Radius.S)']);
    },
    file: 'confirm', from: '.width(28).height(28).padding(0)', to: '.width(34).height(34).padding(0)'
  },

  // ── 市场详情（gap 16 / 分区 12+16 / 版本行列表化 / 共享事实行）───────────────────────────
  {
    id: 'detail-gap',
    message: 'DesktopPluginMarketDetail：详情列 gap 16（.detail{gap:16}），分区标题与内容 gap 12 + margin-top 16',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, ['Column({ space: 16 })', 'Column({ space: 12 })',
        '.alignItems(HorizontalAlign.Start).margin({ top: 16 })']);
    },
    file: 'detail', from: 'Column({ space: 16 })', to: 'Column({ space: 12 })'
  },
  {
    id: 'detail-shared-facts',
    message: 'DesktopPluginMarketDetail：详情事实行必须复用 DesktopMarketFactRow 且不再保留自建 Fact 行',
    verify: (s) => {
      const d = s.detail;
      return d.includes('DesktopMarketFactRow(') && !d.includes('private Fact(') &&
        hasAll(d, ['desktopMarketDetailFactAuthor', 'desktopMarketDetailFactHomepage',
          'desktopMarketDetailFactSourceCode', 'desktopMarketDetailFactPackage',
          'desktopMarketDetailFactRegistry', 'desktopMarketDetailFactCommit',
          'desktopMarketDetailFactDirectory', 'desktopMarketDetailFactPluginIndex']);
    },
    file: 'detail', from: 'desktopMarketDetailFactPluginIndex', to: 'desktopMarketDetailFactIndex'
  },
  {
    id: 'detail-version-rows',
    message: 'DesktopPluginMarketDetail：版本行必须是列表行（padding 8/0、0.5 底部分隔线、无圆角面板卡）',
    verify: (s) => {
      const version = block(s.detail, 'private Version(');
      return version.length > 0 && hasAll(version, ['.padding({ top: 8, bottom: 8 })',
        '.border({ width: { bottom: 0.5 }, color: $r(\'app.color.desktop_hairline_l2\') })']) &&
        !version.includes('workspace_panel') && !version.includes('borderRadius');
    },
    file: 'detail', from: '.padding({ top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)',
    to: '.padding(10).borderRadius(Radius.M)'
  },
  {
    id: 'detail-typography',
    message: 'DesktopPluginMarketDetail：详情描述 14/22 secondary、分区标题 14/20/500、版本 meta 12/18 tertiary（DiscoverSection）',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, ['.fontSize(Fs.SECONDARY).lineHeight(22)', '.detailDescription 14/22',
        'Text($r(\'app.string.desktop_plugin_market_detail_versions\')).fontSize(Fs.SECONDARY).lineHeight(20)',
        'Text($r(\'app.string.desktop_plugin_source_title\')).fontSize(Fs.SECONDARY).lineHeight(20)',
        'lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .meta 12/18']);
    },
    file: 'detail', from: '.lineHeight(22) // token-exempt: .detailDescription 14/22',
    to: '.lineHeight(20) // token-exempt: .detailDescription 14/22'
  },
  {
    id: 'detail-error-token',
    message: 'DesktopPluginMarketDetail：加载错误文案必须取 desktop_state_error_primary（state-error-primary）',
    verify: (s) => s.detail.includes('desktop_state_error_primary') && !s.detail.includes('workspace_status_error'),
    file: 'detail', from: 'desktop_state_error_primary', to: 'workspace_status_error', all: true
  },

  // ── 安装向导（.wizard 分段 + 标准 Modal 分段）──────────────────────────────────────────
  {
    id: 'wizard-phase-frame',
    message: 'DesktopPluginInstallDialog：安装阶段走 `.wizard`（gap 16、padding 16 20 + 卡片底距 24），其余走 Modal，根节点不再统一 padding(18)',
    verify: (s) => {
      const i = s.install;
      return hasAll(i, ['private wizardPhase(): boolean', 'Column({ space: 16 })',
        '.padding({ left: 20, right: 20, top: 16, bottom: 24 })']) && !/\.padding\(18\)/.test(i);
    },
    file: 'install', from: '.padding({ left: 20, right: 20, top: 16, bottom: 24 })', to: '.padding(18)'
  },
  {
    id: 'wizard-footer-bottom',
    message: 'DesktopPluginInstallDialog：`.wizard` 分区承担卡片底距 24（padding bottom 24），且向导底部走 WizardFoot 而不是模态 FooterActions',
    verify: (s) => {
      const i = s.install;
      return i.includes('this.WizardFoot()') && i.includes('this.DetailsToggle()') &&
        countOf(i, '.padding({ left: 20, right: 20, top: 16, bottom: 24 })') === 1 &&
        i.includes('Column({ space: 16 })');
    },
    file: 'install', from: 'top: 16, bottom: 24', to: 'top: 16, bottom: 0'
  },
  {
    id: 'wizard-modal-frame',
    message: 'DesktopPluginInstallDialog：非向导阶段必须按标准 Modal 分段（header 22/24/12、body margin-top 8 + 左右 24、footer 间隔 20 底距 24）',
    verify: (s) => {
      const i = s.install;
      return hasAll(i, ['{ left: 24, right: 24, top: 22, bottom: 12 }',
        '.padding({ left: 24, right: 24 }).margin({ top: 8 })',
        '.padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })']);
    },
    file: 'install', from: 'top: 22, bottom: 12', to: 'top: 16, bottom: 12'
  },
  {
    id: 'wizard-header-chrome',
    message: 'DesktopPluginInstallDialog：Modal 标题 16/24/500 + 关闭 28×28；向导头部 WizardHead 返回 15/600 + 关闭 24×24；向导 Hero 标题 18/26/600（Modal / .wizardHead / .wizardHero）',
    verify: (s) => {
      const i = s.install;
      const head = block(i, 'private WizardHead(');
      const hero = block(i, 'private WizardHero(');
      return hasAll(i, ['Text($r(\'app.string.desktop_plugin_install_add\')).fontSize(Fs.TITLE_S).lineHeight(24)',
        '.width(28).height(28).padding(0).borderRadius(Radius.S)']) &&
        hasAll(head, ['.width(24).height(24).padding(0).borderRadius(Radius.S)',
          'constraintSize({ minHeight: 24 })', 'fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)',
          '.height(24).padding(0).borderRadius(Radius.XS)']) &&
        hasAll(hero, ['key(\'desktopPluginInstallPhase\').fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)',
          '.width(44).height(44).justifyContent(FlexAlign.Center)']);
    },
    file: 'install', from: '.width(24).height(24).padding(0).borderRadius(Radius.S)', to: '.width(34).height(34).padding(0).borderRadius(Radius.S)'
  },
  {
    id: 'install-error-token',
    message: 'DesktopPluginInstallDialog：注册表/安装错误文案必须取 desktop_state_error_primary（state-error-primary），并保留 .inputError 12/18',
    verify: (s) => {
      const i = s.install;
      return hasAll(i, ['fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .inputError 12/18',
        'desktop_state_error_primary']) && !i.includes('workspace_status_error');
    },
    file: 'install', from: 'desktop_state_error_primary', to: 'workspace_status_error', all: true
  },

  // ── 更新 / 卸载弹层 ─────────────────────────────────────────────────────────────────────
  {
    id: 'update-dialog-frame',
    message: 'DesktopPluginMaintenanceDialog：更新弹层是标准 Modal 分段（header 22/24/12 + 关闭 28×28、body gap 16 + margin-top 8 + 左右 24、卡片底距 24）',
    verify: (s) => {
      const m = s.maintenance;
      const update = block(m, 'private UpdateDialog(');
      return update.length > 0 && hasAll(update, ['Column({ space: 16 })',
        'fontSize(Fs.TITLE_S).lineHeight(24)',
        '.padding({ left: 24, right: 24, top: 22, bottom: 12 })',
        '.padding({ left: 24, right: 24 }).margin({ top: 8 })',
        '.padding({ bottom: 24 })',
        'key(\'desktopPluginMaintenanceHeaderClose\').width(28).height(28).padding(0).borderRadius(Radius.S)']);
    },
    file: 'maintenance', from: 'Column({ space: 16 })', to: 'Column({ space: 14 })'
  },
  {
    id: 'update-versions-card',
    message: 'DesktopPluginMaintenanceDialog：版本切换卡（padding 20/16、radius md、bg-module-platform、16/24 版本号）',
    verify: (s) => {
      const m = s.maintenance;
      return hasAll(m, ['.padding({ left: 16, right: 16, top: 20, bottom: 20 })',
        '.borderRadius(Radius.M).backgroundColor($r(\'app.color.composer_selector_fill\'))',
        'Text(this.model.fromVersion).fontSize(Fs.TITLE_S).lineHeight(24)',
        'Text(this.model.toVersion).fontSize(Fs.TITLE_S).lineHeight(24)']);
    },
    file: 'maintenance', from: 'top: 20, bottom: 20', to: 'top: 16, bottom: 16'
  },
  {
    id: 'update-steps-output',
    message: 'DesktopPluginMaintenanceDialog：步骤卡（gap 10、padding 12/16、13/20、panel 底）与输出卡（max-height 200、padding 10/12、11.5/16）',
    verify: (s) => {
      const m = s.maintenance;
      return hasAll(m, ['Row({ space: 10 })', '.padding({ left: 16, right: 16, top: 12, bottom: 12 })',
        '.constraintSize({ maxHeight: 200 })', '.fontSize(11.5).lineHeight(16)',
        '.padding({ left: 12, right: 12, top: 10, bottom: 10 })']);
    },
    file: 'maintenance', from: 'maxHeight: 200', to: 'maxHeight: 160'
  },
  {
    id: 'remove-modal-frame',
    message: 'DesktopPluginMaintenanceDialog：卸载确认是标准 Modal（header 22/24/12、标题 16/24/500、关闭 28×28、描述 14/22 primary、footer 底距 24）',
    verify: (s) => {
      const remove = block(s.maintenance, 'private RemoveConfirmation(');
      return remove.length > 0 && hasAll(remove, ['.padding({ left: 24, right: 24, top: 22, bottom: 12 })',
        '.width(28).height(28).padding(0).borderRadius(Radius.S)', 'lineHeight(22) // token-exempt: Modal .description 14/22',
        'fontColor($r(\'sys.color.font_primary\'))',
        '.padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })']);
    },
    file: 'maintenance', from: 'lineHeight(22) // token-exempt: Modal .description 14/22',
    to: 'lineHeight(21) // token-exempt: Modal .description 14/22'
  },
  {
    id: 'market-detail-code-family',
    message: 'DesktopPluginsPane：市场详情必须传入 codeFamily（事实行 code 值跟随系统等宽字体）',
    verify: (s) => s.pane.includes('localePreference: this.localePreference, codeFamily: this.codeFamily,') &&
      s.detail.includes("@Prop codeFamily: string = 'monospace';"),
    file: 'pane', from: 'localePreference: this.localePreference, codeFamily: this.codeFamily,',
    to: 'localePreference: this.localePreference,'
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
      console.log(`  ✗ 对照臂变异锚点不存在：${check.id}（${check.file} / ${check.from}）`);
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
  console.log(`插件向导 / 事实行 / 详情结构门禁 self-test 通过（${CHECKS.length} 条断言，${CHECKS.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const message of problems) { console.error('  ✗ ' + message); }
  console.error(`插件向导 / 事实行 / 详情结构门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log(`插件向导 / 事实行 / 详情结构门禁通过：${CHECKS.length} 条结构断言（共享事实行 / Modal 分段 /.wizard / 版本列表 / 更新卸载弹层）。`);