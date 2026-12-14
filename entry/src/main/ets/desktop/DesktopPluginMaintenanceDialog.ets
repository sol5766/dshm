import { DesktopPluginMaintenance } from './DesktopPluginMaintenance';
import { DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import { Fs } from 'appstate';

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
    Column({ space: 14 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_plugin_remove_title', this.model.title)).key('desktopPluginRemoveTitle')
          .fontSize(Fs.TITLE_M).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopPluginRemoveClose').width(30).height(30).padding(0)
          .accessibilityText($r('app.string.a11y_close_plugin_maintenance')).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Text($r('app.string.desktop_plugin_remove_description')).key('desktopPluginRemoveDescription')
        .width('100%').fontSize(Fs.SECONDARY).lineHeight(21).fontColor($r('sys.color.font_secondary'))
      Row({ space: 8 }) {
        Button($r('app.string.desktop_plugin_maintenance_cancel'), { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginRemoveCancel').defaultFocus(true).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_plugin_maintenance_remove_action'),
          { buttonStyle: ButtonStyleMode.EMPHASIZED, role: ButtonRole.ERROR })
          .key('desktopPluginRemoveConfirm').onClick(this.onConfirm).hoverEffect(HoverEffect.Auto)
      }.width('100%').justifyContent(FlexAlign.End)
    }.key('desktopPluginRemoveDialog').padding(24).width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    if (this.model.action === 'remove') {
      if (this.model.phase === 'confirm') { this.RemoveConfirmation() }
    } else {
      this.UpdateDialog()
    }
  }

  @Builder
  private UpdateDialog() {
    Column({ space: 14 }) {
      Text($r('app.string.desktop_plugin_maintenance_update'))
        .fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600).width('100%')
      Text(this.model.title).width('100%').fontSize(Fs.SECONDARY).lineHeight(22)
      Text(this.model.fromVersion + ' → ' + this.model.toVersion)
        .width('100%').fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary'))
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
          .width('100%').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
      } else if (this.model.phase === 'running') {
        Row({ space: 8 }) {
          LoadingProgress().width(20).height(20).accessibilityLevel('no')
          Text(this.stepLabel()).key('desktopPluginMaintenanceStep').fontSize(Fs.SECONDARY)
        }.width('100%')
      } else if (this.model.phase === 'done') {
        Text(this.resultLabel()).width('100%').key('desktopPluginMaintenanceResult').fontSize(Fs.SECONDARY)
        if (this.model.compatibility !== undefined) {
          DesktopPluginCompatibilityNotice({ problem: this.model.compatibility })
        } else if (this.model.problem) {
          Text(this.model.problem).width('100%').fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error'))
        }
        if (this.model.restore) {
          Text(this.restoreLabel())
            .key('desktopPluginMaintenanceRestore').width('100%').fontSize(Fs.COMPACT)
        }
      }
      if (this.model.output) {
        Button(this.showOutput ? $r('app.string.desktop_plugin_maintenance_hide_output') :
          $r('app.string.desktop_plugin_maintenance_show_output'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .onClick((): void => { this.showOutput = !this.showOutput; }).hoverEffect(HoverEffect.Auto)
        if (this.showOutput) {
          Scroll() {
            Text(this.model.output).width('100%').fontFamily(this.codeFamily).fontSize(Fs.CAPTION).copyOption(CopyOptions.LocalDevice)
          }.width('100%').constraintSize({ maxHeight: 160 })
          .fadingEdge(true)
        }
      }
      if (this.model.phase !== 'running') {
        Row({ space: 8 }) {
          Blank()
          Button(this.model.phase === 'confirm' ? $r('app.string.desktop_plugin_maintenance_cancel') :
            $r('app.string.desktop_plugin_maintenance_close'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopPluginMaintenanceClose').onClick(this.onClose).hoverEffect(HoverEffect.Auto)
          if (this.model.phase === 'confirm') {
            Button($r('app.string.desktop_plugin_maintenance_update_action'))
              .key('desktopPluginMaintenanceConfirm').onClick(this.onConfirm).hoverEffect(HoverEffect.Auto)
          }
        }.width('100%')
      }
    }.key('desktopPluginMaintenanceDialog').width('100%').padding(24).alignItems(HorizontalAlign.Start)
  }
}
