import { LengthMetrics } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { openExternalUrl } from 'platform';
import {
  DesktopAccountSettingsBalances, DesktopAccountSettingsIdentity, DesktopAccountSettingsProfile, DesktopAccountSettingsWallet,
  desktopAccountPlatformHome, desktopAccountPlatformLink,
  emptyDesktopAccountSettingsIdentity
} from './DesktopAccountSettingsModel';
import type { DesktopAccountDetailsAccess, DesktopAccountDetailsSnapshot } from './DesktopAccountDetails';
import { Fs, Radius } from 'appstate';
import { DesktopSettingsDomainSlot, desktopDomainSlotHas } from './DesktopSettingsDomainSlot';
import type { DesktopSettingsDomainRegistration } from './DesktopSettingsDomainSlot';
import { desktopFocusBox } from './DesktopFocus';

interface DesktopAccountTopUpReturn {
  opened: boolean;
  departed: boolean;
}

@Component
export struct DesktopAccountSettings {
  details?: DesktopAccountDetailsAccess;
  @Prop @Watch('identityChanged') identity: DesktopAccountSettingsIdentity = emptyDesktopAccountSettingsIdentity();
  /** 宿主启动链接：原版首启登录槽（settings.models.sign-in）由同源沙箱页承载。 */
  @Prop launchUrl: string = '';
  /** 真实槽位注册表：只有登录槽确实有注册项时才挂 WebView。 */
  @Prop domainRegistrations: DesktopSettingsDomainRegistration[] = [];
  @StorageProp('dshDesktopVoiceForeground') @Watch('foregroundChanged') private foreground: boolean = true;
  @State private profile?: DesktopAccountSettingsProfile = undefined;
  @State private balances?: DesktopAccountSettingsBalances = undefined;
  @State private profileLoaded: boolean = false;
  @State private balanceLoaded: boolean = false;
  @State private avatarReady: boolean = false;
  @State private avatarFailed: boolean = false;
  @State private avatarImageEpoch: number = 0;
  @State private linkFailed: boolean = false;
  @State private infoUrl: string = '';
  @State private usageUrl: string = '';
  @State private topUpUrl: string = '';
  @State private usageHovered: boolean = false;
  @State private topUpHovered: boolean = false;
  private active: boolean = false;
  private stopDetails?: () => void;
  private profileRevision: number = -1;
  private lastIdentity?: DesktopAccountSettingsIdentity;
  private linkRequest: number = 0;
  private topUpReturn?: DesktopAccountTopUpReturn;
  private announcedStatus: string = '';

  aboutToAppear(): void {
    this.active = true;
    this.identityChanged();
    this.stopDetails = this.details?.observe((snapshot: DesktopAccountDetailsSnapshot): void => {
      this.detailsChanged(snapshot);
    });
    if (this.stopDetails === undefined) {
      this.profileLoaded = true;
      this.balanceLoaded = true;
      this.syncStatusAnnouncement();
    }
  }

  aboutToDisappear(): void {
    this.active = false;
    this.stopDetails?.();
    this.stopDetails = undefined;
    this.lastIdentity = undefined;
    this.linkRequest++;
    this.topUpReturn = undefined;
  }

  private identityChanged(): void {
    if (!this.active) { return; }
    const identity = this.identity;
    const previous = this.lastIdentity;
    this.infoUrl = identity.signedIn ? desktopAccountPlatformHome(identity.usageUrl) : '';
    this.usageUrl = identity.signedIn ? desktopAccountPlatformLink(identity.usageUrl) : '';
    this.topUpUrl = identity.signedIn ? desktopAccountPlatformLink(identity.topUpUrl) : '';
    if (previous !== undefined && previous.revision === identity.revision && previous.signedIn === identity.signedIn) { return; }
    this.lastIdentity = identity;
    this.linkRequest++;
    this.topUpReturn = undefined;
    this.linkFailed = false;
    if (!identity.signedIn) { this.announcedStatus = ''; }
  }

