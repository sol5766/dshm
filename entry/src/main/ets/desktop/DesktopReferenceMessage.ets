import { text } from '@kit.ArkGraphics2D';
import { mimeTypeForName } from 'platform';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopReferenceAction } from './DesktopReferenceActions';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { desktopMessageQuotes, desktopQuoteDisplay, desktopQuoteLabel } from './DesktopMessageQuotes';
import { clearDesktopTranscriptTextSelection, desktopTranscriptQuoteMenu } from '../view/DesktopTranscriptQuoteSelection';
import { DesktopSecretRange, desktopSecretRanges } from './DesktopSecretMask';
import { DesktopSkill, desktopMayHaveSkillReference, desktopSkillReferences } from './DesktopSkills';
import { desktopQueueCollapseWhitespace } from './DesktopPromptQueue';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import { Radius } from 'appstate';

export interface DesktopReferenceRun {
  kind: string;
  raw: string;
  label: string;
  path: string;
  start: number;
  masked?: string;
  display?: string;
}

function textRun(raw: string, start: number): DesktopReferenceRun {
  return { kind: 'text', raw: raw, label: '', path: '', start: start };
}

function quoteSeparatorRun(start: number): DesktopReferenceRun {
  return { kind: 'text', raw: '\n\n', label: '', path: '', start: start, display: ' ' };
}

export function desktopReferenceRuns(text: string, sessionLabels: string[], skills: DesktopSkill[] = []): DesktopReferenceRun[] {
  const quotes = desktopMessageQuotes(text);
  if (quotes.length === 0) { return ordinaryReferenceRuns(text, sessionLabels, skills); }
  const runs: DesktopReferenceRun[] = [];
  let cursor = 0;
  for (const quote of quotes) {
    let start = quote.start;
    if (start >= cursor + 2 && text.slice(start - 2, start) === '\n\n') { start -= 2; }
    appendOrdinaryRuns(runs, text.slice(cursor, start), cursor, sessionLabels, skills);
    if (start !== quote.start) { runs.push(quoteSeparatorRun(start)); }
    runs.push({ kind: 'quote', raw: text.slice(quote.start, quote.end), label: desktopQuoteLabel(quote.text),
      path: '', start: quote.start, display: desktopQuoteDisplay(quote.text) });
    cursor = quote.end;
    if (text.slice(cursor, cursor + 2) === '\n\n') {
      runs.push(quoteSeparatorRun(cursor));
      cursor += 2;
    }
  }
  appendOrdinaryRuns(runs, text.slice(cursor), cursor, sessionLabels, skills);
  return runs;
}

function appendOrdinaryRuns(runs: DesktopReferenceRun[], value: string, offset: number, labels: string[],
  skills: DesktopSkill[]): void {
  for (const run of ordinaryReferenceRuns(value, labels, skills)) {
    run.start += offset;
    runs.push(run);
  }
}

