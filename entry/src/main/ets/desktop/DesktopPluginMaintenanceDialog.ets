import { LengthMetrics } from '@kit.ArkUI';
import { DesktopPluginMaintenance } from './DesktopPluginMaintenance';
import { DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

type MaintenanceTone = 'neutral' | 'info' | 'success' | 'warn' | 'error';

interface MaintenanceOutcome {
  tone: MaintenanceTone;
  title: ResourceStr;
  detail: ResourceStr;
}

@Component
export struct DesktopPluginMaintenanceDialog {
  @ObjectLink model: DesktopPluginMaintenance;
  @Prop codeFamily: string = 'monospace';
  /** Where the update installs from (WebUI versions.tsx:48-51 sourceName). */
  @Prop sourceName: string = '';
  onConfirm: () => void = (): void => {};
  onApproveBuilds: () => void = (): void => {};
  onClose: () => void = (): void => {};
  @State private showOutput: boolean = false;
  @State private hoverFooter: string = '';

  private primaryFill(key: string): Resource {
    return this.hoverFooter === key ?
      $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary');
  }

  private setHover(key: string, isHover: boolean): void {
    if (isHover) { this.hoverFooter = key; } else if (this.hoverFooter === key) { this.hoverFooter = ''; }
  }

  /**
   * WebUI `versions.tsx:331-338` `settledSteps`：结果里 `step==='remove'` 补 removing、`step==='install'` 补 installing、
   * `restore !== undefined` 补 restoring，并与 Host 已宣布（累积）的步骤合并；运行中只展示已宣布步骤。
   */
  private steps(): string[] {
    const order: string[] = ['checking', 'removing', 'installing', 'restoring'];
    if (this.model.phase !== 'done') {
      const running = new Set<string>(this.model.announcedSteps);
      if (this.model.step !== '') { running.add(this.model.step); }
      return order.filter((step: string): boolean => running.has(step));
    }
    const implied = new Set<string>(['checking']);
    for (const announced of this.model.announcedSteps) { implied.add(announced); }
    if (this.model.resultStep === 'remove') { implied.add('removing'); }
    if (this.model.resultStep === 'install') { implied.add('installing'); }
    if (this.model.restoreReported) { implied.add('restoring'); }
    return order.filter((step: string): boolean => implied.has(step));
  }

  private stepState(step: string, last: boolean): string {
    const result = this.model.phase === 'done';
    if (!result) { return last ? 'running' : 'done'; }
    if (this.model.connectionLost) { return last ? 'unknown' : 'done'; }
    if (step === 'checking') { return this.model.resultStep === 'check' ? 'failed' : 'done'; }
    if (step === 'removing') { return this.model.resultStep === 'remove' ? 'failed' : 'done'; }
    const failed = this.model.application === 'failed' || this.model.application === 'cancelled';
    if (step === 'installing') { return failed ? 'failed' : 'done'; }
    if (this.model.restore !== '' && this.model.restore !== 'applied' && this.model.restore !== 'restart-required') {
      return 'failed';
    }
    return 'done';
  }

  private stepLabel(step: string): ResourceStr {
    if (step === 'checking') { return $r('app.string.desktop_plugin_maintenance_step_checking', this.model.toVersion); }
    if (step === 'removing') { return $r('app.string.desktop_plugin_maintenance_step_removing', this.model.fromVersion); }
    if (step === 'installing') {
      const catalog = this.model.catalog;
      const fallback = catalog !== undefined ? (catalog.targetSpec || catalog.fromSource) : '';
      return $r('app.string.desktop_plugin_maintenance_step_installing',
        this.sourceName || fallback || this.model.toVersion, this.model.toVersion);
    }
    return $r('app.string.desktop_plugin_maintenance_step_restoring', this.model.fromVersion);
  }

  /**
   * WebUI `versions.tsx:367-369` `reason(change) = managementText({ code: 'operation-error', ...change.error, installing: true }, t)`：
   * 类型化拒绝码走 `presentation.ts:66-123` 的本地化码表，仅 `operation-error`/无码才透出 Host diagnostic。
   */
  private codeReason(code: string): string {
    if (code === 'unsupported-platform') {
      const platforms = this.model.problemPlatforms;
      if (platforms.length === 0) {
        return this.localizedResource($r('app.string.desktop_plugin_reason_unsupported_platform'));
      }
      const labels = platforms.map((name: string): string => {
        if (name === 'darwin') { return 'macOS'; }
        if (name === 'win32') { return 'Windows'; }
        if (name === 'linux') { return 'Linux'; }
        if (name === 'wsl') { return 'WSL'; }
        return name;
      });
      const joined = labels.length === 1 ? labels[0] :
        labels.slice(0, labels.length - 1).join(
          this.localizedResource($r('app.string.desktop_plugin_reason_platform_list_separator'))) +
        this.localizedResource($r('app.string.desktop_plugin_reason_platform_list_last_separator')) +
        labels[labels.length - 1];
      return this.fillResource($r('app.string.desktop_plugin_reason_unsupported_platform_list'), joined);
    }
    if (code === 'incompatible-version') {
      const unnamed = this.localizedResource($r('app.string.desktop_plugin_reason_incompatible_unnamed'));
      const remedy = this.localizedResource($r('app.string.desktop_plugin_reason_incompatible_install'));
      return unnamed + (unnamed.endsWith('.') ? ' ' : '') + remedy;
    }
    switch (code) {
      case 'management-required': return this.localizedResource($r('app.string.desktop_plugin_reason_management_required'));
      case 'unaddressable': return this.localizedResource($r('app.string.desktop_plugin_reason_unaddressable'));
      case 'unknown-plugin': return this.localizedResource($r('app.string.desktop_plugin_reason_unknown_plugin'));
      case 'invalid-spec': return this.localizedResource($r('app.string.desktop_plugin_reason_invalid_spec'));
      case 'already-installed': return this.localizedResource($r('app.string.desktop_plugin_reason_already_installed'));
      case 'ambiguous-install': return this.localizedResource($r('app.string.desktop_plugin_reason_ambiguous_install'));
      case 'not-bundle': return this.localizedResource($r('app.string.desktop_plugin_reason_not_bundle'));
      case 'not-removable': return this.localizedResource($r('app.string.desktop_plugin_reason_not_removable'));
      case 'stop-profile': return this.localizedResource($r('app.string.desktop_plugin_reason_stop_profile'));
      case 'bundle-in-use': return this.localizedResource($r('app.string.desktop_plugin_reason_bundle_in_use'));
      case 'stale-approval': return this.localizedResource($r('app.string.desktop_plugin_reason_stale_approval'));
      case 'unexpected-package': return this.localizedResource($r('app.string.desktop_plugin_reason_unexpected_package'));
      default:
        return this.model.problemDiagnostic || this.localizedResource($r('app.string.desktop_plugin_reason_operation_error'));
    }
  }

  /** 取无参原文并替换 `%s`/`%1$s`（带参 getStringSync 在本机 API 26 会抛错）。 */
  private fillResource(res: Resource, value: string): string {
    const raw = this.localizedResource(res);
    if (raw.includes('%1$s')) { return raw.replace('%1$s', value); }
    if (raw.includes('%s')) { return raw.replace('%s', value); }
    return raw + value;
  }

  private failureReason(): ResourceStr {
    const code = this.model.problemCode;
    if (this.model.problemHasError && code !== '' && code !== 'operation-error') {
      const localized = this.codeReason(code);
      if (localized !== '') { return localized; }
    }
    if (this.model.problemHasError && (code === '' || code === 'operation-error')) {
      // WebUI `presentation.ts:110-124`：operation-error/无码只认结构化 diagnostic，空则本地化兜底。
      return this.model.problemDiagnostic || $r('app.string.desktop_plugin_reason_operation_error');
    }
    if (this.model.problem) { return this.model.problem; }
    if (this.model.problemFallback !== undefined) { return this.model.problemFallback; }
    return $r('app.string.desktop_plugin_maintenance_failed');
  }

  private outcome(): MaintenanceOutcome {
    const error: MaintenanceTone = 'error';
    if (this.model.connectionLost) {
      return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_lost'),
        detail: $r('app.string.desktop_plugin_maintenance_update_lost_detail', this.model.problem || this.model.title) };
    }
    if (this.model.resultStep === 'check') {
      return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_refused', this.model.toVersion),
        detail: this.failureReason() };
    }
    if (this.model.resultStep === 'remove') {
      return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_remove_failed', this.model.fromVersion),
        detail: this.failureReason() };
    }
    const failed = this.model.application === 'failed' || this.model.application === 'cancelled';
    if (!failed) {
      if (this.model.application === 'restart-required') {
        return { tone: 'warn', title: $r('app.string.desktop_plugin_maintenance_update_restart', this.model.toVersion),
          detail: this.restartDetail() };
      }
      return { tone: 'success', title: $r('app.string.desktop_plugin_maintenance_update_done', this.model.toVersion),
        detail: $r('app.string.desktop_plugin_maintenance_update_done_detail') };
    }
    if (!this.model.restoreReported) {
      return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_kept', this.model.toVersion),
        detail: $r('app.string.desktop_plugin_maintenance_update_kept_detail', this.model.fromVersion, this.failureReason()) };
    }
    if (this.model.restore === 'applied' || this.model.restore === 'restart-required') {
      return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_restored', this.model.fromVersion),
        detail: this.restoredDetail() };
    }
    return { tone: error, title: $r('app.string.desktop_plugin_maintenance_update_broken'),
      detail: $r('app.string.desktop_plugin_maintenance_update_broken_detail', this.model.fromVersion, this.model.toVersion,
        this.model.title) };
  }

  /** WebUI `restartText('restartNotice', reason, t)`: the Host's reason follows the restart sentence. */
  private restartReasonText(): Resource | undefined {
    switch (this.model.restartReason) {
      case 'no-hmr': return $r('app.string.desktop_plugin_maintenance_restart_reason_no_hmr');
      case 'package-moved': return $r('app.string.desktop_plugin_maintenance_restart_reason_package_moved');
      case 'host-module': return $r('app.string.desktop_plugin_maintenance_restart_reason_host_module');
      case 'unmanaged-plugin': return $r('app.string.desktop_plugin_maintenance_restart_reason_unmanaged_plugin');
      case 'module-comparison': return $r('app.string.desktop_plugin_maintenance_restart_reason_module_comparison');
      default: return undefined;
    }
  }

  private localizedResource(res: Resource): string {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
    } catch (error) {
      return '';
    }
  }

  private resourceString(value: ResourceStr): string {
    if (typeof value === 'string') { return value; }
    return this.localizedResource(value);
  }

  /**
   * WebUI `versions.tsx:381-388`：回滚成功句后只在目标失败带类型化拒绝（非 operation-error）时追加原因；
   * 中文句号收尾不额外分隔，英文句点后补一个空格（`sentenceSeparator` 等价）。
   */
  private restoredDetail(): ResourceStr {
    const base = this.localizedResource($r('app.string.desktop_plugin_maintenance_update_restored_detail',
      this.model.fromVersion, this.model.toVersion));
    if (base === '' || !this.model.problemHasError || this.model.problemCode === '' ||
      this.model.problemCode === 'operation-error') {
      return $r('app.string.desktop_plugin_maintenance_update_restored_detail', this.model.fromVersion, this.model.toVersion);
    }
    const reason = this.resourceString(this.failureReason());
    if (reason === '') {
      return $r('app.string.desktop_plugin_maintenance_update_restored_detail', this.model.fromVersion, this.model.toVersion);
    }
    return base + (base.endsWith('.') ? ' ' : '') + reason;
  }

  private restartDetail(): ResourceStr {
    let reason = '';
    const local = this.restartReasonText();
    if (local !== undefined) { reason = this.localizedResource(local); }
    let notice = this.localizedResource($r('app.string.desktop_plugin_maintenance_restart_notice'));
    if (notice === '') { return reason !== '' ? reason : $r('app.string.desktop_plugin_maintenance_restart'); }
    if (notice.includes('%1$s') || notice.includes('%s')) {
      notice = notice.replace('%1$s', reason).replace('%s', reason);
    } else if (reason !== '') {
      notice = notice + ' ' + reason;
    }
    return notice.trimEnd();
  }

  private toneBackground(tone: MaintenanceTone): Resource {
    if (tone === 'error') { return $r('app.color.desktop_state_error_background_strong'); }
    if (tone === 'warn') { return $r('app.color.desktop_surface_warn_tint'); }
    if (tone === 'info') { return $r('app.color.desktop_state_business_background'); }
    if (tone === 'success') { return $r('app.color.desktop_state_success_background'); }
    return $r('app.color.workspace_selection');
  }

  private toneColor(tone: MaintenanceTone): Resource {
    if (tone === 'error') { return $r('app.color.desktop_state_error_primary'); }
    if (tone === 'warn') { return $r('app.color.desktop_state_warn_primary'); }
    if (tone === 'success') { return $r('app.color.desktop_state_success_primary'); }
    return $r('sys.color.font_secondary');
  }

  private toneIcon(tone: MaintenanceTone): Resource {
    if (tone === 'error') { return $r('app.media.dsh_dock_close_danger'); }
    if (tone === 'warn') { return $r('app.media.dsh_action_card_warning'); }
    if (tone === 'success') { return $r('app.media.dsh_dock_check'); }
    return $r('app.media.dsh_session_download');
  }

  @Builder
  private RemoveConfirmation() {
    // WebUI 卸载确认走标准 `Modal`：`Modal.module.css:33-151`（header 22/24/12、标题 16/24/500、
    // 关闭 28×28 radius-sm、description 14/22 label-primary、footer 底距 24 与内容间隔 20）。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_plugin_remove_title', this.model.title)).key('desktopPluginRemoveTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopPluginRemoveClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          // WebUI Modal.module.css:117-121 .close:hover = interactive-bg-hover；系统 Auto 会叠加 20% 白。
          .backgroundColor(this.hoverFooter === 'close' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((isHover: boolean): void => { this.setHover('close', isHover); })
          .accessibilityText($r('app.string.a11y_close_plugin_maintenance')).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick(this.onClose).hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Text($r('app.string.desktop_plugin_remove_description')).key('desktopPluginRemoveDescription')
        .width('100%').fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22
        .fontColor($r('sys.color.font_primary'))
        .padding({ left: 24, right: 24 })
      Row({ space: 8 }) {
        // WebUI PluginManagerPage.tsx:1628-1634：cancel = outline md（h36/r12/0 14/0.5 border-l3/透明底，hover interactive-bg-hover，
        // 禁用 0.4）；confirm = primary md + `.dangerButton`（PluginManagerPage.module.css:1487-1490：
        // primary-fill 与 hover 均为 state-error-primary，前景 label-primary-foreground）。
        Button($r('app.string.desktop_plugin_maintenance_cancel'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginRemoveCancel').defaultFocus(true).height(36).padding({ left: 14, right: 14 })
          .borderRadius(Radius.M).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoverFooter === 'removeCancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((isHover: boolean): void => { this.setHover('removeCancel', isHover); })
          .onClick(this.onClose).hoverEffect(HoverEffect.None)
        Button($r('app.string.desktop_plugin_maintenance_remove_action'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginRemoveConfirm').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor($r('app.color.desktop_state_error_primary'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick(this.onConfirm).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })
    }.key('desktopPluginRemoveDialog').width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_plugin_remove_title', this.model.title))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }

  build() {
    if (this.model.action === 'remove') {
      if (this.model.phase === 'confirm') { this.RemoveConfirmation() }
    } else {
      this.UpdateDialog()
    }
  }

  private closeAllowed(): boolean {
    return this.model.phase !== 'running';
  }

  // WebUI versions.tsx:413-417：更新运行中忽略关闭；卸载确认与取消/关闭钮同义。
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (this.closeAllowed()) { this.onClose(); }
    });
  }

  /** WebUI `BuildApproval`: pending install scripts, their consequence, and the allow-and-retry action. */
  @Builder
  private UpdateBuildApproval() {
    Column({ space: 8 }) {
      Text($r('app.string.desktop_plugin_install_build_approval_title'))
        .width('100%').fontSize(Fs.COMPACT).fontWeight(600) // token-exempt: WebUI BuildApproval .approvalTitle 13/600
      Text($r('app.string.desktop_plugin_install_build_approval_description'))
        .width('100%').fontSize(12.5).lineHeight(18).fontColor($r('sys.color.font_secondary')) // token-exempt: WebUI BuildApproval description 12.5/18
      Scroll() {
        Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {
          ForEach(this.model.pendingBuilds, (name: string, index: number): void => {
            Text(name).key('desktopPluginMaintenancePendingBuild-' + index).fontFamily(this.codeFamily)
              .fontSize(Fs.CAPTION).padding({ left: 8, right: 8, top: 2, bottom: 2 }).borderRadius(Radius.S)
              .backgroundColor($r('app.color.desktop_surface_layer3')).constraintSize({ maxWidth: '100%' })
          }, (name: string, index: number): string => index + ':' + name)
        }.width('100%')
      }.width('100%').constraintSize({ maxHeight: 144 }).align(Alignment.TopStart).scrollBar(BarState.Auto)
      .fadingEdge(true)
      Text($r('app.string.desktop_plugin_install_build_approval_consequence'))
        .key('desktopPluginMaintenanceBuildApprovalWarning').width('100%').fontSize(12.5).lineHeight(18) // token-exempt: BuildApproval consequence 12.5/18
        .fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_plugin_install_build_approval_caution'))
        .width('100%').fontSize(12.5).lineHeight(18).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary')) // token-exempt: BuildApproval caution 12.5/18
      Button($r('app.string.desktop_plugin_install_build_approval_retry'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginMaintenanceApproveBuilds').width('100%').height(40).borderRadius(Radius.M)
        .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .backgroundColor(this.primaryFill('approve'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onHover((isHover: boolean): void => { this.setHover('approve', isHover); })
        .onClick((): void => { this.onApproveBuilds(); }).hoverEffect(HoverEffect.None)
    }.key('desktopPluginMaintenanceBuildApproval').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 14, right: 14, top: 12, bottom: 12 }).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  @Builder
  private UpdateOutcomes() {
    Row({ space: 12 }) {
      Stack() {
        Image(this.toneIcon(this.outcome().tone)).width(14).height(14).supportSvg2(true).draggable(false)
          .colorFilter(this.toneColor(this.outcome().tone)).accessibilityLevel('no')
      }.width(32).height(32).borderRadius(Radius.PILL).backgroundColor(this.toneBackground(this.outcome().tone))
      Column({ space: 2 }) {
        Text(this.outcome().title).key('desktopPluginMaintenanceResult').fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI parity lineHeight
          .fontWeight(FontWeight.Medium).width('100%')
        Text(this.outcome().detail).key('desktopPluginMaintenanceResultDetail')
          .fontSize(12.5).lineHeight(18) // token-exempt: WebUI .versionSummarySub 12.5/18
          .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(VerticalAlign.Top).key('desktopPluginMaintenanceOutcome')
      .accessibilityGroup(true).accessibilityLevel('yes')
    if (this.model.compatibility !== undefined) {
      DesktopPluginCompatibilityNotice({ problem: this.model.compatibility })
    }
  }

  @Builder
  private UpdateSteps() {
    Column({ space: 12 }) {
      ForEach(this.steps(), (step: string, index: number): void => {
        Row({ space: 10 }) {
          Stack() {
            if (this.stepState(step, index === this.steps().length - 1) === 'running') {
              LoadingProgress().width(12).height(12).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
            } else if (this.stepState(step, index === this.steps().length - 1) === 'done') {
              Image($r('app.media.dsh_dock_check')).width(12).height(12).supportSvg2(true).draggable(false)
                .colorFilter($r('app.color.desktop_state_success_primary')).accessibilityLevel('no')
            } else if (this.stepState(step, index === this.steps().length - 1) === 'failed') {
              Image($r('app.media.dsh_dock_close_danger')).width(12).height(12).supportSvg2(true).draggable(false)
                .colorFilter($r('app.color.desktop_state_error_primary')).accessibilityLevel('no')
            }
          }.width(20).height(20).borderRadius(Radius.PILL)
            .backgroundColor(this.stepState(step, index === this.steps().length - 1) === 'done' ?
              $r('app.color.desktop_state_success_background') : this.stepState(step, index === this.steps().length - 1) === 'failed' ?
                $r('app.color.desktop_state_error_background_strong') : Color.Transparent)
            .border({ width: this.stepState(step, index === this.steps().length - 1) === 'unknown' ? 0.5 : 0,
              color: $r('app.color.desktop_hairline_l3') })
          Text(this.stepLabel(step)).key('desktopPluginMaintenanceStep-' + step)
            .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .updateStep 13/20
            .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        }.width('100%').alignItems(VerticalAlign.Center)
      }, (step: string): string => step)
    }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.composer_selector_fill'))
  }

  @Builder
  private UpdateDialog() {
    // WebUI `versions.tsx:415-484` 标准 `Modal`（`Modal.module.css:33-151`：header 22/24/12、title 16/24/500、
    // close 28×28 radius-sm、body margin-top 8 + 左右 24、footer 间隔 20 + 卡片底距 24）
    // + `PluginManagerPage.module.css:2214-2297` `.updateBody{gap:16}`、`.updateVersions` 卡
    // （padding 20/16、radius md、bg-module-platform、版本号 16/24、旧版本 label-tertiary）、
    // `.updateSteps` 卡（padding 12/16、gap 10、13/20）、`.updateOutput`（max-height 200、
    // padding 10/12、radius md、等宽 11.5/16 label-secondary）。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_plugin_maintenance_update_title', this.model.title))
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopPluginMaintenanceHeaderClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .accessibilityText($r('app.string.a11y_close_plugin_maintenance'))
          // WebUI `closeDialog` 在运行中忽略关闭（`versions.tsx:413`），按钮保持原样但不可点。
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { if (this.closeAllowed()) { this.onClose(); } }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Column({ space: 16 }) {
        Row({ space: 16 }) {
          Text(this.model.fromVersion).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: .updateVersions .versionNumber 16/24
            .fontColor($r('sys.color.font_tertiary'))
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
          Text(this.model.toVersion).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: .updateVersions .versionNumber 16/24
            .fontColor($r('sys.color.font_primary'))
        }.width('100%').justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
          .padding({ left: 16, right: 16, top: 20, bottom: 20 })
          .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
        if (this.model.catalog !== undefined) {
          Column({ space: 4 }) {
            Text($r('app.string.desktop_plugin_catalog_source')).fontSize(Fs.COMPACT)
            Text(this.model.catalog.fromSource).key('desktopPluginMaintenanceSourceFrom')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
            Text(this.model.catalog.targetSpec).key('desktopPluginMaintenanceSourceTo')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
          }.key('desktopPluginMaintenanceSourceChange').width('100%').alignItems(HorizontalAlign.Start)
        } else if (this.model.phase === 'confirm' && this.sourceName) {
          Row({ space: 8 }) {
            Text($r('app.string.desktop_plugin_maintenance_update_source')).fontSize(Fs.CAPTION)
              .lineHeight(18).fontColor($r('sys.color.font_tertiary')) // token-exempt: WebUI parity lineHeight
            Text(this.sourceName).key('desktopPluginMaintenanceUpdateSource').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
              .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
          }.key('desktopPluginMaintenanceUpdateSourceRow').width('100%').alignItems(VerticalAlign.Center)
        }
        if (this.model.phase === 'confirm') {
          Text($r('app.string.desktop_plugin_maintenance_update_description', this.model.fromVersion, this.model.toVersion))
            .width('100%').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .updateText 13/20
            .fontColor($r('sys.color.font_secondary'))
        } else if (this.model.phase === 'running') {
          this.UpdateSteps()
        } else if (this.model.phase === 'done') {
          this.UpdateOutcomes()
        }
        if (this.model.phase === 'done' && this.model.pendingBuilds.length > 0) {
          this.UpdateBuildApproval()
        }
        if (this.model.phase === 'done' && this.model.approvedBuilds.length > 0) {
          // WebUI `PluginManagerPage.module.css:1402-1411` `.result`：success 10% 盒、padding 8/12、radius 12、13/20。
          Text($r('app.string.desktop_plugin_install_build_approval_receipt', this.model.approvedBuilds.join(', ')))
            .key('desktopPluginMaintenanceApprovedReceipt').width('100%').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .result 13/20
            .fontColor($r('sys.color.font_primary'))
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_state_success_background'))
            .accessibilityLevel('yes')
        }
        if (this.model.output) {
          // WebUI `versions.tsx:461-468`：`aria-expanded` + 12px chevron（展开旋转 180°）。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Text($r('app.string.desktop_plugin_maintenance_update_output')).fontSize(Fs.COMPACT)
                .fontColor($r('sys.color.font_secondary'))
              Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
                .colorFilter($r('sys.color.font_secondary')).draggable(false).accessibilityLevel('no')
                .rotate({ angle: this.showOutput ? 180 : 0 })
            }
          }.key('desktopPluginMaintenanceOutputToggle').height(24).padding(0).borderRadius(Radius.XS)
            .accessibilitySelected(this.showOutput)
            .accessibilityDescription(this.showOutput ?
              $r('app.string.desktop_plugin_details_expanded') : $r('app.string.desktop_plugin_details_collapsed'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.showOutput = !this.showOutput; }).hoverEffect(HoverEffect.Auto)
          if (this.showOutput) {
            Scroll() {
              Text(this.model.output).width('100%').fontFamily(this.codeFamily)
                .fontSize(11.5).lineHeight(16) // token-exempt: .updateOutput 11.5/16 等宽
                .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
                .padding({ left: 12, right: 12, top: 10, bottom: 10 })
            }.width('100%').constraintSize({ maxHeight: 200 }).align(Alignment.TopStart)
            .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
            .fadingEdge(true)
          }
        }
        if (this.model.phase === 'done') {
          this.UpdateSteps()
        }
      }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 8 }).alignItems(HorizontalAlign.Start)
      Row({ space: 8 }) {
        Blank()
        if (this.model.phase === 'running') {
          // WebUI `versions.tsx:427-428`：运行中 footer 保留禁用的 outline「正在更新」（h36 / r12 / 0.5 l3 描边）。
          Button($r('app.string.desktop_plugin_maintenance_updating'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginMaintenanceUpdating').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .focusBox(desktopFocusBox()).focusOnTouch(false).enabled(false).opacity(0.4).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
        } else if (this.model.phase === 'confirm' || this.model.pendingBuilds.length > 0) {
          // WebUI `versions.tsx:422-430` outline：透明底 + 0.5 hairline-l3 + label-primary + h36/r12；hover interactive-bg-hover。
          Button(this.model.phase === 'confirm' ? $r('app.string.desktop_plugin_maintenance_cancel') :
            $r('app.string.desktop_plugin_maintenance_update_finish'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginMaintenanceClose').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .backgroundColor(this.hoverFooter === 'outline' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontColor($r('sys.color.font_primary')).onClick(this.onClose)
            .onHover((isHover: boolean): void => { this.setHover('outline', isHover); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
          if (this.model.phase === 'confirm') {
            // WebUI primary：button-primary-fill 底（= label-primary 色阶）+ label-primary-foreground 字，h36/r12。
            Button($r('app.string.desktop_plugin_maintenance_update_action'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopPluginMaintenanceConfirm').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
              .backgroundColor(this.primaryFill('confirm'))
              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onHover((isHover: boolean): void => { this.setHover('confirm', isHover); })
              .onClick(this.onConfirm).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
          }
        } else {
          Button($r('app.string.desktop_plugin_maintenance_update_finish'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginMaintenanceClose').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .backgroundColor(this.primaryFill('finish'))
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((isHover: boolean): void => { this.setHover('finish', isHover); })
            .onClick(this.onClose).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
        }
      }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 20 })
    }.key('desktopPluginMaintenanceDialog').width('100%')
      .padding({ bottom: 24 }).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_plugin_maintenance_update_title', this.model.title))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}