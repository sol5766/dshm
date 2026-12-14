#!/usr/bin/env node
/**
 * 门禁：WebUI 官方槽位契约（对齐随包 WebUI 的注册接口）。
 *
 * 【解决什么】ArkUI 工作台要承接第三方插件，前提是"WebUI 有哪些槽位、每个槽位在原生这边
 * 怎么处理"有一份可核对的口径。只靠文档会漂：核心升级会新增/改名字槽位，而原生侧不会自己
 * 报错——插件界面就这么静默丢了。这里把清单固化成契约文件，并逐项要求分类：
 *
 *   · `native`：由某个既有插件面模式在原生区域里承载（`mode` 必须同时存在于宿主插件面
 *     `lib/client.js` 与 ArkUI 侧的模式常量里，否则就是"契约指了一个不存在的面"）；
 *     父槽已经转正、子槽只是挂在它里面被一起渲染的，可以写 `via: <父槽 id>`——门禁要求
 *     父槽也在契约里、也是 `native`、且两边 `mode` 一致，"借父槽白拿 native"这条路直接堵死；
 *   · `webui-fallback`：原生没有对应区域，插件 UI 仍在**原版 WebUI 壳**里原样渲染（必须写
 *     清楚为什么只能回退）；
 *   · `host-only`：没有可见 UI，只有 Host 行为（必须写清楚靠什么承接）。
 *
 * 【怎么查】默认只读契约自洽 + 与核心树对账（`dist/core/work` 里有解包核心时）。
 *   `--write`  以核心树为准重扫，保留已有人工分类；新槽位落成 `unclassified`（门禁判红，
 *              逼着分类，不给"默认通过"）。
 *   `--self-test` 变异体：篡改 mode / 删槽位 / 缺说明 / 核心多一个未登记的槽位 / `via`
 *              指向未转正或不存在 / 置未分类，七类都必须判红。
 *
 * 退出码：0 通过（或仅缺核心树时跳过对账）；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coreVersionOf,
  findCoreTrees,
  scanCoreTree
} from './lib/webui-slot-surface.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const HOST_CLIENT = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const SURFACE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets');

const SURFACES = ['native', 'webui-fallback', 'host-only', 'unclassified'];

/**
 * 正文节点族（wave4）：这些 mode 的 native 行必须双登记宿主锚点——`anchor` 同时引用
 * 宿主 client.js 选座面与 ArkUI 挂载点，缺一即判红，避免"只挂了 mode、另一侧没有落点"。
 */
const NODE_FAMILY_MODES = new Set(['conversation-node', 'command-view', 'tool-node', 'trajectory-node']);

/**
 * 家族默认分类：只写**已有原生面且有证据**的家族。
 * 新核心带来的槽位若命中这里就按家族落，否则 `unclassified` 交给下一轮人工判断。
 * 第三列是原生模式，第四列是要写进契约的理由（为什么算原生 / 已知边界）。
 */
