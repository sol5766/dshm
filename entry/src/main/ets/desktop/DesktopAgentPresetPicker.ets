import { getArray, getString } from 'connection';
import type { RpcResult } from 'connection';
import { desktopHostProblem } from './DesktopHostActions';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopPresetVisible } from './DesktopCodingTools';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

interface DesktopAgentPresetChoice {
  id: string;
  name?: string;
  description?: string;
  broken?: string;
}

interface DesktopPresetCaptionArgs {
  disabled: boolean;
}

class DesktopAgentPresetRosterRead {
  expires: number = Number.POSITIVE_INFINITY;
  readonly result: Promise<DesktopAgentPresetChoice[] | undefined>;

  constructor(host: DesktopHostActions) {
    this.result = host.call('agentPresets/list').then((reply: RpcResult): DesktopAgentPresetChoice[] | undefined => {
      this.expires = Date.now() + (reply.ok ? 15000 : 2000);
      if (!reply.ok) { return undefined; }
      const rows: DesktopAgentPresetChoice[] = [];
      for (const item of getArray(reply.value, 'presets') ?? []) {
        const id = getString(item, 'id');
        if (id) {
          rows.push({ id: id, name: getString(item, 'name'), description: getString(item, 'description'),
            broken: getString(item, 'broken') });
        }
      }
      return rows;
    }, (): undefined => {
      this.expires = Date.now() + 2000;
      return undefined;
    });
  }
}

const presetRosters = new WeakMap<DesktopHostActions, DesktopAgentPresetRosterRead>();

function readPresetRoster(host: DesktopHostActions): Promise<DesktopAgentPresetChoice[] | undefined> {
  const cached = presetRosters.get(host);
  if (cached !== undefined && cached.expires > Date.now()) { return cached.result; }
  const read = new DesktopAgentPresetRosterRead(host);
  presetRosters.set(host, read);
  return read.result;
}

export async function desktopCreatorAvailability(host: DesktopHostActions): Promise<boolean | undefined> {
  const roster = await readPresetRoster(host);
  return roster?.some((preset: DesktopAgentPresetChoice): boolean =>
    preset.id === 'cordis' && preset.broken === undefined);
}

// rc.4 display.ts 按发布名称区分内置与自定义。名称、描述和分组共用同一份表。
interface DesktopPresetCopy { id: string; name: Resource; description: Resource; }
const PRESET_COPY: DesktopPresetCopy[] = [
  { id: 'standard', name: $r('app.string.desktop_agent_preset_standard'), description: $r('app.string.desktop_agent_preset_standard_description') },
  { id: 'chat', name: $r('app.string.desktop_agent_preset_chat'), description: $r('app.string.desktop_agent_preset_chat_description') },
  { id: 'ptc', name: $r('app.string.desktop_agent_preset_ptc'), description: $r('app.string.desktop_agent_preset_ptc_description') },
  { id: 'minimal', name: $r('app.string.desktop_agent_preset_minimal'), description: $r('app.string.desktop_agent_preset_minimal_description') },
  { id: 'cordis', name: $r('app.string.desktop_agent_preset_cordis'), description: $r('app.string.desktop_agent_preset_cordis_description') }
];

export function desktopAgentPresetBuiltIn(id: string): boolean {
  return PRESET_COPY.some((row: DesktopPresetCopy): boolean => row.id === id);
}

export function desktopAgentPresetName(id: string, name?: string): ResourceStr {
  return name ?? PRESET_COPY.find((row: DesktopPresetCopy): boolean => row.id === id)?.name ?? id;
}

export function desktopAgentPresetDescription(id: string, name?: string, description?: string): ResourceStr {
  const copy = name === undefined ? PRESET_COPY.find((row: DesktopPresetCopy): boolean => row.id === id) : undefined;
  return copy?.description ?? (description || $r('app.string.desktop_agent_preset_no_description'));
}

function displayDescription(choice: DesktopAgentPresetChoice): ResourceStr {
  return desktopAgentPresetDescription(choice.id, choice.name, choice.description);
}

@Component
export struct DesktopAgentPresetPicker {
  host?: DesktopHostActions;
  @Prop @Watch('sessionChanged') sessionId: string = '';
  @Prop @Watch('projectionChanged') presetId: string = '';
  @Prop @Watch('closeMenu') editable: boolean = false;
  @Prop @Watch('closeMenu') developerTools: boolean = true;
  @State private choices: DesktopAgentPresetChoice[] = [];
  @State private accepted: string = '';
  @State private open: boolean = false;
  @State private busy: boolean = false;
  @State private hovered: boolean = false;
  private active: boolean = false;
  private version: number = 0;

  aboutToAppear(): void {
    this.active = true;
    this.load();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.version++;
  }

  private sessionChanged(): void {
    this.version++;
    this.accepted = '';
    this.busy = false;
    this.closeMenu();
  }

  private projectionChanged(): void { this.accepted = ''; }

  private closeMenu(): void { this.open = false; }

  private async load(): Promise<void> {
    const host = this.host;
    if (host === undefined) { return; }
    const choices = await readPresetRoster(host);
    if (this.active && this.host === host && choices !== undefined) { this.choices = choices; }
  }

