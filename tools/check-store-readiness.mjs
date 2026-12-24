import { JIT_PERMISSION } from './lib/permission-surface.mjs';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
// 2026-09-20 起正式包名为 com.dshm.dshclient（vendor: dshm，与签名配置同批变更）；
// E89 时代红线写的是 com.hnmrxz.hdsh，此处随正式包名同步——红线语义（可上架）不变。
const BUNDLE_NAME = 'com.dshm.dshclient';
const REQUIRED_DEVICE_TYPES = ['phone', 'tablet', '2in1'];
const EXPECTED_DELIVERY_DEVICE_TYPES = new Map([
  ['tablet', ['tablet']],
  ['entry', ['2in1']],
  ['phone', ['phone']],
  ['hostruntime', ['phone', 'tablet', '2in1']],
]);
const APPROVED_KERNEL_PERMISSIONS = new Set([
  JIT_PERMISSION,
  'ohos.permission.kernel.IGNORE_LIBRARY_VALIDATION',
  'ohos.permission.kernel.EXEMPT_ANONYMOUS_EXECUTABLE_MEMORY',
]);

const SKIP_DIRS = new Set([
  'node_modules', 'oh_modules', 'build', 'dist', '.git', '.research', '.hvigor', '.idea',
]);

const failures = [];
const notes = [];

function fail(message) { failures.push(message); }
function note(message) { notes.push(message); }

/** Every file named `name` under root, skipping generated/vendored trees. */
function findFiles(dir, name, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      findFiles(join(dir, entry.name), name, out);
    } else if (entry.name === name) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** Remove block and line comments so a scan sees declarations only. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** 取 `definePermissions` 数组的括号区间文本（平衡括号）；未声明返回空串。 */
function definePermissionsBlock(code) {
  const at = code.search(/"definePermissions"\s*:\s*\[/);
  if (at < 0) return '';
  const open = code.indexOf('[', at);
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '[') depth += 1;
    else if (code[i] === ']') {
      depth -= 1;
      if (depth === 0) return code.slice(open, i + 1);
    }
  }
  return code.slice(open);
}

export function jitWiringFailures(sources) {
  const fails = [];
  for (const [name, required] of Object.entries({entry: true, tablet: true, phone: false, hsp: false})) {
    const declared = looseJson(sources[name + 'Module']).module.requestPermissions ?? [];
    if (declared.some(p => p.name === JIT_PERMISSION) !== required) fails.push(name + '/module.json5 JIT mismatch');
  }
  const node = String(sources.nodeRuntime);
  if (!node.includes('checkAccessTokenSync')) {
    fails.push('NodeRuntime 未用 checkAccessTokenSync 探测 JIT ACL（无授权必须回退 jitless）');
  }
  if (!/FormFactor\.(DESKTOP|TABLET)/.test(node)) {
    fails.push('NodeRuntime 未按桌面/平板形态限定 JIT（手机端不得启用）');
  }
  if (!node.includes('jitAllowed')) {
    fails.push('NodeRuntime 缺少 jitAllowed() 双闸实现');
  }
  if (/buildHostArgv\([^)]*,\s*true\s*\)/.test(node)) {
    fails.push('NodeRuntime 仍硬编码 buildHostArgv(..., true)：JIT 开关必须由 jitAllowed() 决定');
  }
  return fails;
}

/*
 * 变异自检：正例必须全绿、反例必须红。
 * 用内存夹具，不落盘、不碰真实源码。
 */
if (process.argv.includes('--self-test')) {
  const GOOD = {
    entryModule: JSON.stringify({module:{requestPermissions:[{name:JIT_PERMISSION}]}}),
    tabletModule: JSON.stringify({module:{requestPermissions:[{name:JIT_PERMISSION}]}}),
    phoneModule: '{"module":{}}', hspModule: '{"module":{}}',
    nodeRuntime: 'jitAllowed(){ return FormFactor.DESKTOP && checkAccessTokenSync(t, p); }'
      + ' const argv = buildHostArgv(this.entryScript, jitless);',
  };
  const good = jitWiringFailures(GOOD);
  const bad = jitWiringFailures({
    ...GOOD,
    phoneModule: GOOD.entryModule, tabletModule: GOOD.phoneModule,
    nodeRuntime: 'const argv = buildHostArgv(this.entryScript, true);',
  });
  const badHas = (needle) => bad.some((m) => m.includes(needle));

  // 解析加固自检：JSON5 裸键 / 单引号串必须能解析；双引号 JSON 不受影响；真语法错误仍抛。
  const json5Parsed = looseJson("{ app: { bundleName: 'com.dshm.dshclient', products: ['default', 'phone'] } }");
  const looseOk = json5Parsed.app.bundleName === 'com.dshm.dshclient'
    && looseJson('{"module":{"deviceTypes":["2in1"]}}').module.deviceTypes[0] === '2in1';
  let looseThrows = false;
  try { looseJson('{app: {'); } catch { looseThrows = true; }

  // definePermissions 作用域自检：kernel.* 只在 requestPermissions 不得误报；
  // kernel.* 进 definePermissions 定义块必须被红。
  const defineGood = JSON.stringify({ module: {
    requestPermissions: [{ name: 'ohos.permission.kernel.IGNORE_LIBRARY_VALIDATION' }],
    definePermissions: [{ name: 'ohos.permission.LOCAL_DEBUG_OTHER_APPS' }]
  }});
  const defineBad = JSON.stringify({ module: {
    definePermissions: [{ name: 'ohos.permission.kernel.EXEMPT_ANONYMOUS_EXECUTABLE_MEMORY' }]
  }});
  const defineScopeOk = !/kernel\./.test(definePermissionsBlock(defineGood))
    && /kernel\./.test(definePermissionsBlock(defineBad));

  const ok = good.length === 0
    && badHas('phone/module.json5')
    && badHas('tablet/module.json5')
    && badHas('硬编码')
    && looseOk && looseThrows
    && defineScopeOk;
  if (ok) {
    console.log('RESULT: self-test PASS（正例 0 红；反例命中 phone 声明 / tablet 缺声明 / 硬编码 true；'
      + 'JSON5 裸键单引号解析与 definePermissions 作用域变异被拦截）');
    process.exit(0);
  }
  console.error('RESULT: self-test FAIL');
  console.error(`  正例误报：${JSON.stringify(good)}`);
  console.error(`  反例命中：${JSON.stringify(bad)}`);
  console.error(`  解析加固：looseOk=${looseOk} looseThrows=${looseThrows} defineScopeOk=${defineScopeOk}`);
  process.exit(1);
}

