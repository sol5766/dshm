/**
 * R37-1：工作台页面树「仅可见态」设置覆盖层（R32-3 E1 诊断，无隐藏预热）。
 *
 * 【与 R30 归档版的关键差异】
 *   · 只承载可见态：工作台仅在「打开设置（含关闭动画）」期间挂载本组件；关闭动画结束即整棵卸载
 *     （`settingsOverlayMounted = false`）。本组件根节点不存在 `Visibility.None` / 隐藏根 /
 *     `HitTestMode.None` / `opacity(0)` 常驻 / `accessibilityLevel('no-hide-descendants')` 常驻，
 *     不设 `enabled(false)`，不启动任何后台预热，也不创建第二份 C（方案 B 单宿主不变）。
 *   · 面板底色固定为不透明实底（`desktop_settings_surface`，暗色 / 浅色各一套不透明色），
 *     不叠系统材质：R30 真机证据（2026-12-18 07:33）显示页面树 Stack 内 `systemMaterial` 面板
 *     会半透明透出底层会话 / 终端。E1 先验证「可见态页面树承载 + 不透明硬门槛」，材质观感
 *     待可见态真机通过后再评估。
 *   · 设置面板仍由同一份 `buildDesktopSettingsSurface(params)` 承载（同一 SettingsPane / 同一
 *     常驻设置原版面 C / 方案 B 单 C 共享），不迁移节点、不移动 ArkWeb、不重建第二 C。
 *
 * 【职责边界】挂载 / 卸载时机、状态校验与 bindSheet 回退全部由 DesktopWorkspace 持有；本组件只负责
 * 可见态呈现、开合动画、焦点入口与 Escape / 遮罩点击关闭。参数经 `DesktopSettingsOverlayBridge`
 * 传入（避免 @Prop 深拷贝带回调的对象），工作台通过 `paramsRevision` 触发同步更新
 * section / compact / ownerEpoch / 主题参数。
 */

import { motionDuration } from 'platform';
import { buildDesktopSettingsSurface } from './DesktopSettingsSurface';
import type { DesktopSettingsSurfaceParams } from './DesktopSettingsSurface';
import { SETTINGS_OVERLAY_MOTION_MS } from './DesktopSettingsSurfacePool';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';

/**
 * 覆盖层参数桥：工作台写入 / 更新 params，覆盖层调用 `current()` 读取。
 * 单独建类是因为 params 含访问对象与回调，不适合走 @Prop 深拷贝。
 */
export class DesktopSettingsOverlayBridge {
  private params?: DesktopSettingsSurfaceParams;

  current(): DesktopSettingsSurfaceParams | undefined {
    return this.params;
  }

  update(params: DesktopSettingsSurfaceParams | undefined): void {
    this.params = params;
  }

  reset(): void {
    this.params = undefined;
  }
}

@Component
export struct DesktopSettingsOverlay {
  bridge?: DesktopSettingsOverlayBridge;
  @Prop @Watch('onShownChanged') shown: boolean = false;
  @Prop @Watch('onClosingChanged') closing: boolean = false;
  @Prop @Watch('onParamsRevisionChanged') paramsRevision: number = 0;
  @Prop panelCompact: boolean = false;
  @Prop panelWidth: number = 824;
  @Prop panelHeight: number = 800;
  onBackdropClose: () => void = (): void => { return; };
  @State private params?: DesktopSettingsSurfaceParams = undefined;
  /** 仅作打开 / 关闭动画的过渡值；本组件只在打开（含关闭动画）期间挂载，不存在常驻隐藏态。 */
  @State private appear: number = 1;
  @State private scaleValue: number = 1;
  private focusTimer: number = -1;
  private focusAttempts: number = 0;

  aboutToAppear(): void {
    const bridge: DesktopSettingsOverlayBridge | undefined = this.bridge;
    if (bridge !== undefined) {
      this.params = bridge.current();
    }
    if (this.shown) {
      // 首帧从 0 / 0.96 起步，节点上树（onAppear）后 animateTo 到 1 / 1，避免挂载瞬间闪满屏。
      this.appear = 0;
      this.scaleValue = 0.96;
    }
  }

  aboutToDisappear(): void {
    this.clearFocusTimer();
    this.focusAttempts = 0;
  }

  private onShownChanged(): void {
    this.applyPresentation();
  }

  private onClosingChanged(): void {
    this.applyPresentation();
  }

  /** 工作台刷新参数（分区 / 主题 / owner 代次 / compact）后同步到 @State 以重渲染承载面。 */
  private onParamsRevisionChanged(): void {
    this.syncParamsFromBridge();
  }

