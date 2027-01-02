import { webview } from '@kit.ArkWeb';
import { window, display } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { common } from '@kit.AbilityKit';
import { PetWindowHolder, PET_VIEW_SCALE } from 'platform';

const DOMAIN: number = 0xD004;
const TAG: string = 'entry/pet';

/** 与 dsh-pet preload.js 同名的桥；回调由 runJavaScript 调 __DSHM_PET_DELIVER__。 */
class PetBridge {
  controller: webview.WebviewController | undefined = undefined;
  private interactive: boolean = true;
  private busy: boolean = false;
  private touchableState: boolean = true;
  private pulseTimer: number = -1;
  private pulseRestoreTimer: number = -1;
  /** 最近一次成功下发的可触区域（窗口内 px，四元组）；空 = 未启用按区域可触。 */
  private lastArea: number[] = [];
  private lastAreaAt: number = 0;

  /**
   * 【2026-11-27 跟手度修复】
   *
   * 原实现每帧都同时调 `moveWindowTo` + `resize`，且不合并：
   *   · 拖动时尺寸根本不变，`resize` 是纯浪费（窗口系统一次矩形变更 ≈ 一次合成）；
   *   · 逐帧串行下发会让窗口系统排队，JS 已经移到新位置了，窗口还在补旧帧 ⇒
   *     "手感发飘 / 追不上手指"。
   *
   * 现在三件事：
   *   ① **合并帧**：上一次 move/resize 未 settle 时只记录最新参数，settle 后再应用
   *      最后一帧（中间帧直接丢弃，视觉上等价，窗口系统少排一队）；
   *   ② **尺寸/位置未变不发调用**（`Math.round` 后比较，避免亚像素抖动产生空操作）；
   *   ③ 触摸区域仍在 settle 后重设（SDK 要求，见原注释）。
   */
  private boundsBusy: boolean = false;
  private pendingBounds: number[] | undefined = undefined;
  /** 当前批次序号：窗口系统迟迟不回调时由看门狗强制收尾，并让迟到的 Promise 回调失效。 */
  private boundsSeq: number = 0;
  private boundsWatchdog: number = -1;
  private lastWinX: number = Number.NaN;
  private lastWinY: number = Number.NaN;
  private lastWinW: number = Number.NaN;
  private lastWinH: number = Number.NaN;
  /** setTouchableAreas 被系统拒绝（缺 SET_WINDOW_TOUCH_AREAS 权限/能力）：不再逐帧重试。 */
  private touchAreaUnsupported: boolean = false;

  /** ArkUI 侧 onTouch 回调的原生屏幕坐标（vp，displayX/displayY，屏幕坐标系），供 shim 计算稳定的 screenX/Y。 */
  private nativePx: number = Number.NaN;
  private nativePy: number = Number.NaN;
  private nativeCount: number = 0;
  private lastPushAt: number = 0;
  private lastPushPx: number = Number.NaN;
  private lastPushPy: number = Number.NaN;
  /**
   * 与 setBounds 等价，但由 asyncMethodList 暴露：插件调用时不会阻塞 WebView 的 JS 线程
   * （同步桥每次往返约 4~6ms，拖动时每帧都调会把页面帧率拖低）。本方法已在 UI 线程执行，
   * 直接应用即可，不再额外 setTimeout 延迟一帧。
   */
  setBoundsAsync(x: number, y: number, w: number, h: number, boxX: number, boxY: number,
    size: number, bottomPad: number, vx: number, vy: number, marginL: number, marginT: number): void {
    this.setBounds(x, y, w, h, boxX, boxY, size, bottomPad, vx, vy, marginL, marginT);
  }
  noteNativePointer(x: number, y: number): void {
    this.nativePx = x;
    this.nativePy = y;
    this.nativeCount++;
    // 指针推送节流：每 ~8ms 且移动超过 0.5vp 才推一次，避免高频 runJavaScript 拖慢触摸派发。
    const now: number = Date.now();
    if (now - this.lastPushAt < 8) {
      return;
    }
    if (Number.isFinite(this.lastPushPx) &&
      Math.abs(x - this.lastPushPx) < 0.5 && Math.abs(y - this.lastPushPy) < 0.5) {
      return;
    }
    this.lastPushAt = now;
    this.lastPushPx = x;
    this.lastPushPy = y;
    const c: webview.WebviewController | undefined = this.controller;
    if (c !== undefined) {
      c.runJavaScript(`window.__DSHM_PET_POINTER__=[${x},${y},${this.nativeCount}]`).catch((): void => {});
    }
  }

