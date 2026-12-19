#!/usr/bin/env node
/**
 * 门禁清单一致性检查（任务 K，2026-12-16）。
 *
 * 守住 `.github/workflows/gates.yml` 与 `tools/check-*.mjs` 的清单不漂移：
 *   ① 工作流里 `node tools/<script>` 引用的每个脚本都必须真实存在（没有失效路径）；
 *   ② 步骤名不得重复、完全相同的 run 命令行不得重复（避免同一门禁重复跑）；
 *   ③ 每个 `tools/check-*.mjs` 必须已登记进工作流，或在下面的 EXCLUDED 清单里写明
 *      排除原因（依赖核心树 / 设备 / SDK / gitignore 产物 / 当前不过等）。
 *
 * 只读仓库内的文本与文件列表，不需要核心树、设备、SDK 或外网。
 *
 * 用法：
 *   node tools/check-gate-inventory.mjs
 *   node tools/check-gate-inventory.mjs --self-test
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const WORKFLOW = '.github/workflows/gates.yml';

/**
 * 未登记进 gates.yml 的 check-*.mjs 及排除依据。
 * 新增门禁时：纯源码且主跑 + --self-test 都能过的登记进 gates.yml；
 * 否则在这里补一行原因，让本门禁把它记在账上。
 */
export const EXCLUDED = {
  'tools/check-1010036-regressions.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-agc-wiring.mjs': '依赖本机 AGC / 签名材料（build-profile.json5 为 gitignore 文件），主跑 rc=1',
  'tools/check-agent-instructions-scope-walk.mjs': '需要 dist/core 核心树并写入暂存目录',
  'tools/check-apms-query.mjs': '依赖本机 D:\\DSHM_AGC 环境文件与 AGC CLI 外网',
  'tools/check-arkts-entry.mjs': '需要 DevEco / oh_modules（gates.yml 顶部已排除）',
  'tools/check-bash-display.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-bundled-node-bindings.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-client-combo-startup.mjs': '主跑 rc=1、自检 rc=1',
    'tools/check-command-catalog-invalidation.mjs': '读 dist/core 核心树源码作真源',
  'tools/check-cordis-startup.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-core-openharmony-patches.mjs': '需要核心树（gates.yml 顶部排除，找不到即 exit 3）',
  'tools/check-cot-translation.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-cot-translation-live.mjs': '需要 dist/core 核心树（cpSync 暂存核心树，当前主跑/自检均失败）',
  'tools/check-custom-api-discovery.mjs': '需要核心树（dsh-* 包路径 + 真实 HTTP 探测）',
  'tools/check-custom-api-save.mjs': '需要启动真实 Host（核心树）',
  'tools/check-dead-handlers.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-device-form-distribution.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-doc-index.mjs': '依赖 gitignore 的 docs/README.md（干净克隆不存在）',
  'tools/check-esm-relocation-startup.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-fix-review-behavior.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-free-window-decor.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-fs-local-permission.mjs': '需要 dist/core 核心树（无树 exit 3）；当前主跑 rc=1（核心树配方未过），自检 rc=0',
  'tools/check-guest-pkgs.mjs': '依赖 gitignore 的 resfile/vm/guestpkgs 归档',
  'tools/check-hmr-startup-snapshot.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-host-toolchain-fallback.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-immersive-material.mjs': '主跑 0、自检 rc=3（已知自检基线失败）',
  'tools/check-installation-scope-reuse.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-language-reset-display.mjs': '自检 rc=1（变异锚点漂移，不属本任务文件）',
  'tools/check-layout-fixtures.mjs': '需要 DevEco / oh_modules（gates.yml 顶部已排除）',
  'tools/check-lifecycle-final.mjs': '需要 dist/core 核心树',
  'tools/check-manager-catalog-transaction.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-mobile-upgrade-migration.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-model-provider-models-row.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-model-roundtrip.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-native-closure.mjs': '看 gitignore 的 entry/libs（gates.yml 顶部排除，exit 2）',
  'tools/check-office-content.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-office-preview-entry.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-official-brand-plugin.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-origin-fence.mjs': '需要 dist/core 核心树 + 本机 HTTP 端口',
  'tools/check-pc-api26.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-pc-only-surface.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-pc-shell-menu.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-pc-startup-tray.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-pc-tablet-parity.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-phone-glass-diagnostics.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-plugin-state.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-plugin-toggle.mjs': '需要核心树起 Host（gates.yml 顶部排除，exit 2）',
  'tools/check-post-startup-imports.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-ptc-runtime-inproc.mjs': 'findCoreTree 找不到核心树 exit 3（gates.yml 顶部排除）',
  'tools/check-ptc-wiring.mjs': '需要核心树 exit 3（gates.yml 顶部排除）',
  'tools/check-python-env.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-python-http.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-qemu-isa.mjs': '看 gitignore 的 entry/libs 二进制；缺失时仅 SKIP',
    'tools/check-resfile-core-zip.mjs': '检查 gitignore 的 resfile 核心容器 zip',
  'tools/check-review-core-assets.mjs': '读 dist/core 核心树资源',
  'tools/check-review-production.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-round20-diagnostics.mjs': '需要 dist/core 核心树',
  'tools/check-runtime-facts-startup.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-settings-startup.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-settings-write-path.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-sidebar-tab-id-guard.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-standard-run-code.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-store-readiness.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-theme-write-queue.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-two-project-parity.mjs': '需要项目参数（无 arg 时 rc=2）',
  'tools/check-uml-resources.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-undici-shim-exports.mjs': '扫 dist/core 核心树与已装插件的 undici import',
  'tools/check-web-cancellation.mjs': '主跑 rc=1（当前树未通过）',
  'tools/check-web-fetch-jitless.mjs': '核心树找不到 @deepseek-ai/dsh-web-fetch-http 即 exit 3（顶部排除）',
  'tools/check-web-search-settings.mjs': '主跑 rc=1、自检 rc=1',
  'tools/check-web-toggle-ledger.mjs': '需要 dist/core 核心树里的 dsh-plugin-manager 编译产物',
  'tools/check-zod-factories-startup.mjs': '主跑 rc=1（当前树未通过）',
};

