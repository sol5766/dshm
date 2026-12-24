// Local in-memory contract tests. Use the production Connection and stream methods, with no real files or RCP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const origin = 'http://127.0.0.1:41234';
const launch = origin + '/?token=fixture';
const selected = 'file://docs/synthetic.zip';
const workspace = 'fixture + 测试';
const metadata = { locale: 'zh-CN', version: '1', timezoneOffsetSeconds: 28800 };
const headers = { 'content-type': 'application/x-ndjson; charset=utf-8' };
const lines = ['{"type":"progress","done":1,"total":1}', '{"type":"outcome","title":"测试"}'];
const encode = s => new TextEncoder().encode(s).buffer;
const tick = () => new Promise(done => setImmediate(done));

function block(source, name, end = '\n  }') {
  const a = source.indexOf(name), b = source.indexOf(end, a + name.length);
  assert.ok(a >= 0 && b > a, name);
  return source.slice(a, b + end.length);
}

function runtime(s) {
  const io = { opens: 0, closes: 0, reads: 0, size: 5, mtime: 1, name: 'fixture.zip', position: 0,
    attempts: [], cancelled: [], sessionsClosed: 0, lines: [], progress: [] };
  const fs = {
    OpenMode: { READ_ONLY: 7 },
    async open(uri, mode) {
      assert.equal(uri, selected);
      assert.equal(mode, 7);
      io.opens++;
      return {fd: 85, name: io.name};
    },
    async stat(fd) {
      assert.equal(fd,85);
      return {size:io.size, mtime:io.mtime, isFile:()=>!io.directory};
    },
    async read(fd, buffer, {length}) {
      assert.equal(fd,85);
      assert.ok(buffer.byteLength >= length);
      io.reads++;
      if (io.wait) await io.wait;
      if (io.short) return 0;
      const payload = new Uint8Array(buffer);
      for (let i=0;i<length;i++) payload[i]=++io.position;
      return length;
    },
    async close(file) { assert.equal(file.fd,85);io.closes++; }
  };
  const rcp = {
    Request: class {
      constructor(url, method, headers, content, cookies, range, config) {
        Object.assign(this,{url,method,headers,content,config});
      }
    },
    UploadFromStream: class { constructor(stream) { this.stream = stream; } },
    createSession: () => ({
      fetch(req) {
        io.attempts.push(req);
        io.events = req.config.tracing.httpEventsHandler;
        return io.respond(req,io.events);
      },
      cancel(req) { io.cancelled.push(req); },
      close() { io.sessionsClosed++; }
    })
  };
  const methods = ['hasSession(): boolean {','isSameAuthenticatedTarget(input:', 'getAuthenticatedReadGeneration():',
    'private invalidateAuthenticatedReads():', 'private chatImportBinding(', 'importChatArchive(', 'importChatAccount(']
    .map(key=>block(s.connection, '\n  '+key));
  const code = [s.json,s.address,s.rpc.slice(s.rpc.indexOf('export class RemoteFailure')),
    block(s.types,'export enum ConnectionState','\n}'),block(s.types,'export class RpcCancellation','\n}'),
    s.file,s.stream,'class Connection {',...methods,'}\n;({Connection,parseTarget,RpcCancellation,openChatImportFile})']
    .join('\n').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
  const { Connection,parseTarget,RpcCancellation,openChatImportFile } = runInNewContext(
    stripTypeScriptTypes(code,{mode:'transform'}),{fs,rcp,util:{ TextDecoder:{create:(name,opts)=>{
      const decoder = new TextDecoder(name,opts);
      return { decodeToString: bytes=>decoder.decode(bytes) };
    }}}});
  const { address, token } = parseTarget(launch);
  const client = Object.assign(new Connection(),{ address,config:{},pendingToken:token,state:'connected',
    jar:{headerFor:authority=>authority===address.authority?'fixture-credential':undefined},
    auth:{hasCookie:()=>true},authenticatedReadsReady:true,authenticatedReadGeneration:new RpcCancellation()});
  const cancel = new RpcCancellation();
  const line = value => { io.lines.push(value);return !io.reject; };
  const archive = (reader,bytes=5) => client.importChatArchive(launch,workspace,reader,bytes,cancel,n=>io.progress.push(n),line);
  const account = (id=workspace,meta=metadata) => client.importChatAccount(launch,id,meta,cancel,line);
  return {io,client,cancel,archive,account,open:(max=5)=>openChatImportFile(selected,max)};
}

