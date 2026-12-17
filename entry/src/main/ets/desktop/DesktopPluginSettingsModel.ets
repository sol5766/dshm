import { getArray, getBoolean, getField, getNumber, getRecord, getString } from 'connection';
import type { ModelOption } from 'appstate';

export const WEB_PLUGIN_SETTINGS: string = 'web-search';
export const SHELL_PLUGIN_SETTINGS: string = 'shell';
export const WEB_SETTINGS: string = 'web';
export const WEB_API_SETTINGS: string = 'web-deepseek-api';
export const WEB_LEGACY_SETTINGS: string = 'web-search-deepseek';
export const AGENT_LOOP_SETTINGS: string = 'agent-loop';
export const BASH_SETTINGS: string = 'bash-sandbox';
export const PWSH_SETTINGS: string = 'pwsh-sandbox';
export const WORKTREE_SETTINGS: string = 'worktree';
export const DESKTOP_FORGE_BUNDLE: string = '@deepseek-ai/dsh-experimental-forge-bundle';
export const SUBAGENT_SETTINGS: string = 'subagent';
export const SUBAGENT_MODEL_SETTINGS: string = 'subagent-model-selection-settings';
export const WEB_SEARCH_API: string = 'deepseek-search-api';
export const WEB_SEARCH_LEGACY: string = 'deepseek-official';
export const WEB_FETCH_API: string = 'deepseek-fetch-api';
// Shared focus targets for the Agent Loop detail Back <-> maxParallelToolCalls Tab pair.
export const DESKTOP_SETTINGS_BACK_ID: string = 'desktopPluginSettingsBack';
export const DESKTOP_AGENT_LOOP_PARALLEL_INPUT_ID: string = 'pluginSetting-maxParallelToolCalls';
// Shared focus targets for the Worktree component detail Back <-> retainOnArchive Tab pair and its Configure trigger.
// These mirror the existing .key() names so the ids stay key-compatible.
export const DESKTOP_WORKTREE_BACK_ID: string = 'desktopPluginComponentBack';
export const DESKTOP_WORKTREE_RETAIN_INPUT_ID: string = 'pluginSetting-retainOnArchive';
export function desktopWorktreeComponentSettingsId(rowId: string): string {
  return 'desktopPluginComponentSettings-' + rowId;
}

export interface DesktopPluginDocument {
  id: string;
  revision: number;
  value?: Object;
  base?: Object;
  user?: Object;
}

export interface DesktopPluginConfiguration {
  writable: boolean;
  documents: DesktopPluginDocument[];
}

export interface DesktopPluginEdit {
  namespace: string;
  field: string;
  value?: Object;
}

export interface DesktopWebProvider {
  id: string;
  title: string;
}

export interface DesktopSubagentRoute {
  provider: string;
  model: string;
}

export interface DesktopSubagentAuthorization {
  enabled: boolean;
  routes: DesktopSubagentRoute[];
  /** WebUI `SubagentModelSelectionCardState.defaultModel`：父智能体未指定时的默认路由；缺省表示继承。 */
  defaultRoute?: DesktopSubagentRoute;
  revision: number;
}

export interface DesktopSubagentModel {
  route: DesktopSubagentRoute;
  name: string;
  providerName: string;
  key: string;
  available: boolean;
}

export interface DesktopSubagentModelGroup {
  key: string;
  title: string;
  /** WebUI `candidate.available === false` 分组的标题按语言取资源，不由模型层写死中文。 */
  unavailable: boolean;
  models: DesktopSubagentModel[];
}

export function readDesktopPluginConfiguration(value?: Object, scope: string = ''): DesktopPluginConfiguration {
  const names = desktopPluginConfigurationNamespaces(scope);
  const documents: DesktopPluginDocument[] = [];
  for (const item of getArray(value, 'namespaces') ?? []) {
    const document = readDesktopPluginDocument(item);
    if (document !== undefined && names.includes(document.id)) { documents.push(document); }
  }
  return { writable: getBoolean(value, 'writable') === true, documents: documents };
}