  getNativePointer(): string {
    if (!Number.isFinite(this.nativePx)) {
      return '';
    }
    return `${this.nativePx},${this.nativePy},${this.nativeCount}`;
  }

  setBounds(x: number, y: number, w: number, h: number, boxX: number, boxY: number,
    size: number, bottomPad: number, vx: number, vy: number, marginL: number, marginT: number): void {
    const sub: window.Window | undefined = PetWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    /* 包围盒必须每帧更新：setTouchableAreas 依赖它，且与窗口矩形解耦。 */
    PetWindowHolder.boxX = boxX;
    PetWindowHolder.boxY = boxY;
    PetWindowHolder.boxSize = size;
    PetWindowHolder.boxPad = bottomPad;
    /*
     * 宿主主窗与子窗同帧跟随同一份宠物包围盒：宿主 24×24、置顶、压在宠物身下；
     * 放在 boundsBusy 判定之前：即使子窗移动被合并，宿主也始终贴着最新目标。
     */
    /* 宠物可见舞台（视频区）是 [boxX, boxX+size] × [boxY+bottomPad, boxY+bottomPad+size*9/16]，
     * 宿主中心取舞台高度的 0.62 倍处（宠物下半身）。 */
    /*
     * 宿主主窗跟着「已渲染」的宠物，而不是目标坐标：子窗 moveWindowTo 是异步的，
     * 宠物的已渲染屏幕坐标 = 子窗当前实际位置 + (宠物目标坐标 − 子窗目标原点)。
     */
    PetWindowHolder.subWinX = x;
    PetWindowHolder.subWinY = y;
    let rcx: number = boxX + size / 2;
    let rcy: number = boxY + bottomPad + size * 9 / 16 * 0.62;
    if (PetWindowHolder.relMode) {
      // 相对定位：子窗原点 = 宿主原点 + offset；宿主中心 = 宠物下半身中心（boxX+size/2, boxY+pad+h*0.62）
      // ⇒ offset = 目标窗口原点 − 宿主原点 = (x−boxX) − size/2 + hostW/2，竖直同理。
      const hw: number = PetWindowHolder.hostW > 0 ? PetWindowHolder.hostW : 76;
      const hh: number = PetWindowHolder.hostH > 0 ? PetWindowHolder.hostH : 76;
      const offX: number = Math.round(x - boxX - size / 2 + hw / 2);
      const offY: number = Math.round(y - boxY - bottomPad - size * 9 / 16 * 0.62 + hh / 2);
      if (offX !== PetWindowHolder.relOffX || offY !== PetWindowHolder.relOffY) {
        PetWindowHolder.relOffX = offX;
        PetWindowHolder.relOffY = offY;
        try {
          sub.setRelativePositionToParentWindowEnabled(true, window.WindowAnchor.TOP_START, offX, offY)
            .catch((e: BusinessError): void => {
              hilog.info(DOMAIN, TAG, 'rel offset rejected: %{public}d', e.code);
            });
        } catch (e) {
          hilog.info(DOMAIN, TAG, 'rel offset threw: %{public}d', (e as BusinessError).code);
        }
      }
    }
    if (!PetWindowHolder.relMode) {
      // 非相对定位模式：按已渲染子窗坐标换算（子窗异步滞后时宿主仍藏在宠物身下）
      try {
        const sr: window.Rect = sub.getWindowProperties().windowRect;
        if (sr.width > 0 && sr.height > 0) {
          rcx = sr.left + (rcx - x);
          rcy = sr.top + (rcy - y);
        }
      } catch (e) {
      }
    }
    // 相对定位模式下子窗由宿主带着走：宿主中心钉在宠物躯干中心（子窗坐标系内固定），
    // 宿主与子窗永远同帧移动，不会露出宿主主窗的底色方块。
    PetWindowHolder.followCenter(rcx, rcy);
    if (this.boundsBusy) {
      this.pendingBounds = [x, y, w, h];
      return;
    }
    this.applyBounds(x, y, w, h);
  }

