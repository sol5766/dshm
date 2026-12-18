import { DesktopCordisRuntime } from './DesktopCordisRuntime';
import type { DesktopCordisPackage, DesktopCordisRow, DesktopCordisSnapshot } from './DesktopCordisRuntime';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';
import type { DesktopCordisNativeLocation, DesktopCordisNativeRow, DesktopCordisWebLocation } from './DesktopWorkspaceHandoff';
import { Fs, Radius } from 'appstate';

export interface DesktopCordisRestoreRequest {
  id: number;
  location: DesktopCordisNativeLocation;
}

@Component
export struct DesktopCordisControl {
  runtime?: DesktopCordisRuntime;
  @Prop sessionId: string = '';
  @Prop collapsed: boolean = false;
  @Prop viewportWidth: number = 0;
  @Prop viewportHeight: number = 0;
  @Prop @Watch('restoreRequested') requestedRestore?: DesktopCordisRestoreRequest = undefined;
  onRestoreConsumed: (id: number) => void = (): void => {};
  onWeb: (session: string, location: DesktopCordisWebLocation) => void = (): void => {};
  @State @Watch('rowsChanged') private rows: DesktopCordisRow[] = [];
  @State @Watch('problemChanged') private problem: string = '';
  @State private opened: boolean = false;
  @State private hovered: boolean = false;
  @State private hoveredAction: string = '';
  @State private versions: Map<string, string> = new Map();
  @State private pending: Set<string> = new Set();
  @State @Watch('errorsChanged') private errors: Map<string, ResourceStr> = new Map();
  private lastAnnounced: string = '';
  private approvals: Set<string> = new Set();
  private stopWatch?: () => void;
  private dismissedAt: number = 0;
  private active: boolean = false;
  private inventoryReady: boolean = false;
  private inventoryRows: DesktopCordisRow[] = [];
  private panelEpoch: number = 0;
  private consumedRestore?: number;

  aboutToAppear(): void {
    this.active = true;
    this.inventoryReady = false;
    const runtime = this.runtime;
    const stopWatch = runtime?.watch((snapshot: DesktopCordisSnapshot): void => {
      if (!this.active || this.runtime !== runtime) { return; }
      this.inventoryReady = snapshot.inventoryReady === true;
      this.inventoryRows = snapshot.inventoryRows;
      const approvals = new Set<string>();
      snapshot.rows.forEach((row: DesktopCordisRow): void => {
        if (row.approval) { approvals.add(row.approval); }
      });
      const previous = this.approvals;
      this.approvals = approvals;
      this.problem = snapshot.problem;
      this.rows = snapshot.rows;
      if (this.rows.length === 0) { this.closePanel(); }
      if (Array.from(approvals).some((id: string): boolean => !previous.has(id))) { this.showPanel(); }
      this.restoreRequested();
    });
    if (this.active) { this.stopWatch = stopWatch; }
    else { stopWatch?.(); }
  }

  aboutToDisappear(): void {
    this.active = false;
    this.hovered = false;
    this.hoveredAction = '';
    this.inventoryReady = false;
    this.inventoryRows = [];
    this.panelEpoch++;
    this.stopWatch?.();
    this.stopWatch = undefined;
  }

