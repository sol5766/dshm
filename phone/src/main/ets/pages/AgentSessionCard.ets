/**
 * 端侧 A2A Agent UI 卡片页（AgentUIExtensionAbility 加载）。
 *
 * 由 AgentUIExtAbility 通过 LocalStorage 注入 agentView / agentQuery；
 * 用户点击按钮拉起 DSHM 主窗并携带 dshAction=new-session。
 */
import { common, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@kit.BasicServicesKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-A2A-UI';

let storage: LocalStorage = new LocalStorage();

@Entry(storage)
@Component
struct AgentSessionCard {
  @LocalStorageProp('agentView') view: string = 'newSession';
  @LocalStorageProp('agentQuery') agentQuery: string = '';
  @State private opened: boolean = false;

  private openDshm(): void {
    try {
      const ctx = getContext(this) as common.UIExtensionContext;
      const info = ctx.extensionAbilityInfo;
      const want: Want = {
        bundleName: info.bundleName,
        moduleName: info.moduleName,
        abilityName: 'EntryAbility',
        parameters: {
          dshAction: 'new-session'
        }
      };
      ctx.startAbility(want).then(() => {
        this.opened = true;
        ctx.terminateSelf().catch(() => {});
      }).catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, '拉起 DSHM 失败 code=%{public}d msg=%{public}s', err.code, err.message);
      });
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '拉起 DSHM 异常：%{public}s', String(e));
    }
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Text('DSHM')
          .fontSize(18)
          .fontWeight(FontWeight.Bold)
          .fontColor($r('sys.color.font_primary'))
        Text(this.view === 'newSession' ? '新建 AI 会话' : '智能体')
          .fontSize(13)
          .fontColor($r('sys.color.font_secondary'))
      }
      .width('100%')

      Text(this.agentQuery.length > 0 ? this.agentQuery : '已收到新建 AI 会话请求')
        .fontSize(13)
        .fontColor($r('sys.color.font_secondary'))
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')

      Button(this.opened ? '已打开 DSHM' : '打开 DSHM 新建会话', { type: ButtonType.Capsule })
        .fontSize(14)
        .fontColor('#FFFFFFFF')
        .backgroundColor('#FF2FB98A')
        .width('100%')
        .onClick(() => {
          this.openDshm();
        })
    }
    .width('100%')
    .height('100%')
    .padding(16)
    .alignItems(HorizontalAlign.Start)
    .justifyContent(FlexAlign.Center)
    .backgroundColor($r('sys.color.background_secondary'))
  }
}
