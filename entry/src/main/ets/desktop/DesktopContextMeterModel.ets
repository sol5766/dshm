import { getField, getNumber } from 'connection';

export interface DesktopContextPressure {
  contextWindow: number;
  pressureTokens?: number;
  projectedTokens?: number;
}

export interface DesktopContextBreakdown {
  systemTokens: number;
  toolsTokens: number;
  messageTokens: number;
}

export interface DesktopContextOccupancy {
  percent: number;
  usedTokens: number;
  contextWindow: number;
}

export interface DesktopContextSegment {
  id: string;
  width: number;
}

function validTokens(value: number | undefined): boolean {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0;
}

export function desktopReadContextPressure(raw?: Object): DesktopContextPressure | undefined {
  const contextWindow = getNumber(raw, 'contextWindow');
  if (contextWindow === undefined || !Number.isSafeInteger(contextWindow) || contextWindow <= 0) { return undefined; }
  const pressureTokens = getNumber(raw, 'pressureTokens');
  const projectedTokens = getNumber(raw, 'projectedTokens');
  if ((getField(raw, 'pressureTokens') !== undefined && !validTokens(pressureTokens)) ||
    (getField(raw, 'projectedTokens') !== undefined && !validTokens(projectedTokens)) ||
    (pressureTokens === undefined && projectedTokens === undefined)) { return undefined; }
  return { contextWindow: contextWindow, pressureTokens: pressureTokens, projectedTokens: projectedTokens };
}

export function desktopReadContextBreakdown(raw?: Object): DesktopContextBreakdown | undefined {
  const systemTokens = getNumber(raw, 'systemTokens');
  const toolsTokens = getNumber(raw, 'toolsTokens');
  const messageTokens = getNumber(raw, 'messageTokens');
  if (systemTokens === undefined || toolsTokens === undefined || messageTokens === undefined ||
    !validTokens(systemTokens) || !validTokens(toolsTokens) || !validTokens(messageTokens)) { return undefined; }
  return { systemTokens: systemTokens, toolsTokens: toolsTokens, messageTokens: messageTokens };
}

export function desktopContextOccupancy(pressure?: DesktopContextPressure): DesktopContextOccupancy | undefined {
  if (pressure === undefined || !Number.isSafeInteger(pressure.contextWindow) || pressure.contextWindow <= 0) {
    return undefined;
  }
  const usedTokens = pressure.projectedTokens ?? pressure.pressureTokens;
  if (usedTokens === undefined || !validTokens(usedTokens)) { return undefined; }
  return { percent: Math.min(100, Math.round(usedTokens / pressure.contextWindow * 100)),
    usedTokens: usedTokens, contextWindow: pressure.contextWindow };
}

export function desktopContextSegments(percent: number, breakdown?: DesktopContextBreakdown): DesktopContextSegment[] {
  if (!Number.isFinite(percent) || percent <= 0) { return []; }
  const total = breakdown === undefined ? 0 : breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens;
  if (breakdown === undefined || total === 0) { return [{ id: 'total', width: percent }]; }
  const segments: DesktopContextSegment[] = [
    { id: 'system', width: percent * breakdown.systemTokens / total },
    { id: 'tools', width: percent * breakdown.toolsTokens / total },
    { id: 'messages', width: percent * breakdown.messageTokens / total }
  ];
  return segments.filter((segment: DesktopContextSegment): boolean => segment.width > 0);
}

export function desktopCompactContextTokens(value: number): string {
  if (value < 1000) { return String(value); }
  const million = value >= 1000000;
  const scaled = value / (million ? 1000000 : 1000);
  return String(scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10) + (million ? 'M' : 'K');
}