  private localized(resource: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private announce(message: ResourceStr): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
    else { event.textResourceAnnouncedForAccessibility = message; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private walletSummary(bonus: boolean): string {
    return this.walletRows(bonus).map((wallet: DesktopAccountSettingsWallet): string => wallet.text).join(' + ');
  }

  /**
   * WebUI AccountSection.tsx:162,172-173 `role="status"`：身份/余额从加载变为已加载时各播报一次；
   * 以内容为键去重，避免重复 build 或同一快照重播。
   */
  private syncStatusAnnouncement(): void {
    if (!this.active || !this.identity.signedIn) { return; }
    const keys: string[] = [];
    const parts: string[] = [];
    if (this.profileLoaded) {
      const contact = this.profile?.contact ?? '';
      keys.push('profile:' + (contact.length > 0 ? contact : '-unavailable'));
      parts.push(contact.length > 0 ? contact : this.localized($r('app.string.desktop_account_settings_profile_unavailable')));
    }
    if (this.balanceLoaded) {
      const normal = this.walletSummary(false);
      const unavailable = this.localized($r('app.string.desktop_account_settings_balance_unavailable'));
      keys.push('balance:' + normal);
      parts.push(this.localized($r('app.string.desktop_account_settings_balance')) + ' ' +
        (normal.length > 0 ? normal : unavailable));
      if (this.showBonusWallet()) {
        const bonus = this.walletSummary(true);
        keys.push('bonus:' + bonus);
        parts.push(this.localized($r('app.string.desktop_account_settings_bonus')) + ' ' +
          (bonus.length > 0 ? bonus : unavailable));
      }
    }
    if (parts.length === 0) { return; }
    const key = keys.join('|');
    if (key === this.announcedStatus) { return; }
    this.announcedStatus = key;
    this.announce(parts.join(' · '));
  }

  private foregroundChanged(): void {
    if (!this.active || this.topUpReturn === undefined) { return; }
    if (!this.foreground) { this.topUpReturn.departed = true; }
    this.refreshTopUpAfterReturn();
  }

  private refreshTopUpAfterReturn(): void {
    const pending = this.topUpReturn;
    if (!this.active || !this.foreground || pending === undefined || !pending.opened || !pending.departed) { return; }
    this.topUpReturn = undefined;
    this.details?.refreshAfterCurrent();
  }

  private detailsChanged(snapshot: DesktopAccountDetailsSnapshot): void {
    if (!this.active) { return; }
    if (this.profileRevision !== snapshot.profileRevision) {
      this.profileRevision = snapshot.profileRevision;
      if (snapshot.profile?.avatarUrl !== this.profile?.avatarUrl || this.avatarFailed) {
        this.avatarImageEpoch++;
        this.avatarReady = false;
        this.avatarFailed = false;
      }
      this.profile = snapshot.profile;
      this.profileLoaded = snapshot.profileLoaded;
    }
    this.balances = snapshot.balances;
    this.balanceLoaded = snapshot.balanceLoaded;
    this.syncStatusAnnouncement();
  }

  private async followLink(target: string, topUp: boolean): Promise<void> {
    if (!this.active || !this.identity.signedIn || !target) { return; }
    const request = ++this.linkRequest;
    const accountRevision = this.identity.revision;
    this.linkFailed = false;
    const pending: DesktopAccountTopUpReturn | undefined = topUp ? { opened: false, departed: false } : undefined;
    this.topUpReturn = pending;
    const opened = await openExternalUrl(target).catch((): boolean => false);
    if (!this.active || request !== this.linkRequest || this.identity.revision !== accountRevision) { return; }
    if (!opened) {
      this.topUpReturn = undefined;
      this.linkFailed = true;
      this.announce($r('app.string.desktop_account_settings_open_failed'));
    } else if (pending !== undefined) {
      pending.opened = true;
      this.refreshTopUpAfterReturn();
    }
  }

  @Builder
  private AvatarPicture(src: string, epoch: number) {
    Image(src).key('desktopAccountSettingsAvatarImage-' + epoch.toString())
      .width(32).height(32).objectFit(ImageFit.Cover).borderRadius(Radius.L).draggable(false).accessibilityLevel('no')
      .opacity(this.avatarReady ? 1 : 0)
      .onComplete((): void => { if (this.active && epoch === this.avatarImageEpoch) { this.avatarReady = true; } })
      .onError((): void => {
        if (this.active && epoch === this.avatarImageEpoch) {
          this.avatarReady = false;
          this.avatarFailed = true;
        }
      })
  }

  @Builder
  private Avatar() {
    Stack() {
      if (!this.avatarReady) {
        Image($r('app.media.dsh_settings_account')).width(16).height(16).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
      }
      if (this.profile?.avatarUrl && !this.avatarFailed) {
        this.AvatarPicture(this.profile.avatarUrl, this.avatarImageEpoch)
      }
    }.key('desktopAccountSettingsAvatar').width(32).height(32).borderRadius(Radius.L).clip(true)
      .backgroundColor($r('app.color.workspace_selection'))
  }

  @Builder
  private AccountDetails() {
    // WebUI dsh-client-ui-settings-account/src/client/AccountSection.module.css:19-25
    // `.card{justify-content:space-between;gap:16px}`；原主向 12，这里对齐 16（窄栏仍可 FlexWrap 折行）。
    Flex({ alignItems: ItemAlign.Center, wrap: FlexWrap.Wrap,
      space: { main: LengthMetrics.vp(16), cross: LengthMetrics.vp(8) } }) {
      Row({ space: 10 }) {
        this.Avatar()
        Column({ space: 3 }) {
          Text(this.profile?.name || $r('app.string.desktop_account_settings_signed_in'))
            .key('desktopAccountSettingsName').fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.profile?.contact || (this.profileLoaded ? $r('app.string.desktop_account_settings_profile_unavailable') :
            $r('app.string.desktop_account_settings_loading')))
            .key('desktopAccountSettingsContact').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.alignItems(HorizontalAlign.Start)
      }.flexGrow(1).flexShrink(1).constraintSize({ minHeight: 44 })
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        // WebUI AccountSection.module.css:217 `.accountInfo{gap:2px;font-size:13;line-height:22}`；
        // 原间距 4 → 2。外层 Button 的 32 高 / r8 是本地命中区（TEXTUAL 透明底，不可见），保留。
        Row({ space: 2 }) {
          Text($r('app.string.desktop_account_settings_info')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          Image($r('app.media.dsh_browser_right_up_outline')).width(12).height(12)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        }
      }.key('desktopAccountSettingsInfo').enabled(this.infoUrl.length > 0).height(32).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.followLink(this.infoUrl, false); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
    }.key('desktopAccountSettingsIdentity').width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 })
      // WebUI dsh-client-ui-settings-account/src/client/AccountSection.module.css:11-17
      // `.card,.balanceCard{border-radius:xl(20);border:0.5px settings-card-stroke;background:settings-card-fill}`。
      // R51-6 F02：settings-card-fill = bg-layer-2 → desktop_surface_layer2；stroke = border-l4 → desktop_hairline_l4。
      .borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  private walletRows(bonus: boolean): DesktopAccountSettingsWallet[] {
    return (bonus ? this.balances?.bonus : this.balances?.normal) ?? [];
  }

  @Builder
  private WalletRow(label: Resource, bonus: boolean, key: string) {
    Flex({ alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween, wrap: FlexWrap.Wrap,
      space: { main: LengthMetrics.vp(10), cross: LengthMetrics.vp(5) } }) {
      Text(label).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
      if (this.walletRows(bonus).length > 0) {
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End }) {
          ForEach(this.walletRows(bonus), (wallet: DesktopAccountSettingsWallet, index: number): void => {
            Row() {
              if (index > 0) {
                Text(' + ').key(key + 'Separator-' + index.toString()).fontSize(Fs.TITLE_M).lineHeight(28).fontWeight(510)
                  .fontColor($r('sys.color.font_primary'))
              }
              Text(wallet.text).key(key + '-' + wallet.currency).fontSize(Fs.TITLE_M).lineHeight(28).fontWeight(510)
                .fontColor($r('sys.color.font_primary'))
            }.alignItems(VerticalAlign.Center)
          }, (wallet: DesktopAccountSettingsWallet, index: number): string => index + ':' + wallet.currency + ':' + wallet.text)
        }.flexShrink(1)
      } else if (this.balanceLoaded) {
        Button($r('app.string.desktop_account_settings_balance_unavailable'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(key + 'Unavailable').fontSize(Fs.COMPACT).height(32).borderRadius(Radius.S).enabled(this.usageUrl.length > 0)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.followLink(this.usageUrl, false); }).hoverEffect(HoverEffect.Auto)
      } else {
        Text($r('app.string.desktop_account_settings_loading')).key(key + 'Loading')
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))
      }
      // WebUI AccountSection.module.css:71-75 `.row{min-height:40px;padding:6px 0}`；原上下 4 → 6。
    }.width('100%').constraintSize({ minHeight: 40 }).padding({ top: 6, bottom: 6 })
  }

  private showBonusWallet(): boolean {
    return !this.balanceLoaded || this.balances === undefined || this.balances.bonus.length > 0;
  }

  @Builder
  private WalletDetails() {
    Column({ space: 8 }) {
      this.WalletRow($r('app.string.desktop_account_settings_balance'), false,
        'desktopAccountSettingsBalance')
      if (this.showBonusWallet()) {
        // 同 AccountSection.module.css:77-79 `.divider{border-top:0.5px border-l2}`。
        Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(0.5)
        this.WalletRow($r('app.string.desktop_account_settings_bonus'), true,
          'desktopAccountSettingsBonus')
      }
      Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(0.5)
      Flex({ alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween, wrap: FlexWrap.Wrap,
        space: { main: LengthMetrics.vp(12), cross: LengthMetrics.vp(8) } }) {
        Text($r('app.string.desktop_account_settings_more')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))
        // WebUI AccountSection.module.css:81-88 `.links,.actions{justify-content:flex-end;gap:10px}`；原 8 → 10。
        Row({ space: 10 }) {
          // WebUI AccountSection.module.css:90-105 `.linkButton{height:36;min-width:58;padding:0 14px;
          // border:0.5px border-l3;border-radius:md(12);font-size:14;line-height:22}`，正文颜色 label-primary；
          // AccountSection.tsx:209-212 里 Usage 是 outline（无主填充），TopUp 叠加 `.primary`（填充 + 500 字重）。
          Button($r('app.string.desktop_account_settings_usage'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopAccountSettingsUsage').height(36).fontSize(Fs.SECONDARY)
            .constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .backgroundColor(this.usageHovered && this.usageUrl.length > 0 ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).fontColor($r('sys.color.font_primary'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(this.usageUrl.length > 0).opacity(this.usageUrl.length > 0 ? 1 : 0.4)
            .onHover((hovered: boolean): void => { this.usageHovered = hovered; }).hoverEffect(HoverEffect.None)
            .onClick((): void => { this.followLink(this.usageUrl, false); })
          // AccountSection.tsx:219-221 `.linkButton.primary` + AccountSection.module.css:143-152：label-primary 底、
          // label-primary-foreground 字、500、hover button-primary-hover；非系统 EMPHASIZED 蓝。
          Button($r('app.string.desktop_account_settings_top_up'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopAccountSettingsTopUp').height(36).fontSize(Fs.SECONDARY).fontWeight(500)
            .constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .backgroundColor(this.topUpHovered && this.topUpUrl.length > 0 ?
              $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary'))
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .border({ width: 0.5, color: Color.Transparent })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(this.topUpUrl.length > 0).opacity(this.topUpUrl.length > 0 ? 1 : 0.4)
            .onHover((hovered: boolean): void => { this.topUpHovered = hovered; }).hoverEffect(HoverEffect.None)
            .onClick((): void => { this.followLink(this.topUpUrl, true); })
        }
      }.width('100%').constraintSize({ minHeight: 40 })
    }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 })
      // 同上 AccountSection.module.css:11-17；R51-6 F02 两张卡统一 settings-card-fill/stroke。
      .borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  private SignedOut() {
    // WebUI AccountSection.tsx:141-154 + AccountSection.module.css:168-196：
    // `.signedOutContent{min-height:60;padding:12px 0;gap:20;居中}`、`.signedOutCopy{gap:4;居中}`、
    // `.signedOutTitle{14/22}`、`.signedOutDescription{12/18;label-tertiary}`。
    // `.signInButton{min-width:72}`（主按钮）需要宿主登录动作：本组件无 sign-in 通道
    // （登录弹窗 DesktopAccountPane 由 DesktopWorkspace 打开），故此处只补文案空态，不画空转按钮。
    Column({ space: 20 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_account_settings_signed_out_title')).key('desktopAccountSettingsSignedOutTitle')
          .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary'))
          .width('100%').textAlign(TextAlign.Center)
        Text($r('app.string.desktop_account_settings_signed_out_description'))
          .key('desktopAccountSettingsSignedOutDescription')
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_tertiary'))
          .width('100%').textAlign(TextAlign.Center)
      }.width('100%').alignItems(HorizontalAlign.Center)
    }.key('desktopAccountSettingsSignedOut').width('100%').constraintSize({ minHeight: 60 })
      .padding({ top: 12, bottom: 12 }).justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
  }

  build() {
    Column({ space: 16 }) {
      if (this.identity.signedIn) {
        this.AccountDetails()
        this.WalletDetails()
        if (this.linkFailed) {
          Text($r('app.string.desktop_account_settings_open_failed')).key('desktopAccountSettingsLinkError')
            .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
            .accessibilityDescription($r('app.string.desktop_account_settings_open_failed'))
        }
      } else {
        /*
         * 原版登录槽只在 `settings.onboarding` 的首启步骤里渲染。原生未登录时把它挂在
         * 账号分区顶部：原版步骤处于活动态时整段显示，非活动态高度为 0，原生登录块照旧。
         */
        if (this.launchUrl.length > 0
          && desktopDomainSlotHas(this.domainRegistrations, 'settings.models.sign-in')) {
          DesktopSettingsDomainSlot({ launchUrl: this.launchUrl, registered: true,
            domainSlot: 'settings.models.sign-in' })
        }
        this.SignedOut()
      }
    }.key('desktopAccountSettings').width('100%').padding({ top: 8, bottom: 8 }).alignItems(HorizontalAlign.Start)
  }
}
