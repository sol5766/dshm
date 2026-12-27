import { util } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { accessibility } from '@kit.AccessibilityKit';
import { image } from '@kit.ImageKit';
import { resourceManager } from '@kit.LocalizationKit';
import { Fs, Radius } from 'appstate';
import { motionDuration, OPEN_LINK_CTX_KEY } from 'platform';
import type { PendingAttachment } from 'appstate';
import { getArray, getNumber, getRecord, getString } from 'connection';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopFileTypeIcon } from './DesktopFileType';
import { DesktopAttachmentContextMenu, DesktopAttachmentMenuState } from './DesktopAttachmentMenu';
import { desktopAttachmentImageTransfer, readDesktopAttachmentBytes, startDesktopAttachmentDrag } from './DesktopAttachmentTransfer';
import type { DesktopImageTransferSource } from './DesktopAttachmentTransfer';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_ELEVATION_PANEL_RADIUS, DESKTOP_HAIRLINE_BORDER,
  DESKTOP_RADIUS_LG, DESKTOP_RADIUS_XS, DESKTOP_TYPE_BODY, DESKTOP_TYPE_SMALL, DESKTOP_TYPE_TABLE_LINE }
  from './DesktopSurfaceTokens';
import { desktopFocusBox, outlineFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';

// ComposerAttachments.module.css:61 — .progressTrack / .progressBar share `border-radius: 1px`; the radius scale has
// no 1vp token, so the WebUI value is named here instead of repeating the literal in both builders.
const ATTACHMENT_PROGRESS_RADIUS: number = 1;

export interface DesktopMediaAttachment {
  id: string;
  name: string;
  bytes: number;
  image: boolean;
  width?: number;
  height?: number;
  reference?: Object;
  draftImageSource?: string;
}

export interface DesktopDraftAttachment extends PendingAttachment {
  picture?: DesktopMediaAttachment;
}

type DesktopAttachmentGalleryVariant = 'none' | 'single' | 'tile';

export type DesktopAttachmentCropAnchor = 'center' | 'top' | 'left';

export interface DesktopSingleAttachmentGeometry {
  width: number;
  height: number;
  anchor: DesktopAttachmentCropAnchor;
  source: image.Region;
}

function desktopAttachmentCoverRegion(width: number, height: number, boxWidth: number, boxHeight: number,
  anchor: DesktopAttachmentCropAnchor): image.Region {
  const zoom = Math.max(boxWidth / width, boxHeight / height);
  const visibleWidth = Math.max(1, Math.min(Math.round(width), Math.round(boxWidth / zoom)));
  const visibleHeight = Math.max(1, Math.min(Math.round(height), Math.round(boxHeight / zoom)));
  return { size: { width: visibleWidth, height: visibleHeight },
    x: anchor === 'left' ? 0 : Math.max(0, Math.floor((width - visibleWidth) / 2)),
    y: anchor === 'top' ? 0 : Math.max(0, Math.floor((height - visibleHeight) / 2)) };
}

/** The stock single-message frame clamps its ratio and keeps the leading edge of extreme crops. */
export function desktopSingleAttachmentGeometry(width: number, height: number, fallbackEdge: number):
  DesktopSingleAttachmentGeometry {
  const w = Number.isFinite(width) && width > 0 ? width : fallbackEdge;
  const h = Number.isFinite(height) && height > 0 ? height : fallbackEdge;
  const natural = w / h;
  const ratio = Math.min(4, Math.max(0.25, natural));
  const boxWidth = ratio >= 1 ? 240 : 240 * ratio;
  const boxHeight = ratio >= 1 ? 240 / ratio : 240;
  const scale = Math.min(1, w / boxWidth, h / boxHeight);
  const frameWidth = Math.max(44, Math.round(boxWidth * scale));
  const frameHeight = Math.max(44, Math.round(boxHeight * scale));
  const anchor: DesktopAttachmentCropAnchor = natural < 0.25 ? 'top' : natural > 4 ? 'left' : 'center';
  return { width: frameWidth, height: frameHeight, anchor: anchor,
    source: desktopAttachmentCoverRegion(w, h, frameWidth, frameHeight, anchor) };
}

export async function desktopDraftGif(bytes: ArrayBuffer): Promise<string> {
  return 'data:image/gif;base64,' + await new util.Base64Helper().encodeToString(new Uint8Array(bytes));
}

export function desktopImageMime(mime: string): boolean {
  return mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/gif';
}

/** 无 UI 上下文调用点：经 EntryAbility 存入 AppStorage 的应用上下文读取任务文案资源（跟随应用语言）。 */
function desktopAttachmentText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}

