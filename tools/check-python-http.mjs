import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import bridge from '../hostcore/app/python-bridge-async.cjs';

function fetch(url) {
  return new Promise((resolve, reject) => {
    http.get(url, response => {
      let text = '';
      response.setEncoding('utf8').on('data', chunk => { text += chunk; });
      response.on('error', reject).on('end', () => resolve({ status: response.statusCode, json: () => JSON.parse(text) }));
    }).on('error', reject);
  });
}

const { coreVersion } = JSON.parse(fs.readFileSync(new URL('../hostcore/core-recipe.json', import.meta.url)));
const modules = new URL(`../dist/core/work/dsh-core-${coreVersion}/node_modules/@deepseek-ai/`, import.meta.url);
const { Context, Service } = await import(new URL('cordis/lib/index.js', modules));
const { WebServer } = await import(new URL('dsh-host-webserver/lib/index.js', modules));
const ctx = new Context();
const server = new WebServer(ctx, { host: '127.0.0.1', port: 0 });
const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'python-http-')));
const main = fs.readFileSync(new URL('../hostruntime/src/main/resources/resfile/resources/app/main.js', import.meta.url), 'utf8');
const start = main.indexOf('let pythonStatus =');
const end = main.indexOf('\n}', main.indexOf('function registerPythonHttpBridge(')) + 2;
assert(start > 0 && end > start && main.includes('\n  registerPythonHttpBridge(ctx);'));
const simulated = process.argv.includes('--test-console');
const uml = simulated || process.argv.includes('--uml');
const prefix = uml ? path.join(workspace, 'blocked') : execFileSync(process.env.TEST_PYTHON || 'python3.12', ['-c', 'import sys; print(sys.base_prefix)'], { encoding: 'utf8' }).trim();
let shutdown;
const tokenReader = main.slice(main.indexOf('function readHostToken()'), main.indexOf('function fail(msg)'));
const context = vm.createContext({ ctx: { webServer: server }, URL, AbortController, fs, path,
  process: { env: { ...process.env, DSHM_DEVICE_FORM: process.argv.includes('--tablet') ? 'tablet' : 'phone',
    DSHM_VM_RESFILE: path.resolve('hostruntime/src/main/resources/resfile/vm'), DSHM_NATIVE_TERMINAL_ONLY: '0' } },
  pythonBridgeAsync: bridge, PYTHON_PREFIX: prefix, SANDBOX_HOME: workspace, ORIGINAL_HOME: '',
  WORKSPACE_DIR: workspace, HOME_DIR: workspace, pythonReady: () => !uml, stage() {}, diag: console.error, startupWork: { discard() {} },
});
try {
  if (uml) {
    fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(prefix, 'bin/python3.12'), '', { mode: 0o600 });
    if (simulated) {
      const python = process.env.TEST_PYTHON;
      assert.ok(python && !/[^\w/.-]/.test(python));
      let child;
      globalThis.__DSHM_PYTHON_UML__ = async () => ({ check() {}, session: {
        exec(command) {
          return new Promise((resolve, reject) => {
            child = execFile('/bin/sh', ['-c', command.replace('/usr/local/bin/python3', 'exec ' + python)], (e, stdout) => {
              if (e?.signal) reject(e); else resolve({ stdout, code: e?.code || 0 });
            });
          });
        }, cancel() { child.kill('SIGKILL'); },
      } });
    } else {
    Object.assign(process.env, { DSHM_DEVICE_FORM: context.process.env.DSHM_DEVICE_FORM, DSHM_PLATFORM: 'ohos', DSHM_VM_LIBS: path.resolve('hostruntime/libs/arm64-v8a'),
      DSHM_VM_RESFILE: path.resolve('hostruntime/src/main/resources/resfile/vm'), DSHM_UML_PREWARM: 'off',
      DSHM_VM_DIR: path.join(workspace, 'vm'), DSHM_UML_ROOT_FILE: path.join(workspace, 'grant.json') });
    if (process.argv.includes('--base-image')) process.env.DSHM_VM_RESFILE = path.resolve('third_party/uml-ohos');
    const plugin = await import('../hostcore/plugins/dshm-vm-bash/lib/index.js');
    shutdown = plugin.shutdown;
    plugin.apply({ subprocess: { spawn() {} }, effect(fn) { fn(); } });
    assert.equal(typeof globalThis.__DSHM_PYTHON_UML__, 'function');
    }
  }
  await server[Service.init]();
  vm.runInContext(tokenReader + main.slice(start, end) + '\nregisterPythonHttpBridge(ctx)', context);
  fs.writeFileSync(path.join(workspace, 'host-ready.json'), JSON.stringify({ token: 'test-token' }), { mode: 0o600 });
  const session = path.join(workspace, 'session');
  fs.mkdirSync(session);
  if (uml && !simulated) {
    fs.writeFileSync(path.join(session, 'user-document'), 'preserve me');
    fs.symlinkSync('user-document', path.join(session, '.dshm-python-user.pack'));
    Object.assign(context, { __DSHM_PYTHON_UML__: globalThis.__DSHM_PYTHON_UML__, pyBridgeSelftestDone: false, recordRuntimeProbe() {} });
    const statusUrl = new URL('/dshm-python/status', server.getOrigin());
    assert.equal((await (await fetch(statusUrl)).json()).ready, false);
    fs.writeFileSync(process.env.DSHM_UML_ROOT_FILE, JSON.stringify({ uri: 'test:workspace', path: session }));
    const status = await (await fetch(statusUrl)).json();
    assert.equal(status.ready, true, JSON.stringify(status));
    assert.equal(status.stdlib, true);
    const url = new URL('/dshm-python/run-get', server.getOrigin());
    url.search = new URLSearchParams({ token: 'test-token', code: 'import os; print(os.getcwd())' });
    assert.equal((await (await fetch(url)).json()).stdout, session + '\n');
    assert.deepEqual(fs.readdirSync(session).sort(), ['.dshm-python-user.pack', 'user-document']);
    const execution = (await import('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs')).default;
    const previous = execution.getUmlSession();
    previous.onExit('test: failed console with unchanged workspace grant');
    const subdir = path.join(session, "nested 'cwd");
    fs.mkdirSync(subdir);
    url.searchParams.set('workspace', session);
    url.searchParams.set('cwd', subdir);
    for (let pass = 0; pass < 2; pass++) {
      const result = await (await fetch(url)).json();
      assert.equal(result.backend, 'uml');
      assert.equal(result.stdout, subdir + '\n', JSON.stringify(result));
    }
    assert.notEqual(execution.getUmlSession(), previous);
  }
  fs.writeFileSync(path.join(session, 'script.py'), 'import sys; print(sys.argv[1])');
  for (const [route, args, output] of [
    ['run-get', { code: 'import os; print(os.getcwd())' }, session],
    ['exec', { argv: 'script.py\x1fa b' }, 'a b'],
  ]) {
    const url = new URL('/dshm-python/' + route, server.getOrigin());
    url.search = new URLSearchParams({ ...args, workspace: session, token: 'wrong' });
    assert.equal((await fetch(url)).status, 401);
    url.searchParams.set('token', 'test-token');
     const result = await (await fetch(url)).json();
     assert.equal(result.rc, '0', JSON.stringify(result));
     if (uml) assert.equal(result.backend, 'uml');
    assert.equal(result.stdout.trim(), output);
    url.searchParams.set('cwd', workspace);
    assert.match((await (await fetch(url)).json()).error, /cwd outside workspace/);
  }
  const status = await (await fetch(new URL('/dshm-python/status', server.getOrigin()))).json();
  assert.equal(status.backend, uml ? 'uml' : 'subprocess');
  assert.equal(status.ready, true);
  const request = async (code, timeout = '120') => {
    const url = new URL('/dshm-python/run-get', server.getOrigin());
    url.search = new URLSearchParams({ code, timeout, workspace: session, token: 'test-token' });
    return (await fetch(url)).json();
  };
  assert.equal((await request('raise SystemExit(23)')).rc, '23');
  if (uml && !simulated && !process.argv.includes('--base-image')) {
    for (const pass of ['first', 'second']) {
      const imported = await request(`import time, sys
assert 'openpyxl' not in sys.modules
t = time.monotonic()
import openpyxl, pypdf, docx, pptx, PIL.Image
assert all(m.__file__.startswith('/usr/local/lib/python3.12/site-packages/') for m in (openpyxl, pypdf, docx, pptx, PIL.Image))
print(time.monotonic() - t)`);
      assert.equal(imported.rc, '0', JSON.stringify(imported));
      console.log('Guest import seconds:', pass, imported.stdout.trim());
    }
    const docs = await request(`from openpyxl import Workbook, load_workbook
from pypdf import PdfWriter, PdfReader
from docx import Document
from pptx import Presentation
from PIL import Image
wb = Workbook()
wb.active['A1'] = 'round22'
wb.save('test.xlsx')
assert load_workbook('test.xlsx').active['A1'].value == 'round22'
pdf = PdfWriter()
pdf.add_blank_page(321, 123)
pdf.write('test.pdf')
assert PdfReader('test.pdf').pages[0].mediabox.width == 321
doc = Document()
doc.add_paragraph('round22')
doc.save('test.docx')
assert Document('test.docx').paragraphs[0].text == 'round22'
slides = Presentation()
slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = 'round22'
slides.save('test.pptx')
assert Presentation('test.pptx').slides[0].shapes.title.text == 'round22'
Image.new('RGB', (2, 3), (12, 34, 56)).save('test.png')
with Image.open('test.png') as image:
    assert image.getpixel((1, 2)) == (12, 34, 56)
print('documents passed')`);
    assert.equal(docs.backend, 'uml');
    assert.equal(docs.rc, '0', JSON.stringify(docs));
    assert.equal(docs.stdout.trim(), 'documents passed');
    for (const ext of ['xlsx', 'pdf', 'docx', 'pptx', 'png']) assert(fs.statSync(path.join(session, 'test.' + ext)).size > 0);
    console.log('Five guest document round trips passed:', context.process.env.DSHM_DEVICE_FORM);
  }
  const pending = request('import time; time.sleep(30)', '1');
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.match((await request('print(0)')).error, /busy/);
  assert.equal((await pending).rc, '124');
  if (uml && !simulated) {
    assert.equal(fs.readlinkSync(path.join(session, '.dshm-python-user.pack')), 'user-document');
    assert.equal(fs.readFileSync(path.join(session, 'user-document'), 'utf8'), 'preserve me');
  }
  console.log(`Production WebServer: code/file/cwd/status/exit/busy/timeout passed (${simulated ? 'test console' : status.backend})`);
} finally {
  await shutdown?.();
  await ctx.fiber.dispose();
  fs.rmSync(workspace, { recursive: true, force: true });
}
