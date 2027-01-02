#!/usr/bin/env node
/**
 * 门禁：云同步 v2「全量对账 + 原地更新 + 按设备归属删除」。
 *
 * 静态钉住：
 *   · 同步表不再用 ON_CONFLICT_REPLACE / upsertUnit；
 *   · 更新行必须写 ASSET_UPDATE；enableCloudSync 必须 autoSync:false；
 *   · 会话 unit_id 稳定（不含 `:v`）、只取最新代际、编码与核心规则一致；
 *   · 上传先拉后对账再推送（各一次），不再有 PULL 复核假成功；
 *   · 只有 device_id == 本机 的行才允许删除；GC 只在推完后按引用清理；
 *   · 插件清单并入主计划（不再单独第二次同步）；技能排除内置名单。
 *
 * 行为判据：reconcileUnit 对账表（含「不动其他设备的行」）。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

let passed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) passed += 1;
  else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `（${detail}）` : ''}`);
  }
}

function pickFn(src, name) {
  let at = src.indexOf(`export function ${name}(`);
  if (at < 0) at = src.indexOf(`\nfunction ${name}(`);
  if (at < 0) return '';
  if (src[at] === '\n') at += 1;
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

function loadReconcile() {
  const src = read('platform/src/main/ets/sync/SyncModel.ets');
  const lines = src.split('\n');
  const startAt = lines.findIndex((l) => l.trim().startsWith('export enum ReconcileAction {'));
  if (startAt < 0) return null;
  const members = [];
  for (let i = startAt + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('}')) break;
    if (/^[A-Z_]+\s*=\s*.+$/.test(t.replace(/,$/, ''))) members.push(t.replace(/,\s*$/, ''));
  }
  const bodies = ['asText', 'reconcileUnit'].map((n) => {
    const raw = pickFn(src, n);
    return raw ? stripTypeScriptTypes(raw.replace(/^export function /, 'function ')) : '';
  });
  if (bodies.some((b) => !b)) return null;
  const code = `
    const ReconcileAction = { ${members.map((m) => m.replace(/\s*=\s*/, ': ')).join(', ')} };
    ${bodies.join('\n')}
    return { reconcileUnit, ReconcileAction };
  `;
  try {
    return new Function(code)();
  } catch (e) {
    console.error('reconcile 模块求值失败：' + e.message);
    return null;
  }
}

const store = read('platform/src/main/ets/sync/SyncStore.ets');
const planner = read('platform/src/main/ets/sync/SyncPlanner.ets');
const uploader = read('platform/src/main/ets/sync/UploadRunner.ets');
const engine = read('platform/src/main/ets/sync/SyncEngine.ets');

// ── 存储层 ──────────────────────────────────────────────────────────
check('S1 同步表不再用 ON_CONFLICT_REPLACE',
  !/insert\(\s*SYNC_TABLE\s*,\s*row\s*,\s*relationalStore\.ConflictResolution\.ON_CONFLICT_REPLACE/.test(store));
check('S2 不再导出 upsertUnit', !/export async function upsertUnit/.test(store) && !uploader.includes('upsertUnit('));
check('S2b 账本仍允许 REPLACE', /insert\(LOCAL_ASSET_TABLE, row, relationalStore\.ConflictResolution\.ON_CONFLICT_REPLACE\)/.test(store));
check('S3 更新行写 ASSET_UPDATE', /assetWithStatus\(asset, relationalStore\.AssetStatus\.ASSET_UPDATE\)/.test(store) && store.includes('export async function updateUnit'));
check('S4 新增/更新/删除/快照/账本函数齐全',
  ['insertUnit', 'updateUnit', 'deleteUnits', 'loadUnitSnapshot', 'loadLedger', 'markSynced', 'gcSyncAssets'].every((n) => store.includes(`export async function ${n}`) || store.includes(`export function ${n}`)));
check('S5 autoSync 关闭', /autoSync:\s*false/.test(store) && !/autoSync:\s*true/.test(store));
check('S6 去掉拉取复核假成功', !/runSyncAttempt\(store, relationalStore\.SyncMode\.SYNC_MODE_PULL/.test(store) && !/lastSyncNotice\s*=\s*'云端已收下/.test(store));
check('S7 空白稳定路径（units/<key>）', store.includes('/units/${stableKeyOf(assetName)}') && !store.includes('mkdtempSync(`${dir}/snapshot-'));
check('S8 状态写 ASSET_UPDATE 文件可确认', store.includes('ASSET_UPDATE'));

