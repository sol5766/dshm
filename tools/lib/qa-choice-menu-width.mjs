/** 设置页下拉菜单宽度专项门禁（离线）：校验 bindMenu 接线、onAreaChange 回写、.width(...) 回放及 MenuOptions 无 width。 */
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
const TAG = '[CHOICE-MENU-WIDTH]';
const EXPECTED_BIND = 'desktopSettingsChoiceMenu(this.choiceItems(),this.slot.visual?.stack===true?this.selectWidth:undefined)';
const WIDTH_CASES = [[undefined, 'auto'], [NaN, 'auto'], [0, 'auto'], [95, 'auto'], [96, 96], [240, 240], [720, 720], [721, 'auto']];
const OPEN = { '(': ')', '[': ']', '{': '}' };
function skip(src, i) { const ch = src[i]; if (ch === '\'' || ch === '"' || ch === '`') { for (i += 1; i < src.length && src[i] !== ch; i += 1) { if (src[i] === '\\') { i += 1; } } return i + 1; }
  if (ch !== '/' || (src[i + 1] !== '/' && src[i + 1] !== '*')) { return i; }
  const line = src[i + 1] === '/', end = src.indexOf(line ? '\n' : '*/', i + 2); return end < 0 ? src.length : line ? end + 1 : end + 2;
}
function closeOf(src, open) { const stack = []; for (let i = open; i < src.length; i += 1) {
  const next = skip(src, i); if (next !== i) { i = next - 1; continue; } const ch = src[i];
  if (OPEN[ch]) { stack.push(OPEN[ch]); } else if ((ch === ')' || ch === ']' || ch === '}') && stack.pop() !== ch) { return -1; } else if (stack.length === 0) { return i; }
} return -1;
}
function bodyAfter(src, at) { const open = at < 0 ? -1 : src.indexOf('{', at), close = open < 0 ? -1 : closeOf(src, open);
  return close < 0 ? '' : src.slice(open + 1, close);
}
function firstArg(src, open) { const close = closeOf(src, open); let depth = 0;
  for (let i = open + 1; close >= 0 && i < close; i += 1) {
    const next = skip(src, i); if (next !== i) { i = next - 1; continue; } const ch = src[i], d = OPEN[ch] ? 1 : ch === ')' || ch === ']' || ch === '}' ? -1 : 0;
    if (d !== 0) { depth += d; } else if (ch === ',' && depth === 0) { return src.slice(open + 1, i).trim(); }
  } return close < 0 ? '' : src.slice(open + 1, close).trim();
}
function uncomment(src) { let out = ''; for (let i = 0; i < src.length;) { const next = skip(src, i);
  out += next === i ? src[i] : (src[i] === '/' ? ' ' : src.slice(i, next)); i = next === i ? i + 1 : next; }
  return out;
}
function resolveOptionsText(options) { if (typeof options === 'string') { return options; }
  if (options !== null && typeof options === 'object') { for (const key of ['menuOptions', 'menuOptionsText', 'menuOptionsSource', 'desktopMenuOptions', 'optionsText', 'source', 'text']) { if (typeof options[key] === 'string') { return options[key]; } } }
  return '';
}
export function checkChoiceMenuWidth(view, options) {
  const problems = [], add = (message) => { problems.push(`${TAG} ${message}`); };
  const viewText = typeof view === 'string' ? view : '', optionsText = resolveOptionsText(options);
  if (!viewText) { add('缺少 CompatNodeView 源码文本'); } if (!optionsText) { add('缺少 DesktopMenuOptions 源码文本'); }
  if (problems.length) { throw new Error(problems.join('; ')); }
  const sm = /(?:private|public|protected)\s+SelectControl\s*\([^)]*\)[^\n{]*\{/.exec(viewText);
  const select = sm ? bodyAfter(viewText, sm.index + sm[0].length - 1) : '';
  if (!select) { add('CompatNodeView 缺少 SelectControl() Builder'); } else { const bm = /\.bindMenu\s*\(/.exec(select);
    if (!bm) { add('SelectControl 缺少 .bindMenu(...)'); } else {
      const first = firstArg(select, bm.index + bm[0].length - 1);
      if (first.replace(/\s+/g, '') !== EXPECTED_BIND) { add(`.bindMenu 第一参数必须为 ${EXPECTED_BIND}，实际 ${first}`); }
    }
    const at = select.indexOf('.onAreaChange');
    if (at < 0) { add('SelectControl 触发器缺少 .onAreaChange(...)'); } else {
      const arrow = select.indexOf('=>', at), body = arrow < 0 ? '' : bodyAfter(select, arrow + 2);
      if (!body) { add('SelectControl onAreaChange 回调格式异常'); } else { try {
        const source = stripTypeScriptTypes(`(function(previous, area) {${body}})`, { mode: 'strip' });
        const handler = vm.runInNewContext(source, {}); let current = 0, writes = 0; const fakeView = {};
        Object.defineProperty(fakeView, 'selectWidth', { get: () => current, set: (value) => { current = value; writes += 1; } });
        const step = (width, expectWrite, expectValue) => { const before = writes; handler.call(fakeView, {}, { width });
          if ((writes > before) !== expectWrite || current !== expectValue) { add(`onAreaChange(width=${String(width)}) 期望写入=${expectWrite} selectWidth=${expectValue}，实际写入=${writes - before} selectWidth=${current}`); } };
        step(120, true, 120); step(120, false, 120); step('120', false, 120); step('abc', false, 120); step(-1, false, 120); step(0, true, 0); step(0, false, 0);
      } catch (err) { add('onAreaChange 回放异常: ' + (err && err.message ? err.message : String(err))); } }
    }
  }
  const mm = optionsText.indexOf('function desktopSettingsChoiceMenu('), menuFn = mm < 0 ? '' : bodyAfter(optionsText, mm);
  if (!menuFn) { add('DesktopMenuOptions 缺少 desktopSettingsChoiceMenu'); } else {
    let last = null; for (const hit of menuFn.matchAll(/\.width\s*\(/g)) { last = hit; }
    if (!last) { add('desktopSettingsChoiceMenu 缺少 .width(...)'); } else {
      const open = last.index + last[0].length - 1, close = closeOf(menuFn, open), expr = close < 0 ? '' : menuFn.slice(open + 1, close).trim();
      if (!expr) { add('desktopSettingsChoiceMenu .width(...) 表达式为空'); } else { try { const evaluate = vm.runInNewContext('(width) => (' + expr + ')', {});
        for (const pair of WIDTH_CASES) { const actual = evaluate(pair[0]); if (!Object.is(actual, pair[1])) { add(`.width(${String(pair[0])}) 期望 ${String(pair[1])} 实际 ${String(actual)}`); } }
      } catch (err) { add('.width(...) 回放异常: ' + (err && err.message ? err.message : String(err))); } }
    }
  }
  const builders = [['desktopMenuOptions', 'function desktopMenuOptions('], ['desktopFieldMenuOptions', 'function desktopFieldMenuOptions(']];
  for (const pair of builders) { const bt = optionsText.indexOf(pair[1]), body = bt < 0 ? '' : bodyAfter(optionsText, bt); if (!body) { add(`DesktopMenuOptions 缺少 ${pair[0]}`); continue; }
    if (/\bwidth\b/.test(uncomment(body))) { add(`${pair[0]} 的 MenuOptions 不得包含 width 属性`); } }
  if (problems.length) { throw new Error(problems.join('; ')); }
}