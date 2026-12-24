/**
 * 桌面设置 · 通用「语言」行的模型（对齐随包 WebUI `LanguageRow`）。
 *
 * ## 为什么需要单独一行
 *
 * 宿主把 `locale.preference` 投影成「带 pattern 的可选 String」，没有 enum ⇒
 * `projectSettingsNamespace` 判成 `SettingKind.TEXT`，通用页只能落一个原始 id 的
 * 自由文本编辑器。官方 WebUI 给的是母语名列表 + 沉浸菜单，本文件把同一份目录
 * 固定下来，让端侧用原生 `bindMenu` 复现，而不是让用户手打 `zh` / `ja`。
 *
 * ## 边界
 *
 *  · 字典固定随包八语（与 `DesktopSessionMenu.ets` 的 `DESKTOP_SESSION_MENU_LOCALES`
 *    同一集合）。Web 运行时 `addLanguage` 扩展出来的语言由 `DesktopLocaleProvider`
 *    拉回的实时目录补上；拿不到目录时（手机 / 其他分区 / 仍在加载）只按随包八语 + 系统
 *    语言解析。
 *  · 目录与设置项的**时效关系**、以及"什么时候才能用目录的 `active` 当现状"，全部收敛
 *    到 `desktopLanguageView` 一处判定；调用方不要各自再拼一套。
 *  · 不读设置：preference 由调用方从已投影的 `SettingItem.textValue` 传入。
 */

import { i18n } from '@kit.LocalizationKit';
import type { SettingItem } from 'appstate';
import type { DesktopLocaleCatalog, DesktopLocaleOption } from './DesktopLocaleCatalog';
import { desktopSessionMenuExplicit, desktopSessionMenuLocale } from './DesktopSessionMenu';

export interface DesktopLanguageOption {
  id: string;
  label: string;
}

/**
 * 语言行一次渲染要用的三份文案：值 id、母语名、标题。
 *
 * 【为什么必须同源】真机复现：重置成功后设置快照已回落到默认（同一次重建里
 * 「外观」已变回中文），但语言行还停在 English —— 因为它读的是**重置前**从
 * 隐藏探针拿到的目录 `active`。标题/值/选中态若各自从不同来源取，就会在同一次
 * 重建里出现「标题英文、值是中文」这类自相矛盾的组合；所以固定成一份投影。
 */
export interface DesktopLanguageView {
  /** 当前应显示/相较的语言 id */
  locale: string;
  /** 显示在按钮上的母语名 */
  label: string;
  /** 行标题（「语言」/ Language / …） */
  title: string;
  /** true = 值与标题来自实时目录（含运行时扩展语言）；false = 端侧字典/系统语言解析 */
  fromCatalog: boolean;
}

export const DESKTOP_LANGUAGE_PREFERENCE_KEY: string = 'locale.preference';

/**
 * 顺序与随包 WebUI 一致：`BUILT_IN_LOCALES` 先是 zh、en，随后 `apply()` 依次
 * `addLanguage` ja / es / fr / de / ru / pt。label 与 `BUILT_IN_LOCALE_METADATA`
 * 及各扩展的 `addLanguage({ label })` 逐字相同（母语名，不翻译）。
 */
export const DESKTOP_LANGUAGE_OPTIONS: DesktopLanguageOption[] = [
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'ru', label: 'Русский' },
  { id: 'pt', label: 'Português' }
];

/**
 * 标题取随包 `dsh-client-locale/src/locales/settings.ts` 的 8 条 `language.title`，
 * 按解析到的 Host 语言原样使用（不追加任何端侧措辞）。
 */
const DESKTOP_LANGUAGE_TITLES: Record<string, string> = {
  'zh': '语言',
  'en': 'Language',
  'ja': '言語',
  'es': 'Idioma',
  'fr': 'Langue',
  'de': 'Sprache',
  'ru': 'Язык',
  'pt': 'Idioma'
};

export function isDesktopLanguagePreference(key: string): boolean {
  return key === DESKTOP_LANGUAGE_PREFERENCE_KEY;
}

/** 偏好值比较口径：两端都按 trim + 小写比，`en` / ` EN ` 是同一个偏好。 */
function localeKey(value: string): string {
  return value.trim().toLowerCase();
}

/** `zh-Hant` / `pt_BR` 这类区域 tag 的主语言子标签，用于字典回退。 */
function primaryTag(value: string): string {
  const parts: string[] = localeKey(value).replaceAll('_', '-').split('-');
  return parts.length > 0 ? parts[0] : '';
}

export function desktopLanguageItem(items: SettingItem[]): SettingItem | undefined {
  return items.find((item: SettingItem): boolean => item.key === DESKTOP_LANGUAGE_PREFERENCE_KEY);
}

/**
 * 只在宿主确实投影出 `locale.preference` 时返回 true。
 * 元数据缺失时保留原 generic 行（含原有写入契约），不凭空造可写行。
 */
export function hasDesktopLanguagePreference(items: SettingItem[]): boolean {
  return desktopLanguageItem(items) !== undefined;
}

/**
 * 解析界面语言：显式且随包认识的 preference 直接命中；`system` / 空 / 未知值
 * 走 `desktopSessionMenuLocale` 的系统语言顺序（先整 tag、再主语言子标签，末位 en）。
 */
export function desktopLanguageResolved(preference: string): string {
  const systemLanguages: string[] = desktopSessionMenuExplicit(preference) ? [] :
    i18n.System.getPreferredLanguageList().concat([i18n.System.getSystemLanguage()]);
  return desktopSessionMenuLocale(preference, systemLanguages);
}

