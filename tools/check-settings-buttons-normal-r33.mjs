#!/usr/bin/env node
/**
 * R33-1 门禁：设置页 / 设置弹层 / 云同步 / 模型 / 插件字段 遗留默认胶囊按钮 → ButtonType.Normal。
 *
 * 背景：R32-4 审计 #4（P2）——ArkUI `Button(label, options)` 未显式写 `type` 时缺省
 * `ButtonType.Capsule`（真机药丸），`.borderRadius(Radius.M)` 不会把胶囊改成 r12 圆角矩形。
 * 本轮对 15 个受检文件里「普通矩形按钮」补齐 `type: ButtonType.Normal`（不动 buttonStyle / 高度 /
 * 配色 / 圆角 / focusBox / enabled 状态 / 业务回调）；真正的图标钮（Button(){Image}）与 WebUI
 * `Pill`（星期药丸）保持原胶囊语义，列在 EXEMPTIONS 里并做锚点防漂移断言。
 *
 * 受检契约：
 *   LIST      15 个任务指定文件全部在受检清单内且存在（漏项判红）。
 *   CAPSULE   每个非豁免 `Button(...)` 调用的选项对象（第二参或唯一对象参）必须显式
 *             `type: ButtonType.Normal`，且不出现其它 ButtonType（如 Circle / Capsule）。
 *   EXEMPT    豁免项（图标钮 / 星期 Pill）逐条命中且恰好命中 1 处，锚点漂移判红。
 *   STATE     各文件原有 buttonStyle / 高度 / 圆角 / 状态守卫 / onClick / key 链保留（防“顺手改业务”），
 *             且不得新增 `.enabled(false)`；R32-5 SettingsPane 兼容模式两钮保持 Normal。
 *   NO_EXTRA  受检文件内除豁免项外不允许漏网未声明 type 的 Button。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧缺省胶囊 / 受检清单漏项 / 旧状态改动 / 豁免锚点漂移必须判红。
 * 不登记 gates.yml。
 * 用法：node tools/check-settings-buttons-normal-r33.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SETTINGS_PANE = 'entry/src/main/ets/view/SettingsPane.ets';
const CLOUD_SYNC = 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets';
const CLOUD_RESTORE = 'entry/src/main/ets/desktop/DesktopCloudSyncRestore.ets';
const MODELS = 'entry/src/main/ets/view/SettingsModels.ets';
const PLUGINS = 'entry/src/main/ets/view/SettingsPlugins.ets';
const PLUGIN_FIELDS = 'entry/src/main/ets/view/SettingsPluginFields.ets';
const TEXT_SHEET = 'entry/src/main/ets/view/SettingTextSheet.ets';
const STRUCT_SHEET = 'entry/src/main/ets/view/SettingStructSheet.ets';
const CRED_SHEET = 'entry/src/main/ets/view/CredentialSheet.ets';
const PROVIDER_SHEET = 'entry/src/main/ets/view/PiAiProviderSheet.ets';
const FOLDER_PICKER = 'entry/src/main/ets/view/FolderPicker.ets';
const ABOUT = 'entry/src/main/ets/view/AboutPanel.ets';
const CONNECT = 'entry/src/main/ets/view/ConnectPane.ets';
const CORE = 'entry/src/main/ets/view/CorePane.ets';
const SCHEDULE = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';

/** R33-1 任务指定的 15 个受检文件（权威清单）。 */
export const TASK_FILES = [
  SETTINGS_PANE,
  CLOUD_SYNC,
  CLOUD_RESTORE,
  MODELS,
  PLUGINS,
  PLUGIN_FIELDS,
  TEXT_SHEET,
  STRUCT_SHEET,
  CRED_SHEET,
  PROVIDER_SHEET,
  FOLDER_PICKER,
  ABOUT,
  CONNECT,
  CORE,
  SCHEDULE,
];

/** 实际扫描清单：必须与 TASK_FILES 一致（自检会删项模拟“受检文件清单漏项”）。 */
export const CHECKED_FILES = [...TASK_FILES];

/**
 * 设计上就是胶囊/图标钮的豁免项：不能为了“凑数”把图标按钮改成矩形。
 * 每条豁免必须在该文件内恰好命中 1 个未声明 type 的 Button。
 */
