/**
 * R51-2 / T2：`CompatMirrorSurface`——独立可控的 `CompatUI v1` 原生镜像承载组件。
 *
 * 定位（R50-1 §4.1 车道 D 的 ArkUI 端最小承载；T4 才接线）：
 *  - 只接收 `tree`（`CompatTree`，含 seq/generation/status）与 `enabled` 开关，
 *    通过 `onCompatAction(action)` 向上层回送 typed action；通过 `onCompatFallback(reason)`
 *    在 `unsupported` / `error` 时通知上层回退原版 WebView。
 *  - **默认关闭**（`COMPAT_UI_MIRROR_DEFAULT_ENABLED = false`），不提供自动启用路径：
 *    未显式传入 `enabled: true` 时只渲染空 `Column() {}`，不建槽位、不发回调、不订阅任何东西。
 *  - 本文件**不**接入 `SettingsPane` / `DesktopNativePluginSurface` / hostcore，
 *    不创建/持有 WebView，不注册 javaScriptProxy，不起定时器/轮询，不创建第二份页面。
 *    T4 负责把现有唯一常驻 C 的影子层与这里的 props/callback 接起来。
 *  - 节点 diff 按 `id|kind` 稳定键复用 `CompatNodeSlot` 对象并原地 `applyRow`；
 *    `ForEach` 键不变的子组件不重建，输入焦点/滚动位置保留。
 */

import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Lh, Radius, Sp } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import { CompatNodeSlot, CompatNodeView } from './CompatNodeView';
import {
  CompatAction,
  CompatActionFlags,
  CompatRenderRow,
  CompatTree,
  compatControlIsField,
  compatIdleTree,
  compatMakeAction,
  compatNodeHasState,
  compatRenderRows,
  compatRowKey
} from './CompatUiProtocol';

/**
 * 镜像兼容层默认开关：**必须保持 false**。
 * T4 集成时也只在显式实验开关为 true 时传 `enabled: true`；零第三方/默认路径不得改变
 * R43 的 bindSheet 默认行为。本文件没有任何把它自动置真的路径。
 */
export const COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = false;

/** 每个 CompatMirrorSurface 实例的唯一序号：拼接 radio 组命名空间，隔离同页/跨实例组。 */
let compatMirrorInstanceSerial: number = 0;

// A child flex participates in wrapping as one item. It never owns an action or a new node id.
class CompatInlineGroup {
  items: CompatNodeSlot[];
  pack: number;
  gap: number;
  spread: boolean;
  grow: boolean;

  constructor(slot: CompatNodeSlot) {
    this.items = [slot];
    this.pack = slot.visual?.pack ?? 0;
    this.gap = slot.visual?.packGap ?? 0;
    this.spread = slot.visual?.packSpread === true;
    this.grow = slot.visual?.packGrow === true;
  }
}

// 同一行只持有原有槽位的引用。键包含结构而不包含值，更新输入不会重建组件。
class CompatLine {
  key: string = '';
  items: CompatNodeSlot[] = [];
  groups?: CompatInlineGroup[];
  panel: number = 0;
  first: boolean = false;
  last: boolean = false;
  fields: boolean = false;
  spread: boolean = false;
  gap: number = 0;
  space: number = 0;
  inset: number = 0;
  rule: number = -1;

  constructor(slot: CompatNodeSlot) {
    const style = slot.visual;
    this.panel = style?.panel ?? 0;
    this.spread = style?.spread === true;
    this.gap = style?.gap ?? 0;
    this.space = style?.space ?? 0;
    this.inset = style?.inset ?? (this.panel > 0 ? Sp.M : 0);
    this.rule = this.panel > 0 ? -1 : style?.rule ?? -1;
    this.fields = style?.stack === true;
    this.append(slot);
  }

  append(slot: CompatNodeSlot): void {
    this.items.push(slot);
    this.gap = Math.min(this.gap, slot.visual?.gap ?? this.gap);
    this.key += `${slot.key.length}:${slot.key}:${slot.visual?.gap ?? '-'}|`;
  }