export function desktopMediaAttachment(reference: Object | undefined, picture: boolean): DesktopMediaAttachment | undefined {
  const id = getString(reference, 'attachmentId') ?? '';
  if (!id) { return undefined; }
  const raw = getString(reference, 'name') ?? '';
  // 只有服务端未给名字时才读本地化兜底名，避免每次投影都同步读资源。
  const name = raw.length > 0 ? raw : (picture ?
    desktopAttachmentText($r('app.string.desktop_files_r16_attachment_image'), 'Image') :
    desktopAttachmentText($r('app.string.desktop_files_r16_attachment_file'), 'Attachment'));
  return { id: id, name: name,
    bytes: getNumber(reference, 'bytes') ?? 0, image: picture,
    width: getNumber(reference, 'width'), height: getNumber(reference, 'height'), reference: reference };
}

export function desktopMessageAttachments(message?: Object): DesktopMediaAttachment[] {
  const result: DesktopMediaAttachment[] = [];
  for (const part of getArray(message, 'content') ?? []) {
    const type = getString(part, 'type');
    if (type !== 'file' && type !== 'image') { continue; }
    const attachment = desktopMediaAttachment(getRecord(part, 'attachment'), type === 'image');
    if (attachment !== undefined) { result.push(attachment); }
  }
  return result;
}

