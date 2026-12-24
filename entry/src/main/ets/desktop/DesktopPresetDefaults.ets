import { SETTINGS_UPDATE_ENDPOINT } from 'dshcompat';
import type { DesktopHostActions } from './DesktopHostActions';

export type DesktopPresetDefaultSync = (id: string) => Promise<string>;

export const DESKTOP_PRESET_SETTINGS_NS: string = 'agent-preset-registry';

const saving = new WeakMap<DesktopHostActions, Promise<ResourceStr | undefined>>();

export function pendingDesktopPresetDefault(host: DesktopHostActions): Promise<ResourceStr | undefined> | undefined {
  return saving.get(host);
}

export function writeDesktopPresetDefault(host: DesktopHostActions, id: string,
  reload?: () => Promise<string | undefined>, sync?: DesktopPresetDefaultSync,
  expectedRevision?: number, shouldWrite?: () => boolean): Promise<ResourceStr | undefined> {
  if (saving.has(host)) { return Promise.resolve(undefined); }
  const run = async (): Promise<ResourceStr | undefined> => {
    if (shouldWrite !== undefined && !shouldWrite()) { return undefined; }
    const patch: Record<string, Object> = { 'selectedDefault': id };
    const args: Record<string, Object> = { 'ns': DESKTOP_PRESET_SETTINGS_NS, 'patch': patch };
    if (expectedRevision !== undefined) { args['expectedRevision'] = expectedRevision; }
    const result = await host.call(SETTINGS_UPDATE_ENDPOINT, args);
    const selected = await reload?.();
    if (!result.ok) { return result.error?.message || $r('app.string.desktop_preset_default_save_failed'); }
    if (selected && sync !== undefined) { return await sync(selected); }
    return '';
  };
  const pending = Promise.resolve().then(run).finally((): void => { saving.delete(host); });
  saving.set(host, pending);
  return pending;
}
