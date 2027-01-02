/**
 * 应用图标（AppGallery 动态图标）能力封装。
 *
 * 仅通过官方 `appInfoManager` 查询 / 选择 / 禁用动态图标：
 *   · queryDynamicIcons()：返回 AppGallery 侧配置的可用图标；
 *   · selectDynamicIcon(iconId)：切换到指定图标；
 *   · disableDynamicIcon()：恢复默认图标。
 *
 * 注意：API 只接受 iconId（AppGallery 提供的图标），没有上传本地任意图片的公开接口。
 */
import { appInfoManager } from '@kit.AppGalleryKit';
import { BusinessError } from '@kit.BasicServicesKit';

export interface AppIconOption {
  iconId: string;
  iconUrl: string;
  enabled: boolean;
}

export interface AppIconQueryResult {
  ok: boolean;
  icons: AppIconOption[];
  message: string;
}

/** 把动态图标相关 BusinessError 转成可读文案。 */
export function dynamicIconErrorText(error: Object | undefined): string {
  const be = error as BusinessError | undefined;
  const code: number = be !== undefined && be.code !== undefined ? Number(be.code) : 0;
  const raw: string = be !== undefined && be.message !== undefined ? String(be.message) : String(error);
  if (code === 1006800001) {
    return `AppGallery 服务连接失败（${code}）`;
  }
  if (code === 1006800009) {
    return `系统内部错误（${code}）`;
  }
  if (code === 1006800010) {
    return '没有可用的动态图标数据（AppGallery / 当前安装包尚未配置）';
  }
  if (code === 1006800011) {
    return `切换动态图标失败（${code}）`;
  }
  if (code === 1006800012) {
    return `恢复默认图标失败（${code}）`;
  }
  if (code === 1006800013) {
    return '当前正在使用主题自定义图标，无法切换动态图标（1006800013）';
  }
  if (code !== 0) {
    return `动态图标服务错误（${code}${raw.length > 0 ? '：' + raw : ''}）`;
  }
  return raw.length > 0 ? raw : '未知错误';
}

/** 查询可用动态图标；不抛出异常，失败时返回 ok=false + 可读原因。 */
export async function queryDynamicIconsSafe(): Promise<AppIconQueryResult> {
  try {
    const list: appInfoManager.DynamicIconInfo[] = await appInfoManager.queryDynamicIcons();
    const icons: AppIconOption[] = [];
    for (let i: number = 0; i < list.length; i++) {
      const item: appInfoManager.DynamicIconInfo = list[i];
      icons.push({
        iconId: item.iconId,
        iconUrl: item.iconUrl,
        enabled: item.enabled === true
      });
    }
    if (icons.length === 0) {
      return { ok: true, icons: icons, message: '查询成功，但返回 0 个可用动态图标' };
    }
    let enabledId: string = '';
    for (let i: number = 0; i < icons.length; i++) {
      if (icons[i].enabled) {
        enabledId = icons[i].iconId;
        break;
      }
    }
    const suffix: string = enabledId.length > 0 ? `；当前使用：${enabledId}` : '；当前使用默认图标';
    return { ok: true, icons: icons, message: `查询到 ${icons.length} 个可用动态图标${suffix}` };
  } catch (e) {
    return { ok: false, icons: [], message: `查询失败：${dynamicIconErrorText(e as Object)}` };
  }
}

/** 切换动态图标；返回空串=成功，否则为失败原因。 */
export async function selectDynamicIconSafe(iconId: string): Promise<string> {
  if (iconId.length === 0) {
    return 'iconId 为空';
  }
  try {
    await appInfoManager.selectDynamicIcon(iconId);
    return '';
  } catch (e) {
    return dynamicIconErrorText(e as Object);
  }
}

/** 恢复默认图标；返回空串=成功，否则为失败原因。 */
export async function disableDynamicIconSafe(): Promise<string> {
  try {
    await appInfoManager.disableDynamicIcon();
    return '';
  } catch (e) {
    return dynamicIconErrorText(e as Object);
  }
}
