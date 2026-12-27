import { SessionHub, SettingsWriteOutcome, Fs, Radius } from 'appstate';
import type { SettingItem, SettingsWriteRecovery, SettingsWriteResult } from 'appstate';
import { image } from '@kit.ImageKit';
import { accessibility } from '@kit.AccessibilityKit';
import { publishDesktopAppearance } from './DesktopAppearance';
import { DESKTOP_CODE_SIZE, DESKTOP_TERMINAL_SIZE, DESKTOP_TEXT_SIZE, DESKTOP_THEME_NS,
  desktopAppearance, desktopFontDocumentValue, desktopFontInputValue, desktopFontSize } from './DesktopTheme';
import type { DesktopFontSizeSpec } from './DesktopTheme';
import { desktopThemeCopy, desktopThemeHostChangeCopy } from './DesktopThemeCopy';
import type { DesktopThemeCopy } from './DesktopThemeCopy';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_XS, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';
import { outlineFocusBox } from './DesktopFocus';

@Component
struct DesktopFontFamilyRow {
  @Prop @Watch('syncDraft') current: string = '';
  @Prop locked: boolean = false;
  @Prop divider: boolean = true;
  @Prop @Watch('syncConfirmed') confirmed: boolean = true;
  @Prop field: string = '';
  /*
   * 文案是**字符串**而不是 `Resource`：外观 / 字体段的语言跟 `locale.preference`
   * 实时解析，`$r(...)` 只认系统语言配置，切语言不会变。
   * 它们由**父组件 build() 作用域**直接算好再传进来（不走带文案参数的 `@Builder`，
   * 那种值参数会被 ArkUI 冻结在首次调用上），所以语言一变就是普通的 @Prop 更新：
   * 只重绘这三段文字，`TextInput` 仍是同一个节点（草稿、焦点、IME 会话都不重建）。
   */
  @Prop label: string = '';
  @Prop hint: string = '';
  @Prop placeholder: string = '';
  /** 重新挂载（例如字体区收起再展开）时，父组件保存的未提交草稿。 */
  @Prop draftSeed: string = '';
  @Prop hasDraftSeed: boolean = false;
  /** 父组件保存的草稿起始世代；重新挂载时用它判断草稿还是不是当前世代。 */
  @Prop seedGeneration: number = -1;
  /** 父组件当前认账的宿主世代；变化时旧世代的输入必须同步作废。 */
  @Prop @Watch('onGenerationChange') generation: number = -1;
  onCommit: (value: string, generation: number) => void =
    (_value: string, _generation: number): void => {};
  /** 把用户正在输入的草稿镜像给父组件：页面关闭时父组件还能替它提交。 */
  onDraft: (value: string, generation: number) => void =
    (_value: string, _generation: number): void => {};
  /** 草稿已经和 Host 值对上：父组件应撤掉关闭时的兜底记录，避免旧草稿覆盖新值。 */
  onDraftClear: (generation: number) => void = (_generation: number): void => {};
  /** 旧世代输入框仍持有焦点：父组件应真实释放焦点并提示重新聚焦。 */
  onGenerationFocusReset: (generation: number) => void = (_generation: number): void => {};
  @State private draft: string = '';
  private composing: boolean = false;
  /**
   * IME 组合中最后一次可见文本。
   *
   * 组合期间不能改 `draft`（会让输入法组合被打断、光标跳动），但 blur / 关页
   * 时组合态不会再有结束事件；不记住它，用户屏上看到的字就会在失焦瞬间退回
   * 旧 Host 值（真机“字体输入为空”的根因）。
   */
  private compositionDraft: string = '';
  /** 当前草稿是否来自用户编辑、且还没等到 Host/父组件确认。 */
  private edited: boolean = false;
  /**
   * 这段输入**开始**时的宿主世代；-1 表示没有可验证的输入会话。
   *
   * 【为什么随输入稳定携带】palette 面板对账会在换代时删掉父组件的草稿记录，
   * 但输入框里的文字还在。若此后 blur/submit/IME 才把文本交回去，父组件只按
   * “有没有记录”判断就会把旧世代的文字写进新 Host。把起始世代固定在子行上，
   * 迟到的回调仍然带着旧世代号，父组件可以拒绝；只有本世代重新编辑才会换成新号。
   */
  private editGeneration: number = -1;
  /**
   * 输入框当前是否持有焦点；Focus/Blur 是"用户真正开始输入"的握手信号。
   * 同时驱动输入框 focus-within 描边（Input.module.css:12-14），改为 @State 触发重绘；
   * focusEpoch / armedGeneration / 保存语义不变，不新增重复焦点状态。
   */
  @State private focused: boolean = false;
  /**
   * 单调递增的焦点会话序号。每次 focus / blur / 组件移除都加一。
   * 延期清焦必须只清"调度时那次焦点事件"；blur 后重新 focus 同一字段
   * 即使 focused 又变回 true，序号已经不同，旧定时器不得清掉新焦点。
   */
  private focusEpoch: number = 0;
  /**
   * 最近一次**获得焦点**时的世代。只有它等于当前世代，changeDraft 才允许重新绑定。
   *
   * 换代时输入框可能仍保持焦点（onFocus 不会重放），旧 IME 的最终
   * onChange(value, undefined) 也会在 reset 之后到达。若只看 `edited`，
   * 它会被误判成新世代输入。聚焦握手要求"换代后重新失焦再聚焦"，
   * 从事件源头区分旧 IME 回包与用户的新世代操作。
   */
  private armedGeneration: number = -1;
  /** 已经为哪个世代做过一次"清焦 + 提示"；防止同一世代重复打扰。 */
  private focusResetGeneration: number = -1;
  /** 是否已经完成过首次同步；首次挂载不能清掉父组件里保存的未 blur 草稿。 */
  private syncedOnce: boolean = false;
  /** 首次挂载同步期间不要清父组件草稿（防止 @Watch 早于 aboutToAppear 时误清）。 */
  private suppressDraftClear: boolean = true;
  /**
   * 字体族行当前可用宽度（vp）：宽屏（≥768，对应 WebUI `@media (max-width:767px)`）
   * 文字列 + 258px 输入框外框并排；窄屏纵向堆叠、输入框占满。
   */
  @State private rowWidth: number = 0;

  private wide(): boolean {
    return this.rowWidth >= 768;
  }

  /** 宽屏：文字列占剩余宽度（总宽 - 258 输入框外框 - 8 间距）；窄屏：占满整行。 */
  private textWidth(): number | string {
    return this.wide() ? Math.max(0, this.rowWidth - 258 - 8) : '100%';
  }

  aboutToAppear(): void {
    if (this.hasDraftSeed && this.seedGeneration === this.generation) {
      // 字体区收起再展开时，把父组件保存的未 blur 草稿放回输入框；
      // 只有它真的和 Host 当前值不一样，才算"用户未确认草稿"。
      this.draft = this.draftSeed;
      this.edited = this.draft !== this.shown();
      this.editGeneration = this.seedGeneration;
      this.syncedOnce = true;
      this.suppressDraftClear = false;
      return;
    }
    if (this.hasDraftSeed) {
      // 父组件里残留的是旧世代草稿：不展示、不继承，直接以当前 Host 值为准。
      this.onDraftClear(this.seedGeneration);
    }
    this.draft = this.shown();
    this.edited = false;
    this.editGeneration = -1;
    this.syncedOnce = true;
    this.suppressDraftClear = false;
  }

