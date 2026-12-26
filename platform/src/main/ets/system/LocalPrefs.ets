/**
 * 本机偏好（客户端自己的设置，**没有** Host 侧对应项）。
 *
 * ───────────────────────── 为什么它必须存在 ─────────────────────────
 *   D1 §7.6.5 把「主题：跟随系统深浅色 + 品牌色」列为 **P0** 验收点
 *   （判据：系统切换主题 1 秒内生效），D3 §8 的表格又写着
 *   「主题模式 | 跟随系统 / 浅色 / 深色（**设置可覆盖**）」——
 *   也就是**必须有一个端侧设置能覆盖系统主题**，而 Host 设置里没有这一项
 *   （它不属于 dsh 的配置面）。所以它只能落在本机偏好里。
 *
 * ───────────────────────── 与 Host 设置的边界（重要） ─────────────────────────
 *   本文件**只**存端侧自己的偏好。Host 设置（模型、沙箱、主题里的 Host 侧部分…）
 *   一律走 `settings/describe` + `settings/mutate`，绝不落到这里——
 *   两处都存同一件事必然不一致，而"改了一个地方另一个地方没变"是最难查的一类问题。
 *   界面上靠 `SettingOrigin.LOCAL` 与 Host 项区分（见 `appstate/model/Settings.ets`）。
 *
 * 存储：`preferences`（键值），与 `WindowMemory` 同一个库、不同键前缀。
 * 不用加密存储：主题模式不是凭据，加密只会让它读不出来时更难排查。
 */

import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { ConfigurationConstant } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/prefs';
const STORE: string = 'dsh_local_prefs';
const KEY_THEME: string = 'themeMode';
/**
 * 详情栏宽度的偏好键（P3：把用户拖出来的宽度记住）。
 *
 * 【为什么是"全局一份"而不是按形态各记一份】四形态的**可用空间**差别很大，但让步链
 * （`concedeDetail`）已经会在放不下时收窄/关闭详情栏；按形态分记会让"用户在桌面上拖宽了、
 * 换到平板发现没记住"这种体验更常见。先记一份、由模型按当前窗口夹住，是最少惊讶的做法。
 */
const KEY_DETAIL_WIDTH: string = 'detailWidth';

/**
 * 侧栏展开 / 收起的偏好键（P2-17：把用户收没收起记住）。
 *
 * 【为什么存字符串而不是布尔】本仓的偏好读取习惯是"没有记录 ⇒ 用默认"
 * （`has()` 判存在 + `get(键, 默认)`）。存布尔时"没记过"与"记过 false"读出来都是 `false`，
 * 就分不清"用户收起过"与"从没设置过"—— 而这两者的**默认**是相反的（默认展开）。
 * 故存 `'true'` / `'false'` 字符串，缺失即 `undefined` ⇒ 由 `Index` 决定用什么默认值。
 * （`loadThemeMode` 用字符串枚举、`loadDetailWidth` 用 `has()`，走的都是同一条"三态"思路。）
 */
const KEY_SIDEBAR_EXPANDED: string = 'sidebarExpanded';

/**
 * 移动端界面风格（2026-12-19）：
 *   · harmony = 鸿蒙原生移动界面（ArkUI）
 *   · dsh     = 官方 DSH Web 界面（现有 ArkWeb 壳）
 *
 * 每台设备独立保存，不随云同步跨设备覆盖；与深浅色主题正交。
 */
const PREF_KEY_UI_STYLE: string = 'uiStyle';
/** 界面风格默认策略版本：2 = 新装与升级统一默认官方 DSH 原生界面（旧版自动落盘的鸿蒙原生一次性归一） */
const PREF_KEY_UI_STYLE_POLICY: string = 'uiStylePolicyVersion';
const PREF_KEY_ACTIVE_HOST: string = 'activeHost';
/** 启动缓存：默认模型 / 默认工作空间 / 默认权限（JSON，见 MobileDefaultsCache） */
const PREF_KEY_MOBILE_DEFAULTS_CACHE: string = 'mobileDefaultsCache';
/** 语音伴随悬浮条播报音色：female / male / online（2026-12-22） */
const PREF_KEY_COMPANION_VOICE: string = 'companionVoice';
/** 语音伴随悬浮条背景透明度百分比（35-100，2026-12-22） */
const PREF_KEY_COMPANION_OPACITY: string = 'companionOpacity';
/** 语音伴随悬浮条是否播报助手回复（on/off，2026-12-22） */
const PREF_KEY_COMPANION_SPEAK: string = 'companionSpeakReplies';
/** 语音伴随实验性全双工（on/off，2026-12-26，默认关） */
const PREF_KEY_COMPANION_FULL_DUPLEX: string = 'companionFullDuplex';
/** 实时视觉每分钟 Token 限额开关（on/off，2026-12-26） */
const PREF_KEY_LIVE_BUDGET_ENABLED: string = 'liveVisionMinuteLimitEnabled';
/** 实时视觉每分钟 Token 限额（正整数，2026-12-26） */
const PREF_KEY_LIVE_BUDGET_MINUTE: string = 'liveVisionMinuteLimit';

