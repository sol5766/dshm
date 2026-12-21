import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { LengthMetrics } from '@kit.ArkUI';
import { copyText } from 'platform';
import lazy { createDesktopMarkdownCodeHighlighter } from './DesktopMarkdownCodeClient';
import type { DesktopMarkdownCodeHighlighter, DesktopMarkdownCodeToken } from './DesktopMarkdownCodeEngine';
import { DesktopFileCodeMatch, desktopFileCodeFind, desktopFileCodeSource } from './DesktopFileCodePreviewModel';
import { DesktopFileCodeRegexOutcome, DesktopFileCodeRegexSearch } from './DesktopFileCodeRegexSearch';
import { desktopFocusBox } from './DesktopFocus';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { Fs, HarmonyColor, Radius } from 'appstate';

const CODE_SIZE: number = 13;
const CODE_LINE: number = 20;
const FIND_PANEL_WIDTH: number = 400;
const FIND_FOCUS_RETRY_MS: number = 35;
const FIND_REGEX_DEBOUNCE_MS: number = 150;
let desktopFileCodePreviewSerial: number = 0;

interface DesktopFileCodeRow {
  key: string;
  number: number;
  text: string;
  tokens?: DesktopMarkdownCodeToken[];
  findRanges: DesktopFileCodeMatch[];
  findActiveStart: number;
  findActiveEnd: number;
}

interface DesktopFileCodeSegment {
  key: string;
  text: string;
  token?: DesktopMarkdownCodeToken;
  match: number;
}

class DesktopFileCodeData implements IDataSource {
  private rows: DesktopFileCodeRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): DesktopFileCodeRow { return this.rows[index]; }

  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((candidate: DataChangeListener): boolean => candidate !== listener);
  }

  reset(rows: DesktopFileCodeRow[]): void {
    this.rows = rows;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }

  /**
   * 尾部追加：续读时不重载整个列表，滚动位置才不会被拉回顶部。
   * 逐条 onDataAdd 让 LazyForEach 只补新增的窗口。
   */
  append(rows: DesktopFileCodeRow[]): void {
    if (rows.length === 0) { return; }
    const start = this.rows.length;
    this.rows = this.rows.concat(rows);
    for (let index = 0; index < rows.length; index++) {
      const at = start + index;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataAdd(at); });
    }
  }

  colors(lines: DesktopMarkdownCodeToken[][]): void {
    this.rows.forEach((row: DesktopFileCodeRow, index: number): void => {
      const tokens = lines[index];
      if (!tokens?.length) { return; }
      row.tokens = tokens;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataChange(index); });
    });
  }

  setFind(index: number, ranges: DesktopFileCodeMatch[], activeStart: number, activeEnd: number): void {
    const row: DesktopFileCodeRow | undefined = this.rows[index];
    if (row === undefined) { return; }
    row.findRanges = ranges;
    row.findActiveStart = activeStart;
    row.findActiveEnd = activeEnd;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataChange(index); });
  }
}

@Component
export struct DesktopFileCodePreview {
  @Prop @Watch('refresh') source: string = '';
  @Prop @Watch('refresh') language: string = '';
  @Prop @Watch('refresh') firstLine: number = 1;
  @Prop @Watch('refresh') ownerKey: string = '';
  @Prop @Watch('refresh') shown: boolean = true;
  @Prop wrap: boolean = true;
  @Prop @Watch('refresh') codeFamily: string = 'monospace';
  /** 加载页之外是否还有未载入内容：查找结果只覆盖已载入源码，需要如实提示。 */
  @Prop hasMore: boolean = false;
  /** 滚到列表末尾时通知宿主继续取下一页（WebUI TextPreview 的"滚到底自动续读"，本轮先做续读触发本身）。 */
  onReachEnd: () => void = (): void => {};
  /** 1-based source line to reveal; `targetToken` re-triggers the jump for a repeated request. */
  @Prop @Watch('jumpToTarget') targetLine: number = 0;
  @Prop @Watch('jumpToTarget') targetToken: number = 0;

  @State private markedLine: number = 0;
  @State private markHighlight: boolean = false;

  @State private copied: boolean = false;
  @State private copyFailed: boolean = false;
  @State private copyHovered: boolean = false;
  @State private findOpen: boolean = false;
  @State private findQuery: string = '';
  @State private findMatchCase: boolean = false;
  @State private findWholeWord: boolean = false;
  @State private findRegexp: boolean = false;
  @State private findRegexState: string = 'idle';
  @State private findIndex: number = 0;
  @State private findCount: number = 0;
  @State private findTruncated: boolean = false;
  @State private findHover: string = '';
  @State private findButtonHovered: boolean = false;
  @State private viewWidth: number = 0;
  @State private codeWidth: number = 0;
  @State private numberWidth: number = 22;
  private readonly data: DesktopFileCodeData = new DesktopFileCodeData();
  private readonly vertical: Scroller = new Scroller();
  private readonly horizontal: Scroller = new Scroller();
  private highlighter?: DesktopMarkdownCodeHighlighter;
  private generation: number = 0;
  private mounted: boolean = false;
  private darkCode: boolean = false;
  private copyTimer: number = -1;
  /** 上一次渲染用的正文/首行/语言：三者一致且新正文以旧正文开头时才走追加。 */
  private lastSource: string = '';
  private lastFirstLine: number = 0;
  private lastLanguage: string = '';
  private lastOwnerKey: string = '';
  private lastCodeFamily: string = '';
  /** 当前这次渲染的着色已完成，或确认无可着色内容；取消/失败/隐藏时保持 false 以便重试。 */
  private highlightSettled: boolean = false;
  private jumpTimer: number = -1;
  private markTimer: number = -1;
  private focusBase: string = '';
  private findComposing: boolean = false;
  private findMatches: DesktopFileCodeMatch[] = [];
  private findRowRanges: Map<number, DesktopFileCodeMatch[]> = new Map<number, DesktopFileCodeMatch[]>();
  private findRevision: number = 0;
  private findSearchSerial: number = 0;
  private findInputTimer: number = -1;
  private readonly regexSearch: DesktopFileCodeRegexSearch = new DesktopFileCodeRegexSearch();
  private findScrollTimer: number = -1;
  private findOwnerKey: string = '';
  private lastFocusKey: string = '';
  private findReturnKey: string = 'toggle';

