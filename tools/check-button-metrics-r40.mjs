#!/usr/bin/env node
/**
 * R40-2 门禁：R34-2 #6 —— 受检设置弹层/设置页 ButtonType.Normal 按钮补齐显式 height/fontSize。
 *
 * 背景：R33-1 的 51 个 Normal 中 35 个无显式 height、39 个无显式 fontSize，Normal 后易回落
 * ArkUI 默认约 40vp/16fp，与随包 WebUI Button.module.css `.button` md 36/14、sm 28/13 不一致。
 * R40-2 在 R34-2 #6 列出的 12 个入口文件内，为 41 个 R33-1 Normal 目标补齐缺失的显式度量
 * （md 36 / Fs.SECONDARY=14；sm 保留既有 28 并补 13；平台 34 保留既有高度只补字号）；
 * 已有显式高度/字号的原样锁定，不改 type/radius/focusBox/颜色/事件/禁用条件，不误改图标豁免。
 *
 * 受检契约：
 *   LIST        12 个受检文件全部存在且可读（漏项/缺失判红）。
 *   HEIGHT      R33-1 目标按钮必须恰好 1 处显式 height（链式 .height(...) 或选项 height:），缺失判红。
 *   FONT        R33-1 目标按钮必须恰好 1 处显式 fontSize，缺失判红。
 *   OVERRIDE    已有显式高度/字号被改写、或同一按钮出现多处/冲突 height/fontSize 判红。
 *   TYPE        目标仍为 ButtonType.Normal（选项或链式），出现其它 ButtonType 判红。
 *   RADIUS      目标顶层链恰好 1 处 borderRadius 且保持 R34-3 半径值（M/S）。
 *   FOCUS       目标仍保留 focusBox(desktopFocusBox()) + focusOnTouch(false)。
 *   EXEMPT      ConnectPane 图标返回钮仍为缺省胶囊设计豁免：不得补 type/height/fontSize/radius。
 *   PREEXISTING PiAiProviderSheet 5 个早于 R33-1 的 Normal 按钮不在 R40-2 范围；
 *               R41-3 已收尾为其中 3 个补齐 fontSize（Fs.COMPACT，保留既有 h28/h32），
 *               锁定 5 个按钮的最终 height/fontSize/radius 与 Normal 类型（防缺失 / 覆盖 / 重复）。
 *   EXTRA       受检文件内不得出现未登记 Button。
 *
 * 只读源码断言 + `--self-test` 注入旧缺 height/fontSize / 旧覆盖已有值 / 旧改类型或半径 /
 * 旧豁免误改 / 清单漏项 / 预存误改，必须判红。已登记 gates.yml（主跑 + 自检）。
 * 用法：node tools/check-button-metrics-r40.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CREDENTIAL = 'entry/src/main/ets/view/CredentialSheet.ets';
const STRUCT = 'entry/src/main/ets/view/SettingStructSheet.ets';
const TEXT_SHEET = 'entry/src/main/ets/view/SettingTextSheet.ets';
const FOLDER = 'entry/src/main/ets/view/FolderPicker.ets';
const PROVIDER = 'entry/src/main/ets/view/PiAiProviderSheet.ets';
const PLUGINS = 'entry/src/main/ets/view/SettingsPlugins.ets';
const MODELS = 'entry/src/main/ets/view/SettingsModels.ets';
const CONNECT = 'entry/src/main/ets/view/ConnectPane.ets';
const PLUGIN_FIELDS = 'entry/src/main/ets/view/SettingsPluginFields.ets';
const ABOUT = 'entry/src/main/ets/view/AboutPanel.ets';
const CLOUD_SYNC = 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets';
const CLOUD_RESTORE = 'entry/src/main/ets/desktop/DesktopCloudSyncRestore.ets';

/** R40-2 任务指定 12 个受检文件（权威清单）。 */
export const TASK_FILES = [
  CREDENTIAL,
  STRUCT,
  TEXT_SHEET,
  FOLDER,
  PROVIDER,
  PLUGINS,
  MODELS,
  CONNECT,
  PLUGIN_FIELDS,
  ABOUT,
  CLOUD_SYNC,
  CLOUD_RESTORE,
];

/** 实际扫描清单（自检会删项模拟清单漏项）。 */
export const CHECKED_FILES = [...TASK_FILES];

const arg0Includes = (call, needle) => (call.args[0] ?? '').includes(needle);
const chainHas = (call, needle) => call.chain.includes(needle);

/**
 * 41 个 R33-1 Normal 目标和合并后的关于页切换按钮。
 * height / fontSize 为 gate 期望的显式值（规范化后字符串）；radius 锁定 R34-3 结果。
 * action: both = 本轮补 height+fontSize；font = 保留既有 height 仅补 fontSize；lock = 既有显式值原样锁定。
 */
