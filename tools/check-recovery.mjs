#!/usr/bin/env node
/*
 * 门禁：原生恢复模式（P0）+ last-good 快照（P1）+ 安全模式 / 3 检查点槽位（P2）。
 *
 * 校验点：
 *   1. Host 侧 dshm-recovery.cjs 只快照声明式配置，健康启动写 last-good + slot-1，
 *      相同配置不轮换，配置变化按 3 槽轮换，恢复后的 skip-next-healthy 标记被消费，
 *      安全模式标记/环境变量识别，失败只返回错误不抛异常；
 *   2. main.js / RuntimePort / NodeRuntime / DshHost 的恢复目录、安全模式 marker、
 *      隔离 safe-home 与 DSHM_SAFE_MODE=1 注入接线；
 *   3. ArkTS RecoveryController 的备份/校验/恢复/安全模式/诊断导出/脱敏与平台恢复类型、
 *      共享原生 RecoveryView、Restart 导出；
 *   4. 三端 EntryAbility 的 recoveryMode 跳过 Host 启动、WebApp 恢复页入口/覆盖层、
 *      快捷方式 id_recovery_mode（dshAction=recovery）与中英文案、手机 MobileShell 入口；
 *   5. dshm-recovery.cjs 进入 place-host-app / assert-resfile-sync 清单。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
let failed = 0;
function check(label, ok) {
  if (ok) {
    console.log(`PASS  ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${label}`);
  }
}

// ── 静态接线：Host 侧 ────────────────────────────────────────────────
const hostRecovery = read('hostcore/app/dshm-recovery.cjs');
const mainJs = read('hostcore/app/main.js');
const runtimePort = read('hostruntime/src/main/ets/runtime/RuntimePort.ets');
const nodeRuntime = read('hostruntime/src/main/ets/runtime/NodeRuntime.ets');
const dshHost = read('hostruntime/src/main/ets/runtime/DshHost.ets');
const place = read('tools/place-host-app.mjs');
const sync = read('tools/assert-resfile-sync.mjs');

check('Host 恢复模块导出快照/轮换/安全模式接口且仅覆盖声明式配置',
  hostRecovery.includes('function recordHealthyStart') && hostRecovery.includes('module.exports')
  && hostRecovery.includes('SNAPSHOT_VERSION = 1') && hostRecovery.includes('SLOT_COUNT = 3')
  && hostRecovery.includes("'profile/package.json'") && hostRecovery.includes("'profile/cordis.patch.yml'")
  && hostRecovery.includes("'profile/.dshm-plugin-rows.yml'") && hostRecovery.includes("'profile/.dsh-market/state.json'")
  && hostRecovery.includes("'home/cordis.patch.yml'") && hostRecovery.includes("'state.json'")
  && !/node_modules/.test(hostRecovery.match(/const SNAPSHOT_FILES = \[[\s\S]*?\];/)[0]));
check('main.js 读取 DSHM_RECOVERY_DIR / DSHM_SAFE_MODE，安全模式跳过快照，host-ready 带 safeMode',
  mainJs.includes("require('./dshm-recovery.cjs')")
  && mainJs.includes('DSHM_RECOVERY_DIR') && mainJs.includes('DSHM_SAFE_MODE')
  && mainJs.includes('recovery.isSafeModeActive')
  && mainJs.includes('safeMode: SAFE_MODE')
  && mainJs.includes('!SAFE_MODE && PROFILE === \'ondevice\'')
  && mainJs.includes('coreVersion: meta && typeof meta.coreVersion')
  && mainJs.includes('recovery.recordHealthyStart({'));
check('RuntimePort 注入 DSHM_RECOVERY_DIR 与 DSHM_SAFE_MODE=1',
  runtimePort.includes('recoveryDir: string = \'\', safeMode: boolean = false')
  && runtimePort.includes('DSHM_RECOVERY_DIR=${recoveryDir}')
  && runtimePort.includes("env.push('DSHM_SAFE_MODE=1')"));
check('NodeRuntime 计算 recoveryDir 并把 safeMode 传入 buildHostEnv',
  nodeRuntime.includes('${this.sandboxHome}/dsh/recovery')
  && nodeRuntime.includes('safeMode: boolean = false')
  && nodeRuntime.includes('recoveryDir, safeMode'));
check('DshHost 使用 safe-mode.flag 与隔离 safe-home，并把 isSafeMode 传入 port.start',
  dshHost.includes("recovery/safe-mode.flag") && dshHost.includes('recovery/safe-home')
  && dshHost.includes('effectiveHomeDir()') && dshHost.includes('this.isSafeMode()'));
check('place-host-app / assert-resfile-sync 清单包含 dshm-recovery.cjs',
  place.includes("FILES.push('dshm-recovery.cjs')") && sync.includes("'dshm-recovery.cjs'")
  && existsSync(join(ROOT, 'hostcore/app/dshm-recovery.cjs')));

// ── 静态接线：ArkTS 恢复控制器 / 共享 UI / 平台导出 ──────────────────
const controller = read('hostruntime/src/main/ets/recovery/RecoveryController.ets');
const types = read('platform/src/main/ets/recovery/RecoveryTypes.ets');
const view = read('platform/src/main/ets/view/RecoveryView.ets');
const restart = read('platform/src/main/ets/system/Restart.ets');
const platformIndex = read('platform/src/main/ets/Index.ets');
const hostIndex = read('hostruntime/src/main/ets/Index.ets');
const keys = ['state.json', 'profile/package.json', 'profile/cordis.patch.yml',
  'profile/.dshm-plugin-rows.yml', 'profile/.dsh-market/state.json', 'home/cordis.patch.yml'];

check('RecoveryController 实现快照校验/备份/恢复/安全模式/诊断导出/脱敏',
  controller.includes('export class RecoveryController implements RecoveryControllerApi')
  && controller.includes('async backup(')
  && controller.includes('restoreSnapshotDir(')
  && controller.includes('sha256OfFile(src)')
  && controller.includes('skip-next-healthy.json')
  && controller.includes('safe-mode.flag')
  && controller.includes('enterSafeMode()') && controller.includes('exitSafeMode()')
  && controller.includes('exportDiagnostics()') && controller.includes('redactText(')
  && controller.includes('[REDACTED]') && controller.includes('publicDownloadFolder')
  && controller.includes('newestVersion(installed)')
  && keys.every((key) => controller.includes(key)));
check('恢复快照文件清单在 Host/ArkTS 两侧一致',
  keys.every((key) => hostRecovery.includes(`key: '${key}'`)));
check('平台 RecoveryTypes 定义状态/检查点/动作结果契约',
  types.includes('export interface RecoveryPluginRow')
  && types.includes('export interface RecoveryCheckpointSummary')
  && types.includes('export interface RecoveryState')
  && types.includes('export interface RecoveryControllerApi')
  && types.includes('emptyRecoveryState'));
check('RecoveryView 提供失败原因/回滚/诊断导出/插件禁用与重置/检查点/安全模式与二次确认',
  view.includes('启动失败原因') && view.includes('回滚核心版本') && view.includes('导出诊断')
  && view.includes('插件配置') && view.includes('禁用最近启用的插件') && view.includes('重置用户插件行')
  && view.includes('上次可用配置 / 检查点') && view.includes('回到上次可用配置')
  && view.includes('slot:${item.slotId}') && view.includes('安全模式')
  && view.includes('以安全模式启动') && view.includes('退出安全模式并重启')
  && view.includes('再次点击确认') && view.includes('restartApplication('));
check('RecoveryView 按钮与设备与连接/生成二维码同款黑底白字紧凑样式（36vp/14字号/12圆角）',
  view.includes('themeDark')
  && view.includes('private actionButton(label: string, action: string, enabled: boolean)')
  && view.includes(".height(36)") && view.includes(".padding({ left: 14, right: 14 })")
  && view.includes('.fontSize(Fs.SECONDARY)') && view.includes(".fontColor('#FFFFFF')")
  && view.includes(".backgroundColor('#1F2329')") && view.includes('.borderRadius(12)')
  && view.includes('private checkpointRestoreButton(item: RecoveryCheckpointSummary)')
  && view.includes('.height(28)') && view.includes('.borderRadius(8)')
  && view.includes('private primaryActionBar()') && view.includes("Text('重启应用')")
  && view.includes('Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center })')
  && !view.includes('HdsTabs') && !view.includes('actionButtonMaterial('));
check('Restart 使用 appRecovery.setRestartWant/restartApp 并带 terminateSelf 兜底',
  restart.includes('appRecovery.setRestartWant') && restart.includes('appRecovery.restartApp')
  && restart.includes('terminateSelf'));
check('platform / hostruntime 导出恢复类型、视图、重启与控制器',
  platformIndex.includes("export { RecoveryView } from './view/RecoveryView'")
  && platformIndex.includes("export { restartApplication } from './system/Restart'")
  && platformIndex.includes("RecoveryControllerApi")
  && hostIndex.includes("export { RecoveryController } from './recovery/RecoveryController'"));

// ── 静态接线：三端入口/页面/快捷方式 ────────────────────────────────
for (const mod of ['entry', 'tablet', 'phone']) {
  const ability = read(`${mod}/src/main/ets/entryability/EntryAbility.ets`);
  const webApp = read(`${mod}/src/main/ets/pages/WebApp.ets`);
  const shortcuts = JSON.parse(read(`${mod}/src/main/resources/base/profile/shortcuts_config.json`));
  const shortcutList = Array.isArray(shortcuts.shortcuts) ? shortcuts.shortcuts : [];
  const recoveryShortcut = shortcutList.find((item) => item.shortcutId === 'id_recovery_mode');
  const wants = recoveryShortcut && Array.isArray(recoveryShortcut.wants) ? recoveryShortcut.wants : [];
  const baseStrings = JSON.parse(read(`${mod}/src/main/resources/base/element/string.json`)).string || [];
  const enStrings = JSON.parse(read(`${mod}/src/main/resources/en_US/element/string.json`)).string || [];
  check(`${mod}: EntryAbility 识别 dshAction=recovery 且在恢复模式跳过预检与 Host 启动链`,
    ability.includes('KEY_RECOVERY_MODE') && ability.includes("parsed.action === 'recovery'")
    && ability.includes('AppStorage.setOrCreate<boolean>(KEY_RECOVERY_MODE, this.recoveryMode)')
    && ability.includes('if (this.recoveryMode)') && ability.includes('跳过 Host 启动链')
    && ability.includes('!this.recoveryMode'));
  check(`${mod}: WebApp 挂载 RecoveryView 与关于式 Sheet、桥接鸿蒙特性入口并保留强制恢复页`,
    webApp.includes('KEY_RECOVERY_MODE') && webApp.includes('@StorageProp(KEY_RECOVERY_MODE)')
    && webApp.includes('private prepareRecoveryController') && webApp.includes('new RecoveryController')
    && webApp.includes('resolveHostDataDir') && webApp.includes("id === 'recovery'")
    && webApp.includes("Button('恢复模式')") && webApp.includes('RecoveryView({')
    && webApp.includes("'openRecoveryPanel'") && webApp.includes('private openRecoveryPanelFromBridge')
    && webApp.includes('this.recoveryOpen = true') && webApp.includes('ProjectRecoverySheet')
    && webApp.includes('.bindSheet($$this.recoveryOpen, this.ProjectRecoverySheet()')
    && webApp.includes('sheetMode: true')
    && webApp.includes('this.recoveryForced && this.recoveryController !== undefined'));
  check(`${mod}: 快捷方式 id_recovery_mode → dshAction=recovery 且中英文案就位`,
    recoveryShortcut !== undefined && recoveryShortcut.label === '$string:shortcut_recovery_mode'
    && wants.some((want) => want.moduleName === mod && want.abilityName === 'EntryAbility'
      && want.parameters && want.parameters.dshAction === 'recovery')
    && baseStrings.some((item) => item.name === 'shortcut_recovery_mode')
    && enStrings.some((item) => item.name === 'shortcut_recovery_mode'));
}
const mobileShell = read('phone/src/main/ets/mobile/MobileShell.ets');
const phoneWebApp = read('phone/src/main/ets/pages/WebApp.ets');
check('phone: MobileShell 恢复模式按钮与鸿蒙特性入口都接回 WebApp 恢复 Sheet',
  mobileShell.includes('onOpenRecovery: () => void') && mobileShell.includes("Button('恢复模式')")
  && mobileShell.includes('this.onOpenRecovery()')
  && mobileShell.includes('openRecoveryFromHarmony')
  && mobileShell.includes("HarmonyMethodRow('恢复模式', 'recovery', false)")
  && mobileShell.includes('HarmonyHomePage()')
  && phoneWebApp.includes('onOpenRecovery:'));
const remoteClient = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
const bootRescueClient = read('hostcore/plugins/dshm-boot-rescue/lib/client.js');
check('Web 鸿蒙特性设置页接入「恢复模式」卡片并桥接原生 Sheet',
  remoteClient.includes("title: '恢复模式'") && remoteClient.includes('openRecoveryMode')
  && remoteClient.includes('bridge.openRecoveryPanel') && remoteClient.includes("'打开恢复模式'"));
check('安全中心覆盖层按窗口标题栏让位变量整体下移，避开右上角三键',
  bootRescueClient.includes('.dshm-sec-overlay')
  && /\.dshm-sec-overlay\{[^}]*padding:var\(--dshm-decor-height,0px\) 0 0 0/.test(bootRescueClient)
  && /\.dshm-sec-overlay\{[^}]*box-sizing:border-box/.test(bootRescueClient));

// ── 功能桩：Host 快照 / 轮换 / skip 标记 / 安全模式 ────────────────
const recovery = require(join(ROOT, 'hostcore/app/dshm-recovery.cjs'));
const tmp = mkdtempSync(join(tmpdir(), 'dshm-recovery-check-'));
try {
  const baseDir = join(tmp, 'dsh');
  const homeDir = join(baseDir, 'home');
  const profileDir = join(homeDir, 'profiles', 'ondevice');
  const recoveryDir = join(baseDir, 'recovery');
  mkdirSync(profileDir, { recursive: true });
  const write = (path, text) => {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text, 'utf8');
  };
  write(join(profileDir, 'package.json'), '{"name":"profile","v":1}\n');
  write(join(profileDir, 'cordis.patch.yml'), 'plugins: {}\n');
  write(join(profileDir, '.dshm-plugin-rows.yml'), 'rows: []\n');
  write(join(profileDir, '.dsh-market', 'state.json'), '{"v":1}\n');
  write(join(homeDir, 'cordis.patch.yml'), 'home: patch\n');
  // 刻意放一个不应被快照的 node_modules 文件，验证只抓声明式配置。
  write(join(profileDir, 'node_modules', 'x', 'index.js'), 'module.exports = 1;\n');

  const opts = { recoveryDir, baseDir, homeDir, profileDir, reason: 'test', coreVersion: '1.0.0' };
  const diags = [];
  const first = recovery.recordHealthyStart({ ...opts, diag: (line) => diags.push(line) });
  const lastGoodManifest = JSON.parse(readFileSync(join(recoveryDir, 'last-good', 'manifest.json'), 'utf8'));
  const slot1Manifest = JSON.parse(readFileSync(join(recoveryDir, 'checkpoints', 'slot-1', 'manifest.json'), 'utf8'));
  check('首次健康启动写入 last-good 与 slot-1，state.json 缺失时回退启动核心版本',
    first.ok === true && first.changed === true
    && lastGoodManifest.version === 1 && lastGoodManifest.coreVersion === '1.0.0'
    && slot1Manifest.coreVersion === '1.0.0'
    && lastGoodManifest.files['state.json'].present === false
    && lastGoodManifest.files['profile/package.json'].present === true
    && readFileSync(join(recoveryDir, 'last-good', 'files', 'profile', 'package.json'), 'utf8').includes('"v":1')
    && !existsSync(join(recoveryDir, 'last-good', 'files', 'profile', 'node_modules'))
    && diags.length === 0);
  const second = recovery.recordHealthyStart(opts);
  check('配置未变化时健康启动不重复写快照',
    second.ok === true && second.changed === false
    && readFileSync(join(recoveryDir, 'last-good', 'manifest.json'), 'utf8')
      === JSON.stringify(lastGoodManifest, null, 2) + '\n');

  check('skip-next-healthy 标记被首次健康启动消费并跳过轮换',
    recovery.writeSkipMarker(recoveryDir, 'restore') === true
    && existsSync(join(recoveryDir, 'skip-next-healthy.json'))
    && recovery.recordHealthyStart(opts).skipped === true
    && !existsSync(join(recoveryDir, 'skip-next-healthy.json'))
    && recovery.recordHealthyStart(opts).changed === false);

  write(join(profileDir, 'package.json'), '{"name":"profile","v":2}\n');
  const changeB = recovery.recordHealthyStart(opts);
  write(join(profileDir, 'package.json'), '{"name":"profile","v":3}\n');
  const changeC = recovery.recordHealthyStart(opts);
  write(join(profileDir, 'package.json'), '{"name":"profile","v":4}\n');
  const changeD = recovery.recordHealthyStart(opts);
  const pkgIn = (slot) => readFileSync(join(recoveryDir, 'checkpoints', slot, 'files', 'profile', 'package.json'), 'utf8');
  const slots = ['slot-1', 'slot-2', 'slot-3'];
  check('配置连续变化时 3 个检查点槽位按最近优先轮换并淘汰最旧',
    changeB.changed === true && changeC.changed === true && changeD.changed === true
    && slots.every((slot) => existsSync(join(recoveryDir, 'checkpoints', slot, 'manifest.json')))
    && pkgIn('slot-1').includes('"v":4') && pkgIn('slot-2').includes('"v":3')
    && pkgIn('slot-3').includes('"v":2')
    && !existsSync(join(recoveryDir, 'checkpoints', 'slot-4')));

  const coreChange = recovery.recordHealthyStart({ ...opts, coreVersion: '1.0.1' });
  const newSlot1 = JSON.parse(readFileSync(join(recoveryDir, 'checkpoints', 'slot-1', 'manifest.json'), 'utf8'));
  const newSlot2 = JSON.parse(readFileSync(join(recoveryDir, 'checkpoints', 'slot-2', 'manifest.json'), 'utf8'));
  check('核心版本变化会刷新检查点并保留旧核心版本记录',
    coreChange.changed === true && newSlot1.coreVersion === '1.0.1' && newSlot2.coreVersion === '1.0.0');

  write(join(baseDir, 'state.json'), '{"current":"9.9.9","previous":"8.8.8"}\n');
  const statePrecedence = recovery.recordHealthyStart({ ...opts, coreVersion: 'ignored' });
  const stateManifest = JSON.parse(readFileSync(join(recoveryDir, 'last-good', 'manifest.json'), 'utf8'));
  check('state.json 存在时快照记录 state.current 核心版本',
    statePrecedence.ok === true && stateManifest.coreVersion === '9.9.9'
    && stateManifest.files['state.json'].present === true);

  check('recordHealthyStart 缺路径/异常只返回失败不抛给启动链',
    recovery.recordHealthyStart({}).ok === false
    && recovery.recordHealthyStart({ recoveryDir, baseDir: '', homeDir, profileDir }).ok === false);

  const marker = recovery.safeModeMarkerPath(recoveryDir);
  check('安全模式识别同时支持 DSHM_SAFE_MODE=1 与 safe-mode.flag 标记',
    recovery.isSafeModeActive({ env: {}, recoveryDir }) === false
    && recovery.isSafeModeActive({ env: { DSHM_SAFE_MODE: '1' }, recoveryDir }) === true
    && (writeFileSync(marker, '{}\n'),
      recovery.isSafeModeActive({ env: {}, recoveryDir }) === true)
    && recovery.safeModeMarkerPath(recoveryDir).endsWith('/safe-mode.flag'));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
}

if (failed > 0) {
  console.log(`FAILED: ${failed} 项`);
  process.exit(1);
}
console.log('OK：恢复模式（Host 快照/3 槽轮换/安全模式 + ArkTS 恢复页 + 三端入口）检查通过');
