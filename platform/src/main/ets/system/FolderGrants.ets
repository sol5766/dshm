/**
 * 目录授权的**持久化与跨启动恢复**（手持档"侧边栏工作区文件"能不能用的真正开关）。
 *
 * ───────────────────────── 它解决什么 ─────────────────────────
 * 手机 / 平板上，用户用系统 picker 选的目录（例：`…/Download/harness`）对本应用的授权是
 * **进程级临时授权**：picker 授予的 URI 权限活在"这次进程"里，进程一结束就没了。宿主
 * （Node、`dsh-fs-local` 的裸 `node:fs`）与应用**同 UID、同进程**，因此它能不能 `readdir`
 * 那个目录，完全取决于这份授权还在不在 —— 这就是「选完目录当场可用、重启后文件页报
 * `cannot list …: permission denied`」的全部原因（真机原始读数见 docs/105）。
 *
 * 平台给了让授权跨启动的两步 API（`@ohos.fileshare`，`ohos.permission.FILE_ACCESS_PERSIST`
 * 是 **normal + system_grant**，本包已声明，见 module.json5 / SDK PermissionDefinitions.json）：
 *   ① `persistPermission()` —— 把用户这一次的选择**持久化**（重启后仍在）；
 *   ② `activatePermission()` —— 进程重启后把**已持久化**的授权**重新启用**。
 * 只做 ① 不做 ② 是本仓 2026-10-06 之前的形态：授权记下了、却没人重新启用 ⇒ 重启后照样读不到。
 *
 * ───────────────────────── 边界（不要越界）─────────────────────────
 *   · 本模块**只**管"用户选过的目录"这一件事。默认工作区（`Download/<包名>/`）不归它管：
 *     那是按**包名归属**的路径级授权（官方 FAQ `faqs-local-file-manager-67`），跨重启本来就有效。
 *   · 本模块**不做产品策略**：要不要因此采纳用户选的路径，由 `FilePicker` 决定；
 *     这里只如实回答"这份授权现在有效吗、重启后还认不认"。
 *   · 绝不为"让结果好看"而吞掉读数：每一步的 status（ok/超时/错误码）都落 `diag-folder-grants`。
 */

import { common } from '@kit.AbilityKit';
import { fileShare, fileUri } from '@kit.CoreFileKit';
import { fileIo } from '@kit.CoreFileKit';
import { preferences } from '@kit.ArkData';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/foldergrants';

/** 授权上限：用户换目录不会无限增长；超出的按"最久没用"淘汰（授权本身仍留在系统里）。 */
const MAX_GRANTS: number = 16;
/** 单步看门狗（ms）。本机实测 `persistPermission` 可能永不 settle（WebApp.ets 的历史读数），
 *  故每一步都必须带超时，否则"选完无反应"会以挂起的形式复现。 */
const STEP_TIMEOUT_MS: number = 3000;
/** 诊断文件名（在 `filesDir` 下，追加写；与 FilePicker/WebApp 的 diag 同一套口径）。 */
const DIAG_FILE: string = 'diag-folder-grants';
/**
 * UML hostfs 的**当前授权根**状态文件（在 `filesDir` 下）。
 *
 * 这里只记「用户已经过系统授权选中的目录」的 {uri,path,at}，供 Host 侧 uml-exec
 * 在本进程内按路径持目录 FD、挂 hostfs。它不是业务工作区登记（那是 SessionHub 的事），
 * 也不扩展权限面：只有 `rememberFolderGrant()` 查证 `persisted=true` 才写；
 * 路径级访问仍来自 picker URI 的 persist/activate + 本进程 open 目录 FD。
 *
 * 冷启动：授权由 `restoreFolderGrants()` 的 activatePermission 重新启用，并以"启用成功"
 * 为准把最新一条有效登记**补写**回本文件（r72：首次 persist/check 没回 true 也会漏写）；
 * Host 启动时由 `DSHM_UML_ROOT_FILE` 指向本文件（插件侧另有固定路径兜底），无竞态。
 */
