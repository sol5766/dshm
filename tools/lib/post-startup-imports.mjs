import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

// 已登记布局的上游核心版本。升级版本必须先复核上游 diff、登记新哈希对，否则
// patchPostStartupImports 会显式拒绝（die on drift，不许静默跳过）。
const KNOWN_CORE_VERSIONS = new Set(['0.2.3-alpha.2', '0.2.3-alpha.3', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-rc.1']);

const changes = new Map();

// versions: 上游版本 → { original, patched } sha256。transform(source, version, readSibling)。
// 某版本布局里不存在的文件（如 0.2.3-alpha.3 已没有 dsh-tool-cordis providers.js）不登记该版本键。
function register(relative, versions, transform) {
  changes.set(relative, { versions, transform });
}

function edit(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) {
    throw new Error('Expected exactly one startup import patch anchor: ' + anchor);
  }
  return source.replace(anchor, () => replacement);
}

export function coreVersionOfStage(stage) {
  const match = /^dsh-core-(.+)\+dshm\.\d+$/.exec(basename(stage));
  if (!match) throw new Error('Cannot determine core version from stage: ' + stage);
  return match[1];
}

// ── 0.2.3-alpha.2：cordis inspect 目录在 dsh-tool-cordis 里 ────────────────
// Keep the Cordis providers registered and defer their read-only catalog.
register('dsh-tool-cordis/lib/types/providers.js', {
  '0.2.3-alpha.2': {
    original: '91ee78df2502cf23cd5436c25ac74aa3ccbf07b2901e3945d3c3bdedb981ff75',
    patched: '86c5ec35959aaf4d0369a22c9eae312dabef593f275cd46fd17e5b4e4ec47224',
  },
}, source => {
  source = edit(source, 'import { EVENT_API, queryEventApi, queryServiceApi } from "./api-catalog.js";',
    'const loadApiCatalog = () => import("./api-catalog.js");');
  source = edit(source, "const HOST_EVENTS = EVENT_API.filter(event => !event.name.startsWith('cordis/'));",
    "let hostEvents;");
  source = edit(source, "input => queryServiceApi(readExact(input, 'service'))",
    "async input => (await loadApiCatalog()).queryServiceApi(readExact(input, 'service'))");
  return edit(source, "input => queryEventApi(readExact(input, 'event'), HOST_EVENTS)",
    "async input => {\n            const { EVENT_API, queryEventApi } = await loadApiCatalog();\n            hostEvents ??= EVENT_API.filter(event => !event.name.startsWith('cordis/'));\n            return queryEventApi(readExact(input, 'event'), hostEvents);\n        }");
});

// ── 0.2.3-alpha.3：上游把 inspect 目录整体内联进 dsh-cordis-host-runner 主包 ──
// bundle 的 `//#region lib/types/api-catalog.js` 区段（约 1.05MB 生成产物）会被启动期
// 整体解析。挖除该区段、把目录派生到独立 lib/types/api-catalog.js（上游随包发的独立
// 文件是过期代际，运行时没有任何引用者），Service/Event 目录查询首次触发才懒加载。
function hostRunnerCatalogRegion(bundle) {
  const startMarker = '//#region lib/types/api-catalog.js\n';
  const endMarker = '//#endregion\n//#region lib/types/inspect-registry.js\n';
  const start = bundle.indexOf(startMarker);
  if (start < 0 || bundle.split(startMarker).length !== 2) {
    throw new Error('Review host-runner api-catalog region markers');
  }
  const end = bundle.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error('Review host-runner api-catalog region end');
  return bundle.slice(start + startMarker.length, end);
}

register('dsh-cordis-host-runner/lib/index.js', {
  '0.4.0-rc.1': {
    original: 'fc703c1c6103f96de60012c60ec7ec7f99a669cf8bfee70a9a218ad9e134a42a',
    patched: '4a7b8d2bfce12fab28115afc3dd37d0605194d175a4df6e4e0b70209667d016e',
  },
  '0.3.0-rc.5': {
    original: 'f9e1917a680299f4ec9b045337a9de4541e182bcaebad37bbc8f1c06394a301a',
    patched: '658f584ed70709de2c5d0cdf9f18b49a01565bd48deabe75f7d558859750c435',
  },
  '0.3.0-rc.4': {
    original: 'f9e1917a680299f4ec9b045337a9de4541e182bcaebad37bbc8f1c06394a301a',
    patched: '658f584ed70709de2c5d0cdf9f18b49a01565bd48deabe75f7d558859750c435',
  },
  '0.3.0-rc.2': {
    original: 'b07267216f49e64c7b67b5feea2b906c8f5578b71960cefac8d855c7c14d39b7',
    patched: '658f584ed70709de2c5d0cdf9f18b49a01565bd48deabe75f7d558859750c435',
  },
  '0.3.0-rc.1': {
    original: '80164139ba4d6ba45169b5e6f890278a6b5b54850ca5247c4f324a376ef624e0',
    patched: '658f584ed70709de2c5d0cdf9f18b49a01565bd48deabe75f7d558859750c435',
  },
  '0.2.3-alpha.3': {
    original: '472939ffd3b861cdf952035b1677016f82bce21042da9565e4bfd328f30a2099',
    patched: '70374a4673fdc76c47bb67aa9ee2cae40c8917f93a68ca37281318bdf485c3ec',
  },
}, source => {
  const regionBody = hostRunnerCatalogRegion(source);
  for (const symbol of ['SERVICE_API', 'EVENT_API', 'queryServiceApi', 'queryEventApi']) {
    if (!new RegExp('(?:const|let|function)\\s+' + symbol + '\\b').test(regionBody)) {
      throw new Error('Review host-runner api-catalog region: ' + symbol + ' is no longer defined there');
    }
  }
  const startMarker = '//#region lib/types/api-catalog.js\n';
  const start = source.indexOf(startMarker);
  const end = source.indexOf('//#endregion\n//#region lib/types/inspect-registry.js\n', start);
  source = source.slice(0, start)
    + '/* DSHM_POST_STARTUP_CATALOG: the generated api-catalog moved to ./types/api-catalog.js; '
    + 'loadApiCatalog() loads it on the first cordis_inspect Service/Event query. */\n'
    + 'const loadApiCatalog = () => import("./types/api-catalog.js");\n'
    + source.slice(end + '//#endregion\n'.length);
  source = edit(source, 'const HOST_EVENTS = EVENT_API.filter((event) => !event.name.startsWith("cordis/"));',
    'let hostEvents;');
  source = edit(source, '(input) => queryServiceApi(readExact(input, "service"))',
    'async (input) => (await loadApiCatalog()).queryServiceApi(readExact(input, "service"))');
  return edit(source, '(input) => queryEventApi(readExact(input, "event"), HOST_EVENTS)',
    'async (input) => {\n'
    + '\t\t\tconst { EVENT_API, queryEventApi } = await loadApiCatalog();\n'
    + '\t\t\thostEvents ??= EVENT_API.filter((event) => !event.name.startsWith("cordis/"));\n'
    + '\t\t\treturn queryEventApi(readExact(input, "event"), hostEvents);\n'
    + '\t\t}');
});

// 独立 api-catalog.js 的内容从 sibling bundle 的原始区段派生（transform 闭包读磁盘：
// patchPostStartupImports 校验期 bundle 尚为 pristine；幂等重跑时本文件已 patched，
// 提前返回不会触发 transform；混合态会因找不到区段 die，fail-loud 可接受）。
register('dsh-cordis-host-runner/lib/types/api-catalog.js', {
  '0.4.0-rc.1': {
    original: '714ca118e3855927e8d378c1ca8ca09967745dddfe651bc54bd45776600b526f',
    patched: 'ab8bebdb77314c5798c9db0b5b8a4d51c0839ee40d042f865908f498b3bcaa85',
  },
  '0.3.0-rc.5': {
    original: 'f96c53f1a60a5c67e179b22e14b1aefe2481e68edd5076ba9bd1daba7ef44a42',
    patched: '04190fd855995a5de1370bb5d452802f2a2721292658bd4e9718d303d4b6cbf1',
  },
  '0.3.0-rc.4': {
    original: 'f96c53f1a60a5c67e179b22e14b1aefe2481e68edd5076ba9bd1daba7ef44a42',
    patched: '04190fd855995a5de1370bb5d452802f2a2721292658bd4e9718d303d4b6cbf1',
  },
  '0.3.0-rc.2': {
    original: 'c81a5c07a8cbdc724955dd6c63be5c1983e308a59b4400778c88c4efff1387e3',
    patched: 'da7325802f2ee079fcb7c187f3620dc63611416e2f9ebf970a4b4ee4bcd8f744',
  },
  '0.3.0-rc.1': {
    original: 'ae4b8dc8b977807938630f2343453931f8ee1e48a85e91c53ef3c7cffa8606db',
    patched: '9544ddbb5b51adf76451229da998f40353cb628f9d6b1a5b1c31072dcfc886b7',
  },
  '0.2.3-alpha.3': {
    original: '9b34bbcc04447574a2e3d1d34085193b03aa93b5c4812fc9be8d01b70628538d',
    patched: '0aecd84fdf72990b81bef4209d1f53c21be2ed5fb4cb60492759a2dff2039729',
  },
}, (source, version, readSibling) => {
  if (!readSibling) throw new Error('Deriving the api-catalog module requires the pristine host-runner bundle');
  const regionBody = hostRunnerCatalogRegion(readSibling('dsh-cordis-host-runner/lib/index.js'));
  return 'import { brandString } from "@deepseek-ai/dsh-brand";\n'
    + 'import z from "@deepseek-ai/schemastery";\n'
    + 'import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";\n'
    + 'import { Context, Service } from "@deepseek-ai/cordis";\n'
    + 'import { scopeOf } from "@deepseek-ai/dsh-scope";\n'
    + 'import { HarnessError } from "@deepseek-ai/dsh-error";\n'
    + '\n'
    + '/* DSHM_POST_STARTUP_CATALOG: derived from the sibling lib/index.js bundle\'s api-catalog region.\n'
    + '   The shipped standalone file was a stale build artifact that nothing imported at runtime.\n'
    + '   Loaded lazily via loadApiCatalog() in lib/index.js. */\n'
    + regionBody
    + 'export { EVENT_API, SERVICE_API, TYPE_API, queryEventApi, queryServiceApi };\n';
});

// Keep the synchronous formatter and initialize the converter on the first eligible HTML result.
register('dsh-tool-web/lib/index.js', {
  '0.4.0-rc.1': {
    original: '855293fa1390036c3511290019165bcffa71222c63b8a94d1a306980c4ef2761',
    patched: 'ba33f87ee8279a0ef40e11dbbf86c1fb95fc06a88f3e8004daa043a7c949b026',
  },
  '0.3.0-rc.5': {
    original: '424f62cfd8285c34cf376775b443aaaf661cb0192e42bc7e2c9e448539415b59',
    patched: '35396395e6e9a3cdf1eaf92204bcbe6e953f20de057c5862249a699500803451',
  },
  // rc.2 上游与 rc.1 逐字节相同；本仓深嵌套兜底补丁后的输入/输出哈希也与 rc.1 相同。
  '0.3.0-rc.4': {
    original: '424f62cfd8285c34cf376775b443aaaf661cb0192e42bc7e2c9e448539415b59',
    patched: '35396395e6e9a3cdf1eaf92204bcbe6e953f20de057c5862249a699500803451',
  },
  '0.3.0-rc.2': {
    original: '424f62cfd8285c34cf376775b443aaaf661cb0192e42bc7e2c9e448539415b59',
    patched: '35396395e6e9a3cdf1eaf92204bcbe6e953f20de057c5862249a699500803451',
  },
  '0.3.0-rc.1': {
    original: '424f62cfd8285c34cf376775b443aaaf661cb0192e42bc7e2c9e448539415b59',
    patched: '35396395e6e9a3cdf1eaf92204bcbe6e953f20de057c5862249a699500803451',
  },
  '0.2.3-alpha.2': {
    original: '243e7f142e2ba81cbdbce4f24e9bf5f1b1fbd41f8fa34e75be63d2ff67697e48',
    patched: 'c7aed7d01b094054c6b796958f4cad01f69261fe183ea1879693a7cb3da2ec0a',
  },
  '0.2.3-alpha.3': {
    original: 'a3b640bf280c6b94dfbdb1b285eabb33f768d5230badd921a4afa875cc2e24f4',
    patched: '8de516f96b6bfd9c843665213f9f0d70b14651015a2cea9986ccae73db4e8bfe',
  },
}, source => {
  source = edit(source, 'import TurndownService from "turndown";\nimport { gfm } from "@joplin/turndown-plugin-gfm";',
    'import { createRequire as createConverterRequire } from "node:module";');
  const start = source.indexOf('const turndown = new TurndownService({');
  const end = source.indexOf('/**\n* Validate value constraints',start);
  if (start < 0 || end <= start) throw new Error('Review HTML converter initialization');
  const init = source.slice(start,end);
  if (!init.endsWith('});\n')) throw new Error('Review HTML converter rules');
  source = source.slice(0, start) + `const requireConverter = createConverterRequire(import.meta.url);
let converter;
function webConverter() {
  if (converter) return converter;
  const TurndownService = requireConverter("turndown");
  const { gfm } = requireConverter("@joplin/turndown-plugin-gfm");
`+init.split('\n').map(line => line ? '  ' + line : '').join('\n')+`  converter = turndown;
  return converter;
}
`+source.slice(end);
  return edit(source, 'text: turndown.turndown(content),','text: webConverter().turndown(content),');
});
// Keep the route and its stream contract. The producer loads the ZIP implementation.
register('dsh-session-log-export/lib/index.js', {
  '0.4.0-rc.1': {
    original: 'c6c048198b1448022b4182912dd17efa7a27b9d217fdbee8bdafe41a2d37a33a',
    patched: '47c59a822a447cefeea6980a677ebe9d98b91244d7321afa23ed5896a47efb28',
  },
  '0.3.0-rc.5': {
    original: '97260702610fc2e99ad59b65a1a53a42a35d34791af36c715da6d8c457b86a60',
    patched: '567b6939b03cae116c9ecddba077a2788efe8e0529a58a5ef310b0da425e3047',
  },
  '0.3.0-rc.4': {
    original: '97260702610fc2e99ad59b65a1a53a42a35d34791af36c715da6d8c457b86a60',
    patched: '567b6939b03cae116c9ecddba077a2788efe8e0529a58a5ef310b0da425e3047',
  },
  '0.3.0-rc.2': {
    original: '97260702610fc2e99ad59b65a1a53a42a35d34791af36c715da6d8c457b86a60',
    patched: '567b6939b03cae116c9ecddba077a2788efe8e0529a58a5ef310b0da425e3047',
  },
  '0.3.0-rc.1': {
    original: '354fed90347954faec38550092427b79fb90ed83afa4e4654328cda3fba577bd',
    patched: '12a5a2f5ae0c869f1c8c72c77d866e662bd426ca6d8a7956046c2cd73a25e3ee',
  },
  '0.2.3-alpha.2': {
    original: 'b1da2687811d4e8d696cf480ad5266ec43d0548091dcf50805ad577f6f5804cd',
    patched: 'f9b48f8f1b364c9606cca8de17a8f82c8d659e97466e1eea1421e9c0243558f7',
  },
  '0.2.3-alpha.3': {
    original: '354fed90347954faec38550092427b79fb90ed83afa4e4654328cda3fba577bd',
    patched: '12a5a2f5ae0c869f1c8c72c77d866e662bd426ca6d8a7956046c2cd73a25e3ee',
  },
}, source => {
  source = edit(source, 'import { Zip, ZipDeflate } from "fflate";\n','');
  const first = source.indexOf('\t\t\tconst archive = new Zip(');
  const last = source.indexOf('\t\t\t\t\tfor await (const entry of sessionLogZipEntries',first);
  if (first < 0 || last <= first) throw new Error('Review ZIP producer initialization');
  const original = source.slice(first,last);
  const anchor = '\t\t\t(async () => {\n\t\t\t\ttry {\n';
  if (!original.endsWith(anchor)) throw new Error('Review ZIP producer boundary');
  const setup = original.slice(0,-anchor.length).split('\n').map(line => line ? '\t\t' + line : '').join('\n');
  return source.slice(0, first) + anchor + '\t\t\t\t\tconst { Zip, ZipDeflate } = await import("fflate");\n\t\t\t\t\tproducerSignal.throwIfAborted();\n' + setup + source.slice(last);
});

function deferTemporal(source, expectedUses) {
  if ([...source.matchAll(/\bTemporal\./g)].length !== expectedUses) {
    throw new Error('Review Temporal call sites before deferring the import');
  }
  const deferred = source.replace(/\bTemporal\./g, 'calendarTemporal().');
  const constructor = deferred.includes('new calendarTemporal().PlainDateTime(')
    ? edit(deferred, 'new calendarTemporal().PlainDateTime(', 'new (calendarTemporal().PlainDateTime)(')
    : deferred;
  return edit(constructor, 'import { Temporal } from "@js-temporal/polyfill";', `import { createRequire as createCalendarRequire } from "node:module";
import { fileURLToPath as calendarFileURLToPath } from "node:url";
const requireCalendar = createCalendarRequire(import.meta.url);
let temporalImplementation;
function calendarTemporal() {
    // Open the same ES module selected by Node's original import conditions.
    return temporalImplementation ??= requireCalendar(calendarFileURLToPath(import.meta.resolve("@js-temporal/polyfill"))).Temporal;
}`);
}

register('dsh-util-time/lib/index.js', {
  '0.4.0-rc.1': {
    original: '670095b9710a4af9c09dbe27424e27e7eca69385392ed330a3aaa2dd404df398',
    patched: 'd5681f2f9e701c1c6fd07de2ef23c3dcf9428cbfb34cc89854a1a4a060e90178',
  },
  '0.3.0-rc.5': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
  // rc.2 与 rc.1 该文件逐字节相同。
  '0.3.0-rc.4': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
  '0.3.0-rc.2': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
  '0.3.0-rc.1': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
  // a2/a3 两个版本该文件逐字节相同。
  '0.2.3-alpha.2': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
  '0.2.3-alpha.3': {
    original: '01a46863c3857b09172e80be271f61ad27d269bf1b933e20d852f46581fd9562',
    patched: '7fd08385b60c7a123b5a7d08bf976bc6152b687109f58be6297ba51145ac694d',
  },
}, source => {
  source = deferTemporal(source, 12);
  source = edit(source, 'import rrulePackage from "rrule";', '');
  source = edit(source, 'const { Weekday, rrulestr } = rrulePackage;', `let recurrenceImplementation;
function recurrenceRules() {
    return recurrenceImplementation ??= requireCalendar("rrule");
}`);
  source = edit(source, 'new Weekday(', 'new (recurrenceRules().Weekday)(');
  return edit(source, 'return rrulestr(', 'return recurrenceRules().rrulestr(');
});

register('dsh-schedule/lib/index.js', {
  '0.4.0-rc.1': {
    original: 'e3a9135f0ba7397b307bab50b77a09a17a9be8b572dedbdb6772e140802e9977',
    patched: 'b278df2f71fc5dd60b11cd08e959c1a1065ab30df247b695d50e6a5729f3428d',
  },
  '0.3.0-rc.5': {
    original: '0f088872a0f7295565b90c6eb7e93f6c5afd810b2904b41df795cecc0403c52f',
    patched: '42db25316b7b3c68f562ed16977b9b2ef98b644670b8f27438d0449fc87ac9bf',
  },
  // rc.2 与 rc.1 该文件逐字节相同。
  '0.3.0-rc.4': {
    original: '0f088872a0f7295565b90c6eb7e93f6c5afd810b2904b41df795cecc0403c52f',
    patched: '42db25316b7b3c68f562ed16977b9b2ef98b644670b8f27438d0449fc87ac9bf',
  },
  '0.3.0-rc.2': {
    original: '0f088872a0f7295565b90c6eb7e93f6c5afd810b2904b41df795cecc0403c52f',
    patched: '42db25316b7b3c68f562ed16977b9b2ef98b644670b8f27438d0449fc87ac9bf',
  },
  '0.3.0-rc.1': {
    original: '0f088872a0f7295565b90c6eb7e93f6c5afd810b2904b41df795cecc0403c52f',
    patched: '42db25316b7b3c68f562ed16977b9b2ef98b644670b8f27438d0449fc87ac9bf',
  },
  '0.2.3-alpha.2': {
    original: 'a90f4b095317b8e767d39e0da9acb131049977d4cc2c362d2ac8205a3cf89654',
    patched: '089b77f0c985adfe4be15ad300c00b27e82873c546849896eb2851afc0460e9d',
  },
  '0.2.3-alpha.3': {
    original: '974452700ed01b390d14c20cb0aaeb24adfdfeae88312f9d22dbfdd77c865bb1',
    patched: '66efd7db80d825c4c6fc7e7aad44daeb610554c5f4e255415ff3309919374055',
  },
}, source => deferTemporal(source, 5));

function hash(source) {
  return createHash('sha256').update(source).digest('hex');
}

export function postStartupImportSource(relative, source, version, readSibling) {
  const change = changes.get(relative);
  if (!change) throw new Error('Unknown post-startup import patch: ' + relative);
  const pair = change.versions[version];
  if (!pair) throw new Error('No startup import layout registered for core version ' + version + ': ' + relative);
  const digest = hash(source);
  if (digest === pair.patched) return source;
  if (digest !== pair.original) {
    throw new Error('Review upstream import and first-use behavior: ' + relative);
  }
  const candidate = change.transform(source, version, readSibling);
  if (hash(candidate) !== pair.patched) {
    throw new Error('Post-startup import patch output changed (got ' + hash(candidate) + '): ' + relative);
  }
  return candidate;
}

export function patchPostStartupImports(stage) {
  const version = coreVersionOfStage(stage);
  if (!KNOWN_CORE_VERSIONS.has(version)) {
    throw new Error('No post-startup import layout registered for core version ' + version
      + '; review the upstream diff before repacking');
  }
  const readSibling = relative => readFileSync(join(stage, 'node_modules', '@deepseek-ai', relative), 'utf8');
  // Validate each input before writing so upstream drift leaves the stage untouched.
  const candidates = [];
  for (const [relative, change] of changes) {
    if (!change.versions[version]) continue; // 该版本布局没有此文件（如 a3 的 dsh-tool-cordis）
    const file = join(stage, 'node_modules', '@deepseek-ai', relative);
    const source = readFileSync(file, 'utf8');
    const candidate = postStartupImportSource(relative, source, version, readSibling);
    if (candidate !== source) candidates.push({ file, candidate });
  }
  for (const { file, candidate } of candidates) {
    const temporary = file + '.dshm-' + process.pid + '.tmp';
    writeFileSync(temporary, candidate);
    renameSync(temporary, file);
  }
}
