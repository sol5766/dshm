/**
 * 设置页「预设」分区（P4-5：从 `SettingsPane.build()` 的内联分支拆出的域组件）。
 *
 * ## 它拥有什么
 *
 * 官方 `settings-agent-presets` 这一页的两半：
 *   ① **预设名单卡片**（E161）：名字 / 说明 / id / 默认标记 / 随附或自定义，以及卡片动作；
 *   ② **`agent-*` 设置分区的编辑器**（E129）：让"新建会话用哪个预设"真的可改。
 *
 * ## 被保留下来的语义（都不是装饰）
 *
 * 1. **复制是创建自定义预设的唯一入口**（官方规则）⇒ **每张卡都有**「复制」，
 *    连随附只读预设也能被复制。
 * 2. **删除只对自定义预设开放**：`trust === 'system'` 是随附只读，
 *    连入口都不给（宿主也会拒绝）——而不是给一个点了必被拒的按钮。
 * 3. **删除走两步确认**（先「确认删除 / 取消」）——这是不可逆动作。
 * 4. **查看是只读查看器**（E173，官方对随附预设就是"在只读查看器里打开"）。
 * 5. **"预设没有可读文本"要说清楚**：宿主返回空串时说明可能的原因，不显示空白面板。
 * 6. **预设只在会话创建时固定** ⇒ 这里改的是**此后新建会话**的默认值，已存在的会话不受影响
 *    （这句话必须留在页面上，否则用户会以为改了当前会话）。
 *
 * ## 组件内状态（三个，都不上宿主）
 *
 * `confirmingId` / `viewedId` / `viewedContent` 都是**一次交互内的临时态**，
 * 关掉设置页就没有意义，所以不进 `NavigationState`（对照那些"刷新后应当恢复"的选中态）。
 *
 * ## 一处例外（如实记录）：查看动作直接调中枢
 *
 * 查看是**纯读取**、无副作用、也不改变其它页面状态；为它再往 `Index` 穿一层 prop
 * 只会增加耦合（与 `SettingsModels.providerCandidates()` 同一类例外）。
 * 写入类动作（复制 / 删除）仍走宿主回调，因为它们要影响"下一步做什么"（提示语落在宿主页上）。
 */

import { window } from '@kit.ArkUI';
import { dialogMaterial } from 'platform';
import {
  AgentPresetRow,
  Dur,
  Fs,
  Radius,
  SessionHub,
  SettingGroup,
  SettingItem,
  Sp,
  presetIsBundled
} from 'appstate';
import { SettingRow } from './SettingRow';
import { desktopAgentPresetBuiltIn, desktopAgentPresetDescription, desktopAgentPresetName } from '../desktop/DesktopAgentPresetPicker';
import type { DesktopHostActions } from '../desktop/DesktopHostActions';
import { readDesktopPresetComposition } from '../desktop/DesktopPresetComposition';
import { DesktopPresetViewer } from '../desktop/DesktopPresetViewer';
import { DesktopPresetGuide, desktopPresetGuideCopy } from '../desktop/DesktopPresetGuide';
import type { DesktopPresetGuideCopy } from '../desktop/DesktopPresetGuide';
import { writeDesktopPresetDefault } from '../desktop/DesktopPresetDefaults';
import type { DesktopPresetDefaultSync } from '../desktop/DesktopPresetDefaults';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

interface DesktopPresetViewport {
  width: number;
  height: number;
}

// WebUI `.cards`：`repeat(auto-fill, minmax(268px, 1fr))` + `gap: 12px`
//（AgentPresetSection.module.css:43-51）；容器至少 268×2+12=548 才排两列。
const DESKTOP_PRESET_CARD_MIN_VP: number = 268;
const DESKTOP_PRESET_GRID_GAP_VP: number = 12;
const DESKTOP_PRESET_GRID_TWO_COL_VP: number = DESKTOP_PRESET_CARD_MIN_VP * 2 + DESKTOP_PRESET_GRID_GAP_VP;