  /** 应用一帧窗口矩形；完成后取合并期间的最新一帧继续。 */
  private applyBounds(x: number, y: number, w: number, h: number): void {
    const sub: window.Window | undefined = PetWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    const nx: number = Math.round(x);
    const ny: number = Math.round(y);
    const nw: number = Math.round(w);
    const nh: number = Math.round(h);
    const needMove: boolean = nx !== this.lastWinX || ny !== this.lastWinY;
    const needResize: boolean = nw !== this.lastWinW || nh !== this.lastWinH;
    if (!needMove && !needResize) {
      this.applyTouchableAreas();
      return;
    }
    /*
     * 拖动跟手：纯位移帧（尺寸不变）不进入 boundsBusy 串行队列，也不等待上一帧 Promise settle，
     * 直接逐帧下发。此前每帧都要等 moveWindowToAsync 落地才发下一帧，快速拖动时窗口总落后
     * 一帧以上，表现为「追不上手指」并露出滞后窗口。
     */
    if (needMove && !needResize) {
      this.lastWinX = nx;
      this.lastWinY = ny;
      if (!PetWindowHolder.relMode) {
        this.moveSubFast(sub, nx, ny);
      }
      this.applyTouchableAreas();
      return;
    }
    this.lastWinX = nx;
    this.lastWinY = ny;
    this.lastWinW = nw;
    this.lastWinH = nh;
    this.boundsBusy = true;
    const seq: number = ++this.boundsSeq;
    if (this.boundsWatchdog >= 0) {
      clearTimeout(this.boundsWatchdog);
    }
    /*
     * 看门狗：moveWindowToAsync/resizeAsync 的 Promise 在窗口系统真正生效时才 resolve，
     * 一旦窗口系统迟迟不回，boundsBusy 与 subResizing 会永久卡住 —— 后续拖动全部被合并丢弃，
     * 掩码也不再重挂。600ms 后强制收尾，迟到的回调由 seq 判定忽略。
     */
    this.boundsWatchdog = setTimeout((): void => {
      this.boundsWatchdog = -1;
      if (seq !== this.boundsSeq) {
        return;
      }
      hilog.warn(DOMAIN, TAG, 'setBounds settle timeout, force finish');
      this.boundsSeq++;
      PetWindowHolder.subResizing = false;
      this.finishBounds();
    }, 600);
    if (needResize) {
      // 尺寸在变：通知 PetAbility 暂停挂掩码（旧掩码与新窗口取交集会裁掉内容）
      PetWindowHolder.subResizing = true;
    }
    const moved: Promise<void> = (needMove && !PetWindowHolder.relMode)
      ? this.moveSub(sub, nx, ny)
      : Promise.resolve();
    const resized: Promise<void> = needResize
      ? this.resizeSub(sub, nw, nh)
      : Promise.resolve();
    Promise.all([moved, resized]).then((): void => {
      if (seq !== this.boundsSeq) {
        return;
      }
      this.clearBoundsWatchdog();
      PetWindowHolder.subResizing = false;
      if (needResize && PetWindowHolder.onSubRectChanged !== undefined) {
        // 窗口尺寸变了：立即让 PetAbility 重挂边框掩码（旧掩码与新窗口取交集会裁掉新长出来的部分）
        PetWindowHolder.onSubRectChanged();
      }
      this.applyTouchableAreas();
      this.finishBounds();
    }).catch((_e: Error): void => {
      if (seq !== this.boundsSeq) {
        return;
      }
      this.clearBoundsWatchdog();
      PetWindowHolder.subResizing = false;
      this.finishBounds();
    });
  }

  private clearBoundsWatchdog(): void {
    if (this.boundsWatchdog >= 0) {
      clearTimeout(this.boundsWatchdog);
      this.boundsWatchdog = -1;
    }
  }

  /**
   * 移动子窗：优先 moveWindowToAsync（Promise 在窗口系统真正生效后 resolve），
   * 失败（如非 FLOATING 返回 1300010 / 设备不支持 801）再回退 moveWindowTo。
   * 旧接口在「调用成功」就 resolve，并不代表窗口已经移动，配合 boundsBusy 合并时
   * 会让窗口系统排队补旧帧，快速拖动表现为跳帧/滞后。
   */
  /** 纯位移帧的快速路径：不 await、不排队，窗口系统按调用顺序合并应用。 */
  private moveSubFast(sub: window.Window, x: number, y: number): void {
    try {
      const r: Promise<void> = sub.moveWindowTo(x, y);
      if (r !== undefined && r !== null && typeof r.catch === 'function') {
        r.catch((e: BusinessError): void => {
          hilog.info(DOMAIN, TAG, 'moveWindowTo rejected: %{public}d', e.code);
        });
      }
    } catch (e) {
      const err = e as BusinessError;
      hilog.info(DOMAIN, TAG, 'moveWindowTo threw: %{public}d', err.code);
    }
  }