  aboutToAppear(): void {
    this.mounted = true;
    this.focusBase = 'desktopFileCodePreview-' + (++desktopFileCodePreviewSerial);
    this.refresh();
    this.jumpToTarget();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.generation++;
    this.findRevision++;
    this.invalidateFindSearch();
    this.findRegexState = 'idle';
    clearTimeout(this.findScrollTimer);
    this.findScrollTimer = -1;
    this.highlighter?.reset();
    clearTimeout(this.copyTimer);
    clearTimeout(this.jumpTimer);
    clearTimeout(this.markTimer);
  }

  /**
   * Scroll a `path:line` navigation into view and flash the line.
   * WebUI TextPreview.tsx:173-175 的 scrollToLine + markLine：只认已加载的行，
   * 行不在当前页时由面板负责换页，这里不改页。
   */
  private jumpToTarget(): void {
    if (!this.mounted || !this.shown || this.targetLine <= 0) { return; }
    const index = this.targetLine - this.firstLine;
    if (index < 0) { return; }
    clearTimeout(this.jumpTimer);
    // 等数据源重置后的第一帧建出行，再滚动到该行。
    this.jumpTimer = setTimeout((): void => {
      this.jumpTimer = -1;
      if (!this.mounted || !this.shown) { return; }
      // WebUI text/lines.ts:46-54 把目标行滚到滚动口顶部，不做居中。
      try { this.vertical.scrollToIndex(index, true, ScrollAlign.START); } catch (_) {}
      this.markLine(this.targetLine);
    }, 40);
  }

  /** 2s 渐隐高亮，节奏对齐 WebUI `line-mark-fade`（前 30% 保持，再淡出）。 */
  private markLine(line: number): void {
    clearTimeout(this.markTimer);
    this.markedLine = line;
    this.markHighlight = true;
    this.markTimer = setTimeout((): void => {
      // WebUI TextPreview.module.css:150-162 的 line-mark-fade 是 600ms 保持 + 1400ms 淡出。
      this.getUIContext().animateTo({ duration: 1400, curve: Curve.EaseIn }, (): void => { this.markHighlight = false; });
      this.markTimer = setTimeout((): void => {
        this.markTimer = -1;
        if (this.mounted) { this.markedLine = 0; }
      }, 1400);
    }, 600);
  }