const FAMILIES = [
  [/^deliverables\.file\.actions$/, 'native', 'assistant-actions',
    '交付面尾部（DeliverablesTail）注册在 turnTail 槽里，经轮次尾部同卡进入原生', 'conversation.chat.turnTail'],
  [/^deliverables\.review\.file\.actions$/, 'native', 'right-dock',
    '变更评审页签（ReviewTab）注册在 sidebar.right.pane.tab 里，随该页签在右坞里渲染', 'sidebar.right.pane.tab'],
  [/^forge\.change-request\.card\.actions$/, 'native', 'session-panel',
    'Forge 变更请求卡片是会话面板 change-requests 分区的 children，随该分区渲染', 'conversation.session.panel.section'],
  [/^forge\.(changes\.(toolbar|file\.menu)|diff\.(line\.annotation|comment\.actions))$/, 'native', 'right-dock',
    'Forge 变更页签挂在自己注册的 sidebar.right.pane.tab 下，随右坞页签渲染', 'sidebar.right.pane.tab'],
  [/^forge\.review\.conversation$/, 'webui-fallback', undefined,
    '评审页整页是 main 面板 key `forge-review`，在宿主保留集里（原生只列第三方面板），所以没有原生承载面'],
  [/^conversation\.chat\.aside$/, 'native', 'session-panel',
    '旁栏与会话面板是同一个原版 SessionPanel 的两个挂载点：原生按会话面板呈现，浮层位置不复刻'],
  [/^settings\.general\.(item|group)/, 'native', 'general-extensions',
    '通用设置里由插件追加的子项，原生设置面板按原版条目投影'],
  [/^settings\.section$/, 'native', 'settings',
    '插件面设置模式把原版分区块列成目录；原生设置侧栏仍是固定 15 项'],
  [/^settings\.section\.view$/, 'native', 'settings',
    '插件面设置模式用 renderFactorySlot 渲染原版分区正文'],
  [/^conversation\.input\.(right|overlay)$/, 'native', 'input-overlay',
    '输入浮层在同一份 input-overlay 页面里挂原版槽（右槽另把实测宽度回传原生）'],
  [/^conversation\.input\.dock$/, 'native', 'composer-dock',
    '输入卡 dock 槽由原生输入区按原版控件投影'],
  [/^conversation\.session\.header\.utilities$/, 'native', 'session-header',
    '会话标题栏工具条按需打开原版 utilities 槽'],
  [/^conversation\.view$/, 'native', 'conversation-views',
    '会话视图切换器渲染原版 conversation.view 注册项'],
  [/^conversation\.session\.panel\.(section|indicator|environment\.row)/, 'native', 'session-panel',
    '会话面板分区、指示器与环境行由会话面板模式承载'],
  [/^(sidebar\.right\.pane\.tab|rightbar|sidebar\.right\.tab\.(guide|menu\.item))/, 'native', 'right-dock',
    '右坞按 kind 选中原版页签；窄窗/宽窗读数与第三方页签样本见覆盖矩阵'],
  [/^sidebar\.right\.tab\.document/, 'native', 'file-viewer',
    '文件查看器模式渲染原版文档页签及其动作'],
  [/^sidebar\.right\.tab\.files\.actions$/, 'native', 'file-actions',
    '文件动作菜单由原生动作面按原版注册项投影'],
  [/^sidebar\.panellist\.actions$/, 'native', 'sidebar-more',
    '侧栏「更多」打开原版入口菜单，使用真实 sidebar.panellist.actions 槽'],
  [/^sidebar\.footer\.action$/, 'native', 'sidebar-footer',
    '侧栏页脚动作卡由 footer 模式投影成账号行上方的原生卡（宽高由原生回传），页面只露出该槽'],
  [/^sidebar\.workspaces\.session\.menu\.item$/, 'native', 'sidebar-more',
    '会话行菜单项由原生菜单按原版注册项压平'],
  [/^contextMenu\.content$/, 'native', 'native-menu',
    '上下文菜单按原版 resolve/select 压平成原生菜单项'],
  [/^contextMenu\.icon$/, 'native', 'shell-overlay',
    '原版菜单兜底回退 shell-overlay 时整段挂入原版菜单 portal，图标槽随菜单项渲染；native-menu 投影只保留 iconKey', 'shell.overlay'],
  [/^shell\.overlay$/, 'native', 'shell-overlay',
    '整壳浮层用原版 contextMenus.open 上屏，正文 CSS 收起'],
  [/^sidebar\.session\.row\./, 'native', 'sidebar-session-row',
    '会话行内三槽按行内投影卡承接（悬停/焦点/行菜单）'],
  [/^conversation\.chat\.assistant-actions$/, 'native', 'assistant-actions',
    '消息操作条按原版注册项投影为原生按钮'],
  [/^conversation\.chat\.turnTail$/, 'native', 'assistant-actions',
    '轮次尾部扩展与消息动作同卡：原版 TurnTailNodeView 的根本来就装这两段，只投影动作会丢 turnTail'],
  [/^sidebar\.chat\.conversation$/, 'native', 'right-dock',
    '子智能体的侧栏会话页签挂在 sidebar.right.pane.tab 下，随该页签在右坞里渲染', 'sidebar.right.pane.tab'],
  [/^conversation\.approval\.card$/, 'webui-fallback', undefined,
    '原生审批界面是 ArkUI 自绘（独立按钮/状态样式），没有承载原版审批卡与详情的面'],
  [/^conversation\.approval\.detail$/, 'webui-fallback', undefined,
    '审批详情由原版审批卡内部渲染；原生审批是自绘面，未承载它'],
  [/^conversation\.chat\.node$/, 'native', 'assistant-render',
    '正文节点渲染扩展按节点投影；逐槽未单独核验'],
  [/^conversation\.chat\.(reasoning\.body|message\.images)$/, 'native', 'assistant-render',
    'assistant-step 注册树声明的正文子槽，随 conversation.chat.node 整段渲染', 'conversation.chat.node'],
  [/^conversation\.chat\.commandview$/, 'native', 'command-view',
    'command 独立节点族按 data-chat-flow-kind=command 选座，挂 command-view 原生挂载点'],
  [/^tool\.call\.toolview$/, 'native', 'tool-node',
    'tool-call 独立节点族按 data-chat-flow-kind=tool-call 选座，挂 tool-node 原生挂载点'],
  [/^tool\.call\.images$/, 'native', 'tool-node',
    'tool-call 族图片槽与 toolview 同族同 mode，挂在 tool-node 挂载点下', 'tool.call.toolview'],
  [/^conversation\.trajectory\.images$/, 'native', 'trajectory-node',
    'trajectory 独立视图族按 trajectory-node 选座，挂 trajectory-node 原生挂载点；Pane 拦截接线另线落地'],
  [/^conversation\.chat\.user\.before$/, 'native', 'user-before',
    '用户消息前置槽按消息标识与轮次精确定位后渲染原版扩展'],
  [/^conversation\.hero\.options$/, 'native', 'hero-options',
    '空态选项由原生空态面板渲染原版 hero.options'],
  [/^(main|sidebar\.panellist)$/, 'native', 'main-panel',
    '主区面板按 ctx.slots.entries(main) 与 sidebar.panellist 的同名 id/key 选中']
];

