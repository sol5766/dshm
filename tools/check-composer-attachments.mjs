#!/usr/bin/env node
// Offline contract for receipt-backed composer attachments, not a device screenshot.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8').replace(/\r\n/g, '\n');
const base = 'entry/src/main/ets/desktop/';
const pane = read(base + 'DesktopConversationPane.ets');
const cards = read(base + 'DesktopAttachments.ets');
const queue = read(base + 'DesktopPromptQueue.ets');
const draftEditor = read(base + 'DesktopDraftEditor.ets');
const version = JSON.parse(read('hostcore/core-recipe.json')).coreVersion;
const core = 'dist/core/work/dsh-core-' + version + '/node_modules/@deepseek-ai/dsh-client-ui-';
const composer = pane.slice(pane.indexOf('  private Composer(inTabBar:'), pane.indexOf('    .clip(inTabBar)', pane.indexOf('  private Composer(inTabBar:')));
const card = cards.slice(cards.indexOf('export struct DesktopDraftAttachmentCard'), cards.indexOf('export struct DesktopAttachmentViewer'));
const thumbnail = cards.slice(cards.indexOf('export struct DesktopAttachmentThumbnail'), cards.indexOf('const FILE_META_LINE'));

function contract(input, body) {
  assert.match(input, /Column\(\) \{\s*if \(this.attachments.length > 0\) \{\s*Column\(\) \{\s*DesktopDraftAttachmentRail/);
  assert.ok(input.includes(".padding({ left: 10, right: 10, top: 2 }).margin({ bottom: 6 })"));
  assert.match(input, /takeComposerSeatRect\('conversation.input.attachments', area\);\s*}\)\s*}\s*Stack\(\{ alignContent: Alignment.TopStart/);
  assert.ok(input.includes(".visibility(this.composerSeatReady('conversation.input.attachments') ? Visibility.Hidden : Visibility.Visible)"));
  assert.match(input, /\.width\('100%'\)\.margin\(\{ bottom: 12 \}\)\s*Flex\(\{ wrap: this.composerControlWrap/);
  assert.match(input, /\.height\(this.composerDockExtent\(\)\)\s*\.margin\(\{ top: 12 \}\)/);
  assert.ok(input.includes('.systemMaterial(inTabBar ? this.composerSystemMaterial : undefined)'));
  assert.ok(input.includes("this.sessionId + ':' + item.receiptId"));
  assert.ok(input.includes('dark: this.sessionPanelDark()'), 'rail receives appearance for its elevation ring');
  for (const marker of [
    '.width(240).height(64).padding({ left: 12, right: 12 })',
    '.width(28).height(28)', 'Row({ space: 10 })', 'DESKTOP_RADIUS_LG',
    'DESKTOP_TYPE_BODY', 'DESKTOP_TYPE_TABLE_LINE', 'DESKTOP_TYPE_SMALL', 'FILE_META_LINE',
    'desktop_surface_label_primary', 'desktop_surface_label_tertiary', 'desktop_hairline_l2',
    'desktop_surface_layer2', 'desktop_surface_hover_solid', '.width(18).height(18)',
    'dsh_dock_close_fill', '.width(12).height(12)', 'desktop_attachment_remove_fill', 'desktop_attachment_remove_ink',
    'this.picture === undefined ? 6 : 4', '!this.hovered && !this.focused',
    '.backgroundColor($r(\'app.color.desktop_attachment_remove_fill\')).hoverEffect(HoverEffect.None)',
    '.focusBox(outlineFocusBox())',
    'motionDuration(200', '.enabled(!this.busy)', 'this.onRemove(this.receiptId)',
    'this.focused = true', 'this.focused = false', ".scrollBar(BarState.Off)",
    'maxEdge: 64', "messageGallery: 'tile'", 'onOpen: this.onOpen'
  ]) assert.ok(body.includes(marker), marker);
}

function contractThumbnail(input) {
  assert.ok(!input.includes('Text(this.thumbnailStatus()'), 'failed and pending states drop the text label');
  const glyph = input.slice(input.indexOf('private FailureGlyph('), input.indexOf('\n  }', input.indexOf('private FailureGlyph(')));
  assert.match(glyph, /Image\(\$r\('app\.media\.dsh_browser_refresh_outline'\)\)/);
  assert.match(glyph, /\.width\(16\)\.height\(16\)/);
  assert.match(glyph, /\.colorFilter\(\$r\('app\.color\.desktop_state_error_primary'\)\)/);
  assert.match(glyph, /\.accessibilityLevel\('no'\)/);
  assert.ok(input.includes('.opacity(this.thumbnailFailed ? 0.4 : 1)'), 'the failed picture dims to 0.4');
  // ComposerAttachments.module.css .thumbnail 没有 hover 视觉；草稿 tile 的 focus-visible 无 outline-offset（0），
  // ArkUI Auto 会叠系统高亮、desktopFocusBox 会把 2px 环压进 64vp 缩略图内缘。
  assert.ok(input.includes(".focusBox(this.draftStroke !== undefined ? outlineFocusBox() : desktopFocusBox())"),
    'draft tile focus ring uses outline offset 0 while message frames keep the shared ring');
  assert.ok(input.includes('.onClick((): void => { this.activate(); }).hoverEffect(HoverEffect.None)'),
    'thumbnail suppresses ArkUI Auto hover highlight to match WebUI');
  assert.ok(!input.includes('.hoverEffect(HoverEffect.Auto)'), 'thumbnail must not add a system hover wash');
  assert.ok(input.includes(
    "if (this.thumbnailFailed) { return $r('app.color.desktop_state_error_primary'); }"), 'the failed thumbnail stroke is the error colour');
  // MessageImage.module.css:26-28 / ComposerAttachments.module.css:20-22：帧底 interactive-bg-hover，
  // 描边 border-l2-darkmode-thin（亮 l2、暗 l1）；消息图未带 draftStroke 时按当前明暗回退。
  assert.ok(input.includes("return this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2');"),
    'message image frame falls back to border-l2-darkmode-thin (light l2 / dark l1)');
  assert.ok(input.includes(".backgroundColor($r('app.color.desktop_surface_hover')).clip(true).focusOnTouch(false)"),
    'image frame background is interactive-bg-hover in both composer and messages');
  assert.ok(input.includes('if (this.thumbnailFailed) {'), 'the failure glyph is stacked over the picture');
  assert.match(input, /if \(this\.thumbnailFailed\) \{\s*this\.FailureGlyph\(\)/, 'the glyph only mounts when the load failed');
}

// AttachmentRail.module.css:74-97 — arrows take label-secondary, a 0.5px border-l2-darkmode-thin ring and
// independent per-direction hover so leaving one arrow cannot clear the other.
function contractRail(input) {
  const rail = input.slice(input.indexOf('export struct DesktopDraftAttachmentRail'),
    input.indexOf('export struct DesktopAttachmentViewer'));
  assert.ok(rail.includes('@Prop dark: boolean = false;'), 'rail tracks appearance for the darkmode-thin ring');
  assert.ok(rail.includes('@State private hoverLeft: boolean = false;'), 'left arrow owns its hover slot');
  assert.ok(rail.includes('@State private hoverRight: boolean = false;'), 'right arrow owns its hover slot');
  assert.ok(!rail.includes('hoverDirection'), 'arrows never share a single hover slot');
  const arrow = rail.slice(rail.indexOf('private PageButton('), rail.indexOf('\n  build()'));
  assert.ok(arrow.includes(".width(14).height(14).supportSvg2(true)\n        .colorFilter($r('app.color.desktop_surface_label_secondary'))"),
    'arrow glyph uses label-secondary (AttachmentRail.module.css .arrow color)');
  assert.ok(arrow.includes(".backgroundColor((direction < 0 ? this.hoverLeft : this.hoverRight) ? $r('app.color.desktop_surface_hover_solid') :\n        $r('app.color.desktop_surface_layer2'))"),
    'arrow background is input-major with hover-solid');
  const ring = arrow.indexOf(".border({ width: DESKTOP_HAIRLINE_BORDER,\n        color: this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2') })");
  assert.ok(ring >= 0, 'arrow keeps the elevation-panel 0.5px ring (border-l2-darkmode-thin: dark l1 / light l2)');
  const pill = arrow.indexOf('.borderRadius(Radius.PILL)');
  assert.ok(pill >= 0 && ring < pill, 'arrow border precedes borderRadius(PILL), otherwise ArkUI renders square corners');
  assert.ok(arrow.indexOf('.borderRadius(') === pill && arrow.indexOf('.borderRadius(', pill + 1) < 0,
    'arrow declares a single pill radius (no double radius)');
  assert.ok(arrow.indexOf('.border(', ring + 1) < 0 && !arrow.includes('.borderWidth('), 'arrow has one border declaration');
  assert.match(arrow, /\.onHover\(\(active: boolean\): void => \{\s*if \(direction < 0\) \{ this\.hoverLeft = active; \} else \{ this\.hoverRight = active; \}\s*\}\)/,
    'each arrow only writes its own hover slot');
}

// ComposerAttachments.module.css:54-73 — pending = 2vp track inset 8/8/6 with a 35% brand bar.
function contractPending(input, source) {
  const track = input.slice(input.indexOf('private PendingTrack('), input.indexOf('\n  }', input.indexOf('private PendingTrack(')));
  assert.match(track, /\.height\(2\)\.borderRadius\(ATTACHMENT_PROGRESS_RADIUS\)/, 'the track is 2vp tall');
  assert.match(track, /\.padding\(\{ left: 8, right: 8, bottom: 6 \}\)/, 'the track is inset 8/8/6');
  assert.match(track, /Row\(\)\.width\('35%'\)\.height\('100%'\)\.borderRadius\(ATTACHMENT_PROGRESS_RADIUS\)/,
    'the bar spans 35% of the track and inherits its radius');
  assert.match(track, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/,
    'the bar uses --dsw-alias-brand-primary (label-primary value 0F1115/F9FAFB in design-platform.css:206,361)');
  assert.match(track, /\.height\(2\)\.borderRadius\(ATTACHMENT_PROGRESS_RADIUS\)\s*(?:\/\/[^\n]*\n\s*)*\.backgroundColor\(\$r\('app\.color\.desktop_file_upload_track'\)\)/,
    'the track uses --dsw-specific-file-upload-track (#14000000 in both themes, design-platform.css:314,468)');
  assert.ok(source.includes('const ATTACHMENT_PROGRESS_RADIUS: number = 1;'), 'the track radius is the WebUI 1vp');
  assert.match(input, /else if \(this\.pendingUpload\(\)\) \{\s*this\.PendingTrack\(\)/, 'the track only mounts while loading');
  assert.ok(input.includes(
    'return this.picture === undefined && !this.attachment?.draftImageSource && !this.thumbnailFailed;'),
    'pending means no picture, no draft preview and no failure');
}

function extract(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, prefix);
  const end = text.indexOf('\n}', start);
  return text.slice(start, end + 2);
}

function executable(code) {
  return runInNewContext(stripTypeScriptTypes(code), {}, { timeout: 1000 });
}

function geometry() {
  const source = ['resetOwner', 'updateEdges', 'measureContent'].map(name => {
    const start = card.indexOf('  private ' + name + '(');
    assert.ok(start >= 0);
    return card.slice(start, card.indexOf('\n  }', start) + 4);
  }).join('\n');
  const rail = executable('class Rail {\n' + source + '\n}\nnew Rail()');
  let offset = 0;
  const moves = [];
  Object.assign(rail, {
    viewport: 400, left: false, right: false, lastCount: 0, count: 2,
    scroll: {
      currentOffset: () => ({ xOffset: offset }),
      scrollTo: opts => { moves.push(opts.xOffset); offset = opts.xOffset; }
    }
  });
  rail.measureContent(490);
  assert.deepEqual(moves, [], 'mounting a draft must keep its beginning visible');
  assert.deepEqual([rail.left, rail.right], [false, true]);
  offset = 1;
  rail.updateEdges();
  assert.equal(rail.left, false);
  offset = 89.5;
  rail.updateEdges();
  assert.deepEqual([rail.left, rail.right], [true, false]);
  rail.count++;
  rail.measureContent(564);
  assert.deepEqual(moves, [164], 'new attachment must be revealed');
  rail.resetOwner();
  assert.deepEqual(moves, [164, 0]);
  rail.viewport = 600;
  rail.updateEdges();
  assert.deepEqual([rail.left, rail.right], [false, false]);
  const page = executable(extract(cards, 'function draftRailPage(') + '\ndraftRailPage');
  assert.deepEqual([page(150), page(400)], [200, 336]);
}

function recallComposerPromptBehavior() {
  const historySource = read(base + 'DesktopPromptHistory.ets');
  const historyStart = historySource.indexOf('export function desktopPromptHistoryStep(');
  assert.ok(historyStart >= 0, 'missing desktopPromptHistoryStep');
  const realHistoryStep = runInNewContext(
    stripTypeScriptTypes(historySource.slice(historyStart).replace(/^export /, '')) + '\ndesktopPromptHistoryStep',
    {}, { timeout: 1000 });
  const start = pane.indexOf('  private recallComposerPrompt(event: KeyEvent): boolean {');
  const end = pane.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, 'missing recallComposerPrompt');
  const method = pane.slice(start, end + 4).replace('private recallComposerPrompt(', 'recallComposerPrompt(');
  function harness(attachments) {
    const calls = { history: [], quotes: [], render: [], caret: [], onDraft: [], slash: 0 };
    const transcript = [
      { id: 'r1', sequence: 1, userCopyText: 'older synthetic prompt', humanPrompt: true },
      { id: 'r2', sequence: 2, userCopyText: 'latest synthetic prompt', humanPrompt: true }
    ];
    const Host = runInNewContext(stripTypeScriptTypes('class RecallHost {\n' + method + '\n}\nRecallHost'), {
      KeyCode: { KEYCODE_DPAD_UP: 4, KEYCODE_DPAD_DOWN: 3 },
      KeyType: { Down: 1, Up: 2 },
      desktopDraftEditorOffset: (_draft, wireOffset) => wireOffset,
      desktopPromptHistoryStep: (rows, sequence, older) => {
        calls.history.push([rows, sequence, older]);
        return realHistoryStep(rows, sequence, older);
      },
      desktopRecalledQuoteReferences: (wire) => {
        calls.quotes.push(wire);
        return [];
      }
    }, { timeout: 1000 });
    const host = new Host();
    const draft = { text: '', references: [] };
    let caret = 0;
    const controller = {
      getSelection: () => ({ start: 0, end: 0 }),
      getPreviewText: () => ({ value: '' }),
      getCaretOffset: () => caret,
      setCaretOffset: (value) => { caret = value; calls.caret.push(value); }
    };
    Object.assign(host, {
      attachments,
      palette: false,
      busy: false,
      composerReady: true,
      composerSession: 'synthetic-session',
      sessionId: 'synthetic-session',
      draftSessionId: 'synthetic-session',
      snapshot: { sessionId: 'synthetic-session', loading: false, transcript },
      composer: { controller },
      composerDraft: draft,
      composerSelectionEnd: 0,
      dismissedDraft: 'synthetic-dismissed',
      paletteNotice: 'synthetic-notice',
      paletteNoticeKey: 'synthetic-notice-key',
      renderComposer: (value) => { calls.render.push(value); host.composerDraft = value; },
      onDraft: (session, value) => { calls.onDraft.push([session, value]); },
      refreshSlash: () => { calls.slash++; }
    });
    return { host, draft, calls };
  }
  const event = { type: 1, keyCode: 4, metaKey: 0, getModifierKeyState: () => false };

  const withAttachments = harness([{ receiptId: 'synthetic-attachment' }]);
  const beforeDraft = JSON.stringify(withAttachments.draft);
  assert.equal(withAttachments.host.recallComposerPrompt(event), false,
    'temporary attachments must let the history key pass through');
  assert.equal(withAttachments.host.composerDraft, withAttachments.draft, 'draft object must stay untouched');
  assert.equal(JSON.stringify(withAttachments.draft), beforeDraft, 'draft text and references must stay untouched');
  assert.deepEqual(withAttachments.calls.history, [], 'history query must not run with temporary attachments');
  assert.deepEqual(withAttachments.calls.quotes, [], 'quote references must not be recomputed with temporary attachments');
  assert.deepEqual(withAttachments.calls.render, [], 'composer must not re-render with temporary attachments');
  assert.deepEqual(withAttachments.calls.caret, [], 'caret must not move with temporary attachments');
  assert.deepEqual(withAttachments.calls.onDraft, [], 'draft callback must not fire with temporary attachments');
  assert.equal(withAttachments.calls.slash, 0, 'slash state must not refresh with temporary attachments');
  assert.equal(withAttachments.host.composerSelectionEnd, 0);
  assert.equal(withAttachments.host.dismissedDraft, 'synthetic-dismissed');
  assert.equal(withAttachments.host.paletteNotice, 'synthetic-notice');
  assert.equal(withAttachments.host.paletteNoticeKey, 'synthetic-notice-key');

  const withoutAttachments = harness([]);
  assert.equal(withoutAttachments.host.recallComposerPrompt(event), true,
    'history recall must still work without attachments');
  assert.equal(withoutAttachments.calls.history.length, 1);
  assert.equal(withoutAttachments.calls.history[0][1], undefined);
  assert.deepEqual(withoutAttachments.calls.history[0][2], true);
  assert.equal(withoutAttachments.host.composerDraft.text, 'latest synthetic prompt');
  assert.equal(withoutAttachments.host.composerDraft.recalledSequence, 2);
  assert.deepEqual(withoutAttachments.host.composerDraft.references, []);
  assert.deepEqual(withoutAttachments.calls.quotes, ['latest synthetic prompt']);
  assert.deepEqual(withoutAttachments.calls.render, [withoutAttachments.host.composerDraft]);
  assert.equal(withoutAttachments.host.composerSelectionEnd, 'latest synthetic prompt'.length);
  assert.deepEqual(withoutAttachments.calls.caret, ['latest synthetic prompt'.length]);
  assert.equal(withoutAttachments.calls.onDraft.length, 1);
  assert.equal(withoutAttachments.calls.onDraft[0][0], 'synthetic-session');
  assert.equal(withoutAttachments.calls.onDraft[0][1], withoutAttachments.host.composerDraft);
  assert.equal(withoutAttachments.calls.slash, 1);
  assert.equal(withoutAttachments.host.dismissedDraft, undefined);
  assert.equal(withoutAttachments.host.paletteNotice, '');
  assert.equal(withoutAttachments.host.paletteNoticeKey, '');
  console.log('PASS recallComposerPrompt lets the recall key pass with temporary attachments and keeps history recall without them');
}

function compareUpstream() {
  if (!existsSync(new URL(core + 'attachment/src/FileCard.module.css', root))) {
    console.log('SKIP upstream CSS comparison: no materialized source');
    return;
  }
  const source = name => read(core + name);
  const css = source('attachment/src/FileCard.module.css');
  const rail = source('attachment/src/client/ComposerAttachments.module.css');
  const strip = source('attachment/src/AttachmentRail.module.css');
  const input = source('conversation/src/client/skeleton/InputBar.module.css');
  assert.match(input, /\.card \{[^}]*gap: 12px;[^}]*padding-top: 8px;/);
  assert.match(rail, /\.rail \{[^}]*padding: 2px 10px 0;[^}]*margin-bottom: -6px;/);
  assert.match(rail, /\.remove \{[^}]*top: 4px;[^}]*right: 4px;[^}]*width: 18px;/);
  assert.match(css, /\.card \{[^}]*gap: 10px;[^}]*width: 240px;[^}]*height: 64px;[^}]*padding: 0 12px;[^}]*border: 0.5px[^}]*--dsw-radius-lg/);
  assert.match(css, /\.icon \{[^}]*width: 28px;[^}]*height: 28px;/);
  assert.match(css, /\.name \{[^}]*font-size: 14px;[^}]*line-height: 22px;/);
  assert.match(css, /\.meta \{[^}]*font-size: 12px;[^}]*line-height: 15px;/);
  assert.match(css, /\.remove \{[^}]*top: 6px;[^}]*right: 6px;[^}]*width: 18px;/);
  assert.match(strip, /\.rail \{[^}]*gap: 10px;/);
  assert.match(strip, /\.arrow \{[^}]*width: 24px;[^}]*height: 24px;/);
  const size = executable(extract(queue, 'function desktopQueueFileSize(') + '\ndesktopQueueFileSize');
  const upstream = executable(extract(source('primitives/src/client/file-size.ts'), 'function fileSizeText(') + '\nfileSizeText');
  for (const n of [0, 1, 1023, 1024, 9999, 10240, 128500, 1048576, 1073741824, 43 * 1024 ** 3]) {
    assert.equal(size(n), upstream(n));
  }
  console.log('PASS composer, file, thumbnail and rail CSS plus byte sizes against ' + version);
}

