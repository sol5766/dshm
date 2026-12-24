/**
 * ArkWeb 下载落地（2026-11-15）。
 *
 * 【缺口】官方 Web 的「下载 Session 日志」是 `<a download>` 触发浏览器下载
 * （`@deepseek-ai/dsh-session-log-export` 的 `downloadUrl()`）。ArkWeb 默认不接管
 * 网页下载：没有 `WebDownloadDelegate` 时任务停在 PENDING，用户点完只看到
 * 「浏览器正在下载」，实际没有文件落地。本模块把这个缺口补成一条原生链路：
 *
 *   网页下载 → onBeforeDownload（落应用缓存）→ onDownloadFinish（系统保存框）
 *   → 复制到用户选定的 URI。
 *
 * 【为什么先落缓存再让用户选】`WebDownloadItem.start(path)` 只接受路径；
 * 用户可见位置由 `DocumentViewPicker.save()` 返回 URI。先写缓存再复制，既不改
 * 下载目标语义，也不需要任何新增权限（picker 本身无需权限）。
 *
 * 【边界】只接管网页触发的下载；文件名做白名单清洗（去掉路径分隔符/控制字符/
 * 连续点），失败只写 `diag-download` 与日志，不抛到页面、不影响其它功能。
 */

import { webview } from '@kit.ArkWeb';
import { picker } from '@kit.CoreFileKit';
import { fileIo } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/webdownload';
const DIAG_FILE: string = 'diag-download';
const DOWNLOAD_DIR: string = 'downloads';

/** 是否已挂过全局下载委托（WebDownloadManager 是进程级单例） */
let installed: boolean = false;
/** 保活：WebDownloadManager 是否强持有委托不由文档保证，留一份模块级引用最稳 */
let activeDelegate: webview.WebDownloadDelegate | undefined = undefined;

/** 诊断落盘：每行一条，现场 `cat files/diag-download` 即可判"为什么没存下来" */
function writeDiag(context: common.Context, line: string): void {
  try {
    const path: string = context.filesDir + '/' + DIAG_FILE;
    const file = fileIo.openSync(path,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.APPEND | fileIo.OpenMode.READ_WRITE);
    try {
      fileIo.writeSync(file.fd, line + '\n');
    } finally {
      fileIo.closeSync(file);
    }
  } catch (err) {
    const e = err as BusinessError;
    hilog.warn(DOMAIN, TAG, 'diag-download 写入失败：%{public}s', e.message);
  }
}

/**
 * 清洗网页建议的文件名：只保留单层文件名。
 *
 * 【为什么必须做】`getSuggestedFileName()` 来自网页，不可信；带 `/`、`\`、`..`
 * 的名字一旦拼进缓存路径就会越出下载目录。清洗后为空时退回固定名。
 */
export function safeDownloadName(raw: string): string {
  const trimmed: string = raw.trim();
  const cleaned: string = trimmed
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/^\.+/, '_');
  return cleaned.length > 0 ? cleaned : 'download.bin';
}

/** 缓存下载目录（按需创建）；失败返回空串，调用方取消下载 */
function ensureDownloadDir(context: common.Context): string {
  const dir: string = context.cacheDir + '/' + DOWNLOAD_DIR;
  try {
    if (!fileIo.accessSync(dir)) {
      fileIo.mkdirSync(dir, true);
    }
    return dir;
  } catch (err) {
    const e = err as BusinessError;
    writeDiag(context, `mkdir-fail ${e.code} ${e.message}`);
    return '';
  }
}

/**
 * 把缓存文件交给系统保存框，用户选定位置后复制过去。
 *
 * 【为什么用 picker 而不是直接写 Download/<包名>】写公共目录需要额外授权；
 * picker 由系统授予本次 URI 的读写权，零权限、零路径猜测。
 */
async function saveToPickedUri(context: common.Context, srcPath: string, name: string,
  current?: () => boolean): Promise<void> {
  try {
    const uri = await saveCachedDownload(context, srcPath, name, current);
    if (uri.length === 0) {
      writeDiag(context, `save-cancel ${name}`);
      return;
    }
    writeDiag(context, `saved ${name} -> ${uri}`);
    hilog.info(DOMAIN, TAG, '网页下载已保存：%{public}s', name);
    try {
      fileIo.unlinkSync(srcPath);
    } catch (err) {
      // 缓存清理失败不影响已保存的文件
    }
  } catch (err) {
    const e = err as BusinessError;
    writeDiag(context, `save-fail ${name} code=${e.code} ${e.message}`);
    hilog.warn(DOMAIN, TAG, '网页下载保存失败：%{public}s', e.message);
  }
}

