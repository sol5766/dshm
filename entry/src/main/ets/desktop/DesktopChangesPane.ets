import { accessibility } from '@kit.AccessibilityKit';
import {
  desktopAppliedDiff, desktopChangedPath, desktopFileName, DesktopChangedFile, DesktopChangeLocation,
  DesktopChangeTarget, DesktopDiff,
  DesktopDiffCell, DesktopDiffNotice, DesktopDiffRow
} from './DesktopArtifacts';
import { DesktopArtifactFileOpenButton } from './DesktopArtifactFileOpenButton';
import { DesktopChangesDiffCopy, desktopChangesDiffCopy } from './DesktopChangesDiffLocales';
import { DesktopHostActions } from './DesktopHostActions';
import { resourceManager } from '@kit.LocalizationKit';
import lazy { createDesktopMarkdownCodeHighlighter } from './DesktopMarkdownCodeClient';
import type { DesktopMarkdownCodeHighlighter, DesktopMarkdownCodeToken } from './DesktopMarkdownCodeEngine';
import { desktopFilePreviewCodeLanguage } from './DesktopFileCodePreviewModel';
import { dialogMaterial } from 'platform';
import { RpcCancellation } from 'connection';
import { DesktopChangesReviewCopy, desktopChangesReviewCopy, desktopChangesReviewCount } from './DesktopChangesReviewLocales';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { Fs, Radius } from 'appstate';

const REVIEW_TOOL_TIPS: TipsOptions = { appearingTime: 500, systemMaterial: dialogMaterial() };
/** WebUI 的改动视图渲染上限（FileDiff.tsx 的 MAX_RENDERED_LINES）。 */
const MAX_RENDERED_DIFF_LINES: number = 5000;

class DiffRows implements IDataSource {
  private rows: DesktopDiffRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): DesktopDiffRow { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  reset(rows: DesktopDiffRow[]): void {
    this.rows = rows;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }
}

@Component
export struct DesktopChangesPane {
  host?: DesktopHostActions;
  @Prop sessionId: string = '';
  @Prop @Watch('onTarget') changeLocation: DesktopChangeLocation | undefined = undefined;
  @Prop @Watch('onTarget') target: DesktopChangeTarget | undefined = undefined;
  @Prop @Watch('onTarget') shown: boolean = false;
  @Prop locale: string = 'en';
  @Prop codeFamily: string = 'monospace';
  onClose: () => void = (): void => {};
  onFile: (path: string, name: string, target: DesktopChangeTarget) => void =
    (_path: string, _name: string, _target: DesktopChangeTarget): void => {};
  onViewChange: (sessionId: string, location: DesktopChangeLocation) => void =
    (_sessionId: string, _location: DesktopChangeLocation): void => {};

  @State private selected: number = 0;
  @State private diff: DesktopDiff | undefined = undefined;
  @State private loading: boolean = false;
  @State private missing: boolean = false;
  @State private error: boolean = false;
  @State private split: boolean = false;
  @State private wrap: boolean = false;
  @State private viewport: number = 300;
  @State private truncatedCount: number = 0;
  /**
   * diff 正文的逐行高亮。WebUI 在 FileDiff.tsx:224 用 useCodeHighlighter(languageForPath(path))
   * 给增删行上色；原生此前是纯 Text，长 diff 读起来全靠 +/- 底色。
   */
  private lineTokens: Map<string, DesktopMarkdownCodeToken[]> = new Map();
  private leftOrdinal: Map<number, number> = new Map();
  private rightOrdinal: Map<number, number> = new Map();
  private leftHighlighter?: DesktopMarkdownCodeHighlighter;
  private rightHighlighter?: DesktopMarkdownCodeHighlighter;
  private tokenGeneration: number = 0;
  private darkCode: boolean = false;
  /** token 到达后让 LazyForEach 的 key 变一次，按新 token 重绘（高亮是异步的）。 */
  @State private tokenEpoch: number = 0;
  @State private lineWidth: number = 300;
  @State private restored: DesktopChangeTarget | undefined = undefined;
  /** 头部交互态：键为控件标识（selector / split / wrap / openFile / close），仅驱动对应元素的底色与墨色。 */
  @State private hoveredTool: string = '';
  @State private focusedTool: string = '';
  @State private fileMenuOpen: boolean = false;
  private loadedKey: string = '';
  private loadedDiffHost?: DesktopHostActions;
  private loadedDiffGeneration?: RpcCancellation;
  private loadedApplied?: DesktopChangeTarget;
  private readonly rows: DiffRows = new DiffRows();
  private revision: number = 0;
  /** 最近一次已播报的 diff 状态文案，避免同一状态重复播报（FileDiff.tsx:147 role="status"）。 */
  private announcedDiff: string = '';

