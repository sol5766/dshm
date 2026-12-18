#!/usr/bin/env node
/**
 * R32-1 门禁：DesktopOriginalSkin 隐藏 1vp 采集探针 focusable 门控（R24 F3）
 * + DesktopSchedulePane 关闭详情后原行滚动/聚焦归还不再被列表容器同帧兜底短路（R24 F4）。
 *
 * 受检契约：
 *   A. SKIN（F3）：
 *      · probeWeb 的 1vp 隐藏 ArkWeb 必须 `.focusable(false)` + `.tabIndex(-1)`，并保留
 *        HitTestMode.None / accessibilityLevel('no-hide-descendants')；不得用 `.enabled(false)` 冻结 ArkWeb。
 *      · build 根容器同样不得参与焦点/读屏；探针仍只在 webMounted 期间挂载，采样结束卸载；
 *        DesktopSkinBackground 的 previewVisible 透明语义、加载/轮询生命周期保持不变。
 *   B. SCHEDULE（F4）：
 *      · closeDetail：有原行时只把原行 id 作为候选（走 continueFocus→scrollToIndex 拉回）；
 *        仅无原行（新建草稿/删除）才直接回退列表容器；禁止在目标行之后无条件追加列表容器同帧短路。
 *      · continueFocus：行已不存在（删除/筛选）回退列表容器；虚拟行未挂载时等待 WAIT 帧后 scrollToIndex(CENTER)；
 *        30 帧内仍不可达才由 focusListFallback 兜底；逐帧重试有界（SCHEDULE_FOCUS_MAX_FRAMES）。
 *      · closeDetail 仍调用 focusAfterRender(ids) 归还焦点；列表容器兜底仅在必要时使用。
 *   C. 行为模型：旧「原行+列表」候选同帧命中列表容器 → scrollToIndex 分支不可达（旧焦点丢失）；
 *      新候选先 scrollToIndex 再聚焦原行，删除/卡住才回退列表容器且有界。
 *
 * 只读源码断言 + `--self-test` 变异体逐条判红。不登记 gates.yml。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIN = 'entry/src/main/ets/desktop/DesktopOriginalSkin.ets';
const SCHEDULE = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function slice(text, start, end) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  if (end === undefined) return text.slice(at);
  const to = text.indexOf(end, at + start.length);
  return to < 0 ? text.slice(at) : text.slice(at, to);
}

/** 行为模型：按候选优先级 + 逐帧 continueFocus 语义模拟关闭详情焦点归还。 */
function modelFocus(mode, scenario) {
  const WAIT = 2, MAX = 30;
  const candidates = mode === 'old'
    ? ['row:r1', 'list']
    : (scenario === 'noTarget' ? ['list'] : ['row:r1']);
  const rows = scenario === 'deleted' ? ['other'] : ['r1', 'other'];
  const visible = new Set();
  let attempts = 0, scrollTried = false, scrollCalls = 0, scrollFrame = -1, focal = '';
  const requestFocus = (id) => {
    if (id === 'list') return true;
    if (id === 'row:r1' && visible.has('r1')) return true;
    throw new Error('not mounted');
  };
  while (attempts < MAX && !focal) {
    attempts += 1;
    if (scrollFrame >= 0 && attempts - scrollFrame >= 2 && scenario !== 'stuck') visible.add('r1');
    for (const id of candidates) {
      try { requestFocus(id); focal = id; break; } catch (_) {}
    }
    if (focal) break;
    const rowId = candidates.find((id) => id.startsWith('row:'));
    if (rowId) {
      const index = rows.indexOf(rowId.slice(4));
      if (index < 0) {
        try { requestFocus('list'); focal = 'list'; break; } catch (_) {}
      }
      if (!scrollTried && attempts >= WAIT) {
        scrollTried = true; scrollCalls += 1; scrollFrame = attempts;
      }
    }
  }
  if (!focal && mode === 'new' && rows.includes('r1')) {
    try { requestFocus('list'); focal = 'list'; } catch (_) {}
  }
  return { focal, attempts, scrollCalls, shortCircuited: focal === 'list' && scrollCalls === 0 && rows.includes('r1') && scenario !== 'noTarget' };
}

