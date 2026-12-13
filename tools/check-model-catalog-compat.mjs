// 在无核心树的 CI 上执行真实的 HTTP 状态处理与目录请求分支。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const compat = file => read('dshcompat/src/main/ets/' + file + '.ets');
const table = compat('Endpoints');
const upstream = JSON.parse(read('hostcore/core-recipe.json')).coreVersion.split('+')[0];
assert.equal(table.match(/corePackage: '([^']+)'/)[1], upstream, '升级核心后请重新采集端点表');
const aliases = compat('Aliases');
const current = aliases.match(/const MODEL_CATALOG_ENDPOINT: string = '([^']+)'/)[1];
const legacy = aliases.match(/const LEGACY_MODEL_CATALOG_ENDPOINT: string = '([^']+)'/)[1];
assert.equal(current, 'models/catalog');
assert.equal(legacy, 'session/modelCatalog');
for (const key of [current, 'desktopFiles/canOpen']) {
  const row = table.split('  },').find(row => row.includes('#' + key + "'"));
  assert.match(row, /shape: ArgsShape\.NONE,\s+params: \[\],\s+stream: false/);
}

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert(from >= 0 && to > from, '找不到待测代码 ' + start);
  return source.slice(from, to);
}

const http = section(read('connection/src/main/ets/protocol/Connection.ets'),
  '  private async callOnce(', '  openStream(');
const facts = section(read('appstate/src/main/ets/store/SessionHub.ets'),
  '  async loadStaticFacts()', '    const pluginArgs:');
const types = read('connection/src/main/ets/protocol/RpcTypes.ets');
const failure = section(types, 'export class RemoteFailure', 'export interface RpcResult').replace('export ', '');
// 旧 Host 的目录探测可能返回 404，不能因此禁用整个会话或设置能力。
const evaluate = runInNewContext(stripTypeScriptTypes(
  section(compat('CompatIndex'), 'export function evaluateCapability', 'export function checkVersion')
    .replace('export ', '') + '\nevaluateCapability'
), {
  capabilityOf: () => ({ requires: ['session/list'], optional: [current] }),
  EndpointProbe: { OK: 'ok', ABSENT: 'absent' },
});
const entries = new Map([[current, 'absent'], ['session/list', 'ok']]);
assert.equal(evaluate('sessions', { entries }).available, true);
entries.set('session/list', 'absent');
assert.equal(evaluate('sessions', { entries }).available, false);

const Harness = runInNewContext(stripTypeScriptTypes(
  failure + '\nclass Harness {\n' + http + '\n' + facts + '\n}}\nHarness'
), {
  MODEL_CATALOG_ENDPOINT: current, LEGACY_MODEL_CATALOG_ENDPOINT: legacy,
  argsFor: (endpoint, body) => endpoint === current ? body : undefined,
  randomUuid: () => 'fixture', buildBody: () => '{}',
  isAuthFailureStatus: status => status === 401,
  rpcFail: error => ({ ok: false, error }),
  parseConnectionResponse: JSON.parse,
  projectModelCatalog: value => value.groups, projectDefaultSelection: value => value.default,
});

for (const statuses of [[200], [404, 200], [404, 404], [401], [403], [500], [0]]) {
  const hub = new Harness();
  const calls = [];
  hub.surface = { apiChannel: '/api' };
  hub.record = () => {};
  hub.conn = { call: (endpoint, args) => {
    assert.deepEqual(Object.keys(args), []);
    return hub.callOnce({ baseUrl: '' }, endpoint, args, 1000);
  } };
  hub.http = { send: async path => {
    const status = statuses[calls.push(path) - 1];
    const body = JSON.stringify({ ok: true, value: { groups: ['fixture'], default: 'model' } });
    return { responded: status !== 0, status, body };
  } };
  await hub.loadStaticFacts();
  assert.deepEqual(calls, statuses.length === 2 ? ['/api/' + current, '/api/' + legacy] : ['/api/' + current]);
  assert.equal(hub.models?.[0], statuses.at(-1) === 200 ? 'fixture' : undefined);
}
console.log('PASS 模型目录、新旧端点回退与 HTTP 错误分流');
