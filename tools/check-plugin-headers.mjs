#!/usr/bin/env node
/**
 * 门禁：插件安装向导 / 维护更新弹层 / 市场详情的头部结构对齐（2026-12-16 第 3 轮，任务 5）。
 *
 * 【解决什么】上一轮（r2-plugin-wizard）已经钉住 `.wizard` 分段/内距、info 区、事实行、详情 gap、
 * 版本行与更新弹层主体，但仍有结构级头部差异没有门禁：
 *   1. 安装向导头部：WebUI `.wizardHead` 的返回/编辑钮 + 关闭 24×24，以及 `.wizardHero` 的 44×44
 *      状态图标槽 + 18/26/600 居中标题 + 13/20 副文；向导底部 `.wizardFoot` 左详情开关右动作组、
 *      动作高 32 radius-md、done 态整宽主按钮（高 40 radius-md）。
 *   2. 更新弹层（`versions.tsx` 标准 `Modal`）：header 关闭钮 28×28（运行中点击忽略而非消失）。
 *   3. 市场详情头部：WebUI `.detailHead` 的 48×48 图标框（0.5px border-l3、radius-lg、36px 默认图）
 *      + 标题行（20/28/500 标题 + Tag neutral 版本号，gap 8 可换行）+ `.crumb` 的旋转箭头。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:1445-1610` 与
 *     `PluginManagerPage.module.css:1171-1361`（`.wizard` / `.wizardHead` / `.wizardBack` / `.wizardClose`
 *     / `.wizardHero` / `.wizardIcon` / `.wizardTitle` / `.wizardSub` / `.wizardFoot` / `.detailsToggle`
 *     / `.footAction` / `.wide`）
 *   · `dsh-client-ui-plugin-manager/src/client/versions.tsx:413-484` 与
 *     `dsh-client-ui-primitives/src/client/Modal.module.css:33-151`（header 22/24/12、title 16/24/500、
 *     close 28×28 radius-sm、body margin-top 8 + 左右 24、卡片底距 24）
 *   · `dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:246-268` 与
 *     `DiscoverSection.module.css:242-286`（`.crumb` 12.5 tertiary + 旋转箭头、`.detailHead` gap 14、
 *     `.icon` 48×48/border 0.5 border-l3/radius-lg、`.titleRow` gap 8、`.detailTitle` 20/28/500）
 *   · `dsh-client-ui-primitives/src/client/Tag.module.css:5-43`（neutral 药丸 11/17/500、内距 1/8）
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
  detail: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets')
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
  // ── 安装向导头部（.wizardHead / .wizardBack / .wizardClose）────────────────────────────────
  {
    id: 'wizard-head',
    message: 'DesktopPluginInstallDialog：向导头部 WizardHead 必须是 min-height 24 的 space-between 行，左返回/编辑（15/22/600 + 14px 箭头）、右关闭 24×24 radius-S',
    verify: (s) => {
      const head = block(s.install, 'private WizardHead(');
      return head.length > 0 && hasAll(head, [
        'constraintSize({ minHeight: 24 })',
        '.justifyContent(FlexAlign.SpaceBetween)',
        'Image($r(\'app.media.dsh_browser_chevron_left_outline\')).width(14).height(14)',
        'Text(this.wizardBackLabel()).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)',
        'fontColor($r(\'sys.color.font_primary\'))',
        '.height(24).padding(0).borderRadius(Radius.XS)',
        'Image($r(\'app.media.dsh_dock_close\')).width(14).height(14)',
        '.width(24).height(24).padding(0).borderRadius(Radius.S)',
        'key(\'desktopPluginInstallClose\')'
      ]);
    },
    file: 'install', from: '.width(24).height(24).padding(0).borderRadius(Radius.S)', to: '.width(28).height(28).padding(0).borderRadius(Radius.S)'
  },
  {
    id: 'wizard-head-semantics',
    message: 'DesktopPluginInstallDialog：向导返回钮只在 stoppable（可取消 / failed / unknown / cancelled）时可点，busy 取消否则回到编辑；done 态隐藏返回钮',
    verify: (s) => {
      const head = block(s.install, 'private WizardHead(');
      const helper = block(s.install, 'private wizardBackEnabled(');
      const visible = block(s.install, 'private wizardBackVisible(');
      return hasAll(helper, ['return this.installer.canCancel()']) &&
        !s.install.includes("|| this.installer.phase === 'cancelled'") &&
        hasAll(visible, [
          "return this.installer.phase !== 'done' &&",
          '!(this.installer.confirmed() && !this.installer.busy());'
        ]) && hasAll(head, [
        'if (this.wizardBackVisible()) {',
        '.enabled(this.wizardBackEnabled())',
        'if (this.wizardBackEnabled()) {',
        'if (this.installer.busy()) { this.installer.cancel(); } else { this.installer.edit(); }'
      ]);
    },
    file: 'install', from: 'if (this.installer.busy()) { this.installer.cancel(); } else { this.installer.edit(); }', to: 'this.installer.edit();'
  },
  {
    id: 'wizard-hero',
    message: 'DesktopPluginInstallDialog：向导 Hero 为居中列 gap 10 / padding 8 0 4，44×44 图标槽内 28px 状态图标（loading / 成功 confirm / 失败 warning），标题 18/26/600、副文 13/20 secondary',
    verify: (s) => {
      const hero = block(s.install, 'private WizardHero(');
      return hero.length > 0 && hasAll(hero, [
        'Column({ space: 10 })',
        '.padding({ top: 8, bottom: 4 })',
        '.alignItems(HorizontalAlign.Center)',
        '.width(44).height(44).justifyContent(FlexAlign.Center)',
        'LoadingProgress().width(28).height(28).color($r(\'sys.color.font_secondary\'))',
        'Image($r(\'app.media.dsh_dock_check\')).width(28).height(28)',
        '.colorFilter($r(\'app.color.desktop_state_success_primary\'))',
        'Image($r(\'app.media.dsh_action_card_warning\')).width(28).height(28)',
        '.colorFilter($r(\'app.color.desktop_state_warn_primary\'))',
        'key(\'desktopPluginInstallPhase\').fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)',
        '.textAlign(TextAlign.Center)',
        '.fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20',
        '.fontColor($r(\'sys.color.font_secondary\')).textAlign(TextAlign.Center)'
      ]);
    },
    file: 'install', from: '.width(44).height(44).justifyContent(FlexAlign.Center)', to: '.width(40).height(40).justifyContent(FlexAlign.Center)'
  },
  {
    id: 'wizard-hero-order',
    message: 'DesktopPluginInstallDialog：向导阶段先渲染 WizardHero（标题/状态）再渲染 Identity（WebUI wizardHero 在 subject 卡之上）',
    verify: (s) => {
      const body = block(s.install, 'private Body(');
      const hero = body.indexOf('this.WizardHero()');
      const identity = body.indexOf('this.Identity()');
      return hero >= 0 && identity > hero && s.install.includes('if (this.wizardPhase()) { this.WizardHero() }');
    },
    file: 'install', from: 'if (this.wizardPhase()) { this.WizardHero() }\n        this.Identity()', to: 'this.Identity()\n        if (this.wizardPhase()) { this.WizardHero() }'
  },
  {
    id: 'wizard-foot',
    message: 'DesktopPluginInstallDialog：向导底部 WizardFoot 为 space-between 行（gap 12），左 DetailsToggle（13 secondary + 12px 箭头展开转 180°），右动作组',
    verify: (s) => {
      const foot = block(s.install, 'private WizardFoot(');
      const toggle = block(s.install, 'private DetailsToggle(');
      return foot.length > 0 && hasAll(foot, [
        'Row({ space: 12 })',
        '.justifyContent(FlexAlign.SpaceBetween)',
        'if (!this.installer.bundled) {',
        'this.DetailsToggle()',
        'this.WizardButtons()'
      ]) && hasAll(toggle, [
        'Row({ space: 4 })',
        'desktop_plugin_install_run_hide',
        'desktop_plugin_install_run_show',
        'Image($r(\'app.media.dsh_queue_chevron_down_outline\')).width(12).height(12)',
        '.rotate({ angle: this.installer.logDetailsOpen ? 180 : 0 })',
        '.fontSize(Fs.COMPACT).fontColor($r(\'sys.color.font_secondary\'))',
        '.key(\'desktopPluginInstallLogs\').height(24).padding(0).borderRadius(Radius.XS)'
      ]) && s.install.includes('this.WizardFoot()') &&
        s.install.includes('if (this.installer.phase === \'done\') { this.DoneWide() }');
    },
    file: 'install', from: 'Row({ space: 12 })', to: 'Row({ space: 8 })'
  },
  {
    id: 'wizard-actions',
    message: 'DesktopPluginInstallDialog：向导动作钮统一高 32 / radius-md（.footAction），只保留 cancel/recover/changeRegistry/retry（无后台继续/安装另一个），retry 为 primary 变体；done 态整宽主钮 100%×40 radius-md',
    verify: (s) => {
      const buttons = block(s.install, 'private WizardButtons(');
      const wide = block(s.install, 'private DoneWide(');
      const button32 = countOf(buttons, '.height(32).borderRadius(Radius.M)');
      return hasAll(buttons, [
        'key(\'desktopPluginInstallRecover\')',
        'key(\'desktopPluginInstallCancel\')',
        '.enabled(this.installer.canCancel())',
        'key(\'desktopPluginInstallChangeRegistry\')',
        'key(\'desktopPluginInstallRetry\')',
        "Button($r('app.string.desktop_plugin_install_retry_action'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
        "this.primaryFill('retry', true)"
      ]) && !buttons.includes('desktopPluginInstallHide') && !buttons.includes('desktopPluginInstallAnother') &&
        button32 >= 4 && hasAll(wide, [
        'this.installer.offersEnable()',
        'key(\'desktopPluginInstallEnable\').width(\'100%\').height(40).borderRadius(Radius.M)',
        'enabled(!this.installer.enabling)',
        'key(\'desktopPluginInstallDoneClose\').width(\'100%\').height(40).borderRadius(Radius.M)',
        '.onClick(this.onClose)'
      ]);
    },
    file: 'install', from: '.height(40).borderRadius(Radius.M)', to: '.height(36).borderRadius(Radius.M)', all: true
  },
  {
    id: 'install-modal-header-kept',
    message: 'DesktopPluginInstallDialog：非向导阶段（idle/checking/review/GitHub 恢复）仍是标准 Modal 头部：标题 16/24/500、关闭 28×28，FooterActions 保留',
    verify: (s) => {
      const header = block(s.install, 'private Header(');
      const footer = block(s.install, 'private FooterActions(');
      return hasAll(header, [
        'Text($r(\'app.string.desktop_plugin_install_add\')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500',
        '.width(28).height(28).padding(0).borderRadius(Radius.S)',
        '.padding(this.headerPadding())'
      ]) && hasAll(footer, ['this.GithubActions()', 'this.Buttons()']) &&
        block(s.install, 'private headerPadding(').includes('{ left: 24, right: 24, top: 22, bottom: 12 }');
    },
    file: 'install', from: '{ left: 24, right: 24, top: 22, bottom: 12 }', to: '{ left: 24, right: 24, top: 16, bottom: 12 }'
  },

  // ── 更新弹层头部关闭钮（标准 Modal）────────────────────────────────────────────────────────
  {
    id: 'update-header-frame',
    message: 'DesktopPluginMaintenanceDialog：更新弹层按标准 Modal 分段：header padding 22/24/12、标题 16/24/500、关闭钮 28×28 radius-S + 14px 图标',
    verify: (s) => {
      const update = block(s.maintenance, 'private UpdateDialog(');
      return update.length > 0 && hasAll(update, [
        '.padding({ left: 24, right: 24, top: 22, bottom: 12 })',
        'fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500',
        '.fontWeight(FontWeight.Medium).layoutWeight(1)',
        'Image($r(\'app.media.dsh_dock_close\')).width(14).height(14)',
        'key(\'desktopPluginMaintenanceHeaderClose\').width(28).height(28).padding(0).borderRadius(Radius.S)',
        'accessibilityText($r(\'app.string.a11y_close_plugin_maintenance\'))'
      ]);
    },
    file: 'maintenance', from: "key('desktopPluginMaintenanceHeaderClose').width(28).height(28)", to: "key('desktopPluginMaintenanceHeaderClose').width(24).height(24)"
  },
  {
    id: 'update-close-running-guard',
    message: 'DesktopPluginMaintenanceDialog：运行中关闭钮保持可见但点击无效（closeAllowed 仅在 phase !== running 为真），不能删掉运行中守卫',
    verify: (s) => {
      const guard = block(s.maintenance, 'private closeAllowed(');
      const update = block(s.maintenance, 'private UpdateDialog(');
      return guard.includes('return this.model.phase !== \'running\';') &&
        hasAll(update, [
          '.onClick((): void => { if (this.closeAllowed()) { this.onClose(); } }).hoverEffect(HoverEffect.Auto)'
        ]);
    },
    file: 'maintenance', from: '.onClick((): void => { if (this.closeAllowed()) { this.onClose(); } })', to: '.onClick(this.onClose)'
  },
  {
    id: 'update-body-footer-kept',
    message: 'DesktopPluginMaintenanceDialog：更新弹层 body gap 16 / margin-top 8 / 左右 24、footer 间隔 20 与卡片底距 24 不回退',
    verify: (s) => {
      const update = block(s.maintenance, 'private UpdateDialog(');
      return hasAll(update, [
        'Column({ space: 16 })',
        '.padding({ left: 24, right: 24 }).margin({ top: 8 })',
        '.padding({ left: 24, right: 24 }).margin({ top: 20 })',
        '.padding({ bottom: 24 })',
        '.key(\'desktopPluginMaintenanceDialog\').width(\'100%\')'
      ]);
    },
    file: 'maintenance', from: '.padding({ left: 24, right: 24 }).margin({ top: 8 })', to: '.padding({ left: 24, right: 24 })'
  },

  // ── 市场详情头部（.crumb / .detailHead / Tag）──────────────────────────────────────────────
  {
    id: 'detail-crumb',
    message: 'DesktopPluginMarketDetail：详情返回是 `.crumb` 形态（chevron-down 12px 旋转 90° + 12.5 tertiary 文案，gap 6），不丢 key/id',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, [
        'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {',
        'Row({ space: 6 })',
        'Image($r(\'app.media.dsh_queue_chevron_down_outline\')).width(12).height(12)',
        '.rotate({ angle: 90 }).colorFilter($r(\'sys.color.font_tertiary\'))',
        'Text($r(\'app.string.desktop_plugin_market_detail_back\')).fontSize(12.5) // token-exempt: WebUI .crumb 12.5',
        '.fontColor($r(\'sys.color.font_tertiary\'))',
        '.height(24).padding(0).borderRadius(Radius.XS)',
        '.key(DESKTOP_MARKET_DETAIL_BACK_ID)'
      ]);
    },
    file: 'detail', from: '.rotate({ angle: 90 }).colorFilter($r(\'sys.color.font_tertiary\'))', to: '.colorFilter($r(\'sys.color.font_tertiary\'))'
  },
  {
    id: 'detail-head-icon',
    message: 'DesktopPluginMarketDetail：详情头是 48×48 图标框（0.5px desktop_hairline_l3 描边、radius-lg），内为 36px 默认图 DesktopPluginArtwork + entry.icon/packageName',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, [
        'DesktopPluginArtwork({ icon: desktopPluginIcon(getString(this.entry, \'icon\') ?? \'\'),',
        'packageName: this.name() })',
        '.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)',
        '.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })',
        '.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)\n          .border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })'
      ]) && d.includes("import { DesktopPluginArtwork, desktopPluginIcon } from './DesktopPluginArtwork';");
    },
    file: 'detail', from: '.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)\n          .border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })', to: '.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)\n          .border({ width: 1, color: $r(\'app.color.workspace_border\') })'
  },
  {
    id: 'detail-head-title-tag',
    message: 'DesktopPluginMarketDetail：标题行 Flex 换行 gap 8（20/28/500 标题 + Tag neutral 版本号 11/17/500、padding 1/8、pill、bg-module-platform、label-secondary）',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, [
        'private presentedVersionLabel(): string {',
        'return marketPresentedVersion(this.entry, marketVersions(this.entry))?.version ?? \'\';',
        'Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,',
        'space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } })',
        'Text(this.title()).key(\'desktopPluginMarketDetailTitle\').fontSize(Fs.TITLE_L).lineHeight(28)',
        'Text(this.presentedVersionLabel()).key(\'desktopPluginMarketDetailVersionTag\')',
        '.fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17',
        '.fontWeight(FontWeight.Medium)',
        '.padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)',
        '.backgroundColor($r(\'app.color.composer_selector_fill\')).fontColor($r(\'sys.color.font_secondary\'))',
        "import { LengthMetrics } from '@kit.ArkUI';"
      ]);
    },
    file: 'detail', from: '.padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)', to: '.padding({ left: 6, right: 6, top: 0, bottom: 0 }).borderRadius(Radius.XS)'
  },
  {
    id: 'detail-head-meta-kept',
    message: 'DesktopPluginMarketDetail：meta 12/18 tertiary、图标 14 间距与已安装操作位保留（不回退头部既有结构）',
    verify: (s) => {
      const d = s.detail;
      return hasAll(d, [
        'Row({ space: 14 })',
        "if (this.title() !== this.name()) {",
        'Text(this.name()).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .meta 12/18',
        '.fontColor($r(\'sys.color.font_tertiary\'))',
        'DesktopMarketInstalledAction({ entry: this.entry, title: this.title()',
        '.layoutWeight(1).alignItems(HorizontalAlign.Start)'
      ]);
    },
    file: 'detail', from: 'Row({ space: 14 })', to: 'Row({ space: 12 })'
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
  console.log(`插件头部结构门禁 self-test 通过（${CHECKS.length} 条断言，${CHECKS.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const message of problems) { console.error('  ✗ ' + message); }
  console.error(`插件头部结构门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log(`插件头部结构门禁通过：${CHECKS.length} 条结构断言（安装向导头/Hero/底栏、更新弹层 header 关闭、市场详情图标/版本 Tag/crumb）。`);