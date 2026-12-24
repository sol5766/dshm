import { KeyCode } from '@kit.InputKit';

/**
 * 自定义对话框物理键盘 Escape 关闭的共享判据（2026-12-16 第 5 轮）。
 *
 * WebUI 真源：`dsh-client-ui-primitives/src/client/useModalLayer.ts:73-80`：
 * 仅无修饰的 Escape（`!event.shiftKey`，且 Ctrl / Alt / Meta 不按下）触发当前弹层 `onClose`；
 * 组合输入（IME）期间不关闭，交给输入法取消组合。原生 `openCustomDialog` 只响应系统返回键，
 * 物理键盘 Escape 不会自动关闭，因此各对话框根节点与输入框在 IME 之前共用同一判据。
 */
export function desktopDialogPlainEscape(event: KeyEvent): boolean {
  if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE || event.metaKey === 1) {
    return false;
  }
  return event.getModifierKeyState?.(['Ctrl']) !== true && event.getModifierKeyState?.(['Alt']) !== true &&
    event.getModifierKeyState?.(['Shift']) !== true;
}

/** 命中无修饰 Escape 时消费事件并执行关闭回调；其余按键放行，避免重复触发或提交流程。 */
export function desktopDialogEscapeClose(event: KeyEvent, close: () => void): boolean {
  if (!desktopDialogPlainEscape(event)) { return false; }
  event.stopPropagation();
  close();
  return true;
}