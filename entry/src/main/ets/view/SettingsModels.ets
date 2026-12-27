/**
 * 设置 · 模型（P4-3b：`SettingsPane` 里最大的一块搬成域组件）。
 *
 * ## 这一个域回答什么
 *
 * 官方 Models 页的三件事：**提供方卡片**（状态点 + 首要的密钥动作 + 可展开的自定义设置与模型目录）、
 * **API 密钥（凭据联接）**、**新会话默认模型 + 全量模型目录**。矩阵 `settings-models` 行的口径
 * （「模型设置 + 凭据联接」）与本组件一致 —— 凭据是这个分区里的字段，不另立分区。
 *
 * ## 边界
 *
 *  · 数据（模型目录 / 全量设置分组 / 凭据 / 当前选择）由宿主给；
 *  · 副作用（选模型、授权凭据、写设置、恢复默认）由**回调**交回宿主：组件不决定"写失败要不要提示"；
 *  · 行渲染复用 `SettingRow`（通用段也用同一份）；
 *  · 两个纯展示态（展开哪个提供方、候选模型过滤词）留在组件内 —— 它们只影响这一页的显示；
 *  · 【一处例外，如实记录】`providerCandidates()` 直接读中枢的 `snapshot().providerCatalog`
 *    （提供方目录是**只读查询**，宿主当前没有现成投影）。将来若把目录投影到宿主，这里应改成 prop。
 */
import { CredentialItem, Fs, ModelOption, Radius, SessionHub, SettingGroup, SettingItem, Sp,
  settingsSectionLabelRes } from 'appstate';
import type { ModelSelection, PiAiProviderView } from 'appstate';
import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { deriveKeyRef, protocolLabel } from 'appstate';
import { desktopFocusBox } from '../desktop/DesktopFocus';
import { SettingRow } from './SettingRow';
import { DesktopRetryPolicy } from '../desktop/DesktopRetryPolicy';
import type { DesktopHostActions } from '../desktop/DesktopHostActions';
import { DEEPSEEK_ACCOUNT_ROUTE, DEEPSEEK_API_ROUTE, DEEPSEEK_SETTINGS_NS } from '../desktop/DesktopDeepSeekProviderModel';
import { DesktopDeepSeekProvider } from './DesktopDeepSeekProvider';
import { DesktopModelProviderAddFlow } from './DesktopModelProviderAddFlow';
import { desktopAddProviderDocument } from '../desktop/DesktopProviderAddModel';
import type { DesktopAddProviderDocument } from '../desktop/DesktopProviderAddModel';
import { desktopProviderNeedsSetup } from '../desktop/DesktopModelProviderReadiness';
import type { DesktopModelProviderAccess, DesktopModelProviderReadiness,
  DesktopModelProviderReadinessRow } from '../desktop/DesktopModelProviderReadiness';
import { desktopPiAiExistingProfile } from '../desktop/DesktopPiAiEditModel';
import type { DesktopPiAiExistingProfile } from '../desktop/DesktopPiAiEditModel';
import { DesktopPiAiAddProfile } from './DesktopPiAiAddProfile';
import { desktopModelProviderBadge, DesktopModelProviderRowHead } from './DesktopModelProviderRowHead';
import { DesktopModelProviderRemoval } from './DesktopModelProviderRemoval';
import type { DesktopModelProviderRemovalTarget } from './DesktopModelProviderRemoval';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_TABLE_LINE } from '../desktop/DesktopSurfaceTokens';
import { DesktopSettingsDomainSlot, desktopDomainSlotHas } from '../desktop/DesktopSettingsDomainSlot';
import type { DesktopSettingsDomainRegistration } from '../desktop/DesktopSettingsDomainSlot';


/**
 * 凭据项右侧的动作文案（模块级纯函数）。
 *
 * 三种情况都必须给出**明确**的一个词，不留空白：
 *   - 线协议支持交互式授权（当前实测没有这个字段，恒为 false）→ 授权/重新授权；
 *   - 只读来源（`writable === false`）→ 「只读」；
 *   - 其余可写项 → 配置/更换（走 `credentials/set`）。
 *
 * 【为什么以前这里是空白】更早的实现只渲染 `interactive` 分支，而线协议里
 * **没有**「是否支持交互式授权」这个字段（`projectCredentials` 因此一律置 false）——
 * 于是每一项既没有按钮也没有说明，用户看到的是「凭据页什么都做不了」。
 *
 * 【为什么是模块级纯函数而不是 struct 方法】实测：写成 struct 方法时，
 * `configured` 变化后 `ForEach` 内的行**不重新求值**（诊断输出显示组件已收到
 * `cfg=true`，按钮文字却仍是「配置」）。同文件里的 `choiceLabel()` 是模块级纯函数、
 * 工作正常。**在 `@Builder` 内联表达式里调用 struct 方法不可靠**——
 * 依赖追踪没有覆盖到方法体内部读的字段。
 * 这与「条件渲染各分支结构相同时会被复用」是同一类问题的两种表现：
 * ArkUI 只在它**看得见的**表达式上建立依赖。
 */
function credentialActionLabel(c: CredentialItem): Resource {
  if (c.interactive) {
    return c.configured ? $r('app.string.desktop_settings_models_credential_reauth') :
      $r('app.string.desktop_settings_models_credential_authorize');
  }
  if (!c.writable) {
    return $r('app.string.desktop_settings_models_credential_read_only');
  }
  return c.configured ? $r('app.string.desktop_settings_models_credential_replace') :
    $r('app.string.desktop_settings_models_credential_configure');
}


/**
 * `ForEach` 的行 key。
 *
 * 【为什么不是 `c.ref`】实测：只用 `ref` 作 key 时，`credentials/describe` 回读到
 * `configured` 从 true 变成 false，界面上的按钮文案**仍是「更换」**
 * （诊断输出同时显示组件已收到 `cfg=false`——数据对了，行没重建）。
 * `ref` 在这种变化下**没有变**，于是 ArkUI 认为这一行没变，直接复用了旧节点。
 *
 * 把**影响这一行渲染的字段**都编进 key，等于告诉 ArkUI「这些值变了就要重建」
 * （这里的代价可以忽略：凭据项是个位数量级，重建一行没有可感开销）。
 * 一般化的教训：`ForEach` 的 key 必须覆盖该行的**全部渲染输入**，
 * 只用「业务主键」在数据可变时会得到静默的旧界面。
 */
function credentialRowKey(c: CredentialItem): string {
  return `${c.ref}|${c.configured}|${c.writable}|${c.interactive}|${c.source}`;
}

export interface ModelProviderGroup {
  provider: string;
  providerName: string;
  models: ModelOption[];
}

@Component
export struct SettingsModels {

  /** 全量设置分组（提供方分区的自定义设置从这里取） */
  @Prop allGroups: SettingGroup[] = [];
  /** 共享模型目录 */
  @Prop models: ModelOption[] = [];
  /** 当前会话/默认的模型选择 */
  @Prop selection: ModelSelection = { provider: '', modelId: '', effort: '' };
  /** 凭据（只显示配置状态，端侧不保存也不显示明文） */
  @Prop credentials: CredentialItem[] = [];

  /**
   * pi-ai 的路由（官方 Models 页的"提供方"，含用「自定义模型 API」建的那些）。
   *
   * 【为什么单独一个 prop，而不是从 `allGroups` 里刨】`llm-pi-ai` 在设置项粒度上
   * 只有一个 `providers` object 项；官方形态是**逐字段**编辑，两者粒度不同。
   * 中枢已按逐字段投影好（`HubSnapshot.piAiProviders`），这里直接用。
   */
  @Prop piAiProviders: PiAiProviderView[] = [];
  @Prop nativeProviderAdd: boolean = false;
  /** 宿主启动链接：设置域单槽（provider-card / footer）由同源沙箱页承载。 */
  @Prop launchUrl: string = '';
  /** 真实槽位注册表：只有 key 命中时才为对应提供方卡片挂 WebView。 */
  @Prop domainRegistrations: DesktopSettingsDomainRegistration[] = [];
  settingsHost?: DesktopHostActions;
  modelProviderAccess?: DesktopModelProviderAccess;
  @Prop modelViewport: Area | undefined = undefined;
  modelScroller?: Scroller;

  /** 点提供方卡片上的「编辑」 */
  onEditProvider: (route: string) => void = () => {
  };
  /** 点「添加自定义模型 API」 */
  onAddProvider: () => void = () => {
  };

