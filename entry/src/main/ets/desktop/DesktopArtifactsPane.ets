// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { KeyCode } from '@kit.InputKit';
import { getString } from 'connection';
import { WORKSPACE_FILES_STAT_ENDPOINT } from 'dshcompat';
import { copyText, mimeTypeForName } from 'platform';
import {
  desktopAppliedSummary, desktopChangedPath, DesktopChangedFile, DesktopChangeSummary, DesktopChangeTarget, DesktopDeliveredFile,
  DesktopTurnArtifacts
} from './DesktopArtifacts';
import { DesktopArtifactFileOpenButton } from './DesktopArtifactFileOpenButton';
import { desktopFileTypeIcon } from './DesktopFileType';
import { DesktopHostActions } from './DesktopHostActions';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopFileContextAction, DesktopFileContextItem, desktopFileContextCopyPath,
  desktopFileContextPathItems, desktopFileContextTransferItems } from './DesktopFileContextModel';
import { desktopMarkdownFileMenuIcon, desktopMarkdownFileMenuTitle,
  desktopMarkdownReferenceAction } from './DesktopMarkdownFileMenu';
import { DesktopReferenceAction } from './DesktopReferenceActions';
import { desktopWorkspaceRelativePath } from './DesktopFileSearchResults';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

const COLLAPSED_FILES: number = 4;
/** WebUI ChangedFiles.module.css:33,43 行/展开钮行高 18px（仓库无对应行高令牌，集中命名）。 */
const CHANGE_ROW_LINE: number = 18;
const DELIVERY_PATH_CONTROL = new RegExp('[\\x00-\\x1f\\x7f]');
const DELIVERY_PATH_SCHEME = new RegExp('^[A-Za-z][A-Za-z0-9+.-]*:');
const DELIVERY_PATH_DRIVE = new RegExp('^[A-Za-z]:[/\\\\]');
const DELIVERY_PATH_WINDOWS_SEPARATOR = new RegExp('\\\\', 'g');

function deliveredWindowsPath(path: string): boolean {
  return DELIVERY_PATH_DRIVE.test(path) || path.startsWith('\\\\');
}

function deliveredComparisonPath(path: string, directory: string): string {
  if (!path || DELIVERY_PATH_CONTROL.test(path) || path.startsWith('//')) { return ''; }
  const absoluteWindows = deliveredWindowsPath(path);
  const relative = desktopWorkspaceRelativePath(path);
  if (!absoluteWindows && (DELIVERY_PATH_SCHEME.test(path) || path.includes('\\') ||
    (!path.startsWith('/') && !relative))) { return ''; }
  const windows = absoluteWindows || (relative && deliveredWindowsPath(directory));
  const resolved = windows ? desktopChangedPath(directory, path).replace(DELIVERY_PATH_WINDOWS_SEPARATOR, '/') :
    desktopFileContextCopyPath(directory, path) || path;
  const unc = resolved.startsWith('//');
  const rootParts = unc ? 2 : resolved.startsWith('/') ? 1 : 0;
  const components = resolved.split('/').slice(rootParts);
  if (DELIVERY_PATH_CONTROL.test(resolved) || (!windows && unc) || (unc && components.length < 3) ||
    components.some((part: string): boolean => part === '' || part === '.' || part === '..')) { return ''; }
  return resolved;
}

function deliveredParentPath(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? './' : path.slice(0, slash + 1);
}

function deliveredParentSuffix(parent: string, depth: number): string {
  let edge = parent.length - 1;
  for (let component = 0; component < depth; component++) {
    if (edge <= 0) { return parent; }
    edge = parent.lastIndexOf('/', edge - 1);
  }
  return edge < 0 ? parent : parent.slice(edge + 1);
}

function shortestDeliveredDirectory(parent: string, parents: string[]): string {
  const components = parent.split('/').length;
  for (let depth = 1; depth <= components; depth++) {
    const label = deliveredParentSuffix(parent, depth);
    if (!parents.some((peer: string): boolean => peer !== parent && deliveredParentSuffix(peer, depth) === label)) {
      return label;
    }
  }
  return parent;
}

