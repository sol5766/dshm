#!/usr/bin/env node
/**
 * 门禁：DSHM 自研层与官方 DSH workspace v3 对齐。
 *
 * 背景：0.4.0 起官方 workspace domain 升级到 v3，目录从 `record.path` 移到
 * `tables.environments[defaultEnvironmentId].resources[0].path`；`Workspace`
 * 实体仍保留旧 `.path` 读取的 DSHM 自研代码会误判/错映射/丢归档。
 *
 * 判据：
 *   A. 三端 EntryAbility 不得再有启动期私有 workspace.json 校验/`.broken-*` 改名；
 *   B. WorkspaceRegistryView 能解析 v3 与 v2 两代注册表；
 *   C. planWorkspaces 能从 v3 注册表生成工作区元数据计划（标题/目录/归档/置顶）；
 *   D. dshm-boot-rescue 的 v3 校验/路径改写/兜底构造可用，同时兼容 v2；
 *   E. dshm-hosts-overview 经官方 environments API 取 v3 主目录；
 *   F. dshm-workspace-claim / 云同步等其他门禁已覆盖（此处只验证 v3 路径解析入口）。
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { createRequire } from 'node:module';

const ROOT = resolve('.');
const require = createRequire(import.meta.url);
let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}: ${e && e.message ? e.message : e}`);
    process.exitCode = 1;
  }
}

/* ── A. 三端 EntryAbility 不得再启动期误改 workspace.json ───────────────── */
for (const mod of ['entry', 'tablet', 'phone']) {
  const file = `${mod}/src/main/ets/entryability/EntryAbility.ets`;
  const src = readFileSync(join(ROOT, file), 'utf8');
  check(`${mod} 已移除 healWorkspaceRegistry`, () => {
    assert.equal(src.includes('healWorkspaceRegistry'), false, file);
    assert.equal(src.includes('.broken-'), false, `${file} 仍残留 .broken- 改名`);
    assert.ok(src.includes('quarantineStaleContinueDir(startupHome)'), `${file} 非法落点清理被误删`);
  });
}

