#!/usr/bin/env node
/**
 * 第 21 轮任务 1 门禁：entry WebApp 返回胶囊箭头着色 + 目录选择/工作区浏览器/渲染退出中文本地化。
 *
 * 【钉什么】
 *   COLOR   返回原生工作台胶囊（webCameFromNative && desktopForced）：
 *             - 箭头 Image(dsh_browser_chevron_left_outline) 必须使用 .colorFilter($r('sys.color.font_on_primary'))，
 *               不得 .fillColor（描线 SVG 会被填实），不得留烘焙色；
 *             - 胶囊按钮/形状/材质/语义/无障碍保留：TEXTUAL 按钮、Radius.PILL、desktop_back_native_scrim、
 *               Text 同用 font_on_primary、accessibilityText、desktopBackToNative key、onClick -> openDesktopWorkspace。
 *   PICKER   PICKER_SHIM_JS 三条 reject 原因读注入的 globalThis.__DSHM_PICK_TEXT__（pickText），
 *            模板内不得再出现旧中文；localizedShimScripts 必须从 desktop_webapp_pick_* 资源拼装注入，
 *            并在 PICKER_SHIM_JS 之前插入该注入项。
 *   LOC      entry WebApp.ets 不得残留 8 处旧中文/旧 fail 字面量，必须引用新资源键：
 *            watchdog / pick_failed / browser_failed / picker_substituted_{handheld,desktop} /
 *            default_workspace_failed / new_folder_prefix / render_exit；新建目录前缀带 ASCII 兜底。
 *   RES      任务专用资源 desktop_webapp_r21.json（base/en_US）存在、无重名、键集一致、值非空、
 *            占位符一致、en 不含中文/全角；11 个键全在，且全部被 WebApp.ets 引用（无孤儿键）。
 *
 * 用法：
 *   node tools/check-entry-webapp-r21.mjs
 *   node tools/check-entry-webapp-r21.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = 'entry/src/main/ets/pages/WebApp.ets';
const BASE_JSON = 'entry/src/main/resources/base/element/desktop_webapp_r21.json';
const EN_JSON = 'entry/src/main/resources/en_US/element/desktop_webapp_r21.json';

const CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
const ph = (s) => (String(s).match(/%[sd]/g) || []).join(',');

const REQUIRED_KEYS = [
  'desktop_webapp_pick_unavailable',
  'desktop_webapp_pick_timeout',
  'desktop_webapp_pick_not_started',
  'desktop_webapp_pick_watchdog_timeout',
  'desktop_webapp_pick_failed',
  'desktop_webapp_browser_failed',
  'desktop_webapp_picker_substituted_handheld',
  'desktop_webapp_picker_substituted_desktop',
  'desktop_webapp_default_workspace_failed',
  'desktop_webapp_new_folder_prefix',
  'desktop_webapp_render_exit',
];

/* 旧中文 / 旧 fail：修复后必须从 entry WebApp.ets 消失 */
const OLD_LITERALS = [
  ['旧选择器不可用中文', '原生目录选择器不可用'],
  ['旧选择超时中文', '目录选择超时（未收到系统选择器结果）'],
  ['旧选择器未启动中文', '目录选择器未能启动'],
  ['旧看门狗超时中文', '目录选择超时：系统选择器未在 25 秒内返回结果'],
  ['旧选择失败中文', '目录选择失败：$'],
  ['旧工作区浏览器失败中文', '内置工作区浏览器失败：'],
  ['旧目录替换原因中文', '没能建立跨启动的目录授权'],
  ['旧目录替换前缀中文', '所选目录（'],
  ['旧默认工作区失败中文', '默认工作区无法建立：'],
  ['旧新建目录前缀中文', '/工作区-${stamp}'],
  ['旧渲染退出 fail 中文', 'this.fail(`页面渲染进程异常退出'],
];

