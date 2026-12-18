/**
 * 插件设置的原生字段投影。
 *
 * 数据只来自既有设置契约（`SettingGroup[]`）与既有插件清单（`PluginItem[]`）：
 *   · 作用域：**已启用**的原版插件，且分组标题必须**精确等于**它的 loader entryId，
 *     或等于其 `include:` 去掉前缀后的已知别名。不做任何模糊/前缀猜测。
 *   · 字段：保留可呈现的开关、选项、文本与结构化值。`SettingRow` 沿用字段的只读状态。
 *   · 空组、以及过滤后没有可呈现字段的组，整组不出现。
 * 写入仍走宿主既有的 5 个回调（带命名空间 revision），回执由设置页顶部显示。
 *
 * ## 为什么选中组不再套一层组 ForEach
 *
 * `ForEach` 只按键复用节点：键不变时**生成器不会重跑**，里面绑的仍是旧分组快照。
 * 真机实测（Host reset ACK）：值已经是 false，`userSet` 徽标却还停在旧快照的 true——
 * 同一组换了快照，界面不换。所以选中组直接按投影渲染一次，字段行按 `item.key`
 * 常驻、只换槽位里的 `SettingItem`：值 / 徽标 / reset / 可写元数据都跟新快照走，
 * 不必重建整组，键盘焦点与滚动位置也不动。
 */

import { Fs, PluginItem, Radius, SettingGroup, SettingItem, SettingKind, SettingValueType, Sp } from 'appstate';
import { SettingRow } from './SettingRow';
import { PluginStructEditor, pluginStructEditable } from './PluginStructEditor';
import { desktopFocusBox } from '../desktop/DesktopFocus';

/** 一个可原生呈现的插件设置分组 */
export interface DesktopPluginFieldGroup {
  /** 宿主的命名空间名（同时是与 entryId 匹配的键） */
  title: string;
  /** 匹配到的 loader entryId（诊断与展示用） */
  entryId: string;
  /** 插件模块名（展示用） */
  moduleName: string;
  firstParty: boolean;
  /** 过滤后的可呈现字段 */
  items: SettingItem[];
}

/**
 * loader entryId → 已知别名。
 *
 * 只承认一条规则：以 `include:` 开头时去掉该前缀。空别名、或去掉后仍与原值相同，
 * 一律返回空串（不参与匹配）——避免把 `include:` 本身当成某个插件的命名空间。
 */
// ── R51-PLUGIN-FIELDS-PURE-BEGIN ─────────────────────────────────────────────
export function desktopPluginEntryAlias(entryId: string): string {
  const prefix: string = 'include:';
  if (!entryId.startsWith(prefix)) {
    return '';
  }
  const alias: string = entryId.substring(prefix.length);
  return alias.length > 0 ? alias : '';
}

/** 该命名空间是否属于某个**已启用**的原版插件（精确 entryId 或 include: 别名） */
export function desktopPluginScopedEntry(ns: string, plugins: PluginItem[]): PluginItem | undefined {
  if (ns.length === 0) {
    return undefined;
  }
  for (let i = 0; i < plugins.length; i++) {
    const plugin: PluginItem = plugins[i];
    if (!plugin.enabled) {
      continue;
    }
    if (plugin.entryId === ns) {
      return plugin;
    }
    if (desktopPluginEntryAlias(plugin.entryId) === ns) {
      return plugin;
    }
  }
  return undefined;
}

/** 该字段能否由原生行呈现 */
export function desktopPluginFieldRepresentable(item: SettingItem): boolean {
  if (item.kind === SettingKind.INFO) {
    return false;
  }
  if (item.kind === SettingKind.CHOICE) {
    return item.choices.length > 0;
  }
  if (item.kind === SettingKind.TEXT) {
    return item.valueType !== SettingValueType.OTHER;
  }
  return true;
}

/**
 * 从全量设置分组里挑出属于「已启用原版插件」的分组，并只保留可呈现字段。
 * 输入里的重复命名空间只取第一次；没有可呈现字段的组不返回。
 */
export function desktopPluginFieldGroups(groups: SettingGroup[], plugins: PluginItem[]): DesktopPluginFieldGroup[] {
  const out: DesktopPluginFieldGroup[] = [];
  for (let i = 0; i < groups.length; i++) {
    const group: SettingGroup = groups[i];
    if (group.items.length === 0) {
      continue;
    }
    if (out.some((row: DesktopPluginFieldGroup): boolean => row.title === group.title)) {
      continue;
    }
    const plugin: PluginItem | undefined = desktopPluginScopedEntry(group.title, plugins);
    if (plugin === undefined) {
      continue;
    }
    const items: SettingItem[] = [];
    for (let j = 0; j < group.items.length; j++) {
      if (desktopPluginFieldRepresentable(group.items[j])) {
        items.push(group.items[j]);
      }
    }
    if (items.length === 0) {
      continue;
    }
    out.push({ title: group.title, entryId: plugin.entryId, moduleName: plugin.moduleName,
      firstParty: plugin.firstParty, items: items });
  }
  return out.sort((left: DesktopPluginFieldGroup, right: DesktopPluginFieldGroup): number =>
    Number(left.firstParty) - Number(right.firstParty));
}

