/**
 * R37-1 / R38-1：工作台页面树设置覆盖层（R32-3 E1 + E2：可见态承载 + opacity(0) 空闲预热 / 停放）。
 *
 * 【与 R30 归档版的关键差异】
 *   · 可见态（打开 / 关闭动画期，`overlayVisible()` = shown || closing）保持不透明实底
 *     （`desktop_settings_surface`）、焦点入口 / Escape / 遮罩点击 / DIALOG 语义与底层模态隔离；
 *     不叠系统材质：R30 真机证据（2026-12-18 07:33）显示页面树 Stack 内 `systemMaterial` 面板
 *     会半透明透出底层会话 / 终端。
 *   · R38-1 透明预热 / 停放态（shown=false && closing=false）：工作台可把同一 overlay 以 opacity(0)
 *     保持挂载 / 布局（让 SettingsPane 内 R26-1 900ms 预热加载同一份 C），此时根层把透明度 / 命中 /
 *     Tab 焦点 / 读屏全部收回；R39-2 起命中改用 API 20+ `HitTestMode.BLOCK_DESCENDANTS`（自身与全部
 *     后代不参与触摸测试、不阻塞底层兄弟），根 Stack 仍为内置容器 `focusable(false)`：ArkUI
 *     FocusHub.IsFocusableWholePath 会校验全部祖先 `IsFocusableNode()`，任一祖先 focusable=false
 *     即整棵子树不可获焦（Tab 走焦 / requestFocus 均拒绝，SDK 150002 祖先不可获焦），且由设置面板
 *     根 Column 休眠信号再兜一层；读屏 `accessibilityLevel('no-hide-descendants')`（K36 同口径）；
 *     **绝不使用 Visibility.None / Hidden 根，也不使用 `enabled(false)`（会冻结内部 ArkWeb 加载）**，
 *     不创建第二份 C（方案 B 单 C）。可见 / closing 时恢复 R37 遮罩关闭 / 面板交互 / 焦点 / Escape。
 *   · 设置面板仍由同一份 `buildDesktopSettingsSurface(params)` 承载（同一 SettingsPane / 同一
 *     常驻设置原版面 C / 方案 B 单 C 共享），不迁移节点、不移动 ArkWeb、不重建第二 C。
 *   · 隐藏态不排焦点 / 不播打开动画；关闭动画结束由工作台决定原位透明停放 45s（等效 R28 暖池）
 *     还是整棵卸载，本组件自身不持有任何预热 / 轮询定时器。
 *
 * 【职责边界】预热排队 / 挂载 / 卸载时机、状态校验与 bindSheet 回退全部由 DesktopWorkspace 持有；
 * 本组件只负责呈现（可见 / 透明）、开合动画、焦点入口与 Escape / 遮罩点击关闭。参数经
 * `DesktopSettingsOverlayBridge` 传入（避免 @Prop 深拷贝带回调的对象），工作台通过
 * `paramsRevision` 触发同步更新 section / compact / ownerEpoch / 主题参数。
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
  /** 仅作打开 / 关闭动画的过渡值；透明预热 / 停放态保持 0 / 0.96（不闪满屏）。 */
  @State private appear: number = 0;
  @State private scaleValue: number = 0.96;
  private focusTimer: number = -1;
  private focusAttempts: number = 0;
  /** R39-2：仅当 overlay 曾处于可见（shown / closing）后转回透明停放时主动清焦点，避免焦点滞留在隐藏树。 */
  private wasPresentedVisible: boolean = false;

  aboutToAppear(): void {
    const bridge: DesktopSettingsOverlayBridge | undefined = this.bridge;
    if (bridge !== undefined) {
      this.params = bridge.current();
    }
    // 首帧从 0 / 0.96 起步：可见打开由 onAppear animateTo 到 1 / 1；透明预热 / 停放保持 0 / 0.96。
    this.appear = 0;
    this.scaleValue = 0.96;
  }

  aboutToDisappear(): void {
    this.clearFocusTimer();
    this.focusAttempts = 0;
  }

  /** R38-1：overlay 是否处于可见态（打开或关闭动画期）；透明预热 / 停放时为 false。 */
  private overlayVisible(): boolean {
    return this.shown || this.closing;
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
      // 关闭动画期间保持可见，只把面板与遮罩淡出；动画结束由工作台决定透明停放或卸载整棵 overlay。
      this.animatePanel(false);
      this.wasPresentedVisible = true;
      return;
    }
    // R39-2：可见 → 透明停放：主动把焦点交回页面根容器（不留在隐藏子树），再保持 0 / 0.96。
    if (this.wasPresentedVisible) {
      this.wasPresentedVisible = false;
      this.releaseOverlayFocus();
    }
    // 透明预热 ↔ 停放：保持 0 / 0.96（不播动画 / 不占焦点）。
    this.appear = 0;
    this.scaleValue = 0.96;
  }

  /** R39-2：把焦点从 overlay 子树交还页面根容器（clearFocus 失败时由根 Stack focusable(false) 自动失焦兜底）。 */
  private releaseOverlayFocus(): void {
    try {
      this.getUIContext().getFocusController().clearFocus();
    } catch (_) {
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
    // R39-2：scheduleFocus 只在 shown=true 可见态调用；标记曾可见，停放转透明时据此把焦点交还页面根。
    this.wasPresentedVisible = true;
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
          .hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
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
        .hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
        .accessibilityRole(AccessibilityRoleType.DIALOG)
        .accessibilityText($r('app.string.desktop_workspace_settings'))
        .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')
        .onKeyEvent((event: KeyEvent): void => {
          if (!this.overlayVisible()) {
            event.stopPropagation();
            return;
          }
          desktopDialogEscapeClose(event, (): void => {
            this.onBackdropClose();
          });
        })
      }
    }
    .width('100%')
    .height('100%')
    // R38-1 / R39-2：透明预热 / 停放（shown=false && closing=false）保持挂载与布局（opacity 0），
    // 但整棵子树退出命中 / Tab 焦点 / 读屏：BLOCK_DESCENDANTS 让根与所有后代都不参与触摸测试且
    // 不阻塞底层兄弟（API 20+ 语义）；根为内置 Stack，focusable(false) 对全部后代生效（祖先不可获焦
    // 拦截 Tab/方向键走焦与 requestFocus）；可见 / 关闭动画期恢复 R37 行为。
    .opacity(this.overlayVisible() ? 1 : 0)
    .hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    .focusable(this.overlayVisible())
    .tabIndex(this.overlayVisible() ? 0 : -1)
    .accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')
    .onKeyEvent((event: KeyEvent): void => {
      if (!this.overlayVisible()) {
        event.stopPropagation();
        return;
      }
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