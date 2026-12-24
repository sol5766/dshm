/**
 * 添加 Host / 授权 / 配对页（D1 §7.1，D3 §4「未配对」引导）。
 *
 * 三种添加方式（对应 D1 7.1.1）：
 *   ① 粘贴启动 URL（含 `?token=`）—— 最快路径，同时完成授权；
 *   ② 手输 host:port + token；
 *   ③ 局域网自动发现（P1；当前为入口 + 说明）。
 *
 * 安全提示是本页的**必要内容**而非装饰（D1 §6.4）：
 *   不绑定 0.0.0.0、不伪造 Host 头，跨设备访问应走加密隧道。
 */

import { Fs, HostRecord, Radius, Sp, Sz } from 'appstate';
import { desktopFocusBox } from '../desktop/DesktopFocus';

@Component
export struct ConnectPane {
  @Prop hosts: HostRecord[] = [];
  @Prop address: string = '';
  @Prop token: string = '';
  @Prop busy: boolean = false;
  /** 最近一次操作的结论（成功或失败都要说明"可以做什么"） */
  @Prop resultText: string = '';
  @Prop resultOk: boolean = false;
  @Prop resultAdvice: string = '';
  /** 自动发现是否可用（Host 侧需运行搭桥服务，D1 §6.5） */
  @Prop discoveryAvailable: boolean = false;

  onAddressChange: (v: string) => void = () => {
  };
  onTokenChange: (v: string) => void = () => {
  };
  /** 认证并保存 */
  onSubmit: () => void = () => {
  };
  /*
   * E130/E144：`onSelectHost` / `onRemoveHost` 已删除。
   * 它们对应的「使用 / 移除」控件在 E130 就被移除了——本应用**只记一个 Host**，
   * "使用某一个 / 移除某一个"没有对应动作。留着这两个 prop 只会让下一个读代码的人
   * 以为存在多 Host 管理（而且扫描器会一直把它们报成"空实现"）。
   */
  onStartDiscovery: () => void = () => {
  };
  onOpenDiagnostics: () => void = () => {
  };
  onBack: () => void = () => {
  };