function attachmentDecodeSize(width: number, height: number, edge: number): image.Size {
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decodeAttachmentPicture(source: image.ImageSource, edge: number,
  frame?: DesktopSingleAttachmentGeometry): Promise<image.PixelMap> {
  const info = await source.getImageInfo();
  const width = info.size.width;
  const height = info.size.height;
  const whole = attachmentDecodeSize(width, height, edge);
  if (frame === undefined || frame.anchor === 'center') {
    return source.createPixelMap({ desiredSize: whole });
  }
  const region = desktopAttachmentCoverRegion(width, height, frame.width, frame.height, frame.anchor);
  try {
    return await source.createPixelMap({
      desiredRegion: region,
      desiredSize: attachmentDecodeSize(region.size.width, region.size.height, edge),
      cropAndScaleStrategy: image.CropAndScaleStrategy.CROP_FIRST
    });
  } catch (_) {
    // A codec may reject regional decoding. Crop the bounded, fully decoded thumbnail instead.
    const picture = await source.createPixelMap({ desiredSize: whole, editable: true });
    try {
      const decoded = await picture.getImageInfo();
      await picture.crop(desktopAttachmentCoverRegion(decoded.size.width, decoded.size.height,
        frame.width, frame.height, frame.anchor));
      return picture;
    } catch (_) {
      await picture.release().catch((): void => {});
      throw new Error('Could not crop decoded image');
    }
  }
}

async function readImage(host: DesktopHostActions | undefined, sessionId: string, row: DesktopMediaAttachment,
  edge: number, frame?: DesktopSingleAttachmentGeometry): Promise<image.PixelMap | undefined> {
  try {
    const bytes = await readDesktopAttachmentBytes(host, sessionId, row);
    if (bytes === undefined) { return undefined; }
    const source = image.createImageSource(bytes);
    try {
      return await decodeAttachmentPicture(source, edge, frame);
    } finally {
      await source.release();
    }
  } catch (_) {
    return undefined;
  }
}

@Component
export struct DesktopAttachmentThumbnail {
  @Prop @Watch('thumbnailOwnerChanged') sessionId: string = '';
  @Prop @Watch('thumbnailOwnerChanged') attachment: DesktopMediaAttachment | undefined = undefined;
  @Prop maxEdge: number = 112;
  @Prop nodeKey: string = '';
  @Prop compactPreview: boolean = false;
  @Prop draftStroke: Resource | undefined = undefined;
  @Prop messageGallery: DesktopAttachmentGalleryVariant = 'none';
  host?: DesktopHostActions;
  onOpen: (attachment: DesktopMediaAttachment) => void = (_attachment: DesktopMediaAttachment): void => {};
  retainsDragOwner?: (sessionId: string) => boolean;
  @StorageProp('dshAppearanceMode') @Watch('refreshAppearance') private appearance: string = 'system';
  @State private picture: image.PixelMap | undefined = undefined;
  @State private thumbnailFailed: boolean = false;
  @State private dark: boolean = false;
  @State private imageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();
  private active: boolean = false;
  private visible: boolean = false;
  private requested: boolean = false;
  private loadGeneration: number = 0;
  private ownerSession: string = '';
  private ownerAttachment: string = '';
  private ownerPreview: string = '';

  aboutToAppear(): void {
    this.active = true;
    this.refreshAppearance();
    this.thumbnailOwnerChanged();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.visible = false;
    this.resetThumbnail();
  }

  onWillApplyTheme(_theme: Theme): void {
    if (this.active) {
      Promise.resolve().then((): void => { if (this.active) { this.refreshAppearance(); } });
    }
  }

  /** 消息/草稿图片帧描边取 border-l2-darkmode-thin（亮 l2、暗 l1），需要知道当前明暗。 */
  private refreshAppearance(): void {
    if (this.appearance === 'dark' || this.appearance === 'light') {
      this.dark = this.appearance === 'dark';
      return;
    }
    try {
      this.dark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) {}
  }

  private frameStroke(): Resource {
    if (this.thumbnailFailed) { return $r('app.color.desktop_state_error_primary'); }
    if (this.draftStroke !== undefined) { return this.draftStroke; }
    return this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2');
  }

  private resetThumbnail(): void {
    this.loadGeneration++;
    this.requested = false;
    this.thumbnailFailed = false;
    this.imageMenu.clear();
    const previous = this.picture;
    this.picture = undefined;
    previous?.release().catch((): void => {});
  }

  private thumbnailOwnerChanged(): void {
    const id = this.attachment?.id ?? '';
    const preview = this.attachment?.draftImageSource ?? '';
    if (id === this.ownerAttachment && this.sessionId === this.ownerSession && preview === this.ownerPreview) { return; }
    this.ownerAttachment = id;
    this.ownerSession = this.sessionId;
    this.ownerPreview = preview;
    this.resetThumbnail();
    if (this.active && this.visible && id && !preview) {
      const generation = this.loadGeneration;
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (this.visible && generation === this.loadGeneration) { this.load(); }
      }));
    }
  }

  private thumbnailVisibility(visible: boolean): void {
    this.visible = visible;
    if (visible) { this.load(); }
  }

  private async load(): Promise<void> {
    const row = this.attachment;
    if (!this.active || this.requested || row === undefined) { return; }
    this.requested = true;
    if (row.draftImageSource) { return; }
    const generation = ++this.loadGeneration;
    const host = this.host;
    const session = this.sessionId;
    const frame = !this.compactPreview && this.messageGallery === 'single' ? this.singleGeometry() : undefined;
    const picture = await readImage(host, session, row, this.maxEdge * 3, frame)
      .catch((): undefined => undefined);
    const current = this.attachment;
    if (this.active && generation === this.loadGeneration && this.host === host && this.sessionId === session &&
      current !== undefined && current.id === row.id && !current.draftImageSource) {
      this.picture = picture;
      this.thumbnailFailed = !this.compactPreview && picture === undefined;
    }
    else { picture?.release().catch((): void => {}); }
  }

  private singleGeometry(): DesktopSingleAttachmentGeometry {
    return desktopSingleAttachmentGeometry(this.attachment?.width ?? 0, this.attachment?.height ?? 0, this.maxEdge);
  }

  private extent(width: boolean): number {
    if (this.messageGallery === 'tile') { return 64; }
    if (this.messageGallery === 'single') {
      const frame = this.singleGeometry();
      return width ? frame.width : frame.height;
    }
    const w = this.attachment?.width || this.maxEdge;
    const h = this.attachment?.height || this.maxEdge;
    return Math.max(24, Math.round((width ? w : h) * Math.min(1, this.maxEdge / Math.max(w, h))));
  }

  private draftCrop(): ScaleOptions | undefined {
    const row = this.attachment;
    const width = row?.width ?? 0;
    const height = row?.height ?? 0;
    if (this.compactPreview || this.messageGallery !== 'single' || !row?.draftImageSource ||
      !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) { return undefined; }
    const frame = this.singleGeometry();
    if (frame.anchor === 'center') { return undefined; }
    const zoom = Math.max(frame.width / width, frame.height / height);
    return { x: width * zoom / frame.width, y: height * zoom / frame.height,
      centerX: frame.anchor === 'left' ? '0%' : '50%', centerY: frame.anchor === 'top' ? '0%' : '50%' };
  }

  private activate(): void {
    if (!this.active || this.compactPreview) { return; }
    if (this.thumbnailFailed) {
      this.thumbnailFailed = false;
      this.requested = false;
      this.load();
    } else if (this.attachment !== undefined &&
      (this.picture !== undefined || !!this.attachment.draftImageSource)) {
      this.onOpen(this.attachment);
    }
  }

  private thumbnailStatus(): Resource {
    return this.thumbnailFailed ? $r('app.string.desktop_attachment_image_retry') :
      $r('app.string.desktop_attachment_image_loading');
  }

  /** ResourceStr so the label follows the app language; getStringSync only reads the system language. */
  private thumbnailAccessibilityLabel(): Resource {
    if (this.picture !== undefined || this.attachment?.draftImageSource) {
      const name = this.attachment?.name ?? '';
      return name.length > 0 ? $r('app.string.desktop_image_open_hint', name) : $r('app.string.desktop_image_view_original');
    }
    return this.thumbnailStatus();
  }

  private imageOwner(): DesktopImageTransferSource | undefined {
    const row = this.attachment;
    const host = this.host;
    const sessionId = this.sessionId;
    if (!this.active || row?.reference === undefined || host === undefined || !sessionId || this.picture === undefined) {
      return undefined;
    }
    return desktopAttachmentImageTransfer(host, sessionId, row,
      (): boolean => this.active && this.host === host && this.sessionId === sessionId && this.attachment?.id === row.id);
  }

  private dragImage(event: DragEvent): void {
    this.imageMenu.clear();
    const source = this.imageOwner();
    const context = this.getUIContext().getHostContext();
    if (source !== undefined && context !== undefined) {
      const retainsOwner = this.retainsDragOwner;
      const owner = this.sessionId;
      if (retainsOwner !== undefined) { source.current = (): boolean => retainsOwner(owner); }
      startDesktopAttachmentDrag(event, context, source);
    }
  }

  /** A thumbnail that has neither a decoded picture nor a draft preview and has not failed is still loading. */
  private pendingUpload(): boolean {
    return this.picture === undefined && !this.attachment?.draftImageSource && !this.thumbnailFailed;
  }

  @Builder
  private Picture() {
    if (this.draftCrop() !== undefined) {
      Image(this.attachment?.draftImageSource).key(this.nodeKey + '-image').width('100%').height('100%')
        .objectFit(ImageFit.Fill).scale(this.draftCrop()).draggable(false).accessibilityLevel('no')
        // ComposerAttachments.module.css:38 — .thumbnailFailed img dims the picture to 0.4.
        .opacity(this.thumbnailFailed ? 0.4 : 1)
    } else if (this.attachment?.draftImageSource || this.picture !== undefined) {
      Image(this.attachment?.draftImageSource ?? this.picture).key(this.nodeKey + '-image').width('100%').height('100%')
        .objectFit(this.compactPreview || this.messageGallery !== 'none' ? ImageFit.Cover : ImageFit.Contain)
        // 消息内图片帧圆角 20：single/tile 都是 radius-xl（MessageImage.module.css:27,82）；正文内联图仍是 12。
        .borderRadius(this.messageGallery === 'none' ? 0 : 20)
        .draggable(!this.compactPreview && this.picture !== undefined && this.attachment?.reference !== undefined)
        // ComposerAttachments.module.css:38 — .thumbnailFailed img dims the picture to 0.4.
        .opacity(this.thumbnailFailed ? 0.4 : 1)
        .onDragStart((event: DragEvent): void => { this.dragImage(event); }).accessibilityLevel('no')
    }
  }

  /** ComposerAttachments.module.css:46 + ComposerAttachments.tsx:107 — .failureGlyph centres the 16vp retry glyph over the dimmed picture. */
  @Builder
  private FailureGlyph() {
    Image($r('app.media.dsh_browser_refresh_outline')).key(this.nodeKey + '-failed').width(16).height(16)
      .supportSvg2(true).colorFilter($r('app.color.desktop_state_error_primary'))
      .draggable(false).accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  /**
   * ComposerAttachments.module.css:54-73 — .progressTrack is a 2vp track 8/8 from the sides and 6 from the
   * bottom, holding a 35% brand bar. The track sits flat on the thumbnail; no material is involved.
   */
  @Builder
  private PendingTrack() {
    Column() {
      Blank()
      Stack({ alignContent: Alignment.Start }) {
        Row().width('35%').height('100%').borderRadius(ATTACHMENT_PROGRESS_RADIUS)
          // ComposerAttachments.module.css:71 取 --dsw-alias-brand-primary（design-platform.css:206/361 →
          // 亮 neutral-bluish-1000 #0F1115、暗 neutral-bluish-50 #F9FAFB），与 label-primary 同值。
          .backgroundColor($r('app.color.desktop_surface_label_primary'))
      }.width('100%').height(2).borderRadius(ATTACHMENT_PROGRESS_RADIUS)
        // ComposerAttachments.module.css:62 取 --dsw-specific-file-upload-track：rgba(0,0,0,0.08)，
        // 亮暗两档同值（design-platform.css:314,468），不是随主题反转的 hairline。
        .backgroundColor($r('app.color.desktop_file_upload_track')).clip(true)
    }.key(this.nodeKey + '-progress').width('100%').height('100%')
      .padding({ left: 8, right: 8, bottom: 6 }).hitTestBehavior(HitTestMode.None)
  }

  build() {
    if (this.compactPreview) {
      Stack() {
        this.Picture()
      }.key(this.nodeKey).width(24).height(24).borderRadius(DESKTOP_RADIUS_XS)
        // QueueDock.module.css:188-195 `.thumb`：0.5px border-l1 + bg-base（workspace_canvas）。
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
        .backgroundColor($r('app.color.workspace_canvas')).clip(true)
        .accessibilityText($r('app.string.desktop_queue_image'))
        .onVisibleAreaChange([0.01], (visible: boolean): void => { this.thumbnailVisibility(visible); })
    } else {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Stack({ alignContent: Alignment.Center }) {
          this.Picture()
          if (this.thumbnailFailed) {
            this.FailureGlyph()
          } else if (this.pendingUpload()) {
            this.PendingTrack()
          }
        }.key(this.nodeKey + '-frame').width('100%').height('100%')
      }.key(this.nodeKey).width(this.extent(true)).height(this.extent(false)).padding(0)
        // 外框与内图同心：消息内图片帧 20（MessageImage.module.css:27,82），非消息场景仍是 8。
        .borderRadius(this.messageGallery === 'none' ? 8 : 20)
        // ComposerAttachments.module.css:33-36 — .thumbnailFailed 把描边换成 state-error-primary；
        // 其余状态取 border-l2-darkmode-thin：亮 l2、暗 l1（design-platform.css:210-211 / :366-367）。
        .border({ width: this.thumbnailFailed || this.messageGallery !== 'none' ? DESKTOP_HAIRLINE_BORDER : 0,
          color: this.frameStroke() })
        // ComposerAttachments.module.css:22 与 MessageImage.module.css:28 的帧底都是 interactive-bg-hover。
        .backgroundColor($r('app.color.desktop_surface_hover')).clip(true).focusOnTouch(false)
        .focusBox(this.draftStroke !== undefined ? outlineFocusBox() : desktopFocusBox())
        .accessibilityText(this.thumbnailAccessibilityLabel())
        .onVisibleAreaChange([0.01], (visible: boolean): void => { this.thumbnailVisibility(visible); })
        .onMouse((event: MouseEvent): void => { this.imageMenu.mouse(event, this.imageOwner(), this.extent(false)); })
        .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.imageOwner()))
        .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
          this.imageMenu.options(this.getUIContext()))
        .onClick((): void => { this.activate(); }).hoverEffect(HoverEffect.None)
    }
  }
}

