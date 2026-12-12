/**
 * 设置页「打开配置文件」按钮移除补丁（2026-12-07，用户要求）。
 *
 * 鸿蒙端没有可用的"打开外部编辑器/文件管理器定位"通道，这个按钮点了也没用
 * ⇒ 用户要求三端设置顶部**不再显示**。补丁把 `SettingsDocumentAction` 的渲染
 * 直接短路为 `null`（保留 hook 调用顺序，避免 React 规则问题），按钮与它依赖的
 * 加载流程都不再出现在界面上。
 *
 * 标记 `DSHM_SETTINGS_NO_DOC` 放在返回语句后（minified bundle 里加注释是合法的）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RELATIVE = 'node_modules/@deepseek-ai/dsh-client-ui-settings-general/lib/client.js';
const ANCHOR = 'function SettingsDocumentAction({controller,useSnapshot,t}){const state=useSnapshot(snapshot=>snapshot);'
  + '(0,react.useEffect)(()=>{controller.load()},[controller]);const openDocument=(0,react.useCallback)(()=>{controller.open()},[controller]);'
  + 'if(state.status!==`ready`)return null;';
const MARKER = '/* DSHM_SETTINGS_NO_DOC */';
const PATCHED = 'function SettingsDocumentAction({controller,useSnapshot,t}){const state=useSnapshot(snapshot=>snapshot);'
  + '(0,react.useEffect)(()=>{controller.load()},[controller]);const openDocument=(0,react.useCallback)(()=>{controller.open()},[controller]);'
  + 'return null; ' + MARKER;

/**
 * @param stage pack-core 的暂存树根（`<tree>`）
 * @returns 结果说明（写进 pack-core 日志）
 */
export function patchSettingsNoDocumentAction(stage) {
  const file = join(stage, RELATIVE);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return 'skip：核心树里没有设置页 UI（上游结构变化？）';
  }
  if (text.includes(MARKER)) return '已打过（幂等）';
  const count = text.split(ANCHOR).length - 1;
  if (count !== 1) {
    throw new Error(`设置页「打开配置文件」补丁锚点异常：出现 ${count} 次（期望 1 次）`);
  }
  writeFileSync(file, text.split(ANCHOR).join(PATCHED));
  return '已注入（隐藏设置顶部「打开配置文件」按钮）';
}
