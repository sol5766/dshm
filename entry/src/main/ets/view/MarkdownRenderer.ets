/**
 * Markdown 渲染（P2：会话正文的呈现）。
 *
 * 【为什么与模型分开】切块与行内标注是**纯字符串处理**（`appstate/model/Markdown`，
 * 由 `tools/check-layout-fixtures.mjs` 本机直接跑）；这里只管"画成什么样"——
 * 字号、行高、代码块底色、引用条的取色与间距。分开放的好处是：解析规则能被断言，
 * 而样式调整不会碰到规则。
 *
 * 【为什么每次文本变化都重解析】流式回复是**一次一次追加**的，没有"解析一次用到底"的时机；
 * 文本长度是消息级（几 KB），重解析代价远低于渲染本身。解析器本身对"半截标记"是安全的
 * （未闭合的围栏、未配对的 `*` 都原样保留），所以流式过程中界面不会闪。
 *
 * 【为什么用 `Text > Span` 而不是每段一个组件】行内强调必须**跟着文字流换行**
 * （`**很长的一段粗体**` 在窄栏里要正常折行）。ArkUI 里只有 `Text > Span` 能做到；
 * `Row` 拼小块会在每块之间断开，窄栏下会变成一列碎块。
 *
 * 【流式块的 key 不带正文（qP1-1）】`blockKey` 原先在 `streaming` 时把 `block.text`
 * 拼进 key：每帧重算全部块的 key 等于对全文做一遍字符串拼接 + 哈希比较，长回复
 * 与长代码块都是 O(正文长度) 的固定开销；更糟的是 key 一变 ForEach 就销毁重建该块子树，
 * 连滚动位置、`TextController` 这些节点状态也跟着丢。
 *
 * 现在分两路：
 *   1. **纯文本块**（标题/段落，行内只有文字、链接与强调）交给独立 `MarkdownBlockView`，
 *      用 `@Prop block` 承接块数据。列表键只含 `位置:类别:级别`（`view:` 前缀），**不含正文**；
 *      正文变化经 `@Prop` 单向下发，节点复用、只重绘内容。
 *   2. **其余块**（代码块 / 表格 / 列表项 / 引用 / 脚注）仍由本组件绘制，列表键是
 *      `位置:类别:<内容版本号>`：`blockStamps` 按位置记一份内容指纹（`text`/`marker`/
 *      `ordered`/`level`/`closed`/内嵌媒体标识 + 资源会话），只有指纹真的变化才把该块
 *      版本 +1；未变的块（含流式里被重解析但内容一致的尾块）沿用旧键，节点继续复用。
 *      正文刷新仍走"重解析 → 该块版本 +1 → 该块重建"这条既有通道，因此 copy/wrap 这类
 *      按路径保存的局部状态（`copiedCode`/`unwrappedCode`/`codeHighlights`/`tableViewports`）
 *      在正文刷新时保持原样。
 *
 * 【第 2 路为什么必须依赖 key 重建，而不能也塞进子组件】这几条分支的绘制要读本组件
 * **按路径持有**的状态：copy/wrap 的 `Set<string>`、`codeHighlights`/`diffLayouts`、
 * 表格列宽与横向视口、预览态链接命中矩形、跨块 `SelectionContainer` 与 `TextController`
 * 缓存。把它们搬进子组件等于重写本文件的状态归属关系（同一份状态出现两套真值），
 * 而本仓真机上又踩过「`@BuilderParam` 注入父 Builder → JS 崩溃」（`NativePrimitives.ets`、
 * `SettingsPane.ets` 的 D4/E118 记载，`IndexContent.ets` 同款注释），父 Builder 无法安全注入
 * 子组件；本轮也没有构建/真机条件验证一次大搬移。因此第 2 路保持"块子树由本组件绘制 +
 * 内容版本号进 key"：视觉与交互行为不变，只让纯文本块（流式正文的主体）拿到节点复用。
 *
 * 代码块/表格的 Span 级 ForEach 键（`JSON.stringify(span)`、token 内容）属另一条
 * （qP1-13），本轮不动，保持该分支原行为。
 */

import { Fs, Lh, MarkdownStreamParser, MdBlock, MdBlockKind, MdSpan, Radius, SemanticColor, Sp,
  parseMarkdown, plainTextOf } from 'appstate';
import type { MdTable, MdTableAlignment, MdTableCell } from 'appstate';
import { ColorMetrics, LengthMetrics, Theme } from '@kit.ArkUI';
import lazy { SelectionContainer, SelectionContainerController, SelectionContainerEditMenuOptions,
  SelectionContainerOptions, SelectionContainerAttribute } from '@kit.ArkUI'; // dead-exempt: ArkUI 链式属性类型，编译器生成代码引用（check arkts 报 Cannot find name）
import { deviceInfo } from '@kit.BasicServicesKit';
import { image } from '@kit.ImageKit';
import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { text } from '@kit.ArkGraphics2D';
import { copyText, dialogMaterial, isOpenableUrl, mimeTypeForName, openExternalUrl } from 'platform';
import { getString, RpcCancellation } from 'connection';
import { WORKSPACE_FILES_STAT_ENDPOINT } from 'dshcompat';
import { DesktopMarkdownImage, DesktopMarkdownImageDialog, DesktopMarkdownImagePreviewContent,
  downloadDesktopMarkdownOriginal, prepareDesktopMarkdownOriginalDrag,
  readLargeMarkdownThumbnail, readMarkdownImage } from '../desktop/DesktopMarkdownImage';
import { desktopMarkdownImageSource } from '../desktop/DesktopMarkdownImageModel';
import { desktopMarkdownImageTransfer } from '../desktop/DesktopMarkdownImageTransfer';
import { DesktopAttachmentContextMenu, DesktopAttachmentMenuState } from '../desktop/DesktopAttachmentMenu';
import { DesktopPreparedAttachmentDrag } from '../desktop/DesktopAttachmentTransfer';
import type { DesktopImageTransferSource } from '../desktop/DesktopAttachmentTransfer';
import { DesktopMarkdownInlineImageTarget } from '../desktop/DesktopMarkdownInlineImageTarget';
import { loadDesktopMarkdownMath } from '../desktop/DesktopMarkdownMathEngine';
import { decodeDesktopMarkdownMath } from '../desktop/DesktopMarkdownMathImage';
import { supportsDesktopMarkdownCodeLanguage } from '../desktop/DesktopMarkdownCodeEngine';
import lazy { createDesktopMarkdownCodeHighlighter } from '../desktop/DesktopMarkdownCodeClient';
import type { DesktopMarkdownCodeHighlighter, DesktopMarkdownCodeToken } from '../desktop/DesktopMarkdownCodeEngine';
import { desktopMarkdownDiffFence, desktopMarkdownDiffGroups, DesktopMarkdownDiffKind,
  parseDesktopMarkdownDiff } from '../desktop/DesktopMarkdownDiffModel';
import type { DesktopMarkdownDiff, DesktopMarkdownDiffGroup, DesktopMarkdownDiffRow } from '../desktop/DesktopMarkdownDiffModel';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { desktopInlineCodeHttpUrl, DesktopReplyFileVocabulary } from '../desktop/DesktopReplyFileMentions';
import { desktopFileContextCopyPath, desktopFileContextPathItems, desktopFileContextTransferItems,
  DesktopFileContextAction, DesktopFileContextItem } from '../desktop/DesktopFileContextModel';
import { desktopMarkdownFileGlyph, desktopMarkdownFileMenuTitle, desktopMarkdownFileMenuIcon,
  desktopMarkdownReferenceAction } from '../desktop/DesktopMarkdownFileMenu';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from '../desktop/DesktopMenuOptions';
import { DesktopReferenceAction } from '../desktop/DesktopReferenceActions';
import type { DesktopHostActions, DesktopPluginDetailImageLoader } from '../desktop/DesktopHostActions';
import { desktopSecondaryFontSize } from '../desktop/DesktopTheme';
import type { DesktopTypography } from '../desktop/DesktopTheme';
import { clearDesktopTranscriptTextSelection, desktopTranscriptQuoteMenu, desktopTranscriptQuoteMenuItems,
  isDesktopTranscriptQuoteMenuItem } from './DesktopTranscriptQuoteSelection';
import hilog from '@ohos.hilog';

const DOMAIN: number = 0xD5A2;
const INLINE_CODE_LINE_BREAK: RegExp = new RegExp('\\r\\n?|\\n', 'g');
const FILE_MENTION_GESTURE: string = 'markdownFileMentionMenu';
/** 行内字重：ArkUI 的 `fontWeight` 同时接受枚举与数字（600 没有对应枚举）。 */
type MarkdownTextWeight = FontWeight | number;
/** 粗体（WebUI `strong`）字重：600，不是 700。 */
const STRONG_WEIGHT: number = 600;
/** 正文常态字重 400（`FontWeight.Normal`）：`@Prop` 只能传数值，子组件按同一个数还原。 */
const NORMAL_WEIGHT: number = 400;
/** WebUI 的 Markdown 标题阶梯（--dsw-font-markdown-h1..h4）：21/30、19/28、18/26、14/24。 */
const HEADING1_SIZE: number = 21;
const HEADING1_LINE_HEIGHT: number = 30;
const HEADING2_SIZE: number = 19;
const HEADING2_LINE_HEIGHT: number = 28;
const HEADING3_SIZE: number = 18;
const HEADING3_LINE_HEIGHT: number = 26;
const HEADING4_SIZE: number = 14;
const HEADING4_LINE_HEIGHT: number = 24;
/** 标题上留白：h1–h3 取 32、h4–h6 取 16（MarkdownText.module.css:16-29 h1/h2/h3 margin 32px 0 16px；:31-39 h4 及 h5/h6 为 16px 0）。 */
const HEADING_GAP_LARGE: number = 32;
/** 分隔线上下留白 32（MarkdownText.module.css:153-159 hr margin 32px 0）。 */
const RULE_GAP: number = 32;
/** 链接常态字重 500（MarkdownText.module.css:66 font-weight:500）。 */
const LINK_WEIGHT: number = 500;
/** 代码块头部：CodeCard.module.css:15 padding 10px 18px 8px 22px、:20 font 11px/18px、:43-48 gap 4px、:56-64 24×24 + radius sm。 */
const CODE_HEADER_SIZE: number = 11;
const CODE_HEADER_LINE_HEIGHT: number = 18;
const CODE_HEADER_PAD_TOP: number = 10;
const CODE_HEADER_PAD_BOTTOM: number = 8;
const CODE_HEADER_PAD_LEFT: number = 22;
const CODE_HEADER_PAD_RIGHT: number = 18;
const CODE_ACTION_SIZE: number = 24;
const CODE_ACTION_GAP: number = 4;
/** 代码字号基线 11（DESKTOP_CODE_SIZE 默认值），用于按字号设置线性缩放头部字。 */
const CODE_BASE_SIZE: number = 11;
/** MarkdownText.module.css:177–188、416–424：行内代码圆角 radius-xs = 4（与平台 Radius.XS 一致）。 */
const INLINE_CODE_SCALE: number = 0.875;
const INLINE_CODE_COMPACT_RADIUS: number = 4;
/** 代码块正文：聊天围栏带 toolbarLabels → CodeBlock 走 CodeCard `.card` 分支（CodeBlock.tsx:184,246），
 *  CodeCard.module.css:107-109 覆盖 body 内距为 6px 22px 20px；左右 22 对齐。 */
const CODE_BODY_PAD_X: number = 22;
const CODE_BODY_PAD_TOP: number = 6;
const CODE_BODY_PAD_BOTTOM: number = 20;
/** 表格字号 13 / 行高 22（MarkdownText.module.css:121-133 --dsw-font-markdown-table / -table-head）。 */
const TABLE_FONT_SIZE: number = 13;
const TABLE_LINE_HEIGHT: number = 22;
/** 列表正文起点 18：marker 槽 18 + 无间距（MarkdownText.module.css:112-115 padding-left:18px）。 */
const LIST_MARKER_SLOT: number = 18;
/** 引用竖线 2px、左内距 14px（MarkdownText.module.css:161-165 border-left:2px / padding-left:14px）。 */
const QUOTE_BAR_WIDTH: number = 2;
const QUOTE_PAD_LEFT: number = 14;
/** compact 变体：13 / 20 + label-tertiary（MarkdownText.module.css:354-359）。 */
const COMPACT_TEXT_SIZE: number = 13;
const COMPACT_LINE_HEIGHT: number = 20;
const COMPACT_BLOCK_GAP: number = 4;
/** 图片高度上限 360（MarkdownText.module.css:492 .imageButton .image max-height:360px）。 */
const IMAGE_MAX_HEIGHT: number = 360;

interface MarkdownMentionMenu {
  serial: number;
  key: string;
  owner: string;
  path: string;
  absolute: string;
  copyPath: string;
  offset: Position;
}

interface MarkdownInlineProjection {
  raw: string;
  plain: string;
  quote: string;
  decoration: boolean;
  image: boolean;
}

/**
 * 块的内容指纹（qP1-1）。
 *
 * 【为什么不把正文存进 key】key 里塞正文会让每帧对全文做一遍字符串拼接；这里按位置
 * 比对指纹，只有真的变了才递增 `version`，未变的块继续按旧 key 复用节点。
 */
interface MarkdownBlockStamp {
  block: MdBlock;
  text: string;
  marker: string;
  ordered: boolean;
  level: number;
  closed: boolean;
  media: string;
  assets: string;
  version: number;
}

/**
 * 块树的纯派生事实（引用选区资格 / 复制去 mention 时的图片判定）。
 *
 * 按不可变块对象缓存（WeakMap）：流式解析冻结的前缀块对象在后续 chunk 直接命中，
 * 只有尾部重解析的新对象才需要重新计算，避免每 chunk 两次递归全块扫描。
 */
interface MarkdownBlockFacts {
  table: boolean;
  openCode: boolean;
  images: boolean;
}

/** `blockKey` 的派生键缓存；仅当位置/模式/预览代际/块版本未变时复用字符串。 */
interface MarkdownBlockKeyMemo {
  path: string;
  index: number;
  containerPath: string;
  streaming: boolean;
  scopeActive: boolean;
  previewGeneration: number;
  version: number;
  lang: string;
  closed: boolean;
  key: string;
}
const TAG: string = 'dshm/markdown';
const DETAIL_PREVIEW_EDGE: number = 2048;
const TABLE_COLUMN_MIN: number = 100;

function localMarkdownSpans(spans: MdSpan[]): void {
  for (const span of spans) {
    if (span.image !== undefined) {
      span.text = span.image.alt;
      span.image = undefined;
    }
    span.href = '';
  }
}

function localMarkdownBlocks(blocks: MdBlock[]): void {
  for (const block of blocks) {
    localMarkdownSpans(block.spans);
    if (block.children !== undefined) { localMarkdownBlocks(block.children); }
    if (block.table !== undefined) {
      for (const cell of block.table.header) { localMarkdownSpans(cell.spans); }
      for (const row of block.table.rows) {
        for (const cell of row) { localMarkdownSpans(cell.spans); }
      }
    }
  }
}
const TABLE_COLUMN_MAX: number = 320;
const TABLE_PAD_X: number = 16;
const TABLE_PAD_Y: number = 10;
const TABLE_KEYBOARD_SCROLL_STEP: number = 40;

interface MarkdownPreviewTableLink {
  table: string;
  left: number;
  top: number;
}

interface MarkdownInlineImage {
  version: number;
  uri?: string;
  picture?: image.PixelMap;
  oversized?: boolean;
  workspaceStaging?: boolean;
  preparedDrag?: DesktopPreparedAttachmentDrag;
  thumbnailAttempted?: boolean;
  width: number;
  height: number;
}

interface MarkdownInlineImageArea {
  span: MdSpan;
  index: number;
  version: number;
  fragment: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MarkdownRenderedFormula {
  picture: image.PixelMap;
  width: number;
  height: number;
  baseline: number;
  color: string;
}

interface MarkdownFormulaRequest {
  source: string;
  display: boolean;
  size: number;
  color: string;
  version: number;
}

interface MarkdownCodeRequest {
  source: string;
  language: string;
  highlighter: DesktopMarkdownCodeHighlighter;
}

interface MarkdownCodeHighlight {
  source: string;
  language: string;
  lines: DesktopMarkdownCodeToken[][];
}

interface MarkdownDiffRequest {
  source: string;
  sides: Map<string, DesktopMarkdownCodeHighlighter>;
}

interface MarkdownDiffHighlight {
  group: DesktopMarkdownDiffGroup;
  lines?: DesktopMarkdownCodeToken[][];
}

interface MarkdownDiffBand {
  row: number;
  kind: DesktopMarkdownDiffKind;
  top: number;
  height: number;
}

interface MarkdownDiffLayout {
  source: string;
  wrapped: boolean;
  bands: MarkdownDiffBand[];
}

interface MarkdownPreviewLinkRange {
  span: number;
  href: string;
  start: number;
  end: number;
}

interface MarkdownPreviewLinkRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MarkdownPreviewLinkArea {
  span: number;
  href: string;
  fragments: MarkdownPreviewLinkRect[];
  image?: boolean;
}

function markdownPreviewLinkHref(span: MdSpan): string {
  return span.image === undefined && span.math === undefined && span.footnote === undefined &&
    !span.footnoteReturn && isOpenableUrl(span.href) ? span.href : '';
}

function markdownPreviewLinkedImageHref(span: MdSpan): string {
  return span.image !== undefined && isOpenableUrl(span.href) ? span.href : '';
}

function markdownPreviewLinkRanges(spans: MdSpan[], length: (span: MdSpan) => number,
  imageHref?: (span: MdSpan) => string): MarkdownPreviewLinkRange[] {
  const ranges: MarkdownPreviewLinkRange[] = [];
  let authored: MarkdownPreviewLinkRange | undefined;
  let start = 0;
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    const end = start + length(span);
    const plainHref = markdownPreviewLinkHref(span);
    const href = plainHref || imageHref?.(span) || '';
    if (!href || end <= start) {
      authored = undefined;
    } else if (plainHref && span.linkContinue === true && span.linkStart !== true && authored !== undefined &&
      authored.href === href && authored.end === start) {
      authored.end = end;
    } else {
      const range: MarkdownPreviewLinkRange = { span: index, href: href, start: start, end: end };
      ranges.push(range);
      authored = plainHref && span.linkStart === true ? range : undefined;
    }
    start = end;
  }
  return ranges;
}

function markdownPreviewLinkId(scope: string, key: string, span: number): string {
  return scope + '-' + key + '-' + span;
}

/** 空块：`@Prop block` 的本地初始化值（ArkTS 的 @Prop 必须给初值）。 */
function emptyMarkdownBlock(): MdBlock {
  return { kind: MdBlockKind.PARAGRAPH, level: 0, ordered: false, marker: '', lang: '', closed: true,
    spans: [], text: '' };
}

/** 片段拼成纯文本（引用块按整段渲染：引用里再分行会显得碎）。 */
function spansTextOf(spans: MdSpan[]): string {
  let out: string = '';
  for (let index = 0; index < spans.length; index++) {
    out += spans[index].text;
  }
  return out;
}

/**
 * ForEach 的 span 稳定键（US2 · R3）：替代逐 span 的对象序列化键。
 *
 * 【为什么】`MarkdownRenderer` 是最热组件，旧键在每次 build 里对每个 span 做整对象
 * `JSON.stringify`（含转义与临时对象分配），是真实可测的分配热点。
 * 【为什么仍然安全刷新】键由「位置:类别:标志:链接:原文」廉价拼出——原文一变键即变，流式追加/替换
 * 都会让 ForEach 重建对应 Span；同位置同内容则复用节点。信息覆盖面与旧键等价（旧键序列化了全部字段，
 * 这里只拼真正影响渲染的那几项），不丢刷新、不引错误复用。
 */
function markdownSpanKey(span: MdSpan, item: number): string {
  let tag: string = '';
  if (span.image !== undefined) {
    tag = 'i:' + span.image.destination + ':' + span.image.alt;
  } else if (span.math !== undefined) {
    tag = 'm:' + span.math;
  } else if (span.footnote !== undefined) {
    tag = 'f:' + span.footnote.toString();
  } else if (span.footnoteReturn === true) {
    tag = 'r';
  }
  let flags: string = '';
  if (span.bold) { flags += 'b'; }
  if (span.italic) { flags += 'i'; }
  if (span.code) { flags += 'c'; }
  if (span.strike) { flags += 's'; }
  return item + ':' + tag + ':' + flags + ':' + span.href + ':' + span.text;
}

/**
 * 纯文本块（标题 / 段落）的渲染单元（qP1-1）。
 *
 * 【为什么抽成独立 @Component】列表项的数据入口是 `@Prop block`：流式追加时块对象换新，
 * ArkUI 按 `@Prop` 单向下发，ForEach 靠 `位置:类别:级别` 复用节点，只有真正变了的内容重绘。
 * 原先这条分支把正文拼进 key，每帧都要销毁重建整段正文的子树。
 * （同仓 `TurnView` 在 `ForEach` 里用 `@Prop turn` + 稳定键，就是这条口径的先例。）
 *
 * 【为什么只画纯文本】带图片 / 公式 / 脚注 / 行内 `code` 药丸的块要读父组件按路径持有的
 * 图片与公式缓存、mention 命中几何、预览态链接覆盖层，搬过来会变成两套真值；
 * 这类块继续由父组件绘制（见文件头 qP1-1 的两条口径）。
 *
 * 【没有搬过来的交互回调】父组件的 `onMouse` / mention 长按手势 / `bindContextMenu` 与
 * `onTextSelectionChange` 在纯文本分支上恒为空操作（没有图片、没有 `code` 路径 chip，
 * 因而没有可命中的 mention 与图片区域），所以这里不挂它们；跨块选中仍由父组件的
 * `SelectionContainer` 汇总，不受影响。
 */