function desktopPluginConfigurationNamespaces(scope: string): string[] {
  switch (scope) {
    case WEB_PLUGIN_SETTINGS: return [WEB_SETTINGS, WEB_API_SETTINGS, WEB_LEGACY_SETTINGS];
    case AGENT_LOOP_SETTINGS: return [AGENT_LOOP_SETTINGS];
    case SHELL_PLUGIN_SETTINGS: return [BASH_SETTINGS, PWSH_SETTINGS];
    case WORKTREE_SETTINGS: return [WORKTREE_SETTINGS];
    case SUBAGENT_SETTINGS: return [SUBAGENT_SETTINGS, SUBAGENT_MODEL_SETTINGS];
    case '': return [WEB_SETTINGS, WEB_API_SETTINGS, WEB_LEGACY_SETTINGS, AGENT_LOOP_SETTINGS, BASH_SETTINGS, PWSH_SETTINGS,
      SUBAGENT_SETTINGS, SUBAGENT_MODEL_SETTINGS];
    default: return [];
  }
}

export function desktopPluginConfigurationScopes(documents: DesktopPluginDocument[]): string[] {
  const names = new Set<string>(documents.map((document: DesktopPluginDocument): string => document.id));
  const scopes: string[] = [];
  if (names.has(SUBAGENT_SETTINGS) || names.has(SUBAGENT_MODEL_SETTINGS)) { scopes.push(SUBAGENT_SETTINGS); }
  if (names.has(WEB_SETTINGS)) { scopes.push(WEB_PLUGIN_SETTINGS); }
  if (names.has(AGENT_LOOP_SETTINGS)) { scopes.push(AGENT_LOOP_SETTINGS); }
  if (names.has(BASH_SETTINGS) || names.has(PWSH_SETTINGS)) { scopes.push(SHELL_PLUGIN_SETTINGS); }
  return scopes;
}

export function readDesktopPluginDocument(value?: Object): DesktopPluginDocument | undefined {
  const id = getString(value, 'ns') ?? '';
  const revision = getNumber(value, 'revision') ?? -1;
  if (!id || !Number.isSafeInteger(revision) || revision < 0) { return undefined; }
  return { id: id, revision: revision, value: getRecord(value, 'value'),
    base: getRecord(value, 'base'), user: getRecord(value, 'user') };
}

export function desktopPluginField(document: DesktopPluginDocument | undefined, field: string): string {
  const fieldValue = getField(document?.value, field);
  return typeof fieldValue === 'number' || typeof fieldValue === 'string' ? String(fieldValue) : '';
}

export function desktopPluginPathOps(edits: DesktopPluginEdit[], namespace: string): Object[] {
  return edits.filter((edit: DesktopPluginEdit): boolean => edit.namespace === namespace)
    .map((edit: DesktopPluginEdit): Object => {
      const op: Record<string, Object> = { 'op': edit.value === undefined ? 'unset' : 'set', 'path': [edit.field] };
      if (edit.value !== undefined) { op['value'] = edit.value; }
      return op;
    });
}

export function desktopPluginBillingOverrides(document: DesktopPluginDocument | undefined, capability: string): string[] {
  return [capability + 'BaseURL', capability + 'ApiKeyEnv']
    .filter((field: string): boolean => desktopPluginField(document, field) !== '');
}

export function desktopPluginBillingLocked(document: DesktopPluginDocument | undefined, capability: string): boolean {
  return desktopPluginBillingOverrides(document, capability).length > 0;
}

export function desktopPluginInteger(text: string, maximum: number = Number.MAX_SAFE_INTEGER,
  minimum: number = 1): number | undefined {
  const trimmed = text.trim();
  if (!new RegExp('^\\d+$').test(trimmed)) { return undefined; }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : undefined;
}

export function desktopSubagentRouteKey(route: DesktopSubagentRoute): string {
  return JSON.stringify([route.provider, route.model]);
}

