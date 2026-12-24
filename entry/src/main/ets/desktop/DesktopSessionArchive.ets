import { accessibility } from '@kit.AccessibilityKit';
import { common } from '@kit.AbilityKit';
import { getArray, getString, parseJson } from 'connection';
import { OPEN_LINK_CTX_KEY } from 'platform';
import { Fs, Lh, Radius } from 'appstate';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';

/** 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源；无资源回落英文。 */
function desktopArchiveActivityText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}

export enum DesktopArchiveFilter {
  HIDE = 'default',
  ALL = 'show',
  ONLY = 'only'
}

export interface DesktopArchiveActivity {
  kind: string;
  names: string[];
}

export interface DesktopArchiveRequest {
  id: string;
  title: string;
  activity: DesktopArchiveActivity[];
}

export interface DesktopArchiveNotice {
  id: string;
  stopped: boolean;
}

export function desktopArchiveActivity(details: string, sessionId: string): DesktopArchiveActivity[] {
  const value = parseJson(details);
  if (getString(value, 'sessionId') !== sessionId) { return []; }
  const activity: DesktopArchiveActivity[] = [];
  for (const entry of getArray(value, 'activity') ?? []) {
    const kind = getString(entry, 'kind') ?? '';
    if (!kind) { continue; }
    const names: string[] = [];
    for (const item of getArray(entry, 'items') ?? []) {
      names.push(getString(item, 'label') || getString(item, 'id') ||
        desktopArchiveActivityText($r('app.string.desktop_l10n_r21_unnamed_activity'), 'Unnamed'));
    }
    activity.push({ kind: kind, names: names });
  }
  return activity;
}

@Component
export struct DesktopArchiveDialog {
  @Prop title: string = '';
  @Prop activity: DesktopArchiveActivity[] = [];
  @Prop @Watch('statusChanged') busy: boolean = false;
  @Prop @Watch('statusChanged') problem: string = '';
  onConfirm: () => void = (): void => {};
  onClose: () => void = (): void => {};
  private announcedBusy: boolean = false;
  private announcedProblem: string = '';

  /** WebUI ArchiveSession.tsx:94 Modal.tsx:60-68 + useModalLayer.ts:73-80：Escape 只走取消，忙碌中忽略。 */
  private dialogEscape(event: KeyEvent): boolean {
    if (this.busy) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  /**
   * WebUI `ArchiveSession.tsx:119-120`（dsh-client-ui-workspace 的 session-actions）把进行中那行标成
   * `role="status"`、失败标成 `role="alert"`。弹出层开着时焦点还停在「停止并归档」上，所以这里各公告一次；
   * 重复的状态不再重播。
   */
  private statusChanged(propertyName: string = ''): void {
    if (this.busy && !this.announcedBusy) {
      this.announcedBusy = true;
      // 重试是新的一次归档，同一句失败文案要能再播一遍。
      this.announcedProblem = '';
      this.announceResource($r('app.string.desktop_archive_busy'));
    }
    if (!this.busy) { this.announcedBusy = false; }
    if (this.problem.length > 0 && this.problem !== this.announcedProblem) {
      this.announcedProblem = this.problem;
      this.announceText(this.problem);
    }
  }

  private announceResource(text: Resource): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = text;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private announceText(text: string): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textAnnouncedForAccessibility = text;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** Copy follows the app language, so the label stays a Resource instead of a resolved string. */
  private activityLabel(row: DesktopArchiveActivity): ResourceStr {
    const count = row.names.length;
    const separator = desktopArchiveActivityText($r('app.string.desktop_archive_activity_separator'), ', ');
    const names = row.names.join(separator);
    if (row.kind === 'turn') { return $r('app.string.desktop_archive_activity_turn'); }
    if (row.kind === 'subagent') {
      return count === 1 ? $r('app.string.desktop_archive_activity_subagent_one', count, names) :
        $r('app.string.desktop_archive_activity_subagent', count, names);
    }
    if (row.kind === 'job') {
      return count === 1 ? $r('app.string.desktop_archive_activity_job_one', count, names) :
        $r('app.string.desktop_archive_activity_job', count, names);
    }
    if (row.kind === 'schedule') {
      return count === 1 ? $r('app.string.desktop_archive_activity_schedule_one', count, names) :
        $r('app.string.desktop_archive_activity_schedule', count, names);
    }
    return count === 1 ? $r('app.string.desktop_archive_activity_other_one', count, row.kind) :
      $r('app.string.desktop_archive_activity_other', count, row.kind);
  }

  build() {
    // WebUI Modal.module.css：header `22 24 12`，description 紧接其后；body 距 description 8，
    // 活动 `<ul>` margin-bottom 8；dialog 内容与 footer 间距 20。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_archive_title')).key('desktopArchiveDialogTitle').fontSize(Fs.TITLE_S).lineHeight(24)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.width(28).height(28).padding(0).borderRadius(Radius.S).accessibilityText($r('app.string.a11y_close_session_archive')).enabled(!this.busy).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
      }.width('100%').margin({ bottom: 12 })
      Text($r('app.string.desktop_archive_body', this.title))
        .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary')).width('100%')
      if (this.activity.length > 0) {
        Scroll() {
          // WebUI WorkspaceBrowser.module.css `.archiveActivity`：`<ul>` 式缩进 18、
          // 13/20 label-primary、下边距 8；不再画 5px 圆点。
          Column() {
            ForEach(this.activity, (row: DesktopArchiveActivity) => {
              Text(this.activityLabel(row)).fontSize(Fs.COMPACT).lineHeight(20)
                .fontColor($r('sys.color.font_primary')).width('100%')
            }, (row: DesktopArchiveActivity, index: number): string => row.kind + ':' + index)
          }.width('100%').padding({ left: 18 })
        }.width('100%').constraintSize({ maxHeight: 160 }).accessibilityText($r('app.string.desktop_archive_activity_list'))
        .accessibilityDescription($r('app.string.desktop_archive_pending'))
        .fadingEdge(true).margin({ top: 8, bottom: 8 })
      }
      if (this.busy || this.problem) {
        // WebUI `.deleteStatus` 12/18 label-secondary；`.renameError` 12/18 state-error-primary。
        Text(this.busy ? $r('app.string.desktop_archive_busy') : this.problem)
          .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).width('100%')
          .fontColor(this.busy ? $r('sys.color.font_secondary') : $r('app.color.desktop_state_error_primary'))
          .margin({ top: this.activity.length > 0 ? 0 : 8 })
      }
      // WebUI `ArchiveSession.tsx:100-111`：两钮均为 Button variant="outline"（0.5 border-l3、
      // padding 0 14、hover 自绘 wash）；确认钮只经 `.deleteAction` 把可用态文字改为 error-primary。
      Row({ space: 8 }) {
        DesktopDialogButton({
          label: $r('app.string.desktop_common_cancel'), variant: DesktopDialogButtonVariant.OUTLINE,
          isDisabled: this.busy, buttonKey: 'desktopArchiveCancel', activate: this.onClose
        })
        DesktopDialogButton({
          label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.OUTLINE,
          dangerText: true, isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm', activate: this.onConfirm
        })
      }.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_archive_title'))
      .focusable(true).defaultFocus(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
