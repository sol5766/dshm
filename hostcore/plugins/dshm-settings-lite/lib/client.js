/**
 * DSHM 轻量设置入口 · 极小宿主工厂 client（R51-4）。
 *
 * 职责只有一个：在 lite 页里按与 stock `@deepseek-ai/dsh-client-ui-settings-general`
 * 同名同契约的方式注册 `settings.section.view` Factory，把 owner 传入的 `{id, close}`
 * 原样转发给 `settings.section` 列表槽（`renderSlot('settings.section', {close}, {only:id})`）。
 * 第三方插件仍然只注册自己的 `settings.section`（契约零改动、零原生化）。
 *
 * 为什么不是无条件注册：本 entry 也在完整 WebUI 的模块图里。完整页由 stock
 * settings-general 注册同名 Factory；lite 页 HTML 在 head 先写
 * `globalThis.__DSHM_SETTINGS_LITE__ = true`。只有该标记为 true 时本工厂才注册，
 * 其余情况 apply 直接空转（不抢注册、不覆盖 stock 工厂、不产生重复 Factory）。
 *
 * 不引入 React（Factory 组件只返回框架 renderSlot 的结果）、不 require 任何外部模块、
 * 不读写用户数据、不注册代理。
 */
window.__ModuleLoader__.load({
	id: '@deepseek-ai/dshm-settings-lite',
	factory: () => {
		const NS = '@deepseek-ai/dshm-settings-lite';
		const SECTION_VIEW_FACTORY = 'settings.section.view';

		/** 与 stock SettingsSectionView 同形：`({id, close, renderSlot}) => renderSlot(...)`。 */
		function LiteSettingsSectionView(props) {
			const close = props !== null && props !== undefined && typeof props.close === 'function'
				? props.close : () => {};
			const id = props !== null && props !== undefined && typeof props.id === 'string' ? props.id : '';
			return props.renderSlot('settings.section', { close }, { only: id });
		}

		function apply(ctx) {
			if (globalThis.__DSHM_SETTINGS_LITE__ !== true) { return; }
			if (ctx === null || ctx === undefined || ctx.slots === undefined ||
				typeof ctx.slots.registerFactory !== 'function' || typeof ctx.effect !== 'function') {
				return;
			}
			ctx.effect(() => ctx.slots.registerFactory({
				name: SECTION_VIEW_FACTORY,
				scope: 'root',
				children: { 'settings.section': { kind: 'list', scope: 'root' } }
			}, LiteSettingsSectionView), NS + ': settings.section.view');
		}

		const inject = ['slots'];
		return { apply, inject, name: NS };
	}
});