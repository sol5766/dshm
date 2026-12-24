/**
 * 两处明确原版回退槽（`directory.browser.web` / `app-cast.overlay`）的离线判据与合成场景。
 *
 * 【边界（不伪造）】本模块只读源码文本 + 跑纯内存合成模型：
 *   · 不装载真实前端、不跑 ArkWeb、不连宿主；合成模型里的"回调/挂载/entryKey"只验证
 *     拒绝分支与生命周期不变量，不代表真机上的真实上下文、真实帧或真实授权；
 *   · 真实 browse 上下文、真实三入口 owner 回调、真实投屏帧源/接收器/视频层，均属
 *     真机/宿主前置，验收清单里单独列出阻塞项与所需证据，不由本模块判绿。
 *
 * 两个槽在契约里的口径（与 `tools/lib/webui-slot-contract.json` 对账）：
 *   · `directory.browser.web`：webui-fallback，owner `dsh-client-ui-directory-picker-browse`，
 *     原生工作台优先系统选择器；仅由明确声明 browse 的原版 WebUI 调用此工厂。
 *   · `app-cast.overlay`：webui-fallback，kind `keyed`，scope `root`，owner `dsh-app-cast`，
 *     原生工作台没有对应视频层，使用同一 Host 的原版 WebUI。
 */

/** 本轮明确按原版回退处理的槽位 id（契约其余 webui-fallback 行不在本模块范围）。 */
export const FALLBACK_SLOTS = ['directory.browser.web', 'app-cast.overlay'];

const EXPECTED = {
  'directory.browser.web': {
    surface: 'webui-fallback',
    owner: 'dsh-client-ui-directory-picker-browse',
    kind: undefined,
    scope: undefined,
    noteTerms: ['browse']
  },
  'app-cast.overlay': {
    surface: 'webui-fallback',
    owner: 'dsh-app-cast',
    kind: 'keyed',
    scope: 'root',
    noteTerms: ['entryKey']
  }
};

/** 回退槽不允许借原生面：不得带 native 面的 mode / via 父槽归属。 */
function fallbackRowChecks(row, expected, problems) {
  const id = row.id;
  if (row.surface !== expected.surface) {
    problems.push(`${id} 分类应为 ${expected.surface}，实际 ${row.surface ?? '未写'}`);
  }
  if (row.owner !== expected.owner) {
    problems.push(`${id} owner 应为 ${expected.owner}，实际 ${row.owner ?? '未写'}`);
  }
  if (expected.kind !== undefined && row.kind !== expected.kind) {
    problems.push(`${id} kind 应为 ${expected.kind}，实际 ${row.kind ?? '未写'}`);
  }
  if (expected.scope !== undefined && row.scope !== expected.scope) {
    problems.push(`${id} scope 应为 ${expected.scope}，实际 ${row.scope ?? '未写'}`);
  }
  if (row.mode !== undefined) {
    problems.push(`${id} 是 webui-fallback，不能登记 native 面 mode（${row.mode}）`);
  }
  if (row.via !== undefined) {
    problems.push(`${id} 是 webui-fallback，不能借父槽 via=${row.via} 归属原生面`);
  }
  const note = typeof row.note === 'string' ? row.note : '';
  if (note.trim().length < 6) {
    problems.push(`${id} 缺少回退说明 note`);
  }
  for (const term of expected.noteTerms) {
    if (!note.includes(term)) {
      problems.push(`${id} note 未写明前置条件关键词「${term}」`);
    }
  }
}

/**
 * 纯校验：契约里两条回退行的身份与不借原生面约束。
 * @param {object} contract 已解析契约（{ slots, factories }）。
 * @returns {string[]} 问题串数组（空 = 通过）。
 */
export function validateFallbackContract(contract) {
  const problems = [];
  const rows = [...(contract?.slots ?? []), ...(contract?.factories ?? [])];
  for (const id of FALLBACK_SLOTS) {
    const row = rows.find((entry) => entry?.id === id);
    if (row === undefined) {
      problems.push(`契约缺少回退行 ${id}`);
      continue;
    }
    fallbackRowChecks(row, EXPECTED[id], problems);
  }
  return problems;
}

