import { KeyCode } from '@kit.InputKit';

/**
 * Enter / Space 激活「链式 onClick 的伪按钮」。
 *
 * 对齐 WebUI：同类入口一律写成 <button>，键盘 Tab 能到、回车能触发（qG #12）。
 * 原生侧 Text / Row 上的 onClick 只响应指针，所以补 focusable(true) + 本函数；
 * 只认按下沿，避免长按重复触发。
 */
export function activateOnKey(event: KeyEvent, run: () => void): boolean {
  if (event.type !== KeyType.Down) {
    return false;
  }
  const code: number = event.keyCode;
  if (code !== KeyCode.KEYCODE_ENTER && code !== KeyCode.KEYCODE_NUMPAD_ENTER &&
    code !== KeyCode.KEYCODE_SPACE) {
    return false;
  }
  run();
  return true;
}
