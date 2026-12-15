import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// .40 原版的传输在建立连接之前就会注册 launcher。只在原生主窗探针的本次
// launcher 注册对象上附只读布尔值。不要传递载体、地址、命令或服务。
const entry = 'registerInspectorLauncher(ctx,capture=>{captures.open(capture)})';
const eligible = "globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='shell-slots'&&" +
  'globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__===true';
const guarded = 'registerInspectorLauncher(ctx,capture=>{captures.open(capture)},' + eligible +
  '?()=>source.accepted===true&&source.closed===false&&source.suspended===false&&source.socket?.readyState===1:undefined)';
const inject = '()=>({listCaptures:()=>ctx.inspector.stalls.list(),markViewed,openPanel,hooks:{unread}})';
const register = 'const unregister=ctx.slots.register({name:`shell.overlay`,id:ENTRY_ID,locale:NS,inject:' + inject;
const marked = 'const inspectorInject=' + inject + ';' +
  "if(typeof dshmAccepted==='function')Object.defineProperty(inspectorInject,'dshmAccepted',{get:dshmAccepted});" +
  'const unregister=ctx.slots.register({name:`shell.overlay`,id:ENTRY_ID,locale:NS,inject:inspectorInject';
const patches = {
  'client.js': ['68e40895b27fdd2c175260d5ed009a5a8cdaa16aad8f9e2dcc6ef7231cf75466', [[entry, guarded]]],
  'client.launcher.js': ['3ba102386ba46d910d96ea0fef2d6c940aae4cb7f6acac6479ffe011cf1b405c', [
    ['function registerInspectorLauncher(ctx,openPanel){', 'function registerInspectorLauncher(ctx,openPanel,dshmAccepted){'],
    [register, marked],
    ['listClassName:launcher_module_css_default.menu,anchorRef:trigger',
      'listClassName:launcher_module_css_default.menu+(' + eligible + "?' dshm-inspector-menu':''),anchorRef:trigger"],
    ['ref:trigger,type:`button`,className:launcher_module_css_default.launcher',
      "ref:trigger,'data-dshm-inspector-launcher':" + eligible + "?'':undefined,type:`button`,className:launcher_module_css_default.launcher"],
  ]],
  'client.page.js': ['83790ad03a16e2fea28cea17b51224a9ad835e51bcfb2069047ad99e7173043d', []],
};

export function nativeInspectorSource(name, source) {
  const [hash, changes] = patches[name];
  let stock = source;
  for (const [from, to] of changes) {
    if (stock.includes(to)) stock = stock.replace(to, () => from);
  }
  if (createHash('sha256').update(stock).digest('hex') !== hash) {
    throw new Error('[pack-core] unreviewed Inspector artifact ' + name);
  }
  let next = stock;
  for (const [from, to] of changes) {
    if (next.split(from).length !== 2) throw new Error('[pack-core] Inspector anchor changed ' + name);
    next = next.replace(from, () => to);
  }
  if (source !== stock && source !== next) throw new Error('[pack-core] partial Inspector patch ' + name);
  return next;
}

export function patchNativeInspector(stage, log = () => {}) {
  const dir = join(stage, 'node_modules/@deepseek-ai/dsh-experimental-inspector/lib');
  const changes = [];
  for (const name of Object.keys(patches)) {
    const file = join(dir, name);
    const source = readFileSync(file, 'utf8');
    const next = nativeInspectorSource(name, source);
    if (source !== next) changes.push({ file, next });
  }
  for (const { file, next } of changes) writeFileSync(file, next, 'utf8');
  log('[pack-core] verified Inspector launcher and window-local eligibility');
  return changes.length > 0;
}
