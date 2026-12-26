/**
 * 账号菜单 → 关于DSHM。默认展示版本信息，可切换至开源组件声明。
 *
 * ── 它显示什么（上架规范口径）──────────────────────────────────────────────
 *   入口一「版本信息」：应用版本 / 包名 / 构建模式 / dsh 核心版本、上游归属、技术支持；
 *   入口二「开源组件声明」：**库名称 - 许可证版本** 的逐条清单（随包运行时与工具、
 *      随包原生共享库、ohpm 依赖、核心树 npm 依赖）与许可证分布，以及 GPL/LGPL/MPL
 *      系列组件的源码获取地址、上游与本地版权。
 *
 * ── 数据从哪来（**不许手抄**）─────────────────────────────────────────────
 * `rawfile/licenses/OSS-NOTICES.json`，由 `tools/gen-oss-notices.mjs` 从
 * **实际随包内容**生成（核心树 npm 包根 + ohpm + 逐条验存在的随包件 +
 * 源码侧与**已出包件**两处原生库的并集），并对"没登记许可证的随包库"直接判失败。
 * 所以这份清单不会漂移成"及其依赖"这种模糊描述。
 *
 * npm 662 条里 340 条是 `@deepseek-ai/*` ⇒ 真正的第三方库被淹没。上游核心组件
 * 单独成组、默认收起（可展开、可逐条核对），其余第三方仍平铺。
 * 合规口径不变：**所有**第三方库仍完整列出，只是默认收起一组。
 *
 * 由系统 Sheet 承载，标题固定，版本信息和完整声明独立滚动。
 * 底色两种（`solidSurface`）：默认**透明**，露出 sheet 的沉浸光感材质；置真时面板自带实底
 * （`HarmonyAppColor.surface`，随应用外观），用于 sheet 上挂不上材质的场合兜底可读。
 * 【面板文字跟材质同一外观，不给材质赋色】材质层自身的深浅按**当前显示外观**取（config.colorMode）；
 * `materialColor` 会把材质滤镜/折射/高光盖掉（2026-12-21 真机：90% 白赋色下几乎看不出光感）。
 * 解法是调用方按 `systemAppearance()` 给 `themeDark`，与材质同一侧，不再用赋色硬掰应用外观。
 * sheet 外框（材质 / 系统拖拽条）建在另一个主题作用域里，应用侧的 WithTheme 管不到它，所以底部
 * 半模态形态下把系统拖拽条关掉，由 `dragHandle` 在面板顶部自画一条随面板外观取色的指示条。
 * @module AboutPanel
 */
