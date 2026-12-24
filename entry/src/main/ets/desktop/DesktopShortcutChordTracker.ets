import { KeyCode } from '@kit.InputKit';
import { desktopShortcutFromEvent, desktopShortcutNormalize } from './DesktopShortcuts';
import type { DesktopShortcutKey } from './DesktopShortcuts';

/**
 * 单台设备的按住轨迹。
 *
 * 每台设备各自一份，绝不跨设备合并：外接键盘按住第一枚主键、软键盘再按第二枚，
 * 不构成双键。`emitted` 是"本次手势已经出过双键"的锁，只在整个手势全部松键后
 * 随轨迹一起丢弃，因此松开第二枚再按第三枚、或重复按同一枚，都不会再次输出双键。
 */
interface DesktopChordHold {
  /** 仍按住的主键码，按按下顺序；用于识别重复 Down 与第三枚。 */
  held: number[];
  /** 第一枚主键的码与当时的修饰位；双键的两枚主键必须修饰一致。 */
  firstCode: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** 本次手势是否已经输出过双键。 */
  emitted: boolean;
}

/**
 * 单台设备物理按住的修饰键，左右分开记。
 *
 * 左右分开是为了在两枚同义修饰键同时按住时不误判释放：左 Ctrl 松开、右 Ctrl 仍按住，
 * Ctrl 位仍成立。对双键判定只暴露合并后的 Ctrl/Alt/Shift 位。
 */
interface DesktopChordModifiers {
  ctrlLeft: boolean;
  ctrlRight: boolean;
  altLeft: boolean;
  altRight: boolean;
  shiftLeft: boolean;
  shiftRight: boolean;
}

/** 参与补充的修饰键：Ctrl / Alt / Shift，不含 Meta。 */
function desktopChordTrackedModifier(code: number): boolean {
  return code === KeyCode.KEYCODE_CTRL_LEFT || code === KeyCode.KEYCODE_CTRL_RIGHT ||
    code === KeyCode.KEYCODE_ALT_LEFT || code === KeyCode.KEYCODE_ALT_RIGHT ||
    code === KeyCode.KEYCODE_SHIFT_LEFT || code === KeyCode.KEYCODE_SHIFT_RIGHT;
}

/** Meta 不参与快捷键，出现即终止轨迹。 */
function desktopChordMetaModifier(code: number): boolean {
  return code === KeyCode.KEYCODE_META_LEFT || code === KeyCode.KEYCODE_META_RIGHT;
}

/**
 * 把物理按键流转成"单键或双键"的只读轨迹器。
 *
 * 同一枚物理按键会依次流经多个嵌套的按键处理器（预输入、组件、页面容器），
 * 每个处理器都调用 `keyFor` 取同一份判定。因此：
 * 1. 同一物理事件（timestamp + code + type + device 完全相同）只推进一次状态，
 *    后续调用返回同一个结果，不会把第二枚主键重复计成第三枚；
 * 2. `keyFor` 只读事件、只写自己的轨迹，不调用 `stopPropagation`，
 *    也不参与 PTY、IME、保留键的取舍——路由与消费完全留给调用方。
 *
 * 语义：
 * - 常态返回事件对应的 raw 单键（`desktopShortcutFromEvent`，不带 secondCode）；
 * - 同设备仍按住的 Ctrl/Alt/Shift 位会补进事件快照：ArkUI 在第二枚主键上丢掉 Ctrl 位时，
 *   仍按真实物理 Down/Up 还原双键；raw 的修饰位同样保留，覆盖"焦点进入时修饰键已按住"；
 * - 同一设备、同一修饰状态下两枚不同主键仍按住时，第二枚 Down 首次返回规范化双键；
 * - 重复 Down、第三枚及以后的主键只返回 raw 单键；轨迹被终止时仍未松开的主键，
 *   其重复 Down 也不会重建轨迹。
 * - 主键 Up 释放；修饰键真实释放、修饰位变化、Tab、Meta 与失焦 `reset()` 清空轨迹；
 * - 补充只取本设备的物理修饰键，绝不跨设备；晚到的旧事件不改状态，也不复活已失效的轨迹。
 */
export class DesktopShortcutChordTracker {
  private states: Map<number, DesktopChordHold> = new Map<number, DesktopChordHold>();
  private modifiers: Map<number, DesktopChordModifiers> = new Map<number, DesktopChordModifiers>();
  /** 物理仍按住的参与主键；轨迹被终止后旧键的重复 Down 不能借它重建轨迹。 */
  private mainHeld: Map<number, number[]> = new Map<number, number[]>();
  private lastTime: Map<number, number> = new Map<number, number>();
  private lastSignature: string = '';
  private lastKey: DesktopShortcutKey = { code: 0, ctrl: false, alt: false, shift: false };