@Component
struct MarkdownBlockView {
  /** 块数据：本组件唯一的数据入口（正文变化只更新这个 @Prop，不换 key）。 */
  @Prop block: MdBlock = emptyMarkdownBlock();
  /** 与上一块的间距（块间距规则仍在父组件里，算好传进来）。 */
  @Prop topGap: number = 0;
  @Prop textSize: number = Fs.BODY;
  /** 行高：标题按阶梯、段落是 size+10 / compact 20（都由父组件算好）。 */
  @Prop lineHeight: number = 0;
  /** 常态字重：段落 400、标题 600；`boldHeading` 时改取 `FontWeight.Bold`（h1–h3 非 compact）。 */
  @Prop textWeight: number = 400;
  @Prop boldHeading: boolean = false;
  @Prop textColor: Resource = SemanticColor.TEXT_PRIMARY;
  @Prop textFamily: string = '';
  @Prop alignment: TextAlign = TextAlign.Start;
  @Prop streaming: boolean = false;
  @Prop localOnly: boolean = false;
  /** 行内菜单口径与父组件的 `quoteOptions` 一致：非跨块选中共存、且宿主给了 quoteSourceKey。 */
  @Prop quoteEnabled: boolean = false;
  @Prop quoteOwner: string = '';
  onOpenLink: (href: string) => void = () => {};
  /** 引用菜单的两个判定：能不能引用（宿主策略）与真的引用（副作用在宿主）。 */
  mayQuote: (owner: string) => boolean = () => false;
  requestQuote: (owner: string, excerpt: string) => boolean = () => false;

  private quoteControllerValue?: TextController;
  private textOptionsValue?: TextOptions;

  private quoteController(): TextController {
    if (this.quoteControllerValue === undefined) { this.quoteControllerValue = new TextController(); }
    return this.quoteControllerValue;
  }

  private textOptions(): TextOptions {
    if (this.textOptionsValue === undefined) {
      this.textOptionsValue = { controller: this.quoteController() };
    }
    return this.textOptionsValue;
  }

  private baseWeight(): MarkdownTextWeight {
    return this.boldHeading ? FontWeight.Bold : this.textWeight;
  }

  /** 链接地址：与父组件的 `inlineLink` 同口径（本地模式不外跳、流式只认 http）。 */
  private hrefOf(span: MdSpan): string {
    if (this.localOnly) { return ''; }
    if (span.href) { return this.streaming ? desktopInlineCodeHttpUrl(span.href.trim()) : span.href; }
    return '';
  }

  private quoteMenu(): EditMenuOptions {
    return desktopTranscriptQuoteMenu((): string => spansTextOf(this.block.spans),
      (): boolean => this.mayQuote(this.quoteOwner),
      (excerpt: string): boolean => this.requestQuote(this.quoteOwner, excerpt),
      (): void => { clearDesktopTranscriptTextSelection(this.quoteController()); });
  }

  build() {
    Column() {
      Text(undefined, this.quoteEnabled ? this.textOptions() : undefined) {
        ForEach(this.block.spans, (span: MdSpan, item: number): void => {
          this.inlineSpan(span)
        }, (span: MdSpan, item: number): string => markdownSpanKey(span, item))
      }
      .fontSize(this.textSize)
      .lineHeight(this.lineHeight)
      .width('100%')
      .textAlign(this.alignment)
      // 长 URL 撑出列：对齐 MarkdownText.module.css:7 的 overflow-wrap:anywhere。
      .wordBreak(WordBreak.BREAK_WORD)
      .copyOption(CopyOptions.LocalDevice)
      .editMenuOptions(this.quoteMenu())
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .margin({ top: this.topGap })
  }

  @Builder
  private inlineSpan(span: MdSpan) {
    Span(span.text)
      .fontSize(this.textSize)
      // 链接字重 500（MarkdownText.module.css:66 `a{font-weight:500}`），粗体仍 600（:12-14）。
      .fontWeight(span.bold ? STRONG_WEIGHT : (this.hrefOf(span).length > 0 ? LINK_WEIGHT : this.baseWeight()))
      .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
      // 链接取 --dsw-alias-link（MarkdownText.module.css:65 `a{color:var(--dsw-alias-link)}`）。
      .fontColor(this.hrefOf(span).length > 0 ? $r('app.color.desktop_reference_text') : this.textColor)
      .decoration({ type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
        color: this.hrefOf(span).length > 0 ? $r('app.color.desktop_reference_text') : this.textColor })
      .fontFamily(this.textFamily)
      .onClick((): void => { if (this.hrefOf(span).length > 0) { this.onOpenLink(this.hrefOf(span)); } })
  }
}

@Component
struct MarkdownCodeActionButton {
  @Prop icon: Resource = $r('app.media.dsh_session_copy');
  @Prop label: Resource = $r('app.string.desktop_markdown_code_copy');
  @Prop tip: Resource = $r('app.string.desktop_markdown_code_copy');
  @Prop selected: boolean = false;
  @Prop actionKey: string = '';
  onAction: () => void = (): void => {};

  @State private hovered: boolean = false;

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(this.icon).width(14).height(14)
        .colorFilter($r('app.color.desktop_surface_label_secondary'))
        .supportSvg2(true).accessibilityLevel('no')
    // 按钮 24×24、圆角 sm 8（CodeCard.module.css:56-64 .action width/height/border-radius）。
    }.key(this.actionKey).width(CODE_ACTION_SIZE).height(CODE_ACTION_SIZE).padding(0)
      .borderRadius(Radius.S)
      .backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .hoverEffect(HoverEffect.None).stateEffect(false)
      .focusBox({
        margin: LengthMetrics.vp(2),
        strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary')),
        strokeWidth: LengthMetrics.vp(1)
      })
      .accessibilityText(this.label).accessibilitySelected(this.selected)
      .focusOnTouch(false)
      .bindTips(this.tip, { appearingTime: 480, enableArrow: false, systemMaterial: dialogMaterial() })
      .onHover((isHover: boolean): void => { this.hovered = isHover; })
      .onClick((): void => { this.onAction(); })
  }
}

@Component
export struct MarkdownRenderer {
  /**
   * 原始 Markdown 文本（由宿主给；变化即重解析）。
   *
   * 【为什么传原文而不是传解析结果】解析结果要经过宿主（`Index` 的投影/host 门面）才能进来，
   * 那会把"呈现细节"塞进状态层；传原文则宿主完全不必知道 Markdown 的存在。
   */
  @Prop @Watch('onTextChanged') text: string = '';
  @Prop @Watch('onTextChanged') streaming: boolean = false;
  @Prop @Watch('onTextChanged') localOnly: boolean = false;
  /**
   * 次要语气（思考过程、过程说明用）：字号小一档、颜色降一级。
   *
   * 【为什么用入参而不是在调用点包一层样式】同一份 Markdown 在两处的差别只有"语气"，
   * 包一层等于把渲染逻辑抄两遍。
   */
  @Prop @Watch('onFormulaAppearanceChanged') muted: boolean = false;
  /**
   * 紧凑变体（推理正文）：13/20 + label-tertiary、块间隔 4
   * （MarkdownText.module.css:354-359；调用点 chat/ReasoningContent.tsx:16 variant="compact"）。
   */
  @Prop compact: boolean = false;
  @Prop @Watch('refreshPreviewLinkLayout') typography: DesktopTypography | undefined = undefined;
  @Prop codeFamily: string = 'monospace';
  @Prop @Watch('resetPreviewLinkFocus') previewLinkFocusScope: string = '';
  @Prop @Watch('onQuoteOwnerChanged') quoteOwner: string = '';
  @Prop quoteSourceKey: string = '';
  @Prop @Watch('resetInlineImages') assetSessionId: string = '';
  @Prop @Watch('resetInlineImages') assetDirectory: string = '';
  @StorageProp('dshAppearanceMode') @Watch('onFormulaAppearanceChanged') private formulaAppearance: string = 'system';
  assetHost?: DesktopHostActions;
  /** Bound by the detail pane: reads a relative image from the exact document it rendered. */
  detailImageLoader?: DesktopPluginDetailImageLoader;
  /** Identity of that exact document; a request from an older identity may never publish here. */
  @Prop @Watch('onDetailDocumentChanged') detailDocumentId: string = '';
  replyFileMentions?: DesktopReplyFileVocabulary;
  @Prop canAddFileMention: boolean = false;
  onLink?: (href: string) => void;
  onKeyboardLink?: (href: string) => void;
  onFileMention?: (owner: string, path: string) => void;
  onFileMentionAction?: (owner: string, action: DesktopReferenceAction, path: string) => void;
  canQuote?: (sessionId: string) => boolean;
  onQuote?: (sessionId: string, excerpt: string) => boolean;

  @State blocks: MdBlock[] = [];
  @State private tableViewports: Map<string, number> = new Map();
  private readonly previewTableScrollers = new Map<string, Scroller>();
  @State private crossBlockSelection: boolean = false;
  @State private unwrappedCode: Set<string> = new Set();
  @State private copiedCode: Set<string> = new Set();
  @State private inlineImages?: Map<string, MarkdownInlineImage> = undefined;
  @State private inlineWidths?: Map<string, number> = undefined;
  @State private formulas?: Map<string, MarkdownRenderedFormula> = undefined;
  private readonly formulaLoads: Map<string, MarkdownFormulaRequest> = new Map();
  private formulaVersion: number = 0;
  private formulaForeground?: string;
  @State private mentionMenu?: MarkdownMentionMenu = undefined;
  private mentionMenuSerial: number = 0;
  private pendingMentionAction?: DesktopFileContextAction;
  private readonly mentionSelections: Map<string, MarkdownInlineProjection> = new Map();
  private selectedMentionRows: string[] = [];
  private readonly codeCopyTimers: Map<string, number> = new Map();
  private readonly codeRequests: Map<string, MarkdownCodeRequest> = new Map();
  private readonly diffRequests: Map<string, MarkdownDiffRequest> = new Map();
  private readonly diffModels: WeakMap<MdBlock, DesktopMarkdownDiff> = new WeakMap();
  @State private diffLayouts?: Map<string, MarkdownDiffLayout> = undefined;
  @State private codeHighlights?: Map<string, MarkdownCodeHighlight> = undefined;
  @State private darkCode: boolean = false;
  private highlightedMarkdown: string = '';
  private codeOwnerVersion: number = 0;
  private inlineImageVersion: number = 0;
  private readonly detailImageCancellations: Map<string, RpcCancellation> = new Map();
  private detailImageGeneration: number = 0;
  private inlineImageDialog?: DesktopMarkdownImageDialog;
  @State private inlineImageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();
  @State private inlineImageMenuRow: string = '';
  @State private inlineDragAreas?: Map<string, MarkdownInlineImageArea[]> = undefined;
  private readonly inlineGeometryTimers: Map<string, number> = new Map();
  /** 同 key 已有待触发几何刷新时只替换到最新 spans，避免流式每 chunk 取消/重排定时器。 */
  private readonly inlineGeometrySpans: Map<string, MdSpan[]> = new Map();
  private readonly visibleInlineImageRows: Map<string, MdSpan[]> = new Map();
  private readonly inlineThumbnailJobs: Set<number> = new Set();
  private inlineGeometryGeneration: number = 0;
  private selectionController?: SelectionContainerController;
  private readonly quoteTextOptions: Map<string, TextOptions> = new Map();
  @State private previewLinkAreas?: Map<string, MarkdownPreviewLinkArea[]> = undefined;
  @State private focusedPreviewLink: string = '';
  @State private focusedPreviewTable: string = '';
  private pressedPreviewLink: string = '';
  @State private previewLinkGeneration: number = 0;
  private previewLinkRows?: Map<string, MdSpan[]>;
  private previewLinkFrames?: Set<string>;
  private tablePreferred: WeakMap<MdTable, number[]> = new WeakMap();
  private streamParser?: MarkdownStreamParser;
  private streamOwner: string = '';
  private measuredTableStyle: string = '';
  private mounted: boolean = false;
  /** 按位置（`blockPath`）记的块渲染指纹；只在内容真的变化时递增版本号（qP1-1）。 */
  private readonly blockStamps: Map<string, MarkdownBlockStamp> = new Map();
  /** 当前 blocks 来自流式解析时的前缀冻结计数与解析器代际；-1 表示非流式/非冻结（整树重扫）。 */
  private blockPrefixCount: number = -1;
  private blockGeneration: number = -1;
  /** syncBlockStamps 已记账的冻结前缀（同代际 + 同资源会话时可增量跳过）。 */
  private stampGeneration: number = -1;
  private stampAssets: string = '';
  private stampFrozenCount: number = 0;
  private stampPrefixPathSet: Set<string> = new Set<string>();
  /** 上一次 onTextChanged 看到的正文：用于区分流式追加与正文替换。 */
  private lastMarkdownText: string = '';
  /** 内嵌媒体（图片/脚注/行内公式）依赖的资源会话 + 目录；随 @Prop 变化，参与 key 指纹。 */
  private assetStamp: string = '';
  /** 当前是否存在活动选区（onTextSelectionChange 上报）；仅活动时才调 clearTextSelection。 */
  private quoteSelectionActive: boolean = false;
  /** 按块对象索引的块树事实缓存（WeakMap：随块对象回收，不跨会话共享）。 */
  private readonly blockFactsCache: WeakMap<MdBlock, MarkdownBlockFacts> = new WeakMap();
  /** 顶层 `this.blocks` 汇总事实；同一数组引用（文本/模式未变）时直接复用。 */
  private blockFactsBlocks?: MdBlock[] = undefined;
  private blockFactsTop?: MarkdownBlockFacts = undefined;
  /** 纯文本块分类缓存（只依赖块内容与 previewLinkFocusScope 是否为空）。 */
  private readonly plainTextBlockCache: WeakMap<MdBlock, boolean> = new WeakMap();
  /** `blockKey` 派生键缓存（按块对象；键输入变化即重算）。 */
  private readonly blockKeyMemo: WeakMap<MdBlock, MarkdownBlockKeyMemo> = new WeakMap();

  aboutToAppear(): void {
    this.mounted = true;
    this.blocks = this.readMarkdownBlocks();
    this.lastMarkdownText = this.text;
    this.syncBlockStamps();
    this.refreshQuoteSelection();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.cancelMentionMenu();
    this.quoteTextOptions.clear();
    if (this.previewLinkFocusScope) { this.resetPreviewLinkFocus(); }
    this.resetCodeFeedback();
    this.resetCodeHighlights();
    this.resetInlineImages();
    this.releaseFormulas();
    this.streamParser = undefined;
    this.streamOwner = '';
  }

  private resetCodeFeedback(): void {
    this.codeOwnerVersion++;
    this.codeCopyTimers.forEach((timer: number): void => { clearTimeout(timer); });
    this.codeCopyTimers.clear();
    if (this.copiedCode.size > 0) { this.copiedCode = new Set<string>(); }
  }

  onTextChanged(): void {
    if (this.previewLinkFocusScope) { this.resetPreviewLinkFocus(); }
    this.cancelMentionMenu();
    // 流式追加（同一消息持续增长）：不整份释放公式位图、内嵌图片与几何状态。
    // 追加不会删掉已有内容，已解码公式与图片继续命中缓存；流式结束、正文替换或非流式编辑时才完整清理。
    const streamingAppend = this.streaming && this.text.length >= this.lastMarkdownText.length &&
      this.text.startsWith(this.lastMarkdownText);
    this.lastMarkdownText = this.text;
    if (!streamingAppend) { this.clearInlineImageGeometry(); }
    if ((this.codeRequests.size > 0 || this.diffRequests.size > 0 || this.codeHighlights !== undefined ||
      this.diffLayouts !== undefined) &&
      !this.text.startsWith(this.highlightedMarkdown)) {
      this.resetCodeHighlights();
    }
    const blocks = this.readMarkdownBlocks();
    if (blocks !== this.blocks) { this.blocks = blocks; }
    this.syncBlockStamps();
    if (!streamingAppend) {
      this.pruneInlineImages();
      this.releaseFormulas();
    }
    this.refreshQuoteSelection();
  }

  private readMarkdownBlocks(): MdBlock[] {
    if (this.localOnly) {
      // Cold history still uses the ordinary Markdown renderer but never loads attached media or opens links.
      const blocks = parseMarkdown(this.text);
      localMarkdownBlocks(blocks);
      this.blockPrefixCount = -1;
      this.blockGeneration = -1;
      return blocks;
    }
    if (this.streaming) {
      if (this.streamParser === undefined || this.streamOwner !== this.assetSessionId) {
        this.streamOwner = this.assetSessionId;
        this.streamParser = new MarkdownStreamParser();
      }
      const result = this.streamParser.update(this.text);
      this.blockPrefixCount = result.frozenCount;
      this.blockGeneration = result.generation;
      return result.blocks;
    }
    const stream = this.streamParser;
    this.streamParser = undefined;
    this.streamOwner = '';
    this.blockPrefixCount = -1;
    this.blockGeneration = -1;
    return stream === undefined ? parseMarkdown(this.text) : stream.update(this.text, false).blocks;
  }

  onQuoteOwnerChanged(): void {
    this.resetCodeFeedback();
    this.refreshQuoteSelection();
  }

  onDetailDocumentChanged(): void {
    // The pane rebound a different document. In-flight detail reads belong to the old one.
    this.resetInlineImages();
  }

  onWillApplyTheme(_theme: Theme): void {
    // System theme callbacks can precede the corresponding ResourceManager update.
    if (this.formulaLoads.size > 0 || this.codeRequests.size > 0 || this.codeHighlights !== undefined) {
      Promise.resolve().then((): void => { this.onFormulaAppearanceChanged(); });
    }
  }

  private refreshQuoteSelection(): void {
    if (!this.mounted) { return; }
    // 没有活动选区时 clearTextSelection 是空操作：只在选区真的存在时清一次，
    // 清完即回到 false，后续 chunk 不再重复调平台接口。
    if (this.quoteSelectionActive) {
      this.quoteSelectionActive = false;
      this.selectionController?.clearTextSelection();
    }
    if (this.mentionSelections.size > 0) { this.mentionSelections.clear(); }
    if (this.selectedMentionRows.length > 0) { this.selectedMentionRows = []; }
    const facts = this.scanBlockFacts();
    const eligible = deviceInfo.sdkApiVersion >= 26 && this.quoteOwner.length > 0 &&
      (this.blocks.length > 1 || facts.table) && !facts.openCode;
    if (eligible && this.selectionController === undefined) {
      try {
        this.selectionController = new SelectionContainerController();
      } catch (_) {
        // The Text selection menu also works on devices without SelectionContainer.
      }
    }
    const crossBlock = eligible && this.selectionController !== undefined;
    if (this.crossBlockSelection !== crossBlock) { this.crossBlockSelection = crossBlock; }
  }

  /** 顶层块集合汇总事实：同一 `this.blocks` 引用直接复用（文本/模式变化才会换数组）。 */
  private scanBlockFacts(): MarkdownBlockFacts {
    const cachedTop = this.blockFactsTop;
    if (cachedTop !== undefined && this.blockFactsBlocks === this.blocks) { return cachedTop; }
    let table = false;
    let openCode = false;
    let images = false;
    for (const block of this.blocks) {
      const facts = this.blockFacts(block);
      if (facts.table) { table = true; }
      if (facts.openCode) { openCode = true; }
      if (facts.images) { images = true; }
      if (table && openCode && images) { break; }
    }
    const top: MarkdownBlockFacts = { table: table, openCode: openCode, images: images };
    this.blockFactsBlocks = this.blocks;
    this.blockFactsTop = top;
    return top;
  }

  /** 单块（含其 children 子树）的递归事实；按块对象 WeakMap 缓存，冻结前缀块 O(1) 命中。 */
  private blockFacts(block: MdBlock): MarkdownBlockFacts {
    const cached = this.blockFactsCache.get(block);
    if (cached !== undefined) { return cached; }
    const facts: MarkdownBlockFacts = {
      table: block.kind === MdBlockKind.TABLE,
      openCode: block.kind === MdBlockKind.CODE && !block.closed,
      images: this.blockHasImages(block)
    };
    const children = block.children;
    if (children !== undefined) {
      for (const child of children) {
        const childFacts = this.blockFacts(child);
        if (childFacts.table) { facts.table = true; }
        if (childFacts.openCode) { facts.openCode = true; }
        if (childFacts.images) { facts.images = true; }
        if (facts.table && facts.openCode && facts.images) { break; }
      }
    }
    this.blockFactsCache.set(block, facts);
    return facts;
  }

  /** 本块自身（正文 span + 表格单元格）是否含 Markdown 图片（不含 children）。 */
  private blockHasImages(block: MdBlock): boolean {
    if (this.hasMarkdownImages(block.spans)) { return true; }
    const table = block.table;
    if (table === undefined) { return false; }
    for (const cell of table.header) {
      if (this.hasMarkdownImages(cell.spans)) { return true; }
    }
    for (const row of table.rows) {
      for (const cell of row) {
        if (this.hasMarkdownImages(cell.spans)) { return true; }
      }
    }
    return false;
  }

  private selectionOptions(): SelectionContainerOptions | undefined {
    const controller = this.selectionController;
    return controller === undefined ? undefined : { controller: controller };
  }

  /** 标题字号：按 WebUI 的 21 / 19 / 18 / 14 阶梯，随正文缩放。 */
  private headingSize(level: number): number {
    // compact 标题继承正文字号（MarkdownText.module.css:361-366 :is(h1..h6){font:inherit}）。
    if (this.compact) {
      return this.compactTextSize();
    }
    const delta = this.textDelta();
    if (level <= 1) {
      return HEADING1_SIZE + delta;
    }
    if (level === 2) {
      return HEADING2_SIZE + delta;
    }
    if (level === 3) {
      return HEADING3_SIZE + delta;
    }
    return HEADING4_SIZE + delta;
  }

  /** 正文相对 14 基线的增量（桌面默认 textSize 14，见 DesktopTheme.ets:32）。 */
  private textDelta(): number {
    return this.typography === undefined ? 0 : this.typography.textSize - Fs.SECONDARY;
  }

  /** 代码字号相对 11 基线的增量。 */
  private codeDelta(): number {
    return (this.typography?.codeSize ?? CODE_BASE_SIZE) - CODE_BASE_SIZE;
  }

  /** .40 中次级字体在正文 14 以上使用 max(13, size - 2)，字高和行高共享这个增量。 */
  private secondaryDelta(): number {
    return this.typography === undefined ? 0 : desktopSecondaryFontSize(this.typography.textSize) - COMPACT_TEXT_SIZE;
  }

  private compactTextSize(): number {
    return COMPACT_TEXT_SIZE + this.secondaryDelta();
  }

  /** 行高：compact 13/20（MarkdownText.module.css:354-359），其余 size+10（:93 基线 14/24）。 */
  private inlineLineHeight(size: number): number {
    if (this.compact) {
      return COMPACT_LINE_HEIGHT + this.secondaryDelta();
    }
    return this.typography === undefined ? size * Lh.BODY : size + 10;
  }

