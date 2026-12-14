/**
 * 侧栏外壳（P0：AppFrame 的第一条轨道）。
 *
 * ## 为什么先抽它
 *
 * 三条轨道里侧栏**最小、最自足**：它需要的东西（当前页签、待决徽标、宽度、回调）
 * 用一个显式 props 面就能表达完，**不需要新机制**。所以它是"shell 模式"的第一个真实证明——
 * 在动 `AppShell`/`MainShell`（那三个要面对 `Index` 的约 100 个 `@State`）之前，
 * 先用它把 shell 的边界立起来。
 *
 * ## 它拥有什么（官方 Sidebar 的语义）
 *
 * 顺序即官方顺序：**Brand → New Session → 工作区树 → Panel 清单 → Settings（沉底）**。
 *
 * | 官方职责 | 这里如何表达 |
 * |---|---|
 * | Brand | 顶部品牌行（文案由宿主给：`brand`） |
 * | New Session | **一级入口**（回调 `onNewSession`；与 Ctrl+N 走同一条路）：展开面板时在品牌行下方，
 *   **rail 与底部标签栏里也各有图标入口**（E362：它们此前没有，收起侧栏就开不了新会话） |
 * | Workspace 浏览器 | `WorkspaceBrowser`（**P1-3**：树挂进侧栏；此前长在主区的「工作区」页签里） |
 * | Panel 清单 | **面板注册表驱动**（P1-4：`sidebarEntries(registry)`，视图不再遍历 `navTabs()`） |
 * | 待决徽标 | 只挂在工作区那一项上（`pendingBadge` 非空才显示） |
 * | 二级入口 | 本地调试（原「连接诊断 + POC」合并，E96） |
 * | Settings **固定在底部** | `sidebarPinnedEntries(registry)`（`order ≥ SIDEBAR_PINNED_ORDER`）——**规则在模型里**，视图不写"settings 要沉底"这种特例 |
 *
 * 【P1-4 的实质】入口的**存在与顺序**归注册表，**长什么样**（图标/文案）归
 * `sidebarPanelSymbol` / `sidebarPanelLabelRes`（按面板 id 取的编译期映射），
 * **哪一项高亮**归宿主（`selectedPanelId`，由"选中的主区面板"经桥反查）。
 * 视图因此不再依赖 `NavTab`——一级导航不再是"三个页签"。
 *
 * ## 三种呈现（信息架构不变，只变几何）
 *
 * `TrackPresentation.PANEL` = 三栏左侧完整面板；`RAIL` = 双栏收窄图标条；
 * `OVERLAY` = 单栏（**当前仍是底部标签栏**，手机抽屉待做——它出现时内容就是同一份入口清单）。
 *
 * 【为什么把"呈现"与"栏目"分开】四形态共享同一套信息架构，变的只有几何与呈现；
 * 若按设备写三套栏目，就回到"四套 UI"了。
 */

import {
  Fs,
  HarmonyColor,
  HarmonyIconSize,
  PanelDescriptor,
  PanelLocation,
  PanelRegistry,
  Radius,
  sidebarEntries,
  sidebarPanelLabelRes,
  sidebarPanelSymbol,
  sidebarPinnedEntries,
  Sp,
  Sz,
  TrackPresentation,
} from 'appstate';
import { activateOnKey } from '../KeyboardActivation';
import { WorkspaceBrowser } from '../WorkspaceBrowser';
import type { WorkspaceBrowserFacade } from '../WorkspaceBrowser';
import { DesktopSidebarSlotMount } from '../../desktop/DesktopSidebarSlotMount';

