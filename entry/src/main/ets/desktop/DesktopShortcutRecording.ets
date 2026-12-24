/*
 * 快捷键录制的物理按键状态机（独立、可单测）。
 *
 * 现有 `DesktopShortcutDialog.ets` 在组件里直接维护 `pending`，只在"松开主键"时提交，
 * 且完全没有区分事件来自哪一块输入设备。这里把录制语义抽成模型，目标与上游编辑器
 * `Editor.tsx` 对齐，并补上"一块设备一条 pending"的隔离：
 *
 *   1. 1 或 2 个主键：一次录制认可一枚字符键/功能键，或两枚同一设备、同一修饰位
 *      （ctrl/alt/shift 完全一致）的主键组成双键组合；两枚主键输入顺序无关。
 *   2. 先松哪一个都提交一次：只要松开的是参与本组合的 Ctrl/Alt/Shift（按左右类匹配）
 *      或任一参与主键，就以"原事件 deviceId"为准提交一次；此后其余松键独立无写。
 *   3. 外设隔离：只有 `acceptsDevice` 认可的那块设备能建立/改变 pending；
 *      来自别设备的 down/up（含重复投递）既不保存、也不动本设备的 pending。
 *   4. 重按修饰键 = 重新开始：同一设备在主键按下后改变修饰键，
 *      丢弃旧 pending，等所有键松开再录。
 *   5. 第三枚主键直接拒绝并锁到全部主键松开；非法的第二枚主键只丢弃旧 pending，
 *      绝不把旧 pending 当作单键保存。
 *   6. 物理 held 必须正确：即使没有候选 binding（UI 已先报 reserved/meta），
 *      也要记录按键的按下/松开，绝不在松键时误保存。
 *   7. `reset()` 覆盖旧键晚到、无候选与外部重来：清空设备归属与全部物理状态。
 *
 * 状态三元组与上游一致：`pending`（当前候选组合）、`held`（物理按住的主键集合）、
 * `blocked`（提交后/多主键后锁住，直到全部主键松开）。
 */

import { KeyCode } from '@kit.InputKit';
import { desktopShortcutNormalize } from './DesktopShortcuts';
import type { DesktopShortcutKey } from './DesktopShortcuts';

/** 录制状态机的一次结果，供 UI 决定预览、清除、提交或报错。 */
export enum DesktopShortcutRecordingStatus {
  /** 什么都不做（外来设备、重复投递、被 blocked 吞掉等）。 */
  NONE = 0,
  /** 出现/更新了一个可预览的候选组合，`binding` 即候选。 */
  PREVIEW = 1,
  /** 丢弃了旧 pending（重按修饰键等），UI 应清掉预览。 */
  CLEAR = 2,
  /** 提交一次，`binding` 即要保存的组合（仅本设备松键可产生）。 */
  COMMIT = 3,
  /** 出现第三枚主键，拒绝并锁到全部主键松开。 */
  MULTIPLE = 4
}

/** 录制结果。`binding` 仅在 PREVIEW / COMMIT 时存在。 */
export interface DesktopShortcutRecordingResult {
  status: DesktopShortcutRecordingStatus;
  binding?: DesktopShortcutKey;
}

function isCtrl(code: number): boolean {
  return code === KeyCode.KEYCODE_CTRL_LEFT || code === KeyCode.KEYCODE_CTRL_RIGHT;
}

function isAlt(code: number): boolean {
  return code === KeyCode.KEYCODE_ALT_LEFT || code === KeyCode.KEYCODE_ALT_RIGHT;
}

function isShift(code: number): boolean {
  return code === KeyCode.KEYCODE_SHIFT_LEFT || code === KeyCode.KEYCODE_SHIFT_RIGHT;
}

/**
 * 该 keyCode 是否是参与者修饰键（Ctrl / Alt / Shift，左右都算）。
 *
 * 只有左/右键位不同、语义相同的修饰键归为一类；主键、Meta、Escape 都返回 false。
 */
export function desktopShortcutRecordingModifier(code: number): boolean {
  return isCtrl(code) || isAlt(code) || isShift(code);
}

/**
 * 松开事件 `code` 是否命中候选组合里"参与"的修饰键（按左右类匹配）。
 *
 * 只在候选 `binding` 里真把该类修饰键计入组合时才算命中，因此
 * "先松开一个无关修饰键"不会有任何写入。
 */
function modifierParticipates(binding: DesktopShortcutKey, code: number): boolean {
  if (isCtrl(code)) {
    return binding.ctrl;
  }
  if (isAlt(code)) {
    return binding.alt;
  }
  if (isShift(code)) {
    return binding.shift;
  }
  return false;
}

function resultNone(): DesktopShortcutRecordingResult {
  return { status: DesktopShortcutRecordingStatus.NONE };
}

function resultClear(): DesktopShortcutRecordingResult {
  return { status: DesktopShortcutRecordingStatus.CLEAR };
}

function resultMultiple(): DesktopShortcutRecordingResult {
  return { status: DesktopShortcutRecordingStatus.MULTIPLE };
}

function resultPreview(binding: DesktopShortcutKey): DesktopShortcutRecordingResult {
  return { status: DesktopShortcutRecordingStatus.PREVIEW, binding: binding };
}

function resultCommit(binding: DesktopShortcutKey): DesktopShortcutRecordingResult {
  return { status: DesktopShortcutRecordingStatus.COMMIT, binding: binding };
}

/**
 * 纯快捷键文本键（不带任何修饰键的 Escape）。
 *
 * 录制态里裸 Escape 表示"取消录制"，带 Ctrl/Alt/Shift/Meta 的 Escape 应作为候选键，
 * 不能被误当成取消。这里只做判定，不触发任何动作。
 */
