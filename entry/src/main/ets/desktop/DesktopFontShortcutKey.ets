import { KeyCode } from '@kit.InputKit';
import type { DesktopShortcutKey } from './DesktopShortcuts';

/**
 * 桌面字号快捷键的唯一匹配来源。
 *
 * 固定组合（不可录制、不可被自定义占用）：
 *   Ctrl+= / Ctrl+Shift+= → 增大字号
 *   Ctrl+-                → 减小字号
 * 拒绝 Meta、Alt 以及 Shift+-（即 Ctrl+Shift+-）。
 */
export const DESKTOP_FONT_STEP_DOWN: number = -1;
export const DESKTOP_FONT_STEP_UP: number = 1;

export interface DesktopFontShortcutFixed {
  label: string;
  keys: string[];
}

interface DesktopFontShortcutLabels {
  increase: string;
  decrease: string;
}

/**
 * 两条固定参考标签，逐字取随包 WebUI 的 `fontSize.text.increase` /
 * `fontSize.text.decrease`（dsh-client-ui-theme `locales.ts` 的八语）。
 * 只覆盖随包语言；其余 locale 一律回落英语。
 */
const DESKTOP_FONT_SHORTCUT_COPY: Record<string, DesktopFontShortcutLabels> = {
  'zh': { increase: '增大字号', decrease: '减小字号' },
  'en': { increase: 'Increase font size', decrease: 'Decrease font size' },
  'ja': { increase: 'フォントサイズを大きくする', decrease: 'フォントサイズを小さくする' },
  'es': { increase: 'Aumentar el tamaño de fuente', decrease: 'Disminuir el tamaño de fuente' },
  'fr': { increase: 'Augmenter la taille de la police', decrease: 'Diminuer la taille de la police' },
  'de': { increase: 'Schriftgröße erhöhen', decrease: 'Schriftgröße verringern' },
  'ru': { increase: 'Увеличить размер шрифта', decrease: 'Уменьшить размер шрифта' },
  'pt': { increase: 'Aumentar o tamanho da fonte', decrease: 'Diminuir o tamanho da fonte' }
};

/** 固定键不变，只把标签换成当前界面语言。 */
export function desktopFontShortcutRows(locale: string): DesktopFontShortcutFixed[] {
  const copy: DesktopFontShortcutLabels | undefined = DESKTOP_FONT_SHORTCUT_COPY[locale.toLowerCase()];
  const labels: DesktopFontShortcutLabels = copy === undefined ? DESKTOP_FONT_SHORTCUT_COPY['en'] : copy;
  return [
    { label: labels.increase, keys: ['Ctrl', '='] },
    { label: labels.decrease, keys: ['Ctrl', '-'] }
  ];
}

/** +1 增大、-1 减小、0 不匹配。纯函数，供工作区与终端复用。 */
export function desktopFontSizeStep(event: KeyEvent): number {
  if (event.metaKey === 1) { return 0; }
  if (event.getModifierKeyState?.(['Alt']) === true) { return 0; }
  if (event.getModifierKeyState?.(['Ctrl']) !== true) { return 0; }
  const shift: boolean = event.getModifierKeyState?.(['Shift']) === true;
  if (event.keyCode === KeyCode.KEYCODE_EQUALS) { return DESKTOP_FONT_STEP_UP; }
  if (event.keyCode === KeyCode.KEYCODE_MINUS && !shift) { return DESKTOP_FONT_STEP_DOWN; }
  return 0;
}

/** 单个主键是否落在字号固定键上；修饰键条件由调用方统一判定。 */
function fontSizeReservedCode(code: number, shift: boolean): boolean {
  if (code === KeyCode.KEYCODE_EQUALS) { return true; }
  return code === KeyCode.KEYCODE_MINUS && !shift;
}

/**
 * 录制/占用判断：该绑定是否属于字号固定键。固定键优先，自定义不得抢占。
 * 双主键时任一主键命中同修饰组合即视为占用；单键行为不变。
 */
export function desktopFontSizeReserved(key: DesktopShortcutKey): boolean {
  if (!key.ctrl || key.alt) { return false; }
  if (fontSizeReservedCode(key.code, key.shift)) { return true; }
  const second: number | undefined = key.secondCode;
  return second !== undefined && second !== 0 && fontSizeReservedCode(second, key.shift);
}
