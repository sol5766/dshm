#!/usr/bin/env node
/**
 * 门禁：设置·通用页 `ui-chat` 组五个键的完整渲染 + 交互分组标题与同卡归组契约。
 *
 * 【为什么需要】`check-settings-pixel-scale.mjs` 钉的是卡片/行度量；本门禁钉的是
 *   **可见性与分组契约**——宿主 `ui-chat` 命名空间实测有五个键（`transcriptView` /
 *   `collapseTiming` / `foldedReplies` / `performanceUsage` / `linkOpening`），
 *   原生此前用 `usesTranscriptRows()` 把整组排除出通用主循环后，只渲染了前三个，
 *   后两个没有任何渲染路径；同时工作步骤卡缺组标题、也容易把 `ui-chat` 原始命名
 *   空间当标题显示出来。
 *
 *   交互分区同理：WebUI `dsh-client-ui-settings-general/src/client/index.ts:160-164`
 *   注册 `settings.general.group` 的 `interaction`（order 30，label
 *   `general.group.interaction` =「交互与快捷键 / Interaction and shortcuts」，
 *   `locales.ts:61/144`），其 `.card` 内含：
 *     · 链接打开方式：`dsh-client-ui-chat/src/client/apply.ts:175-189`，order 10；
 *     · 快捷键行：`dsh-client-ui-shortcuts/src/client/index.ts:42-45`，order 20。
 *   原生此前把链接打开方式做成无标题单卡、快捷键行裸露在页面底部，缺组标题也未同卡。
 *
 * 【钉什么】
 *   A. 五个键都有渲染路径：三个工作步骤键在 `DesktopTranscriptPreferencesModel.ets`
 *      的 `PREFERENCE_KEYS` 与 `DesktopTranscriptPreferences.ets` 的三个 control；
 *      `linkOpening` 在 `SettingsGeneral.ets` 的 `interactionBlock()` 里、
 *      `performanceUsage` 在 `chatPreferenceRow(...)` 调用里。
 *   B. 组标题资源 `desktop_settings_chat_group_title` 在 base / en_US 存在，
 *      中文「会话偏好」、英文「Chat experience」（WebUI `locales.ts:60/143`
 *      `general.group.display`），且被工作步骤卡用 `$r(...)` 引用；卡内不得出现
 *      原始命名空间标题（`group.title` / `groupTitle(group.title)`）。
 *   C. 三个工作步骤行仍由同一个 `DesktopTranscriptPreferences` 在**同一张卡片**里
 *      渲染（`.card`：0 16 内距 / 0.5 l4 描边 / radius-xl / layer2）。
 *   D. 阅读顺序：`performanceUsage` 在 coding tools（Show coding view，display 分组
 *      order 15）之后（display order 30）；交互分组在显示分组之后；
 *      `linkOpening` 在快捷键行之前（interaction order 10 < 20）。
 *   E. 主循环仍用 `!usesTranscriptRows(group)` 排除整组，`chatPreferenceItems` 只在
 *      整组被排除时返回行，避免重复渲染；链接打开方式不再额外走 `chatPreferenceRow`。
 *   F. 交互分组：资源 `desktop_settings_interaction_group_title`（base「交互与快捷键」/
 *      en_US「Interaction and shortcuts」）；`interactionBlock()` 内标题 13/22/500
 *      primary（同页 `.groupTitle` 档，W:GeneralSection.module.css:34-40）、组内 gap 10、
 *      单层 `.card` 壳（不重复卡壳）、
 *      组距 28；链接打开方式与快捷键行在同一张卡内，链接行保留 PreferenceRow /
 *      实时语言 / fail-closed 来源令牌与非末行分隔线，快捷键行保留 locale/onOpen。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-settings-chat-group.mjs
 *   node tools/check-settings-chat-group.mjs --root <仓库根目录>
 *   node tools/check-settings-chat-group.mjs --self-test
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

/** 受检文件相对根目录的路径。 */
const FILES = {
  settingsGeneral: 'entry/src/main/ets/view/SettingsGeneral.ets',
  transcript: 'entry/src/main/ets/desktop/DesktopTranscriptPreferences.ets',
  transcriptModel: 'entry/src/main/ets/desktop/DesktopTranscriptPreferencesModel.ets',
  stringsZh: 'entry/src/main/resources/base/element/string.json',
  stringsEn: 'entry/src/main/resources/en_US/element/string.json',
};

