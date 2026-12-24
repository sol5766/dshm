let factoryPromise;

export function loadDesktopPluginComponentSearch() {
  if (!factoryPromise) {
    factoryPromise = import('./plugin-search/TextSearchIndex.js').then(({ TextSearchIndex }) => rows => {
      const items = rows.map((keys, position) => ({ keys, position }));
      const index = new TextSearchIndex(items, item => item.keys);
      return query => index.search(query).map(item => item.position);
    }).catch(error => {
      factoryPromise = undefined;
      throw error;
    });
  }
  return factoryPromise;
}
