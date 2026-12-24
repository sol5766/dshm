/**
 * 【仅 DEBUG】长会话夹具导入探针。
 *
 * 目的：把本机用 `tools/perf/generate-device-session.mjs` 生成的
 * `session.v4.jsonl.zstd`（2 万步 / 6 万步档）放进**应用自己的会话根**，供长会话
 * 内存 / 首绘 / 帧率读数使用。设备侧的 `hdc shell` 是 `uid 2000(shell)`，会话根
 * 属主是应用 uid 且模式 `0700`，所以 shell 写不进去；只能由应用进程自己落盘。
 *
 * 触发方式：**没有开关、没有按钮、没有 RPC**。启动时（`EntryAbility.onCreate`
 * 的 `BuildProfile.DEBUG` 分支）先探一次本机回环上的约定清单
 * `http://127.0.0.1:18081/dshm-fixture-manifest.txt`：
 *   - 拿不到 / 不是 200 / 字段不全 ⇒ **立刻返回，不碰任何数据**；
 *   - 拿到 ⇒ 按清单里的 `file` 流式下载到
 *     `<filesDir>/dsh/home/sessions/<project>/<id>/session.v4.jsonl.zstd`，
 *     校验字节数后落一次性标记（同一 id 不会被导入第二次）。
 *
 * 为什么走 HTTP 而不是设备目录：应用进程直拼 `Download/<bundle>` 的读权限未经真机
 * 验证（`platform/src/main/ets/system/FilePicker.ets` 的归属目录只经选择器认领），
 * 而 `hdc rport` 已经能把本机端口反向映射进设备回环，宿主与页面本来就走这条回环。
 *
 * 安全边界：只在 `BuildProfile.DEBUG` 为真时被调用，release 构建里这个分支不执行；
 * 不注册桥方法、不新增 Want action、不加权限、不渲染任何控件（`tools/check-session-
 * fixture-importer.mjs` 钉死这四条）。落点只在应用沙箱内的会话根，源只认
 * `127.0.0.1`。
 */
import { fileIo as fs } from '@kit.CoreFileKit';
import { http } from '@kit.NetworkKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@kit.BasicServicesKit';

const TAG: string = 'DSHM-FIXTURE';
/** 回环上的约定清单地址（端口与 `hdc rport` 的反向映射一致）。 */
const MANIFEST_URL: string = 'http://127.0.0.1:18081/dshm-fixture-manifest.txt';
/** 落盘根：应用会话根（`_no-cwd` 与 `<project>` 两种布局共用这一层）。 */
const SESSIONS_ROOT: string = '/dsh/home/sessions/';
/** 一次性标记：导入成功后写，避免同一 id 反复覆盖。 */
const MARKER: string = 'dsh-session-fixture-imported.txt';

function logInfo(message: string): void {
  hilog.info(0x0000, TAG, '%{public}s', message);
}

function logWarn(message: string): void {
  hilog.warn(0x0000, TAG, '%{public}s', message);
}

/** 清单字段（纯文本 `key=value`，一行一条；刻意不用 JSON 以免 ArkTS 里做类型断言）。 */
class FixtureManifest {
  id: string = '';
  file: string = '';
  bytes: number = -1;
  project: string = '_no-cwd';
}

function parseManifest(text: string): FixtureManifest {
  const manifest: FixtureManifest = new FixtureManifest();
  const lines: string[] = text.split('\n');
  for (const raw of lines) {
    const line: string = raw.trim();
    if (line.length === 0 || line.startsWith('#')) { continue; }
    const at: number = line.indexOf('=');
    if (at <= 0) { continue; }
    const key: string = line.substring(0, at).trim();
    const value: string = line.substring(at + 1).trim();
    if (key === 'id') {
      manifest.id = value;
    } else if (key === 'file') {
      manifest.file = value;
    } else if (key === 'bytes') {
      const parsed: number = Number.parseInt(value, 10);
      manifest.bytes = Number.isFinite(parsed) ? parsed : -1;
    } else if (key === 'project') {
      manifest.project = value.length > 0 ? value : '_no-cwd';
    }
  }
  if (manifest.project.endsWith('/')) {
    manifest.project = manifest.project.substring(0, manifest.project.length - 1);
  }
  if (manifest.project.startsWith('/')) {
    manifest.project = manifest.project.substring(1);
  }
  return manifest;
}

