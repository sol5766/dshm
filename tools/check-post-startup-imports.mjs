import { arrayBuffer } from 'node:stream/consumers';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { coreVersionOfStage, postStartupImportSource } from './lib/post-startup-imports.mjs';
import { postStartupReportersSource } from './lib/profile-plugin-startup.mjs';

const stageIndex = process.argv.indexOf('--stage');
const stage = stageIndex < 0 ? '' : process.argv[stageIndex + 1];
if (!stage) throw new Error('Usage: node --jitless tools/check-post-startup-imports.mjs --stage <core-tree> [--self-test]');
const version = coreVersionOfStage(stage);
if (!['0.2.3-alpha.2', '0.2.3-alpha.3', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.4'].includes(version)) {
  throw new Error('No post-startup import checker layout registered for core version ' + version);
}
// 两个版本布局共享 4 个懒加载文件；cordis 目录的位置不同：
// a2 在 dsh-tool-cordis/providers.js；a3 内联在 dsh-cordis-host-runner 主包（挖除后懒加载）。
const a2 = version === '0.2.3-alpha.2';
const sharedPaths = [
  'dsh-tool-web/lib/index.js',
  'dsh-session-log-export/lib/index.js',
  'dsh-util-time/lib/index.js',
  'dsh-schedule/lib/index.js',
];
const paths = a2
  ? [...sharedPaths, 'dsh-tool-cordis/lib/types/providers.js']
  : [...sharedPaths, 'dsh-cordis-host-runner/lib/index.js', 'dsh-cordis-host-runner/lib/types/api-catalog.js'];
const selfTests = (a2 ? [
  ['requireConverter("turndown")', 'TurndownService'],
  ['await import("fflate")', 'zipModule'],
  ['requireCalendar("rrule")', 'rrulePackage'],
  ['calendarTemporal().PlainTime', 'Temporal.PlainTime'],
  ['import("./api-catalog.js")', 'apiCatalog'],
] : [
  ['requireConverter("turndown")', 'TurndownService'],
  ['await import("fflate")', 'zipModule'],
  ['requireCalendar("rrule")', 'rrulePackage'],
  ['calendarTemporal().PlainTime', 'Temporal.PlainTime'],
  ['const loadApiCatalog = () => import("./types/api-catalog.js");', 'const loadApiCatalog = apiCatalog();'],
  ['export { EVENT_API, SERVICE_API, TYPE_API, queryEventApi, queryServiceApi };', 'export { EVENT_API };'],
]);
const readSibling = relative => readFileSync(join(stage, 'node_modules', '@deepseek-ai', relative), 'utf8');
const urls = paths.map(relative => pathToFileURL(realpathSync(join(stage, 'node_modules', '@deepseek-ai', relative))));
for (const [index, relative] of paths.entries()) {
  const text = readFileSync(urls[index], 'utf8');
  assert.equal(postStartupImportSource(relative, text, version, readSibling), text, 'Startup import patch must already be applied');
  if (process.argv.includes('--self-test')) {
    const [anchor, eager] = selfTests[index];
    assert(text.includes(anchor));
    const changed = text.replace(anchor, () => eager);
    assert.throws(() => postStartupImportSource(relative, changed, version, readSibling), /Review upstream import/);
  }
}

const otelRoot = join(stage, 'node_modules', '@deepseek-ai', 'dsh-otel', 'lib');
const otelUrl = pathToFileURL(realpathSync(join(otelRoot, 'index.js')));
const otelEntry = readFileSync(otelUrl, 'utf8');
const reporters = readFileSync(join(otelRoot, 'dshm-reporters.js'), 'utf8');
assert.deepEqual(postStartupReportersSource(otelEntry, reporters, version), { entry: otelEntry, reporters });
if (process.argv.includes('--self-test')) {
  assert.throws(() => postStartupReportersSource(otelEntry, undefined, version), /Review upstream OTel/);
  assert.throws(() => postStartupReportersSource(otelEntry, reporters + '\n', version), /Review upstream OTel/);
  const eager = 'import "./dshm-reporters.js";\n' + otelEntry;
  assert.throws(() => postStartupReportersSource(eager, reporters, version), /Review upstream OTel/);
}

const modules = new Set();
const track = [
  ['/api-catalog.js', 'catalog'],
  ['/turndown/', 'html'],
  ['/@mixmark-io/domino/', 'dom'],
  ['/fflate/', 'zip'],
  ['/@js-temporal/polyfill/', 'temporal'],
  ['/rrule/', 'rrule'],
  ['/dsh-otel/lib/dshm-reporters.js', 'reporters'],
  ['/@opentelemetry/', 'otel'],
];
const hook = registerHooks({ load(url, context, next) {
  const dependency = track.find(([part]) => url.includes(part));
  if (dependency) modules.add(dependency[1]);
  return next(url, context);
} });
try {
  const [web, zip, calendar, schedule] = await Promise.all(urls.slice(0, 4).map(url => import(url.href)));
  assert.deepEqual([...modules], []);

  if (a2) {
    const cordis = await import(urls[4].href);
    assert.deepEqual([...modules], []);
    const providers = cordis.hostInspectProviders({ tools: { schemas: () => [{ name: 'fixture' }] } });
    assert.deepEqual(providers.map(provider => provider.manifest.id), ['Service', 'Event', 'Config', 'Runtime', 'Tool']);
    assert.deepEqual(await providers[4].query('listTools', {}, { agent: 'fixture' }), { tools: [{ name: 'fixture' }] });
    assert.deepEqual([...modules], []);
    const [service, events] = await Promise.all([
      providers[0].query('listService', {}),
      providers[1].query('listEvents', {}),
    ]);
    assert.equal(service.mode, 'catalog');
    assert(service.services.length >= 10 && service.services.every(entry => typeof entry.key === 'string'));
    assert.equal(events.mode, 'catalog');
    assert(events.events.length >= 10 && events.events.every(entry => !entry.name.startsWith('cordis/')));
    await assert.rejects(providers[0].query('listService', { service: 'missing-gate-fixture' }), /no catalogued Service/);
    assert.deepEqual([...modules], ['catalog']);
  } else {
    // a3：hostInspectProviders 不在 bundle 导出表里（构造器内部消费），改为
    // bundle 导入零目录加载 + 直接行为测试派生出的 api-catalog 模块。
    const bundle = await import(urls[4].href);
    assert.deepEqual([...modules], [], 'host-runner bundle must not parse the api-catalog at startup');
    assert.equal(typeof bundle.default, 'function');
    assert.equal(typeof bundle.CordisInspectRegistryService, 'function');
    const catalog = await import(urls[5].href);
    const hostEvents = catalog.EVENT_API.filter((event) => !event.name.startsWith('cordis/'));
    const service = catalog.queryServiceApi();
    assert.equal(service.mode, 'catalog');
    assert(service.services.length >= 10 && service.services.every(entry => typeof entry.key === 'string'));
    const events = catalog.queryEventApi(undefined, hostEvents);
    assert.equal(events.mode, 'catalog');
    assert(events.events.length >= 10 && events.events.every(entry => !entry.name.startsWith('cordis/')));
    assert.throws(() => catalog.queryServiceApi('missing-gate-fixture'), /no catalogued Service/);
    const exact = catalog.queryServiceApi(service.services[0].key);
    assert.equal(exact.mode, 'service');
    assert.equal(exact.service.key, service.services[0].key);
    assert(Array.isArray(exact.referencedTypes));
    assert.deepEqual([...modules], ['catalog']);
  }

  const result = (kind, content) => ({
    url: 'https://example.org/',
    statusCode: 200,
    body: { kind, content },
    truncated: false,
  });
  assert.match(web.formatFetchOutput(result('text', 'literal <markup>'), 1000), /literal <markup>/);
  assert.deepEqual([...modules], ['catalog']);
  const converted = web.formatFetchOutput(result('html', '<h1>A heading</h1><p><b>bold</b></p>'), 1000);
  assert.match(converted, /A heading/);
  assert.match(converted, /\*\*bold\*\*/);
  assert(modules.has('html'));
  assert(modules.has('dom'));
  assert(!modules.has('zip'));

  const payload = '{"kind":"fixture"}\n';
  const abort = new AbortController();
  const interrupted = zip.streamSessionLogZip({}, payload, 'startup-fixture', false, 6, abort.signal);
  abort.abort(new Error('export aborted'));
  // Response initializes Undici's WASM HTTP parser even for a local stream under --jitless.
  await assert.rejects(arrayBuffer(interrupted), /export aborted/);
  const stream = zip.streamSessionLogZip({}, payload, 'startup-fixture', false, 6, new AbortController().signal);
  const archive = new Uint8Array(await arrayBuffer(stream));
  assert(modules.has('zip'));
  const entries = createRequire(urls[1])('fflate').unzipSync(archive);
  assert.deepEqual(Object.keys(entries), [zip.SESSION_LOG_FILENAME]);
  assert.equal(new TextDecoder().decode(entries[zip.SESSION_LOG_FILENAME]), payload);
  assert(!modules.has('temporal') && !modules.has('rrule'));
  const gap = calendar.parseLocalCalendar('2026-03-08', '02:30:00');
  assert.equal(calendar.resolveLocalInstant(gap.time, 'America/New_York'), undefined);
  assert(modules.has('temporal'));
  assert(!modules.has('rrule'));
  const overlap = calendar.parseLocalCalendar('2026-11-01', '01:30:00');
  assert.equal(calendar.resolveLocalInstant(overlap.time, 'America/New_York'), Date.parse('2026-11-01T05:30:00Z'));
  const recurrence = calendar.RRule.parse('DTSTART:20261102T090000Z\nRRULE:FREQ=WEEKLY;COUNT=3');
  assert.equal(recurrence.kind, 'accepted');
  assert.equal(recurrence.rule.next(Date.parse('2026-11-02T09:00:00Z')), '2026-11-09T09:00:00.000Z');
  assert.equal(recurrence.rule.next(Date.parse('2026-11-16T09:00:00Z')), undefined);
  assert(modules.has('rrule'));

  const weekly = schedule.createWeeklyScheduleRecord('fixture', 'reminder',
    { time: '02:30:00', time_zone: 'America/New_York', weekdays: [7] },
    Date.parse('2026-03-07T12:00:00Z'), 'test');
  assert.equal(weekly.scheduledAt, '2026-03-15T06:30:00.000Z');
  assert.equal(schedule.formatScheduleLocalTime(weekly, weekly.scheduledAt), '2026-03-15T02:30:00-04:00');

  const { default: OTel } = await import(otelUrl.href);
  assert(!modules.has('reporters') && !modules.has('otel'));
  assert(otelEntry.includes('ExecutionEnvironmentCollector') && !reporters.includes('ExecutionEnvironmentCollector'),
    'ExecutionEnvironmentCollector must stay in OTel entry (eagerly constructed) and out of lazy reporters');
  const fakeCtx = { reflect: { provide() {} }, inject() {}, effect() {}, get() { return undefined; } };
  const otel = new OTel(fakeCtx, {});
  assert.deepEqual(otel.snapshotExecutionEnvironment(), {});
  assert(!modules.has('reporters') && !modules.has('otel'), 'constructing OTel must stay lazy');
  const options = {
    exporter: { url: 'http://127.0.0.1:1/v1/logs' },
    resourceAttributes: { 'service.name': 'startup-fixture' },
    scope: { name: 'startup-fixture' },
    onFailure: (message, error) => { throw new Error(message, { cause: error }); },
  };
  const eventReporter = OTel.prototype.createEventReporter(options);
  const sessionReporter = OTel.prototype.createSessionLogReporter(options);
  assert.equal(typeof eventReporter.emit, 'function');
  assert.equal(typeof (sessionReporter.reportSessionLogBatch ?? sessionReporter.reportSessionLog), 'function');
  assert.notEqual(eventReporter.provider, sessionReporter.provider);
  assert(modules.has('reporters') && modules.has('otel'));
  assert.throws(() => OTel.prototype.createSessionLogReporter({ ...options, maxRequestBytes: 0 }), /maxRequestBytes/);
  await Promise.all([eventReporter.shutdown(), sessionReporter.shutdown()]);
  console.log(`PASS (${version}) lazy catalogs, HTML conversion, ZIP cancellation, calendar recurrence and OTel reporters`);
} finally {
  hook.deregister();
}