/**
 * 通用 fast path 判定（与具体插件无关）：
 *   - 字段必须可呈现；
 *   - 结构化字段还必须是可写且 schema 足以生成结构化编辑器（空对象 schema / 未知 /
 *     只读 / Host 不可写一律返回 false，保留原 JSON 编辑器与 WebUI 页面）；
 *   - 开关、选项、文本沿用既有原生行。
 * 该函数只做能力判定，不改变任何插件的页面/分区路由。
 */
export function desktopPluginFieldFastPath(item: SettingItem): boolean {
  if (!desktopPluginFieldRepresentable(item)) {
    return false;
  }
  if (item.kind === SettingKind.STRUCT) {
    return !item.readOnly && item.hostWritable && pluginStructEditable(item);
  }
  return true;
}

/** 直接单组模式：空 directGroup 返回 undefined；否则精确按命名空间匹配 */
export function desktopPluginDirectGroup(groups: DesktopPluginFieldGroup[],
  directGroup: string): DesktopPluginFieldGroup | undefined {
  if (directGroup.length === 0) {
    return undefined;
  }
  for (let i = 0; i < groups.length; i++) {
    if (groups[i].title === directGroup) {
      return groups[i];
    }
  }
  return undefined;
}

/** 直接单组模式优先；否则沿用既有 selectedGroup（空串 = 组列表） */
export function desktopPluginEffectiveGroupTitle(directGroup: string, selectedGroup: string): string {
  return directGroup.length > 0 ? directGroup : selectedGroup;
}
// ── R51-PLUGIN-FIELDS-PURE-END ───────────────────────────────────────────────

/**
 * 选中组里的一行槽位。
 *
 * 行不能直接绑 `SettingItem`：`ForEach` 在键不变时不会重跑生成器，新的分组快照
 * 永远到不了旧节点。槽位对象按 `item.key` 常驻，重建投影时**原地**换掉 `item`，
 * 行用 `@ObjectLink` 订阅它——值、徽标、reset 与可写元数据随最新快照更新，
 * 行节点不重建，键盘焦点与滚动位置保留。
 */
@Observed
class DesktopPluginFieldSlot {
  /** 最新分组快照里的同一字段（键不变，快照可变） */
  item: SettingItem;

  constructor(item: SettingItem) {
    this.item = item;
  }
}

/**
 * 选中组的实时投影：按展示顺序的槽位 + `item.key` 索引。
 *
 * 只有它挂在 `@State` 上（见 `SettingsPluginFields.refreshSelection`）；
 * 行本身只换 `slot.item`，所以整组不会重挂。
 */
@Observed
class DesktopPluginFieldProjection {
  title: string = '';
  entryId: string = '';
  moduleName: string = '';
  /** 展示顺序；键仍是 `item.key`，顺序变化只移动节点 */
  rows: DesktopPluginFieldSlot[] = [];
  /** `item.key` → 槽位：重建时按它原地换快照，键消失即丢弃 */
  fields: Map<string, DesktopPluginFieldSlot> = new Map<string, DesktopPluginFieldSlot>();

  /** 是否有选中的组（空标题 = 组列表） */
  selected(): boolean {
    return this.title.length > 0;
  }
}

/** 一个原生字段行：订阅槽位，只换快照不换节点（见 `DesktopPluginFieldSlot`）。 */
@Component
struct DesktopPluginFieldRow {
  @ObjectLink slot: DesktopPluginFieldSlot;
  /** 组内末行由调用侧传 false，避免组尾多一条重复 hairline */
  divider: boolean = true;

  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string, selection?: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  build() {
    SettingRow({
      item: this.slot.item,
      divider: this.divider,
      desktopBusySend: false,
      onToggleSetting: (key: string, value: boolean): void => {
        this.onToggleSetting(key, value);
      },
      onPickChoice: (key: string, current: string, selection?: string): void => {
        this.onPickChoice(key, current, selection);
      },
      onEditText: (it: SettingItem): void => {
        this.onEditText(it);
      },
      onEditStruct: (it: SettingItem): void => {
        this.onEditStruct(it);
      },
      onResetSetting: (key: string): void => {
        this.onResetSetting(key);
      }
    })
  }
}

