/**
 * 详情栏（Detail Pane）—— D3 §1 信息架构中「会话详情」的右侧分区。
 *
 * 分区：工具调用 / 子代理 / 交付物 / 目标 / 任务。
 * 每个分区都有**空态说明**（D3 §4 文案纪律：空态要说明"可以做什么"）。
 *
 * 数据由宿主注入（当前来自桩数据源）；分区标题与条数来自 appstate 的呈现契约。
 */

import {
  DetailKind,
  DetailLine,
  DetailSection,
  Fs,
  Radius,
  Sp,
  Sz
} from 'appstate';

@Component
export struct DetailPane {
  @Prop sections: DetailSection[] = [];
  /** 点击某一行（E130：把行文本交给宿主——先前的 (section,index) 让宿主拿不到文本，实现只能是空的） */
  onLineTap: (section: string, text: string) => void = () => {
  };

  @State collapsed: string[] = [];

  build() {
    Column() {
      List({ space: Sp.S }) {
        ForEach(this.sections, (section: DetailSection) => {
          ListItem() {
            this.sectionCard(section)
          }
        }, (section: DetailSection) => section.kind)
      }
      .fadingEdge(true)
      .layoutWeight(1)
      .width('100%')
      .padding(Sp.M)
      .scrollBar(BarState.Auto)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  sectionCard(section: DetailSection) {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Image(this.sectionSymbol(section.kind)).width(16).height(16)
          .width(16).height(16)

        Text(section.title)
          .fontSize(Fs.SECONDARY)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        Text(`${section.count}`)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .padding({ left: 6, right: 6, top: 1, bottom: 1 })
          .borderRadius(Radius.XS)
          .backgroundColor($r('sys.color.background_primary'))
        Text(this.isCollapsed(section.kind)
          ? $r('app.string.desktop_action_fold_expand')
          : $r('app.string.desktop_action_fold_collapse'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
      }
      .width('100%')
      .height(Sz.TOUCH_MIN)
      .onClick(() => {
        this.toggle(section.kind);
      })

      if (!this.isCollapsed(section.kind)) {
        if (section.lines.length === 0) {
          Text(section.emptyHint)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
            .padding({ left: Sp.S, bottom: Sp.XS })
        } else {
          ForEach(section.lines, (line: DetailLine, index: number) => {
            Text(this.lineText(line))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary'))
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
              .padding({ left: Sp.S, right: Sp.S, top: Sp.XS, bottom: Sp.XS })
              .borderRadius(Radius.XS)
              .onClick(() => {
                // E130：这一行的**文本**直接给宿主（视图知道自己渲染了什么）
                this.onLineTap(section.kind, this.lineText(line));
              })
          }, (line: DetailLine, index: number) => `${section.kind}-${index}`)
        }
      }
    }
    .width('100%')
    .padding({ bottom: Sp.S })
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_primary'))
  }

  private lineText(line: DetailLine): string {
    let out: string = '';
    for (let i = 0; i < line.parts.length; i++) {
      out += this.resText(line.parts[i]);
    }
    return out;
  }

  /** 片段可能是纯字符串（名字 / 数字）或资源；统一解析成最终文本 */
  private resText(value: ResourceStr): string {
    if (typeof value === 'string') {
      return value;
    }
    const context = this.getUIContext().getHostContext();
    return context === undefined ? '' : context.resourceManager.getStringSync(value.id);
  }

  private isCollapsed(kind: string): boolean {
    return this.collapsed.indexOf(kind) >= 0;
  }

  private toggle(kind: string): void {
    const out: string[] = [];
    let found: boolean = false;
    for (let i = 0; i < this.collapsed.length; i++) {
      if (this.collapsed[i] === kind) {
        found = true;
      } else {
        out.push(this.collapsed[i]);
      }
    }
    if (!found) {
      out.push(kind);
    }
    this.collapsed = out;
  }

  private sectionSymbol(kind: DetailKind): Resource {
    if (kind === DetailKind.TOOL) {
      return $r('app.media.dsh_settings_plugins');
    }
    if (kind === DetailKind.SUBAGENT) {
      return $r('app.media.dsh_team_users_outline');
    }
    if (kind === DetailKind.DELIVERABLE) {
      return $r('app.media.dsh_file_type_markdown');
    }
    if (kind === DetailKind.GOAL) {
      return $r('app.media.dsh_remote_feedback_check');
    }
    return $r('app.media.dsh_plan_mode_icon');
  }
}
