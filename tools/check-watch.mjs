// node --experimental-strip-types tools/check-watch.mjs
import { buildArcFeedRows } from '../wearable/entry/src/main/ets/remote/WatchMarkdown.ts';
import { unconfirmed, voiceGesture, watchTime } from '../wearable/entry/src/main/ets/remote/WatchDelivery.ts';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerWatch } from '../hostcore/app/dshm-watch.cjs';
import { allConversations, orderedFolders, watchBrowseIndex, moveFolder, watchDropIndex, watchPreviewSlot } from '../wearable/entry/src/main/ets/remote/Folder.ts';

const home = mkdtempSync(join(tmpdir(), 'watch-'));
const token = 'test-only';
const originalFetch = globalThis.fetch;
try {
  writeFileSync(join(home, 'host-ready.json'), JSON.stringify({token}));
  let ask;
  let route, created, prompted, cancelled;
  const registry = {
    list: () => ['a', 'b'].map(id => ({ id, title: 'Folder ' + id, sessionIds: [id, 'archived'] })),
    archivedSessionIds: ['archived']
  };
  const llm = {
    listProviders: () => [{ id: 'test', name: 'Local', key: 'hidden' }],
    listModels: async () => [{ id: 'm', name: 'Model', token: 'hidden' }],
    resolveModelInfo: async (provider,id) => {
      assert.equal(provider,'test');
      assert.equal(id,'m');
      return { reasoning: { defaultEffort:'high', efforts:[{id:'high', name:'高'}] } };
    }
  };
  const sc = {
    async *follow(req, signal) {
      assert.equal(req.assistantStream, true);
      yield {type:'snapshot'};
      for (const [type,text] of [['text-delta','你'], ['reasoning-delta','hidden'], ['text-delta','好']]) {
        yield {type:'assistant-stream',frame:{type:'chunk',chunk:{type,text}}};
      }
      await new Promise(resolve => signal.addEventListener('abort',resolve));
    },
    projections: () => ({values:{modelSelection:{next:{provider:'test',model:'m',reasoningEffort:'high'}}}}),
    selectModel: ({ sessionId, provider, model, reasoningEffort }) => {
      assert.equal(reasoningEffort, 'high');
      assert.deepEqual([sessionId, provider, model], ['a', 'test', 'm']);
      return { selected: { provider, model, reasoningEffort } };
    },
    list: () => ({ items: ['a', 'b', 'c', 'archived'].map(id => ({sessionId: id, title: id})) }),
    create: args => { created = args; return {sessionId: 'new'}; },
    prompt: args => { prompted = args; return {accepted: true}; },
    cancel: args => { cancelled = args; },
    page: request => ({ records: request.throughSeq === -1 ? [] : [
      {event:{seq:1,type:'user/message',data:{content:[{type:'text',text:'hello'}]}}},
      {event:{seq:2,type:'assistant/message',data:{message:{content:[
        {type:'reasoning',text:'hidden'}, {type:'text',text:'world'}]}}}}
    ] })
  };
  registerWatch({ on: (name, hook) => { if(name === 'user-questions/request') ask = hook; }, webServer: {register: r => { route = r; }},
    get: name => name === 'sessionController' ? sc : name === 'llm' ? llm : registry }, home);
  async function call(action, fields = {}, status = 200, address = '127.0.0.1') {
    const req = Readable.from([Buffer.from(JSON.stringify({ action, ...fields }))]);
    req.socket = {remoteAddress: address};
    req.method = 'POST';
    req.headers = {host:'127.0.0.1:3120','content-type':'application/json','x-dshm-token':token};
    let response, code;
    await route.handler(req, {writeHead: n => { code = n; }, end: body => { response = JSON.parse(body); }});
    assert.equal(code, status, action);
    return response;
  }
  const catalog = await call('models', {id:'a'});
  assert.equal(catalog.reasoningEffort,'high');
  assert.deepEqual(catalog.models,
    [{provider:'test', model:'m', name:'Model', defaultEffort:'high', id:JSON.stringify(['test','m']), efforts:[{id:'high',name:'高'}]}]);
  assert.equal((await call('selectModel', {id:'a',provider:'test',model:'m',reasoningEffort:'high'})).text, 'm');
  await call('selectModel', {id:'a'}, 400);
  await call('list', {}, 403, '192.168.1.2');
  const {folders} = await call('list');
  assert.deepEqual(folders.map(f => f.sessions.map(s => s.id)), [['a'], ['b'], ['c']]);
  const all = allConversations([
    {name:'A',sessions:[{id:'a',updatedAt:3},{id:'b',updatedAt:1}]},
    {name:'B',sessions:[{id:'c',updatedAt:2,running:true}]},
    {name:'空',sessions:[]}
  ]);
  assert.deepEqual(all.sessions.map(s => [s.id,s.project]), [['a','A'],['c','B'],['b','A']]);
  assert.equal(all.sessions[1].running, true);
  const moved = moveFolder(folders, 'ws-a', 1);
  assert.deepEqual(moved.map(f => f.id), ['ws-b','ws-a','other']);
  assert.deepEqual(orderedFolders(folders, ['gone','ws-b']), moved);
  assert.equal(watchDropIndex(0,42,76,3),1);
  assert.equal(watchPreviewSlot(1,0,1),0);
  assert.equal((await call('create',{id:moved[0].id})).id, 'new');
  assert.deepEqual(created,{workspaceId:'b'});
  const firstSend = await call('send',{id:'new',text:'hello'});
  assert.equal(firstSend.requestId,prompted.requestId);
  assert.equal(prompted.sessionId,'new');
  assert.deepEqual((await call('page',{id:'new'})).items.map(i=>i.text),['hello','world']);
  const secondSend = await call('send',{id:'new',text:'hello'});
  assert.notEqual(firstSend.requestId,secondSend.requestId);
  const user = (seq, rpcId) => ({event:{seq,type:'user/message',time:1700000000000,
    data:{source:{kind:'user',rpcId},content:[{type:'text',text:'hello'}]}}});
  const originalPage = sc.page;
  sc.page = () => ({records:[
    {event:{seq:12,type:'turn/end'}},user(10,secondSend.requestId),user(2,firstSend.requestId),
    {event:{seq:9,type:'assistant/message',data:{message:{content:[{type:'text',text:'world'}]}}}},
    user(2,firstSend.requestId), {event:{seq:3,type:'turn/start'}}
  ]});
  const history = await call('page',{id:'new'});
  assert.deepEqual(history.items.map(x=>x.id),['2','9','10']);
  assert.equal(history.running,false);
  const pendingSends = [firstSend,secondSend].map(({requestId})=>({requestId,text:'hello',after:1}));
  assert.deepEqual(unconfirmed(pendingSends,[history.items[2]]),[pendingSends[0]]);
  assert.deepEqual(unconfirmed(pendingSends,history.items),[]);
  assert.match(watchTime(history.items[0].time),/ · [0-9]{2}:[0-9]{2}/);
  assert.equal(voiceGesture(1,1),'none');
  assert.equal(voiceGesture(0,50),'none');
  assert.equal(voiceGesture(38,42),'send');
  assert.equal(voiceGesture(-38,42),'cancel');
  const message = (seq,text) => ({event:{seq,type:'user/message',data:{content:[{type:'text',text}]}}});
  sc.page = () => ({records:[
    message(1,'问题<system-reminder>' + 'x'.repeat(4200) + '</system-reminder>正文'),
    message(2,'保留<system-reminder id="1">截断'),
    message(3,'Time sampled while preparing turn ...'),
    ...Array.from({length:14},(_,i)=>message(i+4,'<system-reminder>timezone</system-reminder>'))
  ]});
  assert.deepEqual((await call('page',{id:'new'})).items.map(x=>x.text),['问题正文','保留']);
  const long = '一二三四五六七八九十😀'.repeat(5);
  const rows = buildArcFeedRows('test','user',long,true,'我 · 08:00');
  assert.ok(rows.length > 1);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.equal(rows.map(r=>r.plainText).join(''),long);
  assert.ok(rows.every(r=>!/[\uD800-\uDFFF]/u.test(r.plainText)));
  assert.deepEqual(rows.filter(r=>r.timeText),[rows.at(-1)]);
  sc.page = originalPage;

  // Run the actual ArkTS reply handler against a local channel with no microphone or network.
  const pageSource = readFileSync(new URL('../wearable/entry/src/main/ets/pages/Index.ets', import.meta.url),'utf8');
  const methods = pageSource.slice(pageSource.indexOf('  private sendMessage('),pageSource.indexOf('  private async record('));
  const watch = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+methods+' }'), {
      Command: class {}, companion: {}, clearInterval() {}, clearTimeout() {}, setTimeout() { return 1; }
    });
  for (const direct of [false,true]) {
    let opened = false;
    Object.assign(watch,{action:'voice',direct,busy:true,connected:true,seq:3,seqCounter:3,sessionId:'new',
      pendingMessages:[],channel:{},renderFeed(){},chat:{ draftText:'原稿',closeComposer(){},
        set composerOpen(open){opened = open;} }});
    watch.receive(JSON.stringify({ok:true,seq:3,text:'语音'}));
    assert.equal(opened,!direct);
    if (direct) {
      const sent = JSON.parse(watch.channel.request);
      assert.equal(sent.action,'send');
      assert.equal(sent.text,'语音');
      assert.equal(watch.pendingMessages[0].text,'语音');
      watch.receive(JSON.stringify({ok:true,seq:sent.seq,requestId:firstSend.requestId}));
      assert.equal(watch.pendingMessages[0].requestId,firstSend.requestId);
      assert.equal(watch.chat.draftText,'原稿');
    } else {
      assert.equal(watch.chat.draftText,'原稿 语音');
      assert.equal(watch.channel.request,undefined);
    }
  }
  await call('stop',{id:'new'});
  assert.equal(cancelled.sessionId,'new');
  await call('voice',{audio:'AAA='},400);
  const cfg = {url:'https://example.invalid/v1/audio/transcriptions',key:'fake-test-key',model:'test'};
  await call('configure',{...cfg,url:'http://example.invalid'},400);
  assert.deepEqual(await call('configure',cfg), {ok:true,voice:true});
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = options;
    return {ok:true,json:async()=>({text:'转写'})};
  };
  assert.equal((await call('voice',{audio:'AAA='})).text,'转写');
  assert.equal(sent.body.get('file').size,46);
  assert.equal(sent.body.get('model'),cfg.model);
  assert.equal(sent.redirect,'error');
  const deepseek = 'https://api.deepseek.com/v1/tools/asr';
  const bailian = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
  for (const url of [deepseek, bailian]) {
    const model = url === deepseek ? 'DeepSeek ASR' : 'qwen-audio-3.1-asr-flash';
    await call('configure',{...cfg,url,model});
    globalThis.fetch = async (target, options) => {
      assert.equal(target,url);
      assert.equal(options.headers.Authorization, 'Bearer ' + cfg.key);
      assert.equal(options.redirect,'error');
      if (url === deepseek) {
        assert.deepEqual([...options.body.keys()],['file']);
        assert.equal(options.body.get('file').type,'audio/wav');
        return {ok:true,json:async()=>({text:'语音'})};
      }
      const request = JSON.parse(options.body);
      assert.equal(request.model,model);
      assert.equal(options.headers['X-DashScope-SSE'],'disable');
      assert.deepEqual(request.parameters,{format:'wav',sample_rate:'16000'});
      const audio = request.input.messages[0].content[0];
      assert.equal(audio.type,'input_audio');
      assert.match(audio.input_audio.data,/^data:audio\/wav;base64,UklGR/);
      return {ok:true,json:async()=>({output:{sentence:{text:'语音'}}})};
    };
    assert.equal((await call('voice',{audio:'AAA='})).text,'语音');
  }
  assert.ok(!JSON.stringify(await call('list')).includes(cfg.key));
  assert.deepEqual(await call('clear'),{ok:true,voice:false});
  const first = await call('follow',{id:'a', revision:-1});
  const questions = [{id:'q', question:'选一个', options:[{label:'甲'},{label:'乙'}]},
    {id:'more',question:'补充',multiSelect:true,options:[{label:'A'},{label:'B'}]}];
  const pending = ask({agent:{session:{id:'a'}}, questions}, () => new Promise(()=>{}));
  const live = await call('follow',{id:'a',revision:first.revision});
  assert.equal(live.stream, '你好');
  assert.deepEqual(live.questions,questions);
  const data = {id:'a',callId:live.callId,answers:[{id:'q',selected:['乙']},{id:'more',selected:['A','B'],custom:'说明'}]};
  await call('answer',{...data,id:'b'},400);
  await call('answer',{...data,answers:data.answers.slice(1)},400);
  assert.equal((await call('answer',data)).answered,true);
  assert.deepEqual(await pending,{answers:data.answers});
  await call('answer',data,400);
  assert.equal(await ask({agent:{session:{id:'a'}},questions:[{intent:{kind:'approval'}}]},()=>42),42);
  const manifest = JSON.parse(readFileSync(new URL('../wearable/entry/src/main/module.json5',import.meta.url)));
  // LAN sockets require INTERNET. Exercise the exact address guard in the app.
  assert.ok(manifest.module.requestPermissions.some(p => p.name.endsWith('.INTERNET')));
  // Hold the first transport write while the real phone follow loop reads newer snapshots.
  const dialog = readFileSync(new URL('../platform/src/main/ets/voice/WatchDialog.ets',import.meta.url),'utf8');
  const follow = dialog.slice(dialog.indexOf('  private follow(id:'),dialog.indexOf('  private busy:',dialog.indexOf('  private follow(id:')));
  const writes = [];
  const snapshots = [];
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const queue = [];
  let unblock;
  const held = new Promise(resolve => { unblock = resolve; });
  const phone = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+follow+' }'), {
      Command:class {revision=0;}, setTimeout(fn){queue.push(fn);},
      callHost:async cmd => ({revision:cmd.revision+1,stream:'字'.repeat(cmd.revision+1)})
    });
  Object.assign(phone,{approved:true,followGeneration:0,lan:{
    async send(raw){snapshots.push(JSON.parse(raw)); writes.push(JSON.parse(raw).revision); if(writes.length===1) await held;}
  }});
  phone.follow('s', true);
  await tick();
  for(let i=0;i<9;i++) {queue.shift()();await tick();}
  assert.deepEqual(writes,[1]);
  unblock();
  await tick();
  assert.equal(snapshots[1].prefix,1);
  assert.equal(snapshots[0].stream + snapshots[1].stream, '字'.repeat(10));
  assert.deepEqual(writes,[1,10]);
  phone.follow('');
  queue.shift()();
  await tick();
  assert.deepEqual(writes,[1,10]);
  // Use the actual watch reducer, including a missed update and a complete replacement.
  const reducer = pageSource.slice(pageSource.indexOf('  private applyPush('), pageSource.indexOf('  private back('));
  const watchView = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+reducer+' }'));
  Object.assign(watchView,{sessionId:'s',connected:true,chat:{},stream:'',renderFeed(){},schedule(){},
    refreshHistory(){this.refreshes=(this.refreshes||0)+1;}});
  for (const item of snapshots) watchView.applyPush({...item,id:'s'});
  assert.equal(watchView.stream,'字'.repeat(10));
  watchView.applyPush({id:'s',prefix:11,stream:'stale'});
  assert.equal(watchView.refreshes,1);
  watchView.applyPush({id:'s',stream:'new turn'});
  assert.equal(watchView.stream,'new turn');
  const forward = dialog.slice(dialog.indexOf('  private async forward('), dialog.indexOf('\n}',dialog.indexOf('  private async forward(')));
  let page;
  const historyHost = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+forward+' }'),{
      Reply:class {}, callHost:async()=>({ok:true,items:[{id:'5'},{id:'12'}]})
    });
  Object.assign(historyHost,{approved:true,follow(){},lan:{ready:true,async send(raw){page=JSON.parse(raw);}}});
  await historyHost.forward({action:'page',since:5});
  assert.deepEqual(page.items,[{id:'12'}]);
  await historyHost.forward({action:'page'});
  assert.equal(page.items.length,2);
  // Exercise the wearable cache itself across process restarts with fileIo backed by a temp directory.
  const io = await import('node:fs');
  const source = readFileSync(new URL('../wearable/entry/src/main/ets/remote/WatchCache.ets',import.meta.url),'utf8');
  const Cache = (await import('node:vm')).runInNewContext((await import('node:module')).stripTypeScriptTypes(
    source.replace(/^import .*$/gm,'').replace('export class','class')+'\nWatchCache'), {
    fs: { ...io, OpenMode:{CREATE:1,WRITE_ONLY:2,TRUNC:4}, accessSync:io.existsSync,
      readTextSync:path=>io.readFileSync(path,'utf8'), openSync:path=>({fd:io.openSync(path,'w')}),
      closeSync:file=>io.closeSync(file.fd), rmdirSync:path=>io.rmSync(path,{recursive:true}) }
  });
  const cache = new Cache(home);
  cache.saveDirectory(0,[{id:'a',name:'项目',sessions:[]}]);
  for(let i=0;i<25;i++) cache.merge(0,'session'+i,history.items);
  for(let i=0;i<50;i++) cache.merge(0,'s',[{id:String(i),title:'我',text:'问题'+i}]);
  cache.merge(0,'s',[{id:'2',title:'我',text:'校正'}]);
  cache.merge(1,'s',[{id:'2',title:'我',text:'其他主机'}]);
  const restart = new Cache(home);
  assert.equal(restart.directory(0)[0].name,'项目');
  assert.equal(restart.history(0,'session0').length,3);
  assert.equal(restart.history(0,'s').length,50);
  assert.equal(restart.history(0,'s')[2].text,'校正');
  restart.clear(0);
  assert.equal(restart.history(0,'s').length,0);
  assert.equal(restart.directory(0).length,0);
  assert.equal(restart.history(1,'s')[0].text,'其他主机');
  const orderSource = readFileSync(new URL('../wearable/entry/src/main/ets/pages/FolderOrder.ets',import.meta.url),'utf8');
  const pan = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+orderSource.slice(
      orderSource.indexOf('  private pan('),orderSource.indexOf('  private begin('))+' }'),
    {watchBrowseIndex,STEP:76,WatchHaptics:{tap(){}}});
  let exits=0, drops=0;
  Object.assign(pan,{center:1,from:-1,folders:[{},{}],cancelHold(){},snapCrown(){},done(){exits++;},
    finish(){drops++;},update(){}});
  pan.pan(90); pan.endPan(false,90);
  assert.equal(pan.center,0);
  assert.equal(exits,0);
  pan.pan(20); pan.endPan(false,20);
  pan.pan(90); pan.endPan(true);
  assert.equal(exits,0);
  pan.pan(90); pan.endPan(false,90);
  assert.equal(exits,1);
  pan.from=0; pan.pan(90); pan.endPan(false,90);
  assert.equal(drops,1);
  assert.equal(exits,1);
  {
    const link = readFileSync(new URL('../wearable/entry/src/main/ets/remote/WatchNear.ets', import.meta.url), 'utf8');
    assert.equal(link, readFileSync(new URL('../platform/src/main/ets/voice/WatchNear.ets', import.meta.url), 'utf8'));
    const packets = [];
    let dropAck = false, dropPart = false, output = '';
    const platform = { sdkApiVersion: 24 };
    const source = link.replace(/^import .*$/gm, '').replace('export const near', 'const near');
    const channel = (await import('node:vm')).runInNewContext(
      (await import('node:module')).stripTypeScriptTypes(source + '\nnear'), {
        deviceInfo: platform, clearTimeout, setTimeout: fn => fn(),
        advertising: {stopAdvertising(){ throw Object.assign(Error('Invalid advertising ID'), {code:36100099}); }},
        utf8Encode: s => new Uint8Array(Buffer.from(s)),
        dataTransfer: { writeData: async ({data}) => {
          const raw = Buffer.from(data).toString();
          const value = raw.slice(5);
          if (value.startsWith('!')) {
            if (dropAck) {dropAck = false; return;}
          } else {
            packets.push(raw);
            if (dropPart && value[13] === '1') {dropPart = false; return;}
          }
          channel.accept('peer','test',value);
        } }
      });
    assert.equal(await channel.find({}, 'test', '?nonce'), '');
    const reader = () => {};
    channel.on('old',reader);
    channel.adv = 1;
    channel.off('old',reader);
    assert.equal(channel.adv,-1);
    channel.on('test', (id, piece) => {output += piece;});
    channel.peers.set('peer', 96);
    const frame = 'x'.repeat(300) + '\n';
    await channel.send('peer', 'test', frame);
    assert.equal(output, frame);
    assert.ok(packets.every(p => p.startsWith('test:') && p.length <= 96));
    output = ''; packets.length = 0;
    platform.deviceType = 'wearable';
    channel.peers.set('peer', 32736);
    await channel.send('peer', 'test', frame);
    assert.deepEqual(packets.map(p => p.length), [128, 128, 105]);
    assert.equal(output, frame);
    dropAck = dropPart = true;
    output = '';
    const large = 'abcxyz'.repeat(6000);
    await channel.send('peer','test',large);
    assert.equal(output,large);
    assert.equal(channel.pending.size,0);
    await assert.rejects(channel.send('missing', 'test', frame));
  }
  const lan = readFileSync(new URL('../wearable/entry/src/main/ets/remote/WatchLan.ets', import.meta.url), 'utf8');
  const privateIp = (await import('node:vm')).runInNewContext(
    '(' + (await import('node:module')).stripTypeScriptTypes(lan.slice(lan.indexOf('function privateIp'), lan.indexOf('function wifiIp'))) + ')');
  for (const ip of ['192.168.43.1','10.0.0.5','172.31.1.9']) assert.equal(privateIp(ip), true);
  for (const ip of ['8.8.8.8','example.com','172.32.1.1','0.0.0.0','192.168.256.5','10.1.1.000','127.0.0.1']) assert.equal(privateIp(ip), false);
  assert.match(lan, /!privateIp\(address\)/);
  assert.match(lan, /!privateIp\(info.remoteInfo.address\)/);
  assert.equal(lan,readFileSync(new URL('../platform/src/main/ets/voice/WatchLan.ets', import.meta.url),'utf8'));
  // Saved private address succeeds without waiting for either discovery provider.
  const dialed = [];
  const dialSource = lan.slice(lan.indexOf('  private async dial('),lan.indexOf('  private attach('));
  const fast = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+dialSource+' }'),{
      near: {find: async () => {dialed.push('near'); return '';}}, privateIp, PORT:39665, base64UrlDecode:()=>new Uint8Array(32), randomBytes:n=>n,
      base64UrlEncode:String, companion:{find:()=>new Promise(()=>{})},
      socket:{constructTCPSocketInstance:()=>({async bind(){}, async connect(o){dialed.push(o.address.address);}})}
    });
  Object.assign(fast,{name:()=>'watch',resolveAddress:()=>new Promise(()=>{}),
    attach(){this.attached=true;},async send(raw){this.sent=raw;}});
  await fast.connect('192.168.43.8','test',0,{});
  assert.equal(fast.attached,true);
  assert.equal(fast.sent,fast.challenge);
  assert.equal(fast.ready,undefined);
  assert.equal(await fast.dial('8.8.8.8',0,650),undefined);
  await fast.connect('192.168.43.7','test',0,{},{},'局域网优先');
  await fast.connect('192.168.43.6','test',0,{},{},'星闪优先');
  assert.deepEqual(dialed,['192.168.43.8','192.168.43.7','near','192.168.43.6']);
  fast.resolveAddress = async address => address;
  dialed.length = 0;
  await assert.rejects(fast.connect('192.168.43.5','test',0,{},{},'仅星闪'), /NearLink unavailable/);
  assert.deepEqual(dialed,['near']);
  await fast.connect('192.168.43.5','test',0,{},{},'仅局域网');
  await assert.rejects(fast.connect('8.8.8.8','test',0,{},{},'仅局域网'), /Private LAN unavailable/);
  assert.deepEqual(dialed,['near','192.168.43.5']);
  // Automatic return must leave a working LAN connection alone during a reply.
  const upgrade = dialog.slice(dialog.indexOf('  private scheduleUpgrade'), dialog.indexOf('  private streamActive:'));
  const tasks = [];
  const probe = (await import('node:vm')).runInNewContext(
    (await import('node:module')).stripTypeScriptTypes('new class { '+upgrade+' }'),{
      NEAR_FIRST:'星闪优先', clearTimeout(){}, setTimeout(fn,ms){ tasks.push([fn,ms]); }
    });
  let probes=0, switches=0;
  Object.assign(probe,{mode:'星闪优先', transport:'局域网', approved:true, context:{}, remembered:'key',
    streamActive:true, idleSince:0, lan:{async probeNear(){return ++probes>1;}}, stop(){}, retry(){switches++;}});
  probe.scheduleUpgrade();
  await tasks.shift()[0]();
  assert.equal(probes,0);
  probe.streamActive=false;
  await tasks.shift()[0]();
  assert.equal(switches,0);
  assert.equal(tasks[0][1],90000);
  await tasks.shift()[0]();
  assert.equal(switches,1);
  console.log('Watch: cache persistence and host isolation, model selection, LAN bounds, folder grouping, reorder, session control, local isolation and mock ASR passed');
} finally {
  globalThis.fetch = originalFetch;
  rmSync(home, {recursive:true, force:true});
}
