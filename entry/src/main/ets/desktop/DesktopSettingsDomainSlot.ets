import { webview } from '@kit.ArkWeb';
import { url } from '@kit.ArkTS';
import { getArray, getBoolean, getNumber, getString, parseJson } from 'connection';
import { DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS_DOMAIN } from './DesktopNativePluginSurface';
import { desktopPluginSectionId } from './DesktopPluginSections';
import { DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsDomainLiteTarget,
  desktopSettingsDomainLiteUrl, desktopSettingsLiteTarget } from './DesktopSettingsLite';

/**
 * 设置域单个槽位的原生挂载点（settings-domain）。
 *
 * ## 它承载什么
 *
 * 原版设置的 17 个槽位（`settings.*` / `connectors.*` / `connector.account`）在原生设置
 * 面板里没有一一对应的 React 容器。本组件给**确实有注册项**的槽位一块同源 ArkWeb：
 * 页面在 `settings-domain` 模式下只把目标槽的 DOM 子树置为可见，原生按快照里的实测
 * 高度决定外层占位。
 *
 * 是否挂载由 `DesktopSettingsDomainRegistry` 的真实注册表预检决定：未注册的槽位
 * `registered=false`，连 ArkWeb 都不创建，不会在设置面板打开时并行拉起大量 WebView。
 *
 * ## 高度契约（避免在原生 chrome 上跳变 / 长表单滚不到底）
 *
 * · **固定高槽（`slotHeight > 0`）**：外层从第一帧就占满固定高度，不再等
 *   `contentHeight > 0`，也不让 1vp 探针先进排版；内容就绪只切换不透明度与命中，
 *   高度不变——否则会先 0 / 1vp 再长到固定高，肉眼可见地跳一下；
 * · **自动高槽（`slotHeight === 0`）**：测到高度前外层占位 0；1vp 探针只给 Web
 *   自身布局（外层 0 + `clip` 裁掉），**不参与父容器排版**。页面 1.6s 内仍不上报
 *   高度时探针才提升为真实 1vp 占位自愈，保证不会永远测不到内容；
 * · **长表单**：自动高槽的排版上限提到 12000vp（原 2400 会把更长的表单截断，底部
 *   永远滚不到）；固定高槽内容超过固定高、或自动高槽超过上限时，额外解锁页面内
 *   滚动，保证仍能滚到底。
 *
 * ## 边界
 *
 * · 不注册任何 JavaScript 代理；主帧只允许与启动地址同源，外源主帧导航拒绝；
 * · 文件 / 数据库 / 定位 / 相机权限全部关闭，`multiWindow` 不建子窗；
 * · 只读 `__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN__.snapshot()`，字段严格白名单；
 * · 快照必须与当前 slot / target / key 一致，旧页 / 串目标的快照一律丢弃（页面没回显
 *   的字段按真实 client.js 接口处理，见 parseDomainSnapshot 注释）；
 * · 失败不画「重试 / 错误」卡，只把高度收为 0，避免在原生 chrome 上遮挡原生控件。
 */

/**
 * 文档开始写入的模式值：**不再本地声明**，直接复用 DesktopNativePluginSurface 的
 * `DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS_DOMAIN`。页面注入与契约门禁读的是同一个常量，
 * 免得两处字面量各自漂移（本地副本被改后页面停在旧值，槽位静默不上屏）。
 * 依赖方向是单向的：原生插件面只登记常量、不 import 本文件，运行时无循环。
 */

const STATE_LOADING: string = 'loading';
const STATE_READY: string = 'ready';
const STATE_FAILED: string = 'failed';
const POLL_INTERVAL_MS: number = 800;
/**
 * R25-4 自适应快照节奏：刚加载 / 换面 / 恢复可见 / 激活 / 内容或高度变化时按
 * POLL_INTERVAL_MS（800ms）快拍；连续 POLL_STABLE_ROUNDS 拍归一化快照签名一致后
 * 降到 4s 低频心跳，继续兜底页面内异步内容 / 动态高度变化；任何真实变化立即回到
 * 800ms 快拍档。
 */
const POLL_HEARTBEAT_MS: number = 4000;
const POLL_STABLE_ROUNDS: number = 3;
const POLL_TIMEOUT_MS: number = 15000;
/**
 * 自动高槽的排版上限（vp）。原 2400 会把更长的长表单截断在 2400vp，底部永远滚不到；
 * 放到 12000，超长内容再由下面的页面内滚动兜底。
 */
const MAX_AUTO_SLOT_HEIGHT: number = 12000;
/** 固定高槽（slotHeight > 0）的合法上限；实际高度仍以调用方给的值优先。 */
const MAX_FIXED_SLOT_HEIGHT: number = 12000;
/**
 * 加载 / 测量期的 1vp 探针：0 高会让 ArkWeb 不布局，页面永远测不到内容。
 * 探针只给 Web 自身高度，默认**不参与外层排版**（外层 0 + clip），否则会先占 1vp
 * 再长高造成跳变；页面在 PROBE_PROMOTE_MS 内仍不上报高度时才提升为真实占位。
 */
const SLOT_PROBE_HEIGHT: number = 1;
const PROBE_PROMOTE_MS: number = 1600;
/** 注册表预检的轮询周期与首帧等待上限。 */
const REGISTRY_POLL_INTERVAL_MS: number = 1000;
const REGISTRY_POLL_TIMEOUT_MS: number = 12000;
/**
 * 设置预检按需刷新策略（R23-7）：
 * · 上次成功确认超过保鲜期后，下一次用户驱动的激活（分区切换 / 可见性恢复 / 重新进入）
 *   补一次一次性重验，避免“永久不刷新”；
 * · 预检失败后的最小重试间隔，防止可见性抖动触发连续整页重载；
 * · 已确认注册表按内容签名缓存：插件启停往返回到已确认签名且仍在缓存期内时直接复用，
 *   不再重载隐藏宿主页。
 */
const DOMAIN_PRECHECK_STALE_MS: number = 30000;
const DOMAIN_PRECHECK_RETRY_MS: number = 1000;
const DOMAIN_CONFIRMED_CACHE_MS: number = 15000;
const DOMAIN_CONFIRMED_CACHE_LIMIT: number = 4;
const MAX_REGISTRY_SLOTS: number = 17;
const MAX_REGISTRY_KEYS: number = 64;
const MAX_REGISTRY_KEY_CHARS: number = 256;
const MAX_REGISTRY_COUNT: number = 1024;

/** 本域真实存在的 17 槽（预检页只接受这些 id，防止异常页面把原生带偏）。 */
const DOMAIN_SLOT_IDS: string[] = [
  'settings.header', 'settings.close', 'settings.action', 'settings.notice',
  'settings.launcher', 'settings.launcher.notifications', 'settings.trigger',
  'settings.onboarding', 'settings.section.icon',
  'settings.models.sign-in', 'settings.models.provider-card', 'settings.models.footer',
  'settings.remoteConnection.content', 'settings.remoteConnection.extensions',
  'connectors.actions', 'connectors.custom', 'connector.account'
];

/** 一个槽位的真实注册摘要（只有 id / 数量 / key，不含内容与用户数据）。 */
export interface DesktopSettingsDomainRegistration {
  slot: string;
  count: number;
  keys: string[];
}

/** 预检快照（页面只给这三个字段）。 */
interface DesktopSettingsDomainRegistrySnapshot {
  ready: boolean;
  slots: DesktopSettingsDomainRegistration[];
  error: string;
}

/**
 * 某个槽当前注册项摘要（count + 排序后的 keys）；变化时原生据此重建槽 ArkWeb，
 * 让宿主页面重新探测新增 / 变更的注册项（client.js 探针命中首项后即 stop，不会自刷新）。
 */
export function desktopDomainSlotSignature(rows: DesktopSettingsDomainRegistration[],
  slot: string, key: string = ''): string {
  for (let i = 0; i < rows.length; i++) {
    const row: DesktopSettingsDomainRegistration = rows[i];
    if (row.slot !== slot) { continue; }
    if (key.length > 0) {
      const wanted: string = key.toLowerCase();
      if (!row.keys.some((value: string): boolean => value.toLowerCase() === wanted)) { continue; }
    }
    const sorted: string[] = row.keys.slice();
    sorted.sort((left: string, right: string): number => left < right ? -1 : (left > right ? 1 : 0));
    return row.count + ':' + sorted.join('\u0001');
  }
  return '';
}

/** 该槽是否确实有可露出的注册项；key 非空时精确匹配注册 key。 */
export function desktopDomainSlotHas(rows: DesktopSettingsDomainRegistration[],
  slot: string, key: string = ''): boolean {
  for (let i = 0; i < rows.length; i++) {
    const row: DesktopSettingsDomainRegistration = rows[i];
    if (row.slot !== slot || row.count <= 0) { continue; }
    if (key.length === 0) { return true; }
    const wanted: string = key.toLowerCase();
    for (let j = 0; j < row.keys.length; j++) {
      if (row.keys[j].toLowerCase() === wanted) { return true; }
    }
  }
  return false;
}

/**
 * 原生设置分区 id → 原版 `settings.section` / `settings.section.icon` 的行 id。
 *
 * 原生导航用自有 id（`settings.general` / `settings.models` / `settings.plugins` /
 * `settings.presets`，第三方分区为 `plugin-section:<原版 id>`），而原版图标槽是按
 * 分区注册项 `options.id` 分发（`general` / `models` / `plugins` / `agent-presets` /
 * 第三方分区原 id）。不换算的话：注册表 key 与 `desktopDomainSlotHas` 的比对、以及
 * 宿主 `settings.section.icon` 的 `request.section` 过滤都对不上，图标槽永远无法命中。
 */
