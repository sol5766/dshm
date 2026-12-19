// Swaps the app identity to a QA bundle so a debug build can be installed
// over that QA package on this machine. Run restore.mjs afterwards.
//
// R63-1: the QA bundle is NEVER hardcoded or defaulted. The caller must pass
// an explicit, unique QA bundle via env DSHM_QA_BUNDLE=<name> or CLI
// `--bundle <name>`. Missing / empty / malformed bundles and the shipping
// bundle are rejected before any file is written. An existing unrecovered
// backup is never overwritten: run restore.mjs first.
//
// The signing block must live in qa-signing.json (see README.md); it is
// machine specific and deliberately not committed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BACKUP = path.join(HERE, 'backup');
const MANIFEST = path.join(BACKUP, 'manifest.json');
const SIGNING = process.env.QA_SIGNING ?? path.join(HERE, 'qa-signing.json');
/*
 * R22-4：除 AppScope / build-profile / entry profile 外，phone 与 tablet 的
 * agent_config.json / shortcuts_config.json 也内嵌 bundleName（智能体卡片与
 * 桌面快捷方式目标）。QA 包下若漏改，卡片/快捷方式仍指向未安装的正式包名。
 * 只扩 profile JSON，不改应用源码/模块清单；restore.mjs 按 manifest 自动回滚。
 */
const FILES = ['AppScope/app.json5', 'build-profile.json5',
  'entry/src/main/resources/base/profile/agent_config.json',
  'entry/src/main/resources/base/profile/shortcuts_config.json',
  'phone/src/main/resources/base/profile/agent_config.json',
  'phone/src/main/resources/base/profile/shortcuts_config.json',
  'tablet/src/main/resources/base/profile/agent_config.json',
  'tablet/src/main/resources/base/profile/shortcuts_config.json'];
const FROM = 'com.dshm.dshclient';
const BUNDLE_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const MAX_BUNDLE_LENGTH = 127;
const KEYS = ['certpath', 'keyPassword', 'profile', 'storeFile', 'storePassword'];
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

function fail(message) {
  console.error('apply.mjs: ' + message);
  process.exit(1);
}

function parseCliBundle(argv) {
  let value;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--bundle') {
      if (i + 1 >= argv.length) {
        fail('--bundle 需要跟随一个 QA bundleName（用法：DSHM_QA_BUNDLE=<bundle> node tools/qa-identity/apply.mjs 或 --bundle <bundle>）');
      }
      i += 1;
      value = argv[i];
    } else if (arg.startsWith('--bundle=')) {
      value = arg.slice('--bundle='.length);
    } else {
      fail('未知参数 ' + JSON.stringify(arg) + '（用法：DSHM_QA_BUNDLE=<bundle> node tools/qa-identity/apply.mjs 或 --bundle <bundle>）');
    }
  }
  return value;
}

function resolveBundle(argv, env) {
  const cliRaw = parseCliBundle(argv);
  const envRaw = env.DSHM_QA_BUNDLE;
  const candidates = [];
  if (envRaw !== undefined) {
    if (envRaw.trim() === '') {
      fail('环境变量 DSHM_QA_BUNDLE 为空：请显式给出一个专用于本次 QA 的唯一 bundleName（不能留空，也不会使用任何默认包名）');
    }
    candidates.push(['DSHM_QA_BUNDLE', envRaw]);
  }
  if (cliRaw !== undefined) {
    if (cliRaw.trim() === '') {
      fail('--bundle 为空：请显式给出一个专用于本次 QA 的唯一 bundleName（不能留空，也不会使用任何默认包名）');
    }
    candidates.push(['--bundle', cliRaw]);
  }
  if (candidates.length === 0) {
    fail('缺少 QA bundleName：R63-1 起不再默认使用任何验证包，请显式设置 DSHM_QA_BUNDLE=<bundle> 或传 --bundle <bundle>；并先确认该 bundle 不属于用户其它验证包');
  }
  if (candidates.length === 2 && candidates[0][1] !== candidates[1][1]) {
    fail('DSHM_QA_BUNDLE 与 --bundle 不一致：' + JSON.stringify(candidates[0][1]) + ' vs ' + JSON.stringify(candidates[1][1]));
  }
  const [source, bundle] = candidates[0];
  if (bundle.length > MAX_BUNDLE_LENGTH) {
    fail('非法 QA bundle（超过 ' + MAX_BUNDLE_LENGTH + ' 字符）: ' + JSON.stringify(bundle));
  }
  if (!BUNDLE_RE.test(bundle)) {
    fail('非法 QA bundle 格式（来自 ' + source + '）: ' + JSON.stringify(bundle) + '；要求至少两段、每段以字母开头、仅含字母/数字/下划线，并以点分隔，例如 com.example.qa');
  }
  if (bundle === FROM) {
    fail('QA bundle 不能等于正式包名 ' + FROM + '（shipping bundle 禁止用于 QA 身份替换）');
  }
  return { source, bundle };
}

