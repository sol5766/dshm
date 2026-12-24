#!/usr/bin/env node
/**
 * 离线回放门禁：同目标重复 configure 必须幂等。
 *
 * 回放真实方法（从源码切出，不走网络/UI）：
 *   - connection/.../Connection.ets 的 configure / hasSession /
 *     getAuthenticatedReadGeneration / invalidateAuthenticatedReads /
 *     isSameAuthenticatedTarget / renameConfiguredTarget；
 *   - appstate/.../SessionHub.ets 的 configure / connect /
 *     settingWriteGeneration / settingWriteFence / settingFenceMatches。
 *
 * 判据：只有「LIVE + CONNECTED + 认证读 generation 有效 + parseTarget 成功 +
 * scheme/hostname/port/pendingToken 严格相同」才允许跳过
 * Connection.configure 的鉴权读失效与 hostEpoch 递增、设置写队列/快照 reset。
 * 其余输入（换 token/scheme/hostname/port、无 cookie、未就绪、非 CONNECTED、
 * 非 LIVE、无效 URL）必须走既有严格路径。
 *
 * 运行：
 *   node tools/check-idempotent-configure.mjs
 *   node tools/check-idempotent-configure.mjs --self-test
 *
 * 需要 Node >= 22（node:module.stripTypeScriptTypes）。不打印地址或 token。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONN_FILE = path.join(ROOT, 'connection/src/main/ets/protocol/Connection.ets');
const HUB_FILE = path.join(ROOT, 'appstate/src/main/ets/store/SessionHub.ets');
const SELF_TEST = process.argv.includes('--self-test');

/** 仅用于断言的哨兵值，不是真实凭据。 */
const TOKEN = 'offline-sentinel-token';
const BASE = 'http://127.0.0.1:3000';
const SAME_URL = `${BASE}/?token=${TOKEN}`;

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function slice(source, start, end) {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `源码缺少方法锚点：${start}`);
  const stop = source.indexOf(end, at + start.length);
  assert.ok(stop > at, `源码缺少结束锚点：${end}`);
  return source.slice(at, stop);
}

function sliceOrNull(source, start, end) {
  const at = source.indexOf(start);
  if (at < 0) {
    return undefined;
  }
  const stop = source.indexOf(end, at + start.length);
  assert.ok(stop > at, `源码有起点但缺结束锚点：${end}`);
  return source.slice(at, stop);
}

function asFunction(text, name) {
  return text
    .replace(/^\s*export function /, 'function ')
    .replace(new RegExp(`^\\s*private async ${name}\\(`), `async function ${name}(`)
    .replace(new RegExp(`^\\s*private ${name}\\(`), `function ${name}(`)
    .replace(new RegExp(`^\\s*async ${name}\\(`), `async function ${name}(`)
    .replace(new RegExp(`^\\s*${name}\\(`), `function ${name}(`);
}

function compile(declarations, returnExpression, params) {
  const stripped = stripTypeScriptTypes(declarations, { mode: 'strip' });
  return new Function(...params, `${stripped}\nreturn ${returnExpression};`);
}

/* ── 真实 Connection 方法 ── */
function buildConnection(source, parseTargetFn) {
  const parts = [
    asFunction(slice(source,
      '  configure(input: string, name?: string): HostConfig | undefined {',
      '  /** 当前是否已配置 */'), 'configure'),
    asFunction(slice(source,
      '  hasSession(): boolean {',
      '  /** Opaque lifetime'), 'hasSession'),
    asFunction(slice(source,
      '  getAuthenticatedReadGeneration(): RpcCancellation | undefined {',
      '  private invalidateAuthenticatedReads(): void {'), 'getAuthenticatedReadGeneration'),
    asFunction(slice(source,
      '  private invalidateAuthenticatedReads(): void {',
      '  /** 用 token 交换签名 cookie'), 'invalidateAuthenticatedReads')
  ];
  const predicate = sliceOrNull(source,
    '  isSameAuthenticatedTarget(input: string): boolean {',
    '  renameConfiguredTarget(');
  const rename = sliceOrNull(source,
    '  renameConfiguredTarget(name?: string): HostConfig | undefined {',
    '  // ─────────────────────────── 认证');
  parts.push(predicate === undefined
    ? 'function isSameAuthenticatedTarget(input) { return false; }'
    : asFunction(predicate, 'isSameAuthenticatedTarget'));
  parts.push(rename === undefined
    ? 'function renameConfiguredTarget(name) { return undefined; }'
    : asFunction(rename, 'renameConfiguredTarget'));
  return compile(parts.join('\n'), `{ configure, hasSession, getAuthenticatedReadGeneration,
    invalidateAuthenticatedReads, isSameAuthenticatedTarget, renameConfiguredTarget }`,
  ['parseTarget', 'ConnectionState', 'RpcCancellation', 'AuthSession'])(
    parseTargetFn, CONNECTION_STATE, StubCancellation, StubAuthSession);
}

