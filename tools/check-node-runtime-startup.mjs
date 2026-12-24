/**
 * Node 原生引导的启动契约。
 *
 * 2026-10-20 模拟器实测（x86_64 缺 libnode）：
 *   - runtimeVersion() 仍返回编译期 "26.7.0"；
 *   - startHost() 返回 started=true；
 *   - Node 线程随后才发现 node::Start 缺失并退出。
 *
 * 这会把"运行时不可用"伪装成"Host 已启动"，UI 只能等端口超时。
 * 本门禁要求两个原生入口都先检查 node::Start，再回答可用/已启动。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = process.cwd();
const FILE = 'hostruntime/src/main/cpp/dshhost.cc';
const src = readFileSync(join(ROOT, FILE), 'utf8');
const ENTRY_FILE = 'entry/src/main/ets/entryability/EntryAbility.ets';
const WEB_FILE = 'entry/src/main/ets/pages/WebApp.ets';
const entry = readFileSync(join(ROOT, ENTRY_FILE), 'utf8');
const web = readFileSync(join(ROOT, WEB_FILE), 'utf8');

export function collectProblems(source) {
  const scopeStart = source.indexOf('namespace {');
  if (scopeStart < 0) return ['缺少匿名 namespace，无法定位原生入口'];
  const rvStart = source.indexOf('napi_value RuntimeVersion', scopeStart);
  const shStart = source.indexOf('napi_value StartHost', rvStart);
  const isStart = source.indexOf('napi_value IsHostRunning', shStart);
  if (rvStart < 0 || shStart <= rvStart || isStart <= shStart) {
    return ['RuntimeVersion / StartHost / IsHostRunning 函数边界缺失'];
  }
  const rv = source.slice(rvStart, shStart);
  const sh = source.slice(shStart, isStart);
  const problems = [];

  const rvGuard = rv.indexOf('if (g_nodeStart == nullptr)');
  const rvCreate = rv.indexOf('napi_create_string_utf8');
  if (!(rvGuard >= 0 && rvGuard < rvCreate)) {
    problems.push('runtimeVersion 必须先在 node::Start 缺失时返回空串，不得回编译期版本号');
  }

  const shGuard = sh.indexOf('if (g_nodeStart == nullptr)');
  const shStarted = sh.indexOf('g_started.store(true)');
  if (!(shGuard >= 0 && shStarted > shGuard)) {
    problems.push('startHost 必须在置 started=true 并启动线程前检查 node::Start');
  }
  if (!sh.includes('libnode 未加载或 node::Start 不可用')) {
    problems.push('startHost 缺失符号时必须返回可读原因');
  }
  return problems;
}

const base = collectProblems(src);
const BOOT_ERROR_WRITE = /AppStorage\.setOrCreate<string>\(KEY_HOST_BOOT_ERROR,\s*message\)/;

function bootFlow(entrySource) {
  const start = entrySource.indexOf('  private autoStartHostForDiagnosis(');
  const end = entrySource.indexOf('\n  }', start);
  if (start === -1 || end === -1) return;
  const method = entrySource.slice(start, end);
  const rejectedStart = method.lastIndexOf('}).catch(');
  const handlers = method.lastIndexOf('.then(', rejectedStart);
  const success = method.indexOf('if (s.ok && s.handle !== null)', handlers);
  const startFailure = method.indexOf('} else {', success);
  if (handlers < 0 || success < handlers || startFailure <= success || rejectedStart <= startFailure) return;
  return {
    start,
    end,
    handlers: method.slice(handlers),
    resolvedFailure: method.slice(startFailure, rejectedStart),
    rejected: method.slice(rejectedStart)
  };
}

function withoutStorageWrite(entrySource, branch, pattern = BOOT_ERROR_WRITE) {
  const flow = bootFlow(entrySource);
  if (!flow) return entrySource;
  const original = flow[branch];
  const method = entrySource.slice(flow.start, flow.end);
  return entrySource.slice(0, flow.start)
    + method.replace(original, () => original.replace(pattern, ''))
    + entrySource.slice(flow.end);
}

// Replay the production directory check against the same in-memory storage as the startup handlers.
function directoryGuard(AppStorage) {
  const surface = readFileSync(join(ROOT, 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets'), 'utf8');
  const store = readFileSync(join(ROOT, 'platform/src/main/ets/system/HostStore.ets'), 'utf8');
  const local = store.match(/  static isLocalOrigin\([^]*?\n  \}/)?.[0];
  const functions = ['desktopNativePluginTarget', 'desktopNativePluginOrigin', 'desktopLocalDirectoryHost'].map(name => {
    const start = surface.indexOf('export function ' + name + '(');
    const end = surface.indexOf('\n}', start);
    if (start < 0 || end < 0) throw new Error('缺少目录授权函数 ' + name);
    return surface.slice(start + 'export '.length, end + 2);
  });
  if (!local) throw new Error('缺少 HostStore.isLocalOrigin');
  const code = ['class HostStore {', local, '}', ...functions, 'desktopLocalDirectoryHost'].join('\n');
  return runInNewContext(stripTypeScriptTypes(code), { AppStorage, url: { URL: { parseURL: value => new URL(value) } } });
}

const DIRECTORY_CLEAR = /AppStorage\.setOrCreate<string>\(KEY_DIRECTORY_HOST_ORIGIN,\s*''\);/;
const DIRECTORY_PROBLEM = 'Host 失败和异常必须在发布错误前撤销本机目录授权';

// Execute the terminal handlers only. Resource resolution and storage stay local to this replay.
async function verifyBootMessages(entrySource, flow) {
  const start = entrySource.indexOf('  private hostNoteText(');
  const end = entrySource.indexOf('\n  }', start);
  if (start < 0 || end < 0) return '无法定位 hostNoteText';
  const note = entrySource.slice(start, end + 4);
  const noticeStart = entrySource.indexOf('  private noticeText(');
  const noticeEnd = entrySource.indexOf('\n  }', noticeStart);
  if (noticeStart < 0 || noticeEnd < 0) return '无法定位 noticeText';
  const notice = entrySource.slice(noticeStart, noticeEnd + 4);
  const keys = Object.fromEntries(Array.from(entrySource.matchAll(
    /^const (KEY_(?:CORE_INSTALLING|HOST_BOOT_ERROR|HOST_LAUNCH_URL|DIRECTORY_HOST_ORIGIN)): string = '([^']+)';/gm),
    match => [match[1], match[2]]));
  if (Object.keys(keys).length !== 4) return '无法从 EntryAbility 读取启动状态和目录授权键';
  const origin = 'http://127.0.0.1:3120';
  const launch = origin + '/';
  const storage = new Map();
  const writes = [];
  const AppStorage = {
    get: key => storage.get(key),
    setOrCreate(key, value) {
      storage.set(key, value);
      if (key === keys.KEY_HOST_BOOT_ERROR) writes.push({ message: value, authorized: authorized(launch) });
    }
  };
  const authorized = directoryGuard(AppStorage);
  const code = 'class Ability {\n' + note + '\n' + notice + '\n replay(result) { return result' + flow.handlers + '\n}\n}\nnew Ability()';
  const ability = runInNewContext(stripTypeScriptTypes(code), {
    Error, earlyPublication: undefined, DOMAIN: 0, TAG: 'test', hilog: { warn() {}, error() {} },
    ...keys, AppStorage, $r: (name) => ({ id: name })
  });
  const resource = { id: 1 };
  ability.context = { resourceManager: { getStringSync(id) {
    if (typeof id === 'number' && id === resource.id) return 'localized failure';
    throw new Error('unavailable');
  } } };
  const fallback = 'Core failed to start: no usable Host returned';
  for (const [value, expected] of [['plain failure', 'plain failure'], [resource, 'localized failure'],
    ['', fallback], [{ id: 2 }, fallback], [new Error('runtime'), 'Core failed to start: runtime']]) {
    writes.length = 0;
    storage.clear();
    storage.set(keys.KEY_HOST_LAUNCH_URL, launch);
    storage.set(keys.KEY_DIRECTORY_HOST_ORIGIN, origin);
    if (!authorized(launch)) return '启动回放未建立有效的本机目录授权，请核对生产读写键';
    await ability.replay(value instanceof Error ? Promise.reject(value) :
      Promise.resolve({ ok: false, handle: null, note: value }));
    if (writes.length !== 1 || writes[0].message !== expected) {
      return 'Host 失败必须发布归一化后的可读消息，资源不可用时必须有非空回退';
    }
    if (writes[0].authorized || authorized(launch) || storage.get(keys.KEY_DIRECTORY_HOST_ORIGIN) !== '') {
      return DIRECTORY_PROBLEM;
    }
  }
}

async function appProblems(entrySource, webSource) {
  const problems = [];
  const keyDecl = "const KEY_HOST_BOOT_ERROR: string = 'dshHostBootError';";
  if (!entrySource.includes(keyDecl) || !webSource.includes(keyDecl)) {
    problems.push('EntryAbility / WebApp 必须共用 dshHostBootError 键');
  }
  const flow = bootFlow(entrySource);
  if (!flow || !BOOT_ERROR_WRITE.test(flow.resolvedFailure)
    || !flow.rejected.includes('e instanceof Error') || !BOOT_ERROR_WRITE.test(flow.rejected)) {
    problems.push('Host 启动失败与异常必须发布到 KEY_HOST_BOOT_ERROR');
  } else {
    const problem = await verifyBootMessages(entrySource, flow);
    if (problem) problems.push(problem);
  }
  if (!/@StorageProp\(KEY_HOST_BOOT_ERROR\) @Watch\('onHostBootErrorChanged'\)/.test(webSource)) {
    problems.push('WebApp 必须监听 Host 启动错误');
  }
  if (!/private onHostBootErrorChanged\(\): void \{[\s\S]{0,700}?this\.phase = WebPhase\.ERROR;/.test(webSource)) {
    problems.push('Host 启动错误必须直接进入 ERROR，而不是永久启动页');
  }
  return problems;
}
const appBase = await appProblems(entry, web);
console.log('# Node 原生启动契约');
if (base.length === 0 && appBase.length === 0) {
  console.log('✅ runtimeVersion / startHost 先检查 node::Start；Host 失败先撤销目录授权再进入 ERROR。');
} else {
  [...base, ...appBase].forEach((p) => console.log(`  ✗ ${p}`));
}

if (process.argv.includes('--self-test')) {
  const arms = [
    {
      name: 'runtimeVersion 回退成编译期版本号',
      source: src.replace(
        /if \(g_nodeStart == nullptr\) \{\s*napi_value empty = nullptr;\s*napi_create_string_utf8\(env, "", 0, &empty\);\s*return empty;\s*\}/,
        '')
    },
    {
      name: 'startHost 不再先检查 node::Start',
      source: src.replace(
        /if \(g_nodeStart == nullptr\) \{\s*SetBool\(env, out, "started", false\);[\s\S]*?return out;\s*\}/,
        '')
    },
    {
      name: 'Host 返回失败时不发布错误',
      source: src,
      entrySource: withoutStorageWrite(entry, 'resolvedFailure')
    },
    {
      name: 'Host 启动链拒绝时不发布异常',
      source: src,
      entrySource: withoutStorageWrite(entry, 'rejected')
    },
    ...['resolvedFailure', 'rejected'].map(branch => ({
      name: branch === 'resolvedFailure' ? 'Host 返回失败时保留目录授权' : 'Host 启动异常时保留目录授权',
      source: src, expected: DIRECTORY_PROBLEM,
      entrySource: withoutStorageWrite(entry, branch, DIRECTORY_CLEAR)
    })),
    {
      name: 'Host 错误已发布后才撤销目录授权',
      source: src, expected: DIRECTORY_PROBLEM,
      entrySource: withoutStorageWrite(entry, 'resolvedFailure', DIRECTORY_CLEAR)
        .replace(BOOT_ERROR_WRITE, write => write + "; AppStorage.setOrCreate<string>(KEY_DIRECTORY_HOST_ORIGIN, '')")
    },
    {
      name: 'Host 返回 ResourceStr 时直接读取原始 note',
      source: src,
      entrySource: entry.replace('const note: string = this.hostNoteText(s.note);', 'const note: string = s.note;')
    },
    {
      name: 'Host 资源解析失败时发布空消息',
      source: src,
      entrySource: entry.replace(/note\.length > 0 \? note\s*: this\.noticeText\(\$r\('app\.string\.desktop_core_boot_failed_no_host'\),\s*'Core failed to start: no usable Host returned'\)/, 'note')
    },
    {
      name: 'WebApp 不监听 Host 启动错误',
      source: src,
      entrySource: entry,
      webSource: web.replace("@StorageProp(KEY_HOST_BOOT_ERROR) @Watch('onHostBootErrorChanged')", '')
    }
  ];
  let failed = 0;
  for (const arm of arms) {
    if (arm.source === src && (arm.entrySource ?? entry) === entry && (arm.webSource ?? web) === web) {
      failed += 1;
      console.log(`  ✗ 对照臂失效（锚点未命中）：${arm.name}`);
      continue;
    }
    const problems = [
      ...collectProblems(arm.source),
      ...await appProblems(arm.entrySource ?? entry, arm.webSource ?? web)
    ];
    if (problems.length === 0 || (arm.expected && !problems.includes(arm.expected))) {
      failed += 1;
      console.log(`  ✗ 对照臂没判红：${arm.name}`);
    } else {
      console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条）`);
    }
  }
  console.log(`# 对照臂 ${arms.length - failed}/${arms.length} 通过`);
  process.exit(failed === 0 && base.length === 0 && appBase.length === 0 ? 0 : 1);
}

process.exit(base.length === 0 && appBase.length === 0 ? 0 : 1);