  /** 选模型（宿主写中枢） */
  onSelectModel: (provider: string, model: string, effort: string) => void = () => {
  };
  /** 授权/更新某个凭据引用（宿主打开凭据浮层） */
  onAuthorizeCredential: (ref: string) => void = () => {
  };
  /** 以下五个转给 `SettingRow`（行需要它们才能改设置） */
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

  /** 展开的提供方（空 = 都收起） */
  @State expandedProvider: string = '';
  /** 当前悬停的模型目录行（`provider/modelId`），只驱动 WebUI `.modelEntry:hover` 淡底 */
  @State private hoveredCatalogRow: string = '';
  /** 候选搜索框的焦点与过滤词 */
  @State private candidateFocused: boolean = false;
  @State candidateQuery: string = '';
  @State private expandedPiAiRetry: string = '';
  /** 模型页 `.secondaryButton` 悬停底（W:ModelsSection.module.css:186-202）。 */
  @State private retryHovered: boolean = false;
  @State private cancelEditHovered: boolean = false;
  @State private providerReadiness: DesktopModelProviderReadiness | undefined = undefined;
  @State private providerRows: Map<string, DesktopModelProviderReadinessRow> = new Map<string, DesktopModelProviderReadinessRow>();
  @State private providerAddDocument: DesktopAddProviderDocument = desktopAddProviderDocument(undefined, []);
  @State private providerReadFailed: boolean = false;
  @State private deepSeekSetupDismissed: boolean = false;
  @State private savedProviderName: string = '';
  @State private editingProvider: string = '';
  @State private editingProfile: DesktopPiAiExistingProfile | undefined = undefined;
  @State private editingDocument: DesktopAddProviderDocument = desktopAddProviderDocument(undefined, []);
  @State private removalTarget: DesktopModelProviderRemovalTarget | undefined = undefined;
  @State private dismissAdd: number = 0;
  @State private busyProviders: Set<string> = new Set<string>();
  @State private addProviderBusy: boolean = false;
  private providerPageActive: boolean = false;
  private providerPageEpoch: number = 0;
  private providerReadInFlight: boolean = false;
  private providerReadAgain: boolean = false;
  private providerReadTimer: number = -1;
  private announceProviderSave: boolean = false;
  /** R13 a11y #10：已播报的反馈键（read = 提供方读取失败；saved = 保存成功 status；row = 行错误签名）。 */
  private announcedFeedbackKey: string = '';
  private announcedProviderErrorSig: string = '';
  private announcedSavedName: string = '';
  private savedTargetName: string = '';
  private savedTargetId: string = '';
  private stopProviderWatch?: () => void;

  aboutToAppear(): void {
    if (!this.nativeProviderAdd) { return; }
    this.providerPageActive = true;
    this.providerPageEpoch++;
    this.stopProviderWatch = this.modelProviderAccess?.observe((): void => { this.scheduleProviderRead(); });
    this.readProviderFacts();
  }

  aboutToDisappear(): void {
    this.providerPageActive = false;
    this.providerPageEpoch++;
    clearTimeout(this.providerReadTimer);
    this.providerReadTimer = -1;
    this.stopProviderWatch?.();
    this.stopProviderWatch = undefined;
    this.providerReadInFlight = false;
    this.providerReadAgain = false;
  }

  private scheduleProviderRead(): void {
    if (!this.providerPageActive || this.providerReadTimer >= 0) { return; }
    this.providerReadTimer = setTimeout((): void => {
      this.providerReadTimer = -1;
      this.readProviderFacts();
    }, 80);
  }

  private async readProviderFacts(): Promise<void> {
    const access = this.modelProviderAccess;
    if (!this.providerPageActive) { return; }
    if (access === undefined) { this.providerReadFailed = true; this.announceProviderFeedback(); return; }
    if (this.providerReadInFlight) { this.providerReadAgain = true; return; }
    const epoch = this.providerPageEpoch;
    const announce = this.announceProviderSave;
    this.providerReadInFlight = true;
    try {
      const facts = await access.read();
      if (epoch !== this.providerPageEpoch || this.providerReadAgain) { return; }
      this.providerReadFailed = facts === undefined;
      if (facts === undefined) { this.announceProviderFeedback(); return; }
      this.providerReadiness = facts;
      const rows = new Map<string, DesktopModelProviderReadinessRow>();
      for (const row of facts.rows) {
        if (row.configured) { rows.set(row.provider, row); }
      }
      this.providerRows = rows;
      this.providerAddDocument = desktopAddProviderDocument(facts.describe, facts.directory, facts.registered);
      if (this.editingProvider && !facts.rows.some((row: DesktopModelProviderReadinessRow): boolean =>
          row.provider === this.editingProvider && row.configured)) { this.closeInlineEdit(); }
      if (announce) {
        const row = facts.rows.find((entry: DesktopModelProviderReadinessRow): boolean => entry.provider === this.savedTargetId);
        this.savedProviderName = row?.displayName || this.savedTargetName;
        this.announceProviderSave = false;
      }
      this.announceProviderFeedback();
    } catch (_) {
      if (epoch === this.providerPageEpoch) { this.providerReadFailed = true; this.announceProviderFeedback(); }
    } finally {
      if (epoch === this.providerPageEpoch) {
        this.providerReadInFlight = false;
        if (this.providerReadAgain) { this.providerReadAgain = false; this.scheduleProviderRead(); }
      }
    }
  }

  /** R13 a11y #10：WebUI `role="alert"`（读取失败 / provider 行错误）与 `role="status"`（保存成功）单次播报。 */
  private announce(message: ResourceStr): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private announceProviderFeedback(): void {
    if (!this.providerPageActive) { return; }
    if (this.savedProviderName.length === 0) { this.announcedSavedName = ''; }
    else if (this.savedProviderName !== this.announcedSavedName) {
      this.announcedSavedName = this.savedProviderName;
      this.announce($r('app.string.desktop_model_provider_saved', this.savedProviderName));
    }
    if (this.providerReadFailed) {
      if (this.announcedFeedbackKey !== 'read') {
        this.announcedFeedbackKey = 'read';
        this.announce($r('app.string.desktop_model_providers_unavailable'));
      }
    } else if (this.announcedFeedbackKey === 'read') {
      this.announcedFeedbackKey = '';
    }
    const failedRows: DesktopModelProviderReadinessRow[] = (this.providerReadiness?.rows ?? [])
      .filter((row: DesktopModelProviderReadinessRow): boolean => row.error.length > 0);
    const signature = failedRows.map((row: DesktopModelProviderReadinessRow): string =>
      row.provider + '\u0000' + row.error).join('\u0001');
    if (signature === this.announcedProviderErrorSig) { return; }
    this.announcedProviderErrorSig = signature;
    for (const row of failedRows) {
      const text: string = row.error;
      if (text.length > 0) { this.announce(text); break; }
    }
  }

  private deepSeekRow(): DesktopModelProviderReadinessRow | undefined {
    return this.providerReadiness?.rows.find((row: DesktopModelProviderReadinessRow): boolean =>
      row.provider === DEEPSEEK_API_ROUTE && row.namespace === DEEPSEEK_SETTINGS_NS && row.path.length === 0);
  }

  private showsDeepSeekProvider(): boolean {
    return this.allGroups.some((group: SettingGroup): boolean => group.title === DEEPSEEK_SETTINGS_NS);
  }

  private nativeRow(provider: string): DesktopModelProviderReadinessRow | undefined {
    return this.providerRows.get(provider);
  }

  private closeInlineEdit(): void {
    this.busyProviders.delete(this.editingProvider);
    this.editingProvider = '';
    this.editingProfile = undefined;
  }

  private setProviderBusy(provider: string, busy: boolean): void {
    if (busy) { this.busyProviders.add(provider); }
    else { this.busyProviders.delete(provider); }
  }

  private providerActionsReady(): boolean {
    return this.busyProviders.size === 0 && !this.addProviderBusy && this.removalTarget === undefined;
  }

  private toggleNativeEditor(provider: string): void {
    const facts = this.providerReadiness;
    const row = this.nativeRow(provider);
    if (facts === undefined || row === undefined || !this.providerActionsReady()) { return; }
    const wasOpen = this.editingProvider === provider;
    this.closeInlineEdit();
    this.savedProviderName = '';
    this.announceProviderSave = false;
    this.dismissAdd++;
    if (!wasOpen) {
      this.editingDocument = this.providerAddDocument;
      this.editingProfile = desktopPiAiExistingProfile(facts, row);
      this.editingProvider = provider;
    }
  }

