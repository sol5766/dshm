'use strict';
/**
 * dshm-user-rows.js 的 PC 侧验证（D27 用户插件行预检 + 启动失败自愈，2026-09-23）。
 *
 * 【为什么需要】真机死锁事故（批次备注十一）：web UI 装的 dshmarket 用户行被
 * composeUserRows 拼进 cordis.patch.yml，而设备上 node_modules/dshmarket/lib/index.js
 * 缺失 ⇒ dsh loader import 抛错 ⇒ Host fatal ⇒ 无 HTTP/python 桥，files/dsh/home
 * 700 hdc 不可写 ⇒ 无外部恢复通道。本断言锁住两层防线：
 *   1. 预检：坏行不拼（且 diag 留取证）；
 *   2. 自愈：启动失败标记 ⇒ 保留用户配置，由逐项预检跳过坏引用。
 * 端侧 Node 与本机 node:fs 同构，此处通过即端侧问题面缩小到文件系统差异。
 * 输出刻意用 ASCII（PS 5.1 控制台 GBK 兼容）。
 * 用法：node tools/check-user-rows-preflight.cjs
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let pass = 0;
let fail = 0;
function check(label, cond, detail) {
  if (cond) {
    pass += 1;
    console.log('[PASS] ' + label);
  } else {
    fail += 1;
    console.log('[FAIL] ' + label + (detail ? ' -- ' + detail : ''));
  }
}

const MOD = path.join(__dirname, '..', 'hostcore', 'app', 'dshm-user-rows.js');
const mod = require(MOD);

// ── 造一个 profile 目录，node_modules 下放"好包/坏包" ──
function makeProfileDir() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-rows-'));
  const profileDir = path.join(home, 'profiles', 'ondevice');
  fs.mkdirSync(path.join(profileDir, 'node_modules'), { recursive: true });
  return { home, profileDir };
}

function makePkg(profileDir, name, pkgJson, files) {
  const dir = path.join(profileDir, 'node_modules', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkgJson));
  for (const rel of files) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '// stub\n');
  }
  return dir;
}

function makeUserRowYamlFixtureParser() {
  return {
    parseDocument(text) {
      if (/selectedPrompts:\s*\[/.test(text) && !/selectedPrompts:\s*\[[^\]]*\]/.test(text)) {
        return { errors: [{ code: 'fixture-yaml-error' }], toJSON() { return null; } };
      }
      const idMatch = /^-\s+id:\s*(['"]?)([^\s'"]+)\1/m.exec(text);
      const row = { id: idMatch ? idMatch[2] : '' };
      const nameMatch = /^\s+name:\s*(['"]?)([^\s'"]+)\1/m.exec(text);
      if (nameMatch) row.name = nameMatch[2];
      const selected = /^\s+selectedPrompts:\s*\[([^\]]*)\]/m.exec(text);
      const replacement = /^\s+replacementText:\s*("(?:[^"\\]|\\.)*")\s*$/m.exec(text);
      const blob = /^\s+longBlob:\s*("(?:[^"\\]|\\.)*")\s*$/m.exec(text);
      if (selected || replacement || blob) {
        row.config = {};
        if (selected) row.config.selectedPrompts = selected[1].split(',').map(value => value.trim()).filter(Boolean);
        if (replacement) row.config.replacementText = JSON.parse(replacement[1]);
        if (blob) row.config.longBlob = JSON.parse(blob[1]);
      }
      const disabled = /^\s+disabled:\s*(true|false)\s*$/m.exec(text);
      if (disabled) row.disabled = disabled[1] === 'true';
      return { errors: [], toJSON() { return [row]; } };
    },
    stringify(value) {
      const row = Array.isArray(value) ? value[0] : value;
      const config = row.config || {};
      const hasRow = typeof row.id === 'string';
      const lines = [];
      if (hasRow) lines.push(`- id: ${JSON.stringify(row.id)}`);
      if (typeof row.name === 'string') lines.push(`${hasRow ? '  ' : ''}name: ${JSON.stringify(row.name)}`);
      if (Object.prototype.hasOwnProperty.call(row, 'config')) lines.push(`${hasRow ? '  ' : ''}config:`);
      const indent = Object.prototype.hasOwnProperty.call(row, 'config') ? (hasRow ? '    ' : '  ') : '';
      if (Array.isArray(config.selectedPrompts)) lines.push(`${indent}selectedPrompts: [${config.selectedPrompts.join(', ')}]`);
      if (typeof config.replacementText === 'string') lines.push(`${indent}replacementText: ${JSON.stringify(config.replacementText)}`);
      if (typeof config.longBlob === 'string') lines.push(`${indent}longBlob: ${JSON.stringify(config.longBlob)}`);
      if (typeof row.disabled === 'boolean') lines.push(`${hasRow ? '  ' : ''}disabled: ${row.disabled}`);
      return lines.join('\n') + '\n';
    }
  };
}

(() => {
  // ── 1. 常量与导出面 ──
  check('导出 composeUserRows', typeof mod.composeUserRows === 'function');
  check('导出 prefilterUserRows', typeof mod.prefilterUserRows === 'function');
  check('导出 userRowLoadable', typeof mod.userRowLoadable === 'function');
  check('导出 userRowDependencyLoadable', typeof mod.userRowDependencyLoadable === 'function');
  check('导出 entryCandidates', typeof mod.entryCandidates === 'function');
  check('导出 writeBootFailMarker', typeof mod.writeBootFailMarker === 'function');
  check('导出 quarantineAfterBootFailure', typeof mod.quarantineAfterBootFailure === 'function');
  check('USER_ROWS_FILENAME 与 dshm-installer 硬编码一致',
    mod.USER_ROWS_FILENAME === '.dshm-plugin-rows.yml',
    `got ${mod.USER_ROWS_FILENAME}`);

  // ── 2. entryCandidates：入口候选解析（Node 语义：exports 优先，无则 main/index.js） ──
  check('仅 main', JSON.stringify(mod.entryCandidates({ main: 'lib/a.js' })) === '["lib/a.js"]',
    JSON.stringify(mod.entryCandidates({ main: 'lib/a.js' })));
  check('无 main 无 exports → index.js', JSON.stringify(mod.entryCandidates({})) === '["index.js"]');
  check('exports 字符串（./ 前缀剥掉）',
    JSON.stringify(mod.entryCandidates({ exports: './b.js' })) === '["b.js"]',
    JSON.stringify(mod.entryCandidates({ exports: './b.js' })));
  check('exports["."] 为对象：node 与 default 条件入口全收（任一缺失即判坏）',
    JSON.stringify(mod.entryCandidates({ exports: { '.': { node: './n.js', default: './d.js' } }, main: 'm.js' }))
      === '["n.js","d.js"]',
    JSON.stringify(mod.entryCandidates({ exports: { '.': { node: './n.js', default: './d.js' } }, main: 'm.js' })));
  check('exports["."] 嵌套 require.default',
    JSON.stringify(mod.entryCandidates({ exports: { '.': { require: { default: './r.js' } } } }))
      === '["r.js"]',
    JSON.stringify(mod.entryCandidates({ exports: { '.': { require: { default: './r.js' } } } })));
  check('main 带 ./ 前缀也剥掉',
    JSON.stringify(mod.entryCandidates({ main: './lib/a.js' })) === '["lib/a.js"]');

  // ── 3. userRowLoadable：单行判定 ──
  {
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'good-main', { main: 'lib/a.js' }, ['lib/a.js']);
    makePkg(profileDir, 'good-default', {}, ['index.js']);
    makePkg(profileDir, 'no-entry', { main: 'lib/missing.js' }, ['lib/a.js']);
    const brokenJson = path.join(profileDir, 'node_modules', 'broken-json');
    fs.mkdirSync(brokenJson, { recursive: true });
    fs.writeFileSync(path.join(brokenJson, 'package.json'), '{oops');

    check('好包（main）→ 空串', mod.userRowLoadable(profileDir, 'good-main') === '',
      mod.userRowLoadable(profileDir, 'good-main'));
    check('好包（index.js 兜底）→ 空串', mod.userRowLoadable(profileDir, 'good-default') === '',
      mod.userRowLoadable(profileDir, 'good-default'));
    const r1 = mod.userRowLoadable(profileDir, 'no-entry');
    check('入口缺失 → 报"入口文件缺失"', r1.includes('入口文件缺失'), r1);
    const r2 = mod.userRowLoadable(profileDir, 'not-installed');
    check('未安装 → 报 package.json 不存在', r2.includes('package.json 不存在'), r2);
    const r3 = mod.userRowLoadable(profileDir, 'broken-json');
    check('坏 JSON → 报解析失败', r3.includes('解析失败'), r3);
  }

  // ── 3b. 依赖可由精确 exports 子路径加载，但顶层插件根入口仍严格 ──
  {
    const { profileDir } = makeProfileDir();
    const sdkManifest = {
      name: '@modelcontextprotocol/sdk', version: '1.32.2', type: 'module',
      exports: {
        '.': { types: './dist/esm/index.d.ts', import: './dist/esm/index.js', require: './dist/cjs/index.js' },
        './client': { types: './dist/esm/client/index.d.ts', import: './dist/esm/client/index.js', require: './dist/cjs/client/index.js' },
        './*': { types: './dist/esm/*.d.ts', import: './dist/esm/*', require: './dist/cjs/*' },
      },
    };
    makePkg(profileDir, '@modelcontextprotocol/sdk', sdkManifest,
      ['dist/esm/client/index.js', 'dist/cjs/client/index.js']);
    const strict = mod.userRowLoadable(profileDir, '@modelcontextprotocol/sdk');
    check('SDK 根 exports 缺 ESM/CJS index 时，顶层根入口仍判缺失',
      strict.includes('入口文件缺失') && strict.includes('dist/esm/index.js') && strict.includes('dist/cjs/index.js'), strict);
    check('SDK 根缺失但精确 ./client runtime targets 存在时，依赖检查通过',
      mod.userRowDependencyLoadable(profileDir, '@modelcontextprotocol/sdk') === '');
    const wildcardOnly = { ...sdkManifest, exports: { '.': sdkManifest.exports['.'], './*': sdkManifest.exports['./*'] } };
    makePkg(profileDir, 'sdk-wildcard-only', wildcardOnly, ['dist/esm/client/index.js']);
    check('exports 通配 target 不展开；只凭 wildcard 不替代精确文件验证',
      mod.userRowDependencyLoadable(profileDir, 'sdk-wildcard-only').includes('入口文件缺失'));

    const metadataOnly = {
      name: 'metadata-only', exports: {
        '.': sdkManifest.exports['.'], './package.json': './package.json',
        './types': { types: './types.d.ts' },
      },
    };
    makePkg(profileDir, 'metadata-only', metadataOnly, ['types.d.ts']);
    check('./package.json 与 .d.ts 不能替代运行时子路径',
      mod.userRowDependencyLoadable(profileDir, 'metadata-only').includes('入口文件缺失'));

    const encodedSeparator = {
      name: 'encoded-separator', exports: {
        '.': sdkManifest.exports['.'], './client%2findex': { import: './dist/esm/client/index.js' },
      },
    };
    makePkg(profileDir, 'encoded-separator', encodedSeparator, ['dist/esm/client/index.js']);
    check('exports key 的编码路径分隔符 fail-closed',
      mod.userRowDependencyLoadable(profileDir, 'encoded-separator').includes('入口文件缺失'));

    const missing = {
      ...sdkManifest,
      exports: { '.': sdkManifest.exports['.'], './client': {
        types: './dist/esm/client/index.d.ts', import: './dist/esm/client/missing.js', require: './dist/cjs/client/missing.js',
      }, './*': sdkManifest.exports['./*'] },
    };
    makePkg(profileDir, 'sdk-exact-missing', missing, []);
    check('根入口与精确公开子路径都缺失时仍判坏',
      mod.userRowDependencyLoadable(profileDir, 'sdk-exact-missing').includes('入口文件缺失'));

    const escaped = {
      ...sdkManifest,
      exports: { '.': sdkManifest.exports['.'], './client': { import: '../../../outside.js' } },
    };
    makePkg(profileDir, 'sdk-export-escape', escaped, []);
    fs.writeFileSync(path.join(path.dirname(profileDir), 'outside.js'), '// must not count\n');
    check('exports target 越界不被视为可加载子路径',
      mod.userRowDependencyLoadable(profileDir, 'sdk-export-escape').includes('入口文件缺失'));

    const encodedTarget = {
      name: 'encoded-target', exports: {
        '.': sdkManifest.exports['.'], './client': { import: './dist/%2e%2e/client.js' },
      },
    };
    makePkg(profileDir, 'encoded-target', encodedTarget, ['dist/client.js']);
    check('exports target 的编码路径控制符 fail-closed',
      mod.userRowDependencyLoadable(profileDir, 'encoded-target').includes('入口文件缺失'));
  }

  // ── 3c. 行 id ≠ 包名：bundle patch 别名解析（飞书 #135 / codex-subscription） ──
  {
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'dsh-codex-subscription', {
      name: 'dsh-codex-subscription',
      type: 'module',
      main: './lib/index.js',
      exports: { '.': './lib/index.js' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }, ['lib/index.js']);
    fs.writeFileSync(path.join(profileDir, 'node_modules', 'dsh-codex-subscription', 'cordis.patch.yml'),
      "# bundle patch\n- insert:\n    - id: codex-subscription\n      name: 'dsh-codex-subscription'\n");
    const resolved = mod.resolveRowPackage(profileDir, 'codex-subscription');
    check('bundle patch 别名解析到实际包目录',
      resolved !== null && resolved.name === 'dsh-codex-subscription' && resolved.via === 'bundle-patch',
      JSON.stringify(resolved));
    check('userRowLoadableById 对别名行放行', mod.userRowLoadableById(profileDir, 'codex-subscription') === '',
      mod.userRowLoadableById(profileDir, 'codex-subscription'));
    const rows = '# 账本\n- id: codex-subscription\n  disabled: false\n';
    const pre = mod.prefilterUserRows(rows, profileDir);
    check('prefilter 保留 codex-subscription 行', pre.dropped.length === 0
      && pre.keptText.includes('- id: codex-subscription') && pre.keptText.includes('disabled: false'),
      JSON.stringify(pre));
    fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '# seed\n');
    fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), rows);
    const logs = [];
    const diags = [];
    mod.composeUserRows(profileDir, { log: (m) => logs.push(m), diag: (m) => diags.push(m) });
    const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
    check('compose 后托管块保留 codex-subscription', patch.includes('- id: codex-subscription')
      && patch.includes('disabled: false'), patch);
    check('不再误报 codex-subscription 包不完整', !diags.some((d) => d.includes('codex-subscription')),
      JSON.stringify(diags));
    check('账本原件保持不变', fs.readFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), 'utf8') === rows);
    // 别名目标包半残时必须拒绝，且原因指向真实包目录
    fs.unlinkSync(path.join(profileDir, 'node_modules', 'dsh-codex-subscription', 'lib', 'index.js'));
    const broken = mod.userRowLoadableById(profileDir, 'codex-subscription');
    check('别名目标入口缺失时拒绝并指真实目录',
      broken.includes('入口文件缺失') && broken.includes('node_modules/dsh-codex-subscription'), broken);
  }

  // ── 3c. seedRowIds 嵌套 insert + 别名路径安全 + 非标准缩进解析 ──
  {
    const ids = mod.seedRowIds([
      '- id: top-row',
      '- insert:',
      '    - id: nested-row',
      "      name: 'nested-pkg'",
      '      config:',
      '        - id: should-not-count',
      '- id: another-top',
    ].join('\n'));
    check('seedRowIds 收顶层 id', ids.has('top-row') && ids.has('another-top'), Array.from(ids).join(','));
    check('seedRowIds 收 insert 子行 id', ids.has('nested-row'), Array.from(ids).join(','));
    check('seedRowIds 不把 config 内数组 id 当行', !ids.has('should-not-count'), Array.from(ids).join(','));
    const { profileDir } = makeProfileDir();
    const pre = mod.prefilterUserRows('- id: nested-row\n  disabled: false\n', profileDir, ids);
    check('嵌套 insert 种子的仅启停行不被误删', pre.dropped.length === 0 && pre.keptText.includes('nested-row'),
      JSON.stringify(pre));
    const odd = mod.bundlePatchAliases("- insert:\n    -  id: odd-row\n       name: 'odd-pkg'\n");
    check('bundlePatchAliases 容忍减号后多空格缩进', odd.get('odd-row') === 'odd-pkg', JSON.stringify([...odd]));
    makePkg(profileDir, 'evil-pkg', {
      name: 'evil-pkg',
      main: 'lib/index.js',
      dsh: { bundle: { patch: 'cordis.patch.yml' } },
    }, ['lib/index.js']);
    fs.writeFileSync(path.join(profileDir, 'node_modules', 'evil-pkg', 'cordis.patch.yml'),
      "- insert:\n    - id: evil-row\n      name: '../../escape'\n");
    const evil = mod.resolveRowPackage(profileDir, 'evil-row');
    check('bundle patch 的越界别名被拒绝', evil === null, JSON.stringify(evil));
  }

  // ── 4. prefilterUserRows：块解析（注释/disabled 续行/多包） ──
  {
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'pkg-a', { main: 'lib/a.js' }, ['lib/a.js']);
    makePkg(profileDir, 'pkg-c', { main: 'lib/c.js' }, ['lib/c.js']);
    const rows = [
      '# 手写注释，必须原样保留',
      '- id: pkg-a',
      '  disabled: true',
      '',
      '- id: pkg-b    # 未安装，必须被跳过',
      '- id: pkg-c',
    ].join('\n');
    const { keptText, dropped } = mod.prefilterUserRows(rows, profileDir);
    check('好包块保留（含 disabled 续行）', keptText.includes('- id: pkg-a') && keptText.includes('disabled: true'), keptText);
    check('注释保留', keptText.includes('# 手写注释'), keptText);
    check('坏包跳过且只跳一个', dropped.length === 1 && dropped[0].id === 'pkg-b',
      JSON.stringify(dropped));
    check('坏包原因可读', dropped.length === 1 && dropped[0].reason.length > 0,
      JSON.stringify(dropped));
    check('好包 pkg-c 保留', keptText.includes('- id: pkg-c'), keptText);
  }

  // ── 5. composeUserRows 端到端：一好一坏 → patch 只含好行 ──
  {
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'pkg-a', { main: 'lib/a.js' }, ['lib/a.js']);
    fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '# seed\n- id: dsh-web-app\n');
    fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'),
      '- id: pkg-a\n- id: pkg-b\n');
    const logs = [];
    const diags = [];
    mod.composeUserRows(profileDir, { log: (m) => logs.push(m), diag: (m) => diags.push(m) });
    const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
    check('patch 含种子', patch.includes('- id: dsh-web-app'), patch);
    check('patch 含好行', patch.includes('- id: pkg-a'), patch);
    check('patch 不含坏行', !patch.includes('pkg-b'), patch);
    check('patch 含 BEGIN/END 标记', patch.includes(mod.USER_ROWS_BEGIN) && patch.includes(mod.USER_ROWS_END), patch);
    check('diag 留取证（预检跳行）', diags.some((d) => d.includes('pkg-b') && d.includes('预检')), JSON.stringify(diags));
    check('log 提示跳过数量', logs.some((l) => l.includes('1 行')), JSON.stringify(logs));
  }

  // ── 5b. 同 id 插件配置与启停账本合成：config 留存，disabled 以账本为准 ──
  {
    const packageId = '@homily/dsh-quick-launcher';
    const special = '$& $1 $` $\' literal';
    const blob = 'x'.repeat(24000);
    const yaml = makeUserRowYamlFixtureParser();
    const cases = [
      {
        name: '生成托管块',
        previous: (rows) => `# seed\n${rows.USER_ROWS_BEGIN}\n- id: '${packageId}'\n  config:\n    selectedPrompts: [alpha.md, beta.md]\n    replacementText: ${JSON.stringify(special)}\n    longBlob: ${JSON.stringify(blob)}\n  disabled: true\n${rows.USER_ROWS_END}\n`,
        disabled: false
      },
      {
        name: '设置页 YAML 重写丢注释且存在旧重复行',
        previous: () => `# seed\n- id: '${packageId}'\n  config:\n    selectedPrompts: [alpha.md, beta.md]\n    replacementText: ${JSON.stringify(special)}\n    longBlob: ${JSON.stringify(blob)}\n- id: '${packageId}'\n  disabled: true\n- id: unrelated-config\n  config:\n    enabled: true\n`,
        disabled: false
      },
      {
        name: 'disabled 账本覆盖旧启用状态',
        previous: () => `# seed\n- id: '${packageId}'\n  config:\n    selectedPrompts: [alpha.md, beta.md]\n    replacementText: ${JSON.stringify(special)}\n    longBlob: ${JSON.stringify(blob)}\n  disabled: false\n`,
        disabled: true
      },
      {
        name: '坏 YAML 配置不阻断启动',
        previous: () => `# seed\n- id: '${packageId}'\n  config:\n    selectedPrompts: [unterminated\n`,
        disabled: false,
        malformed: true
      }
    ];
    for (const scenario of cases) {
      const { profileDir } = makeProfileDir();
      makePkg(profileDir, packageId, { main: 'client.js' }, ['client.js']);
      const seed = '# seed\n- id: dsh-web-app\n';
      const ledger = `- id: '${packageId}'\n  disabled: ${scenario.disabled}\n`;
      fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), seed);
      fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), ledger);
      const logs = [];
      mod.composeUserRows(profileDir, {
        yaml,
        prevPatchText: scenario.previous(mod),
        log: message => logs.push(message),
        diag: () => {}
      });
      const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
      const occurrences = patch.split(`- id: '${packageId}'`).length - 1;
      const row = patch.slice(patch.indexOf(`- id: '${packageId}'`));
      check(`${scenario.name}：同 id 只输出一条`, occurrences === 1, patch);
      check(`${scenario.name}：账本 disabled 意图保留`, row.includes(`disabled: ${scenario.disabled}`), row);
      if (scenario.malformed) {
        check(`${scenario.name}：畸形 config 被跳过并留出诊断`, !row.includes('selectedPrompts:') && logs.some(message => message.includes('跳过无法解析')),
          JSON.stringify({ row: row.slice(0, 180), logs }));
      } else {
        check(`${scenario.name}：Prompt 选择、特殊替换符与长配置保留`,
          row.includes('selectedPrompts: [alpha.md, beta.md]')
            && row.includes(JSON.stringify(special)) && row.includes(JSON.stringify(blob)),
          row.slice(0, 350));
      }
      if (scenario.name.includes('注释')) {
        check(`${scenario.name}：非托管外来配置仍被携带`, patch.includes('- id: unrelated-config'), patch);
      }
    }
  }

  // ── 5c. 托管块里的 bundle config（无 ledger 行）仅在包仍声明且可加载时保留 ──
  {
    const entryId = 'dsh-quick-launcher';
    const moduleName = '@homily/dsh-quick-launcher';
    const yaml = makeUserRowYamlFixtureParser();
    const configRows = [
      {
        name: '真实非账本 bundle config', packageDeclared: true, packagePresent: true,
        seed: '# seed\n- id: dsh-web-app\n', row: `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [README-ALPHA.md]\n`
      },
      {
        name: '显式禁用 bundle config 不被意外启用', packageDeclared: true, packagePresent: true,
        seed: '# seed\n- id: dsh-web-app\n', row: `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [README-ALPHA.md]\n  disabled: true\n`, expectedDisabled: true
      },
      {
        name: '卸载后不恢复失效 bundle config', packageDeclared: false, packagePresent: false,
        seed: '# seed\n- id: dsh-web-app\n', row: `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [README-ALPHA.md]\n`
      },
      {
        name: 'seed insert 的 id 不被 managed carry 覆盖', packageDeclared: true, packagePresent: true,
        seed: `# seed\n- insert:\n    - id: ${entryId}\n`, row: `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [README-ALPHA.md]\n`
      }
    ];
    for (const scenario of configRows) {
      const { profileDir } = makeProfileDir();
      if (scenario.packagePresent) makePkg(profileDir, moduleName, { name: moduleName, main: 'client.js' }, ['client.js']);
      const profilePackage = scenario.packageDeclared
        ? { dependencies: {}, dsh: { profile: { bundles: [moduleName] } } }
        : { dependencies: {}, dsh: { profile: { bundles: [] } } };
      fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify(profilePackage));
      fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), scenario.seed);
      fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), '- id: dsh-pet\n  disabled: true\n');
      const previous = `${scenario.seed}\n${mod.USER_ROWS_BEGIN}\n${scenario.row}${mod.USER_ROWS_END}\n`;
      mod.composeUserRows(profileDir, { yaml, prevPatchText: previous, log: () => {}, diag: () => {} });
      const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
      const carried = new RegExp(`^-\\s+id:\\s*["']?${entryId}["']?\\s*$`, 'm').test(patch);
      if (scenario.expectedDisabled === true) {
        check(`${scenario.name}：config 与 disabled 都保留`, carried && patch.includes('selectedPrompts: [README-ALPHA.md]') && patch.includes('disabled: true'), patch);
      } else if (scenario.packageDeclared && scenario.packagePresent && !scenario.seed.includes(entryId)) {
        check(`${scenario.name}：Prompt config 和 package name 作为一行 carry`, carried
          && patch.includes(`name: "${moduleName}"`) && patch.includes('selectedPrompts: [README-ALPHA.md]'), patch);
        check(`${scenario.name}：默认启用状态不被合成禁用`, !/^- id: dsh-quick-launcher\n(?:[^\n]*\n)*?  disabled: true/m.test(patch), patch);
      } else {
        check(`${scenario.name}：失效/seed config 未被额外 carry`, !carried, patch);
      }
    }
  }

  // Duplicate managed rows follow the loader's last-valid-config semantics, with the last explicit disabled flag.
  {
    const entryId = 'dsh-quick-launcher';
    const moduleName = '@homily/dsh-quick-launcher';
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, moduleName, { name: moduleName, main: 'client.js' }, ['client.js']);
    fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({
      dsh: { profile: { bundles: [moduleName] } }
    }));
    fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '# seed\n- id: dsh-web-app\n');
    fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), '- id: dsh-pet\n  disabled: true\n');
    const previous = `# seed\n${mod.USER_ROWS_BEGIN}\n`
      + `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [old.md]\n`
      + `- id: ${entryId}\n  name: "${moduleName}"\n  config:\n    selectedPrompts: [new.md]\n  disabled: true\n${mod.USER_ROWS_END}\n`;
    mod.composeUserRows(profileDir, { yaml: makeUserRowYamlFixtureParser(), prevPatchText: previous, log: () => {}, diag: () => {} });
    const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
    const occurrenceCount = patch.split('\n').filter(line => /^-\s+id:\s*["']?dsh-quick-launcher["']?\s*$/.test(line)).length;
    const rowStart = patch.search(/^-\s+id:\s*["']?dsh-quick-launcher["']?\s*$/m);
    const qlRow = rowStart < 0 ? '' : patch.slice(rowStart).split(/\n(?=-\s)/)[0];
    check('重复托管配置只保留最后一条有效 config', occurrenceCount === 1
      && patch.includes('selectedPrompts: [new.md]') && !patch.includes('selectedPrompts: [old.md]'), patch);
    check('重复托管配置保留最后显式 disabled', qlRow.includes('disabled: true'), qlRow);
  }

  {
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, '@example/good', { main: 'index.js' }, ['index.js']);
    const rowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
    const patchPath = path.join(profileDir, 'cordis.patch.yml');
    const intent = '- id: @example/good\n  disabled: false\n- id: missing-addon\n  disabled: false\n';
    fs.writeFileSync(rowsPath, intent);
    for (let boot = 1; boot <= 2; boot++) {
      fs.writeFileSync(patchPath, '# seed\n');
      mod.composeUserRows(profileDir, { log() {}, diag() {} });
      check(`第 ${boot} 次启动完整保留启停原件`, fs.readFileSync(rowsPath, 'utf8') === intent);
      const patch = fs.readFileSync(patchPath, 'utf8');
      check(`第 ${boot} 次启动只加载可用插件且保留显式启用`, patch.includes("- id: '@example/good'\n  disabled: false") && !patch.includes('missing-addon'), patch);
    }
  }

  // ── 6. composeUserRows：全坏 → patch 不写入（保持纯种子） ──
  {
    const { profileDir } = makeProfileDir();
    fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '# seed only\n');
    fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), '- id: pkg-b\n');
    const logs = [];
    mod.composeUserRows(profileDir, { log: (m) => logs.push(m), diag: () => {} });
    const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
    check('全坏 → patch 保持纯种子', patch === '# seed only\n', JSON.stringify(patch));
    check('全坏 → log 说明不拼接', logs.some((l) => l.includes('不拼接')), JSON.stringify(logs));
  }

  // ── 7. composeUserRows：无 rows 文件 → 原样返回（不炸） ──
  {
    const { profileDir } = makeProfileDir();
    const patchPath = path.join(profileDir, 'cordis.patch.yml');
    const seed = '# seed\n';
    const rows = '- id: known\n  name: known\n  name: duplicate\n';
    makePkg(profileDir, 'known', { main: 'index.js' }, ['index.js']);
    const rowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
    fs.writeFileSync(patchPath, seed);
    fs.writeFileSync(rowsPath, rows);
    let checked = false;
    mod.composeUserRows(profileDir, { validatePatch(text) { checked = text.includes('name: duplicate'); return false; } });
    check('无效合成配置未覆盖种子及用户原件', checked && fs.readFileSync(patchPath, 'utf8') === seed && fs.readFileSync(rowsPath, 'utf8') === rows);
  }
  {
    const { profileDir } = makeProfileDir();
    fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '# seed\n');
    let threw = false;
    try {
      mod.composeUserRows(profileDir, { log: () => {}, diag: () => {} });
    } catch (e) {
      threw = true;
    }
    check('无 rows 文件不抛错', !threw);
  }

  // ── 8. writeBootFailMarker + quarantineAfterBootFailure：自愈闭环 ──
  {
    const { home, profileDir } = makeProfileDir();
    const rowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
    fs.writeFileSync(rowsPath, '- id: pkg-a\n');

    // 无标记 → no-op（rows 不动）
    const diags1 = [];
    mod.quarantineAfterBootFailure(profileDir, home, { log: () => {}, diag: (m) => diags1.push(m) });
    check('无标记 → 用户行不动', fs.existsSync(rowsPath));
    check('无标记 → 不产生自愈日志', diags1.length === 0, JSON.stringify(diags1));

    // homeDir 空串 → no-op（fail 早期场景防御）
    mod.writeBootFailMarker('', 'BOOT_10', 'x');
    let threw = false;
    try {
      mod.quarantineAfterBootFailure(profileDir, '', { log: () => {}, diag: () => {} });
    } catch (e) {
      threw = true;
    }
    check('homeDir 空串不抛错', !threw);

    // 写标记 → 保留 rows 原件与内容 + 清标记 + diag 取证
    mod.writeBootFailMarker(home, 'BOOT_40_PROFILE_BOOT', 'loader import failed');
    const markerPath = path.join(home, '.dshm-boot-failed');
    check('标记已写入', fs.existsSync(markerPath));
    const diags2 = [];
    mod.quarantineAfterBootFailure(profileDir, home, { log: () => {}, diag: (m) => diags2.push(m) });
    check('自愈后原 rows 文件仍在', fs.existsSync(rowsPath));
    check('rows 内容逐字保留', fs.readFileSync(rowsPath, 'utf8') === '- id: pkg-a\n');
    const leftovers = fs.readdirSync(profileDir).filter((n) => n.startsWith('.dshm-plugin-rows.yml.quarantine-'));
    check('不生成 rows 隔离副本', leftovers.length === 0, JSON.stringify(leftovers));
    check('标记已删除（自愈只触发一次）', !fs.existsSync(markerPath));
    check('diag 说明失败原因与配置保留', diags2.length === 1
      && diags2[0].includes('BOOT_40_PROFILE_BOOT') && diags2[0].includes('启动自愈')
      && diags2[0].includes('均保留'), JSON.stringify(diags2));

    // 二次调用（标记已清）→ no-op，内容保持不变
    mod.quarantineAfterBootFailure(profileDir, home, { log: () => {}, diag: () => {} });
    check('自愈幂等（rows 内容不变）', fs.readFileSync(rowsPath, 'utf8') === '- id: pkg-a\n');
  }

  // ── 9. sanitizeDependencies：profile package.json 的坏依赖行移除 ──
  // 【为什么连 package.json 也要管】dsh-app-boot 的 resolveModuleFallbackEntries
  // （0.1.6 树 lib/index.js:579-604）把 profile package.json 的 dependencies/
  // peerDependencies 逐个变成 loader 可见的 import 入口——旧版 mergeDependencies
  // 写入的 dshmarket 行就是 BOOT_ERR 的真源（patch 被种子覆盖，package.json 不覆盖）。
  {
    check('导出 sanitizeDependencies', typeof mod.sanitizeDependencies === 'function');
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'good-dep', { main: 'lib/a.js' }, ['lib/a.js']);
    makePkg(profileDir, 'half-dep', { main: 'lib/missing.js' }, []);
    makePkg(profileDir, 'peer-half', { main: 'lib/missing.js' }, []);
    makePkg(profileDir, 'root-missing-with-subpath', {
      name: 'root-missing-with-subpath', exports: {
        '.': { import: './dist/esm/index.js', require: './dist/cjs/index.js' },
        './client': { import: './dist/esm/client/index.js', require: './dist/cjs/client/index.js' },
      },
    }, ['dist/esm/client/index.js', 'dist/cjs/client/index.js']);
    const pkgPath = path.join(profileDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify({
      name: 'ondevice',
      dependencies: { 'good-dep': '^1.0.0', 'half-dep': '^2.0.0', 'root-missing-with-subpath': '^1.0.0' },
      peerDependencies: { 'peer-half': '^3.0.0' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }, null, 2));
    const diags = [];
    const out = mod.sanitizeDependencies(profileDir, {
      log: () => {},
      diag: (m) => diags.push(m),
      seedBundles: ['@deepseek-ai/dsh-base'],
    });
    const after = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    check('坏 dependencies 行移除', after.dependencies['half-dep'] === undefined, JSON.stringify(after.dependencies));
    check('direct loader dependency 根入口缺失仍移除（即使 exact 子路径可用）',
      after.dependencies['root-missing-with-subpath'] === undefined, JSON.stringify(after.dependencies));
    check('好 dependencies 行保留', after.dependencies['good-dep'] === '^1.0.0', JSON.stringify(after.dependencies));
    check('坏 peerDependencies 行移除', after.peerDependencies['peer-half'] === undefined, JSON.stringify(after.peerDependencies));
    check('其他字段不动（bundles 保留）', after.dsh.profile.bundles[0] === '@deepseek-ai/dsh-base', JSON.stringify(after.dsh));
    check('移除清单可读', out.removed.length === 3
      && out.removed.some((r) => r.id === 'half-dep') && out.removed.some((r) => r.id === 'peer-half')
      && out.removed.some((r) => r.id === 'root-missing-with-subpath'),
      JSON.stringify(out.removed));
    check('diag 留取证', diags.some((d) => d.includes('half-dep') && d.includes('入口文件缺失')), JSON.stringify(diags));
  }
  {
    // 无 package.json / 无 dependencies → no-op 不炸
    const { profileDir } = makeProfileDir();
    let threw = false;
    try {
      mod.sanitizeDependencies(profileDir, { log: () => {}, diag: () => {} });
    } catch (e) {
      threw = true;
    }
    check('sanitize 无 package.json 不抛错', !threw);
  }

  // ── 10. quarantine：任何启动失败都必须保留 package.json 与全部用户依赖 ──
  {
    const { home, profileDir } = makeProfileDir();
    const pkgPath = path.join(profileDir, 'package.json');
    const pkgText = JSON.stringify({
      name: 'ondevice',
      dependencies: { stale: '^1.0.0' },
      peerDependencies: { peer: '^2.0.0' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }, null, 2) + '\n';
    fs.writeFileSync(pkgPath, pkgText);
    fs.writeFileSync(path.join(profileDir, '.dshm-plugin-rows.yml'), '- id: pkg-a\n');
    fs.writeFileSync(path.join(home, 'cordis.patch.yml'), '- id: user-home-row\n');
    const invalidOverlay = '- id: first\n  name: first\n  name: second\n';
    const overlayPath = path.join(profileDir, 'cordis.patch.yml');
    fs.writeFileSync(overlayPath, invalidOverlay);
    mod.writeBootFailMarker(home, 'BOOT_45_PROFILE_START', 'YAMLParseError: Map keys must be unique at line 3, column 3');
    const diags = [];
    mod.quarantineAfterBootFailure(profileDir, home, { log: () => {}, diag: (m) => diags.push(m) });
    check('quarantine 后 package.json 字节保持', fs.readFileSync(pkgPath, 'utf8') === pkgText);
    check('重复键启动失败时保留原 overlay 取证', fs.readFileSync(overlayPath, 'utf8') === invalidOverlay);
    const rowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
    check('quarantine 后 rows 保留', fs.readFileSync(rowsPath, 'utf8') === '- id: pkg-a\n');
    const homePatch = path.join(home, 'cordis.patch.yml');
    check('quarantine 后 home patch 保留', fs.readFileSync(homePatch, 'utf8') === '- id: user-home-row\n');
    check('不生成 package.json 隔离副本', !fs.readdirSync(profileDir).some((n) => n.startsWith('package.json.quarantine-')));
    check('diag 明确说明用户配置保留', diags.some((d) => d.includes('均保留')));
  }

  // ── 11. sanitizeHomePatch：home 层 cordis.patch.yml 的坏行隔离 ──
  // 【为什么需要第三层】readProfilePatches（0.1.6 树 dsh-app-boot lib/index.js:1010）
  // 每次启动都把 $DSH_HOME/cordis.patch.yml 读进 patch 栈；真机实证（批次备注十一
  // 第三轮）：rows 隔离 + dependencies 清空后 BOOT_ERR 原样复现 ⇒ home 层是
  // 唯一在场源。home 层不在 profile 目录里，种子覆盖/依赖预检都够不着它。
  {
    check('导出 sanitizeHomePatch', typeof mod.sanitizeHomePatch === 'function');
    // 坏名命中：home patch 文本含半残包名 → 整体改名隔离
    {
      const { home, profileDir } = makeProfileDir();
      makePkg(profileDir, 'halfmarket', { main: 'lib/missing.js' }, []);
      const homePatch = path.join(home, 'cordis.patch.yml');
      fs.writeFileSync(homePatch, '- id: dsh-market\n  name: halfmarket\n');
      const diags = [];
      const out = mod.sanitizeHomePatch(profileDir, home, { log: () => {}, diag: (m) => diags.push(m) });
      check('home patch 坏名命中后原文件消失', !fs.existsSync(homePatch));
      const q = fs.readdirSync(home).filter((n) => n.startsWith('cordis.patch.yml.quarantine-'));
      check('home patch 改名隔离（保数据不删）', q.length === 1, JSON.stringify(fs.readdirSync(home)));
      check('返回 quarantined=true', out.quarantined === true, JSON.stringify(out));
      check('diag 说明 home 层隔离与坏名', diags.some((d) => d.includes('home') && d.includes('halfmarket')), JSON.stringify(diags));
    }
    // name 字段引用 node_modules 里不存在的包 → 也隔离（防"行在包不在"死锁）
    {
      const { home, profileDir } = makeProfileDir();
      const homePatch = path.join(home, 'cordis.patch.yml');
      fs.writeFileSync(homePatch, '- id: ghost\n  name: ghost-pkg\n');
      const out = mod.sanitizeHomePatch(profileDir, home, { log: () => {}, diag: () => {} });
      check('幽灵包名（node_modules 不存在）也隔离', out.quarantined === true && !fs.existsSync(homePatch), JSON.stringify(out));
    }
    // 好包名/纯 {id, disabled} 行 → 不动
    {
      const { home, profileDir } = makeProfileDir();
      makePkg(profileDir, 'goodmarket', { main: 'lib/a.js' }, ['lib/a.js']);
      const homePatch = path.join(home, 'cordis.patch.yml');
      fs.writeFileSync(homePatch, '- id: goodmarket\n  name: goodmarket\n- id: other\n  disabled: true\n');
      const out = mod.sanitizeHomePatch(profileDir, home, { log: () => {}, diag: () => {} });
      check('好包与纯禁用行不动 home patch', out.quarantined === false && fs.existsSync(homePatch), JSON.stringify(out));
    }
    {
      const { home, profileDir } = makeProfileDir();
      makePkg(profileDir, '@scope/changed', { main: 'entry.js' }, ['entry.js']);
      fs.writeFileSync(path.join(home, 'cordis.patch.yml'), '# @scope/changed\n');
      check('scoped text reference starts healthy', !mod.sanitizeHomePatch(profileDir, home).quarantined);
      fs.unlinkSync(path.join(profileDir, 'node_modules/@scope/changed/entry.js'));
      const out = mod.sanitizeHomePatch(profileDir, home);
      check('changed entry detected even in a comment', out.hits?.join() === '@scope/changed');
    }
    // 无 home patch → no-op 不炸
    {
      const { home, profileDir } = makeProfileDir();
      let threw = false;
      try {
        mod.sanitizeHomePatch(profileDir, home, { log: () => {}, diag: () => {} });
      } catch (e) {
        threw = true;
      }
      check('无 home patch 不抛错', !threw);
    }
  }

  // ── 12. quarantineBrokenPackages：半残包目录改名（卫生措施） ──
  // 行被清干净后目录只是残留；但任何未来机制再引用它都会回到同一死锁，
  // 且目录本身是"已装坏"的取证现场——改名隔离比留着或删除都稳。
  {
    check('导出 quarantineBrokenPackages', typeof mod.quarantineBrokenPackages === 'function');
    const { profileDir } = makeProfileDir();
    makePkg(profileDir, 'halfmarket', { main: 'lib/missing.js' }, []);
    makePkg(profileDir, 'goodmarket', { main: 'lib/a.js' }, ['lib/a.js']);
    const sdk = {
      name: '@modelcontextprotocol/sdk', version: '1.32.2', type: 'module',
      exports: {
        '.': { types: './dist/esm/index.d.ts', import: './dist/esm/index.js', require: './dist/cjs/index.js' },
        './client': { types: './dist/esm/client/index.d.ts', import: './dist/esm/client/index.js', require: './dist/cjs/client/index.js' },
        './*': { types: './dist/esm/*.d.ts', import: './dist/esm/*', require: './dist/cjs/*' },
      },
    };
    makePkg(profileDir, '@modelcontextprotocol/sdk', sdk, ['dist/esm/client/index.js', 'dist/cjs/client/index.js']);
    makePkg(profileDir, 'sdk-consumer', { main: 'index.js', dependencies: { '@modelcontextprotocol/sdk': '^1.32.2' } }, ['index.js']);
    makePkg(profileDir, 'sdk-exact-missing', {
      name: 'sdk-exact-missing', exports: {
        '.': { import: './dist/esm/index.js', require: './dist/cjs/index.js' },
        './client': { import: './dist/esm/client/missing.js', require: './dist/cjs/client/missing.js' },
      },
    }, []);
    fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({
      name: 'ondevice', dependencies: { 'sdk-consumer': '1.0.0' }, dsh: { profile: { bundles: ['sdk-consumer'] } },
    }, null, 2));
    const directPreflight = mod.sanitizeDependencies(profileDir, { log: () => {}, diag: () => {} });
    check('启动依赖预检只判 direct consumer 根，不删其传递 SDK',
      directPreflight.removed.length === 0 && JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8')).dependencies['sdk-consumer'] === '1.0.0');
    const diags = [];
    const out = mod.quarantineBrokenPackages(profileDir, { log: () => {}, diag: (m) => diags.push(m) });
    const names = fs.readdirSync(path.join(profileDir, 'node_modules'));
    check('半残目录已改名', names.some((n) => n.startsWith('halfmarket.dshm-broken-')), JSON.stringify(names));
    check('好包目录不动', names.includes('goodmarket'), JSON.stringify(names));
    check('精确 exports 子路径有效的传递 SDK 不被启动隔离',
      fs.existsSync(path.join(profileDir, 'node_modules', '@modelcontextprotocol', 'sdk', 'package.json')), JSON.stringify(names));
    check('根与精确 exports 都缺失的依赖仍被启动隔离',
      names.some((n) => n.startsWith('sdk-exact-missing.dshm-broken-')), JSON.stringify(names));
    check('返回坏包名单', Array.isArray(out.quarantined) && out.quarantined.some((n) => n === 'halfmarket'), JSON.stringify(out));
    check('diag 留取证', diags.some((d) => d.includes('halfmarket')), JSON.stringify(diags));
    // 幂等：再跑一遍不叠加
    mod.quarantineBrokenPackages(profileDir, { log: () => {}, diag: () => {} });
    const again = fs.readdirSync(path.join(profileDir, 'node_modules')).filter((n) => n.startsWith('halfmarket.dshm-broken-'));
    check('半残目录隔离幂等（不叠加）', again.length === 1, JSON.stringify(again));
    // 无 node_modules → no-op 不炸
    {
      const { profileDir: pd } = makeProfileDir();
      let threw = false;
      try {
        mod.quarantineBrokenPackages(path.join(pd, 'nope'), { log: () => {}, diag: () => {} });
      } catch (e) {
        threw = true;
      }
      check('无 node_modules 不抛错', !threw);
    }
  }

  // 顶层安装事务仍按 Cordis 根入口严格校验，只有 job.depth>0 才走依赖子路径判据。
  // 2026-12-22 重构：内联三元收敛为 placementLoadabilityReason(profileDir, packageName, job, dest)
  // 辅助判据；锚点从内联表达式改为辅助函数名 + 两处调用点，契约不变（depth 0 严格根入口，
  // 非零深度只校验依赖子路径存在性）。
  {
    const installer = fs.readFileSync(path.join(__dirname, '..', 'hostcore', 'app', 'dshm-installer.js'), 'utf8');
    const helperDefined = /function\s+placementLoadabilityReason\(profileDir, packageName, job, dest\)/.test(installer);
    const depthZeroStrict = /!\s*job\s*\|\|\s*job\.depth === 0\)/.test(installer);
    const rootEntryLoadable = /return\s+userRowLoadable\(profileDir, packageName\)/.test(installer);
    const depExists = /fs\.existsSync\(path\.join\(dest, 'package\.json'\)\)/.test(installer);
    const callResolved = /placementLoadabilityReason\(profileDir, resolved\.name, job, dest\)/.test(installer);
    const callFinal = /placementLoadabilityReason\(profileDir, finalName, job, finalDest\)/.test(installer);
    check('installer 以 depth 区分根插件与传递依赖入口校验',
      helperDefined && depthZeroStrict && rootEntryLoadable && depExists && callResolved && callFinal);
  }

  // ── 13. quarantine 不应因普通启动失败而隔离 home patch ──
  {
    const { home, profileDir } = makeProfileDir();
    makePkg(profileDir, 'halfmarket', { main: 'lib/missing.js' }, []);
    const patchPath = path.join(home, 'cordis.patch.yml');
    const patchText = '- id: any\n  disabled: true\n';
    fs.writeFileSync(patchPath, patchText);
    mod.writeBootFailMarker(home, 'BOOT_40_PROFILE_BOOT', 'boom');
    const diags = [];
    mod.quarantineAfterBootFailure(profileDir, home, { log: () => {}, diag: (m) => diags.push(m) });
    check('自愈时 home patch 原样保留', fs.readFileSync(patchPath, 'utf8') === patchText);
    const homeQ = fs.readdirSync(home).filter((n) => n.startsWith('cordis.patch.yml.quarantine-'));
    check('不生成 home patch 隔离副本', homeQ.length === 0, JSON.stringify(homeQ));
    const pkgQ = fs.readdirSync(path.join(profileDir, 'node_modules')).filter((n) => n.startsWith('halfmarket.dshm-broken-'));
    check('半残包目录仍隔离', pkgQ.length === 1, JSON.stringify(fs.readdirSync(path.join(profileDir, 'node_modules'))));
    check('自愈 diag 明确保留配置', diags.some((d) => d.includes('均保留')), JSON.stringify(diags));
  }

  // ── 14. sanitizeDependencies 洗 bundles：dsh.profile.bundles 的坏行移除 ──
  // 【第四落点】loadProfileDirectory（0.1.6 树 dsh-app-boot lib/index.js:917-920）
  // 把 bundles 列表逐个 resolveBundleDir + 读 dsh.bundle.patch——真机实证（批次
  // 备注十一第四轮）：目录被隔离后错误提前到 "cannot resolve profile bundle
  // dshmarket"——旧版安装把用户包写进了 bundles，而 ensureProfile 的 merge
  // 刻意保留现有 bundles（当时认为是用户自己加的）。判据：种子 bundles
  // （io.seedBundles）白名单保留；其余必须在 node_modules 里可解析且有
  // dsh.bundle.patch 声明 + patch 文件存在（与 loadProfileDirectory 同语义）。
  {
    const { profileDir } = makeProfileDir();
    /*
     * 【fixture 必须像真 bundle（2026-09-26 修正）】`good-bundle` 原先只写
     * `dsh.bundle.patch`，**没有 main、也没有 JS 入口**——那是 2026-09-24 加
     * "补入口判据"之前的写法。加判据后它按设计被判为半残（bundle 悬空引用会让
     * setBundleEnabled 恒报 cannot resolve），于是本断言开始红。
     * 红的是**fixture 陈旧**，不是判据错：核心树里 9 个声明 dsh.bundle.patch 的包
     * **全部**有 `main: lib/index.js`（实测），所以这里也补上真实入口。
     */
    makePkg(profileDir, 'good-bundle',
      { main: 'lib/index.js', dsh: { bundle: { patch: 'cordis.patch.yml' } } },
      ['lib/index.js', 'cordis.patch.yml']);
    // 【入口判据的负测试】声明齐全但 JS 入口缺失 ⇒ 仍须移除（防止判据被静默丢掉）
    makePkg(profileDir, 'bundle-no-entry',
      { main: 'lib/index.js', dsh: { bundle: { patch: 'cordis.patch.yml' } } },
      ['cordis.patch.yml']);
    // 【候选链语义】main 不写扩展名（靠 require 补 .js）⇒ 任一候选可解析即通过
    makePkg(profileDir, 'bundle-ext-fallback',
      { main: 'lib/index', dsh: { bundle: { patch: 'cordis.patch.yml' } } },
      ['lib/index.js', 'cordis.patch.yml']);
    makePkg(profileDir, 'no-decl', { main: 'lib/a.js' }, ['lib/a.js']);
    makePkg(profileDir, 'decl-missing-file', { dsh: { bundle: { patch: 'gone.patch.yml' } } }, []);
    const pkgPath = path.join(profileDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify({
      name: 'ondevice',
      dependencies: {},
      dsh: { profile: { bundles: [
        '@deepseek-ai/dsh-base', 'good-bundle', 'bundle-no-entry', 'bundle-ext-fallback',
        'no-decl', 'decl-missing-file', 'ghost-bundle',
      ] } },
    }, null, 2));
    const diags = [];
    const out = mod.sanitizeDependencies(profileDir, {
      log: () => {},
      diag: (m) => diags.push(m),
      seedBundles: ['@deepseek-ai/dsh-base'],
    });
    const after = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    check('种子 bundle 白名单保留', after.dsh.profile.bundles.includes('@deepseek-ai/dsh-base'), JSON.stringify(after.dsh.profile.bundles));
    check('好 bundle（可解析+有声明+文件在）保留', after.dsh.profile.bundles.includes('good-bundle'), JSON.stringify(after.dsh.profile.bundles));
    check('入口缺失的 bundle 移除（入口判据在位）', !after.dsh.profile.bundles.includes('bundle-no-entry'), JSON.stringify(after.dsh.profile.bundles));
    check('main 缺扩展名但候选可解析 ⇒ 保留（与 userRowLoadable 同口径）', after.dsh.profile.bundles.includes('bundle-ext-fallback'), JSON.stringify(after.dsh.profile.bundles));
    check('无 dsh.bundle.patch 声明的移除', !after.dsh.profile.bundles.includes('no-decl'), JSON.stringify(after.dsh.profile.bundles));
    check('声明指向缺失文件的移除', !after.dsh.profile.bundles.includes('decl-missing-file'), JSON.stringify(after.dsh.profile.bundles));
    check('node_modules 里不存在的移除', !after.dsh.profile.bundles.includes('ghost-bundle'), JSON.stringify(after.dsh.profile.bundles));
    check('返回 bundles 清单只含真坏行（4 条：入口缺/无声明/patch 缺/幽灵）',
      Array.isArray(out.removedBundles) && out.removedBundles.length === 4
      && out.removedBundles.every((b) => !['good-bundle', 'bundle-ext-fallback'].includes(b.id)), JSON.stringify(out));
    check('diag 留 bundles 取证', diags.some((d) => d.includes('ghost-bundle') && d.includes('bundle')), JSON.stringify(diags));
    // 不传 seedBundles → 种子 bundle 也被洗（调用方必须传；main.js 传种子列表）
    {
      const { profileDir: pd } = makeProfileDir();
      const pp = path.join(pd, 'package.json');
      fs.writeFileSync(pp, JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } }));
      mod.sanitizeDependencies(pd, { log: () => {}, diag: () => {} });
      const a = JSON.parse(fs.readFileSync(pp, 'utf8'));
      check('不传 seedBundles 时无白名单（全按可解析性洗）', a.dsh.profile.bundles.length === 0, JSON.stringify(a.dsh.profile.bundles));
    }
  }

  {
    // anchorDirs 判据：resolveBundleDir（0.1.6 树 dsh-app-boot lib/index.js:899-904）
    // 先查核心树（installAnchor）再查 profile/node_modules——OPTIONAL_BUNDLES
    // 这类"核心树里的可选 bundle"必须能从 anchorDirs 解析，否则误杀（真机实证：
    // 第四轮装机把 dsh-experimental-agent-team-* 两行洗掉了，功能开关会失效）。
    const { home, profileDir } = makeProfileDir();
    const coreNm = path.join(home, 'core', 'node_modules');
    const teamProfileDir = path.join(coreNm, '@deepseek-ai', 'dsh-experimental-agent-team-profile');
    fs.mkdirSync(teamProfileDir, { recursive: true });
    /*
     * 【fixture 必须像真 bundle（2026-09-26 修正）】核心树里这个包实测是
     * `main: "lib/index.js"` 且 `lib/index.js` 在位。原 fixture 只写
     * `dsh.bundle.patch`、没有 main ⇒ 加"补入口判据"后按设计被判半残 ⇒ 断言红。
     * 红的同样是 fixture 陈旧：**anchorDirs 的语义是"到核心树去解析"**，
     * 能解析到就必须保留，这与"包本身是否完整"是两件事，所以入口也要按真实形态给。
     */
    fs.writeFileSync(path.join(teamProfileDir, 'package.json'),
      JSON.stringify({ main: 'lib/index.js', dsh: { bundle: { patch: 'cordis.patch.yml' } } }));
    fs.mkdirSync(path.join(teamProfileDir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(teamProfileDir, 'lib', 'index.js'), '// stub\n');
    fs.writeFileSync(path.join(teamProfileDir, 'cordis.patch.yml'), '[]\n');
    const pkgPath = path.join(profileDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-experimental-agent-team-profile', 'dshmarket'] } },
    }));
    const out = mod.sanitizeDependencies(profileDir, {
      log: () => {},
      diag: () => {},
      seedBundles: ['@deepseek-ai/dsh-base'],
      anchorDirs: [coreNm],
    });
    const after = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    check('anchorDirs 里的核心树 bundle 保留', after.dsh.profile.bundles.includes('@deepseek-ai/dsh-experimental-agent-team-profile'), JSON.stringify(after.dsh.profile.bundles));
    check('profile 侧坏行仍被移除', !after.dsh.profile.bundles.includes('dshmarket'), JSON.stringify(after.dsh.profile.bundles));
    check('返回清单只含真坏行', out.removedBundles.length === 1 && out.removedBundles[0].id === 'dshmarket', JSON.stringify(out.removedBundles));
    // anchorDirs 里声明残缺（patch 文件缺失）→ 仍判坏移除
    fs.mkdirSync(path.join(coreNm, 'no-file-bundle'), { recursive: true });
    fs.writeFileSync(path.join(coreNm, 'no-file-bundle', 'package.json'),
      JSON.stringify({ dsh: { bundle: { patch: 'gone.yml' } } }));
    fs.writeFileSync(pkgPath, JSON.stringify({ dsh: { profile: { bundles: ['no-file-bundle'] } } }));
    mod.sanitizeDependencies(profileDir, { log: () => {}, diag: () => {}, seedBundles: [], anchorDirs: [coreNm] });
    const after2 = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    check('anchorDirs 里声明残缺的仍移除', after2.dsh.profile.bundles.length === 0, JSON.stringify(after2.dsh.profile.bundles));
  }

  // ── 15. 平台守卫行：用户层的 optional-terminal-* 必被丢弃（种子权威） ──
  {
    check('导出 PLATFORM_GUARD_ROWS', mod.PLATFORM_GUARD_ROWS instanceof Set);
    check('名单含 pwsh 与 bash 两行',
      mod.PLATFORM_GUARD_ROWS.has('optional-terminal-pwsh')
      && mod.PLATFORM_GUARD_ROWS.has('optional-terminal-bash'),
      JSON.stringify([...mod.PLATFORM_GUARD_ROWS]));

    // (a) prefilterUserRows：用户行里出现守卫 id（哪怕带 disabled: false）必须丢弃
    const { profileDir } = makeProfileDir();
    const rows = [
      '# 用户行文件里的守卫覆盖（不该存在）',
      '- id: optional-terminal-pwsh',
      '  disabled: false',
      '',
      '- id: optional-terminal-bash',
    ].join('\n');
    const pre = mod.prefilterUserRows(rows, profileDir);
    check('prefilter 丢弃 pwsh 守卫行', !pre.keptText.includes('optional-terminal-pwsh'), pre.keptText);
    check('prefilter 丢弃 bash 守卫行', !pre.keptText.includes('optional-terminal-bash'), pre.keptText);
    check('prefilter 丢弃计数 = 2',
      pre.dropped.filter((d) => d.reason === 'platform-guard').length === 2,
      JSON.stringify(pre.dropped));

    // (b) carryForeignTopLevelEntries：种子**没有**的守卫行（optional-terminal-bash）
    //     被用户层写下时必须丢弃 —— 这条只有守卫生效，种子去重路径管不到。
    const seed = [
      '- id: optional-terminal-pwsh',
      '  disabled: true',
    ].join('\n');
    const prev = [
      '- id: optional-terminal-bash',
      '  disabled: true',
      '- id: some-third-party-plugin',
      '  config:',
      '    k: v',
    ].join('\n');
    const carried = mod.carryForeignTopLevelEntries(seed, prev, { log: () => {} });
    check('carry 丢弃种子没有的守卫行 bash', !carried.includes('optional-terminal-bash'), carried);
    // 负控制臂：非守卫的普通外国行仍必须被 carry（守卫不能把一切都吞掉）
    check('负控制：普通外国行仍被 carry', carried.includes('some-third-party-plugin'), carried);
  }

  {
    const seed = [
      '- insert:',
      '    - id: dshm-remote-pc-entry',
      "      name: '@deepseek-ai/dshm-remote-pc-entry'",
    ].join('\n');
    const previous = [
      '- id: dshm-remote-pc-entry',
      '  disabled: true',
      '- id: regular-user-plugin',
      '  config:',
      '    enabled: true',
    ].join('\n');
    const carried = mod.carryForeignTopLevelEntries(seed, previous, { log: () => {} });
    check('insert 种子的嵌套 id 阻止携带旧顶层禁用行', !carried.includes('dshm-remote-pc-entry'), carried);
    check('insert 种子回归的负控制：普通用户插件仍被携带', carried.includes('regular-user-plugin'), carried);
  }

  // ── 16. 种子已定义行里的用户配置（飞书 #137 permission.defaultPreset） ──
  {
    const seed = [
      '- id: permission',
      '  disabled: false',
      '  config:',
      '    defaultPreset: workspace-write',
      '    futureField: keep-me',
    ].join('\n');
    const prev = [
      '- id: permission',
      '  disabled: false',
      '  config:',
      '    defaultPreset: danger-full-access',
    ].join('\n');
    const carried = mod.carryForeignTopLevelEntries(seed, prev, { log: () => {} });
    check('carry 保留种子已定义行的用户改动 permission.defaultPreset', carried.includes('defaultPreset: danger-full-access'), carried);
    check('carry 合并保留种子其它字段并去掉种子尾随注释', carried.includes('futureField: keep-me') && carried.includes('disabled: false') && !carried.includes('#'), carried);
    const same = mod.carryForeignTopLevelEntries(seed, seed, { log: () => {} });
    check('用户值等于种子默认时不重复携带', same === '', same);
    const flowPrev = '- id: permission\n  config: {defaultPreset: danger-full-access}\n';
    const fromFlow = mod.carryForeignTopLevelEntries(seed, flowPrev, { log: () => {} });
    check('支持设置页 flow 写法的用户改动', fromFlow.includes('defaultPreset: danger-full-access'), fromFlow);
  }

  console.log(`\ncheck-user-rows-preflight：${pass} 项通过，${fail} 项失败`);
  process.exit(fail > 0 ? 1 : 0);
})();
