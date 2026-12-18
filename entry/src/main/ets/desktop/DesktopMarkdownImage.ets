import { MdImage, Fs, Radius } from 'appstate';
import { PromptAction } from '@kit.ArkUI';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import type { common } from '@kit.AbilityKit';
import { image } from '@kit.ImageKit';
import { dialogMaterial, openExternalUrl } from 'platform';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopMarkdownImageSource } from './DesktopMarkdownImageModel';
import {
  desktopMarkdownImageTransfer, probeDesktopMarkdownWorkspaceImage, readDesktopMarkdownWorkspaceImage
} from './DesktopMarkdownImageTransfer';
import { DesktopAttachmentContextMenu, DesktopAttachmentMenuState } from './DesktopAttachmentMenu';
import { DesktopAttachmentAction, DesktopPreparedAttachmentDrag, runDesktopAttachmentAction,
  startDesktopAttachmentDrag, withDesktopStagedImage } from './DesktopAttachmentTransfer';
import type { DesktopImageTransferSource } from './DesktopAttachmentTransfer';

const PREVIEW_EDGE: number = 2048;
const PREVIEW_BYTE_LIMIT: number = 16 * 1024 * 1024;

export interface DesktopMarkdownImagePreviewResult {
  picture?: image.PixelMap;
  oversized: boolean;
  workspaceStaging: boolean;
}

export async function readMarkdownImage(host: DesktopHostActions, owner: string, path: string,
  current: () => boolean): Promise<DesktopMarkdownImagePreviewResult> {
  const probe = await probeDesktopMarkdownWorkspaceImage(host, owner, path).catch((): undefined => undefined);
  if (!current()) { return { oversized: false, workspaceStaging: false }; }
  if (probe !== undefined && probe.bytes > PREVIEW_BYTE_LIMIT) {
    const oversized = probe.oversized && probe.mediaType.startsWith('image/');
    return { oversized: oversized, workspaceStaging: oversized };
  }
  const original = await readDesktopMarkdownWorkspaceImage(host, owner, path).catch((): undefined => undefined);
  if (!current() || original === undefined) { return { oversized: false, workspaceStaging: false }; }
  const picture = await decodeMarkdownImage(original.bytes).catch((): undefined => undefined);
  return { picture: picture, oversized: false, workspaceStaging: probe !== undefined };
}

async function decodeMarkdownImage(bytes: ArrayBuffer | number): Promise<image.PixelMap | undefined> {
  const source = typeof bytes === 'number' ? image.createImageSource(bytes) : image.createImageSource(bytes);
  try {
    const info = await source.getImageInfo();
    const width = info.size.width;
    const height = info.size.height;
    if (width <= 0 || height <= 0) { return undefined; }
    const ratio = Math.min(1, PREVIEW_EDGE / Math.max(width, height));
    return await source.createPixelMap({ desiredSize: {
      width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio))
    } });
  } finally {
    await source.release().catch((): void => {});
  }
}

export interface DesktopLargeMarkdownThumbnail {
  attempted: boolean;
  picture?: image.PixelMap;
}

let largeMarkdownThumbnailQueue: Promise<void> = Promise.resolve();

export function readLargeMarkdownThumbnail(context: common.Context, source: DesktopImageTransferSource,
  visible: () => boolean): Promise<DesktopLargeMarkdownThumbnail> {
  const next = largeMarkdownThumbnailQueue.then(async (): Promise<DesktopLargeMarkdownThumbnail> => {
    if (!source.current() || !visible()) { return { attempted: false }; }
    let captured: image.PixelMap | undefined;
    const picture = await withDesktopStagedImage<image.PixelMap>(context, source,
      async (fd: number): Promise<image.PixelMap | undefined> => {
        captured = await decodeMarkdownImage(fd);
        return captured;
      }).catch((): undefined => undefined);
    if (picture === undefined || !source.current()) {
      captured?.release().catch((): void => {});
      return { attempted: true };
    }
    return { attempted: true, picture: picture };
  });
  largeMarkdownThumbnailQueue = next.then((): void => {}, (): void => {});
  return next;
}

