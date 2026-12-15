import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARK = '/* DSHM_NATIVE_PICKER */';

function replace(source, anchor, replacement, name) {
  const at = source.indexOf(anchor);
  if (at === -1 || source.indexOf(anchor, at + anchor.length) !== -1) {
    throw new Error(`[pack-core] Native picker anchor changed: ${name}`);
  }
  return source.slice(0, at) + replacement + source.slice(at + anchor.length);
}

/**
 * 同一语义位置在不同上游版本里的两种写法：恰好命中哪条就用哪条。
 *
 * 【为什么要两条】0.2.3-alpha.2 的模型菜单是 `react_dom.createPortal(...)` 直出；alpha.3
 * 改成内置 `Portal` 组件包一层，primitives 的别名也从 `_primitives` 变成 `_primitives_client`。
 * 只留旧锚点会在换版后直接抛错（本轮就是这样发现 alpha.3 已换形态的），所以把两种写法
 * 都列上：命中数必须恰好 1 条，否则仍判红 —— 不允许"两条都命中"或"一条都没命中"。
 */
function replaceOneOf(source, anchors, replacement, name) {
  const hits = anchors.flatMap((anchor) => source.split(anchor).slice(1).map(() => anchor));
  if (hits.length !== 1) {
    throw new Error(`[pack-core] Native picker anchor changed: ${name}（命中 ${hits.length}/${anchors.length}）`);
  }
  const at = source.indexOf(hits[0]);
  const text = typeof replacement === 'function' ? replacement(hits[0]) : replacement;
  return source.slice(0, at) + text + source.slice(at + hits[0].length);
}

function mode(source) {
  // 0.3.0-rc.2 的会话和输入栏共用 PresetPicker。复用其过滤结果和选中回调，
  // 仅隐藏 Web 菜单，保留 menuOpen 对 aria-expanded 与提示气泡的控制。
  if (source.includes('function PresetPicker(')) {
    const anchor = 'const menuOpen=open&&options.length>0;';
    source = replace(source, anchor, `${anchor}${MARK}
const dshmPickerAnchor=(0,react.useRef)(null);
const dshmModeMenu=window.__DSHM_NATIVE_PICKERS__?.usePicker(react,ready&&menuOpen,
  ()=>dshmPickerAnchor.current,()=>({rows:options.map(option=>{
    const text=presetDisplayText(option,t);
    return {key:option.id,label:text.name,detail:text.description??t("noDescription"),
      selected:option.id===state.current,disabled:state.busy,run:()=>selectPreset(option.id)};
  })}),closeMenu)??menuOpen;
`, 'shared mode picker');
    source = replace(source, 'Menu,{open:menuOpen,onClose:closeMenu,items:options.map(',
      'Menu,{open:dshmModeMenu,onClose:closeMenu,items:options.map(', 'shared mode visibility');
    return replace(source, 'type:`button`,className:classes.trigger,',
      'ref:dshmPickerAnchor,type:`button`,className:classes.trigger,', 'shared mode anchor');
  }
  const body = 'if(!main)return null;const characters=Array.from(label);const stagger=';
  source = replace(source, body, `${MARK}
const dshmPickerAnchor=(0,react.useRef)(null);
const dshmModeMenu=window.__DSHM_NATIVE_PICKERS__?.usePicker(react,main&&ready&&open&&options.length>0,
  ()=>dshmPickerAnchor.current,()=>({rows:options.map(option=>{
    const text=presetDisplayText(option,t);
    return {key:option.id,label:text.name,detail:text.description??t("noDescription"),
      selected:option.id===state.current,disabled:state.busy,run:()=>select(option.id)};
  })}),()=>setOpen(false))??open;
if(!main)return null;const characters=Array.from(label);const stagger=`, 'mode picker');
  source = replace(source, 'Menu,{open:open&&options.length>0,onClose:',
    'Menu,{open:dshmModeMenu&&options.length>0,onClose:', 'mode visibility');
  return replace(source, 'type:`button`,className:AgentPresetSeat_module_css_default.seat,',
    'ref:dshmPickerAnchor,type:`button`,className:AgentPresetSeat_module_css_default.seat,',
    'mode anchor');
}

function workspace(source) {
  source = replaceOneOf(source, [
    'const handleSelect=id=>{if(id===ADD_WORKSPACE){openDirectoryFlow();return}onPick(id)};',
    'const handleSelect=(0,react.useCallback)(id=>{if(id===ADD_WORKSPACE){openDirectoryFlow();return}onPick(id)},[onPick,openDirectoryFlow]);'
  ], (anchor) => `${anchor}${MARK}
const dshmWorkspaceMenu=window.__DSHM_NATIVE_PICKERS__?.usePicker(react,
  open&&!addIsTheOnlyEntry&&(!menuIsEmpty||workspaceSnapshot.phase==="pending"),
  ()=>anchorRef?.current,()=>({
    search:showSearch?t("picker.search"):"",query,
    empty:t("picker.noResults"),status:workspaceSnapshot.phase==="pending"?t("picker.loading"):"",
    onSearch:setQuery,
    rows:[
      ...matching.map(({id,title,suffix})=>({key:String(id),label:title,detail:suffix,
        selected:id===selectedId,disabled:flowBusy,run:()=>handleSelect(id)})),
      ...addEntries.map(entry=>({key:String(entry.id),label:entry.label,disabled:entry.disabled,
        run:()=>handleSelect(entry.id)}))
    ]
  }),onClose)??open;
`, 'workspace picker');
  source = replace(source, 'Menu,{open:open&&!addIsTheOnlyEntry&&!menuIsEmpty,anchor:null,items',
    'Menu,{open:dshmWorkspaceMenu&&!addIsTheOnlyEntry&&!menuIsEmpty,anchor:null,items', 'workspace visibility');
  return replace(source, '),open&&!addIsTheOnlyEntry&&!menuIsEmpty&&workspaceSnapshot.phase===',
    '),dshmWorkspaceMenu&&!addIsTheOnlyEntry&&!menuIsEmpty&&workspaceSnapshot.phase===', 'workspace loading hint');
}

