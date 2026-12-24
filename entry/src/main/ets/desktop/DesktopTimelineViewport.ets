export interface DesktopTimelineDetailTarget {
  tree: string;
  id: string;
}

export interface DesktopTimelineRulerViewport {
  zoom: number;
  level: number;
  anchor: number;
  pinned: boolean;
  backMs: number;
  horizontal: number;
  newest: string;
  unread: boolean;
}

export interface DesktopTimelineNavigation {
  tab: string;
  taskTrail: DesktopTimelineDetailTarget[];
  reportTrail: DesktopTimelineDetailTarget[];
}

export interface DesktopTimelineSharedSnapshot {
  navigation: DesktopTimelineNavigation;
  ruler?: DesktopTimelineRulerViewport;
}

const INITIAL_TIMELINE_NAVIGATION: DesktopTimelineNavigation = { tab: 'tasks', taskTrail: [], reportTrail: [] };

function sameTimelineTrail(left: DesktopTimelineDetailTarget[], right: DesktopTimelineDetailTarget[]): boolean {
  return left === right || (left.length === right.length && left.every((target: DesktopTimelineDetailTarget,
    index: number): boolean => target.tree === right[index].tree && target.id === right[index].id));
}

export function sameDesktopTimelineNavigation(left: DesktopTimelineNavigation, right: DesktopTimelineNavigation): boolean {
  return left.tab === right.tab && sameTimelineTrail(left.taskTrail, right.taskTrail) &&
    sameTimelineTrail(left.reportTrail, right.reportTrail);
}

export function sameDesktopTimelineRulerViewport(left: DesktopTimelineRulerViewport,
  right: DesktopTimelineRulerViewport): boolean {
  return left.zoom === right.zoom && left.level === right.level && left.anchor === right.anchor &&
    left.pinned === right.pinned && left.newest === right.newest && left.unread === right.unread &&
    Math.abs(left.backMs - right.backMs) < 1 && Math.abs(left.horizontal - right.horizontal) < 0.1;
}

/** The Timeline session shares navigation and time scale across all sidebar occurrences. */
export class DesktopTimelineSharedView {
  private readonly listeners = new Set<(view: DesktopTimelineSharedSnapshot) => void>();
  private current: DesktopTimelineSharedSnapshot = { navigation: INITIAL_TIMELINE_NAVIGATION };
  locationRevision: number = 0;

  watch(listener: (view: DesktopTimelineSharedSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return (): void => { this.listeners.delete(listener); };
  }

  navigate(navigation: DesktopTimelineNavigation): void {
    if (sameDesktopTimelineNavigation(this.current.navigation, navigation)) { return; }
    this.publish({ navigation: navigation, ruler: this.current.ruler });
  }

  setRuler(ruler: DesktopTimelineRulerViewport): void {
    const previous = this.current.ruler;
    if (previous !== undefined && sameDesktopTimelineRulerViewport(previous, ruler)) { return; }
    this.publish({ navigation: this.current.navigation, ruler: ruler });
  }

  private publish(view: DesktopTimelineSharedSnapshot): void {
    this.current = view;
    this.listeners.forEach((listener: (value: DesktopTimelineSharedSnapshot) => void): void => {
      if (this.current === view) { listener(view); }
    });
  }
}

/** Retain actual vertical viewport offsets for one dock or floating tab. */
export class DesktopTimelineViewport {
  lease: number = 0;
  private readonly scrolls = new Map<string, number>();

  offset(key: string): number { return this.scrolls.get(key) ?? 0; }

  remember(key: string, offset: number): void {
    if (this.scrolls.get(key) === offset) { return; }
    this.scrolls.delete(key);
    this.scrolls.set(key, offset);
    const oldest = this.scrolls.keys().next();
    if (this.scrolls.size > 128 && !oldest.done) { this.scrolls.delete(oldest.value); }
  }
}
