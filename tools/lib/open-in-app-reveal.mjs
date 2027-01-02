import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { coreVersionOfStage } from './post-startup-imports.mjs';

const RELATIVE = 'dsh-client-ui-open-in-app/lib/client.js';
const A2_PAIR = {
  original: '5096cbbea51c6d0eaa2c5e0fa93495162a27c3b441af302950d830de66e94e3a',
  patched: 'b7d2046546c9872358b27d726ed958f1dd1d1351f27b1975604059379e9528e9',
};
const A3_PAIR = {
  original: '4631308fb0263a2750f19bda9f94ebd2a7f85be3bd1f6cf19333b27b1038d1f8',
  patched: 'e4c72e572193053823c82892da86f0ccdae410e5cb1f13a2e8751ff9c478e801',
};
// 两个版本锚点逐字相同（a3 上游只把 primitives import 换成 /client 子路径，reveal 语义未动）。
const VERSIONS = {
  /* 0.4.0-rc.1：fileMenu 增加 isLocal 判定、image resolvePath 增加 hostId 参数；补丁锚点随形适配。 */
  '0.4.0-rc.1': {
    original: '2e0de86bfe9788519a5305f73b3c40f1d3d1b3921df21e7c971913b7f4d062cf',
    patched: '6d5a22b1eeddb6ccbea8970f0df33622d2c74d70cf552d88f6f66b3087c98998',
  },
  '0.2.3-alpha.2': A2_PAIR,
  '0.2.3-alpha.3': A3_PAIR,
  // rc.4 与 rc.2 的上游 client.js 逐字节相同。
  '0.3.0-rc.5': {
    original: 'f6560387ffe09f02fad9a516fa5dbaa710d1a90edc43650a9ec7002a1fd5a78f',
    patched: 'd5c6b74cd16bee29d93a50cbfc748c2c9fe3386d76377177187f9bd743e5fa1a',
  },
  '0.3.0-rc.4': {
    original: 'f6560387ffe09f02fad9a516fa5dbaa710d1a90edc43650a9ec7002a1fd5a78f',
    patched: 'd5c6b74cd16bee29d93a50cbfc748c2c9fe3386d76377177187f9bd743e5fa1a',
  },
  // rc.2 与 rc.1 的上游 client.js 逐字节相同。
  '0.3.0-rc.2': {
    original: 'f6560387ffe09f02fad9a516fa5dbaa710d1a90edc43650a9ec7002a1fd5a78f',
    patched: 'd5c6b74cd16bee29d93a50cbfc748c2c9fe3386d76377177187f9bd743e5fa1a',
  },
  '0.3.0-rc.1': {
    original: 'f6560387ffe09f02fad9a516fa5dbaa710d1a90edc43650a9ec7002a1fd5a78f',
    patched: 'd5c6b74cd16bee29d93a50cbfc748c2c9fe3386d76377177187f9bd743e5fa1a',
  },
};

function hash(source) {
  return createHash('sha256').update(source).digest('hex');
}

function edit(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) {
    throw new Error('Expected exactly one open-in-app reveal patch anchor: ' + anchor.slice(0, 100));
  }
  return source.replace(anchor, () => replacement);
}