// ── 规划器 ──────────────────────────────────────────────────────────
check('P1 会话 unit_id 不含代际后缀', !planner.includes(`${':'}v${'${'}`) && !/entry\.id\}\s*:\s*v/.test(planner));
check('P2 会话键带 encodeSegment', /encodeSegmentOf\(entry\.id\)/.test(planner));
check('P3 只取最新规范代际', /entry\.generations\[entry\.generations\.length - 1\]/.test(planner));
check('P4 技能排除内置名单', /builtinNames/.test(planner) && /kind === UnitKind\.SKILL/.test(planner));
check('P5 工作区元数据单元', planner.includes('export function planWorkspaces') && planner.includes(`workspaceId, 'meta'`) === false
  ? planner.includes("'meta'") && planner.includes('sourceCwd')
  : planner.includes('sourceCwd'));
check('P6 projectKey/encodeSegment 规则存在', planner.includes('export function projectKeyOf') && planner.includes('export function encodeSegmentOf'));

// ── 上传器 ──────────────────────────────────────────────────────────
check('U1 对账走 reconcileUnit', uploader.includes('reconcileUnit('));
check('U2 先拉后推各一次', (uploader.match(/SYNC_MODE_CLOUD_FIRST/g) || []).length === 1
  && (uploader.match(/SYNC_MODE_NATIVE_FIRST/g) || []).length === 1);
check('U3 删除仅限本机归属', /row\.deviceId\s*===\s*myDevice/.test(uploader) && !/row\.deviceId\s*!==\s*myDevice/.test(uploader));
check('U4 推完后按引用 GC', uploader.indexOf('gcSyncAssets(ctx, keepIds, keepPaths)') > uploader.indexOf('SYNC_MODE_NATIVE_FIRST'));
check('U5 不上传只读其他设备的行（不覆盖）', uploader.includes('ReconcileAction.CONFLICT') && uploader.includes('ReconcileAction.PULL_NEWER'));

