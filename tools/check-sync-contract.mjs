#!/usr/bin/env node
/**
 * 门禁：云同步**云侧契约**（`platform/src/main/ets/sync/SyncContract.ets`）。
 *
 * ── 为什么需要它（2026-12-09）──────────────────────────────────────────
 * 端云同步（ArkData `DISTRIBUTED_CLOUD`）要求云侧与本地**逐字一致**：
 * 容器名 = 本地库名去掉 `.db`；「本地表名称」= 本地表名；字段名/类型逐字一致；
 * `payload` 必须是 **Asset**；去重主键是 `unit_id`；**任何列都不许 NOT NULL**。
 *
 * 漂移的表现不是编译错误，而是**同步失败**：`code=3`（端云 schema 不可用）、
 * `AnalysisSchema … errCode[-1003]`（云侧数据类型名非法）、或 `-1108 Asset id is empty`
 * （资产回填失败）。这类问题只能在真机上花时间定位，所以必须在打包前拦住。
 *
 * ── 本门禁做四件事 ─────────────────────────────────────────────────────
 * 1. 解析契约：列数 / 主键 / Asset / 无 NOT NULL / 数据类型名合法 / 库名与容器名一致；
 * 2. 确认 `SyncStore` 的建表 DDL **由契约生成**（不许再手写一份）；
 * 3. 确认登录链路有**终态**（`silentSignIn` 超时 + 状态桥暴露 `loggingIn`/`loginNote`）；
 * 4. **打印可直接照抄的 AGC 云空间配置**（含本机签名证书指纹）——
 *    让"控制台里到底该填什么"不再靠记忆。
 *
 * 用法：
 *   node tools/check-sync-contract.mjs            # 校验 + 打印 AGC 配置
 *   node tools/check-sync-contract.mjs --quiet    # 只校验
 *   node tools/check-sync-contract.mjs --self-test
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CONTRACT = 'platform/src/main/ets/sync/SyncContract.ets';
const STORE = 'platform/src/main/ets/sync/SyncStore.ets';
const STATE = 'platform/src/main/ets/sync/SyncState.ets';
const ACCOUNT = 'platform/src/main/ets/system/HuaweiCloud.ets';
const ENGINE = 'platform/src/main/ets/sync/SyncEngine.ets';
const BUILD_PROFILE = 'build-profile.json5';

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/** 从契约里取一个字符串常量。 */
function constString(src, name) {
  const m = new RegExp(`${name}\\s*:\\s*string\\s*=\\s*'([^']*)'`).exec(src);
  return m === null ? null : m[1];
}

/** 从契约里取一个数字常量。 */
function constNumber(src, name) {
  const m = new RegExp(`${name}\\s*:\\s*number\\s*=\\s*(\\d+)`).exec(src);
  return m === null ? null : Number(m[1]);
}

/** 解析 `SYNC_COLUMNS` 数组里的每一列。 */
function parseColumns(src) {
  const at = src.indexOf('export const SYNC_COLUMNS');
  if (at < 0) return null;
  const end = src.indexOf('\n];', at);
  if (end < 0) return null;
  const body = src.slice(at, end);
  const cols = [];
  const re = /name:\s*'([A-Za-z0-9_]+)'\s*,\s*type:\s*SyncColumnType\.(TEXT|INTEGER|ASSET)\s*,\s*primaryKey:\s*(true|false)/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    cols.push({ name: m[1], type: m[2], primaryKey: m[3] === 'true' });
  }
  return cols;
}