const FALLBACK_NOTE = '原生工作台没有对应区域；切到原版 WebUI 壳（同一 Host）即原样渲染';

/**
 * 回退项的**逐条理由**：命中就先于通用文案使用。
 * 每条都要说清"为什么原生这边确实没有原样承载面"，避免 100 多条回退共用一句空话。
 */
const FALLBACK_NOTES = [
  [/^(plugins\.|main\.conversation$)/,
    '属于 main 面板（conversation / plugins）里的原版页面；这些 key 在宿主保留集里，原生用自己的页面，只能经原版 WebUI 查看'],
  [/^settings\./,
    '原生设置面板是 ArkUI 自绘（固定 15 分区），原版设置页的 chrome 与分区正文不原样承载'],
  [/^conversation\.chat\.(flow|markdown\.fence|text-interaction)$/,
    '视图级委托 / 列级浮层 / 整列容器，不在任一 seat 子树内；待 flow 列祖先选座面接入 conversation-node'],
  [/^(conversation\.user\.text\.node|conversation\.chat\.user\.images|conversation\.chat\.user\.content|conversation\.user\.text)$/,
    '用户节点被 USER_BEFORE_HOOK 整段替换：hook 只投影 before 链，user-node seat 子节点未保留；待 hook 扩展投影 seat children'],
  [/^tool\.view\.cordis$/,
    '工具结果视图在原生是自绘（含 cordis 面板另走主区定向），原版 cordis 视图只在整段渲染或原版 WebUI 里生效'],
  [/^conversation\.input\.(attachments|left|model|model\.label|model\.options|model\.pane|permission|plan|placeholder|activity)$/,
    '原生输入区是 RichEditor 自绘（含模型选择、附件、权限与计划控件），原版这些输入子槽不在原生链上'],
  [/^(shell\.quota-notice|workspace\.toast)$/,
    '原生有自己的额度提示与 toast 呈现，原版 overlay toast 不原样复用'],
  [/^(shell\.(leading|bottom)|sidebar|sidebar\.brand\.(mark|name)|conversation\.header|conversation\.header\.leading|conversation\.session)$/,
    '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载']
];