/** 把单引号串转成双引号串（保留反斜杠转义，串内双引号做 JSON 转义）。 */
function normalizeSingleQuotedStrings(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  let dbl = false, sgl = false, esc = false;
  while (i < n) {
    const ch = text[i];
    if (esc) { out += ch; esc = false; i++; continue; }
    if (ch === '\\' && (dbl || sgl)) { out += ch; esc = true; i++; continue; }
    if (dbl) { out += ch; if (ch === '"') dbl = false; i++; continue; }
    if (sgl) {
      if (ch === "'") { out += '"'; sgl = false; i++; continue; }
      if (ch === '"') { out += '\\"'; i++; continue; }
      out += ch; i++; continue;
    }
    if (ch === '"') { dbl = true; out += ch; i++; continue; }
    if (ch === "'") { sgl = true; out += '"'; i++; continue; }
    out += ch; i++;
  }
  return out;
}

/**
 * Parse JSON5 well enough for the few keys we read (BOM + comments + trailing commas +
 * 裸键 + 单引号串)。
 *
 * 纯解析加固：本机 gitignored 的根 `build-profile.json5` 是 DevEco 生成物，使用 JSON5
 * 裸键（`app: {`）与单引号串；跟踪的 module.json5 / app.json5 仍是双引号 JSON，
 * 裸键正则只匹配未加引号的标识符键，不会改写双引号内容。真实语法错误仍由 JSON.parse 抛出，
 * 这里不放宽任何交付面 / 权限面断言。
 */