function manifestUsable(manifest: FixtureManifest): boolean {
  /* id / file 都只允许安全字符：防止清单把落点带出会话根。 */
  const safeId: boolean = /^[A-Za-z0-9._-]+$/.test(manifest.id);
  const safeFile: boolean = /^[A-Za-z0-9._-]+$/.test(manifest.file);
  const safeProject: boolean = /^[A-Za-z0-9._-]+$/.test(manifest.project);
  return safeId && safeFile && safeProject && manifest.bytes > 0;
}

/** 拉一次清单；拿不到就回空串（不抛）。 */
async function fetchManifestOnce(): Promise<string> {
  const request: http.HttpRequest = http.createHttp();
  let text: string = '';
  try {
    /*
     * 用 then/catch 而不是 try/catch：`@ohos.net.http` 失败时给的是 `BusinessError`
     * （不是 `Error` 实例），只有 typed catch 才读得到 `code` —— 排障要靠这个码。
     */
    await request.request(MANIFEST_URL, {
      method: http.RequestMethod.GET,
      connectTimeout: 5000,
      readTimeout: 8000,
      usingCache: false,
      expectDataType: http.HttpDataType.STRING,
    }).then((response: http.HttpResponse) => {
      if (response.responseCode !== 200) {
        logInfo(`manifest status=${response.responseCode}（没有 QA 夹具服务，跳过）`);
        return;
      }
      const body: string | Object | ArrayBuffer = response.result;
      if (typeof body !== 'string') {
        logWarn(`manifest 不是文本（${typeof body}），跳过`);
        return;
      }
      text = body;
    }).catch((err: BusinessError) => {
      logWarn(`manifest 请求失败 code=${err.code} msg=${err.message}`);
    });
  } finally {
    try { request.destroy(); } catch (ignored) { /* 清理失败不影响结论 */ }
  }
  return text;
}

/** 拉清单：给五次重试，覆盖"启动瞬间应用网络还没绑好 / 冷启太慢"这类瞬时失败。 */
async function fetchManifest(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) {
      await new Promise<void>((resolve: () => void) => { setTimeout(resolve, 1200); });
    }
    const text: string = await fetchManifestOnce();
    if (text.length > 0) { return text; }
  }
  logInfo('manifest unavailable：五个回合都没拿到（没有 QA 夹具服务时这是正常路径）');
  return '';
}

