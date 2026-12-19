// Replay the ArkTS health probe, controller callbacks and isolation flags with fake IO and a manual clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const origin = 'http://127.0.0.1:32145';
const launch = origin + '/?token=fixture';
const foreign = 'https://example.invalid/';
const health = { ok: true, route: 'ok', tapIndex: 'ok' };

function part(text, start, end) {
  const at = text.indexOf(start);
  const until = text.indexOf(end, at + start.length);
  assert.ok(at >= 0 && until > at, 'missing ' + start);
  return text.slice(at, until);
}
const method = (text, signature) => part(text, signature, '\n  }') + '\n  }';
function compile(text, env = {}) {
  const code = text.replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  return runInNewContext(stripTypeScriptTypes(code, { mode: 'transform' }), env);
}

async function verifyHealth(s) {
  const methods = ['hasSession(): boolean {','isSameAuthenticatedTarget(input:', 'getAuthenticatedReadGeneration():',
    'private invalidateAuthenticatedReads():', 'async securityCenterAvailable('].map(k => method(s.connection, '\n  ' + k));
  const { Reader, RpcCancellation, parseTarget } = compile([
    s.json, s.address, part(s.types,'export enum ConnectionState','\n}') + '\n}',
    part(s.types,'export class RpcCancellation','\n}') + '\n}',
    'class Reader {', ...methods, '}\n;({Reader, RpcCancellation, parseTarget})'
  ].join('\n'));
  function make(url = launch) {
    const target = parseTarget(url);
    return Object.assign(new Reader(), {
      address: target.address, config: {}, pendingToken: target.token, state: 'connected',
      auth: { hasCookie: () => true }, authenticatedReadsReady: true,
      authenticatedReadGeneration: new RpcCancellation()
    });
  }
  for (const test of ['healthy', 'unauthenticated', 'disconnected', 'noAddress', 'mismatch', 'remote',
    'cancelled', 'cancelDuring', 'newGeneration', 'replacedAddress', 'changedToken', 'lostCookie',
    'redirect', 'notFound', 'offline', 'throw', 'large', 'invalid', 'badOk', 'wrongRoute', 'noTapIndex']) {
    const url = test === 'remote' ? foreign : launch;
    const reader = make(url);
    const cancel = new RpcCancellation();
    if (test === 'cancelled') cancel.cancel();
    if (test === 'unauthenticated') reader.authenticatedReadsReady = false;
    if (test === 'disconnected') reader.state = 'disconnected';
    if (test === 'noAddress') reader.address = undefined;
    if (test === 'mismatch') reader.pendingToken = 'old';
    const requests = [];
    let finish;
    reader.http = { send(...args) {
      requests.push(args);
      if (test === 'throw') throw Error('fixture');
      return new Promise(resolve => { finish = resolve; });
    } };
    const pending = reader.securityCenterAvailable(url, cancel);
    const skipped = ['cancelled','remote','mismatch','disconnected','unauthenticated','noAddress'].includes(test);
    assert.equal(requests.length, skipped ? 0 : 1, test);
    if (!skipped) {
      assert.deepEqual(requests[0], [origin + '/dshm-boot-rescue/health', '127.0.0.1:32145', false, undefined,
        4000, false, 8192, true, false, cancel, 0, true], 'fixed URL, no redirects or cookie writes');
      if (test === 'cancelDuring') cancel.cancel();
      if (test === 'newGeneration') {
        reader.invalidateAuthenticatedReads();
        reader.authenticatedReadsReady = true;
      }
      if (test === 'replacedAddress') reader.address = parseTarget(url).address;
      if (test === 'changedToken') reader.pendingToken = 'replacement';
      if (test === 'lostCookie') reader.auth = undefined;
      const marker = { ...health };
      if (test === 'badOk') marker.ok = 'true';
      if (test === 'wrongRoute') marker.route = 'missing';
      if (test === 'noTapIndex') delete marker.tapIndex;
      const body = test === 'invalid' ? '{' : JSON.stringify(marker) + (test === 'large' ? ' '.repeat(8192) : '');
      finish?.({ responded: test !== 'offline', status: test === 'redirect' ? 302 : test === 'notFound' ? 404 : 200, body });
    }
    assert.equal(await pending, test === 'healthy', test);
    assert.equal(requests.length, skipped ? 0 : 1, 'no retry');
  }
}