/** 五个宿主键（证据：`dist/acceptance/20261214-hero-writeback/s-baseline.json`）。 */
const TRANSCRIPT_KEYS = ['ui-chat.transcriptView', 'ui-chat.collapseTiming', 'ui-chat.foldedReplies'];

function loadSources(root) {
  const texts = {};
  const problems = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`✗ 缺少受检文件：${rel}`);
      texts[key] = '';
      continue;
    }
    texts[key] = readFileSync(abs, 'utf8');
  }
  return { texts, problems };
}

function expectMatch(text, rel, re, label, problems) {
  if (!re.test(text)) {
    problems.push(`✗ ${rel}：缺 ${label}`);
  }
}

function expectAbsent(text, rel, re, label, problems) {
  if (re.test(text)) {
    problems.push(`✗ ${rel}：不应出现 ${label}`);
  }
}

function expectCount(text, rel, re, min, label, problems) {
  const count = text.match(re)?.length ?? 0;
  if (count < min) {
    problems.push(`✗ ${rel}：${label} 仅 ${count} 处，至少 ${min} 处`);
  }
}

function expectExact(text, rel, re, expected, label, problems) {
  const count = text.match(re)?.length ?? 0;
  if (count !== expected) {
    problems.push(`✗ ${rel}：${label} 出现 ${count} 处，应为 ${expected} 处`);
  }
}

/** 取 `startMarker` 到 `endMarker` 之间的源码；任一缺失返回空串。 */
function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