export async function downloadDesktopMarkdownOriginal(ui: UIContext, source?: DesktopImageTransferSource): Promise<void> {
  const context = ui.getHostContext();
  if (context === undefined || source === undefined || !source.current()) { return; }
  try {
    if (await runDesktopAttachmentAction(context, source, DesktopAttachmentAction.DOWNLOAD) && source.current()) {
      ui.getPromptAction().showToast({ message: $r('app.string.desktop_file_context_downloaded') });
    }
  } catch (_) {
    if (source.current()) {
      ui.getPromptAction().showToast({ message: $r('app.string.desktop_file_context_download_failed') });
    }
  }
}

const preparingMarkdownDrags: Set<DesktopPreparedAttachmentDrag> = new Set();

export async function prepareDesktopMarkdownOriginalDrag(ui: UIContext, prepared: DesktopPreparedAttachmentDrag,
  source: DesktopImageTransferSource, onReady?: (ready: boolean) => void): Promise<void> {
  const context = ui.getHostContext();
  if (context === undefined || !source.current() || preparingMarkdownDrags.has(prepared)) { return; }
  const prompt = ui.getPromptAction();
  if (prepared.ready()) {
    onReady?.(true);
    prompt.showToast({ message: $r('app.string.desktop_markdown_image_drag_ready') });
    return;
  }
  preparingMarkdownDrags.add(prepared);
  try {
    onReady?.(false);
    prompt.showToast({ message: $r('app.string.desktop_markdown_image_drag_preparing') });
    const staged = await prepared.prepare(context, source).catch((): boolean => false);
    if (!source.current()) { return; }
    const ready = staged && prepared.ready();
    onReady?.(ready);
    prompt.showToast({ message: ready ? $r('app.string.desktop_markdown_image_drag_ready') :
      $r('app.string.desktop_markdown_image_drag_prepare_failed') });
  } finally {
    preparingMarkdownDrags.delete(prepared);
  }
}

type MarkdownImagePhase = 'idle' | 'loading' | 'ready' | 'oversized' | 'failed' | 'unsupported';

export class DesktopMarkdownImageDialog {
  private version: number = 0;
  private opening: boolean = false;
  private dialogId: number = -1;

  close(prompt: PromptAction): void {
    const id = this.dialogId;
    this.version++;
    this.opening = false;
    this.dialogId = -1;
    if (id >= 0) { prompt.closeCustomDialog(id); }
  }

  async open(prompt: PromptAction, builder: CustomBuilder): Promise<void> {
    if (this.opening) { return; }
    const version = ++this.version;
    this.opening = true;
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({ builder: builder,
        width: '88%', height: '82%', alignment: DialogAlignment.Center, cornerRadius: 16, isModal: true, autoCancel: true,
        systemMaterial: material, backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (version === this.version) { this.opening = false; this.dialogId = -1; }
        } });
      if (version === this.version && this.opening) { this.dialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.version) { this.opening = false; }
    }
  }
}

@Component
export struct DesktopMarkdownImagePreviewContent {
  // ArkUI clones @Prop values and cannot copy a PixelMap's native backing data.
  source: string | image.PixelMap = '';
  @Prop alt: string = '';
  @Prop nodeKey: string = '';
  transfer?: DesktopImageTransferSource;
  onClose: () => void = (): void => {};
  @State private imageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();

  aboutToDisappear(): void { this.imageMenu.clear(); }