export function desktopShortcutPlainEscape(event: KeyEvent): boolean {
  if (event.keyCode !== KeyCode.KEYCODE_ESCAPE) {
    return false;
  }
  if (event.metaKey === 1) {
    return false;
  }
  if (event.getModifierKeyState?.(['Ctrl']) === true) {
    return false;
  }
  if (event.getModifierKeyState?.(['Alt']) === true) {
    return false;
  }
  if (event.getModifierKeyState?.(['Shift']) === true) {
    return false;
  }
  return true;
}

/**
 * 一块输入设备一条录制会话。
 *
 * 第一枚主键 Down 绑定设备，随后的按键都带上原事件的 deviceId。
 */
export class DesktopShortcutRecording {
  /** 认领当前录制会话的设备；`undefined` 表示没有按住的主键。 */
  private ownerDevice: number | undefined = undefined;
  /** 当前候选组合（单键或双主键）。主键已按下但没有候选时为 undefined。 */
  private pending: DesktopShortcutKey | undefined = undefined;
  /** 物理按住的主键集合（不含修饰键，与上游 `held` 同形）。 */
  private held: number[] = [];
  /** 提交后/多主键后锁住，直到所有主键松开。 */
  private blocked: boolean = false;

  /**
   * 清空一次录制的全部状态，并释放设备归属。
   *
   * 释放归属是"外部重来"的关键：reset 之后旧设备的晚到松键不再等于本设备事件，
   * 新设备也必须重新 `acceptsDevice` 才能接管。
   */
  reset(): void {
    this.ownerDevice = undefined;
    this.pending = undefined;
    this.held = [];
    this.blocked = false;
  }

  /** 检查当前设备；晚到的松键不认领会话。 */
  acceptsDevice(device: number): boolean {
    return this.ownerDevice === undefined || this.ownerDevice === device;
  }

  /**
   * 按键按下。
   *
   * `binding` 由 UI 依据事件算好候选（已做 reserved/meta 判定）；无候选时传 undefined，
   * 本方法仍然记录物理 held，只是不建立 pending，因此后续松键不会误保存。
   */
  down(device: number, code: number, binding?: DesktopShortcutKey): DesktopShortcutRecordingResult {
    if (!this.acceptsDevice(device)) { return resultNone(); }

    // 修饰键：只要已有 pending（含主键已按下的情况）就丢弃旧组合，等于重新开始。
    if (desktopShortcutRecordingModifier(code)) {
      if (this.pending !== undefined) {
        this.pending = undefined;
        this.blocked = this.held.length > 0;
        return resultClear();
      }
      return resultNone();
    }

    // 主键：物理 held 先记录（幂等），保证无候选/拒绝时 held 依然正确。
    this.ownerDevice = device;
    const alreadyHeld = this.held.indexOf(code) >= 0;
    if (!alreadyHeld) {
      this.held.push(code);
    }
    if (this.blocked) {
      // 锁定期（提交后或多主键后）吞掉，直到全部主键松开再解锁。
      return resultNone();
    }
    if (alreadyHeld) {
      // 同一主键重复按下不记第二枚。
      return resultNone();
    }
    if (this.held.length > 2) {
      // 第三枚主键直接拒绝并锁到全部主键松开。
      this.blocked = true;
      this.pending = undefined;
      return resultMultiple();
    }
    if (this.held.length === 1) {
      // 第一枚主键：建立单键 pending（无候选则只记 held）。
      if (binding === undefined) {
        this.pending = undefined;
        return resultNone();
      }
      this.pending = binding;
      return resultPreview(binding);
    }
    // 第二枚主键：只在同一设备（acceptsDevice 已保证）、修饰位完全一致时可组合；
    // 否则视为非法第二键，只丢弃旧 pending，绝不把旧 pending 当作单键保存。
    const first: DesktopShortcutKey | undefined = this.pending;
    if (first === undefined || binding === undefined) {
      this.pending = undefined;
      return resultClear();
    }
    if (first.ctrl !== binding.ctrl || first.alt !== binding.alt || first.shift !== binding.shift) {
      this.pending = undefined;
      return resultClear();
    }
    const raw: DesktopShortcutKey = {
      code: first.code, ctrl: first.ctrl, alt: first.alt, shift: first.shift, secondCode: code };
    // 规范化让两枚主键按码值排序，输入顺序无关。
    const chord: DesktopShortcutKey = desktopShortcutNormalize(raw);
    this.pending = chord;
    return resultPreview(chord);
  }

  /**
   * 按键松开。
   *
   * 松开参与本组合的修饰键（按左右类匹配）或任一参与主键，都会以本次事件的 deviceId 提交一次；
   * 之后其余松键因 pending 已清、且 blocked 锁到主键全松，独立无写。
   */
  up(device: number, code: number): DesktopShortcutRecordingResult {
    if (this.ownerDevice === undefined || device !== this.ownerDevice) {
      return resultNone();
    }

    const heldIndex = this.held.indexOf(code);
    if (heldIndex >= 0) {
      this.held.splice(heldIndex, 1);
    }

    let result: DesktopShortcutRecordingResult = resultNone();
    if (this.pending !== undefined) {
      const value: DesktopShortcutKey = this.pending;
      const second: number | undefined = value.secondCode;
      if (value.code === code || second === code || modifierParticipates(value, code)) {
        // 任一参与主键或原修饰键首次松开：提交一次并锁住，直到主键全部松开。
        this.pending = undefined;
        this.blocked = true;
        result = resultCommit(value);
      }
    }
    // 主键全部松开即解锁（即使本次是"松修饰键提交、主键仍按着"，也保持锁）。
    if (this.held.length === 0) {
      this.blocked = false;
      this.ownerDevice = undefined;
    }
    return result;
  }
}
