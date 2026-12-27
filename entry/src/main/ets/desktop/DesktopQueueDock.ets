import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { queueEditAction, queueRemoveAction, queueSteerAction, Fs, Radius } from 'appstate';
import type { QueueActionBody } from 'appstate';
import { composerMaterial } from 'platform';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopQueuedPrompt, desktopQueueCollapseWhitespace, desktopQueueFileSize } from './DesktopPromptQueue';
import { DesktopAttachmentThumbnail } from './DesktopAttachments';
import type { DesktopMediaAttachment } from './DesktopAttachments';
import { desktopFileTypeIcon } from './DesktopFileType';
import { DesktopReferenceMessage } from './DesktopReferenceMessage';
import { DesktopSkill, desktopMayHaveSkillReference } from './DesktopSkills';
import { DESKTOP_TYPE_BODY_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

interface DesktopQueueDockRow {
  row: DesktopQueuedPrompt;
  key: string;
}

@Component
export struct DesktopQueueDock {
  private readonly dockMaterial = composerMaterial();
  @Prop contentMaxWidth: number = 688;
  @Prop @Watch('sessionChanged') sessionId: string = '';
  @Prop @Watch('rowsChanged') rows: DesktopQueuedPrompt[] = [];
  @Prop @Watch('rowsChanged') mutable: boolean = true;
  @Prop running: boolean = false;
  @Prop attached: boolean = false;
  @Prop skills: DesktopSkill[] | undefined = undefined;
  @Prop skillLookupEnabled: boolean = false;
  @Prop codeFamily: string = 'monospace';
  host?: DesktopHostActions;
  onSkillsNeeded: () => void = (): void => {};
  onAction: (session: string, id: string, action: QueueActionBody) => Promise<string> =
    (_session: string, _id: string, _action: QueueActionBody): Promise<string> => Promise.resolve('');
  @State private expanded: boolean = false;
  @State private editing: string = '';
  @State private draft: string = '';
  @State private working: boolean = false;
  @State private editorFocused: boolean = false;
  @State private hoveredAction: string = '';
  private generation: number = 0;
  private composing: boolean = false;
  private renderedSource?: DesktopQueuedPrompt[] = undefined;
  private renderedEditing: string = '';
  private renderedCache: DesktopQueueDockRow[] = [];

  aboutToDisappear(): void { this.generation++; }

  private sessionChanged(): void {
    this.generation++;
    this.expanded = false;
    this.cancelEdit();
    this.working = false;
    this.hoveredAction = '';
  }

  private rowsChanged(): void {
    if (this.rows.length === 0) { this.expanded = false; }
    if (this.editing && (!this.mutable ||
      !this.rows.some((row: DesktopQueuedPrompt): boolean => row.id === this.editing && row.editable && !row.sending))) {
      this.cancelEdit();
    }
  }

  private cancelEdit(): void {
    this.editing = '';
    this.draft = '';
    this.editorFocused = false;
    this.composing = false;
  }

  private interactionActive(): boolean {
    return this.mutable && (this.editing.length > 0 || this.working);
  }

  private listVisible(): boolean {
    return this.expanded || this.interactionActive() || this.rows.length === 1;
  }

  private draftKey(id: string): string {
    return 'desktopQueueDraft-' + this.sessionId + '-' + id;
  }

  private renderedRows(): DesktopQueueDockRow[] {
    if (this.renderedSource === this.rows && this.renderedEditing === this.editing) {
      return this.renderedCache;
    }
    const editing: string = this.editing;
    const rows: DesktopQueueDockRow[] = this.rows.map((row: DesktopQueuedPrompt): DesktopQueueDockRow => {
      // Keep the native editor alive for its entire edit, including when earlier queue rows are removed.
      // 键不再序列化整行，也不含 index：删掉前面的行时后续行键保持稳定，不连带重建；
      // id 用长度前缀定界，保证不同行（含 id 互为前缀）键唯一。
      const key = row.id === editing ? 'e:' + row.id.length + ':' + row.id :
        'p:' + row.id.length + ':' + row.id + (row.sending === true ? ':s:' : ':n:') + row.preview;
      return { row: row, key: key };
    });
    this.renderedSource = this.rows;
    this.renderedEditing = editing;
    this.renderedCache = rows;
    return rows;
  }

  private edit(id: string): void {
    const row = this.rows.find((item: DesktopQueuedPrompt): boolean => item.id === id);
    if (row === undefined || !row.editable || row.sending || !this.mutable || this.working) { return; }
    this.composing = false;
    this.draft = row.text;
    this.editing = id;
    const generation = this.generation;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (generation === this.generation && this.editing === id) {
        try { this.getUIContext().getFocusController().requestFocus(this.draftKey(id)); } catch (_) {}
      }
    }));
  }

  private async apply(id: string, action: QueueActionBody, failure: Resource): Promise<void> {
    if (this.working || !this.mutable || (action.kind === 'steer' && !this.running) ||
      !this.rows.some((row: DesktopQueuedPrompt): boolean => row.id === id && !row.sending)) { return; }
    const generation = this.generation;
    this.working = true;
    let rejected = true;
    try {
      rejected = (await this.onAction(this.sessionId, id, action)).length > 0;
    } catch (_) {
      rejected = true;
    } finally {
      if (generation === this.generation) {
        this.working = false;
        if (rejected) {
          this.getUIContext().getPromptAction().showToast({ message: failure });
        } else if (this.editing === id) {
          this.cancelEdit();
        }
      }
    }
  }

  private save(id: string, value: string): void {
    if (this.editing === id && !this.composing && value.trim()) {
      this.apply(id, queueEditAction([value]), $r('app.string.desktop_queue_edit_failed'));
    }
  }

  private editKey(id: string, event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || this.working) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) { this.cancelEdit(); return true; }
    if (this.composing || (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_NUMPAD_ENTER) ||
      event.getModifierKeyState?.(['Shift']) === true) { return false; }
    this.save(id, this.draft);
    return true;
  }

  @Builder
  private Icon(icon: Resource, size: number = 14) {
    Image(icon).width(size).height(size).supportSvg2(true).draggable(false).accessibilityLevel('no')
  }

  // WebUI product icons inherit currentColor；队列坞中单色图标的 currentColor 均为 label-tertiary。
  @Builder
  private Glyph(icon: Resource, size: number = 14) {
    Image(icon).width(size).height(size).supportSvg2(true).draggable(false).accessibilityLevel('no')
      .colorFilter($r('app.color.desktop_surface_label_tertiary'))
  }

  @Builder
  private Action(icon: Resource, label: Resource, key: string, enabled: boolean, action: () => void) {
    Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.Glyph(icon, 14)
    }.key(key).width(28).height(28).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(label).enabled(enabled && !this.working).onClick(action)
      // QueueDock.module.css:234-238 `.action:hover:not(:disabled)` 取 interactive-bg-hover（desktop_surface_hover）。
      .backgroundColor(this.hoveredAction === key && enabled && !this.working ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      // QueueDock.module.css:245-248 `.action:disabled` opacity .45。
      .opacity(enabled && !this.working ? 1 : 0.45)
      .onHover((hovered: boolean): void => {
        if (hovered) {
          if (enabled && !this.working) { this.hoveredAction = key; }
        } else if (this.hoveredAction === key) {
          this.hoveredAction = '';
        }
      })
      .hoverEffect(HoverEffect.None)
  }

  @Builder
  private InlineEdit(id: string) {
    TextArea({ text: this.draft }).key(this.draftKey(id)).id(this.draftKey(id)).layoutWeight(1)
      .fontSize(Fs.COMPACT).constraintSize({ minHeight: 28, maxHeight: 127 })
      .padding({ left: 8, right: 8, top: 3, bottom: 3 })
      .fontColor($r('app.color.desktop_surface_label_primary'))
      .backgroundColor($r('app.color.workspace_canvas')).borderRadius(Radius.S)
      // InlineEditor.module.css:10 `border: 0.5px solid var(--dsw-alias-border-l4)`；:21-23 聚焦转 business-primary。
      .border({ width: 0.5, color: this.editorFocused ? $r('app.color.desktop_state_business_primary') :
        $r('app.color.desktop_hairline_l4') })
      .onFocus((): void => { this.editorFocused = true; })
      .onBlur((): void => { this.editorFocused = false; })
      .accessibilityText($r('app.string.desktop_queue_edit')).enabled(!this.working).enterKeyType(EnterKeyType.NEW_LINE)
      .onChange((text: string, preview?: PreviewText): void => {
        this.composing = (preview?.value.length ?? 0) > 0;
        if (!this.composing) { this.draft = text; }
      })
      .onKeyPreIme((event: KeyEvent): boolean => this.editKey(id, event))
    Row({ space: 8 }) {
      this.Action($r('app.media.dsh_dock_check'), $r('app.string.desktop_queue_save'), 'desktopQueueSave',
        this.draft.trim().length > 0, (): void => { this.save(id, this.draft); })
      this.Action($r('app.media.dsh_dock_close'), $r('app.string.desktop_queue_cancel'), 'desktopQueueCancel', true,
        (): void => { this.cancelEdit(); })
    }
  }

  @Builder
  private File(file: DesktopMediaAttachment) {
    Row({ space: 4 }) {
      this.Icon(desktopFileTypeIcon(file.name), 16)
      Text(file.name).fontSize(Fs.COMPACT).maxLines(1).flexShrink(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_primary_dimmed'))
      Text(desktopQueueFileSize(file.bytes)).fontSize(Fs.CAPTION_XS).maxLines(1)
        .fontColor($r('app.color.desktop_surface_label_tertiary'))
    }.height(24).constraintSize({ minWidth: 74, maxWidth: 180 }).padding({ left: 6, right: 6 })
      // QueueDock.module.css:150-163 `.file`：0.5px border-l1 + radius-sm。
      .borderRadius(Radius.S).border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .backgroundColor($r('app.color.workspace_canvas')).clip(true)
      .accessibilityDescription($r('app.string.desktop_queue_file', file.name))
  }

  /**
   * QueueDock.tsx:206,377 `<span role="status">` 等价语义：SDK（API 23）无 accessibilityLiveRegion 属性，
   * 用官方动态播报事件 announceForAccessibilityNotInterrupt（不打断当前播报 = polite）。
   */
  private announceSending(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_queue_sending');
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  @Builder
  private Sending() {
    Text($r('app.string.desktop_queue_sending')).fontSize(Fs.COMPACT)
      .fontColor($r('app.color.desktop_surface_label_tertiary'))
      .key('desktopQueueSending').maxLines(1)
      .onAppear((): void => { this.announceSending(); })
  }

  @Builder
  private Preview(row: DesktopQueuedPrompt) {
    if (row.text.includes('@') || desktopMayHaveSkillReference(row.text) ||
      desktopQueueCollapseWhitespace(row.text).trim() !== row.preview) {
      Row() {
        DesktopReferenceMessage({ text: row.text, sessionId: this.sessionId, host: this.host,
          skills: this.skills, skillLookupEnabled: this.skillLookupEnabled, onSkillsNeeded: this.onSkillsNeeded,
          passivePreview: true, bodySize: 13, codeFamily: this.codeFamily, nodeKey: 'desktopQueuePreview-' + row.id })
      }.layoutWeight(1)
    } else {
      // QueueDock.module.css:197-203 `.preview`：color label-primary-dimmed。
      Text(row.preview).fontSize(Fs.COMPACT).maxLines(1).layoutWeight(1)
        .fontColor($r('app.color.desktop_surface_label_primary_dimmed'))
        .key('desktopQueuePreview-' + row.id).textOverflow({ overflow: TextOverflow.Ellipsis })
    }
  }

  @Builder
  private QueueRow(row: DesktopQueuedPrompt) {
    Row({ space: 10 }) {
      if (this.rows.length === 1) { this.Glyph($r('app.media.dsh_queue_queue_outline'), 14) }
      if (this.editing === row.id) {
        this.InlineEdit(row.id)
      } else {
        if (row.attachments.length > 0) {
          Row({ space: 4 }) {
            ForEach(row.attachments, (file: DesktopMediaAttachment, at: number): void => {
              if (file.image) {
                DesktopAttachmentThumbnail({ attachment: file, sessionId: this.sessionId, host: this.host, maxEdge: 24,
                  compactPreview: true, nodeKey: 'desktopQueueImage-' + row.id + '-' + at })
              } else {
                this.File(file)
              }
            }, (file: DesktopMediaAttachment, at: number): string => file.id + ':' + at)
          }.constraintSize({ maxWidth: '55%' }).clip(true)
        }
        this.Preview(row)
        if (row.sending) { this.Sending() }
        if (this.mutable) {
          Row({ space: 8 }) {
            this.Action($r('app.media.dsh_dock_edit'), !row.sending && !row.editable ?
              $r('app.string.desktop_queue_edit_unsupported') : $r('app.string.desktop_queue_edit'),
              'desktopQueueEdit-' + row.id, row.editable && !row.sending, (): void => { this.edit(row.id); })
            this.Action($r('app.media.dsh_dock_trash'), $r('app.string.desktop_queue_remove'),
              'desktopQueueRemove-' + row.id, !row.sending,
              (): void => { this.apply(row.id, queueRemoveAction(), $r('app.string.desktop_queue_remove_failed')); })
            this.Action($r('app.media.dsh_queue_send_outline'), this.running || row.sending ?
              $r('app.string.desktop_queue_steer') : $r('app.string.desktop_queue_steer_unavailable'),
              'desktopQueueSteer-' + row.id, this.running && !row.sending,
              (): void => { this.apply(row.id, queueSteerAction(), $r('app.string.desktop_queue_steer_failed')); })
          }
        }
      }
    }.width('100%').constraintSize({ minHeight: 36 }).padding({ left: 12, right: 5, top: 4, bottom: 4 })
      // `.row` 圆角 radius-md 12（QueueDock.module.css:130）。
      .borderRadius(Radius.M)
      // QueueDock.module.css:133-135 `.row + .row`：inset 0 1px 0 border-l1。
      .borderWidth({ top: this.rows[0]?.id === row.id ? 0 : 1 }).borderColor($r('app.color.desktop_hairline_l1'))
  }

  build() {
    Column() {
      if (this.rows.length > 1) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 10 }) {
            this.Glyph($r('app.media.dsh_queue_queue_outline'), 14)
            // `.count` 行高 24px（QueueDock.module.css:101），13/24/500；24 取正文行高档。
            Text($r('app.string.desktop_queue_count', this.rows.length)).fontSize(Fs.COMPACT)
              .lineHeight(DESKTOP_TYPE_BODY_LINE).fontWeight(FontWeight.Medium).layoutWeight(1)
            if (!this.listVisible() && this.rows.some((row: DesktopQueuedPrompt): boolean => row.sending === true)) {
              this.Sending()
            }
            this.Glyph(this.listVisible() ? $r('app.media.dsh_queue_chevron_down_outline') :
              $r('app.media.dsh_queue_chevron_up_outline'), 14)
          }.width('100%')
        }.key('desktopQueueToggle').width('100%').height(36).padding({ left: 12, right: 12 })
          // `.header` 圆角 radius-md 12（QueueDock.module.css:72）。
          .borderRadius(Radius.M).focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.interactionActive())
          .accessibilityText($r('app.string.desktop_queue_count', this.rows.length))
          .accessibilityStateDescription(this.listVisible() ? $r('app.string.desktop_queue_expanded') :
            $r('app.string.desktop_queue_collapsed'))
          .onClick((): void => { this.expanded = !this.expanded; }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }
      if (this.listVisible()) {
        Scroll() {
          Column() {
            ForEach(this.renderedRows(), (entry: DesktopQueueDockRow): void => {
              this.QueueRow(entry.row)
            }, (entry: DesktopQueueDockRow): string => entry.key)
          }.width('100%')
        }.width('100%').constraintSize({ maxHeight: 180 }).scrollBar(BarState.Auto)
        .fadingEdge(true)
      }
    }.key('desktopQueueDock').width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
      .padding({ top: 2, bottom: 2 }).margin({ bottom: this.attached ? -9 : 0 }).clip(true)
      // QueueDock.module.css:28-34,50-56 `.panel`：radius-lg 顶部 16 + 0.5px border-l1（底边由输入卡关闭）。
      .borderRadius({ topLeft: Radius.L, topRight: Radius.L,
        bottomLeft: this.attached ? 0 : Radius.L, bottomRight: this.attached ? 0 : Radius.L })
      .borderWidth({ top: 0.5, right: 0.5, bottom: this.attached ? 0 : 0.5, left: 0.5 })
      .borderColor($r('app.color.desktop_hairline_l1'))
      .backgroundColor(this.dockMaterial === undefined ? $r('app.color.workspace_panel') : Color.Transparent)
      .systemMaterial(this.dockMaterial)
  }
}