/**
 * 结构化编辑器宿主：用 `@ObjectLink` 订阅槽位，把最新 `SettingItem` 传给编辑器。
 * 放在这里（而不是让编辑器直接持有槽位）可避免视图模块之间循环依赖。
 */
@Component
struct DesktopPluginFieldStructHost {
  @ObjectLink slot: DesktopPluginFieldSlot;
  onBack: () => void = () => {
  };
  onAdvancedJson: (item: SettingItem) => void = () => {
  };

  build() {
    PluginStructEditor({
      item: this.slot.item,
      onBack: (): void => {
        this.onBack();
      },
      onAdvancedJson: (it: SettingItem): void => {
        this.onAdvancedJson(it);
      }
    })
  }
}

@Component
export struct SettingsPluginFields {
  /** 分组 / 插件清单的快照由设置页每次重建传入；变化即重算选中投影 */
  @Prop @Watch('onSourceChanged') groups: SettingGroup[] = [];
  @Prop @Watch('onSourceChanged') plugins: PluginItem[] = [];
  /**
   * 直接单组模式（T1，R50-1 M1）：非空时精确固定到该命名空间，隐藏组列表与返回按钮；
   * 只对已启用原版插件的可呈现字段生效（未知/停用/无字段 → 空态，不回落列表）。
   * 默认空串保持既有行为；本组件自身不据此自动接管任何未在原生字段区内的插件分区。
   */
  @Prop @Watch('onDirectChanged') directGroup: string = '';
  /** 直接单组模式的标题覆盖（空串用命名空间名） */
  @Prop @Watch('onDirectChanged') directTitle: string = '';
  /** 选中的命名空间（空串 = 组列表）；投影的 id，保留既有语义 */
  @State @Watch('onSelectionChanged') private selectedGroup: string = '';
  /** 选中组的实时投影：行按 `item.key` 常驻，只换快照（见类注释） */
  @State private selection: DesktopPluginFieldProjection = new DesktopPluginFieldProjection();
  /** 正在结构化编辑的字段键与订阅槽位（空/undefined = 显示字段列表） */
  @State private editingKey: string = '';
  @State private editingSlot: DesktopPluginFieldSlot | undefined = undefined;
  private fieldsScroller: Scroller = new Scroller();

  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string, selection?: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  aboutToAppear(): void {
    this.refreshSelection();
  }

  private onSourceChanged(): void {
    this.refreshSelection();
  }

  private onSelectionChanged(): void {
    this.refreshSelection();
  }

  private onDirectChanged(): void {
    this.editingKey = '';
    this.editingSlot = undefined;
    this.refreshSelection();
  }

  /**
   * 点击结构化字段：schema 可用时进入通用结构化编辑器；不可用（只读/空对象 schema/脏数据）
   * 时沿用既有 `onEditStruct` JSON 编辑器，保留原值编辑等价入口。
   */
  private handleEditStruct(item: SettingItem): void {
    if (item.kind === SettingKind.STRUCT && desktopPluginFieldFastPath(item)) {
      const slot: DesktopPluginFieldSlot | undefined = this.selection.fields.get(item.key);
      if (slot !== undefined) {
        this.fieldsScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
        this.editingKey = item.key;
        this.editingSlot = slot;
        return;
      }
    }
    this.onEditStruct(item);
  }

  private closeStructEditor(): void {
    this.editingKey = '';
    this.editingSlot = undefined;
  }

  private openAdvancedJson(item: SettingItem): void {
    this.editingKey = '';
    this.editingSlot = undefined;
    this.onEditStruct(item);
  }

  private groupsShown(): DesktopPluginFieldGroup[] {
    return desktopPluginFieldGroups(this.groups, this.plugins);
  }

