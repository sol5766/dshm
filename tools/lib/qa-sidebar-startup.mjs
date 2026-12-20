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
    'applySurfaceCacheRecord','samePanelRows','acceptSidebarPanelSlots','acceptCompatibleClientPlugins']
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

function verifyPanelCache(cache, surface) {
  const parts = [
    ...['desktopSidebarPanelId','safeDesktopNativePluginLabel'].map(name=>body(surface,'export function '+name+'(', '\n}')),
    ...['decodeDesktopSurfaceCache','readDesktopSurfaceCache'].map(name=>body(cache,'export function '+name+'(', '\n}')),
    body(cache,'function decodeDomainRowsWire(', '\n}'),
    ...cache.match(/^((export )?const SURFACE_CACHE_\w+: .*?;)/gm),
    ...surface.match(/^const MAX_SECTION_LABEL_CHARS: .*?;/gm)
  ].join('\n').replace(/^export /gm,'');
  let wire, clears;
  const field = (o,k)=>o[k];
  const read = runInNewContext(stripTypeScriptTypes(parts+'\nreadDesktopSurfaceCache'), {
    preferences:{ getPreferencesSync:()=>({getSync:()=>wire}) },clearDesktopSurfaceCache:()=>clears++,
    validSurfaceManifestRev:v=>v==='rev', validSurfaceReleaseKey:v=>v==='version#build',
    getField:field, getString:field, getNumber:field, getBoolean:field, getArray:field, filterSurfaceSidebarSlots:v=>v
  });
  const panel = ['plugin-tab',true,false,'Workspace tools'];
  function recover(p) {
    clears=0;
    wire='v1|'+encodeURIComponent(JSON.stringify({h:'host',r:'rev',l:'version#build',t:1,s:[],b:[],p,f:false,m:[],d:[]}));
    return read({},'host');
  }
  const hit=recover([panel,['plugin-2',false,true,'扩展']]);
  assert.equal(clears,0);
  assert.deepEqual(JSON.parse(JSON.stringify(hit.sidebarPanelSlots)),[
    {panelId:panel[0],icon:true,trailing:false,label:panel[3]},
    {panelId:'plugin-2',icon:false,trailing:true,label:'扩展'}
  ]);
  assert.equal(recover([]).sidebarPanelSlots.length,0);
  for (const broken of [null,{},panel.slice(0,3),panel,[...panel,'unknown'],[' next ',true,true,'Panel'],
      ['sidebar.name',true,true,'Panel'],['next',1,true,'Panel'],['next',true,null,'Panel'],
      ...['',' ','trailing ','bad\nlabel','x'.repeat(65)].map(label=>['next',true,true,label])]) {
    assert.equal(recover([panel,broken]),undefined,'incomplete panel set must trigger a fresh probe');
    assert.equal(clears,1);
  }
  assert.equal(recover(Array.from({length:33},(_,i)=>['p'+i,true,false,'Test'])),undefined);
}

export function checkSidebarStartup({workspace,cache,surface}, selfTest) {
  const w = workspace.replaceAll('\r\n','\n'), c = cache.replaceAll('\r\n','\n');
  replay(w,c);
  verifyPanelCache(c, surface.replaceAll('\r\n','\n'));
  if (!selfTest) return;
  for (const check of ["typeof icon !== 'boolean' ||", "safeDesktopNativePluginLabel(label, '') !== label", "seen.has(panelId)"]) {
    const mutated = c.replace(check,check.endsWith('||') ? '' : 'false');
    assert.notEqual(mutated,c);
    assert.throws(()=>verifyPanelCache(mutated,surface.replaceAll('\r\n','\n')),assert.AssertionError);
  }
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
