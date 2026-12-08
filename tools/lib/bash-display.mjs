// Injected into the upstream tool module when materializing the core tree.
function previewBashLines(text) {
  const lines = text.split('\n');
  const count = lines.length - Number(text.endsWith('\n'));
  if (count <= 200) return text;
  return [...lines.slice(0, 100), `[output preview: ${count} lines; ${count - 200} omitted]`,
    ...lines.slice(count - 100)].join('\n');
}

/*
 * 【P2-1 最终展示链（2026-12-03）】Web UI 终端卡的行数预算，与上面 previewBashLines
 * 的 200 行（头 100 + 尾 100）同阈值：工具级预算只约束进入会话上下文的文本，
 * 聊天工具行（ToolRow）与 Bash 行（bash-sample）的 TerminalBlock 把 maxLines 传成
 * Infinity ⇒ 300/600 行输出展开即全量渲染（spill 写失败时工具级还会保留全文）。
 * 收敛为有限值后由 TerminalBlock 内建头/尾截断 + “其余 {n} 行”展开按钮兜住：
 * 前 100 行 + 省略提示 + 后 100 行，完整输出仍可一键展开（数据零丢失）。
 */
export const DSHM_TERMINAL_DISPLAY_MAX_LINES = 200;

export function patchBashTerminalDisplay(source) {
  const marker = `maxLines:${DSHM_TERMINAL_DISPLAY_MAX_LINES}/*DSHM_TERMINAL_DISPLAY_MAX_LINES*/`;
  if (source.includes(marker)) return source;
  const edits = [
    ['...terminalBody.card,maxLines:Infinity,', `...terminalBody.card,${marker},`],
    ['...terminal.card,maxLines:Infinity,', `...terminal.card,maxLines:${DSHM_TERMINAL_DISPLAY_MAX_LINES},`]
  ];
  for (const [before, after] of edits) {
    if (source.split(before).length !== 2) throw new Error(`Unexpected dsh-client-ui-tool source: ${before}`);
    source = source.replace(before, () => after);
  }
  return source;
}

export function patchPersistentBashDisplay(source) {
  const anchor = 'const rendered = maybeTruncate(output.text, maxOutputChars, output.incomplete);';
  const marker = '/*DSHM_PERSISTENT_BASH_PREVIEW*/';
  if (source.includes(marker)) return source;
  if (source.split(anchor).length !== 2) throw new Error('Unexpected persistent Bash capture format');
  return `import { mkdtempSync as dshmMkdtemp, writeFileSync as dshmWrite } from 'node:fs';\nimport { tmpdir as dshmTmp } from 'node:os';\nimport { join as dshmJoin } from 'node:path';\n${previewBashLines.toString()}\n` + source.replace(anchor, () => `${marker}
    const preview = previewBashLines(output.text);
    let rendered = maybeTruncate(preview, maxOutputChars, output.incomplete);
    if (preview !== output.text) {
      try {
        const file = dshmJoin(dshmMkdtemp(dshmJoin(dshmTmp(), 'bash-output-')), 'output.txt');
        dshmWrite(file, output.text, {mode: 0o600});
        rendered += '\\n[output truncated; ' + (output.incomplete ? 'retained output: ' : 'full output: ') + file + ']';
      } catch { rendered += '\\n[output truncated; output file unavailable]'; }
    }`);
}

export function patchBashDisplay(source) {
  /*
   * 【P2-1 真机复现（2026-12-04）】旧补丁只在 spill 写成功时才截断：
   * `catch { /* Keep the full text ... *\/ }` 一旦 tmpdir 不可写（PC 沙箱、只读
   * 写入面），300/600 行原样进模型上下文 —— 这正是"仍不截断"的现场。
   * 先做一次幂等升级，再按未打过补丁的新树走常规插桩。
   */
  if (source.includes('/* Keep the full text if the spill cannot be written. */')) {
    source = source.replace('} catch { /* Keep the full text if the spill cannot be written. */ }',
      '} catch { return { text: preview, truncated: true }; /*DSHM_BASH_SPILL_FALLBACK*/ }');
  }
  if (source.includes(previewBashLines.toString()) && source.includes("'bash-output-'")
    && source.includes('DSHM_BASH_SPILL_FALLBACK')) return source;
  const edits = [
    ['function streamText(output) {', `${previewBashLines.toString()}\nfunction streamText(output) {`],
    ['function canonicalBashResult(result, cwd) {', `import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
function canonicalBashResult(result, cwd) {`],
    ['const output = (stream) => ({', `const output = (stream) => {
    if (stream.truncated && stream.spillPath) return { ...stream, text: previewBashLines(stream.text) };
    if (!stream.truncated) {
      const preview = previewBashLines(stream.text);
      if (preview !== stream.text) {
        try {
          const spillPath = stream.spillPath ?? join(mkdtempSync(join(tmpdir(), 'bash-output-')), 'output.txt');
          if (!stream.spillPath) writeFileSync(spillPath, stream.text, { mode: 0o600 });
          return { text: preview, truncated: true, spillPath };
        } catch { return { text: preview, truncated: true }; /*DSHM_BASH_SPILL_FALLBACK*/ }
      }
    }
    return { text: stream.text, truncated: stream.truncated,
      ...(stream.spillPath !== undefined ? { spillPath: stream.spillPath } : {}) };
  };`],
    ['\n\t\ttext: stream.text,\n\t\ttruncated: stream.truncated,\n\t\t...stream.spillPath !== void 0 ? { spillPath: stream.spillPath } : {}\n\t});', ''],
    ['Long output is truncated to its tail;', 'Long output may show a head/tail preview;']
  ];
  for (const [before, after] of edits) {
    if (source.split(before).length !== 2) throw new Error(`Unexpected dsh-tool-bash source: ${before}`);
    source = source.replace(before, () => after);
  }
  return source;
}