@Component
export struct SidebarShell {
  /** 品牌文案（宿主给；侧栏不该自己知道应用叫什么） */
  @Prop brand: string = '';
  /**
   * 宿主页地址：非空时在侧栏的语义位置挂原生插件槽位投影（`sidebar.*`）。
   * 空串 = 不挂载任何插件面（手机壳 / 未起 Host 时不额外创建 ArkWeb）。
   */
  @Prop nativePluginLaunchUrl: string = '';
  /**
   * 侧栏槽位预检命中（`snapshot().sidebarSlots`，已由宿主按白名单裁剪）。
   *
   * 【本壳为什么要它】此前这里只闸 `nativePluginLaunchUrl` 非空就挂槽位 ⇒ 15 个位置各起一块
   * 同源 ArkWeb，而其中多数槽位并没有第三方注册（`sidebar-slot-empty`），等于用空壳占位。
   * 现在与真实桌面 SidebarContent 同一判据：**只有命中清单里的槽位**才创建挂载件；
   * 清单为空（宿主没给 / 没起 Host / 无第三方注册）时本壳一个侧栏 ArkWeb 都不起。
   */
  @Prop sidebarSlots: string[] = [];
  /**
   * 当前高亮的**侧栏席位 id**（空串 = 什么都不高亮）。
   *
   * 【为什么是 id 而不是页签】P1-4：入口清单由 `PanelRegistry` 决定，视图只按 id 比高亮。
   * 判据由宿主给（`sidebarPanelOfMainPanel(选中的主区面板)`）——会话/诊断/连接没有侧栏席位，
   * 那时应当**没有**哪一项高亮，而不是随便高亮一项。
   */
  @Prop selectedPanelId: string = '';
  /** 待决徽标文案（空串 = 不显示） */
  @Prop pendingBadge: string = '';
  /** 呈现方式（由 `ui/ShellTracks` 按形态算出；这里只映射几何） */
  @Prop presentation: TrackPresentation = TrackPresentation.PANEL;
  /**
   * 本次渲染要不要给"收起 / 展开侧栏"的入口（P2-15）。
   *
   * 【为什么由宿主决定】单栏下侧栏是抽屉，"展开成完整面板"在那个档位不存在
   * （`sidebarPresentationOf` 的规则）⇒ 给了按钮就是假入口。宿主拿形态判断，视图只照做。
   */
  @Prop showExpandToggle: boolean = false;
  /**
   * 工作区→会话浏览器（P1：官方 `ui-workspace` 的座位就在 Sidebar 里）。
   *
   * 【为什么侧栏拿它而不是自己造】树本身（工作区分组、会话归属、待决、归档）归 `WorkspaceBrowser`；
   * 侧栏只决定"这条轨道里放不放它、放多宽"——窄版行由 `compact: true` 触发。
   */
  @Prop browser: WorkspaceBrowserFacade;

  /**
   * 面板注册表（由 `Index` `@Provide`）。
   *
   * 【为什么侧栏需要它】"哪些入口可用"是**面板的属性**，不是页面的 if 分支
   * （见 `model/PanelRegistry` 的说明）。侧栏据此过滤：不可用的面板不该占位置。
   */
  @Consume('panelRegistry') panelRegistry: PanelRegistry;

  /** 选中某个侧栏席位（宿主把它翻译成"切到哪个主区面板"，并做注册表校验） */
  onSelectPanel: (panelId: string) => void = () => {
  };
  /** 新建会话（官方侧栏在品牌行下方就有这个一级入口） */
  onNewSession: () => void = () => {
  };
  onOpenDiagnostics: () => void = () => {
  };
  /** 收起 / 展开侧栏（P2-15：唯一控制点；生效值由宿主按"形态 + 偏好"派生，P5-2） */
  onToggleExpanded: () => void = () => {
  };

  /**
   * 待决徽标挂在哪个席位上。
   *
   * 官方把"待决"归到当前会话/工作区这一侧，不单列入口 ⇒ 只有工作区席位带徽标。
   */
  private badgeFor(panelId: string): string {
    return panelId === 'sidebar.workspaces' ? this.pendingBadge : '';
  }

  /** 该槽位当前是否确有第三方注册（与 `DesktopWorkspace.sidebarSlotHit` 同一判据）。 */
  private slotHit(slotId: string): boolean {
    return this.sidebarSlots.some((row: string): boolean => row === slotId);
  }

