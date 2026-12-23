/**
 * 同步规划器：把**本机真实数据**转成可上传的 unit 计划（docs/313 §1、批次 B）。
 *
 * ── 职责边界 ───────────────────────────────────────────────────────────
 * 它回答"**要传什么**"，不负责"怎么传"（SyncStore）也不负责"界面怎么显示"。
 * 输入是本机的会话树与 profile，输出是一份 `UnitPlan[]`，每项带来源路径与类型。
 *
 * ── 三条纪律（每条都有过代价）──────────────────────────────────────────
 * 1. **排除面显式**：`cache` / `cores` / `node_modules` / 临时文件一律不进计划。
 *    核心树有 143 MB，误传既浪费流量又会破坏对方设备的运行环境（docs/309）。
 * 2. **工作区用稳定 ID**：会话目录名是 `projectKey(cwd)`，含本机绝对路径。
 *    直接当 ID 会跨端错位，所以**用其摘要**生成 `workspaceId`（docs/301 §6.1）。
 * 3. **不读、不传凭据**：`.credentials.yaml` 等一律排除，且该判断独立成函数，
 *    便于门禁单独钉住。
 *
 * ── v2 改造（2026-12-19）───────────────────────────────────────────────
 * · 会话 `unit_id` 用稳定逻辑键 `session/<wsId>/<encodeSegment(sessionId)>`，一个会话只产出一个单元，
 *   只取最新规范代际（代际号仍写进 `version` 列与 metadata，不再拼进 key）；
 * · `updatedAt` 取源文件 mtime（不再由上传时间冒充）；
 * · 技能只同步**用户自建**（排除内置技能名单），并带 `deviceForm` 平台标记；
 * · 新增工作区元数据单元 `workspace/<wsId>/meta`（标题、原路径、会话顺序、归档/置顶），
 *   供另一台设备映射与界面显示；内容走 `inlineContent` 由上传器落临时文件。
 *
 * @module sync/SyncPlanner
 */
import { fileIo as fs } from '@kit.CoreFileKit';
import { buildManifest, SessionEntry, SessionGeneration, SyncManifest } from '../system/SessionSyncScope';
import { makeUnitId, UnitKind, canonicalSessionFileName } from './SyncModel';
import { t, tf } from '../system/Strings';

/** 一个待处理单元的来源描述（**只在内存里用**，不写进云端）。 */
export interface UnitPlan {
  unitId: string;
  kind: UnitKind;
  workspaceId: string;
  sessionId: string;
  version: number;
  /** 本机源文件绝对路径（上传时读它；云端不保存这个字段） */
  sourcePath: string;
  /** 资产/元数据里的规范文件名（不含路径） */
  assetName: string;
  /** 给人看的显示名 */
  displayName: string;
  bytes: number;
  /** schema 2：源文件修改时间（毫秒） */
  updatedAt: number;
  /** schema 2：技能的平台形态标记（非技能为空串） */
  deviceForm: string;
  /** schema 2：工作区原路径提示（非工作区为空串） */
  sourceCwd: string;
  /** schema 2：会话角色（当前为空；保留字段） */
  role: string;
  /** 非文件型单元（工作区/插件清单）的内联内容；上传器落成临时文件后再搬运 */
  inlineContent: string;
}

/** 计划结果。 */
export interface PlanResult {
  plans: UnitPlan[];
  /** 被跳过的条目与原因（**必须可解释**，不能静默丢） */
  skipped: string[];
  /** 工作区列表：workspaceId ↔ 本机 projectKey（供映射 UI 用） */
  workspaces: WorkspaceRef[];
}

/** 工作区引用：稳定 ID 与本机目录的对应关系。 */
export interface WorkspaceRef {
  workspaceId: string;
  /** 本机 sessions 下的目录名（含路径编码，仅本机可见） */
  projectKey: string;
  /** 给人看的名字（取编码里最后一段可读部分） */
  displayName: string;
}