  /** SDK 无 live region：读失败/行动错误单次播报（R13 a11y #10）。 */
  private announce(key: string, message: string): void {
    const text = message.trim();
    if (!this.active || text === '') { return; }
    const token = key + '\u0000' + text;
    if (token === this.lastAnnounced) { return; }
    this.lastAnnounced = token;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private problemChanged(): void {
    if (this.problem.trim() === '') { this.lastAnnounced = ''; return; }
    this.announce('cordis-problem', this.problem);
  }

  private errorText(value: ResourceStr): string {
    if (typeof value === 'string') { return value.trim(); }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id).trim() ?? '';
    } catch (_) {
      return '';
    }
  }

  private errorsChanged(): void {
    const texts: string[] = [];
    this.errors.forEach((value: ResourceStr): void => {
      const text = this.errorText(value);
      if (text !== '') { texts.push(text); }
    });
    if (texts.length === 0) { this.lastAnnounced = ''; return; }
    this.announce('cordis-error', texts[texts.length - 1]);
  }

  private rowsChanged(): void {
    let problem = '';
    for (const row of this.rows) {
      if (row.problem.trim() !== '') { problem = row.problem; break; }
    }
    if (problem === '') { return; }
    this.announce('cordis-row', problem);
  }

  private showPanel(): void {
    this.panelEpoch++;
    this.opened = true;
  }

  private closePanel(): void {
    if (this.opened) {
      this.panelEpoch++;
      this.opened = false;
    }
    // R21-3 收口：面板关闭 / 卸载后自绘动作 hover 不残留。
    if (this.hoveredAction !== '') { this.hoveredAction = ''; }
  }

  private panelWidth(): number {
    return this.viewportWidth > 0 ? Math.max(1, Math.min(420, this.viewportWidth - 24)) : 420;
  }

  private panelBodyHeight(): number {
    return this.viewportHeight > 0 ? Math.max(1, this.viewportHeight * 0.6 - 44) : 384;
  }

  private restoreRequested(): void {
    const request = this.requestedRestore;
    if (!this.active || !this.inventoryReady || request === undefined || request.id === this.consumedRestore) { return; }
    this.consumedRestore = request.id;
    let matched = false;
    const versions = new Map(this.versions);
    for (const requested of request.location.rows) {
      if (request.location.rows.filter((other: DesktopCordisNativeRow): boolean =>
        other.pluginId === requested.pluginId).length !== 1) { continue; }
      const live = this.inventoryRows.filter((row: DesktopCordisRow): boolean => row.id === requested.pluginId);
      if (live.length !== 1) { continue; }
      const row = live[0];
      matched = true;
      if (row.approval || this.rows.some((projected: DesktopCordisRow): boolean =>
        projected.id === row.id && projected.session === row.session && !!projected.approval)) {
        versions.delete(row.id);
      } else if (requested.packageId !== undefined &&
        row.packages.filter((pkg: DesktopCordisPackage): boolean => pkg.id === requested.packageId).length === 1) {
        versions.set(row.id, requested.packageId);
      }
    }
    if (matched) {
      this.versions = versions;
      this.showPanel();
    }
    this.onRestoreConsumed(request.id);
  }


  private group(current: boolean): DesktopCordisRow[] {
    const rows = this.rows.filter((row: DesktopCordisRow): boolean => (row.session === this.sessionId) === current);
    return rows.sort((left: DesktopCordisRow, right: DesktopCordisRow): number =>
      Number(right.approval.length > 0) - Number(left.approval.length > 0));
  }

  private packageOf(row: DesktopCordisRow, id: string): DesktopCordisPackage | undefined {
    return row.packages.find((pkg: DesktopCordisPackage): boolean => pkg.id === id);
  }

  private selected(row: DesktopCordisRow): DesktopCordisPackage | undefined {
    return this.packageOf(row, row.approval ? row.target : this.versions.get(row.id) ?? '') ??
      this.packageOf(row, row.next) ?? this.packageOf(row, row.current) ?? row.packages[row.packages.length - 1];
  }

  private runningCount(): number {
    return this.rows.filter((row: DesktopCordisRow): boolean => !row.approval &&
      !(row.status === 'failed' && row.target === this.selected(row)?.id) &&
      row.running.length > 0 && this.packageOf(row, row.running)?.hasClient !== true).length;
  }

  private status(row: DesktopCordisRow): ResourceStr {
    if (row.approval) { return $r('app.string.desktop_cordis_pending'); }
    if (row.status === 'failed' && row.target === this.selected(row)?.id) {
      return $r('app.string.desktop_cordis_failed');
    }
    if (row.running) {
      return this.packageOf(row, row.running)?.hasClient === true ?
        $r('app.string.desktop_cordis_client_pending') : $r('app.string.desktop_cordis_running');
    }
    return $r('app.string.desktop_cordis_idle');
  }

  private statusDot(row: DesktopCordisRow): ResourceColor {
    // WebUI `CordisRunRow.module.css:66-81`：pending/business、approval/client-pending=warn-label、
    // running=success-primary、failed=error-primary、idle=tertiary。
    if (this.pending.has(row.id)) { return $r('app.color.desktop_state_business_primary'); }
    if (row.approval) { return $r('app.color.desktop_state_warn_label'); }
    if (row.status === 'failed' && row.target === this.selected(row)?.id) {
      return $r('app.color.desktop_state_error_primary');
    }
    if (row.running) {
      return this.packageOf(row, row.running)?.hasClient === true ?
        $r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_success_primary');
    }
    return $r('sys.color.font_tertiary');
  }

  private isLiveApproval(row: DesktopCordisRow): boolean {
    return this.active && !!row.approval && this.rows.filter((live: DesktopCordisRow): boolean =>
      live.id === row.id && live.session === row.session && live.approval === row.approval && live.target === row.target).length === 1;
  }

  private approveInWeb(row: DesktopCordisRow, approval: 'version' | 'plugin'): void {
    if (!row.target || !this.isLiveApproval(row) || this.pending.has(row.id)) { return; }
    this.closePanel();
    this.onWeb(this.sessionId || row.session,
      { pluginId: row.id, packageId: row.target, requestId: row.approval, approval: approval });
  }

  private decline(row: DesktopCordisRow): void {
    if (!this.isLiveApproval(row)) { return; }
    const epoch = this.panelEpoch;
    this.act(row, (runtime: DesktopCordisRuntime): Promise<ResourceStr> => runtime.decline(row), (): void => {
      if (this.panelEpoch === epoch) { this.closePanel(); }
    });
  }

  private versionMenu(row: DesktopCordisRow): MenuElement[] {
    return row.packages.map((pkg: DesktopCordisPackage): MenuElement => ({
      value: pkg.name + ' · ' + pkg.id,
      action: (): void => { this.versions = new Map(this.versions).set(row.id, pkg.id); }
    }));
  }

  private async act(row: DesktopCordisRow, action: (runtime: DesktopCordisRuntime) => Promise<ResourceStr>,
    onSuccess?: () => void): Promise<void> {
    const runtime = this.runtime;
    if (!this.active || runtime === undefined || this.pending.has(row.id)) { return; }
    const pending = new Set(this.pending);
    pending.add(row.id);
    this.pending = pending;
    const errors = new Map(this.errors);
    errors.delete(row.id);
    this.errors = errors;
    let error: ResourceStr = '';
    let succeeded = false;
    try {
      error = await action(runtime);
      succeeded = this.errorText(error) === '';
    } catch (_) {
      error = $r('app.string.desktop_cordis_failed');
    }
    if (!this.active || this.runtime !== runtime) { return; }
    if (this.errorText(error) !== '' && (!row.approval || this.isLiveApproval(row))) {
      this.errors = new Map(this.errors).set(row.id, error);
    }
    const remaining = new Set(this.pending);
    remaining.delete(row.id);
    this.pending = remaining;
    if (succeeded) { onSuccess?.(); }
  }

  private run(row: DesktopCordisRow, pkg?: DesktopCordisPackage): void {
    if (pkg === undefined) { return; }
    if (pkg.hasClient) { this.openWeb(row, pkg.id); }
    else { this.act(row, (runtime: DesktopCordisRuntime): Promise<ResourceStr> => runtime.run(row, pkg)); }
  }

  private openWeb(row: DesktopCordisRow, packageId: string): void {
    this.closePanel();
    this.onWeb(row.session, { pluginId: row.id, packageId: packageId, requestId: row.approval });
  }

  @Builder
  private Action(label: Resource, key: string, disabled: boolean, action: () => void, icon?: Resource,
    compatibility: boolean = false, iconWidth: number = 14) {
    // WebUI 行内动作钮 .actionButton（CordisPanel.module.css:320-328）：28×28、padding 0、999px 圆钮。
    if (icon !== undefined) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        // WebUI .actionButton 行内图标统一 currentColor = label-tertiary（CordisPanel.module.css:331）。
        Image(icon).width(iconWidth).height(14).colorFilter($r('app.color.desktop_surface_label_tertiary'))
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }
        .key(key).width(28).height(28).padding(0).borderRadius(Radius.PILL)
        .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText(label)
        .accessibilityDescription(compatibility ? this.getUIContext().getHostContext()?.resourceManager
          .getStringSync($r('app.string.desktop_cordis_open_web').id) ?? '' : '')
        .enabled(!disabled).onClick(action).hoverEffect(HoverEffect.Auto)
    } else {
      // 文字型动作（重试 / 回退，以及原生「在 WebUI 中打开」）：WebUI `.transitionActions button`
      // （CordisPanel.module.css:290-310）= padding 2 8、0.5px border-l3、999 胶囊、透明底、
      // label-secondary 11/18、hover interactive-bg-hover、disabled opacity .4。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary')) // token-exempt: WebUI .transitionActions button 11/18
      }
        .key(key).fontSize(Fs.MICRO).padding({ top: 2, bottom: 2, left: 8, right: 8 }).borderRadius(Radius.PILL)
        .backgroundColor(this.hoveredAction === key && !disabled ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => {
          if (hovered && !disabled) { this.hoveredAction = key; }
          else if (this.hoveredAction === key) { this.hoveredAction = ''; }
        })
        .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText(label)
        .accessibilityDescription(compatibility ? this.getUIContext().getHostContext()?.resourceManager
          .getStringSync($r('app.string.desktop_cordis_open_web').id) ?? '' : '')
        .enabled(!disabled).opacity(disabled ? 0.4 : 1).onClick(action)
    }
  }

  @Builder
  private Plugin(row: DesktopCordisRow) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text(row.id).fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary')).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: 114 })
        Text(this.selected(row)?.name ?? row.id).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        Circle().width(6).height(6).fill(this.statusDot(row))
        Text(this.status(row)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
      }.width('100%')
      if (row.packages.length > 1) {
        Row({ space: 6 }) {
          Text($r('app.string.desktop_cordis_version')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
          // radius-xs-exempt: WebUI 版本下拉 select 为 7px 圆角（CordisPanel.module.css:238-244 `.versionPicker select`）。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 6 }) {
              Text(this.selected(row)?.id ?? '').fontSize(Fs.CAPTION).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
            }
          }
          .key('desktopCordisVersions-' + row.id).height(28).borderRadius(7) // token-exempt: WebUI 版本下拉 select 固定 7px（CordisPanel.module.css:244）
          .enabled(!row.approval && !this.pending.has(row.id))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .bindMenu(this.versionMenu(row), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
        }
      }
      if (this.selected(row)?.purpose) {
        Text(this.selected(row)?.purpose ?? '').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
      Row({ space: 4 }) {
        if (row.approval) {
          this.Action($r('app.string.desktop_cordis_approve_version'), 'desktopCordisApproveVersion-' + row.id,
            !row.target || this.pending.has(row.id), (): void => this.approveInWeb(row, 'version'),
            $r('app.media.dsh_dock_check'), true)
          this.Action($r('app.string.desktop_cordis_approve_plugin'), 'desktopCordisApprovePlugin-' + row.id,
            !row.target || this.pending.has(row.id), (): void => this.approveInWeb(row, 'plugin'),
            $r('app.media.dsh_cordis_approve_plugin'), true, 17)
          this.Action($r('app.string.desktop_cordis_decline'), 'desktopCordisDecline-' + row.id,
            this.pending.has(row.id), (): void => this.decline(row), $r('app.media.dsh_dock_close'))
        } else {
          if (this.selected(row) !== undefined &&
            (this.selected(row)?.id !== row.running || this.selected(row)?.hasClient === true)) {
            this.Action(this.selected(row)?.hasClient === true ? $r('app.string.desktop_cordis_open_web') :
              $r('app.string.desktop_cordis_run'), 'desktopCordisRun-' + row.id, this.pending.has(row.id),
              (): void => { this.run(row, this.selected(row)); },
              this.selected(row)?.hasClient === true ? undefined : $r('app.media.dsh_dock_play'))
          }
          if (row.running) {
            this.Action($r('app.string.desktop_cordis_stop'), 'desktopCordisStop-' + row.id,
              this.pending.has(row.id), (): void => {
                this.act(row, (runtime: DesktopCordisRuntime): Promise<ResourceStr> => runtime.stop(row));
              }, $r('app.media.dsh_cordis_stop_fill'))
          }
          this.Action($r('app.string.desktop_cordis_remove'), 'desktopCordisRemove-' + row.id,
            this.pending.has(row.id), (): void => {
              this.act(row, (runtime: DesktopCordisRuntime): Promise<ResourceStr> => runtime.remove(row));
            }, $r('app.media.dsh_dock_trash'))
        }
      }.width('100%').justifyContent(FlexAlign.End)
      if (!row.approval && row.next && row.next !== row.current) {
        if (row.current) {
          Text($r('app.string.desktop_cordis_current', row.current)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
        Text($r('app.string.desktop_cordis_next', row.next)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        Row({ space: 4 }) {
          this.Action($r('app.string.desktop_cordis_retry'), 'desktopCordisRetry-' + row.id,
            this.pending.has(row.id), (): void => { this.run(row, this.packageOf(row, row.next)); })
          if (row.current) {
            this.Action($r('app.string.desktop_cordis_rollback'), 'desktopCordisRollback-' + row.id,
              this.pending.has(row.id), (): void => { this.run(row, this.packageOf(row, row.current)); })
          }
        }
      }
      if (this.errors.get(row.id) || row.problem) {
        Text(this.errors.get(row.id) || row.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
          .key('desktopCordisError-' + row.id)
      }
      if (row.running && row.running !== this.selected(row)?.id) {
        // WebUI `CordisPanel.tsx:421-425`：`${t('status.running')}: ${activePackage?.name ?? activeId} · ${activeId}`。
        Text($r('app.string.desktop_cordis_running_version',
          this.packageOf(row, row.running)?.name ?? row.running, row.running))
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
    }
    .key('desktopCordisRow-' + row.id)
    .width('100%').alignItems(HorizontalAlign.Start).padding(10).borderRadius(Radius.S)
    .border({ width: 1, color: $r('app.color.workspace_border') })
  }

  @Builder
  private Panel() {
    Column() {
      Text($r('app.string.desktop_cordis_title')).height(44).width('100%').padding({ left: 12, right: 12 })
        .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      Scroll() {
        Column({ space: 6 }) {
          if (this.problem) {
            // WebUI `CordisPanel.tsx:527-529` + `locales.ts:31`：`panel.readFailed`「读取插件清单失败：{message}」。
            Text($r('app.string.desktop_cordis_read_failed', this.problem)).key('desktopCordisProblem')
              .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
              .accessibilityGroup(true)
          }
          if (this.group(true).length > 0) {
            Text($r('app.string.desktop_cordis_group_current')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).padding({ top: 6 })
            ForEach(this.group(true), (row: DesktopCordisRow) => { this.Plugin(row) },
              (row: DesktopCordisRow): string => JSON.stringify(row))
          }
          if (this.group(false).length > 0) {
            Text($r('app.string.desktop_cordis_group_other')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).padding({ top: 6 })
            ForEach(this.group(false), (row: DesktopCordisRow) => { this.Plugin(row) },
              (row: DesktopCordisRow): string => JSON.stringify(row))
          }
        }.alignItems(HorizontalAlign.Start).width('100%').padding({ left: 12, right: 12, bottom: 12 })
      }.width('100%').constraintSize({ maxHeight: this.panelBodyHeight() })
      .fadingEdge(true)
    }.key('desktopCordisPanel').width(this.panelWidth())
  }

  build() {
    if (this.rows.length > 0) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          // R21-2：WebUI `CordisPanel.module.css:19-35` `.badge{color:label-primary}`，图标随 currentColor。
          Image($r('app.media.dsh_cordis_plugin_outline'))
            .width(this.collapsed ? 18 : 16).height(this.collapsed ? 18 : 16).supportSvg2(true)
            .colorFilter($r('sys.color.font_primary'))
            .draggable(false).accessibilityLevel('no')
          if (!this.collapsed) {
            Text('Cordis Plugin').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
              .layoutWeight(1).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            Text($r('app.string.desktop_cordis_count', this.runningCount())).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
          }
        }.width(this.collapsed ? 18 : '100%')
      }
      .key('desktopCordisToggle').width(this.collapsed ? 36 : '100%').height(this.collapsed ? 36 : 42)
      .borderRadius(this.collapsed ? 12 : 12)
      .padding({ left: this.collapsed ? 0 : 8, right: this.collapsed ? 0 : 10 })
      // WebUI `.panelEntry:hover / [aria-expanded]` 共用 interactive-bg-hover（8% 白）。
      .backgroundColor(this.opened || this.hovered ||
        this.rows.some((row: DesktopCordisRow): boolean => !!row.approval) ?
        $r('app.color.workspace_selection') : Color.Transparent)
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => { this.hovered = hovered; })
      .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText($r('app.string.desktop_cordis_title'))
      .accessibilitySelected(this.opened)
      .onClick((): void => {
        // ArkUI can dismiss the popup on pointer down and then deliver the anchor's click on release.
        if (!this.opened && Date.now() - this.dismissedAt < 150) { return; }
        if (this.opened) { this.closePanel(); }
        else { this.showPanel(); this.runtime?.refresh(); }
      })
      .bindPopup(this.opened, { builder: this.Panel(), placement: Placement.TopLeft,
        enableArrow: false, targetSpace: 8, focusable: true, mask: false,
        systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial,
        onStateChange: (event): void => {
          if (!event.isVisible && this.opened) {
            this.dismissedAt = Date.now();
            this.closePanel();
          }
        } })
    }
  }
}
