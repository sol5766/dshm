#!/usr/bin/env node
/**
 * 门禁：settings / connectors 域台账 ↔ 槽位契约 ↔ 原版渲染点 的三边对账。
 *
 * 【解决什么】本域 17 槽分布在四类真实宿主里（设置窗口 chrome / 设置分区正文 /
 * 插件管理器页签 / 首启弹窗）。只靠"槽名像设置"就标 native，会把原生自绘冒充原版承载；
 * 反过来，把已有对应位置的分区正文也一并回退，则白丢已经能做的承载面。这里把
 * `tools/lib/settings-domain-slots.mjs` 的事实表当唯一台账：
 *
 *   · 契约里本域每一槽都必须有台账行（新增/改名的槽会判红，逼着先写清宿主与锚点）；
 *   · 台账判 `fallback` ⇒ 契约必须是 `webui-fallback`（且 note 非空）；
 *     台账判 `native`   ⇒ 契约必须 `native`、有 mode，并且 anchor 同时写宿主 `client.js`
 *     与 ArkUI 挂载文件（与 check-webui-slot-contract 的双登记同口径）；
 *   · 有的解包核心树时，台账 `anchor` 必须在所声明的 stock 文件里**恰好命中一次**——
 *     上游换版 / 改名会立刻判红，而不是让原生挂在已经不存在的点上。
 *
 * 【怎么查】`node tools/check-settings-domain-slots.mjs`
 *           `--self-test` 变异体：台账与契约矛盾、漏登、重复、锚点漂移、native 缺 target、
 *           契约多出本域槽、mode 缺一侧，七类都必须判红。
 *   核心树查找顺序：`DSHM_CORE_ROOT` → 本仓 `dist/core/work` → 同级原仓
 *   `../dshm-native-web-menus`。都没有时**只跳过锚点存在性**，台账/契约对账照跑。
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SETTINGS_DOMAIN_SLOTS,
  settingsDomainSlotIds
} from './lib/settings-domain-slots.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const HOST_CLIENT = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const SURFACE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets');

/** 本域 id 的形状：settings.* / connectors.* / connector.account（工厂）。 */
const DOMAIN_ID = /^(settings\.|connectors\.|connector\.account$)/;
const DOMAIN_MODES = new Set(['settings-domain']);

function readModes() {
  const host = readFileSync(HOST_CLIENT, 'utf8');
  const surface = readFileSync(SURFACE, 'utf8');
  const hostModes = new Set();
  for (const hit of host.matchAll(/const MODE_[A-Z0-9_]+\s*=\s*'([^']+)'/g)) { hostModes.add(hit[1]); }
  const surfaceModes = new Set();
  for (const hit of surface.matchAll(/export const DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+:\s*string\s*=\s*'([^']+)'/g)) {
    surfaceModes.add(hit[1]);
  }
  return { hostModes, surfaceModes };
}

/** 找到一个可读的解包核心树根（只在做锚点存在性时用）。 */
function findCoreRoot() {
  const bases = [];
  if (typeof process.env.DSHM_CORE_ROOT === 'string' && process.env.DSHM_CORE_ROOT.length > 0) {
    bases.push(process.env.DSHM_CORE_ROOT);
  }
  bases.push(join(ROOT, 'dist', 'core', 'work'));
  // 同级只读原仓（本仓是它的域快照时，核心树只在原仓里）。
  bases.push(join(ROOT, '..', '..', 'dshm-native-web-menus', 'dist', 'core', 'work'));
  for (const base of bases) {
    if (!existsSync(base)) continue;
    // 允许直接给 @deepseek-ai 目录。
    if (existsSync(join(base, 'dsh-client-ui-settings-general'))) return base;
    let names = [];
    try { names = readdirSync(base); } catch (error) { continue; }
    for (const name of names) {
      if (!name.startsWith('dsh-core-')) continue;
      const scoped = join(base, name, 'node_modules', '@deepseek-ai');
      if (existsSync(join(scoped, 'dsh-client-ui-settings-general'))) return scoped;
    }
  }
  return '';
}

