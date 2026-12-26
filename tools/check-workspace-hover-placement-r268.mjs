#!/usr/bin/env node
/**
 * R268 工作区行 HoverCard compact 落位单测（离线，Node 20 可跑；Node 22/23+ 走官方 stripTypeScriptTypes）。
 *
 * 真源：WebUI `HoverCard.module.css:20-60`
 *   position-area: inline-end span-block-end; inset: 0 8px 8px;
 *   position-try-fallbacks: flip-inline, --low, --low flip-inline, --below, --above, --held;
 * 顺序：右顶 → 左顶 → 右底 → 左底 → 下 → 上 → 右下保持（--held）。
 * 前六项要求整张卡落在视口 8vp 安全边界内且不覆盖锚点；held 贴视口 bottom/end 8vp（可盖锚点）。
 * 期望值来自对原版 CSS 的无头 Chromium 实测（含 below 横向安全夹取与 held 的 8vp 边距口径）。
 *
 * 用法：
 *   node tools/check-workspace-hover-placement-r268.mjs              # 直接门禁
 *   node tools/check-workspace-hover-placement-r268.mjs --self-test  # 变异自检（必须逐条判红）
 *
 * 退出码：0 通过；1 判红；3 自检基线不绿或变异体未判红（门禁不可信）。
 */
import { readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'entry/src/main/ets/desktop/DesktopHoverCardPlacement.ets');
const SELF_TEST = process.argv.includes('--self-test');

/** Node 20 回退：手写正则去类型标注（受控文件只用到基础标注）。 */
function stripTypesLegacy(source) {
  let code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  code = code.replace(/^export\s+interface\s+\w+\s*\{[\s\S]*?\n\}/gm, '');
  code = code.replace(/^export\s+type\s+[\s\S]*?;\s*$/gm, '');
  code = code.replace(/^export\s+/gm, '');
  const simple = '(?:number|string|boolean|void|DesktopHoverCard[A-Za-z]+(?:\\s*\\|\\s*undefined)?)';
  const ann = new RegExp(`([A-Za-z_$][\\w$]*)(\\s*):\\s*${simple}(?=\\s*(?:[,)=;=]|=>))`, 'g');
  code = code.replace(ann, '$1$2');
  code = code.replace(/\)\s*:\s*[^{]+\{/g, ') {');
  return code;
}

/**
 * 去类型：Node 22.6+ / 23 / 24 用 `node:module.stripTypeScriptTypes(..., { mode: 'strip' })`
 * （与 check-phone-shell-parity-2 / check-action-card-structure 同一技法）；Node 20 或
 * 官方擦除在本宿主不可用（如 --jitless 无 WebAssembly）时回退手写擦除，隔离宿主版本差异。
 */
function stripTypes(source) {
  let code;
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    try {
      code = nodeModule.stripTypeScriptTypes(source, { mode: 'strip' });
    } catch (_) {
      code = stripTypesLegacy(source);
    }
  } else {
    code = stripTypesLegacy(source);
  }
  return code.replace(/^\s*export\s+/gm, '');
}

function loadModule(source) {
  const js = stripTypes(source) + '\nreturn { DESKTOP_HOVER_CARD_WIDTH, DESKTOP_HOVER_CARD_SAFE_INSET, ' +
    'DESKTOP_HOVER_CARD_GAP, desktopHoverCardCompactPlacement };';
  return new Function(js)();
}

