'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createReadStream } = require('node:fs');

const ROUTE = '/dshm-office/content';
const VIEW_ROUTE = '/dshm-office/view';
// Only the authenticated view handler knows whether a poll delivered real work.
// The marker is private to this process and disappears with the response.
const quietViewPolls = new WeakSet();
function isQuietViewPoll(response) {
  return response.statusCode === 200 && quietViewPolls.has(response);
}

const TOOL_ROUTE = '/dshm-office/tool';
const EXTENSIONS = new Set(['.docx', '.xlsx', '.pptx']);
const MAX_BODY = 128 * 1024;
const MAX_OUTPUT = 240 * 1024;
const MAX_FILE_SIZE = 64 * 1024 * 1024;
const MAX_CHANGES = 40;
const MAX_CHANGE_CHARS = 8192;
const TIMEOUT_MS = 120000;
const PYTHON_CODE = String.raw`import os,sys
cwd=os.path.realpath(os.getcwd())
sys.path[:]=[p for p in sys.path if p and os.path.realpath(p) != cwd]
import json,hashlib,tempfile,zipfile,uuid

def fail(code,message):
    print(json.dumps({'ok':False,'code':code,'error':message},ensure_ascii=False))
    raise SystemExit(0)

def inside(root,target):
    try: return os.path.commonpath([root,target])==root
    except ValueError: return False

def digest(filename):
    value=hashlib.sha256()
    with open(filename,'rb') as source:
        for block in iter(lambda:source.read(1024*1024),b''):
            value.update(block)
    return value.hexdigest()

def put_text(paragraph,value):
    runs=paragraph.runs
    if runs:
        runs[0].text=value
        for run in runs[1:]:
            run.text=''
    else:
        paragraph.add_run(value)

def collect_document(filename,extension):
    entries=[]
    if extension=='.docx':
        from docx import Document
        document=Document(filename)
        for index,paragraph in enumerate(document.paragraphs):
            if paragraph.text:
                entries.append({'id':'docx:p:'+str(index),'label':'Paragraph '+str(index+1),'value':paragraph.text,'readOnly':False,'kind':'docx:p','key':(index,),'set':lambda value,p=paragraph:put_text(p,value)})
        for table_index,table in enumerate(document.tables):
            seen_cells=set()
            next_cell=0
            for row_index,row in enumerate(table.rows):
                for cell in row.cells:
                    cell_key=cell._tc
                    if cell_key in seen_cells:
                        continue
                    seen_cells.add(cell_key)
                    cell_index=next_cell
                    next_cell+=1
                    for paragraph_index,paragraph in enumerate(cell.paragraphs):
                        if paragraph.text:
                            item_id='docx:t:'+str(table_index)+':'+str(cell_index)+':'+str(paragraph_index)
                            label='Table '+str(table_index+1)+' cell '+str(cell_index+1)+' paragraph '+str(paragraph_index+1)
                            entries.append({'id':item_id,'label':label,'value':paragraph.text,'readOnly':False,'kind':'docx:t','key':(table_index,cell_index,paragraph_index),'set':lambda value,p=paragraph:put_text(p,value)})
        return document,entries,str(len(document.paragraphs))+' paragraphs, '+str(len(document.tables))+' tables'
    if extension=='.pptx':
        from pptx import Presentation
        document=Presentation(filename)
        for slide_index,slide in enumerate(document.slides):
            for shape_index,shape in enumerate(slide.shapes):
                if getattr(shape,'has_text_frame',False):
                    for paragraph_index,paragraph in enumerate(shape.text_frame.paragraphs):
                        if paragraph.text:
                            item_id='pptx:p:'+str(slide.slide_id)+':'+str(shape.shape_id)+':'+str(paragraph_index)
                            label='Slide '+str(slide_index+1)+' shape '+str(shape.shape_id)+' paragraph '+str(paragraph_index+1)
                            entries.append({'id':item_id,'label':label,'value':paragraph.text,'readOnly':False,'kind':'pptx:p','key':(slide.slide_id,shape.shape_id,paragraph_index),'set':lambda value,p=paragraph:put_text(p,value)})
                if getattr(shape,'has_table',False):
                    seen_cells=set()
                    next_cell=0
                    for row in shape.table.rows:
                        for cell in row.cells:
                            if cell._tc in seen_cells:
                                continue
                            seen_cells.add(cell._tc)
                            cell_index=next_cell
                            next_cell+=1
                            for paragraph_index,paragraph in enumerate(cell.text_frame.paragraphs):
                                if paragraph.text:
                                    item_id='pptx:t:'+str(slide.slide_id)+':'+str(shape.shape_id)+':'+str(cell_index)+':'+str(paragraph_index)
                                    label='Slide '+str(slide_index+1)+' table '+str(cell_index+1)+' paragraph '+str(paragraph_index+1)
                                    entries.append({'id':item_id,'label':label,'value':paragraph.text,'readOnly':False,'kind':'pptx:t','key':(slide.slide_id,shape.shape_id,cell_index,paragraph_index),'set':lambda value,p=paragraph:put_text(p,value)})
        return document,entries,str(len(document.slides))+' slides'
    from openpyxl import load_workbook
    document=load_workbook(filename,data_only=False,read_only=False,keep_links=True)
    for sheet in document.worksheets:
        for cell in sorted(sheet._cells.values(),key=lambda item:(item.row,item.column)):
            if cell.value is not None:
                item_id='xlsx:'+sheet.title+':'+cell.coordinate
                entries.append({'id':item_id,'label':sheet.title+'!'+cell.coordinate,'value':str(cell.value),'readOnly':cell.data_type=='f','kind':'xlsx','key':(sheet.title,cell.coordinate),'set':lambda value,c=cell:setattr(c,'value',value)})
    return document,entries,str(len(document.worksheets))+' sheets'

def collect_outline(document,extension,entries,summary):
    sections=[]
    if extension=='.docx':
        for index,paragraph in enumerate(document.paragraphs):
            text=(paragraph.text or '').strip()
            if not text:
                continue
            try:
                style=paragraph.style.name or ''
            except Exception:
                style=''
            low=style.lower()
            if low.startswith('heading') or low in ('title','subtitle'):
                sections.append({'anchor':'docx:p:'+str(index),'kind':'heading','label':style or 'Heading','text':text[:240]})
        for table_index,table in enumerate(document.tables):
            anchor=''
            for item in entries:
                if item.get('kind')=='docx:t' and item['id'].startswith('docx:t:'+str(table_index)+':'):
                    anchor=item['id']
                    break
            rows=len(table.rows)
            cols=len(table.columns) if rows else 0
            sections.append({'anchor':anchor or ('docx:t:'+str(table_index)),'kind':'table','label':'Table '+str(table_index+1)+' ('+str(rows)+'x'+str(cols)+')','text':''})
    elif extension=='.pptx':
        for slide_index,slide in enumerate(document.slides):
            anchor=''
            texts=[]
            for item in entries:
                key=item.get('key') or ()
                if len(key)>0 and key[0]==slide.slide_id:
                    if not anchor:
                        anchor=item['id']
                    if item.get('kind')=='pptx:p':
                        texts.append(item['value'])
            sections.append({'anchor':anchor or ('pptx:slide:'+str(slide_index)),'kind':'slide','label':'Slide '+str(slide_index+1),'text':(' | '.join(texts))[:240]})
    else:
        for sheet in document.worksheets:
            cells=[]
            for item in entries:
                key=item.get('key') or ()
                if item.get('kind')=='xlsx' and len(key)>0 and key[0]==sheet.title:
                    cells.append(item['id'])
            first=cells[0] if cells else ('xlsx:'+sheet.title+':A1')
            sections.append({'anchor':first,'kind':'sheet','label':sheet.title,'text':str(len(cells))+' cells; first '+first})
    return {'summary':summary,'sections':sections[:400],'totalSections':len(sections)}

def verify_saved(filename,extension,expected):
    if not zipfile.is_zipfile(filename):
        fail('processing','Saved copy is not a valid Office document')
    _,entries,_=collect_document(filename,extension)
    values={item['id']:item['value'] for item in entries}
    for item_id,value in expected:
        if item_id not in values or values[item_id]!=value:
            fail('processing','Saved copy failed value verification')

def main():
    action=sys.argv[1]
    filename=os.path.realpath(sys.argv[2])
    if not os.path.isdir(cwd) or not inside(cwd,filename) or not os.path.isfile(filename):
        fail('invalid','Document is outside the authorized workspace')
    extension=os.path.splitext(filename)[1].lower()
    if extension not in ('.docx','.xlsx','.pptx'):
        fail('unsupported','Only DOCX, XLSX and PPTX files are supported')
    if os.path.getsize(filename)>64*1024*1024:
        fail('invalid','Document exceeds the 64 MiB size limit')
    payload=json.loads(sys.argv[3])
    version=digest(filename)
    document,entries,summary=collect_document(filename,extension)
    if len(entries)>12000:
        fail('invalid','Document has too many editable items')
    if action=='outline':
        result=collect_outline(document,extension,entries,summary)
        result['ok']=True
        result['version']=version
        print(json.dumps(result,ensure_ascii=False))
        return
    if action=='read':
        query=payload.get('query','').casefold()
        matches=[item for item in entries if not query or query in item['label'].casefold() or query in item['value'].casefold()]
        anchor=payload.get('anchor','') if isinstance(payload.get('anchor',''),str) else ''
        page=payload.get('page',0)
        focus=''
        if anchor:
            exact=[i for i,item in enumerate(matches) if item['id']==anchor]
            if exact:
                page=exact[0]//20
                focus=anchor
            else:
                prefix=[i for i,item in enumerate(matches) if item['id'].startswith(anchor+':') or item['id'].startswith(anchor)]
                if not prefix:
                    fail('invalid','Unknown anchor: '+anchor[:120])
                page=prefix[0]//20
                focus=matches[prefix[0]]['id']
        first=page*20
        result=[]
        for item in matches[first:first+20]:
            value=item['value']
            long_value=len(value)>4096
            result.append({'id':item['id'],'label':item['label'][:300],'value':value[:4096],'readOnly':item['readOnly'] or long_value})
        response={'ok':True,'version':version,'summary':summary,'page':page,'pageSize':20,'total':len(matches),'pages':(len(matches)+19)//20,'items':result}
        if anchor:
            response['anchor']=anchor
        if focus:
            response['focus']=focus
        print(json.dumps(response,ensure_ascii=False))
        return
    if action!='edit':
        fail('invalid','Unknown document action')
    if version!=payload.get('version'):
        fail('stale','The source document changed. Reload it before saving.')
    changes=payload.get('changes')
    if not isinstance(changes,list) or not changes or len(changes)>40:
        fail('invalid','Invalid document changes')
    by_id={item['id']:item for item in entries}
    seen=set()
    expected=[]
    for change in changes:
        if not isinstance(change,dict) or not isinstance(change.get('id'),str) or not isinstance(change.get('value'),str) or len(change['value'])>8192:
            fail('invalid','Invalid document change')
        item_id=change['id']
        if item_id in seen or item_id not in by_id or by_id[item_id]['readOnly']:
            fail('invalid','Document item is missing or read-only')
        seen.add(item_id)
        by_id[item_id]['set'](change['value'])
        expected.append((item_id,change['value']))
    if digest(filename)!=version:
        fail('stale','The source document changed. Reload it before saving.')
    directory=os.path.dirname(filename)
    base=os.path.splitext(os.path.basename(filename))[0]
    suffix=extension
    descriptor,temporary=tempfile.mkstemp(prefix='.'+base+'.',suffix=suffix+'.tmp',dir=directory)
    os.close(descriptor)
    target=None
    try:
        document.save(temporary)
        verify_saved(temporary,extension,expected)
        if os.path.getsize(temporary)>64*1024*1024:
            fail('invalid','Saved copy exceeds the 64 MiB size limit')
        if digest(filename)!=version:
            fail('stale','The source document changed. Reload it before saving.')
        index=1
        while True:
            tail=' (edited)' if index==1 else ' (edited '+str(index)+')'
            candidate=os.path.join(directory,base+tail+suffix)
            try:
                os.link(temporary,candidate)
                target=candidate
                break
            except FileExistsError:
                index+=1
        os.unlink(temporary)
        result={'ok':True,'path':target,'summary':summary,'version':digest(target)}
        print(json.dumps(result,ensure_ascii=False))
    except BaseException:
        try: os.unlink(temporary)
        except OSError: pass
        if target is not None:
            try: os.unlink(target)
            except OSError: pass
        raise

try:
    main()
except SystemExit:
    raise
except Exception as error:
    fail('processing',type(error).__name__+': '+str(error)[:500])
`;

