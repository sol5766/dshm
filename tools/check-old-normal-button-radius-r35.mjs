#!/usr/bin/env node
/**
 * R35-2 门禁：收尾 R34-3 报告遗留的旧 ButtonType.Normal（早于 R33/R34）显式圆角。
 *
 * 背景：R34-3 报告列出受检 80 文件内 27 处 + 面外 10 处“旧 Normal 且缺显式 borderRadius”。
 * R35-2 对其中普通矩形/行内控件补 borderRadius（Radius.M 或小号 Radius.S），
 * 并保留已有显式 border({ radius }) 值、保留真正设计豁免（图标/页签/链接/标尺/行开关）。
 * 本门禁只读源码断言：
 *   FIX      13 处已补 borderRadius 的旧 Normal 必须仍为单一 ButtonType.Normal，且仅有一处
 *            顶层 borderRadius，值等于预期 Radius.M / Radius.S。
 *   PRESERVE 8 处已有显式 `.border({ radius })` 的旧 Normal 必须保留原 radius 值，
 *            不得丢失、改写，也不得重复追加 borderRadius。
 *   EXEMPT   16 处设计豁免（纯图标、图标槽、页签、行开关、标尺格、文本链接）不得被补
 *            type 或新增任何 borderRadius / border radius。
 * 不登记 gates.yml（由 lead 收口）。
 * 用法：node tools/check-old-normal-button-radius-r35.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FIX_ITEMS = [
  { id: 'DesktopSchedulePane:2112', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 2112, anchor: ".key('desktopScheduleSessionPicker')", expect: 'chain:Radius.M', why: '会话选择菜单文本钮（同排 TargetPicker 已 Radius.M）' },
  { id: 'DesktopSchedulePane:2122', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 2122, anchor: ".key('desktopScheduleWorkspacePicker')", expect: 'chain:Radius.M', why: '工作区选择菜单文本钮' },
  { id: 'DesktopSchedulePane:2131', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 2131, anchor: ".key('desktopSchedulePresetPicker')", expect: 'chain:Radius.M', why: '预设选择菜单文本钮' },
  { id: 'PiAiProviderSheet:331', file: 'entry/src/main/ets/view/PiAiProviderSheet.ets', line: 331, anchor: ".key('desktopPiAiProviderAdvanced')", expect: 'chain:Radius.S', why: '高级设置展开钮 h28' },
  { id: 'DesktopConversationPane:4972', file: 'entry/src/main/ets/desktop/DesktopConversationPane.ets', line: 4972, anchor: ".key('desktopTeamCommand-' + row.id)", expect: 'chain:Radius.M', why: '团队命令展开行 h32' },
  { id: 'DesktopModelPicker:341', file: 'entry/src/main/ets/desktop/DesktopModelPicker.ets', line: 341, anchor: ".key(this.pickerKey('back'))", expect: 'chain:Radius.M', why: '模型面板返回钮 h30' },
  { id: 'DesktopPluginsPane:3884', file: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets', line: 3884, anchor: ".key('desktopPluginCatalogUpdate-' + row.id)", expect: 'chain:Radius.S', why: '插件目录更新钮（WebUI outline sm 28 高；r34 已锁 Radius.S）' },
  { id: 'DesktopPluginsPane:4028', file: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets', line: 4028, anchor: ".key('desktopPluginVersionFailureDetails')", expect: 'chain:Radius.M', why: '版本失败详情展开钮（无显式高度）' },
  { id: 'DesktopWorkspace:12625', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 12625, anchor: ".key('desktopSidebarMoreSchedule')", expect: 'chain:Radius.M', why: '侧栏更多菜单日程行 h32' },
  { id: 'DesktopWorkspace:15509', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 15509, anchor: ".key('desktopDockTab-' + index + '-' + tab.id)", expect: 'chain:Radius.S', why: '停靠页签 chip h28（外层 Row Radius 8）' },
  { id: 'DesktopTerminalPane:444', file: 'entry/src/main/ets/desktop/DesktopTerminalPane.ets', line: 444, anchor: ".key('desktopTerminalReplace')", expect: 'chain:Radius.S', why: '新建终端钮 height(compact ? 28 : 36)，紧凑态 ≤28' },
  { id: 'DesktopTodoDock:44', file: 'entry/src/main/ets/desktop/DesktopTodoDock.ets', line: 44, anchor: ".key('desktopTodoToggle')", expect: 'chain:Radius.S', why: '待办面板头部展开钮 h24' },
  { id: 'DesktopWorkspacePicker:393', file: 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets', line: 393, anchor: ".key('desktopWorkspacePickerAdd')", expect: 'chain:Radius.M', why: '工作区选择添加行 h34（rc.4 Menu.module.css .item）' },
];

const PRESERVE_ITEMS = [
  { id: 'DesktopWorkspace:12530', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 12530, anchor: ".key('desktopSidebarNewSession')", expect: 'border:12', why: '新会话入口已有 border({ radius: 12 })' },
  { id: 'DesktopWorkspace:15625', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 15625, anchor: ".key(key).width('100%').constraintSize({ minHeight: 56, maxWidth: 380 })", expect: 'border:20', why: '停靠引导卡已有 border({ radius: 20 })' },
  { id: 'DesktopWorkspace:15669', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 15669, anchor: ".key('desktopDockGuideMore-' + index)", expect: 'border:20', why: '停靠引导“更多工具”卡已有 border({ radius: 20 })' },
  { id: 'DesktopWorkspace:15907', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 15907, anchor: ".key('desktopWorkspaceLandingComposer')", expect: 'border:28', why: '空白页输入卡已有 border({ radius: 28 })' },
  { id: 'DesktopFeedbackDialog:59', file: 'entry/src/main/ets/desktop/DesktopFeedbackDialog.ets', line: 59, anchor: ".key('desktopFeedbackCategory-' + option.id)", expect: 'border:Radius.S', why: '反馈分类 chip 已有 border({ radius: Radius.S })' },
  { id: 'DesktopQuotaNotice:98', file: 'entry/src/main/ets/desktop/DesktopQuotaNotice.ets', line: 98, anchor: ".key('desktopAccountQuotaCancel')", expect: 'border:Radius.M', why: '额度弹窗取消钮已有 border({ radius: Radius.M })' },
  { id: 'DesktopTerminalChrome:314', file: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets', line: 314, anchor: ".key('desktopTerminalGuideRetry')", expect: 'border:6', why: '终端引导重试钮已有 border({ radius: 6 })' },
  { id: 'DesktopTerminalChrome:354', file: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets', line: 354, anchor: ".key('desktopTerminalCloseCancel')", expect: 'border:Radius.M', why: '终端关闭确认取消钮已有 border({ radius: Radius.M })' },
];

const EXEMPT_ITEMS = [
  { id: 'DesktopSchedulePane:1818', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 1818, anchor: ".key('desktopScheduleDetailToggle')", kind: 'icon', why: '28×28 纯图标（暂停/继续）' },
  { id: 'DesktopSchedulePane:1827', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 1827, anchor: ".key('desktopScheduleDetailMore')", kind: 'icon', why: '28×28 纯图标（更多）' },
  { id: 'DesktopSchedulePane:1835', file: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets', line: 1835, anchor: ".key('desktopScheduleCloseDetail')", kind: 'icon', why: '28×28 纯图标（关闭详情）' },
  { id: 'DesktopConversationPane:5567', file: 'entry/src/main/ets/desktop/DesktopConversationPane.ets', line: 5567, anchor: ".key(key)", kind: 'tab', why: '视图页签（底部 2vp 激活条）' },
  { id: 'DesktopConversationPane:5769', file: 'entry/src/main/ets/desktop/DesktopConversationPane.ets', line: 5769, anchor: ".key('desktopConversationViewsMore')", kind: 'icon', why: '22×22 纯图标（更多视图）' },
  { id: 'DesktopCordisCardView:256', file: 'entry/src/main/ets/desktop/DesktopCordisCardView.ets', line: 256, anchor: ".accessibilityText($r('app.string.desktop_trace_copy'))", kind: 'icon', why: '30×28 纯图标（复制源码）' },
  { id: 'DesktopCordisCardView:292', file: 'entry/src/main/ets/desktop/DesktopCordisCardView.ets', line: 292, anchor: ".key('desktopCordisDefinitionToggle-' + this.card?.id)", kind: 'row', why: '定义折叠行（注释明确无灰底胶囊，hoverEffect None）' },
  { id: 'DesktopPluginSettings:1242', file: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets', line: 1242, anchor: ".key('pluginSettingWebSearchGuide')", kind: 'link', why: '搜索指南文本链接（height22 padding0 HYPERLINK 下划线）' },
  { id: 'DesktopTimelineRuler:556', file: 'entry/src/main/ets/desktop/DesktopTimelineRuler.ets', line: 556, anchor: ".key('desktopTimelineRulerLevel-' + level)", kind: 'segment', why: '时间线标尺格（左/底描边分段，非矩形按钮）' },
  { id: 'DesktopTrajectoryInspector:298', file: 'entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets', line: 298, anchor: '.accessibilityText(this.copyAccessibility())', kind: 'icon', why: '30×28 纯图标（复制）' },
  { id: 'DesktopTrajectoryInspector:507', file: 'entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets', line: 507, anchor: ".key('desktopTraceInspectorClose')", kind: 'icon', why: '32×32 纯图标（关闭详情）' },
  { id: 'DesktopWorkspace:12900', file: 'entry/src/main/ets/pages/DesktopWorkspace.ets', line: 12900, anchor: ".key('desktopWorkspaceToggle-' + group.id)", kind: 'icon', why: '16×32 工作区箭头图标槽（focusable false、a11y no、透明无 hover）' },
  { id: 'DesktopMarketFactRow:37', file: 'entry/src/main/ets/desktop/DesktopMarketFactRow.ets', line: 37, anchor: '.key(this.factKey)', kind: 'link', why: '外部链接文本（padding0 透明 hover 仅下划线）' },
  { id: 'SettingRow:669', file: 'entry/src/main/ets/view/SettingRow.ets', line: 669, anchor: 'this.onResetSetting(this.item.key)', kind: 'link', why: '复位文本链（padding0 无底色无边框）' },
  { id: 'SettingsDevice:45', file: 'entry/src/main/ets/view/SettingsDevice.ets', line: 45, anchor: 'desktop_settings_device_remote_host', kind: 'link', why: '远程 Host 文本链（padding0 品牌色文字）' },
  { id: 'SettingsDevice:92', file: 'entry/src/main/ets/view/SettingsDevice.ets', line: 92, anchor: 'desktop_settings_device_forget_host', kind: 'link', why: '忘记主机文本链（padding0 错误色文字）' },
];

const ALL_ITEMS = [
  ...FIX_ITEMS.map((x) => ({ ...x, mode: 'fixed' })),
  ...PRESERVE_ITEMS.map((x) => ({ ...x, mode: 'preserve' })),
  ...EXEMPT_ITEMS.map((x) => ({ ...x, mode: 'exempt' })),
];
export const FILES = [...new Set(ALL_ITEMS.map((x) => x.file))];

const CACHE = new Map();

function neutralizeComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += c; i += 1;
      while (i < n) {
        if (text[i] === '\\') { out += text[i] + (text[i + 1] ?? ''); i += 2; continue; }
        out += text[i];
        if (text[i] === q) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      out += '  '; i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { out += text[i] === '\n' ? '\n' : ' '; i += 1; }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    out += c; i += 1;
  }
  return out;
}

function normalizeWs(text) { return text.replace(/\s+/g, ' ').trim(); }

function splitTopLevel(text, sep = ',') {
  const out = []; let depth = 0; let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\'' || c === '"' || c === '`') {
      const q = c; i += 1;
      while (i < text.length) { if (text[i] === '\\') { i += 2; continue; } if (text[i] === q) break; i += 1; }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (c === sep && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out;
}

/** 括号配对扫描顶层 Button(...)，只取 Button 调用自身的顶层链式方法。 */
export function scanButtons(src) {
  const calls = [];
  const n = src.length;
  const lineStarts = [0];
  for (let i = 0; i < n; i += 1) if (src[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (pos) => {
    let lo = 0; let hi = lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
  const skipString = (j) => {
    const q = src[j]; j += 1;
    while (j < n) { if (src[j] === '\\') { j += 2; continue; } if (src[j] === q) return j + 1; j += 1; }
    return j;
  };
  let i = 0;
  while (i < n) {
    if (src[i] === '\'' || src[i] === '"' || src[i] === '`') { i = skipString(i); continue; }
    if (src.startsWith('Button', i) && !/[A-Za-z0-9_$]/.test(src[i - 1] ?? '') && !/[A-Za-z0-9_$]/.test(src[i + 6] ?? '')) {
      let j = i + 6;
      while (j < n && /\s/.test(src[j])) j += 1;
      if (src[j] === '(') {
        const open = j; let depth = 0; let k = j;
        while (k < n) {
          if (src[k] === '\'' || src[k] === '"' || src[k] === '`') { k = skipString(k); continue; }
          if (src[k] === '(') depth += 1;
          else if (src[k] === ')') { depth -= 1; if (depth === 0) break; }
          k += 1;
        }
        const inner = src.slice(open + 1, k);
        const args = splitTopLevel(inner).map((s) => s.trim());
        if (args.length === 1 && args[0] === '') args.length = 0;
        let after = k + 1;
        let q = after;
        while (q < n && /\s/.test(src[q])) q += 1;
        let block = '';
        if (src[q] === '{') {
          let bd = 0; let m = q;
          while (m < n) {
            if (src[m] === '\'' || src[m] === '"' || src[m] === '`') { m = skipString(m); continue; }
            if (src[m] === '{') bd += 1;
            else if (src[m] === '}') { bd -= 1; if (bd === 0) break; }
            m += 1;
          }
          block = src.slice(q + 1, m); after = m + 1;
        }
        let chainEnd = after; let cursor = after; const methods = [];
        while (cursor < n) {
          let c2 = cursor;
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] !== '.') break;
          c2 += 1;
          const nameStart = c2;
          while (c2 < n && /[A-Za-z0-9_$]/.test(src[c2])) c2 += 1;
          const methodName = src.slice(nameStart, c2);
          while (c2 < n && /\s/.test(src[c2])) c2 += 1;
          if (src[c2] === '(') {
            let pd = 0; let m2 = c2;
            while (m2 < n) {
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '(') pd += 1;
              else if (src[m2] === ')') { pd -= 1; if (pd === 0) break; }
              m2 += 1;
            }
            methods.push({ name: methodName, args: src.slice(c2 + 1, m2).trim() });
            cursor = m2 + 1;
          } else if (src[c2] === '{') {
            let bd2 = 0; let m2 = c2;
            while (m2 < n) {
              if (src[m2] === '\'' || src[m2] === '"' || src[m2] === '`') { m2 = skipString(m2); continue; }
              if (src[m2] === '{') bd2 += 1;
              else if (src[m2] === '}') { bd2 -= 1; if (bd2 === 0) break; }
              m2 += 1;
            }
            methods.push({ name: methodName, args: '' });
            cursor = m2 + 1; chainEnd = cursor; break;
          } else break;
          chainEnd = cursor;
        }
        let options = null;
        if (args.length >= 2) options = args[1];
        else if (args.length === 1 && args[0].startsWith('{')) options = args[0];
        const typeValues = [];
        const radiusValues = [];
        const borderRadii = [];
        if (options !== null) {
          let s = options.trim();
          if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
          for (const prop of splitTopLevel(s)) {
            const p = prop.trim();
            const tm = p.match(/^(?:type|'type'|"type")\s*:\s*([\s\S]+)$/);
            if (tm) typeValues.push(tm[1].trim());
            const rm = p.match(/^(?:borderRadius|'borderRadius'|"borderRadius")\s*:\s*([\s\S]+)$/);
            if (rm) radiusValues.push('opt:' + normalizeWs(rm[1]));
            const bm = p.match(/^(?:border|'border'|"border")\s*:\s*\{([\s\S]*)\}$/);
            if (bm) collectBorderRadius(bm[1], borderRadii, 'opt-border');
          }
        }
        for (const m of methods) {
          if (m.name === 'type' && /^ButtonType\.[A-Za-z0-9_]+$/.test(m.args)) typeValues.push(m.args);
          if (m.name === 'borderRadius') radiusValues.push('chain:' + normalizeWs(m.args));
          if (m.name === 'border') {
            let s = m.args.trim();
            if (s.startsWith('{') && s.endsWith('}')) collectBorderRadius(s.slice(1, -1), borderRadii, 'border');
          }
        }
        calls.push({
          pos: i, line: lineOf(i), args, block, methods, typeValues, radiusValues, borderRadii,
          text: normalizeWs(src.slice(i, chainEnd)),
        });
        i = k + 1;
        continue;
      }
    }
    i += 1;
  }
  return calls;
}