  private diffAnnounce(message: string, urgent: boolean): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(
        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  /** FileDiff.tsx:147-150：加载 / 缺失 / 失败进入时播报一次（失败立即播报，其余不打断）。 */
  private syncDiffAnnouncement(): void {
    const copy = this.diffCopy();
    let message = '';
    let urgent = false;
    if (this.loading) {
      message = copy.loading;
    } else if (this.missing) {
      message = copy.missing;
    } else if (this.error) {
      message = copy.error;
      urgent = true;
    }
    if (message === '') {
      this.announcedDiff = '';
      return;
    }
    if (message === this.announcedDiff) { return; }
    this.announcedDiff = message;
    this.diffAnnounce(message, urgent);
  }

  aboutToAppear(): void { this.onTarget(); }
  aboutToDisappear(): void {
    this.revision++;
    this.tokenGeneration++;
    this.leftHighlighter?.reset();
    this.rightHighlighter?.reset();
  }

  private onTarget(): void {
    if (!this.shown) { return; }
    const target = this.target;
    const location = this.changeLocation;
    if (target !== undefined) {
      const matching: boolean = location === undefined || location.sequence === target.sequence;
      this.applyView(target, matching ? location : undefined);
      return;
    }
    if (location !== undefined && (this.restored === undefined || this.restored.sequence !== location.sequence ||
      this.restored.sessionId !== this.sessionId)) {
      this.restore(location);
      return;
    }
    if (location !== undefined && this.restored !== undefined) {
      this.applyView(this.restored, location);
    }
  }

  private resolvedTarget(): DesktopChangeTarget | undefined {
    const restored = this.restored;
    return this.target ?? (restored !== undefined && restored.sessionId === this.sessionId &&
      restored.sequence === this.changeLocation?.sequence ? restored : undefined);
  }

  private isReviewed(target: DesktopChangeTarget): boolean {
    return target.summary.applied !== true && target.sequence >= 0;
  }

  private targetKey(target: DesktopChangeTarget): string {
    return target.sessionId + ':' + String(target.sequence);
  }

  private applyView(target: DesktopChangeTarget, location: DesktopChangeLocation | undefined): void {
    const reviewed: boolean = this.isReviewed(target);
    const source: DesktopChangeLocation = reviewed ? location ?? target : target;
    const index: number = target.summary.files[source.index] !== undefined ? source.index : 0;
    const split: boolean = reviewed ? source.split !== false : target.split === true;
    const wrap: boolean = reviewed ? source.wrap === true : target.wrap === true;
    const key: string = this.targetKey(target);
    const host = reviewed ? this.host : undefined;
    const generation = host?.changeDiffGeneration();
    const targetChanged: boolean = key !== this.loadedKey || (!reviewed && this.loadedApplied !== target) ||
      this.loadedDiffHost !== host || this.loadedDiffGeneration !== generation;
    const indexChanged: boolean = this.selected !== index;
    const splitChanged: boolean = this.split !== split;
    const wrapChanged: boolean = this.wrap !== wrap;
    this.loadedKey = key;
    this.loadedDiffHost = host;
    this.loadedDiffGeneration = generation;
    this.loadedApplied = reviewed ? undefined : target;
    if (splitChanged) { this.split = split; }
    if (wrapChanged) { this.wrap = wrap; }
    if (splitChanged) { this.updateRows(); }
    if (targetChanged || indexChanged) { this.select(index); }
  }

  private async restore(location: DesktopChangeLocation): Promise<void> {
    const revision = ++this.revision;
    const sessionId = this.sessionId;
    this.loading = true;
    this.error = false;
    this.syncDiffAnnouncement();
    const summary = await this.host?.changeSummary(sessionId, location.sequence);
    const current = this.changeLocation;
    if (revision !== this.revision || this.target !== undefined || sessionId !== this.sessionId ||
      current === undefined || current.sequence !== location.sequence) { return; }
    if (summary === undefined || summary.files.length === 0) {
      this.error = true;
      this.loading = false;
      this.syncDiffAnnouncement();
      return;
    }
    const target: DesktopChangeTarget = { sessionId: sessionId, sequence: current.sequence, summary: summary,
      index: current.index, split: current.split, wrap: current.wrap };
    this.restored = target;
    this.loadedKey = '';
    this.applyView(target, current);
  }

  private retry(): void {
    if (this.resolvedTarget() !== undefined) {
      this.select(this.selected);
    } else if (this.changeLocation !== undefined) {
      this.restore(this.changeLocation);
    }
  }

  private publishView(): void {
    if (!this.shown) { return; }
    const target = this.resolvedTarget();
    if (target === undefined || !this.isReviewed(target)) { return; }
    const location: DesktopChangeLocation = { sequence: target.sequence, index: this.selected,
      split: this.split, wrap: this.wrap };
    this.onViewChange(target.sessionId, location);
  }

  private selectedFile(): DesktopChangedFile | undefined {
    return this.resolvedTarget()?.summary.files[this.selected];
  }

  private fileOpenTarget(): DesktopChangeTarget | undefined {
    const target = this.resolvedTarget();
    if (target === undefined || target.summary.applied === true || !target.sessionId || target.sequence < 0 ||
      target.summary.files[this.selected] === undefined) { return undefined; }
    return target;
  }

  @Builder
  private FileOpenButton(target: DesktopChangeTarget | undefined) {
    if (target !== undefined) {
      DesktopArtifactFileOpenButton({
        host: this.host, sessionId: target.sessionId, sequence: target.sequence, index: this.selected,
        changed: true, locale: this.locale, shown: this.shown,
        scope: 'changed-' + target.sequence + '-' + this.selected
      })
    }
  }

  private reviewCopy(): DesktopChangesReviewCopy {
    return desktopChangesReviewCopy(this.locale);
  }

  private reviewTitle(): string {
    const turn = this.resolvedTarget()?.summary.turn;
    const copy = this.reviewCopy();
    return turn === undefined ? copy.title : copy.turnTitle.replace('{turn}', String(turn));
  }

  private fileStatus(file: DesktopChangedFile | undefined): string {
    const copy = this.reviewCopy();
    return file?.binary ? copy.binary : file?.oversized ? copy.oversized : '';
  }

  private fileOptions(): MenuElement[] {
    const target = this.resolvedTarget();
    return target?.summary.files.map((file: DesktopChangedFile, index: number): MenuElement => {
      const status = this.fileStatus(file);
      const counts = status || (target.summary.applied ? '' :
        desktopChangesReviewCount(file.added, true) + ' ' + desktopChangesReviewCount(file.deleted, false));
      return { value: (this.selected === index ? '✓ ' : '') + file.display + (counts ? '   ' + counts : ''),
        action: (): void => {
          if (index !== this.selected) { this.select(index); this.publishView(); }
        } };
    }) ?? [];
  }

  private async select(index: number): Promise<void> {
    const revision = ++this.revision;
    const target = this.resolvedTarget();
    const host = this.host;
    const file = target?.summary.files[index];
    if (target === undefined || host === undefined || file === undefined) {
      return;
    }
    this.selected = index;
    this.diff = undefined;
    this.missing = false;
    this.error = false;
    if (target.summary.applied === true) {
      this.loading = false;
      this.diff = desktopAppliedDiff(file);
      this.updateRows();
      this.syncDiffAnnouncement();
      return;
    }
    this.loading = true;
    this.syncDiffAnnouncement();
    const generation = host.changeDiffGeneration();
    const result = await host.changeDiff(target.sessionId, target.sequence, index);
    if (revision !== this.revision) { return; }
    this.loading = false;
    if (this.host !== host || host.changeDiffGeneration() !== generation) {
      this.error = true;
      this.syncDiffAnnouncement();
      return;
    }
    this.missing = result.missing;
    this.diff = result.diff;
    this.error = !this.missing && this.diff === undefined;
    this.updateRows();
    this.syncDiffAnnouncement();
  }

  private updateRows(): void {
    const sideBySide = this.split && this.diff?.allowSplit === true;
    const rows = (sideBySide ? this.diff?.splitRows : this.diff?.rows) ?? [];
    let longest = 0;
    rows.forEach((row: DesktopDiffRow): void => {
      longest = Math.max(longest, row.left?.text.length ?? 0, row.right?.text.length ?? 0);
    });
    this.lineWidth = (sideBySide ? 2 : 1) * (longest * 8 + 77);
    // WebUI 的改动视图最多渲染 5000 行，超出给一条截断提示（FileDiff.tsx:14/230）；
    // 原生此前无限渲染，长 diff 会把列表条目数与测量成本一起推高。
    this.truncatedCount = rows.length > MAX_RENDERED_DIFF_LINES ? rows.length : 0;
    const rendered: DesktopDiffRow[] = this.truncatedCount > 0 ? rows.slice(0, MAX_RENDERED_DIFF_LINES) : rows;
    this.rows.reset(rendered);
    this.highlightRows(rendered);
  }

  private isDarkTheme(): boolean {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) { return false; }
  }

