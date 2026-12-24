import { inputDevice } from '@kit.InputKit';

/**
 * Whole-window hover capability, standing in for the WebUI
 * `@media (hover: hover)` gate.
 *
 * The App SDK exposes no browser "primary pointer" flag, so the closest
 * permission-free signal is the device list: a mouse or touchpad present means
 * the environment can hover, and devices with only touch/pen/keyboard keep the
 * WebUI no-hover mode where every action row stays visible. Newly attached or
 * detached devices are picked up through the input-device change callback, so
 * the signal does not wait for the first pointer event inside the chat.
 *
 * All calls are gated by the `InputDevice` syscap and never require a
 * permission; failures leave the mode at the last known value.
 */
const hoverListeners: Set<(hover: boolean) => void> = new Set<(hover: boolean) => void>();
let hoverKnown: boolean = false;
let hoverCapable: boolean = false;
let watching: boolean = false;
let deviceRevision: number = 0;

const deviceChanged: () => void = (): void => { refreshDesktopHoverPointer(); };

function deviceHasHover(deviceId: number): boolean {
  try {
    const sources = inputDevice.getDeviceInfoSync(deviceId).sources;
    return sources.includes('mouse') || sources.includes('touchpad');
  } catch (_) {
    return false;
  }
}

function publish(hover: boolean): void {
  hoverKnown = true;
  hoverCapable = hover;
  hoverListeners.forEach((listener: (hover: boolean) => void): void => { listener(hover); });
}

export function refreshDesktopHoverPointer(): void {
  if (!watching || !canIUse('SystemCapability.MultimodalInput.Input.InputDevice')) { return; }
  const revision: number = ++deviceRevision;
  inputDevice.getDeviceList().then((ids: Array<number>): void => {
    if (revision !== deviceRevision) { return; }
    let hover: boolean = false;
    for (const id of ids) {
      if (deviceHasHover(id)) {
        hover = true;
        break;
      }
    }
    publish(hover);
  }).catch((): void => {});
}

export function observeDesktopHoverPointer(listener: (hover: boolean) => void): void {
  hoverListeners.add(listener);
  if (watching) {
    if (hoverKnown) { listener(hoverCapable); }
    return;
  }
  watching = true;
  if (canIUse('SystemCapability.MultimodalInput.Input.InputDevice')) {
    try {
      inputDevice.on('change', deviceChanged);
    } catch (_) {}
  }
  refreshDesktopHoverPointer();
}

export function releaseDesktopHoverPointer(listener: (hover: boolean) => void): void {
  hoverListeners.delete(listener);
  if (hoverListeners.size > 0 || !watching) { return; }
  watching = false;
  deviceRevision++;
  hoverKnown = false;
  try {
    inputDevice.off('change', deviceChanged);
  } catch (_) {}
}
