#!/usr/bin/env node
/**
 * 门禁：dsh-official-brand 是否真的能把 DSHM 品牌垫片"关掉"。
 *
 * 【为什么要有它】这个插件的全部价值就是一件看不见的事：`<html>` 上的
 * `data-dshm-brand` 开关被摘掉且再也写不回来。写错了不会编译失败、不会报错，
 * 只会"装上去看起来没变化"—— 这种失败只有真跑行为才抓得住。
 *
 * 【判据（离线，真跑）】
 *   A. 对照臂：**不加载插件**时，模拟垫片的一次 tick 必须真的把开关打开、把标题
 *      改成 DSHM —— 否则说明测试里的垫片模型是假的，后面的绿灯没有意义；
 *   B. 正臂：加载插件并 apply 之后，开关不在、标题回官方、页面图标换成插件自带那张；
 *   C. 抗回写：再模拟 10 次垫片 tick，开关必须仍然不在、标题仍然官方
 *      （靠的是接管 `setAttribute` 与 `Document.prototype.title` 的 setter）；
 *   D. 兜底巡检：手动跑一次插件注册的定时回调，状态不变、不抛错；
 *   E. 幂等：重复 apply 不抛错、状态不变；
 *   F. 包结构：`type/module`、`exports["./client"]` 与 `main` 指向真实文件、
 *      bundle 里没有占位符残留。
 *
 * 用法：node tools/check-official-brand-plugin.mjs
 * 前置：node tools/build-official-brand-plugin.mjs（缺 client.js 时本门禁直接判红）
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PLUGIN = join(ROOT, 'plugins-external', 'dsh-official-brand');
const BUNDLE = join(PLUGIN, 'lib', 'client.js');
const HOST = join(PLUGIN, 'lib', 'index.js');
const MANIFEST = join(PLUGIN, 'package.json');

const BRAND_ATTR = 'data-dshm-brand';
const RESTORED_ATTR = 'data-dshm-brand-restored';
const OFFICIAL_TITLE = 'DeepSeek Harness';

let passed = 0;
const failures = [];
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name);
  console.log(`  FAIL  ${name}${detail === '' ? '' : `（${detail}）`}`);
}

/* ────────────────────────── 一个够用的 DOM ────────────────────────── */

/**
 * 最小 DOM：只实现本插件真正碰到的那些成员。
 *
 * 刻意不引 jsdom：门禁要能在没有 node_modules 的机器上跑，而且"只实现被用到的
 * 部分"本身是一道检查 —— 插件一旦开始依赖别的 DOM 能力，这里会立刻炸出来。
 */