  /** 标题字重：h1–h3 保持 700，h4–h6 按 WebUI 降到 600（MarkdownText.module.css:67-88 + :36-39 h5/h6 base-strong）；compact 一律 600（:361-366）。 */
  private headingWeight(level: number): MarkdownTextWeight {
    return this.compact || level >= 4 ? STRONG_WEIGHT : FontWeight.Bold;
  }

  /** 标题行高：与 WebUI 的 30 / 28 / 26 / 24 取齐（0 = 非标题，沿用段落算法）。 */
  private headingLineHeight(block: MdBlock): number {
    if (block.kind !== MdBlockKind.HEADING) {
      return 0;
    }
    // compact 标题行高与正文一致 20（MarkdownText.module.css:361-366 font:inherit）。
    if (this.compact) {
      return COMPACT_LINE_HEIGHT + this.secondaryDelta();
    }
    const delta = this.textDelta();
    if (block.level <= 1) {
      return HEADING1_LINE_HEIGHT + delta;
    }
    if (block.level === 2) {
      return HEADING2_LINE_HEIGHT + delta;
    }
    if (block.level === 3) {
      return HEADING3_LINE_HEIGHT + delta;
    }
    return HEADING4_LINE_HEIGHT + delta;
  }

  private inlineSize(block: MdBlock): number {
    if (block.kind === MdBlockKind.HEADING) {
      return this.headingSize(block.level);
    }
    return this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.BODY;
  }

  /** 引用正文尺寸：compact 走 13（MarkdownText.module.css:354-359），否则沿用正文档。 */
  private quoteTextSize(): number {
    return this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.SECONDARY;
  }

  /** 正文基色：compact 取 label-tertiary（MarkdownText.module.css:358），次要语气降一级（与 `muted` 对应） */
  private bodyColor(): Resource {
    if (this.compact) { return SemanticColor.TEXT_TERTIARY; }
    return this.muted ? SemanticColor.TEXT_SECONDARY : SemanticColor.TEXT_PRIMARY;
  }

  build() {
    // 兄弟块间距 16：对齐 WebUI 段落 margin 16px 0（MarkdownText.module.css:46）。
    // 间距改成 Blocks 里的逐块上边距，连续列表项才能单独降到 6（MarkdownText.module.css:118）。
    Column() {
      if (this.crossBlockSelection) {
        SelectionContainer(this.selectionOptions()) {
          // 同一内容栈的选中分支，块间距由 Blocks 的逐块上边距统一给出。
          Column() {
            this.Blocks()
          }.width('100%').alignItems(HorizontalAlign.Start)
        }
        .key(this.quoteSourceKey + '-selection').width('100%').copyOption(CopyOptions.LocalDevice)
        .editMenuOptions(this.crossBlockQuoteMenu(this.quoteOwner))
        .onTextSelectionChange((parts: string[]): void => {
          this.selectedMentionRows = parts;
          this.quoteSelectionActive = parts.length > 0;
        })
        .onWillCopy((selected: string): boolean => { return this.copyWithoutMentionGlyphs(selected); })
      } else {
        this.Blocks()
      }
    }
    .key(this.quoteSourceKey)
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Blocks() {
    ForEach(this.blocks, (block: MdBlock, index: number): void => {
      if (this.plainTextBlock(block)) {
        // 纯文本块：正文经 @Prop 下发，列表键不随正文变化（qP1-1 第 1 路）。
        MarkdownBlockView({
          block: block,
          topGap: this.blockGap(this.blocks, index),
          textSize: this.inlineSize(block),
          lineHeight: this.plainViewLineHeight(block, this.inlineSize(block)),
          textWeight: this.plainViewWeight(block),
          boldHeading: this.plainViewBold(block),
          textColor: this.bodyColor(),
          textFamily: this.typography?.textFamily ?? '',
          alignment: TextAlign.Start,
          streaming: this.streaming,
          localOnly: this.localOnly,
          quoteEnabled: this.quoteMenuEnabled(),
          quoteOwner: this.quoteOwner,
          onOpenLink: (href: string): void => { this.openLink(href); },
          mayQuote: (owner: string): boolean => this.mayQuote(owner),
          requestQuote: (owner: string, excerpt: string): boolean => this.onQuote?.(owner, excerpt) ?? false
        })
      } else {
        Column() {
          this.blockView(block, String(index), false)
        }.width('100%').alignItems(HorizontalAlign.Start)
          .margin({ top: this.blockGap(this.blocks, index) })
      }
    }, (block: MdBlock, index: number): string => this.blockListKey(block, index))
  }

  /**
   * 纯文本块：标题 / 段落，行内只有文字、链接与强调（无图片、公式、脚注、行内 `code`）。
   *
   * 【边界】带这些行内物件的块要读本组件按路径持有的图片/公式缓存、mention 命中几何
   * 与预览态链接覆盖层，所以继续走本组件的 `blockView`（键里带内容版本号）。
   */
  private plainTextBlock(block: MdBlock): boolean {
    if (this.previewLinkFocusScope.length > 0) { return false; }
    const cached = this.plainTextBlockCache.get(block);
    if (cached !== undefined) { return cached; }
    let plain = block.kind === MdBlockKind.HEADING || block.kind === MdBlockKind.PARAGRAPH;
    if (plain && (block.math !== undefined || block.table !== undefined || block.children !== undefined)) {
      plain = false;
    }
    if (plain) {
      for (const span of block.spans) {
        if (span.image !== undefined || span.math !== undefined || span.footnote !== undefined ||
          span.footnoteReturn === true || span.code) {
          plain = false;
          break;
        }
      }
    }
    this.plainTextBlockCache.set(block, plain);
    return plain;
  }

  /**
   * `Blocks()` 的逐块键（qP1-1）：纯文本块只含 `位置:类别:级别`（正文走 `@Prop`，不换键）；
   * 其余块由本组件绘制，内容一变就必须换键（`blockKey` 里的内容版本号）。
   */
  private blockListKey(block: MdBlock, index: number): string {
    if (!this.plainTextBlock(block)) { return this.blockKey(block, index, ''); }
    return 'view:' + String(index) + ':' + block.kind + ':' + block.level;
  }

  /** 标题按阶梯、段落按正文口径的行高（`proseRun` 里 `lineHeight > 0` 的判断在此先做掉）。 */
  private plainViewLineHeight(block: MdBlock, size: number): number {
    const heading = this.headingLineHeight(block);
    return heading > 0 ? heading : this.inlineLineHeight(size);
  }

  /** 纯文本块的常态字重：标题 600、段落 400（`FontWeight.Normal` 的数值口径）。 */
  private plainViewWeight(block: MdBlock): number {
    return block.kind === MdBlockKind.HEADING ? STRONG_WEIGHT : NORMAL_WEIGHT;
  }

  /** h1–h3 且非 compact 的标题字重是 `FontWeight.Bold`（MarkdownText.module.css:67-88）。 */
  private plainViewBold(block: MdBlock): boolean {
    return block.kind === MdBlockKind.HEADING && !this.compact && block.level <= 3;
  }

  /** 行内是否挂引用菜单：与 `quoteOptions` 的创建口径一致（非跨块选中且宿主给了 quoteSourceKey）。 */
  private quoteMenuEnabled(): boolean {
    return !this.crossBlockSelection && this.quoteSourceKey.length > 0;
  }

  private blockGap(blocks: MdBlock[], index: number): number {
    if (index <= 0) { return 0; }
    const current = blocks[index];
    const previous = blocks[index - 1];
    // 连续列表项之间 6px（MarkdownText.module.css:118）；compact 2px（:372-374）。
    if (previous.kind === MdBlockKind.LIST_ITEM && current.kind === MdBlockKind.LIST_ITEM) {
      return this.compact ? 2 : 6;
    }
    // 标题留白：h1–h3 上 32、h4+ 16（MarkdownText.module.css:16-29 / :31-39）；compact 8（:361-366 margin 8px 0 4px）。
    if (current.kind === MdBlockKind.HEADING) {
      return this.compact ? Sp.S : (current.level <= 3 ? HEADING_GAP_LARGE : Sp.L);
    }
    // 分隔线上下各 32（MarkdownText.module.css:153-159 hr margin 32px 0）；compact 8（:389-391）。
    // 前一块是分隔线时，下一块按 margin 折叠同样留 32/8。
    if (previous.kind === MdBlockKind.RULE) {
      return this.compact ? Sp.S : RULE_GAP;
    }
    if (current.kind === MdBlockKind.RULE) {
      return this.compact ? Sp.S : RULE_GAP;
    }
    // MarkdownText.module.css:53-62：h4–h6 紧接列表时上下收成 8px（margin 折叠）。
    if (!this.compact && previous.kind === MdBlockKind.HEADING && previous.level >= 4 &&
      current.kind === MdBlockKind.LIST_ITEM) {
      return Sp.S;
    }
    // compact 段落/列表/引用/代码块/表格外边距 4px（MarkdownText.module.css:368-370,423,441）。
    if (this.compact) { return COMPACT_BLOCK_GAP; }
    // 其余块仍是 16px（MarkdownText.module.css:46）。
    return Sp.L;
  }

  private blockPath(containerPath: string, index: number): string {
    return containerPath ? containerPath + '-' + index : String(index);
  }

  @Builder
  private contentBlocks(blocks: MdBlock[], containerPath: string, inQuote: boolean) {
    ForEach(blocks, (b: MdBlock, index: number) => {
      this.blockView(b, this.blockPath(containerPath, index), inQuote)
    }, (b: MdBlock, index: number): string => this.blockKey(b, index, containerPath))
  }

  /**
   * 块的 ForEach 键（qP1-1）。
   *
   * 【口径】`位置:类别:<内容版本号>`，代码块再补 `lang` / `closed`。**不含正文**：
   * 正文变化只让该块版本号 +1，于是只有真正变化的那一块重建，其余块（含长篇回复里的
   * 上百个块）节点复用 —— 每帧不再对全文做一遍字符串拼接与哈希比较。
   *
   * 【`streaming` 位保留】收尾那一刻整段从「流式」切到「定稿」：光标消失、图片/公式要
   * 继续重挂一次（原先 key 由 `block.text` 切到 `length` 恰好也触发这一次全量重建）。
   * 一次/轮，不是每帧。
   *
   * 【`previewLinkGeneration` 前缀保留】预览链接的命中矩形按 generation 记账，
   * 换 generation 时整块重挂是有意为之（与改动前一致）。
   */
  private blockKey(block: MdBlock, index: number, containerPath: string): string {
    const scopeActive = this.previewLinkFocusScope.length > 0;
    const generation = scopeActive ? this.previewLinkGeneration : 0;
    const cached = this.blockKeyMemo.get(block);
    if (cached !== undefined && cached.index === index && cached.containerPath === containerPath &&
      cached.streaming === this.streaming && cached.scopeActive === scopeActive &&
      cached.previewGeneration === generation && cached.lang === block.lang && cached.closed === block.closed &&
      cached.version === this.blockStampVersion(cached.path)) {
      return cached.key;
    }
    const path = this.blockPath(containerPath, index);
    const version = this.blockStampVersion(path);
    const mode = this.streaming ? '' : 'f:';
    const generationPrefix = scopeActive ? generation + ':' : '';
    const prefix = mode + generationPrefix + path + ':' + block.kind + ':' + version;
    const key = block.kind === MdBlockKind.CODE ?
      prefix + ':' + block.lang + (block.closed ? ':closed' : ':open') : prefix;
    this.blockKeyMemo.set(block, { path: path, index: index, containerPath: containerPath,
      streaming: this.streaming, scopeActive: scopeActive, previewGeneration: generation, version: version,
      lang: block.lang, closed: block.closed, key: key });
    return key;
  }

  private blockStampVersion(path: string): number {
    return this.blockStamps.get(path)?.version ?? 0;
  }

  private currentAssetStamp(): string {
    return this.assetSessionId + '\u0000' + this.assetDirectory;
  }

  /**
   * 重算块指纹（在 `aboutToAppear` / 文本变化 / 资源会话变化时调用）。
   *
   * 【为什么按引用先短路】流式解析里已冻结的前缀块是同一批对象，比对引用即 O(1)；
   * 只有尾部被重解析的新对象才退化成一次字符串比较，整帧成本与块数同阶、与正文长度无关。
   */
  private syncBlockStamps(): void {
    this.assetStamp = this.currentAssetStamp();
    // 流式解析的冻结前缀块一旦冻结，对象与内容都不再变化：同一解析器代际 + 同一资源会话时，
    // 已记账的冻结前缀直接复用，只重扫新冻结块与尾部，不再每个 chunk 为全部块建 path 与 Set 项。
    const frozen = this.blockPrefixCount > 0 ? Math.min(this.blockPrefixCount, this.blocks.length) : 0;
    const reusePrefix = frozen > 0 && this.stampGeneration === this.blockGeneration &&
      this.stampAssets === this.assetStamp && this.stampFrozenCount <= frozen;
    if (!reusePrefix) {
      if (this.stampPrefixPathSet.size > 0) { this.stampPrefixPathSet = new Set<string>(); }
      this.stampFrozenCount = 0;
      this.stampGeneration = this.blockGeneration;
      this.stampAssets = this.assetStamp;
    }
    for (let index = this.stampFrozenCount; index < frozen; index++) {
      this.stampBlockAt(this.blockPath('', index), this.blocks[index], this.stampPrefixPathSet);
    }
    this.stampFrozenCount = frozen;
    const live: Set<string> = new Set<string>();
    for (let index = frozen; index < this.blocks.length; index++) {
      this.stampBlockAt(this.blockPath('', index), this.blocks[index], live);
    }
    const prefixPaths = this.stampPrefixPathSet;
    const stale: string[] = [];
    this.blockStamps.forEach((_stamp: MarkdownBlockStamp, path: string): void => {
      if (!prefixPaths.has(path) && !live.has(path)) { stale.push(path); }
    });
    for (const path of stale) { this.blockStamps.delete(path); }
  }

  private stampBlockAt(path: string, block: MdBlock, live: Set<string>): void {
    live.add(path);
    this.stampBlock(path, block);
    const children = block.children;
    // 引用/列表项/脚注的子块沿用 `contentBlocks` 的同一套路径，key 与状态键因此对齐。
    if (children !== undefined) {
      for (let index = 0; index < children.length; index++) {
        this.stampBlockAt(this.blockPath(path, index), children[index], live);
      }
    }
  }

  private stampBlock(path: string, block: MdBlock): void {
    const previous = this.blockStamps.get(path);
    if (previous !== undefined && previous.block === block && previous.assets === this.assetStamp) {
      // 同一对象、同一资源会话：内容不可能变，直接跳过（流式冻结的前缀块走这条）。
      return;
    }
    const media = this.blockMediaIdentity(block);
    if (previous !== undefined && previous.text === block.text && previous.closed === block.closed &&
      previous.marker === block.marker && previous.ordered === block.ordered && previous.level === block.level &&
      previous.media === media) {
      // 新对象但内容一致（尾部被重解析）：沿用版本号，节点继续复用，避免每帧重建。
      previous.block = block;
      previous.assets = this.assetStamp;
      return;
    }
    this.blockStamps.set(path, {
      block: block,
      text: block.text,
      marker: block.marker,
      ordered: block.ordered,
      level: block.level,
      closed: block.closed,
      media: media,
      assets: this.assetStamp,
      version: previous === undefined ? 1 : previous.version + 1
    });
  }

  /**
   * 块的内嵌媒体标识：图片/脚注/行内公式 + 资源会话。
   *
   * 【为什么它进 key 而不只进版本号】资源会话切换后这些子块必须重新挂载，
   * `onVisibleAreaChange` 才会重拉图片/公式；纯行内文本块不受影响，不参与重建。
   */
  private blockMediaIdentity(block: MdBlock): string {
    const inlineKeys: string[] = [];
    this.inlineIdentity(block, inlineKeys);
    if (inlineKeys.length === 0) { return ''; }
    return JSON.stringify([this.assetStamp, ...inlineKeys]);
  }

  private inlineIdentity(block: MdBlock, keys: string[]): void {
    this.appendInlineIdentity(block.spans, keys);
    block.children?.forEach((child: MdBlock): void => { this.inlineIdentity(child, keys); });
    const table = block.table;
    if (table === undefined) { return; }
    for (const cell of table.header) { this.appendInlineIdentity(cell.spans, keys); }
    for (const row of table.rows) {
      for (const cell of row) { this.appendInlineIdentity(cell.spans, keys); }
    }
  }

  private appendInlineIdentity(spans: MdSpan[], keys: string[]): void {
    for (let index = 0; index < spans.length; index++) {
      const span = spans[index];
      const content = span.image;
      if (content !== undefined) { keys.push('image-' + index, content.destination, content.alt, span.href); }
      if (span.footnote !== undefined) { keys.push('footnote-' + index, String(span.footnote)); }
      if (span.math !== undefined) { keys.push('math-' + index, span.math); }
    }
  }

  @Builder
  blockView(b: MdBlock, index: string, inQuote: boolean, inlineMarker: boolean = false) {
    if (b.kind === MdBlockKind.HEADING) {
      this.inlineOrMedia(b, this.headingWeight(b.level), index)
    } else if (b.kind === MdBlockKind.CODE) {
      this.codeBlock(b, index)
    } else if (b.kind === MdBlockKind.LIST_ITEM) {
      this.listRow(b, index, inQuote, inlineMarker)
    } else if (b.kind === MdBlockKind.QUOTE) {
      this.quoteBlock(b, index)
    } else if (b.kind === MdBlockKind.TABLE && b.table !== undefined) {
      this.markdownTable(b.table, index, this.tableColumnWidths(b.table, index, inQuote), inQuote,
        this.previewLinkGeneration)
    } else if (b.kind === MdBlockKind.MATH) {
      this.displayMath(b, index, this.typography?.textSize ?? Fs.BODY)
    } else if (b.kind === MdBlockKind.FOOTNOTES && b.children !== undefined) {
      this.footnoteSection(b.children, index)
    } else if (b.kind === MdBlockKind.RULE) {
      // MarkdownText.module.css:153-159：hr 0.5px、border-l2。
      Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2')).width('100%')
    } else {
      this.inlineOrMedia(b, FontWeight.Normal, index)
    }
  }

  @Builder
  private footnoteSection(notes: MdBlock[], index: string) {
    // 脚注项之间 6px：ol{margin:16px 0} + li{margin-top:6px}（MarkdownText.module.css:113,118）。
    Column({ space: 6 }) {
      ForEach(notes, (note: MdBlock, row: number): void => {
        this.footnoteItem(note, this.blockPath(index, row), this.typography?.textSize ?? Fs.BODY)
      }, (note: MdBlock, row: number): string => this.blockKey(note, row, index))
    }.key('desktopMarkdownFootnotes-' + index).width('100%').alignItems(HorizontalAlign.Start)
      // accessibilityDescription 只收 string（不收 Resource）：走资源管理器取一次文案。
      .accessibilityDescription(this.getUIContext().getHostContext()?.resourceManager.getStringSync(
        $r('app.string.desktop_markdown_footnote_section').id) ?? '')
  }

  @Builder
  private footnoteItem(note: MdBlock, index: string, size: number) {
    // marker 槽 18、正文随即从 18 起（MarkdownText.module.css:113-115 ul,ol{padding-left:18px}）。
    Row({ space: 0 }) {
      Text(note.marker).fontSize(size).fontColor(SemanticColor.TEXT_SECONDARY)
        .lineHeight(this.typography === undefined ? size * Lh.BODY : size + 10)
        .fontFamily(this.typography?.textFamily ?? '').textAlign(TextAlign.End)
        .width(LIST_MARKER_SLOT).copyOption(CopyOptions.None)
      Column({ space: Sp.S }) {
        this.contentBlocks(note.children ?? [], index, false)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.key('desktopMarkdownFootnoteItem-' + index).width('100%').alignItems(VerticalAlign.Top)
  }

  /**
   * 一行行内文本（`Text > Span`）。
   *
   * 【`Span` 上只放"文字属性"】字号/字重/斜体/删除线/颜色都在 `Span` 上；
   * 段落级的行高与宽度在 `Text` 上。这样换行由文字流自己决定，不需要任何布局技巧。
   */
  @Builder
  inlineText(b: MdBlock, weight: MarkdownTextWeight, index: string) {
    this.proseRun(b.spans, weight, this.inlineSize(b), index, TextAlign.Start, this.headingLineHeight(b))
  }

  private hasMarkdownImages(spans: MdSpan[]): boolean {
    return spans.some((span: MdSpan): boolean => span.image !== undefined);
  }

  private hasMath(spans: MdSpan[]): boolean {
    return spans.some((span: MdSpan): boolean => span.math !== undefined);
  }

  private hasProjectedSpans(spans: MdSpan[]): boolean {
    return this.replyFileMentions !== undefined ||
      spans.some((span: MdSpan): boolean => span.math !== undefined || span.footnoteReturn === true);
  }

  private inlinePlainRenderText(span: MdSpan): string {
    const value = this.inlineImageAsset(span)?.oversized && !this.inlineImageAttached(span) ?
      this.inlineOversizedImageText(span) : (span.image?.alt ?? span.text);
    return span.footnoteReturn === true ? value.slice(0, -1) + ' ' : value;
  }

  private formulaKey(source: string, display: boolean): string {
    return (display ? 'display:' : 'inline:') + source;
  }

  private mathAsset(source: string, display: boolean): MarkdownRenderedFormula | undefined {
    return this.formulas?.get(this.formulaKey(source, display));
  }

  private readFormulaForeground(): string {
    const context = this.getUIContext().getHostContext();
    const mode = this.formulaAppearance;
    try {
      const resource = this.bodyColor();
      const manager = context?.resourceManager;
      if (manager !== undefined) {
        if (mode === 'light' || mode === 'dark') {
          const config = manager.getOverrideConfiguration();
          config.colorMode = mode === 'dark' ? resourceManager.ColorMode.DARK : resourceManager.ColorMode.LIGHT;
          const color = manager.getOverrideResourceManager(config).getColorSync(resource.id);
          return '#' + ('000000' + (color >>> 0).toString(16)).slice(-6);
        }
        const color = manager.getColorSync(resource.id);
        return '#' + ('000000' + (color >>> 0).toString(16)).slice(-6);
      }
    } catch (_) {}
    if (mode === 'dark') { return '#f3f3f3'; }
    if (mode !== 'light') {
      try {
        if (context?.resourceManager.getConfigurationSync().colorMode === resourceManager.ColorMode.DARK) {
          return '#f3f3f3';
        }
      } catch (_) {}
    }
    return '#202124';
  }

  private onFormulaAppearanceChanged(): void {
    if (this.mounted && (this.codeRequests.size > 0 || this.codeHighlights !== undefined)) {
      this.darkCode = this.readDarkCode();
    }
    if (!this.mounted || this.formulaLoads.size === 0) {
      this.formulaForeground = undefined;
      return;
    }
    const color = this.readFormulaForeground();
    if (color === this.formulaForeground) { return; }
    this.formulaForeground = color;
    // Keep the current bitmap until the replacement is ready. Range selection and geometry stay mounted.
    const requests = Array.from(this.formulaLoads.values());
    for (const request of requests) { this.loadMath(request.source, request.display, request.size); }
  }

  private releaseFormulas(): void {
    this.formulaLoads.clear();
    this.formulaForeground = undefined;
    const formulas = this.formulas;
    if (formulas === undefined) { return; }
    formulas.forEach((formula: MarkdownRenderedFormula): void => {
      formula.picture.release().catch((): void => {});
    });
    this.formulas = undefined;
  }

  private loadMathSpans(spans: MdSpan[], size: number): void {
    for (const span of spans) {
      if (span.math !== undefined) { this.loadMath(span.math, false, size); }
    }
  }

  private async loadMath(source: string, display: boolean, size: number): Promise<void> {
    if (!this.mounted) { return; }
    const key = this.formulaKey(source, display);
    const inlineSource = display ? undefined : source;
    const color = this.formulaForeground ?? this.readFormulaForeground();
    this.formulaForeground = color;
    if (this.formulaLoads.get(key)?.color === color) { return; }
    const version = ++this.formulaVersion;
    this.formulaLoads.set(key, { source: source, display: display, size: size, color: color, version: version });
    if (this.formulas?.get(key)?.color === color) { return; }
    const fontPixels = Math.max(64, this.getUIContext().vp2px(size * 2));
    try {
      const render = await loadDesktopMarkdownMath();
      if (this.formulaLoads.get(key)?.version !== version) { return; }
      const drawing = render(source, display, color);
      const picture = drawing === undefined ? undefined : await decodeDesktopMarkdownMath(drawing, fontPixels);
      if (!this.mounted || this.formulaLoads.get(key)?.version !== version) {
        picture?.release().catch((): void => {});
        return;
      }
      if (picture === undefined || drawing === undefined) {
        this.discardOldFormula(key, version, inlineSource);
        return;
      }
      const previous = this.formulas?.get(key);
      const rows = new Map<string, MarkdownRenderedFormula>(this.formulas);
      rows.set(key, { picture: picture, width: drawing.width, height: drawing.height, baseline: drawing.baseline,
        color: color });
      this.formulas = rows;
      if (inlineSource !== undefined) { this.refreshPreviewMathLinkLayout(inlineSource); }
      if (previous !== undefined) { previous.picture.release().catch((): void => {}); }
    } catch (_) {
      this.discardOldFormula(key, version, inlineSource);
    }
  }

  private discardOldFormula(key: string, version: number, inlineSource?: string): void {
    const previous = this.formulas?.get(key);
    if (this.mounted && previous !== undefined && this.formulaLoads.get(key)?.version === version) {
      const rows = new Map<string, MarkdownRenderedFormula>(this.formulas);
      rows.delete(key);
      this.formulas = rows;
      if (inlineSource !== undefined) { this.refreshPreviewMathLinkLayout(inlineSource); }
      previous.picture.release().catch((): void => {});
    }
  }

  private mathSize(source: string, display: boolean, size: number): SizeOptions {
    const formula = this.mathAsset(source, display);
    return { width: Math.max(1, (formula?.width ?? 1) * size), height: Math.max(1, (formula?.height ?? 1) * size) };
  }

  private mathBaseline(source: string, size: number): LengthMetrics {
    const formula = this.mathAsset(source, false);
    return LengthMetrics.vp(((formula?.baseline ?? 0) - (formula?.height ?? 0)) * size);
  }

  @Builder
  private displayMath(block: MdBlock, index: string, size: number) {
    if (this.mathAsset(block.math ?? '', true) !== undefined) {
      Scroll() {
        Text(undefined, this.blockTextOptions(index)) {
          ImageSpan(this.mathAsset(block.math ?? '', true)?.picture ?? '')
            .size(this.mathSize(block.math ?? '', true, size)).objectFit(ImageFit.Contain)
        }.constraintSize({ minWidth: '100%' }).textAlign(TextAlign.Center)
          .key('desktopMarkdownDisplayMath-' + index).copyOption(CopyOptions.LocalDevice)
          .editMenuOptions(this.displayMathMenu(block, index))
          .onTextSelectionChange((start: number, end: number): void => {
            this.rememberDisplaySelection(block, index, start, end);
          })
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
      .fadingEdge(true)
    } else {
      Text(block.text, this.blockTextOptions(index))
        .key('desktopMarkdownMathSource-' + index).fontSize(size).width('100%')
        .fontFamily(this.typography?.codeFamily ?? this.codeFamily).copyOption(CopyOptions.LocalDevice)
        .editMenuOptions(this.textQuoteMenu((): string => block.text, this.quoteOwner, index))
        .onVisibleAreaChange([0.01], (visible: boolean): void => {
          if (visible) { this.loadMath(block.math ?? '', true, size); }
        })
    }
  }

  private displayMathMenu(block: MdBlock, index: string): EditMenuOptions {
    const source = '$$' + (block.math ?? '').trim() + '$$';
    const base = this.textQuoteMenu((): string => source, this.quoteOwner, index, (): string => source);
    return {
      onCreateMenu: base.onCreateMenu,
      onMenuItemClick: (item: TextMenuItem, range: TextRange): boolean => {
        if (item.id.equals(TextMenuItemId.COPY)) { copyText(source); return true; }
        return base.onMenuItemClick(item, range);
      }
    };
  }

  private rememberDisplaySelection(block: MdBlock, index: string, start: number, end: number): void {
    if (!this.crossBlockSelection) { return; }
    if (start >= 0 && end >= 0 && Math.min(start, end) === 0 && Math.max(start, end) === 1) {
      const source = '$$' + (block.math ?? '').trim() + '$$';
      this.mentionSelections.set(index, { raw: ' ', plain: source, quote: source, decoration: true, image: false });
    } else {
      this.mentionSelections.delete(index);
    }
  }

  private cancelDetailImageLoad(target: string): void {
    const cancellation = this.detailImageCancellations.get(target);
    if (cancellation !== undefined) {
      this.detailImageCancellations.delete(target);
      cancellation.cancel();
    }
  }

  private cancelAllDetailImageLoads(): void {
    this.detailImageGeneration++;
    const pending = Array.from(this.detailImageCancellations.values());
    this.detailImageCancellations.clear();
    pending.forEach((cancellation: RpcCancellation): void => { cancellation.cancel(); });
  }

  private resetInlineImages(): void {
    this.cancelAllDetailImageLoads();
    this.inlineImageMenu.clear();
    this.inlineImageMenuRow = '';
    this.clearInlineImageGeometry();
    this.visibleInlineImageRows.clear();
    this.inlineThumbnailJobs.clear();
    if (this.inlineImageDialog !== undefined) { this.inlineImageDialog.close(this.getUIContext().getPromptAction()); }
    this.inlineImages?.forEach((asset: MarkdownInlineImage): void => {
      asset.picture?.release().catch((): void => {});
      asset.preparedDrag?.clear();
    });
    this.inlineImages = undefined;
    // 资源会话/目录变了：内嵌图片块的 key 指纹跟着变，节点重建后 onVisibleAreaChange
    // 才会重新拉图（与原先「资源标识进 key」的时机一致）。
    if (this.mounted) { this.syncBlockStamps(); }
  }

  private clearInlineImageGeometry(): void {
    this.inlineGeometryGeneration++;
    if (this.inlineGeometryTimers.size > 0) {
      this.inlineGeometryTimers.forEach((timer: number): void => { clearTimeout(timer); });
      this.inlineGeometryTimers.clear();
    }
    if (this.inlineGeometrySpans.size > 0) { this.inlineGeometrySpans.clear(); }
    if (this.inlineDragAreas !== undefined) { this.inlineDragAreas = undefined; }
  }

  private collectImageDestinations(blocks: MdBlock[], destinations: Set<string>): void {
    for (const block of blocks) {
      this.recordImageDestinations(block.spans, destinations);
      if (block.children !== undefined) { this.collectImageDestinations(block.children, destinations); }
      if (block.table !== undefined) {
        for (const cell of block.table.header) { this.recordImageDestinations(cell.spans, destinations); }
        for (const row of block.table.rows) {
          for (const cell of row) { this.recordImageDestinations(cell.spans, destinations); }
        }
      }
    }
  }

  private recordImageDestinations(spans: MdSpan[], destinations: Set<string>): void {
    for (const span of spans) {
      if (span.image !== undefined) { destinations.add(span.image.destination); }
    }
  }

  private pruneInlineImages(): void {
    if (this.inlineImages === undefined) { return; }
    const destinations = new Set<string>();
    this.collectImageDestinations(this.blocks, destinations);
    const retained = new Map<string, MarkdownInlineImage>();
    this.inlineImages.forEach((asset: MarkdownInlineImage, target: string): void => {
      if (destinations.has(target)) { retained.set(target, asset); }
      else {
        this.cancelDetailImageLoad(target);
        asset.picture?.release().catch((): void => {});
        asset.preparedDrag?.clear();
      }
    });
    if (retained.size !== this.inlineImages.size) {
      this.inlineImageDialog?.close(this.getUIContext().getPromptAction());
      this.inlineImages = retained;
    }
  }

  private setInlineImage(target: string, asset: MarkdownInlineImage): void {
    const assets = new Map<string, MarkdownInlineImage>(this.inlineImages);
    assets.set(target, asset);
    this.inlineImages = assets;
    // An inline image can move following links even when the paragraph's bounds stay the same.
    this.previewLinkRows?.forEach((spans: MdSpan[], key: string): void => {
      if (spans.some((span: MdSpan): boolean => span.image?.destination === target)) {
        this.schedulePreviewLinkLayout(spans, key, this.previewLinkGeneration);
      }
    });
  }

  private loadInlineImages(spans: MdSpan[], key: string): void {
    if (!this.mounted) { return; }
    const generation = this.inlineGeometryGeneration;
    for (const span of spans) {
      if (span.image !== undefined) {
        const destination = span.image.destination;
        this.loadInlineImage(destination).then((): void => {
          if (generation === this.inlineGeometryGeneration) {
            this.scheduleInlineImageGeometry(spans, key);
            this.loadInlineLargeThumbnail(destination);
          }
        });
      }
    }
  }

  private async loadInlineImage(target: string): Promise<void> {
    if (this.inlineImages?.has(target)) { return; }
    const version = ++this.inlineImageVersion;
    const path = desktopMarkdownImageSource(target, this.assetDirectory);
    this.setInlineImage(target, { version: version, uri: path?.remote, width: 0, height: 0 });
    if (path === undefined || path.remote) { return; }
    // A relative image in a plugin detail document must come from that exact document,
    // not from the workspace session path used for conversation attachments.
    const loader = this.detailImageLoader;
    if (loader !== undefined) {
      await this.loadDetailInlineImage(target, version, loader);
      return;
    }
    const host = this.assetHost;
    if (host === undefined || !this.assetSessionId) { return; }
    const owner = this.assetSessionId;
    const directory = this.assetDirectory;
    const current = (): boolean => this.mounted && this.assetHost === host && this.assetSessionId === owner &&
      this.assetDirectory === directory && this.inlineImages?.get(target)?.version === version;
    let picture: image.PixelMap | undefined;
    try {
      const result = await readMarkdownImage(host, owner, path.path, current);
      if (result.oversized && current()) {
        this.setInlineImage(target, { version: version, oversized: true, workspaceStaging: true, width: 0, height: 0,
          preparedDrag: new DesktopPreparedAttachmentDrag() });
        return;
      }
      picture = result.picture;
      if (picture === undefined) { return; }
      const info = await picture.getImageInfo();
      if (current()) {
        this.setInlineImage(target, { version: version, picture: picture, width: info.size.width, height: info.size.height,
          workspaceStaging: result.workspaceStaging });
        return;
      }
    } catch (_) {}
    picture?.release().catch((): void => {});
  }

  private async decodeDetailImage(bytes: ArrayBuffer, contentType: string): Promise<image.PixelMap | undefined> {
    const source = image.createImageSource(bytes);
    try {
      const info = await source.getImageInfo();
      const width = info.size.width;
      const height = info.size.height;
      if (width <= 0 || height <= 0) { return undefined; }
      // SVG is rasterized from its CSS intrinsic size; scale that by the device pixel ratio so the
      // bitmap reaches real physical pixels (WebUI shows ~1216 px, the bare decode stayed at ~640).
      const ceiling = contentType === 'image/svg+xml' ? Math.max(1, this.getUIContext().vp2px(1)) : 1;
      const ratio = Math.min(ceiling, DETAIL_PREVIEW_EDGE / Math.max(width, height));
      return await source.createPixelMap({ desiredSize: {
        width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio))
      } });
    } finally {
      await source.release().catch((): void => {});
    }
  }

  private async loadDetailInlineImage(target: string, version: number,
    loader: DesktopPluginDetailImageLoader): Promise<void> {
    const documentId = this.detailDocumentId;
    const generation = this.detailImageGeneration;
    const cancellation = new RpcCancellation();
    this.cancelDetailImageLoad(target);
    this.detailImageCancellations.set(target, cancellation);
    const current = (): boolean => this.mounted && this.detailImageLoader === loader &&
      this.detailDocumentId === documentId && this.detailImageGeneration === generation &&
      this.inlineImages?.get(target)?.version === version;
    let picture: image.PixelMap | undefined;
    try {
      const file = await loader(target, cancellation);
      if (!current() || file === undefined) { return; }
      picture = await this.decodeDetailImage(file.bytes, file.contentType);
      if (picture === undefined) { return; }
      const info = await picture.getImageInfo();
      if (!current()) { return; }
      this.setInlineImage(target, { version: version, picture: picture, width: info.size.width, height: info.size.height });
      picture = undefined;
    } catch (_) {
      // Keep the alt fallback: no image is attached for this destination.
    } finally {
      if (this.detailImageCancellations.get(target) === cancellation) {
        this.detailImageCancellations.delete(target);
      }
      if (!this.mounted) { cancellation.cancel(); }
      picture?.release().catch((): void => {});
    }
  }

  private inlineThumbnailVisible(target: string): boolean {
    for (const spans of this.visibleInlineImageRows.values()) {
      if (spans.some((span: MdSpan): boolean => span.image?.destination === target)) { return true; }
    }
    return false;
  }

  private async loadInlineLargeThumbnail(target: string): Promise<void> {
    const asset = this.inlineImages?.get(target);
    if (asset === undefined || !asset.oversized || asset.picture !== undefined || asset.thumbnailAttempted ||
      this.inlineThumbnailJobs.has(asset.version) || !this.inlineThumbnailVisible(target)) { return; }
    const context = this.getUIContext().getHostContext();
    const transfer = this.inlineAssetTransfer(target);
    if (context === undefined || transfer === undefined) { return; }
    this.inlineThumbnailJobs.add(asset.version);
    const result = await readLargeMarkdownThumbnail(context, transfer, (): boolean => this.inlineThumbnailVisible(target));
    let picture = result.picture;
    let width = 0;
    let height = 0;
    if (picture !== undefined && transfer.current()) {
      try {
        const info = await picture.getImageInfo();
        width = info.size.width;
        height = info.size.height;
      } catch (_) {
        picture.release().catch((): void => {});
        picture = undefined;
      }
    }
    this.inlineThumbnailJobs.delete(asset.version);
    if (!transfer.current()) {
      picture?.release().catch((): void => {});
      return;
    }
    asset.thumbnailAttempted = result.attempted;
    if (picture !== undefined && width > 0 && height > 0) {
      this.setInlineImage(target, { version: asset.version, picture: picture, width: width, height: height,
        oversized: true, workspaceStaging: true, preparedDrag: asset.preparedDrag, thumbnailAttempted: true });
      this.visibleInlineImageRows.forEach((spans: MdSpan[], key: string): void => {
        if (spans.some((span: MdSpan): boolean => span.image?.destination === target)) {
          this.scheduleInlineImageGeometry(spans, key);
        }
      });
    } else {
      picture?.release().catch((): void => {});
      if (!result.attempted && this.inlineThumbnailVisible(target)) { this.loadInlineLargeThumbnail(target); }
    }
  }

  private inlineRemoteSize(target: string, version: number, width: number, height: number): void {
    const active = this.inlineImages?.get(target);
    if (!this.mounted || active === undefined || active.version !== version || !active.uri ||
      (width > 0 && active.width === width && active.height === height)) { return; }
    if (width > 0 && height > 0) {
      this.setInlineImage(target, { version: version, uri: active.uri, width: width, height: height,
        preparedDrag: active.preparedDrag ?? new DesktopPreparedAttachmentDrag() });
    } else {
      active.preparedDrag?.clear();
      this.setInlineImage(target, { version: version, width: 0, height: 0 });
    }
  }

  private measureInlineWidth(index: string, width: number): void {
    const rounded = Math.floor(width);
    if (rounded > 0 && rounded !== this.inlineWidths?.get(index)) {
      const widths = new Map<string, number>(this.inlineWidths);
      widths.set(index, rounded);
      this.inlineWidths = widths;
    }
  }

  private decodedPreviewImageLinkHref(span: MdSpan): string {
    const href = markdownPreviewLinkedImageHref(span);
    if (!href) { return ''; }
    const asset = this.inlineImageAsset(span);
    return asset !== undefined && asset.picture !== undefined && asset.oversized !== true &&
      asset.width > 0 && asset.height > 0 ? href : '';
  }

  private inlineImageAsset(span: MdSpan): MarkdownInlineImage | undefined {
    return this.inlineImages?.get(span.image?.destination ?? '');
  }

  private inlineImageSource(span: MdSpan): string | image.PixelMap | undefined {
    const asset = this.inlineImageAsset(span);
    return asset?.picture ?? asset?.uri;
  }

  private inlineOversizedImageText(span: MdSpan): string {
    const resource = span.href ? $r('app.string.desktop_markdown_image_too_large') :
      $r('app.string.desktop_markdown_image_oversized_inline');
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? span.image?.alt ?? '';
  }

  private inlineImageActionAvailable(asset?: MarkdownInlineImage): boolean {
    return asset !== undefined && (asset.oversized === true || (asset.width > 0 && (!!asset.picture || !!asset.uri)));
  }

  private inlineImageSize(span: MdSpan, index: string, fontSize: number): SizeOptions {
    const asset = this.inlineImageAsset(span);
    if (asset === undefined || asset.width <= 0 || asset.height <= 0) { return { width: fontSize, height: fontSize }; }
    const width = this.getUIContext().px2vp(asset.width);
    const height = this.getUIContext().px2vp(asset.height);
    const available = this.inlineWidths?.get(index) ?? width;
    // 高度上限 360（MarkdownText.module.css:492 .imageButton .image max-height:360px）。
    const scale = Math.min(1, available / width, IMAGE_MAX_HEIGHT / height);
    return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) };
  }

