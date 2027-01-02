import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const digest = value => createHash('sha256').update(value).digest('hex');
export const workbenchHtmlFile = 'dsh-web-frontend/dist/index.html';
const hostFile = 'dsh-client-modules/lib/index.js';

function replaceOne(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Review workbench anchor: ' + before.slice(0, 72));
  return source.replace(before, () => after);
}

// 识别入口 <script src="./assets/index-*.js">：恰好一处（含已带 ?dshm= 的形态，保持幂等）。
export function frontendAssetOf(html) {
  const script = /src="\.\/assets\/(index-[\w-]+\.js)(?:\?dshm=[0-9a-f]{16})?"/g;
  const matches = [...html.matchAll(script)];
  if (matches.length !== 1) throw new Error('Review the authenticated workbench entry URL');
  return matches[0][1];
}

// 用补丁后的前端字节给 ArkWeb 的缓存响应做失效。
export function workbenchEntryHtml(source, shell) {
  const asset = frontendAssetOf(source);
  return source.replace(/src="\.\/assets\/index-[\w-]+\.js(?:\?dshm=[0-9a-f]{16})?"/,
    'src="./assets/' + asset + '?dshm=' + digest(shell).slice(0, 16) + '"');
}

// Defer the audited 0.2.3-alpha.2 syntax warmup and demo tokenization. Rendering actual
// content still calls the original initializer and loads the same grammars.
const syntaxStart = 'function CF(){const e=DE({themes:[_F],langs:hF,engine:kF});for(const t of xF)';
const syntaxTimer = 'setTimeout(()=>{mo()},0).unref?.();';
const tabletWorkbench = [
  'const dshmLazyWorkbenchSyntax = globalThis.__DSHM_TABLET_WORKBENCH_STARTUP__ === true',
  '&& window === window.top && location.protocol === "http:" && location.hostname === "127.0.0.1"',
  '&& location.pathname === "/" && document.querySelector(\'meta[name="dshm-workbench-startup"]\')?.content === "1";',
].join(' ');
const syntaxEdits = [
  [syntaxStart, tabletWorkbench + syntaxStart.replace('for(const t of xF)', 'if(!dshmLazyWorkbenchSyntax)for(const t of xF)')],
  [syntaxTimer, 'if(!dshmLazyWorkbenchSyntax)' + syntaxTimer],
];

/*
 * 前端布局按上游发布逐版登记（2026-11-30 随 0.2.3-alpha.3 复核）：
 * - alpha.3 上游把 eager 语法预热整体移出主包（1.19MB→682KB：无 themes/langs/unref、
 *   无 vendor 分块、无 langs 资产目录）——alpha.2 靠本补丁延迟的那段初始化已不存在，
 *   前端无需再打补丁；仍钉整包哈希，防上游静默漂移。
 * - alpha.2 主包内仍是 eager CodeMirror 预热 → 平板工作台按 dsmLazyWorkbenchSyntax 条件延迟。
 * 两版都保留：打包按 stage 内实际资产名匹配布局，未登记的资产名直接判死。
 */
const frontendLayouts = [
  {
    asset: 'index-BeE8uOOg.js',
    hash: '0fbec58d7118816b73e8f33ba8388a6b42732c68f90d2046acd1a4462ab9309c',
    edits: [],
  },
  {
    asset: 'index-DhwETCdw.js',
    hash: 'fa5e7c3de1ce21db37cc95ab88214e12127ddd3f1a25dec898c1fa81a58df504',
    edits: [],
  },
  {
    asset: 'index-BtxxnGTn.js',
    hash: '8cd8eaa92c5606b35547a0117ea3414abf91daaa0e56aff7fb93bacf9fb49031',
    edits: syntaxEdits,
  },
  {
    /* 0.4.0-rc.1：上游再次把 eager 语法预热移出主包，前端无需补丁，仅钉整包哈希。 */
    asset: 'index-BhM5BQUM.js',
    hash: '2855205142c538b2ec5ba7c41ae7c828717f49bb4f2fc0c34949d2d42736bb54',
    edits: [],
  },
];

const comboSourceOriginal = `	const sourceUrl = SOURCE_URL_TRAILER.exec(source)?.[1];
	source = source.replace(SOURCE_URL_TRAILER, "").replace(SOURCE_MAP_TRAILER, "");`;
const comboSourceOptimized = String.raw`	let sourceUrl;
	const bundledMap = "\n//# sourceMappingURL=client.js.map";
	if (source.endsWith(bundledMap)) {
		const end = source.length - bundledMap.length;
		source = source.slice(0, source.charCodeAt(end - 1) === 13 ? end - 1 : end);
	} else {
		sourceUrl = SOURCE_URL_TRAILER.exec(source)?.[1];
		source = source.replace(SOURCE_URL_TRAILER, "").replace(SOURCE_MAP_TRAILER, "");
	}`;
const comboEdits = [[comboSourceOriginal, comboSourceOptimized]];
const comboSourceOriginalNew = `	let source = resource.bundle.toString("utf8");
	const sourceUrl = SOURCE_URL_TRAILER.exec(source)?.[1];
	source = source.replace(SOURCE_URL_TRAILER, "").replace(SOURCE_MAP_TRAILER, "");`;
