import {
  DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT, DesktopManagerSlotFocusBridge, DesktopNativePluginManagerTab,
  DesktopNativePluginSurface, managerTabId
} from './DesktopNativePluginSurface';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

/**
 * `plugins.*` 槽位的原生承载单元（市场 / 插件管理 / 详情 / 行内配置）。
 *
 * 【为什么不是自绘】这些槽位的正文只允许**注册者自己**通过原版 `renderSlot` 渲染
 * （槽位授权按"注册者声明 children"判定，自建容器会撞 `SlotOwnershipError`）。
 * 所以原生不重画控件：`DesktopNativePluginSurface` 以 `plugin-manager-slot` 形态
 * 打开 stock 插件管理器页，按 `slot + target` 精确选中贡献区块并整段露出；
 * 本组件只负责三件事：
 *   · 校验 slot / target，畸形请求根本不挂页面（不给"猜一个目标"的机会）；
 *   · 把页面量到的贡献高度转交给原生排版，0 高时只留 1vp 探测条；
 *   · 页面明确报告不可隔离 / 超时 / 空时，退到调用方给的原生兜底（`fallbackContent`），
 *     或给一张带原因的失败卡，绝不把"没量到"当成"没有贡献"。
 *
 * 【0 贡献不占位 / 官方面不等探测】
 * 空槽曾经以 `Column({ space: 12 })` 的直接子项出现：哪怕只有 1vp 探测条，父级也会
 * 在它前后各插一道间距，真机上「网页搜索与获取」的标题因此从 451 偏到 474、提供方
 * 从 751 偏到 797。所以这里额外提供三件事，调用方只要按需声明即可：
 *   · `optional`：纯第三方贡献位。空槽期间不插间距，超时后整块收起（不渲染探测面、
 *     不出失败卡）；empty 仍保持探测，避免把稍后才注册的内容误判成"没有贡献"；
 *   · `spacingAbove` / `spacingBelow`：间距由槽位自己按「是否真的有内容」决定，父级
 *     不必再用 `space`，0 贡献时连 1vp 都不会变成额外布局间距；
 *   · `fallbackWhileProbing`：市场 / 官方配置这类「官方能力必须即时可用」的位置，
 *     探测期间就先渲染原生兜底，页面量到外部内容后再原位替换，不再等 45s 超时。
 * 这些变化都不引入第二个 WebView：探测与展示始终是同一条 `DesktopNativePluginSurface`。
 *
 * 【目标隔离】每个 slot 的 target 形态固定（见 `desktopPluginManagerSlotTarget`）：
 *   · `plugins.tab` → 原版页签 id（市场 = `discover`）；
 *   · `plugins.item` → `item:<官方插件 id>`；
 *   · `plugins.detail.actions` / `.badge` / `.section` → `item:<id>` / `row:<包名>#<行 id>`；
 *   · `plugins.row.config` → `<包名>#<行 id>`；`plugins.bundle.config` → `bundle:<包名>`；
 *   · `plugins.add.actions` → `add`；`plugins.bundle.activation` → `bundle:<包名>`。
 * 宿主页面按这些形态定位原版 DOM 锚点（`data-plugin-item-detail`、`data-plugin-row-detail`、
 * `role=tabpanel` 等），不在 DOM 里做模糊匹配。
 */

/** 原版 `plugins.tab`：插件页签之外贡献的页签（市场 = `discover`）。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_TAB: string = 'plugins.tab';
/** 原版 `plugins.item`：官方插件卡的一行摘要 / 详情正文。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_ITEM: string = 'plugins.item';
export const DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL: string = 'plugins.item.control';
/** 原版 `plugins.bundle.config`：一个包自己的配置页。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_BUNDLE_CONFIG: string = 'plugins.bundle.config';
/** 原版 `plugins.row.config`：包内一行的配置页。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG: string = 'plugins.row.config';
/** 原版 `plugins.detail.actions`：详情页头部的贡献动作。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS: string = 'plugins.detail.actions';
/** 原版 `plugins.detail.badge`：详情标题旁的贡献标签。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE: string = 'plugins.detail.badge';
/** 原版 `plugins.detail.section`：详情正文之后的贡献分区。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION: string = 'plugins.detail.section';
/** 原版 `plugins.add.actions`：「添加插件」菜单里的贡献项。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS: string = 'plugins.add.actions';
/** 原版 `plugins.bundle.activation`：启用包之后的引导。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION: string = 'plugins.bundle.activation';

/** 允许挂载的 `plugins.*` 槽位全集（与契约逐项对应）。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_IDS: string[] = [
  DESKTOP_PLUGIN_MANAGER_SLOT_TAB,
  DESKTOP_PLUGIN_MANAGER_SLOT_ITEM,
  DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL,
  DESKTOP_PLUGIN_MANAGER_SLOT_BUNDLE_CONFIG,
  DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
  DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS,
  DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE,
  DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
  DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS,
  DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION
];

/** 挂载形态（与宿主插件面 / DesktopNativePluginSurface 两侧常量一致）。 */
export const DESKTOP_PLUGIN_MANAGER_SLOT_MODE: string = DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT;

