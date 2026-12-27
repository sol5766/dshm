import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { ColorMetrics, LengthMetrics, window } from '@kit.ArkUI';
import { dialogMaterial } from 'platform';
import { DesktopShortcut, desktopShortcutEqual, desktopShortcutFromEvent, desktopShortcutIsChord, desktopShortcutIssue,
  desktopShortcutLabels, desktopShortcutOverlaps, desktopShortcutRows, DesktopShortcutSaveStatus, EMPTY_DESKTOP_SHORTCUT,
  readDesktopShortcuts, saveDesktopShortcuts } from './DesktopShortcuts';
import type { DesktopShortcutKey, DesktopShortcutOverride, DesktopShortcutRow, DesktopShortcutSettings } from './DesktopShortcuts';
import { desktopFontShortcutRows, desktopFontSizeReserved } from './DesktopFontShortcutKey';
import { DesktopShortcutRecording, DesktopShortcutRecordingStatus, desktopShortcutPlainEscape,
  desktopShortcutRecordingModifier } from './DesktopShortcutRecording';
import type { DesktopShortcutRecordingResult } from './DesktopShortcutRecording';
import { DesktopShortcutChordTracker } from './DesktopShortcutChordTracker';
import { desktopShortcutDisplayLabel, desktopShortcutText } from './DesktopShortcutReferenceCopy';
import {
  DESKTOP_SHORTCUT_GROUP_APPLICATION, DESKTOP_SHORTCUT_GROUP_ORDER, desktopShortcutReferenceEntries,
  desktopShortcutReferenceSearchKeys
} from './DesktopShortcutReferenceModel';
import type { DesktopShortcutReferenceEntry } from './DesktopShortcutReferenceModel';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type {
  DesktopPluginComponentSearch, DesktopPluginComponentSearchFactory, DesktopPluginComponentSearchKeys
} from './DesktopPluginComponentSearch';
import { Fs, Lh, Radius } from 'appstate';
import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { observeDesktopHoverPointer, releaseDesktopHoverPointer } from './DesktopHoverPointer';

/**
 * R513：WebUI 录制器 `:focus-visible` 为 1px solid 品牌色 + `outline-offset: 2`（外扩），
 * 与共享 2px 内缩焦点环不同；组件专属几何只在此缓存一份不可变对象。
 */
let cachedShortcutRecorderFocusBox: FocusBoxStyle | undefined = undefined;

function shortcutRecorderFocusBox(): FocusBoxStyle {
  if (cachedShortcutRecorderFocusBox !== undefined) { return cachedShortcutRecorderFocusBox; }
  cachedShortcutRecorderFocusBox = {
    strokeWidth: LengthMetrics.vp(1),
    strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary')),
    margin: LengthMetrics.vp(2)
  };
  return cachedShortcutRecorderFocusBox;
}

@Component
struct DesktopShortcutReference {
  @Prop @Watch('localeChanged') locale: string = 'en';
  @Prop ownerName: string = '';
  onClose: () => void = () => {};
  onChanged: () => void = () => {};
  @State private rows: DesktopShortcutRow[] = [];
  @State private entries: DesktopShortcutReferenceEntry[] = [];
  @State private visible: DesktopShortcutReferenceEntry[] = [];
  @State private query: string = '';
  @State private closeHover: boolean = false;
  @State private clearHover: boolean = false;
  @State private hoverCapable: boolean = false;
  @State private hoveredEditableRowId: string = '';
  @State private focusedEditRowId: string = '';
  @State private searchPending: boolean = false;
  @State private editing: string = '';
  @State private feedback: ResourceStr = '';
  @State private failed: boolean = false;
  @State private busy: boolean = false;
  @State private resetReview?: DesktopShortcutSettings = undefined;
  @State private count: number = 0;
  @State private readable: boolean = true;
  @State private preview: string[] = [];
  /** 当前预览是否为双主键（决定按钮文本里两枚主键是否贴在一起）。 */
  private previewPair: boolean = false;
  @State private needsReview: boolean = false;
  @State private retryBinding?: DesktopShortcutKey = undefined;
  private prefs: DesktopShortcutSettings = { overrides: [], raw: '', problem: '' };
  private pending: DesktopShortcutKey = EMPTY_DESKTOP_SHORTCUT;
  private active: boolean = false;
  private searchIndex?: DesktopPluginComponentSearch = undefined;
  private indexEntries?: DesktopShortcutReferenceEntry[] = undefined;
  private searchRevision: number = 0;
  private focusTimer: number = -1;
  private announcedFeedback: string = '';
  private announcedEmpty: boolean = false;
  private recording: DesktopShortcutRecording = new DesktopShortcutRecording();
  /** 独立轨迹：只用来识别"对话自己的组合键"以自我关闭，与录制器互不干扰。 */
  private chords: DesktopShortcutChordTracker = new DesktopShortcutChordTracker();
  private ownerWindows: window.Window[] = [];
  private readonly onHoverPointer = (hover: boolean): void => {
    this.hoverCapable = hover;
    if (!hover) { this.hoveredEditableRowId = ''; }
  };
  private readonly ownerWindowEvent = (event: window.WindowEventType): void => {
    if (event === window.WindowEventType.WINDOW_INACTIVE || event === window.WindowEventType.WINDOW_HIDDEN ||
      event === window.WindowEventType.WINDOW_DESTROYED) {
      // 所属窗口真正失焦：只清未提交录制，不碰已持久化的绑定与已提交草稿。
      this.discardHeldShortcut(this.editing);
      this.hoveredEditableRowId = '';
    }
  };