function createRealm() {
  class FakeStyle {
    constructor() {
      this.values = new Map();
    }

    setProperty(name, value) {
      this.values.set(name, value);
    }

    removeProperty(name) {
      this.values.delete(name);
    }
  }

  class FakeElement {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.attributes = new Map();
      this.style = new FakeStyle();
      this.children = [];
    }

    getAttribute(name) {
      const key = String(name).toLowerCase();
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    setAttribute(name, value) {
      this.attributes.set(String(name).toLowerCase(), String(value));
    }

    removeAttribute(name) {
      this.attributes.delete(String(name).toLowerCase());
    }

    hasAttribute(name) {
      return this.attributes.has(String(name).toLowerCase());
    }

    appendChild(child) {
      this.children.push(child);
      return child;
    }
  }

  /** 只认 `tag[attr~="v"]` / `tag[attr="v"]` 这两种形态 —— 与插件里的选择器对齐。 */
  function matches(element, selector) {
    const m = /^([a-z]+)\[([a-z-]+)(~?=)"([^"]*)"\]$/i.exec(selector.trim());
    if (m === null) {
      throw new Error(`门禁的假 DOM 不认这个选择器：${selector}`);
    }
    const [, tag, attribute, operator, value] = m;
    if (element.tagName !== tag.toUpperCase()) {
      return false;
    }
    const actual = element.getAttribute(attribute);
    if (actual === null) {
      return false;
    }
    return operator === '~='
      ? actual.split(/\s+/).includes(value)
      : actual === value;
  }

  class FakeDocument {
    constructor(element, head) {
      this.documentElement = element;
      this.head = head;
      this.readyState = 'complete';
      this.links = [];
      this.nodes = [];
      this.listeners = new Map();
      this.titleValue = OFFICIAL_TITLE;
      this.shimTicks = 0;
    }

    get title() {
      return this.titleValue;
    }

    set title(value) {
      this.titleValue = String(value);
    }

    querySelectorAll(selector) {
      const parts = String(selector).split(',');
      return this.links.filter((link) => parts.some((part) => matches(link, part)));
    }

    getElementById(id) {
      for (const node of this.nodes) {
        if (node.getAttribute('id') === id) {
          return node;
        }
      }
      return null;
    }

    createElement(tag) {
      return new ElementClass(tag);
    }

    addEventListener(type, handler) {
      this.listeners.set(type, handler);
    }

    removeEventListener(type) {
      this.listeners.delete(type);
    }
  }

  const ElementClass = FakeElement;
  const html = new FakeElement('html');
  const head = new FakeElement('head');
  const document = new FakeDocument(html, head);

  /* 官方的两条 favicon（一浅一深，带 media）与一条 apple-touch-icon。 */
  const iconLight = new FakeElement('link');
  iconLight.setAttribute('rel', 'icon');
  iconLight.setAttribute('type', 'image/svg+xml');
  iconLight.setAttribute('href', './favicon.svg');
  iconLight.setAttribute('media', '(prefers-color-scheme: light)');
  const iconDark = new FakeElement('link');
  iconDark.setAttribute('rel', 'icon');
  iconDark.setAttribute('type', 'image/svg+xml');
  iconDark.setAttribute('href', './favicon-dark.svg');
  iconDark.setAttribute('media', '(prefers-color-scheme: dark)');
  const touch = new FakeElement('link');
  touch.setAttribute('rel', 'apple-touch-icon');
  touch.setAttribute('href', './apple-touch-icon.png');
  document.links.push(iconLight, iconDark, touch);

  /* 垫片注入的那个样式节点：它一直在，只是开关关掉后一条规则都不匹配。 */
  const shimStyle = new FakeElement('style');
  shimStyle.setAttribute('id', 'dshm-brand-style');
  document.nodes.push(shimStyle);

  const timers = [];
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          sandbox.__loaded = spec;
        },
      },
    },
    document,
    Element: ElementClass,
    Document: FakeDocument,
    setInterval(handler) {
      timers.push(handler);
      return timers.length;
    },
    clearInterval() {},
    console: { warn() {}, error() {}, log() {}, info() {} },
  };
  sandbox.globalThis = sandbox;

  return { sandbox, document, timers, html, shimStyle };
}

/**
 * 复刻 `WebBrand.ets` 里垫片的一次 tick（`ensureStyle()` + `syncTitle()`）。
 *
 * 【必须逐条对齐真身】它做的正是：往 `<html>` 写开关、写两个 CSS 变量、读标题
 * 并把含 DeepSeek 的部分替换成 DSHM。任一条漏了，门禁就可能放过一个真实缺陷。
 */
function shimTick(document) {
  const html = document.documentElement;
  html.setAttribute(BRAND_ATTR, 'dshm');
  html.style.setProperty('--dshm-brand-mark', 'url("data:image/png;base64,AAAA")');
  html.style.setProperty('--dshm-hero-line', JSON.stringify("Let's Vibe Coding"));
  const title = String(document.title || '');
  let next = title
    .replace(/DeepSeek Harness/gi, 'DSHM')
    .replace(/DeepSeek/gi, 'DSHM');
  if (next === '') {
    next = 'DSHM';
  }
  if (next !== title) {
    document.title = next;
  }
}

