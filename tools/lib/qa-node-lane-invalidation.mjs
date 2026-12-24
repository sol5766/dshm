import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

const MARKER = 'DSHM_NODE_LANE_INVALIDATED_V1';

export function checkNodeLaneInvalidation(source) {
  assert.equal(typeof source, 'string', 'client.js 源码必须是字符串');
  const fnAt = source.indexOf('\nfunction notifyNodeLaneSeatRevoked(');
  const fnHead = fnAt < 0 ? -1 : fnAt + 1;
  const fnEndAt = fnHead < 0 ? -1 : source.indexOf('\n}', fnHead);
  const fnSrc = fnEndAt < 0 ? '' : source.slice(fnHead, fnEndAt + 2);
  assert.ok(fnHead >= 0 && fnEndAt > fnHead && fnSrc.endsWith('}'), 'client.js 必须定义平衡的 notifyNodeLaneSeatRevoked');
  const modeAt = source.lastIndexOf('const MODE_NODE_LANE =', fnAt);
  const stateAt = source.indexOf('let nodeLaneInvalidatedSession');
  assert.ok(modeAt >= 0 && stateAt >= 0 && stateAt < fnAt, 'notifyNodeLaneSeatRevoked 前必须定义模式常量与撤销去重状态');
  const prelude = `${source.slice(modeAt, source.indexOf(';', modeAt) + 1)}\n${source.slice(stateAt, fnAt)}\n${fnSrc}\n` +
    'globalThis.__call = notifyNodeLaneSeatRevoked;\n' +
    'globalThis.__state = () => ({ sessionId: nodeLaneInvalidatedSession, version: nodeLaneInvalidatedVersion, keys: [...nodeLaneInvalidatedKeys] });';
  const make = (custom) => {
    const calls = [];
    const sandbox = custom === null ? { console: undefined } : { console: custom === undefined ? { debug: (...args) => calls.push(args) } : custom(calls) };
    runInNewContext(prelude, sandbox);
    return { call: sandbox.__call, state: sandbox.__state, calls };
  };
  const empty = { mode: '', sessionId: '', version: '', anchors: [] };
  const lane = (anchors, sessionId = 's1', version = 'v1') => ({ mode: 'node-lane', sessionId, version, anchors });
  const keys = (...list) => list.map((key) => ({ key }));
  const ab = keys('a', 'b');
  const expectSilent = (label, prev, next) => {
    const h = make(); h.call(prev, next);
    assert.deepEqual(h.calls, [], `${label}: 不应发出撤销提示`);
  };

  expectSilent('初始空账本', empty, empty);
  expectSilent('首帧', empty, lane(keys('a')));
  expectSilent('正常滚动', lane(ab), lane(keys('a', 'b')));
  expectSilent('仅移动', lane(ab), lane(keys('b', 'a')));
  expectSilent('仅其他模式', lane(ab), { mode: 'trajectory-node', sessionId: 's1', version: 'v1', anchors: keys('a') });
  expectSilent('空 session', lane(ab, '', 'v1'), lane(keys('a'), '', 'v1'));
  expectSilent('不同版本', lane(ab), lane(keys('a'), 's1', 'v2'));

  const dup = make();
  dup.call(lane(ab), lane(keys('a')));
  assert.equal(dup.calls.length, 1, '同版本首次部分撤销必须发一次');
  dup.call(lane(ab), lane(keys('a')));
  assert.equal(dup.calls.length, 1, '重复撤销不得再发');
  assert.deepEqual(dup.calls[0], [MARKER], '撤销标记不得携带 payload');

  for (const [label, next] of [['部分撤销', lane(keys('a'))], ['全量撤销', lane([])], ['根消失', empty]]) {
    const h = make(); h.call(lane(ab), next);
    assert.equal(h.calls.length, 1, `${label}必须发一次`);
    assert.deepEqual(h.calls[0], [MARKER], `${label}标记不得带 payload`);
    assert.equal(h.state().sessionId, 's1'); assert.equal(h.state().version, 'v1');
    h.call(lane(ab), next);
    assert.equal(h.calls.length, 1, `${label}重复不得再发`);
  }

  for (const mode of ['unavailable', 'throws']) {
    const custom = mode === 'unavailable' ? null
      : (calls) => ({ debug: (...args) => { calls.push(args); throw new Error('boom'); } });
    const h = make(custom);
    assert.doesNotThrow(() => h.call(lane(ab), lane(keys('a'))), `console ${mode} 不得抛出`);
    assert.deepEqual(Array.from(h.state().keys), ['b'], `console ${mode} 不得破坏撤销清理`);
    assert.doesNotThrow(() => h.call(lane(ab), lane(keys('a'))), `console ${mode} 重复不得抛出`);
    assert.equal(h.calls.length, mode === 'throws' ? 1 : 0, `console ${mode} 发送次数异常`);
  }
}
