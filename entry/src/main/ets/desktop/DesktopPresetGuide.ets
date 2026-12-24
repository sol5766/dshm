import { KeyCode } from '@kit.InputKit';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { Fs, Radius } from 'appstate';
import { DesktopTypography } from './DesktopTheme';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';

/**
 * PresetGuideDialog.module.css 正文 16/26，MarkdownRenderer 收到 typography 后采用相同行高。
 */
const PRESET_GUIDE_TYPOGRAPHY: DesktopTypography = {
  textSize: Fs.BODY, codeSize: 11, terminalSize: 13,
  textFamily: '', codeFamily: 'monospace', terminalFamily: 'monospace'
};

export interface DesktopPresetGuideCopy {
  id: string;
  intro: Resource;
  explanation: Resource;
  usage: Resource;
}

interface DesktopPresetGuideExample {
  title: string;
  markdown: string;
}

const GUIDES: DesktopPresetGuideCopy[] = [
  { id: 'standard', intro: $r('app.string.desktop_preset_guide_standard_intro'),
    explanation: $r('app.string.desktop_preset_guide_standard_explanation'),
    usage: $r('app.string.desktop_preset_guide_standard_usage') },
  { id: 'chat', intro: $r('app.string.desktop_preset_guide_chat_intro'),
    explanation: $r('app.string.desktop_preset_guide_chat_explanation'),
    usage: $r('app.string.desktop_preset_guide_chat_usage') },
  { id: 'ptc', intro: $r('app.string.desktop_preset_guide_ptc_intro'),
    explanation: $r('app.string.desktop_preset_guide_ptc_explanation'),
    usage: $r('app.string.desktop_preset_guide_ptc_usage') },
  { id: 'minimal', intro: $r('app.string.desktop_preset_guide_minimal_intro'),
    explanation: $r('app.string.desktop_preset_guide_minimal_explanation'),
    usage: $r('app.string.desktop_preset_guide_minimal_usage') },
  { id: 'cordis', intro: $r('app.string.desktop_preset_guide_cordis_intro'),
    explanation: $r('app.string.desktop_preset_guide_cordis_explanation'),
    usage: $r('app.string.desktop_preset_guide_cordis_usage') }
];

export function desktopPresetGuideCopy(id: string): DesktopPresetGuideCopy | undefined {
  return GUIDES.find((guide: DesktopPresetGuideCopy): boolean => guide.id === id);
}

export function desktopPresetGuideExamples(text: string): DesktopPresetGuideExample[] {
  const examples: DesktopPresetGuideExample[] = [];
  for (const section of text.split(new RegExp('^### ', 'm')).slice(1)) {
    const end = section.indexOf('\n');
    if (end >= 0) { examples.push({ title: section.slice(0, end), markdown: section.slice(end + 1).trim() }); }
  }
  return examples;
}

@Component
export struct DesktopPresetGuide {
  @Prop presetName: string = '';
  @Prop initialUsage: boolean = false;
  copy?: DesktopPresetGuideCopy;
  onClose: () => void = (): void => {};
  @State private showingUsage: boolean = false;
  @State private explanation: string = '';
  @State private examples: DesktopPresetGuideExample[] = [];
  /** 分段页签 hover 的 tab id（WebUI `.tab:hover` 未选中也转 label-primary）。 */
  @State private hoveredTab: string = '';
  /** 关闭钮受控 hover 底（`.guideClose` / ghost hover = interactive-bg-hover）。 */
  @State private closeHovered: boolean = false;

  aboutToDisappear(): void {
    this.hoveredTab = '';
    this.closeHovered = false;
  }

  aboutToAppear(): void {
    this.showingUsage = this.initialUsage;
    const copy = this.copy;
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    if (copy === undefined || resources === undefined) { return; }
    this.explanation = resources.getStringSync(copy.explanation.id);
    this.examples = desktopPresetGuideExamples(resources.getStringSync(copy.usage.id));
  }