/** 界面风格取值（与 AppStorage 键 `dshMobileUiStyle` 共用同一组字面量） */
export enum UiStyle {
  HARMONY = 'harmony',
  DSH = 'dsh'
}

/** AppStorage 中当前界面风格的键（能力层 / WebApp / 原生移动壳共用） */
export const KEY_UI_STYLE: string = 'dshMobileUiStyle';
/** 手机端界面风格默认策略版本（见 EntryAbility.bootstrapUiStyleSync） */
export const UI_STYLE_POLICY_VERSION: string = '2';
/** 升级用户首次启动的一次性提示开关（读完即清） */
export const KEY_UI_STYLE_NOTICE: string = 'dshMobileUiStyleNotice';
/** 当前选中的远端主机 id（空串或未设置 = 本机）；原生壳与 Web 壳共享 */
export const KEY_ACTIVE_HOST_ID: string = 'dshmActiveHostId';
/** 本机 Host 沙箱工作区路径（EntryAbility 从 host-ready.json 发布，原生壳建会话默认使用） */
export const KEY_LOCAL_HOST_WORKSPACE: string = 'dshmLocalHostWorkspace';
export const KEY_ACTIVE_HOST_NAME: string = 'dshmActiveHostName';

export interface ActiveHostChoice {
  id: string;
  name: string;
}

/** 缓存的权限预设选项（与 Host 权限目录投影同形） */
export interface CachedPermissionOption {
  value: string;
  name: string;
  description: string;
}

/**
 * 移动端启动缓存：把最近一次与 Host 对齐的默认模型 / 默认工作空间 / 默认权限
 * 存在本机，App 启动首帧即可展示；Host 加载完成后由调用方重新核对并回写。
 */
export interface MobileDefaultsCache {
  modelProvider: string;
  modelId: string;
  modelName: string;
  modelEffort: string;
  workspacePath: string;
  workspaceId: string;
  workspaceName: string;
  permissionPreset: string;
  permissionLabel: string;
  /** 最近一次从 Host 读取的权限预设目录；旧缓存缺字段时按空数组处理 */
  permissionOptions?: CachedPermissionOption[];
  permissionDefaultOptions?: CachedPermissionOption[];
}

function parseCachedPermissionOptions(raw: CachedPermissionOption[] | undefined): CachedPermissionOption[] {
  const list: CachedPermissionOption[] = [];
  if (raw === undefined || raw === null || !Array.isArray(raw)) {
    return list;
  }
  for (let i: number = 0; i < raw.length; i++) {
    const item: CachedPermissionOption | undefined = raw[i];
    if (item === undefined || item === null || typeof item.value !== 'string' || item.value.length === 0) {
      continue;
    }
    list.push({
      value: item.value,
      name: typeof item.name === 'string' ? item.name : '',
      description: typeof item.description === 'string' ? item.description : ''
    });
  }
  return list;
}

/** 把任意输入收窄为界面风格；未知值回退到 fallback（默认官方 DSH 界面） */
export function uiStyleOf(raw: string, fallback: UiStyle = UiStyle.DSH): UiStyle {
  if (raw === UiStyle.HARMONY) {
    return UiStyle.HARMONY;
  }
  if (raw === UiStyle.DSH) {
    return UiStyle.DSH;
  }
  return fallback;
}

/** 主题模式（D3 §8 的三个取值） */
export enum ThemeMode {
  /** 跟随系统（默认） */
  SYSTEM = 'system',
  LIGHT = 'light',
  DARK = 'dark'
}