  aboutToAppear(): void {
    this.active = true;
    observeDesktopHoverPointer(this.onHoverPointer);
    this.reload();
    if (this.prefs.problem) { this.report(this.prefs.problem, true); }
  }

  aboutToDisappear(): void {
    this.active = false;
    releaseDesktopHoverPointer(this.onHoverPointer);
    this.hoveredEditableRowId = '';
    this.focusedEditRowId = '';
    clearTimeout(this.focusTimer);
    this.focusTimer = -1;
    this.resetReview = undefined;
    this.recording.reset();
    this.chords.reset();
    this.detachOwnerWindow();
  }

  private text(key: string, argument: string = ''): string {
    return desktopShortcutText(this.locale, key, argument);
  }

  private reload(): void {
    this.prefs = readDesktopShortcuts(this.getUIContext().getHostContext());
    this.readable = this.prefs.problem.length === 0;
    this.rows = desktopShortcutRows(this.prefs.overrides);
    this.count = this.prefs.overrides.length;
    this.rebuild();
  }

  /** Labels and the index both change with the locale, so rebuild the whole projection. */
  private localeChanged(): void {
    if (this.active) { this.rebuild(); }
  }

  private rebuild(): void {
    this.entries = desktopShortcutReferenceEntries(this.rows, this.locale);
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.searchPending = false;
    this.announcedEmpty = false;
    if (!this.query.trim()) {
      this.visible = this.entries;
      return;
    }
    this.resolveQuery();
  }

