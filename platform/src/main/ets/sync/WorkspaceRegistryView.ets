/**
 * 工作区注册表（`$DSH_HOME/storages/workspace.json`）的只读投影。
 *
 * 同时兼容官方 DSH 的两代结构：
 *   · v3（0.4.0 起）：workspace 记录不再带 `path`，目录在
 *     `tables.environments[record.defaultEnvironmentId].resources[0].path`；
 *   · v2（旧数据）：记录直接带 `path`。
 *
 * 所有端侧自研模块（同步规划、云同步映射等）都只通过这里解析目录，
 * 不再各自假设 `record.path` 存在。
 *
 * @module sync/WorkspaceRegistryView
 */

/** 一个工作区记录的最小投影。 */
export interface WorkspaceRegistryEntry {
  id: string;
  title: string;
  path: string;
  sessionIds: string[];
}

/** 注册表投影（含归档/置顶集合）。 */
export interface WorkspaceRegistryView {
  entries: WorkspaceRegistryEntry[];
  archivedSessionIds: string[];
  pinnedSessionIds: string[];
}

function asRecord(value: Object | undefined): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

function readString(value: Object | undefined): string {
  return typeof value === 'string' ? value as string : '';
}

/** 安全读取字符串数组（过滤非字符串项）。 */
export function readStringList(value: Object | undefined): string[] {
  const out: string[] = [];
  if (value === undefined || value === null || !Array.isArray(value)) {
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

/**
 * 解析一条工作区记录的主目录：
 * 1) v3：defaultEnvironmentId → environments[envId].resources[0].path
 * 2) v2：record.path
 * 3) 两者都有时优先 record.path（旧兼容），否则取 environment 首个资源。
 */
export function workspacePathOfRecord(record: Record<string, Object> | undefined,
  environments: Record<string, Object> | undefined): string {
  if (record === undefined) {
    return '';
  }
  const direct: string = readString(record['path']);
  if (direct.length > 0) {
    return direct;
  }
  const envId: string = readString(record['defaultEnvironmentId']);
  if (envId.length === 0 || environments === undefined) {
    return '';
  }
  const env = asRecord(environments[envId]);
  if (env === undefined) {
    return '';
  }
  const resourcesValue: Object | undefined = env['resources'];
  if (resourcesValue === undefined || resourcesValue === null || !Array.isArray(resourcesValue)) {
    return '';
  }
  const resources: Object[] = resourcesValue as Object[];
  for (let i: number = 0; i < resources.length; i++) {
    const main = asRecord(resources[i]);
    if (main === undefined) {
      continue;
    }
    const kind: string = readString(main['kind']);
    const path: string = readString(main['path']);
    if (path.length > 0 && (kind.length === 0 || kind === 'dir')) {
      return path;
    }
  }
  return '';
}

/**
 * 解析 workspace.json 文本为统一投影。
 * 解析失败或结构不合法时返回空投影（调用方按“没有可同步工作区”处理）。
 */
export function parseWorkspaceRegistryView(text: string): WorkspaceRegistryView {
  const empty: WorkspaceRegistryView = {
    entries: [],
    archivedSessionIds: [],
    pinnedSessionIds: []
  };
  let parsed: Record<string, Object> | undefined = undefined;
  try {
    parsed = asRecord(JSON.parse(text) as Object);
  } catch (e) {
    return empty;
  }
  if (parsed === undefined) {
    return empty;
  }
  const globalRec = asRecord(parsed['global']);
  const tables = asRecord(parsed['tables']);
  if (tables === undefined) {
    return empty;
  }
  const workspacesRec = asRecord(tables['workspaces']);
  const environmentsRec = asRecord(tables['environments']);
  const view: WorkspaceRegistryView = {
    entries: [],
    archivedSessionIds: globalRec === undefined ? [] : readStringList(globalRec['archivedSessionIds']),
    pinnedSessionIds: globalRec === undefined ? [] : readStringList(globalRec['pinnedSessionIds'])
  };
  if (workspacesRec === undefined) {
    return view;
  }
  const keys: string[] = Object.keys(workspacesRec);
  for (let i: number = 0; i < keys.length; i++) {
    const id: string = keys[i];
    const rec = asRecord(workspacesRec[id]);
    if (rec === undefined) {
      continue;
    }
    view.entries.push({
      id: id,
      title: readString(rec['title']),
      path: workspacePathOfRecord(rec, environmentsRec),
      sessionIds: readStringList(rec['sessionIds'])
    });
  }
  return view;
}
