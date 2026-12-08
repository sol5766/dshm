/**
 * dsh-official-brand —— 浏览器半边（模板）。
 *
 * 【这个文件不直接发布】`tools/build-official-brand-plugin.mjs` 会把下方
 * `BRAND_ICON` 的占位符换成 `assets/icon-128.png` 的 data URI，产出
 * `lib/client.js`。分两步是为了让图标源件与代码分离：换图只重跑构建，不动逻辑。
 *
 * ───────────── 它解决的问题 ─────────────
 * DSHM 在没有官方授权的前提下，用 ArkTS 侧的品牌垫片（`dshcompat/.../WebBrand.ets`
 * 的 `BRAND_SHIM_JS`，由 ArkWeb 的 `javaScriptOnDocumentStart` 在文档开始注入）
 * 把上游的品牌面整体替换掉了：
 *   · `sidebar.brand.mark` 的官方鲸鱼 → 铺一张 DSHM 的彩色标（并 `visibility:hidden`
 *     盖住槽位里的官方 SVG）；
 *   · `sidebar.brand.name` 官方字标 / 侧栏折叠轨上的 mark / Hero 的鱼 → `display:none`；
 *   · `_brandIdentity::after` 补一段「DSHM」文字代替官方产品名；
 *   · 会话 Hero 标题组的文案被 `::before` 塞图标 + `::after` 换文案 + 字号归零；
 *   · `document.title` 里的「DeepSeek Harness」被逐次改写成「DSHM」。
 *
 * 上游的品牌面本身**没有被删**：`@deepseek-ai/dsh-client-ui-brand-official` 一直在
 * 加载（profile 的 bundles 里没有移除它），鲸鱼、字标、点击触发的像素鲸背景都在
 * DOM 里，只是被上面那层 CSS 挡住。所以"还原"不需要重画任何素材，只需要把
 * 垫片的开关关掉。
 *
 * ───────────── 为什么不去删那段 <style> ─────────────
 * 垫片的 `ensureStyle()` 用 `MutationObserver` 盯着 `document.head` 的 childList，
 * 自检条件是「`#dshm-brand-style` 不存在就重建」。我们去 `remove()` 这个节点，
 * 本身就触发它的观察器 ⇒ 它立刻重建 ⇒ 我们再删 ⇒ **两个观察器互相打乒乓**，
 * 变成 100% CPU 的空转循环。
 *
 * 垫片所有 CSS 规则都带同一个前缀选择器：`html[data-dshm-brand="dshm"]`。
 * 也就是说它只有一个总开关：`documentElement` 上的 `data-dshm-brand` 属性。
 * 我们不删节点、不抢 `!important`、不和它的 CSS 比优先级，只做两件事：
 *   ① 把已存在的属性摘掉；
 *   ② 接管 `Element.prototype.setAttribute`，让针对 `documentElement` 的
 *      `data-dshm-brand` 写入变成空操作。
 * 结果是垫片**照常每 500ms 跑**，但它写不进去开关，于是它那整张样式表一条都不匹配；
 * 反过来它从头到尾没有 DOM 变更可观察，也就不会有重建循环。
 *
 * ───────────── 作者口径 ─────────────
 * 这是用户自行安装的「还原 mod」，不随应用分发、不进核心树、不内置进 APP。
 * 关掉插件即回到 DSHM 品牌（垫片每页重新注入，天然可逆）。
 */

