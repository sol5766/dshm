import { Folder, watchCardDepth, watchCrownPosition, watchBrowseIndex, watchDropIndex, watchPreviewSlot } from '../remote/Folder';
import { WatchHaptics } from '../remote/WatchHaptics';

const STEP = 76;

@ComponentV2
export struct FolderOrder {
  @Require @Param folders: Folder[];
  @Param initialId: string = '';
  @Event move: (id: string, delta: number) => void = (): void => {};
  @Event done: () => void = (): void => {};
  @Local private center: number = 0;
  @Local private from: number = -1;
  @Local private target: number = -1;
  @Local private dx: number = 0;
  @Local private browsing: boolean = false;
  @Local private scrollX: number = 0;
  @Local private crownX: number = 0;
  private crownTimer: number = -1;
  private holdTimer: number = -1;
  private origin: number = 0;
  private dragId: string = '';
  private edgeTimer: number = -1;

  aboutToAppear(): void {
    this.center = Math.max(0, this.folders.findIndex(t => t.id === this.initialId));
  }

  aboutToDisappear(): void {
    clearTimeout(this.crownTimer);
    this.cancelHold();
    clearTimeout(this.edgeTimer);
  }

  @Monitor('folders')
  reconcile(): void {
    this.snapCrown();
    this.cancelHold();
    if (this.from >= 0) this.finish(true);
    this.center = Math.max(0, Math.min(this.center, this.folders.length - 1));
  }

  private snapCrown(): void {
    clearTimeout(this.crownTimer);
    this.crownX = 0;
  }

  private turnCrown(event: CrownEvent): void {
    event.stopPropagation();
    if (this.from >= 0 || this.browsing || this.holdTimer !== -1 || !this.folders.length) return;
    const position = watchCrownPosition(this.center - this.crownX / STEP, event.degree, this.folders.length);
    const next = Math.round(position);
    if (next !== this.center) WatchHaptics.tap();
    this.center = next;
    this.crownX = (next - position) * STEP;
    clearTimeout(this.crownTimer);
    if (event.action === CrownAction.END) this.snapCrown();
    else this.crownTimer = setTimeout(() => this.snapCrown(), 180);
  }

  private depth(index: number): number {
    return index === this.from ? 0 : watchCardDepth(this.cardOffset(index), STEP);
  }

  private cardScale(index: number): number {
    return this.from === index ? 1.19 : 1.09 - 0.33 * this.depth(index);
  }