/** A. 五个键都要有渲染路径。 */
function checkFiveKeys(texts, problems) {
  const relModel = FILES.transcriptModel;
  const model = texts.transcriptModel;
  if (model.length > 0) {
    for (const key of TRANSCRIPT_KEYS) {
      expectMatch(model, relModel, new RegExp(`'${key.replace('.', '\\.')}'`),
        `常量 ${key}（工作步骤键必须仍在 PREFERENCE_KEYS 渲染集里）`, problems);
    }
    expectMatch(model, relModel,
      /const PREFERENCE_KEYS: string\[\] = \[\s*DESKTOP_TRANSCRIPT_VIEW_KEY, DESKTOP_COLLAPSE_TIMING_KEY, DESKTOP_FOLDED_REPLIES_KEY\s*\];/,
      'PREFERENCE_KEYS 包含三个工作步骤键', problems);
  }
  const relTranscript = FILES.transcript;
  const transcript = texts.transcript;
  if (transcript.length > 0) {
    expectMatch(transcript, relTranscript, /this\.Preference\(VIEW_CONTROL\)/,
      '工作步骤展示行渲染（VIEW_CONTROL）', problems);
    expectMatch(transcript, relTranscript, /this\.Preference\(TIMING_CONTROL\)/,
      '收起时机行渲染（TIMING_CONTROL）', problems);
    expectMatch(transcript, relTranscript, /this\.Preference\(REPLIES_CONTROL\)/,
      '收起后回复行渲染（REPLIES_CONTROL）', problems);
  }
  const relGeneral = FILES.settingsGeneral;
  const general = texts.settingsGeneral;
  if (general.length > 0) {
    const interaction = sliceBetween(general, 'private interactionBlock()', 'private chatPreferenceRow(');
    if (interaction.length === 0) {
      problems.push(`✗ ${relGeneral}：缺 interactionBlock 区域`);
    } else {
      expectMatch(interaction, relGeneral, /ForEach\(this\.chatPreferenceItems\('ui-chat\.linkOpening'\)/,
        "ui-chat.linkOpening 的渲染入口（interactionBlock 内 ForEach(this.chatPreferenceItems('ui-chat.linkOpening'))）", problems);
    }
    expectMatch(general, relGeneral, /this\.chatPreferenceRow\('ui-chat\.performanceUsage'\)/,
      "ui-chat.performanceUsage 的渲染入口 this.chatPreferenceRow('ui-chat.performanceUsage')", problems);
    expectAbsent(general, relGeneral, /this\.chatPreferenceRow\('ui-chat\.linkOpening'\)/,
      "chatPreferenceRow('ui-chat.linkOpening')（链接打开方式应在交互分组卡内，不得再以单卡重复渲染）", problems);
    expectMatch(general, relGeneral, /private chatPreferenceItems\(key: string\): SettingItem\[\]/,
      'chatPreferenceItems(key) 从 ui-chat 组取单独行', problems);
  }
}

/** B. 显示分组标题资源与使用；C. 三个工作步骤行同卡。 */
function checkGroupTitleAndCard(texts, problems) {
  const relZh = FILES.stringsZh;
  const relEn = FILES.stringsEn;
  expectMatch(texts.stringsZh, relZh,
    /"name": "desktop_settings_chat_group_title",\s*"value": "会话偏好"/,
    '中文「会话偏好」字符串（WebUI general.group.display，locales.ts:60）', problems);
  expectMatch(texts.stringsEn, relEn,
    /"name": "desktop_settings_chat_group_title",\s*"value": "Chat experience"/,
    '英文「Chat experience」字符串（WebUI general.group.display，locales.ts:143）', problems);

  const relGeneral = FILES.settingsGeneral;
  const general = texts.settingsGeneral;
  if (general.length === 0) return;
  expectMatch(general, relGeneral,
    /\$r\('app\.string\.desktop_settings_chat_group_title'\)/,
    '工作步骤卡组标题引用 desktop_settings_chat_group_title', problems);

  const block = sliceBetween(general, 'private transcriptBlock()', 'private interactionBlock()');
  if (block.length === 0) {
    problems.push(`✗ ${relGeneral}：缺 transcriptBlock 区域`);
    return;
  }
  // C. 三个工作步骤行仍在同一张 `.card` 里。
  expectMatch(block, relGeneral, /DesktopTranscriptPreferences\(\{ items: group\.items/,
    'transcriptBlock 内渲染 DesktopTranscriptPreferences（三个工作步骤行同卡）', problems);
  expectMatch(block, relGeneral, /\.padding\(\{ left: 16, right: 16 \}\)/,
    '工作步骤卡 0 16 内距（`.card`）', problems);
  expectMatch(block, relGeneral, /\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)/,
    '工作步骤卡 0.5 l4 描边（`.card`）', problems);
  expectMatch(block, relGeneral, /\.borderRadius\(Radius\.XL\)/,
    '工作步骤卡 radius-xl（`.card`）', problems);
  expectMatch(block, relGeneral, /app\.color\.desktop_surface_layer2/,
    '工作步骤卡 layer2 底（`.card`）', problems);
  // B. 卡内不得显示原始命名空间。
  expectAbsent(block, relGeneral, /Text\(group\.title\)/,
    '原始命名空间标题 Text(group.title)', problems);
  expectAbsent(block, relGeneral, /Text\(this\.groupTitle\(group\.title\)\)/,
    '原始命名空间标题 Text(this.groupTitle(group.title))', problems);
}

/** F. 交互分组标题与同卡归组（链接打开方式 + 快捷键）。 */
function checkInteractionGroup(texts, problems) {
  const relZh = FILES.stringsZh;
  const relEn = FILES.stringsEn;
  expectMatch(texts.stringsZh, relZh,
    /"name": "desktop_settings_interaction_group_title",\s*"value": "交互与快捷键"/,
    '中文「交互与快捷键」字符串（WebUI general.group.interaction，locales.ts:61）', problems);
  expectMatch(texts.stringsEn, relEn,
    /"name": "desktop_settings_interaction_group_title",\s*"value": "Interaction and shortcuts"/,
    '英文「Interaction and shortcuts」字符串（WebUI general.group.interaction，locales.ts:144）', problems);

  const relGeneral = FILES.settingsGeneral;
  const general = texts.settingsGeneral;
  if (general.length === 0) return;
  const block = sliceBetween(general, 'private interactionBlock()', 'private chatPreferenceRow(');
  if (block.length === 0) {
    problems.push(`✗ ${relGeneral}：缺 interactionBlock 区域`);
    return;
  }

  // 标题资源 + 同页组标题档：13/22/500 primary（`.groupTitle`，W:GeneralSection.module.css:34-40）。
  expectMatch(block, relGeneral,
    /Text\(\$r\('app\.string\.desktop_settings_interaction_group_title'\)\)\s*\n\s*\.fontSize\(Fs\.COMPACT\)\s*\n\s*\.lineHeight\(22\)[\s\S]{0,400}?\.fontWeight\(FontWeight\.Medium\)\s*\n\s*\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '交互组标题引用 desktop_settings_interaction_group_title 且为 13/22/500 primary 档', problems);
  expectAbsent(block, relGeneral, /Text\(group\.title\)|Text\(this\.groupTitle\(group\.title\)\)|Text\('ui-chat'\)/,
    '原始命名空间标题（交互组必须用资源标题）', problems);

  // 组内 gap 10 与单层 `.card` 壳（不重复卡壳）。
  expectMatch(block, relGeneral, /if \(this\.chatPreferenceItems\('ui-chat\.linkOpening'\)\.length > 0 \|\| this\.desktopShortcuts\)/,
    '交互块仅在链接行或快捷键行可见时渲染（不渲染空组）', problems);
  expectMatch(block, relGeneral, /Column\(\{ space: 10 \}\)/,
    '交互组内 gap 10（`.group{gap:10px}`：标题 + 卡片）', problems);
  expectExact(block, relGeneral, /\.padding\(\{ left: 16, right: 16 \}\)/g, 1,
    '交互卡 0 16 内距（`.card`）', problems);
  expectExact(block, relGeneral, /\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/g, 1,
    '交互卡 0.5 描边宽（`.card`）', problems);
  expectExact(block, relGeneral, /\.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)/g, 1,
    '交互卡 l4 描边色（`.card`）', problems);
  expectExact(block, relGeneral, /\.borderRadius\(Radius\.XL\)/g, 1,
    '交互卡 radius-xl 且只套一层壳（不重复卡壳）', problems);
  expectExact(block, relGeneral, /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)/g, 1,
    '交互卡 layer2 底（`.card`）', problems);
  expectExact(block, relGeneral, /\.margin\(\{ top: 14, bottom: 14 \}\)/g, 1,
    '交互块组距 28（`.section{gap:28px}` = 上下各 14）', problems);

  // 两行在同一张卡内：链接打开方式（order 10）在快捷键（order 20）之前。
  const cardStartAt = block.indexOf('Column() {');
  const linkAt = block.indexOf("ForEach(this.chatPreferenceItems('ui-chat.linkOpening')");
  const shortcutAt = block.indexOf('DesktopShortcutSettingsRow({');
  const cardShellAt = block.indexOf(".padding({ left: 16, right: 16 })");
  if (cardStartAt < 0) problems.push(`✗ ${relGeneral}：交互组缺卡片 Column`);
  if (linkAt < 0) problems.push(`✗ ${relGeneral}：交互组缺链接打开方式行`);
  if (shortcutAt < 0) {
    problems.push(`✗ ${relGeneral}：交互组缺快捷键行（DesktopShortcutSettingsRow）`);
  } else {
    if (cardStartAt >= 0 && shortcutAt < cardStartAt) {
      problems.push(`✗ ${relGeneral}：快捷键行必须在交互卡片 Column 内`);
    }
    if (cardShellAt >= 0 && shortcutAt > cardShellAt) {
      problems.push(`✗ ${relGeneral}：快捷键行必须在交互卡片壳（padding/border/radius）闭合之前`);
    }
  }
  if (linkAt >= 0 && shortcutAt >= 0 && linkAt > shortcutAt) {
    problems.push(`✗ ${relGeneral}：链接打开方式必须在快捷键行之前（WebUI interaction 分组 order 10 < 20）`);
  }
  if (linkAt >= 0 && cardStartAt >= 0 && linkAt < cardStartAt) {
    problems.push(`✗ ${relGeneral}：链接打开方式必须在交互卡片 Column 内`);
  }

  // 链接行保持 A1 的行级契约：PreferenceRow / 分隔线 / 实时语言 / fail-closed 来源令牌。
  expectMatch(block, relGeneral,
    /divider: this\.desktopShortcuts,\s*\n\s*desktopBusySend: this\.desktopShortcuts,\s*\n\s*preferenceRow: true,\s*\n\s*locale: this\.settingsLocale\(\),\s*\n\s*sourceOwner: this\.linkSourceOwner\(\),/,
    '链接行 divisor/PreferenceRow/实时语言/来源令牌（链接后有快捷键行时保留分隔）', problems);
  expectMatch(block, relGeneral,
    /DesktopShortcutSettingsRow\(\{ locale: this\.settingsLocale\(\), onOpen: this\.onOpenShortcuts \}\)/,
    '快捷键行保留实时语言与打开回调', problems);
}