/** 从宿主插件面与 ArkUI 侧各取一遍模式常量，返回交集。 */
export function readModes() {
  const host = readFileSync(HOST_CLIENT, 'utf8');
  const surface = readFileSync(SURFACE, 'utf8');
  const hostModes = new Set();
  for (const hit of host.matchAll(/const MODE_[A-Z0-9_]+\s*=\s*'([^']+)'/g)) { hostModes.add(hit[1]); }
  const surfaceModes = new Set();
  for (const hit of surface.matchAll(/export const DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+:\s*string\s*=\s*'([^']+)'/g)) {
    surfaceModes.add(hit[1]);
  }
  return { hostModes, surfaceModes };
}

function classify(id) {
  for (const [pattern, surface, mode, note, via] of FAMILIES) {
    if (pattern.test(id)) {
      const out = { surface, mode, note };
      if (via !== undefined) { out.via = via; }
      return out;
    }
  }
  for (const [pattern, note] of FALLBACK_NOTES) {
    if (pattern.test(id)) { return { surface: 'webui-fallback', note }; }
  }
  return { surface: 'webui-fallback', note: FALLBACK_NOTE };
}

/** 纯校验：契约自洽 + 与核心扫描结果对账。返回错误串数组。 */
export function validateContract(contract, coreScan, modes) {
  const errors = [];
  if (contract === null || typeof contract !== 'object') { return ['契约不是对象']; }
  if (contract.schema !== 1) { errors.push(`schema 必须是 1，实际 ${String(contract.schema)}`); }
  const groups = [
    ['slots', contract.slots],
    ['factories', contract.factories]
  ];
  // 父槽索引：`via` 声明"我由哪个已转正的槽承载"，父子必须同模式且父已 native。
  const nativeIndex = new Map();
  for (const [, rows] of groups) {
    for (const row of Array.isArray(rows) ? rows : []) {
      if (typeof row?.id === 'string') { nativeIndex.set(row.id, row); }
    }
  }
  for (const [name, rows] of groups) {
    if (!Array.isArray(rows)) { errors.push(`${name} 不是数组`); continue; }
    const seen = new Set();
    for (const row of rows) {
      const id = typeof row?.id === 'string' ? row.id : '';
      if (id.length === 0) { errors.push(`${name} 里有条目缺 id`); continue; }
      if (seen.has(id)) { errors.push(`${name} 里 ${id} 重复`); }
      seen.add(id);
      if (!SURFACES.includes(row.surface)) {
        errors.push(`${name} ${id} 的 surface 非法：${String(row.surface)}`);
        continue;
      }
      if (row.surface === 'unclassified') {
        errors.push(`${name} ${id} 还没分类（unclassified）`);
        continue;
      }
      if (row.surface === 'native') {
        const mode = typeof row.mode === 'string' ? row.mode : '';
        if (mode.length === 0) { errors.push(`${name} ${id} 标了 native 却没写 mode`); }
        else if (!modes.hostModes.has(mode)) { errors.push(`${name} ${id} 的 mode ${mode} 不在宿主插件面模式里`); }
        else if (!modes.surfaceModes.has(mode)) { errors.push(`${name} ${id} 的 mode ${mode} 不在 ArkUI 插件面模式里`); }
        if (NODE_FAMILY_MODES.has(mode)) {
          const anchor = typeof row.anchor === 'string' ? row.anchor.trim() : '';
          if (anchor.length < 8) {
            errors.push(`${name} ${id} 的 mode ${mode} 属于节点族，缺宿主锚点 anchor（mode + host anchor 双登记）`);
          } else if (!anchor.includes('client.js') || !anchor.includes('DesktopNativePluginSurface.ets')) {
            errors.push(`${name} ${id} 的 anchor 必须同时引用宿主 client.js 与 ArkUI 挂载点文件（双登记）`);
          }
        }
        if (row.via !== undefined) {
          const via = typeof row.via === 'string' ? row.via : '';
          const owner = nativeIndex.get(via);
          if (via.length === 0) { errors.push(`${name} ${id} 的 via 是空的`); }
          else if (via === id) { errors.push(`${name} ${id} 的 via 指向自己`); }
          else if (owner === undefined) {
            errors.push(`${name} ${id} 的 via ${via} 不在契约里（父槽必须先登记）`);
          } else if (owner.surface !== 'native') {
            errors.push(`${name} ${id} 的 via ${via} 还不是 native（父槽没转正就不能拿它当承载）`);
          } else if (owner.mode !== mode) {
            errors.push(`${name} ${id} 的 mode ${mode} 与 via ${via} 的 ${String(owner.mode)} 不一致`);
          }
        }
      } else if (typeof row.note !== 'string' || row.note.trim().length < 6) {
        errors.push(`${name} ${id} 标了 ${row.surface} 却没写清楚理由（note）`);
      }
      /*
       * 台账漂移闸：家族表（FAMILIES）判"已有原生承载面"的槽，台账不许再写 webui-fallback。
       * 2026-12-14 发现 `sidebar.footer.action` 就是这种形态：footer 模式两侧都实现、真机样本也在，
       * 台账却还写着"整壳布局不承载"。只靠人工复核会反复漂，这里让"表与台账不一致"直接判红。
       */
      if (row.surface === 'webui-fallback') {
        const verdict = classify(id);
        if (verdict.surface === 'native') {
          errors.push(`${name} ${id} 家族表判为原生（mode ${String(verdict.mode)}），台账却写 webui-fallback`);
        }
      }
    }
  }
  if (coreScan !== null && coreScan !== undefined) {
    for (const [name, rows, scanned] of [
      ['slots', contract.slots, coreScan.slots],
      ['factories', contract.factories, coreScan.factories]
    ]) {
      const have = new Set((rows ?? []).map((row) => row?.id));
      const core = new Set((scanned ?? []).map((row) => row.id));
      for (const id of core) { if (!have.has(id)) { errors.push(`核心有 ${name} ${id}，契约里没有（跑 --write）`); } }
      for (const id of have) { if (!core.has(id)) { errors.push(`契约有 ${name} ${id}，当前核心里没有（跑 --write）`); } }
    }
  }
  return errors;
}