/** 本机签名证书指纹（AGC 登记要用；读不到就留空，不判红）。 */
function certFingerprints() {
  try {
    const bp = read(BUILD_PROFILE);
    const m = /certpath:\s*'([^']+)'/.exec(bp);
    if (m === null) return null;
    const cer = m[1];
    if (!existsSync(cer)) return { path: cer, sha256: null, sha1: null, subject: null };
    /*
     * `.cer` 是**证书链**（根 CA → 中间 CA → 应用签名证书），`openssl x509` 只读第一张，
     * 直接取指纹会拿到根 CA —— 拿它去 AGC 登记必然对不上。必须挑出**叶子证书**
     * （非 CA、且 subject != issuer 的那张）。
     */
    const pem = readFileSync(cer, 'utf8');
    const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
    const parsed = [];
    for (const block of blocks) {
      const text = execFileSync('openssl', ['x509', '-noout', '-text'], { input: block, encoding: 'utf8' });
      const subject = /subject=\s*(.+)/.exec(
        execFileSync('openssl', ['x509', '-noout', '-subject'], { input: block, encoding: 'utf8' }))?.[1] ?? '';
      const issuer = /issuer=\s*(.+)/.exec(
        execFileSync('openssl', ['x509', '-noout', '-issuer'], { input: block, encoding: 'utf8' }))?.[1] ?? '';
      const sha256 = /Fingerprint=\s*([0-9A-F:]+)/i.exec(
        execFileSync('openssl', ['x509', '-noout', '-fingerprint', '-sha256'], { input: block, encoding: 'utf8' }))?.[1] ?? null;
      const sha1 = /Fingerprint=\s*([0-9A-F:]+)/i.exec(
        execFileSync('openssl', ['x509', '-noout', '-fingerprint', '-sha1'], { input: block, encoding: 'utf8' }))?.[1] ?? null;
      parsed.push({ subject, issuer, sha256, sha1, isCa: /CA:TRUE/i.test(text) });
    }
    /* 叶子 = 非 CA 且不是自签；退化时取链尾（惯例：根 → 中间 → 叶子） */
    const leaf = parsed.find((c) => !c.isCa && c.subject !== c.issuer)
      ?? parsed.filter((c) => !c.isCa).pop()
      ?? parsed[parsed.length - 1]
      ?? null;
    if (leaf === null || leaf === undefined) return { path: cer, sha256: null, sha1: null, subject: null, chain: parsed.length };
    return { path: cer, sha256: leaf.sha256, sha1: leaf.sha1, subject: leaf.subject, chain: parsed.length };
  } catch {
    return null;
  }
}

