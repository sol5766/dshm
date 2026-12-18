import { pasteboard, systemDateTime } from '@kit.BasicServicesKit';
import type { RpcResult } from 'connection';
import type { DesktopHostActions } from './DesktopHostActions';
import { DesktopRemoteConnectionModel, emptyDesktopRemoteConnection } from './DesktopRemoteConnectionModel';
import type { DesktopRemoteConnectionView, DesktopRemotePairing } from './DesktopRemoteConnectionModel';
import type { DesktopRemoteFeedbackAccess } from './DesktopRemoteFeedback';
import { Fs, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopSettingsDomainSlot, desktopDomainSlotHas } from './DesktopSettingsDomainSlot';
import type { DesktopSettingsDomainRegistration } from './DesktopSettingsDomainSlot';

async function copyRemoteAddress(text: string): Promise<boolean> {
  try {
    await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text));
    return true;
  } catch (_) { return false; }
}

@Component
export struct DesktopRemoteConnection {
  host?: DesktopHostActions;
  feedback?: DesktopRemoteFeedbackAccess;
  /** 宿主启动链接：原版远程连接的正文与扩展槽由同源沙箱页承载。 */
  @Prop launchUrl: string = '';
  /** 真实槽位注册表：正文 / 扩展槽各自有注册项时才挂 WebView。 */
  @Prop domainRegistrations: DesktopSettingsDomainRegistration[] = [];
  @Prop codeFamily: string = 'monospace';
  @State private view: DesktopRemoteConnectionView = emptyDesktopRemoteConnection();
  /** R13 V-08：outline sm（hover interactive-bg-hover-solid）与 primary sm（hover primary-hover）的 hover 泳道。 */
  @State private hoveredOutlineId: string = '';
  @State private hoveredPrimaryId: string = '';
  private model?: DesktopRemoteConnectionModel;

  aboutToAppear(): void {
    const host = this.host;
    if (host === undefined) { return; }
    const model = new DesktopRemoteConnectionModel(
      (method: string, body: Record<string, Object | null>): Promise<RpcResult> => host.call(method, body, 15000, undefined, true),
      copyRemoteAddress, (): number => systemDateTime.getUptime(systemDateTime.TimeType.STARTUP),
      (view: DesktopRemoteConnectionView): void => { if (this.host === host) { this.view = view; } }, this.feedback);
    this.model = model;
    model.reload();
  }

  aboutToDisappear(): void {
    this.model?.stop();
    this.model = undefined;
    this.view = emptyDesktopRemoteConnection();
  }

  private waiting(): boolean {
    return this.view.phase === 'loading' || this.view.phase === 'creating' || this.view.phase === 'cancelling';
  }

  private statusProblem(): Resource {
    switch (this.view.statusError) {
      case 'create': return $r('app.string.desktop_remote_connection_create_failed');
      case 'cancel': return $r('app.string.desktop_remote_connection_cancel_failed');
      case 'status': return $r('app.string.desktop_remote_connection_status_failed');
      default: return $r('app.string.desktop_remote_connection_load_failed');
    }
  }

