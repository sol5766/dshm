/**
 * :cua 启动器 + 主进程权限探针（ArkTS 主进程侧）。
 *
 * ① 启动器：Host 写 `computer-control/start.request`，本模块轮询并拉起 CuaHelperAbility（process=":cua"）。
 * ② 权限探针：主进程直接 checkAccessTokenSync 两项系统权限并写入 `permission-probe.json`；
 *    Host 读这份文件即可展示授权状态，不需要为了读权限拉起 :cua（避免闪出透明执行端窗口）。
 * ③ 权限请求：Host 写 `permission.request` 时由主进程直接打开对应系统设置页（同样不拉起 :cua）；
 *    与 :cua 自身轮询之间用原子 rename 抢占，谁先拿到谁处理，不会重复弹两个设置页。
 *
 * 为什么用文件轮询：Host 运行在 Node 线程，调不到 UIAbility 的 startAbility / abilityAccessCtrl；
 * 沿用本仓 OpenLinkBridge / HmsSpeechBridge 的文件队列范式。300ms 轮询只做一次 accessSync，
 * 文件不存在即返回，冷启动与空闲成本可忽略；冷启动不写 start.request，因此不会自动拉起 :cua。
 */
import { abilityAccessCtrl, bundleManager, common, Permissions, Want } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@ohos.base';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/cua-launcher';
const POLL_MS: number = 300;
const PERMISSION_POLL_MS: number = 500;
/*
 * 探针心跳间隔：Host 侧 `PERMISSION_PROBE_STALE_MS = 30s` 会把超过 30 秒未更新的
 * permission-probe.json 判为陈旧并丢弃。这里只做「值变化才写」会让已授权状态在启动
 * 30 秒后集体失效（UI 重新要求去开启）；因此即使值不变也按 5s 刷新一次 updatedAt。
 */
const PERMISSION_PROBE_REFRESH_MS: number = 5000;
const HELPER_ABILITY: string = 'CuaHelperAbility';
const PERMISSION_REQUEST_FILENAME: string = 'permission.request';
const PERMISSION_PROBE_FILENAME: string = 'permission-probe.json';
const CONTROL_DEVICE_PERMISSION: Permissions = 'ohos.permission.CONTROL_DEVICE';
const SCREEN_CAPTURE_PERMISSION: Permissions = 'ohos.permission.CUSTOM_SCREEN_CAPTURE';
const ALLOW_USE_BM_PERMISSION: Permissions = 'ohos.permission.ALLOW_USE_BM';
const LOCAL_DEBUG_OTHER_APPS_PERMISSION: Permissions = 'ohos.permission.LOCAL_DEBUG_OTHER_APPS';
const ACCESS_USER_FULL_DISK_PERMISSION: Permissions = 'ohos.permission.ACCESS_USER_FULL_DISK';

interface PermissionProbe {
  controlDevice: boolean;
  screenCapture: boolean;
  allowUseBm: boolean;
  localDebugOtherApps: boolean;
  fullDisk: boolean;
}

interface PermissionProbeFile {
  updatedAt: number;
  permissions: PermissionProbe;
  permission: string;
  devPermission: string;
  fullDiskPermission: string;
}

interface PermissionRequestFile {
  requestedAt?: number;
  permission?: string;
}

let launcherStarted: boolean = false;
/** accessTokenId 进程内固定；缓存避免每 500ms 走一次 bundleManager 同步查询。 */
let cachedAccessTokenId: number = -1;

function probePermissions(): PermissionProbe {
  const denied: PermissionProbe = {
    controlDevice: false, screenCapture: false, allowUseBm: false, localDebugOtherApps: false, fullDisk: false,
  };
  try {
    if (cachedAccessTokenId < 0) {
      const info = bundleManager.getBundleInfoForSelfSync(
        bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION);
      cachedAccessTokenId = info.appInfo.accessTokenId;
    }
    const atManager = abilityAccessCtrl.createAtManager();
    const tokenId = cachedAccessTokenId;
    return {
      controlDevice: atManager.checkAccessTokenSync(tokenId, CONTROL_DEVICE_PERMISSION) === 0,
      screenCapture: atManager.checkAccessTokenSync(tokenId, SCREEN_CAPTURE_PERMISSION) === 0,
      allowUseBm: atManager.checkAccessTokenSync(tokenId, ALLOW_USE_BM_PERMISSION) === 0,
      localDebugOtherApps: atManager.checkAccessTokenSync(tokenId, LOCAL_DEBUG_OTHER_APPS_PERMISSION) === 0,
      fullDisk: atManager.checkAccessTokenSync(tokenId, ACCESS_USER_FULL_DISK_PERMISSION) === 0,
    };
  } catch (err) {
    hilog.warn(DOMAIN, TAG, 'probe permissions failed: %{public}s', JSON.stringify(err));
    return denied;
  }
}

