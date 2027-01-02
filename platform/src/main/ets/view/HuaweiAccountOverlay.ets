/**
 * 华为账号/云同步统一浮层（三端共用）。
 *
 * 三端壳只维护一个 `accountCenterMode` 状态，并挂载这一个组件：
 *   · account        → 华为账号中心（登录/退出/账号信息）
 *   · cloud          → 云备份与云同步设置
 *   · plugins        → 仅插件恢复精简面板（Web 侧「从云端恢复插件」入口）
 * 面板的打开/关闭与桥接分派都在 `HuaweiAccountCenter`，壳里不再各自保留两套 if 分支。
 */
import { HuaweiAccountPanel } from './HuaweiAccountPanel';
import { CloudSyncSettings } from './CloudSyncSettings';
import {
  ACCOUNT_PANEL_ACCOUNT,
  ACCOUNT_PANEL_CLOUD,
  ACCOUNT_PANEL_PLUGIN_RESTORE
} from '../account/HuaweiAccountCenter';

@Component
export struct HuaweiAccountOverlay {
  @Prop mode: string = '';
  onClose: () => void = (): void => {};

  build() {
    Stack() {
      if (this.mode === ACCOUNT_PANEL_ACCOUNT) {
        HuaweiAccountPanel({
          onClose: this.onClose
        })
      } else if (this.mode === ACCOUNT_PANEL_PLUGIN_RESTORE) {
        CloudSyncSettings({
          pluginOnly: true,
          onClose: this.onClose
        })
      } else if (this.mode === ACCOUNT_PANEL_CLOUD) {
        CloudSyncSettings({
          pluginOnly: false,
          onClose: this.onClose
        })
      }
    }
    .width('100%')
    .height('100%')
  }
}