// ── 引擎 ────────────────────────────────────────────────────────────
check('E1 不再单独上传插件清单', !/uploadPluginManifest\(/.test(engine));
check('E2 插件清单并入计划', engine.includes('pluginManifestPlan()') && engine.includes('UnitKind.PLUGIN_MANIFEST'));
check('E3 引擎自身不再触发上传推送（推送只在 UploadRunner 一次）', !engine.includes('SYNC_MODE_NATIVE_FIRST'));
check('E4 宿主地址注入与跨端导入使用', engine.includes('attachHostOrigin') && engine.includes('SyncEngine.hostOrigin'));
check('E5 导入包含工作区/技能/附件/会话', engine.includes("'workspace'") || engine.includes('planWorkspaces('));
const importRunner = read('platform/src/main/ets/sync/ImportRunner.ets');

// ── 拉取恢复（API 26 按需资产下载）────────────────────────────────────
check('PE1 拉取前过滤旧 snapshot 并预建稳定资产目录',
  engine.includes('splitImportCandidates') && engine.includes('ensureImportAssetDirs(ctx') && engine.includes('isLegacySnapshotAssetPath'));
check('PE2 API 26 按需下载资产 + 回退预建后二次拉取',
  engine.includes('runCloudSyncEx(store') && engine.includes('enableCloudSync(store, false)')
  && store.includes('assetDownloadOnDemand = true') && store.includes('store.cloudSyncEx(config'));
check('PE3 旧 snapshot 不再作为可导入记录',
  importRunner.includes('旧版快照记录不支持恢复（已跳过）') && importRunner.includes('isLegacySnapshotAssetPath(c.assetPath)'));
check('PE4 重复拉取会话交宿主比较（不按原始 sha 拒绝）',
  importRunner.includes('if (fs.accessSync(target) && !session)') && !/if \(fs\.accessSync\(target\)\)\s*\{/.test(importRunner));
check('PE5 导入进度排除 workspace 元数据',
  importRunner.includes("candidates[i].kind !== 'workspace'"));
check('PE6 上传逐项问题持久化/坏行修复',
  engine.includes('dshm-sync-last-issues.txt') && engine.includes('uploadIssuesText(report)')
  && uploader.includes('删旧重建') && uploader.includes('row.deviceId === myDevice'));
const settings = read('platform/src/main/ets/view/CloudSyncSettings.ets');
const overlay = read('platform/src/main/ets/view/HuaweiAccountOverlay.ets');
const center = read('platform/src/main/ets/account/HuaweiAccountCenter.ets');
const shells = [
  read('entry/src/main/ets/pages/WebApp.ets'),
  read('tablet/src/main/ets/pages/WebApp.ets'),
  read('phone/src/main/ets/pages/WebApp.ets')
];
check('PE7 从云端恢复插件只开精简插件面板（不重复整页云备份 UI，三端统一由共享浮层调度）',
  settings.includes('pluginOnly: boolean = false')
  && settings.includes('if (this.pluginOnly)') && settings.includes('this.PluginRestoreGroup()')
  && settings.includes('if (!this.pluginOnly && this.restoreNote.length > 0)')
  && settings.includes("if (!this.pluginOnly) {\n              /* ── 同步范围")
  && center.includes('onOpenPanel(ACCOUNT_PANEL_PLUGIN_RESTORE)')
  && overlay.includes('ACCOUNT_PANEL_PLUGIN_RESTORE') && overlay.includes('pluginOnly: true')
  && overlay.includes('pluginOnly: false')
  && shells.every((x) => x.includes('HuaweiAccountOverlay')
    && x.includes('HuaweiAccountCenter.dispatchCloudAction(')
    && x.includes('mode: this.accountCenterMode')
    && !x.includes('cloudSyncPluginOnly')
    && !x.includes('@State cloudSyncOpen')
    && !x.includes('@State huaweiAccountOpen')));

// ── 三端按设备独立备份/恢复（备份自己设备，拉取自己设备）──────────────
check('D1 上传计划统一加本机设备前缀并写入本机 device_id',
  engine.includes('SyncEngine.scopePlanForDevice(plan, deviceIdNow())')
  && engine.includes('unitId: scopeUnitId(deviceKey, p.unitId)')
  && uploader.includes('deviceId: myDevice'));
check('D2 拉取只发现本机设备行（两轮发现均按当前 deviceId 过滤）',
  (engine.match(/discoverImportCandidates\(store, \[\], deviceIdNow\(\)\)/g) || []).length >= 2
  && importRunner.includes('AND device_id = ? ORDER BY kind, unit_id')
  && importRunner.includes('deviceFilter.length > 0'));
check('D3 本机映射/统计/修复查询都限定 device_id = 当前设备',
  engine.includes("WHERE kind = 'workspace' AND device_id = ?")
  && engine.includes("WHERE kind = 'plugin_manifest' AND device_id = ?")
  && engine.includes('WHERE device_id = ?`, [deviceIdNow()]')
  && store.includes('WHERE device_id = ? GROUP BY kind'));
check('D4 恢复按钮按本设备口径且不被云备份开关误禁用',
  settings.includes("title: '从云端恢复'")
  && settings.includes('仅拉取本设备自己的云端备份并导入')
  && settings.includes('.enabled(this.engineState.signedIn && !this.busy)'));

// ── 对账行为 ────────────────────────────────────────────────────────
const mod = loadReconcile();
if (mod === null) {
  console.error('❌ 无法从 SyncModel.ets 抽出 reconcileUnit');
  process.exit(1);
}
const A = mod.ReconcileAction;
const SA = 'a'.repeat(64);
const SB = 'b'.repeat(64);
const SC = 'c'.repeat(64);
const cases = [
  ['本机有、表无 → 新增', mod.reconcileUnit(SA, '', '', '', 'me') === A.ADD],
  ['两边一致 → 跳过', mod.reconcileUnit(SA, SA, '', 'me', 'me') === A.SKIP],
  ['大小写相同 → 跳过', mod.reconcileUnit(SA.toUpperCase(), SA, '', 'other', 'me') === A.SKIP],
  ['本机有变化、云端自上次后未改 → 更新', mod.reconcileUnit(SB, SA, SA, 'other', 'me') === A.UPDATE],
  ['双方都改（行是其他设备）→ 冲突不覆盖', mod.reconcileUnit(SB, SC, SA, 'other', 'me') === A.CONFLICT],
  ['本机有变化、行是本机 → 更新', mod.reconcileUnit(SB, SC, SA, 'me', 'me') === A.UPDATE],
  ['本机未改、云端被其他设备更新 → 需拉取不覆盖', mod.reconcileUnit(SA, SB, SA, 'other', 'me') === A.PULL_NEWER],
  ['本机已删、行是本机 → 删除', mod.reconcileUnit('', SA, SA, 'me', 'me') === A.DELETE],
  ['本机已删、行是其他设备 → 不动', mod.reconcileUnit('', SA, SA, 'other', 'me') === A.SKIP],
  ['两边都没有 → 跳过', mod.reconcileUnit('', '', '', '', 'me') === A.SKIP],
  ['本机已删、行 device_id 空 → 不删', mod.reconcileUnit('', SA, SA, '', 'me') === A.SKIP],
];
for (const [name, cond] of cases) check('R ' + name, cond);

console.log(`  ok    ${passed} 条判据通过`);
if (failures.length > 0) {
  console.error(`\n❌ 同步 v2 对账不合格（${failures.length} 条）`);
  process.exit(1);
}
console.log('✅ 通过：UPDATE 模式、按设备归属删除、单次推送与对账表全部成立。');