function deliveredCommonPrefix(first: string[], second: string[]): number {
  const limit = Math.min(first.length, second.length);
  let index = 0;
  while (index < limit && first[index] === second[index]) { index++; }
  return index;
}

function compactDeliveredDirectory(label: string, labels: string[]): string {
  if (label.length <= 32) { return label; }
  const points = Array.from(label);
  if (points.length <= 32) { return label; }
  let firstDifference = points.length;
  let lastDifference = -1;
  for (const peer of labels) {
    if (peer === label) { continue; }
    const shared = deliveredCommonPrefix(points, Array.from(peer));
    if (shared < 18) { continue; }
    firstDifference = Math.min(firstDifference, shared);
    lastDifference = Math.max(lastDifference, shared);
  }
  if (lastDifference < 0) { return label; }
  const end = Math.min(points.length, lastDifference + 4);
  const fragment = '…' + points.slice(firstDifference - 3, end).join('');
  const tail = deliveredParentSuffix(label, 1);
  const tailLength = Array.from(tail).length;
  const hint = end === points.length ? fragment :
    fragment + (tailLength <= 12 && end <= points.length - tailLength ? '…/' + tail : '…/');
  return Array.from(hint).length < points.length ? hint : label;
}
function deliveredDirectoryLabels(files: DesktopDeliveredFile[], directory: string): Map<string, string> {
  const names = new Map<string, DesktopDeliveredFile[]>();
  for (const file of files) {
    const group = names.get(file.name) ?? [];
    group.push(file);
    names.set(file.name, group);
  }
  const labels = new Map<string, string>();
  for (const group of names.values()) {
    if (group.length < 2) { continue; }
    const idsByParent = new Map<string, string[]>();
    for (const file of group) {
      const path = deliveredComparisonPath(file.path, directory);
      if (!path) { continue; }
      const parent = deliveredParentPath(path);
      const ids = idsByParent.get(parent) ?? [];
      ids.push(file.id);
      idsByParent.set(parent, ids);
    }
    if (idsByParent.size < 2) { continue; }
    const parents = Array.from(idsByParent.keys());
    const exact = parents.map((parent: string): string => shortestDeliveredDirectory(parent, parents));
    const compact = exact.map((label: string): string => compactDeliveredDirectory(label, exact));
    const distinct = new Set<string>(compact).size === compact.length ? compact : exact;
    parents.forEach((parent: string, index: number): void => {
      for (const id of idsByParent.get(parent) ?? []) { labels.set(id, distinct[index]); }
    });
  }
  return labels;
}

interface DesktopDeliveryContext {
  generation: number;
  owner: string;
  host: DesktopHostActions;
  file: DesktopDeliveredFile;
  absolutePath: string;
  copyPath: string;
  offset: Position;
}

@Component
export struct DesktopArtifactsPane {
  @Prop contentMaxWidth: number = 712;
  host?: DesktopHostActions;
  @Prop @Watch('dismissDeliveryContext') sessionId: string = '';
  @Prop @Watch('deliveryDirectoryChanged') directory: string = '';
  @Prop canAddReference: boolean = false;
  @Prop locale: string = 'en';
  @Prop codeFamily: string = 'monospace';
  @Prop @Watch('reload') artifacts: DesktopTurnArtifacts | undefined = undefined;
  /*
   * 【2026-12-13 与原版对齐后去掉 `showCodeDiff` 闸门】
   * 原版 WebUI 在同一台 Host 上做 A/B（同一会话、同一轮合成 apply_patch，只有
   * `ui-settings.enabled` 不同）读数一致：开发者工具**关**时照样显示
   * 「查看 qa-webui-off.txt 的改动 / 已编辑 … +1 −0 / 在侧边栏预览」，**开**时同样。
   * 因此"卡片是否出现"不该由开发者工具决定；该设置只影响更重的 diff 详情感官。
   */
  onFile: (path: string, name: string) => void = (_path: string, _name: string): void => {};
  onFileAction: (path: string, name: string, reveal: boolean) => void =
    (_path: string, _name: string, _reveal: boolean): void => {};
  onReview: (target: DesktopChangeTarget) => void = (_target: DesktopChangeTarget): void => {};
  onReferenceAction: (owner: string, action: DesktopReferenceAction, path: string, name: string) => void =
    (_owner: string, _action: DesktopReferenceAction, _path: string, _name: string): void => {};

