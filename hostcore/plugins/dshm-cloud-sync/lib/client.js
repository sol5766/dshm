window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-cloud-sync",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

		/* ── 以下为 src/client.src.js 的逐字内容（由 tools/gen-cloud-sync-client.mjs 生成，勿手改）── */
/**
 * DSHM 云同步插件 —— 浏览器半边（官方设置里的「云同步」分区）。
 *
 * 实况：云同步暂未开放，分区仅展示开发中提示，不读取状态桥、不发送任何动作。
 *
 * @module dshm-cloud-sync/client
 */

const PKG = '@deepseek-ai/dshm-cloud-sync';
const CSS_TAG = PKG + '/CloudSync.module.css';
const NS = 'settings.cloudsync';
const jsx = React.createElement;

const zh = { 'section.title': '云同步', 'section.status': '云同步功能开发中，后续开放' };
const en = { 'section.title': 'Cloud Sync', 'section.status': 'Cloud sync is in development and will be available later.' };
let t = key => zh[key] ?? key;

const CSS = [
	'.dshmCloud_group{display:flex;flex-direction:column;border-bottom:.5px solid var(--dsw-alias-border-l2);padding:16px 0}',
	'.dshmCloud_groupLast{border-bottom:0}',
	'.dshmCloud_title{margin:0 0 8px;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:400;line-height:22px}',
	'.dshmCloud_hint{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;overflow-wrap:anywhere}'
].join('');

function CloudSyncSection() {
	return jsx('div', {
		className: 'dshmCloud_group dshmCloud_groupLast',
		children: [
			jsx('div', { key: 'title', className: 'dshmCloud_title', children: t('section.title') }),
			jsx('p', { key: 'status', className: 'dshmCloud_hint', children: t('section.status') })
		]
	});
}

function apply(ctx) {
	if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css="' + CSS_TAG + '"]') === null) {
		const tag = document.createElement('style');
		tag.dataset.plugin = PKG;
		tag.dataset.pluginCss = CSS_TAG;
		tag.textContent = CSS;
		document.head.appendChild(tag);
	}
	/*
	 * 先登记字典、再拿绑定器（与 office-system-preview 同序）。
	 * 整段 try/catch：locale 服务不在时 `t` 保持 zh 默认实现，界面照旧可用，
	 * 只是不跟随语言切换 —— 不能因为取词失败就让整个分区消失。
	 */
	try {
		ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dshm-cloud-sync: dictionaries');
		const bound = ctx.locale.bind(NS);
		if (typeof bound === 'function') {
			t = key => {
				let text = '';
				try {
					text = bound(key);
				} catch (e) {
					text = '';
				}
				if (typeof text !== 'string' || text.length === 0) {
					text = zh[key] === undefined ? key : zh[key];
				}
				return text;
			};
		}
	} catch (e) {
		/* locale 不可用：t 保持 zh 默认实现，功能照旧 */
	}
	ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
		name: 'settings.section',
		id: 'dshm-cloud-sync',
		order: 50,
		label: () => t('section.title'),
		locale: NS
	}, CloudSyncSection)), 'dshm-cloud-sync: settings section');
}

const inject = ['slots', 'locale'];

		/* ── 生成内容结束 ── */

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
