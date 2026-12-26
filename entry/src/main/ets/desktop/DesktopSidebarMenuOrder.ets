/**
 * Root ordering for the native sidebar context menu.
 *
 * WebUI plugins place their root actions next to built-in actions (`beforeBuiltinId` /
 * `afterBuiltinId`) or in the footer (`afterContent`). The ArkUI menu keeps its own native rows,
 * and inserts plugin rows at the matching position instead of appending all of them at the tail.
 *
 * Rules:
 *  - Native rows keep their relative order. Only `session.archive/archive` is a session footer
 *    row; workspace delete stays at the tail of the main content phase.
 *  - A plugin row's phase is decided solely by its own `afterContent` flag.
 *  - Within a phase a plugin row prefers an active `beforeBuiltinId` anchor, then an active
 *    `afterBuiltinId` anchor, then the end of that phase.
 *  - Plugin rows sharing the same physical gap keep their source order, regardless of whether
 *    they arrived through `before` or `after`.
 *  - Older snapshots without placement fields land at the end of the content phase.
 */

export interface DesktopSidebarMenuNativeAnchor {
  builtinId?: string;
}

export interface DesktopSidebarMenuPluginPlacement {
  beforeBuiltinId?: string;
  afterBuiltinId?: string;
  afterContent?: boolean;
}

export interface DesktopSidebarMenuOrderEntry {
  /** True for a native action row, false for a root plugin row. */
  native: boolean;
  /** Original index in the corresponding source list. */
  index: number;
  /** True when the row belongs to the footer phase. */
  footer: boolean;
}

/** Return the exact confirmed WebUI built-in id for this menu kind, or empty when unknown. */
export function desktopSidebarMenuBuiltinId(workspace: boolean, raw: string): string {
  if (workspace) {
    if (raw === 'workspace.rename/rename' || raw === 'open-in-app.workspace/reveal' ||
      raw === 'workspace.delete/delete') {
      return raw;
    }
    return '';
  }
  if (raw === 'session.pin/pin' || raw === 'session.rename/rename' ||
    raw === 'session.read-state/mark' || raw === 'session.fork/fork' ||
    raw === 'session.id/copy' || raw === 'session.archive/archive') {
    return raw;
  }
  return '';
}

/** Whether a confirmed built-in id belongs to the footer phase. */
export function desktopSidebarMenuFooterBuiltin(workspace: boolean, builtinId: string): boolean {
  return !workspace && builtinId === 'session.archive/archive';
}

export function desktopSidebarMenuOrder(workspace: boolean,
  native: DesktopSidebarMenuNativeAnchor[],
  plugins: DesktopSidebarMenuPluginPlacement[]): DesktopSidebarMenuOrderEntry[] {
  const nativeIds: string[] = [];
  const bodyNative: DesktopSidebarMenuOrderEntry[] = [];
  const footerNative: DesktopSidebarMenuOrderEntry[] = [];
  for (let index = 0; index < native.length; index++) {
    const canonical: string = desktopSidebarMenuBuiltinId(workspace, native[index].builtinId ?? '');
    nativeIds.push(canonical);
    const footer: boolean = canonical.length > 0 && desktopSidebarMenuFooterBuiltin(workspace, canonical);
    const entry: DesktopSidebarMenuOrderEntry = { native: true, index: index, footer: footer };
    if (footer) {
      footerNative.push(entry);
    } else {
      bodyNative.push(entry);
    }
  }

  const bodyPositions = new Map<string, number>();
  for (let position = 0; position < bodyNative.length; position++) {
    const id: string = nativeIds[bodyNative[position].index];
    if (id.length > 0 && !bodyPositions.has(id)) { bodyPositions.set(id, position); }
  }
  const footerPositions = new Map<string, number>();
  for (let position = 0; position < footerNative.length; position++) {
    const id: string = nativeIds[footerNative[position].index];
    if (id.length > 0 && !footerPositions.has(id)) { footerPositions.set(id, position); }
  }

  const bodyGaps: DesktopSidebarMenuOrderEntry[][] = [];
  for (let gap = 0; gap <= bodyNative.length; gap++) { bodyGaps.push([]); }
  const footerGaps: DesktopSidebarMenuOrderEntry[][] = [];
  for (let gap = 0; gap <= footerNative.length; gap++) { footerGaps.push([]); }

  for (let index = 0; index < plugins.length; index++) {
    const plugin = plugins[index];
    const before: string = desktopSidebarMenuBuiltinId(workspace, plugin.beforeBuiltinId ?? '');
    const after: string = desktopSidebarMenuBuiltinId(workspace, plugin.afterBuiltinId ?? '');
    const footer: boolean = plugin.afterContent === true;
    const entry: DesktopSidebarMenuOrderEntry = { native: false, index: index, footer: footer };
    if (footer) {
      const beforePosition = before.length > 0 ? footerPositions.get(before) : undefined;
      const afterPosition = after.length > 0 ? footerPositions.get(after) : undefined;
      let gap: number = footerNative.length;
      if (beforePosition !== undefined) { gap = beforePosition; }
      else if (afterPosition !== undefined) { gap = afterPosition + 1; }
      footerGaps[gap].push(entry);
    } else {
      const beforePosition = before.length > 0 ? bodyPositions.get(before) : undefined;
      const afterPosition = after.length > 0 ? bodyPositions.get(after) : undefined;
      let gap: number = bodyNative.length;
      if (beforePosition !== undefined) { gap = beforePosition; }
      else if (afterPosition !== undefined) { gap = afterPosition + 1; }
      bodyGaps[gap].push(entry);
    }
  }

  const ordered: DesktopSidebarMenuOrderEntry[] = [];
  for (let gap = 0; gap < bodyGaps.length; gap++) {
    for (const row of bodyGaps[gap]) { ordered.push(row); }
    if (gap < bodyNative.length) { ordered.push(bodyNative[gap]); }
  }
  for (let gap = 0; gap < footerGaps.length; gap++) {
    for (const row of footerGaps[gap]) { ordered.push(row); }
    if (gap < footerNative.length) { ordered.push(footerNative[gap]); }
  }
  return ordered;
}