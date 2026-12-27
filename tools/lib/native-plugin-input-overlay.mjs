import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export const nativePluginInputOverlayFile =
  'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

const COMPONENT_ANCHOR = 'const InputBar=(0,react.memo)(function InputBar({';
const SLOT_ANCHOR = 'children:renderSlot(`conversation.input.overlay`,{})';
const COMPONENT_MARK = '/* DSHM_NATIVE_INPUT_OVERLAY_COMPONENT */';
const BINDING_MARK = '/* DSHM_NATIVE_INPUT_OVERLAY_BINDING */';
const SLOT_MARK = '/* DSHM_NATIVE_INPUT_OVERLAY_SLOT */';
const REACT_DOM_BINDING = 'let react_dom=require("react-dom")';
const REACT_JSX_BINDING = 'let react_jsx_runtime=require("react/jsx-runtime")';
const INPUT_OVERLAY_HORIZONTAL_GUTTER = 16;
const INPUT_OVERLAY_VERTICAL_GUTTER = 16;
const INPUT_OVERLAY_BOTTOM_GUTTER = 48;

/** stock `div.trailing > div.standardControls` 里的右槽表达式（全文件唯一）。 */
const RIGHT_SLOT_ANCHOR = 'input===void 0||sessionId===void 0?null:renderSlot(`conversation.input.right`,{})';
const RIGHT_SLOT_MARK = '/* DSHM_NATIVE_INPUT_RIGHT_SLOT */';
/**
 * input-overlay 模式下 stock 右槽必须让位：右槽改由浮层 portal 里的容器承载，
 * 否则同一批插件控件会在被隐藏的正文里再挂一次（双份 React 子树 + 双份副作用）。
 * 条件与浮层组件自身 `enabled` 对齐：模式 + 同一会话；其余情况逐字保留原调用。
 */
const RIGHT_SLOT_PATCH = `${RIGHT_SLOT_MARK}input===void 0||sessionId===void 0?null:`
  + 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`input-overlay`'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__?null:'
  + 'renderSlot(`conversation.input.right`,{})';

/** stock `div.leading` 末尾的左槽表达式（全文件唯一）。 */
const LEFT_SLOT_ANCHOR = 'input===void 0||sessionId===void 0?null:renderSlot(`conversation.input.left`,{})';
const LEFT_SLOT_MARK = '/* DSHM_NATIVE_INPUT_LEFT_SLOT */';
/**
 * 左槽与右槽同一口径：input-overlay 模式下 stock 的左槽让位，改由浮层 portal 里的容器承载，
 * 否则同一批插件控件会在被隐藏的正文里再挂一次（双份 React 子树 + 双份副作用）。
 */
const LEFT_SLOT_PATCH = `${LEFT_SLOT_MARK}input===void 0||sessionId===void 0?null:`
  + 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`input-overlay`'
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__?null:'
  + 'renderSlot(`conversation.input.left`,{})';

/**
 * 右槽容器右内边距：上游 `.standardControls` 自身无 padding，槽位与模型之间的 12px
 * 由原生外层 trailing gap 提供，这里必须为 0（否则与原生占位双算成 18/14）。
 */
const INPUT_RIGHT_PADDING = 0;
/** 左槽容器左内边距：上游 `.tools`/`.modes` 槽位自身无 padding，置 0。 */
const INPUT_LEFT_PADDING = 0;
/** 上游 `.standardControls { display:flex; align-items:center; gap:12px }`：固定 12，不随紧凑变 8。 */
const INPUT_RIGHT_CONTENT_GAP = 12;
/** 无真实上游证据时的左槽内间距：不猜 12/8，保持原行为（无 gap）。 */
const INPUT_LEFT_CONTENT_GAP_FALLBACK = 0;
/**
 * 输入区的两个插件侧槽。两个槽走**同一套**落位与快照实现（`data-*` 属性、预留矩形全局、
 * 内边距各不相同），差别只在贴左边还是贴右边、由原生工具栏的哪一段预留。
 */
const INPUT_SIDES = [
  { key: 'right', attr: 'data-dshm-native-input-right', content: 'data-dshm-native-input-right-content',
    anchorGlobal: '__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__', padding: INPUT_RIGHT_PADDING },
  { key: 'left', attr: 'data-dshm-native-input-left', content: 'data-dshm-native-input-left-content',
    anchorGlobal: '__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__', padding: INPUT_LEFT_PADDING }
];
/** 预留宽度与“内容 + 内边距”的允许误差（亚像素布局）。 */
const INPUT_RIGHT_EDGE_TOLERANCE = 0.5;
/** 真实指针按下的授权窗口；过期后 `submit()` 一律拒绝。 */
const INPUT_RIGHT_PRESS_TTL_MS = 3000;
/** 右槽暂存文本上限（与原生插入侧同量级，避免异常大包）。 */
const INPUT_RIGHT_STAGED_MAX = 4096;
const PREVIOUS_SLOT_PATCH = '/* DSHM_NATIVE_INPUT_OVERLAY_SLOT */children:globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__'
  + '===`input-overlay`&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '?(0,react_jsx_runtime.jsx)(DshmNativeInputOverlay,{sessionId,useInput,inputActions,renderSlot})'
  + ':renderSlot(`conversation.input.overlay`,{})';

// 页脚的详情卡和输入浮层都可能通过 createPortal 直挂 body。页脚文档只跳过输入浮层，
// 让输入区自己的文档持有该实例，避免遮挡页脚详情或在页脚重复执行插件副作用。
const SLOT_PREFIX = SLOT_MARK + 'children:';
const SLOT_PATCH = SLOT_PREFIX + 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`sidebar-footer`?null:'
  + PREVIOUS_SLOT_PATCH.slice(SLOT_PREFIX.length);
const SLOT_CONTAINER = 'className:InputBar_module_css_default.overlayAnchor,"data-composer-overlay":true,';

/**
 * 撤销本模块已知的三块注入，回到上游原文（供下一次重新注入）。
 * 只认我们自己写下的逐字产物：任一锚点对不上就显式抛错，绝不静默跳过。
 * @param source - 可能已打过补丁的 stock `client.js` 源文本。
 * @returns 未打补丁的源文本。
 */
function unapplyPatches(source) {
  let out = source.split(RIGHT_SLOT_PATCH).join(RIGHT_SLOT_ANCHOR);
  out = out.split(LEFT_SLOT_PATCH).join(LEFT_SLOT_ANCHOR);
  const markers = out.split(SLOT_MARK).length - 1;
  if (markers > 0) {
    const versions = [SLOT_PATCH, PREVIOUS_SLOT_PATCH].filter(slot => out.includes(SLOT_CONTAINER + slot + '}'));
    if (markers !== 1 || versions.length !== 1) {
      throw new Error('[pack-core] Native input-overlay stock slot patch changed or duplicated');
    }
    out = out.replace(versions[0], () => SLOT_ANCHOR);
  }
  if (!out.includes(SLOT_CONTAINER + SLOT_ANCHOR + '}')) {
    throw new Error('[pack-core] Native input-overlay stock slot anchor changed: expected InputBar overlay container');
  }
  const bindingStart = out.indexOf(BINDING_MARK);
  if (bindingStart >= 0) {
    const anchorAt = out.indexOf(COMPONENT_ANCHOR, bindingStart);
    if (anchorAt < 0) {
      throw new Error('[pack-core] Native input-overlay refresh anchor changed: missing InputBar anchor');
    }
    out = out.slice(0, bindingStart) + out.slice(anchorAt);
  }
  return out;
}