async function fileCases(s) {
  for(const kind of ['oversize','empty','directory','changed','changedAtEnd','short','label','closing']) {
    const {io,open}=runtime(s);
    if(kind==='directory')io.directory=true;
    if(kind==='empty')io.size=0;
    if(kind==='label')io.name='dir/unsafe.zip';
    const file=await open(kind==='oversize'?4:5);
    if(['oversize','empty','directory'].includes(kind)){
      assert.equal(file,undefined,kind);
      assert.equal(io.reads,0);
      assert.equal(io.closes,1);
      continue;
    }
    if(kind==='label') assert.equal(file.name,'');
    else if(kind==='closing'){
      let finish;
      io.wait=new Promise(resolve=>{finish=resolve;});
      const read=file.read(new ArrayBuffer(3));
      await tick();
      const closed=file.close();
      await tick();
      assert.equal(io.closes,0,'fd closed during read');
      finish();await read;await closed;
    } else if(kind==='changedAtEnd'){
      assert.equal(await file.read(new ArrayBuffer(3)),3);
      io.size=4;
      await assert.rejects(file.read(new ArrayBuffer(2)));
    } else {
      if(kind==='changed')io.mtime++;
      if(kind==='short')io.short=true;
      await assert.rejects(file.read(new ArrayBuffer(5)));
      assert.equal(file.finished,false);
    }
    await file.close();await file.close();
    assert.equal(io.closes,1);
    await assert.rejects(file.read(new ArrayBuffer(1)));
  }
}