/** Save a complete cached download to the destination explicitly chosen by the user. */
export async function saveCachedDownload(context: common.Context, source: string, name: string,
  current?: () => boolean): Promise<string> {
  if (current?.() === false) { return ''; }
  const view: picker.DocumentViewPicker = new picker.DocumentViewPicker(context);
  const uris = await view.save({ newFileNames: [safeDownloadName(name)] });
  if (uris.length === 0 || current?.() === false) { return ''; }
  const destination = fileIo.openSync(uris[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
  try {
    await fileIo.copyFile(source, destination.fd);
  } finally {
    fileIo.closeSync(destination);
  }
  return uris[0];
}

/**
 * 构造一份下载委托：落缓存（onBeforeDownload）→ 系统保存框（onDownloadFinish）。
 *
 * 全局安装与按 Web 控制器安装共用同一条链路，差别只在「归属」和「失效判定」：
 *   - 全局：WebDownloadManager 单例持有，进程内持续有效，current 缺省；
 *   - 按控制器：由 WebviewController 持有，组件销毁后 current 返回 false，
 *     回调（尤其是异步 picker 返回后）必须先判活，避免对已卸载页面写文件。
 */
function createDownloadDelegate(context: common.Context,
  current?: () => boolean): webview.WebDownloadDelegate {
  const delegate: webview.WebDownloadDelegate = new webview.WebDownloadDelegate();

  delegate.onBeforeDownload((item: webview.WebDownloadItem): void => {
    if (current?.() === false) {
      item.cancel();
      return;
    }
    const dir: string = ensureDownloadDir(context);
    if (dir.length === 0) {
      item.cancel();
      return;
    }
    const name: string = safeDownloadName(item.getSuggestedFileName());
    const target: string = dir + '/' + Date.now().toString() + '-' + name;
    writeDiag(context, `begin ${name} -> ${target}`);
    try {
      item.start(target);
    } catch (err) {
      const e = err as BusinessError;
      writeDiag(context, `start-fail ${name} code=${e.code} ${e.message}`);
      item.cancel();
    }
  });

  delegate.onDownloadFinish((item: webview.WebDownloadItem): void => {
    const name: string = safeDownloadName(item.getSuggestedFileName());
    const path: string = item.getFullPath();
    if (path.length === 0 || !fileIo.accessSync(path)) {
      writeDiag(context, `finish-missing ${name} path=${path}`);
      return;
    }
    writeDiag(context, `finish ${name} ${path}`);
    void saveToPickedUri(context, path, name, current);
  });

  delegate.onDownloadFailed((item: webview.WebDownloadItem): void => {
    writeDiag(context, `failed ${safeDownloadName(item.getSuggestedFileName())}`);
  });

  return delegate;
}

/**
 * 安装 ArkWeb 下载委托（幂等）。
 *
 * 进程级单例：所有 Web 共用一个委托，行为与历史版本保持一致。
 *
 * @param context 宿主 UIAbility 上下文（取 cacheDir / filesDir，并交给保存框）
 */
export function installWebDownloadDelegate(context: common.Context): void {
  if (installed && activeDelegate !== undefined) {
    return;
  }
  const delegate: webview.WebDownloadDelegate = createDownloadDelegate(context);
  activeDelegate = delegate;

  try {
    webview.WebDownloadManager.setDownloadDelegate(delegate);
    installed = true;
    writeDiag(context, 'delegate-installed');
    hilog.info(DOMAIN, TAG, 'ArkWeb 下载委托已安装');
  } catch (err) {
    installed = false;
    activeDelegate = undefined;
    const e = err as BusinessError;
    writeDiag(context, `delegate-fail ${e.code} ${e.message}`);
    hilog.warn(DOMAIN, TAG, 'ArkWeb 下载委托安装失败：%{public}s', e.message);
  }
}

/**
 * 给单个 WebviewController 绑定独立的下载委托（多 Web 场景互不覆盖）。
 *
 * 【为什么按控制器】`WebDownloadManager.setDownloadDelegate` 是进程级单例，
 * 一个页面换委托会连带影响其它页面；`controller.setDownloadDelegate` 归该
 * Web 组件所有，各持一份，也就不需要任何全局回调。
 *
 * 【返回值】WebviewController 不保证强持有委托，调用方必须把返回值保活到
 * 组件生命周期结束（例如存成组件成员），否则委托被回收后下载会退回 PENDING。
 *
 * 【失效判定】current 由调用方给出（通常是「该 Web 仍然挂载」）：落盘前先判，
 * picker 异步返回后再判一次，组件已销毁就不启动、也不写目标文件。
 *
 * @param context 宿主 UIAbility 上下文（取 cacheDir / filesDir，并交给保存框）
 * @param controller 该 Web 组件绑定的控制器
 * @param current 组件是否仍然有效的判活函数
 * @returns 成功时返回委托引用供调用方保活；控制器未关联 Web 组件（17100001）
 *          等原生异常只记诊断与日志，返回 undefined。
 */
export function installScopedWebDownloadDelegate(context: common.Context,
  controller: webview.WebviewController,
  current: () => boolean): webview.WebDownloadDelegate | undefined {
  const delegate: webview.WebDownloadDelegate = createDownloadDelegate(context, current);
  try {
    controller.setDownloadDelegate(delegate);
    writeDiag(context, 'delegate-scoped');
    hilog.info(DOMAIN, TAG, 'ArkWeb 下载委托已绑定到 Web 控制器');
    return delegate;
  } catch (err) {
    const e = err as BusinessError;
    writeDiag(context, `delegate-scoped-fail ${e.code} ${e.message}`);
    hilog.warn(DOMAIN, TAG, 'ArkWeb 下载委托绑定失败：%{public}s', e.message);
    return undefined;
  }
}