  private async openInlineImage(span: MdSpan, key: string): Promise<void> {
    const asset = this.inlineImageAsset(span);
    if (!this.inlineImageActionAvailable(asset)) { return; }
    if (span.href) { this.openLink(span.href); return; }
    const transfer = this.inlineImageTransfer(span);
    const source = asset?.picture ?? asset?.uri;
    if (!source) {
      if (asset?.oversized) { await downloadDesktopMarkdownOriginal(this.getUIContext(), transfer); }
      return;
    }
    if (this.inlineImageDialog === undefined) { this.inlineImageDialog = new DesktopMarkdownImageDialog(); }
    await this.inlineImageDialog.open(this.getUIContext().getPromptAction(), (): void => {
      this.inlinePreview(source, span.image?.alt ?? '', key, transfer);
    });
  }

  private inlineImageLoadCallback(span: MdSpan, spans: MdSpan[], key: string): ImageCompleteCallback {
    const target = span.image?.destination ?? '';
    const version = this.inlineImageAsset(span)?.version ?? 0;
    const generation = this.inlineGeometryGeneration;
    return (info: ImageLoadResult): void => {
      this.inlineRemoteSize(target, version, info.width, info.height);
      if (generation === this.inlineGeometryGeneration) { this.scheduleInlineImageGeometry(spans, key); }
    };
  }

  private inlineImageErrorCallback(span: MdSpan, spans: MdSpan[], key: string): ImageErrorCallback {
    const target = span.image?.destination ?? '';
    const version = this.inlineImageAsset(span)?.version ?? 0;
    const generation = this.inlineGeometryGeneration;
    return (): void => {
      this.inlineRemoteSize(target, version, 0, 0);
      if (generation === this.inlineGeometryGeneration) { this.scheduleInlineImageGeometry(spans, key); }
    };
  }

  @Builder
  private inlinePreview(source: string | image.PixelMap, alt: string, key: string, transfer?: DesktopImageTransferSource) {
    DesktopMarkdownImagePreviewContent({ source: source, alt: alt, nodeKey: key, transfer: transfer,
      onClose: (): void => { this.inlineImageDialog?.close(this.getUIContext().getPromptAction()); } })
  }

  private inlineImageTransfer(span: MdSpan): DesktopImageTransferSource | undefined {
    const transfer = this.inlineAssetTransfer(span.image?.destination ?? '');
    if (transfer !== undefined && span.href && this.inlineImageAsset(span)?.uri) {
      transfer.prepareDrag = undefined;
    }
    return transfer;
  }

  private inlineAssetTransfer(target: string): DesktopImageTransferSource | undefined {
    const asset = this.inlineImages?.get(target);
    if (!this.mounted || asset === undefined || !this.inlineImageActionAvailable(asset)) { return undefined; }
    const session = this.assetSessionId;
    const directory = this.assetDirectory;
    const host = this.assetHost;
    const transfer = desktopMarkdownImageTransfer(target, directory, host, session, (): boolean =>
      this.mounted && this.assetHost === host && this.assetSessionId === session && this.assetDirectory === directory &&
      this.inlineImages?.get(target)?.version === asset.version);
    if (transfer !== undefined) {
      if (asset.oversized || asset.uri) {
        transfer.copyFromStagedFile = true;
        const prepared = asset.preparedDrag;
        if (prepared !== undefined) {
          transfer.prepareDrag = (ui: UIContext): Promise<void> => prepareDesktopMarkdownOriginalDrag(ui, prepared, transfer);
        }
      }
      if (!asset.workspaceStaging && !asset.uri) { transfer.writeOriginal = undefined; }
    }
    return transfer;
  }

