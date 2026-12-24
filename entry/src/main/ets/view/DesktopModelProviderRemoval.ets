import { KeyCode } from '@kit.InputKit';
import { window } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { deriveKeyRef, Fs, Radius } from 'appstate';
import { getArray, getBoolean, getField, getNumber, getString } from 'connection';
import { CREDENTIALS_DESCRIBE_ENDPOINT, CREDENTIALS_UNSET_ENDPOINT, SETTINGS_CONFLICT, SETTINGS_DESCRIBE_ENDPOINT,
  SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import { dialogMaterial } from 'platform';
import { DesktopHostActions, desktopHostProblem } from '../desktop/DesktopHostActions';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_PANEL } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

export interface DesktopModelProviderRemovalTarget {
  provider: string;
  label: string;
  namespace: string;
  path: string[];
  managedRef: string;
  revision: number;
}

function valueAtPath(input: Object | undefined, path: string[]): Object | undefined {
  let value = input;
  for (const part of path) {
    if (value !== undefined && Array.isArray(value)) {
      const wrapped: Record<string, Object> = { 'items': value };
      value = getArray(wrapped, 'items')?.[Number(part)];
    } else {
      value = getField(value, part);
    }
  }
  return value;
}

/** One confirmed deletion. A retry continues after a successful credential removal. */
class DesktopModelProviderRemovalTransaction {
  private credentialChecked: boolean = false;
  private credentialRemoved: boolean = false;
  private routeRequested: boolean = false;

  removedCredential(): boolean { return this.credentialRemoved; }

  async run(host: DesktopHostActions, target: DesktopModelProviderRemovalTarget): Promise<ResourceStr> {
    if (!target.provider || !target.namespace || !target.path.length || target.path.some((part: string): boolean => !part) ||
      !Number.isInteger(target.revision) || target.revision < 0 ||
      (target.managedRef !== '' && target.managedRef !== deriveKeyRef(target.provider))) {
      return $r('app.string.desktop_model_provider_removal_stale');
    }

    const reply = await host.call(SETTINGS_DESCRIBE_ENDPOINT);
    if (!reply.ok) { return desktopHostProblem(reply); }
    const document = getArray(reply.value, 'namespaces')?.find((row: Object): boolean =>
      getString(row, 'ns') === target.namespace);
    if (document === undefined || getBoolean(reply.value, 'writable') !== true) {
      return $r('app.string.desktop_model_provider_removal_unavailable');
    }
    if (valueAtPath(getField(document, 'base'), target.path) !== undefined) {
      return $r('app.string.desktop_model_provider_removal_stale');
    }
    const userValue = valueAtPath(getField(document, 'user'), target.path);
    if (userValue === undefined && this.routeRequested) { return ''; }
    if (userValue === undefined || getNumber(document, 'revision') !== target.revision) {
      return $r('app.string.desktop_model_provider_removal_stale');
    }

    if (target.managedRef && !this.credentialChecked) {
      const profile = valueAtPath(getField(document, 'value'), target.path);
      if (getString(profile, 'apiKeyEnv') !== target.managedRef) {
        return $r('app.string.desktop_model_provider_removal_stale');
      }
      const described = await host.call(CREDENTIALS_DESCRIBE_ENDPOINT, { 'refs': [target.managedRef] });
      if (!described.ok) { return desktopHostProblem(described); }
      const credential = getField(described.value, target.managedRef);
      const configured = getBoolean(credential, 'configured');
      if (configured === undefined || (configured && getBoolean(credential, 'writable') !== true)) {
        return $r('app.string.desktop_model_provider_removal_credential_changed');
      }
      if (configured) {
        const removed = await host.call(CREDENTIALS_UNSET_ENDPOINT, { 'ref': target.managedRef });
        if (!removed.ok) { return desktopHostProblem(removed); }
        this.credentialRemoved = true;
      }
      this.credentialChecked = true;
    }

    // Both endpoints are independent. The fixed revision also protects a profile replaced after preflight.
    const operation: Record<string, Object> = { 'op': 'unset', 'path': target.path };
    this.routeRequested = true;
    const removed = await host.call(SETTINGS_MUTATE_ENDPOINT,
      { 'ns': target.namespace, 'ops': [operation], 'expectedRevision': target.revision });
    if (!removed.ok) {
      return removed.error?.code === SETTINGS_CONFLICT ? $r('app.string.desktop_model_provider_removal_stale') :
        desktopHostProblem(removed);
    }
    return '';
  }
}