export function desktopLanguageLabel(locale: string): string {
  const option: DesktopLanguageOption | undefined =
    DESKTOP_LANGUAGE_OPTIONS.find((candidate: DesktopLanguageOption): boolean => candidate.id === localeKey(locale));
  if (option !== undefined) { return option.label; }
  const primary: DesktopLanguageOption | undefined = DESKTOP_LANGUAGE_OPTIONS.find(
    (candidate: DesktopLanguageOption): boolean => candidate.id === primaryTag(locale));
  return primary === undefined ? 'English' : primary.label;
}

export function desktopLanguageTitle(locale: string): string {
  const title: string | undefined = DESKTOP_LANGUAGE_TITLES[localeKey(locale)];
  if (title !== undefined) { return title; }
  const primary: string | undefined = DESKTOP_LANGUAGE_TITLES[primaryTag(locale)];
  return primary === undefined ? 'Language' : primary;
}

/** 目录里按 id 找一条选项（大小写不敏感；目录本身已拒绝重复 id）。 */
function catalogOption(catalog: DesktopLocaleCatalog, id: string): DesktopLocaleOption | undefined {
  const key: string = localeKey(id);
  if (key.length === 0) { return undefined; }
  for (const option of catalog.options) {
    if (localeKey(option.id) === key) { return option; }
  }
  return undefined;
}

/** 母语名优先用目录里的原文，目录没有才回退随包八语。 */
function knownLabel(catalog: DesktopLocaleCatalog | undefined, locale: string): string {
  if (catalog !== undefined) {
    const option: DesktopLocaleOption | undefined = catalogOption(catalog, locale);
    if (option !== undefined) { return option.label; }
  }
  return desktopLanguageLabel(locale);
}

/**
 * 语言行的显示投影 —— 唯一决定「值 / 母语名 / 标题」的函数。
 *
 * 【权威性判据不是语言 id，而是"这份目录是不是对着当前偏好读出来的"】
 * `catalogPreference` 是**采纳这份目录时设置项的原值**。它和当前偏好一致时，
 * `catalog.active` 才代表宿主运行时**真实生效**的语言（可能因扩展语言插件被卸载
 * 而回退到 en，也可能把 `system` 解析成与端侧 i18n 不同的语言）——这些都只能由
 * 目录回答，端侧按 id 猜不出来，所以此时一律以目录为准。
 *
 * 一旦偏好已经变了（成功重置把 `en` 删成空、写入落到别的值、别的客户端改了它），
 * 旧目录就只是**重置前**的快照：再拿它的 `active` 当现状，就会出现真机复现过的
 * 「设置快照已是中文、语言行还显示 English」。此时：
 *   1. 新偏好若正好是旧目录里的某个 id（用户从这份菜单里选过，或重置回落到同一
 *      个随包语言），直接借目录里的母语名显示 —— 目录的**字典**用途仍然有效，
 *      只是不再用它的 `active` 当结论；这样扩展语言（qaa 等）不会显示成英文兜底；
 *   2. 否则按端侧与设置页其余文案同源的解析（`locale.preference` → 系统语言）
 *      显示；目录里若有同一 id 的母语名仍然优先。
 *
 * 解析结果迟早会被重建后的探针发布的**新目录**接管（调用方在偏好变化时重挂探针），
 * 正常情况下两者相同，因此不会出现「先中文再英文」的闪动。
 */
export function desktopLanguageView(preference: string, catalog: DesktopLocaleCatalog | undefined,
  catalogPreference: string): DesktopLanguageView {
  if (catalog !== undefined && localeKey(catalogPreference) === localeKey(preference)) {
    const option: DesktopLocaleOption | undefined = catalogOption(catalog, catalog.active);
    const label: string = option === undefined ? desktopLanguageLabel(catalog.active) : option.label;
    const view: DesktopLanguageView = {
      locale: catalog.active,
      label: label,
      title: catalog.title.length > 0 ? catalog.title : desktopLanguageTitle(catalog.active),
      fromCatalog: true
    };
    return view;
  }
  if (catalog !== undefined && localeKey(preference).length > 0) {
    // 旧目录只剩字典作用：能按**新偏好自己的 id** 取名，就不去猜系统语言。
    const option: DesktopLocaleOption | undefined = catalogOption(catalog, preference);
    if (option !== undefined) {
      const view: DesktopLanguageView = {
        locale: option.id,
        label: option.label,
        title: desktopLanguageTitle(option.id),
        fromCatalog: true
      };
      return view;
    }
  }
  const locale: string = desktopLanguageResolved(preference);
  const view: DesktopLanguageView = {
    locale: locale,
    label: knownLabel(catalog, locale),
    title: desktopLanguageTitle(locale),
    fromCatalog: false
  };
  return view;
}

/**
 * 设置项里的偏好值是否**真的**变了。
 *
 * 设置页每次重载都会重建 `SettingItem` 对象（引用变了、值没变），因此不能按对象
 * 判等；只有 trim + 小写后不同才算变。同值提交（用户选了当前语言）与重载都不会
 * 触发探针重建。
 */
export function desktopLanguagePreferenceChanged(previous: string, next: string): boolean {
  return localeKey(previous) !== localeKey(next);
}

/**
 * 探针回报是否还属于当前这一轮。
 *
 * 离线/换 Host/世代递增之后，上一轮的 `runJavaScript` 可能才刚回来；只有
 * 「有目录来源 且 世代一致」才允许采纳，旧 Host 的迟到目录不得盖到新页面上。
 */
export function desktopLocaleReportAccepted(reported: number, generation: number, hasSource: boolean): boolean {
  return hasSource && reported === generation;
}
