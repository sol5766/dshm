import { MdSpan, WatchArcRow } from '../remote/WatchMarkdown';

// 逐行使用 Builder，避免为每一行再创建一个带状态的组件。
@Builder
function renderRichSpans(spans: MdSpan[], baseSize: number, baseColor: string, isHeading: boolean = false, maxLines?: number) {
  Text() {
    Repeat(spans).each((rich: RepeatItem<MdSpan>) => {
      Span(rich.item.text)
        .fontSize(rich.item.code ? Math.max(11, baseSize - 1) : baseSize)
        .fontWeight((isHeading || rich.item.bold) ? FontWeight.Bold : FontWeight.Normal)
        .fontStyle(rich.item.italic ? FontStyle.Italic : FontStyle.Normal)
        .fontFamily(rich.item.code ? 'monospace' : 'HarmonyOS Sans')
        .fontColor(
          rich.item.code ? '#7DD3FC'
            : (rich.item.link ? '#60A5FA'
            : (rich.item.bold ? '#FFFFFF' : baseColor))
        )
    }).key((_sp: MdSpan, idx: number) => idx.toString())
  }
  .width('100%')
  .lineHeight(isHeading ? baseSize + 5 : baseSize + 6)
  .textAlign(TextAlign.Start)
  .maxLines(maxLines)
  .textOverflow({ overflow: TextOverflow.Ellipsis })
}

