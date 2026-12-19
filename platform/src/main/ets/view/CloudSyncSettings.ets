/**
 * 云同步设置页（**生产级界面**，非验证页）。
 *
 * ── 定位 ──────────────────────────────────────────────────────────────
 * 这是用户真正会用的页面：显示华为账号状态、云同步开关、当前同步概况，
 * 并提供"立即同步"。
 *
 * ── 2026-10-30 生产清理（docs/313 批次 A）─────────────────────────────
 * 三个验证页（`HuaweiCloudProbe` / `RdbCloudProbe` / `AssetCloudProbe`）与
 * 本页的「诊断」分组**整体移除**：它们验证的是已放弃的 `cloudStorage` 路线与
 * BLOB 方案，留在生产界面里只会让用户看到"云盘失败"这类死路线的红叉。
 *
 * ── 视觉规范（对齐本仓 `HarmonyTheme`）───────────────────────────────
 * · 颜色一律走 `sys.color.*` 语义资源（深浅色 / 品牌色 / 对比度由系统保证，
 *   手写十六进制在深色模式下必然有看不清的地方）；
 * · 间距走 `Sp`、字号走 `Fs`、圆角走 `Radius`、最小可点尺寸走 `Sz.TOUCH_MIN`；
 * · 容器用 `Scroll` + `Column`，分组用「标题 + 卡片」，与系统设置页同构。
 *
 * ── 登录：确认后交互授权 ───────────────────────────────────────────────
 * 用户主动登录或通过宿主菜单请求登录时都先显示确认框，再调用 Account Kit；
 * 系统账号尚未登录或需要授权时会显示官方登录/授权页，完成后返回应用，用户可取消。
 *
 * ── 数据边界 ──────────────────────────────────────────────────────────
 * 本页只读**状态**（登录态 / 同步开关 / 会话统计），不直接读写会话文件。
 * 真正的同步由同步服务执行；这里只展示与触发。
 *
 * @module platform/view/CloudSyncSettings
 */
/*
 * 【为什么设计令牌从 platform 内部取，而不是 `from 'appstate'`】
 * 本文件在 **platform 里**，而 appstate 依赖 platform（`appstate/oh-package.json5`）——
 * 反向 import 会成环，编译器直接报 `Cannot find module 'appstate'`。
 * 令牌已随本文件一起搬到 platform 的 `ui/Tokens.ets`（唯一来源，appstate 侧只是再导出）。
 */
import { Fs, Radius, Sp, Sz } from '../ui/Tokens';
import { silentSignIn, SilentSignInKind, fetchAccountDisplayName } from '../system/HuaweiCloud';
import type { SilentSignInResult, AccountDisplayNameResult } from '../system/HuaweiCloud';
/* 云同步中枢与类型都在 platform 内部（同目录/上级目录的相对导入） */
import { SyncEngine, SyncEngineState, SyncScopeSummary } from '../sync/SyncEngine';
import { TaskProgress, progressRatio } from '../sync/SyncModel';
import { KindStat } from '../sync/SyncStore';
import { PluginSpec } from '../sync/PluginManifest';
import { PluginDiff, PluginRestoreReport } from '../sync/PluginRestore';
import { common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { localized, localizedArgs, bindStringsContext } from '../system/Strings';

/**
 * 一组设置块的标题 + 卡片容器（与系统设置页同一构造）。
 */
@Component
struct SettingGroup {
  title: string = '';
  @BuilderParam content: () => void;

  build() {
    Column({ space: Sp.S }) {
      Text(this.title)
        .fontSize(Fs.SECONDARY)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')
        .padding({ left: Sp.L })
      Column() {
        this.content();
      }
      .width('100%')
      .backgroundColor($r('app.color.platform_surface_1'))
      .borderRadius(Radius.M)
      .clip(true)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}

/**
 * 一行设置项（标题 + 副标题 + 右侧控件）。
 */
@Component
struct SettingLine {
  @Prop title: string = '';
  @Prop subtitle: string = '';
  @BuilderParam trailing: () => void;
  showDivider: boolean = true;

  build() {
    Column() {
      Row({ space: Sp.M }) {
        Column({ space: Sp.XS }) {
          Text(this.title)
            .fontSize(Fs.BODY)
            .fontColor($r('sys.color.font_primary'))
            .width('100%')
          if (this.subtitle.length > 0) {
            Text(this.subtitle)
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          }
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)

        this.trailing();
      }
      .width('100%')
      .padding({ left: Sp.L, right: Sp.L, top: Sp.M, bottom: Sp.M })
      .constraintSize({ minHeight: Sz.TOUCH_MIN })

      if (this.showDivider) {
        Divider()
          .color($r('app.color.platform_divider'))
          .margin({ left: Sp.L })
      }
    }
    .width('100%')
  }
}

/**
 * 进度卡（docs/313 §5）：**一个任务一段进度**，永不混用。
 *
 * ── 为什么要单独一个组件 ──────────────────────────────────────────────
 * 上传、拉取、导入三段的语义完全不同（本地准备 / 云端传输 / 落盘校验），
 * 若塞进一行 `SettingLine`，就会出现"进度条 80% 但在导入阶段失败"这种
 * 无法解释的显示。这里把"阶段名 + 计数 + 说明"绑在一起，读的人不会误判。
 *
 * ── 诚实的口径 ────────────────────────────────────────────────────────
 * 进度条按**单元数**推进（`progressRatio`），`preparedBytes` 只作为
 * "本地已准备多少字节"的附加信息展示，**不**充当云端百分比。
 */
@Component
struct SyncProgressCard {
  @Prop progress: TaskProgress = {
    task: '', stage: '', total: 0, succeeded: 0, failed: 0, skipped: 0,
    currentUnitId: '', note: '', preparedBytes: 0, finished: false
  };
  @Prop taskTitle: string = '';

  private label(id: Resource): string {
    return localized(getContext(this) as common.Context, id);
  }

  build() {
    Column({ space: Sp.S }) {
      Row({ space: Sp.S }) {
        Text(this.progress.task === 'upload' && this.progress.stage !== 'done' ? $r('app.string.platform_sync_local_progress') : this.taskTitle)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_primary'))
          .layoutWeight(1)
        Text(this.stageText())
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('sys.color.font_tertiary'))
      }
      .width('100%')

      /* 进度条：失败/跳过也算已处理，不让它卡在 99% */
      Progress({
        value: progressRatio(this.progress) * 100,
        total: 100,
        type: ProgressType.Linear
      })
        .width('100%')
        .height(6)
        .color(this.progress.failed > 0 ? $r('app.color.platform_warning') : $r('app.color.platform_brand'))

      Text(this.progress.note)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      Row({ space: Sp.L }) {
        Text(`${this.progress.task === 'upload' && this.progress.stage !== 'done'
            ? this.label($r('app.string.platform_sync_prepared'))
            : this.label($r('app.string.platform_sync_success'))} ${this.progress.succeeded}`)
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('app.color.platform_confirm_text'))
        if (this.progress.failed > 0) {
          Text(`${this.label($r('app.string.platform_sync_failed'))} ${this.progress.failed}`)
            .fontSize(Fs.CAPTION_XS)
            .fontColor($r('app.color.platform_alert_text'))
        }
        if (this.progress.skipped > 0) {
          Text(`${this.label($r('app.string.platform_sync_skipped'))} ${this.progress.skipped}`)
            .fontSize(Fs.CAPTION_XS)
            .fontColor($r('sys.color.font_tertiary'))
        }
        Blank()
        Text(`${this.progress.succeeded + this.progress.failed + this.progress.skipped}/${this.progress.total}`)
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('sys.color.font_tertiary'))
      }
      .width('100%')
    }
    .width('100%')
    .padding(Sp.L)
    .backgroundColor($r('app.color.platform_surface_1'))
    .borderRadius(Radius.M)
    .alignItems(HorizontalAlign.Start)
  }

  /** 阶段的中文名（三类任务的阶段码 → 用户能懂的词）。 */
  private stageText(): string {
    const st: string = this.progress.stage;
    switch (st) {
      case 'scan': return this.label($r('app.string.platform_sync_stage_scan'));
      case 'stage_file': return this.label($r('app.string.platform_sync_stage_stage_file'));
      case 'write_db': return this.label($r('app.string.platform_sync_stage_write_db'));
      case 'cloud_sync': return this.label($r('app.string.platform_sync_stage_cloud_sync'));
      case 'verify': return this.label($r('app.string.platform_sync_stage_verify'));
      case 'discover': return this.label($r('app.string.platform_sync_stage_discover'));
      case 'fetch_meta': return this.label($r('app.string.platform_sync_stage_fetch_meta'));
      case 'fetch_asset': return this.label($r('app.string.platform_sync_stage_fetch_asset'));
      case 'ready': return this.label($r('app.string.platform_sync_stage_ready'));
      case 'map_workspace': return this.label($r('app.string.platform_sync_stage_map_workspace'));
      case 'stage': return this.label($r('app.string.platform_sync_stage_stage'));
      case 'commit': return this.label($r('app.string.platform_sync_stage_commit'));
      case 'verify_usable': return this.label($r('app.string.platform_sync_stage_verify_usable'));
      case 'done': return this.label($r('app.string.platform_sync_stage_done'));
      case 'failed': return this.label($r('app.string.platform_sync_stage_failed'));
      default: return st;
    }
  }
}

