// node --experimental-strip-types tools/check-watch.mjs
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerWatch } from '../hostcore/app/dshm-watch.cjs';
import { orderedFolders, moveFolder, watchDropIndex, watchPreviewSlot } from '../wearable/entry/src/main/ets/remote/Folder.ts';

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
  const moved = moveFolder(folders, 'ws-a', 1);
  assert.deepEqual(moved.map(f => f.id), ['ws-b','ws-a','other']);
  assert.deepEqual(orderedFolders(folders, ['gone','ws-b']), moved);
  assert.equal(watchDropIndex(0,42,76,3),1);
  assert.equal(watchPreviewSlot(1,0,1),0);
  assert.equal((await call('create',{id:moved[0].id})).id, 'new');
  assert.deepEqual(created,{workspaceId:'b'});
  await call('send',{id:'new',text:'hello'});
  assert.equal(prompted.sessionId,'new');
  assert.deepEqual((await call('page',{id:'new'})).items.map(i=>i.text),['hello','world']);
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
  const lan = readFileSync(new URL('../wearable/entry/src/main/ets/remote/WatchLan.ets', import.meta.url), 'utf8');
  const privateIp = (await import('node:vm')).runInNewContext(
    '(' + (await import('node:module')).stripTypeScriptTypes(lan.slice(lan.indexOf('function privateIp'), lan.indexOf('function wifiIp'))) + ')');
  for (const ip of ['192.168.43.1','10.0.0.5','172.31.1.9']) assert.equal(privateIp(ip), true);
  for (const ip of ['8.8.8.8','example.com','172.32.1.1','0.0.0.0','192.168.256.5','10.1.1.000','127.0.0.1']) assert.equal(privateIp(ip), false);
  assert.match(lan, /!privateIp\(address\)/);
  assert.match(lan, /!privateIp\(info.remoteInfo.address\)/);
  console.log('Watch: model selection, LAN bounds, folder grouping, reorder, session control, local isolation and mock ASR passed');
} finally {
  globalThis.fetch = originalFetch;
  rmSync(home, {recursive:true, force:true});
}
