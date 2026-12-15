window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-directory-flow",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React = require("react");

		/*
		 * ── 为什么需要这个插件（核心 0.3.0 的回归）────────────────────────────
		 *
		 * 0.2.x 的 `@deepseek-ai/dsh-client-ui-directory-picker-native/lib/client.js`
		 * 自己注册三个 `directoryFlow` 槽位：
		 *   conversation.hero.workspace.directoryFlow
		 *   sidebar.workspaces.directoryFlow
		 *   workspace.picker.directoryFlow
		 * 所以 profile 禁用 `directory-picker-auto`（端侧必须禁：它会挂 Host 侧
		 * browse 面，列的是沙箱目录）之后，窗口仍然能拿到 native 选择器。
		 *
		 * 0.3.0 把这个职责拆走了：native 包只注册 `directory.browser.native`
		 * 工厂，三个槽位由 `@deepseek-ai/dsh-host-directory-picker-auto` 的 client
		 * 注册。端侧禁用了 auto ⇒ **没有任何人注册槽位** ⇒ 官方工作区 UI 的
		 * `directoryFlowAvailable` 恒为 false ⇒ “添加工作区”按钮与目录流程整体消失。
		 *
		 * 本插件用**官方 0.2.x 的同一形状**把三个槽位补回来，`pick` 直接走
		 * WebApp 注入的 `__DSH_DIRECTORY_PICKER__`（DocumentViewPicker），
		 * 不依赖 auto 的平台判定，也不改上游源码。
		 */
		const SLOTS = [
			'conversation.hero.workspace.directoryFlow',
			'sidebar.workspaces.directoryFlow',
			'workspace.picker.directoryFlow'
		];

		function nativePicker() {
			const desktop = globalThis.__DSH_DIRECTORY_PICKER__;
			if (desktop !== undefined && desktop !== null && typeof desktop.pick === 'function') {
				return desktop;
			}
			return null;
		}

		/**
		 * 无渲染驱动器：槽位打开时拉起一次目录选择器。
		 * 入参形状与 `WorkspacePickFlow` 的 flowOwner 一致：
		 * `{ open, busy, onPicked(path), onCancel(), onError(message) }`。
		 */
		function NativeDirectoryFlow(props) {
			const open = props && props.open === true;
			const armed = React.useRef(false);
			const latest = React.useRef(props);
			latest.current = props;
			const alive = React.useRef(true);
			React.useEffect(() => {
				alive.current = true;
				return () => {
					alive.current = false;
				};
			}, []);
			React.useEffect(() => {
				if (!open) {
					armed.current = false;
					return;
				}
				if (armed.current) {
					return;
				}
				armed.current = true;
				let promise;
				try {
					const desktop = nativePicker();
					if (desktop !== null) {
						promise = desktop.pick();
					} else if (props && typeof props.pick === 'function') {
						promise = props.pick();
					} else {
						promise = Promise.reject(new Error('目录选择器不可用（__DSH_DIRECTORY_PICKER__ 未注入）'));
					}
				} catch (reason) {
					promise = Promise.reject(reason);
				}
				promise.then((path) => {
					if (!alive.current) {
						return;
					}
					if (path === null || path === undefined) {
						latest.current.onCancel();
					} else {
						latest.current.onPicked(path);
					}
				}, (reason) => {
					if (!alive.current) {
						return;
					}
					latest.current.onError(reason instanceof Error ? reason.message : String(reason));
				});
			}, [open, props]);
			return null;
		}

		function apply(ctx) {
			/*
			 * 同一份 document 可能因为多入口被 apply 多次（插件热重载）：
			 * 只装一次，避免三个槽位各出现两份流程。
			 */
			if (globalThis.__DSHM_DIRECTORY_FLOW_APPLIED__ === true) {
				return;
			}
			globalThis.__DSHM_DIRECTORY_FLOW_APPLIED__ = true;
			for (const slot of SLOTS) {
				ctx.slots.inject(slot, function () {
					return ctx.slots.register({
						name: slot,
						id: 'dshm-directory-flow'
					}, NativeDirectoryFlow);
				});
			}
		}

		const inject = ['slots'];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