window.__ModuleLoader__.load({
	id: "dsh-official-brand",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		/** 包名（与 package.json 逐字一致；也是模块表里的键）。 */
		const PKG = 'dsh-official-brand';

		/** 官方产品名（`dsh-web-frontend/dist/index.html` 的 <title> 原文）。 */
		const OFFICIAL_TITLE = 'DeepSeek Harness';

		/** 垫片的总开关属性。 */
		const BRAND_ATTR = 'data-dshm-brand';

		/** 只读回执属性：证明本插件接管过，供门禁与用户自查。 */
		const RESTORED_ATTR = 'data-dshm-brand-restored';

		/** 打在函数上的幂等标记（重复 apply 时不重复包装）。 */
		const GUARD = '__dshOfficialBrandGuard';

		/** 页面图标（`assets/icon-128.png` 的 data URI，构建期注入）。 */
		const BRAND_ICON = '__BRAND_ICON_DATA_URI__';

		/** 运行态（给门禁与用户自查读）。 */
		const state = {
			restored: false,
			attributeGuarded: false,
			titleGuarded: false,
			iconApplied: false,
			shimPresent: false,
			at: 0,
		};

		/** 垫片开关当前是否还挂在 <html> 上。 */
		function brandOpen() {
			const el = document.documentElement;
			if (el === null || el === undefined) {
				return false;
			}
			return el.getAttribute(BRAND_ATTR) !== null;
		}

		/**
		 * 接管 `setAttribute`，让垫片写不进总开关。
		 *
		 * 【为什么只拦这一个组合】拦宽了会改掉别人正常行为：只有当接收者就是
		 * `document.documentElement`、且属性名恰好是 `data-dshm-brand` 时才吞掉。
		 * 其它元素、其它属性一律原样转发给原生实现。
		 */
		function guardAttribute() {
			const proto = typeof Element !== 'undefined' ? Element.prototype : null;
			if (proto === null || typeof proto.setAttribute !== 'function') {
				return false;
			}
			const previous = proto.setAttribute;
			if (previous[GUARD] === true) {
				state.attributeGuarded = true;
				return true;
			}
			const patched = function setAttribute(name, value) {
				if (this === document.documentElement
					&& String(name).toLowerCase() === BRAND_ATTR) {
					return undefined;
				}
				return previous.apply(this, arguments);
			};
			patched[GUARD] = true;
			try {
				proto.setAttribute = patched;
				state.attributeGuarded = true;
				return true;
			} catch (error) {
				return false;
			}
		}

		/**
		 * 接管 `document.title` 的 setter，把垫片改写出来的「DSHM」换回官方名。
		 *
		 * 【为什么只认全等】会话标题是用户自己的文字，可能包含「DSHM」。垫片每次
		 * 都是把含「DeepSeek」的标题替换成完整一个「DSHM」，所以只对**整串等于**
		 * 「DSHM」的写入改回官方名，其余原样放行。
		 */
		function guardTitle() {
			if (typeof Document === 'undefined') {
				return false;
			}
			/*
			 * `title` 到底定义在原型链的哪一节，各引擎不完全一致（多数在
			 * `Document.prototype`，个别实现挂在更靠上的宿主接口上）。所以不假设
			 * 位置：顺着 `document` 的原型链找那个带 setter 的描述符，找到谁就改谁。
			 */
			let owner = Document.prototype;
			let descriptor = null;
			while (owner !== null && owner !== undefined) {
				const found = Object.getOwnPropertyDescriptor(owner, 'title');
				if (found !== undefined && typeof found.set === 'function') {
					descriptor = found;
					break;
				}
				owner = Object.getPrototypeOf(owner);
			}
			if (descriptor === null || owner === null || owner === undefined) {
				return false;
			}
			if (descriptor.set[GUARD] === true) {
				state.titleGuarded = true;
				return true;
			}
			const original = descriptor.set;
			const patched = function set(value) {
				const text = String(value);
				return original.call(this, text === 'DSHM' ? OFFICIAL_TITLE : text);
			};
			patched[GUARD] = true;
			try {
				Object.defineProperty(owner, 'title', {
					configurable: true,
					enumerable: descriptor.enumerable,
					get: descriptor.get,
					set: patched,
				});
				state.titleGuarded = true;
				return true;
			} catch (error) {
				return false;
			}
		}

		/**
		 * 把页面图标（favicon / apple-touch-icon）换成插件自带的那张。
		 *
		 * 【为什么要做幂等】本函数会被 1s 巡检反复调用。若每次都 setAttribute，
		 * 就等于每秒往 <head> 里写一次属性，白白触发样式重算。这里先比对现值，
		 * 已经是我们那张就只置标记、不写。
		 */
		function applyIcon() {
			if (document.head === null || document.head === undefined) {
				return false;
			}
			let links = [];
			try {
				links = Array.from(document.querySelectorAll(
					'link[rel~="icon"], link[rel="apple-touch-icon"]'));
			} catch (error) {
				links = [];
			}
			if (links.length === 0) {
				const created = document.createElement('link');
				created.setAttribute('rel', 'icon');
				created.setAttribute('type', 'image/png');
				created.setAttribute('href', BRAND_ICON);
				document.head.appendChild(created);
				state.iconApplied = true;
				return true;
			}
			for (const link of links) {
				const same = link.getAttribute('href') === BRAND_ICON
					&& link.getAttribute('type') === 'image/png'
					&& link.getAttribute('media') === null;
				if (same) {
					continue;
				}
				link.setAttribute('type', 'image/png');
				link.setAttribute('href', BRAND_ICON);
				link.removeAttribute('media');
			}
			state.iconApplied = true;
			return true;
		}

		/**
		 * 摘掉开关并回写一次官方状态。
		 *
		 * 幂等：每次都只看"当前是不是还开着"，开着才动，所以定时巡检跑一万次也只
		 * 在垫片真的重新打开的那一刻产生一次写操作。
		 */
		function restore() {
			const el = document.documentElement;
			if (el === null || el === undefined) {
				return;
			}
			if (el.getAttribute(BRAND_ATTR) !== null) {
				el.removeAttribute(BRAND_ATTR);
			}
			try {
				el.style.removeProperty('--dshm-brand-mark');
				el.style.removeProperty('--dshm-hero-line');
			} catch (error) {
				/* 样式对象异常不影响还原：CSS 变量只是被垫片的规则引用，开关关掉后无人读 */
			}
			if (el.getAttribute(RESTORED_ATTR) !== 'official') {
				el.setAttribute(RESTORED_ATTR, 'official');
			}
			if (document.title === 'DSHM') {
				document.title = OFFICIAL_TITLE;
			}
			applyIcon();
			state.shimPresent = document.getElementById('dshm-brand-style') !== null;
			state.restored = true;
			state.at = Date.now();
		}

		/** 对外自查口（只读语义：不给外部改 state 的手段）。 */
		function publish() {
			globalThis.__DSH_OFFICIAL_BRAND__ = {
				package: PKG,
				state() {
					return {
						restored: state.restored,
						attributeGuarded: state.attributeGuarded,
						titleGuarded: state.titleGuarded,
						iconApplied: state.iconApplied,
						shimPresent: state.shimPresent,
						brandOpen: brandOpen(),
						title: String(document.title || ''),
						at: state.at,
					};
				},
				restore,
			};
		}

		/**
		 * 插件体。
		 *
		 * 顺序有意：先装拦截、再摘开关。反过来的话，摘掉之后到装拦截之间有一个
		 * 窗口，垫片的 500ms 定时器可能正好落进去把开关又打开。
		 */
		function apply(ctx) {
			const tick = () => {
				guardAttribute();
				guardTitle();
				restore();
				publish();
			};

			guardAttribute();
			guardTitle();
			restore();
			publish();

			if (document.readyState === 'loading') {
				document.addEventListener('DOMContentLoaded', tick, { once: true });
			}

			/*
			 * 兜底巡检：垫片是 500ms 一跑，这里 1000ms 一查。正常情况下拦截已经
			 * 生效，巡检永远只做几次 getAttribute 读，不产生写。
			 * 不用 requestAnimationFrame：它要求每帧唤醒，比这贵得多。
			 */
			const timer = setInterval(tick, 1000);

			const dispose = () => {
				clearInterval(timer);
				document.removeEventListener('DOMContentLoaded', tick);
			};

			if (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function') {
				ctx.effect(() => dispose, PKG + ': restore official brand');
			}
		}

		/** 不依赖任何客户端服务：全部动作只碰 DOM。 */
		const inject = [];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
