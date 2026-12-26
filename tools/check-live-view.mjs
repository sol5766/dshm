#!/usr/bin/env node
/**
 * 门禁：实况窗暂未获得开放能力权限，三端必须停用相关能力声明，仅保留“权限申请中”提示。
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');
const rel = (p) => join(ROOT, p);
const read = (p) => existsSync(rel(p)) ? readFileSync(rel(p), 'utf8') : '';

function sourceFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (name.endsWith('.ets')) out.push(full);
  }
  return out;
}

function loadWorld() {
  const activeSources = ['platform/src/main', 'entry/src/main', 'tablet/src/main', 'phone/src/main']
    .flatMap((dir) => sourceFiles(rel(dir)))
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }));
  return {
    lvPath: 'platform/src/main/ets/system/LiveView.ets',
    lvDisabled: 'platform/disabled-features/live-view/LiveView.ets.disabled',
    /* 2026-12-25：唯一允许调用 LiveViewKit 的调试模块（面板仅挂在 phone/tablet 诊断页）。 */
    debugLvSource: 'platform/src/main/ets/notify/LiveViewDebug.ets',
    debugLvText: read('platform/src/main/ets/notify/LiveViewDebug.ets'),
    phoneModule: read('phone/src/main/module.json5'),
    tabletModule: read('tablet/src/main/module.json5'),
    index: read('platform/src/main/ets/Index.ets'),
    panel: read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'),
    host: read('hostcore/app/dshm-floating.cjs'),
    icons: ['entry', 'tablet', 'phone'].map((shell) => `platform/disabled-features/live-view/${shell}-dshm_live_capsule.png`),
    activeIcons: ['entry', 'tablet', 'phone'].map((shell) => `${shell}/src/main/resources/rawfile/dshm_live_capsule.png`),
    activeSources,
  };
}

function checkWorld(w) {
  const bad = [];
  const need = (cond, message) => { if (!cond) bad.push(message); };
  need(!existsSync(rel(w.lvPath)), 'LiveView.ets 不得继续参与当前构建');
  need(existsSync(rel(w.lvDisabled)), '需保留已停用的 LiveView 实现以便后续权限获批后恢复');
  need(!w.index.includes('LiveViewService'), 'platform Index.ets 不得导出 LiveViewService');
  need(w.debugLvText.length > 0, '缺少实况窗调试接入模块 LiveViewDebug.ets');
  need(w.debugLvText.includes("import { liveViewManager } from '@kit.LiveViewKit'"),
    'LiveViewDebug.ets 缺少 LiveViewKit 调试封装');
  need(w.debugLvText.includes('nodeIcons: [CAPSULE_ICON, CAPSULE_ICON]'),
    'LiveViewDebug PROGRESS layoutData 必须带 nodeIcons（API 26 真机必填）');
  need(w.debugLvText.includes('backgroundColor: BAR_COLOR'),
    'LiveViewDebug capsule 必须带 backgroundColor（API 26 真机必填）');
  for (const [label, text] of [['phone', w.phoneModule], ['tablet', w.tabletModule]]) {
    need(text.includes('"name": "client_id"') && text.includes('"value": "6917614360926110054"'),
      `${label} module.json5 缺少 Push Kit client_id（正式 App ID）`);
  }
  for (const source of w.activeSources) {
    const isDebugLv = source.file === rel(w.debugLvSource);
    if (!isDebugLv) {
      need(!source.text.includes('@kit.LiveViewKit'), `${source.file} 仍声明 LiveViewKit 开放能力`);
    }
    need(!source.text.includes('LiveViewService'), `${source.file} 仍接线 LiveViewService`);
    if (source.file.includes('/entry/src/')) {
      need(!source.text.includes('LiveViewDebug'), '2in1/entry 不得挂载实况窗调试面板');
    }
  }
  for (const icon of w.activeIcons) need(!existsSync(rel(icon)), `${icon} 仍留在活动资源中`);
  for (const icon of w.icons) need(existsSync(rel(icon)), `缺少停用实况窗资源备份：${icon}`);
  need(w.panel.includes('title: \'实况窗\''), '鸿蒙特性设置缺少实况窗说明项');
  need(w.panel.includes('权限申请中，后续开放'), '鸿蒙特性设置需显示权限申请中文案');
  need(!w.panel.includes('saveLiveView'), '权限未获批前不得保留实况窗开关写入逻辑');
  need(!w.panel.includes('liveViewEnabled'), '权限未获批前面板不得声明/操作 liveViewEnabled');
  need(!w.host.includes('liveViewEnabled'), '宿主不得保留 liveViewEnabled 字段');
  need(!w.host.includes('LiveViewService'), '宿主不得引用 LiveViewService');
  need(!w.host.includes('实况窗'), '宿主不得保留实况窗相关实现');
  return bad;
}

const world = loadWorld();
const violations = checkWorld(world);
if (violations.length > 0) {
  console.error('check-live-view：FAIL');
  for (const v of violations) console.error('  ✗ ' + v);
  process.exit(1);
}
console.log('check-live-view：OK（三端已停用产品实况窗能力声明，仅保留权限申请中提示；LiveViewKit 仅允许调试模块）');

if (SELF_TEST) {
  const mutants = [
    ['恢复 LiveView.ets', (w) => { w.lvPath = w.lvDisabled; }],
    ['恢复 Index 导出', (w) => { w.index += '\nexport { LiveViewService } from "./system/LiveView";'; }],
    ['恢复面板切换开关', (w) => { w.panel += '\nsaveLiveView liveViewEnabled'; }],
    ['恢复宿主实况窗字段', (w) => { w.host += '\nconst liveViewEnabled = false;'; }],
    ['移除权限申请文案', (w) => { w.panel = w.panel.replace('权限申请中，后续开放', '已开放'); }],
    ['恢复活动图标', (w) => { w.activeIcons = [w.icons[0]]; }],
    ['恢复三端 LiveViewKit 接线', (w) => { w.activeSources.push({ file: 'shell', text: "import { LiveViewService } from 'platform';" }); }],
    ['普通壳声明 LiveViewKit', (w) => { w.activeSources.push({ file: rel('phone/src/main/ets/mobile/MobileShell.ets'), text: "import { liveViewManager } from '@kit.LiveViewKit';" }); }],
    ['删除调试模块', (w) => { w.debugLvText = ''; }],
    ['2in1/entry 挂载调试面板', (w) => { w.activeSources.push({ file: rel('entry/src/main/ets/pages/WebApp.ets'), text: 'LiveViewDebugPanel()' }); }],
  ];
  let failed = 0;
  for (const [name, mutate] of mutants) {
    const copy = {
      ...world,
      activeSources: [...world.activeSources],
      activeIcons: [...world.activeIcons],
      icons: [...world.icons],
    };
    mutate(copy);
    const v = checkWorld(copy);
    if (v.length === 0) { console.error('  ✗ 变异体未被判红：' + name); failed += 1; }
    else console.log('  ✓ 变异体判红：' + name + '（' + v[0].slice(0, 90) + '）');
  }
  if (failed > 0) {
    console.error('check-live-view --self-test：FAIL（' + failed + ' 个变异体漏检）');
    process.exit(1);
  }
  console.log('check-live-view --self-test：OK（' + mutants.length + ' 个变异体全判红）');
}
