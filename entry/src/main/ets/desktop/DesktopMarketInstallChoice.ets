import { getArray, getBoolean, getRecord, getString } from 'connection';
import { desktopLocalizedText } from './DesktopHostActions';
import { desktopPluginIcon } from './DesktopPluginArtwork';

export interface DesktopMarketInstallChoice {
  indexUrl: string;
  name: string;
  title: string;
  author: string;
  artwork: string;
  version: string;
  spec: string;
  registry: string;
  sourceType: string;
  sourceRegistry: string;
  repository: string;
  commit: string;
  directory: string;
  exempted: boolean;
}

export function desktopMarketInstallChoice(indexUrl: string, entry: Object | undefined, version: string,
  locale: string): DesktopMarketInstallChoice | undefined {
  const name = getString(entry, 'name') ?? '';
  const rows = (getArray(entry, 'versions') ?? []).filter((item: Object): boolean => getString(item, 'version') === version);
  if (!indexUrl || !name || !version || rows.length !== 1 ||
    getString(getRecord(entry, 'installation'), 'status') !== 'not-installed') { return undefined; }
  const install = getRecord(rows[0], 'install');
  const spec = getString(install, 'spec') ?? '';
  const source = getRecord(rows[0], 'source');
  const sourceType = getString(source, 'type') ?? '';
  const compatibility = getRecord(rows[0], 'compatibility');
  const compatible = getBoolean(compatibility, 'compatible') === true;
  const exempted = getBoolean(compatibility, 'exempted') === true;
  const repository = getString(source, 'url') ?? '';
  const commit = getString(source, 'commit') ?? '';
  if (!spec || (!compatible && !exempted) || (sourceType !== 'npm' && (sourceType !== 'git' || !repository || !commit))) {
    return undefined;
  }
  return { indexUrl: indexUrl, name: name, title: desktopLocalizedText(entry, 'title', locale) || name,
    author: getString(entry, 'author') ?? '', artwork: desktopPluginIcon(getString(entry, 'icon') ?? ''), version: version,
    spec: spec, registry: getString(install, 'registry') ?? '', sourceType: sourceType,
    sourceRegistry: getString(source, 'registry') ?? '', repository: repository, commit: commit,
    directory: getString(source, 'path') ?? '', exempted: !compatible && exempted };
}

export function sameDesktopMarketInstallChoice(first: DesktopMarketInstallChoice,
  second: DesktopMarketInstallChoice | undefined): boolean {
  return second !== undefined && JSON.stringify(first) === JSON.stringify(second);
}
