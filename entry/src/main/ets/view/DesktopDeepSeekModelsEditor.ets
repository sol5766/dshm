import { image } from '@kit.ImageKit';
import { accessibility } from '@kit.AccessibilityKit';
import { emptyModelRow, Fs, Sp, Radius } from 'appstate';
import type { PiAiModelRow } from 'appstate';
import { desktopDeepSeekCatalogProblem } from '../desktop/DesktopDeepSeekCatalog';
import { desktopPiAiModelDrop, desktopPiAiModelInsertionIndex } from '../desktop/DesktopPiAiModelOrder';
import type { DesktopPiAiModelBand, DesktopPiAiModelInsertion } from '../desktop/DesktopPiAiModelOrder';
import { PiAiModelSettingsRow } from './PiAiModelSettingsRow';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

@Component
export struct DesktopDeepSeekModelsEditor {
  @Prop @Watch('syncModels') models: PiAiModelRow[] = [];
  @Prop @Watch('catalogChanged') overridden: boolean = false;
  @Prop disabled: boolean = false;
  @Prop @Watch('resetRows') draftVersion: number = 0;
  @Prop defaultContextWindow: number = 0;
  @Prop defaultMaxTokens: number = 0;
  onChange: (models: PiAiModelRow[]) => void = (): void => {};
  onReset: () => void = (): void => {};
  @State @Watch('catalogChanged') private rows: PiAiModelRow[] = [];
  @State private keys: number[] = [];
  @State private dragged: number = -1;
  @State private insertion?: DesktopPiAiModelInsertion = undefined;
  @State private preview?: image.PixelMap = undefined;
  @State private listOpen: boolean = true;
  @State private headHovered: boolean = false;
  /** R13 V-05：`.addModelButton:hover` interactive-bg-hover（desktop_surface_hover）。 */
  @State private addHovered: boolean = false;
  @State private previewLeft: number = 0;
  @State private previewTop: number = 0;
  private nextKey: number = 1;
  private rowBands: Map<number, DesktopPiAiModelBand> = new Map();
  private editorArea?: Area;
  private previewWidth: number = 0;
  private previewHeight: number = 0;
  private previewOffsetX: number = 0;
  private previewOffsetY: number = 0;
  private windowOffsetX: number = 0;
  private windowOffsetY: number = 0;
  private dragVersion: number = 0;
  private focusTimer: number = -1;
  private lastCatalogProblem: string = '';

  aboutToAppear(): void { this.syncModels(); }

  aboutToDisappear(): void {
    clearTimeout(this.focusTimer);
    this.cancelDrag();
    this.lastCatalogProblem = '';
  }