export function judge(data) {
  const skin = String(data?.skin ?? '').replace(/\r\n/g, '\n');
  const schedule = String(data?.schedule ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── A. SKIN（F3）────────────────────────────────────────────────────────────
  const probe = slice(skin, 'private probeWeb(', '\n  build() {');
  need('SKIN', probe.length > 0, '找不到 probeWeb 隐藏采集探针');
  need('SKIN', probe.includes('.focusable(false)'),
    'probeWeb 隐藏 1vp 采集 ArkWeb 缺 .focusable(false)（旧探针采样期可进 Tab 序）');
  need('SKIN', probe.includes('.tabIndex(-1)'),
    'probeWeb 隐藏 1vp 采集 ArkWeb 缺 .tabIndex(-1)（旧探针采样期可进 Tab 序）');
  need('SKIN', probe.includes('.hitTestBehavior(HitTestMode.None)') &&
    probe.includes(".accessibilityLevel('no-hide-descendants')"),
    'probeWeb 隐藏探针需保留 HitTestMode.None + no-hide-descendants（不可命中/不读屏）');
  need('SKIN', !probe.includes('.enabled(false)'),
    'probeWeb 不得使用 .enabled(false) 冻结 ArkWeb 加载/脚本（采集会失效）');
  need('SKIN', !/\.focusable\(true\)/.test(probe) && !/\.tabIndex\((?!-1\))/.test(probe),
    'probeWeb 隐藏探针 focusable/tabIndex 门控反转为可聚焦');
  need('SKIN', probe.includes('.width(\'100%\')') && probe.includes('.height(1)') && probe.includes('.opacity(0)'),
    'probeWeb 隐藏 1vp 采集器尺寸语义回归');
  need('SKIN', probe.includes('.runJavaScriptOnDocumentStart(this.startScripts())') &&
    probe.includes('.onControllerAttached(') && probe.includes('.onPageEnd('),
    'probeWeb 采样加载/脚本注入生命周期回调回归');

  const skinStruct = slice(skin, '@Component\nexport struct DesktopOriginalSkin {');
  need('SKIN', skinStruct.length > 0, '找不到 DesktopOriginalSkin 组件');
  const buildAt = skinStruct.indexOf('\n  build() {');
  const build = buildAt < 0 ? '' : skinStruct.slice(buildAt);
  need('SKIN', build.length > 0, '找不到 DesktopOriginalSkin.build');
  need('SKIN', build.includes('if (this.webMounted) {\n        this.probeWeb(this.controller, this.generation)\n      }'),
    '采集探针必须按 webMounted 条件挂载（采样结束卸载、恢复可见皮肤层）');
  need('SKIN', build.includes('.opacity(this.previewVisible ? 0 : 1)'),
    'DesktopSkinBackground 的 previewVisible 可见性语义回归（可见态恢复）');
  const stackTail = build.slice(build.indexOf('\n    }\n'));
  need('SKIN', stackTail.includes('.hitTestBehavior(HitTestMode.None)') &&
    stackTail.includes('.focusable(false)') && stackTail.includes('.tabIndex(-1)') &&
    stackTail.includes(".accessibilityLevel('no-hide-descendants')"),
    'build 根容器需 focusable(false)/tabIndex(-1)/hitTest None/no-hide-descendants（皮肤层不占焦点/读屏）');
  need('SKIN', !stackTail.includes('.enabled(false)'),
    'build 根容器不得用 enabled(false) 冻结采集探针');
  need('SKIN', skin.includes('this.webMounted = true;') && skin.includes('this.webMounted = false;'),
    'R25/R26 采样生命周期（webMounted 挂载/卸载）回归');

  // ── B. SCHEDULE（F4）────────────────────────────────────────────────────────
  const close = slice(schedule, 'private closeDetail(): void {', '\n  private chooseEditor(');
  need('SCHEDULE', close.length > 0, '找不到 closeDetail()');
  const oldShortCircuit = /if \(targetId\.length > 0\) \{ ids\.push\(SCHEDULE_ROW_PREFIX \+ targetId\); \}\s*\n\s*ids\.push\(SCHEDULE_LIST_ID\);/;
  need('SCHEDULE', !oldShortCircuit.test(close),
    'closeDetail 仍把列表容器与目标行同帧入候选：旧列表容器兜底先成功短路 scrollToIndex/原行归还');
  need('SCHEDULE', close.includes('if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }\n      else { ids.push(SCHEDULE_LIST_ID); }'),
    'closeDetail 需有原行只等原行、无原行才直接回退列表容器（列表容器兜底仅在必要时使用）');
  need('SCHEDULE', (close.match(/ids\.push\(SCHEDULE_LIST_ID\);/g) ?? []).length === 1,
    'closeDetail 列表容器候选应仅在无原行分支出现一次');
  need('SCHEDULE', close.includes('this.focusAfterRender(ids);'),
    'closeDetail 未触发 focusAfterRender(ids) 焦点归还（旧焦点丢失）');

  const continueFn = slice(schedule, 'private continueFocus(token: number, missed: boolean): void {', '\n  private focusListFallback(');
  need('SCHEDULE', continueFn.length > 0, '找不到 continueFocus()');
  need('SCHEDULE', continueFn.includes('if (index < 0) {\n        this.focusListFallback(token);\n        return;\n      }'),
    'continueFocus 目标行已删除/被筛选掉时未回退列表容器（旧焦点丢失）');
  need('SCHEDULE', continueFn.includes('try { this.listScroller.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}'),
    'continueFocus 虚拟行未挂载缺 scrollToIndex(CENTER) 拉回');
  const scrollAt = continueFn.indexOf('scrollToIndex(index, false, ScrollAlign.CENTER)');
  const boundAt = scrollAt < 0 ? -1 : continueFn.indexOf('if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) {', scrollAt);
  const fallbackAt = boundAt < 0 ? -1 : continueFn.indexOf('if (rowId.length > 0) { this.focusListFallback(token); }', boundAt);
  need('SCHEDULE', scrollAt >= 0 && boundAt > scrollAt && fallbackAt > boundAt,
    'continueFocus 需在 scrollToIndex 后保留 30 帧有效上限，超限才由 focusListFallback 兜底（旧超限丢焦点）');
  need('SCHEDULE', continueFn.includes('if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) {\n      this.scheduleFocusFrame(token);\n      return;\n    }'),
    'continueFocus 逐帧重试缺少有界上限分支（旧无界/超限无兜底）');
  need('SCHEDULE', continueFn.includes('if (rowId.length > 0) { this.focusListFallback(token); }\n    else { this.stopFocusRequest(); }'),
    'continueFocus 超限时需按 rowId 决定回退列表容器或收口（旧焦点丢失）');
  need('SCHEDULE', (schedule.match(/SCHEDULE_FOCUS_MAX_FRAMES/g) ?? []).length >= 4,
    'Schedule 焦点归还逐帧重试缺少有界上限常量/守卫（旧无界）');
  const listFallback = slice(schedule, 'private focusListFallback(token: number): void {', '\n  }\n');
  need('SCHEDULE', listFallback.includes("this.getUIContext().getFocusController().requestFocus(SCHEDULE_LIST_ID);"),
    'focusListFallback 未聚焦列表容器');
  need('SCHEDULE', schedule.includes(".id(SCHEDULE_LIST_ID).focusable(true)"),
    '列表容器兜底焦点目标缺失（id/focusable 回归）');

  // ── C. 行为模型（旧短路对照 / 新可达性）────────────────────────────────────
  const oldOffscreen = modelFocus('old', 'offscreen');
  need('SCHEDULE', oldOffscreen.focal === 'list' && oldOffscreen.scrollCalls === 0 && oldOffscreen.shortCircuited,
    '模型：旧「原行+列表容器」候选应在同帧被列表容器短路（对照失效）');
  const newOffscreen = modelFocus('new', 'offscreen');
  need('SCHEDULE', newOffscreen.focal === 'row:r1' && newOffscreen.scrollCalls === 1 &&
    newOffscreen.attempts >= 2 && newOffscreen.attempts < 30 && !newOffscreen.shortCircuited,
    '模型：新优先级应先 scrollToIndex 拉回再聚焦原行（不得被列表容器短路）');
  const newDeleted = modelFocus('new', 'deleted');
  need('SCHEDULE', newDeleted.focal === 'list' && newDeleted.scrollCalls === 0,
    '模型：目标行被删除/筛选掉时焦点回退列表容器');
  const newStuck = modelFocus('new', 'stuck');
  need('SCHEDULE', newStuck.focal === 'list' && newStuck.attempts === 30 && newStuck.scrollCalls === 1,
    '模型：目标行 30 帧仍不可达时回退列表容器且重试有界（不无限挂起）');
  const newNoTarget = modelFocus('new', 'noTarget');
  need('SCHEDULE', newNoTarget.focal === 'list' && newNoTarget.attempts === 1,
    '模型：无原行（草稿/删除）关闭详情直接聚焦列表容器');

  return fails;
}

function replaceOnce(src, from, to) {
  const at = src.indexOf(from);
  if (at < 0) throw new Error('mutation target missing: ' + from.slice(0, 70));
  return src.slice(0, at) + to + src.slice(at + from.length);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = { skin: read(SKIN), schedule: read(SCHEDULE) };
  const problems = judge(data);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    console.error(`✗ skin-schedule-focus-r32 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R32-1 skin/schedule 焦点：DesktopOriginalSkin 隐藏采样探针 focusable(false)/tabIndex(-1) 不占 Tab/读屏/命中且不用 enabled(false)；Schedule 关闭详情原行优先 scrollToIndex 拉回+聚焦，列表容器仅删除/筛选/超限兜底；R23-15 焦点/滚动/Escape 与 R25/R26 皮肤生命周期保持');

  if (process.argv.includes('--self-test')) {
    const probeHidden = ".focusable(false)\n      .tabIndex(-1)\n      .hitTestBehavior(HitTestMode.None)";
    const scheduleElse = 'if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }\n      else { ids.push(SCHEDULE_LIST_ID); }';
    const mutations = [
      ['旧隐藏探针无 focusable：去掉 probeWeb focusable(false)/tabIndex(-1)',
        (t) => ({ ...t, skin: replaceOnce(t.skin, probeHidden, '.hitTestBehavior(HitTestMode.None)') }),
        /focusable|tabIndex/],
      ['旧隐藏探针无 tabIndex：只保留 focusable(false)',
        (t) => ({ ...t, skin: replaceOnce(t.skin, probeHidden, ".focusable(false)\n      .hitTestBehavior(HitTestMode.None)") }),
        /tabIndex/],
      ['旧冻结写法：probeWeb 用 enabled(false) 替代 focusable/tabIndex',
        (t) => ({ ...t, skin: replaceOnce(t.skin, probeHidden, ".enabled(false)\n      .hitTestBehavior(HitTestMode.None)") }),
        /enabled|focusable|tabIndex/],
      ['旧根容器可聚焦：build 根去掉 focusable(false)/tabIndex(-1)',
        (t) => ({ ...t, skin: replaceOnce(t.skin,
          ".hitTestBehavior(HitTestMode.None)\n    // R32 F3：采集探针只在 webMounted 期间挂载；结束后随状态卸载，原生皮肤层本身永不参与焦点/读屏。\n    .focusable(false)\n    .tabIndex(-1)\n    .accessibilityLevel('no-hide-descendants')",
          ".hitTestBehavior(HitTestMode.None)\n    .accessibilityLevel('no-hide-descendants')") }),
        /根容器|build/],
      ['旧采样结束不卸载：build 无条件挂载 probeWeb',
        (t) => ({ ...t, skin: replaceOnce(t.skin,
          'if (this.webMounted) {\n        this.probeWeb(this.controller, this.generation)\n      }',
          'if (true) {\n        this.probeWeb(this.controller, this.generation)\n      }') }),
        /webMounted|挂载/],
      ['旧可见态回归：去掉 previewVisible 透明语义',
        (t) => ({ ...t, skin: replaceOnce(t.skin, '.opacity(this.previewVisible ? 0 : 1)', '.opacity(1)') }),
        /previewVisible|可见/],
      ['旧 scrollToIndex 被短路：closeDetail 目标行后无条件追加列表容器',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule, scheduleElse,
          'if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }\n      ids.push(SCHEDULE_LIST_ID);') }),
        /短路|列表容器/],
      ['旧无原行兜底丢失：closeDetail 删除 else 列表回退',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule, scheduleElse,
          'if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }') }),
        /无原行|列表容器|兜底/],
      ['旧焦点丢失：closeDetail 不调用 focusAfterRender(ids)',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule, '      this.focusAfterRender(ids);\n', '') }),
        /focusAfterRender|归还/],
      ['旧无拉回：continueFocus 去掉 scrollToIndex',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule,
          'try { this.listScroller.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}', '') }),
        /scrollToIndex/],
      ['旧超限丢焦点：continueFocus 去掉 30 帧后 focusListFallback 兜底',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule,
          'if (rowId.length > 0) { this.focusListFallback(token); }\n    else { this.stopFocusRequest(); }',
          'this.stopFocusRequest();') }),
        /超限|focusListFallback|兜底/],
      ['旧删除不回退：continueFocus 去掉 index<0 focusListFallback',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule,
          'if (index < 0) {\n        this.focusListFallback(token);\n        return;\n      }', '') }),
        /删除|筛选|回退/],
      ['旧无界重试：continueFocus 去掉 MAX 帧上限守卫',
        (t) => ({ ...t, schedule: replaceOnce(t.schedule,
          'if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) {\n      this.scheduleFocusFrame(token);\n      return;\n    }',
          'this.scheduleFocusFrame(token);\n    return;') }),
        /上限|有界|MAX/],
    ];
    let missed = 0;
    for (const [label, mutate, expect] of mutations) {
      let next;
      try {
        next = mutate(data);
      } catch (error) {
        console.error(`✗ 自检：变异锚点未命中（${label}：${error.message}）`);
        missed += 1;
        continue;
      }
      if (next.skin === data.skin && next.schedule === data.schedule) {
        console.error(`✗ 自检：变异未改变源码（${label}）`);
        missed += 1;
        continue;
      }
      const hit = judge(next).some((problem) => expect.test(problem));
      if (!hit) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（旧隐藏探针无 focusable/tabIndex、旧 enabled(false) 冻结、旧根容器可聚焦、旧采样不卸载、旧可见态回归、旧 scrollToIndex 被列表容器短路、旧无原行兜底丢失、旧焦点丢失、旧删除不回退、旧超限/无界丢焦点）。`);
  }
}