function looseJson(text) {
  const withoutComments = text
    .replace(/^\uFEFF/, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const quoted = normalizeSingleQuotedStrings(withoutComments)
    .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3');
  const cleaned = quoted.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(cleaned);
}

// ── 1. bundle name ─────────────────────────────────────────────────────────
const appJsonPath = join(ROOT, 'AppScope', 'app.json5');
if (!existsSync(appJsonPath)) {
  fail('AppScope/app.json5 不存在');
} else {
  const app = looseJson(readFileSync(appJsonPath, 'utf8'));
  const actual = app?.app?.bundleName;
  if (actual !== BUNDLE_NAME) {
    fail(`bundleName 必须是 ${BUNDLE_NAME}，实际是 ${String(actual)}`);
  }
}

// ── 2. no privileged / ACL permission may be requested or defined ──────────
for (const path of findFiles(ROOT, 'module.json5').concat(findFiles(ROOT, 'app.json5'))) {
  const raw = readFileSync(path, 'utf8');
  const code = stripComments(raw);
  const rel = relative(ROOT, path).replaceAll('\\', '/');
  if (code.includes(JIT_PERMISSION) && !['entry/src/main/module.json5','tablet/src/main/module.json5'].includes(rel)) {
    fail(rel + ': JIT is limited to desktop and tablet');
  }
  for (const match of code.matchAll(/"(ohos\.permission\.kernel\.[A-Z_]+)"/g)) {
    if (!APPROVED_KERNEL_PERMISSIONS.has(match[1])) {
      fail(`${rel}: 申请了未批准的内核权限 ${match[1]}`);
    }
  }
  // `definePermissions` is how a HAR smuggles the restricted permission into its host.
  // 只核对定义块自身：requestPermissions 里的 kernel.* 已由上面的批准集合循环核对；
  // 整文件共现会把 entry 定义块（LOCAL_DEBUG_OTHER_APPS）误判为夹带内核权限。
  if (/kernel\./.test(definePermissionsBlock(code))) {
    fail(`${rel}: definePermissions 里出现了 kernel.* 权限`);
  }
  // 2026-12-15 用户裁决：全盘权限评审通过，仅允许 entry（2in1）声明；tablet/phone/app 不得声明。
  if (/ohos\.permission\.ACCESS_USER_FULL_DISK/.test(code) && rel !== 'entry/src/main/module.json5') {
    fail(`${rel}: 仅 entry（2in1）可声明全盘文件权限，其他平台不得声明`);
  }
}

// ── 3. delivery modules must cover the intended AGC device surface ─────────
const profilePath = join(ROOT, 'build-profile.json5');
if (!existsSync(profilePath)) {
  fail('build-profile.json5 不存在');
} else {
  const profile = looseJson(readFileSync(profilePath, 'utf8'));
  const modules = profile?.modules ?? [];
  const byName = new Map(modules.map((mod) => [String(mod.name ?? ''), mod]));
  const seenTypes = new Set();
  for (const [name, expected] of EXPECTED_DELIVERY_DEVICE_TYPES) {
    const mod = byName.get(name);
    if (mod === undefined) {
      fail(`build-profile.json5 缺少交付模块 ${name}`);
      continue;
    }
    const srcPath = String(mod.srcPath ?? '').replace(/^\.\//, '');
    const moduleJson = join(ROOT, srcPath, 'src', 'main', 'module.json5');
    if (!existsSync(moduleJson)) {
      fail(`模块 ${name} 的 module.json5 不存在（${relative(ROOT, moduleJson)}）`);
      continue;
    }
    const json = looseJson(readFileSync(moduleJson, 'utf8'));
    const types = json?.module?.deviceTypes ?? [];
    for (const type of types) seenTypes.add(type);
    if (JSON.stringify(types) !== JSON.stringify(expected)) {
      fail(`模块 ${name} 的 deviceTypes=${JSON.stringify(types)}，期望 ${JSON.stringify(expected)}`);
    }
  }
  const missingDevices = REQUIRED_DEVICE_TYPES.filter((type) => !seenTypes.has(type));
  if (missingDevices.length > 0) {
    fail(`交付模块合计缺少设备类型 ${missingDevices.join('/')}`);
  }
  for (const mod of modules) {
    const srcPath = String(mod.srcPath ?? '');
    if (/\b(?:web_engine|electron)\b/i.test(`${String(mod.name ?? '')} ${srcPath}`)) {
      fail(`build-profile.json5 里仍有阶段一遗留模块 ${String(mod.name)}（${srcPath}）：那条通道依赖 JIT，不可上架`);
    }
  }
  if (modules.length === 0) fail('build-profile.json5 没有任何模块');
}

// ── 4. JIT 接线（2026-11-30）：回退分支在、硬编码不在 ──────────────────────
const argvPath = join(ROOT, 'hostruntime', 'src', 'main', 'ets', 'runtime', 'RuntimePort.ets');
if (!existsSync(argvPath)) {
  fail('hostruntime/.../RuntimePort.ets 不存在（无法核对 --jitless 分支）');
} else {
  const argv = readFileSync(argvPath, 'utf8');
  if (!argv.includes("'--jitless'")) {
    fail('buildHostArgv 里没有 --jitless 回退分支：手机/无 ACL 的包必须还能回退');
  }
  if (/jitless:\s*boolean\s*=\s*true/.test(argv)) {
    fail('buildHostArgv 的 jitless 默认值不得为 true（必须由调用方按形态 + ACL 显式决定）');
  }
  if (/--experimental-fetch\b/.test(argv) && !/--no-experimental-fetch/.test(argv)) {
    fail('argv 里出现了 --experimental-fetch（Node 24 起该否定形态会让进程死在 CLI 解析）');
  }
}

// ── 5. JIT 权限只允许构建期注入到 entry，运行时按形态 + ACL 双闸 ──────────
const jitWiring = jitWiringFailures({
  entryModule: readFileSync(join(ROOT, 'entry', 'src', 'main', 'module.json5'), 'utf8'),
  tabletModule: readFileSync(join(ROOT, 'tablet', 'src', 'main', 'module.json5'), 'utf8'),
  phoneModule: readFileSync(join(ROOT, 'phone', 'src', 'main', 'module.json5'), 'utf8'),
  hspModule: readFileSync(join(ROOT, 'hostruntime', 'src', 'main', 'module.json5'), 'utf8'),
  nodeRuntime: readFileSync(join(ROOT, 'hostruntime', 'src', 'main', 'ets', 'runtime', 'NodeRuntime.ets'), 'utf8'),
});
for (const message of jitWiring) fail(message);
if (jitWiring.length === 0) {
  note('JIT: entry/tablet, runtime grant required');
}

// ── report ────────────────────────────────────────────────────────────────
console.log('store-readiness guard');
console.log(`  bundleName   ${BUNDLE_NAME}`);
console.log(`  deviceTypes  必须覆盖 ${REQUIRED_DEVICE_TYPES.join(' / ')}`);
for (const n of notes) console.log(`  note         ${n}`);
console.log('');
if (failures.length === 0) {
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`RESULT: FAIL (${failures.length})`);
for (const f of failures) console.log(`  - ${f}`);
process.exit(1);
