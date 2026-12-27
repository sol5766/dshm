import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS, DESKTOP_TYPE_BADGE_LINE } from '../desktop/DesktopSurfaceTokens';
import { outlineFocusBox } from '../desktop/DesktopFocus';
export enum DesktopModelProviderBadge {
  NONE,
  MISSING,
  CONFIGURED,
  SIGNED_IN
}

/** Pass the named credential's status. A derived fallback has no badge of its own. */
export function desktopModelProviderBadge(accountSignedIn: boolean, credentialRef: string,
  credentialConfigured: boolean | undefined): DesktopModelProviderBadge {
  if (accountSignedIn) { return DesktopModelProviderBadge.SIGNED_IN; }
  if (credentialConfigured === true) { return DesktopModelProviderBadge.CONFIGURED; }
  if (credentialRef && credentialConfigured === false) { return DesktopModelProviderBadge.MISSING; }
  return DesktopModelProviderBadge.NONE;
}

@Component
export struct DesktopModelProviderRowHead {
  @Prop rowKey: string = '';
  @Prop label: ResourceStr = '';
  @Prop credential: DesktopModelProviderBadge = DesktopModelProviderBadge.NONE;
  @Prop declared: boolean = false;
  @Prop editable: boolean = false;
  @Prop removable: boolean = false;
  @Prop editing: boolean = false;
  @Prop writable: boolean = false;
  @Prop editReady: boolean = true;
  @State private editHovered: boolean = false;
  @State private removeHovered: boolean = false;
  onEdit: () => void = (): void => {};
  onRemove: () => void = (): void => {};

  private providerName(): string {
    const label = this.label;
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? this.rowKey;
  }

  @Builder
  private CredentialBadge() {
    if (this.credential === DesktopModelProviderBadge.SIGNED_IN) {
      Row({ space: 6 }) {
        Circle().width(8).height(8).fill($r('app.color.desktop_state_success_primary')).accessibilityLevel('no')
        Text($r('app.string.desktop_model_provider_row_signed_in'))
          .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_state_success_primary'))
      }.key('desktopModelProviderCredential-' + this.rowKey).flexShrink(0)
    } else if (this.credential !== DesktopModelProviderBadge.NONE) {
      // WebUI `.credentialMissing`（ModelsSection.module.css:127-135）是单个 flex:none 组：
      // 圆点与缺失文案一起换行，gap 6；`.credentialDot`（:108-116）8×8。
      Row({ space: 6 }) {
        Circle().key('desktopModelProviderCredential-' + this.rowKey).width(8).height(8).flexShrink(0)
          // WebUI `.credentialDotMissing`（ModelsSection.module.css:122-124）用 state-error-primary；
          // `.credentialDotConfigured`（:118-120）用 state-success-primary（系统 confirm）。
          .fill(this.credential === DesktopModelProviderBadge.MISSING ?
            $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary'))
          .accessibilityRole(AccessibilityRoleType.IMAGE)
          .accessibilityText(this.credential === DesktopModelProviderBadge.MISSING ?
            $r('app.string.desktop_model_provider_row_credential_missing') :
            $r('app.string.desktop_model_provider_row_credential_configured'))
        if (this.credential === DesktopModelProviderBadge.MISSING) {
          // 可见文字与圆点共用同一资源，读屏由圆点播报一次。
          Text($r('app.string.desktop_model_provider_row_credential_missing'))
            .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_state_error_primary'))
            .accessibilityLevel('no').flexShrink(0)
        }
      }.flexShrink(0)
    }
  }

  build() {
    Row({ space: 10 }) {
      // WebUI `.rowIdentity`（ModelsSection.module.css:79-85）：wrap 容错 + gap 6/2。
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(2) } }) {
        Text(this.label).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary')).flexShrink(1).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.editing && this.rowKey !== this.providerName()) {
          // WebUI `.editorRoute`（ModelsSection.module.css:304-308）= 12/18 label-tertiary，展开编辑时附在名称后。
          Text(this.rowKey).key('desktopModelProviderRoute-' + this.rowKey)
            .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_surface_label_tertiary'))
            .flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (this.declared) {
          Text($r('app.string.desktop_model_provider_row_custom')).key('desktopModelProviderCustom-' + this.rowKey)
            .fontSize(Fs.MICRO).lineHeight(16).fontColor($r('app.color.desktop_surface_label_secondary')).flexShrink(0)
            .padding({ top: 1, bottom: 1, left: 6, right: 6 }).borderRadius(DESKTOP_RADIUS_XS)
            // WebUI `.rowTag`（ModelsSection.module.css:98-106）0.5px border-l3 → desktop_hairline_l3
            //（亮 #1F000000 / 暗 #29FFFFFF，与 desktop_chrome_divider 同值）。
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        }
        this.CredentialBadge()
      }.layoutWeight(1)
      if (this.editable || this.removable) {
        // E2 D-M15：行内按钮圆角 r8（radius-sm）——ModelsSection.module.css:205-213 .rowActions
        // secondaryButton/dangerButton{height:28; padding:0 10; border-radius:var(--dsw-radius-sm=8); font-size:12}。
        Row({ space: 4 }) {
          if (this.editable) {
            Button($r('app.string.desktop_model_provider_row_edit'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopModelProviderEdit-' + this.rowKey).height(28)
              .focusBox(outlineFocusBox()).focusOnTouch(false)
              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION).fontWeight(FontWeight.Normal).fontColor($r('app.color.desktop_surface_label_primary'))
              .enabled(this.editReady).opacity(this.editReady ? 1 : 0.4)
              .hoverEffect(HoverEffect.None).stateEffect(false)
              // WebUI `.secondaryButton:hover` = interactive-bg-hover-solid。
              .backgroundColor(this.editReady && this.editHovered ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
              .onHover((hovered: boolean): void => { this.editHovered = hovered; })
              // WebUI `.secondaryButton`（ModelsSection.module.css:185-190）：0.5px border-l3。
              .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).borderRadius(Radius.S)
              .accessibilityText($r('app.string.desktop_model_provider_row_edit_named', this.providerName()))
              .accessibilitySelected(this.editing).onClick(this.onEdit)
              .onDisAppear((): void => { this.editHovered = false; })
          }
          if (this.removable) {
            Button($r('app.string.desktop_model_provider_row_remove'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopModelProviderRemove-' + this.rowKey).height(28).borderRadius(Radius.S)
              .focusBox(outlineFocusBox()).focusOnTouch(false)
              .hoverEffect(HoverEffect.None).stateEffect(false).opacity(this.writable ? 1 : 0.4)
              // WebUI `.dangerButton:hover` = interactive-bg-hover-danger。
              .backgroundColor(this.writable && this.removeHovered ? $r('app.color.desktop_surface_hover_danger') : Color.Transparent)
              .onHover((hovered: boolean): void => { this.removeHovered = hovered; })
              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION)
              // WebUI `.rowActions .dangerButton`（ModelsSection.module.css:204-219, 228-235）：
              // 12 号字、state-error-primary 墨色。
              .fontColor($r('app.color.desktop_state_error_primary')).fontWeight(FontWeight.Normal)
              .accessibilityText($r('app.string.desktop_model_provider_row_remove_named', this.providerName()))
              .enabled(this.writable).onClick((): void => { if (this.writable) { this.onRemove(); } })
              .onDisAppear((): void => { this.removeHovered = false; })
          }
        }.flexShrink(0)
      }
    }.key('desktopModelProviderHead-' + this.rowKey).width('100%').constraintSize({ minHeight: 28 }).alignItems(VerticalAlign.Center)
  }
}