  /**
   * 父组件认账的世代变了：旧世代的输入会话立刻作废。
   *
   * 这里**不**把 `editGeneration` 改成新世代——那会让迟到的 blur/submit 被误认为
   * 新世代编辑。改为 -1，后续只有真实的输入事件（changeDraft）才会重新绑定。
   */
  private onGenerationChange(): void {
    const hadFocus: boolean = this.focused;
    const authorityGeneration: number = SessionHub.shared().settingWriteGeneration();
    const previousDraftGeneration: number =
      this.editGeneration >= 0 ? this.editGeneration : this.seedGeneration;
    // 换代后旧焦点不再可信：即使输入框还亮着，也必须重新聚焦才能算新输入。
    this.armedGeneration = -1;
    this.composing = false;
    this.compositionDraft = '';
    if (this.editGeneration !== this.generation) {
      this.editGeneration = -1;
    }
    if (this.edited) {
      this.edited = false;
    }
    // 组合中被换代打断时 edited 可能仍是 false，但 draft 还是旧 Host 值；
    // 换代后必须回到新 current，不能让旧值继续显示。
    this.draft = this.shown();
    if (previousDraftGeneration >= 0) {
      // 只撤掉来源世代匹配的父组件草稿；旧子行不得清掉新世代已经重录的草稿。
      this.onDraftClear(previousDraftGeneration);
    }
    if (hadFocus && this.focusResetGeneration !== this.generation &&
      authorityGeneration === this.generation) {
      this.focusResetGeneration = this.generation;
      // 先完成本地失效，再请求真实释放焦点；提示由父组件按当前主题语言给出。
      // 子行 prop 可能还停在旧世代而 Hub 已前进：权威世代不符时不发布过期提示。
      this.releaseStaleFocus();
      this.onGenerationFocusReset(this.generation);
    }
  }

