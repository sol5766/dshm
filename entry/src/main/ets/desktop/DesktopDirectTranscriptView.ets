import { Speaker, Radius } from 'appstate';
import type { TrajectoryItem } from 'appstate';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DesktopContextMessageRow } from './DesktopContextMessageRow';
import type { DesktopContextMessage } from './DesktopContextMessageModel';
import { DesktopProcessPane } from './DesktopProcessPane';
import { DesktopReasoningHeader } from './DesktopReasoningHeader';
import { DesktopReferenceMessage } from './DesktopReferenceMessage';
import { desktopMessageQuotes } from './DesktopMessageQuotes';
import { desktopSecretRanges } from './DesktopSecretMask';
import { desktopMayHaveSkillReference } from './DesktopSkills';
import type { DesktopSettledAssistantBlock, DesktopTranscriptItem } from './DesktopConversation';
import { DesktopDirectTranscriptExpansion } from './DesktopDirectTranscript';
import type { DesktopDirectTranscript } from './DesktopDirectTranscript';
import { DEFAULT_DESKTOP_TRANSCRIPT_POLICY, desktopTranscriptRows } from './DesktopTranscriptPresentation';
import type { DesktopTranscriptDisclosure, DesktopTranscriptPolicy, DesktopTranscriptRow } from './DesktopTranscriptPresentation';
import { DEFAULT_DESKTOP_TYPOGRAPHY } from './DesktopTheme';
import type { DesktopTypography } from './DesktopTheme';
import { DesktopTranscriptDisclosureRow } from './DesktopTranscriptDisclosureRow';

@Component
export struct DesktopDirectTranscriptView {
  @Prop @Watch('refreshRows') transcript?: DesktopDirectTranscript = undefined;
  @Prop @Watch('refreshRows') policy?: DesktopTranscriptPolicy = undefined;
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  expansion: DesktopDirectTranscriptExpansion = new DesktopDirectTranscriptExpansion();
  @State private rows: DesktopTranscriptRow[] = [];
  @State private expandedProcesses: string[] = [];
  @State private expandedReasoning: string[] = [];
  @State private expandedContexts: string[] = [];
  @State private inspectedTool: string = '';
  aboutToAppear(): void {
    this.expandedProcesses = this.expansion.processes;
    this.expandedReasoning = this.expansion.reasoning;
    this.expandedContexts = this.expansion.contexts;
    this.inspectedTool = this.expansion.inspectedTool;
    this.refreshRows();
  }

  private refreshRows(): void {
    const value = this.transcript;
    this.rows = value === undefined ? [] :
      desktopTranscriptRows(value.items, value.turns, this.policy ?? DEFAULT_DESKTOP_TRANSCRIPT_POLICY, this.expansion.turns);
  }

  private turnDisclosure(turn: number): DesktopTranscriptDisclosure | undefined {
    return this.rows.find((row: DesktopTranscriptRow): boolean => row.process?.turn === turn)?.process;
  }

  private toggleTurn(turn: number): void {
    const disclosure = this.turnDisclosure(turn);
    if (disclosure?.canToggle === true) {
      this.expansion.turns.set(turn, !disclosure.open);
      this.refreshRows();
    }
  }

  private userReferences(text: string): boolean {
    return text.includes('@') || desktopSecretRanges(text).length > 0 || desktopMessageQuotes(text).length > 0 ||
      desktopMayHaveSkillReference(text);
  }