/** 判定受控源码；返回问题列表（空数组 = 通过）。 */
function judge(source) {
  const problems = [];
  const check = (label, cond, detail = '') => {
    if (!cond) problems.push(`✗ ${label}${detail ? ' — ' + detail : ''}`);
  };

  if (typeof source !== 'string' || source.trim().length === 0) {
    problems.push('✗ 缺少受检文件：entry/src/main/ets/desktop/DesktopHoverCardPlacement.ets');
    return problems;
  }

  let api;
  try {
    api = loadModule(source);
  } catch (error) {
    problems.push('✗ 落位模块无法加载：' + (error && error.message ? error.message : error));
    return problems;
  }

  const { DESKTOP_HOVER_CARD_WIDTH: W, DESKTOP_HOVER_CARD_SAFE_INSET: M, desktopHoverCardCompactPlacement: place } = api;
  check('卡宽常量 244', W === 244, String(W));
  check('安全边距常量 8', M === 8, String(M));

  const near = (a, b) => Math.abs(a - b) < 0.01;
  const rect = (left, top, width, height) => ({ left, top, width, height });
  const viewport = (width, height) => ({ width, height });
  const expectPlacement = (label, vp, anchor, cardH, kind, x, y) => {
    const r = place(anchor, vp, cardH, W);
    if (r === undefined) { problems.push(`✗ ${label}：返回 undefined`); return; }
    check(label + ' 落点类型', r.kind === kind, `期望 ${kind}，实得 ${r.kind}`);
    check(label + ' x', near(r.x, x), `期望 ${x}，实得 ${r.x}`);
    check(label + ' y', near(r.y, y), `期望 ${y}，实得 ${r.y}`);
    // offset 必须能还原到最终落点（相对 ArkUI placement 默认落点）
    const ax = anchor.left; const ay = anchor.top;
    const ar = ax + anchor.width; const ab = ay + anchor.height;
    let dx = 0; let dy = 0;
    if (kind === 'right-top') { dx = ar + 8; dy = ay; }
    else if (kind === 'left-top') { dx = ax - 8 - W; dy = ay; }
    else if (kind === 'right-bottom' || kind === 'held') { dx = ar + 8; dy = ab - cardH; }
    else if (kind === 'left-bottom') { dx = ax - 8 - W; dy = ab - cardH; }
    else if (kind === 'below') { dx = ax; dy = ab + 8; }
    else if (kind === 'above') { dx = ax; dy = ay - 8 - cardH; }
    check(label + ' offset 还原', near(dx + r.offset.x, r.x) && near(dy + r.offset.y, r.y),
      `default(${dx},${dy}) + offset(${r.offset.x},${r.offset.y}) != (${r.x},${r.y})`);
  };

  // —— 原版 CSS 无头 Chromium 实测对应的主路径 ——
  expectPlacement('右顶', viewport(1200, 800), rect(300, 100, 240, 32), 80, 'right-top', 548, 100);
  expectPlacement('右侧越界→左顶', viewport(1200, 800), rect(980, 100, 180, 32), 80, 'left-top', 728, 100);
  expectPlacement('底部越界→右底', viewport(1200, 800), rect(100, 700, 180, 32), 120, 'right-bottom', 288, 672);
  expectPlacement('右侧+底部越界→左底', viewport(1200, 800), rect(980, 700, 180, 32), 120, 'left-bottom', 728, 672);
  expectPlacement('两侧无位→下', viewport(340, 420), rect(40, 100, 220, 32), 120, 'below', 40, 140);
  expectPlacement('下无位→上', viewport(340, 420), rect(40, 300, 220, 32), 120, 'above', 40, 172);
  expectPlacement('全无位→右下保持', viewport(340, 420), rect(40, 100, 220, 32), 360, 'held', 88, 52);
  expectPlacement('右顶纵向夹底→右底', viewport(1200, 800), rect(300, 760, 240, 32), 120, 'right-bottom', 548, 672);
  expectPlacement('恰好贴右安全线→左顶', viewport(1200, 800), rect(1000, 100, 192, 32), 80, 'left-top', 748, 100);
  expectPlacement('底部恰在安全线内→右顶', viewport(1200, 800), rect(300, 710, 240, 32), 80, 'right-top', 548, 710);
  expectPlacement('窄视口下', viewport(300, 420), rect(40, 100, 220, 32), 120, 'below', 40, 140);
  expectPlacement('更窄视口下', viewport(320, 420), rect(40, 100, 260, 32), 120, 'below', 40, 140);
  expectPlacement('下贴右安全线夹取', viewport(340, 420), rect(200, 100, 130, 32), 120, 'below', 88, 140);
  expectPlacement('上贴右安全线夹取', viewport(340, 420), rect(200, 300, 130, 32), 120, 'above', 88, 172);
  expectPlacement('锚点顶越安全线→右顶夹顶', viewport(1200, 800), rect(300, 2, 240, 32), 80, 'right-top', 548, 8);
  expectPlacement('右顶无位→左顶', viewport(1200, 800), rect(300, 2, 900, 32), 80, 'left-top', 48, 8);
  expectPlacement('偏高卡全无位→held', viewport(500, 400), rect(100, 150, 200, 32), 300, 'held', 248, 92);
  expectPlacement('视口比卡窄→held 顶左夹紧', viewport(200, 300), rect(10, 10, 100, 20), 50, 'held', 8, 242);

  // —— 非法输入回退 ——
  check('缺视口宽返回 undefined', place(rect(10, 10, 100, 20), viewport(0, 400), 80) === undefined);
  check('缺锚点宽返回 undefined', place(rect(10, 10, 0, 20), viewport(800, 400), 80) === undefined);
  check('缺卡高返回 undefined', place(rect(10, 10, 100, 20), viewport(800, 400), 0) === undefined);
  check('NaN 输入返回 undefined', place(rect(10, NaN, 100, 20), viewport(800, 400), 80) === undefined);

  // —— 全网格不变量：前六项满足 8vp 安全边界且不覆盖锚点；held 满足视口右下 8vp ——
  const intersects = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  for (const [vw, vh] of [[1200, 800], [360, 640], [320, 480], [300, 420]]) {
    for (const ah of [20, 32]) {
      for (const cardH of [44, 80, 120, 160, 260]) {
        for (let ax = 0; ax <= vw - 40; ax += Math.max(40, Math.floor(vw / 7))) {
          for (let ay = 0; ay <= vh - ah; ay += Math.max(24, Math.floor(vh / 7))) {
            const aw = Math.min(180, vw - ax);
            const anchor = rect(ax, ay, aw, ah);
            const r = place(anchor, viewport(vw, vh), cardH, W);
            if (r === undefined) { problems.push(`✗ 网格 (${vw}x${vh}, ${ax},${ay},${aw}x${ah}, H=${cardH}) 返回 undefined`); continue; }
            const card = { x: r.x, y: r.y, w: W, h: cardH };
            if (r.kind === 'held') {
              check('held 右缘贴 8vp', near(r.x, Math.max(8, vw - 8 - W)), `${vw}x${vh} x=${r.x}`);
              check('held 底缘贴 8vp', near(r.y, Math.max(8, vh - 8 - cardH)), `${vw}x${vh} y=${r.y}`);
            } else {
              const safe = r.x >= 8 - 0.01 && r.y >= 8 - 0.01 && r.x + W <= vw - 8 + 0.01 && r.y + cardH <= vh - 8 + 0.01;
              check('前六项 8vp 安全边界', safe, `${vw}x${vh} anchor=${ax},${ay},${aw}x${ah} H=${cardH} → ${r.kind} (${r.x},${r.y})`);
              check('前六项不覆盖锚点', !intersects(card, { x: ax, y: ay, w: aw, h: ah }),
                `${vw}x${vh} anchor=${ax},${ay},${aw}x${ah} H=${cardH} → ${r.kind} (${r.x},${r.y})`);
              if (r.kind === 'below') check('below 在锚点下方', r.y >= ay + ah + 8 - 0.01, `y=${r.y}`);
              if (r.kind === 'above') check('above 在锚点上方', r.y + cardH <= ay - 8 + 0.01, `y+h=${r.y + cardH}`);
              if (r.kind === 'right-top' || r.kind === 'right-bottom') check('右侧在锚点右方', r.x >= ax + aw + 8 - 0.01, `x=${r.x}`);
              if (r.kind === 'left-top' || r.kind === 'left-bottom') check('左侧在锚点左方', r.x + W <= ax - 8 + 0.01, `x+w=${r.x + W}`);
            }
          }
        }
      }
    }
  }

  // —— 顺序优先级：能右顶就不左顶；左顶可用而右底也“可用”时取左顶；左顶不可用才退右底 ——
  {
    const vp = viewport(800, 600);
    const r1 = place(rect(100, 100, 120, 32), vp, 80, W);
    check('右顶优先于左顶', r1 && r1.kind === 'right-top');
    const r2 = place(rect(600, 100, 180, 32), vp, 80, W);
    check('左顶优先于右底', r2 && r2.kind === 'left-top', r2 && r2.kind);
    const r3 = place(rect(600, 540, 180, 32), vp, 80, W);
    check('左顶与右底冲突时取左底', r3 && r3.kind === 'left-bottom', r3 && r3.kind);
    const r4 = place(rect(40, 540, 720, 32), vp, 100, W);
    check('两侧都不可用→上', r4 && r4.kind === 'above', r4 && r4.kind);
  }

  return problems;
}

