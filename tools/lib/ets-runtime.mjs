/**
 * Minimal runtime shims for loading pure ArkTS model modules under Node.
 *
 * Only the value surface used by transcript/session projection code is provided.
 * The getters mirror connection/src/main/ets/protocol/JsonValue.ets exactly:
 * arrays are not records, getNumber rejects NaN but keeps Infinity, and missing
 * keys read as undefined.
 */

export const Speaker = { USER: 'user', ASSISTANT: 'assistant', SYSTEM: 'system' };
export const ToolState = {
  PENDING: 'pending', RUNNING: 'running', SUCCESS: 'success', FAILED: 'failed', REJECTED: 'rejected'
};
export const TrajectoryKind = { MESSAGE: 'message', REASONING: 'reasoning', ERROR: 'error' };
export const SettingKind = { CHOICE: 'choice' };

export class SettingItem {}

export function isRecord(value) {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object') return false;
  return !Array.isArray(value);
}

export function getField(source, key) {
  if (!isRecord(source)) return undefined;
  return source[key];
}

export function getString(source, key) {
  const value = getField(source, key);
  return typeof value === 'string' ? value : undefined;
}

export function getNumber(source, key) {
  const value = getField(source, key);
  if (typeof value !== 'number') return undefined;
  return Number.isNaN(value) ? undefined : value;
}

export function getBoolean(source, key) {
  const value = getField(source, key);
  return typeof value === 'boolean' ? value : undefined;
}

export function getRecord(source, key) {
  const value = getField(source, key);
  return isRecord(value) ? value : undefined;
}

export function getArray(source, key) {
  const value = getField(source, key);
  return Array.isArray(value) ? value : undefined;
}