  /**
   * 侧栏槽位的原生落点：按语义位置挂一个同源透明插件面。
   *
   * 只在**预检命中**（`sidebarSlots` 里有这一条）时挂：没有第三方注册的槽位连挂载件都不
   * 实例化，侧栏布局与现在逐字节一致；有注册时才按内容实测高度撑开，交互 / 主题 / Host
   * 语义仍留在原版插件里。`compact` 只影响呈现（rail / 单栏），不改变槽位身份。
   */
  @Builder
  nativeSlot(slotId: string) {
    if (this.nativePluginLaunchUrl.length > 0 && this.slotHit(slotId)) {
      DesktopSidebarSlotMount({
        launchUrl: this.nativePluginLaunchUrl,
        slotId: slotId,
        compact: this.presentation !== TrackPresentation.PANEL
      })
    }
  }

  /** 收窄图标条上的角标 */
  @Builder
  cornerBadge(text: string) {
    Text(text)
      .fontSize(Fs.CAPTION_XS)
      .fontColor(HarmonyColor.ON_BRAND_TEXT)
      .backgroundColor($r('sys.color.alert'))
      .borderRadius(Radius.S)
      .padding({ left: 5, right: 5 })
      .margin({ top: -Sp.XS, right: -Sp.S })   // 角标压在图标右上角：负偏移是几何微调，不是间距节奏
  }

  /** 二级入口（本地调试）：面板呈现下是一行文字，其它呈现下不显示（空间不够） */
  @Builder
  secondaryEntry() {
    Text($r('app.string.settings_local_debug'))
      .fontSize(Fs.CAPTION)
      .fontColor($r('sys.color.font_secondary'))
      .width('100%')
      .height(Sz.TOUCH_MIN - 8)
      .padding({ left: Sp.M })
      .textAlign(TextAlign.Start)
      .focusable(true)
      .onKeyEvent((event: KeyEvent): boolean => activateOnKey(event, (): void => { this.onOpenDiagnostics(); }))
      .onClick(() => {
        this.onOpenDiagnostics();
      })
  }