export function desktopDomainSectionId(section: string): string {
  const plugin: string = desktopPluginSectionId(section);
  if (plugin.length > 0) { return plugin; }
  if (section === 'settings.general') { return 'general'; }
  if (section === 'settings.models') { return 'models'; }
  if (section === 'settings.plugins') { return 'plugins'; }
  if (section === 'settings.presets') { return 'agent-presets'; }
  return section;
}

/**
 * 解析桥返回的 JSON 文本。
 *
 * ArkWeb `runJavaScript` 可能把页面 `JSON.stringify(snapshot())` 的结果再包一层
 * JSON 字符串（`"{\\"ready\\":true,...}"`），单次 `parseJson` 只会得到字符串。
 * 这里最多安全剥两层；每一层都先做长度上界与空白校验，解析失败或第二层仍是
 * 字符串一律返回 undefined，不把中间结果当作快照。
 */
function parseDomainJsonObject(text: string, maxChars: number): Object | undefined {
  const body: string = text.trim();
  if (body.length === 0 || body.length > maxChars) { return undefined; }
  const first: Object | undefined = parseJson(body);
  if (first === undefined) { return undefined; }
  if (typeof first !== 'string') { return first; }
  const inner: string = first.trim();
  if (inner.length === 0 || inner.length > maxChars) { return undefined; }
  const second: Object | undefined = parseJson(inner);
  if (second === undefined || typeof second === 'string') { return undefined; }
  return second;
}

/** 解析预检 JSON：严格白名单、去重、长度上限，读不到就返回 undefined。 */
function parseDomainRegistrySnapshot(text: string): DesktopSettingsDomainRegistrySnapshot | undefined {
  const root: Object | undefined = parseDomainJsonObject(text, 262144);
  if (root === undefined) { return undefined; }
  const ready: boolean = getBoolean(root, 'ready') === true;
  const error: string = getString(root, 'error') ?? '';
  const rawSlots: Object[] = getArray(root, 'slots') ?? [];
  const slots: DesktopSettingsDomainRegistration[] = [];
  for (let i = 0; i < rawSlots.length && slots.length < MAX_REGISTRY_SLOTS; i++) {
    const row: Object = rawSlots[i];
    const slot: string = getString(row, 'slot') ?? '';
    if (slot.length === 0 || !DOMAIN_SLOT_IDS.some((value: string): boolean => value === slot)) { continue; }
    if (slots.some((value: DesktopSettingsDomainRegistration): boolean => value.slot === slot)) { continue; }
    const rawKeys: Object[] = getArray(row, 'keys') ?? [];
    const keys: string[] = [];
    for (let j = 0; j < rawKeys.length && keys.length < MAX_REGISTRY_KEYS; j++) {
      const rawKey: Object = rawKeys[j];
      const key: string = typeof rawKey === 'string' ? rawKey.trim() : '';
      if (key.length === 0 || key.length > MAX_REGISTRY_KEY_CHARS) { continue; }
      if (keys.some((value: string): boolean => value === key)) { continue; }
      keys.push(key);
    }
    const rawCount: number = getNumber(row, 'count') ?? 0;
    let count: number = Number.isFinite(rawCount) && rawCount > 0
      ? Math.min(Math.floor(rawCount), MAX_REGISTRY_COUNT) : 0;
    if (count < keys.length) { count = keys.length; }
    slots.push({ slot: slot, count: count, keys: keys });
  }
  return { ready: ready, slots: slots, error: error };
}

/**
 * 单个槽位的快照形状（字段严格白名单）。
 *
 * 按**真实** `@deepseek-ai/dshm-native-plugin-surface/lib/client.js` 的接口对齐：
 * · `shellSlotSnapshot()` → `{ mode, slot, registered, ready, error, width, height }`；
 * · `sidebarFooterSnapshot()` → `{ ready, error, contentHeight }`。
 * 该 dist 里既没有 `settings-domain` 模式，也没有 `key` / `target` / `empty` 字段，
 * 因此这里对身份字段一律「回显了才校验、没回显不臆造」：
 * · `slot` 回显 ⇒ 必须等于当前槽；`key` 回显 ⇒ 必须等于当前 key；
 * · `target` 回显 ⇒ 必须等于当前启动链接；
 * · 三者全缺时（如 sidebar-footer 形状）只能靠同源文档 + 面代数（surfaceKey）兜底，
 *   这里如实带 `hasSlot / hasKey / hasTarget`，不假装校验过；
 * · 高度同时接受 `height` 与 `contentHeight` 两种真实字段名；
 * · `empty` 缺省按「实测高度 ≤ 0」推断——默认 true 会把真实页面永远当成空槽。
 */
interface DesktopSettingsDomainSnapshot {
  slot: string;
  key: string;
  target: string;
  ready: boolean;
  empty: boolean;
  clipped: boolean;
  height: number;
  error: string;
  hasSlot: boolean;
  hasKey: boolean;
  hasTarget: boolean;
}

function parseDomainSnapshot(text: string): DesktopSettingsDomainSnapshot | undefined {
  const root: Object | undefined = parseDomainJsonObject(text, 4096);
  if (root === undefined) { return undefined; }
  const rawSlot: string | undefined = getString(root, 'slot');
  const rawKey: string | undefined = getString(root, 'key');
  const rawTarget: string | undefined = getString(root, 'target');
  const ready: boolean = getBoolean(root, 'ready') === true;
  const error: string = getString(root, 'error') ?? '';
  const rawHeight: number = getNumber(root, 'height') ?? getNumber(root, 'contentHeight') ?? 0;
  const finite: number = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 0;
  const height: number = Math.min(finite, MAX_AUTO_SLOT_HEIGHT);
  const declaredEmpty: boolean | undefined = getBoolean(root, 'empty');
  const empty: boolean = declaredEmpty !== undefined ? declaredEmpty : height <= 0;
  return {
    slot: (rawSlot ?? '').trim(),
    key: (rawKey ?? '').trim(),
    target: (rawTarget ?? '').trim(),
    ready: ready,
    empty: empty,
    clipped: finite > MAX_AUTO_SLOT_HEIGHT,
    height: height,
    error: error,
    hasSlot: rawSlot !== undefined,
    hasKey: rawKey !== undefined,
    hasTarget: rawTarget !== undefined
  };
}

/**
 * 设置注册表预检的按需刷新闸门（R23-7）。
 *
 * 一次预检 = 在隐藏 1vp 处重新加载完整宿主页，成本远高于普通状态更新，因此只在
 * 「首次尚未确认 / 内容签名确实变化 / 上次失败需重试 / 超过保鲜期」时才放行：
 * · 普通分区切换、面板可见性恢复、重新 onAppear 不改变注册表内容 ⇒ decide 返回 skip，
 *   不换 WebviewController，不重挂整页宿主页；
 * · 插件清单 / 分区清单 / 第三方目录签名变化 ⇒ 宿主调用 markChanged()，decide 返回
 *   probe 或 cache（签名回到已确认值且缓存仍新鲜时复用，不重载）；
 * · 探测在途期间内容又变化 ⇒ markChanged 重新置脏，settle 后 needsFollowUp 为真，
 *   宿主合并后补探一次，不丢更新；
 * · 预检失败保留已确认注册表，并在最小重试间隔后允许下一次激活重试；
 * · 超过 DOMAIN_PRECHECK_STALE_MS 后下一次激活强制重验一次，不会退回永久不刷新。
 */
export class DesktopDomainRefreshGate {
  private settled: boolean = false;
  private failed: boolean = false;
  private settledAt: number = 0;
  private confirmedSignature: string = '';
  private inFlightSignature: string = '';
  private dirty: boolean = false;
  private cacheSignature: string[] = [];
  private cacheRows: DesktopSettingsDomainRegistration[][] = [];
  private cacheAt: number[] = [];

  /** 换宿主 / 设置入口时整体复位：旧注册表与缓存不能沿用。 */
  reset(): void {
    this.settled = false;
    this.failed = false;
    this.settledAt = 0;
    this.confirmedSignature = '';
    this.inFlightSignature = '';
    this.dirty = false;
    this.cacheSignature = [];
    this.cacheRows = [];
    this.cacheAt = [];
  }

  /** 注册表相关信号（插件清单 / 分区清单 / 第三方目录签名变化）来了：标脏待合并判定。 */
  markChanged(): void {
    this.dirty = true;
  }

  /**
   * 决定本次激活是否需要再探测：'probe' = 一次性再探测；'cache' = 复用已确认缓存；
   * 'skip' = 内容未变且仍新鲜，不重载隐藏宿主页。本方法只更新闸门判定状态，不创建定时器。
   */
  decide(signature: string, now: number): string {
    if (this.inFlightSignature.length > 0) {
      // 已有一轮一次性探测在途（含被隐藏打断、恢复续上的那次）：不堆叠新探测；
      // 在途期间的新变化保留脏标记，由 settle 后 needsFollowUp 合并补探一次。
      return 'skip';
    }
    if (this.dirty) {
      if (this.settled && !this.failed && signature === this.confirmedSignature) {
        // 信号来回变化又回到已确认签名：内容未变，清脏跳过。
        this.dirty = false;
        return 'skip';
      }
      if (!this.failed) {
        const cached: DesktopSettingsDomainRegistration[] | undefined = this.cachedRows(signature, now);
        if (cached !== undefined) {
          this.dirty = false;
          this.confirmedSignature = signature;
          return 'cache';
        }
      }
      return 'probe';
    }
    if (!this.settled || this.failed) {
      if (this.settled && now - this.settledAt < DOMAIN_PRECHECK_RETRY_MS) { return 'skip'; }
      return 'probe';
    }
    return now - this.settledAt >= DOMAIN_PRECHECK_STALE_MS ? 'probe' : 'skip';
  }