export function desktopSubagentAuthorization(document?: DesktopPluginDocument): DesktopSubagentAuthorization {
  const routes: DesktopSubagentRoute[] = [];
  const keys = new Set<string>();
  for (const item of getArray(document?.value, 'allowedModels') ?? []) {
    const route: DesktopSubagentRoute = { provider: getString(item, 'provider') ?? '', model: getString(item, 'model') ?? '' };
    const key = desktopSubagentRouteKey(route);
    if (route.provider && route.model && !keys.has(key)) {
      keys.add(key);
      routes.push(route);
    }
  }
  const storedDefault = getRecord(document?.value, 'defaultModel');
  const defaultProvider = getString(storedDefault, 'provider') ?? '';
  const defaultModel = getString(storedDefault, 'model') ?? '';
  const defaultRoute: DesktopSubagentRoute | undefined = defaultProvider && defaultModel ?
    { provider: defaultProvider, model: defaultModel } : undefined;
  return { enabled: getBoolean(document?.value, 'enabled') === true, routes: routes,
    defaultRoute: defaultRoute, revision: document?.revision ?? -1 };
}

export function desktopSubagentSameRoute(left: DesktopSubagentRoute | undefined,
  right: DesktopSubagentRoute | undefined): boolean {
  if (left === undefined || right === undefined) { return left === undefined && right === undefined; }
  return left.provider === right.provider && left.model === right.model;
}

export function sameDesktopSubagentAuthorization(left: DesktopSubagentAuthorization,
  right: DesktopSubagentAuthorization): boolean {
  if (left.enabled !== right.enabled || left.routes.length !== right.routes.length) { return false; }
  if (!desktopSubagentSameRoute(left.defaultRoute, right.defaultRoute)) { return false; }
  const keys = new Set(right.routes.map(desktopSubagentRouteKey));
  return left.routes.every((route: DesktopSubagentRoute): boolean => keys.has(desktopSubagentRouteKey(route)));
}

export function desktopSubagentModelGroups(catalog: ModelOption[], stored: DesktopSubagentRoute[],
  draft: DesktopSubagentRoute[]): DesktopSubagentModelGroup[] {
  const groups = new Map<string, DesktopSubagentModelGroup>();
  const shown = new Set<string>();
  for (const option of catalog) {
    const route: DesktopSubagentRoute = { provider: option.provider, model: option.modelId };
    const key = desktopSubagentRouteKey(route);
    if (shown.has(key)) { continue; }
    shown.add(key);
    let group = groups.get(route.provider);
    if (group === undefined) {
      group = { key: 'provider:' + route.provider, title: option.providerName, unavailable: false, models: [] };
      groups.set(route.provider, group);
    }
    group.models.push({ route: route, name: option.modelName, providerName: option.providerName, key: key, available: true });
  }
  const unavailable: DesktopSubagentModel[] = [];
  for (const route of stored.concat(draft)) {
    const key = desktopSubagentRouteKey(route);
    if (shown.has(key)) { continue; }
    shown.add(key);
    unavailable.push({ route: route, name: route.model, providerName: route.provider, key: key, available: false });
  }
  const result = Array.from(groups.values());
  if (unavailable.length > 0) {
    // 语言无关的稳定分组键（仅用于 keyed builder 身份，不直接上屏；显示走 resource 键，随 locale 更新）。
    result.push({ key: 'unavailable', title: '##unavailable', unavailable: true, models: unavailable });
  }
  for (const group of result) {
    // ArkUI retains a keyed group's builder until its id changes. Selection is observed separately.
    const identity = [group.key, group.title];
    for (const model of group.models) { identity.push(model.key, model.name); }
    group.key = JSON.stringify(identity);
  }
  return result;
}

/** Official provider ids whose display names the bundled WebUI localizes itself. */
function desktopWebProviderCopyKey(id: string): string {
  if (id === WEB_SEARCH_API) { return 'providerDeepSeek'; }
  if (id === WEB_SEARCH_LEGACY) { return 'providerLegacy'; }
  if (id === 'http') { return 'providerLocal'; }
  if (id === WEB_FETCH_API) { return 'providerDeepSeekFetch'; }
  return '';
}