  /** 目录校验错误单次动态播报（SDK 无 live region，用官方 announce 事件，不打断当前播报）。 */
  private announce(value: ResourceStr): void {
    if (value === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
      else { event.textResourceAnnouncedForAccessibility = value; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private catalogChanged(): void {
    const problem: ResourceStr = this.overridden ? desktopDeepSeekCatalogProblem(this.rows) : '';
    if (problem === '') { this.lastCatalogProblem = ''; return; }
    const key = typeof problem === 'string' ? 's:' + problem : 'r:' + String(problem.id);
    if (key === this.lastCatalogProblem) { return; }
    this.lastCatalogProblem = key;
    this.announce(problem);
  }

  private syncModels(): void {
    this.rows = this.models;
    if (this.keys.length !== this.rows.length) { this.resetRows(); }
  }

  private resetRows(): void {
    this.cancelDrag();
    this.rowBands.clear();
    this.keys = this.models.map((): number => this.nextKey++);
  }

  private emit(rows: PiAiModelRow[]): void {
    this.rows = rows;
    this.onChange(rows);
  }

  private restore(): void {
    if (this.disabled) { return; }
    this.resetRows();
    this.onReset();
  }

  private add(): void {
    if (this.disabled) { return; }
    this.keys = [...this.keys, this.nextKey++];
    this.emit([...this.rows, emptyModelRow()]);
  }

  private update(key: number, row: PiAiModelRow): void {
    const index = this.keys.indexOf(key);
    if (this.disabled || index < 0) { return; }
    const next = this.rows.slice();
    next[index] = row;
    this.emit(next);
  }

  private remove(key: number): void {
    const index = this.keys.indexOf(key);
    if (this.disabled || index < 0) { return; }
    this.cancelDrag();
    this.rowBands.delete(key);
    this.keys = this.keys.filter((value: number): boolean => value !== key);
    this.emit(this.rows.filter((_row: PiAiModelRow, position: number): boolean => position !== index));
  }

  private handleId(key: number): string { return 'desktopDeepSeekModelReorder-' + key; }

  private rowId(key: number): string { return 'desktopDeepSeekModelBody-' + key; }

  private move(key: number, target: number, after: boolean): boolean {
    const to = desktopPiAiModelInsertionIndex(this.keys, key, target, after);
    if (this.disabled || to < 0) { return false; }
    const from = this.keys.indexOf(key);
    const keys = this.keys.slice();
    const rows = this.rows.slice();
    keys.splice(from, 1);
    rows.splice(from, 1);
    keys.splice(to, 0, key);
    rows.splice(to, 0, this.rows[from]);
    this.keys = keys;
    this.emit(rows);
    return true;
  }

  private step(key: number, direction: number): void {
    if (this.dragged >= 0) { return; }
    const target = this.keys[this.keys.indexOf(key) + direction];
    if (target === undefined || !this.move(key, target, direction > 0)) { return; }
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout((): void => {
      try { this.getUIContext().getFocusController().requestFocus(this.handleId(key)); } catch (_) {}
    }, 16);
  }

  private beginDrag(key: number, event: GestureEvent, handle: Area): void {
    const band = this.rowBands.get(key);
    const point = event.fingerInfos?.[0] ?? event.fingerList[0];
    if (this.disabled || this.dragged >= 0 || this.keys.length < 2 || band === undefined || point === undefined) { return; }
    const x = Number(handle.globalPosition.x) + point.localX;
    const y = Number(handle.globalPosition.y) + point.localY;
    this.windowOffsetX = point.globalX - x;
    this.windowOffsetY = point.globalY - y;
    this.previewOffsetX = x - event.offsetX - band.left;
    this.previewOffsetY = y - event.offsetY - band.top;
    this.previewWidth = band.width;
    this.previewHeight = band.height;
    const version = ++this.dragVersion;
    this.getUIContext().getComponentSnapshot().get(this.rowId(key)).then((preview: image.PixelMap): void => {
      if (version === this.dragVersion && this.dragged === key) { this.preview = preview; }
      else { preview.release().catch((): void => {}); }
    }).catch((): void => {});
    this.dragged = key;
    this.drag(event);
  }

  private drag(event: GestureEvent): void {
    const point = event.fingerInfos?.[0] ?? event.fingerList[0];
    const area = this.editorArea;
    if (this.dragged < 0 || area === undefined || point === undefined) { return; }
    const x = point.globalX - this.windowOffsetX;
    const y = point.globalY - this.windowOffsetY;
    this.previewLeft = x - Number(area.globalPosition.x) - this.previewOffsetX;
    this.previewTop = y - Number(area.globalPosition.y) - this.previewOffsetY;
    this.insertion = desktopPiAiModelDrop(Array.from(this.rowBands.values()), x, y, this.dragged);
  }

  private finishDrag(event: GestureEvent): void {
    this.drag(event);
    const from = this.dragged;
    const target = this.insertion;
    this.cancelDrag();
    if (target !== undefined) { this.move(from, target.key, target.after); }
  }

  private cancelDrag(): void {
    this.dragVersion++;
    this.dragged = -1;
    this.insertion = undefined;
    const preview = this.preview;
    this.preview = undefined;
    preview?.release().catch((): void => {});
  }

  @Builder
  private ModelRow(key: number) {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        PiAiModelSettingsRow({
          initialModel: this.rows[this.keys.indexOf(key)] ?? emptyModelRow(),
          rowIndex: this.keys.indexOf(key),
          reorderHandleId: this.handleId(key),
          deepSeekMode: true,
          defaultContextWindow: this.defaultContextWindow,
          defaultMaxTokens: this.defaultMaxTokens,
          removable: true,
          editingEnabled: !this.disabled,
          onChange: (row: PiAiModelRow): void => { this.update(key, row); },
          onRemove: (): void => { this.remove(key); },
          onOrderStep: (step: number): void => { this.step(key, step); },
          onOrderBegin: (event: GestureEvent, handle: Area): void => { this.beginDrag(key, event, handle); },
          onOrderUpdate: (event: GestureEvent): void => { this.drag(event); },
          onOrderEnd: (event: GestureEvent): void => { this.finishDrag(event); },
          onOrderCancel: (): void => { this.cancelDrag(); }
        })
      }.width('100%').id(this.rowId(key)).opacity(this.dragged === key ? 0.5 : 1)
      if (this.insertion?.key === key) {
        Row({ space: 0 }) {
          Image($r('app.media.dsh_model_drop_wedge')).width(6).height(8).supportSvg2(true).draggable(false)
          Column().height(2).layoutWeight(1).backgroundColor($r('app.color.desktop_state_business_primary'))
        }.width('100%').height(8).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
          .position({ x: 0, y: this.insertion?.after ? (this.rowBands.get(key)?.height ?? 0) : -8 }).zIndex(1)
      }
    }.width('100%').onAreaChange((_before: Area, area: Area): void => {
      this.rowBands.set(key, { key: key, left: Number(area.globalPosition.x), top: Number(area.globalPosition.y),
        width: Number(area.width), height: Number(area.height) });
    })
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      // WebUI FoldSection `.fold`（ModelsSection.module.css:537-543）：gap 12、padding-top 12、
      // border-top 0.5 border-l2；`.foldHead`（:545-551）：min-height 28、align center、gap 4 8；
      // `.foldToggle`（:554-579）：13/20/500 label-primary、chevron 在标题后、gap 2、padding 2 2 2 4、
      // margin-left -4、radius-sm、hover interactive-bg-hover；`.foldMeta`（:581-585）：12/18 tertiary。
      Column({ space: Sp.M }) {
        Row({ space: Sp.S }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 2 }) {
              Text($r('app.string.desktop_deepseek_catalog_title')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI `.foldTitle` 13/20（W:ModelsSection.module.css:554-561）
                .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
              Image(this.listOpen ? $r('app.media.dsh_queue_chevron_down_outline') :
                $r('app.media.dsh_browser_chevron_right_outline')).width(16).height(16).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
            }
          }.key('desktopDeepSeekModelsToggle').accessibilitySelected(this.listOpen)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // R13 a11y #17：补展开/收起状态描述（R12-9 无障碍键）。
            .accessibilityStateDescription(this.listOpen ?
              $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))
            .padding({ left: 4, right: 2, top: 2, bottom: 2 }).margin({ left: -4 })
            .borderRadius(Radius.S)
            .backgroundColor(this.headHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.headHovered = hovered; })
            .onClick((): void => { this.listOpen = !this.listOpen; })
          if (this.overridden) {
            Text($r('app.string.desktop_model_catalog_customized'))
              .key('desktopDeepSeekModelsLayer')
              .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.foldMeta` 12/18（W:ModelsSection.module.css:581-585）
              .fontColor($r('sys.color.font_tertiary'))
            // WebUI `.textAction`（ModelsSection.module.css:356-368）：12/18 secondary 下划线、padding 0 2。
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Text($r('app.string.desktop_model_catalog_restore')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.textAction` 12/18（W:ModelsSection.module.css:356）
                .fontColor($r('sys.color.font_secondary'))
                .decoration({ type: TextDecorationType.Underline })
            }.key('desktopDeepSeekModelsRestore').height(22).padding({ left: 2, right: 2 })
              .borderRadius(Radius.XS).backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .enabled(!this.disabled).onClick((): void => { this.restore(); })
          }
        }.width('100%').constraintSize({ minHeight: 28 }).alignItems(VerticalAlign.Center)
        // WebUI `.foldBody`（ModelsSection.module.css:594-602）：gap 12，折叠时 display none。
        Column({ space: Sp.M }) {
          if (this.rows.length === 0) {
            // WebUI `.modelEmpty`（ModelsSection.module.css:652-660）：padding 12、1px dashed border-l3、
            // radius-lg(16)、12/18 tertiary。
            Text($r('app.string.desktop_model_catalog_empty')).key('desktopDeepSeekModelsEmpty').width('100%')
              .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.modelEmpty` 12/18（W:ModelsSection.module.css:652）
              .fontColor($r('sys.color.font_tertiary')).padding(12).borderRadius(Radius.L)
              .border({ width: 1, style: BorderStyle.Dashed, color: $r('app.color.desktop_hairline_l3') })
          }
          ForEach(this.keys, (key: number): void => { this.ModelRow(key); }, (key: number): string => key.toString())
          // WebUI `.addModelButton`（ModelsSection.module.css:1040-1063）：32 高、padding 0 10、
          // 0.5 border-l3、radius-md(12)、透明底、12/18 label-primary、gap 6、margin-top 4。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 6 }) {
              Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
              Text($r('app.string.desktop_deepseek_catalog_add')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.addModelButton` 12/18（W:ModelsSection.module.css:1040-1057）
                .fontColor($r('sys.color.font_primary'))
            }
          }.key('desktopDeepSeekModelAdd').height(32).padding({ left: 10, right: 10 }).margin({ top: 4 })
            .borderRadius(Radius.M)
            .backgroundColor(this.addHovered && !this.disabled ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.addHovered = hovered; })
            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(!this.disabled).onClick((): void => { this.add(); }).fontSize(Fs.COMPACT)
        }.width('100%').alignItems(HorizontalAlign.Start)
          .visibility(this.listOpen ? Visibility.Visible : Visibility.None)
          // R13 a11y #6：折叠后移出 Tab 序与读屏树（WebUI `.foldBody[hidden]` 不渲染）。
          .enabled(this.listOpen)
          .accessibilityLevel(this.listOpen ? 'auto' : 'no-hide-descendants')
        if (this.overridden && desktopDeepSeekCatalogProblem(this.rows) !== '') {
          Text(desktopDeepSeekCatalogProblem(this.rows)).key('desktopDeepSeekModelsError').width('100%')
            .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1181-1186）
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12 })
        .borderWidth({ top: DESKTOP_HAIRLINE_BORDER }).borderColor($r('app.color.desktop_hairline_l2'))
      if (this.preview !== undefined) {
        Image(this.preview).width(this.previewWidth).height(this.previewHeight).objectFit(ImageFit.Fill)
          .position({ x: this.previewLeft, y: this.previewTop }).zIndex(2).draggable(false)
          .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
      }
    }.key('desktopDeepSeekModelsEditor').width('100%')
      .onAreaChange((_before: Area, area: Area): void => { this.editorArea = area; })
  }
}