  private syncParamsFromBridge(): void {
    const bridge: DesktopSettingsOverlayBridge | undefined = this.bridge;
    if (bridge !== undefined) {
      this.params = bridge.current();
    }
  }

  private applyPresentation(): void {
    this.syncParamsFromBridge();
    if (this.shown) {
      this.scheduleFocus();
      this.animatePanel(true);
      return;
    }
    this.clearFocusTimer();
    this.focusAttempts = 0;
    if (this.closing) {
      // 关闭动画期间保持可见，只把面板与遮罩淡出；动画结束由工作台卸载整棵 overlay（不保留隐藏树）。
      this.animatePanel(false);
    }
  }

  private animatePanel(visible: boolean): void {
    const duration: number = motionDuration(SETTINGS_OVERLAY_MOTION_MS, this.getUIContext().getHostContext());
    const nextAppear: number = visible ? 1 : 0;
    const nextScale: number = visible ? 1 : 0.96;
    try {
      this.getUIContext().animateTo({ duration: duration, curve: Curve.EaseOut }, (): void => {
        this.appear = nextAppear;
        this.scaleValue = nextScale;
      });
    } catch (_) {
      this.appear = nextAppear;
      this.scaleValue = nextScale;
    }
  }

  private clearFocusTimer(): void {
    if (this.focusTimer !== -1) {
      clearTimeout(this.focusTimer);
      this.focusTimer = -1;
    }
  }

  /** 打开后把焦点送到当前设置分区行（读屏 / 键盘入口）；行还没上树时最多重试 3 次。 */
  private scheduleFocus(): void {
    this.focusAttempts = 0;
    this.clearFocusTimer();
    this.requestSettingsFocus();
  }

  private requestSettingsFocus(): void {
    if (!this.shown || this.closing || this.focusAttempts >= 3) {
      this.clearFocusTimer();
      return;
    }
    this.focusAttempts += 1;
    this.clearFocusTimer();
    let focused: boolean = false;
    try {
      const section: string = this.params?.section ?? '';
      const primaryKey: string = section.length > 0 ? 'desktopSettingsSection-' + section : 'desktopSettingsClose';
      this.getUIContext().getFocusController().requestFocus(primaryKey);
      focused = true;
    } catch (_) {
      try {
        // 分区行未上树（或暂不可聚焦）时兜底把焦点送到关闭钮，保证读屏 / 键盘仍有入口。
        this.getUIContext().getFocusController().requestFocus('desktopSettingsClose');
        focused = true;
      } catch (_) {
        focused = false;
      }
    }
    if (focused || this.focusAttempts >= 3) { return; }
    this.focusTimer = setTimeout((): void => {
      this.focusTimer = -1;
      this.requestSettingsFocus();
    }, 60);
  }

  private panelRadius(): number {
    return this.panelCompact ? 0 : 28;
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      if (this.params !== undefined) {
        // 遮罩：独立层，点击外部关闭（与 bindSheet 外部点击关闭一致）。
        Row() {
          Blank()
        }
          .width('100%')
          .height('100%')
          .backgroundColor($r('app.color.desktop_settings_mask'))
          .opacity(this.appear)
          .accessibilityLevel('no')
          .onClick((): void => {
            this.onBackdropClose();
          })
        // 设置面板：不透明实底 + 同一份 buildDesktopSettingsSurface（SettingsPane / 方案 B 单 C）。
        Stack() {
          buildDesktopSettingsSurface(this.params)
        }
        .width(this.panelWidth)
        .height(this.panelHeight)
        .backgroundColor($r('app.color.desktop_settings_surface'))
        .borderRadius(this.panelRadius())
        .clip(true)
        .shadow({
          radius: 24,
          color: $r('app.color.desktop_surface_shadow_prominent'),
          offsetX: 0,
          offsetY: 8
        })
        .opacity(this.appear)
        .scale({ x: this.scaleValue, y: this.scaleValue })
        .accessibilityRole(AccessibilityRoleType.DIALOG)
        .accessibilityText($r('app.string.desktop_workspace_settings'))
        .onKeyEvent((event: KeyEvent): void => {
          desktopDialogEscapeClose(event, (): void => {
            this.onBackdropClose();
          });
        })
      }
    }
    .width('100%')
    .height('100%')
    .focusable(true)
    .tabIndex(0)
    .onKeyEvent((event: KeyEvent): void => {
      desktopDialogEscapeClose(event, (): void => {
        this.onBackdropClose();
      });
    })
    .onAppear((): void => {
      if (this.shown) {
        this.scheduleFocus();
        this.animatePanel(true);
      }
    })
  }
}