  private isDark(): boolean {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) { return false; }
  }

  private syncFindOwner(): void {
    if (this.findOwnerKey === this.ownerKey) { return; }
    this.findOwnerKey = this.ownerKey;
    if (this.findOpen || this.findQuery.length > 0 || this.findMatches.length > 0) {
      this.resetFindForOwner();
    }
  }

  private resetFindForOwner(): void {
    this.findRevision++;
    this.invalidateFindSearch();
    this.findRegexState = 'idle';
    clearTimeout(this.findScrollTimer);
    this.findScrollTimer = -1;
    this.findOpen = false;
    this.findQuery = '';
    this.findComposing = false;
    this.findHover = '';
    this.findMatches = [];
    this.findTruncated = false;
    this.findCount = 0;
    this.findIndex = 0;
    this.findRowRanges.clear();
  }

  private refresh(): void {
    if (!this.mounted) { return; }
    this.syncFindOwner();
    const generation = ++this.generation;
    this.highlighter?.reset();
    clearTimeout(this.copyTimer);
    this.copied = false;
    this.copyFailed = false;
    if (!this.shown) {
      if (this.findOpen) { this.closeFind(false); }
      this.invalidateFindSearch();
      this.findRegexState = 'idle';
      this.copyHovered = false;
      this.findButtonHovered = false;
      return;
    }
    const code = desktopFileCodeSource(this.source);
    const dark = this.isDark();
    if (this.highlightSettled && this.lastOwnerKey === this.ownerKey && this.lastSource === code &&
      this.lastFirstLine === this.firstLine && this.lastLanguage === this.language &&
      this.lastCodeFamily === this.codeFamily && this.darkCode === dark) {
      if (this.findOpen && this.findRegexp && this.findRegexState === 'searching') {
        this.recomputeFind(false, false);
      }
      return;
    }
    this.highlightSettled = false;
    const lines = code.split('\n');
    let longest = '';
    const rows = lines.map((line: string, index: number): DesktopFileCodeRow => {
      if (line.length > longest.length) { longest = line; }
      const number = this.firstLine + index;
      return { key: generation + ':' + number, number: number, text: line, findRanges: [],
        findActiveStart: -1, findActiveEnd: -1 };
    });
    const ui = this.getUIContext();
    const measure = ui.getMeasureUtils();
    this.numberWidth = Math.max(2, String(this.firstLine + rows.length - 1).length) * 9;
    this.codeWidth = Math.ceil(ui.px2vp(measure.measureText({ textContent: longest,
      fontFamily: this.codeFamily, fontSize: CODE_SIZE }))) + this.numberWidth + 48;
    const continuing: boolean = this.lastOwnerKey === this.ownerKey && this.lastSource.length > 0 &&
      this.lastFirstLine === this.firstLine &&
      this.lastLanguage === this.language && code.startsWith(this.lastSource);
    if (continuing) {
      this.data.append(rows.slice(this.lastSource.split('\n').length));
    } else {
      this.data.reset(rows);
      this.findRowRanges.clear();
    }
    this.lastSource = code;
    this.lastFirstLine = this.firstLine;
    this.lastLanguage = this.language;
    this.lastOwnerKey = this.ownerKey;
    this.lastCodeFamily = this.codeFamily;
    this.darkCode = dark;
    if (this.findOpen) {
      // 续读追加时刷新命中并保留同一当前 match；不触碰 R176 着色缓存/测量。
      this.recomputeFind(true, false);
    }
    const manager = ui.getHostContext()?.resourceManager;
    if (!code || !this.language) {
      this.highlightSettled = true;
      return;
    }
    if (manager === undefined) { return; }
    const highlighter = this.highlighter ?? createDesktopMarkdownCodeHighlighter(
      (path: string): Promise<Uint8Array> => manager.getRawFileContent(path));
    this.highlighter = highlighter;
    highlighter.update(code, this.language).then((tokens: DesktopMarkdownCodeToken[][] | undefined): void => {
      if (this.mounted && this.shown && generation === this.generation && tokens !== undefined) {
        this.data.colors(tokens);
        this.highlightSettled = true;
      }
    }).catch((): void => {});
  }

  private tokenColor(token: DesktopMarkdownCodeToken): ResourceColor {
    return (this.darkCode ? token.dark : token.light) || $r('sys.color.font_primary');
  }

  private findInputId(): string { return this.focusBase + '-find-input'; }
  private findToggleId(): string { return this.focusBase + '-find-toggle'; }
  private findCaseId(): string { return this.focusBase + '-find-case'; }
  private findWordId(): string { return this.focusBase + '-find-word'; }
  private findRegexpId(): string { return this.focusBase + '-find-regexp'; }
  private findPrevId(): string { return this.focusBase + '-find-prev'; }
  private findNextId(): string { return this.focusBase + '-find-next'; }
  private findCloseId(): string { return this.focusBase + '-find-close'; }
  private copyButtonId(): string { return this.focusBase + '-copy'; }

  private focusFindLater(id: string, revision: number, owner: string, wantOpen: boolean): void {
    const focus = (retry: boolean): void => {
      if (!this.mounted || !this.shown || this.findRevision !== revision || this.ownerKey !== owner ||
        this.findOpen !== wantOpen) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        if (retry) { setTimeout((): void => { focus(false); }, FIND_FOCUS_RETRY_MS); }
      }
    };
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => { focus(true); }));
  }

  private openFind(returnKey: string): void {
    if (!this.mounted || !this.shown) { return; }
    const owner = this.ownerKey;
    if (this.findOpen) {
      const revision = ++this.findRevision;
      this.focusFindLater(this.findInputId(), revision, owner, true);
      return;
    }
    this.findReturnKey = returnKey;
    this.findOpen = true;
    this.findComposing = false;
    const revision = ++this.findRevision;
    this.recomputeFind(false, true);
    this.focusFindLater(this.findInputId(), revision, owner, true);
  }

  private openFindFromShortcut(): void {
    if (this.findOpen) {
      const revision = ++this.findRevision;
      this.focusFindLater(this.findInputId(), revision, this.ownerKey, true);
      return;
    }
    this.openFind(this.lastFocusKey === 'copy' ? 'copy' : 'toggle');
  }

  private toggleFind(): void {
    if (!this.mounted || !this.shown) { return; }
    if (this.findOpen) {
      this.closeFind(true);
      return;
    }
    this.openFind('toggle');
  }

  private closeFind(restoreFocus: boolean): void {
    if (!this.findOpen) { return; }
    const owner = this.ownerKey;
    const revision = ++this.findRevision;
    this.invalidateFindSearch();
    this.findRegexState = 'idle';
    clearTimeout(this.findScrollTimer);
    this.findScrollTimer = -1;
    this.findOpen = false;
    this.findComposing = false;
    this.findHover = '';
    this.findMatches = [];
    this.findTruncated = false;
    this.findCount = 0;
    this.findIndex = 0;
    this.applyFindHighlights();
    if (!restoreFocus || !this.mounted || !this.shown || owner !== this.ownerKey) { return; }
    const target = this.findReturnKey === 'copy' ? this.copyButtonId() : this.findToggleId();
    this.focusFindLater(target, revision, owner, false);
  }

  private changeFindQuery(value: string, preview?: PreviewText): void {
    this.findComposing = (preview?.value.length ?? 0) > 0;
    this.findQuery = value;
    if (!this.findOpen) { return; }
    if (this.findComposing) {
      if (this.findRegexp) {
        this.invalidateFindSearch();
        this.findRegexState = 'idle';
        this.findMatches = [];
        this.findTruncated = false;
        this.findCount = 0;
        this.findIndex = 0;
        this.applyFindHighlights();
      }
      return;
    }
    this.recomputeFind(false, true, this.findRegexp);
  }

  private toggleFindRegexp(): void {
    this.findRegexp = !this.findRegexp;
    this.recomputeFind(false, true);
  }

  private toggleFindMatchCase(): void {
    this.findMatchCase = !this.findMatchCase;
    this.recomputeFind(false, true);
  }

  private toggleFindWholeWord(): void {
    this.findWholeWord = !this.findWholeWord;
    this.recomputeFind(false, true);
  }

  private findInputKey(event: KeyEvent): boolean {
    if (!this.findOpen || !this.mounted || !this.shown || event.type !== KeyType.Down || event.metaKey === 1) {
      return false;
    }
    const ctrl = event.getModifierKeyState?.(['Ctrl']) === true;
    const alt = event.getModifierKeyState?.(['Alt']) === true;
    if (ctrl && !alt && event.getModifierKeyState?.(['Shift']) !== true && event.keyCode === KeyCode.KEYCODE_F) {
      event.stopPropagation();
      const revision = ++this.findRevision;
      this.focusFindLater(this.findInputId(), revision, this.ownerKey, true);
      return true;
    }
    if (this.findComposing) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE && !ctrl && !alt) {
      event.stopPropagation();
      this.closeFind(true);
      return true;
    }
    if ((event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER) &&
      !ctrl && !alt) {
      event.stopPropagation();
      const shift = event.getModifierKeyState?.(['Shift']) === true;
      this.stepFind(shift ? -1 : 1);
      return true;
    }
    return false;
  }

  private previewKey(event: KeyEvent): boolean {
    if (!this.mounted || !this.shown || event.type !== KeyType.Down || event.metaKey === 1) { return false; }
    const ctrl = event.getModifierKeyState?.(['Ctrl']) === true;
    const alt = event.getModifierKeyState?.(['Alt']) === true;
    if (ctrl && !alt && event.getModifierKeyState?.(['Shift']) !== true && event.keyCode === KeyCode.KEYCODE_F) {
      event.stopPropagation();
      this.openFindFromShortcut();
      return true;
    }
    if (this.findOpen && event.keyCode === KeyCode.KEYCODE_ESCAPE && !ctrl && !alt && !this.findComposing) {
      event.stopPropagation();
      this.closeFind(true);
      return true;
    }
    return false;
  }

  private stepFind(delta: number): void {
    if (!this.findOpen || this.findMatches.length === 0) { return; }
    const count = this.findMatches.length;
    let next = (this.findIndex + delta) % count;
    if (next < 0) { next += count; }
    this.findIndex = next;
    this.applyFindHighlights();
    this.revealActiveMatch();
  }

  private revealActiveMatch(): void {
    if (!this.findOpen || this.findIndex < 0 || this.findIndex >= this.findMatches.length) { return; }
    const match = this.findMatches[this.findIndex];
    const owner = this.ownerKey;
    const revision = this.findRevision;
    const generation = this.generation;
    clearTimeout(this.findScrollTimer);
    this.findScrollTimer = setTimeout((): void => {
      this.findScrollTimer = -1;
      if (!this.mounted || !this.shown || !this.findOpen || this.ownerKey !== owner ||
        this.findRevision !== revision || this.generation !== generation) { return; }
      try { this.vertical.scrollToIndex(match.row, true, ScrollAlign.CENTER); } catch (_) {}
    }, 0);
  }

  private matchIndexIn(matches: DesktopFileCodeMatch[], target: DesktopFileCodeMatch): number {
    const targetEndRow = target.endRow ?? target.row;
    for (let index = 0; index < matches.length; index++) {
      const match = matches[index];
      const endRow = match.endRow ?? match.row;
      if (match.row === target.row && match.start === target.start && match.end === target.end &&
        endRow === targetEndRow) {
        return index;
      }
    }
    return -1;
  }

  private invalidateFindSearch(): number {
    this.findSearchSerial++;
    clearTimeout(this.findInputTimer);
    this.findInputTimer = -1;
    this.regexSearch.cancel();
    return this.findSearchSerial;
  }

  private isCurrentRegexSearch(serial: number, owner: string, generation: number, query: string,
    matchCase: boolean, wholeWord: boolean): boolean {
    return this.mounted && this.shown && this.findOpen && this.findRegexp &&
      this.findSearchSerial === serial && this.ownerKey === owner && this.generation === generation &&
      this.findQuery === query && this.findMatchCase === matchCase && this.findWholeWord === wholeWord;
  }

  private scheduleRegexFind(query: string, previous: DesktopFileCodeMatch | undefined, revealActive: boolean,
    debounce: boolean): void {
    const serial = this.invalidateFindSearch();
    this.findMatches = [];
    this.findTruncated = false;
    this.findCount = 0;
    this.findIndex = 0;
    this.findRegexState = 'searching';
    this.applyFindHighlights();
    const owner = this.ownerKey;
    const generation = this.generation;
    const source = this.source;
    const matchCase = this.findMatchCase;
    const wholeWord = this.findWholeWord;
    const run = (): void => {
      this.findInputTimer = -1;
      if (!this.isCurrentRegexSearch(serial, owner, generation, query, matchCase, wholeWord)) { return; }
      this.regexSearch.run(source, query, matchCase, wholeWord,
        (outcome: DesktopFileCodeRegexOutcome): void => {
          this.finishRegexFind(outcome, serial, owner, generation, query, matchCase, wholeWord,
            previous, revealActive);
        });
    };
    if (debounce) {
      this.findInputTimer = setTimeout((): void => { run(); }, FIND_REGEX_DEBOUNCE_MS);
    } else {
      run();
    }
  }

  private finishRegexFind(outcome: DesktopFileCodeRegexOutcome, serial: number, owner: string,
    generation: number, query: string, matchCase: boolean, wholeWord: boolean,
    previous: DesktopFileCodeMatch | undefined, revealActive: boolean): void {
    if (!this.isCurrentRegexSearch(serial, owner, generation, query, matchCase, wholeWord)) { return; }
    this.findRegexState = outcome.status;
    if (outcome.status !== 'ok') {
      this.findMatches = [];
      this.findTruncated = false;
      this.findCount = 0;
      this.findIndex = 0;
      this.applyFindHighlights();
      return;
    }
    this.findMatches = outcome.matches;
    this.findTruncated = outcome.truncated;
    this.findCount = outcome.matches.length;
    if (this.findCount === 0) {
      this.findIndex = 0;
      this.applyFindHighlights();
      return;
    }
    let nextIndex = 0;
    if (previous !== undefined) {
      const found = this.matchIndexIn(outcome.matches, previous);
      if (found >= 0) { nextIndex = found; }
    }
    if (nextIndex < 0 || nextIndex >= this.findCount) { nextIndex = 0; }
    this.findIndex = nextIndex;
    this.applyFindHighlights();
    if (revealActive) { this.revealActiveMatch(); }
  }

  private recomputeFind(preserveActive: boolean, revealActive: boolean, debounce: boolean = false): void {
    if (!this.mounted || !this.shown) { return; }
    let previous: DesktopFileCodeMatch | undefined = undefined;
    if (preserveActive && this.findIndex >= 0 && this.findIndex < this.findMatches.length) {
      previous = this.findMatches[this.findIndex];
    }
    const query = this.findQuery;
    if (!this.findOpen || query.length === 0) {
      this.invalidateFindSearch();
      this.findRegexState = 'idle';
      this.findMatches = [];
      this.findTruncated = false;
      this.findCount = 0;
      this.findIndex = 0;
      this.applyFindHighlights();
      return;
    }
    if (this.findRegexp) {
      this.scheduleRegexFind(query, previous, revealActive, debounce);
      return;
    }
    this.invalidateFindSearch();
    this.findRegexState = 'idle';
    const result = desktopFileCodeFind(this.source, query,
      this.findMatchCase, this.findWholeWord);
    this.findMatches = result.matches;
    this.findTruncated = result.truncated;
    this.findCount = result.matches.length;
    if (this.findCount === 0) {
      this.findIndex = 0;
      this.applyFindHighlights();
      return;
    }
    let nextIndex = 0;
    if (previous !== undefined) {
      const found = this.matchIndexIn(result.matches, previous);
      if (found >= 0) { nextIndex = found; }
    }
    if (nextIndex < 0 || nextIndex >= this.findCount) { nextIndex = 0; }
    this.findIndex = nextIndex;
    this.applyFindHighlights();
    if (revealActive) { this.revealActiveMatch(); }
  }

  private sameRanges(left: DesktopFileCodeMatch[], right: DesktopFileCodeMatch[]): boolean {
    if (left.length !== right.length) { return false; }
    for (let index = 0; index < left.length; index++) {
      const a = left[index];
      const b = right[index];
      if (a.row !== b.row || a.start !== b.start || a.end !== b.end) { return false; }
    }
    return true;
  }

  private rowLength(row: number): number {
    const rowCount = this.data.totalCount();
    if (row < 0 || row >= rowCount) { return 0; }
    return this.data.getData(row).text.length;
  }

  private displayPart(row: number, start: number, end: number, lineLength: number): DesktopFileCodeMatch {
    let left = Math.max(0, Math.min(start, lineLength));
    let right = Math.max(left, Math.min(end, lineLength));
    if (right <= left) {
      if (lineLength <= 0) {
        left = 0;
        right = 1;
      } else if (left >= lineLength) {
        left = lineLength - 1;
        right = lineLength;
      } else {
        right = left + 1;
      }
    }
    const part: DesktopFileCodeMatch = { row: row, start: left, end: right };
    return part;
  }

  /** 跨行结果按行拆成高亮子段；零宽结果展开为一个字符/占位符，保证可导航且可见。 */
  private displayParts(match: DesktopFileCodeMatch, rowCount: number): DesktopFileCodeMatch[] {
    const parts: DesktopFileCodeMatch[] = [];
    const endRow = match.endRow ?? match.row;
    if (endRow <= match.row) {
      if (match.row < 0 || match.row >= rowCount) { return parts; }
      const lineLength = this.rowLength(match.row);
      parts.push(this.displayPart(match.row, match.start, match.end, lineLength));
      return parts;
    }
    const lastRow = Math.min(endRow, rowCount - 1);
    for (let row = Math.max(0, match.row); row <= lastRow; row++) {
      const lineLength = this.rowLength(row);
      let start = 0;
      let end = lineLength;
      if (row === match.row) { start = match.start; }
      if (row === endRow) { end = match.end; }
      parts.push(this.displayPart(row, start, end, lineLength));
    }
    return parts;
  }

  private applyFindHighlights(): void {
    const rowCount = this.data.totalCount();
    const nextRows: Map<number, DesktopFileCodeMatch[]> = new Map<number, DesktopFileCodeMatch[]>();
    for (const match of this.findMatches) {
      const parts = this.displayParts(match, rowCount);
      for (const part of parts) {
        if (part.row < 0 || part.row >= rowCount) { continue; }
        const ranges = nextRows.get(part.row);
        if (ranges === undefined) { nextRows.set(part.row, [part]); }
        else { ranges.push(part); }
      }
    }
    const activeByRow: Map<number, DesktopFileCodeMatch> = new Map<number, DesktopFileCodeMatch>();
    if (this.findOpen && this.findIndex >= 0 && this.findIndex < this.findMatches.length) {
      const activeParts = this.displayParts(this.findMatches[this.findIndex], rowCount);
      for (const part of activeParts) {
        if (part.row >= 0 && part.row < rowCount) { activeByRow.set(part.row, part); }
      }
    }
    const affected = new Set<number>();
    this.findRowRanges.forEach((_ranges: DesktopFileCodeMatch[], index: number): void => { affected.add(index); });
    nextRows.forEach((_ranges: DesktopFileCodeMatch[], index: number): void => { affected.add(index); });
    activeByRow.forEach((_part: DesktopFileCodeMatch, index: number): void => { affected.add(index); });
    affected.forEach((index: number): void => {
      if (index < 0 || index >= rowCount) { return; }
      const oldRanges: DesktopFileCodeMatch[] = this.findRowRanges.get(index) ?? [];
      const newRanges: DesktopFileCodeMatch[] = nextRows.get(index) ?? [];
      const row = this.data.getData(index);
      const active = activeByRow.get(index);
      const newStart = active === undefined ? -1 : active.start;
      const newEnd = active === undefined ? -1 : active.end;
      if (!this.sameRanges(oldRanges, newRanges) || row.findActiveStart !== newStart ||
        row.findActiveEnd !== newEnd) {
        this.data.setFind(index, newRanges, newStart, newEnd);
      }
    });
    this.findRowRanges = nextRows;
  }

  private findStatus(): ResourceStr {
    if (this.findQuery.length === 0) { return ''; }
    if (this.findRegexp) {
      if (this.findRegexState === 'searching') { return $r('app.string.desktop_source_find_searching'); }
      if (this.findRegexState === 'invalid') { return $r('app.string.desktop_source_find_invalid_regexp'); }
      if (this.findRegexState === 'timeout') { return $r('app.string.desktop_source_find_timeout'); }
      if (this.findRegexState === 'unavailable') { return $r('app.string.desktop_source_find_unavailable'); }
      if (this.findRegexState !== 'ok') { return ''; }
    }
    if (this.findCount === 0) { return $r('app.string.desktop_source_find_no_matches'); }
    return $r('app.string.desktop_source_find_count', this.findIndex + 1, this.findCount);
  }

  private segmentColor(segment: DesktopFileCodeSegment): ResourceColor {
    if (segment.match === 2) { return HarmonyColor.ON_BRAND_TEXT; }
    if (segment.token !== undefined) { return this.tokenColor(segment.token); }
    return $r('sys.color.font_primary');
  }

  private segmentFontStyle(segment: DesktopFileCodeSegment): FontStyle {
    return segment.token !== undefined && (segment.token.fontStyle & 1) !== 0 ? FontStyle.Italic : FontStyle.Normal;
  }

  private segmentFontWeight(segment: DesktopFileCodeSegment): FontWeight {
    return segment.token !== undefined && (segment.token.fontStyle & 2) !== 0 ? FontWeight.Bold : FontWeight.Normal;
  }

  private segmentBackground(segment: DesktopFileCodeSegment): TextBackgroundStyle {
    if (segment.match === 2) {
      return { color: $r('app.color.desktop_state_business_primary'), radius: 2 };
    }
    if (segment.match === 1) {
      return { color: $r('app.color.workspace_selection'), radius: 2 };
    }
    return { color: Color.Transparent, radius: 0 };
  }

  private lineSegments(line: DesktopFileCodeRow): DesktopFileCodeSegment[] {
    const tokens = line.tokens;
    if (tokens !== undefined && tokens.length > 0 && line.text.length > 0) {
      let total = 0;
      for (const token of tokens) { total += token.text.length; }
      if (total === line.text.length) {
        return this.tokenSegments(tokens, line.findRanges, line.findActiveStart, line.findActiveEnd);
      }
    }
    const text = line.text.length > 0 ? line.text : ' ';
    return this.plainSegments(text, line.findRanges, line.findActiveStart, line.findActiveEnd);
  }

  private plainSegments(text: string, ranges: DesktopFileCodeMatch[], activeStart: number,
    activeEnd: number): DesktopFileCodeSegment[] {
    const segments: DesktopFileCodeSegment[] = [];
    let cursor = 0;
    let rangeIndex = 0;
    while (cursor < text.length) {
      while (rangeIndex < ranges.length && ranges[rangeIndex].end <= cursor) { rangeIndex++; }
      const range: DesktopFileCodeMatch | undefined = rangeIndex < ranges.length ? ranges[rangeIndex] : undefined;
      if (range !== undefined && range.start <= cursor && cursor < range.end) {
        const end = Math.min(text.length, range.end);
        const kind = range.start === activeStart && range.end === activeEnd ? 2 : 1;
        if (end <= cursor) { break; }
        segments.push({ key: 'p' + cursor + ':' + kind, text: text.slice(cursor, end), match: kind });
        cursor = end;
      } else {
        let stop = text.length;
        if (range !== undefined && range.start > cursor) { stop = Math.min(stop, range.start); }
        if (stop <= cursor) { break; }
        segments.push({ key: 'p' + cursor + ':0', text: text.slice(cursor, stop), match: 0 });
        cursor = stop;
      }
    }
    if (segments.length === 0) {
      segments.push({ key: 'p0:0', text: text.length > 0 ? text : ' ', match: 0 });
    }
    return segments;
  }

  private tokenSegments(tokens: DesktopMarkdownCodeToken[], ranges: DesktopFileCodeMatch[],
    activeStart: number, activeEnd: number): DesktopFileCodeSegment[] {
    const segments: DesktopFileCodeSegment[] = [];
    let cursor = 0;
    let rangeIndex = 0;
    for (const token of tokens) {
      const tokenText = token.text;
      let local = 0;
      while (local < tokenText.length) {
        while (rangeIndex < ranges.length && ranges[rangeIndex].end <= cursor) { rangeIndex++; }
        const range: DesktopFileCodeMatch | undefined = rangeIndex < ranges.length ? ranges[rangeIndex] : undefined;
        if (range !== undefined && range.start <= cursor && cursor < range.end) {
          const take = Math.min(tokenText.length - local, range.end - cursor);
          if (take <= 0) { break; }
          const kind = range.start === activeStart && range.end === activeEnd ? 2 : 1;
          segments.push({ key: 't' + cursor + ':' + kind, text: tokenText.slice(local, local + take),
            token: token, match: kind });
          cursor += take;
          local += take;
        } else {
          let advance = tokenText.length - local;
          if (range !== undefined && range.start > cursor) { advance = Math.min(advance, range.start - cursor); }
          if (advance <= 0) { break; }
          segments.push({ key: 't' + cursor + ':0', text: tokenText.slice(local, local + advance),
            token: token, match: 0 });
          cursor += advance;
          local += advance;
        }
      }
    }
    if (segments.length === 0) {
      segments.push({ key: 't0:0', text: ' ', match: 0 });
    }
    return segments;
  }

  private async copyCode(): Promise<void> {
    const code = desktopFileCodeSource(this.source);
    const generation = this.generation;
    if (!code || this.copied) { return; }
    const copied = await copyText(code);
    if (!this.mounted || generation !== this.generation) { return; }
    if (!copied) {
      // source-preview.tsx:92 `copyFailed` role="status"：失败短暂显示 1s 并播报。
      this.copyFailed = true;
      this.announceCopyFailure();
      this.copyTimer = setTimeout((): void => { this.copyFailed = false; }, 1000);
      return;
    }
    this.copied = true;
    this.copyTimer = setTimeout((): void => { this.copied = false; }, 1000);
  }

  private announceCopyFailure(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_account_copy_failed');
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  /** source-preview.tsx:80 aria-label={t(copyStatus)}：复制 / 已复制 / 失败三态。 */
  private copyLabel(): Resource {
    if (this.copyFailed) { return $r('app.string.desktop_account_copy_failed'); }
    return this.copied ? $r('app.string.desktop_markdown_code_copied') : $r('app.string.desktop_markdown_code_copy');
  }

  @Builder
  private Toolbar() {
    // 基线：WebUI source/SourceBody.module.css `.toolbar`（padding 10 18 8 22、11/18 等宽语言标签）
    // 与 `.action`（24×24、radius-sm、hover interactive-bg-hover）；颜色保留原生系统主题。
    Row({ space: 12 }) {
      Text(this.language).key('desktopFileCodeLanguage').fontSize(Fs.MICRO).lineHeight(18)
        .fontFamily(this.codeFamily).wordBreak(WordBreak.BREAK_WORD)
        .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
      Row({ space: 4 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_workspace_search_outline'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter(this.findOpen || this.findButtonHovered ?
              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFind').id(this.findToggleId()).width(24).height(24).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find'))
          .accessibilitySelected(this.findOpen)
          .backgroundColor(this.findOpen || this.findButtonHovered ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onFocus((): void => { this.lastFocusKey = 'toggle'; })
          .onClick((): void => { this.toggleFind(); })
          .onHover((hovered: boolean): void => { this.findButtonHovered = hovered; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter($r('sys.color.font_secondary'))
        }.key('desktopFileCodeCopy').width(24).height(24).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false).id(this.copyButtonId())
          .accessibilityText(this.copyLabel())
          .backgroundColor(this.copyHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onFocus((): void => { this.lastFocusKey = 'copy'; })
          .onClick((): void => { this.copyCode(); })
          .onHover((hovered: boolean): void => { this.copyHovered = hovered; })
          .hoverEffect(HoverEffect.None)
      }
    }.width('100%').padding({ left: 22, right: 18, top: 10, bottom: 8 })
  }

  @Builder
  private SourceLines(width: Length) {
    List({ scroller: this.vertical }) {
      LazyForEach(this.data, (line: DesktopFileCodeRow): void => {
        ListItem() {
          Row({ space: 12 }) {
            Text(String(line.number)).key('desktopFileCodeNumber-' + line.number).width(this.numberWidth)
              .fontSize(CODE_SIZE).fontFamily(this.codeFamily).lineHeight(CODE_LINE).textAlign(TextAlign.End)
              .fontColor($r('sys.color.font_tertiary'))
            Text() {
              ForEach(this.lineSegments(line), (segment: DesktopFileCodeSegment): void => {
                Span(segment.text).fontColor(this.segmentColor(segment))
                  .fontStyle(this.segmentFontStyle(segment))
                  .fontWeight(this.segmentFontWeight(segment))
                  .textBackgroundStyle(this.segmentBackground(segment))
              }, (segment: DesktopFileCodeSegment, index: number): string =>
                String(index) + ':' + segment.match + ':' + segment.text)
            }.key('desktopFileCodeLine-' + line.number).layoutWeight(1).fontSize(CODE_SIZE).fontFamily(this.codeFamily)
              .lineHeight(CODE_LINE).fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.LocalDevice)
              .wordBreak(this.wrap ? WordBreak.BREAK_ALL : WordBreak.NORMAL)
          }.width('100%').padding({ left: 16, right: 16 }).alignItems(VerticalAlign.Top)
            .backgroundColor(line.number === this.markedLine && this.markHighlight ?
              $r('app.color.workspace_selection') : Color.Transparent)
        }
      }, (line: DesktopFileCodeRow): string => line.key)
    }.width(width).height('100%').padding({ top: 12, bottom: 12 }).scrollBar(BarState.Auto)
    .fadingEdge(true)
    .onReachEnd((): void => { this.onReachEnd(); })
  }

  private findLimitNotice(): ResourceStr {
    if (this.findTruncated) { return $r('app.string.desktop_source_find_limited'); }
    if (this.hasMore) { return $r('app.string.desktop_source_find_partial'); }
    return '';
  }

  @Builder
  private FindPanel() {
    Column({ space: 8 }) {
      Row() {
        TextInput({ text: this.findQuery, placeholder: $r('app.string.desktop_source_find') })
          .key('desktopFileCodeFindInput').id(this.findInputId()).focusBox(desktopFocusBox())
          .height(28).layoutWeight(1).fontSize(Fs.COMPACT).padding({ left: 8, right: 8 })
          .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l2'), radius: Radius.S })
          .cancelButton({ style: CancelButtonStyle.INPUT })
          .accessibilityText($r('app.string.desktop_source_find'))
          .onChange((value: string, preview?: PreviewText): void => {
            this.changeFindQuery(value, preview);
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.findInputKey(event))
          .enterKeyType(EnterKeyType.Search)
          .onSubmit((_key: EnterKeyType, event: SubmitEvent): void => {
            event.keepEditableState();
            if (!this.findComposing) { this.stepFind(1); }
          })
      }.width('100%')
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.desktop_source_find_regexp'))
            .fontSize(Fs.MICRO)
            .fontColor(this.findRegexp ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindRegexp').id(this.findRegexpId()).height(24).flexShrink(0)
          .padding({ left: 6, right: 6 }).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_regexp'))
          .accessibilitySelected(this.findRegexp)
          .backgroundColor(this.findRegexp ? $r('app.color.workspace_selection') :
            (this.findHover === 'regexp' ? $r('app.color.desktop_surface_hover') : Color.Transparent))
          .onClick((): void => { this.toggleFindRegexp(); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'regexp' : ''; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.desktop_source_find_match_case'))
            .fontSize(Fs.MICRO)
            .fontColor(this.findMatchCase ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindCase').id(this.findCaseId()).height(24).flexShrink(0)
          .padding({ left: 6, right: 6 }).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_match_case'))
          .accessibilitySelected(this.findMatchCase)
          .backgroundColor(this.findMatchCase ? $r('app.color.workspace_selection') :
            (this.findHover === 'case' ? $r('app.color.desktop_surface_hover') : Color.Transparent))
          .onClick((): void => { this.toggleFindMatchCase(); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'case' : ''; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.desktop_source_find_whole_word'))
            .fontSize(Fs.MICRO)
            .fontColor(this.findWholeWord ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindWord').id(this.findWordId()).height(24).flexShrink(0)
          .padding({ left: 6, right: 6 }).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_whole_word'))
          .accessibilitySelected(this.findWholeWord)
          .backgroundColor(this.findWholeWord ? $r('app.color.workspace_selection') :
            (this.findHover === 'word' ? $r('app.color.desktop_surface_hover') : Color.Transparent))
          .onClick((): void => { this.toggleFindWholeWord(); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'word' : ''; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_queue_chevron_up_outline'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter(this.findHover === 'prev' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindPrevious').id(this.findPrevId()).width(24).height(24).flexShrink(0).padding(0)
          .borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_previous'))
          .backgroundColor(this.findHover === 'prev' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onClick((): void => { this.stepFind(-1); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'prev' : ''; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_queue_chevron_down_outline'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter(this.findHover === 'next' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindNext').id(this.findNextId()).width(24).height(24).flexShrink(0).padding(0)
          .borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_next'))
          .backgroundColor(this.findHover === 'next' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onClick((): void => { this.stepFind(1); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'next' : ''; })
          .hoverEffect(HoverEffect.None)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close'))
            .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter(this.findHover === 'close' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileCodeFindClose').id(this.findCloseId()).width(24).height(24).flexShrink(0).padding(0)
          .borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_source_find_close'))
          .backgroundColor(this.findHover === 'close' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onClick((): void => { this.closeFind(true); })
          .onHover((hovered: boolean): void => { this.findHover = hovered ? 'close' : ''; })
          .hoverEffect(HoverEffect.None)
      }.width('100%')
      if (this.findQuery.length > 0 || this.findTruncated || this.hasMore) {
        Row({ space: 8 }) {
          if (this.findQuery.length > 0) {
            Text(this.findStatus()).key('desktopFileCodeFindStatus').fontSize(Fs.MICRO)
              .fontColor($r('sys.color.font_secondary'))
          }
          if (this.findTruncated || this.hasMore) {
            Text(this.findLimitNotice()).key('desktopFileCodeFindNotice').fontSize(Fs.MICRO)
              .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
          }
        }.width('100%')
      }
    }.width(Math.min(FIND_PANEL_WIDTH, Math.max(0, this.viewWidth - 32)))
      .padding({ top: 8, bottom: 8, left: 16, right: 16 })
      .margin({ top: 8, right: 16 })
      .backgroundColor($r('app.color.desktop_surface_layer1')).borderRadius(Radius.L)
      .shadow(ShadowStyle.OUTER_DEFAULT_MD).clip(true)
  }

  build() {
    Column() {
      this.Toolbar()
      Stack({ alignContent: Alignment.TopEnd }) {
        if (this.wrap) {
          this.SourceLines('100%')
        } else {
          Scroll(this.horizontal) {
            this.SourceLines(Math.max(this.viewWidth, this.codeWidth))
          }.key('desktopFileCodeHorizontal').width('100%').height('100%').scrollable(ScrollDirection.Horizontal)
            .fadingEdge(true)
            .align(Alignment.TopStart).scrollBar(BarState.Auto)
        }
        if (this.findOpen) {
          this.FindPanel()
        }
      }.width('100%').height('100%').layoutWeight(1).clip(true)
    }.key('desktopFileCodePreview').width('100%').height('100%')
      .onAreaChange((_old: Area, area: Area): void => { this.viewWidth = Number(area.width); })
      .onKeyEvent((event: KeyEvent): boolean => this.previewKey(event))
  }
}