/**
 * 由 projectKey 生成**稳定、跨端可比**的 workspaceId。
 *
 * 【为什么用哈希而不是原名】`projectKey` 是 `--storage-Users-xxx-project--` 这种
 * 含本机绝对路径的编码：同一台机器可用，换一台用户名不同就完全变了。
 * 取摘要后：同一 cwd 在同一设备上稳定，不同设备间也能作为"不同工作区"区分。
 *
 * 【算法】FNV-1a 32 位 + 长度后缀，输出 `ws-<8hex>`。
 * 不用加密哈希：这里的目标是**稳定标识**，不是防碰撞攻击；碰撞概率对本地工作区足够低。
 */
export function workspaceIdOf(projectKey: string): string {
  const s: string = String(projectKey === undefined || projectKey === null ? '' : projectKey);
  let h: number = 0x811c9dc5;
  for (let i: number = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    /* FNV 素数 16777619，用位运算保持 32 位 */
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  const hex: string = h.toString(16).padStart(8, '0');
  return `ws-${hex}`;
}

/**
 * 项目键 → workspaceId。
 * `$DSH_HOME/imported-workspaces/<云端 wsId>` 里的导入工作区必须沿用目录名里的云端 wsId，
 * 否则本机扫描按路径哈希出另一个 wsId，上传对账判成新增，两端往返重复。
 */
export function workspaceIdOfProjectKey(pk: string): string {
  const m: string = String(pk === undefined || pk === null ? '' : pk);
  const tail: RegExpExecArray | null = /-imported-workspaces-(ws-[0-9a-f]{8})--$/.exec(m);
  return tail === null ? workspaceIdOf(m) : tail[1];
}

/** 云端 metadata 只放工作区目录名（不放本机绝对路径）。 */
function sourceBaseName(pathText: string): string {
  const p: string = String(pathText === undefined || pathText === null ? '' : pathText).replace(/\/+$/, '');
  const i: number = p.lastIndexOf('/');
  return (i >= 0 ? p.slice(i + 1) : p).slice(0, 120);
}

/**
 * 从 projectKey 里取一个**给人看**的名字。
 *
 * 编码形如 `--storage-Users-currentUser-data-DSHM-deveco-workspace--`，
 * 取最后一段可读部分（`DSHM-deveco-workspace`）作为显示名。
 * 取不到就退回 `工作区`，**不显示完整路径**（那是本机信息）。
 */
export function displayNameOf(projectKey: string): string {
  const s: string = String(projectKey === undefined || projectKey === null ? '' : projectKey).trim();
  const inner: string = s.replace(/^-+/, '').replace(/-+$/, '');
  if (inner.length === 0) {
    return t(undefined, $r('app.string.platform_sync_default_workspace'), "Workspace");
  }
  const parts: string[] = inner.split('-').filter((p: string) => p.length > 0);
  if (parts.length === 0) {
    return t(undefined, $r('app.string.platform_sync_default_workspace'), "Workspace");
  }
  /* 末段通常就是目录名；取最后 3 段够可读又不长 */
  const tail: string[] = parts.slice(Math.max(0, parts.length - 3));
  return tail.join('-').slice(0, 48);
}

/**
 * 会话目录名编码（与核心 `dsh-session-persistence-jsonl/format` 的 `encodeSegment` 逐字一致）。
 * 安全码元 `[A-Za-z0-9._-]` 原样；`.`/`..` 特判；其余码元写成 `~XXXX`（4 位大写十六进制）。
 */
export function encodeSegmentOf(raw: string): string {
  const s: string = String(raw === undefined || raw === null ? '' : raw);
  if (s.length === 0) {
    return '';
  }
  if (s === '.') {
    return '~002E';
  }
  if (s === '..') {
    return '~002E~002E';
  }
  let out: string = '';
  for (let i: number = 0; i < s.length; i++) {
    const code: number = s.charCodeAt(i);
    const ch: string = String.fromCharCode(code);
    if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      out += ch;
    } else {
      out += '~' + code.toString(16).toUpperCase().padStart(4, '0');
    }
  }
  return out;
}

/**
 * 由 cwd 生成核心会话目录名（与核心 `projectKey(cwd)` 逐字一致）。
 * `/`、`\`、`:` 折叠成一个 `-`；其余规则同 encodeSegment；前缀 `--`、去首部 `-`、截断 251、后缀 `--`。
 */