const UML_ROOT_FILE: string = 'dshm-uml-root.json';
/** 偏好库与键（与 `LocalPrefs`/`WindowMemory` 同一个库、不同键）。 */
const STORE: string = 'dsh_folder_grants';
const KEY_GRANTS: string = 'grants';
const RESTORE_WORKERS: number = 4;
const restoresInFlight: Map<string, Promise<string>> = new Map<string, Promise<string>>();
const restoredPickerPaths = new Map<string, string[]>();
type RestoreWorker = () => Promise<void>;

/** 一条"用户选过的目录"登记。 */
export interface FolderGrant {
  /** picker 给的原始 URI（`file://docs/…`）；`activatePermission` 只认它，不认路径 */
  uri: string;
  /** URI 对应的真实路径（给人看；宿主按路径干活） */
  path: string;
  /** 最近一次登记时间（ms） */
  at: number;
  /** 只读授权（写模式 persist 被拒时的降级；true 时重启按 READ 模式激活） */
  readOnly?: boolean;
}

/** 一次 `rememberFolderGrant` 的读数。 */
export interface GrantOutcome {
  /** 持久授权**是否已生效**：true = 现在能用，且重启后 `restoreFolderGrants()` 能把它启用回来 */
  persisted: boolean;
  /** 仅读到持久授权（写模式被系统拒绝）时为 true */
  readOnly: boolean;
  /** 一行给人读的原始读数（各步 status / 错误码），失败时进提示文案与 diag */
  note: string;
}

/** 诊断标记：在 `filesDir` 追加一行「ISO 时间戳 + 详情」。写失败静默（诊断不碰业务路径）。 */
function diag(context: common.Context, line: string): void {
  try {
    const p: string = `${context.filesDir}/${DIAG_FILE}`;
    const f: fileIo.File = fileIo.openSync(p,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.APPEND);
    fileIo.writeSync(f.fd, `${new Date().toISOString()} ${line}\n`);
    fileIo.closeSync(f);
  } catch (e) {
    hilog.warn(DOMAIN, TAG, '诊断写入失败：%{public}s', (e as Error).message);
  }
}

/** 读写的权限集合：读 + 写（宿主除了预览还要能改文件）。 */
function policyOf(uri: string, write: boolean = true): fileShare.PolicyInfo {
  const policy: fileShare.PolicyInfo = {
    uri: uri,
    operationMode: write
      ? (fileShare.OperationMode.READ_MODE | fileShare.OperationMode.WRITE_MODE)
      : fileShare.OperationMode.READ_MODE
  };
  return policy;
}

/**
 * 给一个 Promise 套看门狗：超时返回 `undefined`（**不是**"失败"，调用方必须把两者分开记）。
 *
 * 【为什么不用 Promise.race 配 setTimeout 裸写在各处】超时与异常是两种不同的读数
 * （"服务没回"vs"服务明确拒绝"），散着写迟早会把它们合并成一句"失败了"。
 */
function withWatchdog<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve: (v: T | undefined) => void,
    reject: (reason: Object) => void): void => {
    let settled: boolean = false;
    const timer: number = setTimeout((): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(undefined);
    }, ms);
    work.then((value: T): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }, (reason: Object): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(reason);
    });
  });
}

/** 错误码的可读形式（`BusinessError.code` 是我们判断"哪一类拒绝"的唯一依据）。 */
function codeOf(e: Object): string {
  const err = e as BusinessError;
  return `${err.code} ${err.message}`;
}

/** 打开偏好库；失败返回 `undefined`（调用方按"没有登记"处理，不抛）。 */
async function openStore(context: common.Context): Promise<preferences.Preferences | undefined> {
  try {
    return await preferences.getPreferences(context, STORE);
  } catch (e) {
    hilog.warn(DOMAIN, TAG, '打开偏好库失败：%{public}s', codeOf(e as Object));
    return undefined;
  }
}

