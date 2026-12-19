import { curves } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { unifiedDataChannel } from '@kit.ArkData';
import { Fs, Radius } from 'appstate';
import { motionDuration, pickDocumentUris, pickFolder, PickOutcome } from 'platform';
import { desktopDroppedFiles, DESKTOP_ATTACHMENT_DROP_TYPES } from './DesktopAttachmentIntake';
import { desktopChatImportError, desktopChatImportProgressText, desktopChatImportSize,
  desktopChatImportSummary } from './DesktopChatImportCopy';
import type { DesktopChatImportOutcome } from './DesktopChatImportModel';
import { DesktopChatImportSession } from './DesktopChatImportSession';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFileTypeIcon } from './DesktopFileType';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopRemoteWorkspacePicker } from './DesktopRemoteWorkspacePicker';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_SMALL_LINE,
  DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';
import { DesktopWorkspacePicker } from './DesktopWorkspacePicker';

// ImportSessions.module.css uses two transform-only sweeps while the Host has not reported a total.
@Component
struct ChatImportWaiting {
  @State private moving: boolean = false;
  private readonly reduce: boolean = motionDuration(2100, this.getUIContext().getHostContext()) === 0;

  @Builder
  private Run(late: boolean) {
    Row().width('100%').height(4).backgroundColor($r('app.color.desktop_state_business_primary'))
      .scale({ x: late ? (this.moving ? 0.08 : 2) : (this.moving ? 0.9 : 0.35), centerX: 0 })
      .translate({ x: late ? (this.moving ? '107%' : '-200%') : (this.moving ? '100%' : '-35%') })
      .animation({ duration: 2100, iterations: -1, delay: late ? 1150 : 0,
        curve: late ? curves.cubicBezierCurve(0.165, 0.84, 0.44, 1) :
          curves.cubicBezierCurve(0.65, 0.815, 0.735, 0.395) })
  }

  build() {
    Stack() {
      if (this.reduce) {
        Row().width('40%').height(4).backgroundColor($r('app.color.desktop_state_business_primary'))
      } else {
        this.Run(false)
        this.Run(true)
      }
    }.width('100%').height(4).borderRadius(Radius.PILL).clip(true)
      .backgroundColor($r('app.color.desktop_hairline_l3'))
      .onAppear((): void => { if (!this.reduce) { this.moving = true; } })
  }
}

/** ImportSessions.tsx, with native picker grants and no path handoff to a web document. */
@Component
export struct DesktopChatImport {
  @ObjectLink session: DesktopChatImportSession;
  @Prop viewportHeight: number = 640;
  @Prop locale: string = 'en';
  @State private hovered: string = '';
  @State private dragging: boolean = false;
  private remoteDialog: number = -1;
  private dropTimer: number = -1;

  aboutToAppear(): void { this.session.connect(); }

  aboutToDisappear(): void {
    clearTimeout(this.dropTimer);
    this.closeRemote();
    this.session.dispose();
  }

  private hover(key: string, active: boolean): void {
    if (active) { this.hovered = key; }
    else if (this.hovered === key) { this.hovered = ''; }
  }

  private closeRemote(): void {
    const id = this.remoteDialog;
    this.remoteDialog = -1;
    if (id >= 0) {
      try { this.getUIContext().getPromptAction().closeCustomDialog(id); } catch (_) {}
    }
  }

  private close(): void { this.session.binding.close(); }

  private async pickFile(): Promise<void> {
    const context = this.getUIContext().getHostContext();
    if (!context || this.session.account) { return; }
    const ticket = this.session.beginSelection();
    if (!ticket) { return; }
    try {
      const picked = await pickDocumentUris(context, 1, ['.zip']);
      if (!this.session.selectionCurrent(ticket)) { return; }
      if (picked.outcome !== PickOutcome.PICKED || picked.uris.length !== 1) {
        this.session.finishSelection(ticket, picked.outcome === PickOutcome.CANCELLED ? '' : 'file-read');
        return;
      }
      await this.session.acceptArchive(ticket, picked.uris[0]);
    } catch (_) { this.session.finishSelection(ticket, 'file-read'); }
  }

