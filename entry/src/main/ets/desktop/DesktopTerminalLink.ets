import { url } from '@kit.ArkTS';
import { TerminalLinkRange } from './terminal/TerminalEmulator';

export interface DesktopTerminalLinkTarget {
  href: string;
  host: string;
}

const INVISIBLE_URI_CHARACTERS = new RegExp('[\\u0000-\\u0020\\u007f\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]');

/** Validate the scheme and use the very URL shown in confirmation for navigation. */
export function desktopTerminalLinkTarget(raw: string): DesktopTerminalLinkTarget | undefined {
  try {
    const parsed = url.URL.parseURL(raw);
    const href = parsed.href;
    const host = parsed.host;
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname ||
      INVISIBLE_URI_CHARACTERS.test(href) || INVISIBLE_URI_CHARACTERS.test(host)) {
      return undefined;
    }
    return { href: href, host: host };
  } catch (_) {
    return undefined;
  }
}

export function sameDesktopTerminalLink(left?: TerminalLinkRange, right?: TerminalLinkRange): boolean {
  if (left === undefined || right === undefined) { return left === right; }
  return left.uri === right.uri && left.row === right.row && left.start === right.start && left.end === right.end;
}
