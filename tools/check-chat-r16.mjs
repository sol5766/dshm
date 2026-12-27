#!/usr/bin/env node
/**
 * 第 16 轮任务 1：聊天 / 转录 / 过程 / 控件 R15 修复门禁（R16-chat）。
 *
 * 覆盖：
 *  A. a11y F9：空白会话页头隐藏整棵子树（accessibilityLevel no-hide-descendants）。
 *  B. 视觉 V15-06 / 深色 D15-07/D15-10：会话运行点与输入卡拖入描边取 desktop_state_business_primary；
 *     ChatRunningStatus / CompactionRow / ContextMessageRow / TurnOutline / SkillToolRow 发丝线取
 *     desktop_hairline_l2，不再用 sys.color.brand / sys.color.comp_divider。
 *  C. 性能 F-04/F-05/F-06：ConversationPane / ActionCardPane 不再 getPreferencesSync（走 DesktopPreferencesCache）；
 *     nodeSeatRects 休眠期（三槽全关）在 writeNodeLaneRect 写入阈值后惰性裁剪；
 *     TranscriptPresentation 稳定前缀切片复用 + userInputIndices 复用 + hasFilterableArtifacts 标记，
 *     Pane 无 artifacts 行时直接复用 rows 引用不再整表 filter。
 *  D. 本地化 LOC15-04/05/06：DesktopCommands 展示字段无中文（中文仅作输入 alias）；
 *     DesktopSubagents / DesktopTeam / DesktopWorkflowPane 8 语言表（en 输出无中文）；
 *     DesktopDraftSendCoordinator 哨兵码纯 ASCII（展示走 desktop_draft_notice_* 资源）；
 *     ConversationPane 引用分隔符按会话语言、WorkflowPane 接收 sessionLocale。
 *
 * 用法：node tools/check-chat-r16.mjs [--self-test]
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体未判红 / 锚点漂移。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { checkCommandIdentity } from './lib/qa-command-identity.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const TARGETS = {
  pane: D + 'DesktopConversationPane.ets',
  presentation: D + 'DesktopTranscriptPresentation.ets',
  actionCardPane: D + 'DesktopActionCardPane.ets',
  chatRunning: D + 'DesktopChatRunningStatus.ets',
  compaction: D + 'DesktopCompactionRow.ets',
  contextRow: D + 'DesktopContextMessageRow.ets',
  skillRow: D + 'DesktopSkillToolRow.ets',
  outline: D + 'DesktopTurnOutline.ets',
  outlineModel: D + 'DesktopTurnOutlineModel.ets',
  commands: D + 'DesktopCommands.ets',
  subagents: D + 'DesktopSubagents.ets',
  team: D + 'DesktopTeam.ets',
  workflow: D + 'DesktopWorkflowPane.ets',
  draftSend: D + 'DesktopDraftSendCoordinator.ets'
};

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];
const norm = (text) => text.replace(/\r\n/g, '\n');

export function load() {
  const out = {};
  for (const [key, rel] of Object.entries(TARGETS)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return out;
}

function slice(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = endAnchor === undefined ? text.length : text.indexOf(endAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

function stringLiterals(line) {
  const out = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(line)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

function assetCode(text) {
  return text.split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .map((line) => line.replace(/\s\/\/.*$/, ''))
    .join('\n');
}

function loadModule(text, names) {
  const cleaned = text.split('\n').filter((line) => !/^\s*import\b/.test(line)).join('\n')
    .replace(/^export\s+/gm, '');
  const code = stripTypeScriptTypes(cleaned) + '\n;({' + names.join(',') + '})';
  return runInNewContext(code, {
    getArray: (o, k) => (o && Array.isArray(o[k]) ? o[k] : undefined),
    getBoolean: (o, k) => (o && typeof o[k] === 'boolean' ? o[k] : undefined),
    getNumber: (o, k) => (o && typeof o[k] === 'number' ? o[k] : undefined),
    getString: (o, k) => (o && typeof o[k] === 'string' ? o[k] : undefined),
    getRecord: (o, k) => (o && o[k] !== null && typeof o[k] === 'object' ? o[k] : undefined)
  });
}

export function judge(src) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };

  for (const [key, rel] of Object.entries(TARGETS)) {
    if (!src[key]) bad('SRC', `缺少受检文件 ${rel}`);
  }

  // ---- A. a11y F9 空白会话页头隐藏子树 ----
  {
    const t = src.pane;
    const header = slice(t, 'private HeaderTitle', 'private ');
    const marker = ".tabIndex(this.blankHeaderChrome() ? -1 : 0).focusOnTouch(false)";
    const idx = t.indexOf(marker);
    const around = idx >= 0 ? t.slice(idx, idx + 260) : '';
    need('A', idx >= 0 && around.includes(".accessibilityLevel(this.blankHeaderChrome() ? 'no-hide-descendants' : 'auto')"),
      '空白会话页头标题未按 blankHeaderChrome 设置 accessibilityLevel no-hide-descendants（R15 F9）');
    void header;
  }

  // ---- B. 视觉 / 深色 ----
  {
    const t = src.pane;
    need('B', t.includes("Circle().width(6).height(6).fill($r('app.color.desktop_state_business_primary'))"),
      '会话运行点仍非 desktop_state_business_primary（R15 V15-06）');
    need('B', t.includes("color: this.attachmentOver ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l2')"),
      '输入卡拖入描边仍非 desktop_state_business_primary（R15 D15-10）');
    need('B', !t.includes("$r('sys.color.brand')"), 'DesktopConversationPane 仍使用 sys.color.brand');
    need('B', src.chatRunning.includes(".color($r('app.color.desktop_hairline_l2'))") && !src.chatRunning.includes('comp_divider'),
      'DesktopChatRunningStatus 发丝线未取 desktop_hairline_l2（R15 D15-07）');
    need('B', src.compaction.includes(".borderColor($r('app.color.desktop_hairline_l1'))") && !src.compaction.includes('comp_divider'),
      'DesktopCompactionRow 发丝线未取 desktop_hairline_l1（R55-2 B-02，WebUI CommandStatusRow.module.css:38-45 border-l1）');
    need('B', src.contextRow.includes("Divider().color($r('app.color.desktop_hairline_l2'))") && !src.contextRow.includes('comp_divider'),
      'DesktopContextMessageRow 发丝线未取 desktop_hairline_l2（R15 D15-07）');
    need('B', src.skillRow.includes("border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })") &&
      !src.skillRow.includes('comp_divider'), 'DesktopSkillToolRow 发丝线未取 desktop_hairline_l2（R15 D15-07）');
    need('B', src.outline.includes("$r('app.color.desktop_hairline_l4')") &&
      !src.outline.includes("$r('app.color.desktop_hairline_l2')") &&
      !src.outline.includes('comp_divider'),
      'DesktopTurnOutline 默认标记须取 desktop_hairline_l4（WebUI TurnNavigator.module.css .mark::before border-l4；R15 D15-07 修正）');
    need('B', src.outline.includes('@State private focusTurn: number = -1;') &&
      src.outline.includes('this.focusTurn === row.turn') &&
      src.outline.includes("$r('app.color.desktop_state_business_primary')") &&
      src.outline.includes("$r('app.color.desktop_surface_label_primary')") &&
      src.outline.includes("$r('app.color.desktop_surface_label_tertiary')") &&
      !src.outline.includes("$r('sys.color.font_primary')") &&
      !src.outline.includes("$r('sys.color.font_tertiary')") &&
      src.outline.includes('.lineHeight(PREVIEW_PROMPT_LINE)') &&
      src.outline.includes('.lineHeight(Fs.CAPTION * Lh.BODY)') &&
      !/\.lineHeight\(\s*\d/.test(src.outline) &&
      src.outline.includes("$r('app.color.desktop_surface_label_caption')") &&
      src.outline.includes('radius: DESKTOP_PANEL_RADIUS'),
      'DesktopTurnOutline focusTurn 须为 @State（悬停遮盖时焦点态仍刷新），焦点/激活/悬停预览色与预览排版须精确对齐 TurnNavigator.module.css');
    const markerBlock = slice(src.outline, 'private markerUnloaded(', 'private markerLabel(');
    need('B', markerBlock.includes('row.anchorIndex < 0') && !markerBlock.includes('currentItem('),
      'DesktopTurnOutline 标记状态须直接读 row.anchorIndex，不得逐行重复 currentItem 查找');
    try {
      const outlineModel = loadModule(src.outlineModel,
        ['desktopTurnOutlineMarkKey', 'desktopTurnOutlineFocusAfterReload']);
      const row = (turn, anchorIndex, prompt = '') => ({ turn, anchorIndex, prompt });
      const keyUnloaded = outlineModel.desktopTurnOutlineMarkKey(row(7, -1));
      const keyLoaded = outlineModel.desktopTurnOutlineMarkKey(row(7, 3));
      const keyMoved = outlineModel.desktopTurnOutlineMarkKey(row(7, 9));
      const keyOtherTurn = outlineModel.desktopTurnOutlineMarkKey(row(8, 3));
      need('B', keyUnloaded !== keyLoaded && keyLoaded === keyMoved && keyLoaded !== keyOtherTurn,
        'DesktopTurnOutline LazyForEach key 必须随加载态变化、同轮次加载态不变时复用节点');
      const before = [row(1, -1), row(2, 4)];
      const after = [row(1, 0), row(2, 5)];
      need('B', outlineModel.desktopTurnOutlineFocusAfterReload(before, after, 1) === -1 &&
        outlineModel.desktopTurnOutlineFocusAfterReload(before, after, 2) === 2 &&
        outlineModel.desktopTurnOutlineFocusAfterReload([], after, 2) === -1 &&
        outlineModel.desktopTurnOutlineFocusAfterReload(before, [row(2, 4)], 1) === -1,
        'DesktopTurnOutline 数据更新须清除已重建或已移除标记的焦点态，仅保留原节点焦点');
    } catch (error) {
      bad('B', 'DesktopTurnOutline 加载态/失焦行为测试失败：' + (error && error.message ? error.message : String(error)));
    }
    const lazyBlock = slice(src.outline, 'LazyForEach(this.marks');
    const reloadBlock = slice(src.outline, 'private turnRowsChanged(', 'private scheduleRailFollow(');
    need('B', lazyBlock.includes('desktopTurnOutlineMarkKey(row)') &&
      reloadBlock.includes('desktopTurnOutlineFocusAfterReload(previous, next, this.focusTurn)') &&
      reloadBlock.includes('this.currentItem(this.hoverTurn) === undefined'),
      'DesktopTurnOutline 标记 key 与重载失焦清理未接入 LazyForEach/数据更新路径');
  }

  // ---- C. 性能 ----
  {
    const pane = src.pane;
    need('C', !pane.includes('getPreferencesSync'), 'DesktopConversationPane 仍调用 getPreferencesSync（R15 F-04）');
    need('C', pane.includes("desktopPreferences(context, 'dsh_desktop_conversation_view')"),
      'DesktopConversationPane 未改用 DesktopPreferencesCache.desktopPreferences（R15 F-04）');
    need('C', !src.actionCardPane.includes('getPreferencesSync') &&
      src.actionCardPane.includes("import { desktopPreferences } from './DesktopPreferencesCache';") &&
      src.actionCardPane.includes('desktopPreferences(context, PREFS)'),
      'DesktopActionCardPane 仍调用 getPreferencesSync（R15 F-04 同类）');

    const write = slice(pane, 'private writeNodeLaneRect(', 'private shiftNodeLaneRects(');
    need('C', write.includes('if (!this.nodeBeforeEnabled)') &&
      write.includes('this.nodeSeatRects.size > 128 || this.nodeSeatTrimTick >= 64') &&
      write.includes('this.nodeSeatRects.delete(id);') && write.includes('rect.y - dormant'),
      'writeNodeLaneRect 缺少休眠期惰性裁剪（R15 F-05）');
    const scrollShift = slice(pane, 'private shiftNodeLaneRects(', 'private publishNodeLaneRects(');
    const dormantScroll = slice(scrollShift, 'if (!this.nodeCommandEnabled && !this.nodeToolEnabled && !this.nodeBeforeEnabled) {', 'return;');
    need('C', dormantScroll.length > 0 && !dormantScroll.includes('forEach') && !dormantScroll.includes('delete('),
      '遮罩滚动位移休眠分支不得执行 nodeSeatRects 遍历/删除（R15 F-05）');

    const pres = src.presentation;
    need('C', pres.includes('hasFilterableArtifacts: boolean;') &&
      pres.includes('hasFilterableArtifacts: hasFilterableArtifacts') &&
      pres.includes('let hasFilterableArtifacts = refEnd > 0 && previous.hasFilterableArtifacts === true;'),
      'TranscriptPresentation 缺少 hasFilterableArtifacts 标记（R15 F-06）');
    need('C', pres.includes('const stableItems = Math.min(refEnd, firstAffectedItem);') &&
      pres.includes('const rows: DesktopTranscriptRow[] = previous.rows.slice(0, stableRowEnd);') &&
      pres.includes('const owners: number[] = previous.owners.slice(0, firstAffectedItem);') &&
      pres.includes('const itemRowEnd: number[] = previous.itemRowEnd.slice(0, firstAffectedItem);'),
      'TranscriptPresentation 稳定前缀未用切片复用（R15 F-06）');
    need('C', pres.includes('const turnFirstItem: number[] = previous.turnFirstItem.slice(0, firstAffectedTurnIndex);') &&
      pres.includes('const turnLastItem: number[] = previous.turnLastItem.slice(0, firstAffectedTurnIndex);'),
      'TranscriptPresentation 轮次首末项前缀未切片复用（R15 F-06）');
    need('C', pres.includes('userInputIndices = previous.userInputIndices;') &&
      pres.includes('if (!(turnsIdentical && inputsUnchanged && startedUnchanged))'),
      'TranscriptPresentation 未复用未变化的 userInputIndices / lastInput 计算（R15 F-06）');
    need('C', pane.includes('projectedState?.hasFilterableArtifacts !== true ? projected :') &&
      !pane.includes('const rows = this.developerTools ? projected : projected.filter('),
      'Pane 仍每次整表 filter artifacts 行（R15 F-06）');
  }

  // ---- D. 本地化 ----
  {
    const commands = assetCode(src.commands);
    const shown = /\b(?:command\.)?(?:label|description)\s*[:=]\s*('(?:[^'\\]|\\.)*')/g;
    let shownMatch;
    let shownChinese = '';
    while ((shownMatch = shown.exec(commands)) !== null) {
      if (CJK.test(shownMatch[1])) { shownChinese = shownMatch[1]; break; }
    }
    need('D', shownChinese === '',
      `DesktopCommands 展示字段仍硬编码中文：${shownChinese}（R15 LOC15-04）`);
    need('D', commands.includes("command.alias = '目标'") && commands.includes("alias: '文件'"),
      'DesktopCommands 中文输入别名被误删（应仅保留 alias 作输入匹配）');
    try {
      const identity = checkCommandIdentity(ROOT);
      if (Array.isArray(identity) && identity.length > 0) {
        bad('D', 'DesktopCommands 命令身份核对失败：' + identity.join('；'));
      } else if (typeof identity === 'string' && identity.length > 0) {
        bad('D', 'DesktopCommands 命令身份核对失败：' + identity);
      } else if (identity === false) {
        bad('D', 'DesktopCommands 命令身份核对失败');
      }
    } catch (error) {
      bad('D', 'DesktopCommands 命令身份核对失败：' + (error && error.message ? error.message : String(error)));
    }

    const draft = assetCode(src.draftSend);
    need('D', !CJK.test(draft), 'DesktopDraftSendCoordinator 仍含中文文案/标点（R15 LOC15-06）');
    need('D', draft.includes("export const DESKTOP_DRAFT_SEND_WAITING: string = 'draft-send-waiting';") &&
      draft.includes("export const DESKTOP_DRAFT_SEND_UNCONFIRMED: string = 'draft-send-unconfirmed';") &&
      draft.includes("export const DESKTOP_DRAFT_SEND_RESTORED: string = 'draft-send-restored';"),
      'DesktopDraftSendCoordinator 哨兵码应为稳定 ASCII 值（展示由 desktop_draft_notice_* 资源承担）');

    // DesktopSubagents 8 语言 + 动态 en/ja 输出无中文
    for (const locale of LOCALES) {
      need('D', src.subagents.includes(`'${locale}': { approx:`), `DesktopSubagents 时长表缺 ${locale}`);
      need('D', src.subagents.includes(`'${locale}': { continuable:`), `DesktopSubagents 模式表缺 ${locale}`);
      need('D', src.team.includes(`'${locale}': { completed:`), `DesktopTeam 进度表缺 ${locale}`);
      need('D', src.workflow.includes(`'${locale}': { running:`), `DesktopWorkflowPane 状态汇总表缺 ${locale}`);
    }
    try {
      const sub = loadModule(src.subagents, ['desktopSubagentDurationLabel', 'desktopSubagentModeLabel']);
      const rows = [
        { settledMs: 5000, status: 'completed' },
        { settledMs: 90061000, status: 'completed' },
        { settledMs: 400 * 86400000, status: 'completed' },
        { settledMs: 40 * 86400000, status: 'completed' },
        { settledMs: 3 * 3600000 + 5000, status: 'completed' }
      ];
      for (const locale of LOCALES) {
        for (const row of rows) {
          for (const exact of [false, true]) {
            const label = sub.desktopSubagentDurationLabel(row, 0, exact, locale);
            need('D', label.length > 0, `DesktopSubagents 时长在 ${locale} 下返回空`);
            if (locale !== 'zh' && locale !== 'ja') {
              need('D', !CJK.test(label), `DesktopSubagents 时长 ${locale} 输出含中文：${label}`);
            }
          }
        }
        for (const mode of ['continuable', 'one-shot', 'external', 'unknown']) {
          const label = sub.desktopSubagentModeLabel(mode, locale);
          need('D', label.length > 0, `DesktopSubagents 模式在 ${locale} 下返回空`);
          if (locale !== 'zh' && locale !== 'ja') {
            need('D', !CJK.test(label), `DesktopSubagents 模式 ${locale} 输出含中文：${label}`);
          }
        }
      }
      need('D', sub.desktopSubagentModeLabel('continuable', 'en') === 'Continuable' &&
        sub.desktopSubagentModeLabel('unknown', 'en') === 'Unknown mode',
        'DesktopSubagents 英文模式标签不符合预期');
      need('D', sub.desktopSubagentDurationLabel(rows[0], 0, false, 'zh') === '5秒' &&
        sub.desktopSubagentDurationLabel(rows[0], 0, false, 'en') === '5s',
        'DesktopSubagents 默认/英文时长输出偏离预期（zh 应保持 5秒）');
    } catch (error) {
      bad('D', 'DesktopSubagents 动态求值失败：' + (error && error.message ? error.message : String(error)));
    }
    try {
      const team = loadModule(src.team, ['desktopReadTeam', 'DesktopTeamState']);
      const raw = { enabled: true, tasks: [
        { id: 'a', status: 'completed' }, { id: 'b', status: 'in_progress' }, { id: 'c', status: 'pending' }
      ] };
      for (const locale of LOCALES) {
        const view = team.desktopReadTeam(raw, locale);
        need('D', view !== undefined && view.progress.length > 0, `DesktopTeam ${locale} 进度为空`);
        if (locale !== 'zh' && locale !== 'ja') {
          need('D', view !== undefined && !CJK.test(view.progress), `DesktopTeam ${locale} 进度含中文：${view && view.progress}`);
        }
      }
      need('D', team.desktopReadTeam(raw, 'en').progress === '1 completed · 1 in progress · 1 pending',
        'DesktopTeam 英文进度格式偏离预期');
      need('D', team.desktopReadTeam(raw).progress === '1 已完成 · 1 进行中 · 1 待处理',
        'DesktopTeam 默认进度应保持中文（兼容旧调用）');
      const state = new team.DesktopTeamState();
      state.observe({ agentTeam: raw }, 1, 'en');
      need('D', state.view !== undefined && state.view.progress === '1 completed · 1 in progress · 1 pending',
        'DesktopTeamState.observe 未透传 locale');
    } catch (error) {
      bad('D', 'DesktopTeam 动态求值失败：' + (error && error.message ? error.message : String(error)));
    }

    const phaseSummary = slice(src.workflow, 'private phaseSummary(', '@Builder');
    need('D', phaseSummary.includes('workflowSummaryCopy(this.locale)') &&
      phaseSummary.includes('copy.running +') && phaseSummary.includes('copy.completed +') &&
      !stringLiterals(phaseSummary).some((value) => CJK.test(value)),
      'DesktopWorkflowPane.phaseSummary 仍硬编码中文（R15 LOC15-05）');
    need('D', src.workflow.includes("@Prop locale: string = 'en';"),
      'DesktopWorkflowPane 缺少 locale 属性');
    need('D', src.pane.includes('locale: this.sessionLocale, summaries: this.sessionSummaries,'),
      'ConversationPane 未向 DesktopWorkflowPane 传入 sessionLocale');
    need('D', src.pane.includes("const separator = this.sessionLocale === 'zh' || this.sessionLocale === 'ja' ? '、' : ', ';") &&
      src.pane.includes('.join(separator)'),
      'ConversationPane 引用标签分隔符仍固定全角顿号（R15 本地化）');
  }

  // ---- E. R272/R199 运行状态扫光：上游 CSS 105° 投影 + 48 子步节奏 + 滑动裁剪 ----
  {
    const running = src.chatRunning;
    const stopBlock = slice(running, 'private stopShimmer(', 'private syncShimmer(');
    const disappear = slice(running, 'aboutToDisappear(): void {', 'onWillApplyTheme');
    const options = slice(running, 'const options: AnimatorOptions', 'const animator =');
    const buildShader = slice(running, 'private buildHighlightShader(', 'private readMotionSetting(');
    const overlayGate = slice(running, 'private shimmerOverlayActive(', 'private buildShimmerClip(');
    const clipBuilder = slice(running, 'private buildShimmerClip(', 'private buildHighlightShader(');
    const baseLabel = slice(running, "Text(this.label()).key('desktopChatRunningLabel')",
      'if (this.shimmerOverlayActive())');
    const overlay = slice(running, "Text(this.label()).key('desktopChatRunningShimmerLabel')",
      '.accessibilityGroup(true)');
    need('E', running.includes('SHIMMER_STEPS: number = 48') &&
      running.includes('SHIMMER_TRAVEL_STEPS: number = 24') &&
      running.includes('SHIMMER_DURATION: number = 1500') &&
      running.includes('SHIMMER_DELAY: number = 300') &&
      running.includes('SHIMMER_TRAVEL_MS: number = 1000') &&
      running.includes('SHIMMER_ANGLE_DEG: number = 105'),
      'DesktopChatRunningStatus 扫光参数偏离上游 TextShimmer.module.css（48 子步 / 前 1000ms / 余 500ms 静态 / 1500ms / 300ms / 105°）');
    need('E', options.includes("iterations: -1") && options.includes("easing: 'linear'") &&
      options.includes("fill: 'none'") && options.includes('duration: SHIMMER_DURATION') &&
      options.includes('delay: SHIMMER_DELAY'),
      'DesktopChatRunningStatus 扫光 AnimatorOptions 偏离上游（线性 / 无限循环 / fill none / 1500ms / 延迟 300ms）');
    need('E', buildShader.includes('angle: SHIMMER_ANGLE_DEG'),
      'DesktopChatRunningStatus 扫光渐变角度偏离上游 105deg');
    const palette = slice(running, 'private ensurePalette(', 'private ensureMotionListener(');
    need('E', running.includes("desktop_chat_running_label") &&
      running.includes("desktop_chat_running_shimmer") &&
      running.includes('0xFF243D80') && running.includes('FALLBACK_RUNNING_SHIMMER') &&
      palette.includes("this.resolvePaletteColor($r('app.color.desktop_chat_running_shimmer'),") &&
      palette.includes('FALLBACK_RUNNING_SHIMMER') &&
      palette.includes('this.runningHighlight = highlight;') &&
      !running.includes('runningInk') && !running.includes('FALLBACK_RUNNING_INK') &&
      !running.includes("resolvePaletteColor($r('app.color.desktop_chat_running_label')"),
      'DesktopChatRunningStatus 基色应直引资源，仅保留上层高光令牌解析/兜底（不得保留 runningInk 冗余链）');
    need('E', stopBlock.includes('animator.cancel()') && stopBlock.includes('animator.onFrame = (_: number)'),
      'DesktopChatRunningStatus stopShimmer 未取消动画帧并清空回调（动画帧泄漏）');
    need('E', disappear.includes('this.stopClock();') && disappear.includes('this.stopShimmer();') &&
      disappear.includes('this.releaseMotionListener();'),
      'DesktopChatRunningStatus aboutToDisappear 未清理时钟 / 扫光动画 / 动效监听');
    need('E', running.includes('accessibility.onAnimationReduceStateChange(this.motionChanged)') &&
      running.includes('accessibility.offAnimationReduceStateChange(this.motionChanged)'),
      'DesktopChatRunningStatus 动效减弱监听未注册/未释放');
    need('E', running.includes('.onVisibleAreaChange([0]'),
      'DesktopChatRunningStatus 扫光缺少可见区闸门（隐藏时未停动画）');
    need('E', running.includes('private refreshShimmerAppearance(): void') &&
      running.includes('if (this.mounted) { this.refreshShimmerAppearance(); }'),
      'DesktopChatRunningStatus 切主题后未重读扫光配色');
    need('E', running.includes('this.getUIContext().createAnimator(options)') &&
      running.includes('if (this.animator !== animator) { return; }'),
      'DesktopChatRunningStatus 扫光动画帧缺少归属校验（旧动画回调泄漏）');
    need('E', running.includes("import { RectShape } from '@kit.ArkUI';"),
      'DesktopChatRunningStatus 未从 @kit.ArkUI 引入本机 SDK 的 RectShape');
    need('E', running.includes('private labelHeight: number = 0;') &&
      baseLabel.includes('const width = Number(current.width);') &&
      baseLabel.includes('const height = Number(current.height);') &&
      baseLabel.includes('this.labelWidth = width;') &&
      baseLabel.includes('this.labelHeight = height;'),
      'DesktopChatRunningStatus 未测量真实标签宽高（onAreaChange 需同时取 width/height）');
    need('E', running.includes('private labelHeight: number = 0;') &&
      baseLabel.includes(".fontColor($r('app.color.desktop_chat_running_label'))") &&
      baseLabel.includes('.maxLines(1)') &&
      !baseLabel.includes('.shaderStyle(') && !baseLabel.includes('.clipShape(') &&
      !baseLabel.includes('.opacity(0)'),
      'DesktopChatRunningStatus 底层 Text 应常驻基色/无障碍，不得挂整盒着色或裁剪（会裁掉底字）');
    need('E', running.includes('.accessibilityGroup(true)') &&
      running.includes(".accessibilityText($r('app.string.desktop_chat_running'))") &&
      (running.match(/\.onAreaChange\(/g) ?? []).length === 1 &&
      (running.match(/\.onVisibleAreaChange\(/g) ?? []).length === 1,
      'DesktopChatRunningStatus 无障碍分组/文案丢失，或出现额外尺寸/可见区监听（同步尺寸写循环/事件重建）');
    need('E', running.includes('if (this.shimmerOverlayActive()) {') &&
      running.indexOf("key('desktopChatRunningShimmerLabel')") > running.indexOf("key('desktopChatRunningLabel')") &&
      overlay.includes('Text(this.label())') &&
      overlay.includes('.fontSize(this.bodySize - 2)') && overlay.includes('.lineHeight(this.bodySize + 8)') &&
      overlay.includes('.fontFamily(this.textFamily)') && overlay.includes('.maxLines(1)'),
      'DesktopChatRunningStatus 扫光装饰 Text 未在底层之上叠加且未复用同文案/字体/行高');
    need('E', overlay.includes('.width(this.labelWidth).height(this.labelHeight)') &&
      !overlay.includes(".width('100%')") && !overlay.includes('.width(100%)') &&
      !overlay.includes(".height('100%')") && !overlay.includes('.height(100%)'),
      'DesktopChatRunningStatus 装饰 Text 尺寸未锁定实测 W/H（禁止无约束 100% overlay）');
    need('E', (running.match(/\.shaderStyle\(/g) ?? []).length === 1 &&
      overlay.includes('.shaderStyle(this.buildHighlightShader())') &&
      buildShader.includes('angle: SHIMMER_ANGLE_DEG') &&
      buildShader.includes('desktopChatRunningShimmerShift(band, width, height)') &&
      buildShader.includes('const stop = edge + shift;') &&
      buildShader.includes('shimmerHighlightColor(highlight, shimmerIntensity(position - shift))') &&
      !buildShader.includes('band + width * edge') && !buildShader.includes('shimmerIntensity(position + shift)'),
      'DesktopChatRunningStatus 上层 105° shader 未只输出固定高光色+ramp alpha（停靠点投影或采样错误）');
    need('E', overlay.includes('.clipShape(this.buildShimmerClip())') &&
      clipBuilder.includes('desktopChatRunningShimmerWindow(this.sweepStart(this.labelWidth), this.labelWidth)') &&
      clipBuilder.includes('new RectShape({ width: bounds.width, height: this.labelHeight })') &&
      clipBuilder.includes('.offset({ x: bounds.left, y: 0 })') &&
      (running.match(/\.clipShape\(/g) ?? []).length === 1,
      'DesktopChatRunningStatus 装饰 Text 未用 RectShape clipShape 按实测 W/H 独立裁剪滑动窗（底层基字不可被裁）');
    need('E', overlay.includes('.hitTestBehavior(HitTestMode.None)') &&
      overlay.includes(".accessibilityLevel('no')") &&
      !overlay.includes('.onAreaChange(') && !overlay.includes('.onVisibleAreaChange('),
      'DesktopChatRunningStatus 装饰 Text 未设被动命中/读屏隐藏，或挂了额外尺寸/可见区事件');
    need('E', overlayGate.includes('this.holding') && overlayGate.includes('!this.visible') &&
      overlayGate.includes('this.reducedMotion') && overlayGate.includes('this.reduceMotion') &&
      overlayGate.includes('this.systemReduceMotion') && overlayGate.includes('this.shimmerStep < 0') &&
      overlayGate.includes('!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0') &&
      overlayGate.includes('desktopChatRunningShimmerWindow(this.sweepStart(width), width).width > 0'),
      'DesktopChatRunningStatus 装饰 Text 未仅在可见有效扫光阶段挂载（延迟/尾段/减弱动效/holding/离屏/非法尺寸须无额外 Text）');
    need('E', running.includes('const visibleStep = desktopChatRunningShimmerStep(progress);') &&
      running.includes('return desktopChatRunningShimmerBand(this.shimmerStep, width);'),
      'DesktopChatRunningStatus 扫光时间线未走 CSS 前 1000ms 48 子步 + 余 500ms 静态节奏');
    const stateLine = (name) => new RegExp(`^\\s*@State private ${name}:`, 'm');
    need('E', stateLine('visible').test(running) && stateLine('labelWidth').test(running) &&
      stateLine('labelHeight').test(running) &&
      !/^\s*private visible: boolean = false;$/m.test(running) &&
      !/^\s*private labelWidth: number = 0;$/m.test(running) &&
      !/^\s*private labelHeight: number = 0;$/m.test(running) &&
      running.includes('this.visible = visible && ratio > 0;'),
      'DesktopChatRunningStatus 可见性/标签宽高须为 @State，变更才能触发 overlay 刷新（R272 响应式回归）');
    const gateHead = overlayGate.indexOf('if (this.holding || !this.visible ||');
    const beforeGate = gateHead > 0 ? overlayGate.slice(0, gateHead) : '';
    need('E', gateHead > 0 &&
      beforeGate.includes('const width: number = this.labelWidth;') &&
      beforeGate.includes('const height: number = this.labelHeight;'),
      'DesktopChatRunningStatus shimmerOverlayActive 须在条件短路前显式读取 @State 宽高（ArkUI 依赖收集）');
    need('E', !/\b(?:qaFixedPhase|fixedPhase|shimmerPhase|phaseOverride|shimmerOverride|shimmerStepOverride|shimmerBypass|bypassShimmer)\b/.test(running) &&
      !/@(?:State|Prop|Link|Provide|Consume)\s+(?:private\s+)?(?:qa|QA|Qa)[A-Z]\w*/.test(running),
      'DesktopChatRunningStatus 正式源不得混入 QA 固定相位 prop/描述/旁路');
    try {
      const pure = running.slice(0, running.indexOf('@Component'));
      const shimmer = loadModule(pure, ['desktopChatRunningShimmerLength', 'desktopChatRunningShimmerShift',
        'desktopChatRunningShimmerStep', 'desktopChatRunningShimmerBand', 'desktopChatRunningShimmerWindow',
        'shimmerHighlightColor']);
      const rad = 105 * Math.PI / 180;
      const sin105 = Math.sin(rad);
      const cosAbs = Math.abs(Math.cos(rad));
      const configs = [[278, 42, 279.3978], [420, 60, 421.2180], [278, 28, 275.7743],
        [278, 22, 274.2214], [120, 22, 121.6051], [180, 14, 177.4901]];
      for (const [w, h, expected] of configs) {
        const length = shimmer.desktopChatRunningShimmerLength(w, h);
        need('E', Math.abs(length - expected) < 0.0002 &&
          Math.abs(length - (w * sin105 + h * cosAbs)) < 1e-9,
          `DesktopChatRunningStatus 渐变线长 L(${w}x${h})=${length} 偏离证据/公式 ${expected}`);
      }
      const W = 278;
      const H = 42;
      const L = shimmer.desktopChatRunningShimmerLength(W, H);
      for (const j of [0, 1, 12, 24, 36, 47]) {
        const band = shimmer.desktopChatRunningShimmerBand(j, W);
        need('E', Math.abs(band - W * (j / 24 - 1)) < 1e-9,
          `DesktopChatRunningStatus 子步 ${j} 的 band=${band} 未按 CSS W·(j/24-1) 排布（48 子步 / 步长 W/24）`);
        const shift = shimmer.desktopChatRunningShimmerShift(band, W, H);
        const projectedCenter = W / 2 + shift * (L / sin105);
        need('E', Math.abs(projectedCenter - (W / 2 + band)) < 1e-9,
          `DesktopChatRunningStatus band=${band} 投影中心偏移 ${projectedCenter - (W / 2 + band)}px`);
      }
      const shiftDegenerate = shimmer.desktopChatRunningShimmerShift(100, W, 0);
      const shiftWithHeight = shimmer.desktopChatRunningShimmerShift(100, W, H);
      need('E', Math.abs(shiftDegenerate - 100 / W) < 1e-12 &&
        Math.abs(shiftWithHeight - 100 / W) > 0.01,
        'DesktopChatRunningStatus 停靠点投影未使用真实标签高度 H');
      need('E', shimmer.desktopChatRunningShimmerStep(0) === 0 &&
        shimmer.desktopChatRunningShimmerStep(999.999 / 1500) === 47 &&
        shimmer.desktopChatRunningShimmerStep(500 / 1500) === 24 &&
        shimmer.desktopChatRunningShimmerStep(1000 / 1500) === -1 &&
        shimmer.desktopChatRunningShimmerStep(0.8) === -1 &&
        shimmer.desktopChatRunningShimmerStep(1) === -1,
        'DesktopChatRunningStatus 扫光进度未映射为前 1000ms 48 子步 / 余 500ms 静态不可见');
      for (let j = 0; j < 48; j += 1) {
        const centerProgress = ((j + 0.5) * (1000 / 48)) / 1500;
        need('E', shimmer.desktopChatRunningShimmerStep(centerProgress) === j,
          `DesktopChatRunningStatus 第 ${j} 个 CSS 子步中心进度映射错误`);
      }
      // R272 滑动裁剪窗：j=0/1/24/47 对照 x0=max(0,band)、x1=min(W,W+band)。
      for (const j of [0, 1, 24, 47]) {
        const band = shimmer.desktopChatRunningShimmerBand(j, W);
        const win = shimmer.desktopChatRunningShimmerWindow(band, W);
        const left = Math.max(0, band);
        const right = Math.min(W, W + band);
        const expectedWidth = right > left ? right - left : 0;
        need('E', Math.abs(win.left - (expectedWidth > 0 ? left : 0)) < 1e-9 &&
          Math.abs(win.width - expectedWidth) < 1e-9,
          `DesktopChatRunningStatus 第 ${j} 子步裁剪窗 [${win.left},${win.left + win.width}] 未按 x0=max(0,band), x1=min(W,W+band) 收敛`);
        need('E', win.left >= 0 && win.width >= 0 && win.left + win.width <= W + 1e-9,
          `DesktopChatRunningStatus 第 ${j} 子步裁剪窗越出标签 [0,W]`);
      }
      const win0 = shimmer.desktopChatRunningShimmerWindow(shimmer.desktopChatRunningShimmerBand(0, W), W);
      const win1 = shimmer.desktopChatRunningShimmerWindow(shimmer.desktopChatRunningShimmerBand(1, W), W);
      const win24 = shimmer.desktopChatRunningShimmerWindow(shimmer.desktopChatRunningShimmerBand(24, W), W);
      const win47 = shimmer.desktopChatRunningShimmerWindow(shimmer.desktopChatRunningShimmerBand(47, W), W);
      need('E', win0.width === 0 && Math.abs(win1.left) < 1e-9 &&
        Math.abs(win1.width - W / 24) < 1e-9 && Math.abs(win24.left) < 1e-9 &&
        Math.abs(win24.width - W) < 1e-9 && Math.abs(win47.left - W * 23 / 24) < 1e-9 &&
        Math.abs(win47.width - W / 24) < 1e-9,
        'DesktopChatRunningStatus 裁剪窗在 j=0/1/24/47 应依次为空 / 左侧 W/24 / 整幅 / 右侧 W/24');
      need('E', win0.width < W && win1.width < W && win47.width < W && win1.width > 0 && win47.width > 0,
        'DesktopChatRunningStatus 裁剪窗在首尾子步退化为整盒（旧着色全盒）');
      for (const badWidth of [0, -1, NaN, Infinity, -Infinity]) {
        const win = shimmer.desktopChatRunningShimmerWindow(12, badWidth);
        need('E', win.left === 0 && win.width === 0,
          `DesktopChatRunningStatus 非法宽度 ${String(badWidth)} 未归一为空窗`);
      }
      for (const badBand of [NaN, Infinity, -Infinity, -W, W, -2 * W, 2 * W]) {
        const win = shimmer.desktopChatRunningShimmerWindow(badBand, W);
        need('E', win.left === 0 && win.width === 0,
          `DesktopChatRunningStatus 非法/越界 band ${String(badBand)} 未归一为空窗`);
      }
      need('E', shimmer.shimmerHighlightColor(0xFF243D80, 0) === '#00243d80' &&
        shimmer.shimmerHighlightColor(0xFF243D80, 1) === '#ff243d80' &&
        shimmer.shimmerHighlightColor(0xFF243D80, 0.5) === '#80243d80',
        'DesktopChatRunningStatus 上层 shader 未输出固定高光色 + ramp alpha');
    } catch (error) {
      bad('E', 'DesktopChatRunningStatus 扫光纯函数求值失败：' + (error && error.message ? error.message : String(error)));
    }
    const intervalCount = (running.match(/setInterval\(/g) ?? []).length;
    need('E', intervalCount === 1 && !running.includes('requestAnimationFrame') &&
      !running.includes('setTimeout(') && !running.includes('Canvas(') && !running.includes('OffscreenCanvas'),
      'DesktopChatRunningStatus 扫光不得新增高频定时器/帧回调/Canvas（保持单一 1000ms 时钟，不重新排版）');
  }
  return problems;
}