const FILE_META_LINE: number = 15;

// FileCard.tsx uses at most eight upper-case extension characters, with no dot.
function draftFileMeta(filename: string, sizeText: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot <= Math.max(filename.lastIndexOf('/'), filename.lastIndexOf('\\'))) { return sizeText; }
  const extension = filename.slice(dot + 1).toUpperCase().slice(0, 8);
  return extension ? extension + ' ' + sizeText : sizeText;
}

/** The workspace hands the draft only completed upload receipts. */
@Component
export struct DesktopDraftAttachmentCard {
  @Prop receiptId: string = '';
  @Prop filename: string = '';
  @Prop sizeText: string = '';
  @Prop picture: DesktopMediaAttachment | undefined = undefined;
  @Prop sessionId: string = '';
  @Prop dark: boolean = false;
  @Prop busy: boolean = false;
  @Prop hoverPointer: boolean = false;
  @Prop removeLabel: string = '';
  host?: DesktopHostActions;
  onOpen: (item: DesktopMediaAttachment) => void = (_item: DesktopMediaAttachment): void => {};
  onRemove: (id: string) => void = (_id: string): void => {};
  @State private hovered: boolean = false;
  @State private focused: boolean = false;

  @Builder
  private FileBody() {
    Row({ space: 10 }) {
      Image(desktopFileTypeIcon(this.filename)).width(28).height(28).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
      Column() {
        Text(this.filename).fontSize(DESKTOP_TYPE_BODY).fontWeight(FontWeight.Medium)
          .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
          .padding({ right: this.hovered || this.focused ? 18 : 0 })
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        Text(draftFileMeta(this.filename, this.sizeText)).fontSize(DESKTOP_TYPE_SMALL).lineHeight(FILE_META_LINE)
          .fontColor($r('app.color.desktop_surface_label_tertiary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      }.layoutWeight(1).padding({ top: 8, bottom: 8 }).alignItems(HorizontalAlign.Start)
    }.key('desktopDraftFile-' + this.receiptId).width(240).height(64).padding({ left: 12, right: 12 })
      .borderRadius(DESKTOP_RADIUS_LG).border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l2') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  build() {
    Stack({ alignContent: Alignment.TopEnd }) {
      if (this.picture !== undefined) {
        DesktopAttachmentThumbnail({ attachment: this.picture, sessionId: this.sessionId, host: this.host,
          maxEdge: 64, messageGallery: 'tile', nodeKey: 'desktopDraftImage-' + this.receiptId,
          draftStroke: this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2'),
          onOpen: this.onOpen })
      } else {
        this.FileBody()
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close_fill')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_attachment_remove_ink')).draggable(false).accessibilityLevel('no')
      }.key('desktopRemoveAttachment-' + this.receiptId).width(18).height(18).padding(0).borderRadius(Radius.PILL)
        .margin({ top: this.picture === undefined ? 6 : 4, right: this.picture === undefined ? 6 : 4 })
        .backgroundColor($r('app.color.desktop_attachment_remove_fill')).hoverEffect(HoverEffect.None)
        .opacity(this.hoverPointer && !this.hovered && !this.focused ? 0 : 1)
        .animation({ duration: motionDuration(200, this.getUIContext().getHostContext()), curve: Curve.EaseInOut })
        .enabled(!this.busy).focusOnTouch(false).focusBox(outlineFocusBox()).accessibilityText(this.removeLabel)
        .onFocus((): void => { this.focused = true; })
        .onBlur((): void => { this.focused = false; })
        .onClick((): void => { if (!this.busy) { this.onRemove(this.receiptId); } })
    }.hoverEffect(HoverEffect.None).onHover((active: boolean): void => { this.hovered = active; })
  }
}

// AttachmentRail.tsx leaves a thumbnail of overlap and tolerates fractional offsets.
function draftRailPage(width: number): number {
  return Math.max(width - 64, 200);
}

@Component
export struct DesktopDraftAttachmentRail {
  @Prop count: number = 0;
  @Prop dark: boolean = false;
  @Prop @Watch('resetOwner') sessionId: string = '';
  @BuilderParam content: () => void = this.empty;
  private readonly scroll: Scroller = new Scroller();
  private viewport: number = 0;
  private extent: number = 0;
  private lastCount: number = 0;
  @State private left: boolean = false;
  @State private right: boolean = false;
  @State private hoverLeft: boolean = false;
  @State private hoverRight: boolean = false;

