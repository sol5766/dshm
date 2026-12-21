#!/usr/bin/env node
/**
 * 门禁：原生时间线额外 WebUI 动作入口（`desktopTimelineOpenWeb`）的口径登记与路由锁定。
 *
 * 【背景】上游 WebUI 时间线/报告面板（dsh-client-ui-trajectory）没有"切回原版壳"的入口；
 * 原生工作台在时间线详情卡保留了一颗逃生按钮，点击走壳层既有 `openWeb(false)` 切回原版
 * WebUI。本轮结论：**不移除、不对齐上游**（上游本无对应物），但把它登记为一条有意保留的
 * 原生侧逃生入口，并锁定路由语义——避免它悄悄长出独立桥方法/插件动作，或被当成已对齐上游。
 *
 * 【离线判据】
 *   ① 时间线面板里这一颗入口是唯一 WebUI 动作：`.key('desktopTimelineOpenWeb')` 点击绑
 *      `this.onWeb`，面板 prop `onWeb: () => void`；
 *   ② 工作台把时间线 `onWeb` 接到既有壳切换 `this.openWeb(false)`，不另注册桥方法；
 *   ③ 面板内没有为该入口调用宿主桥 / cordis 路由 / 插件动作；
 *   ④ 文档登记：PARITY 清单记录该入口键名与"保留待产品确认"的决策，不允许静默消失。
 *
 * 【边界】本门禁不判断按钮 UX 去留（需产品拍板 + 真机复核）；只锁定当前已登记状态不漂移。
 *
 * 用法：
 *   node tools/check-timeline-web-entry.mjs
 *   node tools/check-timeline-web-entry.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = new Set(process.argv.slice(2));

const TIMELINE_PANE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const PARITY_DOC = 'docs/PARITY-AND-PLUGIN-GAPS.md';
const STRING_RESOURCE = 'entry/src/main/resources/base/element/string.json';
const BUTTON_KEY = 'desktopTimelineOpenWeb';
const STRING_NAME = 'desktop_timeline_web_actions';

function readRel(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

/** 纯判据：返回问题串数组。 */
export function judge(input) {
  const problems = [];
  const { pane, workspace, doc, strings } = input;

  // ① 唯一入口键 + 点击绑 this.onWeb + prop 声明。
  const keyCount = pane.split(`.key('${BUTTON_KEY}')`).length - 1;
  if (keyCount !== 1) {
    problems.push(`时间线面板 WebUI 入口键 ${BUTTON_KEY} 出现 ${keyCount} 次（应为 1 次）`);
  }
  if (!pane.includes(`onClick(this.onWeb)`)) {
    problems.push(`时间线面板 ${BUTTON_KEY} 点击未绑定 this.onWeb`);
  }
  if (!/onWeb:\s*\(\)\s*=>\s*void\s*=\s*\(\):\s*void\s*=>\s*\{\}/.test(pane)) {
    problems.push('时间线面板缺少 onWeb: () => void 回调 prop 声明');
  }

  // ② 工作台接线：时间线 onWeb → 既有壳切换 openWeb(false)（锚定其后的 onLink 行，区别于会话面板的同类接线）。
  const timelineWiring = /onWeb: \(\): void => \{ this\.openWeb\(false\); \},\s*\n\s*onLink: \(href: string\): void => this\.openConversationLink\(href\)/;
  if (!timelineWiring.test(workspace)) {
    problems.push('工作台时间线 onWeb 未接到既有壳切换 this.openWeb(false)');
  }

  // ③ 面板内不得为该入口挂宿主桥 / cordis 路由 / 插件动作。
  const bridgeHits = pane.match(/bridge\.\w+|cordis\.|registerAction|publishAction|invokeBridge\(/g);
  if (bridgeHits !== null && bridgeHits.length > 0) {
    problems.push(`时间线面板出现宿主桥/动作调用：${[...new Set(bridgeHits)].join(', ')}（逃生入口只走 onWeb 壳切换）`);
  }

  // ④ 文档登记：键名 + 保留待产品确认的决策口径。
  if (!doc.includes(BUTTON_KEY)) {
    problems.push(`PARITY 清单未登记时间线入口键 ${BUTTON_KEY}（不得静默移除或当已对齐）`);
  }
  if (!/保留|产品确认|待产品/.test(doc)) {
    problems.push('PARITY 清单未记录时间线入口"保留待产品确认"的决策口径');
  }

  // 字符串资源在册。
  if (!strings.includes(`"name": "${STRING_NAME}"`)) {
    problems.push(`字符串资源缺少 ${STRING_NAME}`);
  }
  return problems;
}

function collect() {
  return {
    pane: readRel(TIMELINE_PANE),
    workspace: readRel(WORKSPACE),
    doc: readRel(PARITY_DOC),
    strings: readRel(STRING_RESOURCE)
  };
}

function selfTest() {
  const failures = [];
  const base = collect();
  const expectRed = (label, mutated) => {
    if (judge(mutated).length === 0) failures.push(`${label}：变异体未判红`);
  };

  // 删按钮键。
  expectRed('入口键被删', { ...base, pane: base.pane.replace(`.key('${BUTTON_KEY}')`, ".key('removed')") });
  // 点击脱离 onWeb。
  expectRed('点击脱离 onWeb', { ...base, pane: base.pane.replace('onClick(this.onWeb)', 'onClick(() => {})') });
  // 工作台不接壳切换。
  expectRed('工作台未接 openWeb', { ...base, workspace: base.workspace.replaceAll('onWeb: (): void => { this.openWeb(false); }', 'onWeb: (): void => {}') });
  // 面板长出桥调用。
  expectRed('面板挂宿主桥', { ...base, pane: base.pane + '\nbridge.timelineOpenWeb();' });
  // 文档登记被删。
  expectRed('文档登记缺失', { ...base, doc: base.doc.replaceAll(BUTTON_KEY, 'removed-key') });

  const baseline = judge(base);
  if (baseline.length > 0) failures.push(`基线自检出现失败：${baseline[0]}`);
  if (failures.length > 0) {
    console.error(`❌ 自检失败 ${failures.length} 项`);
    for (const f of failures) console.error(`  · ${f}`);
    process.exit(1);
  }
  console.log('✅ timeline-web-entry 自检通过：唯一入口 / onWeb 路由 / 无桥动作 / 文档登记（全部离线源码核对）');
}

function main() {
  if (ARGS.has('--self-test')) {
    selfTest();
    return;
  }
  let input;
  try {
    input = collect();
  } catch (error) {
    console.error(`❌ 前置文件缺失：${error.message}`);
    process.exit(3);
    return;
  }
  const problems = judge(input);
  if (problems.length > 0) {
    console.error(`❌ timeline-web-entry 未通过 ${problems.length} 项`);
    for (const p of problems) console.error(`  · ${p}`);
    process.exit(1);
    return;
  }
  console.log(`✅ timeline-web-entry 通过：${BUTTON_KEY} 为唯一已登记时间线 WebUI 逃生入口，路由经 onWeb → openWeb(false)，无独立桥动作`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-timeline-web-entry.mjs')) {
  main();
}