const modelPage = String.raw`${MARK}
const dshmModelPage=()=>{
  if(pane.kind==="detail")return null;
  if(pane.kind==="root"){
    const rows=[{key:"models",label:t("menu.model"),detail:modelLabel,stay:true,drill:true,run:()=>drill(MODEL_PANE)}];
    if(reasoning!==void 0)rows.push({key:"effort",label:t("menu.effort"),detail:effortLabel,stay:true,drill:true,
      run:()=>drill(EFFORT_PANE)});
    const extensions=renderSlot("conversation.input.model.options",{...controls,openPane:pane=>drill({kind:"detail",pane})});
    if((0,react.Children.count)(extensions)>0)rows.push({key:"extensions",label:t("native.more"),stay:true,
      drill:true,run:fallback=>fallback()});
    return {title:t("menu.aria"),rows};
  }
  const rows=currentChoice===void 0?[]:[{key:"back",label:"‹ "+t("menu.aria"),stay:true,run:()=>back(pane)}];
  if(pane.kind==="effort"){
    for(const level of effortChoices)rows.push({key:level.key,label:level.label,disabled:busy,
      selected:effectiveEffort===level.effort,run:()=>chooseEffort(level.effort)});
    return {title:t("menu.effort"),empty:t("empty.efforts"),rows};
  }
  const diagnostics=[];
  if(state.status==="loading")diagnostics.push(t("status.loading"));
  if(state.error!==null&&lastActionRef.current==="load")diagnostics.push(t("error.action",{message:state.error}));
  for(const failure of state.failures)diagnostics.push(t("warning.groupLoad",{
    name:failure.id==="deepseek-account"?t("provider.account"):failure.name,message:failure.message
  }));
  if(state.error!==null&&lastActionRef.current==="load"||state.failures.length>0){
    rows.push({key:"reload",label:t("action.reload"),stay:true,disabled:busy,run:reload});
  }
  for(const group of filteredGroups)for(const model of group.models){
    rows.push({key:JSON.stringify([group.id,model.id]),label:model.name,group:group.provider.name,
      disabled:busy,selected:state.current?.provider===group.id&&state.current.model===model.id,
      run:()=>choose({provider:group.id,model:model.id})});
  }
  return {title:t("menu.model"),search:showSearch?t("search.placeholder"):"",query,onSearch:changeQuery,
    empty:t(choices.length===0?"empty.models":"search.empty"),status:diagnostics.join("\n"),rows};
};
const dshmModelMenu=window.__DSHM_NATIVE_PICKERS__?.usePicker(react,available&&open,()=>triggerRef.current,
  dshmModelPage,()=>close(true))??open;
if(!available)return null;
`;

function model(source) {
  source = replace(source, 'if(!available)return null;const show=()=>', 'const show=()=>', 'model available guard');
  source = replace(source, 'const onBlur=event=>{if(pane.kind===`detail`',
    'const onBlur=event=>{if(window.__DSHM_NATIVE_PICKERS__?.owns(triggerRef.current))return;if(pane.kind===`detail`',
    'model blur lifecycle');
  const body = 'return(0,react_jsx_runtime.jsxs)(`div`,{ref:rootRef,className:ModelSelect_module_css_default.root';
  source = replace(source, body, modelPage + body, 'model picker');
  source = replaceOneOf(source, [
    'open&&(0,react_jsx_runtime.jsx)(Portal,{children:(0,react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives_client.MenuSurface,',
    'open&&(0,react_dom.createPortal)((0,react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.MenuSurface,'
  ], 'dshmModelMenu&&(0,react_jsx_runtime.jsx)(Portal,{children:(0,react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives_client.MenuSurface,',
    'model visibility');
  source = replace(source, 'const zh={"provider.account":', 'const zh={"native.more":`更多模型选项`,"provider.account":', 'model Chinese label');
  return replace(source, 'const en={"provider.account":', 'const en={"native.more":`More model options`,"provider.account":', 'model English label');
}

const pickers = new Map([
  ['agent-preset', mode], ['workspace', workspace], ['model-selection', model]
]);

export function patchNativePickerSource(name, source) {
  const patch = pickers.get(name);
  if (!patch) throw new Error('Unknown native picker: ' + name);
  return source.includes(MARK) ? source : patch(source);
}

export function patchNativeWebPickers(stage, log) {
  for (const name of pickers.keys()) {
    const path = join(stage, 'node_modules', '@deepseek-ai', `dsh-client-ui-${name}`, 'lib', 'client.js');
    const source = readFileSync(path, 'utf8');
    const patched = patchNativePickerSource(name, source);
    if (source !== patched) {
      writeFileSync(path, patched);
      log(`[pack-core] Native picker: ${name}`);
    }
  }
}