/** 流式下载到 `<dest>`；返回写入的字节数，失败返回 -1。 */
async function downloadTo(url: string, dest: string): Promise<number> {
  const request: http.HttpRequest = http.createHttp();
  let file: fs.File | undefined = undefined;
  let written: number = 0;
  let failed: boolean = false;
  try {
    file = fs.openSync(dest, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  } catch (error) {
    logWarn(`open ${dest} 失败：${error instanceof Error ? error.message : 'open failed'}`);
    try { request.destroy(); } catch (ignored) { /* 已关闭 */ }
    return -1;
  }
  request.on('dataReceive', (chunk: ArrayBuffer): void => {
    if (failed || file === undefined) { return; }
    try {
      fs.writeSync(file.fd, chunk);
      written += chunk.byteLength;
    } catch (error) {
      failed = true;
      logWarn(`write 失败：${error instanceof Error ? error.message : 'write failed'}`);
    }
  });
  try {
    await request.requestInStream(url, {
      method: http.RequestMethod.GET,
      connectTimeout: 3000,
      readTimeout: 120000,
      usingCache: false,
    }).then((status: number) => {
      if (status !== 200) {
        failed = true;
        logWarn(`fixture status=${status}`);
      }
    }).catch((err: BusinessError) => {
      failed = true;
      logWarn(`fixture 下载失败 code=${err.code} msg=${err.message}`);
    });
  } finally {
    try { request.destroy(); } catch (ignored) { /* 已关闭 */ }
    if (file !== undefined) {
      try { fs.closeSync(file); } catch (ignored) { /* 已关闭 */ }
    }
  }
  return failed ? -1 : written;
}

function readMarker(markerPath: string): string {
  try {
    if (!fs.accessSync(markerPath)) { return ''; }
    return fs.readTextSync(markerPath);
  } catch (error) {
    return '';
  }
}

function writeMarker(markerPath: string, text: string): void {
  let file: fs.File | undefined = undefined;
  try {
    file = fs.openSync(markerPath, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    fs.writeSync(file.fd, text);
  } catch (error) {
    logWarn(`marker 写入失败：${error instanceof Error ? error.message : 'marker failed'}`);
  } finally {
    try {
      if (file !== undefined) { fs.closeSync(file); }
    } catch (ignored) { /* 已关闭 */ }
  }
}

/** 确保目录存在（已存在不算失败——上一次导入失败后重试会走到这里）。 */
function ensureDir(dir: string): boolean {
  try {
    if (fs.accessSync(dir)) { return true; }
  } catch (error) {
    /* 不存在，继续建 */
  }
  try {
    fs.mkdirSync(dir, true);
  } catch (error) {
    try {
      return fs.accessSync(dir);
    } catch (ignored) {
      logWarn(`mkdir ${dir} 失败：${error instanceof Error ? error.message : 'mkdir failed'}`);
      return false;
    }
  }
  return true;
}

/** 启动时调用一次；没有 QA 夹具服务时什么都不做。 */
export async function runSessionFixtureImporterOnce(filesDir: string): Promise<void> {
  try {
    const markerPath: string = filesDir + '/' + MARKER;
    const manifestText: string = await fetchManifest();
    if (manifestText.length === 0) { return; }
    const manifest: FixtureManifest = parseManifest(manifestText);
    if (!manifestUsable(manifest)) {
      logWarn(`manifest 字段不合法 id='${manifest.id}' file='${manifest.file}' bytes=${manifest.bytes}`);
      return;
    }
    const already: string = readMarker(markerPath).trim();
    if (already === manifest.id) {
      logInfo(`已导入过 ${manifest.id}，跳过`);
      return;
    }
    const dir: string = filesDir + SESSIONS_ROOT + manifest.project + '/' + manifest.id;
    const dest: string = dir + '/' + 'session.v4.jsonl.zstd';
    const part: string = dest + '.part';
    /* 目录已存在是正常情形（上次导入失败会留下空目录）：OpenHarmony 的 mkdirSync
     * 即使 recursion=true 在已存在时也抛 EEXIST，不能把它当失败返回。 */
    if (!ensureDir(dir)) { return; }
    const bytes: number = await downloadTo(`http://127.0.0.1:18081/fixture/${manifest.file}`, part);
    if (bytes < 0) {
      logWarn(`下载失败，保留 ${part} 供排查`);
      return;
    }
    if (bytes !== manifest.bytes) {
      logWarn(`字节数不符 got=${bytes} want=${manifest.bytes}，保留 ${part} 供排查`);
      return;
    }
    try {
      fs.renameSync(part, dest);
    } catch (error) {
      logWarn(`rename 失败：${error instanceof Error ? error.message : 'rename failed'}`);
      return;
    }
    writeMarker(markerPath, manifest.id + '\n');
    logInfo(`imported ${dest} bytes=${bytes}`);
  } catch (error) {
    logWarn(`probe 异常：${error instanceof Error ? error.message : 'probe failed'}`);
  }
}
