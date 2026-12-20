import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

function extract(text,key) {
  const start=text.indexOf('  private '+key+'(');
  if(start<0) return '';
  const end=text.indexOf('\n  }',start);
  return text.slice(start,end+4);
}
function replay(workspace) {
  const methods=['cancelSurfaceRoundTimers','cancelSurfaceRound','startSurfaceRound','acceptSurfaceProbeSnapshot',
    'noteSurfaceRoundProgress','samePanelRows','refreshLatePanelRows','resetSurfaceSettle'];
  let n=0,now=0;
  const pending=new Map(),events=[],writes=[];
  const page=runInNewContext(stripTypeScriptTypes('new (class {\n'+methods.map(k=>extract(workspace,k)).join('\n')+'\n})()'),{
    DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS:'settings', DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS:'shell',
    SURFACE_REFRESH_TIMEOUT_MS:12000,SURFACE_ROUND_SETTLE_MS:800,
    clearTimeout:id=>pending.delete(id),
    setTimeout:(cb,ms)=>{pending.set(++n,{at:now+ms,cb});return n;},
    surfaceCacheRecordMatches:(record,host,rev,release)=>record.host===host&&record.rev===rev&&record.release===release,
    clearDesktopSurfaceCache:()=>writes.push('invalidated'),
    filterSurfaceSidebarPanels:rows=>rows,
    saveDesktopSurfaceCache:(_,record)=>{writes.push(record.sidebarPanelSlots.map(x=>x.panelId));return true;}
  });
  const tick=to=>{
    while(true) {
      const next=[...pending].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>to) break;
      now=next[1].at;pending.delete(next[0]);next[1].cb();
    }
    now=to;
  };
  const panel=id=>({panelId:id,icon:true,trailing:false,label:id});
  const settings=(ids,extra={})=>({mode:'settings',sections:[],sidebarSlots:[],sidebarPanelSlots:ids.map(panel),
    domainRegistry:[],forgeReview:false,fullSettings:true,...extra});
  const shell={mode:'shell',sections:[],sidebarSlots:[],sidebarPanelSlots:[],domainRegistry:null};
  const accept=r=>page.acceptSurfaceProbeSnapshot(r);
  const live=[];
  Object.assign(page,{surfaceRoundId:0,surfaceRoundSerial:0,surfaceRoundSettleTimer:-1,surfaceRoundDeadlineTimer:-1,
    surfaceManifestRev:'r',surfaceReleaseKey:'v',surfaceManifestKnown:true,surfaceManifestHasThirdParty:true,
    compatibleClientPlugins:true,pageActive:true,hostUrl:'host',surfaceCacheHostKey:()=>'host',surfaceCacheContext:()=>null,
    acceptSidebarSlots(){},acceptSidebarPanelSlots:rows=>live.push(rows.map(x=>x.panelId)),logSurfaceState(){},cancelSurfaceRoundRetry(){},
    mirrorSurfaceDomainRows(){},cancelSurfaceManifestRetry(){},
    finalizeSurfaceRound(timedOut){events.push([now,timedOut]);this.cancelSurfaceRound();this.surfaceCacheValidated=true;}
  });
  page.startSurfaceRound();
  const oldDeadline=pending.get(page.surfaceRoundDeadlineTimer).cb;
  page.startSurfaceRound();
  const current=page.surfaceRoundDeadlineTimer;
  oldDeadline();
  const stale=events.length;
  const superseded=page.surfaceRoundDeadlineTimer!==current;
  page.cancelSurfaceRound();pending.clear();events.length=0;
  page.startSurfaceRound();accept(settings([]));accept(shell);
  const early=pending.get(page.surfaceRoundSettleTimer).cb;
  tick(640);accept(settings(['a']));tick(799);accept(settings(['a']));
  tick(800);early();tick(1440);
  const settled=events.map(row=>row[0]);
  events.length=0;pending.clear();page.startSurfaceRound();
  accept(settings(['a']));accept(shell);
  for(let i=1;i<=17;i++){tick(1440+i*690);accept(settings(['p'+i]));}
  tick(13440);
  const timeout=events.slice();
  page.surfaceCacheRecord={host:'host',rev:'r',release:'v',sidebarPanelSlots:[panel('p17')],domainRows:[],sidebarSlots:[]};
  accept(settings(['p17']));
  accept(settings([],{fullSettings:false}));
  accept(settings([],{domainRegistry:null}));
  const partial=writes.length;
  accept(settings(['a','b']));accept(settings(['a','b']));accept(settings([]));
  // A fresh observer's first empty snapshot has no delta callback.
  page.surfaceCacheRecord={host:'host',rev:'r',release:'v',sidebarPanelSlots:[panel('a')],domainRows:[],sidebarSlots:[]};
  accept(settings([]));
  page.surfaceCacheRecord={host:'other',rev:'r',release:'v',sidebarPanelSlots:[panel('stale')],domainRows:[],sidebarSlots:[]};
  accept(settings([]));
  return {stale,superseded,settled,timeout,partial,writes,live};
}

function verifyRound(workspace) {
  assert.deepEqual(replay(workspace), {
    stale:0, superseded:false, settled:[1440], timeout:[[13440,true]], partial:0,
    writes:['invalidated','invalidated'],live:[['a','b'],[]]
  });
}

function verifySource(surface) {
  const method = extract(surface,'settingsSurfaceProbeReport');
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n'+method+'\n})()'), {
    DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS:'settings',desktopNativePluginTarget: url => url
  });
  for (const [target,ready,error,complete] of [
    ['full',true,'',true],['lite',true,'',false],['',true,'',false],
    ['full',false,'',false],['full',true,'not-ready',false]
  ]) {
    Object.assign(page,{shellUrl:target,launchUrl:'full'});
    const report=page.settingsSurfaceProbeReport({ready,error,domainRegistryAvailable:true,domainRegistry:[],
      sections:[],sidebarSlots:[],sidebarPanelSlots:[]});
    assert.equal(report.fullSettings,complete);
  }
}

export function checkSurfaceTiming({workspace,surface},selfTest) {
  const w=workspace.replaceAll('\r\n','\n'), s=surface.replaceAll('\r\n','\n');
  verifyRound(w);
  verifySource(s);
  if (!selfTest) return;
  for(const [before,after] of [
    ['++this.surfaceRoundSerial','++this.surfaceRoundId'],
    ['this.resetSurfaceSettle(this.surfaceRoundSettings, report);',''],
    ['timer !== this.surfaceRoundSettleTimer','false'],
    ['!report.fullSettings ||',''],
    ['report.domainRegistry === null || cached === undefined','cached === undefined'],
    ['this.acceptSidebarPanelSlots(report.sidebarPanelSlots);',''],
    ['!surfaceCacheRecordMatches(cached, this.surfaceCacheHostKey(), this.surfaceManifestRev, this.surfaceReleaseKey)','false']
  ]) {
    const mutant=w.replaceAll(before,after);
    assert.notEqual(mutant,w);
    assert.throws(()=>verifyRound(mutant),assert.AssertionError,before);
  }
  for(const flag of ['snapshot.ready && !snapshot.error && this.shellUrl.length > 0 &&',
    'this.shellUrl === desktopNativePluginTarget(this.launchUrl)']) {
    assert.throws(()=>verifySource(s.replace(flag,flag.endsWith('&&')?'':'true')),assert.AssertionError,flag);
  }
}