  private async moveSub(sub: window.Window, x: number, y: number): Promise<void> {
    try {
      await sub.moveWindowToAsync(x, y);
    } catch (e) {
      const err = e as BusinessError;
      hilog.info(DOMAIN, TAG, 'moveWindowToAsync rejected: %{public}d', err.code);
      try {
        await sub.moveWindowTo(x, y);
      } catch (e2) {
        const err2 = e2 as BusinessError;
        hilog.info(DOMAIN, TAG, 'setBounds move rejected: %{public}d', err2.code);
      }
    }
  }

  /** 改变子窗尺寸：优先 resizeAsync（生效后 resolve），失败回退 resize。 */
  private async resizeSub(sub: window.Window, w: number, h: number): Promise<void> {
    /*
     * 窗口尺寸变化后，旧掩码会与新窗口取交集：新长出来的那部分（气泡/菜单展开）在
     * 新掩码挂上前是透明的，看起来就是「内容被裁掉一截」。resize 前先清掩码，
     * resize 落地后由 onSubRectChanged 立即按新尺寸重挂（clearWindowMask 仅 API 24+，旧版跳过）。
     */
    try {
      // 必须等清除落地再 resize：否则清除回调晚于重挂的新掩码会把新掩码也抹掉
      if (typeof sub.clearWindowMask === 'function') {
        await sub.clearWindowMask();
        PetWindowHolder.maskCleared = true;
      }
    } catch (e) {
      // 未设置过掩码（1300002 第 3 条）/旧版无此接口：继续 resize，重挂时按新尺寸判断
    }
    try {
      await sub.resizeAsync(w, h);
    } catch (e) {
      const err = e as BusinessError;
      hilog.info(DOMAIN, TAG, 'resizeAsync rejected: %{public}d', err.code);
      try {
        await sub.resize(w, h);
      } catch (e2) {
        const err2 = e2 as BusinessError;
        hilog.info(DOMAIN, TAG, 'setBounds resize rejected: %{public}d', err2.code);
      }
    }
  }

  private finishBounds(): void {
    this.boundsBusy = false;
    if (this.lastWinW > 0 && this.lastWinH > 0) {
      PetWindowHolder.notifyPetReady();
    }
    const pending: number[] | undefined = this.pendingBounds;
    if (pending !== undefined) {
      this.pendingBounds = undefined;
      this.applyBounds(pending[0], pending[1], pending[2], pending[3]);
    }
  }


  /** 当前子窗在屏幕上的原点（物理 px，逗号分隔）。shim 用它 + clientX*dpr 还原稳定的指针屏幕坐标。 */
  getWinOrigin(): string {
    const sub: window.Window | undefined = PetWindowHolder.sub;
    if (sub === undefined) {
      return '';
    }
    try {
      const r: window.Rect = sub.getWindowProperties().windowRect;
      if (r.width > 0 && r.height > 0) {
        return `${r.left},${r.top}`;
      }
    } catch (e) {
    }
    return '';
  }

  setInteractive(v: boolean): void {
    this.interactive = v;
    // 窗口常态可触：窗口已由 shim 收紧到「宠物∪可见UI+20px」，透明区点击损失不可感知；
    // 换取 hover 稳定（不再依赖 300ms 脉冲碰运气，点按/拖动/右键即时生效）。
    this.stopPulse();
    this.applyTouchable(true);
  }

  setInputBusy(v: boolean): void {
    this.busy = v;
    this.stopPulse();
    this.applyTouchable(true);
  }

  setInputRegions(json: string): void {
    // 插件侧上报的可触区域统一以「宠物本体包围盒」为准（setBounds 已带 boxX/boxY/size），
    // 这里只作为触发点，不信任 json 的坐标系（插件可能传屏幕坐标或 DOM 坐标）。
    this.applyTouchableAreas();
  }

  requestKeyboardFocus(): void {
  }