export const TARGETS = [
  // ── CredentialSheet（3）：md 36/14 ──
  { id: 'cred-cancel', file: CREDENTIAL, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_common_cancel') && chainHas(c, 'this.onClose()') },
  { id: 'cred-save', file: CREDENTIAL, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'settings_credential_saving') && arg0Includes(c, 'settings_credential_save') },
  { id: 'cred-clear', file: CREDENTIAL, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'settings_credential_clear') },

  // ── SettingStructSheet（4）：md 36/14 ──
  { id: 'struct-restore', file: STRUCT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_struct_restore_current') },
  { id: 'struct-cancel', file: STRUCT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_struct_cancel') },
  { id: 'struct-write', file: STRUCT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_struct_write_host') && chainHas(c, 'this.onSubmit()') },
  { id: 'struct-reset', file: STRUCT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_struct_reset_default') },

  // ── SettingTextSheet（2）：md 36/14 ──
  { id: 'text-cancel', file: TEXT_SHEET, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_common_cancel') && chainHas(c, 'this.onClose()') },
  { id: 'text-write', file: TEXT_SHEET, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_struct_write_host') && chainHas(c, 'this.onSubmit()') },

  // ── FolderPicker（4）：md 36/14 ──
  { id: 'folder-up', file: FOLDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'workspace_folder_up') },
  { id: 'folder-new', file: FOLDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'workspace_folder_new') },
  { id: 'folder-cancel', file: FOLDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_common_cancel') && chainHas(c, 'this.close()') },
  { id: 'folder-choose', file: FOLDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'workspace_folder_choose') },

  // ── PiAiProviderSheet（R33-1 8）：6 补 36/14；2 个已有显式高度/字号原样锁定 ──
  { id: 'provider-catalog-advanced', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCatalogProviderAdvanced'") },
  { id: 'provider-cancel', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_common_cancel') && chainHas(c, "'desktopPiAiProviderCancel'") },
  { id: 'provider-submit', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'settings_provider_save') && chainHas(c, "'desktopPiAiProviderSubmit'") },
  { id: 'provider-delete', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'settings_provider_delete') },
  { id: 'provider-protocol', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'protocolLabel(this.draft.api)') && chainHas(c, "'desktopPiAiProviderProtocol'") },
  { id: 'provider-restore-models', file: PROVIDER, action: 'lock', category: 'existing', height: '32', fontSize: 'Fs.CAPTION', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopPiAiRestoreModels'") },
  { id: 'provider-add-model', file: PROVIDER, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'settings_provider_add_model') },
  { id: 'provider-key-clear', file: PROVIDER, action: 'lock', category: 'sm-locked-font', height: '28', fontSize: 'Fs.CAPTION', radius: 'Radius.S',
    match: (c) => chainHas(c, "'desktopPiAiProviderKeyClear'") },

  // ── SettingsPlugins（3）：md 36/14 ──
  { id: 'plugins-install', file: PLUGINS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopSettingsInstallSubmit'") },
  { id: 'plugins-grant', file: PLUGINS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopSettingsCompatGrant'") },
  { id: 'plugins-revoke', file: PLUGINS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopSettingsCompatRevoke'") },

  // ── SettingsModels（4）：md 36/14 ──
  { id: 'models-reload', file: MODELS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_deepseek_reload') },
  { id: 'models-inline-cancel', file: MODELS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_deepseek_cancel') },
  { id: 'models-retry-policy', file: MODELS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopPiAiRetryPolicy-'") },
  { id: 'models-add-provider', file: MODELS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_settings_models_piai_add') },

  // ── ConnectPane（2）：md 36/14 ──
  { id: 'connect-submit', file: CONNECT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'connect_connect_authorize') },
  { id: 'connect-discovery', file: CONNECT, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'connect_start_discovery') },

  // ── SettingsPluginFields（2）：L297 md 36/14；L353 保留既有 36 只补 14 ──
  { id: 'fields-all', file: PLUGIN_FIELDS, action: 'both', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_plugin_fields_all') },
  { id: 'fields-group', file: PLUGIN_FIELDS, action: 'font', category: 'md', height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopPluginNativeGroup-'") },

  // ── AboutPanel（2）：关闭与页签切换均保留 30/13 ──
  { id: 'about-switch', file: ABOUT, action: 'lock', category: 'existing', height: '30', fontSize: '13', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_about_oss') && arg0Includes(c, 'desktop_about_version') },
  { id: 'about-close', file: ABOUT, action: 'lock', category: 'existing', height: '30', fontSize: '13', radius: 'Radius.M',
    match: (c) => arg0Includes(c, 'desktop_about_close') },

  // ── DesktopCloudSyncSettings（5）：既有显式值原样锁定（平台密度 34 保留） ──
  { id: 'cloud-signout', file: CLOUD_SYNC, action: 'lock', category: 'existing', height: '32', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudSignOut'") },
  { id: 'cloud-signin', file: CLOUD_SYNC, action: 'lock', category: 'platform34', height: '34', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudSignIn'") },
  { id: 'cloud-upload', file: CLOUD_SYNC, action: 'lock', category: 'platform34', height: '34', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudUpload'") },
  { id: 'cloud-pull', file: CLOUD_SYNC, action: 'lock', category: 'platform34', height: '34', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudPull'") },
  { id: 'cloud-restore-entry', file: CLOUD_SYNC, action: 'lock', category: 'existing', height: '32', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudRestore'") },

  // ── DesktopCloudSyncRestore（3）：保留既有 34 高度只补 14 字号 ──
  { id: 'cloud-restore-close', file: CLOUD_RESTORE, action: 'font', category: 'platform34', height: '34', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudRestoreClose'") },
  { id: 'cloud-restore-check', file: CLOUD_RESTORE, action: 'font', category: 'platform34', height: '34', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudRestoreCheck'") },
  { id: 'cloud-restore-install', file: CLOUD_RESTORE, action: 'font', category: 'platform34', height: '34', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    match: (c) => chainHas(c, "'desktopCloudRestoreInstall'") },
];

/** 设计豁免：ConnectPane 图标返回钮保持缺省胶囊，不得补 type/height/fontSize/radius。 */
export const EXEMPTIONS = [
  {
    id: 'connect-back-icon',
    file: CONNECT,
    why: '图标返回钮：Button(){Image} + TEXTUAL（与 DiagnosticsPane / WorkspacePane / MainHeaderShell 同形态）',
    match: (c) => c.args.length === 0 && c.block.includes('Image(')
      && c.chain.includes("accessibilityText($r('app.string.a11y_go_back'))"),
  },
];

/**
 * PiAiProviderSheet 5 个早于 R33-1 的既有 Normal 按钮（不在 R34-2 #6 的 51 个命中内）。
 * R41-3 已按真实实现把其中 3 个残留缺 fontSize 的按钮补齐为 Fs.COMPACT（h28/h32 原样保留），
 * 其余 2 个既有 36/Fs.SECONDARY 原样；此处锁定 5 个按钮的最终度量（fontSize: null 仅表示未补）。
 */
export const PREEXISTING = [
  {
    id: 'preexisting-advanced', file: PROVIDER, height: '28', fontSize: 'Fs.COMPACT', radius: 'Radius.S',
    why: '既有 Normal 折叠钮（h28 / R41-3 补齐 Fs.COMPACT；子 Text 已显式 Fs.COMPACT）',
    match: (c) => chainHas(c, "'desktopPiAiProviderAdvanced'"),
  },
  {
    id: 'preexisting-inline-cancel', file: PROVIDER, height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    why: '既有 Normal 内联编辑取消钮（h36/Fs.SECONDARY）',
    match: (c) => chainHas(c, "'desktopPiAiProviderCancel'") && arg0Includes(c, 'desktop_model_provider_editor_close'),
  },
  {
    id: 'preexisting-inline-submit', file: PROVIDER, height: '36', fontSize: 'Fs.SECONDARY', radius: 'Radius.M',
    why: '既有 Normal 内联编辑提交钮（h36/Fs.SECONDARY）',
    match: (c) => chainHas(c, "'desktopPiAiProviderSubmit'") && arg0Includes(c, 'desktop_model_provider_editor_applying'),
  },
  {
    id: 'preexisting-inline-protocol', file: PROVIDER, height: '32', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    why: '既有 Normal 内联协议选择钮（h32 / R41-3 补齐 Fs.COMPACT；子 ProtocolLabel Text 已显式 Fs.SECONDARY）',
    match: (c) => c.block.includes('this.ProtocolLabel()') && chainHas(c, "'desktopPiAiProviderProtocol'"),
  },
  {
    id: 'preexisting-inline-add-model', file: PROVIDER, height: '32', fontSize: 'Fs.COMPACT', radius: 'Radius.M',
    why: '既有 Normal 内联添加模型钮（h32 / R41-3 补齐 Fs.COMPACT；子 Text 已显式 Fs.CAPTION）',
    match: (c) => c.block.includes('dsh_reference_menu_plus') && chainHas(c, "'desktopPiAiProviderModelAdd'"),
  },
];

/** 去掉 // 与 /* *\/ 注释（保留字符串字面量）。 */
export function stripComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += c;
      i += 1;
      while (i < n) {
        if (text[i] === '\\') { out += text[i] + (text[i + 1] ?? ''); i += 2; continue; }
        out += text[i];
        if (text[i] === q) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const norm = (s) => s.replace(/\s+/g, '');

/** 括号配对扫描组件 `Button(...)`（跳过注释/字符串），记录顶层链区间 chainStart/chainEnd。 */
export function scanButtons(src) {
  const calls = [];
  const n = src.length;
  const skipString = (j) => {
    const q = src[j];
    j += 1;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === q) return j + 1;
      j += 1;
    }
    return j;
  };
  const skipComment = (j) => {
    if (src[j] === '/' && src[j + 1] === '/') {
      j += 2;
      while (j < n && src[j] !== '\n') j += 1;
      return j;
    }
    if (src[j] === '/' && src[j + 1] === '*') {
      j += 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j += 1;
      return j + 2;
    }
    return -1;
  };
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;

  let i = 0;
  while (i < n) {
    if (src[i] === '\'' || src[i] === '"' || src[i] === '`') { i = skipString(i); continue; }
    const sc = skipComment(i);
    if (sc !== -1) { i = sc; continue; }
    if (src.startsWith('Button', i)
      && !/[A-Za-z0-9_$]/.test(src[i - 1] ?? '')
      && !/[A-Za-z0-9_$]/.test(src[i + 6] ?? '')) {
      let j = i + 6;
      while (j < n && /\s/.test(src[j])) j += 1;
      if (src[j] === '(') {
        const open = j;
        let depth = 0;
        let k = j;
        while (k < n) {
          const cc = skipComment(k);
          if (cc !== -1) { k = cc; continue; }
          if (src[k] === '\'' || src[k] === '"' || src[k] === '`') { k = skipString(k); continue; }
          if (src[k] === '(') depth += 1;
          else if (src[k] === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          k += 1;
        }
        const inner = src.slice(open + 1, k);
        const args = [];
        let d = 0;
        let start = 0;
        let p = 0;
        while (p < inner.length) {
          const ch = inner[p];
          if (ch === '\'' || ch === '"' || ch === '`') {
            const q = ch;
            p += 1;
            while (p < inner.length) {
              if (inner[p] === '\\') { p += 2; continue; }
              if (inner[p] === q) { p += 1; break; }
              p += 1;
            }
            continue;
          }
          if (ch === '/' && inner[p + 1] === '/') {
            while (p < inner.length && inner[p] !== '\n') p += 1;
            continue;
          }
          if (ch === '/' && inner[p + 1] === '*') {
            p += 2;
            while (p < inner.length && !(inner[p] === '*' && inner[p + 1] === '/')) p += 1;
            p += 2;
            continue;
          }
          if (ch === '(' || ch === '[' || ch === '{') d += 1;
          else if (ch === ')' || ch === ']' || ch === '}') d -= 1;
          else if (ch === ',' && d === 0) {
            args.push(inner.slice(start, p));
            start = p + 1;
          }
          p += 1;
        }
        args.push(inner.slice(start));
        if (args.length === 1 && args[0].trim() === '') args.length = 0;

        let after = k + 1;
        let q = after;
        while (q < n && /\s/.test(src[q])) q += 1;
        let block = '';
        if (src[q] === '{') {
          let bd = 0;
          let m = q;
          while (m < n) {
            const cc = skipComment(m);
            if (cc !== -1) { m = cc; continue; }
            if (src[m] === '\'' || src[m] === '"' || src[m] === '`') { m = skipString(m); continue; }
            if (src[m] === '{') bd += 1;
            else if (src[m] === '}') {
              bd -= 1;
              if (bd === 0) break;
            }
            m += 1;
          }
          block = src.slice(q + 1, m);
          after = m + 1;
        }

        const chainStart = after;
        let chainEnd = after;
        let cursor = after;
        while (cursor < n) {
          let c2 = cursor;
          let moving = true;
          while (moving && c2 < n) {
            moving = false;
            while (c2 < n && /\s/.test(src[c2])) c2 += 1;
            const ccSkip = skipComment(c2);
            if (ccSkip !== -1) { c2 = ccSkip; moving = true; }
          }
          if (src[c2] !== '.') break;
          c2 += 1;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          moving = true;
          while (moving && c2 < n) {
            moving = false;
            while (c2 < n && /\s/.test(src[c2])) c2 += 1;
            const ccSkip = skipComment(c2);
            if (ccSkip !== -1) { c2 = ccSkip; moving = true; }
          }
          if (src[c2] === '(') {
            let pd = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '(') pd += 1;
              else if (src[m2] === ')') {
                pd -= 1;
                if (pd === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
          } else if (src[c2] === '{') {
            let bd2 = 0;
            let m2 = c2;
            while (m2 < n) {
              const cc2 = skipComment(m2);
              if (cc2 !== -1) { m2 = cc2; continue; }
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '{') bd2 += 1;
              else if (src[m2] === '}') {
                bd2 -= 1;
                if (bd2 === 0) break;
              }
              m2 += 1;
            }
            cursor = m2 + 1;
            chainEnd = cursor;
            break;
          } else {
            break;
          }
          chainEnd = cursor;
        }
        calls.push({
          pos: i,
          line: lineOf(i),
          args,
          block,
          chain: src.slice(chainStart, chainEnd),
          chainStart,
          chainEnd,
        });
        i = k + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
}

/** 解析顶层链 `.name(args)` 序列（跳过字符串与括号嵌套）。 */
export function parseChain(chain) {
  const clean = stripComments(chain);
  const mods = [];
  let i = 0;
  const n = clean.length;
  const skipString = (j) => {
    const q = clean[j];
    j += 1;
    while (j < n) {
      if (clean[j] === '\\') { j += 2; continue; }
      if (clean[j] === q) return j + 1;
      j += 1;
    }
    return j;
  };
  while (i < n) {
    while (i < n && /\s/.test(clean[i])) i += 1;
    if (i >= n) break;
    if (clean[i] !== '.') { i += 1; continue; }
    i += 1;
    const nameStart = i;
    while (i < n && /[A-Za-z0-9_$]/.test(clean[i])) i += 1;
    const name = clean.slice(nameStart, i);
    while (i < n && /\s/.test(clean[i])) i += 1;
    if (clean[i] === '(') {
      const open = i;
      let depth = 0;
      let k = i;
      while (k < n) {
        if (clean[k] === '\'' || clean[k] === '"' || clean[k] === '`') { k = skipString(k); continue; }
        if (clean[k] === '(') depth += 1;
        else if (clean[k] === ')') {
          depth -= 1;
          if (depth === 0) break;
        }
        k += 1;
      }
      mods.push({ name, args: clean.slice(open + 1, k) });
      i = k + 1;
    } else if (clean[i] === '{') {
      let depth = 0;
      let k = i;
      while (k < n) {
        if (clean[k] === '\'' || clean[k] === '"' || clean[k] === '`') { k = skipString(k); continue; }
        if (clean[k] === '{') depth += 1;
        else if (clean[k] === '}') {
          depth -= 1;
          if (depth === 0) break;
        }
        k += 1;
      }
      mods.push({ name, args: clean.slice(i + 1, k) });
      i = k + 1;
    } else {
      mods.push({ name, args: '' });
    }
  }
  return mods;
}

/** 解析 Button 选项对象顶层属性（第二参或唯一对象参）。 */
function parseOptions(call) {
  let options = '';
  if (call.args.length >= 2) options = call.args[1];
  else if (call.args.length === 1 && call.args[0].trim().startsWith('{')) options = call.args[0];
  const props = [];
  if (options.trim() !== '') {
    let s = stripComments(options).trim();
    if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
    let d = 0;
    let start = 0;
    let r = 0;
    while (r < s.length) {
      const ch = s[r];
      if (ch === '\'' || ch === '"' || ch === '`') {
        const qq = ch;
        r += 1;
        while (r < s.length) {
          if (s[r] === '\\') { r += 2; continue; }
          if (s[r] === qq) { r += 1; break; }
          r += 1;
        }
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') d += 1;
      else if (ch === ')' || ch === ']' || ch === '}') d -= 1;
      else if (ch === ',' && d === 0) {
        props.push(s.slice(start, r));
        start = r + 1;
      }
      r += 1;
    }
    props.push(s.slice(start));
  }
  const map = new Map();
  for (const prop of props) {
    const m = prop.trim().match(/^([A-Za-z0-9_$]+)\s*:\s*([\s\S]+)$/);
    if (m) map.set(m[1], m[2].trim());
  }
  return map;
}

function collectMetric(call, mods, name) {
  const vals = [];
  for (const mod of mods) {
    if (mod.name === name) vals.push(norm(mod.args));
  }
  const opts = parseOptions(call);
  if (opts.has(name)) vals.push(norm(opts.get(name)));
  return vals;
}

function checkButton(file, target, call, fails, tag) {
  const mods = parseChain(call.chain);
  const opts = parseOptions(call);
  const where = `${file}:${call.line}（${target.id}）`;

  // type：选项或链式必须显式 ButtonType.Normal，且不得出现其它 ButtonType
  const typeValues = [];
  const optionType = opts.get('type');
  if (optionType !== undefined) typeValues.push(norm(optionType));
  for (const mod of mods) {
    if (mod.name === 'type') typeValues.push(norm(mod.args));
  }
  const rawAll = `${(call.args[1] ?? '')}\n${call.block}\n${call.chain}`;
  const anyButtonType = [...stripComments(rawAll).matchAll(/ButtonType\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  if (typeValues.length !== 1 || typeValues[0] !== 'ButtonType.Normal') {
    fails.push(`[TYPE] ${where} 应显式 ButtonType.Normal 且仅 1 处（当前 ${typeValues.length} 处：${typeValues.join('|') || '无'}）`);
  } else if (anyButtonType.some((t) => t !== 'Normal')) {
    fails.push(`[TYPE] ${where} 出现非 Normal 类型：ButtonType.${anyButtonType.find((t) => t !== 'Normal')}`);
  }

  // radius：顶层链恰好 1 处且值不变；选项不得覆盖
  const radii = collectMetric(call, mods, 'borderRadius');
  if (opts.has('borderRadius')) {
    fails.push(`[RADIUS] ${where} 选项 borderRadius 不得覆盖链式半径`);
  }
  if (radii.length !== 1) {
    fails.push(`[RADIUS] ${where} 顶层 borderRadius 应恰好 1 处（当前 ${radii.length} 处：${radii.join('|') || '无'}）`);
  } else if (radii[0] !== target.radius) {
    fails.push(`[RADIUS] ${where} 半径被改动：期望 ${target.radius}，实际 ${radii[0]}`);
  }

  // height：显式、唯一、值不被覆盖
  const heights = collectMetric(call, mods, 'height');
  if (heights.length === 0) {
    fails.push(`[HEIGHT] ${where} 缺少显式 height（期望 ${target.height}）`);
  } else if (heights.length > 1) {
    fails.push(`[OVERRIDE] ${where} height 多处/冲突（${heights.join('|')}），期望仅 1 处 ${target.height}`);
  } else if (heights[0] !== target.height) {
    fails.push(`[OVERRIDE] ${where} height 被覆盖：期望 ${target.height}，实际 ${heights[0]}`);
  }

  // fontSize：显式、唯一、值不被覆盖
  const fonts = collectMetric(call, mods, 'fontSize');
  if (fonts.length === 0) {
    fails.push(`[FONT] ${where} 缺少显式 fontSize（期望 ${target.fontSize}）`);
  } else if (fonts.length > 1) {
    fails.push(`[OVERRIDE] ${where} fontSize 多处/冲突（${fonts.join('|')}），期望仅 1 处 ${target.fontSize}`);
  } else if (fonts[0] !== target.fontSize) {
    fails.push(`[OVERRIDE] ${where} fontSize 被覆盖：期望 ${target.fontSize}，实际 ${fonts[0]}`);
  }

  // focusBox / focusOnTouch 保持
  const focusBoxes = mods.filter((m) => m.name === 'focusBox' && norm(m.args) === 'desktopFocusBox()').length;
  const focusTouch = mods.filter((m) => m.name === 'focusOnTouch' && norm(m.args) === 'false').length;
  if (focusBoxes !== 1 || focusTouch !== 1) {
    fails.push(`[FOCUS] ${where} 应保留且仅保留 1 处 focusBox(desktopFocusBox()) + focusOnTouch(false)（当前 ${focusBoxes}/${focusTouch}）`);
  }
  return tag;
}

function checkPreexisting(file, entry, call, fails) {
  const mods = parseChain(call.chain);
  const opts = parseOptions(call);
  const where = `${file}:${call.line}（${entry.id}）`;
  const typeValues = [];
  if (opts.has('type')) typeValues.push(norm(opts.get('type')));
  for (const mod of mods) if (mod.name === 'type') typeValues.push(norm(mod.args));
  if (typeValues.length !== 1 || typeValues[0] !== 'ButtonType.Normal') {
    fails.push(`[PREEXISTING] ${where} 既有 Normal 被改动（type=${typeValues.join('|') || '无'}）：${entry.why}`);
  }
  const heights = collectMetric(call, mods, 'height');
  if (heights.length !== 1 || heights[0] !== entry.height) {
    fails.push(`[PREEXISTING] ${where} 既有 Normal 高度被改动（期望 ${entry.height}，实际 ${heights.join('|') || '无'}）：${entry.why}`);
  }
  const fonts = collectMetric(call, mods, 'fontSize');
  if (entry.fontSize === null) {
    if (fonts.length !== 0) {
      fails.push(`[PREEXISTING] ${where} 既有 Normal 残留项被改动（本轮不应补 fontSize：${fonts.join('|')}）：${entry.why}`);
    }
  } else if (fonts.length !== 1 || fonts[0] !== entry.fontSize) {
    fails.push(`[PREEXISTING] ${where} 既有 Normal 字号被改动（期望 ${entry.fontSize}，实际 ${fonts.join('|') || '无'}）：${entry.why}`);
  }
  const radii = collectMetric(call, mods, 'borderRadius');
  if (radii.length !== 1 || radii[0] !== entry.radius) {
    fails.push(`[PREEXISTING] ${where} 既有 Normal 半径被改动（期望 ${entry.radius}，实际 ${radii.join('|') || '无'}）：${entry.why}`);
  }
}

function checkExemption(file, exemption, call, fails) {
  const where = `${file}:${call.line}（${exemption.id}）`;
  const mods = parseChain(call.chain);
  const opts = parseOptions(call);
  const cleanAll = stripComments(`${call.args.join(',')}\n${call.block}\n${call.chain}`);
  if (/ButtonType|\.type\(/.test(cleanAll)) {
    fails.push(`[EXEMPT] ${where} 设计豁免被误改：不得补 type / ButtonType.Normal`);
  }
  if (opts.has('height') || opts.has('fontSize') || opts.has('borderRadius')
    || mods.some((m) => m.name === 'height' || m.name === 'fontSize' || m.name === 'borderRadius')) {
    fails.push(`[EXEMPT] ${where} 设计豁免被误改：图标返回钮不得追加 height/fontSize/borderRadius`);
  }
  if (exemption.match && !exemption.match(call)) {
    fails.push(`[EXEMPT] ${where} 豁免锚点漂移`);
  }
}

/**
 * 核心判定。
 * @param {Record<string,string>} sources 相对路径 -> 源码文本
 * @param {string[]} checkedFiles 实际受检文件清单
 * @returns {string[]} 失败列表（空数组 = 通过）
 */
export function evaluate(sources, checkedFiles = CHECKED_FILES) {
  const fails = [];
  const checked = new Set(checkedFiles);

  for (const file of TASK_FILES) {
    if (!checked.has(file)) fails.push(`[LIST] 受检文件清单漏项：${file} 不在 CHECKED_FILES 中`);
    else if (typeof sources[file] !== 'string') fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
  }

  const targetHits = new Map(TARGETS.map((t) => [t.id, 0]));
  const exemptHits = new Map(EXEMPTIONS.map((e) => [e.id, 0]));
  const preHits = new Map(PREEXISTING.map((p) => [p.id, 0]));

  for (const file of TASK_FILES) {
    if (!checked.has(file) || typeof sources[file] !== 'string') continue;
    const src = sources[file];
    const calls = scanButtons(src);
    if (calls.length === 0) {
      fails.push(`[LIST] ${file} 未扫描到任何 Button(...) 调用（扫描器/文件可疑）`);
      continue;
    }
    for (const call of calls) {
      const target = TARGETS.find((t) => t.file === file && t.match(call));
      const pre = PREEXISTING.find((p) => p.file === file && p.match(call));
      const ex = EXEMPTIONS.find((e) => e.file === file && e.match && e.match(call));
      const hitCount = [target, pre, ex].filter(Boolean).length;
      if (hitCount === 0) {
        const preview = src.slice(call.pos, call.pos + 110).replace(/\s+/g, ' ');
        fails.push(`[EXTRA] ${file}:${call.line} 出现未登记 Button：${preview}`);
        continue;
      }
      if (hitCount > 1) {
        fails.push(`[LIST] ${file}:${call.line} 同时命中多个登记项（target=${target?.id ?? '-'} pre=${pre?.id ?? '-'} exempt=${ex?.id ?? '-'}）`);
        continue;
      }
      if (target) {
        targetHits.set(target.id, targetHits.get(target.id) + 1);
        checkButton(file, target, call, fails);
      } else if (pre) {
        preHits.set(pre.id, preHits.get(pre.id) + 1);
        checkPreexisting(file, pre, call, fails);
      } else if (ex) {
        exemptHits.set(ex.id, exemptHits.get(ex.id) + 1);
        checkExemption(file, ex, call, fails);
      }
    }
  }

  for (const target of TARGETS) {
    const hits = targetHits.get(target.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[MISS] ${target.file} 目标 ${target.id} 应命中且仅命中 1 处，实际 ${hits}`);
    }
  }
  for (const entry of PREEXISTING) {
    const hits = preHits.get(entry.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[PREEXISTING] ${entry.file} 既有 Normal ${entry.id} 应命中且仅命中 1 处，实际 ${hits}`);
    }
  }
  for (const exemption of EXEMPTIONS) {
    const hits = exemptHits.get(exemption.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[EXEMPT] ${exemption.file} 豁免 ${exemption.id}（${exemption.why}）应命中且仅命中 1 处，实际 ${hits}`);
    }
  }
  return fails;
}

export function loadSources() {
  const sources = {};
  for (const file of TASK_FILES) {
    const full = resolve(ROOT, file);
    if (existsSync(full)) sources[file] = readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  }
  return sources;
}

function replaceOnce(text, needle, replacement, label) {
  const first = text.indexOf(needle);
  if (first < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, first + 1) >= 0) throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  return text.slice(0, first) + replacement + text.slice(first + needle.length);
}

function mutateChain(sources, file, matcher, fn, label) {
  const src = sources[file];
  const call = scanButtons(src).find(matcher);
  if (!call) throw new Error(`self-test 目标未命中（${label}）`);
  const nextChain = fn(call.chain);
  if (nextChain === call.chain) throw new Error(`self-test 变异未产生变化（${label}）`);
  const out = { ...sources };
  out[file] = src.slice(0, call.chainStart) + nextChain + src.slice(call.chainEnd);
  return out;
}

function mutateTarget(sources, id, fn) {
  const target = TARGETS.find((t) => t.id === id);
  if (!target) throw new Error(`未知目标 ${id}`);
  return mutateChain(sources, target.file, target.match, fn, id);
}

function mutatePre(sources, id, fn) {
  const entry = PREEXISTING.find((p) => p.id === id);
  if (!entry) throw new Error(`未知既有项 ${id}`);
  return mutateChain(sources, entry.file, entry.match, fn, id);
}

function mutateExempt(sources, id, fn) {
  const entry = EXEMPTIONS.find((e) => e.id === id);
  if (!entry) throw new Error(`未知豁免 ${id}`);
  return mutateChain(sources, entry.file, entry.match, fn, id);
}

export function buildArms() {
  const arms = [
    // 旧缺 height
    { name: '旧缺 height：凭据取消钮去掉 .height(36)', expect: 'HEIGHT',
      mutate: (s) => mutateTarget(s, 'cred-cancel', (c) => c.replace('.height(36)', '')) },
    { name: '旧缺 height：插件字段分组头去掉既有 .height(36)', expect: 'HEIGHT',
      mutate: (s) => mutateTarget(s, 'fields-group', (c) => c.replace('.height(36)', '')) },
    // 旧缺 fontSize
    { name: '旧缺 fontSize：凭据取消钮去掉 .fontSize(Fs.SECONDARY)', expect: 'FONT',
      mutate: (s) => mutateTarget(s, 'cred-cancel', (c) => c.replace('.fontSize(Fs.SECONDARY)', '')) },
    { name: '旧缺 fontSize：插件字段分组头去掉 .fontSize(Fs.SECONDARY)', expect: 'FONT',
      mutate: (s) => mutateTarget(s, 'fields-group', (c) => c.replace('.fontSize(Fs.SECONDARY)', '')) },
    { name: '旧缺 fontSize：云同步恢复关闭钮去掉 .fontSize(Fs.SECONDARY)', expect: 'FONT',
      mutate: (s) => mutateTarget(s, 'cloud-restore-close', (c) => c.replace('.fontSize(Fs.SECONDARY)', '')) },
    // 旧覆盖已有值
    { name: '旧覆盖已有值：About 既有 30 高改成 36', expect: 'OVERRIDE',
      mutate: (s) => mutateTarget(s, 'about-close', (c) => c.replace('.height(30)', '.height(36)')) },
    { name: '旧覆盖已有值：About 既有字号 13 改成 Fs.SECONDARY', expect: 'OVERRIDE',
      mutate: (s) => mutateTarget(s, 'about-close', (c) => c.replace('.fontSize(13)', '.fontSize(Fs.SECONDARY)')) },
    { name: '旧覆盖已有值：云同步登录 34 高改成 36', expect: 'OVERRIDE',
      mutate: (s) => mutateTarget(s, 'cloud-signin', (c) => c.replace('.height(34)', '.height(36)')) },
    { name: '旧覆盖已有值：重复追加 height', expect: 'OVERRIDE',
      mutate: (s) => mutateTarget(s, 'cred-cancel', (c) => `${c}.height(36)`) },
    // 旧改类型
    { name: '旧改类型：凭据取消钮去掉 type: ButtonType.Normal', expect: 'TYPE',
      mutate: (s) => ({ ...s, [CREDENTIAL]: replaceOnce(s[CREDENTIAL],
        "Button($r('app.string.desktop_common_cancel'), { type: ButtonType.Normal })",
        "Button($r('app.string.desktop_common_cancel'))", '凭据取消去 Normal') }) },
    { name: '旧改类型：凭据取消钮 Normal→Capsule', expect: 'TYPE',
      mutate: (s) => ({ ...s, [CREDENTIAL]: replaceOnce(s[CREDENTIAL],
        "Button($r('app.string.desktop_common_cancel'), { type: ButtonType.Normal })",
        "Button($r('app.string.desktop_common_cancel'), { type: ButtonType.Capsule })", '凭据取消改 Capsule') }) },
    { name: '旧改类型：模型添加提供方链式 Normal 去掉', expect: 'TYPE',
      mutate: (s) => mutateTarget(s, 'models-add-provider', (c) => c.replace('.type(ButtonType.Normal)', '')) },
    // 旧改半径
    { name: '旧改半径：目录选择上一级去半径', expect: 'RADIUS',
      mutate: (s) => mutateTarget(s, 'folder-up', (c) => c.replace('.borderRadius(Radius.M)', '')) },
    { name: '旧改半径：目录选择上一级 Radius.M→S', expect: 'RADIUS',
      mutate: (s) => mutateTarget(s, 'folder-up', (c) => c.replace('.borderRadius(Radius.M)', '.borderRadius(Radius.S)')) },
    { name: '旧改半径：重复追加半径覆盖', expect: 'RADIUS',
      mutate: (s) => mutateTarget(s, 'cred-cancel', (c) => `${c}.borderRadius(Radius.S)`) },
    // 旧豁免误改
    { name: '旧豁免误改：ConnectPane 图标返回钮补 height', expect: 'EXEMPT',
      mutate: (s) => mutateExempt(s, 'connect-back-icon', (c) => `${c}.height(36)`) },
    { name: '旧豁免误改：ConnectPane 图标返回钮补 fontSize', expect: 'EXEMPT',
      mutate: (s) => mutateExempt(s, 'connect-back-icon', (c) => `${c}.fontSize(Fs.SECONDARY)`) },
    { name: '旧豁免误改：ConnectPane 图标返回钮补 ButtonType.Normal', expect: 'EXEMPT',
      mutate: (s) => mutateExempt(s, 'connect-back-icon', (c) => `${c}.type(ButtonType.Normal)`) },
    // 既有 Normal 锁定项（R41-3 已补齐 3 个 fontSize）误改
    { name: '预存唤醒项误改：PiAi 高级钮 h28→h36', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-advanced', (c) => c.replace('.height(28)', '.height(36)')) },
    { name: '旧缺 fontSize：PiAi 高级钮去掉 .fontSize(Fs.COMPACT)', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-advanced', (c) => c.replace('.fontSize(Fs.COMPACT)', '')) },
    { name: '旧缺 fontSize：PiAi 内联协议选择钮去掉 .fontSize(Fs.COMPACT)', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-inline-protocol', (c) => c.replace('.fontSize(Fs.COMPACT)', '')) },
    { name: '旧缺 fontSize：PiAi 内联加模型钮去掉 .fontSize(Fs.COMPACT)', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-inline-add-model', (c) => c.replace('.fontSize(Fs.COMPACT)', '')) },
    { name: '旧覆盖已有值：PiAi 内联加模型钮字号 Fs.COMPACT→Fs.SECONDARY', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-inline-add-model', (c) => c.replace('.fontSize(Fs.COMPACT)', '.fontSize(Fs.SECONDARY)')) },
    { name: '预存唤醒项误改：PiAi 内联加模型钮重复追加 fontSize', expect: 'PREEXISTING',
      mutate: (s) => mutatePre(s, 'preexisting-inline-add-model', (c) => `${c}.fontSize(Fs.COMPACT)`) },
    // 清单漏项
    { name: '受检清单漏项：CHECKED_FILES 去掉 CredentialSheet', expect: 'LIST',
      mutate: (s) => s, checkedFiles: CHECKED_FILES.filter((f) => f !== CREDENTIAL) },
    { name: '受检清单漏项：CHECKED_FILES 去掉 ConnectPane', expect: 'LIST',
      mutate: (s) => s, checkedFiles: CHECKED_FILES.filter((f) => f !== CONNECT) },
  ];
  return arms;
}

function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const baseFails = evaluate(sources);
  if (baseFails.length > 0) {
    console.error(`FAIL R40-2 按钮度量门禁（${TASK_FILES.length} 文件，${TARGETS.length} 目标 + ${PREEXISTING.length} 既有 + ${EXEMPTIONS.length} 豁免）`);
    for (const f of baseFails) console.error('  - ' + f);
    process.exit(1);
  }
  const both = TARGETS.filter((t) => t.action === 'both').length;
  const fontOnly = TARGETS.filter((t) => t.action === 'font').length;
  const locked = TARGETS.filter((t) => t.action === 'lock').length;
  if (!selfTest) {
    console.log(`PASS R40-2 Normal 按钮 height/fontSize 门禁（${TASK_FILES.length} 受检文件 / ${TARGETS.length} 个 R33-1 Normal 目标：${both} 补 height+fontSize、${fontOnly} 补 fontSize 保留既有 height、${locked} 既有显式值锁定 / ${PREEXISTING.length} 个既有 Normal 锁定（R41-3 已补齐 3 个 fontSize 并锁定最终度量）/ ${EXEMPTIONS.length} 个图标豁免未改）`);
    return;
  }
  const arms = buildArms();
  let red = 0;
  const problems = [];
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.mutate(sources);
    } catch (err) {
      problems.push(`变异臂构造失败 [${arm.name}]：${err.message}`);
      continue;
    }
    const fails = evaluate(mutated, arm.checkedFiles ?? CHECKED_FILES);
    const hit = fails.some((f) => f.startsWith(`[${arm.expect}]`));
    if (fails.length > 0 && hit) {
      red += 1;
    } else {
      problems.push(`变异臂未按预期判红 [${arm.name}]：期望 [${arm.expect}]，实际 ${fails.length === 0 ? '0 条失败' : fails.join(' | ')}`);
    }
  }
  if (problems.length > 0) {
    console.error(`FAIL R40-2 自检：${red}/${arms.length} 条变异臂判红`);
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
  console.log(`PASS R40-2 自检：${red}/${arms.length} 条变异臂判红（旧缺 height/fontSize / 旧覆盖已有值 / 旧改类型或半径 / 旧豁免误改 / 预存误改 / 清单漏项）`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}