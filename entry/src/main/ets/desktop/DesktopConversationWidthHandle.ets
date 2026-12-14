import { pointer } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';

const GLOW_WIDTH: number = 2;
const GLOW_HEIGHT: number = 72;
const GLOW_INSET: number = 4;
const GLOW_FADE: number = 28;

/** A captured pointer reports horizontal displacement in vp from the original press. */
@Component
export struct DesktopConversationWidthHandle {
  @Prop leftSide: boolean = false;
  @Prop hitWidth: number = 10;
  @Prop dragActive: boolean = false;
  @Prop appearance: string = 'system';
  onBegin: () => boolean = (): boolean => false;
  onMove: (offset: number) => void = (): void => {};
  onEnd: (offset: number) => void = (): void => {};
  onCancel: () => void = (): void => {};
  onWheel?: (delta: number) => void;

  @State private hovered: boolean = false;
  @State private tracking: boolean = false;
  @State private heightVp: number = 0;
  @State private pointerY: number | undefined = undefined;
  private hasResizeCursor: boolean = false;
  private primaryMouseDown: boolean = false;
  private lastOffset: number = 0;

  aboutToDisappear(): void {
    this.hovered = false;
    this.cancel();
  }

  private glowColor(): string {
    const systemDark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
      resourceManager.ColorMode.DARK;
    return this.appearance === 'dark' || (this.appearance === 'system' && systemDark) ? '#3C3C3D' : '#E5E5E5';
  }

  private glowTop(): number {
    return (this.pointerY ?? this.heightVp / 2) - GLOW_HEIGHT / 2;
  }

  private updateCursor(): void {
    const resize = this.hovered || (this.tracking && this.hasResizeCursor);
    if (resize === this.hasResizeCursor) { return; }
    try {
      const cursor = this.getUIContext().getCursorController();
      if (resize) { cursor.setCursor(pointer.PointerStyle.RESIZE_LEFT_RIGHT); }
      else { cursor.restoreDefault(); }
      this.hasResizeCursor = resize;
    } catch (_) {}
  }

  private mouseChanged(event: MouseEvent): void {
    if (event.button !== MouseButton.Left) { return; }
    if (event.action === MouseAction.Press) { this.primaryMouseDown = true; }
    if (event.action === MouseAction.Release) { this.primaryMouseDown = false; }
  }

  private begin(event: GestureEvent): void {
    const mouse = event.sourceTool === SourceTool.MOUSE || event.sourceTool === SourceTool.TOUCHPAD;
    if (this.tracking || this.hitWidth <= 0 || (mouse && !this.primaryMouseDown) || !this.onBegin()) { return; }
    this.tracking = true;
    this.lastOffset = 0;
    this.move(event);
  }

  private move(event: GestureEvent): void {
    if (!this.tracking) { return; }
    const point = event.fingerInfos?.[0] ?? event.fingerList[0];
    if (point !== undefined && Number.isFinite(point.localY)) {
      this.pointerY = point.localY;
    }
    if (Number.isFinite(event.offsetX) && event.offsetX !== this.lastOffset) {
      this.lastOffset = event.offsetX;
      this.onMove(this.lastOffset);
    }
  }

  private finish(event: GestureEvent): void {
    this.primaryMouseDown = false;
    if (!this.tracking) { return; }
    const offset = Number.isFinite(event.offsetX) ? event.offsetX : this.lastOffset;
    this.tracking = false;
    this.updateCursor();
    this.onEnd(offset);
  }

  private cancel(): void {
    this.primaryMouseDown = false;
    const active = this.tracking;
    this.tracking = false;
    this.updateCursor();
    if (active) { this.onCancel(); }
  }

  private wheel(event: AxisEvent): void {
    const delta = event.getVerticalAxisValue();
    if (!Number.isFinite(delta) || delta === 0 || event.getModifierKeyState?.(['Ctrl']) === true) { return; }
    this.onWheel?.(delta);
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.hovered || this.tracking || this.dragActive) {
        Column()
          .width(GLOW_WIDTH).height(GLOW_HEIGHT).borderRadius(GLOW_WIDTH)
          .linearGradient({ direction: GradientDirection.Bottom, colors: [
            [Color.Transparent, 0],
            [this.glowColor(), GLOW_FADE / GLOW_HEIGHT],
            [this.glowColor(), 1 - GLOW_FADE / GLOW_HEIGHT],
            [Color.Transparent, 1]
          ] })
          .position({ x: this.leftSide ? this.hitWidth - GLOW_INSET - GLOW_WIDTH : GLOW_INSET, y: this.glowTop() })
          .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
      }
    }.key(this.leftSide ? 'desktopConversationWidthLeft' : 'desktopConversationWidthRight')
      .width(this.hitWidth).height('100%').clip(true).backgroundColor(Color.Transparent)
      .hitTestBehavior(HitTestMode.Block)
      .onAreaChange((_before: Area, area: Area): void => { this.heightVp = Number(area.height); })
      .onHover((hovered: boolean): void => { this.hovered = hovered; this.updateCursor(); })
      .onMouse((event: MouseEvent): void => { this.mouseChanged(event); })
      .onAxisEvent((event: AxisEvent): void => { this.wheel(event); })
      .priorityGesture(PanGesture({ fingers: 1, direction: PanDirection.Horizontal, distance: 1 })
        .allowedTypes([SourceTool.MOUSE, SourceTool.TOUCHPAD, SourceTool.Finger, SourceTool.Pen])
        .onActionStart((event: GestureEvent): void => { this.begin(event); })
        .onActionUpdate((event: GestureEvent): void => { this.move(event); })
        .onActionEnd((event: GestureEvent): void => { this.finish(event); })
        .onActionCancel((): void => { this.cancel(); })).hoverEffect(HoverEffect.None)
  }
}
