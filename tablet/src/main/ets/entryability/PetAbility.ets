import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window, display } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { http } from '@kit.NetworkKit';
import fs from '@ohos.file.fs';
import { PetWindowHolder, PET_VIEW_SCALE } from 'platform';

const DOMAIN: number = 0xD004;
const TAG: string = 'entry/pet';

/**
 * dsh-pet 桌面宿主 Ability（PC/2in1）。
 *
 * 不绘制宠物：只创建宿主主窗 + 透明子窗，子窗加载 dsh-pet 自己的
 * runtime/electron-helper/probe.html（由宿主 /dsh-pet-native 路由提供）。
 *
 * 插件未安装 / 无 desktop 宠物时，页面会 404 / 无内容；本 Ability 只做窗口壳，
 * 不解析宠物配置。
 */
export default class PetAbility extends UIAbility {
  private hostWin: window.Window | undefined = undefined;
  private petSub: window.Window | undefined = undefined;
  private syncTimer: number = -1;
  private maskedW: number = -1;
  private maskedH: number = -1;
  private maskBusy: boolean = false;
  private maskPending: boolean = false;
  private checkTimer: number = -1;
  private checkBusy: boolean = false;
  private petHttp: http.HttpRequest = http.createHttp();
  private revealed: boolean = false;
  private revealTimer: number = -1;

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'PetAbility onCreate');
    try {
      AppStorage.setOrCreate<boolean>('dshPetAlive', true);
    } catch (e) {
    }
  }

  /**
   * 在 loadContent / 首帧前把宿主主窗缩成透明小方块。
   *
   * 2026-12-24 用户反馈：桌宠跟随 APP 启动时，PetAbility 主窗会按已启动应用的默认窗口尺寸
   * 短暂/持续地显示，看起来像「桌宠窗口跟 APP 窗口一样大」。根因是主窗尺寸、透明底色、
   * 无装饰/无阴影都在 waitAndSetup 的异步 HTTP 检查之后才设置；这里提前到加载页面
   * 之前完成，避免任何一帧大窗露出来。
   */
  private prepareHostWindowEarly(win: window.Window): Promise<void> {
    /* 同步调用必须最先执行：首帧前立刻去掉标题栏/按钮并把底色抹透明，
       不等待任何异步窗口操作，避免默认大窗在屏幕上停留。 */
    try {
      win.setWindowBackgroundColor('#00000000');
    } catch (e) { /* ignore */ }
    try {
      win.setWindowDecorVisible(false);
      win.setWindowTitleButtonVisible(false, false, false);
    } catch (e) { /* ignore */ }
    /* 容器 active 透明、inactive 白色（系统要求 inactive 透明度固定 FF，传透明会 401）；
       宿主窗在宠物页面就绪前保持最小化，不露出这个白色底。 */
    try {
      win.setWindowContainerColor('#00000000', '#FFFFFFFF');
    } catch (e) { /* ignore */ }
    try {
      win.setWindowShadowEnabled(false).catch((_e: BusinessError): void => {});
    } catch (e) { /* ignore */ }
    try {
      win.setWindowTitle('DSHM 桌宠').catch((_e: BusinessError): void => {});
    } catch (e) { /* ignore */ }
    /* 缩窗必须先于其它异步设置：forcible 最小尺寸为 40vp，平板端不能缩到 24（会被窗口服务拒绝）。 */
    return win.setWindowLimits({ minWidth: 40, minHeight: 40 }, true).then((): Promise<void> => {
      return win.resize(40, 40);
    }).catch((_e: BusinessError): void => {});
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    const loadHostPage = (): void => {
      windowStage.loadContent('pages/PetHost', (err: BusinessError): void => {
        if (err.code !== 0) {
          hilog.error(DOMAIN, TAG, 'loadContent failed: %{public}d', err.code);
          return;
        }
        windowStage.getMainWindow().then((win: window.Window): void => {
          /*
           * 宿主主窗只作「置顶父窗 + 子窗跟随」用，绝不能露出底色。
           * PetHost 页面本身是透明的，但窗口背景仍是系统默认的 #FFF0F0F0（深色 #FF1A1A1A），
           * 加上 startWindowBackground 默认白色：快速拖动时 100ms 跟随滞后，白色主窗就会从
           * 宠物透明边缘/身后露出来。这里在 loadContent 生效后立刻把内容窗底色抹成透明；
           * module.json5 的启动窗资源同步换成透明图/透明色（防启动瞬间闪白）。
           */
          try {
            win.setWindowBackgroundColor('#00000000');
          } catch (e) {
            hilog.info(DOMAIN, TAG, 'host setWindowBackgroundColor skipped');
          }
          this.waitAndSetup(windowStage, win);
        }).catch((e: BusinessError): void => {
          hilog.error(DOMAIN, TAG, 'getMainWindow failed: %{public}d', e.code);
        });
      });
    };
    try {
      const earlyWin: window.Window = windowStage.getMainWindowSync();
      if (earlyWin !== undefined && earlyWin !== null) {
        /* 同步透明/去装饰已在 prepareHostWindowEarly 第一拍完成；这里并发启动缩窗，
           loadContent 不等缩窗 Promise 落地（否则多等一次 IPC），缩窗/最小尺寸由
           waitAndSetup→setup 继续兜底保证。 */
        void this.prepareHostWindowEarly(earlyWin);
      }
    } catch (e) {
      hilog.info(DOMAIN, TAG, 'getMainWindowSync unavailable before loadContent');
    }
    loadHostPage();
  }

  /** dsh-pet 配置地址（带宿主 token）。 */
  private configUrl(): string {
    const base: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
    const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    if (base.length === 0) {
      return '';
    }
    const origin: string = base.endsWith('/') ? base.substring(0, base.length - 1) : base;
    return origin + '/dsh-pet-7340/config'
      + (token.length > 0 ? '?token=' + encodeURIComponent(token) : '');
  }

  /**
   * 本地 dsh-pet 配置文本（`$DSH_HOME/dsh-pet/main-config.jsonc`）。
   *
   * 【2026-11-27 为什么先读文件】0.2.3-alpha.2 把鉴权收紧成"Cookie，或仅在 `GET /`
   * 上用 `?token=` 换 Cookie"（`dsh-host-authentication-token` 的 `authorizeIndex`）。
   * 本 Ability 的 `petHttp` 不在 WebView 里、没有那份 Cookie，于是
   * `GET /dsh-pet-7340/config?token=…` 一律 404 ⇒ `hasDesktopPet` 永远为假 ⇒
   * PetAbility 起不来。改为直接读同沙箱里的配置文件，绕开鉴权。
   * 文件不存在时返回空串，调用方回退到原 HTTP 路径。
   */
  private localPetConfigText(): string {
    try {
      const home: string = this.context.filesDir + '/dsh/home';
      const paths: string[] = [
        home + '/dsh-pet/main-config.jsonc',
        home + '/dsh-pet/main-config.json',
      ];
      for (const path of paths) {
        try {
          const text: string = fs.readTextSync(path);
          if (text.length > 0) {
            return text;
          }
        } catch (e) {
          // 该候选不存在：继续下一个
        }
      }
    } catch (e) {
      // 拿不到 filesDir：交给 HTTP 回退
    }
    return '';
  }

  /** 是否存在 display=desktop|both 的宠物；优先本地配置，插件未装/接口 404 时返回 false。 */
  private async hasDesktopPet(): Promise<boolean> {
    if (this.checkBusy) {
      return true; // 上一次查询未回：按"仍在显示"处理，避免误杀
    }
    const local: string = this.localPetConfigText();
    if (local.length > 0) {
      return /"display"\s*:\s*"(desktop|both)"/.test(local);
    }
    const url: string = this.configUrl();
    if (url.length === 0) {
      return false;
    }
    this.checkBusy = true;
    try {
      const resp: http.HttpResponse = await this.petHttp.request(url, {
        method: http.RequestMethod.GET,
        connectTimeout: 3000,
        readTimeout: 3000,
        expectDataType: http.HttpDataType.STRING
      });
      const body: string = String(resp.result ?? '');
      return resp.responseCode === 200 && /"display"\s*:\s*"(desktop|both)"/.test(body);
    } catch (e) {
      return false;
    } finally {
      this.checkBusy = false;
    }
  }

  /** 静态路由是否可用（插件包已找到且 /dsh-pet-native 已注册）。 */
  private async hasNativePage(): Promise<boolean> {
    const page: string = this.buildUrl();
    if (page.length === 0) {
      return false;
    }
    try {
      const resp: http.HttpResponse = await this.petHttp.request(page, {
        method: http.RequestMethod.GET,
        connectTimeout: 3000,
        readTimeout: 3000,
        expectDataType: http.HttpDataType.STRING
      });
      return resp.responseCode === 200;
    } catch (e) {
      return false;
    }
  }

  /** 用宿主已发布的 URL/token 拼渲染页地址；拿不到就退出。 */
  private buildUrl(): string {
    const base: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
    const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    if (base.length === 0) {
      return '';
    }
    const origin: string = base.endsWith('/') ? base.substring(0, base.length - 1) : base;
    const sep: string = token.length > 0 ? '?' : '';
    const tokenPart: string = token.length > 0 ? 'token=' + encodeURIComponent(token) : '';
    const configUrl: string = origin + '/dsh-pet-7340/config' + sep + tokenPart;
    const d: display.Display = display.getDefaultDisplaySync();
    const scale: number = (d.densityPixels > 0 ? d.densityPixels : 1) * PET_VIEW_SCALE;
    return origin + '/dsh-pet-native/probe.html' + sep + tokenPart
      + '&configUrl=' + encodeURIComponent(configUrl)
      + '&petIndex=0&scale=' + String(scale)
      + '&bridge=0&openTarget=web&isWindowClampedToWorkArea=1';
  }

  /** 宿主 URL/token 可能晚于窗口就绪发布：最多等 30s 再建窗，避免首启空跑。 */
  private async waitAndSetup(stage: window.WindowStage, host: window.Window): Promise<void> {
    for (let i = 0; i < 60; i++) {
      if (this.buildUrl().length > 0) {
        if (!await this.hasDesktopPet()) {
          hilog.info(DOMAIN, TAG, '无 desktop/both 宠物，PetAbility 退出');
          this.context.terminateSelf().catch((_e: BusinessError): void => {});
          return;
        }
        if (!await this.hasNativePage()) {
          // 重启竞态：EntryAbility 拉起 PetAbility 时宿主尚未就绪（/dsh-pet-native 404/拒绝连接）。
          // 不再立刻退出，继续等下一轮（最多 60 轮 ≈ 30s），避免桌宠被永久关掉。
          hilog.warn(DOMAIN, TAG, '/dsh-pet-native 尚未就绪，继续等待');
          await new Promise<void>((resolve: () => void): void => {
            setTimeout(resolve, 500);
          });
          continue;
        }
        await this.setup(stage, host);
        this.startPetCheck();
        return;
      }
      await new Promise<void>((resolve: () => void): void => {
        setTimeout(resolve, 500);
      });
    }
    hilog.warn(DOMAIN, TAG, '等待宿主 URL 超时，PetAbility 退出');
    this.context.terminateSelf().catch((_e: BusinessError): void => {});
  }

  /** 运行期轮询：用户右键「不在桌面显示」后自动收起。 */
  private startPetCheck(): void {
    if (this.checkTimer >= 0) {
      return;
    }
    this.checkTimer = setInterval((): void => {
      this.hasDesktopPet().then((ok: boolean): void => {
        if (!ok) {
          hilog.info(DOMAIN, TAG, 'desktop 宠物已关闭，PetAbility 退出');
          this.context.terminateSelf().catch((_e: BusinessError): void => {});
          return;
        }
      }).catch((_e: Error): void => {});
    }, 2000);
  }

  private async setup(stage: window.WindowStage, host: window.Window): Promise<void> {
    const url: string = this.buildUrl();
    if (url.length === 0) {
      hilog.warn(DOMAIN, TAG, 'host url 未就绪，PetAbility 退出');
      this.context.terminateSelf().catch((_e: BusinessError): void => {});
      return;
    }
    try {
      this.hostWin = host;
      PetWindowHolder.host = host;
      const d: display.Display = display.getDefaultDisplaySync();
      const petSize: number = 620;
      const petX: number = Math.max(0, d.width - petSize - Math.round(d.width * 0.03));
      const petY: number = Math.max(0, d.height - petSize - Math.round(d.height * 0.12));

      // 宿主主窗只作「topmost 父窗 + 子窗跟随」用，不应被看见：
      // 用 forcible 限制把系统最小尺寸压到 40 步长，再缩成 40×40px 的小块（平板端
      // 低于 40vp 的 resize 会被 CheckAndModifyWindowRect 拒绝 1300002），
      // 由 syncHostUnderPet 钉在宠物本体包围盒中心 → 被宠物不透明像素完全覆盖。
      try {
        await host.setWindowLimits({ minWidth: 40, minHeight: 40 }, true);
      } catch (e) {
        const err = e as BusinessError;
        hilog.warn(DOMAIN, TAG, 'setWindowLimits failed: %{public}d', err.code);
      }
      // 平板端 minimizeOnStart 创建的宿主窗处于 HIDDEN/MINIMIZE 时，窗口服务会拒绝
      // resize（CheckAndModifyWindowRect failed 1300002）；这里先跳过，revealPet 里
      // restore 后再缩到 40×40，宿主在此之前保持最小化/不可见。
      try {
        await host.resize(40, 40);
      } catch (e) {
        const err = e as BusinessError;
        hilog.warn(DOMAIN, TAG, 'host.resize before reveal skipped: %{public}d %{public}s', err.code, err.message);
      }
      // 宿主主窗尽量不可见：关阴影/容器底色（需 SET_WINDOW_TRANSPARENT，失败忽略）。
      try {
        await host.setWindowShadowEnabled(false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'host setWindowShadowEnabled skipped: %{public}d', err.code);
      }
      try {
        const hr: window.Rect = host.getWindowProperties().windowRect;
        if (hr.width > 0 && hr.height > 0) {
          PetWindowHolder.hostW = hr.width;
          PetWindowHolder.hostH = hr.height;
        }
      } catch (e) {
        // 读不到就按设计值 40×40 兜底
      }
      try {
        host.setWindowDecorVisible(false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'host setWindowDecorVisible skipped: %{public}d', err.code);
      }
      try {
        host.setWindowTitleButtonVisible(false, false, false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'host setWindowTitleButtonVisible skipped: %{public}d', err.code);
      }
      try {
        await host.setWindowTopmost(true);
      } catch (e) {
        const err = e as BusinessError;
        hilog.warn(DOMAIN, TAG, 'host setWindowTopmost failed: %{public}d %{public}s', err.code, err.message);
      }
      /*
       * 【Alt+Tab 修复，2026-11-23】桌宠窗口 Focusable=true + PetAbility 独立 mission
       * ⇒ 切换器里会出现一张没有画面的 PetAbility 卡片，切过去键盘事件还被桌宠 webview 吃掉。
       * 置顶与「不可获焦」必须成对：只置顶不关焦点就是报告里的故障态。
       */
      // host focus 保持到宠物首帧（见 revealPet/releaseHostFocus），避免 inactive 白底闪出。
      // 宿主主窗容器底色：active 透明、inactive 白（系统要求 FF）；显示前藏在宠物身下。
      try {
        host.setWindowContainerColor('#00000000', '#FFFFFFFF');
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'host setWindowContainerColor skipped: %{public}d', err.code);
      }
      const options: window.SubWindowOptions = { title: 'DshPet', decorEnabled: false, outlineEnabled: false };
      const sub: window.Window = await stage.createSubWindowWithOptions('DshPet', options);
      this.petSub = sub;
      PetWindowHolder.sub = sub;
      PetWindowHolder.onSubRectChanged = (): void => {
        this.applyBorderMask();
      };
      await sub.resize(petSize, petSize);
      await sub.moveWindowTo(petX, petY);
      /*
       * 让子窗相对宿主主窗固定位置：宿主移动时子窗由窗口系统同帧带着走，
       * 两者不会因为异步 moveWindowTo 互相滞后，宿主主窗永远藏在宠物躯干下面。
       * 宿主中心对齐宠物下半身（窗口坐标：x=size/2, y=bottomPad+h*0.62）。
       */
      try {
        // 先占位启用（offset 0,0），真实 offset 由 PetWeb 第一帧 setBounds 按宠物包围盒算出并下发
        await sub.setRelativePositionToParentWindowEnabled(true, window.WindowAnchor.TOP_START, 0, 0);
        PetWindowHolder.relMode = true;
        PetWindowHolder.relOffX = 0;
        PetWindowHolder.relOffY = 0;
        hilog.info(DOMAIN, TAG, 'rel mode enabled');
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'rel mode rejected: %{public}d', err.code);
      }
      AppStorage.setOrCreate<string>('dshPetUrl', url);
      await sub.setUIContent('pages/PetWeb');
      try {
        sub.setWindowBackgroundColor('#00000000');
      } catch (e) {
        hilog.info(DOMAIN, TAG, 'setWindowBackgroundColor skipped');
      }
      // 子窗去掉系统圆角与阴影，避免拖动时在宠物边缘露出半透明/白色遮罩。
      try {
        sub.setWindowShadowRadius(0);
      } catch (e) {
        hilog.info(DOMAIN, TAG, 'sub setWindowShadowRadius skipped');
      }
      try {
        await sub.setWindowCornerRadius(0);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'sub setWindowCornerRadius skipped: %{public}d', err.code);
      }
      /*
       * 桌宠只负责显示与指针交互，不接受键盘焦点（Alt+Tab 报告 §3：焦点落进来后
       * 按键被 ArkWeb 消费、切换器反而接不住）。点击/拖拽仍由 setWindowTouchable 负责。
       * 宿主主窗的 focusable 也先保持 true 到宠物首帧渲染后再释放：active 容器色是
       * 全透明，inactive 必须 FF 不透明；宿主在恢复显示的过渡期处于 active 才不闪白块。
       */
      try {
        await sub.setWindowFocusable(false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.warn(DOMAIN, TAG, 'sub setWindowFocusable(false) failed: %{public}d', err.code);
      }
      /*
       * 【2026-12-24 启动防白块】EntryAbility 以 StartOptions.windowCreateParams.minimizeOnStart
       * 同进程启动 PetAbility（不能改用 startupVisibility+processMode：会开新进程破坏
       * AppStorage 共享），因此宿主主窗在此阶段保持最小化、屏幕上不出现默认大窗/白块。
       * 先把 24×24 宿主摆到宠物初始中心，稍后由 revealPet 恢复并贴在宠物身下。
       */
      await host.moveWindowTo(petX + Math.round((petSize - 24) / 2), petY + Math.round((petSize - 24) / 2));
      /*
       * 宿主主窗由 minimizeOnStart 最小化创建，子窗透明先单独显示；父窗最小化时
       * ArkWeb 不会真正加载 probe.html（实测），所以这里只留极短窗口让非最小化
       * 形态有机会提前加载，随后 revealPet() 恢复宿主并亮子窗。
       * 恢复过渡期宿主保持 focusable=true：active 容器色全透明，不露白块；
       * PetWeb 首次 setBounds 落地后 onPetReady 回调 releaseHostFocus() 释放焦点，
       * 此时宿主已被宠物躯干完全覆盖，也不会在 Alt+Tab/Dock 留空白卡片。
       */
      PetWindowHolder.onPetReady = (): void => {
        if (!this.revealed) {
          void this.revealPet(stage);
        } else {
          void this.releaseHostFocus();
        }
      };
      /*
       * 子窗先单独 showWindow：宿主主窗仍保持最小化/不可见，子窗背景透明，
       * 这样 ArkWeb 才会真正加载 probe.html 并回传首帧 setBounds；若父窗最小化
       * 导致子窗无法渲染，则由下面的超时兜底先恢复宿主再亮窗。
       */
      await sub.showWindow().catch((_e: BusinessError): void => {});
      this.revealTimer = setTimeout((): void => {
        if (!this.revealed) {
          void this.revealPet(stage);
        }
      }, 300);
      hilog.info(DOMAIN, TAG, 'pet subwindow waiting ready: %{public}s', url.split('?')[0]);
    } catch (e) {
      const err = e as BusinessError;
      hilog.error(DOMAIN, TAG, 'setup failed: %{public}d %{public}s', err.code, err.message);
    }
  }

  /**
   * 边框掩码：窗口外圈 4px alpha=0、其余 255。实测可使 WM 不再绘制窗口矩形阴影
   * （setWindowShadowEnabled 仅主窗可用，子窗报 1300004），且不裁剪任何内容；
   * 窗口尺寸变化时重挂。
   */
  private applyBorderMask(): void {
    const sub: window.Window | undefined = this.petSub;
    if (sub === undefined) {
      return;
    }
    if (PetWindowHolder.subResizing) {
      // 窗口尺寸正在变：此刻挂任何尺寸的掩码都会裁掉新窗口，等 resize 落地后再挂
      return;
    }
    if (this.maskBusy) {
      // 上一张掩码还在下发：窗口可能又变了，落地后按最新尺寸重来
      this.maskPending = true;
      return;
    }
    try {
      if (PetWindowHolder.maskCleared) {
        // PetWeb 在 resize 前主动清了掩码：旧尺寸记录作废，按当前窗口尺寸重挂
        PetWindowHolder.maskCleared = false;
        this.maskedW = -1;
        this.maskedH = -1;
      }
      const rect = sub.getWindowProperties().windowRect;
      const w: number = rect.width;
      const h: number = rect.height;
      if (w <= 0 || h <= 0 || (w === this.maskedW && h === this.maskedH)) {
        return;
      }
      const border: number = 4;
      const mask: Uint8Array = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        const inY: boolean = y >= border && y < h - border;
        const rowBase: number = y * w;
        for (let x = 0; x < w; x++) {
          if (inY && x >= border && x < w - border) {
            mask[rowBase + x] = 255;
          }
        }
      }
      this.maskBusy = true;
      sub.setWindowMaskWithAlpha(mask, w, h).then((): void => {
        this.maskedW = w;
        this.maskedH = h;
      }).catch((e: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, 'border mask failed: %{public}d', e.code);
      }).finally((): void => {
        this.maskBusy = false;
        if (this.maskPending) {
          this.maskPending = false;
          this.applyBorderMask();
        }
      });
    } catch (e) {
      // 未就绪
    }
  }

  /** 宠物页面首帧摆位完成后亮窗：宿主先贴到宠物身下，再恢复/显示宿主与子窗。 */
  private async revealPet(stage: window.WindowStage): Promise<void> {
    if (this.revealed) {
      return;
    }
    this.revealed = true;
    if (this.revealTimer >= 0) {
      clearTimeout(this.revealTimer);
      this.revealTimer = -1;
    }
    const host: window.Window | undefined = this.hostWin;
    const sub: window.Window | undefined = this.petSub;
    if (host === undefined || sub === undefined) {
      return;
    }
    try {
      const d: display.Display = display.getDefaultDisplaySync();
      let cx: number = PetWindowHolder.hostCx;
      let cy: number = PetWindowHolder.hostCy;
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
        const petSize: number = 620;
        cx = d.width - petSize / 2 - Math.round(d.width * 0.03);
        cy = d.height - petSize / 2 - Math.round(d.height * 0.12);
      }
      let status: window.WindowStatusType | undefined = undefined;
      try {
        status = host.getWindowStatus();
      } catch (e) { /* 读不到按未最小化处理 */ }
      /*
       * restore() 在 PC/2in1 上对最小化主窗恢复、对前台主窗仅抬升；仍失败再 showWindow。
       * minimizeOnStart 创建的窗口上 getWindowStatus() 可能仍报告 FLOATING，不能只按
       * MINIMIZE 分支走，否则宿主会一直保持最小化导致子窗不渲染。
       */
      try {
        await host.setWindowFocusable(true);
        await host.restore();
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'host restore failed: %{public}d', err.code);
        try {
          await host.setWindowFocusable(true);
        } catch (_e) { /* ignore */ }
        await host.showWindow().catch((_e: BusinessError): void => {});
      }
      /* restore 可能恢复到最小化前默认尺寸；立刻压回 24×24 并把宿主中心贴到宠物身下。 */
      try {
        await host.setWindowLimits({ minWidth: 40, minHeight: 40 }, true);
      } catch (e) { /* ignore */ }
      await host.resize(40, 40).catch((_e: BusinessError): void => {});
      let hw: number = 40;
      let hh: number = 40;
      try {
        const hr: window.Rect = host.getWindowProperties().windowRect;
        if (hr.width > 0 && hr.height > 0) {
          hw = hr.width;
          hh = hr.height;
          PetWindowHolder.hostW = hw;
          PetWindowHolder.hostH = hh;
        }
      } catch (e) { /* ignore */ }
      await host.moveWindowTo(Math.round(cx - hw / 2), Math.round(cy - hh / 2)).catch((_e: BusinessError): void => {});
      await sub.showWindow().catch((_e: BusinessError): void => {});
      hilog.info(DOMAIN, TAG, 'pet revealed status=%{public}s', `${status}`);
      this.syncHostUnderPet();
      this.syncTimer = setInterval((): void => {
        this.syncHostUnderPet();
        this.applyBorderMask();
      }, 100);
      this.applyBorderMask();
      if (PetWindowHolder.petReady) {
        await this.releaseHostFocus();
      }
    } catch (e) {
      const err = e as BusinessError;
      hilog.error(DOMAIN, TAG, 'revealPet failed: %{public}d %{public}s', err.code, err.message);
    }
  }

  /** 宠物首帧落地后释放宿主焦点：之后宿主贴在宠物身下，Alt+Tab 不会再出现空白卡片。 */
  private async releaseHostFocus(): Promise<void> {
    const host: window.Window | undefined = this.hostWin;
    if (host === undefined) {
      return;
    }
    try {
      await host.setWindowFocusable(false);
      hilog.info(DOMAIN, TAG, 'host focus released after pet ready');
    } catch (e) {
      const err = e as BusinessError;
      hilog.info(DOMAIN, TAG, 'host setWindowFocusable(false) failed: %{public}d', err.code);
    }
  }

  private syncHostUnderPet(): void {
    const host: window.Window | undefined = this.hostWin;
    const sub: window.Window | undefined = this.petSub;
    if (host === undefined || sub === undefined) {
      return;
    }
    try {
      const sr = sub.getWindowProperties().windowRect;
      const hr = host.getWindowProperties().windowRect;
      if (hr.width > 0 && hr.height > 0) {
        // 宿主实际尺寸（系统最小尺寸可能大于 24）：供 PetWeb 逐帧跟随按同一尺寸算中心
        PetWindowHolder.hostW = hr.width;
        PetWindowHolder.hostH = hr.height;
      }
      let cx: number = sr.left + sr.width / 2;
      let cy: number = sr.top + sr.height / 2;
      if (PetWindowHolder.boxSize > 0 && PetWindowHolder.boxX >= 0) {
        // 宠物舞台中心（物理像素），按子窗实际位置换算成已渲染坐标：宿主整窗藏到宠物身体下面
        cx = PetWindowHolder.boxX + PetWindowHolder.boxSize / 2;
        cy = PetWindowHolder.boxY + PetWindowHolder.boxPad + PetWindowHolder.boxSize * 9 / 16 * 0.62;
        if (Number.isFinite(PetWindowHolder.subWinX)) {
          cx = sr.left + (cx - PetWindowHolder.subWinX);
        }
        if (Number.isFinite(PetWindowHolder.subWinY)) {
          cy = sr.top + (cy - PetWindowHolder.subWinY);
        }
      }
      const x: number = Math.round(cx - hr.width / 2);
      const y: number = Math.round(cy - hr.height / 2);
      if (PetWindowHolder.relMode) {
        // 相对定位模式：宿主由 PetWeb 逐帧驱动，子窗跟随宿主，无需兜底追赶
        return;
      }
      if (Math.abs(x - hr.left) > 2 || Math.abs(y - hr.top) > 2) {
        PetWindowHolder.resyncHost(cx, cy);
      }
    } catch (e) {
      // 窗口未就绪：忽略
    }
  }

  onWindowStageDestroy(): void {
    if (this.checkTimer >= 0) {
      clearInterval(this.checkTimer);
      this.checkTimer = -1;
    }
    if (this.syncTimer >= 0) {
      clearInterval(this.syncTimer);
      this.syncTimer = -1;
    }
    this.hostWin = undefined;
    this.petSub = undefined;
    PetWindowHolder.sub = undefined;
    PetWindowHolder.host = undefined;
    PetWindowHolder.onSubRectChanged = undefined;
    PetWindowHolder.maskCleared = false;
    if (this.revealTimer >= 0) { clearTimeout(this.revealTimer); this.revealTimer = -1; }
    this.revealed = false;
    PetWindowHolder.resetHostTracking();
    this.maskBusy = false;
    this.maskPending = false;
  }

  onForeground(): void {
  }

  onBackground(): void {
  }

  onDestroy(): void {
    try {
      AppStorage.setOrCreate<boolean>('dshPetAlive', false);
    } catch (e) {
    }
  }
}
