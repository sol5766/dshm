import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

function part(src, start, end = '\n}') {
  const a = src.indexOf(start), b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return src.slice(a, b + end.length);
}

export function checkSidebarLocalSearch(root, selfTest = false, overrides = {}) {
  const read = file => overrides[file] ?? readFileSync(join(root, file), 'utf8').replaceAll('\r\n','\n');
  const desk = 'entry/src/main/ets/desktop/';
  const ws = read('entry/src/main/ets/pages/DesktopWorkspace.ets');
  const model = read(desk + 'DesktopWorkspaceSearchModel.ets');
  const list = read('appstate/src/main/ets/model/SessionList.ets');
  const columns = read('dshcompat/src/main/ets/Aliases.ets');
  const title = read('dshcompat/src/main/ets/RemoteEvents.ets');
  const common = [
    read('connection/src/main/ets/protocol/JsonValue.ets'), 'const desktopSecretRanges = (() => {',read(desk + 'DesktopSecretMask.ets'),'return desktopSecretRanges; })();',
    part(columns, 'export const FIELD_ALIASES:', '\n};'),
    part(title,'export const PROJECTION_TITLE:', ';'),part(title,'export function titleFromProjections('),list
  ].join('\n');
  assert.equal((ws.match(/desktopSidebarSessionLabel\(this\.sidebarLiveSession\(session\)\)/g) ?? []).length,3);
  for (const preserved of ['this.selectedTitle = this.sessionLabel(session);',
    'this.archiveSession(session.id, this.accessibilityLabel(this.sessionLabel(session)))',
    'JSON.stringify(this.accessibilityLabel(this.sessionLabel(session)))']) assert.ok(ws.includes(preserved),preserved);
  assert.ok(read(desk+'DesktopWorkspaceSearch.ets').includes("Text(this.row.title || $r('app.string.desktop_sidebar_session_untitled'))"));
  function replay(text) {
    const code = [common, text.slice(0,text.indexOf('export class DesktopWorkspaceSearchRequest')),
      'class Pane {',part(ws,'private eligibleSidebarSessions(', '\n  }'),part(ws,'private sessionLabel(', '\n  }'),'}',
      '({ projectSessionList, desktopSidebarSessionLabel, DesktopWorkspaceSearchIndex, Pane })'].join('\n')
      .replace(/^import .*$/gm,'').replace(/^export /gm,'');
    const ctx=runInNewContext(stripTypeScriptTypes(code, { mode:'transform' }),{
      DesktopArchiveFilter:{ ONLY:'only', ALL:'all' }, $r:name=>name
    });
    const rows = [
      { id:'a', blank:true },{ id:'z', blank:true },{ id:'b' },
      { id:'c', projections:{values:{title:'   Welcome   '}} },
      { id:'s', origin:'side', title:'Desktop' },{ id:'u', origin:'subagent', title:'Desktop' }
    ].map(item=>({cwd:'/synthetic/Desktop', ...item}));
    const { items } = ctx.projectSessionList(rows);
    assert.equal(items.length, rows.length);
    const [blank,,untitled,named] = items;
    const pane=new ctx.Pane();
    pane.sessionId='a';
    assert.equal(pane.sessionLabel(blank),'Desktop','window fallback');
    assert.equal(ctx.desktopSidebarSessionLabel(blank),'app.string.desktop_sidebar_new_session_label','blank title');
    assert.equal(ctx.desktopSidebarSessionLabel(untitled),'app.string.desktop_sidebar_session_untitled','untitled');
    assert.equal(ctx.desktopSidebarSessionLabel(named),'Welcome','stored title');
    for (const raw of ['', {}, undefined]) assert.equal(ctx.desktopSidebarSessionLabel({ ...named, raw, title:'Seed' }),'Seed','seed title');
    assert.deepEqual(Array.from(pane.eligibleSidebarSessions(items), row=>row.id), ['a','b','c'],'browse rows');
    const query=(sessions, workspace, filter='default')=>{
      const groups=workspace?[{id:'g', title:workspace, sessions}]:[];
      const index=new ctx.DesktopWorkspaceSearchIndex(sessions,groups,['c'],filter);
      return Array.from(index.results('de').items,row=>[row.id,row.title]);
    };
    assert.deepEqual(query([blank],'Desktop'), [],'blank omitted');
    assert.deepEqual(query(items,'Desktop'), [['b','']],'default results');
    assert.deepEqual(query(items,'Desktop','only'), [['c','Welcome']],'archived');
    assert.deepEqual(query(items,'Desktop','all'), [['b',''],['c','Welcome']],'all');
    assert.deepEqual(query(items,'Project','all'), [],'cwd must not become title');
    assert.deepEqual(query(items,''), [['b','']],'ungrouped cwd label');
  }
  replay(model);
  if (selfTest) for (const [from,to] of [
    ['if (session.blank)', 'if (false)'], [" && origin !== 'side'", ''],
    ['maskSecrets(sidebarStoredTitle(session))', 'maskSecrets(session.title)'],
    ['session.blank || !desktopSidebarTopLevel(session)', '!desktopSidebarTopLevel(session)']
  ]) assert.throws(()=>replay(model.replace(from,to)), assert.AssertionError, from);
}

