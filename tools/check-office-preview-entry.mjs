import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const resources = 'hostruntime/src/main/resources/resfile';
const archives = readdirSync(resources).filter(name => /^dsh-core-.*\.zip$/.test(name));
assert.equal(archives.length, 1);
const sidebar = execFileSync('unzip', ['-p', `${resources}/${archives[0]}`,
  '*/node_modules/@deepseek-ai/dsh-client-ui-sidebar-documentpreview/lib/client.js'], { encoding: 'utf8' });
const path = '/storage/Users/currentUser/Documents/example.docx';
const slots = new Map();
const definitions = [];
const calls = [];
const react = { useEffect: f => f(), useMemo: f => f(), useCallback: f => f,
  useRef: current => ({ current }), useState: value => [value, () => {}] };
const jsx = (type, props) => ({ type, props });
const services = { react, 'react/jsx-runtime': { jsx, jsxs: jsx },
  '@deepseek-ai/dsh-client-ui-primitives': { classifyFileType: () => 'document' } };
const ctx = { effect: f => f(), locale: { register() {}, bind: () => key => key },
  slots: { inject: (_, f) => f(), register: (slot, component) => slots.set(slot.name, component) },
  documentPreviews: { register: def => definitions.push(def) } };
const shellSource = readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
const shimStart = shellSource.indexOf('const PLUGIN_COMPAT_JS: string = ' + String.fromCharCode(96));
const shimEnd = shellSource.indexOf('\n})();', shimStart);
assert.ok(shimStart >= 0 && shimEnd > shimStart, 'PLUGIN_COMPAT_JS shim missing from entry WebApp.ets');
const compatShim = shellSource.slice(shimStart + 'const PLUGIN_COMPAT_JS: string = '.length + 1, shimEnd + '\n})();'.length);
const pluginCtx = {
  window: { __ModuleLoader__: { load: module => module.factory(id => services[id]).apply(ctx) } },
  __DSHM_BRIDGES__: { openFilePreview: target => { calls.push(target); return 'ok'; } }
};
runInNewContext(compatShim, pluginCtx);
runInNewContext(readFileSync('hostcore/plugins/dshm-office-system-preview/lib/client.js', 'utf8'), pluginCtx);

// Exercise the shipped sidebar's first-load dispatch, stopping at its service boundary.
const start = sidebar.indexOf('function TextPreview(');
assert.ok(start >= 0);
const preview = runInNewContext(`(${sidebar.slice(start, sidebar.indexOf('}function ', start) + 1)})`, {
  react, hostFileOf: () => ({ path }), unviewableBinaryPath: () => true,
  matchingDocumentPreviews: defs => defs.filter(def => def.extensions.includes('docx')),
  binaryDocumentPath: () => true, loadedPages: () => [], lastLineLoaded: () => 0
});
const dispatched = new Error('renderer prepared');
const resource = () => ({ status: 'live', value: { absolutePath: path, version: 42 } });
assert.throws(() => preview({ useTabInfo: () => ({ tab: { id: 'tab', navigation: {} }, panel: {} }),
  useStore: () => undefined, useResource: resource, useContextMenu: () => ({}),
  useDocumentPreviews: () => definitions, setResources() {}, loadPage: () => assert.fail('binary file read as text'),
  loadAll: () => assert.fail('unexpected byte read'), prepareRenderer: () => { throw dispatched; }
}), error => error === dispatched);
const ready = [];
const body = slots.get('sidebar.right.tab.document')({ useResource: resource, t: key => key,
  content: { kind: 'renderer', loaded: version => ready.push(version) } });
assert.deepEqual(ready, [42]);
assert.deepEqual(calls, []);
body.props.children[0].props.children.find(child => child?.props['data-dshm-office-preview'] === 'body-action').props.onClick();
assert.deepEqual(calls, [path]);
console.log('PASS Office sidebar dispatch, renderer readiness and system preview button');