export function parseSteps(yamlText) {
  const lines = yamlText.split(/\r?\n/);
  const steps = [];
  for (let i = 0; i < lines.length; i += 1) {
    const nameMatch = /^\s*- name:\s*(.+?)\s*$/.exec(lines[i]);
    if (nameMatch === null) continue;
    let run = null;
    for (let j = i + 1; j < Math.min(i + 5, lines.length); j += 1) {
      const runMatch = /^\s*run:\s*(.+?)\s*$/.exec(lines[j]);
      if (runMatch !== null) {
        run = runMatch[1];
        if (/^[|>][+-]?$/.test(run)) {
          const indent = lines[j].search(/\S/);
          const body = [];
          for (const line of lines.slice(j + 1)) {
            if (!line.trim()) continue;
            if (line.search(/\S/) <= indent) break;
            if (!line.trimStart().startsWith('#')) body.push(line.trim());
          }
          run = body.join(run.startsWith('>') ? ' ' : '\n');
        }
        break;
      }
      if (/^\s*- name:/.test(lines[j])) break;
    }
    steps.push({ line: i + 1, name: nameMatch[1], run });
  }
  return steps;
}

export function judge({ yamlText, exists, checkScripts, excluded = EXCLUDED }) {
  const problems = [];
  const steps = parseSteps(yamlText);
  const runCount = new Map();
  const nameCount = new Map();
  const referenced = new Set();

  for (const step of steps) {
    nameCount.set(step.name, [...(nameCount.get(step.name) ?? []), step.line]);
    if (step.run === null) continue;
    runCount.set(step.run, [...(runCount.get(step.run) ?? []), step.line]);
    for (const match of step.run.matchAll(/node\s+(tools\/[A-Za-z0-9_\-./]+\.mjs)/g)) {
      const script = match[1];
      referenced.add(script);
      if (!exists(script)) {
        problems.push(`gates.yml:${step.line} 引用了不存在的脚本 ${script}`);
      }
    }
  }

  for (const [run, lines] of runCount) {
    if (lines.length > 1) problems.push(`gates.yml:${lines.join(',')} 重复的 run 命令：${run}`);
  }
  for (const [name, lines] of nameCount) {
    if (lines.length > 1) problems.push(`gates.yml:${lines.join(',')} 重复的步骤名：${name}`);
  }

  const scriptSet = new Set(checkScripts);
  for (const script of checkScripts) {
    if (referenced.has(script)) continue;
    if (!excluded[script]) {
      problems.push(`${script} 未登记进 gates.yml，且不在排除清单中`);
    }
  }
  for (const [script, reason] of Object.entries(excluded)) {
    if (typeof reason !== 'string' || reason.trim() === '') {
      problems.push(`排除清单 ${script} 缺少原因`);
    }
    if (!scriptSet.has(script)) {
      problems.push(`排除清单里的 ${script} 已不存在于 tools/`);
    }
    if (referenced.has(script)) {
      problems.push(`${script} 已登记进 gates.yml，但仍留在排除清单里`);
    }
  }
  return { problems, steps, referenced };
}

