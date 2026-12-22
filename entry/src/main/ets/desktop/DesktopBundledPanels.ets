import type { common } from '@kit.AbilityKit';
import { fileIo as fs, hash } from '@kit.CoreFileKit';
import { CoreStore, resolveHostDataDir, resolveHostModulePaths } from 'hostruntime';
import { isHandheldForm } from 'platform';
import { matchesInstalledStorageAuthority, readBundledStorageAuthority } from './BundledStorageAuthority';
import type { DesktopNativeSidebarPanelSlot } from './DesktopNativePluginSurface';
import type { DesktopSurfaceManifest, DesktopSurfaceManifestEntry } from './DesktopSurfaceManifest';

// Generated from the reviewed first-party client by tools/lib/qa-bundled-panels.mjs.
const BUNDLED_PANEL_CORE: string = '0.3.0-rc.4+dshm.47';
const BUNDLED_PANEL_MODULE: string = '@deepseek-ai/dshm-remote-pc-entry';
const BUNDLED_PANEL_DIGEST: string = '9b80fd990d7d6ef3f9f361641ba7bdd842807be3d11acd482bc6b769d7ede000';
const BUNDLED_PANEL_BYTES: number = 135170;
const BUNDLED_PANEL_INJECT: string[] = [
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-layout'
];

function bundledPanelRegistrations(text: (resource: Resource) => string): DesktopNativeSidebarPanelSlot[] {
  return [
    { panelId: 'dshm-device-control', icon: false, trailing: false,
      label: text($r('app.string.desktop_panel_device_control')) },
    { panelId: 'dshm-floating-ball', icon: false, trailing: false,
      label: text($r('app.string.desktop_panel_floating_ball')) }
  ];
}

/** A local manifest identifies the enabled module, but cannot attest to the bundled implementation. */
export async function verifiesBundledPanelClient(context: common.Context | undefined): Promise<boolean> {
  if (context === undefined) { return false; }
  try {
    const paths = await resolveHostModulePaths(context);
    const authority = await readBundledStorageAuthority(paths.resourceDir);
    if (authority === undefined || authority.version !== BUNDLED_PANEL_CORE) { return false; }
    const dataDir: string = resolveHostDataDir(context.filesDir, !isHandheldForm());
    if (!matchesInstalledStorageAuthority(dataDir, authority)) { return false; }
    const file: string = new CoreStore(dataDir).coreDir(authority.version) +
      '/node_modules/' + BUNDLED_PANEL_MODULE + '/lib/client.js';
    const previous: fs.Stat = await fs.lstat(file);
    if (!previous.isFile() || previous.size !== BUNDLED_PANEL_BYTES) { return false; }
    const digest: string = (await hash.hash(file, 'sha256')).toLowerCase();
    const current: fs.Stat = await fs.lstat(file);
    return digest === BUNDLED_PANEL_DIGEST && current.isFile() && previous.ino === current.ino &&
      previous.size === current.size && previous.ctime === current.ctime && previous.mtime === current.mtime &&
      previous.ctimeNs === current.ctimeNs && previous.mtimeNs === current.mtimeNs &&
      matchesInstalledStorageAuthority(dataDir, authority);
  } catch (_) {
    return false;
  }
}

/** Use only the authenticated owner's live zero-third-party manifest. Never fall back to cached slots. */
export function bundledPanelClientEnabled(manifest: DesktopSurfaceManifest | undefined): boolean {
  if (!manifest || !manifest.entriesKnown || manifest.hasThirdPartyClient ||
    manifest.releaseVersion !== BUNDLED_PANEL_CORE.split('+')[0] ||
    manifest.entryCount !== manifest.clientEntries.length) { return false; }
  const ids: Set<string> = new Set<string>();
  let client: DesktopSurfaceManifestEntry | undefined = undefined;
  for (const row of manifest.clientEntries) {
    if (row.thirdParty || ids.has(row.id)) { return false; }
    ids.add(row.id);
    if (row.id === BUNDLED_PANEL_MODULE) { client = row; }
  }
  if (!client || client.external.length > 0 || client.immediately ||
    client.inject.length !== BUNDLED_PANEL_INJECT.length) { return false; }
  for (const dependency of BUNDLED_PANEL_INJECT) {
    if (!ids.has(dependency) || !client.inject.includes(dependency)) { return false; }
  }
  return true;
}

export function desktopBundledPanelRows(manifest: DesktopSurfaceManifest | undefined, localOwner: boolean,
  verifiedCore: boolean, text: (resource: Resource) => string): DesktopNativeSidebarPanelSlot[] {
  if (!localOwner || !verifiedCore || !bundledPanelClientEnabled(manifest)) { return []; }
  return bundledPanelRegistrations(text).filter((row: DesktopNativeSidebarPanelSlot): boolean =>
    row.label.trim().length > 0);
}
