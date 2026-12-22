#!/usr/bin/env node
/**
 * 门禁：`hostcore/app/dshm-runtime-fixes.cjs` 启动期打进核心树的补丁，锚点必须仍命中。
 *
 * ── 为什么需要（2026-12-22 P2 action-cards 同名冲突）──────────────────────
 * 上游 `@deepseek-ai/dsh-app-boot` 的 `resolveBundleDir` 按「安装锚点（核心包）优先，
 * profile 目录次之」解析 bundle 目录。核心内置的 `@deepseek-ai/dsh-client-ui-action-cards`
 * 只声明 `dsh.client`（web-app 内置 client 行），没有 `dsh.bundle`；本地同名 alpha 组合包在
 * profile 声明了 `dsh.bundle.patch`。上游仍先读到核心纯客户端行 ⇒ `bundleManifest` 为空 ⇒
 * 安装报 `not-bundle`，启动加载也会跳过该层。
 *
 * `dshm-runtime-fixes.cjs` 在宿主启动时对解包核心树做幂等文本补丁；本门禁只做静态核对：
 *   1. 运行期补丁源码里登记的标记（marker）必须仍在；
 *   2. 对应核心树文件：要么补丁已应用（marker 在），要么上游锚点原文恰好出现一次（补丁尚未
 *      应用、锚点仍可命中）；锚点漂移/重复/文件缺失都判红。
 *
 * 用法：
 *   node tools/check-runtime-fixes-anchors.mjs              # 门禁
 *   node tools/check-runtime-fixes-anchors.mjs --self-test  # 变异自检（临时副本，跑完即删）
 * 退出码：0 通过 / 1 有真实问题 / 3 环境不具备（核心树未就位，不是失败）
 */
import {
  existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECIPE = JSON.parse(readFileSync(join(ROOT, 'hostcore', 'core-recipe.json'), 'utf8'));
const CORE = join(ROOT, 'dist', 'core', 'work', `dsh-core-${RECIPE.coreVersion}`,
  'node_modules', '@deepseek-ai');
const RUNTIME_FIXES = join(ROOT, 'hostcore', 'app', 'dshm-runtime-fixes.cjs');
const SELF_TEST = process.argv.includes('--self-test');

/**
 * 判据表。`rel` 相对核心树 `node_modules/@deepseek-ai/`；`marker` 是补丁写入文件的幂等标记；
 * `anchor` 是上游原文片段（未应用时必须恰好出现一次；签名行 + 循环首行，足以定位该函数）。
 */
const SPECS = [
  {
    id: 'bundle-profile-fallback',
    rel: join('dsh-app-boot', 'lib', 'index.js'),
    marker: 'DSHM 同名 bundle profile 回退补丁',
    anchor: [
      'function resolveBundleDir(binName, packageName, installAnchor, profileDir) {',
      '\tfor (const anchor of [installAnchor, join(profileDir, "package.json")]) {',
      '\t\tconst dir = packageDirFromAnchor(anchor, packageName);',
      '\t\tif (dir !== void 0) return dir;',
    ].join('\n'),
  },
];

function countOccurrences(source, needle) {
  if (needle.length === 0) return 0;
  let count = 0;
  let index = source.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = source.indexOf(needle, index + needle.length);
  }
  return count;
}

/**
 * @param {string} coreRoot 核心树 `node_modules/@deepseek-ai` 目录
 * @returns {string[]} 失败描述列表（空 = 全绿）
 */
function audit(coreRoot) {
  const fails = [];
  const fixesSource = readFileSync(RUNTIME_FIXES, 'utf8');

  for (const spec of SPECS) {
    const file = join(coreRoot, spec.rel);
    if (!existsSync(file)) {
      fails.push(`[${spec.id}] 缺文件：${file}（核心树未就位或上游形态已变）`);
      continue;
    }
    if (!fixesSource.includes(spec.marker)) {
      fails.push(`[${spec.id}] 运行期补丁源码未登记标记：${spec.marker}（dshm-runtime-fixes.cjs 与门禁漂移）`);
    }
    const source = readFileSync(file, 'utf8');
    if (source.includes(spec.marker)) {
      continue; // 补丁已应用，幂等标记在
    }
    const hits = countOccurrences(source, spec.anchor);
    if (hits === 0) {
      fails.push(`[${spec.id}] 上游锚点未命中（核心文件已漂移，补丁将 fail-open 保持原样）：${spec.rel}`);
    } else if (hits > 1) {
      fails.push(`[${spec.id}] 上游锚点重复 ${hits} 处（不能泛化替换，需逐字核对）：${spec.rel}`);
    }
  }
  return fails;
}

function selfTest() {
  if (!existsSync(CORE)) {
    console.error(`前置条件缺失（exit 3）：自检需要真核心树作基线 —— ${CORE} 不存在。`);
    process.exit(3);
  }
  const tmp = mkdtempSync(join(tmpdir(), 'dshm-runtime-fixes-anchors-selftest-'));
  let failures = 0;
  const case_ = (name, pass, detail) => {
    if (!pass) failures += 1;
    console.log(`${pass ? 'ok  ' : 'FAIL'}：${name}（${detail}）`);
  };
  try {
    // 基线：把真核心树目标文件拷进临时副本，未变异必须全绿。
    for (const spec of SPECS) {
      const src = join(CORE, spec.rel);
      const dst = join(tmp, spec.rel);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, readFileSync(src));
    }
    const base = audit(tmp);
    case_('基线：未变异的临时副本全绿（证明变异才是变红的原因）',
      base.length === 0, `fails=${base.length}${base.length ? ' :: ' + base[0] : ''}`);

    // 变异：在合成的上游基线（只含锚点、无补丁标记）上删掉锚点片段，门禁必须判红。
    // 真实核心树可能已应用补丁（marker 在），不能直接拿它当未变异基线；这里按 spec.anchor 重建上游形态。
    const spec = SPECS[0];
    const mutated = join(tmp, spec.rel);
    writeFileSync(mutated, spec.anchor);
    const upstream = audit(tmp);
    case_('基线：合成上游锚点副本未变异全绿',
      upstream.length === 0, `fails=${upstream.length}${upstream.length ? ' :: ' + upstream[0] : ''}`);
    writeFileSync(mutated, spec.anchor.replace(spec.anchor, ''));
    const after = audit(tmp);
    case_('变异：锚点被删除后门禁判红',
      after.some((f) => f.includes(spec.id)), `fails=${after.length}${after.length ? ' :: ' + after[0] : ''}`);

    // 反向：补丁标记已在文件内时，即便锚点缺失也必须算已应用（幂等分支不红）。
    writeFileSync(mutated, `/* ${spec.marker} */`);
    const markerOnly = audit(tmp);
    case_('幂等：marker 已在文件内时锚点缺失不判红',
      markerOnly.filter((f) => f.includes(spec.id)).length === 0, `fails=${markerOnly.length}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\nRESULT: self-test ${failures === 0 ? 'PASS' : 'FAIL'}（不合格 ${failures}）`);
  process.exit(failures === 0 ? 0 : 1);
}

if (SELF_TEST) {
  selfTest();
} else {
  if (!existsSync(CORE)) {
    console.error(`前置条件缺失（exit 3，不算失败）：核心树未就位 —— ${CORE} 不存在。`);
    process.exit(3);
  }
  const fails = audit(CORE);
  if (fails.length > 0) {
    for (const f of fails) console.error(`FAIL：${f}`);
    process.exit(1);
  }
  console.log(`PASS：runtime-fixes 补丁锚点 ${SPECS.length} 条全部命中（核心 ${RECIPE.coreVersion}）`);
}
