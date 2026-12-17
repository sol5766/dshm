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
  for (const marker of [
    '.width(240).height(64).padding({ left: 12, right: 12 })',
    '.width(28).height(28)', 'Row({ space: 10 })', 'DESKTOP_RADIUS_LG',
    'DESKTOP_TYPE_BODY', 'DESKTOP_TYPE_TABLE_LINE', 'DESKTOP_TYPE_SMALL', 'FILE_META_LINE',
    'desktop_surface_label_primary', 'desktop_surface_label_tertiary', 'desktop_hairline_l2',
    'desktop_surface_layer2', 'desktop_surface_hover_solid', '.width(18).height(18)',
    'dsh_dock_close_fill', '.width(12).height(12)', 'desktop_attachment_remove_ink',
    'this.picture === undefined ? 6 : 4', '!this.hovered && !this.focused',
    'motionDuration(200', '.enabled(!this.busy)', 'this.onRemove(this.receiptId)',
    'this.focused = true', 'this.focused = false', ".scrollBar(BarState.Off)",
    'maxEdge: 64', "messageGallery: 'tile'", 'onOpen: this.onOpen'
  ]) assert.ok(body.includes(marker), marker);
}

function contractThumbnail(input) {
  assert.ok(!input.includes('Text(this.thumbnailStatus()'), 'failed and pending states drop the text label');
  const glyph = input.slice(input.indexOf('private FailureGlyph('), input.indexOf('\n  }', input.indexOf('private FailureGlyph(')));
  assert.match(glyph, /Image\(\$r\('app\.media\.dsh_action_card_warning'\)\)/);
  assert.match(glyph, /\.width\(20\)\.height\(20\)/);
  assert.match(glyph, /\.colorFilter\(\$r\('app\.color\.desktop_state_error_primary'\)\)/);
  assert.match(glyph, /\.accessibilityLevel\('no'\)/);
  assert.ok(input.includes('.opacity(this.thumbnailFailed ? 0.4 : 1)'), 'the failed picture dims to 0.4');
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

contract(composer, card);
contractThumbnail(thumbnail);
contractPending(thumbnail, cards);
geometry();
const meta = executable(extract(cards, 'function draftFileMeta(') + '\ndraftFileMeta');
assert.equal(meta('a.b/README', '0B'), '0B');
assert.equal(meta('a.b\\budget.xlsx', '4.2KB'), 'XLSX 4.2KB');
assert.equal(meta('draft.abcdefghi', '1.0MB'), 'ABCDEFGH 1.0MB');
compareUpstream();
if (process.argv.includes('--self-test')) {
  for (const [before, after] of [
    ['bottom: 6', 'bottom: 12'], ['.margin({ bottom: 12 })', ''], ['.margin({ top: 12 })', ''],
    ['.width(240)', '.width(138)'], ['.width(28)', '.width(16)'], ['!this.focused', 'true'],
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
    ['app.media.dsh_action_card_warning', 'app.media.dsh_dock_close_fill'],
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
  console.log('PASS seven attachment layout and interaction mutations');
  console.log('PASS eight attachment failure-state mutations');
  console.log('PASS eight attachment pending-state mutations');
}
console.log('PASS receipt-backed native attachment rail and metadata');