/** 以核心扫描为准重建契约，保留已有人工分类。 */
function rebuild(contract, coreScan) {
  const keep = new Map();
  for (const row of [...(contract.slots ?? []), ...(contract.factories ?? [])]) {
    if (typeof row?.id === 'string') { keep.set(row.id, row); }
  }
  const merge = (rows) => rows.map((row) => {
    const previous = keep.get(row.id);
    if (previous !== undefined && SURFACES.includes(previous.surface) && previous.surface !== 'unclassified') {
      const out = { id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '',
        surface: previous.surface };
      if (previous.mode !== undefined) { out.mode = previous.mode; }
      if (previous.via !== undefined) { out.via = previous.via; }
      if (previous.anchor !== undefined) { out.anchor = previous.anchor; }
      if (previous.note !== undefined) { out.note = previous.note; }
      return out;
    }
    const guess = classify(row.id);
    const out = { id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '',
      surface: guess.surface };
    if (guess.mode !== undefined) { out.mode = guess.mode; }
    if (guess.via !== undefined) { out.via = guess.via; }
    if (guess.note !== undefined) { out.note = guess.note; }
    return out;
  });
  const slots = merge(coreScan.slots);
  const factories = (coreScan.factories ?? []).map((row) => {
    const previous = keep.get(row.id);
    const base = { id: row.id, owner: row.owner ?? '' };
    if (previous !== undefined && SURFACES.includes(previous.surface) && previous.surface !== 'unclassified') {
      const out = { ...base, surface: previous.surface };
      if (previous.mode !== undefined) { out.mode = previous.mode; }
      if (previous.via !== undefined) { out.via = previous.via; }
      if (previous.anchor !== undefined) { out.anchor = previous.anchor; }
      if (previous.note !== undefined) { out.note = previous.note; }
      return out;
    }
    const guess = classify(row.id);
    const out = { ...base, surface: guess.surface };
    if (guess.mode !== undefined) { out.mode = guess.mode; }
    if (guess.via !== undefined) { out.via = guess.via; }
    if (guess.note !== undefined) { out.note = guess.note; }
    return out;
  });
  return {
    schema: 1,
    core: coreVersionOf(coreScan.root),
    generatedBy: 'tools/lib/webui-slot-surface.mjs',
    surfaces: {
      native: '由既有插件面模式在 ArkUI 原生区域里承载；mode 必须同时存在于宿主插件面与 ArkUI 侧',
      'webui-fallback': '原生没有对应区域，插件 UI 在切出的原版 WebUI 壳里原样渲染',
      'host-only': '没有可见 UI，只有 Host 行为；note 写清由谁承接',
      unclassified: '尚未分类；门禁判红，必须人工定性后才能通过',
      via: '可选：声明该槽由哪个已转正的父槽一起渲染；父槽必须也是 native 且 mode 相同'
    },
    slots,
    factories
  };
}

