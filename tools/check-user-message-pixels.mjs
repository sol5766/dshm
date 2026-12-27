#!/usr/bin/env node
// Stock .40 reference: UserMessageBubble.module.css, MessageItem.module.css,
// MessageIconActions.module.css and the content typography rules in the theme.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'

const read = name => readFileSync(new URL('../entry/src/main/ets/desktop/' + name + '.ets', import.meta.url), 'utf8')
const code = text => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/\s+/g, ' ')
const between = (text, from, to) => {
  const start = text.indexOf(from)
  const end = text.indexOf(to, start + from.length)
  assert.ok(start >= 0 && end > start, 'missing user message source boundary ' + from)
  return text.slice(start, end)
}
const sources = {
  actions: read('DesktopUserMessageActions'),
  message: between(read('DesktopConversationPane'), 'private Message(item:', 'private hoverRow('),
  plain: between(read('DesktopConversationPane'), 'private PlainUserMessage(', 'private assistantQuoteOwner('),
  rich: between(read('DesktopReferenceMessage'), '}.key(this.nodeKey).fontSize(this.bodySize)', 'if (this.referenceLabels.length > 0)'),
  theme: read('DesktopTheme'),
  maxWidth: between(read('DesktopConversationPane'), 'private userBubbleMaxWidth():', 'private PlainUserMessage('),
  attachments: between(read('DesktopConversationPane'), 'private UserAttachments(', 'private messageNeedsReferenceBody('),
}