function writeProbeFile(probePath: string, probe: PermissionProbe): void {
  const payload: PermissionProbeFile = {
    updatedAt: Date.now(),
    permissions: probe,
    permission: probe.controlDevice && probe.screenCapture ? 'granted' : 'needs-grant',
    devPermission: probe.allowUseBm && probe.localDebugOtherApps ? 'granted' : 'needs-grant',
    fullDiskPermission: probe.fullDisk ? 'granted' : 'needs-grant',
  };
  const text: string = `${JSON.stringify(payload)}\n`;
  const tmp: string = `${probePath}.tmp`;
  const file = fs.openSync(tmp, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
  try {
    fs.writeSync(file.fd, text);
  } finally {
    fs.closeSync(file);
  }
  fs.renameSync(tmp, probePath);
}

function openAppSettingsPage(ctx: common.UIAbilityContext, reason: string): void {
  hilog.info(DOMAIN, TAG, 'opening app settings (%{public}s)', reason);
  ctx.startAbility({
    bundleName: 'com.huawei.hmos.settings',
    abilityName: 'com.huawei.hmos.settings.MainAbility',
    uri: 'application_info_entry',
    parameters: { pushParams: ctx.applicationInfo.name },
  }).catch((err: BusinessError): void => {
    hilog.warn(DOMAIN, TAG, 'open app settings failed: %{public}s', err.message ?? String(err));
  });
}

function openControlPermissionPage(ctx: common.UIAbilityContext): void {
  const atManager = abilityAccessCtrl.createAtManager();
  try {
    atManager.openPermissionOnSetting(ctx, CONTROL_DEVICE_PERMISSION)
      .then((): void => {
        hilog.info(DOMAIN, TAG, 'openPermissionOnSetting resolved');
      })
      .catch((err: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, 'openPermissionOnSetting failed: %{public}s', err.message ?? String(err));
        openAppSettingsPage(ctx, 'control permission fallback');
      });
  } catch (err) {
    hilog.warn(DOMAIN, TAG, 'openPermissionOnSetting threw: %{public}s', JSON.stringify(err));
    openAppSettingsPage(ctx, 'control permission fallback');
  }
}

function openFullDiskPermissionPage(ctx: common.UIAbilityContext): void {
  const atManager = abilityAccessCtrl.createAtManager();
  try {
    atManager.openPermissionOnSetting(ctx, ACCESS_USER_FULL_DISK_PERMISSION)
      .then((): void => {
        hilog.info(DOMAIN, TAG, 'openPermissionOnSetting(fullDisk) resolved');
      })
      .catch((err: BusinessError): void => {
        hilog.warn(DOMAIN, TAG, 'openPermissionOnSetting(fullDisk) failed: %{public}s', err.message ?? String(err));
        openAppSettingsPage(ctx, 'full disk permission fallback');
      });
  } catch (err) {
    hilog.warn(DOMAIN, TAG, 'openPermissionOnSetting(fullDisk) threw: %{public}s', JSON.stringify(err));
    openAppSettingsPage(ctx, 'full disk permission fallback');
  }
}

function openPermissionPage(ctx: common.UIAbilityContext, requested: string): void {
  const granted = probePermissions();
  hilog.info(DOMAIN, TAG,
    'permission request: control=%{public}s capture=%{public}s fullDisk=%{public}s requested=%{public}s',
    `${granted.controlDevice}`, `${granted.screenCapture}`, `${granted.fullDisk}`, requested);
  // 已授权就不再跳系统设置页（避免旧 UI 快照或重复请求把用户反复带去设置）。
  if (requested === 'fullDisk') {
    if (granted.fullDisk) {
      hilog.info(DOMAIN, TAG, 'full disk already granted; skip settings');
      return;
    }
    openFullDiskPermissionPage(ctx);
    return;
  }
  if (requested === 'screen') {
    if (granted.screenCapture) {
      hilog.info(DOMAIN, TAG, 'screen capture already granted; skip settings');
      return;
    }
    openAppSettingsPage(ctx, 'screen capture permission');
    return;
  }
  if (requested === 'control') {
    if (granted.controlDevice) {
      hilog.info(DOMAIN, TAG, 'control device already granted; skip settings');
      return;
    }
    openControlPermissionPage(ctx);
    return;
  }
  if (!granted.screenCapture) {
    openAppSettingsPage(ctx, 'screen capture permission');
    return;
  }
  if (granted.controlDevice) {
    return;
  }
  openControlPermissionPage(ctx);
}

