import { settings } from '@kit.BasicServicesKit';
import { desktopPreparingSkillTool } from './DesktopSkillToolModel';
import type { DesktopSkillToolView } from './DesktopSkillToolModel';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopSkillToolRow {
  @Prop @Watch('syncMotion') view: DesktopSkillToolView = desktopPreparingSkillTool();
  @Prop callId: string = '';
  @Prop open: boolean = false;
  @Prop inspectAvailable: boolean = false;
  @Prop bodySize: number = 14;
  @Prop bodyFamily: string = '';
  @Prop codeSize: number = 11;
  @Prop codeFamily: string = 'monospace';
  onToggle: () => void = (): void => {};
  onInspect: () => void = (): void => {};
  @State private hovered: boolean = false;
  @State private intensity: number = 1;
  private moving: boolean = false;
  private visible: boolean = false;

  private syncMotion(): void {
    const active = this.visible && (this.view.state === 'preparing' || this.view.state === 'running');
    if (active === this.moving) { return; }
    this.moving = active;
    if (!active) {
      this.getUIContext().animateTo({ duration: 0 }, (): void => { this.intensity = 1; });
      return;
    }
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) {
      try {
        const speed = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
          settings.domainName.DEVICE_SHARED);
        if (speed.length > 0 && Number(speed) === 0) { return; }
      } catch (_) {}
    }
    const ui = this.getUIContext();
    ui.animateToImmediately({ duration: 0 }, (): void => { this.intensity = 0.6; });
    ui.animateTo({ duration: 850, curve: Curve.EaseInOut, iterations: -1, playMode: PlayMode.Alternate },
      (): void => { this.intensity = 1; });
  }

  private status(): string {
    const label = this.view.state === 'preparing' ? $r('app.string.desktop_skill_tool_preparing') :
      this.view.state === 'running' ? $r('app.string.desktop_skill_tool_running') :
        this.view.state === 'failed' ? $r('app.string.desktop_skill_tool_failed') : undefined;
    return label === undefined ? '' : this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private summaryColor(): ResourceColor {
    // SkillRow.module.css:27-29 `.errorSummary` 取 --dsw-alias-state-error-primary。
    if (this.view.state === 'failed') { return $r('app.color.desktop_state_error_primary'); }
    // SkillRow.module.css:31-33 `.stoppedSummary` 取 --dsw-alias-state-warn-label（#DD8629）。
    if (this.view.state === 'stopped') { return $r('app.color.desktop_state_warn_label'); }
    if (this.hovered) { return $r('sys.color.font_secondary'); }
    return $r('sys.color.font_tertiary');
  }

  @Builder
  private Header() {
    Row({ space: 6 }) {
      Stack({ alignContent: Alignment.Center }) {
        Image(this.view.output && (this.open || this.hovered) ? $r('app.media.dsh_queue_chevron_down_outline') :
          $r('app.media.dsh_skill_outline'))
          .width(14 + desktopContentFontDelta(this.bodySize)).height(14 + desktopContentFontDelta(this.bodySize))
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }.width(16 + desktopContentFontDelta(this.bodySize))
      .height(16 + desktopContentFontDelta(this.bodySize)).accessibilityLevel('no')
      Text($r('app.string.desktop_skill_tool_title')).fontSize(desktopSecondaryFontSize(this.bodySize))
        .lineHeight(this.bodySize + 10)
        .fontFamily(this.bodyFamily)
        .fontColor(this.hovered ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary')).opacity(this.intensity)
      if (this.view.state !== 'preparing') {
        // SkillRow.module.css:8-15 `.separator` 取 --dsw-alias-label-caption。
        Circle().width(2).height(2).fill($r('app.color.desktop_surface_label_caption')).margin({ left: 2, right: 2 })
          .accessibilityLevel('no')
        Text(this.view.state === 'stopped' ? $r('app.string.desktop_skill_tool_stopped') : this.view.summary)
          .fontSize(desktopSecondaryFontSize(this.bodySize)).lineHeight(this.bodySize + 10).fontFamily(this.bodyFamily)
          .fontColor(this.summaryColor())
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).opacity(this.intensity)
      }
    }.width('100%').height(this.bodySize + 10).accessibilityDescription(this.status())
    .key('desktopSkillToolHeader-' + this.callId)
  }

  @Builder
  private Instructions() {
    Column() {
      // SkillRow.module.css:123-134：banner 面 + 0.5 底线 + 11/16/500 label-caption 色。
      Text($r('app.string.desktop_skill_tool_instructions')).width('100%').fontSize(Fs.MICRO).lineHeight(16)
        .fontWeight(500)
        .fontColor($r('app.color.desktop_surface_label_caption')).padding({ left: 12, right: 12, top: 8, bottom: 8 })
        .backgroundColor($r('app.color.desktop_code_block_banner_fill'))
        .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
      Scroll() {
        Text(this.view.output).key('desktopSkillInstructions-' + this.callId)
          .width('100%').fontSize(this.codeSize).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)
          // SkillRow.module.css:75-77 `.instructions[data-error]` 取 --dsw-alias-state-error-primary。
          .fontColor(this.view.state === 'failed' ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
          .padding({ left: 12, right: 12, top: 10, bottom: 12 })
      }.width('100%').constraintSize({ maxHeight: 260 }).scrollBar(BarState.Auto)
      .fadingEdge(true)
    }.width('100%').borderRadius(Radius.L).clip(true).border({ width: 0.5, color: $r('app.color.workspace_border') })
      .backgroundColor($r('app.color.markdown_code_block_fill')).margin({ top: 4, bottom: 4, left: 4 })
  }

  build() {
    Column({ space: 2 }) {
      if (this.view.output) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Header()
        }.key('desktopSkillToolRow-' + this.callId).width('100%').height(this.bodySize + 10).padding(0)
          .borderRadius(Radius.XS).focusBox(desktopFocusBox()).focusOnTouch(false).accessibilitySelected(this.open)
          .onHover((active: boolean): void => { this.hovered = active; }).onClick(this.onToggle).hoverEffect(HoverEffect.None)
      } else {
        this.Header()
      }
      if (this.open && this.view.output) {
        this.Instructions()
        if (this.inspectAvailable) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Image($r('app.media.dsh_cordis_inspect_outline')).width(14).height(14).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
              Text($r('app.string.desktop_skill_tool_inspect')).fontSize(Fs.MICRO).lineHeight(16)
                .fontColor($r('sys.color.font_secondary'))
            }
          }.key('desktopSkillInspect-' + this.callId).height(20).padding({ left: 8, right: 8 }).borderRadius(Radius.PILL)
            .margin({ top: 4, bottom: 2, left: 4 })
            .border({ width: 0.5, color: $r('app.color.workspace_border') }).focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onInspect).hoverEffect(HoverEffect.Auto)
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
    .onVisibleAreaChange([0.01], (visible: boolean): void => { this.visible = visible; this.syncMotion(); })
  }
}