function collectBorderRadius(inner, out, prefix) {
  for (const prop of splitTopLevel(inner)) {
    const p = prop.trim();
    const rm = p.match(/^(?:radius|'radius'|"radius")\s*:\s*([\s\S]+)$/);
    if (rm) out.push(prefix + ':' + normalizeWs(rm[1]));
  }
}

function scanFile(src) {
  if (CACHE.has(src)) return CACHE.get(src);
  const calls = scanButtons(neutralizeComments(src.replace(/\r\n/g, '\n')));
  CACHE.set(src, calls);
  return calls;
}

function sigKey(vals) { return [...vals].sort().join(' | '); }

export function evaluate(sources) {
  const fails = [];
  const byFile = new Map();
  for (const file of FILES) {
    if (typeof sources[file] !== 'string') {
      fails.push(`[LIST] 受检文件缺失或不可读：${file}`);
      continue;
    }
    byFile.set(file, scanFile(sources[file]));
  }

  const stats = { files: 0, checked: 0, fixedOk: 0, preserveOk: 0, exemptOk: 0, fixedM: 0, fixedS: 0 };

  for (const item of ALL_ITEMS) {
    const calls = byFile.get(item.file) ?? [];
    const matched = calls.filter((c) => c.text.includes(item.anchor));
    if (matched.length !== 1) {
      fails.push(`[ANCHOR] ${item.file} ${item.id} 锚点命中 ${matched.length}，期望 1：${item.anchor.slice(0, 90)}`);
      continue;
    }
    const call = matched[0];
    const types = call.typeValues;
    const isNormal = types.includes('ButtonType.Normal');
    stats.checked += 1;

    if (item.mode === 'fixed') {
      if (!isNormal || types.some((v) => v !== 'ButtonType.Normal')) {
        fails.push(`[TYPE] ${item.file}:${call.line} ${item.id} 旧 Normal 类型被改动：${types.join(',') || '无'}`);
        continue;
      }
      if (call.radiusValues.length === 0) {
        fails.push(`[RADIUS] ${item.file}:${call.line} ${item.id} 旧 Normal 缺显式 borderRadius（期望 ${item.expect}）：${call.text.slice(0, 110)}`);
        continue;
      }
      if (call.radiusValues.length > 1) {
        fails.push(`[OVERRIDE] ${item.file}:${call.line} ${item.id} 多个 borderRadius 互相覆盖（${sigKey(call.radiusValues)}）：${call.text.slice(0, 110)}`);
        continue;
      }
      if (call.radiusValues[0] !== item.expect) {
        fails.push(`[FIX] ${item.file}:${call.line} ${item.id} 补的圆角值不符：期望 ${item.expect}，实际 ${call.radiusValues[0]}`);
        continue;
      }
      if (call.borderRadii.length > 0) {
        fails.push(`[OVERRIDE] ${item.file}:${call.line} ${item.id} borderRadius 与 border radius 并存互相覆盖（${sigKey(call.borderRadii)}）`);
        continue;
      }
      stats.fixedOk += 1;
      if (item.expect === 'chain:Radius.M') stats.fixedM += 1;
      if (item.expect === 'chain:Radius.S') stats.fixedS += 1;
      continue;
    }

    if (item.mode === 'preserve') {
      if (!isNormal || types.some((v) => v !== 'ButtonType.Normal')) {
        fails.push(`[TYPE] ${item.file}:${call.line} ${item.id} 旧 Normal 类型被改动：${types.join(',') || '无'}`);
        continue;
      }
      if (call.radiusValues.length > 0) {
        fails.push(`[PRESERVE] ${item.file}:${call.line} ${item.id} 已有显式 border radius 又追加 borderRadius（${sigKey(call.radiusValues)}）`);
        continue;
      }
      const got = sigKey(call.borderRadii);
      if (got !== item.expect) {
        fails.push(`[PRESERVE] ${item.file}:${call.line} ${item.id} 既有显式 border radius 被改写/删除：期望 ${item.expect}，实际 ${got || '无'}`);
        continue;
      }
      stats.preserveOk += 1;
      continue;
    }

    // exempt
    if (!isNormal || types.some((v) => v !== 'ButtonType.Normal')) {
      fails.push(`[TYPE] ${item.file}:${call.line} ${item.id} 设计豁免（${item.kind}）被改动 type：${types.join(',') || '无'}`);
      continue;
    }
    if (call.radiusValues.length > 0 || call.borderRadii.length > 0) {
      fails.push(`[EXEMPT] ${item.file}:${call.line} ${item.id} 设计豁免（${item.kind}：${item.why}）被新增圆角：${sigKey([...call.radiusValues, ...call.borderRadii])}`);
      continue;
    }
    stats.exemptOk += 1;
  }

  if (stats.checked === ALL_ITEMS.length) stats.files = FILES.length;
  return { fails, stats };
}

