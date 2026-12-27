/**
 * P1.1 · 加号一级菜单与客户端插件命令的合并规则（离线静态契约）。
 *
 * 存在理由：
 *   随包 WebUI 的加号菜单把 Host 目录命令与客户端贡献（commandUi.register / decorate）
 *   合成在同一张候选表里，分组、顺序、名称、别名、图标、选中态与点击动作都有明确真源；
 *   原生 ArkUI 此前把"原生命令表"与"插件贡献承载"分开放，本门禁把已对齐的合并规则
 *   钉成静态判据，防止后续改动回退。
 *
 * 上游真源（随包核心树 node_modules/@deepseek-ai/）：
 *   · dsh-client-ui-commands/src/client/presentation.ts  —— sectionRows：
 *       Add 区 file→goal→plan→feedback；Commands 区 compact→permission→model→export，
 *       名单之外的行按输入顺序收尾 Commands 区。
 *   · dsh-client-ui-commands/src/client/service.ts  —— candidates：目录行在前、贡献行在后；
 *       贡献与 Host 同名 fail-loud；dispatch：贡献/装饰 → popup/action，Host 带参 → claim，
 *       Host 裸命令 → detached execute。
 *   · dsh-client-ui-input-trigger/src/client/MenuView.tsx  —— 名称 label ?? name；
 *       别名仅当标题与命令名（忽略大小写）不同时显示；图标 14px；单选高亮；mousedown 取行。
 *
 * 原生边界（不在本轮改）：
 *   贡献行自身的 popup/action 仍由原版插件命令通道承载，两个回退入口
 *   （原版插件命令 / 原版输入区扩展）必须保留；原生不重复挂载同名贡献行。
 *
 * 判据范围：
 *   C1 分组名单与顺序常量；C2 分组归属/位次 helper；C3 面板按 helper 分组；
 *   C4 目录在前、贡献在后、同名不重复挂载、可见性过滤；C5 两个回退入口及其动作分支；
 *   C6 图标名单与未知回退；C7 名称/别名口径；C8 选中态/点击动作与客户端投影顺序。
 *   C9（R205 P1.1）第三方 commandUi 贡献行内联：贡献并入加号候选、收尾 Commands 区、
 *   同名去重保留目录行、label ?? name、别名忽略大小写、图标键映射未知回退、
 *   checked/disabled 透传且禁用不可点选；点选只走既有命令菜单表面 select 桥，不新增桥方法、
 *   不合成 submit/text；隐藏读取面随面板开合挂载/卸载，会话归属与世代守卫保留。
 *
 * 退出码：0 通过；1 契约失败；3 前置源码缺失。
 * 用法：
 *   node tools/check-plus-menu-command-merge-r202.mjs
 *   node tools/check-plus-menu-command-merge-r202.mjs --self-test   # 合成变异体逐条必须判红
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

const FILES = {
  commands: 'entry/src/main/ets/desktop/DesktopCommands.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  icons: 'entry/src/main/ets/desktop/DesktopLauncherIcons.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js',
  palette: 'entry/src/main/ets/desktop/DesktopCommandPalette.ets',
};

function loadSource(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** 收集一条判据结果；不满足即记问题。 */
function need(problems, id, condition, message) {
  if (!condition) problems.push(`✗ [${id}] ${message}`);
}

/** 仅提取 desktopLauncherIconKey 的函数体与 case 映射，避免把内置命令名单混入字符串 iconKey。 */
function launcherIconKeyBody(icons) {
  const start = icons.indexOf('export function desktopLauncherIconKey(');
  if (start < 0) return '';
  const end = icons.indexOf('\n}', start);
  return end < 0 ? '' : icons.slice(start, end + 2);
}

function launcherIconKeyCases(icons) {
  const body = launcherIconKeyBody(icons);
  const cases = {};
  const pattern = /case '([^']+)':\s*\n\s*return \$r\('([^']+)'\);/g;
  let match = pattern.exec(body);
  while (match !== null) {
    cases[match[1]] = match[2];
    match = pattern.exec(body);
  }
  return cases;
}

