/**
 * 终端 UI 默认字体补丁（2026-12-07，用户实测「手机 UML 终端 ls 中文全变 ?」）。
 *
 * 现象与根因：xterm 的 `DEFAULT_OPTIONS.fontFamily` 是裸 `monospace`。ArkWeb 上该
 * 字体没有中文字形，渲染层把每个汉字画成 `?`（用户截图：`DSHM-????-20261201.md`）。
 * 同一 WebView 里的普通 UI 文字（用系统默认字体）中文是正常的 ⇒ 只有"终端显式指定的
 * 字体族"缺中文字形。
 *
 * 修法：把默认字体族换成**含中文字形的兜底链**（系统自带 `HarmonyOS_Sans_SC.ttf`，
 * 名字即 `HarmonyOS Sans SC`；再兜 `Noto Sans CJK SC`，最后才是 `monospace`）。
 * 中文字形优先于等宽 —— 宁可个别等宽对齐略松，也不能把文件名显示成 `?`。
 *
 * 标记 `DSHM_TERMINAL_FONT` 放在值前面的 JS 注释里（值本身是 CSS 字符串，不能塞标记）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RELATIVE = 'node_modules/@deepseek-ai/dsh-client-ui-sidebar-terminal/lib/client.terminal.js';
const ORIGINAL = 'fontFamily:`monospace`';
const MARKER = '/* DSHM_TERMINAL_FONT */ ';
const PATCHED = `${MARKER}fontFamily:\`"HarmonyOS Sans SC", "Noto Sans CJK SC", monospace\``;

/**
 * @param stage pack-core 的暂存树根（`<tree>`）
 * @returns 结果说明（写进 pack-core 日志）
 */
export function patchTerminalFont(stage) {
  const file = join(stage, RELATIVE);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return 'skip：核心树里没有侧栏终端 UI（上游结构变化？）';
  }
  if (text.includes(MARKER)) return '已打过（幂等）';
  const count = text.split(ORIGINAL).length - 1;
  if (count !== 1) {
    throw new Error(`终端字体补丁锚点异常：${RELATIVE} 里 fontFamily:\`monospace\` 出现 ${count} 次（期望 1 次）`);
  }
  writeFileSync(file, text.split(ORIGINAL).join(PATCHED));
  return '已注入（fontFamily → 含中文字形的兜底链）';
}
