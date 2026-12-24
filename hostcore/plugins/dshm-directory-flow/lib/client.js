window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-directory-flow",
	factory: (require) => {
		const React = require("react");
		const slots = [
			'conversation.hero.workspace.directoryFlow',
			'sidebar.workspaces.directoryFlow',
			'workspace.picker.directoryFlow'
		];
		const registered = new WeakSet();

		// Each open owns its callbacks. Closing the outlet unmounts the underlying
		// picker, including its armed ref, before a later request can complete.
		function ActiveFlow({ renderFactorySlot, surface, busy, onPicked, onCancel, onError }) {
			const live = React.useRef(false);
			const done = React.useRef(false);
			React.useLayoutEffect(() => {
				live.current = true;
				return () => { live.current = false; };
			}, []);
			function finish(callback, ...args) {
				if (!live.current || done.current) return;
				done.current = true;
				callback(...args);
			}
			return renderFactorySlot(surface, {
				open: true, busy,
				onPicked: path => finish(onPicked, path),
				onCancel: () => finish(onCancel),
				onError: reason => finish(onError, reason)
			}, { fallback: null });
		}

		function DirectoryFlow(props) {
			return props.open ? React.createElement(ActiveFlow, props) : null;
		}

		function Outlet({ renderFactorySlot, open, busy, onPicked, onCancel, onError }) {
			return renderFactorySlot('directory.browser',
				{ open, busy, onPicked, onCancel, onError }, { fallback: null });
		}

		function* registrations(ctx, surface) {
			yield ctx.slots.registerFactory({
				name: 'directory.browser', scope: 'root', inject: () => ({ surface })
			}, DirectoryFlow);
			for (const name of slots) {
				yield ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'dshm-directory-flow' }, Outlet));
			}
		}

		function apply(ctx) {
			if (registered.has(ctx)) return;
			// Keep the system picker preferred on device. A missing bridge is
			// never permission to enumerate the Host sandbox.
			const backend = globalThis.__DSH_DIRECTORY_PICKER_BACKEND__?.kind;
			const native = typeof globalThis.__DSH_DIRECTORY_PICKER__?.pick === 'function';
			if (native || backend === 'native') {
				ctx.remoteAccess.whenAccess('directoryPicker/pick', () => registrations(ctx, 'directory.browser.native'));
			} else if (backend === 'browse' && !globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__) {
				for (const _registration of registrations(ctx, 'directory.browser.web'));
			} else {
				return;
			}
			registered.add(ctx);
			ctx.effect(() => () => registered.delete(ctx), 'dshm-directory-flow: dispose');
		}

		return { apply, inject: ['slots', 'remoteAccess'] };
	}
});
