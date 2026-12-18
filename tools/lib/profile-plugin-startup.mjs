import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';

const gotImport = 'import got from "got";';
const localGot = 'const { default: got } = await import("got");';
const sendBlock = [
  '\t\tasync send(data, timeoutMillis) {',
  '\t\t\tsignal.throwIfAborted();',
  '\t\t\tagent ??= config.agentFactory(new URL(config.url).protocol);',
  '\t\t\tconst selectedAgent = await agent;',
  '\t\t\tconst headers = await config.headers();',
  '\t\t\tsignal.throwIfAborted();',
  '\t\t\tconst compressed = config.compression === "gzip";',
  '\t\t\tconst request = got.post(config.url, {',
].join('\n');
const lazySend = sendBlock.replace('const headers = await config.headers();',
  'const headers = await config.headers();\n\t\t\t' + localGot);

const transformer = '@opentelemetry/otlp-transformer';
const wholeTransformer = 'import { JsonLogsSerializer, LogsExporterMetricsHelper } from "' + transformer + '";';
const logImports = [
  'import { JsonLogsSerializer } from "' + transformer + '/build/src/logs/json/index.js";',
  'import { LogsExporterMetricsHelper } from "' + transformer + '/build/src/logs/index.js";',
].join('\n');

export function verifyOtelTransformerManifest(pkg) {
  if (pkg.name !== transformer || pkg.version !== '0.222.0' || pkg.main !== 'build/src/index.js' ||
      pkg.sideEffects !== false || pkg.exports !== undefined) {
    throw new Error('dsh-otel: unexpected OTLP transformer manifest');
  }
}

export function verifyOtelTransformer(plugin) {
  const require = createRequire(plugin);
  const manifest = require.resolve(transformer + '/package.json');
  verifyOtelTransformerManifest(JSON.parse(readFileSync(manifest, 'utf8')));
  // Exact public barrel and the two CJS modules to which its public getters delegate.
  const anchors = [
    ['index.js', 'b3e4a32640937efd8fe40e6b8251d5e6529d079be0aaf4d32d73a888ca58a3dd'],
    ['logs/json/index.js', '694eba813ea6b62476fffad15e59f32affb9789cbde571e47d52658aa8fed331'],
    ['logs/index.js', '53ac91d6022087082f9f6aa0ad00c2687ca4051e03d5b62f1d613217fb2b6cf0'],
  ];
  for (const [name, expected] of anchors) {
    const actual = createHash('sha256').update(readFileSync(join(dirname(manifest), 'build/src', name))).digest('hex');
    if (actual !== expected) throw new Error('dsh-otel: unexpected OTLP transformer entry ' + name);
  }
}

export function useOtelLogTransformers(source) {
  const text = source.replaceAll('\r\n', '\n');
  const count = text.split('from "' + transformer).length - 1;
  if (count === 2 && text.split(logImports).length === 2) return source;
  if (count !== 1 || text.split(wholeTransformer).length !== 2) throw new Error('dsh-otel: unexpected transformer import');
  const output = text.replace(wholeTransformer, logImports);
  return source.includes('\r\n') ? output.replaceAll('\n', '\r\n') : output;
}

export function deferOtelHttpClient(source) {
  const lines = source.split(/\r?\n/);
  const uses = lines.filter(line => /\bgot\b/.test(line) && !/^\s*(?:\/\/|\*|\/\*)/.test(line)).map(line => line.trim());
  const local = uses.includes(localGot);
  const text = lines.join('\n');
  const block = local ? lazySend : sendBlock;
  if (uses.length !== 2 || uses[0] !== (local ? localGot : gotImport) ||
      uses[1] !== 'const request = got.post(config.url, {' || text.split(block).length !== 2) {
    throw new Error('dsh-otel: unexpected got import or HTTP send implementation');
  }
  if (local) return source;
  const result = text.replace(gotImport + '\n', '').replace(block, lazySend);
  return source.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result;
}

function hash(source) {
  return createHash('sha256').update(source).digest('hex');
}

/*
 * 指纹对（2026-11-30 随 0.2.3-alpha.3 复核；2026-12-18 随 0.3.0-rc.4 复核）：
 * - 各版本的 entry（Service 区）逐字一致 ⇒ otelEntry 跨版本不变；
 * - a3/rc.2/rc.4 在 implementation 区演进（reportSessionLogBatch 等）⇒ 只影响 dshm-reporters.js。
 * 复核方式：deferOtelHttpClient + useOtelLogTransformers + 区切分，逐字节核对输出哈希。
 */