/**
 * 目录流分发（dshm-directory-flow/lib/client.js）离线判据：
 *   · 三条入口槽（home hero / 侧栏既有工作区 / 导入目标）必须都在；
 *   · 原生选择器分支受 `directoryPicker/pick` 访问闸门控制；
 *   · web 工厂只在 browse 后端且不在原生插件面模式里登记；
 *   · 桥缺失时不得退回枚举 Host 沙箱（else 直接不登记）。
 * @param {string} source 目录流插件 client.js 源码。
 * @returns {string[]} 问题串数组。
 */
export function checkDirectoryDispatch(source) {
  const problems = [];
  const requiredSlots = [
    'conversation.hero.workspace.directoryFlow',
    'sidebar.workspaces.directoryFlow',
    'workspace.picker.directoryFlow'
  ];
  for (const slot of requiredSlots) {
    if (!source.includes(`'${slot}'`)) {
      problems.push(`目录流缺少入口槽 ${slot}（三条独立回传上下文缺一不可）`);
    }
  }
  if (!source.includes('whenAccess(\'directoryPicker/pick\'')) {
    problems.push('目录流原生分支没有挂 directoryPicker/pick 访问闸门（缺桥不等于可以枚举宿主沙箱）');
  }
  if (!source.includes("'directory.browser.native'")) {
    problems.push('目录流没有登记原生选择器工厂 directory.browser.native');
  }
  if (!source.includes("'directory.browser.web'")) {
    problems.push('目录流没有登记 browse 回退工厂 directory.browser.web');
  }
  const webBranch = /backend\s*===\s*'browse'\s*&&\s*!globalThis\.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__/.test(source);
  if (!webBranch) {
    problems.push('directory.browser.web 必须只在 browse 后端且非原生插件面模式下登记（当前守卫条件不符）');
  }
  if (!source.includes('__DSH_DIRECTORY_PICKER__?.pick')) {
    problems.push('目录流原生分支未探测原生 pick 桥（桥存在与否的判断入口缺失）');
  }
  // 桥缺失的 else 分支必须是不登记（return / 空分支），不能调用宿主 RPC 补位。
  const elseBlock = /else\s*\{\s*return;\s*\}/.test(source);
  if (!elseBlock) {
    problems.push('目录流在原生桥与 browse 后端都不满足时必须直接不登记（不得退回宿主 RPC 枚举沙箱）');
  }
  return problems;
}

/**
 * 外部目录投影脚本（DesktopExternalDirectoryScript.ets）资格守卫离线判据：
 * 只有 browse 后端 + baseline 属主访问 + 受支持版本 + 已安装入口，且不在原生桥/面上下文里，
 * 才允许注入两条文档开始脚本；其余情况一律不投影。
 * @param {string} source 脚本源码。
 * @returns {string[]} 问题串数组。
 */
export function checkExternalScriptGuards(source) {
  const problems = [];
  const guards = [
    ['__DSH_TRANSPORT__', '宿主桥上下文守卫'],
    ['__DSH_DIRECTORY_PICKER__', '原生选择器桥上下文守卫'],
    ['__DSHM_NATIVE_PLUGIN_SURFACE_MODE__', '原生插件面模式守卫'],
    ['access?.type !== \'baseline\'', 'baseline 访问类型守卫'],
    ['access.owner !== true', '属主访问守卫'],
    ["kind !== 'browse'", 'browse 后端守卫'],
    ['rc.2', '受支持核心版本白名单（rc.2）'],
    ['rc.4', '受支持核心版本白名单（rc.4）'],
    ['installed', '已安装入口守卫']
  ];
  for (const [token, label] of guards) {
    if (!source.includes(token)) {
      problems.push(`外部目录脚本缺少${label}：${token}`);
    }
  }
  const markers = [
    'globalThis["__DSH_REMOTE_ACCESS__"] = {"type":"baseline","owner":true}',
    'globalThis["__DSH_DIRECTORY_PICKER_BACKEND__"] = {"kind":"browse"}'
  ];
  for (const marker of markers) {
    if (!source.includes(marker)) {
      problems.push(`外部目录脚本缺少文档开始注入标记：${marker}`);
    }
  }
  return problems;
}