  private dropData(data: unifiedDataChannel.UnifiedData, ticket: number): boolean {
    if (!this.session.selectionCurrent(ticket)) { return false; }
    clearTimeout(this.dropTimer);
    const files = desktopDroppedFiles(data);
    if (files.hasFolder || files.uris.length !== 1) {
      this.session.finishSelection(ticket, 'not-zip');
      return false;
    }
    this.session.acceptArchive(ticket, files.uris[0]).catch((): void => {
      this.session.finishSelection(ticket, 'file-read');
    });
    return true;
  }

  private drop(event: DragEvent): void {
    this.dragging = false;
    if (this.session.account) { event.setResult(DragResult.DRAG_FAILED); return; }
    const ticket = this.session.beginSelection();
    if (!ticket) { event.setResult(DragResult.DRAG_FAILED); return; }
    try {
      event.setResult(this.dropData(event.getData(), ticket) ? DragResult.DRAG_SUCCESSFUL : DragResult.DRAG_FAILED);
      return;
    } catch (_) {}
    try {
      this.dropTimer = setTimeout((): void => { this.session.finishSelection(ticket, 'file-read'); }, 15000);
      event.startDataLoading({ progressIndicator: unifiedDataChannel.ProgressIndicator.NONE,
        dataProgressListener: (progress: unifiedDataChannel.ProgressInfo, data: unifiedDataChannel.UnifiedData | null): void => {
          if (progress.progress !== 100 || !this.session.selectionCurrent(ticket)) { return; }
          if (data === null) { this.session.finishSelection(ticket, 'file-read'); return; }
          try { this.dropData(data, ticket); } catch (_) { this.session.finishSelection(ticket, 'file-read'); }
        }
      });
      event.setResult(DragResult.DRAG_SUCCESSFUL);
    } catch (_) {
      event.setResult(DragResult.DRAG_FAILED);
      this.session.finishSelection(ticket, 'file-read');
    }
  }

  @Builder
  private Directory(ticket: number, grant: string) {
    DesktopRemoteWorkspacePicker({
      host: this.session.binding.data.actions,
      current: (): boolean => this.session.selectionCurrent(ticket) && this.session.binding.directory() === grant,
      close: (): void => {
        if (this.session.selectionCurrent(ticket)) {
          this.session.finishSelection(ticket);
          this.closeRemote();
        }
      },
      adopt: async (path: string): Promise<boolean> => {
        const ok = await this.session.adoptDirectory(ticket, grant, path);
        if (ok) { this.closeRemote(); }
        return ok;
      }
    })
  }

  private async addWorkspace(): Promise<void> {
    const grant = this.session.binding.directory();
    const context = this.getUIContext().getHostContext();
    if (!context || !grant) { return; }
    const ticket = this.session.beginSelection(grant, (): void => { this.closeRemote(); });
    if (!ticket) { return; }
    try {
      if (grant.startsWith('remote:')) {
        const prompt = this.getUIContext().getPromptAction();
        const id = await prompt.openCustomDialog({
          builder: (): void => { this.Directory(ticket, grant); },
          width: '100%', height: '100%', autoCancel: false, backgroundColor: Color.Transparent,
          maskColor: Color.Transparent,
          onDidDisappear: (): void => {
            if (this.session.selectionCurrent(ticket)) {
              this.remoteDialog = -1;
              this.session.finishSelection(ticket);
            }
          }
        });
        if (this.session.selectionCurrent(ticket) && this.session.binding.directory() === grant) { this.remoteDialog = id; }
        else { prompt.closeCustomDialog(id); }
        return;
      }
      if (grant.startsWith('native:')) {
        const picked = await pickFolder(context);
        if (picked.outcome === PickOutcome.CANCELLED) { this.session.finishSelection(ticket); return; }
        if (picked.outcome === PickOutcome.PICKED && !picked.reason &&
          await this.session.adoptDirectory(ticket, grant, picked.path)) { return; }
      }
    } catch (_) {}
    this.session.finishSelection(ticket, 'workspace-not-found');
  }