function consumePermissionRequest(bridgeDir: string, ctx: common.UIAbilityContext): void {
  const reqPath: string = `${bridgeDir}/${PERMISSION_REQUEST_FILENAME}`;
  let requested: string = '';
  const claimPath: string = `${reqPath}.${Date.now()}.${Math.floor(Math.random() * 1000000)}.claim`;
  try {
    if (!fs.accessSync(reqPath)) {
      return;
    }
    // 原子抢占：主进程与 :cua 都可能轮询，只有 rename 成功的一方处理请求。
    fs.renameSync(reqPath, claimPath);
    try {
      const raw: string = fs.readTextSync(claimPath);
      const parsed = JSON.parse(raw) as PermissionRequestFile;
      if (typeof parsed.permission === 'string') {
        requested = parsed.permission;
      }
    } catch (parseErr) {
      // 旧请求文件没有 permission 字段：按缺失项自动分流。
    }
  } catch (e) {
    return;
  }
  try {
    fs.unlinkSync(claimPath);
  } catch (e) {
    // 抢占文件清理失败不影响下一步。
  }
  openPermissionPage(ctx, requested);
}

/**
 * 启动 start.request 轮询与权限探针（幂等：模块级只挂一个）。
 * @param filesDir 应用 context.filesDir（真机 = .../haps/entry/files）
 * @param abilityCtx UIAbilityContext（startAbility 必须用它）
 */
export function startCuaLauncher(filesDir: string, abilityCtx: common.UIAbilityContext): () => void {
  if (launcherStarted) {
    return (): void => void 0;
  }
  launcherStarted = true;
  const bridgeDir: string = `${filesDir}/computer-control`;
  const requestPath: string = `${bridgeDir}/start.request`;
  const probePath: string = `${bridgeDir}/${PERMISSION_PROBE_FILENAME}`;
  hilog.info(DOMAIN, TAG, '电脑控制启动器就绪，桥目录=%{public}s', bridgeDir);
  try {
    if (!fs.accessSync(bridgeDir)) {
      fs.mkdirSync(bridgeDir);
    }
  } catch (err) {
    hilog.warn(DOMAIN, TAG, 'prepare bridge dir failed: %{public}s', JSON.stringify(err));
  }
  // 启动时清掉上次进程遗留的权限请求，避免一打开应用就弹系统设置页。
  try {
    const staleReq: string = `${bridgeDir}/${PERMISSION_REQUEST_FILENAME}`;
    if (fs.accessSync(staleReq)) {
      fs.unlinkSync(staleReq);
    }
  } catch (err) {
    // 文件不存在属预期。
  }

  // 主进程权限探针：值变化立即落盘，值不变也按心跳刷新 updatedAt（Host 30s 判陈旧）。
  let lastProbe: string = '';
  let lastWriteAt: number = 0;
  const refreshProbe = (): void => {
    const probe = probePermissions();
    const key = `${probe.controlDevice}|${probe.screenCapture}|${probe.allowUseBm}|${probe.localDebugOtherApps}|${probe.fullDisk}`;
    const now: number = Date.now();
    if (key === lastProbe && now - lastWriteAt < PERMISSION_PROBE_REFRESH_MS) {
      return;
    }
    try {
      writeProbeFile(probePath, probe);
      lastProbe = key;
      lastWriteAt = now;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'write permission probe failed: %{public}s', JSON.stringify(err));
    }
  };
  refreshProbe();
  const probeTimer: number = setInterval((): void => {
    refreshProbe();
    consumePermissionRequest(bridgeDir, abilityCtx);
  }, PERMISSION_POLL_MS);

  let launching: boolean = false;
  const timer: number = setInterval((): void => {
    if (launching) {
      return;
    }
    try {
      if (!fs.accessSync(requestPath)) {
        return;
      }
      fs.unlinkSync(requestPath);
    } catch (e) {
      return;
    }
    launching = true;
    const want: Want = {
      bundleName: abilityCtx.applicationInfo.name,
      abilityName: HELPER_ABILITY,
    };
    abilityCtx.startAbility(want).then((): void => {
      hilog.info(DOMAIN, TAG, ':cua 已按需拉起');
      launching = false;
    }).catch((err: Error): void => {
      hilog.warn(DOMAIN, TAG, ':cua 拉起失败：%{public}s', err.message ?? String(err));
      launching = false;
    });
  }, POLL_MS);

  if (timer < 0) {
    hilog.error(DOMAIN, TAG, '启动器轮询未能启动');
  }
  return (): void => {
    clearInterval(timer);
    clearInterval(probeTimer);
    launcherStarted = false;
  };
}