/**
 * 投屏回退的"禁止伪造原生管线"扫描：ArkUI 壳层与宿主插件里不得出现
 * app-cast.overlay / dsh-app-cast / 投屏 overlay 原生桩。真实视频层属于真机前置，
 * 离线阶段不允许先写一个空壳把回退槽蒙成原生已承接。
 * @param {{rel: string, text: string}[]} sources 原生侧源码清单。
 * @returns {string[]} 问题串数组。
 */
export function scanNativeCastStub(sources) {
  const problems = [];
  const banned = ['app-cast.overlay', 'dsh-app-cast'];
  for (const file of sources) {
    for (const token of banned) {
      if (file.text.includes(token)) {
        problems.push(`原生侧出现投屏回退桩引用 ${token}（${file.rel}）：app-cast.overlay 仍是 webui-fallback，不得先写原生空壳`);
      }
    }
    // 原生投屏 overlay 的 entryKey 渲染桩（变量/类型命名口径）。
    if (/CastOverlay|castOverlay|AppCastOverlay/.test(file.text)) {
      problems.push(`原生侧出现投屏 overlay 桩组件（${file.rel}）：真实视频层/overlay 属真机前置，离线不得预造`);
    }
  }
  return problems;
}

/** 目录流合成模型：owner 生命周期 + 回调去重 + 拒绝分支 + 工厂分发口径。 */
export function createDirectoryFlowModel() {
  const owners = new Map();
  let denied = false;
  return {
    register(id, callbacks) {
      owners.set(id, { alive: true, done: false, callbacks });
      return id;
    },
    retire(id) {
      const owner = owners.get(id);
      if (owner) owner.alive = false;
    },
    finish(id, kind, arg) {
      const owner = owners.get(id);
      if (!owner || !owner.alive || owner.done) return false;
      owner.done = true;
      owner.callbacks[kind]?.(arg);
      return true;
    },
    deny() { denied = true; },
    allowed() { return !denied; },
    /** 与 client.js 同一口径：原生桥/原生后端 → native；browse 且非原生面 → web；否则不登记。 */
    dispatch(backend, nativeBridge, inNativeSurface) {
      if (nativeBridge || backend === 'native') return 'directory.browser.native';
      if (backend === 'browse' && !inNativeSurface) return 'directory.browser.web';
      return null;
    }
  };
}

/** 投屏 overlay 合成模型：缺前置拒绝 / stale 吊销 / 重复挂载拒绝 / 卸载幂等 / 帧证据边界。 */
export function createCastOverlayModel() {
  const state = { mounted: false, entryKey: '', sessionId: '', host: '', realFrames: 0 };
  return {
    mount({ frameSource, receiver, sessionId, host, entryKey }) {
      if (!frameSource || !receiver || !entryKey || !sessionId || !host) {
        return { ok: false, reason: 'missing-prerequisite' };
      }
      if (state.mounted) return { ok: false, reason: 'duplicate-mount' };
      state.mounted = true;
      state.entryKey = entryKey;
      state.sessionId = sessionId;
      state.host = host;
      return { ok: true };
    },
    /** Host/会话变更：旧 entryKey 必须随旧上下文吊销。 */
    revoke(host, sessionId) {
      if (state.mounted && (state.host !== host || state.sessionId !== sessionId)) {
        state.entryKey = '';
      }
    },
    unmount() {
      state.mounted = false;
      state.entryKey = '';
    },
    mounted() { return state.mounted; },
    entryKey() { return state.entryKey; },
    realFrames() { return state.realFrames; }
  };
}

function record(checks, id, ok, detail = '') {
  checks.push({ id, ok: ok === true, detail: ok === true ? '' : detail });
  return ok === true;
}

/**
 * 跑两条回退槽的合成拒绝分支 / 生命周期场景（纯内存，不读真机）。
 * @returns {{ checks: Array<{id: string, ok: boolean, detail: string}>, realFrameEvidence: boolean }}
 */