/* ── 真实 SessionHub 方法 ── */
function buildHub(source) {
  const parts = [
    asFunction(slice(source,
      '  configure(address: string, name?: string): boolean {',
      '  /**\n   * 建立连接并按顺序打开各条流。'), 'configure'),
    asFunction(slice(source,
      '  async connect(): Promise<boolean> {',
      '  /**\n   * 把底层的连接状态映射到中枢阶段'), 'connect'),
    asFunction(slice(source,
      '  settingWriteGeneration(): number {',
      '  /**\n   * 已确认的账号身份边界'), 'settingWriteGeneration'),
    asFunction(slice(source,
      '  private settingWriteFence(): SettingsWriteFence {',
      '  private beginCredentialRead'), 'settingWriteFence'),
    asFunction(slice(source,
      '  private settingFenceMatches(fence: SettingsWriteFence): boolean {',
      '  private settingWriteStaleHost'), 'settingFenceMatches')
  ];
  return { declarations: parts.join('\n'),
    returnExpression: '{ configure, connect, settingWriteGeneration, settingWriteFence, settingFenceMatches }' };
}

/* ── 桩：AuthSession / RpcCancellation / CookieJar 状态 ── */
const cookieState = { has: true };
class StubAuthSession {
  static builds = 0;
  constructor(jar, http, address) {
    this.jar = jar;
    this.http = http;
    this.address = address;
    this.token = undefined;
    StubAuthSession.builds += 1;
  }
  setToken(token) {
    this.token = token;
  }
  hasCookie() {
    return cookieState.has;
  }
}
class StubCancellation {
  constructor() {
    this.cancelled = false;
  }
  cancel() {
    this.cancelled = true;
  }
}

const CONNECTION_STATE = { IDLE: 'idle', CONNECTING: 'connecting', CONNECTED: 'connected', DISCONNECTED: 'disconnected' };
const HUB_PHASE = { IDLE: 'idle', CONNECTING: 'connecting', LIVE: 'live', DEGRADED: 'degraded' };

function loadImpl(connSource, hubSource) {
  const hostSource = read(path.join(ROOT, 'connection/src/main/ets/protocol/HostAddress.ets'));
  const hostFns = [
    'const DEFAULT_HTTP_PORT: number = 80;',
    'const DEFAULT_HTTPS_PORT: number = 443;',
    asFunction(slice(hostSource,
      'function isLoopbackHostname(hostname: string): boolean {',
      '\n/**'), 'isLoopbackHostname'),
    asFunction(slice(hostSource,
      'export function parseHostAddress(input: string): HostAddress | undefined {',
      '\n/**'), 'parseHostAddress'),
    asFunction(slice(hostSource,
      'export function extractToken(url: string): string | undefined {',
      '\n/**'), 'extractToken'),
    asFunction(slice(hostSource,
      'export function parseTarget(input: string): ParsedTarget | undefined {',
      '\n/**'), 'parseTarget')
  ].join('\n');
  const addressLib = compile(hostFns, '{ parseTarget }', [])();
  const connLib = buildConnection(connSource, addressLib.parseTarget);
  const hub = buildHub(hubSource);
  const hubLib = compile(hub.declarations, hub.returnExpression,
    ['HubPhase', 'authAdvice', 'RemoteFailure', 'CLIENT_FAILURE_CODE'])(
    HUB_PHASE, () => 'auth advice', class extends Error {}, 'client-failure');
  return { parseTarget: addressLib.parseTarget, connLib, hubLib };
}