  /**
   * 清空所有设备的轨迹；失焦、换输入面、开始录音时调用。
   *
   * 保留 `lastSignature` 与 `lastTime`：清空可能发生在某枚按键的处理器链中间
   * （例如按下快捷键后打开设置），同一枚物理事件随后再被问一次时必须仍返回"已处理"，
   * 更晚到达的旧事件也不能借清空复活轨迹。物理按住表随失焦一起丢弃：
   * 换焦点期间可能收不到主键 Up，留着反而会永久堵住该键。
   */
  reset(): void {
    this.states.clear();
    this.modifiers.clear();
    this.mainHeld.clear();
    this.lastKey = { code: 0, ctrl: false, alt: false, shift: false };
  }

  /** 读取本事件对应的快捷键：常态为 raw 单键，双键手势的第二枚 Down 为规范化双键。 */
  keyFor(event: KeyEvent): DesktopShortcutKey {
    const device: number = event.deviceId ?? -1;
    const down: boolean = event.type === KeyType.Down;
    const signature: string = `${event.timestamp}|${event.keyCode}|${down ? 'd' : 'u'}|${device}`;
    if (signature === this.lastSignature) { return this.lastKey; }

    const raw: DesktopShortcutKey = desktopShortcutFromEvent(event);
    const lastTime: number | undefined = this.lastTime.get(device);
    if (lastTime !== undefined && event.timestamp < lastTime) {
      // 晚到的旧事件：只回 raw，不改状态，也不复活已终止的候选。
      return raw;
    }
    this.lastTime.set(device, event.timestamp);

    let result: DesktopShortcutKey = raw;
    if (event.keyCode === KeyCode.KEYCODE_TAB) {
      // Tab changes the focused region for the whole window.
      this.states.clear();
    } else if (desktopChordMetaModifier(event.keyCode) || event.metaKey === 1) {
      this.states.delete(device);
    } else if (desktopChordTrackedModifier(event.keyCode)) {
      this.trackModifier(device, event);
    } else {
      const key: DesktopShortcutKey = this.supplement(device, raw);
      result = key;
      // 物理仍按住的主键再次 Down（长按重复，或轨迹已被修饰键变化终止后的迟到重复）
      // 不再重建轨迹：按下时没有留下轨迹的旧键，不能靠自动重复把自己补成新的第一枚。
      const repeated: boolean = down && this.holdMain(device, key.code);
      if (!down) { this.releaseMain(device, key.code); }
      if (!repeated) {
        if (!key.ctrl && !key.alt) {
          this.states.delete(device);
        } else {
          const hold: DesktopChordHold | undefined = this.states.get(device);
          if (hold !== undefined &&
            (hold.ctrl !== key.ctrl || hold.alt !== key.alt || hold.shift !== key.shift)) {
            // 修饰位变化即终止旧轨迹，不能把不同修饰状态的两枚主键拼成双键。
            this.states.delete(device);
          } else if (down) {
            result = this.press(device, key);
          } else if (event.type === KeyType.Up) {
            result = this.release(device, key);
          }
        }
      }
    }

    this.lastSignature = signature;
    this.lastKey = result;
    return result;
  }

  /**
   * 用本设备仍按住的物理修饰位补充事件快照，raw 已有的位保持不动。
   * 只读本设备的修饰轨迹，绝不借用其它设备。
   */
  private supplement(device: number, key: DesktopShortcutKey): DesktopShortcutKey {
    const physical: DesktopChordModifiers | undefined = this.modifiers.get(device);
    if (physical === undefined) { return key; }
    const ctrl: boolean = key.ctrl || physical.ctrlLeft || physical.ctrlRight;
    const alt: boolean = key.alt || physical.altLeft || physical.altRight;
    const shift: boolean = key.shift || physical.shiftLeft || physical.shiftRight;
    if (ctrl === key.ctrl && alt === key.alt && shift === key.shift) { return key; }
    return { code: key.code, ctrl: ctrl, alt: alt, shift: shift };
  }