  private tokenColor(token: DesktopMarkdownCodeToken): ResourceColor {
    return (this.darkCode ? token.dark : token.light) || $r('sys.color.font_primary');
  }

  private tokensFor(rowId: number, side: string): DesktopMarkdownCodeToken[] | undefined {
    const ordinal: number | undefined = (side === 'l' ? this.leftOrdinal : this.rightOrdinal).get(rowId);
    return ordinal === undefined ? undefined : this.lineTokens.get(side + ':' + ordinal);
  }

  /**
   * 给已渲染的 diff 行上色。
   *
   * 【为什么按"每一侧的序"取 token】高亮器一次吃一整篇文档、按行返回；而左右两栏是两份
   * 独立文档（旧文件 / 新文件），行号在两篇里各自连号。这里按出现顺序记 ordinal，
   * 渲染时用 row.id 反查，避免动 DesktopDiffCell/DesktopDiffRow 的公共结构。
   *
   * 【失败即纯文本】没有语法包 / 取不到 resourceManager 时什么都不做，面板保持原样。
   */
  private highlightRows(rows: DesktopDiffRow[]): void {
    const generation = ++this.tokenGeneration;
    this.lineTokens = new Map();
    this.leftOrdinal.clear();
    this.rightOrdinal.clear();
    const left: string[] = [];
    const right: string[] = [];
    rows.forEach((row: DesktopDiffRow): void => {
      if (row.left !== undefined) {
        this.leftOrdinal.set(row.id, left.length);
        left.push(row.left.text);
      }
      if (row.right !== undefined) {
        this.rightOrdinal.set(row.id, right.length);
        right.push(row.right.text);
      }
    });
    this.tokenEpoch++;
    const file = this.selectedFile();
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    if (file === undefined || manager === undefined || (left.length === 0 && right.length === 0)) { return; }
    const language = desktopFilePreviewCodeLanguage(file.path);
    if (language.length === 0) { return; }
    this.darkCode = this.isDarkTheme();
    const load = (path: string): Promise<Uint8Array> => manager.getRawFileContent(path);
    const leftHighlighter: DesktopMarkdownCodeHighlighter =
      this.leftHighlighter !== undefined ? this.leftHighlighter : createDesktopMarkdownCodeHighlighter(load);
    const rightHighlighter: DesktopMarkdownCodeHighlighter =
      this.rightHighlighter !== undefined ? this.rightHighlighter : createDesktopMarkdownCodeHighlighter(load);
    this.leftHighlighter = leftHighlighter;
    this.rightHighlighter = rightHighlighter;
    const apply = (target: DesktopMarkdownCodeHighlighter, doc: string[], side: string): void => {
      if (doc.length === 0) { return; }
      target.update(doc.join('\n'), language).then((tokens: DesktopMarkdownCodeToken[][] | undefined): void => {
        if (tokens === undefined || generation !== this.tokenGeneration) { return; }
        tokens.forEach((line: DesktopMarkdownCodeToken[], index: number): void => {
          this.lineTokens.set(side + ':' + index, line);
        });
        if (generation === this.tokenGeneration) { this.tokenEpoch++; }
      }).catch((): void => {});
    };
    apply(leftHighlighter, left, 'l');
    apply(rightHighlighter, right, 'r');
  }