/** 与旧行为对应的变异体：候选顺序、外边距/锚点覆盖、offset 复算。 */
const MUTATIONS = [
  {
    category: '候选顺序错误',
    label: '右顶候选被跳过（左顶抢占）',
    find: /if \(rightSideFits && topFits\) \{/,
    replace: 'if (false && rightSideFits && topFits) {',
    expect: /右顶 落点类型/,
  },
  {
    category: '候选顺序错误',
    label: '左顶候选被跳过（右底/左底抢占）',
    find: /if \(leftSideFits && topFits\) \{/,
    replace: 'if (false && leftSideFits && topFits) {',
    expect: /右侧越界→左顶 落点类型/,
  },
  {
    category: '外边距覆盖',
    label: '安全边距被清零（顶/底/左右 8vp 失效）',
    find: /const inset: number = DESKTOP_HOVER_CARD_SAFE_INSET;/,
    replace: 'const inset: number = 0;',
    expect: /锚点顶越安全线→右顶夹顶 y/,
  },
  {
    category: '外边距覆盖',
    label: '底部安全边距缺失（贴视口边而非 8vp）',
    find: /const safeBottom: number = vh - inset;/,
    replace: 'const safeBottom: number = vh;',
    expect: /底部越界→右底 y/,
  },
  {
    category: '锚点覆盖',
    label: '右侧候选压进锚点 8vp',
    find: /const rightX: number = ar \+ gap;/,
    replace: 'const rightX: number = ar - gap;',
    expect: /前六项不覆盖锚点/,
  },
  {
    category: 'offset 复算不匹配',
    label: 'offset 整体偏 1vp',
    find: /offset: \{ x: x - origin\.x, y: y - origin\.y \}/,
    replace: 'offset: { x: x - origin.x + 1, y: y - origin.y }',
    expect: /offset 还原/,
  },
  {
    category: 'offset 复算不匹配',
    label: 'held 默认落点算错（仅改 origin，不改最终 x/y）',
    find: /default:\r?\n      return \{ x: ar \+ DESKTOP_HOVER_CARD_GAP, y: ab - cardHeight \};/,
    replace: 'default:\n      return { x: ar + DESKTOP_HOVER_CARD_GAP, y: ab };',
    expect: /全无位→右下保持 offset 还原/,
  },
];

function readSource() {
  try {
    return readFileSync(SOURCE, 'utf8');
  } catch (_) {
    return undefined;
  }
}

if (SELF_TEST) {
  const source = readSource();
  if (typeof source !== 'string') {
    console.error('✗ 自检：缺少受检文件 ' + SOURCE);
    process.exit(3);
  }
  const baseline = judge(source);
  if (baseline.length > 0) {
    console.error('✗ 自检前提不成立：未变异源码已判红：' + baseline.slice(0, 3).join(' | '));
    process.exit(3);
  }
  let missed = 0;
  for (const mutation of MUTATIONS) {
    const mutated = source.replace(mutation.find, mutation.replace);
    if (mutated === source) {
      console.error(`✗ 自检：变异锚点未命中（${mutation.category}：${mutation.label}）`);
      missed += 1;
      continue;
    }
    const problems = judge(mutated);
    const hit = problems.find((p) => mutation.expect.test(p));
    if (hit === undefined) {
      console.error(`✗ 自检：变异体未判红（${mutation.category}：${mutation.label}）\n  实得：${problems.slice(0, 3).join(' | ') || '（无问题）'}`);
      missed += 1;
      continue;
    }
    console.log(`  ✓ [${mutation.category}] ${mutation.label} → ${hit}`);
  }
  if (missed > 0) {
    console.error(`自检失败：${missed}/${MUTATIONS.length} 个变异体未按期望判红。`);
    process.exit(3);
  }
  const categories = [...new Set(MUTATIONS.map((m) => m.category))].join(' / ');
  console.log(`自检通过：${MUTATIONS.length} 个变异体（${categories}）全部判红。`);
  process.exit(0);
}

const problems = judge(readSource());
if (problems.length > 0) {
  for (const p of problems.slice(0, 40)) console.error(p);
  if (problems.length > 40) console.error(`… 另有 ${problems.length - 40} 条`);
  process.exit(1);
}
console.log('PASS 工作区 HoverCard compact 落位：右顶/左顶/右底/左底/下/上/右下保持七级回退、8vp 安全边界、不覆盖锚点与 offset 还原（R268）');