/** 在隔离上下文里求值 bundle，返回它的导出。 */
function loadPlugin(realm) {
  const code = readFileSync(BUNDLE, 'utf8');
  vm.createContext(realm.sandbox);
  vm.runInContext(code, realm.sandbox, { filename: 'dsh-official-brand/lib/client.js' });
  const spec = realm.sandbox.__loaded;
  if (spec === undefined || typeof spec.factory !== 'function') {
    throw new Error('bundle 没有调用 window.__ModuleLoader__.load({factory})');
  }
  const exports = spec.factory(() => {
    throw new Error('本插件不应 require 任何模块');
  });
  return { spec, exports };
}

/* ────────────────────────────── 判据 ────────────────────────────── */

console.log('dsh-official-brand 行为门禁');

if (!existsSync(BUNDLE)) {
  console.error('  ✗ 缺 lib/client.js：先跑 node tools/build-official-brand-plugin.mjs');
  process.exit(1);
}

/* A. 对照臂：没有插件时，垫片确实能打开开关、改掉标题。 */
{
  const realm = createRealm();
  shimTick(realm.document);
  check('A 对照臂：垫片能把开关写进 <html>',
    realm.html.getAttribute(BRAND_ATTR) === 'dshm',
    `实际 ${String(realm.html.getAttribute(BRAND_ATTR))}`);
  check('A 对照臂：垫片能把标题改成 DSHM',
    realm.document.title === 'DSHM',
    `实际 ${realm.document.title}`);
}

/* B ~ E. 正臂：加载插件。 */
const realm = createRealm();
const { spec, exports } = loadPlugin(realm);
const document = realm.document;
const html = realm.html;

check('B bundle 的 id 与包名一致', spec.id === 'dsh-official-brand', `实际 ${String(spec.id)}`);
check('B 导出 apply', typeof exports.apply === 'function');
check('B 导出 inject 为数组', Array.isArray(exports.inject));

/* 先让垫片跑过（真机时序就是垫片在 document start 先跑）。 */
shimTick(document);
check('B 前置：apply 之前开关是打开的', html.getAttribute(BRAND_ATTR) === 'dshm');

let threw = '';
const ctx = { effect(body) { const dispose = body(); return typeof dispose === 'function' ? dispose : () => {}; } };
try {
  exports.apply(ctx);
} catch (error) {
  threw = String(error && error.message);
}
check('B apply 不抛错', threw === '', threw);

check('B 开关已被摘掉', html.getAttribute(BRAND_ATTR) === null,
  `实际 ${String(html.getAttribute(BRAND_ATTR))}`);
check('B 回执属性写入', html.getAttribute(RESTORED_ATTR) === 'official',
  `实际 ${String(html.getAttribute(RESTORED_ATTR))}`);
check('B 标题回官方名', document.title === OFFICIAL_TITLE, `实际 ${document.title}`);

const icons = document.links;
check('B 页面图标全部换成内联 PNG',
  icons.length > 0 && icons.every((link) => String(link.getAttribute('href')).startsWith('data:image/png;base64,')),
  icons.map((l) => String(l.getAttribute('href')).slice(0, 24)).join(' | '));
check('B 图标的 media 已清掉（否则只生效一半）',
  icons.every((link) => link.getAttribute('media') === null));
check('B 垫片样式节点仍留在 <head>（不删，避免观察器乒乓）',
  document.getElementById('dshm-brand-style') !== null);

/* C. 抗回写：垫片每 500ms 都会再写一次。 */
for (let i = 0; i < 10; i += 1) {
  shimTick(document);
}
check('C 连跑 10 次垫片 tick 后开关仍未打开',
  html.getAttribute(BRAND_ATTR) === null,
  `实际 ${String(html.getAttribute(BRAND_ATTR))}`);
check('C 连跑 10 次垫片 tick 后标题仍是官方名',
  document.title === OFFICIAL_TITLE, `实际 ${document.title}`);

/* D. 兜底巡检。 */
check('D 插件注册了定时巡检', realm.timers.length >= 1, `实际 ${realm.timers.length}`);
let timerThrew = '';
try {
  for (const timer of realm.timers) {
    timer();
  }
} catch (error) {
  timerThrew = String(error && error.message);
}
check('D 定时巡检不抛错', timerThrew === '', timerThrew);
check('D 巡检后开关仍未打开', html.getAttribute(BRAND_ATTR) === null);
check('D 巡检后标题仍是官方名', document.title === OFFICIAL_TITLE);