function inside(root, target) {
  return target === root || target.startsWith(root + path.sep);
}

function sendJson(response, status, body) {
  if (response.destroyed) return;
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  response.end(JSON.stringify(body));
}

function statusFor(code) {
  if (code === 'stale') return 409;
  if (code === 'unsupported') return 415;
  if (code === 'invalid') return 400;
  return 500;
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY) {
      throw Object.assign(new Error('Request body too large'), { status: 413 });
    }
  }
  try {
    const parsed = JSON.parse(body || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid JSON');
    return parsed;
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
}

function loopbackSameOrigin(request, requireOrigin) {
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)
    || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
  const expected = `http://${host}`;
  if (request.headers.origin && request.headers.origin !== expected) return false;
  if (requireOrigin && request.headers.origin !== expected) return false;
  if (!requireOrigin && request.headers.origin !== expected && request.headers['sec-fetch-site'] !== 'same-origin') return false;
  const site = request.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return true;
}

function filenameHeaders(filename) {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\;]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function register(ctx, pythonProcess, options = {}) {
  if (!ctx?.webServer || typeof ctx.webServer.register !== 'function') throw new Error('Office content webServer unavailable');
  if (!pythonProcess || typeof pythonProcess.run !== 'function') throw new Error('Office content Python process unavailable');
  const downloads = new Map();
  const viewState = { seq: 0, events: [] };
  const pushViewEvent = (event) => {
    const record = { seq: ++viewState.seq, at: Date.now(), ...event };
    viewState.events.push(record);
    if (viewState.events.length > 100) viewState.events.splice(0, viewState.events.length - 100);
    return record;
  };
  const readPayload = (body) => {
    const page = body.page === undefined ? 0 : body.page;
    const query = body.query === undefined ? '' : body.query;
    const anchor = body.anchor === undefined ? '' : body.anchor;
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000 || typeof query !== 'string' || query.length > 500 || typeof anchor !== 'string' || anchor.length > 300) {
      throw Object.assign(new Error('Invalid page, query or anchor'), { status: 400 });
    }
    const payload = { page, query };
    if (anchor) payload.anchor = anchor;
    return payload;
  };
  const purge = () => {
    const now = Date.now();
    for (const [id, record] of downloads) if (record.expiresAt < now) downloads.delete(id);
  };

  const authorizedRoots = () => {
    const raw = [];
    const umlGrant = globalThis.__DSHM_PYTHON_UML__?.workspace?.();
    if (typeof umlGrant === 'string' && path.isAbsolute(umlGrant)) {
      raw.push(umlGrant);
    } else {
      if (typeof options.workspace === 'string' && path.isAbsolute(options.workspace)) raw.push(options.workspace);
      if (Array.isArray(options.roots)) {
        for (const candidate of options.roots) {
          if (typeof candidate === 'string' && path.isAbsolute(candidate)) raw.push(candidate);
        }
      }
    }
    const roots = [];
    for (const value of raw) {
      let real;
      try { real = fs.realpathSync(value); } catch { continue; }
      if (real === '/' || roots.includes(real)) continue;
      try { if (fs.statSync(real).isDirectory()) roots.push(real); } catch { /* 不是目录则跳过 */ }
    }
    return roots;
  };

  const requireRoots = () => {
    const roots = authorizedRoots();
    if (roots.length === 0) throw Object.assign(new Error('An authorized workspace is required'), { status: 403 });
    return roots;
  };

  const sourceFile = (value) => {
    if (typeof value !== 'string' || !path.isAbsolute(value) || value.length > 4096 || /[\0\r\n]/.test(value)) throw Object.assign(new Error('Invalid document path'), { status: 400 });
    const lexical = path.resolve(value);
    let target;
    try { target = fs.realpathSync(lexical); } catch { throw Object.assign(new Error('Document not found'), { status: 404 }); }
    const roots = requireRoots();
    const root = roots.find((candidate) => inside(candidate, lexical) && inside(candidate, target));
    if (root === undefined) throw Object.assign(new Error('Document is outside the authorized workspace'), { status: 403 });
    if (!EXTENSIONS.has(path.extname(target).toLowerCase())) throw Object.assign(new Error('Only DOCX, XLSX and PPTX files are supported'), { status: 415 });
    const stat = fs.statSync(target);
    if (!stat.isFile()) throw Object.assign(new Error('Document not found'), { status: 404 });
    if (stat.size > MAX_FILE_SIZE) throw Object.assign(new Error('Document exceeds the 64 MiB size limit'), { status: 413 });
    return { root, target };
  };

  const processDocument = async (root, action, filename, payload, signal) => {
    const result = await pythonProcess.run({ argv: ['-c', PYTHON_CODE, action, filename, JSON.stringify(payload)], cwd: root, sessionRoot: root, timeoutMs: TIMEOUT_MS, signal });
    if (!result?.ok || result.rc !== '0') {
      const error = new Error(result?.error || result?.errStderr?.trim() || (result?.rc === '124' ? 'Document processing timed out' : 'Document processing failed'));
      error.status = result?.rc === '124' ? 504 : 500;
      throw error;
    }
    if (Buffer.byteLength(result.stdout || '', 'utf8') > MAX_OUTPUT) throw Object.assign(new Error('Office result exceeds response limit'), { status: 502 });
    let parsed;
    try { parsed = JSON.parse(result.stdout); } catch { throw Object.assign(new Error('Invalid response from document processor'), { status: 502 }); }
    if (!parsed || parsed.ok !== true) {
      const error = new Error(typeof parsed?.error === 'string' ? parsed.error : 'Document processing failed');
      error.status = statusFor(parsed?.code);
      throw error;
    }
    return parsed;
  };

  const deliver = (request, response, url) => {
    if (request.method !== 'GET') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
    if (!loopbackSameOrigin(request, false)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
    purge();
    const id = url.searchParams.get('download') || '';
    const record = downloads.get(id);
    if (!record) { sendJson(response, 404, { ok: false, error: 'download expired' }); return; }
    let stream;
    try {
      const roots = requireRoots();
      const file = fs.realpathSync(record.path);
      const stat = fs.statSync(file);
      const insideRoot = roots.some((candidate) => inside(candidate, file));
      if (!insideRoot || file === record.source || !stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_SIZE || path.extname(file).toLowerCase() !== path.extname(record.source).toLowerCase()) {
        sendJson(response, 404, { ok: false, error: 'download unavailable' }); return;
      }
      const extension = path.extname(file).toLowerCase();
      const type = extension === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : extension === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      stream = createReadStream(file);
      response.writeHead(200, {
        'content-type': type,
        'content-length': stat.size,
        'content-disposition': filenameHeaders(path.basename(file)),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      });
      stream.on('error', () => response.destroy());
      stream.pipe(response);
    } catch {
      if (stream) stream.destroy();
      if (!response.headersSent) sendJson(response, 404, { ok: false, error: 'download unavailable' });
      else response.destroy();
    }
  };

  ctx.webServer.register({
    kind: 'exact', path: ROUTE, auth: 'required',
    handler: async (request, response) => {
      const host = String(request.headers.host || '');
      let url;
      try { url = new URL(request.url || ROUTE, `http://${host || '127.0.0.1'}`); } catch { sendJson(response, 400, { ok: false, error: 'Invalid request URL' }); return; }
      if (url.searchParams.has('download')) { deliver(request, response, url); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      if (!loopbackSameOrigin(request, true)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(response, 415, { ok: false, error: 'content-type' }); return; }
      let aborted = false;
      const controller = new AbortController();
      const abort = () => { aborted = true; controller.abort(); };
      response.once('close', abort);
      try {
        const body = await readBody(request);
        const source = sourceFile(body.path);
        const root = source.root;
        const filename = source.target;
        const action = body.action;
        if (action !== 'read' && action !== 'edit') { sendJson(response, 400, { ok: false, error: 'Invalid document action' }); return; }
        const payload = {};
        if (action === 'read') {
          Object.assign(payload, readPayload(body));
        } else {
          if (typeof body.version !== 'string' || !/^[a-f\d]{64}$/i.test(body.version) || !Array.isArray(body.changes) || !body.changes.length || body.changes.length > MAX_CHANGES) { sendJson(response, 400, { ok: false, error: 'Invalid document changes' }); return; }
          for (const item of body.changes) {
            if (!item || typeof item.id !== 'string' || !item.id.length || item.id.length > 300 || typeof item.value !== 'string' || item.value.length > MAX_CHANGE_CHARS) { sendJson(response, 400, { ok: false, error: 'Invalid document change' }); return; }
          }
          payload.version = body.version;
          payload.changes = body.changes;
        }
        const result = await processDocument(root, action, filename, payload, controller.signal);
        if (aborted || response.destroyed) return;
        if (action === 'read') { sendJson(response, 200, result); return; }
        if (typeof result.path !== 'string' || typeof result.version !== 'string' || !/^[a-f\d]{64}$/i.test(result.version)) throw Object.assign(new Error('Document processor returned an invalid saved copy'), { status: 502 });
        let saved;
        try { saved = fs.realpathSync(result.path); } catch { throw Object.assign(new Error('Document processor returned an invalid saved copy'), { status: 502 }); }
        const stat = fs.statSync(saved);
        if (!inside(root, saved) || saved === filename || !stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_SIZE || path.extname(saved).toLowerCase() !== path.extname(filename).toLowerCase()) {
          throw Object.assign(new Error('Document processor returned an invalid saved copy'), { status: 502 });
        }
        const id = crypto.randomUUID();
        downloads.set(id, { path: saved, source: filename, expiresAt: Date.now() + 30 * 60 * 1000 });
        while (downloads.size > 128) downloads.delete(downloads.keys().next().value);
        sendJson(response, 200, { ok: true, path: saved, summary: result.summary, version: result.version, download: `${ROUTE}?download=${encodeURIComponent(id)}` });
      } catch (error) {
        if (response.destroyed || response.headersSent) return;
        sendJson(response, Number.isInteger(error.status) ? error.status : 500, { ok: false, error: String(error.message || 'Document processing failed').slice(0, 500) });
      } finally {
        response.off('close', abort);
      }
    }
  });

  ctx.webServer.register({
    kind: 'exact', path: VIEW_ROUTE, auth: 'required',
    handler: async (request, response) => {
      const host = String(request.headers.host || '');
      let url;
      try { url = new URL(request.url || VIEW_ROUTE, `http://${host || '127.0.0.1'}`); } catch { sendJson(response, 400, { ok: false, error: 'Invalid request URL' }); return; }
      if (request.method !== 'GET') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      if (!loopbackSameOrigin(request, false)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      const sinceRaw = url.searchParams.get('since');
      if (sinceRaw === null || sinceRaw === '' || sinceRaw === 'current') {
        sendJson(response, 200, { ok: true, seq: viewState.seq });
        return;
      }
      const since = Number(sinceRaw);
      if (!Number.isSafeInteger(since) || since < 0) { sendJson(response, 400, { ok: false, error: 'Invalid since' }); return; }
      const events = viewState.events.filter((event) => event.seq > since).slice(-50);
      if (since === viewState.seq && events.length === 0 && request.url === VIEW_ROUTE + '?since=' + since &&
          request.headers['sec-fetch-mode'] !== 'navigate' && !request.headers['sec-fetch-user']) {
        quietViewPolls.add(response);
      }
      sendJson(response, 200, { ok: true, seq: viewState.seq, events });
    }
  });

  ctx.webServer.register({
    kind: 'exact', path: TOOL_ROUTE, auth: 'anonymous',
    handler: async (request, response) => {
      const host = String(request.headers.host || '');
      let url;
      try { url = new URL(request.url || TOOL_ROUTE, `http://${host || '127.0.0.1'}`); } catch { sendJson(response, 400, { ok: false, error: 'Invalid request URL' }); return; }
      if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket?.remoteAddress)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      if (typeof options.tokenOk !== 'function' || !options.tokenOk(url)) { sendJson(response, 401, { ok: false, error: 'token required' }); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
      const controller = new AbortController();
      const abort = () => controller.abort();
      response.once('close', abort);
      try {
        const body = await readBody(request);
        const action = body.action;
        const source = sourceFile(body.path);
        const root = source.root;
        const filename = source.target;
        if (action === 'reveal') {
          const anchor = typeof body.anchor === 'string' ? body.anchor.slice(0, 300) : '';
          const quote = typeof body.quote === 'string' ? body.quote.slice(0, 1000) : '';
          const note = typeof body.note === 'string' ? body.note.slice(0, 500) : '';
          const event = pushViewEvent({ path: filename, anchor, quote, note });
          sendJson(response, 200, { ok: true, seq: event.seq, path: filename, anchor });
          return;
        }
        if (action === 'outline') {
          const result = await processDocument(root, 'outline', filename, {}, controller.signal);
          sendJson(response, 200, result);
          return;
        }
        if (action === 'read' || action === 'search') {
          const payload = readPayload(body);
          if (action === 'search' && String(payload.query).trim().length === 0) { sendJson(response, 400, { ok: false, error: 'search requires query' }); return; }
          const result = await processDocument(root, 'read', filename, payload, controller.signal);
          sendJson(response, 200, result);
          return;
        }
        sendJson(response, 400, { ok: false, error: 'Unknown document tool action' });
      } catch (error) {
        if (response.destroyed || response.headersSent) return;
        sendJson(response, Number.isInteger(error.status) ? error.status : 500, { ok: false, error: String(error.message || 'Document processing failed').slice(0, 500) });
      } finally {
        response.off('close', abort);
      }
    }
  });
  return () => downloads.clear();
}

module.exports = { register, pythonCode: PYTHON_CODE, isQuietViewPoll };
