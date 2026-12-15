import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createPluginCompat } from '../hostcore/app/dshm-plugin-compat.js';

const source = readFileSync(new URL('../hostcore/plugins/dshm-remote-pc-entry/lib/client.js', import.meta.url), 'utf8');
const window = new EventTarget();
const panels = [], calls = [], requests = [], hooks = [], cleanup = [], timers = new Map();
let Panel, cursor, layout;
let timerId = 0;
const react = {
	createElement(type, props, ...children) { return { type, props, children }; },
	useState(initial) {
		const i = cursor++;
		if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial;
		return [hooks[i], value => { hooks[i] = value; }];
	},
	useRef(current) { return hooks[cursor++] ??= { current }; },
	useEffect(effect, deps) {
		const i = cursor++;
		if (hooks[i] && deps.every((value, j) => hooks[i].deps[j] === value)) return;
		hooks[i]?.dispose?.();
		hooks[i] = { deps, dispose: effect() };
	}
};
window.__ModuleLoader__ = { load(module) {
	module.factory(() => react).apply({
		get layout() { return layout; },
		effect(fn) { cleanup.push(fn()); },
		slots: {
			inject: (_, fn) => fn(),
			register(slot, component) { if (slot.key === 'dshm-device-control') Panel = component; }
		}
	});
} };
const jobs = [
	null,
	{ path: '/storage/Users/currentUser/Documents/report.docx', pcName: 'Studio PC', copy: '/storage/Users/currentUser/Office/report-conflict.docx', version: 4, state: 'conflict', message: 'Conflict detected' },
	{ path: '/storage/Users/currentUser/Documents/report.docx', pcName: 'Studio PC', copy: '/storage/Users/currentUser/Office/report-conflict-2.docx', version: 5, state: 'watching', message: 'Resumed' },
	null
];
const bridge = {
	platformForm: () => 'phone',
	openFilePreview(path) { calls.push(['preview', path]); return 'ok'; },
	openFileLocation(path) { calls.push(['location', path]); return 'ok'; }
};
const setTimer = (fn, delay) => { const id = ++timerId; timers.set(id, { fn, delay }); return id; };
const clearTimer = id => timers.delete(id);
function fireTimer(delay) {
	const entry = Array.from(timers.entries()).find(([, timer]) => timer.delay === delay);
	assert.ok(entry, 'expected a pending ' + delay + 'ms timer');
	timers.delete(entry[0]);
	entry[1].fn();
}
let officeRequestCount = 0;
vm.runInNewContext(source, {
	window, __DSHM_COMPAT__: createPluginCompat(bridge, { shell: 'phone' }), setTimeout: setTimer, clearTimeout: clearTimer,
	async fetch(url, options) {
		const body = options?.body ? JSON.parse(options.body) : null;
		requests.push([url, body]);
		if (url === '/dshm-remote/api/office') {
			if (body.action === 'status') return { ok: true, json: async () => ({ ok: true, job: jobs[Math.min(officeRequestCount++, jobs.length - 1)] }) };
			if (body.action === 'start') return { ok: true, json: async () => ({ ok: true, job: { path, pcName: 'Studio PC', copy: '/storage/Users/currentUser/Office/report.docx', version: 3, state: 'watching', message: 'Watching for changes' } }) };
			if (body.action === 'resume') return { ok: true, json: async () => ({ ok: true, job: jobs[2] }) };
			if (body.action === 'stop') return { ok: true, json: async () => ({ ok: true, job: null }) };
		}
		const result = url === '/dshm-remote/api/status' ? { phase: 'ready' } :
			url === '/dshm-remote/api/resume' ? { ok: true, url: '/workspace' } : {};
		return { ok: true, json: async () => result };
	}
});
function render() {
	cursor = 0;
	const nodes = [];
	function walk(node) {
		if (Array.isArray(node)) return node.forEach(walk);
		if (!node) return;
		nodes.push(node);
		node.children?.forEach(walk);
	}
	walk(Panel());
	return nodes;
}
const button = label => render().find(node => node.type === 'button' && node.children.includes(label));
const send = (path, name = path.split('/').pop()) => !window.dispatchEvent(new CustomEvent('dshm-office-pc', {
	cancelable: true, detail: { path, name }
}));
const root = '/storage/Users/currentUser/Documents/';
const path = root + 'report.docx';
assert.equal(send(path), false);
layout = { selectPanel() { throw Error(); } };
assert.equal(send(path), false);
layout = { selectPanel(id) { panels.push(id); } };
for (const bad of ['a.docx', root + '../a.docx', root + '%2e%2e/a.docx', root + 'a.exe', 'file:///a.docx']) {
	assert.equal(send(bad), false);
}
assert.equal(send(path, 'other.docx'), false);
assert.deepEqual(panels, []);
assert.equal(send(path), true);
assert.deepEqual(panels, ['dshm-device-control']);
assert.ok(render().includes('report.docx'));
await new Promise(resolve => setImmediate(resolve));
assert.ok(render().some(node => node.type === 'iframe' && node.props.src === '/workspace'));
assert.ok(render().some(node => typeof node === 'string' && node.includes('工作区已连接')));
assert.ok(render().some(node => typeof node === 'string' && node.includes('同意将此文件发送到电脑')));
assert.equal(button('发送到电脑').props.disabled, true);
const consent = render().find(node => node.type === 'button' && node.props.role === 'switch');
consent.props.onClick();
button('发送到电脑').props.onClick();
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(requests.find(([url, body]) => url.endsWith('/office') && body.action === 'start')[1], { action: 'start', path });
assert.ok(render().some(node => typeof node === 'string' && node.includes('Studio PC')));
assert.ok(render().some(node => typeof node === 'string' && node.includes('/storage/Users/currentUser/Office/report.docx')));
button('预览手机副本').props.onClick();
button('副本位置').props.onClick();
assert.deepEqual(calls, [
	['preview', '/storage/Users/currentUser/Office/report.docx'],
	['location', '/storage/Users/currentUser/Office/report.docx']
]);
assert.equal(send('/data/private/book.xlsx'), true);
assert.ok(render().includes('book.xlsx'));
button('移除').props.onClick();
assert.ok(!render().includes('book.xlsx'));
assert.ok(render().includes('传输状态'));
fireTimer(3000);
await new Promise(resolve => setImmediate(resolve));
assert.equal(requests.filter(([url, body]) => url.endsWith('/office') && body.action === 'status').length, 2);
assert.ok(render().some(node => typeof node === 'string' && node.includes('检测到冲突，已暂停')));
button('继续使用新冲突副本').props.onClick();
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(requests.find(([url, body]) => url.endsWith('/office') && body.action === 'resume')[1], { action: 'resume' });
assert.ok(render().some(node => typeof node === 'string' && node.includes('report-conflict-2.docx')));
button('停止同步').props.onClick();
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(requests.find(([url, body]) => url.endsWith('/office') && body.action === 'stop')[1], { action: 'stop' });
assert.equal(requests.filter(([url]) => url.endsWith('/office')).length, 5);
assert.ok(requests.every(([url, body]) => url !== '/dshm-remote/api/office' || body && ['start', 'status', 'resume', 'stop'].includes(body.action)));
cleanup.forEach(dispose => dispose?.());
assert.equal(send(path), false);
console.log('Remote Office consent, job lifecycle, copy actions and cleanup passed');