export const EXEMPTIONS = [
  {
    id: 'connect-back-icon',
    file: CONNECT,
    anchor: "accessibilityText($r('app.string.a11y_go_back'))",
    why: '图标返回钮：Button(){Image} + TEXTUAL（与 DiagnosticsPane / WorkspacePane / MainHeaderShell 同形态）',
    match: (call) => call.args.length === 0 && call.block.includes('Image(')
      && call.tail.includes("accessibilityText($r('app.string.a11y_go_back'))"),
  },
  {
    id: 'schedule-weekday-pill',
    file: SCHEDULE,
    anchor: ".key('desktopScheduleWeekday-'",
    why: 'WebUI WeekdayPill（@deepseek-ai/dsh-client-ui-primitives Pill 组件），设计就是药丸',
    match: (call) => call.args[0].trim().startsWith('WEEKDAYS[day - 1]')
      && call.tail.includes(".key('desktopScheduleWeekday-'"),
  },
  {
    id: 'schedule-row-menu-icon',
    file: SCHEDULE,
    anchor: ".key('desktopScheduleTaskMenu-'",
    why: '任务行尾省略号图标钮（32×32 纯图标 Button(){Image}）',
    match: (call) => call.block.includes('Image(') && call.tail.includes(".key('desktopScheduleTaskMenu-'"),
  },
  {
    id: 'schedule-catalog-more-icon',
    file: SCHEDULE,
    anchor: ".key('desktopScheduleCatalogMore')",
    why: '任务列表搜索行“更多”图标钮（35×35 纯图标 Button(){Image}）',
    match: (call) => call.block.includes('Image(') && call.tail.includes(".key('desktopScheduleCatalogMore')"),
  },
];

/**
 * 状态/度量保留锁：本轮只应新增 `type: ButtonType.Normal`，原有 buttonStyle / 高度 / 圆角 /
 * focusBox / enabled 条件 / onClick / key 链必须原样保留（防“顺手改业务/尺寸/状态”）。
 */
