import { LengthMetrics } from '@kit.ArkUI';
import { preferences } from '@kit.ArkData';
import { controlMaterial, copyText } from 'platform';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED, DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED,
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED, DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED, DesktopPluginInstall } from './DesktopPluginInstall';
import type { DesktopPluginInstallRun } from './DesktopPluginInstall';
import { DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import { desktopDialogEscapeClose, desktopDialogPlainEscape } from './DesktopDialogKeyboard';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { Fs, Lh, Radius } from 'appstate';

const REGISTRY_PREFERENCES: string = 'dsh_desktop_plugin_install';
const LAST_REGISTRY: string = 'lastRegistry';

@Component
export struct DesktopPluginInstallDialog {
  @ObjectLink installer: DesktopPluginInstall;
  @Prop codeFamily: string = 'monospace';
  onClose: () => void = (): void => {};
  onHide: () => void = (): void => {};
  onEnable: () => void = (): void => {};
  @State private expandedRuns: string[] = [];
  @State private registryMenuOpen: boolean = false;
  private openRegistryAfterEdit: boolean = false;
  private registryAnchorEpoch: number = 0;
  private inputComposing: boolean = false;
  private compositionEscapeTime: number | undefined = undefined;

  // WebUI 把安装流程分成两种弹层形态：`idle/checking/review`（含 GitHub 恢复）走标准 `Modal`
  // （`Modal.module.css:70-151`：header 22/24/12、body margin-top 8 左右 24、footer 间隔 20 底距 24、
  // 标题 16/24/500、关闭 28×28）；真正安装中/完成/失败走 headless `.wizard`
  // （`PluginManagerPage.module.css:1171-1198`：padding 16/20/0、gap 16，底距由卡片 24 给出，关闭 24×24）。
  private wizardPhase(): boolean {
    const phase = this.installer.phase;
    return !this.installer.canRecoverGithub() &&
      phase !== 'idle' && phase !== 'checking' && phase !== 'review';
  }

  private headerPadding(): Padding {
    return { left: 24, right: 24, top: 22, bottom: 12 };
  }

  // WebUI `PluginManagerPage.tsx:1449-1450,1481-1486`：headless 向导的返回/编辑钮只在
  // `stoppable = cancellable || failed || unknown` 时可点，done 态换成空占位。
  private wizardBackEnabled(): boolean {
    return this.installer.canCancel() || this.installer.phase === 'failed' ||
      this.installer.phase === 'unknown' || this.installer.phase === 'cancelled';
  }

  aboutToAppear(): void {
    this.inputComposing = false;
    this.compositionEscapeTime = undefined;
    const context = this.getUIContext().getHostContext();
    let store: preferences.Preferences | undefined;
    let saved = '';
    try {
      if (context !== undefined) {
        store = preferences.getPreferencesSync(context, { name: REGISTRY_PREFERENCES });
        const previous = store.getSync(LAST_REGISTRY, '');
        if (typeof previous === 'string') { saved = previous; }
      }
    } catch (_) {}
    this.installer.openRegistryChoices(saved, (value: string): void => {
      try {
        store?.putSync(LAST_REGISTRY, value);
        store?.flush().catch((): void => {});
      } catch (_) {}
    });
  }

  private installInputEscape(event: KeyEvent): boolean {
    if (this.registryMenuOpen || !desktopDialogPlainEscape(event)) { return false; }
    // The IME can clear preview text before this same key reaches the dialog.
    if (this.inputComposing) { this.compositionEscapeTime = event.timestamp; }
    if (this.compositionEscapeTime === event.timestamp) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  // WebUI PluginManagerPage.tsx:1476,1610：安装弹层在任意阶段 Escape 都走 onClose，菜单打开时先让菜单处理。
  private dialogEscape(event: KeyEvent): boolean {
    if (this.registryMenuOpen || this.compositionEscapeTime === event.timestamp) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  private phaseTitle(): Resource {
    if (this.installer.bundled) { return $r('app.string.desktop_plugin_install_bundled_title'); }
    switch (this.installer.phase) {
      case 'starting': return $r('app.string.desktop_plugin_install_starting');
      case 'running': return $r('app.string.desktop_plugin_install_running');
      case 'applying': return $r('app.string.desktop_plugin_install_applying');
      case 'cancelling': return $r('app.string.desktop_plugin_install_cancelling');
      case 'unconfirmed':
      case 'unknown': return $r('app.string.desktop_plugin_install_unknown');
      case 'failed': return $r('app.string.desktop_plugin_install_failed');
      case 'cancelled': return $r('app.string.desktop_plugin_install_cancelled');
      default: return $r('app.string.desktop_plugin_install_done');
    }
  }

  private bundleMessage(): Resource {
    switch (this.installer.bundleNotice) {
      case 'shipped': return $r('app.string.desktop_plugin_install_bundled_locked');
      case 'installed': return $r('app.string.desktop_plugin_install_installed_locked');
      case 'refresh-failed': return $r('app.string.desktop_plugin_install_bundled_refresh_failed');
      default: return $r('app.string.desktop_plugin_install_bundled_changed');
    }
  }

  private registryActions(): MenuElement[] {
    const options: MenuElement[] = [];
    for (const registry of this.installer.registries) {
      options.push({ value: this.registryLabel(registry),
        icon: this.installer.registryIsSelected(registry) ? $r('app.media.dsh_dock_check') : undefined,
        action: (): void => { this.registryMenuOpen = false; this.installer.chooseRegistry(registry); } });
    }
    options.push({ value: $r('app.string.desktop_plugin_registry_custom'),
      icon: this.installer.registryCustom ? $r('app.media.dsh_dock_check') : undefined,
      action: (): void => { this.registryMenuOpen = false; this.installer.chooseCustomRegistry(); } });
    return options;
  }

  private registryMenuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomRight);
    options.onDisappear = (): void => { this.registryMenuOpen = false; };
    return options;
  }

  private registryAnchorAppeared(): void {
    if (!this.openRegistryAfterEdit) { return; }
    this.openRegistryAfterEdit = false;
    const epoch = ++this.registryAnchorEpoch;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.registryAnchorEpoch === epoch && this.installer.phase === 'idle') { this.registryMenuOpen = true; }
    }));
  }

  private registryLabel(registry: string | null): ResourceStr {
    const host = this.installer.registryHost(registry);
    if (!host) { return $r('app.string.desktop_plugin_registry_default'); }
    if (host === 'registry.npmjs.org') { return $r('app.string.desktop_plugin_registry_official'); }
    if (host === 'registry.npmmirror.com') { return $r('app.string.desktop_plugin_registry_mirror'); }
    return host;
  }

  @Builder
  private Input() {
    Text(this.installer.mirrorRecovery ? $r('app.string.desktop_plugin_install_github_package_label') :
      $r('app.string.desktop_plugin_install_spec')).fontSize(Fs.COMPACT)
      .fontColor($r('sys.color.font_secondary'))
    TextInput({ text: this.installer.spec, placeholder: $r('app.string.desktop_plugin_install_placeholder') })
      .key('desktopPluginInstallSpec').width('100%').enabled(this.installer.phase !== 'checking')
      .defaultFocus(this.installer.phase === 'idle' || this.installer.mirrorRecovery)
      .onChange((value: string, preview?: PreviewText): void => {
        this.inputComposing = (preview?.value.length ?? 0) > 0;
        this.installer.spec = value;
      })
      .onBlur((): void => { this.inputComposing = false; })
      .onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))
      .onSubmit((): void => { this.installer.inspect(); })
    Row({ space: 8 }) {
      TextInput({ text: this.installer.registry, placeholder: this.installer.registryCustom ?
        $r('app.string.desktop_plugin_registry_placeholder') : $r('app.string.desktop_plugin_registry_default') })
        .key('desktopPluginInstallRegistry').layoutWeight(1).enabled(this.installer.phase !== 'checking')
        .onChange((value: string, preview?: PreviewText): void => {
          this.inputComposing = (preview?.value.length ?? 0) > 0;
          if (value !== this.installer.registry) { this.installer.setRegistry(value); }
        })
        .onBlur((): void => { this.inputComposing = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Row({ space: 5 }) {
          Text(this.installer.registryCustom ? $r('app.string.desktop_plugin_registry_custom') :
            this.registryLabel(this.installer.selectedRegistry())).fontSize(Fs.CAPTION).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1).key('desktopPluginInstallSelectedRegistry')
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(16).height(16).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }
      }.height(28).constraintSize({ maxWidth: '46%' }).padding({ left: 10, right: 8 }).borderRadius(Radius.M)
      .systemMaterial(controlMaterial())
      .key('desktopPluginInstallRegistryOptions')
      .accessibilityText($r('app.string.desktop_plugin_registry_label')).enabled(this.installer.phase !== 'checking')
      .onClick((): void => { this.registryMenuOpen = !this.registryMenuOpen; })
      .onAppear((): void => { this.registryAnchorAppeared(); })
      .onDisAppear((): void => { this.registryAnchorEpoch++; this.registryMenuOpen = false; })
      .bindMenu(this.registryMenuOpen, this.registryActions(), this.registryMenuOptions()).hoverEffect(HoverEffect.Auto)
    }.width('100%')
    if (this.installer.registryInvalid) {
      Text($r('app.string.desktop_plugin_registry_invalid')).key('desktopPluginInstallInvalidRegistry')
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .inputError 12/18
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
    }
    if (this.installer.mirrorGuide) { this.MirrorPackageGuide() }
  }

  @Builder
  private MirrorPackageGuide() {
    Column({ space: 7 }) {
      Text($r('app.string.desktop_plugin_install_github_guide_title')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
      Text($r('app.string.desktop_plugin_install_github_guide_hint')).fontSize(Fs.CAPTION).lineHeight(18)
        .fontColor($r('sys.color.font_secondary'))
      Row({ space: 6 }) {
        Text($r('app.string.desktop_plugin_install_github_example_label')).fontSize(Fs.CAPTION)
        Text($r('app.string.desktop_plugin_install_github_example')).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).layoutWeight(1)
        Button($r('app.string.desktop_plugin_install_github_fill'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(28).fontSize(Fs.CAPTION).key('desktopPluginInstallGithubFillExample').enabled(this.installer.phase === 'idle')
          .onClick((): void => {
            const example = this.getUIContext().getHostContext()?.resourceManager
              .getStringSync($r('app.string.desktop_plugin_install_github_example'));
            if (example !== undefined) { this.installer.spec = example; }
          }).hoverEffect(HoverEffect.Auto)
      }.width('100%')
    }.key('desktopPluginInstallGithubGuide').width('100%').alignItems(HorizontalAlign.Start)
      .padding(10).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_selection'))
  }

  @Builder
  private GithubRecovery() {
    Text($r('app.string.desktop_plugin_install_github_description')).fontSize(Fs.COMPACT).lineHeight(20)
      .fontColor($r('sys.color.font_secondary')).width('100%').key('desktopPluginInstallGithubRecovery')
  }

  @Builder
  private GithubActions() {
    Row({ space: 8 }) {
      Blank().layoutWeight(1)
      Button($r('app.string.desktop_plugin_install_github_cancel'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopPluginInstallGithubCancel').height(36).borderRadius(Radius.S)
        .border({ width: 0.5, color: $r('app.color.workspace_border') }).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      Button(this.installer.asksGithubMirror() ? $r('app.string.desktop_plugin_install_github_another_way') :
        $r('app.string.desktop_plugin_install_github_mirror'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })
        .key('desktopPluginInstallUseMirror').height(36).borderRadius(Radius.S).defaultFocus(true)
        .onClick((): void => {
          this.installer.recoverGithub();
        }).hoverEffect(HoverEffect.Auto)
    }.width('100%')
  }

  @Builder
  private Identity() {
    // D-13：包身份块改居中卡（16 内距、0.5 描边、r16），名 15/22/600、spec 12/18 等宽三级色；
    // WebUI `PluginManagerPage.module.css:1217-1252` 的 .subject / .subjectName / .subjectSpec。
    Column({ space: 6 }) {
      Text(this.installer.name || this.installer.spec).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)
        .textAlign(TextAlign.Center)
        .key('desktopPluginInstallName').copyOption(CopyOptions.InApp)
      if (this.installer.version) {
        Text(this.installer.version).key('desktopPluginInstallVersion').fontSize(Fs.COMPACT).lineHeight(20)
          .fontColor($r('sys.color.font_secondary'))
      }
      if (this.installer.description && this.installer.phase === 'review') {
        Text(this.installer.description).fontSize(Fs.COMPACT).lineHeight(20).maxLines(5)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).textAlign(TextAlign.Center)
          .fontColor($r('sys.color.font_secondary'))
          .copyOption(CopyOptions.InApp)
      }
      if (this.installer.source) {
        Text(this.installer.source).key('desktopPluginInstallSource').fontSize(Fs.CAPTION).lineHeight(18)
          .fontFamily(this.codeFamily).fontColor($r('sys.color.font_tertiary'))
          .copyOption(CopyOptions.InApp)
      }
    }.width('100%').alignItems(HorizontalAlign.Center).padding(16).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.workspace_border') })
  }

  private restartReason(): Resource | undefined {
    switch (this.installer.receipt?.restartReason) {
      case 'no-hmr': return $r('app.string.desktop_plugin_install_receipt_no_hmr');
      case 'package-moved': return $r('app.string.desktop_plugin_install_receipt_package_moved');
      case 'host-module': return $r('app.string.desktop_plugin_install_receipt_host_module');
      case 'unmanaged-plugin': return $r('app.string.desktop_plugin_install_receipt_unmanaged');
      case 'module-comparison': return $r('app.string.desktop_plugin_install_receipt_comparison');
      default: return undefined;
    }
  }

  private restartReceipt(): ResourceStr {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    if (resources === undefined) { return $r('app.string.desktop_plugin_install_receipt_restart', ''); }
    const reason = this.restartReason();
    return resources.getStringSync($r('app.string.desktop_plugin_install_receipt_restart'),
      reason === undefined ? '' : resources.getStringSync(reason)).trimEnd();
  }

  @Builder
  private WizardHero() {
    // WebUI `PluginManagerPage.tsx:1498-1516` + `PluginManagerPage.module.css:1245-1284` `.wizardHero`
    // （居中列、gap 10、padding 8 0 4；44×44 状态图标槽内 28px；标题 18/26/600；副文 13/20 secondary）。
    Column({ space: 10 }) {
      Column() {
        if (this.installer.busy()) {
          LoadingProgress().width(28).height(28).color($r('sys.color.font_secondary')).accessibilityLevel('no')
        } else if (this.installer.phase === 'done') {
          Image($r('app.media.dsh_dock_check')).width(28).height(28).supportSvg2(true)
            .fillColor($r('sys.color.confirm')).draggable(false).accessibilityLevel('no')
        } else {
          Image($r('app.media.dsh_action_card_warning')).width(28).height(28).supportSvg2(true)
            .fillColor($r('sys.color.warning')).draggable(false).accessibilityLevel('no')
        }
      }.width(44).height(44).justifyContent(FlexAlign.Center)
      Text(this.phaseTitle()).key('desktopPluginInstallPhase').fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)
        .textAlign(TextAlign.Center)
      if (this.installer.bundled) {
        Text($r('app.string.desktop_plugin_install_bundled_description')).key('desktopPluginInstallBundled')
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
      if (this.installer.tried) {
        Text(this.installer.tried).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
      if (this.installer.phase === 'done') {
        if (this.installer.receipt?.noDependency) {
          Text($r('app.string.desktop_plugin_install_receipt_no_dependency')).key('desktopPluginInstallNoDependency')
            .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
            .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
        }
        if (this.installer.restartRequired) {
          Text(this.installer.receipt === undefined ? $r('app.string.desktop_plugin_install_restart') : this.restartReceipt())
            .key('desktopPluginInstallRestartReceipt').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
            .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
        }
        if (this.installer.receipt?.versionNotice !== undefined) {
          Text($r('app.string.desktop_plugin_install_receipt_other_version', this.installer.receipt.versionNotice.installed,
            this.installer.receipt.versionNotice.inspected, this.installer.receipt.versionNotice.exact))
            .key('desktopPluginInstallOtherVersion').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
            .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Center).padding({ top: 8, bottom: 4 })
  }

  @Builder
  private BuildApproval() {
    Column({ space: 8 }) {
      Text($r('app.string.desktop_plugin_install_build_approval_title'))
        .width('100%').fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
      Text($r('app.string.desktop_plugin_install_build_approval_description'))
        .width('100%').fontSize(12.5).lineHeight(18).fontColor($r('sys.color.font_secondary'))
      Scroll() {
        Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {
          ForEach(this.installer.pendingBuilds, (name: string, index: number): void => {
            Text(name).key('desktopPluginInstallPendingBuild-' + index).fontFamily(this.codeFamily).fontSize(Fs.CAPTION)
              .padding({ left: 8, right: 8, top: 2, bottom: 2 }).borderRadius(Radius.S)
              .backgroundColor($r('app.color.workspace_panel')).constraintSize({ maxWidth: '100%' })
          }, (name: string, index: number): string => index + ':' + name)
        }.width('100%')
      }.width('100%').constraintSize({ maxHeight: 144 }).align(Alignment.TopStart).scrollBar(BarState.Auto)
      .fadingEdge(true)
      Text($r('app.string.desktop_plugin_install_build_approval_consequence'))
        .key('desktopPluginInstallBuildApprovalWarning').width('100%').fontSize(12.5).lineHeight(18)
        .fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_plugin_install_build_approval_caution'))
        .width('100%').fontSize(12.5).lineHeight(18).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
      Button($r('app.string.desktop_plugin_install_build_approval_retry'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })
        .key('desktopPluginInstallApproveBuilds').width('100%').height(36).borderRadius(Radius.S)
        .enabled(this.installer.canApproveBuilds() && !this.installer.catalogChecking).onClick((): void => {
          this.installer.approveBuildsAndRetry();
        }).hoverEffect(HoverEffect.Auto)
    }.key('desktopPluginInstallBuildApproval').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 14, right: 14, top: 12, bottom: 12 }).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('sys.color.warning') })
      .backgroundColor($r('app.color.desktop_approval_warning_background'))
  }

  private installRunStatus(exitCode: number | null | undefined): Resource {
    if (exitCode === undefined) { return $r('app.string.desktop_plugin_install_run_running'); }
    if (exitCode === null) { return $r('app.string.desktop_plugin_install_run_no_exit'); }
    return exitCode === 0 ? $r('app.string.desktop_plugin_install_run_done') :
      $r('app.string.desktop_plugin_install_run_exit', String(exitCode));
  }

  private installLogRegistry(registry: string | null): string {
    const label = this.registryLabel(registry);
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label) ?? '';
  }

  private showRun(jobId: string): void {
    this.expandedRuns = this.expandedRuns.includes(jobId) ?
      this.expandedRuns.filter((entry: string): boolean => entry !== jobId) : [...this.expandedRuns, jobId];
  }

  @Builder
  private InstallRun(run: DesktopPluginInstallRun, position: number, lines: string[]) {
    Column({ space: 4 }) {
      if (this.installer.logAttempts.length > 1 && this.installer.logRegistry(position) !== undefined) {
        Text($r('app.string.desktop_plugin_install_run_attempt', String(position),
          this.installLogRegistry(this.installer.logRegistry(position) ?? null)))
          .key('desktopPluginInstallRunAttempt-' + run.jobId).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary')).width('100%')
      }
      Row({ space: 6 }) {
        Text(run.command).key('desktopPluginInstallRunCommand-' + run.jobId).fontSize(Fs.CAPTION)
          .fontFamily(this.codeFamily).layoutWeight(1).copyOption(CopyOptions.InApp)
        Text(this.installRunStatus(run.exitCode)).key('desktopPluginInstallRunExit-' + run.jobId).fontSize(Fs.MICRO)
          .fontColor($r('sys.color.font_secondary'))
        Button($r('app.string.desktop_plugin_install_run_copy'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallRunCopy-' + run.jobId).height(26).fontSize(Fs.MICRO)
          .onClick((): void => { copyText(run.command + (run.output ? '\n' + run.output : '')); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').alignItems(VerticalAlign.Center)
      if (!run.output && run.exitCode !== undefined) {
        Text($r('app.string.desktop_plugin_install_run_no_output')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else if (lines.length > 12 && !this.expandedRuns.includes(run.jobId)) {
        Text(lines.slice(0, 6).join('\n')).fontSize(Fs.CAPTION).fontFamily(this.codeFamily).width('100%')
        Button($r('app.string.desktop_plugin_install_run_more', String(lines.length - 12)),
          { buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopPluginInstallRunFold-' + run.jobId)
          .height(26).fontSize(Fs.MICRO).onClick((): void => { this.showRun(run.jobId); }).hoverEffect(HoverEffect.Auto)
        Text(lines.slice(-6).join('\n')).key('desktopPluginInstallRunOutput-' + run.jobId)
          .fontSize(Fs.CAPTION).fontFamily(this.codeFamily).width('100%')
      } else if (run.output) {
        Text(run.output).key('desktopPluginInstallRunOutput-' + run.jobId).fontSize(Fs.CAPTION)
          .fontFamily(this.codeFamily).width('100%').copyOption(CopyOptions.InApp)
        if (lines.length > 12) {
          Button($r('app.string.desktop_plugin_install_run_fold'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopPluginInstallRunFold-' + run.jobId).height(26).fontSize(Fs.MICRO)
            .onClick((): void => { this.showRun(run.jobId); }).hoverEffect(HoverEffect.Auto)
        }
      }
    }.key('desktopPluginInstallRun-' + run.jobId).width('100%').alignItems(HorizontalAlign.Start)
      .padding(8).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_panel'))
  }

  @Builder
  private DetailsToggle() {
    // WebUI `PluginManagerPage.module.css:1335-1361` `.detailsToggle`（13 secondary、gap 4、箭头展开转 180°）与
    // `PluginManagerPage.tsx:1545-1550`（bundled 时不显示）：按钮本身只放开关，正文在下方 `DetailsBody`。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        Text(this.installer.logDetailsOpen ? $r('app.string.desktop_plugin_install_run_hide') :
          $r('app.string.desktop_plugin_install_run_show'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
          .fillColor($r('sys.color.font_secondary')).draggable(false).accessibilityLevel('no')
          .rotate({ angle: this.installer.logDetailsOpen ? 180 : 0 })
      }
    }.key('desktopPluginInstallLogs').height(24).padding(0).borderRadius(Radius.XS)
      .onClick((): void => {
        this.installer.logDetailsOpen = !this.installer.logDetailsOpen;
      }).hoverEffect(HoverEffect.Auto)
  }

  @Builder
  private DetailsBody() {
    if (this.installer.logDetailsOpen) {
      Scroll() {
        Column({ space: 6 }) {
          if (this.installer.logRuns.length > 0) {
            Text($r('app.string.desktop_plugin_install_run_directory', this.installer.logRuns[0].cwd))
              .key('desktopPluginInstallRunLocation').fontSize(Fs.CAPTION).width('100%')
              .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
            ForEach(this.installer.logRuns, (run: DesktopPluginInstallRun, index: number): void => {
              this.InstallRun(run, index + 1, run.output.trimEnd().split('\n'))
            }, (run: DesktopPluginInstallRun): string => run.jobId + ':' + String(run.revision))
          } else if (this.installer.output) {
            Text(this.installer.output).fontSize(Fs.CAPTION).fontFamily(this.codeFamily).key('desktopPluginInstallOutput')
              .copyOption(CopyOptions.InApp).width('100%')
          } else if (!this.installer.busy()) {
            Text($r('app.string.desktop_plugin_install_run_missing')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).width('100%')
          }
          if (this.installer.logPath) {
            Text($r('app.string.desktop_plugin_install_run_full_log', this.installer.logPath))
              .key('desktopPluginInstallFullLog').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
              .copyOption(CopyOptions.InApp).width('100%')
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(8)
      }.width('100%').constraintSize({ maxHeight: 230 }).align(Alignment.TopStart).borderRadius(Radius.S)
      .fadingEdge(true)
      .backgroundColor($r('app.color.workspace_canvas'))
    }
  }

  // The installer reports either the Host's own message or one of the stable fallback codes; only the
  // codes are resolved here, so real Host text always reaches the dialog unchanged.
  private problemText(): ResourceStr {
    const problem = this.installer.problem;
    if (problem === 'stale-approval') { return $r('app.string.desktop_plugin_install_build_approval_stale'); }
    if (problem === DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED) {
      return $r('app.string.desktop_plugin_install_host_unrecognized');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED) {
      return $r('app.string.desktop_plugin_install_result_unretained');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED) {
      return $r('app.string.desktop_plugin_install_cancel_unconfirmed');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED) {
      return $r('app.string.desktop_plugin_install_result_unconfirmed');
    }
    if (problem !== '') { return problem; }
    return this.installer.problemFallback ?? '';
  }

  @Builder
  private Buttons() {
    // 标准 Modal 形态（idle/checking/review 与 GitHub 恢复）的底部按钮。
    Row({ space: 8 }) {
      Blank()
      if (this.installer.phase === 'idle' || this.installer.phase === 'checking') {
        Button($r('app.string.desktop_plugin_install_close'), { buttonStyle: ButtonStyleMode.TEXTUAL }).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_plugin_install_check')).key('desktopPluginInstallInspect')
          .enabled(this.installer.phase === 'idle' && this.installer.spec.trim().length > 0)
          .onClick((): void => { this.installer.inspect(); }).hoverEffect(HoverEffect.Auto)
      } else {
        Button($r('app.string.desktop_plugin_install_back'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallBack').onClick((): void => { this.installer.edit(); }).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_plugin_install_confirm')).key('desktopPluginInstallConfirm')
          .enabled(!this.installer.catalogChecking)
          .onClick((): void => { this.installer.start(); }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%')
  }

  @Builder
  private WizardButtons() {
    // WebUI `.wizardFoot`（`PluginManagerPage.tsx:1544-1569`、`PluginManagerPage.module.css:1323-1333`）
    // 右侧动作：pending 取消、failed 更换安装源/重试；`.footAction` 高 32、radius-md。
    if (this.installer.busy()) {
      if (this.installer.phase === 'unconfirmed' || (this.installer.phase === 'applying' && this.installer.hasProblem())) {
        Button($r('app.string.desktop_plugin_install_recover'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallRecover').height(32).borderRadius(Radius.M)
          .onClick((): void => { this.installer.recover(); }).hoverEffect(HoverEffect.Auto)
      }
      if (this.installer.phase !== 'applying') {
        Button($r('app.string.desktop_plugin_install_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallCancel').height(32).borderRadius(Radius.M).enabled(this.installer.canCancel())
          .onClick((): void => { this.installer.cancel(); }).hoverEffect(HoverEffect.Auto)
      }
      Button($r('app.string.desktop_plugin_install_hide'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopPluginInstallHide').height(32).borderRadius(Radius.M)
        .onClick(this.onHide).hoverEffect(HoverEffect.Auto)
    } else if (this.installer.phase === 'done' || this.installer.phase === 'unknown') {
      Button($r('app.string.desktop_plugin_install_another'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopPluginInstallAnother').height(32).borderRadius(Radius.M).enabled(!this.installer.enabling)
        .onClick((): void => { this.installer.reset(); }).hoverEffect(HoverEffect.Auto)
      if (this.installer.phase === 'unknown') {
        Button($r('app.string.desktop_plugin_install_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(32).borderRadius(Radius.M).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      }
    } else {
      if (!this.installer.canApproveBuilds()) {
        if (this.installer.canChangeFailedRegistry()) {
          Button($r('app.string.desktop_plugin_registry_change'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopPluginInstallChangeRegistry').height(32).borderRadius(Radius.M).onClick((): void => {
              this.openRegistryAfterEdit = true;
              if (!this.installer.changeFailedRegistry()) { this.openRegistryAfterEdit = false; }
            }).hoverEffect(HoverEffect.Auto)
        }
        Button($r('app.string.desktop_plugin_install_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallRetry').height(32).borderRadius(Radius.M)
          .onClick((): void => { this.installer.retry(); }).hoverEffect(HoverEffect.Auto)
      }
      Button($r('app.string.desktop_plugin_install_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(32).borderRadius(Radius.M).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
    }
  }

  @Builder
  private WizardFoot() {
    // WebUI `.wizardFoot{justify-content:space-between;gap:12}`：左详情开关（bundled 不显示），右动作组。
    Row({ space: 12 }) {
      if (!this.installer.bundled) {
        this.DetailsToggle()
      } else {
        Blank()
      }
      Row({ space: 8 }) {
        this.WizardButtons()
      }
    }.width('100%').alignItems(VerticalAlign.Center).justifyContent(FlexAlign.SpaceBetween)
  }

  @Builder
  private DoneWide() {
    // WebUI `PluginManagerPage.tsx:1604-1608` + `.wide{width:100%;height:40;justify-content:center;border-radius:md}`：
    // done 态的整宽主按钮（可启用则「启用/立即启用」，否则「关闭」）。
    if (this.installer.offersEnable()) {
      Button(this.installer.bundled ? $r('app.string.desktop_plugin_install_bundled_enable') :
        $r('app.string.desktop_plugin_install_enable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })
        .key('desktopPluginInstallEnable').width('100%').height(40).borderRadius(Radius.M)
        .enabled(!this.installer.enabling).onClick(this.onEnable).hoverEffect(HoverEffect.Auto)
    } else {
      Button($r('app.string.desktop_plugin_install_finish'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })
        .key('desktopPluginInstallDoneClose').width('100%').height(40).borderRadius(Radius.M)
        .onClick(this.onClose).hoverEffect(HoverEffect.Auto)
    }
  }

  @Builder
  private WizardHead() {
    // WebUI `PluginManagerPage.tsx:1478-1496` + `PluginManagerPage.module.css:1203-1243` `.wizardHead{min-height:24}`：
    // 左侧返回/编辑（done 态为空占位，`wizardBack` 15/600 + 4 间距箭头），右侧关闭 24×24（`.wizardClose`）。
    Row() {
      if (this.installer.phase !== 'done') {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_browser_chevron_left_outline')).width(14).height(14).supportSvg2(true)
              .fillColor($r('sys.color.font_primary')).draggable(false).accessibilityLevel('no')
            Text(this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :
              $r('app.string.desktop_plugin_install_edit')).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)
              .fontColor($r('sys.color.font_primary'))
          }
        }.key('desktopPluginInstallBack').height(24).padding(0).borderRadius(Radius.XS)
          .enabled(this.wizardBackEnabled())
          .accessibilityText(this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :
            $r('app.string.desktop_plugin_install_back'))
          .onClick((): void => {
            if (this.wizardBackEnabled()) {
              if (this.installer.busy()) { this.installer.cancel(); } else { this.installer.edit(); }
            }
          }).hoverEffect(HoverEffect.Auto)
      } else {
        Blank()
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
      }.width(24).height(24).padding(0).borderRadius(Radius.S)
        .key('desktopPluginInstallClose')
        .accessibilityText(this.installer.canCancel() ? $r('app.string.desktop_plugin_install_cancel') :
          $r('app.string.desktop_plugin_install_close')).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
    }.width('100%').constraintSize({ minHeight: 24 }).justifyContent(FlexAlign.SpaceBetween)
      .alignItems(VerticalAlign.Center)
  }

  @Builder
  private Header() {
    Row() {
      if (this.installer.canRecoverGithub()) {
        Text(this.installer.githubTimedOut() ? $r('app.string.desktop_plugin_install_github_timeout_title') :
          $r('app.string.desktop_plugin_install_github_failed_title')).key('desktopPluginInstallGithubTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium)
      } else {
        Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium)
      }
      Blank()
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
      }.width(28).height(28).padding(0).borderRadius(Radius.S)
        .key('desktopPluginInstallClose')
        .accessibilityText(this.installer.canCancel() ? $r('app.string.desktop_plugin_install_cancel') :
          $r('app.string.desktop_plugin_install_close')).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
    }.width('100%').padding(this.headerPadding())
  }

  @Builder
  private ErrorLines() {
    if (this.installer.bundleNotice) {
      Text(this.bundleMessage()).key('desktopPluginInstallProblem').fontSize(Fs.COMPACT)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
    } else if (this.installer.compatibility !== undefined) {
      DesktopPluginCompatibilityNotice({ problem: this.installer.compatibility })
    } else if (this.installer.catalogTargetChanged) {
      Text($r('app.string.desktop_plugin_install_catalog_stale')).key('desktopPluginInstallCatalogStale')
        .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
    } else if (this.installer.hasProblem()) {
      Text(this.problemText())
        .key('desktopPluginInstallProblem').fontSize(Fs.COMPACT)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%').copyOption(CopyOptions.InApp)
    }
  }

  @Builder
  private Body() {
    if (this.installer.canRecoverGithub()) {
      this.GithubRecovery()
    } else {
      if (this.installer.phase === 'idle' || this.installer.phase === 'checking') {
        this.Input()
      } else {
        if (this.wizardPhase()) { this.WizardHero() }
        this.Identity()
        if (this.installer.canApproveBuilds()) { this.BuildApproval() }
        if (this.installer.phase === 'done' && this.installer.approvedBuilds.length > 0) {
          Text($r('app.string.desktop_plugin_install_build_approval_receipt', this.installer.approvedBuilds.join(', ')))
            .key('desktopPluginInstallBuildApprovalReceipt').width('100%').fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
        }
      }
      this.ErrorLines()
    }
  }

  @Builder
  private FooterActions() {
    if (this.installer.canRecoverGithub()) {
      this.GithubActions()
    } else {
      this.Buttons()
    }
  }

  build() {
    // WebUI：`PluginManagerPage.module.css:1171-1198` `.wizard{padding:16px 20px 0;gap:16}` 叠在
    // `Modal.module.css:33-48` 的卡片底距 24 上；其余阶段是标准 Modal（header 22/24/12、body 8 +
    // 左右 24、footer 间隔 20 + 底距 24，见 `Modal.module.css:70-151`）。
    Column() {
      if (this.wizardPhase()) {
        Column({ space: 16 }) {
          this.WizardHead()
          this.Body()
          this.WizardFoot()
          if (!this.installer.bundled) { this.DetailsBody() }
          if (this.installer.phase === 'done') { this.DoneWide() }
        }.width('100%').padding({ left: 20, right: 20, top: 16, bottom: 24 }).alignItems(HorizontalAlign.Start)
      } else {
        Column() {
          this.Header()
          Column({ space: 12 }) {
            this.Body()
          }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 8 }).alignItems(HorizontalAlign.Start)
          Column() {
            this.FooterActions()
          }.width('100%').padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
    }.key('desktopPluginInstallDialog').width('100%').alignItems(HorizontalAlign.Start)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
