import { url } from '@kit.ArkTS';

export interface DesktopMarkdownImageSource {
  remote: string;
  path: string;
}

const HTTP_IMAGE: RegExp = new RegExp('^https?://', 'i');
const URI_SCHEME: RegExp = new RegExp('^[a-z][a-z0-9+.-]*:', 'i');
const LOCAL_DRIVE: RegExp = new RegExp('^[a-z]:[/\\\\]', 'i');
const LOCAL_ROOT: RegExp = new RegExp('^[/\\\\]');
const NETWORK_ROOT: RegExp = new RegExp('^[/\\\\]{2}');
const INVALID_PATH: RegExp = new RegExp('[\\u0000-\\u001f\\u007f]');
const LOCATION_SUFFIX: RegExp = new RegExp(':\\d+(?::\\d+|-\\d+)?$');
const DIRECTORY_TRAIL: RegExp = new RegExp('[/\\\\]+$');
const RELATIVE_PREFIX: RegExp = new RegExp('^(?:\\.?[/\\\\])+');

/** Route authored images only to HTTP(S) or the current Host's workspace file scope. */
export function desktopMarkdownImageSource(destination: string, directory: string): DesktopMarkdownImageSource | undefined {
  if (destination.length === 0 || INVALID_PATH.test(destination)) { return undefined; }
  if (HTTP_IMAGE.test(destination)) {
    try {
      const target = url.URL.parseURL(destination);
      if ((target.protocol !== 'http:' && target.protocol !== 'https:') || !target.hostname ||
        target.username.length > 0 || target.password.length > 0) { return undefined; }
      return { remote: target.href, path: '' };
    } catch (_) { return undefined; }
  }
  const fragment = destination.indexOf('#');
  const encoded = fragment < 0 ? destination : destination.slice(0, fragment);
  if (encoded.includes('?')) { return undefined; }
  try {
    const path = decodeURIComponent(fragment < 0 ? encoded.replace(LOCATION_SUFFIX, '') : encoded);
    if (path.length === 0 || INVALID_PATH.test(path) || NETWORK_ROOT.test(path) ||
      (URI_SCHEME.test(path) && !LOCAL_DRIVE.test(path))) { return undefined; }
    if (LOCAL_ROOT.test(path) || LOCAL_DRIVE.test(path) || !directory) { return { remote: '', path: path }; }
    if (INVALID_PATH.test(directory) || NETWORK_ROOT.test(directory)) { return undefined; }
    const separator = LOCAL_DRIVE.test(directory) && directory.includes('\\') ? '\\' : '/';
    const resolved = directory.replace(DIRECTORY_TRAIL, '') + separator + path.replace(RELATIVE_PREFIX, '');
    return { remote: '', path: resolved };
  } catch (_) {
    return undefined;
  }
}