/* ── B. WorkspaceRegistryView v3/v2 解析 ────────────────────────────────── */
const tmp = mkdtempSync(join(tmpdir(), 'dshm-ws-v3-gate-'));
let parserMod;
try {
  const viewSource = readFileSync(join(ROOT, 'platform/src/main/ets/sync/WorkspaceRegistryView.ets'), 'utf8');
  const viewCode = stripTypeScriptTypes(viewSource, { mode: 'strip' });
  const viewFile = join(tmp, 'WorkspaceRegistryView.mjs');
  writeFileSync(viewFile, viewCode, 'utf8');
  parserMod = await import(pathToFileURL(viewFile).href);
} catch (e) {
  console.error(`  FAIL 无法加载 WorkspaceRegistryView：${e && e.message ? e.message : e}`);
  process.exitCode = 1;
}
if (parserMod) {
  check('WorkspaceRegistryView 解析官方 v3（目录来自 environments）', () => {
    const view = parserMod.parseWorkspaceRegistryView(JSON.stringify({
      unit: { name: 'workspace', version: 3 },
      global: {
        initialized: true,
        workspaceIds: ['w1'],
        archivedSessionIds: ['s-arch'],
        pinnedSessionIds: ['s-pin'],
      },
      tables: {
        workspaces: {
          w1: {
            title: 'V3 项目',
            defaultEnvironmentId: 'env-1',
            sessionIds: ['s-arch', 's-pin'],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
        environments: {
          'env-1': {
            resources: [{ kind: 'dir', path: '/data/storage/projects/v3' }],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      },
    }));
    assert.equal(view.entries.length, 1);
    assert.equal(view.entries[0].id, 'w1');
    assert.equal(view.entries[0].title, 'V3 项目');
    assert.equal(view.entries[0].path, '/data/storage/projects/v3');
    assert.deepEqual(view.entries[0].sessionIds, ['s-arch', 's-pin']);
    assert.deepEqual(view.archivedSessionIds, ['s-arch']);
    assert.deepEqual(view.pinnedSessionIds, ['s-pin']);
  });
  check('WorkspaceRegistryView 兼容旧版 v2（record.path）', () => {
    const view = parserMod.parseWorkspaceRegistryView(JSON.stringify({
      unit: { name: 'workspace', version: 2 },
      global: { initialized: true, workspaceIds: ['w-old'], archivedSessionIds: [], pinnedSessionIds: [] },
      tables: {
        workspaces: {
          'w-old': { path: '/legacy/project', title: '旧项目', sessionIds: ['s1'] },
        },
      },
    }));
    assert.equal(view.entries.length, 1);
    assert.equal(view.entries[0].path, '/legacy/project');
    assert.equal(view.entries[0].title, '旧项目');
  });
  check('WorkspaceRegistryView 缺 environment 时不崩溃、路径为空', () => {
    const view = parserMod.parseWorkspaceRegistryView(JSON.stringify({
      unit: { name: 'workspace', version: 3 },
      global: { initialized: true, workspaceIds: ['w1'] },
      tables: {
        workspaces: { w1: { title: '坏环境', defaultEnvironmentId: 'missing', sessionIds: [] } },
        environments: {},
      },
    }));
    assert.equal(view.entries.length, 1);
    assert.equal(view.entries[0].path, '');
  });
}

/* ── C. planWorkspaces 从 v3 生成工作区元数据 ───────────────────────────── */
if (parserMod) {
  try {
    const plannerSource = readFileSync(join(ROOT, 'platform/src/main/ets/sync/SyncPlanner.ets'), 'utf8');
    let plannerCode = stripTypeScriptTypes(plannerSource, { mode: 'strip' });
    plannerCode = plannerCode.replace(/^import[\s\S]*?from '@kit\.CoreFileKit';\n/m, 'const fs = globalThis.__DSHM_TEST_FS;\n');
    plannerCode = plannerCode.replace(/^import[\s\S]*?from '\.\.\/system\/SessionSyncScope';\n/m,
      'const buildManifest = () => { throw new Error("unused in planner v3 test"); };\n');
    plannerCode = plannerCode.replace(/^import[\s\S]*?from '\.\/SyncModel';\n/m,
      'const makeUnitId = (kind, ws, key) => `${kind}/${ws}/${key}`;\n'
      + 'const UnitKind = { SESSION: "session", ATTACHMENT: "attachment", SKILL: "skill", PLUGIN_MANIFEST: "plugin_manifest", WORKSPACE: "workspace" };\n'
      + 'const canonicalSessionFileName = (v) => `session.v${v}.jsonl.zstd`;\n');
    plannerCode = plannerCode.replace(/^import[\s\S]*?from '\.\/WorkspaceRegistryView';\n/m,
      'import { parseWorkspaceRegistryView } from "./WorkspaceRegistryView.mjs";\n');
    const plannerFile = join(tmp, 'SyncPlanner.mjs');
    writeFileSync(plannerFile, plannerCode, 'utf8');
    const registryText = JSON.stringify({
      unit: { name: 'workspace', version: 3 },
      global: {
        initialized: true,
        workspaceIds: ['w1'],
        archivedSessionIds: ['s-arch'],
        pinnedSessionIds: ['s-pin'],
      },
      tables: {
        workspaces: {
          w1: {
            title: 'V3 项目',
            defaultEnvironmentId: 'env-1',
            sessionIds: ['s-arch', 's-pin'],
          },
        },
        environments: {
          'env-1': {
            resources: [{ kind: 'dir', path: '/data/storage/projects/v3' }],
          },
        },
      },
    });
    globalThis.__DSHM_TEST_FS = {
      accessSync: () => true,
      readTextSync: () => registryText,
      statSync: () => ({ mtime: 1700000000 }),
    };
    const plannerMod = await import(pathToFileURL(plannerFile).href);
    check('planWorkspaces 能从 v3 生成工作区元数据（含归档/置顶）', () => {
      const result = plannerMod.planWorkspaces('/home/sessions', '/home/storages/workspace.json');
      assert.equal(result.plans.length, 1);
      const plan = result.plans[0];
      assert.equal(plan.kind, 'workspace');
      assert.match(plan.unitId, /^workspace\/ws-[0-9a-f]{8}\/meta$/);
      assert.equal(plan.displayName, 'V3 项目');
      assert.equal(plan.sourceCwd, 'v3');
      const payload = JSON.parse(plan.inlineContent);
      assert.equal(payload.title, 'V3 项目');
      assert.deepEqual(payload.sessionIds, ['s-arch', 's-pin']);
      assert.deepEqual(payload.archived, ['s-arch']);
      assert.deepEqual(payload.pinned, ['s-pin']);
    });
  } catch (e) {
    console.error(`  FAIL planWorkspaces v3 运行用例：${e && e.stack ? e.stack : e}`);
    process.exitCode = 1;
  }
}

/* ── D. dshm-boot-rescue workspace v3 ───────────────────────────────────── */
try {
  const fmt = await import(pathToFileURL(join(ROOT, 'hostcore/plugins/dshm-boot-rescue/lib/format.js')).href);
  const v3 = {
    unit: { name: 'workspace', version: 3 },
    global: {
      initialized: true,
      workspaceIds: ['w1'],
      archivedSessionIds: ['s1'],
      pinnedSessionIds: ['s2'],
      pendingMutation: { operation: 'create', workspaceId: 'w1' },
    },
    tables: {
      workspaces: {
        w1: {
          title: '救援项目',
          defaultEnvironmentId: 'env-1',
          sessionIds: ['s1', 's2'],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      environments: {
        'env-1': {
          resources: [{ kind: 'dir', path: '/old/root/project' }],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    },
  };
  check('boot-rescue 校验 v3 与 v2 注册表', () => {
    assert.equal(fmt.WORKSPACE_DOMAIN_VERSION, 3);
    assert.equal(fmt.validateWorkspaceRegistry(v3).ok, true);
    const v2 = {
      unit: { name: 'workspace', version: 2 },
      global: { initialized: true, workspaceIds: ['w2'], archivedSessionIds: [], pinnedSessionIds: [] },
      tables: { workspaces: { w2: { path: '/old/v2', title: 'V2', sessionIds: [] } } },
    };
    assert.equal(fmt.validateWorkspaceRegistry(v2).ok, true);
  });
  check('boot-rescue 恢复映射改写 v3 environment 路径（保留归档/置顶）', () => {
    const res = fmt.rewriteWorkspaceRegistry(v3, [{ from: '/old', to: '/new' }], {});
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    const env = res.registry.tables.environments['env-1'];
    assert.equal(env.resources[0].path, '/new/root/project');
    const rec = res.registry.tables.workspaces.w1;
    assert.equal(rec.path, undefined);
    assert.equal(rec.defaultEnvironmentId, 'env-1');
    assert.deepEqual(res.registry.global.archivedSessionIds, ['s1']);
    assert.deepEqual(res.registry.global.pinnedSessionIds, ['s2']);
    assert.equal(res.registry.global.pendingMutation, undefined);
    assert.equal(res.registry.global.initialized, true);
  });
  check('boot-rescue 无备份时的 manifest 兜底构造 v3', () => {
    const built = fmt.buildWorkspaceRegistryFromManifest({
      contents: { workspaces: [{ path: '/a/proj', title: 'A', sessionIds: ['s1'] }] },
    }, [{ from: '/a', to: '/b' }], () => 'w-fallback');
    assert.equal(built.ok, true, JSON.stringify(built.errors));
    assert.equal(built.registry.unit.version, 3);
    const rec = built.registry.tables.workspaces['w-fallback'];
    assert.equal(rec.path, undefined);
    const env = built.registry.tables.environments[rec.defaultEnvironmentId];
    assert.equal(env.resources[0].path, '/b/proj');
  });
} catch (e) {
  console.error(`  FAIL boot-rescue v3 用例：${e && e.stack ? e.stack : e}`);
  process.exitCode = 1;
}

/* ── E. dshm-hosts-overview 经 environments 解析 v3 主目录 ──────────────── */
try {
  const overview = require(join(ROOT, 'hostcore/app/dshm-hosts-overview.cjs'));
  const ctx = {
    get(name) {
      if (name !== 'workspaceRegistry') return null;
      return {
        list: () => [{ id: 'w1', defaultEnvironmentId: 'env-1', title: 'V3 项目', sessionIds: [] }],
        environments: { mainDirectory: (id) => id === 'env-1' ? '/v3/main' : '' },
        archivedSessionIds: [],
      };
    },
  };
  const data = await overview.localOverview(ctx, 50);
  check('hosts-overview 读取 v3 工作区路径', () => {
    assert.equal(data.workspaces.length, 1);
    assert.equal(data.workspaces[0].path, '/v3/main');
    assert.equal(data.workspaces[0].title, 'V3 项目');
  });
} catch (e) {
  console.error(`  FAIL hosts-overview v3 用例：${e && e.stack ? e.stack : e}`);
  process.exitCode = 1;
}

/* ── F. Remote probe 端点符合 Gateway schema ───────────────────────────── */
check('Remote probeHost 使用合法的 dshm/hostInfo 端点且服务端兼容旧名', () => {
  const client = readFileSync(join(ROOT, 'hostcore/app/dshm-oss-connect.cjs'), 'utf8');
  const host = readFileSync(join(ROOT, 'hostcore/app/dshm-oss-host.cjs'), 'utf8');
  assert.ok(client.includes("gateway.call('dshm/hostInfo'"), '客户端仍使用无斜杠端点');
  assert.equal(client.includes("gateway.call('dshmHostInfo'"), false, '客户端仍有旧端点调用');
  assert.ok(host.includes("endpoint === 'dshm/hostInfo'"), '服务端未处理新端点');
  assert.ok(host.includes("endpoint === 'dshmHostInfo'"), '服务端丢弃旧端点兼容');
});

try { rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
if (process.exitCode && process.exitCode !== 0) {
  console.error('\n❌ workspace v3 对齐门禁失败');
} else {
  console.log(`✅ 通过：${passed} 条判据（workspace v3 对齐）`);
}