/**
 * 纯校验：台账自洽 + 与契约对账 + （可选）原版锚点存在性。
 * @param ledger - 台账数组。
 * @param contract - 已解析的契约对象。
 * @param modes - 宿主/ArkUI 两侧的模式常量集合。
 * @param coreRoot - 解包核心树根；空串 = 跳过锚点存在性。
 * @returns {string[]} 错误串数组（空 = 通过）。
 */
export function validate(ledger, contract, modes, coreRoot) {
  const errors = [];
  if (!Array.isArray(ledger) || ledger.length === 0) { return ['台账为空']; }
  if (contract === null || typeof contract !== 'object') { return ['契约不是对象']; }

  const seen = new Set();
  for (const row of ledger) {
    const id = typeof row?.id === 'string' ? row.id : '';
    if (id.length === 0) { errors.push('台账行缺 id'); continue; }
    if (!DOMAIN_ID.test(id)) { errors.push(`台账 ${id} 不属于本域（settings.* / connectors.* / connector.account）`); }
    if (seen.has(id)) { errors.push(`台账 ${id} 重复`); }
    seen.add(id);
    if (typeof row.stock !== 'string' || row.stock.length === 0) { errors.push(`台账 ${id} 缺 stock 文件`); }
    if (typeof row.anchor !== 'string' || row.anchor.trim().length < 8) { errors.push(`台账 ${id} 的 anchor 过短`); }
    if (row.verdict !== 'native' && row.verdict !== 'fallback' && row.verdict !== 'pending') {
      errors.push(`台账 ${id} 的 verdict 非法：${String(row.verdict)}`);
    }
    if (typeof row.reason !== 'string' || row.reason.trim().length < 8) { errors.push(`台账 ${id} 没写清理由（reason）`); }
    if ((row.verdict === 'native' || row.verdict === 'pending') &&
      (typeof row.target !== 'string' || row.target.trim().length < 4)) {
      errors.push(`台账 ${id} 判 ${row.verdict} 却没写原生位置（target）`);
    }
  }

  const rows = [...(contract.slots ?? []), ...(contract.factories ?? [])];
  const byId = new Map();
  for (const row of rows) {
    if (typeof row?.id === 'string') { byId.set(row.id, row); }
  }
  for (const [id, row] of byId.entries()) {
    // 已经由既有 settings 模式承载的 settings.section / settings.general.* 不归本台账；
    // 本台账要求两类槽都必须有台账行：
    //   · 仍在回退的本域槽（webui-fallback）；
    //   · 已由本域 settings-domain 模式承载的 native 槽。
    // 只查回退行会漏掉“契约已是 native、台账却没登记”的整槽，等于把宿主与锚点证据丢了。
    const ownedByLedger = row.surface === 'webui-fallback'
      || (row.surface === 'native' && DOMAIN_MODES.has(row.mode));
    if (DOMAIN_ID.test(id) && ownedByLedger && !seen.has(id)) {
      const kind = row.surface === 'native' ? `native/${String(row.mode)}` : 'webui-fallback';
      errors.push(`契约有本域槽 ${id}（${kind}），台账里没有（先登记宿主与锚点）`);
    }
  }

  for (const row of ledger) {
    const entry = byId.get(row.id);
    if (entry === undefined) { errors.push(`台账 ${row.id} 不在契约里`); continue; }
    if (row.verdict === 'fallback' || row.verdict === 'pending') {
      // pending = 原生位置已认定、挂载未接：契约仍必须是回退，直到挂载与断言一起落地。
      if (entry.surface !== 'webui-fallback') {
        errors.push(`台账 ${row.id} 判 ${row.verdict}，契约却是 ${String(entry.surface)}（未挂载前不许标 native）`);
      }
      if (typeof entry.note !== 'string' || entry.note.trim().length < 6) {
        errors.push(`契约 ${row.id} 标了回退却没写理由（note）`);
      }
      continue;
    }
    if (entry.surface !== 'native') {
      errors.push(`台账 ${row.id} 判 native，契约却是 ${String(entry.surface)}`);
      continue;
    }
    const mode = typeof entry.mode === 'string' ? entry.mode : '';
    if (mode.length === 0) { errors.push(`契约 ${row.id} 缺 mode`); }
    else if (!DOMAIN_MODES.has(mode)) { errors.push(`契约 ${row.id} 的 mode ${mode} 不属于本域（应为 settings-domain）`); }
    else {
      if (!modes.hostModes.has(mode)) { errors.push(`本域 mode ${mode} 不在宿主 client.js 里`); }
      if (!modes.surfaceModes.has(mode)) { errors.push(`本域 mode ${mode} 不在 ArkUI 模式常量里`); }
    }
    const anchor = typeof entry.anchor === 'string' ? entry.anchor : '';
    if (!anchor.includes('client.js') || !anchor.includes('DesktopSettingsDomainSlot.ets')) {
      errors.push(`契约 ${row.id} 的 anchor 必须同时引用宿主 client.js 与 ArkUI 挂载点 DesktopSettingsDomainSlot.ets`);
    }
  }

  if (coreRoot.length > 0) {
    const cache = new Map();
    for (const row of ledger) {
      const file = join(coreRoot, ...String(row.stock).split('/'));
      if (!existsSync(file)) { errors.push(`台账 ${row.id} 的 stock 文件不存在：${row.stock}`); continue; }
      let text = cache.get(file);
      if (text === undefined) { text = readFileSync(file, 'utf8'); cache.set(file, text); }
      const expected = Number.isInteger(row.hits) && row.hits > 0 ? row.hits : 1;
      const hits = text.split(row.anchor).length - 1;
      if (hits !== expected) { errors.push(`台账 ${row.id} 的锚点在 ${row.stock} 命中 ${hits} 次（应为 ${expected}）`); }
    }
  }
  return errors;
}

