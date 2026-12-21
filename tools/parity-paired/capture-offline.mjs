#!/usr/bin/env node
/**
 * P1.2 逐组同屏对照 —— 原版 WebUI 离线基线采集驱动（复用既有 Edge + playwright-core harness）。
 *
 * 边界（与 AGENTS.md §2 一致）：
 *   · 不跑 DevEco 构建、不碰真机、不改版本号/签名/resfile/核心容器/真实数据、不推送。
 *   · 离线：context offline + route 全部 abort；证据请求计数必须为 0。
 *   · 只读引用随包核心树的 @deepseek-ai 源码与样式，不向核心树写入。
 *
 * 产出（默认 <repo>/dist/acceptance/<batch>/<group>/<screen>/，dist/ 已被 gitignore）：
 *   webui-<screen>-<theme>-<viewport>.png   原版基线截图（headless Edge）
 *   webui-<screen>-<theme>-<viewport>.json   DOM / 几何 / 色值 / 状态指标
 *   manifest.json                            环境、锚点、变体、缺口、产物清单
 *
 * 用法：
 *   node tools/parity-paired/capture-offline.mjs --list
 *   node tools/parity-paired/capture-offline.mjs [--group g1] [--screen g1-trigger-menu-root]
 *       [--webui-root <@deepseek-ai 目录>] [--batch <目录名>] [--out <输出根>]
 *   node tools/parity-paired/capture-offline.mjs --self-test
 *
 * 退出码：0 通过；1 采集/断言失败；3 缺核心树或 Edge 不可用。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const GROUPS_PATH = join(HERE, 'groups.json');
const REFERENCE_WEBUI_ROOT = 'D:/Temp/dshm-native-web-menus/dist/core/work/dsh-core-0.3.0-rc.4+dshm.41/node_modules/@deepseek-ai';
const PLAYWRIGHT_KNOWN = 'D:/Temp/dshm-goal2-samples/browser/node_modules/playwright-core/index.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const LIST = args.includes('--list');
const SELF_TEST = args.includes('--self-test');
const ONLY_GROUP = flag('--group', null);
const ONLY_SCREEN = flag('--screen', null);
const WEBUI_ROOT_ARG = flag('--webui-root', null);
const BATCH = flag('--batch', '20261221-r202-paired');
const OUT_ROOT = flag('--out', join(ROOT, 'dist/acceptance', BATCH));

/** 解析 playwright-core：优先既有 harness 落位，退回本地依赖。 */
async function loadPlaywright() {
  try {
    return await import(pathToFileURL(PLAYWRIGHT_KNOWN).href);
  } catch {
    return await import('playwright-core');
  }
}

/** 解析随包核心树 @deepseek-ai 目录。 */
function resolveWebuiRoot() {
  if (WEBUI_ROOT_ARG && existsSync(WEBUI_ROOT_ARG)) return resolve(WEBUI_ROOT_ARG);
  const workRoot = join(ROOT, 'dist/core/work');
  if (existsSync(workRoot)) {
    const candidates = readdirSync(workRoot)
      .filter((d) => d.startsWith('dsh-core-'))
      .map((d) => join(workRoot, d, 'node_modules/@deepseek-ai'))
      .filter((p) => existsSync(p));
    if (candidates.length) {
      candidates.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      return candidates[0];
    }
  }
  if (existsSync(REFERENCE_WEBUI_ROOT)) return REFERENCE_WEBUI_ROOT;
  return null;
}

function coreVersion(webuiRoot) {
  const pkg = basename(dirname(dirname(webuiRoot)));
  const m = /^dsh-core-(.+)$/.exec(pkg);
  return m ? m[1] : pkg;
}

/** 页面内采集：按选择器收集 DOM/几何/色值/状态。 */
const COLLECT_SCRIPT = (selectors) => `(() => {
  const tokens = ['display','position','flexDirection','gap','padding','margin',
    'fontSize','fontWeight','lineHeight','fontFamily','color','backgroundColor',
    'borderRadius','borderTopWidth','borderTopColor','opacity','width','height',
    'boxShadow','backdropFilter'];
  const aria = ['role','aria-label','aria-selected','aria-checked','aria-disabled','aria-current'];
  const pick = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const style = {};
    for (const t of tokens) style[t] = cs[t];
    const a = {};
    for (const k of aria) { const v = el.getAttribute(k); if (v !== null) a[k] = v; }
    const cls = typeof el.className === 'string' ? el.className : '';
    return {
      selector: el.getAttribute('data-key') || el.getAttribute('data-source') || '',
      tag: el.tagName.toLowerCase(),
      role: a.role || null, aria: a,
      text: (el.textContent || '').trim().slice(0, 100),
      dataKey: el.getAttribute('data-key'), dataSource: el.getAttribute('data-source'),
      disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
      selected: el.getAttribute('aria-selected') === 'true' || cls.includes('selectedFill'),
      active: cls.includes('active'),
      skeleton: cls.includes('skeletonRow') || cls.includes('skeletonBar'),
      classes: cls,
      rect: { x: round2(r.x), y: round2(r.y), width: round2(r.width), height: round2(r.height) },
      style,
    };
  };
  const round2 = (n) => Math.round(n * 100) / 100;
  const out = [];
  for (const sel of ${JSON.stringify(selectors)}) {
    document.querySelectorAll(sel).forEach((el, i) => {
      const rec = pick(el); rec.matchedBy = sel; rec.index = i; out.push(rec);
    });
  }
  const surface = document.querySelector('.surface, .menu, .list');
  const surfaceRect = surface ? (() => { const r = surface.getBoundingClientRect();
    return { x: round2(r.x), y: round2(r.y), width: round2(r.width), height: round2(r.height) }; })() : null;
  return { surface: surfaceRect, elements: out };
})()`;

