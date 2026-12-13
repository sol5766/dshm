import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';

/**
 * 第三方原版设置分区目录的镜像与持久化。
 *
 * 【为什么要有这一层】原生设置导航要列出插件贡献的 `settings.section`，但宿主没有分区
 * 清单（`settings/describe` 只有配置命名空间），清单只有插件面（`mode=settings`）能读到。
 * 所以：插件面报一次 → 宿主记在这里 → 下次打开设置（含冷启）导航就有条目，不必每次都
 * 先把原版设置面打开一遍。
 *
 * 键按 host origin 分开：不同宿主装的插件不同，不能把 A 宿主的「费用」带到 B 宿主里。
 * 值用 `encodeURIComponent(id)=encodeURIComponent(label)` 以 `&` 连接的单行串：Preferences
 * 把值当纯文本落盘，换行 / 控制字符会把存储写坏（真机上出现过 `.broken` 文件），
 * 所以这里只写 ASCII，解析时再解码。
 */
const PLUGIN_SECTIONS_STORE: string = 'dshm_desktop_plugin_nav_sections';
const PLUGIN_SECTIONS_MAX: number = 8192;

/** AppStorage 键：设置壳按它镜像导航；宿主按同一键读写与持久化。 */
export const PLUGIN_SECTIONS_KEY: string = 'dshPluginSettingsSections';

/** 读回某个宿主上次记住的分区目录；没有 / 损坏 / 超长都按空串处理。 */
export function readDesktopPluginSections(context: common.Context, origin: string): string {
  if (!origin) { return ''; }
  try {
    const text = preferences.getPreferencesSync(context, { name: PLUGIN_SECTIONS_STORE }).getSync(origin, '');
    if (typeof text !== 'string' || text.length === 0 || text.length > PLUGIN_SECTIONS_MAX) { return ''; }
    return text;
  } catch (_) { return ''; }
}

/** 记住某个宿主的分区目录；空串表示清掉（例如宿主换成了没有插件分区的那个）。 */
export function saveDesktopPluginSections(context: common.Context, origin: string, value: string): void {
  if (!origin || value.length > PLUGIN_SECTIONS_MAX) { return; }
  try {
    const store = preferences.getPreferencesSync(context, { name: PLUGIN_SECTIONS_STORE });
    if (store.getSync(origin, '') === value) { return; }
    if (value.length > 0) { store.putSync(origin, value); } else { store.deleteSync(origin); }
    store.flush().catch((): void => {});
  } catch (_) {}
}
