#!/usr/bin/env node
/**
 * 门禁：云同步跨端导入宿主模块 `hostcore/app/dshm-cloud-import.cjs`。
 *
 * 覆盖：
 *   · encodeSegment / projectKey / 会话规范文件名与核心规则一致（含固定测试向量）；
 *   · 会话头改写：明文 jsonl 与 zstd 多帧（只重压首帧，后续帧字节原样保留）；
 *   · executeCloudImport：会话/附件/技能落位、工作区注册表合并（官方 v3 结构，
 *     保留既有记录并兼容 v2 升级）、重复导入跳过、本机已有不同内容拒绝覆盖、
 *     技能平台过滤、路径穿越拒绝。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const mod = require('../hostcore/app/dshm-cloud-import.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-cloud-import-'));
let passed = 0;
function ok(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}: ${e && e.message ? e.message : e}`);
    process.exitCode = 1;
  }
}
const zst = (text) => {
  if (typeof zlib.zstdCompressSync !== 'function') throw new Error('node 不支持 zstd');
  let opts = {};
  try { opts = { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } }; } catch (_) { /* defaults */ }
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'), opts);
};
const sha = (buf) => require('node:crypto').createHash('sha256').update(buf).digest('hex');
const assetPath = (name) => {
  const dir = path.join(root, 'assets', 'dshm-sync-assets', 'units', 'k1');
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  return p;
};
try {
  ok('encodeSegment 与核心规则一致', () => {
    assert.equal(mod.encodeSegment('.'), '~002E');
    assert.equal(mod.encodeSegment('..'), '~002E~002E');
    assert.equal(mod.encodeSegment('session-abc_1.2'), 'session-abc_1.2');
    assert.equal(mod.encodeSegment('a/b c~d'), 'a~002Fb~0020c~007Ed');
  });
  ok('projectKey 与核心规则一致', () => {
    assert.equal(mod.projectKey('/storage/Users/currentUser/data/x'), '--storage-Users-currentUser-data-x--');
    assert.equal(mod.projectKey('///'), '--root--');
    assert.equal(mod.projectKey('/a: b/c'), '--a-~0020b-c--');
    assert.equal(mod.projectKey('/' + 'x'.repeat(300)).length, 251 + 4);
  });
  ok('会话规范文件名', () => {
    assert.equal(mod.canonicalSessionFileName(0), 'session.jsonl.zstd');
    assert.equal(mod.canonicalSessionFileName(4), 'session.v4.jsonl.zstd');
    assert.equal(mod.canonicalSessionFileName(-1), 'session.jsonl.zstd');
  });

  ok('zstd 首帧改写：cwd 改变、后续帧字节保留', () => {
    const header = JSON.stringify({ type: 'session', version: 4, id: 'sess-1', createdAt: 1, isSeeded: false, delegationDepth: 0, cwd: '/old/place' });
    const eventFrame = zst('{"type":"event","n":1}\n');
    const first = zst(header + '\n');
    const buf = Buffer.concat([first, eventFrame]);
    const res = mod.rewriteSessionHeader(buf, { version: 4, sessionId: 'sess-1', targetCwd: '/home/new' });
    assert.equal(res.changed, true);
    assert.equal(res.header.cwd, '/home/new');
    const firstLen = mod.zstdFrameLength(res.buffer, 0);
    assert.ok(firstLen > 0);
    const headText = zlib.zstdDecompressSync(res.buffer.subarray(0, firstLen)).toString('utf8');
    assert.equal(headText.split('\n')[0], JSON.stringify(res.header));
    assert.ok(res.buffer.subarray(firstLen).equals(eventFrame), '后续帧必须逐字节保留');
    const plain = zlib.zstdDecompressSync(res.buffer).toString('utf8');
    assert.ok(plain.includes('"cwd":"/home/new"'));
  });

  ok('明文首行改写与 id/version 校验', () => {
    const plain = Buffer.from(JSON.stringify({ type: 'session', version: 4, id: 's9', createdAt: 0, isSeeded: false, delegationDepth: 0, cwd: '/a' }) + '\n{"x":1}\n', 'utf8');
    const res = mod.rewriteSessionHeader(plain, { version: 4, sessionId: 's9', targetCwd: '/b' });
    assert.equal(res.changed, true);
    assert.ok(res.buffer.toString('utf8').endsWith('\n{"x":1}\n'));
    assert.throws(() => mod.rewriteSessionHeader(plain, { version: 4, sessionId: 'other', targetCwd: '/b' }), /id 不匹配/);
    assert.throws(() => mod.rewriteSessionHeader(plain, { version: 3, sessionId: 's9', targetCwd: '/b' }), /version 与记录不一致/);
    assert.throws(() => mod.rewriteSessionHeader(plain, { version: 4, sessionId: 's9', targetCwd: 'rel/path' }), /绝对 POSIX/);
  });

  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(home, 'storages'), { recursive: true });
  fs.writeFileSync(path.join(home, 'storages', 'workspace.json'), JSON.stringify({
    unit: { name: 'workspace', version: 3 },
    global: { initialized: true, workspaceIds: ['w-old'], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: {
      workspaces: {
        'w-old': {
          title: '旧工作区',
          defaultEnvironmentId: 'env-old',
          sessionIds: ['old-sess'],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      environments: {
        'env-old': {
          resources: [{ kind: 'dir', path: '/data/old' }],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    },
  }, null, 2) + '\n');

  const sessionHeader = JSON.stringify({ type: 'session', version: 4, id: 'sess-1', createdAt: 1700000000000, isSeeded: false, delegationDepth: 0, cwd: '/deviceA/work/proj' });
  const eventFrame = zst('{"type":"event","n":1}\n');
  const sessionBuf = Buffer.concat([zst(sessionHeader + '\n'), eventFrame]);
  const sessionAsset = assetPath('sess-1');
  fs.writeFileSync(sessionAsset, sessionBuf);

  const attachBuf = Buffer.from('hello-attachment', 'utf8');
  const attachAsset = assetPath('attach-1');
  fs.writeFileSync(attachAsset, attachBuf);

  const skillBuf = Buffer.from('# 用户技能\n', 'utf8');
  const skillAsset = assetPath('skill-1');
  fs.writeFileSync(skillAsset, skillBuf);

  const wsMeta = JSON.stringify({ schema: 1, title: '项目甲', sourceCwd: '/deviceA/work/proj', sessionIds: ['sess-1'], archived: [], pinned: ['sess-1'] });
  const targetCwd = path.join(home, 'imported-workspaces', 'ws-11111111');

  const body1 = {
    workspaces: [{ workspaceId: 'ws-11111111', cwd: targetCwd, title: '项目甲', meta: wsMeta }],
    items: [
      { unitId: 'session/ws-11111111/sess-1', kind: 'session', workspaceId: 'ws-11111111', sessionId: 'sess-1', version: 4, sha256: sha(sessionBuf), bytes: sessionBuf.length, assetPath: sessionAsset },
      { unitId: 'attachment/global/pic/a.bin', kind: 'attachment', workspaceId: 'global', sessionId: '', version: 0, sha256: sha(attachBuf), bytes: attachBuf.length, assetPath: attachAsset },
      { unitId: 'skill/global/my-skill.md', kind: 'skill', workspaceId: 'global', sessionId: '', version: 0, sha256: sha(skillBuf), bytes: skillBuf.length, assetPath: skillAsset, deviceForm: 'desktop' },
      { unitId: 'skill/global/phone-skill.md', kind: 'skill', workspaceId: 'global', sessionId: '', version: 0, sha256: sha(skillBuf), bytes: skillBuf.length, assetPath: skillAsset, deviceForm: 'phone' },
      { unitId: 'skill/global/../evil.md', kind: 'skill', workspaceId: 'global', sessionId: '', version: 0, sha256: sha(skillBuf), bytes: skillBuf.length, assetPath: skillAsset, deviceForm: 'desktop' },
    ],
  };
  const res1 = mod.executeCloudImport({ home, deviceForm: 'desktop', body: body1 });
  const byUnit = new Map(res1.outcomes.map((o) => [o.unitId, o]));
  ok('首轮导入：会话/附件/技能成功', () => {
    assert.equal(byUnit.get('session/ws-11111111/sess-1').outcome, 'ok');
    assert.equal(byUnit.get('attachment/global/pic/a.bin').outcome, 'ok');
    assert.equal(byUnit.get('skill/global/my-skill.md').outcome, 'ok');
  });
  ok('首轮导入：平台不符技能跳过、穿越路径拒绝', () => {
    assert.equal(byUnit.get('skill/global/phone-skill.md').outcome, 'skipped');
    assert.equal(byUnit.get('skill/global/../evil.md').outcome, 'failed');
    assert.equal(fs.existsSync(path.join(home, 'skills', 'phone-skill.md')), false);
    assert.equal(fs.existsSync(path.join(home, 'evil.md')), false);
  });
  ok('首轮导入：会话落位与 cwd 改写正确', () => {
    const target = path.join(home, 'sessions', mod.projectKey(targetCwd), mod.encodeSegment('sess-1'), 'session.v4.jsonl.zstd');
    assert.ok(fs.existsSync(target), '目标会话文件应存在');
    const buf = fs.readFileSync(target);
    const headLen = mod.zstdFrameLength(buf, 0);
    const head = zlib.zstdDecompressSync(buf.subarray(0, headLen)).toString('utf8');
    assert.ok(head.includes(JSON.stringify(targetCwd)), 'header cwd 应为目标目录');
    assert.ok(buf.subarray(headLen).equals(eventFrame), '事件帧应原样保留');
    assert.equal(res1.needsRestart, true);
  });
  ok('首轮导入：工作区注册表按官方 v3 合并（保留既有记录）', () => {
    const reg = JSON.parse(fs.readFileSync(path.join(home, 'storages', 'workspace.json'), 'utf8'));
    assert.deepEqual(reg.unit, { name: 'workspace', version: 3 });
    assert.equal(reg.version, undefined);
    assert.deepEqual(reg.global.workspaceIds, ['w-old', 'ws-11111111']);
    assert.deepEqual(reg.tables.workspaces['w-old'].sessionIds, ['old-sess']);
    assert.equal(reg.tables.workspaces['w-old'].path, undefined);
    assert.equal(reg.tables.workspaces['w-old'].defaultEnvironmentId, 'env-old');
    assert.equal(reg.tables.environments['env-old'].resources[0].path, '/data/old');
    const rec = reg.tables.workspaces['ws-11111111'];
    assert.equal(rec.path, undefined);
    assert.equal(typeof rec.defaultEnvironmentId, 'string');
    assert.equal(rec.title, '项目甲');
    assert.deepEqual(rec.sessionIds, ['sess-1']);
    const env = reg.tables.environments[rec.defaultEnvironmentId];
    assert.equal(env.resources[0].kind, 'dir');
    assert.equal(env.resources[0].path, targetCwd);
    assert.deepEqual(reg.global.pinnedSessionIds, ['sess-1']);
  });

  ok('重复导入：会话/附件/技能均跳过', () => {
    const res2 = mod.executeCloudImport({ home, deviceForm: 'desktop', body: body1 });
    const map2 = new Map(res2.outcomes.map((o) => [o.unitId, o]));
    assert.equal(map2.get('session/ws-11111111/sess-1').outcome, 'skipped');
    assert.equal(map2.get('attachment/global/pic/a.bin').outcome, 'skipped');
    assert.equal(map2.get('skill/global/my-skill.md').outcome, 'skipped');
    assert.equal(res2.needsRestart, false);
  });

  ok('本机已有不同内容：拒绝覆盖且文件不变', () => {
    const changed = Buffer.concat([zst(JSON.stringify({ type: 'session', version: 4, id: 'sess-1', createdAt: 1700000000000, isSeeded: false, delegationDepth: 0, cwd: '/deviceA/work/proj', extra: 1 }) + '\n'), zst('{"type":"event","n":2}\n')]);
    const changedAsset = assetPath('sess-1-changed');
    fs.writeFileSync(changedAsset, changed);
    const body2 = {
      workspaces: [{ workspaceId: 'ws-11111111', cwd: targetCwd, title: '项目甲', meta: wsMeta }],
      items: [{ unitId: 'session/ws-11111111/sess-1', kind: 'session', workspaceId: 'ws-11111111', sessionId: 'sess-1', version: 4, sha256: sha(changed), bytes: changed.length, assetPath: changedAsset }],
    };
    const target = path.join(home, 'sessions', mod.projectKey(targetCwd), mod.encodeSegment('sess-1'), 'session.v4.jsonl.zstd');
    const beforeBytes = fs.readFileSync(target);
    const res3 = mod.executeCloudImport({ home, deviceForm: 'desktop', body: body2 });
    assert.equal(res3.outcomes[0].outcome, 'failed');
    assert.match(res3.outcomes[0].reason, /本机已有内容不同/);
    assert.ok(fs.readFileSync(target).equals(beforeBytes), '已有会话文件必须保持原样');
  });

  ok('附件冲突：同路径不同内容拒绝覆盖', () => {
    const other = Buffer.from('different', 'utf8');
    const p = assetPath('attach-2');
    fs.writeFileSync(p, other);
    const body3 = {
      workspaces: [],
      items: [{ unitId: 'attachment/global/pic/a.bin', kind: 'attachment', workspaceId: 'global', sessionId: '', version: 0, sha256: sha(other), bytes: other.length, assetPath: p }],
    };
    const res4 = mod.executeCloudImport({ home, deviceForm: 'desktop', body: body3 });
    assert.equal(res4.outcomes[0].outcome, 'failed');
    assert.match(res4.outcomes[0].reason, /本机已有内容不同/);
    assert.equal(fs.readFileSync(path.join(home, 'attachments', 'pic', 'a.bin'), 'utf8'), 'hello-attachment');
  });

  ok('工作区缺元数据：全新 home 生成合法 v3 并按会话补 sessionIds', () => {
    const home2 = path.join(root, 'home2');
    fs.mkdirSync(home2, { recursive: true });
    const buf = Buffer.concat([zst(JSON.stringify({ type: 'session', version: 4, id: 's2', createdAt: 1, isSeeded: false, delegationDepth: 0 }) + '\n'), zst('{"e":1}\n')]);
    const p = path.join(root, 'assets', 'dshm-sync-assets', 'units', 'k2');
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 's2'), buf);
    const cwd2 = path.join(home2, 'w2');
    const res5 = mod.executeCloudImport({
      home: home2, deviceForm: 'desktop',
      body: {
        workspaces: [{ workspaceId: 'ws-22222222', cwd: cwd2, title: '', meta: '' }],
        items: [{ unitId: 'session/ws-22222222/s2', kind: 'session', workspaceId: 'ws-22222222', sessionId: 's2', version: 4, sha256: sha(buf), bytes: buf.length, assetPath: path.join(p, 's2') }],
      },
    });
    assert.equal(res5.outcomes[0].outcome, 'ok');
    const reg = JSON.parse(fs.readFileSync(path.join(home2, 'storages', 'workspace.json'), 'utf8'));
    assert.deepEqual(reg.unit, { name: 'workspace', version: 3 });
    assert.equal(reg.version, undefined);
    const rec = reg.tables.workspaces['ws-22222222'];
    assert.deepEqual(rec.sessionIds, ['s2']);
    assert.equal(rec.path, undefined);
    const env = reg.tables.environments[rec.defaultEnvironmentId];
    assert.equal(env.resources[0].path, cwd2);
  });

  ok('旧版 v2 注册表导入后升级为 v3（保留原工作区路径）', () => {
    const home3 = path.join(root, 'home3');
    fs.mkdirSync(path.join(home3, 'storages'), { recursive: true });
    fs.writeFileSync(path.join(home3, 'storages', 'workspace.json'), JSON.stringify({
      unit: { name: 'workspace', version: 2 },
      global: { initialized: true, workspaceIds: ['w-legacy'], archivedSessionIds: ['a1'], pinnedSessionIds: [] },
      tables: {
        workspaces: {
          'w-legacy': {
            path: '/old/legacy',
            title: '旧版项目',
            sessionIds: ['s-legacy'],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      },
    }, null, 2) + '\n');
    const cwd3 = path.join(home3, 'w3');
    const res6 = mod.executeCloudImport({
      home: home3, deviceForm: 'desktop',
      body: {
        workspaces: [{ workspaceId: 'ws-33333333', cwd: cwd3, title: '新项目', meta: '' }],
        items: [],
      },
    });
    assert.equal(res6.ok, true);
    const reg = JSON.parse(fs.readFileSync(path.join(home3, 'storages', 'workspace.json'), 'utf8'));
    assert.deepEqual(reg.unit, { name: 'workspace', version: 3 });
    assert.equal(reg.tables.workspaces['w-legacy'].path, undefined);
    const legacyEnv = reg.tables.environments[reg.tables.workspaces['w-legacy'].defaultEnvironmentId];
    assert.equal(legacyEnv.resources[0].path, '/old/legacy');
    assert.deepEqual(reg.tables.workspaces['w-legacy'].sessionIds, ['s-legacy']);
    assert.deepEqual(reg.global.archivedSessionIds, ['a1']);
    const addedEnv = reg.tables.environments[reg.tables.workspaces['ws-33333333'].defaultEnvironmentId];
    assert.equal(addedEnv.resources[0].path, cwd3);
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
if (process.exitCode && process.exitCode !== 0) {
  console.error('\n❌ cloud-import 门禁失败');
} else {
  console.log(`✅ 通过：${passed} 条判据（云同步宿主导入模块）`);
}