function ordinaryReferenceRuns(text: string, sessionLabels: string[], skills: DesktopSkill[]): DesktopReferenceRun[] {
  const runs: DesktopReferenceRun[] = [];
  const wire = /@\[((?:\\.|[^\\\]\r\n])+)\]\(dsh-session:[A-Za-z0-9_-]+\)/uy;
  const pathToken = /@"[^"\r\n]+"|@[^\s"]+/uy;
  const secrets: DesktopSecretRange[] = desktopSecretRanges(text);
  const skillReferences = desktopSkillReferences(text, skills);
  let secretIndex = 0;
  let skillIndex = 0;
  let emitted = 0;
  let next = text.indexOf('@');
  while (next >= 0 || secretIndex < secrets.length || skillIndex < skillReferences.length) {
    const secret = secrets[secretIndex];
    const skill = skillReferences[skillIndex];
    if (skill !== undefined && skill.start < emitted) { skillIndex++; continue; }
    if (secret !== undefined && (next < 0 || secret.start <= next) &&
      (skill === undefined || secret.start < skill.end)) {
      if (secret.start > emitted) { runs.push(textRun(text.slice(emitted, secret.start), emitted)); }
      runs.push({ kind: 'secret', raw: text.slice(secret.start, secret.end), label: '', path: '',
        start: secret.start, masked: secret.masked });
      secretIndex++;
      emitted = secret.end;
      next = text.indexOf('@', emitted);
      continue;
    }
    if (skill !== undefined && (next < 0 || skill.start < next)) {
      if (skill.start > emitted) { runs.push(textRun(text.slice(emitted, skill.start), emitted)); }
      const raw = text.slice(skill.start, skill.end);
      runs.push({ kind: 'skill', raw: raw, label: raw, path: skill.path ?? '', start: skill.start });
      emitted = skill.end;
      skillIndex++;
      next = text.indexOf('@', emitted);
      continue;
    }
    wire.lastIndex = next;
    const explicit = wire.exec(text);
    let part: DesktopReferenceRun | undefined;
    if (explicit !== null) {
      part = { kind: 'session', raw: explicit[0], label: explicit[1].replace(/\\(.)/gu, '$1'), path: '', start: next };
    } else {
      let label = '';
      for (const candidate of sessionLabels) {
        if (candidate.length > label.length && text.startsWith(candidate, next + 1)) { label = candidate; }
      }
      if (label) {
        part = { kind: 'session', raw: '@' + label, label: label, path: '', start: next };
      } else if (next === 0 || /\s/u.test(text.charAt(next - 1))) {
        pathToken.lastIndex = next;
        const match = pathToken.exec(text);
        if (match !== null) {
          const quoted = match[0].startsWith('@"');
          const raw = quoted ? match[0] : match[0].replace(/[.,;:!?，。；：！？]+$/u, '');
          const path = quoted ? raw.slice(2, -1) : raw.slice(1);
          if (path) {
            const parts = path.split(/[\\/]/u).filter((item: string): boolean => item.length > 0);
            part = { kind: path.endsWith('/') ? 'folder' : 'file', raw: raw,
              label: parts[parts.length - 1] ?? path, path: path, start: next };
          }
        }
      }
    }
    // A reference overlapping a credential is plain text outside the credential's mask.
    // This also keeps the secret out of a workspace reference lookup.
    if (part === undefined || (secret !== undefined && next + part.raw.length > secret.start)) {
      next = text.indexOf('@', next + 1);
      continue;
    }
    if (next > emitted) { runs.push(textRun(text.slice(emitted, next), emitted)); }
    runs.push(part);
    emitted = next + part.raw.length;
    next = text.indexOf('@', emitted);
  }
  if (emitted < text.length) { runs.push(textRun(text.slice(emitted), emitted)); }
  return runs;
}

