import type { DesktopHostActions } from '../desktop/DesktopHostActions';
import { desktopAddProviderDocument } from '../desktop/DesktopProviderAddModel';
import type { DesktopAddProviderDocument, DesktopCatalogCandidate } from '../desktop/DesktopProviderAddModel';
import { DesktopAddModelProvider, DesktopAddModelProviderMode } from './DesktopAddModelProvider';
import type { DesktopAddModelProviderOption } from './DesktopAddModelProvider';
import { DesktopPiAiAddProfile } from './DesktopPiAiAddProfile';
import { Fs } from 'appstate';

@Component
export struct DesktopModelProviderAddFlow {
  host?: DesktopHostActions;
  @Prop availableDocument: DesktopAddProviderDocument = desktopAddProviderDocument(undefined, []);
  @Prop @Watch('dismissFromPage') dismissRequest: number = 0;
  onBeforeOpen: () => boolean = (): boolean => true;
  onBusy: (busy: boolean) => void = (): void => {};
  onSaved: () => void = (): void => {};
  /** Settings body viewport/scroller, the same channel used by native provider inline edit. */
  @Prop inlineViewport: Area | undefined = undefined;
  inlineScroller?: Scroller;
  private flowArea?: Area;
  private focusTimer: number = -1;
  private revealGeneration: number = 0;
  private pendingReveal: boolean = false;
  @State private document: DesktopAddProviderDocument = desktopAddProviderDocument(undefined, []);
  @State private open: boolean = false;
  @State private saved: boolean = false;
  @State private mode: DesktopAddModelProviderMode = DesktopAddModelProviderMode.CATALOG;
  @State private selected: DesktopCatalogCandidate | undefined = undefined;
  @State private catalogBusy: boolean = false;
  @State private customBusy: boolean = false;

  aboutToDisappear(): void {
    clearTimeout(this.focusTimer);
    this.revealGeneration++;
  }

  private show(): void {
    if (this.open || !this.availableDocument.writable || !this.onBeforeOpen()) { return; }
    // The open draft keeps its original write revision through background refreshes.
    this.document = this.availableDocument;
    this.saved = false;
    this.selected = this.document.candidates[0];
    this.mode = this.selected !== undefined ? DesktopAddModelProviderMode.CATALOG : DesktopAddModelProviderMode.CUSTOM;
    this.open = true;
    // Only an explicit open arms the reveal/focus. Later prop refreshes, busy flips and mode
    // switches never re-arm it, so keyboard focus is not stolen during re-render or writes.
    clearTimeout(this.focusTimer);
    this.pendingReveal = true;
    const generation = ++this.revealGeneration;
    this.focusTimer = setTimeout((): void => { this.revealForm(generation); }, 30);
  }

  private choose(route: string): void {
    if (this.catalogBusy || this.customBusy) { return; }
    this.selected = this.document.candidates.find((entry: DesktopCatalogCandidate): boolean => entry.provider === route);
  }

  private close(saved: boolean, restoreTrigger: boolean = false): void {
    const wasOpen = this.open;
    this.open = false;
    clearTimeout(this.focusTimer);
    this.pendingReveal = false;
    this.revealGeneration++;
    this.catalogBusy = false;
    this.customBusy = false;
    this.selected = undefined;
    this.onBusy(false);
    if (saved) { this.saved = true; this.onSaved(); }
    if (restoreTrigger && wasOpen) { this.restoreTriggerFocus(); }
  }

  private dismissFromPage(): void {
    if (this.open && !this.catalogBusy && !this.customBusy) { this.close(false); }
  }

  /** Cancel returns the keyboard to the entry the user opened, never to a stale nav cell. */
  private restoreTriggerFocus(): void {
    this.focusAfterLayout(false, this.revealGeneration, this.host, 0);
  }

  private focusAfterLayout(open: boolean, generation: number, host: DesktopHostActions | undefined,
    attempt: number, explicitTarget?: string): void {
    this.focusTimer = setTimeout((): void => {
      if (this.open !== open || this.host !== host || generation !== this.revealGeneration) { return; }
      const target = explicitTarget ?? (open ? this.firstFormTarget() : 'desktopModelAddProvider');
      if (!target) { return; }
      const controller = this.getUIContext().getFocusController();
      try {
        // A click can leave the sheet's keyboard focus inactive.
        controller.activate(true, false);
        controller.requestFocus(target);
      } catch (_) {
        if (attempt < 2) { this.focusAfterLayout(open, generation, host, attempt + 1, explicitTarget); }
      }
    }, 60);
  }

  /**
   * Bring the opened card into the settings body viewport before focusing it.
   * The WebUI clips the card at the sheet edge; here the body scroller moves just enough
   * to expose the form (top-aligned when the card is taller than the viewport).
   */
  private revealCardIntoView(): boolean {
    const viewport = this.inlineViewport;
    const scroller = this.inlineScroller;
    if (viewport === undefined || scroller === undefined) { return true; }
    const frame = this.flowArea;
    // A stale pre-open frame still describes the 44vp entry button; wait for the card layout.
    if (frame === undefined || Number(frame.height) <= 44 || Number(viewport.height) <= 0) { return false; }
    const vTop = Number(viewport.globalPosition.y);
    const vHeight = Number(viewport.height);
    const fTop = Number(frame.globalPosition.y);
    const fHeight = Number(frame.height);
    const margin = 12;
    const vBottom = vTop + vHeight;
    const fBottom = fTop + fHeight;
    let delta = 0;
    if (fTop < vTop + margin) {
      delta = fTop - (vTop + margin);
    } else if (fBottom > vBottom - margin) {
      delta = fHeight > vHeight - 2 * margin ? fTop - (vTop + margin) : fBottom - (vBottom - margin);
    }
    if (Math.abs(delta) >= 0.5) {
      const current = scroller.currentOffset().yOffset;
      scroller.scrollTo({ xOffset: 0, yOffset: Math.max(0, current + delta), animation: false });
    }
    return true;
  }