  /** WebUI `role="status"`：状态/错误反馈用 polite 动态事件播报，同一签名只播一次。 */
  private announce(message: string): void {
    if (message.length === 0) { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private clearFeedback(): void {
    this.feedback = '';
    this.announcedFeedback = '';
  }

  private report(message: ResourceStr, error: boolean): void {
    this.feedback = message;
    this.failed = error;
    const text: string = typeof message === 'string' ? message : '';
    const signature: string = (error ? '1' : '0') + ':' + text;
    if (text.length === 0 || signature === this.announcedFeedback) { return; }
    this.announcedFeedback = signature;
    setTimeout((): void => {
      if (!this.active) { return; }
      const current: string = typeof this.feedback === 'string' ? this.feedback : '';
      if ((this.failed ? '1' : '0') + ':' + current !== signature) { return; }
      this.announce(current);
    }, 0);
  }

  private syncEmptyAnnouncement(): void {
    if (this.visible.length === 0 && !this.searchPending && this.query.trim().length > 0) {
      if (!this.announcedEmpty) {
        this.announcedEmpty = true;
        this.announce(this.text('empty'));
      }
      return;
    }
    this.announcedEmpty = false;
  }

  private grouped(group: string): DesktopShortcutReferenceEntry[] {
    return this.visible.filter((entry: DesktopShortcutReferenceEntry): boolean => entry.group === group);
  }

  private changeQuery(value: string): void {
    if (value === this.query) { return; }
    this.stopRecording();
    this.query = value;
    this.announcedEmpty = false;
    if (!value.trim()) {
      this.searchRevision++;
      this.searchPending = false;
      this.visible = this.entries;
      return;
    }
    this.resolveQuery();
  }

  /**
   * Wait for the bundled index instead of filtering with a second algorithm.
   * The revision and the entries identity keep a late load or an old
   * locale/binding snapshot from overwriting newer results.
   */
  private resolveQuery(): void {
    const revision = ++this.searchRevision;
    const entries = this.entries;
    const query = this.query;
    if (this.searchIndex !== undefined && this.indexEntries === entries) {
      this.applyMatches(this.searchIndex, entries, query);
      return;
    }
    this.visible = [];
    this.searchPending = true;
    loadDesktopPluginComponentSearch().then((create: DesktopPluginComponentSearchFactory): void => {
      if (!this.active || revision !== this.searchRevision || entries !== this.entries) { return; }
      const index = create(entries.map((entry: DesktopShortcutReferenceEntry): DesktopPluginComponentSearchKeys =>
        desktopShortcutReferenceSearchKeys(entry)));
      this.searchIndex = index;
      this.indexEntries = entries;
      this.applyMatches(index, entries, this.query);
    }).catch((): void => {
      if (!this.active || revision !== this.searchRevision) { return; }
      this.searchPending = false;
      this.visible = [];
      this.syncEmptyAnnouncement();
    });
  }

  private applyMatches(index: DesktopPluginComponentSearch, entries: DesktopShortcutReferenceEntry[],
    query: string): void {
    this.searchPending = false;
    if (!query.trim()) {
      this.visible = entries;
      this.announcedEmpty = false;
      return;
    }
    this.visible = index(query).map((position: number): DesktopShortcutReferenceEntry => entries[position]);
    this.syncEmptyAnnouncement();
  }

  private focusSearch(): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout((): void => {
      if (this.active) { this.getUIContext().getFocusController().requestFocus('desktopShortcutSearch'); }
    }, 30);
  }

  /**
   * WebUI closeEditor()（Reference.tsx:99-104）退出编辑态后把焦点交给 role=dialog 容器本身，
   * 不是行编辑钮；自动焦点不画环（Reference.module.css:65 .dialog:focus outline none）。
   * 重置确认关闭后（cancelReset / resetAll 结束）焦点回到触发钮 resetAll，禁用时退回弹层标题。
   * R529：根 Column 是 Scope，requestFocus 会下沉到子焦点（实测落到行编辑钮），
   * 因此容器回焦落在标题 Text 这一真实非 Scope 叶子上；tabIndex(-1) 不增加 Tab 停靠。
   * 异步一拍避开本轮重新渲染；已关闭、已进入新一轮录制或确认态时不抢焦。
   */
  private restoreFocusAfterEditor(resetTrigger: boolean): void {
    setTimeout((): void => {
      if (!this.active || this.editing.length > 0 || this.resetReview !== undefined) { return; }
      const target: string = resetTrigger && this.canResetAll() ? 'desktopShortcutResetAll' : 'desktopShortcutFocusAnchor';
      try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
    }, 0);
  }

  /** Clear returns to the canonical order and puts focus back in the field. */
  private clearSearch(): void {
    if (this.query.length === 0) { return; }
    this.stopRecording();
    this.query = '';
    this.searchRevision++;
    this.searchPending = false;
    this.announcedEmpty = false;
    this.visible = this.entries;
    this.focusSearch();
  }

  private startRecording(id: string): void {
    this.stopRecording();
    // 录音开始时清掉 ref 轨迹，避免残留的按住键把首次录制误判成自我关闭。
    this.chords.reset();
    this.editing = id;
    this.clearFeedback();
    this.attachOwnerWindow();
  }

  private stopRecording(): void {
    this.recording.reset();
    this.detachOwnerWindow();
    this.editing = '';
    this.pending = EMPTY_DESKTOP_SHORTCUT;
    this.preview = [];
    this.needsReview = false;
    this.retryBinding = undefined;
  }

  /** 同步挂载所属窗口监听；浮层对话同时观察父窗口与自身窗口，避免漏掉真失焦。 */
  private attachOwnerWindow(): void {
    if (this.ownerWindows.length > 0) { return; }
    const names: string[] = [];
    if (this.ownerName.length > 0) { names.push(this.ownerName); }
    try {
      const current = this.getUIContext().getWindowName();
      if (current !== undefined && current.length > 0 && !names.includes(current)) { names.push(current); }
    } catch (_) {}
    for (const name of names) {
      try {
        const owner = window.findWindow(name);
        owner.on('windowEvent', this.ownerWindowEvent);
        this.ownerWindows.push(owner);
      } catch (_) {}
    }
  }

  private detachOwnerWindow(): void {
    if (this.ownerWindows.length === 0) { return; }
    const owners = this.ownerWindows;
    this.ownerWindows = [];
    for (const owner of owners) {
      try { owner.off('windowEvent', this.ownerWindowEvent); } catch (_) {}
    }
  }

  private discardHeldShortcut(id: string): void {
    if (this.editing !== id) { return; }
    this.recording.reset();
    if (this.pending.code === 0) { return; }
    this.pending = EMPTY_DESKTOP_SHORTCUT;
    this.preview = [];
  }

  private recorderKey(event: KeyEvent, row: DesktopShortcutRow): boolean {
    if (this.busy || this.editing !== row.id || !this.recording.acceptsDevice(event.deviceId)) { return true; }
    if (event.keyCode === KeyCode.KEYCODE_TAB) {
      if (event.type === KeyType.Down) { this.discardHeldShortcut(row.id); }
      return false;
    }
    if (event.type === KeyType.Down && desktopShortcutPlainEscape(event)) {
      this.stopRecording();
      this.clearFeedback();
      this.restoreFocusAfterEditor(false);
      return true;
    }
    if (this.needsReview || !this.readable) { return true; }
    const code = event.keyCode;
    if (event.type === KeyType.Up) {
      this.applyRecording(row.id, this.recording.up(event.deviceId, code));
      return true;
    }
    if (event.type !== KeyType.Down) { return true; }
    if (desktopShortcutRecordingModifier(code)) {
      this.applyRecording(row.id, this.recording.down(event.deviceId, code));
      return true;
    }
    const binding = desktopShortcutFromEvent(event);
    const issue: ResourceStr = event.metaKey === 1 ?
      $r('app.string.desktop_account_r14_shortcut_meta_key_issue') : desktopShortcutIssue(binding);
    const result = this.recording.down(event.deviceId, code, issue ? undefined : binding);
    this.applyRecording(row.id, result);
    if (issue && result.status !== DesktopShortcutRecordingStatus.MULTIPLE) { this.report(issue, true); }
    return true;
  }

  private applyRecording(id: string, result: DesktopShortcutRecordingResult): void {
    if (result.status === DesktopShortcutRecordingStatus.NONE) { return; }
    if (result.status === DesktopShortcutRecordingStatus.MULTIPLE) {
      this.pending = EMPTY_DESKTOP_SHORTCUT;
      this.preview = [];
      this.report($r('app.string.desktop_account_r14_shortcut_max_two_keys'), true);
      return;
    }
    if (result.status === DesktopShortcutRecordingStatus.CLEAR) {
      this.pending = EMPTY_DESKTOP_SHORTCUT;
      this.preview = [];
      return;
    }
    const value = result.binding;
    if (value === undefined) { return; }
    if (result.status === DesktopShortcutRecordingStatus.COMMIT) {
      this.pending = EMPTY_DESKTOP_SHORTCUT;
      this.saveRecordedBinding(id, value);
      return;
    }
    this.retryBinding = undefined;
    this.pending = value;
    this.preview = desktopShortcutLabels(value);
    this.previewPair = desktopShortcutIsChord(value);
    this.clearFeedback();
  }

  private saveRow(id: string, key?: DesktopShortcutKey): void {
    if (this.busy || this.needsReview || this.editing !== id || !this.readable) { return; }
    const next = this.prefs.overrides.filter((item: DesktopShortcutOverride): boolean => item.id !== id);
    if (key !== undefined) { next.push({ id: id, binding: key }); }
    this.persist(next, false, key !== undefined && key.code !== 0 ? key : undefined);
  }

  private saveRecordedBinding(id: string, value: DesktopShortcutKey): void {
    if (this.busy || this.needsReview || !this.readable || this.editing !== id) { return; }
    this.retryBinding = undefined;
    this.preview = desktopShortcutLabels(value);
    this.previewPair = desktopShortcutIsChord(value);
    // 字号固定键优先：不允许自定义抢占，录制结果直接判冲突。
    if (desktopFontSizeReserved(value)) {
      const fonts = desktopFontShortcutRows(this.locale);
      this.report(this.text('conflict', fonts[value.code === KeyCode.KEYCODE_MINUS ? 1 : 0].label), true);
      return;
    }
    const conflicts = this.rows.filter((other: DesktopShortcutRow): boolean =>
      other.id !== id && !other.occupiedBy && desktopShortcutOverlaps(other.binding, value));
    if (conflicts.length > 0) {
      const labels = conflicts.map((other: DesktopShortcutRow): string =>
        desktopShortcutDisplayLabel(this.locale, other.id, other.label)).join(', ');
      this.report(this.text('conflict', labels), true);
    } else { this.saveRow(id, value); }
  }

  private reviewLatest(): void {
    if (this.needsReview && this.readable && !this.busy) {
      this.needsReview = false;
      this.clearFeedback();
    }
  }

  private retrySave(id: string): void {
    const binding = this.retryBinding;
    if (binding !== undefined) { this.saveRecordedBinding(id, binding); }
  }

  private canResetAll(): boolean {
    return this.count > 0 && !this.busy && this.readable;
  }

  private openResetConfirmation(): void {
    if (!this.active || !this.canResetAll()) { return; }
    this.stopRecording();
    this.clearFeedback();
    this.resetReview = this.prefs;
  }

  private async persist(next: DesktopShortcutOverride[], reset: boolean = false,
    recorded?: DesktopShortcutKey): Promise<void> {
    const reviewed = reset ? this.resetReview : this.prefs;
    if (!this.active || this.busy || !this.readable || reviewed === undefined || reviewed.problem) { return; }
    this.busy = true;
    if (recorded === undefined) { this.preview = []; }
    const result = await saveDesktopShortcuts(this.getUIContext().getHostContext(), reviewed, next);
    if (result.status === DesktopShortcutSaveStatus.SAVED) { this.onChanged(); }
    if (!this.active) { return; }
    this.reload();
    this.busy = false;
    if (result.status === DesktopShortcutSaveStatus.SAVED) {
      this.stopRecording();
      this.resetReview = undefined;
      this.report(this.text(reset ? 'reset-saved' : 'saved'), false);
      this.restoreFocusAfterEditor(reset);
    } else {
      this.retryBinding = recorded;
      const stale = result.status === DesktopShortcutSaveStatus.STALE || (this.readable && this.prefs.raw !== reviewed.raw);
      if (reset && stale) { this.resetReview = undefined; }
      this.needsReview = stale && this.editing.length > 0;
      this.report(stale ? this.text('stale') : result.problem, true);
      if (reset && this.resetReview === undefined) { this.restoreFocusAfterEditor(true); }
    }
  }

  private dismiss(): void {
    if (this.busy) { return; }
    if (this.resetReview !== undefined) {
      this.resetReview = undefined;
      this.restoreFocusAfterEditor(true);
    } else if (this.editing) {
      this.stopRecording();
      this.restoreFocusAfterEditor(false);
    } else { this.onClose(); }
  }

  private referenceKey(event: KeyEvent): boolean {
    // 无修饰 Escape 与 WebUI Modal 一致：确认态先退确认、录制中先退出录制、否则关闭速查；busy 时不关闭。
    if (desktopDialogEscapeClose(event, (): void => { this.dismiss(); })) { return true; }
    // 录制中由录制器独占按键，独立轨迹不参与，避免与录制互相串味。
    if (this.editing.length > 0) { return false; }
    // 打开速查的绑定；被占用（与其它命令冲突）的绑定不生效，也不参与关闭。
    const opener = this.rows.find((row: DesktopShortcutRow): boolean => row.id === DesktopShortcut.REFERENCE);
    if (event.type === KeyType.Down) {
      // 先让轨迹记下按下。双主键在第二枚主键按下时已经完整：上游 registry 也是在完整组合
      // 到达时关闭当前速查，所以这里同步比对；单主键仍在松开时判定，时机不变。
      const chord: DesktopShortcutKey = this.chords.keyFor(event);
      if (opener !== undefined && !opener.occupiedBy && desktopShortcutIsChord(opener.binding) &&
        desktopShortcutEqual(opener.binding, chord)) {
        event.stopPropagation();
        this.dismiss();
        return true;
      }
      return false;
    }
    if (event.type !== KeyType.Up) { return false; }
    // 松开事件释放物理轨迹，单键保持原有事件的修饰位。
    this.chords.keyFor(event);
    const key: DesktopShortcutKey = desktopShortcutFromEvent(event);
    if (key.code === 0) { return false; }
    if (opener !== undefined && !opener.occupiedBy && !desktopShortcutIsChord(opener.binding) &&
      desktopShortcutEqual(opener.binding, key)) {
      this.dismiss();
      return true;
    }
    return false;
  }

  @Builder
  private Keys(keys: string[], combine: boolean = true, pair: boolean = false, capsule: boolean = true) {
    Row({ space: 3 }) {
      ForEach(keys, (key: string, index: number): void => {
        // 双主键：最后一枚主键紧贴前一枚，其余修饰键仍用 + 连接。
        if (combine && index > 0 && !(pair && index === keys.length - 1)) {
          // E2 D-H3：分隔符退回纯文本 12/16（ShortcutKeys.module.css:30 .separator）。
          Text('+').fontSize(Fs.CAPTION).lineHeight(16)
            .fontColor(capsule ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))
        }
        // E2 D-H3：内层键无盒子，字 12/16（ShortcutKeys.module.css:12-18 .key）。
        Text(key).fontSize(Fs.CAPTION).lineHeight(16)
          .fontColor(capsule ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))
      }, (key: string): string => key)
    // Reference.module.css 的固定行只显示键名，可编辑行使用整组键帽。
    }.height(26).padding(capsule ? { left: 12, right: 12 } : 0).borderRadius(capsule ? 10 : 0)
      .backgroundColor(capsule ? $r('app.color.composer_selector_fill') : Color.Transparent)
  }

  /** 录制按钮上的文本：双主键贴在一起（Ctrl+AB），单键保持 Ctrl+A。 */
  private previewText(): string {
    if (this.preview.length === 0 || !this.previewPair) { return this.preview.join('+'); }
    const head: string = this.preview.slice(0, this.preview.length - 1).join('+');
    const last: string = this.preview[this.preview.length - 1];
    return head.length > 0 ? head + last : last;
  }

  private conflictOwner(row: DesktopShortcutRow): string {
    if (desktopFontSizeReserved(row.binding)) {
      const fonts = desktopFontShortcutRows(this.locale);
      return fonts[row.binding.code === KeyCode.KEYCODE_MINUS ? 1 : 0].label;
    }
    const owner = this.rows.find((other: DesktopShortcutRow): boolean => other.id !== row.id &&
      other.label === row.occupiedBy && desktopShortcutOverlaps(other.binding, row.binding));
    return owner === undefined ? row.occupiedBy : desktopShortcutDisplayLabel(this.locale, owner.id, owner.label);
  }

  private setEditableRowHover(id: string, hovered: boolean): void {
    if (hovered) {
      this.hoverCapable = true;
      this.hoveredEditableRowId = id;
    } else if (this.hoveredEditableRowId === id) {
      this.hoveredEditableRowId = '';
    }
  }

  @Builder
  private EditableRow(row: DesktopShortcutRow, label: string) {
    Column() {
      Row({ space: 8 }) {
        // E2 D-H2：命令名 13/18（Reference.module.css:179-188 .row 的 font-size/line-height）。
        Text(label).fontSize(Fs.COMPACT).lineHeight(18).layoutWeight(1)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.editing === row.id) {
          // E2 D-M7：清除 / 复位与录制器同排、间距 8（Reference.module.css:214 .inlineControls gap:8），
          // 动作字 12 号 tertiary（:215 .inlineAction 12/18 tertiary）。
          Row({ space: 8 }) {
            Button(this.text('reset'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.CAPTION)
              .fontColor($r('app.color.desktop_surface_label_tertiary'))
              .enabled(!this.busy && !this.needsReview && this.readable && row.modified)
              .key('desktopShortcutRestore').focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.saveRow(row.id); }).hoverEffect(HoverEffect.None).borderRadius(Radius.M).height(28)
            Button(this.text('clear'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.CAPTION)
              .fontColor($r('app.color.desktop_surface_label_tertiary'))
              .enabled(!this.busy && !this.needsReview && this.readable && row.binding.code !== 0)
              .key('desktopShortcutRemove').focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.saveRow(row.id, EMPTY_DESKTOP_SHORTCUT); }).hoverEffect(HoverEffect.None).borderRadius(Radius.M).height(28).visibility(row.binding.code !== 0 ? Visibility.Visible : Visibility.None)
            // E2 D-M7：录制器是 96 / 26 高 / r10 / 0.5 描边盒、12 号 secondary、模块底
            // （Reference.module.css:216 .recorder：min-width 96 / height 26 / padding 3 14 / border 0.5 l4 / radius 10 / bg module-platform）。
            Button(this.preview.length > 0 && !this.failed ? this.previewText() : this.text('record'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopShortcutRecorder')
              .accessibilityDescription(this.text('record-help'))
              .constraintSize({ minWidth: 96 }).height(26).padding({ left: this.preview.length > 0 && !this.failed ? 0 : 14, right: this.preview.length > 0 && !this.failed ? 0 : 14 })
              .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_secondary'))
              .backgroundColor(this.preview.length > 0 && !this.failed ? Color.Transparent : $r('app.color.composer_selector_fill'))
              .border({ width: this.failed ? 1 : 0.5, color: this.failed ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })
              .borderRadius(10)
              .defaultFocus(true).opacity(this.busy ? 0.45 : 1).focusBox(shortcutRecorderFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None).onAppear((): void => {
                setTimeout((): void => {
                  if (this.active && this.editing === row.id) {
                    this.getUIContext().getFocusController().requestFocus('desktopShortcutRecorder');
                  }
                }, 0);
              })
              .onBlur((): void => { this.discardHeldShortcut(row.id); })
              .onKeyPreIme((event: KeyEvent): boolean => this.recorderKey(event, row))
          }
        } else {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_shortcut_edit')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
              .opacity(!this.hoverCapable || this.hoveredEditableRowId === row.id || this.focusedEditRowId === row.id ? 1 : 0)
          }.key(`desktopShortcutEdit-${row.id}`).width(20).height(26).padding(0).borderRadius(Radius.S)
            .accessibilityText(this.text('edit-label', label)).enabled(!this.busy && this.readable)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onFocus((): void => { this.focusedEditRowId = row.id; })
            .onBlur((): void => {
              if (this.focusedEditRowId === row.id) { this.focusedEditRowId = ''; }
            })
            .onDisAppear((): void => {
              if (this.focusedEditRowId === row.id) { this.focusedEditRowId = ''; }
            })
            .onClick((): void => this.startRecording(row.id)).hoverEffect(HoverEffect.None)
          if (row.occupiedBy || row.binding.code === 0) {
            // E2 D-M6：「未绑定 / 冲突」是 26 高 r10 药丸、字 tertiary（Reference.module.css:211 .unbound）。
            Text(row.occupiedBy ? this.text('conflict', this.conflictOwner(row)) : this.text('unbound'))
              .fontSize(Fs.CAPTION).lineHeight(14).fontColor($r('app.color.desktop_surface_label_tertiary'))
              .padding({ left: 16, right: 16, top: 6, bottom: 6 }).borderRadius(10)
              .backgroundColor($r('app.color.composer_selector_fill'))
          } else {
            this.Keys(desktopShortcutLabels(row.binding), true, desktopShortcutIsChord(row.binding))
          }
        }
      // E2 D-H2：行 42 高（min-height）、8 内距、r12（Reference.module.css:179-188 .row）。
      }.width('100%').constraintSize({ minHeight: 42 }).padding(8).borderRadius(Radius.M)
        .backgroundColor(this.hoveredEditableRowId === row.id && this.editing !== row.id && !this.busy && this.readable ?
          $r('app.color.desktop_surface_hover') : Color.Transparent).hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => { this.setEditableRowHover(row.id, hovered); })
        .onDisAppear((): void => { this.setEditableRowHover(row.id, false); })
        .onClick((): void => { if (this.editing !== row.id && !this.busy && this.readable) { this.startRecording(row.id); } })
      if (this.editing === row.id) {
        // E2 D-M7 / D-M8：录制说明 12/18 tertiary（Reference.module.css:192 .hint 12/18 tertiary）。
        Text(this.text('record-help')).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary')).width(1).height(1).opacity(0)
          .accessibilityLevel('no')
          .width('100%')
        if (this.needsReview) {
          Button(this.text('review'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopShortcutReviewLatest').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_tertiary'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(!this.busy && this.readable)
            .onClick((): void => this.reviewLatest()).hoverEffect(HoverEffect.None).borderRadius(Radius.M).height(28).alignSelf(ItemAlign.End)
        } else if (this.retryBinding !== undefined) {
          Button(this.text('retry-save'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopShortcutRetrySave').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_tertiary'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(!this.busy && this.readable)
            .onClick((): void => this.retrySave(row.id)).hoverEffect(HoverEffect.None).borderRadius(Radius.M).height(28).alignSelf(ItemAlign.End)
        }
      }
    }.width('100%')
  }

  @Builder
  private FixedEntry(entry: DesktopShortcutReferenceEntry) {
    Row() {
      // E2 D-H2：固定行与可编辑行同值（Reference.module.css:179-188 .row）。
      Text(entry.label).fontSize(Fs.COMPACT).lineHeight(18)
        .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      this.Keys(entry.keys, entry.combine, entry.pair, false)
    }.width('100%').constraintSize({ minHeight: 42 }).padding(8).borderRadius(Radius.M)
  }

  @Builder
  private RowEntry(entry: DesktopShortcutReferenceEntry) {
    if (entry.row !== undefined) {
      this.EditableRow(entry.row, entry.label)
    } else {
      this.FixedEntry(entry)
    }
  }

  @Builder
  private Confirmation() {
    Text(this.text('reset-title')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).padding({ bottom: 12 })
    Text(this.text('reset-description')).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_secondary'))
    Row({ space: 8 }) {
      Blank().layoutWeight(1)
      // WebUI Reference.tsx:222-227：取消是默认 ghost（data-modal-autofocus），重置是 primary。
      DesktopDialogButton({
        label: this.text('cancel'), variant: DesktopDialogButtonVariant.GHOST, isDisabled: this.busy,
        buttonKey: 'desktopShortcutCancelReset', takeDefaultFocus: true, activate: (): void => { this.dismiss(); }
      })
      DesktopDialogButton({
        label: this.text('reset'), variant: DesktopDialogButtonVariant.PRIMARY,
        isDisabled: this.busy || !this.readable, buttonKey: 'desktopShortcutConfirmReset',
        activate: (): void => { this.persist([], true); }
      })
    }.width('100%').padding({ top: 16 })
  }

  build() {
    // E2 D-M5：各段自带内距，列间距归 0（Reference.module.css:67-152 header/searchRow/list/footer 相接）。
    Column({ space: 0 }) {
      if (this.resetReview !== undefined) {
        // E2 D-M5：确认态仍是整层 20/18 内距（Reference.module.css:54-63 .dialog）。
        Column({ space: 10 }) { this.Confirmation() }.width('100%')
          .padding({ left: 20, right: 20, top: 18, bottom: 12 })
      } else {
        Stack({ alignContent: Alignment.TopEnd }) {
          Text(this.text('title')).id('desktopShortcutFocusAnchor').fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(500)
            .fontColor($r('app.color.desktop_surface_label_primary'))
            .width('100%').padding({ left: 24, right: 54, top: 22 })
            .focusable(true).tabIndex(-1).focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).supportSvg2(true).width(14).height(14)
              .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
          }.key('desktopShortcutClose').width(28).height(28).padding(0).borderRadius(DESKTOP_RADIUS_PANEL)
            .backgroundColor(this.closeHover ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText(this.text('close')).focusBox(desktopFocusBox()).focusOnTouch(false)
            .hoverEffect(HoverEffect.None)
            .onHover((isHover: boolean): void => { this.closeHover = isHover; })
            .enabled(!this.busy).onClick((): void => this.dismiss())
            .margin({ top: 20, right: 14 })
        }.width('100%').height(46)
        Column() {
          Row({ space: 8 }) {
            Image($r('app.media.dsh_shortcut_search')).supportSvg2(true).width(14).height(14)
              .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
            TextInput({ text: this.query, placeholder: this.text('search') }).key('desktopShortcutSearch')
              .defaultFocus(true).layoutWeight(1).height(36).fontSize(Fs.COMPACT).padding(0)
              .backgroundColor(Color.Transparent)
              .fontColor($r('app.color.desktop_surface_label_primary'))
              .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
              .accessibilityText(this.text('search'))
              .onChange((value: string): void => { this.changeQuery(value); })
              .onKeyPreIme((event: KeyEvent): boolean => this.referenceKey(event))
            if (this.query.length > 0) {
              Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Image($r('app.media.dsh_dock_close')).supportSvg2(true).width(10).height(10).colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
              }.key('desktopShortcutClearSearch').width(16).height(16).padding(0)
                .backgroundColor(this.clearHover ? $r('app.color.desktop_surface_hover') : Color.Transparent)
                .border({ width: 0.5, color: $r('app.color.desktop_surface_label_tertiary') })
                .borderRadius(Radius.S)
                .accessibilityText(this.text('clear-search')).focusBox(desktopFocusBox()).focusOnTouch(false)
                .hoverEffect(HoverEffect.None)
                .onHover((isHover: boolean): void => { this.clearHover = isHover; })
                .onDisAppear((): void => { this.clearHover = false; })
                .onClick((): void => { this.clearSearch(); })
            }
          }.width('100%').height(36).padding({ left: 14, right: 14 })
            .backgroundColor($r('app.color.markdown_code_block_fill'))
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
            .borderRadius(Radius.M)
        }.width('100%').height(60).padding({ left: 20, right: 20, top: 14, bottom: 10 })
        Scroll() {
          Column() {
            ForEach(DESKTOP_SHORTCUT_GROUP_ORDER, (group: string): void => {
              if (group !== DESKTOP_SHORTCUT_GROUP_APPLICATION && this.grouped(group).length > 0) {
                // E2 D-M3：分组标题 12/18、tertiary、上 18 左右 8 下 4（Reference.module.css:171-177 .group）。
                Text(this.text(group)).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))
                  .padding({ left: 8, right: 8, top: 18, bottom: 4 })
              }
              ForEach(this.grouped(group), (entry: DesktopShortcutReferenceEntry): void => {
                this.RowEntry(entry)
              }, (entry: DesktopShortcutReferenceEntry): string => entry.id + '|' + entry.label + '|' +
                entry.keys.join('+') + '|' + entry.combine + '|' + entry.pair + '|' + (entry.row === undefined ? 'fixed' :
                (entry.row.modified ? '1' : '0') + entry.row.occupiedBy))
            }, (group: string): string => group)
            if (this.visible.length === 0 && !this.searchPending) {
              // E2 D-L6：空搜索提示 12/18 tertiary、上下 6（Reference.module.css:192-193 .hint + p.hint{margin:6px 0}）。
              Text(this.text('empty')).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_tertiary'))
                .padding({ top: 6, bottom: 6 })
            }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }.width('100%').layoutWeight(1).padding({ left: 16, right: 16, bottom: 18 })
          .scrollBar(BarState.Auto).align(Alignment.TopStart)
        Row() {
          // 文字和图标独立着色，避免 Button 的系统禁用透明度与原版 0.45 叠乘。
          Stack({ alignContent: Alignment.Start }) {
            Row({ space: 8 }) {
              Image($r('app.media.dsh_browser_refresh_outline'))
                .width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_secondary'))
                .accessibilityLevel('no')
              Text(this.text('reset-all')).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
                .fontColor($r('app.color.desktop_surface_label_secondary'))
            }.alignItems(VerticalAlign.Center)
              .opacity(this.canResetAll() ? 1 : 0.45)
              .hitTestBehavior(HitTestMode.None)
              .accessibilityLevel('no-hide-descendants')

            Button(this.text('reset-all'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopShortcutResetAll')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .hoverEffect(HoverEffect.None)
              .accessibilityText(this.text('reset-all'))
              .padding({ top: 6, bottom: 6, left: 20, right: 0 })
              .enabled(this.canResetAll())
              .fontColor(Color.Transparent)
              .backgroundColor(Color.Transparent)
              .onClick((): void => { this.openResetConfirmation(); })
              .borderRadius(Radius.XS).height(30).fontSize(Fs.CAPTION)
          }
          Blank().layoutWeight(1)
          if (this.count > 0) {
            Text(this.text('modified-count', this.count.toString())).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
              .fontColor($r('app.color.desktop_surface_label_tertiary'))
          }
        // E2 D-M4：底栏 52 高、0 24 内距、0.5 上描边（Reference.module.css:141-152 .footer）。
        }.width('100%').constraintSize({ minHeight: 52 }).padding({ left: 24, right: 24 })
          .borderWidth({ top: 0.5 }).borderColor($r('app.color.desktop_hairline_l2'))
      }
      if (this.feedback) {
        Text(this.feedback).key('desktopShortcutFeedback').fontSize(Fs.CAPTION)
          .fontColor(this.failed ? $r('app.color.desktop_state_warn_label') : $r('sys.color.font_secondary'))
          .padding({ left: 24, right: 24, top: 8 })
      }
    }.key('desktopShortcutReference').height(this.resetReview !== undefined ? 154 : '100%').width('100%')
      // E2 D-M5：弹层本身不再统一内距，各段自带（Reference.module.css:54-98 .dialog 的 0 padding）。
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText(this.resetReview !== undefined ? this.text('reset-title') : this.text('title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.referenceKey(event))
      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)
  }
}

@Component
export struct DesktopShortcutDialog {
  @Prop @Watch('sync') show: boolean = false;
  @Prop panelWidth: number = 480;
  @Prop locale: string = 'en';
  onClose: () => void = () => {};
  onChanged: () => void = () => {};
  private current: number = -1;
  private generation: number = 0;
  private mounted: boolean = false;
  private ownerName: string = '';

  aboutToAppear(): void {
    this.mounted = true;
    try {
      const name = this.getUIContext().getWindowName();
      if (name !== undefined) { this.ownerName = name; }
    } catch (_) {}
    this.sync();
  }

  aboutToDisappear(): void { this.mounted = false; this.close(); }

  private close(): void {
    this.generation++;
    const id = this.current;
    this.current = -1;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private sync(): void {
    if (this.show) { this.open(); }
    else { this.close(); }
  }

  // WebUI `Reference.module.css:54-63`：高度固定 600、max-height calc(100dvh - 108px)。
  private dialogHeight(): number {
    try {
      const name = this.ownerName || this.getUIContext().getWindowName();
      const rect = name ? window.findWindow(name).getWindowProperties().windowRect : undefined;
      if (rect !== undefined && rect.height > 0) {
        const available = Math.floor(this.getUIContext().px2vp(rect.height) - 108);
        if (available > 0) { return Math.min(600, available); }
      }
    } catch (_) {}
    return 600;
  }

  private async open(): Promise<void> {
    const version = ++this.generation;
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.Content(); }, alignment: DialogAlignment.Center,
        // 高度上限 600，受窗口可用高度约束（Reference.module.css:54-62 .dialog），border-radius 24。
        width: this.panelWidth, height: this.dialogHeight(), autoCancel: true, systemMaterial: material,
        cornerRadius: 24,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (this.generation === version) { this.current = -1; this.onClose(); }
        } });
      if (this.generation === version && this.show) { this.current = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.generation === version) { this.onClose(); }
    }
  }

  @Builder
  private Content() {
    DesktopShortcutReference({ ownerName: this.ownerName, locale: this.locale, onClose: this.onClose, onChanged: (): void => {
      if (this.mounted) { this.onChanged(); }
    } })
  }

  build() { Blank().width(0).height(0).accessibilityLevel('no'); }
}

