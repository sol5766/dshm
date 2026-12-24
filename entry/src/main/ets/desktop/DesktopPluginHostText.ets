import type { RpcResult } from 'connection';
import { DESKTOP_HOST_PROBLEM_APPLICATION_FAILED, DESKTOP_HOST_PROBLEM_CANCELLED,
  DESKTOP_HOST_PROBLEM_OVERRIDDEN, DESKTOP_HOST_PROBLEM_REQUEST_FAILED,
  desktopHostProblemDetail } from './DesktopHostActions';

/**
 * A Host failure as the plugin UI consumes it: `text` is the Host's own message / code and must be
 * displayed unchanged; `fallback` is an ArkUI `Resource` for the silent branch. Rendering the
 * resource (instead of resolving it through the Host context's resource manager) is what makes the
 * text follow the current UI locale even when that resource manager still reports the old language.
 */
export interface DesktopPluginProblem {
  text: string;
  fallback?: Resource;
}

/** Resource for each silent Host branch. `undefined` means "not a failure". */
export function desktopPluginHostResource(kind: string): Resource | undefined {
  if (kind === DESKTOP_HOST_PROBLEM_REQUEST_FAILED) {
    return $r('app.string.desktop_plugin_host_request_failed');
  }
  if (kind === DESKTOP_HOST_PROBLEM_APPLICATION_FAILED) {
    return $r('app.string.desktop_plugin_host_application_failed');
  }
  if (kind === DESKTOP_HOST_PROBLEM_OVERRIDDEN) {
    return $r('app.string.desktop_plugin_host_overridden');
  }
  if (kind === DESKTOP_HOST_PROBLEM_CANCELLED) {
    return $r('app.string.desktop_plugin_host_cancelled');
  }
  return undefined;
}

/**
 * The plugin-chain resolver. The Host's message / code always wins; a silent failure keeps a
 * non-optional `Resource`, so the page can never mistake it for "no problem" and print success.
 */
export function desktopPluginHostProblem(result: RpcResult): DesktopPluginProblem {
  const detail = desktopHostProblemDetail(result);
  if (detail.text !== '') { return { text: detail.text }; }
  const fallback = desktopPluginHostResource(detail.kind);
  if (fallback === undefined) { return { text: '' }; }
  return { text: '', fallback: fallback };
}

/** A `Resource` is never "empty": only the empty string / undefined means no text to show. */
export function desktopPluginTextEmpty(value: ResourceStr | undefined): boolean {
  return value === undefined || (typeof value === 'string' && value.length === 0);
}