  /** First enabled control of the active mode, with mode buttons / entry as fallback. */
  private firstFormTarget(): string {
    const document = this.visibleDocument();
    const catalog = document.catalogOffered;
    const custom = document.customOffered;
    const catalogActive = catalog && custom ? this.mode === DesktopAddModelProviderMode.CATALOG : !custom;
    if (catalog && custom && !this.catalogBusy && !this.customBusy) {
      if (catalogActive && document.candidates.length > 0) { return 'desktopModelProviderAddModeCatalog'; }
      if (!catalogActive && document.customRevision >= 0 && document.protocols.length > 0) {
        return 'desktopModelProviderAddModeCustom';
      }
    }
    if (catalogActive) {
      if (this.selected !== undefined && !this.catalogBusy && document.candidates.length > 0) {
        return 'desktopModelProviderAddCatalogSelect';
      }
    } else if (!this.customBusy) {
      // The route field is present and enabled in CREATE mode even when the protocol list is empty.
      return 'desktopPiAiProviderRoute';
    }
    if (catalogActive && this.selected === undefined) { return 'desktopModelProviderAddCancel'; }
    return '';
  }

  private revealForm(generation: number): void {
    if (!this.open || !this.pendingReveal || generation !== this.revealGeneration) { return; }
    this.pendingReveal = false;
    if (!this.revealCardIntoView()) {
      this.pendingReveal = true;
      return;
    }
    clearTimeout(this.focusTimer);
    // Focus after layout/scroll; a request inside onAreaChange can still be too early.
    this.focusAfterLayout(true, generation, this.host, 0);
  }

  private options(): DesktopAddModelProviderOption[] {
    return this.document.candidates.map((candidate: DesktopCatalogCandidate): DesktopAddModelProviderOption => ({
      provider: candidate.provider, displayName: candidate.displayName }));
  }

  private visibleDocument(): DesktopAddProviderDocument { return this.open ? this.document : this.availableDocument; }

  @Builder
  private CatalogEditor() {
    if (this.selected !== undefined) {
      ForEach([this.selected], (candidate: DesktopCatalogCandidate): void => {
        DesktopPiAiAddProfile({ document: this.document, candidate: candidate, host: this.host,
          onBusy: (value: boolean): void => { this.catalogBusy = value; this.onBusy(value || this.customBusy); },
          onCancel: (): void => { this.close(false, true); }, onSaved: (): void => { this.close(true); } })
      }, (candidate: DesktopCatalogCandidate): string => candidate.provider)
    }
  }

  @Builder
  private CustomEditor() {
    DesktopPiAiAddProfile({ document: this.document, host: this.host,
      onBusy: (value: boolean): void => { this.customBusy = value; this.onBusy(value || this.catalogBusy); },
      onCancel: (): void => { this.close(false, true); }, onSaved: (): void => { this.close(true); } })
  }

  build() {
    Column({ space: 8 }) {
      if (this.saved) {
        Text($r('app.string.desktop_catalog_provider_saved')).key('desktopCatalogProviderSaved').fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary')).width('100%')
      }
      DesktopAddModelProvider({ addOpen: this.open, mode: this.mode,
        canOpen: this.availableDocument.writable,
        catalogOffered: this.visibleDocument().catalogOffered, catalogEnabled: this.visibleDocument().candidates.length > 0,
        customOffered: this.visibleDocument().customOffered,
        customEnabled: this.visibleDocument().customRevision >= 0 && this.visibleDocument().protocols.length > 0,
        catalogBusy: this.catalogBusy, customBusy: this.customBusy, options: this.options(),
        selectedProvider: this.selected?.provider ?? '', selectedDisplayName: this.selected?.displayName ?? '',
        catalogDraftVisible: this.selected !== undefined,
        catalogEditor: (): void => { this.CatalogEditor(); }, customEditor: (): void => { this.CustomEditor(); },
        onOpen: (): void => { this.show(); }, onCancel: (): void => { this.close(false, true); },
        onModeChange: (value: DesktopAddModelProviderMode): void => {
          this.mode = value;
          // A real user switch moves focus to the newly selected mode button so the next Tab
          // enters that pane, matching WebUI. changeMode already gates this to an open card
          // with both modes offered and neither busy; the reveal guard below also suppresses
          // host changes, cancel/close and background refresh. No reveal or draft is touched.
          if (this.open && !this.catalogBusy && !this.customBusy) {
            const target = value === DesktopAddModelProviderMode.CUSTOM ?
              'desktopModelProviderAddModeCustom' : 'desktopModelProviderAddModeCatalog';
            // Drop any pending reveal / prior switch so rapid toggles cannot focus a stale mode.
            clearTimeout(this.focusTimer);
            this.focusAfterLayout(true, this.revealGeneration, this.host, 0, target);
          }
        },
        onProviderChange: (provider: string): void => { this.choose(provider); } })
    }.width('100%')
      .onAreaChange((_before: Area, area: Area): void => {
        this.flowArea = area;
        if (this.pendingReveal) { this.revealForm(this.revealGeneration); }
      })
  }
}
