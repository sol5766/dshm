#!/usr/bin/env node
/**
 * 门禁：第 6 轮插件安装弹层 / 市场详情深度对齐（2026-12-17，任务 11）。
 *
 * 【解决什么】锁定本轮按随包 WebUI 落地的结构与文案，防止回退到旧实现：
 *   1. 安装弹层 idle/checking：Modal description（标题下 14/22 左右 24）+ 输入区无可见标签
 *      （aria 为「包名或地址」/镜像态「插件包名」、placeholder、40 高 / radius-md / bg-layer-3 /
 *      0.5 边框聚焦与错误着色）、模板提示与本地化校验句、optionsRow 双折叠入口（引导 / 安装源浮层，
 *      默认都收起，不再常驻输入框或 bindMenu）、折叠引导面板（示例填充）、安装源浮层（单选 + 自定义 +
 *      提示/错误）、底栏安全披露卡 + 全宽 primary「安装 / 正在检查…」。
 *   2. 安装弹层 review / GitHub 恢复：确认标题「安装插件」、GitHub 恢复描述移到 Modal description 槽、
 *      底栏 outline 关闭 + primary 安装（无返回编辑钮）。
 *   3. 安装向导：8 个阶段标题键、取消文案、close/back 无障碍名、去掉「后台继续」「安装另一个」、
 *      failed 底栏 outline 更换安装源 + primary 重试、done 整宽 primary「立即启用 / 完成」。
 *   4. 市场详情：事实行顺序（作者 / 主页 / 源码 + repository.directory `<code>` / 源码事实 /
 *      发布时间 / 插件索引）、源码与索引标签新键；版本行标题行（版本号 + 推荐/预发布/已安装/不兼容 Tag）
 *      与 meta（兼容取发布日期 medium，否则豁免或不兼容句）；动作 accepted && update / status not-installed；
 *      头部固定渲染入口动作（未安装 outline 安装，不兼容禁用并在无障碍名给出原因）；另在
 *      DesktopMarketFactRow 增加可选 linkCode 代码后缀。
 *   5. 资源：本轮新增 53 个 base / en_US 同名键，占位符一致、英文无中文，关键值逐字对齐 WebUI locales。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:1206-1359,1445-1610`、
 *     `PluginManagerPage.module.css`（.installBody/.installField/.optionsRow/.guideToggle/.registryToggle/
 *     .guide/.registry/.installFooter/.wizard*）、`locales.ts:79-119`
 *   · `dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:80-325`、`DiscoverSection.module.css`
 *   · `dsh-client-ui-primitives/src/client/Modal.module.css:70-151`、`Tag.module.css`
 *
 * 每条断言带 `--self-test` 变异体，证明回退会被判红。退出码：0 通过；1 失败；3 前置文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  install: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets'),
  detail: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
  fact: join(ROOT, 'entry/src/main/ets/desktop/DesktopMarketFactRow.ets'),
  base: join(ROOT, 'entry/src/main/resources/base/element/string.json'),
  en: join(ROOT, 'entry/src/main/resources/en_US/element/string.json')
};

const NEW_KEYS = [
  'desktop_plugin_install_description', 'desktop_plugin_install_spec_label', 'desktop_plugin_install_spec_placeholder',
  'desktop_plugin_install_git_template_hint', 'desktop_plugin_install_path_template_hint',
  'desktop_plugin_install_guide_toggle', 'desktop_plugin_install_guide_hide', 'desktop_plugin_install_guide_id_title',
  'desktop_plugin_install_guide_id_example', 'desktop_plugin_install_guide_id_hint',
  'desktop_plugin_install_guide_example_label', 'desktop_plugin_install_guide_fill',
  'desktop_plugin_install_guide_fill_aria', 'desktop_plugin_install_guide_safety',
  'desktop_plugin_install_upgrade_notice', 'desktop_plugin_install_run', 'desktop_plugin_install_checking',
  'desktop_plugin_install_confirm_title', 'desktop_plugin_install_problem_invalid',
  'desktop_plugin_install_problem_installed', 'desktop_plugin_install_problem_shipped',
  'desktop_plugin_install_problem_not_found', 'desktop_plugin_install_problem_not_package',
  'desktop_plugin_install_problem_not_bundle', 'desktop_plugin_install_problem_network',
  'desktop_plugin_install_problem_unknown', 'desktop_plugin_install_phase_starting',
  'desktop_plugin_install_phase_running', 'desktop_plugin_install_phase_applying',
  'desktop_plugin_install_phase_cancelling', 'desktop_plugin_install_phase_unconfirmed',
  'desktop_plugin_install_phase_unknown', 'desktop_plugin_install_phase_done', 'desktop_plugin_install_phase_failed',
  'desktop_plugin_install_close_cancels', 'desktop_plugin_install_cancel_run', 'desktop_plugin_install_retry_action',
  'desktop_plugin_install_enable_now', 'desktop_plugin_market_fact_published', 'desktop_plugin_market_fact_market',
  'desktop_plugin_market_fact_source_code', 'desktop_plugin_market_version_recommended',
  'desktop_plugin_market_version_prerelease', 'desktop_plugin_market_version_installed',
  'desktop_plugin_market_version_incompatible', 'desktop_plugin_market_version_exempted_tag',
  'desktop_plugin_market_version_meta_exempted', 'desktop_plugin_market_version_meta_incompatible',
  'desktop_plugin_market_entry_install_title', 'desktop_plugin_market_entry_install_version_title',
  'desktop_plugin_market_no_compatible', 'desktop_plugin_registry_custom_hint'
];

const EXPECTED_COPY = {
  desktop_plugin_install_description: ['输入插件的包名、GitHub 仓库地址或本地目录路径。',
    "Enter the plugin's package name, GitHub repository address, or local directory path."],
  // 2026-12-17（第 9 轮 R9-7）：用户可见资源按 check-brand-surface 把 DeepSeek Harness 统一替换为
  // 本应用品牌名 DSHM；WebUI 真源 locales.ts:92/405 原文为 DeepSeek Harness，品牌替换后此处同步。
  desktop_plugin_install_guide_safety: ['请确认插件来源可信。插件在本机以你的权限运行，来源不明的插件可能损坏 DSHM，或读取和泄露你的数据。',
    'Install only plugins you trust: they run with your permissions and can damage DSHM or leak your data.'],
  desktop_plugin_install_upgrade_notice: ['按需安装的官方插件会在版本与 DSH 不同时提供“更新”。其他插件请先卸载再安装新版。',
    'On-demand official plugins offer Update when their version differs from DSH. To update other plugins, uninstall and reinstall them.'],
  desktop_plugin_install_run: ['安装', null],
  desktop_plugin_install_checking: ['正在检查…', null],
  desktop_plugin_install_confirm_title: ['安装插件', 'Install plugin'],
  desktop_plugin_install_phase_failed: ['插件安装失败', 'The plugin could not be installed'],
  desktop_plugin_install_phase_done: ['已安装', 'Installed'],
  desktop_plugin_install_enable_now: ['立即启用', null],
  desktop_plugin_install_retry_action: ['重试', 'Retry'],
  desktop_plugin_install_close_cancels: ['取消安装并关闭', 'Cancel install and close'],
  desktop_plugin_market_no_compatible: ['没有与当前 DSH %1$s 兼容的版本', 'No version is compatible with DSH %1$s'],
  desktop_plugin_install_problem_invalid: ['无法识别这个包名或地址：%1$s', null]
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

function placeholders(value) {
  return (value.match(/%\d+\$s/g) ?? []).sort().join(',');
}

function parseStrings(raw) {
  const parsed = JSON.parse(raw);
  const map = new Map();
  for (const entry of parsed.string ?? []) { map.set(entry.name, entry.value); }
  return map;
}

const CHECKS = [
  // ── 安装弹层 idle/checking ───────────────────────────────────────────────────────────────
  {
    id: 'install-idle-description',
    message: '安装弹层：idle 且非 mirrorRecovery 时在标题下渲染 14/22 左右 24 的说明（Modal .description），mirrorRecovery 仅留包名输入',
    verify: (s) => {
      const d = block(s.install, 'private Description(');
      return d.length > 0 && hasAll(d, [
        "Text($r('app.string.desktop_plugin_install_description')).key('desktopPluginInstallDescription')",
        ".width('100%').padding({ left: 24, right: 24 })",
        '.fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22',
        "fontColor($r('sys.color.font_primary'))"
      ]) && s.install.includes('return this.idleForm() && !this.installer.mirrorRecovery;') &&
        s.install.includes('if (this.showDescription()) {\n            this.Description()');
    },
    file: 'install', from: '.width(\'100%\').padding({ left: 24, right: 24 })', to: '.width(\'100%\').padding({ left: 16, right: 16 })'
  },
  {
    id: 'install-idle-input',
    message: '安装弹层：输入区无可见标签，aria 用 spec_label/github_package_label，placeholder 用 spec_placeholder，40 高 / radius-md / bg-layer-3 / 聚焦 1px 业务色、错误 0.5px 错误色、常态 0.5px hairline_l4 边框；下方模板提示与错误提示句',
    verify: (s) => {
      const input = block(s.install, 'private Input(');
      const feedback = block(s.install, 'private InputFeedback(');
      return input.length > 0 && feedback.length > 0 && hasAll(input, [
        "placeholder: $r('app.string.desktop_plugin_install_spec_placeholder')",
        '.width(\'100%\').height(40).padding({ left: 14, right: 14 })',
        '.borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_surface_layer3\'))',
        '.fontSize(Fs.COMPACT).fontColor($r(\'sys.color.font_primary\'))',
        // 焦点态（无错误）描边 1px business-primary；错误态保持 0.5px error-primary。
        "border({ width: this.inputFocused && !this.installer.hasProblem() ? 1 : 0.5,\n        color: this.installer.hasProblem() ?\n          $r('app.color.desktop_state_error_primary') :\n          this.inputFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })",
        "$r('app.string.desktop_plugin_install_spec_label'))"
      ]) && !input.includes("Text($r('app.string.desktop_plugin_install_spec_label'))") && hasAll(feedback, [
        "Text(this.inputProblemText()).key(this.errorKey('desktopPluginInstallInputError', this.inputProblemText()))",
        ".fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .inputError 12/18",
        "Text(this.templateHint() ?? '').key('desktopPluginInstallTemplateHint')"
      ]) && s.install.includes("desktop_plugin_install_git_template_hint") &&
        s.install.includes("desktop_plugin_install_path_template_hint");
    },
    file: 'install', from: "placeholder: $r('app.string.desktop_plugin_install_spec_placeholder')", to: "placeholder: $r('app.string.desktop_plugin_install_spec')",
    mutants: [
      { file: 'install', from: "placeholder: $r('app.string.desktop_plugin_install_spec_placeholder')", to: "placeholder: $r('app.string.desktop_plugin_install_spec')" },
      { file: 'install', from: "this.inputFocused ? $r('app.color.desktop_state_business_primary')", to: "this.inputFocused ? $r('app.color.desktop_hairline_l3')" },
      { file: 'install', from: "$r('app.color.desktop_state_error_primary') :\n          this.inputFocused ? $r('app.color.desktop_state_business_primary')", to: "$r('app.color.desktop_state_warn_primary') :\n          this.inputFocused ? $r('app.color.desktop_state_business_primary')" },
      { file: 'install', from: 'width: this.inputFocused && !this.installer.hasProblem() ? 1 : 0.5,', to: 'width: 0.5,' }
    ]
  },
  {
    id: 'install-idle-options',
    message: '安装弹层：optionsRow 左引导折叠开关、右「安装源 + 当前源」开关；安装源默认隐藏于 bindPopup 浮层（无 bindMenu，无常驻输入框）',
    verify: (s) => {
      const options = block(s.install, 'private OptionsRow(');
      return options.length > 0 && hasAll(options, [
        "key('desktopPluginInstallGuideToggle')",
        "desktop_plugin_install_guide_toggle",
        "desktop_plugin_install_guide_hide",
        "key('desktopPluginInstallRegistryOptions')",
        "Text($r('app.string.desktop_plugin_registry_label')).fontSize(12.5)",
        "key('desktopPluginInstallSelectedRegistry')",
        '.bindPopup(this.registryMenuOpen, {',
        'builder: this.RegistryPanel(),',
        'placement: Placement.BottomRight,',
        'systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,',
        '.height(28).padding({ left: 10, right: 8 }).borderRadius(Radius.M)'
      ]) && !s.install.includes('bindMenu') && !s.install.includes('registryActions()') &&
        s.install.includes('@State private guideOpen: boolean = false;') &&
        s.install.includes('if (this.guideOpen) { this.GuidePanel() }');
    },
    file: 'install', from: '.bindPopup(this.registryMenuOpen, {', to: '.bindMenu(this.registryMenuOpen, {'
  },
  {
    id: 'install-idle-guide',
    message: '安装弹层：折叠引导面板含 npm 包名示例（标题/提示/示例/填入示例按钮与 aria），填入示例写回 spec 并清错误',
    verify: (s) => {
      const guide = block(s.install, 'private GuidePanel(');
      const fill = block(s.install, 'private fillExample(');
      return guide.length > 0 && fill.length > 0 && hasAll(guide, [
        "key('desktopPluginInstallGuide')",
        'desktop_plugin_install_guide_id_title',
        'desktop_plugin_install_guide_id_hint',
        'desktop_plugin_install_guide_example_label',
        'desktop_plugin_install_guide_id_example',
        "key('desktopPluginInstallGuideFill')",
        "Button($r('app.string.desktop_plugin_install_guide_fill'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })",
        "accessibilityText($r('app.string.desktop_plugin_install_guide_fill_aria', this.exampleText()))",
        '.padding({ left: 14, right: 14, top: 8, bottom: 8 }).borderRadius(Radius.L)',
        "backgroundColor($r('app.color.desktop_surface_layer1'))"
      ]) && hasAll(fill, ['this.installer.spec = this.exampleText();', 'this.clearInputProblem();']);
    },
    file: 'install', from: "key('desktopPluginInstallGuideFill')", to: "key('desktopPluginInstallGuideFillOld')"
  },
  {
    id: 'install-registry-panel',
    message: '安装弹层：安装源浮层为单选列表（默认/官方/镜像/自定义 + 主机提示）+ 自定义地址输入（32 高）+ registry_invalid / registry_custom_hint 文案，点选/输入走既有安装源 API',
    verify: (s) => {
      const panel = block(s.install, 'private RegistryPanel(');
      return panel.length > 0 && hasAll(panel, [
        'ForEach(this.installer.registries,',
        "group: 'desktopPluginInstallRegistryGroup'",
        '.checked(this.installer.registryIsSelected(registry))',
        'this.installer.chooseRegistry(registry)',
        '.checked(this.installer.registryCustom)',
        'this.installer.chooseCustomRegistry()',
        "key('desktopPluginInstallRegistry')",
        "placeholder: $r('app.string.desktop_plugin_registry_placeholder')",
        '.height(32).padding({ left: 10, right: 10 }).margin({ left: 26 })',
        "this.installer.setRegistry(value)",
        "key('desktopPluginInstallInvalidRegistry')",
        "desktop_plugin_registry_custom_hint",
        '.width(this.registryPopupWidth).padding(8).borderRadius(Radius.L)',
        "backgroundColor($r('app.color.desktop_surface_layer2'))"
      ]);
    },
    file: 'install', from: "desktop_plugin_registry_custom_hint", to: "desktop_plugin_registry_missing_hint"
  },
  {
    id: 'install-idle-footer',
    message: '安装弹层：idle 底栏 = 安全披露卡（warn 底 + 14 图标 + 来源可信/升级提示两行）+ 全宽 primary 40 高「安装 / 正在检查…」，无可点条件 phase=idle 且输入非空',
    verify: (s) => {
      const footer = block(s.install, 'private IdleFooter(');
      return footer.length > 0 && hasAll(footer, [
        'Column({ space: 20 })',
        "key('desktopPluginInstallSafety')",
        'desktop_plugin_install_guide_safety',
        'desktop_plugin_install_upgrade_notice',
        'Image($r(\'app.media.dsh_action_card_warning\')).width(14).height(14)',
        "backgroundColor($r('app.color.desktop_surface_warn_tertiary'))",
        "key('desktopPluginInstallInspect').width('100%').height(40).borderRadius(Radius.M)",
        "this.installer.phase === 'checking' ? $r('app.string.desktop_plugin_install_checking') :\n            $r('app.string.desktop_plugin_install_run')",
        '.enabled(this.installer.phase === \'idle\' && this.installer.spec.trim().length > 0)',
        '.onClick((): void => { if (this.installer.phase === \'idle\') { this.installer.inspect(); } })'
      ]);
    },
    file: 'install', from: "key('desktopPluginInstallSafety')", to: "key('desktopPluginInstallSafetyOld')"
  },
  {
    id: 'install-modal-flow',
    message: '安装弹层：review 标题「安装插件」，关闭钮 aria 运行中为「取消安装并关闭」；底栏按 GitHub 恢复 / idle 表单 / 审核确认分流',
    verify: (s) => {
      const header = block(s.install, 'private Header(');
      const footer = block(s.install, 'private FooterActions(');
      return hasAll(header, [
        "desktop_plugin_install_confirm_title",
        "desktop_plugin_install_add')).fontSize(Fs.TITLE_S).lineHeight(24)",
        "this.installer.canCancel() ? $r('app.string.desktop_plugin_install_close_cancels') :\n          $r('app.string.desktop_plugin_install_close')"
      ]) && hasAll(footer, [
        'if (this.installer.canRecoverGithub()) {\n      this.GithubActions()',
        '} else if (this.idleForm()) {\n      this.IdleFooter()',
        '} else {\n      this.Buttons()'
      ]);
    },
    file: 'install', from: "desktop_plugin_install_confirm_title", to: "desktop_plugin_install_confirm_old"
  },
  {
    id: 'install-confirm-footer',
    message: '安装确认底栏：outline 关闭 + primary 安装（key desktopPluginInstallConfirm，enabled !catalogChecking；refused 用重试文案），无「返回编辑/确认安装」旧动作',
    verify: (s) => {
      const buttons = block(s.install, 'private Buttons(');
      return buttons.length > 0 && hasAll(buttons, [
        "key('desktopPluginInstallCloseFooter')",
        "Button(this.installer.refused() ? $r('app.string.desktop_plugin_install_retry_action') :\n        $r('app.string.desktop_plugin_install_run'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
        "key('desktopPluginInstallConfirm').height(36).borderRadius(Radius.M).defaultFocus(true)",
        "backgroundColor(this.primaryFill('confirm'",
        '.enabled(!this.installer.catalogChecking)',
        '.onClick((): void => { this.installer.start(); })'
      ]) && !buttons.includes('desktop_plugin_install_back') && !buttons.includes('desktop_plugin_install_cancel_and_edit');
    },
    file: 'install', from: '.enabled(!this.installer.catalogChecking)', to: '.enabled(true)'
  },
  {
    id: 'install-github-description',
    message: 'GitHub 恢复弹层：说明放 Modal description 槽（左右 24、14/22），不渲染表单正文；底栏保持取消 + 使用镜像',
    verify: (s) => {
      const recovery = block(s.install, 'private GithubRecovery(');
      const actions = block(s.install, 'private GithubActions(');
      return recovery.length > 0 && hasAll(recovery, [
        ".width('100%').padding({ left: 24, right: 24 })",
        '.fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22',
        "key('desktopPluginInstallGithubRecovery')"
      ]) && !recovery.includes('MirrorPackageGuide') && hasAll(actions, [
        "key('desktopPluginInstallGithubCancel')",
        "key('desktopPluginInstallUseMirror')",
        'this.installer.recoverGithub();'
      ]);
    },
    file: 'install', from: ".width('100%').padding({ left: 24, right: 24 })\n      .fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22\n      .fontColor($r('sys.color.font_primary')).key('desktopPluginInstallGithubRecovery')", to: ".key('desktopPluginInstallGithubRecovery')"
  },
  // ── 安装向导 ─────────────────────────────────────────────────────────────────────────────
  {
    id: 'install-phase-titles',
    message: '安装向导：阶段标题按 WebUI SCREEN_TITLE_KEYS（starting/running/applying/cancelling/unconfirmed/unknown/done/failed），bundled 特例与既有 cancelled 保留',
    verify: (s) => {
      const titles = block(s.install, 'private phaseTitle(');
      return titles.length > 0 && hasAll(titles, [
        "desktop_plugin_install_bundled_title",
        "case 'starting': return $r('app.string.desktop_plugin_install_phase_starting');",
        "case 'running': return $r('app.string.desktop_plugin_install_phase_running');",
        "case 'applying': return $r('app.string.desktop_plugin_install_phase_applying');",
        "case 'cancelling': return $r('app.string.desktop_plugin_install_phase_cancelling');",
        "case 'unconfirmed': return $r('app.string.desktop_plugin_install_phase_unconfirmed');",
        "case 'unknown': return $r('app.string.desktop_plugin_install_phase_unknown');",
        "case 'failed': return $r('app.string.desktop_plugin_install_phase_failed');",
        "case 'cancelled': return $r('app.string.desktop_plugin_install_cancelled');",
        "default: return $r('app.string.desktop_plugin_install_phase_done');"
      ]);
    },
    file: 'install', from: "case 'running': return $r('app.string.desktop_plugin_install_phase_running');", to: "case 'running': return $r('app.string.desktop_plugin_install_installing');"
  },
  {
    id: 'install-wizard-buttons-deep',
    message: '安装向导：底栏无「后台继续/安装另一个」，取消文案在 cancelling 用 phase_cancelling、否则 cancel_run；failed=outline 更换安装源 + primary 重试；done 整宽 primary「立即启用 / 完成」；close/back aria 随可取消性切换',
    verify: (s) => {
      const buttons = block(s.install, 'private WizardButtons(');
      const wide = block(s.install, 'private DoneWide(');
      const head = block(s.install, 'private WizardHead(');
      return buttons.length > 0 && !buttons.includes('desktopPluginInstallHide') &&
        !buttons.includes('desktopPluginInstallAnother') && hasAll(buttons, [
        "this.installer.phase === 'cancelling' ? $r('app.string.desktop_plugin_install_phase_cancelling') :\n          $r('app.string.desktop_plugin_install_cancel_run')",
        "Button($r('app.string.desktop_plugin_install_retry_action'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
        "this.primaryFill('retry', true)",
        "key('desktopPluginInstallChangeRegistry')",
        "Button($r('app.string.desktop_plugin_registry_change'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })"
      ]) && hasAll(wide, [
        "Button($r('app.string.desktop_plugin_install_enable_now'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
        "key('desktopPluginInstallDoneClose')",
        "this.primaryFill('enable', !this.installer.enabling)"
      ]) && !wide.includes('desktop_plugin_install_another') && hasAll(head, [
        "this.wizardBackVisible()",
        "this.wizardBackLabel()",
        "this.wizardBackAria()",
        "this.installer.canCancel() ? $r('app.string.desktop_plugin_install_close_cancels') :\n          $r('app.string.desktop_plugin_install_close')"
      ]) && s.install.includes("desktop_plugin_install_cancel_short") &&
        s.install.includes("desktop_plugin_install_cancel_and_edit") &&
        s.install.includes("desktop_plugin_install_back");
    },
    file: 'install', from: "key('desktopPluginInstallChangeRegistry')", to: "key('desktopPluginInstallHide')"
  },
  {
    id: 'install-problem-mapping',
    message: '安装弹层：校验句按 WebUI installProblem* 句式本地化（installed/shipped/not_bundle/not_package/not_found/network/invalid/unknown），保留 Host 原文兜底 problemText()',
    verify: (s) => {
      const map = block(s.install, 'private inputProblemText(');
      return map.length > 0 && hasAll(map, [
        "desktop_plugin_install_problem_installed",
        "desktop_plugin_install_problem_shipped",
        "this.fillTemplate($r('app.string.desktop_plugin_install_problem_not_bundle'), raw)",
        "desktop_plugin_install_problem_not_package",
        "desktop_plugin_install_problem_not_found",
        "desktop_plugin_install_problem_network",
        "this.fillTemplate($r('app.string.desktop_plugin_install_problem_invalid'), raw)",
        "this.fillTemplate($r('app.string.desktop_plugin_install_problem_unknown'), raw)",
        'if (raw === \'\') { return this.problemText(); }'
      ]) && s.install.includes('private problemText(): ResourceStr {') &&
        s.install.includes("if (problem !== '') { return problem; }") &&
        s.install.includes('return this.installer.problemFallback ?? \'\';');
    },
    file: 'install', from: "this.fillTemplate($r('app.string.desktop_plugin_install_problem_invalid'), raw)", to: "this.fillTemplate($r('app.string.desktop_plugin_install_problem_unknown'), raw)"
  },
  // ── 市场详情 ─────────────────────────────────────────────────────────────────────────────
  {
    id: 'market-fact-published-directory',
    message: '市场详情：事实行含发布时间（long 日期）与源码链接后的 repository.directory `<code>`（DesktopMarketFactRow.linkCode）',
    verify: (s) => {
      const row = block(s.fact, 'export struct DesktopMarketFactRow');
      return hasAll(s.detail, [
        "desktop_plugin_market_fact_published",
        "factKey: 'desktopMarketDetailFactPublished'",
        "linkCode: getString(getRecord(this.entry, 'repository'), 'directory') ?? ''"
      ]) && hasAll(row, [
        '@Prop linkCode: string = \'\';',
        'if (this.linkCode) {',
        "Text(this.linkCode).key(this.factKey + 'Code')",
        "fontSize(Fs.CAPTION).lineHeight(20) // token-exempt: WebUI .facts code 12/20",
        'borderRadius(DESKTOP_RADIUS_XS)',
        "backgroundColor($r('app.color.composer_selector_fill'))"
      ]);
    },
    file: 'detail', from: "linkCode: getString(getRecord(this.entry, 'repository'), 'directory') ?? ''", to: "linkCode: ''"
  },
  {
    id: 'market-fact-labels',
    message: '市场详情：源码/索引标签用新的「源代码」「插件索引」键，desktopMarketDetailFactPluginIndex 值优先 listing.title（WebUI factMarket），缺失时退回 source URL',
    verify: (s) => hasAll(s.detail, [
      "desktop_plugin_market_fact_source_code",
      "factKey: 'desktopMarketDetailFactSourceCode'",
      "desktop_plugin_market_fact_market",
      "factValue: this.listingTitle || this.source, factKey: 'desktopMarketDetailFactPluginIndex'"
    ]),
    file: 'detail', from: "desktop_plugin_market_fact_source_code", to: "desktop_plugin_market_detail_repository'\n              , "
  },
  {
    id: 'market-version-tags',
    message: '市场详情版本行：标题行同排版本号 + 推荐(info)/预发布(neutral)/已安装(success)/不兼容或豁免(warning) 药丸 Tag；预发布判定去掉 build 元数据',
    verify: (s) => {
      const version = block(s.detail, 'private Version(');
      const tag = block(s.detail, 'private VersionTag(');
      return hasAll(s.detail, [
        'function marketPrerelease(version: string): boolean {\n  return version.split(\'+\')[0].includes(\'-\');',
        'private VersionTag(label: Resource, tone: string) {',
        '.padding({ left: 8, right: 8, top: 1, bottom: 1 })',
        '.borderRadius(Radius.PILL)'
      ]) && hasAll(tag, [
        "tone === 'info' ? $r('app.color.desktop_state_business_primary')",
        "tone === 'success' ? $r('app.color.desktop_state_success_primary')",
        "tone === 'warning' ? $r('app.color.desktop_state_warn_primary')",
        "fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17"
      ]) && hasAll(version, [
        'Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,',
        "desktop_plugin_market_version_recommended'), 'info')",
        "desktop_plugin_market_version_prerelease'), 'neutral')",
        "desktop_plugin_market_version_installed'), 'success')",
        "desktop_plugin_market_version_exempted_tag') :\n              $r('app.string.desktop_plugin_market_version_incompatible'), 'warning')"
      ]);
    },
    file: 'detail', from: 'return version.split(\'+\')[0].includes(\'-\');', to: 'return version.includes(\'-\');'
  },
  {
    id: 'market-version-meta-actions',
    message: '市场详情版本行：兼容取发布日期 medium、否则豁免句或不兼容句（runtime + range）；动作 accepted && update → 更新，accepted && status===not-installed → 安装（aria 带版本）',
    verify: (s) => {
      const meta = block(s.detail, 'private versionMeta(');
      const version = block(s.detail, 'private Version(');
      return meta.length > 0 && hasAll(meta, [
        'if (row.compatible) { return this.marketDate(row.publishTimestamp, false); }',
        "desktop_plugin_market_version_meta_exempted",
        "$r('app.string.desktop_plugin_market_version_meta_incompatible', row.runtime, row.requiredRuntime)"
      ]) && hasAll(version, [
        'if (row.compatible) {\n          if (this.marketDate(row.publishTimestamp, false) !== \'\') {',
        "if (marketInstallable(row) && row.update) {",
        "$r('app.string.desktop_plugin_maintenance_update_action')",
        "if (marketInstallable(row) && getString(getRecord(this.entry, 'installation'), 'status') === 'not-installed') {",
        "desktop_plugin_market_entry_install_version_title"
      ]) && s.detail.includes('private marketDate(timestamp: number, long: boolean): string {');
    },
    file: 'detail', from: "if (marketInstallable(row) && getString(getRecord(this.entry, 'installation'), 'status') === 'not-installed') {", to: 'if (marketInstallable(row) && !this.isInstalled()) {'
  },
  {
    id: 'market-entry-action-head',
    message: '市场详情头部：固定渲染 DesktopMarketInstalledAction（showInstall: true）；未安装时 outline「安装」，不兼容且无豁免禁用并在无障碍名给「没有与当前 DSH {runtime} 兼容的版本」，更新/状态分支保持',
    verify: (s) => {
      const action = block(s.detail, 'export struct DesktopMarketInstalledAction');
      return hasAll(s.detail, [
        'DesktopMarketInstalledAction({ entry: this.entry, title: this.title()',
        'showInstall: true, installEnabled: !this.busy,',
        'onInstall: (): void => { this.onInstall(this.presentedVersionLabel()); },'
      ]) && hasAll(action, [
        '@Prop showInstall: boolean = false;',
        '} else if (this.showInstall) {',
        'if (this.canInstallPresented()) {',
        "$r('app.string.desktop_plugin_market_entry_install_title', this.title)",
        '.enabled(this.installEnabled)',
        '.enabled(false)',
        "$r('app.string.desktop_plugin_market_no_compatible',\n            this.presentedVersion()?.runtime ?? '')"
      ]);
    },
    file: 'detail', from: '.enabled(this.installEnabled)', to: '.enabled(true)'
  },
  // ── 资源 ────────────────────────────────────────────────────────────────────────────────
  {
    id: 'resources-new-keys',
    message: '资源：本轮 53 个新键在 base 与 en_US 均存在，占位符一致，英文无中文',
    verify: (s) => {
      const base = parseStrings(s.base);
      const en = parseStrings(s.en);
      for (const key of NEW_KEYS) {
        if (!base.has(key) || !en.has(key)) { return false; }
        if (placeholders(base.get(key)) !== placeholders(en.get(key))) { return false; }
        if (/[\u4e00-\u9fff]/.test(en.get(key))) { return false; }
      }
      return true;
    },
    file: 'en', from: '"name": "desktop_plugin_install_guide_safety"', to: '"name": "desktop_plugin_install_guide_safety_missing"'
  },
  {
    id: 'resources-expected-copy',
    message: '资源：安全披露、说明、安装/检查、确认标题、阶段失败/完成、立即启用、重试、取消并关闭、不兼容句逐字对齐 WebUI zh/en',
    verify: (s) => {
      const base = parseStrings(s.base);
      const en = parseStrings(s.en);
      for (const [key, [zh, english]] of Object.entries(EXPECTED_COPY)) {
        if (base.get(key) !== zh) { return false; }
        if (english !== null && en.get(key) !== english) { return false; }
      }
      return true;
    },
    file: 'base', from: '"value": "请确认插件来源可信。', to: '"value": "插件来源可信。'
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
  let arms = 0;
  for (const check of CHECKS) {
    const cases = check.mutants ?? [{ file: check.file, from: check.from, to: check.to }];
    for (const arm of cases) {
      arms += 1;
      const mutant = { ...baseline };
      const source = mutant[arm.file];
      const changed = check.all ? source.split(arm.from).join(arm.to) : source.replace(arm.from, arm.to);
      if (changed === source) {
        failures += 1;
        console.log(`  ✗ 对照臂变异锚点不存在：${check.id}（${arm.file} / ${arm.from}）`);
        continue;
      }
      mutant[arm.file] = changed;
      const hit = failuresFor(mutant).some((message) => message.startsWith(`[${check.id}]`));
      if (!hit) {
        failures += 1;
        console.log(`  ✗ 对照臂没判红：${check.id}（${arm.from}）`);
      }
    }
  }
  if (failures > 0) {
    console.log(`# 对照臂 ${arms - failures}/${arms} 通过`);
    process.exit(1);
  }
  console.log(`插件安装/市场深度门禁 self-test 通过（${CHECKS.length} 条断言，${arms} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const message of problems) { console.error('  ✗ ' + message); }
  console.error(`插件安装/市场深度门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log(`插件安装/市场深度门禁通过：${CHECKS.length} 条断言（安装弹层安全披露/引导/安装源浮层/阶段标题、市场详情事实行/Tag/动作、新资源键）。`);