  /** ImageLightbox.tsx:46-47：Escape 关闭灯箱；右键菜单按键先由图片节点消费。 */
  private dialogEscape(event: KeyEvent): boolean {
    if (this.imageMenu.keyboard(event, this.transfer)) { return true; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  build() {
    Column({ space: 12 }) {
      Row() {
        Text($r('app.string.desktop_markdown_image_dialog')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button($r('app.string.desktop_markdown_image_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(this.nodeKey + '-close').onClick(this.onClose).hoverEffect(HoverEffect.Auto)
          .focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }.width('100%')
      Image(this.source).width('100%').layoutWeight(1).objectFit(ImageFit.Contain).draggable(false)
        .key(this.nodeKey + '-preview-image').accessibilityText(this.alt).focusable(true).focusOnTouch(false)
        .focusBox(desktopFocusBox())
        .onMouse((event: MouseEvent): void => {
          this.imageMenu.mouse(event, this.transfer, Number(event.target.area.height));
        })
        .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.transfer))
        .parallelGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((event: GestureEvent): void => { this.imageMenu.touch(event, this.transfer, Number(event.target.area.height)); }))
        .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
          this.imageMenu.options(this.getUIContext()))
    }.key(this.nodeKey + '-preview').width('100%').height('100%').padding(16)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_markdown_image_dialog'))
      .focusable(true).defaultFocus(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}

@Component
export struct DesktopMarkdownImage {
  @Prop @Watch('sourceChanged') image?: MdImage = undefined;
  @Prop href: string = '';
  @Prop @Watch('sourceChanged') sessionId: string = '';
  @Prop @Watch('sourceChanged') directory: string = '';
  @Prop nodeKey: string = '';
  host?: DesktopHostActions;
  onLink?: (href: string) => void;

  @State private picture?: image.PixelMap = undefined;
  @State private remote: string = '';
  @State private phase: MarkdownImagePhase = 'idle';
  @State private downloading: boolean = false;
  @State private dragReady: boolean = false;
  @State private imageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();
  private mounted: boolean = false;
  private visible: boolean = false;
  private workspaceStaging: boolean = false;
  private preparedDrag?: DesktopPreparedAttachmentDrag;
  private pendingThumbnail: number = -1;
  private thumbnailAttempted: boolean = false;
  private generation: number = 0;
  private readonly preview: DesktopMarkdownImageDialog = new DesktopMarkdownImageDialog();

  aboutToAppear(): void {
    this.mounted = true;
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.visible = false;
    this.sourceChanged();
  }

  private sourceChanged(): void {
    this.generation++;
    this.imageMenu.clear();
    this.preview.close(this.getUIContext().getPromptAction());
    this.picture?.release().catch((): void => {});
    this.picture = undefined;
    this.remote = '';
    this.phase = 'idle';
    this.workspaceStaging = false;
    this.downloading = false;
    this.preparedDrag?.clear();
    this.preparedDrag = undefined;
    this.dragReady = false;
    this.pendingThumbnail = -1;
    this.thumbnailAttempted = false;
    if (this.mounted && this.visible) { this.load(); }
  }

  private async load(): Promise<void> {
    if (!this.mounted || this.phase !== 'idle') { return; }
    const source = desktopMarkdownImageSource(this.image?.destination ?? '', this.directory);
    if (source === undefined) { this.phase = 'unsupported'; return; }
    this.phase = 'loading';
    if (source.remote) { this.remote = source.remote; return; }
    const host = this.host;
    const owner = this.sessionId;
    if (host === undefined || owner.length === 0) { this.phase = 'unsupported'; return; }
    const version = this.generation;
    const current = (): boolean =>
      this.mounted && this.generation === version && this.host === host && this.sessionId === owner;
    const result = await readMarkdownImage(host, owner, source.path, current);
    if (current()) {
      this.picture = result.picture;
      this.workspaceStaging = result.workspaceStaging;
      this.preparedDrag = result.oversized ? new DesktopPreparedAttachmentDrag() : undefined;
      this.phase = result.oversized ? 'oversized' : result.picture === undefined ? 'failed' : 'ready';
      if (result.oversized) { this.loadLargeThumbnail(); }
    } else {
      result.picture?.release().catch((): void => {});
    }
  }

  private async loadLargeThumbnail(): Promise<void> {
    const version = this.generation;
    if (!this.visible || this.phase !== 'oversized' || this.picture !== undefined || this.thumbnailAttempted ||
      this.pendingThumbnail === version) { return; }
    const context = this.getUIContext().getHostContext();
    const source = this.imageTransfer();
    if (context === undefined || source === undefined) { return; }
    this.pendingThumbnail = version;
    const result = await readLargeMarkdownThumbnail(context, source, (): boolean => this.visible);
    if (this.pendingThumbnail === version) { this.pendingThumbnail = -1; }
    if (!source.current()) {
      result.picture?.release().catch((): void => {});
      return;
    }
    this.thumbnailAttempted = result.attempted;
    this.picture = result.picture;
    if (!result.attempted && this.visible) { this.loadLargeThumbnail(); }
  }

  private nativeLoadFinished(version: number, success: boolean): void {
    if (!this.mounted || this.generation !== version || !this.remote || this.phase === 'failed') { return; }
    if (success) {
      this.preparedDrag ??= new DesktopPreparedAttachmentDrag();
      this.phase = 'ready';
    } else {
      this.preparedDrag?.clear();
      this.preparedDrag = undefined;
      this.dragReady = false;
      this.phase = 'failed';
    }
  }

  private imageActionLabel(): string {
    const alt = this.image?.alt ?? '';
    if (alt) { return alt; }
    const resource = $r('app.string.desktop_markdown_image_open');
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private oversizedActionLabel(): string {
    if (this.href) { return this.imageActionLabel(); }
    const resource = $r('app.string.desktop_markdown_image_download_original');
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private remoteDragDescription(): string {
    if (!this.remote || !this.dragReady || this.preparedDrag?.ready() !== true) { return ''; }
    const resource = $r('app.string.desktop_markdown_image_drag_ready');
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private async activate(): Promise<void> {
    if (!this.mounted) { return; }
    if (this.href) {
      if (this.onLink) { this.onLink(this.href); }
      else { await openExternalUrl(this.href); }
      return;
    }
    if (this.phase !== 'ready' && (this.phase !== 'oversized' || this.picture === undefined)) { return; }
    const source = this.picture ?? this.remote;
    const transfer = this.imageTransfer();
    const prompt = this.getUIContext().getPromptAction();
    await this.preview.open(prompt, (): void => { this.Preview(source, transfer); });
  }

  private imageTransfer(): DesktopImageTransferSource | undefined {
    const phase = this.phase;
    if (!this.mounted || (phase !== 'ready' && phase !== 'oversized')) { return undefined; }
    const generation = this.generation;
    const host = this.host;
    const transfer = desktopMarkdownImageTransfer(this.image?.destination ?? '', this.directory, host, this.sessionId,
      (): boolean => this.mounted && this.host === host && this.generation === generation && this.phase === phase);
    if (transfer !== undefined) {
      if (phase === 'oversized' || this.remote) {
        transfer.copyFromStagedFile = true;
        const prepared = this.preparedDrag;
        if (prepared !== undefined && (!this.href || phase === 'oversized')) {
          transfer.prepareDrag = (ui: UIContext): Promise<void> => prepareDesktopMarkdownOriginalDrag(ui, prepared, transfer,
            (ready: boolean): void => { this.dragReady = ready; });
        }
      }
      if (!this.workspaceStaging && !this.remote) { transfer.writeOriginal = undefined; }
    }
    return transfer;
  }

  private dragImage(event: DragEvent): void {
    if (this.href || this.phase !== 'ready') { return; }
    const source = this.imageTransfer();
    if (source === undefined || !source.current()) { return; }
    const prepared = this.preparedDrag;
    if (prepared !== undefined && prepared.start(event)) {
      this.dragReady = prepared.ready();
      return;
    }
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) { startDesktopAttachmentDrag(event, context, source); }
  }

  @Builder
  private Preview(source: string | image.PixelMap, transfer?: DesktopImageTransferSource) {
    DesktopMarkdownImagePreviewContent({ source: source, alt: this.image?.alt ?? '', nodeKey: this.nodeKey,
      transfer: transfer, onClose: (): void => { this.preview.close(this.getUIContext().getPromptAction()); } })
  }

  private async downloadOriginal(): Promise<void> {
    if (this.downloading) { return; }
    const generation = this.generation;
    this.downloading = true;
    try {
      await downloadDesktopMarkdownOriginal(this.getUIContext(), this.imageTransfer());
    } finally {
      if (this.generation === generation) { this.downloading = false; }
    }
  }

  private beginOriginalDrag(event: DragEvent): DragItemInfo {
    this.imageMenu.clear();
    const source = this.imageTransfer();
    const prepared = this.preparedDrag;
    if (prepared === undefined || source === undefined || !source.current() || !prepared.start(event)) {
      this.dragReady = false;
      event.setResult(DragResult.DRAG_FAILED);
      source?.prepareDrag?.(this.getUIContext());
      return {};
    }
    this.dragReady = prepared.ready();
    return this.picture === undefined ?
      { builder: (): void => { this.OriginalDragPreview(); } } : { pixelMap: this.picture };
  }

  @Builder
  private OriginalDragPreview() {
    Image($r('app.media.dsh_file_type_image')).width(36).height(36).supportSvg2(true).draggable(false)
  }

  @Builder
  private OversizedImage() {
    Row({ space: 8 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          Image($r('app.media.dsh_file_type_image')).width(24).height(24).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
          Column({ space: 4 }) {
            if (this.image?.alt) {
              Text(this.image?.alt ?? '').fontSize(Fs.SECONDARY).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            Text($r('app.string.desktop_markdown_image_too_large')).key(this.nodeKey + '-oversized-message')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).maxLines(2)
            if (this.dragReady && this.preparedDrag?.ready()) {
              Text($r('app.string.desktop_markdown_image_drag_ready')).key(this.nodeKey + '-drag-ready')
                .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_business_primary')).maxLines(2)
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          if (!this.href) {
            Text($r('app.string.desktop_markdown_image_download_original')).fontSize(Fs.COMPACT)
              .fontColor($r('app.color.desktop_state_business_primary'))
          }
        }.width('100%')
      }.key(this.nodeKey + '-oversized').layoutWeight(1).padding(8).borderRadius(Radius.S).focusOnTouch(false)
        .focusBox(desktopFocusBox())
        .enabled(!!this.href || !this.downloading)
        .accessibilityText(this.oversizedActionLabel())
        .accessibilityDescription($r('app.string.desktop_markdown_image_too_large'))
        .draggable(true).onDragStart((event: DragEvent): DragItemInfo => this.beginOriginalDrag(event))
        .onMouse((event: MouseEvent): void => {
          this.imageMenu.mouse(event, this.imageTransfer(), Number(event.target.area.height));
        })
        .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.imageTransfer()))
        .parallelGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((event: GestureEvent): void => { this.imageMenu.touch(event, this.imageTransfer(), Number(event.target.area.height)); }))
        .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
          this.imageMenu.options(this.getUIContext()))
        .onClick((): void => { if (this.href) { this.activate(); } else { this.downloadOriginal(); } }).hoverEffect(HoverEffect.Auto)
      if (this.href) {
        Button($r('app.string.desktop_markdown_image_download_original'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(this.nodeKey + '-download-original').enabled(!this.downloading)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.downloadOriginal(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
    }.width('100%').constraintSize({ maxWidth: 420 }).padding(3).borderRadius(Radius.S)
      .border({ width: 0.5, color: $r('app.color.workspace_border') })
  }

  @Builder
  private Figure(version: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(this.picture ?? this.remote)
        .key(this.nodeKey + '-image')
        .fitOriginalSize(true).objectFit(ImageFit.Contain)
        .constraintSize({ maxWidth: '100%', maxHeight: 420 })
        .draggable((this.phase === 'ready' && !this.href) || this.phase === 'oversized')
        .onDragStart((event: DragEvent): DragItemInfo => {
          if (this.phase === 'oversized') { return this.beginOriginalDrag(event); }
          this.dragImage(event);
          return {};
        })
        .accessibilityText(this.image?.alt ?? '')
        .onComplete((): void => { this.nativeLoadFinished(version, true); })
        .onError((): void => { this.nativeLoadFinished(version, false); })
    }.key(this.phase === 'oversized' ? this.nodeKey + '-oversized' : this.nodeKey)
      .padding(0).borderRadius(Radius.S).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .enabled(this.phase === 'ready' || this.phase === 'oversized' || !!this.href)
      .accessibilityText(this.imageActionLabel())
      .accessibilityDescription(this.remoteDragDescription())
      .onMouse((event: MouseEvent): void => { this.imageMenu.mouse(event, this.imageTransfer(), Number(event.target.area.height)); })
      .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.imageTransfer()))
      .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
        this.imageMenu.options(this.getUIContext()))
      .onClick((): void => { this.activate(); }).hoverEffect(HoverEffect.Auto)
  }

  build() {
    Column() {
      if (this.phase === 'oversized' && this.picture === undefined) {
        this.OversizedImage()
      } else if (this.phase === 'failed' || this.phase === 'unsupported') {
        Text(this.phase === 'failed' && !this.image?.alt ?
          $r('app.string.desktop_markdown_image_failed') : this.image?.alt ?? '')
          .key(this.nodeKey + '-alt').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          .onClick((): void => { if (this.href) { this.activate(); } })
      } else if (this.picture !== undefined || this.remote) {
        this.Figure(this.generation)
        if (this.phase === 'oversized' && this.dragReady && this.preparedDrag?.ready()) {
          Text($r('app.string.desktop_markdown_image_drag_ready')).key(this.nodeKey + '-drag-ready')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_business_primary')).maxLines(2)
        }
      } else {
        Text($r('app.string.desktop_markdown_image_loading'))
          .key(this.nodeKey + '-loading').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          .constraintSize({ minHeight: 40 })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .onVisibleAreaChange([0.01], (visible: boolean): void => {
        this.visible = visible;
        if (visible) {
          this.load();
          this.loadLargeThumbnail();
        }
      })
  }
}