function composerChipBehavior(source) {
  const at = source.indexOf('class DraftReferenceSpan extends CustomSpan {');
  const end = source.indexOf('\nexport class DesktopDraftEditor', at);
  const decl = /const REFERENCE_ICON_VIEWBOX[^\n]*\n/.exec(source)?.[0];
  const viewBox = Number(/=\s*(\d+)/.exec(decl ?? '')?.[1]);
  assert.ok(at >= 0 && end > at && viewBox > 0, 'DraftReferenceSpan and viewBox must be extractable');
  const tail = source.slice(end).replace('\nexport class DesktopDraftEditor', '\nclass DesktopDraftEditor');
  assert.ok(tail.trimEnd().endsWith('}'), 'DesktopDraftEditor class body must reach the end of the file');
  const density = 2;
  let labelWidth = 20 * density;
  let ops = [], brush;
  const label = { layoutSync(w) { this.width = w; }, getMaxIntrinsicWidth() { return labelWidth; }, getAlphabeticBaseline() { return 3; }, paint(_canvas, x, y) { ops.push(['label', x, y]); } };
  const Paint = class { setAntiAlias() {} setColor(color) { this.color = color; } };
  const drawing = { Brush: Paint, Pen: class extends Paint { setStrokeWidth(w) { this.width = w; } }, Path: class {},
    RoundRect: class { constructor(rect, rx, ry) { Object.assign(this, { rect, rx, ry }); } } };
  const text = { FontCollection: { getGlobalInstance: () => ({}) }, WordBreak: { BREAK_ALL: 0 }, ParagraphBuilder: class { pushStyle() {} addText(v) { this.value = v; } build() { return label; } } };
  // 最小 StyledString / controller 替身：format()、read()、hoverAt() 跑真实源码，不复制实现。
  const StyledStringKey = { CUSTOM_SPAN: 'span', FONT: 'font', GESTURE: 'gesture' };
  class StyledString {
    constructor(value, styles) {
      this.keyStyles = styles || [];
      if (typeof value === 'string') { this.text = value; this.entries = []; }
      else { this.text = '\uFFFC'; this.entries = [{ start: 0, length: 1, styledValue: value }]; }
    }
    get length() { return this.text.length; }
    getString() { return this.text; }
    getStyles(start, length, key) {
      assert.equal(key, StyledStringKey.CUSTOM_SPAN);
      return this.entries.filter(entry => entry.start < start + length && entry.start + entry.length > start)
        .map(entry => ({ start: entry.start, length: entry.length, styledValue: entry.styledValue }));
    }
  }
  class MutableStyledString extends StyledString {
    constructor(value) { super(value); }
    appendStyledString(part) {
      const offset = this.text.length;
      this.text += part.getString();
      for (const entry of part.entries) { this.entries.push({ start: offset + entry.start, length: entry.length, styledValue: entry.styledValue }); }
      this.keyStyles.push(...part.keyStyles);
    }
    setStyle(style) { this.keyStyles.push(style); }
  }
  class RichEditorStyledStringController {
    constructor() { this.value = new StyledString(''); this.reads = 0; }
    getStyledString() { this.reads++; return this.value; }
    setStyledString(value) { this.value = value; }
  }
  class CustomSpan { invalidate() { this.invalidations = (this.invalidations || 0) + 1; } }
  const scope = { CustomSpan, drawing, text, StyledStringKey, StyledString, MutableStyledString, RichEditorStyledStringController,
    TextStyle: class { constructor(options) { Object.assign(this, options); } },
    GestureStyle: class { constructor(options) { Object.assign(this, options); } },
    LengthMetrics: { fp: value => ({ value }) }, resourceManager: {}, util: {}, $r: () => ({ id: 0 }) };
  const loaded = runInNewContext(stripTypeScriptTypes(decl + source.slice(at, end) + '\n' + tail + '\n;[DraftReferenceSpan, DesktopDraftEditor]'),
    scope, { timeout: 1000 });
  const Span = loaded[0], Editor = loaded[1];
  let moved = [];
  const makeSpan = (kind, iconCount, dark, selected = false) => {
    const paths = Array.from({ length: iconCount }, (_, i) => ({ filled: i === 0, shape: i }));
    const span = new Span('wire', { kind, label: kind === 'command' ? '/goal' : 'chip' }, paths, density, 28, '',
      { alpha: 255, red: 1, green: 2, blue: 3 }, dark, () => {}, donor => { moved.push(donor); });
    moved = [];
    span.invalidations = 0;
    span.onMeasure({ maxWidth: 500 });
    if (selected) { span.selectCommand(true); span.invalidations = 0; }
    return span;
  };
  const draw = (span, x = 10, lineTop = 10, lineBottom = 30, baseline = 22) => {
    ops.length = 0;
    const canvas = { save() {}, restore() {}, attachPen() {}, detachPen() {}, drawPath() {},
      translate(tx, ty) { ops.push(['translate', tx, ty]); }, scale(sx, sy) { ops.push(['scale', sx, sy]); },
      attachBrush(value) { brush = value; }, detachBrush() { brush = undefined; },
      drawRoundRect(rect) { const c = brush.color; ops.push(['round', rect.rx / density, rect.ry / density, c.alpha, c.red, c.green, c.blue]); } };
    span.onDraw({ canvas }, { x, lineTop, lineBottom, baseline });
    return { rounds: ops.filter(op => op[0] === 'round').map(op => op.slice(1)), translates: ops.filter(op => op[0] === 'translate'),
      scale: ops.find(op => op[0] === 'scale')?.slice(1), labelX: ops.find(op => op[0] === 'label')[1] };
  };
  const render = (kind, iconCount, dark, selected = false) => {
    const span = makeSpan(kind, iconCount, dark, selected);
    const metrics = span.onMeasure({ maxWidth: 500 });
    const drawn = draw(span);
    const left = (drawn.labelX - 10) / density;
    return { metrics, span, round: drawn.rounds[0], scale: drawn.scale, translates: drawn.translates,
      left, right: metrics.width - left - labelWidth / density };
  };
  const file = render('file', 2, false);
  assert.equal(file.scale[0] * viewBox / density, 14, 'reference icon must render at 14vp, not 16vp');
  assert.ok(file.scale[0] === file.scale[1] && Math.abs(file.translates[0][1] - (10 + 4 * density)) < 1e-9,
    'reference icon must scale proportionally with a 4vp left inset');
  assert.deepEqual([file.left, file.right], [21, 4], 'reference chip must keep 4vp left/right padding');
  const quotes = [false, true].map(dark => render('quote', 2, dark)), quote = quotes[1];
  for (const item of quotes) {
    assert.equal(item.round, undefined, 'quote must not paint a background (QuotePreview.module.css .quote has no background)');
    assert.equal(item.scale, undefined, 'quote icon must not be drawn by the CustomSpan');
    assert.deepEqual(item.translates, [], 'quote icon offset belongs to the overlay Image/svg, not the span');
  }
  assert.deepEqual([quote.left, quote.right], [20, 0], 'quote keeps 16vp marker + 4vp gap and 0 padding');
  // 16×16 overlay hit box is centred on the quote line; the whole quote box reports text hover.
  const placed = makeSpan('quote', 2, true);
  const placedDraw = draw(placed, 30, 20, 60, 46);
  assert.deepEqual([placedDraw.rounds, placedDraw.scale, placedDraw.translates], [[], undefined, []], 'placed quote paints only its label');
  const ui = { px2vp: px => px / density };
  const marker = placed.marker(7, ui, 400, 100);
  assert.deepEqual([marker.offset, marker.x, marker.y, marker.width, marker.height], [7, 15, 12, 16, 16],
    'quote removal overlay is a 16×16 vp square centred on the quote line');
  assert.equal(placed.hitsQuoteMarker(46, 40), true, 'centre of the 16×16 marker hit box removes');
  assert.equal(placed.hitsQuoteMarker(29, 40), false, 'the 4vp gap is outside the marker hit box');
  assert.equal(placed.hitsQuoteMarker(62, 40), false, 'the label is outside the marker hit box');
  assert.equal(placed.hitsQuote(30, 20), true, 'quote text box starts at the quote start');
  assert.equal(placed.hitsQuote(61, 59), true, 'quote text box covers the 20vp label');
  assert.equal(placed.hitsQuote(500, 40), false, 'text hover ends with the quote');
  assert.equal(placed.hitsQuote(46, 19), false, 'text hover does not leak above the line');
  const firstLine = makeSpan('quote', 0, true);
  draw(firstLine, 4, 12, 52, 42);
  const firstMark = firstLine.marker(7, ui, 400, 100);
  assert.deepEqual([firstMark.offset, firstMark.x, firstMark.y, firstMark.width, firstMark.height],
    [7, 2, 8, 16, 16], 'first-line marker is clipped only to the editor viewport');
  draw(firstLine, -32, 12, 52, 42);
  assert.equal(firstLine.marker(7, ui, 400, 100), undefined, 'an offscreen marker cannot consume clicks');
  assert.equal(makeSpan('file', 2, false).hitsQuote(46, 40), false, 'non-quote spans never report quote hover');
  {
    const quote = makeSpan('quote', 2, false);
    quote.drawnBox = { left: 30, top: 20, right: 110, bottom: 60 };
    assert.equal(quote.contains(46, 40), false, 'quote must never be treated as a normal chip even with a drawn box');
    const normal = makeSpan('file', 2, false);
    normal.quoteBox = { left: 30, top: 20, right: 110, bottom: 60 };
    assert.equal(normal.hitsQuote(46, 40), false, 'normal chips never report quote text hover even with a quote box');
  }
  // QuotePreview.module.css:6 max-width: min(80%, 300px) 对齐实际 measure；其余 chip 保持 240vp。
  {
    const savedLabelWidth = labelWidth;
    labelWidth = 4000;
    assert.equal(makeSpan('quote', 0, false).onMeasure({ maxWidth: 500 }).width, 200,
      'quote max-width follows 80% of the measured available width');
    assert.equal(makeSpan('quote', 0, false).onMeasure({ maxWidth: 4000 }).width, 300,
      'quote max-width caps at 300vp');
    assert.equal(makeSpan('file', 0, false).onMeasure({ maxWidth: 4000 }).width, 240,
      'non-quote chips keep their 240vp max-width');
    labelWidth = savedLabelWidth;
  }
  assert.ok(!source.includes('quoteFill'), 'quote background brush is removed');
  assert.ok(!source.includes('dsh_message_quote'), 'quote icon is rendered by the pane overlay Image, not the editor');
  const formatBlock = source.slice(source.indexOf('  format('), source.indexOf('\n  private resetSpans('));
  assert.ok(formatBlock.includes('const paths = this.icon(ui, reference.kind);'), 'quote icon paths go through icon()');
  assert.ok(!formatBlock.includes("reference.kind === 'quote' ?"), 'format() must not keep a quote-only icon branch');
  assert.match(source.slice(source.indexOf('  private icon('), source.indexOf('\n  private color(')), /kind === 'quote'/,
    'icon() owns the quote empty-path branch');
  assert.ok(!/red: 87|red: 188/.test(formatBlock), 'quote text uses the business-primary reference colour, not the old grey override');
  const hoverBlock = source.slice(source.indexOf('  hoverAt('), source.indexOf('\n  clearHover('));
  assert.ok(hoverBlock.length > 0 && !/controller|getStyledString|getStyles/.test(hoverBlock),
    'hoverAt must hit the active span index without controller or full-document styles');
  assert.ok(!source.includes('quoteAt('), 'quote text hit is merged into hoverAt (no second full-document scan)');
  const idle = render('command', 0, false);
  assert.equal(idle.round, undefined, 'command background must only paint while selected');
  assert.deepEqual([idle.left, idle.right], [4, 4], 'command chip must keep 4vp left/right padding');
  const command = [false, true].map(dark => render('command', 0, dark, true).round);
  assert.deepEqual(command, [[8, 8, 255, 228, 237, 253], [8, 8, 255, 52, 65, 91]]);

  // `.reference:hover`（composer-editor.module.css:13-17）：非 quote 标签静止透明，hover 才铺 business-tertiary。
  const tertiary = [[8, 8, 255, 228, 237, 253], [8, 8, 255, 52, 65, 91]];
  for (const [kind, iconCount] of [['file', 2], ['directory', 2], ['session', 2], ['skill', 0], ['command', 0]]) {
    for (const dark of [false, true]) {
      const span = makeSpan(kind, iconCount, dark);
      assert.deepEqual(draw(span).rounds, [], kind + ' must stay transparent while idle');
      span.setHovered(true);
      assert.equal(span.invalidations, 1, kind + ' hover must invalidate exactly once');
      assert.deepEqual(draw(span).rounds, [tertiary[dark ? 1 : 0]], kind + ' hover must paint business-tertiary with 8vp radius');
      span.setHovered(true);
      assert.equal(span.invalidations, 1, kind + ' repeated hover on the same tag must not invalidate again');
      span.setHovered(false);
      assert.equal(span.invalidations, 2, kind + ' leaving hover must invalidate the old tag once');
      assert.deepEqual(draw(span).rounds, [], kind + ' must return to transparent after hover leaves');
    }
  }
  // 命中范围 = onDraw 实际绘制的 px 半开矩形 [left,right) x [top,bottom)，未绘制不命中。
  {
    const span = makeSpan('file', 2, false);
    const metrics = span.onMeasure({ maxWidth: 500 });
    const right = 10 + metrics.width * density;
    assert.equal(span.contains(10, 10), false, 'undrawn tag must not be hit');
    span.setHovered(true);
    draw(span);
    assert.ok(span.contains(10, 10) && span.contains(right - 0.01, 29.99), 'drawn rectangle interior must hit');
    assert.ok(!span.contains(9.99, 10) && !span.contains(right, 10) && !span.contains(10, 30),
      'hit box must be half-open [left,right) x [top,bottom)');
  }
  // 悬停中标签移位（滚动/回流）：真实 onDraw 撤掉底色并回报 editor，命中范围跟随最新绘制。
  {
    const span = makeSpan('file', 2, false);
    span.setHovered(true);
    assert.equal(draw(span, 10).rounds.length, 1);
    assert.deepEqual(draw(span, 40).rounds, [], 'hover tint must drop when its tag moves');
    assert.equal(moved.length, 1, 'editor must be told the hovered tag moved');
    assert.ok(moved[0] === span && !span.contains(12, 15) && span.contains(42, 15), 'hit box must follow the latest draw');
    assert.deepEqual(draw(span, 40).rounds, [], 'moved tag must stay transparent until hovered again');
    span.setHovered(true);
    assert.deepEqual(draw(span, 40).rounds, [tertiary[0]], 're-entering the moved tag must tint it again');
  }
  // quote 走专用 QuotePreview 覆盖层：不接 chip hover、不进 chip 命中索引、不铺底色；只登记 16×16 删除框与整段文字框。
  {
    const quote = makeSpan('quote', 2, false);
    quote.setHovered(true);
    assert.equal(quote.invalidations, 0, 'quote must ignore chip hover');
    assert.deepEqual(draw(quote, 30, 20, 60, 46).rounds, [], 'quote must never paint a background');
    assert.equal(quote.contains(46, 40), false, 'quote must never enter the chip hover hit index');
    assert.equal(quote.hitsQuote(46, 40), true, 'quote reports its own text hover box');
  }
  // 命令选中态与 hover 共用同一支 business-tertiary 画刷：同时成立只画一层；hover 离开仍保留选中底。
  {
    const span = makeSpan('command', 0, false, true);
    span.setHovered(true);
    assert.deepEqual(draw(span).rounds, [tertiary[0]], 'selected + hovered must paint exactly one tertiary fill');
    span.setHovered(false);
    assert.deepEqual(draw(span).rounds, [tertiary[0]], 'selection tint must survive hover leave');
    span.selectCommand(false);
    assert.deepEqual(draw(span).rounds, [], 'clearing the command selection must drop the tint');
  }
  // editor 级：format() 建索引 -> read() 回填实时 offset -> hoverAt()/clearHover() 只切换新旧标签；删除/撤销不幽灵命中。
  {
    const ui = { vp2px: value => value * 2, fp2px: value => value * 2, getHostContext: () => undefined };
    const editor = new Editor();
    const draft = { text: '/goal @Draft.ts', references: [
      { start: 0, end: 5, kind: 'command', label: '/goal' }, { start: 6, end: 15, kind: 'file', label: 'Draft.ts' }] };
    const styled = editor.format(draft, ui, false, 14, '', () => {}, () => {});
    editor.controller.setStyledString(styled);
    assert.equal(JSON.stringify(editor.read()), JSON.stringify(draft), 'read() must keep the existing serialization');
    const sorted = value => value.getStyles(0, value.length, StyledStringKey.CUSTOM_SPAN)
      .sort((left, right) => left.start - right.start).map(style => style.styledValue);
    const [commandSpan, fileSpan] = sorted(styled);
    assert.ok(commandSpan instanceof Span && fileSpan instanceof Span, 'format() must emit two reference spans');
    commandSpan.onMeasure({ maxWidth: 500 });
    fileSpan.onMeasure({ maxWidth: 500 });
    draw(commandSpan, 10);
    draw(fileSpan, 200);
    const readsBefore = editor.controller.reads;
    editor.hoverAt(6, 10, ui);
    assert.equal(editor.controller.reads, readsBefore, 'hoverAt() must not query controller / styled string');
    assert.equal(draw(commandSpan, 10).rounds.length, 1, 'hoverAt() inside the command tag must tint it');
    assert.equal(draw(fileSpan, 200).rounds.length, 0, 'hoverAt() must not tint a neighbouring tag');
    const fileInvalidations = fileSpan.invalidations ?? 0;
    editor.hoverAt(110, 10, ui);
    assert.equal(editor.controller.reads, readsBefore, 'switching hover must stay controller-free');
    assert.deepEqual(draw(commandSpan, 10).rounds, [], 'moving onto the next tag must clear the previous tag');
    assert.deepEqual(draw(fileSpan, 200).rounds, [tertiary[0]], 'hoverAt() inside the file tag must tint it');
    assert.equal(fileSpan.invalidations, fileInvalidations + 1, 'hover switch must invalidate only the newly hovered tag');
    editor.hoverAt(60, 10, ui);
    assert.deepEqual(draw(fileSpan, 200).rounds, [], 'hoverAt() on plain text between tags must clear hover');
    editor.hoverAt(110, 10, ui);
    editor.clearHover();
    editor.clearHover();
    assert.deepEqual(draw(fileSpan, 200).rounds, [], 'clearHover() must be idempotent and drop the tint');

    // 删除/撤销掉旧 span：新 StyledString 里只剩 command；read() 回填后旧 file 矩形不得再幽灵命中。
    editor.hoverAt(110, 10, ui);
    assert.equal(draw(fileSpan, 200).rounds.length, 1);
    const deleted = new MutableStyledString('');
    deleted.appendStyledString(new StyledString(commandSpan));
    deleted.appendStyledString(new StyledString('x', []));
    editor.controller.setStyledString(deleted);
    editor.read();
    editor.hoverAt(110, 10, ui);
    assert.equal(fileSpan.hovered, false, 'deleted span must lose hover after read()');
    assert.deepEqual(draw(fileSpan, 200).rounds, [], 'deleted span must never be hit from stale coordinates');
    assert.equal(draw(commandSpan, 10).rounds.length, 0, 'coordinates of the deleted span must not hit another tag');

    // 在前面插入普通文本：read() 用实时 style.start 重建索引，旧 offset 不留条目。
    const shifted = new MutableStyledString('xx');
    shifted.appendStyledString(new StyledString(commandSpan));
    editor.controller.setStyledString(shifted);
    editor.read();
    assert.deepEqual(Array.from(editor.spans.keys()), [2], 'read() must backfill live editor offsets');
    editor.hoverAt(30, 10, ui);
    assert.equal(draw(commandSpan, 10).rounds.length, 1, 'live offset hit must still work after shifting');

    // 换页 / 重建草稿：format() 清空旧索引并撤掉悬停；空串同样清空。
    editor.format({ text: '/goal', references: [{ start: 0, end: 5, kind: 'command', label: '/goal' }] }, ui, false, 14, '', () => {}, () => {});
    assert.equal(commandSpan.hovered, false, 'format() must clear the previous hover');
    assert.equal(editor.spans.size, 1, 'format() must rebuild the index');
    editor.controller.setStyledString(new StyledString(''));
    editor.read();
    assert.equal(editor.spans.size, 0, 'empty throwaway draft must leave no cached spans');
    editor.hoverAt(30, 10, ui);
    assert.equal(draw(commandSpan, 10).rounds.length, 0, 'hoverAt() after clearing must be a no-op');
    editor.spans.set(0, commandSpan);
    editor.dispose();
    assert.equal(editor.spans.size, 0, 'dispose() must release cached spans');
    editor.hoverAt(30, 10, ui);
    assert.equal(draw(commandSpan, 10).rounds.length, 0, 'dispose() must drop hover permanently');
  }
  // quote 与普通 chip 共用同一活跃索引：hoverAt 一次命中返回 quote 的编辑器 offset，全程不读 controller / 全文样式。
  {
    const ui = { vp2px: value => value * 2, fp2px: value => value * 2, getHostContext: () => undefined };
    const editor = new Editor();
    const draft = { text: 'ab[Q] cd[x]', references: [
      { start: 2, end: 5, kind: 'quote', label: '[Q]' }, { start: 8, end: 11, kind: 'file', label: '[x]' }] };
    const styled = editor.format(draft, ui, false, 14, '', () => {}, () => {});
    assert.deepEqual(Array.from(editor.spans.keys()), [2, 6], 'format() must index quote and file spans together');
    editor.controller.setStyledString(styled);
    assert.equal(JSON.stringify(editor.read()), JSON.stringify(draft), 'quote serialization must stay unchanged');
    const spans = styled.getStyles(0, styled.length, StyledStringKey.CUSTOM_SPAN)
      .sort((left, right) => left.start - right.start);
    assert.equal(spans.length, 2, 'format() must index both quote and file spans');
    const quoteSpan = spans[0].styledValue;
    const fileSpan = spans[1].styledValue;
    assert.ok(quoteSpan instanceof Span && fileSpan instanceof Span);
    assert.equal(spans[0].start, 2, 'quote index uses its live StyledString offset');
    quoteSpan.onMeasure({ maxWidth: 500 });
    fileSpan.onMeasure({ maxWidth: 500 });
    draw(quoteSpan, 30, 20, 60, 46);
    draw(fileSpan, 400);
    const quoteReads = editor.controller.reads;
    assert.equal(editor.hoverAt(20, 20, ui), 2, 'hoverAt over quote text returns its editor offset');
    assert.equal(editor.controller.reads, quoteReads, 'quote hover must not query controller.getStyledString()');
    assert.equal(editor.hoverAt(220, 10, ui), -1, 'normal chip hover reports no quote offset');
    assert.equal(draw(fileSpan, 400).rounds.length, 1, 'normal chip hover still tints while quote path runs');
    assert.equal(editor.controller.reads, quoteReads, 'switching between quote and chip stays controller-free');
    editor.hoverAt(20, 20, ui);
    assert.deepEqual(draw(fileSpan, 400).rounds, [], 'moving onto quote text clears the previous chip tint');
    assert.equal(editor.hoverAt(100, 20, ui), -1, 'plain text outside quote returns -1');
    assert.equal(editor.controller.reads, quoteReads, 'quote miss also stays controller-free');
    // 命中矩形来自最近 onDraw：滚动/换行移动后旧坐标不命中，新坐标仍返回同一实时 offset。
    draw(quoteSpan, 100, 80, 120, 106);
    assert.equal(editor.hoverAt(20, 20, ui), -1, 'moved quote must not hit at stale coordinates');
    assert.equal(editor.hoverAt(55, 50, ui), 2, 'moved quote hits at its latest drawn box');
    // 删除 quote span 后 read() 重建索引：旧坐标不得幽灵命中，也不读 controller。
    const deletedQuote = new MutableStyledString('ab');
    deletedQuote.appendStyledString(new StyledString('Q', []));
    deletedQuote.appendStyledString(new StyledString(fileSpan));
    editor.controller.setStyledString(deletedQuote);
    editor.read();
    const deletedReads = editor.controller.reads;
    assert.equal(editor.hoverAt(55, 50, ui), -1, 'deleted quote must not ghost-hit after read()');
    assert.equal(editor.controller.reads, deletedReads, 'deleted quote miss must not query controller');
    // 在 quote 前插入文本：read() 回填实时 offset，返回值随新位置变化。
    const shiftedQuote = new MutableStyledString('zz');
    shiftedQuote.appendStyledString(new StyledString(quoteSpan));
    editor.controller.setStyledString(shiftedQuote);
    editor.read();
    draw(quoteSpan, 30, 20, 60, 46);
    const shiftedReads = editor.controller.reads;
    assert.equal(editor.hoverAt(20, 20, ui), 2, 'read() indexes the shifted quote at its live editor offset');
    assert.equal(editor.controller.reads, shiftedReads, 'shifted quote hover stays controller-free');
    // 换页重建：新索引不含 quote，旧位置立即失效。
    editor.format({ text: 'plain', references: [] }, ui, false, 14, '', () => {}, () => {});
    assert.equal(editor.spans.size, 0, 'quote-free format must clear the quote index');
    assert.equal(editor.hoverAt(20, 20, ui), -1, 'quote-free rebuild must not ghost-hit');
  }
}