  private cancelHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = -1;
  }

  // 触点落在图标上才启动长按。先滑动则整次手势只浏览，停在边缘也不切换到排序。
  private iconTouch(index: number, event: TouchEvent): void {
    if (event.type === TouchType.Down && event.touches.length === 1) {
      this.snapCrown();
      this.cancelHold();
      this.holdTimer = setTimeout(() => {
        this.holdTimer = -1;
        if (!this.browsing && this.from < 0 && this.folders[index]) this.begin(index);
      }, 400);
    } else if (event.type === TouchType.Up || event.type === TouchType.Cancel || event.touches.length > 1) {
      this.cancelHold();
      if (this.from >= 0) this.finish(event.type !== TouchType.Up);
    }
  }

  private pan(offset: number): void {
    this.cancelHold();
    if (this.from >= 0) {
      this.update(offset);
      return;
    }
    this.snapCrown();
    this.browsing = true;
    const edge = (this.center === 0 && offset > 0) || (this.center === this.folders.length - 1 && offset < 0);
    this.scrollX = edge ? offset * 0.22 : offset;
  }

  private endPan(cancelled: boolean, offset: number = 0): void {
    if (this.from >= 0) {
      this.finish(cancelled);
      return;
    }
    if (!this.browsing) return;
    // Use raw displacement, before the carousel applies its edge resistance.
    if (!cancelled && this.center === 0 && offset >= 32) {
      this.browsing = false;
      this.scrollX = 0;
      WatchHaptics.tap();
      this.done();
      return;
    }
    if (!cancelled) {
      const next = watchBrowseIndex(this.center, this.scrollX, this.folders.length, STEP);
      if (next !== this.center) WatchHaptics.tap();
      this.center = next;
    }
    this.browsing = false;
    this.scrollX = 0;
  }

  private begin(index: number): void {
    this.origin = this.center;
    this.from = index;
    this.target = index;
    this.dragId = this.folders[index].id;
    this.dx = 0;
    WatchHaptics.tap();
  }

  private update(offset: number): void {
    if (this.from < 0) return;
    this.dx = offset;
    const next = watchDropIndex(this.from, offset + (this.center - this.origin) * STEP, STEP, this.folders.length);
    if (this.target !== next) {
      this.target = next;
      WatchHaptics.tap();
    }
    const x = (this.from - this.origin) * STEP + offset;
    const direction = Math.abs(x) >= STEP * 0.85 ? Math.sign(x) : 0;
    if (!direction || this.center + direction < 0 || this.center + direction >= this.folders.length) {
      clearTimeout(this.edgeTimer);
      this.edgeTimer = -1;
    } else if (this.edgeTimer === -1) {
      this.edgeTimer = setTimeout(() => {
        this.edgeTimer = -1;
        if (this.from < 0 || Math.sign((this.from - this.origin) * STEP + this.dx) !== direction) return;
        this.center += direction;
        this.update(this.dx);
      }, 450);
    }
  }

  private finish(cancelled: boolean): void {
    clearTimeout(this.edgeTimer);
    this.edgeTimer = -1;
    if (this.from < 0) return;
    const delta = this.target - this.from;
    this.center = cancelled ? this.origin : this.target;
    this.from = -1;
    this.target = -1;
    this.dx = 0;
    if (!cancelled && delta !== 0) {
      this.move(this.dragId, delta);
      WatchHaptics.success();
    }
  }

  private cardOffset(index: number): number {
    if (index === this.from) return (index - this.origin) * STEP + this.dx;
    return (watchPreviewSlot(index, this.from, this.target) - this.center) * STEP + this.scrollX + this.crownX;
  }

  build() {
    Stack() {
      Text(this.folders.length ? this.folders[this.from >= 0 ? this.from : this.center]?.name : '暂无文件夹')
        .fontSize(15).fontWeight(FontWeight.Bold).fontColor(Color.White)
        .maxLines(1).width('66%').textAlign(TextAlign.Center)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).translate({ y: -69 })
      Repeat(this.folders).each((cell: RepeatItem<Folder>) => {
        Column({ space: 6 }) {
          Image($r('app.media.folder')).width(52).height(52)
            .opacity(this.from === cell.index || this.center === cell.index ? 1 : 0.68)
          Text(cell.item.name).fontSize(10).fontColor(Color.White).maxLines(1)
            .width('100%').textAlign(TextAlign.Center).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .id('watch_folder_' + cell.item.id)
        .justifyContent(FlexAlign.Center).width(72).height(90)
        .backgroundColor('#01000000')
        .zIndex(this.from === cell.index ? 3 : this.center === cell.index ? 2 : 1)
        .scale({ x: this.cardScale(cell.index), y: this.cardScale(cell.index) })
        .rotate({ x: 0, y: 1, z: 0, angle: -Math.sign(this.cardOffset(cell.index)) * 24 * this.depth(cell.index),
          perspective: 560 })
        .opacity(1 - 0.18 * this.depth(cell.index))
        .translate({ x: this.cardOffset(cell.index), y: this.from === cell.index ? -9 : -4 + 4 * this.depth(cell.index) })
        .animation({ duration: this.browsing || this.from === cell.index ? 0 : this.crownX !== 0 ? 55 : 180,
          curve: Curve.EaseOut })
        .onClick(() => { this.center = cell.index; })
        .onTouch((event: TouchEvent) => this.iconTouch(cell.index, event))
      }).key((tab: Folder) => tab.id)
      Button('完成').focusable(false).height(31).width(72).fontSize(13)
        .backgroundColor('#1D3856').fontColor('#B9DDFF').translate({ y: 69 })
        .onClick(() => this.done())
    }
    .width('100%').height('100%').backgroundColor(Color.Black).clip(true)
    .id('watch_folders_arclist').focusable(true).defaultFocus(true).focusOnTouch(true)
    .onDigitalCrown((event: CrownEvent) => this.turnCrown(event))
    .priorityGesture(PanGesture({ direction: PanDirection.Horizontal, distance: 5 })
      .onActionStart((event: GestureEvent) => this.pan(event.offsetX))
      .onActionUpdate((event: GestureEvent) => this.pan(event.offsetX))
      .onActionEnd((event: GestureEvent) => this.endPan(false, event.offsetX))
      .onActionCancel(() => this.endPan(true)))
    .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 1.15, y: 1.15 }))
      .animation({ duration: 200, curve: Curve.EaseOut }))
  }
}