  /** 最近确认的注册表按内容签名取回（缓存过期或未命中返回 undefined）。 */
  cachedRows(signature: string, now: number): DesktopSettingsDomainRegistration[] | undefined {
    if (signature.length === 0) { return undefined; }
    for (let i = 0; i < this.cacheSignature.length; i++) {
      if (this.cacheSignature[i] !== signature) { continue; }
      return now - this.cacheAt[i] <= DOMAIN_CONFIRMED_CACHE_MS ? this.cacheRows[i] : undefined;
    }
    return undefined;
  }

  /** 真正发起一次一次性再探测前调用：记录在途签名并消费当前脏标记。 */
  beginProbe(signature: string): void {
    this.inFlightSignature = signature;
    this.dirty = false;
  }

  /** 预检收口（成功确认 / 失败）：更新新鲜度、在途签名与已确认缓存。 */
  settle(ok: boolean, rows: DesktopSettingsDomainRegistration[], now: number): void {
    this.settled = true;
    this.settledAt = now;
    this.failed = !ok;
    const signature: string = this.inFlightSignature;
    this.inFlightSignature = '';
    if (!ok || signature.length === 0) { return; }
    this.confirmedSignature = signature;
    this.remember(signature, rows, now);
  }

  /** 探测在途期间内容又有新变化：完成后需要宿主合并补探一次。 */
  needsFollowUp(signature: string): boolean {
    return this.dirty && signature !== this.confirmedSignature;
  }

  private remember(signature: string, rows: DesktopSettingsDomainRegistration[], now: number): void {
    for (let i = 0; i < this.cacheSignature.length; i++) {
      if (this.cacheSignature[i] !== signature) { continue; }
      this.cacheRows[i] = rows;
      this.cacheAt[i] = now;
      return;
    }
    if (this.cacheSignature.length >= DOMAIN_CONFIRMED_CACHE_LIMIT) {
      this.cacheSignature.shift();
      this.cacheRows.shift();
      this.cacheAt.shift();
    }
    this.cacheSignature.push(signature);
    this.cacheRows.push(rows);
    this.cacheAt.push(now);
  }
}

@Component
export struct DesktopSettingsDomainSlot {
  /** 宿主启动链接（已认证）。空串 = 不挂载。 */
  @Prop @Watch('onTargetChanged') launchUrl: string = '';
  /**
   * 注册表预检结论：这个槽确实有可露出的注册项时才为 true。
   * false 时连 ArkWeb 都不创建；一个槽都没注册时不会并行拉起大量 WebView。
   */
  @Prop @Watch('onRegisteredChanged') registered: boolean = false;
  @Prop @Watch('onNavigationWaitChanged') navigationWait: boolean = false;
  @State private navigationDeferred: boolean = false;
  /** 目标槽 id；必须落在宿主白名单里。 */
  @Prop @Watch('onTargetChanged') domainSlot: string = '';
  /** keyed 槽的键（provider-card 的 adapter 命名空间）。 */
  @Prop @Watch('onTargetChanged') domainKey: string = '';
  /** 用于 keyed 槽在 DOM 里按可见名定位（provider-card 的显示名）。 */
  @Prop @Watch('onTargetChanged') domainLabel: string = '';
  /** 设置壳模式下面板要选中的原版分区 id（section.icon 用）。 */
  @Prop @Watch('onTargetChanged') domainSection: string = '';
  /**
   * 宿主当前真实选中的原版分区 id（仅 settings.section.icon 传入）。
   *
   * 只用于让图标页按真实当前选择判断 active，**不参与 surfaceKey、不重建页面**：
   * 选中变化时只把新值同步进仍在运行的同源页面；本行与新旧选中都无关时连同步都不做。
   */
  @Prop @Watch('onActiveSectionChanged') activeSection: string = '';
  /** 固定宽度（vp）；0 = 100%。图标槽用 16。 */
  @Prop slotWidth: number = 0;
  /** 固定高度（vp）；0 = 按内容测量。 */
  @Prop slotHeight: number = 0;
  /** 是否参与命中测试（纯展示槽为 false）。 */
  @Prop interactive: boolean = true;
  /** 该槽注册项摘要（count/keys）；变化后重建页面以重新探测，避免新增注册项永远不显示。 */
  @Prop @Watch('onRegistrationSignatureChanged') domainRegistrationSignature: string = '';
  /** 是否共享主工作台存储（公告已读、主题等）。 */
  @Prop shareStorage: boolean = true;
  /**
   * 宿主活动信号（R23-4）：设置面板不可见 / 被模态遮挡时由宿主置 false，暂停 800ms 轮询；
   * 恢复 true 时立即刷新一次并恢复必要轮询。默认 true 兼容未传该参数的宿主。
   */
  @Prop @Watch('onHostActiveChanged') active: boolean = true;
  /** 内容高度变化回执（0 = 空）。 */
  onContentHeight: (height: number) => void = (_height: number): void => {};
  /**
   * 槽面「真实可见」回执：仅 READY 且实测非空（contentHeight > 0）时为 true。
   * 加载 / 失效 / 空态一律 false，调用方据此回退原生占位（如 settings.section.icon 回退原生图标）。
   */
  onSlotVisible: (visible: boolean) => void = (_visible: boolean): void => {};

  private controller: webview.WebviewController = new webview.WebviewController();
  @State private slotState: string = STATE_LOADING;
  @State private contentHeight: number = 0;
  /** 换页面代数：目标 / URL 变化时 +1，强制 Web 以新 document-start 脚本重建。 */
  @State private targetEpoch: number = 0;
  private origin: string = '';
  private controllerAttached: boolean = false;
  private documentReady: boolean = false;
  /** 文档代数：每次换面 / 新文档开始 / 卸载都递增，异步轮询返回后据此丢弃旧文档读数。 */
  private documentEpoch: number = 0;
  private alive: boolean = true;
  private revision: number = 0;
  private pollTimer: number = -1;
  private pollDeadline: number = 0;
  // 单个文档只接收最新有效请求。超时后允许下一拍接管，旧回调不能解锁新请求。
  private readSerial: number = 0;
  private readDeadline: number = 0;
  private acceptedRaw: string = '';
  private acceptedSlot: DesktopSettingsDomainSnapshot | undefined = undefined;
  /** 上一次已接受快照的归一化签名（只含会驱动 @State / 布局 / 回执的字段）。 */
  private acceptedSignature: string = '';
  /** 当前轮询档位（ms）：快拍 800 / 稳定心跳 4000。 */
  private pollCadenceMs: number = POLL_INTERVAL_MS;
  /** 连续稳定快拍次数：达到 POLL_STABLE_ROUNDS 后降到心跳档，真实变化清零。 */
  private stableRounds: number = 0;
  private pollStarted: number = 0;
  private lastReported: number = -1;
  private lastVisibleReported: boolean = false;
  /** 自动高槽：1vp 探针是否已从「仅 Web 自用」提升为真实占位（页面静默时自愈）。 */
  @State private probePromoted: boolean = false;
  /** 内容超过可视高时是否已尝试解锁页面内滚动（每个面只做一次）。 */
  private scrollUnlocked: boolean = false;
  /**
   * R60-1：本槽面是否正在走受控 lite profile（安全槽：models 分区）。失败（401/404/网络/渲染
   * 退出 / 首屏期限 / 槽未渲染）时在同一 controller 上回退原完整页；不新增第二个 WebView。
   */
  private liteAttempt: boolean = false;
  /** R60-1：lite 首屏期限（Date.now() 基准；0 = 未武装）。 */
  private liteDeadline: number = 0;
  /** R60-1：本次加载的受控 lite 地址（空 = 未启用 / 已回退）。 */
  private liteTargetUrl: string = '';
  /** R60-1：本组件生命周期内是否已回退过完整页（避免 lite/full 循环重载）。 */
  private liteExhausted: boolean = false;
  /** R60-1：lite 首屏期限定时器句柄（-1 = 无）。 */
  private liteTimer: number = -1;
  /** 上一次已处理的 activeSection：用于判断本次选中变化是否影响本行。 */
  private lastActiveSection: string = '';
  /** 当前文档最近一次实际写入页面的 activeSection（换文档后清空，用于就绪时补同步）。 */
  private appliedActiveSection: string = '';
  /**
   * 槽面轮询闸门（R23-4）：可见（onVisibleAreaChange）+ 宿主 active + 应用前台
   * （dshDesktopVoiceForeground）三者同时成立才允许 800ms 轮询。默认全真，保证首次布局前
   * 不会误停；首次布局 / 0 高探针期的瞬时 false 由 slotEverVisible 忽略。
   * R24-3：改为 @State，隐藏 / 被遮挡时同步收回 Web 的焦点 / Tab 序 / 读屏态。
   */
  @State private slotVisible: boolean = true;
  private slotEverVisible: boolean = false;
  private foreground: boolean = true;

  aboutToAppear(): void {
    this.alive = true;
    this.controller = new webview.WebviewController();
    this.controllerAttached = false;
    this.documentReady = false;
    this.documentEpoch = 0;
    this.origin = '';
    this.slotState = STATE_LOADING;
    this.navigationDeferred = this.navigationWait;
    this.contentHeight = 0;
    this.scrollUnlocked = false;
    this.probePromoted = false;
    this.liteAttempt = false;
    this.liteDeadline = 0;
    this.liteTargetUrl = '';
    this.liteExhausted = false;
    this.liteTimer = -1;
    this.pollStarted = 0;
    this.acceptedSignature = '';
    this.pollCadenceMs = POLL_INTERVAL_MS;
    this.stableRounds = 0;
    this.lastReported = -1;
    this.lastVisibleReported = false;
    this.lastActiveSection = this.activeSection;
  }

