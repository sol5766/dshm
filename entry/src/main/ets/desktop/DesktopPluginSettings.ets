import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { desktopFocusBox } from './DesktopFocus';
import { desktopGeneralSwitchFocusBox, desktopGeneralSwitchStyle, DESKTOP_GENERAL_SWITCH_RADIUS } from './DesktopGeneralSwitch';
import { projectModelCatalog, Fs, Lh, Radius, Sp } from 'appstate';
import type { ModelOption } from 'appstate';
import { controlMaterial, openExternalUrl } from 'platform';
import { getArray, getBoolean, getField, getRecord, getString } from 'connection';
import { CREDENTIALS_DESCRIBE_ENDPOINT, CREDENTIALS_SET_ENDPOINT, MODEL_CATALOG_ENDPOINT, SETTINGS_CONFLICT, SETTINGS_DESCRIBE_ENDPOINT,
  SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopPluginHostProblem } from './DesktopPluginHostText';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { AGENT_LOOP_SETTINGS, BASH_SETTINGS, DESKTOP_AGENT_LOOP_PARALLEL_INPUT_ID, DESKTOP_SETTINGS_BACK_ID,
  desktopPluginBillingLocked, desktopPluginBillingOverrides, desktopPluginField,
  desktopPluginPathOps,
  desktopPluginInteger, desktopSubagentAuthorization, desktopSubagentModelGroups, desktopSubagentRouteKey, desktopSubagentSameRoute, desktopWebBaseUrlValue,
  desktopWebProviderAutomatic, desktopWebProviderDescription, desktopWebProviderKind, desktopWebProviderLabel,
  desktopWebProviderMissing, desktopWebProviders, desktopWebSearchCopy,
  PWSH_SETTINGS, SHELL_PLUGIN_SETTINGS, WEB_PLUGIN_SETTINGS,
  readDesktopPluginConfiguration, readDesktopPluginDocument, sameDesktopSubagentAuthorization,
  SUBAGENT_MODEL_SETTINGS, SUBAGENT_SETTINGS, WEB_API_SETTINGS,
  WEB_FETCH_API, WEB_LEGACY_SETTINGS, WEB_SEARCH_API, WEB_SEARCH_LEGACY, WEB_SETTINGS, WORKTREE_SETTINGS,
  DESKTOP_WORKTREE_RETAIN_INPUT_ID } from './DesktopPluginSettingsModel';
import type { DesktopPluginConfiguration, DesktopPluginDocument, DesktopPluginEdit, DesktopSubagentAuthorization,
  DesktopSubagentModel, DesktopSubagentModelGroup, DesktopSubagentRoute, DesktopWebProvider } from './DesktopPluginSettingsModel';
import { desktopLanguageResolved } from './DesktopLanguagePreferenceModel';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_XL, DESKTOP_TYPE_SMALL_LINE, DESKTOP_TYPE_TABLE, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';

const WEB_SCOPE: string[] = [WEB_API_SETTINGS, WEB_LEGACY_SETTINGS, WEB_SETTINGS];
const SUBAGENT_SCOPE: string[] = [SUBAGENT_SETTINGS, SUBAGENT_MODEL_SETTINGS];
const SEARCH: string = 'searchProvider';
const FETCH: string = 'fetchProvider';
// Below this content width the two run-limit fields stack instead of sharing a row.
const SUBAGENT_LIMITS_COLUMNS_MIN_WIDTH: number = 460;
const PROVIDER_OPTION_ID: string = 'desktopPluginProviderOption';
// Model candidate rows: checkbox 16 + 8 gap inside the row's 6 padding.
const SUBAGENT_MODEL_ROW_INSET: number = 24;
// WebUI settings-form/fields.module.css `.help`: 12px / 1.6 line height.
const SETTINGS_HELP_LINE: number = Fs.CAPTION * 1.6;

interface DesktopProviderPickerOption {
  id: string;
  label: ResourceStr;
}

interface DesktopProviderPicker {
  id: number;
  field: string;
  /** Language this list's labels were built with; a later language makes it stale. */
  locale: string;
  host?: DesktopHostActions;
  items: DesktopProviderPickerOption[];
  keyboardActive: boolean;
  returnFocus: boolean;
}

@Component
export struct DesktopPluginSettings {
  host?: DesktopHostActions;
  @Prop scope: string = '';
  /**
   * Host `locale.preference` (projected into the settings page). The web provider
   * names follow it live; they are not read from system resources.
   */
  @Prop @Watch('localeChanged') localePreference: string = 'system';
  /** 常驻实例的所在标签是否可见；切离设置标签时按 WebUI `SettingsForm` 卸载语义丢弃全部草稿。 */
  @Prop @Watch('tabActiveChanged') tabActive: boolean = true;
  @State private configuration: DesktopPluginConfiguration = { writable: false, documents: [] };
  @State private edits: DesktopPluginEdit[] = [];
  @State private providers?: Object = undefined;
  @State private keyDraft: string = '';
  @State private keyRef: string = '';
  @State private keyStatus: string = '';
  @State private keyWritable: boolean = false;
  @State private reading: boolean = false;
  @State private saving: boolean = false;
  @State @Watch('problemChanged') private problem: ResourceStr = '';
  @State @Watch('webFailureChanged') private webFailure: boolean = false;
  /** Resolved host language for the web provider names, kept live by `localeChanged`. */
  @State private resolvedLocale: string = 'en';
  @State @Watch('providerFailureChanged') private providerFailure: boolean = false;
  @State private providerPickerOpen: boolean = false;
  @State private resetHoverField: string = '';
  @State private focusedFieldKey: string = '';
  @State private providerHoverField: string = '';
  @State private providerFocusField: string = '';
  @State private billingHoverField: string = '';
  @State private billingFocusField: string = '';
  @State private billingRevertHoverField: string = '';
  @State private defaultModelHover: boolean = false;
  @State private defaultModelFocused: boolean = false;
  @State private legacyKeyFocused: boolean = false;
  @State private searchGuideHovered: boolean = false;
  @State private helpHoverField: string = '';
  @State private subagentDraft?: DesktopSubagentAuthorization = undefined;
  @State private catalog: ModelOption[] = [];
  @State private catalogStatus: string = 'idle';
  @State private catalogPartial: boolean = false;
  @State private subagentHelp: string = '';
  @State private subagentLimitsWidth: number = 0;
  @State private feedbackScope: string = '';
  private active: boolean = false;
  private credentialRead: number = 0;
  private providerRead: number = 0;
  private providerPickerId: number = 0;
  private providerPicker?: DesktopProviderPicker;
  private catalogQueued: boolean = false;
  private stopCatalogWatch?: () => void;
  private agentLoopParallelInputFocused: boolean = false;
  private worktreeCardVisible: boolean = false;
  private worktreeRetainFocused: boolean = false;
  private worktreeRetainSpaceDown: boolean = false;
  private lastAnnounced: string = '';

  aboutToAppear(): void {
    this.active = true;
    this.resolvedLocale = desktopLanguageResolved(this.localePreference);
    // WebUI `subagent-model-selection-card-controller.ts:223-226` `catalogWanted`：默认模型下拉始终展示，
    // 表单就绪后无条件加载候选（不再受子智能体模型开关是否开启约束）。
    this.stopCatalogWatch = this.host?.watchModelCatalog((): void => {
      this.loadCatalog();
    });
    this.load();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.discardAll();
    this.credentialRead++;
    this.providerRead++;
    this.stopCatalogWatch?.();
  }

  /**
   * WebUI `SettingsForm.tsx:7-10,34-43`：离开表单即丢弃全部草稿，且不提供放弃控件。
   * 常驻设置标签用 `visibility` 显隐挂载，切走时不会触发 `aboutToDisappear`，由该 watch 补齐；
   * 切回时像 WebUI 重新挂载一样重新读取配置。
   */
  private tabActiveChanged(): void {
    if (!this.tabActive) {
      this.discardAll();
    } else if (this.active) {
      // F11：非活动期间到达的失败（或 load 被读/存阻塞）在激活时按现有去重键重放一次。
      this.replayFeedback();
      this.load();
    }
  }

  private replayFeedback(): void {
    this.problemChanged();
    this.webFailureChanged();
    this.providerFailureChanged();
  }

  private problemText(): string {
    if (typeof this.problem === 'string') { return this.problem; }
    return this.localized(this.problem);
  }

  private problemEmpty(): boolean {
    return this.problemText().trim() === '';
  }

  private discardAll(): void {
    this.edits = [];
    this.subagentDraft = undefined;
    this.keyDraft = '';
    this.problem = '';
    this.webFailure = false;
    this.feedbackScope = '';
    this.subagentHelp = '';
    this.worktreeRetainFocused = false;
    this.worktreeRetainSpaceDown = false;
    this.cancelProviderPicker();
  }

