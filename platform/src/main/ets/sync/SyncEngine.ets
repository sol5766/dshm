/**
 * 云同步的状态中枢（**唯一真源**，供 UI 与同步逻辑共用）。
 *
 * ── 它管什么 ─────────────────────────────────────────────────────────
 * · **登录态**：华为账号 UnionID（脱敏展示用）与是否已登录；
 * · **同步开关**：用户是否允许上云；
 * · **待同步范围**：复用 `docs/301` 已完成的会话清单扫描（`SessionSyncScope`）；
 * · **诊断入口**：验证页的开关状态（由宿主页面监听）。
 *
 * ── 它**不**管什么（边界）───────────────────────────────────────────
 * · 不直接读写会话文件 —— 那属于同步执行器；
 * · 不持有授权码 / Access Token —— 登录回调里只取 UnionID，凭据不外传；
 * · 不落盘敏感信息 —— 登录态在内存（持久化需要先定威胁模型，见 docs/307 §6）。
 *
 * ── 为什么做成静态类 ─────────────────────────────────────────────────
 * 页面是 `Stack` 内组件、宿主在 `WebApp`；用静态状态让两侧读到同一份事实，
 * 不必在组件树里层层传参。这与本仓 `SessionHub.shared()` 的做法一致。
 *
 * @module sync/SyncEngine
 */
import { common } from '@kit.AbilityKit';
import { SyncTask } from './SyncTask';
import { fileIo as fs } from '@kit.CoreFileKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { buildManifest, SyncManifest } from '../system/SessionSyncScope';
import { maskUnionId, silentSignIn, SilentSignInKind, SilentSignInResult } from '../system/HuaweiCloud';
import { preferences } from '@kit.ArkData';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { deviceIdNow, initialProgress, scopeUnitId, TaskProgress, makeUnitId, UnitKind, UnitOutcome } from './SyncModel';
import {
  mergePlans,
  planAttachments,
  planSessions,
  planSkills,
  planWorkspaces,
  PlanResult,
  UnitPlan,
  workspaceIdOf,
  projectKeyOf,
  workspaceIdOfProjectKey,
} from './SyncPlanner';
import { runUpload, UploadReport } from './UploadRunner';
import {
  discoverImportCandidates, ImportCandidate, ImportOutcome, ImportReport, runImport, WorkspaceMapping
} from './ImportRunner';
import {
  deleteUnits, enableCloudSync, ensureImportAssetDirs, isLegacySnapshotAssetPath, isStableImportAssetPath,
  LOCAL_ASSET_TABLE, markSynced, normalizeAssetPath, openStore, runCloudSync, runCloudSyncEx,
  statByKind, KindStat, SYNC_TABLE
} from './SyncStore';
import { relationalStore } from '@kit.ArkData';
import { PluginManifest, PluginSpec, readPluginManifest, toInstallPayload } from './PluginManifest';
import { diffPlugins, PluginDiff, PluginRestoreReport, runPluginRestore } from './PluginRestore';

/**
 * 登录"进行中"状态的硬上限（毫秒）。
 *
 * 【为什么需要它】`silentSignIn()` 自身已有 30 秒超时（`SILENT_SIGN_IN_TIMEOUT_MS`），
 * 但状态机不能只靠调用方守约：任何一条漏掉 `endLogin()` 的路径都会让设置分区永远停在
 * 「正在登录华为账号…」（2026-12-09 真机实测：自签包登录挂了 60 秒以上仍无终态）。
 * 这里比调用层超时多留 15 秒余量，超过即强制收敛并留下原因。
 */
const LOGIN_HARD_LIMIT_MS: number = 45000;

/** 待同步范围的概况（给 UI 显示，不暴露绝对路径）。 */
export interface SyncScopeSummary {
  sessionCount: number;
  totalBytes: number;
}

/** 同步引擎对外暴露的状态快照。 */
export interface SyncEngineState {
  signedIn: boolean;
  /**
   * 脱敏后的 UnionID（形如 `****abcd`）。
   *
   * 【2026-11-05 / docs/378】**只作诊断，不再上 UI**。用户反馈它"很像内部代号"，
   * 界面统一改读 `accountLabel`。保留字段是为了不破坏状态快照的向后兼容
   * （网页侧按"缺字段回退缺省"解析），也便于门禁继续钉住"原始 unionId 不外泄"。
   */
  maskedUnionId: string;
  /**
   * 用户自己认识的账号展示名（昵称 / 匿名手机号 / 匿名邮箱，已二次脱敏）。
   *
   * 由 `HuaweiCloud.fetchAccountDisplayName()` 在用户点「登录」后尽力读取；
   * 读不到时 `state()` 退回 `'已登录'`，**绝不退回 `****abcd`**。
   */
  accountLabel: string;
  enabled: boolean;
  /** 上次同步结果的一句话（未同步过为空串） */
  lastSyncText: string;
  /** 已安装的用户插件数（跨端同步的依据） */
  pluginCount: number;

  /* ── 账号卡字段（docs/313 §4.1a）────────────────────────────── */
  /**
   * 展示名。
   *
   * 【来源与降级】拿到 `profile` 授权才有昵称；没有授权时退回
   * "华为账号用户"，**不伪造**，也不显示 UnionID 原文。
   */
  displayName: string;
  /** 云服务一句话状态（已连接 / 待开启 / 未检测 / 异常） */
  cloudServiceText: string;
  /** 云服务状态徽标文案（短） */
  cloudServiceBadge: string;
  /** 云服务是否可用（决定徽标颜色） */
  cloudServiceOk: boolean;
}

interface StorePullResult {
  ok: boolean;
  error: string;
}

interface PullCandidateSplit {
  supported: ImportCandidate[];
  legacy: number;
}