  @Builder
  private Caution(label: Resource) {
    // WebUI dsh-client-remote-connection/src/client/RemoteConnectionSection.module.css:197-219
    // `.caution{display:flex;gap:8px;padding:12px;border:0.5px 40% warn;border-radius:lg(16);
    // background:state-warn-tertiary}` + `.cautionIcon{margin-top:2px;color:state-warn-primary}`
    // + :64-70 `.warning{13/20}`；R51-6 F04：描边取既有 desktop_state_warn_border（= #66F59E0B，warn 40%），
    // 图标复用 dsh_permission_warning_outline（与 WebUI warning-outline 圆叹号同路径、16px、warn 色）。
    Row({ space: 8 }) {
      Image($r('app.media.dsh_permission_warning_outline')).width(16).height(16).margin({ top: 2 })
        .supportSvg2(true).draggable(false).colorFilter($r('app.color.desktop_state_warn_primary'))
        .accessibilityLevel('no')
      Text(label).fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_secondary')).layoutWeight(1)
    }.width('100%').alignItems(VerticalAlign.Top).padding(12).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  @Builder
  private CredentialWarning(link: boolean) {
    // 同 RemoteConnectionSection.module.css:197-231：`.caution`（padding 12 / r16 / 0.5 warn 40% /
    // state-warn-tertiary）+ `.cautionIcon` 16px 圆叹号（margin-top 2）+ `.cautionBody{gap:4}`
    // + `.cautionTitle{13/20/500}` + `.warning{13/20 secondary}`。
    Row({ space: 8 }) {
      Image($r('app.media.dsh_permission_warning_outline')).width(16).height(16).margin({ top: 2 })
        .supportSvg2(true).draggable(false).colorFilter($r('app.color.desktop_state_warn_primary'))
        .accessibilityLevel('no')
      Column({ space: 4 }) {
        Text(link ? $r('app.string.desktop_remote_connection_link_warning_title') :
          $r('app.string.desktop_remote_connection_warning_title')).fontSize(Fs.COMPACT).lineHeight(20)
          .fontWeight(FontWeight.Medium)
        Text(link ? $r('app.string.desktop_remote_connection_link_warning') :
          $r('app.string.desktop_remote_connection_warning')).fontSize(Fs.COMPACT).lineHeight(20)
          .fontColor($r('sys.color.font_secondary'))
        if (this.view.http) {
          Text($r('app.string.desktop_remote_connection_http_warning')).fontSize(Fs.COMPACT).lineHeight(20)
            .fontColor($r('sys.color.font_secondary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(VerticalAlign.Top).padding(12).borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  @Builder
  private OutlineButton(label: Resource, id: string, enabled: boolean, action: () => void) {
    // WebUI 的复制/取消/重试都是 `<Button variant="outline" size="sm">`。尺寸取
    // dsh-client-ui-primitives/src/Button.module.css:28-34 `.sm{height:28;font-size:12;line-height:18;
    // padding:0 10;border-radius:radius-sm(8)}`；R13 V-08：描边改 `.outline` 的 border-l3
    // （desktop_hairline_l3），hover 叠 interactive-bg-hover-solid（desktop_surface_hover_solid），
    // disabled opacity .4 由 Button 默认禁用态承担。
    Button(label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key(id)
      .fontSize(Fs.CAPTION).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
      .backgroundColor(this.hoveredOutlineId === id && enabled ?
        $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredOutlineId = id; } else if (this.hoveredOutlineId === id) { this.hoveredOutlineId = ''; }
      })
      .fontColor($r('sys.color.font_primary')).focusBox(desktopFocusBox()).focusOnTouch(false)
      .enabled(enabled).onClick(action)
  }

  @Builder
  private StatusProblem() {
    // WebUI RemoteConnectionSection.module.css:226-230 `.error{padding:10px 12px;border-radius:md(12);
    // background:color-mix(in srgb, state-error-primary 10%, transparent)}`，字号行高取 :58-67 的 13/20。
    Text(this.statusProblem()).fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_primary'))
      .key('desktopRemoteConnectionStatusError').width('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_state_error_background_strong'))
    if (this.view.statusError === 'load' || this.view.statusError === 'status') {
      this.OutlineButton($r('app.string.desktop_remote_connection_retry'), 'desktopRemoteConnectionRetry', true,
        (): void => { this.model?.reload(); })
    }
  }

  @Builder
  private Address() {
    // WebUI RemoteConnectionSection.module.css:74-84 `.card{gap:16}`；原 10 → 16。
    Column({ space: 16 }) {
      Text($r('app.string.desktop_remote_connection_address_title')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      if (this.view.phase === 'loading' && !this.view.address) {
        LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')).key('desktopRemoteConnectionLoading')
          .accessibilityText($r('app.string.desktop_remote_connection_loading'))
      }
      if (this.view.availability !== 'available' && this.view.statusError) { this.StatusProblem() }
      if (this.view.address) {
        // WebUI RemoteConnectionSection.module.css:139-157 `.linkRow{gap:12}`、`.linkPreview{height:28;
        // padding:0 10;border:0.5px border-l2;border-radius:sm(8)}`、`.linkUrl{13/20}`。
        // 报告“不建议改”保留 maxLines(2) 替代右渐变遮罩，所以预览盒用 minHeight 28，折行时随行高长高。
        Row({ space: 12 }) {
          Row() {
            Text(this.view.address).key('desktopRemoteConnectionAddress').fontSize(Fs.COMPACT).lineHeight(20)
              .fontFamily(this.codeFamily).layoutWeight(1).maxLines(2).wordBreak(WordBreak.BREAK_ALL)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }.layoutWeight(1).constraintSize({ minHeight: 28 }).padding({ left: 10, right: 10 })
            // RemoteConnectionSection.module.css:153-164 `.linkPreview{border:0.5px border-l2}`。
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.S)
          this.OutlineButton($r('app.string.desktop_remote_connection_copy'), 'desktopRemoteConnectionCopy',
            !this.view.linkBusy, (): void => { this.model?.copy(); })
        }.width('100%')
      }
      if (this.view.linkWarning) { this.CredentialWarning(true) }
      // WebUI RemoteConnectionSection.module.css:74-91 `.card{padding:16px;border-radius:xl(20);
      // border:0.5px settings-card-stroke;background:settings-card-fill}`。
      // R51-6 F03：settings-card-fill → desktop_surface_layer2；stroke → desktop_hairline_l4。
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(Radius.XL)
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private InvitationPreview() {
    // WebUI RemoteConnectionSection.module.css:86-91 `.cardBody{gap:12}`；原 10 → 12。
    Column({ space: 12 }) {
      Row() {
        Stack({ alignContent: Alignment.Center }) {
          if (this.view.ticketAddress) {
            QRCode(this.view.ticketAddress).width('100%').height('100%').color(Color.Black).backgroundColor(Color.White)
              // WebUI RemoteConnectionSection.module.css:103-109 `.qr{border-radius:md(12)}`；原 8 → 12。
              .borderRadius(Radius.M).key('desktopRemoteConnectionQr')
              .accessibilityText($r('app.string.desktop_remote_connection_qr'))
          } else {
            LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')).key('desktopRemoteConnectionQrBusy')
              .accessibilityText(this.view.phase === 'cancelling' ? $r('app.string.desktop_remote_connection_cancelling') :
                (this.view.phase === 'creating' ? $r('app.string.desktop_remote_connection_creating') :
                  $r('app.string.desktop_remote_connection_loading')))
          }
        }.key('desktopRemoteConnectionQrFrame').width('100%').constraintSize({ maxWidth: 240 }).aspectRatio(1)
      }.width('100%').justifyContent(FlexAlign.Center)
      // WebUI RemoteConnectionSection.module.css:111-116 `.field{gap:12}`；原 10 → 12。
      Column({ space: 12 }) {
        Text($r('app.string.desktop_remote_connection_expires', String(this.view.seconds)))
          .key('desktopRemoteConnectionExpiry').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        this.CredentialWarning(false)
      }.key('desktopRemoteConnectionQrDetails').width('100%')
        // 同 :170-175 `.qrDetails{justify-content:center;margin-block-end:16}`；到期文字居中，
        // 警示块自身 width 100% 不受影响。
        .alignItems(HorizontalAlign.Center).margin({ bottom: 16 })
        .visibility(this.view.ticketAddress || this.view.retainDetails ? Visibility.Visible : Visibility.Hidden)
        .accessibilityLevel(this.view.ticketAddress || this.view.retainDetails ? 'auto' : 'no-hide-descendants')
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Invitation() {
    // WebUI RemoteConnectionSection.module.css:74-84 `.card{gap:16}`；原 10 → 16。
    Column({ space: 16 }) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_remote_connection_qr_title')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button(this.view.hasTicket || this.view.retainDetails || this.view.phase === 'used' ||
          this.view.phase === 'expired' || this.view.phase === 'replaced' ?
          $r('app.string.desktop_remote_connection_regenerate') : $r('app.string.desktop_remote_connection_generate'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key('desktopRemoteConnectionGenerate').enabled(!this.waiting())
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          // R13 V-08：行内主按钮 `Button size="sm" variant="primary"`（Button.module.css）：h28/r8/12-18/pad 0 10、
          // label-primary 底（desktop_action_fill）、foreground 字、hover primary-hover（desktop_approval_primary_hover）。
          .height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .fontSize(Fs.CAPTION).fontWeight(FontWeight.Normal)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.hoveredPrimaryId === 'generate' && !this.waiting() ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.hoveredPrimaryId = 'generate'; } else if (this.hoveredPrimaryId === 'generate') { this.hoveredPrimaryId = ''; }
          })
          .onClick((): void => { this.model?.create(); })
        if (this.view.hasTicket || this.view.phase === 'creating') {
          this.OutlineButton($r('app.string.desktop_remote_connection_cancel'), 'desktopRemoteConnectionCancel',
            !this.waiting(), (): void => { this.model?.cancel(); })
        }
      }.width('100%')
      if (this.view.ticketAddress || this.waiting()) {
        this.InvitationPreview()
      } else if (this.view.phase === 'expired' || this.view.phase === 'used' || this.view.phase === 'replaced') {
        Text(this.view.phase === 'expired' ? $r('app.string.desktop_remote_connection_expired') :
          (this.view.phase === 'used' ? $r('app.string.desktop_remote_connection_used') : $r('app.string.desktop_remote_connection_replaced')))
          .key('desktopRemoteConnectionQrOutcome').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
      }
      if (this.view.statusError) { this.StatusProblem() }
      // 同上 RemoteConnectionSection.module.css:74-91 `.card{padding:16px;border-radius:xl(20)}`；
      // R51-6 F03：补 settings-card-fill / stroke（desktop_surface_layer2 / desktop_hairline_l4）。
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(Radius.XL)
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private Pairing() {
    // WebUI PairingRequests.tsx:38 复用 RemoteConnectionSection.module.css:74-84 的 `.card`（gap 16）；
    // 原 10 → 16。
    Column({ space: 16 }) {
      Text($r('app.string.desktop_remote_connection_pairing_title')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      Text($r('app.string.desktop_remote_connection_pairing_description')).fontSize(Fs.COMPACT).lineHeight(19)
        .fontColor($r('sys.color.font_secondary'))
      if (this.view.pairing.length > 0) { this.Caution($r('app.string.desktop_remote_connection_pairing_permission')) }
      if (this.view.pairingError) {
        Text($r('app.string.desktop_remote_connection_pairing_read_failed')).fontSize(Fs.COMPACT)
          .fontColor($r('app.color.desktop_state_error_primary'))
        this.OutlineButton($r('app.string.desktop_remote_connection_pairing_retry'), 'desktopRemoteConnectionPairRetry',
          true, (): void => { this.model?.readPairing(); })
      } else if (this.view.pairingLoading && !this.view.pairingVisible) {
        LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary'))
          .accessibilityText($r('app.string.desktop_remote_connection_pairing_loading'))
      }
      ForEach(this.view.pairing, (row: DesktopRemotePairing): void => {
        // WebUI 配对请求行 dsh-client-remote-connection/src/client/PairingRequests.module.css:20-36
        // `.request{gap:12;padding:12px;border:0.5px border-l2;border-radius:md(12)}`、`.details{gap:8}`、
        // :46-52 `.code{16px/24;letter-spacing:2px}`、:54-59 `.sourceIp{gap:4px 8px}`（.section 13/20）。
        Row({ space: 12 }) {
          Column({ space: 8 }) {
            Text($r('app.string.desktop_remote_connection_pairing_code')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary'))
            Text(row.code.slice(0, 4) + ' ' + row.code.slice(4)).fontSize(Fs.TITLE_S).lineHeight(24)
              .letterSpacing(2).fontFamily(this.codeFamily)
              .key('desktopRemoteConnectionPairCode-' + row.id)
            Row({ space: 8 }) {
              Text($r('app.string.desktop_remote_connection_pairing_source')).fontSize(Fs.COMPACT)
                .fontColor($r('sys.color.font_secondary'))
              Text(row.sourceIp || $r('app.string.desktop_remote_connection_pairing_unknown')).fontSize(Fs.COMPACT)
                .fontColor($r('sys.color.font_secondary')).wordBreak(WordBreak.BREAK_ALL)
            }.width('100%')
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Button($r('app.string.desktop_remote_connection_pairing_approve'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopRemoteConnectionPairAllow-' + row.id).enabled(!this.view.pairingBusy)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // R13 V-08：PairingRequests 的确认钮 = primary sm（h28/r8/12-18/pad 0 10、action fill + foreground）。
            .height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .fontSize(Fs.CAPTION).fontWeight(FontWeight.Normal)
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .backgroundColor(this.hoveredPrimaryId === 'allow-' + row.id && !this.view.pairingBusy ?
              $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.hoveredPrimaryId = 'allow-' + row.id; }
              else if (this.hoveredPrimaryId === 'allow-' + row.id) { this.hoveredPrimaryId = ''; }
            })
            .onClick((): void => { this.model?.decide(row.id, 'allow'); })
          // R13 V-08：拒绝钮同属 `variant="outline" size="sm"`（PairingRequests.tsx:51-52）→ 复用 OutlineButton。
          this.OutlineButton($r('app.string.desktop_remote_connection_pairing_deny'), 'desktopRemoteConnectionPairDeny-' + row.id,
            !this.view.pairingBusy, (): void => { this.model?.decide(row.id, 'deny'); })
        }.width('100%').padding(12).borderRadius(Radius.M)
          // PairingRequests.module.css:20-28 `.request{border:0.5px border-l2}`。
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
      }, (row: DesktopRemotePairing): string => row.id)
    }.key('desktopRemoteConnectionPairing').width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(Radius.XL)
      // R51-6 F03：第三张卡同 settings-card-fill / stroke。
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  build() {
    // WebUI RemoteConnectionSection.module.css:11-13 `.settings{gap:28px}`；原 14 → 28。
    Column({ space: 28 }) {
      // WebUI RemoteConnectionSection.module.css:39-45 `.title{font-size:16px;line-height:24px;font-weight:500}`；
      // 原为 20 号，和插件页一级标题同为 20，层级冲突。
      Text($r('app.string.desktop_remote_connection_title')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
      if (this.view.availability === 'available') {
        Text($r('app.string.desktop_remote_connection_address_description')).fontSize(Fs.COMPACT).lineHeight(19)
          .fontColor($r('sys.color.font_secondary'))
      } else if (this.view.availability) {
        Column() {
          this.Caution(this.view.availability === 'unreachable-host' ? $r('app.string.desktop_remote_connection_unreachable') :
            $r('app.string.desktop_remote_connection_untrusted'))
        }.width('100%').key('desktopRemoteConnectionUnavailable')
      }
      this.Address()
      if (this.view.availability === 'available') { this.Invitation() }
      if (this.view.pairingVisible || this.view.pairingLoading || this.view.pairingError) { this.Pairing() }
      /*
       * 原版「远程连接」正文与扩展：原版设置分区的两个 root 槽。原生分区已经有自己的
       * 地址 / 邀请 / 配对卡；插件在这两个槽里追加的内容按原版位置排在分区末尾。
       */
      if (this.launchUrl.length > 0) {
        if (desktopDomainSlotHas(this.domainRegistrations, 'settings.remoteConnection.content')) {
          DesktopSettingsDomainSlot({ launchUrl: this.launchUrl, registered: true,
            domainSlot: 'settings.remoteConnection.content' })
        }
        if (desktopDomainSlotHas(this.domainRegistrations, 'settings.remoteConnection.extensions')) {
          DesktopSettingsDomainSlot({ launchUrl: this.launchUrl, registered: true,
            domainSlot: 'settings.remoteConnection.extensions' })
        }
      }
    }.key('desktopRemoteConnection').width('100%').alignItems(HorizontalAlign.Start)
  }
}