function makeConn(impl, url, token) {
  const target = impl.parseTarget(url);
  assert.ok(target !== undefined, '测试夹具 URL 必须可解析');
  const conn = {
    jar: {}, http: {},
    state: CONNECTION_STATE.CONNECTED,
    authenticatedReadsReady: true,
    authenticatedReadGeneration: new StubCancellation(),
    address: target.address,
    pendingToken: token,
    config: {
      name: target.address.authority,
      authority: target.address.authority,
      hostname: target.address.hostname,
      port: target.address.port,
      scheme: target.address.scheme,
      baseUrl: target.address.baseUrl,
      wsBaseUrl: target.address.wsBaseUrl,
      isLoopback: target.address.isLoopback
    },
    auth: new StubAuthSession({}, {}, target.address)
  };
  conn.configure = impl.connLib.configure;
  conn.hasSession = impl.connLib.hasSession;
  conn.getAuthenticatedReadGeneration = impl.connLib.getAuthenticatedReadGeneration;
  conn.invalidateAuthenticatedReads = impl.connLib.invalidateAuthenticatedReads;
  conn.isSameAuthenticatedTarget = impl.connLib.isSameAuthenticatedTarget;
  conn.renameConfiguredTarget = impl.connLib.renameConfiguredTarget;
  conn.authenticate = async () => { conn.authCalls += 1; return { ok: true, status: 200 }; };
  conn.start = async () => { conn.startCalls += 1; conn.state = CONNECTION_STATE.CONNECTED; return true; };
  conn.getLastError = () => conn.lastError;
  conn.authCalls = 0;
  conn.startCalls = 0;
  return conn;
}

function makeHub(impl, conn) {
  const hub = {
    conn,
    lastError: '',
    hostName: conn.address.authority,
    authority: conn.address.authority,
    hostEpoch: 1,
    phase: HUB_PHASE.LIVE,
    connecting: false,
    everLive: true,
    unaryReady: true,
    eventsReady: false,
    settingWrites: { resets: 0, reset() { this.resets += 1; } },
    settingsDescribes: { resets: 0, reset() { this.resets += 1; } },
    credentialReadClock: 0,
    credentialAppliedClock: -1,
    notifies: 0,
    notify() { this.notifies += 1; },
    record() {},
    enterDegradedOrGrace() {},
    clearGrace() {},
    openControlStream() {},
    openWorkspaceStream() {},
    handleForwardedEvent() {},
    async refreshSessions() {},
    async loadStaticFacts() {},
    flushOutbox() {}
  };
  hub.configure = impl.hubLib.configure;
  hub.connect = impl.hubLib.connect;
  hub.settingWriteGeneration = impl.hubLib.settingWriteGeneration;
  hub.settingWriteFence = impl.hubLib.settingWriteFence;
  hub.settingFenceMatches = impl.hubLib.settingFenceMatches;
  return hub;
}

function resetCounters() {
  StubAuthSession.builds = 0;
  cookieState.has = true;
}