  private inlineLayoutLength(span: MdSpan): number {
    if (span.image !== undefined) { return this.inlineImageAttached(span) ? 1 : this.inlinePlainRenderText(span).length; }
    if (this.inlineMathAttached(span)) { return 1; }
    return this.inlinePlainRenderText(span).length + (this.inlinePreviewPath(span, this.inlineLink(span)) ? 1 : 0);
  }

  private inlineImageAt(spans: MdSpan[], key: string, x: number, y: number): MdSpan | undefined {
    const controller = this.quoteTextOptions.get(key)?.controller;
    if (!this.mounted || controller === undefined || !this.hasMarkdownImages(spans)) { return undefined; }
    try {
      const ui = this.getUIContext();
      const px = ui.vp2px(x);
      const py = ui.vp2px(y);
      const layout = controller.getLayoutManager();
      let start = 0;
      for (const span of spans) {
        const end = start + this.inlineLayoutLength(span);
        if (span.image !== undefined && this.inlineImageActionAvailable(this.inlineImageAsset(span)) &&
          layout.getRectsForRange({ start: start, end: end }, text.RectWidthStyle.TIGHT, text.RectHeightStyle.TIGHT)
            .some((box: TextBox): boolean => px >= box.rect.left && px < box.rect.right &&
              py >= box.rect.top && py < box.rect.bottom)) { return span; }
        start = end;
      }
    } catch (_) {}
    return undefined;
  }

  private scheduleInlineImageGeometry(spans: MdSpan[], key: string): void {
    if (!this.mounted ||
      !spans.some((span: MdSpan): boolean => span.image !== undefined &&
        (!span.href || this.inlineImageAsset(span)?.oversized === true))) { return; }
    // 同一行已有待触发的几何刷新：只更新到最新 spans（流式每 chunk 重建行数据时不再反复取消/重排定时器）。
    if (this.inlineGeometryTimers.has(key)) {
      this.inlineGeometrySpans.set(key, spans);
      return;
    }
    this.inlineGeometrySpans.set(key, spans);
    // Placeholder bounds are available after the Text layout driven by ImageSpan has settled.
    const timer = setTimeout((): void => {
      this.inlineGeometryTimers.delete(key);
      const latest = this.inlineGeometrySpans.get(key);
      this.inlineGeometrySpans.delete(key);
      if (this.mounted && latest !== undefined) { this.refreshInlineImageGeometry(latest, key); }
    }, 20);
    this.inlineGeometryTimers.set(key, timer);
  }

  private refreshInlineImageGeometry(spans: MdSpan[], key: string): void {
    const controller = this.quoteTextOptions.get(key)?.controller;
    if (controller === undefined) { return; }
    const areas: MarkdownInlineImageArea[] = [];
    try {
      const ui = this.getUIContext();
      const layout = controller.getLayoutManager();
      let start = 0;
      for (let index = 0; index < spans.length; index++) {
        const span = spans[index];
        const end = start + this.inlineLayoutLength(span);
        const asset = this.inlineImageAsset(span);
        if (asset !== undefined && (!span.href || asset.oversized) && this.inlineImageActionAvailable(asset)) {
          const boxes = layout.getRectsForRange({ start: start, end: end }, text.RectWidthStyle.TIGHT,
            text.RectHeightStyle.TIGHT);
          const fragments = asset.oversized && asset.picture === undefined ? boxes.length : Math.min(1, boxes.length);
          for (let fragment = 0; fragment < fragments; fragment++) {
            const box = boxes[fragment].rect;
            if (box.right > box.left && box.bottom > box.top) {
              areas.push({ span: span, index: index, version: asset.version, fragment: fragment,
                x: ui.px2vp(box.left), y: ui.px2vp(box.top),
                width: ui.px2vp(box.right - box.left), height: ui.px2vp(box.bottom - box.top) });
            }
          }
        }
        start = end;
      }
    } catch (_) { return; }
    const previous = this.inlineDragAreas?.get(key) ?? [];
    if (previous.length === areas.length && areas.every((area: MarkdownInlineImageArea, index: number): boolean =>
      this.inlineAreaKey(previous[index]) === this.inlineAreaKey(area))) { return; }
    const next = new Map<string, MarkdownInlineImageArea[]>(this.inlineDragAreas);
    if (areas.length === 0) { next.delete(key); }
    else { next.set(key, areas); }
    this.inlineDragAreas = next;
  }

  private inlineAreaKey(area: MarkdownInlineImageArea): string {
    return `${area.index}:${area.version}:${area.fragment}:${area.x}:${area.y}:${area.width}:${area.height}`;
  }

  private inlineMediaMouse(event: MouseEvent, spans: MdSpan[], key: string): void {
    if (event.button === MouseButton.Right) {
      const hit = this.inlineImageAt(spans, key, event.x, event.y);
      const transfer = hit === undefined ? undefined : this.inlineImageTransfer(hit);
      if (transfer !== undefined) {
        if (event.action === MouseAction.Release) {
          this.cancelMentionMenu();
          this.inlineImageMenuRow = key;
        }
        this.inlineImageMenu.mouse(event, transfer, Number(event.target.area.height));
        return;
      }
      this.inlineImageMenu.clear();
      this.fileMentionMouse(event, spans, key);
    }
  }

  private inlineMediaTouch(event: GestureEvent, spans: MdSpan[], key: string): void {
    const point = event.fingerList[0];
    const hit = point === undefined ? undefined : this.inlineImageAt(spans, key, point.localX, point.localY);
    const transfer = hit === undefined ? undefined : this.inlineImageTransfer(hit);
    if (transfer !== undefined) {
      this.cancelMentionMenu();
      this.inlineImageMenuRow = key;
      this.inlineImageMenu.touch(event, transfer, Number(event.target.area.height));
    } else { this.fileMentionTouch(event, spans, key); }
  }

  private inlineImageMenuVisible(key: string): boolean {
    return this.inlineImageMenuRow === key && this.inlineImageMenu.anchor !== undefined;
  }

  @Builder
  private InlineMediaContextMenu(key: string) {
    if (this.inlineImageMenuVisible(key)) {
      DesktopAttachmentContextMenu(this.inlineImageMenu)
    } else { this.MentionMenu() }
  }

  @Builder
  private inlineOrMedia(block: MdBlock, weight: MarkdownTextWeight, index: string) {
    if (this.hasMarkdownImages(block.spans) || this.hasMath(block.spans)) {
      this.markdownMedia(block.spans, weight, this.inlineSize(block), index, TextAlign.Start)
    } else {
      this.inlineText(block, weight, index)
    }
  }

  @Builder
  private markdownMedia(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string, alignment: TextAlign,
    tableCell: boolean = false) {
    if (spans.length === 1 && spans[0].image !== undefined && this.detailImageLoader === undefined) {
      DesktopMarkdownImage({ image: spans[0].image, href: spans[0].href, nodeKey: 'desktopMarkdownImage-' + index + '-0',
        host: this.assetHost, sessionId: this.assetSessionId, directory: this.assetDirectory,
        onLink: (href: string): void => { this.openLink(href); } })
    } else if (this.canFocusPreviewMixedLinks(spans, tableCell)) {
      this.markdownImageRowWithPreviewLinks(spans, weight, size, index, alignment, this.previewLinkGeneration)
    } else if (this.hasMarkdownImages(spans)) {
      Stack({ alignContent: Alignment.TopStart }) {
        this.markdownImageRow(spans, weight, size, index, alignment, tableCell)
      }.width('100%')
    } else if (this.canFocusPreviewMathLinks(spans, tableCell)) {
      this.markdownMathRowWithPreviewLinks(spans, weight, size, index, alignment, this.previewLinkGeneration)
    } else {
      this.markdownMediaText(spans, weight, size, index, alignment, tableCell)
    }
  }