export const STATE_LOCKS = [
  // R32-5 已修：兼容模式两钮保持 Normal
  { file: SETTINGS_PANE, label: 'SettingsPane 兼容模式打开钮保持 Normal', snippet: "Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })" },
  { file: SETTINGS_PANE, label: 'SettingsPane 兼容模式设为默认钮保持 Normal', snippet: "Button($r('app.string.settings_compatibility_default'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })" },

  // 云同步设置
  { file: CLOUD_SYNC, label: '登出钮高度 32 + focusBox 链', snippet: ".key('desktopCloudSignOut').fontSize(Fs.COMPACT).height(32).focusOnTouch(false).focusBox(desktopFocusBox())" },
  { file: CLOUD_SYNC, label: '登录华为账号 34 高（不改 36）', snippet: ".key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID).fontSize(Fs.COMPACT).height(34).enabled(!this.loginBusy)" },
  { file: CLOUD_SYNC, label: '登录华为账号 状态逻辑与 hover/opacity', snippet: ".borderRadius(Radius.M).opacity(this.loginBusy ? 0.4 : 1)" },
  { file: CLOUD_SYNC, label: '登录文案 still loginBusy 三元', snippet: "Button(this.loginBusy ? $r('app.string.desktop_cloud_signing_in') : $r('app.string.desktop_cloud_login')," },
  { file: CLOUD_SYNC, label: '上传钮 enabled 条件', snippet: ".key('desktopCloudUpload').fontSize(Fs.COMPACT).height(34).enabled(!this.busy && !this.running && this.view?.enabled === true)" },
  { file: CLOUD_SYNC, label: '拉取钮 enabled 条件', snippet: ".key('desktopCloudPull').fontSize(Fs.COMPACT).height(34).enabled(!this.busy && !this.running)" },
  { file: CLOUD_SYNC, label: '恢复入口高度 32 + focusBox 链', snippet: ".key('desktopCloudRestore').height(32).fontSize(Fs.COMPACT).focusOnTouch(false).focusBox(desktopFocusBox())" },

  // 云同步恢复弹层
  { file: CLOUD_RESTORE, label: '关闭钮高度 34 + onClose', snippet: ".key('desktopCloudRestoreClose').height(34).onClick(this.onClose)" },
  { file: CLOUD_RESTORE, label: '重新检查 enabled/onClick', snippet: ".key('desktopCloudRestoreCheck').height(34).enabled(!this.busy).onClick((): void => { this.check(); })" },
  { file: CLOUD_RESTORE, label: '安装此备份高度 34 + enabled', snippet: ".key('desktopCloudRestoreInstall').height(34)" },
  { file: CLOUD_RESTORE, label: '安装此备份 enabled 条件', snippet: ".enabled(!this.busy && this.picked.length > 0)" },

  // 模型页
  { file: MODELS, label: '提供方读取重试 onClick', snippet: ".onClick((): void => { this.scheduleProviderRead(); })" },
  { file: MODELS, label: '提供方读取重试钮链式 Normal 保留', snippet: "Button($r('app.string.desktop_deepseek_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .type(ButtonType.Normal)" },
  { file: MODELS, label: '内联编辑取消 onClick', snippet: ".onClick((): void => { this.closeInlineEdit(); })" },
  { file: MODELS, label: '内联编辑取消钮链式 Normal 保留', snippet: "Button($r('app.string.desktop_deepseek_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .type(ButtonType.Normal)" },
  { file: MODELS, label: '重试策略展开 onClick/selected', snippet: ".onClick((): void => { this.expandedPiAiRetry = this.expandedPiAiRetry === p.route ? '' : p.route; })" },
  { file: MODELS, label: '+ 添加提供方 全宽透明底品牌蓝字 + 显式 Normal', snippet: "Button($r('app.string.desktop_settings_models_piai_add')).type(ButtonType.Normal).width('100%').backgroundColor($r('app.color.desktop_settings_panel'))" },
  { file: MODELS, label: '+ 添加提供方 onClick', snippet: ".onClick((): void => { this.onAddProvider(); })" },

  // 插件设置
  { file: PLUGINS, label: '安装钮 enabled 条件', snippet: ".enabled(this.installPhase !== 'busy')" },
  { file: PLUGINS, label: '安装钮 onClick', snippet: ".onClick(() => this.startInstall())" },
  { file: PLUGINS, label: '授权钮 enabled 条件（含风险确认）', snippet: ".enabled(this.compatPhase !== 'busy' && this.compatAcceptRisk)" },
  { file: PLUGINS, label: '授权钮 onClick', snippet: ".onClick(() => this.startCompat(true))" },
  { file: PLUGINS, label: '撤销钮 enabled 条件', snippet: ".enabled(this.compatPhase !== 'busy')" },
  { file: PLUGINS, label: '撤销钮 onClick', snippet: ".onClick(() => this.startCompat(false))" },

  // 插件原生字段
  { file: PLUGIN_FIELDS, label: '分组头全宽/36 高/左对齐保留', snippet: ".width('100%').height(36).align(Alignment.Start)" },
  { file: PLUGIN_FIELDS, label: '分组头 onClick 选中分组', snippet: "this.selectedGroup = group.title;" },

  // 文本弹层
  { file: TEXT_SHEET, label: '写入 Host enabled 条件', snippet: ".enabled(this.draft.length > 0 && !this.busy)" },
  { file: TEXT_SHEET, label: '写入 Host onClick', snippet: "this.onSubmit();" },

  // 整值弹层
  { file: STRUCT_SHEET, label: '恢复当前 onClick', snippet: "this.onRestore();" },
  { file: STRUCT_SHEET, label: '写入 Host enabled 条件', snippet: ".enabled(this.draft.length > 0 && !this.busy)" },
  { file: STRUCT_SHEET, label: '恢复默认 onClick', snippet: "this.onUnset();" },

  // 凭据弹层
  { file: CRED_SHEET, label: '保存钮 enabled 条件', snippet: ".enabled(this.draft.length > 0 && !this.busy)" },
  { file: CRED_SHEET, label: '清除钮 onClick', snippet: "this.onClear();" },

  // 提供方弹层
  { file: PROVIDER_SHEET, label: '取消钮 enabled 条件', snippet: ".key('desktopPiAiProviderCancel').layoutWeight(1).enabled(!this.inline || (!this.busy && !this.discovering))" },
  { file: PROVIDER_SHEET, label: '保存/添加钮 enabled 条件', snippet: ".key('desktopPiAiProviderSubmit').layoutWeight(1).enabled(this.canSubmit())" },
  { file: PROVIDER_SHEET, label: '删除钮 enabled 条件', snippet: ".enabled(!this.busy && !this.discovering)" },
  { file: PROVIDER_SHEET, label: '高级折叠 onClick', snippet: ".onClick((): void => { this.advanced = !this.advanced; })" },
  { file: PROVIDER_SHEET, label: '添加模型钮 enabled 条件', snippet: ".key('desktopPiAiProviderModelAdd').width('100%').enabled(this.canChangeModelFields() && !this.discovering)" },
  { file: PROVIDER_SHEET, label: '恢复默认模型 enabled 条件', snippet: ".enabled(this.catalogWritable && this.canChangeModelFields() && !this.discovering)" },
  { file: PROVIDER_SHEET, label: '清除已存密钥高度 28 + enabled', snippet: ".key('desktopPiAiProviderKeyClear').height(28).fontSize(Fs.CAPTION).enabled(this.canTypeExistingKey())" },

  // 目录选择
  { file: FOLDER_PICKER, label: '上一级 onClick', snippet: "this.goUp();" },
  { file: FOLDER_PICKER, label: '新建 onClick', snippet: "this.create();" },
  { file: FOLDER_PICKER, label: '选择 onClick', snippet: "this.onChoose(chosen);" },

  // 关于 / 连接 / 核心
  { file: ABOUT, label: '关于关闭钮 30 高 + 主题底', snippet: ".backgroundColor(HarmonyAppColor.groupSurface(this.themeDark))" },
  { file: CONNECT, label: '授权连接 enabled 条件', snippet: ".enabled(!this.busy && this.address.trim().length > 0)" },
  { file: CONNECT, label: '发现钮 enabled 条件', snippet: ".enabled(this.discoveryAvailable && !this.busy)" },
  { file: CORE, label: '恢复默认插件 onClick', snippet: "this.onResetPluginRows();" },

  // 定时任务
  { file: SCHEDULE, label: '星期/预设选择 enabled 条件', snippet: ".key('desktopScheduleRulePicker')" },
  { file: SCHEDULE, label: '保存钮高度 32 + 字号 + enabled', snippet: ".key('desktopScheduleSave').height(32).fontSize(Fs.COMPACT)" },
  { file: SCHEDULE, label: '保存钮 enabled 条件（dirty/conflict）', snippet: ".enabled(!this.busy && !this.conflict && this.hasDraftChanges())" },
  { file: SCHEDULE, label: '冲突重基 enabled 条件', snippet: ".key('desktopScheduleRebase').enabled(!this.busy)" },
  { file: SCHEDULE, label: '编辑取消钮链式 Normal 保留', snippet: "Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32).type(ButtonType.Normal).fontSize(Fs.COMPACT)" },
  { file: SCHEDULE, label: '取消钮 onClick', snippet: ".onClick((): void => { this.closeDetail(); })" },
  { file: SCHEDULE, label: '打开会话 onClick', snippet: "this.onOpenSession(getString(record, 'targetSessionId') ?? '');" },
  { file: SCHEDULE, label: '任务行卡 onClick', snippet: ".onClick((): void => { this.chooseEditor(row); })" },
  { file: SCHEDULE, label: '筛选标签状态写入', snippet: ".filter = item;" },
  { file: SCHEDULE, label: '筛选行下间距 14 保留', snippet: "}.width('100%').justifyContent(FlexAlign.Start).margin({ bottom: 14 })" },
  { file: SCHEDULE, label: '目录重试 onClick', snippet: ".onClick((): void => { this.refresh(); })" },
  { file: SCHEDULE, label: '搜索重试 onClick', snippet: ".onClick((): void => { this.refilter(); }).hoverEffect(HoverEffect.Auto)" },
  { file: SCHEDULE, label: '限流重试 onClick', snippet: ".onClick((): void => { this.loadDeliveryLimits(); })" },
];

