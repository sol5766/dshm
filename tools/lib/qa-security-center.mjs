import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {checkSecurityCenterSurface} from './qa-security-center-surface.mjs';
import {checkSecurityCenterScript} from './qa-security-center-script.mjs';

function method(text, name) {
  const at = text.indexOf('  private '+name+'(');
  const end = text.indexOf('\n  }', at);
  assert.ok(at >= 0 && end > at, name);
  return text.slice(at,end+4);
}

async function replay(text) {
  const methods = ['authenticatedLocalOwner','checkSecurityCenter','resetSecurityCenter','openSecurityCenter','closeSecurityCenter',
    'securityCenterCurrent','withdrawExternalDirectory','shellStorageProfile'].map(name=>method(text,name)).join('\n');
  const requests = [], timers = new Map(), focus = [];
  const host = 'http://127.0.0.1:37000/?token=local-fixture';
  const page = runInNewContext(stripTypeScriptTypes('new (class {\n'+methods+'\n})()'), {
    desktopLocalDirectoryHost: url => url === host,
    RpcCancellation: class {cancel(){this.cancelled=true;}},
    setTimeout(fn) {timers.set(1,fn);return 1;}, clearTimeout(id) {timers.delete(id);}
  });
  const owner = {
    matchesDirectoryConnection: url=>url===host,
    hasAuthenticatedResumeSession: ()=>true,
    securityCenterAvailable: (launch,token)=>new Promise(resolve=>requests.push({launch,token,resolve}))
  };
  Object.assign(page, {
    hostUrl:host, data:owner, externalDirectoryOwner:true, directoryHostOrigin:'http://127.0.0.1:37000',
    localResumeAuthenticatedUrl:host, startupMainWindow:true, pageActive:true, pageVisible:true, ready:true,
    securitySerial:0, securityVisit:0, readingFocused:true, accountOnboarding:{visible:false},
    getUIContext:()=>({getFocusController:()=>({requestFocus:id=>focus.push(id)})}),
    workspaceShortcutsAvailable:()=>true, pluginShellVisible:()=>false, closeExternalDirectory(){}, syncChatImport(){},
    scheduleSettingsOverlayPrewarm(){}
  });
  for (const patch of [{externalDirectoryOwner:false},{hostUrl:'https://host.invalid/'},{localResumeAccountRevoked:true},
    {pageVisible:false},{ready:false},{startupMainWindow:false},{directoryHostOrigin:''},{localResumeAuthenticatedUrl:''},
    {data:{...owner,matchesDirectoryConnection:()=>false}}]) {
    const key=Object.keys(patch)[0], old=page[key];
    Object.assign(page,patch);
    page.checkSecurityCenter();
    assert.equal(requests.length,0,'unexpected read for '+key);
    page[key]=old;
  }
  page.checkSecurityCenter();
  page.checkSecurityCenter();
  assert.equal(requests.length,1,'single health probe');
  page.openSecurityCenter();
  assert.equal(page.securityVisit,0,'health pending');
  page.withdrawExternalDirectory();
  assert.ok(requests[0].token.cancelled);
  page.externalDirectoryOwner=true;
  page.checkSecurityCenter();
  requests[0].resolve(true); await Promise.resolve();
  assert.equal(page.securityHealthy,false,'revoked probe');
  requests[1].resolve(true); await Promise.resolve();
  assert.equal(page.securityHealthy,true);
  page.openSecurityCenter();
  assert.ok(page.securityCenterCurrent(1));
  page.openSecurityCenter();
  assert.equal(page.securityVisit,1);
  page.closeSecurityCenter(1);
  const late=timers.get(1);
  page.openSecurityCenter();
  late(); page.closeSecurityCenter(1);
  assert.ok(page.securityCenterCurrent(2));
  assert.equal(focus.length,0,'stale close must not steal focus');
  page.accountOnboarding.visible=true;
  assert.equal(page.securityCenterCurrent(2),false);
  page.accountOnboarding.visible=false;
  page.closeSecurityCenter(2); timers.get(1)();
  assert.deepEqual(focus,['desktopSecurityCenterLauncher']);
  page.openSecurityCenter(); page.withdrawExternalDirectory();
  assert.equal(page.securityVisit,0);
  page.externalDirectoryOwner=true;
  page.checkSecurityCenter();
  requests[2].resolve(false); await Promise.resolve();
  const retry = timers.get(1);
  timers.clear(); retry();
  assert.equal(requests.length,4,'one retry during startup');
  requests[3].resolve(false); await Promise.resolve();
  assert.equal(timers.size,0,'no repeated background probes');
  assert.equal(page.securityHealthy,false);
}

export async function checkSecurityCenter(root, selfTest) {
  const page=readFileSync(join(root,'entry/src/main/ets/pages/DesktopWorkspace.ets'),'utf8').replaceAll('\r\n','\n');
  checkSecurityCenterScript(root,selfTest);
  await checkSecurityCenterSurface(root,selfTest);
  const launcher=method(page,'SidebarSecurityCenter');
  for(const token of ['.height(36)', '.borderRadius(Radius.S)', '.width(17).height(17)', 'this.openSecurityCenter()',
    '.hoverEffect(HoverEffect.None)', '.focusBox(desktopFocusBox())']) assert.ok(launcher.includes(token), token);
  assert.equal(page.split('DesktopSecurityCenter({').length,2);
  assert.ok(page.includes('if (this.securityCenterCurrent(this.securityVisit)) {\n        DesktopSecurityCenter('));
  assert.ok(method(page,'workspaceShortcutsAvailable').includes('!this.securityVisit'));
  assert.ok(method(page,'onHostChanged').includes('this.withdrawExternalDirectory()'));
  await replay(page);
  if(selfTest) for (const [from,to] of [
    ['!this.hostError && this.externalDirectoryOwner &&','!this.hostError &&'],
    ['if (this.securityProbe !== undefined) { return; }',''],
    ['this.securityProbe?.cancel();',''],
    ['if (!ok && allowRetry &&', 'if (!ok &&'],
    ['this.securityProbe !== probe || probe.cancelled || ', ''],
    ['if (!visit || visit !== this.securityVisit)', 'if (!visit)']
  ]) {
    const changed=page.replace(from,to);
    assert.notEqual(changed,page,from);
    await assert.rejects(replay(changed),assert.AssertionError,from);
  }
}