  openDshSite(url: string): void {
    try {
      const ctx = getContext() as common.UIAbilityContext;
      ctx.openLink(url, { appLinkingOnly: false }).catch((e: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, 'openDshSite failed: %{public}d', e.code);
      });
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'openDshSite context failed');
    }
  }

  focusDshHost(): void {
  }

  deliverDisplays(): void {
    const c: webview.WebviewController | undefined = this.controller;
    if (c === undefined) {
      return;
    }
    try {
      const d: display.Display = display.getDefaultDisplaySync();
      const rect: string = `{"x":0,"y":0,"width":${d.width},"height":${d.height}}`;
      const geo: string = `{"hull":${rect},"areas":[${rect}],"workAreas":[${rect}],"panels":[${rect}],"primaryIndex":0,"topInsetRatio":0}`;
      c.runJavaScript(`window.__DSHM_PET_DELIVER__ && window.__DSHM_PET_DELIVER__('displays', ${geo})`)
        .catch((e: BusinessError): void => {
          hilog.info(DOMAIN, TAG, 'deliverDisplays failed: %{public}d', e.code);
        });
    } catch (e) {
      // 忽略：渲染页会用 window.screen 兜底
    }
  }

  private applyTouchable(v: boolean, force: boolean = false): void {
    if (!force && this.touchableState === v) {
      return;
    }
    this.touchableState = v;
    const sub: window.Window | undefined = PetWindowHolder.sub;
    if (sub !== undefined) {
      sub.setWindowTouchable(v).catch((e: BusinessError): void => {
        hilog.info(DOMAIN, TAG, 'setInteractive rejected: %{public}d', e.code);
      });
    }
  }

  /**
   * 按宠物本体包围盒下发「窗口可触区域」：区域外点击穿透到桌面 / 下层应用。
   *
   * 背景（2026-11-23 用户反馈）：桌宠窗口 620×620，宠物本体只占中间一块，
   * 透明区域此前也整窗 `setWindowTouchable(true)` ⇒ 点在宠物旁边什么都不会发生。
   * 官方按区域方案是 `setTouchableAreas`，但它要求 `ohos.permission.SET_WINDOW_TOUCH_AREAS`
   * （system_basic，需 ACL）且 @since 26；拿不到权限时返回 201 —— 这时降级为整窗可触，
   * 保证宠物本身仍然可点，只是透明区继续吃点击。
   *
   * 注意：SDK 明文「窗口矩形变化后设置失效」，所以每次 move/resize 落地都要重设；
   * 用 2px 容差 + 120ms 节流，避免动画每帧都调。
   */
  private applyTouchableAreas(): void {
    const sub: window.Window | undefined = PetWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    if (this.touchAreaUnsupported) {
      // 系统已明确拒绝按区域可触：保持整窗可触，不再逐帧发注定失败的调用
      this.applyTouchable(true);
      return;
    }
    const size: number = PetWindowHolder.boxSize;
    const bx: number = PetWindowHolder.boxX;
    const by: number = PetWindowHolder.boxY;
    if (!(size > 0) || bx < 0 || by < 0) {
      this.applyTouchable(true, true);
      return;
    }
    let rect: window.Rect;
    try {
      const r: window.Rect = sub.getWindowProperties().windowRect;
      const pad: number = 10;
      const l: number = Math.max(0, Math.round(bx - r.left - pad));
      const t: number = Math.max(0, Math.round(by - r.top - pad));
      const rr: number = Math.min(r.width, Math.round(bx - r.left + size + pad));
      const bb: number = Math.min(r.height, Math.round(by - r.top + size + pad));
      if (rr <= l || bb <= t) {
        this.applyTouchable(true, true);
        return;
      }
      rect = { left: l, top: t, width: rr - l, height: bb - t };
    } catch (e) {
      this.applyTouchable(true, true);
      return;
    }
    const now: number = Date.now();
    const prev: number[] = this.lastArea;
    const same: boolean = prev.length === 4
      && Math.abs(prev[0] - rect.left) <= 2 && Math.abs(prev[1] - rect.top) <= 2
      && Math.abs(prev[2] - rect.width) <= 2 && Math.abs(prev[3] - rect.height) <= 2;
    if (same && now - this.lastAreaAt < 120) {
      return;
    }
    this.lastArea = [rect.left, rect.top, rect.width, rect.height];
    this.lastAreaAt = now;
    try {
      sub.setTouchableAreas([rect]).catch((e: BusinessError): void => {
        // 201 = 缺 SET_WINDOW_TOUCH_AREAS（system_basic，需 ACL）；801 = 设备不支持
        hilog.info(DOMAIN, TAG, 'setTouchableAreas rejected: %{public}d，降级整窗可触', e.code);
        if (e.code === 201 || e.code === 801) {
          this.touchAreaUnsupported = true;
        }
        this.lastArea = [];
        this.applyTouchable(true, true);
      });
    } catch (e) {
      this.touchAreaUnsupported = true;
      this.applyTouchable(true, true);
    }
  }

  private stopPulse(): void {
    if (this.pulseTimer >= 0) {
      clearInterval(this.pulseTimer);
      this.pulseTimer = -1;
    }
    if (this.pulseRestoreTimer >= 0) {
      clearTimeout(this.pulseRestoreTimer);
      this.pulseRestoreTimer = -1;
    }
  }

  /** 页面就绪后补一次：首帧时 setBounds 可能还没到，窗口矩形却已定。 */
  refreshTouchableAreas(): void {
    this.applyTouchableAreas();
  }
}