export function projectKeyOf(cwd: string): string {
  const s: string = String(cwd === undefined || cwd === null ? '' : cwd);
  if (s.length === 0) {
    return '';
  }
  let readable: string = '';
  let separatorRun: boolean = false;
  for (let i: number = 0; i < s.length; i++) {
    const code: number = s.charCodeAt(i);
    const ch: string = String.fromCharCode(code);
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) {
        readable += '-';
      }
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0');
      separatorRun = false;
    }
  }
  const clipped: string = (readable.replace(/^-+/, '') || 'root').slice(0, 251);
  return `--${clipped}--`;
}

/**
 * 判断一个路径/文件名是否属于**绝不同步**的那一类。
 *
 * 【为什么集中在一处】这个判断同时被"扫描会话"和"生成计划"用到；
 * 两处各写一份必然走样（历史教训：`check-session-sync-scope` 就是这么来的）。
 */
export function isExcludedPath(name: string): boolean {
  const n: string = String(name === undefined || name === null ? '' : name);
  if (n.length === 0) {
    return true;
  }
  /* 凭据：任何形态都不许上传 */
  if (n === '.credentials.yaml' || n.endsWith('.credentials.yaml')
    || n === '.credentials' || n.endsWith('p12') || n.endsWith('.pfx')) {
    return true;
  }
  /* 可重建/运行时产物 */
  if (n === 'cache' || n === 'cores' || n === 'node_modules'
    || n === 'session_projcache' || n === 'cost-meter' || n === 'shots') {
    return true;
  }
  /* 临时文件 */
  if (n.endsWith('.tmp') || n.endsWith('.stale') || n.startsWith('.dsh-mkdir-')) {
    return true;
  }
  return false;
}

/** 源文件 mtime（毫秒）；stat 失败退回 0。 */
function mtimeMsOf(path: string): number {
  try {
    const st: fs.Stat = fs.statSync(path);
    return Math.max(0, Math.floor(st.mtime * 1000));
  } catch (e) {
    return 0;
  }
}

/**
 * 扫描会话树，生成会话类单元计划。
 *
 * 同一会话多个代际时**只取最新规范代际**（代际升序的最后一个），旧代际属格式迁移历史，
 * 不再各占一行。`unit_id` 不含代际号：`session/<wsId>/<encodeSegment(sessionId)>`。
 *
 * @param sessionsRoot `$DSH_HOME/sessions`
 */
export function planSessions(sessionsRoot: string): PlanResult {
  const out: PlanResult = { plans: [], skipped: [], workspaces: [] };
  const root: string = String(sessionsRoot === undefined || sessionsRoot === null ? '' : sessionsRoot).trim();
  if (root.length === 0) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_session_root_empty'), "Session root directory is empty"));
    return out;
  }
  if (isExcludedPath(root.split('/').pop() ?? '')) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_session_root_excluded'), "Session root directory is excluded"));
    return out;
  }
  let manifest: SyncManifest;
  try {
    manifest = buildManifest(root);
  } catch (e) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_session_scan_failed'), "Failed to scan the session tree"));
    return out;
  }
  for (let i: number = 0; i < manifest.sessions.length; i++) {
    const entry: SessionEntry = manifest.sessions[i];
    const pk: string = entry.projectKey;
    if (isExcludedPath(pk)) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_excluded_prefix'), [pk], "'Skipped ' + pk + ' (excluded)'"));
      continue;
    }
    if (entry.generations.length === 0) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_no_generation'), [entry.id], "Skipped " + entry.id + " (no canonical generation)"));
      continue;
    }
    const wsId: string = workspaceIdOfProjectKey(pk);
    out.workspaces.push({
      workspaceId: wsId,
      projectKey: pk,
      displayName: displayNameOf(pk)
    });
    /* buildManifest 已按 version 升序：最后一个是当前最新规范代际 */
    const latest: SessionGeneration = entry.generations[entry.generations.length - 1];
    if (isExcludedPath(latest.path)) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_excluded_session'), [entry.id, String(latest.version)], "'Skipped ' + entry.id + '/' + latest.version + ' (excluded)'"));
      continue;
    }
    const safeId: string = encodeSegmentOf(entry.id);
    if (safeId.length === 0) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_id_unencodable'), [entry.id], "Skipped " + entry.id + " (session ID cannot be encoded)"));
      continue;
    }
    out.plans.push({
      unitId: makeUnitId(UnitKind.SESSION, wsId, safeId),
      kind: UnitKind.SESSION,
      workspaceId: wsId,
      sessionId: entry.id,
      version: latest.version,
      sourcePath: latest.path,
      assetName: canonicalSessionFileName(latest.version),
      displayName: `${entry.id.slice(0, 24)} · v${latest.version}`,
      bytes: latest.bytes,
      updatedAt: mtimeMsOf(latest.path),
      deviceForm: '',
      sourceCwd: '',
      role: '',
      inlineContent: ''
    });
  }
  return out;
}