/** D. 阅读顺序；E. 主循环排除与不重复渲染。 */
function checkOrderAndDedupe(texts, problems) {
  const relGeneral = FILES.settingsGeneral;
  const general = texts.settingsGeneral;
  if (general.length === 0) return;
  const build = sliceBetween(general, 'build() {', '\n  @Builder');
  const scope = build.length === 0 ? general : build;

  const transcriptAt = scope.indexOf('this.transcriptBlock()');
  const perfAt = scope.indexOf("this.chatPreferenceRow('ui-chat.performanceUsage')");
  const interactionAt = scope.indexOf('this.interactionBlock()');
  const shortcutAt = scope.indexOf('DesktopShortcutSettingsRow({');
  const codingAt = scope.indexOf('this.codingToolsRow()');

  if (transcriptAt < 0) problems.push(`✗ ${relGeneral}：build 内缺 transcriptBlock 渲染`);
  if (perfAt < 0) problems.push(`✗ ${relGeneral}：build 内缺 performanceUsage 渲染`);
  if (interactionAt < 0) problems.push(`✗ ${relGeneral}：build 内缺 interactionBlock 渲染`);
  if (codingAt < 0) problems.push(`✗ ${relGeneral}：build 内缺 coding tools 行`);
  if (shortcutAt >= 0) {
    problems.push(`✗ ${relGeneral}：build 内不应直接渲染 DesktopShortcutSettingsRow（应归入 interactionBlock 卡片）`);
  }
  if (perfAt >= 0 && codingAt >= 0 && perfAt < codingAt) {
    problems.push(`✗ ${relGeneral}：performanceUsage 必须在 coding tools 行之后（WebUI display 分组 order 30 > 15）`);
  }
  if (interactionAt >= 0 && perfAt >= 0 && interactionAt < perfAt) {
    problems.push(`✗ ${relGeneral}：交互分组必须在显示分组之后（WebUI group order：display 20 < interaction 30）`);
  }
  if (transcriptAt >= 0 && interactionAt >= 0 && interactionAt < transcriptAt) {
    problems.push(`✗ ${relGeneral}：交互分组必须在工作步骤（显示分组）之后`);
  }
  expectAbsent(scope, relGeneral, /this\.chatPreferenceRow\('ui-chat\.linkOpening'\)/,
    'build 内再次调用 chatPreferenceRow(ui-chat.linkOpening)（重复渲染）', problems);

  expectMatch(general, relGeneral, /!this\.usesTranscriptRows\(group\)/,
    '主循环用 !usesTranscriptRows(group) 排除整组（不显示原始 ui-chat 标题）', problems);
  expectMatch(general, relGeneral,
    /const group: SettingGroup \| undefined = this\.otherGroups\(\)\.find\([\s\S]{0,200}?this\.usesTranscriptRows\(candidate\)\)/,
    'chatPreferenceItems 只在整组被排除时返回行（避免重复渲染）', problems);
}