function loadCore() {
  const trees = findCoreTrees(ROOT);
  if (trees.length === 0) { return null; }
  return scanCoreTree(trees[trees.length - 1]);
}

function summarize(contract) {
  const tally = new Map();
  for (const row of [...(contract.slots ?? []), ...(contract.factories ?? [])]) {
    const key = row.surface === 'native' ? `native:${row.mode}` : String(row.surface);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return [...tally.entries()].sort((left, right) => right[1] - left[1])
    .map(([key, count]) => `${key}=${count}`).join(' ');
}

function main() {
  const args = process.argv.slice(2);
  if (!existsSync(CONTRACT)) { console.error(`❌ 缺少契约文件：${CONTRACT}`); process.exit(3); }
  for (const file of [HOST_CLIENT, SURFACE]) {
    if (!existsSync(file)) { console.error(`❌ 缺少前置文件：${file}`); process.exit(3); }
  }
  const modes = readModes();
  const text = readFileSync(CONTRACT, 'utf8');
  let contract;
  try {
    contract = JSON.parse(text);
  } catch (error) {
    console.error(`❌ 契约不是合法 JSON：${error.message}`);
    process.exit(1);
  }
  const core = loadCore();

  if (args.includes('--write')) {
    if (core === null) { console.error('❌ 没有核心树可扫（dist/core/work 下缺解包核心）'); process.exit(3); }
    const next = rebuild(contract, core);
    contract = next;
    writeFileSync(CONTRACT, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    console.log(`写入 ${CONTRACT}：全 ${next.slots.length} 槽 / ${next.factories.length} 工厂（核心 ${next.core}）`);
    console.log(`分类：${summarize(next)}`);
  }

  if (args.includes('--self-test')) {
    // 没有解包核心树时用契约自身当扫描结果：这样"少一条 / 多一条"两类变异体在 CI 里也真的会被判红，
    // 而不是因为对账被跳过就静默通过。
    const base = core ?? {
      root: 'synthetic',
      slots: contract.slots.map((row) => ({ id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '' })),
      factories: contract.factories.map((row) => ({ id: row.id, owner: row.owner ?? '' }))
    };
    const failures = [];
    const expectFail = (name, mutated, scan = base) => {
      const errors = validateContract(mutated, scan, modes);
      if (errors.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${errors[0]}`); }
    };
    const clone = () => JSON.parse(JSON.stringify(contract));
    const firstNative = contract.slots.find((row) => row.surface === 'native');

    const brokenMode = clone();
    brokenMode.slots.find((row) => row.id === firstNative.id).mode = 'no-such-mode';
    expectFail('native 指向不存在的模式', brokenMode);

    const dropped = clone();
    dropped.slots = dropped.slots.filter((row) => row.id !== firstNative.id);
    expectFail('契约少了一个核心槽位', dropped);

    const noNote = clone();
    const fallback = noNote.slots.find((row) => row.surface === 'webui-fallback');
    delete fallback.note;
    expectFail('回退项没有写明理由', noNote);

    const unclassified = clone();
    unclassified.slots[0].surface = 'unclassified';
    expectFail('槽位没分类', unclassified);

    // `via`（经父槽承载）必须指向已转正、同模式的父槽；两条都要能判红。
    const viaFallback = clone();
    const viaRow = viaFallback.slots.find((row) => row.surface === 'native');
    viaRow.via = viaFallback.slots.find((row) => row.surface === 'webui-fallback').id;
    expectFail('via 指向还没转正的父槽', viaFallback);

    const viaMissing = clone();
    viaMissing.slots.find((row) => row.surface === 'native').via = 'synthetic.no.such.slot';
    expectFail('via 指向不存在的父槽', viaMissing);

    // via 父槽虽然已转正，但两边 mode 必须一致；跨模式借父槽也要判红。
    const viaMismatch = clone();
    const mismatchRow = viaMismatch.slots.find((row) => row.id === 'shell.overlay');
    mismatchRow.via = 'contextMenu.content';
    expectFail('via 父槽模式不一致', viaMismatch);

    // 台账漂移：家族表已判原生的槽退回 webui-fallback，必须判红（2026-12-14 footer 的真实形态）。
    const footerDrift = clone();
    const footerRow = footerDrift.slots.find((row) => row.id === 'sidebar.footer.action');
    footerRow.surface = 'webui-fallback';
    delete footerRow.mode;
    footerRow.note = '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载';
    expectFail('家族表判原生的槽在台账里退回 webui-fallback', footerDrift);

    // 本轮新增家族：contextMenu.icon 判 shell-overlay；退回 fallback 同样必须判红。
    const iconDrift = clone();
    const iconRow = iconDrift.slots.find((row) => row.id === 'contextMenu.icon');
    iconRow.surface = 'webui-fallback';
    delete iconRow.mode;
    delete iconRow.via;
    iconRow.note = '原生上下文菜单按原版注册项压平成菜单项，不画原版图标';
    expectFail('家族表判原生的 contextMenu.icon 退回 webui-fallback', iconDrift);

    // 第二轮：assistant-step 正文子槽判 assistant-render；退回 fallback 同样必须判红（两条各一）。
    const bodyDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '原生会话正文用自己的渲染器；原版正文渲染器只在整段渲染或原版 WebUI 里生效';
      return mutated;
    };
    expectFail('家族表判原生的 reasoning.body 退回 webui-fallback',
      bodyDrift('conversation.chat.reasoning.body'));
    expectFail('家族表判原生的 message.images 退回 webui-fallback',
      bodyDrift('conversation.chat.message.images'));

    // 节点族双登记（wave4）：缺 anchor / 只登记一侧 / 退回 fallback 三类都必须判红。
    const nodeDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      delete row.anchor;
      row.note = '原生会话正文用自己的渲染器；原版节点渲染器只在整段渲染或原版 WebUI 里生效';
      return mutated;
    };
    const noAnchor = clone();
    delete noAnchor.slots.find((entry) => entry.id === 'conversation.chat.commandview').anchor;
    expectFail('节点族 native 行缺宿主锚点 anchor', noAnchor);

    const halfAnchor = clone();
    halfAnchor.slots.find((entry) => entry.id === 'tool.call.toolview').anchor =
      'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:6439';
    expectFail('anchor 只登记宿主侧、缺 ArkUI 挂载点', halfAnchor);

    expectFail('家族表判原生的 commandview 退回 webui-fallback', nodeDrift('conversation.chat.commandview'));
    expectFail('家族表判原生的 toolview 退回 webui-fallback', nodeDrift('tool.call.toolview'));
    expectFail('家族表判原生的 trajectory.images 退回 webui-fallback', nodeDrift('conversation.trajectory.images'));

    const extraCore = {
      root: base.root,
      slots: [...(base.slots ?? []), { id: 'synthetic.new.slot', kind: 'list', scope: '', owner: 'synthetic' }],
      factories: base.factories ?? []
    };
    expectFail('核心多出一个未登记的槽位', clone(), extraCore);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${failures.length === 0 ? '全部' : failures.length} 类变异体判红`);
  }

  const errors = validateContract(contract, core, modes);
  if (errors.length > 0) {
    for (const error of errors.slice(0, 40)) { console.log(`  FAIL  ${error}`); }
    if (errors.length > 40) { console.log(`  … 还有 ${errors.length - 40} 条`); }
    console.error(`❌ WebUI 槽位契约 ${errors.length} 项不成立（核心 ${core === null ? '未扫' : coreVersionOf(core.root)}）`);
    process.exit(1);
  }
  const nativeCount = [...contract.slots, ...contract.factories].filter((row) => row.surface === 'native').length;
  console.log(`✅ 槽位契约：全 ${contract.slots.length} 槽 + ${contract.factories.length} 工厂，` +
    `原生 ${nativeCount} 项，核心对账 ${core === null ? '跳过（无核心树）' : '通过（' + coreVersionOf(core.root) + '）'}`);
  console.log(`   分类：${summarize(contract)}`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-webui-slot-contract.mjs')) { main(); }