  /**
   * 当前选中分区变化：不重置页面、不换控制器。只有本行确实是受影响的两行之一
   * （旧选中或新选中）且图标页正在运行时，才把新值同步进页面。
   */
  private onActiveSectionChanged(): void {
    const previous: string = this.lastActiveSection;
    const next: string = this.activeSection;
    this.lastActiveSection = next;
    if (this.domainSlot !== 'settings.section.icon' || previous === next) { return; }
    if (this.domainSection !== previous && this.domainSection !== next) { return; }
    this.pushActiveSection(next);
  }

  /** 把真实当前选中分区写入已就绪的图标页（同源页面 globalThis，不重新加载）。 */
  private pushActiveSection(section: string): void {
    if (!this.alive || !this.controllerAttached || !this.documentReady || !this.webMounted()) { return; }
    this.appliedActiveSection = section;
    const active: string = JSON.stringify(section);
    const script: string = '(function(){try{' +
      'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_ACTIVE_SECTION__=' + active + ';' +
      '}catch(_){ }})()';
    try {
      this.controller.runJavaScript(script).catch((): void => {});
    } catch (_) {
    }
  }

  /**
   * 目标变化（分区图标切换 / provider-card 换键 / 启动链接更新）必须换一份页面：
   * document-start 写入的 slot / key / section 只在加载时生效，不能沿用旧值。
   */
  private onTargetChanged(): void {
    this.resetSurface();
  }

  private onNavigationWaitChanged(): void {
    if (!this.navigationWait) {
      this.navigationDeferred = false;
      return;
    }
    // 不撤掉已有交互内容的页面，避免丢失表单、浮层或输入焦点。
    if (this.navigationDeferred || !this.alive || this.slotState === STATE_FAILED ||
      (this.interactive && this.slotState === STATE_READY && this.contentHeight > 0)) { return; }
    this.navigationDeferred = true;
    this.resetSurface();
  }

  private onRegisteredChanged(): void {
    this.resetSurface();
  }

  private onRegistrationSignatureChanged(): void {
    this.resetSurface();
  }

  private resetSurface(): void {
    this.revision++;
    this.targetEpoch++;
    // 目标变了就换控制器：旧 Web 不做二用，避免同一 controller 绑定两份文档。
    this.controller = new webview.WebviewController();
    this.stopPolling();
    this.clearLiteTimer();
    this.liteAttempt = false;
    this.liteDeadline = 0;
    this.liteTargetUrl = '';
    this.documentReady = false;
    this.documentEpoch++;
    this.controllerAttached = false;
    this.scrollUnlocked = false;
    this.probePromoted = false;
    this.pollStarted = 0;
    this.appliedActiveSection = '';
    this.slotState = this.registered ? STATE_LOADING : STATE_FAILED;
    this.contentHeight = 0;
    this.notifyHeight();
    this.notifyVisible();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.revision++;
    this.clearLiteTimer();
    this.liteAttempt = false;
    this.liteDeadline = 0;
    this.liteTargetUrl = '';
    this.documentReady = false;
    this.documentEpoch++;
    this.stopPolling();
    this.slotState = STATE_FAILED;
    this.contentHeight = 0;
    this.scrollUnlocked = false;
    this.probePromoted = false;
    this.notifyHeight();
    this.notifyVisible();
  }

  private hostUrl(): string {
    return this.launchUrl.trim();
  }

  /** R60-1：当前槽可用的受控 lite 目标（仅白名单安全槽；已回退 / 未启用返回空串走完整页）。 */
  private liteTarget(): string {
    if (this.liteExhausted) { return ''; }
    const candidate: string = desktopSettingsDomainLiteUrl(this.hostUrl(), this.domainSlot);
    if (candidate.length === 0) { return ''; }
    return desktopSettingsDomainLiteTarget(candidate, this.hostUrl(), this.domainSlot);
  }

  private clearLiteTimer(): void {
    if (this.liteTimer >= 0) {
      clearTimeout(this.liteTimer);
      this.liteTimer = -1;
    }
  }

  /** R60-1：武装 lite 首屏期限；到期仍未 READY 则在同一 controller 回退原完整页。 */
  private armLiteTimer(revision: number, surface: string): void {
    this.clearLiteTimer();
    if (this.liteAttempt !== true) { return; }
    const delay: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;
    this.liteTimer = setTimeout((): void => {
      this.liteTimer = -1;
      if (!this.alive || revision !== this.revision || surface !== this.surfaceKey()) { return; }
      if (this.liteAttempt === true && this.slotState !== STATE_READY) {
        this.tryLiteFallback();
      }
    }, delay);
  }

  /**
   * R60-1：lite 失败回退原完整页（同一 controller / WebView，不新增第二个 C）。
   * 本次挂载只回退一次（liteExhausted）；回退后不再尝试 lite，403/404/401、网络错误、
   * 渲染退出与首屏超时都走这里。
   */
  private tryLiteFallback(): boolean {
    if (!this.alive || !this.controllerAttached || this.liteAttempt !== true) { return false; }
    this.liteExhausted = true;
    this.liteAttempt = false;
    this.liteDeadline = 0;
    this.liteTargetUrl = '';
    this.clearLiteTimer();
    this.stopPolling();
    this.documentReady = false;
    this.documentEpoch++;
    this.slotState = STATE_LOADING;
    this.contentHeight = 0;
    this.scrollUnlocked = false;
    this.probePromoted = false;
    this.notifyHeight();
    this.notifyVisible();
    const fullUrl: string = this.hostUrl();
    if (fullUrl.length === 0) {
      this.fail();
      return false;
    }
    const revision: number = this.revision;
    const surface: string = this.surfaceKey();
    setTimeout((): void => {
      if (!this.alive || !this.controllerAttached || revision !== this.revision
        || surface !== this.surfaceKey()) { return; }
      try {
        this.controller.loadUrl(fullUrl);
      } catch (_) {
        this.fail();
      }
    }, 0);
    return true;
  }

  /** 当前槽面身份：目标变化后旧页面的回调不得再改新状态。 */
  private surfaceKey(): string {
    return this.targetEpoch + '|' + this.domainSlot + '|' + this.domainKey + '|' + this.domainSection + '|'
      + (this.registered ? '1' : '0') + '|' + this.domainLabel + '|' + this.hostUrl();
  }

  private webMounted(): boolean {
    if (this.navigationDeferred) { return false; }
    return this.registered && this.hostUrl().length > 0 && this.slotState !== STATE_FAILED;
  }

  /** 固定高槽：高度由调用方契约给定，与 contentHeight 无关。 */
  private isFixedSlot(): boolean {
    return this.slotHeight > 0;
  }

  private fixedHeight(): number {
    return Math.max(0, Math.min(this.slotHeight, MAX_FIXED_SLOT_HEIGHT));
  }

  /**
   * 外层实际占位。
   * · 固定高槽：从第一帧就占满固定高；等 contentHeight 才长高正是跳变的来源；
   * · 自动高槽：测到高度前占位 0；1vp 探针只在「已提升」时才进排版（自愈兜底）。
   */
  private containerHeight(): number {
    if (!this.webMounted()) { return 0; }
    if (this.isFixedSlot()) {
      // 固定高只在加载 / 有内容时保留；实测为空（READY 且 contentHeight<=0）必须收为 0，
      // 否则空注册槽会在原生 chrome 上永久留一条 32vp 空白占位。
      if (this.slotState === STATE_READY && this.contentHeight <= 0) { return 0; }
      return this.fixedHeight();
    }
    if (this.contentHeight > 0) { return this.contentHeight; }
    return this.probePromoted ? SLOT_PROBE_HEIGHT : 0;
  }

  /**
   * 挂给 ArkWeb 自身的高度。0 高 Web 不布局、测不到内容，所以探针期给 Web 1vp；
   * 外层同时是 0 + clip，1vp 因此不参与父容器排版，不会把面板顶高一下。
   */
  private webHeight(): number {
    const height: number = this.containerHeight();
    return height > 0 ? height : SLOT_PROBE_HEIGHT;
  }

  /** 有内容可显示：仅 READY 且实测非空；空内容 / 失效 / 加载期一律透明，调用方回退原生占位。 */
  private hasVisibleContent(): boolean {
    return this.slotState === STATE_READY && this.contentHeight > 0;
  }

  private webOpacity(): number {
    return this.hasVisibleContent() ? 1 : 0;
  }

  /**
   * 真实可交互槽面（R24-3）：仅已注册挂载、READY 且实测非空、interactive、宿主 active 且
   * 槽面可见时成立。加载 / 空态 / 失败 / interactive:false（header、导航图标等展示槽）/
   * 面板隐藏或被模态遮挡时一律不成立。
   */
  private slotInteractiveReady(): boolean {
    return this.alive && this.webMounted() && this.interactive && this.active && this.slotVisible
      && this.slotState === STATE_READY && this.contentHeight > 0;
  }

  /** ArkWeb 键盘焦点门控：加载 / 空态 / 失败 / 非交互 / 隐藏时退出 Tab 序，真实交互槽恢复可聚焦。 */
  private webFocusable(): boolean {
    return this.slotInteractiveReady();
  }

  /** 无障碍门控（与焦点同源）：非交互装饰槽、加载 / 空 / 失败 / 隐藏时不向读屏暴露 Web 文档节点。 */
  private webAccessible(): boolean {
    return this.slotInteractiveReady();
  }

  /**
   * ArkWeb 使能：仅在失败 / 卸载后关闭；加载、空态、就绪保持 enabled(true)。
   * 真机经验（DesktopNativePluginSurface.ets:7796-7799）：ArkWeb enabled(false) 会连带冻结
   * 文档加载与脚本执行，加载 / 非交互槽若禁用会卡死高度测量与域脚本；不可达性由
   * focusable / tabIndex / accessibilityLevel / hitTestBehavior / opacity 共同保证。
   */
  private webEnabled(): boolean {
    return this.alive && this.slotState !== STATE_FAILED;
  }

