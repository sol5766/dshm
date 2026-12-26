#!/usr/bin/env node
/**
 * 门禁：entry / phone / tablet 三套原生壳对 WebUI 暴露的**桥能力必须对齐**。
 *
 * 【为什么要有这一条】WebUI 是同一份前端包，三个壳各自注册
 * `javaScriptProxy({ object: __DSHM_BRIDGES__, methodList: [...] })`。垫片调用方式统一是
 * `typeof b.xxx === 'function' ? b.xxx() : 退化路径`，所以**少登记一个方法不会报错**，
 * 只会让某个能力在某一端悄悄失效（真机先例：entry 漏 `platformPcMode`，侧栏每 300ms
 * 打一次 "native proxy object not found"，见 tools/check-bridge-methodlist.mjs 头注）。
 *
 * 【判据（三层）】
 *  ① 单文件自洽：`b.x(` 调用 ⊆ methodList；methodList ⊆ bridge 定义（'x': ( / function / async）。
 *  ② 跨端对齐：**任一端的垫片会调用**的方法，三端都必须**登记**。
 *     例外必须写进 `DEVICE_ONLY`（带理由），否则判红 —— 让"这台设备确实做不到"成为
 *     显式决定，而不是迁移时漏掉。
 *  ③ 反向：一端登记而另一端没有的，同样按 ② 处理（已声明能力多报或少报都判红）。
 *
 * 退出码：0 通过；1 有未登记的差异；3 环境受阻（文件缺失）。
 *
 * 用法：
 *   node tools/check-bridge-parity.mjs            # 打印矩阵并判定
 *   node tools/check-bridge-parity.mjs --matrix   # 只打印矩阵
 *   node tools/check-bridge-parity.mjs --self-test  # 注入变异体，必须判红
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SHELLS = {
  entry: 'entry/src/main/ets/pages/WebApp.ets',
  phone: 'phone/src/main/ets/pages/WebApp.ets',
  tablet: 'tablet/src/main/ets/pages/WebApp.ets'
};

/** 平台差异逐项列出实际承载的壳。缺失、多注册或同组调用不一致都判红。 */
const DEVICE_ONLY = {
  platformBackgroundTransfer: { sides: ['phone', 'tablet'], reason: '后台传输授权与手持保活由手机/平板壳管理（main 1.2.0 tablet 亦注册）' },
  probeOfficePreview: { sides: ['phone', 'tablet'], reason: '手持端由 OfficeSheet 探测可用性，桌面端直接使用系统预览' },
  openWebAccountMenu: { sides: ['tablet'], reason: '平板壳保留账号菜单，桌面壳使用统一动作菜单' },
  openCompanion: { sides: ['entry'], reason: '语音伴随悬浮条入口只在桌面壳（仅 entry 声明 CompanionAbility，手机/平板无此承载）' },
  startScan: { sides: ['phone'], reason: '扫码入口只在手机壳（相机扫码）；平板/PC 用系统文件或文本粘贴' },
  platformSingleScreen: { sides: ['phone'], reason: '折叠屏单屏判定只与手机壳相关；entry 侧 tablet/PC 恒为多屏口径' },
  openWebPicker: { sides: ['entry'], reason: '桌面壳的原生目录选择面板；手机壳没有对应面板，WebUI 走自身控件' },
  updateWebPicker: { sides: ['entry'], reason: '同上：只在原生目录选择面板打开时更新' },
  closeWebPicker: { sides: ['entry'], reason: '同上：只在原生目录选择面板打开时关闭' },
  openWebActionMenu: { sides: ['entry'], reason: '桌面壳的原生动作菜单面板；手机壳走 WebUI 自身菜单' },
  allowTitleDrag: { sides: ['entry', 'tablet'], reason: 'main 1.2.0 Web 标题栏拖拽（usesWebTitle）只在桌面/平板壳注册；手机壳无自绘 Web 标题栏' },
  titleButtonInset: { sides: ['entry', 'tablet'], reason: '同上：Web 标题栏右侧保留位仅桌面/平板壳使用' },
  tabletSafeArea: { sides: ['tablet'], reason: '平板安全区查询只由平板壳注册；桌面/手机壳不暴露' },
  writeGlassDiag: { sides: ['entry', 'tablet'], reason: '沉浸材质诊断写盘只在桌面与平板壳（docs/280 的排查钩子）' },
  /* 以下五项按 hostcore/app/dshm-plugin-compat.js PLUGIN_BRIDGE_CAPABILITIES 真源：仅手机壳承载。 */
  openUiStyleSwitch: { sides: ['phone'], reason: '移动端界面风格切换入口只在手机壳；桌面/平板保持原侧栏' },
  platformActiveHost: { sides: ['phone'], reason: '活动主机标识只在手机壳；桌面/平板按本机处理，不走原生活动主机' },
  platformActiveHostName: { sides: ['phone'], reason: '活动主机名只在手机壳；桌面/平板原生侧不维护主机名' },
  platformSetActiveHost: { sides: ['phone'], reason: '活动主机切换只在手机壳；桌面/平板不切活动主机' },
  setHorizontalGesture: { sides: ['phone'], reason: '横向手势阻塞标记只在手机壳；桌面/平板不接管横向内容手势' },
  /* 三端保留兼容入口：compat manifest openCloudSync shells=['entry','phone','tablet']。
     账号菜单注入垫片已按产品口径下线（entry 7139-7146 / tablet 7099-7106，脚本注册被注释），
     实际云同步状态走 cloudSyncState/Action 两桥；壳内垫片调用标志不做三端一致约束（compat 豁免仅作用于 RC/R- 一致性，
     登记侧别与单文件自洽仍强制）。 */
  openCloudSync: {
    sides: ['entry', 'phone', 'tablet'],
    compat: true,
    reason: '三端保留兼容桥；菜单注入垫片已下线，状态/动作走 cloudSyncState/Action，壳内调用标志免一致'
  }
};