const EXPECTED_VALUES = {
  base: {
    desktop_webapp_pick_unavailable: '原生目录选择器不可用（桥 __DSHM_BRIDGES__.startPick 未注册）',
    desktop_webapp_pick_timeout: '目录选择超时（未收到系统选择器结果）',
    desktop_webapp_pick_not_started: '目录选择器未能启动（状态：%s）',
    desktop_webapp_new_folder_prefix: '工作区-',
    desktop_webapp_render_exit: '页面渲染进程异常退出（%s）',
  },
  en_US: {
    desktop_webapp_pick_unavailable: 'Native folder picker is unavailable (bridge __DSHM_BRIDGES__.startPick is not registered)',
    desktop_webapp_pick_timeout: 'Folder selection timed out (no result from the system picker)',
    desktop_webapp_pick_not_started: 'Folder picker could not start (state: %s)',
    desktop_webapp_new_folder_prefix: 'Workspace-',
    desktop_webapp_render_exit: 'The page renderer exited unexpectedly (%s)',
  },
};

function sliceBetween(text, from, to) {
  const a = text.indexOf(from);
  if (a < 0) return '';
  const b = text.indexOf(to, a + from.length);
  return text.slice(a, b < 0 ? text.length : b);
}

function templateOf(text, marker) {
  const start = text.indexOf(marker);
  if (start < 0) return '';
  const from = start + marker.length;
  let end = from;
  let depth = 0;
  for (; end < text.length; end++) {
    const c = text[end];
    if (c === '\\') { end++; continue; }
    if (c === '$' && text[end + 1] === '{') { depth++; end++; continue; }
    if (c === '}' && depth > 0) { depth--; continue; }
    if (c === '`' && depth === 0) break;
  }
  return text.slice(from, end);
}

