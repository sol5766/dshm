import type { UIContext } from '@kit.ArkUI';
import { DesktopReasoningHeader } from './DesktopReasoningHeader';

interface DesktopReasoningStickyViewport {
  top: number;
  bottom: number;
}

type DesktopReasoningStickyListener = (viewport?: DesktopReasoningStickyViewport) => void;
type DesktopReasoningStickyObserver = (groupId: string, listener: DesktopReasoningStickyListener) => () => void;

interface DesktopReasoningStickyRegistration {
  visible: boolean;
  listener: DesktopReasoningStickyListener;
}

let nextReasoningViewport = 0;

/** CSS sticky bounds within a reasoning group's untransformed window coordinates in px. */
export function desktopReasoningStickyOffset(viewportTop: number, viewportBottom: number,
  groupTop: number, groupHeight: number, headerHeight: number): number {
  if (!Number.isFinite(viewportTop) || !Number.isFinite(viewportBottom) || !Number.isFinite(groupTop) ||
    !Number.isFinite(groupHeight) || !Number.isFinite(headerHeight) || viewportBottom <= viewportTop ||
    headerHeight <= 0 || groupHeight <= headerHeight || groupTop >= viewportBottom || groupTop + groupHeight <= viewportTop) {
    return 0;
  }
  return Math.max(0, Math.min(viewportTop - groupTop, groupHeight - headerHeight));
}

/** One scroll publisher per transcript. Expanded headers hold removable subscriptions. */
export class DesktopReasoningStickyScroll {
  readonly viewportId: string;
  private readonly registrations = new Map<string, DesktopReasoningStickyRegistration>();
  private readonly inset: number;

  constructor(topInsetVp: number) {
    this.viewportId = 'desktopReasoningStickyViewport-' + String(++nextReasoningViewport);
    this.inset = topInsetVp;
  }

  groupId(rowKey: string): string { return this.viewportId + '-' + rowKey; }

  readonly observe: DesktopReasoningStickyObserver = (groupId: string, listener: DesktopReasoningStickyListener): () => void => {
    const registration: DesktopReasoningStickyRegistration = { visible: true, listener: listener };
    this.registrations.set(groupId, registration);
    return (): void => {
      if (this.registrations.get(groupId) === registration) { this.registrations.delete(groupId); }
    };
  };

  setVisible(ui: UIContext, groupId: string, visible: boolean): void {
    const registration = this.registrations.get(groupId);
    if (registration === undefined) { return; }
    registration.visible = visible;
    registration.listener(visible ? this.readViewport(ui) : undefined);
  }

  refreshGroup(ui: UIContext, groupId: string): void {
    const registration = this.registrations.get(groupId);
    if (registration !== undefined && registration.visible) { registration.listener(this.readViewport(ui)); }
  }

  refresh(ui: UIContext): void {
    if (this.registrations.size === 0) { return; }
    const viewport = this.readViewport(ui);
    this.registrations.forEach((registration: DesktopReasoningStickyRegistration): void => {
      if (registration.visible) { registration.listener(viewport); }
    });
  }

  private readViewport(ui: UIContext): DesktopReasoningStickyViewport | undefined {
    try {
      const bounds = ui.getComponentUtils().getRectangleById(this.viewportId);
      if (bounds.size.height <= 0) { return undefined; }
      return { top: bounds.windowOffset.y + ui.vp2px(this.inset), bottom: bounds.windowOffset.y + bounds.size.height };
    } catch (_) { return undefined; }
  }
}

@Component
export struct DesktopReasoningStickyHeader {
  @Prop @Watch('syncSubscription') groupId: string = '';
  @Prop rowKey: string = '';
  @Prop previewKey: string = '';
  @Prop preview: string = '';
  @Prop @Watch('syncSubscription') expanded: boolean = false;
  @Prop running: boolean = false;
  @Prop bodySize: number = 14;
  @Prop bodyFamily: string = '';
  observeScroll: DesktopReasoningStickyObserver = (_groupId: string, _listener: DesktopReasoningStickyListener): () => void =>
    (): void => {};
  onToggle: () => void = (): void => {};
  @State private shift: number = 0;
  private mounted: boolean = false;
  private subscribedGroup: string = '';
  private unsubscribe?: () => void;

  aboutToAppear(): void {
    this.mounted = true;
    this.syncSubscription();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.syncSubscription();
  }

  private syncSubscription(): void {
    const next = this.mounted && this.expanded ? this.groupId : '';
    if (next === this.subscribedGroup) { return; }
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.subscribedGroup = next;
    this.updateShift(0);
    if (next) {
      this.unsubscribe = this.observeScroll(next, (viewport?: DesktopReasoningStickyViewport): void => {
        this.updatePosition(viewport);
      });
    }
  }

  private updateShift(value: number): void {
    if (value !== this.shift) { this.shift = value; }
  }

  private updatePosition(viewport?: DesktopReasoningStickyViewport): void {
    if (!this.mounted || !this.expanded || viewport === undefined) { this.updateShift(0); return; }
    const ui = this.getUIContext();
    try {
      const group = ui.getComponentUtils().getRectangleById(this.groupId);
      const px = desktopReasoningStickyOffset(viewport.top, viewport.bottom, group.windowOffset.y,
        group.size.height, ui.vp2px(this.bodySize + 10));
      this.updateShift(ui.px2vp(Math.round(px)));
    } catch (_) { this.updateShift(0); }
  }

  build() {
    Column() {
      DesktopReasoningHeader({ rowKey: this.rowKey, previewKey: this.previewKey, preview: this.preview,
        expanded: this.expanded, running: this.running, bodySize: this.bodySize, bodyFamily: this.bodyFamily,
        onToggle: (): void => this.onToggle() })
    }.width('100%').backgroundColor(this.expanded ? $r('app.color.workspace_canvas') : Color.Transparent)
      .zIndex(this.expanded ? 1 : 0).translate({ y: this.shift })
  }
}