  private openFile(): void {
    const file = this.selectedFile();
    const target = this.resolvedTarget();
    if (file !== undefined && target !== undefined) {
      this.onFile(desktopChangedPath(target.summary.cwd, file.path), desktopFileName(file.path), {
        sessionId: target.sessionId, sequence: target.sequence, summary: target.summary,
        index: this.selected, split: this.split, wrap: this.wrap
      });
    }
  }

  private diffCopy(): DesktopChangesDiffCopy {
    return desktopChangesDiffCopy(this.locale);
  }

  private diffNotice(notice?: DesktopDiffNotice): string {
    const copy = this.diffCopy();
    switch (notice) {
      case 'binary': return copy.binary;
      case 'oversized': return copy.oversized;
      case 'created': return copy.created;
      case 'deleted': return copy.deleted;
      case 'unchanged': return copy.unchanged;
      default: return '';
    }
  }

  private toolHovered(tool: string): boolean {
    return this.hoveredTool === tool || this.focusedTool === tool;
  }

  private setToolHover(tool: string, hovered: boolean): void {
    if (hovered) { this.hoveredTool = tool; }
    else if (this.hoveredTool === tool) { this.hoveredTool = ''; }
  }

  private setToolFocus(tool: string, focused: boolean): void {
    if (focused) { this.focusedTool = tool; }
    else if (this.focusedTool === tool) { this.focusedTool = ''; }
  }

