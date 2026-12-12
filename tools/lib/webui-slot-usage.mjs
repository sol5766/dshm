#!/usr/bin/env node
/**
 * WebUI 槽位**渲染点**扫描器：回答"这个槽到底由哪个原版组件画出来"。
 *
 * 【为什么需要】槽位契约只说"原生怎么承载"，但判断该不该回退，得先知道这个槽在随包 WebUI 里
 * 画在哪：如果渲染点就在原生已经承载的原版面里（会话面板、右坞页签、设置分区、聊天节点…），
 * 那它多半只是**分类没跟上**；如果渲染点是一个原生完全没有的原版区域，回退才是诚实的。
 *
 * 扫描口径：只认 `renderSlot('<id>'` / `renderSlotChain('<id>'` / `renderFactorySlot('<id>'`
 * 三种调用里的字面量槽位名，并回溯最近的 `function X(` / `const X =` 作为所属组件名。
 * 只读源码文本、不执行 TS。
 *
 * 用法：
 *   node tools/lib/webui-slot-usage.mjs --audit              # 列出契约里 webui-fallback 项的渲染点
 *   node tools/lib/webui-slot-usage.mjs --audit --all        # 全部槽位
 *   node tools/lib/webui-slot-usage.mjs --json               # 机器可读
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coreVersionOf,
  findCoreTrees,
  listSourceFiles,
  stripComments
} from './webui-slot-surface.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');

const RENDER_CALL = /render(Slot|SlotChain|FactorySlot)\(\s*(['"`])([^'"`]+)\2/g;

/** 回溯调用点所属的组件/函数名（编译产物之外的 TS 源码才需要）。 */
function enclosingComponent(source, index) {
  const before = source.slice(0, index);
  const functionPattern = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let last = null;
  let hit = functionPattern.exec(before);
  while (hit !== null) {
    last = hit[1];
    hit = functionPattern.exec(before);
  }
  const constPattern = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:memo\()?\(?/g;
  let constHit = constPattern.exec(before);
  let lastConst = null;
  while (constHit !== null) {
    lastConst = constHit[1];
    constHit = constPattern.exec(before);
  }
  // 取更靠近调用点的那个名字
  const functionIndex = last === null ? -1 : before.lastIndexOf(`function ${last}(`);
  const constIndex = lastConst === null ? -1 : before.lastIndexOf(lastConst);
  if (functionIndex >= 0 && functionIndex >= constIndex) { return last; }
  return lastConst ?? '';
}

/** 扫一棵核心树的全部渲染点。 */
export function scanRenderSites(coreRoot) {
  const scoped = join(coreRoot, 'node_modules', '@deepseek-ai');
  const files = listSourceFiles(scoped).filter((file) => file.includes('\\src\\') || file.includes('/src/'));
  const sites = new Map();
  for (const file of files) {
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch (_) {
      continue;
    }
    if (!text.includes('renderSlot(') && !text.includes('renderSlotChain(') && !text.includes('renderFactorySlot(')) {
      continue;
    }
    const source = stripComments(text);
    const relative = file.slice(scoped.length + 1).split('\\').join('/');
    let hit = RENDER_CALL.exec(source);
    while (hit !== null) {
      const id = hit[3];
      if (!sites.has(id)) { sites.set(id, []); }
      const component = enclosingComponent(source, hit.index);
      sites.get(id).push({ kind: hit[1], component, file: relative });
      hit = RENDER_CALL.exec(source);
    }
  }
  return { root: coreRoot, sites };
}

function main() {
  const args = process.argv.slice(2);
  const trees = findCoreTrees(ROOT);
  if (trees.length === 0) { console.error('❌ 没有解包核心树（dist/core/work 下缺 dsh-core-*）'); process.exit(3); }
  const core = scanRenderSites(trees[trees.length - 1]);
  const contract = JSON.parse(readFileSync(CONTRACT, 'utf8'));
  const rows = [...contract.slots, ...contract.factories];
  const onlyFallback = !args.includes('--all');
  const chosen = onlyFallback ? rows.filter((row) => row.surface === 'webui-fallback') : rows;
  const report = chosen.map((row) => {
    const sites = core.sites.get(row.id) ?? [];
    return {
      id: row.id,
      surface: row.surface,
      sites: sites.length,
      components: [...new Set(sites.map((site) => site.component).filter((name) => name.length > 0))],
      files: [...new Set(sites.map((site) => site.file))].slice(0, 4)
    };
  });
  if (args.includes('--json')) {
    console.log(JSON.stringify({ core: coreVersionOf(core.root), rows: report }, null, 1));
    return;
  }
  const noRender = report.filter((row) => row.sites === 0);
  console.log(`核心 ${coreVersionOf(core.root)}：${chosen.length} 项（${onlyFallback ? '回退项' : '全部'}）`);
  for (const row of report) {
    const where = row.sites === 0 ? 'NO-RENDER' : `${row.components.join(',')}`;
    console.log(`${row.sites === 0 ? '·' : ' '} ${row.id}  [${row.sites}]  ${where}`);
  }
  console.log(`\n无渲染点：${noRender.length} 项（声明了但当前核心没有任何 renderSlot 调用）`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('webui-slot-usage.mjs')) { main(); }