@Component
export struct DesktopReferenceMessage {
  @Prop @Watch('resetMessage') text: string = '';
  @Prop @Watch('refresh') referenceLabels: string[] = [];
  @Prop @Watch('refresh') skills: DesktopSkill[] | undefined = undefined;
  @Prop skillLookupEnabled: boolean = false;
  @Prop @Watch('resetMessage') sessionId: string = '';
  @Prop nodeKey: string = '';
  @Prop passivePreview: boolean = false;
  @Prop bodySize: number = 14;
  @Prop bodyFamily: string = '';
  @Prop codeFamily: string = 'monospace';
  /** 引用摘要的连接符按会话语言取（中文 `、`，其余 `, `），与原版 `message.referenceSeparator` 一致。 */
  @Prop locale: string = 'en';
  /** 气泡宽度上限（数值，与纯文本气泡的 min(0.702W,82%) 同值）；0 表示回落到 82%（MessageItem.module.css:20）。 */
  @Prop bubbleMaxWidth: number = 0;
  host?: DesktopHostActions;
  onSkillsNeeded: () => void = (): void => {};
  onFile: (path: string, name: string) => void = (_path: string, _name: string): void => {};
  @Prop quoteOwner: string = '';
  canQuote: (owner: string) => boolean = (_owner: string): boolean => false;
  onQuote: (owner: string, excerpt: string) => boolean = (_owner: string, _excerpt: string): boolean => false;
  @Prop canAddReference: boolean = false;
  onAction: (action: DesktopReferenceAction, path: string, name: string) => void =
    (_action: DesktopReferenceAction, _path: string, _name: string): void => {};
  @State private runs: DesktopReferenceRun[] = [];
  @State private revealed: number[] = [];
  @State private menuTarget: DesktopReferenceRun | undefined = undefined;
  @State private menuShown: boolean = false;
  @State private menuAnchor: Position = { x: 0, y: 0 };
  @State private quoteOpen: boolean = false;
  @State private quoteText: string = '';
  @State private quoteAnchor: Position = { x: 0, y: 0 };
  private readonly controller: TextController = new TextController();
  private readonly referenceGesture: string = 'fileReferenceContext';
  private pendingMenuAction?: DesktopReferenceAction;
  @State private confirmed: string[] = [];
  private active: boolean = false;
  private visible: boolean = false;
  private requested: boolean = false;
  private revision: number = 0;
  private messageRevision: number = 0;

  aboutToAppear(): void {
    this.active = true;
    this.refresh();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.visible = false;
    this.menuShown = false;
    this.pendingMenuAction = undefined;
    this.menuTarget = undefined;
    this.revealed = [];
    this.quoteOpen = false;
    this.quoteText = '';
    this.revision++;
  }

  private resetMessage(): void {
    this.messageRevision++;
    this.revealed = [];
    this.quoteOpen = false;
    this.quoteText = '';
    this.refresh();
  }

  private refresh(): void {
    if (!this.active) { return; }
    this.revision++;
    this.runs = desktopReferenceRuns(this.text, this.referenceLabels, this.skills);
    this.confirmed = [];
    this.requested = false;
    this.resolvePaths();
  }

  private async resolvePaths(): Promise<void> {
    const host = this.host;
    if (!this.active || !this.visible || this.requested || host === undefined || !this.sessionId) { return; }
    const revision = this.revision;
    const session = this.sessionId;
    this.requested = true;
    const paths = new Set<string>();
    for (const item of this.runs) {
      if (item.path && item.kind !== 'skill') { paths.add(item.path); }
    }
    for (const path of paths) {
      if (await host.referencePathExists(session, path)) {
        if (!this.active || this.revision !== revision) { return; }
        if (!this.confirmed.includes(path)) { this.confirmed = [...this.confirmed, path]; }
      }
      if (!this.active || this.revision !== revision || !this.visible) {
        if (this.active && this.revision === revision) { this.requested = false; }
        return;
      }
    }
  }

  private icon(kind: string): Resource {
    if (kind === 'session') { return $r('app.media.dsh_inline_reference_session'); }
    return kind === 'folder' ? $r('app.media.dsh_inline_reference_folder') : $r('app.media.dsh_inline_reference_file');
  }

  private visibleChanged(visible: boolean): void {
    this.visible = visible;
    if (visible) {
      this.resolvePaths();
      if (this.skillLookupEnabled && desktopMayHaveSkillReference(this.text)) { this.onSkillsNeeded(); }
    }
  }

  private passiveText(run: DesktopReferenceRun): string {
    let value = desktopQueueCollapseWhitespace(run.kind === 'secret' ? run.masked ?? '' : run.display ?? run.raw);
    if (run.start === 0) { value = value.trimStart(); }
    if (run.start + run.raw.length === this.text.length) { value = value.trimEnd(); }
    return value;
  }

  private quotePreviewLabel(run: DesktopReferenceRun): string {
    const characters = Array.from(run.label);
    return characters.length > 32 ? characters.slice(0, 32).join('') + '…' : run.label;
  }