  // Allocate only for nested lines. Invalid or partial hints leave the flat projection intact.
  groupInlineItems(): void {
    if (this.fields || this.items.length < 3 || !this.items.some((item: CompatNodeSlot): boolean =>
      item.visual?.pack !== undefined)) { return; }
    const groups: CompatInlineGroup[] = [];
    for (const item of this.items) {
      if (!item.inlineItem()) { return; }
      const last = groups[groups.length - 1];
      const style = item.visual;
      if (last !== undefined && last.pack > 0 && style !== undefined && last.pack === style.pack) {
        if (last.gap !== (style.packGap ?? 0) || last.grow !== (style.packGrow === true) ||
          last.spread !== (style.packSpread === true)) { return; }
        last.items.push(item);
      } else {
        groups.push(new CompatInlineGroup(item));
      }
    }
    if (groups.length < 2 || groups.some((group: CompatInlineGroup): boolean =>
      group.pack > 0 && group.items.length < 2)) { return; }
    this.groups = groups;
    for (const group of groups) {
      this.key += group.pack === 0 ? '|.' : `|g:${group.items.length}:${group.gap}:${group.spread}:${group.grow}`;
    }
  }

  inlineOffset(slot: CompatNodeSlot): number {
    return this.items[0] === slot ? 0 : Math.max(0, (slot.visual?.gap ?? this.gap) - this.gap);
  }

  accepts(slot: CompatNodeSlot): boolean {
    const first = this.items[0].visual;
    const style = slot.visual;
    if (slot.parentId !== this.items[0].parentId || first?.row === undefined || style?.row !== first.row || style.panel !== first.panel) { return false; }
    if (this.fields) { return this.items.length < 2 && style.stack === true; }
    return this.items.length < 8 && style.stack !== true;
  }
}