  private beforeAddProvider(): boolean {
    if (this.busyProviders.size > 0 || this.removalTarget !== undefined) { return false; }
    this.closeInlineEdit();
    this.savedProviderName = '';
    this.announceProviderSave = false;
    return true;
  }

  private removeNativeProvider(provider: string): void {
    const row = this.nativeRow(provider);
    if (this.providerReadiness?.writable !== true || row === undefined || !row.removable || row.revision < 0 ||
      !this.providerActionsReady()) { return; }
    const ref = row.credentialRef;
    const shared = this.providerReadiness.rows.some((entry: DesktopModelProviderReadinessRow): boolean =>
      entry.provider !== row.provider && entry.credentialRef === ref);
    const managed = ref === deriveKeyRef(row.provider) && !shared && row.credential?.configured === true && row.credential.writable;
    this.savedProviderName = '';
    this.announceProviderSave = false;
    this.removalTarget = { provider: row.provider, label: row.displayName, namespace: row.namespace,
      path: row.path.slice(), managedRef: managed ? ref : '', revision: row.revision };
  }

  private removalFinished(changed: boolean): void {
    const target = this.removalTarget;
    this.removalTarget = undefined;
    if (changed) {
      if (this.editingProvider === target?.provider) { this.closeInlineEdit(); }
      this.scheduleProviderRead();
    }
  }

  private finishNativeEditor(provider: string, name: string, changed: boolean, wasSetup: boolean = false): void {
    if (!wasSetup && this.editingProvider === provider) { this.closeInlineEdit(); }
    if (changed) {
      this.savedTargetId = provider;
      this.savedTargetName = name || provider;
      this.announceProviderSave = true;
      this.scheduleProviderRead();
    }
  }

  private showsDeepSeekSetup(): boolean {
    const facts = this.providerReadiness;
    const row = this.deepSeekRow();
    return facts !== undefined && row !== undefined && !this.deepSeekSetupDismissed &&
      desktopProviderNeedsSetup(row, facts.anyUsable);
  }

  private deepSeekFinished(changed: boolean, wasSetup: boolean): void {
    if (wasSetup) { this.deepSeekSetupDismissed = true; }
    this.finishNativeEditor(DEEPSEEK_API_ROUTE, this.deepSeekRow()?.displayName ?? '', changed, wasSetup);
  }