/** 去掉 // 与 /* *\/ 注释（保留字符串字面量），用于 `.enabled(false)` 禁令扫描。 */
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

/** 括号配对扫描所有组件 `Button(...)` 调用（跳过注释/字符串与 xxxButton( 前缀）。 */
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
        // 顶层参数切分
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

        // 尾随子组件块 `Button(...) { ... }`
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
        const tail = src.slice(after, after + 500);

        // 链式修饰符段（`.xxx(...)` 连续链），用于识别既有写法 `.type(ButtonType.Normal)` 属性。
        let chainEnd = after;
        let cursor = after;
        while (cursor < n) {
          let c2 = cursor;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] !== '.') break;
          c2 += 1;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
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
        const chain = src.slice(after, chainEnd);

        // 选项对象：第二参，或唯一对象参 `Button({...})`
        let options = null;
        if (args.length >= 2) options = args[1];
        else if (args.length === 1 && args[0].trim().startsWith('{')) options = args[0];
        const typeValues = [];
        if (options !== null) {
          let s = options.trim();
          if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
          const props = [];
          let dd = 0;
          let ps = 0;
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
            if (ch === '(' || ch === '[' || ch === '{') dd += 1;
            else if (ch === ')' || ch === ']' || ch === '}') dd -= 1;
            else if (ch === ',' && dd === 0) {
              props.push(s.slice(ps, r));
              ps = r + 1;
            }
            r += 1;
          }
          props.push(s.slice(ps));
          for (const prop of props) {
            const m3 = prop.trim().match(/^(?:type|'type'|"type")\s*:\s*([\s\S]+)$/);
            if (m3) typeValues.push(m3[1].trim());
          }
        }
        const attrRe = /\.type\(\s*(ButtonType\.[A-Za-z0-9_]+)\s*\)/g;
        let am = attrRe.exec(chain);
        while (am !== null) {
          typeValues.push(am[1]);
          am = attrRe.exec(chain);
        }
        calls.push({
          pos: i,
          line: lineOf(i),
          endLine: lineOf(k),
          args,
          block,
          tail,
          chain,
          hasType: typeValues.length > 0,
          typeValue: typeValues[0] ?? '',
          typeValues,
        });
        i = k + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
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

  // 1) 受检清单完整性：任务 15 文件必须全部在扫描清单内且源码可读。
  for (const file of TASK_FILES) {
    if (!checked.has(file)) fails.push(`[LIST] 受检文件清单漏项：${file} 不在 CHECKED_FILES 中`);
    else if (typeof sources[file] !== 'string') fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
  }

  // 2) 逐文件按钮类型扫描。
  const exemptionHits = new Map(EXEMPTIONS.map((e) => [e.id, 0]));
  for (const file of TASK_FILES) {
    if (!checked.has(file) || typeof sources[file] !== 'string') continue;
    const calls = scanButtons(sources[file]);
    if (calls.length === 0) {
      fails.push(`[CAPSULE] ${file} 未扫描到任何 Button(...) 调用（扫描器/文件可疑）`);
      continue;
    }
    for (const call of calls) {
      const exempt = EXEMPTIONS.find((e) => e.file === file && e.match(call));
      if (call.hasType) {
        const bad = call.typeValues.find((v) => v !== 'ButtonType.Normal');
        if (bad === undefined) {
          if (exempt) exemptionHits.set(exempt.id, exemptionHits.get(exempt.id) + 1);
        } else {
          fails.push(`[CAPSULE] ${file}:${call.line} 显式 type=${bad}，应为 ButtonType.Normal`);
        }
        continue;
      }
      if (exempt) {
        exemptionHits.set(exempt.id, exemptionHits.get(exempt.id) + 1);
        continue;
      }
      const preview = sources[file].slice(call.pos, call.pos + 110).replace(/\s+/g, ' ');
      fails.push(`[CAPSULE] ${file}:${call.line} 缺省 Capsule（未显式 type: ButtonType.Normal）：${preview}`);
    }
  }

  // 3) 豁免锚点防漂移：每条豁免必须恰好命中 1 处未声明 type 的 Button。
  for (const ex of EXEMPTIONS) {
    const hits = exemptionHits.get(ex.id) ?? 0;
    if (hits !== 1) {
      fails.push(`[EXEMPT] ${ex.file} 豁免 ${ex.id}（${ex.why}）应命中且仅命中 1 处未声明 type 的 Button，实际命中 ${hits}`);
    }
  }

  // 4) 状态/度量保留锁：防止顺手改 buttonStyle / 高度 / enabled / onClick / key。
  for (const lock of STATE_LOCKS) {
    const src = sources[lock.file];
    if (typeof src !== 'string') continue;
    if (!src.includes(lock.snippet)) {
      fails.push(`[STATE] ${lock.file} 旧状态/度量改动或丢失：${lock.label}（应保留：${lock.snippet.slice(0, 80)}）`);
    }
  }
  // 5) 不得在受检文件代码里新增 `.enabled(false)`（任务约束）。
  for (const file of TASK_FILES) {
    const src = sources[file];
    if (typeof src !== 'string') continue;
    const code = stripComments(src);
    if (code.includes('.enabled(false)')) {
      fails.push(`[STATE] ${file} 引入了 .enabled(false)（R33-1 约束：不改状态逻辑、不引入禁死按钮）`);
    }
  }

  return fails;
}