function judge(sources) {
  const problems = [];
  const { commands, pane, icons, surface, workspace, client, palette } = sources;

  // ── C1 分组名单与固定顺序（presentation.ts SECTION_ROWS） ────────────────────
  need(problems, 'C1',
    /PLUS_MENU_ADD_ROWS:\s*string\[\]\s*=\s*\['file', 'goal', 'plan', 'feedback'\]/.test(commands),
    'Add 区固定顺序缺失或被改（应为 file → goal → plan → feedback）');
  need(problems, 'C1',
    /PLUS_MENU_COMMAND_ROWS:\s*string\[\]\s*=\s*\['compact', 'permission', 'model', 'export'\]/.test(commands),
    'Commands 区固定顺序缺失或被改（应为 compact → permission → model → export）');

  // ── C2 分组归属 / 空查询位次 helper ──────────────────────────────────────────
  need(problems, 'C2',
    commands.includes("export function desktopPlusMenuSection(command: string): 'add' | 'command'") &&
      commands.includes("return PLUS_MENU_ADD_ROWS.indexOf(command) >= 0 ? 'add' : 'command';"),
    'desktopPlusMenuSection 未按 Add 区名单归属，其余行应收尾 Commands 区');
  need(problems, 'C2',
    commands.includes('const addIndex: number = PLUS_MENU_ADD_ROWS.indexOf(command);') &&
      commands.includes('const commandIndex: number = PLUS_MENU_COMMAND_ROWS.indexOf(command);') &&
      commands.includes('return PLUS_MENU_ADD_ROWS.length + commandIndex;') &&
      commands.includes('return PLUS_MENU_ADD_ROWS.length + PLUS_MENU_COMMAND_ROWS.length;'),
    'desktopPlusMenuOrderIndex 位次规则缺失：Add 固定序 → Commands 固定序 → 未列名保持输入序');
  need(problems, 'C2',
    commands.includes('desktopPlusMenuOrderIndex(left.name) - desktopPlusMenuOrderIndex(right.name)') &&
      !commands.includes('desktopPlusMenuOrderIndex(left.kind) - desktopPlusMenuOrderIndex(right.kind)'),
    '空查询排序未按上游 row.name 计算位次（不得按 kind）');

  // ── C3 面板按 helper 分组（不得内联名单） ─────────────────────────────────────
  need(problems, 'C3',
    pane.includes('desktopPlusMenuSection') &&
      pane.includes("resolveDesktopCommand } from './DesktopCommands';") &&
      /import \{[^}]*desktopPlusMenuSection[^}]*\} from '\.\/DesktopCommands'/.test(pane),
    '会话面板未从 DesktopCommands 接入 desktopPlusMenuSection');
  need(problems, 'C3',
    pane.includes("section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),") &&
      !pane.includes('desktopPlusMenuSection(row.kind)'),
    '命令行分组未按上游 row.name 走 desktopPlusMenuSection：空查询分区，查询过滤回退单组标题 group');
  need(problems, 'C3',
    !pane.includes("['file', 'goal', 'plan', 'feedback'].includes(row.kind)"),
    '面板仍残留内联 Add 区名单，分组规则未收口到 helper');

  // ── C4 合并顺序：目录在前、贡献在后、同名不重复挂载、可见性过滤 ────────────────
  need(problems, 'C4',
    commands.includes('const catalog: DesktopCommand[] = [...commands, ...native.filter((choice: DesktopCommand): boolean =>') &&
      commands.includes('!commands.some((command: DesktopCommand): boolean => command.name === choice.name))];') &&
      commands.includes('const all = [...catalog, ...contributionCommands];'),
    '候选合成未保持 Host 目录行 + 内置行在前、第三方贡献行在后；同名贡献行不得重复挂载');
  need(problems, 'C4',
    commands.includes("const eligible = all.filter((item: DesktopCommand): boolean => leading || item.hint === undefined || item.kind === 'feedback');"),
    '可见性过滤缺失：非 leading 位置应丢弃无 hint 的行（feedback 例外保留）');

  // ── C5 回退入口保留（原版插件命令 / 原版输入区扩展）及其动作分支 ───────────────
  need(problems, 'C5',
    pane.includes("const DESKTOP_ORIGINAL_COMMAND_ENTRY: string = 'entry:desktop-original-plugin-commands';") &&
      pane.includes("const DESKTOP_ORIGINAL_DOCK_ENTRY: string = 'entry:desktop-original-composer-dock';"),
    '两个原版回退入口常量缺失');
  need(problems, 'C5',
    pane.includes("commands.push({ id: DESKTOP_ORIGINAL_COMMAND_ENTRY, title: $r('app.string.desktop_native_plugin_commands_entry'),") &&
      pane.includes("detail: $r('app.string.desktop_native_plugin_commands_entry_detail'), section: 'command',") &&
      pane.includes("icon: $r('app.media.dsh_plugin_pinwheel_outline') }") &&
      pane.includes("commands.push({ id: DESKTOP_ORIGINAL_DOCK_ENTRY, title: $r('app.string.desktop_native_plugin_composer_dock_title'),") &&
      pane.includes("detail: '', section: 'command', icon: $r('app.media.dsh_plugin_pinwheel_outline') });"),
    '回退入口行未保留在 Commands 区（标签/说明/图标/分区）');
  need(problems, 'C5',
    pane.includes("if (id === DESKTOP_ORIGINAL_COMMAND_ENTRY) {") &&
      pane.includes('this.onOpenPluginCommandMenu('),
    '原版插件命令入口动作分支缺失（应打开原版 commandUi popupSelect 通道）');
  need(problems, 'C5',
    pane.includes("if (id === DESKTOP_ORIGINAL_DOCK_ENTRY) {") &&
      pane.includes('this.pluginToolsMode = DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK;'),
    '原版输入区扩展入口动作分支缺失（应打开 composer dock 通道）');

  // ── C6 图标名单与未知回退 ───────────────────────────────────────────────────
  for (const kind of ['file', 'goal', 'plan', 'feedback', 'compact', 'permission', 'model', 'export']) {
    need(problems, 'C6', icons.includes(`case '${kind}':`), `图标名单缺少 ${kind} 映射`);
  }
  need(problems, 'C6', icons.includes('default:') && /default:\s*return undefined;/.test(icons),
    '未知命令图标未回退为 undefined（上游不显示图标，不改真实执行参数）');
  {
    // 上游 InputTriggerCandidateIcon 字符串联合仅为 file/folder/session；内置 file/plan/goal 图标是组件，不走字符串键。
    const body = launcherIconKeyBody(icons);
    const cases = launcherIconKeyCases(icons);
    const expected = {
      session: 'app.media.dsh_reference_session',
      file: 'app.media.dsh_reference_file',
      folder: 'app.media.dsh_reference_folder'
    };
    const keys = Object.keys(cases).sort();
    need(problems, 'C6',
      body.length > 0 && /default:\s*return undefined;/.test(body) &&
        JSON.stringify(keys) === JSON.stringify(Object.keys(expected).sort()) &&
        Object.entries(expected).every(([key, value]) => cases[key] === value),
      '字符串 iconKey 仅允许按 ReferenceIconKind（session/file/folder）精确映射，未知键必须回退 undefined，不得误配内置字形');
  }

  {
    // 内置行若同时带 Host 同名 iconKey（file/goal/plan），必须先按 row.kind 出内置字形：
    // 不能让字符串键覆盖 file 的内置回形针，更不能让 goal/plan 因未知字符串键丢图。
    const iconStart = pane.indexOf('private commandIcon(row: DesktopCommand)');
    const iconEnd = iconStart < 0 ? -1 : pane.indexOf('\n  }', iconStart);
    const body = iconStart < 0 || iconEnd < 0 ? '' : pane.slice(iconStart, iconEnd + 4);
    const builtinAt = body.indexOf('const builtin: Resource | undefined = desktopLauncherIcon(row.kind);');
    const keyAt = builtinAt < 0 ? -1 : body.indexOf('desktopLauncherIconKey(row.iconKey)', builtinAt);
    need(problems, 'C6',
      builtinAt > 0 && body.includes('if (builtin !== undefined) { return builtin; }') && keyAt > builtinAt,
      '内置命令未先按 row.kind 取图标：Host 传入同名 iconKey（file/goal/plan）时不得覆盖或清空内置字形');
  }

  // ── C7 名称 / 别名口径（MenuView .itemAlias） ───────────────────────────────
  need(problems, 'C7',
    pane.includes('titleText.toLowerCase() === name.toLowerCase()'),
    '别名判断未按忽略大小写比较：标题与命令名不同（忽略大小写）才显示命令名');
  need(problems, 'C7',
    pane.includes('const face = desktopCommandFace(this.sessionLocale, row.kind);') &&
      pane.includes('return face.label;') && pane.includes('return face.description;'),
    '内置命令展示文案未按会话语言走 desktopCommandFace');

  // ── C8 选中态 / 点击动作 / 客户端投影顺序 ─────────────────────────────────────
  need(problems, 'C8',
    pane.includes('checked: checked') &&
      pane.includes('const row = this.paletteCommands().find((item: DesktopCommand): boolean =>') &&
      pane.includes('(item.rowId !== undefined && item.rowId === id) || item.name === id);'),
    'model/permission 选中态未透传，或命令行点击未按 rowId/name 解析回原生候选');
  need(problems, 'C8',
    client.includes('function commandOptionRows(popupState) {') &&
      client.includes('const ordered = view.options;') &&
      /for \(let index = 0; index < ordered\.length; index \+= 1\)/.test(client),
    '客户端插件命令投影未保持原版选项顺序（应按 ordered 原序映射扁平行）');
  need(problems, 'C8',
    client.includes('checked:') && client.includes('disabled:') && client.includes('iconKey:'),
    '客户端投影未透传 checked/disabled/iconKey 行属性');

  // ── C9 R205 P1.1 第三方 commandUi 贡献行内联 ─────────────────────────────────
  // ① 贡献并入加号候选：commandCandidates 接收 contributions 并映射为候选行。
  need(problems, 'C9',
    commands.includes('contributions?: DesktopCommandContribution[]): DesktopCommand[]') &&
      commands.includes('const contributionCommands: DesktopCommand[] = (contributions ?? [])') &&
      pane.includes('commandCandidates(commands, this.query, this.leading, this.commandSearchFactory,') &&
      pane.includes('this.commandContributionChoices())'),
    '第三方贡献行未并入加号候选表（commandCandidates 未接 contributions 或面板未回传贡献）');
  // ② 同名去重：贡献名（忽略大小写）命中目录/内置行即丢弃，目录行保留。
  need(problems, 'C9',
    commands.includes('const catalogNames: Set<string> = new Set(catalog.map((item: DesktopCommand): string => item.name.toLowerCase()));') &&
      commands.includes('!catalogNames.has(contribution.name.toLowerCase())'),
    '贡献行同名去重缺失：与 Host 目录行（忽略大小写）同名时应保留目录行、不重复挂载贡献行');
  // ③ 名称口径 label ?? name；贡献行分区收尾 Commands 区。
  need(problems, 'C9',
    commands.includes('label: contribution.label.length > 0 ? contribution.label : contribution.name,') &&
      commands.includes("kind: 'contribution',") &&
      pane.includes("section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),") &&
      !pane.includes('desktopPlusMenuSection(row.kind)'),
    '贡献行名称未取 label ?? name，或未按 helper 收尾 Commands 区');
  // ④ 别名仅在标题与命令名（忽略大小写）不同时显示（复用 C7 比较口径）。
  need(problems, 'C9',
    pane.includes('titleText.toLowerCase() === name.toLowerCase()') &&
      pane.includes('const name: string = row.name.startsWith(\'/\') ? row.name.slice(1) : row.name;'),
    '贡献行别名口径缺失：标题与命令名不同（忽略大小写）才显示命令名');
  // ⑤ 图标键映射：贡献行字符串 iconKey 精确映射 session/file/folder；缺失或未知键回落插件通用图标，
  //   不得把未知键冒充内置图标，也不得让第三方贡献行无图标。
  {
    const iconStart = pane.indexOf("if (row.kind === 'contribution') {");
    const iconEnd = iconStart < 0 ? -1 : pane.indexOf('\n  }', iconStart);
    const block = iconStart < 0 || iconEnd < 0 ? '' : pane.slice(iconStart, iconEnd + 4);
    need(problems, 'C9',
      block.length > 0 &&
        block.includes('const keyed: Resource | undefined = desktopLauncherIconKey(row.iconKey);') &&
        block.includes('if (keyed !== undefined) { return keyed; }') &&
        block.includes("return $r('app.media.dsh_plugin_pinwheel_outline');") &&
        !block.includes('desktopLauncherIcon(row.iconKey)') &&
        !pane.includes('return desktopLauncherIcon(row.iconKey);'),
      '贡献行图标键未精确映射 ReferenceIconKind，或缺失/未知键未回落插件通用图标，或未知键被误配为内置图标');
  }
  // ⑥ checked/disabled 透传；禁用行不可点选、不承接高亮。
  need(problems, 'C9',
    pane.includes('checked: row.checked === true,') &&
      pane.includes('disabled: row.disabled === true };') &&
      pane.includes('if (row.disabled === true) { return; }'),
    '贡献行 checked/disabled 未透传，或禁用行仍可点选');
  // ⑦ 点选只走既有命令菜单表面 select 桥：rowId 随回调交父级，再经 command-menu 浮层既有
  //    inlineMenuAction → choose/select 通道；不新增桥方法、不合成 submit/text；会话归属与
  //    世代/stale 守卫留在表面既有校验。等待就绪后补一次 attempt，避免 Watch 早于 READY 丢失。
  need(problems, 'C9',
    pane.includes('if (row.rowId !== undefined) {') &&
      pane.includes('const action: string = row.rowId;') &&
      pane.includes('this.onOpenPluginCommandMenu(owner, token.leading, applyOriginalCommand, restoreFocusOriginalCommand, action);') &&
      pane.includes('commandMenuRowsReport: true,') &&
      !pane.includes('commandContributionAction') &&
      workspace.includes('this.pluginCommandInlineAction = action.trim();') &&
      workspace.includes('commandMenuRowsReport: this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU &&') &&
      workspace.includes('this.pluginCommandInlineAction.length > 0,') &&
      workspace.includes('this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ?') &&
      workspace.includes('this.pluginCommandInlineAction : (this.pluginShellMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS ?') &&
      surface.includes('const actionMode: boolean = this.inlineActionMenuMode() ||') &&
      surface.includes('(this.commandMenuMode() && this.commandMenuRowsReport);') &&
      surface.includes('this.emitInlineMenuRows(snapshot.menuItems);') &&
      surface.includes('if (this.commandMenuMode() && this.commandMenuRowsReport && !this.inlineMenuActionConsumed &&') &&
      surface.includes('this.inlineMenuActionChanged();'),
    '贡献行点选未路由既有命令菜单表面 select 桥，或隐藏读取面/命令菜单浮层未复用既有快照/动作通道');
  // ⑧ 隐藏读取面生命周期随面板开合：仅 commands 面板、当前会话、宿主兼容时挂载；
  //    快照携带 commandId/source 供合并去重与回选，不新增未登记桥方法。
  need(problems, 'C9',
    pane.includes('@State private commandContributionRows: DesktopNativePluginMenuItem[] = [];') &&
      pane.includes("this.palette === 'commands' && this.sessionId.length > 0 && !this.embedded &&") &&
      client.includes('commandId: row.name,'),
    '贡献行读取状态/生命周期守卫缺失，或快照未回传 commandId（合并去重与回选依赖既有快照字段）');

  // ── C10 R577 查询过滤时命令行回退原版单组标题（MenuView.tsx groupTitle） ────────
  need(problems, 'C10',
    palette.includes("    if (section === 'skill' || section === 'group') {") &&
      palette.includes("      case 'command':\n      case 'group': return $r('app.string.desktop_palette_section_command');"),
    '查询过滤时的单组标题 group 未复用 groupTitle（11/15、padding 6 8、指令）样式');

  return problems;
}