function check({ actions, message, plain, rich, theme, maxWidth, attachments }) {
  const themeFn = name => between(theme, 'export function ' + name, '\n}').replace('export ', '') + '\n}'
  const renderer = runInNewContext(stripTypeScriptTypes([
    themeFn('desktopContentFontDelta'), themeFn('desktopSecondaryFontSize'),
    'class RowState {', between(actions, 'private revealed()', '\n  }'), '}\n}',
    '({ desktopContentFontDelta, desktopSecondaryFontSize, state: new RowState() })',
  ].join('\n')))
  for (const [size, bubbleHeight, clockFont, clockHeight] of [
    [12, 40, 11, 22], [14, 42, 13, 24], [16, 44, 14, 26], [18, 46, 16, 28],
  ]) {
    const delta = renderer.desktopContentFontDelta(size)
    assert.equal(22 + delta + 20, bubbleHeight)
    assert.equal(renderer.desktopSecondaryFontSize(size), clockFont)
    assert.equal(24 + delta, clockHeight)
  }
  const row = code(actions)
  const body = code(message)
  assert.ok(body.includes('Column({ space: item.speaker === Speaker.USER ? 6 : 16 })'))
  const prefix = between(body, 'if (this.beforeExtent(originalUser, pendingInbox, false) > 0)', 'Column({ space: 8 })')
  assert.ok(prefix.includes('Row() {} .width(this.beforeExtent(originalUser, pendingInbox, true))'))
  assert.ok(prefix.includes('.height(this.beforeExtent(originalUser, pendingInbox, false))'))
  assert.ok(prefix.includes('.hitTestBehavior(HitTestMode.None).accessibilityLevel(\'no-hide-descendants\')'))
  assert.ok(prefix.includes('this.recordBeforeArea(sourceSession, originalUser, pendingInbox, area, true)'))
  assert.doesNotMatch(prefix, /\.margin\(|\.padding\(|Web\(|DesktopNativePluginSurface\(/)
  // 前置占位与气泡间距固定 6vp（用户行 Column space），占位 Row 纯占位：不接命中、不进无障碍树。
  assert.ok(body.includes('Column({ space: item.speaker === Speaker.USER ? 6 : 16 })'))
  assert.ok(prefix.includes('Row() {}') && prefix.includes('.hitTestBehavior(HitTestMode.None)') &&
    prefix.includes(".accessibilityLevel('no-hide-descendants')"))
  // 用户气泡/内容宽上限 min(0.702W, 82%)（MessageItem.module.css userStack 口径）。
  const clamp = code(maxWidth)
  assert.ok(clamp.includes('const scaled = Math.round(width * 0.702);'), 'bubble max width must clamp to 0.702W')
  assert.ok(clamp.includes('const percent = Math.round(width * 0.82);'), 'bubble max width must clamp to 82%')
  assert.ok(clamp.includes('return scaled > percent ? percent : scaled;'), 'bubble max width must take the smaller of the two clamps')
  assert.ok(body.indexOf('this.UserAttachments(') > body.indexOf('this.beforeExtent('))
  // 用户附件按附件总数判定多附件（1 图 + 文件也走 tile），不按图片张数。
  assert.ok(body.includes('this.UserAttachments(item, attachments, attachments.length > 1,'),
    'user attachments must switch to tile mode by total attachment count')
  const media = code(attachments)
  assert.ok(media.includes('Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } })'),
    'user attachment grid must use 8vp gap')
  assert.doesNotMatch(media, /\.margin\(/, 'user attachment items must not add per-item margin')
  assert.ok(media.includes('maxEdge: multipleImages ? 64 : 240') && media.includes("messageGallery: multipleImages ? 'tile' : 'single'"))
  assert.ok(body.includes('HorizontalAlign.End : HorizontalAlign.Start'))
  assert.doesNotMatch(body + row, /onOriginalUserBefore|showOriginalUserBefore/)
  for (const kind of ['Images', 'Text', 'TextNode', 'Content']) assert.ok(body.includes('showUserSlot' + kind + ':'))
  assert.ok(row.includes('@Prop questionReplyStyle: boolean = false;'), 'question reply style must default off')
  assert.ok(row.includes('.fontSize(this.clockFontSize()) .lineHeight(this.clockLineHeight())'))
  assert.ok(row.includes('this.questionReplyStyle ? Fs.COMPACT : desktopSecondaryFontSize(this.bodySize)'))
  assert.ok(row.includes('this.questionReplyStyle ? DESKTOP_TYPE_BODY_LINE : 24 + desktopContentFontDelta(this.bodySize)'))
  assert.ok(row.includes('.margin({ right: this.clockMarginRight() }).maxLines(1)') && row.includes('ACTION_BAR_GAP: number = 8;'))
  assert.ok(row.includes('this.questionReplyStyle ? Sp.XS : Sp.M'))
  assert.ok(row.includes('.width(this.actionSide()).height(this.actionSide()).padding(0).borderRadius(Radius.S)'))
  assert.ok(row.includes('private actionSide(): number { return this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14; }'))
  assert.ok(row.includes('.width(this.glyphSide()).height(this.glyphSide())'))
  assert.ok(row.includes('private glyphSide(): number { return this.questionReplyStyle ? QUESTION_REPLY_GLYPH_SIDE : this.bodySize + 1; }'))
  assert.ok(row.includes('Math.max(this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14, this.slotHeight)'))
  assert.ok(row.includes('.padding({ right: this.questionReplyStyle ? Sp.XS : 0 })'))
  assert.ok(row.includes("this.actionHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent"))
  assert.ok(row.includes('.enabled(this.text.length > 0)') && !row.includes('.opacity(this.text.length'),
    'empty user text copy must use native enabled(false) single-layer dim without extra opacity')
  assert.ok(row.includes('this.actionHovered = hovered && this.text.length > 0;'), 'disabled copy must suppress hover background and foreground')
  assert.match(row, /colorFilter\(this\.actionHovered \? \$r\('app\.color\.desktop_surface_label_secondary'\) : \$r\('app\.color\.desktop_surface_label_tertiary'\)\)/)
  assert.ok(row.includes('motionDuration(80,') && row.includes('this.copyMessage();'))
  for (const [source, size] of [[plain, 'this.typography.textSize'], [rich, 'this.bodySize']]) {
    const body = code(source)
    assert.ok(body.includes('.lineHeight(22 + desktopContentFontDelta(' + size + '))'))
    assert.ok(body.includes(".fontColor($r('app.color.desktop_surface_label_primary'))"))
    assert.ok(body.includes(".backgroundColor($r('app.color.user_bubble_fill'))"))
    assert.ok(body.includes('.padding({ left: 16, right: 16, top: 10, bottom: 10 })') && body.includes('borderRadius(Radius.XL)'))
  }
  const { state } = renderer
  state.revealOnHover = true
  for (const flag of ['messageHovered', 'actionFocused', 'extensionFocused', 'pluginActionHeld']) {
    assert.ok(!state.revealed())
    state[flag] = true
    assert.ok(state.revealed(), flag)
    state[flag] = false
  }
  state.revealOnHover = false
  assert.ok(state.revealed())
}

check(sources)
if (process.argv.includes('--self-test')) {
  const mutations = [
    ['message', 'Speaker.USER ? 6 : 16', 'Speaker.USER ? 8 : 16'],
    ['message', 'if (this.beforeExtent(originalUser, pendingInbox, false) > 0)', 'if (true)'],
    ['message', 'Row() {}', 'Row() {}.margin({ bottom: 6 })'],
    ['message', 'pendingInbox, area, true', 'pendingInbox, area, false'],
    ['message', 'showUserSlotImages:', 'showOriginalUserBefore:'],
    ['plain', '22 + desktopContentFontDelta(this.typography.textSize)', '22'],
    ['rich', '22 + desktopContentFontDelta(this.bodySize)', '22'],
    ['actions', 'desktopSecondaryFontSize(this.bodySize)', 'this.bodySize - 1'],
    ['actions', 'questionReplyStyle ? Fs.COMPACT :', 'questionReplyStyle ? Fs.CAPTION :'],
    ['actions', 'questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14;', 'questionReplyStyle ? this.bodySize + 14 : this.bodySize + 14;'],
    ['actions', 'questionReplyStyle ? QUESTION_REPLY_GLYPH_SIDE : this.bodySize + 1;', 'questionReplyStyle ? this.bodySize + 1 : this.bodySize + 1;'],
    ['actions', '.padding({ right: this.questionReplyStyle ? Sp.XS : 0 })', ''],
    ['actions', 'desktop_surface_hover', 'workspace_selection'],
    ['actions', '.enabled(this.text.length > 0)', '.enabled(this.text.length > 0)\n        .opacity(this.text.length > 0 ? 1 : 0.4)'],
    ['actions', 'this.actionHovered = hovered && this.text.length > 0;', 'this.actionHovered = hovered;'],
    ['actions', 'this.pluginActionHeld;', 'false;'],
    ['actions', 'this.actionFocused ||', 'false ||'],
    ['theme', 'bodySize - 2', 'bodySize - 1'],
    ['maxWidth', 'width * 0.702', 'width * 0.72'],
    ['maxWidth', 'scaled > percent ? percent : scaled', 'scaled'],
    ['message', 'attachments.length > 1', 'attachments.length > 0'],
    ['attachments', 'LengthMetrics.vp(8), cross: LengthMetrics.vp(8)', 'LengthMetrics.vp(6), cross: LengthMetrics.vp(8)'],
    ['attachments', ".width('100%').constraintSize", ".margin({ bottom: 6 }).width('100%').constraintSize"],
  ]
  for (const [name, from, to] of mutations) {
    const changed = sources[name].replace(from, to)
    assert.notEqual(changed, sources[name], from)
    assert.throws(() => check({ ...sources, [name]: changed }), assert.AssertionError)
  }
  console.log('PASS', mutations.length, 'pixel and visibility regressions rejected')
}
console.log('PASS user bubbles, timestamps, copy glyph and action visibility at 12/14/16/18')
