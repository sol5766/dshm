// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { common } from '@kit.AbilityKit';
import { accessibility } from '@kit.AccessibilityKit';
import { taskpool } from '@kit.ArkTS';
import { pasteboard } from '@kit.BasicServicesKit';
import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { FilePreview, PreviewKind, previewKindOf, projectWorkspaceText, Fs, Radius, Sp } from 'appstate';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, parseJson, RpcCancellation } from 'connection';
import { dialogMaterial, isSystemPreviewableName, mimeTypeForName, openFileLocation, openSystemPreview, uriFromPath } from 'platform';
import { DesktopDocumentMarkdown } from './DesktopDocumentMarkdown';
import { DesktopTypography, DEFAULT_DESKTOP_TYPOGRAPHY, desktopSecondaryFontSize } from './DesktopTheme';
import { DesktopFileCodePreview } from './DesktopFileCodePreview';
import { desktopFilePreviewCodeLanguage } from './DesktopFileCodePreviewModel';
import { DesktopFilePreviewFailure, desktopFilePreviewFailureRecourse, desktopFilePreviewFailureText,
  desktopFilePreviewRetryLabel } from './DesktopFilePreviewErrors';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopHostActions, desktopHostProblem } from './DesktopHostActions';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopMenuRow, desktopMenuIconColumns } from './DesktopMenuList';
import type { DesktopMenuIconColumnRow } from './DesktopMenuList';
import { DESKTOP_RADIUS_LG } from './DesktopSurfaceTokens';
import { DesktopFileSearchPreferencePatch, DesktopFileSearchRule } from './DesktopFileSearchModel';
import { DesktopFileSearchPreferenceBook } from './DesktopFileSearchPreference';
import { DesktopFileNameSpan, desktopWorkspaceRelativePath } from './DesktopFileSearchResults';
import { DesktopFileNavigatorMode, desktopFileNavigatorBounds,
  desktopFileNavigatorMode, desktopFileNavigatorRelativePath } from './DesktopFileNavigatorModel';
import { DESKTOP_FILE_REVEAL_PENDING, DesktopFileNavigator, DesktopFileNavigatorBook,
  DesktopFileNavigatorLink, DesktopFileNavigatorRow, DesktopFileNavigatorView,
  emptyDesktopFileNavigatorView } from './DesktopFileNavigator';
import { DesktopFileSearchSettings } from './DesktopFileSearchSettings';
import { desktopFileTypeIcon } from './DesktopFileType';
import { DESKTOP_TABLE_MAX_BYTES, DESKTOP_TABLE_MAX_CELLS, DESKTOP_TABLE_TIMEOUT_MS,
  DesktopDelimitedTable, desktopDelimitedFormat } from './DesktopDelimitedTable';
import { parseDesktopDelimitedBytes } from './DesktopDelimitedWorker';
import lazy { DesktopDelimitedPreview } from './DesktopDelimitedPreview';
import { DesktopWorkbook, desktopWorkbookFormat, readDesktopWorkbook } from './DesktopWorkbookModel';
import lazy { DesktopWorkbookPreview } from './DesktopWorkbookPreview';
import { DesktopFileContextAction, DesktopFileContextItem, desktopFileContextCopyPath, desktopFileContextPathItems,
  desktopOriginalFileActionPath,
  desktopFileContextTransferItems } from './DesktopFileContextModel';
import lazy { DesktopPdfPreview } from './DesktopPdfPreview';
import lazy { DesktopImageFilePreview } from './DesktopImageFilePreview';
import lazy { DesktopHtmlPreview } from './DesktopHtmlPreview';
import { DESKTOP_HTML_PACKAGE_BYTES, desktopIsHtmlFile, readDesktopHtmlFile } from './DesktopHtmlFile';
import type { DesktopHtmlFile } from './DesktopHtmlFile';
import type { DesktopDocumentViewState } from './DesktopDocumentZoomModel';
import type { DesktopNativePluginMenuItem } from './DesktopNativePluginSurface';
import { DesktopDirectoryOpenButton } from './DesktopDirectoryOpenButton';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopPluginArtwork } from './DesktopPluginArtwork';
import { desktopFileContextDefaultLabel, desktopFileRevealError, desktopOpenInAppError, desktopOpenInAppTitle } from './DesktopOpenInApp';
import { desktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import type { DesktopDirectoryOpenTarget, DesktopOpenInAppOption } from './DesktopOpenInApp';
import { copyDesktopReferenceImage, saveDesktopReferenceFile } from './DesktopReferenceActions';
import { DesktopReferenceSource } from './DesktopReferenceActions';

export interface DesktopFileNavigation {
  path: string;
  name: string;
  /** 1-based source line to reveal, from `path:line` references (WebUI open-in-app `params.line`). */
  line?: number;
}

interface WorkspaceFileMenuTarget {
  key: string;
  path: string;
  name: string;
  directory: boolean;
}

interface WorkspaceFileMenu {
  target: WorkspaceFileMenuTarget;
  session: string;
  root: string;
  host?: DesktopHostActions;
  desktop?: boolean;
  apps?: DesktopOpenInAppOption[];
  serial: number;
  authorized: string;
  copyPath: string;
  offset: Position;
}

interface OriginalFileMenuRow extends DesktopNativePluginMenuItem {
  /** 投影时一次确定：有已知原生 iconKey 时留空，否则为原版行带来的真实 SVG artwork。 */
  artwork: string;
  /** artwork 的轻量短指纹，仅用于 ForEach key 感知 iconData 变化。 */
  artworkKey: string;
}

interface OriginalFileMenuProjection {
  item: OriginalFileMenuRow;
  reserveIcon: boolean;
}

/** 每行 ForEach 键的缓存（键随行对象 + 当前查询串固化，行对象由导航器不可变创建）。 */
interface FilesPaneRowKeyEntry {
  query: string;
  key: string;
}

/**
 * 导航器行的懒加载数据源（R13 性能 P-11）：大目录 / 大搜索结果只挂载可视窗口 + 缓存行，
 * 不再为整棵树创建节点。行对象与键仍由导航器与 rowKey() 决定，键盘遍历/滚动定位继续走行数组。
 */
class FilesPaneNavigatorSource implements IDataSource {
  private rows: DesktopFileNavigatorRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): DesktopFileNavigatorRow { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  reset(rows: DesktopFileNavigatorRow[]): void {
    const previous = this.rows;
    if (previous === rows) { return; }
    if (previous.length === 0 || rows.length === 0) {
      this.rows = rows;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
      return;
    }
    // R15 F-02：导航器复用未变行对象；共同前缀按引用跳过，只对尾段发增量通知，整表不同才回退 reload。
    let prefix = 0;
    const shared = Math.min(previous.length, rows.length);
    while (prefix < shared && previous[prefix] === rows[prefix]) { prefix++; }
    if (prefix === 0) {
      this.rows = rows;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
      return;
    }
    this.rows = rows;
    if (rows.length < previous.length) {
      for (let index = previous.length - 1; index >= rows.length; index--) {
        this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataDelete(index); });
      }
    }
    const changedEnd = Math.min(previous.length, rows.length);
    for (let index = prefix; index < changedEnd; index++) {
      if (previous[index] === rows[index]) { continue; }
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataChange(index); });
    }
    if (rows.length > previous.length) {
      for (let index = previous.length; index < rows.length; index++) {
        this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataAdd(index); });
      }
    }
  }
}

interface DocumentOpenState {
  path: string;
  apps: DesktopOpenInAppOption[];
  loading: boolean;
  failed: boolean;
}

interface FilledPreviewNavigation {
  host: DesktopHostActions;
  navigator: DesktopFileNavigator;
  openRevision: number;
  session: string;
  root: string;
  path: string;
}

interface PendingWorkspaceFileAction {
  action: DesktopFileContextAction;
  application: string;
}

const FILE_MENU_ASSOCIATION_WAIT_MS: number = 300;
/** 普通文件菜单（预览头部）外宽；紧凑外框取自 Better Sidebar FileTree `.compactList` 实测值。 */
const FILE_CONTEXT_MENU_WIDTH: number = 216;
const FILE_CONTEXT_COMPACT_MIN_WIDTH: number = 156;
const FILE_CONTEXT_COMPACT_MAX_WIDTH: number = 360;
const FILE_CONTEXT_COMPACT_VIEWPORT_INSET: number = 24;
const FILE_CONTEXT_COMPACT_PAD: number = Sp.XS;
const FILE_CONTEXT_COMPACT_ROW_PAD: number = 6;
const FILE_CONTEXT_COMPACT_ICON: number = 12;
const FILE_CONTEXT_COMPACT_GAP: number = 5;
const PREVIEW_LINES: number = 400;
const FILE_ROW_HEIGHT: number = 30;
const FILE_HEADER_HEIGHT: number = 38;
const FILE_PATH_TOOLTIP_DELAY_MS: number = 350;
const PREVIEW_PATH_FADE_WIDTH: number = 28;
const FILE_PREVIEW_TOOL_TIPS: TipsOptions = { appearingTime: 500, disappearingTime: 0, enableArrow: false,
  systemMaterial: dialogMaterial() };
const FILE_PATH_CONTROL = new RegExp('[\\x00-\\x1f\\x7f]');
const FILE_PATH_SCHEME = new RegExp('^[A-Za-z][A-Za-z0-9+.-]*:');
const FILE_PATH_DRIVE = new RegExp('^[A-Za-z]:[/\\\\]');
const FILE_NAME_URL_SUFFIX = new RegExp('[?#].*$');
const FILE_TRAILING_SLASH = new RegExp('/+$');

function previewPathLeafStart(path: string): number {
  return Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
}

function previewFilePath(path: string): string {
  if (FILE_PATH_CONTROL.test(path) || path.startsWith('//')) { return ''; }
  if (FILE_PATH_DRIVE.test(path) || path.startsWith('\\\\')) { return path; }
  if (FILE_PATH_SCHEME.test(path)) { return ''; }
  return path.startsWith('/') || desktopWorkspaceRelativePath(path) ? path : '';
}

function previewFallbackName(name: string): string {
  const leaf = name.replace(FILE_NAME_URL_SUFFIX, '');
  return previewPathLeafStart(leaf) === 0 && !FILE_PATH_CONTROL.test(leaf) && !FILE_PATH_SCHEME.test(leaf) ? leaf : '';
}

/** 仅文件树（tree:）/ Search（result:）/ Root 使用 stock compact 外框；预览头部（preview）保持普通菜单外框。 */
export function fileContextCompact(key: string): boolean {
  return key === 'root' || key.startsWith('tree:') || key.startsWith('result:');
}

function imageName(name: string): boolean {
  return previewKindOf(name, 0) === PreviewKind.IMAGE || name.toLowerCase().endsWith('.bmp');
}

function pdfName(name: string): boolean { return name.toLowerCase().endsWith('.pdf'); }

function nextNavigatorFocus(rows: DesktopFileNavigatorRow[], path: string | undefined, down: boolean): number | undefined {
  const current = path === undefined ? -1 : rows.findIndex((row: DesktopFileNavigatorRow): boolean => row.path === path);
  if (path !== undefined && current === -1) { return undefined; }
  let next = current + (down ? 1 : -1);
  // 目录状态提示行与不可打开（other）行不可聚焦、不可选中（WebUI FileTree.tsx:264-272 的非按钮行）。
  while (next >= 0 && next < rows.length && (rows[next].note !== undefined || !rows[next].openable)) { next += down ? 1 : -1; }
  return next >= -1 && next < rows.length ? next : undefined;
}

/**
 * R265 Better Sidebar 0.33.0 行内动作承载：仅文件叶行在悬停/行焦点/动作钮焦点时经 onFileRowIntent(path, root, serial)
 * 申请快照，离开真实行/不可见/查询变化/右键菜单时以空 path 释放；点击动作钮先阻止冒泡再 onFileRowInvoke。
 * 图标交给既有 DesktopPluginArtwork 校验/解码并随组件释放（idle iconData + 可选 hoverIconData 已由上游着色）；
 * 无 ArkWeb、无轮询、无每行订阅。
 */
export interface DesktopFileRowUiItem {
  id: string;
  label: string;
  iconData: string;
  hoverIconData?: string;
}

export interface DesktopFileRowUiSnapshot {
  path: string;
  serial: number;
  rows: DesktopFileRowUiItem[];
}

/** 行内动作投影项（id 去重、label 回退 id、预拼 ForEach key）。 */
interface FilesPaneRowAction { id: string; label: string; iconData: string; hoverIconData: string; key: string; }

const FILE_ROW_ACTION_BUTTON: number = 20;
const FILE_ROW_ACTION_RADIUS: number = 4;
const FILE_ROW_ACTION_ICON: number = 14;

/**
 * 导航器快照是否与当前渲染内容逐字段一致（行/搜索命中/偏好/结果均按引用比较）。
 * 相同则跳过 @State 赋值，避免无变化的整列表 ForEach 重新 diff。
 */
function sameDesktopFileNavigatorView(previous: DesktopFileNavigatorView, view: DesktopFileNavigatorView): boolean {
  return previous.open === view.open && previous.width === view.width &&
    previous.rows === view.rows && previous.matches === view.matches && previous.query === view.query &&
    previous.preferences === view.preferences && previous.found === view.found && previous.searching === view.searching &&
    previous.rootLoading === view.rootLoading && previous.rootTruncated === view.rootTruncated &&
    previous.notice === view.notice && previous.searchNotice === view.searchNotice;
}

@Component
export struct DesktopFilesPane {
  host?: DesktopHostActions;
  ability?: common.UIAbilityContext;
  preferenceBook?: DesktopFileSearchPreferenceBook;
  @Prop @Watch('reset') sessionId: string = '';
  navigatorBook?: DesktopFileNavigatorBook;
  @Prop @Watch('watchNavigator') navigatorLink: DesktopFileNavigatorLink | undefined = undefined;
  @Prop @Watch('searchVisibilityChanged') shown: boolean = true;
  @Prop @Watch('openRequested') requested: DesktopFileNavigation | undefined = undefined;
  @Prop previewOnly: boolean = false;
  @Prop interactiveHtml: boolean = false;
  @Prop viewportWidth: number = 768;
  @Prop focusScope: string = '';
  @Prop directoryOpenTarget: DesktopDirectoryOpenTarget | undefined = undefined;
  @Prop @Watch('fileOpenOriginChanged') fileOpenOrigin: string = '';
  @Prop fileOpenLocale: string = 'en';
  @Prop codeFamily: string = 'monospace';
  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  bindPreviewRefresh?: (refresh: () => boolean) => (() => void);
  onHide: () => void = (): void => {};
  onOpenFile?: (path: string, name: string) => void;
  onOpenFileIn?: (path: string, name: string, floating: boolean) => void;
  /** 当前投递给原生菜单的原版文件动作行所属的菜单序号；与 fileMenu.serial 一致才渲染。 */
  @Prop originalFileMenuSerial: number = -1;
  /** 原版 file-actions 场景交回的行（扁平表，顺序即原版顺序）；空表表示还没就绪或已清空。 */
  @Prop originalFileMenuRows: DesktopNativePluginMenuItem[] = [];
  /** 原生菜单开场后按合法绝对路径异步启动原版场景；Web 慢不阻塞内置行。 */
  onOriginalFileMenuOpen?: (serial: number, session: string, path: string, root: string, isDir: boolean) => void;
  /** 菜单收尾时同步回调一次：actionId 非空表示选中了原版行，空串表示只收起场景。 */
  onOriginalFileMenuClose?: (serial: number, actionId: string) => void;
  @Prop canReferenceWorkspaceFile: boolean = false;
  readDocumentView?: () => DesktopDocumentViewState | undefined;
  onDocumentView?: (view: DesktopDocumentViewState) => void;
  onReferenceWorkspaceFile: (absolutePath: string) => void = (_absolutePath: string): void => {};
  // R265 行内动作桥：fileRowAvailable / 当前激活行快照；lease(path,root,serial) 空 path 取消；invoke(actionId,path,serial)。
  @Prop @Watch('fileRowAvailabilityChanged') fileRowAvailable: boolean = false;
  @Prop fileRowSnapshot: DesktopFileRowUiSnapshot | undefined = undefined;
  onFileRowIntent: (path: string, root: string, serial: number) => void = (_path: string, _root: string, _serial: number): void => {};
  onFileRowInvoke: (actionId: string, path: string, serial: number) => void = (_actionId: string, _path: string, _serial: number): void => {};

  @State private navigatorView: DesktopFileNavigatorView = emptyDesktopFileNavigatorView();
  @State private searchSettingsOpen: boolean = false;
  /**
   * 搜索栏显隐。WebUI 的 `FileNavigator.tsx:191` 是 `!page || state?.searchBarOpen === true`：
   * 文件页（FILES 页签）默认收起、由头部搜索按钮展开；预览页签里并排的导航器（!page）常显。
   */
  @State private searchBarOpen: boolean = false;
  // 搜索字段聚焦态（WebUI FilesBody.module.css:312-314 `.searchField:focus-within` 换 state-business-primary 描边）。
  @State private searchFieldFocused: boolean = false;
  /** 搜索栏工具钮悬停态（WebUI FilesBody.module.css:271-282 `.tool:hover` / `[aria-pressed]` / `[aria-expanded]`）。 */
  @State private hoveredSearchTool: string = '';
  @State private hoveredHeaderTool: string = '';
  /** 文件树行悬停态（WebUI FileTree.module.css:57-65 `.row:hover` interactive-bg-hover）。 */
  @State private hoveredFileRow: string = '';
  // R265 行内动作：激活/焦点来源（行按钮焦点、动作按钮焦点键 path+'\0'+actionId）与已发租约。
  @State private fileRowActivePath: string = '';
  @State private fileRowFocusPath: string = '';
  @State private fileRowActionFocusKey: string = '';
  private fileRowFocusRevision: number = 0;
  private fileRowLeaseSerial: number = 0;
  private fileRowLeaseActive: boolean = false;
  private fileRowLeasePath: string = '';
  private fileRowLeaseRoot: string = '';
  @State private draftSearchRules: DesktopFileSearchRule[] = [];
  @State private emptyHintOpen: boolean = false;
  @State private selected?: DesktopFileNavigatorRow = undefined;
  @State private previewPathHint: string = '';
  private previewPathHintTimer: number = -1;
  private previewPathHovered: boolean = false;
  private previewPathFocused: boolean = false;
  /** WebUI PathLabel：路径标签盒实测宽度（vp），仅由预览路径标签自身 onAreaChange 回报。 */
  @State private previewPathBoxWidth: number = 0;
  /** 单一当前路径的自然排版宽度缓存，随路径变化覆盖，离开页面清空。 */
  private previewPathMeasureLabel: string = '';
  private previewPathMeasureWidth: number = 0;
  @State private preview?: FilePreview = undefined;
  @State private htmlFile?: DesktopHtmlFile = undefined;
  @State private delimitedTable?: DesktopDelimitedTable = undefined;
  @State private workbook?: DesktopWorkbook = undefined;
  @State private delimitedProblem: string = '';
  @State private sourceHtml: boolean = false;
  @State private previewUri: string = '';
  @State private previewPath: string = '';
  @State private previewAssetVersion: number = 0;
  @State private documentViewState: DesktopDocumentViewState | undefined = undefined;
  @State private previewLoading: boolean = false;
  @State @Watch('previewProblemChanged') private previewError: string = '';
  @State @Watch('previewProblemChanged') private previewUnreachable: boolean = false;
  @State @Watch('previewProblemChanged') private previewTextFailure: DesktopFilePreviewFailure | undefined = undefined;
  @State private previewRetryHovered: boolean = false;
  /** 最近一次已播报的预览失败文案：单次播报、同一文案不重播。 */
  private announcedPreviewProblem: string = '';
  @State private previewUnpreviewable: boolean = false;
  @State private fileOpen: DocumentOpenState | undefined = undefined;
  @State private fileOpenBusy: boolean = false;
  private fileOpenGeneration: number = 0;
  private fileOpenRead?: RpcCancellation;
  @State private rawMarkdown: boolean = false;
  @State private previewWrap: boolean = true;
  @State private previewOffset: number = 1;
  /** 文本预览是否已经读到末页（滚到底续读的停止条件）。 */
  @State private previewEnded: boolean = false;
  /** 已加载的正文（续读时累加；换文件/跳行/刷新时重置）。 */
  private previewText: string = '';
  /** 已加载正文的首行号：续读时保持不变，行号才连续。 */
  @State private previewFirst: number = 1;
  @State private previewLines: number = 0;
  // 行号定位：待落地的目标行与下发给代码预览的跳转标记（token 让同一行再次打开也能重新跳）。
  @State private previewTargetLine: number = 0;
  @State private previewTargetToken: number = 0;
  private pendingPreviewLine: number = 0;
  @State private navigatorRowWidth: number = 0;
  @State private navigatorCurrent: string = '';
  @State private fileMenu?: WorkspaceFileMenu = undefined;
  /** 文件树菜单当前是否处于键盘焦点可见态（WebUI :focus-visible）：指针打开为 false。 */
  @State private fileMenuKeyboardModality: boolean = false;
  private fileMenuSerial: number = 0;
  private fileMenuRequestKey: string = '';
  private announcedSearch: string = '';
  private pendingFileAction?: PendingWorkspaceFileAction;
  /** 已选中的原版动作 id；空串表示没有选中，菜单收尾时据此决定 close 回调是否带 id。 */
  private pendingOriginalFileAction: string = '';
  /** 已经真正启动过原版场景的菜单序号；-1 表示没有待收尾的场景。 */
  private originalFileMenuStarted: number = -1;
  private fileMenuRead?: RpcCancellation;
  private fileAssociationUnsubscribe?: () => void;
  private readonly navigatorScroller: Scroller = new Scroller();
  private readonly navigatorSource: FilesPaneNavigatorSource = new FilesPaneNavigatorSource();
  /** 每行菜单目标按行对象缓存：同一条目在 hover/选中/菜单更新时不重复分配对象。 */
  private readonly fileTargetCache: WeakMap<DesktopFileNavigatorRow, WorkspaceFileMenuTarget> = new WeakMap();
  /** 每行 ForEach 键按行对象 + 查询串缓存：打开/宽度/搜索态更新时不再整列表重拼字符串。 */
  private readonly rowKeyCache: WeakMap<DesktopFileNavigatorRow, FilesPaneRowKeyEntry> = new WeakMap();
  private headerTargetKey: string = '';
  private headerTargetValue?: WorkspaceFileMenuTarget = undefined;
  private idleFileContextOptions?: ContextMenuOptions = undefined;
  private idleFileContextCompactOptions?: ContextMenuOptions = undefined;
  private navigatorDragWidth: number = 0;
  private revealNavigatorPath: string = '';
  private active: boolean = false;
  private navigatorBinding?: DesktopFileNavigator;
  private navigatorRoot: string = '';
  private navigatorListening?: () => void;
  private navigatorRelease?: () => void;
  private navigatorHolding: boolean = false;
  private searchSettingsRoot: string = '';
  private draftChanged: boolean = false;
  private searchTriggerFocused: boolean = false;
  private searchComposing: boolean = false;
  private navigatorFocusRevision: number = 0;
  private navigatorOpenRevision: number = 0;
  private navigatorFocusedRow: string = '';
  private previewRevision: number = 0;
  private delimitedTask?: taskpool.Task;
  private delimitedTimer: number = -1;
  private previewNeedsRefresh: boolean = false;
  private previewRenderedVersion: string = '';
  private previewWatchReady: boolean = false;
  private previewVerifyPending: boolean = false;
  private cancelPreviewWatch?: () => void;
  private previewWatchHost?: DesktopHostActions;
  private previewWatchPath: string = '';
  private previewWatchToken: number = 0;
  private releasePreviewRefresh?: () => void;