export function runFallbackScenarios() {
  const checks = [];

  // 目录流：活跃 owner 回调 / 退役 owner 迟到回调被吞 / 重复回调去重 / 拒绝分支 / 分发口径。
  {
    const flow = createDirectoryFlowModel();
    const calls = [];
    const a = flow.register('owner-a', {
      onPicked: (p) => calls.push(['a', 'picked', p]),
      onCancel: () => calls.push(['a', 'cancel']),
      onError: (r) => calls.push(['a', 'error', r])
    });
    record(checks, 'directory.active-owner-picked', flow.finish(a, 'onPicked', '/tmp/a') && calls.some((c) => c[0] === 'a' && c[1] === 'picked'));
    flow.retire(a);
    record(checks, 'directory.retired-owner-late-reply-suppressed', !flow.finish(a, 'onPicked', '/tmp/a2'));
    const b = flow.register('owner-b', { onCancel: () => calls.push(['b', 'cancel']) });
    record(checks, 'directory.active-owner-b-gets-cancel', flow.finish(b, 'onCancel') && calls.some((c) => c[0] === 'b' && c[1] === 'cancel'));
    record(checks, 'directory.duplicate-callback-suppressed', !flow.finish(b, 'onCancel'));
    flow.deny();
    record(checks, 'directory.access-denied-no-pick', flow.allowed() === false);
    record(checks, 'directory.dispatch-native-bridge', flow.dispatch('browse', true, false) === 'directory.browser.native');
    record(checks, 'directory.dispatch-browse-web', flow.dispatch('browse', false, false) === 'directory.browser.web');
    record(checks, 'directory.dispatch-native-surface-no-web', flow.dispatch('browse', false, true) === null);
    record(checks, 'directory.dispatch-neither-no-registration', flow.dispatch('native', false, false) === 'directory.browser.native' && flow.dispatch(null, false, false) === null);
  }

  // 投屏：缺帧源/接收器/key 拒绝；stale entryKey 吊销；重复挂载拒绝；卸载幂等；合成帧不算真实帧证据。
  {
    const cast = createCastOverlayModel();
    const missingSource = cast.mount({ frameSource: null, receiver: 'r', sessionId: 's1', host: 'h1', entryKey: 'k1' });
    record(checks, 'cast.missing-source-rejected', missingSource.ok === false && missingSource.reason === 'missing-prerequisite');
    const missingReceiver = cast.mount({ frameSource: 'src', receiver: null, sessionId: 's1', host: 'h1', entryKey: 'k1' });
    record(checks, 'cast.missing-receiver-rejected', missingReceiver.ok === false && !cast.mounted());
    const missingKey = cast.mount({ frameSource: 'src', receiver: 'r', sessionId: 's1', host: 'h1', entryKey: '' });
    record(checks, 'cast.missing-entrykey-rejected', missingKey.ok === false);
    const ok = cast.mount({ frameSource: 'src', receiver: 'r', sessionId: 's1', host: 'h1', entryKey: 'k1' });
    record(checks, 'cast.prerequisites-met-mount', ok.ok === true && cast.mounted() && cast.entryKey() === 'k1');
    const dup = cast.mount({ frameSource: 'src', receiver: 'r', sessionId: 's1', host: 'h1', entryKey: 'k2' });
    record(checks, 'cast.duplicate-mount-rejected', dup.ok === false && dup.reason === 'duplicate-mount' && cast.entryKey() === 'k1');
    cast.revoke('h2', 's2');
    record(checks, 'cast.stale-entrykey-revoked', cast.entryKey() === '');
    cast.unmount();
    record(checks, 'cast.unmount-clears-entrykey', cast.mounted() === false && cast.entryKey() === '');
    cast.unmount();
    record(checks, 'cast.unmount-idempotent', cast.mounted() === false);
    record(checks, 'cast.synthetic-frames-are-not-real-evidence', cast.realFrames() === 0);
  }

  return { checks, realFrameEvidence: false };
}