// ── 自检：合成变异体必须判红 ──────────────────────────────────────────────────

function selfTestMutations(sources) {
  const mutations = [];
  const push = (name, patch) => { mutations.push({ name, patch }); };

  // ① Add 区名单丢一行：C1 判红
  push('Add 区固定顺序丢失 file', (src) => src.replace(
    "PLUS_MENU_ADD_ROWS: string[] = ['file', 'goal', 'plan', 'feedback']",
    "PLUS_MENU_ADD_ROWS: string[] = ['goal', 'plan', 'feedback']"));

  // ② 面板回退到内联分组名单：C3 判红
  push('面板命令行回退内联 Add 区名单', (src) => src.replace(
    "section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),",
    "section: ['file', 'goal', 'plan', 'feedback'].includes(row.name) ? 'add' : 'command',"));

  // ②a 空查询排序 / 分组回退按 kind：C2/C3 判红
  push('空查询排序改回按 kind', (src) => src.replace(
    'desktopPlusMenuOrderIndex(left.name) - desktopPlusMenuOrderIndex(right.name)',
    'desktopPlusMenuOrderIndex(left.kind) - desktopPlusMenuOrderIndex(right.kind)'));
  push('面板分组改回按 kind', (src) => src.replace(
    "section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),",
    "section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.kind),"));

  // ②b 字符串 iconKey 误配内置 plan：C6 判红
  push('字符串 iconKey 误配内置 plan', (src) => src.replace(
    "    case 'session':",
    "    case 'plan':\n      return $r('app.media.dsh_plan_mode_icon');\n    case 'session':"));

  // ②c 字符串 session 映射丢失：C6 判红
  push('字符串 session 图标映射丢失', (src) => src.replace(
    "    case 'session':\n      return $r('app.media.dsh_reference_session');\n", ''));

  // ②d 贡献行缺失/未知键回落：C9 判红
  push('贡献行未知键回退内置桌面图标', (src) => src.replace(
    'if (keyed !== undefined) { return keyed; }',
    "return desktopLauncherIcon(row.iconKey);"));
  push('第三方贡献行缺失通用图标', (src) => src.replace(
    "      return $r('app.media.dsh_plugin_pinwheel_outline');\n", ''));
  // ②f 内置行图标被同名 iconKey 抢先：C6 判红
  push('内置行图标被同名 iconKey 抢先', (src) => src.replace(
    "    const builtin: Resource | undefined = desktopLauncherIcon(row.kind);\n" +
    "    if (builtin !== undefined) { return builtin; }\n", ''));

  // ②e 查询过滤仍按 Add/Commands 拆分标题：C3/C10 判红
  push('查询过滤仍按 Add/Commands 拆分标题', (src) => src.replace(
    "section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),",
    'section: desktopPlusMenuSection(row.name),'));

  // ②c 查询单组标题未复用 groupTitle 样式：C10 判红
  push('查询单组标题 group 未复用 groupTitle 样式', (src) => src.replace(
    "    if (section === 'skill' || section === 'group') {",
    "    if (section === 'skill') {"));

  // ③ 删掉原版输入区扩展入口行：C5 判红
  push('删除原版输入区扩展回退入口行', (src) => src.replace(
    "        commands.push({ id: DESKTOP_ORIGINAL_DOCK_ENTRY, title: $r('app.string.desktop_native_plugin_composer_dock_title'),\n" +
    "          detail: '', section: 'command', icon: $r('app.media.dsh_plugin_pinwheel_outline') });\n",
    ''));

  // ④ 断掉原版插件命令入口动作分支：C5 判红
  push('断掉原版插件命令入口动作分支', (src) => src.replace(
    "if (id === DESKTOP_ORIGINAL_COMMAND_ENTRY) {",
    "if (id === DESKTOP_ORIGINAL_COMMAND_ENTRY_DISABLED) {"));

  // ⑤ 图标名单丢 model：C6 判红
  push('图标映射丢失 model', (src) => src.replace(
    "    case 'model':\n      return $r('app.media.dsh_model_data_outline');\n",
    ''));

  // ⑥ 目录/贡献合成顺序颠倒：C4 判红
  push('候选合成顺序颠倒为贡献在前', (src) => src.replace(
    'const all = [...catalog, ...contributionCommands];',
    'const all = [...contributionCommands, ...catalog];'));

  // ⑦ 别名比较去掉忽略大小写：C7/C9 判红
  push('别名比较不再忽略大小写', (src) => src.replace(
    'titleText.toLowerCase() === name.toLowerCase()',
    'titleText === name'));

  // ⑧ 贡献行未并入加号候选（丢掉 contributionCommands）：C9 判红
  push('贡献行未并入候选表', (src) => src.replace(
    'const all = [...catalog, ...contributionCommands];',
    'const all = [...catalog];'));

  // ⑨ 同名去重去掉忽略大小写：C9 判红
  push('贡献同名去重区分大小写', (src) => src.replace(
    '!catalogNames.has(contribution.name.toLowerCase())',
    '!catalogNames.has(contribution.name)'));

  // ⑩ 贡献行点选不再驱动既有表面 select 桥：C9 判红
  push('贡献行点选断掉表面 select 通道', (src) => src.replace(
    'const action: string = row.rowId;',
    'const action: string = \'\';'));

  // ⑭ 浮层提示未锁定贡献动作 id：C9 判红
  push('命令菜单浮层未锁定贡献动作 id', (src) => src.replace(
    'this.pluginCommandInlineAction = action.trim();',
    'this.pluginCommandInlineAction = \'\';'));

  // ⑮ 就绪后补发一次性动作缺失：C9 判红
  push('就绪后未补发贡献动作', (src) => src.replace(
    '      this.inlineMenuActionChanged();\n',
    ''));

  // ⑪ 贡献行禁用态透传被抹掉：C9 判红
  push('贡献行 disabled 不再透传', (src) => src.replace(
    'disabled: row.disabled === true };',
    'disabled: false };'));

  // ⑫ 贡献行名称不再取 label ?? name：C9 判红
  push('贡献行名称丢弃 label 回退', (src) => src.replace(
    'label: contribution.label.length > 0 ? contribution.label : contribution.name,',
    'label: contribution.name,'));

  // ⑬ 快照丢掉 commandId/source：C9 判红
  push('快照回传命令名/来源缺失', (src) => src.replace(
    'commandId: row.name,',
    'commandId: \'\','));

  const results = [];
  for (const mutation of mutations) {
    const next = { ...sources };
    for (const key of Object.keys(next)) {
      next[key] = mutation.patch(next[key]);
    }
    const problems = judge(next);
    results.push({ name: mutation.name, red: problems.length > 0, problems });
  }
  return results;
}

// ── 入口 ──────────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2));
const missing = Object.entries(FILES).filter(([, file]) => !existsSync(join(ROOT, file))).map(([key]) => key);
if (missing.length > 0) {
  console.error(`✗ 前置源码缺失：${missing.join(', ')}`);
  process.exit(3);
}

const sources = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, loadSource(file)]));
const problems = judge(sources);

for (const problem of problems) console.log(problem);

if (args.has('--self-test')) {
  const results = selfTestMutations(sources);
  let selfFailed = 0;
  for (const result of results) {
    if (!result.red) {
      selfFailed += 1;
      console.log(`✗ 自检变异体未判红：${result.name}`);
    } else {
      console.log(`✓ 自检变异体判红：${result.name}`);
    }
  }
  if (problems.length > 0 || selfFailed > 0) { process.exit(1); }
  console.log(`\nP1.1 门禁通过：静态 0 问题，自检 ${results.length} 条变异体全部判红`);
  process.exit(0);
}

if (problems.length > 0) { process.exit(1); }
console.log('\nP1.1 门禁通过：静态 0 问题');