  aboutToAppear(): void {
    this.active = true;
    this.reset();
    this.releasePreviewRefresh = this.bindPreviewRefresh?.((): boolean => this.reloadPreview());
  }

  aboutToDisappear(): void {
    this.hoveredHeaderTool = '';
    this.previewPathBoxWidth = 0;
    this.previewPathMeasureLabel = '';
    this.previewPathMeasureWidth = 0;
    this.releasePreviewRefresh?.();
    this.releasePreviewRefresh = undefined;
    this.resetFileRowActions();
    this.stopNavigator();
    this.active = false;
    this.closePreview();
  }

  private reset(): void {
    this.stopNavigator();
    this.navigatorSource.reset([]);
    this.navigatorView = emptyDesktopFileNavigatorView();
    this.navigatorCurrent = '';
    this.revealNavigatorPath = '';
    this.closePreview();
    if (this.active && this.sessionId) {
      this.openRequested();
      this.watchNavigator();
    }
  }

  private openRequested(): void {
    const file = this.requested;
    if (this.active && file !== undefined && file.path.length > 0) {
      const line = file.line !== undefined && file.line > 0 ? Math.floor(file.line) : 0;
      if (this.selected?.path === file.path && this.selected?.name === file.name) {
        // 同一个文件再次带行号打开：不重载，直接定位。
        if (line > 0) { this.revealPreviewLine(line); }
        return;
      }
      this.pendingPreviewLine = line;
      const navigation = this.filledPreviewNavigation(file.path);
      this.openPreview({ path: file.path, name: file.name, directory: false, openable: true, depth: 0, expanded: false,
        loading: false }, navigation);
      if (this.navigatorView.open) { this.locatePreviewInNavigator(); }
    }
  }

  /** 让首页覆盖目标行：行落在页面中部，代码预览随后按标记滚到该行并短暂高亮。 */
  private previewPageStart(line: number): number {
    return line > 0 ? Math.max(1, line - Math.floor(PREVIEW_LINES / 2)) : 1;
  }

  private revealPreviewLine(line: number): void {
    if (line <= 0) { return; }
    if (line >= this.previewOffset && line < this.previewOffset + Math.max(this.previewLines, 1)) {
      this.previewTargetLine = line;
      this.previewTargetToken++;
      return;
    }
    const row = this.selected;
    if (row === undefined) { return; }
    this.pendingPreviewLine = line;
    this.loadPreview(row, this.previewPageStart(line)).catch((): void => {});
  }

  private args(path: string): Record<string, Object> {
    return { 'workspaceFileScopeId': this.sessionId, 'path': path };
  }

  private fileRoot(): string { return this.navigatorLink?.root ?? ''; }

  /**
   * 预览行对应的绝对路径。
   *
   * 【为什么需要】文件坞的行只带工作区内的相对路径（row.path）。拖出、复制图片、
   * 在文件夹中显示都要求绝对路径：真机上拖出曾因拿到裸文件名而生成
   * file://<bundle>/<文件名>，接收方打开报 13900002（No such file or directory）。
   */
  private absolutePathOf(relative: string): string {
    const rel: string = typeof relative === 'string' ? relative.trim() : '';
    if (rel.length === 0) { return ''; }
    if (rel.startsWith('/')) { return rel; }
    const root: string = this.fileRoot();
    if (root.length === 0) { return ''; }
    return root.endsWith('/') ? root + rel : root + '/' + rel;
  }

  private watchNavigator(): void {
    this.syncPreviewWatch();
    const link = this.navigatorLink;
    const book = this.navigatorBook;
    if (!this.active || !this.shown || link === undefined || !link.owner || !link.sessionId || book === undefined) {
      this.stopNavigator();
      return;
    }
    const navigator = book.get(link.owner, link.paneId, link.sessionId, this.host, this.preferenceBook);
    if (navigator === this.navigatorBinding) {
      if (this.navigatorRoot === link.root) { return; }
      this.resetFileRowActions();
      this.cancelFileMenu();
      if (this.searchSettingsOpen && this.searchSettingsRoot !== link.root) { this.closeSearchSettings(false); }
      this.navigatorRoot = link.root;
      navigator.setWorkspaceRoot(link.root);
      if (this.previewOnly && this.navigatorView.open) { this.locatePreviewInNavigator(); }
      return;
    }
    this.stopNavigator();
    this.navigatorBinding = navigator;
    this.navigatorRoot = link.root;
    navigator.setWorkspaceRoot(link.root);
    this.navigatorListening = navigator.subscribe((view: DesktopFileNavigatorView): void => { this.drawNavigator(view); });
    this.drawNavigator(navigator.snapshot());
  }

  private stopNavigator(): void {
    this.navigatorOpenRevision++;
    this.navigatorFocusedRow = '';
    this.resetFileRowActions();
    this.cancelFileMenu();
    this.closeSearchSettings(false);
    this.navigatorListening?.();
    this.navigatorListening = undefined;
    this.navigatorHolding = false;
    this.navigatorRelease?.();
    this.navigatorRelease = undefined;
    this.navigatorBinding = undefined;
    this.navigatorRoot = '';
  }

  private drawNavigator(view: DesktopFileNavigatorView): void {
    const previous = this.navigatorView;
    if (previous.open !== view.open) { this.navigatorOpenRevision++; }
    if (!view.open) { this.navigatorFocusedRow = ''; this.resetFileRowActions(); }
    if (previous.query !== view.query) { this.resetFileRowActions(); }
    if (!sameDesktopFileNavigatorView(previous, view)) { this.navigatorView = view; }
    // R15 F-02：快照等价（含搜索态未切换）时不重置懒加载数据源，避免每次 emit 全量 onDataReloaded。
    const changed = !sameDesktopFileNavigatorView(previous, view);
    const searchChanged = (previous.query.trim().length > 0) !== (view.query.trim().length > 0);
    if (changed || searchChanged) {
      this.navigatorSource.reset(view.query.trim() ? view.matches : view.rows);
    }
    if (previous.query !== view.query || previous.found !== view.found) { this.emptyHintOpen = false; }
    this.announceSearch(view);
    const holding = this.navigatorBinding !== undefined && (view.open || !this.previewOnly);
    if (holding !== this.navigatorHolding) {
      this.navigatorHolding = holding;
      if (holding) {
        this.restoreNavigatorScroll(!!view.query.trim());
        this.navigatorRelease = this.navigatorBinding?.hold();
        if (this.previewOnly) { this.locatePreviewInNavigator(); }
      } else {
        this.navigatorRelease?.();
        this.navigatorRelease = undefined;
      }
    } else if (holding) {
      const searching = !!view.query.trim();
      if (!!previous.query.trim() !== searching || (searching && previous.searching && !view.searching)) {
        this.restoreNavigatorScroll(searching);
      }
    }
    this.revealPreviewFile();
    this.syncFileRowLease();
  }

  /**
   * FileNavigator.tsx:518 状态容器 `aria-live="polite"`、:161 失败 `role="alert"`：
   * 搜索完成后失败/结果数/无匹配只播报一次；同一查询结果不重播，清空查询或重新搜索时复位。
   */
  private announceSearch(view: DesktopFileNavigatorView): void {
    let key = '';
    let message: Resource | undefined = undefined;
    if (view.query.trim().length > 0 && !view.searching) {
      if (view.searchNotice) {
        key = 'notice:' + view.query + ':' + view.searchNotice;
        message = $r('app.string.desktop_file_results_failed', view.searchNotice);
      } else if (view.found !== undefined) {
        if (view.found.count === 0) {
          key = 'empty:' + view.query;
          message = $r('app.string.desktop_file_results_empty');
        } else {
          key = 'count:' + view.query + ':' + String(view.found.count);
          message = $r('app.string.desktop_file_results_count', String(view.found.count));
        }
      }
    }
    if (key === this.announcedSearch) { return; }
    this.announcedSearch = key;
    if (message === undefined) { return; }
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = message;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** 预览失败/不可达文本单次播报（WebUI 预览失败 role="alert" 等价物），同文案不重复打断。 */
  private previewProblemChanged(): void {
    if (this.previewLoading) { return; }
    let message = '';
    if (this.previewTextFailure !== undefined) {
      message = desktopFilePreviewFailureText(this.previewTextFailure, this.fileOpenLocale);
    } else if (this.previewUnreachable) {
      const resource = $r('app.string.desktop_files_preview_unreachable');
      message = this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
    } else {
      message = this.previewError;
    }
    if (message === this.announcedPreviewProblem) { return; }
    this.announcedPreviewProblem = message;
    if (message === '') { return; }
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    try {
      const event: accessibility.EventInfo =
        new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private restoreNavigatorScroll(search: boolean): void {
    const navigator = this.navigatorBinding;
    if (navigator === undefined) { return; }
    const offset = navigator.scrollOffset(search);
    setTimeout((): void => {
      if (navigator === this.navigatorBinding && this.navigatorHolding && search === !!this.navigatorView.query.trim()) {
        this.navigatorScroller.scrollTo({ xOffset: 0, yOffset: offset, animation: false });
      }
    }, 0);
  }

  private captureNavigatorScroll(): void {
    if (this.navigatorHolding) {
      this.navigatorBinding?.saveScroll(!!this.navigatorView.query.trim(), this.navigatorScroller.currentOffset().yOffset);
    }
  }

  private refresh(): void { this.navigatorBinding?.refresh(); }

  private updateSearchPreferences(patch: DesktopFileSearchPreferencePatch): void {
    if (this.navigatorBinding?.updatePreferences(patch) === false) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_file_results_settings_failed') });
    }
  }

  private toggleSearchSettings(): void {
    if (this.searchSettingsOpen) { this.closeSearchSettings(true); return; }
    this.searchSettingsRoot = this.fileRoot();
    this.draftSearchRules = this.navigatorView.preferences.rules;
    this.draftChanged = false;
    this.searchSettingsOpen = true;
  }

  /**
   * 文件页头部的搜索开关（WebUI FilesBody.tsx:98-114）。
   *
   * 收起时把查询一并清掉：WebUI 只关栏不清 query，列表会停在「过滤后但没有任何筛选入口」
   * 的状态；原生这里选择关栏即恢复完整列表（差异已记入 docs/HANDOFF.md）。
   */
  private toggleSearchBar(): void {
    const open: boolean = !this.searchBarOpen;
    this.searchBarOpen = open;
    if (!open) {
      if (this.navigatorView.query.length > 0) { this.queueSearch(''); }
      this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFileSearchToggle'));
      return;
    }
    // 输入框要等这一帧渲染完才存在，下一拍再抢焦点。
    setTimeout((): void => {
      if (!this.active || !this.shown || !this.searchBarOpen) { return; }
      this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFileSearchInput'));
    }, 16);
  }

  private closeSearchSettings(refocus: boolean): void {
    if (!this.searchSettingsOpen) { return; }
    this.searchSettingsOpen = false;
    if (this.draftChanged) {
      if (this.fileRoot() === this.searchSettingsRoot) {
        this.updateSearchPreferences({ rules: this.draftSearchRules });
      } else if (this.searchSettingsRoot) {
        this.preferenceBook?.update(this.searchSettingsRoot, { rules: this.draftSearchRules });
      }
    }
    if (refocus && this.active && this.shown) {
      this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFileSearchSettingsToggle'));
    }
  }

  private searchVisibilityChanged(): void {
    if (!this.shown) { this.closePreviewPathHint(); this.resetFileRowActions(); }
    this.watchNavigator();
    this.fileOpenOriginChanged();
    if (!this.active || !this.shown) { return; }
    this.verifyPreviewAfterShow();
  }

  private queueSearch(value: string, force: boolean = false): void {
    if (value !== this.navigatorView.query) { this.cancelFileMenu(); this.resetFileRowActions(); }
    this.navigatorBinding?.queueSearch(value, force);
  }

  private select(row: DesktopFileNavigatorRow): void {
    if (!row.openable) { return; }
    if (!row.directory) {
      this.openPreview(row);
      return;
    }
    if (!this.navigatorView.query.trim() && row.expanded) { this.revealNavigatorPath = ''; }
    this.navigatorBinding?.toggleDirectory(row.path);
  }

  private fileFocusId(key: string): string { return key + this.focusScope; }

  private navigatorRowFocusId(path: string): string { return this.fileFocusId('desktopFileNavigatorRow-' + path); }

  /** 懒加载列表数据源（R13 P-11）：List 用 LazyForEach 消费，行数组仍由 navigatorRowList() 提供。 */
  private navigatorRows(): FilesPaneNavigatorSource {
    return this.navigatorSource;
  }

  private navigatorRowList(): DesktopFileNavigatorRow[] {
    return this.navigatorView.query.trim() ? this.navigatorView.matches : this.navigatorView.rows;
  }

  private requestNavigatorFocus(id: string): boolean {
    try {
      const focus = this.getUIContext().getFocusController();
      // The pre-IME handler consumes the arrow before ArkUI activates keyboard focus.
      if (!focus.isActive()) { focus.activate(true); }
      // R15 F10：requestFocus 返回 void，组件不在树/不可聚焦时抛 150001-150003；抛错即焦点未落地，如实回传 false。
      focus.requestFocus(id);
      return true;
    } catch (_) { return false; }
  }

  private moveNavigatorFocus(event: KeyEvent, path?: string): boolean {
    const down = event.keyCode === KeyCode.KEYCODE_DPAD_DOWN;
    if (!this.active || !this.shown || (this.previewOnly && !this.navigatorView.open) || this.searchSettingsOpen ||
      this.fileMenu !== undefined || (path === undefined && this.searchComposing) || event.type !== KeyType.Down ||
      (!down && event.keyCode !== KeyCode.KEYCODE_DPAD_UP) || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Shift']) === true) { return false; }
    const rows = this.navigatorRowList();
    const next = nextNavigatorFocus(rows, path, down);
    if (next === undefined) { return false; }
    const revision = ++this.navigatorFocusRevision;
    const binding = this.navigatorBinding;
    const query = this.navigatorView.query;
    const target = rows[next]?.path;
    const id = target === undefined ? this.fileFocusId('desktopFileSearchInput') : this.navigatorRowFocusId(target);
    const current = (): boolean => revision === this.navigatorFocusRevision && binding === this.navigatorBinding &&
      this.active && this.shown && (!this.previewOnly || this.navigatorView.open) && !this.searchSettingsOpen &&
      this.fileMenu === undefined && query === this.navigatorView.query && this.navigatorRowList()[next]?.path === target;
    // ArkUI may keep the input's focus when a focus request is made during pre-IME dispatch.
    setTimeout((): void => {
      if (!current()) { return; }
      if (target !== undefined) { this.navigatorScroller.scrollToIndex(next, false, ScrollAlign.AUTO); }
      this.requestNavigatorFocus(id);
      if (target === undefined) { return; }
      // R15 F10：LazyForEach 目标行可能在 scrollToIndex 后才挂载；逐帧核对 onFocus 落点（navigatorFocusedRow）并补发焦点。
      const settle = (remaining: number): void => {
        if (remaining <= 0) { return; }
        this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
          if (!current()) { return; }
          if (this.navigatorFocusedRow === target) { return; }
          this.requestNavigatorFocus(id);
          if (this.navigatorFocusedRow !== target) { settle(remaining - 1); }
        }));
      };
      settle(2);
    }, 0);
    return true;
  }

  private togglePreviewNavigator(): void {
    this.cancelFileMenu();
    const open = !this.navigatorView.open;
    if (!open) { this.closeSearchSettings(false); }
    this.navigatorBinding?.setOpen(open);
    if (!open) {
      this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFilePreviewNavigatorToggle'));
    }
  }

  private locatePreviewInNavigator(): void {
    this.navigatorCurrent = desktopFileNavigatorRelativePath(this.selected?.path ?? '', this.fileRoot());
    this.revealNavigatorPath = this.navigatorCurrent;
    this.revealPreviewFile();
  }

  private revealPreviewFile(): void {
    const path = this.revealNavigatorPath;
    const navigator = this.navigatorBinding;
    if (!path || navigator === undefined || !this.shown || !this.navigatorView.open ||
      this.navigatorView.query.trim()) { return; }
    const index = navigator.reveal(path);
    if (index === DESKTOP_FILE_REVEAL_PENDING) { return; }
    this.revealNavigatorPath = '';
    if (index >= 0) {
      setTimeout((): void => {
        if (navigator === this.navigatorBinding && this.shown && this.navigatorView.open &&
          this.navigatorCurrent === path && !this.navigatorView.query.trim()) {
          const current = this.navigatorView.rows.findIndex((row: DesktopFileNavigatorRow): boolean => row.path === path);
          if (current >= 0) { this.navigatorScroller.scrollToIndex(current, false, ScrollAlign.AUTO); }
        }
      }, 0);
    }
  }

  private navigatorMode(): DesktopFileNavigatorMode {
    return desktopFileNavigatorMode(this.navigatorRowWidth, this.viewportWidth);
  }

  private navigatorPanelWidth(): number {
    return desktopFileNavigatorBounds(this.navigatorRowWidth, this.navigatorView.width).width;
  }

  private resizePreviewNavigator(width: number): void {
    this.navigatorBinding?.setWidth(desktopFileNavigatorBounds(this.navigatorRowWidth, width).width);
  }