/* E. 幂等。 */
let againThrew = '';
try {
  exports.apply(ctx);
} catch (error) {
  againThrew = String(error && error.message);
}
check('E 重复 apply 不抛错', againThrew === '', againThrew);
const probe = realm.sandbox.__DSH_OFFICIAL_BRAND__;
check('E 自查口可读且自证已还原',
  probe !== undefined && typeof probe.state === 'function'
  && probe.state().restored === true && probe.state().brandOpen === false,
  probe === undefined ? '缺 __DSH_OFFICIAL_BRAND__' : JSON.stringify(probe.state()));

/* F. 包结构。 */
{
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  check('F 包名一致', manifest.name === 'dsh-official-brand', String(manifest.name));
  check('F type 为 module', manifest.type === 'module', String(manifest.type));
  const clientPath = manifest.exports?.['./client']?.default;
  check('F exports["./client"] 指向真实文件',
    typeof clientPath === 'string' && existsSync(join(PLUGIN, clientPath)), String(clientPath));
  const mainPath = manifest.main;
  check('F main 指向真实文件',
    typeof mainPath === 'string' && existsSync(join(PLUGIN, mainPath)), String(mainPath));
  check('F 声明了 dsh.client 且 platform 为 web',
    manifest.dsh?.client?.platform === 'web', JSON.stringify(manifest.dsh ?? null));
  check('F 不注入任何客户端服务（本插件只碰 DOM）',
    Array.isArray(manifest.dsh?.client?.inject) && manifest.dsh.client.inject.length === 0);
  /*
   * G：安装门禁。DSHM 安装器只把声明 dsh.bundle 的包登记进 dsh.profile.bundles，
   * 没有这一项 ⇒ 只落 node_modules、启动不挂载 ⇒ 用户看到的是"装完没变化"。
   */
  const patchRel = manifest.dsh?.bundle?.patch;
  check('G 声明了 dsh.bundle.patch（否则安装器不登记 profile 层）',
    typeof patchRel === 'string' && patchRel.length > 0, String(patchRel));
  const patchPath = typeof patchRel === 'string' ? join(PLUGIN, patchRel) : '';
  check('G bundle patch 文件存在', patchPath !== '' && existsSync(patchPath), patchPath);
  if (patchPath !== '' && existsSync(patchPath)) {
    const patchText = readFileSync(patchPath, 'utf8');
    check('G patch 插入了本包条目',
      /id:\s*dsh-official-brand/.test(patchText) && /name:\s*['"]?dsh-official-brand['"]?/.test(patchText),
      patchText.trim().split('\n').slice(0, 3).join(' / '));
  }

  const host = readFileSync(HOST, 'utf8');
  /* 注释里会**引用**错误写法做反面教材，判据只能看代码：先剥掉块注释与整行注释。 */
  const hostCode = host
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  check('F 宿主半边没有 CommonJS 的 exports 赋值',
    !/\bexports\.[A-Za-z_]+\s*=/.test(hostCode), '出现 exports.apply = …（ESM 下静默失败）');
  check('F 宿主半边真的导出了 apply',
    /export\s*\{[^}]*\bapply\b[^}]*\}/.test(host));

  const bundle = readFileSync(BUNDLE, 'utf8');
  check('F 产物里没有占位符残留', !bundle.includes('__BRAND_ICON_DATA_URI__'));
  check('F 产物是模块加载器格式', bundle.includes('__ModuleLoader__.load'));
}

/* ────────────────────────────── 汇总 ────────────────────────────── */
console.log('');
if (failures.length === 0) {
  console.log(`  ✓ 通过（${passed} 项）`);
  process.exit(0);
}
for (const name of failures) {
  console.log(`  ✗ ${name}`);
}
console.log(`  RESULT: FAIL (${failures.length})`);
process.exit(1);