export function openInAppRevealSource(source) {
  let out = edit(source, 'function registerContextMenus(ctx,paths,t,directories,report){',
    'function registerContextMenus(ctx,paths,t,directories,report){'
    + 'const __dshmRevealBridge=()=>{try{const b=globalThis.__DSHM_BRIDGES__;return b!==null&&typeof b==="object"&&typeof b.openFileLocation==="function"}catch(_e){return false}};'
    + 'const __dshmRevealBridgeRun=p=>{try{const b=globalThis.__DSHM_BRIDGES__;return b.openFileLocation(p)==="ok"?{kind:"revealed"}:{kind:"failed",failure:"revealError"}}catch(_e){return {kind:"failed",failure:"revealError"}}};');
  out = edit(out, 'disabled:paths.desktop.getSnapshot()!==true,run:()=>open(absolutePath,`reveal`)',
    'disabled:paths.desktop.getSnapshot()!==true&&!__dshmRevealBridge(),run:()=>paths.desktop.getSnapshot()===true?open(absolutePath,`reveal`):report(__dshmRevealBridgeRun(absolutePath))');
  const desktopOld = 'const desktop=paths.desktop.getSnapshot()===true&&available;';
  const desktopNew = 'const desktop=isLocal&&paths.desktop.getSnapshot()===true&&available;';
  const desktopAnchor = out.includes(desktopNew) ? desktopNew : desktopOld;
  out = edit(out, desktopAnchor,
    desktopAnchor + 'const revealable=available&&(desktop||__dshmRevealBridge());');
  out = edit(out, 'disabled:!desktop,...absolutePath===void 0?{}:{run:()=>open(absolutePath,`reveal`)}',
    'disabled:!revealable,...absolutePath===void 0?{}:{run:()=>desktop?open(absolutePath,`reveal`):report(__dshmRevealBridgeRun(absolutePath))}');
  const localOld = 'const local=path!==void 0&&sessionId!==void 0&&paths.desktop.getSnapshot()===true?await resolvePath(sessionId,path,signal):void 0;';
  const localNew = 'const local=path!==void 0&&sessionId!==void 0&&paths.desktop.getSnapshot()===true?await resolvePath(sessionId,void 0,path,signal):void 0;';
  const localCall = out.includes(localNew) ? 'await resolvePath(sessionId,void 0,path,signal)' : 'await resolvePath(sessionId,path,signal)';
  out = edit(out, out.includes(localNew) ? localNew : localOld,
    'const local=path!==void 0&&sessionId!==void 0&&(paths.desktop.getSnapshot()===true||__dshmRevealBridge())?' + localCall + ':void 0;');
  out = edit(out, 'disabled:local===void 0,...local!==void 0?{run:()=>open(local,`reveal`)}:{}',
    'disabled:local===void 0,...local!==void 0?{run:()=>paths.desktop.getSnapshot()===true?open(local,`reveal`):report(__dshmRevealBridgeRun(local))}:{}');
  out = edit(out, 'const manager=directories.apps.getSnapshot()?.find(id=>[`finder`,`explorer`,`filemanager`].includes(id));return[{id:`reveal`,icon:{key:`open-in-app.reveal`},label:fileManager(),disabled:manager===void 0,failureLabel:t(`path.revealError`),...manager===void 0?{}:{run:async()=>{const outcome=await directories.launch(manager,path);report(outcome.kind===`failed`?{kind:`failed`,failure:`revealError`}:outcome)}}}]',
    'const manager=directories.apps.getSnapshot()?.find(id=>[`finder`,`explorer`,`filemanager`].includes(id));return[{id:`reveal`,icon:{key:`open-in-app.reveal`},label:fileManager(),disabled:manager===void 0&&!__dshmRevealBridge(),failureLabel:t(`path.revealError`),...manager===void 0?{...(__dshmRevealBridge()?{run:()=>report(__dshmRevealBridgeRun(path))}:{})}:{run:async()=>{const outcome=await directories.launch(manager,path);report(outcome.kind===`failed`?{kind:`failed`,failure:`revealError`}:outcome)}}}]');
  return out;
}

export function patchOpenInAppReveal(stage) {
  const version = coreVersionOfStage(stage);
  const pair = VERSIONS[version];
  if (!pair) {
    throw new Error('No open-in-app reveal layout registered for core version ' + version
      + '; review the upstream diff before repacking');
  }
  const file = join(stage, 'node_modules', '@deepseek-ai', RELATIVE);
  const source = readFileSync(file, 'utf8');
  const digest = hash(source);
  /* 宿主启动时 patchOpenInAppRevealRuntime() 会把已打补丁的文件升级为「桥优先」变体；
     host 测试直接复用 dist/core/work 跑过之后，这里必须接受该变体，避免二次打包失败。 */
  const runtimeUpgraded = new Set([
    'b20ac9550f4719536a151783ce9e814bcc8fcb90a6797bc27055e14633746013',
    /* 0.4.0-rc.1 布局经 main.js 的桥优先升级后的整包 sha256。 */
    '1ee012cb20ad4f9ff29f7e79f8accae6d8589b687c19ad8ae2740d5bdb507416',
  ]);
  if (digest === pair.patched || runtimeUpgraded.has(digest)) return;
  if (digest !== pair.original) {
    throw new Error('Review upstream open-in-app reveal behavior: ' + RELATIVE);
  }
  const candidate = openInAppRevealSource(source);
  if (hash(candidate) !== pair.patched) {
    throw new Error('Open-in-app reveal patch output changed (got ' + hash(candidate) + '): ' + RELATIVE);
  }
  const temporary = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(temporary, candidate);
  renameSync(temporary, file);
}
