import { MarkdownRenderer } from '../view/MarkdownRenderer';
import type { DesktopHostActions } from './DesktopHostActions';
import type { DesktopMarkdownYamlField } from './DesktopMarkdownYamlFields';
import { DesktopTypography, DEFAULT_DESKTOP_TYPOGRAPHY } from './DesktopTheme';
import { Radius } from 'appstate';

interface DesktopMarkdownFrontmatter {
  source: string;
  body: string;
}

const FRONTMATTER = new RegExp('^\\uFEFF?---[ \\t]*\\r?\\n(?:([\\s\\S]*?)\\r?\\n)??(?:---|\\.\\.\\.)[ \\t]*(?:\\r?\\n|$)', 'u');
const FIELD_SIZE: number = 12;

export function desktopSplitMarkdownFrontmatter(text: string): DesktopMarkdownFrontmatter | undefined {
  const match = FRONTMATTER.exec(text);
  return match === null ? undefined : { source: match[1] ?? '', body: text.slice(match[0].length) };
}

@Component
export struct DesktopDocumentMarkdown {
  @Prop @Watch('refresh') text: string = '';
  @Prop @Watch('refresh') firstPage: boolean = true;
  @Prop sessionId: string = '';
  @Prop directory: string = '';
  @Prop keyboardLinkScope: string = '';
  @Prop codeFamily: string = 'monospace';
  /** 正文三档字号/字体：透传给 MarkdownRenderer（WebUI `--dsh-content-font-size` 与 markdown 字体变量）。 */
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  host?: DesktopHostActions;

  @State private frontmatter?: DesktopMarkdownFrontmatter = undefined;
  @State private fields?: DesktopMarkdownYamlField[] = undefined;
  private active: boolean = false;
  private generation: number = 0;
  private keyWidth: number = 0;

  aboutToAppear(): void {
    this.active = true;
    this.refresh();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.generation++;
  }

  private refresh(): void {
    if (!this.active) { return; }
    const previous = this.frontmatter?.source;
    const next = this.firstPage ? desktopSplitMarkdownFrontmatter(this.text) : undefined;
    this.frontmatter = next;
    if (previous === next?.source) { return; }
    const generation = ++this.generation;
    this.fields = undefined;
    if (next !== undefined && next.source.trim()) { this.loadFields(next.source, generation); }
  }

  private async loadFields(source: string, generation: number): Promise<void> {
    try {
      // Ordinary Markdown uses the renderer without loading the YAML parser.
      const parser = await import('./DesktopMarkdownYamlFields');
      if (!this.active || this.generation !== generation) { return; }
      const fields = parser.desktopMarkdownYamlFields(source);
      if (fields === undefined) { return; }
      const ui = this.getUIContext();
      const measure = ui.getMeasureUtils();
      let width = 0;
      for (const field of fields) {
        width = Math.max(width, ui.px2vp(measure.measureText({ textContent: field.key,
          fontSize: FIELD_SIZE, fontFamily: this.codeFamily })));
      }
      this.keyWidth = Math.ceil(width);
      this.fields = fields;
    } catch (_) {
      // Keep the authored text visible if the parser is unavailable.
    }
  }

  @Builder
  private Metadata() {
    Column({ space: 4 }) {
      if (this.fields === undefined) {
        Text(this.frontmatter?.source ?? '').key('desktopMarkdownFrontmatterSource').width('100%')
          .fontSize(FIELD_SIZE).fontFamily(this.codeFamily).wordBreak(WordBreak.BREAK_ALL).copyOption(CopyOptions.LocalDevice)
      } else {
        ForEach(this.fields, (field: DesktopMarkdownYamlField, index: number): void => {
          Row({ space: 16 }) {
            Text(field.key).key('desktopMarkdownFrontmatterKey-' + index).width(this.keyWidth)
              .constraintSize({ maxWidth: '42%' }).fontSize(FIELD_SIZE).fontFamily(this.codeFamily)
              .fontColor($r('sys.color.font_secondary')).wordBreak(WordBreak.BREAK_ALL).copyOption(CopyOptions.LocalDevice)
            Text(field.value).key('desktopMarkdownFrontmatterValue-' + index).layoutWeight(1)
              .fontSize(FIELD_SIZE).fontFamily(field.block ? this.codeFamily : '')
              .fontColor($r('sys.color.font_primary')).wordBreak(WordBreak.BREAK_ALL).copyOption(CopyOptions.LocalDevice)
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (_field: DesktopMarkdownYamlField, index: number): string => String(index))
      }
    }.key('desktopMarkdownFrontmatter').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ top: 10, bottom: 10, left: 12, right: 12 }).margin({ bottom: 16 })
      .border({ width: 0.5, color: $r('app.color.workspace_border') }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.workspace_panel'))
  }

  build() {
    Column() {
      if (this.frontmatter?.source.trim() && (this.fields === undefined || this.fields.length > 0)) {
        this.Metadata()
      }
      MarkdownRenderer({ text: this.frontmatter?.body ?? this.text, assetHost: this.host,
        assetSessionId: this.sessionId, assetDirectory: this.directory, previewLinkFocusScope: this.keyboardLinkScope,
        codeFamily: this.codeFamily, typography: this.typography })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