  /** Web 在父级 Tab 序中的位置：仅真实交互就绪槽占 0，其余 -1 跳过。 */
  private webTabIndex(): number {
    return this.webFocusable() ? 0 : -1;
  }

  /** 命中只给真的可交互就绪面：空槽 / 非交互 / 隐藏 / 被遮挡时都不许吞掉原生点击。 */
  private webHitTest(): HitTestMode {
    if (!this.slotInteractiveReady()) {
      return HitTestMode.None;
    }
    return HitTestMode.Default;
  }

  /** 回给面板的高度：固定高槽报固定高，避免「先缩到 0 再长回来」的跳变。 */
  private reportableHeight(): number {
    if (!this.alive || !this.webMounted()) { return 0; }
    return this.isFixedSlot() ? this.fixedHeight() : this.contentHeight;
  }

  private notifyHeight(): void {
    const height: number = this.reportableHeight();
    if (this.lastReported === height) { return; }
    this.lastReported = height;
    this.onContentHeight(height);
  }

  /** 当前槽面是否真实可见（READY 且非空）。 */
  private slotVisibleNow(): boolean {
    return this.alive && this.slotState === STATE_READY && this.contentHeight > 0;
  }

  /** 可见性变化回执：只在真的翻转时通知调用方，避免轮询抖动。 */
  private notifyVisible(): void {
    const visible: boolean = this.slotVisibleNow();
    if (visible === this.lastVisibleReported) { return; }
    this.lastVisibleReported = visible;
    this.onSlotVisible(visible);
  }

  /**
   * 快照身份校验：页面回显了 slot / target / key 就必须与当前一致，
   * 否则就是换了目标（或串了槽）的旧页快照，一律丢弃，绝不写入当前状态。
   * 没回显的字段不臆造——真实 client.js 的 sidebar-footer 形状只有 ready/error/contentHeight。
   */
  private snapshotMatches(snapshot: DesktopSettingsDomainSnapshot): boolean {
    if (snapshot.hasSlot && snapshot.slot !== this.domainSlot) { return false; }
    if (snapshot.hasKey && snapshot.key !== this.domainKey) { return false; }
    if (snapshot.hasTarget && snapshot.target !== this.hostUrl()) { return false; }
    return true;
  }

  /**
   * 内容比可视区高时（固定高槽装长表单 / 自动高槽超上限），解锁页面内滚动，
   * 保证表单底部仍能滚到；真实 UI 不动，只补一条 overflow 兜底。
   */
  private unlockPageScroll(surface: string): void {
    if (this.scrollUnlocked || surface !== this.surfaceKey()) { return; }
    this.scrollUnlocked = true;
    const script: string = [
      '(function(){try{',
      'var root=document.scrollingElement||document.documentElement;',
      'if(root){root.style.overflowY="auto";root.style.webkitOverflowScrolling="touch";}',
      'var body=document.body;',
      'if(body){var css=getComputedStyle(body);',
      'if(css&&css.overflowY==="hidden"){body.style.overflowY="auto";}}',
      '}catch(_){}})()',
    ].join('');
    this.controller.runJavaScript(script).catch((): void => {});
  }