function runMain() {
  const yamlText = readFileSync(join(ROOT, WORKFLOW), 'utf8');
  const checkScripts = readdirSync(join(ROOT, 'tools'))
    .filter((name) => /^check-.*\.mjs$/.test(name))
    .sort()
    .map((name) => `tools/${name}`);
  const { problems, steps, referenced } = judge({
    yamlText,
    exists: (rel) => existsSync(join(ROOT, rel)),
    checkScripts,
  });
  if (problems.length > 0) {
    console.error(`门禁清单不一致（${problems.length} 项）：`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`✅ 门禁清单一致：${steps.length} 个步骤，引用 ${referenced.size} 个 tools 脚本，` +
    `${checkScripts.length} 个 check-*.mjs（未登记 ${Object.keys(EXCLUDED).length} 个均有排除原因）。`);
}

function runSelfTest() {
  const baseYaml = [
    'steps:',
    '  - name: 门禁 · check-a',
    '    run: node tools/check-a.mjs',
    '  - name: 自检 · check-a',
    '    run: node tools/check-a.mjs --self-test',
    '  - name: 门禁 · check-b',
    '    run: node tools/check-b.mjs',
  ].join('\n');
  const baseScripts = ['tools/check-a.mjs', 'tools/check-b.mjs'];
  const alwaysExists = () => true;
  const arms = [
    {
      name: '多行命令登记全部脚本，跳过注释并在同级字段停止',
      expectProblems: 0,
      input: {
        yamlText: [
          '  - name: group',
          '    run: |',
          '      node tools/check-a.mjs',
          '',
          '      # node tools/missing.mjs',
          '      node tools/check-b.mjs',
          '    env:',
          '      EXAMPLE: node tools/missing.mjs',
          '  - name: folded',
          '    run: >-',
          '      node',
          '      tools/check-c.mjs',
        ].join('\n'),
        exists: rel => rel !== 'tools/missing.mjs',
        checkScripts: [...baseScripts, 'tools/check-c.mjs'],
        excluded: {},
      },
    },
    {
      name: '基线',
      expectProblems: 0,
      input: { yamlText: baseYaml, exists: alwaysExists, checkScripts: baseScripts, excluded: {} },
    },
    {
      name: '引用了不存在的脚本',
      expectProblems: 1,
      input: {
        yamlText: `${baseYaml}\n  - name: 门禁 · missing\n    run: node tools/check-missing.mjs`,
        exists: (rel) => rel !== 'tools/check-missing.mjs',
        checkScripts: baseScripts,
        excluded: {},
      },
    },
    {
      name: '重复步骤名',
      expectProblems: 1,
      input: {
        yamlText: `${baseYaml}\n  - name: 门禁 · check-b\n    run: node tools/check-b.mjs --other`,
        exists: alwaysExists,
        checkScripts: baseScripts,
        excluded: {},
      },
    },
    {
      name: '重复 run 命令',
      expectProblems: 1,
      input: {
        yamlText: `${baseYaml}\n  - name: 门禁 · check-b-again\n    run: node tools/check-b.mjs`,
        exists: alwaysExists,
        checkScripts: baseScripts,
        excluded: {},
      },
    },
    {
      name: '新 check-* 未登记',
      expectProblems: 1,
      input: {
        yamlText: baseYaml,
        exists: alwaysExists,
        checkScripts: [...baseScripts, 'tools/check-new.mjs'],
        excluded: {},
      },
    },
    {
      name: '排除清单引用已不存在的脚本',
      expectProblems: 1,
      input: {
        yamlText: baseYaml,
        exists: alwaysExists,
        checkScripts: baseScripts,
        excluded: { 'tools/check-gone.mjs': '已删除' },
      },
    },
    {
      name: '排除清单缺原因',
      expectProblems: 1,
      input: {
        yamlText: baseYaml,
        exists: alwaysExists,
        checkScripts: [...baseScripts, 'tools/check-new.mjs'],
        excluded: { 'tools/check-new.mjs': '  ' },
      },
    },
    {
      name: '已登记脚本仍留在排除清单',
      expectProblems: 1,
      input: {
        yamlText: baseYaml,
        exists: alwaysExists,
        checkScripts: baseScripts,
        excluded: { 'tools/check-b.mjs': '重复登记' },
      },
    },
  ];

  let failed = 0;
  for (const arm of arms) {
    const { problems } = judge(arm.input);
    const ok = problems.length === arm.expectProblems;
    console.log(`${ok ? '  ✅' : '  ❌'} ${arm.name}：问题 ${problems.length}（期望 ${arm.expectProblems}）` +
      (ok ? '' : ` → ${problems.join(' | ')}`));
    if (!ok) failed += 1;
  }
  if (failed > 0) {
    console.error(`自检失败：${failed}/${arms.length} 个变异体未按期望判红。`);
    process.exit(1);
  }
  console.log(`✅ 自检通过：${arms.length}/${arms.length} 个变异体符合期望。`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.includes('--self-test')) runSelfTest();
  else runMain();
}