  private tabKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || !this.session.editable()) { return false; }
    const key = event.keyCode;
    if (key !== KeyCode.KEYCODE_DPAD_RIGHT && key !== KeyCode.KEYCODE_DPAD_LEFT &&
      key !== KeyCode.KEYCODE_MOVE_HOME && key !== KeyCode.KEYCODE_MOVE_END) { return false; }
    const account = key === KeyCode.KEYCODE_MOVE_HOME || (key !== KeyCode.KEYCODE_MOVE_END && !this.session.account);
    this.session.chooseSource(account);
    this.getUIContext().getFocusController().requestFocus(account ? 'desktopChatSourceAccount' : 'desktopChatSourceFile');
    return true;
  }

  private sourceColor(account: boolean): ResourceColor {
    const hovered = this.session.editable() && this.hovered === (account ? 'account' : 'file');
    return this.session.account === account || hovered ? $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_surface_label_secondary');
  }

  @Builder
  private SourceTab(account: boolean) {
    Button(account ? $r('app.string.desktop_chat_import_source_account') : $r('app.string.desktop_chat_import_source_file'),
      { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .id(account ? 'desktopChatSourceAccount' : 'desktopChatSourceFile')
      .height(30).fontSize(Fs.SECONDARY).layoutWeight(1)
      .fontWeight(this.session.account === account ? FontWeight.Medium : FontWeight.Normal)
      .padding({ left: 12, right: 12 }).borderWidth(DESKTOP_HAIRLINE_BORDER).borderRadius(Radius.M)
      .borderColor(this.session.account === account ? $r('app.color.desktop_hairline_l3') : Color.Transparent)
      .backgroundColor(this.session.account === account ? $r('app.color.desktop_surface_layer3') : Color.Transparent)
      .fontColor(this.sourceColor(account))
      .enabled(this.session.editable()).accessibilitySelected(this.session.account === account)
      .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
      .onHover((over: boolean): void => { this.hover(account ? 'account' : 'file', over); })
      .onKeyEvent((event: KeyEvent): boolean => this.tabKey(event))
      .onClick((): void => { this.dragging = false; this.session.chooseSource(account); })
  }

  @Builder
  private Action(id: string, label: Resource, primary: boolean, small: boolean, run: () => void) {
    Button(label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .id(id).height(small ? 28 : 36).fontSize(small ? Fs.CAPTION : Fs.SECONDARY).fontWeight(FontWeight.Normal)
      .padding({ left: small ? 10 : 14, right: small ? 10 : 14 })
      .borderRadius(small ? Radius.S : Radius.M)
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor(primary ? Color.Transparent : $r('app.color.desktop_hairline_l3'))
      .backgroundColor(primary ?
        (this.hovered === id ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill')) :
        (this.hovered === id ? $r('app.color.desktop_surface_hover') : Color.Transparent))
      .fontColor(primary ? $r('app.color.desktop_surface_label_primary_foreground') : $r('app.color.desktop_surface_label_primary'))
      .enabled(id === 'desktopChatSubmit' ? this.session.canSubmit() : !small || this.session.editable())
      .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
      .onHover((over: boolean): void => { this.hover(id, over); })
      .onClick((): void => { this.hovered = ''; run(); })
  }

  @Builder
  private Caption(text: ResourceStr) {
    Text(text).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)
      .fontColor($r('app.color.desktop_surface_label_tertiary'))
  }

  @Builder
  private Account() {
    Column({ space: this.session.signedIn ? 2 : 8 }) {
      if (this.session.signedIn) {
        if (!this.session.profileReady) {
          LoadingProgress().width(20).height(20).color($r('app.color.desktop_surface_label_secondary'))
        } else {
          Image(this.session.avatar || $r('app.media.dsh_settings_account')).width(28).height(28)
            .margin({ top: -4 }).borderRadius(Radius.PILL).clip(true).draggable(false).accessibilityLevel('no')
          Text(this.session.accountName || $r('app.string.desktop_chat_import_account_fallback'))
            .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.session.accountContact) { this.Caption(this.session.accountContact) }
        }
      } else {
        this.Action('desktopChatSignIn', $r('app.string.desktop_chat_import_sign_in'), false, true,
          (): void => { if (this.session.editable()) { this.session.binding.signIn(); } })
        this.Caption($r('app.string.desktop_chat_import_account_signed_out'))
      }
    }.width('100%').constraintSize({ minHeight: 108 }).justifyContent(FlexAlign.Center)
      .padding({ left: 16, right: 16, top: this.session.signedIn ? 18 : 6, bottom: this.session.signedIn ? 18 : 6 })
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l3')).borderRadius(Radius.L)
  }

  @Builder
  private Archive() {
    Stack() {
      if (this.session.fileName && !this.dragging) {
        Column({ space: 8 }) {
          Image(desktopFileTypeIcon(this.session.fileName)).width(28).height(28).accessibilityLevel('no').draggable(false)
          Column() {
            Text(this.session.fileName).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
              .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            this.Caption(desktopChatImportSize(this.session.bytes))
          }.width('100%').alignItems(HorizontalAlign.Center)
          if (!this.session.progress) {
            this.Action('desktopChatReplace', $r('app.string.desktop_chat_import_change_file'), false, true,
              (): void => { this.pickFile(); })
          }
        }.width('100%').padding({ left: 16, right: 16, top: 18, bottom: 18 })
      } else {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Column({ space: 2 }) {
            Image($r('app.media.dsh_chat_import_upload')).width(16).height(16).supportSvg2(true)
              .colorFilter(this.dragging ? $r('app.color.desktop_state_business_primary') :
                $r('app.color.desktop_surface_label_secondary')).margin({ bottom: 4 }).accessibilityLevel('no')
            Text(this.dragging ? $r('app.string.desktop_chat_import_drop_active') : $r('app.string.desktop_chat_import_drop'))
              .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
            this.Caption($r('app.string.desktop_chat_import_drop_hint'))
          }.width('100%').padding({ left: 16, right: 16, top: 18, bottom: 18 })
        }.id('desktopChatArchive').width('100%').height(108).fontSize(Fs.SECONDARY).padding(0).borderRadius(Radius.L)
          .backgroundColor(this.hovered === 'archive' || this.dragging ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None).enabled(this.session.editable())
          .onHover((over: boolean): void => { this.hover('archive', over); })
          .onClick((): void => { this.pickFile(); })
      }
    }.width('100%').constraintSize({ minHeight: 108 })
      .border({ width: this.session.progress ? DESKTOP_HAIRLINE_BORDER : 1,
        color: this.dragging ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l3'),
        style: this.session.progress ? BorderStyle.Solid : BorderStyle.Dashed }).borderRadius(Radius.L)
      .allowDrop(DESKTOP_ATTACHMENT_DROP_TYPES)
      .onDragEnter((): void => { this.dragging = this.session.editable(); })
      .onDragLeave((): void => { this.dragging = false; })
      .onDrop((event: DragEvent): void => { this.drop(event); })
  }

  @Builder
  private Editing() {
    if (this.session.limits.account) {
      Row() {
        this.SourceTab(true)
        this.SourceTab(false)
      }.width('100%').padding(2).borderRadius(Radius.M + 2).backgroundColor($r('app.color.composer_selector_fill'))
        .accessibilityText($r('app.string.desktop_chat_import_source'))
    }
    if (this.session.account) { this.Account() } else { this.Archive() }
    Column({ space: 6 }) {
      Text($r('app.string.desktop_chat_import_workspace')).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
        .fontColor($r('app.color.desktop_surface_label_secondary'))
      DesktopWorkspacePicker({ importField: true, snapshot: this.session.picker, selectedTitle: this.session.selectedTitle,
        locale: this.locale, onImportPick: (id: string, path: string): void => { this.session.selectWorkspace(id, path); },
        onAdd: (): void => { this.addWorkspace(); } })
    }.width('100%').alignItems(HorizontalAlign.Start)
    Row({ space: 4 }) {
      Image($r('app.media.dsh_settings_info')).width(12).height(12).supportSvg2(true)
        .colorFilter($r('app.color.desktop_surface_label_tertiary')).margin({ top: 3 }).accessibilityLevel('no')
      Column() {
        this.Caption($r('app.string.desktop_chat_import_one_time_note'))
        this.Caption($r('app.string.desktop_chat_import_limit_note', String(this.session.limits.maxSessions)))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(VerticalAlign.Top)
    if (this.session.error) {
      Text(desktopChatImportError(this.session.error, this.session.limits.maxUploadBytes))
        .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).width('100%')
        .fontColor($r('app.color.desktop_state_error_primary')).accessibilityLevel('yes')
    }
  }

  @Builder
  private Running() {
    if (this.session.account) { this.Account() } else { this.Archive() }
    if (this.session.progress) {
      Column({ space: 8 }) {
        Text(desktopChatImportProgressText(this.session.progress))
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('yes')
        if (this.session.progress.total > 0 && (this.session.progress.phase !== 'importing' || this.session.progress.done > 0)) {
          Progress({ value: 100 * this.session.progress.done / this.session.progress.total, total: 100, type: ProgressType.Linear })
            .width('100%').style({ strokeWidth: 4 }).backgroundColor($r('app.color.desktop_hairline_l3'))
            .color($r('app.color.desktop_state_business_primary'))
        } else {
          ChatImportWaiting()
        }
        if (this.session.progress.phase === 'waiting') {
          this.Caption($r('app.string.desktop_chat_import_waiting_export_hint'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  private Result(result: DesktopChatImportOutcome) {
    Row({ space: 10 }) {
      Image($r('app.media.dsh_dock_check')).width(18).height(18).margin({ top: 2 }).supportSvg2(true)
        .colorFilter($r('app.color.desktop_state_success_primary')).accessibilityLevel('no')
      Column({ space: 6 }) {
        ForEach(desktopChatImportSummary(result, this.session.resultWorkspace), (message: ResourceStr, index: number) => {
          Text(message).fontSize(index === 0 ? Fs.SECONDARY : Fs.CAPTION).margin({ top: index > 1 ? -2 : 0 })
            .lineHeight(index === 0 ? DESKTOP_TYPE_TABLE_LINE : DESKTOP_TYPE_BADGE_LINE)
            .fontColor(index === 0 ? $r('app.color.desktop_surface_label_primary') :
              index === 1 && result.skipped > 0 ? $r('app.color.desktop_state_error_primary') :
                $r('app.color.desktop_surface_label_tertiary'))
        }, (_message: ResourceStr, index: number): string => 'summary-' + index)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(VerticalAlign.Top).accessibilityGroup(true)
  }

  build() {
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_session_import_title')).fontSize(Fs.TITLE_S).lineHeight(DESKTOP_TYPE_BODY_LINE)
          .fontWeight(FontWeight.Medium).layoutWeight(1).fontColor($r('app.color.desktop_surface_label_primary'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_settings_close')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
        }.id('desktopChatImportClose').width(28).height(28).fontSize(Fs.COMPACT).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
          .backgroundColor(this.hovered === 'close' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_chat_import_close'))
          .onHover((over: boolean): void => { this.hover('close', over); })
          .onClick((): void => { this.close(); })
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 20 })
      Scroll() {
        Column({ space: 16 }) {
          if (this.session.outcome) {
            this.Result(this.session.outcome)
          } else if (this.session.progress) {
            this.Running()
          } else {
            this.Editing()
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 24, right: 24 })
      }.width('100%').constraintSize({ maxHeight: Math.max(96, this.viewportHeight - 198) })
        .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
      Row({ space: 8 }) {
        if (this.session.outcome) {
          this.Action('desktopChatDone', $r('app.string.desktop_chat_import_done'), true, false,
            (): void => { this.close(); })
        } else {
          this.Action('desktopChatCancel', $r('app.string.desktop_chat_import_cancel'), false, false,
            (): void => { this.close(); })
          if (!this.session.progress) {
            this.Action('desktopChatSubmit', $r('app.string.desktop_session_import_action'), true, false,
              (): void => { this.session.submit(); })
          }
        }
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24, top: 20, bottom: 24 })
    }.id('desktopChatImportDialog').width('100%').accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_session_import_title'))
      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => { this.close(); }))
  }
}