/**
 * 随包 WebUI `dsh-client-ui-settings-web-search/src/client/locales.ts` 的逐字副本。
 *
 * 第 1 层是文案键，第 2 层是八语 id（与 `DESKTOP_SESSION_MENU_LOCALES` 同一集合）。
 * 官方提供方在 `web/listProviders` 里没有 title（见 `dsh-web-search-deepseek` /
 * `dsh-web-fetch-http` 的注册调用），所以这四个名字只能按宿主 `locale.preference`
 * 解析，不能读系统资源、也不能写死中文；未知 id 仍用宿主 title。
 */
const DESKTOP_WEB_SEARCH_COPY: Record<string, Record<string, string>> = {
  'providerDeepSeek': {
    'zh': 'DeepSeek Search API', 'en': 'DeepSeek Search API', 'ja': 'DeepSeek Search API',
    'es': 'DeepSeek Search API', 'fr': 'DeepSeek Search API', 'de': 'DeepSeek Search API',
    'ru': 'DeepSeek Search API', 'pt': 'DeepSeek Search API'
  },
  'providerLegacy': {
    'zh': 'DeepSeek 服务端搜索', 'en': 'DeepSeek server-side search', 'ja': 'DeepSeek サーバー側検索',
    'es': 'Búsqueda en servidor de DeepSeek', 'fr': 'Recherche côté serveur DeepSeek',
    'de': 'DeepSeek-Serversuche', 'ru': 'Серверный поиск DeepSeek', 'pt': 'Pesquisa no servidor da DeepSeek'
  },
  'providerLocal': {
    'zh': '本机直接获取', 'en': 'Direct fetch', 'ja': '直接取得', 'es': 'Obtención directa',
    'fr': 'Récupération directe', 'de': 'Direkter Abruf', 'ru': 'Прямая загрузка', 'pt': 'Obtenção direta'
  },
  'providerDeepSeekFetch': {
    'zh': 'DeepSeek Fetch API', 'en': 'DeepSeek Fetch API', 'ja': 'DeepSeek Fetch API',
    'es': 'DeepSeek Fetch API', 'fr': 'DeepSeek Fetch API', 'de': 'DeepSeek Fetch API',
    'ru': 'DeepSeek Fetch API', 'pt': 'DeepSeek Fetch API'
  },
  'providerAuto': {
    'zh': '自动选择', 'en': 'Automatic', 'ja': '自動', 'es': 'Automático', 'fr': 'Automatique',
    'de': 'Automatisch', 'ru': 'Автоматически', 'pt': 'Automático'
  },
  'providerMissing': {
    'zh': '{id}（未加载）', 'en': '{id} (not loaded)', 'ja': '{id}（未読み込み）',
    'es': '{id} (no cargado)', 'fr': '{id} (non chargé)', 'de': '{id} (nicht geladen)',
    'ru': '{id} (не загружен)', 'pt': '{id} (não carregado)'
  },
  'saveFailed': {
    'zh': '本部署没有接受这些值，已保留供你修改。',
    'en': 'The deployment did not accept these values; they were left for you to correct.',
    'ja': 'デプロイがこれらの値を受け入れませんでした。修正用に残されています。',
    'es': 'El despliegue no aceptó estos valores; quedaron para que usted los corrigiera.',
    'fr': "Le déploiement n'a pas accepté ces valeurs ; ils vous ont été laissés à corriger.",
    'de': 'Die Bereitstellung hat diese Werte nicht akzeptiert. Sie mussten sie korrigieren.',
    'ru': 'Развертывание не приняло эти значения; их оставили вам на исправление.',
    'pt': 'A implantação não aceitou esses valores; eles foram deixados para você corrigir.'
  }
};

/** Eight-language copy resolved from the Host preference, never from system resources. */
export function desktopWebSearchCopy(key: string, locale: string): string {
  const copy: Record<string, string> | undefined = DESKTOP_WEB_SEARCH_COPY[key];
  if (copy === undefined) { return ''; }
  const text: string | undefined = copy[locale.toLowerCase()];
  if (text !== undefined) { return text; }
  const english: string | undefined = copy['en'];
  return english === undefined ? '' : english;
}

/**
 * Provider name exactly as `providerLabel()` resolves it: the four official ids take
 * the localized name, every other id keeps the Host title (then its id).
 */