  private startScripts(): Array<ScriptItem> {
    const mode: string = JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS_DOMAIN);
    const slot: string = JSON.stringify(this.domainSlot);
    const key: string = JSON.stringify(this.domainKey);
    const label: string = JSON.stringify(this.domainLabel);
    const section: string = JSON.stringify(this.domainSection);
    // 仅图标槽注入真实当前选中分区；其它槽（header / provider-card 等）脚本保持原样，
    // 其生命周期不与设置页当前选择绑定。
    const activeSection: string = this.domainSlot === 'settings.section.icon'
      ? 'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_ACTIVE_SECTION__=' + JSON.stringify(this.activeSection) + ';'
      : '';
    const source: string = [
      '(function(){',
      'try{',
      'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';',
      'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__=' + slot + ';',
      'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_KEY__=' + key + ';',
      'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_LABEL__=' + label + ';',
      'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_SECTION__=' + section + ';',
      activeSection,
      '}catch(_){ }',
      '})();'
    ].join('');
    return [{ script: source, scriptRules: ['*'] }];
  }

  private loadSurface(): void {
    if (!this.alive || !this.controllerAttached || this.hostUrl().length === 0) { return; }
    const revision: number = this.revision;
    const surface: string = this.surfaceKey();
    const lite: string = this.liteTarget();
    this.liteAttempt = lite.length > 0;
    this.liteTargetUrl = lite;
    this.liteDeadline = this.liteAttempt ? Date.now() + DESKTOP_SETTINGS_LITE_TIMEOUT_MS : 0;
    const target: string = this.liteAttempt ? lite : this.hostUrl();
    if (this.liteAttempt) { this.armLiteTimer(revision, surface); }
    setTimeout((): void => {
      if (!this.alive || !this.controllerAttached || revision !== this.revision
        || surface !== this.surfaceKey()) { return; }
      try {
        this.controller.loadUrl(target);
      } catch (_) {
        if (this.liteAttempt === true && this.tryLiteFallback()) { return; }
        this.fail();
      }
    }, 0);
  }

  private acceptDocument(href: string): boolean {
    if (href === 'about:blank' || href === 'about:srcdoc') { return true; }
    if (this.origin.length === 0) { return false; }
    try {
      return url.URL.parseURL(href).origin === this.origin;
    } catch (_) {
      return false;
    }
  }

  private intercept(event: OnLoadInterceptEvent): boolean {
    const href: string = event.data.getRequestUrl();
    if (href === 'about:blank' || href === 'about:srcdoc' || !event.data.isMainFrame()) { return false; }
    return !this.acceptDocument(href);
  }

  private fail(): void {
    if (!this.alive) { return; }
    this.clearLiteTimer();
    this.liteAttempt = false;
    this.liteDeadline = 0;
    this.liteTargetUrl = '';
    this.stopPolling();
    this.slotState = STATE_FAILED;
    this.contentHeight = 0;
    this.notifyHeight();
    this.notifyVisible();
  }

  private stopPolling(): void {
    this.readSerial++;
    this.readDeadline = 0;
    this.acceptedRaw = '';
    this.acceptedSlot = undefined;
    this.acceptedSignature = '';
    this.pollCadenceMs = POLL_INTERVAL_MS;
    this.stableRounds = 0;
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
  }

  /** 轮询闸门：仅当槽面可见、宿主激活且应用在前台时才允许读快照。 */
  private pollingAllowed(): boolean {
    return this.alive && this.slotVisible && this.active && this.foreground;
  }

  /** 当前文档是否处于可轮询状态（已就绪、已注册、非失败且闸门放行）。 */
  private canPollDocument(): boolean {
    return this.alive && this.documentReady && this.registered && this.hostUrl().length > 0
      && this.slotState !== STATE_FAILED && this.pollingAllowed();
  }

  private onHostActiveChanged(): void {
    this.syncPolling();
  }

  private onHostForegroundChanged(foreground: boolean): void {
    if (this.foreground === foreground) { return; }
    this.foreground = foreground;
    this.syncPolling();
  }

  /**
   * 槽面可见性变化（R23-4）：隐藏 / 滚出视口时停掉 800ms 轮询并丢弃在途读数；恢复可见时
   * 立即补读一次并重新挂上必要轮询。首帧布局前的瞬时 false（以及 0 高探针期的 ratio=0）
   * 不当作隐藏，否则自动高槽永远量不到高度。
   */
  private onSlotVisibilityChanged(visible: boolean): void {
    if (visible) {
      this.slotEverVisible = true;
      if (!this.slotVisible) {
        this.slotVisible = true;
        this.syncPolling();
      }
      return;
    }
    if (!this.slotEverVisible && (this.slotState !== STATE_READY || this.containerHeight() <= 0)) {
      return;
    }
    if (this.slotVisible) {
      this.slotVisible = false;
      this.pauseSlotPolling();
    }
  }

  /** 暂停轮询但保留 acceptedRaw 去重缓存：恢复可见时同值快照仍可直接复用。 */
  private pauseSlotPolling(): void {
    this.readSerial++;
    this.readDeadline = 0;
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
  }

  /** 起 800ms 定时器并立即读一次；调用方保证闸门已放行且文档就绪。 */
  private armPollTimer(): void {
    if (this.pollTimer >= 0) { return; }
    this.pollStarted = Date.now();
    this.pollDeadline = this.pollStarted + POLL_TIMEOUT_MS;
    // 每次重新武装（加载完成 / 可见性恢复 / 激活 / 回前台）都从快拍档开始并立即补读。
    this.stableRounds = 0;
    this.pollCadenceMs = POLL_INTERVAL_MS;
    this.pollTimer = setInterval((): void => {
      this.poll().catch((): void => {});
    }, POLL_INTERVAL_MS);
    this.poll().catch((): void => {});
  }

  /**
   * 可见性 / 宿主激活 / 前后台变化后同步轮询：闸门关闭时停表并丢弃在途读数；闸门放行且
   * 文档就绪时立即刷新一次并恢复定时器。READY 后仍需轮询：页面侧只经 ResizeObserver /
   * 图标探针更新高度快照，没有推送通道，永久停轮询会漏掉内容尺寸变化。
   */
  private syncPolling(): void {
    if (!this.alive) { return; }
    if (!this.pollingAllowed()) {
      this.pauseSlotPolling();
      return;
    }
    if (!this.canPollDocument() || this.pollTimer >= 0) { return; }
    this.armPollTimer();
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollStarted = Date.now();
    this.pollDeadline = this.pollStarted + POLL_TIMEOUT_MS;
    // 加载完成时若已隐藏 / 后台 / 宿主非活动：不挂定时器，等恢复信号由 syncPolling 立即补读。
    if (!this.canPollDocument()) { return; }
    this.armPollTimer();
  }

  private async poll(): Promise<void> {
    if (!this.alive || !this.documentReady) { return; }
    if (!this.pollingAllowed()) {
      this.pauseSlotPolling();
      return;
    }
    const surface: string = this.surfaceKey();
    // R60-1：lite 首屏期限兜底（系统冻结定时器时仍由轮询判超时）→ 回退原完整页。
    if (this.liteAttempt === true && this.slotState !== STATE_READY && this.liteDeadline > 0
      && Date.now() > this.liteDeadline) {
      if (this.tryLiteFallback()) { return; }
    }
    // 自动高槽：页面在 PROBE_PROMOTE_MS 内一声不响，就把 1vp 探针提升为真实占位，
    // 强制 ArkWeb 布局后再继续测（探针默认不参与排版的自愈兜底）。
    if (!this.isFixedSlot() && !this.probePromoted && this.contentHeight <= 0
      && this.pollStarted > 0 && Date.now() - this.pollStarted > PROBE_PROMOTE_MS) {
      this.probePromoted = true;
    }
    if (this.slotState !== STATE_READY && Date.now() > this.pollDeadline) {
      this.fail();
      return;
    }
    const now: number = Date.now();
    if (now < this.readDeadline) { return; }
    this.readDeadline = now + POLL_TIMEOUT_MS;
    this.readSerial++;
    const serial: number = this.readSerial;
    const script: string = '(function(){' +
      'var bridge=globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN__;' +
      'if(!bridge||typeof bridge.snapshot!=="function")return "";' +
      'try{return JSON.stringify(bridge.snapshot());}catch(_){return "";}' +
      '})()';
    let raw: string = '';
    const epoch: number = this.documentEpoch;
    try {
      raw = await this.controller.runJavaScript(script);
    } catch (_) {
      return;
    } finally {
      if (serial === this.readSerial) { this.readDeadline = 0; }
    }
    if (serial !== this.readSerial) { return; }
    // JS 回来时目标 / 文档可能已经被换掉或组件已卸载：旧页快照不得写入新面。
    if (!this.alive || !this.documentReady || epoch !== this.documentEpoch
      || surface !== this.surfaceKey() || this.slotState === STATE_FAILED) { return; }
    // 复用解析值，仍按当前目标、固定高度和可见性重新判定。
    const snapshot: DesktopSettingsDomainSnapshot | undefined =
      raw === this.acceptedRaw ? this.acceptedSlot : parseDomainSnapshot(raw);
    if (snapshot === undefined || !snapshot.ready) { return; }
    // slot / target / key 与当前不一致 = 串目标的旧页：丢弃，不写任何状态。
    if (!this.snapshotMatches(snapshot)) { return; }
    // R60-1：lite 页明确报槽未注册 / 未渲染 → 视为 lite profile 缺模块，先回退完整页再判。
    if (this.liteAttempt === true
      && (snapshot.error === 'slot-unregistered' || snapshot.error === 'slot-not-rendered')) {
      if (this.tryLiteFallback()) { return; }
    }
    // lite 快照已就绪：确认 lite 成功并撤掉首屏期限。
    if (this.liteAttempt === true) {
      this.liteAttempt = false;
      this.liteDeadline = 0;
      this.liteTargetUrl = '';
      this.clearLiteTimer();
    }
    const empty: boolean = snapshot.error.length > 0 || snapshot.empty || snapshot.height <= 0;
    if (raw !== this.acceptedRaw) {
      this.acceptedRaw = raw.length <= 4096 ? raw : '';
      this.acceptedSlot = raw.length <= 4096 ? snapshot : undefined;
    }
    const nextHeight: number = empty ? 0 : snapshot.height;
    const signature: string = this.snapshotSignature(snapshot, empty, nextHeight);
    if (signature !== this.acceptedSignature) {
      // 只有归一化快照签名真的变化才写 @State / 触发高度与可见性回执 / 解锁滚动，
      // 避免稳定页每拍重复 setState 驱动 ArkUI 重建与 observer 抖动。
      this.acceptedSignature = signature;
      this.stableRounds = 0;
      if (this.slotState !== STATE_READY) { this.slotState = STATE_READY; }
      if (this.contentHeight !== nextHeight) { this.contentHeight = nextHeight; }
      if (!empty && (snapshot.clipped
        || (this.isFixedSlot() && snapshot.height > this.containerHeight()))) {
        this.unlockPageScroll(surface);
      }
      this.notifyHeight();
      this.notifyVisible();
    } else if (this.stableRounds < POLL_STABLE_ROUNDS) {
      // 同一快照连续复现：累计稳定拍数，达到阈值后由 retunePollCadence 降到低频心跳。
      this.stableRounds++;
    }
    this.retunePollCadence(this.stableRounds >= POLL_STABLE_ROUNDS ? POLL_HEARTBEAT_MS : POLL_INTERVAL_MS);
  }

  /** 归一化快照签名：仅包含真正影响状态 / 布局 / 回执的字段（高度、空态、是否超高裁切）。 */
  private snapshotSignature(snapshot: DesktopSettingsDomainSnapshot, empty: boolean, nextHeight: number): string {
    return (empty ? 'e' : 'c') + '|' + String(nextHeight) + '|' + (snapshot.clipped ? '1' : '0');
  }

  /**
   * 自适应轮询档位切换：
   * · 快拍档（POLL_INTERVAL_MS ≤ 800ms）用于刚加载 / 换面 / 恢复可见 / 激活 / 内容或高度变化；
   * · 连续 POLL_STABLE_ROUNDS 拍签名一致后切到 POLL_HEARTBEAT_MS 低频心跳，保留对页面内
   *   异步字段 / 动态高度的兜底发现能力，最长一个心跳周期即可重新回到快拍档。
   * 仅当定时器仍在运行且目标档位不同才重挂 interval，避免每拍重建定时器。
   */
  private retunePollCadence(targetMs: number): void {
    if (this.pollTimer < 0 || this.pollCadenceMs === targetMs) { return; }
    if (typeof setInterval !== 'function' || typeof clearInterval !== 'function') { return; }
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval((): void => {
      this.poll().catch((): void => {});
    }, targetMs);
    this.pollCadenceMs = targetMs;
  }

  /**
   * 槽内容宿主。必须是 @Builder：组件（Web）只能出现在 build() 或 @Builder 里，
   * 普通方法返回组件属性链会被编译期拒绝（Web cannot be used in this place）。
   * `surface` 由调用点按当次构建的计算值传入，回调据此判定旧页是否已被换掉。
   */
  @Builder
  private pageWeb(surface: string) {
    Web({ src: 'about:blank', controller: this.controller, incognitoMode: !this.shareStorage })
      .key('desktopSettingsDomainWeb-' + this.domainSlot + '-' + this.targetEpoch)
      .width('100%').height(this.webHeight())
      // R24-3：按槽面实际状态（loading/ready/empty/error、interactive、可见/active）同步
      // 焦点 / 使能 / Tab 序 / 无障碍。加载态 1vp 探针、空态、失败态、interactive:false 的
      // header / 导航图标槽与隐藏 / 遮挡槽都不占 Tab 与读屏；真实交互槽就绪非空后恢复可聚焦。
      .focusable(this.webFocusable())
      .enabled(this.webEnabled())
      .tabIndex(this.webTabIndex())
      .accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')
      .darkMode(WebDarkMode.Auto)
      .forceDarkAccess(false)
      .backgroundColor(Color.Transparent)
      .javaScriptAccess(true)
      .domStorageAccess(true)
      .databaseAccess(false)
      .fileAccess(false)
      .geolocationAccess(false)
      .mixedMode(MixedMode.None)
      .multiWindowAccess(false)
      .runJavaScriptOnDocumentStart(this.startScripts())
      .onControllerAttached((): void => {
        if (surface !== this.surfaceKey()) { return; }
        this.controllerAttached = true;
        try {
          this.origin = url.URL.parseURL(this.hostUrl()).origin;
        } catch (_) {
          this.origin = '';
        }
        this.loadSurface();
      })
      .onPageBegin((event: OnPageBeginEvent): void => {
        // 回退复用同一控制器。延迟到达的旧 Lite 事件不能重置、激活或终止完整页面。
        if (this.slotState === STATE_FAILED || event.url === 'about:blank' || event.url === 'about:srcdoc') { return; }
        if (this.liteExhausted && desktopSettingsLiteTarget(event.url, this.origin).length > 0) { return; }
        if (surface !== this.surfaceKey()) { return; }
        this.stopPolling();
        this.documentReady = false;
        this.documentEpoch++;
      })
      .onPageEnd((event: OnPageEndEvent): void => {
        if (this.slotState === STATE_FAILED || event.url === 'about:blank' || event.url === 'about:srcdoc') { return; }
        if (this.liteExhausted && desktopSettingsLiteTarget(event.url, this.origin).length > 0) { return; }
        if (surface !== this.surfaceKey() || !this.alive || !this.acceptDocument(event.url)) { return; }
        this.documentReady = true;
        // 文档就绪时若加载期间选中已变化，补同步一次真实当前选中（只对图标槽，不残留旧值）。
        if (this.domainSlot === 'settings.section.icon' && this.appliedActiveSection !== this.activeSection) {
          this.pushActiveSection(this.activeSection);
        }
        this.startPolling();
      })
      .onErrorReceive((event: OnErrorReceiveEvent): void => {
        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()) {
          if (this.liteExhausted && desktopSettingsLiteTarget(event.request.getRequestUrl(), this.origin).length > 0) { return; }
          if (this.liteAttempt === true && this.tryLiteFallback()) { return; }
          this.fail();
        }
      })
      .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()
          && event.response.getResponseCode() >= 400) {
          if (this.liteExhausted && desktopSettingsLiteTarget(event.request.getRequestUrl(), this.origin).length > 0) { return; }
          if (this.liteAttempt === true && this.tryLiteFallback()) { return; }
          this.fail();
        }
      })
      .onRenderExited((_event: OnRenderExitedEvent): void => {
        if (surface === this.surfaceKey() && this.alive) {
          if (this.liteAttempt === true && this.tryLiteFallback()) { return; }
          this.fail();
        }
      })
      .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
      .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
  }

  build() {
    Column() {
      if (this.webMounted()) {
        this.pageWeb(this.surfaceKey())
      }
      // 零占位前景探针：镜像 dshDesktopVoiceForeground，把前后台变化回传给槽轮询闸门。
      DesktopSettingsDomainForegroundProbe({
        onChanged: (foreground: boolean): void => { this.onHostForegroundChanged(foreground); }
      })
    }
    .width(this.slotWidth > 0 ? this.slotWidth : '100%')
    // 外层高度与 Web 自身高度分开：固定高槽一开始就占满固定高，探针不进父容器排版。
    .height(this.containerHeight())
    .clip(true)
    .hitTestBehavior(this.webHitTest())
    .opacity(this.webOpacity())
    .accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')
    // R23-4：隐藏 / 滚出视口 / 被遮挡导致可见面积归零时停轮询；恢复可见立即补读并恢复轮询。
    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, _ratio: number): void => {
      this.onSlotVisibilityChanged(isVisible);
    })
  }
}

