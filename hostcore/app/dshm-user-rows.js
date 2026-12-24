'use strict';
/*
 * dshm-user-rows.js —— 用户插件行的「装得上才拼」守卫 + 启动失败自愈
 * （D27 真机死锁事故，2026-09-23，批次备注十一）
 *
 * 【事故回放】web UI 装了 dshmarket 后，用户行被 composeUserRows 每次启动拼进
 * cordis.patch.yml；而设备上 node_modules/dshmarket/lib/index.js 缺失（PC 同代码
 * 同 tarball 复现落位完整，设备侧缺失原因未明）⇒ dsh loader import 抛错 ⇒
 * BOOT_ERR：Host fatal、无 HTTP、python 桥也没了；files/dsh/home 是 700，
 * hdc 不可写 ⇒ 没有任何外部恢复通道，只能重装 HAP 自救。
 *
 * 【两层防线】
 *   1. 预检（prefilterUserRows / composeUserRows）：拼行前逐条验证
 *      node_modules/<id>/package.json 存在且入口文件在。坏行不拼、diag 留取证
 *      （diag 落 dshm-host.log，append 跨重启保留；log 落 node-output.log，
 *      每次启动截断——取证必须走 diag）。行本身不删：仍在
 *      .dshm-plugin-rows.yml 里，包修好（重装）后下次启动自动恢复。
 *   2. 自愈（writeBootFailMarker / quarantineAfterBootFailure）：fail() 时往
 *      $DSH_HOME 写启动失败标记；下次启动先保留所有用户配置与依赖清单，
 *      只按失败类别定位坏包并由逐行预检跳过坏引用。源文件不改名、不清空，
 *      避免一次无关启动故障让插件列表归零；坏行和坏包仍由既有预检留痕。
 *
 * 【入口判据为什么是"exports 优先，候选任一缺失即判坏"】
 *   · Node 语义：package.json 有 exports 时 require/import 都走 exports，
 *     main 被忽略；无 exports 才看 main（默认 index.js）。事故里的
 *     dshmarket 两者同指 lib/index.js，判据与 Node 语义一致。
 *   · 「任一候选缺失即判坏」是防崩优先：极端包（main 与 exports 指向不同
 *     文件且只有一个存在）无法确定 cordis loader 用哪个，两个都在才放行。
 *     误杀的代价是插件不加载（diag 有日志、用户可感知），漏放的代价是
 *     整个应用死锁——两害相权取其轻。
 */

const fs = require('node:fs');
const { checkOverlayText } = require('./dshm-yaml-guard.cjs');
const path = require('node:path');

const USER_ROWS_FILENAME = '.dshm-plugin-rows.yml';

/**
 * 把改名前（HDSH 时代）的状态文件改名为新名。
 *
 * 【为什么需要】2026-09-27 做了 HDSH → DSHM 全局改名，端侧若干**状态文件**
 * 随之改名（`.hdsm-plugin-rows.yml` 这类）。但这些文件躺在用户数据目录里，
 * 改名后新代码只读新名 ⇒ **升级安装的老用户**会读不到自己的插件启停设置，
 * 表现为"设置被重置"。本机实测未发生（那台设备改名前后一直在用，
 * 宿主首次读不到新名时新建了），但"改名后升级"这条路径**未经验证**，
 * 所以做一次防御性迁移：新名不存在、旧名存在 ⇒ rename。
 *
 * 【为什么用 rename 而不是复制】同目录同一文件系统，rename 是原子的；
 * 且旧名留着会让"下次启动又读到旧名"的困惑长期存在。
 *
 * 【为什么静默容错】迁移失败不该阻断启动：读不到新名时的既有行为
 * （视为"没有用户行"）仍然成立，不会比迁移前更糟。
 *
 * @param dir profile 目录
 * @param newName 新文件名
 * @returns 是否发生了迁移
 */
function migrateLegacyRowsName(dir, newName) {
  const legacy = newName.replace('.dshm-', '.hdsh-');
  if (legacy === newName) return false;
  const next = path.join(dir, newName);
  const prev = path.join(dir, legacy);
  try {
    if (fs.existsSync(next) || !fs.existsSync(prev)) return false;
    fs.renameSync(prev, next);
    return true;
  } catch (e) {
    return false;
  }
}

const USER_ROWS_BEGIN = '# >>> dshm-user-rows（端侧「插件」页写入，勿手工编辑）';
const USER_ROWS_END = '# <<< dshm-user-rows';

/**
 * 市场配置托管块（P0，2026-09-26）。
 *
 * 【为什么要有这个通道】`dsh-skin-market` 解析 profile 的顺序是
 * `config.profile → argv(--profile) → 'web'`，而本应用内嵌启动的 argv **不带
 * --profile**（真机 `/proc/<pid>/cmdline` 实证），于是它以 **`web`** 操作
 * （`GET /dsh-skin-market/logs` 自报 `profile: web`）——但它实际跑在 `ondevice`
 * profile 里，读写的 `cordis.patch.yml`/`node_modules` 全是 ondevice 的。
 * 后果就是装完读不到 manifest、行写进了另一个 profile。
 *
 * 【为什么必须放托管文件而不是直接写进 seed patch】profile 的
 * `cordis.patch.yml` **每次启动都被种子覆盖**（`ensureProfile` 把 core 树里的
 * profiles/<name>/cordis.patch.yml 复制到 HOME），只有 `.dshm-*` 这类种子没有的
 * 文件能跨重启存活。因此市场配置走这里，再由 composeUserRows 拼进 patch。
 *
 * 【为什么必须先确认包已安装】该行为是**引用第三方包**的 patch 行：包不在
 * `node_modules` 时留着它就是"坏引用"，profile 直接起不来（与用户行同一个坑）。
 * 所以只在 `node_modules/dsh-skin-market` 存在时才写，包一没就清掉。
 */
const MARKET_ROWS_FILENAME = '.dshm-market-rows.yml';
/** 市场包名（同时是 patch 行的 id）。 */
const SKIN_MARKET_PACKAGE = 'dsh-skin-market';
const BOOT_FAIL_MARKER = '.dshm-boot-failed';

/**
 * 平台守卫行的 id（成对出现，必须一起处理）。
 *
 * 【为什么要有这个名单】`dsh-experimental-terminal-bundle` 的 `cordis.patch.yml` 里原来有
 * 一对**同名**守卫行：`optional-terminal-bash` / `optional-terminal-pwsh`，两行 `name` 都是
 * `@deepseek-ai/dsh-terminal-bash`，靠上游的 `disabled: !!js process.platform === 'win32'`
 * （鸿蒙 ⇒ false，启用）/ `disabled: !!js process.platform !== 'win32'`（鸿蒙 ⇒ true，禁用）
 * 这对**平台表达式**二选一。
 *
 * 【D52（2026-10-13）已从根上摘掉 pwsh】端侧 profile 种子
 * （`hostcore/profile/ondevice/cordis.patch.yml`）现在把该 group 的 `config` **整组覆盖成
 * 「registry / bash / tool-terminal 三条」** ⇒ 合成后的挂载树里**根本不存在**
 * `optional-terminal-pwsh` 这个 id，开关不再出现（点不到自然炸不了）。详见种子文件里
 * `- id: optional-persistent-terminals` 上方的注释。
 *
 * 【那这份名单还兜什么】兜"种子之外仍会被写进 patch 的字面量行"两类：
 *   ① 设备上**现存的旧 cordis.patch.yml**：上一版种子里还留着
 *      `- id: optional-terminal-pwsh / disabled: true` 这行；新种子已无此 key，而 carry
 *      阶段会"保种子没有的顶层 id" ⇒ 不拦就会被原样捞回来，重新变成一条可点开关；
 *   ② 用户层/市场**后来写下的字面量行**：插件市场 `patch.ts` 的 enableRow/disableRow、
 *      设置→插件的 writePluginEnabled 写的是 `disabled: false|true`，而 `applyEntryPatches`
 *      对非 insert 行走 `target[key] = value`（**整行覆盖**）⇒ 写过一次就把 `!!js` 压成字面量
 *      ⇒ pwsh 行被强行启用 ⇒ 与 bash 行撞同一个 "shell" backend ⇒
 *      `@deepseek-ai/dsh-terminal` 的 `registerBackend()` 报 `DUPLICATE_BACKEND` ⇒ fiber failed。
 *
 * 两个 id 一律在 carry/prefilter 阶段丢弃 ⇒ 下轮启动只剩种子（组覆盖）的权威取值。
 * `optional-terminal-bash` 也留在名单里：它是同一对守卫的另一半，用户层若对它写死
 * `disabled: true` 会与种子"显式启用"打架，一并丢弃最省事。
 *
 * 【PC 档零影响】PC 档 `disabled: !!js` 求值结果与名单里的字面量本就一致（win32 ⇒
 * bash 禁用 / pwsh 启用），丢弃用户层同名行不影响任何既有行为。
 */
const PLATFORM_GUARD_ROWS = new Set(['optional-terminal-pwsh', 'optional-terminal-bash']);

function splitTopLevelPatchEntries(text) {
  const result = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (/^-\s/.test(line)) {
      if (current !== null) result.push(current.join('\n').replace(/\s+$/, ''));
      current = [line];
    } else if (current !== null) current.push(line);
  }
  if (current !== null) result.push(current.join('\n').replace(/\s+$/, ''));
  return result;
}

