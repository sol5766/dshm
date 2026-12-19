import { controlMaterial } from 'platform';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from '../desktop/DesktopMenuOptions';
import { desktopFocusBox } from '../desktop/DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { Fs, Radius } from 'appstate';

export interface DesktopAddModelProviderOption {
  provider: string;
  displayName: string;
}

export enum DesktopAddModelProviderMode {
  CATALOG = 'catalog',
  CUSTOM = 'custom'
}

@Builder
function emptyProviderEditor() {}

@Component
export struct DesktopAddModelProvider {
  @Prop @Watch('syncVisits') addOpen: boolean = false;
  @Prop @Watch('syncVisits') mode: DesktopAddModelProviderMode = DesktopAddModelProviderMode.CATALOG;
  @Prop @Watch('syncVisits') catalogOffered: boolean = false;
  @Prop @Watch('syncVisits') customOffered: boolean = false;
  @Prop catalogEnabled: boolean = false;
  @Prop customEnabled: boolean = false;
  @Prop canOpen: boolean = false;
  @Prop catalogBusy: boolean = false;
  @Prop customBusy: boolean = false;
  @Prop options: DesktopAddModelProviderOption[] = [];
  @Prop selectedProvider: string = '';
  @Prop selectedDisplayName: string = '';
  @Prop catalogDraftVisible: boolean = false;
  @BuilderParam catalogEditor: () => void = emptyProviderEditor;
  @BuilderParam customEditor: () => void = emptyProviderEditor;
  onOpen: () => void = (): void => {};
  onModeChange: (mode: DesktopAddModelProviderMode) => void = (): void => {};
  onProviderChange: (provider: string) => void = (): void => {};
  onCancel: () => void = (): void => {};
  @State private catalogVisited: boolean = false;
  @State private customVisited: boolean = false;
  @State private hoveredMode: string = '';
  @State private cancelHovered: boolean = false;
  @State private addHovered: boolean = false;
  aboutToAppear(): void { this.syncVisits(); }

  private activeMode(): DesktopAddModelProviderMode {
    if (this.catalogOffered && this.customOffered) { return this.mode; }
    return this.customOffered ? DesktopAddModelProviderMode.CUSTOM : DesktopAddModelProviderMode.CATALOG;
  }

  private isCatalog(): boolean { return this.activeMode() === DesktopAddModelProviderMode.CATALOG; }

  private busy(): boolean { return this.catalogBusy || this.customBusy; }

  private syncVisits(): void {
    if (!this.addOpen) {
      this.catalogVisited = false;
      this.customVisited = false;
    } else if (this.isCatalog()) {
      this.catalogVisited = true;
    } else {
      this.customVisited = true;
    }
  }

  private openEnabled(): boolean {
    return this.canOpen && ((this.catalogOffered && this.catalogEnabled) || (this.customOffered && this.customEnabled));
  }

  private open(): void {
    if (this.openEnabled()) { this.onOpen(); }
  }

  private modeLabel(mode: DesktopAddModelProviderMode): Resource {
    return mode === DesktopAddModelProviderMode.CATALOG ? $r('app.string.desktop_model_add_catalog') :
      $r('app.string.desktop_model_add_custom');
  }

  private modeEnabled(mode: DesktopAddModelProviderMode): boolean {
    if (this.busy()) { return false; }
    return mode === DesktopAddModelProviderMode.CATALOG ? this.catalogEnabled : this.customEnabled;
  }

  private changeMode(mode: DesktopAddModelProviderMode): void {
    if (this.addOpen && this.catalogOffered && this.customOffered && this.modeEnabled(mode) && mode !== this.mode) {
      this.onModeChange(mode);
    }
  }

  private choose(provider: string): void {
    if (this.addOpen && this.isCatalog() && !this.catalogBusy && provider !== this.selectedProvider &&
      this.options.some((option: DesktopAddModelProviderOption): boolean => option.provider === provider)) {
      this.onProviderChange(provider);
    }
  }