const { bundle: TO } = resolveBundle(process.argv.slice(2), process.env);

// R63-1: never delete or overwrite an existing backup/manifest. If a previous
// apply has not been restored, stop and let the caller run restore.mjs.
if (fs.existsSync(BACKUP) || fs.existsSync(MANIFEST)) {
  fail('检测到已有未恢复的备份 ' + path.relative(ROOT, BACKUP) + '（上次 apply 之后尚未 restore）：拒绝覆盖旧备份，也不写任何文件；请先运行 node tools/qa-identity/restore.mjs 完成恢复，再重新 apply');
}

// Read and validate everything (signing config, all target files, signing
// patch) BEFORE the first write so any validation error leaves the tree clean.
let signing;
try {
  signing = JSON.parse(fs.readFileSync(SIGNING, 'utf8'));
} catch (err) {
  fail('读取签名配置失败 (' + SIGNING + '): ' + err.message + '（未写任何文件；请先按 README 准备 qa-signing.json）');
}
if (signing === null || typeof signing !== 'object' || Array.isArray(signing)) {
  fail('签名配置必须是 JSON 对象: ' + SIGNING + '（未写任何文件）');
}

const staged = [];
for (const rel of FILES) {
  const src = path.join(ROOT, rel);
  let original;
  try {
    original = fs.readFileSync(src, 'utf8');
  } catch (err) {
    fail('读取失败 ' + rel + ': ' + err.message + '（未写任何文件）');
  }
  const patched = original.includes(FROM) ? original.split(FROM).join(TO) : original;
  const backupTarget = path.join(BACKUP, rel.replace(/[\\/]/g, '__'));
  staged.push({ rel, src, original, patched, backupTarget, backupRel: path.relative(ROOT, backupTarget), sha: sha(original) });
}

const profileRow = staged.find((row) => row.rel === 'build-profile.json5');
let profileText = profileRow.patched;
for (const key of KEYS) {
  const value = signing[key];
  if (typeof value !== 'string') { continue; }
  const re = new RegExp('(' + key + "\\s*:\\s*)'[^']*'", 'g');
  if ((profileText.match(re) ?? []).length < 1) {
    fail('signing key missing: ' + key + '（未写任何文件）');
  }
  profileText = profileText.replace(re, (whole, head) => head + "'" + value + "'");
}

try {
  fs.mkdirSync(BACKUP, { recursive: true });
  for (const row of staged) {
    fs.writeFileSync(row.backupTarget, row.original);
  }
  const manifest = staged.map((row) => ({ rel: row.rel, backup: row.backupRel, sha: row.sha }));
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  for (const row of staged) {
    const next = row.rel === 'build-profile.json5' ? profileText : row.patched;
    if (next !== row.original) { fs.writeFileSync(row.src, next); }
  }
} catch (err) {
  // Best-effort rollback: BACKUP did not exist before this run.
  for (const row of staged) {
    try { fs.writeFileSync(row.src, row.original); } catch { /* ignore */ }
  }
  try { fs.rmSync(BACKUP, { recursive: true, force: true }); } catch { /* ignore */ }
  fail('写入失败，已尝试回滚: ' + err.message);
}
console.log(JSON.stringify({ ok: true, bundle: TO, patched: staged.map((row) => row.rel) }));