export interface DesktopPluginComponentSearchKeys {
  fuzzy: string[];
  substring: string[];
}

export type DesktopPluginComponentSearch = (query: string) => number[];

export type DesktopPluginComponentSearchFactory =
  (rows: DesktopPluginComponentSearchKeys[]) => DesktopPluginComponentSearch;

export function loadDesktopPluginComponentSearch(): Promise<DesktopPluginComponentSearchFactory>;