export class SyncEngine {
  /** 登录态：UnionID 原文只在内存，展示时一律脱敏。 */
  private static unionId: string = '';
  /** 同步开关（用户会话级；默认关闭 —— 上云必须由用户主动开启）。 */
  private static enabled: boolean = false;
  /** 上次同步结果文案。 */
  private static lastSync: string = '';
  /** 最近一次上传/导入的逐项问题（失败/冲突项 + 原因），供面板显示并持久化到本机文件。 */
  private static lastIssues: string = '';
  private static issuesLoaded: boolean = false;
  private static issuesPath(ctx: common.Context): string {
    return `${ctx.filesDir}/dshm-sync-last-issues.txt`;
  }
  private static loadIssues(ctx: common.Context): string {
    if (SyncEngine.issuesLoaded) { return SyncEngine.lastIssues; }
    SyncEngine.issuesLoaded = true;
    try {
      const p: string = SyncEngine.issuesPath(ctx);
      if (fs.accessSync(p)) {
        SyncEngine.lastIssues = fs.readTextSync(p).slice(0, 6000);
      }
    } catch (e) {
      SyncEngine.lastIssues = '';
    }
    return SyncEngine.lastIssues;
  }
  private static saveIssues(ctx: common.Context, text: string): void {
    const value: string = String(text === undefined || text === null ? '' : text).slice(0, 6000);
    SyncEngine.lastIssues = value;
    SyncEngine.issuesLoaded = true;
    try {
      const p: string = SyncEngine.issuesPath(ctx);
      const file: fs.File = fs.openSync(p,
        fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
      try {
        fs.writeSync(file.fd, value);
      } finally {
        fs.closeSync(file);
      }
    } catch (e) {
      /* 诊断持久化失败不影响同步结果 */
    }
  }
  /** 最近一次上传/导入的问题项文本（空串表示最近一次没有失败/冲突）。 */
  static lastIssuesText(): string {
    return SyncEngine.lastIssues;
  }
  private static uploadIssuesText(report: UploadReport): string {
    const lines: string[] = [];
    const results = report.results;
    if (results !== undefined && results !== null) {
      for (let i: number = 0; i < results.length; i++) {
        const r = results[i];
        if (r.outcome === UnitOutcome.FAILED || r.outcome === UnitOutcome.CONFLICT) {
          const label: string = r.outcome === UnitOutcome.FAILED ? '失败' : '冲突';
          lines.push(`${label}：${r.displayName.length > 0 ? r.displayName : r.unitId} — ${r.reason}`);
        }
      }
    }
    if (report.cloudError.length > 0 && lines.length === 0) {
      lines.push(`云端同步：${report.cloudError}`);
    }
    return lines.slice(0, 12).join('\n');
  }
  private static importIssuesText(report: ImportReport): string {
    const lines: string[] = [];
    const outcomes = report.outcomes;
    if (outcomes !== undefined && outcomes !== null) {
      for (let i: number = 0; i < outcomes.length; i++) {
        const o: ImportOutcome = outcomes[i];
        if (o.outcome === UnitOutcome.FAILED || o.outcome === UnitOutcome.CONFLICT) {
          const label: string = o.outcome === UnitOutcome.FAILED ? '失败' : '冲突';
          lines.push(`${label}：${o.unitId} — ${o.reason}`);
        }
      }
    }
    return lines.slice(0, 12).join('\n');
  }
  /** UI 事件监听器（登录请求 + 诊断路由）。 */
  /** 会话根目录（由宿主在启动时注入，避免本模块自己猜路径）。 */
  private static sessionsRoot: string = '';
  /** profile 目录（`$DSH_HOME/profiles/ondevice`，同样由宿主注入）。 */
  private static profileDir: string = '';
  /**
   * 昵称（**可选**）。
   *
   * 只有用户额外授权 `profile` scope 才有；没有就留空，展示层退回"华为账号用户"。
   * 不把"ID 登录"当成"拿到了用户资料"（docs/313 §4.1b）。
   */
  private static nickName: string = '';
  /**
   * 账号展示名（docs/378）：昵称 / 匿名手机号 / 匿名邮箱，已二次脱敏。
   * 只在内存、只在登录成功后写入；退出登录必须清空，防止串号显示。
   */
  private static accountLabel: string = '';
  /** 云服务状态（由实际检测写入；登录成功本身不算） */
  private static cloudText: string = '';
  private static cloudBadge: string = '';
  private static cloudOk: boolean = false;
  /** 是否正在跑同步任务（防重入）。 */
  private static running: boolean = false;
  private static task: SyncTask | undefined = undefined;
  private static generation: number = 0;
  /** 宿主回环地址（如 http://127.0.0.1:3120）；跨端导入落盘时用，由壳在拿到 launchUrl 时注入 */
  private static hostOrigin: string = '';

  /** 由壳注入宿主回环地址（`http://127.0.0.1:<port>`，不含路径/查询串）。 */
  static attachHostOrigin(origin: string): void {
    const v: string = String(origin === undefined || origin === null ? '' : origin).trim().replace(/\/+$/, '');
    if (v.length > 0) {
      SyncEngine.hostOrigin = v;
    }
  }

  /** 当前宿主回环地址（未注入为空串）。 */
  static currentHostOrigin(): string {
    return SyncEngine.hostOrigin;
  }

  /** 内置技能文件名兜底清单（宿主启动时会写 $DSH_HOME/dshm-builtin-skills.json，取不到时用它）。 */
  private static defaultBuiltinSkills(): string[] {
    return ['ohos-computer-use.md', 'ohos-deveco.md', 'ohos-device-control.md', 'ohos-document-view.md',
      'ohos-extensions.md', 'ohos-office.md', 'ohos-pc.md', 'ohos-plugin-install.md', 'ohos-python.md',
      'ohos-shell.md', 'ohos-workspace.md'];
  }

  /** 读取内置技能名单（用于从同步计划里排除内置技能，只同步用户自建技能）。 */
  private static builtinSkillNames(home: string): string[] {
    try {
      const p: string = `${home}/dshm-builtin-skills.json`;
      if (!fs.accessSync(p)) {
        return SyncEngine.defaultBuiltinSkills();
      }
      const text: string = fs.readTextSync(p);
      const parsed: Record<string, Object> = JSON.parse(text) as Record<string, Object>;
      const arrObj: Object | undefined = parsed === null ? undefined : parsed['names'];
      if (arrObj === undefined || arrObj === null || !Array.isArray(arrObj)) {
        return SyncEngine.defaultBuiltinSkills();
      }
      const arr: Object[] = arrObj as Object[];
      const out: string[] = [];
      for (let i: number = 0; i < arr.length; i++) {
        if (typeof arr[i] === 'string') {
          out.push(arr[i] as string);
        }
      }
      return out.length > 0 ? out : SyncEngine.defaultBuiltinSkills();
    } catch (e) {
      return SyncEngine.defaultBuiltinSkills();
    }
  }

  /** 当前设备形态（desktop / phone / tablet / foldable；供技能平台过滤）。 */
  private static currentDeviceForm(): string {
    try {
      const t: string = String(deviceInfo.deviceType === undefined ? '' : deviceInfo.deviceType).trim().toLowerCase();
      if (t === '2in1' || t === 'pc' || t === 'desktop') {
        return 'desktop';
      }
      if (t === 'phone' || t === 'tablet' || t === 'foldable') {
        return t;
      }
      return t;
    } catch (e) {
      return '';
    }
  }

  /** 把插件清单并进同步计划（一份文本，固定 unit_id；不再单独触发第二次 cloudSync）。 */
  private static pluginManifestPlan(): UnitPlan | null {
    if (SyncEngine.profileDir.length === 0) {
      return null;
    }
    let json: string = '';
    try {
      json = SyncEngine.exportPluginManifest();
    } catch (e) {
      json = '';
    }
    if (json.length === 0) {
      return null;
    }
    return {
      unitId: makeUnitId(UnitKind.PLUGIN_MANIFEST, 'global', 'current'),
      kind: UnitKind.PLUGIN_MANIFEST,
      workspaceId: 'global',
      sessionId: '',
      version: 0,
      sourcePath: '',
      assetName: 'plugin-manifest.json',
      displayName: '插件清单',
      bytes: json.length,
      updatedAt: Date.now(),
      deviceForm: '',
      sourceCwd: '',
      role: '',
      inlineContent: json
    };
  }

  static currentGeneration(): number {
    return SyncEngine.generation;
  }

  private static invalidateTask(): void {
    SyncEngine.generation++;
    SyncEngine.task?.cancel();
    SyncEngine.progress = initialProgress('upload');
    SyncEngine.progress.note = SyncEngine.running ? '任务已取消，正在等待在途系统调用结束' : '';
    SyncEngine.kindStat = [];
  }
  /** 当前任务进度（UI 轮询它）。 */
  private static progress: TaskProgress = initialProgress('upload');
  /** 工作区映射（workspaceId → 本机 projectKey）；未确认的不会导入 */
  /** 最近一次清单统计（概览用） */
  private static kindStat: KindStat[] = [];

  /** UI 首帧用的初始状态。 */
  static initialState(): SyncEngineState {
    return {
      signedIn: false,
      maskedUnionId: '',
      accountLabel: '',
      enabled: false,
      lastSyncText: '',
      pluginCount: 0,
      displayName: '华为账号用户',
      cloudServiceText: '尚未检测',
      cloudServiceBadge: '未检测',
      cloudServiceOk: false
    };
  }

  static state(): SyncEngineState {
    return {
      signedIn: SyncEngine.unionId.length > 0,
      maskedUnionId: maskUnionId(SyncEngine.unionId),
      /*
       * 已登录但没读到资料 ⇒ 说人话「已登录」，不拿 `****abcd` 冒充账号。
       * 这正是用户反馈「显示得很像内部代号」的根因（docs/378）。
       */
      accountLabel: SyncEngine.accountLabel.length > 0 ? SyncEngine.accountLabel : '已登录',
      enabled: SyncEngine.enabled,
      lastSyncText: SyncEngine.lastSync,
      pluginCount: SyncEngine.pluginCount(),
      displayName: SyncEngine.nickName.length > 0 ? SyncEngine.nickName : '华为账号用户',
      cloudServiceText: SyncEngine.cloudText.length > 0 ? SyncEngine.cloudText : '尚未检测',
      cloudServiceBadge: SyncEngine.cloudBadge.length > 0 ? SyncEngine.cloudBadge : '未检测',
      cloudServiceOk: SyncEngine.cloudOk
    };
  }

  /** 读端侧已安装的用户插件数（不联网、不碰 node_modules）。 */
  static pluginCount(): number {
    if (SyncEngine.profileDir.length === 0) {
      return 0;
    }
    try {
      const m: PluginManifest = readPluginManifest(SyncEngine.profileDir);
      return m.plugins.length;
    } catch (e) {
      return 0;
    }
  }

  /**
   * 导出插件清单（同步到云端用）。
   *
   * 【为什么只导清单不导产物】`node_modules` 有 143 MB 且每端架构不同，
   * 而清单只有几 KB，端侧安装器本来就支持 `github:` / npm 版本两种 spec ⇒
   * 换端时按清单重装即可。
   */
  static exportPluginManifest(): string {
    if (SyncEngine.profileDir.length === 0) {
      return '';
    }
    try {
      const m: PluginManifest = readPluginManifest(SyncEngine.profileDir);
      return toInstallPayload(m);
    } catch (e) {
      return '';
    }
  }

  /** 列出本端的用户插件（设置页展示用）。 */
  static plugins(): PluginSpec[] {
    if (SyncEngine.profileDir.length === 0) {
      return [];
    }
    try {
      return readPluginManifest(SyncEngine.profileDir).plugins;
    } catch (e) {
      return [];
    }
  }

  /**
   * 宿主注入会话根目录（端侧是 `$DSH_HOME/sessions`）。
   *
   * 【为什么由宿主注入】本模块不该知道 DSH_HOME 怎么拼 —— 那是 `hostruntime` 的职责。
   */
  static attachSessionsRoot(root: string): void {
    if (SyncEngine.sessionsRoot !== String(root === undefined || root === null ? '' : root).trim()) {
      SyncEngine.invalidateTask();
    }
    SyncEngine.sessionsRoot = String(root === undefined || root === null ? '' : root).trim();
  }

  /** 宿主注入 profile 目录（插件清单的来源）。 */
  static attachProfileDir(dir: string): void {
    if (SyncEngine.profileDir !== String(dir === undefined || dir === null ? '' : dir).trim()) {
      SyncEngine.invalidateTask();
    }
    SyncEngine.profileDir = String(dir === undefined || dir === null ? '' : dir).trim();
  }

  /**
   * 采纳一次成功登录。
   *
   * @param unionId 官方登录回调里的 UnionID
   */
  private static accountPrefs: preferences.Preferences | undefined = undefined;
  private static accountDirty: boolean = false;
  private static accountRevision: number = 0;
  private static accountFlushing: boolean = false;
  private static accountSaveError: string = '';
  private static restoring: boolean = false;
  private static loginRequest: number = -1;
  /** 本次登录发起时刻（毫秒）；用于给"系统永不返回"兜一个硬上限。 */
  private static loginStartedAt: number = 0;
  /** 最近一次登录失败的原因（成功登录即清空）；供分区显示，不再让 UI 无限转圈。 */
  private static loginNote: string = '';

  static beginLogin(): number {
    SyncEngine.loginRequest = ++SyncEngine.generation;
    SyncEngine.loginStartedAt = Date.now();
    SyncEngine.loginNote = '';
    return SyncEngine.loginRequest;
  }

  static endLogin(request: number): void {
    if (request === SyncEngine.loginRequest) {
      SyncEngine.loginRequest = -1;
      SyncEngine.loginStartedAt = 0;
    }
  }

  /**
   * 登录是否仍在进行（分区据此显示"正在登录"，**且保证一定会结束**）。
   *
   * 【为什么要有硬上限】`silentSignIn()` 已经加了超时，但状态机不能只依赖调用方守约：
   * 若某条路径漏了 `endLogin()`，分区会永远停在"正在登录…"。这里再加一道保险：
   * 超过 {@link LOGIN_HARD_LIMIT_MS} 一律视为已结束，并留下一句可读的原因。
   */
  static isLoggingIn(): boolean {
    if (SyncEngine.loginRequest === -1) {
      return false;
    }
    if (SyncEngine.loginStartedAt > 0 && Date.now() - SyncEngine.loginStartedAt > LOGIN_HARD_LIMIT_MS) {
      SyncEngine.loginRequest = -1;
      SyncEngine.loginStartedAt = 0;
      if (SyncEngine.loginNote.length === 0) {
        SyncEngine.loginNote = '登录超时：系统未返回授权结果（常见于 AGC 未登记本应用签名证书指纹）';
      }
      return false;
    }
    return true;
  }

  /** 最近一次登录失败原因（空串 = 没有失败或已成功登录）。 */
  static loginFailureNote(): string {
    return SyncEngine.loginNote;
  }

  /** 记录一次登录失败原因（成功登录时传空串清空）。 */
  static noteLoginResult(note: string): void {
    SyncEngine.loginNote = note === undefined || note === null ? '' : String(note);
  }
  private static restoreAfter: number = 0;
  static authExpired: boolean = false;
  static restoreNote: string = '';

  private static setAccountSaveError(note: string): void {
    const previous: string = SyncEngine.accountSaveError;
    SyncEngine.accountSaveError = note;
    if (SyncEngine.restoreNote.length === 0 || SyncEngine.restoreNote === previous) {
      SyncEngine.restoreNote = note;
    }
  }

  private static saveAccount(): void {
    SyncEngine.accountDirty = true;
    SyncEngine.accountRevision++;
    SyncEngine.flushAccount();
  }

  private static flushAccount(): void {
    const store: preferences.Preferences | undefined = SyncEngine.accountPrefs;
    if (store === undefined || !SyncEngine.accountDirty || SyncEngine.accountFlushing) { return; }
    const revision: number = SyncEngine.accountRevision;
    SyncEngine.accountFlushing = true;
    try {
      store.putSync('account', SyncEngine.unionId);
      store.putSync('label', SyncEngine.accountLabel);
      store.putSync('enabled', SyncEngine.enabled);
      store.putSync('pendingAction', SyncEngine.retryAction);
      store.flush().then((): void => {
        SyncEngine.accountFlushing = false;
        if (revision === SyncEngine.accountRevision) {
          SyncEngine.accountDirty = false;
          SyncEngine.setAccountSaveError('');
        } else {
          SyncEngine.flushAccount();
        }
      }).catch((): void => {
        SyncEngine.accountFlushing = false;
        SyncEngine.setAccountSaveError('账号设置保存失败，稍后自动重试');
        if (revision !== SyncEngine.accountRevision) { SyncEngine.flushAccount(); }
      });
    } catch (e) {
      SyncEngine.accountFlushing = false;
      SyncEngine.setAccountSaveError('账号设置保存失败，稍后自动重试');
    }
  }

  static attachAccount(ctx: common.UIAbilityContext): void {
    SyncEngine.loadIssues(ctx);
    try {
      if (SyncEngine.accountPrefs === undefined) {
        SyncEngine.accountPrefs = preferences.getPreferencesSync(ctx, { name: 'dshm_sync_account' });
      }
    } catch (e) {
      SyncEngine.setAccountSaveError('账号设置暂时不可用，稍后自动重试');
      return;
    }
    if (SyncEngine.accountDirty) {
      SyncEngine.flushAccount();
      return;
    }
    SyncEngine.setAccountSaveError('');
    if (SyncEngine.loginRequest === SyncEngine.generation || SyncEngine.restoring || SyncEngine.unionId.length > 0 || Date.now() < SyncEngine.restoreAfter || SyncEngine.authExpired) { return; }
    try {
      const store: preferences.Preferences = SyncEngine.accountPrefs;
      const expected: string = String(store.getSync('account', ''));
      if (expected.length === 0) { SyncEngine.restoreAfter = Number.MAX_SAFE_INTEGER; return; }
      const generation: number = SyncEngine.generation;
      const label: string = String(store.getSync('label', ''));
      const enabled: boolean = store.getSync('enabled', false) === true;
      const previous: string = String(store.getSync('pendingAction', ''));
      SyncEngine.restoring = true;
      SyncEngine.restoreNote = '正在恢复华为账号授权…';
      silentSignIn(ctx, false).then((r: SilentSignInResult): void => {
        if (generation !== SyncEngine.generation) { return; }
        if (r.kind === SilentSignInKind.OK && r.unionId === expected) {
          SyncEngine.applyLogin(r.unionId);
          SyncEngine.restoreSettings(label, enabled, previous);
          SyncEngine.saveAccount();
        } else {
          SyncEngine.authExpired = r.kind === SilentSignInKind.NOT_SIGNED_IN || r.kind === SilentSignInKind.OK;
          SyncEngine.restoreNote = SyncEngine.authExpired ? '原账号授权失效或已切换，请重新登录' : r.reason;
          SyncEngine.restoreAfter = Date.now() + 30000;
        }
      }).catch((): void => {
        if (generation === SyncEngine.generation) { SyncEngine.restoreNote = '暂时无法恢复账号，稍后自动重试'; SyncEngine.restoreAfter = Date.now() + 30000; }
      }).finally((): void => { SyncEngine.restoring = false; });
    } catch (e) {
      SyncEngine.restoreNote = '暂时无法读取账号设置，稍后自动重试';
      SyncEngine.restoreAfter = Date.now() + 30000;
    }
  }

  static adoptLogin(unionId: string): void {
    if (unionId.length > 0 && unionId === SyncEngine.unionId) { return; }
    /* 登录成功：清掉上一次的失败原因，否则分区会一直显示旧原因 */
    SyncEngine.loginNote = '';
    const store = SyncEngine.accountPrefs;
    const restore = !SyncEngine.accountDirty && SyncEngine.unionId.length === 0 && store !== undefined;
    let label: string = '';
    let enabled: boolean = false;
    let previous: string = '';
    if (restore && store !== undefined && unionId.length > 0 && store.getSync('account', '') === unionId) {
      label = String(store.getSync('label', ''));
      enabled = store.getSync('enabled', false) === true;
      previous = String(store.getSync('pendingAction', ''));
    }
    SyncEngine.applyLogin(unionId);
    SyncEngine.restoreSettings(label, enabled, previous);
    SyncEngine.saveAccount();
  }

  private static restoreSettings(label: string, enabled: boolean, previous: string): void {
    SyncEngine.accountLabel = label;
    SyncEngine.enabled = enabled;
    if (enabled) { SyncEngine.setCloudService(false, '已开启，等待云端确认', '待确认'); }
    if (previous === 'upload' || previous === 'pull') {
      SyncEngine.retryAction = previous;
      SyncEngine.progress = initialProgress(previous);
      SyncEngine.finishProgress('上次同步未确认完成，可重试', true);
    }
  }

  private static applyLogin(unionId: string): void {
    SyncEngine.invalidateTask();
    const next: string = String(unionId === undefined || unionId === null ? '' : unionId).trim();
    let prior: string = SyncEngine.unionId;
    if (prior.length === 0) {
      try {
        prior = String(SyncEngine.accountPrefs?.getSync('account', '') ?? '');
      } catch (e) {
        prior = '';
      }
    }
    if (prior !== next) {
      SyncEngine.retryAction = '';
      SyncEngine.lastSync = '';
      SyncEngine.progress = initialProgress('');
    }
    SyncEngine.unionId = next;
    /*
     * 【docs/378】换账号时旧账号的展示名必须立即作废，否则会短暂串号显示。
     * 展示名由登录后的独立异步调用回填，不在这里猜。
     */
    SyncEngine.accountLabel = '';
    SyncEngine.nickName = '';
    /*
     * 登录成功只确立"账号身份"，**不代表云服务已连接**。
     * 云服务状态初始化为"待开启"，等真实启用后再由 setCloudService 改写。
     */
    SyncEngine.cloudOk = false;
    SyncEngine.cloudText = '登录成功，云同步尚未开启';
    SyncEngine.cloudBadge = '待开启';
    SyncEngine.authExpired = false;
    SyncEngine.restoreNote = SyncEngine.accountSaveError;
    SyncEngine.enabled = false;
  }

  /**
   * 采纳可选的用户资料（`profile` 授权成功后调用）。
   *
   * @param nick 昵称；空串表示没有授权，展示层退回默认称谓
   */
  static adoptProfile(nick: string): void {
    SyncEngine.nickName = String(nick === undefined || nick === null ? '' : nick).trim().slice(0, 40);
  }

  /**
   * 采纳账号展示名（docs/378）。
   *
   * 【为什么单独一个方法】展示名的来源是 `HuaweiCloud.fetchAccountDisplayName()`，
   * 与"昵称授权"是两件事：前者必然已二次脱敏、可直接上 UI；后者可能为空。
   * 失败时传空串 ⇒ `state()` 退回「已登录」，不会退回 `****abcd`。
   */
  static adoptAccountLabel(label: string): void {
    if (SyncEngine.unionId.length === 0) { return; }
    SyncEngine.accountLabel = String(label === undefined || label === null ? '' : label).trim().slice(0, 40);
    SyncEngine.saveAccount();
  }

  /**
   * 记录云服务的**实测**状态（由同步链路的真实结果调用）。
   *
   * @param ok 是否可用
   * @param text 一句话说明
   * @param badge 短徽标
   */
  static setCloudService(ok: boolean, text: string, badge: string): void {
    SyncEngine.cloudOk = ok;
    SyncEngine.cloudText = String(text === undefined ? '' : text);
    SyncEngine.cloudBadge = String(badge === undefined ? '' : badge);
  }

  /** 退出登录：清内存态与开关（**不动本机会话数据**）。 */
  static signOut(): void {
    SyncEngine.invalidateTask();
    SyncEngine.unionId = '';
    SyncEngine.enabled = false;
    SyncEngine.lastSync = '';
    /* 资料与云服务状态都是**这个账号**的，退出必须一并清掉（防止串号显示） */
    SyncEngine.nickName = '';
    SyncEngine.accountLabel = '';
    SyncEngine.cloudOk = false;
    SyncEngine.cloudText = '';
    SyncEngine.cloudBadge = '';
    SyncEngine.authExpired = false;
    SyncEngine.restoreNote = SyncEngine.accountSaveError;
    SyncEngine.restoreAfter = Number.MAX_SAFE_INTEGER;
    SyncEngine.journal('');
  }

  /**
   * 设置同步开关。
   *
   * @returns '' 表示成功；非空为失败原因（给用户看）
   */
  static async setEnabled(on: boolean): Promise<string> {
    if (on && SyncEngine.unionId.length === 0) {
      return '请先登录华为账号';
    }
    SyncEngine.enabled = on;
    SyncEngine.setCloudService(false, on ? '已开启，等待云端确认' : '云同步已关闭', on ? '待确认' : '已关闭');
    SyncEngine.saveAccount();
    if (!on) {
      SyncEngine.invalidateTask();
      SyncEngine.lastSync = '已关闭';
      return '';
    }
    SyncEngine.lastSync = '等待首次同步';
    return '';
  }

  /** 统计待同步范围（读本地清单，不发网络请求）。 */
  static scopeSummary(): SyncScopeSummary | null {
    if (SyncEngine.sessionsRoot.length === 0) {
      return null;
    }
    try {
      const manifest: SyncManifest = buildManifest(SyncEngine.sessionsRoot);
      return { sessionCount: manifest.sessionCount, totalBytes: manifest.totalBytes };
    } catch (e) {
      return null;
    }
  }

  /** 把所有单元 ID 加上当前设备前缀，保证各设备备份互不覆盖、可各自恢复。 */
  private static scopePlanForDevice(plan: PlanResult, deviceKey: string): PlanResult {
    const scoped: UnitPlan[] = [];
    const srcPlans: UnitPlan[] = (plan === undefined || plan === null || plan.plans === undefined
      || plan.plans === null) ? [] : plan.plans;
    for (let i: number = 0; i < srcPlans.length; i++) {
      const p: UnitPlan = srcPlans[i];
      scoped.push({
        unitId: scopeUnitId(deviceKey, p.unitId),
        kind: p.kind,
        workspaceId: p.workspaceId,
        sessionId: p.sessionId,
        version: p.version,
        sourcePath: p.sourcePath,
        assetName: p.assetName,
        displayName: p.displayName,
        bytes: p.bytes,
        updatedAt: p.updatedAt,
        deviceForm: p.deviceForm,
        sourceCwd: p.sourceCwd,
        role: p.role,
        inlineContent: p.inlineContent
      });
    }
    return {
      plans: scoped,
      skipped: (plan === undefined || plan === null || plan.skipped === undefined) ? [] : plan.skipped,
      workspaces: (plan === undefined || plan === null || plan.workspaces === undefined) ? [] : plan.workspaces
    };
  }

  /**
   * 立即同步一次（**真实上传链路**，docs/313 批次 B）。
   *
   * 流程见 `UploadRunner`：扫描 → 搬 Asset → 写 sync_units → 云端同步 → 核对。
   * 结果如实写进 `lastSync` 与云服务状态，**不谎报成功**。
   *
   * @param ctx 应用上下文（由宿主传入，本模块不缓存 Context 以免泄漏）
   * @returns '' 表示成功；非空为失败原因
   */
  static async syncNow(ctx: common.Context): Promise<string> {
    if (!SyncEngine.enabled) {
      return '请先开启云同步';
    }
    if (SyncEngine.unionId.length === 0) {
      return '请先登录华为账号';
    }
    if (SyncEngine.sessionsRoot.length === 0) {
      return '同步目录未就绪';
    }
    if (SyncEngine.running) {
      return '已有同步任务在进行';
    }
    SyncEngine.running = true;
    const task: SyncTask = new SyncTask();
    SyncEngine.task = task;
    SyncEngine.journal('upload');
    SyncEngine.progress = initialProgress('upload');
    SyncEngine.progress.note = '正在扫描本机数据…';
    SyncEngine.progress.stage = 'scan';
    SyncEngine.lastSync = '正在同步…';
    try {
      /*
       * 规划范围（v2）：会话 + 附件 + 用户自建技能 + 工作区元数据 + 插件清单。
       * 工作区产出文件、设置、定时任务、凭据不在范围内。
       */
      const home: string = SyncEngine.homeOf(SyncEngine.sessionsRoot);
      const parts: PlanResult[] = [
        planSessions(SyncEngine.sessionsRoot),
        planAttachments(`${home}/attachments`),
        planSkills(`${home}/skills`, SyncEngine.builtinSkillNames(home), SyncEngine.currentDeviceForm()),
        planWorkspaces(SyncEngine.sessionsRoot, `${home}/storages/workspace.json`)
      ];
      const pm: UnitPlan | null = SyncEngine.pluginManifestPlan();
      if (pm !== null) {
        parts.push({ plans: [pm], skipped: [], workspaces: [] });
      }
      const plan: PlanResult = mergePlans(parts);
      const scopedPlan: PlanResult = SyncEngine.scopePlanForDevice(plan, deviceIdNow());
      const report: UploadReport = await runUpload(ctx, scopedPlan, (p: TaskProgress) => {
        if (task.isCurrent()) { SyncEngine.progress = p; }
      }, task);
      task.check();
      const uploadIssues: string = SyncEngine.uploadIssuesText(report);
      let uploadSummary: string = report.summary;
      if (uploadIssues.length > 0) {
        const nl: number = uploadIssues.indexOf('\n');
        const firstIssue: string = nl >= 0 ? uploadIssues.slice(0, nl) : uploadIssues;
        uploadSummary += `；首项${firstIssue}`;
        SyncEngine.saveIssues(ctx, uploadIssues);
      } else if (report.ok) {
        SyncEngine.saveIssues(ctx, '');
      }
      SyncEngine.lastSync = uploadSummary;
      /* 云服务状态按真实结果更新（不是"登录了就可用"） */
      if (report.cloudError.length > 0) {
        SyncEngine.setCloudService(false, report.cloudError, '异常');
      } else if (report.ok) {
        SyncEngine.setCloudService(true, '已连接，数据可同步到云端', '已连接');
      } else {
        SyncEngine.setCloudService(false, '部分项目未同步成功', '部分失败');
      }
      if (report.ok) {
        SyncEngine.finishProgress(SyncEngine.lastSync, false);
        SyncEngine.journal('');
        return '';
      }
      return SyncEngine.failSync('upload', SyncEngine.lastSync);
    } catch (e) {
      if (!task.isCurrent()) { return '同步任务已取消'; }
      const msg: string = e === undefined || e === null ? '未知错误' : String((e as BusinessError).message);
      SyncEngine.setCloudService(false, msg, '异常');
      return SyncEngine.failSync('upload', `同步失败：${msg}`);
    } finally {
      if (SyncEngine.task === task) {
        SyncEngine.running = false;
        SyncEngine.task = undefined;
      }
    }
  }

  /**
   * 拉取 + 导入（**两段独立进度**，docs/313 §5.2 / §5.3）。
   *
   * 顺序严格分开：
   * ```text
   * ① 拉取：触发 SYNC_MODE_CLOUD_FIRST，让系统把云端记录与资产下载到本机
   * ② 导入：把已就绪的资产按六道闸落回会话树
   * ```
   * 「下载完成」不等于「导入完成」——两个进度分别上报，页面也分别显示。
   *
   * @param ctx 应用上下文
   * @param templates 可选：用户为云端工作区指定的本机 projectKey（未给则用同 ID 候选）
   */
  private static finishProgress(note: string, failed: boolean): void {
    const progress: TaskProgress = SyncEngine.progress;
    progress.stage = failed ? 'failed' : 'done';
    progress.finished = true;
    progress.currentUnitId = '';
    progress.note = note;
    SyncEngine.lastSync = note;
  }

  private static failSync(action: string, reason: string): string {
    SyncEngine.finishProgress(reason, true);
    SyncEngine.journal(action);
    return reason;
  }

  private static failPullOrImport(detail: string): string {
    const progress: TaskProgress = SyncEngine.progress;
    const prefix: string = progress.task === 'import' ? '本地导入失败' : '云端拉取失败';
    const reason: string = `${prefix}：${detail}`;
    if (progress.task === 'pull') { SyncEngine.setCloudService(false, detail, '异常'); }
    return SyncEngine.failSync('pull', reason);
  }

  /**
   * 拉取前修复：本地同步表里有稳定路径记录，但对应资产文件缺失或大小不符时，
   * 系统会把该行当成“已存在”而不重新下载（status 保持 ASSET_NORMAL）。
   * 在 setDistributedTables 声明之前删除这些本地镜像行，随后 CLOUD_FIRST 会重新下行
   * 云侧记录并触发资产下载；不触碰用户数据，也不上传删除。
   */
  private static async repairMissingLocalAssets(store: relationalStore.RdbStore,
    ctx: common.Context, task: SyncTask): Promise<void> {
    const staleIds: string[] = [];
    try {
      const rs: relationalStore.ResultSet = await store.querySql(
        `SELECT unit_id, kind, bytes, payload FROM ${SYNC_TABLE} WHERE device_id = ?`, [deviceIdNow()]);
      try {
        while (await rs.goToNextRow()) {
          task.check();
          const kind: string = rs.getString(rs.getColumnIndex('kind'));
          if (kind !== 'session' && kind !== 'attachment' && kind !== 'skill' && kind !== 'workspace') {
            continue;
          }
          const unitId: string = rs.getString(rs.getColumnIndex('unit_id'));
          const bytes: number = rs.getLong(rs.getColumnIndex('bytes'));
          let localPath: string = '';
          try {
            const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
            localPath = normalizeAssetPath(
              asset.path === undefined ? '' : String(asset.path),
              asset.uri === undefined ? '' : String(asset.uri));
          } catch (assetError) {
            localPath = '';
          }
          if (localPath.length === 0 || isLegacySnapshotAssetPath(localPath)
            || !isStableImportAssetPath(ctx, localPath)) {
            continue;
          }
          let ready: boolean = false;
          try {
            ready = fs.statSync(localPath).size === bytes;
          } catch (statError) {
            ready = false;
          }
          if (!ready) {
            staleIds.push(unitId);
          }
        }
      } finally {
        await rs.close();
      }
    } catch (e) {
      hilog.warn(0xD5A1, 'platform/sync', 'repairMissingLocalAssets scan failed: %{public}s', String(e));
      return;
    }
    if (staleIds.length === 0) {
      return;
    }
    const del = await deleteUnits(store, staleIds, task);
    task.check();
    hilog.warn(0xD5A1, 'platform/sync', 'repairMissingLocalAssets removed=%{public}d ok=%{public}s err=%{public}s',
      staleIds.length, String(del.ok), del.error);
  }

  static async pullAndImport(ctx: common.Context): Promise<string> {
    if (SyncEngine.unionId.length === 0) {
      return '请先登录华为账号';
    }
    if (SyncEngine.sessionsRoot.length === 0) {
      return '同步目录未就绪';
    }
    if (SyncEngine.running) {
      return '已有同步任务在进行';
    }
    SyncEngine.running = true;
    const task: SyncTask = new SyncTask();
    SyncEngine.task = task;
    SyncEngine.journal('pull');
    SyncEngine.progress = initialProgress('pull');
    try {
      const storeRes = await openStore(ctx);
      task.check();
      if (!storeRes.ok || storeRes.value === null) {
        return SyncEngine.failPullOrImport(storeRes.error);
      }
      const store: relationalStore.RdbStore = storeRes.value;
      await SyncEngine.repairMissingLocalAssets(store, ctx, task);
      task.check();


      try {
        const rsCount: relationalStore.ResultSet = await store.querySql(`SELECT COUNT(*) AS n FROM ${SYNC_TABLE}`);
        try {
          if (await rsCount.goToFirstRow()) {
            hilog.warn(0xD5A1, 'platform/sync', 'pullStart rows=%{public}d',
              rsCount.getLong(rsCount.getColumnIndex('n')));
          }
        } finally {
          await rsCount.close();
        }
      } catch (diagError) {
        /* 仅诊断 */
      }

      /* ── ① 拉取同步表记录（API 26 先按需，不直接下载未预建目录的资产） ── */
      SyncEngine.progress.stage = 'discover';
      SyncEngine.progress.note = '正在从云端拉取…';
      const enable = await enableCloudSync(store, true);
      task.check();
      if (!enable.ok) {
        return SyncEngine.failPullOrImport(enable.error);
      }
      const pullRes: StorePullResult = await SyncEngine.pullCloud(store, task);
      task.check();
      if (!pullRes.ok) {
        return SyncEngine.failPullOrImport(pullRes.error);
      }

      /* ── ② 过滤旧版 snapshot 记录 → 预建目录 → 按需下载并校验资产 ── */
      let rawCandidates: ImportCandidate[] = await discoverImportCandidates(store, [], deviceIdNow());
      task.check();
      let split: PullCandidateSplit = SyncEngine.splitImportCandidates(rawCandidates);
      let legacyCount: number = split.legacy;
      let candidates: ImportCandidate[] = split.supported;
      let assetDownloadError: string = '';
      const candidatePaths: string[] = [];
      for (let i: number = 0; i < candidates.length; i++) {
        candidatePaths.push(candidates[i].assetPath);
      }
      const dirPrep = ensureImportAssetDirs(ctx, candidatePaths);
      if (dirPrep.errors.length > 0) {
        assetDownloadError = dirPrep.errors[0];
      }
      const missingIds: string[] = SyncEngine.collectMissingStableIds(ctx, candidates);
      if (missingIds.length > 0) {
        SyncEngine.progress.stage = 'fetch_asset';
        SyncEngine.progress.note = `正在下载云端资产（${missingIds.length} 项）…`;
        let downloadNote: string = '';
        if (deviceInfo.sdkApiVersion >= 26) {

          const exRes = await runCloudSyncEx(store, missingIds,
            (schedule: number, code: number) => {
              if (task.isCurrent()) {
                SyncEngine.progress.note = `云端资产下载中（schedule=${schedule} code=${code}）`;
              }
            }, 120000, () => task.isCurrent());
          task.check();
          if (!exRes.ok) {
            downloadNote = `按需下载：${exRes.error}`;
          }
        }
        /* 按需下载不可用或未落盘：回退到「预建目录后再做一次 CLOUD_FIRST」
         * （assetDownloadOnDemand=false，让系统把数据与资产一起同步下来）。 */
        if (SyncEngine.hasMissingStableAsset(ctx, candidates)) {
          const off = await enableCloudSync(store, false);
          task.check();
          if (!off.ok) {
            downloadNote += `${downloadNote.length > 0 ? '；' : ''}回退配置：${off.error}`;
          } else {
            const second = await SyncEngine.pullCloud(store, task);
            task.check();
            if (!second.ok) {
              downloadNote += `${downloadNote.length > 0 ? '；' : ''}回退拉取：${second.error}`;
            }
          }
        }
        rawCandidates = await discoverImportCandidates(store, [], deviceIdNow());
        task.check();
        split = SyncEngine.splitImportCandidates(rawCandidates);
        legacyCount = split.legacy;
        candidates = split.supported;
        const refreshedPaths: string[] = [];
        for (let i: number = 0; i < candidates.length; i++) {
          refreshedPaths.push(candidates[i].assetPath);
        }
        const refreshPrep = ensureImportAssetDirs(ctx, refreshedPaths);
        if (refreshPrep.errors.length > 0 && downloadNote.length === 0) {
          downloadNote = refreshPrep.errors[0];
        }
        const missingAfter: string[] = SyncEngine.collectMissingStableIds(ctx, candidates);
        if (missingAfter.length > 0) {
          assetDownloadError = downloadNote.length > 0
            ? downloadNote
            : (assetDownloadError.length > 0
              ? assetDownloadError : '云端资产下载后仍未落盘（请检查云空间/系统日志）');
        } else {
          assetDownloadError = '';
        }
      }

      /* ── ③ 导入 ─────────────────────────────────────────────────── */
      SyncEngine.progress = initialProgress('import');
      SyncEngine.progress.note = '正在导入…';
      const home: string = SyncEngine.homeOf(SyncEngine.sessionsRoot);
      const mappings: WorkspaceMapping[] = await SyncEngine.resolveWorkspaceMappings(store, home);
      task.check();
      const report: ImportReport = await runImport(ctx, SyncEngine.sessionsRoot, candidates,
        mappings, (p: TaskProgress) => {
          if (task.isCurrent()) { SyncEngine.progress = p; }
        }, task, SyncEngine.hostOrigin);
      task.check();
      /* 导入成功的行也记入账本「上次同步确认摘要」，供后续上传对账 */
      const outcomeMap: Map<string, UnitOutcome> = new Map<string, UnitOutcome>();
      for (let i: number = 0; i < report.outcomes.length; i++) {
        const o: ImportOutcome = report.outcomes[i];
        outcomeMap.set(o.unitId, o.outcome);
      }
      for (let i: number = 0; i < candidates.length; i++) {
        const cand: ImportCandidate = candidates[i];
        const oc: UnitOutcome | undefined = outcomeMap.get(cand.unitId);
        if (oc === UnitOutcome.OK || oc === UnitOutcome.SKIPPED) {
          const sha: string = String(cand.sha256).toLowerCase();
          if (sha.length === 64) {
            await markSynced(store, cand.unitId, sha);
          }
        }
      }
      task.check();
      let summary: string = report.summary;
      if (legacyCount > 0) {
        summary += `；旧版快照记录 ${legacyCount} 项已跳过（不再兼容）`;
      }
      if (assetDownloadError.length > 0 && !report.ok) {
        summary += `；资产下载异常：${assetDownloadError}`;
      }
      const importIssues: string = SyncEngine.importIssuesText(report);
      if (importIssues.length > 0) {
        SyncEngine.saveIssues(ctx, importIssues);
      } else if (report.ok) {
        SyncEngine.saveIssues(ctx, '');
      }
      SyncEngine.setCloudService(report.ok, summary, report.ok ? '已连接' : '存在遗漏/失败');
      if (!report.ok) { return SyncEngine.failSync('pull', summary); }
      SyncEngine.finishProgress(summary, false);
      SyncEngine.journal('');
      return '';
    } catch (e) {
      if (!task.isCurrent()) { return '同步任务已取消'; }
      const msg: string = e === undefined || e === null ? '未知错误' : String((e as BusinessError).message);
      return SyncEngine.failPullOrImport(msg);
    } finally {
      if (SyncEngine.task === task) {
        SyncEngine.running = false;
        SyncEngine.task = undefined;
      }
    }
  }

  private static splitImportCandidates(list: ImportCandidate[]): PullCandidateSplit {
    const supported: ImportCandidate[] = [];
    let legacy: number = 0;
    for (let i: number = 0; i < list.length; i++) {
      const c: ImportCandidate = list[i];
      if (isLegacySnapshotAssetPath(c.assetPath)) {
        legacy++;
      } else {
        supported.push(c);
      }
    }
    return { supported: supported, legacy: legacy };
  }

  /** 返回路径属于稳定 units/ 且文件不存在或大小不符的候选 unit_id。 */
  private static collectMissingStableIds(ctx: common.Context, list: ImportCandidate[]): string[] {
    const out: string[] = [];
    for (let i: number = 0; i < list.length; i++) {
      const c: ImportCandidate = list[i];
      if (!isStableImportAssetPath(ctx, c.assetPath)) {
        continue;
      }
      let ready: boolean = false;
      try {
        ready = fs.statSync(c.assetPath).size === c.bytes;
      } catch (e) {
        ready = false;
      }
      if (!ready) {
        out.push(c.unitId);
      }
    }
    return out;
  }

  private static hasMissingStableAsset(ctx: common.Context, list: ImportCandidate[]): boolean {
    return SyncEngine.collectMissingStableIds(ctx, list).length > 0;
  }

  /** 触发一次 CLODE_FIRST 拉取（抽出来便于按结果收敛进度文案）。 */
  private static async pullCloud(store: relationalStore.RdbStore, task: SyncTask): Promise<StorePullResult> {
    const res = await runCloudSync(store, relationalStore.SyncMode.SYNC_MODE_CLOUD_FIRST,
      (schedule: number, code: number) => {
        if (!task.isCurrent()) { return; }
        SyncEngine.progress.note = `云端拉取中（schedule=${schedule} code=${code}）`;
      }, 120000, () => task.isCurrent());
    return { ok: res.ok, error: res.error };
  }

  /**
   * 解析工作区映射（workspaceId → 本机目标目录）。
   *
   * 两个来源：
   *   ① 本机现有工作区注册表 `$DSH_HOME/storages/workspace.json`（同路径工作区直接复用原目录）；
   *   ② 云端 `workspace/<wsId>/meta` 记录：本机还没有该工作区时，映射到
   *      `$DSH_HOME/imported-workspaces/<wsId>`（由宿主导入时创建目录并写注册表）。
   */
  private static async resolveWorkspaceMappings(store: relationalStore.RdbStore,
    home: string): Promise<WorkspaceMapping[]> {
    const byId: Map<string, WorkspaceMapping> = new Map<string, WorkspaceMapping>();
    /* ① 本机注册表 */
    try {
      const regPath: string = `${home}/storages/workspace.json`;
      if (fs.accessSync(regPath)) {
        const text: string = fs.readTextSync(regPath);
        const parsed: Record<string, Object> = JSON.parse(text) as Record<string, Object>;
        if (parsed !== null && parsed['tables'] !== undefined && parsed['tables'] !== null) {
          const tables: Record<string, Object> = parsed['tables'] as Record<string, Object>;
          if (tables['workspaces'] !== undefined && tables['workspaces'] !== null) {
            const table: Record<string, Object> = tables['workspaces'] as Record<string, Object>;
            const keys: string[] = Object.keys(table);
            for (let i: number = 0; i < keys.length; i++) {
              const recObj: Object = table[keys[i]];
              if (recObj === undefined || recObj === null || typeof recObj !== 'object') {
                continue;
              }
              const rec: Record<string, Object> = recObj as Record<string, Object>;
              const pathText: string = rec['path'] === undefined ? '' : String(rec['path']);
              if (pathText.length === 0) {
                continue;
              }
              const pk: string = projectKeyOf(pathText);
              if (pk.length === 0) {
                continue;
              }
              const wsId: string = workspaceIdOfProjectKey(pk);
              const title: string = rec['title'] === undefined ? '' : String(rec['title']);
              byId.set(wsId, { workspaceId: wsId, projectKey: pk, cwd: pathText, title: title });
            }
          }
        }
      }
    } catch (e) {
      /* 注册表读不了：只靠云端工作区元数据 */
    }
    /* ② 云端工作区元数据（本机没有的工作区映射到 imported-workspaces/<wsId>） */
    try {
      const rs = await store.querySql(
        `SELECT workspace_id, payload FROM ${SYNC_TABLE} WHERE kind = 'workspace' AND device_id = ?`,
        [deviceIdNow()]);
      try {
        while (await rs.goToNextRow()) {
          const wsId: string = rs.getString(rs.getColumnIndex('workspace_id'));
          if (wsId.length === 0 || byId.has(wsId)) {
            continue;
          }
          let title: string = '';
          try {
            const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
            const p: string = normalizeAssetPath(
              asset.path === undefined ? '' : String(asset.path),
              asset.uri === undefined ? '' : String(asset.uri));
            if (p.length > 0 && fs.accessSync(p)) {
              const metaText: string = fs.readTextSync(p);
              const meta: Record<string, Object> = JSON.parse(metaText) as Record<string, Object>;
              if (meta !== null && meta['title'] !== undefined) {
                title = String(meta['title']);
              }
            }
          } catch (metaError) {
            title = '';
          }
          const cwd: string = `${home}/imported-workspaces/${wsId}`;
          const pk: string = projectKeyOf(cwd);
          if (pk.length === 0) {
            continue;
          }
          byId.set(wsId, { workspaceId: wsId, projectKey: pk, cwd: cwd, title: title });
        }
      } finally {
        await rs.close();
      }
    } catch (e) {
      /* 查询失败：用本机注册表已有的映射 */
    }
    /* ③ 兜底：会话行引用了未知 workspaceId（旧记录缺 workspace 元数据）时也自动建导入工作区映射 */
    try {
      const rs2 = await store.querySql(
        `SELECT DISTINCT workspace_id FROM ${SYNC_TABLE} WHERE kind = 'session' AND workspace_id != '' AND device_id = ?`,
        [deviceIdNow()]);
      try {
        while (await rs2.goToNextRow()) {
          const wsId: string = rs2.getString(rs2.getColumnIndex('workspace_id'));
          if (wsId.length === 0 || byId.has(wsId)) {
            continue;
          }
          const cwd: string = `${home}/imported-workspaces/${wsId}`;
          const pk: string = projectKeyOf(cwd);
          if (pk.length === 0) {
            continue;
          }
          byId.set(wsId, { workspaceId: wsId, projectKey: pk, cwd: cwd, title: wsId });
        }
      } finally {
        await rs2.close();
      }
    } catch (e) {
      /* 兜底失败：仍保留已解析的映射 */
    }
    const out: WorkspaceMapping[] = [];
    byId.forEach((m: WorkspaceMapping) => { out.push(m); });
    return out;
  }

  /** 刷新清单统计（设置页概览与清单页用）。 */
  static async refreshStat(ctx: common.Context): Promise<void> {
    const generation: number = SyncEngine.generation;
    const storeRes = await openStore(ctx);
    if (generation !== SyncEngine.generation) { return; }
    if (!storeRes.ok || storeRes.value === null) {
      return;
    }
    const st = await statByKind(storeRes.value);
    if (generation !== SyncEngine.generation) { return; }
    if (st.ok && st.value !== null) {
      SyncEngine.kindStat = st.value;
    }
  }

  /** 读最近一次清单统计（同步返回，UI 直接用）。 */
  static stats(): KindStat[] {
    return SyncEngine.kindStat;
  }

  /**
   * 读云端插件清单原文（批次 D）。
   *
   * 【从哪里读】同步表里 `kind = 'plugin_manifest'` 那条单元的 Asset 文件内容。
   * 读不到就返回空串 —— 调用方据此如实显示"云端没有清单"，
   * 而不是伪造一份空清单让用户以为"已同步"。
   */
  static async readRemotePluginManifest(ctx: common.Context): Promise<string> {
    const storeRes = await openStore(ctx);
    if (!storeRes.ok || storeRes.value === null) {
      return '';
    }
    const store: relationalStore.RdbStore = storeRes.value;
    try {
      let unitId: string = '';
      let expectedBytes: number = 0;
      let payloadPath: string = '';
      const rs = await store.querySql(
        `SELECT unit_id, bytes, payload FROM ${SYNC_TABLE} WHERE kind = 'plugin_manifest' AND device_id = ? LIMIT 1`,
        [deviceIdNow()]);
      try {
        if (!(await rs.goToFirstRow())) {
          return '';
        }
        unitId = rs.getString(rs.getColumnIndex('unit_id'));
        expectedBytes = rs.getLong(rs.getColumnIndex('bytes'));
        try {
          const asset: relationalStore.Asset = rs.getAsset(rs.getColumnIndex('payload'));
          payloadPath = normalizeAssetPath(
            asset.path === undefined ? '' : String(asset.path),
            asset.uri === undefined ? '' : String(asset.uri));
        } catch (assetError) {
          payloadPath = '';
        }
      } finally {
        await rs.close();
      }
      const candidates: string[] = [];
      if (unitId.length > 0) {
        try {
          const lrs = await store.querySql(
            `SELECT path FROM ${LOCAL_ASSET_TABLE} WHERE unit_id = ?`, [unitId]);
          try {
            if (await lrs.goToFirstRow()) {
              const lp: string = lrs.getString(lrs.getColumnIndex('path'));
              if (lp.length > 0) {
                candidates.push(lp);
              }
            }
          } finally {
            await lrs.close();
          }
        } catch (ledgerError) {
          /* 账本读不到时继续尝试 payload 路径 */
        }
      }
      if (payloadPath.length > 0) {
        candidates.push(payloadPath);
      }
      for (let i: number = 0; i < candidates.length; i++) {
        const path: string = candidates[i];
        try {
          if (!fs.accessSync(path)) {
            continue;
          }
          if (expectedBytes > 0 && fs.statSync(path).size !== expectedBytes) {
            continue;
          }
          return fs.readTextSync(path);
        } catch (readError) {
          /* 尝试下一个候选路径 */
        }
      }
      return '';
    } catch (e) {
      return '';
    }
  }

  /**
   * 比较**云端插件清单**与**本机清单**（批次 D）。
   *
   * 云端清单来自同步表里的 `plugin_manifest` 单元；本机清单直接读 profile。
   * @returns 缺失 / 版本不同 / 一致 三组
   */
  static async pluginDiff(ctx: common.Context, remoteJson: string): Promise<PluginDiff> {
    const remote: PluginSpec[] = parseManifestPlugins(remoteJson);
    const local: PluginSpec[] = SyncEngine.profileDir.length > 0
      ? readPluginManifest(SyncEngine.profileDir).plugins : [];
    return diffPlugins(remote, local);
  }

  /**
   * 按用户勾选安装插件（批次 D）。
   *
   * 【默认不自动装】插件组合直接影响应用能否启动；不替用户做决定（docs/313 §13）。
   */
  static async restorePlugins(ctx: common.Context, specs: PluginSpec[]): Promise<PluginRestoreReport> {
    if (SyncEngine.running || SyncEngine.unionId.length === 0) {
      return { ok: false, summary: '未登录或已有同步任务在进行', outcomes: [], needsRestart: false };
    }
    if (specs.length === 0) {
      return { ok: true, summary: '没有选择要安装的插件', outcomes: [], needsRestart: false };
    }
    SyncEngine.running = true;
    const task: SyncTask = new SyncTask();
    SyncEngine.task = task;
    try {
    SyncEngine.progress = initialProgress('plugins');
    SyncEngine.progress.total = specs.length;
    SyncEngine.progress.note = '正在安装插件…';
    const report: PluginRestoreReport = await runPluginRestore(ctx, specs,
      (done: number, total: number, current: string) => {
        if (!task.isCurrent()) { return; }
        SyncEngine.progress.succeeded = done;
        SyncEngine.progress.total = total;
        SyncEngine.progress.note = current.length > 0
          ? `正在安装 ${done + 1}/${total}：${current}` : '安装完成';
      }, task);
    task.check();
    SyncEngine.finishProgress(report.summary, !report.ok);
    return report;
    } catch (e) {
      if (task.isCurrent()) { SyncEngine.finishProgress('插件恢复失败', true); }
      return { ok: false, summary: task.isCurrent() ? '插件恢复失败' : '同步任务已取消', outcomes: [], needsRestart: false };
    } finally {
      if (SyncEngine.task === task) {
        SyncEngine.running = false;
        SyncEngine.task = undefined;
      }
    }
  }

  /**
   * 由会话根反推 `$DSH_HOME`。
   *
   * 【为什么不另外让宿主注入一个】`sessionsRoot` 已经是 `<home>/sessions`，
   * 反推一次比多一个可忘传的参数更可靠（少一个会不同步的字段）。
   */
  private static homeOf(sessionsRoot: string): string {
    const suffix: string = '/sessions';
    const r: string = String(sessionsRoot);
    if (r.endsWith(suffix)) {
      return r.slice(0, r.length - suffix.length);
    }
    /* 形态不符就退回父目录：宁可多扫一层，也不要拿空串去拼路径 */
    const i: number = r.lastIndexOf('/');
    return i > 0 ? r.slice(0, i) : r;
  }

  /** 当前同步任务的进度快照（UI 读它显示进度条）。 */
  static currentProgress(): TaskProgress {
    return SyncEngine.progress;
  }

  static retryAction: string = '';
  private static journal(action: string): void {
    SyncEngine.retryAction = action;
    SyncEngine.saveAccount();
  }

  static cancelCurrent(): void {
    if (!SyncEngine.running || SyncEngine.task === undefined) { return; }
    SyncEngine.task.cancel();
    SyncEngine.finishProgress('已请求取消；已经提交给系统的操作无法撤回', true);
  }

  /** 是否正在同步。 */
  static isRunning(): boolean {
    return SyncEngine.running;
  }

  /*
   * 2026-10-30 生产清理：诊断路由已随验证页一并移除（docs/313 批次 A）。
   *
   * 2026-10-31 再清理（docs/323）：`onUi()` / `requestLogin()` / `SyncUiListener`
   * 一并删除 —— 它们是 `LoginPanel` 时代的"菜单请求拉起登录面板"通道。
   * 登录改静默授权后，这条链**全仓零调用方**（只有定义与导出），
   * 留着只会让人以为"菜单还能拉登录面板"。
   */
}

/**
 * 从云端清单 JSON 里取插件数组。
 *
 * 【为什么要独立解析】云端存的是 `{"schema":N,"plugins":[{name,spec}]}`；
 * 结构坏了必须返回空数组并让上层判"清单不可用"，**不能猜**。
 */
function parseManifestPlugins(json: string): PluginSpec[] {
  const out: PluginSpec[] = [];
  const text: string = String(json === undefined || json === null ? '' : json).trim();
  if (text.length === 0) {
    return out;
  }
  let root: Record<string, Object> | null = null;
  try {
    root = JSON.parse(text) as Record<string, Object>;
  } catch (e) {
    return out;
  }
  if (root === null) {
    return out;
  }
  const arr: Object | undefined = root['plugins'];
  if (arr === undefined || arr === null) {
    return out;
  }
  const list: Object[] = arr as Object[];
  for (let i: number = 0; i < list.length; i++) {
    const item: Record<string, Object> = list[i] as Record<string, Object>;
    const name: string = item['name'] === undefined ? '' : String(item['name']);
    const spec: string = item['spec'] === undefined ? '' : String(item['spec']);
    if (name.length > 0 && spec.length > 0) {
      out.push({ name: name, spec: spec });
    }
  }
  return out;
}
