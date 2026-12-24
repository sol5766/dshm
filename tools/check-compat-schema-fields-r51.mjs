#!/usr/bin/env node
/**
 * R51-1（T1）门禁：通用插件设置结构化 schema 字段 + 通用结构化编辑器 + 直接单组模式。
 *
 * 覆盖：
 *   SCHEMA      由真实的 appstate `projectSettingsNamespace` 从 `settings/describe` 形状投影
 *               `SettingItem.structSchema`：字段本地化（meta.title / 枚举 const title /
 *               humanizeKey 回退）、readonly（credential-ref / const）、数组/嵌套对象/枚举/
 *               嵌套数组；异构 union / 空对象 / 无 dict 节点保守降级（不猜形状）。
 *   FASTPATH    通用 fast-path 判定：可呈现开关/选项/文本与有形状的 STRUCT 为 true；
 *               空对象 schema（cost-meter 形态）不可直接结构化编辑（保持原 JSON/WebView），
 *               只读/Host 不可写/INFO 为 false；没有插件名硬编码。
 *   DIRECT      直接单组模式只按已启用原版插件分组精确匹配；未知/停用/plugin-section
 *               命名空间拒绝；组件隐藏组列表/返回；不自动路由任何 plugin-section。
 *   UNKNOWN_KEY 草稿 mutation 保留未知键（顶层、嵌套对象、数组元素）逐字节等值。
 *   ARRAY       数组添加/删除/上下移/复制（含 root 数组、嵌套数组、数组元素对象、上限/越界拒绝）。
 *   VALIDATE    数值范围/步长、字符串必填/模式、枚举措辞/原始值、布尔、只读字段拒绝。
 *   INIT_GUARD  只读/Host 不可写/空 schema/脏 JSON/外层类型不符：初始化拒绝，所有 mutation 拒绝。
 *   WRITE       保存前整棵校验→writeSetting；CONFLICT 停写置 externalChanged；外部快照变化
 *               在脏草稿时停写并可显式重新加载；异步回包有 active/opSeq 防串写；无轮询。
 *   UI          新编辑器及改动按钮显式 Normal/height/fontSize/非 0 半径/focusBox/focusOnTouch；
 *               所有新按钮有 accessibilityText；引用资源全部存在；旧按钮锚点保留。
 *   另跑已有 settings/plugin-fields/视觉/焦点/a11y/性能/按钮/半径 门禁（见报告）。
 *
 * 用法：node tools/check-compat-schema-fields-r51.mjs [--self-test]
 * 说明：不修改 gates.yml（由 lead 收口登记）。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'appstate/src/main/ets/model/Settings.ets',
  editor: 'entry/src/main/ets/view/PluginStructEditor.ets',
  fields: 'entry/src/main/ets/view/SettingsPluginFields.ets',
  row: 'entry/src/main/ets/view/SettingRow.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  jsonValue: 'connection/src/main/ets/protocol/JsonValue.ets',
  resources: 'entry/src/main/resources',
};

function readText(rel) {
  const path = join(ROOT, rel);
  if (!existsSync(path)) {
    throw new Error(`missing file: ${rel}`);
  }
  return readFileSync(path, 'utf8');
}

/** 去掉 ESM import/export 语法并保留可执行代码（TS 类型随后由 stripTypeScriptTypes 擦除） */
function removeModuleSyntax(code) {
  const lines = code.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && /^\s*import\s/.test(line)) {
      if (/from\s+['"][^'"]+['"]\s*;?\s*$/.test(line) || /^\s*import\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
        continue;
      }
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/from\s+['"][^'"]+['"]/.test(line)) {
        skipping = false;
      }
      continue;
    }
    if (/^\s*export\s*\{[^}]*\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
      continue;
    }
    out.push(line.replace(/^(\s*)export\s+/, '$1'));
  }
  return out.join('\n').replace(/\*\/\s*export\s+/g, '*/ ');
}

function sanitizeTs(source) {
  return stripTypeScriptTypes(removeModuleSyntax(source), { mode: 'transform' });
}

function sectionBetween(source, begin, end) {
  const a = source.indexOf(begin);
  const b = source.indexOf(end, a + begin.length);
  if (a < 0 || b < 0) {
    throw new Error(`marker section missing: ${begin}`);
  }
  const start = source.indexOf('\n', a + begin.length) + 1;
  const stop = source.lastIndexOf('\n', b);
  return source.slice(start, stop);
}

function loadModule(tsSource, preludeNames, preludeValues, returnExpr) {
  const js = sanitizeTs(tsSource);
  const factory = new Function(...preludeNames, `${js}\nreturn (${returnExpr});`);
  return factory(...preludeValues);
}

function loadJsonValueApi(tsSource) {
  const js = sanitizeTs(tsSource);
  const factory = new Function(
    `${js}\nreturn { isRecord, getString, getNumber, getBoolean, getRecord, getArray, parseJson };`
  );
  return factory();
}

const CONNECTION_KEYS = ['getArray', 'getBoolean', 'getNumber', 'getRecord', 'getString', 'isRecord', 'parseJson'];

function buildSettingsApi(texts, jsonApi) {
  const exports = ['SettingKind', 'SettingValueType', 'SettingOrigin', 'projectSettingsNamespace',
    'parseStructInput', 'withSettingValue', 'humanizeKey', 'settingsMutateArgs'];
  const names = [...CONNECTION_KEYS, '$r', 'isGeneralNamespace'];
  const values = [...CONNECTION_KEYS.map((k) => jsonApi[k]), (id) => id, () => false];
  return loadModule(texts.settings, names, values, `{ ${exports.join(', ')} }`);
}

function buildEditorApi(texts, jsonApi) {
  const block = sectionBetween(texts.editor, '── R51-STRUCT-PURE-BEGIN', '── R51-STRUCT-PURE-END');
  const exports = ['pluginStructEditable', 'pluginStructSchemaUsable', 'pluginStructInit',
    'pluginStructValidate', 'pluginStructSetScalarText', 'pluginStructSetValue',
    'pluginStructArrayAdd', 'pluginStructArrayRemove', 'pluginStructArrayMove',
    'pluginStructArrayDuplicate', 'pluginStructEditorRows', 'pluginStructCanonicalRaw',
    'pluginStructDefaultValue', 'pluginStructNodeAt'];
  return loadModule(block, CONNECTION_KEYS, CONNECTION_KEYS.map((k) => jsonApi[k]),
    `{ ${exports.join(', ')} }`);
}

function buildFieldsApi(texts, settingsApi, editorApi) {
  const block = sectionBetween(texts.fields, '── R51-PLUGIN-FIELDS-PURE-BEGIN', '── R51-PLUGIN-FIELDS-PURE-END');
  const exports = ['desktopPluginEntryAlias', 'desktopPluginScopedEntry', 'desktopPluginFieldRepresentable',
    'desktopPluginFieldGroups', 'desktopPluginFieldFastPath', 'desktopPluginDirectGroup',
    'desktopPluginEffectiveGroupTitle'];
  return loadModule(block, ['SettingKind', 'SettingValueType', 'pluginStructEditable'],
    [settingsApi.SettingKind, settingsApi.SettingValueType, editorApi.pluginStructEditable],
    `{ ${exports.join(', ')} }`);
}