  /**
   * 把选中组投影成槽位。
   *
   * 按 `item.key` 复用槽位、原地写入最新 `SettingItem`：值 / 徽标 / reset /
   * 可写元数据随快照更新，行节点与键盘焦点、滚动位置都不动。只有键真的消失才
   * 删行、新键才建行；选中组不存在（插件停用 / 字段被过滤干净）时清空投影。
   */
  private refreshSelection(): void {
    const groups: DesktopPluginFieldGroup[] = this.groupsShown();
    const targetTitle: string = desktopPluginEffectiveGroupTitle(this.directGroup, this.selectedGroup);
    let found: DesktopPluginFieldGroup | undefined = undefined;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].title === targetTitle) {
        found = groups[i];
        break;
      }
    }
    if (found === undefined) {
      this.clearSelection();
      return;
    }
    if (this.selection.title !== found.title) {
      this.closeStructEditor();
    }
    const rows: DesktopPluginFieldSlot[] = [];
    const fields: Map<string, DesktopPluginFieldSlot> = new Map<string, DesktopPluginFieldSlot>();
    for (let i = 0; i < found.items.length; i++) {
      const item: SettingItem = found.items[i];
      let slot: DesktopPluginFieldSlot | undefined = this.selection.fields.get(item.key);
      if (slot === undefined) {
        slot = new DesktopPluginFieldSlot(item);
      } else {
        // 同一槽位换快照：@ObjectLink 行随之刷新，节点不重建。
        slot.item = item;
      }
      rows.push(slot);
      fields.set(item.key, slot);
    }
    this.selection.title = found.title;
    this.selection.entryId = found.entryId;
    this.selection.moduleName = found.moduleName;
    this.selection.rows = rows;
    this.selection.fields = fields;
    if (this.editingKey.length > 0) {
      const active: DesktopPluginFieldSlot | undefined = fields.get(this.editingKey);
      if (active === undefined) {
        this.closeStructEditor();
      } else if (this.editingSlot !== active) {
        this.editingSlot = active;
      }
    }
  }

  private clearSelection(): void {
    this.closeStructEditor();
    this.selection.title = '';
    this.selection.entryId = '';
    this.selection.moduleName = '';
    this.selection.rows = [];
    this.selection.fields = new Map<string, DesktopPluginFieldSlot>();
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  build() {
    Scroll(this.fieldsScroller) {
      Column({ space: Sp.L }) {
        if (this.selection.selected()) {
          if (this.directGroup.length === 0) {
            Button($r('app.string.desktop_plugin_fields_all'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopPluginNativeGroupsBack')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => {
                this.fieldsScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
                this.selectedGroup = '';
              }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
          if (this.editingKey.length > 0 && this.editingSlot !== undefined) {
            DesktopPluginFieldStructHost({
              slot: this.editingSlot!,
              onBack: (): void => {
                this.closeStructEditor();
              },
              onAdvancedJson: (it: SettingItem): void => {
                this.openAdvancedJson(it);
              }
            })
          } else {
          /*
           * 选中组直接渲一次，不再套 `ForEach(selectedGroups())`：组键不变时生成器
           * 不重跑，会一直显示选中当时的旧快照。字段行仍按 `item.key` 常驻，
           * 只由槽位把最新 `SettingItem` 送进来（见 `DesktopPluginFieldSlot`）。
           */
          Column({ space: 0 }) {
            Text(this.directTitle.length > 0 ? this.directTitle : this.selection.title)
              .key('desktopPluginNativeGroupTitle-' + this.selection.title)
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(this.resText($r('app.string.desktop_plugin_fields_scope')) + ' ' +
              (this.selection.moduleName.length > 0 ? this.selection.moduleName : this.selection.entryId))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            ForEach(this.selection.rows, (slot: DesktopPluginFieldSlot, index: number): void => {
              Column() {
                DesktopPluginFieldRow({
                  slot: slot,
                  divider: index < this.selection.rows.length - 1,
                  onToggleSetting: (key: string, value: boolean): void => {
                    this.onToggleSetting(key, value);
                  },
                  onPickChoice: (key: string, current: string, selection?: string): void => {
                    this.onPickChoice(key, current, selection);
                  },
                  onEditText: (it: SettingItem): void => {
                    this.onEditText(it);
                  },
                  onEditStruct: (it: SettingItem): void => {
                    this.handleEditStruct(it);
                  },
                  onResetSetting: (key: string): void => {
                    this.onResetSetting(key);
                  }
                })
              }
              .width('100%')
              .key('desktopPluginNativeField-' + slot.item.key)
            }, (slot: DesktopPluginFieldSlot): string => slot.item.key)
          }
          .width('100%')
          }
        } else if (this.directGroup.length > 0) {
          Text($r('app.string.desktop_plugin_fields_empty'))
            .fontSize(Fs.SECONDARY)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        } else {
          ForEach(this.groupsShown(), (group: DesktopPluginFieldGroup): void => {
            Button(group.moduleName.length > 0 ? group.moduleName : group.title,
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopPluginNativeGroup-' + group.title)
              .width('100%').height(36).align(Alignment.Start)
              .padding({ left: 8, right: 8 })
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => {
                this.fieldsScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
                this.selectedGroup = group.title;
              }).borderRadius(Radius.M).fontSize(Fs.SECONDARY)
          }, (group: DesktopPluginFieldGroup): string => group.title)
        }
      }
      .width('100%')
      .padding({ left: 20, right: 20, top: 12, bottom: 24 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Auto)
    .fadingEdge(true)
  }
}