/**
 * 扫描附件目录，生成附件类单元计划。
 *
 * 【为什么附件也要同步】会话里的图片/文件若不在，换设备后会话全是死链。
 */
export function planAttachments(attachmentsRoot: string): PlanResult {
  const out: PlanResult = { plans: [], skipped: [], workspaces: [] };
  const root: string = String(attachmentsRoot === undefined ? '' : attachmentsRoot).trim();
  if (root.length === 0) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_attachment_root_empty'), "Attachment directory is empty"));
    return out;
  }
  try {
    if (!fs.accessSync(root)) {
      out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_attachment_root_missing'), "Attachment directory does not exist"));
      return out;
    }
  } catch (e) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_attachment_root_unreadable'), "Attachment directory is inaccessible"));
    return out;
  }
  /* 附件是全局的（不属于某个工作区），统一挂 global */
  collectFiles(root, root, out, UnitKind.ATTACHMENT, 0, [], '');
  return out;
}

/**
 * 递归收集文件并生成计划（附件/技能共用）。
 *
 * 【为什么限深度】附件目录可能很深；限制层数既防炸栈，也防把意外的深层噪声带进来。
 * 技能单元会在 `builtinNames` 命中时跳过（内置技能按平台随包分发，不进云端）。
 */
function collectFiles(root: string, dir: string, out: PlanResult, kind: UnitKind,
  depth: number, builtinNames: string[], deviceForm: string): void {
  if (depth > 6) {
    out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_too_deep'), [dir.slice(root.length)], "'Directory too deep, skipped: ' + dir.slice(root.length)"));
    return;
  }
  let names: string[] = [];
  try {
    names = fs.listFileSync(dir);
  } catch (e) {
    out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_list_dir_failed'), [dir.slice(root.length)], "'Cannot list directory: ' + dir.slice(root.length)"));
    return;
  }
  for (let i: number = 0; i < names.length; i++) {
    const name: string = names[i];
    if (isExcludedPath(name)) {
      continue;
    }
    const full: string = `${dir}/${name}`;
    let isDir: boolean = false;
    let size: number = 0;
    let mtime: number = 0;
    try {
      const st: fs.Stat = fs.statSync(full);
      isDir = st.isDirectory();
      size = st.size;
      mtime = Math.max(0, Math.floor(st.mtime * 1000));
    } catch (e) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_stat_failed'), [name], "'Cannot stat: ' + name"));
      continue;
    }
    if (isDir) {
      collectFiles(root, full, out, kind, depth + 1, builtinNames, deviceForm);
      continue;
    }
    if (kind === UnitKind.SKILL) {
      let builtin: boolean = false;
      for (let b: number = 0; b < builtinNames.length; b++) {
        if (builtinNames[b] === name) {
          builtin = true;
          break;
        }
      }
      if (builtin) {
        continue;
      }
    }
    /* 相对路径作为 key，保证跨端一致（不含本机前缀） */
    const rel: string = full.slice(root.length + 1);
    out.plans.push({
      unitId: makeUnitId(kind, 'global', rel),
      kind: kind,
      workspaceId: 'global',
      sessionId: '',
      version: 0,
      sourcePath: full,
      assetName: rel,
      displayName: rel.slice(-48),
      bytes: size,
      updatedAt: mtime,
      deviceForm: kind === UnitKind.SKILL ? deviceForm : '',
      sourceCwd: '',
      role: '',
      inlineContent: ''
    });
  }
}