/** 设置页「预设」分区 */
@Component
export struct SettingsPresets {
  /** Agent 预设名单（E159/E160：`agentPresets/list` 实测形状；`trust === 'system'` = 随附只读） */
  @Prop presets: AgentPresetRow[] = [];
  /** 名单读取结论（非空必须显示：读不到 ≠ 没有预设） */
  @Prop note: string = '';
  /** **全部**设置分区（含被「通用」策展隐藏的 `agent-*`）——预设编辑器要从这里取 */
  @Prop allGroups: SettingGroup[] = [];
  @Prop desktopViewer: boolean = false;
  @Prop @Watch('presetCorrectionChanged') presetCorrection: number = 0;
  @Prop presetProblem: ResourceStr = '';
  @Prop correctingDefault: boolean = false;
  compositionHost?: DesktopHostActions;
  startCreator?: () => void;
  capturePresetDefaultSync?: () => DesktopPresetDefaultSync | undefined;
  /** 复制（官方唯一的创建入口；随附预设也能复制） */
  onCopy: (from: string, name: string) => void = () => {
  };
  /** 删除（宿主强制"随附预设不可写"，并把它的原话转达给用户） */
  onDelete: (id: string) => void = () => {
  };
  /** 设置项的三个写入口（`agent-*` 分区里会有开关/单选/文本项） */
  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  /** 已按过一次「删除」、等待确认的预设 id（两步确认） */
  @State confirmingId: string = '';
  /** 正在查看的预设 id（空 = 未查看） */
  @State viewedId: string = '';
  /** 只读查看器当前展示的预设内容（E173） */
  @State viewedContent: ResourceStr = '';
  @State private viewerProblem: string = '';
  /** 当前悬停的预设卡 id：WebUI `.card:hover:not(.cardActive)` 只给非当前预设铺 hover 底。 */
  @State private hoveredPresetId: string = '';
  @State private savingDefault: boolean = false;
  @State private creatorHovered: boolean = false;
  /** 卡脚帮助钮 hover / focus 的按钮 key：WebUI `.helpButton:hover` 墨色 tertiary→primary，
   *  ghost 按钮 hover 底 interactive-bg-hover（`desktop_surface_hover`）。 */
  @State private helpHoverKey: string = '';
  @State private helpFocusKey: string = '';
  /** 卡脚查看（浏览）图标钮 hover 的预设 id：WebUI `.iconButton:hover` 底 interactive-bg-hover + 墨色 primary。 */
  @State private browseHoverId: string = '';
  @State private defaultProblem: ResourceStr = '';
  private viewerActive: boolean = false;
  private viewerRequest: number = 0;
  private viewerOpening: boolean = false;
  private viewerDialog: number = -1;

  aboutToAppear(): void {
    this.viewerActive = true;
  }

  private presetCorrectionChanged(): void {
    if (this.viewerActive && this.desktopViewer && this.presetCorrection > 0) {
      SessionHub.shared().refreshAgentPresets();
    }
  }

  aboutToDisappear(): void {
    this.viewerActive = false;
    this.viewerRequest++;
    this.hoveredPresetId = '';
    this.creatorHovered = false;
    this.helpHoverKey = '';
    this.helpFocusKey = '';
    this.browseHoverId = '';
    this.closePresetViewer();
  }

  /**
   * 预设卡底色，对齐 WebUI `AgentPresetSection.module.css:59-77`：
   *   静止 `.card` = settings-card-fill（bg-layer-2 → `desktop_surface_layer2`）；
   *   悬停 `.card:hover:not(.cardActive)` = interactive-bg-hover（`desktop_surface_hover`）；
   *   当前预设 `.cardActive` = bg-module-platform（`composer_selector_fill`，与步进器同值令牌），
   *   且 active 不再被悬停改色。此前 active/悬停都用了另一种不透明灰，和 WebUI 差一档。
   */
  private presetCardFill(p: AgentPresetRow): ResourceColor {
    if (this.desktopViewer && p.isDefault) { return $r('app.color.composer_selector_fill'); }
    return this.hoveredPresetId === p.id ? $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer2');
  }

  private presetHover(id: string, hovered: boolean): void {
    if (hovered) { this.hoveredPresetId = id; }
    else if (this.hoveredPresetId === id) { this.hoveredPresetId = ''; }
  }

  private closePresetViewer(): void {
    if (this.viewerDialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(this.viewerDialog); }
  }

  private presetLabel(row: AgentPresetRow): string {
    const label = desktopAgentPresetName(row.id, row.name || undefined);
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? row.id;
  }

