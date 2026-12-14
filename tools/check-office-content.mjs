import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { register, pythonCode } = require('../hostcore/app/dshm-office-content.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-office-content-'));
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-office-outside-'));
const source = path.join(root, 'report.xlsx');
const original = Buffer.from('original workbook bytes');
fs.writeFileSync(source, original);
fs.writeFileSync(path.join(outside, 'external.xlsx'), 'external');
fs.symlinkSync(path.join(outside, 'external.xlsx'), path.join(root, 'linked.xlsx'));
const priorGrant = Object.getOwnPropertyDescriptor(globalThis, '__DSHM_PYTHON_UML__');
globalThis.__DSHM_PYTHON_UML__ = { workspace: () => root };

const routes = new Map();
const calls = [];
const version = 'a'.repeat(64);
let savedPath = '';
let stale = false;
let saveCount = 0;
const ctx = { webServer: { register(route) { routes.set(route.path, route); } } };
const pythonProcess = {
  async run(options) {
    calls.push(options);
    assert.equal(options.argv[0], '-c');
    assert.equal(options.cwd, root);
    assert.equal(options.sessionRoot, root);
    assert.equal(options.timeoutMs, 120000);
    assert.ok(options.signal instanceof AbortSignal);
    const [, code, action, filename, encoded] = options.argv;
    assert.equal(filename, source);
    assert.equal(code, pythonCode);
    const payload = JSON.parse(encoded);
    if (action === 'read') return { ok: true, rc: '0', stdout: JSON.stringify({ ok: true, version, summary: '5 sheets', page: payload.page, pageSize: 20, total: 41, pages: 3, items: [{ id: 'xlsx:Sheet One:A1', label: 'Sheet One!A1', value: 'sample', readOnly: false }] }) };
    if (stale || payload.version !== version) return { ok: true, rc: '0', stdout: JSON.stringify({ ok: false, code: 'stale', error: 'The source document changed. Reload it before saving.' }) };
    saveCount += 1;
    savedPath = path.join(root, saveCount === 1 ? 'report (edited).xlsx' : 'report (edited 2).xlsx');
    fs.writeFileSync(savedPath, Buffer.concat([original, Buffer.from(' edited')]));
    return { ok: true, rc: '0', stdout: JSON.stringify({ ok: true, path: savedPath, summary: '5 sheets', version: 'b'.repeat(64) }) };
  }
};

function response() {
  const output = new PassThrough();
  output.headers = {};
  output.headersSent = false;
  output.writeHead = (status, headers) => { output.statusCode = status; output.headers = headers; output.headersSent = true; };
  const chunks = [];
  output.on('data', chunk => chunks.push(Buffer.from(chunk)));
  output.collected = once(output, 'finish').then(() => Buffer.concat(chunks));
  return output;
}

async function request(body, options = {}) {
  const route = routes.get('/dshm-office/content');
  const res = response();
  const req = Object.assign(new PassThrough(), {
    method: options.method || 'POST',
    url: options.url || '/dshm-office/content',
    headers: {
      host: '127.0.0.1:9000',
      ...('origin' in options ? (options.origin === undefined ? {} : { origin: options.origin }) : { origin: 'http://127.0.0.1:9000' }),
      ...('site' in options ? (options.site === undefined ? {} : { 'sec-fetch-site': options.site }) : { 'sec-fetch-site': 'same-origin' }),
      'content-type': 'application/json'
    },
    socket: { remoteAddress: options.remoteAddress || '127.0.0.1' }
  });
  if (options.method !== 'GET') req.end(JSON.stringify(body));
  await route.handler(req, res);
  if (!res.writableEnded && !res.headersSent) res.end();
  await res.collected;
  return res;
}