function patchEntryId(entry) {
  const match = /^-\s+id:\s*(.+)$/m.exec(entry);
  return match === null ? '' : match[1].trim().replace(/^['"]|['"]$/g, '');
}

function patchEntryKey(entry) {
  const match = /^-\s*id:\s*(.+)$/m.exec(entry) || /^-\s*name:\s*(.+)$/m.exec(entry);
  return match === null ? '' : match[1].trim().replace(/^['"]|['"]$/g, '');
}

function resolveUserRowsYaml(io, log) {
  const supplied = (io || {}).yaml;
  if (supplied) return supplied;
  try {
    const coreDir = process.env.DSHM_CORE_DIR || __dirname;
    return require(require.resolve('yaml', { paths: [coreDir] }));
  } catch (error) {
    if (typeof log === 'function') log('用户插件配置恢复：YAML 解析器不可用');
    return null;
  }
}

/**
 * 解析包的入口候选（相对包根的路径，不带 ./ 前缀，已去重）。
 * exports 优先（Node 语义），无 exports 回退 main（默认 index.js）。
 *
 * 【2026-09-26 修复 P0-1】`exports` 存在但**没有根候选**时返回空数组，而不是回退
 * `index.js`。
 *
 * 为什么：`@codemirror/legacy-modes@6.5.4` 是**子路径专用包**，`exports` 只有
 * `"./mode/*"` 与 `"./package.json"`，既没有 `"."` 也没有 `main`（npm 语义下它就是
 * 这样，合法且完整）。旧代码在"有 exports 但取不到根候选"时回退 `index.js`，于是把
 * 这个完好依赖判成"入口文件缺失：…/index.js" ⇒ dsh-better-sidebar 整单安装被回滚
 * （真机实证：拉取该 tgz 315 文件、根目录确实只有 mode/*.cjs 与 package.json）。
 * 空数组的语义是"本包按设计没有根入口"——由 userRowLoadable 据此放行。
 */
function entryCandidates(pkg) {
  const out = [];
  const push = (rel) => {
    if (typeof rel !== 'string' || rel.length === 0) {
      return;
    }
    const norm = rel.startsWith('./') ? rel.slice(2) : rel;
    if (!out.includes(norm)) {
      out.push(norm);
    }
  };
  const exp = pkg.exports;
  if (typeof exp === 'string') {
    push(exp);
    /*
     * 【为什么这里必须 return（2026-09-26 门禁转红暴露）】`exports` 是**字符串**时，
     * 它自己就是根入口，Node 语义下 `main` 被完全忽略。原实现 push 完不返回，
     * 会继续落到下面的 main 分支——没有 main 时再落到 `else push('index.js')`。
     * 于是 `{exports:'./b.js'}` 得到 `['b.js','index.js']`：凭空多出一个候选。
     *
     * 【为什么多一个候选有害】`userRowLoadable` 的口径是"任一候选可解析即通过"，
     * 多出的 `index.js` 貌似更宽松；但 `sanitizeDependencies` 的 bundle 判据是
     * "所有候选都必须存在"，同一个数组在那里会**误杀**合法包
     * （`b.js` 在、`index.js` 不在 ⇒ 报"入口文件缺失"）。两处判据本就该看到同一个
     * 语义正确的候选集，而不是各自猜。也正因如此，脚本分支与下面的对象分支必须
     * 一致地"取到根候选就返回"——对象分支早就有 return，只有字符串分支漏了。
     */
    return out;
  } else if (exp !== null && typeof exp === 'object' && !Array.isArray(exp)) {
    const dot = exp['.'];
    if (typeof dot === 'string') {
      push(dot);
    } else if (dot !== null && typeof dot === 'object' && !Array.isArray(dot)) {
      // 一层条件（node/import/require/default）+ 再容一层嵌套
      // （{ require: { default: './x.js' } } 是常见写法）
      for (const key of ['node', 'node-addons', 'import', 'require', 'default']) {
        const v = dot[key];
        if (typeof v === 'string') {
          push(v);
        } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
          for (const sub of ['node', 'import', 'require', 'default']) {
            if (typeof v[sub] === 'string') {
              push(v[sub]);
            }
          }
        }
      }
    }
    // exports 存在但无根候选（子路径专用包）⇒ 空数组，不掺 main/index.js。
    return out;
  }
  if (typeof pkg.main === 'string' && pkg.main.length > 0) {
    push(pkg.main);
  } else if (typeof pkg.types === 'string' && pkg.types.length > 0) {
    /*
     * 纯类型包（@types/*）：**按设计没有运行期根入口**，放行。
     *
     * 【报告 9 缺陷 3：误杀导致整单回滚】@types/trusted-types@2.0.7 的 manifest 是
     *   "main": "" + "types": "index.d.ts"
     * 磁盘上只有 index.d.ts。原实现走 else 分支 push('index.js') ⇒ 必然不存在
     * ⇒ 判"半残" ⇒ 整个安装事务回滚（.dsh-market/log.ndjson 记 exit=1）。
     *
     * 【语义与既有约定一致】`entryCandidates` 对"子路径专用包"（exports 存在但
     * 无根候选）本来就返回空数组，由 `userRowLoadable` 见空候选即放行。
     * 这里对纯类型包沿用同一套语义。
     *
     * 【typings 是 types 的历史别名】老包用 typings，一并认。
     */
    return out;
  } else if (typeof pkg.typings === 'string' && pkg.typings.length > 0) {
    return out;
  } else {
    /*
     * CLI wrapper / 平台二进制包不一定是可 require 的 JS 包：
     *   · @openai/codex 只有 `bin/codex.js`，没有 main/exports；
     *   · @openai/codex-linux-arm64 只有 vendor/ 下 ELF，通过 os/cpu 限制平台。
     * 旧逻辑在两者上都回退 index.js，导致完整包被判“入口文件缺失”。
     */
    if (typeof pkg.bin === 'string' && pkg.bin.length > 0) {
      push(pkg.bin);
      return out;
    }
    if (pkg.bin !== null && typeof pkg.bin === 'object' && !Array.isArray(pkg.bin)) {
      for (const value of Object.values(pkg.bin)) {
        if (typeof value === 'string' && value.length > 0) {
          push(value);
        }
      }
      if (out.length > 0) {
        return out;
      }
    }
    if (Array.isArray(pkg.os) || Array.isArray(pkg.cpu)) {
      return out; // 平台资产包：按设计可能没有 JS 根入口
    }
    push('index.js');
  }
  return out;
}

/**
 * 检查一个包是否至少有一条可加载的、显式公开的运行时子路径。
 * 只看 exports 中不含通配符的 `./subpath` 键；`types` 不算运行时入口，
 * `./*` 不展开、不扫描包目录。exports target 必须是包内真实文件，且 realpath
 * 也必须留在包内，防止用越界 target 或 symlink 伪造可加载状态。
 */
function hasLoadableExactExportSubpath(pkgDir, pkg) {
  const exportsMap = pkg !== null && typeof pkg === 'object' && !Array.isArray(pkg) ? pkg.exports : undefined;
  if (exportsMap === null || typeof exportsMap !== 'object' || Array.isArray(exportsMap)) return false;
  const hasEncodedPathControl = (value) => /%(?:2e|2f|5c)/i.test(value);
  const collectRuntimeTargets = (value, out) => {
    if (typeof value === 'string') {
      out.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) collectRuntimeTargets(item, out);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    // Node 的常用运行时条件；不把 types 或任意自定义条件当作当前可加载入口。
    for (const condition of ['node', 'node-addons', 'import', 'require', 'default']) {
      if (Object.prototype.hasOwnProperty.call(value, condition)) {
        collectRuntimeTargets(value[condition], out);
      }
    }
  };
  for (const key of Object.keys(exportsMap)) {
    if (key === '.' || key === './package.json' || !key.startsWith('./') || key.includes('*')
      || key.includes('\\') || key.includes('\0') || hasEncodedPathControl(key)) continue;
    const keyParts = key.slice(2).split('/');
    if (keyParts.some((part) => part === '' || part === '.' || part === '..' || part.toLowerCase() === 'node_modules')) continue;
    const targets = [];
    collectRuntimeTargets(exportsMap[key], targets);
    for (const target of targets) {
      // Node package exports target 必须以 ./ 开始，且不能穿越包边界。
      if (!target.startsWith('./') || target.includes('*') || target.includes('\\') || target.includes('\0')
        || hasEncodedPathControl(target) || /\.d\.(?:ts|mts|cts)$/i.test(target)) continue;
      const rel = target.slice(2);
      const parts = rel.split('/');
      if (parts.some((part) => part === '' || part === '.' || part === '..' || part.toLowerCase() === 'node_modules')) continue;
      const abs = path.resolve(pkgDir, rel);
      const fromRoot = path.relative(path.resolve(pkgDir), abs);
      if (path.isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith('..' + path.sep)) continue;
      try {
        if (!fs.statSync(abs).isFile()) continue;
        const rootReal = fs.realpathSync(pkgDir);
        const targetReal = fs.realpathSync(abs);
        const realRel = path.relative(rootReal, targetReal);
        if (!path.isAbsolute(realRel) && realRel !== '..' && !realRel.startsWith('..' + path.sep)) return true;
      } catch (e) {
        // 缺失入口 / 非常规文件系统项都不是可加载的公开子路径。
      }
    }
  }
  return false;
}

/**
 * 判定一个用户行指向的包当前是否可加载。
 * 返回 '' 表示可加载；否则返回人话原因（进 diag 取证日志）。
 *
 * 【2026-09-26 修复 P0-1 的两条语义】
 *   ① `candidates.length === 0` ⇒ **直接通过**。空候选的语义是"子路径专用包"
 *      （`exports` 只有 `./mode/*` 之类，天然没有根入口）——它不是半残包，见
 *      entryCandidates 注释里 @codemirror/legacy-modes 的实证。
 *   ② 由"**所有**候选都必须存在"改为"**任一**候选可解析即通过"，与 Node 的 require
 *      解析语义一致：候选是"回退链"而非"全部条件"。旧写法让靠扩展名/目录 index
 *      回退的包（ms、dshmarket 这类 main 不写扩展名的）也处于脆弱状态——任一候选
 *      缺失即被误判。真机证据：dsh-better-sidebar 整单被一个依赖的候选链拖垮回滚。
 */
function userRowLoadable(profileDir, id, allowDependencySubpath) {
  return packageDirLoadable(profileDir, id, path.join(profileDir, 'node_modules', id), `node_modules/${id}`,
    allowDependencySubpath === true);
}

/**
 * 解析 YAML 标量（只覆盖 bundle patch 里 `id` / `name` 的常见写法）。
 */
function parseBundlePatchScalar(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim();
  if (text.length === 0) return '';
  if (text[0] === "'") {
    let out = '';
    for (let i = 1; i < text.length; i += 1) {
      if (text[i] === "'") {
        if (text[i + 1] === "'") { out += "'"; i += 1; continue; }
        break;
      }
      out += text[i];
    }
    return out;
  }
  if (text[0] === '"') {
    let out = '';
    for (let i = 1; i < text.length; i += 1) {
      if (text[i] === '\\' && i + 1 < text.length) { out += text[i + 1]; i += 1; continue; }
      if (text[i] === '"') break;
      out += text[i];
    }
    return out;
  }
  const hash = text.search(/\s#/);
  return (hash >= 0 ? text.slice(0, hash) : text).trim();
}

function parseBundlePatchKeyValue(line) {
  const m = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(String(line).trim());
  if (m === null) return null;
  return { key: m[1], value: parseBundlePatchScalar(m[2] === undefined ? '' : m[2]) };
}

/**
 * 从 bundle 的 cordis.patch.yml 文本里提取 `id -> name` 映射。
 *
 * 例：
 *   - insert:
 *       - id: codex-subscription
 *         name: 'dsh-codex-subscription'
 * 插件行账本记的是行 id（codex-subscription），真正的包目录/包名是 name 指向的
 * dsh-codex-subscription。只读条目顶层的 id/name，不解析嵌套 config。
 */
function bundlePatchAliases(text) {
  const aliases = new Map();
  const lines = String(text === undefined || text === null ? '' : text)
    .replace(/^\uFEFF/, '').split(/\r?\n/);
  let item = null;
  const finish = () => {
    if (item !== null && typeof item.fields.id === 'string' && item.fields.id.length > 0
      && typeof item.fields.name === 'string' && item.fields.name.length > 0) {
      aliases.set(item.fields.id, item.fields.name);
    }
    item = null;
  };
  for (const line of lines) {
    const dash = /^(\s*)-\s+(.*)$/.exec(line);
    if (dash !== null) {
      finish();
      const contentStart = line.indexOf(dash[2], dash[1].length);
      item = {
        dashIndent: dash[1].length,
        keyIndent: contentStart >= 0 ? contentStart : dash[1].length + 2,
        fields: {},
      };
      const kv = parseBundlePatchKeyValue(dash[2]);
      if (kv !== null) item.fields[kv.key] = kv.value;
      continue;
    }
    if (item === null) continue;
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= item.dashIndent) { finish(); continue; }
    if (indent === item.keyIndent) {
      const kv = parseBundlePatchKeyValue(trimmed);
      if (kv !== null) item.fields[kv.key] = kv.value;
    }
  }
  finish();
  return aliases;
}

/** bundle patch 里的 name 必须是可安全拼进 node_modules 的包名。 */
function isSafePackageAlias(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 214) return false;
  if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes('..')) return false;
  const parts = value.split('/');
  if (parts.length === 1) return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[0]);
  return parts.length === 2 && parts[0].startsWith('@')
    && /^@[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[0])
    && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[1]);
}

/** 扫描 profile/node_modules 的包清单与 bundle patch 别名映射（一次启动可复用）。 */
function scanProfilePackages(nmDir) {
  let entries = [];
  try {
    entries = fs.readdirSync(nmDir, { withFileTypes: true });
  } catch (e) {
    return null;
  }
  const packages = [];
  const aliases = new Map();
  const addPackage = (dir, dirName) => {
    const pkgPath = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgPath)) return;
    let pkg = null;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    } catch (e) {
      return;
    }
    if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) return;
    packages.push({ dir, dirName, pkg });
  };
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (entry.name.startsWith('@')) {
      let scoped = [];
      try {
        scoped = fs.readdirSync(path.join(nmDir, entry.name), { withFileTypes: true });
      } catch (e) {
        scoped = [];
      }
      for (const sub of scoped) {
        if (sub.isDirectory()) addPackage(path.join(nmDir, entry.name, sub.name), `${entry.name}/${sub.name}`);
      }
    } else {
      addPackage(path.join(nmDir, entry.name), entry.name);
    }
  }
  for (const item of packages) {
    const dsh = item.pkg.dsh;
    const bundle = dsh !== null && typeof dsh === 'object' && !Array.isArray(dsh) ? dsh.bundle : null;
    const declared = bundle !== null && typeof bundle === 'object' && !Array.isArray(bundle) ? bundle.patch : undefined;
    const patches = typeof declared === 'string' ? [declared] : declared;
    if (!Array.isArray(patches)) continue;
    for (const file of patches) {
      if (typeof file !== 'string' || file.trim().length === 0) continue;
      const root = path.resolve(item.dir);
      const target = path.resolve(item.dir, file);
      const rel = path.relative(root, target);
      if (path.isAbsolute(file) || rel === '..' || rel.startsWith('..' + path.sep)) continue;
      let text = '';
      try {
        text = fs.readFileSync(target, 'utf8');
      } catch (e) {
        continue;
      }
      const found = bundlePatchAliases(text);
      for (const [id, name] of found) {
        if (!isSafePackageAlias(name)) continue;
        if (!aliases.has(id)) aliases.set(id, []);
        const list = aliases.get(id);
        if (!list.includes(name)) list.push(name);
      }
    }
  }
  return { packages, aliases };
}

/**
 * 把用户行账本里的行 id 解析到 profile/node_modules 下的实际包目录。
 *
 * 行 id 不一定是包名：bundle patch 允许 `id: codex-subscription,
 * name: dsh-codex-subscription`。直接目录不存在时扫描已安装包的 bundle patch
 * 反查对应包名；也兜底按 package.json 的 name 反查目录。
 * 返回 { dir, name, via } 或 null。cache 为可选 Map，同一次预检可复用扫描结果。
 */
function resolveRowPackage(profileDir, rowId, cache) {
  const nmDir = path.resolve(profileDir, 'node_modules');
  if (typeof rowId !== 'string' || rowId.length === 0) return null;
  const directDir = path.resolve(nmDir, rowId);
  if (directDir.startsWith(nmDir + path.sep) && fs.existsSync(path.join(directDir, 'package.json'))) {
    return { dir: directDir, name: rowId, via: 'direct' };
  }
  let index;
  if (cache !== undefined && cache !== null && cache.has(nmDir)) {
    index = cache.get(nmDir);
  } else {
    index = scanProfilePackages(nmDir);
    if (cache !== undefined && cache !== null) cache.set(nmDir, index);
  }
  if (index === null) return null;
  const candidates = index.aliases.get(rowId) || [];
  for (const alias of candidates) {
    if (!isSafePackageAlias(alias)) continue;
    const directAliasDir = path.resolve(nmDir, alias);
    if (directAliasDir.startsWith(nmDir + path.sep)
      && fs.existsSync(path.join(directAliasDir, 'package.json'))) {
      return { dir: directAliasDir, name: alias, via: 'bundle-patch' };
    }
    const match = index.packages.find((item) => item.pkg.name === alias);
    if (match !== undefined) {
      return { dir: match.dir, name: alias, via: 'bundle-patch' };
    }
  }
  const byName = index.packages.find((item) => item.pkg.name === rowId);
  if (byName !== undefined) return { dir: byName.dir, name: rowId, via: 'package-name' };
  return null;
}

/**
 * 按用户行 id 判定可加载性：先按行 id 找包目录，找不到再经 bundle patch 别名解析。
 * 仍返回 ''（可加载）或人话原因。
 */
function userRowLoadableById(profileDir, id, cache) {
  const target = resolveRowPackage(profileDir, id, cache);
  if (target === null) {
    return `node_modules/${id}/package.json 不存在（行 id 未匹配到已安装包）`;
  }
  const label = target.via === 'direct'
    ? `node_modules/${id}`
    : `node_modules/${target.name}（由行 id ${id} 经 bundle patch 解析）`;
  return packageDirLoadable(profileDir, target.name, target.dir, label);
}

