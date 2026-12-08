/**
 * 构建产物增量复用（2026-12-02）
 *
 * 背景（用户裁决）：build 目录是**可复用缓存**，不是用户数据。
 *   旧逻辑每次构建都无条件 rmSync 全部 build 目录（约 3.3G），
 *   且 safe-delete shim 默认把 rmSync 转成"移入回收站"，反复构建把磁盘塞满。
 *
 * 新策略（默认零删除）：
 *   1. 计算"构建身份" = bundle|product|buildMode|core。身份不变 ⇒ 完全不删，
 *      让 hvigor/devecocli 走增量构建（oh_modules/.cxx/.hvigor/build 全保留）。
 *   2. 身份变化（如 dshclient ↔ dshmbeta 切换）⇒ 只清**编译输出** build 目录，
 *      保留 oh_modules/.cxx/.hvigor 这些与身份无关的耗时缓存；并写新指纹。
 *   3. 显式 --clean ⇒ 全部清（含 .cxx/oh_modules/.hvigor），作为诡异构建逃生舱。
 *   4. 所有删除都经 hardRemove()，注入 CODEBUDDY_SAFE_DELETE_EXCLUDED_PATHS，
 *      确保真正删除、绝不进回收站。
 *
 * 产物正确性由各脚本的 validateApp/verify-app 门禁兜底；增量构建若串味会被判红。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const EXCLUDED_KEY = 'CODEBUDDY_SAFE_DELETE_EXCLUDED_PATHS';
const IDENTITY_FILE = '.dshm-build-identity';

const MODULES = [
  'entry', 'tablet', 'phone', 'hostruntime', 'dshcompat',
  'connection', 'appstate', 'platform',
];

/** 与构建身份无关、可长期复用的增量缓存：永不自动删除。 */
export function persistentCacheTargets(root) {
  return [
    join(root, '.hvigor'), join(root, '.cxx'),
    ...MODULES.flatMap((m) => [join(root, m, '.cxx'), join(root, m, 'oh_modules')]),
  ];
}

/** 编译输出：身份变化时清理，防止上一身份的包名/签名/权限残留串味。 */
export function compiledOutputTargets(root) {
  return [join(root, 'build'), ...MODULES.map((m) => join(root, m, 'build'))];
}

/**
 * 构建期交给 hvigor 子进程的 safe-delete 排除名单。
 * 【2026-12-02 增量构建撞阈值坑】身份不变走增量时，hvigor 自己要删 loader_output/
 * 下 50+ 个陈旧中间文件，触发 safe-delete 的 SAFE_DELETE_BULK_CONFIRM_REQUIRED
 * （threshold=50），后台任务无法弹确认 ⇒ CompileArkTS 00308018 构建失败。
 * 把这些编译输出目录加入排除名单 ⇒ hvigor 删自己的中间产物走真删、不计数、
 * 不进回收站。这与"全清"无关：build 目录仍被复用，只是允许 hvigor 清理过期中间文件。
 */
export function buildExcludedPaths(root) {
  return compiledOutputTargets(root);
}

/**
 * 把排除名单并入传给子进程的环境变量（保留调用方已有的排除项）。返回新 env 对象。
 *
 * 【关键】safe-delete shim 的 checkBulkDeleteGuard 在 tryTrash 最前面无条件执行，
 * 而 isUserExcludedPath 只决定"跳不跳回收站"，在 bulk guard 之后 —— 所以排除名单
 * 绕不过"每 turn 50 次"的批量阈值。hvigor 增量清理 loader_output 时一次删 50+ 文件
 * 必撞 SAFE_DELETE_BULK_CONFIRM_REQUIRED（后台无法弹确认 ⇒ 构建失败）。
 * 父子进程均保留批量删除确认上下文。达到阈值必须按正常流程确认。
 */
export function withBuildExclusions(env, root) {
  const key = EXCLUDED_KEY;
  let list;
  try { list = JSON.parse(env[key] || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const merged = [...new Set([...list, ...buildExcludedPaths(root)])];
  return { ...env, [key]: JSON.stringify(merged) };
}

/**
 * 仅临时配置缓存目录的回收站策略；删除计数、确认与拒绝语义不变。
 */
function withExcluded(paths, fn) {
  const prevExcluded = process.env[EXCLUDED_KEY];
  let list;
  try { list = JSON.parse(prevExcluded || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  process.env[EXCLUDED_KEY] = JSON.stringify([...new Set([...list, ...paths])]);
  try { return fn(); } finally {
    if (prevExcluded === undefined) delete process.env[EXCLUDED_KEY];
    else process.env[EXCLUDED_KEY] = prevExcluded;
  }
}

/**
 * 真正删除（绕开 safe-delete shim 的"移入回收站"语义）。
 * 构建中间产物不是用户文件：必须真删，否则每次构建往回收站堆几百 MB。
 */
export function hardRemove(target) {
  if (!existsSync(target)) return false;
  withExcluded([target], () => rmSync(target, { recursive: true, force: true, maxRetries: 3 }));
  return true;
}

export function readBuildIdentity(root) {
  try { return readFileSync(join(root, 'build', IDENTITY_FILE), 'utf8').trim(); }
  catch { return null; }
}

function writeBuildIdentity(root, identity) {
  const buildDir = join(root, 'build');
  mkdirSync(buildDir, { recursive: true });
  writeFileSync(join(buildDir, IDENTITY_FILE), `${identity}\n`, 'utf8');
}

/**
 * 构建前准备缓存。返回 { cleaned, reused, identity, reason }。
 * @param {object} o
 * @param {string} o.root          仓库根
 * @param {string} o.identity      构建身份指纹
 * @param {boolean} [o.forceClean] 显式 --clean：全清（含持久缓存）
 * @param {boolean} [o.skipClean]  显式 --skip-clean：强制复用（身份变化也不清，旧参数兼容）
 */
export function prepareBuildCache({ root, identity, forceClean = false, skipClean = false, log = console.log }) {
  const previous = readBuildIdentity(root);
  if (!forceClean && (skipClean || previous === identity)) {
    const reason = skipClean && previous !== identity ? 'force-reuse(--skip-clean)' : 'identity-unchanged';
    log(`[build-cache] ${reason} → 复用全部 build 缓存（零删除，增量构建）`);
    return { cleaned: false, reused: true, identity, reason };
  }

  const reason = forceClean ? 'force-clean' : `identity-changed(${previous || 'none'}→${identity})`;
  const targets = forceClean
    ? [...compiledOutputTargets(root), ...persistentCacheTargets(root)]
    : compiledOutputTargets(root);
  let removed = 0;
  withExcluded(targets, () => {
    for (const target of targets) {
      if (!existsSync(target)) continue;
      rmSync(target, { recursive: true, force: true, maxRetries: 3 });
      removed += 1;
    }
  });
  writeBuildIdentity(root, identity);
  log(`[build-cache] ${reason} → 清理 ${removed} 个目录${forceClean ? '（含持久缓存）' : '（仅编译输出，oh_modules/.cxx/.hvigor 保留）'}`);
  return { cleaned: true, reused: false, identity, reason, removed };
}