function createFixture(s) {
  // Evaluate the actual chained Web/Button attributes and event closures, without a renderer.
  const source = s.center;
  assert.doesNotMatch(source, /javaScriptProxy|registerJavaScriptProxy|console\.|hilog\.|\.onConsole\(/);
  const definition = part(source,'const CENTER_WEB', '  build() {')
    .replace('@Component','').replace('export struct DesktopSecurityCenter', 'class Center')
    .replace(/@(Prop|State) /g,'');
  const web = part(source, 'Web({ src:', '\n      }');
  const button = part(source, 'Button($r(', '\n        }.padding');
  const mask = part(source, "}.width('100%').height('100%')\n      .backgroundColor(this.ready", '\n  }');
  assert.match(source, /if \(!this\.failed\) \{\s*Web\(/);
  assert.match(source, /if \(!this\.ready\) \{\s*Column/);
  const state = { visit: 1, launch, url: origin + '/', main: true, phase: 'pending', focus: [], closed: [],
    stopped: 0, loads: [], reads: 0, timers: new Map(), delayed: false };
  const attrs = {};
  function chain(name, options) {
    const record = attrs[name] = { options };
    const handle = new Proxy({}, { get: (_, key) => value => { record[key] = value; return handle; } });
    return handle;
  }
  class Response {
    setResponseCode(v) { this.code = v; }
    setReasonMessage(v) { this.reason = v; }
    setResponseMimeType(v) { this.mime = v; }
    setResponseData(v) { this.body = v; }
  }
  class Controller {
    loadUrl(url) { state.loads.push(url); }
    stop() { state.stopped++; }
    runJavaScript(code) {
      state.reads++;
      const window = { __DSHM_CENTER_VIEW_STATE__: () => state.phase };
      const value = runInNewContext(code, { window, self: window, top: state.main ? window : {}, location: { href: state.url } });
      if (state.delayed) return new Promise(resolve => { state.finish = () => resolve(value); });
      if (state.reject) return Promise.reject(Error('fixture'));
      return Promise.resolve(state.quoted ? JSON.stringify(value) : value);
    }
  }
  let id = 0;
  const Center = compile([
    'class HostStore {',method(s.store,'static isLocalOrigin('),'}', s.script,s.keyboard,definition,
    'renderWeb() {',web,'}\nrenderClose() {',button,'}\nrenderMask() { Mask()'+mask.slice(1),'}\n}\n;Center'
  ].join('\n'), {
    AppStorage: { get: key => key === 'dshHostLaunchUrl' ? state.launch : undefined },
    Web: opts => chain('web',opts), Button: () => chain('button'), Mask: () => chain('mask'),
    WebResourceResponse: Response, webview: { WebviewController: Controller }, HitTestMode: { Default:'default', None:'none' },
    MixedMode: { None:'none' }, Color: { Transparent:'transparent' }, AccessibilityRoleType:{ DIALOG:'dialog' },
    KeyType:{Down:1},KeyCode:{KEYCODE_ESCAPE:2}, ButtonType:{},ButtonStyleMode:{},HoverEffect:{},Radius:{},Fs:{},
    desktopFocusBox:()=>({}), $r:key=>key,
    setTimeout:(fn,ms)=>{ state.timers.set(++id,{fn,ms});return id; }, clearTimeout:key=>state.timers.delete(key)
  });
  const center = Object.assign(new Center(), {
    origin, visit:1, current: visit => state.visit === visit, close: visit=>state.closed.push(visit),
    getUIContext:()=>({ getFocusController:()=>({requestFocus:key=>state.focus.push(key)}) })
  });
  function fire(ms) {
    for (const [key,task] of state.timers) if (task.ms === ms) { state.timers.delete(key); task.fn(); return; }
    assert.fail('missing timer ' + ms);
  }
  center.aboutToAppear();
  center.renderWeb();
  center.renderClose();
  center.renderMask();
  return {center,attrs,state,fire};
}

const drain = () => new Promise(resolve => setImmediate(resolve));
async function verifySurface(s) {
  const { center, attrs, state, fire } = createFixture(s);
  const web = attrs.web;
  assert.equal(web.options.incognitoMode,true);
  assert.equal(web.options.src,'about:blank');
  for (const key of ['databaseAccess','fileAccess','geolocationAccess','multiWindowAccess']) assert.equal(web[key],false,key);
  assert.equal(web.mixedMode,'none');
  assert.equal(web.runJavaScriptOnDocumentStart.length,1);
  assert.ok(web.runJavaScriptOnDocumentStart[0].script.includes('__DSHM_CENTER_VIEW_STATE__'));
  assert.equal(web.runJavaScriptOnDocumentStart[0].script.includes(launch),false);
  let denied = false;
  web.onPermissionRequest({request:{deny:()=>{denied=true;}}});
  assert.ok(denied);
  function visibility(ready) {
    center.renderWeb();
    center.renderMask();
    assert.equal(attrs.web.opacity,ready ? 1 : 0);
    assert.equal(attrs.web.hitTestBehavior,ready ? 'default' : 'none');
    assert.equal(attrs.web.focusable,ready);
    assert.equal(attrs.web.accessibilityLevel,ready ? 'auto' : 'no-hide-descendants');
    assert.equal(attrs.mask.hitTestBehavior,'default');
    assert.equal(attrs.mask.accessibilityRole,'dialog');
    assert.equal(attrs.mask.backgroundColor,ready ? 'transparent' : 'app.color.desktop_settings_mask');
  }
  visibility(false);
  const req = (url,main) => ({ getRequestUrl:()=>url, isMainFrame:()=>main });
  const intercept = (url,main) => web.onInterceptRequest({request:req(url,main)});
  for (const [url,allowed] of [['about:blank',true],[launch,true],[origin+'/',true],[foreign,false],
    [origin+'/other',false],[origin+'/?token=other',false]]) {
    assert.equal(web.onLoadIntercept({data:req(url,true)}),!allowed);
    assert.equal(intercept(url,true)===null,allowed);
  }
  assert.equal(web.onLoadIntercept({data:req(origin+'/',false)}),true);
  for (const url of [origin+'/static.js','data:image/png;base64,','blob:'+origin+'/local']) assert.equal(intercept(url,false),null);
  for (const url of [foreign,'blob:'+foreign+'other','file:///fixture']) {
    const denied = intercept(url,false);
    assert.equal(denied?.code,403);
    assert.equal(denied.body,'Forbidden');
  }
  web.onControllerAttached();
  web.onPageEnd({url:'about:blank'});
  web.onTitleReceive({title:'DSHM_CENTER_READY'});
  assert.equal(state.reads,0);
  fire(20);
  assert.deepEqual(state.loads,[launch]);
  web.onPageBegin({url:origin+'/'});
  web.onPageEnd({url:origin+'/'});
  await drain();
  assert.equal(state.reads,1);
  visibility(false);
  web.onTitleReceive({title:'DSHM_CENTER_READY'});
  await drain();
  visibility(false);
  state.phase='ready';
  web.onTitleReceive({title:'unrelated'});
  await drain();
  visibility(false);
  web.onTitleReceive({title:'DSHM_CENTER_READY'});
  await drain();
  visibility(true);
  fire(30);
  assert.deepEqual(state.focus,['desktopSecurityCenterPage']);
  assert.equal(state.timers.size,0);
  assert.equal(intercept(origin+'/',true)?.code,403);
  assert.equal(intercept(origin+'/status',false),null);
  web.onTitleReceive({title:'DSHM_CENTER_READY'});
  await drain();
  assert.equal(state.timers.size,0,'redundant ready signal must not recapture focus');
  state.phase='closed';
  web.onTitleReceive({title:'DSHM_CENTER_CLOSED'});
  await drain();
  assert.deepEqual(state.closed,[1]);
  assert.ok(state.stopped);
  assert.equal(intercept(origin+'/status',false)?.code,403);

  // Some controllers JSON-quote primitive results. The shell can also replace an initial title notification.
  const quoted = createFixture(s);
  quoted.state.quoted = true;
  quoted.attrs.web.onPageEnd({url:origin+'/'});
  await drain();
  assert.equal(quoted.center.failed,false);
  quoted.state.phase = 'ready';
  quoted.fire(200);
  await drain();
  assert.equal(quoted.center.ready,true,'quoted result after coalesced title');
  quoted.state.phase = 'closed';
  quoted.attrs.web.onTitleReceive({ title:'DSHM_CENTER_CLOSED' });
  await drain();
  assert.deepEqual(quoted.state.closed,[1]);
  assert.equal(quoted.state.timers.size,0);

  const keyboard = createFixture(s);
  const escape = {type:1, keyCode:2, stopPropagation(){}};
  assert.equal(typeof keyboard.attrs.web.onKeyPreIme,'function');
  assert.equal(keyboard.attrs.web.onKeyPreIme({...escape, getModifierKeyState: () => true}),false);
  assert.deepEqual(keyboard.state.closed,[]);
  assert.equal(keyboard.attrs.web.onKeyPreIme(escape),true);
  assert.deepEqual(keyboard.state.closed,[1]);

  // A later page failure must take the Web out of focus and restore the native close affordance.
  const after = createFixture(s);
  after.state.phase = 'ready';
  after.attrs.web.onPageEnd({url: origin + '/'});
  await drain();
  assert.equal(after.center.ready,true);
  after.state.phase = 'failed';
  after.attrs.web.onTitleReceive({title:'DSHM_CENTER_FAILED'});
  await drain();
  assert.equal(after.center.ready,false);
  assert.equal(after.center.failed,true);
  assert.equal(after.state.timers.size,0);
  assert.deepEqual(after.state.focus,[]);
  assert.deepEqual(after.state.closed,[]);

  for (const scenario of ['timeout','redirect','badEnd','unavailable','stale','frame','wrongUrl','failed','unrecognized',
    'scriptError','close','escape','lateReady','lateClose','unmount']) {
    const { center, attrs:{web,button,mask}, state, fire } = createFixture(s);
    if (scenario === 'timeout') fire(20000);
    else if (scenario === 'redirect') web.onPageBegin({url:foreign});
    else if (scenario === 'badEnd') web.onPageEnd({url:foreign});
    else if (scenario === 'unavailable' || scenario === 'stale') {
      if (scenario === 'stale') state.visit++; else state.launch=foreign;
      web.onControllerAttached();fire(20);
      assert.equal(state.loads.length,0);
    } else if (scenario === 'close' || scenario === 'escape') {
      if (scenario === 'close') button.onClick();
      else {
        const key={type:1,keyCode:2,stopPropagation(){}};
        assert.equal(mask.onKeyEvent({...key,metaKey:1}),false);
        assert.equal(mask.onKeyEvent(key),true);
      }
      assert.deepEqual(state.closed,[1]);
      assert.equal(state.timers.size,0);
      continue;
    } else {
      state.phase = scenario === 'unrecognized' ? 'other' :
        scenario === 'failed' ? 'failed' : scenario === 'lateClose' ? 'closed' : 'ready';
      state.main = scenario !== 'frame';
      if (scenario === 'wrongUrl') state.url=foreign;
      state.reject = scenario === 'scriptError';
      state.delayed = ['lateReady','lateClose','unmount'].includes(scenario);
      web.onPageEnd({url:origin+'/'});
      if (state.delayed) {
        if (scenario === 'unmount') center.aboutToDisappear(); else state.visit++;
        state.finish();
        await drain();
        assert.equal(center.ready,false);
        assert.deepEqual(state.closed,scenario === 'unmount' ? [1] : []);
        assert.deepEqual(state.focus,[]);
        if (scenario !== 'unmount') center.aboutToDisappear();
        assert.equal(state.timers.size,0);
        continue;
      }
    }
    await drain();
    assert.ok(center.failed && !center.ready && !center.alive,scenario);
    assert.equal(state.timers.size,0);
    assert.deepEqual(state.closed,[]);
    button.onClick();
    assert.deepEqual(state.closed,[1]);
  }
}

export async function checkSecurityCenterSurface(root, selfTest) {
  const read = path=>readFileSync(join(root,path),'utf8').replaceAll('\r\n','\n');
  const load = name=>read('connection/src/main/ets/protocol/'+name+'.ets');
  const desktop = name=>read('entry/src/main/ets/desktop/'+name+'.ets');
  const s = { connection:load('Connection'), types:load('Types'), json:load('JsonValue'), address:load('HostAddress'),
    center:desktop('DesktopSecurityCenter'), script:desktop('DesktopSecurityCenterScript'),
    keyboard:desktop('DesktopDialogKeyboard'), store:read('platform/src/main/ets/system/HostStore.ets') };
  await verifyHealth(s);
  await verifySurface(s);
  if (!selfTest) return 0;
  const mutations = [
    ['connection','!address.isLoopback || ', ''],
    ['connection','if (cancel.cancelled || generation !==', 'if (generation !=='],
    ['connection','generation !== this.getAuthenticatedReadGeneration() ||\n        this.address', 'this.address'],
    ['connection','this.address !== address || !this.isSameAuthenticatedTarget(launch)', '!this.isSameAuthenticatedTarget(launch)'],
    ['connection','cancel, 0, true);','cancel, 1, true);'],
    ['connection','reply.status !== 200','reply.status >= 400'],
    ['connection','reply.body.length > 8192','false'],
    ['connection',"getString(payload, 'tapIndex') === 'ok'",'true'],
    ['center',`raw === '"ready"'`,'false'],
    ['center',`raw === '"pending"'`,'false'],
    ['center',`raw === '"closed"'`,'false'],
    ['center','.onKeyPreIme(','.onSomeOtherKey('],
    ['center','incognitoMode: true','incognitoMode: false'],
    ['center','.fileAccess(false)', '.fileAccess(true)'],
    ['center','!this.valid() || this.committed ||','!this.valid() ||'],
    ['center','!event.data.isMainFrame() || ', ''],
    ['center','self !== top || ', ''],
    ['center','location.href !== ', 'location.href === '],
    ['center','this.ready ? HitTestMode.Default : HitTestMode.None','HitTestMode.None'],
    ['center','this.ready ? 1 : 0','1'],
    ['center','.focusable(this.ready)', '.focusable(true)'],
    ['center',"this.ready ? 'auto' : 'no-hide-descendants'","'auto'"],
    ['center','this.alive && !this.failed && this.current(this.visit)','this.alive && !this.failed'],
    ['center',"if (state === 'closed') { this.dismiss(); return; }",''],
    ['center','event.request.deny();',''],
    ['center',"event.title === 'DSHM_CENTER_FAILED'","false"],
    ['center','if (this.ready) { return; }',''],
    ['center',"url.startsWith('blob:' + this.origin + '/')","url.startsWith('blob:')"],
    ['center','this.ready = false;',''],
    ['center',"this.close(this.visit);",""]
  ];
  for (const [key, marker, replacement] of mutations) {
    const start = key === 'connection' ? s[key].indexOf('async securityCenterAvailable(') : 0;
    const mutated = s[key].slice(0,start) + s[key].slice(start).replace(marker,replacement);
    assert.ok(mutated!==s[key],'missing mutation anchor: '+marker);
    const verify = key === 'center' ? verifySurface : verifyHealth;
    await assert.rejects(verify({...s,[key]:mutated}),assert.AssertionError,'missed: '+marker);
  }
  return mutations.length;
}