@Component
export struct DesktopModelProviderRemoval {
  @Prop target: DesktopModelProviderRemovalTarget;
  host?: DesktopHostActions;
  onClose: (changed: boolean) => void = (_changed: boolean): void => {};
  @State private busy: boolean = false;
  @State @Watch('problemChanged') private problem: ResourceStr = '';
  @State private confirmHovered: boolean = false;
  @State private cancelHovered: boolean = false;
  @State private closeHovered: boolean = false;
  private active: boolean = false;
  private finished: boolean = false;
  private announcedProblem: string = '';
  private dialogId: number = -1;
  private readonly transaction: DesktopModelProviderRemovalTransaction = new DesktopModelProviderRemovalTransaction();

  aboutToAppear(): void {
    this.active = true;
    const target = this.target;
    const confirmed: DesktopModelProviderRemovalTarget = {
      provider: target.provider, label: target.label || target.provider, namespace: target.namespace,
      path: target.path.slice(), managedRef: target.managedRef, revision: target.revision
    };
    this.openDialog(confirmed);
  }

  aboutToDisappear(): void {
    this.active = false;
    this.closeDialog();
  }

  /** WebUI ModelsSection.module.css:1214 `width:min(480px,100%)` + Modal.module.css:14 遮罩左右各 24 → 视口 - 48。 */
  private dialogWidth(fixed: number): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0 && Number.isFinite(rect.width)) {
          return Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48));
        }
      }
    } catch (_) {}
    return fixed;
  }

  private async openDialog(target: DesktopModelProviderRemovalTarget): Promise<void> {
    const prompt = this.getUIContext().getPromptAction();
    const host = this.host;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.Confirmation(target, host); },
        alignment: DialogAlignment.Center, width: this.dialogWidth(480), cornerRadius: DESKTOP_RADIUS_PANEL, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,
        onWillDismiss: (action): void => { if (!this.busy) { action.dismiss(); } },
        onDidDisappear: (): void => {
          this.dialogId = -1;
          if (this.active && !this.finished) { this.finish(false); }
        }
      });
      if (this.active && !this.finished) { this.dialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.active && !this.finished) {
        prompt.showToast({ message: $r('app.string.desktop_model_provider_removal_open_failed') });
        this.finish(false);
      }
    }
  }

  private closeDialog(): void {
    const dialogId = this.dialogId;
    this.dialogId = -1;
    if (dialogId >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialogId); }
  }

  private finish(changed: boolean): void {
    this.finished = true;
    this.closeDialog();
    this.onClose(changed);
  }

  private cancel(): void {
    if (this.active && !this.finished && !this.busy) { this.finish(false); }
  }

  private async confirm(target: DesktopModelProviderRemovalTarget, host?: DesktopHostActions): Promise<void> {
    if (!this.active || this.finished || this.busy || host === undefined) { return; }
    this.busy = true;
    this.problem = '';
    try {
      const problem = await this.transaction.run(host, target);
      if (!this.active) { return; }
      if (problem === '') { this.finish(true); }
      else { this.problem = problem; }
    } catch (_) {
      if (this.active) { this.problem = $r('app.string.desktop_model_provider_removal_failed'); }
    } finally {
      if (this.active) { this.busy = false; }
    }
  }

  private localized(resource: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private problemText(): string {
    const value = this.problem;
    if (typeof value === 'string') { return value; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
  }

  private errorText(unavailable: boolean): string {
    return unavailable ? this.localized($r('app.string.desktop_model_provider_removal_unavailable')) : this.problemText();
  }

  /** ModelsSection 删除失败提示（role=alert 语义）：问题文本变化时播报一次，以文本为键去重。 */
  private problemChanged(): void {
    if (!this.active) { this.announcedProblem = ''; return; }
    if (this.problem === '') { this.announcedProblem = ''; return; }
    const key = this.problemText();
    if (key.length === 0 || key === this.announcedProblem) { return; }
    this.announcedProblem = key;
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    const value = this.problem;
    if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
    else { event.textResourceAnnouncedForAccessibility = value; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  @Builder
  private Confirmation(target: DesktopModelProviderRemovalTarget, host?: DesktopHostActions) {
    // Modal.module.css:33-43,70-76,133-151：header 22/24/12，header→正文 +8，正文→footer 20，整体底 24。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_model_provider_removal_title', target.label))
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: WebUI 弹窗标题 16/24
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopModelProviderRemovalClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .backgroundColor(this.closeHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_model_provider_removal_close'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.busy).onClick((): void => { this.cancel(); })
          // WebUI Button.module.css:18-20 `.button:disabled{opacity:.4}`。
          .opacity(this.busy ? 0.4 : 1)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; })
          .hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Column({ space: 8 }) {
        Text(target.managedRef ? $r('app.string.desktop_model_provider_removal_description_with_key', target.label) :
          $r('app.string.desktop_model_provider_removal_description', target.label))
          .fontSize(Fs.SECONDARY).lineHeight(22).width('100%')
        if (this.problem !== '' || host === undefined) {
          // WebUI `.error`（ModelsSection.module.css:1186）：12/18、state-error-primary。
          Text(host === undefined ? $r('app.string.desktop_model_provider_removal_unavailable') : this.problem)
            .key('desktopModelProviderRemovalError').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
            .fontColor($r('app.color.desktop_state_error_primary'))
            .width('100%')
            .accessibilityDescription(this.errorText(host === undefined))
          if (this.transaction.removedCredential()) {
            Text($r('app.string.desktop_model_provider_removal_partial')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 提示文字 12/18（W:ModelsSection.module.css:22-41）
              .fontColor($r('sys.color.font_secondary')).width('100%')
          }
        }
      }.width('100%').padding({ left: 24, right: 24, top: 8 })
      Row({ space: 8 }) {
        Button($r('app.string.desktop_model_provider_removal_cancel'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopModelProviderRemovalCancel').defaultFocus(true).height(36).borderRadius(Radius.M)
          .backgroundColor(this.cancelHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .fontColor($r('sys.color.font_primary'))
          .opacity(this.busy ? 0.4 : 1)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })
          .enabled(!this.busy).onClick((): void => { this.cancel(); }).fontSize(Fs.SECONDARY)
        // WebUI `.deleteConfirm`（ModelsSection.module.css:147-162）：outline 变体，描边/文字
        // state-error-primary，悬停底 interactive-bg-hover-danger（desktop_surface_hover_danger）。
        Button(this.busy ? $r('app.string.desktop_model_provider_removal_deleting', target.label) :
          $r('app.string.desktop_model_provider_removal_confirm', target.label), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopModelProviderRemovalConfirm').height(36).borderRadius(Radius.M)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .fontColor($r('app.color.desktop_state_error_primary'))
          .backgroundColor(this.confirmHovered && !this.busy && host !== undefined ?
            $r('app.color.desktop_surface_hover_danger') : Color.Transparent)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_state_error_primary') })
          .opacity(!this.busy && host !== undefined ? 1 : 0.4)
          .onHover((hovered: boolean): void => { this.confirmHovered = hovered; })
          .enabled(!this.busy && host !== undefined).onClick((): void => { this.confirm(target, host); }).fontSize(Fs.SECONDARY)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24, top: 20, bottom: 24 })
    }.key('desktopModelProviderRemovalDialog').width('100%')
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_model_provider_removal_title', target.label))
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        event.stopPropagation();
        this.cancel();
        return true;
      })
  }

  build() {
    Column() {}
  }
}