@Component
export struct DesktopShortcutSettingsRow {
  @State private hovered: boolean = false;
  @Prop locale: string = 'en';
  /**
   * 是否画行底 0.5 分隔线。WebUI 该行 `.setting{border-bottom:0.5px solid border-l2}`
   * （`Reference.module.css:7-12`）；卡片内非末行保留分隔（`GeneralSection.module.css:47-49`），
   * 末行去掉底边（`:54-57`）。默认 true 保持非交互卡/独立调用点的既有行底线。
   */
  @Prop divider: boolean = true;
  onOpen: () => void = () => {};

  build() {
    // W:Reference.module.css:1-6 `.setting{gap:8px}`；:13-20 `.settingText{padding-right:48px}`。
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        // E2 D-M2：标题 14/22、说明 12/18 tertiary（Reference.module.css:21-31 .settingTitle/.settingDescription）。
        Text(desktopShortcutText(this.locale, 'settings')).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('app.color.desktop_surface_label_primary'))
        Text(desktopShortcutText(this.locale, 'description')).fontSize(Fs.CAPTION).lineHeight(18)
          .fontColor($r('app.color.desktop_surface_label_tertiary'))
      }.layoutWeight(1).padding({ right: 48 }).alignItems(HorizontalAlign.Start)
      // E2 D-M2：按钮回到 36 / min90 / max280 / 0 14 / r12 的模块底（Reference.module.css:32-50 .button，14/22）。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text(desktopShortcutText(this.locale, 'view')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: `.button` 14/22（W:Reference.module.css:32-50）
          .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
        .key('desktopSettingsEditShortcuts').height(36).constraintSize({ minWidth: 90, maxWidth: 280 }).padding({ left: 14, right: 14 })
        .borderRadius(Radius.M)
        .backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill'))
        .accessibilityText(desktopShortcutText(this.locale, 'view'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => { this.hovered = hovered; })
        .onClick(this.onOpen).fontSize(Fs.SECONDARY)
    // E2 D-M2：行 min-height 60、16/0 内距 + 0.5 分隔（Reference.module.css:7-12 .setting 的 border-bottom 是 border-l2）。
    }.width('100%').constraintSize({ minHeight: 60 }).padding({ top: 16, bottom: 16 })
      .border({ width: { bottom: this.divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
  }
}