  private localized(label: ResourceStr): string {
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  /** SDK 无 live region：保存失败/provider 读失败/动态状态单次播报（R13 a11y #10）。 */
  private announce(key: string, message: string): void {
    const text = message.trim();
    if (!this.active || !this.tabActive || text === '') { return; }
    const token = key + '\u0000' + text;
    if (token === this.lastAnnounced) { return; }
    this.lastAnnounced = token;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private problemChanged(): void {
    if (!this.tabActive) { return; }
    if (this.problemEmpty()) { this.lastAnnounced = ''; return; }
    this.announce('plugin-settings-status', this.problemText());
  }

  private webFailureChanged(): void {
    if (!this.tabActive) { return; }
    if (!this.webFailure) { this.lastAnnounced = ''; return; }
    this.announce('plugin-settings-web-failure', desktopWebSearchCopy('saveFailed', this.resolvedLocale));
  }

  private providerFailureChanged(): void {
    if (!this.tabActive) { return; }
    if (!this.providerFailure) { this.lastAnnounced = ''; return; }
    this.announce('plugin-settings-provider-failure', this.localized($r('app.string.desktop_web_provider_read_failed')));
  }

  /**
   * A host language change while the provider menu is open must not commit a
   * selection read from the menu laid out in the previous language. Drop the
   * stale list and put focus back on its trigger, then the next open renders in
   * the new language.
   */
  private localeChanged(): void {
    const next = desktopLanguageResolved(this.localePreference);
    if (next === this.resolvedLocale) { return; }
    this.resolvedLocale = next;
    const picker = this.providerPicker;
    if (picker === undefined) { return; }
    const field = picker.field;
    const keyboard = picker.keyboardActive;
    this.cancelProviderPicker();
    this.focusProviderButton(field, keyboard, 0);
  }

  private document(namespace: string): DesktopPluginDocument | undefined {
    return this.configuration.documents.find((row: DesktopPluginDocument): boolean => row.id === namespace);
  }

  private foundEdit(namespace: string, field: string): DesktopPluginEdit | undefined {
    return this.edits.find((edit: DesktopPluginEdit): boolean => edit.namespace === namespace && edit.field === field);
  }

  private field(namespace: string, name: string): string {
    const document = this.document(namespace);
    const edit = this.foundEdit(namespace, name);
    if (edit === undefined) { return desktopPluginField(document, name); }
    if (edit.value !== undefined) { return String(edit.value); }
    const base = getField(document?.base, name);
    return typeof base === 'string' || typeof base === 'number' ? String(base) : '';
  }

  private overridden(namespace: string, field: string): boolean {
    const edit = this.foundEdit(namespace, field);
    return edit !== undefined ? edit.value !== undefined : getField(this.document(namespace)?.user, field) !== undefined;
  }

  private stage(namespace: string, field: string, value?: Object): void {
    const next = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.namespace !== namespace || edit.field !== field);
    const document = this.document(namespace);
    const changed = value === undefined ? getField(document?.user, field) !== undefined :
      String(value) !== desktopPluginField(document, field);
    if (changed) { next.push({ namespace: namespace, field: field, value: value }); }
    this.edits = next;
    // WebUI `web-search-card-controller.ts` setField/resetField：任何编辑都清除上一次保存失败的锁定。
    if (namespace === WEB_SETTINGS || namespace === WEB_API_SETTINGS || namespace === WEB_LEGACY_SETTINGS) {
      this.webFailure = false;
    }
  }

  private choose(namespace: string, field: string, value: string, fallback: string = ''): void {
    const base = getString(this.document(namespace)?.base, field) ?? fallback;
    this.stage(namespace, field, value && value !== base ? value : undefined);
    if (field === SEARCH) {
      // WebUI `web-search-card-controller.ts:411-420` `dropStaleKeyDraft`：切离 legacy 提供方立即清空 API Key 草稿。
      if (this.providerKind('search', SEARCH) !== 'legacy') { this.keyDraft = ''; }
      this.loadCredential();
    }
  }

  /** WebUI `web-search-card-controller.ts:411-420`：只有当前搜索提供方是 legacy 时 API Key 草稿才有效。 */
  private keyDraftActive(): boolean {
    return this.providerKind('search', SEARCH) === 'legacy';
  }

  private async readConfiguration(): Promise<boolean> {
    const result = await this.host?.call(SETTINGS_DESCRIBE_ENDPOINT);
    if (!this.active) { return false; }
    if (result?.ok !== true) {
      this.feedbackScope = '';
      if (result === undefined) {
        this.problem = $r('app.string.desktop_plugin_settings_workspace_disconnected');
      } else {
        // F-04：插件链统一解析器——静默分支以 Resource 态渲染，跟随当前 UI 语言。
        const failure = desktopPluginHostProblem(result);
        this.problem = failure.text !== '' ? failure.text :
          (failure.fallback ?? $r('app.string.desktop_plugin_reason_operation_error'));
      }
      this.configuration = { writable: false, documents: this.configuration.documents };
      return false;
    }
    this.configuration = readDesktopPluginConfiguration(result.value, this.scope);
    if (!this.subagentChanged()) { this.subagentDraft = undefined; }
    return true;
  }

  private async load(): Promise<void> {
    if (this.reading || this.saving) { return; }
    this.problem = '';
    this.webFailure = false;
    this.feedbackScope = '';
    this.reading = true;
    if (await this.readConfiguration()) {
      if (this.document(WEB_SETTINGS) !== undefined) {
        await this.readProviders();
        if (!this.active) { return; }
      }
      this.loadCredential();
      if (this.document(SUBAGENT_MODEL_SETTINGS) !== undefined) { this.loadCatalog(); }
    }
    if (this.active) { this.reading = false; }
  }

  private async readProviders(): Promise<void> {
    const host = this.host;
    if (!this.active || host === undefined || this.document(WEB_SETTINGS) === undefined) { return; }
    const version = ++this.providerRead;
    const result = await host.call('web/listProviders').catch((): undefined => undefined);
    if (!this.active || this.host !== host || version !== this.providerRead || this.document(WEB_SETTINGS) === undefined) { return; }
    if (result?.ok === true) { this.providers = result.value; }
    this.providerFailure = result?.ok !== true;
  }

  private legacyRef(): string {
    return this.field(WEB_SETTINGS, SEARCH) === WEB_SEARCH_LEGACY && this.document(WEB_LEGACY_SETTINGS) !== undefined ?
      desktopPluginField(this.document(WEB_LEGACY_SETTINGS), 'apiKeyEnv') || 'DEEPSEEK_API_KEY' : '';
  }

  private async loadCredential(): Promise<void> {
    const ref = this.legacyRef();
    if (ref !== this.keyRef) { this.keyDraft = ''; }
    this.keyRef = ref;
    this.keyWritable = false;
    this.keyStatus = '';
    const revision = ++this.credentialRead;
    if (!ref) { return; }
    const result = await this.host?.call(CREDENTIALS_DESCRIBE_ENDPOINT, { 'refs': [ref] });
    if (!this.active || revision !== this.credentialRead) { return; }
    if (result?.ok !== true) {
      this.keyStatus = this.localized($r('app.string.desktop_plugin_settings_credential_read_failed'));
      return;
    }
    const view = getRecord(result.value, ref);
    this.keyStatus = getBoolean(view, 'configured') === true ?
      this.localized($r('app.string.desktop_web_api_key_set')) :
      this.localized($r('app.string.desktop_web_api_key_unset'));
    this.keyWritable = getBoolean(view, 'writable') !== false;
  }

  private canEdit(): boolean {
    return this.configuration.writable && !this.reading && !this.saving;
  }

  private subagentAuthorization(): DesktopSubagentAuthorization {
    return this.subagentDraft ?? desktopSubagentAuthorization(this.document(SUBAGENT_MODEL_SETTINGS));
  }

  private subagentChanged(): boolean {
    return this.subagentDraft !== undefined && !sameDesktopSubagentAuthorization(this.subagentDraft,
      desktopSubagentAuthorization(this.document(SUBAGENT_MODEL_SETTINGS)));
  }

  private subagentConflicted(): boolean {
    return this.subagentChanged() && this.subagentDraft?.revision !== this.document(SUBAGENT_MODEL_SETTINGS)?.revision;
  }

  private subagentGroups(): DesktopSubagentModelGroup[] {
    const stored = desktopSubagentAuthorization(this.document(SUBAGENT_MODEL_SETTINGS));
    return desktopSubagentModelGroups(this.catalog, stored.routes, this.subagentDraft?.routes ?? []);
  }

  private currentSubagentDefault(): DesktopSubagentRoute | undefined {
    return desktopSubagentAuthorization(this.document(SUBAGENT_MODEL_SETTINGS)).defaultRoute;
  }

  private desiredSubagentDefault(): DesktopSubagentRoute | undefined {
    const draft = this.subagentDraft;
    return draft === undefined ? this.currentSubagentDefault() : draft.defaultRoute;
  }

  /** WebUI `defaultCandidates()`：默认模型下拉的候选 = 目录分组 + 保留的当前/草稿默认路由（不可用分组）。 */
  private defaultCandidateGroups(): DesktopSubagentModelGroup[] {
    const stored = this.currentSubagentDefault();
    const desired = this.desiredSubagentDefault();
    const retained: DesktopSubagentRoute[] = [];
    if (stored !== undefined) { retained.push(stored); }
    const draft: DesktopSubagentRoute[] = [];
    if (desired !== undefined && !desktopSubagentSameRoute(desired, stored)) { draft.push(desired); }
    return desktopSubagentModelGroups(this.catalog, retained, draft);
  }

  private subagentSelected(key: string): boolean {
    return this.subagentAuthorization().routes.some((route: DesktopSubagentRoute): boolean =>
      desktopSubagentRouteKey(route) === key);
  }

  private stageSubagent(enabled: boolean, routes: DesktopSubagentRoute[],
    defaultRoute?: DesktopSubagentRoute): void {
    const current = this.subagentAuthorization();
    this.subagentDraft = { enabled: enabled, routes: routes, defaultRoute: defaultRoute, revision: current.revision };
    if (!this.subagentChanged()) { this.subagentDraft = undefined; }
    this.feedbackScope = SUBAGENT_SETTINGS;
    this.problem = '';
    if (enabled && this.catalogStatus === 'idle') { this.loadCatalog(); }
  }

  private selectSubagent(candidate: DesktopSubagentModel, selected: boolean): void {
    if (!this.canEdit() || this.subagentSelected(candidate.key) === selected) { return; }
    const routes = this.subagentAuthorization().routes;
    const next = selected ? routes.concat([candidate.route]) : routes.filter((route: DesktopSubagentRoute): boolean =>
      desktopSubagentRouteKey(route) !== candidate.key);
    this.stageSubagent(true, next, this.subagentAuthorization().defaultRoute);
  }

  /** WebUI `selectDefault(key)`：`undefined` 表示继承父 Agent；其余必须命中当前默认候选。 */
  private selectSubagentDefault(key: string | undefined): void {
    if (!this.canEdit() || this.saving || this.subagentConflicted()) { return; }
    let route: DesktopSubagentRoute | undefined = undefined;
    if (key !== undefined) {
      for (const group of this.defaultCandidateGroups()) {
        const hit = group.models.find((candidate: DesktopSubagentModel): boolean => candidate.key === key);
        if (hit !== undefined) { route = { provider: hit.route.provider, model: hit.route.model }; break; }
      }
      if (route === undefined) { return; }
    }
    if (desktopSubagentSameRoute(route, this.desiredSubagentDefault())) { return; }
    const current = this.subagentAuthorization();
    this.stageSubagent(current.enabled, current.routes, route);
  }

  private defaultModelLabel(): ResourceStr {
    const desired = this.desiredSubagentDefault();
    if (desired === undefined) {
      return $r('app.string.desktop_plugin_settings_subagent_default_inherit');
    }
    const key = desktopSubagentRouteKey(desired);
    for (const group of this.defaultCandidateGroups()) {
      const hit = group.models.find((candidate: DesktopSubagentModel): boolean => candidate.key === key);
      if (hit !== undefined) {
        return hit.available ? hit.name + ' · ' + hit.providerName : hit.route.provider + '/' + hit.route.model;
      }
    }
    return desired.provider + '/' + desired.model;
  }

  private defaultModelChoices(): MenuElement[] {
    const items: MenuElement[] = [{
      value: $r('app.string.desktop_plugin_settings_subagent_default_inherit'),
      action: (): void => { this.selectSubagentDefault(undefined); }
    }];
    const desiredKey = this.desiredSubagentDefault() === undefined ? '' :
      desktopSubagentRouteKey(this.desiredSubagentDefault() as DesktopSubagentRoute);
    for (const group of this.defaultCandidateGroups()) {
      if (!group.unavailable) {
        // 分组标题行：仅作文本分隔（空 action）。
        items.push({ value: group.title, action: (): void => {} });
        for (const candidate of group.models) {
          const key = candidate.key;
          items.push({
            value: candidate.name + ' · ' + group.title,
            action: (): void => { this.selectSubagentDefault(key); }
          });
        }
      } else {
        items.push({ value: $r('app.string.desktop_plugin_settings_subagent_unavailable_group'), action: (): void => {} });
        for (const candidate of group.models) {
          const key = candidate.key;
          items.push({
            value: candidate.route.provider + '/' + candidate.route.model,
            action: (): void => { this.selectSubagentDefault(key); }
          });
        }
      }
    }
    return items;
  }


  private async loadCatalog(): Promise<void> {
    if (this.catalogStatus === 'loading') { this.catalogQueued = true; return; }
    this.catalogStatus = 'loading';
    const result = await this.host?.call(MODEL_CATALOG_ENDPOINT);
    if (!this.active) { return; }
    if (result?.ok === true) {
      this.catalog = projectModelCatalog(result.value);
      this.catalogPartial = (getArray(result.value, 'failures')?.length ?? 0) > 0;
    }
    this.catalogStatus = result?.ok === true ? 'ready' : 'error';
    if (this.catalogQueued) {
      this.catalogQueued = false;
      this.loadCatalog();
    }
  }

  private normalized(edit: DesktopPluginEdit): DesktopPluginEdit | undefined {
    const raw = edit.value;
    if (raw === undefined || edit.namespace === WEB_SETTINGS || edit.field.endsWith('Billing') ||
      (edit.namespace === WORKTREE_SETTINGS && typeof raw === 'boolean')) { return edit; }
    const text = String(raw).trim();
    const webLimit = this.webLimit(edit.namespace, edit.field);
    if (webLimit !== undefined) {
      const value = text ? Number(text) : undefined;
      return value !== undefined && (!Number.isInteger(value) || value < 1 || value > webLimit) ? undefined :
        { namespace: edit.namespace, field: edit.field, value: value };
    }
    if (edit.field === 'baseURL') {
      // settingsTextField (WebUI) and the Host schema (z.string().volatile())
      // accept any trimmed text; blank clears the override. No URL-shape filter.
      return { namespace: edit.namespace, field: edit.field, value: desktopWebBaseUrlValue(text) };
    }
    if ((edit.namespace === BASH_SETTINGS || edit.namespace === PWSH_SETTINGS) &&
      (edit.field === 'timeoutMs' || edit.field === 'maxOutputBytes')) {
      // WebUI `settings-form/form-model.ts` settingsNumberField.parse：只要求 Number.isFinite，
      // 接受小数、0、负数（Host 运行期再校验正有限数）；空串清空覆写。
      const value = text === '' ? undefined : Number(text);
      return text !== '' && !Number.isFinite(value) ? undefined :
        { namespace: edit.namespace, field: edit.field, value: value };
    }
    const number = desktopPluginInteger(text, edit.field === 'count' ? 50 : Number.MAX_SAFE_INTEGER,
      edit.namespace === SUBAGENT_SETTINGS && edit.field === 'maxDepth' ? 0 : 1);
    return text && number === undefined ? undefined :
      { namespace: edit.namespace, field: edit.field, value: number };
  }

  private webLimit(namespace: string, field: string): number | undefined {
    if (namespace === WEB_API_SETTINGS && field === 'count') { return 50; }
    if (namespace === WEB_LEGACY_SETTINGS && field === 'maxUses') { return Number.POSITIVE_INFINITY; }
    return undefined;
  }

  private invalidWebLimit(namespace: string, field: string): boolean {
    if (this.webLimit(namespace, field) === undefined) { return false; }
    const edit = this.foundEdit(namespace, field);
    return edit !== undefined && this.normalized(edit) === undefined;
  }

  private invalidWebLimits(): boolean {
    return this.invalidWebLimit(WEB_API_SETTINGS, 'count') || this.invalidWebLimit(WEB_LEGACY_SETTINGS, 'maxUses');
  }

  private invalidIntegerField(namespace: string, field: string): boolean {
    const shell = (namespace === BASH_SETTINGS || namespace === PWSH_SETTINGS) &&
      (field === 'timeoutMs' || field === 'maxOutputBytes');
    const agentLoop = namespace === AGENT_LOOP_SETTINGS && field === 'maxParallelToolCalls';
    // WebUI `subagent-limits-card-controller.ts`：maxDepth / maxActiveSubagents 同属整数字段，非法时内联报错并挡保存。
    const subagent = namespace === SUBAGENT_SETTINGS && (field === 'maxDepth' || field === 'maxActiveSubagents');
    if (!shell && !agentLoop && !subagent) { return false; }
    const edit = this.foundEdit(namespace, field);
    return edit !== undefined && this.normalized(edit) === undefined;
  }

  private invalidIntegerFields(namespaces: string[]): boolean {
    return namespaces.some((namespace: string): boolean =>
      this.invalidIntegerField(namespace, 'timeoutMs') ||
      this.invalidIntegerField(namespace, 'maxOutputBytes') ||
      this.invalidIntegerField(namespace, 'maxParallelToolCalls') ||
      this.invalidIntegerField(namespace, 'maxDepth') ||
      this.invalidIntegerField(namespace, 'maxActiveSubagents'));
  }

  /** WebUI 各表单字段自己的非法文案：子智能体深度/并发与 shell/agent-loop 的通用整数字段分开。 */
  private invalidFieldMessage(namespace: string, field: string): Resource {
    if (namespace === SUBAGENT_SETTINGS && field === 'maxDepth') {
      return $r('app.string.desktop_plugin_settings_invalid_max_depth');
    }
    if (namespace === SUBAGENT_SETTINGS && field === 'maxActiveSubagents') {
      return $r('app.string.desktop_plugin_settings_invalid_max_active');
    }
    if (field === 'count') { return $r('app.string.desktop_web_invalid_count'); }
    if (field === 'maxUses') { return $r('app.string.desktop_web_invalid_max_uses'); }
    if (namespace === AGENT_LOOP_SETTINGS && field === 'maxParallelToolCalls') {
      // WebUI `dsh-agent-loop` 校验 z.number().step(1).min(1)，文案必须说明「≥1 的整数」。
      return $r('app.string.desktop_plugin_settings_invalid_agent_loop');
    }
    return $r('app.string.desktop_plugin_settings_invalid_number');
  }

  private canChooseWebProvider(): boolean {
    // WebUI `web-search-card-controller.ts:449` selectionBlocked = invalid || failed：保存失败后提供方菜单锁定。
    return this.canEdit() && !this.invalidWebLimits() && !this.webFailure;
  }

  private hasDraft(namespaces: string[]): boolean {
    return this.edits.some((edit: DesktopPluginEdit): boolean => namespaces.includes(edit.namespace)) ||
      (namespaces.includes(WEB_SETTINGS) && this.keyDraftActive() && !!this.keyDraft.trim()) ||
      (namespaces.includes(SUBAGENT_MODEL_SETTINGS) && this.subagentChanged());
  }

  private async save(namespaces: string[]): Promise<void> {
    const host = this.host;
    if (host === undefined || !this.canEdit() || !this.hasDraft(namespaces) ||
      (namespaces.includes(WEB_SETTINGS) && this.invalidWebLimits()) ||
      this.invalidIntegerFields(namespaces)) { return; }
    const pending: DesktopPluginEdit[] = [];
    const web = namespaces.includes(WEB_SETTINGS);
    this.feedbackScope = namespaces[0];
    this.problem = '';
    if (web) { this.webFailure = false; }
    const subagent = namespaces.includes(SUBAGENT_MODEL_SETTINGS) && this.subagentChanged() ? this.subagentDraft : undefined;
    if (subagent !== undefined) {
      if (this.subagentConflicted() || (subagent.enabled && subagent.routes.length === 0)) { return; }
      const defaultUnchanged = desktopSubagentSameRoute(this.currentSubagentDefault(), subagent.defaultRoute);
      pending.push({ namespace: SUBAGENT_MODEL_SETTINGS, field: 'enabled', value: subagent.enabled },
        { namespace: SUBAGENT_MODEL_SETTINGS, field: 'allowedModels', value: subagent.routes });
      // WebUI `subagent-model-selection-card-controller.ts:336-348`：默认路由未变时不发 defaultModel op；
      // 选“与父 Agent 相同”时发 unset。
      if (!defaultUnchanged) {
        const route = subagent.defaultRoute;
        pending.push({ namespace: SUBAGENT_MODEL_SETTINGS, field: 'defaultModel',
          value: route === undefined ? undefined : route as Object });
      }
    }
    for (const edit of this.edits.filter((item: DesktopPluginEdit): boolean => namespaces.includes(item.namespace))) {
      if (edit.field.endsWith('Billing') && desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), edit.field.slice(0, -7))) {
        this.problem = this.localized($r('app.string.desktop_plugin_settings_billing_locked'));
        return;
      }
      const value = this.normalized(edit);
      if (value === undefined) {
        this.problem = this.localized(this.invalidFieldMessage(edit.namespace, edit.field));
        return;
      }
      pending.push(value);
    }
    const key = namespaces.includes(WEB_SETTINGS) && this.keyDraftActive() ? this.keyDraft.trim() : '';
    const keyRef = this.keyRef;
    if (key && (!this.keyWritable || !keyRef || keyRef !== this.legacyRef())) { return; }
    this.saving = true;
    let problem: ResourceStr = '';
    let needsRefresh = false;
    let conflict = false;
    let failed = false;
    for (const ns of namespaces) {
      if (ns === WEB_SETTINGS && key) {
        const result = await host.call(CREDENTIALS_SET_ENDPOINT, { 'ref': keyRef, 'value': key });
        if (!this.active) { return; }
        if (!result.ok) {
          failed = true;
          problem = this.localized($r('app.string.desktop_plugin_settings_credential_save_failed'));
          break;
        }
        this.keyDraft = '';
      }
      const ops = desktopPluginPathOps(pending, ns);
      const document = this.document(ns);
      if (ops.length === 0) { continue; }
      if (document === undefined) {
        failed = true;
        problem = this.localized($r('app.string.desktop_plugin_settings_unavailable'));
        break;
      }
      const result = await host.call(SETTINGS_MUTATE_ENDPOINT, { 'ns': ns, 'expectedRevision': document.revision, 'ops': ops });
      if (!this.active) { return; }
      if (!result.ok) {
        failed = true;
        conflict = result.error?.code === SETTINGS_CONFLICT;
        needsRefresh = needsRefresh || conflict;
        // F-04：WebUI `SettingsForm.tsx:61-62` 非 Web 卡统一显示本地化 `saveFailed` 固定句，不透出 Host 原文。
        problem = $r('app.string.desktop_plugin_settings_save_failed');
        break;
      }
      const saved = readDesktopPluginDocument(result.value);
      if (saved === undefined || saved.id !== ns) {
        needsRefresh = true;
      } else {
        const documents = this.configuration.documents.map((row: DesktopPluginDocument): DesktopPluginDocument =>
          row.id === ns ? saved : row);
        this.configuration = { writable: this.configuration.writable, documents: documents };
      }
      this.edits = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.namespace !== ns);
      if (ns === SUBAGENT_MODEL_SETTINGS) { this.subagentDraft = undefined; }
    }
    const read = !needsRefresh || await this.readConfiguration();
    if (!this.active) { return; }
    this.saving = false;
    if (web) { this.webFailure = failed; }
    if (read) {
      if (web) {
        // SettingsForm puts one localized failure line beside the Save button and
        // leaves the staged values in place for correction; a successful save
        // keeps the existing top-of-page status.
        this.problem = failed ? '' : this.localized($r('app.string.desktop_timeline_saved'));
      } else {
        if (conflict) {
          this.problem = $r('app.string.desktop_plugin_settings_saved_refresh');
        } else if (typeof problem === 'string') {
          this.problem = problem !== '' ? problem : this.localized($r('app.string.desktop_timeline_saved'));
        } else {
          this.problem = problem;
        }
      }
    }
    if (web) { this.loadCredential(); }
  }

  private providerPickerItems(capability: string, field: string): DesktopProviderPickerOption[] {
    const items: DesktopProviderPickerOption[] = [];
    if (this.providerAllowsAutomatic(field)) {
      items.push({ id: '', label: desktopWebProviderAutomatic(this.resolvedLocale) });
    }
    const registered = desktopWebProviders(this.providers, capability);
    const locale = this.resolvedLocale;
    for (const row of registered) {
      items.push({ id: row.id, label: desktopWebProviderLabel(row.id, row.title, locale) });
    }
    const selected = this.field(WEB_SETTINGS, field);
    if (selected && !registered.some((row: DesktopWebProvider): boolean => row.id === selected)) {
      items.push({ id: selected, label: this.providerName(capability, field) });
    }
    return items;
  }

  private providerButtonId(field: string): string {
    return 'pluginSetting-' + field;
  }

  private providerOptionId(picker: DesktopProviderPicker, index: number): string {
    return PROVIDER_OPTION_ID + '-' + picker.id + '-' + index;
  }

  private requestProviderFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private toggleProviderPicker(capability: string, field: string, keyboard: boolean): boolean {
    const picker = this.providerPicker;
    if (picker !== undefined) { return this.closeProviderPicker(picker, keyboard); }
    if (!this.canChooseWebProvider()) { return false; }
    const items = this.providerPickerItems(capability, field);
    if (items.length === 0) { return false; }
    this.providerPicker = { id: ++this.providerPickerId, field: field, locale: this.resolvedLocale, host: this.host,
      items: items, keyboardActive: false, returnFocus: false };
    this.providerPickerOpen = true;
    return true;
  }

  private isProviderPickerCurrent(picker: DesktopProviderPicker): boolean {
    return this.providerPicker === picker && this.providerPickerOpen && picker.host === this.host &&
      this.canChooseWebProvider();
  }

  private focusFirstProvider(picker: DesktopProviderPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      const first = picker.items[0];
      if (!this.isProviderPickerCurrent(picker) || picker.keyboardActive || first === undefined) { return; }
      if (!this.requestProviderFocus(this.providerOptionId(picker, 0))) {
        if (attempt < 2) { this.focusFirstProvider(picker, attempt + 1); }
        return;
      }
      // Keep ArkUI from using the first direction key only to activate the focus scope.
      try {
        this.getUIContext().getFocusController().activate(true, false);
        picker.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private restoreProviderButton(picker: DesktopProviderPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!picker.returnFocus || this.providerPickerId !== picker.id || this.providerPicker !== undefined ||
        picker.host !== this.host || !this.canChooseWebProvider()) { return; }
      if (!this.requestProviderFocus(this.providerButtonId(picker.field)) && attempt < 2) {
        this.restoreProviderButton(picker, attempt + 1);
      }
    }));
  }

  private releaseProviderKeyboard(picker: DesktopProviderPicker, active: boolean): void {
    if (!picker.keyboardActive) { return; }
    picker.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(active, true); } catch (_) {}
  }

  private closeProviderPicker(picker: DesktopProviderPicker, returnFocus: boolean): boolean {
    if (!this.isProviderPickerCurrent(picker)) { return false; }
    picker.returnFocus = returnFocus;
    this.providerPickerOpen = false;
    return true;
  }

  private finishProviderPicker(picker: DesktopProviderPicker): void {
    if (this.providerPicker !== picker) { return; }
    const returnFocus = picker.returnFocus && picker.host === this.host && this.canChooseWebProvider();
    this.providerPicker = undefined;
    this.providerPickerOpen = false;
    this.releaseProviderKeyboard(picker, returnFocus);
    if (returnFocus) { this.restoreProviderButton(picker, 0); }
  }

  private cancelProviderPicker(): void {
    this.providerPickerId++;
    const picker = this.providerPicker;
    this.providerPicker = undefined;
    this.providerPickerOpen = false;
    if (picker !== undefined) { this.releaseProviderKeyboard(picker, false); }
  }

  /** Return focus to a provider trigger after its stale list was cancelled by a language change. */
  private focusProviderButton(field: string, keyboard: boolean, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.providerPicker !== undefined || !this.canChooseWebProvider()) { return; }
      if (!this.requestProviderFocus(this.providerButtonId(field))) {
        if (attempt < 2) { this.focusProviderButton(field, keyboard, attempt + 1); }
        return;
      }
      if (keyboard) {
        try { this.getUIContext().getFocusController().activate(true, false); } catch (_) {}
      }
    }));
  }

  private chooseProviderOption(picker: DesktopProviderPicker, id: string, keyboard: boolean): boolean {
    const option = picker.items.find((item: DesktopProviderPickerOption): boolean => item.id === id);
    if (option === undefined) { return false; }
    if (picker.locale !== this.resolvedLocale) {
      // Late callback from a list rendered in the previous language: dismiss it
      // without choosing, so a language change can never select an old value.
      return this.closeProviderPicker(picker, keyboard);
    }
    if (!this.closeProviderPicker(picker, keyboard)) { return false; }
    const selected = this.field(WEB_SETTINGS, picker.field);
    if (id === '') {
      if (this.providerAllowsAutomatic(picker.field) && selected) { this.choose(WEB_SETTINGS, picker.field, ''); }
    } else if (id !== selected && desktopWebProviders(this.providers, picker.field === SEARCH ? 'search' : 'fetch')
      .some((row: DesktopWebProvider): boolean => row.id === id)) {
      this.choose(WEB_SETTINGS, picker.field, id);
    }
    return true;
  }

  private plainProviderKey(event: KeyEvent, allowShift: boolean = false): boolean {
    return event.type === KeyType.Down && event.metaKey !== 1 && event.getModifierKeyState?.(['Ctrl']) !== true &&
      event.getModifierKeyState?.(['Alt']) !== true && (allowShift || event.getModifierKeyState?.(['Shift']) !== true);
  }

  private isAgentLoopParallelField(namespace: string, field: string): boolean {
    return this.scope === AGENT_LOOP_SETTINGS && namespace === AGENT_LOOP_SETTINGS &&
      field === 'maxParallelToolCalls';
  }

  private agentLoopParallelFieldFocus(namespace: string, field: string): FocusMovement | undefined {
    if (!this.isAgentLoopParallelField(namespace, field)) { return undefined; }
    // Leave the forward edge unspecified so native traversal past the input stays in place.
    return { forward: undefined, backward: DESKTOP_SETTINGS_BACK_ID };
  }

  private agentLoopParallelBackKey(event: KeyEvent, namespace: string, field: string): boolean {
    const target = this.agentLoopParallelFieldFocus(namespace, field)?.backward;
    if (!target || !this.agentLoopParallelInputFocused || event.keyCode !== KeyCode.KEYCODE_TAB ||
      event.getModifierKeyState?.(['Shift']) !== true || !this.plainProviderKey(event, true) ||
      !this.getUIContext().getFrameNodeById(target)) { return false; }
    const host = this.host;
    const scope = this.scope;
    // Transfer focus after pre-IME dispatch, which can otherwise keep the TextInput focused.
    setTimeout((): void => {
      if (!this.agentLoopParallelInputFocused || this.host !== host || this.scope !== scope ||
        this.agentLoopParallelFieldFocus(namespace, field)?.backward !== target) { return; }
      if (!this.requestProviderFocus(target)) {
        this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
          if (this.agentLoopParallelInputFocused && this.host === host && this.scope === scope &&
            this.agentLoopParallelFieldFocus(namespace, field)?.backward === target) {
            this.requestProviderFocus(target);
          }
        }));
      }
    }, 0);
    event.stopPropagation();
    return true;
  }

  private providerButtonKey(event: KeyEvent, capability: string, field: string): boolean {
    if (!this.plainProviderKey(event) ||
      (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_SPACE) ||
      !this.toggleProviderPicker(capability, field, true)) { return false; }
    event.stopPropagation();
    return true;
  }

  private providerOptionKey(event: KeyEvent, picker: DesktopProviderPicker, index: number): boolean {
    const item = picker.items[index];
    if (item === undefined) { return false; }
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainProviderKey(event, tab) || !this.isProviderPickerCurrent(picker)) { return false; }
    if (key === KeyCode.KEYCODE_ESCAPE || (tab && event.getModifierKeyState?.(['Shift']) === true)) {
      if (!this.closeProviderPicker(picker, true)) { return false; }
    } else if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE || tab) {
      if (!this.chooseProviderOption(picker, item.id, true)) { return false; }
    } else {
      const count = picker.items.length;
      let next = index;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { next = (index + count - 1) % count; }
      else if (key === KeyCode.KEYCODE_MOVE_HOME) { next = 0; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
      else { return false; }
      if (!this.requestProviderFocus(this.providerOptionId(picker, next))) { return false; }
    }
    event.stopPropagation();
    return true;
  }

  private providerPickerOptions(): CustomPopupOptions {
    const picker = this.providerPicker;
    const options: CustomPopupOptions = {
      builder: (): void => { this.ProviderPopup(picker); },
      placement: Placement.BottomLeft, targetSpace: 4, enableArrow: false, mask: false, autoCancel: true, focusable: true,
      systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (picker !== undefined && this.providerPicker === picker) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { picker.returnFocus = false; }
          else if (action.reason === DismissReason.PRESS_BACK && this.providerPickerOpen) { picker.returnFocus = true; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (picker === undefined || this.providerPicker !== picker) { return; }
        if (event.isVisible) { this.focusFirstProvider(picker, 0); }
        else { this.finishProviderPicker(picker); }
      }
    };
    return options;
  }

  private providerAllowsAutomatic(field: string): boolean {
    return getField(this.document(WEB_SETTINGS)?.base, field) === undefined;
  }

  private providerName(capability: string, field: string): ResourceStr {
    const selected = this.field(WEB_SETTINGS, field);
    if (!selected) { return desktopWebProviderAutomatic(this.resolvedLocale); }
    const provider = desktopWebProviders(this.providers, capability)
      .find((row: DesktopWebProvider): boolean => row.id === selected);
    if (provider !== undefined) {
      return desktopWebProviderLabel(provider.id, provider.title, this.resolvedLocale);
    }
    if (this.providers === undefined) {
      return desktopWebProviderLabel(selected, '', this.resolvedLocale);
    }
    return desktopWebProviderMissing(selected, '', this.resolvedLocale);
  }

  private automaticWebSearch(): boolean {
    return this.providerAllowsAutomatic(SEARCH) && this.field(WEB_SETTINGS, SEARCH) === '';
  }

  /** Fills one `%s` / `%1$s` placeholder from a raw string resource without parameterised getStringSync. */
  private fillResource(res: Resource, value: string): string {
    let raw = '';
    try {
      raw = this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
    } catch (error) {
      return value;
    }
    if (raw.includes('%1$s')) { return raw.replace('%1$s', value); }
    if (raw.includes('%s')) { return raw.replace('%s', value); }
    return raw + value;
  }

  /** WebUI `describe(section)`: selected provider's own registered description for the active language. */
  private providerDescription(capability: string, field: string): string {
    const selected = this.field(WEB_SETTINGS, field);
    if (!selected) { return ''; }
    return desktopWebProviderDescription(selected, this.providers, this.resolvedLocale);
  }

  private providerKind(capability: string, field: string): string {
    return desktopWebProviderKind(capability, this.field(WEB_SETTINGS, field), this.providers);
  }

  private showsPluginProviderHint(capability: string, field: string): boolean {
    return this.providerKind(capability, field) === 'plugin';
  }

  /** WebUI `legacyKeyHint`: `{ref}` is the legacy credential reference or its default. */
  private legacyKeyHint(): string {
    const ref = this.legacyRef() || 'DEEPSEEK_API_KEY';
    return this.fillResource($r('app.string.desktop_web_legacy_key_hint'), ref);
  }

  private showsWebSearchGuide(): boolean {
    return this.automaticWebSearch() || (this.field(WEB_SETTINGS, SEARCH) === WEB_SEARCH_API &&
      (this.providers === undefined || desktopWebProviders(this.providers, 'search')
        .some((provider: DesktopWebProvider): boolean => provider.id === WEB_SEARCH_API)));
  }

  private openWebSearchGuide(): void {
    if (!this.active || !this.showsWebSearchGuide()) { return; }
    const destination = this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_web_search_guide_url').id) ?? '';
    if (destination) { openExternalUrl(destination); }
  }

  private billingChoices(capability: string): MenuElement[] {
    const field = capability + 'Billing';
    return ['auto', 'account', 'api-key'].map((mode: string): MenuElement => ({
      value: this.billingLabel(mode), action: (): void => {
        const current = this.field(WEB_API_SETTINGS, field) || 'auto';
        if (this.canEdit() && current !== mode && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability)) {
          this.choose(WEB_API_SETTINGS, field, mode, 'auto');
        }
      }
    }));
  }

  private billingLabel(mode: string): Resource {
    if (mode === 'account') { return $r('app.string.desktop_web_billing_account'); }
    if (mode === 'api-key') { return $r('app.string.desktop_web_billing_api_key'); }
    return $r('app.string.desktop_web_billing_auto');
  }

  private billingHint(mode: string): Resource {
    if (mode === 'account') { return $r('app.string.desktop_web_billing_account_hint'); }
    if (mode === 'api-key') { return $r('app.string.desktop_web_billing_api_key_hint'); }
    return $r('app.string.desktop_web_billing_auto_hint');
  }

  private billingOverrideFields(capability: string): string {
    const separator = this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_web_billing_separator').id) ??
      this.localized($r('app.string.desktop_plugin_settings_separator'));
    return desktopPluginBillingOverrides(this.document(WEB_API_SETTINGS), capability).join(separator);
  }

  @Builder
  private LimitExplanation(field: string) {
    // WebUI fields.module.css:73-86 `.help`：12/1.6 secondary，padding-top 10；说明内联在字段内。
    Column({ space: 8 }) {
      if (field === 'maxDepth') {
        Text($r('app.string.desktop_plugin_settings_limit_max_depth')).fontSize(Fs.CAPTION)
          .lineHeight(SETTINGS_HELP_LINE).fontColor($r('app.color.desktop_surface_label_secondary')).width('100%')
        Text($r('app.string.desktop_plugin_settings_limit_max_depth_values')).fontSize(Fs.CAPTION)
          .lineHeight(SETTINGS_HELP_LINE).fontColor($r('app.color.desktop_surface_label_secondary')).width('100%')
        Text($r('app.string.desktop_plugin_settings_limit_tool_override')).fontSize(Fs.CAPTION)
          .lineHeight(SETTINGS_HELP_LINE).fontColor($r('app.color.desktop_surface_label_secondary')).width('100%')
      } else {
        Text($r('app.string.desktop_plugin_settings_limit_max_active')).fontSize(Fs.CAPTION)
          .lineHeight(SETTINGS_HELP_LINE).fontColor($r('app.color.desktop_surface_label_secondary')).width('100%')
      }
    }.width('100%').padding({ top: 10 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private LimitHelp(field: string, label: ResourceStr) {
    Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.dsh_question_outline')).width(12).height(12).supportSvg2(true)
        .colorFilter(this.helpHoverField === field || this.subagentHelp === field ?
          $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))
        .accessibilityLevel('no')
    // WebUI `fields.module.css:41-71` `.helpButton`：24×24、radius-sm(8)、12px 图标、常态 label-tertiary；
    // hover / aria-expanded 图标 label-secondary（bg-layer-4 在随包主题未定义，不铺底）；帮助正文内联在字段内。
    }.width(24).height(24).padding(0).borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText($r('app.string.desktop_plugin_settings_help_label',
        typeof label === 'string' ? label : this.localized(label)))
      .key('pluginSettingHelp-' + field)
      .onClick((): void => { this.subagentHelp = this.subagentHelp === field ? '' : field; })
      .onHover((hovered: boolean): void => {
        if (hovered) { this.helpHoverField = field; }
        else if (this.helpHoverField === field) { this.helpHoverField = ''; }
      }).hoverEffect(HoverEffect.None)
  }

  private resetFieldKey(namespace: string, field: string): string {
    return namespace + '|' + field;
  }

  private fieldFocused(namespace: string, field: string): boolean {
    return this.canEdit() && this.focusedFieldKey === this.resetFieldKey(namespace, field);
  }

  private fieldBorderColor(namespace: string, field: string): ResourceColor {
    if (this.invalidWebLimit(namespace, field) || this.invalidIntegerField(namespace, field)) {
      return $r('app.color.desktop_state_error_primary');
    }
    if (this.fieldFocused(namespace, field)) {
      return $r('app.color.desktop_state_business_primary');
    }
    return $r('app.color.desktop_hairline_l4');
  }

  /** WebUI `fields.tsx`：字段非法时只显示内联错误文案，替换提示与生效值；aria-describedby 也指向该错误。 */
  private fieldInvalidText(namespace: string, field: string): string {
    if (!this.invalidWebLimit(namespace, field) && !this.invalidIntegerField(namespace, field)) { return ''; }
    return this.localized(this.invalidFieldMessage(namespace, field));
  }

  @Builder
  private Field(namespace: string, field: string, label: ResourceStr, number: boolean = true,
    topDivider: boolean = false, hint?: Resource, hintValue?: string, ariaLabel?: string) {
    // WebUI 的表单字段是「label 13/500 → gap 6 → 控件 34 高、13 号、圆角 12」，
    // 说明 12/1.6（dsh-client-ui-primitives/src/settings-form/fields.module.css 的 .field/.label/.help/.input）。
    // 字段自身还有上下各 12 的呼吸（同文件 :3 的 .field: padding 12px 0），
    // 相邻字段之间是一条 0.5 的上边线（同文件 :10 的 `.field + .field{border-top:0.5px}`）——
    // 后者只由调用侧给「非首个字段」打开（topDivider），免得首个字段头上多一条线。
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        // WebUI `fields.module.css:29-39` `.labelGroup`：标签与帮助钮间距 4，徽章/重置仍与标签组差 8。
        Row({ space: 4 }) {
          Text(label).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
            .lineHeight(Fs.COMPACT * Lh.BODY).fontColor($r('sys.color.font_primary'))
          if (namespace === SUBAGENT_SETTINGS) { this.LimitHelp(field, label) }
        }.layoutWeight(1)
        if (this.overridden(namespace, field)) {
          // WebUI 字段覆写标签用 Tag tone="neutral"（Tag.module.css:7 药丸 999px；settings-form/fields.tsx:82）。
          Text($r('app.string.desktop_shell_settings_overridden')).key('pluginSettingOverridden-' + field)
            // WebUI `Tag.module.css:4-14,26-29`：11/17/500、padding 1/8、neutral 底 = bg-module-platform。
            .fontSize(11).lineHeight(17).fontWeight(FontWeight.Medium) // token-exempt: Tag 11/17/500
            .fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.composer_selector_fill'))
            .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
        }
        if (this.overridden(namespace, field)) {
          // WebUI `fields.module.css:94-113` `.reset`：12/18、label-secondary、透明底，仅启用态 hover 变 label-primary，
          // `:disabled` 只改 cursor（不降透明度、不变字色）；ArkUI Button 禁用默认 0.4 需显式还原。
          // 透明底 + HoverEffect.None + stateEffect(false)：hover 只由 onHover 改字色，不叠系统灰底/按压材质。
          Button($r('app.string.desktop_shell_settings_reset'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .fontSize(Fs.CAPTION).enabled(this.canEdit())
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontColor(this.canEdit() && this.resetHoverField === this.resetFieldKey(namespace, field) ?
              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
            .opacity(1)
            .backgroundColor(Color.Transparent).stateEffect(false)
            .key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)
            .onHover((hovered: boolean): void => {
              const key = this.resetFieldKey(namespace, field);
              if (hovered && this.canEdit()) { this.resetHoverField = key; }
              else if (this.resetHoverField === key) { this.resetHoverField = ''; }
            })
        }
      }.width('100%')
      TextInput({ text: this.field(namespace, field),
        placeholder: '' })
        .key('pluginSetting-' + field)
        .id(this.isAgentLoopParallelField(namespace, field) ? DESKTOP_AGENT_LOOP_PARALLEL_INPUT_ID : 'pluginSetting-' + field)
        .nextFocus(this.agentLoopParallelFieldFocus(namespace, field))
        // WebUI `fields.module.css:115-139` `.input`：0.5px idle `border-l4`、可编辑聚焦 `state-business-primary`、
        // `aria-invalid` 严格优先 `state-error-primary`；disabled 文字 `label-tertiary`，无 hover 边框/outline。
        .width('100%').height(34).fontSize(Fs.COMPACT).borderRadius(Radius.M).padding({ left: 12, right: 12 })
        .fontColor(this.canEdit() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.fieldBorderColor(namespace, field) })
        .backgroundColor($r('app.color.desktop_surface_layer3'))
        .enabled(this.canEdit())
        .accessibilityText(ariaLabel)
        .accessibilityDescription(this.fieldInvalidText(namespace, field) !== '' ?
          this.fieldInvalidText(namespace, field) : hintValue)
        .type((namespace === BASH_SETTINGS || namespace === PWSH_SETTINGS) &&
          (field === 'timeoutMs' || field === 'maxOutputBytes') ?
          InputType.NUMBER_DECIMAL : (number ? InputType.Number : InputType.Normal))
        .onChange((text: string): void => {
          if (text !== this.field(namespace, field)) { this.stage(namespace, field, text); }
        })
        .onFocus((): void => {
          if (this.canEdit()) { this.focusedFieldKey = this.resetFieldKey(namespace, field); }
          if (this.isAgentLoopParallelField(namespace, field)) { this.agentLoopParallelInputFocused = true; }
        })
        .onBlur((): void => {
          if (this.focusedFieldKey === this.resetFieldKey(namespace, field)) { this.focusedFieldKey = ''; }
          if (this.isAgentLoopParallelField(namespace, field)) { this.agentLoopParallelInputFocused = false; }
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.agentLoopParallelBackKey(event, namespace, field))
      if (this.fieldInvalidText(namespace, field) !== '') {
        // WebUI `fields.module.css` `.error`：非法时替换 hint，且不再显示生效值行。
        Text(this.fieldInvalidText(namespace, field))
          .key('pluginSettingInvalid-' + field).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: fields.module.css .error 12/18
          .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
      } else {
        if (hint !== undefined) {
          // WebUI `fields.module.css:148-153` `.hint`：12/1.5（18）、`label-tertiary` 墨色。
          Text(hint).key('pluginSettingFieldHint-' + field).fontSize(Fs.CAPTION).lineHeight(18).width('100%')
            .fontColor($r('sys.color.font_tertiary'))
        }
        if (hintValue !== undefined && hintValue !== '') {
          Text(hintValue).key('pluginSettingFieldHintText-' + field).fontSize(Fs.CAPTION).lineHeight(18).width('100%') // token-exempt: .hint 12/18
            .fontColor($r('sys.color.font_tertiary'))
        }
      }
      if (namespace === SUBAGENT_SETTINGS && this.subagentHelp === field) {
        this.LimitExplanation(field)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .padding({ top: 12, bottom: 12 })
      // WebUI `fields.module.css:10-12` `.field + .field{border-top:0.5px solid var(--dsw-alias-border-l2)}`；
      // l2 的亮/暗是 rgba(0,0,0,0.1) / rgba(255,255,255,0.12)（design-platform.css:200/:355）。原先借
      // `workspace_border`，暗档落成 l4 强度（alpha 0.20）比 WebUI 重一档（PLUGIN-03）。
      .border({ width: { top: topDivider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
  }

  private canSaveScope(namespaces: string[]): boolean {
    return this.canEdit() && this.hasDraft(namespaces) &&
      (!namespaces.includes(WEB_SETTINGS) || !this.invalidWebLimits()) &&
      !this.invalidIntegerFields(namespaces);
  }

  private canSaveSubagent(): boolean {
    return this.canEdit() && this.hasDraft(SUBAGENT_SCOPE) && !this.subagentConflicted() &&
      !this.invalidIntegerFields(SUBAGENT_SCOPE) &&
      (!this.subagentAuthorization().enabled || this.subagentAuthorization().routes.length > 0);
  }

  private canSaveWorktree(): boolean {
    return this.canEdit() && this.hasDraft([WORKTREE_SETTINGS]);
  }

  @Builder
  private Save(namespaces: string[], key: string, failure: boolean) {
    Row({ space: 8 }) {
      if (failure) {
        Text(desktopWebSearchCopy('saveFailed', this.resolvedLocale)).key('pluginSettingWebSaveFailed')
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
      } else {
        Blank()
      }
      // WebUI `SettingsForm.module.css:16-21` `.save`：md 主按钮（高 32、14 横内距、md 圆角、13/1.5、
      // label-primary 底 / bg-layer-3 字，禁用 opacity .4）。同 DesktopCotTranslationSettings。
      Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key(key)
        .height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)
        .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))
        .backgroundColor($r('app.color.desktop_surface_label_primary'))
        .enabled(this.canSaveScope(namespaces)).opacity(this.canSaveScope(namespaces) ? 1 : 0.4)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .hoverEffect(HoverEffect.None)
        .onClick((): void => { this.save(namespaces); })
    // WebUI `SettingsForm.module.css:16-21` `.footer`：gap 8 + padding-top 16。
    }.width('100%').alignItems(VerticalAlign.Center).padding({ top: Sp.L })
  }

  @Builder
  private ProviderPopup(picker: DesktopProviderPicker | undefined) {
    Menu() {
      if (picker !== undefined) {
        ForEach(picker.items, (item: DesktopProviderPickerOption, index: number): void => {
          MenuItem({ content: item.label,
            endIcon: item.id === this.field(WEB_SETTINGS, picker.field) ? $r('app.media.dsh_dock_check') : undefined })
            .id(this.providerOptionId(picker, index))
            .key(this.providerOptionId(picker, index))
            .defaultFocus(index === 0)
            .onKeyPreIme((event: KeyEvent): boolean => this.providerOptionKey(event, picker, index))
            .onChange((): void => { this.chooseProviderOption(picker, item.id, false); })
        }, (item: DesktopProviderPickerOption): string => item.id)
      }
    }.id('desktopPluginProviderMenu')
  }

  @Builder
  private Provider(capability: string, field: string, title: ResourceStr, sectionGap: boolean = false) {
    Column({ space: 6 }) {
      Text(title).fontSize(14).lineHeight(20).fontWeight(FontWeight.Medium).width('100%') // token-exempt: WebUI .sectionTitle 14/20/500
        .margin({ bottom: 2 }) // 标题至选择器 8，后续说明间距保持 6。
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: Sp.M }) {
          Text(this.providerName(capability, field)).fontSize(Fs.COMPACT).layoutWeight(1)
            .fontColor(this.canChooseWebProvider() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('sys.color.font_tertiary'))
            .draggable(false).accessibilityLevel('no')
        }.width('100%')
      // WebSearchCard.module.css:35-65 `.selector`：`bg-layer-3` 底色 + 0.5px `border-l4` 描边；
      // hover 用 `interactive-bg-hover`，focus-visible 边框 state-business-primary，禁用文字 `label-tertiary`，chevron 恒为 `label-tertiary`。
      }.width('100%').height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.providerFocusField === field && this.canChooseWebProvider() ?
          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .backgroundColor(this.providerHoverField === field && this.canChooseWebProvider() ?
          $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))
        .accessibilityText(this.localized(title)).accessibilityDescription(this.localized(this.providerName(capability, field)))
        .key(this.providerButtonId(field)).id(this.providerButtonId(field)).enabled(this.canChooseWebProvider())
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onHover((hovered: boolean): void => {
          if (hovered && this.canChooseWebProvider()) { this.providerHoverField = field; }
          else if (this.providerHoverField === field) { this.providerHoverField = ''; }
        })
        .onFocus((): void => {
          if (this.canChooseWebProvider()) { this.providerFocusField = field; }
        })
        .onBlur((): void => {
          if (this.providerFocusField === field) { this.providerFocusField = ''; }
        })
        .onClick((): void => { this.toggleProviderPicker(capability, field, false); })
        .onKeyPreIme((event: KeyEvent): boolean => this.providerButtonKey(event, capability, field))
        .bindPopup(this.providerPickerOpen && this.providerPicker?.field === field, this.providerPickerOptions()).hoverEffect(HoverEffect.None).type(ButtonType.Normal).fontSize(Fs.SECONDARY)
      if (capability === 'search' && this.automaticWebSearch()) {
        Text($r('app.string.desktop_web_search_automatic_hint')).key('pluginSettingWebSearchAutomaticHint')
          .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_tertiary')).width('100%')
      } else if (this.providerDescription(capability, field) !== '') {
        // WebUI `describe(section)`：选中提供方自带的说明（空译文不显示）。
        Text(this.providerDescription(capability, field)).key('pluginSettingWebProviderDescription-' + field)
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary')).width('100%') // token-exempt: .hint 12/18
      }
      if (capability === 'search' && this.showsWebSearchGuide()) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.CAPTION).lineHeight(18)
            // WebUI `WebSearchCard.module.css:141-148` `.link` 在 `.hint`（12/1.5）内继承 12/18，颜色 alias-link = #4176E6/#7AAAFF。
            .fontColor($r('app.color.desktop_state_business_primary'))
            .decoration({ type: this.searchGuideHovered ? TextDecorationType.Underline : TextDecorationType.None })
        }.key('pluginSettingWebSearchGuide').height(18).padding(0).backgroundColor(Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityRole(AccessibilityRoleType.HYPERLINK).onHover((hovered: boolean): void => { this.searchGuideHovered = hovered; })
          .onClick((): void => { this.openWebSearchGuide(); }).hoverEffect(HoverEffect.None)
      }
      if (this.showsPluginProviderHint(capability, field)) {
        // WebUI `WebSearchCard.tsx:93-96,122`：插件自带的提供方提示到它自己的设置里配置。
        Text($r('app.string.desktop_web_plugin_provider_hint')).key('pluginSettingWebPluginProviderHint-' + field)
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary')).width('100%') // token-exempt: .hint 12/18
      }
      if (this.providerFailure) {
        Row({ space: 12 }) {
          Text($r('app.string.desktop_web_provider_read_failed')).key('pluginSettingProviderFailure-' + field)
            .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
          Button($r('app.string.desktop_web_provider_retry'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('pluginSettingProviderRetry-' + field).height(28).padding({ left: 10, right: 10 })
            .borderRadius(Radius.S).fontSize(Fs.CAPTION)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(!this.saving)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontColor($r('app.color.desktop_surface_label_primary')).backgroundColor(Color.Transparent)
            .opacity(this.saving ? 0.4 : 1)
            .onClick((): void => { this.readProviders(); }).hoverEffect(HoverEffect.Auto)
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      // WebSearchCard.tsx 把标题放在 ProviderSelect 的 .field 外。
      // WebSearchCard.module.css 的 .sectionTitle 没有上边距。
      // .field 仅在末尾留 12，开头的 8 已由标题和控件之间的距离给出。
      // .section + .section 的 32 独立于前一节下方是否有面板。
      .padding({ bottom: 12 }).margin({ top: sectionGap ? 32 : 0 })
  }

  @Builder
  private Billing(capability: string, topDivider: boolean = false) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_web_billing')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
          .lineHeight(Fs.COMPACT * Lh.BODY).layoutWeight(1)
        if (desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability)) {
          Text($r('app.string.desktop_web_billing_override', this.billingOverrideFields(capability)))
            // WebUI 用 Tag tone="neutral"（WebSearchCard.tsx:240-243；Tag.module.css:4-14,26-29）：
            // 11/17/500、padding 1/8、底 = bg-module-platform。
            .key('pluginSettingBillingOverride-' + capability).fontSize(11).lineHeight(17) // token-exempt: Tag 11/17/500
            .fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_secondary')).padding({ left: 8, right: 8, top: 1, bottom: 1 })
            .backgroundColor($r('app.color.composer_selector_fill')).borderRadius(Radius.PILL)
        }
      }.width('100%')
      Row({ space: 8 }) {
        Button(this.billingLabel(this.field(WEB_API_SETTINGS, capability + 'Billing')), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('pluginSetting-' + capability + 'Billing')
          // F11（R50-2）：与同页 Provider 选择器同规格——h34 / padding12 / r12(MD) / 0.5 border-l4 /
          // bg-layer-3，hover 自绘 desktop_surface_hover 洗色；去 systemMaterial 覆盖与旧 r8 孤例。
          .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
          .borderColor(this.billingFocusField === capability && this.canEdit() &&
            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?
            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4'))
          .backgroundColor(this.billingHoverField === capability && this.canEdit() &&
            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?
            $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))
          .enabled(this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => {
            const editable = this.canEdit() &&
              !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability);
            if (hovered && editable) { this.billingHoverField = capability; }
            else if (this.billingHoverField === capability) { this.billingHoverField = ''; }
          })
          .onFocus((): void => {
            if (this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability)) {
              this.billingFocusField = capability;
            }
          })
          .onBlur((): void => {
            if (this.billingFocusField === capability) { this.billingFocusField = ''; }
          })
          .bindMenu(this.billingChoices(capability), desktopMenuOptions(Placement.BottomLeft))
          .hoverEffect(HoverEffect.None).type(ButtonType.Normal).fontSize(Fs.COMPACT).width('100%')
        if (desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) &&
          this.foundEdit(WEB_API_SETTINGS, capability + 'Billing') !== undefined) {
          Button($r('app.string.desktop_plugin_settings_revert'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontSize(Fs.CAPTION)
            .fontColor(this.billingRevertHoverField === capability ?
              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
            .opacity(1)
            .backgroundColor(Color.Transparent).stateEffect(false)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.billingRevertHoverField = capability; }
              else if (this.billingRevertHoverField === capability) { this.billingRevertHoverField = ''; }
            })
            .onClick((): void => {
              this.stage(WEB_API_SETTINGS, capability + 'Billing',
                desktopPluginField(this.document(WEB_API_SETTINGS), capability + 'Billing'));
            }).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)
        }
      }.width('100%')
      // 同 `.hint`：12/1.5（18）、`label-tertiary`（fields.module.css:148-153）。
      Text(this.billingHint(this.field(WEB_API_SETTINGS, capability + 'Billing')))
        .key('pluginSettingBillingHint-' + capability).fontSize(Fs.CAPTION).lineHeight(18).width('100%')
        .fontColor($r('sys.color.font_tertiary'))
    }.width('100%').alignItems(HorizontalAlign.Start)
      // 与 Provider 同理：Billing 与 Field 同级，补回 `.field` 的上下 12 呼吸
      // （dsh-client-ui-primitives/src/settings-form/fields.module.css:3）。
      .padding({ top: 12, bottom: 12 })
      .border({ width: { top: topDivider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
  }

  @Builder
  private WebCard() {
    // A2-L4 的收尾（D:/Temp/dshm-alignment/a2-settings.md:137-143）：WebUI 字段自己带
    // `.field{padding:12px 0}`、相邻字段只差一条 0.5 分隔线（dsh-client-ui-primitives/
    // src/settings-form/fields.module.css:3、:10），字段之间没有额外 gap。
    // Field() 上一批已加 12/12 padding（本文件:869），这里把卡片根列从 12 降到 0，
    // 否则相邻字段会叠成 12(根 gap)+12(下 padding)+12(上 padding)=36 的可视空白。
    Column({ space: 0 }) {
      if (!this.scope) {
        Text($r('app.string.desktop_plugin_settings_web_title')).fontSize(DESKTOP_TYPE_TABLE)
          .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium).width('100%')
      }
      if (!this.configuration.writable) { this.ReadOnlyNotice('web') }
      this.Provider('search', SEARCH, $r('app.string.desktop_plugin_settings_web_search_provider'))
      if (this.providerKind('search', SEARCH) === 'deepseek' && this.document(WEB_API_SETTINGS) !== undefined) {
        // WebUI `WebSearchCard.tsx:97-106` `.panel`：count 在上、billing 在下，灰底面板（bg-module-platform）。
        Column({ space: 0 }) {
          this.Field(WEB_API_SETTINGS, 'count', $r('app.string.desktop_web_count'), true, false, undefined,
            this.fillResource($r('app.string.desktop_web_count_hint'), '').trim(),
            this.localized($r('app.string.desktop_web_count')))
          this.Billing('search', true)
        }.key('pluginSettingWebSearchPanel').width('100%').alignItems(HorizontalAlign.Start)
          .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
          .padding({ left: 16, right: 16 })
      } else if (this.providerKind('search', SEARCH) === 'legacy' && this.legacyRef()) {
        Column({ space: 0 }) {
          Column({ space: 6 }) {
            Row({ space: 8 }) {
              Text($r('app.string.desktop_web_credential')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
              Text(this.keyStatus).key('pluginSettingLegacyKeyStatus').fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
            }.width('100%')
            TextInput({ text: this.keyDraft, placeholder: $r('app.string.desktop_plugin_settings_api_key_placeholder') })
              .key('pluginSetting-legacyApiKey')
              .width('100%').height(34).fontSize(Fs.COMPACT).borderRadius(Radius.M).padding({ left: 12, right: 12 })
              .border({ width: DESKTOP_HAIRLINE_BORDER,
                color: this.legacyKeyFocused && !this.saving && this.keyWritable ?
                  $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
              .backgroundColor($r('app.color.desktop_surface_layer3'))
              .fontColor(!this.saving && this.keyWritable ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
              .placeholderColor($r('sys.color.font_tertiary'))
              .type(InputType.Password).showPasswordIcon(false)
              // WebUI `WebSearchCard.tsx:114-123`：凭据域独立于只读设置文档，只受密钥自身可写性与保存中约束。
              .enabled(!this.saving && this.keyWritable)
              .onFocus((): void => {
                if (!this.saving && this.keyWritable) { this.legacyKeyFocused = true; }
              })
              .onBlur((): void => { this.legacyKeyFocused = false; })
              .accessibilityText(this.localized($r('app.string.desktop_web_credential')) + '. ' + this.keyStatus)
              .accessibilityDescription(this.legacyKeyHint())
              .onChange((value: string): void => {
                this.keyDraft = value;
                this.webFailure = false;
              })
            Text(this.legacyKeyHint()).key('pluginSettingLegacyKeyHint')
              .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary')).width('100%') // token-exempt: .hint 12/18
          }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12, bottom: 12 })
          this.Field(WEB_LEGACY_SETTINGS, 'baseURL', $r('app.string.desktop_web_base_url'), false, true, undefined,
            this.fillResource($r('app.string.desktop_web_base_url_hint'), '/messages').trim(),
            this.localized($r('app.string.desktop_web_base_url')))
          this.Field(WEB_LEGACY_SETTINGS, 'maxUses', $r('app.string.desktop_plugin_settings_max_uses'), true, true, undefined,
            this.localized($r('app.string.desktop_web_max_uses_hint')),
            this.localized($r('app.string.desktop_plugin_settings_max_uses')))
        }.key('pluginSettingWebLegacyPanel').width('100%').alignItems(HorizontalAlign.Start)
          .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
          .padding({ left: 16, right: 16 })
      }
      this.Provider('fetch', FETCH, $r('app.string.desktop_plugin_settings_web_fetch_provider'), true)
      if (this.field(WEB_SETTINGS, FETCH) === WEB_FETCH_API && this.document(WEB_API_SETTINGS) !== undefined) {
        Column({ space: 0 }) {
          this.Billing('fetch', false)
        }.key('pluginSettingWebFetchPanel').width('100%').alignItems(HorizontalAlign.Start)
          .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
          .padding({ left: 16, right: 16 })
      }
      this.Save(WEB_SCOPE, 'pluginSettingsSave-web', this.webFailure)
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(DESKTOP_RADIUS_XL)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private ShellCard(namespace: string) {
    // 同 WebCard：卡片根列 12→0，字段间距交给 Field() 自己的 12/12 padding
    // （A2-L4 / fields.module.css:3、:10；padding 见本文件:869-870）。
    Column({ space: 0 }) {
      if (!this.scope) {
        Text($r('app.string.desktop_shell_settings_title')).fontSize(DESKTOP_TYPE_TABLE)
          .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium).width('100%')
      }
      if (!this.configuration.writable) { this.ReadOnlyNotice(namespace) }
      this.Field(namespace, 'timeoutMs', $r('app.string.desktop_shell_settings_timeout'), true, false,
        $r('app.string.desktop_shell_settings_timeout_hint'))
      this.Field(namespace, 'maxOutputBytes', $r('app.string.desktop_shell_settings_output'), true, true,
        $r('app.string.desktop_shell_settings_output_hint'))
      this.Save([namespace], 'pluginSettingsSave-shell', false)
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(DESKTOP_RADIUS_XL)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private CatalogFeedback() {
    // WebUI `SubagentModelSelectionFields.tsx:99-118` `catalogFeedback`：加载/失败重试/部分失败。
    if (this.catalogStatus === 'loading') {
      Text($r('app.string.desktop_plugin_settings_catalog_loading')).key('pluginSettingCatalogLoading')
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))
    }
    if (this.catalogStatus === 'error') {
      Row({ space: 12 }) {
        Text($r('app.string.desktop_plugin_settings_catalog_failed')).key('pluginSettingCatalogFailed')
          .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary')).flexGrow(1)
        Button($r('app.string.desktop_web_provider_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('pluginSettingCatalogRetry').enabled(!this.saving)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .height(18).padding(0).borderRadius(Radius.XS).fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_action_fill')).backgroundColor(Color.Transparent).stateEffect(false)
          .opacity(this.saving ? 0.4 : 1)
          .onClick((): void => { this.loadCatalog(); }).hoverEffect(HoverEffect.None)
      }
    }
    if (this.catalogPartial) {
      Text($r('app.string.desktop_plugin_settings_catalog_partial')).key('pluginSettingCatalogPartial')
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))
    }
  }

  @Builder
  private SubagentModels() {
    Column({ space: 10 }) {
      Text($r('app.string.desktop_plugin_settings_model_selection')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(600)
      // WebUI `SubagentModelSelectionFields.tsx:126-147`：默认模型下拉始终展示（不随开关显隐）。
      Row({ space: 16 }) {
        Column({ space: 6 }) {
          Text($r('app.string.desktop_plugin_settings_subagent_default_model')).fontSize(Fs.COMPACT)
            .lineHeight(Fs.COMPACT * Lh.BODY)
          Text($r('app.string.desktop_plugin_settings_subagent_default_model_hint')).fontSize(Fs.CAPTION)
            .lineHeight(18).fontColor($r('sys.color.font_tertiary')).width('100%') // token-exempt: .hint 12/18
        }.alignItems(HorizontalAlign.Start).layoutWeight(1).padding({ top: 12, bottom: 12 })
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 8 }) {
            Text(this.defaultModelLabel()).fontSize(Fs.COMPACT).lineHeight(Fs.COMPACT * Lh.BODY).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              .fontColor(this.canEdit() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true) // token-exempt: chevron 12px
              .colorFilter(this.canEdit() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary')).draggable(false).accessibilityLevel('no')
          }
        }.key('pluginSetting-subagentDefaultModel').height(34).padding({ left: 12, right: 12 })
          .constraintSize({ maxWidth: '60%' }).borderRadius(Radius.M)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.defaultModelFocused && this.canEdit() ?
            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
          .backgroundColor(this.defaultModelHover && this.canEdit() ?
            $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))
          .enabled(this.canEdit())
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityDescription(this.localized(this.defaultModelLabel()))
          .bindMenu(this.defaultModelChoices(), desktopMenuOptions(Placement.BottomRight))
          .onHover((hovered: boolean): void => { this.defaultModelHover = hovered && this.canEdit(); })
          .onFocus((): void => { if (this.canEdit()) { this.defaultModelFocused = true; } })
          .onBlur((): void => { this.defaultModelFocused = false; })
          .hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }.width('100%').alignItems(VerticalAlign.Center)
      if (!this.subagentAuthorization().enabled) { this.CatalogFeedback() }
      Row({ space: 16 }) {
        Text($r('app.string.desktop_plugin_settings_allow_subagent_model')).fontSize(Fs.COMPACT)
          .lineHeight(Fs.COMPACT * Lh.BODY).fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.subagentAuthorization().enabled }).systemMaterial(controlMaterial())
          .key('pluginSetting-subagentModelToggle')
          .width(36).height(20).borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill'))
          .switchStyle(desktopGeneralSwitchStyle(this.subagentAuthorization().enabled))
          .opacity(this.canEdit() ? 1 : 0.5)
          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None)
          .accessibilityText($r('app.string.desktop_plugin_settings_allow_subagent_model'))
          .enabled(this.canEdit()).onChange((enabled: boolean): void => {
            const current = this.subagentAuthorization();
            if (this.canEdit() && current.enabled !== enabled) {
              this.stageSubagent(enabled, current.routes, current.defaultRoute);
            }
          })
      }.width('100%').alignItems(VerticalAlign.Top)
      Text(this.subagentAuthorization().enabled ? $r('app.string.desktop_plugin_settings_subagent_model_hint') :
        $r('app.string.desktop_plugin_settings_subagent_model_off'))
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))
      if (this.subagentAuthorization().enabled) {
        this.CatalogFeedback()
        if (this.subagentGroups().length > 0) {
          // WebUI `SubagentModelSelectionFields.module.css:53-124`：fieldset `.models`（0.5 l4、radius-lg、padding 10、gap 6），
          // legend 12 secondary，分组 providerName 11/500 tertiary，组间 0.5 l3 + 10/4，行 padding 6 / radius-md。
          Column({ space: 6 }) {
            Text($r('app.string.desktop_plugin_settings_available_models'))
              .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
              .fontColor($r('app.color.desktop_surface_label_secondary')).padding({ left: 4, right: 4 }).width('100%')
            ForEach(this.subagentGroups(), (group: DesktopSubagentModelGroup, index: number): void => {
              Column({ space: 6 }) {
                // WebUI `subagentModelSelectionUnavailableGroup`：不可用分组标题按语言取资源，不写死中文。
                Text(group.unavailable ? $r('app.string.desktop_plugin_settings_subagent_unavailable_group') : group.title)
                  .fontSize(Fs.MICRO).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.desktop_surface_label_tertiary')).padding({ left: 6, right: 6 })
                ForEach(group.models, (candidate: DesktopSubagentModel): void => {
                  // Whole row is clickable, but the click layer and the Checkbox are stacked siblings
                  // rather than ancestor and child: ArkUI's default hit test stops at the first node
                  // that claims the point (the Checkbox sits on top), so one press reaches one handler;
                  // selectSubagent() guards !canEdit(); WebUI keeps text colors and only disables the input; Alignment.Start centers longitudinally = align-items:center (not TopStart).
                  Stack({ alignContent: Alignment.Start }) {
                    Row({ space: 8 }) {
                      Column({ space: 2 }) {
                        Text(candidate.name).fontSize(Fs.COMPACT)
                        Text(candidate.providerName + ' · ' + candidate.route.provider + '/' + candidate.route.model)
                          .fontSize(Fs.MICRO).fontColor($r('app.color.desktop_surface_label_tertiary'))
                      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
                      if (!candidate.available) {
                        Text($r('app.string.desktop_plugin_settings_model_unavailable'))
                          .fontSize(Fs.MICRO).fontColor($r('app.color.desktop_surface_label_tertiary'))
                      }
                    }.width('100%').alignItems(VerticalAlign.Center).padding({ left: SUBAGENT_MODEL_ROW_INSET })
                      // Container click target only: not focusable, and hidden from assistive tech so the
                      // Checkbox stays the single keyboard stop and screen-reader node for this candidate.
                      .focusable(false).accessibilityLevel('no')
                      .onClick((): void => { this.selectSubagent(candidate, !this.subagentSelected(candidate.key)); })
                    Checkbox({ name: candidate.key }).select(this.subagentSelected(candidate.key))
                      .key('pluginSetting-subagentModel-' + candidate.route.provider + '/' + candidate.route.model)
                      .width(16).height(16).padding(0).margin(0).shape(CheckBoxShape.ROUNDED_SQUARE)
                      .selectedColor($r('app.color.desktop_action_fill'))
                      .unselectedColor($r('app.color.desktop_hairline_l4'))
                      .mark({ strokeColor: $r('app.color.desktop_surface_layer3') })
                      .opacity(this.canEdit() ? 1 : 0.5)
                      .accessibilityText(candidate.providerName + ' ' + candidate.name).enabled(this.canEdit())
                      .onChange((selected: boolean): void => { this.selectSubagent(candidate, selected); })
                  }.width('100%').padding({ left: 6, right: 6, top: 6, bottom: 6 })
                    .borderRadius(Radius.M)
                }, (candidate: DesktopSubagentModel): string => candidate.key)
              }.width('100%').alignItems(HorizontalAlign.Start)
                .margin({ top: index > 0 ? 4 : 0 }).padding({ top: index > 0 ? 10 : 0 })
                .border({ width: { top: index > 0 ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l3') })
            }, (group: DesktopSubagentModelGroup): string => group.key)
          }.width('100%').alignItems(HorizontalAlign.Start).padding(10).borderRadius(Radius.L)
            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
        } else if (this.catalogStatus === 'ready') {
          Text($r('app.string.desktop_plugin_settings_no_models')).fontSize(Fs.CAPTION)
            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
        if (this.subagentAuthorization().routes.length === 0) {
          Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)
            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))
        }
      }
      if (this.subagentConflicted()) {
        Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private subagentLimitsSideBySide(): boolean {
    return this.subagentLimitsWidth >= SUBAGENT_LIMITS_COLUMNS_MIN_WIDTH;
  }

  private subagentLimitWidth(): number | string {
    return this.subagentLimitsSideBySide() ? (this.subagentLimitsWidth - 12) / 2 : '100%';
  }

  @Builder
  private SubagentCard() {
    Column({ space: 12 }) {
      if (!this.scope) {
        Text($r('app.string.desktop_plugin_settings_subagent_title')).fontSize(DESKTOP_TYPE_TABLE)
          .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium)
      }
      if (!this.configuration.writable) { this.ReadOnlyNotice('subagent') }
      if (this.document(SUBAGENT_SETTINGS) !== undefined) {
        Text($r('app.string.desktop_plugin_settings_run_limits')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(600)
        Flex({ direction: this.subagentLimitsSideBySide() ? FlexDirection.Row : FlexDirection.Column,
          alignItems: ItemAlign.Start }) {
          Column() {
            this.Field(SUBAGENT_SETTINGS, 'maxDepth', $r('app.string.desktop_plugin_settings_max_depth'))
          }.width(this.subagentLimitWidth())
          Column() {
            this.Field(SUBAGENT_SETTINGS, 'maxActiveSubagents',
              $r('app.string.desktop_plugin_settings_max_active_subagents'), true,
              !this.subagentLimitsSideBySide())
          }.width(this.subagentLimitWidth())
            .margin(this.subagentLimitsSideBySide() ? { left: 12 } : { top: 12 })
        }.width('100%')
        .onAreaChange((_old: Area, next: Area): void => {
          const width = Number(next.width);
          if (this.subagentLimitsWidth !== width) { this.subagentLimitsWidth = width; }
        })
      }
      if (this.document(SUBAGENT_MODEL_SETTINGS) !== undefined) { this.SubagentModels() }
      if (this.feedbackScope === SUBAGENT_SETTINGS && this.problem && !this.subagentConflicted()) {
        Text(this.problem).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).key('pluginSettingsStatus-subagent')
      }
      Row({ space: 8 }) {
        Blank()
        Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('pluginSettingsSave-subagent')
          .height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)
          .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))
          .backgroundColor($r('app.color.desktop_surface_label_primary'))
          .enabled(this.canSaveSubagent()).opacity(this.canSaveSubagent() ? 1 : 0.4)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None)
          .onClick((): void => { this.save(SUBAGENT_SCOPE); })
      }.width('100%').padding({ top: Sp.L })
    }.width('100%').padding(16).borderRadius(DESKTOP_RADIUS_XL).alignItems(HorizontalAlign.Start)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  private retainOnArchive(): boolean {
    const edit = this.foundEdit(WORKTREE_SETTINGS, 'retainOnArchive');
    return edit === undefined ? getBoolean(this.document(WORKTREE_SETTINGS)?.value, 'retainOnArchive') === true :
      edit.value === true;
  }

  private changeRetainOnArchive(enabled: boolean): void {
    if (!this.canEdit() || enabled === this.retainOnArchive()) { return; }
    const next = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.namespace !== WORKTREE_SETTINGS);
    if (enabled !== (getBoolean(this.document(WORKTREE_SETTINGS)?.value, 'retainOnArchive') === true)) {
      next.push({ namespace: WORKTREE_SETTINGS, field: 'retainOnArchive', value: enabled });
    }
    this.edits = next;
    this.problem = '';
  }

  private worktreeRetainSpaceKey(event: KeyEvent): boolean {
    if (event.keyCode !== KeyCode.KEYCODE_SPACE) { return false; }
    if (!this.active || !this.worktreeCardVisible || !this.canEdit() || !this.worktreeRetainFocused || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Shift']) === true) {
      this.worktreeRetainSpaceDown = false;
      return false;
    }
    const down: boolean = event.type === KeyType.Down;
    if (!down && event.type !== KeyType.Up) { return false; }
    if (down) {
      this.worktreeRetainSpaceDown = true;
    } else if (this.worktreeRetainSpaceDown) {
      this.worktreeRetainSpaceDown = false;
      this.changeRetainOnArchive(!this.retainOnArchive());
    } else {
      return false;
    }
    event.stopPropagation();
    return true;
  }



  @Builder
  private WorktreeCard() {
    Column({ space: 10 }) {
      if (!this.configuration.writable) { this.ReadOnlyNotice('worktree') }
      Row({ space: 24 }) {
        Text($r('app.string.desktop_worktree_retain_title_r14')).fontSize(Fs.SECONDARY).lineHeight(22).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.retainOnArchive() }).systemMaterial(controlMaterial())
          .key(DESKTOP_WORKTREE_RETAIN_INPUT_ID).id(DESKTOP_WORKTREE_RETAIN_INPUT_ID)
          .width(36).height(20).borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill'))
          .switchStyle(desktopGeneralSwitchStyle(this.retainOnArchive()))
          .opacity(this.canEdit() ? 1 : 0.5)
          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None)
          .enabled(this.canEdit()).accessibilityText($r('app.string.desktop_worktree_retain_title_r14'))
          .onChange((enabled: boolean): void => { this.changeRetainOnArchive(enabled); })
          .onFocus((): void => { this.worktreeRetainFocused = true; })
          .onBlur((): void => { this.worktreeRetainFocused = false; this.worktreeRetainSpaceDown = false; })
          .onKeyPreIme((event: KeyEvent): boolean => this.worktreeRetainSpaceKey(event))
      }.width('100%')
      Text($r('app.string.desktop_worktree_retain_description_r14')).fontSize(Fs.COMPACT).lineHeight(18) // token-exempt: WebUI forge settings description 12/18
        .fontColor($r('sys.color.font_secondary'))
      Row({ space: 8 }) {
        Blank()
        Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('pluginSettingsSave-worktree')
          .height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)
          .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))
          .backgroundColor($r('app.color.desktop_surface_label_primary'))
          .enabled(this.canSaveWorktree()).opacity(this.canSaveWorktree() ? 1 : 0.4)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None)
          .onClick((): void => { this.save([WORKTREE_SETTINGS]); })
      }.width('100%').padding({ top: Sp.L })
    }.width('100%').padding(16).borderRadius(DESKTOP_RADIUS_XL)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
      .alignItems(HorizontalAlign.Start)
      .onVisibleAreaChange([0], (visible: boolean): void => { this.worktreeCardVisible = visible; })
  }

  /** WebUI 各官方设置卡在文档缺失（插件未加载）时的占位：同一句 `unavailable`。 */
  /** WebUI `SettingsForm.tsx:59` + `SettingsForm.module.css:11-17` `.readOnly`：每张表单卡顶部、12/18、label-tertiary、下距 12。 */
  @Builder
  private ReadOnlyNotice(key: string) {
    // WebUI forge `locales.ts:11`：worktree 卡传自己的 `settings.readOnly`，不用官方共享句。
    Text(key === 'worktree' ? $r('app.string.desktop_worktree_read_only_r14') :
      $r('app.string.desktop_plugin_settings_read_only'))
      .key('pluginSettingsReadOnly-' + key).width('100%')
      .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary')) // token-exempt: .readOnly 12/18
      .margin({ bottom: 12 })
  }

  /** WebUI forge `WorktreeSettings.tsx` 不可用占位：forge 专有 `settings.unavailable` 文案。 */
  @Builder
  private WorktreeUnavailableCard() {
    Column({ space: 8 }) {
      if (!this.scope) {
        Text($r('app.string.desktop_worktree_retain_title_r14')).fontSize(DESKTOP_TYPE_TABLE)
          .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium).width('100%')
      }
      Text($r('app.string.desktop_worktree_unavailable_r14'))
        .key('pluginSettingUnavailable-worktree')
        // WebUI `SettingsForm.module.css:8-14` `.unavailable`：12/1.5(18)、label-tertiary。
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(DESKTOP_RADIUS_XL)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private UnavailableCard(title: Resource) {
    Column({ space: 8 }) {
      if (!this.scope) {
        Text(title).fontSize(DESKTOP_TYPE_TABLE).lineHeight(DESKTOP_TYPE_TABLE_LINE)
          .fontWeight(FontWeight.Medium).width('100%')
      }
      Text($r('app.string.desktop_plugin_settings_unavailable'))
        .key('pluginSettingUnavailable-' + this.localized(title))
        // WebUI `SettingsForm.module.css:8-14` `.unavailable`：12/1.5(18)、label-tertiary。
        .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(DESKTOP_RADIUS_XL)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        if (!this.scope) {
          Text($r('app.string.desktop_plugin_settings_plugin_configuration')).fontSize(Fs.TITLE_M)
            .fontWeight(FontWeight.Medium).layoutWeight(1)
        } else { Blank() }
        if (this.reading) { LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')) }
      }.width('100%')
      if (this.problem && this.feedbackScope !== SUBAGENT_SETTINGS) {
        Text(this.problem).fontSize(Fs.COMPACT)
          .fontColor($r('sys.color.font_secondary'))
          .key('pluginSettingsStatus').width('100%')
      }
      if (this.document(WORKTREE_SETTINGS) !== undefined) { this.WorktreeCard() }
      else if (this.scope === WORKTREE_SETTINGS) { this.WorktreeUnavailableCard() }
      if (this.document(WEB_SETTINGS) !== undefined) { this.WebCard() }
      else if (this.scope === '' || this.scope === WEB_PLUGIN_SETTINGS) {
        this.UnavailableCard($r('app.string.desktop_plugin_settings_web_title'))
      }
      if (this.document(AGENT_LOOP_SETTINGS) !== undefined) {
        // 同 WebCard/ShellCard：根列 12→0，单字段的 12 上下呼吸由 Field() 自带
        // （A2-L4 / fields.module.css:3；padding 见本文件:869）。
        Column({ space: 0 }) {
          if (!this.scope) {
            Text($r('app.string.desktop_plugin_settings_agent_loop')).fontSize(DESKTOP_TYPE_TABLE)
              .lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium)
              .width('100%')
          }
          if (!this.configuration.writable) { this.ReadOnlyNotice('agent-loop') }
          this.Field(AGENT_LOOP_SETTINGS, 'maxParallelToolCalls',
            $r('app.string.desktop_plugin_settings_parallel_tool_calls'), true, false,
            $r('app.string.desktop_plugin_settings_parallel_tool_calls_hint'))
          this.Save([AGENT_LOOP_SETTINGS], 'pluginSettingsSave-agent-loop', false)
        }.width('100%').padding(16).borderRadius(DESKTOP_RADIUS_XL)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
          .backgroundColor($r('app.color.desktop_surface_layer2'))
      } else if (this.scope === '' || this.scope === AGENT_LOOP_SETTINGS) {
        this.UnavailableCard($r('app.string.desktop_plugin_settings_agent_loop'))
      }
      if (this.document(PWSH_SETTINGS) !== undefined) { this.ShellCard(PWSH_SETTINGS) }
      else if (this.document(BASH_SETTINGS) !== undefined) { this.ShellCard(BASH_SETTINGS) }
      else if (this.scope === '' || this.scope === SHELL_PLUGIN_SETTINGS) {
        this.UnavailableCard($r('app.string.desktop_plugin_basic_shell'))
      }
      if (this.document(SUBAGENT_SETTINGS) !== undefined || this.document(SUBAGENT_MODEL_SETTINGS) !== undefined) {
        this.SubagentCard()
      } else if (this.scope === '' || this.scope === SUBAGENT_SETTINGS) {
        this.UnavailableCard($r('app.string.desktop_plugin_settings_subagent_title'))
      }
      if (!this.reading && !this.problem && this.configuration.documents.length === 0) {
        // WebUI `PluginManagerPage.module.css:256-262` `.status/.empty`：13/20、label-tertiary。
        Text($r('app.string.desktop_plugin_settings_no_documents')).key('pluginSettingsNoDocuments')
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