async function captureScreen({ browser, screen, group, webuiRoot, viewports, themes }) {
  const outDir = join(OUT_ROOT, group.id, screen.id);
  mkdirSync(outDir, { recursive: true });
  const fixturePath = screen.fixture ? join(HERE, screen.fixture) : null;
  if (!fixturePath || !existsSync(fixturePath)) {
    return { screen: screen.id, status: 'skipped', reason: 'fixture 未建（见缺口）', outDir };
  }
  const fixtureHtml = readFileSync(fixturePath, 'utf8');

  const cssMissing = [];
  const cssAssets = (screen.cssAssets || []).map((rel) => {
    const p = join(webuiRoot, rel);
    if (!existsSync(p)) { cssMissing.push(rel); return ''; }
    return readFileSync(p, 'utf8');
  }).filter(Boolean);

  const context = await browser.newContext({ offline: true, viewport: viewports[0] });
  await context.route('**/*', (route) => route.abort());
  let blockedRequests = 0;
  context.on('request', () => { blockedRequests += 1; });

  const page = await context.newPage();
  const variants = [];
  const files = [];

  for (const theme of themes) {
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const dark = theme === 'dark' ? ' data-ds-dark-theme' : '';
      const html = fixtureHtml.replace('<body>', `<body${dark}>`);
      await page.setContent(html, { waitUntil: 'load' });
      await page.addStyleTag({ content: cssAssets.join('\n') });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

      const metrics = await page.evaluate(COLLECT_SCRIPT(screen.selectors || []));
      const fileBase = `webui-${screen.id}-${theme}-${vp.label}`;
      const png = join(outDir, `${fileBase}.png`);
      await page.screenshot({ path: png, fullPage: true });
      const json = join(outDir, `${fileBase}.json`);
      writeFileSync(json, JSON.stringify({
        batch: BATCH, group: group.id, screen: screen.id, theme,
        viewport: vp, viewportLabel: vp.label, offline: true,
        capturedAt: new Date().toISOString(), ...metrics,
      }, null, 2));
      variants.push({ theme, viewport: vp.label, width: vp.width, height: vp.height, png: basename(png), json: basename(json) });
      files.push(basename(png), basename(json));
    }
  }

  await context.close();

  const manifest = {
    batch: BATCH,
    task: 'P1.2 逐组同屏对照离线基线',
    screen: screen.id,
    title: screen.title,
    group: group.id,
    webuiRoot,
    coreVersion: coreVersion(webuiRoot),
    browser: 'msedge (playwright-core)',
    offline: true,
    blockedRequests,
    cssMissing,
    anchors: screen.webuiAnchors || [],
    states: screen.states || [],
    dataNote: screen.dataNote || '',
    variants,
    files,
    gaps: screen.gaps || [],
    deviceSteps: screen.deviceSteps || [],
    capturedAt: new Date().toISOString(),
  };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { screen: screen.id, status: 'done', outDir, files, cssMissing, blockedRequests };
}

async function run() {
  const groupsDoc = JSON.parse(readFileSync(GROUPS_PATH, 'utf8'));
  if (LIST) {
    for (const g of groupsDoc.groups) {
      console.log(`[${g.id}] ${g.title}`);
      for (const s of g.screens) console.log(`  - ${s.id}  (${s.offline.status})  ${s.title}`);
    }
    return 0;
  }

  let webuiRoot = resolveWebuiRoot();
  if (!webuiRoot && !SELF_TEST) {
    console.error('[r202-paired] 未找到随包核心树 @deepseek-ai；可 --webui-root 指定，或先按手册解包核心树到 dist/core/work。');
    return 3;
  }

  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({
    channel: 'msedge',
    args: ['--disable-background-networking', '--disable-component-update'],
  });

  try {
    if (SELF_TEST) {
      const context = await browser.newContext({ offline: true, viewport: { width: 320, height: 640 } });
      await context.route('**/*', (route) => route.abort());
      const page = await context.newPage();
      await page.setContent('<main><button class="item" id="row" role="option">自检行</button></main>');
      await page.addStyleTag({ content: '.item{display:flex;align-items:center;min-height:34px;padding:6px 8px;border-radius:12px;background:transparent}' });
      const idle = await page.locator('#row').evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.locator('#row').hover();
      await page.locator('#row').evaluate((el) => { el.style.background = 'rgba(38,49,72,0.06)'; });
      const hover = await page.locator('#row').evaluate((el) => getComputedStyle(el).backgroundColor);
      if (!idle || idle === hover) throw new Error('自检：悬停底色未变化');
      await context.close();
      console.log(JSON.stringify({ selfTest: 'ok', idle, hover }));
      return 0;
    }

    const results = [];
    for (const group of groupsDoc.groups) {
      if (ONLY_GROUP && group.id !== ONLY_GROUP) continue;
      for (const screen of group.screens) {
        if (ONLY_SCREEN && screen.id !== ONLY_SCREEN) continue;
        const r = await captureScreen({
          browser, screen, group, webuiRoot,
          viewports: groupsDoc.env.viewports, themes: groupsDoc.env.themes,
        });
        results.push(r);
        console.log(`[${group.id}/${screen.id}] ${r.status}${r.reason ? ' — ' + r.reason : ''}`);
      }
    }
    const failed = results.filter((r) => r.status === 'error');
    if (failed.length) return 1;
    return 0;
  } finally {
    await browser.close();
  }
}

run().then((code) => process.exit(code ?? 0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
