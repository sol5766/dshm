export interface WatchMessage {
  id: string;
  requestId?: string;
  time?: number;
  title: string;
  text: string;
}

export interface WatchPending {
  id: string;
  text: string;
  after: number;
  requestId: string;
}

// Reconcile one acknowledgement per user message, including identical consecutive sends.
// Only older hosts need the text fallback. Never use text to override a known request ID.
export function unconfirmed(pending: WatchPending[], messages: WatchMessage[]): WatchPending[] {
  const remaining = pending.slice();
  for (const message of messages) {
    if (message.title !== '我') continue;
    const at = remaining.findIndex(item => item.requestId ?
      item.requestId === message.requestId :
      !message.requestId && Number(message.id) > item.after && item.text === message.text.trim());
    if (at >= 0) remaining.splice(at, 1);
  }
  return remaining;
}

export function voiceGesture(dx: number, up: number): string {
  if (up < 14 || Math.abs(dx) < 12) return 'none';
  return dx < 0 ? 'cancel' : 'send';
}

export function watchTime(time?: number): string {
  if (!time || time < 0) return '';
  const date = new Date(time < 100000000000 ? time * 1000 : time);
  if (!Number.isFinite(date.getTime())) return '';
  return ' · ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
}