  private quoteSelection(): EditMenuOptions {
    const owner = this.quoteOwner;
    const revision = this.messageRevision;
    return desktopTranscriptQuoteMenu((): string => this.renderedText(),
      (): boolean => this.active && owner === this.quoteOwner && revision === this.messageRevision && this.canQuote(owner),
      (excerpt: string): boolean => this.onQuote(owner, excerpt),
      (): void => { clearDesktopTranscriptTextSelection(this.controller); });
  }

  private renderedText(): string {
    return this.runs.map((run: DesktopReferenceRun): string => {
      if (run.kind === 'secret') { return this.displaySecret(run) + ' '; }
      if (run.kind === 'quote') { return ' ' + this.quotePreviewLabel(run); }
      if (this.showsChip(run) && run.kind !== 'skill') { return ' \u00a0' + run.label; }
      return run.display ?? run.raw;
    }).join('');
  }

  private showQuote(run: DesktopReferenceRun, event: ClickEvent): void {
    this.controller.closeSelectionMenu();
    this.quoteText = run.display ?? run.label;
    this.quoteAnchor = { x: event.x, y: event.y };
    this.quoteOpen = true;
  }

  @Builder
  private QuoteDetail() {
    Scroll() {
      Text(this.quoteText).fontSize(this.bodySize).fontFamily(this.bodyFamily)
        .fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.LocalDevice).width('100%')
    }.key('desktopQuotePreview').width(360).constraintSize({ maxHeight: 260 }).padding(14)
    .fadingEdge(true)
  }

  private open(run: DesktopReferenceRun): void {
    if (!this.active) { return; }
    if (run.kind === 'skill' && run.path) {
      const name = run.path.slice(Math.max(run.path.lastIndexOf('/'), run.path.lastIndexOf('\\')) + 1);
      this.onFile(run.path, name || run.label);
    } else if (this.confirmed.includes(run.path)) { this.onFile(run.path, run.label); }
  }

  private showsChip(run: DesktopReferenceRun): boolean {
    return run.kind === 'session' || run.kind === 'skill' || (run.path !== '' && this.confirmed.includes(run.path));
  }

  private isRevealed(run: DesktopReferenceRun): boolean { return this.revealed.includes(run.start); }

  private displaySecret(run: DesktopReferenceRun): string {
    return this.isRevealed(run) ? run.raw : run.masked ?? '';
  }

  private toggleSecret(run: DesktopReferenceRun): void {
    if (!this.active) { return; }
    this.controller.closeSelectionMenu();
    this.revealed = this.isRevealed(run) ?
      this.revealed.filter((start: number): boolean => start !== run.start) : this.revealed.concat(run.start);
  }

  private runKey(run: DesktopReferenceRun): string {
    // Never put a hidden secret in the identity of an ArkUI node.
    return run.kind === 'secret' ? String(run.start) + ':secret:' + this.messageRevision :
      String(run.start) + ':' + run.kind + ':' + run.raw + ':' + run.path;
  }

  private fileAt(x: number, y: number): DesktopReferenceRun | undefined {
    if (!this.active) { return undefined; }
    const context = this.getUIContext();
    const pxX = context.vp2px(x);
    const pxY = context.vp2px(y);
    const layout = this.controller.getLayoutManager();
    let start = 0;
    for (const run of this.runs) {
      if (run.kind === 'secret') {
        start += this.displaySecret(run).length + 1;
        continue;
      }
      const chip = this.showsChip(run);
      // The inline image occupies one text position, followed by the label's leading space.
      const end = start + (run.kind === 'quote' ? this.quotePreviewLabel(run).length + 1 :
        (chip && run.kind !== 'skill' ? run.label.length + 2 : (run.display ?? run.raw).length));
      if (run.kind === 'file' && chip) {
        const boxes = layout.getRectsForRange({ start: start, end: end }, text.RectWidthStyle.TIGHT, text.RectHeightStyle.MAX);
        if (boxes.some((box: TextBox): boolean => pxX >= box.rect.left && pxX <= box.rect.right &&
          pxY >= box.rect.top && pxY <= box.rect.bottom)) {
          return run;
        }
      }
      start = end;
    }
    return undefined;
  }

  private showMenuAt(x: number, y: number): boolean {
    if (this.menuShown) { return false; }
    const target = this.fileAt(x, y);
    if (target === undefined) { return false; }
    this.controller.closeSelectionMenu();
    this.menuAnchor = { x: x, y: y };
    this.menuTarget = target;
    this.pendingMenuAction = undefined;
    this.menuShown = true;
    return true;
  }

  private invoke(action: DesktopReferenceAction): void {
    if (this.menuShown) {
      this.pendingMenuAction = action;
    } else {
      this.performMenuAction(action);
    }
  }

  private closeFileMenu(): void {
    this.menuShown = false;
    const action = this.pendingMenuAction;
    this.pendingMenuAction = undefined;
    if (action !== undefined) { this.performMenuAction(action); }
  }

  private performMenuAction(action: DesktopReferenceAction): void {
    const run = this.menuTarget;
    if (run !== undefined && this.active) { this.onAction(action, run.path, run.label); }
  }

  @Builder
  private FileMenu() {
    Menu() {
      MenuItemGroup() {
        MenuItem({ content: $r('app.string.desktop_reference_show_in_folder'), startIcon: $r('app.media.dsh_reference_menu_folder_open') })
          .key('desktopReferenceReveal').onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.REVEAL); })
        MenuItem({ content: $r('app.string.desktop_reference_open_default'), startIcon: $r('app.media.dsh_reference_menu_right_up') })
          .key('desktopReferenceOpen').onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.OPEN); })
        MenuItem({ content: $r('app.string.desktop_reference_copy_path'), startIcon: $r('app.media.dsh_session_copy') })
          .key('desktopReferenceCopyPath').onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.COPY_PATH); })
      }
      MenuItemGroup() {
        if (mimeTypeForName(this.menuTarget?.label ?? '').startsWith('image/')) {
          MenuItem({ content: $r('app.string.desktop_reference_copy_image'), startIcon: $r('app.media.dsh_session_copy') })
            .key('desktopReferenceCopyImage').onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.COPY_IMAGE); })
        }
        MenuItem({ content: $r('app.string.desktop_reference_download'), startIcon: $r('app.media.dsh_session_download') })
          .key('desktopReferenceDownload').onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.DOWNLOAD); })
      }
      MenuItem({ content: $r('app.string.desktop_reference_add_to_chat'), startIcon: $r('app.media.dsh_reference_menu_plus') })
        .key('desktopReferenceAddToChat').enabled(this.canAddReference)
        .onChange((_selected: boolean): void => { this.invoke(DesktopReferenceAction.ADD_TO_CHAT); })
    }.width(216)
  }

  @Builder
  private Chip(run: DesktopReferenceRun) {
    if (run.kind === 'skill') {
      Span(run.label).fontColor($r('app.color.desktop_reference_text')).fontWeight(FontWeight.Medium)
        .key(this.nodeKey + '-skill-' + run.start).onClick((): void => { this.open(run); })
    } else if (run.kind === 'file') {
      ImageSpan(this.icon(run.kind)).size({ width: 15, height: 15 }).verticalAlign(ImageSpanAlignment.CENTER)
        .accessibilityText($r('app.string.a11y_open_ref_named', run.label))
        .onClick((): void => { this.open(run); })
      Span('\u00a0' + run.label).fontColor($r('app.color.desktop_reference_text')).fontWeight(FontWeight.Medium)
        .onClick((): void => { this.open(run); })
    } else {
      ImageSpan(this.icon(run.kind)).size({ width: 15, height: 15 }).verticalAlign(ImageSpanAlignment.CENTER)
      Span('\u00a0' + run.label).fontColor($r('app.color.desktop_reference_text')).fontWeight(FontWeight.Medium)
    }
  }

  @Builder
  private PassivePreview() {
    Text() {
      ForEach(this.runs, (run: DesktopReferenceRun): void => {
        if (run.kind === 'secret') {
          Span(this.passiveText(run)).fontSize(this.bodySize * 0.875).fontFamily(this.codeFamily)
        } else if (run.kind === 'quote') {
          ImageSpan($r('app.media.dsh_message_quote')).size({ width: 15, height: 15 }).verticalAlign(ImageSpanAlignment.CENTER)
          Span(this.quotePreviewLabel(run)).fontColor($r('sys.color.font_secondary'))
        } else if (this.showsChip(run)) {
          if (run.kind === 'skill') {
            Span(run.label).fontColor($r('app.color.desktop_reference_text'))
              .fontWeight(FontWeight.Medium).fontFamily(this.codeFamily)
          } else {
            ImageSpan(this.icon(run.kind)).size({ width: this.bodySize, height: this.bodySize })
              .verticalAlign(ImageSpanAlignment.CENTER)
            Span('\u00a0' + desktopQueueCollapseWhitespace(run.label))
              .fontColor($r('app.color.desktop_reference_text')).fontWeight(FontWeight.Medium)
          }
        } else {
          Span(this.passiveText(run))
        }
      }, (run: DesktopReferenceRun): string => this.runKey(run))
    }.key(this.nodeKey).width('100%').fontSize(this.bodySize).fontFamily(this.bodyFamily)
      .fontColor($r('sys.color.font_secondary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      .onVisibleAreaChange([0.01], (visible: boolean): void => { this.visibleChanged(visible); })
  }

  @Builder
  private InteractiveMessage() {
    Column({ space: 4 }) {
      Stack({ alignContent: Alignment.TopStart }) {
        Text(undefined, { controller: this.controller }) {
          ForEach(this.runs, (run: DesktopReferenceRun): void => {
            if (run.kind === 'secret') {
              Span(this.isRevealed(run) ? run.raw : run.masked ?? '')
                .fontSize(this.bodySize * 0.875).fontFamily(this.codeFamily)
              ImageSpan(this.isRevealed(run) ? $r('app.media.dsh_secret_eye_off') : $r('app.media.dsh_secret_eye'))
                .size({ width: Math.max(14, this.bodySize * 0.875), height: Math.max(14, this.bodySize * 0.875) })
                .verticalAlign(ImageSpanAlignment.CENTER)
                .key(this.nodeKey + '-secretToggle-' + run.start)
                .accessibilityText(this.isRevealed(run) ? $r('app.string.desktop_secret_hide') :
                  $r('app.string.desktop_secret_reveal'))
                .onClick((): void => { this.toggleSecret(run); })
            } else if (run.kind === 'quote') {
              ImageSpan($r('app.media.dsh_message_quote')).size({ width: 16, height: 16 }).verticalAlign(ImageSpanAlignment.CENTER)
                .accessibilityText($r('app.string.a11y_open_quote'))
                .onClick((event: ClickEvent): void => { this.showQuote(run, event); })
              Span(this.quotePreviewLabel(run)).key('desktopUserQuote-' + run.start)
                .fontColor($r('sys.color.font_secondary')).textBackgroundStyle({ color: $r('app.color.workspace_selection'), radius: 5 })
                .onClick((event: ClickEvent): void => { this.showQuote(run, event); })
            } else if (this.showsChip(run)) {
              this.Chip(run)
            } else {
              Span(run.display ?? run.raw)
            }
          }, (run: DesktopReferenceRun): string => this.runKey(run))
        }.key(this.nodeKey).fontSize(this.bodySize).fontFamily(this.bodyFamily)
          .fontColor($r('app.color.desktop_surface_label_primary')).copyOption(CopyOptions.LocalDevice)
          .lineHeight(22 + desktopContentFontDelta(this.bodySize))
          // 长 chip / 长 URL 断行：UserMessageBubble.module.css:9-10 的 word-break: break-word。
          .wordBreak(WordBreak.BREAK_WORD)
          .editMenuOptions(this.quoteSelection())
          .onMouse((event: MouseEvent): void => {
            if (event.button !== MouseButton.Right) { return; }
            if (event.action === MouseAction.Press && this.fileAt(event.x, event.y) !== undefined) {
              event.stopPropagation();
            } else if (event.action === MouseAction.Release && this.showMenuAt(event.x, event.y)) {
              event.stopPropagation();
            }
          })
          .priorityGesture(LongPressGesture({ duration: 420 }).tag(this.referenceGesture).onAction((event: GestureEvent): void => {
            const point = event.fingerList[0];
            if (point !== undefined) { this.showMenuAt(point.localX, point.localY); }
          }))
          .onGestureJudgeBegin((info: GestureInfo, event: BaseGestureEvent): GestureJudgeResult => {
            if (info.tag !== this.referenceGesture) { return GestureJudgeResult.CONTINUE; }
            const point = event.fingerList[0];
            return point !== undefined && this.fileAt(point.localX, point.localY) !== undefined ?
              GestureJudgeResult.CONTINUE : GestureJudgeResult.REJECT;
          })
          .onVisibleAreaChange([0.01], (visible: boolean): void => { this.visibleChanged(visible); })
        Row().width(1).height(1).position(this.menuAnchor).hitTestBehavior(HitTestMode.None)
          .bindContextMenu(this.menuShown, this.FileMenu(), {
            placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS,
            systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
            onDisappear: (): void => { this.closeFileMenu(); }
          })
        Row().width(1).height(1).position(this.quoteAnchor).hitTestBehavior(HitTestMode.None)
          .bindPopup(this.quoteOpen, { builder: this.QuoteDetail(), placement: Placement.TopLeft, targetSpace: 8,
            enableArrow: false, focusable: true, mask: false, autoCancel: true,
            systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial,
            popupColor: desktopMenuOptions(Placement.TopLeft).systemMaterial === undefined ?
              $r('app.color.workspace_panel') : undefined,
            onStateChange: (event): void => { if (!event.isVisible) { this.quoteOpen = false; } } })
      }.padding({ left: 16, right: 16, top: 10, bottom: 10 }).borderRadius(Radius.XL)
        // 整条气泡与纯文本气泡同规格：内距 10/16、圆角 20、底色 --dsw-specific-bubble
        // （UserMessageBubble.module.css:3-5 对含 @/chip/quote 的引用气泡同样生效）。
        .backgroundColor($r('app.color.user_bubble_fill'))
      if (this.referenceLabels.length > 0) {
        // MessageItem.module.css:22-26 .referenceSummary：secondary 档、行高 18+delta-secondary、
        // label-tertiary；连接符随语言（zh `、`，其余 `, `）。
        Text($r('app.string.desktop_reference_sessions',
          this.referenceLabels.join(this.locale.startsWith('zh') ? '、' : ', ')))
          .fontSize(desktopSecondaryFontSize(this.bodySize))
          .lineHeight(desktopSecondaryFontSize(this.bodySize) + 5)
          .fontColor($r('sys.color.font_tertiary'))
          .padding({ left: 4, right: 4 })
      }
    }.constraintSize({ maxWidth: this.bubbleMaxWidth > 0 ? this.bubbleMaxWidth : '82%' }).alignItems(HorizontalAlign.End)
  }

  build() {
    if (this.passivePreview) { this.PassivePreview() }
    else { this.InteractiveMessage() }
  }
}