/** 读全部登记（无登记 / 读失败 / JSON 坏 ⇒ 空数组——不猜、不抛）。 */
export async function storedGrants(context: common.Context): Promise<FolderGrant[]> {
  const store: preferences.Preferences | undefined = await openStore(context);
  if (store === undefined) {
    return [];
  }
  try {
    const raw: string = await store.get(KEY_GRANTS, '[]') as string;
    const parsed: FolderGrant[] = JSON.parse(raw) as FolderGrant[];
    const out: FolderGrant[] = [];
    for (const g of parsed) {
      if (g !== undefined && g.uri !== undefined && g.uri.length > 0) {
        out.push({
          uri: g.uri,
          path: g.path === undefined ? '' : g.path,
          at: g.at === undefined ? 0 : g.at,
          readOnly: g.readOnly === true
        });
      }
    }
    return out;
  } catch (e) {
    diag(context, `stored 读取失败（按空处理）：${codeOf(e as Object)}`);
    return [];
  }
}

/** 记一条登记（按 uri 去重、新的在前、超上限淘汰最旧）。返回是否落盘成功。 */
async function addStoredGrant(context: common.Context, uri: string, path: string,
  readOnly: boolean): Promise<boolean> {
  const store: preferences.Preferences | undefined = await openStore(context);
  if (store === undefined) {
    return false;
  }
  try {
    const old: FolderGrant[] = await storedGrants(context);
    const kept: FolderGrant[] = [];
    for (const g of old) {
      if (g.uri !== uri) {
        kept.push(g);
      }
    }
    kept.unshift({ uri: uri, path: path, at: Date.now(), readOnly: readOnly });
    const list: FolderGrant[] = kept.length > MAX_GRANTS ? kept.slice(0, MAX_GRANTS) : kept;
    await store.put(KEY_GRANTS, JSON.stringify(list));
    await store.flush();
    return true;
  } catch (e) {
    hilog.warn(DOMAIN, TAG, '登记失败：%{public}s', codeOf(e as Object));
    return false;
  }
}

/* 状态文件位于本应用 filesDir 私有沙箱：其他应用无法访问，等价于 0600。
 * fileIo.openSync(path, mode?) 仅接受 2 个参数（SDK 无 chmod/三参重载），
 * 因此不传权限参数；路径本身仍要过系统授权与本进程 open FD 双重校验。 */

/**
 * 写入 / 清理 UML hostfs 的当前授权根状态文件。
 *
 * · `path` 非空：原子写 `{uri,path,at}`（tmp → fsync → rename）；**只有**
 *   `rememberFolderGrant()` 查证 `persisted=true` 时才应用非空 path 调用它，
 *   `uri` 为空一律拒绝（不把公共下载兜底路径写进来）。
 * · `path` 空串：删掉状态文件与临时文件。
 *
 * 失败只落 diag、不抛：目录授权本身已由系统确认，状态文件只是给 Host 的通道，
 * 写不进去最多让 UML 继续用旧根或 `DSHM_PUBLIC_DOWNLOAD`，绝不扩大授权面。
 */
export async function setUmlWorkspaceRoot(context: common.Context, uri: string, path: string): Promise<boolean> {
  const target: string = `${context.filesDir}/${UML_ROOT_FILE}`;
  const temp: string = `${target}.tmp`;
  try {
    if (path.length === 0) {
      try { fileIo.unlinkSync(target); } catch (e) { /* 不存在即视为已清理 */ }
      try { fileIo.unlinkSync(temp); } catch (e) { /* 临时文件同理 */ }
      diag(context, `uml-root cleared uri=${uri}`);
      return true;
    }
    if (uri.length === 0) {
      diag(context, 'uml-root 拒绝空 uri（公共下载兜底不得写入）');
      return false;
    }
    // 先删残留 tmp：原子写每次都新建文件，避免半截内容被 rename 命中。
    try { fileIo.unlinkSync(temp); } catch (e) { /* 无残留 */ }
    const body: string = JSON.stringify({ uri: uri, path: path, at: Date.now() });
    const f: fileIo.File = fileIo.openSync(temp,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY);
    try {
      fileIo.writeSync(f.fd, body);
      fileIo.fsyncSync(f.fd);
    } finally {
      fileIo.closeSync(f);
    }
    // 原子替换：要么整份换掉，要么保留旧文件，Host 永远读不到半截 JSON。
    fileIo.renameSync(temp, target);
    diag(context, `uml-root set path=${path} uri=${uri} atomic(private dir)`);
    return true;
  } catch (e) {
    try { fileIo.unlinkSync(temp); } catch (e2) { /* 尽力清理临时文件 */ }
    diag(context, `uml-root 原子写失败（保留旧状态）：${codeOf(e as Object)}`);
    return false;
  }
}