/** target 的字符上限：它只是原版 DOM 键，超长一律视为畸形请求。 */
const MAX_PLUGIN_MANAGER_SLOT_TARGET_CHARS: number = 256;
/** 包名 / 官方插件 id 的字符上限（与核心包名口径一致）。 */
const MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS: number = 214;
/** 行 id 的字符上限：原版把 `<包名>#<行 id>` 作为 row detail 键。 */
const MAX_PLUGIN_MANAGER_SLOT_ROW_ID_CHARS: number = 128;
/** 贡献高度的上限：异常页面不能把详情 / 菜单撑爆。 */
const MAX_PLUGIN_MANAGER_SLOT_HEIGHT: number = 4000;
/** 页面迟迟不报高度时的兜底：超时后走调用方的原生兜底，而不是永远等。 */
const PLUGIN_MANAGER_SLOT_TIMEOUT_MS: number = 45000;
/**
 * R23-13：探针确认无贡献（empty）后的宽限。
 * 页面给出 empty 后再留一拍 900ms 轮询给迟到渲染的贡献；仍为空即静默收起并卸载 1vp 探针
 * WebView，不把它常驻到 45s 槽位超时。
 */
const PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS: number = 1800;
/**
 * R23-13：探针 pending / 加载中的超时上限（短于真实槽位的 45s 兜底）。
 * 到点仍无贡献即按「确认无贡献」静默收起并卸载 WebView（非错误态）；真实槽位仍走 45s 超时兜底。
 */
const PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS: number = 15000;

/**
 * 包名 / 官方插件 id 的字符集。
 * npm 包名允许 scoped 前缀（`@deepseek-ai/x`），首字符因此可选一个 `@`；
 * 行目标的包名段同样口径（`@scope/pkg#rowId`）。
 */
const SLOT_NAME_PATTERN: RegExp = /^@?[A-Za-z0-9][A-Za-z0-9._@/-]*$/;
const SLOT_TARGET_NAME_PATTERN: RegExp = /^[A-Za-z0-9][A-Za-z0-9._@/-]*$/;
const SLOT_TARGET_ROW_PATTERN: RegExp = /^@?[A-Za-z0-9][A-Za-z0-9._@/-]*#[A-Za-z0-9][A-Za-z0-9._-]*$/;

function plainName(value: string, maxChars: number): string {
  const trimmed: string = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxChars || !SLOT_NAME_PATTERN.test(trimmed)) { return ''; }
  return trimmed;
}

function plainRowId(value: string): string {
  const trimmed: string = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PLUGIN_MANAGER_SLOT_ROW_ID_CHARS) { return ''; }
  return SLOT_TARGET_NAME_PATTERN.test(trimmed) ? trimmed : '';
}

