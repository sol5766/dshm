// Execute the startup and cache-hit branches with the real ArkTS validators.
// No plugin names, action handlers or AppStorage values may be restored before the manifest.
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

function body(src, start, end = '\n  }') {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  assert.ok(i !== -1 && j > i, start);
  return src.slice(i, j + end.length);
}

function replay(workspace, cache) {
  const base = 'http://127.0.0.1:8090', launch = base + '/?window=fixture';
  const original = { host: base, rev: 'fresh', release: 'r1', domainRows: [], sidebarSlots: [],
    shellSlotModes: [], sidebarPanelSlots: ['a','b'].map(panelId => ({ panelId, icon: true, label: panelId })) };
  let disk, reads, clears, timers, applied, probes;
  const methods = ['clearStartupPanelSpace','initialSurfaceBinding','resetSurfaceCacheState','acceptSurfaceManifest',
    'applySurfaceCacheRecord','acceptSidebarPanelSlots','acceptCompatibleClientPlugins']
    .map(k => body(workspace, '  private ' + k + '(')).join('\n');
  const matches = body(cache, 'export function surfaceCacheRecordMatches(', '\n}').replace('export ', '');
  const Page = runInNewContext(stripTypeScriptTypes(matches + '\n(class {\n' + methods + '\n})'), {
    desktopSidebarPanelId: id => id, AppStorage:{ setOrCreate: () => {} }, PLUGIN_COMPATIBLE_CONFIRMED_KEY:'confirmed',
    clearTimeout: i => timers.delete(i),
    setTimeout: (cb, ms) => { assert.equal(ms,4000); timers.set(1,cb); return 1; },
    desktopLocalDirectoryHost: url => url === launch,
    desktopWorkspaceSelectionHost: url => url.split('/?')[0],
    readDesktopSurfaceCache: (_,host) => { reads++; return disk?.host === host ? disk : undefined; },
    clearDesktopSurfaceCache: () => { disk = undefined; clears++; }
  });
  function start(url = '', record = original, main = true) {
    disk = record; reads = clears = probes = applied = 0; timers = new Map();
    const page = Object.assign(new Page(), { pageActive:true, startupMainWindow:main, compatibleClientPlugins:false, sidebarPanelSlots:[], hoveredChromeButton:'', surfaceHostBound:false,
      hostUrl:url, startupPanelOrigin:'', startupPanelCount:0, startupPanelTimer:-1, compatibleClientPluginsGeneration:7,
      validatedLocalResumeOrigin:()=>base, surfaceCacheHostKey:()=>base, startSurfaceRound:()=>probes++,
      acceptBootstrapPluginSections: () => { applied++; } });
    for (const k of ['cancelSurfaceRound','cancelSurfaceManifestRetry','clearSurfaceDomainMirror','surfaceCacheContext',
      'prewarmTimingLog','cancelSurfaceRoundRetry','registerChatImport','armPluginBootstrapSettle',
      'acceptSidebarSlots','acceptShellSlotModes','mirrorSurfaceDomainRows','releaseSettingsOverlay',
      'scheduleSettingsOverlayPrewarm',
      'logSurfaceState','clearBundledPanelRows','readBundledPanelRows']) page[k]=()=>{};
    page.resetSurfaceCacheState();
    return page;
  }
  const good = { hasThirdPartyClient:true,rev:'fresh', releaseKey:'r1' };
  let p = start();
  assert.equal(p.startupPanelCount,2);
  assert.equal(p.startupOwnerPending,true);
  assert.equal(p.surfaceCacheRecord,undefined);
  assert.equal(p.sidebarPanelSlots.length,0);
  p.hostUrl = launch; p.resetSurfaceCacheState();
  assert.deepEqual([reads,clears,applied,probes,timers.size],[1,0,0,0,1]);
  p.acceptSurfaceManifest(good,6,launch);
  p.acceptSurfaceManifest(good,7,base + '/other');
  assert.equal(applied,0);
  p.acceptSurfaceManifest(good,7,launch);
  assert.deepEqual([applied,probes],[1,0]);
  assert.deepEqual([p.startupPanelCount,p.sidebarPanelSlots.length,p.startupOwnerPending],[0,2,true]);
  p = start(launch,original,false);
  assert.deepEqual([reads,clears,p.startupPanelCount],[0,0,0]);
  p = start(); p.hostUrl = 'https://example.invalid'; p.resetSurfaceCacheState();
  assert.deepEqual([p.startupPanelCount,clears,timers.size],[0,1,0]);
  for (const url of ['',launch,'https://example.invalid']) {
    p = start(launch); p.hostUrl=url; p.resetSurfaceCacheState();
    assert.deepEqual([p.startupPanelCount,clears,timers.size,p.startupOwnerPending],[0,1,0,false]);
  }
  p=start('https://example.invalid');
  assert.deepEqual([reads,clears,p.startupPanelCount],[0,1,0]);
  for (const patch of [{ rev:'changed' },{release:'changed'},{domainRows:null},{host:'other'}]) {
    p=start(launch,{...original,...patch}); p.acceptSurfaceManifest(good,7,launch);
    assert.deepEqual([applied,probes],[0,1]);
  }
  for(const patch of [{sidebarSlots:['sidebar']},{sidebarPanelSlots:[]},{sidebarPanelSlots:Array(5).fill({})}]) {
    p=start(launch,{...original,...patch});
    assert.equal(p.startupPanelCount,0);
  }
  p=start(launch); timers.get(1)(); assert.equal(p.startupPanelCount,0);
  p=start(launch); p.acceptSurfaceManifest({...good,hasThirdPartyClient:false},7,launch);
  assert.deepEqual([clears,applied,probes,p.startupPanelCount,p.startupOwnerPending],[1,0,0,0,false]);
  const reserve = body(workspace,'else if (this.startupPanelCount > 0 && !this.sidebarCollapsed)', '\n        }');
  assert.match(reserve,/\.height\(this\.startupPanelCount \* 34 - 2\)/);
  assert.match(reserve,/\.focusable\(false\)\.hitTestBehavior\(HitTestMode\.None\)\.accessibilityLevel\('no'\)/);
  assert.doesNotMatch(reserve,/onClick|panelId|label/);
  const pending = body(workspace,'else if (this.startupOwnerPending && !this.sidebarCollapsed && !this.sidebarRootSlotReady)', '\n        }');
  assert.match(pending,/Column\(\)\.height\(38\).*focusable\(false\).*HitTestMode\.None/);
  assert.doesNotMatch(pending,/Button|onClick|SidebarSecurityCenter\(/);
  assert.match(body(workspace,'  private acceptSidebarPanelSlots('), /this\.startupPanelCount = 0/);
  for (const k of ['acceptLegacySurfaceFallback','invalidateSurfaceCacheForPluginChange']) {
    assert.match(body(workspace,'  private '+k+'('), /this\.clearStartupPanelSpace\(\)/);
  }
  assert.doesNotMatch(body(workspace,'  private initialSurfaceBinding('), /applySurfaceCacheRecord|acceptSidebarPanelSlots|this\.sidebarPanelSlots\s*=/);
}

export function checkSidebarStartup({workspace,cache}, selfTest) {
  const w = workspace.replaceAll('\r\n','\n'), c = cache.replaceAll('\r\n','\n');
  replay(w,c);
  if (!selfTest) return;
  for (const [before,after] of [
    ['if (!this.initialSurfaceBinding())','if (true)'],['const first = !this.surfaceHostBound;', 'const first = true;'],
    ['!desktopLocalDirectoryHost(url)) ||','false) ||'],['this.startupPanelCount * 34 - 2','this.startupPanelCount * 32'],
    ['cached.sidebarPanelSlots.length > 4','false'],['cached.domainRows !== null &&',''],
    ['if (this.startupPanelCount > 0) { this.startupPanelCount = 0; }',''],
    ['this.startupOwnerPending = !this.securityHealthy;', ''],
    ['if (!next && this.startupPanelCount > 0)', 'if (false)']
  ]) {
    const mutant = w.replaceAll(before,after);
    assert.notEqual(mutant,w,before);
    assert.throws(()=>replay(mutant,c),assert.AssertionError,before);
  }
}