function replaceUnique(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const count = source.split(anchor).length - 1;
  if (count !== 1) {
    throw new Error(`[pack-core] Native input-overlay ${label} anchor changed: hits=${count}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

function readDshmNativeInput() {
  const state = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_STATE__;
  if (state !== null && typeof state === 'object' && typeof state.sessionId === 'string'
    && typeof state.draft === 'string' && Number.isSafeInteger(state.draftRev)
    && typeof state.busy === 'boolean') return state;
  return EMPTY_DSHM_INPUT;
}

function subscribeDshmNativeInput(listener) {
  const handle = () => listener();
  window.addEventListener('dshm-native-input-overlay-state', handle);
  return () => window.removeEventListener('dshm-native-input-overlay-state', handle);
}

function dshmFiberFor(node) {
  const keys = Object.keys(node);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].startsWith('__reactFiber$') || keys[i].startsWith('__reactInternalInstance$')) return node[keys[i]];
  }
  return null;
}

function dshmBelongsToOverlay(node, owner) {
  let fiber = dshmFiberFor(node);
  for (let depth = 0; fiber !== null && depth < 256; depth++) {
    if (fiber.stateNode === owner) return true;
    if (fiber.tag === 3) return false;
    fiber = fiber.return;
  }
  return false;
}

function dshmPortalOwnedByOverlay(portal, owner) {
  if (dshmBelongsToOverlay(portal, owner)) return true;
  if (typeof portal.querySelectorAll !== 'function') return false;
  const descendants = portal.querySelectorAll('*');
  for (let i = 0; i < descendants.length; i++) {
    if (dshmBelongsToOverlay(descendants[i], owner)) return true;
  }
  return false;
}

function dshmHideUnownedCardChildren(root) {
  if (root === null || root.children === undefined) return;
  const children = root.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (dshmBelongsToOverlay(child, root)) continue;
    if (child.style !== undefined && typeof child.style.setProperty === 'function') {
      child.style.setProperty('display', 'none', 'important');
      child.style.setProperty('visibility', 'hidden', 'important');
    }
    if (typeof child.setAttribute === 'function') child.setAttribute('aria-hidden', 'true');
  }
}

function dshmSafeDomPortalFallback(portal, cardRect) {
  const candidate = portal.matches('[role="dialog"],[role="listbox"],[role="menu"],[popover]')
    ? portal : portal.querySelector('[role="dialog"],[role="listbox"],[role="menu"],[popover]');
  if (candidate === null || candidate.getAttribute('aria-modal') === 'true') return false;
  const bounds = candidate.getBoundingClientRect();
  const viewportArea = Math.max(1, window.innerWidth * window.innerHeight);
  const candidateArea = Math.max(0, bounds.width * bounds.height);
  if (candidateArea >= viewportArea * 0.35 || bounds.width <= 0 || bounds.height <= 0) return false;
  const horizontalGap = Math.max(0, Math.max(cardRect.left - bounds.right, bounds.left - cardRect.right));
  const verticalGap = Math.max(0, Math.max(cardRect.top - bounds.bottom, bounds.top - cardRect.bottom));
  return horizontalGap <= 600 && verticalGap <= 600;
}

function dshmFixedContainingBlock(element) {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.transform !== 'none' || style.perspective !== 'none' || style.filter !== 'none'
      || /paint|layout|strict|content/.test(style.contain)
      || /transform|perspective|filter/.test(style.willChange)) return parent;
  }
  return null;
}

function dshmSetViewportRect(element, left, top, width, height) {
  const containing = dshmFixedContainingBlock(element);
  let scaleX = 1;
  let scaleY = 1;
  let originX = 0;
  let originY = 0;
  if (containing !== null) {
    const rect = containing.getBoundingClientRect();
    scaleX = containing.offsetWidth > 0 ? rect.width / containing.offsetWidth : 1;
    scaleY = containing.offsetHeight > 0 ? rect.height / containing.offsetHeight : 1;
    if (!Number.isFinite(scaleX) || scaleX <= 0) scaleX = 1;
    if (!Number.isFinite(scaleY) || scaleY <= 0) scaleY = 1;
    originX = rect.left + containing.clientLeft * scaleX - containing.scrollLeft * scaleX;
    originY = rect.top + containing.clientTop * scaleY - containing.scrollTop * scaleY;
  }
  element.style.position = 'fixed';
  element.style.right = 'auto';
  element.style.bottom = 'auto';
  element.style.left = `${(left - originX) / scaleX}px`;
  element.style.top = `${(top - originY) / scaleY}px`;
  element.style.width = `${width / scaleX}px`;
  if (height !== undefined) element.style.height = `${height / scaleY}px`;
  element.style.maxWidth = `${Math.max(0, window.innerWidth - INPUT_OVERLAY_HORIZONTAL_GUTTER) / scaleX}px`;
  element.style.maxHeight = `${Math.max(0, window.innerHeight - INPUT_OVERLAY_VERTICAL_GUTTER - INPUT_OVERLAY_BOTTOM_GUTTER) / scaleY}px`;
}

function dshmSetViewportPosition(element, left, top, width) {
  dshmSetViewportRect(element, left, top, width, undefined);
}

/** 侧槽元数据（右 / 左）；未知 key 返回 null，由调用方按“不预留空间”处理。 */
function dshmSideMeta(side) {
  for (let i = 0; i < INPUT_SIDES.length; i++) {
    if (INPUT_SIDES[i].key === side) return INPUT_SIDES[i];
  }
  return null;
}

/**
 * 只读上游真实 `.modes` / `.tools` 的 computed gap（两者同属一条容器查询规则，12px / 8px），
 * 作为左槽内容间距证据；不自行推算断点或外框宽度。找不到真实节点、无 computed style、
 * 值不是 12/8 一律返回 0（不猜、不改 gap）。
 * @param classMap - 打包模块里的 `InputBar_module_css_default`（提供 `.modes` / `.tools` 哈希类名）。
 * @returns 12 / 8 / 0。
 */
function dshmLeftContentGap(classMap) {
  try {
    if (classMap === null || classMap === undefined || typeof classMap !== 'object'
      || typeof document === 'undefined' || document === null || typeof document.querySelector !== 'function'
      || typeof getComputedStyle !== 'function') {
      return INPUT_LEFT_CONTENT_GAP_FALLBACK;
    }
    const appRoot = typeof document.getElementById === 'function' ? document.getElementById('root') : null;
    const scope = appRoot !== null && appRoot !== undefined && typeof appRoot.querySelector === 'function'
      ? appRoot : document;
    for (const key of ['modes', 'tools']) {
      const className = classMap[key];
      if (typeof className !== 'string' || className.length === 0) continue;
      const node = scope.querySelector('.' + className);
      if (node === null || node === undefined) continue;
      const computed = getComputedStyle(node);
      if (computed === null || computed === undefined) continue;
      const raw = typeof computed.columnGap === 'string' && computed.columnGap.length > 0
        ? computed.columnGap : computed.gap;
      const match = /^(\d+(?:\.\d+)?)px$/.exec(String(raw === undefined || raw === null ? '' : raw).trim());
      if (match === null) continue;
      const gap = Number(match[1]);
      if (gap === 12 || gap === 8) return gap;
    }
    return INPUT_LEFT_CONTENT_GAP_FALLBACK;
  } catch (error) {
    return INPUT_LEFT_CONTENT_GAP_FALLBACK;
  }
}

/** 把真实上游间距同步到左槽 content span；测量前调用，保证宽度含多插件间 gap。 */
function dshmSyncLeftContentGap(content, classMap) {
  const gap = dshmLeftContentGap(classMap);
  if (content === null || content === undefined || content.style === undefined) return gap;
  const next = gap > 0 ? `${gap}px` : '';
  if (content.style.gap !== next) content.style.gap = next;
  return gap;
}

/**
 * 按真实会话 id 找**唯一**的标记节点：静态选择器取全部候选，再逐个精确比对属性值。
 * sessionId 永不拼进选择器（防 CSS 注入）；0 个、重复同名或非字符串 / 空串一律按缺失处理
 * （fail closed），旧会话残留节点因此不会串用到当前会话。
 */
function dshmUniqueSessionNode(root, attr, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return null;
  let matched = null;
  const nodes = root.querySelectorAll('[' + attr + ']');
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') continue;
    if (node.getAttribute(attr) !== sessionId) continue;
    if (matched !== null) return null;
    matched = node;
  }
  return matched;
}

/** 原生写入的侧槽预留矩形；0 / 缺失 / 越界一律视为“不预留空间”（fail closed）。 */
function dshmSideAnchor(side) {
  const meta = dshmSideMeta(side);
  if (meta === null) return null;
  const value = globalThis[meta.anchorGlobal];
  if (value === null || typeof value !== 'object') return null;
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
  const width = value.width === undefined || value.width === null ? 0 : value.width;
  const height = value.height === undefined || value.height === null ? 0 : value.height;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width <= 0 || height <= 0) return null;
  if (Math.abs(value.x) > 100000 || Math.abs(value.y) > 100000
    || width > 100000 || height > 100000) return null;
  return { x: value.x, y: value.y, width, height };
}

/** 右槽预留矩形（保留旧名：注入的页面代码与自检都按这个入口读）。 */
function dshmRightAnchor() { return dshmSideAnchor('right'); }

/** 左槽预留矩形。 */
function dshmLeftAnchor() { return dshmSideAnchor('left'); }

/** 只在值真的变化时写样式：宿主观察器盯 style，重复写会自激成快照循环。 */
function dshmRightStyle(element, name, value) {
  if (element.style[name] !== value) element.style[name] = value;
}

function dshmRightVisibility(element, value) {
  // 宿主 CSS 对右槽容器带 !important 露出，隐藏态因此必须同样 !important（行内优先）。
  // 只比字符串不够：React 的样式 diff 会让旧值留在“普通优先级”，必须连优先级一起比。
  if (element.style.getPropertyValue('visibility') === value
    && element.style.getPropertyPriority('visibility') === 'important') return;
  element.style.setProperty('visibility', value, 'important');
}

/**
 * 侧槽容器的落位 + 隐藏切换。容器只挂一次，靠样式在“可测量但不可见”和
 * “按预留矩形上屏”之间切换，绝不二次挂载 React 子树。
 * @param side - `right` / `left`。
 * @returns `{width, height, visible}`（内容实测值）；容器缺失时 `null`。
 */
function dshmApplySideLayout(side, sessionId, classMap) {
  const meta = dshmSideMeta(side);
  if (meta === null) return null;
  try {
    const container = dshmUniqueSessionNode(document, meta.attr, sessionId);
    if (container === null) return null;
    const card = container.parentElement;
    const content = dshmUniqueSessionNode(container, meta.content, sessionId);
    if (card === null || content === null) return null;
    if (side === 'left') {
      const modesClassMap = classMap !== undefined ? classMap
        : (typeof InputBar_module_css_default === 'undefined' ? null : InputBar_module_css_default);
      dshmSyncLeftContentGap(content, modesClassMap);
    }
    const measured = content.getBoundingClientRect();
    const width = Number.isFinite(measured.width) ? Math.max(0, measured.width) : 0;
    const height = Number.isFinite(measured.height) ? Math.max(0, measured.height) : 0;
    const anchor = dshmSideAnchor(side);
    const fits = anchor !== null && width > 0
      && anchor.width >= width + meta.padding - INPUT_RIGHT_EDGE_TOLERANCE;
    if (!fits) {
      dshmRightStyle(container, 'left', '0px');
      dshmRightStyle(container, 'top', '0px');
      // 隐藏态用收缩包裹（width:auto）+ 溢出可见：0 宽会把内联控件压成 0，测量就恒为 0。
      dshmRightStyle(container, 'width', 'auto');
      dshmRightStyle(container, 'height', 'auto');
      dshmRightVisibility(container, 'hidden');
      return { width, height, visible: false };
    }
    // 容器是浮层根（fixed 在卡片矩形）里的绝对定位子元素 ⇒ 差值即“相对浮层根”的坐标。
    const cardRect = card.getBoundingClientRect();
    dshmRightStyle(container, 'left', `${anchor.x - cardRect.left}px`);
    dshmRightStyle(container, 'top', `${anchor.y - cardRect.top}px`);
    dshmRightStyle(container, 'width', `${anchor.width}px`);
    dshmRightStyle(container, 'height', `${anchor.height}px`);
    dshmRightVisibility(container, 'visible');
    return { width, height, visible: true };
  } catch (error) {
    return null;
  }
}

/** 右槽落位（保留旧名）。 */
function dshmApplyRightLayout(sessionId) { return dshmApplySideLayout('right', sessionId); }

/** 右槽最近一次渲染/运行错误（诊断用；空串 = 没有捕获到）。 */
const dshmRightErrors = { text: '' };

/**
 * 右槽错误边界工厂：某个右槽插件条目抛错时**只让这一块消失**，不把整份输入浮层
 * （含 `conversation.input.overlay` 的控件）一起带崩 —— 右槽是并行的第二条扩展面，
 * 两条面必须互相当保险。
 *
 * 【为什么是工厂】本文件既是打包脚本模块、又是注入模板的来源：`react` 只有在页面里才存在，
 * 模块作用域不能直接 `extends react.Component`，所以由这个函数在页面加载时构造类。
 * @param reactModule - 页面里 require 到的那份 React。
 * @returns 只包右槽的错误边界组件。
 */
function dshmMakeRightBoundary(reactModule) {
  class DshmRightSlotBoundary extends reactModule.Component {
    constructor(props) {
      super(props);
      this.state = { failed: false };
    }
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch(error) {
      // 只留一句诊断：失败时原生侧看到的是"没有右槽内容"，不会误当成加载失败。
      console.error('[dshm] conversation.input.right entry failed:', error);
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }
  return DshmRightSlotBoundary;
}

/** 快照里的单个侧槽：内容实测尺寸（现测）+ 该槽内交互控件矩形（id 带 `<side>-` 前缀）。 */
function dshmSideSnapshot(side, sessionId, classMap) {
  const meta = dshmSideMeta(side);
  if (meta === null) return { width: 0, height: 0, controls: [] };
  try {
    const layout = dshmApplySideLayout(side, sessionId, classMap);
    const container = dshmUniqueSessionNode(document, meta.attr, sessionId);
    if (container === null) return { width: 0, height: 0, controls: [] };
    const controls = [];
    const items = container.querySelectorAll('button,a,input,select,textarea,[role="button"],[tabindex]:not([tabindex="-1"])');
    for (let i = 0; i < items.length; i++) {
      const rect = items[i].getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) continue;
      const base = items[i].id || items[i].getAttribute('aria-label')
        || items[i].getAttribute('data-testid') || `control-${controls.length + 1}`;
      // 独立前缀：原生把 controls/portals 当“浮层插件在场”，侧槽不能混进那两组。
      controls.push({
        id: `${side}-${base}`,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      });
    }
    return {
      width: layout === null ? 0 : Math.round(layout.width * 100) / 100,
      height: layout === null ? 0 : Math.round(layout.height * 100) / 100,
      controls
    };
  } catch (error) {
    return { width: 0, height: 0, controls: [] };
  }
}

/** 快照里的 `right`（保留旧名：注入的页面代码与自检都按这个入口读）。 */
function dshmRightSnapshot(sessionId) { return dshmSideSnapshot('right', sessionId); }

/** 快照里的 `left`。 */
function dshmLeftSnapshot(sessionId) { return dshmSideSnapshot('left', sessionId); }

/**
 * 输入浮层就绪判定：浮层根控件或任一侧槽有实测内容都算就绪。
 * 侧槽控件有意不混入 `controls`（避免原生误判“浮层插件在场”），但纯侧槽贡献
 * 没有浮层根控件，必须凭侧槽宽高进入就绪态，否则右/左预留位会被按 0 收回。
 */
function dshmOverlayReadiness(controls, right, left) {
  const sideWidth = side => side !== null && typeof side === 'object'
    && Number.isFinite(side.width) && side.width > 0;
  const ready = (Array.isArray(controls) && controls.length > 0)
    || sideWidth(right) || sideWidth(left);
  return { ready, error: ready ? '' : 'input-overlay-empty' };
}

/** 右槽指针按下时刻（仅记录 `isTrusted` 的真实指针）。 */
const dshmRightPress = { at: 0 };

/**
 * 把同一帧内的多次刷新合并为一次调用：有 rAF 时走 requestAnimationFrame，
 * 缺失时回退到旧的同步 run。唯一 active 标志 + frame handle（undefined = 无待办）：
 * cancel 先停用再取消并清空 handle，晚到回调仍会检查 active 而不会执行。
 */
function dshmCreateFrameScheduler(run) {
  let active = true;
  let handle;
  const schedule = () => {
    if (!active || handle !== undefined) return;
    if (typeof requestAnimationFrame === 'function') {
      handle = requestAnimationFrame(() => {
        handle = undefined;
        if (active) run();
      });
      return;
    }
    run();
  };
  const cancel = () => {
    active = false;
    if (handle === undefined) return;
    const pending = handle;
    handle = undefined;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending);
  };
  return { schedule, cancel };
}

function dshmNoteRightPointerDown(event) {
  if (event === null || typeof event !== 'object') return;
  // 合成事件可以伪造点击：只认浏览器真实指针，避免插件脚本自我授权提交。
  const native = event.nativeEvent;
  const trusted = event.isTrusted === true
    || (native !== undefined && native !== null && typeof native === 'object' && native.isTrusted === true);
  if (!trusted) return;
  dshmRightPress.at = Date.now();
}

function DshmNativeInputOverlay({ sessionId, useInput, inputActions, renderSlot }) {
  const state = react.useSyncExternalStore(subscribeDshmNativeInput, readDshmNativeInput, readDshmNativeInput);
  const enabled = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === 'input-overlay'
    && sessionId === globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__
    && state.sessionId === sessionId && sessionId.length > 0;
  // 右槽暂存文本：只用于“下一次提交”，与原生草稿无关；用 ref 保证重渲染不丢。
  const staged = react.useRef({ text: '' });

  const binding = react.useMemo(() => ({
    mode: 'input-overlay',
    sessionId,
    snapshot() {
      const root = dshmUniqueSessionNode(document, 'data-dshm-native-input-overlay', sessionId);
      if (root === null) {
        return {
          sessionId, ready: false, error: 'input-overlay-missing', rootRect: null, controls: [], portals: [],
          right: { width: 0, height: 0, controls: [] }, left: { width: 0, height: 0, controls: [] }
        };
      }
      dshmHideUnownedCardChildren(root);
      const rootRect = root.getBoundingClientRect();
      const sideRoots = [];
      for (let sideIndex = 0; sideIndex < INPUT_SIDES.length; sideIndex++) {
        const sideNodes = document.querySelectorAll('[' + INPUT_SIDES[sideIndex].attr + ']');
        for (let sideNodeIndex = 0; sideNodeIndex < sideNodes.length; sideNodeIndex++) {
          const sideNode = sideNodes[sideNodeIndex];
          if (sideNode !== null && sideNode !== undefined) sideRoots.push(sideNode);
        }
      }
      const portals = [];
      const bodyChildren = document.body === null ? [] : document.body.children;
      const appRoot = document.getElementById('root');
      for (let i = 0; i < bodyChildren.length; i++) {
        const portal = bodyChildren[i];
        if (portal === root || portal.contains(root) || root.contains(portal)
          || portal === appRoot || appRoot !== null && portal.contains(appRoot)) continue;
        if (!dshmPortalOwnedByOverlay(portal, root) && !dshmSafeDomPortalFallback(portal, rootRect)) continue;
        if (portal.getAttribute('data-dshm-native-input-overlay-portal') !== sessionId) {
          portal.setAttribute('data-dshm-native-input-overlay-portal', sessionId);
        }
        const rect = portal.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && window.innerWidth > 0 && window.innerHeight > 0) {
          const width = Math.min(rect.width, Math.max(0, window.innerWidth - INPUT_OVERLAY_HORIZONTAL_GUTTER));
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
          const availableHeight = Math.max(0, window.innerHeight - INPUT_OVERLAY_VERTICAL_GUTTER - INPUT_OVERLAY_BOTTOM_GUTTER);
          const top = Math.max(8, Math.min(rect.top, window.innerHeight - Math.min(rect.height, availableHeight) - INPUT_OVERLAY_BOTTOM_GUTTER));
          if (Math.abs(left - rect.left) > 1 || Math.abs(top - rect.top) > 1
            || Math.abs(width - rect.width) > 1 || getComputedStyle(portal).position !== 'fixed') {
            dshmSetViewportPosition(portal, left, top, width);
          }
        }
        portals.push(portal);
      }
      const controls = [];
      const scopes = [root, ...portals];
      const controlSelector = 'button,a,input,select,textarea,[role="button"],[tabindex]:not([tabindex="-1"])';
      for (let scopeIndex = 0; scopeIndex < scopes.length; scopeIndex++) {
        const items = scopes[scopeIndex].querySelectorAll(controlSelector);
        for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
          const item = items[itemIndex];
          // 侧槽控件走 `<side>.controls`：混进 controls 会让原生误判“浮层插件在场”。
          let inSideRoot = false;
          for (let sideIndex = 0; sideIndex < sideRoots.length; sideIndex++) {
            if (typeof sideRoots[sideIndex].contains === 'function' && sideRoots[sideIndex].contains(item)) {
              inSideRoot = true;
              break;
            }
          }
          if (inSideRoot) continue;
          const rect = item.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          controls.push({
            id: item.id || item.getAttribute('aria-label') || item.getAttribute('data-testid') || `control-${controls.length + 1}`,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          });
        }
      }
      const right = dshmRightSnapshot(sessionId);
      const left = dshmLeftSnapshot(sessionId);
      const readiness = dshmOverlayReadiness(controls, right, left);
      return {
        sessionId,
        // 侧槽与浮层根是两条并行扩展面：纯 conversation.input.right / input.left 贡献
        // 没有浮层根控件，也必须算就绪，否则原生按 0 收回预留位、侧槽永远隐藏。
        ready: readiness.ready,
        error: readiness.error,
        rootRect: { x: rootRect.x, y: rootRect.y, width: rootRect.width, height: rootRect.height },
        controls,
        portals: portals.map(portal => {
          const rect = portal.getBoundingClientRect();
          let left = rect.left;
          let top = rect.top;
          let right = rect.right;
          let bottom = rect.bottom;
          const descendants = portal.querySelectorAll('*');
          for (let i = 0; i < descendants.length; i++) {
            const childRect = descendants[i].getBoundingClientRect();
            if (childRect.width <= 0 || childRect.height <= 0) continue;
            left = Math.min(left, childRect.left);
            top = Math.min(top, childRect.top);
            right = Math.max(right, childRect.right);
            bottom = Math.max(bottom, childRect.bottom);
          }
          return {
            id: portal.getAttribute('role') || portal.getAttribute('data-testid') || 'portal',
            rect: { x: left, y: top, width: right - left, height: bottom - top }
          };
        }),
        right,
        left
      };
    },
    setAnchor(anchor) {
      const root = dshmUniqueSessionNode(document, 'data-dshm-native-input-overlay', sessionId);
      if (root === null || anchor === null || typeof anchor !== 'object'
        || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)
        || !Number.isFinite(anchor.width) || !Number.isFinite(anchor.height)
        || anchor.width <= 0 || anchor.height <= 0) return false;
      dshmSetViewportRect(root, anchor.x, anchor.y, anchor.width, anchor.height);
      return true;
    },
    setRightAnchor(anchor) {
      // 原生写全局后再转发到这里；非法值直接拒绝（隐藏态由全局缺失/0 宽天然达成）。
      if (anchor !== null && (typeof anchor !== 'object'
        || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y))) return false;
      dshmApplySideLayout('right', sessionId);
      return true;
    },
    setLeftAnchor(anchor) {
      // 与右槽同口径：只重排左槽，不碰右槽，也不改浮层根矩形。
      if (anchor !== null && (typeof anchor !== 'object'
        || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y))) return false;
      dshmApplySideLayout('left', sessionId);
      return true;
    }
  }), [sessionId]);

  react.useLayoutEffect(() => {
    if (!enabled) return undefined;
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__ = binding;
    const initialAnchor = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_ANCHOR__;
    if (initialAnchor !== undefined && initialAnchor !== null) binding.setAnchor(initialAnchor);
    binding.snapshot();
    const scheduler = dshmCreateFrameScheduler(() => binding.snapshot());
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(records => {
        const relevant = records.some(record => {
          if (record.type === 'childList') return true;
          const target = record.target;
          return target instanceof Element && target.closest('[data-dshm-native-input-overlay-portal]') !== null;
        });
        if (relevant) scheduler.schedule();
      }) : null;
    if (observer !== null && document.body !== null) {
      observer.observe(document.body, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true });
    }
    const onResize = () => scheduler.schedule();
    window.addEventListener('resize', onResize);
    return () => {
      scheduler.cancel();
      if (observer !== null) observer.disconnect();
      window.removeEventListener('resize', onResize);
      if (globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__ === binding) {
        delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__;
      }
      const portalNodes = document.querySelectorAll('[data-dshm-native-input-overlay-portal]');
      for (let portalIndex = 0; portalIndex < portalNodes.length; portalIndex++) {
        const portal = portalNodes[portalIndex];
        if (portal !== null && portal !== undefined && typeof portal.getAttribute === 'function'
          && portal.getAttribute('data-dshm-native-input-overlay-portal') === sessionId) {
          portal.removeAttribute('data-dshm-native-input-overlay-portal');
        }
      }
    };
  }, [enabled, binding]);

  if (!enabled) return null;

  const api = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__;
  const nativeActions = {
    captureInsertion() {
      if (!enabled || api === null || typeof api !== 'object' || typeof api.captureInputOverlay !== 'function') return null;
      try {
        const snapshot = api.captureInputOverlay();
        if (typeof snapshot !== 'string' || snapshot.length === 0) return null;
        const captured = JSON.parse(snapshot);
        const valid = captured !== null && captured.sessionId === sessionId
          && typeof captured.text === 'string' && Number.isSafeInteger(captured.serial)
          && Number.isSafeInteger(captured.draftRev) && Number.isSafeInteger(captured.start)
          && Number.isSafeInteger(captured.end) && Number.isSafeInteger(captured.selectionStart)
          && Number.isSafeInteger(captured.selectionEnd);
        if (!valid) return null;
        return Object.freeze({
          start: Math.min(captured.selectionStart, captured.selectionEnd),
          end: Math.max(captured.selectionStart, captured.selectionEnd),
          draftRev: captured.draftRev,
          __dshmNativeSnapshot: snapshot
        });
      } catch (error) {
        return null;
      }
    },
    insertText(text, span) {
      if (!enabled || typeof text !== 'string' || span === null || typeof span !== 'object'
        || typeof span.__dshmNativeSnapshot !== 'string' || api === null || typeof api !== 'object'
        || typeof api.insertInputOverlayText !== 'function') return false;
      try {
        return api.insertInputOverlayText(span.__dshmNativeSnapshot, text) === true;
      } catch (error) {
        return false;
      }
    },
    setDraft(text) {
      // 只登记“下一次提交”的文本；原生草稿的唯一来源仍是原生，这里绝不回写。
      if (!enabled || typeof text !== 'string' || text.length === 0
        || text.length > INPUT_RIGHT_STAGED_MAX) return false;
      staged.current.text = text;
      return true;
    },
    submit() {
      if (!enabled) return false;
      const text = staged.current.text;
      if (text.length === 0) return false;
      // 提交必须由右槽容器内的真实指针按下授权（3s 窗口）；合成点击一律拒绝。
      const age = Date.now() - dshmRightPress.at;
      if (!(age >= 0) || age > INPUT_RIGHT_PRESS_TTL_MS) return false;
      if (api === null || typeof api !== 'object'
        || typeof api.captureInputRightAction !== 'function'
        || typeof api.submitInputRightAction !== 'function') return false;
      let capture = '';
      try {
        capture = api.captureInputRightAction();
      } catch (error) {
        return false;
      }
      // 空串 = 这次动作不允许开始：不提交、也保留登记（没有动作发生过）。
      if (typeof capture !== 'string' || capture.length === 0) return false;
      let accepted = false;
      try {
        accepted = api.submitInputRightAction(capture, text) === true;
      } catch (error) {
        accepted = false;
      }
      // 一次性令牌：无论成败都清空登记，绝不重试。
      staged.current.text = '';
      return accepted;
    }
  };
  const nativeUseInput = selector => {
    const current = readDshmNativeInput();
    if (current.sessionId !== sessionId) return undefined;
    // stock 相位里只有 submitting 会让“继续”按钮锁定；写 sending 会被当成还能再点。
    return selector({ ...current, phase: current.busy ? 'submitting' : 'plain' });
  };
  const owner = { sessionId, useInput: nativeUseInput, inputActions: nativeActions };
  const initialAnchor = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_ANCHOR__;
  const rootStyle = initialAnchor !== undefined && initialAnchor !== null
    ? {
      position: 'fixed', left: `${initialAnchor.x}px`, top: `${initialAnchor.y}px`,
      width: `${initialAnchor.width}px`, height: `${initialAnchor.height}px`, overflow: 'visible', zIndex: 90
    }
    : { position: 'fixed', left: '0px', top: '0px', width: '0px', height: '0px', overflow: 'visible', zIndex: 90 };
  // 侧槽容器：与浮层槽同属一个 portal 根（卡片）的绝对定位兄弟节点，
  // 只挂一次；隐藏/上屏全靠样式切换，避免第二份 React 子树跑副作用。
  // 右槽在原生工具栏里贴右（模型药丸之前），左槽贴左（权限 / 计划药丸之后）。
  const leftContentGap = dshmLeftContentGap(
    typeof InputBar_module_css_default === 'undefined' ? null : InputBar_module_css_default);
  const rightContainer = react_jsx_runtime.jsx('div', {
    key: 'right',
    'data-dshm-native-input-right': sessionId,
    style: {
      position: 'absolute', left: '0px', top: '0px', width: 'auto', height: 'auto',
      display: 'flex', alignItems: 'center', justifyContent: 'flex-end', overflow: 'visible',
      whiteSpace: 'nowrap', pointerEvents: 'none', paddingRight: `${INPUT_RIGHT_PADDING}px`,
      boxSizing: 'border-box', visibility: 'hidden'
    },
    onPointerDownCapture: dshmNoteRightPointerDown,
    children: react_jsx_runtime.jsx('span', {
      'data-dshm-native-input-right-content': sessionId,
      style: {
        display: 'inline-flex', alignItems: 'center', gap: `${INPUT_RIGHT_CONTENT_GAP}px`, whiteSpace: 'nowrap'
      },
      children: react_jsx_runtime.jsx(DshmRightSlotBoundary, {
        children: renderSlot('conversation.input.right', {
          sessionId, useInput: nativeUseInput, inputActions: nativeActions
        })
      })
    })
  });
  const leftContainer = react_jsx_runtime.jsx('div', {
    key: 'left',
    'data-dshm-native-input-left': sessionId,
    style: {
      position: 'absolute', left: '0px', top: '0px', width: 'auto', height: 'auto',
      display: 'flex', alignItems: 'center', justifyContent: 'flex-start', overflow: 'visible',
      whiteSpace: 'nowrap', pointerEvents: 'none', paddingLeft: `${INPUT_LEFT_PADDING}px`,
      boxSizing: 'border-box', visibility: 'hidden'
    },
    children: react_jsx_runtime.jsx('span', {
      'data-dshm-native-input-left-content': sessionId,
      style: {
        display: 'inline-flex', alignItems: 'center',
        gap: leftContentGap > 0 ? `${leftContentGap}px` : undefined, whiteSpace: 'nowrap'
      },
      children: react_jsx_runtime.jsx(DshmRightSlotBoundary, {
        children: renderSlot('conversation.input.left', {})
      })
    })
  });
  const portal = react_jsx_runtime.jsx('div', {
    className: InputBar_module_css_default.overlayAnchor,
    'data-dshm-native-input-overlay': sessionId,
    'data-composer-card': true,
    style: rootStyle,
    // toArray 给无 key 的槽位元素补 key，避免开发构建里刷“list key”警告。
    children: react.Children.toArray([
      renderSlot('conversation.input.overlay', { sessionId, useInput, inputActions, ...owner }),
      rightContainer,
      leftContainer
    ])
  });
  return react_dom.createPortal(portal, document.body);
}

export function nativePluginInputOverlaySource(source) {
  for (const binding of [REACT_DOM_BINDING, REACT_JSX_BINDING, 'let react=require("react")']) {
    const count = source.split(binding).length - 1;
    if (count !== 1) {
      throw new Error(`[pack-core] Native input-overlay React binding changed: ${binding}, hits=${count}, expected 1`);
    }
  }
  /*
   * 【为什么先撤销再重打】本文件注入的三块（绑定 + 组件 + 两处槽位替换）都是纯文本，
   * 一旦只按"标记已存在就跳过"，组件代码后来再改就**永远进不了已打补丁的树** ——
   * 实测踩过：改完组件重打容器，产物 sha256 一位不变，设备上跑的还是旧组件。
   * 这里每次先把已知补丁逐字还原成原文，再重新注入，于是"同一输入 ⇒ 同一输出"仍成立，
   * 而"改了组件 ⇒ 产物必变"也成立。
   */
  const base = unapplyPatches(source);
  const bindingSource = [
    'const EMPTY_DSHM_INPUT={sessionId:"",draft:"",draftRev:-1,busy:true};',
    readDshmNativeInput.toString(),
    subscribeDshmNativeInput.toString(),
    dshmFiberFor.toString(),
    dshmBelongsToOverlay.toString(),
    dshmPortalOwnedByOverlay.toString(),
    dshmHideUnownedCardChildren.toString(),
    dshmSafeDomPortalFallback.toString(),
    dshmFixedContainingBlock.toString(),
    dshmSetViewportRect.toString(),
    dshmSetViewportPosition.toString(),
    dshmSideMeta.toString(),
    dshmLeftContentGap.toString(),
    dshmSyncLeftContentGap.toString(),
    dshmUniqueSessionNode.toString(),
    dshmSideAnchor.toString(),
    dshmRightAnchor.toString(),
    dshmLeftAnchor.toString(),
    dshmRightStyle.toString(),
    dshmRightVisibility.toString(),
    dshmApplySideLayout.toString(),
    dshmApplyRightLayout.toString(),
    dshmSideSnapshot.toString(),
    dshmRightSnapshot.toString(),
    dshmLeftSnapshot.toString(),
    dshmOverlayReadiness.toString(),
    dshmCreateFrameScheduler.toString(),
    dshmNoteRightPointerDown.toString(),
    dshmMakeRightBoundary.toString(),
    'const DshmRightSlotBoundary=dshmMakeRightBoundary(react);',
    `const INPUT_OVERLAY_HORIZONTAL_GUTTER=${INPUT_OVERLAY_HORIZONTAL_GUTTER};`,
    `const INPUT_OVERLAY_VERTICAL_GUTTER=${INPUT_OVERLAY_VERTICAL_GUTTER};`,
    `const INPUT_OVERLAY_BOTTOM_GUTTER=${INPUT_OVERLAY_BOTTOM_GUTTER};`,
    `const INPUT_SIDES=${JSON.stringify(INPUT_SIDES)};`,
    `const INPUT_RIGHT_PADDING=${INPUT_RIGHT_PADDING};`,
    `const INPUT_LEFT_PADDING=${INPUT_LEFT_PADDING};`,
    `const INPUT_RIGHT_CONTENT_GAP=${INPUT_RIGHT_CONTENT_GAP};`,
    `const INPUT_LEFT_CONTENT_GAP_FALLBACK=${INPUT_LEFT_CONTENT_GAP_FALLBACK};`,
    `const INPUT_RIGHT_EDGE_TOLERANCE=${INPUT_RIGHT_EDGE_TOLERANCE};`,
    `const INPUT_RIGHT_PRESS_TTL_MS=${INPUT_RIGHT_PRESS_TTL_MS};`,
    `const INPUT_RIGHT_STAGED_MAX=${INPUT_RIGHT_STAGED_MAX};`,
    `const dshmRightPress=${JSON.stringify({ at: 0 })};`
  ].join('\n');
  let out = replaceUnique(base, BINDING_MARK, COMPONENT_ANCHOR,
    `${BINDING_MARK}${bindingSource}\n${COMPONENT_ANCHOR}`, 'binding');
  out = replaceUnique(out, COMPONENT_MARK, COMPONENT_ANCHOR,
    `${COMPONENT_MARK}${DshmNativeInputOverlay.toString()}\n${COMPONENT_ANCHOR}`, 'component');
  out = replaceUnique(out, SLOT_MARK, SLOT_ANCHOR, SLOT_PATCH, 'stock slot');
  out = replaceUnique(out, RIGHT_SLOT_MARK, RIGHT_SLOT_ANCHOR, RIGHT_SLOT_PATCH, 'right slot');
  out = replaceUnique(out, LEFT_SLOT_MARK, LEFT_SLOT_ANCHOR, LEFT_SLOT_PATCH, 'left slot');
  return out;
}

export function patchNativePluginInputOverlay(stage, log = () => {}) {
  const file = join(stage, nativePluginInputOverlayFile);
  if (!existsSync(file)) throw new Error(`[pack-core] Native plugin input-overlay: missing ${file}`);
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginInputOverlaySource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin input-overlay hook: exact stock owner with native capture and insertion');
  return true;
}

function selfTest() {
  const fixture = 'let react=require("react");let react_dom=require("react-dom");let react_jsx_runtime=require("react/jsx-runtime");'
    + COMPONENT_ANCHOR + 'return null})const x={className:InputBar_module_css_default.overlayAnchor,"data-composer-overlay":true,children:renderSlot(`conversation.input.overlay`,{})};'
    + 'const y={children:[' + RIGHT_SLOT_ANCHOR + ']};'
    + 'const z={children:[' + LEFT_SLOT_ANCHOR + ']};';
  const patched = nativePluginInputOverlaySource(fixture);
  const legacy = patched.replace(SLOT_PATCH, PREVIOUS_SLOT_PATCH);
  assert.notEqual(legacy, patched);
  assert.equal(nativePluginInputOverlaySource(legacy), patched);
  assert.equal(nativePluginInputOverlaySource(patched), patched);
  assert.throws(() => nativePluginInputOverlaySource(legacy.replace(PREVIOUS_SLOT_PATCH,
    PREVIOUS_SLOT_PATCH.replace('input-overlay', 'unknown'))), /stock slot patch changed/);
  assert.throws(() => nativePluginInputOverlaySource(patched + SLOT_PATCH), /stock slot patch changed/);
  assert.throws(() => nativePluginInputOverlaySource(fixture.replace(SLOT_CONTAINER, 'other:1,')),
    /stock slot anchor changed/);
  const choose = new Function('globalThis', 'sessionId', 'renderSlot', 'react_jsx_runtime',
    'DshmNativeInputOverlay', 'useInput', 'inputActions', 'return (' + SLOT_PATCH.slice(SLOT_PREFIX.length) + ');');
  for (const [mode, session, expected] of [
    ['sidebar-footer', 'bound', null], ['sidebar-footer', 'other', null],
    ['input-overlay', 'bound', 'native'], ['input-overlay', 'other', 'stock'],
    ['composer-seats', 'bound', 'stock'], [undefined, 'bound', 'stock'],
  ]) {
    const calls = [];
    const render = name => { calls.push(name); return 'stock'; };
    const jsx = { jsx: (component, props) => {
      assert.equal(props.sessionId, 'bound');
      assert.equal(props.renderSlot, render);
      calls.push(component);
      return 'native';
    } };
    assert.equal(choose({ __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'bound' }, session, render, jsx, 'native-overlay'), expected);
    assert.deepEqual(calls, expected === null ? [] :
      [expected === 'native' ? 'native-overlay' : 'conversation.input.overlay']);
  }
  assert.match(patched, /__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__/);
  assert.match(patched, /api\.captureInputOverlay\(\)/);
  assert.match(patched, /api\.insertInputOverlayText\(span\.__dshmNativeSnapshot, text\) === true/);
  assert.match(patched, /selectionStart/);
  assert.match(patched, /phase: current\.busy \? 'submitting' : 'plain'/);
  assert.doesNotMatch(patched, /'sending'/);
  assert.match(patched, /renderSlot\(`conversation\.input\.overlay`,\{\}\)/);
  assert.match(patched, /react_dom\.createPortal\(portal, document\.body\)/);
  assert.equal((patched.match(/let react_dom=require\("react-dom"\)/g) || []).length, 1);
  assert.match(patched, /'data-composer-card': true/);
  assert.match(patched, /"data-composer-overlay":true/);
  // 右槽：stock 表达式被“模式 + 会话”双重守卫替换，其余情况逐字保留原调用。
  assert.ok(patched.includes(RIGHT_SLOT_PATCH));
  assert.ok(RIGHT_SLOT_PATCH.includes('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`input-overlay`'));
  assert.ok(RIGHT_SLOT_PATCH.includes(':renderSlot(`conversation.input.right`,{})'));
  assert.equal((patched.match(/conversation\.input\.right`,\{\}\)/g) || []).length, 1,
    'guarded stock slot keeps exactly one original renderSlot call as fallback');
  assert.equal((patched.match(/renderSlot\('conversation\.input\.right'/g) || []).length, 1,
    'the overlay must render the right slot exactly once');
  assert.match(patched, /'data-dshm-native-input-right': sessionId/);
  assert.match(patched, /'data-dshm-native-input-right-content': sessionId/);
  // 右槽几何：padding=0 + content 固定 gap 12，测量含 gap；左槽 padding=0、gap 只认上游真实 12/8。
  assert.equal(INPUT_RIGHT_PADDING, 0, 'right slot must not double the native trailing 12px gap');
  assert.equal(INPUT_LEFT_PADDING, 0, 'left slot must not add a 6px padding upstream does not have');
  assert.equal(INPUT_RIGHT_CONTENT_GAP, 12, 'upstream .standardControls gap is fixed 12px even in compact');
  assert.equal(INPUT_LEFT_CONTENT_GAP_FALLBACK, 0, 'no upstream evidence must not guess a left gap');
  assert.ok(INPUT_SIDES.every(side => side.padding === 0), 'both side metas must carry zero padding');
  assert.ok(patched.includes('const INPUT_RIGHT_PADDING=0;'));
  assert.ok(patched.includes('const INPUT_LEFT_PADDING=0;'));
  assert.ok(patched.includes('const INPUT_RIGHT_CONTENT_GAP=12;'));
  assert.doesNotMatch(patched, /INPUT_(RIGHT|LEFT)_PADDING=6/);
  assert.doesNotMatch(patched, /"padding":6/);
  assert.match(patched, /gap: `\$\{INPUT_RIGHT_CONTENT_GAP\}px`/);
  assert.match(patched, /dshmSyncLeftContentGap\(content,/);
  assert.match(patched, /dshmLeftContentGap\(/);
  assert.match(patched, /onPointerDownCapture: dshmNoteRightPointerDown/);
  assert.match(patched, /const right = dshmRightSnapshot\(sessionId\);/);
  assert.match(patched, /const left = dshmLeftSnapshot\(sessionId\);/);
  assert.match(patched, /dshmOverlayReadiness\(controls, right, left\)/);
  // 纯侧槽贡献（无浮层根控件）也必须 ready：否则原生把侧槽宽度按 0 收回并永久隐藏。
  assert.deepEqual(dshmOverlayReadiness([], { width: 84, height: 28 }, { width: 0, height: 0 }),
    { ready: true, error: '' }, 'pure right-slot contribution must be ready');
  assert.deepEqual(dshmOverlayReadiness([], { width: 0, height: 0 }, { width: 64, height: 28 }),
    { ready: true, error: '' }, 'pure left-slot contribution must be ready');
  assert.deepEqual(dshmOverlayReadiness([{ id: 'a' }], { width: 0, height: 0 }, { width: 0, height: 0 }),
    { ready: true, error: '' }, 'overlay-root control keeps ready');
  assert.deepEqual(dshmOverlayReadiness([], { width: 0, height: 0 }, { width: 0, height: 0 }),
    { ready: false, error: 'input-overlay-empty' }, 'no controls and no side content stays not ready');
  assert.deepEqual(dshmOverlayReadiness([], null, { width: Number.NaN, height: 0 }),
    { ready: false, error: 'input-overlay-empty' }, 'malformed side size never marks ready');
  // 会话查找：静态 querySelectorAll + 逐节点精确比对属性，旧节点/动态选择器都不允许回归。
  assert.match(patched, /function dshmUniqueSessionNode\(root, attr, sessionId\)/);
  assert.ok(patched.includes("dshmUniqueSessionNode(document, 'data-dshm-native-input-overlay', sessionId)"));
  assert.ok(patched.includes("querySelectorAll('[data-dshm-native-input-overlay-portal]')"));
  assert.doesNotMatch(patched, /document\.querySelector\('\[data-dshm-native-input-(overlay|right|left)\]'\)/);
  assert.equal(patched.includes('querySelectorAll(`[data-dshm-native-input-overlay-portal="${sessionId}"]`)'), false);
  // 左槽：同一个浮层里再挂一个容器，stock 左槽在 input-overlay 模式下同样让位。
  assert.ok(patched.includes(LEFT_SLOT_PATCH));
  assert.ok(LEFT_SLOT_PATCH.includes('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`input-overlay`'));
  assert.ok(LEFT_SLOT_PATCH.includes(':renderSlot(`conversation.input.left`,{})'));
  assert.equal((patched.match(/conversation\.input\.left`,\{\}\)/g) || []).length, 1,
    'guarded stock left slot keeps exactly one original renderSlot call as fallback');
  assert.equal((patched.match(/renderSlot\('conversation\.input\.left'/g) || []).length, 1,
    'the overlay must render the left slot exactly once');
  assert.match(patched, /'data-dshm-native-input-left': sessionId/);
  assert.match(patched, /'data-dshm-native-input-left-content': sessionId/);
  assert.match(patched, /setLeftAnchor\(anchor\) \{/);
  assert.ok(patched.includes('width: 0, height: 0, controls: []'));
  // 暂存文本只供右槽提交，缓存层绝不回写原生草稿。
  assert.match(patched, /setDraft\(text\) \{/);
  assert.match(patched, /submit\(\) \{/);
  assert.match(patched, /staged\.current\.text = text/);
  assert.match(patched, /api\.captureInputRightAction\(\)/);
  assert.match(patched, /api\.submitInputRightAction\(capture, text\)/);
  assert.doesNotMatch(patched, /api\.setInputState/);
  assert.doesNotMatch(patched, /__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_STATE__\s*=/);
  const surfacePath = join(process.cwd(), 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js');
  const surfaceSource = readFileSync(surfacePath, 'utf8');
  assert.ok(surfaceSource.includes('body > #root{visibility:hidden!important;opacity:0!important;pointer-events:none!important}'));
  assert.ok(surfaceSource.includes('content:none!important;display:none!important;visibility:hidden!important;background:none!important'));
  assert.ok(surfaceSource.includes('data-dshm-native-input-right'));
  assert.ok(surfaceSource.includes('__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__'));
  assert.ok(surfaceSource.includes('data-dshm-native-input-left'));
  assert.ok(surfaceSource.includes('__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__'));
  assert.match(patched, /function dshmCreateFrameScheduler\(run\)/);
  assert.match(patched, /const scheduler = dshmCreateFrameScheduler\(\(\) => binding\.snapshot\(\)\);/);
  assert.match(patched, /if \(relevant\) scheduler\.schedule\(\);/);
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const frames = [];
  const cancelledFrames = [];
  let nextFrameId = 0;
  globalThis.requestAnimationFrame = callback => {
    nextFrameId += 1;
    frames.push(callback);
    return nextFrameId;
  };
  globalThis.cancelAnimationFrame = id => {
    cancelledFrames.push(id);
  };
  try {
    let flushes = 0;
    const scheduler = dshmCreateFrameScheduler(() => { flushes += 1; });
    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    assert.equal(frames.length, 1, 'a burst of N notifications must coalesce into one frame');
    assert.equal(flushes, 0, 'scheduled work must wait for the frame callback');
    frames.shift()();
    assert.equal(flushes, 1, 'one coalesced frame must run exactly one snapshot');
    scheduler.schedule();
    assert.equal(frames.length, 1, 'a later notification schedules the next frame');
    frames.shift()();
    assert.equal(flushes, 2, 'the next frame must still run');
    scheduler.schedule();
    const late = frames.shift();
    scheduler.cancel();
    assert.deepEqual(cancelledFrames, [3], 'cancel must cancel the pending frame');
    late();
    scheduler.schedule();
    assert.equal(frames.length, 0, 'scheduling after cancel must be ignored');
    assert.equal(flushes, 2, 'a late callback after cancel must not run');
  } finally {
    if (originalRequestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalCancelAnimationFrame === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  }
  assert.doesNotMatch(patched, /nativeActions\s*=\s*\{\.\.\.inputActions/);
  assert.doesNotMatch(patched, /getRootElement|document\.getSelection/);
  assert.doesNotMatch(patched, /dsh-cl-panel|dsh-ctx-orb-portal/);
  const owner = {};
  const rolelessPluginPortal = { '__reactFiber$fixture': { tag: 5, return: { tag: 0, stateNode: owner, return: null } } };
  const unrelatedPortal = { '__reactFiber$other': { tag: 5, return: { tag: 0, stateNode: {}, return: null } } };
  assert.equal(dshmPortalOwnedByOverlay(rolelessPluginPortal, owner), true);
  assert.equal(dshmPortalOwnedByOverlay(unrelatedPortal, owner), false);
  const decorationStyles = {};
  const decoration = {
    style: { setProperty(name, value, priority) { decorationStyles[name] = [value, priority]; } },
    setAttribute(name, value) { this[name] = value; }
  };
  const ownedChild = { '__reactFiber$owned': { tag: 5, return: { tag: 0, stateNode: owner, return: null } } };
  dshmHideUnownedCardChildren({ children: [ownedChild, decoration] });
  assert.equal(decorationStyles.display[0], 'none');
  assert.equal(decorationStyles.display[1], 'important');
  assert.equal(decoration['aria-hidden'], 'true');
  assert.equal(ownedChild['aria-hidden'], undefined);
  const originalWindow = globalThis.window;
  globalThis.window = { innerWidth: 1200, innerHeight: 800 };
  const fallbackCandidate = (rect, modal = 'false') => ({
    getAttribute: name => name === 'aria-modal' ? modal : null,
    getBoundingClientRect: () => rect
  });
  const fallbackPortal = (candidate, matches = false) => ({
    matches: () => matches,
    querySelector: () => candidate
  });
  const cardRect = { left: 100, top: 500, right: 300, bottom: 700 };
  assert.equal(dshmSafeDomPortalFallback(fallbackPortal(fallbackCandidate({ left: 240, top: 320, right: 600, bottom: 480, width: 360, height: 160 })), cardRect), true);
  assert.equal(dshmSafeDomPortalFallback(fallbackPortal(fallbackCandidate({ left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 }, 'true')), cardRect), false);
  assert.equal(dshmSafeDomPortalFallback(fallbackPortal(fallbackCandidate({ left: 1000, top: 20, right: 1150, bottom: 180, width: 150, height: 160 })), cardRect), false);
  const originalGetComputedStyle = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({
    transform: 'matrix(2, 0, 0, 2, 0, 0)', perspective: 'none', filter: 'none',
    contain: 'none', willChange: 'auto'
  });
  const transformedParent = {
    parentElement: null, offsetWidth: 300, offsetHeight: 200, clientLeft: 0, clientTop: 0,
    scrollLeft: 0, scrollTop: 0,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 600, height: 400 })
  };
  const positionedRoot = { parentElement: transformedParent, style: {} };
  dshmSetViewportRect(positionedRoot, 300, 250, 400, 200);
  assert.equal(positionedRoot.style.left, '100px');
  assert.equal(positionedRoot.style.top, '100px');
  assert.equal(positionedRoot.style.width, '200px');
  assert.equal(positionedRoot.style.height, '100px');
  if (originalGetComputedStyle === undefined) delete globalThis.getComputedStyle;
  else globalThis.getComputedStyle = originalGetComputedStyle;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  // 右槽预留矩形的校验：0 / 缺失 / 非有限值 / 越界都必须落到“不预留空间”。
  const originalRightAnchor = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__;
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 10, y: 20, width: 120, height: 40 };
  assert.deepEqual(dshmRightAnchor(), { x: 10, y: 20, width: 120, height: 40 });
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 10, y: 20, width: 0, height: 40 };
  assert.equal(dshmRightAnchor(), null);
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 10, y: 20 };
  assert.equal(dshmRightAnchor(), null);
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: Number.NaN, y: 20, width: 120, height: 40 };
  assert.equal(dshmRightAnchor(), null);
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 10, y: 20, width: 999999, height: 40 };
  assert.equal(dshmRightAnchor(), null);
  // 隐藏态 / 上屏态的落位：同一个元素只换样式，宽度必须保持可测量。
  const originalDocument = globalThis.document;
  const SESSION = 'session-a';
  const CONTROL_SELECTOR = 'button,a,input,select,textarea,[role="button"],[tabindex]:not([tabindex="-1"])';
  const makeSideStyle = () => ({
    getPropertyValue(name) { return this[name] === undefined ? '' : this[name]; },
    getPropertyPriority(name) { return this[name + 'Priority'] === undefined ? '' : this[name + 'Priority']; },
    setProperty(name, value, priority) { this[name] = value; this[name + 'Priority'] = priority; }
  });
  const makeSideNode = (attr, contentAttr, session, rect = { width: 84, height: 28 }) => {
    const content = {
      style: makeSideStyle(),
      getAttribute: name => name === contentAttr ? session : null,
      getBoundingClientRect: () => typeof rect === 'function' ? rect() : rect
    };
    return {
      style: makeSideStyle(),
      content,
      getAttribute: name => name === attr ? session : null,
      parentElement: { getBoundingClientRect: () => ({ left: 100, top: 400, width: 200, height: 60 }) },
      querySelectorAll: selector => selector === '[' + contentAttr + ']' ? [content]
        : selector === CONTROL_SELECTOR ? [] : []
    };
  };
  const rightContainer = makeSideNode('data-dshm-native-input-right', 'data-dshm-native-input-right-content', SESSION);
  const leftContainer = makeSideNode('data-dshm-native-input-left', 'data-dshm-native-input-left-content', SESSION);
  const staleRight = makeSideNode('data-dshm-native-input-right', 'data-dshm-native-input-right-content', 'session-old');
  const staleLeft = makeSideNode('data-dshm-native-input-left', 'data-dshm-native-input-left-content', 'session-old');
  const duplicateRight = makeSideNode('data-dshm-native-input-right', 'data-dshm-native-input-right-content', SESSION);
  const rightStyle = rightContainer.style;
  const leftStyle = leftContainer.style;
  let rightNodes = [staleRight, rightContainer];
  let leftNodes = [staleLeft, leftContainer];
  const sideSelectors = [];
  globalThis.document = {
    querySelectorAll(selector) {
      sideSelectors.push(selector);
      if (selector === '[data-dshm-native-input-right]') return rightNodes;
      if (selector === '[data-dshm-native-input-left]') return leftNodes;
      return [];
    }
  };
  delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__;
  const hiddenLayout = dshmApplyRightLayout(SESSION);
  assert.equal(hiddenLayout.visible, false);
  assert.equal(hiddenLayout.width, 84);
  assert.equal(rightStyle.width, 'auto');
  assert.equal(rightStyle.visibility, 'hidden');
  assert.equal(rightStyle.visibilityPriority, 'important');
  assert.equal(staleRight.style.visibility, undefined, 'stale session side node must never be laid out');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 120, y: 420, width: 80, height: 40 };
  assert.equal(dshmApplyRightLayout(SESSION).visible, false, 'reserved width below content+padding must stay hidden');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 120, y: 420, width: 200, height: 40 };
  const shownLayout = dshmApplyRightLayout(SESSION);
  assert.equal(shownLayout.visible, true);
  assert.equal(rightStyle.left, '20px');
  assert.equal(rightStyle.top, '20px');
  assert.equal(rightStyle.width, '200px');
  assert.equal(rightStyle.height, '40px');
  assert.equal(rightStyle.visibility, 'visible');
  // padding=0 后 fit 边界按纯内容宽（含 gap）：恰好等于可显示，少 1px 或内容宽 0 必须收回。
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 120, y: 420, width: 84, height: 40 };
  assert.equal(dshmApplyRightLayout(SESSION).visible, true,
    'anchor width equal to measured content width must fit with padding=0');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 120, y: 420, width: 83, height: 40 };
  assert.equal(dshmApplyRightLayout(SESSION).visible, false,
    'anchor width 1px below measured content width must stay hidden');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = { x: 120, y: 420, width: 200, height: 40 };
  const zeroWidthRight = makeSideNode('data-dshm-native-input-right',
    'data-dshm-native-input-right-content', SESSION, { width: 0, height: 28 });
  rightNodes = [zeroWidthRight];
  const zeroWidthLayout = dshmApplyRightLayout(SESSION);
  assert.equal(zeroWidthLayout.width, 0);
  assert.equal(zeroWidthLayout.visible, false, 'zero measured content width must collapse even with a reservation');
  assert.equal(zeroWidthRight.style.visibility, 'hidden');
  assert.equal(zeroWidthRight.style.width, 'auto');
  rightNodes = [staleRight, rightContainer];
  delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__;
  // 旧会话残留不串用：只剩旧节点 / 同一会话重复节点 / 缺会话 id 时一律 fail closed。
  rightNodes = [staleRight];
  assert.equal(dshmApplySideLayout('right', SESSION), null, 'stale side node must not be reused');
  assert.equal(dshmSideSnapshot('right', SESSION).width, 0, 'stale side snapshot must measure zero');
  rightNodes = [rightContainer, duplicateRight];
  assert.equal(dshmApplySideLayout('right', SESSION), null, 'duplicate same-session nodes must fail closed');
  assert.equal(dshmRightSnapshot(SESSION).width, 0, 'ambiguous side snapshot must measure zero');
  rightNodes = [rightContainer];
  assert.equal(dshmApplySideLayout('right', ''), null, 'empty session id must not match');
  assert.equal(dshmApplySideLayout('right', 'x"]'), null, 'session id is never interpolated into selectors');
  rightNodes = [staleRight, rightContainer];
  // 左槽：同一套校验与落位（贴左、padding 取左内边距），只换预留矩形的全局名。
  const originalLeftAnchor = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 120, height: 40 };
  assert.deepEqual(dshmLeftAnchor(), { x: 40, y: 420, width: 120, height: 40 });
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 120, height: 0 };
  assert.equal(dshmLeftAnchor(), null);
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: Number.NaN, y: 420, width: 120, height: 40 };
  assert.equal(dshmLeftAnchor(), null);
  delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
  assert.equal(dshmApplySideLayout('left', SESSION).visible, false, 'no left reservation must keep the left slot hidden');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 140, y: 420, width: 80, height: 40 };
  assert.equal(dshmApplySideLayout('left', SESSION).visible, false,
    'left reserved width below content+padding must stay hidden');
  globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 140, y: 420, width: 200, height: 40 };
  assert.equal(dshmApplySideLayout('left', SESSION).visible, true);
  assert.equal(leftStyle.left, '40px');
  assert.equal(leftStyle.top, '20px');
  assert.equal(staleLeft.style.visibility, undefined, 'stale left session node must never be laid out');
  assert.equal(dshmSideSnapshot('left', SESSION).width, 84, 'left snapshot measures its own content');
  assert.equal(dshmLeftSnapshot(SESSION).controls.length, 0, 'the mock container exposes no controls');
  assert.equal(dshmSideSnapshot('nope', SESSION).width, 0, 'unknown sides never report a size');
  assert.ok(sideSelectors.length > 0 && sideSelectors.every(selector =>
    selector === '[data-dshm-native-input-right]' || selector === '[data-dshm-native-input-left]'),
    'side lookups must only use static attribute selectors');
  delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
  if (originalLeftAnchor === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
  else globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = originalLeftAnchor;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
  if (originalRightAnchor === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__;
  else globalThis.__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__ = originalRightAnchor;
  // 左槽 gap 证据：只认真实 stock `.modes` 的 computed 12/8；无证据/异常值不猜。
  const gapClassMap = { modes: 'uV2eYG_modes' };
  const savedGapDocument = globalThis.document;
  const savedGapComputedStyle = globalThis.getComputedStyle;
  const savedGapLeftAnchor = globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
  try {
    let queriedSelector = null;
    globalThis.document = {
      getElementById: id => id === 'root'
        ? { querySelector: selector => { queriedSelector = selector; return {}; } } : null,
      querySelector: () => { throw new Error('stock .modes lookup must be scoped under #root'); },
      querySelectorAll: () => []
    };
    globalThis.getComputedStyle = () => ({ columnGap: '12px', gap: '12px' });
    assert.equal(dshmLeftContentGap(gapClassMap), 12, 'normal upstream .modes gap is 12px');
    assert.equal(queriedSelector, '.' + gapClassMap.modes);
    globalThis.getComputedStyle = () => ({ columnGap: '8px', gap: '8px' });
    assert.equal(dshmLeftContentGap(gapClassMap), 8, 'compact upstream .modes gap is 8px');
    globalThis.getComputedStyle = () => ({ gap: '8px' });
    assert.equal(dshmLeftContentGap(gapClassMap), 8, 'shorthand gap is accepted when columnGap is empty');
    for (const bad of ['0px', '6px', '10px', '12.5px', 'normal', '', undefined, null]) {
      globalThis.getComputedStyle = () => ({ columnGap: bad, gap: bad });
      assert.equal(dshmLeftContentGap(gapClassMap), 0, 'only real 12/8 evidence is accepted: ' + String(bad));
    }
    globalThis.getComputedStyle = () => { throw new Error('computed style unavailable'); };
    assert.equal(dshmLeftContentGap(gapClassMap), 0, 'throwing computed style must fall back to no gap');
    globalThis.getComputedStyle = () => ({ columnGap: '8px' });
    assert.equal(dshmLeftContentGap(null), 0, 'missing class map must not guess a gap');
    assert.equal(dshmLeftContentGap({}), 0, 'class map without modes must not guess a gap');
    assert.equal(dshmLeftContentGap({ modes: '' }), 0, 'empty modes class must not match arbitrary nodes');
    // `.modes` 缺失/不可用时就近读取同规则的 `.tools` computed gap（真实容器查询结果，不推算外框断点）。
    const toolsClassMap = { modes: 'uV2eYG_modes', tools: 'uV2eYG_tools' };
    const toolSelectors = [];
    globalThis.document = {
      getElementById: id => id === 'root' ? {
        querySelector: selector => {
          toolSelectors.push(selector);
          return selector === '.' + toolsClassMap.tools ? {} : null;
        }
      } : null,
      querySelector: () => { throw new Error('stock gap lookup must be scoped under #root'); },
      querySelectorAll: () => []
    };
    globalThis.getComputedStyle = () => ({ columnGap: '12px', gap: '12px' });
    assert.equal(dshmLeftContentGap(toolsClassMap), 12, 'missing .modes reads real stock .tools gap 12px');
    assert.deepEqual(toolSelectors.slice(0, 2), ['.' + toolsClassMap.modes, '.' + toolsClassMap.tools],
      'gap lookup checks stock .modes first, then stock .tools');
    globalThis.getComputedStyle = () => ({ columnGap: '8px', gap: '8px' });
    assert.equal(dshmLeftContentGap(toolsClassMap), 8, 'missing .modes reads real compact stock .tools gap 8px');
    assert.equal(dshmLeftContentGap({ tools: toolsClassMap.tools }), 8, 'tools-only map still reads real gap');
    globalThis.getComputedStyle = () => ({ columnGap: 'normal', gap: 'normal' });
    assert.equal(dshmLeftContentGap(toolsClassMap), 0, 'unusable .tools gap must not guess');
    globalThis.getComputedStyle = () => ({ columnGap: '12px', gap: '12px' });
    assert.equal(dshmLeftContentGap({ modes: toolsClassMap.modes, tools: 'uV2eYG_row' }), 0,
      'stock .row is never queried as a gap source');
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    assert.equal(dshmLeftContentGap(toolsClassMap), 0, 'missing stock .modes and .tools must not guess a gap');
    globalThis.getComputedStyle = () => ({ columnGap: '8px', gap: '8px' });
    globalThis.document = {
      getElementById: id => id === 'root'
        ? { querySelector: selector => selector === '.' + gapClassMap.modes ? {} : null } : null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    const gapWriteCalls = [];
    const syncedContent = {
      style: {
        _gap: undefined,
        get gap() { return this._gap; },
        set gap(value) { gapWriteCalls.push(value); this._gap = value; }
      }
    };
    assert.equal(dshmSyncLeftContentGap(syncedContent, gapClassMap), 8);
    assert.equal(syncedContent.style.gap, '8px');
    dshmSyncLeftContentGap(syncedContent, gapClassMap);
    assert.deepEqual(gapWriteCalls, ['8px'], 'unchanged gap must not rewrite inline style');
    globalThis.getComputedStyle = () => ({ columnGap: '12px' });
    dshmSyncLeftContentGap(syncedContent, gapClassMap);
    assert.equal(syncedContent.style.gap, '12px');
    globalThis.getComputedStyle = () => ({ columnGap: 'normal' });
    dshmSyncLeftContentGap(syncedContent, gapClassMap);
    assert.equal(syncedContent.style.gap, '', 'no evidence clears gap instead of guessing');
    // 左槽测量上报必须包含多插件间 gap，且 fit 用含 gap 的实测宽判定 12 -> 8。
    const gapLeft = makeSideNode('data-dshm-native-input-left',
      'data-dshm-native-input-left-content', SESSION,
      () => ({ width: 61 * 2 + (parseFloat(gapLeft.content.style.gap) || 0), height: 28 }));
    globalThis.document = {
      getElementById: id => id === 'root'
        ? { querySelector: selector => selector === '.' + gapClassMap.modes ? {} : null } : null,
      querySelector: () => null,
      querySelectorAll: selector => selector === '[data-dshm-native-input-left]' ? [gapLeft] : []
    };
    globalThis.getComputedStyle = () => ({ columnGap: '12px' });
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 134, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, gapClassMap).visible, true,
      'left fit must use measured width including the 12px gap');
    assert.equal(dshmSideSnapshot('left', SESSION, gapClassMap).width, 134,
      'left snapshot must report width including gap');
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 133, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, gapClassMap).visible, false,
      'left anchor below width including gap must stay hidden');
    globalThis.getComputedStyle = () => ({ columnGap: '8px' });
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 130, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, gapClassMap).visible, true,
      'compact left fit follows the measured 8px gap');
    assert.equal(dshmSideSnapshot('left', SESSION, gapClassMap).width, 130,
      'compact left snapshot reports width including 8px gap');
    globalThis.document = {
      getElementById: id => id === 'root'
        ? { querySelector: selector => selector === '.' + toolsClassMap.tools ? {} : null } : null,
      querySelector: () => null,
      querySelectorAll: selector => selector === '[data-dshm-native-input-left]' ? [gapLeft] : []
    };
    globalThis.getComputedStyle = () => ({ columnGap: '8px', gap: '8px' });
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 129, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, toolsClassMap).visible, false,
      'missing .modes compact .tools gap: anchor 129 (122 + 8) must stay hidden');
    assert.equal(gapLeft.content.style.gap, '8px', 'missing .modes sync writes real .tools tier 8px');
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 130, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, toolsClassMap).visible, true,
      'missing .modes compact .tools gap: anchor 130 fits two 61px controls plus 8px gap');
    globalThis.document = {
      getElementById: id => id === 'root'
        ? { querySelector: selector => selector === '.' + gapClassMap.modes ? {} : null } : null,
      querySelector: () => null,
      querySelectorAll: selector => selector === '[data-dshm-native-input-left]' ? [gapLeft] : []
    };
    globalThis.getComputedStyle = () => ({ columnGap: 'normal' });
    globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = { x: 40, y: 420, width: 122, height: 40 };
    assert.equal(dshmApplySideLayout('left', SESSION, gapClassMap).visible, true,
      'without evidence no gap is fabricated');
    assert.equal(dshmSideSnapshot('left', SESSION, gapClassMap).width, 122,
      'without evidence reported width has no invented gap');
  } finally {
    if (savedGapLeftAnchor === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__;
    else globalThis.__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__ = savedGapLeftAnchor;
    if (savedGapComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = savedGapComputedStyle;
    if (savedGapDocument === undefined) delete globalThis.document;
    else globalThis.document = savedGapDocument;
  }
  // 只有真实指针才算授权。
  dshmRightPress.at = 0;
  dshmNoteRightPointerDown({ isTrusted: false });
  assert.equal(dshmRightPress.at, 0);
  dshmNoteRightPointerDown({ isTrusted: true });
  assert.ok(dshmRightPress.at > 0);
  dshmRightPress.at = 0;
  assert.equal(nativePluginInputOverlaySource(patched), patched);
  // 旧核心（上一版 padding=6 / 旧组件）重打必须整块更新，且再次重打幂等。
  const oldCorePatched = patched.slice(0, patched.indexOf(BINDING_MARK))
    + BINDING_MARK
    + 'const INPUT_RIGHT_PADDING=6;const INPUT_LEFT_PADDING=6;const INPUT_SIDES=[{"key":"right","padding":6},{"key":"left","padding":6}];\n'
    + COMPONENT_MARK + 'function DshmNativeInputOverlay(){return null}\n' + COMPONENT_ANCHOR
    + patched.slice(patched.indexOf(COMPONENT_ANCHOR) + COMPONENT_ANCHOR.length);
  assert.notEqual(oldCorePatched, patched);
  assert.equal(nativePluginInputOverlaySource(oldCorePatched), patched,
    'old core patched with the previous module must upgrade to the new padding/gap implementation');
  assert.equal(nativePluginInputOverlaySource(patched), patched);
  // 撤销必须逐字回到上游原文：只有这样才能每次重打都带上最新组件（避免"标记已存在就跳过"的陈旧产物）。
  assert.equal(unapplyPatches(patched), fixture, 'unapplying the injected blocks must restore the upstream source');
  assert.equal(nativePluginInputOverlaySource(unapplyPatches(patched)), patched,
    're-injecting the unapplied source must reproduce the same patched text');
  assert.throws(() => nativePluginInputOverlaySource(fixture.replace(SLOT_ANCHOR, 'children:null')), /stock slot anchor changed/);
  assert.throws(() => nativePluginInputOverlaySource(fixture.replace(RIGHT_SLOT_ANCHOR, 'null')), /right slot anchor changed/);
  assert.throws(() => nativePluginInputOverlaySource(fixture.replace(LEFT_SLOT_ANCHOR, 'null')), /left slot anchor changed/);
}

if (process.argv.includes('--self-test')) selfTest();