/**
 * 单槽前景探针（R23-4）：镜像 AppStorage `dshDesktopVoiceForeground`（EntryAbility 在
 * 前后台切换时维护），把应用前后台变化回传给所属槽，后台时暂停 800ms 轮询。独立成零占位
 * 小组件，而不是给槽结构体本身加 @StorageProp，避免改变既有沙箱门禁对槽成员的抽取。
 */
@Component
struct DesktopSettingsDomainForegroundProbe {
  @StorageProp('dshDesktopVoiceForeground') @Watch('onForegroundChanged') private foreground: boolean = true;
  onChanged: (foreground: boolean) => void = (_foreground: boolean): void => {};

  aboutToAppear(): void {
    this.onChanged(this.foreground);
  }

  private onForegroundChanged(): void {
    this.onChanged(this.foreground);
  }

  build() {
    Column() {
    }
    .width(0)
    .height(0)
    .hitTestBehavior(HitTestMode.None)
    .accessibilityLevel('no-hide-descendants')
  }
}

/**
 * settings-domain 的**注册表预检**（1vp 透明同源 ArkWeb）。
 *
 * 只读页面真实生效的 `ctx.slots.entriesOfSlot(...)`（由宿主页面
 * `settings-domain-registry` 模式上报），得到每个槽是否有可露出的注册项及 key。
 * 原生据此按槽挂 `DesktopSettingsDomainSlot`：一个槽都没注册时只挂这一块预检页，
 * 不会并行拉起 17 块内容 WebView；槽内容为空时内容块高度收为 0。
 *
 * 安全边界与单槽宿主一致：不注册 JS 代理、主帧只允许同源、文件/数据库/定位/相机
 * 权限全部关闭、`multiWindow` 不建子窗；只读注册表的 id/count/key，不读页面正文、
 * 不读凭据、不读用户数据。
 */
