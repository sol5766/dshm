// Mount after user-configured roots have activated. The fork belongs to the
// preset revision, so profile upgrades need no rewrite of persisted rows.
export function patchStandardRunCode(source) {
  const anchor = 'await tree.root.update(prepareProfileEntries(ctx, plugins, ctx.baseUrl));';
  const mounted = `${anchor}\n\tif (id === "standard") await ctx.plugin(await import("@deepseek-ai/dshm-standard-run-code"));`;
  if (source.includes(mounted)) return source;
  if (source.split(anchor).length !== 2) throw new Error('Standard preset mount anchor changed');
  return source.replace(anchor, mounted);
}
