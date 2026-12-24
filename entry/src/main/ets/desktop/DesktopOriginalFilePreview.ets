import { DesktopHostActions, desktopHostItems } from './DesktopHostActions';
import { getBoolean, getString } from 'connection';
import {
  DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER,
  DesktopNativePluginSurface
} from './DesktopNativePluginSurface';

interface OriginalFilePayload {
  path: string;
  name: string;
  line: number;
}

const ORIGINAL_FILE_PLUGIN: string = 'dsh-better-sidebar';

@Component
export struct DesktopOriginalFilePreview {
  @Prop @Watch('sync') launchUrl: string = '';
  @Prop @Watch('sync') sessionId: string = '';
  @Prop @Watch('sync') path: string = '';
  @Prop @Watch('sync') name: string = '';
  @Prop @Watch('sync') line: number = 0;
  @Prop @Watch('sync') shown: boolean = false;
  host?: DesktopHostActions;

  @State private target: string = '';
  private alive: boolean = false;
  private version: number = 0;

  aboutToAppear(): void {
    this.alive = true;
    this.sync();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.version += 1;
    this.target = '';
  }

  private sync(): void {
    const version: number = ++this.version;
    this.target = '';
    setTimeout((): void => { void this.probe(version); }, 0);
  }

  private async probe(version: number): Promise<void> {
    const host = this.host;
    if (!this.alive || version !== this.version || !this.shown || host === undefined ||
      this.path.length === 0 || this.sessionId.length === 0 || this.launchUrl.length === 0) {
      return;
    }
    const payload: OriginalFilePayload = { path: this.path, name: this.name, line: this.line };
    try {
      const result = await host.call('pluginManager/listPlugins');
      if (!this.alive || version !== this.version || this.host !== host || !result.ok) { return; }
      const enabled = desktopHostItems(result).some((row: Object): boolean =>
        getString(row, 'moduleName') === ORIGINAL_FILE_PLUGIN && getBoolean(row, 'enabled') === true);
      if (enabled) { this.target = JSON.stringify(payload); }
    } catch (_) {
      // 原生文件预览仍可使用。
    }
  }

  build() {
    if (this.target.length > 0) {
      DesktopNativePluginSurface({
        launchUrl: this.launchUrl,
        sessionId: this.sessionId,
        mode: DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER,
        menuTarget: this.target,
        onClose: () => {
          this.target = '';
        }
      })
        .width('100%')
        .height('100%')
    }
  }
}