  @Builder
  private ReadOnlyUserMessage(message: TrajectoryItem) {
    Column() {
      if (this.userReferences(message.body)) {
        DesktopReferenceMessage({ text: message.body, bodySize: this.typography.textSize,
          bodyFamily: this.typography.textFamily, codeFamily: this.typography.codeFamily,
          nodeKey: 'desktopDirectUserReference-' + message.id })
      } else {
        Text(message.body).fontSize(this.typography.textSize).fontFamily(this.typography.textFamily)
          .fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.LocalDevice)
          .textSelectable(TextSelectableMode.SELECTABLE_FOCUSABLE)
          .padding({ left: 14, right: 14, top: 10, bottom: 10 }).constraintSize({ maxWidth: '82%' })
          .borderRadius(Radius.L).backgroundColor($r('app.color.workspace_panel'))
      }
    }.width('100%').alignItems(HorizontalAlign.End)
  }

  @Builder
  private ReadOnlyReasoning(text: string, id: string, preview: boolean) {
    Column() {
      DesktopReasoningHeader({ rowKey: 'desktopDirectReasoning-' + id, previewKey: 'desktopDirectReasoningPreview-' + id,
        preview: preview ? text.split('\n', 1)[0].replaceAll('**', '') : '',
        expanded: this.expandedReasoning.includes(id), bodySize: this.typography.textSize,
        bodyFamily: this.typography.textFamily,
        onToggle: (): void => {
          this.expansion.reasoning = this.expandedReasoning.includes(id) ?
            this.expandedReasoning.filter((key: string): boolean => key !== id) : [...this.expandedReasoning, id];
          this.expandedReasoning = this.expansion.reasoning;
        } })
      if (this.expandedReasoning.includes(id)) {
        Column() {
          MarkdownRenderer({ text: text, typography: this.typography, muted: true, localOnly: true })
        }.width('100%').padding({ left: this.typography.textSize + 8, top: 4, bottom: 4 })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private ReadOnlyAssistantMessage(item: DesktopTranscriptItem, row: DesktopTranscriptRow) {
    Column({ space: 7 }) {
      ForEach(item.assistantBlocks?.filter((block: DesktopSettledAssistantBlock): boolean =>
        block.kind === 'reasoning' && row.showReasoning) ?? [], (block: DesktopSettledAssistantBlock): void => {
        this.ReadOnlyReasoning(block.text, item.id + '-' + block.index, row.previewReasoning)
      }, (block: DesktopSettledAssistantBlock): string => block.index.toString())
      ForEach(item.assistantBlocks?.filter((block: DesktopSettledAssistantBlock): boolean => block.kind === 'text') ?? [],
        (block: DesktopSettledAssistantBlock): void => {
          MarkdownRenderer({ text: block.text, typography: this.typography, localOnly: true })
        }, (block: DesktopSettledAssistantBlock): string => block.index.toString())
      if (item.assistantBlocks === undefined && item.message?.body) {
        MarkdownRenderer({ text: item.message.body, typography: this.typography, localOnly: true })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private ReadOnlyContext(row: DesktopContextMessage) {
    DesktopContextMessageRow({ row: row, bodySize: this.typography.textSize, textFamily: this.typography.textFamily,
      codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily,
      open: this.expandedContexts.includes(row.id),
      onExpand: (): void => {
        this.expansion.contexts = this.expandedContexts.includes(row.id) ?
          this.expandedContexts.filter((id: string): boolean => id !== row.id) : [...this.expandedContexts, row.id];
        this.expandedContexts = this.expansion.contexts;
      } })
  }

  @Builder
  private TranscriptItem(item: DesktopTranscriptItem, row: DesktopTranscriptRow) {
    if (item.process !== undefined) {
      DesktopProcessPane({ group: item.process, grouped: row.groupProcess, localOnly: true,
        expanded: this.expandedProcesses.includes(item.id), inspected: this.inspectedTool,
        bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily,
        codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily,
        onToggle: (): void => {
          this.expansion.processes = this.expandedProcesses.includes(item.id) ?
            this.expandedProcesses.filter((id: string): boolean => id !== item.id) : [...this.expandedProcesses, item.id];
          this.expandedProcesses = this.expansion.processes;
        },
        onInspect: (id: string): void => {
          this.expansion.inspectedTool = this.inspectedTool === id ? '' : id;
          this.inspectedTool = this.expansion.inspectedTool;
        } })
    } else if (item.contextMessage !== undefined) {
      this.ReadOnlyContext(item.contextMessage)
    } else if (item.message !== undefined) {
      Column() {
        if (item.message.speaker === Speaker.USER) { this.ReadOnlyUserMessage(item.message) }
        else { this.ReadOnlyAssistantMessage(item, row) }
      }.key('desktopDirectMessage-' + item.id).width('100%')
    }
  }

  build() {
    Column({ space: 16 }) {
      ForEach(this.rows, (row: DesktopTranscriptRow): void => {
        if (row.process !== undefined) {
          DesktopTranscriptDisclosureRow({ disclosure: this.turnDisclosure(row.process.turn),
            fontSize: this.typography.textSize, onToggle: (): void => { this.toggleTurn(row.process?.turn ?? -1); } })
        } else if (row.item !== undefined) {
          this.TranscriptItem(row.item, row)
        }
      }, (row: DesktopTranscriptRow): string =>
        row.key + ':' + row.groupProcess + ':' + row.showReasoning + ':' + row.previewReasoning)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
