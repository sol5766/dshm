#!/usr/bin/env node
// 第 11 轮插件深水区 follow-up（R10-4 G-01..G-15 + R10-2 插件视觉 #8-14 + R10-5 插件深色 D10-05/07/08）门禁。
// 用法：node tools/check-plugin-followup-6.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const hasAll = (text, needles) => needles.every((n) => text.includes(n));

function stringMap(lang, file) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`));
  const map = {};
  for (const row of j.string) map[row.name] = row.value;
  return map;
}

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s/g)].map((m) => m[0]).sort().join(',');
}

const R11_FILE = 'desktop_plugin_followup_r11.json';
const CJK = /[\u3400-\u9fff]/;

export function loadSources() {
  const src = (name) => read(`entry/src/main/ets/desktop/${name}.ets`);
  return {
    maintenance: src('DesktopPluginMaintenance'),
    maintenanceDialog: src('DesktopPluginMaintenanceDialog'),
    install: src('DesktopPluginInstall'),
    installDialog: src('DesktopPluginInstallDialog'),
    settings: src('DesktopPluginSettings'),
    settingsModel: src('DesktopPluginSettingsModel'),
    pane: src('DesktopPluginsPane'),
    bundleComponents: src('DesktopPluginBundleComponents'),
    nativeSurface: src('DesktopNativePluginSurface'),
    cordisControl: src('DesktopCordisControl'),
    cordisCard: src('DesktopCordisCardView'),
    settingsBase: stringMap('base', 'desktop_plugin_settings.json'),
    settingsEn: stringMap('en_US', 'desktop_plugin_settings.json'),
    r11Base: stringMap('base', R11_FILE),
    r11En: stringMap('en_US', R11_FILE)
  };
}

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
const REOPEN_EVENT_STATE = 'plugin-install-state';

function loadInstallModel(source) {
  const code = stripTypeScriptTypes(source, { mode: 'strip' })
    .replace(/^import[\s\S]*?from '[^']+';\n/gm, '')
    .replace(/@Observed\s*/g, '')
    .replaceAll('export ', '');
  const sandbox = {
    URL,
    url: { URL: { parseURL: (value) => new URL(value) } },
    util: (() => { let seq = 0; return { generateRandomUUID: () => 'req-' + (++seq) }; })(),
    getString: (obj, key) => { const v = obj == null ? undefined : obj[key]; return typeof v === 'string' ? v : undefined; },
    getBoolean: (obj, key) => { const v = obj == null ? undefined : obj[key]; return typeof v === 'boolean' ? v : undefined; },
    getNumber: (obj, key) => { const v = obj == null ? undefined : obj[key]; return typeof v === 'number' ? v : undefined; },
    getField: (obj, key) => obj == null ? undefined : obj[key],
    getRecord: (obj, key) => { const v = obj == null ? undefined : obj[key]; return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : undefined; },
    getArray: (obj, key) => { const v = obj == null ? undefined : obj[key]; return Array.isArray(v) ? v : undefined; },
    isStringArray: (arr) => arr.every((item) => typeof item === 'string'),
    toStringArray: (arr) => arr.slice(),
    parseJson: (text) => { try { return JSON.parse(text); } catch (_) { return undefined; } },
    EVENT_PLUGIN_INSTALL_LOG: 'plugin-install-log',
    EVENT_PLUGIN_INSTALL_STATE: REOPEN_EVENT_STATE,
    EVENT_PLUGIN_MANAGER_CHANGED: 'plugin-manager-changed',
    desktopPluginHostProblem: (result) => ({ text: typeof result?.value?.error?.message === 'string' ? result.value.error.message : '', fallback: undefined }),
    desktopPluginCompatibility: () => undefined
  };
  return vm.runInNewContext(code + '\nDesktopPluginInstall', sandbox);
}

function reopenHost() {
  const handlers = new Map();
  return {
    on(method, handler) { handlers.set(method, handler); },
    async call(method, args) { const handler = handlers.get(method); return handler ? handler(args) : { ok: true, value: {} }; }
  };
}

/** Behavioral gate: closing the install wizard returns settled phases to idle, keeps pending recovery, and allows a fresh second install. */
export async function verifyInstallReopen(source) {
  const Model = loadInstallModel(source);
  const tick = () => new Promise((done) => setImmediate(done));
  const applied = (bundle, version) => ({ ok: true, value: { application: 'applied', bundle, version, packageResult: { output: 'ok', logPath: '/log/' + bundle } } });
  const acceptedInspect = (name) => ({ ok: true, value: { status: 'accepted', name, version: '1.0.0', description: '', kind: 'registry', registry: 'https://registry.npmjs.org/' } });
  const prepareReview = async (inst, host, spec) => {
    host.on('pluginManager/inspect', async () => acceptedInspect(spec));
    inst.offer('', '');
    inst.spec = spec;
    await inst.inspect();
    if (inst.phase !== 'review') throw new Error('R769-prepare-review ' + inst.phase);
  };

  // 1. Evidence flow: install -> enable -> 完成 -> close -> reopen must not resurrect done; second package installs.
  {
    const host = reopenHost();
    const inst = new Model(host);
    host.on('pluginManager/installBundle', async () => applied('dsh-continue-button', '0.1.0'));
    await prepareReview(inst, host, 'dsh-continue-button');
    await inst.start();
    if (inst.phase !== 'done' || inst.installedName !== 'dsh-continue-button' || !inst.offersEnable()) throw new Error('R769-first-install');
    host.on('pluginManager/setBundleEnabled', async () => ({ ok: true, value: { application: 'applied' } }));
    if (await inst.enable() !== 'dsh-continue-button' || !inst.enabled || inst.offersEnable()) throw new Error('R769-first-enable');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '' || inst.installedName !== '' || inst.enabled ||
      inst.logPath !== '' || inst.logRuns.length !== 0 || inst.offersEnable()) throw new Error('R769-done-close-reset ' + inst.phase);
    inst.offer('', '');
    if (inst.phase !== 'idle') throw new Error('R769-reopen-not-fresh ' + inst.phase);
    host.on('pluginManager/installBundle', async () => applied('second-plugin', '2.0.0'));
    await prepareReview(inst, host, 'second-plugin');
    await inst.start();
    if (inst.phase !== 'done' || inst.installedName !== 'second-plugin') throw new Error('R769-second-install ' + inst.phase);
  }

  // 2. Closing while enable is in flight: close wins; a late success refreshes catalog but cannot restore UI or return a highlight.
  {
    const host = reopenHost();
    const inst = new Model(host);
    host.on('pluginManager/installBundle', async () => applied('dsh-continue-button', '0.1.0'));
    await prepareReview(inst, host, 'dsh-continue-button');
    await inst.start();
    let finishEnable;
    host.on('pluginManager/setBundleEnabled', () => new Promise((done) => { finishEnable = done; }));
    const pending = inst.enable();
    if (!inst.enabling) throw new Error('R769-enable-start');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '' || inst.enabling) throw new Error('R769-enable-close ' + inst.phase);
    let catalogEvents = 0;
    const stop = inst.watchCatalog(() => { catalogEvents++; });
    finishEnable({ ok: true, value: { application: 'applied' } });
    if (await pending !== '') throw new Error('R769-enable-stale-highlight');
    if (catalogEvents !== 1) throw new Error('R769-enable-stale-catalog ' + catalogEvents);
    if (inst.phase !== 'idle' || inst.enabled || inst.installedName !== '') throw new Error('R769-enable-late-resurrect ' + inst.phase);
    stop();
  }

  // 2b. Old enable resolves after the user started and enabled a new task: it must keep the new `enabling`
  // guard, leave the new task's fields alone, refresh catalog once, and never dispatch a duplicate enable.
  {
    const host = reopenHost();
    const inst = new Model(host);
    const enableResolvers = [];
    let enableCalls = 0;
    host.on('pluginManager/setBundleEnabled', () => {
      enableCalls++;
      return new Promise((done) => { enableResolvers.push(done); });
    });
    host.on('pluginManager/installBundle', async (args) => applied(args.spec, '1.0.0'));
    await prepareReview(inst, host, 'first-plugin');
    await inst.start();
    const oldEnable = inst.enable();
    if (!inst.enabling || enableCalls !== 1) throw new Error('R769-race-old-start');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.enabling) throw new Error('R769-race-close');
    await prepareReview(inst, host, 'second-plugin');
    await inst.start();
    if (inst.phase !== 'done' || inst.installedName !== 'second-plugin') throw new Error('R769-race-new-install ' + inst.phase);
    const newEnable = inst.enable();
    if (!inst.enabling || enableCalls !== 2) throw new Error('R769-race-new-enable');
    let catalogEvents = 0;
    const stop = inst.watchCatalog(() => { catalogEvents++; });
    enableResolvers[0]({ ok: true, value: { application: 'applied' } });
    if (await oldEnable !== '') throw new Error('R769-race-old-result');
    if (!inst.enabling || inst.phase !== 'done' || inst.installedName !== 'second-plugin' || inst.enabled ||
      inst.spec !== 'second-plugin') throw new Error('R769-race-old-clobber ' + inst.enabling + ' ' + inst.phase + ' ' + inst.installedName);
    if (catalogEvents !== 1) throw new Error('R769-race-old-catalog ' + catalogEvents);
    // reset/edit/offer are still blocked by the new task's in-flight enable.
    inst.reset();
    inst.offer('third-plugin', '');
    if (inst.enabling !== true || inst.phase !== 'done' || inst.spec !== 'second-plugin' ||
      inst.installedName !== 'second-plugin') throw new Error('R769-race-reset-guard');
    enableResolvers[1]({ ok: true, value: { application: 'applied' } });
    if (await newEnable !== 'second-plugin') throw new Error('R769-race-new-result');
    if (inst.enabling || !inst.enabled || inst.phase !== 'done' || inst.installedName !== 'second-plugin') throw new Error('R769-race-new-apply');
    if (enableCalls !== 2 || catalogEvents !== 2) throw new Error('R769-race-duplicate ' + enableCalls + ' ' + catalogEvents);
    stop();
  }

  // 2c. Bundled offer: a background row read that settles after close must not clear a new task's enabling;
  // a live row change revokes the offer and returns to idle without dispatching setBundleEnabled.
  {
    const host = reopenHost();
    const inst = new Model(host);
    const bundleRow = (version) => ({ name: 'shipped-plugin', availability: 'installation', optional: true,
      listedByDefault: false, enabled: false, version, description: '', source: 'bundled' });
    let releaseRead;
    host.on('pluginManager/listBundles', () => new Promise((done) => { releaseRead = done; }));
    inst.offer('', '');
    inst.spec = 'shipped-plugin';
    const inspecting = inst.inspect();
    releaseRead({ ok: true, value: [bundleRow('0.1.0')] });
    await inspecting;
    if (inst.phase !== 'done' || !inst.bundled || inst.installedName !== 'shipped-plugin') throw new Error('R769-bundled-prepare ' + inst.phase);
    let enableCalls = 0;
    const enableResolvers = [];
    host.on('pluginManager/setBundleEnabled', () => {
      enableCalls++;
      return new Promise((done) => { enableResolvers.push(done); });
    });
    let releaseConfirm;
    host.on('pluginManager/listBundles', () => new Promise((done) => { releaseConfirm = done; }));
    const oldEnable = inst.enable();
    if (!inst.enabling) throw new Error('R769-bundled-enable-start');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.enabling) throw new Error('R769-bundled-close');
    host.on('pluginManager/listBundles', async () => ({ ok: true, value: [] }));
    host.on('pluginManager/installBundle', async (args) => applied(args.spec, '2.0.0'));
    await prepareReview(inst, host, 'second-plugin');
    await inst.start();
    const newEnable = inst.enable();
    if (!inst.enabling || enableCalls !== 1) throw new Error('R769-bundled-new-enable');
    releaseConfirm({ ok: true, value: [bundleRow('0.1.0')] });
    if (await oldEnable !== '') throw new Error('R769-bundled-stale-result');
    if (!inst.enabling || inst.phase !== 'done' || inst.installedName !== 'second-plugin' || enableCalls !== 1) {
      throw new Error('R769-bundled-stale-clobber ' + inst.enabling + ' ' + inst.phase + ' ' + enableCalls);
    }
    enableResolvers[0]({ ok: true, value: { application: 'applied' } });
    if (await newEnable !== 'second-plugin' || inst.enabled !== true || inst.enabling) throw new Error('R769-bundled-new-apply');
    inst.closeInspection();

    const host2 = reopenHost();
    const inst2 = new Model(host2);
    host2.on('pluginManager/listBundles', async () => ({ ok: true, value: [bundleRow('0.1.0')] }));
    inst2.offer('', '');
    inst2.spec = 'shipped-plugin';
    await inst2.inspect();
    if (inst2.phase !== 'done' || !inst2.bundled) throw new Error('R769-bundled-revoke-prepare ' + inst2.phase);
    let revokedEnableCalls = 0;
    host2.on('pluginManager/setBundleEnabled', async () => { revokedEnableCalls++; return { ok: true, value: { application: 'applied' } }; });
    host2.on('pluginManager/listBundles', async () => ({ ok: true, value: [bundleRow('0.2.0')] }));
    if (await inst2.enable() !== '') throw new Error('R769-bundled-revoke-result');
    if (inst2.phase !== 'idle' || inst2.installedName !== '' || inst2.enabling || inst2.bundleNotice !== 'changed' ||
      revokedEnableCalls !== 0) throw new Error('R769-bundled-revoke ' + inst2.phase + ' ' + inst2.bundleNotice);
    host2.on('pluginManager/installBundle', async (args) => applied(args.spec, '1.0.0'));
    host2.on('pluginManager/listBundles', async () => ({ ok: true, value: [] }));
    await prepareReview(inst2, host2, 'after-revoke');
    await inst2.start();
    if (inst2.phase !== 'done' || inst2.installedName !== 'after-revoke') throw new Error('R769-bundled-revoke-fresh ' + inst2.phase);
  }

  // 3. Failed stays retryable while open; closing resets failure state for a fresh wizard.
  {
    const host = reopenHost();
    const inst = new Model(host);
    const failure = { ok: true, value: { application: 'failed', failedAt: 'registry', packageResult: { kind: 'network' }, error: { message: 'boom' } } };
    host.on('pluginManager/installBundle', async () => failure);
    await prepareReview(inst, host, 'bad-plugin');
    await inst.start();
    if (inst.phase !== 'failed' || !inst.hasProblem() || !inst.canChangeFailedRegistry()) throw new Error('R769-failed-open ' + inst.phase + ' ' + inst.canChangeFailedRegistry());
    inst.retry();
    if (inst.phase !== 'idle' || inst.spec !== 'bad-plugin' || inst.hasProblem()) throw new Error('R769-failed-retry ' + inst.phase);
    inst.spec = 'bad-plugin';
    await inst.inspect();
    await inst.start();
    if (inst.phase !== 'failed') throw new Error('R769-failed-again');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '' || inst.failureKind !== '' || inst.problem !== '' || inst.hasProblem()) throw new Error('R769-failed-close-reset ' + inst.phase);
  }

  // 4. Pending installation survives close for recovery/logs; it resets only once settled and closed.
  {
    const host = reopenHost();
    const inst = new Model(host);
    let release;
    let requestId = '';
    host.on('pluginManager/installBundle', (args) => { requestId = args.options.requestId; return new Promise((done) => { release = done; }); });
    await prepareReview(inst, host, 'slow-plugin');
    const running = inst.start();
    await tick();
    if (inst.phase !== 'starting' || !inst.canCancel()) throw new Error('R769-pending-start ' + inst.phase);
    inst.closeInspection();
    if (inst.phase !== 'starting' || inst.spec !== 'slow-plugin' || !inst.canCancel()) throw new Error('R769-pending-preserved ' + inst.phase);
    inst.observe({ event: REOPEN_EVENT_STATE, args: [{ requestId, phase: 'installing', attempt: { index: 1, total: 2, registry: 'https://registry.npmjs.org/' } }] });
    if (inst.phase !== 'running' || inst.tried !== '1 / 2  https://registry.npmjs.org/') throw new Error('R769-pending-running ' + inst.phase);
    inst.observe({ event: REOPEN_EVENT_STATE, args: [{ requestId, phase: 'applying' }] });
    inst.closeInspection();
    if (inst.phase !== 'applying' || inst.tried !== '1 / 2  https://registry.npmjs.org/') throw new Error('R769-applying-preserved ' + inst.phase);
    let catalogEvents = 0;
    const stop = inst.watchCatalog(() => { catalogEvents++; });
    release({ ok: true, value: { application: 'applied', bundle: 'slow-plugin', version: '1.0.0', packageResult: { output: 'ok' } } });
    await running;
    if (inst.phase !== 'done' || inst.installedName !== 'slow-plugin') throw new Error('R769-pending-settle ' + inst.phase);
    if (catalogEvents !== 1) throw new Error('R769-pending-settle-catalog ' + catalogEvents);
    stop();
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '' || inst.tried !== '' || inst.installedName !== '') throw new Error('R769-settled-close-reset ' + inst.phase);
  }

  // 5. Cancelled and unknown terminal states reset on close.
  {
    const host = reopenHost();
    const inst = new Model(host);
    let release;
    host.on('pluginManager/installBundle', () => new Promise((done) => { release = done; }));
    host.on('pluginManager/cancelInstall', async () => ({ ok: true, value: { status: 'cancelled' } }));
    await prepareReview(inst, host, 'cancel-plugin');
    const running = inst.start();
    await tick();
    await inst.cancel();
    if (inst.phase !== 'cancelled') throw new Error('R769-cancelled ' + inst.phase);
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '') throw new Error('R769-cancelled-close-reset ' + inst.phase);
    release({ ok: true, value: { application: 'cancelled' } });
    await running;
    if (inst.phase !== 'idle') throw new Error('R769-cancelled-late');

    const host2 = reopenHost();
    const inst2 = new Model(host2);
    host2.on('pluginManager/installBundle', async () => ({ ok: false, error: { code: 'E', message: 'lost' } }));
    host2.on('pluginManager/waitForInstall', async () => ({ ok: true, value: {} }));
    await prepareReview(inst2, host2, 'lost-plugin');
    await inst2.start();
    await tick();
    if (inst2.phase !== 'unknown') throw new Error('R769-unknown ' + inst2.phase);
    inst2.closeInspection();
    if (inst2.phase !== 'idle' || inst2.spec !== '' || inst2.hasProblem()) throw new Error('R769-unknown-close-reset ' + inst2.phase);
  }

  // 6. Catalog done close preserves only unconsumed one-shot notifications; consumed ones stay gone,
  // new-task reset still clears them, and a stale close cannot restore an older epoch over a newer task.
  {
    const host = reopenHost();
    const inst = new Model(host);
    const catalogTarget = (name) => ({ name, spec: name + '@1.0.0', version: '1.0.0', description: '' });
    host.on('pluginManager/installBundle', async (args) => applied(args.spec.split('@')[0], '1.0.0'));
    const runCatalog = async (name) => {
      inst.installCatalogTarget(catalogTarget(name));
      await tick(); await tick();
      if (inst.phase !== 'done' || inst.installedName !== name) throw new Error('R771-catalog-settle ' + name + ' ' + inst.phase);
    };

    // Both unconsumed: closeInspection leaves them for the pane's updateActivation / highlight consumption.
    await runCatalog('catalog-a');
    inst.closeInspection();
    if (inst.phase !== 'idle' || inst.spec !== '' || inst.installedName !== '') throw new Error('R771-catalog-close-reset ' + inst.phase);
    if (inst.takeHighlight() !== 'catalog-a') throw new Error('R771-catalog-close-highlight');
    if (inst.takeCatalogActivation() !== 'catalog-a') throw new Error('R771-catalog-close-activation');
    if (inst.takeHighlight() !== '' || inst.takeCatalogActivation() !== '') throw new Error('R771-catalog-consumed');

    // Highlight consumed before close: only activation survives; close never revives highlight.
    await runCatalog('catalog-b');
    if (inst.takeHighlight() !== 'catalog-b') throw new Error('R771-catalog-prehighlight');
    inst.closeInspection();
    if (inst.takeHighlight() !== '') throw new Error('R771-catalog-highlight-revived');
    if (inst.takeCatalogActivation() !== 'catalog-b') throw new Error('R771-catalog-activation-kept');

    // Both consumed before close: close leaves nothing behind.
    await runCatalog('catalog-c');
    if (inst.takeHighlight() !== 'catalog-c' || inst.takeCatalogActivation() !== 'catalog-c') throw new Error('R771-catalog-consume-both');
    inst.closeInspection();
    if (inst.takeHighlight() !== '' || inst.takeCatalogActivation() !== '') throw new Error('R771-catalog-close-revive');

    // New tasks' reset still clears preserved notifications (offer reset and direct reset).
    await runCatalog('catalog-d');
    inst.closeInspection();
    inst.offer('fresh-spec', '');
    if (inst.takeHighlight() !== '' || inst.takeCatalogActivation() !== '') throw new Error('R771-catalog-offer-reset');
    inst.reset();
    await runCatalog('catalog-e');
    inst.reset();
    if (inst.phase !== 'idle' || inst.takeHighlight() !== '' || inst.takeCatalogActivation() !== '') throw new Error('R771-catalog-direct-reset');

    // Old epoch: a newer catalog task owns the pending notifications; a late close of the old dialog
    // keeps only the new task's values, and a non-catalog follow-up never resurrects the old ones.
    await runCatalog('catalog-old');
    await runCatalog('catalog-new');
    inst.closeInspection();
    if (inst.takeHighlight() !== 'catalog-new') throw new Error('R771-catalog-stale-close-highlight');
    if (inst.takeCatalogActivation() !== 'catalog-new') throw new Error('R771-catalog-stale-close-activation');
    host.on('pluginManager/installBundle', async (args) => applied(args.spec, '1.0.0'));
    await prepareReview(inst, host, 'plain-plugin');
    await inst.start();
    if (inst.phase !== 'done' || inst.installedName !== 'plain-plugin') throw new Error('R771-catalog-plain-settle ' + inst.phase);
    inst.closeInspection();
    if (inst.takeHighlight() !== '' || inst.takeCatalogActivation() !== '') throw new Error('R771-catalog-old-resurrect');
  }
}

export function verifyAll(s) {
  const failed = [];
  const need = (id, source, needles) => {
    if (!hasAll(source, needles)) failed.push(id);
  };
  const expect = (id, cond) => {
    if (!cond) failed.push(id);
  };
  const count = (text, needle) => text.split(needle).length - 1;

  // ---------- G-01 / G-07 维护步骤 ----------
  expect('G-01-result-step-install',
    s.maintenance.includes("this.resultStep === 'install'") &&
    !s.maintenance.includes("this.resultStep === 'installing'"));
  need('G-07-announced-steps-model', s.maintenance, [
    'announcedSteps: string[] = [];',
    'this.announcedSteps = [];',
    '!this.announcedSteps.includes(announced)',
    'this.announcedSteps = this.announcedSteps.concat([announced]);'
  ]);
  need('G-07-settled-steps-dialog', s.maintenanceDialog, [
    'this.model.phase !== \'done\'',
    'for (const announced of this.model.announcedSteps) { implied.add(announced); }',
    "if (this.model.resultStep === 'remove') { implied.add('removing'); }",
    "if (this.model.resultStep === 'install') { implied.add('installing'); }",
    'if (this.model.restoreReported) { implied.add(\'restoring\'); }'
  ]);
  expect('G-07-no-linear-implies',
    !s.maintenanceDialog.includes("if (current === 'removing' || current === 'installing' || current === 'restoring')"));

  // ---------- G-02 子智能体默认模型下拉 ----------
  need('G-02-model-default-route', s.settingsModel, [
    'defaultRoute?: DesktopSubagentRoute;',
    "getRecord(document?.value, 'defaultModel')",
    'export function desktopSubagentSameRoute(',
    "if (!desktopSubagentSameRoute(left.defaultRoute, right.defaultRoute)) { return false; }"
  ]);
  need('G-02-settings-default-selector', s.settings, [
    'private defaultCandidateGroups(): DesktopSubagentModelGroup[] {',
    'private selectSubagentDefault(key: string | undefined): void {',
    'private defaultModelLabel(): ResourceStr {',
    'private defaultModelChoices(): MenuElement[] {',
    "key('pluginSetting-subagentDefaultModel')",
    'bindMenu(this.defaultModelChoices(), desktopMenuOptions(Placement.BottomRight))',
    "field: 'defaultModel'",
    'if (!defaultUnchanged) {',
    "return draft === undefined ? this.currentSubagentDefault() : draft.defaultRoute;"
  ]);
  expect('G-02-catalog-unconditional',
    s.settings.includes('this.stopCatalogWatch = this.host?.watchModelCatalog((): void => {\n      this.loadCatalog();\n    });') &&
    !s.settings.includes('if (!this.subagentAuthorization().enabled) {\n      this.catalogStatus = \'idle\';'));

  // ---------- G-03 子智能体限制校验 ----------
  need('G-03-limits-validation', s.settings, [
    "const subagent = namespace === SUBAGENT_SETTINGS && (field === 'maxDepth' || field === 'maxActiveSubagents');",
    "this.invalidIntegerField(namespace, 'maxDepth') ||",
    "this.invalidIntegerField(namespace, 'maxActiveSubagents'));",
    'private invalidFieldMessage(namespace: string, field: string): Resource {',
    "if (namespace === SUBAGENT_SETTINGS && field === 'maxDepth') {",
    "if (namespace === SUBAGENT_SETTINGS && field === 'maxActiveSubagents') {",
    'this.invalidIntegerFields(SUBAGENT_SCOPE)'
  ]);
  expect('G-03-save-fallback', s.settings.includes('this.invalidFieldMessage(edit.namespace, edit.field)'));

  // ---------- G-04 WebSearch 保存失败锁 ----------
  expect('G-04-web-failure-reset',
    count(s.settings, 'this.webFailure = false;') >= 2 &&
    s.settings.includes('WEB_LEGACY_SETTINGS) {\n      this.webFailure = false;'));
  expect('G-04-save-failure-guard', hasAll(s.settings, ["@State @Watch('webFailureChanged') private webFailure: boolean = false;", 'private webFailureChanged(): void {', '!this.webFailure;', 'this.webFailure = failed;']));

  // ---------- G-05 字段无效态/提示/占位符 ----------
  need('G-05-field-invalid', s.settings, [
    "placeholder: '' })",
    "private fieldInvalidText(namespace: string, field: string): string {",
    "if (this.fieldInvalidText(namespace, field) !== '') {",
    'Text(this.fieldInvalidText(namespace, field))',
    'this.fieldInvalidText(namespace, field) : hintValue)'
  ]);
  expect('G-05-no-effective-value', !s.settings.includes('effectiveValue('));
  expect('G-05-parallel-tool-calls-zh', s.settingsBase.desktop_plugin_settings_parallel_tool_calls === '并行工具调用数');
  expect('G-05-parallel-tool-calls-en', s.settingsEn.desktop_plugin_settings_parallel_tool_calls === 'Parallel tool calls');
  expect('G-05-invalid-number-copy', s.r11Base.desktop_plugin_settings_invalid_number === '请填数字；留空表示使用默认值。' &&
    s.r11En.desktop_plugin_settings_invalid_number === 'Enter a number, or leave blank to use the default.');

  // ---------- G-06 包错误码本地化 ----------
  need('G-06-error-table', s.pane, [
    'errorPlatforms: string[];',
    'private bundleErrorReason(row: DesktopPluginRow): string {',
    "case 'management-required':",
    "case 'unaddressable':",
    "case 'unknown-plugin':",
    "case 'invalid-spec':",
    "case 'already-installed':",
    "case 'ambiguous-install':",
    "case 'not-bundle':",
    "case 'not-removable':",
    "case 'stop-profile':",
    "case 'bundle-in-use':",
    "case 'stale-approval':",
    "case 'unexpected-package':",
    "if (row.errorCode === 'operation-error' || row.errorCode === '') {",
    'row.errorPlatforms.map((name: string): string => {',
    'desktop_plugin_reason_platform_list_last_separator',
    'row.errorPlatforms.join(\',\')'
  ]);
  expect('G-06-no-legacy-platform-string',
    !s.pane.includes('app.string.desktop_plugin_bundle_error_platform') &&
    !s.pane.includes('return row.errorDiagnostic || this.marketText($r(\'app.string.desktop_plugin_bundle_error_host\'));'));
  const reasonKeys = [
    'desktop_plugin_reason_management_required', 'desktop_plugin_reason_unaddressable',
    'desktop_plugin_reason_unknown_plugin', 'desktop_plugin_reason_invalid_spec',
    'desktop_plugin_reason_already_installed', 'desktop_plugin_reason_ambiguous_install',
    'desktop_plugin_reason_not_bundle', 'desktop_plugin_reason_not_removable',
    'desktop_plugin_reason_stop_profile', 'desktop_plugin_reason_bundle_in_use',
    'desktop_plugin_reason_stale_approval', 'desktop_plugin_reason_incompatible_unnamed',
    'desktop_plugin_reason_incompatible_install', 'desktop_plugin_reason_incompatible_installed',
    'desktop_plugin_reason_unsupported_platform', 'desktop_plugin_reason_unsupported_platform_list',
    'desktop_plugin_reason_platform_list_separator', 'desktop_plugin_reason_platform_list_last_separator',
    'desktop_plugin_reason_unexpected_package', 'desktop_plugin_reason_operation_error'
  ];
  expect('G-06-reason-resources', reasonKeys.every((k) => typeof s.r11Base[k] === 'string' && typeof s.r11En[k] === 'string'));

  // ---------- G-08 安装向导返回/编辑语义 ----------
  need('G-08-install-confirmed', s.install, [
    'confirmed(): boolean {',
    'return this.catalogSelection;',
    '!this.catalogSelection;'
  ]);
  need('G-08-wizard-back', s.installDialog, [
    'private wizardBackVisible(): boolean {',
    "return this.installer.phase !== 'done' &&",
    '!(this.installer.confirmed() && !this.installer.busy());',
    'private wizardBackLabel(): Resource {',
    "if (this.installer.confirmed()) { return $r('app.string.desktop_plugin_install_cancel_short'); }",
    'if (this.wizardBackVisible()) {'
  ]);
  expect('G-08-stoppable-no-cancelled',
    !s.installDialog.includes("|| this.installer.phase === 'cancelled'") &&
    s.r11Base.desktop_plugin_install_cancel_short === '取消' &&
    s.r11En.desktop_plugin_install_cancel_short === 'Cancel');

  // ---------- G-09 / G-10 刷新钮 StateDot / 进度播报 / 开关应用态 ----------
  // 刷新钮圆点：目录读取/版本扫描时显示 13px secondary 色 LoadingProgress，否则切回 13px primary 色刷新图标；
  // 颜色采用精确 WebUI token，仅容忍换行/缩进（R305 后位于 Row/Stack 内）。
  expect('G-09-refresh-dot',
    /if \(this\.catalogBusy \|\| this\.versionScanState\.scanning\) \{\s*LoadingProgress\(\)\.width\(13\)\.height\(13\)\.color\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)\s*\.draggable\(false\)\.accessibilityLevel\('no'\)\s*\}\s*else \{\s*Image\(\$r\('app\.media\.dsh_browser_refresh_outline'\)\)\.width\(13\)\.height\(13\)\.supportSvg2\(true\)\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary'\)\)\s*\.draggable\(false\)\.accessibilityLevel\('no'\)\s*\}/.test(s.pane));
  need('G-09-refresh-dot', s.pane, [
    'this.versionScanState.scanning && this.versionScanState.total > 0 ?',
    'private refreshDescription(): Resource {',
    "'desktopPluginRefreshProgress'",
    'private bundleSwitchDescription(row: DesktopPluginRow): string {'
  ]);
  need('G-10-applying-dot', s.pane, [
    "@State private applyingBundle: string = '';",
    'this.applyingBundle = row.id;',
    'if (this.applyingBundle === row.id) { this.applyingBundle = \'\'; }',
    "this.applyingBundle !== row.id;",
    "key('desktopPluginApplyingDot-' + row.id)",
    'desktop_plugin_applying_change',
    'desktop_plugin_loading_plugins'
  ]);

  // ---------- G-11 / G-12 / G-13 子智能体文案 / 分组 / 不可用卡 ----------
  need('G-11-subagent-off-hint', s.settings, [
    'desktop_plugin_settings_subagent_model_off',
    'if (!this.subagentAuthorization().enabled) { this.CatalogFeedback() }',
    'private CatalogFeedback() {'
  ]);
  expect('G-11-off-hint-values',
    s.r11Base.desktop_plugin_settings_subagent_model_off === '关闭后，子智能体使用配置的默认模型或继承父 Agent 的模型。' &&
    s.r11En.desktop_plugin_settings_subagent_model_off === "Subagents use configured defaults or inherit the parent agent's model. Saved model choices are retained." &&
    s.r11En.desktop_plugin_settings_subagent_default_inherit === 'Same as parent agent');
  need('G-12-unavailable-group', s.settingsModel, ['unavailable: boolean;', 'unavailable: true, models: unavailable']);
  need('G-12-unavailable-ui', s.settings, [
    "Text(group.unavailable ? $r('app.string.desktop_plugin_settings_subagent_unavailable_group') : group.title)"
  ]);
  expect('G-12-unavailable-values',
    s.r11Base.desktop_plugin_settings_subagent_unavailable_group === '已保存但当前不可用' &&
    s.r11En.desktop_plugin_settings_subagent_unavailable_group === 'Saved but currently unavailable');
  need('G-13-unavailable-cards', s.settings, [
    'private UnavailableCard(title: Resource) {',
    "$r('app.string.desktop_plugin_settings_unavailable')",
    'else if (this.scope === \'\' || this.scope === WEB_PLUGIN_SETTINGS) {',
    'else if (this.scope === \'\' || this.scope === AGENT_LOOP_SETTINGS) {',
    'else if (this.scope === \'\' || this.scope === SHELL_PLUGIN_SETTINGS) {',
    'else if (this.scope === \'\' || this.scope === SUBAGENT_SETTINGS) {'
  ]);
  expect('G-13-unavailable-copy',
    s.settingsBase.desktop_plugin_settings_unavailable === '该插件当前未加载，暂时无法配置。' &&
    s.settingsEn.desktop_plugin_settings_unavailable === 'This plugin is not loaded right now, so it cannot be configured.');

  // ---------- G-14 aria-expanded / 细节展开 ----------
  need('G-14-expanded-semantics', s.installDialog, [
    '.accessibilitySelected(this.installer.logDetailsOpen)',
    'desktop_plugin_details_expanded',
    'private settledDetails(): boolean {',
    'this.settledDetails()'
  ]);
  need('G-07b-update-output-chevron', s.maintenanceDialog, [
    'dsh_queue_chevron_down_outline',
    '.rotate({ angle: this.showOutput ? 180 : 0 })',
    "desktop_plugin_details_expanded"
  ]);

  // ---------- G-15 市场加载态 ----------
  expect('G-15-market-refresh-busy',
    s.pane.includes('if (this.marketLoading && this.market.length > 0) {\n          LoadingProgress().width(13).height(13)') &&
    s.pane.includes("key('desktopPluginMarketSourceError').fontSize(Fs.COMPACT)\n          .fontColor($r('app.color.desktop_state_error_primary')).width('100%').accessibilityLevel('yes')"));

  // ---------- R10-2 插件视觉 #8 安装弹层主按钮 ----------
  expect('VIS-install-dialog-primary',
    !s.installDialog.includes('EMPHASIZED') &&
    hasAll(s.installDialog, [
      "private primaryFill(key: string, active: boolean): Resource {",
      'desktop_approval_primary_hover',
      'desktop_surface_label_primary_foreground',
      "backgroundColor(this.primaryFill('inspect'",
      "backgroundColor(this.primaryFill('confirm'",
      "backgroundColor(this.primaryFill('retry'",
      "backgroundColor(this.primaryFill('enable'",
      "backgroundColor(this.primaryFill('done'",
      "backgroundColor(this.primaryFill('mirror'",
      '.enabled(!this.installer.catalogChecking)',
      'hoverEffect(HoverEffect.None)'
    ]));

  // ---------- VIS #9 主面板主按钮 ----------
  // 目录更新钮按 WebUI PluginManagerPage.tsx:849-854 是 outline sm（28 高 / Radius.S / hairline-l3），
  // 保持受控 desktop_surface_hover + HoverEffect.None，不属于 primaryFill。
  expect('VIS-pane-primary', !s.pane.includes('EMPHASIZED') && hasAll(s.pane, [
    'private primaryFill(key: string, active: boolean = true): Resource {',
    "backgroundColor(this.primaryFill('installTask'",
    "this.primaryFill('recommended-' + row.id)",
    "this.primaryFill('sourceAdd'",
    "this.primaryFill('emptyAddSource'",
    'desktop_approval_primary_hover'
  ]) && !s.pane.includes("primaryFill('catalogUpdate-") && hasAll(s.pane, [
    ".key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.S)",
    "this.primaryHover === 'catalogUpdate-' + row.id &&",
    "this.setPrimaryHover('catalogUpdate-' + row.id, isHover && !this.busy && !this.installer.busy() &&",
    "this.offerCatalogUpdate(row); }).hoverEffect(HoverEffect.None)"
  ]));

  // ---------- VIS #11 高亮环 ----------
  need('VIS-highlight-ring', s.pane, [
    "@State private highlightFade: boolean = false;",
    'private HighlightRing(id: string) {',
    '.overlay(this.HighlightRing(row.id), { align: Alignment.Center })',
    '.opacity(this.highlightFade ? 0 : 1)',
    '}, 1320);',
    'duration: 1080, curve: Curve.EaseOut'
  ]);
  expect('VIS-highlight-no-layout-border',
    !s.pane.includes('width: 2, color: this.highlightName === row.id'));

  // R754：禁用钮仅保留 enabled(false) 原生单层灰化；同条件再叠 .opacity(...0.4) 会双重变暗（r745 实测 0.157）。
  const doubleDim = /\.opacity\((?!item\.enabled !== false)[^\n]*\?(?: 1 : 0\.4| 0\.4 : 1)\)/; // 菜单行 item 契约不在本轮范围
  expect('VIS-disabled-single-layer',
    hasAll(s.installDialog, [
      '.enabled(this.installer.canApproveBuilds() && !this.installer.catalogChecking)',
      ".enabled(this.installer.phase === 'idle' && this.installer.spec.trim().length > 0)",
      '.enabled(!this.installer.catalogChecking)', '.enabled(this.installer.canCancel())',
      '.enabled(!this.installer.enabling)', '.focusBox(desktopFocusBox()).focusOnTouch(false)'
    ]) && !doubleDim.test(s.installDialog) &&
    hasAll(s.pane, [
      '.enabled(this.refreshEnabled())', '.enabled(!this.catalogBusy || this.catalogLoaded)',
      '.enabled(!this.busy && this.sources.length > 0)',
      "row.removable && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running'",
      'desktopPluginDiscoverRetry'
    ]) && !doubleDim.test(s.pane));

  // ---------- VIS #12 组件行标题 chevron 入口 ----------
  expect('VIS-component-title-entry',
    hasAll(s.bundleComponents, [
      'dsh_browser_chevron_right_outline',
      'private titleHovered: boolean = false;'.replace('private ', ''),
      'desktopWorktreeComponentSettingsId(this.row.component.rowId)',
      "if (this.row.settings) {\n            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {"
    ]) &&
    !s.bundleComponents.includes("Button($r('app.string.desktop_plugin_component_configure')"));

  // ---------- VIS #13 维护弹层 footer ----------
  need('VIS-maintenance-footer', s.maintenanceDialog, [
    "@State private hoverFooter: string = '';",
    'private primaryFill(key: string): Resource {',
    "backgroundColor(this.hoverFooter === 'outline' ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
    '.enabled(false).opacity(0.4).hoverEffect(HoverEffect.None)',
    "this.setHover('confirm', isHover);",
    "this.setHover('finish', isHover);"
  ]);

  // ---------- VIS #14 Provider 选择器 hover / tertiary ----------
  need('VIS-provider-hover', s.settings, [
    "@State private providerHoverField: string = '';",
    'this.providerHoverField === field && this.canChooseWebProvider() ?',
    "$r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))",
    'this.canChooseWebProvider() ? $r(\'sys.color.font_primary\') : $r(\'sys.color.font_tertiary\')',
    ".colorFilter($r('sys.color.font_tertiary'))\n            .draggable(false).accessibilityLevel('no')"
  ]);

  // ---------- 触摸反馈：插件卡 / 内置设置卡 ----------
  expect('VIS-plugin-touch-core',
    count(s.pane, 'this.trackPluginCardTouch(') === 2 &&
    hasAll(s.pane, [
      "  @State private pressedPluginCard: string = '';",
      "    this.hoveredBundleCard = '';\n    this.pressedPluginCard = '';",
      "  private bundleCardHover(id: string, hovered: boolean): void {\n    if (!this.hoverPointer) { return; }",
      "  private settingsCardHover(id: string, hovered: boolean): void {\n    if (!this.hoverPointer) { return; }",
      "  private trackPluginCardTouch(id: string, event: TouchEvent): void {\n" +
        "    if (event.type === TouchType.Down && !this.busy) {\n" +
        "      this.pressedPluginCard = id;\n" +
        "      return;\n" +
        "    }\n" +
        "    if (this.pressedPluginCard === id && (event.type === TouchType.Up || event.type === TouchType.Cancel)) {\n" +
        "      this.pressedPluginCard = '';\n" +
        "    }\n" +
        "  }",
      "  private pluginCardFill(hovered: string, id: string, pressId: string): ResourceColor {\n" +
        "    if (this.hoverPointer && hovered === id) {\n" +
        "      return this.rowHoverFill(hovered, id);\n" +
        "    }\n" +
        "    if (pressId === this.pressedPluginCard && !this.busy) {\n" +
        "      return $r('app.color.desktop_surface_active');\n" +
        "    }\n" +
        "    return this.rowHoverFill(hovered, id);\n" +
        "  }",
      "  private releasePluginCardPress(id: string): void {\n" +
        "    if (this.pressedPluginCard === id) { this.pressedPluginCard = ''; }\n" +
        "  }",
      "  private reportRoute(): void {\n" +
        "    if (this.pressedPluginCard !== '') { this.pressedPluginCard = ''; }"
    ]));
  expect('VIS-bundle-card-touch',
    count(s.pane, "this.trackPluginCardTouch('bundle:' + row.id, event)") === 1 &&
    hasAll(s.pane, [
      "}.padding({ top: 8, bottom: 8 }).borderRadius(Radius.XL).layoutWeight(1).key('desktopPluginBundle-' + row.id)\n" +
        "          .id(this.bundleCardId(row.id)).focusBox(desktopFocusBox()).focusOnTouch(false)\n" +
        "          .onTouch((event: TouchEvent): void => { this.trackPluginCardTouch('bundle:' + row.id, event); })",
      "          .hoverEffect(HoverEffect.None)\n" +
        "          .onClick((): void => { this.openBundleFromCard(row, group); })",
      "      .backgroundColor(this.pluginCardFill(this.hoveredBundleCard, row.id, 'bundle:' + row.id))\n" +
        "      .onHover((hovered: boolean): void => { this.bundleCardHover(row.id, hovered); })\n" +
        "      .hoverEffect(HoverEffect.None)",
      ".onDisAppear((): void => { this.releasePluginCardPress('bundle:' + row.id); })"
    ]));
  expect('VIS-basic-settings-touch',
    count(s.pane, "this.trackPluginCardTouch('basic:' + scope, event)") === 1 &&
    hasAll(s.pane, [
      "            .backgroundColor(this.busy ? Color.Transparent :\n" +
        "              this.pluginCardFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope), 'basic:' + scope))",
      "            .onHover((hovered: boolean): void => {\n" +
        "              if (this.busy) {\n" +
        "                this.settingsCardHover(this.settingsBasicCardId(scope), false);\n" +
        "                return;\n" +
        "              }\n" +
        "              this.settingsCardHover(this.settingsBasicCardId(scope), hovered);\n" +
        "            })",
      "            .accessibilityText(this.basicTitle(scope)).accessibilityDescription(this.basicSummary(scope)).enabled(!this.busy)\n" +
        "            .onClick((): void => { this.openSettingsDetail(scope); })\n" +
        "            .onTouch((event: TouchEvent): void => { this.trackPluginCardTouch('basic:' + scope, event); })",
      ".onDisAppear((): void => { this.releasePluginCardPress('basic:' + scope); })"
    ]));

  // ---------- D10-05 / D10-07 NativePluginSurface ----------
  expect('D10-native-surface', !s.nativeSurface.includes('sys.color.brand') && hasAll(s.nativeSurface, [
    "desktop_settings_nav_selected",
    ".fontColor($r('sys.color.font_primary'))",
    "Text('✓').width(14).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_primary'))"
  ]));

  // ---------- D10-08 Cordis ----------
  expect('D10-cordis', !s.cordisControl.includes('sys.color.brand') && !s.cordisControl.includes('sys.color.confirm') &&
    !s.cordisControl.includes('sys.color.alert') &&
    hasAll(s.cordisControl, [
      "return $r('app.color.desktop_state_business_primary');",
      "return $r('app.color.desktop_state_warn_label');",
      "return $r('app.color.desktop_state_error_primary');",
      "$r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_success_primary')"
    ]) &&
    !s.cordisCard.includes('sys.color.brand') &&
    hasAll(s.cordisCard, [
      "return this.reading === 'active' ? $r('app.color.desktop_state_success_primary')",
      ".fontColor($r('app.color.desktop_state_business_primary'))",
      "Circle().width(2).height(2).fill($r('app.color.desktop_state_business_primary'))"
    ]));

  // ---------- 文案资源完整性 ----------
  const baseKeys = Object.keys(s.r11Base).sort();
  const enKeys = Object.keys(s.r11En).sort();
  expect('RES-r11-key-parity', JSON.stringify(baseKeys) === JSON.stringify(enKeys) && baseKeys.length >= 20);
  expect('RES-r11-placeholders', baseKeys.every((k) => placeholders(s.r11Base[k]) === placeholders(s.r11En[k])));
  expect('RES-r11-en-no-cjk', enKeys.every((k) => !CJK.test(s.r11En[k])));
  expect('RES-r11-en-not-empty', enKeys.every((k) => typeof s.r11En[k] === 'string' && s.r11En[k].length > 0));

  return failed;
}

async function selfTest() {
  const problems = [];
  const base = loadSources();
  if (verifyAll(base).length) problems.push('真实工作树不通过：' + verifyAll(base).join(',') + '');
  try { await verifyInstallReopen(base.install); } catch (error) { problems.push('R769 行为自检不通过：' + error.message); }
  const reopenMutations = [
    ['done-close-reset', "if (this.phase === 'done' || this.phase === 'failed' || this.phase === 'cancelled' ||",
      "if (this.phase === 'failed' || this.phase === 'cancelled' ||"],
    ['pending-preserved', "    if (this.phase === 'done' || this.phase === 'failed' || this.phase === 'cancelled' ||\n      this.phase === 'unknown') {\n      // The pane consumes",
      "    if (this.phase !== 'idle') {\n      this.phase = 'idle';\n      // The pane consumes"],
    ['enable-close-epoch', 'if (this.inspection !== epoch) {', 'if (false) {'],
    ['enable-stale-clears-new',
      "    if (this.inspection !== epoch) {\n      if (applied) { this.catalogChanged(); }\n      return '';\n    }\n    this.enabling = false;",
      "    this.enabling = false;\n    if (this.inspection !== epoch) {\n      return applied ? name : '';\n    }"],
    ['enable-stale-catalog', 'if (applied) { this.catalogChanged(); }', ''],
    ['catalog-close-keep-activation', '      this.catalogActivation = keepActivation;', "      this.catalogActivation = '';"],
    ['catalog-close-keep-highlight', '      this.highlightBundle = keepHighlight;', "      this.highlightBundle = '';"],
    ['catalog-reset-clears', "    this.catalogSelection = false;\n    this.catalogActivation = '';\n    this.highlightBundle = '';",
      '    this.catalogSelection = false;'],
    ['catalog-take-activation-clears', '    const pending = this.catalogActivation;\n    this.catalogActivation = \'\';\n    return pending;',
      '    const pending = this.catalogActivation;\n    return pending;'],
    ['catalog-take-highlight-clears', '    const pending = this.highlightBundle;\n    this.highlightBundle = \'\';\n    return pending;',
      '    const pending = this.highlightBundle;\n    return pending;']
  ];
  for (const [name, from, to] of reopenMutations) {
    if (!base.install.includes(from)) { problems.push('R769 变异体锚点缺失 ' + name); continue; }
    let rejected = false;
    try { await verifyInstallReopen(base.install.replace(from, to)); } catch (_) { rejected = true; }
    if (!rejected) problems.push('R769 自检反例未命中 ' + name);
  }
  const mutations = [
    ['G-01-result-step-install', (s) => { s.maintenance = s.maintenance.replace("this.resultStep === 'install'", "this.resultStep === 'installing'"); }],
    ['G-07-announced-steps-model', (s) => { s.maintenance = s.maintenance.replace('this.announcedSteps = this.announcedSteps.concat([announced]);', ''); }],
    ['G-07-settled-steps-dialog', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace("if (this.model.resultStep === 'install') { implied.add('installing'); }", ''); }],
    ['G-02-model-default-route', (s) => { s.settingsModel = s.settingsModel.replace('defaultRoute?: DesktopSubagentRoute;', ''); }],
    ['G-02-settings-default-selector', (s) => { s.settings = s.settings.replace("bindMenu(this.defaultModelChoices(), desktopMenuOptions(Placement.BottomRight))", ''); }],
    ['G-02-catalog-unconditional', (s) => { s.settings = s.settings.replace('this.stopCatalogWatch = this.host?.watchModelCatalog((): void => {\n      this.loadCatalog();\n    });', 'this.stopCatalogWatch = this.host?.watchModelCatalog((): void => {\n      if (this.subagentAuthorization().enabled) { this.loadCatalog(); }\n    });'); }],
    ['G-03-limits-validation', (s) => { s.settings = s.settings.replace("field === 'maxActiveSubagents'", "field === 'nope'"); }],
    ['G-04-web-failure-reset', (s) => { s.settings = s.settings.replaceAll('this.webFailure = false;', ''); }],
    ['G-05-field-invalid', (s) => { s.settings = s.settings.replace("placeholder: '' })", "placeholder: $r('app.string.desktop_plugin_settings_default_placeholder') })"); }],
    ['G-06-error-table', (s) => { s.pane = s.pane.split("case 'already-installed':").join("case 'x':"); }],
    ['G-04-save-failure-guard', (s) => { s.settings = s.settings.replace('!this.webFailure;', 'true;'); }],
    ['G-06-no-legacy-platform-string', (s) => { s.pane += "\n// app.string.desktop_plugin_bundle_error_platform"; }],
    ['G-08-install-confirmed', (s) => { s.install = s.install.replace('return this.catalogSelection;', 'return false;'); }],
    ['G-08-wizard-back', (s) => { s.installDialog = s.installDialog.replace('if (this.wizardBackVisible()) {', 'if (true) {'); }],
    ['G-09-refresh-dot', (s) => { s.pane = s.pane.replace("key('desktopPluginRefreshProgress')", "key('x')"); }],
    ['G-09-refresh-dot', (s) => { s.pane = s.pane.replace(/if \(this\.catalogBusy \|\| this\.versionScanState\.scanning\) (\{\s*LoadingProgress\(\)\.width\(13\))/, 'if (this.catalogBusy) $1'); }],
    ['G-09-refresh-dot', (s) => { s.pane = s.pane.replace("LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))", "LoadingProgress().width(13).height(13).color($r('sys.color.font_secondary'))"); }],
    ['G-09-refresh-dot', (s) => { s.pane = s.pane.replace("Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_primary'))", "Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_secondary'))"); }],
    ['G-10-applying-dot', (s) => { s.pane = s.pane.replace("key('desktopPluginApplyingDot-' + row.id)", "key('x')"); }],
    ['G-11-subagent-off-hint', (s) => { s.settings = s.settings.replace('if (!this.subagentAuthorization().enabled) { this.CatalogFeedback() }', ''); }],
    ['G-12-unavailable-ui', (s) => { s.settings = s.settings.replace("Text(group.unavailable ? $r('app.string.desktop_plugin_settings_subagent_unavailable_group') : group.title)", 'Text(group.title)'); }],
    ['G-13-unavailable-cards', (s) => { s.settings = s.settings.replace('else if (this.scope === \'\' || this.scope === SHELL_PLUGIN_SETTINGS) {', 'else if (false) {'); }],
    ['G-14-expanded-semantics', (s) => { s.installDialog = s.installDialog.replace('.accessibilitySelected(this.installer.logDetailsOpen)', ''); }],
    ['G-15-market-refresh-busy', (s) => { s.pane = s.pane.replace('if (this.marketLoading && this.market.length > 0) {', 'if (this.marketLoading) {'); }],
    ['VIS-install-dialog-primary', (s) => { s.installDialog = s.installDialog.replace('desktop_approval_primary_hover', 'sys.color.brand'); }],
    ['VIS-pane-primary', (s) => { s.pane = s.pane.replace("this.primaryFill('emptyAddSource'", "'x'"); }],
    ['VIS-pane-primary', (s) => { s.pane = s.pane.replace("this.offerCatalogUpdate(row); }).hoverEffect(HoverEffect.None)", "this.offerCatalogUpdate(row); }).hoverEffect(HoverEffect.Auto)"); }],
    ['VIS-pane-primary', (s) => { s.pane = s.pane.replace("this.primaryHover === 'catalogUpdate-' + row.id &&", "this.primaryFill('catalogUpdate-' + row.id) &&"); }],
    ['VIS-highlight-ring', (s) => { s.pane = s.pane.replace('.overlay(this.HighlightRing(row.id), { align: Alignment.Center })', ''); }],
    ['VIS-component-title-entry', (s) => { s.bundleComponents = s.bundleComponents.replace('dsh_browser_chevron_right_outline', 'dsh_browser_refresh_outline'); }],
    ['VIS-maintenance-footer', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace(".enabled(false).opacity(0.4).hoverEffect(HoverEffect.None)", '.enabled(false)'); }],
    ['VIS-provider-hover', (s) => { s.settings = s.settings.replace('this.providerHoverField === field && this.canChooseWebProvider() ?', 'false ?'); }],
    ['VIS-plugin-touch-core', (s) => { s.pane = s.pane.replace('event.type === TouchType.Up || event.type === TouchType.Cancel', 'event.type === TouchType.Up'); }],
    ['VIS-plugin-touch-core', (s) => { s.pane = s.pane.replace('if (pressId === this.pressedPluginCard && !this.busy) {', 'if (pressId === this.pressedPluginCard) {'); }],
    ['VIS-plugin-touch-core', (s) => { s.pane = s.pane.replace("return $r('app.color.desktop_surface_active');", "return $r('app.color.desktop_surface_hover');"); }],
    ['VIS-plugin-touch-core', (s) => { s.pane = s.pane.replace("if (this.pressedPluginCard === id) { this.pressedPluginCard = ''; }", "if (id !== '') { this.pressedPluginCard = ''; }"); }],
    ['VIS-plugin-touch-core', (s) => { s.pane = s.pane.replace("if (this.pressedPluginCard !== '') { this.pressedPluginCard = ''; }", ''); }],
    ['VIS-bundle-card-touch', (s) => { s.pane = s.pane.replace(".onDisAppear((): void => { this.releasePluginCardPress('bundle:' + row.id); })", ''); }],
    ['VIS-basic-settings-touch', (s) => { s.pane = s.pane.replace(".onDisAppear((): void => { this.releasePluginCardPress('basic:' + scope); })", ''); }],
    ['VIS-bundle-card-touch', (s) => { s.pane = s.pane.replace("this.trackPluginCardTouch('bundle:' + row.id, event);", "this.trackPluginCardTouch('bundle:' + row.title, event);"); }],
    ['VIS-bundle-card-touch', (s) => { s.pane = s.pane.replace('.onClick((): void => { this.openBundleFromCard(row, group); })', '.onClick((): void => {})'); }],
    ['VIS-basic-settings-touch', (s) => { s.pane = s.pane.replace(".onTouch((event: TouchEvent): void => { this.trackPluginCardTouch('basic:' + scope, event); })", '.onTouch((event: TouchEvent): void => {})'); }],
    ['VIS-basic-settings-touch', (s) => { s.pane = s.pane.replace('.onClick((): void => { this.openSettingsDetail(scope); })', '.onClick((): void => {})'); }],
    ['D10-native-surface', (s) => { s.nativeSurface = s.nativeSurface.replace("desktop_settings_nav_selected", "sys.color.brand"); }],
    ['D10-cordis', (s) => { s.cordisControl = s.cordisControl.replace("return $r('app.color.desktop_state_business_primary');", "return $r('sys.color.brand');"); }],
    ['VIS-disabled-single-layer', (s) => { s.installDialog = s.installDialog.replace('.enabled(this.installer.canCancel())\n', '.enabled(this.installer.canCancel()).opacity(this.installer.canCancel() ? 1 : 0.4)\n'); }],
    ['VIS-disabled-single-layer', (s) => { s.pane = s.pane.replace('.enabled(this.refreshEnabled())\n', '.enabled(this.refreshEnabled())\n          .opacity(this.refreshEnabled() ? 1 : 0.4)\n'); }],
    ['VIS-disabled-single-layer', (s) => { s.pane = s.pane.replace('.enabled(!this.catalogBusy || this.catalogLoaded)\n', '.enabled(!this.catalogBusy || this.catalogLoaded)\n              .opacity(!this.catalogBusy || this.catalogLoaded ? 1 : 0.4)\n'); }],
    ['RES-r11-key-parity', (s) => { delete s.r11En.desktop_plugin_install_cancel_short; }],
    ['RES-r11-en-no-cjk', (s) => { s.r11En.desktop_plugin_install_cancel_short = '取消'; }]
  ];
  for (const [expected, mutate] of mutations) {
    const copy = { ...base,
      settingsBase: { ...base.settingsBase }, settingsEn: { ...base.settingsEn },
      r11Base: { ...base.r11Base }, r11En: { ...base.r11En } };
    mutate(copy);
    const failures = verifyAll(copy);
    if (!failures.includes(expected)) problems.push(`自检反例未命中 ${expected}（得到：${failures.join(',') || '无'}）`);
  }
  if (!CJK.test('中文') || CJK.test('English')) problems.push('自检中文正则失效');
  return problems;
}

async function main() {
  if (process.argv.includes('--self-test')) {
    const problems = await selfTest();
    if (problems.length) {
      console.error('❌ 插件 follow-up 6 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up 6 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
    return;
  }
  const sources = loadSources();
  const failures = verifyAll(sources);
  try { await verifyInstallReopen(sources.install); } catch (error) { failures.push('R769-reopen-behavior: ' + error.message); }
  if (failures.length) {
    console.error(`❌ 插件 follow-up 6 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up 6 门禁通过：R10-4 G-01..G-15 / R10-2 插件视觉 / R10-5 插件深色 / r11 文案。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();