function load() {
  const sources = {};
  for (const rel of new Set([...CHECKED_FILES, ...TASK_FILES])) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    sources[rel] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return sources;
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 90)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function withFile(sources, file, mutate) {
  return { ...sources, [file]: mutate(sources[file]) };
}

/** 自检：逐条注入旧缺省胶囊 / 受检清单漏项 / 旧状态改动 / 豁免漂移，必须判红。 */
export function selfTest(base) {
  const arms = [
    // ── 旧缺省胶囊（去掉 type: ButtonType.Normal 回到默认 Capsule）──
    {
      name: '旧缺省胶囊：云同步「登录华为账号」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_SYNC, (s) => replaceOnce(s,
          "$r('app.string.desktop_cloud_login'),\n        { type: ButtonType.Normal })",
          "$r('app.string.desktop_cloud_login'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：云同步「上传」去掉 Normal（回到无 options）',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_SYNC, (s) => replaceOnce(s,
          "Button(this.running ? $r('app.string.desktop_cloud_working') : $r('app.string.desktop_cloud_upload'),\n        { type: ButtonType.Normal })",
          "Button(this.running ? $r('app.string.desktop_cloud_working') : $r('app.string.desktop_cloud_upload'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：云同步恢复「安装此备份」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_RESTORE, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_cloud_restore_install'), { type: ButtonType.Normal }).key('desktopCloudRestoreInstall').height(34)",
          "Button($r('app.string.desktop_cloud_restore_install')).key('desktopCloudRestoreInstall').height(34)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：模型「+ 添加提供方」去掉链式 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, MODELS, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_settings_models_piai_add')).type(ButtonType.Normal).width('100%')",
          "Button($r('app.string.desktop_settings_models_piai_add')).width('100%')")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：模型重载钮去掉链式 Normal',
      expect: /\[(CAPSULE|STATE)\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, MODELS, (s) => replaceOnce(s,
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .type(ButtonType.Normal)\n          .onClick((): void => { this.scheduleProviderRead(); })",
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.scheduleProviderRead(); })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：模型内联取消钮去掉链式 Normal',
      expect: /\[(CAPSULE|STATE)\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, MODELS, (s) => replaceOnce(s,
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .type(ButtonType.Normal)\n            .onClick((): void => { this.closeInlineEdit(); })",
          ".focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onClick((): void => { this.closeInlineEdit(); })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：模型重试策略展开 Button({TEXTUAL}) 去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, MODELS, (s) => replaceOnce(s,
          "          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            Row({ space: 6 }) {\n              Text($r('app.string.desktop_model_retry_title'))",
          "          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            Row({ space: 6 }) {\n              Text($r('app.string.desktop_model_retry_title'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：插件「授权」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, PLUGINS, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_settings_compat_grant'), { type: ButtonType.Normal })",
          "Button($r('app.string.desktop_settings_compat_grant'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：插件字段分组头去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, PLUGIN_FIELDS, (s) => replaceOnce(s,
          "{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n              .key('desktopPluginNativeGroup-'",
          "{ buttonStyle: ButtonStyleMode.TEXTUAL })\n              .key('desktopPluginNativeGroup-'")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：文本弹层「写入 Host」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, TEXT_SHEET, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_settings_struct_write_host'), { type: ButtonType.Normal })",
          "Button($r('app.string.desktop_settings_struct_write_host'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：整值弹层「恢复默认」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, STRUCT_SHEET, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_settings_struct_reset_default'), { type: ButtonType.Normal })",
          "Button($r('app.string.desktop_settings_struct_reset_default'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：凭据弹层「保存」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CRED_SHEET, (s) => replaceOnce(s,
          "? $r('app.string.settings_credential_saving') : $r('app.string.settings_credential_save'), { type: ButtonType.Normal })",
          "? $r('app.string.settings_credential_saving') : $r('app.string.settings_credential_save'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：提供方弹层「添加模型」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, PROVIDER_SHEET, (s) => replaceOnce(s,
          "Button($r('app.string.settings_provider_add_model'), { type: ButtonType.Normal })",
          "Button($r('app.string.settings_provider_add_model'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：目录选择「选择」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, FOLDER_PICKER, (s) => replaceOnce(s,
          "Button($r('app.string.workspace_folder_choose'), { type: ButtonType.Normal })",
          "Button($r('app.string.workspace_folder_choose'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：关于「关闭」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, ABOUT, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_about_close'), { type: ButtonType.Normal })",
          "Button($r('app.string.desktop_about_close'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：连接页「连接并授权」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CONNECT, (s) => replaceOnce(s,
          "Button(this.busy ? $r('app.string.connect_connecting') : $r('app.string.connect_connect_authorize'), { type: ButtonType.Normal })",
          "Button(this.busy ? $r('app.string.connect_connecting') : $r('app.string.connect_connect_authorize'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：核心页「恢复默认插件」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CORE, (s) => replaceOnce(s,
          "Button($r('app.string.core_reset_plugins'), { type: ButtonType.Normal })",
          "Button($r('app.string.core_reset_plugins'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：定时任务「保存」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SCHEDULE, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_schedule_save'), { type: ButtonType.Normal }).key('desktopScheduleSave').height(32).fontSize(Fs.COMPACT)",
          "Button($r('app.string.desktop_schedule_save')).key('desktopScheduleSave').height(32).fontSize(Fs.COMPACT)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：定时任务编辑取消钮去掉链式 Normal',
      expect: /\[(CAPSULE|STATE)\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SCHEDULE, (s) => replaceOnce(s,
          "Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32).type(ButtonType.Normal).fontSize(Fs.COMPACT)",
          "Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32).fontSize(Fs.COMPACT)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧缺省胶囊：定时任务筛选标签（WebUI radius-sm 8 矩形）去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SCHEDULE, (s) => replaceOnce(s,
          "Button(this.statusLabel(item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })",
          "Button(this.statusLabel(item), { buttonStyle: ButtonStyleMode.TEXTUAL })")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: 'R32-5 回退：SettingsPane 兼容模式「打开网页兼容模式」去掉 Normal',
      expect: /\[CAPSULE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SETTINGS_PANE, (s) => replaceOnce(s,
          "Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })",
          "Button($r('app.string.settings_compatibility_open'), { buttonStyle: ButtonStyleMode.EMPHASIZED })")),
        checkedFiles: d.checkedFiles,
      }),
    },

    // ── 受检文件清单漏项 ──
    {
      name: '受检清单漏项：CHECKED_FILES 去掉 FolderPicker',
      expect: /\[LIST\]/,
      mutate: (d) => ({
        sources: d.sources,
        checkedFiles: d.checkedFiles.filter((f) => f !== FOLDER_PICKER),
      }),
    },
    {
      name: '受检清单漏项：CHECKED_FILES 去掉 DesktopCloudSyncRestore',
      expect: /\[LIST\]/,
      mutate: (d) => ({
        sources: d.sources,
        checkedFiles: d.checkedFiles.filter((f) => f !== CLOUD_RESTORE),
      }),
    },
    {
      name: '受检清单漏项：CHECKED_FILES 去掉 PiAiProviderSheet',
      expect: /\[LIST\]/,
      mutate: (d) => ({
        sources: d.sources,
        checkedFiles: d.checkedFiles.filter((f) => f !== PROVIDER_SHEET),
      }),
    },

    // ── 旧状态/度量改动 ──
    {
      name: '旧状态改动：云同步登录钮 enabled(!this.loginBusy) → enabled(false)',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_SYNC, (s) => replaceOnce(s,
          ".height(34).enabled(!this.loginBusy)",
          ".height(34).enabled(false)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧状态改动：云同步上传钮 enabled 条件被改成恒 true',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_SYNC, (s) => replaceOnce(s,
          ".enabled(!this.busy && !this.running && this.view?.enabled === true)",
          ".enabled(true)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧度量改动：登录华为账号 34 → 36 高',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CLOUD_SYNC, (s) => replaceOnce(s,
          ".key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID).fontSize(Fs.COMPACT).height(34)",
          ".key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID).fontSize(Fs.COMPACT).height(36)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧状态改动：定时任务保存钮 dirty/conflict 守卫丢失',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SCHEDULE, (s) => replaceOnce(s,
          ".enabled(!this.busy && !this.conflict && this.hasDraftChanges())",
          ".enabled(!this.busy)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧状态改动：插件授权钮风险确认守卫丢失',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, PLUGINS, (s) => replaceOnce(s,
          ".enabled(this.compatPhase !== 'busy' && this.compatAcceptRisk)",
          ".enabled(this.compatPhase !== 'busy')")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '旧状态改动：提供方保存钮 canSubmit 守卫丢失',
      expect: /\[STATE\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, PROVIDER_SHEET, (s) => replaceOnce(s,
          ".key('desktopPiAiProviderSubmit').layoutWeight(1).enabled(this.canSubmit())",
          ".key('desktopPiAiProviderSubmit').layoutWeight(1).enabled(true)")),
        checkedFiles: d.checkedFiles,
      }),
    },

    // ── 豁免锚点漂移 ──
    {
      name: '豁免漂移：定时任务星期 Pill 锚点消失',
      expect: /\[EXEMPT\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, SCHEDULE, (s) => replaceOnce(s,
          ".key('desktopScheduleWeekday-' + day)",
          ".key('desktopScheduleWeek-' + day)")),
        checkedFiles: d.checkedFiles,
      }),
    },
    {
      name: '豁免漂移：连接页返回图标钮改成普通按钮（无豁免命中）',
      expect: /\[(EXEMPT|CAPSULE)\]/,
      mutate: (d) => ({
        sources: withFile(d.sources, CONNECT, (s) => replaceOnce(s,
          "accessibilityText($r('app.string.a11y_go_back'))",
          "accessibilityText($r('app.string.a11y_back_home'))")),
        checkedFiles: d.checkedFiles,
      }),
    },
  ];

  const baseline = evaluate(base.sources, base.checkedFiles);
  if (baseline.length > 0) {
    console.error('BASELINE FAIL settings-buttons-normal-r33：');
    for (const fail of baseline) console.error('  FAIL ' + fail);
    return 1;
  }

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.mutate(base);
    } catch (error) {
      console.log(`  FAIL 自检：${arm.name}（锚点未命中：${error instanceof Error ? error.message : String(error)}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.sources !== base.sources
      || mutated.checkedFiles.length !== base.checkedFiles.length
      || mutated.checkedFiles.some((f, i) => f !== base.checkedFiles[i]);
    const fails = evaluate(mutated.sources, mutated.checkedFiles);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
      bad += 1;
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const sources = load();
  if (process.argv.includes('--self-test')) {
    process.exitCode = selfTest({ sources, checkedFiles: [...CHECKED_FILES] });
  } else {
    const fails = evaluate(sources, CHECKED_FILES);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL settings-buttons-normal-r33：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      let total = 0;
      let normal = 0;
      for (const file of TASK_FILES) {
        const calls = scanButtons(sources[file]);
        total += calls.length;
        normal += calls.filter((c) => c.typeValue === 'ButtonType.Normal').length;
      }
      console.log(`PASS R33-1 设置/弹层/云同步/模型/插件字段按钮显式 ButtonType.Normal（${TASK_FILES.length} 文件，${total} 个 Button：${normal} 个 Normal + ${EXEMPTIONS.length} 个豁免图标/药丸；状态与度量锁 ${STATE_LOCKS.length} 条）`);
    }
  }
}