function packageDirLoadable(profileDir, id, pkgDir, label, allowDependencySubpath) {
  const pkgPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return `${label}/package.json 不存在`;
  }
  let pkg = null;
  let rawText = '';
  try {
    rawText = fs.readFileSync(pkgPath, 'utf8');
  } catch (e) {
    /* 瞬时 IO 错误（fd 耗尽 / 忙 / EIO）不当作坏包：返回空原因 = 保留登记，避免误删用户插件。 */
    const code = e && e.code ? String(e.code) : '';
    if (code === 'EMFILE' || code === 'ENFILE' || code === 'EBUSY' || code === 'EAGAIN' || code === 'EIO') {
      return '';
    }
    return `${label}/package.json 解析失败：${e.message}`;
  }
  try {
    pkg = JSON.parse(rawText);
  } catch (e) {
    return `${label}/package.json 解析失败：${e.message}`;
  }
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return `${label}/package.json 不是 JSON 对象`;
  }
  const candidates = entryCandidates(pkg);
  if (candidates.length === 0) {
    return ''; // 子路径专用包：设计上就没有根入口（见 entryCandidates 注释）
  }
  for (const rel of candidates) {
    if (entryFileResolves(pkgDir, rel)) {
      return ''; // 任一候选可解析即通过（Node require 的回退语义）
    }
  }
  if (allowDependencySubpath === true && hasLoadableExactExportSubpath(pkgDir, pkg)) {
    return '';
  }
  return `入口文件缺失：${label}/${candidates[0]}（候选 ${candidates.join('、')}）`;
}

/** 传递依赖可由其公开子路径加载；顶层 Cordis 插件仍必须有可加载根入口。 */
function userRowDependencyLoadable(profileDir, id) {
  return userRowLoadable(profileDir, id, true);
}

function entryFileResolves(pkgDir, rel) {
  // Node 的 require 解析：候选是文件路径时先试精确，再补 .js/.json/.node；
  // 候选是目录时试 index(+扩展)。很多包 main 写 "index"（无 .js），或 main
  // 指向目录（如 "lib/main" 目录内的 index.js）——不按 Node 语义解析会把这些
  // 完整包误判成半残（真机实证：dshmarket、ms 这类 main 缺扩展名的包装完即
  // 被拒 → "没有新装任何包" / "落位校验失败"）。此函数与 Node require 的
  // CJS main 解析一致。
  const direct = path.join(pkgDir, rel.replace(/\/+$/, ''));
  try {
    const st = fs.statSync(direct, { throwIfNoEntry: false });
    if (st !== undefined) {
      if (st.isFile()) {
        return true;
      }
      if (st.isDirectory()) {
        for (const e of ['', '.js', '.json', '.node']) {
          if (fs.existsSync(path.join(direct, 'index' + e))) {
            return true;
          }
        }
        return false;
      }
    }
  } catch (e) {
    // 落到扩展名尝试
  }
  for (const e of ['.js', '.json', '.node']) {
    if (fs.existsSync(direct + e)) {
      return true;
    }
  }
  return false;
}

/**
 * 逐块预检用户行文本。块 = `- id: X` 行 + 其缩进续行（如 `  disabled: true`）；
 * 空行 / 注释行是块边界（原样保留在 keptText 里）。
 * 返回 { keptText, dropped: [{ id, reason }] }。
 *
 * 【预检只针对启用行】禁用行无条件保留：禁用不触发任何加载，没有 BOOT_ERR 风险；
 * 且核心自带行的 id 是 bundle cordis.yml 里的行 id（如 ui-deliverables），不是
 * node_modules 包名——在 profile/node_modules 下必然查无，对它预检等于把
 * 「插件页关掉核心行」整个功能废掉（真机实证：启停写进行文件后全部不生效）。
 * 启用行的 id 对安装插件而言就是 profile/node_modules 下的包名，预检路径成立（D27 本意）。
 */