@Component
export struct DesktopSettingsDomainRegistry {
  /** 宿主启动链接（已认证）。空串 = 不挂载。 */
  @Prop @Watch('onLaunchChanged') launchUrl: string = '';
  /** 是否共享主工作台存储（注册表与登录态同源）。 */
  @Prop shareStorage: boolean = true;
  /**
   * 一次性再探测信号（R22-1）：设置面板在插件启停 / 升级（插件清单或分区目录变化）、
   * 分区切换、重新打开或可见性恢复时递增。READY 后预检面按 R20-B 仍已卸载且无定时器；
   * 收到变化只重挂一次 1vp 预检页读一遍注册表，读完照旧停轮询并卸载——不回到
   * idle 常驻 1Hz 轮询。
   */
  @Prop @Watch('onRefreshRequested') refreshToken: number = 0;
  /**
   * 预检面是否仍处于「活动 / 可见」状态：设置面板隐藏或退到后台时置 false，
   * 暂停加载中的一次性探测（停定时器 + 卸载）；恢复可见置 true 时再做一次再探测。
   */
  @Prop @Watch('onActiveChanged') active: boolean = true;
  /** 注册表变化回执（只在内容真的变化时触发）。 */
  onRegistrations: (rows: DesktopSettingsDomainRegistration[]) => void =
    (_rows: DesktopSettingsDomainRegistration[]): void => {};
  /**
   * 预检收口回执（R23-7）：成功确认 (true, rows) 或失败 (false, []) 时通知宿主，
   * 宿主据此维护按需刷新闸门的新鲜度 / 失败重试 / 已确认域缓存。
   */
  onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]) => void =
    (_ok: boolean, _rows: DesktopSettingsDomainRegistration[]): void => {};

  private controller: webview.WebviewController = new webview.WebviewController();
  @State private registryState: string = STATE_LOADING;
  @State private targetEpoch: number = 0;
  private origin: string = '';
  private controllerAttached: boolean = false;
  private documentReady: boolean = false;
  /** 隐藏 / 非活动时是否打断了一次进行中的一次性探测（恢复可见只需续上该探测）。 */
  private probeSuspended: boolean = false;
  /** 加载在途期间又收到 refreshToken：旧快照作废，完成后立即按最新注册表再探一次。 */
  private probeQueued: boolean = false;
  /** 文档代数：换面 / 新文档开始 / 卸载都递增，防止旧文档的异步轮询回写。 */
  private documentEpoch: number = 0;
  private alive: boolean = true;
  private revision: number = 0;
  private pollTimer: number = -1;
  private loadTimer: number = -1;
  private pollDeadline: number = 0;
  // 单个文档只接收最新有效请求。超时后允许下一拍接管，旧回调不能解锁新请求。
  private readSerial: number = 0;
  private readDeadline: number = 0;
  private acceptedRaw: string = '';
  private lastJson: string = '';
  /**
   * 最近一次成功确认的注册表行（只存引用，不复制）。一次性再探测失败时保留它并回到
   * READY，避免一次加载失败把已经上屏的设置槽清空；启动首轮失败（未确认过）仍按原语义
   * 落 FAILED 并上报空表。
   */
  private confirmedRows: DesktopSettingsDomainRegistration[] | undefined = undefined;

  aboutToAppear(): void {
    this.alive = true;
    this.controller = new webview.WebviewController();
    this.controllerAttached = false;
    this.documentReady = false;
    this.documentEpoch = 0;
    this.origin = '';
    this.registryState = STATE_LOADING;
    this.lastJson = '';
    this.confirmedRows = undefined;
    this.probeSuspended = false;
    this.probeQueued = false;
  }

  private onLaunchChanged(): void {
    this.revision++;
    this.targetEpoch++;
    this.controller = new webview.WebviewController();
    this.stopPolling();
    this.documentReady = false;
    this.documentEpoch++;
    this.controllerAttached = false;
    this.probeSuspended = false;
    this.probeQueued = false;
    this.registryState = this.hostUrl().length > 0 ? STATE_LOADING : STATE_FAILED;
    this.lastJson = '';
    this.confirmedRows = undefined;
    const empty: DesktopSettingsDomainRegistration[] = [];
    this.report(empty);
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.revision++;
    this.documentReady = false;
    this.documentEpoch++;
    this.stopPolling();
    this.confirmedRows = undefined;
    this.probeSuspended = false;
    this.probeQueued = false;
    this.registryState = STATE_FAILED;
  }

  private hostUrl(): string {
    return this.launchUrl.trim();
  }

  /** 预检面的身份只有启动链接；URL 变化后旧页回调不再改状态。 */
  private surfaceKey(): string {
    return this.targetEpoch + '|' + this.hostUrl();
  }

  /**
   * 预检面只在加载期挂载：注册表 READY 或失败后卸载 ArkWeb，避免设置面板挂载期间
   * 保留一条不再需要的隐藏 WebView。启动链接变化（onLaunchChanged）会重新进入加载态再挂。
   */
  private webMounted(): boolean {
    return this.hostUrl().length > 0 && this.registryState === STATE_LOADING;
  }

  private startScripts(): Array<ScriptItem> {
    const mode: string = JSON.stringify('settings-domain-registry');
    const source: string = [
      '(function(){',
      'try{',
      'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';',
      '}catch(_){ }',
      '})();'
    ].join('');
    return [{ script: source, scriptRules: ['*'] }];
  }

  private loadSurface(): void {
    if (!this.alive || !this.controllerAttached || this.hostUrl().length === 0) { return; }
    this.clearLoadTimer();
    const revision: number = this.revision;
    const surface: string = this.surfaceKey();
    this.loadTimer = setTimeout((): void => {
      this.loadTimer = -1;
      if (!this.alive || !this.controllerAttached || revision !== this.revision
        || surface !== this.surfaceKey()) { return; }
      try {
        this.controller.loadUrl(this.hostUrl());
      } catch (_) {
        this.fail();
      }
    }, 0);
  }

  private acceptDocument(href: string): boolean {
    if (href === 'about:blank' || href === 'about:srcdoc') { return true; }
    if (this.origin.length === 0) { return false; }
    try {
      return url.URL.parseURL(href).origin === this.origin;
    } catch (_) {
      return false;
    }
  }

  private intercept(event: OnLoadInterceptEvent): boolean {
    const href: string = event.data.getRequestUrl();
    if (href === 'about:blank' || href === 'about:srcdoc' || !event.data.isMainFrame()) { return false; }
    return !this.acceptDocument(href);
  }

  private clearLoadTimer(): void {
    if (this.loadTimer >= 0) {
      clearTimeout(this.loadTimer);
      this.loadTimer = -1;
    }
  }

  /** 只停 1Hz 轮询定时器，保留本次文档的 acceptedRaw 去重状态。 */
  private stopPollTimer(): void {
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
  }

  private stopPolling(): void {
    this.readSerial++;
    this.readDeadline = 0;
    this.acceptedRaw = '';
    this.stopPollTimer();
    this.clearLoadTimer();
  }

  private report(rows: DesktopSettingsDomainRegistration[]): void {
    const text: string = JSON.stringify(rows);
    if (text === this.lastJson) { return; }
    this.lastJson = text;
    this.onRegistrations(rows);
  }

  /** 刷新信号（插件启停 / 升级 / 分区切换 / 重新激活）：只触发一次一次性再探测。 */
  private onRefreshRequested(): void {
    this.refreshProbe();
  }

  /**
   * 可见性变化：隐藏时暂停加载中的探测；恢复可见时**只续上被隐藏打断的那次探测**，
   * 不再无条件重载整页宿主页（R23-7）。未被打断的 READY/FAILED 状态由 SettingsPane
   * 按内容签名 / 失败重试 / 保鲜期闸门经 refreshToken 驱动，避免每次可见性恢复都换页。
   */
  private onActiveChanged(): void {
    if (!this.active) {
      this.suspendProbe();
      return;
    }
    if (this.probeSuspended) {
      this.refreshProbe();
    }
  }

  /**
   * 触发一次一次性再探测：换控制器 / 递增代数 / 回到 LOADING，让 build() 重新挂上 1vp
   * 预检 WebView 读一次注册表；READY 后由 poll() 照旧 stopPollTimer() +
   * controllerAttached = false 卸载。加载进行中收到变化直接忽略（已在读最新注册表），
   * 隐藏 / 非活动期间不创建任何定时器。保留 lastJson 去重：注册表未变时不重复上报。
   */
  private refreshProbe(): void {
    if (!this.alive || this.hostUrl().length === 0) { return; }
    if (this.registryState === STATE_LOADING) {
      // 在途探测读到的是旧注册表：排队作废旧快照，完成后立即再探一次，不丢更新。
      this.probeQueued = true;
    }
    if (this.registryState === STATE_LOADING) { return; }
    this.probeSuspended = false;
    this.revision++;
    this.targetEpoch++;
    this.controller = new webview.WebviewController();
    this.stopPolling();
    this.documentReady = false;
    this.documentEpoch++;
    this.controllerAttached = false;
    this.registryState = STATE_LOADING;
  }

  /** 隐藏 / 非活动：只在加载中撤掉预检面与 1Hz 定时器，已确认的注册表保持不变。 */
  private suspendProbe(): void {
    if (this.registryState !== STATE_LOADING) { return; }
    this.revision++;
    this.stopPolling();
    this.probeSuspended = true;
    this.probeQueued = false;
    this.documentReady = false;
    this.documentEpoch++;
    this.controllerAttached = false;
    this.registryState = this.confirmedRows !== undefined ? STATE_READY : STATE_FAILED;
  }

  private fail(): void {
    // READY 后预检面已卸载：迟到的卸载/渲染事件不得清空已确认的注册表。
    if (!this.alive || this.registryState === STATE_READY) { return; }
    this.stopPolling();
    if (this.probeQueued) {
      // 在途期间有更新请求：这次失败按旧内容作废，立即按最新注册表再探一次。
      this.probeQueued = false;
      this.registryState = this.confirmedRows !== undefined ? STATE_READY : STATE_FAILED;
      this.refreshProbe();
      return;
    }
    this.onProbeSettled(false, []);
    if (this.confirmedRows !== undefined) {
      // 一次性再探测失败：保留上次已确认的注册表并回到 READY（预检面卸载），
      // 等下一次刷新信号再试，不能把已上屏的设置槽清空。
      this.registryState = STATE_READY;
      this.controllerAttached = false;
      return;
    }
    this.registryState = STATE_FAILED;
    const empty: DesktopSettingsDomainRegistration[] = [];
    this.report(empty);
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollDeadline = Date.now() + REGISTRY_POLL_TIMEOUT_MS;
    this.pollTimer = setInterval((): void => {
      this.poll().catch((): void => {});
    }, REGISTRY_POLL_INTERVAL_MS);
    this.poll().catch((): void => {});
  }

  private async poll(): Promise<void> {
    if (!this.alive || !this.documentReady) { return; }
    const surface: string = this.surfaceKey();
    if (this.registryState !== STATE_READY && Date.now() > this.pollDeadline) {
      this.fail();
      return;
    }
    const now: number = Date.now();
    if (now < this.readDeadline) { return; }
    this.readDeadline = now + REGISTRY_POLL_TIMEOUT_MS;
    this.readSerial++;
    const serial: number = this.readSerial;
    const script: string = '(function(){' +
      'var bridge=globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN_REGISTRY__;' +
      'if(!bridge||typeof bridge.snapshot!=="function")return "";' +
      'try{return JSON.stringify(bridge.snapshot());}catch(_){return "";}' +
      '})()';
    let raw: string = '';
    const epoch: number = this.documentEpoch;
    try {
      raw = await this.controller.runJavaScript(script);
    } catch (_) {
      return;
    } finally {
      if (serial === this.readSerial) { this.readDeadline = 0; }
    }
    if (serial !== this.readSerial) { return; }
    if (!this.alive || !this.documentReady || epoch !== this.documentEpoch
      || surface !== this.surfaceKey() || this.registryState === STATE_FAILED) { return; }
    // 只复用前一次成功上报的注册表。变化仍经白名单校验和规范化去重。
    if (this.registryState === STATE_READY && raw === this.acceptedRaw) {
      this.stopPollTimer();
      return;
    }
    const snapshot: DesktopSettingsDomainRegistrySnapshot | undefined = parseDomainRegistrySnapshot(raw);
    if (snapshot === undefined || !snapshot.ready) { return; }
    if (snapshot.error.length > 0) {
      this.fail();
      return;
    }
    if (this.registryState !== STATE_READY) { this.registryState = STATE_READY; }
    if (this.probeQueued) {
      // 在途期间又收到 refreshToken：丢弃这份旧快照，立即按最新注册表再探一次，
      // 不把旧结果误标成新签名；新探测完成后照常 onProbeSettled + 停轮询 + 卸载。
      this.probeQueued = false;
      this.stopPollTimer();
      this.refreshProbe();
      return;
    }
    this.acceptedRaw = raw.length <= 262144 ? raw : '';
    this.confirmedRows = snapshot.slots;
    this.onProbeSettled(true, snapshot.slots);
    this.report(snapshot.slots);
    // 注册表已 READY（预检完成）：停止 1Hz 轮询并卸载预检 WebView，避免面板常开时持续唤醒。
    this.stopPollTimer();
    this.controllerAttached = false;
  }

  /** 注册表预检宿主；同单槽宿主，组件只能写在 @Builder 里。 */
  @Builder
  private pageWeb(surface: string) {
    Web({ src: 'about:blank', controller: this.controller, incognitoMode: !this.shareStorage })
      .key('desktopSettingsDomainRegistry-' + this.targetEpoch)
      .width('100%').height('100%')
      .backgroundColor(Color.Transparent)
      .javaScriptAccess(true)
      .domStorageAccess(true)
      .databaseAccess(false)
      .fileAccess(false)
      .geolocationAccess(false)
      .mixedMode(MixedMode.None)
      .multiWindowAccess(false)
      .runJavaScriptOnDocumentStart(this.startScripts())
      .onControllerAttached((): void => {
        if (surface !== this.surfaceKey()) { return; }
        this.controllerAttached = true;
        try {
          this.origin = url.URL.parseURL(this.hostUrl()).origin;
        } catch (_) {
          this.origin = '';
        }
        this.loadSurface();
      })
      .onPageBegin((_event: OnPageBeginEvent): void => {
        if (surface !== this.surfaceKey()) { return; }
        this.stopPolling();
        this.documentReady = false;
        this.documentEpoch++;
      })
      .onPageEnd((event: OnPageEndEvent): void => {
        if (surface !== this.surfaceKey() || !this.alive || !this.acceptDocument(event.url)
          || this.registryState !== STATE_LOADING) { return; }
        this.documentReady = true;
        this.startPolling();
      })
      .onErrorReceive((event: OnErrorReceiveEvent): void => {
        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()) { this.fail(); }
      })
      .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
        if (surface === this.surfaceKey() && this.alive && event.request.isMainFrame()
          && event.response.getResponseCode() >= 400) {
          this.fail();
        }
      })
      .onRenderExited((_event: OnRenderExitedEvent): void => {
        if (surface === this.surfaceKey() && this.alive) { this.fail(); }
      })
      .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
      .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
      // 1vp 隐藏预检面：不参与焦点/Tab 停靠，也不暴露给读屏（命中测试由外层关闭）。
      .focusable(false)
      .accessibilityLevel('no-hide-descendants')
  }

  build() {
    Column() {
      if (this.webMounted()) {
        this.pageWeb(this.surfaceKey())
      }
    }
    .width(1)
    .height(1)
    .opacity(0)
    .hitTestBehavior(HitTestMode.None)
    .focusable(false)
    .accessibilityLevel('no-hide-descendants')
  }
}