/**
 * 未登录时的账号引导区（docs/313 §4.1）。
 *
 * ── 三段结构 ──────────────────────────────────────────────────────────
 * ① **产品说明**：这个功能对用户意味着什么（会话/附件/插件跟着账号走）；
 * ② **同步范围**：明确"会上传什么、不会上传什么"（隐私预期前置，而不是藏在二级页面）；
 * ③ **登录区**：调用方传入登录动作，内部走 `silentSignIn()`（docs/322 方案 C）——
 *    **不弹登录页、不跳面板**，点一下就在本分区完成。
 *
 * 【为什么不像系统设置那样只放一行"未登录 / 登录"】用户在这个页面要做的决定是
 * "要不要把数据交给云端"，而那个决定需要先说清代价与边界；一行按钮撑不起这个决定。
 */
@Component
struct AccountIntro {
  busy: boolean = false;
  onLogin: () => void = (): void => {};
  onFocusLogin: () => void = (): void => {};

  build() {
    Column({ space: Sp.XL }) {

      /* ① 产品说明 */
      Column({ space: Sp.S }) {
        Row({ space: Sp.M }) {
          /*
           * 【2026-12-09 修：HAR 模块无资源目录】
           * 这里原本是 `Image($r('app.media.layered_image'))`，但 platform 是 HAR 模块、
           * 自己没有 `resources/`（该图片只在 entry 里），HAR 单独编译时必然
           * `Unknown resource type 'media'` ⇒ 整个工程出不了包。
           * 云同步设置页头部不需要图标即可读，删掉，避免再引入跨模块资源依赖。
           */
          Column({ space: Sp.XS }) {
            Text($r('app.string.platform_sync_account_title'))
              .fontSize(Fs.TITLE_S)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
            Text($r('app.string.platform_sync_account_subtitle'))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary'))
          }
          .layoutWeight(1)
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')

        Text($r('app.string.platform_sync_account_desc'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .lineHeight(Fs.CAPTION * 1.6)
          .width('100%')
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)

      /* ② 同步范围（正反两面都写清） */
      Column({ space: Sp.S }) {
        Text($r('app.string.platform_sync_scope_title'))
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')

        SyncScopeLine({ text: $r('app.string.platform_sync_scope_sessions'), included: true })
        SyncScopeLine({ text: $r('app.string.platform_sync_scope_skills'), included: true })
        SyncScopeLine({ text: $r('app.string.platform_sync_scope_plugins'), included: true })

        Divider()
          .color($r('app.color.platform_divider'))
          .margin({ top: Sp.XS, bottom: Sp.XS })

        SyncScopeLine({ text: $r('app.string.platform_sync_scope_runtime'), included: false })
        SyncScopeLine({ text: $r('app.string.platform_sync_scope_credentials'), included: false })
        SyncScopeLine({ text: $r('app.string.platform_sync_scope_paths'), included: false })
      }
      .width('100%')
      .padding(Sp.L)
      .backgroundColor($r('app.color.platform_surface_1'))
      .borderRadius(Radius.M)
      .alignItems(HorizontalAlign.Start)

      /* ③ 官方登录区：按钮动作由宿主承接，真正面板在页面层渲染 */
      Column({ space: Sp.M }) {
        Button(this.busy ? $r('app.string.platform_sync_signing_in') : $r('app.string.platform_sync_sign_in'))
          .width('100%')
          .height(Sz.TOUCH_MIN)
          .id('cloudSyncLogin')
          .focusable(true)
          .onFocus((): void => {
            this.onFocusLogin();
          })
          .enabled(!this.busy)
          .onClick((): void => {
            this.onLogin();
          })
          .type(ButtonType.Normal).borderRadius(Radius.M)

        /*
         * 【文案为什么必须准确（docs/322 方案 C）】静默登录**没有**协议勾选这一步
         * （`authentication` 静默授权由系统账号状态决定，不弹协议页）。若继续写
         * "登录即表示同意……"，等于替用户确认了一件他没点过的事 ⇒ 改成陈述事实。
         */
        Text($r('app.string.platform_sync_sign_in_note'))
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
          .textAlign(TextAlign.Center)
      }
      .width('100%')

      Blank().height(Sp.XL)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}

/**
 * 同步范围的一行（✓ 包含 / ✕ 不含）。
 */
@Component
struct SyncScopeLine {
  text: ResourceStr = '';
  included: boolean = true;

  build() {
    Row({ space: Sp.S }) {
      Text(this.included ? '✓' : '✕')
        .fontSize(Fs.CAPTION)
        .fontColor(this.included ? $r('app.color.platform_confirm_text') : $r('sys.color.font_tertiary'))
      Text(this.text)
        .fontSize(Fs.CAPTION)
        .fontColor(this.included
          ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
        .layoutWeight(1)
    }
    .width('100%')
  }
}

@Component
export struct CloudSyncSettings {
  /** 关闭（返回）回调：由宿主页面传入。 */
  onClose: () => void = (): void => {};

  /**
   * 「从顶栏菜单直接登录」的一次性信号（2026-10-30 重构）。
   *
   * 宿主（WebApp）在设置分区点「登录」时置真；本页 aboutToAppear 检测到它就
   * **直接尝试一次静默登录**（docs/322 方案 C：无弹窗、无跳转），随后清零 ——
   * 不能留在本组件状态里：否则用户下次主动打开设置页（只是想看看开关）也会再登一次。
   */
  autoLogin: boolean = false;

  /**
   * 第 12 轮 P12：两个开关的可读名（资源化，随系统/应用语言解析；宿主可覆盖）。
   * 默认值落在 platform HAR 自带资源里（base 中文 / en_US 英文）。
   */
  syncA11yEnable: Resource = $r('app.string.platform_cloud_sync_a11y_enable');
  syncA11yPlugins: Resource = $r('app.string.platform_cloud_sync_a11y_plugins');

  @State private engineState: SyncEngineState = SyncEngine.initialState();
  @State private summary: SyncScopeSummary | null = null;
  /** 交互登录进行中（按钮显示"登录中…"并禁用，避免连点）。 */
  @State private loginBusy: boolean = false;
  @State private busy: boolean = false;
  /** 最近一次操作的提示（成功/失败都显示，不静默）。 */
  @State private notice: string = '';
  @State private noticeIsError: boolean = false;
  /** 提示序号：每次 setNotice 递增并触发播报（同一文案重复出现也要再播）。 */
  @State @Watch('onNoticeChanged') private noticeSeq: number = 0;
  @State private restoreNote: string = '';
  private refreshTimer: number = -1;
  /**
   * 插件清单是否参与同步（docs/310）。
   *
   * 【默认开】插件清单只有几 KB，且"换台设备插件全没了"是很实际的痛点；
   * 但它仍是一个**独立开关**——用户可能不希望另一台设备被自动装插件。
   */
  @State private pluginSyncOn: boolean = true;
  /** 当前任务进度（上传/拉取/导入任一段；null 表示没有可显示的任务） */
  @State private progress: TaskProgress | null = null;
  /** 插件恢复：检查中 / 候选列表 / 已勾选 / 结果文案 */
  @State private checkingPlugins: boolean = false;
  @State private pluginCandidates: PluginSpec[] = [];
  @State private pluginPicked: Set<string> = new Set<string>();
  @State private pluginRestoreText: string = '';
  @State private pluginInstallText: string = '';
  /**
   * 视口高度（vp）：面板高度按官方口径 `min(800, 100vh-48)` 算。
   * 0 表示还没量到，此时退回 800（与官方默认一致）。
   */
  @State private viewportHeightVp: number = 0;

  /*
   * R16（F-16）：视图层文案缓存。1s 轮询不再无条件重建；重建时同一资源键最多取一次
   * `getStringSync`（约 45 次 → 去重后的十余次）。语言切换会重建/重新进入面板，在
   * aboutToAppear 清空缓存即可（面板内没有语言切换入口）。
   */
  private trCache: Map<number, string> = new Map<number, string>();
  private trfCache: Map<string, string> = new Map<string, string>();

  /** 本地化取值：Resource → 当前语言文本（资源缺失返回空串，不抛）。 */
  private tr(id: Resource): string {
    const cached: string | undefined = this.trCache.get(id.id);
    if (cached !== undefined) {
      return cached;
    }
    const text: string = localized(getContext(this) as common.Context, id);
    this.trCache.set(id.id, text);
    return text;
  }

  /** 带位置占位符（%1$s/%1$d/%2$s）的本地化取值。 */
  private trf(id: Resource, args: Array<string>): string {
    const key: string = `${id.id}|${args.join('\u0001')}`;
    const cached: string | undefined = this.trfCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const text: string = localizedArgs(getContext(this) as common.Context, id, args);
    this.trfCache.set(key, text);
    return text;
  }

  private sameEngineState(a: SyncEngineState, b: SyncEngineState): boolean {
    return a.signedIn === b.signedIn && a.maskedUnionId === b.maskedUnionId &&
      a.accountLabel === b.accountLabel && a.enabled === b.enabled &&
      a.lastSyncText === b.lastSyncText && a.pluginCount === b.pluginCount &&
      a.displayName === b.displayName && a.cloudServiceText === b.cloudServiceText &&
      a.cloudServiceBadge === b.cloudServiceBadge && a.cloudServiceOk === b.cloudServiceOk;
  }

  private sameProgress(a: TaskProgress | null, b: TaskProgress | null): boolean {
    if (a === null || b === null) {
      return a === b;
    }
    return a.task === b.task && a.stage === b.stage && a.total === b.total &&
      a.succeeded === b.succeeded && a.failed === b.failed && a.skipped === b.skipped &&
      a.currentUnitId === b.currentUnitId && a.note === b.note &&
      a.preparedBytes === b.preparedBytes && a.finished === b.finished;
  }

  /** 用户确认后发起 Account Kit 登录；系统页关闭后 Promise 返回到应用。 */
  private confirmSignIn(): void {
    this.getUIContext().showAlertDialog({
      title: $r('app.string.platform_sync_sign_in'),
      message: $r('app.string.platform_sync_login_confirm'),
      autoCancel: true,
      primaryButton: {
        value: $r('app.string.platform_sync_cancel'),
        action: (): void => {}
      },
      secondaryButton: {
        value: $r('app.string.platform_sync_login'),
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
    const request: number = SyncEngine.beginLogin();
    try {
      /*
       * 【2026-11-05 / docs/378】补传 context：docs/322 早已实证不传会在需要拉起
       * 账号组件时返回 401，旧实现这里漏了。两个壳的 WebApp 一直有传，面板路径补齐。
       */
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      const result: SilentSignInResult = await silentSignIn(ctx);
      if (request !== SyncEngine.currentGeneration()) { return; }
      if (result.kind === SilentSignInKind.OK) {
        /* 只把 UnionID 交给引擎；授权码 / idToken 本函数根本没读，也就无从泄漏 */
        SyncEngine.adoptLogin(result.unionId);
        const generation: number = SyncEngine.currentGeneration();
        this.refresh();
        this.setNotice(this.tr($r('app.string.platform_sync_signed_in')), false);
        /*
         * docs/378：登录成功后尽力读取账号展示名，不 await（用户可能停在授权页上），
         * `loginBusy` 立即释放；失败/拒绝授权一律降级为「已登录」。
         */
        fetchAccountDisplayName(ctx).then((profile: AccountDisplayNameResult): void => {
          if (profile.ok && generation === SyncEngine.currentGeneration()) {
            SyncEngine.adoptAccountLabel(profile.label);
            this.refresh();
          }
        }).catch((): void => {
          /* 资料读取失败不提示、不阻断：账号卡保持「已登录」 */
        });
      } else if (result.kind !== SilentSignInKind.CANCELED) {
        this.setNotice(result.reason, true);
      }
    } catch (e) {
      if (request === SyncEngine.currentGeneration()) { this.setNotice(this.tr($r('app.string.platform_sync_login_failed')), true); }
    } finally {
      this.loginBusy = false;
      SyncEngine.endLogin(request);
    }
  }

  private setNotice(text: string, isError: boolean): void {
    this.notice = text;
    this.noticeIsError = isError;
    /* 递增序号触发 @Watch 播报（先写 notice/noticeIsError，watcher 读到的已是新值）。 */
    this.noticeSeq += 1;
  }

  /** AR-14：提示变化时播报；错误用打断语气（alert），普通提示用不打断语气。 */
  private onNoticeChanged(): void {
    if (this.notice.length === 0) {
      return;
    }
    this.announceNotice(this.notice, this.noticeIsError);
  }

  private announceNotice(message: string, isError: boolean): void {
    try {
      const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
      if (bundle === undefined) {
        return;
      }
      const event: accessibility.EventInfo = new accessibility.EventInfo(
        isError ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt', bundle, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (e) {
      // 播报失败不影响面板功能
    }
  }

  private refresh(): void {
    this.refreshState();
    this.summary = SyncEngine.scopeSummary();
  }

  /*
   * R16（F-16）：1s 轮询先做逐字段等值比较，只有真的变化才给 @State 赋新对象，
   * 避免无变化时每秒触发整页重建（以及重建里的资源查找/格式化）。
   */
  private refreshState(): void {
    const nextState: SyncEngineState = SyncEngine.state();
    if (!this.sameEngineState(this.engineState, nextState)) {
      this.engineState = nextState;
    }
    if (this.restoreNote !== SyncEngine.restoreNote) {
      this.restoreNote = SyncEngine.restoreNote;
    }
    const current: TaskProgress = SyncEngine.currentProgress();
    const nextProgress: TaskProgress | null = current.task.length === 0 || current.note.length === 0 ? null : {
      task: current.task,
      stage: current.stage,
      total: current.total,
      succeeded: current.succeeded,
      failed: current.failed,
      skipped: current.skipped,
      currentUnitId: current.currentUnitId,
      note: current.note,
      preparedBytes: current.preparedBytes,
      finished: current.finished
    };
    if (!this.sameProgress(this.progress, nextProgress)) {
      this.progress = nextProgress;
    }
  }

  aboutToAppear(): void {
    const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
    bindStringsContext(ctx);
    this.trCache.clear();
    this.trfCache.clear();
    SyncEngine.attachAccount(ctx);
    if (this.pluginRestoreText.length === 0) {
      this.pluginRestoreText = this.tr($r('app.string.platform_sync_restore_desc'));
    }
    this.refresh();
    if (this.refreshTimer === -1) {
      this.refreshTimer = setInterval((): void => {
        SyncEngine.attachAccount(ctx);
        this.refreshState();
      }, 1000);
    }
    /* 量一次视口高度（官方设置面板的高度是相对视口算的，见 panelHeight） */
    try {
      const win = window.getLastWindow(ctx);
      win.then((w: window.Window): void => {
        const rect = w.getWindowProperties().windowRect;
        this.viewportHeightVp = px2vp(rect.height);
      }).catch((): void => {
      });
    } catch (e) {
      /* 量不到就保持 0，panelHeight 退回 800 */
    }
    /* 读一次本机同步表的真实统计（清单分组显示"已同步 N 项"） */
    SyncEngine.refreshStat(ctx).then((): void => {
      this.refresh();
    }).catch((): void => {
    });
    if (this.autoLogin) {
      /* 一次性：消费即清零（宿主传入的是值拷贝，清本组件即可） */
      this.autoLogin = false;
      if (!this.engineState.signedIn) {
        this.confirmSignIn();
      }
    }
  }

  aboutToDisappear(): void {
    if (this.refreshTimer !== -1) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = -1;
    }
  }

  private goBack(): void {
    this.onClose();
  }

  /** 浮层内当前焦点控件 id（键盘 Tab 循环用；非渲染态，不触发重建）。 */
  private cloudSyncFocusKey: string = 'cloudSyncBack';

  /** 浮层内可聚焦控件的 id 顺序（只纳入当前可见且可用的控件）。 */
  private cloudSyncFocusIds(): string[] {
    const ids: string[] = ['cloudSyncBack'];
    if (!this.engineState.signedIn) {
      if (!this.loginBusy) {
        ids.push('cloudSyncLogin');
      }
    } else {
      ids.push('cloudSyncSignOut');
      if (!this.busy) {
        ids.push('cloudSyncToggle');
      }
      if (this.engineState.enabled && !this.busy) {
        ids.push('cloudSyncUpload', 'cloudSyncPull');
      }
    }
    if (!this.busy && this.engineState.pluginCount > 0) {
      ids.push('cloudSyncPluginToggle');
    }
    if (!this.busy && !this.checkingPlugins) {
      ids.push('cloudSyncCheck');
    }
    if (this.pluginCandidates.length > 0) {
      for (let i: number = 0; i < this.pluginCandidates.length; i++) {
        ids.push(`cloudSyncPlugin-${i}`);
      }
      if (!this.busy && this.pluginPicked.size > 0) {
        ids.push('cloudSyncInstall');
      }
    }
    return ids;
  }

  /**
   * 浮层键盘处理：Escape 等同返回关闭；Tab / Shift+Tab 只在浮层控件之间循环，
   * 焦点不泄漏到被遮罩的底层页面。
   */
  private handleCloudSyncKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE) {
      event.stopPropagation();
      this.goBack();
      return true;
    }
    if (key !== KeyCode.KEYCODE_TAB) {
      return false;
    }
    const ids: string[] = this.cloudSyncFocusIds();
    if (ids.length === 0) {
      return false;
    }
    const shift: boolean = event.getModifierKeyState?.(['Shift']) === true;
    const current: number = ids.indexOf(this.cloudSyncFocusKey);
    let next: number = 0;
    if (current < 0) {
      next = shift ? ids.length - 1 : 0;
    } else {
      next = (current + (shift ? ids.length - 1 : 1)) % ids.length;
    }
    try {
      this.getUIContext().getFocusController().requestFocus(ids[next]);
    } catch (e) {
      return false;
    }
    this.cloudSyncFocusKey = ids[next];
    event.stopPropagation();
    return true;
  }

  /** 同步开关切换。 */
  private async toggleSync(on: boolean): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      const result: string = await SyncEngine.setEnabled(on);
      this.refresh();
      if (result.length > 0) {
        this.setNotice(result, true);
      } else {
        this.setNotice(on ? this.tr($r('app.string.platform_sync_enabled'))
          : this.tr($r('app.string.platform_sync_disabled')), false);
      }
    } finally {
      this.busy = false;
    }
  }

  /**
   * 拉取并导入（云→端）。与上传是两条独立链路，进度分开显示。
   */
  private async pullNow(): Promise<void> {
    const generation: number = SyncEngine.currentGeneration();
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setNotice(this.tr($r('app.string.platform_sync_pulling')), false);
    try {
      const ctx: common.Context = getContext(this) as common.Context;
      const result: string = await SyncEngine.pullAndImport(ctx);
      if (generation !== SyncEngine.currentGeneration()) { return; }
      this.refresh();
      this.setNotice(result.length > 0 ? result : this.tr($r('app.string.platform_sync_pull_done')), result.length > 0);
    } finally {
      this.busy = false;
    }
  }

  /**
   * 检查云端插件清单与本机的差异（批次 D 第一步）。
   *
   * 【云端清单从哪来】同步表里的 `plugin_manifest` 单元。
   * 首版就读该单元 payload 对应资产的内容；读不到就如实说"云端没有清单"。
   */
  private async checkPlugins(): Promise<void> {
    const generation: number = SyncEngine.currentGeneration();
    if (this.checkingPlugins) {
      return;
    }
    this.checkingPlugins = true;
    try {
      const ctx: common.Context = getContext(this) as common.Context;
      const remote: string = await SyncEngine.readRemotePluginManifest(ctx);
      if (generation !== SyncEngine.currentGeneration()) { return; }
      if (remote.length === 0) {
        this.pluginRestoreText = this.tr($r('app.string.platform_sync_no_manifest'));
        this.pluginCandidates = [];
        return;
      }
      const diff: PluginDiff = await SyncEngine.pluginDiff(ctx, remote);
      if (generation !== SyncEngine.currentGeneration()) { return; }
      this.pluginCandidates = diff.missing;
      if (diff.missing.length === 0) {
        this.pluginRestoreText = diff.differing.length > 0
          ? this.trf($r('app.string.platform_sync_all_installed_diff'), [String(diff.differing.length)])
          : this.tr($r('app.string.platform_sync_all_installed'));
      } else {
        const differ: string = diff.differing.length > 0
          ? this.trf($r('app.string.platform_sync_differing_suffix'), [String(diff.differing.length)]) : '';
        this.pluginRestoreText = this.trf($r('app.string.platform_sync_cloud_plugins'),
          [String(diff.missing.length), differ]);
      }
      this.pluginPicked = new Set<string>();
      for (let i: number = 0; i < diff.missing.length; i++) {
        this.pluginPicked.add(diff.missing[i].name);
      }
    } finally {
      this.checkingPlugins = false;
    }
  }

  /** 安装勾选的插件（批次 D 第二步）。 */
  private async installPlugins(): Promise<void> {
    const generation: number = SyncEngine.currentGeneration();
    if (this.busy) {
      return;
    }
    const picked: PluginSpec[] = [];
    for (let i: number = 0; i < this.pluginCandidates.length; i++) {
      const p: PluginSpec = this.pluginCandidates[i];
      if (this.pluginPicked.has(p.name)) {
        picked.push(p);
      }
    }
    if (picked.length === 0) {
      return;
    }
    this.busy = true;
    this.pluginInstallText = this.trf($r('app.string.platform_sync_installing'), [String(picked.length)]);
    try {
      const ctx: common.Context = getContext(this) as common.Context;
      const report: PluginRestoreReport = await SyncEngine.restorePlugins(ctx, picked);
      if (generation !== SyncEngine.currentGeneration()) { return; }
      /*
       * 【必须提示重启】bundle 型插件写进 dsh.profile.bundles 后要重启才挂载；
       * 说"已可用"就是撒谎（docs/313 §7.3）。
       */
      this.pluginInstallText = report.needsRestart
        ? this.trf($r('app.string.platform_sync_restart_suffix'), [report.summary])
        : report.summary;
      this.setNotice(this.pluginInstallText, !report.ok);
      this.refresh();
    } finally {
      this.busy = false;
    }
  }

  /** 任务名（进度卡标题用）。 */
  private taskTitleOf(task: string): string {
    if (task === 'upload') {
      return this.tr($r('app.string.platform_sync_task_upload'));
    }
    if (task === 'pull') {
      return this.tr($r('app.string.platform_sync_task_pull'));
    }
    if (task === 'import') {
      return this.tr($r('app.string.platform_sync_task_import'));
    }
    return this.tr($r('app.string.platform_sync_task_sync'));
  }

  /** 某一类内容的统计文案（读本机同步表的真实计数）。 */
  private kindText(kind: string): string {
    const st: KindStat[] = SyncEngine.stats();
    for (let i: number = 0; i < st.length; i++) {
      if (st[i].kind === kind) {
        return this.trf($r('app.string.platform_sync_kind_stat'),
          [String(st[i].count), this.bytesText(st[i].bytes)]);
      }
    }
    return this.tr($r('app.string.platform_sync_never_synced'));
  }

  /** 立即同步一次。 */
  private async syncNow(): Promise<void> {
    const generation: number = SyncEngine.currentGeneration();
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setNotice(this.tr($r('app.string.platform_sync_syncing')), false);
    try {
      /*
       * 生产清理后 syncNow 需要应用上下文（它要建库、搬 Asset）。
       * 上下文从页面自身取，不给引擎缓存 Context（避免长期持有泄漏）。
       */
      const ctx: common.Context = getContext(this) as common.Context;
      const result: string = await SyncEngine.syncNow(ctx);
      if (generation !== SyncEngine.currentGeneration()) { return; }
      /* 任务结束后把最终进度交给页面显示（含失败计数与原因） */
      this.refresh();
      this.setNotice(result.length > 0 ? result : this.tr($r('app.string.platform_sync_sync_done')), result.length > 0);
    } finally {
      this.busy = false;
    }
  }

  build() {
    Stack() {
      /*
       * 遮罩：与官方设置面板同一形态（centered 面板浮在暗色遮罩上）。
       * 之前本面板是全屏铺满的一层，点开时整屏被换掉；改成"面板 + 遮罩"后，
       * 观感与用户刚离开的官方设置面板一致（docs/318）。
       */
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#4D000000') // token-exempt: 与官方设置面板遮罩同款
        /* AR-14：纯视觉遮罩不进无障碍焦点树（关闭有顶栏返回按钮，不靠它做唯一入口） */
        .accessibilityLevel('no')
        .onClick((): void => {
          this.goBack();
        })

      Column() {
        /* ── 顶栏：返回 + 标题（系统设置页同构） ───────────────────── */
        /*
         * 顶栏照**官方设置面板 header** 的规格：高 54、padding 20/14/8/10。
         * 用户口径（2026-10-30）：「直接内置吧……UI 就跟设置里面的一样，不要再单开」——
         * 所以本面板的尺寸、圆角、内边距一律对齐官方设置面板，而不是自成一套。
         */
        Row({ space: Sp.S }) {
          Button($r('app.string.platform_sync_back'))
            .buttonStyle(ButtonStyleMode.TEXTUAL)
            .fontSize(Fs.SECONDARY)
            .id('cloudSyncBack')
            .focusable(true)
            .onFocus((): void => {
              this.cloudSyncFocusKey = 'cloudSyncBack';
            })
            .onClick((): void => {
              this.goBack();
            })
            .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
          Text($r('app.string.platform_sync_title'))
            .fontSize(Fs.TITLE_S)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary'))
          Blank()
          if (this.busy) {
            LoadingProgress()
              .width(Sz.POINTER_MIN)
              .height(Sz.POINTER_MIN)
              .color($r('app.color.platform_brand'))
          }
        }
        .width('100%')
        .height(54)
        .padding({ left: 10, right: 14, top: 20, bottom: 8 })

        Scroll() {
          Column({ space: Sp.XL }) {

            if (this.restoreNote.length > 0) {
              Text(this.restoreNote)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
            }

            /* ── 提示条（有话说时才出现）─────────────────────────── */
            if (this.notice.length > 0) {
              Row({ space: Sp.S }) {
                Text(this.noticeIsError ? '⚠' : '✓')
                  .fontSize(Fs.SECONDARY)
                  .fontColor(this.noticeIsError ? $r('app.color.platform_alert_text') : $r('app.color.platform_confirm_text'))
                Text(this.notice)
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_secondary'))
                  .layoutWeight(1)
              }
              .width('100%')
              .padding(Sp.M)
              .backgroundColor($r('app.color.platform_surface_1'))
              .borderRadius(Radius.S)
            }

            /*
             * ── 账号区（docs/313 §4.1 / §4.1a）────────────────────────
             * 未登录与已登录是**同一位置的两种形态**，不是两个页面：
             *   · 未登录 → 产品介绍 + 同步范围 + 登录区（**就地静默登录**）；
             *   · 已登录 → 账号卡（公开信息 + 云服务状态 + 同步范围）。
             * 登录不再弹出任何二级界面（docs/322 方案 C）：点一下、留在本分区。
             */
            if (!this.engineState.signedIn) {
              AccountIntro({
                busy: this.loginBusy,
                onLogin: (): void => {
                  this.confirmSignIn();
                },
                onFocusLogin: (): void => {
                  this.cloudSyncFocusKey = 'cloudSyncLogin';
                }
              })
            } else {
              SettingGroup({ title: this.tr($r('app.string.platform_sync_account_group')) }) {
                SettingLine({
                  title: this.engineState.displayName,
                  /*
                   * docs/378：账号副标题改读 accountLabel（昵称 / 匿名手机号 / 匿名邮箱）。
                   * 旧值 `****abcd` 是脱敏 UnionID，用户反馈"很像内部代号" ⇒ 不再上 UI。
                   * 老数据/读取失败时 SyncEngine.state() 已退回「已登录」，这里直接拼即可。
                   */
                  subtitle: this.trf($r('app.string.platform_sync_account_line'), [this.engineState.accountLabel]),
                  showDivider: true
                }) {
                  Button($r('app.string.platform_sync_sign_out'))
                    .buttonStyle(ButtonStyleMode.TEXTUAL)
                    .fontSize(Fs.SECONDARY)
                    .id('cloudSyncSignOut')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncSignOut';
                    })
                    .onClick((): void => {
                      SyncEngine.signOut();
                      this.refresh();
                      this.setNotice(this.tr($r('app.string.platform_sync_signed_out')), false);
                    })
                    .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
                }
                /*
                 * 云服务状态：**只陈述实测结果**。
                 * 登录成功 ≠ 云空间已连接；这里读的是端云同步实际可用性。
                 */
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_cloud_service')),
                  subtitle: this.engineState.cloudServiceText,
                  showDivider: true
                }) {
                  Text(this.engineState.cloudServiceBadge)
                    .fontSize(Fs.CAPTION)
                    .fontColor(this.engineState.cloudServiceOk
                      ? $r('app.color.platform_confirm_text') : $r('app.color.platform_warning_text'))
                }
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_scope_title')),
                  subtitle: this.tr($r('app.string.platform_sync_scope_summary')),
                  showDivider: false
                }) {
                  Text('')
                }
              }
            }

            /* ── 云同步（概览 + 三段进度，docs/313 §4.2 / §5）──── */
            if (this.engineState.signedIn) {
              SettingGroup({ title: this.tr($r('app.string.platform_sync_title')) }) {
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_enable')),
                  subtitle: this.engineState.enabled
                    ? this.tr($r('app.string.platform_sync_enable_on'))
                    : this.tr($r('app.string.platform_sync_enable_off'))
                }) {
                  Toggle({ type: ToggleType.Switch, isOn: this.engineState.enabled })
                    /* AR-14：开关自身可读名（标题在相邻 SettingLine，不合并则开关匿名） */
                    .accessibilityText(this.syncA11yEnable)
                    .id('cloudSyncToggle')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncToggle';
                    })
                    .onChange((on: boolean): void => {
                      this.toggleSync(on);
                    })
                    .enabled(!this.busy)
                }

                /*
                 * 两个动作：上传（端→云）与 拉取并导入（云→端）。
                 * 它们**不是同一件事**，所以是两个按钮而不是一个"同步"：
                 * 用户需要知道"我现在是往上备份，还是往下取东西"。
                 */
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_upload_title')),
                  subtitle: this.engineState.lastSyncText.length > 0
                    ? this.engineState.lastSyncText : this.tr($r('app.string.platform_sync_not_synced_yet'))
                }) {
                  Button($r('app.string.platform_sync_upload'))
                    .fontSize(Fs.SECONDARY)
                    .id('cloudSyncUpload')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncUpload';
                    })
                    .enabled(this.engineState.enabled && !this.busy)
                    .onClick((): void => {
                      this.syncNow();
                    })
                    .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
                }

                SettingLine({
                  title: this.tr($r('app.string.platform_sync_pull_import')),
                  subtitle: this.tr($r('app.string.platform_sync_pull_desc')),
                  showDivider: false
                }) {
                  Button($r('app.string.platform_sync_pull'))
                    .fontSize(Fs.SECONDARY)
                    .id('cloudSyncPull')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncPull';
                    })
                    .enabled(this.engineState.enabled && !this.busy)
                    .onClick((): void => {
                      this.pullNow();
                    })
                    .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
                }
              }

              /*
               * ── 进度（只在进行中或刚结束时显示）──────────────────────
               * 三段**分开画**：上传 / 拉取 / 导入各有自己的阶段名与计数。
               * 绝不把"下载完成"显示成"同步完成"（docs/313 §5.3）。
               */
              if (this.progress !== null && this.progress.note.length > 0) {
                SyncProgressCard({
                  progress: this.progress,
                  taskTitle: this.taskTitleOf(this.progress.task)
                })
              }

              /* ── 同步内容清单（docs/313 §4.3）──────────────────────── */
              SettingGroup({ title: this.tr($r('app.string.platform_sync_content_group')) }) {
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_scope_sessions')),
                  /*
                   * 两段信息拼在一起：**已同步**（同步表里的真实计数）
                   * 与 **本机待同步**（扫描结果）。
                   * 只说"已同步"会让用户以为全部传完了；只说"待同步"又看不到进度。
                   */
                  subtitle: `${this.kindText('session')}${this.tr($r('app.string.platform_sync_pending_prefix'))}${this.syncScopeText()}`,
                  showDivider: true
                }) {
                  Text('')
                }
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_scope_skills')),
                  subtitle: this.kindText('skill'),
                  showDivider: true
                }) {
                  Text('')
                }
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_scope_plugins')),
                  subtitle: this.engineState.pluginCount > 0
                    ? this.trf($r('app.string.platform_sync_plugin_count_note'), [String(this.engineState.pluginCount)])
                    : this.tr($r('app.string.platform_sync_no_user_plugins')),
                  showDivider: false
                }) {
                  Text('')
                }
              }

              /* ── 插件（docs/310：同步清单，到端重装）────────────── */
              SettingGroup({ title: this.tr($r('app.string.platform_sync_plugins_group')) }) {
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_plugins_title')),
                  subtitle: this.engineState.pluginCount > 0
                    ? this.trf($r('app.string.platform_sync_installed_auto'), [String(this.engineState.pluginCount)])
                    : this.tr($r('app.string.platform_sync_no_plugins_installed')),
                  showDivider: false
                }) {
                  Toggle({ type: ToggleType.Switch, isOn: this.pluginSyncOn })
                    .accessibilityText(this.syncA11yPlugins)
                    .id('cloudSyncPluginToggle')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncPluginToggle';
                    })
                    .onChange((on: boolean): void => {
                      this.pluginSyncOn = on;
                      if (on && this.engineState.pluginCount === 0) {
                        this.setNotice(this.tr($r('app.string.platform_sync_nothing_to_sync')), true);
                      }
                    })
                    .enabled(!this.busy && this.engineState.pluginCount > 0)
                }
              }

              /* ── 数据说明（合规：让用户知道什么会上云）────────── */
              Column({ space: Sp.XS }) {
                Text($r('app.string.platform_sync_scope_title'))
                  .fontSize(Fs.SECONDARY)
                  .fontColor($r('sys.color.font_secondary'))
                Text(this.tr($r('app.string.platform_sync_data_note_1'))
                  + this.tr($r('app.string.platform_sync_data_note_2')))
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .lineHeight(Fs.CAPTION * 1.5)
              }
              .width('100%')
              .padding({ left: Sp.L, right: Sp.L })
              .alignItems(HorizontalAlign.Start)
            }

              /*
               * ── 插件（docs/313 §7，批次 D）────────────────────────────
               * 完整闭环：检查云端清单 → 列出本机缺哪些 → 用户勾选 → 逐个安装 → 提示重启。
               * **不自动安装**：插件组合影响应用能否启动，不替用户做决定。
               */
              SettingGroup({ title: this.tr($r('app.string.platform_sync_plugins_group')) }) {
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_installed_title')),
                  subtitle: this.engineState.pluginCount > 0
                    ? this.trf($r('app.string.platform_sync_user_plugin_count'), [String(this.engineState.pluginCount)])
                    : this.tr($r('app.string.platform_sync_none_installed')),
                  showDivider: true
                }) {
                  Text('')
                }
                SettingLine({
                  title: this.tr($r('app.string.platform_sync_restore_title')),
                  subtitle: this.pluginRestoreText,
                  showDivider: this.pluginCandidates.length > 0
                }) {
                  Button(this.checkingPlugins ? $r('app.string.platform_sync_checking') : $r('app.string.platform_sync_check'))
                    .fontSize(Fs.SECONDARY)
                    .id('cloudSyncCheck')
                    .focusable(true)
                    .onFocus((): void => {
                      this.cloudSyncFocusKey = 'cloudSyncCheck';
                    })
                    .enabled(!this.busy && !this.checkingPlugins)
                    .onClick((): void => {
                      this.checkPlugins();
                    })
                    .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
                }
                /* 勾选列表：只在检查出缺失项时出现 */
                if (this.pluginCandidates.length > 0) {
                  ForEach(this.pluginCandidates, (p: PluginSpec, index: number) => {
                    Row({ space: Sp.M }) {
                      Checkbox()
                        .select(this.pluginPicked.has(p.name))
                        /* AR-14：候选插件复选框以插件名为可读名 */
                        .accessibilityText(p.name)
                        .id('cloudSyncPlugin-' + index)
                        .focusable(true)
                        .onFocus((): void => {
                          this.cloudSyncFocusKey = 'cloudSyncPlugin-' + index;
                        })
                        .onChange((checked: boolean): void => {
                          if (checked) {
                            this.pluginPicked.add(p.name);
                          } else {
                            this.pluginPicked.delete(p.name);
                          }
                          /* Set 变更不会自动触发重渲染，换引用 */
                          const next: Set<string> = new Set<string>(this.pluginPicked);
                          this.pluginPicked = next;
                        })
                      Column({ space: Sp.XS }) {
                        Text(p.name)
                          .fontSize(Fs.CAPTION)
                          .fontColor($r('sys.color.font_primary'))
                          .width('100%')
                        Text(p.spec)
                          .fontSize(Fs.CAPTION_XS)
                          .fontColor($r('sys.color.font_tertiary'))
                          .width('100%')
                      }
                      .layoutWeight(1)
                      .alignItems(HorizontalAlign.Start)
                    }
                    .width('100%')
                    .constraintSize({ minHeight: Sz.TOUCH_MIN })
                    .padding({ left: Sp.L, right: Sp.L })
                  }, (p: PluginSpec) => p.name)

                  SettingLine({
                    title: this.tr($r('app.string.platform_sync_install_selected')),
                    subtitle: this.pluginInstallText,
                    showDivider: false
                  }) {
                    Button($r('app.string.platform_sync_install'))
                      .fontSize(Fs.SECONDARY)
                      .id('cloudSyncInstall')
                      .focusable(true)
                      .onFocus((): void => {
                        this.cloudSyncFocusKey = 'cloudSyncInstall';
                      })
                      .enabled(!this.busy && this.pluginPicked.size > 0)
                      .onClick((): void => {
                        this.installPlugins();
                      })
                      .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
                  }
                }
              }

            Blank().height(Sp.XL)
          }
          /* 官方 options 容器的内边距：0 24 24（左右 24，底部 24，顶部 0） */
          .width('100%')
          .padding({ left: 24, right: 24, top: 0, bottom: 24 })
        }
        .layoutWeight(1)
        .width('100%')
        .scrollBar(BarState.Off)
      }
      /*
       * 面板本体：对齐官方设置面板的几何
       *   宽 800、高 min(800, 100vh - 48)、圆角 radius-panel、底色 bg-layer-2。
       * 官方源码实测（dsh-client-ui-settings-general）：
       *   .panel{width:800px;height:min(800px, calc(100vh - 2*24px));border-radius:var(--dsw-radius-panel)}
       */
      .width(800)
      .constraintSize({ maxWidth: '92%', maxHeight: '92%' })
      .height(this.panelHeight())
      .borderRadius($r('sys.float.corner_radius_level12'))
      .clip(true)
      .backgroundColor($r('app.color.platform_surface_2'))
    }
    .width('100%')
    .height('100%')
    /* 模态焦点/读屏语义：底层由宿主壳禁焦并移出读屏树；这里负责聚焦入口与键盘循环（Tab/Escape）。 */
    .hitTestBehavior(HitTestMode.Default)
    .focusable(true)
    .defaultFocus(true)
    .onKeyEvent((event: KeyEvent): boolean => this.handleCloudSyncKey(event))
    .accessibilityRole(AccessibilityRoleType.DIALOG)
    .accessibilityText($r('app.string.platform_sync_title'))
  }

  /**
   * 面板高度：对齐官方设置的 `min(800px, 100vh - 48px)`。
   *
   * 【为什么算而不是写死】官方是相对视口算的；写死 800 在小窗口（自由窗口/手机）
   * 会超出屏幕底部。这里取同一个口径，窗口多小都能完整显示。
   */
  private panelHeight(): number {
    const H: number = this.viewportHeightVp;
    if (H <= 0) {
      return 800;
    }
    return Math.min(800, H - 48);
  }

  /** 待同步会话的展示文案。 */
  private syncScopeText(): string {
    const s: SyncScopeSummary | null = this.summary;
    if (s === null) {
      return this.tr($r('app.string.platform_sync_stats_pending'));
    }
    if (s.sessionCount === 0) {
      return this.tr($r('app.string.platform_sync_no_sessions'));
    }
    return this.trf($r('app.string.platform_sync_sessions_summary'),
      [String(s.sessionCount), this.bytesText(s.totalBytes)]);
  }

  private bytesText(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    if (bytes < 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
}