  @State private summary: DesktopChangeSummary | undefined = undefined;
  @State private deliveryLabels: Map<string, string> = new Map<string, string>();
  @State private expandedFiles: boolean = false;
  @State private expandedChanges: boolean = false;
  /** 改动文件行的悬停预览（WebUI ChangedFiles.tsx:79-80 的 HoverCard variant="preview"）。 */
  @State private hoverChange: string = '';
  /** WebUI ChangedFiles.module.css:4,9 / Deliverables.module.css:11 的 hover 态与预览提示切换。 */
  @State private hoverChangeHeader: boolean = false;
  @State private hoverChangeRow: string = '';
  @State private hoverChangesToggle: boolean = false;
  @State private hoverDeliveryId: string = '';
  /** 容器查询（Deliverables.module.css:7-8,32：>620px 两列、单文件或 ≤620px 单列）。 */
  @State private deliveredTwoColumn: boolean = false;
  @State private deliveredRows: DesktopDeliveredFile[][] = [];
  private paneWidth: number = 0;
  @State private deliveryContext?: DesktopDeliveryContext = undefined;
  private deliveryAction?: DesktopFileContextAction;
  private deliveryContextGeneration: number = 0;
  private mounted: boolean = false;
  private revision: number = 0;

  aboutToAppear(): void {
    this.mounted = true;
    this.reload();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.dismissDeliveryContext();
    this.revision++;
  }

  private deliveryDirectoryChanged(): void {
    this.dismissDeliveryContext();
    this.deliveryLabels = deliveredDirectoryLabels(this.artifacts?.files ?? [], this.directory);
  }

  private dismissDeliveryContext(): void {
    this.deliveryContextGeneration++;
    this.deliveryContext = undefined;
    this.deliveryAction = undefined;
  }

  private deliveryExists(file: DesktopDeliveredFile): boolean {
    return this.artifacts?.files.some((row: DesktopDeliveredFile): boolean =>
      row.id === file.id && row.path === file.path) === true;
  }

  private async showDeliveryContext(file: DesktopDeliveredFile, offset: Position): Promise<void> {
    const owner = this.sessionId;
    const host = this.host;
    if (!this.mounted || !owner || host === undefined || !file.path || file.path.includes('\0') ||
      !this.deliveryExists(file)) { return; }
    this.dismissDeliveryContext();
    const generation = this.deliveryContextGeneration;
    const result = await host.call(WORKSPACE_FILES_STAT_ENDPOINT, { 'workspaceFileScopeId': owner, 'path': file.path })
      .catch((): undefined => undefined);
    if (!this.mounted || this.deliveryContextGeneration !== generation || owner !== this.sessionId || host !== this.host ||
      !this.deliveryExists(file)) { return; }
    const absolute = result?.ok ? getString(result.value, 'absolutePath') ?? '' : '';
    const verified = absolute.includes('\0') ? '' : absolute;
    this.deliveryContext = { generation: generation, owner: owner, host: host, file: file, absolutePath: verified,
      copyPath: verified || desktopFileContextCopyPath(this.directory, file.path) || file.path, offset: offset };
  }

  private async finishDeliveryContext(generation: number): Promise<void> {
    const menu = this.deliveryContext;
    if (menu === undefined || menu.generation !== generation) { return; }
    const action = this.deliveryAction;
    this.dismissDeliveryContext();
    if (!this.mounted || menu.owner !== this.sessionId || menu.host !== this.host || action === undefined ||
      !this.deliveryExists(menu.file)) { return; }
    if (action === DesktopFileContextAction.COPY_PATH) {
      if (await copyText(menu.copyPath) && this.mounted && menu.owner === this.sessionId && menu.host === this.host) {
        this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_file_context_copied') });
      }
    } else if (action !== DesktopFileContextAction.ADD_TO_CHAT || this.canAddReference) {
      this.onReferenceAction(menu.owner, desktopMarkdownReferenceAction(action), menu.file.path, menu.file.name);
    }
  }

