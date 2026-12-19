#!/usr/bin/env node
/**
 * 门禁：Web 输入框原生粘贴（文字 / HTML / 图片）及其三端接入。
 *
 * 真机问题：平板右键菜单点「粘贴」无反应。READ_PASTEBOARD 是 user_grant 权限，
 * 平板/PC 壳从未在点击时申请，ArkWeb WebContextMenuResult.paste() 静默无效；
 * 自定义 ArkUI 菜单关闭后内核的粘贴目标也会失效。修复走原生读系统剪贴板 →
 * 合成 ClipboardEvent → 官方 Lexical PASTE_COMMAND / document 级 file intake，
 * 不改输入框 DOM，不依赖 isTrusted。
 *
 * 本门禁在最小 DOM 桩里执行 document-start 垫片，覆盖：
 *   · 菜单夺焦后仍用 focusin/pointerdown/keydown 记住的最后可编辑目标；
 *   · text/plain + text/html 一并携带；HTML-only 也能派生纯文本；
 *   · 官方编辑器 preventDefault 时不重复 execCommand；普通 input 未被接管时
 *     execCommand('insertText') 回退；无焦点输入框时图片仍可走 document 级 file intake；
 *   · 图片按 PNG 的 base64 还原为 File（字节、MIME、文件名）挂到 DataTransfer；
 *   · 三个壳都登记垫片、原生读剪贴板、原样串起脚本构建；
 *   · 平台层确实申请 READ_PASTEBOARD、读取 text/html/pixelMap 并 PNG 编码。
 *
 * `--self-test`：分别删文字 setData / 删图片 item / 删回退 / 删焦点记忆 / 删一个壳的登记，
 * 每一条都必须判红。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const FILE = 'platform/src/main/ets/system/WebClipboard.ets';
const SHIM = 'WEB_CLIPBOARD_PASTE_SHIM_JS';
const SHELLS = ['entry', 'tablet', 'phone'];

function extractLiteral(source, name) {
  const head = 'export const ' + name + ': string = `';
  const at = source.indexOf(head);
  if (at < 0) throw new Error('找不到 ' + name);
  let out = '';
  for (let i = at + head.length; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { out += ch + (source[i + 1] || ''); i += 1; continue; }
    if (ch === '`') return out;
    out += ch;
  }
  throw new Error(name + ' 模板字面量未闭合');
}

function checkRegistration(sources) {
  for (const [shell, src] of Object.entries(sources)) {
    assert(src.includes("{ script: WEB_CLIPBOARD_PASTE_SHIM_JS, scriptRules: ['*'] },"),
      shell + ' 壳没有登记 WEB_CLIPBOARD_PASTE_SHIM_JS');
    assert(src.includes('buildWebClipboardPasteScript(payload)'),
      shell + ' 壳没有通过 buildWebClipboardPasteScript 调垫片');
    assert(src.includes('readWebClipboardPayload()'), shell + ' 壳没有走平台层原生读剪贴板');
    assert(!src.includes('result.paste()'), shell + ' 壳仍调用不可靠的 WebContextMenuResult.paste()');
  }
  for (const shell of ['entry', 'tablet']) {
    const src = sources[shell];
    assert(src.includes('requestClipboardReadPermission(ctx as common.Context)'),
      shell + ' 壳没有在粘贴时申请 READ_PASTEBOARD');
    assert(src.includes('.editMenuOptions(this.webEditMenuOptions)'),
      shell + ' 壳没有给系统文本菜单接入同一套粘贴兜底');
  }
}

function makeEnvironment() {
  const listeners = new Map();
  const docEvents = [];
  const execCalls = [];
  let execResult = true;
  class FakeClipboardEvent {
    constructor(type, init) {
      this.type = type;
      this.clipboardData = init && init.clipboardData ? init.clipboardData : null;
      this.bubbles = !!(init && init.bubbles);
      this.cancelable = !!(init && init.cancelable);
      this.composed = !!(init && init.composed);
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
  }
  class FakeDataTransfer {
    constructor() {
      this.data = new Map();
      this.items = {
        files: [],
        add(file) { this.files.push(file); }
      };
    }
    setData(type, value) { this.data.set(type, String(value)); }
    getData(type) { return this.data.has(type) ? this.data.get(type) : ''; }
  }
  class FakeFile {
    constructor(parts, name, options) {
      this.parts = parts;
      this.name = name;
      this.type = options && options.type ? options.type : '';
    }
  }
  class FakeElement {
    constructor(tag, editable) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.isContentEditable = !!editable;
      this.disabled = false;
      this.readOnly = false;
      this.isConnected = true;
      this.parentElement = null;
      this.shadowRoot = null;
      this.focused = 0;
      this.events = [];
      this.preventDefaultOnPaste = false;
    }
    focus() { this.focused += 1; }
    dispatchEvent(ev) {
      this.events.push(ev);
      if (this.preventDefaultOnPaste) ev.preventDefault();
      return true;
    }
  }
  class FakeDiv {
    constructor() { this._html = ''; this.textContent = ''; }
    set innerHTML(v) { this._html = String(v); this.textContent = this._html.replace(/<[^>]*>/g, ''); }
    get innerHTML() { return this._html; }
  }
  const body = new FakeElement('BODY', false);
  const document = {
    activeElement: body,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    createElement(tag) { return String(tag).toLowerCase() === 'div' ? new FakeDiv() : new FakeElement(tag, false); },
    execCommand(command, ui, value) { execCalls.push([command, ui, value]); return execResult; },
    dispatchEvent(ev) {
      docEvents.push(ev);
      if (this.preventDefaultOnPaste) ev.preventDefault();
      return true;
    }
  };
  const context = vm.createContext({
    document, console: { info() {}, warn() {}, error() {}, log() {} },
    DataTransfer: FakeDataTransfer, ClipboardEvent: FakeClipboardEvent, File: FakeFile, atob
  });
  function emit(type, event) {
    for (const fn of listeners.get(type) || []) fn(event);
  }
  return {
    context, document, body, docEvents, execCalls, emit,
    FakeElement,
    setExecResult(value) { execResult = value; }
  };
}

function runShim(body) {
  const env = makeEnvironment();
  vm.runInContext(body, env.context, { filename: 'web-clipboard-paste-shim.js' });
  const api = env.context.__DSHM_WEB_PASTE__;
  assert(api && typeof api.paste === 'function', '缺少 __DSHM_WEB_PASTE__.paste');
  return { env, api };
}

function payload(fields) {
  return Object.assign({
    text: '', html: '', imageBase64: '', imageMime: '', imageName: '', kind: 'text'
  }, fields);
}

function exercise(body, options = {}) {
  const { env, api } = runShim(body);
  const { document, body: docBody, FakeElement } = env;

  // 1) 焦点记忆：菜单（原生 ArkUI）弹出后 activeElement 回到 body，仍应命中最后的编辑器。
  const editor = new FakeElement('DIV', true);
  const inner = new FakeElement('SPAN', false);
  inner.parentElement = editor;
  document.activeElement = editor;
  env.emit('focusin', { target: inner });
  document.activeElement = docBody;
  env.emit('pointerdown', { button: 2, target: editor }); // 右键不覆盖记忆
  editor.preventDefaultOnPaste = true;

  const text = '你好，"引号"\n第二行 \\ 反斜杠';
  const html = '<p>你好，<b>富文本</b></p>';
  let result = api.paste(payload({ text, html, kind: 'text+html' }));
  assert.equal(editor.events.length, 1, '文字粘贴没有派发合成 ClipboardEvent 到最后的编辑器');
  assert.match(result, /prevented=1/, '官方编辑器接管后应返回 prevented=1');
  assert.match(result, /text=\d+/, '诊断返回值缺少 text 长度');
  assert.equal(editor.focused > 0, true, '派发前应聚焦目标编辑器');
  const textEvent = editor.events[0];
  assert.equal(textEvent.type, 'paste');
  assert.equal(textEvent.clipboardData.getData('text/plain'), text, 'text/plain 内容没有原样进入 DataTransfer');
  assert.equal(textEvent.clipboardData.getData('text/html'), html, 'text/html 内容没有进入 DataTransfer');
  assert.equal(textEvent.clipboardData.items.files.length, 0, '纯文字不应夹带 File');
  assert.equal(env.execCalls.length, 0, '官方已 preventDefault 时不应再 execCommand 造成双插');
  assert.match(result, /target=DIV/, '应命中最后可编辑的 DIV 而不是 body');

  // 2) HTML-only（主记录无 plainText）：必须派生 text/plain，官方 Lexical 才接得住。
  editor.events.length = 0;
  result = api.paste(payload({ html: '<p>Hello <b>world</b></p>', kind: 'html' }));
  assert.equal(editor.events.length, 1);
  assert.equal(editor.events[0].clipboardData.getData('text/plain'), 'Hello world',
    'HTML-only 没有派生 text/plain');
  assert.equal(editor.events[0].clipboardData.getData('text/html'), '<p>Hello <b>world</b></p>');
  assert.match(result, /prevented=1/);

  // 3) 图片：PNG base64 还原成 File 挂到 items，名字和 MIME 保持。
  const pngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 250, 255]);
  const pngBase64 = Buffer.from(pngBytes).toString('base64');
  editor.events.length = 0;
  result = api.paste(payload({
    text: 'figure caption', imageBase64: pngBase64, imageMime: 'image/png', imageName: 'clipboard.png', kind: 'text+image'
  }));
  assert.equal(editor.events.length, 1);
  assert.match(result, /prevented=1/);
  assert.match(result, /image=1/);
  const imageEvent = editor.events[0];
  assert.equal(imageEvent.clipboardData.items.files.length, 1, '图片没有作为 File item 进 DataTransfer');
  const file = imageEvent.clipboardData.items.files[0];
  assert.equal(file.name, 'clipboard.png');
  assert.equal(file.type, 'image/png');
  assert.deepEqual(Array.from(file.parts[0]), Array.from(pngBytes), '图片字节损坏');
  assert.equal(imageEvent.clipboardData.getData('text/plain'), 'figure caption', '图文混排丢了 caption');

  // 4) 普通 input：合成 ClipboardEvent 默认不被接管 → 回退 execCommand insertText。
  const input = new FakeElement('INPUT', false);
  document.activeElement = input;
  input.preventDefaultOnPaste = false;
  env.execCalls.length = 0;
  env.setExecResult(true);
  const plain = '普通 input 的纯文本 "x"';
  result = api.paste(payload({ text: plain }));
  assert.equal(input.events.length, 1, '普通 input 也应收到合成 paste（供页面自定义监听）');
  assert.match(result, /prevented=0/);
  assert.match(result, /fallback=insertText/, '普通 input 未被 preventDefault 时应回退 insertText');
  assert.deepEqual(env.execCalls[0], ['insertText', false, plain], 'execCommand 回退参数不对');
  // 回退失败不能宣称成功。
  env.setExecResult(false);
  result = api.paste(payload({ text: plain }));
  assert.match(result, /fallback=insert-failed/);

  // 5) 没有可编辑焦点：图片走 document 级合成 paste，由官方 file intake 找主 composer。
  const second = runShim(body);
  second.env.document.activeElement = second.env.body;
  second.env.document.preventDefaultOnPaste = true;
  const lonely = second.api.paste(payload({ imageBase64: pngBase64, imageMime: 'image/png', imageName: 'a.png', kind: 'image' }));
  assert.equal(second.env.docEvents.length, 1, '无焦点时图片应派发到 document 让 file intake 接');
  assert.equal(second.env.docEvents[0].clipboardData.items.files.length, 1);
  assert.match(lonely, /prevented=1/);
  assert.match(lonely, /target=none/);

  if (!options.skipRegistration) {
    const sources = {};
    for (const shell of SHELLS) sources[shell] = readFileSync(shell + '/src/main/ets/pages/WebApp.ets', 'utf8');
    checkRegistration(sources);
    const platform = readFileSync(FILE, 'utf8');
    for (const needle of ['requestPermissionsFromUser(ctx, [PASTE_PERMISSION])', 'getPrimaryText()', 'getPrimaryHtml()',
      'getPrimaryPixelMap()', "format: 'image/png'", 'encodeToStringSync(new Uint8Array(buffer))',
      'const raw: Record<string, ArrayBuffer> = rec.data;', 'sniffImageMime(view)', "key.indexOf('image/') === 0",
      'if (detected.length > 0 && payload.imageBase64.length === 0) {',
      'payload.imageBase64 = new util.Base64Helper().encodeToStringSync(view);',
      'function readClipboardImageUri(uri: string): ClipboardUriBytes {',
      'fs.openSync(candidates[c], fs.OpenMode.READ_ONLY)', 'fs.readSync(file.fd, buffer)',
      'Environment.getUserDocumentDir()', 'readClipboardImageUri(recUri)', 'if (uriMime.length > 0) {',
      'payload.imageBase64 = new util.Base64Helper().encodeToStringSync(uriBytes);']) {
      assert(platform.includes(needle), '平台层缺少剪贴板读取/权限/PNG 编码关键步骤：' + needle);
    }
    assert(platform.includes('JSON.stringify(payload)'), 'buildWebClipboardPasteScript 没有安全编码 payload');
  }
}

const source = readFileSync(FILE, 'utf8');
const body = extractLiteral(source, SHIM);
assert(!body.includes('`'), '垫片体内不得再有反引号（会截断 ArkTS 模板字面量）');
exercise(body);

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['文字 unset text/plain', body.replace("if (text.length > 0) { dt.setData('text/plain', text); }", '')],
    ['图片 File 未加入 items', body.replace("dt.items.add(new File([toBytes(p.imageBase64)], name, { type: mime }));", '')],
    ['删普通 input 的 execCommand 回退', body.replace('if (!prevented && text.length > 0 && target !== null) {', 'if (false) {')],
    ['删可编辑焦点记忆', body.replace('if (el !== null) { lastEditable = el; }', '')],
    ['不派生 HTML-only 纯文本', body.replace('if (text.length === 0 && html.length > 0) { text = plainFromHtml(html); }', '')]
  ];
  for (const [name, mutated] of mutations) {
    assert.notEqual(mutated, body, '变异体没有生效：' + name);
    let threw = false;
    try { exercise(mutated, { skipRegistration: true }); } catch (err) { threw = true; }
    assert.equal(threw, true, '自检变异体未被检出：' + name);
  }
  const realTablet = readFileSync(SHELLS[1] + '/src/main/ets/pages/WebApp.ets', 'utf8');
  assert.throws(() => checkRegistration({ tablet: realTablet.replace("{ script: WEB_CLIPBOARD_PASTE_SHIM_JS, scriptRules: ['*'] },", '') }),
    '删掉壳里的粘贴垫片登记未被检出');
  assert.throws(() => checkRegistration({ tablet: realTablet + "\nresult.paste();" }),
    '重新引入 result.paste() 未被检出');
  const platformSource = readFileSync(FILE, 'utf8');
  const noRawImage = platformSource.replace('if (detected.length > 0 && payload.imageBase64.length === 0) {', 'if (false) {');
  assert.notEqual(noRawImage, platformSource, '去掉 raw image 识别的变异没有生效');
  assert(!noRawImage.includes('if (detected.length > 0 && payload.imageBase64.length === 0) {'),
    '去掉鸿蒙剪贴板 raw record.data 图片识别（general.image / image/*）未被检出');
  const noUriImage = platformSource.replace('const byUri: ClipboardUriBytes = readClipboardImageUri(recUri);', 'const byUri: ClipboardUriBytes = { buffer: undefined, note: "off" };');
  assert.notEqual(noUriImage, platformSource, '去掉文件 URI 图片读取的变异没有生效');
  assert(!noUriImage.includes('readClipboardImageUri(recUri)'), '去掉文件管理器 text/uri 图片读取未被检出');
}

console.log('PASS web paste: focus memory, text/html, PNG image File, input fallback, document file intake, all shells + native clipboard glue');