  /** 模型页自定义行的键盘激活：Enter / 小键盘 Enter / Space（按下时）才触发，读屏与键盘同路径。 */
  private activationKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    return event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER ||
      event.keyCode === KeyCode.KEYCODE_SPACE;
  }

  @Builder
  private ProviderFeedback() {
    if (this.providerReadFailed) {
      Row({ space: Sp.S }) {
        Text($r('app.string.desktop_model_providers_unavailable')).layoutWeight(1)
          .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:32-35）
          .fontColor($r('app.color.desktop_state_error_primary'))
        // R33-1：显式 Normal（用链式 `.type()` 保持 check-a11y-followup-4 既有锚点不改现有 gate）。
        Button($r('app.string.desktop_deepseek_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .type(ButtonType.Normal)
          .onClick((): void => { this.scheduleProviderRead(); }).height(36).fontSize(Fs.SECONDARY)
          // WebUI `.secondaryButton`（W:ModelsSection.module.css:157-202）：h36 / pad 0 14 / 0.5 border-l3 /
          // 14-22 label-primary；hover（非禁用）= interactive-bg-hover-solid。
          // ArkUI 的 `.border()` 会清掉先设的圆角：先 border 再 borderRadius(Radius.M)，只设一次。
          .fontWeight(FontWeight.Normal).fontColor($r('app.color.desktop_surface_label_primary'))
          .padding({ left: 14, right: 14 })
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .borderRadius(Radius.M)
          .backgroundColor(this.retryHovered ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.retryHovered = hovered; })
          .onDisAppear((): void => { this.retryHovered = false; })
      }.width('100%')
    }
    if (this.providerReadiness?.writable === false) {
      // WebUI `.notice`（W:ModelsSection.module.css:29-34）= 12/18 state-warn-label。
      Text($r('app.string.desktop_model_provider_read_only')).key('desktopModelProviderReadOnly')
        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_warn_label')).width('100%')
    }
    if (this.savedProviderName) {
      // WebUI `.savedNotice`（W:ModelsSection.module.css:36-41）= 12/18 state-success-primary。
      Text($r('app.string.desktop_model_provider_saved', this.savedProviderName)).key('desktopModelProviderSetupSaved')
        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_success_primary')).width('100%')
    }
  }

  /** Models a provider contributes to the picker, in catalog order. */
  private providerModels(provider: string): ModelOption[] {
    return this.models.filter((m: ModelOption): boolean => m.provider === provider);
  }

  /**
   * The catalog rows for one provider, shown only while its row is expanded.
   *
   * The bundled WebUI keeps a provider's model list inside the provider card rather than
   * as a page-level block, so the page lists providers and the models live one level in.
   * Picking a row still writes the default model (agent-default-model).
   */
  @Builder
  private ProviderModels(provider: string) {
    if (this.expandedProvider === provider) {
      Column({ space: Sp.M }) {
        ForEach(this.providerModels(provider), (m: ModelOption) => {
          Row() {
            Column({ space: 2 }) {
              Row({ space: Sp.S }) {
                Text(m.modelName.length > 0 ? m.modelName : m.modelId)
                  .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
                  .layoutWeight(1)
                if (m.provider === this.selection.provider && m.modelId === this.selection.modelId) {
                  Text($r('app.string.desktop_model_provider_models_current'))
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('app.color.desktop_state_business_primary'))
                }
                if (m.efforts.length > 0) {
                  Text($r('app.string.desktop_model_provider_models_efforts', m.efforts.length))
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('sys.color.font_tertiary'))
                }
              }
              .width('100%')
              if (m.description.length > 0) {
                Text(m.description)
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
                  .maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }
            .layoutWeight(1).padding({ left: 10 }).constraintSize({ minHeight: 32 }).justifyContent(FlexAlign.Center)
          }
          .key('desktopModelProviderCatalog-' + provider + '-' + m.modelId)
          .width('100%')
          // E2 D-H8：目录行 0.5 l4 描边 + r16 + `padding:6px 6px 6px 12px`（W:ModelsSection.module.css:678-687 `.modelEntry`）。
          // 底色层级：当前模型行 = 选中实底 `workspace_selection`（压过悬停）；其余悬停 = `desktop_surface_hover`
          // wash（W:ModelsSection.module.css:788-792 `.modelEntry:has(.modelSummary:hover)` = interactive-bg-hover）；静止透明。
          .padding({ left: 12, right: 6, top: 6, bottom: 6 })
          .borderRadius(Radius.L)
          .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
          .backgroundColor(m.provider === this.selection.provider && m.modelId === this.selection.modelId ?
            $r('app.color.workspace_selection') :
            this.hoveredCatalogRow === provider + '/' + m.modelId ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => {
            const rowKey: string = provider + '/' + m.modelId;
            if (hovered) { this.hoveredCatalogRow = rowKey; }
            else if (this.hoveredCatalogRow === rowKey) { this.hoveredCatalogRow = ''; }
          })
          .onDisAppear((): void => {
            if (this.hoveredCatalogRow === provider + '/' + m.modelId) { this.hoveredCatalogRow = ''; }
          })
          .accessibilityRole(AccessibilityRoleType.BUTTON)
          .accessibilityText($r('app.string.desktop_model_provider_models_row',
            m.modelName.length > 0 ? m.modelName : m.modelId,
            this.nativeRow(provider)?.displayName ?? provider))
          .accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)
          .focusable(true)
          .tabIndex(0)
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .onKeyEvent((event: KeyEvent): boolean => {
            if (!this.activationKey(event)) { return false; }
            this.onSelectModel(m.provider, m.modelId, this.effortFor(m));
            return true;
          })
          .onClick((event: ClickEvent): void => {
            if (event.source !== SourceType.KEY) {
              this.onSelectModel(m.provider, m.modelId, this.effortFor(m));
            }
          })
        }, (m: ModelOption) => `${m.provider}/${m.modelId}`)
      }
      .width('100%')
    }
  }

  @Builder
  private NativeProviderRowCardContent(provider: string) {
    DesktopModelProviderRowHead({ rowKey: provider,
      label: provider === DEEPSEEK_ACCOUNT_ROUTE ? $r('app.string.desktop_deepseek_account') :
        this.nativeRow(provider)?.displayName ?? provider,
      credential: desktopModelProviderBadge(provider === DEEPSEEK_ACCOUNT_ROUTE,
        this.nativeRow(provider)?.credentialRef ?? '', this.nativeRow(provider)?.credential?.configured),
      declared: this.nativeRow(provider)?.declared === true,
      editable: provider !== DEEPSEEK_ACCOUNT_ROUTE && this.editingProvider !== provider,
      editReady: this.providerActionsReady(), removable: this.nativeRow(provider)?.removable === true,
      editing: this.editingProvider === provider, writable: this.providerReadiness?.writable === true &&
        (this.nativeRow(provider)?.revision ?? -1) >= 0 && this.providerActionsReady(),
      onEdit: (): void => { this.toggleNativeEditor(provider); },
      onRemove: (): void => { this.removeNativeProvider(provider); } })
    /*
     * 提供方卡片里的第三方扩展：原版 `settings.models.provider-card` 是 keyed 槽，
     * 键是适配器命名空间；原生按同一行渲染，插件内容只占自己的高度，空时高度 0。
     */
    if (this.launchUrl.length > 0 && desktopDomainSlotHas(this.domainRegistrations,
      'settings.models.provider-card', this.nativeRow(provider)?.namespace ?? provider)) {
      DesktopSettingsDomainSlot({ launchUrl: this.launchUrl, registered: true,
        domainSlot: 'settings.models.provider-card',
        domainKey: this.nativeRow(provider)?.namespace ?? provider,
        domainLabel: this.nativeRow(provider)?.displayName ?? provider })
    }
    if (this.nativeRow(provider)?.error) {
      Text(this.nativeRow(provider)?.error ?? '').key('desktopModelProviderError-' + provider).width('100%').fontSize(Fs.CAPTION)
        .lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:32-35）
        .fontColor($r('app.color.desktop_state_error_primary'))
    }
    if (this.providerModels(provider).length > 0) {
      Row({ space: Sp.S }) {
        Text($r('app.string.desktop_model_provider_models_count', this.providerModels(provider).length))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .layoutWeight(1)
        Text(this.expandedProvider === provider ?
          $r('app.string.desktop_model_provider_models_hide') :
          $r('app.string.desktop_model_provider_models_show'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_state_business_primary'))
      }
      .key('desktopModelProviderCatalogToggle-' + provider)
      .width('100%')
      .accessibilityRole(AccessibilityRoleType.BUTTON)
      .accessibilityText(this.expandedProvider === provider ?
        $r('app.string.desktop_model_provider_models_hide') :
        $r('app.string.desktop_model_provider_models_show'))
      .accessibilitySelected(this.expandedProvider === provider)
      .focusable(true)
      .tabIndex(0)
      .focusBox(desktopFocusBox())
      .focusOnTouch(false)
      .onKeyEvent((event: KeyEvent): boolean => {
        if (!this.activationKey(event)) { return false; }
        this.expandedProvider = this.expandedProvider === provider ? '' : provider;
        return true;
      })
      .onClick((event: ClickEvent): void => {
        if (event.source !== SourceType.KEY) {
          this.expandedProvider = this.expandedProvider === provider ? '' : provider;
        }
      })
      this.ProviderModels(provider)
    }
    if (this.editingProvider === provider) {
      Column() {
        if (this.editingProfile !== undefined) {
          DesktopPiAiAddProfile({ document: this.editingDocument, existing: this.editingProfile,
            existingWritable: this.providerReadiness?.writable === true, host: this.settingsHost,
            inlineViewport: this.modelViewport, inlineScroller: this.modelScroller,
            onBusy: (busy: boolean): void => { this.setProviderBusy(provider, busy); },
            onCancel: (): void => { this.closeInlineEdit(); },
            onSaved: (): void => { this.finishNativeEditor(provider, this.nativeRow(provider)?.displayName ?? '', true); } })
        } else {
          Text($r('app.string.desktop_model_provider_advanced_file', this.nativeRow(provider)?.namespace ?? '')).width('100%')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          // R33-1：链式 `.type()` 保持 check-a11y-followup-4 既有锚点不改现有 gate。
          Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .type(ButtonType.Normal)
            .onClick((): void => { this.closeInlineEdit(); }).height(36).fontSize(Fs.SECONDARY)
            // WebUI `.secondaryButton`（W:ModelsSection.module.css:157-202），同上。
            .fontWeight(FontWeight.Normal).fontColor($r('app.color.desktop_surface_label_primary'))
            .padding({ left: 14, right: 14 })
            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
            .borderRadius(Radius.M)
            .backgroundColor(this.cancelEditHovered ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.cancelEditHovered = hovered; })
            .onDisAppear((): void => { this.cancelEditHovered = false; })
        }
      }.key('desktopModelProviderInlineEditor-' + provider).width('100%')
    }
  }

  @Builder
  private NativeProviderRow(provider: string) {
    if (provider === DEEPSEEK_API_ROUTE && this.nativeRow(provider)?.namespace === DEEPSEEK_SETTINGS_NS &&
      this.nativeRow(provider)?.path.length === 0) {
      Column({ space: Sp.L }) {
        DesktopDeepSeekProvider({ credentials: this.credentials, desktopPage: true, nativeRow: this.nativeRow(provider),
          nativeEditing: this.editingProvider === provider, setupRequested: this.showsDeepSeekSetup(),
          setupDescription: this.providerReadiness?.describe, setupCredential: this.nativeRow(provider)?.credential,
          adapterError: this.nativeRow(provider)?.error ?? '',
          onToggleEdit: (): void => { this.toggleNativeEditor(provider); },
          onBusy: (busy: boolean): void => { this.setProviderBusy(provider, busy); },
          onFinished: (changed: boolean, wasSetup: boolean): void => { this.deepSeekFinished(changed, wasSetup); } })
      }.key('desktopModelProviderRow-' + provider).width('100%')
    } else if (this.editingProvider === provider) {
      // WebUI `.rowCardOpen`（ModelsSection.module.css:63-70）：展开编辑的提供方卡切成
      // bg-module-platform、透明发丝、padding 14/16（发丝保留不移动内容）；节距同 `.rowCard` 16。
      Column({ space: Sp.L }) {
        this.NativeProviderRowCardContent(provider)
      }.key('desktopModelProviderRow-' + provider).width('100%')
        .padding({ left: 16, right: 16, top: 14, bottom: 14 }).borderRadius(Radius.XL)
        .backgroundColor($r('app.color.composer_selector_fill'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: Color.Transparent })
    } else {
      Column({ space: Sp.L }) {
        this.NativeProviderRowCardContent(provider)
      }.key('desktopModelProviderRow-' + provider).width('100%')
        .padding({ left: 14, right: 14, top: 12, bottom: 12 }).borderRadius(Radius.XL)
        // 提供方卡片 = WebUI `.rowCard`：fill=settings-card-fill(bg-layer-2)、
        // 0.5 settings-card-stroke(border-l4)（W:ModelsSection.module.css:53-61）。
        .backgroundColor($r('app.color.desktop_surface_layer2'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
    }
  }

  @Builder
  private NativeProviderCards() {
    Column({ space: 12 }) {
      ForEach(Array.from(this.providerRows.keys()), (provider: string) => {
        this.NativeProviderRow(provider)
      }, (provider: string): string => provider + '|' + (desktopDomainSlotHas(this.domainRegistrations,
        'settings.models.provider-card', this.nativeRow(provider)?.namespace ?? provider) ? '1' : '0'))
      DesktopModelProviderAddFlow({ host: this.settingsHost, availableDocument: this.providerAddDocument,
        dismissRequest: this.dismissAdd, onBeforeOpen: (): boolean => this.beforeAddProvider(),
        inlineViewport: this.modelViewport, inlineScroller: this.modelScroller,
        onBusy: (busy: boolean): void => { this.addProviderBusy = busy; },
        onSaved: (): void => { this.scheduleProviderRead(); } })
        // WebUI `.section`（gap 24）中空 `.rows` 仍是 flex 项：空列表时标题到添加入口 48，有行时末卡到入口 24。
        .margin({ top: this.providerRows.size > 0 ? Sp.M : Sp.XL })
      if (this.removalTarget !== undefined) {
        DesktopModelProviderRemoval({ target: this.removalTarget, host: this.settingsHost,
          onClose: (changed: boolean): void => { this.removalFinished(changed); } })
      }
    }.width('100%')
  }

  // 【ArkUI 约束】组件的 build() 只能有一个根节点 ⇒ 多段内容包进 Column
  build() {
    Column({ space: Sp.XL }) {
          /*
           * E128：先按官方形态列出**提供方卡片**（状态点 + 首要的密钥动作 + 可展开的自定义设置），
           * 下面的「模型凭据」「新会话默认」「全部模型」是我们已有的补充信息，保持向后兼容。
           */
          if (this.nativeProviderAdd) {
            // D-04：模型页补分区标题（16/24/500），标题块与引言间距 4，引言改三级色
            // （W:dsh-client-ui-settings-models ModelsSection.module.css:14-27 + .sectionHeader gap:4）。
            Column({ space: 4 }) {
              Text(settingsSectionLabelRes('settings.models')).width('100%').fontSize(Fs.TITLE_S).lineHeight(24)
                .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary'))
              Text($r('app.string.desktop_model_provider_intro')).width('100%').fontSize(Fs.SECONDARY)
                .lineHeight(22)
                .fontColor($r('app.color.desktop_surface_label_tertiary'))
            }.width('100%').alignItems(HorizontalAlign.Start)
            this.ProviderFeedback()
            this.NativeProviderCards()
          } else { this.providerCards() }

          /*
           * 【为什么模型页要带"凭据"区（E96）】官方 Models 页把 **API 密钥**放在编辑卡片的
           * 首要位置（见 `dsh-client-ui-settings-models` 的说明：密钥是每个提供方第一件要配的事，
           * 且只写不读）。而我们的模型页此前只有"选哪个模型"，用户看到"当前模型"却不知道
           * "这个模型现在根本调不通，因为没配密钥"——能力与前置条件分居两页，是最容易让人卡住的地方。
           * 所以这里把可写的凭据引用直接列在模型页顶部，配置动作与「凭据」页共用同一条通道。
           */
          /*
           * E177（对齐官方 Models 页）：凭据区**只在确有内容时渲染**。
           *
           * 官方 Models 页的密钥入口只有**提供方卡片那一处**（只写不读），设置页不再单列凭据；
           * 我们此前把两个数据源置空（E157/E158）却留下了这个带内边距与底色的列 ⇒ 真机上是一条**空白灰条**。
           * 这里加条件：两个来源都为空的（常态）整段不存在；**万一将来又有未被卡片覆盖的引用**，
           * 它仍会如实出现——这比直接删掉更稳（不是把能力砍掉，而是让空壳不再占位）。
           */
          if (this.orphanCredentials().length > 0 || this.providerKeyRefs().length > 0) {
          Column({ space: Sp.XS }) {
            if (this.orphanCredentials().length > 0) {
              Text($r('app.string.desktop_settings_models_credentials_title'))
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            if (this.credentials.length === 0) {
              Text($r('app.string.desktop_settings_models_credentials_empty'))
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
                .padding(Sp.M)
                // R56-3（R2-08）：桌面补充卡与官方 provider 卡同族 → r20 / layer2 / 0.5 hairline_l4。
                .borderRadius(Radius.XL)
                .backgroundColor($r('app.color.desktop_surface_layer2'))
                .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
            } else {
              /*
               * E157（用户反馈④）：**只列出提供方卡片没有覆盖的凭据引用**。
               *
               * 用户看到的是"同一把密钥要填两次"：提供方卡片有「配置密钥」（走 `<ROUTE>_API_KEY`），
               * 下面这一区又把同一个引用列一遍。**去重的正确做法不是删掉这一区**，
               * 而是让两处各管各的：提供方卡片管"该提供方的适配器引用"，
               * 这里管"其余宿主报告的引用"（例如别的命名空间声明的槽位）——
               * 前者已覆盖的就不在这里重复出现，但**一个引用都不会因此消失**。
               */
              ForEach(this.orphanCredentials(), (c: CredentialItem) => {
                Row({ space: Sp.M }) {
                  Image(c.configured ? $r('app.media.dsh_remote_feedback_check') : $r('app.media.dsh_action_card_warning')).width(16).height(16)
                    .width(16).height(16)   // token-exempt: 行内图标尺寸（搬迁不改视觉）

                  Column({ space: 2 }) {
                    Text(c.ref)
                      .fontSize(Fs.SECONDARY)
                      .width('100%')
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    Text(this.credentialHint(c))
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                      .width('100%')
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  .layoutWeight(1)
                  Text(credentialActionLabel(c))
                    .fontSize(Fs.CAPTION)
                    .fontColor(c.writable ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))
                    .accessibilityRole(AccessibilityRoleType.BUTTON)
                    .accessibilityText(credentialActionLabel(c))
                    .focusable(c.writable && !c.interactive)
                    .tabIndex(c.writable && !c.interactive ? 0 : -1)
                    .focusBox(desktopFocusBox())
                    .focusOnTouch(false)
                    .onKeyEvent((event: KeyEvent): boolean => {
                      if (!c.writable || c.interactive || !this.activationKey(event)) { return false; }
                      this.onAuthorizeCredential(c.ref);
                      return true;
                    })
                    .onClick((event: ClickEvent) => {
                      if (event.source !== SourceType.KEY && c.writable && !c.interactive) {
                        this.onAuthorizeCredential(c.ref);
                      }
                    })
                }
                .width('100%')
                .padding(Sp.M)
                // R56-3（R2-08）：凭据行与官方 provider 卡同族 → r20 / layer2 / 0.5 hairline_l4。
                .borderRadius(Radius.XL)
                .backgroundColor($r('app.color.desktop_surface_layer2'))
                .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
              }, (c: CredentialItem) => credentialRowKey(c))
            }
            /*
             * 【适配器默认读取的引用（E106，真机踩到）】设置里声明的槽位（`apiKey`）**不是**模型适配器
             * 实际读取的名字：DeepSeek 适配器查的是 `DEEPSEEK_API_KEY`。只按槽位写，界面显示"已配置"，
             * 而模型调用仍然报 `MISSING_CREDENTIAL`（用户看到的仍是"发消息没回复"）。
             * 这里按"提供方 id 的首段 + _API_KEY"给出适配器默认引用（deepseek-official → DEEPSEEK_API_KEY），
             * 与官方 Models 页派生 `<ROUTE>_API_KEY` 的做法一致；写入仍走同一个 `credentials/set`。
             */
            ForEach(this.providerKeyRefs(), (ref: string) => {
              Row({ space: Sp.M }) {
                Image($r('app.media.dsh_settings_nav_account')).width(16).height(16)   // token-exempt: 行内图标尺寸

                Column({ space: 2 }) {
                  Text(ref)
                    .fontSize(Fs.SECONDARY)
                    .width('100%')
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text($r('app.string.desktop_settings_models_adapter_key_hint'))
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('sys.color.font_tertiary'))
                    .width('100%')
                    .maxLines(2)
                }
                .layoutWeight(1)
                Text($r('app.string.desktop_settings_models_key_configure'))
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('app.color.desktop_state_business_primary'))
                  .accessibilityRole(AccessibilityRoleType.BUTTON)
                  .accessibilityText($r('app.string.desktop_settings_models_key_configure'))
                  .focusable(true)
                  .tabIndex(0)
                  .focusBox(desktopFocusBox())
                  .focusOnTouch(false)
                  .onKeyEvent((event: KeyEvent): boolean => {
                    if (!this.activationKey(event)) { return false; }
                    this.onAuthorizeCredential(ref);
                    return true;
                  })
                  .onClick((event: ClickEvent) => {
                    if (event.source !== SourceType.KEY) {
                      this.onAuthorizeCredential(ref);
                    }
                  })
              }
              .width('100%')
              .padding(Sp.M)
              // R56-3（R2-08）：适配器引用行与官方 provider 卡同族 → r20 / layer2 / 0.5 hairline_l4。
              .borderRadius(Radius.XL)
              .backgroundColor($r('app.color.desktop_surface_layer2'))
              .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
            }, (ref: string) => ref)
          }
          .width('100%')
          }

          /* E208（用户要求：模型页与官方一致）：「当前模型（Host 的默认选择）」只读区块已移除——官方 Models 页只列提供方与密钥；
             默认值在「通用」页的 agent-default-model 项可编辑，本会话切换在会话操作面板（E195/E199）。 */


          /*
           * E207（用户要求：模型页与官方一致）：**「推理强度（当前默认）」区块已移除**。
           *
           * 官方 Models 页只列**提供方与密钥**，"选模型/强度"不在这里。而这个区块与我们已具备的
           * 两条通道重复：① **默认值**在「通用」页有可编辑的 `agent-default-model` 项
           * （Provider / Model / Reasoning effort）；② **本会话切换**由会话操作面板提供
           * （E195 列表 + E199 按会话写 `session/selectModel`）。
           * 留着它只会让"默认"与"本会话"两件事在同一页上混着，看不出在哪改哪一个。
           */

          /*
           * E213 完成"先搬后拆"的第二半：模型目录已搬进每个提供方的展开区（见 ProviderModels），
           * 页面级"各提供方的模型"整块移除——官方 Models 页同样只列提供方与密钥，模型在提供方卡片里。
           * 点选模型仍写 agent-default-model，语义不变。
           */
      if (this.launchUrl.length > 0 && desktopDomainSlotHas(this.domainRegistrations,
        'settings.models.footer')) {
        DesktopSettingsDomainSlot({ launchUrl: this.launchUrl, registered: true,
          domainSlot: 'settings.models.footer' })
      }
    }
    .width('100%')
  }

  /**
   * pi-ai 路由卡片：每个路由一行，可点进**逐字段编辑器**；末尾一个新建入口。
   *
   * 【与官方「自定义模型 API」的关系】官方把这个入口放在
   * 「添加模型提供商」卡片里，与「第三方模型提供商」并列成两种方式。
   * 我们的界面没有那个分段式卡片，所以把新建入口直接放在这一区末尾——
   * 形态可以简，但**能力必须在**：这是用户加自己中转站的唯一通道。
   *
   * 【为什么列表为空也要渲染新建入口】没有路由是**常态**（pi-ai 默认零路由，
   * 官方文档原话"a bare-mounted llm-pi-ai offers its whole installed catalog
   * before any route exists"）。空态只说明"还没建过"，不说明"不能建"。
   */
  @Builder
  piAiCards() {
    Text($r('app.string.desktop_settings_models_piai_title'))
      .fontSize(Fs.CAPTION)
      .fontColor($r('sys.color.font_tertiary'))
      .width('100%')
    Text($r('app.string.desktop_settings_models_piai_intro'))
      .fontSize(Fs.CAPTION)
      .fontColor($r('sys.color.font_tertiary'))
      .width('100%')

    if (!this.nativeProviderAdd && this.piAiProviders.length === 0) {
      Text($r('app.string.desktop_settings_models_piai_empty'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
    }

    ForEach(this.piAiProviders, (p: PiAiProviderView) => {
      Column({ space: Sp.XS }) {
        Row({ space: Sp.S }) {
          // 状态点复用与提供方卡片同一套语义：按 `<ROUTE>_API_KEY` 的配置状态
          Row()
            .width(Sp.S)
            .height(Sp.S)
            .backgroundColor(this.providerKeyColor(p.route))
            .borderRadius(Radius.S)
          Column({ space: 2 }) {
            Text(p.displayName.length > 0 ? p.displayName : p.route)
              .fontSize(Fs.BODY)
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            // 逐字段摘要：端点 + API 协议（官方卡片头部也是这两条线索）
            Text() {
              Span(p.route)
              Span(' · ')
              Span(this.piAiProtocolText(p))
              Span(' · ')
              Span($r('app.string.desktop_settings_models_piai_model_count', p.models.length))
            }
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .layoutWeight(1)
          Text($r('app.string.desktop_settings_models_piai_edit'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('app.color.desktop_state_business_primary'))
            .accessibilityRole(AccessibilityRoleType.BUTTON)
            .accessibilityText($r('app.string.desktop_settings_models_piai_edit'))
            .focusable(true)
            .tabIndex(0)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onKeyEvent((event: KeyEvent): boolean => {
              if (!this.activationKey(event)) { return false; }
              this.onEditProvider(p.route);
              return true;
            })
            .onClick((event: ClickEvent) => {
              if (event.source !== SourceType.KEY) {
                this.onEditProvider(p.route);
              }
            })
        }
        .width('100%')

        Text() {
          if (p.baseURL.length > 0) {
            Span(p.baseURL)
          } else {
            Span($r('app.string.desktop_settings_models_piai_endpoint_unset'))
          }
        }
          .fontSize(Fs.CAPTION)
          .fontColor(p.baseURL.length > 0 ? $r('sys.color.font_secondary') : $r('app.color.desktop_state_warn_label'))
          .width('100%')
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })

        Row({ space: Sp.S }) {
          Text($r('app.string.desktop_settings_models_piai_configure_key'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('app.color.desktop_state_business_primary'))
            .accessibilityRole(AccessibilityRoleType.BUTTON)
            .accessibilityText($r('app.string.desktop_settings_models_piai_configure_key'))
            .focusable(true)
            .tabIndex(0)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onKeyEvent((event: KeyEvent): boolean => {
              if (!this.activationKey(event)) { return false; }
              this.onAuthorizeCredential(this.piAiKeyRef(p));
              return true;
            })
            .onClick((event: ClickEvent) => {
              if (event.source !== SourceType.KEY) {
                this.onAuthorizeCredential(this.piAiKeyRef(p));
              }
            })
        }
        .width('100%')
        if (this.settingsHost !== undefined) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 6 }) {
              Text($r('app.string.desktop_model_retry_title')).fontSize(Fs.COMPACT)
              Image(this.expandedPiAiRetry === p.route ? $r('app.media.dsh_queue_chevron_up_outline') :
                $r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
            }
          }.key('desktopPiAiRetryPolicy-' + p.route)
            .accessibilitySelected(this.expandedPiAiRetry === p.route)
            .accessibilityStateDescription(this.expandedPiAiRetry === p.route ?
              $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.expandedPiAiRetry = this.expandedPiAiRetry === p.route ? '' : p.route; }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          if (this.expandedPiAiRetry === p.route) {
            DesktopRetryPolicy({ host: this.settingsHost, namespace: 'llm-pi-ai',
              path: ['providers', p.route, 'retryPolicy'],
              onSaved: (): void => { SessionHub.shared().refreshSettings(); } })
          }
        }
      }
      .width('100%')
      .padding(Sp.M)
      .borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_settings_panel'))
    }, (p: PiAiProviderView) => p.route)

    if (!this.nativeProviderAdd) {
      // R33-1：链式 `.type()` 保持 check-a11y-followup-4 / check-local-model-removed 既有锚点不改现有 gate。
      Button($r('app.string.desktop_settings_models_piai_add')).type(ButtonType.Normal).width('100%').backgroundColor($r('app.color.desktop_settings_panel'))
        .fontColor($r('app.color.desktop_state_business_primary'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.onAddProvider(); }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }
  }

  /**
   * 一个路由的协议展示文案。
   *
   * 【为什么未设置要显式说出来】`api` 是路由**唯一的线协议声明**，空值意味着
   * 这个路由目前不可用。显示成空白会让人以为"配好了只是没显示"。
   */
  private piAiProtocolText(p: PiAiProviderView): ResourceStr {
    return p.api.length > 0 ? protocolLabel(p.api) :
      $r('app.string.desktop_settings_models_piai_protocol_unset');
  }

  /**
   * 该路由的凭据引用：优先用它自己记的 `apiKeyEnv`。
   *
   * 【为什么不是一律派生】路由的 `apiKeyEnv` 是**它实际会去读的引用**
   * （界面上"配置密钥"必须写到同一个引用下，否则日志报 `MISSING_CREDENTIAL`
   * 而界面显示"已配置"）。只有它没记时，才回落到官方派生规则 `<ROUTE>_API_KEY`。
   */
  private piAiKeyRef(p: PiAiProviderView): string {
    return p.apiKeyEnv.length > 0 ? p.apiKeyEnv : this.providerKeyRefOf(p.route);
  }

  @Builder
  providerCards() {
    Text($r('app.string.desktop_settings_models_providers_title'))
      .fontSize(Fs.CAPTION)
      .fontColor($r('sys.color.font_tertiary'))
      .width('100%')
    /*
     * E181（用户要求）：**添加多个提供方**，形态照官方 `ui-settings-models`
     * （其按钮名即 `addButton` / `addCard` / `candidate` / `candidateId` / `addActions`）。
     *
     * 【候选从哪来】官方把"已注册路由"（`llm/listProviders`）与"声明的可配置提供方"
     * （`llm/listConfigurableProviders`）**联合**成目录；已配置的显示为卡片，**其余显示为候选**。
     * 【为什么点击是"打开设置分区"而不是我们直接写】每个提供方的可写字段（baseURL、apiKey…）
     * 由**它自己的设置分区**声明；我们只把用户带到那个分区（写入仍走既有设置通道），
     * 分区不存在时**如实说明**——不凭猜测往一个不存在的命名空间里写。
     */
    if (!this.nativeProviderAdd && this.providerCandidates().length > 0) {
      Text($r('app.string.desktop_settings_models_candidates_title'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
      // E211：候选搜索（官方 candidateSearch）。纯前端过滤——候选多时不必翻找
      TextInput({ text: this.candidateQuery, placeholder: $r('app.string.desktop_settings_models_candidates_search_placeholder') })
        .width('100%').height(32).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
        .padding({ left: 10, right: 10 }).borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_surface_layer1'))
        .fontColor($r('app.color.desktop_surface_label_primary'))
        .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.candidateFocused ?
          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .onFocus((): void => { this.candidateFocused = true; })
        .onBlur((): void => { this.candidateFocused = false; })
        // R13 a11y #12：只有 placeholder 不够，补可读字段名（复用同源文案）。
        .accessibilityText($r('app.string.desktop_settings_models_candidates_search_placeholder'))
        .onChange((value: string) => {
          this.candidateQuery = value;
        })
      ForEach(this.filteredCandidates(), (id: string) => {
        Row({ space: Sp.S }) {
          Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16)   // token-exempt: 行内图标尺寸

          Text(id)
            .fontSize(Fs.SECONDARY)
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.providerSettingGroup(id) === undefined ? $r('app.string.desktop_settings_models_candidates_no_section') :
            $r('app.string.desktop_settings_models_candidates_configure'))
            .fontSize(Fs.CAPTION)
            .fontColor(this.providerSettingGroup(id) === undefined
              ? $r('sys.color.font_tertiary')
              : $r('app.color.desktop_state_business_primary'))
            .accessibilityRole(AccessibilityRoleType.BUTTON)
            .accessibilityText(this.providerSettingGroup(id) === undefined ?
              $r('app.string.desktop_settings_models_candidates_no_section') :
              $r('app.string.desktop_settings_models_candidates_configure'))
            .focusable(this.providerSettingGroup(id) !== undefined)
            .tabIndex(this.providerSettingGroup(id) !== undefined ? 0 : -1)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onKeyEvent((event: KeyEvent): boolean => {
              if (!this.activationKey(event)) { return false; }
              const target: SettingGroup | undefined = this.providerSettingGroup(id);
              if (target === undefined) { return false; }
              this.expandedProvider = target.title;
              return true;
            })
            .onClick((event: ClickEvent) => {
              if (event.source === SourceType.KEY) {
                return;
              }
              const g: SettingGroup | undefined = this.providerSettingGroup(id);
              if (g === undefined) {
                return;
              }
              // 展开该提供方的「自定义设置」分区（官方：一次只展开一张卡，字段由宿主声明）
              this.expandedProvider = g.title;
            })
        }
        .width('100%')
        .padding(Sp.M)
        .borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_settings_panel'))
      }, (id: string) => id)
    }
    /*
     * ── pi-ai 的路由（**可逐字段编辑**，并可从零新建）────────────────────────
     *
     * 【这一步修的是什么】上面的「可添加的提供方」只列 **pi-ai 自带目录**里的路由
     * （`llm/listProviders ∪ llm/listConfigurableProviders`）。用户自己的中转站、
     * 自部署服务**两个目录里都没有** ⇒ 此前界面上**根本没有入口能创建它**，
     * 这正是"自定义 API 保存不了"的直接原因。
     *
     * 官方对应的入口是「添加模型提供商 → **自定义模型 API**」；对已存在的 pi-ai
     * 路由，官方给的是**逐字段编辑器**（显示名 / 端点 / API 协议 / 模型目录）。
     * 这里按同一粒度呈现，字段完全来自 Host 的设置文档。
     */
    this.piAiCards()
    if (this.models.some((row: ModelOption): boolean => row.provider === DEEPSEEK_ACCOUNT_ROUTE)) {
      Row({ space: Sp.S }) {
        Text($r('app.string.desktop_deepseek_account')).layoutWeight(1).fontSize(Fs.BODY)
        Text($r('app.string.desktop_deepseek_signed_in')).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
      }.key('desktopDeepSeekAccountProvider').width('100%').padding(Sp.M).borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_settings_panel'))
    }
    if (this.showsDeepSeekProvider()) {
      DesktopDeepSeekProvider({ credentials: this.credentials })
    }

    ForEach(this.providerGroups().filter((g: ModelProviderGroup): boolean => g.provider !== DEEPSEEK_ACCOUNT_ROUTE &&
      (g.provider !== DEEPSEEK_API_ROUTE || !this.showsDeepSeekProvider())), (g: ModelProviderGroup) => {
      Column({ space: Sp.XS }) {
        Row({ space: Sp.S }) {
          Row()
            .width(Sp.S)
            .height(Sp.S)
            .backgroundColor(this.providerKeyColor(g.provider))
            .borderRadius(Radius.S)
          Column({ space: 2 }) {
            Text(g.providerName.length > 0 ? g.providerName : g.provider)
              .fontSize(Fs.BODY)
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            Text($r('app.string.desktop_settings_models_provider_summary', g.provider, g.models.length))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .layoutWeight(1)
          Text($r('app.string.desktop_settings_models_provider_configure_key'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('app.color.desktop_state_business_primary'))
            .accessibilityRole(AccessibilityRoleType.BUTTON)
            .accessibilityText($r('app.string.desktop_settings_models_provider_configure_key'))
            .focusable(true)
            .tabIndex(0)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onKeyEvent((event: KeyEvent): boolean => {
              if (!this.activationKey(event)) { return false; }
              this.onAuthorizeCredential(this.providerKeyRefOf(g.provider));
              return true;
            })
            .onClick((event: ClickEvent) => {
              if (event.source !== SourceType.KEY) {
                this.onAuthorizeCredential(this.providerKeyRefOf(g.provider));
              }
            })
        }
        .width('100%')

        Row({ space: Sp.XS }) {
          Text($r('app.string.desktop_settings_models_provider_custom_settings'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
          Blank()
          Text(this.expandedProvider === g.provider ? $r('app.string.desktop_settings_models_provider_collapse') :
            $r('app.string.desktop_settings_models_provider_expand'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('app.color.desktop_state_business_primary'))
        }
        .key('desktopModelProviderSettings-' + g.provider)
        .width('100%')
        .accessibilityRole(AccessibilityRoleType.BUTTON)
        .accessibilityText($r('app.string.desktop_settings_models_provider_custom_settings'))
        .accessibilityDescription(this.expandedProvider === g.provider ?
          $r('app.string.desktop_settings_models_provider_collapse') :
          $r('app.string.desktop_settings_models_provider_expand'))
        .accessibilitySelected(this.expandedProvider === g.provider)
        .focusable(true)
        .tabIndex(0)
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .onKeyEvent((event: KeyEvent): boolean => {
          if (!this.activationKey(event)) { return false; }
          this.expandedProvider = this.expandedProvider === g.provider ? '' : g.provider;
          return true;
        })
        .onClick((event: ClickEvent) => {
          if (event.source !== SourceType.KEY) {
            this.expandedProvider = this.expandedProvider === g.provider ? '' : g.provider;
          }
        })

        if (this.expandedProvider === g.provider) {
          if (this.providerSettingGroup(g.provider) === undefined) {
            Text($r('app.string.desktop_settings_models_provider_no_section_hint'))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          } else {
            ForEach((this.providerSettingGroup(g.provider) as SettingGroup).items, (item: SettingItem) => {
              if (this.settingsHost !== undefined && item.key.endsWith('.retryPolicy')) {
                DesktopRetryPolicy({ host: this.settingsHost, namespace: item.key.slice(0, -'.retryPolicy'.length),
                  path: ['retryPolicy'], onSaved: (): void => { SessionHub.shared().refreshSettings(); },
                  onFallback: (): void => { if (!item.readOnly) { this.onEditStruct(item); } } })
              } else {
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
              }
            }, (item: SettingItem) => item.key)
          }
          /*
           * E213（先搬后拆的第一步："搬"）：**该提供方的模型目录进到展开区里**。
           *
           * 官方 `dsh-client-ui-settings-models` 的形态就是"一行一个提供方，展开才是它的模型与设置"。
           * 本轮先在展开区**新增**这份渲染（原区块暂不动，等这里验证无误再收）——
           * 这是 E212 换来的纪律：**先搬后拆，不先拆后搬**。
           * 语义：模型名 + 「当前」标记 + 档位数量 + 描述；**点选 = 设为新会话默认**。
           */
          // E2 D-L7：目录计数行是说明档 12/18 tertiary（ModelsSection.module.css:498-504 .modelCatalogMeta
          // = 12/18 tertiary；同节的 .modelCatalogTitle 才是 500 + secondary，本行是计数、按 meta 走）。
          Text($r('app.string.desktop_settings_models_catalog_count', g.models.length))
            .fontSize(Fs.CAPTION)
            .lineHeight(18)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
          ForEach(g.models, (m: ModelOption) => {
            Column({ space: 2 }) {
              Row({ space: Sp.S }) {
                Text(m.modelName.length > 0 ? m.modelName : m.modelId)
                  .fontSize(Fs.SECONDARY)
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                if (m.provider === this.selection.provider && m.modelId === this.selection.modelId) {
                  Text($r('app.string.desktop_settings_models_model_current'))
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('app.color.desktop_state_business_primary'))
                }
                if (m.efforts.length > 0) {
                  Text($r('app.string.desktop_settings_models_model_effort_levels', m.efforts.length))
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('sys.color.font_tertiary'))
                }
              }
              .width('100%')
              if (m.description.length > 0) {
                Text(m.description)
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
                  .maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }
            .width('100%')
            .padding(Sp.S)
            .borderRadius(Radius.S)
            .backgroundColor($r('app.color.desktop_settings_badge_fill'))
            .accessibilityRole(AccessibilityRoleType.BUTTON)
            .accessibilityText($r('app.string.desktop_model_provider_models_row',
              m.modelName.length > 0 ? m.modelName : m.modelId,
              g.providerName.length > 0 ? g.providerName : g.provider))
            .accessibilitySelected(m.provider === this.selection.provider && m.modelId === this.selection.modelId)
            .focusable(true)
            .tabIndex(0)
            .focusBox(desktopFocusBox())
            .focusOnTouch(false)
            .onKeyEvent((event: KeyEvent): boolean => {
              if (!this.activationKey(event)) { return false; }
              this.onSelectModel(m.provider, m.modelId, this.effortFor(m));
              return true;
            })
            .onClick((event: ClickEvent) => {
              if (event.source !== SourceType.KEY) {
                this.onSelectModel(m.provider, m.modelId, this.effortFor(m));
              }
            })
          }, (m: ModelOption) => `${m.provider}/${m.modelId}`)
          Text($r('app.string.desktop_settings_models_reasoning_hint'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
      }
      .width('100%')
      .padding(Sp.M)
      // R56-3（R2-08）：补充分组卡与官方 provider 卡同族 → r20 / layer2 / 0.5 hairline_l4。
      .borderRadius(Radius.XL)
      .backgroundColor($r('app.color.desktop_surface_layer2'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
    }, (g: ModelProviderGroup) => g.provider)
  }

  private providerGroups(): ModelProviderGroup[] {
    const byProvider = new Map<string, ModelProviderGroup>();
    for (const model of this.models) {
      const group = byProvider.get(model.provider);
      if (group === undefined) {
        const first: ModelProviderGroup = { provider: model.provider, providerName: model.providerName, models: [model] };
        byProvider.set(model.provider, first);
      } else {
        group.models.push(model);
      }
    }
    return Array.from(byProvider.values());
  }

  private providerCandidates(): string[] {
    const catalog: string[] = SessionHub.shared().snapshot().providerCatalog;
    // 已配置提供方只按首段去重，保留目录本来的顺序和路由后缀。
    const configured = new Set<string>();
    for (const model of this.models) {
      configured.add(model.provider.split('-')[0]);
    }
    const hasDeepSeekSettings = this.allGroups.some((group: SettingGroup): boolean => group.title === DEEPSEEK_SETTINGS_NS);
    return catalog.filter((id: string): boolean => id.length > 0 && id !== DEEPSEEK_ACCOUNT_ROUTE &&
      !(id === DEEPSEEK_API_ROUTE && hasDeepSeekSettings) && !configured.has(id.split('-')[0]));
  }

  private filteredCandidates(): string[] {
    const all: string[] = this.providerCandidates();
    const q: string = this.candidateQuery.trim().toLowerCase();
    if (q.length === 0) {
      return all;
    }
    const out: string[] = [];
    for (let i = 0; i < all.length; i++) {
      if (all[i].toLowerCase().includes(q)) {
        out.push(all[i]);
      }
    }
    return out;
  }

  private providerSettingGroup(provider: string): SettingGroup | undefined {
    const head: string = provider.split('-')[0];
    const candidates: string[] = [`llm-${head}`, 'llm-pi-ai'];
    for (let i = 0; i < candidates.length; i++) {
      for (let j = 0; j < this.allGroups.length; j++) {
        if (this.allGroups[j].title === candidates[i]) {
          return this.allGroups[j];
        }
      }
    }
    return undefined;
  }

  private orphanCredentials(): CredentialItem[] {
    /*
     * E175（用户决定）：**模型页不再单独列凭据**。
     *
     * 用户原话："模型提供方里已经配置密钥，不需要额外的模型凭据 apikey 设置了。"
     * 官方 Models 页的密钥入口**只有提供方卡片那一处**（只写不读），
     * 我们之前保留的「模型凭据」区（哪怕去重后只剩孤儿引用）仍然多出一个入口 ⇒ 直接不给。
     * 该区标题已是条件渲染（length > 0 才显示），所以这里返回空即整段消失；
     * 凭据的统一管理仍在「凭据」页（设备的密钥设置），一处都不少。
     */
    const none: CredentialItem[] = [];
    return none;
  }

  private providerKeyRefs(): string[] {
    /*
     * E158（用户反馈④的真因）：**这里返回空**——该列表已被提供方卡片取代。
     *
     * 真机 dump 证据：模型页同时出现 `配置密钥`（提供方卡片）与 `DEEPSEEK_API_KEY / 配置`
     * （本函数生成的旧列表）⇒ 同一引用给了两个入口，用户看到的就是"同一把密钥要填两次"。
     * E106 加这一行时还没有提供方卡片（E128 才有）；现在卡片已经是官方形态、
     * 且按提供方分组，这里再列一遍只会制造重复。
     * **保留函数本身**而不是删掉调用点：万一将来卡片形态被回退，恢复只需改这一处返回值。
     */
    return [];
  }

  private providerKeyRefOf(provider: string): string {
    const head: string = provider.split('-')[0];
    return `${head.toUpperCase()}_API_KEY`;
  }

  private providerKeyColor(provider: string): Resource {
    const ref: string = this.providerKeyRefOf(provider);
    for (let i = 0; i < this.credentials.length; i++) {
      const c: CredentialItem = this.credentials[i];
      if (c.ref === ref) {
        return c.configured ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_error_primary');
      }
    }
    return $r('sys.color.font_tertiary');
  }

  private credentialHint(c: CredentialItem): Resource {
    if (c.configured) {
      if (c.source.length > 0) {
        const fromSource: Resource = c.writable ?
          $r('app.string.desktop_settings_models_cred_hint_source_modifiable', c.source) :
          $r('app.string.desktop_settings_models_cred_hint_source_read_only', c.source);
        return fromSource;
      }
      const configured: Resource = c.writable ?
        $r('app.string.desktop_settings_models_cred_hint_configured_modifiable') :
        $r('app.string.desktop_settings_models_cred_hint_configured_read_only');
      return configured;
    }
    const unconfigured: Resource = c.writable ?
      $r('app.string.desktop_settings_models_cred_hint_unconfigured_editable') :
      $r('app.string.desktop_settings_models_cred_hint_unconfigured_read_only');
    return unconfigured;
  }

  private effortFor(m: ModelOption): string {
    if (m.efforts.length === 0) {
      return '';
    }
    for (let i = 0; i < m.efforts.length; i++) {
      if (m.efforts[i] === this.selection.effort) {
        return this.selection.effort;
      }
    }
    return m.efforts[0];
  }
}