try {
  register(ctx, pythonProcess);
  const route = routes.get('/dshm-office/content');
  assert.equal(route.kind, 'exact');
  assert.equal(route.auth, 'required');

  let res = await request({ action: 'read', path: source }, { origin: 'http://attacker.invalid' });
  assert.equal(res.statusCode, 403);
  assert.equal(calls.length, 0);
  res = await request({ action: 'read', path: path.join(outside, 'external.xlsx') });
  assert.equal(res.statusCode, 403, (await res.collected).toString());
  res = await request({ action: 'read', path: path.join(root, 'linked.xlsx') });
  assert.equal(res.statusCode, 403, (await res.collected).toString());
  res = await request({ action: 'read', path: source }, { remoteAddress: '192.0.2.10' });
  assert.equal(res.statusCode, 403);
  res = await request({ action: 'read', path: source }, { origin: undefined, site: undefined });
  assert.equal(res.statusCode, 403);

  res = await request({ action: 'read', path: source, page: 1, query: 'value' });
  const pageBody = JSON.parse((await res.collected).toString());
  assert.equal(res.statusCode, 200);
  assert.equal(pageBody.page, 1);
  assert.equal(pageBody.pages, 3);
  assert.equal(pageBody.items[0].id, 'xlsx:Sheet One:A1');
  assert.equal(calls.at(-1).argv[2], 'read');
  assert.equal(JSON.parse(calls.at(-1).argv[4]).query, 'value');

  const previousBytes = fs.readFileSync(source);
  const edit = await request({ action: 'edit', path: source, version, changes: [{ id: 'xlsx:Sheet One:A1', value: 'changed' }] });
  const saved = JSON.parse((await edit.collected).toString());
  assert.equal(edit.statusCode, 200);
  assert.notEqual(saved.path, source);
  assert.equal(fs.readFileSync(source).compare(previousBytes), 0);
  assert.match(saved.download, /^\/dshm-office\/content\?download=/);

  const secondEdit = await request({ action: 'edit', path: source, version, changes: [{ id: 'xlsx:Sheet One:A1', value: 'another change' }] });
  const secondSaved = JSON.parse((await secondEdit.collected).toString());
  assert.equal(secondEdit.statusCode, 200);
  assert.notEqual(secondSaved.path, saved.path);
  assert.equal(fs.readFileSync(source).compare(previousBytes), 0);

  const download = await request({}, { method: 'GET', url: saved.download });
  assert.equal(download.statusCode, 200);
  assert.match(download.headers['content-disposition'], /attachment/);
  assert.equal((await download.collected).compare(fs.readFileSync(savedPath)), 0);

  stale = true;
  const staleResult = await request({ action: 'edit', path: source, version, changes: [{ id: 'xlsx:Sheet One:A1', value: 'changed' }] });
  assert.equal(staleResult.statusCode, 409);
  assert.equal(fs.readdirSync(root).filter(name => name.includes('(edited')).length, 2);

  assert.match(pythonCode, /from docx import Document/);
  assert.match(pythonCode, /from openpyxl import load_workbook/);
  assert.match(pythonCode, /from pptx import Presentation/);
  assert.match(pythonCode, /hashlib\.sha256/);
  assert.match(pythonCode, /os\.link\(temporary,candidate\)/);
  assert.match(pythonCode, /version!=payload\.get\('version'\)/);
  assert.match(pythonCode, /sys\.path\[:\]=\[p for p in sys\.path if p and os\.path\.realpath\(p\) != cwd\]/);

  const client = fs.readFileSync(new URL('../hostcore/plugins/dshm-office-system-preview/lib/client.js', import.meta.url), 'utf8');
  assert.match(client, /const previewPath = saved\?\.path \|\| path/);
  assert.match(client, /saved\.download/);
  assert.match(client, /page: paging\.page \?\? page/);
  console.log('PASS authenticated Office route, paging, stale protection, copied save, download and saved preview');
} finally {
  if (priorGrant) Object.defineProperty(globalThis, '__DSHM_PYTHON_UML__', priorGrant);
  else delete globalThis.__DSHM_PYTHON_UML__;
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
}