  /** 文件选择器展开时保持 hover 底色（ReviewTab.module.css:6 的 aria-expanded 态）。 */
  private fileMenuOptions(): MenuOptions {
    const options: MenuOptions = desktopMenuOptions(Placement.BottomLeft);
    options.onAppear = (): void => { this.fileMenuOpen = true; };
    options.onDisappear = (): void => { this.fileMenuOpen = false; };
    return options;
  }

  private lineBackground(kind?: string): ResourceColor {
    return kind === '+' ? $r('app.color.desktop_diff_added') :
      kind === '-' ? $r('app.color.desktop_diff_deleted') : Color.Transparent;
  }

  /** 行号 gutter 底色（FileDiff.module.css:24-26 `.add/.del .number`）。 */
  private gutterBackground(kind?: string): ResourceColor {
    return kind === '+' ? $r('app.color.desktop_diff_added_gutter') :
      kind === '-' ? $r('app.color.desktop_diff_deleted_gutter') : Color.Transparent;
  }

  /** gutter 墨色（FileDiff.module.css:26-27）：增删行取 marker 色，context 保持 label-tertiary。 */
  private gutterInk(kind?: string): ResourceColor {
    return kind === '+' ? $r('app.color.desktop_diff_added_marker') :
      kind === '-' ? $r('app.color.desktop_diff_deleted_marker') : $r('sys.color.font_tertiary');
  }

  /** 符号列墨色（FileDiff.module.css:28 `.add/.del .sign`）。 */
  private signInk(kind?: string): ResourceColor {
    return kind === '+' ? $r('app.color.desktop_diff_added_marker') :
      kind === '-' ? $r('app.color.desktop_diff_deleted_marker') : $r('sys.color.font_secondary');
  }

  @Builder
  private Gutter(text: string, kind: string | undefined, width: number, marked: boolean) {
    Row() {
      Text(text).fontFamily(this.codeFamily).fontSize(Fs.MICRO).fontColor(this.gutterInk(kind))
        .width('100%').textAlign(TextAlign.End).padding({ right: 8 })
    }
    .width(width).alignSelf(ItemAlign.Stretch)
    .backgroundColor(this.gutterBackground(kind))
    .border({ width: { left: marked && (kind === '+' || kind === '-') ? 3 : 0 }, color: this.gutterInk(kind) })
  }