const comboSourceOptimizedNew = String.raw`	let source = resource.bundle.toString("utf8");
	let sourceUrl;
	const bundledMap = "\n//# sourceMappingURL=client.js.map";
	if (source.endsWith(bundledMap)) {
		const end = source.length - bundledMap.length;
		source = source.slice(0, source.charCodeAt(end - 1) === 13 ? end - 1 : end);
	} else {
		sourceUrl = SOURCE_URL_TRAILER.exec(source)?.[1];
		source = source.replace(SOURCE_URL_TRAILER, "").replace(SOURCE_MAP_TRAILER, "");
	}`;
const comboEditsNew = [[comboSourceOriginalNew, comboSourceOptimizedNew]];

/*
 * dsh-client-modules（combo 走 prepareSource 快路径）：
 * - alpha.2 与 alpha.3 的 comboSourceOriginal 锚点逐字一致，两版哈希都在册即放行；
 * - alpha.3 新增字体媒体类型与共享 chunk 命名模块（纯增量，见 2026-11-30 复核）。
 */
const hostHashes = new Set([
  '3ed7af393bfe4cbbd40458fe336462c5b2ebf0bbf78c761470f459297d11df24',
  '9bebbd54d4e5878d1202d1d33116b7569400a2f5b210b058a4dae71b91166c6a',
  '2ba26a5b01c6b47296669d504e92c4eb287956d54e7697e017e2a2eb8fadfd62',
  // 0.3.0-rc.2 同 rc.1 的 no-combo 布局（仅注释与 commit 字段变化）。
  '4aaec1c078c539cfff3806d327b9a4dcef8337818227736227f4bf32391207ce',
  // 0.3.0-rc.4 no-combo 布局。
  '69d8114394c526ad62b32c775c8caedde31d782beadef872d22e4d913ec1188d',
  // 0.3.0-rc.5：rc.4 基础上有少量改动（仍保留 combo 快路径锚点）。
  '9d03bec09236710c4d0fa395cec11419230ba494d75ca8b94d8f088e4ac02012',
  // 0.4.0-rc.1：prepareSource 保留 combo 快路径锚点但缩进/释放形态更新（2026-12-27 实算）。
  '59b27f0517c1f40e468034ddb0121df594cbd88245e686ed4257f8917cd28703',
]);

export function workbenchSource(file, source, installed = true) {
  let edits;
  let isKnownOriginal;
  if (file === hostFile) {
    const useNewCombo = source.includes('let source = resource.bundle.toString("utf8");');
    const comboOrig = useNewCombo ? comboSourceOriginalNew : comboSourceOriginal;
    const comboOpt = useNewCombo ? comboSourceOptimizedNew : comboSourceOptimized;
    /* 0.3.0-rc.1 上游移除了 prepareSource 的 combo 快路径（SOURCE_URL_TRAILER 已不存在）⇒
     * 该优化无需再打；已核对的整包哈希在册时原样放行。 */
    if (!source.includes(comboOrig) && !source.includes(comboOpt)
      && hostHashes.has(digest(source))) {
      return source;
    }
    edits = useNewCombo ? comboEditsNew : comboEdits;
    isKnownOriginal = original => hostHashes.has(digest(original));
  } else {
    const layout = frontendLayouts.find(candidate => file === 'dsh-web-frontend/dist/assets/' + candidate.asset);
    if (layout === undefined) throw new Error('Unknown workbench source: ' + file);
    edits = layout.edits;
    isKnownOriginal = original => digest(original) === layout.hash;
  }
  let original = source;
  if (!isKnownOriginal(original)) {
    for (const [before, after] of edits.toReversed()) original = replaceOne(original, after, before);
  }
  if (!isKnownOriginal(original)) throw new Error('Review upstream workbench source: ' + file);
  let patched = original;
  for (const [before, after] of edits) patched = replaceOne(patched, before, after);
  if (source !== original && source !== patched) throw new Error('Incomplete workbench patch: ' + file);
  return installed ? patched : original;
}

export function patchWorkbenchStartup(stage) {
  const root = join(stage, 'node_modules', '@deepseek-ai');
  const htmlFile = join(root, workbenchHtmlFile);
  const html = readFileSync(htmlFile, 'utf8');
  const frontendRel = 'dsh-web-frontend/dist/assets/' + frontendAssetOf(html);
  const targets = [hostFile, frontendRel].map(relative => {
    const file = join(root, relative);
    const before = readFileSync(file, 'utf8');
    return { file, before, after: workbenchSource(relative, before) };
  });
  targets.push({ file: htmlFile, before: html, after: workbenchEntryHtml(html, targets[1].after) });
  for (const patch of targets) {
    if (patch.before === patch.after) continue;
    const temporary = patch.file + '.dshm-' + process.pid + '.tmp';
    writeFileSync(temporary, patch.after);
    renameSync(temporary, patch.file);
  }
}