  private navigatorResizeKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    const bounds = desktopFileNavigatorBounds(this.navigatorRowWidth, this.navigatorView.width);
    switch (event.keyCode) {
      case KeyCode.KEYCODE_DPAD_LEFT: this.resizePreviewNavigator(bounds.width + 20); break;
      case KeyCode.KEYCODE_DPAD_RIGHT: this.resizePreviewNavigator(bounds.width - 20); break;
      case KeyCode.KEYCODE_MOVE_HOME: this.resizePreviewNavigator(bounds.minimum); break;
      case KeyCode.KEYCODE_MOVE_END: this.resizePreviewNavigator(bounds.maximum); break;
      default: return false;
    }
    return true;
  }

  private previewNavigatorKey(event: KeyEvent): boolean {
    if (!this.navigatorView.open || this.searchSettingsOpen || event.type !== KeyType.Down ||
      event.keyCode !== KeyCode.KEYCODE_ESCAPE || event.getModifierKeyState?.(['Ctrl']) === true ||
      event.getModifierKeyState?.(['Alt']) === true || event.getModifierKeyState?.(['Shift']) === true) { return false; }
    if (this.navigatorView.query.trim()) {
      this.queueSearch('');
      this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFileSearchInput'));
    } else {
      this.togglePreviewNavigator();
    }
    return true;
  }

  private stopPreviewWatch(): void {
    this.previewWatchToken++;
    this.previewWatchReady = false;
    this.previewVerifyPending = false;
    const cancel = this.cancelPreviewWatch;
    this.cancelPreviewWatch = undefined;
    this.previewWatchHost = undefined;
    this.previewWatchPath = '';
    cancel?.();
  }

  private previewWatchEnded(token: number, host: DesktopHostActions, path: string): void {
    if (token !== this.previewWatchToken || this.previewWatchHost !== host || this.previewWatchPath !== path) { return; }
    const pending = this.previewVerifyPending;
    const row = this.selected;
    const session = this.sessionId;
    const revision = this.previewRevision;
    const offset = this.previewOffset;
    this.stopPreviewWatch();
    if (!this.active || row === undefined || row.path !== path) { return; }
    if (pending && this.shown && this.previewRenderedVersion !== '' && this.host === host) {
      this.verifyPreviewVersion(host, session, row, path, this.previewWatchToken, revision, offset)
        .catch((): void => {});
      return;
    }
    this.previewNeedsRefresh = true;
  }

  private verifyPreviewAfterShow(): void {
    const row = this.selected;
    const host = this.host;
    if (!this.active || !this.shown || row === undefined || host === undefined) { return; }
    if (this.previewRenderedVersion === '') {
      if (!this.previewLoading && (this.previewNeedsRefresh || this.cancelPreviewWatch === undefined)) {
        this.previewNeedsRefresh = false;
        this.loadPreview(row, this.previewOffset).catch((): void => {});
      }
      return;
    }
    if (!this.hasLoadedPreview()) { return; }
    this.previewNeedsRefresh = false;
    const token = this.previewWatchToken;
    const path = row.path;
    this.previewVerifyPending = true;
    if (this.cancelPreviewWatch === undefined || this.previewWatchReady) {
      this.runPendingPreviewCheck(token, host, path, row);
    }
  }

  private runPendingPreviewCheck(token: number, host: DesktopHostActions, path: string,
    row: DesktopFileNavigatorRow): void {
    if (!this.previewVerifyPending) { return; }
    this.previewVerifyPending = false;
    if (!this.active || !this.shown || token !== this.previewWatchToken || this.host !== host ||
      this.selected?.path !== path || this.sessionId.length === 0 ||
      this.previewRenderedVersion === '') { return; }
    const session = this.sessionId;
    const revision = this.previewRevision;
    this.verifyPreviewVersion(host, session, row, path, token, revision, this.previewOffset)
      .catch((): void => {});
  }

  private async verifyPreviewVersion(host: DesktopHostActions, session: string,
    row: DesktopFileNavigatorRow, path: string, token: number, revision: number,
    offset: number): Promise<void> {
    const result = await host.call('workspaceFiles/stat', {
      'workspaceFileScopeId': session, 'path': path
    }).catch((): undefined => undefined);
    if (!this.active || !this.shown || token !== this.previewWatchToken || this.host !== host ||
      this.sessionId !== session || this.selected?.path !== path || row.path !== path ||
      revision !== this.previewRevision) { return; }
    let version: string = '';
    if (result !== undefined && result.ok) { version = getString(result.value, 'version') ?? ''; }
    if (result !== undefined && result.ok && version !== '' && version === this.previewRenderedVersion) { return; }
    const current = this.selected;
    if (current === undefined || current.path !== path) { return; }
    this.previewNeedsRefresh = false;
    this.loadPreview(current, offset).catch((): void => {});
  }

  private syncPreviewWatch(): void {
    const row = this.selected;
    const host = this.host;
    if (!this.active || row === undefined || host === undefined) {
      this.stopPreviewWatch();
      return;
    }
    if (!this.shown && this.previewRenderedVersion !== '') {
      this.stopPreviewWatch();
      return;
    }
    if (this.cancelPreviewWatch !== undefined && this.previewWatchHost === host && this.previewWatchPath === row.path) {
      return;
    }
    this.stopPreviewWatch();
    const token = this.previewWatchToken;
    const path = row.path;
    this.previewWatchHost = host;
    this.previewWatchPath = path;
    this.previewWatchReady = false;
    const stop = host.watch('workspaceFiles/changes', this.args(path), {
      onItem: (value: Object): void => {
        if (token !== this.previewWatchToken || this.host !== host || !this.active) { return; }
        if (this.selected?.path !== path) { return; }
        const kind = getString(value, 'kind') ?? '';
        if (kind === 'ready' || getString(value, 'type') === 'ready') {
          if (this.previewWatchHost !== host || this.previewWatchPath !== path) { return; }
          this.previewWatchReady = true;
          this.runPendingPreviewCheck(token, host, path, row);
          return;
        }
        if (kind !== 'change') { return; }
        if (!this.shown) { this.previewNeedsRefresh = true; return; }
        this.previewNeedsRefresh = false;
        this.loadPreview(row, this.previewOffset).catch((): void => {});
      },
      onError: (): void => { this.previewWatchEnded(token, host, path); },
      onEnd: (): void => { this.previewWatchEnded(token, host, path); }
    });
    if (token !== this.previewWatchToken) {
      stop?.();
      return;
    }
    if (stop === undefined) {
      this.stopPreviewWatch();
      return;
    }
    this.cancelPreviewWatch = stop;
  }

  private closePreview(): void {
    this.hoveredHeaderTool = '';
    this.closePreviewPathHint();
    this.previewPathHovered = false;
    this.previewPathFocused = false;
    this.invalidateFileOpen();
    this.previewUnpreviewable = false;
    this.stopDelimitedTask();
    if (this.fileMenu?.target.key === 'preview') { this.cancelFileMenu(); }
    this.stopPreviewWatch();
    this.previewRevision++;
    this.selected = undefined;
    this.previewTargetLine = 0;
    this.preview = undefined;
    this.htmlFile = undefined;
    this.delimitedTable = undefined;
    this.workbook = undefined;
    this.delimitedProblem = '';
    this.sourceHtml = false;
    this.previewUri = '';
    this.previewPath = '';
    this.previewNeedsRefresh = false;
    this.previewRenderedVersion = '';
    this.documentViewState = undefined;
    this.previewError = '';
    this.previewUnreachable = false;
    this.previewTextFailure = undefined;
    this.previewLoading = false;
    this.previewOffset = 1;
    this.previewLines = 0;
  }

  private hasLoadedPreview(): boolean {
    const name = this.selected?.name ?? '';
    return this.selected !== undefined && !this.previewLoading && !this.previewError &&
      !this.previewUnreachable &&
      (this.preview !== undefined || this.htmlFile !== undefined || this.delimitedTable !== undefined ||
        this.workbook !== undefined || (pdfName(name) && this.previewPath.length > 0) ||
        (imageName(name) && this.previewUri.length > 0));
  }

  private filledPreviewNavigation(path: string): FilledPreviewNavigation | undefined {
    const host = this.host;
    const navigator = this.navigatorBinding;
    const current = this.selected;
    if (!this.previewOnly || !this.shown || !this.navigatorView.open || this.navigatorMode() !== DesktopFileNavigatorMode.FILL ||
      host === undefined || navigator === undefined || current === undefined || !this.hasLoadedPreview() ||
      !previewFilePath(path)) { return undefined; }
    const root = this.fileRoot();
    const previousPath = desktopFileContextCopyPath(root, current.path) || current.path;
    const nextPath = desktopFileContextCopyPath(root, path) || path;
    if (previousPath === nextPath) { return undefined; }
    return { host: host, navigator: navigator, openRevision: this.navigatorOpenRevision,
      session: this.sessionId, root: root, path: path };
  }

  private finishFilledPreviewNavigation(navigation: FilledPreviewNavigation, revision: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || !this.shown || !this.previewOnly || this.previewRevision !== revision ||
        this.host !== navigation.host || this.sessionId !== navigation.session ||
        this.fileRoot() !== navigation.root || this.navigatorBinding !== navigation.navigator ||
        this.navigatorOpenRevision !== navigation.openRevision || this.selected?.path !== navigation.path ||
        this.requested?.path !== navigation.path || !this.hasLoadedPreview() || !this.navigatorView.open ||
        this.navigatorMode() !== DesktopFileNavigatorMode.FILL || this.searchSettingsOpen ||
        this.fileMenuRequestKey || this.fileMenu !== undefined) { return; }
      const returnFocus = this.navigatorFocusedRow.length > 0;
      navigation.navigator.setOpen(false);
      if (returnFocus) {
        try { this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFilePreviewNavigatorToggle')); }
        catch (_) {}
      }
    }));
  }

  private openPreview(row: DesktopFileNavigatorRow, navigation?: FilledPreviewNavigation): void {
    if (!row.openable) { return; }
    this.closePreview();
    this.rawMarkdown = false;
    this.previewWrap = true;
    this.selected = row;
    this.prepareFileOpen(row);
    const loaded = this.loadPreview(row, this.previewPageStart(this.pendingPreviewLine));
    if (navigation !== undefined) {
      const revision = this.previewRevision;
      loaded.then((): void => { this.finishFilledPreviewNavigation(navigation, revision); }).catch((): void => {});
    }
    this.syncPreviewWatch();
  }

  private reloadPreview(): boolean {
    const row = this.selected;
    if (!this.active || !this.shown || row === undefined || this.host === undefined ||
      (this.previewOnly && this.requested?.path !== row.path)) { return false; }
    if (!this.previewLoading) { this.loadPreview(row, this.previewOffset); }
    return true;
  }

  private async loadPreview(row: DesktopFileNavigatorRow, offset: number = 1, append: boolean = false): Promise<void> {
    const host = this.host;
    if (host === undefined) {
      return;
    }
    this.stopDelimitedTask();
    if (offset === 1) { this.previewEnded = false; }
    const revision = ++this.previewRevision;
    this.previewNeedsRefresh = false;
    this.previewVerifyPending = false;
    if (!append) { this.previewRenderedVersion = ''; }
    const visualAsset = pdfName(row.name) || imageName(row.name);
    this.previewLoading = !visualAsset || !this.previewPath;
    this.previewError = '';
    this.previewUnreachable = false;
    this.previewTextFailure = undefined;
    this.previewUnpreviewable = false;
    if (desktopWorkbookFormat(row.name)) {
      this.delimitedProblem = '';
      this.workbook = undefined;
      this.preview = undefined;
      await this.loadWorkbook(host, row.path, revision);
      return;
    }
    const format = desktopDelimitedFormat(row.name);
    if (format) {
      this.delimitedProblem = '';
      this.delimitedTable = undefined;
      this.preview = undefined;
      await this.loadDelimited(host, row.path, format, revision);
      return;
    }
    if (desktopIsHtmlFile(row.name) && !this.sourceHtml) {
      this.preview = undefined;
      this.htmlFile = undefined;
      await this.loadHtml(host, row.path, revision);
      return;
    }
    if (visualAsset || (previewKindOf(row.name, 0) === PreviewKind.BINARY && isSystemPreviewableName(row.name))) {
      const result = await host.call('workspaceFiles/stat', this.args(row.path));
      if (revision === this.previewRevision) {
        const path = result.ok ? getString(result.value, 'absolutePath') ?? '' : '';
        this.previewPath = path.startsWith('/') && !path.includes('\0') ? path : '';
        this.previewUri = this.previewPath ? uriFromPath(this.previewPath) : '';
        this.previewAssetVersion++;
        this.previewLoading = false;
        if (result.ok) {
          // 资源打不开时只置标记，文案在 PreviewBody 里取资源（$r 跟随应用内语言偏好）。
          this.previewUnreachable = (pdfName(row.name) ? this.previewPath : this.previewUri) === '';
          this.previewError = '';
          this.previewRenderedVersion = this.previewUnreachable ? '' : (getString(result.value, 'version') ?? '');
        } else {
          this.previewUnreachable = false;
          this.previewError = desktopHostProblem(result);
          this.previewRenderedVersion = '';
        }
      }
      return;
    }
    const range: Record<string, Object> = { 'limit': PREVIEW_LINES, 'offset': offset };
    const result = await host.call('workspaceFiles/read', {
      'workspaceFileScopeId': this.sessionId, 'path': row.path, 'range': range
    });
    if (revision === this.previewRevision) {
      this.previewLoading = false;
      if (result.ok) {
        const lines: number = getNumber(result.value, 'lines') ?? 0;
        const eof: boolean = getBoolean(result.value, 'eof') === true;
        /*
         * 已经到底：滚到末页后 onReachEnd 还会再请求一次，末尾正好整页时这一页是空的。
         * 此时**不能**把空页盖到已加载内容上（否则正文被清空），只记"到底"并停止后续请求。
         */
        if (offset > 1 && lines === 0) {
          this.previewEnded = true;
          return;
        }
        const projected = projectWorkspaceText(result.value, row.path, row.name, 0);
        const version = getString(result.value, 'version') ?? '';
        /*
         * 续读：WebUI 的文本预览是**累计追加**（滚到底 append 下一页），原生原先整页替换、
         * 滚动位置回顶。这里在"同一文件 + 紧接着上一页 + 已有内容"三条同时成立时改成拼接；
         * 其余路径（换文件、跳行、刷新、上一页）仍然替换并重置累加。
         */
        const continues: boolean = offset > 1 && this.previewText.length > 0 &&
          this.preview !== undefined && this.preview.path === row.path &&
          offset === this.previewOffset + this.previewLines;
        if (continues && version !== this.previewRenderedVersion) {
          // 追加页版本已变化或缺失：绝不把混合内容标成新版本，整页重读一次。
          this.loadPreview(row, 1).catch((): void => {});
          return;
        }
        if (continues) {
          const separator: string = this.previewText.endsWith('\n') ? '' : '\n';
          this.previewText = this.previewText + separator + projected.text;
          projected.text = this.previewText;
          this.previewLines = this.previewText.split('\n').length;
        } else {
          this.previewText = projected.text;
          this.previewFirst = offset;
          this.previewOffset = offset;
          this.previewLines = lines;
          this.previewRenderedVersion = version;
        }
        this.previewEnded = eof;
        this.preview = projected;
        const target = this.pendingPreviewLine;
        if (target > 0) {
          this.pendingPreviewLine = 0;
          this.revealPreviewLine(target);
        }
      } else {
        const code = result.error?.code ?? '';
        this.previewError = desktopHostProblem(result);
        if (this.preview === undefined) {
          this.previewTextFailure = { code: code, message: this.previewError,
            limit: getNumber(parseJson(result.error?.details ?? ''), 'limit') };
        }
        this.preview = undefined;
        this.previewRenderedVersion = '';
        this.previewUnpreviewable = desktopFilePreviewFailureRecourse(code) === 'open';
      }
    }
  }

  /**
   * 滚到底续读：WebUI 的 TextPreview 在滚到 `scrollTop + clientHeight >= scrollHeight - 1` 时
   * 自动加载下一页（TextPreview.tsx:384-385）。原生此前只有「下一页」按钮，滚到底就停住。
   *
   * 【边界】只在一整页取满（说明后面可能还有）且当前不在加载中时触发；末页取不满就不再请求，
   * 避免到底后对每个滚动帧打一次空读。
   */
  private loadMorePreview(): void {
    const row = this.selected;
    if (!this.active || !this.shown || row === undefined || this.host === undefined || this.previewLoading) { return; }
    if (this.preview === undefined || this.previewEnded || this.previewLines < PREVIEW_LINES) { return; }
    this.loadPreview(row, this.previewOffset + this.previewLines, true).catch((): void => {});
  }

  private markdownPreviewLinkScope(): string {
    if (!this.active || !this.shown || !this.previewOnly || this.previewLoading || this.rawMarkdown ||
      this.preview?.kind !== PreviewKind.MARKDOWN || !this.focusScope || !this.sessionId) {
      return '';
    }
    return 'desktopDocumentPreviewLink-' +
      JSON.stringify([this.focusScope, this.sessionId, this.previewRevision, this.previewOffset]);
  }

  private markdownPreviewDirectory(): string {
    const path = this.selected?.path ?? '';
    if (!path.startsWith('/')) { return ''; }
    return path.slice(0, Math.max(1, path.lastIndexOf('/')));
  }

  private stopDelimitedTask(): void {
    clearTimeout(this.delimitedTimer);
    this.delimitedTimer = -1;
    const task = this.delimitedTask;
    this.delimitedTask = undefined;
    if (task !== undefined) {
      try { taskpool.cancel(task); } catch (_) {}
    }
  }

  private async loadDelimited(host: DesktopHostActions, path: string, format: string, revision: number): Promise<void> {
    const response = await host.readWorkspaceBytes(this.sessionId, path, DESKTOP_TABLE_MAX_BYTES)
      .catch((): undefined => undefined);
    if (!this.active || revision !== this.previewRevision) { return; }
    const metadata = getRecord(response?.value, 'metadata');
    const bytes = getField(response?.value, 'data');
    const length = getNumber(metadata, 'bytes');
    if (response?.ok !== true || !(bytes instanceof ArrayBuffer) || getNumber(metadata, 'offset') !== 0 ||
      getBoolean(metadata, 'eof') !== true || (length !== undefined && length !== bytes.byteLength)) {
      const stat = response?.error?.code !== 'workspace-file/too-large' ?
        await host.call('workspaceFiles/stat', this.args(path)).catch((): undefined => undefined) : undefined;
      if (!this.active || revision !== this.previewRevision) { return; }
      this.delimitedProblem = response?.error?.code === 'workspace-file/too-large' ||
        (getNumber(stat?.value, 'bytes') ?? 0) > DESKTOP_TABLE_MAX_BYTES ? 'tooLarge' : 'invalid';
      this.previewLoading = false;
      return;
    }
    const task = new taskpool.Task(parseDesktopDelimitedBytes, bytes, format === 'CSV' ? ',' : '\t',
      DESKTOP_TABLE_MAX_BYTES, DESKTOP_TABLE_MAX_CELLS);
    this.delimitedTask = task;
    this.delimitedTimer = setTimeout((): void => {
      if (this.delimitedTask !== task) { return; }
      this.stopDelimitedTask();
      this.delimitedProblem = 'timeout';
      this.previewLoading = false;
    }, DESKTOP_TABLE_TIMEOUT_MS);
    try {
      const result = await taskpool.execute(task);
      if (this.delimitedTask !== task || !this.active || revision !== this.previewRevision) { return; }
      const table = this.deserializeTable(getRecord(result, 'table'));
      this.delimitedTable = table;
      this.delimitedProblem = table === undefined ? getString(result, 'problem') || 'invalid' : '';
      this.previewRenderedVersion = table === undefined ? '' : (getString(metadata, 'version') ?? '');
      this.previewAssetVersion++;
    } catch (_) {
      if (this.delimitedTask !== task || !this.active || revision !== this.previewRevision) { return; }
      this.delimitedProblem = 'invalid';
      this.previewRenderedVersion = '';
    } finally {
      if (this.delimitedTask === task) {
        this.delimitedTask = undefined;
        clearTimeout(this.delimitedTimer);
        this.delimitedTimer = -1;
        this.previewLoading = false;
      }
    }
  }

  private deserializeTable(table: Object | undefined): DesktopDelimitedTable | undefined {
    const rawRows = getArray(table, 'rows');
    const columns = getNumber(table, 'columns') ?? 0;
    if (rawRows === undefined || !Number.isSafeInteger(columns) || columns <= 0 || !rawRows.length ||
      rawRows.length * columns > DESKTOP_TABLE_MAX_CELLS) { return undefined; }
    const rows: string[][] = [];
    for (const rawRow of rawRows) {
      if (!Array.isArray(rawRow) || rawRow.length === 0 || rawRow.length > columns) { return undefined; }
      const row: string[] = [];
      for (let column = 0; column < rawRow.length; column++) {
        const value: Object = rawRow[column];
        if (typeof value !== 'string') { return undefined; }
        row.push(value);
      }
      rows.push(row);
    }
    return { rows: rows, columns: columns };
  }

  private delimitedNotice(): ResourceStr {
    switch (this.delimitedProblem) {
      case 'tooLarge': return $r('app.string.desktop_table_too_large');
      case 'timeout': return $r('app.string.desktop_table_timeout');
      case 'encoding': return $r('app.string.desktop_table_encoding');
      case 'busy': return $r('app.string.desktop_table_busy');
      default: return $r('app.string.desktop_table_invalid');
    }
  }

  private async loadWorkbook(host: DesktopHostActions, path: string, revision: number): Promise<void> {
    const response = await host.call('workspaceFiles/spreadsheet', this.args(path), 22000, 32 * 1024 * 1024 + 64 * 1024)
      .catch((): undefined => undefined);
    if (!this.active || revision !== this.previewRevision) { return; }
    this.workbook = response?.ok ? readDesktopWorkbook(response.value) : undefined;
    this.previewRenderedVersion = '';
    if (response !== undefined && response.ok && this.workbook !== undefined) {
      this.previewRenderedVersion = getString(response.value, 'version') ?? '';
    }
    switch (response?.error?.code) {
      case 'spreadsheet/too-large':
      case 'workspace-file/too-large': this.delimitedProblem = 'tooLarge'; break;
      case 'spreadsheet/timeout': this.delimitedProblem = 'timeout'; break;
      case 'spreadsheet/busy': this.delimitedProblem = 'busy'; break;
      default: this.delimitedProblem = 'invalid'; break;
    }
    this.previewAssetVersion++;
    this.previewLoading = false;
  }

  private async loadHtml(host: DesktopHostActions, path: string, revision: number): Promise<void> {
    let file: DesktopHtmlFile | undefined;
    try { file = await readDesktopHtmlFile(host, this.sessionId, path, DESKTOP_HTML_PACKAGE_BYTES); } catch (_) {}
    if (!this.active || revision !== this.previewRevision) { return; }
    this.htmlFile = file;
    this.previewRenderedVersion = file?.version ?? '';
    this.previewAssetVersion++;
    this.previewLoading = false;
  }

  private toggleHtmlSource(): void {
    const selected = this.selected;
    if (selected === undefined) { return; }
    this.sourceHtml = !this.sourceHtml;
    this.htmlFile = undefined;
    this.preview = undefined;
    this.previewRenderedVersion = '';
    this.previewNeedsRefresh = false;
    this.loadPreview(selected).catch((): void => {});
  }

  private invalidateFileOpen(): void {
    this.fileOpenGeneration++;
    this.fileOpenRead?.cancel();
    this.fileOpenRead = undefined;
    this.fileOpen = undefined;
  }

  private fileOpenOriginChanged(): void {
    this.invalidateFileOpen();
    const row = this.selected;
    if (row !== undefined) { this.prepareFileOpen(row); }
  }

  private fileOpenCurrent(host: DesktopHostActions, rowPath: string, generation: number): boolean {
    return this.active && this.shown && this.host === host && this.selected?.path === rowPath &&
      this.fileOpenGeneration === generation;
  }

  private async prepareFileOpen(row: DesktopFileNavigatorRow): Promise<void> {
    const host = this.host;
    const generation = this.fileOpenGeneration;
    const session = this.sessionId;
    if (host === undefined || !session || !this.active || !this.shown || row.directory || !row.openable) { return; }
    if (!(await host.canOpenWorkspacePath()) || !this.fileOpenCurrent(host, row.path, generation)) { return; }
    const cancellation = new RpcCancellation();
    this.fileOpenRead = cancellation;
    const path = await host.verifiedWorkspaceFilePath(session, row.path, cancellation);
    if (this.fileOpenRead !== cancellation || !this.fileOpenCurrent(host, row.path, generation)) { return; }
    this.fileOpenRead = undefined;
    if (!path) { return; }
    this.fileOpen = { path: path, apps: [], loading: true, failed: false };
    this.refreshFileApplications(host, row.path, path, generation);
  }

  private async refreshFileApplications(host: DesktopHostActions, rowPath: string, path: string, generation: number): Promise<void> {
    if (!this.fileOpenCurrent(host, rowPath, generation) || this.fileOpen?.path !== path) { return; }
    this.fileOpenRead?.cancel();
    const cancellation = new RpcCancellation();
    this.fileOpenRead = cancellation;
    const apps = await host.workspacePathApplications(path, cancellation);
    if (this.fileOpenRead !== cancellation || !this.fileOpenCurrent(host, rowPath, generation)) { return; }
    this.fileOpenRead = undefined;
    this.fileOpen = { path: path, apps: apps ?? [], loading: false, failed: apps === undefined };
  }

  private previewFileOpenTarget(): DesktopDirectoryOpenTarget | undefined {
    const host = this.host;
    const row = this.selected;
    const state = this.fileOpen;
    const generation = this.fileOpenGeneration;
    if (host === undefined || row === undefined || state === undefined || !this.active || !this.shown) { return undefined; }
    const preferred = state.apps.find((app: DesktopOpenInAppOption): boolean => app.systemDefault === true) ?? state.apps[0];
    return {
      origin: this.fileOpenOrigin, path: state.path, apps: state.apps,
      preferredId: preferred?.id ?? '', locale: this.fileOpenLocale, shortcut: '',
      disabled: this.fileOpenBusy, loading: state.loading, failed: state.failed,
      onPrepare: (): void => { this.refreshFileApplications(host, row.path, state.path, generation); },
      onOpen: (id: string, explicitChoice: boolean): void => {
        this.invokePreviewFileOpen(host, row.path, state.path, generation, false, id, explicitChoice);
      },
      onReveal: (): void => { this.invokePreviewFileOpen(host, row.path, state.path, generation, true); }
    };
  }

  private async invokePreviewFileOpen(host: DesktopHostActions, rowPath: string, path: string, generation: number,
    reveal: boolean, appId: string = '', explicitChoice: boolean = false): Promise<void> {
    const state = this.fileOpen;
    if (this.fileOpenBusy || state === undefined || state.loading || state.path !== path ||
      !this.fileOpenCurrent(host, rowPath, generation)) { return; }
    const app = state.apps.find((candidate: DesktopOpenInAppOption): boolean => candidate.id === appId);
    if (!reveal && app === undefined) { return; }
    const application = !reveal && app !== undefined && (explicitChoice || app.systemDefault !== true) ? app.id : '';
    this.fileOpenBusy = true;
    try {
      const opened = await host.openWorkspacePath(path, reveal, application);
      if (!opened && this.fileOpenCurrent(host, rowPath, generation)) {
        this.getUIContext().getPromptAction().showToast({ message: reveal ?
          desktopFileRevealError(this.fileOpenLocale) : desktopOpenInAppError(this.fileOpenLocale) });
      }
    } finally { this.fileOpenBusy = false; }
  }

  private async openSystem(row: DesktopFileNavigatorRow): Promise<void> {
    const ability = this.ability;
    const revision = this.previewRevision;
    let previewUri = this.previewUri;
    if (ability !== undefined && !previewUri && desktopWorkbookFormat(row.name)) {
      const result = await this.host?.call('workspaceFiles/stat', this.args(row.path))
        .catch((): undefined => undefined);
      if (!this.active || revision !== this.previewRevision) { return; }
      const path = result?.ok ? getString(result.value, 'absolutePath') ?? '' : '';
      if (path.startsWith('/') && !path.includes('\0')) { previewUri = uriFromPath(path); }
    }
    if (ability === undefined || !previewUri ||
      !(await openSystemPreview(ability, previewUri, row.name, mimeTypeForName(row.name)))) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_files_preview_failed') });
    }
  }

  private documentView(): DesktopDocumentViewState | undefined {
    return this.readDocumentView?.() ?? this.documentViewState;
  }

  private saveDocumentView(view: DesktopDocumentViewState): void {
    if (this.shown && this.selected !== undefined) {
      this.documentViewState = view;
      this.onDocumentView?.(view);
    }
  }

  private searchEmptyHint(): ResourceStr {
    const hidden = !this.navigatorView.preferences.showHidden;
    const excluded = this.navigatorView.preferences.rules.some((rule: DesktopFileSearchRule): boolean => rule.enabled);
    const ignored = this.navigatorView.preferences.respectGitignore;
    if (hidden && excluded) {
      return ignored ? $r('app.string.desktop_file_results_hint_all') : $r('app.string.desktop_file_results_hint_both');
    }
    if (hidden) {
      return ignored ? $r('app.string.desktop_file_results_hint_hidden_ignored') : $r('app.string.desktop_file_results_hint_hidden');
    }
    if (excluded) {
      return ignored ? $r('app.string.desktop_file_results_hint_excluded_ignored') : $r('app.string.desktop_file_results_hint_excluded');
    }
    return ignored ? $r('app.string.desktop_file_results_hint_ignored') : '';
  }

  @Builder
  private SearchSettingsPopup() {
    Column() {
      DesktopFileSearchSettings({ rules: this.draftSearchRules, respectGitignore: this.navigatorView.preferences.respectGitignore,
        maxListHeight: 310, onChange: (rules: DesktopFileSearchRule[]): void => {
          this.draftSearchRules = rules;
          this.draftChanged = true;
        }, onRespectGitignore: (value: boolean): void => { this.updateSearchPreferences({ respectGitignore: value }); },
        onClose: (refocus: boolean): void => { this.closeSearchSettings(refocus); },
        isTriggerFocused: (): boolean => this.searchTriggerFocused })
    }.width(328).constraintSize({ maxWidth: '100%' })
  }

  @Builder
  private SearchBar() {
    Row({ space: 3 }) {
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_workspace_search_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          .colorFilter(this.searchSettingsOpen || this.hoveredSearchTool === 'settings' ?
            $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
      }.key('desktopFileSearchSettingsToggle').id(this.fileFocusId('desktopFileSearchSettingsToggle'))
        .width(24).height(24).padding(0).borderRadius(Radius.S)
        .backgroundColor(this.searchSettingsOpen || this.hoveredSearchTool === 'settings' ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .accessibilityText($r('app.string.desktop_file_search_settings_trigger')).accessibilitySelected(this.searchSettingsOpen)
        .onFocus((): void => { this.searchTriggerFocused = true; })
        .onBlur((): void => { this.searchTriggerFocused = false; })
        .onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })
        .focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => { this.toggleSearchSettings(); })
        .bindPopup(this.searchSettingsOpen, { builder: this.SearchSettingsPopup(), placement: Placement.BottomLeft,
          enableArrow: false, focusable: true, autoCancel: true, mask: false,
          systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
          onStateChange: (event): void => { if (!event.isVisible) { this.closeSearchSettings(false); } } }).hoverEffect(HoverEffect.None)
      TextInput({ text: this.navigatorView.query, placeholder: $r('app.string.desktop_file_results_placeholder') })
        .key('desktopFileSearchInput').id(this.fileFocusId('desktopFileSearchInput'))
        .height(30).layoutWeight(1).backgroundColor(Color.Transparent)
        .accessibilityText($r('app.string.desktop_file_results_placeholder'))
        .padding({ left: 1, right: 1 }).onChange((value: string, preview?: PreviewText): void => {
          this.searchComposing = (preview?.value.length ?? 0) > 0;
          this.queueSearch(value);
        })
        .onFocus((): void => { this.searchFieldFocused = true; })
        .onBlur((): void => { this.searchComposing = false; this.searchFieldFocused = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.moveNavigatorFocus(event))
        .onKeyEvent((event: KeyEvent): boolean => {
          if (event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE && this.navigatorView.query) {
            this.queueSearch('');
            return true;
          }
          return false;
        })
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image(this.navigatorView.preferences.showHidden ? $r('app.media.dsh_secret_eye') : $r('app.media.dsh_secret_eye_off'))
          .width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          .colorFilter(this.navigatorView.preferences.showHidden || this.hoveredSearchTool === 'hidden' ?
            $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
      }.key('desktopFileSearchHidden').width(24).height(24).padding(0).borderRadius(Radius.S)
        .backgroundColor(this.navigatorView.preferences.showHidden || this.hoveredSearchTool === 'hidden' ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .accessibilityText($r('app.string.desktop_file_results_hidden')).accessibilitySelected(this.navigatorView.preferences.showHidden)
        .onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'hidden' : ''; })
        .focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => { this.updateSearchPreferences({ showHidden: !this.navigatorView.preferences.showHidden }); })
        .hoverEffect(HoverEffect.None)
      if (this.navigatorView.query) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_workspace_search_clear')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter(this.hoveredSearchTool === 'clear' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.key('desktopFileSearchClear').width(24).height(24).padding(0).borderRadius(Radius.S)
          .backgroundColor(this.hoveredSearchTool === 'clear' ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_file_results_clear')).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'clear' : ''; })
          .onClick((): void => {
            this.queueSearch('');
            this.getUIContext().getFocusController().requestFocus(this.fileFocusId('desktopFileSearchInput'));
          }).hoverEffect(HoverEffect.None)
      }
    }.width('100%').height(30).padding({ left: 2, right: 2 }).borderRadius(Radius.M)
      // WebUI FilesBody.module.css:300-314 `.searchField{background:bg-layer-1;border:0.5px solid border-l4}`，
      // 聚焦 `:focus-within` 换 state-business-primary 描边。
      .backgroundColor($r('app.color.desktop_surface_layer1'))
      .border({ width: 0.5, color: this.searchFieldFocused ? $r('app.color.desktop_state_business_primary') :
        $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private EmptyHintPopup() {
    Text(this.searchEmptyHint()).fontSize(Fs.CAPTION).padding(8).constraintSize({ maxWidth: 280 })
      .fontColor($r('sys.color.font_primary'))
  }

  @Builder
  private SearchStatus() {
    if (this.navigatorView.searchNotice) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_file_results_failed', this.navigatorView.searchNotice)).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
        Button($r('app.string.desktop_file_results_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopFileSearchRetry').height(28).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.queueSearch(this.navigatorView.query, true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S).fontSize(Fs.COMPACT)
      }.alignItems(HorizontalAlign.Start).width('100%').padding(8)
    } else if (this.navigatorView.found !== undefined) {
      // WebUI FilesBody.module.css:375-385 `.searchStatus{min-height:18;padding:2px 18px 0;color:tertiary}`
      // → 计数行左缩进 18、tertiary、下内边距 0，行高下限 18。
      Text($r('app.string.desktop_file_results_count', String(this.navigatorView.found.count))).key('desktopFileSearchCount')
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary')).padding({ left: 18, top: 2, bottom: 0 })
        .constraintSize({ minHeight: 18 })
      if (this.navigatorView.found.count === 0) {
        Row({ space: 6 }) {
          Text($r('app.string.desktop_file_results_empty')).key('desktopFileSearchEmpty')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          if (this.searchEmptyHint() !== '') {
            Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image($r('app.media.dsh_file_search_info')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            }.key('desktopFileSearchEmptyHint').width(26).height(26).padding(0).borderRadius(Radius.S)
              .accessibilityText($r('app.string.desktop_file_results_hint_label')).focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.emptyHintOpen = !this.emptyHintOpen; })
              .bindPopup(this.emptyHintOpen, { builder: this.EmptyHintPopup(), placement: Placement.Bottom,
                enableArrow: false, systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
                onStateChange: (event): void => { if (!event.isVisible) { this.emptyHintOpen = false; } } }).hoverEffect(HoverEffect.Auto)
          }
        }.padding({ left: 8, top: 6 })
      }
    }
  }

  private fileTarget(row: DesktopFileNavigatorRow): WorkspaceFileMenuTarget {
    const cached = this.fileTargetCache.get(row);
    if (cached !== undefined) { return cached; }
    const target: WorkspaceFileMenuTarget = { key: (row.spans === undefined ? 'tree:' : 'result:') + row.path,
      path: row.path, name: row.name, directory: row.directory };
    this.fileTargetCache.set(row, target);
    return target;
  }

  private headerFileTarget(): WorkspaceFileMenuTarget {
    const file = this.selected;
    const rawRoot = this.fileRoot();
    const cacheKey = (file === undefined ? 'root\0' : 'file\0' + file.path + '\0' + file.name + '\0') + rawRoot;
    if (this.headerTargetKey === cacheKey && this.headerTargetValue !== undefined) { return this.headerTargetValue; }
    const root = rawRoot.replace(FILE_TRAILING_SLASH, '');
    const target: WorkspaceFileMenuTarget = file === undefined ?
      { key: 'root', path: '.', name: root.slice(root.lastIndexOf('/') + 1) || rawRoot, directory: true } :
      { key: 'preview', path: file.path, name: file.name, directory: false };
    this.headerTargetKey = cacheKey;
    this.headerTargetValue = target;
    return target;
  }

  private previewHeadingPath(): string {
    const file = this.selected;
    if (file === undefined) { return ''; }
    const resolved = previewFilePath(this.fileOpen?.path ?? '') || previewFilePath(this.previewPath);
    const route = previewFilePath(file.path);
    return resolved || (route ? (desktopFileContextCopyPath(this.fileRoot(), route) || route) : '');
  }

  private previewHeadingLabel(): string {
    return this.previewHeadingPath() || previewFallbackName(this.selected?.name ?? '');
  }

  private previewHeadingDirectory(): string {
    const label = this.previewHeadingLabel();
    return label.slice(0, previewPathLeafStart(label));
  }

  private previewHeadingName(): string {
    const label = this.previewHeadingLabel();
    return label.slice(previewPathLeafStart(label));
  }

  /** WebUI PathLabel：按完整路径量自然排版宽（单行 12fp Normal），只缓存当前路径这一项。 */
  private previewPathNaturalWidth(): number {
    const label = this.previewHeadingLabel();
    if (label === this.previewPathMeasureLabel) { return this.previewPathMeasureWidth; }
    this.previewPathMeasureLabel = label;
    this.previewPathMeasureWidth = 0;
    if (label.length === 0) { return 0; }
    try {
      const ui = this.getUIContext();
      const measured = ui.getMeasureUtils().measureTextSize({
        textContent: label, fontSize: Fs.CAPTION, fontWeight: FontWeight.Normal, maxLines: 1
      });
      const widthVp = ui.px2vp(Number(measured.width ?? 0));
      if (Number.isFinite(widthVp) && widthVp > 0) {
        this.previewPathMeasureWidth = Math.ceil(widthVp * 1000) / 1000;
      }
    } catch (_) {}
    return this.previewPathMeasureWidth;
  }

  private previewPathTextWidth(): Length {
    const width = this.previewPathNaturalWidth();
    return width > 0 ? width : '100%';
  }

  /** WebUI：inner.offsetWidth > outer.clientWidth 才启用右对齐切尾与左缘 28vp 遮罩。 */
  private previewPathClipped(): boolean {
    const width = this.previewPathNaturalWidth();
    return width > 0 && this.previewPathBoxWidth > 0 && width > this.previewPathBoxWidth;
  }

  /** CSS mask-image: linear-gradient(90deg, transparent, black 28px)；盒宽小于 28vp 时夹到右缘。 */
  private previewPathMaskStops(): Array<[ResourceColor, number]> {
    return [[Color.Transparent, 0],
      [Color.Black, Math.min(1, PREVIEW_PATH_FADE_WIDTH / Math.max(1, this.previewPathBoxWidth))]];
  }

  private fileHeadingAccessibilityText(): string {
    const label = this.previewHeadingLabel() || (this.selected === undefined ? this.headerFileTarget().name : '');
    return label || (this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_dock_file_tab').id) ?? '');
  }

  private closePreviewPathHint(): void {
    if (!this.shown) {
      this.previewPathHovered = false;
      this.previewPathFocused = false;
    }
    if (this.previewPathHintTimer !== -1) {
      clearTimeout(this.previewPathHintTimer);
      this.previewPathHintTimer = -1;
    }
    this.previewPathHint = '';
  }

  private hoverPreviewPath(hovered: boolean): void {
    this.previewPathHovered = hovered;
    this.syncPreviewPathHint();
  }

  private focusPreviewPath(focused: boolean): void {
    this.previewPathFocused = focused;
    this.syncPreviewPathHint();
  }

  private syncPreviewPathHint(): void {
    const selected = this.selected;
    if ((!this.previewPathHovered && !this.previewPathFocused) || selected === undefined ||
      !this.active || !this.shown || this.fileMenuRequestKey || this.fileMenu !== undefined) {
      this.closePreviewPathHint();
      return;
    }
    if (this.previewPathHintTimer !== -1 ||
      (this.previewPathHint && this.previewPathHint === this.previewHeadingPath())) { return; }
    this.closePreviewPathHint();
    const host = this.host;
    const session = this.sessionId;
    this.previewPathHintTimer = setTimeout((): void => {
      this.previewPathHintTimer = -1;
      if ((this.previewPathHovered || this.previewPathFocused) && this.active && this.shown &&
        this.host === host && this.sessionId === session &&
        this.selected?.path === selected.path && !this.fileMenuRequestKey && this.fileMenu === undefined) {
        this.previewPathHint = this.previewHeadingPath();
      }
    }, FILE_PATH_TOOLTIP_DELAY_MS);
  }

  private fileMenuCurrent(target: WorkspaceFileMenuTarget, serial: number, session: string,
    root: string, host: DesktopHostActions | undefined): boolean {
    return serial === this.fileMenuSerial && this.active && this.shown &&
      this.sessionId === session && this.host === host && this.fileRoot() === root &&
      (target.key !== 'preview' || target.path === this.selected?.path);
  }

  private async waitFirstFileAssociation(query: Promise<void>): Promise<void> {
    let timer = -1;
    try {
      await Promise.race([query, new Promise<void>((resolve: () => void): void => {
        timer = setTimeout(resolve, FILE_MENU_ASSOCIATION_WAIT_MS);
      })]);
    } finally {
      if (timer >= 0) { clearTimeout(timer); }
    }
  }

  private async showFileMenu(target: WorkspaceFileMenuTarget, offset: Position, rowFocusId?: string,
    keyboardOpened: boolean = false): Promise<void> {
    if (!this.active || !this.shown || !this.sessionId || this.fileMenuRequestKey === target.key ||
      (target.key === 'root' && !this.fileRoot())) { return; }
    this.cancelFileMenu();
    this.fileMenuKeyboardModality = keyboardOpened;
    if (target.key === 'preview') { this.closePreviewPathHint(); }
    this.fileMenuRequestKey = target.key;
    this.suspendFileRowForMenu();
    if (rowFocusId !== undefined) {
      this.navigatorFocusRevision++;
      this.requestNavigatorFocus(rowFocusId);
    }
    const serial = this.fileMenuSerial;
    const session = this.sessionId;
    const root = this.fileRoot();
    const host = this.host;
    const cancellation = new RpcCancellation();
    this.fileMenuRead = cancellation;
    const fallback = desktopFileContextCopyPath(root, target.path);
    let authorized = '';
    let desktop = false;
    if (target.directory) {
      const metadata = await host?.call('workspaceFiles/stat', this.args(target.path), 8000,
        32768, true, cancellation).catch((): undefined => undefined);
      const absolutePath = getString(metadata?.value, 'absolutePath') ?? '';
      authorized = metadata?.ok && absolutePath.startsWith('/') && !absolutePath.includes('\0') ? absolutePath : '';
      if (metadata?.error?.code === 'workspace-file/not-regular-file' &&
        getString(parseJson(metadata.error.details), 'kind') === 'directory') { authorized = fallback; }
    } else if (host !== undefined) {
      const availability = host.canOpenWorkspacePath();
      authorized = await host.verifiedWorkspaceFilePath(session, target.path, cancellation);
      desktop = !!authorized && await availability;
    }
    if (!this.fileMenuCurrent(target, serial, session, root, host)) {
      if (serial === this.fileMenuSerial) { this.cancelFileMenu(); }
      return;
    }
    this.fileMenuRead = undefined;
    let query: Promise<void> | undefined;
    if (desktop && host !== undefined) {
      const cached = host.cachedWorkspacePathApplications(authorized);
      query = host.refreshFileContextApplications(authorized);
      if (cached === undefined) { await this.waitFirstFileAssociation(query); }
    }
    if (!this.fileMenuCurrent(target, serial, session, root, host)) {
      if (serial === this.fileMenuSerial) { this.cancelFileMenu(); }
      return;
    }
    const apps = desktop ? host?.cachedWorkspacePathApplications(authorized) : undefined;
    this.fileMenu = { target: target, session: session, root: root, host: host, serial: serial, authorized: authorized,
      desktop: desktop, apps: apps, copyPath: authorized || fallback, offset: offset };
    // 权限校验与 fileMenu 落地之后再启动原版场景：内置行先可用，原版行随后由 @Prop 补进来。
    const original = this.originalActionPath(this.fileMenu);
    if (original.length > 0) {
      this.startOriginalFileMenu(target, serial, session, root, host, original, target.directory);
    }
    if (query !== undefined && host !== undefined) {
      this.fileAssociationUnsubscribe = host.observeWorkspacePathApplications(authorized, (): void => {
        if (!this.fileMenuCurrent(target, serial, session, root, host) || this.fileMenu?.serial !== serial) { return; }
        const next = host.cachedWorkspacePathApplications(authorized);
        if (next === this.fileMenu?.apps) { return; }
        this.fileMenu = { target: target, session: session, root: root, host: host, serial: serial, authorized: authorized,
          desktop: desktop, apps: next, copyPath: authorized || fallback, offset: offset };
      });
    }
  }

  /**
   * 原版文件动作场景的异步开场。
   *
   * 只在这一份菜单仍然有效时调用宿主；Web 侧加载 / 桥接都发生在回调之后，
   * 不 await、不占住这一次右键，内置行不用等原版就绪。
   */
  private startOriginalFileMenu(target: WorkspaceFileMenuTarget, serial: number, session: string,
    root: string, host: DesktopHostActions | undefined, path: string, isDir: boolean): void {
    const open = this.onOriginalFileMenuOpen;
    if (open === undefined) { return; }
    setTimeout((): void => {
      if (!this.fileMenuCurrent(target, serial, session, root, host) || this.fileMenu?.serial !== serial) { return; }
      this.originalFileMenuStarted = serial;
      open(serial, session, path, root.replace(/\\/g, '/'), isDir);
    }, 0);
  }

  private fileMenuMouse(event: MouseEvent, target: WorkspaceFileMenuTarget, height: number, rowFocusId?: string): void {
    if (event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press) { event.stopPropagation(); }
    else if (event.action === MouseAction.Release) {
      event.stopPropagation();
      this.showFileMenu(target, { x: event.x, y: event.y - height }, rowFocusId);
    }
  }

  private fileMenuKey(event: KeyEvent, target: WorkspaceFileMenuTarget): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Ctrl']) === true || !(event.keyCode === KeyCode.KEYCODE_MENU ||
        (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true))) {
      return false;
    }
    event.stopPropagation();
    this.showFileMenu(target, { x: 0, y: 0 }, undefined, true);
    return true;
  }

  /** 菜单内任意方向键/激活键即进入键盘焦点可见态，后续焦点行沿用 WebUI 的 hover 填充。 */
  private noteFileMenuKey(event: KeyEvent): boolean {
    if (event.type === KeyType.Down && !this.fileMenuKeyboardModality) { this.fileMenuKeyboardModality = true; }
    return false;
  }

  /** 文件树 / 工作区根 / 搜索树走原版 compact 文件档；预览头部 TextPreview 走普通 MenuOverlay。 */
  private fileMenuUsesFileProfile(): boolean {
    return fileContextCompact(this.fileMenu?.target.key ?? '');
  }

  private fileMenuFocusVisible(): boolean {
    return this.fileMenuUsesFileProfile() && this.fileMenuKeyboardModality;
  }

  private fileMenuRowKey(event: KeyEvent): boolean {
    return this.fileMenuUsesFileProfile() ? this.noteFileMenuKey(event) : false;
  }

  /** 指针移到菜单行时退出键盘可见态，避免焦点行与 hover 行双亮。 */
  private hoverFileMenuRow(hovered: boolean): void {
    if (hovered && this.fileMenuUsesFileProfile() && this.fileMenuKeyboardModality) {
      this.fileMenuKeyboardModality = false;
    }
  }

  private cancelPendingFileRowMenu(event: KeyEvent, row: DesktopFileNavigatorRow): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Alt']) === true || event.getModifierKeyState?.(['Ctrl']) === true ||
      event.getModifierKeyState?.(['Shift']) === true || !this.active || !this.shown || this.fileMenu !== undefined ||
      this.fileMenuRequestKey !== this.fileTarget(row).key) { return false; }
    this.cancelFileMenu();
    this.resumeHoverFileRow();
    event.stopPropagation();
    return true;
  }

  private fileMenuTouch(event: GestureEvent, target: WorkspaceFileMenuTarget, height: number, rowFocusId?: string): void {
    const point = event.fingerList[0];
    if (point !== undefined) { this.showFileMenu(target, { x: point.localX, y: point.localY - height }, rowFocusId); }
  }

  private fileContextOptions(key: string): ContextMenuOptions {
    const visible = this.fileMenu;
    const compact = fileContextCompact(key);
    // 文件树 / Search / Root 走 stock compact 外框（12vp）；预览头部（TextPreview kind='file'）保持普通菜单外框 16vp。
    const radius = compact ? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;
    if (visible?.target.key !== key) {
      const cached = compact ? this.idleFileContextCompactOptions : this.idleFileContextOptions;
      if (cached !== undefined) { return cached; }
      const idle: MenuOptions = desktopMenuOptions(Placement.BottomLeft, radius);
      const options: ContextMenuOptions = { placement: Placement.BottomLeft, borderRadius: radius,
        systemMaterial: idle.systemMaterial };
      if (compact) { this.idleFileContextCompactOptions = options; } else { this.idleFileContextOptions = options; }
      return options;
    }
    const options: MenuOptions = desktopMenuOptions(Placement.BottomLeft, radius);
    const serial = visible.serial;
    return { placement: Placement.BottomLeft, borderRadius: radius,
      systemMaterial: options.systemMaterial, offset: visible.offset,
      onDisappear: (): void => { this.finishFileMenu(serial); } };
  }

  private cancelFileMenu(originalActionId: string = ''): void {
    // 先取走场景序号再清状态：close 回调同步且只发一次，重入的清理不会再发第二遍。
    const originalSerial = this.originalFileMenuStarted;
    this.originalFileMenuStarted = -1;
    this.fileMenuSerial++;
    this.fileMenuRequestKey = '';
    this.fileMenuKeyboardModality = false;
    this.fileMenuRead?.cancel();
    this.fileMenuRead = undefined;
    this.fileAssociationUnsubscribe?.();
    this.fileAssociationUnsubscribe = undefined;
    this.pendingFileAction = undefined;
    this.pendingOriginalFileAction = '';
    this.fileMenu = undefined;
    // 普通清理只回调空串（收起旧 serial 的场景）；带 id 的收口只来自 finishFileMenu。
    if (originalSerial >= 0) { this.onOriginalFileMenuClose?.(originalSerial, originalActionId); }
  }

  private chooseFileAction(action: DesktopFileContextAction, serial: number, application: string): void {
    if (this.fileMenu?.serial === serial) {
      this.pendingOriginalFileAction = '';
      this.pendingFileAction = { action: action, application: application };
    }
  }

  private chooseOriginalFileAction(id: string, serial: number): void {
    if (this.fileMenu?.serial !== serial || this.originalFileMenuSerial !== serial ||
      !this.originalFileMenuRows.some((row: DesktopNativePluginMenuItem): boolean =>
        row.id === id && !row.disabled && !row.hasChildren)) { return; }
    this.pendingFileAction = undefined;
    this.pendingOriginalFileAction = id;
  }

  private finishFileMenu(serial: number): void {
    const menu = this.fileMenu;
    if (menu === undefined || menu.serial !== serial) { return; }
    // 先校验这一份菜单是否仍然有效，再同步收尾；失效时只按空串收起场景，不执行任何动作。
    const current = this.fileMenuCurrent(menu.target, serial, menu.session, menu.root, menu.host);
    const action = this.pendingFileAction;
    const original = current ? this.pendingOriginalFileAction : '';
    this.cancelFileMenu(original);
    if (original.length > 0) { return; }
    if (action !== undefined) { this.runFileAction(menu, action.action, action.application); }
    this.resumeHoverFileRow();
  }

  private originalActionPath(menu: WorkspaceFileMenu | undefined): string {
    return menu === undefined ? '' : desktopOriginalFileActionPath(menu.root, menu.copyPath || menu.target.path);
  }

  private async runFileAction(menu: WorkspaceFileMenu, action: DesktopFileContextAction, application: string): Promise<void> {
    if (!this.active || !this.shown || menu.session !== this.sessionId || menu.host !== this.host ||
      menu.root !== this.fileRoot() || (menu.target.key === 'preview' && menu.target.path !== this.selected?.path)) { return; }
    const ability = this.ability;
    const host = this.host;
    const source: DesktopReferenceSource | undefined = host === undefined || !menu.authorized ? undefined :
      { host: host, sessionId: menu.session, path: menu.target.path, absolutePath: menu.authorized };
    const toast = this.getUIContext().getPromptAction();
    try {
      switch (action) {
        case DesktopFileContextAction.SIDEBAR:
        case DesktopFileContextAction.FLOAT:
          if (menu.authorized) {
            this.onOpenFileIn?.(menu.target.path, menu.target.name, action === DesktopFileContextAction.FLOAT);
          }
          break;
        case DesktopFileContextAction.REVEAL:
          if (!menu.target.directory && menu.desktop) {
            await this.invokeFileContextDesktop(menu, true, application);
            break;
          }
          if (!menu.target.directory && (!this.fileMenuHasLocalReveal(menu) || this.fileOpenBusy)) { break; }
          if (!menu.authorized || ability === undefined || openFileLocation(ability, menu.authorized) !== 'ok') {
            toast.showToast({ message: $r('app.string.desktop_file_context_reveal_failed') });
          }
          break;
        case DesktopFileContextAction.OPEN:
          await this.invokeFileContextDesktop(menu, false, application);
          break;
        case DesktopFileContextAction.COPY_PATH:
          if (menu.copyPath) {
            const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, menu.copyPath);
            await pasteboard.getSystemPasteboard().setData(data);
            toast.showToast({ message: $r('app.string.desktop_file_context_copied') });
          }
          break;
        case DesktopFileContextAction.COPY_IMAGE:
          if (source !== undefined) {
            await copyDesktopReferenceImage(source);
            toast.showToast({ message: $r('app.string.desktop_file_context_copied') });
          }
          break;
        case DesktopFileContextAction.DOWNLOAD:
          if (ability !== undefined && source !== undefined && await saveDesktopReferenceFile(ability, source, menu.target.name)) {
            toast.showToast({ message: $r('app.string.desktop_file_context_downloaded') });
          }
          break;
        case DesktopFileContextAction.ADD_TO_CHAT:
          if (this.canReferenceWorkspaceFile && menu.copyPath) { this.onReferenceWorkspaceFile(menu.copyPath); }
          break;
      }
    } catch (_) {
      if (this.active && menu.session === this.sessionId) {
        toast.showToast({ message: action === DesktopFileContextAction.DOWNLOAD ?
          $r('app.string.desktop_file_context_download_failed') : $r('app.string.desktop_file_context_copy_failed') });
      }
    }
  }

  private async invokeFileContextDesktop(menu: WorkspaceFileMenu, reveal: boolean, application: string): Promise<void> {
    const host = menu.host;
    if (this.fileOpenBusy || host === undefined || !menu.desktop || !menu.authorized) { return; }
    this.fileOpenBusy = true;
    try {
      const opened = await host.openWorkspacePath(menu.authorized, reveal, application);
      if (!opened && this.active && this.shown && menu.session === this.sessionId && menu.host === this.host) {
        this.getUIContext().getPromptAction().showToast({ message: reveal ?
          desktopFileRevealError(this.fileOpenLocale) : desktopOpenInAppError(this.fileOpenLocale) });
      }
    } finally { this.fileOpenBusy = false; }
  }

  private menuFileDefault(menu: WorkspaceFileMenu | undefined): DesktopOpenInAppOption | undefined {
    return menu?.apps?.find((app: DesktopOpenInAppOption): boolean => app.systemDefault === true);
  }

  private fileMenuHasLocalReveal(menu: WorkspaceFileMenu): boolean {
    return this.ability !== undefined && menu.host?.isLoopbackHost() === true && menu.authorized.startsWith('/');
  }

  private pathFileItems(): DesktopFileContextItem[] {
    const menu = this.fileMenu;
    const verified = !!menu?.authorized;
    const items = desktopFileContextPathItems(menu?.target.directory === true, verified && this.ability !== undefined,
      verified && this.onOpenFileIn !== undefined, !!menu?.copyPath);
    if (menu !== undefined && !menu.target.directory) {
      const desktop = verified && menu.desktop === true && !this.fileOpenBusy;
      items.forEach((item: DesktopFileContextItem): void => {
        if (item.action === DesktopFileContextAction.REVEAL) {
          item.enabled = verified && !this.fileOpenBusy && (desktop || this.fileMenuHasLocalReveal(menu));
        }
        else if (item.action === DesktopFileContextAction.OPEN) {
          item.enabled = desktop && (menu.apps === undefined || this.menuFileDefault(menu) !== undefined);
        }
      });
    }
    return items;
  }

  private fileTransferItems(): DesktopFileContextItem[] {
    const menu = this.fileMenu;
    const native = !!menu?.authorized && this.ability !== undefined && this.host !== undefined;
    return desktopFileContextTransferItems(mimeTypeForName(menu?.target.name ?? '').startsWith('image/'), native, native);
  }

  private fileContextTitle(action: DesktopFileContextAction): ResourceStr {
    switch (action) {
      case DesktopFileContextAction.SIDEBAR: return $r('app.string.desktop_file_context_sidebar');
      case DesktopFileContextAction.FLOAT: return $r('app.string.desktop_file_context_float');
      case DesktopFileContextAction.REVEAL:
        if (this.fileMenu?.target.directory === true) { return $r('app.string.desktop_file_context_reveal'); }
        const labels = desktopWorkspaceMenuLabels(this.fileOpenLocale);
        return this.fileMenu?.host?.hasWorkspaceFinder() === true ? labels.revealInFinder : labels.reveal;
      case DesktopFileContextAction.OPEN:
        const app = this.menuFileDefault(this.fileMenu);
        return app === undefined ? desktopFileContextDefaultLabel(this.fileOpenLocale) :
          desktopOpenInAppTitle(this.fileOpenLocale, app.label);
      case DesktopFileContextAction.COPY_PATH:
        return this.fileMenu?.target.directory ? $r('app.string.desktop_file_context_copy_folder') :
          $r('app.string.desktop_file_context_copy_file');
      case DesktopFileContextAction.COPY_IMAGE: return $r('app.string.desktop_file_preview_copy_image');
      case DesktopFileContextAction.DOWNLOAD: return $r('app.string.desktop_file_context_download');
      case DesktopFileContextAction.ADD_TO_CHAT: return $r('app.string.desktop_file_context_reference');
    }
  }

  private fileContextIcon(action: DesktopFileContextAction): ResourceStr {
    if (action === DesktopFileContextAction.OPEN) {
      return this.menuFileDefault(this.fileMenu)?.icon ?? $r('app.media.dsh_reference_menu_right_up');
    }
    switch (action) {
      case DesktopFileContextAction.SIDEBAR: return $r('app.media.dsh_file_context_sidebar');
      case DesktopFileContextAction.FLOAT: return $r('app.media.dsh_reference_menu_right_up');
      case DesktopFileContextAction.REVEAL: return $r('app.media.dsh_reference_menu_folder_open');
      case DesktopFileContextAction.DOWNLOAD: return $r('app.media.dsh_session_download');
      case DesktopFileContextAction.ADD_TO_CHAT: return $r('app.media.dsh_reference_menu_plus');
      default: return $r('app.media.dsh_session_copy');
    }
  }

  private fileContextLabelText(label: ResourceStr): string {
    if (typeof label === 'string') { return label; }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
    } catch (_) { return ''; }
  }

  private fileContextTextWidth(text: string): number {
    if (text.length === 0) { return 0; }
    try {
      const ui = this.getUIContext();
      const width: number = ui.px2vp(ui.getMeasureUtils().measureText({ textContent: text, fontSize: Fs.MICRO,
        fontWeight: 400 }));
      return Number.isFinite(width) && width > 0 ? width : 0;
    } catch (_) { return 0; }
  }

  private fileContextRowWidth(label: ResourceStr, icon: boolean): number {
    return FILE_CONTEXT_COMPACT_ROW_PAD * 2 + (icon ? FILE_CONTEXT_COMPACT_ICON + FILE_CONTEXT_COMPACT_GAP : 0) +
      this.fileContextTextWidth(this.fileContextLabelText(label));
  }

  private fileContextNativeRowWidth(items: DesktopFileContextItem[]): number {
    let width: number = 0;
    for (const item of items) {
      width = Math.max(width, this.fileContextRowWidth(this.fileContextTitle(item.action), true));
    }
    return width;
  }

  private fileContextOriginalRowWidth(): number {
    if (!this.originalFileMenuAttached()) { return 0; }
    // 只需原版 raw 行的标签与图标列占位；不调用 originalFileMenuProjection，避免为量宽重算 artwork 指纹。
    const columns: DesktopMenuIconColumnRow[] = [];
    for (const row of this.originalFileMenuRows) {
      const icon = this.originalFileMenuIcon(row.iconKey);
      const artwork: string = icon === undefined && row.iconData !== undefined ? row.iconData : '';
      columns.push({ hasIcon: icon !== undefined || artwork.length > 0, separatorBefore: row.separatorBefore });
    }
    const reserveIcons = desktopMenuIconColumns(columns);
    let width: number = 0;
    for (let index = 0; index < this.originalFileMenuRows.length; index++) {
      const row = this.originalFileMenuRows[index];
      if (row === undefined) { continue; }
      width = Math.max(width, this.fileContextRowWidth(row.label, reserveIcons[index] === true));
    }
    return width;
  }

  /** 菜单建构时合并两种行序的共同行集合测一次内容宽，再收敛到 stock `.compactList` 的 156..360 与视口两侧 24。 */
  private fileContextMenuWidth(): number {
    const menu = this.fileMenu;
    let rows: number = 0;
    if (menu !== undefined) {
      rows = Math.max(rows, this.fileContextNativeRowWidth(this.pathFileItems()));
      if (menu.target.directory !== true) {
        rows = Math.max(rows, this.fileContextNativeRowWidth(this.fileTransferItems()));
        rows = Math.max(rows,
          this.fileContextRowWidth(this.fileContextTitle(DesktopFileContextAction.ADD_TO_CHAT), true));
      }
      rows = Math.max(rows, this.fileContextOriginalRowWidth());
    }
    const available: number = Math.max(1, this.viewportWidth - FILE_CONTEXT_COMPACT_VIEWPORT_INSET);
    const minimum: number = Math.min(FILE_CONTEXT_COMPACT_MIN_WIDTH, available);
    const maximum: number = Math.max(minimum, Math.min(FILE_CONTEXT_COMPACT_MAX_WIDTH, available));
    const outer: number = rows + FILE_CONTEXT_COMPACT_PAD * 2;
    return Math.min(maximum, Math.max(minimum, Math.ceil(outer)));
  }

  /** 原版结构化叶行沿用侧栏内联插件行的已知图标键映射；未知键保持无图标。 */
  private originalFileMenuIcon(key: string): Resource | undefined {
    switch (key) {
      case 'workspace.copy':
      case 'session-log-download.copy': return $r('app.media.dsh_session_copy');
      case 'session-log-download.download': return $r('app.media.dsh_session_download');
      case 'session-log-download.feedback': return $r('app.media.dsh_feedback_paper_plane_outline');
      default: return undefined;
    }
  }

  /**
   * 与 SettingsPane.desktopNavHostScope 同款的 32 位 FNV-1a 短指纹：
   * 仅在 artwork 非空时用于 ForEach key，使 iconData 变化可刷新又不把整段 12 KiB URI 拼进 key。
   */
  private originalFileMenuArtworkKey(value: string): string {
    let hash: number = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash = (hash ^ value.charCodeAt(i)) >>> 0;
      hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
    }
    return 'h' + hash.toString(16) + '-' + value.length;
  }

  /** 原版结构化叶行一次投影图标列与 artwork，避免逐行每帧重复判定；未知图标键且无 artwork 时保持无图标。 */
  private originalFileMenuProjection(): OriginalFileMenuProjection[] {
    const columns: DesktopMenuIconColumnRow[] = [];
    const rows: OriginalFileMenuRow[] = [];
    for (const row of this.originalFileMenuRows) {
      const icon = this.originalFileMenuIcon(row.iconKey);
      const artwork = icon === undefined && row.iconData !== undefined ? row.iconData : '';
      rows.push({
        id: row.id, parentId: row.parentId, label: row.label, shortcutLabel: row.shortcutLabel,
        commandId: row.commandId, detail: row.detail, disabled: row.disabled, checked: row.checked,
        danger: row.danger, separatorBefore: row.separatorBefore, hasChildren: row.hasChildren,
        iconKey: row.iconKey, artwork: artwork,
        artworkKey: artwork.length > 0 ? this.originalFileMenuArtworkKey(artwork) : ''
      });
      columns.push({ hasIcon: icon !== undefined || artwork.length > 0,
        separatorBefore: row.separatorBefore });
    }
    const reserveIcons = desktopMenuIconColumns(columns);
    const projection: OriginalFileMenuProjection[] = [];
    for (let index = 0; index < rows.length; index++) {
      const item = rows[index];
      if (item === undefined) { continue; }
      projection.push({ item: item, reserveIcon: reserveIcons[index] === true });
    }
    return projection;
  }

  @Builder
  private FileContextItem(action: DesktopFileContextAction, enabled: boolean, serial: number, application: string,
    separatorBefore: boolean) {
    DesktopMenuRow({
      label: this.fileContextTitle(action),
      icon: this.fileContextIcon(action),
      rowEnabled: enabled,
      fileProfile: this.fileMenuUsesFileProfile(),
      focusRing: !this.fileMenuUsesFileProfile(),
      fileFocusVisible: this.fileMenuFocusVisible(),
      separatorBefore: separatorBefore,
      rowId: 'desktopFileContext-' + action + '-' + this.focusScope,
      onHoverRow: (hovered: boolean): void => { this.hoverFileMenuRow(hovered); },
      onKeyRow: (event: KeyEvent): boolean => this.fileMenuRowKey(event),
      onChoose: (): void => { if (enabled) { this.chooseFileAction(action, serial, application); } }
    })
  }

  /** 原版行是否属于当前这一份菜单：序号对齐、行非空且目标路径仍通过绝对路径校验。 */
  private originalFileMenuAttached(): boolean {
    const menu = this.fileMenu;
    return menu !== undefined && this.originalFileMenuSerial === menu.serial &&
      this.originalFileMenuRows.length > 0 && this.originalActionPath(menu).length > 0;
  }

  @Builder
  private OriginalFileMenuItem(row: OriginalFileMenuRow, serial: number, reserveIcon: boolean,
    separatorBefore: boolean) {
    // 结构化叶行保留既有禁用/层级守卫，只复用共享行度量、图标键、危险态与分隔；不推断子级契约。
    DesktopMenuRow({
      label: row.label,
      reserveIcon: reserveIcon,
      icon: this.originalFileMenuIcon(row.iconKey),
      leadingArtwork: row.artwork,
      rowEnabled: !row.disabled && !row.hasChildren,
      danger: row.danger,
      fileProfile: this.fileMenuUsesFileProfile(),
      focusRing: !this.fileMenuUsesFileProfile(),
      fileFocusVisible: this.fileMenuFocusVisible(),
      separatorBefore: separatorBefore,
      rowId: 'desktopFileContext-original-' + serial + '-' + row.id,
      onHoverRow: (hovered: boolean): void => { this.hoverFileMenuRow(hovered); },
      onKeyRow: (event: KeyEvent): boolean => this.fileMenuRowKey(event),
      onChoose: (): void => {
        if (!row.disabled && !row.hasChildren) { this.chooseOriginalFileAction(row.id, serial); }
      }
    })
  }

  /**
   * 未改 Better Sidebar 0.33.0 原版文件树 Menu 的受支持动作相对位置：
   * open / reveal / 直接打开与 download（目录先上传 / 新建）→ 独立分隔 + 外部文件动作（原版插件组）→ copy / mutation。
   * 仅对有原版文件动作的树行 / 工作区根菜单按此重排；预览头部（target.key === 'preview'）与无插件行保持既有行顺序。
   */
  private fileContextOriginalMenuOrder(): boolean {
    return this.originalFileMenuAttached() && this.fileMenu?.target.key !== 'preview';
  }

  /** 原生 opening 行：沿用 pathFileItems 的启用守卫，只把末尾的 copy path 留给原版插件组之后。 */
  private fileContextOpeningItems(): DesktopFileContextItem[] {
    return this.pathFileItems().filter((item: DesktopFileContextItem): boolean =>
      item.action !== DesktopFileContextAction.COPY_PATH);
  }

  /** 原生 copy path 行：复用 pathFileItems 的同一枚启用判定（canCopyPath），不另起权限口径。 */
  private fileContextCopyPathItems(): DesktopFileContextItem[] {
    return this.pathFileItems().filter((item: DesktopFileContextItem): boolean =>
      item.action === DesktopFileContextAction.COPY_PATH);
  }

  @Builder
  private FileContextMenuRows() {
    if (this.fileContextOriginalMenuOrder()) {
      // 原版文件树菜单相对位置：原生 opening → 既有 transfer → 原版插件组（带已有首行分隔）→ copy path → addToChat。
      this.FileContextOpeningRows()
      if (this.fileMenu?.target.directory !== true) { this.FileContextTransferRows() }
      this.FileContextOriginalRows()
      this.FileContextCopyPathRows()
      if (this.fileMenu?.target.directory !== true) { this.FileContextAddToChatRow() }
    } else {
      // 无原版插件行或预览头部：保持原生既有行顺序（path → transfer → addToChat → 原版插件组）。
      this.FileContextPathRows()
      if (this.fileMenu?.target.directory !== true) {
        this.FileContextTransferRows()
        this.FileContextAddToChatRow()
      }
      this.FileContextOriginalRows()
    }
  }

  @Builder
  private FileContextMenu() {
    if (fileContextCompact(this.fileMenu?.target.key ?? '')) {
      Menu() {
        this.FileContextMenuRows()
      }.width(this.fileContextMenuWidth()).padding(FILE_CONTEXT_COMPACT_PAD).borderRadius(DESKTOP_MENU_RADIUS)
    } else {
      Menu() {
        this.FileContextMenuRows()
      }.width(FILE_CONTEXT_MENU_WIDTH)
    }
  }

  @Builder
  private FileContextPathRows() {
    ForEach(this.pathFileItems(), (item: DesktopFileContextItem): void => {
      this.FileContextItem(item.action, item.enabled, this.fileMenu?.serial ?? -1,
        item.action === DesktopFileContextAction.OPEN ? this.menuFileDefault(this.fileMenu)?.id ?? '' : '', false)
    }, (item: DesktopFileContextItem): string => item.action + this.fileContextTitle(item.action) + (item.enabled ? 1 : 0))
  }

  @Builder
  private FileContextOpeningRows() {
    ForEach(this.fileContextOpeningItems(), (item: DesktopFileContextItem): void => {
      this.FileContextItem(item.action, item.enabled, this.fileMenu?.serial ?? -1,
        item.action === DesktopFileContextAction.OPEN ? this.menuFileDefault(this.fileMenu)?.id ?? '' : '', false)
    }, (item: DesktopFileContextItem): string => item.action + this.fileContextTitle(item.action) + (item.enabled ? 1 : 0))
  }

  @Builder
  private FileContextCopyPathRows() {
    ForEach(this.fileContextCopyPathItems(), (item: DesktopFileContextItem): void => {
      this.FileContextItem(item.action, item.enabled, this.fileMenu?.serial ?? -1, '', false)
    }, (item: DesktopFileContextItem): string => item.action + (item.enabled ? 1 : 0))
  }

  @Builder
  private FileContextTransferRows() {
    ForEach(this.fileTransferItems(), (item: DesktopFileContextItem, index: number): void => {
      this.FileContextItem(item.action, item.enabled, this.fileMenu?.serial ?? -1, '', index === 0)
    }, (item: DesktopFileContextItem): string => item.action + (item.enabled ? 1 : 0))
  }

  @Builder
  private FileContextAddToChatRow() {
    this.FileContextItem(DesktopFileContextAction.ADD_TO_CHAT,
      this.canReferenceWorkspaceFile && !!this.fileMenu?.copyPath,
      this.fileMenu?.serial ?? -1, '', true)
  }

  @Builder
  private FileContextOriginalRows() {
    if (this.originalFileMenuAttached()) {
      ForEach(this.originalFileMenuProjection(), (entry: OriginalFileMenuProjection, index: number): void => {
        this.OriginalFileMenuItem(entry.item, this.originalFileMenuSerial, entry.reserveIcon,
          index === 0 || entry.item.separatorBefore)
      }, (entry: OriginalFileMenuProjection): string =>
        this.originalFileMenuSerial + ':' + entry.item.id + ':' + entry.item.label + ':' + entry.item.disabled + ':' +
        entry.item.danger + ':' + entry.item.separatorBefore + ':' + entry.item.hasChildren + ':' +
        entry.item.iconKey + ':' + (entry.reserveIcon ? 1 : 0) +
        (entry.item.artwork.length > 0 ? ':' + entry.item.artworkKey : ''))
    }
  }

  private headerToolHover(tool: string, hovered: boolean): void {
    if (hovered || this.hoveredHeaderTool === tool) {
      this.hoveredHeaderTool = hovered ? tool : '';
    }
  }

  private headerToolLit(tool: string, active: boolean = false): boolean {
    return active || this.hoveredHeaderTool === tool;
  }

  private headerToolTint(tool: string, active: boolean = false): Resource {
    return this.headerToolLit(tool, active) ?
      $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_surface_label_secondary');
  }

  private headerToolBg(tool: string, active: boolean = false): ResourceColor {
    return this.headerToolLit(tool, active) ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  @Builder
  private PreviewPathLabel() {
    Stack({ alignContent: this.previewPathClipped() ? Alignment.End : Alignment.Start }) {
      Text() {
        if (this.previewHeadingDirectory()) {
          Span(this.previewHeadingDirectory()).fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
        Span(this.previewHeadingName()).fontColor($r('app.color.desktop_surface_label_primary'))
      }.key('desktopFilePreviewPathLabel')
        .width(this.previewPathTextWidth())
        .fontSize(Fs.CAPTION).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Clip })
      if (this.previewPathClipped()) {
        Row()
          .width('100%').height('100%')
          .linearGradient({ direction: GradientDirection.Right, colors: this.previewPathMaskStops() })
          .blendMode(BlendMode.DST_IN, BlendApplyType.OFFSCREEN)
          .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
      }
    }
    .layoutWeight(1).margin({ right: 12 })
    .clip(true)
    .renderGroup(this.previewPathClipped())
    .onAreaChange((_previous: Area, area: Area): void => {
      const width = Number(area.width);
      if (Number.isFinite(width) && width > 0 && width !== this.previewPathBoxWidth) {
        this.previewPathBoxWidth = width;
      }
    })
  }

  @Builder
  private PreviewPathHint() {
    Text(this.previewPathHint).key('desktopFilePreviewPathTooltip').fontSize(Fs.CAPTION)
      .wordBreak(WordBreak.BREAK_ALL).constraintSize({ maxWidth: 360 })
      .maxLines(8).textOverflow({ overflow: TextOverflow.Ellipsis })
      .fontColor($r('sys.color.font_primary')).padding({ left: 8, right: 8, top: 6, bottom: 6 })
      .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private FileContextHeading() {
    Stack({ alignContent: Alignment.Start }) {
      Button(this.fileHeadingAccessibilityText(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .width('100%').height(FILE_HEADER_HEIGHT).padding(0).borderRadius(Radius.S).fontColor(Color.Transparent)
        .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)
        .key('desktopFileContextHeading-' + this.headerFileTarget().key)
        .accessibilityText(this.fileHeadingAccessibilityText())
        .onHover((hovered: boolean): void => { this.hoverPreviewPath(hovered); })
        .onFocus((): void => { this.focusPreviewPath(true); })
        .onBlur((): void => { this.focusPreviewPath(false); })
        .onClick((): void => {
          this.closePreviewPathHint();
          this.showFileMenu(this.headerFileTarget(), { x: 0, y: 0 });
        })
        .onMouse((event: MouseEvent): void => { this.fileMenuMouse(event, this.headerFileTarget(), FILE_HEADER_HEIGHT); })
        .onKeyEvent((event: KeyEvent): boolean => this.fileMenuKey(event, this.headerFileTarget()))
        .priorityGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((event: GestureEvent): void => { this.fileMenuTouch(event, this.headerFileTarget(), FILE_HEADER_HEIGHT); }))
        .bindContextMenu(this.fileMenu !== undefined && this.fileMenu.target.key === this.headerFileTarget().key,
          this.FileContextMenu(), this.fileContextOptions(this.headerFileTarget().key))
        .bindPopup(this.previewPathHint.length > 0 && this.previewPathHint === this.previewHeadingPath() &&
          this.shown && !this.fileMenuRequestKey && this.fileMenu === undefined, {
          builder: this.PreviewPathHint(), placement: Placement.BottomLeft, targetSpace: 6,
          enableArrow: false, focusable: false, mask: false, autoCancel: false,
          systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
          onStateChange: (event): void => { if (!event.isVisible) { this.closePreviewPathHint(); } }
        }).hoverEffect(HoverEffect.None)
      Row() {
        if (this.selected !== undefined && this.previewHeadingLabel()) {
          this.PreviewPathLabel()
        } else {
          Text((this.selected === undefined ? this.headerFileTarget().name : '') || $r('app.string.desktop_dock_file_tab'))
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_primary')).margin({ right: 12 })
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).ellipsisMode(EllipsisMode.START)
        }
      }.width('100%').height(FILE_HEADER_HEIGHT).hitTestBehavior(HitTestMode.None)
    }.layoutWeight(1).height(FILE_HEADER_HEIGHT)
  }

  /**
   * WebUI FileTree.module.css:90-101：`.other{color:label-tertiary}` 在 `.hidden` 之后声明，
   * 不可打开行（`other`）取 tertiary 并覆盖隐藏墨色；隐藏项判定同 search-rules.ts `isHiddenEntry`。
   */
  private fileRowInk(row: DesktopFileNavigatorRow): ResourceColor {
    if (!row.openable) { return $r('sys.color.font_tertiary'); }
    return row.name.startsWith('.') ? $r('sys.color.font_secondary') : $r('sys.color.font_primary');
  }

  /**
   * WebUI FileTree.module.css:57-70：当前行 interactive-bg-active 且悬停保持；其余行悬停 interactive-bg-hover。
   * `:103-107` `.inactive:hover{background:transparent}`：不可打开行不参与当前行/悬停底色。
   */
  private fileRowBackground(row: DesktopFileNavigatorRow): ResourceColor {
    if (!row.openable) { return Color.Transparent; }
    if (this.navigatorCurrent === row.path) { return $r('app.color.desktop_surface_active'); }
    return this.hoveredFileRow === row.path ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  // R265 行内动作：仅真实文件叶行（非目录/非状态行）承载；悬停/行焦点/动作钮焦点共用唯一租约（syncFileRowLease）。
  private fileRowCandidate(row: DesktopFileNavigatorRow): boolean { return row.note === undefined && !row.directory; }
  private fileRowLeafAt(path: string): boolean { return path.length > 0 && this.navigatorRowList().some((row: DesktopFileNavigatorRow): boolean => row.path === path && this.fileRowCandidate(row)); }
  private fileRowActionFocusRow(): string { const split: number = this.fileRowActionFocusKey.indexOf('\u0000'); return split > 0 ? this.fileRowActionFocusKey.slice(0, split) : ''; }

  private fileRowFallback(): string {
    const actionRow: string = this.fileRowActionFocusRow();
    if (actionRow.length > 0 && this.fileRowLeafAt(actionRow)) { return actionRow; }
    if (this.fileRowFocusPath.length > 0 && this.fileRowLeafAt(this.fileRowFocusPath)) { return this.fileRowFocusPath; }
    return this.hoveredFileRow.length > 0 && this.fileRowLeafAt(this.hoveredFileRow) ? this.hoveredFileRow : '';
  }

  private syncFileRowLease(): void {
    if (this.fileRowActivePath.length > 0 && !this.fileRowLeafAt(this.fileRowActivePath)) { this.fileRowActivePath = ''; }
    const root: string = this.fileRoot();
    const ready: boolean = this.fileRowActivePath.length > 0 && this.fileRowAvailable && this.active && this.shown &&
      (!this.previewOnly || this.navigatorView.open) && this.fileMenu === undefined && this.fileMenuRequestKey === '' && root.length > 0;
    const target: string = ready ? this.fileRowActivePath : '';
    const targetRoot: string = ready ? root : '';
    if (this.fileRowLeaseActive && (target.length === 0 || target !== this.fileRowLeasePath || targetRoot !== this.fileRowLeaseRoot)) {
      this.onFileRowIntent('', this.fileRowLeaseRoot, this.fileRowLeaseSerial);
      this.fileRowLeaseActive = false; this.fileRowLeasePath = ''; this.fileRowLeaseRoot = '';
    }
    if (target.length > 0 && (!this.fileRowLeaseActive || target !== this.fileRowLeasePath || targetRoot !== this.fileRowLeaseRoot)) {
      this.fileRowLeaseSerial++;
      this.fileRowLeaseActive = true; this.fileRowLeasePath = target; this.fileRowLeaseRoot = targetRoot;
      this.onFileRowIntent(target, targetRoot, this.fileRowLeaseSerial);
    }
  }

  private resetFileRowActions(): void { this.fileRowFocusRevision++; this.hoveredFileRow = ''; this.fileRowFocusPath = ''; this.fileRowActionFocusKey = ''; this.fileRowActivePath = ''; this.syncFileRowLease(); }
  private suspendFileRowForMenu(): void { this.fileRowActivePath = ''; this.syncFileRowLease(); }
  private resumeHoverFileRow(): void { if (this.fileRowActivePath.length === 0) { this.fileRowActivePath = this.fileRowFallback(); } this.syncFileRowLease(); }
  private fileRowAvailabilityChanged(): void { this.syncFileRowLease(); }
  private fileRowHoverChanged(row: DesktopFileNavigatorRow, hovered: boolean): void {
    if (hovered && this.fileRowCandidate(row)) { this.fileRowActivePath = row.path; } else if (!hovered && this.fileRowActivePath === row.path) { this.fileRowActivePath = this.fileRowFallback(); } else { return; }
    this.syncFileRowLease();
  }
  private focusFileRow(row: DesktopFileNavigatorRow): void {
    if (!this.fileRowCandidate(row)) { return; }
    this.fileRowFocusRevision++;
    this.fileRowFocusPath = row.path;
    this.fileRowActionFocusKey = '';
    this.fileRowActivePath = row.path;
    this.syncFileRowLease();
  }
  private focusFileRowAction(path: string, actionId: string): void {
    if (!this.fileRowLeafAt(path)) { return; }
    this.fileRowFocusRevision++;
    this.fileRowActionFocusKey = path + '\u0000' + actionId;
    this.fileRowFocusPath = '';
    this.fileRowActivePath = path;
    this.syncFileRowLease();
  }
  /** 等焦点切换跨帧落定：行按钮 → 行内动作按钮时由 actionFocusKey 接手，避免中间态把临时动作条卸载掉。 */
  private blurFileRowFocus(path: string, actionId: string): void {
    const key: string = actionId.length > 0 ? path + '\u0000' + actionId : '';
    const revision: number = ++this.fileRowFocusRevision;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (revision !== this.fileRowFocusRevision) { return; }
      if (actionId.length > 0 ? this.fileRowActionFocusKey !== key : this.fileRowFocusPath !== path) { return; }
      if (actionId.length > 0) { this.fileRowActionFocusKey = ''; } else { this.fileRowFocusPath = ''; }
      if (this.fileRowActivePath === path) { this.fileRowActivePath = this.fileRowFallback(); }
      this.syncFileRowLease();
    }));
  }
  private blurFileRow(row: DesktopFileNavigatorRow): void { this.blurFileRowFocus(row.path, ''); }
  private blurFileRowAction(path: string, actionId: string): void { this.blurFileRowFocus(path, actionId); }
  private fileRowRowGone(row: DesktopFileNavigatorRow): void {
    const path: string = row.path;
    this.fileRowFocusRevision++;
    if (this.hoveredFileRow === path) { this.hoveredFileRow = ''; }
    if (this.fileRowFocusPath === path) { this.fileRowFocusPath = ''; }
    if (this.fileRowActionFocusRow() === path) { this.fileRowActionFocusKey = ''; }
    if (this.fileRowActivePath === path) { this.fileRowActivePath = this.fileRowFallback(); this.syncFileRowLease(); }
  }
  private projectFileRowActions(snapshot: DesktopFileRowUiSnapshot): FilesPaneRowAction[] {
    const items: FilesPaneRowAction[] = [];
    const source: DesktopFileRowUiItem[] = Array.isArray(snapshot.rows) ? snapshot.rows : [];
    for (let index = 0; index < source.length; index++) {
      const item: DesktopFileRowUiItem | undefined = source[index];
      if (item === undefined || typeof item.id !== 'string' || item.id.length === 0 || items.some((a: FilesPaneRowAction): boolean => a.id === item.id)) { continue; }
      const raw: string = typeof item.label === 'string' ? item.label.trim() : '';
      const label: string = raw.length > 0 ? raw : item.id; const iconData: string = typeof item.iconData === 'string' ? item.iconData : '';
      const hoverIconData: string = typeof item.hoverIconData === 'string' ? item.hoverIconData : '';
      items.push({ id: item.id, label: label, iconData: iconData, hoverIconData: hoverIconData, key: item.id });
    }
    return items;
  }
  private fileRowActionsFor(row: DesktopFileNavigatorRow): FilesPaneRowAction[] { const snapshot: DesktopFileRowUiSnapshot | undefined = this.fileRowSnapshot; return snapshot !== undefined && snapshot.path === row.path ? this.projectFileRowActions(snapshot) : []; }
  private fileRowActionSerial(row: DesktopFileNavigatorRow): number { const snapshot: DesktopFileRowUiSnapshot | undefined = this.fileRowSnapshot; return snapshot !== undefined && snapshot.path === row.path ? snapshot.serial : -1; }
  private fileRowActionsVisible(row: DesktopFileNavigatorRow): boolean {
    return this.fileRowAvailable && this.active && this.shown && this.fileRowCandidate(row) && (!this.previewOnly || this.navigatorView.open) && this.fileMenu === undefined && this.fileMenuRequestKey === '' && this.fileRowActivePath === row.path && this.fileRowActionsFor(row).length > 0;
  }
  private invokeFileRowAction(actionId: string, path: string, serial: number): void {
    const snapshot: DesktopFileRowUiSnapshot | undefined = this.fileRowSnapshot;
    if (!this.fileRowAvailable || actionId.length === 0 || snapshot === undefined || snapshot.path !== path || snapshot.serial !== serial || !this.active || !this.shown || this.fileMenu !== undefined || this.fileMenuRequestKey !== '') { return; }
    if (this.projectFileRowActions(snapshot).some((item: FilesPaneRowAction): boolean => item.id === actionId)) { this.onFileRowInvoke(actionId, path, serial); }
  }

  /** 可见行内动作条：在主列 Stack 之外、与主列同 Row 的真实兄弟，临时显隐由行/动作焦点与悬停租约守卫。 */
  @Builder
  private FileLineDecoration(row: DesktopFileNavigatorRow) {
    if (this.fileRowActionsVisible(row)) {
      this.FileRowActions(row, this.fileRowActionsFor(row), this.fileRowActionSerial(row))
    }
  }

  /** 原文件行视觉装饰：与 labeled Button 同处主列 Stack，缩进、图标、名称/匹配、加载指示保持像素一致且不截命中/焦点。 */
  @Builder
  private FileLineContent(row: DesktopFileNavigatorRow) {
    Row({ space: 6 }) {
      if (row.directory) {
        Image(row.expanded ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_sidebar_workspace'))
          .width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')
      } else {
        Image(desktopFileTypeIcon(row.name)).width(16).height(16).supportSvg2(true)
          .draggable(false).accessibilityLevel('no')
      }
      Column({ space: 2 }) {
        if (row.spans !== undefined) {
          Text() {
            ForEach(row.spans, (span: DesktopFileNameSpan): void => {
              if (span.highlight) {
                // WebUI FileTree.module.css:117-119 `.match{color:var(--dsw-alias-state-business-primary);background:transparent}`
                // → 命中片段只换交互蓝，去掉灰底色块（对齐 `<mark>` 的 match 样式）。
                Span(span.text).fontColor($r('app.color.desktop_state_business_primary'))
              } else {
                Span(span.text)
              }
            }, (_span: DesktopFileNameSpan, index: number): string => String(index))
          }.fontSize(Fs.COMPACT).fontColor(this.fileRowInk(row))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        } else {
          Text(row.name).fontSize(Fs.COMPACT).fontColor(this.fileRowInk(row))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (row.loading) {
        LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary'))
          .focusable(false).accessibilityLevel('no')
      }
    }.width('100%').height(FILE_ROW_HEIGHT).padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10 })
      .borderRadius(Radius.M)
      // 纯装饰层：自身与全部后代不参与触摸/焦点/读屏，命中与键盘都落到底层 labeled Button。
      .hitTestBehavior(HitTestMode.BLOCK_DESCENDANTS).focusable(false).tabIndex(-1)
      .accessibilityLevel('no-hide-descendants')
  }

  @Builder
  private FileRowActions(row: DesktopFileNavigatorRow, rows: FilesPaneRowAction[], serial: number) {
    Row() {
      ForEach(rows, (item: FilesPaneRowAction): void => {
        DesktopFileRowActionButton({
          actionId: item.id,
          label: item.label,
          iconData: item.iconData,
          hoverIconData: item.hoverIconData,
          rowPath: row.path,
          focusScope: this.focusScope,
          onInvoke: (actionId: string): void => { this.invokeFileRowAction(actionId, row.path, serial); },
          onFocusAction: (actionId: string): void => { this.focusFileRowAction(row.path, actionId); },
          onBlurAction: (actionId: string): void => { this.blurFileRowAction(row.path, actionId); }
        })
      }, (item: FilesPaneRowAction): string => item.key)
    }.key('desktopFileRowActions-' + row.path)
      // 动作条占右侧固定列（主列 Stack 之外的兄弟）；负左边距回补 4vp，保持文字到动作条 6vp、
      // 动作条距行右缘 10vp 以及按钮 20/4/14 的像素不变，不与文件名重叠。
      .margin({ left: -4, right: 10 })
      .height(FILE_ROW_ACTION_BUTTON)
      .hitTestBehavior(HitTestMode.Default)
      .accessibilityLevel('no')
  }

  @Builder
  private FileLine(row: DesktopFileNavigatorRow) {
    if (row.note !== undefined) {
      this.FileNote(row)
    } else {
      // 两列：左主列局部 Stack（旧 labeled Button + 纯装饰内容），右动作条在 Stack 外与主列同层为真实兄弟。
      Row() {
      Stack({ alignContent: Alignment.Start }) {
      // 保留旧透明 labeled Button 的焦点/命中语义：稳定 id、全宽可视层与右键/键盘/菜单绑定都在按钮自身。
      Button(row.name, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key((row.spans === undefined ? 'desktopWorkspaceFile-' : 'desktopFileSearchResult-') + row.path)
        .id(this.navigatorRowFocusId(row.path))
        .width('100%').height(FILE_ROW_HEIGHT).padding(0).fontColor(Color.Transparent)
        .borderRadius(Radius.M).backgroundColor(Color.Transparent)
        .accessibilityText(row.name).accessibilitySelected(row.openable && this.navigatorCurrent === row.path)
        .focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox()).focusOnTouch(false)
        .onFocus((): void => { this.navigatorFocusedRow = row.path; this.focusFileRow(row); })
        .onBlur((): void => { if (this.navigatorFocusedRow === row.path) { this.navigatorFocusedRow = ''; } this.blurFileRow(row); })
        .onMouse((event: MouseEvent): void => {
          if (row.openable) {
            this.fileMenuMouse(event, this.fileTarget(row), FILE_ROW_HEIGHT, this.navigatorRowFocusId(row.path));
          }
        })
        .onKeyPreIme((event: KeyEvent): boolean =>
          (row.openable && this.cancelPendingFileRowMenu(event, row)) || this.moveNavigatorFocus(event, row.path))
        .onKeyEvent((event: KeyEvent): boolean =>
          row.openable && this.fileMenuKey(event, this.fileTarget(row)))
        .priorityGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((event: GestureEvent): void => {
            if (row.openable) {
              this.fileMenuTouch(event, this.fileTarget(row), FILE_ROW_HEIGHT, this.navigatorRowFocusId(row.path));
            }
          }))
        .bindContextMenu(this.fileMenu?.target.key === this.fileTarget(row).key && row.openable,
          this.FileContextMenu(), this.fileContextOptions(this.fileTarget(row).key))
        .onClick((): void => {
          this.cancelFileMenu();
          if (!row.openable) { return; }
          if (row.directory || this.onOpenFile === undefined) { this.select(row); }
          else { this.onOpenFile(row.path, row.name); }
        }).hoverEffect(HoverEffect.None)
      this.FileLineContent(row)
      }.layoutWeight(1).height(FILE_ROW_HEIGHT)
      this.FileLineDecoration(row)
      }.width('100%').height(FILE_ROW_HEIGHT)
        .borderRadius(Radius.M).backgroundColor(this.fileRowBackground(row))
        .onHover((hovered: boolean): void => {
          if (hovered) { this.hoveredFileRow = row.path; }
          else if (this.hoveredFileRow === row.path) { this.hoveredFileRow = ''; }
          this.fileRowHoverChanged(row, hovered);
        })
        .hoverEffect(HoverEffect.None)
        // R265：真实行实例被回收/滚出/替换时释放该行租约（不订阅、不轮询）。
        .onDisAppear((): void => { this.fileRowRowGone(row); })
    }
  }

  /** WebUI FileTree.tsx:285-296 的提示行：与条目同缩进、13 号次要色、不参与命中与键盘遍历。 */
  @Builder
  private FileNote(row: DesktopFileNavigatorRow) {
    Text(this.noteLabel(row))
      .key('desktopFileNote-' + this.rowKey(row))
      .fontSize(Fs.CAPTION)
      .fontColor(row.note === 'failed' ? $r('sys.color.font_tertiary') : $r('sys.color.font_secondary'))
      .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      .width('100%').height(FILE_ROW_HEIGHT)
      .padding({ left: 10 + Math.min(row.depth, 8) * 22 + 22, right: 10 })
      .accessibilityLevel('no')
  }

  private noteLabel(row: DesktopFileNavigatorRow): ResourceStr {
    if (row.note === 'loading') { return $r('app.string.desktop_files_loading'); }
    if (row.note === 'failed') { return row.noteText ?? ''; }
    if (row.note === 'emptyHidden') { return $r('app.string.desktop_files_empty_hidden'); }
    if (row.note === 'truncated') { return $r('app.string.desktop_files_list_truncated'); }
    return $r('app.string.desktop_files_empty');
  }

  private rowKey(row: DesktopFileNavigatorRow): string {
    const query = this.navigatorView.query;
    const cached = this.rowKeyCache.get(row);
    if (cached !== undefined && cached.query === query) { return cached.key; }
    const view = row.spans === undefined ? '' : query.trim() + ':';
    const note = row.note === undefined ? '' : `:note:${row.note}:${row.noteText ?? ''}`;
    const key = `${view}${row.path}:${row.depth}:${row.directory}:${row.openable}:${row.expanded}:${row.loading}${note}`;
    const entry: FilesPaneRowKeyEntry = { query: query, key: key };
    this.rowKeyCache.set(row, entry);
    return key;
  }

  /** Button takes string or Resource, not the ResourceStr union a ternary produces. */
  private previewToggleLabel(): Resource {
    return this.rawMarkdown ? $r('app.string.desktop_files_preview') : $r('app.string.desktop_files_source');
  }

  @Builder
  private PreviewPager() {
    Row({ space: 6 }) {
      Button($r('app.string.desktop_files_prev'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).enabled(this.previewOffset > 1)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => {
          const row = this.selected;
          if (row !== undefined) {
            this.loadPreview(row, Math.max(1, this.previewOffset - PREVIEW_LINES));
          }
        }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      Text(this.previewLines > 0 ? $r('app.string.desktop_files_rows', this.previewOffset,
        this.previewOffset + this.previewLines - 1) : $r('app.string.desktop_files_rows_empty'))
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).layoutWeight(1)
      Button($r('app.string.desktop_files_next'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .enabled(this.preview?.truncated === true && this.previewLines > 0).focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
          const row = this.selected;
          if (row !== undefined) {
            this.loadPreview(row, this.previewOffset + this.previewLines, true);
          }
        }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }
    .width('100%').padding({ left: 8, right: 8 })
  }

  @Builder
  private SpreadsheetProblem(systemFallback: boolean) {
    Column({ space: 6 }) {
      Text(this.delimitedNotice()).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_warn_label')).width('100%')
        .key('desktopDelimitedProblem')
      Row({ space: 8 }) {
        Button($r('app.string.desktop_table_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopDelimitedRetry').focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
            if (this.selected !== undefined) { this.loadPreview(this.selected); }
          }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        if (systemFallback && this.fileOpen !== undefined) {
          DesktopDirectoryOpenButton({ target: this.previewFileOpenTarget(), scope: this.focusScope + '-empty', prominent: true })
        } else if (systemFallback) {
          Button($r('app.string.desktop_file_preview_system'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopWorkbookOpenSystem').focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
              if (this.selected !== undefined) { this.openSystem(this.selected); }
            }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }
      }.width('100%')
    }
    // R8-8 D8-11：对应 Excel `.notice`（ExcelBody.module.css:78-79）警示块底 state-warn-tertiary。
    .width('100%').padding(16).backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  /** 纯文本正文：.textDocument 左右 8 + .line 左右 10、上下 8；Markdown 预览保持原 12。 */
  private previewBodyPadding(): Padding {
    if (this.preview?.kind === PreviewKind.MARKDOWN && !this.rawMarkdown) {
      return { left: 12, right: 12, top: 12, bottom: 12 };
    }
    return { left: 18, right: 18, top: 8, bottom: 8 };
  }

  @Builder
  private PreviewBody() {
    if (this.previewLoading) {
      Row({ space: 8 }) {
        LoadingProgress().width(25).height(25).color($r('sys.color.font_tertiary'))
        if (desktopDelimitedFormat(this.selected?.name ?? '') || desktopWorkbookFormat(this.selected?.name ?? '')) {
          Text($r('app.string.desktop_table_loading')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }
      }.margin(16)
    } else if (this.previewError !== '' || this.previewUnreachable) {
      if (this.previewTextFailure !== undefined) {
        Scroll() {
          Column({ space: 16 }) {
            Image(desktopFileTypeIcon(this.selected?.name ?? ''))
              .key('desktopFilePreviewFailureIcon').width(36).height(36).supportSvg2(true)
              .opacity(0.6).grayscale(1).objectFit(ImageFit.Contain).draggable(false).accessibilityLevel('no')
            Text(desktopFilePreviewFailureText(this.previewTextFailure, this.fileOpenLocale))
              .id('desktopFilePreviewError').fontSize(desktopSecondaryFontSize(this.typography.textSize))
              .fontColor($r('app.color.desktop_surface_label_secondary')).textAlign(TextAlign.Center)
              .lineHeight(desktopSecondaryFontSize(this.typography.textSize) * 1.6)
            if (this.previewUnpreviewable && this.fileOpen !== undefined) {
              DesktopDirectoryOpenButton({ target: this.previewFileOpenTarget(), scope: this.focusScope + '-empty', prominent: true })
            }
            if (desktopFilePreviewFailureRecourse(this.previewTextFailure?.code) === 'retry') {
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Row({ space: 6 }) {
                  Image($r('app.media.dsh_browser_refresh_outline'))
                    .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
                    .colorFilter($r('app.color.desktop_surface_label_primary'))
                  Text(desktopFilePreviewRetryLabel(this.fileOpenLocale))
                    .fontSize(desktopSecondaryFontSize(this.typography.textSize))
                    .fontColor($r('app.color.desktop_surface_label_primary'))
                }.alignItems(VerticalAlign.Center)
              }.id('desktopFilePreviewRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
                .accessibilityText(desktopFilePreviewRetryLabel(this.fileOpenLocale))
                .onClick((): void => { this.reloadPreview(); })
                .onHover((hovered: boolean): void => { this.previewRetryHovered = hovered; })
                .onDisAppear((): void => { this.previewRetryHovered = false; })
                .hoverEffect(HoverEffect.None)
                .backgroundColor(this.previewRetryHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
                .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
                .borderRadius(Radius.M).height(32).padding({ left: 12, right: 14 })
                .fontSize(desktopSecondaryFontSize(this.typography.textSize))
            }
          }.width('100%').alignItems(HorizontalAlign.Center).padding({ left: 24, right: 24 })
        }.id('desktopFilePreviewEmptyFailure').width('100%').layoutWeight(1)
          .align(Alignment.Center).scrollBar(BarState.Auto)
      } else if (this.previewUnreachable) {
        Text($r('app.string.desktop_files_preview_unreachable'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(12)
      } else {
        Text(this.previewError).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(12)
      }
      if (this.previewTextFailure === undefined && this.previewUnpreviewable && this.fileOpen !== undefined) {
        DesktopDirectoryOpenButton({ target: this.previewFileOpenTarget(), scope: this.focusScope + '-empty', prominent: true })
      }
    } else if (desktopWorkbookFormat(this.selected?.name ?? '')) {
      if (this.workbook !== undefined) {
        Column() {
          ForEach([this.previewAssetVersion], (_version: number): void => {
            DesktopWorkbookPreview({ workbook: this.workbook, focusScope: this.focusScope })
          }, (version: number): string => String(version))
        }.width('100%').layoutWeight(1)
      } else {
        this.SpreadsheetProblem(true)
      }
    } else if (desktopDelimitedFormat(this.selected?.name ?? '')) {
      if (this.delimitedTable !== undefined) {
        Column() {
          ForEach([this.previewAssetVersion], (_version: number): void => {
            DesktopDelimitedPreview({ table: this.delimitedTable, format: desktopDelimitedFormat(this.selected?.name ?? ''),
              focusScope: this.focusScope, typography: this.typography })
          }, (version: number): string => String(version))
        }.width('100%').layoutWeight(1)
      } else {
        this.SpreadsheetProblem(false)
      }
    } else if (desktopIsHtmlFile(this.selected?.name ?? '') && !this.sourceHtml) {
      if (this.htmlFile === undefined) {
        Text($r('app.string.desktop_html_preview_failed')).key('desktopHtmlPreviewProblem')
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(16)
      } else if (this.shown) {
        Column() {
          ForEach([`${this.sessionId}:${this.fileRoot()}:${this.previewAssetVersion}:${this.interactiveHtml}`],
            (_key: string): void => {
              DesktopHtmlPreview({ host: this.host, file: this.htmlFile, sessionId: this.sessionId,
                workspaceRoot: this.fileRoot(), interactive: this.interactiveHtml })
            }, (key: string): string => key)
        }.width('100%').layoutWeight(1)
      }
    } else if (this.previewPath && pdfName(this.selected?.name ?? '')) {
      Column() {
        DesktopPdfPreview({ path: this.previewPath, active: this.shown, initialView: this.documentView(),
          ownerKey: this.sessionId + ':' + this.previewAssetVersion,
          onViewChange: (view: DesktopDocumentViewState): void => { this.saveDocumentView(view); }, onOpenSystem: (): void => {
            if (this.selected !== undefined) { this.openSystem(this.selected); }
          } })
      }.width('100%').layoutWeight(1)
    } else if (this.previewUri && imageName(this.selected?.name ?? '')) {
      Column() {
        DesktopImageFilePreview({ source: this.previewUri, name: this.selected?.name ?? '',
          path: this.absolutePathOf(this.selected?.path ?? ''), active: this.shown,
          revision: this.previewAssetVersion, initialView: this.documentView(),
          onViewChange: (view: DesktopDocumentViewState): void => { this.saveDocumentView(view); } })
      }.width('100%').layoutWeight(1)
    } else if (this.previewUri) {
      if (this.fileOpen !== undefined) {
        DesktopDirectoryOpenButton({ target: this.previewFileOpenTarget(), scope: this.focusScope + '-empty', prominent: true })
      } else {
        Button($r('app.string.desktop_file_preview_system'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).margin(8)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => {
            const row = this.selected;
            if (row !== undefined) { this.openSystem(row); }
          }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
    } else if (this.preview !== undefined) {
      if (this.preview.truncated || this.previewOffset > 1) {
        this.PreviewPager()
      }
      if (this.preview.kind !== PreviewKind.MARKDOWN && desktopFilePreviewCodeLanguage(this.preview.name)) {
        Column() {
          DesktopFileCodePreview({ source: this.preview.text, language: desktopFilePreviewCodeLanguage(this.preview.name),
            firstLine: this.previewFirst, ownerKey: this.sessionId + ':' + this.preview.path,
            shown: this.shown && (!this.previewOnly || !this.previewCoveredByNavigator()),
            wrap: this.previewWrap, codeFamily: this.codeFamily, codeSize: this.typography.codeSize,
            hasMore: !this.previewEnded,
            targetLine: this.previewTargetLine, targetToken: this.previewTargetToken,
            onReachEnd: (): void => { this.loadMorePreview(); } })
        }.width('100%').layoutWeight(1)
      } else {
        Scroll() {
          Column({ space: 8 }) {
            if (this.preview.kind === PreviewKind.MARKDOWN && !this.rawMarkdown) {
              DesktopDocumentMarkdown({ text: this.preview.text, firstPage: this.previewOffset === 1, host: this.host,
                sessionId: this.sessionId, directory: this.markdownPreviewDirectory(),
                keyboardLinkScope: this.markdownPreviewLinkScope(), codeFamily: this.codeFamily,
                typography: this.typography })
            } else if (this.previewWrap) {
              Text(this.preview.text).fontSize(this.typography.codeSize).lineHeight(this.typography.codeSize + 8)
                .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)
                .key('desktopFilePreviewWrapped').width('100%')
            } else {
              Scroll() {
                Text(this.preview.text).fontSize(this.typography.codeSize).lineHeight(this.typography.codeSize + 8)
                  .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)
              }.key('desktopFilePreviewUnwrapped').width('100%').scrollable(ScrollDirection.Horizontal)
                .align(Alignment.TopStart).scrollBar(BarState.Auto)
            }
          }.alignItems(HorizontalAlign.Start).padding(this.previewBodyPadding()).width('100%')
        }.align(Alignment.TopStart).width('100%').layoutWeight(1)
        .fadingEdge(true)
      }
    }
  }

  @Builder
  private FileNavigatorContents() {
    Column() {
      // WebUI FilesBody.module.css:319-324 `.searchBar{height:var(--files-search-bar-height);padding:8px 8px 4px}`
      // → 栏块固定 42（= 8 + 30 字段 + 4），与 FIELD 的 30 净高相加正好 42。
      // 显隐同 WebUI：文件页收起时整块不占位（否则列表顶部会空出一条），预览页签的导航器常显。
      if (this.previewOnly || this.searchBarOpen) {
        Column() { this.SearchBar() }.width('100%').height(42).padding({ top: 8, right: 8, bottom: 4, left: 8 })
      }
      if (this.navigatorView.searching) {
        LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).margin(6)
      }
      if (this.navigatorView.query.trim()) {
        this.SearchStatus()
      }
      List({ scroller: this.navigatorScroller }) {
        LazyForEach(this.navigatorRows(), (row: DesktopFileNavigatorRow): void => {
          ListItem() { this.FileLine(row) }
        }, (row: DesktopFileNavigatorRow): string => this.rowKey(row))
        if (this.navigatorView.query.trim() && this.navigatorView.found?.truncated) {
          ListItem() {
            Text($r('app.string.desktop_file_results_truncated', String(this.navigatorView.found.count))).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).padding({ top: 3, bottom: 3, left: 10, right: 10 })
          }
        }
        if (this.navigatorView.query.trim() && this.navigatorView.found?.incomplete) {
          ListItem() {
            Text($r('app.string.desktop_file_results_incomplete')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).padding({ top: 3, bottom: 3, left: 10, right: 10 })
          }
        }
      }.width('100%').layoutWeight(1).padding({ left: 8, right: 8, bottom: 8 })
      .fadingEdge(true)
        .cachedCount(8)
        .onScrollStop((): void => { this.captureNavigatorScroll(); })
    }.width('100%').height('100%')
  }

  @Builder
  private PreviewNavigatorResize() {
    Column().width(8).height('100%').backgroundColor(Color.Transparent).focusable(true)
      .key('desktopFilePreviewNavigatorResize').accessibilityText($r('app.string.desktop_file_navigator_resize'))
      .onKeyEvent((event: KeyEvent): boolean => this.navigatorResizeKey(event))
      .gesture(PanGesture({ direction: PanDirection.Horizontal, distance: 1 })
        .onActionStart((): void => { this.navigatorDragWidth = this.navigatorPanelWidth(); })
        .onActionUpdate((event: GestureEvent): void => {
          this.resizePreviewNavigator(this.navigatorDragWidth - event.offsetX);
        }))
  }

  private isDarkTheme(): boolean {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) { return false; }
  }

  /** WebUI FilesBody.module.css:100-112：卡片发丝描边亮 l2 / 暗 l3（light-dark(border-l2, border-l3)）。 */
  private navigatorCardStroke(): ResourceColor {
    return this.isDarkTheme() ? $r('app.color.desktop_hairline_l3') : $r('app.color.desktop_hairline_l2');
  }

  /** 导航器 FILL 全宽覆盖时预览被隐藏；Visibility.Hidden 仍可能进 Tab 序列/读屏树。 */
  private previewCoveredByNavigator(): boolean {
    return this.navigatorView.open && this.navigatorMode() === DesktopFileNavigatorMode.FILL;
  }

  @Builder
  private PreviewWithNavigator() {
    Stack({ alignContent: Alignment.TopEnd }) {
      Row() {
        Column() { this.PreviewBody() }
          .width(this.navigatorView.open && this.navigatorMode() === DesktopFileNavigatorMode.PUSH ?
            this.navigatorRowWidth - this.navigatorPanelWidth() - 16 : '100%').height('100%')
          .visibility(this.previewCoveredByNavigator() ? Visibility.Hidden : Visibility.Visible)
          .enabled(!this.previewCoveredByNavigator())
          // 预览容器不占 Tab 停靠点，文件查找等子控件可聚焦；覆盖时禁用整棵子树。
          .tabStop(false)
          .accessibilityLevel(this.previewCoveredByNavigator() ? 'no-hide-descendants' : 'auto')
      }.width('100%').height('100%')
      if (this.navigatorView.open) {
        Row() {
          if (this.navigatorMode() !== DesktopFileNavigatorMode.FILL) {
            this.PreviewNavigatorResize()
          }
          Column() { this.FileNavigatorContents() }
            .key('desktopFilePreviewNavigator').height('100%')
            .width(this.navigatorMode() === DesktopFileNavigatorMode.FILL ? '100%' : this.navigatorPanelWidth())
            // WebUI FilesBody.module.css:100-112 `.push,.overlay{border:0;border-radius:var(--dsw-radius-lg)=16;
            // --dsw-elevation-stroke-color:light-dark(border-l2,border-l3);box-shadow:prominent}`
            // → 半径 12→16，描边 1→0.5（WebUI 用 0 描边 + elevation 的 inset 0.5px hairline，原生保留 0.5 发丝线等效）。
            // 底色 `--dsw-alias-bg-layer-1`（desktop_surface_layer1）；FILL 模式仍用 bg-base（workspace_canvas）。
            .backgroundColor(this.navigatorMode() === DesktopFileNavigatorMode.FILL ?
              $r('app.color.workspace_canvas') : $r('app.color.desktop_surface_layer1'))
            .borderRadius(this.navigatorMode() === DesktopFileNavigatorMode.FILL ? 0 : 16)
            .border({ width: this.navigatorMode() === DesktopFileNavigatorMode.FILL ? 0 : 0.5,
              color: this.navigatorCardStroke() })
            .shadow(this.navigatorMode() === DesktopFileNavigatorMode.FILL ?
              { radius: 0 } : { radius: 15, color: $r('app.color.desktop_surface_shadow_prominent'), offsetY: 4 })
        }.height('100%')
          .padding(this.navigatorMode() === DesktopFileNavigatorMode.FILL ? 0 : { top: 8, right: 8, bottom: 8 })
      }
    }.width('100%').layoutWeight(1).onSizeChange((_previous: SizeOptions, current: SizeOptions): void => {
      const next = Number(current.width);
      if (next > 0 && next !== this.navigatorRowWidth) { this.navigatorRowWidth = next; }
    }).onKeyEvent((event: KeyEvent): boolean => this.previewNavigatorKey(event))
  }

  build() {
    Column() {
      Row({ space: 4 }) {
        if (this.selected !== undefined && !this.previewOnly) {
          Button('‹', { buttonStyle: ButtonStyleMode.TEXTUAL }).width(32).padding(0)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.a11y_back_to_files')).onClick((): void => { this.closePreview(); }).hoverEffect(HoverEffect.Auto)
        }
        this.FileContextHeading()
        if (this.selected !== undefined) {
          if (desktopIsHtmlFile(this.selected.name)) {
            /*
             * WebUI 的 HTML/HTM 预览同样是带标签的查看器候选菜单（TextPreview.tsx，内置 HTML + 源码两项），
             * 不是二态盲切：锚点显示当前查看器，菜单里列出两个候选，只有点中另一项才切换。
             */
            Button(this.sourceHtml ? $r('app.string.desktop_html_preview_source') :
              $r('app.string.desktop_html_preview_rendered'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopHtmlPreviewSource')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .bindMenu([
                {
                  value: $r('app.string.desktop_html_preview_rendered'),
                  action: (): void => { if (this.sourceHtml) { this.toggleHtmlSource(); } }
                },
                {
                  value: $r('app.string.desktop_html_preview_source'),
                  action: (): void => { if (!this.sourceHtml) { this.toggleHtmlSource(); } }
                }
              ], desktopMenuOptions(Placement.BottomRight)).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
          if (this.preview?.kind === PreviewKind.MARKDOWN) {
            /*
             * WebUI 的「打开方式」是候选菜单（TextPreview.tsx:300-317），不是二态开关：
             * 用户能看见这里一共只有两个查看器，而不是"点一下猜它切到哪"。
             * 原生候选同样只有「预览 / 源码」两项，所以只把交互改成菜单，不新增查看器。
             */
            Button(this.previewToggleLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopFilePreviewViewer')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .bindMenu([
                {
                  value: $r('app.string.desktop_files_preview'),
                  action: (): void => { this.rawMarkdown = false; }
                },
                {
                  value: $r('app.string.desktop_files_source'),
                  action: (): void => { this.rawMarkdown = true; }
                }
              ], desktopMenuOptions(Placement.BottomRight)).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
          if ((this.workbook?.unsupported.length ?? 0) > 0) {
            Button($r('app.string.desktop_file_preview_system'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopWorkbookOpenSystem').focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
                if (this.selected !== undefined) { this.openSystem(this.selected); }
              }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
          }
          if (this.preview !== undefined && (this.preview.kind !== PreviewKind.MARKDOWN || this.rawMarkdown)) {
            Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image(this.previewWrap ? $r('app.media.dsh_file_preview_nowrap') : $r('app.media.dsh_file_preview_wrap'))
                .width(15).height(15).supportSvg2(true).accessibilityLevel('no')
                .colorFilter(this.headerToolTint('previewWrap'))
            }.key('desktopFilePreviewWrap').width(28).height(28).padding(0).borderRadius(Radius.S)
              .backgroundColor(this.headerToolBg('previewWrap'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilityText($r('app.string.desktop_file_preview_wrap')).accessibilitySelected(this.previewWrap)
              .bindTips(this.previewWrap ? $r('app.string.desktop_markdown_code_unwrap') :
                $r('app.string.desktop_markdown_code_wrap'), FILE_PREVIEW_TOOL_TIPS)
              .onHover((hovered: boolean): void => { this.headerToolHover('previewWrap', hovered); })
              .onClick((): void => { this.previewWrap = !this.previewWrap; }).hoverEffect(HoverEffect.None)
          }
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_browser_refresh_outline')).width(15).height(15).supportSvg2(true).accessibilityLevel('no')
              .colorFilter(this.headerToolTint('previewReload'))
          }.key('desktopFilePreviewReload').width(28).height(28).padding(0).borderRadius(Radius.S).enabled(!this.previewLoading)
            .backgroundColor(this.headerToolBg('previewReload'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.desktop_file_preview_reload'))
            .bindTips($r('app.string.desktop_file_preview_reload'), FILE_PREVIEW_TOOL_TIPS)
            .onHover((hovered: boolean): void => { this.headerToolHover('previewReload', hovered); })
            .onClick((): void => { this.reloadPreview(); }).hoverEffect(HoverEffect.None)
          if (this.previewOnly && this.fileRoot()) {
            Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image(this.navigatorView.open ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_sidebar_workspace'))
                .width(16).height(16).supportSvg2(true).accessibilityLevel('no')
                .colorFilter(this.headerToolTint('navigator', this.navigatorView.open))
            }.key('desktopFilePreviewNavigatorToggle').id(this.fileFocusId('desktopFilePreviewNavigatorToggle'))
              .width(28).height(28).padding(0).borderRadius(Radius.S).accessibilitySelected(this.navigatorView.open)
              .backgroundColor(this.headerToolBg('navigator', this.navigatorView.open))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilityText(this.navigatorView.open ? $r('app.string.desktop_file_navigator_hide') :
                $r('app.string.desktop_file_navigator_show'))
              .bindTips(this.navigatorView.open ? $r('app.string.desktop_file_navigator_hide') :
                $r('app.string.desktop_file_navigator_show'), FILE_PREVIEW_TOOL_TIPS)
              .onHover((hovered: boolean): void => { this.headerToolHover('navigator', hovered); })
              .onClick((): void => { this.togglePreviewNavigator(); }).hoverEffect(HoverEffect.None)
          }
        } else {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_browser_refresh_outline')).width(15).height(15).supportSvg2(true)
              .colorFilter(this.headerToolTint('listReload')).accessibilityLevel('no')
          }.key('desktopFileListReload').width(28).height(28).padding(0).borderRadius(Radius.S)
            .backgroundColor(this.headerToolBg('listReload'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.desktop_common_refresh'))
            .bindTips($r('app.string.desktop_common_refresh'), FILE_PREVIEW_TOOL_TIPS)
            .onHover((hovered: boolean): void => { this.headerToolHover('listReload', hovered); })
            .onClick((): void => { this.refresh(); }).hoverEffect(HoverEffect.None)
          // WebUI FilesBody.tsx:98-114 的搜索开关：`aria-expanded={searchBarOpen}`，点一下展开/收起。
          if (!this.previewOnly) {
            Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image($r('app.media.dsh_workspace_search_outline')).width(15).height(15).supportSvg2(true).accessibilityLevel('no')
                .colorFilter(this.headerToolTint('search', this.searchBarOpen))
            }.key('desktopFileSearchToggle').id(this.fileFocusId('desktopFileSearchToggle'))
              .width(28).height(28).padding(0).borderRadius(Radius.S)
              .backgroundColor(this.headerToolBg('search', this.searchBarOpen))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilityText($r('app.string.desktop_file_results_placeholder'))
              .accessibilitySelected(this.searchBarOpen)
              .bindTips($r('app.string.desktop_file_results_placeholder'), FILE_PREVIEW_TOOL_TIPS)
              .onHover((hovered: boolean): void => { this.headerToolHover('search', hovered); })
              .onClick((): void => { this.toggleSearchBar(); }).hoverEffect(HoverEffect.None)
          }
        }
        if (this.selected !== undefined && this.fileOpen !== undefined) {
          DesktopDirectoryOpenButton({ target: this.previewFileOpenTarget(), scope: this.focusScope + '-header' })
        } else if (!this.previewOnly && this.selected === undefined && this.directoryOpenTarget !== undefined &&
          this.fileRoot() === this.directoryOpenTarget.path) {
          DesktopDirectoryOpenButton({ target: this.directoryOpenTarget, scope: this.focusScope })
        }
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close_fill')).width(16).height(16).supportSvg2(true)
            .accessibilityLevel('no')
        }.width(32).padding(0)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_files_close_panel')).onClick(this.onHide).hoverEffect(HoverEffect.Auto)
      }
      .height(38).padding({ left: 16, right: 6 }).width('100%')
      // WebUI FilesBody.module.css:157 header 底边 0.5px border-l3。
      .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_chrome_divider') })
      .onKeyEvent((event: KeyEvent): boolean => this.fileMenuKey(event, this.headerFileTarget()))
      if (this.selected !== undefined) {
        if (this.previewOnly) { this.PreviewWithNavigator() }
        else { this.PreviewBody() }
      } else {
        Column() { this.FileNavigatorContents() }.width('100%').layoutWeight(1)
      }
    }
    .height('100%').width('100%').backgroundColor($r('app.color.workspace_canvas'))
    // WebUI FilesBody.module.css:45 navigator 左侧 0.5px border-l3。
    .border({ width: { left: 0.5 }, color: $r('app.color.desktop_chrome_divider') })
  }
}

/** R265 行内动作小按钮（20vp / 4vp 圆角 / 14vp 图标）：图标交给既有 DesktopPluginArtwork（allowFallback=false，生命周期随组件）；idle=iconData，hoverIconData 不同时才预热第二层并以 opacity 切换。 */
@Component
struct DesktopFileRowActionButton {
  @Prop actionId: string = '';
  @Prop label: string = '';
  @Prop iconData: string = '';
  @Prop hoverIconData: string = '';
  @Prop rowPath: string = '';
  @Prop focusScope: string = '';
  onInvoke: (actionId: string) => void = (_actionId: string): void => {};
  onFocusAction: (actionId: string) => void = (_actionId: string): void => {};
  onBlurAction: (actionId: string) => void = (_actionId: string): void => {};
  @State private hovered: boolean = false;

  private hasHoverVariant(): boolean {
    return this.hoverIconData.length > 0 && this.hoverIconData !== this.iconData;
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      // 透明 labeled Button 独占焦点/命中/读屏；图标 Stack 为不截命中或焦点的纯装饰兄弟。
      Button('', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopFileRowAction-' + this.rowPath + '-' + this.actionId)
        .id('desktopFileRowAction-' + this.rowPath + '-' + this.actionId + this.focusScope)
        .width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON).padding(0)
        .borderRadius(FILE_ROW_ACTION_RADIUS)
        .backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)
        .hoverEffect(HoverEffect.None)
        .accessibilityText(this.label)
        .onHover((hovered: boolean): void => { this.hovered = hovered; })
        .onFocus((): void => { this.onFocusAction(this.actionId); })
        .onBlur((): void => { this.onBlurAction(this.actionId); })
        // 独立可点击按钮：原生命中落在本按钮（动作条在行主列 Stack 之外，不经过主行按钮），只触发行内动作。
        .onClick((): void => { this.onInvoke(this.actionId); })
      Stack({ alignContent: Alignment.Center }) {
        DesktopPluginArtwork({ icon: this.iconData, artworkSize: FILE_ROW_ACTION_ICON, allowFallback: false })
          .opacity(this.hovered && this.hasHoverVariant() ? 0 : 1)
          .animation({ duration: 120, curve: Curve.EaseOut })
        if (this.hasHoverVariant()) {
          DesktopPluginArtwork({ icon: this.hoverIconData, artworkSize: FILE_ROW_ACTION_ICON, allowFallback: false })
            .opacity(this.hovered ? 1 : 0)
            .animation({ duration: 120, curve: Curve.EaseOut })
        }
      }.width(FILE_ROW_ACTION_ICON).height(FILE_ROW_ACTION_ICON)
        .hitTestBehavior(HitTestMode.BLOCK_DESCENDANTS).focusable(false).tabIndex(-1)
        .accessibilityLevel('no-hide-descendants')
    }.width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON)
  }
}