  private currentId(): string { return this.accepted || this.presetId; }

  private currentName(): ResourceStr {
    const id = this.currentId();
    const choice = this.choices.find((row: DesktopAgentPresetChoice): boolean => row.id === id);
    // 只读投影（非 editable）不会加载候选表，choices 为空时这里曾直接回 id，
    // 于是内置预设显示成裸 "standard"；内置 id 应当同样走本地化表。
    return desktopAgentPresetName(id, choice?.name);
  }

  private available(): DesktopAgentPresetChoice[] {
    return this.choices.filter((choice: DesktopAgentPresetChoice): boolean =>
      desktopPresetVisible(choice.id, choice.name, this.developerTools));
  }

  private pickerDisabled(): boolean {
    return this.busy || this.available().length === 0;
  }

  // WebUI AgentPresetSeat.module.css:18-50：`.seat` 文字 label-primary，`:disabled` 取
  // label-quaternary；随包主题 CSS 未定义 quaternary 变量（var 落回继承），原生取既有弱化档
  // desktop_surface_label_tertiary。
  private captionColor(disabled: boolean): ResourceColor {
    return disabled ? $r('app.color.desktop_surface_label_tertiary') : $r('app.color.desktop_surface_label_primary');
  }

  private menuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomLeft, DESKTOP_RADIUS_LG);
    options.onDisappear = (): void => { this.closeMenu(); };
    return options;
  }

  private async select(choice: DesktopAgentPresetChoice): Promise<void> {
    this.closeMenu();
    const host = this.host;
    const owner = this.sessionId;
    if (!owner || !this.active || !this.editable || this.busy || host === undefined || this.currentId() === choice.id ||
        !desktopPresetVisible(choice.id, choice.name, this.developerTools)) { return; }
    this.busy = true;
    this.hovered = false;
    const version = ++this.version;
    const reply = await host.call('agentPresets/select', { 'agentId': owner, 'agentPreset': choice.id });
    if (version !== this.version || !this.active || host !== this.host || this.sessionId !== owner) { return; }
    this.busy = false;
    if (reply.ok && typeof reply.value === 'string' && reply.value) {
      this.accepted = reply.value;
    } else {
      const problem = desktopHostProblem(reply);
      this.getUIContext().getPromptAction().showToast({ message: problem ||
        $r('app.string.desktop_agent_preset_selection_failed') });
    }
  }

  @Builder
  private PresetMenu() {
    Menu() {
      ForEach(this.available(), (choice: DesktopAgentPresetChoice): void => {
        MenuItem({ content: desktopAgentPresetName(choice.id, choice.name), labelInfo: displayDescription(choice) })
          .key('desktopAgentPreset-' + choice.id).selectIcon(true).selected(this.currentId() === choice.id)
          // WebUI `Menu.module.css:235` 行 `:focus-visible` + `focus.css:2-13` 2px business 内缩环。
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onChange((): void => { this.select(choice); })
      }, (choice: DesktopAgentPresetChoice): string => choice.id)
    }
  }

  @Builder
  private Caption($$: DesktopPresetCaptionArgs) {
    Image($r('app.media.dsh_agent_preset_outline')).width(16).height(16).supportSvg2(true)
      .draggable(false).accessibilityLevel('no')
    Text(this.currentName()).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      .fontColor(this.captionColor($$.disabled)).flexShrink(1)
  }

  build() {
    Row() {
      if (this.editable) {
        if (this.choices.length > 0 && this.currentId()) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            // WebUI AgentPresetSeat + PresetPicker.tsx:139-141（图标 agent-preset-outline 16、chevron-down-outline 14）：
            // WebUI 的 AgentPresetSeat（AgentPresetSeat.module.css:13-50,119-122）：
            // 锚点 min-width 54；seat 13/20、500、label-primary、gap 4、min-height 28、
            // padding 0 8、radius-sm 8、max-width min(100%,240px)；展开/悬停底 interactive-bg-hover；
            // 禁用色 label-quaternary；chevron label-caption。
            Row({ space: 4 }) {
              this.Caption({ disabled: this.pickerDisabled() })
              Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_caption'))
                .draggable(false).accessibilityLevel('no')
            }.constraintSize({ minWidth: 0 })
          }.key('desktopAgentPresetPicker').height(28).constraintSize({ minWidth: 54, maxWidth: 240 })
          .padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
          .backgroundColor(this.open || (this.hovered && !this.pickerDisabled()) ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.hovered = hovered && !this.pickerDisabled(); })
          .accessibilityGroup(true).accessibilitySelected(this.open)
          .accessibilityText($r('app.string.desktop_a11y_agent_preset_picker'))
          .enabled(!this.pickerDisabled()).onClick((): void => {
            this.open = !this.open;
            if (this.open) { this.load(); }
          })
          .bindMenu(this.open, this.PresetMenu, this.menuOptions())
        }
      } else {
        Row({ space: 6 }) { this.Caption({ disabled: false }) }
          .key('desktopAgentPresetLabel').accessibilityGroup(true)
      }
    }
  }
}