  @Builder
  empty() {}

  private resetOwner(): void {
    this.lastCount = this.count;
    if (this.viewport > 0) {
      this.scroll.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
      this.updateEdges();
    }
  }

  private updateEdges(): void {
    if (this.viewport <= 0 || this.extent <= 0) { return; }
    const offset = this.scroll.currentOffset().xOffset;
    const left = offset > 1;
    const right = offset < this.extent - this.viewport - 1;
    if (left !== this.left) { this.left = left; }
    if (right !== this.right) { this.right = right; }
  }

  private measureContent(width: number): void {
    const grew = this.lastCount > 0 && this.count > this.lastCount;
    this.lastCount = this.count;
    this.extent = width;
    if (grew && this.viewport > 0 && width > this.viewport) {
      this.scroll.scrollTo({ xOffset: width - this.viewport, yOffset: 0, animation: false });
    }
    this.updateEdges();
  }

  @Builder
  private PageButton(direction: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(direction < 0 ? $r('app.media.dsh_browser_chevron_left_outline') :
        $r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')
    }.key(direction < 0 ? 'desktopDraftRailLeft' : 'desktopDraftRailRight')
      .width(24).height(24).padding(0)
      // AttachmentRail.module.css:88 + gradient-shadow-text.css:33-35：--dsw-elevation-panel 的 0.5px 环取
      // border-l2-darkmode-thin（暗 desktop_hairline_l1、亮 desktop_hairline_l2），须在 borderRadius(PILL) 之前，否则真机直角。
      .border({ width: DESKTOP_HAIRLINE_BORDER,
        color: this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2') })
      .borderRadius(Radius.PILL)
      .backgroundColor((direction < 0 ? this.hoverLeft : this.hoverRight) ? $r('app.color.desktop_surface_hover_solid') :
        $r('app.color.desktop_surface_layer2'))
      .shadow({ radius: DESKTOP_ELEVATION_PANEL_RADIUS, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
        color: $r('app.color.desktop_surface_shadow_panel') })
      .accessibilityText(direction < 0 ? $r('app.string.desktop_pdf_previous_page') :
        $r('app.string.desktop_pdf_next_page'))
      .focusOnTouch(false).focusBox(desktopFocusBox()).hoverEffect(HoverEffect.None)
      .onHover((active: boolean): void => {
        if (direction < 0) { this.hoverLeft = active; } else { this.hoverRight = active; }
      })
      .onClick((): void => { this.scroll.scrollBy(direction * draftRailPage(this.viewport), 0); })
  }

  build() {
    Stack() {
      Scroll(this.scroll) {
        Row({ space: 10 }) {
          this.content()
        }.onSizeChange((_old: SizeOptions, size: SizeOptions): void => { this.measureContent(Number(size.width)); })
      }.scrollable(ScrollDirection.Horizontal).width('100%').height(64)
        .scrollBar(BarState.Off).edgeEffect(EdgeEffect.None)
        .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
          this.viewport = Number(size.width);
          this.updateEdges();
        })
        .onDidScroll((): void => { this.updateEdges(); })
      if (this.left || this.right) {
        Row() {
          if (this.left) { this.PageButton(-1) }
          Blank()
          if (this.right) { this.PageButton(1) }
        }.width('100%').padding({ left: 4, right: 4 }).hitTestBehavior(HitTestMode.Transparent)
      }
    }.width('100%').height(64).key('desktopDraftAttachmentRail')
  }
}

@Component
export struct DesktopAttachmentViewer {
  @Prop sessionId: string = '';
  @Prop attachment: DesktopMediaAttachment | undefined = undefined;
  @Prop viewportHeight: number = 460;
  host?: DesktopHostActions;
  onClose: () => void = (): void => {};
  @State private picture: image.PixelMap | undefined = undefined;
  @State private loading: boolean = true;
  @State private zoom: number = 1;
  @State private offsetX: number = 0;
  @State private offsetY: number = 0;
  @State private imageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();
  private startZoom: number = 1;
  private startX: number = 0;
  private startY: number = 0;
  private active: boolean = false;
  private announcedState: string = '';

