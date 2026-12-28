export interface WatchAgentHeaderParams {
  title: string;
  subtitle: string;
}

@Builder
export function buildWatchSettingsHeader() {
  Column() {
    Text('设置')
      .fontSize(15)
      .fontWeight(FontWeight.Bold)
      .fontColor('#F8FAFC')
      .textAlign(TextAlign.Center)
  }
  .width('100%')
  .padding({ top: 10, bottom: 2 })
  .alignItems(HorizontalAlign.Center)
}

@Builder
export function buildWatchProjectsHeader() {
  Column() {
    Text('选择项目')
      .fontSize(15)
      .fontWeight(FontWeight.Bold)
      .fontColor('#F8FAFC')
      .textAlign(TextAlign.Center)
  }
  .width('100%')
  .padding({ top: 10, bottom: 2 })
  .alignItems(HorizontalAlign.Center)
}

export interface WatchChatMenuHeaderParams {
  title: string;
  subtitle: string;
}

@Builder
export function buildWatchChatMenuHeader(params: WatchChatMenuHeaderParams) {
  Column({ space: 2 }) {
    Text(params.title || '菜单')
      .fontSize(15)
      .fontWeight(FontWeight.Bold)
      .fontColor('#F8FAFC')
      .maxLines(1)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
      .textAlign(TextAlign.Center)
    if (params.subtitle) {
      Text(params.subtitle)
        .fontSize(10.5)
        .fontColor('#94A3B8')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.Center)
    }
  }
  .width('100%')
  .padding({ left: 26, right: 26, top: 10, bottom: 2 })
  .alignItems(HorizontalAlign.Center)
}

@Builder
export function buildWatchAgentHeader(params: WatchAgentHeaderParams) {
  Column({ space: 3 }) {
    Text(params.title)
      .fontSize(16)
      .fontWeight(FontWeight.Bold)
      .fontColor('#F8FAFC')
      .textAlign(TextAlign.Center)
    if (params.subtitle) {
      Text(params.subtitle)
        .fontSize(12.5)
        .fontWeight(FontWeight.Medium)
        .fontColor('#94A3B8')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.Center)
    }
  }
  .width('100%')
  .padding({ left: 22, right: 22, top: 32, bottom: 2 })
  .alignItems(HorizontalAlign.Center)
}