/** 路径包含关系（纯字符串，归一尾斜杠；与 FilePicker.isPathWithin 同口径）。 */
function pathWithin(child: string, parent: string): boolean {
  const c: string = child.replace(/\/+$/, '');
  const p: string = parent.replace(/\/+$/, '');
  if (c.length === 0 || p.length === 0) return false;
  return c === p || c.startsWith(`${p}/`);
}

/**
 * 兜底分支专用：**仅当新选目录与已记录根冲突**才清 UML 授权根。
 * 新选目录仍在已授权根内（例如子目录临时探写失败）⇒ 保留正常授权，不无谓清掉。
 */
export async function clearUmlWorkspaceRootOnConflict(context: common.Context, newDir: string): Promise<boolean> {
  const target: string = `${context.filesDir}/${UML_ROOT_FILE}`;
  let recorded: string = '';
  try {
    const f: fileIo.File = fileIo.openSync(target, fileIo.OpenMode.READ_ONLY);
    let raw: string = '';
    try {
      const buffer: ArrayBuffer = new ArrayBuffer(4096);
      const read: number = fileIo.readSync(f.fd, buffer);
      raw = new util.TextDecoder('utf-8').decode(new Uint8Array(buffer, 0, Math.max(read, 0)));
    } finally {
      fileIo.closeSync(f);
    }
    const value: Object | undefined = (JSON.parse(raw) as Record<string, Object>)['path'];
    recorded = typeof value === 'string' ? value : '';
  } catch (e) {
    return false; // 无状态文件 = 本来就没有 UML 授权根，无需清理
  }
  if (recorded.length === 0) return false;
  if (newDir.length > 0 && pathWithin(newDir, recorded)) {
    diag(context, `uml-root 保留（新选目录仍在已授权根内）：new=${newDir} recorded=${recorded}`);
    return false;
  }
  diag(context, `uml-root 冲突清理：new=${newDir} recorded=${recorded}`);
  return setUmlWorkspaceRoot(context, '', '');
}

/**
 * 记住"用户选了哪个目录"：① 登记（跨启动的名单）→ ② `persistPermission` → ③ 查证。
 *
 * 【判据为什么是 `checkPersistentPermission` 而不是 `persistPermission` 没抛错】
 * 本机实测 `persistPermission` 有"永不 settle"的前科 ⇒ 没抛错不等于成功；而
 * `checkPersistentPermission()` 是**问系统"这条 URI 的持久授权在不在"**，是同一件事的
 * 正面回答。采纳与否以它为准（见 `FilePicker` 的判据）。
 */
async function persistAndCheck(uri: string, write: boolean, notes: string[]): Promise<boolean> {
  const policy: fileShare.PolicyInfo = policyOf(uri, write);
  const modeLabel: string = write ? '读写' : '只读';
  try {
    const settled: boolean | undefined = await withWatchdog(
      fileShare.persistPermission([policy]).then((): boolean => true), STEP_TIMEOUT_MS);
    if (settled === undefined) {
      notes.push(`persist(${modeLabel})=超时`);
      return false;
    }
    notes.push(`persist(${modeLabel})=ok`);
  } catch (e) {
    notes.push(`persist(${modeLabel})=失败(${codeOf(e as Object)})`);
    return false;
  }
  try {
    const r: boolean[] | undefined =
      await withWatchdog(fileShare.checkPersistentPermission([policy]), STEP_TIMEOUT_MS);
    if (r === undefined) {
      notes.push(`check(${modeLabel})=超时`);
      return false;
    }
    const ok: boolean = r.length > 0 && r[0] === true;
    notes.push(`check(${modeLabel})=[${r.join(',')}]`);
    return ok;
  } catch (e) {
    notes.push(`check(${modeLabel})=失败(${codeOf(e as Object)})`);
    return false;
  }
}

