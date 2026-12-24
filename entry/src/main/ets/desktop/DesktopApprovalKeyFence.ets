import type { UIContext } from '@kit.ArkUI';

const UNKNOWN_WINDOW = -1;
const heldKeys: Map<number, Set<string>> = new Map();

export function desktopApprovalKeyWindow(context: UIContext): number {
  try {
    const id = context.getWindowId?.();
    return id !== undefined && Number.isInteger(id) && id >= 0 ? id : UNKNOWN_WINDOW;
  } catch (_) {
    return UNKNOWN_WINDOW;
  }
}

function approvalKeyId(device: number, code: number): string {
  return device + ':' + code;
}

export function fenceDesktopApprovalKey(windowId: number, device: number, code: number): void {
  const keys = heldKeys.get(windowId) ?? new Set<string>();
  keys.add(approvalKeyId(device, code));
  heldKeys.set(windowId, keys);
}

export function desktopApprovalKeyFenced(windowId: number, device: number, code: number): boolean {
  const key = approvalKeyId(device, code);
  return heldKeys.get(windowId)?.has(key) === true || heldKeys.get(UNKNOWN_WINDOW)?.has(key) === true;
}

function releaseWindowKey(windowId: number, key: string): void {
  const keys = heldKeys.get(windowId);
  if (keys !== undefined && keys.delete(key) && keys.size === 0) { heldKeys.delete(windowId); }
}

/** A lost-focus press remains fenced until its matching physical release is observed. */
export function observeDesktopApprovalKeyRelease(context: UIContext, event: KeyEvent): void {
  if (event.type !== KeyType.Up || heldKeys.size === 0) { return; }
  const key = approvalKeyId(event.deviceId, event.keyCode);
  const windowId = desktopApprovalKeyWindow(context);
  releaseWindowKey(windowId, key);
  if (windowId !== UNKNOWN_WINDOW) { releaseWindowKey(UNKNOWN_WINDOW, key); }
}