/**
 * 主题模式经 AppStorage 在各窗口/页面之间共享的键。
 *
 * 【为什么这个键由本模块导出】它跨"能力层 ↔ 页面"这条边界（两层都要读写同一份值）。
 * 两边各写一个字面量迟早会写歪一个字符，而症状是"设置里改了、主题没变"或反之——
 * 没有任何报错。集中在唯一的事实落点，两边都 import 它。
 */
export const KEY_THEME_MODE: string = 'dshThemeMode';
/** 原生移动界面当前实际明暗（跟随主题模式/系统解析后的布尔值） */
export const KEY_NATIVE_DARK: string = 'dshmNativeDark';
/** 回前台递增信号（原生壳据此刷新当前会话历史与运行态，补齐后台期间事件） */
export const KEY_APP_FOREGROUND: string = 'dshForegroundTick';
/** 应用是否处于前台（布尔；后台时原生壳暂停 UI 快照刷新与任务页轮询） */
export const KEY_APP_FOREGROUND_ACTIVE: string = 'dshForegroundActive';
/** 是否正在等待系统浏览器完成 DeepSeek 授权回调（后台期间据此临时保活 Host）。 */
export const KEY_ACCOUNT_BROWSER_LOGIN: string = 'dshAccountBrowserLogin';

/**
 * 把主题模式**真正应用到系统**（D1 §7.6.5 判据：1 秒内生效）。
 *
 * @returns 是否成功。失败**不是致命错误**（某些设备/窗口模式可能拒绝），
 *   但调用方必须如实提示"本次没生效"，而不是假装成功。
 */
export function applyThemeMode(context: common.UIAbilityContext, mode: ThemeMode): boolean {
  try {
    context.getApplicationContext().setColorMode(colorModeOf(mode));
    return true;
  } catch (err) {
    const e = err as BusinessError;
    hilog.warn(DOMAIN, TAG, 'setColorMode failed: %{public}s', e.message);
    return false;
  }
}

/** 把字符串收窄成 `ThemeMode`；未知取值一律回到 `SYSTEM`。 */
export function themeModeOf(raw: string): ThemeMode {
  if (raw === ThemeMode.LIGHT) {
    return ThemeMode.LIGHT;
  }
  if (raw === ThemeMode.DARK) {
    return ThemeMode.DARK;
  }
  // 未知值回到"跟随系统"而不是抛错：偏好存的是**用户可见的行为**，
  // 一个坏值不该让应用起不来或停在某个随机主题上。
  return ThemeMode.SYSTEM;
}

/**
 * 主题模式 → ArkUI 的 `ColorMode`。
 *
 * 【为什么单独成函数并被单测覆盖】这是"偏好值"与"系统调用"之间唯一的映射点。
 * 映射写反（LIGHT↔DARK）不会报错，只会让用户觉得"这个开关是坏的"。
 */
export function colorModeOf(mode: ThemeMode): ConfigurationConstant.ColorMode {
  if (mode === ThemeMode.LIGHT) {
    return ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT;
  }
  if (mode === ThemeMode.DARK) {
    return ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
  }
  return ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET;
}

export class LocalPrefs {
  private store?: preferences.Preferences;