function judgeContract(src) {
  const out = [];
  const container = constString(src, 'SYNC_CONTAINER');
  const table = constString(src, 'SYNC_TABLE_NAME');
  const objectType = constString(src, 'SYNC_CLOUD_OBJECT_TYPE');
  const dbName = constString(src, 'SYNC_DB_NAME');
  const dbTpl = /SYNC_DB_NAME\s*:\s*string\s*=\s*`\$\{SYNC_CONTAINER\}\.db`/.test(src);
  const count = constNumber(src, 'SYNC_COLUMN_COUNT');
  const cols = parseColumns(src);

  if (container === null) out.push('[SyncContract] 读不到 SYNC_CONTAINER');
  if (table === null) out.push('[SyncContract] 读不到 SYNC_TABLE_NAME');
  if (objectType === null) out.push('[SyncContract] 读不到 SYNC_CLOUD_OBJECT_TYPE');
  if (count === null) out.push('[SyncContract] 读不到 SYNC_COLUMN_COUNT');
  if (cols === null) {
    out.push('[SyncContract] 解析不到 SYNC_COLUMNS（列定义必须写在契约里）');
    return out;
  }
  if (cols.length !== count) out.push(`[SyncContract] 列数不一致：声明 ${count}，实际解析到 ${cols.length}`);
  if (count !== 12) out.push(`[SyncContract] 契约列数应为 12，实际 ${count}`);
  /* 库名必须是「容器名 + .db」——要么写成模板、要么写成与容器名一致的字面量 */
  if (!dbTpl && dbName !== `${container}.db`) {
    out.push(`[SyncContract] 库名必须是容器名 + .db：${dbName ?? '(未按模板生成)'} vs ${container}`);
  }
  if (objectType !== null && !/^[A-Za-z0-9]+$/.test(objectType)) {
    out.push(`[SyncContract] 云侧数据类型名必须是纯字母数字：${objectType}`);
  }
  if (objectType !== null && table !== null && objectType === table) {
    out.push('[SyncContract] 云侧数据类型名不能与本地表名相同（表名含下划线，AGC 数据类型名不允许）');
  }

  const pk = cols.filter((c) => c.primaryKey);
  if (pk.length !== 1 || pk[0].name !== 'unit_id' || pk[0].type !== 'TEXT') {
    out.push('[SyncContract] 必须有且只有 1 个主键，且是 unit_id / TEXT');
  }
  const assets = cols.filter((c) => c.type === 'ASSET');
  if (assets.length !== 1 || assets[0].name !== 'payload') {
    out.push('[SyncContract] 必须有且只有 1 个 Asset 列，且名字是 payload');
  }
  const names = cols.map((c) => c.name);
  if (new Set(names).size !== names.length) out.push('[SyncContract] 列名重复');
  for (const must of ['unit_id', 'kind', 'workspace_id', 'session_id', 'version', 'sha256', 'bytes', 'updated_at', 'metadata', 'payload', 'device_id', 'uploaded_at']) {
    if (!names.includes(must)) out.push(`[SyncContract] 缺列 ${must}`);
  }

  /* 列定义由 columnDef() 统一生成，且永不输出 NOT NULL */
  const defAt = src.indexOf('function columnDef(');
  if (defAt < 0) {
    out.push('[SyncContract] 找不到 columnDef()');
  } else {
    const defBody = src.slice(defAt, defAt + 400);
    if (/NOT NULL/.test(defBody)) out.push('[SyncContract] columnDef() 输出了 NOT NULL（官方明文：端云同步不接受）');
  }
  if (!/export function contractProblems\s*\(/.test(src)) out.push('[SyncContract] 缺 contractProblems() 自检');
  if (!/export function syncTableDdl\s*\(/.test(src)) out.push('[SyncContract] 缺 syncTableDdl()');
  return out;
}

function judgeStore(src) {
  const out = [];
  if (!/from '\.\/SyncContract'/.test(src)) out.push('[SyncStore] 没有 import SyncContract');
  if (!/const ddl: string = syncTableDdl\(\)/.test(src)) {
    out.push('[SyncStore] 建表 DDL 必须由 syncTableDdl() 生成（手写一份必然与云侧漂移）');
  }
  if (/CREATE TABLE IF NOT EXISTS \$\{SYNC_TABLE\} \(\s*'unit_id/.test(src)) {
    out.push('[SyncStore] 仍残留手写的 sync_units DDL');
  }
  if (!/syncMigrationColumns\(\)/.test(src)) out.push('[SyncStore] 迁移列清单必须来自契约');
  if (!/contractProblems\(\)/.test(src)) out.push('[SyncStore] openStore 没有跑契约自检');
  return out;
}

function judgeLoginTerminal(src, stateSrc, accountSrc, engineSrc) {
  const out = [];
  /* 登录必须有超时（系统 Promise 可能永不 settle） */
  if (!/SILENT_SIGN_IN_TIMEOUT_MS/.test(accountSrc)) out.push('[HuaweiCloud] 登录没有超时上限（系统授权不落地时会永久挂死）');
  if (!/SilentSignInKind\.TIMEOUT/.test(accountSrc)) out.push('[HuaweiCloud] 缺 TIMEOUT 结果档');
  if (!/withTimeout/.test(accountSrc)) out.push('[HuaweiCloud] executeRequest 没有包超时');
  /* 状态机要有硬上限与失败原因 */
  if (!/LOGIN_HARD_LIMIT_MS/.test(engineSrc)) out.push('[SyncEngine] 登录进行中状态没有硬上限');
  if (!/static isLoggingIn\s*\(/.test(engineSrc)) out.push('[SyncEngine] 缺 isLoggingIn()');
  if (!/static noteLoginResult\s*\(/.test(engineSrc)) out.push('[SyncEngine] 缺 noteLoginResult()（失败原因没有出口）');
  /* 状态桥必须把这两个字段序列化给插件 */
  if (!/,"loggingIn":/.test(stateSrc)) out.push('[SyncState] 状态桥没有序列化 loggingIn');
  if (!/,"loginNote":/.test(stateSrc)) out.push('[SyncState] 状态桥没有序列化 loginNote');
  return out;
}

const texts = {
  [CONTRACT]: read(CONTRACT),
  [STORE]: read(STORE),
  [STATE]: read(STATE),
  [ACCOUNT]: read(ACCOUNT),
  [ENGINE]: read(ENGINE),
};

const problems = [
  ...judgeContract(texts[CONTRACT]),
  ...judgeStore(texts[STORE]),
  ...judgeLoginTerminal(texts[STORE], texts[STATE], texts[ACCOUNT], texts[ENGINE]),
];

function printAgcConfig() {
  const src = texts[CONTRACT];
  const container = constString(src, 'SYNC_CONTAINER');
  const table = constString(src, 'SYNC_TABLE_NAME');
  const objectType = constString(src, 'SYNC_CLOUD_OBJECT_TYPE');
  const cols = parseColumns(src) ?? [];
  let bundle = '';
  try {
    bundle = /"bundleName"\s*:\s*"([^"]+)"/.exec(read('AppScope/app.json5'))?.[1] ?? '';
  } catch { /* 读不到就留空 */ }

  console.log('\n──────── AGC 云空间（端云同步）配置：照抄即可 ────────');
  console.log(`包名（bundleName）      ：${bundle || '(读不到 AppScope/app.json5)'}`);
  console.log(`容器名                  ：${container}`);
  console.log(`数据类型名（纯字母数字）  ：${objectType}`);
  console.log(`「本地表名称」           ：${table}`);
  console.log(`端侧去重主键            ：unit_id`);
  console.log(`字段数                  ：${cols.length}（全部可选，**任何字段都不要勾 NOT NULL**）`);
  console.log('\n字段名              云侧类型    说明');
  for (const c of cols) {
    const type = c.type === 'ASSET' ? 'Asset' : c.type;
    console.log(`  ${c.name.padEnd(18)}${type.padEnd(11)}${c.primaryKey ? '主键；' : ''}${c.type === 'ASSET' ? '资产列；Asset.size 必须是字节数字符串' : ''}`);
  }
  console.log('\n建表后必须：**实施变更到生产环境**；云侧 schema 有 24 小时缓存，');
  console.log('改完请在设备上退出并重新登录华为账号再复测。');

  const cert = certFingerprints();
  if (cert !== null) {
    console.log('\n──────── 本机**应用签名证书**（AGC 登记签名指纹用）────────');
    console.log(`证书文件：${cert.path}${cert.chain ? `（链上 ${cert.chain} 张，已取叶子证书）` : ''}`);
    if (cert.subject !== null) console.log(`主体    ：${cert.subject}`);
    if (cert.sha256 !== null) console.log(`SHA-256 ：${cert.sha256}`);
    if (cert.sha1 !== null) console.log(`SHA-1   ：${cert.sha1}`);
    if (cert.sha256 === null) console.log('（openssl 读不到该证书，指纹请自行用 keytool/openssl 取）');
    console.log('注意：必须登记**叶子证书**指纹；登记根 CA 会一直鉴权失败。');
  }
  console.log('────────────────────────────────────────────────────────\n');
}

if (process.argv.includes('--self-test')) {
  console.log('--self-test：变异体必须判红 --');
  let ok = problems.length === 0;
  console.log(`  基线：${problems.length} 处问题（应为 0）`);
  for (const p of problems) console.log(`     · ${p}`);
  const arms = [
    ['契约把 payload 降级成 TEXT', CONTRACT, (s) => s.replace("name: 'payload', type: SyncColumnType.ASSET", "name: 'payload', type: SyncColumnType.TEXT")],
    ['契约删掉 uploaded_at 列', CONTRACT, (s) => s.replace(/name: 'uploaded_at'[\s\S]{0,120}?\n\s*\}/, '}')],
    ['契约把主键挪到 kind', CONTRACT, (s) => s.replace("name: 'unit_id', type: SyncColumnType.TEXT, primaryKey: true", "name: 'unit_id', type: SyncColumnType.TEXT, primaryKey: false").replace("name: 'kind', type: SyncColumnType.TEXT, primaryKey: false", "name: 'kind', type: SyncColumnType.TEXT, primaryKey: true")],
    ['契约给列加 NOT NULL', CONTRACT, (s) => s.replace("return `${c.name} ${c.type}${c.primaryKey ? ' PRIMARY KEY' : ''}`;", "return `${c.name} ${c.type} NOT NULL`;")],
    ['契约数据类型名带下划线', CONTRACT, (s) => s.replace("SYNC_CLOUD_OBJECT_TYPE: string = 'dshmsyncunits'", "SYNC_CLOUD_OBJECT_TYPE: string = 'dshm_sync_units'")],
    ['契约列数改成 11（与实际不符）', CONTRACT, (s) => s.replace('SYNC_COLUMN_COUNT: number = 12', 'SYNC_COLUMN_COUNT: number = 11')],
    ['SyncStore 退回手写 DDL', STORE, (s) => s.replace('const ddl: string = syncTableDdl();', "const ddl: string = `CREATE TABLE IF NOT EXISTS ${SYNC_TABLE} (' + 'unit_id TEXT PRIMARY KEY)';")],
    ['SyncStore 不再跑契约自检', STORE, (s) => s.replace('const problems: string[] = contractProblems();', 'const problems: string[] = [];')],
    ['登录去掉超时', ACCOUNT, (s) => s.replace('export const SILENT_SIGN_IN_TIMEOUT_MS: number = 30000;', 'export const SILENT_SIGN_IN_TIMEOUT_MS: number = 0;').replace('const limit: number = timeoutMs > 0 ? timeoutMs : SILENT_SIGN_IN_TIMEOUT_MS;', 'const limit: number = 3600000;')],
    ['状态桥不再给 loginNote', STATE, (s) => s.replace('+ `,"loginNote":${JSON.stringify(SyncEngine.loginFailureNote())}`', '+ ``')],
    ['SyncEngine 去掉登录硬上限', ENGINE, (s) => s.replace('const LOGIN_HARD_LIMIT_MS: number = 45000;', 'const LOGIN_HARD_LIMIT_MS: number = Number.MAX_SAFE_INTEGER;')],
  ];
  for (const [label, rel, mutate] of arms) {
    const mutated = mutate(texts[rel]);
    const reds = mutated === texts[rel] ? [] : (
      rel === CONTRACT ? judgeContract(mutated)
        : rel === STORE ? judgeStore(mutated)
          : judgeLoginTerminal(texts[STORE], mutated, texts[ACCOUNT], texts[ENGINE])
    );
    const red = reds.length > 0;
    if (!red) ok = false;
    console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ ${mutated === texts[rel] ? '变异未生效' : `判红（${reds.length} 处）`}`);
  }
  console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败（门禁没牙）。');
  process.exit(ok ? 0 : 3);
}

if (problems.length > 0) {
  console.error(`❌ 云侧契约/登录终态被破坏（${problems.length} 处）：`);
  for (const p of problems) console.error(`   · ${p}`);
  process.exit(1);
}
console.log('✅ 通过：12 列契约自洽、DDL 由契约生成、登录有终态（超时 + 失败原因）。');
if (!process.argv.includes('--quiet')) {
  printAgcConfig();
}
process.exit(0);