/** 跑全部判据，返回问题字符串数组；空数组即通过。 */
function judge(root) {
  const { texts, problems } = loadSources(root);
  checkFiveKeys(texts, problems);
  checkGroupTitleAndCard(texts, problems);
  checkInteractionGroup(texts, problems);
  checkOrderAndDedupe(texts, problems);
  return problems;
}

/* ── 命令行入口 ─────────────────────────────────────────────────── */

function parseArgv(argv) {
  const result = { root: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      result.root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--self-test') {
      result.selfTest = true;
    }
  }
  return result;
}

/** 自检：复制受检文件到临时目录，逐个变异后必须判红，用完自清。 */
function selfTest(sourceRoot) {
  const mutants = [
    {
      name: '① 去掉 linkOpening 渲染入口（Host 有键却无渲染路径）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replaceAll("chatPreferenceItems('ui-chat.linkOpening')",
        "chatPreferenceItems('ui-chat.removed')"),
    },
    {
      name: '② 去掉 performanceUsage 渲染入口',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace("          this.chatPreferenceRow('ui-chat.performanceUsage')\n", ''),
    },
    {
      name: '③ 交互块内 linkOpening 挪到快捷键行之后（WebUI 交互组 order 10 < 20）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text
        .replace("          ForEach(this.chatPreferenceItems('ui-chat.linkOpening')",
          "          if (this.desktopShortcuts) {\n            DesktopShortcutSettingsRow({ locale: this.settingsLocale(), onOpen: this.onOpenShortcuts })\n          }\n          ForEach(this.chatPreferenceItems('ui-chat.linkOpening')")
        .replace("          }, (item: SettingItem): string => item.key)\n          if (this.desktopShortcuts) {\n            DesktopShortcutSettingsRow({ locale: this.settingsLocale(), onOpen: this.onOpenShortcuts })\n          }",
          "          }, (item: SettingItem): string => item.key)"),
    },
    {
      name: '④ performanceUsage 挪到 coding tools 之前（WebUI 在 Show coding view 之后）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text
        .replace("          this.chatPreferenceRow('ui-chat.performanceUsage')\n", '')
        .replace('          if (this.codingTools.available) { this.codingToolsRow() }',
          "          this.chatPreferenceRow('ui-chat.performanceUsage')\n          if (this.codingTools.available) { this.codingToolsRow() }"),
    },
    {
      name: '⑤ 缺中文显示分组标题资源',
      fileKey: 'stringsZh',
      mutate: (text) => text.replace(/"name": "desktop_settings_chat_group_title",\s*"value": "会话偏好"/,
        '"name": "desktop_settings_chat_group_title_removed", "value": "会话偏好"'),
    },
    {
      name: '⑥ 缺英文显示分组标题资源',
      fileKey: 'stringsEn',
      mutate: (text) => text.replace(/"name": "desktop_settings_chat_group_title",\s*"value": "Chat experience"/,
        '"name": "desktop_settings_chat_group_title_removed", "value": "Chat experience"'),
    },
    {
      name: '⑦ 工作步骤卡组标题写回原始命名空间（group.title）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace("          Text($r('app.string.desktop_settings_chat_group_title'))",
        '          Text(group.title)'),
    },
    {
      name: '⑧ 工作步骤卡不再渲染 DesktopTranscriptPreferences（三行不同卡）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/DesktopTranscriptPreferences\(\{ items: group\.items, onPickChoice: this\.onPickChoice \}\)/,
        'Column()'),
    },
    {
      name: '⑨ 工作步骤卡丢掉 0 16 内距（`.card` 壳退化）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace("          .padding({ left: 16, right: 16 })\n          .borderWidth(DESKTOP_HAIRLINE_BORDER)",
        '          .borderWidth(DESKTOP_HAIRLINE_BORDER)'),
    },
    {
      name: '⑩ 工作步骤卡丢掉 layer2 底（`.card` 壳退化）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace("          .backgroundColor($r('app.color.desktop_surface_layer2'))\n          .margin({ top: 14, bottom: 14 })",
        '          .margin({ top: 14, bottom: 14 })'),
    },
    {
      name: '⑪ 主循环不再排除 ui-chat 组（会显示原始命名空间标题并重复渲染）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/\.filter\(\(group: SettingGroup\): boolean => !this\.usesTranscriptRows\(group\)\)/,
        '.filter((group: SettingGroup): boolean => true)'),
    },
    {
      name: '⑫ chatPreferenceItems 不再校验整组是否被排除（可能重复渲染）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(/const group: SettingGroup \| undefined = this\.otherGroups\(\)\.find\([\s\S]{0,200}?this\.usesTranscriptRows\(candidate\)\);/,
        'const group: SettingGroup | undefined = this.otherGroups().find((candidate: SettingGroup): boolean => true);'),
    },
    {
      name: '⑬ 模型层 PREFERENCE_KEYS 丢掉 foldedReplies（工作步骤行无渲染路径）',
      fileKey: 'transcriptModel',
      mutate: (text) => text.replace(
        /const PREFERENCE_KEYS: string\[\] = \[\s*DESKTOP_TRANSCRIPT_VIEW_KEY, DESKTOP_COLLAPSE_TIMING_KEY, DESKTOP_FOLDED_REPLIES_KEY\s*\];/,
        'const PREFERENCE_KEYS: string[] = [\n  DESKTOP_TRANSCRIPT_VIEW_KEY, DESKTOP_COLLAPSE_TIMING_KEY\n];'),
    },
    {
      name: '⑭ 工作步骤卡少渲染收起后回复行',
      fileKey: 'transcript',
      mutate: (text) => text.replace('      this.Preference(REPLIES_CONTROL)\n', ''),
    },
    {
      name: '⑮ 缺中文交互分组标题资源',
      fileKey: 'stringsZh',
      mutate: (text) => text.replace(/"name": "desktop_settings_interaction_group_title",\s*"value": "交互与快捷键"/,
        '"name": "desktop_settings_interaction_group_title_removed", "value": "交互与快捷键"'),
    },
    {
      name: '⑯ 缺英文交互分组标题资源',
      fileKey: 'stringsEn',
      mutate: (text) => text.replace(/"name": "desktop_settings_interaction_group_title",\s*"value": "Interaction and shortcuts"/,
        '"name": "desktop_settings_interaction_group_title_removed", "value": "Interaction and shortcuts"'),
    },
    {
      name: '⑰ 交互组标题写回原始命名空间',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace("Text($r('app.string.desktop_settings_interaction_group_title'))",
        "Text('ui-chat')"),
    },
    {
      name: '⑱ build 不再渲染 interactionBlock（交互分组消失）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace('          this.interactionBlock()\n', ''),
    },
    {
      name: '⑲ build 又直接调用 chatPreferenceRow(ui-chat.linkOpening)（重复渲染）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace('          this.interactionBlock()\n',
        "          this.interactionBlock()\n          this.chatPreferenceRow('ui-chat.linkOpening')\n"),
    },
    {
      name: '⑳ 快捷键行移出交互卡（回到 build 裸行）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text
        .replace("          if (this.desktopShortcuts) {\n            DesktopShortcutSettingsRow({ locale: this.settingsLocale(), onOpen: this.onOpenShortcuts })\n          }\n", '')
        .replace('          this.interactionBlock()\n',
          "          this.interactionBlock()\n          if (this.desktopShortcuts) {\n            DesktopShortcutSettingsRow({ locale: this.settingsLocale(), onOpen: this.onOpenShortcuts })\n          }\n"),
    },
    {
      name: '㉑ 交互组标题字号降级（13→14）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /(Text\(\$r\('app\.string\.desktop_settings_interaction_group_title'\)\)\n\s+\.fontSize\()Fs\.COMPACT(\))/,
        '$1Fs.BODY$2'),
    },
    {
      name: '㉒ 交互组标题墨色回 tertiary（应为 primary）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /(Text\(\$r\('app\.string\.desktop_settings_interaction_group_title'\)\)[\s\S]{0,400}?\.fontColor\(\$r\('sys\.color\.)font_primary('\)\))/,
        '$1font_tertiary$2'),
    },
    {
      name: '㉓ 交互卡丢 layer2 底（`.card` 壳退化）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /(DesktopShortcutSettingsRow\(\{ locale: this\.settingsLocale\(\), onOpen: this\.onOpenShortcuts \}\)\n          \}\n        \}\n        \.width\('100%'\)\n        \.padding\(\{ left: 16, right: 16 \}\)\n        \.borderWidth\(DESKTOP_HAIRLINE_BORDER\)\n        \.borderColor\(\$r\('app\.color\.desktop_hairline_l4'\)\)\n        \.borderRadius\(Radius\.XL\)\n)        \.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)\n/,
        '$1'),
    },
    {
      name: '㉔ 交互块丢组距 28（上下各 14）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        /(\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer2'\)\)\n      \}\n      \.width\('100%'\)\n)      \.margin\(\{ top: 14, bottom: 14 \}\)\n/,
        '$1'),
    },
    {
      name: '㉕ 交互组内 gap 回 0（标题贴卡）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        "      Column({ space: 10 }) {\n        Text($r('app.string.desktop_settings_interaction_group_title'))",
        "      Column({ space: 0 }) {\n        Text($r('app.string.desktop_settings_interaction_group_title'))"),
    },
    {
      name: '㉖ 交互卡重复套壳（多一层 padding/描边）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        "        .borderRadius(Radius.XL)\n        .backgroundColor($r('app.color.desktop_surface_layer2'))\n",
        "        .borderRadius(Radius.XL)\n        .backgroundColor($r('app.color.desktop_surface_layer2'))\n        .padding({ left: 16, right: 16 })\n        .borderWidth(DESKTOP_HAIRLINE_BORDER)\n"),
    },
    {
      name: '㉗ 交互块链接行少画分隔线（divider 恒 false）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        '              divider: this.desktopShortcuts,\n              desktopBusySend: this.desktopShortcuts,\n              preferenceRow: true,',
        '              divider: false,\n              desktopBusySend: this.desktopShortcuts,\n              preferenceRow: true,'),
    },
    {
      name: '㉘ 交互块链接行丢 PreferenceRow 变体（preferenceRow: false）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        '              divider: this.desktopShortcuts,\n              desktopBusySend: this.desktopShortcuts,\n              preferenceRow: true,',
        '              divider: this.desktopShortcuts,\n              desktopBusySend: this.desktopShortcuts,\n              preferenceRow: false,'),
    },
    {
      name: '㉙ 交互块链接行丢实时语言（locale 固定 zh）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        '              preferenceRow: true,\n              locale: this.settingsLocale(),\n              sourceOwner: this.linkSourceOwner(),',
        "              preferenceRow: true,\n              locale: 'zh',\n              sourceOwner: this.linkSourceOwner(),"),
    },
    {
      name: '㉚ 交互分组挪到显示分组之前（WebUI display 20 < interaction 30）',
      fileKey: 'settingsGeneral',
      mutate: (text) => text.replace(
        "          this.chatPreferenceRow('ui-chat.performanceUsage')\n          // 交互与快捷键属 WebUI 的交互分组（order 30）：链接打开方式（order 10）与快捷键行（order 20）同卡。\n          this.interactionBlock()",
        "          // 交互与快捷键属 WebUI 的交互分组（order 30）：链接打开方式（order 10）与快捷键行（order 20）同卡。\n          this.interactionBlock()\n          this.chatPreferenceRow('ui-chat.performanceUsage')"),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-settings-chat-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetRel = FILES[mutant.fileKey];
      const targetAbs = join(dir, targetRel);
      const original = readFileSync(targetAbs, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const problems = judge(dir);
      const red = problems.length > 0;
      if (red) {
        console.log(`  ✅ ${mutant.name} ⇒ 判红（${problems.length} 处）`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ 未判红（变异没被任何断言抓住）`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红。');
    process.exitCode = 0;
  } else {
    console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
    process.exitCode = 3;
  }
}

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);

if (runSelfTest) {
  selfTest(root);
} else {
  console.log('# ui-chat 设置组五键渲染 + 交互分组门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：五个键都有渲染路径，显示/交互组标题与卡片壳齐全，顺序符合 WebUI 注册。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按 WebUI `dsh-client-ui-chat/src/client/apply.ts`、`dsh-client-ui-shortcuts/src/client/index.ts` 与 settings-general 的注册顺序/分组改回。');
    process.exitCode = 1;
  }
}