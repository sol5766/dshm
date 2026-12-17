/**
 * 设置 · 插件清单（P4-2：官方 `settings-plugin-inventory`，**只读**）。
 *
 * ## 为什么它是独立分区而不是插件段的子页签
 *
 * 官方把它作为独立分区；两者回答的问题、承担的风险都不同：
 *   · 插件段 = 我要改什么（写操作，会影响运行）；
 *   · 清单 = 这里到底有什么（查证用，带关键词过滤）。
 * 分开之后"看一眼清单"不必冒误触的风险（P4-1 已把分区拆开，本轮把呈现也拆成组件）。
 *
 * ## 过滤是组件自己的状态
 *
 * 关键词只影响这一页的显示，不是导航状态、也不该让宿主重绘整页 ⇒ 放在组件内的 `@State`。
 */

import { Fs, PluginItem, Radius, Sp } from 'appstate';

@Component
export struct SettingsInventory {
  /** 插件清单（宿主投影后传入；本组件只读） */
  @Prop plugins: PluginItem[] = [];

  /** 关键词（空 = 全部） */
  @State filter: string = '';

  /** 关键词过滤后的清单：名称或 entryId 命中即保留 */
  private filtered(): PluginItem[] {
    const q: string = this.filter.trim().toLowerCase();
    if (q.length === 0) {
      return this.plugins;
    }
    const out: PluginItem[] = [];
    for (let i = 0; i < this.plugins.length; i++) {
      const p: PluginItem = this.plugins[i];
      if (p.moduleName.toLowerCase().includes(q) || p.entryId.toLowerCase().includes(q)) {
        out.push(p);
      }
    }
    return out;
  }

  private pluginStatusLabel(enabled: boolean): Resource {
    return enabled ? $r('app.string.desktop_settings_inventory_status_enabled') :
      $r('app.string.desktop_settings_inventory_status_disabled');
  }

  build() {
    // 【ArkUI 约束】组件的 build() 只能有一个根节点 ⇒ 多段内容包进 Column
    Column({ space: Sp.S }) {
      TextInput({ placeholder: $r('app.string.desktop_settings_inventory_filter_placeholder') })
        .fontSize(Fs.SECONDARY)
        .height(40)   // token-exempt: 过滤输入框高度（与设置页其它输入一致，未收敛）
        .width('100%')
        // R13 a11y #12：只有 placeholder 不够，补字段名读屏（WebUI 有可见/可读标签）。
        .accessibilityText($r('app.string.desktop_settings_inventory_filter_placeholder'))
        .onChange((value: string) => {
          this.filter = value;
        })

      ForEach(this.filtered(), (p: PluginItem) => {
        Row({ space: Sp.M }) {
          Row()
            .width(Sp.S)
            .height(Sp.S)
            // R13D-14：active 点改 WebUI 语义令牌 state-success-primary；inactive 仍 font_tertiary（是否换 desktop_todo_idle 待 lead）。
            .backgroundColor(p.phase === 'active' ? $r('app.color.desktop_state_success_primary') : $r('sys.color.font_tertiary'))
            .borderRadius(Radius.S)
          Column({ space: 2 }) {
            Text(p.moduleName)
              .fontSize(Fs.SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
            Text() {
              Span(p.entryId)
              Span(' · ')
              Span(this.pluginStatusLabel(p.enabled))
              if (p.phase.length > 0) {
                Span(` · ${p.phase}`)
              }
            }
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .layoutWeight(1)
          if (p.firstParty) {
            Text($r('app.string.desktop_settings_inventory_first_party'))
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.font_tertiary'))
              .padding({ left: 5, right: 5 })   // token-exempt: 徽标药丸内边距
              .borderRadius(5)   // token-exempt: 徽标药丸圆角
              .backgroundColor($r('app.color.desktop_settings_badge_fill'))
          }
        }
        .width('100%')
        .padding(Sp.M)
        .borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_settings_panel'))
      }, (p: PluginItem) => p.entryId)

      Text($r('app.string.desktop_settings_inventory_read_only_note'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
    }
    .width('100%')
  }
}
