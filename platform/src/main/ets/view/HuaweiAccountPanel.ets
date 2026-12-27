/**
 * 华为账号中心（三端共用，账号菜单 / 手机「我的」/ Web 菜单兜底共用同一份）。
 *
 * 登录态与云同步共用 `SyncEngine` 的账号状态与落盘（`dshm_sync_account`）：
 * 应用级登录成功后，云同步会直接沿用同一账号；退出也会同步清掉本机云同步开关。
 * 本页只提供华为账号登录态、脱敏展示名与退出入口，不读取/保存
 * `authorizationCode` 或 `idToken`，也不申请 `profile` 之外的 scope。
 */
import { common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { Fs, Radius, Sp, Sz } from '../ui/Tokens';
import { silentSignIn, SilentSignInKind, fetchAccountDisplayName } from '../system/HuaweiCloud';
import type { SilentSignInResult, AccountDisplayNameResult } from '../system/HuaweiCloud';
import { SyncEngine, SyncEngineState } from '../sync/SyncEngine';

/**
 * 账号信息行（左标题 + 右值）。
 */
@Component
struct AccountLine {
  title: string = '';
  value: string = '';
  last: boolean = false;

  build() {
    Column() {
      Row({ space: Sp.M }) {
        Text(this.title)
          .fontSize(Fs.BODY)
          .fontColor($r('sys.color.font_primary'))
          .layoutWeight(1)
        Text(this.value)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_secondary'))
          .textAlign(TextAlign.End)
          .constraintSize({ maxWidth: '60%' })
      }
      .width('100%')
      .constraintSize({ minHeight: Sz.TOUCH_MIN })
      .padding({ left: Sp.L, right: Sp.L, top: Sp.M, bottom: Sp.M })

      if (!this.last) {
        Divider()
          .color($r('sys.color.comp_divider'))
          .margin({ left: Sp.L })
      }
    }
    .width('100%')
  }
}

@Component
export struct HuaweiAccountPanel {
  onClose: () => void = (): void => {};

  @State private engineState: SyncEngineState = SyncEngine.initialState();
  @State private loginBusy: boolean = false;
  @State private notice: string = '';
  @State private noticeIsError: boolean = false;
  @State private restoreNote: string = '';
  @State private viewportHeightVp: number = 0;
  private refreshTimer: number = -1;

  aboutToAppear(): void {
    const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
    SyncEngine.attachAccount(ctx);
    this.refresh();
    if (this.refreshTimer === -1) {
      this.refreshTimer = setInterval((): void => {
        SyncEngine.attachAccount(ctx);
        this.refreshState();
      }, 1000);
    }
    try {
      window.getLastWindow(ctx).then((w: window.Window): void => {
        const rect = w.getWindowProperties().windowRect;
        this.viewportHeightVp = px2vp(rect.height);
      }).catch((): void => {
      });
    } catch (e) {
      /* 量不到视口高度时退回默认面板高度 */
    }
  }

  aboutToDisappear(): void {
    if (this.refreshTimer !== -1) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = -1;
    }
  }

  private refresh(): void {
    this.refreshState();
  }

  private refreshState(): void {
    this.engineState = SyncEngine.state();
    this.restoreNote = SyncEngine.restoreNote;
  }

  private setNotice(text: string, isError: boolean): void {
    this.notice = text;
    this.noticeIsError = isError;
  }

  /** 先告知用途并确认，再拉起系统华为账号登录/授权页面。 */
  private confirmSignIn(): void {
    this.getUIContext().showAlertDialog({
      title: '登录华为账号',
      message: '登录后将使用华为账号识别你的账号，用于账号信息、云同步与后续会员服务。'
        + '若尚未登录，系统会打开华为账号登录/授权页面，完成后返回本应用。'
        + '应用还会请求 profile 授权以显示昵称或脱敏手机号/邮箱；可以取消，取消后不会登录。',
      autoCancel: true,
      primaryButton: {
        value: '取消',
        action: (): void => {}
      },
      secondaryButton: {
        value: '登录',
        action: (): void => {
          this.signIn();
        }
      }
    });
  }

  private async signIn(): Promise<void> {
    if (this.loginBusy) {
      return;
    }
    this.loginBusy = true;
    this.notice = '';
    const request: number = SyncEngine.beginLogin();
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      const result: SilentSignInResult = await silentSignIn(ctx);
      if (request !== SyncEngine.currentGeneration()) {
        return;
      }
      if (result.kind === SilentSignInKind.OK) {
        SyncEngine.adoptLogin(result.unionId);
        const generation: number = SyncEngine.currentGeneration();
        this.refresh();
        this.setNotice('已登录华为账号', false);
        fetchAccountDisplayName(ctx).then((profile: AccountDisplayNameResult): void => {
          if (profile.ok && generation === SyncEngine.currentGeneration()) {
            SyncEngine.adoptAccountLabel(profile.label);
            this.refresh();
          }
        }).catch((): void => {
          /* 资料读取失败不阻断登录，降级显示默认账号名 */
        });
      } else if (result.kind !== SilentSignInKind.CANCELED) {
        this.setNotice(result.reason, true);
      }
    } catch (e) {
      if (request === SyncEngine.currentGeneration()) {
        this.setNotice('登录失败，请稍后重试', true);
      }
    } finally {
      this.loginBusy = false;
      SyncEngine.endLogin(request);
    }
  }

  private confirmSignOut(): void {
    this.getUIContext().showAlertDialog({
      title: '退出华为账号',
      message: '退出后将同时关闭本机云同步开关，本机会话与数据不会被删除；再次使用需要重新登录。',
      autoCancel: true,
      primaryButton: {
        value: '取消',
        action: (): void => {}
      },
      secondaryButton: {
        value: '退出登录',
        action: (): void => {
          SyncEngine.signOut();
          this.refresh();
          this.setNotice('已退出华为账号', false);
        }
      }
    });
  }

  private accountTitle(): string {
    const label: string = this.engineState.accountLabel;
    if (label.length > 0 && label !== '已登录') {
      return label;
    }
    return this.engineState.displayName;
  }

  private panelHeight(): number {
    const h: number = this.viewportHeightVp;
    if (h <= 0) {
      return 600;
    }
    return Math.min(600, h - 48);
  }

  @Builder
  private avatarCircle() {
    Column() {
      SymbolGlyph($r('sys.symbol.person_fill'))
        .fontSize(30)
        .fontColor([$r('sys.color.brand')])
    }
    .width(64)
    .height(64)
    .borderRadius(Radius.PILL)
    .backgroundColor($r('sys.color.background_primary'))
    .border({ width: 0.5, color: $r('sys.color.comp_divider') })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  private noticeBanner() {
    Row({ space: Sp.S }) {
      Text(this.noticeIsError ? '⚠' : '✓')
        .fontSize(Fs.SECONDARY)
        .fontColor(this.noticeIsError ? $r('sys.color.warning') : $r('sys.color.confirm'))
      Text(this.notice)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.M)
    .backgroundColor($r('sys.color.background_primary'))
    .borderRadius(Radius.M)
    .border({ width: 0.5, color: $r('sys.color.comp_divider') })
  }

  @Builder
  private signedOutContent() {
    Column({ space: Sp.XL }) {
      Column({ space: Sp.M }) {
        this.avatarCircle()
        Column({ space: Sp.XS }) {
          Text('登录华为账号')
            .fontSize(Fs.TITLE_M)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary'))
          Text('用于账号识别与云服务')
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
            .textAlign(TextAlign.Center)
        }
        .alignItems(HorizontalAlign.Center)
      }
      .width('100%')
      .alignItems(HorizontalAlign.Center)
      .padding({ top: Sp.XL })

      Column({ space: Sp.M }) {
        Button(this.loginBusy ? '登录中…' : '登录华为账号')
          .width('100%')
          .height(Sz.TOUCH_MIN)
          .enabled(!this.loginBusy)
          .onClick((): void => {
            this.confirmSignIn();
          })
        Text('登录时系统会打开华为账号登录/授权页面，完成后自动返回本应用。'
          + '应用只读取账号标识与 profile 展示名，不读取手机号、邮箱、通讯录或授权码。')
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
          .textAlign(TextAlign.Center)
          .lineHeight(Fs.CAPTION_XS * 1.6)
      }
      .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  private signedInContent() {
    Column({ space: Sp.XL }) {
      Row({ space: Sp.L }) {
        this.avatarCircle()
        Column({ space: Sp.XS }) {
          Text(this.accountTitle())
            .fontSize(Fs.TITLE_M)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(`华为账号 ${this.engineState.accountLabel}`)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .padding({ left: Sp.L, right: Sp.L, top: Sp.M, bottom: Sp.M })
      .backgroundColor($r('sys.color.background_primary'))
      .borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('sys.color.comp_divider') })

      Column() {
        AccountLine({ title: '登录状态', value: '已登录', last: false })
        AccountLine({ title: '账号展示名', value: this.engineState.accountLabel, last: false })
        AccountLine({ title: '云同步', value: this.engineState.enabled ? '已开启' : '未开启', last: true })
      }
      .width('100%')
      .backgroundColor($r('sys.color.background_primary'))
      .borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('sys.color.comp_divider') })
      .clip(true)

      Button('退出登录')
        .width('100%')
        .height(Sz.TOUCH_MIN)
        .enabled(!this.loginBusy)
        .onClick((): void => {
          this.confirmSignOut();
        })

      Text('登录状态保存在本机，重启应用后会自动恢复；不会保存授权码或 idToken。'
        + '退出登录只清除账号登录态并关闭云同步开关，不删除本机数据。')
        .fontSize(Fs.CAPTION_XS)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
        .textAlign(TextAlign.Center)
        .lineHeight(Fs.CAPTION_XS * 1.6)
    }
    .width('100%')
  }

  build() {
    Stack() {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#4D000000') // token-exempt: 与官方设置面板遮罩同款
        .onClick((): void => {
          this.onClose();
        })

      Column() {
        Row({ space: Sp.S }) {
          Button('‹ 返回')
            .buttonStyle(ButtonStyleMode.TEXTUAL)
            .fontSize(Fs.SECONDARY)
            .onClick((): void => {
              this.onClose();
            })
          Column({ space: 2 }) {
            Text('华为账号')
              .fontSize(Fs.TITLE_M)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
            Text('账号信息与云服务')
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.font_tertiary'))
          }
          .alignItems(HorizontalAlign.Start)
          Blank()
          if (this.loginBusy) {
            LoadingProgress()
              .width(Sz.POINTER_MIN)
              .height(Sz.POINTER_MIN)
              .color($r('sys.color.brand'))
          }
        }
        .width('100%')
        .height(64)
        .padding({ left: 10, right: 16, top: 16, bottom: 8 })

        Scroll() {
          Column({ space: Sp.XL }) {
            if (this.restoreNote.length > 0) {
              Text(this.restoreNote)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
            }
            if (this.notice.length > 0) {
              this.noticeBanner()
            }
            if (!this.engineState.signedIn) {
              this.signedOutContent()
            } else {
              this.signedInContent()
            }
            Blank().height(Sp.XL)
          }
          .width('100%')
          .padding({ left: 24, right: 24, top: 0, bottom: 24 })
        }
        .layoutWeight(1)
        .width('100%')
        .scrollBar(BarState.Off)
      }
      .width(640)
      .constraintSize({ maxWidth: '92%', maxHeight: '92%' })
      .height(this.panelHeight())
      .borderRadius($r('sys.float.corner_radius_level12'))
      .clip(true)
      .backgroundColor($r('sys.color.background_secondary'))
    }
    .width('100%')
    .height('100%')
  }
}
