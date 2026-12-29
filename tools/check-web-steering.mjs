/** Run the staged conversation component and its real SubmitMachine in memory. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script, runInNewContext } from 'node:vm';
import { webCancellationClient, webCancellationSource } from './lib/web-cancellation.mjs';
import { webSteeringSource } from './lib/web-steering.mjs';

function stagedClient() {
  const work = fileURLToPath(new URL('../dist/core/work', import.meta.url));
  const stages = readdirSync(work).filter(name => name.startsWith('dsh-core-'));
  assert.equal(stages.length, 1, 'Pass the path to dsh-client-ui-conversation/lib/client.js');
  return join(work, stages[0], webCancellationClient);
}

const patch = source => webSteeringSource(webCancellationSource(source));
const source = patch(readFileSync(process.argv[2] ?? stagedClient(), 'utf8'));
new Script(source);
assert.equal(patch(source), source);
assert.throws(() => patch(source.replace('const dshmChoices=', 'const missing=')), /anchor/);
function fragment(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, 'Missing conversation fragment ' + start);
  return source.slice(first, last);
}
const jsx = (type, props) => ({ type, ...props });
const pass = x => x;
const noop = () => {};
const { InputBar, SubmitMachine } = runInNewContext([
  fragment('var SubmitMachine=class', ';function t(t,...e)') + ';',
  fragment('function resolveSubmitMode(', 'var ComposerSubmissionPolicy='),
  fragment('function dshmBusySubmitButtons(', 'var TodoPanel_module_css_default'),
  '({ InputBar, SubmitMachine })',
].join('\n'), {
  AbortController, clsx: noop, ContextMeter: 'meter', DraftEditor: 'editor',
  InputBar_module_css_default: { primary: 'primary' }, IMAGE_MEDIA_TYPES: [],
  _deepseek_ai_dsh_client_ui_primitives_client: { Tooltip: 'tooltip' },
  react: {
    memo: pass, useCallback: pass, useMemo: read => read(), useRef: current => ({ current }),
    useState: state => [state, noop], useLayoutEffect: noop, useEffect: noop,
  },
  react_jsx_runtime: { jsx, jsxs: jsx },
});

function render({ draft = '改为打开时钟', preferred = 'queue', phase = 'plain',
  running = true, deny, subagent = null, pending = false, blocked } = {}) {
  const calls = [];
  const controller = new SubmitMachine();
  const session = { running, subagent, pendingSubmissions: [], openState: 'open' };
  const keyboard = { submit(mode, source) {
    assert.equal(source, 'click');
    const effects = controller.dispatch({ type: 'enter', draft, mode, attachmentIds: [], occurrences: [], quotes: [] });
    for (const effect of effects) calls.push([effect.type, effect.mode, effect.draft]);
  } };
  const tree = InputBar({
    sessionId: 's', variant: 'composer', inputActions: {}, keyboard, t: pass, blocked,
    useSession: read => read(session), useBusyEnter: read => read(preferred),
    useInput: read => read({ draft, phase, attachmentIds: [], queue: [] }),
    useMenuLauncher: noop, useNotices: noop, useProjection: noop, useAccess: name => name !== deny,
    useStopShortcut: noop, useMobile: noop, useDocumentPortal: noop, useFileUploads: () => ({}),
    resolveDraftAttachments: () => pending ? [{ kind: 'file', id: 'pending' }] : [],
    renderSlot: noop, stop: () => calls.push('stop'),
  });
  const nodes = [];
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== 'object' || node === null) return;
    nodes.push(node);
    visit(node.children);
  }
  visit(tree);
  return {
    calls, editor: nodes.find(n => n.type === 'editor'),
    button: label => nodes.find(n => n.type === 'button' && n['aria-label'] === label),
    modes: nodes.map(n => n['data-dshm-submit-mode']).filter(Boolean),
  };
}

for (const preferred of ['queue', 'steer']) {
  for (const mode of ['queue', 'steer']) {
    const { calls, button, modes, editor } = render({ preferred });
    assert.equal(editor.editable, true);
    assert.deepEqual(modes, preferred === 'queue' ? ['steer', 'queue'] : ['queue', 'steer']);
    assert.ok(button('input.stop'));
    button('input.send.' + mode).onClick();
    button('input.send.' + mode).onClick();
    assert.deepEqual(calls, [['default-sink', mode, '改为打开时钟']]);
  }
}
const empty = render({ draft: '' });
assert.equal(empty.editor.placeholderText, 'placeholder.steering');
empty.button('input.stop').onClick();
assert.deepEqual(empty.calls, ['stop']);
const idle = render({ running: false, preferred: 'steer' });
idle.button('input.send').onClick();
assert.deepEqual(idle.calls, [['default-sink', 'queue', '改为打开时钟']]);
for (const options of [
  { draft: '' }, { draft: '  /plan' }, { running: false }, { phase: 'claimed' }, { phase: 'sending' },
  { phase: 'adjudicating' }, { phase: 'submitting' }, { pending: true }, { blocked: {} },
  { deny: 'session/prompt' }, { subagent: { address: { mode: 'continuable' } } },
]) assert.deepEqual(render(options).modes, []);
assert.equal(render({ deny: 'session/cancel' }).button('input.stop'), undefined);
console.log('OK  运行中插话和排队分别提交一次，保留停止、权限检查和普通发送');
