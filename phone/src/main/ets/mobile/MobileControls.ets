/**
 * 手机原生界面独立控件：新建会话按钮、首页发送按钮与可点击行按压容器。
 * 从 MobileShell.ets 拆出，三者都只依赖少量入参与主题 token。
 */
import { curves } from '@kit.ArkUI';
import { tintedMaterial } from 'platform';
import { Light, PRESS_SCALE_ROW, PRESS_SCALE_SMALL } from './MobileTheme';
import { HeaderTopLightState, HomeComposerLightState } from './MobileModels';

/**
 * 会话页新建会话按钮：同色系蓝光柔晕；左侧控件按压期间暂时不挂自定义 lightEffect，
 * 使自身保持纯蓝显示且不受左侧灰光串染。
 */
@Component
export struct SessionAddButton {
  @ObjectLink lightState: HeaderTopLightState;
  @Prop accentTint: string = '';
  @Prop dark: boolean = false;
  onTap: () => void = () => {};

  private lightColor(): string {
    if (this.lightState.leftPressed) {
      return '';
    }
    return this.dark ? '#3B6FD8' : '#66A3FF';
  }

  build() {
    Button({ type: ButtonType.Circle }) {
      SymbolGlyph($r('sys.symbol.plus'))
        .fontSize(22)
        .fontColor([Color.White])
    }
    .width(44)
    .height(44)
    .backgroundColor($r('sys.color.brand'))
    .systemMaterial(tintedMaterial('thick', true, this.accentTint, true, this.lightColor()))
    .accessibilityText('新建会话')
    .onClick(() => {
      this.onTap();
    })
  }
}

/**
 * 首页输入卡发送按钮：与会话页新建会话按钮同一套蓝色光晕；
 * 其他光感按钮按压期间退出共享光场，避免灰白光晕映射到蓝色按钮。
 */
@Component
export struct HomeSendButton {
  @ObjectLink lightState: HomeComposerLightState;
  @Prop accentTint: string = '';
  @Prop dark: boolean = false;
  @Prop canSend: boolean = false;
  onTap: () => void = () => {};

  private lightColor(): string {
    if (this.lightState.otherPressed) {
      return '';
    }
    return this.dark ? '#3B6FD8' : '#66A3FF';
  }

  build() {
    Button({ type: ButtonType.Circle }) {
      SymbolGlyph($r('sys.symbol.arrow_up'))
        .fontSize(18)
        .fontWeight(600)
        .fontColor([Color.White])
    }
    .width(40)
    .height(40)
    .backgroundColor($r('sys.color.brand'))
    .systemMaterial(tintedMaterial('thick', true, this.accentTint, true, this.lightColor()))
    .shadow({ radius: 12, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 4 })
    .accessibilityText('发送消息')
    .enabled(this.canSend)
    .opacity(this.canSend ? 1 : 0.35)
    .scale({ x: this.canSend ? 1 : 0.92, y: this.canSend ? 1 : 0.92 })
    .animation({ duration: 240, curve: curves.springMotion(0.34, 0.78) })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
    .onClick(() => {
      this.onTap();
    })
  }
}

/**
 * 可点击行的按压反馈容器：把按压态与背景色动画收敛在独立小组件内，
 * 避免整页 @State 变更触发 MobileShell.build() 全量重走造成点击延迟或丢点。
 */
@Component
export struct PressSurface {
  @Prop radius: number = 0;
  @Prop baseColor: string = '#00000000';
  @Prop weight: number = 0;
  onTap: () => void = () => {};
  onPress: (pressed: boolean) => void = (_pressed: boolean): void => {};
  @State private pressed: boolean = false;
  @BuilderParam content: () => void = this.emptyContent;

  @Builder
  emptyContent() {
  }

  build() {
    Row() {
      this.content()
    }
    .width('100%')
    .layoutWeight(this.weight)
    .alignItems(VerticalAlign.Center)
    .borderRadius(this.radius)
    .backgroundColor(this.pressed ? Light.PRESS_BG : this.baseColor)
    .animation({ duration: 140, curve: Curve.EaseOut })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      this.onTap();
    })
    .onTouch((event: TouchEvent) => {
      if (event.type === TouchType.Down) {
        this.pressed = true;
        this.onPress(true);
      } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
        this.pressed = false;
        this.onPress(false);
      }
    })
  }
}