async function transferCases(s) {
  for(const route of ['archive','account']){
    const {io,archive,account,open}=runtime(s);
    const file=route==='archive'?await open():undefined;
    const body=[];
    io.respond=async (req,events)=>{
      if(file){
        const block=new ArrayBuffer(3);
        for(let i=0;i<4;i++){
          const n=await req.content.stream.read(block);
          if(n===0)break;
          body.push(...new Uint8Array(block,0,n));
        }
        for(const n of [1,1,0,5,9])events.onUploadProgress(5,n);
        events.onStatusCodeReceive(200);
        events.onHeaderReceive(headers);
      }
      for(const byte of new Uint8Array(encode(lines.join('\n')+'\n')))events.onDataReceive(Uint8Array.of(byte).buffer);
      io.early=io.lines.length;
      return {statusCode:200,headers};
    };
    const result=file?await archive(file):await account(workspace,{...metadata,extra:'not-for-wire'});
    assert.equal(result.ok,true,route);
    assert.deepEqual(io.lines,lines);
    assert.equal(io.early,file?2:0,'wait for a successful NDJSON response');
    assert.equal(io.attempts.length,1);
    assert.equal(io.sessionsClosed,1);
    const [req]=io.attempts;
    assert.equal(req.method,'POST');
    assert.equal(req.config.transfer.autoRedirect,false);
    assert.equal(req.headers.cookie,'fixture-credential');
    assert.equal(req.headers.accept,'application/x-ndjson');
    const expected=origin+'/api/deepseek-chat-import/'+route;
    if(file){
      assert.equal(req.url,expected+'?workspaceId='+encodeURIComponent(workspace));
      assert.equal(req.headers['content-type'],'application/octet-stream');
      assert.equal(req.headers['content-length'],'5');
      assert.deepEqual(body,[1,2,3,4,5]);
      assert.deepEqual(io.progress,[1,5]);
      assert.ok(file.finished);
      assert.equal(io.opens,1);
      assert.equal(io.reads,2);
      await file.close();
    } else {
      assert.equal(req.url,expected);
      assert.equal(req.headers['content-type'],'application/json');
      assert.deepEqual(JSON.parse(req.content),{workspaceId:workspace,client:metadata});
    }
    io.events.onDataReceive(encode('late\n'));
    io.events.onUploadProgress(5,4);
    assert.deepEqual(io.lines,lines);
  }
  for (const kind of ['cancelled','invalidBinding','wrongToken','noCookie','invalidId','badMetadata','emptyArchive',
    '401','redirect','exception','badType','truncated','invalidUtf8','lineLimit','reject','changedAddress','lostCookie']) {
    const {io,cancel,client,account,archive}=runtime(s);
    if(kind==='cancelled')cancel.cancel();
    if(kind==='invalidBinding')client.authenticatedReadsReady=false;
    if(kind==='wrongToken')client.pendingToken='other';
    if(kind==='noCookie')client.jar.headerFor=()=>undefined;
    if(kind==='reject')io.reject=true;
    io.respond=async(req,events)=>{
      if(kind==='exception')throw Error('private-marker');
      if(kind==='changedAddress') client.address={...client.address};
      if(kind==='lostCookie') client.jar.headerFor=()=>undefined;
      const statusCode=kind==='401'?401:kind==='redirect'?302:200;
      const type=kind==='badType'?{'content-type':'text/html'}:headers;
      events.onStatusCodeReceive(statusCode);
      events.onHeaderReceive(type);
      if(kind==='truncated')events.onDataReceive(encode('complete\nincomplete'));
      else if(kind==='invalidUtf8')events.onDataReceive(Uint8Array.of(255,10).buffer);
      else if(kind==='lineLimit')events.onDataReceive(new ArrayBuffer(8*1024*1024+1));
      else events.onDataReceive(encode('private-marker\nignored\n'));
      return {statusCode,headers:type};
    };
    const result=kind==='emptyArchive'?await archive({read:async()=>0},0):
      await account(kind==='invalidId'?'':workspace,kind==='badMetadata'?{...metadata,locale:'bad\nlocale'}:metadata);
    assert.equal(result.ok,false,kind);
    const skip=['cancelled','invalidBinding','wrongToken','noCookie','invalidId','badMetadata','emptyArchive'].includes(kind);
    assert.equal(io.attempts.length,skip?0:1,kind);
    if(kind==='401'||kind==='redirect')assert.equal(result.error.httpStatus,kind==='401'?401:302);
    assert.doesNotMatch(JSON.stringify(result),/private-marker|fixture-credential|token=|workspaceId=/);
    assert.equal(io.lines.length,(kind==='reject'||kind==='truncated')?1:0,kind);
  }
  for(const kind of ['invalidCode','noLines','extraLf','reverseStatus','cancelLine','unsupportedMedia']) {
    const {io,account,cancel}=runtime(s);
    io.respond=async(req,events)=>{
      const statusCode=kind==='invalidCode'?500:200;
      const media=kind==='unsupportedMedia'?{'content-type':'text/plain'}:headers;
      events.onDataReceive(encode(lines[0]+'\n'));
      const before=io.lines.length;
      if(kind==='reverseStatus')events.onHeaderReceive(media);
      events.onStatusCodeReceive(statusCode);
      if(kind!=='reverseStatus')events.onHeaderReceive(media);
      io.preStatus=before;
      if(kind==='cancelLine')cancel.cancel();
      events.onDataReceive(encode((kind==='extraLf'?'\n':'')+lines[1]+'\n'));
      return {statusCode,headers:media};
    };
    if(kind==='noLines')io.respond=async()=>({statusCode:200,headers});
    const result=await account();
    assert.equal(result.ok,kind==='reverseStatus',kind);
    if(kind!=='noLines')assert.equal(io.preStatus,0);
    if(kind==='reverseStatus')assert.deepEqual(io.lines,lines);
    else assert.deepEqual(io.lines,[]);
  }
  for(const kind of ['cancel','generation','cookie']) {
    const {io,archive,cancel,client}=runtime(s);
    let finish,finishRead;
    io.respond=()=>new Promise(resolve=>{finish=resolve;});
    const pending=archive({read:()=>new Promise(resolve=>{finishRead=resolve;})});
    const req=io.attempts[0];
    const inFlight=req.content.stream.read(new ArrayBuffer(5));
    if(kind==='cancel')cancel.cancel();
    if(kind==='generation'){client.invalidateAuthenticatedReads();client.authenticatedReadsReady=true;}
    if(kind==='cookie')client.jar.headerFor=()=> 'new-credential';
    finishRead(5);
    await assert.rejects(inFlight);
    io.events.onUploadProgress(5,2);
    io.events.onStatusCodeReceive(200);io.events.onHeaderReceive(headers);
    io.events.onDataReceive(encode('late\n'));
    finish({statusCode:200,headers});
    assert.equal((await pending).ok,false);
    assert.deepEqual(io.progress,[]);
    assert.deepEqual(io.lines,[]);
    if(kind!=='cookie')assert.equal(io.cancelled[0],req);
    assert.equal(io.sessionsClosed,1);
  }
}