/** 返回失败列表；空数组 = 通过。不输出地址/token。 */
function runSuite(impl) {
  const fails = [];
  const check = (name, fn) => {
    resetCounters();
    try {
      fn();
    } catch (error) {
      fails.push(`${name}: ${error.message}`);
    }
  };

  check('同一语义 URL（写法不同）必须幂等', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    const generationBefore = conn.authenticatedReadGeneration;
    const authBuildsBefore = StubAuthSession.builds;
    const fenceBefore = hub.settingWriteFence();
    const draftGeneration = hub.settingWriteGeneration();
    assert.equal(hub.configure(`${BASE}?token=${TOKEN}`, undefined), true);
    assert.equal(hub.hostEpoch, 1, '同目标不得递增 hostEpoch');
    assert.equal(hub.settingWrites.resets, 0, '同目标不得 reset 写队列');
    assert.equal(hub.settingsDescribes.resets, 0, '同目标不得 reset 快照顺序');
    assert.equal(StubAuthSession.builds - authBuildsBefore, 0, '同目标不得重建 AuthSession');
    assert.equal(conn.authenticatedReadsReady, true, '同目标不得失效鉴权读');
    assert.equal(conn.authenticatedReadGeneration, generationBefore, '鉴权读 generation 不得更换');
    assert.equal(hub.settingFenceMatches(fenceBefore), true, '在途写 fence 必须仍然有效');
    assert.equal(hub.settingWriteGeneration(), draftGeneration, '未提交草稿的世代必须不变');
    assert.equal(hub.hostName, conn.address.authority, 'name 缺省时沿用 authority');
    assert.equal(conn.config.name, conn.address.authority);
    assert.equal(conn.pendingToken, TOKEN, '不得改写已有 token');
    assert.equal(Object.keys(conn).filter((key) => /token/i.test(key)).length, 1, '不得新增 token 字段');
  });

  check('同目标显式 name 只更新显示', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(SAME_URL, '显示名 A'), true);
    assert.equal(hub.hostName, '显示名 A');
    assert.equal(conn.config.name, '显示名 A');
    assert.equal(hub.hostEpoch, 1);
  });

  check('name=undefined 覆盖旧显示名（沿用原 configure 语义）', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    conn.config.name = '旧显示名';
    const hub = makeHub(impl, conn);
    hub.hostName = '旧显示名';
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostName, conn.address.authority, 'undefined 必须回退 authority');
    assert.equal(conn.config.name, conn.address.authority);
  });

  check('换 token 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    const authBuildsBefore = StubAuthSession.builds;
    const generationBefore = conn.authenticatedReadGeneration;
    assert.equal(hub.configure(`${BASE}/?token=${TOKEN}-changed`, undefined), true);
    assert.equal(hub.hostEpoch, 2);
    assert.equal(hub.settingWrites.resets, 1);
    assert.equal(hub.settingsDescribes.resets, 1);
    assert.equal(StubAuthSession.builds - authBuildsBefore, 1);
    assert.equal(conn.authenticatedReadsReady, false);
    assert.notEqual(conn.authenticatedReadGeneration, generationBefore);
    assert.equal(conn.pendingToken, `${TOKEN}-changed`);
  });

  check('换 scheme 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(`https://127.0.0.1:3000/?token=${TOKEN}`, undefined), true);
    assert.equal(hub.hostEpoch, 2);
    assert.equal(hub.settingWrites.resets, 1);
  });

  check('换 hostname 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(`http://127.0.0.2:3000/?token=${TOKEN}`, undefined), true);
    assert.equal(hub.hostEpoch, 2);
  });

  check('换 port 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(`http://127.0.0.1:3001/?token=${TOKEN}`, undefined), true);
    assert.equal(hub.hostEpoch, 2);
  });

  check('没有 cookie 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    cookieState.has = false;
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostEpoch, 2);
    assert.equal(hub.settingWrites.resets, 1);
  });

  check('鉴权读未就绪必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    conn.authenticatedReadsReady = false;
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostEpoch, 2);
  });

  check('Connection 处于 CONNECTING 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    conn.state = CONNECTION_STATE.CONNECTING;
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostEpoch, 2);
  });

  check('Connection 处于 DISCONNECTED 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    conn.state = CONNECTION_STATE.DISCONNECTED;
    const hub = makeHub(impl, conn);
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostEpoch, 2);
  });

  check('SessionHub 处于 DEGRADED 必须走严格路径', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    hub.phase = HUB_PHASE.DEGRADED;
    assert.equal(hub.configure(SAME_URL, undefined), true);
    assert.equal(hub.hostEpoch, 2, '非 LIVE 不得幂等');
  });

  check('无效 URL 不得换代/reset，且 Hub 文案不含 token', () => {
    const conn = makeConn(impl, SAME_URL, TOKEN);
    const hub = makeHub(impl, conn);
    const authBuildsBefore = StubAuthSession.builds;
    assert.equal(hub.configure(`http:///?token=${TOKEN}`, undefined), false);
    assert.equal(hub.hostEpoch, 1);
    assert.equal(hub.settingWrites.resets, 0);
    assert.equal(hub.settingsDescribes.resets, 0);
    assert.equal(StubAuthSession.builds - authBuildsBefore, 0);
    assert.ok(!hub.lastError.includes(TOKEN), 'Hub 错误文案不得含 token');
    assert.ok(!String(conn.lastError).includes(TOKEN), 'Connection.lastError 不得回显带 token 的输入');
    assert.equal(conn.pendingToken, TOKEN, '无效输入不得改写已有 token');
  });

  return fails;
}