  @Builder
  private ModeButton(mode: DesktopAddModelProviderMode, key: string, unavailable: Resource) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text(this.modeLabel(mode))
        .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI SegmentedControl .tab 13/20
        .fontWeight(FontWeight.Medium)
        .fontColor(this.activeMode() === mode || (this.hoveredMode === key && this.modeEnabled(mode)) ?
          $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
    }
    .key(key).id(key).height(28).padding({ left: 16, right: 16 }).borderRadius(Radius.S)
      .backgroundColor(this.activeMode() === mode ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
      .shadow(this.activeMode() === mode ? { radius: 16, color: $r('app.color.desktop_surface_shadow_panel'), offsetX: 0, offsetY: 4 } :
        { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
      // WebUI SegmentedControl.module.css:33 指示块 `transition: transform 160ms ease`；此处选中块由各钮自身承接，
      // 以 160ms 缓动过渡底色/阴影，行为等价。
      .animation({ duration: 160, curve: Curve.Ease })
      .opacity(this.modeEnabled(mode) ? 1 : 0.4)
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredMode = key; }
        else if (this.hoveredMode === key) { this.hoveredMode = ''; }
      }).hoverEffect(HoverEffect.None)
      .accessibilitySelected(this.activeMode() === mode)
      .accessibilityDescription((mode === DesktopAddModelProviderMode.CATALOG ?
        this.catalogEnabled : this.customEnabled) ? '' :
        (this.getUIContext().getHostContext()?.resourceManager.getStringSync(unavailable.id) ?? ''))
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .enabled(this.modeEnabled(mode)).onClick((): void => { this.changeMode(mode); }).fontSize(Fs.COMPACT)
  }

  @Builder
  private ModeHeader() {
    Column({ space: 8 }) {
      if (this.catalogOffered && this.customOffered) {
        Row({ space: 2 }) {
          this.ModeButton(DesktopAddModelProviderMode.CATALOG, 'desktopModelProviderAddModeCatalog',
            $r('app.string.desktop_model_add_catalog_exhausted'))
          this.ModeButton(DesktopAddModelProviderMode.CUSTOM, 'desktopModelProviderAddModeCustom',
            $r('app.string.desktop_model_add_custom_unavailable'))
        }.padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))
          .accessibilityDescription($r('app.string.desktop_model_add_mode'))
      } else {
        Text(this.modeLabel(this.activeMode())).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      }
      Text(this.isCatalog() ? $r('app.string.desktop_model_add_catalog_hint') :
        $r('app.string.desktop_model_add_custom_hint'))
        .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary')).width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private catalogMenu(): DesktopSettingsChoiceItem[] {
    return this.options.map((option: DesktopAddModelProviderOption): DesktopSettingsChoiceItem => ({
      key: 'desktopAddProvider-' + option.provider, label: option.displayName,
      selected: this.selectedProvider === option.provider,
      action: (): void => { this.choose(option.provider); }
    }));
  }

  @Builder
  private CatalogLabel() {
    Row({ space: 8 }) {
      Text(this.selectedDisplayName || this.selectedProvider).fontSize(Fs.SECONDARY).layoutWeight(1)
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
    }.width('100%')
  }

  @Builder
  private CatalogPicker() {
    Column({ space: 6 }) {
      // WebUI ModelsSection.module.css:316-324 `.fieldLabel` = 12/18/500、label-secondary。
      Text($r('app.string.desktop_model_add_provider')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI ModelsSection .fieldLabel 12/18
        .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
      // 值框统一挂沉浸光感材质（NORMAL 样式才吃材质）；几何按 WebUI `.input`
      // （ModelsSection.module.css:1065-1077）= h32 / radius-md 12 / padding 0 10。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        this.CatalogLabel()
      }.key('desktopModelProviderAddCatalogSelect').id('desktopModelProviderAddCatalogSelect').width('100%').height(32)
        .borderRadius(Radius.M).padding({ left: 10, right: 10 })
        .systemMaterial(controlMaterial())
        .accessibilityGroup(true).accessibilityDescription($r('app.string.desktop_model_add_provider'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(!this.catalogBusy && this.options.length > 0)
        .bindMenu(desktopSettingsChoiceMenu(this.catalogMenu()), desktopMenuOptions(Placement.BottomLeft))
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private AddCard() {
    Column({ space: 14 }) {
      this.ModeHeader()
      if (this.catalogOffered && this.catalogDraftVisible && (this.isCatalog() || this.catalogVisited)) {
        Column({ space: 14 }) {
          this.CatalogPicker()
          this.catalogEditor()
        }.key('desktopModelProviderAddCatalogPanel').width('100%').alignItems(HorizontalAlign.Start)
          .visibility(this.isCatalog() ? Visibility.Visible : Visibility.None)
          // R13 a11y #6：Visibility 隐藏后仍可能进 Tab/读屏树（WebUI 互斥面板不渲染节点）。
          .enabled(this.isCatalog())
          .accessibilityLevel(this.isCatalog() ? 'auto' : 'no-hide-descendants')
      }
      if (this.customOffered && (!this.isCatalog() || this.customVisited)) {
        Column() { this.customEditor() }
          .key('desktopModelProviderAddCustomPanel').width('100%').alignItems(HorizontalAlign.Start)
          .visibility(this.isCatalog() ? Visibility.None : Visibility.Visible)
          .enabled(!this.isCatalog())
          .accessibilityLevel(this.isCatalog() ? 'no-hide-descendants' : 'auto')
      }
      if (this.isCatalog() && !this.catalogDraftVisible) {
        Row() {
          Blank().layoutWeight(1)
          // WebUI `.secondaryButton`（ModelsSection.module.css:157-173,186-191,402）：h36 / padding 0 14 /
          // 0.5px border-l3 / radius-md 12 / 14-22 / label-primary；hover 实底。
          Button($r('app.string.desktop_model_add_cancel'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopModelProviderAddCancel').id('desktopModelProviderAddCancel')
            .height(36).borderRadius(Radius.M).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)
            .padding({ left: 14, right: 14 }).fontColor($r('sys.color.font_primary'))
            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
            .backgroundColor(this.cancelHovered && !this.busy() ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(!this.busy())
            .onClick((): void => { if (!this.busy()) { this.onCancel(); } })
        }.width('100%')
      }
    }.key('desktopModelProviderAddCard').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ top: 14, bottom: 14, left: 16, right: 16 }).borderRadius(Radius.XL)
      .backgroundColor($r('app.color.composer_selector_fill'))
  }

  build() {
    Column() {
      if (this.addOpen) {
        this.AddCard()
      } else if (this.catalogOffered || this.customOffered) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
            Text($r('app.string.desktop_model_add_entry')).fontSize(Fs.SECONDARY).lineHeight(22)
              .fontColor($r('sys.color.font_primary'))
          }
        }.key('desktopModelAddProvider').id('desktopModelAddProvider').width('100%').height(44)
          .border({ width: 1, style: BorderStyle.Dashed, color: $r('app.color.desktop_hairline_l3') }).borderRadius(Radius.XL)
          .stateEffect(false).hoverEffect(HoverEffect.None)
          .backgroundColor(this.addHovered && this.openEnabled() ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .opacity(this.openEnabled() ? 1 : 0.4)
          .onHover((inside: boolean): void => { this.addHovered = inside; })
          .onDisAppear((): void => { this.addHovered = false; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.openEnabled()).onClick((): void => { this.open(); }).fontSize(Fs.SECONDARY)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