function composerQuoteHoverBehavior(source = pane, quiet = false) {
  const start = source.indexOf('  private composerQuoteShowsClose(');
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, 'missing composerQuoteShowsClose');
  const method = source.slice(start, end + 4).replace('private ', '');
  const Host = runInNewContext(stripTypeScriptTypes('class QuoteHost {\n' + method + '\n}\nQuoteHost'), {}, { timeout: 1000 });
  const state = (pointer, hovered, text, focused, offset) => {
    const host = new Host();
    Object.assign(host, { hoverPointer: pointer, hoveredComposerQuote: hovered, hoveredComposerQuoteText: text, focusedComposerQuote: focused });
    return host.composerQuoteShowsClose(offset);
  };
  assert.equal(state(false, -1, -1, -1, 3), true, 'hover:none (touch-only hoverPointer=false) always shows the close mark');
  assert.equal(state(true, -1, -1, -1, 3), false, 'hover:hover idle quote shows the quote mark');
  assert.equal(state(true, 3, -1, -1, 3), true, 'overlay hover swaps the quote mark for the close mark');
  assert.equal(state(true, -1, 3, -1, 3), true, 'hovering the quote text itself shows the close mark');
  assert.equal(state(true, -1, -1, 3, 3), true, 'keyboard focus-within shows the close mark');
  assert.equal(state(true, 2, 2, 2, 3), false, 'another quote hover/focus does not affect this quote');
  assert.ok(!source.includes('composerQuotePointer'), 'quote hover reuses hoverPointer instead of latching a pointer flag');
  assert.ok(source.includes('observeDesktopHoverPointer(this.onHoverPointer);'), 'hoverPointer stays driven by observeDesktopHoverPointer');
  const blockStart = source.indexOf('ForEach(this.composerQuoteMarkers, (marker: DesktopDraftQuoteMarker): void => {');
  const blockEnd = source.indexOf('}, (marker: DesktopDraftQuoteMarker): string =>', blockStart);
  assert.ok(blockStart >= 0 && blockEnd > blockStart, 'missing quote overlay ForEach');
  const editorStart = source.indexOf('RichEditor({ controller: this.composer.controller })');
  const editorBlock = editorStart < 0 ? '' : source.slice(editorStart, blockStart);
  assert.ok(editorBlock.length > 0 && !editorBlock.includes('SourceTool.MOUSE') && !editorBlock.includes('SourceTool.TOUCHPAD'),
    'composer pointer move must not classify SourceTool.MOUSE/TOUCHPAD itself');
  const overlay = source.slice(blockStart, blockEnd);
  assert.match(overlay, /if \(this\.composerQuoteShowsClose\(marker\.offset\)\) \{\s*(?:\/\/[^\n]*\n\s*)*Image\(\$r\('app\.media\.dsh_dock_close'\)\)\.width\(12\)\.height\(12\)/,
    'close mark 12vp replaces the quote mark while hovered or focused');
  assert.match(overlay, /\} else \{\s*(?:\/\/[^\n]*\n\s*)*Image\(\$r\('app\.media\.dsh_message_quote'\)\)\.width\(16\)\.height\(16\)/,
    'idle quote mark is the 16vp marker in the mutually exclusive else branch');
  assert.equal((overlay.match(/Image\(/g) ?? []).length, 2, 'quote mark and close mark are mutually exclusive images');
  for (const required of ['.width(marker.width).height(marker.height).padding(0)', '.backgroundColor(Color.Transparent)',
    '.focusOnTouch(false).enabled(!this.busy)', '.accessibilityText($r(\'app.string.desktop_transcript_quote_remove\'))',
    '.onFocus((): void => { this.focusedComposerQuote = marker.offset; })',
    '.onClick((): void => { this.removeComposerQuoteMarker(marker); })']) assert.ok(overlay.includes(required), required);
  assert.equal((overlay.match(/desktop_reference_text/g) ?? []).length, 2, 'both icons inherit business primary');
  for (const forbidden of ['Blank()', 'drawRoundRect', 'quoteFill']) assert.ok(!overlay.includes(forbidden), 'quote overlay must not: ' + forbidden);
  assert.ok(!overlay.includes('hoverPointer ='), 'overlay hover must not latch a pointer flag');
  assert.ok(source.includes('const quote = this.composer.hoverAt(x, y, this.getUIContext());'), 'editor mouse move gets quote offset from the single hoverAt hit');
  assert.ok(!source.includes('this.composer.quoteAt('), 'no second whole-document quote scan on mouse move');
  assert.equal((source.match(/this\.composer\.clearHover\(\)/g) ?? []).length, 1, 'only clearComposerHover calls composer.clearHover');
  assert.equal((source.match(/this\.clearComposerHover\(\);/g) ?? []).length, 13, 'all composer clearHover sites drop text hover too');
  assert.ok(source.includes('if (this.hoveredComposerQuoteText !== quote) { this.hoveredComposerQuoteText = quote; }'));
  assert.match(source, /private clearComposerHover\(\): void \{\s*this\.composer\.clearHover\(\);\s*if \(this\.hoveredComposerQuoteText !== -1\) \{ this\.hoveredComposerQuoteText = -1; \}\s*\}/,
    'clearComposerHover drops both chip hover and quote text hover');
  if (!quiet) console.log('PASS quote preview: no background, business-primary text, 16vp overlay marks swap on hover/focus and stay close on hover:none via hoverPointer');
}

assert.ok(cards.includes("import { desktopFocusBox, outlineFocusBox } from './DesktopFocus';"),
  'attachment component imports the shared outline focus box helper');
contract(composer, card);
composerChipBehavior(draftEditor);
composerQuoteHoverBehavior();
contractThumbnail(thumbnail);
contractRail(cards);
contractPending(thumbnail, cards);
geometry();
recallComposerPromptBehavior();
const meta = executable(extract(cards, 'function draftFileMeta(') + '\ndraftFileMeta');
assert.equal(meta('a.b/README', '0B'), '0B');
assert.equal(meta('a.b\\budget.xlsx', '4.2KB'), 'XLSX 4.2KB');
assert.equal(meta('draft.abcdefghi', '1.0MB'), 'ABCDEFGH 1.0MB');
compareUpstream();
if (process.argv.includes('--self-test')) {
  for (const [before, after] of [
    ['bottom: 6', 'bottom: 12'], ['.margin({ bottom: 12 })', ''], ['.margin({ top: 12 })', ''],
    ['.width(240)', '.width(138)'], ['.width(28)', '.width(16)'], ['!this.focused', 'true'],
    ['.focusBox(outlineFocusBox())', '.focusBox(desktopFocusBox())'],
    ['.backgroundColor($r(\'app.color.desktop_attachment_remove_fill\')).hoverEffect(HoverEffect.None)',
      '.backgroundColor($r(\'app.color.desktop_attachment_remove_fill\')).hoverEffect(HoverEffect.Auto)'],
    ['dark: this.sessionPanelDark()', ''],
    ["'conversation.input.attachments', area", "'wrong', area"]
  ]) assert.throws(() => contract(composer.replace(before, after), card.replace(before, after)), assert.AssertionError);
  for (const [before, after] of [
    ["if (this.thumbnailFailed) { return $r('app.color.desktop_state_error_primary'); }",
      "if (this.thumbnailFailed) { return $r('app.color.workspace_border'); }"],
    ["return this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2');",
      "return $r('app.color.workspace_border');"],
    [".backgroundColor($r('app.color.desktop_surface_hover')).clip(true).focusOnTouch(false)",
      ".backgroundColor($r('app.color.workspace_panel')).clip(true).focusOnTouch(false)"],
    ['.opacity(this.thumbnailFailed ? 0.4 : 1)', '.opacity(1)'],
    ['.focusBox(this.draftStroke !== undefined ? outlineFocusBox() : desktopFocusBox())', '.focusBox(desktopFocusBox())'],
    ['.onClick((): void => { this.activate(); }).hoverEffect(HoverEffect.None)', '.onClick((): void => { this.activate(); }).hoverEffect(HoverEffect.Auto)'],
    ['app.media.dsh_browser_refresh_outline', 'app.media.dsh_dock_close_fill'],
    ['.width(16).height(16)', '.width(20).height(20)'],
    [".colorFilter($r('app.color.desktop_state_error_primary'))", '.colorFilter($r(\'app.color.workspace_border\'))'],
    ["draggable(false).accessibilityLevel('no').hitTestBehavior(HitTestMode.None)",
      'draggable(false).hitTestBehavior(HitTestMode.None)'],
    ['            this.FailureGlyph()', '            this.Picture()']
  ]) assert.throws(() => contractThumbnail(thumbnail.replaceAll(before, after)), assert.AssertionError);
  for (const [before, after] of [
    ['.height(2).borderRadius(ATTACHMENT_PROGRESS_RADIUS)', '.height(3).borderRadius(ATTACHMENT_PROGRESS_RADIUS)'],
    ['{ left: 8, right: 8, bottom: 6 }', '{ left: 8, right: 8, bottom: 4 }'],
    ["Row().width('35%')", "Row().width('45%')"],
    ["$r('app.color.desktop_surface_label_primary')", "$r('app.color.desktop_action_fill')"],
    ["$r('app.color.desktop_file_upload_track')", "$r('app.color.desktop_hairline_l2')"],
    ['            this.PendingTrack()', '            this.Picture()'],
    ['!this.attachment?.draftImageSource && !this.thumbnailFailed', '!this.thumbnailFailed'],
    ['ATTACHMENT_PROGRESS_RADIUS: number = 1;', 'ATTACHMENT_PROGRESS_RADIUS: number = 2;']
  ]) assert.throws(() => contractPending(thumbnail.replaceAll(before, after), cards.replaceAll(before, after)),
    assert.AssertionError);
  const chipMutations = [
    ['16vp icon', 'const scale = this.iconSize / REFERENCE_ICON_VIEWBOX;', 'const scale = this.density;'],
    ['icon 16vp', 'const iconSize = 14;', 'const iconSize = 16;'],
    ['left 4vp', 'info.x + 4 * this.density', 'info.x + 0 * this.density'],
    ['right 4vp', '? 4 : 0) * this.density;', '? 4 : 2) * this.density;'],
    ['command 8vp', 'const radius = 8 * this.density;', 'const radius = 6 * this.density;'],
    ['command colors', 'red: 52, green: 65, blue: 91 } :\n        { alpha: 255, red: 228, green: 237, blue: 253 }', 'red: 41, green: 60, blue: 91 } :\n        { alpha: 255, red: 223, green: 233, blue: 255 }'],
    ['quote label gap 4px', 'isQuote ? 20 :', 'isQuote ? 16 :'],
    ['first-line quote clipped', 'Math.max(0, ui.px2vp(rect.top))', 'Math.max(10, ui.px2vp(rect.top))'],
    ['quote icon drawn in span', "this.reference.kind !== 'quote' && this.icon.length > 0", 'this.icon.length > 0'],
    ['quote padding 5', '? 4 : 0) * this.density;', '? 4 : 5) * this.density;'],
    ['hover paints nothing', 'this.commandSelected || this.hovered', 'this.commandSelected'],
    ['hover half-open', 'const box = this.drawnBox;\n    return box !== undefined && x >= box.left && x < box.right', 'const box = this.drawnBox;\n    return box !== undefined && x >= box.left && x <= box.right'],
    ['hover move not cleared', 'this.hovered = false;\n          this.onMoved(this);', 'this.onMoved(this);'],
    ['quote takes hover', 'if (this.commandFill === undefined || this.hovered === hovered) { return; }', 'if (this.hovered === hovered) { return; }'],
    ['read keeps stale spans', '    this.spans.clear();\n    let hoveredLive = false;\n    if (value.length > 0) {', '    let hoveredLive = false;\n    if (value.length > 0) {'],
    ['format keeps old hover', '    this.resetSpans();\n    if (!draft.text) { return new StyledString(\'\'); }', '    if (!draft.text) { return new StyledString(\'\'); }'],
    ['quote max-width 80%', 'Math.min(available * 0.8, 300 * this.density)', 'Math.min(available, 240 * this.density)'],
    ['quote max-width 300vp', '300 * this.density', '400 * this.density'],
    ['quote not indexed by format', '      this.spans.set(editorOffset, span);', "      if (reference.kind !== 'quote') { this.spans.set(editorOffset, span); }"],
    ['quote not indexed by read', '        this.spans.set(style.start, span);', "        if (span.reference.kind !== 'quote') { this.spans.set(style.start, span); }"],
    ['hoverAt reads controller', '  hoverAt(x: number, y: number, ui: UIContext): number {\n    if (this.spans.size === 0) { return -1; }', '  hoverAt(x: number, y: number, ui: UIContext): number {\n    const value = this.controller.getStyledString();\n    if (value.length === 0 || this.spans.size === 0) { return -1; }'],
    ['quote enters contains', "if (this.reference.kind === 'quote') { return false; }\n    const box = this.drawnBox;", 'const box = this.drawnBox;'],
    ['chip enters hitsQuote', "if (this.reference.kind !== 'quote') { return false; }\n    const box = this.quoteBox;", 'const box = this.quoteBox;']
  ];
  for (const [name, before, after] of chipMutations) {
    const mutated = draftEditor.replace(before, after);
    assert.ok(mutated !== draftEditor && assert.throws(() => composerChipBehavior(mutated), assert.AssertionError, name) === undefined, 'mutation anchor: ' + name);
  }
  console.log('PASS ' + chipMutations.length + ' composer chip geometry/color/hover mutations');
  const quoteMutations = [
    ['hover:none close', 'if (!this.hoverPointer) { return true; }', ''],
    ['touch pointer reused', 'if (!this.hoverPointer) { return true; }', 'if (!this.composerQuotePointer) { return true; }'],
    ['text hover', 'this.hoveredComposerQuoteText === offset ||', ''],
    ['focus-within', 'this.focusedComposerQuote === offset;', 'false;'],
    ['mutual exclusion', 'if (this.composerQuoteShowsClose(marker.offset)) {', 'if (!this.composerQuoteShowsClose(marker.offset)) {'],
    ['overlay keeps delete', 'this.removeComposerQuoteMarker(marker)', 'undefined'],
    ['clear hover drops text', '    if (this.hoveredComposerQuoteText !== -1) { this.hoveredComposerQuoteText = -1; }\n  }\n\n  private composerQuoteShowsClose', '  }\n\n  private composerQuoteShowsClose'],
    ['hoverAt wired', 'const quote = this.composer.hoverAt(x, y, this.getUIContext());', 'const quote = -1;']
  ];
  for (const [name, before, after] of quoteMutations) {
    const mutated = pane.replace(before, after);
    assert.ok(mutated !== pane && assert.throws(() => composerQuoteHoverBehavior(mutated, true), assert.AssertionError, name) === undefined, 'mutation anchor: ' + name);
  }
  console.log('PASS ' + quoteMutations.length + ' quote preview hover/overlay mutations');
  const railMutations = [
    ['arrow colour', ".colorFilter($r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')",
      ".draggable(false).accessibilityLevel('no')"],
    ['arrow ring', 'color: this.dark ? $r(\'app.color.desktop_hairline_l1\') : $r(\'app.color.desktop_hairline_l2\') })',
      "color: $r('app.color.desktop_hairline_l2') })"],
    ['arrow hover slot', 'if (direction < 0) { this.hoverLeft = active; } else { this.hoverRight = active; }',
      'this.hoverLeft = active; this.hoverRight = active;'],
    ['arrow shared slot', '@State private hoverLeft: boolean = false;\n  @State private hoverRight: boolean = false;',
      '@State private hoverDirection: number = 0;'],
    ['arrow border after radius',
      "      .border({ width: DESKTOP_HAIRLINE_BORDER,\n        color: this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2') })\n      .borderRadius(Radius.PILL)",
      "      .borderRadius(Radius.PILL)\n      .border({ width: DESKTOP_HAIRLINE_BORDER,\n        color: this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2') })"],
    ['arrow double radius', '      .borderRadius(Radius.PILL)\n      .backgroundColor((direction < 0',
      '      .borderRadius(Radius.PILL).borderRadius(Radius.PILL)\n      .backgroundColor((direction < 0']
  ];
  for (const [name, before, after] of railMutations) {
    const mutated = cards.replace(before, after);
    assert.ok(mutated !== cards && assert.throws(() => contractRail(mutated), assert.AssertionError, name) === undefined,
      'rail mutation anchor: ' + name);
  }
  console.log('PASS ' + railMutations.length + ' attachment rail arrow mutations');
  console.log('PASS seven attachment layout and interaction mutations');
  console.log('PASS eight attachment failure-state mutations');
  console.log('PASS eight attachment pending-state mutations');
}
console.log('PASS receipt-backed native attachment rail and metadata');
