import { url } from '@kit.ArkTS';

/** 地址校验失败的原因代码；文案由界面层按应用语言渲染（模型层不持有可翻译文案）。 */
export const DESKTOP_BROWSER_PROBLEM_EMPTY: string = 'empty';
export const DESKTOP_BROWSER_PROBLEM_INVALID: string = 'invalid';
export const DESKTOP_BROWSER_PROBLEM_SCHEME: string = 'scheme';
export const DESKTOP_BROWSER_PROBLEM_CREDENTIALS: string = 'credentials';
export const DESKTOP_BROWSER_PROBLEM_SELF: string = 'self';

export interface DesktopBrowserAddress {
  href: string;
  title: string;
  problem: string;
}

function loopback(host: string): boolean {
  const name = host.replace(new RegExp('\\.$'), '');
  return name === 'localhost' || name.endsWith('.localhost') || name === '[::1]' ||
    name === '0.0.0.0' || name.startsWith('127.');
}

export function workspaceBrowserRequest(target: string, origin: string): boolean {
  if (!origin || !target) { return false; }
  try {
    const main = url.URL.parseURL(origin);
    const page = url.URL.parseURL(target);
    return main.origin === page.origin || (main.port === page.port && loopback(main.hostname) && loopback(page.hostname));
  } catch (_) {
    return false;
  }
}

export function desktopBrowserAddress(input: string, origin: string, assumeHttps: boolean = true): DesktopBrowserAddress {
  const text = input.trim();
  if (!text || text.length > 16384) {
    return { href: '', title: '', problem: text ? DESKTOP_BROWSER_PROBLEM_INVALID : DESKTOP_BROWSER_PROBLEM_EMPTY };
  }
  try {
    const hasScheme = new RegExp('^[A-Za-z][A-Za-z\\d+.-]*:(?!\\d+(?:[/?#]|$))').test(text);
    const parsed = url.URL.parseURL(!hasScheme && assumeHttps ? 'https://' + text : text);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { href: '', title: '', problem: DESKTOP_BROWSER_PROBLEM_SCHEME };
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return { href: '', title: '', problem: DESKTOP_BROWSER_PROBLEM_CREDENTIALS };
    }
    if (workspaceBrowserRequest(parsed.href, origin)) {
      return { href: '', title: '', problem: DESKTOP_BROWSER_PROBLEM_SELF };
    }
    return { href: parsed.href, title: parsed.hostname, problem: '' };
  } catch (_) {
    return { href: '', title: '', problem: DESKTOP_BROWSER_PROBLEM_INVALID };
  }
}
