#!/usr/bin/env node
/**
 * 门禁：插件详情 README 的 HTML→Markdown 归一化。
 *
 * 【为什么要有】社区插件 README 普遍带 raw HTMl（`<h1 align="center">`、badge 的
 * `<a><img></a>`）。本机 MarkdownRenderer 不解析原始 HTML，会把标签当正文显示；
 * 之前真机上就能看到 `<h1 align="center">dsh-cost-meter</h1>` 这类原文。
 *
 * 【判据】两条：
 *   1. 行为：把 `DesktopPluginDocumentText.ets` 当 TS 载入（Node 24 可直接跑），
 *      对固定样本断言输出（标题变 `# `、badge 变 `![alt](src)`、残余标签清零）。
 *   2. 接线：插件详情必须把文档过这个函数，而不是直接把原文丢给渲染器。
 *
 * `--self-test` 会对四类变异体判红：去掉标题规则、去掉链接/图片规则、函数直接返回原文、
 * 详情页改回直传原文。
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = 'entry/src/main/ets/desktop/DesktopPluginDocumentText.ets';
const PANE = 'entry/src/main/ets/desktop/DesktopPluginsPane.ets';

const FIXTURES = [
  {
    name: 'h1 居中标题',
    input: '<h1 align="center">dsh-cost-meter</h1>',
    expect: (out) => out.startsWith('# dsh-cost-meter'),
    why: '标题要变 Markdown 标题，不能留标签'
  },
  {
    name: 'badge 链接',
    input: '<a href="https://x/y"><img src="https://x/b.svg" alt="npm"></a>',
    expect: (out) => out === '![npm](https://x/b.svg)',
    why: 'badge 要走 Markdown 图片语法'
  },
  {
    name: '居中段落',
    input: '<p align="center">Cost tracking for DSH</p>',
    expect: (out) => out === 'Cost tracking for DSH',
    why: '段落标签要剥掉、正文保留'
  },
  {
    name: '行内强调与换行',
    input: '<strong>a</strong><br>b',
    expect: (out) => out === '**a**\nb',
    why: 'strong/br 要换成 Markdown'
  },
  {
    name: '列表项',
    input: '<ul><li>a</li><li>b</li></ul>',
    expect: (out) => out.includes('- a') && out.includes('- b'),
    why: 'li 要变无序列表项'
  },
  {
    name: '纯 Markdown 透传',
    input: '## 标题\n\n正文 `code`',
    expect: (out) => out === '## 标题\n\n正文 `code`',
    why: '没有 HTML 时不能改写原文'
  },
  {
    name: '空输入',
    input: '',
    expect: (out) => out === '',
    why: '空输入原样返回'
  },
  {
    name: '残余标签清零',
    input: '<div><span>x</span></div><details open><summary>S</summary>body</details>',
    expect: (out) => !/[<>]/.test(out) && out.includes('**S**') && out.includes('x'),
    why: '不认识的标签要剥掉，summary 变加粗'
  }
];

function read(root, rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function checkPaneWiring(source) {
  const failures = [];
  if (!source.includes("from './DesktopPluginDocumentText'")) {
    failures.push('详情页没有 import DesktopPluginDocumentText');
  }
  if (!source.includes('text: desktopPluginDocumentText(this.bundleDocument.markdown)')) {
    failures.push('详情页仍在直传原文（应为 text: desktopPluginDocumentText(this.bundleDocument.markdown)）');
  }
  return failures;
}

async function checkBehavior(source) {
  const dir = mkdtempSync(join(tmpdir(), 'dshm-doc-text-'));
  const file = join(dir, 'model.ts');
  writeFileSync(file, source, 'utf8');
  try {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.desktopPluginDocumentText !== 'function') {
      return ['模型没有导出 desktopPluginDocumentText'];
    }
    const failures = [];
    for (const fixture of FIXTURES) {
      let out = '';
      try {
        out = mod.desktopPluginDocumentText(fixture.input);
      } catch (error) {
        failures.push(`${fixture.name}：抛错 ${String(error && error.message ? error.message : error)}`);
        continue;
      }
      if (!fixture.expect(out)) {
        failures.push(`${fixture.name}：期望「${fixture.why}」，实际 ${JSON.stringify(out)}`);
      }
    }
    return failures;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runChecks(modelSource, paneSource) {
  const failures = [];
  if (!/export function desktopPluginDocumentText\(raw: string\): string/.test(modelSource)) {
    failures.push('模型签名不对（应为 export function desktopPluginDocumentText(raw: string): string）');
  }
  failures.push(...checkPaneWiring(paneSource));
  failures.push(...await checkBehavior(modelSource));
  return failures;
}

function mutate(modelSource, paneSource, kind) {
  switch (kind) {
    case 'drop-headings':
      return { model: modelSource.replace('  result = replaceHeadings(result);\n', ''), pane: paneSource };
    case 'drop-links':
      return {
        model: modelSource
          .replace('  let result: string = replaceLinks(source);\n', '  let result: string = source;\n')
          .replace('  result = replaceImages(result);\n', ''),
        pane: paneSource
      };
    case 'passthrough':
      return { model: modelSource.replace(/export function desktopPluginDocumentText\([\s\S]*\n\}\n$/, 'export function desktopPluginDocumentText(raw: string): string {\n  return raw;\n}\n'), pane: paneSource };
    case 'pane-raw':
      return {
        model: modelSource,
        pane: paneSource.replace('text: desktopPluginDocumentText(this.bundleDocument.markdown)', 'text: this.bundleDocument.markdown')
      };
    default:
      throw new Error(`unknown mutation ${kind}`);
  }
}

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const modelSource = read(ROOT, MODEL);
  const paneSource = read(ROOT, PANE);
  const failures = await runChecks(modelSource, paneSource);
  if (failures.length > 0) {
    console.error('❌ 插件详情文档归一化门禁失败：');
    for (const line of failures) {
      console.error(`   - ${line}`);
    }
    process.exit(1);
  }
  if (selfTest) {
    const kinds = ['drop-headings', 'drop-links', 'passthrough', 'pane-raw'];
    let red = 0;
    for (const kind of kinds) {
      const changed = mutate(modelSource, paneSource, kind);
      if (changed.model === modelSource && changed.pane === paneSource) {
        console.error(`❌ 变异体 ${kind} 没有改动任何源码（判据失配）`);
        process.exit(1);
      }
      const mutantFailures = await runChecks(changed.model, changed.pane);
      if (mutantFailures.length === 0) {
        console.error(`❌ 变异体 ${kind} 仍然判绿（门禁不自洽）`);
        process.exit(1);
      }
      red += 1;
    }
    console.log(`✅ 自检通过：${kinds.length} 个变异体全部判红（${red}/${kinds.length}），现状判绿。`);
    return;
  }
  console.log('✅ 通过：插件详情 README 归一化行为正确，且详情页已接线。');
}

main().catch((error) => {
  console.error(`❌ 门禁执行失败：${String(error && error.stack ? error.stack : error)}`);
  process.exit(1);
});
