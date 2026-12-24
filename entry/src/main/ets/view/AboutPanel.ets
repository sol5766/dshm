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
 * 由系统居中 Sheet 承载，标题固定，版本信息和完整声明独立滚动。
 * @module AboutPanel
 */
import { Fs, HarmonyAppColor, Radius, Sp } from 'appstate';
import { openExternalUrl } from 'platform';
import { bundleManager, common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { KeyCode } from '@kit.InputKit';
import { desktopFocusBox } from '../desktop/DesktopFocus';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-ABOUT';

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

/**
 * 技术支持行（反馈 / 文档 / 隐私）。
 *
 * 【为什么要有 url】这三行原先只是 `Text`，看着像入口却点不动——本仓最忌讳的**假入口**。
 * 现在每行带自己的地址，点击走系统浏览器（`openExternalUrl` → `ctx.openLink`）。
 */
interface SupportLinkRow {
  /** 显示文本（与旧版逐字一致：`desktop_about_support_*` 资源，参数是 URL）。 */
  text: ResourceStr;
  /** 无障碍朗读文本（纯 string，去掉资源里的 `%s` 占位符）。 */
  label: string;
  /** 点击打开的目标地址。 */
  url: string;
}

@Component
export struct AboutPanel {
  /** 当前运行的 dsh 核心版本（父组件从 cores 目录读到）。 */
  @Prop coreVersion: string = '';
  /** 打开时定位的页签：`version`（版本信息）/ `oss`（开源组件声明）。 */
  @Prop @Watch('onInitialTabChanged') initialTab: string = 'version';
  /** 浮层内当前页：入口统一为账号菜单「关于DSHM」后，面板内提供版本/开源声明切换。 */
  @State private activeTab: string = 'version';
  /**
   * 是否作为**设置分区的内容**渲染（2026-12-07）。
   *
   * 【为什么要这个开关】关于/开源声明已从"盖在工作台上的浮层"迁进设置的「关于 / 开源声明」分区。
   * 浮层形态自带遮罩、标题栏、关闭按钮与实底卡（给 Web 壳用，见文件头的 token-exempt 说明）；
   * 设置分区里这几样都不该出现——标题由设置导航承担，底色与文字必须跟设置面板的深浅色走。
   * `embedded = false` 时行为与旧版逐字一致（Web 壳仍在用）。
   */
  @Prop embedded: boolean = false;
  /** 应用当前是否深色外观（父组件按 `themeMode` 传入）——决定实底卡与浮层文字的深浅。 */
  @Prop themeDark: boolean = false;
  /** 关闭回调（浮层形态用；设置分区形态不显示关闭按钮，因此不会被调用）。 */
  onClose: () => void = (): void => {
  };

  private onInitialTabChanged(): void {
    this.activeTab = this.initialTab;
  }

  /* 颜色随形态切换：设置分区用系统 token；浮层实底卡随应用外观给浅/深两套。 */
  private textStrong(): ResourceColor {
    if (this.embedded) { return $r('sys.color.font_primary'); }
    return HarmonyAppColor.textPrimary(this.themeDark);
  }

  private textMuted(): ResourceColor {
    if (this.embedded) { return $r('sys.color.font_secondary'); }
    return HarmonyAppColor.textSecondary(this.themeDark);
  }

  private textFaint(): ResourceColor {
    if (this.embedded) { return $r('sys.color.font_tertiary'); }
    return HarmonyAppColor.textFaint(this.themeDark);
  }

  // R13D-10：链接/错误统一走随应用外观的语义令牌（= WebUI `--dsw-alias-link` / `state-error-primary`）；
  // 去掉 embedded 与手写 hex 两套分支，避免暗色/亮色漂移。
  private linkTone(): ResourceColor {
    return $r('app.color.desktop_state_business_primary');
  }

  private errorTone(): ResourceColor {
    return $r('app.color.desktop_state_error_primary');
  }

  private dividerTone(): ResourceColor {
    if (this.embedded) { return $r('app.color.workspace_border'); }
    return HarmonyAppColor.divider(this.themeDark);
  }

  /** 上游核心组件（`@deepseek-ai/*`）是否展开 —— 默认收起，避免 340 行把页面压满。 */
  @State private upstreamExpanded: boolean = false;

  private scroller: Scroller = new Scroller();
  /* 版本三项由本组件自读（`bundleManager.getBundleInfoForSelfSync`）——
     与 `platform/readAppVersionText()` 同一个来源，读不到就显示 `—`。 */
  @State private appVersion: string = '';
  @State private bundleName: string = '';
  @State private buildMode: ResourceStr = '';
  @State private loadError: string = '';
  @State private generatedAt: string = '';
  @State private upstreamLine: string = '';
  @State private summaryRows: ResourceStr[] = [];
  @State private runtimeRows: string[] = [];
  @State private nativeRows: string[] = [];
  @State private ohpmRows: string[] = [];
  @State private npmRows: string[] = [];
  /** `@deepseek-ai/*`（随 dsh 核心分发的上游组件）单独成组，默认收起。 */
  @State private upstreamRows: string[] = [];
  @State private copyleftRows: string[] = [];
  /** 设计参考项（未随包分发源码或二进制，仅列明方案出处）。 */
  @State private designRefRows: string[] = [];
  @State private selfLibsLine: ResourceStr = '';
  @State private selfLibsPresent: boolean = false;
  @State private supportRows: SupportLinkRow[] = [];

  aboutToAppear(): void {
    this.activeTab = this.initialTab;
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
        this.buildMode = info.appInfo.debug ? $r('app.string.desktop_about_build_debug')
          : $r('app.string.desktop_about_build_release');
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
        const upMeta: string = this.resText2($r('app.string.about_upstream_meta'), upLic, upCopy);
        this.upstreamLine = this.resText3($r('app.string.about_upstream_line'), upName, upMeta, upSrc);
      }

      const selfLibs = root['selfLibs'] as Object[];
      if (selfLibs !== null && selfLibs !== undefined && selfLibs.length > 0) {
        const names: string[] = [];
        for (let i = 0; i < selfLibs.length; i++) {
          names.push(selfLibs[i] as string);
        }
        this.selfLibsLine = $r('app.string.desktop_about_self_libs', names.join('、'));
        this.selfLibsPresent = true;
      }

      const summary = root['summary'] as Object[];
      if (summary !== null && summary !== undefined) {
        const rows: ResourceStr[] = [];
        for (let i = 0; i < summary.length; i++) {
          const s = summary[i] as Record<string, Object>;
          const lic = s['license'] as string;
          const cnt = s['count'] as number;
          rows.push($r('app.string.desktop_about_license_row', lic, cnt));
        }
        this.summaryRows = rows;
      }

      this.runtimeRows = this.rowsOf(root['runtimes'], true);
      this.nativeRows = this.rowsOf(root['nativeLibs'], false);
      this.ohpmRows = this.rowsOf(root['ohpm'], true);
      this.splitNpm(root['npm']);

      /* 设计参考：未随包分发源码或二进制，仅在声明页列明方案出处与版权，不计入随包第三方库。 */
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
          const shownName = name !== null && name !== undefined ? name : this.resText($r('app.string.about_unknown_name'));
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
          const licenseLine: string = `${name} —— ${lic}`;
          rows.push(note !== null && note !== undefined && note.length > 0
            ? this.resText3($r('app.string.about_copyleft_row_note'), licenseLine, src, note)
            : this.resText2($r('app.string.about_copyleft_row'), licenseLine, src));
        }
        this.copyleftRows = rows;
      }

      const support = root['support'] as Record<string, Object>;
      if (support !== null && support !== undefined) {
        const fb = support['feedback'] as string;
        const docs = support['docs'] as string;
        const pv = support['privacy'] as string;
        const rows: SupportLinkRow[] = [];
        /* 显示文本沿用原资源与参数（一个字都不改），并另存一份纯文本给无障碍朗读。 */
        if (fb !== null && fb !== undefined && fb.length > 0) {
          rows.push({
            text: $r('app.string.desktop_about_support_feedback', fb),
            label: this.resText1($r('app.string.desktop_about_support_feedback'), fb),
            url: fb
          });
        }
        if (docs !== null && docs !== undefined && docs.length > 0) {
          rows.push({
            text: $r('app.string.desktop_about_support_docs', docs),
            label: this.resText1($r('app.string.desktop_about_support_docs'), docs),
            url: docs
          });
        }
        if (pv !== null && pv !== undefined && pv.length > 0) {
          rows.push({
            text: $r('app.string.desktop_about_support_privacy', pv),
            label: this.resText1($r('app.string.desktop_about_support_privacy'), pv),
            url: pv
          });
        }
        this.supportRows = rows;
      }

      hilog.info(DOMAIN, TAG, '开源声明已载入：npm %{public}d / 原生库 %{public}d / 运行时 %{public}d',
        this.npmRows.length, this.nativeRows.length, this.runtimeRows.length);
    } catch (err) {
      const e = err as BusinessError;
      this.loadError = this.resText1($r('app.string.about_load_failed'), e.message);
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
      const shownName = name !== null && name !== undefined ? name : this.resText($r('app.string.about_unknown_name'));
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
        const shownName = name !== null && name !== undefined ? name : this.resText($r('app.string.about_unknown_name'));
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

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private resText1(res: Resource, a: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a) ?? '';
  }

  private resText2(res: Resource, a: string, b: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a, b) ?? '';
  }

  private resText3(res: Resource, a: string, b: string, c: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a, b, c) ?? '';
  }

  @Builder
  private SectionTitle(title: ResourceStr, subtitle: ResourceStr, hasSubtitle: boolean = false) {
    Column({ space: 2 }) {
      Text(title)
        .fontSize(Fs.TITLE_S) /* was 15 */
        .fontWeight(FontWeight.Bold)
        .fontColor(this.textStrong())
        .width('100%')
      if (hasSubtitle) {
        Text(subtitle)
          .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
          .fontColor(this.textMuted())
          .width('100%')
      }
    }
    .width('100%')
    .padding({ top: 14, bottom: 6 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
  }

  /** Resource 没有 length：只有字符串才需要判空。 */
  private hasValue(value: ResourceStr): boolean {
    return typeof value === 'string' ? value.length > 0 : true;
  }

  @Builder
  private KeyValueRow(label: ResourceStr, value: ResourceStr) {
    Row({ space: 10 }) {
      Text(label)
        .fontSize(Fs.CAPTION) /* was 12 */
        .fontColor(this.textMuted())
        .width(96)
      Text(this.hasValue(value) ? value : '—')
        .fontSize(Fs.CAPTION) /* was 12 */
        .fontColor(this.textStrong())
        .layoutWeight(1)
    }
    .width('100%')
    .padding({ top: Sp.S, bottom: Sp.S })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
  }

  @Builder
  private NumberedList(rows: string[]) {
    Column({ space: 2 }) {
      ForEach(rows, (row: string, index: number) => {
        Text(`${index + 1}. ${row}`)
          .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
          .fontColor(this.textStrong())
          .width('100%')
          .textAlign(TextAlign.Start)
      }, (row: string, index: number) => `${index}-${row}`)
    }
    .width('100%')
  }

  @Builder
  private PlainList(rows: ResourceStr[]) {
    Column({ space: 4 }) {
      ForEach(rows, (row: ResourceStr, index: number) => {
        Text(row)
          .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
          .fontColor(this.textStrong())
          .width('100%')
          .textAlign(TextAlign.Start)
      }, (row: ResourceStr, index: number) => `${index}`)
    }
    .width('100%')
  }

  /**
   * 技术支持行（反馈 / 文档 / 隐私）：与 `PlainList` 同一排版密度，但**可点** ——
   * 点击用系统浏览器打开该行自己的地址（`openExternalUrl` → `ctx.openLink`）。
   *
   * 【为什么不能只染色】看着像入口却点不动，是本仓最忌讳的假入口；资源键与文案一个字不改，
   * 只补「地址 + 点击 + 无障碍朗读」三件事。
   */
  @Builder
  private SupportLinks(rows: SupportLinkRow[]) {
    Column({ space: 4 }) {
      ForEach(rows, (row: SupportLinkRow, index: number) => {
        Text(row.text)
          .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
          .fontColor(this.linkTone())
          .decoration({ type: TextDecorationType.Underline, color: this.linkTone() })
          .width('100%')
          .textAlign(TextAlign.Start)
          .accessibilityText(row.label)
          .onClick((): void => {
            this.openSupportLink(row.url);
          })
      }, (row: SupportLinkRow, index: number) => `${index}-${row.url}`)
    }
    .width('100%')
  }

  /** 技术支持地址走系统默认浏览器；失败只记日志（面板不因此报错、不弹窗）。 */
  private openSupportLink(url: string): void {
    if (url.length === 0) {
      return;
    }
    openExternalUrl(url).then((ok: boolean): void => {
      if (!ok) {
        hilog.warn(DOMAIN, TAG, '技术支持链接打开失败：%{public}s', url);
      }
    });
  }

  /** 设置分区与浮层共用的内容主体（不含遮罩、标题栏与外壳几何）。 */
  @Builder
  private Content() {
    Column() {
            if (this.activeTab === 'version') {
              this.SectionTitle($r('app.string.desktop_about_version'), '')
              this.KeyValueRow($r('app.string.desktop_about_app'), $r('app.string.desktop_about_app_name'))
              this.KeyValueRow($r('app.string.desktop_about_app_version'), this.appVersion)
              this.KeyValueRow($r('app.string.desktop_about_bundle'), this.bundleName)
              this.KeyValueRow($r('app.string.desktop_about_build_mode'), this.buildMode)
              this.KeyValueRow($r('app.string.desktop_about_core_version'), this.coreVersion)
              if (this.upstreamLine.length > 0) {
                Text(this.upstreamLine)
                  .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                  .fontColor(this.textMuted())
                  .width('100%')
                  .padding({ top: Sp.XS })
              }

              this.SectionTitle($r('app.string.desktop_about_support'), '')
              this.SupportLinks(this.supportRows)

              /*
               * 【措辞必须避让品牌红线】本仓 `check-brand-surface` 规定**用户可见文案**不得出现
               * 上游产品名（那属于上游，不是我们的品牌面）。商标归属声明
               * **照旧成立**，只是改为"相关名称与标识"来引述，法务含义不减。
               */
              Text($r('app.string.about_brand_disclaimer'))
                .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                .fontColor(this.textMuted())
                .width('100%')
                .padding({ top: 10, bottom: 18 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
            } else {
              this.SectionTitle($r('app.string.desktop_about_oss'), $r('app.string.desktop_about_oss_subtitle'), true)
              if (this.summaryRows.length > 0) {
                Text($r('app.string.desktop_about_license_summary'))
                  .fontSize(Fs.CAPTION) /* was 12 */
                  .fontWeight(FontWeight.Medium)
                  .width('100%')
                  .padding({ top: Sp.XS, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                this.PlainList(this.summaryRows)
              }
              Text($r('app.string.desktop_about_runtimes', this.runtimeRows.length))
                .fontSize(Fs.CAPTION) /* was 12 */
                .fontWeight(FontWeight.Medium)
                .width('100%')
                .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              this.NumberedList(this.runtimeRows)
              Text($r('app.string.desktop_about_native_libs', this.nativeRows.length))
                .fontSize(Fs.CAPTION) /* was 12 */
                .fontWeight(FontWeight.Medium)
                .width('100%')
                .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              this.NumberedList(this.nativeRows)
              if (this.selfLibsPresent) {
                Text(this.selfLibsLine)
                  .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                  .fontColor(this.textMuted())
                  .width('100%')
                  .padding({ top: Sp.XS })
              }
              Text($r('app.string.desktop_about_ohpm', this.ohpmRows.length))
                .fontSize(Fs.CAPTION) /* was 12 */
                .fontWeight(FontWeight.Medium)
                .width('100%')
                .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              this.NumberedList(this.ohpmRows)

              /*
               * 【上游核心组件默认收起（2026-11-11）】`@deepseek-ai/*` 占 npm 清单 340 条，
               * 全部随 dsh 核心分发；平铺会把它下面 322 条真正的第三方库淹掉。
               * 收起只是降噪，点开仍逐条可核对，信息没有删除。
               */
              Row() {
                Text($r('app.string.desktop_about_upstream_fold', this.upstreamRows.length))
                  .fontSize(Fs.CAPTION) /* was 12 */
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.textStrong())
                Blank()
                Text(this.upstreamExpanded ? $r('app.string.desktop_about_collapse') : $r('app.string.desktop_about_expand'))
                  .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                  .fontColor(this.textMuted())
              }
              .width('100%')
              .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              .onClick((): void => {
                this.upstreamExpanded = !this.upstreamExpanded;
              })
              if (this.upstreamExpanded) {
                this.NumberedList(this.upstreamRows)
              }

              Text($r('app.string.desktop_about_npm', this.npmRows.length))
                .fontSize(Fs.CAPTION) /* was 12 */
                .fontWeight(FontWeight.Medium)
                .width('100%')
                .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              this.NumberedList(this.npmRows)
              if (this.designRefRows.length > 0) {
                Text($r('app.string.desktop_about_design_refs', this.designRefRows.length))
                  .fontSize(Fs.CAPTION) /* was 12 */
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.textStrong())
                  .width('100%')
                  .padding({ top: Sp.S, bottom: 2 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token
                this.NumberedList(this.designRefRows)
              }
              Text($r('app.string.desktop_about_footer'))
                .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                .fontColor(this.textMuted())
                .width('100%')
                .padding({ top: Sp.S })

              this.SectionTitle($r('app.string.about_source_section_title'),
                $r('app.string.about_source_section_subtitle'))
              /*
               * 【必须同时保留上游版权与本地修改版权（2026-10-29 审核补）】漏掉上游那句等于
               * 抹掉 MIT 要求的版权归属（`check-brand-surface` 的「关于页保留上游版权归属」正是守这条）。
               */
              Text($r('app.string.about_upstream_license'))
                .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                .width('100%')
              Text($r('app.string.about_app_license'))
                .fontSize(11)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                .width('100%')
              this.PlainList(this.copyleftRows)

              if (this.generatedAt.length > 0) {
                Text($r('app.string.desktop_about_generated', this.generatedAt))
                  .fontSize(10)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
                  .fontColor(this.textFaint())
                  .width('100%')
                  .padding({ top: Sp.S, bottom: 20 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
              }
            }
    }
    .width('100%')
    .padding({ left: Sp.L, right: Sp.L, top: Sp.S })
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    if (this.embedded) {
      // 设置分区形态：标题由设置导航承担，不画遮罩/标题栏/关闭按钮；底色与文字跟设置面板的深浅色。
      Column() {
        if (this.loadError.length > 0) {
          Text(this.loadError)
            .fontSize(Fs.CAPTION) /* was 12 */
            .fontColor(this.errorTone())
            .width('100%')
            .padding({ top: Sp.S })
        }
        this.Content()
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ bottom: Sp.L })
    } else {
      Stack() {
      /*
       * 遮罩：**完全透明**，只用来接"点外面关闭"。
       * 【2026-11-11 用户反馈「子菜单呼出后 web 背景就有点黑，背景不要做其他的变化」】
       * 原来是 30% 黑（#4D000000），整块 Web 被压暗一档；现在不压暗、不加模糊，
       * 背景保持原样，面板靠自身实底 + 描边 + 阴影区分层级。
       */
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor(Color.Transparent)  // 遮罩完全透明——只接点击，不改变背景观感
        .accessibilityText($r('app.string.a11y_close_about'))
        .onClick((): void => {
          this.onClose();
        })
      Column() {
        // 顶栏：标题 + 关闭
        Row({ space: Sp.S }) {
          Text(this.activeTab === 'version' ? $r('app.string.desktop_about_title') : $r('app.string.desktop_about_oss'))
            .fontSize(16).lineHeight(24)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
            .fontWeight(FontWeight.Bold)
            .fontColor(this.textStrong())
            .layoutWeight(1)
          Button(this.activeTab === 'version' ? $r('app.string.desktop_about_oss') : $r('app.string.desktop_about_version'), { type: ButtonType.Normal })
            .fontSize(13)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
            .height(30)
            .padding({ left: 12, right: 12 })
            .backgroundColor(HarmonyAppColor.groupSurface(this.themeDark))
            .fontColor(this.textStrong())
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              this.activeTab = this.activeTab === 'version' ? 'oss' : 'version';
            }).borderRadius(Radius.M)
          Button($r('app.string.desktop_about_close'), { type: ButtonType.Normal })
            .defaultFocus(true)
            .fontSize(13)  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）
            .height(30)
            .backgroundColor(HarmonyAppColor.groupSurface(this.themeDark))
            .fontColor(this.textStrong())
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              this.onClose();
            }).borderRadius(Radius.M)
        }
        .width('100%')
        .padding({ left: Sp.L, right: Sp.L, top: Sp.M, bottom: 10 })  // token-exempt: 关于页紧随官方信息面板的排版密度，无对应 token（颜色无 token 体系）

        Divider().color(this.dividerTone())

        if (this.loadError.length > 0) {
          Text(this.loadError)
            .fontSize(Fs.CAPTION) /* was 12 */
            .fontColor(this.errorTone())
            .width('100%')
            .padding(12)
        }

        Scroll() {
          this.Content()
        }
        .fadingEdge(true)
        /*
         * 【必须显式 TopStart】Scroll 的 align 默认是 Center —— 内容比面板短时（版本页
         * 就是这样）整块内容会垂直居中，看起来"没有左上对齐"。用户 2026-11-11 反馈
         * 的正是这个。强制顶部 + 左侧对齐后，内容少就贴左上，下方留白。
         */
        .align(Alignment.TopStart)
        .layoutWeight(1)
        .scrollBar(BarState.Auto)
      }
      .width('92%')
      .height('72%')
      .constraintSize({ maxWidth: 560 })
      .borderRadius(24)  // token-exempt: 鸿蒙弹窗圆角（两页统一的容器圆角）
      .backgroundColor(HarmonyAppColor.surface(this.themeDark))
      .backdropBlur(12)
      .border({
        width: 1,
        color: HarmonyAppColor.surfaceBorder(this.themeDark)
      })  // 压住模糊在圆角处的暗边
      .shadow({ radius: 28, color: HarmonyAppColor.shadow(), offsetY: 10 })  // 层级投影（实底卡无材质自带投影，须显式给）
      .clip(true)
      }
      .width('100%')
      .height('100%')
      .hitTestBehavior(HitTestMode.Default)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText(this.activeTab === 'version' ? $r('app.string.desktop_about_title') :
        $r('app.string.desktop_about_oss'))
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) {
          return false;
        }
        event.stopPropagation();
        this.onClose();
        return true;
      })
    }
  }
}