// No connection, queries or document data are read here. Simulate just the Host result and the clock.
export async function checkSidebarSearchRequest(root, selfTest) {
  const read = file => readFileSync(join(root,file),'utf8').replaceAll('\r\n','\n');
  const desk = 'entry/src/main/ets/desktop/';
  const pane = read(desk+'DesktopWorkspaceSearch.ets');
  const src = [
    part(read('dshcompat/src/main/ets/Aliases.ets'), 'export function sessionSearchIndexDisabled('),
    part(read('connection/src/main/ets/protocol/Types.ets'), 'export class RpcCancellation'),
    read('connection/src/main/ets/protocol/JsonValue.ets'),
    'const desktopSecretRanges = (() => {', read(desk+'DesktopSecretMask.ets'), 'return desktopSecretRanges; })();',
    read(desk+'DesktopWorkspaceSearchModel.ets'),
    'class Pane { request = new DesktopWorkspaceSearchRequest();',
    part(pane, 'private queryChanged(', '\n  }'), '} new Pane()'
  ].join('\n').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const disabled = {code:'gateway/internal',message:'session search failed: SessionQueryError: session search is disabled: this deployment configures the session-query index with openAt "never"'};
  async function run(text) {
    const timers = new Map(), calls = [];
    let n = 0;
    const page = runInNewContext(stripTypeScriptTypes(text), {
      setTimeout(fn, ms) { assert.equal(ms, 250); timers.set(++n,fn); return n; },
      clearTimeout(id) { timers.delete(id); }
    });
    const change = query => { page.query = query; page.queryChanged(); };
    const start = query => {
      change(query);
      assert.equal(timers.size,1);
      const fn = timers.get(n); timers.clear(); fn();
      const last = calls.at(-1);
      assert.equal(last.name,'session/search');
      assert.equal(last.sensitive,true);
      assert.equal(last.query,query);
      return last;
    };
    const settle = async (call, value) => { call.complete(value); await new Promise(resolve=>setImmediate(resolve)); };
    Object.assign(page, {active:true, queryRevision:0, refreshResults(){}, host: {
      call: (name,{query},ms,limit,sensitive,cancel) =>
        new Promise(complete => calls.push({name,query,sensitive,cancel,complete}))
    }});
    change('d');
    await settle(start('de'),{ok:false,error:disabled});
    assert.equal(page.failed,false,'intentional opt-out');
    assert.equal(page.remotePage.items.length,0);
    for (const error of [{...disabled,code:'auth/unauthorized'}, {...disabled,message:'storage unavailable'}]) {
      await settle(start(error.message),{ok:false,error});
      assert.equal(page.failed,true,'real failure');
    }
    const old = start('old');
    const next = start('new');
    assert.ok(old.cancel?.cancelled,'replace in-flight request');
    await settle(old,{ok:false,error:{}});
    assert.ok(page.pending,'stale failure cannot overwrite');
    await settle(next,{ok:true,value:{items:[{sessionId:'s',snippet:'safe content'}],hasMore:true}});
    assert.equal(page.remotePage.items[0].sessionId,'s');
    assert.equal(page.remotePage.hasMore,true);
    const pending = start('pending');
    change('');
    assert.ok(pending.cancel.cancelled);
    await settle(pending,{ok:true,value:{items:[],hasMore:false}});
    assert.equal(page.remotePage,undefined,'closed search');
  }
  await run(src);
  if (selfTest) for (const [needle, mutation, reason] of [
    ["code === 'gateway/internal' &&", 'true &&', /real failure/],
    ['if (result.error && sessionSearchIndexDisabled', 'if (false && sessionSearchIndexDisabled', /intentional opt-out/],
    ['this.cancellation?.cancel();', '', /replace in-flight/],
    ['if (generation !== this.generation) { return; }\n    this.cancellation = undefined;', '', /stale failure/]
  ]) {
    assert.ok(src.includes(needle),needle);
    await assert.rejects(run(src.replace(needle,mutation)),reason);
  }
}