/**
 * 扫描技能目录（`$DSH_HOME/skills`，都是 md 小文件）。
 *
 * 只同步**用户自建**技能：`builtinNames` 是随包内置技能的文件名清单（由宿主启动时写入
 * `$DSH_HOME/dshm-builtin-skills.json`），命中的不进入计划；其余带平台形态标记，
 * 拉取导入时由宿主按本机形态过滤。
 */
export function planSkills(skillsRoot: string, builtinNames: string[] = [], deviceForm: string = ''): PlanResult {
  const out: PlanResult = { plans: [], skipped: [], workspaces: [] };
  const root: string = String(skillsRoot === undefined ? '' : skillsRoot).trim();
  if (root.length === 0) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_skill_root_empty'), "Skill directory is empty"));
    return out;
  }
  try {
    if (!fs.accessSync(root)) {
      out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_skill_root_missing'), "Skill directory does not exist"));
      return out;
    }
  } catch (e) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_skip_skill_root_unreadable'), "Skill directory is inaccessible"));
    return out;
  }
  collectFiles(root, root, out, UnitKind.SKILL, 0, builtinNames, deviceForm);
  return out;
}

/**
 * 读取工作区注册表，生成工作区元数据单元（每工作区一条，`workspace/<wsId>/meta`）。
 *
 * 注册表是核心 `workspace` 域的 single 布局 `$DSH_HOME/storages/workspace.json`
 * （`{version:2, global, tables:{workspaces:{<id>:{path,title,sessionIds,createdAt,updatedAt}}}}`）。
 * 云侧只保存显示所需的最小信息：标题、原路径（用于对端映射提示）、会话顺序、归档/置顶标记。
 */