export async function rememberFolderGrant(context: common.Context,
  uri: string, path: string): Promise<GrantOutcome> {
  if (uri.length === 0) {
    return { persisted: false, readOnly: false, note: 'uri 为空' };
  }
  const notes: string[] = [];
  /*
   * 【2026-12-14：写模式失败后降级只读】PC 实测某些用户目录（如
   * /storage/Users/currentUser/test）的 `persistPermission` 在 READ|WRITE 下直接
   * 201；同一 URI 的 `checkPersistentPermission` 也恒 false。文件页只需要**读**
   * （预览/列目录），所以写模式失败后再试一次 READ——成功就按只读授权登记，重启时
   * 也用 READ 模式激活。写模式成功仍是首选（agent 要能改文件）。
   */
  let persisted: boolean = await persistAndCheck(uri, true, notes);
  let readOnly: boolean = false;
  if (!persisted) {
    persisted = await persistAndCheck(uri, false, notes);
    readOnly = persisted;
  }
  // 只在授权**已确认生效**时登记：旧实现无条件登记，导致重启后列表里全是无法
  // activate 的死条目（/test 就是这么来的）。
  const stored: boolean = persisted ? await addStoredGrant(context, uri, path, readOnly) : false;
  notes.unshift(stored ? '登记=ok' : (persisted ? '登记=失败' : '登记=跳过(未持久化)'));
  const note: string = notes.join(' ');
  diag(context,
    `remember persisted=${persisted ? 'true' : 'false'} readOnly=${readOnly ? 'true' : 'false'}`
      + ` path=${path} uri=${uri} ${note}`);
  // 查证通过才把这条授权根交给 UML（唯一通道，冷启动由 DSHM_UML_ROOT_FILE 指回这里）。
  if (persisted) {
    await setUmlWorkspaceRoot(context, uri, path);
  }
  hilog.info(DOMAIN, TAG, '目录授权：persisted=%{public}s readOnly=%{public}s %{public}s',
    persisted ? 'true' : 'false', readOnly ? 'true' : 'false', note);
  return { persisted: persisted, readOnly: readOnly, note: note };
}

/**
 * 启动期把**已登记**的目录授权重新启用（`activatePermission`）。
 *
 * 【为什么逐个调而不是一次传一批】`activatePermission` 对一条没有持久授权的 URI 会整批抛错
 * （13900001 一类），一批里混进一条失效登记就会把**其余有效的**一起拖垮。逐个调 + 逐条记
 * 读数，既不会互相牵连，`diag-folder-grants` 里也能看出**具体是哪一条**失活。
 *
 * @returns 一行汇总（给启动日志用）
 */
function folderGrantOwner(context: common.Context): string {
  return JSON.stringify([context.filesDir, context.applicationInfo.name]);
}

function pickerPaths(grants: FolderGrant[]): string[] {
  const paths: string[] = [];
  for (const grant of grants) {
    if (typeof grant.uri !== 'string' || !grant.uri.startsWith('file://docs/') ||
      typeof grant.path !== 'string' || !grant.path.startsWith('/') || grant.path.length < 2) { continue; }
    try {
      if (new fileUri.FileUri(grant.uri).path === grant.path && !paths.includes(grant.path)) { paths.push(grant.path); }
    } catch (_) {}
  }
  return paths;
}

export function restoredWorkspacePickerPaths(context: common.Context): string[] {
  try { return restoredPickerPaths.get(folderGrantOwner(context))?.slice() ?? []; }
  catch (_) { return []; }
}