  private viewerFailed(problem: string = ''): void {
    this.viewerProblem = problem || (this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_preset_view_failed').id) ?? '');
  }

  @Builder
  private PresetViewer(name: string, yaml: string, maxHeight: number) {
    DesktopPresetViewer({ presetName: name, yaml: yaml, maxCodeHeight: maxHeight,
      onClose: (): void => { this.closePresetViewer(); } })
  }

  @Builder
  private PresetGuide(name: string, guide: DesktopPresetGuideCopy, usage: boolean) {
    DesktopPresetGuide({ presetName: name, copy: guide, initialUsage: usage,
      onClose: (): void => { this.closePresetViewer(); } })
  }

  private presetViewport(): DesktopPresetViewport {
    const ui = this.getUIContext();
    const name = ui.getWindowName();
    if (name) {
      try {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        return { width: Math.max(1, ui.px2vp(rect.width) - 32), height: ui.px2vp(rect.height) };
      } catch (_) {}
    }
    return { width: 720, height: 1000 };
  }

  private async viewPresetComposition(row: AgentPresetRow): Promise<void> {
    if (!this.viewerActive || this.viewerOpening || this.viewerDialog >= 0) { return; }
    this.viewerProblem = '';
    const host = this.compositionHost;
    if (host === undefined) { this.viewerFailed(); return; }
    const request = ++this.viewerRequest;
    try {
      const composition = await readDesktopPresetComposition(host, row.id);
      if (!this.viewerActive || request !== this.viewerRequest) { return; }
      const yaml = composition.yaml;
      if (yaml === undefined) { this.viewerFailed(composition.problem); return; }
      const label = this.presetLabel(row);
      const viewport = this.presetViewport();
      await this.openPresetReader(request, 'desktopPresetView-' + row.id, Math.min(720, viewport.width), undefined,
        (): void => { this.PresetViewer(label, yaml, Math.min(560, viewport.height * 0.6)); });
    } catch (_) {
      if (this.viewerActive && request === this.viewerRequest) { this.viewerFailed(); }
    }
  }

  private viewPresetGuide(row: AgentPresetRow, usage: boolean): void {
    if (!this.viewerActive || this.viewerOpening || this.viewerDialog >= 0 || !this.desktopBuiltIn(row)) { return; }
    const guide = desktopPresetGuideCopy(row.id);
    if (guide === undefined) { return; }
    this.viewerProblem = '';
    const request = ++this.viewerRequest;
    const label = this.presetLabel(row);
    const viewport = this.presetViewport();
    this.openPresetReader(request, this.guideActionId(row.id, usage), Math.min(640, viewport.width),
      Math.min(600, Math.max(1, viewport.height - 32)), (): void => { this.PresetGuide(label, guide, usage); });
  }

  private async openPresetReader(request: number, trigger: string, readerWidth: number, readerHeight: number | undefined,
    content: CustomBuilder): Promise<void> {
    const ui = this.getUIContext();
    const prompt = ui.getPromptAction();
    try {
      const material = dialogMaterial();
      this.viewerOpening = true;
      const id = await prompt.openCustomDialog({
        builder: content, alignment: DialogAlignment.Center,
        width: readerWidth, height: readerHeight, autoCancel: true, isModal: true, cornerRadius: 28,
        systemMaterial: material,
        maskColor: $r('app.color.desktop_settings_mask'),
        backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,
        onDidDisappear: (): void => {
          if (request !== this.viewerRequest) { return; }
          this.viewerDialog = -1;
          this.viewerOpening = false;
          setTimeout((): void => {
            if (this.viewerActive && request === this.viewerRequest) {
              ui.getFocusController().requestFocus(trigger);
            }
          }, 0);
        }
      });
      if (this.viewerActive && request === this.viewerRequest && this.viewerOpening) { this.viewerDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.viewerActive && request === this.viewerRequest) { this.viewerFailed(); }
    } finally {
      if (request === this.viewerRequest) { this.viewerOpening = false; }
    }
  }

  /** `agent-*` 设置分区（E129：Agent 预设相关，官方在设置里有专门分区） */
  private agentGroups(): SettingGroup[] {
    const out: SettingGroup[] = [];
    for (let i = 0; i < this.allGroups.length; i++) {
      const g: SettingGroup = this.allGroups[i];
      if (g.title.startsWith('agent-')) {
        out.push(g);
      }
    }
    return out;
  }

  /**
   * 只读查看器要显示的内容。
   *
   * 【为什么把 Promise 留在组件里】它只写组件自己的 `viewedContent`，
   * 失败信息也只对这一次查看有意义 ⇒ 让它出组件反而要往上传错误分支。
   */
  private readPreset(id: string): void {
    this.viewedId = id;
    this.viewedContent = $r('app.string.desktop_settings_presets_reading');
    SessionHub.shared().readAgentPreset(id).then((text: string) => {
      this.viewedContent = text.length > 0
        ? text
        : $r('app.string.desktop_settings_presets_empty_response');
    }).catch((e: Object) => {
      this.viewedContent = $r('app.string.desktop_settings_presets_read_failed', (e as Error).message);
    });
  }

  private hasCreator(): boolean {
    return this.startCreator !== undefined && this.presets.some((row: AgentPresetRow): boolean => row.id === 'cordis');
  }

  private desktopBuiltIn(row: AgentPresetRow): boolean {
    return !row.name && desktopAgentPresetBuiltIn(row.id);
  }

  private desktopPresetRows(builtIn: boolean): AgentPresetRow[] {
    return this.presets.filter((row: AgentPresetRow): boolean => this.desktopBuiltIn(row) === builtIn);
  }

  private async makeDefault(row: AgentPresetRow): Promise<void> {
    const host = this.compositionHost;
    if (this.savingDefault || this.correctingDefault || row.isDefault || row.broken !== undefined || host === undefined) { return; }
    const sync = this.capturePresetDefaultSync?.();
    this.savingDefault = true;
    this.defaultProblem = '';
    try {
      const problem = await writeDesktopPresetDefault(host, row.id, async (): Promise<string | undefined> => {
        const rows = await SessionHub.shared().refreshAgentPresets();
        return rows?.find((preset: AgentPresetRow): boolean => preset.isDefault)?.id;
      }, sync);
      if (this.viewerActive) { this.defaultProblem = problem ?? ''; }
    } catch (_) {
      if (this.viewerActive) { this.defaultProblem = $r('app.string.desktop_preset_default_save_failed'); }
    } finally {
      if (this.viewerActive) { this.savingDefault = false; }
    }
  }

  private guideActionId(id: string, usage: boolean): string {
    return (usage ? 'desktopPresetHowTo-' : 'desktopPresetExplanation-') + id;
  }

  @Builder
  private GuideAction(row: AgentPresetRow, usage: boolean) {
    // WebUI PresetHelpButtons 调 Button ghost 未传 size ⇒ 默认 md 36px、Radius.M(12) 覆盖 `.helpButton`
    // 的 min-height 28 / radius-sm（R116，docs/HANDOFF-20261219-main-merge.md）；12/18 tertiary、padding 5px 6px。
    // `:hover` / `:focus-visible` 墨色转 label-primary，ghost 叠加 interactive-bg-hover 底。
    // 自绘 wash 必须显式关掉系统 HoverEffect（见 docs/PITFALLS.md 20261214 hover 条）。
    // ArkTS ButtonAttribute 不支持 .lineHeight：12/18 文本放内嵌 Text，Button 承载 36/r12/6-5 几何与交互。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text(usage ? $r('app.string.desktop_preset_guide_usage') : $r('app.string.desktop_preset_guide_explanation'))
        .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 帮助钮 12/18（W:AgentPresetSection.module.css:285-301 的 .helpButton）
        .fontColor(this.helpHoverKey === this.guideActionId(row.id, usage) ||
          this.helpFocusKey === this.guideActionId(row.id, usage) ?
          $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
    }.key(this.guideActionId(row.id, usage)).id(this.guideActionId(row.id, usage))
      .padding({ left: 6, right: 6, top: 5, bottom: 5 }).height(36).borderRadius(Radius.M)
      .accessibilityText(usage ? $r('app.string.desktop_preset_guide_usage') : $r('app.string.desktop_preset_guide_explanation'))
      .backgroundColor(this.helpHoverKey === this.guideActionId(row.id, usage) ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => {
        const key = this.guideActionId(row.id, usage);
        if (hovered) { this.helpHoverKey = key; } else if (this.helpHoverKey === key) { this.helpHoverKey = ''; }
      })
      .onFocus((): void => { this.helpFocusKey = this.guideActionId(row.id, usage); })
      .onBlur((): void => {
        const key = this.guideActionId(row.id, usage);
        if (this.helpFocusKey === key) { this.helpFocusKey = ''; }
      })
      .onClick((): void => { this.viewPresetGuide(row, usage); })
      // WebUI `AgentPresetSection.module.css:293` `.helpButton:focus-visible` + `focus.css:2-13` 2px 内缩环。
      .focusBox(desktopFocusBox()).focusOnTouch(false)
  }

  @Builder
  private DesktopPresetGroup(builtIn: boolean) {
    if (this.desktopPresetRows(builtIn).length > 0 || (!builtIn && this.hasCreator())) {
      // WebUI `.group`（AgentPresetSection.module.css:25-29）是 gap 10；内部卡片网格 `.cards`
      //（:43-51）自身 gap 12。GridRow 只包卡片，组标题与新建入口按 10 的节距排在组外。
      Column({ space: 10 }) {
        Text(builtIn ? $r('app.string.desktop_preset_group_built_in') : $r('app.string.desktop_preset_group_custom'))
          .fontSize(Fs.CAPTION).lineHeight(16) // token-exempt: WebUI 分组标签 12/16（W:AgentPresetSection.module.css:36-41），行高随字号成对写出
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_tertiary'))
          .width('100%')
        GridRow({
          columns: { xs: 1, sm: 2 },
          breakpoints: {
            value: [DESKTOP_PRESET_GRID_TWO_COL_VP.toString() + 'vp'],
            reference: BreakpointsReference.ComponentSize
          },
          gutter: { x: DESKTOP_PRESET_GRID_GAP_VP, y: DESKTOP_PRESET_GRID_GAP_VP }
        }) {
          ForEach(this.desktopPresetRows(builtIn), (row: AgentPresetRow): void => {
            GridCol({ span: 1 }) {
              this.presetCard(row)
            }.id('desktopPresetCell-' + row.id)
          }, (row: AgentPresetRow): string => JSON.stringify([row.id, row.name, row.description, row.isDefault ? '1' : '0', row.broken ?? '']))
        }
        .width('100%')
        .id('desktopPresetGrid-' + (builtIn ? 'builtIn' : 'custom'))
        if (!builtIn && this.hasCreator()) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 6 }) {
              Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
              Text($r('app.string.desktop_preset_create')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 新建卡 14/22，行高与字号成对
                .fontColor($r('sys.color.font_primary')).flexShrink(1)
            }
          }.key('desktopPresetCreateInCreator').width('100%').height(44).borderRadius(Radius.L)
            // WebUI `.creatorButton`（AgentPresetSection.module.css:390-417）：1px dashed border-l3。
            .border({ width: 1, style: BorderStyle.Dashed, color: $r('app.color.desktop_hairline_l3') })
            .backgroundColor(this.creatorHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.creatorHovered = hovered; })
            .enabled(!this.savingDefault && !this.correctingDefault)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.startCreator?.(); }).fontSize(Fs.SECONDARY)
        }
      }
      .width('100%')
      // D-11：两组之间再加 8（W:AgentPresetSection.module.css:32-34 `.group + .group` margin-top:8）；
      // 根节距 24 不动（见 build 的 `.section` gap）。
      .margin({ top: builtIn ? 0 : 8 })
    }
  }

  build() {
    // WebUI `.section` gap 24（AgentPresetSection.module.css:1-7）。
    Column({ space: Sp.XL }) {
      if (this.viewerProblem.length > 0) {
        Text(this.viewerProblem).key('desktopPresetViewerError').fontSize(Fs.CAPTION).width('100%')
          .fontColor($r('app.color.desktop_state_error_primary'))
      }
      if (this.defaultProblem !== '') {
        Text(this.defaultProblem).key('desktopPresetDefaultError').fontSize(Fs.CAPTION).width('100%')
          .fontColor($r('app.color.desktop_state_error_primary'))
      }
      if (this.desktopViewer && this.presetProblem !== '') {
        Text(this.presetProblem).key('desktopPresetReconciliationError').fontSize(Fs.CAPTION).width('100%')
          .fontColor($r('app.color.desktop_state_error_primary'))
      }
      if (this.note.length > 0) {
        Text(this.note)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
          .padding(Sp.M)
          .borderRadius(Radius.M)
          .backgroundColor($r('app.color.desktop_settings_panel'))
      }
      if (this.desktopViewer) {
        Column({ space: 4 }) {
          // WebUI 的分区标题是 16/24、字重 500（dsh-client-ui-agent-preset/src/client/
          // AgentPresetSection.module.css:9 的 .title）；此前 20 号，比内容里的卡片名还大，
          // 和「引言 14/22」并列时层级过重。
          Text($r('app.string.desktop_preset_section_title')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: WebUI 分区标题 16/24（W:AgentPresetSection.module.css:9 的 .title）
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary'))
          Text($r('app.string.desktop_preset_section_intro')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 分区引言 14/22，行高与字号成对
            .fontColor($r('app.color.desktop_surface_label_tertiary'))
        }.width('100%').alignItems(HorizontalAlign.Start)
        this.DesktopPresetGroup(true)
        this.DesktopPresetGroup(false)
      } else if (this.presets.length > 0) {
        Text($r('app.string.desktop_settings_presets_legacy_title'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
        ForEach(this.presets, (p: AgentPresetRow) => {
          this.presetCard(p)
        }, (p: AgentPresetRow) => p.id)
        Text($r('app.string.desktop_settings_presets_legacy_intro'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
      if (this.agentGroups().length === 0) {
        Text($r('app.string.desktop_settings_presets_no_groups'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      } else {
        ForEach(this.agentGroups(), (group: SettingGroup) => {
          this.agentGroup(group)
        }, (group: SettingGroup) => group.title)
      }
      if (!this.desktopViewer) {
        Text($r('app.string.desktop_settings_presets_fixed_at_creation'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
    }
    .width('100%')
  }

  /** 一张预设卡：名字 / 默认标记 / 随附或自定义 / 说明 / id / 三个动作 */
  @Builder
  presetCard(p: AgentPresetRow) {
    Column() {
      if (this.desktopViewer) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.PresetCardDetails(p)
        }.key('desktopPresetMakeDefault-' + p.id).width('100%').height(LayoutPolicy.wrapContent)
          // WebUI `.cardMain`（AgentPresetSection.module.css:178-192）自带 14/16/12 内距，
          // 卡片本身不再加第二层 padding；圆角只在上半 xl xl 0 0。
          .padding(0).borderRadius({ topLeft: Radius.XL, topRight: Radius.XL })
          .backgroundColor(Color.Transparent)
          // WebUI `.cardMain` 是 appearance:none 的裸按钮，hover 只由卡片背景表达；
          // 不关掉 ArkUI Button 内建高亮，会和下面 8% 白的 hover 底叠成两层。
          .hoverEffect(HoverEffect.None)
          .enabled((!this.savingDefault && !this.correctingDefault) || p.broken !== undefined)
          .accessibilitySelected(p.isDefault)
          .accessibilityDescription(p.broken ?? '')
          .accessibilityText(p.broken !== undefined ? $r('app.string.desktop_preset_default_broken_action', this.presetLabel(p)) :
            p.isDefault ? $r('app.string.desktop_preset_default_in_use_action', this.presetLabel(p)) :
            $r('app.string.desktop_preset_default_action', this.presetLabel(p)))
          // WebUI `AgentPresetSection.module.css:146-147,198-199` `.cardMain:focus-visible` 2px 内缩环。
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.makeDefault(p); })
      } else {
        this.PresetCardDetails(p)
      }
      // D-10：卡脚做成独立操作条（0.5 上边线 + padding 6/10 + 动作文字三级色；
      // WebUI `.cardFoot`（AgentPresetSection.module.css:268-276）：padding 6/10、gap 2、
      // 动作靠右并垂直居中；帮助钮实际 36 高（ghost 默认 md），故 Row 不写死高度、随子项自适应，
      // 图标钮仍 28，底栏 padding 6/10 不变。
      Column() {
      Row({ space: 2 }) {
        if (!this.desktopViewer) {
          // WebUI 动作是 `<button>`（AgentPresetSection.tsx:154-183）：可 Tab 聚焦、Enter/Space 激活。
          // 12/18、tertiary、最小 28 高命中区；保留 `.cardFoot` gap 2 与原有文案。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text($r('app.string.desktop_settings_presets_copy')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 动作文字 12/18，行高与字号成对
              .fontColor($r('sys.color.font_tertiary'))
          }.height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S).hoverEffect(HoverEffect.None)
            .accessibilityText($r('app.string.desktop_settings_presets_copy'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              this.onCopy(p.id, p.name);
            }).fontSize(Fs.COMPACT)
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text(this.viewedId === p.id ? $r('app.string.desktop_settings_presets_collapse') :
              $r('app.string.desktop_settings_presets_view'))
              .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 动作文字 12/18，行高与字号成对
              .fontColor($r('sys.color.font_tertiary'))
          }.height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S).hoverEffect(HoverEffect.None)
            .accessibilityText(this.viewedId === p.id ? $r('app.string.desktop_settings_presets_collapse') :
              $r('app.string.desktop_settings_presets_view'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              if (this.viewedId === p.id) {
                this.viewedId = '';
                this.viewedContent = '';
                return;
              }
              this.readPreset(p.id);
            }).fontSize(Fs.COMPACT)
        }
        if (!this.desktopViewer && !presetIsBundled(p)) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text(this.confirmingId === p.id ? $r('app.string.desktop_settings_presets_confirm_delete') :
              $r('app.string.desktop_settings_presets_delete'))
              .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 动作文字 12/18，行高与字号成对
              .fontColor($r('app.color.desktop_state_error_primary'))
          }.height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S).hoverEffect(HoverEffect.None)
            .accessibilityText(this.confirmingId === p.id ?
              $r('app.string.desktop_settings_presets_confirm_delete') :
              $r('app.string.desktop_settings_presets_delete'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              if (this.confirmingId === p.id) {
                this.confirmingId = '';
                this.onDelete(p.id);
              } else {
                this.confirmingId = p.id;
              }
            }).fontSize(Fs.COMPACT)
          if (this.confirmingId === p.id) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Text($r('app.string.desktop_settings_presets_cancel')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 动作文字 12/18，行高与字号成对
                .fontColor($r('sys.color.font_tertiary'))
            }.height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S).hoverEffect(HoverEffect.None)
              .accessibilityText($r('app.string.desktop_settings_presets_cancel'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => {
                this.confirmingId = '';
              }).fontSize(Fs.COMPACT)
          }
        }
        if (this.desktopViewer) {
          if (this.desktopBuiltIn(p)) {
            Row({ space: 4 }) {
              this.GuideAction(p, false)
              this.GuideAction(p, true)
            }
          }
          Blank()
          // WebUI `.iconButton`（AgentPresetSection.module.css:303-323）：transparent、radius-sm、
          // padding 6、墨色 label-tertiary；`:hover` 底 interactive-bg-hover（`.iconButton:hover`
          // 写 bg-layer-1，按任务口径用同档 hover 底 `desktop_surface_hover`）+ 墨色 label-primary。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_preset_browse')).width(16).height(16).supportSvg2(true)
              .colorFilter(this.browseHoverId === p.id ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
              .draggable(false).accessibilityLevel('no')
          }.key('desktopPresetView-' + p.id).id('desktopPresetView-' + p.id)
            .width(28).height(28).borderRadius(Radius.S).padding(6)
            .backgroundColor(this.browseHoverId === p.id ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.browseHoverId = p.id; } else if (this.browseHoverId === p.id) { this.browseHoverId = ''; }
            })
            .accessibilityText($r('app.string.desktop_preset_view_action', this.presetLabel(p)))
            .onClick((): void => { this.viewPresetComposition(p); })
            // WebUI `AgentPresetSection.module.css:325-326` `.iconButton:focus-visible` 2px 内缩环。
            .focusBox(desktopFocusBox()).focusOnTouch(false)
        }
      }
      .width('100%').alignItems(VerticalAlign.Center).justifyContent(FlexAlign.End)
      }
      .width('100%')
      .borderWidth({ top: DESKTOP_HAIRLINE_BORDER }).borderColor($r('app.color.desktop_hairline_l2'))
      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
      if (this.viewedId === p.id) {
        Column() {
          Text(this.viewedContent)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
            .width('100%')
            .padding(Sp.S)
            .borderRadius(Radius.S)
            .backgroundColor($r('app.color.desktop_settings_badge_fill'))
        }.width('100%').padding({ left: 10, right: 10, bottom: 10 })
      }
    }
    .width('100%')
    // 外框恒为 radius-xl(20)（AgentPresetSection.module.css:53-60 的 `.card`）；正文/卡脚各自持有内距。
    .borderRadius(Radius.XL)
    // WebUI `.card` 恒有 0.5 settings-card-stroke（border-l4）；`.cardActive` 换成 border-selected
    // （neutral-bluish-400 = #ADB2B8，明暗同值），`.cardBroken` 换成 state-error-primary
    // （W:AgentPresetSection.module.css:53-88）。新错误令牌 `desktop_state_error_primary` 与
    // WebUI `--dsw-alias-state-error-primary` 同值（亮 #EC1313 / 暗 #F25A5A）。
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: p.broken !== undefined ? $r('app.color.desktop_state_error_primary') :
      p.isDefault ? '#ADB2B8' : $r('app.color.desktop_hairline_l4') }) // token-exempt: border-selected 无同名资源令牌（#ADB2B8，与 AppearanceOption 同档）
    .backgroundColor(this.presetCardFill(p))
    // WebUI `.card`（AgentPresetSection.module.css:59）过渡 border-color / background .16s。
    .animation({ duration: Dur.NORMAL, curve: Curve.Ease })
    .hoverEffect(HoverEffect.None)
    .onHover((hovered: boolean): void => { this.presetHover(p.id, hovered); })
  }

  @Builder
  private PresetCardDetails(p: AgentPresetRow) {
    // WebUI `.cardMain`（AgentPresetSection.module.css:178-192）：padding 14/16/12、gap 12；
    // `.cardHead`（:203-212）gap 12，左侧 `.cardIdentity`（:214-220）gap 6，右侧 `.cardId`
    //（:256-266）11/21 等宽、最宽 35%。
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        Row({ space: 6 }) {
          // WebUI 的卡片名是 15 / 600 / 1.4（AgentPresetSection.module.css:222 的 .cardName），
          // 换算行高 15×1.4 = 21；此前 16/Medium（500），与分区标题、正文都拉不开差距。
          Text(this.desktopViewer ? desktopAgentPresetName(p.id, p.name || undefined) : p.name || p.id)
            .fontSize(Fs.SUBHEAD).lineHeight(21) // token-exempt: WebUI 卡片名 15×1.4=21（W:AgentPresetSection.module.css:222 的 .cardName）
            .fontWeight(600).fontColor($r('app.color.desktop_surface_label_primary')).flexShrink(1)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.desktopViewer && p.broken !== undefined) {
            // A2-R6（D:/Temp/dshm-alignment/a2-settings.md:179-183）：WebUI 的 `.brokenBadge`
            // 是通用 Tag 药丸（dsh-client-ui-agent-preset/src/client/AgentPresetSection.module.css:90-100：
            // radius 999 / padding 1px 8px / 11px / line-height 17 / weight 500，底 state-error-primary、
            // 字 bg-layer-3），并沿用 dsh-client-ui-primitives/src/Tag.module.css:4 的药丸度量。
            // 原生此前只有 12 号红字、没有底与内边距，和下面的灰药丸并列时形状对不上；
            // 这里直接复用 SettingRow.ets:537-557 那套 Tag 药丸的数值（11/17/500、1/8、999），
            // 并把底色/字色换成 WebUI 真源：底 desktop_state_error_primary、字 desktop_surface_layer3（bg-layer-3）。
            Text($r('app.string.desktop_preset_default_broken'))
              .fontSize(Fs.MICRO)
              .lineHeight(17) // token-exempt: Tag 药丸行高 17（W:Tag.module.css:4 的通用药丸度量，与 11 号成对）
              .fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.desktop_surface_layer3'))
              .padding({ left: 8, right: 8, top: 1, bottom: 1 })
              .borderRadius(Radius.PILL)
              .backgroundColor($r('app.color.desktop_state_error_primary'))
          }
          if (p.isDefault) {
            // WebUI `Tag tone="solid"`（AgentPresetSection.tsx:164-166；Tag.module.css:4-14,21-24）：
            // 药丸 999、padding 1px 8px、11/17/500；底 label-primary、字 bg-layer-3。
            // 保留 isDefault 语义与既有资源键（desktopViewer 用 inUse，旧列表沿用 default_badge）。
            Text(this.desktopViewer ? $r('app.string.desktop_preset_default_in_use') :
              $r('app.string.desktop_settings_presets_default_badge'))
              .fontSize(Fs.MICRO)
              .lineHeight(17) // token-exempt: Tag 药丸 11/17（W:Tag.module.css:4-14）
              .fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.desktop_surface_layer3'))
              .padding({ left: 8, right: 8, top: 1, bottom: 1 })
              .borderRadius(Radius.PILL)
              .backgroundColor($r('sys.color.font_primary'))
          }
          if (!this.desktopViewer || !p.isDefault) {
            // WebUI `Tag tone="outline"`（Tag.module.css:4-19）：同药丸度量 + 0.5 border-l4 + label-tertiary。
            Text(this.desktopViewer ? (this.desktopBuiltIn(p) ? $r('app.string.desktop_preset_group_built_in') :
              $r('app.string.desktop_preset_group_custom')) : (presetIsBundled(p) ?
              $r('app.string.desktop_settings_presets_bundled_badge') :
              $r('app.string.desktop_settings_presets_custom_badge')))
              .fontSize(Fs.MICRO)
              .lineHeight(17) // token-exempt: Tag 药丸 11/17（W:Tag.module.css:4-19）
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_tertiary'))
              .padding({ left: 8, right: 8, top: 1, bottom: 1 })
              .borderRadius(Radius.PILL)
              .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
          }
        }.layoutWeight(1).alignItems(VerticalAlign.Center)
        Text(p.id).fontSize(Fs.MICRO).lineHeight(21) // token-exempt: WebUI 预设 id 11/21 等宽（W:AgentPresetSection.module.css:256 的 .cardId）
          .fontFamily('monospace')
          .fontColor($r('app.color.desktop_surface_label_tertiary')).constraintSize({ maxWidth: '35%' })
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.width('100%').alignItems(VerticalAlign.Top)
      if (this.desktopViewer || p.description.length > 0) {
        /*
         * WebUI 的卡片描述是 13 / 1.55（AgentPresetSection.module.css:237 的 .cardDesc，
         * line-clamp 4）；换算行高 13×1.55 ≈ 20。此前 12 号且不限行，长描述会把卡片撑得很高。
         */
        Text(this.desktopViewer ? desktopAgentPresetDescription(p.id, p.name || undefined, p.description) : p.description)
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI 卡片描述 13×1.55≈20（W:AgentPresetSection.module.css:237 的 .cardDesc）
          .fontColor($r('app.color.desktop_surface_label_secondary')).width('100%')
          .maxLines(4).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (this.desktopViewer && p.broken) {
        // WebUI `.cardBrokenReason`（AgentPresetSection.module.css:156-175）在指针设备上视觉隐藏，
        // 触屏回退为正文墨色；原生保留可见诊断，沿用错误语义色。
        Text(p.broken).key('desktopPresetBrokenReason-' + p.id)
          .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 16, right: 16, top: 14, bottom: 12 })
  }

  /** 一个 `agent-*` 分区（组标题 + 组内设置项） */
  @Builder
  agentGroup(group: SettingGroup) {
    Column({ space: Sp.XS }) {
      Text(group.title)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
      ForEach(group.items, (item: SettingItem) => {
        SettingRow({
          item: item,
          onToggleSetting: (key: string, value: boolean) => {
            this.onToggleSetting(key, value);
          },
          onPickChoice: (key: string, current: string) => {
            this.onPickChoice(key, current);
          },
          onEditText: (it: SettingItem) => {
            this.onEditText(it);
          },
          onEditStruct: (it: SettingItem) => {
            this.onEditStruct(it);
          },
          onResetSetting: (key: string) => {
            this.onResetSetting(key);
          }
        })
      }, (item: SettingItem) => item.key)
    }
    .width('100%')
  }
}