export function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const web = typeof data.web === 'string' ? data.web : '';

  /* ---------- COLOR：返回胶囊 ---------- */
  const pill = sliceBetween(web, 'if (this.webCameFromNative && this.desktopForced) {', '// 错误覆盖层');
  need('COLOR', pill.length > 0, '找不到返回原生工作台胶囊块（webCameFromNative && desktopForced）');
  if (pill.length > 0) {
    const imgAt = pill.indexOf("Image($r('app.media.dsh_browser_chevron_left_outline'))");
    need('COLOR', imgAt >= 0, '胶囊内找不到 dsh_browser_chevron_left_outline 箭头');
    const imgSeg = imgAt >= 0 ? pill.slice(imgAt, pill.indexOf('Text(', imgAt) >= 0 ? pill.indexOf('Text(', imgAt) : imgAt + 400) : '';
    need('COLOR', imgSeg.includes(".colorFilter($r('sys.color.font_on_primary'))"),
      "箭头未用 colorFilter($r('sys.color.font_on_primary')) 着色");
    need('COLOR', !imgSeg.includes('.fillColor('), '箭头使用了 fillColor（描线 SVG 会被填实，必须 colorFilter）');
    need('COLOR', pill.includes("Text($r('app.string.desktop_back_to_native'))"), '胶囊文字键 desktop_back_to_native 丢失');
    need('COLOR', pill.includes(".fontColor($r('sys.color.font_on_primary'))"), '胶囊文字未用 font_on_primary');
    need('COLOR', pill.includes('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })'),
      '胶囊按钮形态（TEXTUAL）丢失');
    need('COLOR', pill.includes('.borderRadius(Radius.PILL)'), '胶囊 Radius.PILL 丢失');
    need('COLOR', pill.includes(".backgroundColor($r('app.color.desktop_back_native_scrim'))"),
      '胶囊 scrim 底色（desktop_back_native_scrim）丢失');
    need('COLOR', pill.includes(".accessibilityText($r('app.string.desktop_back_to_native'))"), '胶囊 accessibilityText 丢失');
    need('COLOR', pill.includes(".key('desktopBackToNative')"), '胶囊 key desktopBackToNative 丢失');
    need('COLOR', /\.onClick\(\(\) => \{\s*this\.openDesktopWorkspace\(\);/.test(pill), '胶囊 onClick -> openDesktopWorkspace 丢失');
  }

  /* ---------- PICKER：垫片与注入 ---------- */
  const picker = templateOf(web, 'const PICKER_SHIM_JS: string = `');
  need('PICKER', picker.length > 0, '找不到 PICKER_SHIM_JS 模板');
  if (picker.length > 0) {
    need('PICKER', picker.includes('__DSHM_PICK_TEXT__'), 'PICKER_SHIM_JS 未读取注入的 __DSHM_PICK_TEXT__');
    need('PICKER', picker.includes('pickText('), 'PICKER_SHIM_JS 缺少 pickText 取值函数');
    for (const k of ['unavailable', 'timeout', 'notStarted']) {
      need('PICKER', picker.includes(`'${k}'`), `PICKER_SHIM_JS 未读取文案键 ${k}`);
    }
    for (const old of ['原生目录选择器不可用', '目录选择超时（未收到系统选择器结果）', '目录选择器未能启动（状态：']) {
      need('PICKER', !picker.includes(old), `PICKER_SHIM_JS 仍写死旧中文：${old}`);
    }
    need('PICKER', !/reject\(new Error\('[\u4e00-\u9fff]/.test(picker), 'PICKER_SHIM_JS 的 reject 仍含中文兜底');
  }
  const loc = sliceBetween(web, 'private localizedShimScripts(items: Array<ScriptItem>): Array<ScriptItem> {', '\n  private prepareDesktopWebAfterFrame');
  need('PICKER', loc.length > 0, '找不到 localizedShimScripts');
  if (loc.length > 0) {
    need('PICKER', loc.includes('__DSHM_PICK_TEXT__'), 'localizedShimScripts 未拼装 __DSHM_PICK_TEXT__ 注入');
    for (const k of ['desktop_webapp_pick_unavailable', 'desktop_webapp_pick_timeout', 'desktop_webapp_pick_not_started']) {
      need('PICKER', loc.includes(k), `localizedShimScripts 未读取资源 ${k}`);
    }
    need('PICKER', loc.includes('item.script === PICKER_SHIM_JS'), 'localizedShimScripts 未按 item.script === PICKER_SHIM_JS 匹配垫片');
    const pushPick = loc.indexOf('out.push({ script: pickScript');
    const pushResolved = loc.indexOf('out.push(resolved)');
    need('PICKER', pushPick >= 0 && pushResolved >= 0 && pushPick < pushResolved,
      'pickScript 注入项必须在 PICKER_SHIM_JS 之前入列');
  }

  /* ---------- LOC：旧中文清除 + 新资源接线 ---------- */
  for (const [name, literal] of OLD_LITERALS) {
    need('LOC', !web.includes(literal), `${name} 仍残留在 entry WebApp.ets：${literal}`);
  }
  for (const key of REQUIRED_KEYS) {
    need('LOC', web.includes(`app.string.${key}`), `WebApp.ets 未引用资源键 ${key}`);
  }
  need('LOC', web.includes('private textResOr(res: Resource, fallback: string'), '缺少 ASCII 兜底取值方法 textResOr');
  const create = sliceBetween(web, 'private workspaceBrowserCreate(): void {', 'private closeWorkspaceBrowser');
  need('LOC', create.includes("$r('app.string.desktop_webapp_new_folder_prefix')"), '新建目录未读取 desktop_webapp_new_folder_prefix');
  need('LOC', create.includes("prefix.length > 0 ? prefix : 'workspace-'"), '新建目录前缀缺少 ASCII 兜底');
  const exit = sliceBetween(web, '.onRenderExited((event: OnRenderExitedEvent)', '.onHttpErrorReceive');
  need('LOC', exit.includes("$r('app.string.desktop_webapp_render_exit')"), 'onRenderExited 未使用 desktop_webapp_render_exit');
  need('LOC', !exit.includes('this.fail(`页面渲染进程异常退出'), 'onRenderExited 仍用旧中文 fail 字面量');
  need('LOC', exit.includes('this.fail('), 'onRenderExited 的 this.fail 调用丢失');
  need('LOC', /\.onRenderExited\([\s\S]*?this\.preparedLaunchUrl = '';/.test(web), 'onRenderExited 的 preparedLaunchUrl 清空修复丢失');

  /* ---------- RES：任务专用资源 JSON ---------- */
  for (const [locName, json, expected] of [['base', data.base, EXPECTED_VALUES.base], ['en_US', data.en, EXPECTED_VALUES.en_US]]) {
    need('RES', json !== null && json !== undefined && Array.isArray(json.string), `缺少或无法解析 ${locName} desktop_webapp_r21.json`);
    if (!json || !Array.isArray(json.string)) continue;
    const names = json.string.map((x) => x && x.name);
    need('RES', new Set(names).size === names.length, `${locName} 存在重名键`);
    const map = new Map(json.string.map((x) => [x.name, x.value]));
    for (const k of REQUIRED_KEYS) {
      const v = map.get(k);
      need('RES', typeof v === 'string' && v.length > 0, `${locName} 缺键或空值：${k}`);
    }
    for (const [k, v] of map) {
      need('RES', typeof v === 'string' && v.trim() === v, `${locName} 值有首尾空白：${k}`);
      if (typeof v === 'string' && CJK.test(v) && locName === 'en_US') need('RES', false, `en_US 含中文/全角标点：${k}`);
    }
    for (const [k, expectedValue] of Object.entries(expected)) {
      need('RES', map.get(k) === expectedValue, `${locName} 文案与真源/phone 对齐值不一致：${k}`);
    }
    if (locName === 'en_US') {
      for (const k of ['desktop_webapp_pick_unavailable', 'desktop_webapp_pick_timeout', 'desktop_webapp_pick_not_started']) {
        const v = map.get(k);
        need('RES', typeof v === 'string' && !CJK.test(v), `en_US 选择器文案含中文：${k}`);
      }
    }
  }
  const baseJson = data.base;
  const enJson = data.en;
  if (baseJson && enJson && Array.isArray(baseJson.string) && Array.isArray(enJson.string)) {
    const bm = new Map(baseJson.string.map((x) => [x.name, x.value]));
    const em = new Map(enJson.string.map((x) => [x.name, x.value]));
    const missing = [...bm.keys()].filter((k) => !em.has(k));
    const extra = [...em.keys()].filter((k) => !bm.has(k));
    need('RES', missing.length === 0, `en_US 缺少 base 键：${missing.join(', ')}`);
    need('RES', extra.length === 0, `en_US 多出 base 没有的键：${extra.join(', ')}`);
    for (const [k, v] of bm) {
      if (!em.has(k)) continue;
      need('RES', ph(v) === ph(em.get(k)), `占位符 base/en 不一致：${k}（[${ph(v)}] vs [${ph(em.get(k))}]）`);
    }
  }
  /* 无孤儿键：新 JSON 内每个键都必须被 WebApp.ets 引用 */
  if (baseJson && Array.isArray(baseJson.string)) {
    for (const row of baseJson.string) {
      if (!row || typeof row.name !== 'string') continue;
      need('RES', web.includes(`app.string.${row.name}`), `资源键未被 WebApp.ets 引用（孤儿键）：${row.name}`);
    }
  }
  return fails;
}

function load() {
  const webPath = join(ROOT, WEB);
  const web = existsSync(webPath) ? readFileSync(webPath, 'utf8').replace(/\r\n/g, '\n') : null;
  const readJson = (rel) => {
    const p = join(ROOT, rel);
    if (!existsSync(p)) return null;
    try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return null; }
  };
  return { web, base: readJson(BASE_JSON), en: readJson(EN_JSON) };
}

function selfTest(data) {
  const baseFails = judge(data);
  if (baseFails.length > 0) {
    console.error('自检前置失败：当前工作树本就判红：\n' + baseFails.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (tag, name, edit, expect) => {
    const copy = structuredClone(data);
    edit(copy);
    const fails = judge(copy);
    arms.push({ tag, name, red: fails.some((f) => f.startsWith(`[${tag}]`) && expect.test(f)), fails });
  };
  const COLOR_FILTER = ".colorFilter($r('sys.color.font_on_primary'))";
  const PILL_IMG = "Image($r('app.media.dsh_browser_chevron_left_outline'))\n                .width(13).height(13).supportSvg2(true)\n                // 第 21 轮 R21-1（暗色审计 #1）：胶囊固定半透明黑底 + 白字（Text 用 font_on_primary），\n                // 箭头必须同色；烘焙描边 #61666B 在浅色 #666666 合成底上仅 1.01:1，几乎不可见。\n                " + COLOR_FILTER;

  /* 旧烘焙色回归 */
  mutate('COLOR', '去掉箭头 colorFilter（旧烘焙色）', (d) => {
    d.web = d.web.replace(PILL_IMG, "Image($r('app.media.dsh_browser_chevron_left_outline'))\n                .width(13).height(13).supportSvg2(true)\n");
  }, /colorFilter/);
  mutate('COLOR', '箭头改 fillColor', (d) => {
    d.web = d.web.replace(COLOR_FILTER, ".fillColor($r('sys.color.font_on_primary'))");
  }, /fillColor|colorFilter/);
  mutate('COLOR', '胶囊丢 Radius.PILL', (d) => {
    d.web = d.web.replace('.borderRadius(Radius.PILL)', '.borderRadius(8)');
  }, /Radius\.PILL/);
  mutate('COLOR', '胶囊丢 scrim 底色', (d) => {
    d.web = d.web.replace(".backgroundColor($r('app.color.desktop_back_native_scrim'))", '');
  }, /desktop_back_native_scrim/);
  mutate('COLOR', '胶囊丢无障碍文本', (d) => {
    d.web = d.web.replace("          .accessibilityText($r('app.string.desktop_back_to_native'))\n", '');
  }, /accessibilityText/);
  mutate('COLOR', '胶囊丢 onClick', (d) => {
    const a = d.web.indexOf('if (this.webCameFromNative && this.desktopForced) {');
    const b = d.web.indexOf('// 错误覆盖层', a);
    d.web = d.web.slice(0, a) + d.web.slice(a, b).replace('this.openDesktopWorkspace();', '') + d.web.slice(b);
  }, /onClick/);

  /* 旧中文回归 */
  mutate('PICKER', '垫片 unavailable 退回旧中文', (d) => {
    d.web = d.web.replace("pickText('unavailable', 'Native folder picker is unavailable (bridge __DSHM_BRIDGES__.startPick is not registered)')",
      "'原生目录选择器不可用（桥 __DSHM_BRIDGES__.startPick 未注册）'");
  }, /仍写死旧中文|未读取注入/);
  mutate('PICKER', '垫片 timeout 退回旧中文', (d) => {
    d.web = d.web.replace("pickText('timeout', 'Folder selection timed out (no result from the system picker)')",
      "'目录选择超时（未收到系统选择器结果）'");
  }, /旧中文/);
  mutate('PICKER', 'localizedShimScripts 去掉注入', (d) => {
    d.web = d.web.replace('globalThis.__DSHM_PICK_TEXT__ = ', 'globalThis.__OTHER__ = ');
  }, /__DSHM_PICK_TEXT__/);
  mutate('PICKER', '注入项排到垫片之后', (d) => {
    const pickPush = "      if (pickScript.length > 0 && item.script === PICKER_SHIM_JS) {\n        out.push({ script: pickScript, scriptRules: item.scriptRules });\n      }\n";
    d.web = d.web.replace(pickPush, '');
    d.web = d.web.replace('      out.push(resolved);\n    }\n    return out;', '      out.push(resolved);\n' + pickPush + '    }\n    return out;');
  }, /之前入列/);
  mutate('LOC', '看门狗退回旧中文', (d) => {
    d.web = d.web.replace('this.textResOr($r(\'app.string.desktop_webapp_pick_watchdog_timeout\'),\n        \'Folder selection timed out: the system picker did not return a result within 25 seconds\')',
      "'目录选择超时：系统选择器未在 25 秒内返回结果'");
  }, /旧看门狗超时中文|未引用资源键 desktop_webapp_pick_watchdog_timeout/);
  mutate('LOC', '新建目录退回 /工作区-${stamp}', (d) => {
    d.web = d.web.replace('const path: string = `${this.workspaceBrowserPath}/${prefix.length > 0 ? prefix : \'workspace-\'}${stamp}`;',
      'const path: string = `${this.workspaceBrowserPath}/工作区-${stamp}`;');
  }, /旧新建目录前缀中文|未读取 desktop_webapp_new_folder_prefix/);
  mutate('LOC', '渲染退出退回旧 fail 中文', (d) => {
    d.web = d.web.replace(/this\.fail\(this\.textResOr\(\$r\('app\.string\.desktop_webapp_render_exit'\),\n\s+`The page renderer exited unexpectedly \(\$\{event\.renderExitReason\}\)`,\n\s+String\(event\.renderExitReason\)\)\);/,
      'this.fail(`页面渲染进程异常退出（${event.renderExitReason}）`);');
  }, /旧渲染退出 fail 中文|未使用 desktop_webapp_render_exit/);
  mutate('LOC', '目录替换原因退回旧中文', (d) => {
    d.web = d.web.replace("$r('app.string.desktop_webapp_picker_substituted_handheld')", "$r('app.string.desktop_webapp_pick_timeout')");
  }, /未引用资源键 desktop_webapp_picker_substituted_handheld/);
  mutate('LOC', '去掉 textResOr 兜底', (d) => {
    d.web = d.web.replaceAll('private textResOr(res: Resource, fallback: string, arg?: string | number, arg2?: string | number): string {',
      'private textResOrX(res: Resource, fallback: string): string {');
  }, /textResOr/);

  /* 资源回归 */
  const dropKey = (l, k) => (d) => {
    d[l].string = d[l].string.filter((x) => x.name !== k);
  };
  const setKey = (l, k, v) => (d) => {
    d[l].string = d[l].string.map((x) => (x.name === k ? { ...x, value: v } : x));
  };
  mutate('RES', 'en_US 缺 render_exit', dropKey('en', 'desktop_webapp_render_exit'), /缺键或空值|缺少 base 键/);
  mutate('RES', 'base 缺 new_folder_prefix', dropKey('base', 'desktop_webapp_new_folder_prefix'), /缺键或空值|多出 base 没有的键/);
  mutate('RES', 'en_US 含中文', setKey('en', 'desktop_webapp_pick_failed', 'Folder 选择 failed: %s'), /含中文/);
  mutate('RES', 'en_US 占位符丢失', setKey('en', 'desktop_webapp_pick_failed', 'Folder selection failed'), /占位符 base\/en 不一致/);
  mutate('RES', 'base 空值', setKey('base', 'desktop_webapp_browser_failed', ''), /缺键或空值/);
  mutate('RES', 'en_US 文案漂移（旧错译）', setKey('en', 'desktop_webapp_new_folder_prefix', 'Workspace '), /文案与真源/);
  mutate('RES', '孤儿键', (d) => {
    d.base.string.push({ name: 'desktop_webapp_r21_orphan', value: 'orphan' });
    d.en.string.push({ name: 'desktop_webapp_r21_orphan', value: 'orphan' });
  }, /孤儿键/);
  mutate('RES', 'JSON 缺失', (d) => { d.en = null; }, /缺少或无法解析 en_US/);

  let bad = 0;
  for (const arm of arms) {
    if (arm.red) console.log(`  ✅ ${arm.tag} · ${arm.name} ⇒ 判红（${arm.fails.length} 条）`);
    else {
      bad++;
      console.error(`  ❌ ${arm.tag} · ${arm.name} 变异未判红`);
      console.error('     ' + arm.fails.join('\n     '));
    }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 个变异臂未判红。`);
    return 3;
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异臂全部判红。`);
  return 0;
}

const data = load();
if (process.argv.includes('--self-test')) {
  process.exit(selfTest(data));
}
const fails = judge(data);
if (fails.length > 0) {
  console.error('❌ check-entry-webapp-r21 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
const baseCount = data.base.string.length;
const enCount = data.en.string.length;
console.log(`✅ 通过：entry WebApp 返回胶囊箭头 colorFilter(font_on_primary)；目录选择/工作区浏览器/渲染退出中文已资源化；${REQUIRED_KEYS.length} 键（base=${baseCount} / en_US=${enCount}）对齐且全部被引用。`);