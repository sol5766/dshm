import { LengthMetrics, window } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { preferences } from '@kit.ArkData';
import { copyText } from 'platform';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED, DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED,
  DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED, DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED, DesktopPluginInstall } from './DesktopPluginInstall';
import type { DesktopPluginInstallRun } from './DesktopPluginInstall';
import { DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import { desktopDialogEscapeClose, desktopDialogPlainEscape } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DESKTOP_RADIUS_XS, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { Fs, Lh, Radius } from 'appstate';

const REGISTRY_PREFERENCES: string = 'dsh_desktop_plugin_install';
const LAST_REGISTRY: string = 'lastRegistry';
/** WebUI `locales.ts:4-6` 的模板示例：填入后提示替换为真实地址。 */
const INSTALL_GIT_EXAMPLE: string = 'https://github.com/author/dsh-plugin';
const INSTALL_PATH_EXAMPLE: string = '/Users/name/my-plugin';

@Component
export struct DesktopPluginInstallDialog {
  @ObjectLink installer: DesktopPluginInstall;
  @Prop codeFamily: string = 'monospace';
  onClose: () => void = (): void => {};
  onHide: () => void = (): void => {};
  onEnable: () => void = (): void => {};
  @State private expandedRuns: string[] = [];
  @State private registryMenuOpen: boolean = false;
  @State private guideOpen: boolean = false;
  @State private inputFocused: boolean = false;
  private lastAnnounced: string = '';
  @State private hoverKey: string = '';
  @State private registryPopupWidth: number = 440;
  private wizardScrollMax: number = 360;
  private openRegistryAfterEdit: boolean = false;
  private registryAnchorEpoch: number = 0;
  private inputComposing: boolean = false;
  private compositionEscapeTime: number | undefined = undefined;

  // WebUI 把安装流程分成两种弹层形态：`idle/checking/review`（含 GitHub 恢复）走标准 `Modal`
  // （`Modal.module.css:70-151`：header 22/24/12、body margin-top 8 左右 24、footer 间隔 20 底距 24、
  // 标题 16/24/500、关闭 28×28）；真正安装中/完成/失败走 headless `.wizard`
  // （`PluginManagerPage.module.css:1171-1198`：padding 16/20/0、gap 16，底距由卡片 24 给出，关闭 24×24）。
  private wizardPhase(): boolean {
    const phase = this.installer.phase;
    return !this.installer.canRecoverGithub() &&
      phase !== 'idle' && phase !== 'checking' && phase !== 'review';
  }

  /** WebUI `PluginManagerPage.tsx:1256`：`idle | checking` 是带说明、安装引导与安装源浮层的表单。 */
  private idleForm(): boolean {
    const phase = this.installer.phase;
    return !this.installer.canRecoverGithub() && (phase === 'idle' || phase === 'checking');
  }

  /** WebUI `PluginManagerPage.tsx:1272`：mirrorRecovery 不显示安装说明（只留插件包名输入）。 */
  private showDescription(): boolean {
    return this.idleForm() && !this.installer.mirrorRecovery;
  }

  private headerPadding(): Padding {
    return { left: 24, right: 24, top: 22, bottom: 12 };
  }

  // WebUI `PluginManagerPage.tsx:1446-1450,1479-1486`：headless 向导返回钮 `stoppable = cancellable || failed || unknown`
  // 时可点；`done` 或已确认目录条目（confirmed）且非 pending 时换成空占位。
  private wizardBackEnabled(): boolean {
    return this.installer.canCancel() || this.installer.phase === 'failed' ||
      this.installer.phase === 'unknown';
  }

  private wizardBackVisible(): boolean {
    return this.installer.phase !== 'done' &&
      !(this.installer.confirmed() && !this.installer.busy());
  }

  private wizardBackLabel(): Resource {
    if (this.installer.confirmed()) { return $r('app.string.desktop_plugin_install_cancel_short'); }
    return this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :
      $r('app.string.desktop_plugin_install_edit');
  }

  private wizardBackAria(): Resource {
    if (this.installer.confirmed()) { return $r('app.string.desktop_plugin_install_cancel_short'); }
    return this.installer.busy() ? $r('app.string.desktop_plugin_install_cancel_and_edit') :
      $r('app.string.desktop_plugin_install_back');
  }

  private primaryFill(key: string, active: boolean): Resource {
    return active && this.hoverKey === key ?
      $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary');
  }

  private setHover(key: string, isHover: boolean): void {
    if (isHover) { this.hoverKey = key; } else if (this.hoverKey === key) { this.hoverKey = ''; }
  }

  private settledDetails(): boolean {
    const phase = this.installer.phase;
    return phase === 'failed' || phase === 'done' || phase === 'unknown';
  }

  aboutToAppear(): void {
    this.inputComposing = false;
    this.compositionEscapeTime = undefined;
    try {
      const ui = this.getUIContext();
      const rect = window.findWindow(ui.getWindowName()).getWindowProperties().windowRect;
      const viewportWidth = ui.px2vp(rect.width);
      const viewportHeight = ui.px2vp(rect.height);
      this.registryPopupWidth = Math.max(200, Math.min(440, viewportWidth - 24));
      this.wizardScrollMax = Math.max(180, viewportHeight - 260);
    } catch (_) {
      this.registryPopupWidth = 440;
      this.wizardScrollMax = 360;
    }
    const context = this.getUIContext().getHostContext();
    let store: preferences.Preferences | undefined;
    let saved = '';
    try {
      if (context !== undefined) {
        store = preferences.getPreferencesSync(context, { name: REGISTRY_PREFERENCES });
        const previous = store.getSync(LAST_REGISTRY, '');
        if (typeof previous === 'string') { saved = previous; }
      }
    } catch (_) {}
    this.installer.openRegistryChoices(saved, (value: string): void => {
      try {
        store?.putSync(LAST_REGISTRY, value);
        store?.flush().catch((): void => {});
      } catch (_) {}
    });
  }

  private installInputEscape(event: KeyEvent): boolean {
    if (this.registryMenuOpen || !desktopDialogPlainEscape(event)) { return false; }
    // The IME can clear preview text before this same key reaches the dialog.
    if (this.inputComposing) { this.compositionEscapeTime = event.timestamp; }
    if (this.compositionEscapeTime === event.timestamp) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  // WebUI PluginManagerPage.tsx:1476,1610：安装弹层在任意阶段 Escape 都走 onClose，菜单打开时先让菜单处理。
  private dialogEscape(event: KeyEvent): boolean {
    if (this.registryMenuOpen || this.compositionEscapeTime === event.timestamp) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  private phaseTitle(): Resource {
    if (this.installer.bundled) { return $r('app.string.desktop_plugin_install_bundled_title'); }
    switch (this.installer.phase) {
      case 'starting': return $r('app.string.desktop_plugin_install_phase_starting');
      case 'running': return $r('app.string.desktop_plugin_install_phase_running');
      case 'applying': return $r('app.string.desktop_plugin_install_phase_applying');
      case 'cancelling': return $r('app.string.desktop_plugin_install_phase_cancelling');
      case 'unconfirmed': return $r('app.string.desktop_plugin_install_phase_unconfirmed');
      case 'unknown': return $r('app.string.desktop_plugin_install_phase_unknown');
      case 'failed': return $r('app.string.desktop_plugin_install_phase_failed');
      case 'cancelled': return $r('app.string.desktop_plugin_install_cancelled');
      default: return $r('app.string.desktop_plugin_install_phase_done');
    }
  }

  private bundleMessage(): Resource {
    switch (this.installer.bundleNotice) {
      case 'shipped': return $r('app.string.desktop_plugin_install_bundled_locked');
      case 'installed': return $r('app.string.desktop_plugin_install_installed_locked');
      case 'refresh-failed': return $r('app.string.desktop_plugin_install_bundled_refresh_failed');
      default: return $r('app.string.desktop_plugin_install_bundled_changed');
    }
  }

  private fillTemplate(res: Resource, value: string): string {
    const raw = this.localizedResourceText(res);
    if (raw.includes('%1$s')) { return raw.replace('%1$s', value); }
    if (raw.includes('%s')) { return raw.replace('%s', value); }
    return raw;
  }

  /** 取错误 ResourceStr 的文本给读屏播报用（无参资源/字符串；取不到则跳过）。 */
  private safeText(value: ResourceStr): string {
    if (typeof value === 'string') { return value; }
    return this.localizedResourceText(value);
  }

  /** SDK 无 live region：错误行出现时单次 announce（R13 a11y #8）。 */
  private announce(value: ResourceStr): void {
    const text = this.safeText(value).trim();
    if (text === '' || text === this.lastAnnounced) { return; }
    this.lastAnnounced = text;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private announceOnAppear(value: ResourceStr): void {
    this.announce(value);
  }

  /** 错误节点移除时清掉去重键，使相同错误再次出现（节点重建）也能重新播报（F6）。 */
  private resetAnnounced(value: ResourceStr): void {
    if (this.lastAnnounced === this.safeText(value).trim()) { this.lastAnnounced = ''; }
  }

  /** 错误节点的 key 带文案：同一节点换文案时强制重建并触发 onAppear 重新播报（F6）。 */
  private errorKey(prefix: string, value: ResourceStr): string {
    return prefix + ':' + this.safeText(value);
  }

  /** 取错误 ResourceStr 的本地化文本（供输入框 accessibilityDescription 使用）。 */
  private inputProblemDescription(): string {
    return this.installer.hasProblem() ? this.safeText(this.inputProblemText()) : '';
  }

  private registryAnchorAppeared(): void {
    if (!this.openRegistryAfterEdit) { return; }
    this.openRegistryAfterEdit = false;
    const epoch = ++this.registryAnchorEpoch;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.registryAnchorEpoch === epoch && this.installer.phase === 'idle') { this.registryMenuOpen = true; }
    }));
  }

  private registryLabel(registry: string | null): ResourceStr {
    const host = this.installer.registryHost(registry);
    if (!host) { return $r('app.string.desktop_plugin_registry_default'); }
    if (host === 'registry.npmjs.org') { return $r('app.string.desktop_plugin_registry_official'); }
    if (host === 'registry.npmmirror.com') { return $r('app.string.desktop_plugin_registry_mirror'); }
    return host;
  }

  private registryOptionHost(registry: string | null): string {
    const host = this.installer.registryHost(registry);
    const label = this.registryLabel(registry);
    if (typeof label === 'string' && label === host) { return ''; }
    return host;
  }

  private exampleText(): string {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return 'dsh-plugin-whale-pet'; }
    const value = context.resourceManager.getStringSync($r('app.string.desktop_plugin_install_guide_id_example').id);
    return value.length > 0 ? value : 'dsh-plugin-whale-pet';
  }

  private templateHint(): Resource | undefined {
    if (this.installer.hasProblem()) { return undefined; }
    if (this.installer.spec === INSTALL_GIT_EXAMPLE) { return $r('app.string.desktop_plugin_install_git_template_hint'); }
    if (this.installer.spec === INSTALL_PATH_EXAMPLE) { return $r('app.string.desktop_plugin_install_path_template_hint'); }
    return undefined;
  }

  private clearInputProblem(): void {
    if (this.installer.hasProblem()) {
      this.installer.problem = '';
      this.installer.problemFallback = undefined;
      this.lastAnnounced = '';
    }
  }

  private fillExample(): void {
    this.installer.spec = this.exampleText();
    this.clearInputProblem();
  }

  /**
   * 输入区校验句：WebUI `PluginManagerPage.tsx:1045-1050` 按 Host `inspect()` 的 problem 分类映射
   * `installProblem*` 句式并带 `{reason}`。原生安装器（冻结协议）只保留 `reason` 原文，这里按
   * dsh-plugin-manager `inspect()` 的稳定拒绝原因文本归类，无法归类时保留原文作为未知失败原因。
   */
  private inputProblemText(): ResourceStr {
    const raw = this.installer.problem;
    if (raw === '') { return this.problemText(); }
    if (/already installed/i.test(raw)) { return $r('app.string.desktop_plugin_install_problem_installed'); }
    if (/ships with DSH|provided by DSH/i.test(raw)) { return $r('app.string.desktop_plugin_install_problem_shipped'); }
    if (/declares no (dsh\.)?bundle/i.test(raw)) {
      return this.fillTemplate($r('app.string.desktop_plugin_install_problem_not_bundle'), raw);
    }
    if (/does not exist|no readable package\.json|names no package/i.test(raw)) {
      return $r('app.string.desktop_plugin_install_problem_not_package');
    }
    if (/not found|404|no matching version/i.test(raw)) {
      return $r('app.string.desktop_plugin_install_problem_not_found');
    }
    if (/network|timeout|timed out|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|unreachable/i.test(raw)) {
      return $r('app.string.desktop_plugin_install_problem_network');
    }
    if (/absolute path|relative path|package name|tarball|git (address|url|shorthand)|invalid spec|unsupported/i.test(raw)) {
      return this.fillTemplate($r('app.string.desktop_plugin_install_problem_invalid'), raw);
    }
    return this.fillTemplate($r('app.string.desktop_plugin_install_problem_unknown'), raw);
  }

  @Builder
  private Description() {
    // WebUI `Modal.module.css:70-84` `.description`：紧接 header 下方，左右 24，14/22 label-primary。
    Text($r('app.string.desktop_plugin_install_description')).key('desktopPluginInstallDescription')
      .width('100%').padding({ left: 24, right: 24 })
      .fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22
      .fontColor($r('sys.color.font_primary'))
  }

  @Builder
  private Input() {
    // WebUI `PluginManagerPage.tsx:1291-1312`：无可见标签（aria-label 为「包名或地址」/镜像态「插件包名」），
    // 40 高 / 0 14 内距 / 0.5 border-l4 / radius-md / bg-layer-3 / 13 号（.installField input）。
    TextInput({ text: this.installer.spec,
      placeholder: $r('app.string.desktop_plugin_install_spec_placeholder') })
      .key('desktopPluginInstallSpec').width('100%').height(40).padding({ left: 14, right: 14 })
      .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer3'))
      .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
      .border({ width: this.inputFocused && !this.installer.hasProblem() ? 1 : 0.5,
        color: this.installer.hasProblem() ?
          $r('app.color.desktop_state_error_primary') :
          this.inputFocused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
      .enabled(this.installer.phase !== 'checking')
      .defaultFocus(this.installer.phase === 'idle' || this.installer.mirrorRecovery)
      .accessibilityText(this.installer.mirrorRecovery ?
        $r('app.string.desktop_plugin_install_github_package_label') :
        $r('app.string.desktop_plugin_install_spec_label'))
      .accessibilityDescription(this.inputProblemDescription())
      .onChange((value: string, preview?: PreviewText): void => {
        this.inputComposing = (preview?.value.length ?? 0) > 0;
        if (value !== this.installer.spec) {
          this.installer.spec = value;
          this.clearInputProblem();
        }
      })
      .onFocus((): void => { this.inputFocused = true; })
      .onBlur((): void => { this.inputFocused = false; this.inputComposing = false; })
      .onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))
      .onSubmit((): void => {
        if (this.installer.phase === 'idle' && this.installer.spec.trim().length > 0) { this.installer.inspect(); }
      })
  }

  @Builder
  private InputFeedback() {
    if (this.installer.hasProblem()) {
      Text(this.inputProblemText()).key(this.errorKey('desktopPluginInstallInputError', this.inputProblemText()))
        .width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .inputError 12/18
        .fontColor($r('app.color.desktop_state_error_primary')).copyOption(CopyOptions.InApp)
        .onAppear((): void => { this.announceOnAppear(this.inputProblemText()); })
        .onDisAppear((): void => { this.resetAnnounced(this.inputProblemText()); })
    } else if (this.templateHint() !== undefined) {
      Text(this.templateHint() ?? '').key('desktopPluginInstallTemplateHint')
        .width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .templateHint 12/18
        .fontColor($r('sys.color.font_secondary'))
    }
  }

  @Builder
  private OptionsRow() {
    // WebUI `PluginManagerPage.tsx:1319-1346` + `.optionsRow`：左折叠引导，右折叠安装源（默认都不展开）。
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween,
      space: { main: LengthMetrics.vp(12), cross: LengthMetrics.vp(8) } }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 4 }) {
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
            .colorFilter(this.hoverKey === 'guideToggle' ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
            .draggable(false).accessibilityLevel('no')
            .rotate({ angle: this.guideOpen ? 180 : 0 })
          Text(this.guideOpen ? $r('app.string.desktop_plugin_install_guide_hide') :
            $r('app.string.desktop_plugin_install_guide_toggle'))
            .fontSize(12.5) // token-exempt: WebUI .guideToggle 12.5
            .fontColor(this.hoverKey === 'guideToggle' ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
        }
      }.key('desktopPluginInstallGuideToggle').height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS)
        .margin({ top: 4 }) // WebUI .guideToggle margin-top:4px
        .accessibilityText(this.guideOpen ? $r('app.string.desktop_plugin_install_guide_hide') :
          $r('app.string.desktop_plugin_install_guide_toggle'))
        .accessibilitySelected(this.guideOpen)
        .onClick((): void => { this.guideOpen = !this.guideOpen; }).hoverEffect(HoverEffect.None)
        .onHover((isHover: boolean): void => { this.setHover('guideToggle', isHover); })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Text($r('app.string.desktop_plugin_registry_label')).fontSize(12.5) // token-exempt: WebUI .registryToggle 12.5
            .fontColor(this.hoverKey === 'registryToggle' && this.installer.phase !== 'checking' ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
          Text(this.installer.registryCustom ? $r('app.string.desktop_plugin_registry_custom') :
            this.registryLabel(this.installer.selectedRegistry())).fontSize(12.5) // token-exempt: WebUI .registryChosen 12.5
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: 180 })
            .key('desktopPluginInstallSelectedRegistry')
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
            .colorFilter(this.hoverKey === 'registryToggle' && this.installer.phase !== 'checking' ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary'))
            .draggable(false).accessibilityLevel('no')
            .rotate({ angle: this.registryMenuOpen ? 180 : 0 })
        }
      }.key('desktopPluginInstallRegistryOptions').height(28).padding({ left: 10, right: 8 }).borderRadius(Radius.M)
        .backgroundColor(this.registryMenuOpen ? $r('app.color.desktop_surface_layer3') : $r('app.color.desktop_surface_layer2'))
        .border({ width: 0.5, radius: Radius.M, color: this.registryMenuOpen ? $r('app.color.desktop_hairline_l3') : $r('app.color.desktop_hairline_l4') })
        .enabled(this.installer.phase !== 'checking')
        .accessibilityText($r('app.string.desktop_plugin_registry_label')).accessibilitySelected(this.registryMenuOpen)
        .onClick((): void => { this.registryMenuOpen = !this.registryMenuOpen; })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onAppear((): void => { this.registryAnchorAppeared(); })
        .onDisAppear((): void => { this.registryAnchorEpoch++; this.registryMenuOpen = false; })
        .bindPopup(this.registryMenuOpen, {
          builder: this.RegistryPanel(),
          placement: Placement.BottomRight,
          targetSpace: 6,
          enableArrow: false,
          focusable: true,
          mask: false,
          autoCancel: true,
          radius: Radius.L,
          systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,
          popupColor: undefined,
          onStateChange: (event): void => { if (!event.isVisible) { this.registryMenuOpen = false; } }
        }).hoverEffect(HoverEffect.None).fontSize(Fs.COMPACT)
        .onHover((isHover: boolean): void => { this.setHover('registryToggle', isHover); })
    }.width('100%')
  }

  @Builder
  private RegistryPanel() {
    // WebUI `PluginManagerPage.module.css` `.registry`：浮层 440 / 窗口-24、padding 8、gap 4、radius-lg、
    // bg-layer-2 + prominent 阴影；每行 padding 8/10、radius-md，自定义项内嵌 32 高输入与提示。
    Column({ space: 4 }) {
      ForEach(this.installer.registries, (registry: string | null): void => {
        Row({ space: 10 }) {
          Radio({ value: registry === null ? '__default__' : registry, group: 'desktopPluginInstallRegistryGroup' })
            .checked(this.installer.registryIsSelected(registry)).width(16).height(16)
            .enabled(this.installer.phase === 'idle')
          Text(this.registryLabel(registry)).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .registryTitle 13/20
            .fontColor($r('sys.color.font_primary')).flexShrink(1)
          if (this.registryOptionHost(registry) !== '') {
            Text(this.registryOptionHost(registry)).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: .registryHint 12/18
              .fontColor($r('sys.color.font_tertiary')).flexShrink(1)
          }
        }.width('100%').alignItems(VerticalAlign.Center).padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .borderRadius(Radius.M).enabled(this.installer.phase === 'idle')
          .onClick((): void => {
            if (this.installer.phase === 'idle') { this.installer.chooseRegistry(registry); }
          })
      }, (registry: string | null, index: number): string => String(index) + ':' + (registry ?? '__default__'))
      Column({ space: 4 }) {
        Row({ space: 10 }) {
          Radio({ value: '__custom__', group: 'desktopPluginInstallRegistryGroup' })
            .checked(this.installer.registryCustom).width(16).height(16)
            .enabled(this.installer.phase === 'idle')
          Text($r('app.string.desktop_plugin_registry_custom')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .registryTitle 13/20
            .fontColor($r('sys.color.font_primary'))
        }.width('100%').alignItems(VerticalAlign.Center)
          .onClick((): void => {
            if (this.installer.phase === 'idle') { this.installer.chooseCustomRegistry(); }
          })
        TextInput({ text: this.installer.registryCustom ? this.installer.registry : '',
          placeholder: $r('app.string.desktop_plugin_registry_placeholder') })
          .key('desktopPluginInstallRegistry').width('100%').height(32).padding({ left: 10, right: 10 }).margin({ left: 26 })
          .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer3'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
          .border({ width: 0.5, color: this.installer.registryInvalid ?
            $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })
          .enabled(this.installer.phase === 'idle')
          .accessibilityText($r('app.string.desktop_plugin_registry_custom'))
          .onFocus((): void => {
            if (this.installer.phase === 'idle' && !this.installer.registryCustom) {
              this.installer.chooseCustomRegistry();
            }
          })
          .onChange((value: string, preview?: PreviewText): void => {
            this.inputComposing = (preview?.value.length ?? 0) > 0;
            if (this.installer.phase === 'idle' && value !== this.installer.registry) {
              this.installer.setRegistry(value);
            }
          })
          .onBlur((): void => { this.inputComposing = false; })
          .onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))
        if (this.installer.registryInvalid) {
          Text($r('app.string.desktop_plugin_registry_invalid')).key('desktopPluginInstallInvalidRegistry')
            .width('100%').margin({ left: 26 })
            .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .inputError 12/18
            .fontColor($r('app.color.desktop_state_error_primary'))
            .onAppear((): void => { this.announce($r('app.string.desktop_plugin_registry_invalid')); })
            .onDisAppear((): void => { this.resetAnnounced($r('app.string.desktop_plugin_registry_invalid')); })
        }
        Text($r('app.string.desktop_plugin_registry_custom_hint'))
          .width('100%').margin({ left: 26 })
          .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: .registryHint 12/18
          .fontColor($r('sys.color.font_tertiary'))
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 10, right: 10, top: 8, bottom: 8 })
    }.width(this.registryPopupWidth).padding(8).borderRadius(Radius.L)
      .backgroundColor($r('app.color.desktop_surface_layer2'))
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .alignItems(HorizontalAlign.Start)
      .accessibilityGroup(true).accessibilityText($r('app.string.desktop_plugin_registry_label'))
  }

  @Builder
  private GuidePanel() {
    // WebUI `PluginManagerPage.tsx:1347-1360` + `.guide` / `.guideItem`：padding 8/14、border-l4、radius-lg、
    // bg-layer-1；标题 13/20/500、提示 12/18 tertiary、示例 12/20 等宽、右侧 outline「填入示例」。
    Column({ space: 10 }) {
      Row({ space: 10 }) {
        Column() {
          Text($r('app.string.desktop_plugin_install_guide_id_title')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: .guideTitle 13/20
            .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary')).width('100%')
          Text($r('app.string.desktop_plugin_install_guide_id_hint')).width('100%').margin({ top: 6 })
            .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: .guideHint 12/18
            .fontColor($r('sys.color.font_tertiary'))
          Row({ space: 0 }) {
            Text($r('app.string.desktop_plugin_install_guide_example_label')).fontSize(Fs.CAPTION)
              .lineHeight(20) // token-exempt: .guideExample 12/20
              .fontColor($r('sys.color.font_tertiary'))
            Text($r('app.string.desktop_plugin_install_guide_id_example')).fontFamily(this.codeFamily)
              .fontSize(Fs.CAPTION).lineHeight(20) // token-exempt: .guideExample 12/20
              .fontColor($r('sys.color.font_tertiary')).flexShrink(1).wordBreak(WordBreak.BREAK_ALL)
          }.width('100%').alignItems(VerticalAlign.Center)
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Button($r('app.string.desktop_plugin_install_guide_fill'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallGuideFill').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
          .border({ width: 0.5, radius: Radius.S, color: $r('app.color.desktop_hairline_l3') })
          .enabled(this.installer.phase === 'idle')
          .backgroundColor(this.hoverKey === 'guideFill' && this.installer.phase === 'idle' ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_plugin_install_guide_fill_aria', this.exampleText()))
          .onClick((): void => { this.fillExample(); }).hoverEffect(HoverEffect.None)
          .onHover((isHover: boolean): void => { this.setHover('guideFill', isHover && this.installer.phase === 'idle'); })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
      }.width('100%').alignItems(VerticalAlign.Center).padding({ top: 8, bottom: 8 })
    }.key('desktopPluginInstallGuide').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 14, right: 14, top: 8, bottom: 8 }).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer1'))
  }

  @Builder
  private IdleBody() {
    Column({ space: 8 }) {
      this.Input()
      this.InputFeedback()
    }.width('100%').alignItems(HorizontalAlign.Start)
    this.OptionsRow()
    if (this.guideOpen) { this.GuidePanel() }
    if (this.installer.mirrorGuide) { this.MirrorPackageGuide() }
  }

  @Builder
  private MirrorPackageGuide() {
    Column({ space: 7 }) {
      Text($r('app.string.desktop_plugin_install_github_guide_title')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
      Text($r('app.string.desktop_plugin_install_github_guide_hint')).fontSize(Fs.CAPTION).lineHeight(18)
        .fontColor($r('sys.color.font_secondary'))
      Row({ space: 6 }) {
        Text($r('app.string.desktop_plugin_install_github_example_label')).fontSize(Fs.CAPTION)
        Text($r('app.string.desktop_plugin_install_github_example')).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).layoutWeight(1)
        Button($r('app.string.desktop_plugin_install_github_fill'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .height(28).fontSize(Fs.CAPTION).key('desktopPluginInstallGithubFillExample').enabled(this.installer.phase === 'idle')
          .onClick((): void => {
            const example = this.getUIContext().getHostContext()?.resourceManager
              .getStringSync($r('app.string.desktop_plugin_install_github_example').id);
            if (example !== undefined) { this.installer.spec = example; }
          }).hoverEffect(HoverEffect.Auto).focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.S)
      }.width('100%')
    }.key('desktopPluginInstallGithubGuide').width('100%').alignItems(HorizontalAlign.Start)
      .padding(10).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_selection'))
  }

  @Builder
  private GithubRecovery() {
    // WebUI `PluginManagerPage.tsx:1206-1208`：GitHub 恢复弹层把说明放在 Modal description 槽（左右 24、14/22）。
    Text($r('app.string.desktop_plugin_install_github_description'))
      .width('100%').padding({ left: 24, right: 24 })
      .fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Modal .description 14/22
      .fontColor($r('sys.color.font_primary')).key('desktopPluginInstallGithubRecovery')
  }

  @Builder
  private GithubActions() {
    Row({ space: 8 }) {
      Blank().layoutWeight(1)
      Button($r('app.string.desktop_plugin_install_github_cancel'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallGithubCancel').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .fontWeight(FontWeight.Regular).fontColor($r('app.color.desktop_surface_label_primary')).border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
        .backgroundColor(this.hoverKey === 'githubCancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent).onHover((isHover: boolean): void => { this.setHover('githubCancel', isHover); }).onClick(this.onClose).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
      Button(this.installer.asksGithubMirror() ? $r('app.string.desktop_plugin_install_github_another_way') :
        $r('app.string.desktop_plugin_install_github_mirror'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallUseMirror').height(36).borderRadius(Radius.M).defaultFocus(true)
        .backgroundColor(this.primaryFill('mirror', true))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .onHover((isHover: boolean): void => { this.setHover('mirror', isHover); })
        .onClick((): void => {
          this.installer.recoverGithub();
        }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  @Builder
  private Identity() {
    // D-13：包身份块改居中卡（16 内距、0.5 描边、r16），名 15/22/600、spec 12/18 等宽三级色；
    // WebUI `PluginManagerPage.module.css:1217-1252` 的 .subject / .subjectName / .subjectSpec。
    Column({ space: 6 }) {
      Text(this.installer.name || this.installer.spec).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)
        .width('100%').textAlign(TextAlign.Center).wordBreak(WordBreak.BREAK_WORD)
        .key('desktopPluginInstallName').copyOption(CopyOptions.InApp)
      if (this.installer.description) {
        Text(this.installer.description).key('desktopPluginInstallDescription').width('100%')
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .textAlign(TextAlign.Center).wordBreak(WordBreak.BREAK_WORD)
          .fontColor($r('sys.color.font_secondary'))
          .copyOption(CopyOptions.InApp)
      }
      if (this.installer.version) {
        Text($r('app.string.desktop_plugin_install_version', this.installer.version))
          .key('desktopPluginInstallVersion').width('100%').fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .textAlign(TextAlign.Center).wordBreak(WordBreak.BREAK_WORD)
          .fontColor($r('sys.color.font_secondary'))
      }
      if (this.installer.source) {
        Text(this.installer.source).key('desktopPluginInstallSource').width('100%').fontSize(Fs.CAPTION)
          .lineHeight(DESKTOP_TYPE_BADGE_LINE).textAlign(TextAlign.Center).wordBreak(WordBreak.BREAK_WORD)
          .fontFamily(this.codeFamily).fontColor($r('sys.color.font_tertiary'))
          .copyOption(CopyOptions.InApp)
      }
    }.width('100%').alignItems(HorizontalAlign.Center).padding(16).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
  }

  private restartReason(): Resource | undefined {
    switch (this.installer.receipt?.restartReason) {
      case 'no-hmr': return $r('app.string.desktop_plugin_install_receipt_no_hmr');
      case 'package-moved': return $r('app.string.desktop_plugin_install_receipt_package_moved');
      case 'host-module': return $r('app.string.desktop_plugin_install_receipt_host_module');
      case 'unmanaged-plugin': return $r('app.string.desktop_plugin_install_receipt_unmanaged');
      case 'module-comparison': return $r('app.string.desktop_plugin_install_receipt_comparison');
      default: return undefined;
    }
  }

  private restartReceipt(): ResourceStr {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    if (resources === undefined) { return $r('app.string.desktop_plugin_install_receipt_restart', ''); }
    const reason = this.restartReason();
    return resources.getStringSync($r('app.string.desktop_plugin_install_receipt_restart').id,
      reason === undefined ? '' : resources.getStringSync(reason.id)).trimEnd();
  }

  @Builder
  private WizardHero() {
    // WebUI `PluginManagerPage.tsx:1498-1516` + `PluginManagerPage.module.css:1245-1284` `.wizardHero`
    // （居中列、gap 10、padding 8 0 4；44×44 状态图标槽内 28px；标题 18/26/600；副文 13/20 secondary）。
    Column({ space: 10 }) {
      Column() {
        if (this.installer.busy()) {
          LoadingProgress().width(28).height(28).color($r('sys.color.font_secondary')).accessibilityLevel('no')
        } else if (this.installer.phase === 'done') {
          Image($r('app.media.dsh_dock_check')).width(28).height(28).supportSvg2(true)
            .colorFilter($r('app.color.desktop_state_success_primary')).draggable(false).accessibilityLevel('no')
        } else {
          Image($r('app.media.dsh_action_card_warning')).width(28).height(28).supportSvg2(true)
            .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no')
        }
      }.width(44).height(44).justifyContent(FlexAlign.Center)
      Text(this.phaseTitle()).key('desktopPluginInstallPhase').fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)
        .textAlign(TextAlign.Center)
        .accessibilityLevel(this.installer.phase === 'failed' ? 'yes' : 'auto')
      if (this.installer.bundled) {
        Text($r('app.string.desktop_plugin_install_bundled_description')).key('desktopPluginInstallBundled')
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
      // WebUI `PluginManagerPage.tsx:1508`：失败态 `.wizardSub` 一句式失败分类（与 WebUI role="alert" 对应，
      // 标题 accessibilityLevel('yes') + 该句可复制）。`incompatible-version` 由 ErrorLines 的兼容提示卡承担。
      if (this.installer.phase === 'failed' && this.failureSentence() !== undefined) {
        Text(this.failureSentence()).key('desktopPluginInstallFailure')
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
          .copyOption(CopyOptions.InApp)
      }
      // WebUI `PluginManagerPage.tsx:1509-1512`：安装完成、启用阶段失败时再补一句明确归属。
      if (this.installer.phase === 'failed' && this.installer.failureStage === 'enable' &&
        this.installer.failureEnabled && (this.installer.failureHasError || this.installer.failureReason !== '')) {
        Text($r('app.string.desktop_plugin_install_failure_enabling')).key('desktopPluginInstallFailedEnabling')
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
      if (this.installer.tried) {
        Text(this.installer.tried).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
      if (this.installer.phase === 'unknown') {
        // WebUI `PluginManagerPage.tsx:1515` `.wizardSub`：安装结果未知时的副说明。
        Text($r('app.string.desktop_plugin_install_unknown_description')).key('desktopPluginInstallUnknownDescription')
          .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .wizardSub 13/20
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Center).padding({ top: 8, bottom: 4 })
  }

  @Builder
  private BuildApproval() {
    Column({ space: 8 }) {
      Text($r('app.string.desktop_plugin_install_build_approval_title'))
        .width('100%').fontSize(Fs.COMPACT).fontWeight(600) // token-exempt: WebUI BuildApproval .approvalTitle 13/600
      Text($r('app.string.desktop_plugin_install_build_approval_description'))
        .width('100%').fontSize(12.5).lineHeight(18).fontColor($r('sys.color.font_secondary'))
      Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {
        ForEach(this.installer.pendingBuilds, (name: string, index: number): void => {
          Text(name).key('desktopPluginInstallPendingBuild-' + index).fontFamily(this.codeFamily).fontSize(Fs.CAPTION)
            .padding({ left: 8, right: 8, top: 2, bottom: 2 }).borderRadius(Radius.S)
            .backgroundColor($r('app.color.desktop_surface_layer3')).fontColor($r('sys.color.font_primary'))
            .wordBreak(WordBreak.BREAK_WORD).constraintSize({ maxWidth: '100%' })
        }, (name: string, index: number): string => index + ':' + name)
      }.width('100%')
      Text($r('app.string.desktop_plugin_install_build_approval_consequence'))
        .key('desktopPluginInstallBuildApprovalWarning').width('100%').fontSize(12.5).lineHeight(18)
        .fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_plugin_install_build_approval_caution'))
        .width('100%').fontSize(12.5).lineHeight(18).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
      Button($r('app.string.desktop_plugin_install_build_approval_retry'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallApproveBuilds').width('100%').height(40).borderRadius(Radius.M)
        .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .backgroundColor(this.primaryFill('approveBuilds',
          this.installer.canApproveBuilds() && !this.installer.catalogChecking))
        .enabled(this.installer.canApproveBuilds() && !this.installer.catalogChecking)
        .opacity(this.installer.canApproveBuilds() && !this.installer.catalogChecking ? 1 : 0.4)
        .onHover((isHover: boolean): void => {
          this.setHover('approveBuilds', isHover && this.installer.canApproveBuilds() && !this.installer.catalogChecking);
        })
        .onClick((): void => {
          this.installer.approveBuildsAndRetry();
        }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
    }.key('desktopPluginInstallBuildApproval').width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 14, right: 14, top: 12, bottom: 12 }).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  private installRunStatus(exitCode: number | null | undefined): Resource {
    if (exitCode === undefined) { return $r('app.string.desktop_plugin_install_run_running'); }
    if (exitCode === null) { return $r('app.string.desktop_plugin_install_run_no_exit'); }
    return exitCode === 0 ? $r('app.string.desktop_plugin_install_run_done') :
      $r('app.string.desktop_plugin_install_run_exit', String(exitCode));
  }

  private installLogRegistry(registry: string | null): string {
    const label = this.registryLabel(registry);
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private showRun(jobId: string): void {
    this.expandedRuns = this.expandedRuns.includes(jobId) ?
      this.expandedRuns.filter((entry: string): boolean => entry !== jobId) : [...this.expandedRuns, jobId];
  }

  @Builder
  private InstallRun(run: DesktopPluginInstallRun, position: number, lines: string[]) {
    Column({ space: 4 }) {
      if (this.installer.logAttempts.length > 1 && this.installer.logRegistry(position) !== undefined) {
        Text($r('app.string.desktop_plugin_install_run_attempt', String(position),
          this.installLogRegistry(this.installer.logRegistry(position) ?? null)))
          .key('desktopPluginInstallRunAttempt-' + run.jobId).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary')).width('100%')
      }
      Row({ space: 6 }) {
        Text(run.command).key('desktopPluginInstallRunCommand-' + run.jobId).fontSize(Fs.CAPTION)
          .fontFamily(this.codeFamily).layoutWeight(1).copyOption(CopyOptions.InApp)
        Text(this.installRunStatus(run.exitCode)).key('desktopPluginInstallRunExit-' + run.jobId).fontSize(Fs.MICRO)
          .fontColor($r('sys.color.font_secondary'))
        Button($r('app.string.desktop_plugin_install_run_copy'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginInstallRunCopy-' + run.jobId).height(26).fontSize(Fs.MICRO)
          .onClick((): void => { copyText(run.command + (run.output ? '\n' + run.output : '')); }).hoverEffect(HoverEffect.Auto)
          .focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.S)
      }.width('100%').alignItems(VerticalAlign.Center)
      if (!run.output && run.exitCode !== undefined) {
        Text($r('app.string.desktop_plugin_install_run_no_output')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else if (lines.length > 12 && !this.expandedRuns.includes(run.jobId)) {
        Text(lines.slice(0, 6).join('\n')).fontSize(Fs.CAPTION).fontFamily(this.codeFamily).width('100%')
        Button($r('app.string.desktop_plugin_install_run_more', String(lines.length - 12)),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopPluginInstallRunFold-' + run.jobId)
          .height(26).fontSize(Fs.MICRO).onClick((): void => { this.showRun(run.jobId); }).hoverEffect(HoverEffect.Auto)
          .focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.S)
        Text(lines.slice(-6).join('\n')).key('desktopPluginInstallRunOutput-' + run.jobId)
          .fontSize(Fs.CAPTION).fontFamily(this.codeFamily).width('100%')
      } else if (run.output) {
        Text(run.output).key('desktopPluginInstallRunOutput-' + run.jobId).fontSize(Fs.CAPTION)
          .fontFamily(this.codeFamily).width('100%').copyOption(CopyOptions.InApp)
        if (lines.length > 12) {
          Button($r('app.string.desktop_plugin_install_run_fold'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopPluginInstallRunFold-' + run.jobId).height(26).fontSize(Fs.MICRO)
            .onClick((): void => { this.showRun(run.jobId); }).hoverEffect(HoverEffect.Auto)
            .focusBox(desktopFocusBox()).focusOnTouch(false).borderRadius(Radius.S)
        }
      }
    }.key('desktopPluginInstallRun-' + run.jobId).width('100%').alignItems(HorizontalAlign.Start)
      .padding(8).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_panel'))
  }

  @Builder
  private DetailsToggle() {
    // WebUI `PluginManagerPage.module.css:1335-1361` `.detailsToggle`（13 secondary、gap 4、箭头展开转 180°）与
    // `PluginManagerPage.tsx:1545-1550`（bundled 时不显示）：按钮本身只放开关，正文在下方 `DetailsBody`。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        Text(this.installer.logDetailsOpen ? $r('app.string.desktop_plugin_install_run_hide') :
          $r('app.string.desktop_plugin_install_run_show'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('sys.color.font_secondary')).draggable(false).accessibilityLevel('no')
          .rotate({ angle: this.installer.logDetailsOpen ? 180 : 0 })
      }
    }.key('desktopPluginInstallLogs').height(24).padding(0).borderRadius(Radius.XS)
      .accessibilitySelected(this.installer.logDetailsOpen)
      .accessibilityDescription(this.installer.logDetailsOpen ?
        $r('app.string.desktop_plugin_details_expanded') : $r('app.string.desktop_plugin_details_collapsed'))
      .onClick((): void => {
        this.installer.logDetailsOpen = !this.installer.logDetailsOpen;
      }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
  }

  @Builder
  private DetailsBody() {
    if (this.installer.logDetailsOpen) {
      Scroll() {
        Column({ space: 6 }) {
          if (this.installer.logRuns.length > 0) {
            Text($r('app.string.desktop_plugin_install_run_directory', this.installer.logRuns[0].cwd))
              .key('desktopPluginInstallRunLocation').fontSize(Fs.CAPTION).width('100%')
              .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
            ForEach(this.installer.logRuns, (run: DesktopPluginInstallRun, index: number): void => {
              this.InstallRun(run, index + 1, run.output.trimEnd().split('\n'))
            }, (run: DesktopPluginInstallRun): string => run.jobId + ':' + String(run.revision))
          } else if (this.installer.output) {
            Text(this.installer.output).fontSize(Fs.CAPTION).fontFamily(this.codeFamily).key('desktopPluginInstallOutput')
              .copyOption(CopyOptions.InApp).width('100%')
          } else if (this.settledDetails()) {
            Text($r('app.string.desktop_plugin_install_run_missing')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).width('100%')
          }
          if (this.installer.logPath) {
            Text($r('app.string.desktop_plugin_install_run_full_log', this.installer.logPath))
              .key('desktopPluginInstallFullLog').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
              .copyOption(CopyOptions.InApp).width('100%')
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(8)
      }.width('100%').constraintSize({ maxHeight: 230 }).align(Alignment.TopStart).borderRadius(Radius.S)
      .fadingEdge(true)
      .backgroundColor($r('app.color.workspace_canvas'))
    }
  }

  // The installer reports either the Host's own message or one of the stable fallback codes; only the
  // codes are resolved here, so real Host text always reaches the dialog unchanged.
  private problemText(): ResourceStr {
    const problem = this.installer.problem;
    if (problem === 'stale-approval') { return $r('app.string.desktop_plugin_install_build_approval_stale'); }
    if (problem === DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED) {
      return $r('app.string.desktop_plugin_install_host_unrecognized');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED) {
      return $r('app.string.desktop_plugin_install_result_unretained');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED) {
      return $r('app.string.desktop_plugin_install_cancel_unconfirmed');
    }
    if (problem === DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED) {
      return $r('app.string.desktop_plugin_install_result_unconfirmed');
    }
    if (problem !== '') { return problem; }
    return this.installer.problemFallback ?? '';
  }

  private localizedResourceText(res: Resource): string {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
    } catch (error) {
      return '';
    }
  }

  private failureRegistryName(registry: string): string {
    if (registry === '') { return this.localizedResourceText($r('app.string.desktop_plugin_registry_default')); }
    const host = this.installer.registryHost(registry);
    if (host === 'registry.npmjs.org') { return this.localizedResourceText($r('app.string.desktop_plugin_registry_official')); }
    if (host === 'registry.npmmirror.com') { return this.localizedResourceText($r('app.string.desktop_plugin_registry_mirror')); }
    return host;
  }

  private failureRegistryList(): string {
    const names: string[] = [];
    for (const entry of this.installer.failureRegistries) { names.push(this.failureRegistryName(entry)); }
    const separator = this.localizedResourceText($r('app.string.desktop_plugin_install_failure_registry_separator'));
    return names.join(separator === '' ? ', ' : separator);
  }

  /**
   * WebUI `PluginManagerPage.tsx:1069-1086` failureText 的一句式失败分类副文，顺序逐条对齐：
   * incompatible-version（由 ErrorLines 兼容提示卡承担，这里返回 undefined 不重复）→ build-blocked 且无待批脚本
   * → spec-host 指明主机 → 多安装源全网络失败 → pnpm kind 映射 → Host 拒绝码 → 诊断 → 启用阶段失败 → 通用。
   */
  private failureSentence(): ResourceStr | undefined {
    const installer = this.installer;
    if (installer.failureHasError && installer.failureErrorCode === 'incompatible-version') { return undefined; }
    if (installer.failureKind === 'build-blocked' && installer.pendingBuilds.length === 0) {
      return $r('app.string.desktop_plugin_install_failure_build_blocked_manual');
    }
    if (installer.failureFailedAt === 'spec-host' && installer.failureHost !== '') {
      return $r('app.string.desktop_plugin_install_failure_network_host', installer.failureHost);
    }
    if (installer.failureFailedAt === 'registry' &&
      (installer.failureKind === 'network' || installer.failureKind === 'timeout') &&
      installer.failureRegistries.length > 1) {
      return $r('app.string.desktop_plugin_install_failure_network_all', this.failureRegistryList());
    }
    if (installer.failureKind !== '') {
      switch (installer.failureKind) {
        case 'pnpm-missing': return $r('app.string.desktop_plugin_install_failure_pnpm_missing');
        case 'timeout': return $r('app.string.desktop_plugin_install_failure_timeout');
        case 'not-found': return $r('app.string.desktop_plugin_install_failure_not_found');
        case 'no-matching-version': return $r('app.string.desktop_plugin_install_failure_no_matching_version');
        case 'network': return $r('app.string.desktop_plugin_install_failure_network');
        case 'disk-full': return $r('app.string.desktop_plugin_install_failure_disk_full');
        case 'permission': return $r('app.string.desktop_plugin_install_failure_permission');
        case 'build-blocked': return $r('app.string.desktop_plugin_install_failure_build_blocked');
        case 'integrity': return $r('app.string.desktop_plugin_install_failure_integrity');
        default: return $r('app.string.desktop_plugin_install_failure_generic');
      }
    }
    if (installer.failureHasError) {
      switch (installer.failureErrorCode) {
        case 'unsupported-platform': return $r('app.string.desktop_plugin_install_failure_platform');
        case 'not-bundle': return $r('app.string.desktop_plugin_install_failure_not_bundle');
        case 'already-installed': return $r('app.string.desktop_plugin_install_failure_already_installed');
        case 'invalid-spec': return $r('app.string.desktop_plugin_install_failure_invalid_spec');
        case 'unknown-plugin': return $r('app.string.desktop_plugin_install_failure_unknown_plugin');
        case 'ambiguous-install': return $r('app.string.desktop_plugin_install_failure_ambiguous_install');
        case 'unexpected-package': return $r('app.string.desktop_plugin_install_failure_unexpected_package');
        case 'stale-approval': return $r('app.string.desktop_plugin_install_build_approval_stale');
        case 'operation-error':
          return installer.failureReason !== '' ? installer.failureReason :
            $r('app.string.desktop_plugin_install_failure_operation_error');
        default: return this.problemText();
      }
    }
    if (installer.failureReason !== '') { return installer.failureReason; }
    if (installer.failureStage === 'enable' && installer.failureEnabled) {
      return $r('app.string.desktop_plugin_install_failure_enabling');
    }
    if (installer.problem !== '' && installer.failureStage !== 'enable') { return this.problemText(); }
    return $r('app.string.desktop_plugin_install_failure_generic');
  }

  /** G-01：原始 Host/pnpm 诊断只在 `operation-error` 且有 `diagnostic` 时进入 ErrorLines（WebUI 同口径）。 */
  private failureRawDiagnostic(): string {
    return this.installer.phase === 'failed' && this.installer.failureHasError &&
      this.installer.failureErrorCode === 'operation-error' ? this.installer.failureReason : '';
  }

  @Builder
  private IdleFooter() {
    // WebUI `PluginManagerPage.tsx:1275-1289` `.installFooter`：gap 20，warn 安全提示卡 + 全宽主按钮（40 高）。
    Column({ space: 20 }) {
      Row({ space: 8 }) {
        Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no')
          .margin({ top: 2 })
        Column({ space: 4 }) {
          Text($r('app.string.desktop_plugin_install_guide_safety')).fontSize(Fs.CAPTION)
            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_secondary')).width('100%')
          Text($r('app.string.desktop_plugin_install_upgrade_notice')).fontSize(Fs.CAPTION)
            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_secondary')).width('100%')
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.key('desktopPluginInstallSafety').width('100%').alignItems(VerticalAlign.Top)
        .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Row({ space: 6 }) {
          if (this.installer.phase === 'checking') {
            LoadingProgress().width(14).height(14)
              .color($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')
          }
          Text(this.installer.phase === 'checking' ? $r('app.string.desktop_plugin_install_checking') :
            $r('app.string.desktop_plugin_install_run')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }.justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
      }.key('desktopPluginInstallInspect').width('100%').height(40).borderRadius(Radius.M)
        .backgroundColor(this.primaryFill('inspect', this.installer.phase === 'idle' && this.installer.spec.trim().length > 0))
        .enabled(this.installer.phase === 'idle' && this.installer.spec.trim().length > 0)
        .opacity(this.installer.phase === 'idle' && this.installer.spec.trim().length > 0 ? 1 : 0.4)
        .onHover((isHover: boolean): void => {
          this.setHover('inspect', isHover && this.installer.phase === 'idle' && this.installer.spec.trim().length > 0);
        })
        .onClick((): void => { if (this.installer.phase === 'idle') { this.installer.inspect(); } })
        .hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  @Builder
  private Buttons() {
    // WebUI `PluginManagerPage.tsx:1236-1241` + `Button.module.css:2-25,56-66`：outline md（h36/r12/0 14/0.5 border-l3/
    // 透明底、label-primary 字，hover interactive-bg-hover）；primary 安装钮已对齐（NORMAL + primaryFill）。
    Row({ space: 8 }) {
      Blank()
      Button($r('app.string.desktop_plugin_install_close'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallCloseFooter').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
        .backgroundColor(this.hoverKey === 'closeFooter' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
        .onHover((isHover: boolean): void => { this.setHover('closeFooter', isHover); })
        .onClick(this.onClose).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
      Button(this.installer.refused() ? $r('app.string.desktop_plugin_install_retry_action') :
        $r('app.string.desktop_plugin_install_run'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallConfirm').height(36).borderRadius(Radius.M).defaultFocus(true)
        .backgroundColor(this.primaryFill('confirm', !this.installer.catalogChecking))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .enabled(!this.installer.catalogChecking).opacity(this.installer.catalogChecking ? 0.4 : 1)
        .onHover((isHover: boolean): void => { this.setHover('confirm', isHover && !this.installer.catalogChecking); })
        .onClick((): void => { this.installer.start(); }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  @Builder
  private WizardButtons() {
    // WebUI `.wizardFoot`（`PluginManagerPage.tsx:1544-1569`、`PluginManagerPage.module.css:1323-1333`）
    // 右侧动作：pending 取消（outline）、failed 更换安装源（outline）/重试（primary）；`.footAction` 高 32、radius-md。
    if (this.installer.busy()) {
      if (this.installer.phase === 'unconfirmed' || (this.installer.phase === 'applying' && this.installer.hasProblem())) {
        // WebUI `PluginManagerPage.tsx:1551-1564` + `.footAction`（css:1330-1333）+ `Button.module.css:18-21,28-34,56-66`：
        // sm outline + footAction 覆盖为 h32/r12，0 10 内距、12/18、0.5 border-l3、透明底，hover interactive-bg-hover。
        Button($r('app.string.desktop_plugin_install_recover'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginInstallRecover').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')) // token-exempt: Button.module.css sm 12/18
          .backgroundColor(this.hoverKey === 'recover' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .onHover((isHover: boolean): void => { this.setHover('recover', isHover); })
          .onClick((): void => { this.installer.recover(); }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
      }
      if (this.installer.phase !== 'applying') {
        Button(this.installer.phase === 'cancelling' ? $r('app.string.desktop_plugin_install_phase_cancelling') :
          $r('app.string.desktop_plugin_install_cancel_run'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginInstallCancel').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')) // token-exempt: Button.module.css sm 12/18
          .backgroundColor(this.hoverKey === 'cancelRun' && this.installer.canCancel() ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .enabled(this.installer.canCancel()).opacity(this.installer.canCancel() ? 1 : 0.4)
          .onHover((isHover: boolean): void => { this.setHover('cancelRun', isHover && this.installer.canCancel()); })
          .onClick((): void => { this.installer.cancel(); }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
      }
    } else if (this.installer.phase === 'failed' && !this.installer.canApproveBuilds()) {
      if (this.installer.canChangeFailedRegistry()) {
        Button($r('app.string.desktop_plugin_registry_change'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginInstallChangeRegistry').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')) // token-exempt: Button.module.css sm 12/18
          .backgroundColor(this.hoverKey === 'changeRegistry' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .onHover((isHover: boolean): void => { this.setHover('changeRegistry', isHover); })
          .onClick((): void => {
            this.openRegistryAfterEdit = true;
            if (!this.installer.changeFailedRegistry()) { this.openRegistryAfterEdit = false; }
          }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
      }
      Button($r('app.string.desktop_plugin_install_retry_action'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallRetry').height(32).borderRadius(Radius.M)
        .backgroundColor(this.primaryFill('retry', true))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .onHover((isHover: boolean): void => { this.setHover('retry', isHover); })
        .onClick((): void => { this.installer.retry(); }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.COMPACT)
    }
  }

  @Builder
  private WizardFoot() {
    // WebUI `.wizardFoot{justify-content:space-between;gap:12}`：左详情开关（bundled 不显示），右动作组。
    Row({ space: 12 }) {
      if (!this.installer.bundled) {
        this.DetailsToggle()
      } else {
        Blank()
      }
      Row({ space: 8 }) {
        this.WizardButtons()
      }
    }.width('100%').alignItems(VerticalAlign.Center).justifyContent(FlexAlign.SpaceBetween)
  }

  @Builder
  private DoneWide() {
    // WebUI `PluginManagerPage.tsx:1604-1608` + `.wide{width:100%;height:40;justify-content:center;border-radius:md}`：
    // done 态的整宽主按钮（可启用则「立即启用」，否则「完成」）。
    if (this.installer.offersEnable()) {
      Button($r('app.string.desktop_plugin_install_enable_now'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallEnable').width('100%').height(40).borderRadius(Radius.M)
        .backgroundColor(this.primaryFill('enable', !this.installer.enabling))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .enabled(!this.installer.enabling).opacity(this.installer.enabling ? 0.4 : 1)
        .onHover((isHover: boolean): void => { this.setHover('enable', isHover && !this.installer.enabling); })
        .onClick(this.onEnable).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
    } else {
      Button($r('app.string.desktop_plugin_install_finish'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPluginInstallDoneClose').width('100%').height(40).borderRadius(Radius.M)
        .backgroundColor(this.primaryFill('done', true))
        .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        .onHover((isHover: boolean): void => { this.setHover('done', isHover); })
        .onClick(this.onClose).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
    }
  }

  @Builder
  private WizardHead() {
    // WebUI `PluginManagerPage.tsx:1478-1496` + `PluginManagerPage.module.css:1203-1243` `.wizardHead{min-height:24}`：
    // 左侧返回/编辑（done 态为空占位，`wizardBack` 15/600 + 4 间距箭头），右侧关闭 24×24（`.wizardClose`）。
    Row() {
      if (this.wizardBackVisible()) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_browser_chevron_left_outline')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('sys.color.font_primary')).draggable(false).accessibilityLevel('no')
            Text(this.wizardBackLabel()).fontSize(Fs.SUBHEAD).lineHeight(22).fontWeight(600)
              .fontColor($r('sys.color.font_primary'))
          }
        }.key('desktopPluginInstallBack').height(24).padding(0).borderRadius(Radius.XS)
          .enabled(this.wizardBackEnabled())
          .accessibilityText(this.wizardBackAria())
          .onClick((): void => {
            if (this.wizardBackEnabled()) {
              if (this.installer.busy()) { this.installer.cancel(); } else { this.installer.edit(); }
            }
          }).hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false)
      } else {
        Blank()
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
          .colorFilter(this.hoverKey === 'wizardClose' ?
            $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
          .draggable(false).accessibilityLevel('no')
      }.width(24).height(24).padding(0).borderRadius(Radius.S)
        .key('desktopPluginInstallClose')
        .backgroundColor(this.hoverKey === 'wizardClose' ? $r('app.color.desktop_surface_layer3') : Color.Transparent)
        .onHover((isHover: boolean): void => { this.setHover('wizardClose', isHover); })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.installer.canCancel() ? $r('app.string.desktop_plugin_install_close_cancels') :
          $r('app.string.desktop_plugin_install_close')).onClick(this.onClose).hoverEffect(HoverEffect.None)
    }.width('100%').constraintSize({ minHeight: 24 }).justifyContent(FlexAlign.SpaceBetween)
      .alignItems(VerticalAlign.Center)
  }

  @Builder
  private Header() {
    Row() {
      if (this.installer.canRecoverGithub()) {
        Text(this.installer.githubTimedOut() ? $r('app.string.desktop_plugin_install_github_timeout_title') :
          $r('app.string.desktop_plugin_install_github_failed_title')).key('desktopPluginInstallGithubTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium)
      } else if (this.installer.phase === 'review') {
        Text(this.installer.refused() ? $r('app.string.desktop_plugin_install_refused_title') :
          $r('app.string.desktop_plugin_install_confirm_title')).key('desktopPluginInstallTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium)
      } else {
        Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium)
      }
      Blank()
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')
      }.width(28).height(28).padding(0).borderRadius(Radius.S)
        .key('desktopPluginInstallClose')
        .backgroundColor(this.hoverKey === 'headerClose' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .onHover((isHover: boolean): void => { this.setHover('headerClose', isHover); })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.installer.canCancel() ? $r('app.string.desktop_plugin_install_close_cancels') :
          $r('app.string.desktop_plugin_install_close')).onClick(this.onClose).hoverEffect(HoverEffect.None)
    }.width('100%').padding(this.headerPadding())
  }

  private dialogTitle(): Resource {
    if (this.wizardPhase()) { return this.phaseTitle(); }
    if (this.installer.canRecoverGithub()) {
      return this.installer.githubTimedOut() ? $r('app.string.desktop_plugin_install_github_timeout_title') :
        $r('app.string.desktop_plugin_install_github_failed_title');
    }
    if (this.installer.phase === 'review') {
      const refused = this.installer.refused();
      return refused ? $r('app.string.desktop_plugin_install_refused_title') :
        $r('app.string.desktop_plugin_install_confirm_title');
    }
    return $r('app.string.desktop_plugin_install_add');
  }

  @Builder
  private ErrorLines() {
    if (this.installer.bundleNotice) {
      Text(this.bundleMessage()).key(this.errorKey('desktopPluginInstallProblem', this.bundleMessage()))
        .fontSize(Fs.COMPACT)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
        .onAppear((): void => { this.announce(this.bundleMessage()); })
        .onDisAppear((): void => { this.resetAnnounced(this.bundleMessage()); })
    } else if (this.installer.compatibility !== undefined) {
      DesktopPluginCompatibilityNotice({ problem: this.installer.compatibility })
    } else if (this.installer.catalogTargetChanged) {
      Text($r('app.string.desktop_plugin_install_catalog_stale')).key('desktopPluginInstallCatalogStale')
        .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
        .onAppear((): void => { this.announce($r('app.string.desktop_plugin_install_catalog_stale')); })
        .onDisAppear((): void => { this.resetAnnounced($r('app.string.desktop_plugin_install_catalog_stale')); })
    } else if (this.installer.hasProblem() && this.installer.phase !== 'failed') {
      Text(this.problemText())
        .key(this.errorKey('desktopPluginInstallProblem', this.problemText())).fontSize(Fs.COMPACT)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%').copyOption(CopyOptions.InApp)
        .onAppear((): void => { this.announce(this.problemText()); })
        .onDisAppear((): void => { this.resetAnnounced(this.problemText()); })
    } else if (this.failureRawDiagnostic() !== '') {
      Text(this.failureRawDiagnostic())
        .key(this.errorKey('desktopPluginInstallProblem', this.failureRawDiagnostic())).fontSize(Fs.COMPACT)
        .fontColor($r('app.color.desktop_state_error_primary')).width('100%').copyOption(CopyOptions.InApp)
        .onAppear((): void => { this.announce(this.failureRawDiagnostic()); })
        .onDisAppear((): void => { this.resetAnnounced(this.failureRawDiagnostic()); })
    }
  }

  @Builder
  private ResultNotes() {
    if (this.installer.phase === 'done') {
      Column({ space: 8 }) {
        if (this.installer.receipt?.noDependency) {
          Text($r('app.string.desktop_plugin_install_receipt_no_dependency')).key('desktopPluginInstallNoDependency')
            .width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_state_success_background'))
            .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('sys.color.font_primary'))
        }
        if (this.installer.restartRequired) {
          Text(this.installer.receipt === undefined ? $r('app.string.desktop_plugin_install_restart') : this.restartReceipt())
            .key('desktopPluginInstallRestartReceipt').width('100%')
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
            .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('sys.color.font_primary'))
        }
        if (this.installer.receipt?.versionNotice !== undefined) {
          Text($r('app.string.desktop_plugin_install_receipt_other_version', this.installer.receipt.versionNotice.installed,
            this.installer.receipt.versionNotice.inspected, this.installer.receipt.versionNotice.exact))
            .key('desktopPluginInstallOtherVersion').width('100%')
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
            .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('sys.color.font_primary'))
        }
        if (this.installer.approvedBuilds.length > 0) {
          Text($r('app.string.desktop_plugin_install_build_approval_receipt', this.installer.approvedBuilds.join(', ')))
            .key('desktopPluginInstallBuildApprovalReceipt').width('100%')
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_state_success_background'))
            .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('sys.color.font_primary'))
            .copyOption(CopyOptions.InApp)
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  private Body() {
    if (this.idleForm()) {
      this.IdleBody()
    } else {
      if (this.installer.canRecoverGithub()) {
        this.GithubRecovery()
      } else {
        if (this.wizardPhase()) { this.WizardHero() }
        this.Identity()
        if (this.installer.canApproveBuilds()) { this.BuildApproval() }
        this.ResultNotes()
        this.ErrorLines()
      }
    }
  }

  @Builder
  private FooterActions() {
    if (this.installer.canRecoverGithub()) {
      this.GithubActions()
    } else if (this.idleForm()) {
      this.IdleFooter()
    } else {
      this.Buttons()
    }
  }

  build() {
    // WebUI：`PluginManagerPage.module.css:1171-1198` `.wizard{padding:16px 20px 0;gap:16}` 叠在
    // `Modal.module.css:33-48` 的卡片底距 24 上；其余阶段是标准 Modal（header 22/24/12、description 0 24、
    // body 8/20 + 左右 24、footer 间隔 20 + 底距 24，见 `Modal.module.css:70-151`）。
    Column() {
      if (this.wizardPhase()) {
        Column({ space: 16 }) {
          this.WizardHead()
          Scroll() {
            Column({ space: 16 }) {
              this.Body()
              this.WizardFoot()
              if (!this.installer.bundled) { this.DetailsBody() }
            }.width('100%').alignItems(HorizontalAlign.Start)
          }.width('100%').constraintSize({ maxHeight: this.wizardScrollMax })
            .align(Alignment.TopStart).scrollBar(BarState.Auto)
          if (this.installer.phase === 'done') { this.DoneWide() }
        }.width('100%').padding({ left: 20, right: 20, top: 16, bottom: 24 }).alignItems(HorizontalAlign.Start)
      } else {
        Column() {
          this.Header()
          if (this.showDescription()) {
            this.Description()
            Column({ space: 12 }) {
              this.Body()
            }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 20 }).alignItems(HorizontalAlign.Start)
          } else if (this.installer.canRecoverGithub()) {
            this.GithubRecovery()
          } else {
            Column({ space: 12 }) {
              this.Body()
            }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 8 }).alignItems(HorizontalAlign.Start)
          }
          Column() {
            this.FooterActions()
          }.width('100%').padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
    }.key('desktopPluginInstallDialog').width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG).accessibilityText(this.dialogTitle())
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