export function restoreFolderGrants(context: common.Context): Promise<string> {
  let key: string;
  try {
    key = folderGrantOwner(context);
  } catch (e) {
    return Promise.reject<string>(e);
  }
  const existing: Promise<string> | undefined = restoresInFlight.get(key);
  if (existing !== undefined) {
    return existing;
  }
  restoredPickerPaths.delete(key);
  const pending: Promise<string> = runFolderGrantRestore(context, key).then((summary: string): string => {
    restoresInFlight.delete(key);
    return summary;
  }, (reason: Object): Promise<string> => {
    restoresInFlight.delete(key);
    return Promise.reject<string>(reason);
  });
  restoresInFlight.set(key, pending);
  return pending;
}

async function runFolderGrantRestore(context: common.Context, owner: string): Promise<string> {
  const list: FolderGrant[] = await storedGrants(context);
  if (list.length === 0) {
    diag(context, 'restore：无已登记目录（跳过）');
    return '无已登记目录';
  }
  let ok: number = 0;
  const details: string[] = [];
  const activated: boolean[] = new Array<boolean>(list.length).fill(false);
  let next: number = 0;
  const worker: RestoreWorker = async (): Promise<void> => {
    while (next < list.length) {
      const index: number = next++;
      const g: FolderGrant = list[index];
      let line: string = '';
      try {
        const settled: boolean | undefined = await withWatchdog(
          fileShare.activatePermission([policyOf(g.uri, g.readOnly !== true)])
            .then((): boolean => true), STEP_TIMEOUT_MS);
        if (settled === undefined) {
          line = '超时';
        } else {
          line = 'ok';
          ok += 1;
          activated[index] = true;
        }
      } catch (e) {
        line = `失败(${codeOf(e as Object)})`;
      }
      details[index] = `${g.path}=${line}`;
    }
  };
  const workers: Promise<void>[] = [];
  for (let i: number = 0; i < Math.min(RESTORE_WORKERS, list.length); i++) {
    workers.push(worker());
  }
  await Promise.all<void>(workers);
  if (ok === list.length) { restoredPickerPaths.set(owner, pickerPaths(list)); }
  /*
   * r72 冷启动补写 UML 授权根（真因收口）。
   *
   * 写根文件的唯一入口原本是 rememberFolderGrant()，且只在 checkPersistentPermission
   * 当次返回 true 时写。真机上那一步有超时/误判前科（本模块处处带看门狗）：登记已落
   * dsh_folder_grants、目录其实已持久化，但当次 check 没回 true ⇒ 根文件从未写成。
   * 冷启动这里以 activatePermission 成功为准（系统对"这条授权现在有效"的正面回答），
   * 把**最新一条**已重新启用的登记补写为 UML 根 —— filesDir 里的状态文件随包保留，
   * Host 启动前（EntryAbility 在 spawn 前 await folderGrantsReady）文件已就绪。
   *
   * 绝不扩大授权面：只写 activate 成功、uri/path 齐全的登记；全部失败则不写（保留
   * 旧状态或让它走 DSHM_PUBLIC_DOWNLOAD），绝不拿登记名单里的任意路径猜授权。
   * storedGrants() 按 at 倒序（新的在前），取第一条命中的即当前工作区。
   */
  let newest: FolderGrant | undefined = undefined;
  for (let i: number = 0; i < list.length; i++) {
    if (activated[i] && list[i].uri.length > 0 && list[i].path.length > 0) {
      newest = list[i];
      break;
    }
  }
  let rootNote: string = '保持';
  if (newest !== undefined) {
    const written: boolean = await setUmlWorkspaceRoot(context, newest.uri, newest.path);
    rootNote = written ? `补写=${newest.path}` : '补写失败';
    diag(context, `restore 补写 uml-root：${newest.path} 结果=${written}`);
  } else {
    diag(context, 'restore 无已启用授权：uml-root 保持原状（不猜根）');
  }
  // rootNote 进启动日志：`DSHM-GRANT 目录授权启动恢复` 一行即可确认根文件有没有落。
  const summary: string = `${ok}/${list.length} 已启用；uml-root=${rootNote}`;
  diag(context, `restore ${summary}：${details.join(' | ')}`);
  hilog.info(DOMAIN, TAG, '目录授权：启动恢复 %{public}s', summary);
  return `${summary}（${details.join(' | ')}）`;
}