function prefilterUserRows(rowsText, profileDir, knownSeedIds = new Set()) {
  const lines = rowsText.split('\n');
  const kept = [];
  const dropped = [];
  const packageCache = new Map();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = /^-\s+id:\s*([^\s#]+)/.exec(line);
    if (m === null) {
      kept.push(line);
      i += 1;
      continue;
    }
    let rawId = m[1];
    // 兼容已加单/双引号的 id（兼容 composeUserRows 补引号回写后的行）。
    if ((rawId.startsWith("'") && rawId.endsWith("'"))
      || (rawId.startsWith('"') && rawId.endsWith('"'))) {
      rawId = rawId.slice(1, -1);
    }
    let j = i + 1;
    const block = [line];
    while (j < lines.length) {
      const nxt = lines[j];
      if (nxt.trim().length === 0 || /^-\s+id:/.test(nxt) || nxt.trim().startsWith('#')) {
        break;
      }
      block.push(nxt);
      j += 1;
    }
    const id = rawId;
    // 平台守卫行（见 PLATFORM_GUARD_ROWS）：用户行里出现即丢弃，权威取值只在种子。
    if (PLATFORM_GUARD_ROWS.has(id)) {
      dropped.push({ id, reason: 'platform-guard' });
      i = j;
      continue;
    }
    const disabled = block.some((b) => /^\s+disabled:\s*true\b/.test(b));
    const intentOnly = block.slice(1).length === 1 && /^\s+disabled:\s*(?:true|false)\s*$/.test(block[1]);
    const reason = disabled || (intentOnly && knownSeedIds.has(id)) ? '' : userRowLoadableById(profileDir, id, packageCache);
    if (reason.length === 0) {
      for (const b of block) {
        kept.push(b);
      }
    } else {
      dropped.push({ id, reason });
    }
    i = j;
  }
  return { keptText: kept.join('\n').trim(), dropped };
}

/**
 * 收集种子 patch 里定义过的所有行 id：顶层 `- id:` 与 `- insert:` 下的子行 id。
 * 端侧 profile 种子的内置插件多是 insert 子行（dshm-user-extensions 等），
 * 只匹配行首顶层 id 会把它们漏掉，导致账本里只写 `disabled: false` 的行被误判为
 * 「未安装包」而丢弃。
 */
function seedRowIds(text) {
  const source = typeof text === 'string' ? text : '';
  const ids = new Set();
  for (const match of source.matchAll(/^-\s+id:\s*(['"]?)([^'"\s#]+)\1/gm)) {
    ids.add(match[2]);
  }
  const insertBlock = /^-\s+insert:\s*\r?\n((?:[ \t]+[^\r\n]*(?:\r?\n|$))*)/gm;
  let block;
  while ((block = insertBlock.exec(source)) !== null) {
    let childIndent = -1;
    for (const line of block[1].split(/\r?\n/)) {
      const item = /^([ \t]+)-\s+/.exec(line);
      if (item === null) continue;
      const indent = item[1].length;
      if (childIndent < 0) childIndent = indent;
      if (indent !== childIndent) continue;
      const nested = /^[ \t]+-\s+id:\s*(['"]?)([^'"\s#]+)\1\s*(?:#.*)?$/.exec(line);
      if (nested !== null) ids.add(nested[2]);
    }
  }
  return ids;
}

/**
 * YAML 标量是否需要 / 如何加引号。cordis.patch.yml 由核心 YAML 解析，未加引号的
 * `- id: @scope/name` 会 "bad indentation of a mapping entry" 让 profile 整个起不来
 * （真机实证 2026-09-24：@liustack/modlens 行直接把 DSHM 卡在启动画面）。
 * @为保留指示符，: 在键值外可能触发映射；这些都必须单引号（内部单引号加倍）。
 */
function yamlQuote(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return value;
  }
  const needs = /^[@`*&!%#~|]/.test(value)
    || /[#]:\s/.test(value)
    || value !== value.trim()
    || /[@#]/.test(value);
  if (needs) {
    return "'" + value.replace(/'/g, "''") + "'";
  }
  return value;
}

/**
 * 生成市场配置托管文件（P0，2026-09-26）。包在 ⇒ 写；包不在 ⇒ 删。
 *
 * 内容形如：
 *   - id: dsh-skin-market
 *     config:
 *       profile: <profileName>
 * 这正好补上"市场按 argv 找不到 --profile、兜底成 web"的缺口（见 MARKET_ROWS_FILENAME
 * 注释）。`profileName` 取自宿主的实际 profile（PROFILE），不硬编码。
 * @returns 该文件当前是否应当参与拼接（包存在）
 */
function ensureMarketRows(profileDir, profileName, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const rowsPath = path.join(profileDir, MARKET_ROWS_FILENAME);
  const pkgDir = path.join(profileDir, 'node_modules', SKIN_MARKET_PACKAGE);
  const installed = fs.existsSync(path.join(pkgDir, 'package.json'));
  if (!installed) {
    // 包不在：清掉托管行，避免留下"引用不存在包"的坏行（会让 profile 起不来）。
    try {
      if (fs.existsSync(rowsPath)) {
        fs.rmSync(rowsPath, { force: true });
        iLog(`市场配置：${SKIN_MARKET_PACKAGE} 未安装，已移除 ${MARKET_ROWS_FILENAME}`);
      }
    } catch (e) {
      iLog(`市场配置：清理 ${MARKET_ROWS_FILENAME} 失败（忽略）：${e.message}`);
    }
    return false;
  }
  const body = [
    `- id: ${SKIN_MARKET_PACKAGE}`,
    '  config:',
    `    profile: ${yamlQuote(String(profileName))}`,
    '',
  ].join('\n');
  try {
    let cur = '';
    try {
      cur = fs.readFileSync(rowsPath, 'utf8');
    } catch (e) {
      cur = '';
    }
    if (cur !== body) {
      fs.writeFileSync(rowsPath, body, 'utf8');
      iLog(`市场配置：已固化 ${SKIN_MARKET_PACKAGE} profile=${profileName}（${MARKET_ROWS_FILENAME}）`);
    }
  } catch (e) {
    iLog(`市场配置：写 ${MARKET_ROWS_FILENAME} 失败（忽略）：${e.message}`);
    return false;
  }
  return true;
}

/**
 * 从"上一版 patch 原文"里挑出**种子没有的顶层条目**，供拼装时保留（报告 9 缺陷 4）。
 *
 * 【为什么需要】dsh 0.1.7 的设置页把模型/提供方写进 profile 的 cordis.patch.yml，
 * 而 ensureProfile 每次启动用核心种子整文件覆盖它 ⇒ 配置重启即丢。
 *
 * 【解析口径（刻意保守）】YAML 这里只需认"顶层条目边界"，不需要完整解析：
 *   · 顶层条目以 **行首无缩进的 `- `** 开始（`- id: foo`）
 *   · 缩进行（含 `  name:`、`  config:` …）属于**上一个**顶层条目
 *   · 注释行与空行归到最近的条目（或前置块）
 * 于是"条目"= 从某行首 `- ` 到下一个行首 `- ` 之前。
 *
 * 【判定"种子没有"】用条目的**主键**比对：优先取 `- id:` 的值，没有则取
 * `- name:` 的值。种子里出现过的键即视为"种子条目"，不重复保留。
 *
 * 【去掉我们自己的托管块】原文里可能含上一次写入的 USER_ROWS_BEGIN..END 段，
 * 那是托管内容（每次由 marketText/keptText 重新生成），必须排除，否则会重复累积。
 *
 * @param seedText  本次要写入的种子全文
 * @param prevText  覆盖**之前**的 patch 原文
 * @param io        可选注入 { log }（去重计数要进启动日志才有可观测性）
 * @returns 需要追加的条目文本（可能为空串）
 */
/**
 * 种子行里允许跨启动保留的用户可改配置字段（飞书 #137）。
 *
 * 设置页把值写进 profile 的 cordis.patch.yml；DSHM 每次完整启动会用核心种子整份覆盖
 * profile patch，随后 carryForeignTopLevelEntries 又跳过种子中已定义的条目 ⇒
 * permission.defaultPreset 等用户设置会在下次重启被种子默认值悄悄覆盖。
 * 这里只按白名单字段把上一份 patch 里用户改过的值合并回当前种子行，
 * 保留种子的其它字段与后续升级字段，不整条照搬旧条目。
 */
const SEED_ROW_CONFIG_CARRY = new Map([
  ['permission', ['defaultPreset']],
]);

/** 解析 YAML 单行标量（覆盖配置里的字符串/布尔/数字，剥掉简单引号与行尾注释）。 */
function parseYamlScalar(raw) {
  let v = String(raw === undefined || raw === null ? '' : raw).trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try { return JSON.parse(v); } catch (e) { return v.slice(1, -1); }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  const hash = v.indexOf(' #');
  if (hash >= 0) v = v.slice(0, hash).trim();
  return v;
}

/**
 * 在一条顶层 patch 行文本里找 config.<field> 的标量值。
 * 支持设置页常见的块写法与简单 flow 写法。
 * @returns {{ found: boolean, raw: string, value: string, lineIndex: number, indent: number } | null}
 */
function readConfigScalar(entryText, field) {
  const lines = entryText.split('\n');
  let inConfig = false;
  let configIndent = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const cfg = /^(\s*)config:\s*$/.exec(line);
    if (cfg !== null) {
      inConfig = true;
      configIndent = cfg[1].length;
      continue;
    }
    if (inConfig) {
      const indent = (/^\s*/.exec(line) || [''])[0].length;
      if (line.trim().length > 0 && indent <= configIndent) {
        inConfig = false;
      } else {
        const m = new RegExp('^(\\s*' + field + ':\\s*)(.*)$').exec(line);
        if (m !== null) {
          const raw = m[2];
          return { found: true, raw, value: parseYamlScalar(raw), lineIndex: i, indent: indent };
        }
      }
    }
  }
  const flow = /\bconfig:\s*\{([^}]*)\}/.exec(entryText);
  if (flow !== null) {
    const fields = flow[1].split(',');
    for (const part of fields) {
      const m = new RegExp('^\\s*' + field + '\\s*:\\s*(.*?)\\s*$').exec(part);
      if (m !== null) {
        const raw = m[1];
        return { found: true, raw, value: parseYamlScalar(raw), lineIndex: -1, indent: -1 };
      }
    }
  }
  return null;
}

/** 把上一份 patch 里用户改过的白名单配置合并进当前种子条目；无变化返回空串。 */
function carrySeedConfigOverrides(key, seedEntry, prevEntry, iLog) {
  const fields = SEED_ROW_CONFIG_CARRY.get(key);
  if (fields === undefined || fields.length === 0) return '';
  const baseLines = seedEntry.split('\n');
  while (baseLines.length > 0 && /^\s*(?:#.*)?$/.test(baseLines[baseLines.length - 1])) {
    baseLines.pop();
  }
  let merged = baseLines.join('\n');
  let changed = false;
  for (const field of fields) {
    let prev = null;
    try { prev = readConfigScalar(prevEntry, field); } catch (e) { prev = null; }
    if (prev === null || !prev.found) continue;
    let seed = null;
    try { seed = readConfigScalar(merged, field); } catch (e) { seed = null; }
    if (seed !== null && seed.found && JSON.stringify(seed.value) === JSON.stringify(prev.value)) {
      continue;
    }
    const lines = merged.split('\n');
    if (seed !== null && seed.found && seed.lineIndex >= 0) {
      const line = lines[seed.lineIndex];
      const indent = line.match(/^\s*/)[0];
      lines[seed.lineIndex] = indent + field + ': ' + prev.raw.trim();
      merged = lines.join('\n');
      changed = true;
      continue;
    }
    let inserted = false;
    for (let i = 0; i < lines.length; i += 1) {
      const cfg = /^(\s*)config:\s*$/.exec(lines[i]);
      if (cfg !== null) {
        const childIndent = ' '.repeat(cfg[1].length + 2);
        lines.splice(i + 1, 0, childIndent + field + ': ' + prev.raw.trim());
        inserted = true;
        break;
      }
    }
    if (inserted) {
      merged = lines.join('\n');
      changed = true;
    } else {
      iLog('Could not carry ' + key + '.' + field + ' user configuration (seed row has no block config)');
    }
  }
  return changed ? merged : '';
}

function carryForeignTopLevelEntries(seedText, prevText, io) {
  const iLog = typeof (io || {}).log === 'function' ? io.log : () => {};
  const managedUserIds = new Set(Array.isArray((io || {}).managedUserIds) ? io.managedUserIds : []);
  if (typeof prevText !== 'string' || prevText.length === 0) {
    return '';
  }
  // 排除托管块（我们自己的用户行段）
  const withoutManaged = (t) => {
    const b = t.indexOf(USER_ROWS_BEGIN);
    if (b === -1) {
      return t;
    }
    const e = t.indexOf(USER_ROWS_END, b);
    return t.slice(0, b) + (e === -1 ? '' : t.slice(e + USER_ROWS_END.length));
  };
  const seedEntries = splitTopLevelPatchEntries(withoutManaged(seedText));
  const seedKeys = new Set(seedEntries.map(patchEntryKey).filter((k) => k.length > 0));
  for (const entry of seedEntries) {
    if (!/^-\s+insert:\s*$/.test(entry.split('\n')[0])) {
      continue;
    }
    for (const line of entry.split('\n').slice(1)) {
      const match = /^\s+-\s+id:\s*(.+)$/.exec(line);
      if (match !== null) {
        seedKeys.add(match[1].trim().replace(/^['"]|['"]$/g, ''));
      }
    }
  }
  const kept = [];
  for (const entry of splitTopLevelPatchEntries(withoutManaged(prevText))) {
    const key = patchEntryKey(entry);
    // 无主键的条目（纯注释块等）不主动保留——避免把垃圾带进来
    if (key.length === 0) {
      continue;
    }
    if (seedKeys.has(key)) {
      // Settings saves can reserialize the entire seed, including its arrays.
      // Carry edited PC terminal rows, but let shipped rows migrate on upgrade.
      if (process.env.DSHM_NATIVE_TERMINAL_ONLY === '1' && ['terminal-controller', 'terminal-bash'].includes(key)) {
        try {
          const yaml = require(require.resolve('js-yaml', { paths: [process.env.DSHM_CORE_DIR || __dirname] }));
          const [row] = yaml.load(entry);
          const cfg = row.config || {};
          const known = key === 'terminal-bash'
            ? ['/usr/bin/zsh', '/bin/bash'].includes(cfg.shellPath) && JSON.stringify(cfg.shellArgs) === '["-i"]'
              && Object.keys(cfg).length === 2
            : [['bash', 'sh'], ['sh', 'zsh', 'bash'], ['/usr/bin/zsh', 'sh'], ['/usr/bin/zsh', 'bash', 'sh']]
              .some(list => JSON.stringify(list) === JSON.stringify(cfg.shellCandidates))
              && Object.keys(cfg).every(field => field === 'shellCandidates' || field === 'shell')
              && (!cfg.shell || (cfg.shell.path === '/usr/bin/zsh' && cfg.shell.name === 'zsh'
                && JSON.stringify(cfg.shell.args) === '["-i"]' && Object.keys(cfg.shell).length === 3));
          if (!known || Object.keys(row).some(field => field !== 'id' && field !== 'config')) kept.push(entry);
        } catch (error) { iLog(`Could not classify previous ${key} configuration: ${error.message}`); }
      }
      const seedEntry = seedEntries.find((candidate) => patchEntryKey(candidate) === key);
      if (seedEntry !== undefined) {
        const override = carrySeedConfigOverrides(key, seedEntry, entry, iLog);
        if (override.length > 0) {
          kept.push(override);
          iLog(`用户配置保留：${key}（种子已定义条目的用户改动将覆盖种子默认值）`);
        }
      }
      continue;                            // 种子已定义：其余配置以种子为准（升级要能流入）
    }
    if (managedUserIds.has(key)) {
      // 用户行只由 .dshm-plugin-rows.yml 供给；它的 config 另由
      // preserveManagedUserConfigs 提取并合回，避免同 id 的后写 disabled 行整行覆盖 config。
      continue;
    }
    /*
     * 【D1（2026-10-03）市场行不由 carry 供给】
     *
     * 市场行（`- id: dsh-skin-market`）的唯一供给方是托管文件
     * `.dshm-market-rows.yml`（见 ensureMarketRows）。但它同时也会**物理出现**在上一版
     * patch 里 —— 只要托管块标记（`# >>> dshm-user-rows` / `# <<< dshm-user-rows`）从
     * patch 中丢失，`withoutManaged()` 就排除不掉托管块，市场行于是被 carry 原样保留。
     * 而 composeUserRows 随后**又**把托管行追加一次 ⇒ 每启动净增 1 份，无限累积。
     *
     * 标记为什么会丢：上游「设置 → 插件」切开关（`dsh-plugin-manager` 的
     * writePluginEnabled）与「设置」页保存配置（`dsh-config-editor` 的 edit）都是
     * "YAML 解析 → 改条目 → 整体序列化写回"，注释不在 YAML 数据模型里，于是被吞掉。
     * 真机实测轨迹：09-29 清理至 1 份 → 09-30 约 15 份 → 10-02 实测 58 份（5208 B，
     * 正常应 2130 B），58 份内容完全一致。
     *
     * 修法：carry 阶段**直接丢弃**市场行。市场行的供给只走托管通道，因此无论标记在不在、
     * 上游写入者怎么重写注释，份数都恒定。这也让本函数对"标记丢失"这个上游行为免疫。
     */
    if (key === SKIN_MARKET_PACKAGE) {
      continue;
    }
    /*
     * 【平台守卫行不由 carry 供给】见 PLATFORM_GUARD_ROWS 注释：上游那对行靠 `!!js`
     * 平台表达式二选一，用户层写下的字面量会整行覆盖它 ⇒ 两行同时启用会 DUPLICATE_BACKEND。
     * 这里把用户层里的同名守卫行也丢掉，让种子的权威取值每次都赢。
     */
    if (PLATFORM_GUARD_ROWS.has(key)) {
      continue;
    }
    kept.push(entry);
  }
  /*
   * 【N6（2026-10-03）同一主键只保留最后一次出现】
   *
   * 上游 `applyEntryPatches` 对非 insert 行走的是"按 id 整体覆盖"（`target[key] = value`，
   * **不是深合并**）⇒ 同一 id 的多行里，只有**最后一行**有效，前面的等于已经作废。
   * 本函数却把每一行都原样 carry ⇒ 作废行永久留在 patch 里逐轮累积。
   *
   * 真机实证（设备 profile cordis.patch.yml，123 行）：`- id: better-sidebar` 出现 2 次
   * —— `:75` 带 `config: {agentOpenTools, titleBarScheme, titleBarPresetId, titleBarCompat}`，
   * `:118` 是 `disabled: true`。按上游语义最终生效的只有 `disabled: true`，那份 config
   * 早就被覆盖掉了，却一直跟着 carry。
   *
   * 这里就按上游语义剪掉"后面还有同 key"的行：容量与顺序都不变（保留最后一次出现的位置），
   * 只是删掉确定无效的重复。对 D1 的市场行是同类问题的更强形态（那个由上面的显式 skip
   * 处理，因为它的供给必须完全交给托管通道）。
   *
   * 注意：**只按 key 去重，不碰"id 已不在任何 bundle 里"的孤儿行**。孤儿行的判定需要
   * profile package.json 的 bundle 清单，而当前签名里没有它；且孤儿行是无主覆盖（上游只
   * warn 后 skip）⇒ 无害，而误删一个"待安装插件的配置行"会真丢用户配置。取舍：不动。
   */
  const seenLater = new Set();
  const deduped = [];
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    const key = patchEntryKey(kept[i]);
    if (seenLater.has(key)) {
      continue;                            // 后面还有同 key ⇒ 本行已被覆盖，丢掉
    }
    seenLater.add(key);
    deduped.push(kept[i]);
  }
  deduped.reverse();
  const droppedDup = kept.length - deduped.length;
  if (droppedDup > 0) {
    iLog(`用户插件行：carry 阶段按主键去重，丢弃 ${droppedDup} 行被覆盖的重复条目`);
  }
  return deduped.join('\n');
}

/** 从上次运行 patch 里读取托管 npm 用户行的 config，合并进启停账本行。 */
function preserveManagedUserConfigs(rowsText, prevText, io) {
  if (typeof rowsText !== 'string' || rowsText.length === 0
    || typeof prevText !== 'string' || prevText.length === 0) return { text: rowsText, count: 0 };
  const iLog = typeof (io || {}).log === 'function' ? io.log : () => {};
  const managedIds = new Set(splitTopLevelPatchEntries(rowsText).map(patchEntryId).filter((id) => id.length > 0));
  if (managedIds.size === 0) return { text: rowsText, count: 0 };
  const yaml = resolveUserRowsYaml(io, iLog);
  if (!yaml) return { text: rowsText, count: 0 };
  const configs = new Map();
  for (const entry of splitTopLevelPatchEntries(prevText)) {
    const id = patchEntryId(entry);
    if (!managedIds.has(id)) continue;
    try {
      const document = yaml.parseDocument(entry, { uniqueKeys: true });
      if (document.errors.length > 0) {
        iLog('用户插件配置恢复：跳过无法解析的托管配置行');
        continue;
      }
      const parsed = document.toJSON();
      const row = Array.isArray(parsed) ? parsed[0] : parsed;
      if (row !== null && typeof row === 'object'
        && Object.prototype.hasOwnProperty.call(row, 'config')) configs.set(id, row.config);
    } catch (error) {
      iLog('用户插件配置恢复：跳过无法解析的托管配置行');
    }
  }
  if (configs.size === 0) return { text: rowsText, count: 0 };

  let restored = 0;
  const merged = splitTopLevelPatchEntries(rowsText).map((entry) => {
    const id = patchEntryId(entry);
    if (!configs.has(id) || /^\s+config\s*:/m.test(entry)) return entry;
    let serialized;
    try {
      serialized = yaml.stringify({ config: configs.get(id) }).trimEnd()
        .split('\n').map((line) => `  ${line}`).join('\n');
    } catch (error) {
      iLog('用户插件配置恢复：无法序列化托管 config，保留账本启停行');
      return entry;
    }
    restored += 1;
    return entry.replace(/^(\s*-\s+id:[^\n]*)/, (idLine) => `${idLine}\n${serialized}`);
  });
  if (restored > 0) iLog(`用户插件配置恢复：从上一版 patch 合回 ${restored} 个托管行的 config；启停仍以账本为准`);
  return { text: merged.join('\n'), count: restored };
}

/** Carry third-party config rows found inside the generated marker block when they have no ledger row. */
function carryManagedBlockPluginConfigs(seedText, prevText, profileDir, managedUserIds, existingCarriedText, io) {
  if (typeof prevText !== 'string' || prevText.length === 0) return '';
  const begin = prevText.indexOf(USER_ROWS_BEGIN);
  if (begin < 0) return '';
  const contentStart = begin + USER_ROWS_BEGIN.length;
  const end = prevText.indexOf(USER_ROWS_END, contentStart);
  const blockText = prevText.slice(contentStart, end < 0 ? prevText.length : end);
  const log = typeof (io || {}).log === 'function' ? io.log : () => {};
  const carriedIds = new Set(splitTopLevelPatchEntries(existingCarriedText || '').map(patchEntryId).filter(Boolean));
  const seedIds = new Set();
  for (const entry of splitTopLevelPatchEntries(seedText)) {
    const id = patchEntryId(entry);
    if (id.length > 0) seedIds.add(id);
    if (/^-\s+insert:\s*$/.test(entry.split('\n')[0])) {
      for (const line of entry.split('\n').slice(1)) {
        const match = /^\s+-\s+id:\s*(.+)$/.exec(line);
        if (match !== null) seedIds.add(match[1].trim().replace(/^['"]|['"]$/g, ''));
      }
    }
  }
  const yaml = resolveUserRowsYaml(io, log);
  if (!yaml) return '';
  let profilePackage;
  try {
    profilePackage = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'));
  } catch (error) {
    return '';
  }
  const dependencies = profilePackage && profilePackage.dependencies && typeof profilePackage.dependencies === 'object'
    ? profilePackage.dependencies : {};
  const peerDependencies = profilePackage && profilePackage.peerDependencies && typeof profilePackage.peerDependencies === 'object'
    ? profilePackage.peerDependencies : {};
  const bundleNames = profilePackage && profilePackage.dsh && profilePackage.dsh.profile
    && Array.isArray(profilePackage.dsh.profile.bundles) ? profilePackage.dsh.profile.bundles : [];
  const safeNpmName = (value) => typeof value === 'string'
    && /^(?:@[A-Za-z0-9._~-]+\/)?[A-Za-z0-9._~-]+$/.test(value)
    && value !== '__proto__'
    && value.split('/').every((part) => part !== '.' && part !== '..' && part !== '@.' && part !== '@..');
  const excludedIds = new Set([...managedUserIds, ...seedIds, ...carriedIds, SKIN_MARKET_PACKAGE,
    RESCUE_ID_BUILTIN, RESCUE_ID_EXTERNAL, ...PLATFORM_GUARD_ROWS]);
  const configs = new Map();
  for (const entry of splitTopLevelPatchEntries(blockText)) {
    const id = patchEntryId(entry);
    if (id.length === 0 || excludedIds.has(id)) continue;
    try {
      const document = yaml.parseDocument(entry, { uniqueKeys: true });
      if (document.errors.length > 0) continue;
      const parsed = document.toJSON();
      const row = Array.isArray(parsed) ? parsed[0] : parsed;
      if (row === null || typeof row !== 'object' || row.id !== id) continue;
      const previous = configs.get(id);
      const packageName = typeof row.name === 'string' && row.name.length > 0
        ? row.name : previous !== undefined && previous.name ? previous.name : id;
      const declared = Object.prototype.hasOwnProperty.call(dependencies, packageName)
        || Object.prototype.hasOwnProperty.call(peerDependencies, packageName) || bundleNames.includes(packageName);
      if (!safeNpmName(packageName) || !declared) continue;
      const manifestPath = path.join(profileDir, 'node_modules', ...packageName.split('/'), 'package.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (manifest.name !== packageName || userRowLoadable(profileDir, packageName) !== '') continue;
      const hasConfig = row.config !== null && typeof row.config === 'object' && !Array.isArray(row.config);
      if (!hasConfig && previous === undefined) continue;
      const carried = { id, name: packageName, config: hasConfig ? row.config : previous.config };
      if (typeof row.disabled === 'boolean') carried.disabled = row.disabled;
      else if (previous !== undefined && typeof previous.disabled === 'boolean') carried.disabled = previous.disabled;
      configs.set(id, carried);
    } catch (error) {
      // Invalid or incomplete package/config rows remain out of the startup patch.
    }
  }
  const output = Array.from(configs.values()).map((row) => yaml.stringify([row]).trimEnd());
  if (output.length > 0) log(`用户插件配置恢复：从托管块保留 ${output.length} 个已安装第三方配置行`);
  return output.join('\n');
}

/** 内置救援插件的 entry id（与 `hostcore/profile/ondevice/cordis.patch.yml` ⑮ 逐字一致）。 */
const RESCUE_ID_BUILTIN = 'dshm-boot-rescue-builtin';
/** 外部同名插件的 entry id（上游约定：行 id 与包名一致）。 */
const RESCUE_ID_EXTERNAL = 'dshm-boot-rescue';
/**
 * 内置救援插件版本。**必须与 `hostcore/plugins/dshm-boot-rescue/package.json` 的 version 一致**，
 * 由 `tools/check-boot-rescue-id.mjs` 断言 —— 两处漂移会让"谁让位给谁"判错。
 */
const RESCUE_BUILTIN_VERSION = '1.2.0';

/** 读外部救援插件版本（未安装 / 包半残 ⇒ 空串，不抛）。 */
function readExternalRescueVersion(profileDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', RESCUE_ID_EXTERNAL, 'package.json'), 'utf8'));
    return pkg !== null && typeof pkg === 'object' && typeof pkg.version === 'string' ? pkg.version : '';
  } catch (e) {
    return '';
  }
}

/** 只比数字段（1.1.0 vs 1.0.0）；解析不出就按"相等"处理，宁可保留内置也不冒失让位。 */
function compareLooseVersion(a, b) {
  const parse = (v) => String(v).split(/[.+-]/).slice(0, 3).map((x) => {
    const n = parseInt(x, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const dx = x[i] === undefined ? 0 : x[i];
    const dy = y[i] === undefined ? 0 : y[i];
    if (dx > dy) { return 1; }
    if (dx < dy) { return -1; }
  }
  return 0;
}

/**
 * 决定内置救援插件是否让位。
 * @returns {{ text: string, external: string, note: string }} text 为要拼进 patch 的让位行
 */
function resolveRescueYield(profileDir, io) {
  /*
   * 先确认这一版种子真的带内置救援行：回退到旧核心 / 旧 profile 时如果没有这一行，
   * 让位行会变成"指向不存在条目"的告警（loader 只告警不报错，但日志会脏）。
   */
  let seedHasBuiltin = false;
  try {
    seedHasBuiltin = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8').includes(RESCUE_ID_BUILTIN);
  } catch (e) {
    seedHasBuiltin = false;
  }
  if (!seedHasBuiltin) {
    return { text: '', external: '', note: `种子不含 ${RESCUE_ID_BUILTIN}（旧核心？）⇒ 不写让位行` };
  }
  const external = readExternalRescueVersion(profileDir);
  if (external === '') {
    return { text: '', external: '', note: `外部未安装 ⇒ 内置 ${RESCUE_BUILTIN_VERSION} 生效（id=${RESCUE_ID_BUILTIN}）` };
  }
  if (compareLooseVersion(external, RESCUE_BUILTIN_VERSION) < 0) {
    return {
      text: '',
      external,
      note: `外部 ${external} 低于内置 ${RESCUE_BUILTIN_VERSION} ⇒ 内置生效（id=${RESCUE_ID_BUILTIN}，外部 id=${RESCUE_ID_EXTERNAL} 未被覆盖）`,
    };
  }
  return {
    text: `- id: ${RESCUE_ID_BUILTIN}\n  disabled: true`,
    external,
    note: `外部 ${external} 已安装 ⇒ 内置让位（id=${RESCUE_ID_BUILTIN} 置 disabled；安全中心由外部实现提供）`,
  };
}

/**
 * 把历史上指向**裸 id** 的救援停用行迁到内置独立 id。
 *
 * 只在"外部包不存在"时迁移：那时用户当年停用的必然是我们的内置插件。外部在的时候
 * 那一行属于外部包，动它等于替用户决定别人的插件，一律不碰。备份后整行替换，失败不阻塞启动。
 */
function migrateRescueRows(rowsPath, hasExternal, io) {
  if (hasExternal) { return false; }
  const iLog = typeof (io || {}).log === 'function' ? io.log : () => {};
  let text = '';
  try {
    text = fs.readFileSync(rowsPath, 'utf8');
  } catch (e) {
    return false;
  }
  const re = new RegExp(`^(-+\\s*id:\\s*)${RESCUE_ID_EXTERNAL}\\s*$`, 'm');
  if (!re.test(text)) { return false; }
  const next = text.replace(new RegExp(`^(-+\\s*id:\\s*)${RESCUE_ID_EXTERNAL}\\s*$`, 'gm'), `$1${RESCUE_ID_BUILTIN}`);
  try {
    fs.writeFileSync(`${rowsPath}.dshm-migrate.bak`, text, 'utf8');
    fs.writeFileSync(rowsPath, next, 'utf8');
    iLog(`用户插件行：救援停用行 id 已迁移 ${RESCUE_ID_EXTERNAL} → ${RESCUE_ID_BUILTIN}（备份 .dshm-migrate.bak）`);
    return true;
  } catch (e) {
    iLog('救援停用行迁移失败（忽略，行仍保留原 id）：' + e.message);
    return false;
  }
}

/**
 * 确保用户行账本文件存在（2026-12-04 端侧报告 P1-4 / E1）。
 *
 * 【为什么必须落一个文件】「设置 → 插件」的启停、网页分支的镜像写入、以及下次启动的
 * 合成都以这份账本为准。过去"没有用户行"就完全不建文件，结果是：
 *   · 端侧取证只能看到"文件缺失"，无法区分"用户没改过"和"写入链断了"；
 *   · 网页端第一次拨开关时才懒创建，写失败也没有可对照的原件。
 * 建一个只含注释头的空账本既能表达"当前没有任何用户行"，也让首写有明确目标。
 * 注释行不参与合成（见 composeUserRows 的读入过滤），不会凭空产生插件行。
 */
function ensureUserRowsLedger(rowsPath, iLog) {
  try {
    fs.writeFileSync(rowsPath,
      '# DSHM 用户插件行账本：「设置 → 插件」写入，一行一个 - id / disabled\n', { encoding: 'utf8', flag: 'wx' });
    if (typeof iLog === 'function') { iLog(`用户插件行账本已创建：${rowsPath}`); }
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') { return false; }
    if (typeof iLog === 'function') { iLog('用户插件行账本创建失败（本次不落盘）：' + e.message); }
    return false;
  }
}

/*
 * ── 插件启停的「跨启动记忆」（2026-12-14）─────────────────────────────────
 *
 * 问题：官方 Web「设置 → 插件」的开关（`dsh-plugin-manager` 的
 * `writePluginEnabled`）把 `disabled` 写进 profile 的 `cordis.patch.yml`；而本仓
 * 每次启动都用核心种子**整文件覆盖**该 patch，`carryForeignTopLevelEntries`
 * 对"种子里已有的 id"一律跳过（升级要能流入）⇒ **种子行的启停每次重启都回到默认**。
 * 原生 `Index` 页本来会写 `.dshm-plugin-rows.yml` 账本，但 PC/移动端现在加载的是
 * WebApp，`writeUserRows` 没有调用方 ⇒ 账本长期为空。
 *
 * 做法：
 *   1. 启动时把「上一轮的 patch」和「本轮种子」逐 id 对照，找出**用户改过的
 *      disabled**（与上一轮种子的基线比较，升级换种子不会被误判成用户改动）；
 *   2. 只把这些覆盖写进账本 `.dshm-plugin-rows.yml`（**写成种子整条 + 覆盖后的
 *      disabled**，避免最小行把种子 config 整条替换掉）；
 *   3. 把本轮种子的 disabled 图写成下一轮基线 `.dshm-seed-toggles.json`。
 * 账本由 composeUserRows 追加在种子之后（后写覆盖先写），所以重启后仍生效；
 * 用户改回默认值时，上一轮 patch 里那行会消失/回到种子值 ⇒ 本轮不再写账本。
 */

const TOGGLE_BASELINE_FILENAME = '.dshm-seed-toggles.json';

/** 从 patch 文本提取顶层条目的 `id → entryText`（同一 id 后写覆盖先写）。 */
function topLevelEntriesById(text) {
  const trimTrailingTrivia = (entry) => {
    const lines = entry.split('\n');
    while (lines.length > 1) {
      const last = lines[lines.length - 1];
      if (/^\s*$/.test(last) || /^\s*#/.test(last)) {
        lines.pop();
      } else {
        break;
      }
    }
    return lines.join('\n');
  };
  const out = new Map();
  if (typeof text !== 'string' || text.length === 0) {
    return out;
  }
  let cur = null;
  let curId = '';
  const flush = () => {
    if (cur !== null && curId.length > 0) {
      out.set(curId, trimTrailingTrivia(cur.join('\n')));
    }
    cur = null;
    curId = '';
  };
  for (const line of text.split('\n')) {
    if (/^-\s/.test(line)) {
      flush();
      const m = /^-\s+id:\s*(.+?)\s*$/.exec(line);
      if (m !== null) {
        curId = m[1].trim().replace(/^['"]|['"]$/g, '');
        cur = [line];
      }
      continue;
    }
    if (cur !== null) {
      cur.push(line);
    }
  }
  flush();
  return out;
}

/** 条目直属的 `disabled` 字面量（2 空格缩进；非字面量/缺省返回 undefined）。 */
function literalDisabled(entryText) {
  const m = /^  disabled:\s*(true|false)\s*(?:#.*)?$/m.exec(entryText);
  return m === null ? undefined : m[1] === 'true';
}

/** 把条目直属的 disabled 换成用户值（保留其余字段与注释）。 */
function withDisabled(entryText, disabled) {
  const line = `  disabled: ${disabled ? 'true' : 'false'}`;
  if (/^  disabled:.*$/m.test(entryText)) {
    return entryText.replace(/^  disabled:.*$/m, line);
  }
  const lines = entryText.split('\n');
  lines.splice(1, 0, line);
  return lines.join('\n');
}

/** 读上一轮种子基线（不存在/坏文件 ⇒ undefined，表示"按本轮种子做基线"）。 */
function readToggleBaseline(profileDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(profileDir, TOGGLE_BASELINE_FILENAME), 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || parsed.seed === null || typeof parsed.seed !== 'object') {
      return undefined;
    }
    const out = new Map();
    for (const [id, value] of Object.entries(parsed.seed)) {
      if (typeof value === 'boolean') {
        out.set(id, value);
      }
    }
    return out;
  } catch (e) {
    return undefined;
  }
}

/** 原子写一组文件内容（tmp → rename）。 */
function writeFileAtomic(filePath, text) {
  const tmp = `${filePath}.${process.pid}-${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmp, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    if (fs.readFileSync(tmp, 'utf8') !== text) {
      throw new Error('写入读回不一致');
    }
    fs.renameSync(tmp, filePath);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch (e) {
      if (e.code !== 'ENOENT') { /* 清理失败不影响结果 */ }
    }
  }
}

/**
 * 把上一轮 patch 里"用户改过的 disabled"同步进账本，并把本轮种子写成下一轮基线。
 *
 * @param {string} profileDir profile 目录
 * @param {string} prevPatchText 覆盖前的 cordis.patch.yml 原文
 * @param {string} seedText 本轮种子的 cordis.patch.yml 原文
 * @param {{log?: Function, diag?: Function}} io
 * @returns {{overrides: number, baseline: number}}
 */
function syncToggleOverrides(profileDir, prevPatchText, seedText, io) {
  const opts = io || {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const seedEntries = topLevelEntriesById(seedText);
  const seedToggles = new Map();
  for (const [id, entry] of seedEntries) {
    const value = literalDisabled(entry);
    if (value !== undefined) {
      seedToggles.set(id, value);
    }
  }
  const prevEntries = topLevelEntriesById(prevPatchText);
  const baseline = readToggleBaseline(profileDir) || seedToggles;
  const overrides = [];
  for (const [id, entry] of prevEntries) {
    const value = literalDisabled(entry);
    if (value === undefined) {
      continue;
    }
    const base = baseline.get(id);
    if (base !== undefined && base === value) {
      continue;                     // 与上一轮种子一致 ⇒ 不是用户改动
    }
    // 只接管"种子里有完整条目"的 id：账本写整条，避免最小行把种子 config 覆盖掉。
    const seedEntry = seedEntries.get(id);
    if (seedEntry === undefined) {
      continue;                     // 非种子行/insert 行由 carry 负责
    }
    overrides.push(withDisabled(seedEntry, value));
  }
  /*
   * 账本里还有一类行不归本函数管：insert 子行 / 非种子插件（官方 manager 的镜像补丁
   * DSHM_WEB_TOGGLE_LEDGER 会直接写 `{id, disabled}` 到账本）。它们没有顶层的
   * 种子条目，不能在这里重建时丢掉——原样保留，交给 composeUserRows 追加。
   */
  let preserved = [];
  try {
    const existing = topLevelEntriesById(fs.readFileSync(path.join(profileDir, USER_ROWS_FILENAME), 'utf8'));
    for (const [id, entry] of existing) {
      if (!seedEntries.has(id)) {
        preserved.push(entry);
      }
    }
  } catch (e) {
    preserved = [];
  }
  const header = '# DSHM 用户插件行账本：「设置 → 插件」写入（完整条目，勿手工编辑）\n';
  const allRows = preserved.concat(overrides);
  writeFileAtomic(path.join(profileDir, USER_ROWS_FILENAME),
    allRows.length > 0 ? `${header}${allRows.join('\n')}\n` : header);
  writeFileAtomic(path.join(profileDir, TOGGLE_BASELINE_FILENAME),
    `${JSON.stringify({ version: 1, seed: Object.fromEntries(seedToggles), at: new Date().toISOString() }, null, 2)}\n`);
  if (overrides.length > 0) {
    iDiag(`【插件启停】已接管用户改动 ${overrides.length} 条（账本=${path.join(profileDir, USER_ROWS_FILENAME)}）`);
  }
  iLog(`插件启停基线：种子 ${seedToggles.size} 条，用户覆盖 ${overrides.length} 条`);
  return { overrides: overrides.length, baseline: seedToggles.size };
}

/**
 * 把用户行拼到 profile 的 patch 文件末尾（E91 原逻辑）+ 预处理（D27 新增）。
 * io 注入 log/diag（与 dshm-installer.installSpec 的注入模式一致）：
 *   · log  → node-output.log（每次启动截断，流程性信息）
 *   · diag → dshm-host.log（append 跨重启，取证信息必须走这里）
 *
 * opts.prevPatchText：**覆盖前**的 patch 原文（缺陷 4 用；不传则退化为旧行为）
 */
function composeUserRows(profileDir, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const patchPath = path.join(profileDir, 'cordis.patch.yml');
  // 改名前（HDSH 时代）的状态文件先迁到新名，否则升级用户会读不到自己的插件行
  if (migrateLegacyRowsName(profileDir, USER_ROWS_FILENAME)) {
    iLog(`用户插件行：已从旧名 ${USER_ROWS_FILENAME.replace('.dshm-', '.hdsh-')} 迁移`);
  }
  const rowsPath = path.join(profileDir, USER_ROWS_FILENAME);
  ensureUserRowsLedger(rowsPath, iLog);
  /*
   * ── 内置救援插件让位（2026-11-12，docs/410）─────────────────────────────
   *
   * 【事故】外部 `dshm-boot-rescue@1.1.0` 与内置行**共用 entry id `dshm-boot-rescue`**。
   * `dsh-app-boot` 的 bundle patches 先于 profile patch 应用，`applyPatches` 的 insert
   * 只 push 不去重，`cordis-plugin-loader` 又用 `tree.store[options.id]` 按 id 建索引
   * ⇒ 后写的内置 1.0.0 静默顶掉外部 1.1.0：外部 apply() 永不执行、安全中心消失，
   * 而插件页因为共用同一个 id，「启停」切的是内置那一份，选不了运行版本。
   * 真机取证：`dshm-boot-rescue.log` 165 行全部是 `@1.0.0`，从无 1.1.0。
   *
   * 【修法】内置行改用独立 id `dshm-boot-rescue-builtin`（种子与内置包 patch 同步改），
   * 外部包在且版本不低于内置时，写一行 `disabled: true` 让内置让位 —— 两者永不共存，
   * 也就不会出现 `/dshm-boot-rescue` 路由双注册。外部缺失/损坏/更旧时内置照常生效。
   */
  const rescue = resolveRescueYield(profileDir, opts);
  if (rescue.note.length > 0) {
    iDiag(`【救援插件】${rescue.note}`);
  }
  migrateRescueRows(rowsPath, rescue.external !== '', opts);
  // ── 市场配置托管行（P0）：包在才写，包不在自动清（见 ensureMarketRows）──
  const profileName = typeof opts.profile === 'string' && opts.profile.length > 0 ? opts.profile : 'ondevice';
  const hasMarket = ensureMarketRows(profileDir, profileName, opts);
  let rows = '';
  try {
    /*
     * 账本可能带注释头（ensureUserRowsLedger 新建时写的那一行，或用户手写说明）。
     * 注释不是插件行：先剔除整行注释再判空/合成，避免把说明文字拼进运行 patch。
     */
    const rawRows = fs.readFileSync(rowsPath, 'utf8');
    // 只有整个文档都是注释/空白才忽略；标量内部缩进的 # 是数据。
    rows = rawRows.split('\n').every((line) => /^\s*(?:#.*)?$/.test(line)) ? '' : rawRows.trim();
  } catch (e) {
    rows = ''; // 用户行文件可能不存在（全新安装）：只有市场行也要拼
  }
  /*
   * 【这里不能提前 return（缺陷 4 的第二处）】原判定是
   *     if (rows.length === 0 && !hasMarket) return;
   * 但那会漏掉**只写了设置、没装插件**的情形——恰恰是缺陷 4 的主场景：
   * 用户在「设置 → 模型」配好提供方，既没有 .dshm-plugin-rows.yml，
   * 也没有市场行 ⇒ 直接 return ⇒ 种子覆盖后的配置无人捞回。
   * 所以提前返回的条件里必须加上"也没有非种子条目要保留"。
   */
  const prevPatchText = typeof opts.prevPatchText === 'string' ? opts.prevPatchText : '';
  let seed = '';
  try {
    seed = fs.readFileSync(patchPath, 'utf8');
  } catch (e) {
    iLog('读 profile patch 失败（忽略用户行）：' + e.message);
    return;
  }
  // Normalize only the known shipped seed values, before merging user rows.
  const policy = process.env.DSHM_NATIVE_TERMINAL_ONLY;
  if (policy === '1' || policy === '0') {
    const shell = policy === '1' ? '/usr/bin/zsh' : '/bin/bash';
    const guestCandidates = "['bash', 'sh']";
    const nativeShell = "    shell: { path: /usr/bin/zsh, name: zsh, args: ['-i'] }";
    const nativeCandidates = "['/usr/bin/zsh', 'bash', 'sh']";
    const controller = '- id: terminal-controller\n  config:\n    shellCandidates: ';
    const shipped = [guestCandidates, "['sh', 'zsh', 'bash']", "['/usr/bin/zsh', 'sh']", nativeCandidates + '\n' + nativeShell];
    const selected = seed.replace(/^(- id: terminal-bash\n  config:\n    shellPath: )(?:\/bin\/bash|\/usr\/bin\/zsh)$/m, `$1${shell}`)
      .replace(/^- id: terminal-controller\n(?: +[^\n]+\n?)+/m, (entry) => {
        if (!shipped.some(value => entry.trimEnd() === controller + value)) return entry;
        return controller + (policy === '1' ? nativeCandidates + '\n' + nativeShell : guestCandidates)
          + (entry.endsWith('\n') ? '\n' : '');
      });
    if (selected !== seed) {
      const selectedVerdict = checkOverlayText(selected);
      if (selectedVerdict.ok) fs.writeFileSync(patchPath, selected, 'utf8');
      else iLog('cordis.patch.yml 写入被护栏拦下（保留旧文件）：' + String(selectedVerdict.reason));
      seed = selected;
    }
  }
  const managedUserIds = rows.split('\n').map((line) => {
    const match = /^-\s+id:\s*(.+)$/.exec(line);
    return match === null ? '' : match[1].trim().replace(/^['"]|['"]$/g, '');
  }).filter((id) => id.length > 0);
  const pendingCarriedBase = carryForeignTopLevelEntries(seed, prevPatchText,
    Object.assign({}, opts, { managedUserIds }));
  const pendingManagedConfigs = carryManagedBlockPluginConfigs(
    seed, prevPatchText, profileDir, managedUserIds, pendingCarriedBase, opts);
  const pendingCarried = [pendingCarriedBase, pendingManagedConfigs].filter((text) => text.length > 0).join('\n');
  if (rows.length === 0 && !hasMarket && pendingCarried.length === 0 && rescue.text.length === 0) {
    return;
  }

  const { keptText, dropped } = rows.length > 0
    ? prefilterUserRows(rows, profileDir, seedRowIds(seed))
    : { keptText: '', dropped: [] };
  if (dropped.length > 0) {
    const list = dropped.map((d) => `  - ${d.id}：${d.reason}`).join('\n');
    iDiag(`【用户插件行预检】${dropped.length} 行的包不完整，本次启动跳过（防 BOOT_ERR 死锁）：\n${list}\n（行仍保留在 ${USER_ROWS_FILENAME}，重装对应插件后下次启动自动恢复）`);
  }
  // 市场行也要过同一预检（包已被 ensureMarketRows 确认存在，这里主要防"半残目录"）。
  let marketText = '';
  if (hasMarket) {
    let raw = '';
    try {
      raw = fs.readFileSync(path.join(profileDir, MARKET_ROWS_FILENAME), 'utf8').trim();
    } catch (e) {
      raw = '';
    }
    if (raw.length > 0) {
      const mk = prefilterUserRows(raw, profileDir);
      if (mk.keptText.length > 0) {
        marketText = mk.keptText;
      } else {
        iLog(`市场配置行未通过预检（${mk.dropped.length} 行），本次不拼接`);
      }
    }
  }
  if (keptText.length === 0 && marketText.length === 0 && pendingCarried.length === 0 && rescue.text.length === 0) {
    iLog(`用户插件行全部未通过预检（${dropped.length} 行），本次不拼接`);
    return;
  }
  // 把 `- id: @scope/name` 这类需要引号的 id 加上单引号再拼进 patch（防 cordis.patch.yml
  // YAML 解析崩 → profile 整体起不来。真机实证 2026-09-24：@liustack/modlens 未加引号
  // 的行直接把 DSHM 卡在启动画面）。
  const sanitize = (t) => t
    .split('\n')
    .map((l) => {
      const rm = /^(-+\s+id:\s*)(.+)$/.exec(l);
      if (rm === null || /^\s*['"]/.test(rm[2])) {
        return l;
      }
      return rm[1] + yamlQuote(rm[2]);
    })
    .join('\n');
  const restoredConfigs = preserveManagedUserConfigs(keptText, prevPatchText, opts);
  const sanitized = sanitize(restoredConfigs.text);
  // 市场行排在用户行**之前**：它是本机托管的配置，用户行（含同名包的自定义行）在后、
  // 按"后写覆盖先写"的既有约定取得更高优先级——保持用户意图最后生效。
  // 救援让位行同理排在用户行之前：用户若在插件页显式重开内置，那条用户行照样最后生效。
  const bodyParts = [marketText, rescue.text, sanitized].filter((s) => s.length > 0);
  // pendingCarried 已在上方（提前返回判定处）算好：那里读的是**覆盖后的种子**，
  // 与这里的 seed 同一个文件，所以直接复用，不再重复解析。
  const carried = pendingCarried;
  /*
   * 【拼装顺序（后写覆盖先写）】
   *   种子 → carried（种子没有的、设置页写的配置）→ 托管块（市场行 + 用户插件行）
   * 这样托管行优先级最高（用户显式装的插件最后生效），
   * 而设置页写的配置排在种子之后、不会被种子压掉。
   */
  const composed = `${seed.replace(/\s*$/, '')}\n\n${carried}${carried.length > 0 ? '\n' : ''}`
    + (bodyParts.length ? `${USER_ROWS_BEGIN}\n${bodyParts.join('\n')}\n${USER_ROWS_END}\n` : '');
  if (typeof opts.validatePatch === 'function' && !opts.validatePatch(composed)) return;
  // 同目录原子替换：不因写入中断把运行配置留成半份。
  const tmpPatch = `${patchPath}.compose-${process.pid}-${require('node:crypto').randomUUID()}`;
  try {
    const composedVerdict = checkOverlayText(composed);
    if (!composedVerdict.ok) { iLog('cordis.patch.yml 合成结果校验失败（保留旧文件）：' + String(composedVerdict.reason)); return; }
    fs.writeFileSync(tmpPatch, composed, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    if (fs.readFileSync(tmpPatch, 'utf8') !== composed) { throw new Error('合成运行配置读回不一致'); }
    fs.renameSync(tmpPatch, patchPath);
  } finally {
    try { fs.unlinkSync(tmpPatch); } catch (e) { if (e.code !== 'ENOENT') { iLog('暂存文件清理失败：' + e.message); } }
  }
  // 过滤与补引号只用于本次运行时 patch。用户启停原件不得被筛后的内容覆盖。
  /*
   * 2026-12-11：合成结果要能自证。旧日志只说"写了 4 项"，升级/排障时无法核对到底
   * 写了哪些、写的是不是磁盘上那份。这里补三项事实：条目 id 列表、sha256 前缀、行数。
   */
  const carriedLines = carried.split('\n').filter((l) => /^-\s/.test(l));
  const carriedIds = carriedLines.map((l) => {
    const m = /^-\s*id:\s*([^\s#]+)/.exec(l);
    return m === null ? l.trim().slice(0, 24) : m[1];
  });
  let composedSha = '';
  try {
    composedSha = require('node:crypto').createHash('sha256').update(composed).digest('hex').slice(0, 12);
  } catch (e) { /* 摘要失败不影响写盘 */ }
  iLog(`已合成用户插件行：${rowsPath}${rows.length === 0 ? '（用户行文件缺失或为空）' : ''}${dropped.length > 0 ? `（跳过 ${dropped.length} 行坏行）` : ''}`
    + `${marketText.length > 0 ? `；含市场配置 profile=${profileName}` : ''}`
    + `${carried.length > 0 ? `；已写入 cordis.patch.yml 的非种子配置 ${carriedLines.length} 项（不是显式插件启停，不写入启停账本；ids=${carriedIds.join(',')}；sha256=${composedSha}）` : ''}`
    + `；落盘 sha256=${composedSha}`);
}

/**
 * 启动失败时写标记（main.js 的 fail() 调）。写不进也不能反过来把 fail 路径搞崩。
 */
function writeBootFailMarker(homeDir, stage, reason) {
  if (typeof homeDir !== 'string' || homeDir.length === 0) {
    return;
  }
  try {
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(path.join(homeDir, BOOT_FAIL_MARKER),
      `${new Date().toISOString()} stage=${stage} reason=${reason}\n`, 'utf8');
  } catch (e) {
    // 磁盘满/权限：自愈缺位，但 BOOT_ERR 本身已进日志
  }
}

/**
 * 清理 profile package.json 里"包不完整"的依赖行（D27 根因的第二落点）。
 *
 * 【为什么连 package.json 也要管】真机取证（批次备注十一）：dsh-app-boot 的
 * resolveModuleFallbackEntries 把 profile package.json 的 dependencies /
 * peerDependencies 逐个变成 loader 可见的 import 入口（0.1.6 树 lib/index.js:579-604，
 * 注释原文 "package.json (out-of-tree plugin dependencies …)"）。旧版
 * dshm-installer.mergeDependencies 曾把整棵依赖树写进来，其中 dshmarket 的
 * lib/index.js 在设备上缺失 ⇒ BOOT_ERR。cordis.patch.yml 每次启动被核心种子
 * 覆盖、用户行有预检，**唯独 package.json 刻意不覆盖**（保用户装的插件）⇒
 * 脏行必须在这里逐条预检后移除。种子 package.json 的 dependencies 是空对象
 * ⇒ 全量预检只会命中用户装的包，不会误伤核心 bundle 行（它们走
 * dsh.profile.bundles，不走 dependencies）。
 */
function sanitizeDependencies(profileDir, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  const seedBundles = Array.isArray(opts.seedBundles) ? opts.seedBundles : [];
  // 【anchorDirs】resolveBundleDir 先查核心树（installAnchor）再查 profile/node_modules
  // （0.1.6 树 dsh-app-boot lib/index.js:899-904）——OPTIONAL_BUNDLES 这类核心树
  // 可选 bundle 必须从 anchorDirs 判，只查 profile 侧会误杀（真机实证：第四轮）。
  const anchorDirs = Array.isArray(opts.anchorDirs) ? opts.anchorDirs : [];
  const pkgPath = path.join(profileDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return { removed: [] };
  }
  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (e) {
    // 解析失败不在这里动文件：ensureProfile 的种子合并分支会给出自己的结论
    iLog('读 profile package.json 失败（跳过依赖预检）：' + e.message);
    return { removed: [] };
  }
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return { removed: [] };
  }
  const removed = [];
  let changed = false;
  for (const field of ['dependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (deps === null || typeof deps !== 'object' || Array.isArray(deps)) {
      continue;
    }
    for (const key of Object.keys(deps)) {
      const reason = userRowLoadable(profileDir, key);
      if (reason.length === 0) {
        continue;
      }
      delete deps[key];
      changed = true;
      removed.push({ id: key, reason, field });
    }
  }
  if (changed) {
    writeFileAtomic(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    const list = removed.map((r) => `  - ${r.id}（${r.field}）：${r.reason}`).join('\n');
    iDiag(`【依赖预检】profile package.json 里 ${removed.length} 行的包不完整，已移除（防 BOOT_ERR 死锁）：\n${list}\n（对应包文件仍在 node_modules，未删除；重装可恢复）`);
    iLog(`依赖预检：移除 ${removed.length} 行坏依赖`);
  }
  /*
   * 【第四落点：dsh.profile.bundles】loadProfileDirectory（0.1.6 树 dsh-app-boot
   * lib/index.js:917-920）把 bundles 逐个 resolveBundleDir + 读 dsh.bundle.patch，
   * 任一失败启动即抛。旧版安装把用户包（dshmarket）写进了 bundles，而
   * ensureProfile 的 merge 刻意保留现有 bundles——真机实证（批次备注十一第四轮）：
   * 半残目录隔离后错误提前为 "cannot resolve profile bundle dshmarket"。
   * 判据与 loadProfileDirectory 同语义：node_modules 里可解析 + dsh.bundle.patch
   * 是字符串 + patch 文件存在；种子 bundles（核心树里的）走白名单无条件保留。
   */
  const removedBundles = [];
  const bundles = pkg !== null && typeof pkg === 'object' && !Array.isArray(pkg)
    && pkg.dsh !== null && typeof pkg.dsh === 'object' && !Array.isArray(pkg.dsh)
    && pkg.dsh.profile !== null && typeof pkg.dsh.profile === 'object' && !Array.isArray(pkg.dsh.profile)
    && Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : null;
  if (bundles !== null) {
    const keptBundles = [];
    /*
     * 【2026-12-04 PC 报告 P1：profile package.json 里 10 个 bundle 仍在】
     * 这 10 条**不是**残留垃圾：`dsh.profile.bundles` 是 loader 的立即挂载层，
     * 也是插件页"s 装了哪些插件"的账本；种子 bundle 与用户装的 bundle 混在一起。
     * 过去只在"移除坏行"时留日志，正常启动时没有任何可核对的清单，于是报告只能
     * 数到 10 条、无法判断哪几条是种子、哪几条是用户装的。这里补一条常驻清单：
     * 种子 / 用户 / 不可解析三类分开写，便于端侧自检直接对照。
     * **不删任何 bundle**：删用户 bundle 等于替用户卸载插件。
     */
    let seedCount = 0;
    let userCount = 0;
    for (const name of bundles) {
      if (typeof name === 'string' && seedBundles.includes(name)) { seedCount += 1; }
      else if (typeof name === 'string') { userCount += 1; }
    }
    if (bundles.length > 0) {
      iDiag(`【bundle 清单】dsh.profile.bundles 共 ${bundles.length} 条：种子 ${seedCount}、用户安装 ${userCount}`
        + `（保留是设计：它同时是插件页账本；只在不可解析时才移除）`);
    }
    for (const name of bundles) {
      if (typeof name !== 'string' || seedBundles.includes(name)) {
        keptBundles.push(name);
        continue;
      }
      let reason = '';
      const anchors = [path.join(profileDir, 'node_modules'), ...anchorDirs];
      let resolvedDir = '';
      for (const anchor of anchors) {
        const candidate = path.join(anchor, name);
        if (fs.existsSync(path.join(candidate, 'package.json'))) {
          resolvedDir = candidate;
          break;
        }
      }
      if (resolvedDir === '') {
        reason = `node_modules/${name} 不存在（核心树与 profile 均未找到）`;
      } else {
        try {
          const manifest = JSON.parse(fs.readFileSync(path.join(resolvedDir, 'package.json'), 'utf8'));
          const declared = manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest)
            && manifest.dsh !== null && typeof manifest.dsh === 'object' && !Array.isArray(manifest.dsh)
            && manifest.dsh.bundle !== null && typeof manifest.dsh.bundle === 'object' && !Array.isArray(manifest.dsh.bundle)
            ? manifest.dsh.bundle.patch : undefined;
          const patches = typeof declared === 'string' ? [declared] : declared;
          if (!Array.isArray(patches) || patches.length === 0
            || !patches.every((file) => typeof file === 'string' && file.trim().length > 0)) {
            reason = `${name}/package.json 未声明 dsh.bundle.patch`;
          } else {
            const root = fs.realpathSync(resolvedDir);
            for (const file of patches) {
              const target = path.resolve(resolvedDir, file);
              const relative = path.relative(path.resolve(resolvedDir), target);
              if (path.isAbsolute(file) || relative === '..' || relative.startsWith('..' + path.sep)) {
                reason = `${name}/${file} 超出包目录`;
                break;
              }
              if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
                reason = `${name}/${file} 不存在`;
                break;
              }
              const realRelative = path.relative(root, fs.realpathSync(target));
              if (path.isAbsolute(realRelative) || realRelative === '..' || realRelative.startsWith('..' + path.sep)) {
                reason = `${name}/${file} 超出包目录`;
                break;
              }
            }
            // 【补入口判据（2026-09-24）】半残包（package.json 在、入口缺）此前能通过
            // bundle 预检（只查 package.json + dsh.bundle.patch），随后被半残包隔离改名
            // ⇒ bundles 悬空引用，setBundleEnabled 恒报 cannot resolve profile bundle
            // （真机实证 2026-09-24 02:45 批次：预检放行 + 隔离改名发生在同一次启动）。
            // 与 brokenPackageNames 同判据（entryCandidates 逐一存在性）；按 resolvedDir
            // 判而非 profileDir——bundle 可解析在核心树（anchorDirs），只查 profile 会误杀。
            const candidates = entryCandidates(manifest);
            /*
             * 【判据必须与 userRowLoadable 一致：任一候选可解析即通过】
             * 候选是 Node require 的**回退链**，不是"全部条件"。此前这里用
             * `candidates.find(rel => !exists)` = 要求**所有**候选都存在，与
             * `userRowLoadable`（见其注释 ②）的口径相反：同一个包在一处被放行、
             * 另一处被判坏。这种不一致本身就是缺陷——`dshm-installer.js` 顶部
             * 明确写着"两边判据不一致就是'装完即被拒拼/隔离'的配方"。
             *
             * 真机可复现的形态：`main: 'index'`（无扩展名，靠 require 补 .js/目录
             * index 回退）或 `main` 指向多个候选链的包，在 bundle 预检里被误杀。
             */
            if (reason.length === 0 && candidates.length > 0 && !candidates.some((rel) => entryFileResolves(resolvedDir, rel))) {
              reason = `入口文件缺失：${name}/${candidates[0]}（候选 ${candidates.join('、')}）`;
            }
          }
        } catch (e) {
          reason = `${name}/package.json 解析失败：${e.message}`;
        }
      }
      if (reason.length === 0) {
        keptBundles.push(name);
      } else {
        removedBundles.push({ id: name, reason });
      }
    }
    if (removedBundles.length > 0) {
      pkg.dsh.profile.bundles = keptBundles;
      writeFileAtomic(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
      const list = removedBundles.map((r) => `  - ${r.id}：${r.reason}`).join('\n');
      iDiag(`【bundle 预检】dsh.profile.bundles 里 ${removedBundles.length} 行不可解析，已移除（防启动抛错）：\n${list}\n（种子 bundle 不受影响；重装可恢复）`);
      iLog(`bundle 预检：移除 ${removedBundles.length} 行坏 bundle`);
    }
  }
  return { removed, removedBundles };
}

/**
 * 扫 profile 的 node_modules 顶层，找出"半残包"名单：
 * package.json 在但入口文件缺失（userRowLoadable 判坏）的目录名。
 * 名单是 rows/dependencies/home patch 三处预检共用的磁盘事实来源。
 * 已隔离的目录（名字含 .dshm-broken-）跳过——幂等，不叠加改名。
 */
function brokenPackageNames(profileDir, referencedText, allowDependencySubpath) {
  const nmDir = path.join(profileDir, 'node_modules');
  const names = [];
  const visit = (dir, scope) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir);
    } catch (e) {
      return names;
    }
    for (const entry of entries) {
      if (entry.includes('.dshm-broken-')) {
        continue;
      }
      // Scope directories are prefixes of every package name below them.
      if (referencedText !== undefined && !referencedText.includes(scope + entry)) continue;
      const full = path.join(dir, entry);
      // Reading a scope or probing its manifest also rejects non-directories.
      if (scope === '' && entry.startsWith('@')) {
        visit(full, `${entry}/`);
        continue;
      }
      const id = scope + entry;
      const loadable = allowDependencySubpath === true ? userRowDependencyLoadable : userRowLoadable;
      if (fs.existsSync(path.join(full, 'package.json')) && loadable(profileDir, id).length > 0) {
        names.push(scope + entry);
      }
    }
    return names;
  };
  visit(nmDir, '');
  return names;
}

/**
 * home 层 cordis.patch.yml 的预检（第三层防线）。
 * 【为什么】readProfilePatches（0.1.6 树 dsh-app-boot lib/index.js:1010）每次启动
 * 都把 $DSH_HOME/cordis.patch.yml 读进 patch 栈；它不在 profile 目录里，种子覆盖
 * 与依赖预检都够不着。真机实证（批次备注十一第三轮）：rows 隔离 + dependencies
 * 清空后 BOOT_ERR 原样复现，home 层是唯一在场的源。
 * 判坏两路（任一命中即整体改名隔离，原样保留可手工恢复）：
 *   1. 文本包含半残包名（名单来自 node_modules 扫描，防已知坏包）；
 *   2. name 字段提取值判坏（防"行在、node_modules 里根本没有"的幽灵行）。
 * 所有 fs 操作 catch 不抛：预检失败不许挡启动，真有坏行时 BOOT_ERR →
 * 下次启动自愈兜底（quarantine 会无条件隔离 home 层）。
 */
function sanitizeHomePatch(profileDir, homeDir, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (typeof homeDir !== 'string' || homeDir.length === 0) {
    return { quarantined: false };
  }
  const homePatch = path.join(homeDir, 'cordis.patch.yml');
  if (!fs.existsSync(homePatch)) {
    return { quarantined: false };
  }
  let text = '';
  try {
    text = fs.readFileSync(homePatch, 'utf8');
  } catch (e) {
    iLog('读 home 层 patch 失败（跳过预检）：' + e.message);
    return { quarantined: false };
  }
  // 路 1：文本包含半残包名
  const hitByName = brokenPackageNames(profileDir, text);
  // 路 2：name 字段提取（YAML 裸标量或引号形态，含 @scope/pkg）
  const hitFromRows = [];
  const re = /^\s*name:\s*(?:['"]([^'"\n]+)['"]|(\S+))\s*$/gm;
  let m = re.exec(text);
  while (m !== null) {
    const name = m[1] !== undefined ? m[1] : m[2];
    if (userRowLoadable(profileDir, name).length > 0 && !hitFromRows.includes(name)) {
      hitFromRows.push(name);
    }
    m = re.exec(text);
  }
  const hits = [...hitByName];
  for (const n of hitFromRows) {
    if (!hits.includes(n)) {
      hits.push(n);
    }
  }
  if (hits.length === 0) {
    return { quarantined: false };
  }
  try {
    const quarantinePath = `${homePatch}.quarantine-${Date.now()}`;
    fs.renameSync(homePatch, quarantinePath);
    iDiag(`【home 层预检】$DSH_HOME/cordis.patch.yml 引用了不可加载的插件（${hits.join('、')}），已整体隔离为 ${path.basename(quarantinePath)}（原样保留，可手工恢复）。\n原因：home 层 patch 每次启动都会被 readProfilePatches 读进 loader 的 patch 栈，坏行会让插件树加载失败（BOOT_ERR 死锁）。`);
    iLog(`home 层预检：隔离 cordis.patch.yml（坏引用 ${hits.join('、')}）`);
  } catch (e) {
    iLog('home 层 patch 隔离失败（继续启动，自愈兜底）：' + e.message);
    return { quarantined: false };
  }
  return { quarantined: true, hits };
}

/**
 * 半残包目录改名隔离（卫生措施）。
 * 【为什么】行清干净后目录只是残留，但任何未来机制再引用它都会回到同一死锁；
 * 目录本身是"已装坏"的取证现场——改名隔离比留着或删除都稳。
 * 返回 { quarantined: [名字] }。
 */
function quarantineBrokenPackages(profileDir, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  // node_modules 同时含顶层 Cordis 插件与传递依赖。依赖包可能只通过精确 exports 子路径
  // 提供运行入口（SDK 等）；根入口缺失不应隔离该依赖。顶层插件的根入口仍由启动预检严格检查。
  const broken = brokenPackageNames(profileDir, undefined, true);
  const done = [];
  for (const name of broken) {
    const dir = path.join(profileDir, 'node_modules', name);
    try {
      const quarantineDir = `${dir}.dshm-broken-${Date.now()}`;
      fs.renameSync(dir, quarantineDir);
      done.push(name);
    } catch (e) {
      iLog(`半残包目录隔离失败（${name}）：` + e.message);
    }
  }
  if (done.length > 0) {
    iDiag(`【半残包隔离】node_modules 里 ${done.length} 个包目录不完整（package.json 在但入口缺失），已改名隔离：${done.join('、')}（均加 .dshm-broken-<时间戳> 后缀，原样保留可取证/恢复；重装可恢复）`);
    iLog(`半残包隔离：${done.length} 个目录改名`);
  }
  return { quarantined: done };
}

/**
 * 清理历史隔离残留（卫生措施，2026-09-26 报告 2 §清理清单）。
 *
 * 【为什么要有它】`.dshm-broken-*` / `*.quarantine-*` 是**保数据的隔离命名**——
 * 每次安装失败/启动失败都可能新产生一批。它们不会被自动回收，长期堆积既占空间，
 * 也让"哪些是真现场、哪些是陈年残留"变得不可辨。这里在每次启动做一次**限量**
 * 回收：只删"改名时间超过 KEEP_MS"的残留（默认 7 天），近期保留以便取证。
 * 【为什么是年龄而不是"全删"】取证窗口：用户报告问题到我们拿到日志通常几小时内，
 * 7 天足够宽松；而一旦超过，现场价值<占用成本。
 * 【2026-12-04 补充：原件健康时缩短到 24h】PC 报告 P1-5 的
 * `package.json.quarantine-1796041898676` 是 11-30 的旧改名：原件早已恢复且能解析，
 * 这类"原件健康 + 只是历史副本"再留 7 天只会在取证里被误认成当前自愈产物。
 * 判据必须同时满足，缺一不可：
 *   ① 是 `*.quarantine-<ts>` 单文件（不动 `.dshm-broken-*` 目录，那是坏包现场）；
 *   ② 同名原件存在且可解析（JSON 能 parse，YAML/文本非空）；
 *   ③ 超过 24h。
 * 原件缺失/损坏时仍按 7 天保留 —— 那时它是唯一的恢复来源。
 * 【为什么只限量扫两层】隔离物只出现在 `profile/node_modules/*` 与 `profile/*`；
 * 深递归会在大目录拖慢启动（与 recoverOrphanLocks 同一顾虑）。
 * @returns 删除的条目数
 */
/**
 * 判断 `name` 的原件是否健康（存在、非空、JSON 能解析）。
 * 只用于决定历史 `.quarantine-<ts>` 副本能否按 24h 回收；判不准就返回 false（退回 7 天）。
 */
function healthyLiveCounterpart(root, name) {
  const live = path.join(root, name);
  try {
    if (!fs.statSync(live).isFile()) { return false; }
    const text = fs.readFileSync(live, 'utf8');
    if (text.trim().length === 0) { return false; }
    if (name.endsWith('.json')) { JSON.parse(text); }
    return true;
  } catch (e) {
    return false;
  }
}

function cleanupQuarantineResidue(profileDir, homeDir, io) {
  const opts = io || {};
  const iLog = typeof opts.log === 'function' ? opts.log : () => {};
  const KEEP_MS = 7 * 24 * 3600 * 1000;
  const HEALTHY_COPY_MS = 24 * 3600 * 1000;
  const MARKERS = ['.dshm-broken-', '.quarantine-'];
  const roots = [];
  if (typeof profileDir === 'string' && profileDir.length > 0) {
    roots.push(path.join(profileDir, 'node_modules'), profileDir);
  }
  if (typeof homeDir === 'string' && homeDir.length > 0) {
    // home 层 patch 的隔离物直接落在 home 根（见 quarantineAfterBootFailure）。
    roots.push(path.join(homeDir, 'profiles'), homeDir);
  }
  const now = Date.now();
  let removed = 0;
  const seen = new Set();
  for (const root of roots) {
    let entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (e) {
      continue; // 目录不存在/不可读：正常
    }
    for (const entry of entries) {
      if (!MARKERS.some((m) => entry.name.includes(m))) {
        continue;
      }
      const full = path.join(root, entry.name);
      if (seen.has(full)) {
        continue;
      }
      seen.add(full);
      // 从名字里解析时间戳（-<ms>）；解析不出就看 mtime（更保守：以较**新**的为准）。
      const m = /-(\d{10,})$/.exec(entry.name);
      let stamp = m === null ? 0 : Number.parseInt(m[1], 10);
      if (!Number.isFinite(stamp) || stamp <= 0) {
        try { stamp = fs.statSync(full).mtimeMs; } catch (e) { continue; }
      }
      /* 原件健康的历史副本：24h 即可回收（判据见函数头注；缺一条就回到 7 天） */
      let k = KEEP_MS;
      const cut = entry.name.lastIndexOf('.quarantine-');
      if (cut > 0) {
        const live = path.join(root, entry.name.slice(0, cut));
        try {
          if (!entry.isFile() || !fs.lstatSync(live).isFile() ||
              !healthyLiveCounterpart(root, entry.name.slice(0, cut)) ||
              !fs.readFileSync(live).equals(fs.readFileSync(full))) { continue; }
        } catch { continue; }
        k = HEALTHY_COPY_MS;
      }
      if (now - stamp < k) {
        continue; // 仍在取证窗口内：保留
      }
      try {
        fs.rmSync(full, { recursive: true, force: true });
        removed += 1;
      } catch (e) {
        // 删不动就留着（hmfs 上可能的 EACCES）：不影响启动
      }
    }
  }
  if (removed > 0) {
    iLog(`隔离残留清理：已回收 ${removed} 项（坏包现场保留 7 天；原件健康的历史 .quarantine-* 副本按 24 小时回收）`);
  }
  return removed;
}

/**
 * 启动早期自愈：上次启动失败（标记在）⇒ 保留用户行、依赖清单与 home patch，
 * 仅按逐项预检识别并隔离坏包目录，再清标记。无关失败不得清空插件配置。
 *
 * 【保留用户配置的原因】启动失败可能来自网络、存储或系统 API 等无关原因；无差别清空
 * rows、dependencies 或 home patch 会让插件列表与用户配置丢失。坏引用由
 * composeUserRows / sanitizeDependencies 的逐项预检处理，只有确知半残的包目录才隔离。
 */
function quarantineAfterBootFailure(profileDir, homeDir, io) {
  const opts = io || {};
  const iDiag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (typeof homeDir !== 'string' || homeDir.length === 0) {
    return;
  }
  const markerPath = path.join(homeDir, BOOT_FAIL_MARKER);
  if (!fs.existsSync(markerPath)) {
    return;
  }
  let detail = '';
  try {
    detail = fs.readFileSync(markerPath, 'utf8').trim();
  } catch (e) {
    // 标记详情读不到也继续启动；保留用户数据。
  }
  const acts = [];
  try {
    const broken = quarantineBrokenPackages(profileDir, opts);
    if (broken.quarantined.length > 0) {
      acts.push(`半残包目录已改名隔离：${broken.quarantined.join('、')}`);
    }
  } catch (e) {
    acts.push(`隔离半残包目录失败：${e.message}`);
  }
  /*
   * 反馈 #18：启动失败原因是“核心服务缺失”（如 sessionController 缺席）时，
   * 自动停用最近启用的非内置用户行（写 boot-rescue 兼容标记，保留原配置可恢复），
   * 打破“装一个插件后重启半砖、清数据才能恢复”的循环。
   */
  if (/核心服务缺失/.test(detail)) {
    try {
      const rowsPath = path.join(profileDir, USER_ROWS_FILENAME);
      if (fs.existsSync(rowsPath)) {
        const original = fs.readFileSync(rowsPath, 'utf8');
        const lines = original.split('\n');
        let candidateId = '';
        for (let i = 0; i < lines.length; i += 1) {
          const m = /^-\s+id:\s*(.+?)\s*$/.exec(lines[i]);
          if (!m) continue;
          let id = m[1].trim();
          if ((id.startsWith("'") && id.endsWith("'")) || (id.startsWith('"') && id.endsWith('"'))) {
            id = id.slice(1, -1);
          }
          if (!id || id.startsWith('@deepseek-ai/') || id === 'dshm-boot-rescue') continue;
          let disabled = false;
          for (let j = i + 1; j < lines.length; j += 1) {
            if (/^-\s+id:/.test(lines[j])) break;
            if (/^\s+disabled:\s*(true|false)\s*$/.test(lines[j])) disabled = /true/.test(lines[j]);
          }
          if (!disabled && !original.includes(`# [dshm-boot-rescue] disabled ${id}`)) candidateId = id;
        }
        if (candidateId.length > 0) {
          const quoted = "'" + candidateId.replace(/'/g, "''") + "'";
          const block = `${original.endsWith('\n') || original.length === 0 ? '' : '\n'}`
            + `# [dshm-boot-rescue] disabled ${candidateId}\n- id: ${quoted}\n  disabled: true\n`;
          const verdict = checkOverlayText(block);
          if (verdict.ok) {
            fs.writeFileSync(`${rowsPath}.dshm-auto-rescue.bak`, original, 'utf8');
            fs.writeFileSync(rowsPath, original + block, 'utf8');
            acts.push(`已自动停用最近启用的非内置用户插件行：${candidateId}（原行已备份到 .dshm-auto-rescue.bak）`);
          } else {
            acts.push(`自动停用用户插件行被护栏拦下：${verdict.reason}`);
          }
        }
      }
    } catch (e) {
      acts.push(`自动停用最近用户插件行失败：${e.message}`);
    }
  }
  // 启动失败可能来自无关原因（网络、存储、系统 API 等），不能据此清空插件清单。
  // rows/package.json/home patch 保持原样；composeUserRows 与 sanitizeDependencies
  // 会在启动时逐项检查并跳过确知不可加载的引用。
  acts.push('用户插件行、dependencies/peerDependencies 与 home patch 均保留；坏引用由逐项预检处理');
  try {
    fs.rmSync(markerPath, { force: true });
  } catch (e) {
    // 删不掉：下次启动会再检查坏包，操作幂等。
  }
  const note = acts.join('；');
  iDiag(`【启动自愈】上次启动失败（${detail}）。${note}。本次保留用户配置并由预检跳过坏引用。`);
  /*
   * 自愈结论追加到 $DSH_HOME/profile-quarantine.log，说明失败原因及保留/隔离动作。
   * 写失败只 diag，绝不影响启动。
   */
  try {
    const logDir = typeof homeDir === 'string' && homeDir.length > 0 ? homeDir : '';
    if (logDir.length > 0) {
      fs.mkdirSync(logDir, { recursive: true });
      const line = `[${new Date().toISOString()}] 上次启动失败：${detail}\n`
        + (acts.length > 0
          ? acts.map((a) => `  - ${a}`).join('\n')
          : '  - profile 下没有用户插件行，无需隔离')
        + '\n';
      fs.appendFileSync(path.join(logDir, 'profile-quarantine.log'), line, 'utf8');
    }
  } catch { /* 留痕失败不影响自愈结果 */ }
}

module.exports = {
  USER_ROWS_FILENAME,
  migrateLegacyRowsName,
  USER_ROWS_BEGIN,
  USER_ROWS_END,
  MARKET_ROWS_FILENAME,
  SKIN_MARKET_PACKAGE,
  ensureMarketRows,
  BOOT_FAIL_MARKER,
  entryCandidates,
  entryFileResolves,
  userRowLoadable,
  userRowDependencyLoadable,
  userRowLoadableById,
  resolveRowPackage,
  bundlePatchAliases,
  seedRowIds,
  prefilterUserRows,
  syncToggleOverrides,
  composeUserRows,
  sanitizeDependencies,
  sanitizeHomePatch,
  quarantineBrokenPackages,
  cleanupQuarantineResidue,
  writeBootFailMarker,
  quarantineAfterBootFailure,
  // 平台守卫行名单（供回归用例断言：用户层同名行必被丢弃）
  PLATFORM_GUARD_ROWS,
  // 缺陷 4 的保留逻辑：导出供回归用例直接验证（防以后被静默改坏）
  carryForeignTopLevelEntries,
};