  @Builder
  private DiffCode(text: string, tokens?: DesktopMarkdownCodeToken[]) {
    if (tokens !== undefined && tokens.length > 0) {
      Text() {
        ForEach(tokens, (token: DesktopMarkdownCodeToken): void => {
          Span(token.text).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).fontColor(this.tokenColor(token))
            .fontStyle(token.fontStyle % 2 === 1 ? FontStyle.Italic : FontStyle.Normal)
            .fontWeight(token.fontStyle % 4 >= 2 ? FontWeight.Bold : FontWeight.Normal)
        }, (token: DesktopMarkdownCodeToken, index: number): string => index + ':' + token.text)
      }
      .width('100%').layoutWeight(1).copyOption(CopyOptions.LocalDevice)
      .wordBreak(this.wrap ? WordBreak.BREAK_ALL : WordBreak.NORMAL)
      .maxLines(this.wrap ? 1000 : 1)
    } else if (this.wrap) {
      Text(text).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).width('100%').layoutWeight(1)
        .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
    } else {
      Text(text).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).maxLines(1).layoutWeight(1).copyOption(CopyOptions.LocalDevice)
    }
  }

  @Builder
  private Side(cell: DesktopDiffCell | undefined, tokens: DesktopMarkdownCodeToken[] | undefined) {
    Row({ space: 3 }) {
      if (this.diff?.showNumbers) {
        this.Gutter(cell === undefined ? '' : String(cell.number), cell?.kind, 33, true)
      }
      Text(cell?.kind ?? '').fontFamily(this.codeFamily).fontSize(Fs.CAPTION).width(12).textAlign(TextAlign.Center)
        .fontColor(this.signInk(cell?.kind))
      this.DiffCode(cell?.text ?? '', tokens)
    }
    .padding({ left: 4, right: 7, top: 2, bottom: 2 }).alignItems(VerticalAlign.Top).layoutWeight(1)
    .backgroundColor(this.lineBackground(cell?.kind))
  }

  @Builder
  private DiffLine(row: DesktopDiffRow) {
    if (row.title) {
      // FileDiff.module.css:13-14：`.hunk{margin-bottom:8}` + `.hunkHeader{padding:4px 16px;color:label-tertiary}`，无灰底。
      Text(row.title).width('100%').fontFamily(this.codeFamily).fontSize(Fs.MICRO)
        .fontColor($r('app.color.desktop_surface_label_tertiary'))
        .padding({ left: 16, right: 16, top: 4, bottom: 4 })
        .margin({ top: 8 })
    } else if (this.split && this.diff?.allowSplit) {
      Row() {
        this.Side(row.left, this.tokensFor(row.id, 'l'))
        this.Side(row.right, this.tokensFor(row.id, 'r'))
      }
      .width('100%').alignItems(VerticalAlign.Top)
    } else {
      Row({ space: 3 }) {
        if (this.diff?.showNumbers) {
          this.Gutter(row.left === undefined ? '' : String(row.left.number),
            row.left?.kind ?? row.right?.kind, 31, true)
          this.Gutter(row.right === undefined ? '' : String(row.right.number),
            row.left?.kind ?? row.right?.kind, 31, false)
        }
        Text(row.left?.kind ?? row.right?.kind ?? '').fontFamily(this.codeFamily).fontSize(Fs.CAPTION).width(12)
          .fontColor(this.signInk(row.left?.kind ?? row.right?.kind))
        this.DiffCode(row.left?.text ?? row.right?.text ?? '',
          row.left !== undefined ? this.tokensFor(row.id, 'l') : this.tokensFor(row.id, 'r'))
      }
      .width('100%').padding({ left: 4, right: 6, top: 2, bottom: 2 }).alignItems(VerticalAlign.Top)
      .backgroundColor(this.lineBackground(row.left?.kind ?? row.right?.kind))
    }
  }

  build() {
    Column() {
      Row({ space: 6 }) {
        if (this.selectedFile() === undefined) {
          Text(this.reviewTitle()).layoutWeight(1).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        } else {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Text(this.selectedFile()?.display ?? '').fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
                .accessibilityLevel('no')
            }.width('100%')
          }
          .layoutWeight(1).height(28).borderRadius(Radius.S).padding({ left: 8, right: 6 }).id('desktopChangesFileSelector')
          .backgroundColor(this.fileMenuOpen || this.toolHovered('selector') ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.setToolHover('selector', hovered); })
          .onFocus((): void => { this.setToolFocus('selector', true); })
          .onBlur((): void => { this.setToolFocus('selector', false); })
          .accessibilityDescription(this.reviewCopy().selectFile)
          .bindMenu(this.fileOptions(), this.fileMenuOptions()).hoverEffect(HoverEffect.None).fontSize(Fs.CAPTION)
        }
        if (this.selectedFile() !== undefined && this.resolvedTarget()?.summary.applied !== true) {
          Row({ space: 6 }) {
            if (this.selectedFile()?.binary || this.selectedFile()?.oversized) {
              Text(this.fileStatus(this.selectedFile())).id('desktopReviewFileStatus').fontSize(Fs.CAPTION).maxLines(1)
                .fontColor($r('sys.color.font_tertiary'))
            } else {
              Text(desktopChangesReviewCount(this.selectedFile()?.added ?? 0, true)).id('desktopReviewAddedCount')
                .fontSize(Fs.CAPTION).fontFamily(this.codeFamily).fontColor($r('app.color.desktop_state_success_primary'))
              Text(desktopChangesReviewCount(this.selectedFile()?.deleted ?? 0, false)).id('desktopReviewDeletedCount')
                .fontSize(Fs.CAPTION).fontFamily(this.codeFamily).fontColor($r('app.color.desktop_state_error_primary'))
            }
          }
        }
        Row({ space: 2 }) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_right_split_pane')).width(15).height(15).supportSvg2(true)
              .colorFilter(this.toolHovered('split') && this.diff?.allowSplit === true ?
                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
              .rotate({ angle: this.split ? 0 : 90 })
              .draggable(false).accessibilityLevel('no')
          }
          .key('desktopDiffSplit').width(28).height(28).padding(6).borderRadius(Radius.S).enabled(this.diff?.allowSplit === true)
          .backgroundColor(this.toolHovered('split') && this.diff?.allowSplit === true ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .onHover((hovered: boolean): void => {
            if (this.diff?.allowSplit === true) { this.setToolHover('split', hovered); }
          })
          .onFocus((): void => { this.setToolFocus('split', true); })
          .onBlur((): void => { this.setToolFocus('split', false); })
          .accessibilityText(this.reviewCopy().splitName).accessibilitySelected(this.split)
          .accessibilityDescription(this.split ? this.reviewCopy().unifiedHint : this.reviewCopy().splitHint)
          .bindTips(this.split ? this.reviewCopy().unifiedHint : this.reviewCopy().splitHint, REVIEW_TOOL_TIPS)
          .onClick((): void => { this.split = !this.split; this.updateRows(); this.publishView(); }).hoverEffect(HoverEffect.None)
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.wrap ? $r('app.media.dsh_file_preview_nowrap') : $r('app.media.dsh_file_preview_wrap'))
              .width(15).height(15).supportSvg2(true)
              .colorFilter(this.toolHovered('wrap') ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
              .draggable(false).accessibilityLevel('no')
          }
          .key('desktopDiffWrap').width(28).height(28).padding(6).borderRadius(Radius.S)
          .backgroundColor(this.toolHovered('wrap') ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.setToolHover('wrap', hovered); })
          .onFocus((): void => { this.setToolFocus('wrap', true); })
          .onBlur((): void => { this.setToolFocus('wrap', false); })
          .accessibilityText(this.reviewCopy().wrapName).accessibilitySelected(this.wrap)
          .accessibilityDescription(this.wrap ? this.reviewCopy().nowrapHint : this.reviewCopy().wrapHint)
          .bindTips(this.wrap ? this.reviewCopy().nowrapHint : this.reviewCopy().wrapHint, REVIEW_TOOL_TIPS)
          .onClick((): void => { this.wrap = !this.wrap; this.publishView(); }).hoverEffect(HoverEffect.None)
          if (this.selectedFile() !== undefined) {
            Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image($r('app.media.dsh_cordis_inspect_outline')).width(15).height(15).supportSvg2(true)
                .colorFilter(this.toolHovered('openFile') ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
                .draggable(false).accessibilityLevel('no')
            }
            .id('desktopReviewOpenFile').width(28).height(28).padding(6).borderRadius(Radius.S)
            .backgroundColor(this.toolHovered('openFile') ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.setToolHover('openFile', hovered); })
            .onFocus((): void => { this.setToolFocus('openFile', true); })
            .onBlur((): void => { this.setToolFocus('openFile', false); })
            .accessibilityText(this.reviewCopy().openFileName.replace('{name}', this.selectedFile()?.display ?? ''))
            .accessibilityDescription(this.reviewCopy().openFileHint)
            .bindTips(this.reviewCopy().openFileHint, REVIEW_TOOL_TIPS)
            .onClick((): void => { this.openFile(); }).hoverEffect(HoverEffect.None)
          }
          this.FileOpenButton(this.fileOpenTarget())
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close_fill')).width(14).height(14).supportSvg2(true)
              .colorFilter(this.toolHovered('close') ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
              .draggable(false).accessibilityLevel('no')
          }.width(28).height(28).padding(6).borderRadius(Radius.S)
            .backgroundColor(this.toolHovered('close') ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.setToolHover('close', hovered); })
            .onFocus((): void => { this.setToolFocus('close', true); })
            .onBlur((): void => { this.setToolFocus('close', false); })
            .key('desktopCloseChanges').accessibilityText(this.reviewCopy().close).onClick(this.onClose).hoverEffect(HoverEffect.None)
        }
      }
      .width('100%').height(38).padding({ left: 8, right: 6 })
      .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_chrome_divider') })
      if (this.loading) {
        Row({ space: 12 }) {
          LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
          Text(this.diffCopy().loading).id('desktopReviewDiffLoading').fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary'))
        }.padding(16)
      } else if (this.missing || this.error) {
        Row({ space: 12 }) {
          Text(this.missing ? this.diffCopy().missing : this.diffCopy().error).fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary'))
            .id(this.missing ? 'desktopReviewDiffMissing' : 'desktopReviewDiffError')
          if (this.error) {
            Button(this.diffCopy().retry, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .id('desktopReviewDiffRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.retry(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
        }.padding(16)
      } else {
        if (this.diff?.notice !== undefined) {
          Text(this.diffNotice(this.diff?.notice)).id('desktopReviewDiffNotice')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%').padding(8)
        }
        if (this.truncatedCount > 0) {
          Text(this.diffCopy().truncated).id('desktopReviewDiffTruncated')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%').padding(8)
        }
        if (this.diff?.coarse === true) {
          Text(this.diffCopy().coarse).id('desktopReviewDiffCoarse')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%').padding(8)
        }
        Scroll() {
          List() {
            LazyForEach(this.rows, (row: DesktopDiffRow): void => {
              ListItem() { this.DiffLine(row) }
            }, (row: DesktopDiffRow): string => `${this.selected}:${this.split}:${row.id}:${this.tokenEpoch}`)
          }
          .width(this.wrap ? this.viewport : Math.max(this.viewport, this.lineWidth)).height('100%')
            .padding({ bottom: 16 })
        }
        .fadingEdge(true)
        .width('100%').layoutWeight(1).align(Alignment.TopStart).scrollable(ScrollDirection.Horizontal)
        .onAreaChange((_old: Area, area: Area): void => {
          const next = Number(area.width);
          if (next > 0 && next !== this.viewport) {
            this.viewport = next;
          }
        })
      }
    }
    .height('100%').width('100%').backgroundColor($r('app.color.workspace_canvas'))
    .border({ width: { left: 0.5 }, color: $r('app.color.desktop_chrome_divider') })
    // 标签页未显示时（宿主保留常驻）整棵改动树退出焦点/读屏。
    .enabled(this.shown)
    .hitTestBehavior(this.shown ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.shown ? 'auto' : 'no-hide-descendants')
  }
}