  build() {
    Column() {
      Row({ space: Sp.S }) {
        Button() {
          Image($r('app.media.dsh_browser_chevron_left_outline')).width(18).height(18)
        }
        .buttonStyle(ButtonStyleMode.TEXTUAL)
        .accessibilityText($r('app.string.a11y_go_back'))
        .onClick(() => {
          this.onBack();
        })
        Text($r('app.string.connect_remote_host_optional'))
          .fontSize(Fs.TITLE_S)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
      }
      .width('100%')
      .height(Sz.TOUCH_MIN + 8)
      .padding({ left: Sp.S, right: Sp.M })

      Divider().color($r('sys.color.comp_divider'))

      Scroll() {
        Column({ space: Sp.M }) {
          this.urlCard()
          this.manualCard()
          this.discoveryCard()
          this.securityCard()
          this.existingCard()
        }
        .width('100%')
        .padding(Sp.M)
      }
      .fadingEdge(true)
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)
      .scrollBar(BarState.Auto)
    }
    .width('100%')
    .height('100%')
  }

  // ───────────── ① 粘贴启动 URL ─────────────

  @Builder
  urlCard() {
    Column({ space: Sp.S }) {
      Text($r('app.string.connect_url_section'))
        .fontSize(Fs.SECONDARY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text($r('app.string.connect_url_hint'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      TextInput({ text: this.address, placeholder: 'http://127.0.0.1:3111/?token=xxxx' })
        .onChange((v: string) => {
          this.onAddressChange(v);
        })
        .width('100%')
        .accessibilityText($r('app.string.a11y_connect_url'))

      Button(this.busy ? $r('app.string.connect_connecting') : $r('app.string.connect_connect_authorize'), { type: ButtonType.Normal })
        .width('100%')
        .enabled(!this.busy && this.address.trim().length > 0)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(() => {
          this.onSubmit();
        }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)

      if (this.resultText.length > 0) {
        this.resultBlock()
      }
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  // ───────────── ② 手输地址 + token ─────────────

  @Builder
  manualCard() {
    Column({ space: Sp.S }) {
      Text($r('app.string.connect_manual_section'))
        .fontSize(Fs.SECONDARY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text($r('app.string.connect_manual_hint'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      TextInput({ text: this.token, placeholder: 'token' })
        .onChange((v: string) => {
          this.onTokenChange(v);
        })
        .width('100%')
        .accessibilityText($r('app.string.a11y_connect_token'))
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  @Builder
  resultBlock() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Image(this.resultOk ? $r('app.media.dsh_remote_feedback_check') : $r('app.media.dsh_plan_mode_close')).width(16).height(16)
          .width(16).height(16)

        Text(this.resultText)
          .fontSize(Fs.CAPTION)
          .fontColor(this.resultOk ? $r('sys.color.confirm') : $r('sys.color.alert'))
          .layoutWeight(1)
      }
      .width('100%')

      if (this.resultAdvice.length > 0) {
        Text(this.resultAdvice)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
      }

      if (!this.resultOk) {
        Text($r('app.string.connect_open_diagnostics'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.onOpenDiagnostics();
          })
      }
    }
    .width('100%')
    .padding(Sp.S)
    .borderRadius(Radius.S)
    .backgroundColor($r('sys.color.background_primary'))
  }

  // ───────────── ③ 局域网发现 ─────────────

  @Builder
  discoveryCard() {
    Column({ space: Sp.S }) {
      Text($r('app.string.connect_discovery_section'))
        .fontSize(Fs.SECONDARY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text(this.discoveryAvailable
        ? $r('app.string.connect_discovery_available_hint')
        : $r('app.string.connect_discovery_unavailable_hint'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      Button(this.discoveryAvailable
        ? $r('app.string.connect_start_discovery') : $r('app.string.connect_discovery_unavailable'), { type: ButtonType.Normal })
        .width('100%')
        .enabled(this.discoveryAvailable && !this.busy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(() => {
          this.onStartDiscovery();
        }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  // ───────────── 安全提示（本项目红线） ─────────────

  @Builder
  securityCard() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Image($r('app.media.dsh_action_card_warning')).width(16).height(16)
          .width(16).height(16)

        Text($r('app.string.connect_cross_device_title'))
          .fontSize(Fs.SECONDARY)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
      }
      .width('100%')

      Text($r('app.string.connect_security_loopback'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      Text($r('app.string.connect_security_tunnel'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      Text($r('app.string.connect_access_levels_title'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
      Text($r('app.string.connect_access_levels'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  // ───────────── 已配置的 Host ─────────────

  @Builder
  existingCard() {
    Column({ space: Sp.S }) {
      Text($r('app.string.connect_configured_hosts', this.hosts.length))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      ForEach(this.hosts, (h: HostRecord) => {
        Row({ space: Sp.M }) {
          Row()
            .width(Sp.S)
            .height(Sp.S)
            .backgroundColor(h.authorized ? $r('sys.color.confirm') : $r('app.color.desktop_state_warn_primary'))
            .borderRadius(Radius.S)
          Column({ space: 2 }) {
            Text(h.name)
              .fontSize(Fs.SECONDARY)
              .width('100%')
            Text(`${h.authority} · ${h.level}`)
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          }
          .layoutWeight(1)
          /*
           * 【E130：这里原本是「使用」与「移除」两个**死按钮】**（父组件的实现是空的）。
           * 根因不是"没实现"，而是**承诺了不存在的能力**：DSHM 只记一个 Host
           * （`hosts` 由单一 `rememberedUrl` 投影而来），没有"多 Host 管理"这件事——
           * 所以"使用某一个"与"移除某一个"都没有对应动作。
           * 保留的是**真能做的事**：用当前地址重新接入（走同一条 `onSubmit` 通道）。
           */
          Text($r('app.string.connect_reconnect'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.brand'))
            .onClick(() => {
              this.onSubmit();
            })
        }
        .width('100%')
        .padding(Sp.M)
        .borderRadius(Radius.S)
        .backgroundColor($r('sys.color.background_primary'))
      }, (h: HostRecord) => h.id)

      if (this.hosts.length === 0) {
        Text($r('app.string.connect_empty'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
          .padding(Sp.M)
          .borderRadius(Radius.S)
          .backgroundColor($r('sys.color.background_primary'))
      }
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }
}