export function planWorkspaces(sessionsRoot: string, registryPath: string): PlanResult {
  const out: PlanResult = { plans: [], skipped: [], workspaces: [] };
  const root: string = String(sessionsRoot === undefined || sessionsRoot === null ? '' : sessionsRoot).trim();
  const regPath: string = String(registryPath === undefined || registryPath === null ? '' : registryPath).trim();
  if (root.length === 0 || regPath.length === 0) {
    return out;
  }
  let text: string = '';
  try {
    if (!fs.accessSync(regPath)) {
      return out;
    }
    text = fs.readTextSync(regPath);
  } catch (e) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_registry_unreadable'), "Workspace registry is unreadable"));
    return out;
  }
  let parsed: Record<string, Object> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, Object>;
  } catch (e) {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_registry_bad_json'), "Workspace registry is not valid JSON"));
    return out;
  }
  if (parsed === null || typeof parsed !== 'object') {
    out.skipped.push(t(undefined, $r('app.string.platform_sync_plan_registry_bad_shape'), "Workspace registry has an invalid shape"));
    return out;
  }
  const globalObj: Object | undefined = parsed['global'];
  const tablesObj: Object | undefined = parsed['tables'];
  if (globalObj === undefined || globalObj === null || tablesObj === undefined || tablesObj === null) {
    return out;
  }
  const globalRec: Record<string, Object> = globalObj as Record<string, Object>;
  const tablesRec: Record<string, Object> = tablesObj as Record<string, Object>;
  const workspacesObj: Object | undefined = tablesRec['workspaces'];
  if (workspacesObj === undefined || workspacesObj === null) {
    return out;
  }
  const table: Record<string, Object> = workspacesObj as Record<string, Object>;
  const archivedAll: string[] = readStringArray(globalRec['archivedSessionIds']);
  const pinnedAll: string[] = readStringArray(globalRec['pinnedSessionIds']);
  const mtime: number = mtimeMsOf(regPath);
  const keys: string[] = Object.keys(table);
  for (let i: number = 0; i < keys.length; i++) {
    const recObj: Object = table[keys[i]];
    if (recObj === undefined || recObj === null || typeof recObj !== 'object') {
      continue;
    }
    const rec: Record<string, Object> = recObj as Record<string, Object>;
    const pathText: string = rec['path'] === undefined ? '' : String(rec['path']);
    const titleText: string = rec['title'] === undefined ? '' : String(rec['title']);
    if (pathText.length === 0) {
      continue;
    }
    const pk: string = projectKeyOf(pathText);
    if (pk.length === 0 || isExcludedPath(pk)) {
      out.skipped.push(tf(undefined, $r('app.string.platform_sync_plan_skip_workspace_bad_path'), [titleText], "Skipped workspace " + titleText + " (invalid path)"));
      continue;
    }
    const wsId: string = workspaceIdOfProjectKey(pk);
    const sessionIds: string[] = readStringArray(rec['sessionIds']);
    const archived: string[] = [];
    const pinned: string[] = [];
    for (let a: number = 0; a < archivedAll.length; a++) {
      if (sessionIds.indexOf(archivedAll[a]) >= 0) {
        archived.push(archivedAll[a]);
      }
    }
    for (let p: number = 0; p < pinnedAll.length; p++) {
      if (sessionIds.indexOf(pinnedAll[p]) >= 0) {
        pinned.push(pinnedAll[p]);
      }
    }
    const payload: string = '{"schema":1'
      + ',"title":' + JSON.stringify(titleText.slice(0, 120))
      + ',"sourceCwd":' + JSON.stringify(sourceBaseName(pathText))
      + ',"sessionIds":' + JSON.stringify(sessionIds)
      + ',"archived":' + JSON.stringify(archived)
      + ',"pinned":' + JSON.stringify(pinned)
      + '}';
    out.plans.push({
      unitId: makeUnitId(UnitKind.WORKSPACE, wsId, 'meta'),
      kind: UnitKind.WORKSPACE,
      workspaceId: wsId,
      sessionId: '',
      version: 0,
      sourcePath: '',
      assetName: 'workspace.json',
      displayName: titleText.length > 0 ? titleText.slice(0, 48) : displayNameOf(pk),
      bytes: payload.length,
      updatedAt: mtime,
      deviceForm: '',
      sourceCwd: sourceBaseName(pathText),
      role: '',
      inlineContent: payload
    });
  }
  return out;
}

/** 把任意 JSON 值安全读成字符串数组（过滤非字符串项）。 */
function readStringArray(value: Object | undefined): string[] {
  const out: string[] = [];
  if (value === undefined || value === null) {
    return out;
  }
  if (!Array.isArray(value)) {
    return out;
  }
  const arr: Object[] = value as Object[];
  for (let i: number = 0; i < arr.length; i++) {
    if (typeof arr[i] === 'string') {
      out.push(arr[i] as string);
    }
  }
  return out;
}

/** 合并多份计划。 */
export function mergePlans(parts: PlanResult[]): PlanResult {
  const out: PlanResult = { plans: [], skipped: [], workspaces: [] };
  for (let i: number = 0; i < parts.length; i++) {
    const p: PlanResult = parts[i];
    for (let j: number = 0; j < p.plans.length; j++) {
      out.plans.push(p.plans[j]);
    }
    for (let j: number = 0; j < p.skipped.length; j++) {
      out.skipped.push(p.skipped[j]);
    }
    for (let j: number = 0; j < p.workspaces.length; j++) {
      /* 工作区去重：同一 wsId 只保留一条 */
      const w: WorkspaceRef = p.workspaces[j];
      let seen: boolean = false;
      for (let k: number = 0; k < out.workspaces.length; k++) {
        if (out.workspaces[k].workspaceId === w.workspaceId) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        out.workspaces.push(w);
      }
    }
  }
  /* 稳定排序：同样输入产出同样顺序（否则每次同步都"发现变更"） */
  out.plans.sort((a: UnitPlan, b: UnitPlan) => a.unitId < b.unitId ? -1 : (a.unitId > b.unitId ? 1 : 0));
  return out;
}