function compatLines(slots: CompatNodeSlot[]): CompatLine[] {
  const lines: CompatLine[] = [];
  if (!slots.some((slot: CompatNodeSlot): boolean => slot.visual !== undefined)) { return lines; }
  for (const slot of slots) {
    const previous = lines[lines.length - 1];
    if (previous !== undefined && previous.accepts(slot)) {
      previous.append(slot);
    } else {
      lines.push(new CompatLine(slot));
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    line.groupInlineItems();
    if (line.panel > 0) {
      line.first = i === 0 || line.panel !== lines[i - 1].panel;
      line.last = i + 1 === lines.length || line.panel !== lines[i + 1].panel;
    }
    line.key += `|${line.first}:${line.last}:${line.panel > 0}:${line.inset}:${line.space}:${line.gap}:${line.spread}:${line.fields}:${line.rule}`;
  }
  return lines;
}

@Component
export struct CompatMirrorSurface {
  /** 当前镜像树（由上层注入；变化即按 id|kind 做增量槽位更新）。默认空载入态。 */
  @Prop @Watch('onSourceChanged') tree: CompatTree = compatIdleTree();
  /** 显式开关；默认 false（见 COMPAT_UI_MIRROR_DEFAULT_ENABLED）。 */
  @Prop @Watch('onSourceChanged') mirrorEnabled: boolean = COMPAT_UI_MIRROR_DEFAULT_ENABLED;
  /** 原生 → 影子运行时的 typed action 出口（由上层注入，默认空操作）。 */
  onCompatAction: (action: CompatAction, reject?: () => void) => void = () => {
  };
  /** unsupported / error（或用户点“原版打开”）时通知上层回退 WebView。 */
  onCompatFallback: (reason: string) => void = () => {
  };
  /**
   * R53-3：真实挂载后的有界渲染诊断回调（由宿主注入，缺省空操作）。
   * 参数只含计数 / 枚举 / 布尔（行数、首行节点 kind、树状态、开关），不含任何节点文案；
   * 仅在同步树（aboutToAppear / @Watch）后触发，供宿主按去重键输出 `mirror.render` 单行日志。
   */
  onCompatMirrorRender: (rows: number, firstKind: string, status: string, enabled: boolean) => void = () => {
  };
  /**
   * R54-1：有界动作诊断出口（只含阶段 / 动作类型枚举 / 节点 id / seq / 错误枚举，不含值或文案）。
   * 宿主据此输出 `mirror.action.*` / `surface.action.*` 单行日志，定位点击是否到达镜像及回执结果。
   */
  onCompatActionDiag: (stage: string, type: string, nodeId: string, seq: number, reason: string) => void =
    () => {
    };

  /** 只有行顺序或成员改变才替换数组，纯值 patch 由 @ObjectLink 刷新。 */
  @State private lines: CompatLine[] = [];
  @State private slots: CompatNodeSlot[] = [];
  /** 常驻槽位索引：`id|kind` → 槽位对象。 */
  private slotByKey: Map<string, CompatNodeSlot> = new Map<string, CompatNodeSlot>();
  /** 单调递增的组件实例序号：每次新建槽位都生成新的 ForEach/CompatLine 键。 */
  private slotSerial: number = 0;
  /** 本 surface 实例序号（首次同步时分配，Radio 组命名空间用）。 */
  private instanceId: number = 0;
  /** 当前树里仍存在的节点 id（丢弃已消失节点的迟到动作）。 */
  private liveIds: Set<string> = new Set<string>();
  /** 当前绑定的 surface / generation（失配即整组槽位作废重建）。 */
  private boundSurfaceId: string = '';
  private boundGeneration: number = -1;
  /** 出站动作 seq：单调递增，供影子运行时去重/对齐。 */
  private outSeq: number = 0;
  /** 同一回退原因只通知一次，避免重复回调风暴。 */
  private lastFallbackKey: string = '';
  @State private fallbackHovered: boolean = false;

  aboutToAppear(): void {
    this.syncTree();
  }

  private onSourceChanged(): void {
    this.syncTree();
  }

  private clearSlots(): void {
    if (this.lines.length > 0) { this.lines = []; }
    this.slotByKey.clear();
    if (this.slots.length > 0) { this.slots = []; }
    this.liveIds.clear();
  }

  private fallbackReasonText(): string {
    if (this.tree.fallbackReason !== undefined && this.tree.fallbackReason.length > 0) {
      return this.tree.fallbackReason;
    }
    return this.tree.status;
  }

  private notifyFallback(): void {
    if (!this.mirrorEnabled) {
      return;
    }
    const reason: string = this.fallbackReasonText();
    const key: string = `${this.tree.surfaceId}|${this.tree.generation}|${this.tree.status}|${reason}`;
    if (key === this.lastFallbackKey) {
      return;
    }
    this.lastFallbackKey = key;
    this.onCompatFallback(reason);
  }

  /** 用户点“原版打开”/占位按钮：强制通知一次回退（绕过去重）。 */
  private requestOriginal(): void {
    if (!this.mirrorEnabled) {
      return;
    }
    this.onCompatFallback(this.fallbackReasonText());
  }

  private reportRender(rows: number): void {
    let firstKind: string = '';
    if (rows > 0 && this.slots.length > 0) {
      firstKind = this.slots[0].kind;
    }
    this.onCompatMirrorRender(rows, firstKind, this.tree.status, this.mirrorEnabled);
  }

  private syncTree(): void {
    if (this.instanceId === 0) {
      compatMirrorInstanceSerial += 1;
      this.instanceId = compatMirrorInstanceSerial;
    }
    if (!this.mirrorEnabled) {
      this.clearSlots();
      this.boundSurfaceId = '';
      this.boundGeneration = -1;
      this.outSeq = 0;
      this.lastFallbackKey = '';
      this.reportRender(0);
      return;
    }
    if (this.tree.status !== 'ready') {
      this.clearSlots();
      if (this.tree.status === 'unsupported' || this.tree.status === 'error') {
        this.notifyFallback();
      }
      this.reportRender(0);
      return;
    }
    if (this.tree.surfaceId.length === 0) {
      this.clearSlots();
      this.reportRender(0);
      return;
    }
    if (this.tree.surfaceId !== this.boundSurfaceId || this.tree.generation !== this.boundGeneration) {
      this.clearSlots();
      this.boundSurfaceId = this.tree.surfaceId;
      this.boundGeneration = this.tree.generation;
      this.outSeq = 0;
      this.lastFallbackKey = '';
    }
    this.applyRows(compatRenderRows(this.tree));
    this.reportRender(this.slots.length);
  }

  /**
   * 新建槽位并分配唯一组件实例键：同代同 `id|kind` 删除后重加也不会复用旧 ArkUI 组件。
   * 递增序号不复位，确保 `CompatLine` 键随成员槽位键同步失效。
   */
  private createSlot(key: string, nodeId: string): CompatNodeSlot {
    const slot: CompatNodeSlot = new CompatNodeSlot();
    slot.key = `${this.boundSurfaceId.length}:${this.boundSurfaceId}:${this.boundGeneration}:${key}`;
    this.slotSerial += 1;
    slot.key = `${slot.key}#${this.slotSerial}`;
    slot.radioScope = `r${this.instanceId}g${this.boundGeneration}s${this.boundSurfaceId.length}:${this.boundSurfaceId}`;
    this.slotByKey.set(key, slot);
    this.liveIds.add(nodeId);
    return slot;
  }

  /**
   * 有本地编辑状态/本地值的控件在身份或可编辑性变化时不能原地复用：
   * parentId 改变、secret 切换、可编辑转 disabled/readOnly/loading 都换新槽。
   * 普通值、仅 invalid、纯排序与未变化行仍复用原槽位与焦点。
   */
  private needsFreshSlot(slot: CompatNodeSlot, row: CompatRenderRow): boolean {
    if (!compatControlIsField(row.control)) { return false; }
    if (slot.parentId !== row.node.parentId) { return true; }
    const nextSecret: boolean = row.node.secret === true;
    if (slot.secret !== nextSecret) { return true; }
    if ((slot.radioGroup ?? '') !== (row.node.radioGroup ?? '')) { return true; }
    if (!slot.isEditable()) { return false; }
    return compatNodeHasState(row.node, 'disabled') || compatNodeHasState(row.node, 'readOnly') ||
      compatNodeHasState(row.node, 'loading');
  }

  /**
   * 按稳定键增量应用渲染行：已存在的键复用同一 `CompatNodeSlot` 对象并原地 `applyRow`，
   * 仅新增键创建槽位、消失键从索引删除；不重建未变化的组件/焦点。
   */
  private applyRows(rows: CompatRenderRow[]): void {
    const current: CompatNodeSlot[] = this.slots;
    let layoutChanged: boolean = false;
    let changed: CompatNodeSlot[] | undefined = undefined;
    for (let i = 0; i < rows.length; i++) {
      const row: CompatRenderRow = rows[i];
      const key: string = compatRowKey(row.node);
      let slot: CompatNodeSlot | undefined = this.slotByKey.get(key);
      if (slot === undefined) {
        slot = this.createSlot(key, row.node.id);
      } else if (this.needsFreshSlot(slot, row)) {
        slot = this.createSlot(key, row.node.id);
      }
      const prior = slot.visual;
      const parent = slot.parentId;
      slot.applyRow(row);
      if (prior !== slot.visual || parent !== slot.parentId) { layoutChanged = true; }
      // 出现首个差异后才复制不变的前缀，避免纯值更新触发 ForEach 重算。
      if (changed === undefined && current[i] !== slot) {
        changed = current.slice(0, i);
      }
      if (changed !== undefined) { changed.push(slot); }
    }
    if (changed === undefined && current.length === rows.length) {
      if (layoutChanged) { this.lines = compatLines(current); }
      return;
    }
    // 只删尾行时，已复用的前缀即为完整结果。
    const next: CompatNodeSlot[] = changed ?? current.slice(0, rows.length);
    // 协议保证节点 id 唯一。新键已插入，索引比结果大才有旧键需要清除。
    if (this.slotByKey.size > rows.length) {
      this.slotByKey.clear();
      this.liveIds.clear();
      for (let i = 0; i < rows.length; i++) {
        this.slotByKey.set(compatRowKey(rows[i].node), next[i]);
        this.liveIds.add(rows[i].node.id);
      }
    }
    this.lines = compatLines(next);
    this.slots = next;
  }

  /** 渲染器动作 → 上层注入的 typed action（不直接访问 hostcore/DOM）。 */
  private emitNodeAction(nodeId: string, type: string, value?: boolean | string | number,
    phase?: string, source?: CompatNodeSlot): void {
    const isCurrentSlot = (slot: CompatNodeSlot, id: string): boolean => {
      if (slot.id !== id) { return false; }
      return this.slotByKey.get(`${slot.id}|${slot.kind}`) === slot;
    };
    // 回执只影响原槽位上的该次提交，不写入跨桥 action。
    const edit: CompatNodeSlot | undefined = type === 'edit' &&
      (typeof value === 'string' || typeof value === 'number') ? source : undefined;
    const revision: number = edit?.editRevision ?? -1;
    const reject = (): void => {
      if (edit !== undefined && edit.editRevision === revision && isCurrentSlot(edit, nodeId)) {
        edit.editRevision++;
      }
    };
    if (source !== undefined && !isCurrentSlot(source, nodeId)) { return; }
    if (!this.mirrorEnabled) {
      reject();
      this.onCompatActionDiag('drop', type, nodeId, 0, 'disabled');
      return;
    }
    if (this.tree.status !== 'ready' || this.tree.surfaceId.length === 0) {
      reject();
      this.onCompatActionDiag('drop', type, nodeId, 0, 'tree-not-ready');
      return;
    }
    if (!this.liveIds.has(nodeId)) {
      reject();
      this.onCompatActionDiag('drop', type, nodeId, 0, 'stale-node');
      return;
    }
    this.outSeq += 1;
    let flags: CompatActionFlags | undefined = undefined;
    if (type === 'edit') {
      if (phase === 'focus') {
        flags = { focus: true };
      } else if (phase === 'blur') {
        flags = value === undefined ? { blur: true } : { blur: true, commit: true };
      } else if (phase === 'input') {
        flags = { commit: false };
      } else {
        flags = { commit: true };
      }
    }
    this.onCompatActionDiag('emit', type, nodeId, this.outSeq, phase ?? '-');
    this.onCompatAction(compatMakeAction(this.tree.surfaceId, this.outSeq, nodeId, type, value,
      undefined, flags), edit !== undefined ? reject : undefined);
  }

  build() {
    if (!this.mirrorEnabled) {
      // 默认关闭：不渲染任何业务节点，也不建立观察/定时器（T4 接线前保持离线）。
      Column() {}
    } else if (this.tree.status === 'loading') {
      this.LoadingState()
    } else if (this.tree.status === 'unsupported' || this.tree.status === 'error') {
      this.FallbackState(this.tree.status === 'error')
    } else {
      Scroll() {
        Column() {
          if (this.lines.length > 0) {
            ForEach(this.lines, (line: CompatLine): void => {
              this.Line(line)
            }, (line: CompatLine): string => line.key)
          } else {
            ForEach(this.slots, (slot: CompatNodeSlot): void => {
              this.Control(slot)
            }, (slot: CompatNodeSlot): string => slot.key)
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        // 宿主 Stack 已按设置页 .options 统一留白，镜像与原版共用同一内容宽度。
      }
      .width('100%')
      .height('100%')
      .align(Alignment.TopStart)
      .scrollBar(BarState.Auto)
      .edgeEffect(EdgeEffect.None)
      .hitTestBehavior(HitTestMode.Default)
    }
  }

  @Builder
  private Control(slot: CompatNodeSlot, offset: number = 0) {
    CompatNodeView({
      slot: slot, inlineOffset: offset,
      onNodeAction: (nodeId: string, type: string, value?: boolean | string | number,
        phase?: string): void => {
        this.emitNodeAction(nodeId, type, value, phase, slot);
      }
    })
  }

  @Builder
  private InlineGroup(group: CompatInlineGroup) {
    if (group.pack === 0) {
      this.Control(group.items[0])
    } else {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        justifyContent: group.spread ? FlexAlign.SpaceBetween : FlexAlign.Start,
        space: { main: LengthMetrics.vp(group.gap), cross: LengthMetrics.vp(group.gap) } }) {
        ForEach(group.items, (item: CompatNodeSlot): void => {
          this.Control(item)
        }, (item: CompatNodeSlot): string => item.key)
      }.width(LayoutPolicy.wrapContent).constraintSize({ maxWidth: '100%' }).flexGrow(group.grow ? 1 : 0)
    }
  }

  @Builder
  private Line(line: CompatLine) {
    Column() {
      if (line.items.length === 1) {
        this.Control(line.items[0])
      } else if (line.fields) {
        Row({ space: line.gap }) {
          ForEach(line.items, (item: CompatNodeSlot): void => {
            Column() { this.Control(item) }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }, (item: CompatNodeSlot): string => item.key)
        }.width('100%').alignItems(VerticalAlign.Bottom)
      } else {
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
          justifyContent: line.spread ? FlexAlign.SpaceBetween : FlexAlign.Start,
          space: { main: LengthMetrics.vp(line.gap), cross: LengthMetrics.vp(line.gap) } }) {
          if (line.groups !== undefined) {
            ForEach(line.groups, (group: CompatInlineGroup): void => {
              this.InlineGroup(group)
            }, (group: CompatInlineGroup): string => group.items[0].key)
          } else {
            ForEach(line.items, (item: CompatNodeSlot): void => {
              this.Control(item, line.inlineOffset(item))
            }, (item: CompatNodeSlot): string => item.key)
          }
        }.width('100%')
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .margin({ top: line.rule >= 0 ? Math.max(0, line.space - line.rule) :
      (line.first || line.panel === 0 ? line.space : 0) })
    .padding({ top: line.first ? line.inset : (line.panel > 0 ? line.space : Math.max(0, line.rule)),
      bottom: line.last ? line.inset : 0, left: line.inset, right: line.inset })
    .backgroundColor(line.panel > 0 ? $r('app.color.desktop_surface_layer2') : Color.Transparent)
    .border({ width: { top: line.first || line.rule >= 0 ? 1 : 0, bottom: line.last ? 1 : 0,
      left: line.panel > 0 ? 1 : 0, right: line.panel > 0 ? 1 : 0 },
      color: $r('app.color.desktop_hairline_l2') })
    .borderRadius({ topLeft: line.first ? Radius.M : 0, topRight: line.first ? Radius.M : 0,
      bottomLeft: line.last ? Radius.M : 0, bottomRight: line.last ? Radius.M : 0 })
  }

  @Builder
  private LoadingState() {
    Row({ space: Sp.S }) {
      LoadingProgress()
        .width(18)
        .height(18)
        .color($r('app.color.desktop_state_business_primary'))
        .accessibilityLevel('no')
      if (this.tree.title !== undefined && this.tree.title.length > 0) {
        Text(this.tree.title)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_secondary'))
      }
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .accessibilityGroup(true)
    .accessibilityText(this.tree.title ?? 'loading')
  }

  @Builder
  private FallbackState(isError: boolean) {
    Column({ space: Sp.M }) {
      if (isError && this.tree.title !== undefined && this.tree.title.length > 0) {
        Text(this.tree.title)
          .fontSize(Fs.SECONDARY)
          .lineHeight(Fs.SECONDARY * Lh.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_state_error_primary'))
          .width('100%')
      }
      Text(this.fallbackReasonText())
        .fontSize(Fs.CAPTION)
        .lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor(isError ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary'))
        .width('100%')
      Button($r('app.string.desktop_settings_open_web_label'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .height(36)
        .fontSize(Fs.SECONDARY)
        .fontColor($r('sys.color.font_primary'))
        .backgroundColor(this.fallbackHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
        .padding({ left: 14, right: 14 })
        .borderRadius(Radius.M)
        .stateEffect(false).hoverEffect(HoverEffect.None)
        .onHover((inside: boolean): void => { this.fallbackHovered = inside; })
        .onDisAppear((): void => { this.fallbackHovered = false; })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_settings_open_web_label'))
        .onClick((): void => {
          this.requestOriginal();
        })
    }
    .width('100%')
    .height('100%')
    .padding(Sp.L)
    .alignItems(HorizontalAlign.Start)
    .accessibilityGroup(true)
    .accessibilityText(isError ? (this.tree.title ?? this.fallbackReasonText()) : this.fallbackReasonText())
  }
}