  /**
   * 延期到下一拍再清焦，并在真正调用前复查：
   *   · 仍是调度时那次焦点事件（focusEpoch）；
   *   · 子行 generation prop 未变；
   *   · 权威 SessionHub 的当前 generation 仍是目标世代。
   * 三者任一不符都放弃，避免旧定时器清掉新焦点或误伤新世代。
   * 能力不可用时只吞掉异常；armed 已失效，迟到事件仍进不了新世代。
   */
  private releaseStaleFocus(): void {
    const targetGeneration: number = this.generation;
    const targetFocusEpoch: number = this.focusEpoch;
    setTimeout((): void => {
      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||
        this.generation !== targetGeneration ||
        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }
      try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
    }, 0);
  }

  private onFontInputFocus(): void {
    this.focused = true;
    this.focusEpoch += 1;
    this.armedGeneration = this.generation;
  }

  private onFontInputBlur(): void {
    this.focused = false;
    this.focusEpoch += 1;
    this.armedGeneration = -1;
    // 组合中失焦：输入法不会再补一次“组合结束”事件，onChange 也可能一次都没回。
    // 屏上可见的组合文本只有控制器读得到；不接进 draft 再 commit，输入框就会
    // 退回旧 Host 值（真机“字体输入为空”）。
    this.composing = false;
    const pending: string = this.compositionDraft;
    if (pending !== '') {
      this.draft = pending;
      this.compositionDraft = '';
      this.edited = this.draft !== this.shown();
    }
    this.commit();
  }

  /** 只有"本世代重新获得焦点"后的事件才可能是真实输入；旧 IME 回包不得重新盖章。 */
  private inputArmed(): boolean {
    return this.focused && this.armedGeneration === this.generation;
  }

  private syncDraft(): void {
    // 【不能无条件 draft = current】写请求在飞的时候 Host 会刷新快照：
    // 如果用户已经在同一输入框里接着敲了新内容，旧 current 回来会把新草稿
    // 直接冲掉（真机上就是"字体 blur 提交后草稿消失"）。只有草稿仍被视为
    // "未编辑/已确认"时才接受外部值；IME 组合过程中更不能动 draft。
    if (this.composing) { return; }
    if (this.edited) {
      // 草稿和 current 相同也可能只是**乐观 pending**（父组件先把用户值
      // 投影成 current，Host 还没确认）。confirmed 为 false 时不能把 edited
      // 清掉，否则写失败回退旧值会把这段草稿当成"未编辑"直接冲掉。
      if (this.draft !== this.shown() || !this.confirmed) { return; }
      this.edited = false;
      this.editGeneration = -1;
      // 已经接受 Host 值：父组件那份"页面关闭兜底草稿"也必须跟着撤掉，
      // 否则它还会拿更早的用户草稿在关闭时覆盖这个新值。
      this.onDraftClear(this.generation);
      return;
    }
    this.draft = this.shown();
    // 首次挂载可能只是"字体区展开"：父组件里可能还存着用户没 blur 的草稿。
    // 这时不能用当前 Host 值把它清掉；等真正收到后续 Host 更新时再撤。
    if (this.syncedOnce && !this.suppressDraftClear) {
      this.onDraftClear(this.generation);
    }
    this.syncedOnce = true;
  }

  private syncConfirmed(): void {
    // 只有"父组件已撤掉 pending"且输入框当前内容就是 Host 值时才解除 edited；
    // 失败回退时 current 会变回旧值，这里不能把用户草稿标成已确认。
    //
    // 延后一拍再判断：pending 撤掉时 `current` 与 `confirmed` 是同一帧更新的，
    // @Watch 的先后顺序不该被用来推断"失败回退还是成功回读"。等两个 prop 都
    // 落定后再看，失败时 draft !== current 会自然保留草稿。
    setTimeout((): void => {
      if (this.confirmed && this.draft === this.shown()) {
        this.edited = false;
        this.editGeneration = -1;
      }
    }, 0);
  }

  private changeDraft(value: string, preview?: PreviewText): void {
    const composing: boolean = (preview?.value.length ?? 0) > 0;
    this.composing = composing;
    // 未重新聚焦的 change 不能当新世代输入：换代 reset 之后，旧 IME 的最终
    // onChange(value, undefined) 也会走到这里，绝不能把旧值盖成新世代草稿。
    if (!this.inputArmed()) { return; }
    // 没有会话、或会话属于旧世代而父组件已认账新世代：这是一次真实输入，
    // 从当前世代重新起算。父组件还没认账新世代时保持旧号，交给提交端拒绝。
    if (!this.edited || this.editGeneration < 0 || this.editGeneration !== this.generation) {
      this.editGeneration = this.generation;
    }
    if (composing) {
      // 组合中的文本还没成为最终值：不能改 draft（会让 IME 组合被打断），
      // 但必须记住并镜像给父组件——blur / 关页时用它提交，否则用户屏上看到
      // 的字会在失焦瞬间退回旧 Host 值。
      this.compositionDraft = value;
      this.edited = value !== this.shown();
      this.onDraft(value, this.editGeneration);
      return;
    }
    this.compositionDraft = '';
    this.draft = value;
    this.edited = value !== this.shown();
    this.onDraft(this.draft, this.editGeneration);
  }

  /** 输入框里显示给用户的字体列表（去掉文档层引号）。 */
  private shown(): string {
    return desktopFontInputValue(this.current);
  }

  private commit(): void {
    if (this.locked || this.composing) { return; }
    if (this.draft === this.shown()) {
      // 还没被 Host 确认的 pending 阶段，重复 blur 不能把 edited 清掉。
      if (this.confirmed) {
        this.edited = false;
        this.editGeneration = -1;
      }
      return;
    }
    // 输入框里是**用户视角**的字体列表（`Arial`），文档层才加引号（`"Arial"`）。
    // 直接拿显示值比较会把"没改"判成改动，也会把带引号的输入原样下发。
    const next: string = desktopFontDocumentValue(this.draft);
    if (next !== this.current) {
      this.edited = true;
      // 携带**输入起始**世代，而不是当前的：换代后迟到的 blur 仍会被父组件拒绝。
      this.onCommit(next, this.editGeneration);
    } else if (this.confirmed) {
      this.edited = false;
      this.editGeneration = -1;
    }
  }

  private submit(event: SubmitEvent): void {
    if (this.composing) { event.keepEditableState(); return; }
    if (this.locked || !this.inputArmed()) { return; }
    this.draft = event.text;
    this.edited = this.draft !== this.shown();
    if (this.edited && this.editGeneration >= 0) {
      // 保留 editGeneration：旧世代号会让父组件拒绝；-1（世代切换后作废）
      // 则连镜像都不做，避免父组件把旧文本按当前世代重新盖章。
      this.onDraft(this.draft, this.editGeneration);
    }
    this.commit();
  }

  /**
   * 字体区收起 / 组件被移除时焦点已经不可见：撤销聚焦态，
   * 让换代后延期的 clearFocus 不再误清用户已经切过去的其它输入框。
   * 草稿本身仍由父组件的 onDraft 兜底，不在这里丢弃。
   */
  aboutToDisappear(): void {
    this.focused = false;
    this.focusEpoch += 1;
    this.armedGeneration = -1;
    this.composing = false;
    this.compositionDraft = '';
  }

  build() {
    Flex({ direction: this.wide() ? FlexDirection.Row : FlexDirection.Column,
      alignItems: this.wide() ? ItemAlign.Center : ItemAlign.Start, justifyContent: FlexAlign.Start }) {
      Column({ space: 4 }) {
        Text(this.label).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('app.color.desktop_surface_label_primary')) // token-exempt: WebUI FontFamilyRow 标题 14/22
        // E2 D-M8：说明 12/18 tertiary（FontFamilyRow.module.css:1 复用 FontSizeRow.module.css:46-51 .desc 的行文字档）。
        Text(this.hint).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))
      }.width(this.textWidth()).alignItems(HorizontalAlign.Start).padding({ right: this.wide() ? 48 : 0 })
      TextInput({ text: $$this.draft, placeholder: this.placeholder })
        // E2 D-M14：输入框 0 8 内距 / r12 / 0.5 描边 / layer-1 底（Input.module.css:1-10 .wrap）。
        // .wrap 未设 box-sizing（默认 content-box）：240 flex-basis 是内容宽；Chromium 将 0.5px 描边取整为每边 1px，外框 = 240 + 16 内距 + 2 描边 = 258；
        // 32px 内容高 + 2 描边 = 34。ArkUI width/height 含内距与描边，故取 258×34。
        // 底色 desktop_surface_layer1 = bg-layer-1（亮 #FFFFFF / 暗 #232324）；默认描边 desktop_hairline_l4 = border-l4（亮 #29000000 / 暗 #33FFFFFF）。
        .key('desktopThemeField-' + this.field).width(this.wide() ? 258 : '100%').height(34).padding({ left: 8, right: 8 })
        .margin(this.wide() ? { left: 8 } : { top: 8 })
        .borderRadius(Radius.M)
        // Input.module.css:12-14 `.wrap:focus-within{border-color: state-business-primary}`：聚焦时描边切 desktop_state_business_primary。
        .border({ width: 0.5, color: this.focused ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .backgroundColor($r('app.color.desktop_surface_layer1')).maxLength(200)
        // Input.module.css:36-38 `.input::placeholder{color: label-tertiary}`：app.color.desktop_surface_label_tertiary（亮 #81858C / 暗 #ADB2B8）。
        .fontSize(Fs.SECONDARY).enabled(!this.locked).accessibilityText(this.label)
        .placeholderColor($r('app.color.desktop_surface_label_tertiary')).fontColor($r('app.color.desktop_surface_label_primary'))
        .onChange((value: string, preview?: PreviewText): void => { this.changeDraft(value, preview); })
        .onFocus((): void => { this.onFontInputFocus(); })
        .onBlur((): void => { this.onFontInputBlur(); })
        .onSubmit((_enter: EnterKeyType, event: SubmitEvent): void => { this.submit(event); })
    // E2 D-M1：字体行自带 16/0 上下内距 + 组内行底线 0.5 border-l2（FontSizeRow.module.css:5-11 .row；FontSettingsGroup.module.css:1-4）。
    }.width('100%').padding({ top: 16, bottom: 16 })
      .border({ width: { bottom: this.divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
      .onAreaChange((_previous: Area, area: Area): void => {
        const width: number = Number(area.width);
        if (width > 0 && width !== this.rowWidth) { this.rowWidth = width; }
      })
  }
}

@Component
export struct DesktopThemeSettings {
  @Prop @Watch('reconcilePending') items: SettingItem[] = [];
  /** 界面语言由 `SettingsGeneral` 用与语言行同一份实时
   * `locale.preference` 解析结果传入。值一变这里重新取字典，不关设置也能刷新文案。
   */
  @Prop locale: string = 'en';
  @Prop rowGutter: number = 48;
  @State private expanded: boolean = false;
  /**
   * 还没被 Host 快照确认的"用户意图值"（绝对値，不是增量）。
   *
   * 它替代了原先的 `writing` 全局面板锁：写请求在飞时界面仍然可点，
   * 新点击立刻改写这里的目标值；队列按字段串行下发，界面始终显示
   * 用户最后想要的值，而不是在旧快照和新点击之间来回闪。
   */
  @State private pending: Map<string, string> = new Map<string, string>();
  /** 每条 pending 产生时的宿主世代：换 Host/账号后旧的乐观值必须撤掉。 */
  private pendingGeneration: Map<string, number> = new Map<string, number>();
  /** 本组件当前认账的宿主世代。 */
  private hostGeneration: number = -1;
  /** R13 a11y #10：保存失败文本（WebUI `.error` role="alert" 对应）变化时单次播报。 */
  @State @Watch('problemChanged') private problem: string = '';
  private announcedProblem: string = '';
  @State private problemField: string = '';
  /** 字体行正在输入的草稿（含尚未 blur 的），页面关闭时由父组件兜底提交。 */
  private drafts: Map<string, string> = new Map<string, string>();
  /** 草稿输入时的宿主世代；换 Host/账号后旧草稿不往新宿主上重放。 */
  private draftGeneration: Map<string, number> = new Map<string, number>();
  private disposed: boolean = false;
  /** 本次挂载是否已经取过“页面关闭时失败”的恢复提示；取过就不再重复弹。 */
  private recoveriesRead: boolean = false;
  /** 外观卡 hover 值（WebUI `.themeCube:hover:not(.selected)` → interactive-bg-hover）。 */
  @State private appearanceHover: string = '';
  /** 是否检测到可 hover 指针（鼠标/触控板）：无 hover 指针时步进箭头常显（WebUI `@media (hover:none)`）。 */
  @State private hoverPointer: boolean = false;
  /** 字号步进器 hover / focus-within 字段：二者之一为真时箭头显现。 */
  @State private stepperHovered: string = '';
  @State private stepperFocused: string = '';
  /** 单个箭头 chip 的 hover 值（hover 时底从 layer1 75% 升为实色 layer-1）。 */
  @State private hoveredStep: string = '';
  /** 展开箭头 hover 底。 */
  @State private expanderHovered: boolean = false;

  aboutToAppear(): void {
    this.hostGeneration = SessionHub.shared().settingWriteGeneration();
    // 上一次关闭页面时如果有写失败，结果当时没有界面可显示；重新打开时补提示。
    this.surfaceRecoveries();
  }

  aboutToDisappear(): void {
    // 页面关闭时 queue 还在 SessionHub 里，先把手里的字体草稿交出去，
    // 再标记组件已销毁；异步回调回来时不再改已销毁组件的状态。
    this.flushDrafts();
    this.disposed = true;
  }

  /**
   * 把“页面关闭时发生的失败”补显到重新打开的界面上。
   *
   * 关闭后组件已销毁，失败不能再写 `problem`；由 `flushDrafts` / 在飞回调把
   * 结果记到 SessionHub。这里只取当前世代、当前命名空间的记录：
   *   · 账号/Host 已切换 ⇒ SessionHub 侧已按世代丢弃，不会冒充新身份的问题；
   *   · Host 快照已经显示成目标值 ⇒ 失败已被后续回读兑现，不再吓用户；
   *   · 仍是旧值 ⇒ 明确显示“上次关闭时的改动没有确认”，并给出原始原因。
   */
  private surfaceRecoveries(): void {
    if (this.disposed || this.recoveriesRead || this.items.length === 0) { return; }
    this.recoveriesRead = true;
    const recoveries: SettingsWriteRecovery[] =
      SessionHub.shared().takeSettingWriteRecoveries(DESKTOP_THEME_NS);
    const messages: string[] = [];
    let firstField: string = '';
    // 语言与 DesktopThemeCopy 同源（跟随 locale.preference）；未知语言回退英文。
    const zh: boolean = (this.locale ?? '').toLowerCase().replaceAll('_', '-').startsWith('zh');
    const unconfirmed: string = zh ? '上次关闭设置时这项改动未确认' :
      'This change was not confirmed when settings closed';
    for (let i = 0; i < recoveries.length; i++) {
      const recovery: SettingsWriteRecovery = recoveries[i];
      if (recovery.path.length === 0) { continue; }
      const field: string = recovery.path[0];
      const item: SettingItem | undefined = this.item(field);
      if (firstField.length === 0) { firstField = field; }
      if (item === undefined) {
        // R15 LOC15-07 / a11y F8：恢复提示跟随应用内主题语言，不再硬编码中文。
        const rawTitle: string = zh ? `设置项 ${field}` : `Setting ${field}`;
        messages.push(zh ? `${rawTitle}：${unconfirmed}（${recovery.message}）` :
          `${rawTitle}: ${unconfirmed} (${recovery.message})`);
        continue;
      }
      if (item.textValue === recovery.value ||
        desktopFontDocumentValue(item.textValue) === recovery.value) {
        continue;
      }
      messages.push(zh ? `${this.fieldTitle(field)}：${unconfirmed}（${recovery.message}）` :
        `${this.fieldTitle(field)}: ${unconfirmed} (${recovery.message})`);
    }
    if (messages.length === 0) { return; }
    this.problemField = firstField;
    this.problem = messages.join(zh ? '；' : '; ');
  }

  private copy(): DesktopThemeCopy {
    return desktopThemeCopy(this.locale);
  }

  /*
   * 文案一律在**更新时**从 `this.copy()` 现算，绝不经过 `@Builder` 的值参数。
   *
   * 【为什么】ArkUI 的 `@Builder` 值参数在**首次调用**时就被闭包捕获：之后重建时，
   * builder 内已经创建的节点只拿旧参数重算，不会取到新值。真机就是这样：同一帧里
   * `build()` 直接读的标题变成了 Appearance，而 `AppearanceOption(label)` 里的
   * "浅色" 仍是中文。所以 builder 只接**稳定标识**（value / spec / delta / icon），
   * 文案由下面这些读 `this.copy()` 的私有方法在节点更新时算出——`this.locale`
   * 的读取在更新作用域里发生，和同文件里 `this.appearanceValue()` 的选中高亮是同一套机制。
   */
  private appearanceLabel(value: string): string {
    const copy: DesktopThemeCopy = this.copy();
    if (value === 'light') { return copy.appearanceLight; }
    if (value === 'dark') { return copy.appearanceDark; }
    return copy.appearanceSystem;
  }

  private sizeTitle(spec: DesktopFontSizeSpec): string {
    const copy: DesktopThemeCopy = this.copy();
    if (spec.field === DESKTOP_TEXT_SIZE.field) { return copy.textSizeTitle; }
    if (spec.field === DESKTOP_CODE_SIZE.field) { return copy.codeSizeTitle; }
    return copy.terminalSizeTitle;
  }

  private sizeHint(spec: DesktopFontSizeSpec): string {
    const copy: DesktopThemeCopy = this.copy();
    if (spec.field === DESKTOP_TEXT_SIZE.field) { return copy.textSizeDescription; }
    if (spec.field === DESKTOP_CODE_SIZE.field) { return copy.codeSizeDescription; }
    return copy.terminalSizeDescription;
  }

  private sizeStepLabel(spec: DesktopFontSizeSpec, delta: number): string {
    const copy: DesktopThemeCopy = this.copy();
    if (spec.field === DESKTOP_TEXT_SIZE.field) {
      return delta > 0 ? copy.textSizeIncrease : copy.textSizeDecrease;
    }
    if (spec.field === DESKTOP_CODE_SIZE.field) {
      return delta > 0 ? copy.codeSizeIncrease : copy.codeSizeDecrease;
    }
    return delta > 0 ? copy.terminalSizeIncrease : copy.terminalSizeDecrease;
  }

  private item(field: string): SettingItem | undefined {
    return this.items.find((item: SettingItem): boolean => item.key === `${DESKTOP_THEME_NS}.${field}`);
  }

  /**
   * 这个字段本身是否可写。
   *
   * 【关键】它**不再受任何写请求影响**：别人/别的字段在飞不代表这一项不能改。
   * 真机复现里的"点另一个外观后其它外观和字体全 disabled"就来自旧的 `!this.writing`。
   */
  private canWrite(field: string): boolean {
    const item = this.item(field);
    return item !== undefined && item.hostWritable && !item.readOnly;
  }

  private pendingText(field: string): string {
    const pending: string | undefined = this.pending.get(field);
    if (pending !== undefined &&
      this.pendingGeneration.get(field) === SessionHub.shared().settingWriteGeneration()) {
      return pending;
    }
    return this.item(field)?.textValue ?? '';
  }

  private setPending(field: string, value: string): void {
    const next: Map<string, string> = new Map<string, string>(this.pending);
    next.set(field, value);
    this.pending = next;
    const nextGeneration: Map<string, number> = new Map<string, number>(this.pendingGeneration);
    nextGeneration.set(field, SessionHub.shared().settingWriteGeneration());
    this.pendingGeneration = nextGeneration;
  }

  /** 只在 pending 仍是这次发出的值时才清；更新的点击不能被旧回包清掉。 */
  private clearPending(field: string, value: string): void {
    if (this.pending.get(field) !== value) { return; }
    const next: Map<string, string> = new Map<string, string>(this.pending);
    next.delete(field);
    this.pending = next;
    const nextGeneration: Map<string, number> = new Map<string, number>(this.pendingGeneration);
    nextGeneration.delete(field);
    this.pendingGeneration = nextGeneration;
  }

  /** Host 快照回来后，把已经对上的 pending 撤掉；没对上的继续作为用户意图显示。 */
  private reconcilePending(): void {
    if (this.disposed) { return; }
    // 首次打开时 items 可能还没到；等第一批快照到了再补关窗失败的提示。
    this.surfaceRecoveries();
    const generation: number = SessionHub.shared().settingWriteGeneration();
    const next: Map<string, string> = new Map<string, string>(this.pending);
    const nextGeneration: Map<string, number> = new Map<string, number>(this.pendingGeneration);
    let changed: boolean = false;
    if (this.hostGeneration !== generation) {
      this.hostGeneration = generation;
      // 旧宿主的 pending 是旧 revision 上的乐观值，不能继续盖在新宿主界面上。
      // 但切换之后新产生的 pending 属于新世代，必须保留。
      this.pending.forEach((_value: string, field: string): void => {
        if (nextGeneration.get(field) !== generation) {
          next.delete(field);
          nextGeneration.delete(field);
          changed = true;
        }
      });
      // 字体草稿同理：旧 Host/账号的未 blur 文本不能在换号后继续展示或提交。
      this.drafts.forEach((_value: string, field: string): void => {
        if (this.draftGeneration.get(field) !== generation) {
          this.drafts.delete(field);
          this.draftGeneration.delete(field);
        }
      });
      if (this.problemField !== '') {
        this.problem = '';
        this.problemField = '';
      }
    }
    this.pending.forEach((value: string, field: string): void => {
      if (!next.has(field)) { return; }
      const item: SettingItem | undefined = this.item(field);
      if (item !== undefined && item.textValue === value) {
        next.delete(field);
        nextGeneration.delete(field);
        changed = true;
        // 这条"回读未确认"的提示已经由后来的快照兑现，提示随之撤掉。
        if (this.problemField === field) {
          this.problem = '';
          this.problemField = '';
        }
      }
    });
    if (changed) {
      this.pending = next;
      this.pendingGeneration = nextGeneration;
    }
  }

  private fieldTitle(field: string): string {
    const copy: DesktopThemeCopy = this.copy();
    if (field === 'preference') { return copy.appearanceTitle; }
    if (field === DESKTOP_TEXT_SIZE.field) { return copy.textSizeTitle; }
    if (field === DESKTOP_CODE_SIZE.field) { return copy.codeSizeTitle; }
    if (field === DESKTOP_TERMINAL_SIZE.field) { return copy.terminalSizeTitle; }
    if (field === 'textFontFamily') { return copy.textFamilyTitle; }
    if (field === 'codeFontFamily') { return copy.codeFamilyTitle; }
    return copy.terminalFamilyTitle;
  }

  /** R13 a11y #10：错误文本去重单次播报（同仓 TimelineSettings/CredentialSheet 惯用 announce 事件）。 */
  private problemChanged(): void {
    if (this.problem.length === 0) { this.announcedProblem = ''; return; }
    if (this.problem === this.announcedProblem) { return; }
    this.announcedProblem = this.problem;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = this.problem;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private showProblem(field: string, message: string): void {
    this.problemField = field;
    const zh: boolean = (this.locale ?? '').toLowerCase().replaceAll('_', '-').startsWith('zh');
    this.problem = zh ? `${this.fieldTitle(field)}：${message}` : `${this.fieldTitle(field)}: ${message}`;
  }

  /**
   * 记录字体草稿及其**来源世代**。
   *
   * - 只有明确携带且等于当前世代的事件才能落表；`-1`（无来源）或旧世代号
   *   一律不记录，避免迟到的 IME/回调被“当前世代”洗白。
   * - 旧事件也不能覆盖当前世代已经记录的草稿。
   */
  private noteDraft(field: string, value: string, generation: number = -1): void {
    const currentGeneration: number = SessionHub.shared().settingWriteGeneration();
    if (generation < 0 || generation !== currentGeneration) { return; }
    this.drafts.set(field, value);
    this.draftGeneration.set(field, generation);
  }

  /**
   * 输入框已经接受 Host 值：撤掉关闭兜底，避免旧草稿在页面关闭时反过来覆盖。
   * 只删来源世代匹配的记录；旧子行不能清掉新世代已经重录的草稿。
   */
  private clearDraft(field: string, generation: number = -1): void {
    if (this.draftGeneration.get(field) !== generation) { return; }
    this.drafts.delete(field);
    this.draftGeneration.delete(field);
  }

  /**
   * 旧世代输入框仍持有焦点：按当前应用内语言提示用户重新聚焦。
   * 真正的 `FocusController.clearFocus()` 由子行在下一拍、且复查仍聚焦后调用，
   * 避免误清用户已经切过去的其它输入框。
   */
  private notifyFontFocusReset(field: string, generation: number = -1): void {
    // 子行 prop 可能滞后于权威 Hub：过期回调不得把提示发布到新世代界面。
    if (generation !== SessionHub.shared().settingWriteGeneration()) { return; }
    this.showProblem(field, desktopThemeHostChangeCopy(this.locale).refocusAfterHostChange);
  }

  /**
   * 字体草稿提交入口：只接受**当前世代**的输入。
   *
   * 子行把输入起始世代带上来；父组件再按当前世代裁决。换代后即使
   * blur/submit/IME 迟到，携带的仍是旧世代号（或 -1），不会写进新 Host。
   * 只有新世代里的真实输入事件（changeDraft）才会换成新号，重新编辑可以提交。
   */
  private commitDraft(field: string, value: string, generation: number = -1): void {
    const currentGeneration: number = SessionHub.shared().settingWriteGeneration();
    const startGeneration: number = generation;
    // -1 表示"输入会话无法证明属于任何世代"（例如换代作废后迟到的 blur/IME）：
    // 一律拒绝。不用父组件草稿记录兜底，否则迟到的 -1 会被当前世代的记录洗白。
    if (startGeneration < 0 || startGeneration !== currentGeneration) {
      // 不删父组件的草稿记录：关闭时 flushDrafts 会按世代过滤掉它，
      // 重新挂载时 hasDraftSeed 也会因世代不符而不采纳；这里只给出提示。
      this.showProblem(field, desktopThemeHostChangeCopy(this.locale).refocusAfterHostChange);
      return;
    }
    this.write(field, value);
  }

  /** 页面关闭兜底：把未 blur 的字体草稿交给 app 级设置队列。 */
  private flushDrafts(): void {
    const generation: number = SessionHub.shared().settingWriteGeneration();
    // R15 LOC15-07：关闭期兜底提示跟随应用内主题语言（与界面同一 locale）。
    const zh: boolean = (this.locale ?? '').toLowerCase().replaceAll('_', '-').startsWith('zh');
    const unwritable: string = zh ? '关闭设置时这个字段已不可写，草稿没有提交。' :
      'This field was no longer writable when settings closed, so the draft was not submitted.';
    const missing: string = zh ? '关闭设置时 Host 快照里没有这个字段，草稿没有提交。' :
      'The Host snapshot had no such field when settings closed, so the draft was not submitted.';
    const failed: string = zh ? '写入没有完成：连接层返回了异常。' :
      'The write did not complete: the connection layer returned an error.';
    this.drafts.forEach((value: string, field: string): void => {
      if (this.draftGeneration.get(field) !== generation) { return; }
      const normalized: string = desktopFontDocumentValue(value);
      if (!this.canWrite(field)) {
        // 字段已不可写并不等于“草稿可以悄悄消失”：把原因留给下一次打开设置。
        SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,
          unwritable, generation);
        return;
      }
      const pendingValue: string | undefined = this.pending.get(field);
      const pendingFresh: boolean = pendingValue !== undefined &&
        this.pendingGeneration.get(field) === generation;
      if (pendingFresh && pendingValue === normalized) { return; }
      const item: SettingItem | undefined = this.item(field);
      if (item === undefined) {
        SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,
          missing, generation);
        return;
      }
      // 【关键】Host 快照恰好等于草稿，并不总是“空操作”：
      // 若本世代还有一个**不同**的 pending 在飞/排队（例如 Host 仍是 old，
      // 用户先把 new 发出去了，随后又改回 old 并关闭页面），这时的 old
      // 正是用户的最后意图，必须追加到队列，才能覆盖在飞的 new。
      // 只有“没有未确认的不同 pending”才是真正空操作。
      if (item.textValue === normalized && !(pendingFresh && pendingValue !== normalized)) { return; }
      // 留下最小 pending 记录（只写 Map，不触发渲染）：旧观测 API 看得到关闭时
      // 排队的意图，也便于诊断；真正的失败结果由下面的回调交给 SessionHub。
      this.pending.set(field, normalized);
      this.pendingGeneration.set(field, generation);
      // 页面正在销毁：不要把结果写回组件状态，但**失败不能静默消失**。
      SessionHub.shared().writeSettingPath(DESKTOP_THEME_NS, [field], normalized)
        .then((result: SettingsWriteResult): void => {
          if (result.outcome !== SettingsWriteOutcome.OK) {
            SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,
              result.message, generation);
          } else if (result.confirmed === false) {
            SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,
              result.message, generation);
          }
        })
        .catch((): void => {
          SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,
            failed, generation);
        });
    });
  }

  private currentSize(spec: DesktopFontSizeSpec): number {
    const raw: number = Number(this.pendingText(spec.field));
    return desktopFontSize(raw, spec);
  }

  /**
   * 结束正在进行的文本编辑。
   *
   * 外观 / 字号这类控件不是输入框，点它们时焦点仍停在字体 TextInput 上，
   * 输入法的组合文字既不会提交也不会撤销（真机：点外观后输入法候选条还挂着，
   * 关面板时草稿就丢）。发写入前先显式收掉输入会话。
   */
  private dismissEditing(): void {
    try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
  }

  private async write(field: string, value: string | number): Promise<void> {
    this.dismissEditing();
    if (!this.canWrite(field)) { return; }
    const item: SettingItem | undefined = this.item(field);
    if (item === undefined) { return; }
    const text: string = String(value);
    const generation: number = SessionHub.shared().settingWriteGeneration();
    const pendingValue: string | undefined = this.pending.get(field);
    const pendingFresh: boolean = pendingValue !== undefined &&
      this.pendingGeneration.get(field) === generation;
    if (pendingFresh && pendingValue === text) { return; }
    // 当前快照已经是这个值，且没有本世代的未确认意图：这是一次空操作。
    if (!pendingFresh && item.textValue === text) { return; }
    this.setPending(field, text);
    // 外观必须“点了就变”：Host 回包是异步的（本地 Node 往返常见几百毫秒），
    // 等它回来再换色，用户看到的就是“切换卡顿”。这里先把外观发布出去，
    // 工作台立即换色并 setColorMode；Host 随后回包同值时是空操作。
    // 写失败时下面各失败分支会把它回滚到 Host 原值。
    if (field === 'preference') { publishDesktopAppearance(text, this.captureSurfaceSnapshot()); }
    try {
      const result = await SessionHub.shared().writeSettingPath(DESKTOP_THEME_NS, [field], value);
      const currentGeneration: number = SessionHub.shared().settingWriteGeneration();
      // 【不得回归】页面已关闭时的结果仍按原路径交给 SessionHub；那里按世代
      // 丢弃旧身份的记录，不会冒充新身份。
      if (this.disposed) {
        // 页面已经关闭：结果不能塞回已销毁组件，也不能把它当成“无需告知”。
        if (result.outcome !== SettingsWriteOutcome.OK || result.confirmed === false) {
          if (field === 'preference') { publishDesktopAppearance(desktopAppearance(item.textValue)); }
          SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], text,
            result.message, generation);
        }
        return;
      }
      // 【世代围栏】这次写属于旧 Host/账号：它的成功、失败都只能作废。
      // 新世代可能已经为同一字段记下了**同值** pending（界面仍显示用户最后
      // 意图），旧回包若按 field+value 清掉它，就会把新身份的乐观值吞掉；
      // 失败文案也不能挂到新身份的界面上。
      if (generation !== currentGeneration) { return; }
      if (result.outcome !== SettingsWriteOutcome.OK) {
        if (field === 'preference') { publishDesktopAppearance(desktopAppearance(item.textValue)); }
        this.clearPending(field, text);
        this.showProblem(field, result.message);
        return;
      }
      if (result.confirmed === false) {
        // Host 已接受，但回读失败：保留 pending（它就是 Host 收下的值），
        // 同时明确告诉用户界面还没确认，不能悄悄当作"已同步"。
        this.showProblem(field, result.message);
      } else if (this.problemField === field) {
        this.problem = '';
        this.problemField = '';
      }
      this.reconcilePending();
    } catch (_) {
      const recoveredGeneration: number = SessionHub.shared().settingWriteGeneration();
      const zh: boolean = (this.locale ?? '').toLowerCase().replaceAll('_', '-').startsWith('zh');
      const failed: string = zh ? '写入没有完成：连接层返回了异常。' :
        'The write did not complete: the connection layer returned an error.';
      if (this.disposed) {
        if (field === 'preference') { publishDesktopAppearance(desktopAppearance(item.textValue)); }
        SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], text,
          failed, generation);
        return;
      }
      // 异常同样可能是旧世代的迟到回包；不清新 pending，也不把过期错误挂到新身份。
      if (generation !== recoveredGeneration) { return; }
      if (field === 'preference') { publishDesktopAppearance(desktopAppearance(item.textValue)); }
      this.clearPending(field, text);
      this.showProblem(field, zh ? '写入没有完成：连接层返回了异常。请重试。' :
        'The write did not complete: the connection layer returned an error. Please try again.');
    }
  }

  private step(spec: DesktopFontSizeSpec, delta: number): void {
    // 用 pending 值做下一次步进的基准：连续点两下时第二下必须看到第一下的
    // 目标值（14 → 15），否则两次都从旧快照 13 算出 14，连续步进被吞掉。
    const size: number = this.currentSize(spec) + delta;
    if (size >= spec.minimum && size <= spec.maximum) { this.write(spec.field, size); }
  }

  private appearanceValue(): string {
    return desktopAppearance(this.pendingText('preference'));
  }

  /**
   * 切色前截一张设置面板：`getSync` 取的是上一帧，正好是旧主题。
   * 面板根节点 id 在 DesktopSettingsSurface（`desktopSettingsSurfaceRoot`）。
   */
  private captureSurfaceSnapshot(): image.PixelMap | undefined {
    try {
      return this.getUIContext().getComponentSnapshot().getSync('desktopSettingsSurfaceRoot');
    } catch (_) {
      return undefined;
    }
  }

  /** 步进箭头是否可用（未到上下限且字段可写）。 */
  private stepEnabled(spec: DesktopFontSizeSpec, delta: number): boolean {
    return this.canWrite(spec.field) && (delta > 0 ? this.currentSize(spec) < spec.maximum :
      this.currentSize(spec) > spec.minimum);
  }

  /** 单个步进箭头的稳定 key（hover 态按它区分）。 */
  private stepKey(spec: DesktopFontSizeSpec, delta: number): string {
    return spec.field + (delta > 0 ? '-increase' : '-decrease');
  }

  /**
   * 箭头列不透明度：WebUI `.arrows{opacity:0}`，`.stepper:hover / :focus-within` 或
   * `@media (hover:none)` 时为 1（FontSizeRow.module.css:90-111）。
   * 无 hover 指针（触屏）常显；有 hover 指针时靠 hover/focus-within 显现，且不占行内布局。
   */
  private arrowsOpacity(spec: DesktopFontSizeSpec): number {
    if (!this.hoverPointer) { return 1; }
    return this.stepperHovered === spec.field || this.stepperFocused === spec.field ? 1 : 0;
  }

  @Builder
  private AppearanceOption(value: string, icon: Resource) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Column({ space: 4 }) {
        Image(icon).width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no').colorFilter($r('app.color.desktop_surface_label_primary'))
        Text(this.appearanceLabel(value)).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI AppearanceRow 14/22
          .fontColor($r('app.color.desktop_surface_label_primary')).textAlign(TextAlign.Center)
      }
    }
    .key('desktopThemeAppearance-' + value).width('100%')
    // WebUI `.themeCube`（AppearanceRow.module.css:32-49）：padding 20px 12px、radius-xl、14/22 primary；
    // 默认底 bg-module-platform（composer_selector_fill）+ 0.5px 透明描边；hover 未选中态切 interactive-bg-hover。
    .padding({ top: 20, bottom: 20, left: 12, right: 12 }).borderRadius(Radius.XL)
    // `.selected`（AppearanceRow.module.css:57-60）：底 appearance-selected-fill、描边 appearance-selected-border
    // （design-platform.css:191-192 / 346-347：亮 #EBEEF2/#61666B，暗 #43454A/#979DA6）。
    .borderWidth(DESKTOP_HAIRLINE_BORDER)
    .borderColor(this.appearanceValue() === value ? $r('app.color.appearance_selected_border') : Color.Transparent)
    .backgroundColor(this.appearanceValue() === value ? $r('app.color.appearance_selected_fill') :
      (this.appearanceHover === value && this.canWrite('preference') ?
        $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill')))
    .accessibilityText(this.appearanceLabel(value)).accessibilitySelected(this.appearanceValue() === value)
    .enabled(this.canWrite('preference') && this.item('preference')?.options.includes(value) === true)
    // WebUI `focus.css:2-13`：2px state-business-primary 环；`.themeCube` 未覆盖 outline-offset，按默认 0 贴在卡外沿（AppearanceRow.module.css:32-49）。
    .focusBox(outlineFocusBox()).focusOnTouch(false)
    .onClick((): void => { this.write('preference', value); })
    .hoverEffect(HoverEffect.None)
    .onHover((hovered: boolean): void => {
      if (hovered) { this.hoverPointer = true; }
      this.appearanceHover = hovered ? value : (this.appearanceHover === value ? '' : this.appearanceHover);
    })
  }

  @Builder
  private FontStep(spec: DesktopFontSizeSpec, delta: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(delta > 0 ? $r('app.media.dsh_queue_chevron_up_outline') :
        $r('app.media.dsh_queue_chevron_down_outline')).width(9).height(9).supportSvg2(true).draggable(false)
        .accessibilityLevel('no')
        .colorFilter(this.stepEnabled(spec, delta) ? $r('app.color.desktop_surface_label_primary') :
          $r('app.color.desktop_surface_label_caption'))
    }.key('desktopThemeStep-' + this.stepKey(spec, delta))
    // FontSizeRow.module.css:116-139：箭头 chip 17×12、r4，底 = bg-layer-1 75%（appearance_stepper_chip），
    // hover 升为实色 layer-1；禁用字色 label-caption。
    .width(17).height(12).padding(0).borderRadius(DESKTOP_RADIUS_XS)
    .backgroundColor(this.hoveredStep === this.stepKey(spec, delta) && this.stepEnabled(spec, delta) ?
      $r('app.color.desktop_surface_layer1') : $r('app.color.appearance_stepper_chip'))
    .accessibilityText(this.sizeStepLabel(spec, delta))
    .enabled(this.stepEnabled(spec, delta))
    // WebUI `focus.css:2-13` + `FontSizeRow.module.css`（未声明 outline-offset，默认 0）：环贴箭头外沿；focus-within 显示箭头列。
    .focusBox(outlineFocusBox()).focusOnTouch(false)
    .onClick((): void => { this.step(spec, delta); })
    .hoverEffect(HoverEffect.None)
    .onHover((hovered: boolean): void => {
      if (hovered) { this.hoverPointer = true; }
      const key: string = this.stepKey(spec, delta);
      this.hoveredStep = hovered ? key : (this.hoveredStep === key ? '' : this.hoveredStep);
    })
    .onFocus((): void => { this.stepperFocused = spec.field; })
    .onBlur((): void => {
      if (this.stepperFocused === spec.field) { this.stepperFocused = ''; }
    })
  }

  @Builder
  private SizeRow(spec: DesktopFontSizeSpec) {
    Row({ space: 8 }) {
      // FontSizeRow.module.css:13-20 `.rowText{gap:4px;padding-right:48px}`。
      Column({ space: 4 }) {
        Text(this.sizeTitle(spec)).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('app.color.desktop_surface_label_primary')) // token-exempt: WebUI FontSizeRow 标题 14/22
        // E2 D-M8：说明 12/18 tertiary（FontSizeRow.module.css:46-51 .desc）。
        Text(this.sizeHint(spec)).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ right: this.rowGutter })
      // `.control{gap:8px}`：步进器、单位、展开按钮间距 8（FontSizeRow.module.css:54-58）。
      Row({ space: 8 }) {
        // `.stepper`（FontSizeRow.module.css:60-69）：min-width 72、height 36、r12、bg-module-platform。
        // 箭头列绝对定位在右侧 8px（`.arrows` right:8），不占行内布局。
        Stack({ alignContent: Alignment.End }) {
          Row() {
            Text(String(this.currentSize(spec))).key('desktopThemeSize-' + spec.field)
              .fontSize(Fs.SECONDARY).lineHeight(22).textAlign(TextAlign.Center).fontColor($r('app.color.desktop_surface_label_primary')) // token-exempt: WebUI 步进数值 14/22
              .constraintSize({ minWidth: 18 })
          }.width(72).justifyContent(FlexAlign.Center)
          // E2 D-H7：箭头列 gap 2（FontSizeRow.module.css:90-95 .arrows）。
          Column({ space: 2 }) {
            this.FontStep(spec, 1)
            this.FontStep(spec, -1)
          }.margin({ right: 8 }).opacity(this.arrowsOpacity(spec))
        }.width(72).height(36).constraintSize({ minWidth: 72 }).borderRadius(Radius.M)
          // bg-module-platform（FontSizeRow.module.css:68）取等价令牌 composer_selector_fill。
          .backgroundColor($r('app.color.composer_selector_fill'))
          .onHover((hovered: boolean): void => {
            if (hovered) { this.hoverPointer = true; }
            this.stepperHovered = hovered ? spec.field :
              (this.stepperHovered === spec.field ? '' : this.stepperHovered);
          })
        // `.unit`（FontSizeRow.module.css:80-84）：14/22 label-secondary。
        Text(this.copy().sizeUnit).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 单位 14/22
          .fontColor($r('app.color.desktop_surface_label_secondary'))
        if (spec.field === DESKTOP_TEXT_SIZE.field) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.expanded ? $r('app.media.dsh_queue_chevron_up_outline') :
              $r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true).draggable(false)
              .accessibilityLevel('no').colorFilter($r('app.color.desktop_surface_label_tertiary'))
          // E2 D-H7：展开箭头 24×24、r4、label-tertiary、hover interactive-bg-hover（FontSizeRow.module.css:142-160）。
          }.width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS).key('desktopThemeMoreFonts')
            .backgroundColor(this.expanderHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText(this.copy().moreFonts).accessibilitySelected(this.expanded)
            .focusBox(outlineFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.expanded = !this.expanded; }).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.hoverPointer = true; }
              this.expanderHovered = hovered;
            })
        }
      }
    // E2 D-M1：字号行 16/0 内距 + 行底 0.5 border-l2（FontSizeRow.module.css:5-11 .row）。
    }.width('100%').padding({ top: 16, bottom: 16 })
      .border({ width: { bottom: this.hasRowAfter(spec.field) ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
  }

  private hasRowAfter(field: string): boolean {
    if (this.problem.length > 0) { return true; }
    if (field === 'preference' && this.item(DESKTOP_TEXT_SIZE.field) !== undefined) { return true; }
    if (!this.expanded) { return false; }
    const fields: string[] = THEME_DETAIL_FIELDS;
    for (let i = fields.indexOf(field) + 1; i < fields.length; i++) {
      if (this.item(fields[i]) !== undefined) { return true; }
    }
    return false;
  }

  build() {
    // E2 D-M1：块根不再叠加间距，行与行靠各自 16/0 内距成 32（AppearanceRow.module.css:4-8 .group）。
    Column({ space: 0 }) {
      if (this.item('preference') !== undefined) {
        Column({ space: 8 }) {
          Text(this.copy().appearanceTitle).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
          // AppearanceRow.module.css 按容器宽度切换，359px 及以下纵排。复用同一组按钮以保留焦点。
          GridRow({
            columns: { xs: 1, sm: 3 },
            breakpoints: { value: ['360vp'], reference: BreakpointsReference.ComponentSize },
            gutter: { x: 8, y: 8 }
          }) {
            GridCol({ span: 1 }) {
              this.AppearanceOption('light', $r('app.media.dsh_theme_light_outline'))
            }
            GridCol({ span: 1 }) {
              this.AppearanceOption('dark', $r('app.media.dsh_theme_dark_outline'))
            }
            GridCol({ span: 1 }) {
              this.AppearanceOption('system', $r('app.media.dsh_theme_followsystem_outline'))
            }
          }.width('100%').key('desktopThemeAppearance')
        // E2 D-M1：外观组 16/0 上下内距 + 组底 0.5 border-l2（AppearanceRow.module.css:3-11 .group）。
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 16, bottom: 16 })
          .border({ width: { bottom: this.hasRowAfter('preference') ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
      }
      if (this.item(DESKTOP_TEXT_SIZE.field) !== undefined) {
        this.SizeRow(DESKTOP_TEXT_SIZE)
      }
      if (this.expanded) {
        /*
         * 字体行直接在这里构造（不再过 `FamilyRow(field)` 那个 builder）：
         * 文案在 build() 作用域里现取，语言一变就是普通的 @Prop 更新；
         * 组件位置 / 分支都不变，所以不会重新挂载，输入框草稿与 IME 会话保留。
         */
        if (this.item('textFontFamily') !== undefined) {
          DesktopFontFamilyRow({ current: this.pendingText('textFontFamily'),
            locked: !this.canWrite('textFontFamily'), field: 'textFontFamily', divider: this.hasRowAfter('textFontFamily'),
            label: this.copy().textFamilyTitle, hint: this.copy().textFamilyDescription,
            placeholder: this.copy().familyPlaceholder,
            generation: SessionHub.shared().settingWriteGeneration(),
            seedGeneration: this.draftGeneration.get('textFontFamily') ?? -1,
            confirmed: this.pending.get('textFontFamily') === undefined,
            draftSeed: this.drafts.get('textFontFamily') ?? '',
            hasDraftSeed: this.drafts.has('textFontFamily') &&
              this.draftGeneration.get('textFontFamily') === SessionHub.shared().settingWriteGeneration(),
            onCommit: (value: string, generation: number): void => {
              this.commitDraft('textFontFamily', value, generation);
            },
            onDraft: (value: string, generation: number): void => {
              this.noteDraft('textFontFamily', value, generation);
            },
            onDraftClear: (generation: number): void => {
              this.clearDraft('textFontFamily', generation);
            },
            onGenerationFocusReset: (generation: number): void => {
              this.notifyFontFocusReset('textFontFamily', generation);
            } })
        }
        if (this.item('codeFontFamily') !== undefined) {
          DesktopFontFamilyRow({ current: this.pendingText('codeFontFamily'),
            locked: !this.canWrite('codeFontFamily'), field: 'codeFontFamily', divider: this.hasRowAfter('codeFontFamily'),
            label: this.copy().codeFamilyTitle, hint: this.copy().codeFamilyDescription,
            placeholder: this.copy().familyPlaceholder,
            generation: SessionHub.shared().settingWriteGeneration(),
            seedGeneration: this.draftGeneration.get('codeFontFamily') ?? -1,
            confirmed: this.pending.get('codeFontFamily') === undefined,
            draftSeed: this.drafts.get('codeFontFamily') ?? '',
            hasDraftSeed: this.drafts.has('codeFontFamily') &&
              this.draftGeneration.get('codeFontFamily') === SessionHub.shared().settingWriteGeneration(),
            onCommit: (value: string, generation: number): void => {
              this.commitDraft('codeFontFamily', value, generation);
            },
            onDraft: (value: string, generation: number): void => {
              this.noteDraft('codeFontFamily', value, generation);
            },
            onDraftClear: (generation: number): void => {
              this.clearDraft('codeFontFamily', generation);
            },
            onGenerationFocusReset: (generation: number): void => {
              this.notifyFontFocusReset('codeFontFamily', generation);
            } })
        }
        if (this.item(DESKTOP_CODE_SIZE.field) !== undefined) {
          this.SizeRow(DESKTOP_CODE_SIZE)
        }
        if (this.item('terminalFontFamily') !== undefined) {
          DesktopFontFamilyRow({ current: this.pendingText('terminalFontFamily'),
            locked: !this.canWrite('terminalFontFamily'), field: 'terminalFontFamily', divider: this.hasRowAfter('terminalFontFamily'),
            label: this.copy().terminalFamilyTitle, hint: this.copy().terminalFamilyDescription,
            placeholder: this.copy().familyPlaceholder,
            generation: SessionHub.shared().settingWriteGeneration(),
            seedGeneration: this.draftGeneration.get('terminalFontFamily') ?? -1,
            confirmed: this.pending.get('terminalFontFamily') === undefined,
            draftSeed: this.drafts.get('terminalFontFamily') ?? '',
            hasDraftSeed: this.drafts.has('terminalFontFamily') &&
              this.draftGeneration.get('terminalFontFamily') === SessionHub.shared().settingWriteGeneration(),
            onCommit: (value: string, generation: number): void => {
              this.commitDraft('terminalFontFamily', value, generation);
            },
            onDraft: (value: string, generation: number): void => {
              this.noteDraft('terminalFontFamily', value, generation);
            },
            onDraftClear: (generation: number): void => {
              this.clearDraft('terminalFontFamily', generation);
            },
            onGenerationFocusReset: (generation: number): void => {
              this.notifyFontFocusReset('terminalFontFamily', generation);
            } })
        }
        if (this.item(DESKTOP_TERMINAL_SIZE.field) !== undefined) {
          this.SizeRow(DESKTOP_TERMINAL_SIZE)
        }
      }
      if (this.problem) {
        // E2 D-M1：错误行补上下内距，避免贴住卡片边（AppearanceRow.module.css:4-8 .group 的 16/0 同档）。
        Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).padding({ top: 8, bottom: 16 })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}

const THEME_DETAIL_FIELDS: string[] = ['textFontFamily', 'codeFontFamily', DESKTOP_CODE_SIZE.field,
  'terminalFontFamily', DESKTOP_TERMINAL_SIZE.field];