/** 以契约里的本域行覆盖/追加台账（供自检构造变异体，不写盘）。 */
function cloneLedger() {
  return SETTINGS_DOMAIN_SLOTS.map((row) => ({ ...row }));
}

function main() {
  for (const file of [CONTRACT, HOST_CLIENT, SURFACE]) {
    if (!existsSync(file)) { console.error(`❌ 缺少前置文件：${file}`); process.exit(3); }
  }
  let contract;
  try {
    contract = JSON.parse(readFileSync(CONTRACT, 'utf8'));
  } catch (error) {
    console.error(`❌ 契约不是合法 JSON：${error.message}`);
    process.exit(1);
  }
  const modes = readModes();
  const coreRoot = findCoreRoot();
  const args = process.argv.slice(2);

  if (args.includes('--self-test')) {
    const failures = [];
    const expectFail = (name, ledger, mutatedContract = contract, scan = coreRoot) => {
      const errors = validate(ledger, mutatedContract, modes, scan);
      if (errors.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${errors[0]}`); }
    };
    const cloneContract = () => JSON.parse(JSON.stringify(contract));
    const nativeId = 'settings.models.footer';
    const fallbackId = 'settings.action';

    // 先造一份"footer 已转正"的契约 + 台账，后续变异体都在这个前提下破坏单条判据。
    const nativeContract = cloneContract();
    const nativeRow = nativeContract.slots.find((row) => row.id === nativeId);
    nativeRow.surface = 'native';
    nativeRow.mode = 'settings-domain';
    nativeRow.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1 / '
      + 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets:1';
    nativeRow.note = '测试用：footer 已按 settings-domain 承载';
    const nativeLedger = cloneLedger();
    const nativeEntry = nativeLedger.find((row) => row.id === nativeId);
    nativeEntry.verdict = 'native';
    nativeEntry.target = '测试用原生位置';

    const flipped = cloneLedger();
    const flippedRow = flipped.find((row) => row.id === nativeId);
    flippedRow.verdict = 'fallback';
    flippedRow.reason = '测试用：把已判 native 的槽退回回退';
    delete flippedRow.target;
    expectFail('台账把 native 槽退回 fallback（契约是 native）', flipped, nativeContract);

    const missing = cloneLedger().filter((row) => row.id !== 'connectors.custom');
    expectFail('台账漏登一个契约里存在的本域槽', missing);

    const duplicated = cloneLedger();
    duplicated.push({ ...duplicated[0] });
    expectFail('台账重复登记同一槽', duplicated);

    const badVerdict = cloneLedger();
    // 去掉 target 才能真的命中“native 却缺原生位置”的判据；只改 verdict 时，
    // 原本就带 target 的行仍然合法，变异体永远不会被判红。
    const badTarget = badVerdict[0];
    badTarget.verdict = 'native';
    delete badTarget.target;
    expectFail('台账 native 行缺 target', badVerdict);

    const dropped = cloneContract();
    dropped.slots = dropped.slots.filter((row) => row.id !== fallbackId);
    expectFail('契约删掉一个本域槽（台账还在）', cloneLedger(), dropped);

    const extra = cloneContract();
    extra.slots.push({ id: 'settings.synthetic.extra', kind: 'single', scope: '', owner: 'synthetic',
      surface: 'webui-fallback', note: '测试用：契约多出一个本域槽' });
    expectFail('契约多出一个台账没有的本域槽', cloneLedger(), extra);

    // native + anchor 只写宿主侧：双登记必须判红（有 mode 才走到 anchor 判定）。
    const halfAnchor = cloneContract();
    const target = halfAnchor.slots.find((row) => row.id === nativeId);
    target.surface = 'native';
    target.mode = 'settings-domain';
    target.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1';
    target.note = '测试用：只登记宿主侧';
    expectFail('native 行 anchor 缺少 ArkUI 挂载点', nativeLedger, halfAnchor);

    const wrongMode = cloneContract();
    const wrong = wrongMode.slots.find((row) => row.id === nativeId);
    wrong.surface = 'native';
    wrong.mode = 'no-such-mode';
    wrong.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:1 / DesktopSettingsDomainSlot.ets:1';
    wrong.note = '测试用：mode 不存在';
    expectFail('native 行 mode 两侧都不存在', nativeLedger, wrongMode);

    // 锚点漂移只在有核心树时验证：拿一条肯定不存在的 anchor 去扫。
    if (coreRoot.length > 0) {
      const drift = cloneLedger();
      drift[0].anchor = 'renderSlot(\'settings.no-such-slot\', {})';
      expectFail('台账 anchor 在原版文件里命中 0 次', drift);
    } else {
      console.log('  skip  锚点漂移变异体（没有解包核心树）');
    }

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${failures.length === 0 ? '全部' : failures.length} 类变异体判红`);
    return;
  }

  const errors = validate(SETTINGS_DOMAIN_SLOTS, contract, modes, coreRoot);
  if (errors.length > 0) {
    for (const error of errors.slice(0, 40)) { console.log(`  FAIL  ${error}`); }
    if (errors.length > 40) { console.log(`  … 还有 ${errors.length - 40} 条`); }
    console.error(`❌ settings 域台账 ${errors.length} 项不成立`);
    process.exit(1);
  }
  const natives = SETTINGS_DOMAIN_SLOTS.filter((row) => row.verdict === 'native').length;
  console.log(`✅ settings 域台账：${SETTINGS_DOMAIN_SLOTS.length} 槽，native ${natives} / fallback ` +
    `${SETTINGS_DOMAIN_SLOTS.length - natives}；原版锚点对账 ${coreRoot.length > 0 ? '通过（' + coreRoot.split(/[\\/]/).slice(-1)[0] + '）' : '跳过（无核心树）'}`);
  console.log(`   id：${settingsDomainSlotIds().join(', ')}`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-settings-domain-slots.mjs')) { main(); }