  async attach(context: common.UIAbilityContext): Promise<void> {
    try {
      this.store = await preferences.getPreferences(context, STORE);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'open preferences failed: %{public}s', e.message);
      this.store = undefined;
    }
  }

  /** 读取主题模式（无记录或读取失败时返回 `SYSTEM`）。 */
  async loadThemeMode(): Promise<ThemeMode> {
    if (this.store === undefined) {
      return ThemeMode.SYSTEM;
    }
    try {
      const raw: string = await this.store.get(KEY_THEME, ThemeMode.SYSTEM as string) as string;
      return themeModeOf(raw);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadThemeMode failed: %{public}s', e.message);
      return ThemeMode.SYSTEM;
    }
  }

  /**
   * 读取记住的详情栏宽度（**没有记录时返回 `undefined`**）。
   *
   * 【为什么这里不做范围校验】`platform` 在 `appstate` 之下，**不许**导入 `Sz` 等模型常量
   * （这条边界是由编译器守住的，已在 `InputDevices` 上实测过）。而且"多宽算合法"是**决策**，
   * 该和布局规则放在一起、被本机测试覆盖 ⇒ 收窄由 `LayoutController.detailWidthOf()` 做。
   * 这里只回答"偏好里有没有一个数字"。
   */
  async loadDetailWidth(): Promise<number | undefined> {
    if (this.store === undefined) {
      return undefined;
    }
    try {
      const present: boolean = await this.store.has(KEY_DETAIL_WIDTH);
      if (!present) {
        return undefined;
      }
      const raw: preferences.ValueType = await this.store.get(KEY_DETAIL_WIDTH, 0 as number);
      return typeof raw === 'number' ? raw : undefined;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadDetailWidth failed: %{public}s', e.message);
      return undefined;
    }
  }

  /**
   * 读取记住的侧栏展开状态（**没有记录时返回 `undefined`**）。
   *
   * 【为什么不在这里定默认值】"没记过时该展开还是收起"是**产品语义**（本仓：展开），
   * 属 `appstate` 那一层的判断；`platform` 只回答"偏好里有没有一个值"
   * （与 `loadDetailWidth` 的分工一致）。
   */
  async loadSidebarExpanded(): Promise<boolean | undefined> {
    if (this.store === undefined) {
      return undefined;
    }
    try {
      const present: boolean = await this.store.has(KEY_SIDEBAR_EXPANDED);
      if (!present) {
        return undefined;
      }
      const raw: preferences.ValueType = await this.store.get(KEY_SIDEBAR_EXPANDED, '');
      const text: string = typeof raw === 'string' ? raw : `${raw}`;
      return text === 'true';
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadSidebarExpanded failed: %{public}s', e.message);
      return undefined;
    }
  }

  /**
   * 记住侧栏展开状态。
   *
   * @returns 是否真的落盘了。落盘失败**不值得打扰用户**（与详情栏宽度同类：
   *   下次启动回到默认展开），故调用方只记诊断、不弹提示。
   */
  async saveSidebarExpanded(expanded: boolean): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(KEY_SIDEBAR_EXPANDED, expanded ? 'true' : 'false');
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveSidebarExpanded failed: %{public}s', e.message);
      return false;
    }
  }

  /**
   * 记住详情栏宽度。
   *
   * @returns 是否真的落盘了。宽度记忆是"下次开同一形态窗口时栏还是这么宽"的兑现，
   *   落盘失败时**不值得打扰用户**（与主题不同：主题失效用户立刻看得见），
   *   故调用方只把它记进诊断，不弹提示。
   */
  async saveDetailWidth(vp: number): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(KEY_DETAIL_WIDTH, vp);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveDetailWidth failed: %{public}s', e.message);
      return false;
    }
  }

  /**
   * 保存主题模式。
   *
   * @returns 是否真的落盘了。**调用方不能忽略它**：主题是"用户按了就该立刻看到效果"的设置，
   *   落盘失败时界面必须如实说明（下次启动会回到旧值），而不是假装已保存。
   */
  async saveThemeMode(mode: ThemeMode): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(KEY_THEME, mode as string);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveThemeMode failed: %{public}s', e.message);
      return false;
    }
  }

  /**
   * 同步读取界面风格（启动建窗前调用）。
   *
   * 界面风格决定是否创建 ArkWeb：AsyncStorage/Preferences 异步读期间页面会先按
   * `dsh` 默认值挂载主 WebView，导致鸿蒙原生界面下也孵化 ArkWeb render 进程
   * （系统里出现第二个 DSHM 进程）。在 `loadContent` 前同步把真实风格写进
   * AppStorage，首帧就能按正确风格渲染，原生模式全程不创建 Web 组件。
   */
  loadUiStyleSync(context: common.UIAbilityContext): UiStyle | undefined {
    try {
      const store: preferences.Preferences = preferences.getPreferencesSync(context, { name: STORE });
      if (!store.hasSync(PREF_KEY_UI_STYLE)) {
        return undefined;
      }
      const raw: preferences.ValueType = store.getSync(PREF_KEY_UI_STYLE, UiStyle.DSH as string);
      return uiStyleOf(typeof raw === 'string' ? raw as string : `${raw}`, UiStyle.DSH);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadUiStyleSync failed: %{public}s', e.message);
      return undefined;
    }
  }

  /** 同步写入界面风格（仅启动期默认策略落盘用，避免异步链二次弹出升级提示） */
  saveUiStyleSync(context: common.UIAbilityContext, style: UiStyle): boolean {
    try {
      const store: preferences.Preferences = preferences.getPreferencesSync(context, { name: STORE });
      store.putSync(PREF_KEY_UI_STYLE, style as string);
      store.flushSync();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveUiStyleSync failed: %{public}s', e.message);
      return false;
    }
  }

  /** 同步读取界面风格默认策略版本；旧版本无记录返回空串。 */
  loadUiStylePolicyVersionSync(context: common.UIAbilityContext): string {
    try {
      const store: preferences.Preferences = preferences.getPreferencesSync(context, { name: STORE });
      const raw: preferences.ValueType = store.getSync(PREF_KEY_UI_STYLE_POLICY, '');
      return typeof raw === 'string' ? raw as string : `${raw}`;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadUiStylePolicyVersionSync failed: %{public}s', e.message);
      return '';
    }
  }

  /** 同步写入界面风格默认策略版本（一次性迁移落盘，之后保留用户手动选择）。 */
  saveUiStylePolicyVersionSync(context: common.UIAbilityContext, version: string): boolean {
    try {
      const store: preferences.Preferences = preferences.getPreferencesSync(context, { name: STORE });
      store.putSync(PREF_KEY_UI_STYLE_POLICY, version);
      store.flushSync();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveUiStylePolicyVersionSync failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取界面风格；**没有记录时返回 `undefined`**（由启动策略决定新装/升级默认值） */
  async loadUiStyle(): Promise<UiStyle | undefined> {
    if (this.store === undefined) {
      return undefined;
    }
    try {
      const present: boolean = await this.store.has(PREF_KEY_UI_STYLE);
      if (!present) {
        return undefined;
      }
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_UI_STYLE, UiStyle.DSH as string);
      return uiStyleOf(typeof raw === 'string' ? raw as string : `${raw}`, UiStyle.DSH);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadUiStyle failed: %{public}s', e.message);
      return undefined;
    }
  }

  async saveUiStyle(style: UiStyle): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_UI_STYLE, style as string);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveUiStyle failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取上次激活的主机（没有记录或读取失败返回 undefined） */
  async loadActiveHost(): Promise<ActiveHostChoice | undefined> {
    if (this.store === undefined) {
      return undefined;
    }
    try {
      const raw: string = await this.store.get(PREF_KEY_ACTIVE_HOST, '') as string;
      if (raw.length === 0) {
        return undefined;
      }
      const parsed: ActiveHostChoice = JSON.parse(raw) as ActiveHostChoice;
      if (parsed === null || parsed === undefined || typeof parsed.id !== 'string') {
        return undefined;
      }
      return { id: parsed.id, name: typeof parsed.name === 'string' ? parsed.name : '' };
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadActiveHost failed: %{public}s', e.message);
      return undefined;
    }
  }

  async saveActiveHost(id: string, name: string): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      const value: ActiveHostChoice = { id: id, name: name };
      await this.store.put(PREF_KEY_ACTIVE_HOST, JSON.stringify(value));
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveActiveHost failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取移动端启动缓存；无记录或解析失败返回 undefined。 */
  async loadMobileDefaultsCache(): Promise<MobileDefaultsCache | undefined> {
    if (this.store === undefined) {
      return undefined;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_MOBILE_DEFAULTS_CACHE, '');
      const text: string = typeof raw === 'string' ? raw : '';
      if (text.length === 0) {
        return undefined;
      }
      const parsed = JSON.parse(text) as MobileDefaultsCache;
      if (parsed === null || parsed === undefined) {
        return undefined;
      }
      return {
        modelProvider: typeof parsed.modelProvider === 'string' ? parsed.modelProvider : '',
        modelId: typeof parsed.modelId === 'string' ? parsed.modelId : '',
        modelName: typeof parsed.modelName === 'string' ? parsed.modelName : '',
        modelEffort: typeof parsed.modelEffort === 'string' ? parsed.modelEffort : '',
        workspacePath: typeof parsed.workspacePath === 'string' ? parsed.workspacePath : '',
        workspaceId: typeof parsed.workspaceId === 'string' ? parsed.workspaceId : '',
        workspaceName: typeof parsed.workspaceName === 'string' ? parsed.workspaceName : '',
        permissionPreset: typeof parsed.permissionPreset === 'string' ? parsed.permissionPreset : '',
        permissionLabel: typeof parsed.permissionLabel === 'string' ? parsed.permissionLabel : '',
        permissionOptions: parseCachedPermissionOptions(parsed.permissionOptions),
        permissionDefaultOptions: parseCachedPermissionOptions(parsed.permissionDefaultOptions)
      };
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadMobileDefaultsCache failed: %{public}s', e.message);
      return undefined;
    }
  }

  /** 写入移动端启动缓存（最佳努力；失败只记诊断日志）。 */
  async saveMobileDefaultsCache(cache: MobileDefaultsCache): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_MOBILE_DEFAULTS_CACHE, JSON.stringify(cache));
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveMobileDefaultsCache failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取伴随播报音色；没有记录或失败返回空串（调用方按默认女声处理）。 */
  async loadCompanionVoice(): Promise<string> {
    if (this.store === undefined) {
      return '';
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_COMPANION_VOICE, '');
      return typeof raw === 'string' ? raw : `${raw}`;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadCompanionVoice failed: %{public}s', e.message);
      return '';
    }
  }

  async saveCompanionVoice(voice: string): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_COMPANION_VOICE, voice);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveCompanionVoice failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取伴随悬浮条背景透明度（35-100）；缺失/失败返回 100。 */
  async loadCompanionOpacity(): Promise<number> {
    if (this.store === undefined) {
      return 100;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_COMPANION_OPACITY, 100);
      const value: number = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(value)) {
        return 100;
      }
      return Math.min(100, Math.max(35, Math.round(value)));
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadCompanionOpacity failed: %{public}s', e.message);
      return 100;
    }
  }

  async saveCompanionOpacity(percent: number): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      const value: number = Math.min(100, Math.max(35, Math.round(percent)));
      await this.store.put(PREF_KEY_COMPANION_OPACITY, value);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveCompanionOpacity failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取伴随回复播报开关；缺失/失败默认开启。 */
  async loadCompanionSpeak(): Promise<boolean> {
    if (this.store === undefined) {
      return true;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_COMPANION_SPEAK, 'on');
      const text: string = typeof raw === 'string' ? raw : `${raw}`;
      return text !== 'off' && text !== 'false';
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadCompanionSpeak failed: %{public}s', e.message);
      return true;
    }
  }

  async saveCompanionSpeak(enabled: boolean): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_COMPANION_SPEAK, enabled ? 'on' : 'off');
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveCompanionSpeak failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取伴随全双工开关；缺失/失败默认关闭（实验能力需显式开启）。 */
  async loadCompanionFullDuplex(): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_COMPANION_FULL_DUPLEX, 'off');
      const text: string = typeof raw === 'string' ? raw : `${raw}`;
      return text === 'on' || text === 'true';
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadCompanionFullDuplex failed: %{public}s', e.message);
      return false;
    }
  }

  async saveCompanionFullDuplex(enabled: boolean): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_COMPANION_FULL_DUPLEX, enabled ? 'on' : 'off');
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveCompanionFullDuplex failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取实时视觉每分钟 Token 限额开关；缺失/失败默认开启。 */
  async loadLiveBudgetEnabled(): Promise<boolean> {
    if (this.store === undefined) {
      return true;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_LIVE_BUDGET_ENABLED, 'on');
      const text: string = typeof raw === 'string' ? raw : `${raw}`;
      return text !== 'off' && text !== 'false';
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadLiveBudgetEnabled failed: %{public}s', e.message);
      return true;
    }
  }

  async saveLiveBudgetEnabled(enabled: boolean): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      await this.store.put(PREF_KEY_LIVE_BUDGET_ENABLED, enabled ? 'on' : 'off');
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveLiveBudgetEnabled failed: %{public}s', e.message);
      return false;
    }
  }

  /** 读取实时视觉每分钟 Token 限额；缺失/失败默认 120000。 */
  async loadLiveBudgetMinute(): Promise<number> {
    if (this.store === undefined) {
      return 120000;
    }
    try {
      const raw: preferences.ValueType = await this.store.get(PREF_KEY_LIVE_BUDGET_MINUTE, 120000);
      const value: number = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(value) || value <= 0) {
        return 120000;
      }
      return Math.round(value);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'loadLiveBudgetMinute failed: %{public}s', e.message);
      return 120000;
    }
  }

  async saveLiveBudgetMinute(limit: number): Promise<boolean> {
    if (this.store === undefined) {
      return false;
    }
    try {
      const value: number = Math.max(1, Math.round(limit));
      await this.store.put(PREF_KEY_LIVE_BUDGET_MINUTE, value);
      await this.store.flush();
      return true;
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'saveLiveBudgetMinute failed: %{public}s', e.message);
      return false;
    }
  }
}