const MUTANTS = [
  ['B', 'TurnOutline focusTurn 退回普通字段（非 @State）', (s) => ({ ...s, outline: s.outline.replace(
    '@State private focusTurn: number = -1;', 'private focusTurn: number = -1;') })],
  ['B', 'TurnOutline 激活标记退回 sys.font_primary', (s) => ({ ...s, outline: s.outline.replace(
    "$r('app.color.desktop_surface_label_primary')", "$r('sys.color.font_primary')") })],
  ['B', 'TurnOutline 悬停预览标记退回 sys.font_tertiary', (s) => ({ ...s, outline: s.outline.replace(
    "$r('app.color.desktop_surface_label_tertiary')", "$r('sys.color.font_tertiary')") })],
  ['B', 'TurnOutline 标记状态退回逐行 currentItem 查找', (s) => ({ ...s, outline: s.outline.replace(
    'return row.anchorIndex < 0;', 'return (this.currentItem(row.turn)?.anchorIndex ?? row.anchorIndex) < 0;') })],
  ['B', 'TurnOutline LazyForEach key 退回仅 turn', (s) => ({ ...s, outline: s.outline.replace(
    'desktopTurnOutlineMarkKey(row)', 'String(row.turn)') })],
  ['B', 'TurnOutline 标记 key 忽略加载态', (s) => ({ ...s, outlineModel: s.outlineModel.replace(
    "return item.turn + (item.anchorIndex < 0 ? ':unloaded' : ':loaded');", 'return String(item.turn);') })],
  ['B', 'TurnOutline 重载后保留失效焦点', (s) => ({ ...s, outlineModel: s.outlineModel.replace(
    'desktopTurnOutlineMarkKey(before) === desktopTurnOutlineMarkKey(after) ? focusedTurn : -1', 'focusedTurn') })],
  ['B', 'TurnOutline 重载后保留失效悬停', (s) => ({ ...s, outline: s.outline.replace(
    'this.hoverTurn >= 0 && this.currentItem(this.hoverTurn) === undefined', 'false') })],
  ['B', 'TurnOutline 默认标记退回 hairline_l2', (s) => ({ ...s, outline: s.outline.replace(
    "$r('app.color.desktop_hairline_l4')", "$r('app.color.desktop_hairline_l2')") })],
  ['B', 'TurnOutline 焦点标记退回 preview 色', (s) => ({ ...s, outline: s.outline.replace(
    "$r('app.color.desktop_state_business_primary')", "$r('sys.color.font_tertiary')") })],
  ['B', 'TurnOutline 预览正文退回 font_secondary', (s) => ({ ...s, outline: s.outline.replace(
    "$r('app.color.desktop_surface_label_caption')", "$r('sys.color.font_secondary')") })],
  ['B', 'TurnOutline 预览圆角丢失', (s) => ({ ...s, outline: s.outline.replace(
    'radius: DESKTOP_PANEL_RADIUS,', '') })],
  ['B', 'TurnOutline 预览正文行高退回裸值 17', (s) => ({ ...s, outline: s.outline.replace(
    '.lineHeight(Fs.CAPTION * Lh.BODY)', '.lineHeight(17)') })],
  ['B', 'TurnOutline 预览标题行高退回裸值 20', (s) => ({ ...s, outline: s.outline.replace(
    '.lineHeight(PREVIEW_PROMPT_LINE)', '.lineHeight(20)') })],
  ['A', '空白页头标题不隐藏', (s) => ({ ...s, pane: s.pane.replace(
    "            .accessibilityLevel(this.blankHeaderChrome() ? 'no-hide-descendants' : 'auto')\n", '') })],
  ['B', '运行点退回 sys.color.brand', (s) => ({ ...s, pane: s.pane.replace(
    "Circle().width(6).height(6).fill($r('app.color.desktop_state_business_primary'))",
    "Circle().width(6).height(6).fill($r('sys.color.brand'))") })],
  ['B', '拖入描边退回 sys.color.brand', (s) => ({ ...s, pane: s.pane.replace(
    "color: this.attachmentOver ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l2')",
    "color: this.attachmentOver ? $r('sys.color.brand') : $r('app.color.desktop_hairline_l2')") })],
  ['B', 'CompactionRow 退回 comp_divider', (s) => ({ ...s, compaction: s.compaction.replace(
    '.borderColor($r(\'app.color.desktop_hairline_l1\'))', '.borderColor($r(\'sys.color.comp_divider\'))') })],
  ['B', 'SkillToolRow 退回 comp_divider', (s) => ({ ...s, skillRow: s.skillRow.replace(
    "color: $r('app.color.desktop_hairline_l2')", "color: $r('sys.color.comp_divider')") })],
  ['C', 'Pane 退回 getPreferencesSync', (s) => ({ ...s, pane: s.pane.replace(
    "desktopPreferences(context, 'dsh_desktop_conversation_view').getSync(session, false) === true",
    "preferences.getPreferencesSync(context, { name: 'dsh_desktop_conversation_view' }).getSync(session, false) === true") })],
  ['C', 'ActionCardPane 退回 getPreferencesSync', (s) => ({ ...s, actionCardPane: s.actionCardPane.replace(
    'desktopPreferences(context, PREFS)', 'preferences.getPreferencesSync(context, { name: PREFS })') })],
  ['C', '休眠裁剪阈值失效（永不裁剪）', (s) => ({ ...s, pane: s.pane.replace(
    'this.nodeSeatRects.size > 128 || this.nodeSeatTrimTick >= 64', 'this.nodeSeatRects.size > 1000000 && this.nodeSeatTrimTick >= 1000000') })],
  ['C', '滚动位移回调里做裁剪', (s) => ({ ...s, pane: s.pane.replace(
    '    this.nodeDormantShift = (Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0) + offset;',
    '    this.nodeDormantShift = (Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0) + offset;\n    if (this.nodeSeatRects.size > 0) { this.nodeSeatRects.forEach((r: DesktopNodeLaneRect, k: string): void => { if (r.y - this.nodeDormantShift + r.height <= 0) { this.nodeSeatRects.delete(k); } }); }') })],
  ['C', '前缀行退回逐项 push', (s) => ({ ...s, presentation: s.presentation.replace(
    'const rows: DesktopTranscriptRow[] = previous.rows.slice(0, stableRowEnd);',
    'const rows: DesktopTranscriptRow[] = []; for (let i = 0; i < stableRowEnd; i++) { rows.push(previous.rows[i]); }') })],
  ['C', 'Pane 无条件 filter', (s) => ({ ...s, pane: s.pane.replace(
    "const rows = this.developerTools || projectedState?.hasFilterableArtifacts !== true ? projected :",
    'const rows = this.developerTools ? projected :') })],
  ['D', 'Commands label 退回中文', (s) => ({ ...s, commands: s.commands.replace(
    "command.alias = '目标'; command.label = name; command.description = '';",
    "command.alias = '目标'; command.label = '目标'; command.description = '设置或查看长期任务目标';") })],
  ['D', 'Commands 删掉中文输入 alias', (s) => ({ ...s, commands: s.commands.replace(
    "command.alias = '目标';", "command.alias = 'goal';") })],
  ['D', 'DraftSend 退回中文哨兵', (s) => ({ ...s, draftSend: s.draftSend.replace(
    "export const DESKTOP_DRAFT_SEND_WAITING: string = 'draft-send-waiting';",
    "export const DESKTOP_DRAFT_SEND_WAITING: string = '等待连接后发送';") })],
  ['D', 'Subagents 英文模式退回中文', (s) => ({ ...s, subagents: s.subagents.replace(
    "oneShot: 'One-shot', external: 'External task', unknown: 'Unknown mode'",
    "oneShot: '一次性', external: '外部任务', unknown: '模式未知'") })],
  ['D', 'Subagents 缺 ja 模式表', (s) => ({ ...s, subagents: s.subagents.replace(
    "  'ja': { continuable: '継続可能', oneShot: '単発', external: '外部タスク', unknown: 'モード不明' },\n", '') })],
  ['D', 'Team 英文进度混入中文', (s) => ({ ...s, team: s.team.replace(
    "completed: 'completed', active: 'in progress', pending: 'pending'",
    "completed: '已完成', active: 'in progress', pending: 'pending'") })],
  ['D', 'WorkflowPane 退回中文拼接', (s) => ({ ...s, workflow: s.workflow.replace(
    "if (running > 0) { active.push(copy.running + ' ' + running); }",
    "if (running > 0) { active.push('运行中 ' + running); }") })],
  ['D', 'WorkflowPane 未传 locale', (s) => ({ ...s, pane: s.pane.replace(
    'locale: this.sessionLocale, summaries: this.sessionSummaries,', 'summaries: this.sessionSummaries,') })],
  ['D', '分隔符退回顿号', (s) => ({ ...s, pane: s.pane.replace(
    "const separator = this.sessionLocale === 'zh' || this.sessionLocale === 'ja' ? '、' : ', ';",
    "const separator = '、';") })],
  ['E', '扫光去掉 shaderStyle', (s) => ({ ...s, chatRunning: s.chatRunning.replace('.shaderStyle(this.buildHighlightShader())', '') })],
  ['E', '扫光时长偏离上游', (s) => ({ ...s, chatRunning: s.chatRunning.replace('SHIMMER_DURATION: number = 1500', 'SHIMMER_DURATION: number = 1200') })],
  ['E', '扫光延迟清零', (s) => ({ ...s, chatRunning: s.chatRunning.replace('SHIMMER_DELAY: number = 300', 'SHIMMER_DELAY: number = 0') })],
  ['E', 'stopShimmer 不取消动画', (s) => ({ ...s, chatRunning: s.chatRunning.replace('animator.cancel();', '') })],
  ['E', '销毁时不释放动效监听', (s) => ({ ...s, chatRunning: s.chatRunning.replace('this.releaseMotionListener();\n    this.paletteReady = false;', 'this.paletteReady = false;') })],
  ['E', '去掉 offAnimationReduceStateChange', (s) => ({ ...s, chatRunning: s.chatRunning.replace('accessibility.offAnimationReduceStateChange(this.motionChanged);', '') })],
  ['E', '去掉可见区闸门', (s) => ({ ...s, chatRunning: s.chatRunning.replace('.onVisibleAreaChange([0],', '.onVisibleAreaChange([0.5],') })],
  ['E', '去掉主题配色重读', (s) => ({ ...s, chatRunning: s.chatRunning.replace('if (this.mounted) { this.refreshShimmerAppearance(); }', 'if (this.mounted) { }') })],
  ['E', '扫光新增高频定时器', (s) => ({ ...s, chatRunning: s.chatRunning.replace('this.timer = setInterval(', 'this.timer = setInterval((): void => {}, 16); this.timer = setInterval(') })],
  ['E', '去掉动画帧归属校验', (s) => ({ ...s, chatRunning: s.chatRunning.replace('if (this.animator !== animator) { return; }', '') })],
  ['E', '扫光停止位退回归一化宽度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'const shift = desktopChatRunningShimmerShift(band, width, height);', 'const shift = band / width;') })],
  ['E', '扫光忽略标签高度 H', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'return width * SHIMMER_SIN + height * SHIMMER_COS_ABS;', 'return width * SHIMMER_SIN;') })],
  ['E', '扫光行程步长退回 W/16', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'SHIMMER_TRAVEL_STEPS: number = 24', 'SHIMMER_TRAVEL_STEPS: number = 16') })],
  ['E', '扫光余 500ms 未静止不可见', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'if (clamped >= SHIMMER_TRAVEL_MS / SHIMMER_DURATION) { return -1; }',
    'if (clamped >= 2) { return -1; }') })],
  ['E', '扫光未测量标签高度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'this.labelHeight = height;', '') })],
  ['E', '扫光采样点重复叠加 shift', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'shimmerIntensity(position - shift)', 'shimmerIntensity(position + shift)') })],
  ['E', '底层基字仍挂整盒着色', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    ".fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)",
    ".fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1).shaderStyle(this.buildHighlightShader())") })],
  ['E', '底层基字被窗口裁剪', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    ".fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)",
    ".fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1).clipShape(this.buildShimmerClip())") })],
  ['E', '上层退回归整盒裁剪', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '.clipShape(this.buildShimmerClip())',
    '.clipShape(new RectShape({ width: this.labelWidth, height: this.labelHeight }))') })],
  ['E', '裁剪窗退归整盒', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'Math.max(0, band)', '0').replace('Math.min(width, width + band)', 'width') })],
  ['E', '装饰层改无约束 100% 宽度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '.width(this.labelWidth).height(this.labelHeight)', ".width('100%').height(this.labelHeight)") })],
  ['E', '装饰层未被动命中', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '.hitTestBehavior(HitTestMode.None)', '') })],
  ['E', '装饰层未对读屏隐藏', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    "                .hitTestBehavior(HitTestMode.None)\n                .accessibilityLevel('no')",
    '                .hitTestBehavior(HitTestMode.None)') })],
  ['E', '装饰层常驻（离屏/减弱仍渲染）', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'if (this.shimmerOverlayActive()) {', 'if (true) {') })],
  ['E', '装饰层漏 visible 闸门', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'if (this.holding || !this.visible || this.reducedMotion || this.reduceMotion || this.systemReduceMotion ||\n      this.shimmerStep < 0) {',
    'if (this.holding || this.reducedMotion || this.reduceMotion || this.systemReduceMotion ||\n      this.shimmerStep < 0) {') })],
  ['E', '装饰层附加尺寸监听', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '.width(this.labelWidth).height(this.labelHeight)\n                .shaderStyle(this.buildHighlightShader())',
    '.width(this.labelWidth).height(this.labelHeight).onAreaChange((_: Area, __: Area): void => {})\n                .shaderStyle(this.buildHighlightShader())') })],
  ['E', '非法宽度未归一空窗', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'if (!Number.isFinite(width) || !Number.isFinite(band) || width <= 0) { return { left: 0, width: 0 }; }',
    'if (width <= 0) { return { left: 0, width: 0 }; }') })],
  ['E', '上层高光 alpha 退归不透明', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'const alpha = Math.round(255 * shimmerUnit(intensity));', 'const alpha = 255;') })],
  ['E', '标签宽度退回普通字段（非 @State）', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '@State private labelWidth: number = 0;', 'private labelWidth: number = 0;') })],
  ['E', '标签高度退回普通字段（非 @State）', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '@State private labelHeight: number = 0;', 'private labelHeight: number = 0;') })],
  ['E', '可见性退回普通字段（非 @State）', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '@State private visible: boolean = false;', 'private visible: boolean = false;') })],
  ['E', 'overlay 条件短路后才读取 @State 宽高', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '    const width: number = this.labelWidth;\n    const height: number = this.labelHeight;\n    if (this.holding || !this.visible || this.reducedMotion || this.reduceMotion || this.systemReduceMotion ||\n      this.shimmerStep < 0) {\n      return false;\n    }\n    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) { return false; }',
    '    if (this.holding || !this.visible || this.reducedMotion || this.reduceMotion || this.systemReduceMotion ||\n      this.shimmerStep < 0) {\n      return false;\n    }\n    const width: number = this.labelWidth;\n    const height: number = this.labelHeight;\n    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) { return false; }') })],
  ['E', 'overlay 短路前漏读 @State 宽度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '    const width: number = this.labelWidth;\n    const height: number = this.labelHeight;\n    if (this.holding || !this.visible ||',
    '    const width: number = 0;\n    const height: number = this.labelHeight;\n    if (this.holding || !this.visible ||') })],
  ['E', 'overlay 短路前漏读 @State 高度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '    const width: number = this.labelWidth;\n    const height: number = this.labelHeight;\n    if (this.holding || !this.visible ||',
    '    const width: number = this.labelWidth;\n    const height: number = 0;\n    if (this.holding || !this.visible ||') })],
  ['E', '正式源混入 QA 固定相位 prop', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    '  @Prop bodySize: number = 14;', '  @Prop bodySize: number = 14;\n  @Prop qaFixedPhase: number = -1;') })],
  ['E', '扫光未测量标签宽度', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'this.labelWidth = width;', '') })],
  ['E', '可见区回调丢失 visible/ratio 更新', (s) => ({ ...s, chatRunning: s.chatRunning.replace(
    'this.visible = visible && ratio > 0;', 'this.visible = false;') })]
];

export function selfTest(src) {
  const failures = [];
  const original = judge(src);
  if (original.length > 0) { failures.push('基线源码未通过：' + original[0]); }
  for (const [code, name, mutate] of MUTANTS) {
    const mutated = mutate({ ...src });
    const changed = Object.keys(src).some((key) => mutated[key] !== src[key]);
    if (!changed) { failures.push(`变异体未生效（锚点漂移）：${name}`); continue; }
    const result = judge(mutated);
    if (result.length === 0 || !result.some((p) => p.startsWith(`[${code}]`))) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function main() {
  const src = load();
  if (process.argv.includes('--self-test')) {
    const { failures, count } = selfTest(src);
    if (failures.length === 0) {
      console.log(`✓ 自检通过：${count} 个变异体全部判红`);
      return 0;
    }
    for (const failure of failures) console.log('✗ ' + failure);
    console.log(`✗ 自检失败：${failures.length} 项`);
    return 2;
  }
  const problems = judge(src);
  if (problems.length === 0) {
    console.log('✓ 第 16 轮聊天/转录/过程/控件修复门禁通过');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 门禁失败：${problems.length} 项`);
  return 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) { process.exit(main()); }