  /**
   * 记录一次修饰键 Down/Up。
   *
   * - 真实 Up（包括从未见 Down 的 Up）一律让本设备旧候选失效；
   * - Down 只在真正改变合并后的修饰位时终止轨迹，重复 Down 或另一侧 Down 不重置仍按住的轨迹。
   */
  private trackModifier(device: number, event: KeyEvent): void {
    const physical: DesktopChordModifiers = this.modifiersFor(device);
    const down: boolean = event.type === KeyType.Down;
    this.setModifier(physical, event.keyCode, down);
    if (!down) {
      this.states.delete(device);
      return;
    }
    const hold: DesktopChordHold | undefined = this.states.get(device);
    if (hold === undefined) { return; }
    const effective: DesktopShortcutKey = this.supplement(device, desktopShortcutFromEvent(event));
    if (hold.ctrl !== effective.ctrl || hold.alt !== effective.alt || hold.shift !== effective.shift) {
      this.states.delete(device);
    }
  }

  private press(device: number, key: DesktopShortcutKey): DesktopShortcutKey {
    const hold: DesktopChordHold = this.holdFor(device);
    // 重复 Down（长按自动重复）只算一次按下。
    if (hold.held.indexOf(key.code) >= 0) { return key; }
    if (hold.held.length >= 2) {
      // 第三枚及以后：继续记录物理按住，保证 Up 能正确释放，但不再出双键。
      hold.held.push(key.code);
      return key;
    }
    if (hold.held.length === 1) {
      hold.held.push(key.code);
      const sameModifiers: boolean =
        hold.ctrl === key.ctrl && hold.alt === key.alt && hold.shift === key.shift;
      if (hold.emitted || !sameModifiers || hold.firstCode === key.code) { return key; }
      hold.emitted = true;
      const raw: DesktopShortcutKey = {
        code: hold.firstCode, ctrl: key.ctrl, alt: key.alt, shift: key.shift, secondCode: key.code };
      return desktopShortcutNormalize(raw);
    }
    hold.held.push(key.code);
    hold.firstCode = key.code;
    hold.ctrl = key.ctrl;
    hold.alt = key.alt;
    hold.shift = key.shift;
    return key;
  }

  private release(device: number, key: DesktopShortcutKey): DesktopShortcutKey {
    const hold: DesktopChordHold | undefined = this.states.get(device);
    if (hold !== undefined) {
      const index: number = hold.held.indexOf(key.code);
      if (index >= 0) { hold.held.splice(index, 1); }
      // 只有全部主键松开才丢弃轨迹；否则保留 emitted，避免"松第二枚再按第三枚"重新出双键。
      if (hold.held.length === 0) { this.states.delete(device); }
    }
    return key;
  }

  /** 记录物理按下的主键；返回该键此前是否已经按住（即这是一次重复 Down）。 */
  private holdMain(device: number, code: number): boolean {
    const held: number[] | undefined = this.mainHeld.get(device);
    if (held === undefined) {
      this.mainHeld.set(device, [code]);
      return false;
    }
    if (held.indexOf(code) >= 0) { return true; }
    held.push(code);
    return false;
  }

  private releaseMain(device: number, code: number): void {
    const held: number[] | undefined = this.mainHeld.get(device);
    if (held === undefined) { return; }
    const index: number = held.indexOf(code);
    if (index >= 0) { held.splice(index, 1); }
    if (held.length === 0) { this.mainHeld.delete(device); }
  }

  private holdFor(device: number): DesktopChordHold {
    const existing: DesktopChordHold | undefined = this.states.get(device);
    if (existing !== undefined) { return existing; }
    const created: DesktopChordHold = {
      held: [], firstCode: 0, ctrl: false, alt: false, shift: false, emitted: false };
    this.states.set(device, created);
    return created;
  }

  private modifiersFor(device: number): DesktopChordModifiers {
    const existing: DesktopChordModifiers | undefined = this.modifiers.get(device);
    if (existing !== undefined) { return existing; }
    const created: DesktopChordModifiers = {
      ctrlLeft: false, ctrlRight: false, altLeft: false, altRight: false,
      shiftLeft: false, shiftRight: false };
    this.modifiers.set(device, created);
    return created;
  }

  private setModifier(state: DesktopChordModifiers, code: number, down: boolean): void {
    if (code === KeyCode.KEYCODE_CTRL_LEFT) {
      state.ctrlLeft = down;
    } else if (code === KeyCode.KEYCODE_CTRL_RIGHT) {
      state.ctrlRight = down;
    } else if (code === KeyCode.KEYCODE_ALT_LEFT) {
      state.altLeft = down;
    } else if (code === KeyCode.KEYCODE_ALT_RIGHT) {
      state.altRight = down;
    } else if (code === KeyCode.KEYCODE_SHIFT_LEFT) {
      state.shiftLeft = down;
    } else if (code === KeyCode.KEYCODE_SHIFT_RIGHT) {
      state.shiftRight = down;
    }
  }
}