  aboutToAppear(): void {
    this.active = true;
    if (!this.attachment?.draftImageSource) { this.announceState($r('app.string.desktop_image_loading')); }
    this.load();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.imageMenu.clear();
    this.picture?.release().catch((): void => {});
  }

  private async load(): Promise<void> {
    const row = this.attachment;
    if (row?.draftImageSource) { this.loading = false; return; }
    const picture = row === undefined ? undefined : await readImage(this.host, this.sessionId, row, 2048);
    if (this.active) {
      this.picture = picture;
      this.loading = false;
      this.announceState(picture === undefined ? $r('app.string.desktop_image_failed') : undefined);
    } else { picture?.release().catch((): void => {}); }
  }

  /** ImageLightbox.tsx:59-61：弹层有 DIALOG 语义；加载/失败状态各播报一次（去重）。 */
  private announceState(resource?: Resource): void {
    const key = resource === undefined ? '' : 'res:' + resource.id;
    if (key === this.announcedState) { return; }
    this.announcedState = key;
    if (resource === undefined) { return; }
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = resource;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** ImageLightbox.tsx:46：Escape 关闭弹层；图片右键菜单的 MENU/F10 由图片节点先消费。 */
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  private adjustZoom(zoom: number): void {
    this.zoom = Math.max(1, Math.min(4, zoom));
    if (this.zoom === 1) { this.offsetX = 0; this.offsetY = 0; }
  }

  private imageOwner(): DesktopImageTransferSource | undefined {
    const row = this.attachment;
    const host = this.host;
    const sessionId = this.sessionId;
    if (!this.active || row?.reference === undefined || host === undefined || !sessionId || this.picture === undefined) {
      return undefined;
    }
    return desktopAttachmentImageTransfer(host, sessionId, row,
      (): boolean => this.active && this.host === host && this.sessionId === sessionId && this.attachment?.id === row.id);
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 6 }) {
        Text(this.attachment?.name ?? $r('app.string.desktop_image_view_original')).key('desktopImageViewerTitle').fontSize(Fs.TITLE_S)
          .fontWeight(FontWeight.Medium).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_document_zoom_minus')).width(16).height(16).supportSvg2(true)
            .accessibilityLevel('no')
        }.width(34).height(34).padding(0)
          .key('desktopImageZoomOut').accessibilityText($r('app.string.desktop_image_zoom_out')).enabled((!!this.attachment?.draftImageSource || this.picture !== undefined) && this.zoom > 1)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.adjustZoom(this.zoom / 1.5); }).hoverEffect(HoverEffect.Auto)
        Button(`${Math.round(this.zoom * 100)}%`, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).height(34)
          .key('desktopImageZoomReset').accessibilityText($r('app.string.desktop_image_zoom_reset'))
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.adjustZoom(1); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.SECONDARY)
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16).supportSvg2(true)
            .accessibilityLevel('no')
        }.width(34).height(34).padding(0)
          .key('desktopImageZoomIn').accessibilityText($r('app.string.desktop_image_zoom_in')).enabled((!!this.attachment?.draftImageSource || this.picture !== undefined) && this.zoom < 4)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.adjustZoom(this.zoom * 1.5); }).hoverEffect(HoverEffect.Auto)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close_fill')).width(14).height(14).supportSvg2(true)
            .accessibilityLevel('no')
        }.key('desktopImageViewerClose').width(34).height(34).padding(0)
        .accessibilityText($r('app.string.a11y_close_image_viewer')).focusOnTouch(false).focusBox(desktopFocusBox())
        .defaultFocus(true)
        .onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Stack() {
        if (this.attachment?.draftImageSource || this.picture !== undefined) {
          Image(this.attachment?.draftImageSource ?? this.picture).key('desktopImageViewerPicture').width('100%').height('100%')
            .objectFit(ImageFit.Contain).draggable(false)
            .focusable(true).focusOnTouch(false)
            .onMouse((event: MouseEvent): void => { this.imageMenu.mouse(event, this.imageOwner(), this.viewportHeight); })
            .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.imageOwner()))
            .parallelGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
              .onAction((event: GestureEvent): void => { this.imageMenu.touch(event, this.imageOwner(), this.viewportHeight); }))
            .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
              this.imageMenu.options(this.getUIContext()))
            .scale({ x: this.zoom, y: this.zoom }).translate({ x: this.offsetX, y: this.offsetY })
            .gesture(GestureGroup(GestureMode.Parallel,
              PinchGesture().onActionStart((): void => { this.startZoom = this.zoom; })
                .onActionUpdate((event: GestureEvent): void => { this.adjustZoom(this.startZoom * event.scale); }),
              PanGesture().onActionStart((): void => { this.startX = this.offsetX; this.startY = this.offsetY; })
                .onActionUpdate((event: GestureEvent): void => {
                  if (this.zoom > 1) {
                    const bound = this.viewportHeight * (this.zoom - 1) / 2;
                    this.offsetX = Math.max(-bound, Math.min(bound, this.startX + event.offsetX));
                    this.offsetY = Math.max(-bound, Math.min(bound, this.startY + event.offsetY));
                  }
                })
            ))
        } else if (this.loading) {
          LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))
            .accessibilityText($r('app.string.desktop_image_loading'))
        } else {
          Text($r('app.string.desktop_image_failed')).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_secondary'))
        }
      }.width('100%').height(this.viewportHeight).clip(true).borderRadius(Radius.M)
    }.width('100%').padding(16)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_image_view_original'))
      .accessibilityDescription(this.attachment?.name ?? '')
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
