window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-host-switch",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

		const PKG = '@deepseek-ai/dshm-host-switch';
		const STORAGE_HOST_ID = 'dshm.activeHostId';
		const STORAGE_HOST_NAME = 'dshm.activeHostName';
		const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
		const STYLE_ID = 'dshm-host-switch-style';
		const BANNER_ID = 'dshm-remote-host-banner';
		const STORAGE_PENDING_SESSION = 'dshm.pendingOpenSession';

		const CSS = `
.dshm-hostx-root{position:relative;display:inline-flex;align-items:center;min-width:0}
.dshm-hostx-btn{box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;max-width:168px;height:28px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#575d68);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}
.dshm-hostx-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-hostx-btn:disabled{opacity:.5;cursor:default}
.dshm-hostx-btnLabel{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dshm-hostx-chev{flex:none;width:10px;height:10px;display:inline-block;opacity:.75}
.dshm-hostx-remoteDot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-hostx-menu{box-sizing:border-box;position:fixed;z-index:10050;display:flex;flex-direction:column;gap:2px;min-width:224px;max-width:min(320px,calc(100vw - 16px));max-height:min(60vh,420px);overflow-y:auto;padding:6px;border:.5px solid var(--dsw-alias-border-l3,rgba(0,0,0,.12));border-radius:var(--dsw-radius-lg,14px);background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#1f2329);box-shadow:var(--dsw-elevation-prominent,0 8px 32px rgba(0,0,0,.18));font-size:13px;line-height:20px}
.dshm-hostx-head{display:flex;align-items:center;justify-content:space-between;padding:4px 8px 6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-hostx-row{display:flex;align-items:center;gap:4px;min-width:0;border-radius:var(--dsw-radius-sm,8px)}
.dshm-hostx-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-hostx-rowActive{background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.08))}
.dshm-hostx-main{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:7px 6px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:var(--dsw-radius-sm,8px)}
.dshm-hostx-main:disabled{opacity:.55;cursor:default}
.dshm-hostx-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#c5cad1)}
.dshm-hostx-dotOnline{background:var(--dsw-alias-state-success-primary,#22c55e)}
.dshm-hostx-dotWarn{background:var(--dsw-alias-state-warn-label,#b45309)}
.dshm-hostx-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-hostx-badge{flex:none;padding:0 5px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-tertiary,#6f7682);font-size:10px;line-height:16px}
.dshm-hostx-check{flex:none;width:14px;text-align:center;color:var(--dsw-alias-state-business-primary,#4176e6);font-size:12px}
.dshm-hostx-iconBtn{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,#6f7682);font-size:12px;line-height:1;cursor:pointer}
.dshm-hostx-iconBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.1));color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-hostx-iconBtn:disabled{opacity:.4;cursor:default}
.dshm-hostx-edit{display:flex;flex:1;min-width:0;align-items:center;gap:4px;padding:3px 2px}
.dshm-hostx-input{box-sizing:border-box;flex:1;min-width:0;height:28px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.16));border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:13px;outline:none}
.dshm-hostx-input:focus{border-color:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-hostx-smallBtn{box-sizing:border-box;height:26px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.dshm-hostx-smallBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-hostx-smallBtnPrimary{background:var(--dsw-alias-brand-primary,#1f2329);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dshm-hostx-smallBtnDanger{color:var(--dsw-alias-state-error-primary,#dc2626)}
.dshm-hostx-sep{height:.5px;margin:4px 2px;background:var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dshm-hostx-footer{display:flex;flex-direction:column;gap:2px}
.dshm-hostx-footBtn{display:flex;align-items:center;gap:6px;width:100%;padding:7px 8px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dshm-hostx-footBtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-hostx-note{margin:2px 4px;padding:6px 8px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-state-error-background,rgba(220,38,38,.08));color:var(--dsw-alias-state-error-primary,#dc2626);font-size:12px;line-height:17px;overflow-wrap:anywhere}
.dshm-hostx-muted{color:var(--dsw-alias-label-tertiary,#6f7682);font-size:12px}
.dshm-hostx-banner{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 12px 4px;padding:7px 9px;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-secondary,#575d68);font-size:12px;line-height:17px;min-width:0}
.dshm-hostx-bannerText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-hostx-bannerAction{flex:none;padding:0;border:0;background:transparent;color:var(--dsw-alias-link,#4176e6);font:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap}
.dshm-mapRoot{display:flex;flex-direction:column;gap:2px;margin-top:6px;padding:6px 2px 8px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08))}
.dshm-mapSection{padding:0 6px 2px;color:var(--dsw-alias-label-tertiary,#6f7682);font-size:10px;line-height:16px;letter-spacing:.02em}
.dshm-mapHost{display:flex;flex-direction:column;gap:1px;margin-top:2px}
.dshm-mapHostHead{display:flex;align-items:center;gap:6px;min-width:0;padding:5px 6px;border-radius:var(--dsw-radius-sm,8px);color:var(--dsw-alias-label-tertiary,#6f7682);font-size:11px;line-height:16px}
.dshm-mapHostDot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#c5cad1)}
.dshm-mapHostDotOn{background:var(--dsw-alias-state-success-primary,#22c55e)}
.dshm-mapHostDotWarn{background:var(--dsw-alias-state-warn-label,#b45309)}
.dshm-mapHostName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary,#575d68);font-weight:500}
.dshm-mapHostBadge{flex:none;padding:0 5px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));font-size:10px;line-height:16px}
.dshm-mapWsBtn{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:5px 6px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dshm-mapWsBtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-mapWsCaret{flex:none;width:10px;height:10px;display:inline-flex;align-items:center;justify-content:center;opacity:.7;font-size:9px;line-height:1}
.dshm-mapWsTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.dshm-mapCount{flex:none;color:var(--dsw-alias-label-tertiary,#6f7682);font-size:10px;line-height:16px}
.dshm-mapSessions{display:flex;flex-direction:column;gap:1px;padding-left:16px;margin:0 0 2px}
.dshm-mapSessionBtn{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:4px 6px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#575d68);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dshm-mapSessionBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-mapSessionBtn:disabled{opacity:.5;cursor:default}
.dshm-mapSessionTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-mapRunDot{flex:none;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-mapEmpty{padding:3px 8px 2px 22px;color:var(--dsw-alias-label-tertiary,#6f7682);font-size:11px;line-height:16px}
.dshm-mapError{margin:2px 4px;padding:4px 6px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-state-error-background,rgba(220,38,38,.08));color:var(--dsw-alias-state-error-primary,#dc2626);font-size:11px;line-height:16px;overflow-wrap:anywhere}
`;

		function installStyles() {
			try {
				if (typeof document === 'undefined' || !document.head) return;
				if (document.getElementById(STYLE_ID)) return;
				const style = document.createElement('style');
				style.id = STYLE_ID;
				style.dataset.plugin = PKG;
				style.textContent = CSS;
				document.head.appendChild(style);
			} catch (_) { /* 样式失败不影响功能 */ }
		}
		installStyles();

		function readActiveHostId() {
			try {
				if (typeof globalThis === 'undefined') return '';
				let value = '';
				try {
					value = String(globalThis.sessionStorage && globalThis.sessionStorage.getItem(STORAGE_HOST_ID) || '');
				} catch (_) { value = ''; }
				if (!HOST_ID_PATTERN.test(value)) {
					try {
						const b = globalThis.__DSHM_BRIDGES__;
						if (b && typeof b.platformActiveHost === 'function') {
							const bridged = String(b.platformActiveHost() || '');
							if (HOST_ID_PATTERN.test(bridged)) value = bridged;
						}
					} catch (_) { /* 桥不可用按本机处理 */ }
				}
				return HOST_ID_PATTERN.test(value) ? value : '';
			} catch (_) { return ''; }
		}
		function readActiveHostName() {
			try {
				if (typeof globalThis === 'undefined') return '';
				let value = '';
				try {
					value = String(globalThis.sessionStorage && globalThis.sessionStorage.getItem(STORAGE_HOST_NAME) || '');
				} catch (_) { value = ''; }
				if (!value) {
					try {
						const b = globalThis.__DSHM_BRIDGES__;
						if (b && typeof b.platformActiveHostName === 'function') {
							value = String(b.platformActiveHostName() || '');
						}
					} catch (_) { /* 忽略 */ }
				}
				return value.slice(0, 80);
			} catch (_) { return ''; }
		}
		function writeActiveHost(id, name) {
			try {
				if (typeof globalThis !== 'undefined' && globalThis.sessionStorage) {
					if (typeof id === 'string' && HOST_ID_PATTERN.test(id)) {
						globalThis.sessionStorage.setItem(STORAGE_HOST_ID, id);
						globalThis.sessionStorage.setItem(STORAGE_HOST_NAME, String(name || '').slice(0, 80));
					} else {
						globalThis.sessionStorage.removeItem(STORAGE_HOST_ID);
						globalThis.sessionStorage.removeItem(STORAGE_HOST_NAME);
					}
				}
			} catch (_) { /* 存储失败时仍继续 reload，由启动垫片回退本机 */ }
			try {
				const b = globalThis.__DSHM_BRIDGES__;
				if (b && typeof b.platformSetActiveHost === 'function') {
					const cleanId = typeof id === 'string' && HOST_ID_PATTERN.test(id) ? id : '';
					b.platformSetActiveHost(cleanId, String(name || '').slice(0, 80));
				}
			} catch (_) { /* 原生壳未接桥时忽略 */ }
		}
		function clearActiveHost() { writeActiveHost('', ''); }
		function reloadPage() {
			try { if (globalThis.location && typeof globalThis.location.reload === 'function') globalThis.location.reload(); } catch (_) {}
		}
		function isSafeSessionId(value) {
			return typeof value === 'string' && value.length > 0 && value.length <= 256
				&& !/[\u0000-\u001f\u007f]/.test(value);
		}
		function writePendingSession(hostId, sessionId) {
			try {
				if (typeof globalThis === 'undefined' || !globalThis.sessionStorage) return;
				if (!isSafeSessionId(sessionId)) return;
				const cleanHostId = typeof hostId === 'string' && HOST_ID_PATTERN.test(hostId) ? hostId : '';
				globalThis.sessionStorage.setItem(STORAGE_PENDING_SESSION,
					JSON.stringify({ hostId: cleanHostId, sessionId: sessionId }));
			} catch (_) { /* 存储失败时只切换主机，不自动打开会话 */ }
		}
		function readPendingSession() {
			try {
				if (typeof globalThis === 'undefined' || !globalThis.sessionStorage) return null;
				const raw = globalThis.sessionStorage.getItem(STORAGE_PENDING_SESSION);
				if (!raw) return null;
				const value = JSON.parse(raw);
				if (!value || typeof value !== 'object' || !isSafeSessionId(value.sessionId)) return null;
				const hostId = typeof value.hostId === 'string' && HOST_ID_PATTERN.test(value.hostId) ? value.hostId : '';
				return { hostId: hostId, sessionId: value.sessionId };
			} catch (_) { return null; }
		}
		function clearPendingSession() {
			try {
				if (typeof globalThis === 'undefined' || !globalThis.sessionStorage) return;
				globalThis.sessionStorage.removeItem(STORAGE_PENDING_SESSION);
			} catch (_) { /* 忽略 */ }
		}
		function errorText(error) {
			return error && error.message ? String(error.message) : String(error);
		}
		async function apiGet(path) {
			const response = await fetch(path, { cache: 'no-store' });
			let json = null;
			try { json = await response.json(); } catch (_) { json = null; }
			if (!response.ok) throw new Error('请求失败（HTTP ' + response.status + '）');
			return json && typeof json === 'object' ? json : { ok: false, error: '远端返回无效' };
		}
		async function apiPost(path, body) {
			const response = await fetch(path, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body || {}),
			});
			let json = null;
			try { json = await response.json(); } catch (_) { json = null; }
			if (!response.ok) throw new Error('请求失败（HTTP ' + response.status + '）');
			return json && typeof json === 'object' ? json : { ok: false, error: '远端返回无效' };
		}

		function statusClass(status) {
			if (status === 'online') return 'dshm-hostx-dot dshm-hostx-dotOnline';
			if (status === 'reauth' || status === 'incompatible') return 'dshm-hostx-dot dshm-hostx-dotWarn';
			return 'dshm-hostx-dot';
		}
		function statusText(status) {
			if (status === 'online') return '在线';
			if (status === 'reauth') return '需要重新配对';
			if (status === 'incompatible') return '版本不兼容';
			if (status === 'offline') return '离线';
			return '未连接';
		}

		function ChevronIcon() {
			return React.createElement('svg', {
				className: 'dshm-hostx-chev', viewBox: '0 0 10 10', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
			}, React.createElement('path', { d: 'M2 3.5 5 6.5 8 3.5' }));
		}
		function DeviceIcon() {
			return React.createElement('svg', {
				width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
				strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
			},
				React.createElement('rect', { x: 3, y: 4, width: 18, height: 12, rx: 2 }),
				React.createElement('path', { d: 'M8 20h8M12 16v4' }));
		}
		function PlusIcon() {
			return React.createElement('svg', {
				width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
				strokeWidth: 1.7, strokeLinecap: 'round', 'aria-hidden': 'true',
			},
				React.createElement('path', { d: 'M12 5v14M5 12h14' }));
		}
		function HostSelector(props) {
			const layout = props && props.layout ? props.layout : null;
			const hostCtx = props && props.hostCtx ? props.hostCtx : null;
			const [hosts, setHosts] = React.useState([]);
			const [activeId, setActiveId] = React.useState(readActiveHostId());
			const [open, setOpen] = React.useState(false);
			const [busy, setBusy] = React.useState('');
			const [note, setNote] = React.useState('');
			const [loaded, setLoaded] = React.useState(false);
			const [placement, setPlacement] = React.useState({ left: 12, top: 72 });
			const rootRef = React.useRef ? React.useRef(null) : { current: null };
			const buttonRef = React.useRef ? React.useRef(null) : { current: null };

			const refreshHosts = async (alive) => {
				try {
					const result = await apiGet('/dshm-hosts/api/list');
					if (alive && alive() && result && result.ok === true && Array.isArray(result.hosts)) {
						setHosts(result.hosts);
						setLoaded(true);
						const stored = readActiveHostId();
						const active = stored ? result.hosts.find((item) => item && item.id === stored) : null;
						if (stored && !active) {
							setNote('当前远端主机已不在列表中，请切回本机或重新添加');
						} else if (active) {
							writeActiveHost(active.id, active.name);
						}
					}
				} catch (_) { /* 列表拉取失败保留上次结果 */ }
			};

			React.useEffect(() => {
				let alive = true;
				const isAlive = () => alive;
				void refreshHosts(isAlive);
				const timer = setInterval(() => { void refreshHosts(isAlive); }, 6000);
				const onFocus = () => { void refreshHosts(isAlive); };
				try { globalThis.addEventListener && globalThis.addEventListener('focus', onFocus); } catch (_) {}
				return () => {
					alive = false;
					clearInterval(timer);
					try { globalThis.removeEventListener && globalThis.removeEventListener('focus', onFocus); } catch (_) {}
				};
			}, []);

			const activeHost = activeId ? hosts.find((item) => item && item.id === activeId) : null;
			const activeLabel = activeId ? (activeHost ? activeHost.name : (readActiveHostName() || '远端 DSH')) : '本机';

			const openMenu = () => {
				if (open) { setOpen(false); return; }
				try {
					const rect = buttonRef.current && buttonRef.current.getBoundingClientRect
						? buttonRef.current.getBoundingClientRect() : null;
					if (rect) {
						const width = 240;
						const maxLeft = Math.max(8, (globalThis.innerWidth || 360) - width - 8);
						const left = Math.max(8, Math.min(rect.left || 8, maxLeft));
						const top = Math.min((rect.bottom || rect.top || 40) + 6, Math.max(8, (globalThis.innerHeight || 600) - 280));
						setPlacement({ left, top });
					}
				} catch (_) { /* 定位失败用默认值 */ }
				setNote('');
				setOpen(true);
				void refreshHosts(() => true);
			};

			const switchTo = async (host) => {
				const targetId = host ? host.id : 'local';
				const label = host ? host.name : '本机';
				setBusy(targetId);
				setNote('');
				try {
					clearPendingSession();
					if (host) {
						const result = await apiPost('/dshm-hosts/api/connect', { hostId: host.id });
						if (!result || result.ok !== true) {
							setNote((result && result.error) || '无法连接远端主机');
							setBusy('');
							return;
						}
						writeActiveHost(host.id, label);
					} else {
						clearActiveHost();
					}
					reloadPage();
				} catch (error) {
					setNote('无法连接远端主机：' + errorText(error));
				} finally {
					setBusy('');
				}
			};

			const openManager = () => {
				setOpen(false);
				try {
					if (globalThis.localStorage) globalThis.localStorage.setItem('dshm-device-section', 'remote');
				} catch (_) { /* 忽略 */ }
				try {
					const liveLayout = hostCtx && hostCtx.layout ? hostCtx.layout : layout;
					if (liveLayout && typeof liveLayout.selectPanel === 'function') {
						liveLayout.selectPanel('dshm-device-control');
						try {
							if (typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function') {
								globalThis.dispatchEvent(new globalThis.CustomEvent('dshm-device-section', { detail: 'remote' }));
							}
						} catch (_) { /* 忽略 */ }
						return;
					}
				} catch (_) { /* 回退提示 */ }
				setNote('请打开「设备与连接 → 远程主机」添加或管理远端主机');
			};

			const trigger = React.createElement('button', {
				type: 'button',
				ref: buttonRef,
				className: 'dshm-hostx-btn',
				'aria-haspopup': 'menu',
				'aria-expanded': open ? 'true' : 'false',
				'aria-label': '当前主机：' + activeLabel,
				title: activeId ? '当前远端主机：' + activeLabel : '当前主机：本机',
				onClick: openMenu,
			},
				activeId ? React.createElement('span', { className: 'dshm-hostx-remoteDot', 'aria-hidden': 'true' }) : DeviceIcon(),
				React.createElement('span', { className: 'dshm-hostx-btnLabel' }, activeLabel),
				ChevronIcon());

			const makeHostRow = (host) => {
				const current = host.id === activeId;
				const main = React.createElement('button', {
					type: 'button', className: 'dshm-hostx-main', disabled: Boolean(busy),
					title: statusText(host.status) + ' · 在「设备与连接 → 远程主机」中管理',
					onClick: () => { void switchTo(host); },
				},
					React.createElement('span', { className: statusClass(host.status), 'aria-hidden': 'true' }),
					React.createElement('span', { className: 'dshm-hostx-name' }, host.name),
					React.createElement('span', { className: 'dshm-hostx-badge' }, host.provider === 'native' ? '原生' : '远端'),
					React.createElement('span', { className: 'dshm-hostx-check', 'aria-hidden': 'true' }, current ? '✓' : ''));
				return React.createElement('div', {
					key: host.id, className: 'dshm-hostx-row' + (current ? ' dshm-hostx-rowActive' : ''), 'data-host-id': host.id,
				}, main);
			};

			const menuChildren = [
				React.createElement('div', { key: 'head', className: 'dshm-hostx-head' },
					React.createElement('span', null, '切换主机'),
					React.createElement('span', null, '本机 / 远端 DSH')),
				React.createElement('div', { key: 'local', className: 'dshm-hostx-row' + (activeId ? '' : ' dshm-hostx-rowActive') },
					React.createElement('button', {
						type: 'button', className: 'dshm-hostx-main', disabled: Boolean(busy),
						onClick: () => { void switchTo(null); },
					},
						React.createElement('span', { className: 'dshm-hostx-dot dshm-hostx-dotOnline', 'aria-hidden': 'true' }),
						React.createElement('span', { className: 'dshm-hostx-name' }, '本机'),
						React.createElement('span', { className: 'dshm-hostx-check', 'aria-hidden': 'true' }, activeId ? '' : '✓'))),
				React.createElement('div', { key: 'sep', className: 'dshm-hostx-sep' }),
			];
			if (hosts.length > 0) {
				for (const host of hosts) menuChildren.push(makeHostRow(host));
			} else if (loaded) {
				menuChildren.push(React.createElement('div', { key: 'empty', className: 'dshm-hostx-muted', style: { padding: '6px 8px' } }, '暂无已配对远端主机'));
			} else {
				menuChildren.push(React.createElement('div', { key: 'loading', className: 'dshm-hostx-muted', style: { padding: '6px 8px' } }, '正在读取主机列表…'));
			}
			if (note) menuChildren.push(React.createElement('div', { key: 'note', className: 'dshm-hostx-note', role: 'status' }, note));
			menuChildren.push(React.createElement('div', { key: 'sep2', className: 'dshm-hostx-sep' }));
			menuChildren.push(React.createElement('div', { key: 'footer', className: 'dshm-hostx-footer' },
				React.createElement('button', { type: 'button', className: 'dshm-hostx-footBtn', onClick: openManager },
					PlusIcon(), React.createElement('span', null, '添加 / 管理远端主机'))));

			const menu = open ? React.createElement('div', {
				className: 'dshm-hostx-menu', role: 'menu', 'data-dshm-host-menu': '1',
				style: { left: placement.left + 'px', top: placement.top + 'px' },
			}, ...menuChildren) : null;

			return React.createElement('div', { ref: rootRef, className: 'dshm-hostx-root', 'data-dshm-host-switch': '1' },
				trigger, menu);
		}

		function mappedDotClass(status) {
			if (status === 'online') return 'dshm-mapHostDot dshm-mapHostDotOn';
			if (status === 'reauth' || status === 'incompatible') return 'dshm-mapHostDot dshm-mapHostDotWarn';
			return 'dshm-mapHostDot';
		}

		function RemoteHostMap() {
			const [state, setState] = React.useState({ loading: true, local: null, hosts: [], error: '' });
			const [collapsed, setCollapsed] = React.useState({});
			const [busyKey, setBusyKey] = React.useState('');
			const [note, setNote] = React.useState('');

			React.useEffect(() => {
				let alive = true;
				let timer = null;
				const refresh = async () => {
					try {
						const result = await apiGet('/dshm-hosts/api/overview');
						if (!alive) return;
						if (result && result.ok === true) {
							setState({
								loading: false,
								local: result.local && typeof result.local === 'object' ? result.local : null,
								hosts: Array.isArray(result.hosts) ? result.hosts : [],
								error: '',
							});
						} else {
							setState((previous) => Object.assign({}, previous, {
								loading: false,
								error: (result && result.error) || '读取主机映射失败',
							}));
						}
					} catch (error) {
						if (alive) {
							setState((previous) => Object.assign({}, previous, {
								loading: false,
								error: errorText(error),
							}));
						}
					} finally {
						if (alive && typeof setTimeout === 'function') timer = setTimeout(() => { void refresh(); }, 8000);
					}
				};
				void refresh();
				const onFocus = () => { if (alive && timer !== null) { try { clearTimeout(timer); } catch (_) {} timer = null; void refresh(); } };
				try { globalThis.addEventListener && globalThis.addEventListener('focus', onFocus); } catch (_) {}
				return () => {
					alive = false;
					if (timer !== null) { try { clearTimeout(timer); } catch (_) {} }
					try { globalThis.removeEventListener && globalThis.removeEventListener('focus', onFocus); } catch (_) {}
				};
			}, []);

			const activeId = readActiveHostId();
			const groups = [];
			if (state.local && activeId) {
				groups.push(Object.assign({}, state.local, {
					id: 'local',
					name: state.local.name || '本机',
					provider: 'local',
					status: 'online',
				}));
			}
			for (const host of state.hosts) {
				if (!host || typeof host.id !== 'string' || host.id.length === 0) continue;
				if (host.id === activeId) continue;
				groups.push(host);
			}
			if (groups.length === 0) return null;

			const switchMapped = async (host, session) => {
				if (busyKey) return;
				const hostId = host.id === 'local' ? '' : host.id;
				const key = (hostId || 'local') + ':' + (session ? session.sessionId : '');
				setBusyKey(key);
				setNote('');
				try {
					if (hostId && host.status !== 'online') {
						const result = await apiPost('/dshm-hosts/api/connect', { hostId });
						if (!result || result.ok !== true) {
							setNote((result && result.error) || '无法连接远端主机');
							return;
						}
					}
					writeActiveHost(hostId, host.name || '');
					if (session) writePendingSession(hostId, session.sessionId);
					reloadPage();
				} catch (error) {
					setNote('切换主机失败：' + errorText(error));
				} finally {
					setBusyKey('');
				}
			};

			const renderSession = (host, session) => {
				const sessionId = session && typeof session.sessionId === 'string' ? session.sessionId : '';
				const key = (host.id || 'local') + ':' + sessionId;
				const title = session && session.blank ? '新会话' : ((session && session.title) || '未命名会话');
				return React.createElement('button', {
					key: key, type: 'button', className: 'dshm-mapSessionBtn',
					title: title, disabled: Boolean(busyKey),
					onClick: () => { void switchMapped(host, session); },
				},
					session && session.running ? React.createElement('span', { className: 'dshm-mapRunDot', 'aria-hidden': 'true' }) : null,
					React.createElement('span', { className: 'dshm-mapSessionTitle' }, title));
			};

			const renderWorkspace = (host, workspace, index) => {
				const workspaceId = workspace && workspace.workspaceId ? workspace.workspaceId : ('ws-' + index);
				const key = (host.id || 'local') + '|' + workspaceId;
				const sessions = workspace && Array.isArray(workspace.sessions) ? workspace.sessions : [];
				const isCollapsed = collapsed[key] === true;
				const toggle = () => setCollapsed((previous) => Object.assign({}, previous, { [key]: !previous[key] }));
				return React.createElement('div', { key: key, className: 'dshm-mapWs' },
					React.createElement('button', {
						type: 'button', className: 'dshm-mapWsBtn', 'aria-expanded': !isCollapsed,
						title: (workspace && workspace.path) || (workspace && workspace.title) || '工作区',
						onClick: toggle,
					},
						React.createElement('span', { className: 'dshm-mapWsCaret', 'aria-hidden': 'true' }, isCollapsed ? '▸' : '▾'),
						React.createElement('span', { className: 'dshm-mapWsTitle' }, (workspace && workspace.title) || '工作区'),
						React.createElement('span', { className: 'dshm-mapCount' }, String(sessions.length))),
					!isCollapsed && sessions.length > 0
						? React.createElement('div', { className: 'dshm-mapSessions' }, ...sessions.map((session) => renderSession(host, session)))
						: null,
					!isCollapsed && sessions.length === 0
						? React.createElement('div', { className: 'dshm-mapEmpty' }, '暂无会话')
						: null);
			};

			const renderHost = (host) => {
				const hostKey = host.id || 'local';
				const workspaces = Array.isArray(host.workspaces) ? host.workspaces.slice() : [];
				if (Array.isArray(host.ungroupedSessions) && host.ungroupedSessions.length > 0) {
					workspaces.push({ workspaceId: '__ungrouped__', title: '未分组', path: '', sessions: host.ungroupedSessions });
				}
				const badge = host.provider === 'local' ? '' : (host.provider === 'native' ? '原生' : '远端');
				const children = [
					React.createElement('div', { key: 'head', className: 'dshm-mapHostHead' },
						React.createElement('span', { className: mappedDotClass(host.status), 'aria-hidden': 'true' }),
						React.createElement('span', { className: 'dshm-mapHostName', title: host.name || hostKey }, host.name || hostKey),
						badge ? React.createElement('span', { className: 'dshm-mapHostBadge' }, badge) : null),
				];
				if (host.error) {
					children.push(React.createElement('div', { key: 'error', className: 'dshm-mapError' }, String(host.error)));
				} else {
					workspaces.forEach((workspace, index) => {
						children.push(renderWorkspace(host, workspace, index));
					});
				}
				return React.createElement('div', {
					key: hostKey, className: 'dshm-mapHost', 'data-mapped-host': hostKey,
				}, ...children);
			};

			return React.createElement('div', {
				className: 'dshm-mapRoot', 'data-dshm-host-map': '1', 'aria-label': '其它主机工作区与会话',
			},
				React.createElement('div', { className: 'dshm-mapSection' }, '其它主机'),
				note ? React.createElement('div', { className: 'dshm-mapError', role: 'status' }, note) : null,
				...groups.map(renderHost));
		}

		function openPendingSession(ctx) {
			const pending = readPendingSession();
			if (!pending) return null;
			const activeId = readActiveHostId();
			if (pending.hostId !== activeId) { clearPendingSession(); return null; }
			let tries = 0;
			let finished = false;
			let timer = null;
			const finish = () => {
				finished = true;
				if (timer !== null) { try { clearInterval(timer); } catch (_) {} timer = null; }
				clearPendingSession();
			};
			const clickRow = () => {
				try {
					if (typeof document === 'undefined' || !document.querySelector) return false;
					const rows = document.querySelectorAll('[data-row-key]');
					for (const row of rows) {
						if (row && typeof row.getAttribute === 'function'
							&& row.getAttribute('data-row-key') === 'session:' + pending.sessionId) {
							row.click();
							return true;
						}
					}
				} catch (_) { /* 忽略 */ }
				return false;
			};
			const attempt = () => {
				if (finished) return;
				tries += 1;
				let uiWorkspace = null;
				let sessions = null;
				try { uiWorkspace = ctx && typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null; } catch (_) {}
				try { sessions = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null; } catch (_) {}
				let hasSession = false;
				try {
					const snapshot = sessions && sessions.list && typeof sessions.list.getSnapshot === 'function'
						? sessions.list.getSnapshot() : null;
					if (snapshot && snapshot.byId && snapshot.byId[pending.sessionId]) hasSession = true;
					if (!hasSession && snapshot && Array.isArray(snapshot.ids) && snapshot.ids.includes(pending.sessionId)) hasSession = true;
				} catch (_) { hasSession = false; }
				if (uiWorkspace && typeof uiWorkspace.openSession === 'function' && hasSession) {
					try {
						uiWorkspace.openSession(pending.sessionId);
						finish();
						return;
					} catch (_) { /* 继续重试 */ }
				}
				if (tries >= 8 && clickRow()) { finish(); return; }
				if (tries >= 100) finish();
			};
			attempt();
			if (!finished && typeof setInterval === 'function') {
				timer = setInterval(attempt, 250);
				try { timer.unref && timer.unref(); } catch (_) {}
			}
			return () => { if (timer !== null) { try { clearInterval(timer); } catch (_) {} timer = null; } };
		}

		function syncHostBanner() {
			try {
				if (typeof document === 'undefined' || !document.body) return;
				const activeId = readActiveHostId();
				let banner = document.getElementById(BANNER_ID);
				if (!activeId) {
					if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
					return;
				}
				const text = '远端 DSH · ' + (readActiveHostName() || '已连接主机');
				if (!banner) {
					banner = document.createElement('div');
					banner.id = BANNER_ID;
					banner.className = 'dshm-hostx-banner';
					banner.setAttribute('role', 'status');
					const label = document.createElement('span');
					label.className = 'dshm-hostx-bannerText';
					const back = document.createElement('button');
					back.type = 'button';
					back.className = 'dshm-hostx-bannerAction';
					back.textContent = '切回本机';
					back.addEventListener('click', () => { clearActiveHost(); reloadPage(); });
					banner.appendChild(label);
					banner.appendChild(back);
					banner.__dshmLabel = label;
				}
				const labelNode = banner.__dshmLabel || banner.firstChild;
				if (labelNode && labelNode.textContent !== text) labelNode.textContent = text;
				const sidebar = document.querySelector('.dshm-sbcol');
				if (sidebar) {
					banner.style.position = '';
					banner.style.top = '';
					banner.style.left = '';
					banner.style.zIndex = '';
					if (banner.parentNode !== sidebar) {
						const anchor = sidebar.querySelector('[class*="scrollRegion"]')
							|| sidebar.children[2] || null;
						if (anchor && anchor.parentNode === sidebar) sidebar.insertBefore(banner, anchor);
						else sidebar.appendChild(banner);
					}
				} else if (banner.parentNode !== document.body) {
					banner.style.position = 'fixed';
					banner.style.top = '10px';
					banner.style.left = '10px';
					banner.style.zIndex = '10040';
					document.body.appendChild(banner);
				}
			} catch (_) { /* 横幅失败不影响切换 */ }
		}

		function apply(ctx) {
			const layout = ctx && ctx.layout ? ctx.layout : null;
			const registerSlot = (name, id, order) => {
				const register = () => ctx.slots.register({ name, id, order },
					() => React.createElement(HostSelector, { layout, hostCtx: ctx }));
				if (ctx && typeof ctx.effect === 'function') {
					ctx.effect(() => ctx.slots.inject(name, register), PKG + ': ' + id);
				} else {
					ctx.slots.inject(name, register);
				}
			};
			registerSlot('conversation.input.left', 'dshm-host-switch-input', 5);
			const registerMap = () => {
				const register = () => ctx.slots.register({ name: 'sidebar.workspaces.remoteHosts', id: 'dshm-host-switch-map', order: 10 },
					() => React.createElement(RemoteHostMap, null));
				if (ctx && typeof ctx.effect === 'function') {
					ctx.effect(() => ctx.slots.inject('sidebar.workspaces.remoteHosts', register), PKG + ': host map');
				} else {
					ctx.slots.inject('sidebar.workspaces.remoteHosts', register);
				}
			};
			registerMap();
			const startPendingOpen = () => openPendingSession(ctx);
			if (ctx && typeof ctx.effect === 'function') {
				ctx.effect(() => startPendingOpen(), PKG + ': pending session');
			} else {
				startPendingOpen();
			}
			const startBanner = () => {
				syncHostBanner();
				const timer = setInterval(syncHostBanner, 800);
				try { timer.unref && timer.unref(); } catch (_) {}
				return () => clearInterval(timer);
			};
			if (ctx && typeof ctx.effect === 'function') {
				ctx.effect(() => startBanner(), PKG + ': host banner');
			} else if (typeof setInterval === 'function') {
				startBanner();
			}
		}

		const inject = ['slots', 'layout'];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
