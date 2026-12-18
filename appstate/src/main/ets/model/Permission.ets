/**
 * 权限预设（官方 `dsh-permission-presets`）的呈现契约与投影。
 *
 * 数据全部来自 Host：
 *   - 目录：`permissionPresets/catalog` → `{options, defaultOptions, defaultPreset}`；
 *   - 当前会话：会话投影 `permissions.currentValue`（只有这个字段）；
 *   - 默认值：settings 文档里 `permission.defaultPreset`。
 * 端侧只做展示名与确认文案的映射，不自己发明预设或权限状态。
 */

import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';

/** 一个可选权限预设（Host 给出，顺序即展示顺序） */
export interface PermissionOption {
  value: string;
  name: string;
  description: string;
}

/** 权限预设目录 */
export interface PermissionCatalog {
  options: PermissionOption[];
  defaultOptions: PermissionOption[];
  defaultPreset: string;
  loaded: boolean;
}

/** 空目录（连接前/拉取失败时的安全默认） */
export function emptyPermissionCatalog(): PermissionCatalog {
  return {
    options: [],
    defaultOptions: [],
    defaultPreset: '',
    loaded: false
  };
}

function projectOption(value: Object): PermissionOption | undefined {
  if (typeof value === 'string') {
    return { value: value as string, name: '', description: '' };
  }
  const view: Object | undefined = value;
  if (view === undefined || view === null) {
    return undefined;
  }
  const raw: string = getString(view, 'value') ?? '';
  if (raw.length === 0) {
    return undefined;
  }
  return {
    value: raw,
    name: getString(view, 'name') ?? '',
    description: getString(view, 'description') ?? ''
  };
}

function projectOptionList(value: Object | undefined): PermissionOption[] {
  if (value === undefined) {
    return [];
  }
  const array: Object[] | undefined = getArray(value, 'options');
  const list: PermissionOption[] = [];
  if (array === undefined) {
    return list;
  }
  for (let i = 0; i < array.length; i++) {
    const one: PermissionOption | undefined = projectOption(array[i]);
    if (one !== undefined) {
      list.push(one);
    }
  }
  return list;
}

/** 把 `permissionPresets/catalog` 的回复投影为目录 */
export function projectPermissionCatalog(value: Object | undefined): PermissionCatalog {
  if (value === undefined) {
    return emptyPermissionCatalog();
  }
  const optionsArray: Object[] | undefined = getArray(value, 'options');
  const options: PermissionOption[] = [];
  if (optionsArray !== undefined) {
    for (let i = 0; i < optionsArray.length; i++) {
      const one: PermissionOption | undefined = projectOption(optionsArray[i]);
      if (one !== undefined) {
        options.push(one);
      }
    }
  }
  const defaultsArray: Object[] | undefined = getArray(value, 'defaultOptions');
  const defaultOptions: PermissionOption[] = [];
  if (defaultsArray !== undefined) {
    for (let i = 0; i < defaultsArray.length; i++) {
      const one: PermissionOption | undefined = projectOption(defaultsArray[i]);
      if (one !== undefined) {
        defaultOptions.push(one);
      }
    }
  }
  return {
    options: options,
    defaultOptions: defaultOptions,
    defaultPreset: getString(value, 'defaultPreset') ?? '',
    loaded: true
  };
}

/** 官方中文字典（与 dsh-client-ui-permission-presets 保持一致） */
export function permissionLabel(value: string, name: string): string {
  if (value === 'read-only') {
    return '仅可查看';
  }
  if (value === 'workspace-write') {
    return '工作区内修改';
  }
  if (value === 'danger-full-access') {
    return '完全权限';
  }
  if (value === 'auto') {
    return '自动审查';
  }
  if (name.length > 0) {
    return name;
  }
  return value;
}

/** 在目录选项里找当前值的展示名 */
export function permissionLabelOf(value: string, options: PermissionOption[]): string {
  for (let i = 0; i < options.length; i++) {
    if (options[i].value === value) {
      return permissionLabel(value, options[i].name);
    }
  }
  return permissionLabel(value, '');
}

/** 在目录选项里找当前值的说明 */
export function permissionDescriptionOf(value: string, options: PermissionOption[]): string {
  for (let i = 0; i < options.length; i++) {
    if (options[i].value === value) {
      return options[i].description;
    }
  }
  return '';
}

/** 需要风险确认的预设（完全权限、自动审查） */
export function permissionNeedsConfirm(value: string): boolean {
  return value === 'danger-full-access' || value === 'auto';
}

/** 风险确认弹窗文案 */
export interface PermissionConfirmCopy {
  title: string;
  description: string;
  ack: string;
  cancel: string;
  enable: string;
}

export function permissionConfirmCopy(value: string): PermissionConfirmCopy {
  if (value === 'auto') {
    return {
      title: '确认启用自动审查（实验）？',
      description: '自动审查不使用沙箱。该模式仍为实验功能，可能会自动执行敏感操作，并且会消耗额外 token。',
      ack: '我已了解风险，并愿意继续',
      cancel: '取消',
      enable: '启用自动审查'
    };
  }
  return {
    title: '确认启用完全权限？',
    description: '启用完全权限后，新会话将减少确认步骤，并且可以直接执行更多操作，包括敏感操作、文件修改或外部命令。仅建议在你信任后续任务时使用。',
    ack: '我已了解风险，并愿意继续',
    cancel: '取消',
    enable: '启用完全权限'
  };
}

/** settings 文档里 `permission` namespace 的默认权限状态 */
export interface PermissionSettingsState {
  present: boolean;
  revision: number;
  writable: boolean;
  defaultPreset: string;
}

/** 从 settings/describe 的原始文档提取 `permission.defaultPreset` */
export function projectPermissionSettings(value: Object | undefined): PermissionSettingsState {
  const empty: PermissionSettingsState = {
    present: false,
    revision: 0,
    writable: false,
    defaultPreset: ''
  };
  if (value === undefined) {
    return empty;
  }
  const writable: boolean = getBoolean(value, 'writable') === true;
  const array: Object[] | undefined = getArray(value, 'namespaces');
  if (array === undefined) {
    return {
      present: false,
      revision: 0,
      writable: writable,
      defaultPreset: ''
    };
  }
  for (let i = 0; i < array.length; i++) {
    const one: Object = array[i];
    const ns: string = getString(one, 'ns') ?? '';
    if (ns !== 'permission') {
      continue;
    }
    const valueRecord: Object | undefined = getRecord(one, 'value');
    const preset: string = valueRecord === undefined ? '' : (getString(valueRecord, 'defaultPreset') ?? '');
    const revision: number = getNumber(one, 'revision') ?? 0;
    return {
      present: true,
      revision: revision,
      writable: writable,
      defaultPreset: preset
    };
  }
  return {
    present: false,
    revision: 0,
    writable: writable,
    defaultPreset: ''
  };
}