import { curves } from '@kit.ArkUI';
import { Fs, HarmonyAppColor, HarmonySpacing, Radius, Sp } from 'appstate';
import { HdsTabs } from '@kit.UIDesignKit';
import { immersiveMaterialSupported, tintedMaterial } from 'platform';
import { bundleManager, common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-ABOUT';
/** 拖拽指示条宽度（vp）：对齐系统底部半模态把手的视觉量级；高 Sp.XS，圆角取满即成药丸。 */
const DRAG_HANDLE_WIDTH: number = 36;

/** 组件行（npm / ohpm / 原生库共用）。 */
interface SupportLink {
  label: string;
  url: string;
}

interface OssRow {
  name: string;
  version: string;
  license: string;
}

@Component
export struct AboutPanel {
  /** 当前运行的 dsh 核心版本（父组件从 cores 目录读到）。 */
  @Prop coreVersion: string = '';
  @State private showLicenses: boolean = false;
  /** 应用当前是否深色外观（父组件按 `themeMode` 传入）——决定文字、分组底与自带实底的深浅。 */
  @Prop themeDark: boolean = false;
  /** 是否在面板顶部画拖拽指示条：仅底部半模态形态（手机）为真，居中弹窗形态不画。 */
  @Prop dragHandle: boolean = false;
  /**
   * 是否由面板自带实底。默认透明、露出 sheet 的材质（挂材质的一方按应用外观赋色，见文件头）；
   * sheet 上挂不上材质时（API<26 等）置真，用实底兜底可读。
   */
  @Prop solidSurface: boolean = false;
  /** 关闭回调（父组件把 `aboutOpen` 置假）。 */
  onClose: () => void = (): void => {
  };

  /** 上游核心组件（`@deepseek-ai/*`）是否展开 —— 默认收起，避免 340 行把页面压满。 */
  @State private upstreamExpanded: boolean = false;

  private mainScroller: Scroller = new Scroller();
  private licenseScroller: Scroller = new Scroller();
  /* 版本三项由本组件自读（`bundleManager.getBundleInfoForSelfSync`）——
     与 `platform/readAppVersionText()` 同一个来源，读不到就显示 `—`。 */
  @State private appVersion: string = '';
  @State private bundleName: string = '';
  @State private buildMode: string = '';
  @State private loadError: string = '';
  @State private generatedAt: string = '';
  @State private upstreamLine: string = '';
  @State private summaryRows: string[] = [];
  @State private runtimeRows: string[] = [];
  @State private nativeRows: string[] = [];
  @State private ohpmRows: string[] = [];
  @State private npmRows: string[] = [];
  /** `@deepseek-ai/*`（随 dsh 核心分发的上游组件）单独成组，默认收起。 */
  @State private upstreamRows: string[] = [];
  @State private copyleftRows: string[] = [];
  @State private designRefRows: string[] = [];
  @State private selfLibsLine: string = '';
  @State private links: SupportLink[] = [];
  onLink: (url: string) => void = (_url: string): void => {};

  /*
   * ── 深浅两套文字/底色（2026-12-08 引入；2026-12-09 上移机制化）────────────
   * 实底卡配色：浅色沿用 2026-11-11 的固定浅色卡配色，深色按鸿蒙深色面板惯例
   * （主文字 #F1F1F1、次文字 #9C9C9C、分组底 8% 白）。
   * 真源在 HarmonyTheme 的 `HarmonyAppColor`（随**应用外观** themeDark 取色，
   * 而非系统 colorMode）——本文件只做角色命名，不再自建色板。
   */
  /** 主文字色（标题、取值、清单正文）。 */
  private txtPrimary(): string {
    return HarmonyAppColor.textPrimary(this.themeDark);
  }

  /** 次文字色（标签、说明、脚注）。 */
  private txtSecondary(): string {
    return HarmonyAppColor.textSecondary(this.themeDark);
  }

  /** 弱文字色（生成时间等末位脚注）。 */
  private txtFaint(): string {
    return HarmonyAppColor.textFaint(this.themeDark);
  }

  /** 分组卡底色（版本信息归组 / 关闭钮底衬，类系统设置列表分组）。 */
  private groupBg(): string {
    return HarmonyAppColor.groupSurface(this.themeDark);
  }

  /** 分隔线颜色。 */
  private dividerColor(): string {
    return HarmonyAppColor.divider(this.themeDark);
  }

  /** 弱化图标色（行尾箭头）。 */
  private txtTertiary(): string {
    return this.themeDark ? '#6F7684' : '#98A2B3';
  }

  /** 卡片底与描边：对齐主题/界面风格浮窗的圆角列表卡片语言。 */
  private cardBg(): string {
    return this.themeDark ? '#14151A' : '#FFFFFF';
  }

  private cardBorder(): string {
    return this.themeDark ? '#262832' : '#E7EAF0';
  }

  private cardShadow(): string {
    return this.themeDark ? '#26000000' : '#0A0F172A';
  }

  /** 强调蓝与浅底，用于入口图标底座。 */
  private accent(): string {
    return this.themeDark ? '#7AA7FF' : '#2A5CE6';
  }

  private accentSoft(): string {
    return this.themeDark ? '#182130' : '#EDF2FA';
  }

  aboutToAppear(): void {
    this.loadNotices();
  }

  /**
   * 读并解析声明文件。**读不到就如实显示错误**，绝不退回"看起来正常"的空清单 ——
   * 合规页面出现空白清单比报错更危险（会被当成"本应用未使用第三方库"）。
   */
  private loadNotices(): void {
    try {
      /* 版本信息：与 `platform/readAppVersionText()` 同源（bundleManager），读不到就留空显示 `—`。 */
      try {
        const info: bundleManager.BundleInfo = bundleManager.getBundleInfoForSelfSync(
          bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION);
        this.appVersion = `${info.versionName} (${info.versionCode})`;
        this.bundleName = info.name;
        this.buildMode = info.appInfo.debug ? 'debug（调试）' : 'release（发布）';
      } catch (infoErr) {
        const ie = infoErr as BusinessError;
        hilog.warn(DOMAIN, TAG, '读包信息失败：code=%{public}d msg=%{public}s', ie.code, ie.message);
      }
      const ctx = getContext(this) as common.UIAbilityContext;
      const bytes: Uint8Array = ctx.resourceManager.getRawFileContentSync('licenses/OSS-NOTICES.json');
      const text: string = util.TextDecoder.create('utf-8').decodeToString(bytes);
      const root = JSON.parse(text) as Record<string, Object>;

      const gen = root['generatedAt'] as string;
      this.generatedAt = gen !== null && gen !== undefined ? gen : '';

      const up = root['upstream'] as Record<string, Object>;
      if (up !== null && up !== undefined) {
        const upName = up['name'] as string;
        const upLic = up['license'] as string;
        const upCopy = up['copyright'] as string;
        const upSrc = up['source'] as string;
        this.upstreamLine = `${upName}（${upLic}，${upCopy}）\n上游源码：${upSrc}`;
      }

      const selfLibs = root['selfLibs'] as Object[];
      if (selfLibs !== null && selfLibs !== undefined && selfLibs.length > 0) {
        const names: string[] = [];
        for (let i = 0; i < selfLibs.length; i++) {
          names.push(selfLibs[i] as string);
        }
        this.selfLibsLine = `DSHM自有原生件（不计入第三方）：${names.join('、')}`;
      }

      const summary = root['summary'] as Object[];
      if (summary !== null && summary !== undefined) {
        const rows: string[] = [];
        for (let i = 0; i < summary.length; i++) {
          const s = summary[i] as Record<string, Object>;
          const lic = s['license'] as string;
          const cnt = s['count'] as number;
          rows.push(`${lic}：${cnt} 个`);
        }
        this.summaryRows = rows;
      }

      this.runtimeRows = this.rowsOf(root['runtimes'], true);
      this.nativeRows = this.rowsOf(root['nativeLibs'], false);
      this.ohpmRows = this.rowsOf(root['ohpm'], true);
      this.splitNpm(root['npm']);

      const refs = root['designReferences'] as Object[];
      if (refs !== null && refs !== undefined && refs.length > 0) {
        const rows: string[] = [];
        for (let i = 0; i < refs.length; i++) {
          const r = refs[i] as Record<string, Object>;
          const name = r['name'] as string;
          const ver = r['version'] as string;
          const lic = r['license'] as string;
          const copy = r['copyright'] as string;
          const src = r['source'] as string;
          const note = r['note'] as string;
          const shownName = name !== null && name !== undefined ? name : '（未知）';
          const shownVer = ver !== null && ver !== undefined && ver.length > 0 ? ` ${ver}` : '';
          const shownCopy = copy !== null && copy !== undefined && copy.length > 0 ? `（${copy}）` : '';
          const shownSrc = src !== null && src !== undefined && src.length > 0 ? `\n    来源：${src}` : '';
          const shownNote = note !== null && note !== undefined && note.length > 0 ? `\n    说明：${note}` : '';
          rows.push(`${shownName}${shownVer} - ${lic}${shownCopy}${shownSrc}${shownNote}`);
        }
        this.designRefRows = rows;
      }

      const copyleft = root['copyleft'] as Object[];
      if (copyleft !== null && copyleft !== undefined) {
        const rows: string[] = [];
        const seen: string[] = [];
        for (let i = 0; i < copyleft.length; i++) {
          const c = copyleft[i] as Record<string, Object>;
          const name = c['name'] as string;
          const lic = c['license'] as string;
          const src = c['source'] as string;
          const note = c['note'] as string;
          if (src === null || src === undefined || src.length === 0) {
            continue; // 没有源码地址的不放进"源码获取"一节（它们仍在组件清单里）
          }
          const key = `${name}|${src}`;
          if (seen.includes(key)) {
            continue;
          }
          seen.push(key);
          rows.push(`${name} —— ${lic}\n    源码：${src}${note !== null && note !== undefined && note.length > 0 ? `（${note}）` : ''}`);
        }
        this.copyleftRows = rows;
      }

      const support = root['support'] as Record<string, Object>;
      if (support !== null && support !== undefined) {
        const fb = support['feedback'] as string;
        const docs = support['docs'] as string;
        const pv = support['privacy'] as string;
        const rows: SupportLink[] = [];
        if (fb !== null && fb !== undefined && fb.length > 0) {
          rows.push({ label: '问题反馈', url: fb });
        }
        if (docs !== null && docs !== undefined && docs.length > 0) {
          rows.push({ label: '官方文档', url: docs });
        }
        if (pv !== null && pv !== undefined && pv.length > 0) {
          rows.push({ label: '隐私政策', url: pv });
        }
        this.links = rows;
      }

      hilog.info(DOMAIN, TAG, '开源声明已载入：npm %{public}d / 原生库 %{public}d / 运行时 %{public}d',
        this.npmRows.length, this.nativeRows.length, this.runtimeRows.length);
    } catch (err) {
      const e = err as BusinessError;
      this.loadError = `开源声明读取失败：${e.message}`;
      hilog.error(DOMAIN, TAG, '开源声明读取失败：code=%{public}d msg=%{public}s', e.code, e.message);
    }
  }

  /** 把 JSON 数组转成 "名称 版本 - 许可证" 行（`withVersion=false` 时名称取 `project`）。 */
  private rowsOf(raw: Object, withVersion: boolean): string[] {
    const rows: string[] = [];
    const arr = raw as Object[];
    if (arr === null || arr === undefined) {
      return rows;
    }
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i] as Record<string, Object>;
      const name = (withVersion ? item['name'] : item['project']) as string;
      const ver = withVersion ? (item['version'] as string) : (item['file'] as string);
      const lic = item['license'] as string;
      const shownName = name !== null && name !== undefined ? name : '（未知）';
      const shownVer = ver !== null && ver !== undefined && ver.length > 0 ? ` ${ver}` : '';
      rows.push(`${shownName}${shownVer} - ${lic}`);
    }
    return rows;
  }

  /**
   * 把 npm 清单拆成「上游核心组件」与「其余第三方」两组。
   *
   * 【为什么要拆（2026-11-11 用户要求"DSH 相关组件精简一点，太多了"）】随包 npm 662 条，
   * 其中 `@deepseek-ai/*` 占 340 条 —— 全部随 dsh 核心分发、许可证高度同质，平铺会把
   * 其余 322 条第三方库淹掉。分组后默认收起，**信息一条不删**，点开仍可逐条核对。
   */
  private splitNpm(raw: Object): void {
    const upstream: string[] = [];
    const rest: string[] = [];
    const arr = raw as Object[];
    if (arr !== null && arr !== undefined) {
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i] as Record<string, Object>;
        const name = item['name'] as string;
        const ver = item['version'] as string;
        const lic = item['license'] as string;
        const shownName = name !== null && name !== undefined ? name : '（未知）';
        const shownVer = ver !== null && ver !== undefined && ver.length > 0 ? ` ${ver}` : '';
        const row = `${shownName}${shownVer} - ${lic}`;
        if (shownName.startsWith('@deepseek-ai/')) {
          upstream.push(row);
        } else {
          rest.push(row);
        }
      }
    }
    this.upstreamRows = upstream;
    this.npmRows = rest;
  }