export function desktopWebProviderLabel(id: string, title: string, locale: string): string {
  const key = desktopWebProviderCopyKey(id);
  if (key !== '') {
    const localized = desktopWebSearchCopy(key, locale);
    if (localized !== '') { return localized; }
  }
  return title !== '' ? title : id;
}

/** `{id} (not loaded)`, matching `t('providerMissing')` around the same resolved name. */
export function desktopWebProviderMissing(id: string, title: string, locale: string): string {
  const name = desktopWebProviderLabel(id, title, locale);
  const template = desktopWebSearchCopy('providerMissing', locale);
  return template === '' ? name : template.replaceAll('{id}', name);
}

export function desktopWebProviderAutomatic(locale: string): string {
  const text = desktopWebSearchCopy('providerAuto', locale);
  return text === '' ? 'Automatic' : text;
}

/**
 * WebUI `describe(section)`（`WebSearchCard.tsx:76-79`）：the selected provider's registered description
 * (`WebProviderInfo.description`, a LocalizedText), resolved for the active language; empty shows nothing.
 */
export function desktopWebProviderDescription(id: string, providers: Object | undefined, locale: string): string {
  if (id === '') { return ''; }
  for (const capability of ['search', 'fetch']) {
    for (const row of getArray(providers, capability) ?? []) {
      if (getString(row, 'id') !== id) { continue; }
      const map = getRecord(row, 'description');
      const language = locale.split('-')[0];
      return getString(row, 'description') || (locale ? getString(map, locale) || getString(map, language) || '' : '') ||
        getString(map, 'zh-CN') || getString(map, 'zh') || getString(map, 'en-US') || getString(map, 'en') || '';
    }
  }
  return '';
}

/**
 * WebUI `searchKind()` / `fetchKind()`（`web-search-card-controller.ts:381-394`）：
 * official ids map to their dedicated sections, any other registered provider is a plugin-owned provider.
 */
export function desktopWebProviderKind(capability: string, selected: string, providers: Object | undefined): string {
  if (selected === '') { return 'none'; }
  const registered = desktopWebProviders(providers, capability);
  const known = registered.some((provider: DesktopWebProvider): boolean => provider.id === selected);
  // Before the provider list arrives the WebUI treats the selected id as registered.
  if (!known && providers !== undefined) { return 'none'; }
  if (capability === 'search') {
    if (selected === WEB_SEARCH_API) { return 'deepseek'; }
    if (selected === WEB_SEARCH_LEGACY) { return 'legacy'; }
    return providers === undefined ? 'none' : 'plugin';
  }
  if (selected === 'http') { return 'local'; }
  if (selected === WEB_FETCH_API) { return 'deepseek'; }
  return providers === undefined ? 'none' : 'plugin';
}

/**
 * Legacy Messages `baseURL` value. Mirrors the WebUI's `settingsTextField` parse
 * (`trim()`; blank clears) and the Host schema `baseURL: z.string().volatile()`:
 * any trimmed non-empty string is kept verbatim, with no URL-shaped pre-filter.
 */
export function desktopWebBaseUrlValue(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function desktopWebProviders(value: Object | undefined, capability: string): DesktopWebProvider[] {
  const order = capability === 'search' ? [WEB_SEARCH_API, WEB_SEARCH_LEGACY] : ['http', WEB_FETCH_API];
  const providers: DesktopWebProvider[] = [];
  for (const row of getArray(value, capability) ?? []) {
    const id = getString(row, 'id') ?? '';
    if (id && !providers.some((provider: DesktopWebProvider): boolean => provider.id === id)) {
      // Keep the Host's raw title; the display layer localizes official ids itself.
      providers.push({ id: id, title: getString(row, 'title') ?? '' });
    }
  }
  const ordered: DesktopWebProvider[] = [];
  order.forEach((id: string): void => {
    const provider = providers.find((row: DesktopWebProvider): boolean => row.id === id);
    if (provider !== undefined) { ordered.push(provider); }
  });
  return ordered.concat(providers.filter((provider: DesktopWebProvider): boolean => !order.includes(provider.id)));
}