export function load() {
  const sources = {};
  for (const rel of FILES) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    sources[rel] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return { sources };
}

function replaceOnce(text, needle, replacement, label) {
  const first = text.indexOf(needle);
  if (first < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 100)}`);
  if (text.indexOf(needle, first + 1) >= 0) throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 100)}`);
  return text.slice(0, first) + replacement + text.slice(first + needle.length);
}

export function selfTest(base) {
  const baseRes = evaluate(base.sources);
  if (baseRes.fails.length !== 0) throw new Error(`基线不通过，无法自检：\n${baseRes.fails.slice(0, 8).join('\n')}`);
  const SCHED = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';
  const PLUGINS = 'entry/src/main/ets/desktop/DesktopPluginsPane.ets';
  const WPICK = 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets';
  const QUOTA = 'entry/src/main/ets/desktop/DesktopQuotaNotice.ets';
  const TODO = 'entry/src/main/ets/desktop/DesktopTodoDock.ets';
  const arms = [
    {
      name: '旧 Normal 已补半径被移除（旧无半径回归）',
      code: '[RADIUS]',
      mutate: (s) => {
        s[SCHED] = replaceOnce(s[SCHED],
          '.bindMenu(this.SessionPickerMenu, desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)',
          '.bindMenu(this.SessionPickerMenu, desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto)', '旧 Normal 去半径');
      },
    },
    {
      name: '旧图标豁免被误补 borderRadius',
      code: '[EXEMPT]',
      mutate: (s) => {
        s[SCHED] = replaceOnce(s[SCHED],
          ".key('desktopScheduleDetailToggle').width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())",
          ".key('desktopScheduleDetailToggle').width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox()).borderRadius(Radius.S)", '图标豁免加半径');
      },
    },
    {
      name: '旧文本链接豁免被误补 borderRadius',
      code: '[EXEMPT]',
      mutate: (s) => {
        s['entry/src/main/ets/view/SettingRow.ets'] = replaceOnce(s['entry/src/main/ets/view/SettingRow.ets'],
          '.padding(0)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick(() => {\n          this.onResetSetting(this.item.key);\n        })',
          '.padding(0)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick(() => {\n          this.onResetSetting(this.item.key);\n        }).borderRadius(Radius.S)', '链接豁免加半径');
      },
    },
    {
      name: '旧 Normal 已有显式 border radius 被覆盖（Quota Cancel M→S）',
      code: '[PRESERVE]',
      mutate: (s) => {
        s[QUOTA] = replaceOnce(s[QUOTA],
          ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
          ".border({ width: 0.5, radius: Radius.S, color: $r('app.color.desktop_hairline_l3') })", '既有 border radius 改动');
      },
    },
    {
      name: '旧 Normal 已有显式 border radius 被删除',
      code: '[PRESERVE]',
      mutate: (s) => {
        s[QUOTA] = replaceOnce(s[QUOTA],
          ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
          ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })", '既有 border radius 删除');
      },
    },
    {
      name: '旧 Normal 既有 border radius 又追加 borderRadius（重复覆盖）',
      code: '[PRESERVE]',
      mutate: (s) => {
        s[QUOTA] = replaceOnce(s[QUOTA],
          '.focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onDismiss)',
          '.focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onDismiss).borderRadius(Radius.M)', '既有半径再追加');
      },
    },
    {
      name: '新补半径被改值（WorkspacePickerAdd M→S）',
      code: '[FIX]',
      mutate: (s) => {
        s[WPICK] = replaceOnce(s[WPICK],
          ".hoverEffect(HoverEffect.None).borderRadius(Radius.M)\n      }\n    }.key('desktopWorkspacePickerPopup')",
          ".hoverEffect(HoverEffect.None).borderRadius(Radius.S)\n      }\n    }.key('desktopWorkspacePickerPopup')", '新补半径改值');
      },
    },
    {
      name: '新补半径被改值（插件目录更新钮 S→M）',
      code: '[FIX]',
      mutate: (s) => {
        s[PLUGINS] = replaceOnce(s[PLUGINS],
          ".key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.S)",
          ".key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.M)", '目录更新钮半径改值');
      },
    },
    {
      name: '新补半径被二次追加覆盖',
      code: '[OVERRIDE]',
      mutate: (s) => {
        s[PLUGINS] = replaceOnce(s[PLUGINS],
          ".key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.S)",
          ".key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.S).borderRadius(Radius.M)", '新补半径二次覆盖');
      },
    },
    {
      name: '旧 Normal 被去掉 ButtonType.Normal（类型回退）',
      code: '[TYPE]',
      mutate: (s) => {
        s[TODO] = replaceOnce(s[TODO],
          'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n      Row({ space: 10 }) {',
          'Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n      Row({ space: 10 }) {', '旧 Normal 去 type');
      },
    },
  ];
  let caught = 0;
  for (const arm of arms) {
    const copy = { ...base.sources };
    arm.mutate(copy);
    const res = evaluate(copy);
    const hit = res.fails.some((f) => f.includes(arm.code));
    if (hit) caught += 1;
    else console.error(`未判红：${arm.name}（期望 ${arm.code}，实际 ${res.fails.slice(0, 3).join(' / ') || '无失败'}）`);
  }
  return { caught, total: arms.length };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const base = load();
  if (process.argv.includes('--self-test')) {
    const r = selfTest(base);
    if (r.caught === r.total) {
      console.log(`PASS R35-2 --self-test：${r.caught}/${r.total} 条变异臂判红`);
      process.exit(0);
    }
    console.error(`FAIL R35-2 --self-test：仅 ${r.caught}/${r.total} 条变异臂判红`);
    process.exit(1);
  }
  const res = evaluate(base.sources);
  if (res.fails.length > 0) {
    for (const f of res.fails) console.error('  ' + f);
    console.error(`FAIL R35-2 旧 Normal 圆角门禁：${res.fails.length} 条失败`);
    process.exit(1);
  }
  const s = res.stats;
  console.log(`PASS R35-2 旧 Normal 圆角门禁：${s.files} 文件 / ${s.checked} 处（已补半径 ${s.fixedOk}：M ${s.fixedM} + S ${s.fixedS} / 既有显式 border radius 保留 ${s.preserveOk} / 设计豁免未动 ${s.exemptOk}）`);
}