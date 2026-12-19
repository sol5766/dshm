// Replay the import controls with an in-memory picker. The doubles have no upload or session creation API.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

function method(text, name) {
  const start = text.indexOf('  private ' + name + '(');
  const end = text.indexOf('\n  }',start);
  assert.ok(start >= 0 && end > start, name);
  return text.slice(start, end + 4);
}

async function replay(text) {
  const methods = ['sourceColor','SourceTab','Action','async pickFile','async addWorkspace','dropData','drop','tabKey']
    .map(name => method(text,name)).join('\n');
  const keys = ['KEYCODE_DPAD_LEFT','KEYCODE_DPAD_RIGHT','KEYCODE_MOVE_HOME','KEYCODE_MOVE_END'];
  const actions = [], picker = { outcome:'cancelled', uris:[] }, folder = { outcome:'picked', path:'/other', reason:'fallback' };
  let control;
  const ui = runInNewContext(stripTypeScriptTypes('new (class {\n' + methods + '\n})()'), {
    $r: key=>key, Color: {Transparent:'clear'}, Fs:{SECONDARY:14,COMPACT:13,CAPTION:12}, Radius:{S:8,M:12},
    ButtonType:{}, ButtonStyleMode:{}, HoverEffect:{None:'none'}, FontWeight:{Medium:500,Normal:400},
    KeyType:{Down:1}, KeyCode:Object.fromEntries(keys.map((k,i)=>[k,i+1])),
    DESKTOP_HAIRLINE_BORDER:0.5, desktopFocusBox() {}, clearTimeout() {},
    desktopDroppedFiles:v=>v, DragResult:{DRAG_FAILED:'invalid',DRAG_SUCCESSFUL:'valid'},
    Button() {
      control={};
      return new Proxy({}, {get:(_,key)=>function(value) {
        if(key==='border') delete control.borderRadius;
        control[key]=value;
        return this;
      }});
    },
    PickOutcome:{CANCELLED:'cancelled',PICKED:'picked'},
    pickDocumentUris:async (_,n,types)=>{assert.equal(n,1);assert.deepEqual([...types],['.zip']);return picker;},
    pickFolder:async ()=>folder
  });
  let editable = true, active = true;
  ui.getUIContext = ()=>({ getHostContext:()=>({}),getFocusController:()=>({requestFocus:id=>actions.push(id)}) });
  const session = ui.session = {account:false, editable:()=>editable, canSubmit:()=>false,
    binding:{directory:()=> 'native:1'},chooseSource(account){ this.account=account; },
    beginSelection:()=>editable ? 1:0, finishSelection:(_,err)=>actions.push(err||'cancel'),
    selectionCurrent:()=>active, acceptArchive:async (_,uri)=>actions.push(uri),
    adoptDirectory:async (_,grant,path)=>{actions.push(path);return true;}};
  ui.Action('desktopChatSubmit','import',true,false,()=>{});
  assert.equal(control.enabled,false,'no source must not submit');
  assert.deepEqual([control.height,control.borderRadius,control.fontSize],[36,12,14]);
  ui.Action('desktopChatSignIn','login',false,true,()=>{});
  assert.deepEqual([control.height,control.borderRadius,control.fontSize],[28,8,12]);
  ui.SourceTab(false);
  assert.deepEqual([control.height,control.fontSize,control.accessibilitySelected],[30,14,true]);
  editable = false;
  ui.SourceTab(true);
  assert.equal(control.enabled,false,'unknown outcome freezes source controls');
  editable = true;
  await ui.pickFile();
  assert.deepEqual(actions.splice(0),['cancel']);
  picker.outcome='picked';picker.uris=['file://fixture.zip'];
  active=false;
  await ui.pickFile();
  assert.deepEqual(actions,[],'late file result');
  active=true;
  const drop = data=>{
    let verdict;
    ui.drop({getData:()=>data,setResult:v=>{verdict=v;}});
    return verdict;
  };
  assert.equal(drop({hasFolder:true,uris:[]}), 'invalid');
  assert.equal(drop({hasFolder:false,uris:['file://first','file://other']}), 'invalid');
  assert.equal(drop({hasFolder:false,uris:picker.uris}), 'valid');
  assert.deepEqual(actions.splice(0),['not-zip','not-zip','file://fixture.zip']);
  await ui.addWorkspace();
  assert.deepEqual(actions.splice(0),['workspace-not-found'],'never silently create the system fallback');
  folder.reason='';folder.path='/chosen';
  await ui.addWorkspace();
  assert.deepEqual(actions.splice(0),['/chosen']);
  assert.equal(ui.tabKey({type:1,keyCode:3}),true);
  assert.ok(session.account);
  assert.deepEqual(actions.splice(0),['desktopChatSourceAccount']);
  await ui.pickFile();
  assert.deepEqual(actions,[]);
  assert.ok(text.includes("this.Action('desktopChatSubmit'") && text.includes('this.session.submit();'));
  assert.equal(text.split('this.session.submit();').length,2,'only one submit binding');
}

export async function checkChatImportDialog(root,selfTest) {
  const source = readFileSync(join(root,'entry/src/main/ets/desktop/DesktopChatImport.ets'),'utf8').replaceAll('\r\n','\n');
  await replay(source);
  if(selfTest) for (const [needle, replacement] of [
    ['this.session.canSubmit()', 'true'], ['.borderRadius(small ? Radius.S : Radius.M)', '.borderRadius(0)'],
    ['this.session.editable()).accessibilitySelected', 'true).accessibilitySelected'],
    ['picked.outcome === PickOutcome.PICKED && !picked.reason','picked.outcome === PickOutcome.PICKED'],
    ['files.uris.length !== 1','false'],['if (!this.session.selectionCurrent(ticket)) { return; }','']
  ]) {
    const mutant=source.replace(needle,replacement);
    assert.notEqual(mutant,source,needle);
    await assert.rejects(replay(mutant),assert.AssertionError,needle);
  }
}