const OTEL_LAYOUTS = {
  '0.3.0-rc.4': {
    original: 'eb897f7eff443da9e5301c1a030b62d86ee5280c3d196e818edd7b5193324c39',
    reporters: 'e4e309027c8b7dc3aab0b8123e8dba3edf6f5169ac3d2f4003ca30545a240246',
  },
};
// 0.2.3-alpha.3 / 0.3.0-rc.1 / 0.3.0-rc.2 共用旧布局。
const OTEL_DEFAULT_LAYOUT = {
  original: 'e11bf0d31d1cebe1184606f081e97e795129fafb8769aaa910ce1ea3705ca703',
  reporters: '5b6b3fc3c1975660aaa0a0f5e086f39ccffdfe2bf5d9a6c594e48ae8be87a090',
};
const otelEntry = 'f2d2d76d48c30005b74191ca0bf9cbb962f16964c70dda76d5e89991ad0c6854';
const transportName = 'dshm-reporters.js';
const OTEL_Z_IMPORT = 'import z from "@deepseek-ai/schemastery";\n';

function otelLayoutFor(version) {
  return OTEL_LAYOUTS[version] || OTEL_DEFAULT_LAYOUT;
}

export function postStartupReportersSource(source, transport, version = '0.3.0-rc.2') {
  const layout = otelLayoutFor(version);
  const serviceImport = 'import { Service } from "@deepseek-ai/cordis";\n';
  const normalized = source.replace(OTEL_Z_IMPORT, '');
  const sourceHash = hash(normalized);
  if (sourceHash === otelEntry && transport !== undefined && hash(transport) === layout.reporters) {
    return { entry: normalized.replace(serviceImport, serviceImport + OTEL_Z_IMPORT), reporters: transport };
  }
  if (sourceHash !== layout.original || (transport !== undefined && hash(transport) !== layout.reporters)) {
    throw new Error('Review upstream OTel provider and first-use reporter behavior');
  }
  const boundary = '//#region lib/types/index.js\n';
  const [implementation, service] = normalized.slice(serviceImport.length).split(boundary);
  const serviceBody = service
    .replace('new EventLogReporter(options)', 'new (loadReporters().EventLogReporter)(options)')
    .replace('new SessionLogReporter(options)', 'new (loadReporters().SessionLogReporter)(options)');
  const entry = serviceImport + 'import { createRequire } from "node:module";\n'
    + 'const require = createRequire(import.meta.url);\n'
    + 'let reporters;\n'
    + 'function loadReporters() {\n\treturn reporters ??= require("./' + transportName + '");\n}\n'
    + boundary + serviceBody;
  const reporters = implementation + 'export { EventLogReporter, SessionLogReporter };\n';
  if (hash(entry) !== otelEntry || hash(reporters) !== layout.reporters) {
    throw new Error('OTel startup patch output changed');
  }
  return { entry: entry.replace(serviceImport, serviceImport + OTEL_Z_IMPORT), reporters };
}

export function coreVersionFromStage(stage) {
  const match = /^dsh-core-(.+)\+dshm\.\d+$/.exec(basename(stage));
  return match ? match[1] : '';
}

export function deferProfilePluginImports(stage) {
  const directory = join(stage, 'node_modules', '@deepseek-ai', 'dsh-otel', 'lib');
  const entryFile = join(directory, 'index.js');
  const reportersFile = join(directory, transportName);
  const source = readFileSync(entryFile, 'utf8');
  const transport = existsSync(reportersFile) ? readFileSync(reportersFile, 'utf8') : undefined;
  verifyOtelTransformer(entryFile);
  const version = coreVersionFromStage(stage);
  const withoutZ = source.replace(OTEL_Z_IMPORT, '');
  const normalized = hash(withoutZ) === otelEntry ? withoutZ : useOtelLogTransformers(deferOtelHttpClient(withoutZ));
  const { entry, reporters } = postStartupReportersSource(normalized, transport, version);
  // Publish the verified dependency first so a retry can finish updating the entry.
  for (const [file, before, after] of [[reportersFile, transport, reporters], [entryFile, source, entry]]) {
    if (before === after) continue;
    const temporary = file + '.dshm-' + process.pid + '.tmp';
    writeFileSync(temporary, after);
    renameSync(temporary, file);
  }
}