  @Builder
  private markdownImageRowWithPreviewLinks(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string,
    alignment: TextAlign, generation: number) {
    Stack({ alignContent: Alignment.TopStart }) {
      this.markdownImageRow(spans, weight, size, index, alignment, false)
      this.PreviewLinkTargets(index, generation)
    }.width('100%')
      .onAppear((): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onAreaChange((_old: Area, _next: Area): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onDisAppear((): void => { this.removePreviewLinkRow(spans, index, generation); })
  }

  @Builder
  private markdownMathRowWithPreviewLinks(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string,
    alignment: TextAlign, generation: number) {
    Stack({ alignContent: Alignment.TopStart }) {
      this.markdownMediaText(spans, weight, size, index, alignment, false, true)
      this.PreviewLinkTargets(index, generation)
    }.width('100%')
      .onAppear((): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onAreaChange((_old: Area, _next: Area): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onDisAppear((): void => { this.removePreviewLinkRow(spans, index, generation); })
  }

  @Builder
  private markdownImageRow(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string, alignment: TextAlign,
    tableCell: boolean) {
    this.markdownMediaText(spans, weight, size, index, alignment, tableCell)
    ForEach(this.inlineDragAreas?.get(index) ?? [], (area: MarkdownInlineImageArea): void => {
      if (this.inlineImageAsset(area.span)?.version === area.version &&
        this.inlineImageActionAvailable(this.inlineImageAsset(area.span))) {
        DesktopMarkdownInlineImageTarget({
          nodeKey: (this.inlineImageAsset(area.span)?.oversized ? 'desktopMarkdownInlineImageOversizedAction-' :
            'desktopMarkdownInlineImageDrag-') + index + '-' + area.index + (area.fragment ? '-' + area.fragment : ''),
          label: this.inlineImageAsset(area.span)?.oversized && !this.inlineImageSource(area.span) ?
            this.inlineOversizedImageText(area.span) :
            (area.span.image?.alt ?? ''),
          oversized: this.inlineImageAsset(area.span)?.oversized === true, picture: this.inlineImageSource(area.span) ?? '',
          boxWidth: area.width, boxHeight: area.height, transfer: this.inlineImageTransfer(area.span),
          preparedDrag: this.inlineImageAsset(area.span)?.preparedDrag,
          onOpen: (): Promise<void> => this.openInlineImage(area.span, 'desktopMarkdownImage-' + index + '-' + area.index) })
          .position({ x: area.x, y: area.y })
      }
    }, (area: MarkdownInlineImageArea): string => this.inlineAreaKey(area))
  }

  @Builder
  private markdownMediaText(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string, alignment: TextAlign,
    tableCell: boolean, focusLinks: boolean = false) {
    Text(undefined, focusLinks ? this.quoteOptions(index, true) : this.blockTextOptions(index, spans)) {
      ForEach(spans, (span: MdSpan, item: number): void => {
        if (span.image !== undefined) {
          this.inlineImage(span, spans, index, item, size)
        } else {
          this.inlineSpan(span, weight, size, tableCell, index + '-' + item, this.inlineLink(span))
        }
      }, (span: MdSpan, item: number): string => markdownSpanKey(span, item))
    }.key((this.hasMath(spans) ? 'desktopMarkdownFormulaProse-' : 'desktopMarkdownMixedMedia-') + index)
        .fontSize(size).width('100%').textAlign(alignment)
        .lineHeight(tableCell ? (this.typography === undefined ? size + 6 : this.tableLineHeight()) :
          this.inlineLineHeight(size))
        .copyOption(CopyOptions.LocalDevice)
        .editMenuOptions(this.richInlineMenu(spans, index))
        .onTextSelectionChange((start: number, end: number): void => this.rememberMentionSelection(index, spans, start, end))
        .onMouse((event: MouseEvent): void => this.inlineMediaMouse(event, spans, index))
        .priorityGesture(LongPressGesture({ duration: 420 }).tag(FILE_MENTION_GESTURE)
          .onAction((event: GestureEvent): void => this.inlineMediaTouch(event, spans, index)))
        .onGestureJudgeBegin((info: GestureInfo, event: BaseGestureEvent): GestureJudgeResult =>
          this.mentionGesture(info, event, spans, index))
        .bindContextMenu(this.inlineImageMenuVisible(index) || this.mentionMenu?.key === index, this.InlineMediaContextMenu(index),
          this.inlineImageMenuVisible(index) ? this.inlineImageMenu.options(this.getUIContext()) : this.mentionMenuOptions(index))
        .onAreaChange((_previous: Area, area: Area): void => {
          this.measureInlineWidth(index, Number(area.width));
          this.scheduleInlineImageGeometry(spans, index);
          if (this.visibleInlineImageRows.has(index)) { this.visibleInlineImageRows.set(index, spans); }
        })
        .onVisibleAreaChange([0.01], (visible: boolean): void => {
          if (visible) {
            this.visibleInlineImageRows.set(index, spans);
            this.loadInlineImages(spans, index);
            this.loadMathSpans(spans, size);
          } else {
            this.visibleInlineImageRows.delete(index);
          }
        })
  }

  @Builder
  private inlineImage(span: MdSpan, spans: MdSpan[], index: string, item: number, size: number) {
    if (this.inlineImageSource(span)) {
      ImageSpan(this.inlineImageSource(span) ?? '')
        .key('desktopMarkdownInlineImage-' + index + '-' + item)
        .size(this.inlineImageSize(span, index, size)).objectFit(ImageFit.Contain)
        .verticalAlign(ImageSpanAlignment.CENTER)
        // 圆角 12（MarkdownText.module.css:314 .image{border-radius: var(--dsw-radius-md)}）。
        .borderRadius(Radius.M)
        .onComplete(this.inlineImageLoadCallback(span, spans, index))
        .onError(this.inlineImageErrorCallback(span, spans, index))
        .onClick((): void => { this.openInlineImage(span, 'desktopMarkdownImage-' + index + '-' + item); })
    } else if (this.inlineImageAsset(span)?.oversized) {
      Span(this.inlineOversizedImageText(span)).key('desktopMarkdownInlineImageOversized-' + index + '-' + item)
        .fontSize(size).fontColor(SemanticColor.BRAND)
        .onClick((): void => { this.openInlineImage(span, 'desktopMarkdownImage-' + index + '-' + item); })
    } else {
      // 图注色 label-tertiary（MarkdownText.module.css:303-306 .imageAlt{color:label-tertiary}）。
      Span(span.image?.alt ?? '').fontSize(size).fontStyle(FontStyle.Italic).fontColor(SemanticColor.TEXT_TERTIARY)
        .onClick((): void => { if (span.href) { this.openLink(span.href); } })
    }
  }

  private inlineProjection(spans: MdSpan[], range: TextRange): MarkdownInlineProjection {
    const start = range.start;
    const end = range.end;
    const projection: MarkdownInlineProjection = { raw: '', plain: '', quote: '', decoration: false, image: false };
    if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end < 0 || start === end) { return projection; }
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    let offset = 0;
    for (const span of spans) {
      if (this.inlinePreviewPath(span, this.inlineLink(span))) {
        if (first <= offset && offset < last) {
          projection.raw += ' ';
          projection.decoration = true;
        }
        offset++;
      }
      const renderedMath = span.math !== undefined && this.mathAsset(span.math, false) !== undefined;
      const image = this.inlineImageAttached(span);
      const attached = image || renderedMath;
      const value = this.inlinePlainRenderText(span);
      const next = offset + (attached ? 1 : value.length);
      if (first < next && last > offset) {
        const begin = Math.max(0, first - offset);
        const end = Math.min(value.length, last - offset);
        const piece = attached ? ' ' : value.slice(begin, end);
        const plainPiece = span.footnoteReturn === true ? span.text.slice(begin, end) : piece;
        projection.raw += piece;
        const formula = '$' + (span.math ?? '').trim() + '$';
        projection.plain += renderedMath ? formula : plainPiece;
        projection.quote += renderedMath ? formula : attached ? value : plainPiece;
        projection.decoration = projection.decoration || renderedMath || plainPiece !== piece;
        projection.image = projection.image || image;
      }
      offset = next;
      if (offset >= last) { break; }
    }
    return projection;
  }

  private inlineImageAttached(span: MdSpan): boolean {
    const asset = span.image === undefined ? undefined : this.inlineImages?.get(span.image.destination);
    return asset !== undefined && (asset.picture !== undefined || !!asset.uri);
  }

  private inlineMathAttached(span: MdSpan): boolean {
    return span.math !== undefined && this.mathAsset(span.math, false) !== undefined;
  }

  private richInlineMenu(spans: MdSpan[], index: string): EditMenuOptions {
    const base = this.textQuoteMenu((): string => this.spansText(spans), this.quoteOwner, index,
      (range: TextRange): string => this.inlineProjection(spans, range).quote.trim());
    if (!this.hasProjectedSpans(spans)) { return base; }
    return {
      onCreateMenu: base.onCreateMenu,
      onMenuItemClick: (item: TextMenuItem, range: TextRange): boolean => {
        if (item.id.equals(TextMenuItemId.COPY)) {
          const projection = this.inlineProjection(spans, range);
          if (projection.decoration && !projection.image) {
            if (projection.plain) { copyText(projection.plain); }
            return true;
          }
        }
        return base.onMenuItemClick(item, range);
      }
    };
  }

  private rememberMentionSelection(key: string, spans: MdSpan[], start: number, end: number): void {
    if (!this.crossBlockSelection || !this.hasProjectedSpans(spans)) { return; }
    const projection = this.inlineProjection(spans, { start: start, end: end });
    if (projection.decoration) { this.mentionSelections.set(key, projection); }
    else { this.mentionSelections.delete(key); }
  }

  private selectedWithoutMentionGlyphs(text: string): string {
    if (this.mentionSelections.size === 0 || this.selectedMentionRows.join('\n') !== text) { return text; }
    const corrections = new Map<string, string>();
    const repeated = new Set<string>();
    const rowCounts = new Map<string, number>();
    for (const row of this.selectedMentionRows) { rowCounts.set(row, (rowCounts.get(row) ?? 0) + 1); }
    for (const projection of this.mentionSelections.values()) {
      if (corrections.has(projection.raw)) { repeated.add(projection.raw); }
      corrections.set(projection.raw, projection.plain);
    }
    return this.selectedMentionRows.map((row: string): string =>
      rowCounts.get(row) === 1 && !repeated.has(row) ? corrections.get(row) ?? row : row).join('\n');
  }

  private copyWithoutMentionGlyphs(selected: string): boolean {
    if (this.mentionSelections.size === 0 || this.scanBlockFacts().images) { return true; }
    const corrected = this.selectedWithoutMentionGlyphs(selected);
    if (corrected === selected) { return true; }
    if (corrected) { copyText(corrected); }
    return false;
  }

  private canFocusPreviewMixedLinks(spans: MdSpan[], tableCell: boolean): boolean {
    return !tableCell && spans.length > 1 && !!this.previewLinkFocusScope && !this.streaming &&
      this.hasMarkdownImages(spans) && !this.hasMath(spans) && spans.some((span: MdSpan): boolean =>
        !!markdownPreviewLinkHref(span) || !!markdownPreviewLinkedImageHref(span));
  }

  private canFocusPreviewMathLinks(spans: MdSpan[], tableCell: boolean): boolean {
    return !tableCell && this.canFocusPreviewLinks(spans) && this.hasMath(spans) && !this.hasMarkdownImages(spans);
  }

  private canFocusPreviewLinks(spans: MdSpan[]): boolean {
    return !!this.previewLinkFocusScope && !this.streaming &&
      spans.some((span: MdSpan): boolean => !!markdownPreviewLinkHref(span));
  }

  private resetPreviewLinkFocus(): void {
    ++this.previewLinkGeneration;
    this.previewTableScrollers.clear();
    this.focusedPreviewTable = '';
    this.previewLinkRows = undefined;
    this.previewLinkFrames = undefined;
    this.previewLinkAreas = undefined;
    this.focusedPreviewLink = '';
    this.pressedPreviewLink = '';
  }

  private refreshPreviewLinkLayout(): void {
    this.previewLinkRows?.forEach((spans: MdSpan[], key: string): void => {
      this.schedulePreviewLinkLayout(spans, key, this.previewLinkGeneration);
    });
  }

  private refreshPreviewMathLinkLayout(source: string): void {
    // Replacing formula source with a one-character ImageSpan can move links without resizing the row.
    const generation = this.previewLinkGeneration;
    this.previewLinkRows?.forEach((spans: MdSpan[], key: string): void => {
      if (this.canFocusPreviewMathLinks(spans, false) && spans.some((span: MdSpan): boolean => span.math === source)) {
        this.schedulePreviewLinkLayout(spans, key, generation);
      }
    });
  }

  private removePreviewLinkRow(spans: MdSpan[], key: string, generation: number): void {
    if (generation !== this.previewLinkGeneration || this.previewLinkRows?.get(key) !== spans) { return; }
    this.previewLinkRows?.delete(key);
    const areas = this.previewLinkAreas?.get(key);
    if (areas === undefined) { return; }
    if (areas.some((item: MarkdownPreviewLinkArea): boolean =>
      markdownPreviewLinkId(this.previewLinkFocusScope, key, item.span) === this.focusedPreviewLink)) {
      this.focusedPreviewLink = '';
      this.pressedPreviewLink = '';
    }
    const next = new Map<string, MarkdownPreviewLinkArea[]>(this.previewLinkAreas);
    next.delete(key);
    this.previewLinkAreas = next;
  }

  private schedulePreviewLinkLayout(spans: MdSpan[], key: string, generation: number): void {
    if (!this.mounted || generation !== this.previewLinkGeneration || (!this.canFocusPreviewLinks(spans) &&
      !this.canFocusPreviewMixedLinks(spans, false))) { return; }
    const rows = this.previewLinkRows ?? new Map<string, MdSpan[]>();
    rows.set(key, spans);
    this.previewLinkRows = rows;
    const frames = this.previewLinkFrames ?? new Set<string>();
    if (frames.has(key)) { return; }
    frames.add(key);
    this.previewLinkFrames = frames;
    // Text layout and its UTF-16 glyph boxes must be ready before measuring.
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.mounted || generation !== this.previewLinkGeneration) { return; }
      this.previewLinkFrames?.delete(key);
      const current = this.previewLinkRows?.get(key);
      if (current !== undefined) { this.measurePreviewLinks(current, key); }
    }));
  }

  private measurePreviewLinks(spans: MdSpan[], key: string): void {
    const controller = this.quoteTextOptions.get(key)?.controller;
    if (controller === undefined) { return; }
    const areas: MarkdownPreviewLinkArea[] = [];
    try {
      const context = this.getUIContext();
      const layout = controller.getLayoutManager();
      const imageLinks = this.canFocusPreviewMixedLinks(spans, false);
      const ranges = markdownPreviewLinkRanges(spans, (span: MdSpan): number => this.inlineLayoutLength(span),
        (span: MdSpan): string => imageLinks ? this.decodedPreviewImageLinkHref(span) : '');
      for (const range of ranges) {
        const fragments: MarkdownPreviewLinkRect[] = [];
        for (const box of layout.getRectsForRange({ start: range.start, end: range.end },
          text.RectWidthStyle.TIGHT, text.RectHeightStyle.TIGHT)) {
          const rect = box.rect;
          if (rect.right > rect.left && rect.bottom > rect.top) {
            fragments.push({ x: context.px2vp(rect.left), y: context.px2vp(rect.top),
              width: context.px2vp(rect.right - rect.left), height: context.px2vp(rect.bottom - rect.top) });
          }
        }
        if (fragments.length > 0) {
          const area: MarkdownPreviewLinkArea = { span: range.span, href: range.href, fragments: fragments };
          if (spans[range.span].image !== undefined) { area.image = true; }
          areas.push(area);
        }
      }
    } catch (_) { return; }
    if (JSON.stringify(this.previewLinkAreas?.get(key) ?? []) === JSON.stringify(areas)) { return; }
    const next = new Map<string, MarkdownPreviewLinkArea[]>(this.previewLinkAreas);
    if (areas.length > 0) { next.set(key, areas); }
    else { next.delete(key); }
    this.previewLinkAreas = next;
  }

  private previewLinkArea(key: string, span: number): MarkdownPreviewLinkArea | undefined {
    const area = this.previewLinkAreas?.get(key)?.find((item: MarkdownPreviewLinkArea): boolean => item.span === span);
    if (area === undefined || area.image !== true) { return area; }
    const row = this.previewLinkRows?.get(key);
    if (row === undefined || !this.canFocusPreviewMixedLinks(row, false)) { return undefined; }
    const current = row[span];
    return current !== undefined && this.decodedPreviewImageLinkHref(current) === area.href ? area : undefined;
  }

  private currentPreviewLink(id: string, key: string, span: number, generation: number): boolean {
    return this.mounted && generation === this.previewLinkGeneration && !!this.previewLinkFocusScope &&
      id === markdownPreviewLinkId(this.previewLinkFocusScope, key, span);
  }

  private activatePreviewLink(id: string, key: string, span: number, generation: number): void {
    if (!this.currentPreviewLink(id, key, span, generation)) { return; }
    const link = this.previewLinkArea(key, span);
    if (link === undefined) { return; }
    if (this.onKeyboardLink !== undefined) { this.onKeyboardLink(link.href); }
    else { this.openLink(link.href); }
  }

  private previewLinkKey(event: KeyEvent, id: string, key: string, span: number, generation: number): boolean {
    if ((event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_NUMPAD_ENTER) ||
      this.focusedPreviewLink !== id || !this.currentPreviewLink(id, key, span, generation) ||
      this.previewLinkArea(key, span) === undefined) { return false; }
    if (event.type === KeyType.Down) {
      this.pressedPreviewLink = id;
      return true;
    }
    if (event.type !== KeyType.Up) { return false; }
    const pressed = this.pressedPreviewLink === id;
    this.pressedPreviewLink = '';
    if (pressed) { this.activatePreviewLink(id, key, span, generation); }
    return true;
  }

  private previewLinkFragmentKey(fragment: MarkdownPreviewLinkRect, position: number): string {
    return position + ':' + fragment.x + ':' + fragment.y + ':' + fragment.width + ':' + fragment.height;
  }

  @Builder
  private PreviewLinkTarget(id: string, key: string, span: number, generation: number, table?: MarkdownPreviewTableLink) {
    if (this.previewLinkArea(key, span) !== undefined) {
      // Text has no default Space activation. The original span still owns pointer clicks.
      Text('')
        .id(id).key(id).focusable(true).focusOnTouch(false).accessibilityLevel('no')
        .hitTestBehavior(HitTestMode.None).backgroundColor(Color.Transparent).padding(0)
        .focusBox({ strokeWidth: LengthMetrics.vp(0) })
        .width(this.previewLinkArea(key, span)?.fragments[0]?.width ?? 0)
        .height(this.previewLinkArea(key, span)?.fragments[0]?.height ?? 0)
        .position({ x: (this.previewLinkArea(key, span)?.fragments[0]?.x ?? 0) + (table?.left ?? 0),
          y: (this.previewLinkArea(key, span)?.fragments[0]?.y ?? 0) + (table?.top ?? 0) })
        .onFocus((): void => {
          if (this.currentPreviewLink(id, key, span, generation)) {
            this.focusedPreviewLink = id;
            this.pressedPreviewLink = '';
            if (table !== undefined) { this.revealPreviewTableLink(id, key, span, generation, table.table); }
          }
        })
        .onBlur((): void => {
          if (generation === this.previewLinkGeneration && this.focusedPreviewLink === id) {
            this.focusedPreviewLink = '';
            this.pressedPreviewLink = '';
          }
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.previewLinkKey(event, id, key, span, generation))
      if (this.focusedPreviewLink === id) {
        ForEach(this.previewLinkArea(key, span)?.fragments ?? [], (fragment: MarkdownPreviewLinkRect, position: number): void => {
          Row().width(fragment.width).height(fragment.height)
            .position({ x: fragment.x + (table?.left ?? 0), y: fragment.y + (table?.top ?? 0) })
            .border({ width: 1, color: $r('app.color.desktop_surface_focus_ring'), radius: 2 })
            .key(id + '-fragment-' + position).id(id + '-fragment-' + position)
            .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        }, (fragment: MarkdownPreviewLinkRect, position: number): string => this.previewLinkFragmentKey(fragment, position))
      }
    }
  }

  @Builder
  private PreviewLinkTargets(index: string, generation: number) {
    ForEach(this.previewLinkAreas?.get(index) ?? [], (link: MarkdownPreviewLinkArea): void => {
      this.PreviewLinkTarget(markdownPreviewLinkId(this.previewLinkFocusScope, index, link.span), index, link.span,
        generation)
    }, (link: MarkdownPreviewLinkArea): string => markdownPreviewLinkId(this.previewLinkFocusScope, index, link.span))
  }

  @Builder
  private proseRun(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string, alignment: TextAlign,
    lineHeight: number = 0) {
    if (this.canFocusPreviewLinks(spans)) {
      this.proseRunWithPreviewLinks(spans, weight, size, index, alignment, this.previewLinkGeneration, lineHeight)
    } else {
      this.proseRunText(spans, weight, size, index, alignment, lineHeight)
    }
  }

  @Builder
  private proseRunWithPreviewLinks(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string,
    alignment: TextAlign, generation: number, lineHeight: number = 0) {
    Stack({ alignContent: Alignment.TopStart }) {
      this.proseRunText(spans, weight, size, index, alignment, lineHeight)
      this.PreviewLinkTargets(index, generation)
    }.width('100%')
      .onAppear((): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onAreaChange((_old: Area, _next: Area): void => { this.schedulePreviewLinkLayout(spans, index, generation); })
      .onDisAppear((): void => { this.removePreviewLinkRow(spans, index, generation); })
  }

  @Builder
  private proseRunText(spans: MdSpan[], weight: MarkdownTextWeight, size: number, index: string, alignment: TextAlign,
    lineHeight: number = 0) {
    Text(undefined, this.canFocusPreviewLinks(spans) ? this.quoteOptions(index, true) : this.blockTextOptions(index, spans)) {
      this.inlineSpans(spans, weight, size, false, index)
    }
    .fontSize(size)
    // compact 行高 20（MarkdownText.module.css:354-359），常态 size+10（:93 14/24 基线）。
    .lineHeight(lineHeight > 0 ? lineHeight : this.inlineLineHeight(size))
    .width('100%')
    .textAlign(alignment)
    // 长 URL 撑出列：对齐 MarkdownText.module.css:7 的 overflow-wrap:anywhere。
    .wordBreak(WordBreak.BREAK_WORD)
    .copyOption(CopyOptions.LocalDevice)
    .editMenuOptions(this.richInlineMenu(spans, index))
    .onTextSelectionChange((start: number, end: number): void => this.rememberMentionSelection(index, spans, start, end))
    .onMouse((event: MouseEvent): void => this.fileMentionMouse(event, spans, index))
    .priorityGesture(LongPressGesture({ duration: 420 }).tag(FILE_MENTION_GESTURE)
      .onAction((event: GestureEvent): void => this.fileMentionTouch(event, spans, index)))
    .onGestureJudgeBegin((info: GestureInfo, event: BaseGestureEvent): GestureJudgeResult =>
      this.mentionGesture(info, event, spans, index))
    .bindContextMenu(this.mentionMenu?.key === index, this.MentionMenu(), this.mentionMenuOptions(index))
  }

  @Builder
  private inlineSpans(spans: MdSpan[], weight: MarkdownTextWeight, size: number, tableCell: boolean, index: string) {
    ForEach(spans, (span: MdSpan, item: number): void => {
      this.inlineSpan(span, weight, size, tableCell, index + '-' + item, this.inlineLink(span))
    }, (span: MdSpan, item: number): string => markdownSpanKey(span, item))
  }

  private inlineLink(span: MdSpan): string {
    if (this.localOnly) { return ''; }
    if (span.href) { return this.streaming ? desktopInlineCodeHttpUrl(span.href.trim()) : span.href; }
    return span.code ? desktopInlineCodeHttpUrl(span.text.replace(INLINE_CODE_LINE_BREAK, ' ')) : '';
  }

  private inlinePreviewPath(span: MdSpan, href: string): string {
    return !this.streaming && span.code && !href && this.onFileMention !== undefined ?
      this.replyFileMentions?.resolve(span.text.replace(INLINE_CODE_LINE_BREAK, ' ')) ?? '' : '';
  }

  @Builder
  private inlineSpan(span: MdSpan, weight: MarkdownTextWeight, size: number, tableCell: boolean, key: string, href: string) {
    if (span.math !== undefined && this.mathAsset(span.math, false) !== undefined) {
      ImageSpan(this.mathAsset(span.math, false)?.picture ?? '')
        .key('desktopMarkdownInlineMath-' + key).size(this.mathSize(span.math, false, size))
        .verticalAlign(ImageSpanAlignment.BASELINE).baselineOffset(this.mathBaseline(span.math, size))
        .objectFit(ImageFit.Contain).accessibilityText(span.math)
        .onClick((): void => { if (href.length > 0) { this.openLink(href); } })
    } else if (span.footnoteReturn === true) {
      if (span.text.length > 1) { Span(span.text.slice(0, -1)).fontSize(size) }
      ImageSpan($r('app.media.dsh_markdown_footnote_backref'))
        .size({ width: size * 1.126, height: size }).verticalAlign(ImageSpanAlignment.BASELINE)
        .baselineOffset(LengthMetrics.vp(-size * 0.3)).objectFit(ImageFit.Contain).accessibilityText('↩')
    } else if (span.footnote !== undefined) {
      Span(span.text).key('desktopMarkdownFootnoteReference-' + key)
        .fontSize(size * 0.8).baselineOffset(LengthMetrics.vp(size * 0.28))
        .fontWeight(span.bold ? STRONG_WEIGHT : weight)
        .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
        .fontColor(href ? SemanticColor.BRAND : this.bodyColor())
        .fontFamily(this.typography?.textFamily ?? '')
        .decoration({ type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None })
        .onClick((): void => { if (href.length > 0) { this.openLink(href); } })
    } else if (this.inlinePreviewPath(span, href)) {
      this.inlineFileMention(span, size, tableCell, key, this.inlinePreviewPath(span, href))
    } else {
      this.standardSpan(span, weight, size, tableCell, href)
    }
  }

  @Builder
  private inlineFileMention(span: MdSpan, size: number, tableCell: boolean, key: string, path: string) {
    ImageSpan(desktopMarkdownFileGlyph(path)).key('desktopMarkdownFileGlyph-' + key)
      .size({ width: 14, height: 14 }).margin({ right: 4 }).verticalAlign(ImageSpanAlignment.CENTER)
      .accessibilityLevel('no').onClick((): void => { this.activateMention(span, path); })
    Span(span.text).key('desktopMarkdownFileMention-' + key)
      .fontSize(this.inlineCodeSize(size, tableCell))
      .fontWeight(LINK_WEIGHT)
      .fontColor($r('app.color.desktop_reference_text'))
      .fontFamily(this.typography?.codeFamily || this.codeFamily)
      .textBackgroundStyle(this.inlineCodeStyle(span))
      .decoration({ type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
        color: $r('app.color.desktop_reference_text') })
      .accessibilityText($r('app.string.desktop_reply_file_mention_open', path))
      .onClick((): void => { this.activateMention(span, path); })
  }

  private activateMention(span: MdSpan, path: string): void {
    if (this.mounted && this.inlinePreviewPath(span, this.inlineLink(span)) === path) {
      this.onFileMention?.(this.assetSessionId, path);
    }
  }

  private mentionAt(spans: MdSpan[], key: string, x: number, y: number, left: number, top: number): string {
    if (!this.mounted || !this.replyFileMentions || this.onFileMentionAction === undefined || x < left || y < top) {
      return '';
    }
    const controller = this.quoteTextOptions.get(key)?.controller;
    if (controller === undefined) { return ''; }
    try {
      const context = this.getUIContext();
      const px = context.vp2px(x - left);
      const py = context.vp2px(y - top);
      const layout = controller.getLayoutManager();
      let start = 0;
      for (const span of spans) {
        const path = this.inlinePreviewPath(span, this.inlineLink(span));
        const end = start + this.inlineLayoutLength(span);
        if (path && !path.includes('\0') &&
          layout.getRectsForRange({ start: start, end: end }, text.RectWidthStyle.TIGHT, text.RectHeightStyle.MAX)
            .some((box: TextBox): boolean => px >= box.rect.left && px <= box.rect.right &&
              py >= box.rect.top && py <= box.rect.bottom)) { return path; }
        start = end;
      }
    } catch (_) {}
    return '';
  }

  private fileMentionMouse(event: MouseEvent, spans: MdSpan[], key: string, left: number = 0, top: number = 0): void {
    if (event.button !== MouseButton.Right || (event.action !== MouseAction.Press && event.action !== MouseAction.Release)) {
      return;
    }
    const path = this.mentionAt(spans, key, event.x, event.y, left, top);
    if (!path) { return; }
    event.stopPropagation();
    if (event.action === MouseAction.Release) {
      this.showMentionMenu(key, path, { x: event.x, y: event.y - Number(event.target.area.height) });
    }
  }

  private mentionGesture(info: GestureInfo, event: BaseGestureEvent, spans: MdSpan[], key: string,
    left: number = 0, top: number = 0): GestureJudgeResult {
    if (info.tag !== FILE_MENTION_GESTURE) { return GestureJudgeResult.CONTINUE; }
    const point = event.fingerList[0];
    return point !== undefined && (this.inlineImageAt(spans, key, point.localX - left, point.localY - top) !== undefined ||
      this.mentionAt(spans, key, point.localX, point.localY, left, top).length > 0) ?
      GestureJudgeResult.CONTINUE : GestureJudgeResult.REJECT;
  }

  private fileMentionTouch(event: GestureEvent, spans: MdSpan[], key: string, left: number = 0, top: number = 0): void {
    const point = event.fingerList[0];
    if (point === undefined) { return; }
    const path = this.mentionAt(spans, key, point.localX, point.localY, left, top);
    if (path) { this.showMentionMenu(key, path, { x: point.localX, y: point.localY - Number(event.target.area.height) }); }
  }

  private cancelMentionMenu(): void {
    this.mentionMenuSerial++;
    if (this.mentionMenu !== undefined) { this.mentionMenu = undefined; }
    this.pendingMentionAction = undefined;
  }

  private async showMentionMenu(key: string, path: string, offset: Position): Promise<void> {
    const host = this.assetHost;
    const owner = this.assetSessionId;
    if (!this.mounted || host === undefined || !owner) { return; }
    this.cancelMentionMenu();
    const serial = this.mentionMenuSerial;
    if (this.crossBlockSelection) {
      this.quoteSelectionActive = false;
      this.selectionController?.clearTextSelection();
    }
    else { this.quoteTextOptions.get(key)?.controller.closeSelectionMenu(); }
    const result = await host.call(WORKSPACE_FILES_STAT_ENDPOINT,
      { 'workspaceFileScopeId': owner, 'path': path }).catch((): undefined => undefined);
    if (serial !== this.mentionMenuSerial || !this.mounted || host !== this.assetHost || owner !== this.assetSessionId) {
      return;
    }
    const absolute = result?.ok === true ? getString(result.value, 'absolutePath') ?? '' : '';
    const verified = absolute.includes('\0') ? '' : absolute;
    const copyPath = verified || desktopFileContextCopyPath(this.assetDirectory, path) || path;
    this.mentionMenu = { serial: serial, key: key, owner: owner, path: path, absolute: verified,
      copyPath: copyPath, offset: offset };
  }

  private mentionMenuOptions(key: string): ContextMenuOptions {
    const material = desktopMenuOptions(Placement.BottomLeft).systemMaterial;
    const menu = this.mentionMenu;
    if (menu === undefined || menu.key !== key) { return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, systemMaterial: material }; }
    const serial = menu.serial;
    return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, systemMaterial: material, offset: menu.offset,
      onDisappear: (): void => { this.finishMentionMenu(serial); } };
  }

  private async finishMentionMenu(serial: number): Promise<void> {
    const menu = this.mentionMenu;
    if (menu === undefined || menu.serial !== serial) { return; }
    const action = this.pendingMentionAction;
    this.cancelMentionMenu();
    if (action === undefined || !this.mounted || menu.owner !== this.assetSessionId) { return; }
    if (action === DesktopFileContextAction.COPY_PATH) {
      if (await copyText(menu.copyPath) && this.mounted && menu.owner === this.assetSessionId) {
        this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_file_context_copied') });
      }
      return;
    }
    this.onFileMentionAction?.(menu.owner, desktopMarkdownReferenceAction(action), menu.path);
  }

  private mentionNativeAvailable(): boolean {
    return this.mentionMenu?.absolute.startsWith('/') === true &&
      this.getUIContext().getSharedLocalStorage()?.get<Object>('dshDesktopPreviewContext') !== undefined;
  }

  @Builder
  private MentionMenuItem(action: DesktopFileContextAction, enabled: boolean) {
    MenuItem({ content: desktopMarkdownFileMenuTitle(action), startIcon: desktopMarkdownFileMenuIcon(action) })
      .key('desktopMarkdownFileContext-' + action).enabled(enabled)
      .onChange((): void => { this.pendingMentionAction = action; })
  }

  @Builder
  private MentionMenu() {
    Menu() {
      MenuItemGroup() {
        ForEach(desktopFileContextPathItems(false, this.mentionNativeAvailable(), !!this.mentionMenu?.absolute,
          !!this.mentionMenu?.copyPath), (item: DesktopFileContextItem): void => {
          this.MentionMenuItem(item.action, item.enabled)
        }, (item: DesktopFileContextItem): string => item.action)
      }
      MenuItemGroup() {
        ForEach(desktopFileContextTransferItems(mimeTypeForName(this.mentionMenu?.path ?? '').startsWith('image/'),
          this.mentionNativeAvailable(), this.mentionNativeAvailable()), (item: DesktopFileContextItem): void => {
          this.MentionMenuItem(item.action, item.enabled)
        }, (item: DesktopFileContextItem): string => item.action)
      }
      MenuItemGroup() {
        this.MentionMenuItem(DesktopFileContextAction.ADD_TO_CHAT, this.canAddFileMention && !!this.mentionMenu?.absolute)
      }
    }.width(216)
  }

  /**
   * WebUI 的 font-size: 0.875em !important 覆盖代码字体简写，compact 继承 1em。
   * 没有桌面排版参数或缺少有效父字号时保留文档预览的 12 / 11 回退档。
   */
  private inlineCodeSize(size: number, tableCell: boolean): number {
    if (this.typography !== undefined && size > 0 && Number.isFinite(size)) {
      return this.compact ? size : size * INLINE_CODE_SCALE;
    }
    return tableCell ? this.typography?.codeSize ?? CODE_BASE_SIZE :
      (this.typography === undefined ? CODE_BASE_SIZE : this.typography.codeSize) + 1;
  }

  /**
   * 行内代码药丸（WebUI `MarkdownText.module.css:177-188`，compact `:416-424`）。
   *
   * WebUI 契约：`:not(pre) > code { padding: 0 5px`（compact `0 3px`）`;
   * border: 0.5px solid var(--dsw-alias-border-l1)（l1）;
   * border-radius: var(--dsw-radius-sm 8)（compact xs 4）;
   * background: var(--dsw-alias-markdown-inline-code) }`。
   *
   * 【平台限制】ArkUI `Span` / `ContainerSpan` 的 `TextBackgroundStyle` 只有 `color` + `radius`，
   * 没有 padding / border / margin（见 SDK `span.d.ts` TextBackgroundStyle、`container_span.d.ts`）。
   * 因而左右内距 5vp/3vp 与 0.5vp `l1` 发丝描边**无法表达**：按纪律记为平台限制，不向用户文本插入
   * 空白、不伪造。已达成：圆角（sm=8 / compact xs=4）+ 行内代码底色（desktop_markdown_inline_code）。
   * 保持单个原文 Span，不再拆分或补空格（复制语义不变）。
   */
  private inlineCodeStyle(span: MdSpan): TextBackgroundStyle {
    return span.code ? { color: $r('app.color.desktop_markdown_inline_code'),
      radius: this.compact ? INLINE_CODE_COMPACT_RADIUS : Radius.S } : { color: Color.Transparent, radius: 0 };
  }

  @Builder
  private standardSpan(span: MdSpan, weight: MarkdownTextWeight, size: number, tableCell: boolean, href: string) {
    Span(span.text)
      .fontSize(span.code ? this.inlineCodeSize(size, tableCell) : size)
      // 普通代码使用原版代码字重，紧凑代码继承上下文；URL 仍按链接显示。
      .fontWeight(span.code && !this.compact ? (href.length > 0 ? LINK_WEIGHT : FontWeight.Normal) :
        (span.bold ? STRONG_WEIGHT : (href.length > 0 ? LINK_WEIGHT : weight)))
      .fontStyle(span.italic && (!span.code || this.compact) ? FontStyle.Italic : FontStyle.Normal)
      // 链接取 --dsw-alias-link（MarkdownText.module.css:65 `a{color:var(--dsw-alias-link)}`）；行内 code 不改色、继承正文（:173-184）。
      .fontColor(href.length > 0 ? $r('app.color.desktop_reference_text') : this.bodyColor())
      // 链接常态无下划线（MarkdownText.module.css:69 `a{text-decoration:none}`），hover/focus 才虚线（:79-91；Span 无逐 span hover，本批只做常态）。
      .decoration({ type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
        color: href.length > 0 ? $r('app.color.desktop_reference_text') : this.bodyColor() })
      // 行内 code 补 pill（MarkdownText.module.css:180-183 `:not(pre) > code` background + radius）。
      .textBackgroundStyle(this.inlineCodeStyle(span))
      .fontFamily(span.code ? this.typography?.codeFamily || this.codeFamily : this.typography?.textFamily ?? '')
      .onClick((): void => { if (href.length > 0) { this.openLink(href); } })
  }

  private tableFontSize(): number {
    return TABLE_FONT_SIZE + this.secondaryDelta();
  }

  private tableLineHeight(): number {
    // compact 表格由原版 th/td 继承紧凑行高，独立文档保留原有回退值。
    const base: number = this.compact && this.typography !== undefined ? COMPACT_LINE_HEIGHT : TABLE_LINE_HEIGHT;
    return base + this.secondaryDelta();
  }

  private preferredTableWidths(table: MdTable): number[] {
    const family = this.typography?.textFamily ?? '';
    const fontSize = this.tableFontSize();
    const style = family + ':' + fontSize;
    if (style !== this.measuredTableStyle) {
      this.measuredTableStyle = style;
      this.tablePreferred = new WeakMap<MdTable, number[]>();
    }
    const cached = this.tablePreferred.get(table);
    if (cached !== undefined) { return cached; }
    const ui = this.getUIContext();
    const measure = ui.getMeasureUtils();
    const widths: number[] = [];
    for (let col = 0; col < table.header.length; col++) {
      let longest = TABLE_COLUMN_MIN;
      for (let row = 0; row <= table.rows.length && longest < TABLE_COLUMN_MAX; row++) {
        const cell = row === 0 ? table.header[col] : table.rows[row - 1][col];
        const text = this.spansText(cell.spans);
        const pixels = measure.measureText({ textContent: text, fontSize: fontSize, fontFamily: family,
          fontWeight: row === 0 ? FontWeight.Medium : FontWeight.Normal });
        if (Number.isFinite(pixels)) {
          longest = Math.min(TABLE_COLUMN_MAX, Math.max(longest, Math.ceil(ui.px2vp(pixels)) + TABLE_PAD_X * 2));
        }
      }
      widths.push(longest);
    }
    this.tablePreferred.set(table, widths);
    return widths;
  }

  private tableColumnWidths(table: MdTable, index: string, inQuote: boolean): number[] {
    const widths = this.preferredTableWidths(table);
    const columns = widths.length;
    const viewport = this.tableViewports.get(index) ?? 0;
    const total = widths.reduce((sum: number, width: number): number => sum + width, 0);
    if ((columns >= 4 && !inQuote) || columns === 0 || viewport <= 0) { return widths; }
    if (viewport >= total) {
      return widths.map((width: number): number => width + (viewport - total) / columns);
    }
    const minimum = columns * TABLE_COLUMN_MIN;
    if (viewport <= minimum) { return widths.map((_width: number): number => TABLE_COLUMN_MIN); }
    const scale = (viewport - minimum) / (total - minimum);
    return widths.map((width: number): number => TABLE_COLUMN_MIN + (width - TABLE_COLUMN_MIN) * scale);
  }

  private tableAlignment(alignment: MdTableAlignment): TextAlign {
    if (alignment === 'center') { return TextAlign.Center; }
    if (alignment === 'right') { return TextAlign.End; }
    return TextAlign.Start;
  }

  private previewTableViewportId(index: string): string {
    return this.previewLinkFocusScope && !this.streaming ?
      'desktopMarkdownPreviewTableViewport-' + this.previewLinkFocusScope + '-' + index : '';
  }

  private previewTableKeyboardId(index: string): string {
    return this.previewTableViewportId(index) + '-keyboard-stop';
  }

  private previewTableScroller(index: string): Scroller | undefined {
    if (!this.previewTableViewportId(index)) { return undefined; }
    const existing = this.previewTableScrollers.get(index);
    if (existing !== undefined) { return existing; }
    const scroller = new Scroller();
    this.previewTableScrollers.set(index, scroller);
    return scroller;
  }

  private revealPreviewTableLink(id: string, key: string, span: number, generation: number, index: string): void {
    const ui = this.getUIContext();
    // Let the built-in focus scrolling run before measuring the remaining horizontal displacement.
    ui.postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentPreviewLink(id, key, span, generation) || this.focusedPreviewLink !== id) { return; }
      const viewportId = this.previewTableViewportId(index);
      const scroller = this.previewTableScrollers.get(index);
      if (!viewportId || scroller === undefined) { return; }
      try {
        const components = ui.getComponentUtils();
        const viewport = components.getRectangleById(viewportId);
        const target = components.getRectangleById(id);
        if (viewport.size.width <= 0 || target.size.width <= 0) { return; }
        const left = target.windowOffset.x - viewport.windowOffset.x;
        const right = left + target.size.width - viewport.size.width;
        const delta = left < 0 || target.size.width > viewport.size.width ? left : Math.max(0, right);
        if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) { return; }
        const current = scroller.currentOffset().xOffset;
        const next = Math.max(0, current + ui.px2vp(delta));
        if (Number.isFinite(next) && next !== current) {
          scroller.scrollTo({ xOffset: next, yOffset: 0, animation: false });
        }
      } catch (_) {}
    }));
  }

  private isWidePreviewTable(columns: number, inQuote: boolean): boolean {
    return !!this.previewLinkFocusScope && !this.streaming && columns >= 4 && !inQuote;
  }

  private setPreviewTableFocus(index: string, generation: number, focused: boolean): void {
    if (!this.mounted || generation !== this.previewLinkGeneration) { return; }
    const id = this.previewTableViewportId(index);
    if (id && focused) { this.focusedPreviewTable = id; }
    else if (this.focusedPreviewTable === id) { this.focusedPreviewTable = ''; }
  }

  private previewTableKey(event: KeyEvent, index: string, widths: number[], inQuote: boolean,
    generation: number): boolean {
    if (!this.mounted || generation !== this.previewLinkGeneration || !this.isWidePreviewTable(widths.length, inQuote) ||
      this.focusedPreviewTable !== this.previewTableViewportId(index) || this.focusedPreviewLink ||
      event.type !== KeyType.Down || (event.keyCode !== KeyCode.KEYCODE_DPAD_LEFT &&
        event.keyCode !== KeyCode.KEYCODE_DPAD_RIGHT) || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Shift']) === true) { return false; }
    const viewport = this.tableViewports.get(index);
    const scroller = this.previewTableScrollers.get(index);
    if (viewport === undefined || !Number.isFinite(viewport) || viewport <= 0 || scroller === undefined) { return false; }
    try {
      const delta = event.keyCode === KeyCode.KEYCODE_DPAD_LEFT ? -TABLE_KEYBOARD_SCROLL_STEP : TABLE_KEYBOARD_SCROLL_STEP;
      scroller.scrollBy(delta, 0);
      return true;
    } catch (_) { return false; }
  }

  private tableViewportChanged(index: string, area: Area): void {
    const width = Math.round(Number(area.width));
    if (width > 0 && width !== this.tableViewports.get(index)) {
      const next = new Map<string, number>(this.tableViewports);
      next.set(index, width);
      this.tableViewports = next;
    }
  }

  @Builder
  private markdownTable(table: MdTable, index: string, widths: number[], inQuote: boolean, generation: number) {
    if (this.isWidePreviewTable(widths.length, inQuote)) {
      Stack({ alignContent: Alignment.TopStart }) {
        // A sibling leaf keeps native Tab traversal into the Scroll children.
        Text('')
          .id(this.previewTableKeyboardId(index)).key(this.previewTableKeyboardId(index))
          .width(1).height(1).position({ x: 0, y: 0 })
          .focusable(true).focusOnTouch(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
          .focusBox({ strokeWidth: LengthMetrics.vp(0) })
          .onFocus((): void => { this.setPreviewTableFocus(index, generation, true); })
          .onBlur((): void => { this.setPreviewTableFocus(index, generation, false); })
          .onKeyPreIme((event: KeyEvent): boolean => this.previewTableKey(event, index, widths, inQuote, generation))
        Scroll(this.previewTableScroller(index)) { this.markdownTableContent(table, index, widths) }
          .width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
          .key('desktopMarkdownTable-' + index).id(this.previewTableViewportId(index))
          .outlineWidth(this.focusedPreviewTable === this.previewTableViewportId(index) ? 2 : 0)
          .outlineColor($r('app.color.desktop_surface_focus_ring'))
          .onAreaChange((_previous: Area, area: Area): void => { this.tableViewportChanged(index, area); })
      }.width('100%')
    } else {
      Scroll(this.previewTableScroller(index)) { this.markdownTableContent(table, index, widths) }
        .width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
        .key('desktopMarkdownTable-' + index).id(this.previewTableViewportId(index))
        .onAreaChange((_previous: Area, area: Area): void => { this.tableViewportChanged(index, area); })
    }
  }

  @Builder
  private markdownTableContent(table: MdTable, index: string, widths: number[]) {
    Column() {
      this.markdownTableRow(table.header, table.alignments, widths, 'desktopMarkdownTableHeader-' + index, true, index)
      ForEach(table.rows, (row: MdTableCell[], rowIndex: number): void => {
        this.markdownTableRow(row, table.alignments, widths, 'desktopMarkdownTableCell-' + index + '-' + rowIndex,
          false, index)
      }, (row: MdTableCell[], rowIndex: number): string => rowIndex + ':' + widths.join('/') + ':' +
        row.map((cell: MdTableCell): string => cell.text).join('\u0001'))
    }.alignItems(HorizontalAlign.Start)
  }

  @Builder
  private markdownTableRow(cells: MdTableCell[], alignments: MdTableAlignment[], widths: number[], prefix: string,
    header: boolean, tableIndex: string) {
    Row() {
      ForEach(cells, (cell: MdTableCell, col: number): void => {
        this.markdownTableCell(cell, alignments[col], widths[col], prefix + '-' + col, header,
          col === 0 ? 0 : TABLE_PAD_X, col === cells.length - 1 && !header ? 0 : TABLE_PAD_X, tableIndex)
      }, (cell: MdTableCell, col: number): string => col + ':' + widths[col] + ':' + alignments[col] + ':' + cell.text)
    }.alignItems(VerticalAlign.Center)
      // 行线 0.5vp（MarkdownText.module.css:263/273 th,td border-bottom:0.5px）；表头线色 border-l3（:263），正文 border-l2（:273）。
      .border({ width: { bottom: LengthMetrics.vp(0.5) },
        color: header ? $r('app.color.markdown_table_header_border') : $r('app.color.desktop_hairline_l2') })
  }

  @Builder
  private markdownTableCell(cell: MdTableCell, alignment: MdTableAlignment, width: number, key: string, header: boolean,
    left: number, right: number, tableIndex: string) {
    if (this.hasMarkdownImages(cell.spans) || this.hasMath(cell.spans)) {
      Column() {
        this.markdownMedia(cell.spans, header ? FontWeight.Medium : FontWeight.Normal, this.tableFontSize(), key,
          this.tableAlignment(alignment), true)
      }.key(key).width(width).padding({ left: left, right: right, top: TABLE_PAD_Y, bottom: TABLE_PAD_Y })
    } else if (this.canFocusPreviewLinks(cell.spans)) {
      this.markdownTableCellWithPreviewLinks(cell, alignment, width, key, header, left, right, tableIndex,
        this.previewLinkGeneration)
    } else {
      this.markdownTableCellText(cell, alignment, width, key, header, left, right, false)
    }
  }

  @Builder
  private markdownTableCellWithPreviewLinks(cell: MdTableCell, alignment: MdTableAlignment, width: number, key: string,
    header: boolean, left: number, right: number, tableIndex: string, generation: number) {
    Stack({ alignContent: Alignment.TopStart }) {
      this.markdownTableCellText(cell, alignment, width, key, header, left, right, true)
      ForEach(this.previewLinkAreas?.get(key) ?? [], (link: MarkdownPreviewLinkArea): void => {
        this.PreviewLinkTarget(markdownPreviewLinkId(this.previewLinkFocusScope, key, link.span), key, link.span,
          generation, { table: tableIndex, left: left, top: TABLE_PAD_Y })
      }, (link: MarkdownPreviewLinkArea): string => markdownPreviewLinkId(this.previewLinkFocusScope, key, link.span))
    }.width(width)
      .onAppear((): void => { this.schedulePreviewLinkLayout(cell.spans, key, generation); })
      .onAreaChange((_old: Area, _next: Area): void => { this.schedulePreviewLinkLayout(cell.spans, key, generation); })
      .onDisAppear((): void => { this.removePreviewLinkRow(cell.spans, key, generation); })
  }

  @Builder
  private markdownTableCellText(cell: MdTableCell, alignment: MdTableAlignment, width: number, key: string, header: boolean,
    left: number, right: number, focusLinks: boolean) {
    Text(undefined, focusLinks ? this.quoteOptions(key, true) : this.blockTextOptions(key, cell.spans)) {
      this.inlineSpans(cell.spans, header ? FontWeight.Medium : FontWeight.Normal, this.tableFontSize(), true, key)
    }.key(key).width(width).constraintSize({ minHeight: this.tableFontSize() + TABLE_PAD_Y * 2 })
      .padding({ left: left, right: right, top: TABLE_PAD_Y, bottom: TABLE_PAD_Y })
      .textAlign(this.tableAlignment(alignment)).fontSize(this.tableFontSize())
      .lineHeight(this.tableLineHeight()).fontColor(this.bodyColor())
      .copyOption(cell.spans.length === 0 ? CopyOptions.None : CopyOptions.LocalDevice)
      .editMenuOptions(this.richInlineMenu(cell.spans, key))
      .onTextSelectionChange((start: number, end: number): void =>
        this.rememberMentionSelection(key, cell.spans, start, end))
      .onMouse((event: MouseEvent): void => this.fileMentionMouse(event, cell.spans, key, left, TABLE_PAD_Y))
      .priorityGesture(LongPressGesture({ duration: 420 }).tag(FILE_MENTION_GESTURE)
        .onAction((event: GestureEvent): void => this.fileMentionTouch(event, cell.spans, key, left, TABLE_PAD_Y)))
      .onGestureJudgeBegin((info: GestureInfo, event: BaseGestureEvent): GestureJudgeResult =>
        this.mentionGesture(info, event, cell.spans, key, left, TABLE_PAD_Y))
      .bindContextMenu(this.mentionMenu?.key === key, this.MentionMenu(), this.mentionMenuOptions(key))
  }

  /**
   * 围栏代码块。
   *
   * 【未闭合时给出光标（`closed === false`）】流式生成时围栏常常还没收尾。
   * 这里不改变样式（避免"闭合那一刻画面跳一下"），只在末尾加一个光标——
   * 与正文的流式光标是同一个约定。
   */
  @Builder
  codeBlock(b: MdBlock, index: string) {
    Column() {
      if (b.text.length > 0) { this.codeToolbar(b, index) }
      if (this.unwrappedCode.has(index)) {
        Scroll() {
          this.codeContent(b, index, false)
        }.key('desktopMarkdownCodeUnwrapped-' + index).width('100%')
        .fadingEdge(true)
          .scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).align(Alignment.TopStart)
      } else {
        this.codeContent(b, index, true)
      }
    }
    .key('desktopMarkdownCodeBlock-' + index).width('100%').alignItems(HorizontalAlign.Start)
    // 圆角 16（CodeBlock.module.css:6,17 --dsl-code-block-border-radius:--dsw-radius-lg）；底色 markdown-code-block（:11,16）。
    .borderRadius(Radius.L)
    .backgroundColor($r('app.color.markdown_code_block_fill'))
    // 整块无外描边（CodeBlock.module.css:4-18 .block 只有 background + border-radius）。
    .onVisibleAreaChange([0], (visible: boolean): void => {
      if (visible) { this.highlightCode(b, index); }
    })
  }

  private codeSource(block: MdBlock): string {
    return block.text.endsWith('\n') ? block.text.slice(0, -1) : block.text;
  }

  private readDarkCode(): boolean {
    if (this.formulaAppearance === 'dark') { return true; }
    if (this.formulaAppearance === 'light') { return false; }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) { return false; }
  }

  private resetCodeHighlights(): void {
    this.codeRequests.forEach((request: MarkdownCodeRequest): void => { request.highlighter.reset(); });
    this.codeRequests.clear();
    this.diffRequests.forEach((request: MarkdownDiffRequest): void => {
      request.sides.forEach((side: DesktopMarkdownCodeHighlighter): void => { side.reset(); });
    });
    this.diffRequests.clear();
    this.codeHighlights = undefined;
    if (this.diffLayouts !== undefined) { this.diffLayouts = undefined; }
    this.highlightedMarkdown = '';
  }

  private highlightCode(block: MdBlock, index: string): void {
    const language = block.lang;
    const source = this.codeSource(block);
    if (desktopMarkdownDiffFence(language)) { this.highlightDiff(block, index, source); return; }
    if (!this.mounted || !source || !supportsDesktopMarkdownCodeLanguage(language)) { return; }
    const previous = this.codeRequests.get(index);
    if (previous?.source === source && previous.language === language) { return; }
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    if (manager === undefined) { return; }
    if (this.codeRequests.size === 0) { this.darkCode = this.readDarkCode(); }
    const request: MarkdownCodeRequest = { source: source, language: language,
      highlighter: previous?.highlighter ?? createDesktopMarkdownCodeHighlighter(
        (path: string): Promise<Uint8Array> => manager.getRawFileContent(path)) };
    this.codeRequests.set(index, request);
    this.highlightedMarkdown = this.text;
    request.highlighter.update(source, language).then((lines: DesktopMarkdownCodeToken[][] | undefined): void => {
      if (!this.mounted || this.codeRequests.get(index) !== request) { return; }
      if (lines === undefined) {
        this.codeRequests.delete(index);
        request.highlighter.reset();
        return;
      }
      const highlights = new Map<string, MarkdownCodeHighlight>(this.codeHighlights);
      highlights.set(index, { source: source, language: language, lines: lines });
      this.codeHighlights = highlights;
    }).catch((): void => {});
  }

  private diffModel(block: MdBlock): DesktopMarkdownDiff {
    const cached = this.diffModels.get(block);
    if (cached !== undefined) { return cached; }
    const parsed = parseDesktopMarkdownDiff(this.codeSource(block));
    this.diffModels.set(block, parsed);
    return parsed;
  }

  private highlightDiff(block: MdBlock, index: string, source: string): void {
    const previous = this.diffRequests.get(index);
    if (!this.mounted || !source || previous?.source === source) { return; }
    const model = this.diffModel(block);
    const groups = desktopMarkdownDiffGroups(model);
    if (groups.length === 0) { return; }
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    if (manager === undefined) { return; }
    if (this.codeRequests.size === 0 && this.diffRequests.size === 0) { this.darkCode = this.readDarkCode(); }
    const request: MarkdownDiffRequest = { source: source, sides: new Map<string, DesktopMarkdownCodeHighlighter>() };
    const waiting: Promise<MarkdownDiffHighlight>[] = [];
    for (const group of groups) {
      const side = previous?.sides.get(group.key) ?? createDesktopMarkdownCodeHighlighter(
        (path: string): Promise<Uint8Array> => manager.getRawFileContent(path));
      request.sides.set(group.key, side);
      waiting.push(side.update(group.source, group.language).then((lines: DesktopMarkdownCodeToken[][] | undefined): MarkdownDiffHighlight => {
        return { group: group, lines: lines };
      }).catch((): MarkdownDiffHighlight => { return { group: group }; }));
    }
    previous?.sides.forEach((side: DesktopMarkdownCodeHighlighter, key: string): void => {
      if (!request.sides.has(key)) { side.reset(); }
    });
    this.diffRequests.set(index, request);
    this.highlightedMarkdown = this.text;
    Promise.all(waiting).then((results: MarkdownDiffHighlight[]): void => {
      if (!this.mounted || this.diffRequests.get(index) !== request) { return; }
      const lines: DesktopMarkdownCodeToken[][] = model.rows.map((): DesktopMarkdownCodeToken[] => []);
      for (const result of results) {
        if (result.lines === undefined) { continue; }
        for (let position = 0; position < result.group.rows.length; position++) {
          const row = result.group.rows[position];
          if (result.group.old || model.rows[row].kind === DesktopMarkdownDiffKind.ADD) {
            lines[row] = result.lines[position] ?? [];
          }
        }
      }
      const highlights = new Map<string, MarkdownCodeHighlight>(this.codeHighlights);
      highlights.set(index, { source: source, language: block.lang, lines: lines });
      this.codeHighlights = highlights;
    }).catch((): void => {});
  }

  private plainCodeToken(text: string): DesktopMarkdownCodeToken {
    return { text: text, light: '', dark: '', fontStyle: 0 };
  }

  private codeSpans(block: MdBlock, index: string): DesktopMarkdownCodeToken[] {
    const source = this.codeSource(block);
    const stored = this.codeHighlights?.get(index);
    const spans: DesktopMarkdownCodeToken[] = [];
    let plainFrom = 0;
    if (stored !== undefined && stored.language === block.lang && source.startsWith(stored.source)) {
      // An unfinished line can change scope on the next delta. Keep colors only for completed lines while waiting.
      const full = source === stored.source;
      const count = full ? stored.lines.length : stored.lines.length - 1;
      for (let line = 0; line < count; line++) {
        for (const token of stored.lines[line]) { spans.push(token); }
        if (!full || line + 1 < count) { spans.push(this.plainCodeToken('\n')); }
      }
      plainFrom = full ? source.length : stored.source.lastIndexOf('\n') + 1;
    }
    if (plainFrom < source.length) { spans.push(this.plainCodeToken(source.slice(plainFrom))); }
    if (this.streaming && !block.closed) { spans.push(this.plainCodeToken(' ▌')); }
    return spans;
  }

  private codeTokenColor(token: DesktopMarkdownCodeToken): ResourceColor {
    const color = this.darkCode ? token.dark : token.light;
    return color || this.bodyColor();
  }

  private toggleCodeWrap(index: string): void {
    const next = new Set<string>(this.unwrappedCode);
    if (next.has(index)) { next.delete(index); }
    else { next.add(index); }
    this.unwrappedCode = next;
  }

  private async copyCode(block: MdBlock, index: string): Promise<void> {
    const source = this.codeSource(block);
    const version = this.codeOwnerVersion;
    if (!source || this.copiedCode.has(index) || !(await copyText(source)) || !this.mounted ||
      version !== this.codeOwnerVersion) { return; }
    const copied = new Set<string>(this.copiedCode);
    copied.add(index);
    this.copiedCode = copied;
    const previous = this.codeCopyTimers.get(index);
    if (previous !== undefined) { clearTimeout(previous); }
    this.codeCopyTimers.set(index, setTimeout((): void => {
      this.codeCopyTimers.delete(index);
      const remaining = new Set<string>(this.copiedCode);
      remaining.delete(index);
      this.copiedCode = remaining;
    }, 1000));
  }

  private copyCodeLabel(index: string): Resource {
    return this.copiedCode.has(index) ? $r('app.string.desktop_markdown_code_copied') :
      $r('app.string.desktop_markdown_code_copy');
  }

  /** 代码块语言标签：取 info string 首个语言词（同 render.tsx `/^[\w-]+/` 与 ChatView 小写化），仅支持高亮时显示，否则 codeLabel（CodeToolbar.tsx:44）。 */
  private codeLanguageLabel(lang: string): ResourceStr {
    const normalized = lang.trimStart().toLowerCase();
    let end = 0;
    while (end < normalized.length) {
      const code = normalized.charCodeAt(end);
      const word = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95 || code === 45;
      if (!word) { break; }
      end++;
    }
    const language = normalized.substring(0, end);
    return supportsDesktopMarkdownCodeLanguage(language) ? language : $r('app.string.desktop_markdown_code_label');
  }

  @Builder
  private codeToolbar(block: MdBlock, index: string) {
    // 头部标题区与动作组间距 12（CodeCard.module.css:14 .header gap），动作组内 4（:43-48 .actions gap）。
    Row({ space: Sp.M }) {
      Text(this.codeLanguageLabel(block.lang))
        // 头部字号 11/18 等宽（CodeCard.module.css:20 .header font 11px/18px、:30-34 .language 用 code family / label-tertiary）。
        .fontSize(CODE_HEADER_SIZE + this.codeDelta())
        .lineHeight(CODE_HEADER_LINE_HEIGHT + this.codeDelta())
        .fontFamily(this.typography?.codeFamily ?? this.codeFamily)
        .fontColor($r('app.color.desktop_surface_label_tertiary')).copyOption(CopyOptions.None)
        .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      Row({ space: CODE_ACTION_GAP }) {
        MarkdownCodeActionButton({
          icon: this.unwrappedCode.has(index) ? $r('app.media.dsh_file_preview_wrap') :
            $r('app.media.dsh_file_preview_nowrap'),
          label: $r('app.string.desktop_markdown_code_wrap'),
          tip: this.unwrappedCode.has(index) ? $r('app.string.desktop_markdown_code_wrap') :
            $r('app.string.desktop_markdown_code_unwrap'),
          selected: !this.unwrappedCode.has(index),
          actionKey: 'desktopMarkdownCodeWrap-' + index,
          onAction: (): void => { this.toggleCodeWrap(index); }
        })
        MarkdownCodeActionButton({
          icon: this.copiedCode.has(index) ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'),
          label: this.copyCodeLabel(index),
          tip: this.copyCodeLabel(index),
          actionKey: 'desktopMarkdownCodeCopy-' + index,
          onAction: (): void => { this.copyCode(block, index); }
        })
      }
    }.width('100%')
    // 头部自持内距 10/18/8/22（CodeCard.module.css:15 .header padding）；diff 只改正文行内距 16，不改头部。
    .padding({ top: CODE_HEADER_PAD_TOP, bottom: CODE_HEADER_PAD_BOTTOM,
      left: CODE_HEADER_PAD_LEFT, right: CODE_HEADER_PAD_RIGHT })
  }

  private diffColor(kind: DesktopMarkdownDiffKind): Resource {
    switch (kind) {
      case DesktopMarkdownDiffKind.ADD: return $r('app.color.desktop_markdown_diff_add_marker');
      case DesktopMarkdownDiffKind.DELETE: return $r('app.color.desktop_markdown_diff_delete_marker');
      case DesktopMarkdownDiffKind.META: return $r('app.color.desktop_markdown_diff_meta');
      default: return $r('app.color.desktop_markdown_diff_secondary');
    }
  }

  private diffTokens(block: MdBlock, index: string, row: number): DesktopMarkdownCodeToken[] {
    const highlight = this.codeHighlights?.get(index);
    if (highlight === undefined || highlight.language !== block.lang || highlight.source !== this.codeSource(block)) { return []; }
    return highlight.lines[row] ?? [];
  }

  private diffBands(block: MdBlock, index: string, wrapped: boolean): MarkdownDiffBand[] {
    const layout = this.diffLayouts?.get(index);
    return layout?.source === this.codeSource(block) && layout.wrapped === wrapped ? layout.bands : [];
  }

  private measureDiff(block: MdBlock, index: string, wrapped: boolean): void {
    const controller = this.quoteOptions(index, true)?.controller;
    if (!this.mounted || controller === undefined) { return; }
    const source = this.codeSource(block);
    const bands: MarkdownDiffBand[] = [];
    try {
      const ui = this.getUIContext();
      const layout = controller.getLayoutManager();
      const rows = this.diffModel(block).rows;
      for (let row = 0; row < rows.length; row++) {
        const item = rows[row];
        if (item.kind !== DesktopMarkdownDiffKind.ADD && item.kind !== DesktopMarkdownDiffKind.DELETE) { continue; }
        const rects = layout.getRectsForRange({ start: item.start, end: item.start + item.raw.length },
          text.RectWidthStyle.TIGHT, text.RectHeightStyle.MAX);
        let top = Number.POSITIVE_INFINITY;
        let bottom = 0;
        for (const box of rects) { top = Math.min(top, box.rect.top); bottom = Math.max(bottom, box.rect.bottom); }
        if (bottom > top) {
          bands.push({ row: row, kind: item.kind, top: ui.px2vp(top), height: ui.px2vp(bottom - top) });
        }
      }
    } catch (_) { return; }
    const old = this.diffLayouts?.get(index);
    if (old?.source === source && old.wrapped === wrapped && JSON.stringify(old.bands) === JSON.stringify(bands)) { return; }
    const views = new Map<string, MarkdownDiffLayout>(this.diffLayouts);
    views.set(index, { source: source, wrapped: wrapped, bands: bands });
    this.diffLayouts = views;
    this.highlightedMarkdown = this.text;
  }

  @Builder
  private codeContent(block: MdBlock, index: string, wrapped: boolean) {
    if (desktopMarkdownDiffFence(block.lang)) { this.diffCodeBody(block, index, wrapped) }
    else { this.codeText(block, index, wrapped) }
  }

  @Builder
  private diffCodeBody(block: MdBlock, index: string, wrapped: boolean) {
    Stack({ alignContent: Alignment.TopStart }) {
      ForEach(this.diffBands(block, index, wrapped), (band: MarkdownDiffBand): void => {
        Row() {
          Row().width(3).height('100%').backgroundColor(this.diffColor(band.kind))
        }.width('100%').height(band.height).position({ x: 0, y: band.top })
          .backgroundColor(band.kind === DesktopMarkdownDiffKind.ADD ?
            $r('app.color.desktop_markdown_diff_add_background') : $r('app.color.desktop_markdown_diff_delete_background'))
          .key('desktopMarkdownDiffRow-' + index + '-' + band.row)
          .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
      }, (band: MarkdownDiffBand): string => `${band.row}:${band.kind}:${band.top}:${band.height}`)
      Text(undefined, this.quoteOptions(index, true)) {
        ForEach(this.diffModel(block).rows, (row: DesktopMarkdownDiffRow, position: number): void => {
          if (position > 0) { Span('\n') }
          if (row.kind === DesktopMarkdownDiffKind.META || row.kind === DesktopMarkdownDiffKind.HUNK) {
            Span(row.raw).fontColor(this.diffColor(row.kind))
          } else {
            if (row.marker) {
              Span(row.marker).fontColor(this.diffColor(row.kind)).letterSpacing((this.typography?.codeSize ?? Fs.SECONDARY) * 0.60)
            }
            if (this.diffTokens(block, index, position).length > 0) {
              ForEach(this.diffTokens(block, index, position), (token: DesktopMarkdownCodeToken): void => {
                Span(token.text).fontColor(this.codeTokenColor(token))
              }, (token: DesktopMarkdownCodeToken, part: number): string => `${part}:${token.light}:${token.dark}:${token.text}`)
            } else {
              Span(row.body).fontColor(row.kind === DesktopMarkdownDiffKind.CONTEXT ? this.diffColor(row.kind) : this.bodyColor())
            }
          }
        }, (row: DesktopMarkdownDiffRow, position: number): string => `${position}:${row.kind}:${row.raw}`)
        if (this.streaming && !block.closed) { Span(' ▌') }
      }.key('desktopMarkdownDiffBody-' + index).fontSize(this.typography?.codeSize ?? Fs.SECONDARY)
        .fontFamily(this.typography?.codeFamily ?? this.codeFamily).fontColor(this.bodyColor())
        .width(wrapped ? '100%' : undefined)
        // diff 围栏内距 8/0/16/0（CodeBlock.module.css:149-151 .diffFence pre padding:8px 0 16px），行内距由 .diffLine 16 承担。
        .padding({ top: Sp.S, bottom: Sp.L, left: Sp.L, right: Sp.L })
        .textAlign(TextAlign.Start).copyOption(CopyOptions.LocalDevice).editMenuOptions(this.quoteMenu(block, this.quoteOwner, index))
        .onAreaChange((_old: Area, _next: Area): void => { this.measureDiff(block, index, wrapped); })
        .onAppear((): void => {
          this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => { this.measureDiff(block, index, wrapped); }));
        })
    }.width(wrapped ? '100%' : undefined)
  }

  @Builder
  private codeText(block: MdBlock, index: string, wrapped: boolean) {
    Text(undefined, this.blockTextOptions(index)) {
      ForEach(this.codeSpans(block, index), (token: DesktopMarkdownCodeToken): void => {
        Span(token.text).fontColor(this.codeTokenColor(token))
          .fontStyle((token.fontStyle & 1) !== 0 ? FontStyle.Italic : FontStyle.Normal)
          .fontWeight((token.fontStyle & 2) !== 0 ? FontWeight.Bold : FontWeight.Normal)
          .decoration({ type: (token.fontStyle & 4) !== 0 ? TextDecorationType.Underline :
            (token.fontStyle & 8) !== 0 ? TextDecorationType.LineThrough : TextDecorationType.None })
      }, (token: DesktopMarkdownCodeToken, position: number): string =>
        `${position}:${token.light}:${token.dark}:${token.fontStyle}:${token.text}`)
    }.fontSize(this.typography?.codeSize ?? Fs.SECONDARY)
      .fontFamily(this.typography?.codeFamily ?? this.codeFamily)
      .fontColor(this.bodyColor()).width(wrapped ? '100%' : undefined)
      // wrap 态按 CodeCard 卡片分支：CodeBlock.module.css:85 pre-wrap + CodeCard.module.css:108-109 normal / overflow-wrap:anywhere。
      .wordBreak(wrapped ? WordBreak.BREAK_WORD : WordBreak.NORMAL)
      // 正文内距：CodeCard.module.css:107-109 `padding: 6px 22px 20px`。
      .padding({ top: CODE_BODY_PAD_TOP, bottom: CODE_BODY_PAD_BOTTOM, left: CODE_BODY_PAD_X, right: CODE_BODY_PAD_X })
      .textAlign(TextAlign.Start).copyOption(CopyOptions.LocalDevice)
      .editMenuOptions(this.quoteMenu(block, this.quoteOwner, index))
  }

  /**
   * 列表项内的子块：间距不能靠 Column 的 space 一刀切——WebUI 只给列表项之间 6px，
   * 嵌套列表距父项内容 4px，其余子块仍是 8px，所以改成逐子块的上边距。
   */
  @Builder
  private listItemBlocks(blocks: MdBlock[], containerPath: string, inQuote: boolean) {
    ForEach(blocks, (child: MdBlock, row: number): void => {
      Column() {
        // 父块是列表项、子块是有序列表：marker 内嵌（MarkdownText.module.css:131-138）。
        this.blockView(child, this.blockPath(containerPath, row), inQuote,
          child.kind === MdBlockKind.LIST_ITEM && child.ordered)
      }.width('100%').alignItems(HorizontalAlign.Start)
        .margin({ top: this.listItemGap(blocks, row) })
    }, (child: MdBlock, row: number): string => this.blockKey(child, row, containerPath))
  }

  private listItemGap(blocks: MdBlock[], row: number): number {
    if (row <= 0) { return 0; }
    if (blocks[row].kind === MdBlockKind.LIST_ITEM) {
      // 连续列表项之间 6px（MarkdownText.module.css:118）；compact 2px（:372-374）。
      if (blocks[row - 1].kind === MdBlockKind.LIST_ITEM) { return this.compact ? 2 : 6; }
      // 父项内容与嵌套列表之间 4px（MarkdownText.module.css:122）；compact 4px（:376-378）。
      return COMPACT_BLOCK_GAP;
    }
    // compact 子块 4px（MarkdownText.module.css:368-370）；否则 8px（li > p margin 8px 0，:140-142）。
    return this.compact ? COMPACT_BLOCK_GAP : Sp.S;
  }

  /** 列表项：标记 + 内容（标记固定宽度，多行内容左对齐成一列）；嵌套 ordered 列表的 marker 内嵌。 */
  @Builder
  listRow(b: MdBlock, index: string, inQuote: boolean, inlineMarker: boolean = false) {
    // 正文起点 18px：marker 槽 18 + 零间距（MarkdownText.module.css:112-115 ul,ol{padding-left:18px}）。
    Row() {
      if (inlineMarker) {
        // 嵌套 ol：marker 内嵌（list-style-position:inside、padding-left:0，MarkdownText.module.css:131-138），
        // 序号取自然宽并左对齐，续行不再多占 18 的槽位。
        Text(b.marker)
          .fontSize(this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.BODY)
          .fontFamily(this.typography?.textFamily ?? '')
          .fontColor(this.compact ? this.bodyColor() : SemanticColor.TEXT_SECONDARY)
          .lineHeight(this.inlineLineHeight(this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.BODY))
          .textAlign(TextAlign.Start)
          .copyOption(CopyOptions.None)
      } else {
        Text(b.marker)
          .fontSize(this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.BODY)
          .fontFamily(this.typography?.textFamily ?? '')
          // marker 色 label-secondary（MarkdownText.module.css:125-128 li::marker{color:label-secondary}）；compact 继承（:380-383）。
          .fontColor(this.compact ? this.bodyColor() : SemanticColor.TEXT_SECONDARY)
          // marker 行高 24px 与正文对齐（MarkdownText.module.css:126 li::marker{line-height:24px}）。
          .lineHeight(this.inlineLineHeight(this.compact ? this.compactTextSize() : this.typography?.textSize ?? Fs.BODY))
          .textAlign(TextAlign.End)
          .width(LIST_MARKER_SLOT)
          .copyOption(CopyOptions.None)
      }
      Column() {
        if (b.children !== undefined) { this.listItemBlocks(b.children, index, inQuote) }
        else { this.inlineOrMedia(b, FontWeight.Normal, index) }
      }
      .layoutWeight(1)
    }
    .key('desktopMarkdownList-' + index)
    .width('100%')
    .alignItems(VerticalAlign.Top)
  }

  /** 引用：左侧 2px label-caption 竖条 + 内容继承正文语气（MarkdownText.module.css:161-165） */
  @Builder
  quoteBlock(b: MdBlock, index: string) {
    if (b.children !== undefined) {
      Column({ space: this.compact ? COMPACT_BLOCK_GAP : Sp.L }) {
        this.contentBlocks(b.children, index, true)
      }.key('desktopMarkdownQuote-' + index).width('100%').alignItems(HorizontalAlign.Start)
        // 竖线 2px、色 label-caption、左内距 14px（MarkdownText.module.css:161-165）；compact 8px（:385-387）。
        .padding({ left: this.compact ? Sp.S : QUOTE_PAD_LEFT })
        .border({ width: { left: QUOTE_BAR_WIDTH }, color: $r('app.color.markdown_quote_bar') })
    } else {
      // 单段：竖条 2px + 14px 间距 = 16px，与多段路径的 border 2 + padding 14 同宽（MarkdownText.module.css:161-165）。
      Row({ space: this.compact ? Sp.S : QUOTE_PAD_LEFT }) {
        Column()
          .width(QUOTE_BAR_WIDTH)
          .height('100%')
          .backgroundColor($r('app.color.markdown_quote_bar'))
        Column() {
          if (this.hasMarkdownImages(b.spans) || this.hasMath(b.spans)) {
            this.markdownMedia(b.spans, FontWeight.Normal, this.quoteTextSize(), index, TextAlign.Start)
          } else if (b.spans.some((span: MdSpan): boolean =>
            span.code && (this.inlineLink(span).length > 0 || this.inlinePreviewPath(span, '').length > 0))) {
            this.proseRun(b.spans, FontWeight.Normal, this.quoteTextSize(), index, TextAlign.Start)
          } else {
            Text(this.spansText(b.spans), this.blockTextOptions(index))
              .fontSize(this.quoteTextSize())
              .fontFamily(this.typography?.textFamily ?? '')
              // 引用正文继承 label-primary（MarkdownText.module.css:9 .markdown{color:label-primary}），语气由 muted/compact 决定。
              .fontColor(this.bodyColor())
              .width('100%')
              // 单段引用行高随正文（MarkdownText.module.css:8 --dsw-font-markdown-base 14/24）。
              .lineHeight(this.inlineLineHeight(this.quoteTextSize()))
              .textAlign(TextAlign.Start)
              .copyOption(CopyOptions.LocalDevice)
              .editMenuOptions(this.quoteMenu(b, this.quoteOwner, index))
          }
        }
        .layoutWeight(1)
      }
      .key('desktopMarkdownQuote-' + index)
      .width('100%')
      .alignItems(VerticalAlign.Top)
    }
  }

  /** 片段拼成纯文本（引用块按整段渲染：引用里再分行会显得碎） */
  private spansText(spans: MdSpan[]): string {
    return spansTextOf(spans);
  }

  private blockTextOptions(index: string, spans?: MdSpan[]): TextOptions | undefined {
    return this.quoteOptions(index, spans?.some((span: MdSpan): boolean => span.image !== undefined ||
      (this.replyFileMentions !== undefined && this.inlinePreviewPath(span, this.inlineLink(span)).length > 0)) === true);
  }

  private quoteOptions(key: string, mention: boolean = false): TextOptions | undefined {
    if (!mention && (this.crossBlockSelection || this.quoteSourceKey.length === 0)) { return undefined; }
    const existing = this.quoteTextOptions.get(key);
    if (existing !== undefined) { return existing; }
    const options: TextOptions = { controller: new TextController() };
    this.quoteTextOptions.set(key, options);
    return options;
  }

  private quoteMenu(block: MdBlock, owner: string, index: string): EditMenuOptions {
    return this.textQuoteMenu((): string => block.kind === MdBlockKind.CODE ? this.codeSource(block) : this.spansText(block.spans),
      owner, index);
  }

  private textQuoteMenu(readText: () => string, owner: string, key: string,
    projectRange?: (range: TextRange) => string): EditMenuOptions {
    const controller = this.quoteOptions(key)?.controller;
    return desktopTranscriptQuoteMenu(readText,
      (): boolean => this.mayQuote(owner),
      (excerpt: string): boolean => this.onQuote?.(owner, excerpt) ?? false,
      (): void => { if (controller !== undefined) { clearDesktopTranscriptTextSelection(controller); } }, projectRange);
  }

  private mayQuote(owner: string): boolean {
    return this.mounted && owner.length > 0 && owner === this.quoteOwner && this.onQuote !== undefined &&
      this.canQuote?.(owner) === true;
  }

  private crossBlockQuoteMenu(owner: string): SelectionContainerEditMenuOptions {
    return {
      onCreateMenu: (items: TextMenuItem[]): TextMenuItem[] =>
        desktopTranscriptQuoteMenuItems(items, this.crossBlockSelection && this.mayQuote(owner)),
      onMenuItemClick: (item: TextMenuItem, selected: string): boolean => {
        if (!isDesktopTranscriptQuoteMenuItem(item)) { return false; }
        const excerpt = this.selectedWithoutMentionGlyphs(selected).trim();
        if (this.crossBlockSelection && this.mayQuote(owner) && excerpt.length > 0 &&
          this.onQuote?.(owner, excerpt) === true) {
          this.quoteSelectionActive = false;
          this.selectionController?.clearTextSelection();
        }
        return true;
      }
    };
  }

  /**
   * 打开链接。
   *
   * 【为什么失败要说话】点链接的意图是"去看那个页面"；打不开却毫无反应，
   * 用户只会以为是应用卡了。这里用 hilog 留痕（端侧没有 toast 通道，见 `platform/notify` 的说明），
   * 不伪造成功。
   */
  private openLink(href: string): void {
    if (this.localOnly) { return; }
    if (this.streaming && !desktopInlineCodeHttpUrl(href.trim())) { return; }
    if (this.onLink !== undefined) {
      this.onLink(href);
      return;
    }
    openExternalUrl(href).then((ok: boolean) => {
      if (!ok) {
        hilog.warn(DOMAIN, TAG, 'open link failed');
      }
    }).catch((e: Object) => {
      hilog.warn(DOMAIN, TAG, 'open link threw: %{public}s', (e as Error).message);
    });
  }

  /** 无障碍/复制的降级文本（去掉标记，只留内容） */
  plainText(): string {
    return plainTextOf(this.blocks);
  }
}