@Builder
export function buildWatchMessageRow(row: WatchArcRow) {
  if (row.isUser) {
    // 只有用户发的消息带气泡，下方轻巧展示发送时间
    Column({ space: 2 }) {
      Text(row.plainText)
        .fontSize(12.5)
        .lineHeight(18)
        .fontColor('#EFF6FF')
        .textAlign(TextAlign.Start)
        .padding({ left: 11, right: 11, top: row.isFirstOfBlock ? 6 : 0, bottom: row.isLastOfBlock ? 6 : 0 })
        .width(row.isFirstOfBlock && row.isLastOfBlock ? 'auto' : '86%')
        .borderRadius({
          topLeft: row.isFirstOfBlock ? 14 : 0, topRight: row.isFirstOfBlock ? 14 : 0,
          bottomLeft: row.isLastOfBlock ? 14 : 0, bottomRight: row.isLastOfBlock ? 14 : 0
        })
        .backgroundColor('#172554')
        .constraintSize({ maxWidth: '86%' })
      if (row.timeText) {
        Text(row.timeText)
          .fontSize(9.5)
          .fontColor('#64748B')
          .padding({ right: 4 })
      }
    }
    .width('88%')
    .alignItems(HorizontalAlign.End)
    .padding({ top: row.gapBefore })
  } else if (row.timeText && !row.plainText && row.spans.length === 0 && row.kind === 'paragraph') {
    Row() {
      Text(row.timeText)
        .fontSize(9.5)
        .fontColor('#64748B')
    }
    .width('84%')
    .padding({ top: row.gapBefore })
  } else if (row.kind === 'table' && row.tableRows && row.tableRows.length > 0) {
    // 整张表格作为一张整体卡片参与 ArcList 缩放，不再按行拆开拉扯；列数 >= 4 支持横向滚动
    if ((row.tableRows[0] ? row.tableRows[0].length : 0) >= 4) {
      Scroll() {
        Column() {
          Repeat(row.tableRows).each((line: RepeatItem<string[]>) => {
            Row() {
              Repeat(line.item).each((td: RepeatItem<string>) => {
                Text(td.item || ' ')
                  .constraintSize({ minWidth: 64, maxWidth: 112 })
                  .fontSize(line.index === 0 ? 10.5 : 10)
                  .lineHeight(14)
                  .fontWeight(line.index === 0 ? FontWeight.Bold : FontWeight.Normal)
                  .fontColor(line.index === 0 ? '#FFFFFF' : '#E2E8F0')
                  .textAlign(TextAlign.Start)
                  .maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .padding({ left: 6, right: 6, top: 5, bottom: 5 })
                  .border({
                    width: { left: td.index > 0 ? 0.5 : 0 },
                    color: '#22FFFFFF'
                  })
              }).key((_cell: string, idx: number) => idx.toString())
            }
            .backgroundColor(line.index === 0 ? '#1A2740' : (line.index % 2 === 1 ? '#0E1523' : '#0A0F1A'))
            .border({
              width: { bottom: line.index < (row.tableRows ? row.tableRows.length - 1 : 0) ? 0.5 : 0 },
              color: '#26FFFFFF'
            })
          }).key((_r: string[], idx: number) => idx.toString())
        }
        .alignItems(HorizontalAlign.Start)
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .width('86%')
      .margin({ top: row.gapBefore })
      .borderRadius(10)
      .clip(true)
      .border({ width: 0.6, color: '#2EFFFFFF' })
    } else {
      Column() {
        Repeat(row.tableRows).each((line: RepeatItem<string[]>) => {
          Row() {
            Repeat(line.item).each((td: RepeatItem<string>) => {
              Text(td.item || ' ')
                .layoutWeight(1)
                .fontSize(line.index === 0 ? 10.5 : 10)
                .lineHeight(14)
                .fontWeight(line.index === 0 ? FontWeight.Bold : FontWeight.Normal)
                .fontColor(line.index === 0 ? '#FFFFFF' : '#E2E8F0')
                .textAlign(TextAlign.Start)
                .maxLines(3)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .padding({ left: 6, right: 6, top: 5, bottom: 5 })
                .border({
                  width: { left: td.index > 0 ? 0.5 : 0 },
                  color: '#22FFFFFF'
                })
            }).key((_cell: string, idx: number) => idx.toString())
          }
          .width('100%')
          .backgroundColor(line.index === 0 ? '#1A2740' : (line.index % 2 === 1 ? '#0E1523' : '#0A0F1A'))
          .border({
            width: { bottom: line.index < (row.tableRows ? row.tableRows.length - 1 : 0) ? 0.5 : 0 },
            color: '#26FFFFFF'
          })
        }).key((_r: string[], idx: number) => idx.toString())
      }
      .width('84%')
      .margin({ top: row.gapBefore })
      .borderRadius(10)
      .clip(true)
      .border({ width: 0.6, color: '#2EFFFFFF' })
    }
  } else if (row.kind === 'code') {
    Text(row.plainText || ' ')
      .width('86%')
      .fontSize(11)
      .lineHeight(15)
      .fontFamily('monospace')
      .fontColor('#BAE6FD')
      .textAlign(TextAlign.Start)
      .padding({
        left: 10,
        right: 10,
        top: row.isFirstOfBlock ? 6 : 1,
        bottom: row.isLastOfBlock ? 6 : 1
      })
      .margin({ top: row.gapBefore })
      .backgroundColor('#0E1420')
      .borderRadius({
        topLeft: row.isFirstOfBlock ? 8 : 0,
        topRight: row.isFirstOfBlock ? 8 : 0,
        bottomLeft: row.isLastOfBlock ? 8 : 0,
        bottomRight: row.isLastOfBlock ? 8 : 0
      })
  } else if (row.kind === 'bullet') {
    Row({ space: 5 }) {
      Text(row.marker || ' ')
        .fontSize(13)
        .fontWeight(FontWeight.Medium)
        .fontColor('#94A3B8')
        .width(12)
        .textAlign(TextAlign.Start)
      Column() {
        renderRichSpans(row.spans, 13, row.isError ? '#EF4444' : '#F8FAFC', false, 1)
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
    }
    .width('84%')
    .padding({ top: row.gapBefore })
    .alignItems(VerticalAlign.Center)
  } else if (row.kind === 'quote') {
    Row() {
      renderRichSpans(row.spans, 12.5, '#CBD5E1', false, 1)
    }
    .width('84%')
    .padding({ left: 8, top: row.gapBefore + 1, bottom: 1 })
    .border({ width: { left: 2 }, color: '#475569' })
  } else if (row.kind === 'heading') {
    Row() {
      renderRichSpans(row.spans, row.level <= 2 ? 14.5 : 13.5, '#FFFFFF', true, 1)
    }
    .width('84%')
    .padding({ top: row.gapBefore })
  } else {
    Row() {
      renderRichSpans(row.spans, 13, row.isError ? '#EF4444' : '#F8FAFC', false, 1)
    }
    .width('84%')
    .padding({ top: row.gapBefore })
  }
}