@Builder
  private NumberedList(rows: string[]) {
    Column({ space: 3 }) {
      ForEach(rows, (row: string, index: number) => {
        Text(`${index + 1}. ${row}`)
          .fontSize(11)  // token-exempt: 关于页清单密度，无对应 token
          .lineHeight(17)
          .fontColor(this.txtPrimary())
          .width('100%')
          .textAlign(TextAlign.Start)
      }, (row: string, index: number) => `${index}-${row}`)
    }
    .width('100%')
  }

  @Builder
  private PlainList(rows: string[]) {
    Column({ space: 4 }) {
      ForEach(rows, (row: string, index: number) => {
        Text(row)
          .fontSize(11)  // token-exempt: 关于页清单密度，无对应 token
          .lineHeight(17)
          .fontColor(this.txtPrimary())
          .width('100%')
          .textAlign(TextAlign.Start)
      }, (row: string, index: number) => `${index}-${row}`)
    }
    .width('100%')
  }

  @Builder
  private SheetCloseTabBar() {
    Column() {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.xmark'))
          .fontSize(16)
          .fontWeight(FontWeight.Bold)
          .fontColor([this.txtPrimary()])
      }
      .width(40)
      .height(40)
      .backgroundColor(immersiveMaterialSupported() ? Color.Transparent : this.groupBg())
      .systemMaterial(tintedMaterial('thick', true, this.themeDark ? '#33FFFFFF' : '#66FFFFFF', true,
        this.themeDark ? '#808080' : '#FFFFFF'))
      .border({ width: immersiveMaterialSupported() ? 0 : 0.5, color: this.dividerColor() })
      .accessibilityText('关闭')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick((): void => { this.onClose(); })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  private SheetBackTabBar() {
    Column() {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.chevron_left'))
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor([this.txtPrimary()])
      }
      .width(40)
      .height(40)
      .backgroundColor(immersiveMaterialSupported() ? Color.Transparent : this.groupBg())
      .systemMaterial(tintedMaterial('thick', true, this.themeDark ? '#33FFFFFF' : '#66FFFFFF', true,
        this.themeDark ? '#808080' : '#FFFFFF'))
      .border({ width: immersiveMaterialSupported() ? 0 : 0.5, color: this.dividerColor() })
      .accessibilityText('返回关于DSHM')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick((): void => { this.switchPage(false); })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  private Header() {
    Row() {
      // 返回钮始终挂载：进入/退出子页时随槽位宽度、透明度与弹性缩放展开/收起，标题同步平滑让位
      Stack({ alignContent: Alignment.Center }) {
        HdsTabs() {
          TabContent() {
          }
          .tabBar(this.SheetBackTabBar())
        }
        .width(84)
        .height(88)
        .position({ x: -16, y: -18 })
        .vertical(false)
        .scrollable(false)
        .barPosition(BarPosition.End)
        .barHeight(88)
        .barBackgroundColor(Color.Transparent)
        .barBackgroundBlurStyle(BlurStyle.NONE)
        .hitTestBehavior(HitTestMode.Transparent)
      }
      .width(this.showLicenses ? 52 : 0)
      .height(52)
      .margin({ right: this.showLicenses ? 10 : 0 })
      .opacity(this.showLicenses ? 1 : 0)
      .scale({
        x: this.showLicenses ? 1 : 0.55,
        y: this.showLicenses ? 1 : 0.55
      })
      .translate({ x: this.showLicenses ? 0 : -14 })
      .hitTestBehavior(this.showLicenses ? HitTestMode.Default : HitTestMode.None)
      .animation({ duration: 360, curve: curves.springMotion(0.34, 0.86) })

      Column({ space: 3 }) {
        Text(this.showLicenses ? '开源组件声明' : '关于DSHM')
          .fontSize(22)
          .fontWeight(600)
          .letterSpacing(0.2)
          .fontColor(this.txtPrimary())
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.showLicenses ? '随包第三方组件与许可证信息' : '版本、核心与开源信息')
          .fontSize(12)
          .lineHeight(17)
          .fontColor(this.txtSecondary())
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      .margin({ right: 10 })
      if (this.dragHandle) {
        // 承载层向外扩出阴影空间，避免原生材质阴影被 HdsTabs 自身边界裁切
        Stack({ alignContent: Alignment.Center }) {
          HdsTabs() {
            TabContent() {
            }
            .tabBar(this.SheetCloseTabBar())
          }
          .width(84)
          .height(88)
          .position({ x: -16, y: -18 })
          .vertical(false)
          .scrollable(false)
          .barPosition(BarPosition.End)
          .barHeight(88)
          .barBackgroundColor(Color.Transparent)
          .barBackgroundBlurStyle(BlurStyle.NONE)
          .hitTestBehavior(HitTestMode.Transparent)
        }
        .width(52)
        .height(52)
      } else {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.xmark')).fontSize(Fs.TITLE_M).fontColor([this.txtPrimary()])
        }
        .width(36).height(36).backgroundColor(this.groupBg())
        .accessibilityText('关闭')
        .onClick((): void => { this.onClose(); })
      }
    }
    .width('100%')
    .padding({ left: 18, right: 18, top: 0 })
    .alignItems(VerticalAlign.Center)
    .margin({ bottom: 8 })
  }

  private switchPage(licenses: boolean): void {
    if (licenses) {
      this.licenseScroller.scrollEdge(Edge.Top);
    } else {
      this.mainScroller.scrollEdge(Edge.Top);
    }
    this.showLicenses = licenses;
  }

  @Builder
  private InfoRow(label: string, value: string, last: boolean) {
    Column() {
      Row({ space: 12 }) {
        Text(label)
          .fontSize(13)
          .fontColor(this.txtSecondary())
          .width(64)
        Text(value.length > 0 ? value : '—')
          .fontSize(13)
          .fontWeight(500)
          .fontColor(this.txtPrimary())
          .textAlign(TextAlign.End)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .width('100%')
      .height(48)
      .alignItems(VerticalAlign.Center)
      if (!last) {
        Divider().strokeWidth(0.5).color(this.dividerColor())
      }
    }
    .width('100%')
  }

  @Builder
  private LinkActionTabBar() {
    Row({ space: 8 }) {
      ForEach(this.links, (link: SupportLink) => {
        Button(link.label, { type: ButtonType.Capsule })
          .fontSize(12)
          .fontWeight(500)
          .fontColor(this.txtPrimary())
          .backgroundColor(Color.Transparent)
          .systemMaterial(tintedMaterial('thick', true,
            this.themeDark ? '#33FFFFFF' : '#66FFFFFF', true, '#66FFFFFF'))
          .height(40)
          .layoutWeight(1)
          .padding({ left: 6, right: 6 })
          .onClick((): void => { this.onLink(link.url); })
      }, (link: SupportLink) => link.url)
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  private MainPage() {
    Scroll(this.mainScroller) {
      Column({ space: 12 }) {
        Column({ space: 4 }) {
          Stack({ alignContent: Alignment.Center }) {
            Image($r('app.media.logo_dark'))
              .width(46)
              .height(46)
              .objectFit(ImageFit.Contain)
          }
          .width(68)
          .height(68)
          .borderRadius(22)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .shadow({ radius: 14, color: this.cardShadow(), offsetX: 0, offsetY: 4 })

          Text('DSHM')
            .fontSize(22)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.txtPrimary())
            .margin({ top: 2 })
          Text(this.appVersion.length > 0 ? `版本 ${this.appVersion}` : '版本信息读取中')
            .fontSize(12)
            .fontColor(this.txtSecondary())
        }
        .width('100%')
        .alignItems(HorizontalAlign.Center)
        .padding({ top: 0, bottom: 0 })

        Column() {
          this.InfoRow('核心版本', this.coreVersion, false)
          this.InfoRow('构建模式', this.buildMode, false)
          this.InfoRow('包名', this.bundleName, true)
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 2, bottom: 2 })
        .borderRadius(22)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })
        .shadow({ radius: 18, color: this.cardShadow(), offsetX: 0, offsetY: 6 })

        Column() {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 12 }) {
              Stack({ alignContent: Alignment.Center }) {
                SymbolGlyph($r('sys.symbol.doc_text'))
                  .fontSize(17)
                  .fontColor([this.accent()])
              }
              .width(36)
              .height(36)
              .borderRadius(12)
              .backgroundColor(this.accentSoft())

              Text('开源组件声明')
                .fontSize(15)
                .fontWeight(500)
                .fontColor(this.txtPrimary())
                .layoutWeight(1)
              SymbolGlyph($r('sys.symbol.chevron_right'))
                .fontSize(13)
                .fontColor([this.txtTertiary()])
            }
            .width('100%')
            .padding({ left: 12, right: 14 })
            .alignItems(VerticalAlign.Center)
          }
          .width('100%')
          .height(56)
          .padding(0)
          .borderRadius(20)
          .clip(true)
          .backgroundColor(Color.Transparent)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: 0.98 })
          .onClick((): void => { this.switchPage(true); })
        }
        .width('100%')
        .borderRadius(20)
        .clip(true)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })
        .shadow({ radius: 18, color: this.cardShadow(), offsetX: 0, offsetY: 6 })

        if (this.links.length > 0) {
          if (immersiveMaterialSupported()) {
            HdsTabs() {
              TabContent() {
              }
              .tabBar(this.LinkActionTabBar())
            }
            .width('100%')
            .height(54)
            .vertical(false)
            .scrollable(false)
            .barPosition(BarPosition.End)
            .barHeight(54)
            .barBackgroundColor(Color.Transparent)
            .barBackgroundBlurStyle(BlurStyle.NONE)
          } else {
            Row({ space: 8 }) {
              ForEach(this.links, (link: SupportLink) => {
                Button(link.label, { type: ButtonType.Capsule })
                  .fontSize(12)
                  .fontWeight(500)
                  .fontColor(this.txtSecondary())
                  .backgroundColor(this.cardBg())
                  .border({ width: 0.5, color: this.cardBorder() })
                  .height(38)
                  .layoutWeight(1)
                  .padding({ left: 6, right: 6 })
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: 0.96 })
                  .onClick((): void => { this.onLink(link.url); })
              }, (link: SupportLink) => link.url)
            }
            .width('100%')
          }
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 4, bottom: 18 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  private LicensesPage() {
    Scroll(this.licenseScroller) {
      Column({ space: 12 }) {
        Column({ space: 8 }) {
          if (this.upstreamLine.length > 0) {
            Text(this.upstreamLine)
              .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
              .lineHeight(18)
              .fontColor(this.txtSecondary())
              .width('100%')
          }
          /*
           * 【措辞必须避让品牌红线】本仓 `check-brand-surface` 规定**用户可见文案**不得出现
           * 上游产品名（那属于上游，不是我们的品牌面）。商标归属声明
           * **照旧成立**，只是改为"相关名称与标识"来引述，法务含义不减。
           */
          Text('上游相关名称与标识归其权利人所有；MIT 许可只授予版权权利，'
            + '不授予商标、服务标记、标识、背书或官方隶属关系。DSHM与 DeepSeek 不存在隶属、授权、代理、'
            + '背书或其他特定关系。')
            .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
            .lineHeight(18)
            .fontColor(this.txtSecondary())
            .width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        if (this.summaryRows.length > 0) {
          Column({ space: 6 }) {
            Text('许可证分布（核心树 npm 依赖）')
              .fontSize(13)
              .fontWeight(600)
              .fontColor(this.txtPrimary())
              .width('100%')
            this.PlainList(this.summaryRows)
          }
          .width('100%')
          .padding(14)
          .borderRadius(18)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
        }

        Column({ space: 6 }) {
          Text(`随包运行时与工具（${this.runtimeRows.length} 项）`)
            .fontSize(13)
            .fontWeight(600)
            .fontColor(this.txtPrimary())
            .width('100%')
          this.NumberedList(this.runtimeRows)
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        Column({ space: 6 }) {
          Text(`随包原生共享库（${this.nativeRows.length} 个第三方库）`)
            .fontSize(13)
            .fontWeight(600)
            .fontColor(this.txtPrimary())
            .width('100%')
          this.NumberedList(this.nativeRows)
          if (this.selfLibsLine.length > 0) {
            Text(this.selfLibsLine)
              .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
              .lineHeight(18)
              .fontColor(this.txtSecondary())
              .width('100%')
              .padding({ top: 4 })
          }
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        Column({ space: 6 }) {
          Text(`HarmonyOS 侧依赖（ohpm，${this.ohpmRows.length} 项）`)
            .fontSize(13)
            .fontWeight(600)
            .fontColor(this.txtPrimary())
            .width('100%')
          this.NumberedList(this.ohpmRows)
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        /*
         * 【上游核心组件默认收起（2026-11-11）】`@deepseek-ai/*` 占 npm 清单 340 条，
         * 全部随 dsh 核心分发；平铺会把它下面 322 条真正的第三方库淹掉。
         * 收起只是降噪，点开仍逐条可核对，信息没有删除。
         */
        Column({ space: 6 }) {
          Row() {
            Text(`上游核心组件（${this.upstreamRows.length} 项，随 dsh 核心分发）`)
              .fontSize(13)
              .fontWeight(600)
              .fontColor(this.txtPrimary())
              .layoutWeight(1)
            Text(this.upstreamExpanded ? '收起' : '展开')
              .fontSize(12)
              .fontWeight(500)
              .fontColor(this.accent())
          }
          .width('100%')
          .height(28)
          .alignItems(VerticalAlign.Center)
          .onClick((): void => {
            this.upstreamExpanded = !this.upstreamExpanded;
          })
          if (this.upstreamExpanded) {
            this.NumberedList(this.upstreamRows)
          }
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        Column({ space: 6 }) {
          Text(`其余第三方 npm 依赖（${this.npmRows.length} 个包）`)
            .fontSize(13)
            .fontWeight(600)
            .fontColor(this.txtPrimary())
            .width('100%')
          this.NumberedList(this.npmRows)
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        if (this.designRefRows.length > 0) {
          Column({ space: 6 }) {
            Text(`设计参考（未随包分发源码或二进制，${this.designRefRows.length} 项）`)
              .fontSize(13)
              .fontWeight(600)
              .fontColor(this.txtPrimary())
              .width('100%')
            this.NumberedList(this.designRefRows)
          }
          .width('100%')
          .padding(14)
          .borderRadius(18)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
        }

        Text('以上为随包全部第三方开源组件（设计参考未随包分发）；本应用未使用上述清单之外的第三方开源库。')
          .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
          .lineHeight(18)
          .fontColor(this.txtSecondary())
          .width('100%')
          .padding({ left: 4, right: 4 })

        Column({ space: 8 }) {
          Text('源码与版权信息')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.txtPrimary())
            .width('100%')
          Text('采用 GPL / LGPL / MPL 等需要提供源码的组件，逐一列明上游获取地址')
            .fontSize(12)
            .lineHeight(18)
            .fontColor(this.txtSecondary())
            .width('100%')
          /*
           * 【必须同时保留上游版权与本地修改版权（2026-10-29 审核补）】漏掉上游那句等于
           * 抹掉 MIT 要求的版权归属（`check-brand-surface` 的「关于页保留上游版权归属」正是守这条）。
           */
          Text('上游项目：MIT License，Copyright (c) 2026 DeepSeek')
            .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
            .lineHeight(18)
            .fontColor(this.txtPrimary())
            .width('100%')
          Text('DSHM应用与鸿蒙适配：MIT License，Copyright (c) 2026 sol')
            .fontSize(11)  // token-exempt: 关于页声明密度，无对应 token
            .lineHeight(18)
            .fontColor(this.txtPrimary())
            .width('100%')
          this.PlainList(this.copyleftRows)
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(this.cardBg())
        .border({ width: 0.5, color: this.cardBorder() })

        if (this.generatedAt.length > 0) {
          Text(`声明生成时间：${this.generatedAt}`)
            .fontSize(10)  // token-exempt: 关于页声明密度，无对应 token
            .fontColor(this.txtFaint())
            .width('100%')
            .padding({ left: 4, right: 4, top: 2, bottom: 8 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 4, bottom: 24 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  private PanelBody() {
    if (this.dragHandle) {
      /* 拖拽指示条：系统拖拽条已关（它的底色跟系统深浅色，见文件头），改由面板自画。 */
      Row()
        .width(32)
        .height(4)
        .borderRadius(2)
        .backgroundColor(this.txtFaint())
        .opacity(0.45)
        /* 对齐其他浮窗（FeatureSheet/HostPicker 的 Column({ space: 10 })）：拖拽条到标题行留 10vp。 */
        .margin({ top: 8, bottom: 10 })
    }
    this.Header()
    if (this.loadError.length > 0) {
      Text(this.loadError)
        .fontSize(Fs.CAPTION) /* was 12 */
        .fontColor(HarmonyAppColor.error())
        .width('100%')
        .padding({ left: 16, right: 16, bottom: 8 })
    }
    /* 主页面与开源组件声明子页同时层叠：前进从右滑入、旧页左移淡出，返回反向。 */
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.MainPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.showLicenses ? '-28%' : '0%' })
      .scale({
        x: this.showLicenses ? 0.96 : 1,
        y: this.showLicenses ? 0.96 : 1
      })
      .opacity(this.showLicenses ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.showLicenses ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.LicensesPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.showLicenses ? '0%' : '28%' })
      .scale({
        x: this.showLicenses ? 1 : 0.96,
        y: this.showLicenses ? 1 : 0.96
      })
      .opacity(this.showLicenses ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.showLicenses ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  build() {
    Column() {
      this.PanelBody()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.solidSurface ? HarmonyAppColor.surface(this.themeDark) : Color.Transparent)
  }
}