  /**
   * 三栏：完整面板。
   *
   * 顺序即官方 Sidebar 的顺序：**Brand → New Session → 工作区树 → Panel 清单 → Settings（沉底）**。
   * 入口清单与沉底规则都来自 `PanelRegistry`（`sidebarEntries` / `sidebarPinnedEntries`），
   * 视图不再自己判断"哪些入口该出现、谁该在底部"。
   */
  @Builder
  panelBody() {
    Column({ space: Sp.XS }) {
      /*
       * `sidebar` 根槽不在这里挂：它在原版被 ui-sidebar 自己占用（整条侧栏的正文），
       * 再投影一份等于把整个侧栏塞进侧栏，也会把本壳的原生信息架构盖掉。
       * 真正可注册的侧栏槽位见 `DESKTOP_SIDEBAR_SLOT_IDS` 那 15 个。
       */
      Row({ space: Sp.S }) {
        Text(this.brand)
          .fontSize(Fs.TITLE_M)
          .fontWeight(600)
          .lineHeight(24)
          .letterSpacing(0.72)
          .layoutWeight(1)
        // 「收起侧栏」：官方 AppFrame 的这个动作在本仓此前**做不到**（侧栏呈现完全由形态决定）。
        // 单栏不给（那个档位是抽屉，没有"展开的侧栏"这个状态）。
        if (this.showExpandToggle) {
          Image($r('app.media.dsh_browser_chevron_left_outline')).width(16).height(16)
            .width(HarmonyIconSize.NAV).height(HarmonyIconSize.NAV)

            .accessibilityText($r('app.string.a11y_sidebar_collapse'))
            .onClick(() => {
              this.onToggleExpanded();
            })
        }
      }
      .width('100%')
      .padding({ left: Sp.M, right: Sp.M, top: Sp.M, bottom: Sp.S })

      // 品牌区扩展槽：放在品牌行下方整宽一条，未注册时收成 1vp，不挤压品牌行几何。
      this.nativeSlot('sidebar.brand.mark')
      this.nativeSlot('sidebar.brand.name')
      this.nativeSlot('sidebar.toggle.badge')

      // New Session：官方侧栏的一级入口（放在品牌行下面，不藏在某个工作区里）
      Row({ space: Sp.S }) {
        Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16)
          .width(HarmonyIconSize.NAV).height(HarmonyIconSize.NAV)

        Text($r('app.string.action_new_session'))
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.brand'))
          .layoutWeight(1)
      }
      .width('100%')
      .height(Sz.TOUCH_MIN)
      .padding({ left: Sp.M, right: Sp.M })
      .borderRadius(Radius.S)
      .onClick(() => {
        this.onNewSession();
      })

      // 「新建会话」行尾的原版动作槽与工作区级槽位。
      this.nativeSlot('sidebar.session.action')
      this.nativeSlot('sidebar.workspaces')
      this.nativeSlot('sidebar.workspaces.directoryFlow')
      /*
       * `sidebar.workspaces.session.row.action` 是**逐会话行**的槽位（scope=session，
       * ui-workspace 每行注册一条）：本壳没有"会话行"这个座位（行在 WorkspaceBrowser 里），
       * 挂一条就等于把某一行/某些行的行尾动作画到工作区树外面 ⇒ 命中也不挂，
       * 由承载会话行的视图在该行原位挂（与真实桌面 SidebarContent 同一处理）。
       */

      /*
       * P1：工作区→会话树摆在**品牌行下面、面板入口上面**（官方 Sidebar 的顺序）。
       * P0 时它长在主区的「工作区」页签里，现由侧栏承载（三栏档位），
       * 主区那份改成一句说明（见 `TabContentView`）。
       */
      Column() {
        WorkspaceBrowser({
          f: this.browser,
          compact: true,
          nativePluginLaunchUrl: this.nativePluginLaunchUrl,
          sidebarSlots: this.sidebarSlots
        })
      }
      .width('100%')
      .layoutWeight(1)

      /*
       * 这五个 id 是原版核心的**工厂槽**（`SlotFactoryMap` 里 `ctx.slots.registerFactory` 声明的
       * 定义），不是 `SlotMap` 的可注册槽位：`ctx.slots.entriesOfSlot(name)` 对它们永远为空。
       * 真实消费点各有归属，**本壳与 AppShell 都不挂**，重复挂只会多出一份脱离行/页签的空投影：
       *
       *   · `sidebar.files.navigator` / `.navigator.toggle` / `.tree` —— 由**右侧坞（right-dock）内
       *     的原版组件**自己消费：`FilesBody.tsx:72` 与 `PreviewFrame.tsx:29/34` 在"文件"页签里
       *     `renderFactorySlot('sidebar.files.navigator' | 'sidebar.files.navigator.toggle')`，
       *     `FileNavigator.tsx:414/421` 再在其内部渲染 `sidebar.files.tree`。文件树就是右坞页签
       *     的原版渲染点，因此随右坞一起露出，本壳不重画。
       *   · `sidebar.panel.icon` / `sidebar.panel.trailing` —— 已由桌面 `DesktopWorkspace` 的
       *     **逐面板行**实际投影：`SidebarPanelSlotRows` 每行按 `panel.panelId` 过
       *     `sidebarPanelSlotHit(...)`，命中才挂 `DesktopSidebarSlotMount`（20vp 一格），
       *     对应 `SidebarRoot.tsx:87/94` 里每个面板行一份 `renderFactorySlot`。
       *     这两个 id 留在宿主白名单里只为"按行锁锚点"，不带真实面板 id 时
       *     `DesktopSidebarSlotMount` 永不 ready（0 高度）；整列或整壳挂一次会串到错行。
       */

      ForEach(sidebarEntries(this.panelRegistry), (d: PanelDescriptor) => {
        this.panelEntry(d)
      }, (d: PanelDescriptor) => d.id)

      // 面板清单的尾部扩展（`sidebar.panellist.trailing`）。
      this.nativeSlot('sidebar.panellist.trailing')

      Blank()

      // 沉底项（设置）：官方固定在底部，不随面板清单浮动
      ForEach(sidebarPinnedEntries(this.panelRegistry), (d: PanelDescriptor) => {
        this.panelEntry(d)
      }, (d: PanelDescriptor) => d.id)

      // 设置入口区的原版扩展槽（`sidebar.settings`）：沉底，与设置同组。
      this.nativeSlot('sidebar.settings')

      // 二级入口放在最底部：它是排障用的，不该和产品入口抢位置
      this.secondaryEntry()
    }
    .width('100%')
    .height('100%')
    .padding({ left: Sp.S, right: Sp.S, bottom: Sp.S })
  }

  /** 面板呈现里的一行入口（图标 + 文案 + 可选徽标 + 选中态） */
  @Builder
  panelEntry(d: PanelDescriptor) {
    Row({ space: Sp.M }) {
      Image(sidebarPanelSymbol(d.id)).width(16).height(16)
        .width(HarmonyIconSize.NAV).height(HarmonyIconSize.NAV)

      Text(sidebarPanelLabelRes(d.id))
        .fontSize(Fs.SECONDARY)
        .fontColor(this.selectedPanelId === d.id ? $r('sys.color.brand') : $r('sys.color.font_primary'))
        .layoutWeight(1)
      if (this.badgeFor(d.id).length > 0) {
        Text(this.badgeFor(d.id))
          .fontSize(Fs.CAPTION)
          .fontColor(HarmonyColor.ON_BRAND_TEXT)
          .backgroundColor($r('sys.color.alert'))
          .borderRadius(Radius.S)
          .padding({ left: Sp.S, right: Sp.S })
      }
    }
    .width('100%')
    .height(Sz.TOUCH_MIN)
    .padding({ left: Sp.M, right: Sp.M })
    .borderRadius(Radius.S)
    .backgroundColor(this.selectedPanelId === d.id
      ? $r('sys.color.background_secondary')
      : Color.Transparent)
    .onClick(() => {
      this.onSelectPanel(d.id);
    })
  }

  /** 双栏：收窄图标条 */
  @Builder
  railBody() {
    Column({ space: Sp.S }) {
      // 收起之后**必须能回来**：否则"收起"是一道单向门（用户只能重启应用）。
      // 与品牌行那个按钮是同一个动作的两面。
      // 【图标用 chevron 而不是某个"side bar"符号】本仓有实测教训：符号名不存在时
      // 不报错、只是画不出来（E-symbol）。chevron_left / chevron_right 是本仓已在用的
      // 一对（页头返回键与文件树都用它），"左=收起、右=展开"也自洽。
      if (this.showExpandToggle) {
        Column() {
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(16).height(16)
            .width(HarmonyIconSize.NAV_RAIL).height(HarmonyIconSize.NAV_RAIL)

            .accessibilityLevel('no')
        }
        .width(Sz.NAV_RAIL)
        .height(Sz.TOUCH_MIN)
        .justifyContent(FlexAlign.Center)
        .borderRadius(Radius.S)
        .accessibilityText($r('app.string.a11y_sidebar_expand'))
        .onClick(() => {
          this.onToggleExpanded();
        })
      }

      /*
       * 「新建会话」在 rail 里此前**没有入口**（E362）：它只画在 `panelBody`（品牌行下方），
       * 而 rail 正是"侧栏收起"时的呈现 ⇒ 收起侧栏之后就开不了新会话了，
       * 只能靠 Ctrl+N（还要设备有键盘）。官方侧栏无论宽窄都把 New Session 作为一级入口。
       *
       * 【为什么放在展开按钮下面】两者都是"轨道级"动作（不属于任何面板席位），
       * 排在一起读起来是一组；顺序上"展开侧栏"是恢复轨道形状，"新建会话"是常用动作。
       */
      Column() {
        Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16)
          .width(HarmonyIconSize.NAV_RAIL).height(HarmonyIconSize.NAV_RAIL)

          .accessibilityLevel('no')
      }
      .width(Sz.NAV_RAIL)
      .height(Sz.TOUCH_MIN)
      .justifyContent(FlexAlign.Center)
      .borderRadius(Radius.S)
      .accessibilityText($r('app.string.action_new_session'))
      .onClick(() => {
        this.onNewSession();
      })

      ForEach(this.panelRegistry.descriptors(PanelLocation.SIDEBAR), (d: PanelDescriptor) => {
        Column() {
          Stack({ alignContent: Alignment.TopEnd }) {
            Image(sidebarPanelSymbol(d.id)).width(16).height(16)
              .width(HarmonyIconSize.NAV_RAIL).height(HarmonyIconSize.NAV_RAIL)

              .accessibilityLevel('no')
            if (this.badgeFor(d.id).length > 0) {
              this.cornerBadge(this.badgeFor(d.id))
            }
          }
        }
        .width(Sz.NAV_RAIL)
        .height(Sz.TOUCH_MIN)
        .justifyContent(FlexAlign.Center)
        .borderRadius(Radius.S)
        .accessibilityText($r('app.string.a11y_sidebar_tab', d.label))
        .onClick(() => {
          this.onSelectPanel(d.id);
        })
      }, (d: PanelDescriptor) => d.id)
    }
    .width(Sz.NAV_RAIL)
    .height('100%')
    .padding({ top: Sp.M })
    .alignItems(HorizontalAlign.Center)
  }

  /**
   * 单栏：底部标签栏。
   *
   * 【这是过渡呈现，不是终点】官方在手机上把 Sidebar 收成**抽屉**。当前仍用底部标签栏是为了
   * "只搬代码不改观感"；改成抽屉属 P1（届时这里换成抽屉内容，主区不变）。
   */
  @Builder
  tabsBody() {
    Row() {
      // 单栏底部标签：**先把「新建会话」排在第一项**（E362：它此前只在 panelBody 里有入口，
       // 而单栏走的是这一份 ⇒ 手机用户只能靠空态里那个按钮开新会话）。
      // 官方在手机上把这个动作放在导航面的首项，与"侧栏一级入口"是同一个语义。
      Column({ space: 2 }) {
        Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16)
          .width(HarmonyIconSize.NAV_RAIL).height(HarmonyIconSize.NAV_RAIL)

          .accessibilityLevel('no')
        Text($r('app.string.action_new_session'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
      }
      .layoutWeight(1)
      .height('100%')
      .justifyContent(FlexAlign.Center)
      .accessibilityText($r('app.string.action_new_session'))
      .onClick(() => {
        this.onNewSession();
      })

      ForEach(this.panelRegistry.descriptors(PanelLocation.SIDEBAR), (d: PanelDescriptor) => {
        Column({ space: 2 }) {
          Stack({ alignContent: Alignment.TopEnd }) {
            Image(sidebarPanelSymbol(d.id)).width(16).height(16)
              .width(HarmonyIconSize.NAV_RAIL).height(HarmonyIconSize.NAV_RAIL)

              .accessibilityLevel('no')
            if (this.badgeFor(d.id).length > 0) {
              this.cornerBadge(this.badgeFor(d.id))
            }
          }
          Text(sidebarPanelLabelRes(d.id))
            .fontSize(Fs.CAPTION)
            .fontColor(this.selectedPanelId === d.id ? $r('sys.color.brand') : $r('sys.color.font_secondary'))
        }
        .layoutWeight(1)
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .accessibilityText($r('app.string.a11y_sidebar_tab', d.label))
        .onClick(() => {
          this.onSelectPanel(d.id);
        })
      }, (d: PanelDescriptor) => d.id)
    }
    .width('100%')
    .height(Sz.NAV_RAIL)
  }

  build() {
    if (this.presentation === TrackPresentation.RAIL) {
      this.railBody()
    } else if (this.presentation === TrackPresentation.OVERLAY) {
      this.tabsBody()
    } else {
      this.panelBody()
    }
  }
}
