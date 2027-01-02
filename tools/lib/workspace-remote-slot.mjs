/*
 * 主界面侧栏「工作区 / 会话」槽位扩展（2026-12-19）。
 *
 * 上游 dsh-client-ui-workspace 的 WorkspaceBrowser 是单一 slot 实现，没有给插件
 * 预留列表底部的扩展位。这里只加一个子槽位 `sidebar.workspaces.remoteHosts`：
 *   · 声明在 sidebar.workspaces 的子槽位表里（list, root）；
 *   · 在 listArea 内、SessionTree 之后渲染它（只在宽侧栏且未搜索时渲染）。
 * 插件 dshm-host-switch 用它把其它已配对主机的「工作区 / 会话」映射到本地列表下方。
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RELATIVE = 'dsh-client-ui-workspace/lib/client.js';
const MARKER = 'DSHM_REMOTE_HOSTS_SLOT';
const DECL_ANCHOR = 'children:{"sidebar.workspaces.directoryFlow":{kind:`single`,scope:`root`},';
const LIST_ANCHOR = '"data-sidebar-list-area":``,children:wide&&(normalizedQuery!==``?';
const LIST_TAIL_ANCHOR = 'onSessionRevealed:acknowledgeSessionReveal,home,t}))}),workspaceActionRequest!==null';

function edit(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) {
    throw new Error('workspace remote slot patch anchor missing/duplicated: ' + anchor.slice(0, 120));
  }
  return source.replace(anchor, () => replacement);
}

/** 纯函数变换，便于离线门禁直接断言。 */
export function workspaceRemoteSlotSource(source) {
  if (typeof source !== 'string' || source.length === 0) throw new Error('workspace source is empty');
  if (source.includes(MARKER)) return source;
  let out = edit(source, DECL_ANCHOR,
    DECL_ANCHOR.slice(0, -1) + `,"sidebar.workspaces.remoteHosts":{kind:\`list\`,scope:\`root\`},/*${MARKER}*/`);
  if (source.includes('"data-sidebar-list-area":``,children:[')) {
    /* 0.4.0-rc.1：listArea 的 children 改为数组，直接在末尾追加 remoteHosts 槽位。 */
    const tailNew = 'onSessionRevealed:acknowledgeSessionReveal,home,t}))]}),workspaceActionRequest!==null';
    return edit(out, tailNew,
      'onSessionRevealed:acknowledgeSessionReveal,home,t})),wide&&normalizedQuery===``&&renderSlot(\`sidebar.workspaces.remoteHosts\`,{wide})]}),workspaceActionRequest!==null');
  }
  out = edit(out, LIST_ANCHOR,
    `"data-sidebar-list-area":\`\`,children:[wide&&(normalizedQuery!==\`\`?`);
  out = edit(out, LIST_TAIL_ANCHOR,
    `onSessionRevealed:acknowledgeSessionReveal,home,t})),normalizedQuery===\`\`&&wide&&renderSlot(\`sidebar.workspaces.remoteHosts\`,{wide})]}),workspaceActionRequest!==null`);
  return out;
}

export function patchWorkspaceRemoteSlot(stage) {
  const file = join(stage, 'node_modules', '@deepseek-ai', RELATIVE);
  const source = readFileSync(file, 'utf8');
  if (source.includes(MARKER)) return false;
  const candidate = workspaceRemoteSlotSource(source);
  const temporary = file + '.' + MARKER + '.tmp';
  writeFileSync(temporary, candidate);
  renameSync(temporary, file);
  return true;
}