/** 包名合法且不含控制字符。 */
export function desktopPluginManagerSlotName(value: string): string {
  return plainName(value, MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
}

/** 槽位 id 是否属于 `plugins.*` 全集。 */
export function desktopPluginManagerSlotKnown(slot: string): boolean {
  return DESKTOP_PLUGIN_MANAGER_SLOT_IDS.includes(slot);
}

/**
 * 归一化宿主给的 target。空串 / 畸形 / 与槽位形态不符一律返回空串（不挂页面）。
 * 支持的形态见文件头；bundle 级 target 由调用方按当前详情拼好。
 */
export function desktopPluginManagerSlotTarget(slot: string, raw: string): string {
  if (!desktopPluginManagerSlotKnown(slot)) { return ''; }
  const value: string = raw.trim();
  if (value.length === 0 || value.length > MAX_PLUGIN_MANAGER_SLOT_TARGET_CHARS) { return ''; }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS) { return value === 'add' ? value : ''; }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_TAB) {
    // R289：贡献页签 id 是 list-slot 动态 key，不再按 npm 包名形态限制；
    // 仍挡空 / 超长 / 空白 / 控制 / 零宽 / 双向字符以及原生保留 id。
    return managerTabId(value);
  }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL) { return value === 'cards' ? value : ''; }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_ITEM) {
    if (!value.startsWith('item:')) { return ''; }
    const id: string = plainName(value.slice(5), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
    return id.length > 0 ? 'item:' + id : '';
  }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS ||
    slot === DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE ||
    slot === DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION) {
    if (value.startsWith('item:')) {
      const id: string = plainName(value.slice(5), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
      return id.length > 0 ? 'item:' + id : '';
    }
    if (value.startsWith('row:')) {
      const rest: string = value.slice(4);
      if (!SLOT_TARGET_ROW_PATTERN.test(rest)) { return ''; }
      const hash: number = rest.indexOf('#');
      const bundle: string = plainName(rest.slice(0, hash), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
      const rowId: string = plainRowId(rest.slice(hash + 1));
      return bundle.length > 0 && rowId.length > 0 ? 'row:' + bundle + '#' + rowId : '';
    }
    // bundle 详情头 / 分区：核心出口锚点（`[data-slot]`）能精确切出贡献项，
    // 与 stock 的更新 / 卸载 / 版本 / 来源标签混排也不带出库存控件。
    if (value.startsWith('bundle:')) {
      const bundle: string = plainName(value.slice(7), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
      return bundle.length > 0 ? 'bundle:' + bundle : '';
    }
    return '';
  }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG) {
    if (!SLOT_TARGET_ROW_PATTERN.test(value)) { return ''; }
    const hash: number = value.indexOf('#');
    const bundle: string = plainName(value.slice(0, hash), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
    const rowId: string = plainRowId(value.slice(hash + 1));
    return bundle.length > 0 && rowId.length > 0 ? bundle + '#' + rowId : '';
  }
  if (slot === DESKTOP_PLUGIN_MANAGER_SLOT_BUNDLE_CONFIG ||
    slot === DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION) {
    if (!value.startsWith('bundle:')) { return ''; }
    const bundle: string = plainName(value.slice(7), MAX_PLUGIN_MANAGER_SLOT_NAME_CHARS);
    return bundle.length > 0 ? 'bundle:' + bundle : '';
  }
  return '';
}

/** 贡献高度归一化：只接受严格整数且落在 0..上限内。 */
export function desktopPluginManagerSlotHeight(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) { return 0; }
  return value < MAX_PLUGIN_MANAGER_SLOT_HEIGHT ? value : MAX_PLUGIN_MANAGER_SLOT_HEIGHT;
}

/**
 * 贡献探针的一次请求（scope + epoch 成对固定）。
 *
 * 探针回调必须回报**发起请求时**的 scope / epoch，不能读当前选中项：否则切页后旧页面的
 * 迟到回报会被当成新 item 的结论。调用方把这个对象作为 ForEach 的键数组元素，
 * 让"请求所属 scope"随键一起固定下来。
 */
export interface DesktopPluginItemProbeRequest {
  scope: string;
  epoch: number;
}

/** 空 / 不可挂载态：高度 0 表示只保留探测条。 */
export interface DesktopPluginManagerSlotState {
  height: number;
  error: string;
}

export function emptyDesktopPluginManagerSlotState(): DesktopPluginManagerSlotState {
  return { height: 0, error: '' };
}

/**
 * 单个 `plugins.*` 槽位的原生挂载单元。
 *
 * 调用方按位置传入 `slot` / `target` 与原生兜底 `fallbackContent`：
 * 页面就绪后本组件按量到的高度撑开；页面明确不可隔离 / 超时 / 宿主缺地址时
 * 直接渲染 `fallbackContent`。`fallbackContent` 必须自洽（例如原生市场页），
 * 不能再次递归挂同一个槽位。
 */
@Component
export struct DesktopPluginManagerSlot {
  /** `plugins.*` 槽位 id；不在全集里时整层不挂载。 */
  @Prop @Watch('requestChanged') slot: string = '';
  /** 归一化后的目标键（见 `desktopPluginManagerSlotTarget`）。 */
  @Prop @Watch('requestChanged') target: string = '';
  /**
   * R289：只读 `plugins.tab` 目录。仅当 `slot === 'plugins.tab'` 且 `target === ''` 时有效；
   * 不点页签、不计高度 / 超时，只经既有快照回调 `onManagerTabs`。建议配合 `probeOnly: true`。
   */
  @Prop @Watch('requestChanged') managerTabsOnly: boolean = false;
  /** Host 同源页面地址（空 = 宿主还没就绪，先不挂）。 */
  @Prop @Watch('requestChanged') launchUrl: string = '';
  @Prop compact: boolean = false;
  /** false 时直接走兜底（例如调用方当前页没有该 subject）。 */
  @Prop @Watch('requestChanged') slotEnabled: boolean = true;
  /** 是否由调用方提供原生兜底（false 时显示带原因的重试卡）。 */
  @Prop fallbackProvided: boolean = false;
  /**
   * stock 明确报告"槽位为空"时是否也走兜底。
   * true = 这个位置必须始终有内容（官方插件正文 / 行配置 / 市场页）；
   * false = 可选贡献（标签 / 动作 / 分区 / 菜单项），空就保持 0 高不占位。
   */
  @Prop fallbackOnEmpty: boolean = false;
  /**
   * 探测期间就先渲染 `fallbackContent`（市场 / 官方配置）。
   * 官方能力不等 stock 页面量高：首屏立刻可用，等页面真的量到外部贡献后再替换。
   */
  @Prop fallbackWhileProbing: boolean = false;
  /**
   * 纯第三方贡献位：没有内容就整块消失。
   * 空槽期间只保留 1vp 探测条（不插间距）；超时后连探测面一起收起，不显示失败卡。
   */
  @Prop optional: boolean = false;
  /** 贡献出现后与上方内容的间距；0 贡献时内部归零，父级不再另加 space。 */
  @Prop spacingAbove: number = 0;
  /** 贡献出现后与下方内容的间距；0 贡献时同样归零。 */
  @Prop spacingBelow: number = 0;
  /**
   * 纯探针：只挂 1vp 绝对定位探测面，不画兜底 / 失败卡 / 间距。
   * 调用方用它判断「当前这一页到底有没有贡献」，而不是拿「装没装第三方包」猜。
   */
  @Prop probeOnly: boolean = false;
  /**
   * 插件清单 / 贡献代号（宿主在目录签名变化时推进）。
   * 变化即作废上一轮高度 / 失败结论并透传给内嵌页面重载；探针保留 1vp 继续等待新贡献。
   */
  @Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;
  /**
   * R41-2：宿主是否正在显示本槽（插件市场 discover 槽跨页签保活时由宿主切换）。
   * false 时不卸载 WebView：Surface 侧用 `hiddenProbeSurface` 摘掉 Tab 序 / 读屏 / 命中，
   * 用 R28 既有停放闸 `poolParked` 立即停表（轮询 / 即时补拍），本组件同时暂停槽位超时表；
   * 恢复可见时重新放开并续跑。不写 `enabled(false)`（会冻结 ArkWeb 文档加载 / 脚本）。
   */
  @Prop @Watch('slotVisibleChanged') slotVisible: boolean = true;
  /** 探针回报：true = 量到真实贡献，false = 明确 0 贡献 / 复位。 */
  onContributionProbe: (occupied: boolean) => void = (occupied: boolean): void => {};
  /**
   * R26-2：探针快照同拍带回的逐出口贡献掩码（bit0 item / bit1 actions / bit2 badge / bit3 section）。
   * 只在 `probeOnly` 且掩码变化时上报；与 `onContributionProbe(true)` 同轮先于高度到达。
   */
  onContributionMask: (mask: number) => void = (_mask: number): void => {};
  /** 详情分区探针快照同拍带回的配置行（仅 bundle 详情分区、非探针面不回调）。 */
  onConfigRows: (rows: string) => void = (_rows: string): void => {};
  /** R289：已注册 `plugins.tab` 贡献目录（仅 spec 变化时回调；权限 / epoch 失效的迟到回调被拒）。 */
  onManagerTabs: (tabs: DesktopNativePluginManagerTab[], epoch: number) => void =
    (_tabs: DesktopNativePluginManagerTab[], _epoch: number): void => {};
  /**
   * R196-P0.1：添加菜单明确关闭（快照 `closeRequested`）时回调宿主；只在当前 epoch 挂载内生效。
   * 宿主据此关闭外层弹层并把焦点还给触发器。
   */
  onManagerSlotClose: () => void = (): void => {};
  /** R445：外层菜单持有的贡献区焦点桥，透传给展示面（探针面不绑定）。 */
  focusBridge?: DesktopManagerSlotFocusBridge = undefined;
  /** 原生兜底：页面不可隔离 / 超时 / 宿主缺地址时渲染。 */
  @BuilderParam fallbackContent: () => void = this.noFallback;
  @State private slotHeight: number = 0;
  @State private error: string = '';
  @State private epoch: number = 0;
  /**
   * R23-13：探针确认无贡献后的静默收代号（-1 = 未收起）。
   * 等于当前 `epoch` 时卸载 1vp 探针 WebView，但**不落 error 失败态**；请求 / 清单代号变化令
   * `epoch += 1` 后自然恢复重探 —— 既不常驻隐藏 WebView，也不会被 empty 永久锁死。
   */
  @State private probeSettledEpoch: number = -1;
  private timeoutTimer: number = -1;
  private probeSettleTimer: number = -1;
  private lifecycleActive: boolean = false;
  private slotWasHidden: boolean = false;

  aboutToAppear(): void {
    this.lifecycleActive = true;
    this.armTimeout();
  }

  aboutToDisappear(): void {
    this.lifecycleActive = false;
    this.clearTimeout();
  }

  /** 迟到回调门：仅生命周期活跃、同一 epoch 且当前仍挂载时接受。 */
  private slotCallbackCurrent(epoch: number): boolean {
    return this.lifecycleActive && this.epoch === epoch && this.mounted();
  }

  /** R41-2：隐藏保活（停表）→ 清超时表；恢复可见且仍在探测 → 重新武装超时。 */
  private slotVisibleChanged(): void {
    if (!this.slotVisible) {
      this.slotWasHidden = true;
      this.clearTimeout();
      return;
    }
    const resumedFromHidden: boolean = this.slotWasHidden;
    this.slotWasHidden = false;
    // 已因空态收起的探针仅在真实隐藏→可见时重启一轮（同一可见段不重复重挂）；
    // 复用请求重置逻辑推进 epoch，旧 epoch 回调由 slotCallbackCurrent 拒绝，仍受 1.8s / 15s 上限约束。
    if (resumedFromHidden && this.probeOnly && this.probeSettled() && this.lifecycleActive &&
      this.mountConditionsMet()) {
      this.requestChanged();
      return;
    }
    if (this.slotHeight === 0 && this.error.length === 0 && !this.probeSettled()) {
      this.armTimeout();
    }
  }

  @Builder
  noFallback() {
  }

  /** 槽位 / 目标变化：上一轮的高度必须整轮作废，再按 1vp 探测条重测。 */
  private requestChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.epoch += 1;
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }

  /** 插件清单 / 贡献变化：上一轮高度与失败结论作废，重挂新清单重新量高 / 重探。 */
  private pluginEpochChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.epoch += 1;
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }

  /** 上一次已上报的探针结论（只在变化时上报，避免父级反复切布局 / 反复重挂）。 */
  private reportedProbe: boolean = false;
  /** R26-2：上一次已上报的探针贡献掩码（0 = 尚未上报；同一掩码只报一次）。 */
  private reportedMask: number = 0;

  /** 探针回报：同一结论不重复上报；只有真实翻转才通知父级。 */
  private reportContribution(occupied: boolean): void {
    if (!this.probeOnly) { return; }
    if (this.reportedProbe === occupied) { return; }
    this.reportedProbe = occupied;
    this.onContributionProbe(occupied);
  }

  /** R26-2：探针掩码回报（只接受 1..15；同一掩码去重；非探针面不回调）。 */
  private reportContributionMask(mask: number): void {
    if (!this.probeOnly) { return; }
    if (!Number.isSafeInteger(mask) || mask <= 0 || mask > 15) { return; }
    if (this.reportedMask === mask) { return; }
    this.reportedMask = mask;
    if (this.onContributionMask) { this.onContributionMask(mask); }
  }

  private clearTimeout(): void {
    if (this.timeoutTimer !== -1) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = -1;
    }
    if (this.probeSettleTimer !== -1) {
      clearTimeout(this.probeSettleTimer);
      this.probeSettleTimer = -1;
    }
  }

  private armTimeout(): void {
    this.clearTimeout();
    if (!this.slotEnabled || !this.slotVisible || this.launchUrl.length === 0 ||
      !this.requestTargetValid() || this.tabsOnlyRequestValid()) {
      return;
    }
    const epoch: number = this.epoch;
    const delay: number = this.probeOnly ? PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS : PLUGIN_MANAGER_SLOT_TIMEOUT_MS;
    let timer: number = -1;
    timer = setTimeout((): void => {
      if (this.timeoutTimer !== timer) { return; }
      this.timeoutTimer = -1;
      if (this.epoch !== epoch || this.slotHeight > 0 || !this.slotEnabled || !this.slotVisible) { return; }
      if (this.probeOnly) {
        // R23-13：探针 pending / 加载超时也属「确认无贡献」：静默收起并卸载 1vp WebView，不落错误态；
        // 后续 pluginEpoch / 请求变化（epoch 递增）可重新探测。真实槽位仍走下面的超时错误 → 兜底。
        this.settleProbeEmpty();
        return;
      }
      this.error = 'plugin-manager-slot-timeout';
    }, delay);
    this.timeoutTimer = timer;
  }

  /** 探针是否已确认无贡献并静默收起（不是失败态；epoch 递增即复活重探）。 */
  private probeSettled(): boolean {
    return this.probeOnly && this.probeSettledEpoch === this.epoch;
  }

  /** 确认探针无贡献：卸载 1vp 探针 WebView，但保持可重探（epoch 变化自动复活）。 */
  private settleProbeEmpty(): void {
    if (!this.probeOnly || this.probeSettled()) { return; }
    this.slotHeight = 0;
    if (this.error.length > 0) { this.error = ''; }
    this.probeSettledEpoch = this.epoch;
    this.clearTimeout();
  }

  /**
   * 探针 empty 宽限：页面报 empty 后再留一小拍（≤ 1800ms，约 1–2 次 900ms 轮询），
   * 期间若迟到贡献量到高度立即取消；仍为空则静默收起卸载 WebView（不再驻留到 45s）。
   */
  private scheduleProbeSettle(): void {
    if (!this.probeOnly || this.probeSettled() || this.slotHeight > 0) { return; }
    if (this.probeSettleTimer !== -1) { return; }
    const epoch: number = this.epoch;
    let timer: number = -1;
    timer = setTimeout((): void => {
      if (this.probeSettleTimer !== timer) { return; }
      this.probeSettleTimer = -1;
      if (this.epoch !== epoch || this.slotHeight > 0 || !this.slotEnabled) { return; }
      this.settleProbeEmpty();
    }, PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS);
    this.probeSettleTimer = timer;
  }

  /** R289：只读目录请求只允许 `plugins.tab + 空 target`；不产生 DOM 目标，也不启动高度超时。 */
  private tabsOnlyRequestValid(): boolean {
    return this.managerTabsOnly === true && this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_TAB && this.target.length === 0;
  }

  /** 普通请求必须是非空、归一化后逐字不变的受控 target；tabsOnly 走独立只读分支。 */
  private requestTargetValid(): boolean {
    if (this.managerTabsOnly === true) { return this.tabsOnlyRequestValid(); }
    return this.target.length > 0 && desktopPluginManagerSlotTarget(this.slot, this.target) === this.target;
  }

  /** 除探针收起态外的挂载条件（供 mounted 与空探针恢复重探共用）。 */
  private mountConditionsMet(): boolean {
    return this.slotEnabled && desktopPluginManagerSlotKnown(this.slot) &&
      this.requestTargetValid() && this.launchUrl.length > 0 && this.error.length === 0;
  }

  /** 槽位 / 目标 / 地址都合法且探针未静默收起才挂原版页；否则整层退兜底。 */
  private mounted(): boolean {
    return this.mountConditionsMet() && !this.probeSettled();
  }

  private acceptHeight(value: number): void {
    const next: number = desktopPluginManagerSlotHeight(value);
    if (next > 0) {
      this.clearTimeout();
      if (this.slotHeight !== next) { this.slotHeight = next; }
      if (this.error.length > 0) { this.error = ''; }
      this.reportContribution(true);
      return;
    }
    // R26-2：贡献归零后上一轮掩码去重账本一并清零；同一页贡献重新出现（同掩码）时必须重报，
    // 否则父级会因「没有匹配掩码」退回 15 把空槽重新全挂。
    this.reportedMask = 0;
    if (this.slotHeight !== 0) {
      this.slotHeight = 0;
      // 已显示过的控件回到探测态时重新计时，持续空白仍会释放，不因重复的 0 延长等待。
      if (this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL) { this.armTimeout(); }
      this.scheduleProbeSettle();
    }
    this.reportContribution(false);
  }

  private acceptFailure(reason: string): void {
    // 探针的空 / 加载中 / 详情尚未挂载先按软态处理：不落 error 失败态（避免旧实现把 empty 当错误
    // 永久卸载锁死）。R23-13：确认 empty 后走有界宽限再静默收起探针卸载 WebView（不是错误锁死，
    // epoch 变化自动复活重探）；pending / detail-missing 仍在加载中，继续等页面给出结论或超时兜底。
    const softProbe: boolean = this.probeOnly &&
      (reason === 'plugin-manager-slot-empty' || reason === 'plugin-manager-slot-pending' ||
        reason === 'plugin-manager-slot-detail-missing');
    if (softProbe) {
      if (reason === 'plugin-manager-slot-empty') {
        this.reportContribution(false);
        this.scheduleProbeSettle();
      } else if (reason === 'plugin-manager-slot-pending') {
        // 持续可见时 empty 只是加载中的暂态：明确转回 pending 即撤销上一轮空态宽限倒计时，
        // 但不动 15s 探针总上限；之后明确 empty 重来会重新计一轮宽限（计时中重复 empty 不重置）。
        if (this.probeSettleTimer !== -1) {
          clearTimeout(this.probeSettleTimer);
          this.probeSettleTimer = -1;
        }
      }
      return;
    }
    if (reason.length > 0) { this.reportContribution(false); }
    if (reason.length === 0 || (reason === 'plugin-manager-slot-empty' && !this.fallbackOnEmpty)) { return; }
    this.clearTimeout();
    this.slotHeight = 0;
    if (this.error !== reason) { this.error = reason; }
  }

  /** 探测期先显示原生兜底（官方配置 / 市场）。 */
  private showsProbeFallback(): boolean {
    return !this.optional && this.fallbackProvided && this.fallbackWhileProbing &&
      this.mounted() && this.slotHeight === 0;
  }

  /** 挂载条件不成立（未启用 / 目标畸形 / 页面给结论）时是否有原生兜底可显示。 */
  private showsFallback(): boolean {
    return !this.optional && this.fallbackProvided && !this.mounted();
  }

  /** 无兜底且不可挂载：带原因的重试卡（只有非可选项才会出现）。 */
  private showsFailureCard(): boolean {
    return !this.optional && !this.fallbackProvided && !this.mounted();
  }

  /** 当前是否真的有可视内容：决定 spacingAbove / spacingBelow 是否生效。 */
  private occupiesLayout(): boolean {
    return this.slotHeight > 0 || this.showsProbeFallback() || this.showsFallback() || this.showsFailureCard();
  }

  private spacingTop(): number {
    return this.occupiesLayout() ? this.spacingAbove : 0;
  }

  private spacingBottom(): number {
    return this.occupiesLayout() ? this.spacingBelow : 0;
  }

  private retry(): void {
    this.requestChanged();
  }

  @Builder
  private unavailable() {
    if (this.fallbackProvided) {
      // R41-2：隐藏保活期间不渲染原生兜底（避免隐藏子树残留可聚焦 / 可读屏控件）；
      // 本槽不挂 WebView，恢复可见时立即照旧渲染。
      if (this.slotVisible) {
        this.fallbackContent()
      }
    } else {
      Column({ space: 6 }) {
        Text($r('app.string.desktop_plugin_manager_slot_unavailable')).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary')).width('100%')
        Button($r('app.string.desktop_plugin_manager_slot_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          // R21-2：TEXTUAL 不再继承 Harmony 系统品牌蓝；失败卡是原生专有面，与同仓链接/动作统一取
          // WebUI state-business-primary（design-platform.css:280/435：亮 #4176E6 / 暗 #7AAAFF）。
          .fontColor($r('app.color.desktop_state_business_primary'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.retry(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }.width('100%').padding(8).borderRadius(Radius.S)
      .backgroundColor($r('app.color.workspace_canvas')).alignItems(HorizontalAlign.Start)
    }
  }

  /**
   * 唯一的一条探测 / 展示面：探测时高 1vp（ArkWeb 需要非零视口保持 controller 存活），
   * 量到内容后原地长到实测高度。不另建第二个 WebView 做预检。
   */
  @Builder
  private surfaceBody() {
    ForEach([this.epoch], (epoch: number): void => {
      DesktopNativePluginSurface({
        launchUrl: this.launchUrl,
        mode: DESKTOP_PLUGIN_MANAGER_SLOT_MODE,
        managerSlot: this.slot,
        managerSlotTarget: this.target,
        // 探针面按当前详情四个贡献槽合并判定；展示面保持单槽精确切出。
        managerSlotProbe: this.probeOnly,
        managerSlotTabsOnly: this.managerTabsOnly,
        pluginEpoch: this.pluginEpoch,
        compact: this.compact,
        focusBridge: this.focusBridge,
        // R41-2：隐藏保活期间只摘交互 / 焦点 / 读屏并停表，不卸载、不写 enabled(false)。
        hiddenProbeSurface: !this.slotVisible,
        poolParked: !this.slotVisible,
        onManagerSlotHeight: (height: number): void => {
          if (!this.slotCallbackCurrent(epoch) || this.tabsOnlyRequestValid()) { return; }
          this.acceptHeight(height);
        },
        onManagerTabs: (tabs: DesktopNativePluginManagerTab[]): void => {
          if (!this.slotCallbackCurrent(epoch)) { return; }
          if (this.onManagerTabs) { this.onManagerTabs(tabs, this.pluginEpoch); }
        },
        onManagerSlotMask: (mask: number): void => {
          if (!this.slotCallbackCurrent(epoch) || this.tabsOnlyRequestValid()) { return; }
          this.reportContributionMask(mask);
        },
        onManagerSlotFailure: (reason: string): void => {
          if (!this.slotCallbackCurrent(epoch) || this.tabsOnlyRequestValid()) { return; }
          this.acceptFailure(reason);
        },
        onManagerConfigRows: (rows: string): void => {
          if (!this.slotCallbackCurrent(epoch)) { return; }
          if (!this.probeOnly || this.slot !== DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION) { return; }
          if (!this.target.startsWith('bundle:')) { return; }
          if (rows.length === 0 || rows.length > 8192) { return; }
          if (this.onConfigRows) { this.onConfigRows(rows); }
        },
        onManagerSlotClose: (): void => {
          if (!this.slotCallbackCurrent(epoch)) { return; }
          this.onManagerSlotClose();
        },
        onClose: (): void => {
          if (!this.slotCallbackCurrent(epoch)) { return; }
          this.retry();
        }
      })
        .key('desktopPluginManagerSlot-' + this.slot + '-' + this.epoch)
        .width('100%').height(this.slotHeight > 0 ? this.slotHeight : 1)
    }, (epoch: number): string => epoch.toString())
  }

  /** 量到内容后：正常参与排版，高度就是页面实测到的贡献高度。 */
  @Builder
  private slotSurface() {
    // 与 probeSurface 使用同一根组件类型（Stack），高度从 1vp 长到实测值时
    // 只更新属性、不重建子树，避免 surfaceBody/ArkWeb 被卸载重载后再次回到 1vp 形成循环。
    Stack({ alignContent: Alignment.TopStart }) {
      this.surfaceBody()
    }.width('100%')
  }

  /**
   * 1vp 探测面：绝对定位在父级左上角，**不参与排版**。
   *
   * ArkWeb 需要非零视口才能保持 controller 存活，但 1vp 一旦进入父级竖向布局，
   * 就会把下面的原生正文整体推高（真机暗档窗口实测标题 -2、提供方 / 自动选择 /
   * 指南 / 本机直接获取 -5）。这里用 `.position` 把它摘出排版流：原生兜底照常
   * 决定高度并立即呈现，探测条只负责收消息，不再累加 1vp。
   */
  @Builder
  private probeSurface() {
    // 探测面自己保留 1vp 视口（ArkWeb 才能存活），但整块绝对定位挂在父级左上角，
    // 父级竖向布局不为它留位置。
    Stack({ alignContent: Alignment.TopStart }) {
      this.surfaceBody()
    }.width('100%').height(1)
      .position({ x: 0, y: 0 })
      .hitTestBehavior(HitTestMode.None)
  }

  build() {
    Column() {
      if (this.slot === DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL && this.optional) {
        // 同一 Web 从首帧探测保留到详情导航，父裁剪区与子 Web 都至少留 1vp。
        if (this.mounted()) {
          Stack({ alignContent: Alignment.TopStart }) {
            this.surfaceBody()
          }.width('100%').height(this.slotHeight > 0 ? this.slotHeight : 1).clip(true)
            .hitTestBehavior(this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None)
        }
      } else if (this.probeOnly) {
        // 纯探针：只保留 1vp 绝对定位面，不画兜底 / 失败卡，也不留间距。
        if (this.mounted()) { this.probeSurface() }
      } else if (this.optional) {
        // 纯第三方贡献位：只有真的挂上页面时才渲染；探测面绝对定位、不占排版，
        // empty / 超时后整块收起，也不会因为 1vp 把上下文挤出空档。
        if (this.mounted()) {
          // R202：探针→有效高度只改属性，不切换 probeSurface/slotSurface 两套树。
          // 切换会重建 DesktopNativePluginSurface（新 WebView 重新加载回 pending/0 高），
          // 形成 pending → ready → 重建 → pending 的无限重载，贡献永远长不出来。
          Column() {
            Stack({ alignContent: Alignment.TopStart }) {
              this.surfaceBody()
            }.width('100%').height(this.slotHeight > 0 ? this.slotHeight : 1)
              .position({ x: 0, y: 0 })
              .hitTestBehavior(this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None)
          }.width('100%').height(this.slotHeight > 0 ? this.slotHeight : 0)
        }
      } else if (!this.optional && this.mounted()) {
        // 官方配置 / 市场：探测期先上原生兜底，量到外部贡献后再原位替换。
        // 1vp 探测面绝对定位覆在兜底上，正文不等高度、立刻原生呈现。
        if (this.showsProbeFallback()) {
          Stack({ alignContent: Alignment.TopStart }) {
            // R41-2：隐藏保活时只留 1vp 探测面（WebView 不卸载），原生兜底等可见时再渲染。
            if (this.slotVisible) {
              this.fallbackContent()
            }
            this.probeSurface()
          }.width('100%')
        } else {
          this.slotSurface()
        }
      } else {
        this.unavailable()
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      // 间距由槽位自己按「是否真的有内容」给出，0 贡献时不会在首屏插出空档。
      .margin({ top: this.spacingTop(), bottom: this.spacingBottom() })
  }
}
