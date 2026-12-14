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
			jsx('div', { key: 'title', className: 'dshmCloud_title', children: '云同步' }),
			jsx('p', { key: 'status', className: 'dshmCloud_hint', children: '云同步功能开发中，后续开放' })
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
	ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
		name: 'settings.section',
		id: 'dshm-cloud-sync',
		order: 50,
		label: () => '云同步',
		locale: NS
	}, CloudSyncSection)), 'dshm-cloud-sync: settings section');
}

const inject = ['slots'];

		/* ── 生成内容结束 ── */

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