// ── settings/describe 形状 fixture（通用合成，不依赖任何真实插件） ────────────────
function buildDescribeFixture() {
  const refs = {};
  let next = 1;
  const add = (node) => {
    const uid = next++;
    refs[String(uid)] = node;
    return uid;
  };
  const str = (meta) => add(meta ? { type: 'string', meta } : { type: 'string' });
  const num = (meta) => add(meta ? { type: 'number', meta } : { type: 'number' });
  const bool = (meta) => add(meta ? { type: 'boolean', meta } : { type: 'boolean' });
  const choice = (value, meta) => add(meta ? { type: 'const', value, meta } : { type: 'const', value });
  const union = (list, meta) => add(meta ? { type: 'union', list, meta } : { type: 'union', list });
  const array = (inner, meta) => add(meta ? { type: 'array', inner, meta } : { type: 'array', inner });
  const object = (dict, meta) => add(meta ? { type: 'object', dict, meta } : { type: 'object', dict });

  // 嵌套对象：options { pinned, label(enum with localized const labels) }
  const labelChoices = union([
    choice('a', { title: '甲' }),
    choice('b', { title: '乙' }),
  ]);
  const options = object({ pinned: bool({ title: '置顶' }), label: labelChoices }, { title: '选项' });

  // 数组元素对象：name(required, string), weight(number step 2), options(嵌套对象), secret(readonly ref)
  const entryObject = object({
    name: str({ title: '名称', required: true }),
    weight: num({ min: 0, max: 10, step: 2 }),
    options: options,
    secret: str({ role: 'credential-ref', title: '密钥' }),
    history: array(num()),
  });

  // 嵌套数组：matrix: number[][]
  const matrix = array(array(num()));

  const tags = array(str());
  const entries = array(entryObject, { title: '条目' });

  const modeChoices = union([choice('safe', { title: '安全模式' }), choice('fast', { title: '快速模式' })]);

  // 顶层对象字段：用于未知键保留、数值/字符串约束、嵌套读取
  const limits = object({
    fixed: num({ title: '固定值', min: 1, max: 20, step: 2, required: true }),
    tag: str({ title: '标签', pattern: { source: '^[a-z]+$' }, required: true }),
  }, { title: '限制' });

  const launcherRoot = object({
    enabled: bool({ title: '启用扩展', description: '启用后...' }),
    mode: modeChoices,
    limits: limits,
    maxItems: num({ title: { zh: '最大条目' }, min: 1, max: 20, step: 2, required: true }),
    codePattern: str({ title: '命名模式', pattern: { source: '^[a-z]+$' } }),
    tokenRef: str({ title: '令牌引用', role: 'credential-ref' }),
    tags: tags,
    entries: entries,
    matrix: matrix,
  });
  const launcherValue = {
    enabled: true,
    mode: 'safe',
    limits: { fixed: 4, tag: 'abc', unknownTop: { keep: true } },
    maxItems: 2,
    codePattern: 'abc',
    tokenRef: 'ref://x',
    tags: ['a', 'b'],
    entries: [
      {
        name: 'one', weight: 2, options: { pinned: true, label: 'a' },
        legacy: { x: 1 }, extra: 'keep',
      },
      { name: 'two', weight: 4, options: { pinned: false, label: 'b' } },
    ],
    matrix: [[1, 2], [3]],
  };

  // cost-meter 形态：单字段是“任意对象”（type: object 无 dict / 空 dict），不能凭空生成对象 schema
  const costRoot = object({ commandcode: object({}, { default: {} }) });

  // 异构 union + 无形状字段 + 普通标量：structSchema 必须缺失或不可用
  const mixedRoot = object({
    mixed: union([object({ a: str() }), array(str())]),
    opaque: object({}),
    plain: str({ title: '普通文本' }),
  });

  const views = [
    { ns: 'demo-launcher', schema: { uid: launcherRoot, refs }, value: launcherValue, user: { maxItems: 4 }, applies: 'live' },
    { ns: 'cost-meter', schema: { uid: costRoot, refs }, value: {}, user: {}, applies: 'live' },
    { ns: 'mixed-shape', schema: { uid: mixedRoot, refs }, value: { plain: 'hi' }, user: {}, applies: 'live' },
  ];
  const plugins = [
    { entryId: 'demo-launcher', moduleName: 'Demo Launcher', firstParty: false, enabled: true },
    { entryId: 'cost-meter', moduleName: 'Cost Meter', firstParty: false, enabled: true },
    { entryId: 'include:mixed-shape', moduleName: 'Mixed Shape', firstParty: true, enabled: true },
    { entryId: 'disabled-plugin', moduleName: 'Disabled', firstParty: true, enabled: false },
  ];
  return { views, plugins };
}

function projectFixture(settingsApi) {
  const fx = buildDescribeFixture();
  const items = {};
  const groups = [];
  for (const view of fx.views) {
    const projected = settingsApi.projectSettingsNamespace(view, true);
    const itemsByField = {};
    const groupItems = [];
    for (const item of projected.items) {
      const field = item.key.substring(projected.ns.length + 1);
      itemsByField[field] = item;
      groupItems.push(item);
    }
    items[projected.ns] = itemsByField;
    groups.push({ title: projected.ns, items: groupItems });
  }
  return { fx, items, groups };
}

// ── 通用工具 ────────────────────────────────────────────────────────────────
function expect(problems, code, cond, detail) {
  if (!cond) {
    problems.push(`${code}: ${detail}`);
  }
}

function parseJsonSafe(api, text) {
  try {
    return api.parseJson(text);
  } catch (err) {
    return undefined;
  }
}

function findButtons(src) {
  const out = [];
  let i = 0;
  while (true) {
    const idx = src.indexOf('Button(', i);
    if (idx < 0) break;
    const lineStart = src.lastIndexOf('\n', idx) + 1;
    const linePrefix = src.slice(lineStart, idx).trim();
    const prevChar = idx > 0 ? src[idx - 1] : '';
    if (/[A-Za-z0-9_$]/.test(prevChar) || linePrefix.startsWith('*') || linePrefix.startsWith('//')) {
      i = idx + 7;
      continue;
    }
    let j = idx + 'Button'.length;
    let depth = 0;
    let quote = null;
    let esc = false;
    let argsEnd = -1;
    for (; j < src.length; j++) {
      const ch = src[j];
      if (quote) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) { argsEnd = j; break; }
      }
    }
    if (argsEnd < 0) { i = idx + 7; continue; }
    const args = src.slice(idx + 'Button('.length, argsEnd);
    let k = argsEnd + 1;
    let chain = '';
    while (true) {
      let m = k;
      while (m < src.length && /\s/.test(src[m])) m++;
      if (src[m] !== '.') break;
      let n = m + 1;
      while (n < src.length && /[A-Za-z0-9_$]/.test(src[n])) n++;
      if (src[n] === '(') {
        let d = 0;
        let q = null;
        let e = false;
        let p = n;
        for (; p < src.length; p++) {
          const ch = src[p];
          if (q) {
            if (e) e = false;
            else if (ch === '\\') e = true;
            else if (ch === q) q = null;
            continue;
          }
          if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
          if (ch === '(') d++;
          else if (ch === ')') {
            d--;
            if (d === 0) { p++; break; }
          }
        }
        chain += src.slice(m, p);
        k = p;
        continue;
      }
      chain += src.slice(m, n);
      k = n;
    }
    out.push({ args, chain, index: idx });
    i = argsEnd + 1;
  }
  return out;
}

