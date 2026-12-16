import { DesktopPluginMaintenance } from './DesktopPluginMaintenance';
import { DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopPluginMaintenanceDialog {
  @ObjectLink model: DesktopPluginMaintenance;
  @Prop codeFamily: string = 'monospace';
  onConfirm: () => void = (): void => {};
  onClose: () => void = (): void => {};
  @State private showOutput: boolean = false;

  private stepLabel(): Resource {
    switch (this.model.step) {
      case 'checking': return $r('app.string.desktop_plugin_maintenance_checking');
      case 'removing': return $r('app.string.desktop_plugin_maintenance_removing');
      case 'installing': return $r('app.string.desktop_plugin_maintenance_installing');
      case 'restoring': return $r('app.string.desktop_plugin_maintenance_restoring');
      default: return $r('app.string.desktop_plugin_maintenance_waiting');
    }
  }

  private resultLabel(): Resource {
    if (this.model.connectionLost) { return $r('app.string.desktop_plugin_maintenance_unknown'); }
    if (this.model.application === 'applied') { return $r('app.string.desktop_plugin_maintenance_done'); }
    if (this.model.application === 'restart-required') { return $r('app.string.desktop_plugin_maintenance_restart'); }
    if (this.model.resultStep === 'check') { return $r('app.string.desktop_plugin_compatibility_update_refused'); }
    if (this.model.resultStep === 'remove') { return $r('app.string.desktop_plugin_compatibility_update_removal_failed'); }
    if (this.model.resultStep === 'install' && !this.model.restoreReported &&
      (this.model.application === 'failed' || this.model.application === 'cancelled')) {
      return $r('app.string.desktop_plugin_compatibility_update_previous_kept', this.model.fromVersion);
    }
    return $r('app.string.desktop_plugin_maintenance_failed');
  }

  private restoreLabel(): Resource {
    if (this.model.restore === 'applied') {
      return $r('app.string.desktop_plugin_compatibility_update_previous_restored', this.model.fromVersion);
    }
    if (this.model.restore === 'restart-required') {
      return $r('app.string.desktop_plugin_compatibility_update_previous_restart', this.model.fromVersion);
    }
    return $r('app.string.desktop_plugin_maintenance_restore_failed');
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
          .accessibilityText($r('app.string.a11y_close_plugin_maintenance')).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Text($r('app.string.desktop_plugin_remove_description')).key('desktopPluginRemoveDescription')
        .width('100%').fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22
        .fontColor($r('sys.color.font_primary'))
        .padding({ left: 24, right: 24 })
      Row({ space: 8 }) {
        Button($r('app.string.desktop_plugin_maintenance_cancel'), { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginRemoveCancel').defaultFocus(true).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_plugin_maintenance_remove_action'),
          { buttonStyle: ButtonStyleMode.EMPHASIZED, role: ButtonRole.ERROR })
          .key('desktopPluginRemoveConfirm').onClick(this.onConfirm).hoverEffect(HoverEffect.Auto)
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
          .onClick((): void => { if (this.closeAllowed()) { this.onClose(); } }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Column({ space: 16 }) {
        Text(this.model.title).width('100%').fontSize(Fs.SECONDARY).lineHeight(22)
        Row({ space: 16 }) {
          Text(this.model.fromVersion).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: .updateVersions .versionNumber 16/24
            .fontColor($r('sys.color.font_tertiary'))
          Text('→').fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: .updateVersions 图标行高
            .fontColor($r('sys.color.font_tertiary'))
          Text(this.model.toVersion).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: .updateVersions .versionNumber 16/24
            .fontColor($r('sys.color.font_primary'))
        }.width('100%').justifyContent(FlexAlign.Center).padding({ left: 16, right: 16, top: 20, bottom: 20 })
          .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_panel'))
        if (this.model.catalog !== undefined) {
          Column({ space: 4 }) {
            Text($r('app.string.desktop_plugin_catalog_source')).fontSize(Fs.COMPACT)
            Text(this.model.catalog.fromSource).key('desktopPluginMaintenanceSourceFrom')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
            Text(this.model.catalog.targetSpec).key('desktopPluginMaintenanceSourceTo')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.brand')).copyOption(CopyOptions.LocalDevice)
          }.key('desktopPluginMaintenanceSourceChange').width('100%').alignItems(HorizontalAlign.Start)
        }
        if (this.model.phase === 'confirm') {
          Text($r('app.string.desktop_plugin_maintenance_update_note'))
            .width('100%').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .updateText 13/20
            .fontColor($r('sys.color.font_secondary'))
        } else if (this.model.phase === 'running') {
          Row({ space: 10 }) {
            LoadingProgress().width(20).height(20).accessibilityLevel('no')
            Text(this.stepLabel()).key('desktopPluginMaintenanceStep').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .updateStep 13/20
              .fontColor($r('sys.color.font_primary')).layoutWeight(1)
          }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.workspace_panel'))
        } else if (this.model.phase === 'done') {
          Text(this.resultLabel()).width('100%').key('desktopPluginMaintenanceResult').fontSize(Fs.SECONDARY)
          if (this.model.compatibility !== undefined) {
            DesktopPluginCompatibilityNotice({ problem: this.model.compatibility })
          } else if (this.model.problem) {
            Text(this.model.problem).width('100%').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .error 13/20
              .fontColor($r('app.color.desktop_state_error_primary'))
          }
          if (this.model.restore) {
            Text(this.restoreLabel())
              .key('desktopPluginMaintenanceRestore').width('100%').fontSize(Fs.COMPACT)
          }
        }
        if (this.model.output) {
          Button(this.showOutput ? $r('app.string.desktop_plugin_maintenance_hide_output') :
            $r('app.string.desktop_plugin_maintenance_show_output'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
            .onClick((): void => { this.showOutput = !this.showOutput; }).hoverEffect(HoverEffect.Auto)
          if (this.showOutput) {
            Scroll() {
              Text(this.model.output).width('100%').fontFamily(this.codeFamily)
                .fontSize(11.5).lineHeight(16) // token-exempt: .updateOutput 11.5/16 等宽
                .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
                .padding({ left: 12, right: 12, top: 10, bottom: 10 })
            }.width('100%').constraintSize({ maxHeight: 200 }).align(Alignment.TopStart)
            .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_panel'))
            .fadingEdge(true)
          }
        }
      }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 8 }).alignItems(HorizontalAlign.Start)
      Row({ space: 8 }) {
        Blank()
        if (this.model.phase === 'running') {
          // WebUI `versions.tsx:427-428`：运行中 footer 保留禁用的 outline「正在更新」。
          Button($r('app.string.desktop_plugin_maintenance_updating'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginMaintenanceUpdating').enabled(false).hoverEffect(HoverEffect.Auto)
        } else {
          Button(this.model.phase === 'confirm' ? $r('app.string.desktop_plugin_maintenance_cancel') :
            $r('app.string.desktop_plugin_maintenance_close'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopPluginMaintenanceClose').onClick(this.onClose).hoverEffect(HoverEffect.Auto)
          if (this.model.phase === 'confirm') {
            Button($r('app.string.desktop_plugin_maintenance_update_action'))
              .key('desktopPluginMaintenanceConfirm').onClick(this.onConfirm).hoverEffect(HoverEffect.Auto)
          }
        }
      }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 20 })
    }.key('desktopPluginMaintenanceDialog').width('100%')
      .padding({ bottom: 24 }).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_plugin_maintenance_update_title', this.model.title))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