@Entry
@Component
struct PetWeb {
  @StorageProp('dshPetUrl') private url: string = '';
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: PetBridge = new PetBridge();

  aboutToAppear(): void {
    this.bridge.controller = this.controller;
  }

  /**
   * 2026-12-26 桌宠默认尺寸裁剪 / 锚点空白窗修复（与 entry 同源）。
   *
   * PC 上 ArkWeb `controller.zoom(0.78)` 未生效（innerWidth 仍是未缩放值），探针页却按
   * query scale=density*0.78 计算窗口 → 渲染比窗口大 1/0.78、宠物底部被裁，且 #root 偏移
   * 错位会把 70×70 白色锚点主窗从透明区露出（表现为多一个空白窗口）。改为页面脚本前注入
   * CSS `html{zoom:0.78}` 与 devicePixelRatio getter(= density*0.78)，让二者同源对齐。
   */
  private dprScripts(): ScriptItem[] {
    const d: display.Display = display.getDefaultDisplaySync();
    const density: number = d.densityPixels > 0 ? d.densityPixels : 1;
    const scale: number = density * PET_VIEW_SCALE;
    const script: string = '(function(){try{window.__dshmOrigDpr=window.devicePixelRatio;'
      + 'Object.defineProperty(window,"devicePixelRatio",{configurable:true,get:function(){return '
      + scale.toString() + ';}});'
      + 'function z(){try{var s=document.createElement("style");s.id="dshm-pet-zoom";'
      + 's.textContent="html{zoom:' + PET_VIEW_SCALE.toString() + ';}";'
      + '(document.head||document.documentElement).appendChild(s);}catch(e){window.__dshmZoomErr=String(e);}}'
      + 'if(document.documentElement){z();}else{document.addEventListener("readystatechange",z,{once:true});}'
      + '}catch(e){window.__dshmDprErr=String(e);}})();';
    const item: ScriptItem = { script: script, scriptRules: ['*'] };
    return [item];
  }

  build() {
    Stack() {
      Web({ src: this.url, controller: this.controller })
        .javaScriptOnDocumentStart(this.dprScripts())
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .zoomAccess(true)
        .fileAccess(false)
        .backgroundColor(Color.Transparent)
        .javaScriptProxy({
          object: this.bridge,
          name: '__DSHM_PET_BRIDGE__',
          methodList: ['setBounds', 'getWinOrigin', 'getNativePointer', 'setInteractive', 'setInputBusy', 'setInputRegions',
            'requestKeyboardFocus', 'openDshSite', 'focusDshHost'],
          asyncMethodList: ['setBoundsAsync'],
          controller: this.controller
        })
        .onTouch((e: TouchEvent): void => {
          const ts: TouchObject[] = e.touches;
          if (ts.length > 0) {
            this.bridge.noteNativePointer(ts[0].displayX, ts[0].displayY);
          } else if (e.changedTouches.length > 0) {
            this.bridge.noteNativePointer(e.changedTouches[0].displayX, e.changedTouches[0].displayY);
          }
        })
        .onPageEnd((): void => {
          this.controller.runJavaScript('window.dispatchEvent(new Event("resize"))').catch((): void => {});
          this.bridge.deliverDisplays();
          this.bridge.refreshTouchableAreas();
        })
        .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
          // 插件未安装 / 路由未注册：主文档 4xx 直接收起宿主，不留空白窗。
          if (event.request.isMainFrame() && event.response.getResponseCode() >= 400) {
            hilog.warn(DOMAIN, TAG, 'pet page http %{public}d，关闭桌宠',
              event.response.getResponseCode());
            const closeRequest: (() => void) | undefined = PetWindowHolder.onCloseRequest;
            if (closeRequest !== undefined) {
              closeRequest();
              return;
            }
            (getContext(this) as common.UIAbilityContext).terminateSelf()
              .catch((_e: BusinessError): void => {});
          }
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