  private deliveryMenuOptions(file: DesktopDeliveredFile): ContextMenuOptions {
    const material = desktopMenuOptions(Placement.BottomLeft).systemMaterial;
    const menu = this.deliveryContext;
    if (menu === undefined || menu.file.id !== file.id) { return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, systemMaterial: material }; }
    return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, systemMaterial: material, offset: menu.offset,
      onDisappear: (): void => { this.finishDeliveryContext(menu.generation); } };
  }

  private deliveryMenuMouse(event: MouseEvent, file: DesktopDeliveredFile): void {
    if (event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press) { event.stopPropagation(); }
    else if (event.action === MouseAction.Release) {
      event.stopPropagation();
      this.showDeliveryContext(file, { x: event.x, y: event.y - Number(event.target.area.height) });
    }
  }

  private deliveryMenuKey(event: KeyEvent, file: DesktopDeliveredFile): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Ctrl']) === true || !(event.keyCode === KeyCode.KEYCODE_MENU ||
        (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true))) { return false; }
    event.stopPropagation();
    this.showDeliveryContext(file, { x: 0, y: 0 });
    return true;
  }

  private deliveryNativeAvailable(): boolean {
    return this.deliveryContext?.absolutePath.startsWith('/') === true &&
      this.getUIContext().getSharedLocalStorage()?.get<Object>('dshDesktopPreviewContext') !== undefined;
  }

  @Builder
  private DeliveryMenuItem(action: DesktopFileContextAction, enabled: boolean) {
    MenuItem({ content: desktopMarkdownFileMenuTitle(action), startIcon: desktopMarkdownFileMenuIcon(action) })
      .key('desktopDeliveryFileContext-' + action).enabled(enabled)
      .onChange((_selected: boolean): void => { this.deliveryAction = action; })
  }

  @Builder
  private DeliveryMenu() {
    Menu() {
      MenuItemGroup() {
        ForEach(desktopFileContextPathItems(false, this.deliveryNativeAvailable(), !!this.deliveryContext?.absolutePath,
          !!this.deliveryContext?.copyPath), (item: DesktopFileContextItem): void => {
          this.DeliveryMenuItem(item.action, item.enabled)
        }, (item: DesktopFileContextItem): string => item.action)
      }
      MenuItemGroup() {
        ForEach(desktopFileContextTransferItems(mimeTypeForName(this.deliveryContext?.file.path ?? '').startsWith('image/'),
          this.deliveryNativeAvailable(), this.deliveryNativeAvailable()), (item: DesktopFileContextItem): void => {
          this.DeliveryMenuItem(item.action, item.enabled)
        }, (item: DesktopFileContextItem): string => item.action)
      }
      MenuItemGroup() {
        this.DeliveryMenuItem(DesktopFileContextAction.ADD_TO_CHAT, this.canAddReference && !!this.deliveryContext?.absolutePath)
      }
    }.width(216)
  }

  private async reload(): Promise<void> {
    this.deliveryLabels = deliveredDirectoryLabels(this.artifacts?.files ?? [], this.directory);
    this.syncDeliveredLayout();
    const revision = ++this.revision;
    this.summary = undefined;
    const artifacts = this.artifacts;
    if (artifacts === undefined) {
      return;
    }
    const summary = artifacts.changeSequence >= 0 ? await this.host?.changeSummary(this.sessionId, artifacts.changeSequence) : undefined;
    if (revision === this.revision) {
      this.summary = summary ?? (artifacts.applied.length > 0 ? desktopAppliedSummary(artifacts) : undefined);
    }
  }

  /** 可见交付文件按列模式分组：两列时每行 2 张，单列时每行 1 张（缓存，避免 build 重复切片）。 */
  private syncDeliveredLayout(): void {
    const all = this.artifacts?.files ?? [];
    this.deliveredTwoColumn = this.paneWidth > 620 && all.length > 1;
    const visible = this.expandedFiles ? all : all.slice(0, COLLAPSED_FILES);
    if (!this.deliveredTwoColumn) {
      this.deliveredRows = visible.map((file: DesktopDeliveredFile): DesktopDeliveredFile[] => [file]);
      return;
    }
    const rows: DesktopDeliveredFile[][] = [];
    for (let index = 0; index < visible.length; index += 2) {
      rows.push(visible.slice(index, index + 2));
    }
    this.deliveredRows = rows;
  }

  private updatePaneWidth(width: number): void {
    if (width <= 0 || width === this.paneWidth) { return; }
    const before = this.deliveredTwoColumn;
    this.paneWidth = width;
    const after = width > 620 && (this.artifacts?.files.length ?? 0) > 1;
    if (after !== before) { this.syncDeliveredLayout(); }
  }

  private toggleDeliveredExpanded(): void {
    this.expandedFiles = !this.expandedFiles;
    this.syncDeliveredLayout();
  }

  private hoverExcerpt(file: DesktopChangedFile): string {
    const edits = file.edits;
    const edit = edits !== undefined && edits.length > 0 ? edits[0] : undefined;
    const body = edit === undefined ? '' : (edit.after !== undefined ? edit.after : (edit.before ?? ''));
    if (body.length === 0) { return file.display; }
    return body.split('\n').slice(0, 8).join('\n');
  }

  @Builder
  private ChangeHoverCard(file: DesktopChangedFile) {
    Column({ space: 4 }) {
      Text(file.display).fontSize(Fs.CAPTION).fontWeight(500).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      Text(this.hoverExcerpt(file)).fontSize(Fs.MICRO).lineHeight(16).width('100%')
        .fontColor($r('sys.color.font_secondary')).maxLines(8)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }.alignItems(HorizontalAlign.Start).width(300).padding(10)
  }

  private openReview(index: number): void {
    const summary = this.summary;
    const sequence = this.artifacts?.changeSequence ?? -1;
    if (summary !== undefined) {
      this.onReview({ sessionId: this.sessionId, sequence: sequence, summary: summary, index: index });
    }
  }

  private fileOptions(file: DesktopDeliveredFile): MenuElement[] {
    return [
      { value: $r('app.string.desktop_artifacts_menu_preview'), action: (): void => { this.onFile(file.path, file.name); } },
      { value: $r('app.string.desktop_artifacts_menu_system'), action: (): void => { this.onFileAction(file.path, file.name, false); } },
      { value: $r('app.string.desktop_artifacts_menu_folder'), action: (): void => { this.onFileAction(file.path, file.name, true); } }
    ];
  }

  @Builder
  private ChangeCounts(added: number, deleted: number, size: number) {
    // WebUI ChangedFiles.module.css:16 `.stat{font-size:10px;line-height:16px;color:tertiary}`、
    // :17 `.statCounts{gap:6;font-family:code}`，:33 行内计数 11 → 由调用处传 size（头部 10 / 行 11）。
    Text(`+${added}`).fontSize(size).fontFamily(this.codeFamily).fontColor($r('app.color.desktop_diff_add_count'))
    Text(`−${deleted}`).fontSize(size).fontFamily(this.codeFamily).fontColor($r('app.color.desktop_diff_delete_count'))
  }

  /** ChangedFiles.module.css:3 `.card[data-single='true']`：单文件卡外框 border-l1，多文件保持 border-l2。 */
  private changesCardStroke(summary: DesktopChangeSummary): ResourceColor {
    return summary.total === 1 ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2');
  }

  @Builder
  private Changes(summary: DesktopChangeSummary) {
    Column() {
      // WebUI ChangedFiles.module.css:2 `.card`（0.5px border-l2、radius-lg 16、bg-layer-1、overflow hidden）、
      // :3 单文件 `data-single` 外框 border-l1、
      // :4 `.header{height:60px;padding:8px 10px;gap:10;background:card-fill}`、:9 hover `card-fill-hover`、
      // :13 40×40 底板 `border-l1`、:15 `.title{13/20/500}`、:16 计数 10/16 tertiary、:47 chevron 14 → 头部定高 60、8·10 内边距、图标上底板。
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 10 }) {
          Stack({ alignContent: Alignment.Center }) {
            Image(desktopFileTypeIcon(summary.files[0]?.path ?? '')).width(20).height(20).supportSvg2(true)
              .accessibilityLevel('no')
          }.width(40).height(40).borderRadius(10)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
            .backgroundColor($r('app.color.desktop_card_tile_fill'))
          Text(summary.applied ? $r('app.string.desktop_artifacts_change_summary', summary.total) :
            summary.total === 1 ? $r('app.string.desktop_artifacts_edited_one', summary.files[0].display) :
              $r('app.string.desktop_artifacts_edited_many', summary.total))
            .fontSize(Fs.COMPACT).fontWeight(500).lineHeight(20).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          if (!summary.applied) {
            this.ChangeCounts(summary.added, summary.deleted, 10)
          }
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
            .accessibilityLevel('no')
        }.width('100%')
      }
      .width('100%').height(60).padding({ left: 10, right: 10, top: 8, bottom: 8 })
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .backgroundColor(this.hoverChangeHeader ? $r('app.color.desktop_card_fill_hover') : $r('app.color.desktop_card_fill'))
      .hoverEffect(HoverEffect.None)
      .onHover((isHover: boolean): void => { this.hoverChangeHeader = isHover; })
      .accessibilityDescription($r('app.string.desktop_artifacts_open_review')).onClick((): void => { this.openReview(0); })
      if (summary.total > 1) {
        Column() {
          ForEach(this.expandedChanges ? summary.files : summary.files.slice(0, COLLAPSED_FILES),
            (file: DesktopChangedFile, index: number): void => {
              // WebUI ChangedFiles.module.css:33 `.row{min-height:24px;padding:7px 18px 7px 14px;font:11/18;color:label-tertiary}`、
              // :34,37 hover/focus `interactive-bg-hover`、:41 `.path{12px}`、:42 计数 11 → 行高 30→32（7+18+7）、左 14 右 18、路径 12/18 tertiary、计数 11。
              Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Row({ space: 8 }) {
                  Text(file.display).fontSize(Fs.CAPTION).lineHeight(CHANGE_ROW_LINE).fontColor($r('sys.color.font_tertiary')).maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
                  if (file.binary || file.oversized) {
                    Text(file.binary ? $r('app.string.desktop_artifacts_binary') : $r('app.string.desktop_artifacts_oversized'))
                      .fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
                  } else if (!summary.applied) {
                    this.ChangeCounts(file.added, file.deleted, 11)
                  }
                }.width('100%')
              }
              .width('100%').height(32).padding({ top: 7, bottom: 7, left: 14, right: 18 })
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .backgroundColor(this.hoverChangeRow === file.path ? $r('app.color.desktop_surface_hover') : Color.Transparent)
              .hoverEffect(HoverEffect.None)
              .onHover((isHover: boolean): void => {
                if (isHover) {
                  this.hoverChangeRow = file.path;
                } else if (this.hoverChangeRow === file.path) {
                  this.hoverChangeRow = '';
                }
              })
              .accessibilityDescription($r('app.string.desktop_artifacts_view_change', file.display))
              .onClick((): void => { this.openReview(index); })
            }, (file: DesktopChangedFile): string => file.path)
        }.width('100%').border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
        if (summary.files.length > COLLAPSED_FILES) {
          // WebUI ChangedFiles.module.css:43-46 展开钮 padding 10 18 10 14、12/18 tertiary、hover `interactive-bg-hover`。
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text(this.expandedChanges ? $r('app.string.desktop_artifacts_collapse') :
              $r('app.string.desktop_artifacts_all_files', summary.files.length))
              .fontSize(Fs.CAPTION).lineHeight(CHANGE_ROW_LINE).fontColor($r('sys.color.font_tertiary'))
              .width('100%').textAlign(TextAlign.Start)
          }
          .width('100%').padding({ left: 14, right: 18, top: 10, bottom: 10 })
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .backgroundColor(this.hoverChangesToggle ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((isHover: boolean): void => { this.hoverChangesToggle = isHover; })
          // WebUI ChangedFiles.tsx:98-104 `aria-expanded`：展开态语义独立播报，不重复可见文案+计数。
          .accessibilitySelected(this.expandedChanges)
          .accessibilityStateDescription(this.expandedChanges ?
            $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))
          .onClick((): void => { this.expandedChanges = !this.expandedChanges; })
        }
      }
    }
    .width('100%').borderRadius(Radius.L).clip(true)
    .border({ width: 0.5, color: this.changesCardStroke(summary) })
    .backgroundColor($r('app.color.desktop_surface_layer1'))
  }

  private deliveryCaptionOrType(file: DesktopDeliveredFile): ResourceStr {
    if (file.description) { return file.description; }
    const type = this.deliveryFileType(file);
    return type.length > 0 ? type : $r('app.string.desktop_artifacts_file_type');
  }

  private deliveryDirectory(file: DesktopDeliveredFile): string {
    return this.deliveryLabels.get(file.id) ?? '';
  }

  private deliveryFileType(file: DesktopDeliveredFile): string {
    const extension = file.name.lastIndexOf('.');
    return extension > 0 ? file.name.substring(extension + 1).toUpperCase() : '';
  }

  private deliveryDirectoryCaption(file: DesktopDeliveredFile): string {
    const directory = this.deliveryDirectory(file);
    const type = this.deliveryFileType(file);
    return file.description || type.length === 0 ? directory : directory + ' · ' + type;
  }

  private deliveryMenuDescription(file: DesktopDeliveredFile): Resource {
    const directory = this.deliveryDirectory(file);
    return directory ? $r('app.string.desktop_artifacts_menu_actions_detail', file.name, directory) :
      $r('app.string.desktop_artifacts_menu_actions', file.name);
  }


  @Builder
  private Delivered(file: DesktopDeliveredFile) {
    // WebUI Deliverables.module.css:9 `.file{height:60px;padding:8px 10px;gap:10;border:0.5px solid border-l1;
    // border-radius:lg(16);background:card-fill}`、:11 hover `card-fill-hover`、:15 `.fileIcon{40×40;r10;
    // border:0.5px border-l1;background:card-tile-fill}`、:21-25 hover 时说明切换为预览提示。
    // 卡定高 60、8·10 内边距、r16 + 0.5 描边、底色 card_fill，图标加 40×40 底板。
    // 高度用 minHeight 60 而非定高：本仓无目录时说明允许 2 行（:443），定高 60 会裁掉第二行。
    Row({ space: 10 }) {
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 10 }) {
          Stack({ alignContent: Alignment.Center }) {
            Image(desktopFileTypeIcon(file.path)).width(20).height(20).supportSvg2(true)
              .accessibilityLevel('no')
          }.width(40).height(40).borderRadius(10)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
            .backgroundColor($r('app.color.desktop_card_tile_fill'))
          Column({ space: 3 }) {
            // WebUI Deliverables.module.css:18 `.fileName{13px/20px;500}`、:19 `.description{10px/16px;tertiary}`
            // → 名称 14 改 13/20/500，说明统一 10/16 tertiary。
            Text(file.name).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontSize(Fs.COMPACT).fontWeight(500).lineHeight(20)
            if (this.deliveryDirectory(file)) {
              Column() {
                if (this.hoverDeliveryId === file.id) {
                  Text($r('app.string.desktop_artifacts_menu_preview'))
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    .fontSize(Fs.CAPTION_XS).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
                } else {
                  Text(this.deliveryDirectoryCaption(file)).key('desktopDeliveredFileDirectory-' + file.id)
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    .ellipsisMode(file.description ? EllipsisMode.END : EllipsisMode.CENTER)
                    .fontSize(Fs.CAPTION_XS).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
                  if (file.description) {
                    Text(file.description).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                      .fontSize(Fs.CAPTION_XS).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
                  }
                }
              }.width('100%').alignItems(HorizontalAlign.Start)
            } else {
              Text(this.hoverDeliveryId === file.id ? $r('app.string.desktop_artifacts_menu_preview') :
                this.deliveryCaptionOrType(file))
                .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                .fontSize(Fs.CAPTION_XS).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%')
      }
      .key('desktopDeliveredFile-' + file.id).layoutWeight(1).borderRadius(Radius.S).padding(0)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .hoverEffect(HoverEffect.None)
      .accessibilityDescription($r('app.string.desktop_artifacts_preview_path', file.path))
      .onMouse((event: MouseEvent): void => { this.deliveryMenuMouse(event, file); })
      .onKeyEvent((event: KeyEvent): boolean => this.deliveryMenuKey(event, file))
      .priorityGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
        .onAction((event: GestureEvent): void => {
          const point = event.fingerList[0];
          if (point !== undefined) {
            this.showDeliveryContext(file, { x: point.localX, y: point.localY - Number(event.target.area.height) });
          }
        }))
      .bindContextMenu(this.deliveryContext?.file.id === file.id, this.DeliveryMenu(), this.deliveryMenuOptions(file))
      .onClick((): void => { this.dismissDeliveryContext(); this.onFile(file.path, file.name); })
      DesktopArtifactFileOpenButton({
        host: this.host, sessionId: this.sessionId, sequence: file.sequence, index: file.index,
        changed: false, locale: this.locale, shown: this.mounted, scope: 'presented-' + file.id
      })
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true)
          .accessibilityLevel('no')
      }.width(32).padding(0)
        .accessibilityText($r('app.string.a11y_more_actions'))
        .accessibilityDescription(this.deliveryMenuDescription(file))
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .bindMenu(this.fileOptions(file), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)
    }
    .layoutWeight(1).constraintSize({ minHeight: 60 }).padding({ left: 10, right: 10, top: 8, bottom: 8 })
      .borderRadius(Radius.L)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .backgroundColor(this.hoverDeliveryId === file.id ? $r('app.color.desktop_card_fill_hover') :
        $r('app.color.desktop_card_fill'))
      .hoverEffect(HoverEffect.None)
      .onHover((isHover: boolean): void => {
        if (isHover) {
          this.hoverDeliveryId = file.id;
        } else if (this.hoverDeliveryId === file.id) {
          this.hoverDeliveryId = '';
        }
      })
  }

  build() {
    // WebUI Deliverables.module.css:2,7-8,32：根 gap 16、margin-top 4；>620px 两列 gap 10，
    // 单文件或容器 ≤620px 降为单列（data-single / 容器查询）。
    Column({ space: 16 }) {
      if (this.summary !== undefined && this.summary.files.length > 0) {
        this.Changes(this.summary)
      }
      Column({ space: 10 }) {
        ForEach(this.deliveredRows, (row: DesktopDeliveredFile[]): void => {
          Row({ space: 10 }) {
            ForEach(row, (file: DesktopDeliveredFile): void => {
              this.Delivered(file)
            }, (file: DesktopDeliveredFile): string => file.id)
            if (this.deliveredTwoColumn && row.length < 2) {
              Blank().layoutWeight(1)
            }
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (row: DesktopDeliveredFile[]): string =>
          row.map((file: DesktopDeliveredFile): string => file.id).join('|'))
      }.width('100%')
      if ((this.artifacts?.files.length ?? 0) > COLLAPSED_FILES) {
        Button(this.expandedFiles ? $r('app.string.desktop_artifacts_collapse') :
          $r('app.string.desktop_artifacts_all_files', this.artifacts?.files.length ?? 0),
          { buttonStyle: ButtonStyleMode.TEXTUAL })
          // WebUI Deliverables `aria-expanded`：展开态语义独立播报，不重复可见文案+计数。
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilitySelected(this.expandedFiles)
          .accessibilityStateDescription(this.expandedFiles ?
            $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))
          .onClick((): void => { this.toggleDeliveredExpanded(); }).hoverEffect(HoverEffect.Auto)
      }
    }
    .width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
    .margin({ top: 4 })
    .onAreaChange((_old: Area, area: Area): void => { this.updatePaneWidth(Number(area.width)); })
  }
}