async function runAsyncCase(impl) {
  resetCounters();
  const conn = makeConn(impl, SAME_URL, TOKEN);
  const hub = makeHub(impl, conn);
  const fails = [];
  try {
    const ok = await hub.connect();
    assert.equal(ok, true);
    assert.equal(conn.authCalls, 0, 'LIVE 时不得重新认证');
    assert.equal(conn.startCalls, 0, 'LIVE 时不得重新开流');
  } catch (error) {
    fails.push(`LIVE connect 早退: ${error.message}`);
  }
  return fails;
}

/* ── 变异体：必须被同一套断言拦截 ── */
const MUTANTS = [
  {
    name: '忽略 token 差异',
    file: 'conn',
    from: '    return target.token === this.pendingToken;',
    to: '    return true;'
  },
  {
    name: '忽略连接状态',
    file: 'conn',
    from: '    if (this.state !== ConnectionState.CONNECTED) {\n      return false;\n    }',
    to: '    // mutated: 忽略连接状态'
  },
  {
    name: '忽略鉴权就绪',
    file: 'conn',
    from: '    if (this.getAuthenticatedReadGeneration() === undefined) {\n      return false;\n    }',
    to: '    // mutated: 忽略鉴权就绪'
  },
  {
    name: '忽略 LIVE 守门',
    file: 'hub',
    from: '    if (this.phase === HubPhase.LIVE && this.conn.isSameAuthenticatedTarget(address)) {',
    to: '    if (this.conn.isSameAuthenticatedTarget(address)) {'
  }
];

function mutate(base, mutant) {
  const source = base[mutant.file];
  assert.ok(source.includes(mutant.from), `变异体锚点不存在：${mutant.name}`);
  const next = source.replace(mutant.from, mutant.to);
  assert.notEqual(next, source, `变异体没有生效：${mutant.name}`);
  return { ...base, [mutant.file]: next };
}

async function runAll(impl) {
  const fails = runSuite(impl);
  fails.push(...await runAsyncCase(impl));
  if (fails.length > 0) {
    throw new Error(fails.join('\n'));
  }
}

const base = {
  conn: read(CONN_FILE),
  hub: read(HUB_FILE)
};

if (!SELF_TEST) {
  const impl = loadImpl(base.conn, base.hub);
  const fails = runSuite(impl);
  fails.push(...await runAsyncCase(impl));
  if (fails.length > 0) {
    console.error('同目标幂等 configure 回放失败：');
    for (const line of fails) {
      console.error(`  ${line}`);
    }
    process.exit(1);
  }
  console.log('同目标幂等 configure 回放通过：同目标不换代/不 reset；全部严格边界仍 fail-closed；无 token 复制或文案泄漏。');
} else {
  await runAll(loadImpl(base.conn, base.hub));
  console.log('基线：同目标幂等 configure 回放通过。');
  for (const mutant of MUTANTS) {
    const mutated = mutate(base, mutant);
    let caught = false;
    try {
      await runAll(loadImpl(mutated.conn, mutated.hub));
    } catch (error) {
      caught = true;
    }
    assert.ok(caught, `变异体未被拦截：${mutant.name}`);
    console.log(`变异体被拦截：${mutant.name}`);
  }
  console.log(`自测通过：${MUTANTS.length} 个变异体全部被拦截。`);
}