function readShell(file) {
  const path = join(ROOT, file);
  if (!existsSync(path)) { return undefined; }
  const source = readFileSync(path, 'utf8');
  const listMatch = source.match(/methodList:\s*\[([\s\S]*?)\]/);
  const list = listMatch === null ? [] :
    Array.from(listMatch[1].matchAll(/'([A-Za-z0-9_]+)'/g), (match) => match[1]);
  const defs = new Set(Array.from(
    source.matchAll(/'([A-Za-z0-9_]+)'\s*:\s*(?:\(|function|async|new\s)/g), (match) => match[1]));
  const calls = new Set(Array.from(
    source.matchAll(/\bb\.([A-Za-z0-9_]+)\s*\(/g), (match) => match[1]));
  return { name: file, list, set: new Set(list), defs, calls };
}

function analyse(shell) {
  const problems = [];
  for (const called of shell.calls) {
    if (!shell.set.has(called)) {
      problems.push(`${shell.name}：垫片调用了未登记的桥方法 ${called}`);
    }
  }
  for (const registered of shell.list) {
    if (!shell.defs.has(registered)) {
      problems.push(`${shell.name}：methodList 登记了但 bridges 里没有定义 ${registered}`);
    }
  }
  return problems;
}

function parity(shells) {
  const problems = [];
  const union = new Set(Object.keys(DEVICE_ONLY));
  for (const shell of Object.values(shells)) {
    for (const name of shell.calls) { union.add(name); }
    for (const name of shell.list) { union.add(name); }
  }
  const rows = [];
  for (const name of Array.from(union).sort()) {
    const row = { name };
    for (const [side, shell] of Object.entries(shells)) {
      const registered = shell.set.has(name);
      const called = shell.calls.has(name);
      row[side] = registered ? (called ? 'RC' : 'R-') : (called ? '?C' : '--');
    }
    rows.push(row);
    const expected = DEVICE_ONLY[name]?.sides ?? Object.keys(SHELLS);
    const actual = Object.keys(SHELLS).filter(side => shells[side].set.has(name));
    const compat = DEVICE_ONLY[name]?.compat === true;
    const callUniform = new Set(actual.map(side => row[side])).size <= 1;
    if (actual.length !== expected.length || expected.some(side => !actual.includes(side)) ||
        (!compat && !callUniform)) {
      problems.push(`${name}：期望 ${expected.join('/')}，实测 entry=${row.entry} phone=${row.phone} tablet=${row.tablet}`);
    }
  }
  return { rows, problems };
}

function main(argv) {
  if (argv.includes('--self-test')) { return selfTest(); }
  const shells = {};
  for (const [side, file] of Object.entries(SHELLS)) {
    const shell = readShell(file);
    if (shell === undefined) {
      console.error(`环境受阻：找不到 ${file}`);
      return 3;
    }
    shells[side] = shell;
  }
  console.log('# 桥能力矩阵（R=已登记 C=垫片会调用 ·=缺失 ?=调用了却没登记）');
  console.log('方法名'.padEnd(28) + 'entry  phone  tablet');
  const { rows, problems } = parity(shells);
  if (argv.includes('--matrix')) {
    for (const row of rows) {
      console.log(row.name.padEnd(28) + row.entry.padEnd(7) + row.phone.padEnd(7) + row.tablet);
    }
  }
  const localProblems = Object.values(shells).flatMap(analyse);
  const all = [...localProblems, ...problems];
  console.log(`\n方法总数 ${rows.length} · entry ${shells.entry.list.length} · phone ${shells.phone.list.length} · tablet ${shells.tablet.list.length}` +
    ` · DEVICE_ONLY ${Object.keys(DEVICE_ONLY).length}`);
  if (all.length === 0) {
    console.log('✅ 通过：三端桥能力对齐（平台差异都已在 DEVICE_ONLY 里声明）。');
    return 0;
  }
  console.error('❌ 桥能力不一致：');
  for (const problem of all) { console.error('  · ' + problem); }
  return 1;
}

/**
 * 判定器自检：
 *  ① 把 entry 的 methodList 里删掉一个（phone 仍在用的）方法 → 矩阵必须判红；
 *  ② 给 phone 塞一个三端都没有的登记名 → 必须判红（未声明的单端能力）；
 *  ③ 构造一次"调用了却没登记" → 单文件自洽检查必须判红。
 */
function selfTest() {
  const entry = readShell(SHELLS.entry);
  const phone = readShell(SHELLS.phone);
  const tablet = readShell(SHELLS.tablet);
  if (entry === undefined || phone === undefined || tablet === undefined) {
    console.error('自检失败：读不到三个 WebApp.ets');
    return 1;
  }
  if (parity({ entry, phone, tablet }).problems.length) return 1;
  for (const [side, missing] of [['tablet', 'probeOfficePreview'], ['phone', 'platformBackgroundTransfer']]) {
    const shells = { entry, phone, tablet };
    const list = shells[side].list.filter(name => name !== missing);
    shells[side] = { ...shells[side], list, set: new Set(list) };
    if (!parity(shells).problems.some(problem => problem.includes(missing))) {
      console.error('自检失败：未发现遗漏的设备能力 ' + missing);
      return 1;
    }
  }
  const dropped = { ...entry, list: entry.list.filter((name) => name !== 'platformViewWidth') };
  dropped.set = new Set(dropped.list);
  const caughtDrop = parity({ entry: dropped, phone, tablet }).problems.some((problem) => problem.includes('platformViewWidth'));
  if (!caughtDrop) {
    console.error('自检失败：删掉一端的方法后矩阵没有判红');
    return 1;
  }
  const extra = { ...phone, list: [...phone.list, 'fakePhoneOnly'] };
  extra.set = new Set(extra.list);
  const caughtExtra = parity({ entry, phone: extra, tablet }).problems.some((problem) => problem.includes('fakePhoneOnly'));
  if (!caughtExtra) {
    console.error('自检失败：未声明的单端能力没有判红');
    return 1;
  }
  const expanded = { ...phone, list: [...phone.list, 'openCompanion'] };
  expanded.set = new Set(expanded.list);
  const caughtExpanded = parity({ entry, phone: expanded, tablet }).problems.some((problem) => problem.includes('openCompanion'));
  if (!caughtExpanded) {
    console.error('自检失败：entry-only 的 openCompanion 在手机壳多注册后矩阵没有判红');
    return 1;
  }
  const dropCompat = { ...tablet, list: tablet.list.filter((name) => name !== 'openCloudSync') };
  dropCompat.set = new Set(dropCompat.list);
  const caughtCompat = parity({ entry, phone, tablet: dropCompat }).problems.some((problem) => problem.includes('openCloudSync'));
  if (!caughtCompat) {
    console.error('自检失败：兼容桥 openCloudSync 从一端漏登记后矩阵没有判红');
    return 1;
  }
  const ghost = { ...entry, calls: new Set([...entry.calls, 'ghostMethod']) };
  const caughtGhost = analyse(ghost).some((problem) => problem.includes('ghostMethod'));
  if (!caughtGhost) {
    console.error('自检失败：调用了未登记的方法没有判红');
    return 1;
  }
  console.log('✅ 自检通过：删一端方法 / 未声明的单端能力 / 调用未登记 都会判红。');
  return 0;
}

process.exit(main(process.argv.slice(2)));