async function verifyBounds(s){
  // Run the same receiver with small buffers so each boundary can be exercised in normal CI.
  const stream=s.stream.replace('8 * 1024 * 1024;', '10;').replace('16 * 1024 * 1024;', '28;').replace('32768;', '3;');
  for(const [input,ok] of [['0123456789\n',true],['0123456789x\n',false],['a\nb\nc\n',true],
    ['a\nb\nc\nd\n',false],['0123456789\n0123456789\n01234\n',true],['0123456789\n0123456789\n012345\n',false]]){
    const {io,account}=runtime({...s,stream});
    io.respond=async(_req,events)=>{
      events.onDataReceive(encode(input));
      return {headers,statusCode:200};
    };
    const result=await account();
    assert.equal(result.ok,ok,'line or aggregate byte budget');
    if(!ok)assert.deepEqual(io.lines,[]);
  }
}

export async function checkChatImportTransport(root,selfTest) {
  const read = f=>readFileSync(join(root,'connection/src/main/ets/protocol',f+'.ets'),'utf8').replaceAll('\r\n','\n');
  const s = {stream:read('DeepSeekChatImport'),file:read('DeepSeekChatImportFile'),connection:read('Connection'),
    json:read('JsonValue'),address:read('HostAddress'),types:read('Types'),rpc:read('RpcTypes')};
  assert.doesNotMatch(s.stream+s.file,/\b(?:console|hilog)\.|\.rebind\(|\.retry\(/);
  await fileCases(s);
  await transferCases(s);
  await verifyBounds(s);
  if(!selfTest)return 0;
  const cases=[
    ['file','info.size <= maxBytes','true'],
    ['file','latest.mtime !== this.modified','false'],
    ['file','try { await this.pending; }','try { await Promise.resolve(); }'],
    ['stream','if (this.total > MAX_ANSWER_BYTES)', 'if (false)'],
    ['stream','++this.count > MAX_LINES','++this.count > MAX_LINES + 1'],
    ['stream','size > MAX_LINE_BYTES','size > MAX_LINE_BYTES + 1'],
    ['file','if (this.consumed + count === this.bytes) { await this.verify(); }',''],
    ['stream','autoRedirect: false','autoRedirect: true'],
    ['stream','encodeURIComponent(workspaceId)','workspaceId'],
    ['stream',"'/api/deepseek-chat-import/account'","'/api/deepseek-chat-import/other'"],
    ['stream','client: {\n        version: client.version, locale: client.locale, timezoneOffsetSeconds: client.timezoneOffsetSeconds\n      }','client: client'],
    ['stream','|| !validMetadata(client)','|| false'],
    ['stream','if (status !== 200 || !verifiedType)','if (false)'],
    ['stream','this.used === 0;','true;'],
    ['stream','{ fatal: true }','{ fatal: false }'],
    ['stream','if (!lines.take(chunk, receive))','if (!lines.take(chunk, () => true))'],
    ['stream','owner.generation.watch(stop)','owner.generation.watch(() => {})'],
    ['stream','owner.cancel.watch(stop)','owner.cancel.watch(() => {})'],
    ['connection','this.address === address && this.getAuthenticatedReadGeneration() === generation','this.getAuthenticatedReadGeneration() === generation'],
    ['connection','this.jar.headerFor(address.authority) === cookie','true']
  ];
  for(const [key,from,to] of cases){
    const start=key==='connection'?s.connection.indexOf('private chatImportBinding('):0;
    const after=s[key].slice(0,start)+s[key].slice(start).replace(from,to);
    assert.ok(after!==s[key],'mutation anchor: '+from);
    const run=from.includes('MAX_') ? verifyBounds : key==='file' ? fileCases : transferCases;
    await assert.rejects(run({...s,[key]:after}),assert.AssertionError,'missed mutation: '+from);
  }
  return cases.length;
}