let cachedResourceNames = null;
function collectResourceNames(dir) {
  if (cachedResourceNames) return cachedResourceNames;
  const names = new Set();
  const walk = (target) => {
    for (const entry of readdirSync(target)) {
      const full = join(target, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (entry.endsWith('.json')) {
        const text = readFileSync(full, 'utf8');
        for (const m of text.matchAll(/"name"\s*:\s*"([^"]+)"/g)) names.add(m[1]);
      }
    }
  };
  walk(join(ROOT, dir));
  cachedResourceNames = names;
  return names;
}

function checkButtons(src, problems, opts) {
  const buttons = findButtons(src);
  expect(problems, opts.codePrefix + '_COUNT', buttons.length >= opts.min, `buttons=${buttons.length}`);
  for (const btn of buttons) {
    const all = btn.args + btn.chain;
    const brief = btn.args.replace(/\s+/g, ' ').slice(0, 60);
    expect(problems, opts.codePrefix + '_NORMAL', /ButtonType\.Normal/.test(all), `non-Normal: ${brief}`);
    expect(problems, opts.codePrefix + '_HEIGHT', /\.height\(\s*\d+/.test(btn.chain) || /height\s*:\s*\d+/.test(btn.args),
      `missing height: ${brief}`);
    expect(problems, opts.codePrefix + '_FONT', /\.fontSize\(\s*Fs\./.test(btn.chain), `missing fontSize: ${brief}`);
    expect(problems, opts.codePrefix + '_RADIUS', /\.borderRadius\(\s*Radius\.(M|S)\s*\)/.test(btn.chain),
      `missing/zero radius: ${brief}`);
    expect(problems, opts.codePrefix + '_FOCUS', /\.focusBox\(desktopFocusBox\(\)\)/.test(btn.chain),
      `missing focusBox: ${brief}`);
    expect(problems, opts.codePrefix + '_FOCUS_TOUCH', /\.focusOnTouch\(false\)/.test(btn.chain),
      `missing focusOnTouch(false): ${brief}`);
    if (opts.requireA11y) {
      expect(problems, opts.codePrefix + '_A11Y', /\.accessibilityText\(/.test(btn.chain), `missing accessibilityText: ${brief}`);
    }
  }
  return buttons;
}

function checkUiAndResources(texts, problems) {
  // 1) 按钮/半径/焦点/度量
  checkButtons(texts.editor, problems, { codePrefix: 'BUTTON', min: 1, requireA11y: true });
  checkButtons(texts.fields, problems, { codePrefix: 'BUTTON', min: 2, requireA11y: false });
  for (const [label, src] of [['editor', texts.editor], ['fields', texts.fields]]) {
    expect(problems, 'RADIUS', !/borderRadius\(\s*0(?:vp|px)?\s*\)/.test(src), `${label} has zero borderRadius`);
    expect(problems, 'RADIUS', !/borderRadius\(\s*['"]0/.test(src), `${label} has string zero borderRadius`);
    expect(problems, 'BUTTON_NORMAL', !/ButtonType\.Capsule/.test(src), `${label} uses Capsule`);
  }
  // 2) TextInput / Toggle 显式度量
  const inputCount = (texts.editor.match(/TextInput\(/g) || []).length;
  expect(problems, 'BUTTON_HEIGHT', inputCount > 0, 'editor should contain TextInput');
  const inputBlocks = texts.editor.split('TextInput(').slice(1);
  for (const block of inputBlocks) {
    const slice = block.slice(0, 500);
    expect(problems, 'BUTTON_HEIGHT', /\.height\(\s*\d+/.test(slice), 'TextInput missing height');
    expect(problems, 'BUTTON_FONT', /\.fontSize\(\s*Fs\./.test(slice), 'TextInput missing fontSize');
    expect(problems, 'BUTTON_RADIUS', /\.borderRadius\(\s*Radius\.(M|S)\s*\)/.test(slice), 'TextInput missing token radius');
    expect(problems, 'BUTTON_A11Y', /\.accessibilityText\(/.test(slice), 'TextInput missing accessibilityText');
  }
  for (const block of texts.editor.split('Toggle(').slice(1)) {
    const slice = block.slice(0, 500);
    expect(problems, 'BUTTON_A11Y', /\.accessibilityText\(/.test(slice), 'Toggle missing accessibilityText');
    expect(problems, 'BUTTON_FOCUS', /\.systemMaterial\(controlMaterial\(\)\)/.test(slice), 'Toggle missing controlMaterial');
  }
  // 3) 资源存在性
  const names = collectResourceNames(FILES.resources);
  for (const [label, src] of [['editor', texts.editor], ['fields', texts.fields]]) {
    for (const m of src.matchAll(/\$r\(\s*'(app\.(?:string|color|media)\.([A-Za-z0-9_]+))'\s*\)/g)) {
      expect(problems, 'RESOURCE', names.has(m[2]), `${label} references missing resource ${m[1]}`);
    }
  }
  // 4) 旧插件字段按钮锚点保留（供既有 R33/R39/R40 门禁继续锁定）
  expect(problems, 'ANCHOR', /Button\(\$r\('app\.string\.desktop_plugin_fields_all'\), \{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\)/.test(texts.fields),
    'desktop_plugin_fields_all Button anchor missing');
  expect(problems, 'ANCHOR', /\.key\('desktopPluginNativeGroup-' \+ group\.title\)/.test(texts.fields),
    'group button key anchor missing');
  expect(problems, 'ANCHOR', /SettingRow\(\{/.test(texts.fields), 'SettingRow reuse missing');

  // 5) 不自动路由 / 插件名硬编码 / 设置页未被本任务改动
  for (const [label, src] of [['editor', texts.editor], ['fields', texts.fields]]) {
    expect(problems, 'ROUTE', !src.includes('plugin-section'), `${label} mentions plugin-section`);
    expect(problems, 'HARDCODE', !src.includes('cost-meter') && !src.includes('quick-launcher'), `${label} hardcodes plugin name`);
    expect(problems, 'PERF', !/setInterval|setTimeout|pollSettings/i.test(src), `${label} adds polling/timer`);
  }
  expect(problems, 'ROUTE', !texts.pane.includes('PluginStructEditor'), 'SettingsPane must not be auto-routed to PluginStructEditor');
  expect(problems, 'ROUTE', !texts.pane.includes("selectedGroup ="), 'SettingsPane does not own plugin field selection');
  // 直接单组模式：隐藏组列表与返回按钮；selectedGroup 只在点击处赋值
  expect(problems, 'DIRECT', /@Prop\s+@Watch\('onDirectChanged'\)\s+directGroup:\s*string/.test(texts.fields), 'directGroup prop missing');
  expect(problems, 'DIRECT', /@Prop\s+@Watch\('onDirectChanged'\)\s+directTitle:\s*string/.test(texts.fields), 'directTitle prop missing');
  expect(problems, 'DIRECT', /this\.directGroup\.length === 0/.test(texts.fields), 'back button not hidden in direct mode');
  expect(problems, 'DIRECT', /else if \(this\.directGroup\.length > 0\)/.test(texts.fields), 'group list not hidden in direct mode');
  const selectedAssignments = (texts.fields.match(/this\.selectedGroup\s*=/g) || []).length;
  expect(problems, 'DIRECT', selectedAssignments === 2, `selectedGroup assignments=${selectedAssignments} (expected 2 click handlers only)`);
  // 6) 写回/冲突/外部快照保护（静态顺序检查）
  expect(problems, 'WRITE', /SessionHub\.shared\(\)\.writeSetting\(/.test(texts.editor), 'writeSetting call missing');
  expect(problems, 'WRITE', /SettingsWriteOutcome\.OK/.test(texts.editor), 'OK outcome branch missing');
  expect(problems, 'CONFLICT', /SettingsWriteOutcome\.CONFLICT/.test(texts.editor), 'CONFLICT branch missing');
  expect(problems, 'CONFLICT', /this\.externalChanged\s*=\s*true/.test(texts.editor), 'externalChanged guard missing');
  expect(problems, 'CONFLICT', /pluginStructValidate\(this\.item, this\.draftJson\)/.test(texts.editor), 'validate-before-save missing');
  const saveStart = texts.editor.indexOf('private async saveDraft');
  const validatePos = texts.editor.indexOf('pluginStructValidate(this.item, this.draftJson)', saveStart);
  const writePos = texts.editor.indexOf('SessionHub.shared().writeSetting', saveStart);
  expect(problems, 'WRITE', saveStart > 0 && validatePos > saveStart && writePos > validatePos,
    'validate must run before writeSetting in saveDraft');
  expect(problems, 'WRITE', /getBoolean\(node, 'readOnly'\) === true/.test(texts.editor), 'readonly node guard missing');
  expect(problems, 'WRITE', /!Number\.isInteger\(index\)/.test(texts.editor), 'array index guard missing');
}

// ── 运行时断言（真实 Settings 投影 + 真实编辑器纯函数） ──────────────────────────
function checkRuntime(texts, problems) {
  const jsonApi = loadJsonValueApi(texts.jsonValue);
  let settingsApi;
  let editorApi;
  let fieldsApi;
  try {
    settingsApi = buildSettingsApi(texts, jsonApi);
    editorApi = buildEditorApi(texts, jsonApi);
    fieldsApi = buildFieldsApi(texts, settingsApi, editorApi);
  } catch (err) {
    problems.push(`RUNTIME_LOAD: ${err && err.message ? err.message : err}`);
    return;
  }
  const proj = projectFixture(settingsApi);
  const { items, groups, fx } = proj;

  // ── 1. schema 投影矩阵 ──
  const launcherItems = items['demo-launcher'];
  const enabled = launcherItems['enabled'];
  const mode = launcherItems['mode'];
  const limitsItem = launcherItems['limits'];
  const maxItems = launcherItems['maxItems'];
  const codePattern = launcherItems['codePattern'];
  const tokenRef = launcherItems['tokenRef'];
  const tags = launcherItems['tags'];
  const entries = launcherItems['entries'];
  const matrix = launcherItems['matrix'];
  expect(problems, 'SCHEMA', enabled && enabled.kind === settingsApi.SettingKind.TOGGLE, 'enabled toggle projection');
  expect(problems, 'SCHEMA', enabled && enabled.label === '启用扩展', `title localization failed: ${enabled && enabled.label}`);
  expect(problems, 'SCHEMA', maxItems && maxItems.label === '最大条目', `locale map title failed: ${maxItems && maxItems.label}`);
  expect(problems, 'SCHEMA', codePattern && codePattern.label === '命名模式', 'pattern label');
  expect(problems, 'SCHEMA', tokenRef && tokenRef.readOnly === false && tokenRef.credentialRef === true, 'credential ref top-level item');
  expect(problems, 'SCHEMA', mode && mode.kind === settingsApi.SettingKind.CHOICE, 'union const -> CHOICE');
  expect(problems, 'SCHEMA', mode && mode.choices.length === 2 && mode.choices[0].label === '安全模式' && mode.choices[1].label === '快速模式',
    `enum choice labels: ${JSON.stringify(mode && mode.choices)}`);
  expect(problems, 'SCHEMA', limitsItem && limitsItem.kind === settingsApi.SettingKind.STRUCT && limitsItem.structSchema
    && limitsItem.structSchema.kind === 'object' && limitsItem.structSchema.label === '限制'
    && limitsItem.structSchema.fields.length === 2, 'limits object schema');
  expect(problems, 'SCHEMA', entries && entries.kind === settingsApi.SettingKind.STRUCT && entries.structSchema,
    'entries struct schema missing');
  const entriesSchema = entries && entries.structSchema;
  expect(problems, 'SCHEMA', entriesSchema && entriesSchema.kind === 'array', 'entries schema kind array');
  const entryNode = entriesSchema && entriesSchema.element;
  expect(problems, 'SCHEMA', entryNode && entryNode.kind === 'object' && entryNode.fields.length === 5,
    `entry object fields: ${entryNode && entryNode.fields && entryNode.fields.length}`);
  const fieldByKey = (node, key) => node && node.fields ? node.fields.find((f) => f.key === key) : undefined;
  const nameField = fieldByKey(entryNode, 'name');
  expect(problems, 'SCHEMA', nameField && nameField.node.label === '名称' && nameField.node.required === true,
    'nested field title/required');
  const weightField = fieldByKey(entryNode, 'weight');
  expect(problems, 'SCHEMA', weightField && weightField.node.hasMin && weightField.node.hasMax && weightField.node.stepValue === 2,
    'nested number constraints');
  const optionsField = fieldByKey(entryNode, 'options');
  expect(problems, 'SCHEMA', optionsField && optionsField.node.kind === 'object' && optionsField.node.label === '选项',
    'nested object schema');
  const labelField = optionsField ? fieldByKey(optionsField.node, 'label') : undefined;
  expect(problems, 'SCHEMA', labelField && labelField.node.kind === 'enum' && labelField.node.choices.length === 2
    && labelField.node.choices[0].label === '甲' && labelField.node.choices[0].raw === 'a', 'nested enum labels/raw');
  const secretField = fieldByKey(entryNode, 'secret');
  expect(problems, 'SCHEMA', secretField && secretField.node.readOnly === true, 'credential-ref nested field readonly');
  expect(problems, 'SCHEMA', tags && tags.structSchema && tags.structSchema.kind === 'array'
    && tags.structSchema.element.kind === 'string', 'array<string> schema');
  expect(problems, 'SCHEMA', matrix && matrix.structSchema && matrix.structSchema.kind === 'array'
    && matrix.structSchema.element.kind === 'array' && matrix.structSchema.element.element.kind === 'number',
    'nested array schema');
  const mixedItems = items['mixed-shape'];
  const mixedField = mixedItems['mixed'];
  const opaqueField = mixedItems['opaque'];
  expect(problems, 'SCHEMA', mixedField && mixedField.kind === settingsApi.SettingKind.STRUCT && mixedField.structSchema === undefined,
    'heterogeneous union must not get structSchema');
  expect(problems, 'SCHEMA', opaqueField && opaqueField.kind === settingsApi.SettingKind.STRUCT
    && (!opaqueField.structSchema || opaqueField.structSchema.fields.length === 0), 'opaque object should be empty schema');
  expect(problems, 'SCHEMA', mixedItems['plain'].label === '普通文本' && mixedItems['plain'].kind === settingsApi.SettingKind.TEXT,
    'plain text label');
  const costField = items['cost-meter']['commandcode'];
  expect(problems, 'SCHEMA', costField && costField.kind === settingsApi.SettingKind.STRUCT, 'cost-meter field projected as STRUCT');
  expect(problems, 'SCHEMA', costField && costField.structSchema && costField.structSchema.kind === 'object'
    && costField.structSchema.fields.length === 0, 'cost-meter opaque object should project empty fields');
  expect(problems, 'SCHEMA', limitsItem && limitsItem.rawJson.includes('unknownTop'), 'fixture limits raw includes unknown key');

  const optimistic = settingsApi.withSettingValue(limitsItem, 6);
  expect(problems, 'SCHEMA', optimistic.structSchema === limitsItem.structSchema, 'withSettingValue must preserve structSchema');

  const parseOk = settingsApi.parseStructInput(entries, '[{"name":"x"}]');
  expect(problems, 'SCHEMA', parseOk.ok === true, `parseStructInput valid array rejected: ${parseOk.message}`);
  const parseBad = settingsApi.parseStructInput(entries, '{"not":"array"}');
  expect(problems, 'SCHEMA', parseBad.ok === false, 'parseStructInput must reject wrong outer type');

  // ── 2. fast path 判定（不自动路由 cost-meter 形态） ──
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(enabled) === true, 'toggle fast path');
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(entries) === true, 'shapeful struct fast path');
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(limitsItem) === true, 'object struct fast path');
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(costField) === false, 'opaque struct must NOT take fast path');
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(mixedField) === false, 'heterogeneous union struct must NOT take fast path');
  expect(problems, 'FASTPATH', editorApi.pluginStructSchemaUsable(costField.structSchema) === false, 'cost-meter schema must be unusable');
  expect(problems, 'FASTPATH', editorApi.pluginStructEditable(costField) === false, 'cost-meter must not be structurally editable');
  const readonlyEntries = Object.assign({}, entries, { readOnly: true, hostWritable: false });
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(readonlyEntries) === false, 'readonly struct fast path');
  const infoItem = Object.assign({}, entries, { kind: settingsApi.SettingKind.INFO });
  expect(problems, 'FASTPATH', fieldsApi.desktopPluginFieldFastPath(infoItem) === false, 'INFO not representable');

  // ── 3. 分组作用域与直接单组模式 ──
  const groupsOut = fieldsApi.desktopPluginFieldGroups(groups, fx.plugins);
  const titles = groupsOut.map((g) => g.title).sort();
  expect(problems, 'DIRECT', titles.join(',') === 'cost-meter,demo-launcher,mixed-shape', `scoped groups: ${titles.join(',')}`);
  const sectionGroup = [{ title: 'plugin-section:demo-launcher', items: [entries] }];
  expect(problems, 'ROUTE', fieldsApi.desktopPluginFieldGroups(sectionGroup, fx.plugins).length === 0,
    'plugin-section namespace must not be auto-included');
  const direct = fieldsApi.desktopPluginDirectGroup(groupsOut, 'demo-launcher');
  expect(problems, 'DIRECT', direct && direct.title === 'demo-launcher', 'direct group exact match');
  expect(problems, 'DIRECT', fieldsApi.desktopPluginDirectGroup(groupsOut, 'not-enabled') === undefined, 'unknown direct group');
  expect(problems, 'DIRECT', fieldsApi.desktopPluginDirectGroup(groupsOut, 'disabled-plugin') === undefined, 'disabled direct group');
  expect(problems, 'DIRECT', fieldsApi.desktopPluginDirectGroup(groupsOut, 'plugin-section:demo-launcher') === undefined, 'plugin-section direct');
  expect(problems, 'DIRECT', fieldsApi.desktopPluginEffectiveGroupTitle('direct', 'selected') === 'direct', 'direct title priority');
  expect(problems, 'DIRECT', fieldsApi.desktopPluginEffectiveGroupTitle('', 'selected') === 'selected', 'selected fallback');

  // ── 4. 初始化 / 脏数据 / 拒绝 mutation ──
  expect(problems, 'INIT_GUARD', editorApi.pluginStructEditable(limitsItem) === true, 'limits editable');
  const init = editorApi.pluginStructInit(limitsItem);
  expect(problems, 'INIT_GUARD', init.ok === true, `init failed: ${init.message}`);
  expect(problems, 'UNKNOWN_KEY', init.ok && init.json.includes('"unknownTop":{"keep":true}'), 'init must keep unknown top key');
  const entriesInit = editorApi.pluginStructInit(entries);
  expect(problems, 'INIT_GUARD', entriesInit.ok === true, `entries init failed: ${entriesInit.message}`);
  expect(problems, 'INIT_GUARD', entriesInit.ok && entriesInit.json.startsWith('['), 'entries init should be array root');
  expect(problems, 'UNKNOWN_KEY', entriesInit.ok && entriesInit.json.includes('"legacy":{"x":1}') && entriesInit.json.includes('"extra":"keep"'),
    'init must keep unknown element keys');
  expect(problems, 'UNKNOWN_KEY', editorApi.pluginStructCanonicalRaw(entries) === entriesInit.json, 'canonical raw equals init json');

  const deniedCases = [
    ['readonly', readonlyEntries, '只读'],
    ['host-unwritable', Object.assign({}, entries, { hostWritable: false, readOnly: false }), '只读'],
    ['opaque-schema', costField, 'schema'],
    ['bad-json', Object.assign({}, entries, { rawJson: '{oops' }), 'JSON'],
    ['wrong-outer', Object.assign({}, entries, { rawJson: '{"not":"array"}' }), '数组'],
    ['object-wrong-outer', Object.assign({}, limitsItem, { rawJson: '[1,2]' }), '对象'],
  ];
  for (const [label, item, expectMsg] of deniedCases) {
    const res = editorApi.pluginStructInit(item);
    expect(problems, 'INIT_GUARD', res.ok === false && res.message.includes(expectMsg), `${label} init: ok=${res.ok} msg=${res.message}`);
    const mut = editorApi.pluginStructArrayAdd(item, '[]', []);
    expect(problems, 'INIT_GUARD', mut.ok === false, `${label} mutation not rejected`);
    const setRes = editorApi.pluginStructSetScalarText(item, '{}', ['a'], 'x');
    expect(problems, 'INIT_GUARD', setRes.ok === false, `${label} scalar mutation not rejected`);
  }
  // 草稿本身损坏 / 外层类型不符也拒绝 mutation
  expect(problems, 'INIT_GUARD', editorApi.pluginStructArrayAdd(entries, '{oops', []).ok === false, 'malformed draft mutation');
  expect(problems, 'INIT_GUARD', editorApi.pluginStructSetScalarText(entries, '{"not":"array"}', ['x'], 'a').ok === false,
    'wrong outer draft mutation');

  // ── 5. 未知键保留 + 标量/嵌套对象/枚举/约束 ──
  let limitsDraft = init.json;
  let res = editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['fixed'], '6');
  expect(problems, 'UNKNOWN_KEY', res.ok === true, `top scalar set failed: ${res.message}`);
  if (res.ok) limitsDraft = res.json;
  expect(problems, 'UNKNOWN_KEY', res.ok && res.json.includes('"unknownTop":{"keep":true}'), 'top mutation must preserve unknown keys');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['fixed'], '3').ok === false, 'step validation');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['fixed'], '0').ok === false, 'min bound');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['fixed'], '21').ok === false, 'max bound');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['fixed'], 'abc').ok === false, 'number parse');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['tag'], 'ABC').ok === false, 'pattern');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['tag'], '').ok === false, 'required empty');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['tag'], 'xyz').ok === true, 'valid string');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(limitsItem, limitsDraft, ['nope'], 'x').ok === false, 'unknown path rejected');
  expect(problems, 'VALIDATE', editorApi.pluginStructValidate(limitsItem, limitsDraft).ok === true, 'limits validate ok');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetValue(limitsItem, limitsDraft, ['fixed'], '6').ok === false, 'number setValue wrong type');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetValue(limitsItem, limitsDraft, ['tag'], 5).ok === false, 'string setValue wrong type');

  let draft = entriesInit.json;
  res = editorApi.pluginStructSetScalarText(entries, draft, ['0', 'options', 'pinned'], 'false');
  expect(problems, 'UNKNOWN_KEY', res.ok === true, `nested set failed: ${res.message}`);
  if (res.ok) draft = res.json;
  expect(problems, 'UNKNOWN_KEY', res.ok && res.json.includes('"legacy":{"x":1}') && res.json.includes('"extra":"keep"'),
    'nested mutation must preserve unknown keys');
  let parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'SCHEMA', parsedDraft && parsedDraft[0] && parsedDraft[0].options && parsedDraft[0].options.pinned === false,
    'nested bool not applied');
  res = editorApi.pluginStructSetScalarText(entries, draft, ['0', 'options', 'label'], '乙');
  expect(problems, 'SCHEMA', res.ok === true, `enum label set failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'SCHEMA', parsedDraft && parsedDraft[0].options.label === 'b', 'enum set should store raw value');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(entries, draft, ['0', 'options', 'label'], '不存在').ok === false,
    'invalid enum must be rejected');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetValue(entries, draft, ['0', 'options', 'label'], 'z').ok === false,
    'invalid enum raw setValue rejected');
  const enumSet = editorApi.pluginStructSetValue(entries, draft, ['0', 'options', 'label'], 'a');
  expect(problems, 'VALIDATE', enumSet.ok === true && parseJsonSafe(jsonApi, enumSet.json)[0].options.label === 'a', 'enum raw setValue');
  const secretRes = editorApi.pluginStructSetScalarText(entries, draft, ['0', 'secret'], 'leak');
  expect(problems, 'VALIDATE', secretRes.ok === false && secretRes.message.includes('只读'), 'readonly nested field must be rejected');
  const stepRes = editorApi.pluginStructSetScalarText(entries, draft, ['0', 'weight'], '3');
  expect(problems, 'VALIDATE', stepRes.ok === false && stepRes.message.includes('整数倍'), `step validation: ${stepRes.message}`);
  expect(problems, 'VALIDATE', editorApi.pluginStructSetScalarText(entries, draft, ['0', 'weight'], '6').ok === true, 'valid weight');
  const boolRes = editorApi.pluginStructSetValue(entries, draft, ['0', 'options', 'pinned'], true);
  expect(problems, 'VALIDATE', boolRes.ok === true && parseJsonSafe(jsonApi, boolRes.json)[0].options.pinned === true, 'boolean setValue');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetValue(entries, draft, ['0', 'options', 'pinned'], 'true').ok === false, 'boolean wrong type');
  expect(problems, 'VALIDATE', editorApi.pluginStructSetValue(entries, draft, ['0'], {}).ok === false, 'object setValue rejected');
  expect(problems, 'ARRAY', editorApi.pluginStructSetScalarText(entries, draft, ['0', 'history', '0'], '1').ok === false,
    'missing intermediate array must not be auto-created');

  // ── 6. 数组 / 嵌套数组 / 嵌套对象创建 ──
  draft = entriesInit.json;
  res = editorApi.pluginStructArrayAdd(entries, draft, []);
  expect(problems, 'ARRAY', res.ok === true, `root array add failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'ARRAY', parsedDraft && parsedDraft.length === 3, 'array add length');
  expect(problems, 'UNKNOWN_KEY', parsedDraft && parsedDraft[0].legacy && parsedDraft[0].legacy.x === 1, 'array add keeps unknown');
  expect(problems, 'VALIDATE', editorApi.pluginStructValidate(entries, draft).ok === false, 'new object element lacks required name');
  res = editorApi.pluginStructSetScalarText(entries, draft, ['2', 'name'], 'three');
  expect(problems, 'VALIDATE', res.ok === true, `set missing required field path failed: ${res.message}`);
  if (res.ok) draft = res.json;
  res = editorApi.pluginStructSetScalarText(entries, draft, ['2', 'options', 'pinned'], 'true');
  expect(problems, 'ARRAY', res.ok === true, `auto-create nested object failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'ARRAY', parsedDraft && parsedDraft[2].options && parsedDraft[2].options.pinned === true, 'nested object auto-create');
  expect(problems, 'VALIDATE', editorApi.pluginStructValidate(entries, draft).ok === true, 'validate after completing required');

  res = editorApi.pluginStructArrayMove(entries, draft, [], 2, -1);
  expect(problems, 'ARRAY', res.ok === true, `array move failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'ARRAY', parsedDraft && parsedDraft[1].name === 'three' && parsedDraft[2].name === 'two', 'move order');
  expect(problems, 'ARRAY', editorApi.pluginStructArrayMove(entries, draft, [], 0, -1).ok === false, 'move out of bounds rejected');
  expect(problems, 'ARRAY', editorApi.pluginStructArrayMove(entries, draft, [], 0, 2).ok === false, 'invalid delta rejected');
  res = editorApi.pluginStructArrayDuplicate(entries, draft, [], 0);
  expect(problems, 'ARRAY', res.ok === true, `duplicate failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'UNKNOWN_KEY', parsedDraft && parsedDraft.length === 4 && parsedDraft[1].legacy
    && parsedDraft[1].legacy.x === 1 && parsedDraft[1].extra === 'keep', 'duplicate clones unknown keys');
  res = editorApi.pluginStructArrayRemove(entries, draft, [], 3);
  expect(problems, 'ARRAY', res.ok === true, `remove failed: ${res.message}`);
  if (res.ok) draft = res.json;
  parsedDraft = parseJsonSafe(jsonApi, draft);
  expect(problems, 'ARRAY', parsedDraft && parsedDraft.length === 3, 'remove length');
  expect(problems, 'ARRAY', editorApi.pluginStructArrayRemove(entries, draft, [], 9).ok === false, 'remove oob rejected');
  expect(problems, 'ARRAY', editorApi.pluginStructArrayMove(entries, draft, [], 0, 1).ok === true, 'move down ok');
  expect(problems, 'ARRAY', editorApi.pluginStructArrayAdd(entries, draft, ['notArray']).ok === false, 'add to non-array rejected');

  // 嵌套数组 matrix: number[][]
  let matrixRes = editorApi.pluginStructArrayAdd(matrix, matrix.rawJson, []);
  expect(problems, 'ARRAY', matrixRes.ok === true && parseJsonSafe(jsonApi, matrixRes.json).length === 3, 'nested array add');
  if (matrixRes.ok) {
    const innerAdd = editorApi.pluginStructArrayAdd(matrix, matrixRes.json, ['2']);
    expect(problems, 'ARRAY', innerAdd.ok === true && parseJsonSafe(jsonApi, innerAdd.json)[2].length === 1, 'inner array add');
    if (innerAdd.ok) {
      const setItem = editorApi.pluginStructSetScalarText(matrix, innerAdd.json, ['2', '0'], '7');
      expect(problems, 'ARRAY', setItem.ok === true && parseJsonSafe(jsonApi, setItem.json)[2][0] === 7, 'inner array set');
    }
  }

  // 根数组元素对象（与 entries 同形状，覆盖 set/dup/move/remove 的 [] 路径）
  const rootArrayItem = entries;
  const rootAdd = editorApi.pluginStructArrayAdd(rootArrayItem, rootArrayItem.rawJson, []);
  expect(problems, 'ARRAY', rootAdd.ok === true && parseJsonSafe(jsonApi, rootAdd.json).length === 3, 'root array add');
  if (rootAdd.ok) {
    const rootSet = editorApi.pluginStructSetScalarText(rootArrayItem, rootAdd.json, ['2', 'name'], 'b');
    expect(problems, 'ARRAY', rootSet.ok === true && parseJsonSafe(jsonApi, rootSet.json)[2].name === 'b', 'root array element set');
    const rootDup = editorApi.pluginStructArrayDuplicate(rootArrayItem, rootAdd.json, [], 0);
    expect(problems, 'ARRAY', rootDup.ok === true && parseJsonSafe(jsonApi, rootDup.json).length === 4, 'root array duplicate');
    const rootMove = editorApi.pluginStructArrayMove(rootArrayItem, rootAdd.json, [], 0, 1);
    expect(problems, 'ARRAY', rootMove.ok === true, 'root array move');
    const rootRemove = editorApi.pluginStructArrayRemove(rootArrayItem, rootAdd.json, [], 0);
    expect(problems, 'ARRAY', rootRemove.ok === true && parseJsonSafe(jsonApi, rootRemove.json).length === 2, 'root array remove');
  }
  // 数组上限保护
  const many = JSON.parse(entries.rawJson);
  for (let i = 0; i < 62; i++) many.push({ name: `n${i}` });
  const manyItem = Object.assign({}, entries, { rawJson: JSON.stringify(many) });
  const limitReached = editorApi.pluginStructArrayAdd(manyItem, manyItem.rawJson, []);
  expect(problems, 'ARRAY', limitReached.ok === false && limitReached.message.includes('最多'), 'array upper limit rejected');

  // 行投影：数组/嵌套/未知键通知
  // Row actions receive the item path. Use the actual callback expressions, not hand-built parent paths.
  for (const [item, path] of [[tags, ['0']], [entries, ['0']], [matrix, ['0']], [matrix, ['0', '0']]]) {
    const row = editorApi.pluginStructEditorRows(item, item.rawJson)
      .find(r => r.kind === 'array-item' && r.pathKey === JSON.stringify(path));
    expect(problems, 'ARRAY', row?.index === 0 && row.canMoveDown && !row.canMoveUp, 'missing array controls: ' + path);
    if (!row) continue;
    const getList = json => path.slice(0, -1).reduce((a, key) => a[key], JSON.parse(json));
    const before = getList(item.rawJson);
    for (const [op, expected] of [['Move', [before[1], before[0]]], ['Remove', [before[1]]],
      ['Duplicate', [before[0], before[0], before[1]]]]) {
      const prefix = 'this.applyResult(pluginStructArray' + op + '(';
      const line = texts.editor.split('\n').find(l => l.includes(prefix) && !l.includes('row.index, -1)'));
      const expr = line?.trim().slice('this.applyResult('.length, -2);
      const run = new Function('pluginStructArray' + op, 'row', 'return ' + expr);
      const result = run.call({ item, draftJson: item.rawJson }, editorApi['pluginStructArray' + op], row);
      expect(problems, 'ARRAY', result.ok && JSON.stringify(getList(result.json)) === JSON.stringify(expected),
        'wrong UI action path: ' + op + ' ' + path);
    }
  }
  const addHistory = editorApi.pluginStructArrayAdd(entries, entries.rawJson, ['0', 'history']);
  expect(problems, 'ARRAY', addHistory.ok && JSON.parse(addHistory.json)[0].history.length === 1 &&
    JSON.parse(addHistory.json)[0].legacy.x === 1, 'create declared optional array on first add');
  expect(problems, 'ARRAY', !editorApi.pluginStructArrayAdd(entries, entries.rawJson, ['7', 'history']).ok,
    'do not create missing array parents');
  const wrongType = JSON.parse(entries.rawJson);
  wrongType[0].history = 'keep';
  expect(problems, 'ARRAY', !editorApi.pluginStructArrayAdd(entries, JSON.stringify(wrongType), ['0', 'history']).ok,
    'never overwrite malformed arrays');
  expect(problems, 'ROWS', texts.editor.includes('this.rowsRevision++') &&
    texts.editor.includes('row.key + \':\' + this.rowsRevision') && !texts.editor.includes('=> row.key)'),
    'ForEach must refresh unchanged paths after editing or discarding');
  const rows = editorApi.pluginStructEditorRows(entries, entriesInit.json);
  const kinds = rows.map((r) => r.kind);
  expect(problems, 'UNKNOWN_KEY', kinds.includes('array-item') && kinds.includes('object') && kinds.includes('scalar') && kinds.includes('notice'),
    `row kinds: ${kinds.join(',')}`);
  const unknownNotices = rows.filter((r) => r.kind === 'notice');
  expect(problems, 'UNKNOWN_KEY', unknownNotices.length === 1 && unknownNotices[0].unknownCount === 2,
    `entries unknown notices: ${JSON.stringify(unknownNotices.map((r) => r.unknownCount))}`);
  const limitRows = editorApi.pluginStructEditorRows(limitsItem, init.json);
  const limitNotices = limitRows.filter((r) => r.kind === 'notice');
  expect(problems, 'UNKNOWN_KEY', limitNotices.length === 1 && limitNotices[0].unknownCount === 1, 'top unknown notice');
  const rowKeys = rows.map((r) => r.key);
  expect(problems, 'UNKNOWN_KEY', new Set(rowKeys).size === rowKeys.length, 'row keys must be unique');
  const secretRow = rows.find((r) => r.kind === 'scalar' && r.path.join('.') === '0.secret');
  expect(problems, 'SCHEMA', secretRow && secretRow.readOnly === true, 'readonly row flag');
  const labelRow = rows.find((r) => r.kind === 'scalar' && r.path.join('.') === '0.options.label');
  expect(problems, 'SCHEMA', labelRow && labelRow.scalarKind === 'enum' && labelRow.valueText === '甲' && labelRow.choices.length === 2,
    'enum row value/choices');
  expect(problems, 'UNKNOWN_KEY', editorApi.pluginStructEditorRows(costField, '{}').length === 0, 'opaque schema produces no rows');
  expect(problems, 'INIT_GUARD', editorApi.pluginStructEditorRows(entries, '{oops').length === 0, 'dirty draft produces no rows');
}
function judge(texts) {
  const problems = [];
  if (!texts.editor.includes('R51-STRUCT-PURE-BEGIN')) {
    problems.push('RUNTIME_LOAD: editor pure section marker missing');
    return problems;
  }
  if (!texts.fields.includes('R51-PLUGIN-FIELDS-PURE-BEGIN')) {
    problems.push('RUNTIME_LOAD: plugin fields pure section marker missing');
    return problems;
  }
  checkUiAndResources(texts, problems);
  try {
    checkRuntime(texts, problems);
  } catch (err) {
    problems.push(`RUNTIME_ERROR: ${err && err.message ? err.message : err}`);
  }
  return problems;
}

function loadAllTexts() {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) {
    if (key === 'resources') continue;
    texts[key] = readText(rel);
  }
  return texts;
}

function main() {
  const texts = loadAllTexts();
  const problems = judge(texts);
  if (problems.length > 0) {
    console.error(`check-compat-schema-fields-r51: ${problems.length} problem(s)`);
    for (const p of problems.slice(0, 40)) {
      console.error(`  - ${p}`);
    }
    process.exit(1);
  }
  const editorButtons = findButtons(texts.editor).length;
  const fieldButtons = findButtons(texts.fields).length;
  console.log(`check-compat-schema-fields-r51: PASS (schema projection / fast-path / direct single-group / array+nested / unknown-key / init+guard / write+conflict / ${editorButtons}+${fieldButtons} buttons)`);
}

function selfTest() {
  const base = loadAllTexts();
  expect({}, 'BASELINE', judge(base).length === 0, `baseline should pass: ${judge(base).slice(0, 3).join(' | ')}`);

  const cases = [
    {
      name: 'zero radius button',
      code: 'BUTTON_RADIUS',
      mutate: (t) => {
        t.editor = t.editor.replace(/\.borderRadius\(\s*Radius\.M\s*\)/, '.borderRadius(0)');
      },
    },
    {
      name: 'missing height on button',
      code: 'BUTTON_HEIGHT',
      mutate: (t) => {
        t.editor = t.editor.replace(/\.height\(\d+\)/, '');
      },
    },
    {
      name: 'missing fontSize on button',
      code: 'BUTTON_FONT',
      mutate: (t) => {
        t.editor = t.editor.replace(/\.fontSize\(Fs\.[A-Z]+\)/, '');
      },
    },
    {
      name: 'missing focusBox on button',
      code: 'BUTTON_FOCUS',
      mutate: (t) => {
        t.editor = t.editor.replace(/\.focusBox\(desktopFocusBox\(\)\)/, '');
      },
    },
    {
      name: 'missing accessibilityText on button',
      code: 'BUTTON_A11Y',
      mutate: (t) => {
        t.editor = t.editor.replace(/\.accessibilityText\([^)]*\)/, '');
      },
    },
    {
      name: 'fast path accepts empty object schema (cost-meter shape)',
      code: 'FASTPATH',
      mutate: (t) => {
        const target = "  if (kind === 'object') {\n    const fields: Object[] = getArray(schema, 'fields') ?? [];\n    for (let i = 0; i < fields.length; i++) {\n      const field: Object = fields[i];\n      if (isRecord(field) && pluginStructElementUsable(getRecord(field, 'node'), 1)) {\n        return true;\n      }\n    }\n    return false;\n  }";
        if (!t.editor.includes(target)) {
          throw new Error('self-test fast-path target missing');
        }
        t.editor = t.editor.replace(target, "  if (kind === 'object') {\n    return true;\n  }");
      },
    },
    {
      name: 'readonly/hostWritable guard removed',
      code: 'INIT_GUARD',
      mutate: (t) => {
        t.editor = t.editor.split('if (item.readOnly || !item.hostWritable) {').join('if (false) {');
      },
    },
    {
      name: 'unknown keys dropped on parse',
      code: 'UNKNOWN_KEY',
      mutate: (t) => {
        t.editor = t.editor.replace(
          "return { ok: true, message: '', schema: schema, root: parsed };",
          "const stripped: Record<string, Object> = {};\n  if (isRecord(parsed)) { const rec0 = parsed as Record<string, Object>; const ks = Object.keys(rec0); for (let ki = 0; ki < ks.length; ki++) { if (ks[ki].indexOf('unknown') !== 0 && ks[ki] !== 'legacy' && ks[ki] !== 'extra') { stripped[ks[ki]] = rec0[ks[ki]]; } } return { ok: true, message: '', schema: schema, root: stripped }; }\n  return { ok: true, message: '', schema: schema, root: parsed };"
        );
      },
    },
    {
      name: 'min bound validation disabled',
      code: 'VALIDATE',
      mutate: (t) => {
        t.editor = t.editor.replace('if (num < min) {', 'if (false) {');
      },
    },
    {
      name: 'step validation disabled',
      code: 'VALIDATE',
      mutate: (t) => {
        t.editor = t.editor.replace('if (step > 0 && num % step !== 0) {', 'if (false) {');
      },
    },
    {
      name: 'stale editor rows at unchanged paths', code: 'ROWS',
      mutate: (t) => { t.editor = t.editor.replace("row.key + ':' + this.rowsRevision", 'row.key'); },
    },
    {
      name: 'UI passes item path instead of parent array', code: 'ARRAY',
      mutate: (t) => { t.editor = t.editor.replaceAll('row.path.slice(0, -1), row.index', 'row.path, row.index'); },
    },
    {
      name: 'missing optional array cannot be initialized', code: 'ARRAY',
      mutate: (t) => { t.editor = t.editor.replace('pluginStructArrayTarget(item, draftJson, path, true)', 'pluginStructArrayTarget(item, draftJson, path)'); },
    },
    {
      name: 'array move bounds disabled',
      code: 'ARRAY',
      mutate: (t) => {
        t.editor = t.editor.replace('if (next < 0 || next >= array.length) {', 'if (false) {');
      },
    },
    {
      name: 'array remove splice disabled',
      code: 'ARRAY',
      mutate: (t) => {
        t.editor = t.editor.replace('array.splice(index, 1);', '');
      },
    },
    {
      name: 'conflict branch removed',
      code: 'CONFLICT',
      mutate: (t) => {
        t.editor = t.editor.replace(/SettingsWriteOutcome\.CONFLICT/g, "'conflict'");
      },
    },
    {
      name: 'directGroup prop removed',
      code: 'DIRECT',
      mutate: (t) => {
        t.fields = t.fields.replace("@Prop @Watch('onDirectChanged') directGroup: string = '';", 'private directGroup: string = \'\';');
      },
    },
    {
      name: 'auto-route plugin-section injected',
      code: 'ROUTE',
      mutate: (t) => {
        t.fields += '\n// plugin-section:auto\n';
      },
    },
    {
      name: 'hardcoded plugin name injected',
      code: 'HARDCODE',
      mutate: (t) => {
        t.editor += '\n// cost-meter special case\n';
      },
    },
    {
      name: 'polling timer injected',
      code: 'PERF',
      mutate: (t) => {
        t.editor += '\n// setInterval(cb, 100)\n';
      },
    },
    {
      name: 'missing resource injected',
      code: 'RESOURCE',
      mutate: (t) => {
        t.editor += "\n// $r('app.string.this_resource_does_not_exist_r51')\n";
      },
    },
  ];

  let failed = 0;
  for (const testCase of cases) {
    const mutated = { ...base };
    testCase.mutate(mutated);
    const problems = judge(mutated);
    const hit = problems.some((p) => p.startsWith(testCase.code + ':') || p.startsWith(testCase.code + '_'));
    if (!hit) {
      failed++;
      console.error(`SELF-TEST FAIL (${testCase.name}): expected ${testCase.code}, got ${problems.slice(0, 4).join(' | ') || '(none)'}`);
    } else {
      console.log(`SELF-TEST OK (${testCase.name}) -> ${testCase.code}`);
    }
  }
  if (failed > 0) {
    console.error(`check-compat-schema-fields-r51 --self-test: ${failed} failure(s)`);
    process.exit(1);
  }
  console.log(`check-compat-schema-fields-r51 --self-test: PASS (${cases.length} injected regressions all red)`);
}

const isSelfTest = process.argv.includes('--self-test');
if (isSelfTest) {
  selfTest();
} else {
  main();
}