  private tabKey(usage: boolean): string {
    return usage ? 'desktopPresetGuideUsage' : 'desktopPresetGuideExplanation';
  }

  private tabId(usage: boolean): string {
    return usage ? 'usage' : 'explanation';
  }

  @Builder
  private GuideTab(usage: boolean) {
    // WebUI SegmentedTabs `.tab`（SegmentedTabs.module.css:22-49）：34 高、0 12 内距、
    // 14/20、radius-md(12)、未选中 label-secondary、选中 label-primary 500；
    // 背景全透明，选中滑块由下面独立一层 indicator 画。自绘交互关掉系统 HoverEffect。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text(usage ? $r('app.string.desktop_preset_guide_usage') : $r('app.string.desktop_preset_guide_explanation'))
        .fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: SegmentedTabs `.tab` 14/20（W:SegmentedTabs.module.css:22-33）
        .fontWeight(this.showingUsage === usage ? FontWeight.Medium : FontWeight.Normal)
        .fontColor(this.showingUsage === usage || this.hoveredTab === this.tabId(usage) ?
          $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
    }
      .key(this.tabKey(usage)).id(this.tabKey(usage)).defaultFocus(this.initialUsage === usage).layoutWeight(1)
      .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
      .backgroundColor(Color.Transparent)
      .accessibilitySelected(this.showingUsage === usage)
      .hoverEffect(HoverEffect.None)
      // WebUI `SegmentedTabs.module.css:61-62`：页签 `:focus-visible` 2px business 内缩环。
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onHover((hovered: boolean): void => {
        const id = this.tabId(usage);
        if (hovered) { this.hoveredTab = id; } else if (this.hoveredTab === id) { this.hoveredTab = ''; }
      })
      .onClick((): void => { this.showingUsage = usage; })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || (event.keyCode !== KeyCode.KEYCODE_DPAD_LEFT &&
            event.keyCode !== KeyCode.KEYCODE_DPAD_RIGHT)) { return false; }
        event.stopPropagation();
        this.showingUsage = !usage;
        this.getUIContext().getFocusController().requestFocus(this.tabKey(!usage));
        return true;
      }).fontSize(Fs.SECONDARY)
  }

  @Builder
  private Example(example: DesktopPresetGuideExample) {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        // WebUI 引导面板 h3 16/24/600（PresetGuideDialog.module.css:76-81,115-117）。
        Text(example.title).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: 引导 h3 16/24（W:PresetGuideDialog.module.css:76-81）
          .fontWeight(600).flexShrink(1)
        // 用例标签：WebUI `<Tag tone="neutral">`（PresetGuideDialog.tsx:72-75；Tag.module.css:4-29）
        // = 药丸 1/8、11/17/500、r999、bg-module-platform、label-secondary，12 icon + gap 4。
        Row({ space: 4 }) {
          Image($r('app.media.dsh_preset_guide_example')).width(12).height(12).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
          Text($r('app.string.desktop_preset_guide_example')).fontSize(Fs.MICRO).lineHeight(17) // token-exempt: Tag 药丸 11/17（W:Tag.module.css:4-14）
            .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
        }.padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
          .backgroundColor($r('app.color.composer_selector_fill'))
      }.width('100%')
      MarkdownRenderer({ text: example.markdown, typography: PRESET_GUIDE_TYPOGRAPHY })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      Column({ space: 8 }) {
        Row({ space: 16 }) {
          Text(this.presetName).key('desktopPresetGuideTitle').fontSize(Fs.TITLE_L).lineHeight(28)
            .fontWeight(600).fontColor($r('sys.color.font_primary')).layoutWeight(1)
          // WebUI `.guideClose`（PresetGuideDialog.module.css:43-50）：32×32、radius-md(12)、
          // color label-tertiary；`dsh_dock_close` 图标 18，hover 底 interactive-bg-hover。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(18).height(18).supportSvg2(true)
              .colorFilter($r('sys.color.font_tertiary'))
              .draggable(false).accessibilityLevel('no')
          }.key('desktopPresetGuideClose').width(32).height(32).padding(0).borderRadius(Radius.M)
            .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText($r('app.string.a11y_close_preset_guide')).onClick(this.onClose)
            .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
        }.width('100%')
        if (this.copy !== undefined) {
          Text(this.copy.intro).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary')).width('100%')
        }
      }.width('100%').padding({ top: 24, left: 28, right: 24, bottom: 20 })
      // WebUI SegmentedTabs `.tabs`（SegmentedTabs.module.css:1-20）：容器底 bg-module-platform、
      // radius-lg(16)、padding 4；选中滑块 0.5 border-l3 + radius-md(12) + bg-layer-3，
      // 两列等分（`.tab` flex:1）。独立 indicator 层不接指针。
      Column() {
        Stack({ alignContent: Alignment.TopStart }) {
          Row() {
            Row().layoutWeight(1).height(34).borderRadius(Radius.M)
              .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
              .backgroundColor($r('app.color.desktop_surface_layer3'))
              .visibility(this.showingUsage ? Visibility.Hidden : Visibility.Visible)
            Row().layoutWeight(1).height(34).borderRadius(Radius.M)
              .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
              .backgroundColor($r('app.color.desktop_surface_layer3'))
              .visibility(this.showingUsage ? Visibility.Visible : Visibility.Hidden)
          }.width('100%').padding(4).hitTestBehavior(HitTestMode.None)
          Row() {
            this.GuideTab(false)
            this.GuideTab(true)
          }.width('100%').padding(4)
        }.width('100%').borderRadius(Radius.L).backgroundColor($r('app.color.composer_selector_fill'))
      }.key('desktopPresetGuideTabs').width('100%').padding({ left: 28, right: 28, bottom: 22 })
        .accessibilityDescription($r('app.string.desktop_preset_guide_sections'))
      Stack({ alignContent: Alignment.TopStart }) {
        Scroll() {
          MarkdownRenderer({ text: this.explanation, typography: PRESET_GUIDE_TYPOGRAPHY }).padding({ left: 28, right: 24, bottom: 24 })
        }.key('desktopPresetGuideExplanationPage').width('100%').height('100%').scrollBar(BarState.Auto)
        .fadingEdge(true)
          .visibility(this.showingUsage ? Visibility.Hidden : Visibility.Visible)
          .focusable(!this.showingUsage).enabled(!this.showingUsage)
          .accessibilityLevel(this.showingUsage ? 'no-hide-descendants' : 'auto')
          .align(Alignment.TopStart).edgeEffect(EdgeEffect.None)
        Scroll() {
          Column({ space: 28 }) {
            ForEach(this.examples, (example: DesktopPresetGuideExample): void => { this.Example(example); },
              (example: DesktopPresetGuideExample): string => example.title)
          }.width('100%').padding({ left: 28, right: 24, bottom: 24 })
        }.key('desktopPresetGuideUsagePage').width('100%').height('100%').scrollBar(BarState.Auto)
        .fadingEdge(true)
          .visibility(this.showingUsage ? Visibility.Visible : Visibility.Hidden)
          .focusable(this.showingUsage).enabled(this.showingUsage)
          .accessibilityLevel(this.showingUsage ? 'auto' : 'no-hide-descendants')
          .align(Alignment.TopStart).edgeEffect(EdgeEffect.None)
      }.width('100%').layoutWeight(1)
    }.key('desktopPresetGuide').width('100%').height('100%')
      // Modal.tsx:67-69 role="dialog" 带名：读屏打开引导时播报「对话框 + 预设名」；初始焦点落在默认页签（defaultFocus）。
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.presetName)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }

  /** WebUI PresetGuideDialog.tsx:104-110 `onKeyDownCapture`：仅关闭本题引导层，不改变所选预设。 */
  private dialogEscape(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }
}
