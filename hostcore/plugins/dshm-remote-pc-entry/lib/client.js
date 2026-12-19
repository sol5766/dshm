window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-remote-pc-entry",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

		const PKG = '@deepseek-ai/dshm-remote-pc-entry';
		const CONTROL_ID = 'dshm-device-control';
		const REQUEST_TIMEOUT_MS = 10000;
		const jsx = React.createElement;
		/*
		 * 开源方案（ds-harness-remote）风险告知——用户裁决 2026-12-09（恢复开源/原生双档）。
		 * 五条为硬文案；扫码配对链路为自研（免登录），远程会话连接仍在自研中。
		 */
		const OSS_RISK_NOTICE = [
			'开源协议栈 ds-harness-remote 为第三方 MIT 项目，非本应用代码，其缺陷、漏洞与演进由上游项目与使用者自行承担。',
			'跨网连接需要你自行部署的第三方服务器（会合点）：本应用本地及云端均不设置、不运营任何服务器。',
			'连接信令与可能的中继/TURN 转发经过该服务器；路径暴露程度与可用性取决于你选择的服务器。',
			'同意后为双向开放：本设备可远程其他设备，其他设备也可远程本设备。',
			'因使用开源方案造成的任何损失与本应用无关。',
		];
		const OSS_DISCLAIMER = '本地及云端均不设置服务器；因开源方案造成的损失与本应用无关。';

		/*
		 * ── 鸿蒙（HarmonyOS）设计口径 ─────────────────────────────────────────
		 * 面板按鸿蒙设置页的视觉与交互重写：浅灰底 + 白色卡片 + 16vp 圆角，
		 * 行高 56、左侧 16 内边距、标题 16 号字、副标题 12 号字（次级文字 60% 黑），
		 * 开关用系统样式（36×20 轨道、16 圆形滑块、开启 #0A59F7），按钮为胶囊形。
		 * 只保留「设置项 + 开关/按钮」两类元素，去掉此前自绘的高对比描边与长文案。
		 */
		const HS_THEME_STYLE_ID = 'dshm-hs-theme-tokens';
		const HS_THEME_CSS = `
:root {
  --dshm-hs-brand: #0A59F7;
  --dshm-hs-danger: #E84026;
  --dshm-hs-success: #64BB5C;
  --dshm-hs-bg: #F1F3F5;
  --dshm-hs-card: #FFFFFF;
  --dshm-hs-text: #182431;
  --dshm-hs-sub: rgba(0,0,0,0.6);
  --dshm-hs-hint: rgba(0,0,0,0.4);
  --dshm-hs-divider: rgba(0,0,0,0.05);
  --dshm-hs-fill: rgba(0,0,0,0.03);
  --dshm-hs-on-brand: #FFFFFF;
  --dshm-hs-switch-off: rgba(0,0,0,0.15);
  --dshm-hs-knob: #FFFFFF;
  --dshm-hs-knob-shadow: 0 1px 2px rgba(0,0,0,0.18);
  --dshm-hs-overlay: rgba(0,0,0,0.45);
  --dshm-hs-tab-active: #FFFFFF;
  --dshm-hs-tab-shadow: 0 1px 3px rgba(0,0,0,0.08);
  --dshm-hs-swatch-outline: rgba(0,0,0,0.18);
  --dshm-hs-color-scheme: light;
}
html[data-dshm-hs-theme="dark"] {
  --dshm-hs-brand: #6BAEFF;
  --dshm-hs-danger: #FF7A6E;
  --dshm-hs-success: #74D66F;
  --dshm-hs-bg: #101419;
  --dshm-hs-card: #1B222B;
  --dshm-hs-text: #EDF3FA;
  --dshm-hs-sub: rgba(255,255,255,0.68);
  --dshm-hs-hint: rgba(255,255,255,0.48);
  --dshm-hs-divider: rgba(255,255,255,0.10);
  --dshm-hs-fill: rgba(255,255,255,0.07);
  --dshm-hs-on-brand: #06111D;
  --dshm-hs-switch-off: rgba(255,255,255,0.24);
  --dshm-hs-knob: #F7FAFD;
  --dshm-hs-knob-shadow: 0 1px 2px rgba(0,0,0,0.45);
  --dshm-hs-overlay: rgba(0,0,0,0.62);
  --dshm-hs-tab-active: rgba(255,255,255,0.14);
  --dshm-hs-tab-shadow: 0 1px 3px rgba(0,0,0,0.4);
  --dshm-hs-swatch-outline: rgba(255,255,255,0.28);
  --dshm-hs-color-scheme: dark;
}`;

		function installHarmonyTheme() {
			try {
				if (typeof document === 'undefined' || !document.documentElement) return;
				if (!document.getElementById(HS_THEME_STYLE_ID)) {
					const style = document.createElement('style');
					style.id = HS_THEME_STYLE_ID;
					style.textContent = HS_THEME_CSS;
					(document.head || document.documentElement).appendChild(style);
				}
				const root = document.documentElement;
				const resolve = () => {
					let scheme = '';
					try {
						scheme = String(getComputedStyle(root).colorScheme || '').toLowerCase();
					} catch (_) { scheme = ''; }
					if (scheme.indexOf('dark') >= 0) return 'dark';
					if (scheme.indexOf('light') >= 0) return 'light';
					try {
						if (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
							&& window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
					} catch (_) { /* */ }
					if (root.getAttribute('data-ds-dark-theme') === 'true'
						|| (root.classList && root.classList.contains('dark'))
						|| (document.body && document.body.classList && document.body.classList.contains('dark'))) return 'dark';
					return 'light';
				};
				let last = '';
				const apply = () => {
					const mode = resolve();
					if (mode === last) return;
					last = mode;
					root.setAttribute('data-dshm-hs-theme', mode);
				};
				try {
					const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
						? window.matchMedia('(prefers-color-scheme: dark)') : null;
					if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', apply);
					else if (mq && typeof mq.addListener === 'function') mq.addListener(apply);
				} catch (_) { /* */ }
				try {
					new MutationObserver(apply).observe(root, {
						attributes: true, attributeFilter: ['style', 'class', 'data-ds-dark-theme']
					});
				} catch (_) { /* */ }
				apply();
				setTimeout(apply, 60);
				setTimeout(apply, 1200);
			} catch (_) { /* */ }
		}
		installHarmonyTheme();

		const HS = {
			brand: 'var(--dshm-hs-brand, #0A59F7)',
			danger: 'var(--dshm-hs-danger, #E84026)',
			success: 'var(--dshm-hs-success, #64BB5C)',
			bg: 'var(--dshm-hs-bg, #F1F3F5)',
			card: 'var(--dshm-hs-card, #FFFFFF)',
			text: 'var(--dshm-hs-text, #182431)',
			sub: 'var(--dshm-hs-sub, rgba(0,0,0,0.6))',
			hint: 'var(--dshm-hs-hint, rgba(0,0,0,0.4))',
			divider: 'var(--dshm-hs-divider, rgba(0,0,0,0.05))',
			fill: 'var(--dshm-hs-fill, rgba(0,0,0,0.03))',
			onBrand: 'var(--dshm-hs-on-brand, #FFFFFF)',
			switchOff: 'var(--dshm-hs-switch-off, rgba(0,0,0,0.15))',
			knob: 'var(--dshm-hs-knob, #FFFFFF)',
			knobShadow: 'var(--dshm-hs-knob-shadow, 0 1px 2px rgba(0,0,0,0.18))',
			overlay: 'var(--dshm-hs-overlay, rgba(0,0,0,0.45))',
			tabActive: 'var(--dshm-hs-tab-active, #FFFFFF)',
			tabShadow: 'var(--dshm-hs-tab-shadow, 0 1px 3px rgba(0,0,0,0.08))',
			swatchOutline: 'var(--dshm-hs-swatch-outline, rgba(0,0,0,0.18))',
			colorScheme: 'var(--dshm-hs-color-scheme, light)',
			radius: 16,
		};

		/** 鸿蒙开关：36×20 轨道 + 16 圆滑块；关闭态灰轨，开启态品牌蓝。 */
		function HSwitch(props) {
			const on = props && props.on === true;
			const disabled = props && props.disabled === true;
			return jsx('span', {
				'aria-hidden': 'true',
				style: {
					width: 36, height: 20, borderRadius: 10, flex: 'none', position: 'relative',
					display: 'inline-block',
					background: on ? HS.brand : HS.switchOff,
					opacity: disabled ? 0.4 : 1,
					transition: 'background 120ms linear',
				},
			}, jsx('span', {
				style: {
					position: 'absolute', top: 2, left: on ? 18 : 2, width: 16, height: 16,
					borderRadius: 8, background: HS.knob,
					boxShadow: HS.knobShadow,
					transition: 'left 120ms linear',
				},
			}));
		}

		/** 设置行：左标题/说明，右开关或自定义尾元素；行间分割线内缩 16。 */
		function HRow(props) {
			const disabled = props && props.disabled === true;
			const clickable = typeof (props && props.onClick) === 'function' && !disabled;
			const body = [
				jsx('span', { key: 'text', style: { flex: 1, minWidth: 0, padding: '12px 0' } },
					jsx('span', { style: { display: 'block', fontSize: 16, lineHeight: '22px', color: HS.text } }, props.title),
					props.desc ? jsx('span', {
						style: { display: 'block', marginTop: 2, fontSize: 12, lineHeight: '16px', color: HS.sub },
					}, props.desc) : null),
				props.trailing === undefined ? null : jsx('span', {
					key: 'tail', style: { flex: 'none', marginLeft: 12, display: 'flex', alignItems: 'center' },
				}, props.trailing),
			];
			const common = {
				style: {
					display: 'flex', width: '100%', alignItems: 'center', gap: 0,
					border: 0, background: 'transparent', textAlign: 'left',
					padding: '0 16px', boxSizing: 'border-box',
					cursor: clickable ? 'pointer' : 'default',
					opacity: disabled ? 0.4 : 1,
				},
			};
			if (clickable && typeof props.checked === 'boolean') {
				common.role = 'switch';
				common['aria-checked'] = props.checked;
			}
			return clickable
				? jsx('button', Object.assign({ type: 'button', onClick: props.onClick }, common), body)
				: jsx('div', common, body);
		}

		/** 卡片分组：可选分组标题；最后一行不带分割线。 */
		function HCard(props) {
			const children = (Array.isArray(props.children) ? props.children : [props.children]).filter(Boolean);
			const rows = children.map((child, index) => jsx('div', {
				key: index,
				style: index === 0 ? undefined : { borderTop: '0.5px solid ' + HS.divider },
			}, child));
			return jsx('div', { style: { marginTop: 12 } },
				props.title ? jsx('div', {
					style: { padding: '0 16px 6px', fontSize: 14, lineHeight: '19px', color: HS.hint },
				}, props.title) : null,
				jsx('div', {
					style: { background: HS.card, borderRadius: HS.radius, overflow: 'hidden' },
				}, rows));
		}

		/** 胶囊按钮：主按钮品牌蓝实心，次按钮浅灰底。 */
		function HButton(props, child) {
			const primary = props.variant !== 'secondary';
			const disabled = props.disabled === true;
			return jsx('button', {
				type: 'button', disabled: disabled, onClick: props.onClick,
				style: {
					width: props.block ? '100%' : 'auto',
					height: 40, padding: '0 20px', border: 0, borderRadius: 20,
					background: primary ? HS.brand : HS.fill,
					color: primary ? HS.onBrand : HS.brand,
					fontSize: 16, fontWeight: 500, cursor: disabled ? 'default' : 'pointer',
					opacity: disabled ? 0.4 : 1, whiteSpace: 'nowrap',
				},
			}, child === undefined ? props.children : child);
		}

		/** 单行输入：鸿蒙设置里的圆角填充框。 */
		function HField(props) {
			return jsx('input', {
				type: props.type || 'text',
				value: props.value,
				placeholder: props.placeholder,
				inputMode: props.inputMode,
				autoComplete: 'off',
				'aria-label': props.ariaLabel,
				onChange: props.onChange,
				onBlur: props.onBlur,
				style: {
					width: '100%', height: 44, boxSizing: 'border-box', margin: 0,
					padding: '0 12px', border: 0, borderRadius: 12,
					background: HS.fill, color: HS.text, fontSize: 16, outline: 'none',
				},
			});
		}

		function validPort(value) {
			return Number.isInteger(value) && value >= 1 && value <= 65535;
		}

		/*
		 * 安全取适配层（`__DSHM_COMPAT__`，由壳在文档开始时注入）。
		 *
		 * 【为什么每次现取】注入与插件脚本的加载时机不保证同序；浏览器里开更没有这个全局。
		 * 能力名、壳归属与降级口径只在适配层维护，插件不再自己探原始桥对象。
		 */
		function compatLayer() {
			try {
				const layer = globalThis.__DSHM_COMPAT__;
				return layer !== undefined && layer !== null && typeof layer.call === 'function' ? layer : null;
			} catch (_) { return null; }
		}

		function apply(ctx) {
			let settingsWrite = Promise.resolve();
			let officeFile = null;
			let updateOffice;
			const selectOffice = (file) => {
				officeFile = file;
				updateOffice?.(file);
			};
			const reportCloseFailure = (detail) => {
				try {
					if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
						console.error('[' + PKG + '] 关闭面板后未能返回原会话：' + detail);
					}
				} catch (_) { /* 上报本身失败时不再抛出 */ }
			};
			const returnToConversation = () => {
				try {
					const layout = ctx.layout;
					if (layout !== null && typeof layout === 'object' && typeof layout.selectPanel === 'function') {
						layout.selectPanel(null);
						return;
					}
					reportCloseFailure('ctx.layout.selectPanel 不可用');
				} catch (error) {
					reportCloseFailure(String(error && error.message ? error.message : error));
				}
			};

			/**
			 * PC / 2in1 的「设备与连接 → 本机控制」：新原生 CUA。
			 *
			 * 电脑控制入口只在「设备与连接」保留这一处；「鸿蒙特性设置」不再重复放卡。
			 * 宿主接口：
			 *   GET  /dshm-computer-control/status
			 *   POST /dshm-computer-control/settings
			 * 两项系统权限都只能在系统设置里手动开启，所以这里把它们拆成两行，
			 * 点「去开启」只跳对应权限页（辅助操作 = openPermissionOnSetting，
			 * 截屏 = 应用信息页）。
			 */
			function CuaDeviceCard() {
				const [cua, setCua] = React.useState(null);
				const [busy, setBusy] = React.useState(false);
				const [note, setNote] = React.useState('');
				React.useEffect(() => {
					let active = true;
					const tick = async () => {
						try {
							const response = await fetch('/dshm-computer-control/status', { cache: 'no-store' });
							if (!response.ok) return;
							const result = await response.json();
							if (active && result && result.ok === true) setCua(result);
						} catch (_) { /* 宿主未就绪：保持上次展示 */ }
					};
					void tick();
					const timer = setInterval(() => { void tick(); }, 3000);
					return () => { active = false; clearInterval(timer); };
				}, []);
				const post = async (body, fallbackNote) => {
					if (busy) return;
					setBusy(true);
					setNote('');
					try {
						const response = await fetch('/dshm-computer-control/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || typeof result !== 'object') {
							throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						}
						if (typeof result.supported === 'boolean') setCua(result);
						if (result.ok === false) setNote(String(result.message || result.error || '电脑控制设置未保存'));
						else setNote(String(result.message || fallbackNote || '电脑控制设置已保存'));
					} catch (error) {
						setNote('电脑控制设置失败：' + String(error && error.message ? error.message : error));
					} finally {
						setBusy(false);
					}
				};
				const granted = (kind) => !!(cua && cua.permissions && cua.permissions[kind] === true);
				const permissionRow = (kind, title, desc) => HRow({
					title,
					desc,
					trailing: jsx('span', {
						style: { fontSize: 14, color: granted(kind) ? HS.success : HS.brand, whiteSpace: 'nowrap' },
					}, granted(kind) ? '已开启' : '去开启'),
					onClick: () => {
						void post({ action: 'open-permission', permission: kind === 'controlDevice' ? 'control' : 'screen' },
							kind === 'controlDevice' ? '已打开「辅助操作」系统设置页' : '已打开「截屏」系统设置页');
					},
				});
				const enabled = !!(cua && cua.enabled === true);
				const supported = !!cua && cua.supported === true;
				return HCard({
					title: '本机电脑控制（CUA）',
					children: [
						jsx('div', { style: { padding: '4px 16px 10px', fontSize: 12, lineHeight: '18px', color: HS.sub } },
							(supported
								? '由 AI 截屏观察并按坐标点击/输入；仅 2in1/PC 形态安装的 entry 包可用。默认关闭，两项系统权限缺一不可。'
								: '当前安装包或运行形态不支持本机电脑控制：仅 2in1/PC 形态安装的 entry 包可用，平板/手机安装包不注册 computer_* 工具。')
							+ (cua && cua.toolsRegistered === false && supported ? '（computer_* 工具未注册：请重启应用并新建会话）' : '')),
						...(supported ? [
							permissionRow('controlDevice', '辅助操作', '允许 AI 注入鼠标与键盘；需在系统设置手动开启'),
							permissionRow('screenCapture', '截屏', '允许 AI 读取当前屏幕画面；需在系统设置开启'),
						] : []),
						HRow({
							title: '启用电脑控制',
							desc: '打开后 Agent 才能调用 computer_* 工具操作本机',
							trailing: HSwitch({ on: enabled, disabled: busy || !supported }),
							disabled: busy || !supported,
							onClick: () => {
								// 缺权限时点开关直接跳到缺的那一项，而不是只回一条错误。
								const permissions = cua && cua.permissions ? cua.permissions : null;
								if (!enabled && permissions && (!permissions.controlDevice || !permissions.screenCapture)) {
									const kind = permissions.controlDevice ? 'screen' : 'control';
									void post({ action: 'open-permission', permission: kind },
										kind === 'control' ? '已打开「辅助操作」系统设置页' : '已打开「截屏」系统设置页');
									return;
								}
								void post({ enabled: !enabled });
							},
						}),
						note.length > 0 ? jsx('div', {
							style: { padding: '0 16px 12px', fontSize: 12, lineHeight: '16px', color: HS.sub, whiteSpace: 'pre-line' },
						}, note) : null,
					],
				});
			}

			function ControlPanel() {
				const [file, setFile] = React.useState(officeFile);
				const [fileMessage, setFileMessage] = React.useState('');
				const [officeJob, setOfficeJob] = React.useState(null);
				const [officeText, setOfficeText] = React.useState('');
				const [officeBusy, setOfficeBusy] = React.useState(false);
				const [officeConsentFile, setOfficeConsentFile] = React.useState(null);
				const officeBusyRef = React.useRef(false);
				const officeRevision = React.useRef(0);
				const [phase, setPhase] = React.useState('checking');
				React.useEffect(() => {
					updateOffice = setFile;
					setFile(officeFile);
					return () => { if (updateOffice === setFile) updateOffice = undefined; };
				}, []);
				React.useEffect(() => { setFileMessage(''); }, [file]);
				const officeAction = async (action, path) => {
					if (action !== 'status' && officeBusyRef.current) return;
					if (action !== 'status') {
						officeBusyRef.current = true;
						officeRevision.current += 1;
						setOfficeBusy(true);
					}
					const revision = officeRevision.current;
					try {
						const body = { action };
						if (action === 'start') body.path = path;
						const response = await fetch('/dshm-remote/api/office', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || !result.ok) {
							if (action !== 'status' || revision === officeRevision.current) {
								setOfficeText(String((result && result.error) || ('HTTP ' + response.status)));
							}
							return;
						}
						if (action === 'status' && revision !== officeRevision.current) return;
						setOfficeJob(result.job || null);
						setOfficeText('');
					} catch (error) {
						if (action !== 'status' || revision === officeRevision.current) {
							setOfficeText(String(error && error.message ? error.message : error));
						}
					} finally {
						if (action !== 'status') { officeRevision.current += 1; officeBusyRef.current = false; setOfficeBusy(false); }
					}
				};
				React.useEffect(() => {
					if (!mobile(readForm())) return;
					let active = true;
					let timer = 0;
					const refreshOffice = async () => {
						await officeAction('status');
						if (active) timer = setTimeout(refreshOffice, 3000);
					};
					void refreshOffice();
					return () => { active = false; clearTimeout(timer); };
				}, []);
				const readPref = (key, fallback) => { try { const v = globalThis.localStorage && globalThis.localStorage.getItem(key); return typeof v === 'string' && v.length > 0 ? v : fallback; } catch (_) { return fallback; } };
				const writePref = (key, value) => { try { if (globalThis.localStorage) globalThis.localStorage.setItem(key, String(value)); } catch (_) {} };
				const [consent, setConsent] = React.useState(false);
				const [portText, setPortText] = React.useState('');
				const [authText, setAuthText] = React.useState('');
				const [authBusy, setAuthBusy] = React.useState(false);
				const [remoteUri, setRemoteUri] = React.useState('');
				const [remoteToken, setRemoteToken] = React.useState('');
				const [remoteBusy, setRemoteBusy] = React.useState(false);
				const [remoteText, setRemoteText] = React.useState('');
				const [remoteUrl, setRemoteUrl] = React.useState('');
				const [scanning, setScanning] = React.useState(false);
				const [includeToken, setIncludeToken] = React.useState(() => readPref('dshm-device-include-token', '0') === '1');
				const [publicMode, setPublicMode] = React.useState(() => readPref('dshm-device-public-mode', '0') === '1');
				const [publicHost, setPublicHost] = React.useState(() => readPref('dshm-device-public-host', ''));
				const [publicPort, setPublicPort] = React.useState('8798');
				const [certPath, setCertPath] = React.useState(() => readPref('dshm-device-cert', ''));
				const [keyPath, setKeyPath] = React.useState(() => readPref('dshm-device-key', ''));
				const hostRevision = React.useRef(0);
				const hostChanging = React.useRef(false);
				const [hostInfo, setHostInfo] = React.useState(null);
				const [hostBusy, setHostBusy] = React.useState(false);
				const [hostText, setHostText] = React.useState('');
				const [autoReconnect, setAutoReconnect] = React.useState(false);
				const [history, setHistory] = React.useState([]);
				const [activePlan, setActivePlan] = React.useState(() => readPref('dshm-device-plan', 'native') === 'oss' ? 'oss' : 'native');
				const [ossConsent, setOssConsent] = React.useState(false);
				const [ossModalOpen, setOssModalOpen] = React.useState(false);
				const [ossBusy, setOssBusy] = React.useState(false);
				const [ossText, setOssText] = React.useState('');
				const [ossQrText, setOssQrText] = React.useState('');
				const [ossVerificationCode, setOssVerificationCode] = React.useState('');
				const [ossState, setOssState] = React.useState('idle');
				const [ossStack, setOssStack] = React.useState(null);
				const [ossClientReady, setOssClientReady] = React.useState(false);
				const [ossHostBound, setOssHostBound] = React.useState(false);
				const [ossHostOnline, setOssHostOnline] = React.useState(null);
				const editedPort = React.useRef(false);
				const editedPublicPort = React.useRef(false);
				const draft = React.useRef({});
				const [authenticated, setAuthenticated] = React.useState(false);
				const refreshTimer = React.useRef(0);
				React.useEffect(() => { writePref('dshm-device-plan', activePlan); }, [activePlan]);
				React.useEffect(() => { writePref('dshm-device-public-mode', publicMode ? '1' : '0'); }, [publicMode]);
				React.useEffect(() => { writePref('dshm-device-public-host', publicHost); }, [publicHost]);
				React.useEffect(() => { writePref('dshm-device-cert', certPath); }, [certPath]);
				React.useEffect(() => { writePref('dshm-device-key', keyPath); }, [keyPath]);
				React.useEffect(() => { writePref('dshm-device-include-token', includeToken ? '1' : '0'); }, [includeToken]);
				const writeSettings = async (settings) => {
					/* PC 的 HDC 本机通道已停用：不再向 /dshm-device-control/state 写设置。 */
					if (readForm() === 'desktop') return;
					try {
						const response = await fetch('/dshm-device-control/state', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings)
						});
						const result = await response.json();
						if (!response.ok || !result.ok) throw new Error();
						setAutoReconnect(result.autoReconnect === true);
					} catch { setAuthText('连接设置保存失败，请重试。'); }
				};
				const saveLocalSettings = (settings) => {
					settingsWrite = settingsWrite.then(() => writeSettings(settings));
					return settingsWrite;
				};
				const flushDraft = () => {
					const settings = draft.current;
					draft.current = {};
					if (Object.keys(settings).length) void saveLocalSettings(settings);
				};
				const closePanel = () => { selectOffice(null); flushDraft(); returnToConversation(); };

				const authorizePort = async (portValue) => {
					if (!validPort(portValue)) {
						setAuthText('未找到可授权的本机端点，请重试。');
						return;
					}
					setAuthBusy(true);
					setAuthText('正在请求系统授权认证…');
					try {
						const response = await fetch('/dshm-device-control/auth', {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ port: portValue })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result && result.ok) {
							setAuthenticated(true);
							setAuthText('HDC 授权认证成功（已授权）。');
						} else {
							setAuthText('认证失败：' + String((result && result.error) || ('HTTP ' + response.status)));
						}
					} catch (error) {
						setAuthText('认证请求失败：' + String(error && error.message ? error.message : error));
					} finally {
						setAuthBusy(false);
					}
				};

				/*
				 * 授权顺序：先「授权连接」完成系统无线调试授权，再打开「授权操作」允许 AI 操作。
				 * 端口由用户填写（已授权过的端口会回显）；不再自动发现端口。
				 */
				const authorize = () => {
					if (authBusy) return;
					if (authenticated) { setAuthText('已授权，无需重复操作。'); return; }
					const manual = Number(portText);
					if (/^[0-9]{1,5}$/.test(portText) && validPort(manual)) { void authorizePort(manual); return; }
					setAuthText('请先填写无线调试端口。');
				};

				const needsToken = (uri) => {
					try {
						const link = new URL(uri);
						return link.protocol === 'dshkit:' && link.hostname === 'pair' && !link.searchParams.get('dshToken');
					} catch { return false; }
				};
				const connectRemote = async (uri, token = '') => {
					const value = String(uri || '').trim();
					if (value.length === 0) { setRemoteText('请扫码或粘贴配对 URI'); return; }
					if (needsToken(value) && !token.trim()) { setRemoteText('此配对码不含 DSH 启动令牌，请补录后再连接。'); return; }
					setRemoteBusy(true);
					setRemoteText('正在连接…');
					try {
						const response = await fetch('/dshm-remote/api/connect', {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ uri: value, token: token.trim() })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result && result.ok && typeof result.url === 'string') {
							setRemoteUrl(result.url);
							setRemoteToken('');
							setRemoteUri('');
							setRemoteText('已配对，正在加载远程工作区…');
						} else {
							setRemoteText('连接失败：' + String((result && result.error) || ('HTTP ' + response.status)));
						}
					} catch (error) {
						setRemoteText('连接请求失败：' + String(error && error.message ? error.message : error));
					} finally { setRemoteBusy(false); }
				};
				const ossScanPending = React.useRef(false);
				const scanningTimer = React.useRef(0);
				/* 扫码兜底：部分设备扫码界面打不开（如 2in1 无扫码 syscap 时桥挂起），
				   25s 未回结果就复位并提示粘贴，避免永远停在「正在扫码…」。 */
				const scanGuard = (onTimeout) => {
					if (scanningTimer.current !== 0) clearTimeout(scanningTimer.current);
					scanningTimer.current = setTimeout(() => {
						scanningTimer.current = 0;
						onTimeout();
					}, 25000);
				};
				const clearScanGuard = () => {
					if (scanningTimer.current !== 0) { clearTimeout(scanningTimer.current); scanningTimer.current = 0; }
				};
				const scanRemote = () => {
					if (scanning || remoteBusy) return;
					const compat = compatLayer();
					if (compat === null || compat.has('deviceControlScanQr') !== true) {
						setRemoteText('当前设备不支持扫码，请粘贴配对 URL');
						return;
					}
					setScanning(true);
					setRemoteText('正在打开扫码…');
					scanGuard(() => { setScanning(false); setRemoteText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对 URL。'); });
					const started = compat.call('deviceControlScanQr');
					if (started.ok !== true || started.value !== 'ok') {
						clearScanGuard();
						setScanning(false);
						setRemoteText(started.reason === 'threw'
							? '扫码失败：' + String(started.error) + '；可粘贴配对 URL'
							: '扫码未启动，可粘贴配对 URL');
					}
				};
				const disconnectRemote = async () => {
					try {
						const response = await fetch('/dshm-remote/api/disconnect', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
						});
						if (!response.ok) throw new Error('disconnect');
				} catch { setRemoteText('未能断开，请重试。'); return; }
				setPhase('disconnected');
				setRemoteUrl('');
				setRemoteUri('');
				setRemoteToken('');
				setRemoteText('已断开');
				};
				const hostAction = async (action, body) => {
					if (hostChanging.current) return null;
					hostChanging.current = true;
					hostRevision.current += 1;
					setHostBusy(true);
					try {
						const response = await fetch('/dshm-remote/api/host/' + action, {
							method: 'POST', headers: { 'content-type': 'application/json' },
							body: JSON.stringify(body || {})
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result) {
							if (result.running === false) setHostInfo(null);
							else setHostInfo(result);
						} else {
							setHostText('操作失败：' + String((result && result.error) || ('HTTP ' + response.status)));
							return null;
						}
						return result;
					} catch (error) {
						setHostText('请求失败：' + String(error && error.message ? error.message : error));
						return null;
					} finally { hostChanging.current = false; setHostBusy(false); }
				};
				const startHost = async () => {
					setHostText('正在启动…');
					const hasPublicInput = [publicHost, certPath, keyPath].some((value) => value.trim()) || publicPort !== '8798';
					const publicConfig = publicMode && hasPublicInput
						? { advertiseHost: publicHost, port: Number(publicPort), cert: certPath, certKey: keyPath }
						: undefined;
					const result = await hostAction('start', { includeToken, mode: publicMode ? 'public' : 'lan', publicConfig });
					if (result) setHostText('配对码已生成，5 分钟内有效。');
				};
				const refreshHost = async () => {
					setHostText('正在刷新配对码…');
					const result = await hostAction('pair', { includeToken });
					if (result) setHostText('配对码已刷新，5 分钟内有效。');
				};
				const stopHost = async () => {
					const result = await hostAction('stop');
					if (result) setHostText('已停止被连接。');
				};
				const revokeHost = async (deviceId) => {
					const result = await hostAction('revoke', { deviceId });
					if (result) setHostText('已撤销该设备，需重新配对。');
				};
				const copyText = async (text) => {
					if (typeof text !== 'string' || text.length === 0) return false;
					try {
						if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
							await navigator.clipboard.writeText(text);
							return true;
						}
					} catch (_) { /* 回退到 execCommand */ }
					try {
						const area = document.createElement('textarea');
						area.value = text;
						area.setAttribute('readonly', '');
						area.style.position = 'fixed';
						area.style.opacity = '0';
						document.body.appendChild(area);
						area.select();
						const ok = document.execCommand('copy');
						document.body.removeChild(area);
						return ok;
					} catch (_) { return false; }
				};
				const copyHostUri = async () => {
					if (!hostInfo || typeof hostInfo.uri !== 'string' || hostInfo.uri.length === 0) return;
					const ok = await copyText(hostInfo.uri);
					setHostText(ok ? '链接已复制。' : '复制失败，请长按链接手动选择。');
				};
				/* ── 开源方案（自研配对链路，免登录）────────────────────────── */
				const ossPost = async (pathName, body) => {
					const response = await fetch(pathName, {
						method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {})
					});
					const result = await response.json();
					if (!response.ok || !result.ok) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
					return result;
				};
				/* 远程端扫码：使用原生扫码桥 → 服务器 device-pairing 协议（与官方同一协议），
				 * 完成后把客户端凭据同步给官方 Remote 插件（bridge），再由官方 UI 连接对方。 */
				const ossPair = async (qrText) => {
					if (ossBusy) return;
					setOssBusy(true);
					setOssText('正在配对…');
					try {
						const result = await ossPost('/dshm-oss/api/pair', { qrText });
						setOssVerificationCode(String(result.verificationCode || ''));
						setOssState('claimed');
						setOssText('已读取配对码。请把 8 位验证码告诉对方，并在其设备上确认绑定。');
					} catch (error) { setOssText('配对失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				const ossScan = () => {
					if (scanning || ossBusy) return;
					const compat = compatLayer();
					if (!compat?.has('deviceControlScanQr')) {
						setOssText('当前设备不支持扫码，请粘贴配对二维码内容。');
						return;
					}
					setScanning(true);
					ossScanPending.current = true;
					setOssText('正在打开扫码…');
					scanGuard(() => { ossScanPending.current = false; setScanning(false); setOssText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对链接。'); });
					try {
						const result = compat.call('deviceControlScanQr');
						if (result.reason === 'threw') throw result.error;
						const accepted = result.ok ? result.value : '';
						if (accepted !== 'ok') { ossScanPending.current = false; clearScanGuard(); setScanning(false); setOssText('扫码未启动，可粘贴配对码。'); }
					} catch (error) {
						ossScanPending.current = false;
						clearScanGuard();
						setScanning(false);
						setOssText('扫码失败：' + String(error && error.message ? error.message : error) + '；可粘贴配对码。');
					}
				};
				React.useEffect(() => {
					if (!ossConsent || ossState !== 'claimed') return undefined;
					let active = true;
					const timer = setInterval(async () => {
						try {
							const response = await fetch('/dshm-oss/api/pair/status', { cache: 'no-store' });
							const result = response.ok ? await response.json() : null;
							if (!active || !result || !result.ok) return;
							if (result.state === 'completed') {
								setOssState('completed');
								setOssText('配对完成。请打开官方「Remote」界面连接对方设备。');
							} else if (['failed', 'expired', 'cancelled'].includes(result.state)) {
								setOssState(String(result.state));
								setOssText('配对结束：' + String(result.state) + (result.failureReason ? '（' + result.failureReason + '）' : '') + '，可重新扫码。');
							}
						} catch (_) { /* 忽略 */ }
					}, 2500);
					return () => { active = false; clearInterval(timer); };
				}, [ossConsent, ossState]);
				/* 状态轮询：consent 开启即每 8s 拉 /dshm-oss/api/host/state（插件存储诊断随响应体落 hilog）。 */
				React.useEffect(() => {
					if (!ossConsent) return undefined;
					let active = true;
					let timer = 0;
					const load = async () => {
						try { await fetch("/dshm-oss/api/host/state", { cache: "no-store" }); } catch (_) { /* 忽略 */ }
						if (active) timer = setTimeout(load, 8000);
					};
					void load();
					return () => { active = false; clearTimeout(timer); };
				}, [ossConsent]);
				React.useEffect(() => {
					/* 风险同意：本地持久化（撤回即清除），未同意时开源档只显示风险入口。 */
					try { setOssConsent(globalThis.localStorage && globalThis.localStorage.getItem('dshm-oss-consent') === '1'); } catch (_) {}
				}, []);
				React.useEffect(() => {
					let active = true;
					const refreshDevice = async () => {
						/* PC 已改用 CUA，不再轮询 HDC 本机调试状态。 */
						if (readForm() === 'desktop') return;
						try {
							await settingsWrite;
							if (!active) return;
							const response = await fetch('/dshm-device-control/state', { cache: 'no-store' });
							const result = response.ok ? await response.json() : null;
							if (active && result && result.ok) {
								if (!editedPort.current) {
									const port = result.draftPort ?? result.port;
									setPortText(validPort(port) ? String(port) : '');
								}
								if (!editedPublicPort.current && validPort(result.publicPort)) setPublicPort(String(result.publicPort));
								setAutoReconnect(result.autoReconnect === true);
								setAuthenticated(result.authenticated === true);
							}
						} catch (_) {}
						if (active) refreshTimer.current = setTimeout(refreshDevice, 2000);
					};
					void refreshDevice();
					void fetch('/dshm-remote/api/status', { cache: 'no-store' }).then((response) => response.ok ? response.json() : null).then((result) => {
						if (!active) return;
						setPhase(result?.phase);
						if (!result) return;
						if (Array.isArray(result.history)) setHistory(result.history);
						if (result.phase !== 'loading' && result.phase !== 'ready') return;
						return fetch('/dshm-remote/api/resume', { method: 'POST' }).then((response) => response.ok ? response.json() : null).then((resume) => {
							if (active && resume?.ok && typeof resume.url === 'string') setRemoteUrl(resume.url);
						});
					}).catch(() => { if (active) setPhase('unknown'); });
					return () => { active = false; clearTimeout(refreshTimer.current); flushDraft(); };
				}, []);
				React.useEffect(() => {
					const receive = (text) => {
						setScanning(false);
						clearScanGuard();
						if (typeof text !== 'string' || text.length === 0) {
							if (ossScanPending.current) { ossScanPending.current = false; setOssText('扫码已取消。'); }
							else setRemoteText('扫码已取消，可重试或粘贴配对 URL');
							return;
						}
						/* 开源档扫码：结果交给配对流程（原生档继续走 connectRemote）。 */
						if (ossScanPending.current) {
							ossScanPending.current = false;
							setScanning(false);
							clearScanGuard();
							void ossPair(text);
							return;
						}
						setRemoteUri(text);
						setRemoteToken('');
						connectRemote(text);
					};
					globalThis.__DSHM_SCAN_QR__ = receive;
					return () => { if (globalThis.__DSHM_SCAN_QR__ === receive) delete globalThis.__DSHM_SCAN_QR__; };
				}, []);
				React.useEffect(() => {
					let active = true;
					let timer;
					const refresh = async () => {
						const revision = hostRevision.current;
						try {
							if (hostChanging.current) return;
							const response = await fetch('/dshm-remote/api/host/state', { cache: 'no-store' });
							if (!response.ok) return;
							const result = await response.json();
							if (active && revision === hostRevision.current) setHostInfo(result.running ? result : null);
						} catch {} finally {
							if (active) timer = setTimeout(refresh, 2500);
						}
					};
					void refresh();
					return () => { active = false; clearTimeout(timer); };
				}, []);
				React.useEffect(() => {
					if (!remoteUrl) return;
					let active = true;
					let timer;
					const deadline = Date.now() + 30000;
					const refresh = async () => {
						let phase = '';
						try {
							const response = await fetch('/dshm-remote/api/status', { cache: 'no-store' });
							if (response.ok) {
								const result = await response.json();
								phase = result.phase;
								if (active && Array.isArray(result.history)) setHistory(result.history);
							}
						} catch {}
						if (!active) return;
						setPhase(phase);
						if (phase === 'ready') {
							setRemoteText('工作区通道已建立，请在下方操作。');
							if (file) timer = setTimeout(refresh, 5000);
							return;
						}
						if (phase === 'failed' || phase === 'disconnected' || Date.now() >= deadline) {
							setRemoteText('远程工作区未就绪。请断开后，使用对方新生成的配对码重试。');
							return;
						}
						timer = setTimeout(refresh, 1000);
					};
					void refresh();
					return () => { active = false; clearTimeout(timer); };
				}, [remoteUrl, file]);
				const toggleConsent = () => { setConsent(!consent); setAuthText(''); };
				/*
				 * 顺序语义：先「授权连接」完成系统无线调试授权，再打开「授权操作」允许 AI 操作本机。
				 * 端口由用户填写（已授权的端口会回显），不再提供自动发现端口。
				 */
				const T = {
					bg: HS.bg, card: HS.card, text: HS.text, sub: HS.sub, caption: HS.hint,
					success: HS.success, tertiary: HS.hint, border: HS.divider, brand: HS.brand,
					onColor: HS.onBrand, inputBg: HS.fill,
				};
				const pageStyle = {
					padding: 16, height: '100%', minHeight: '100%', boxSizing: 'border-box',
					background: T.bg, color: T.text, colorScheme: HS.colorScheme,
					overflowY: 'auto', WebkitOverflowScrolling: 'touch',
				};
				const cardStyle = { maxWidth: 720, margin: '0 auto', color: T.text };
				const headerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 4px 8px' };
				const titleStyle = { margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 700, color: T.text };
				const iconButton = { border: 0, background: 'transparent', color: T.sub, fontSize: 16, cursor: 'pointer', padding: '6px 8px' };
				const closeButton = { ...iconButton, width: 36, height: 36, fontSize: 22, lineHeight: 1 };
				const rowDesc = { margin: 0, fontSize: 12, lineHeight: '18px', color: T.sub };
				const sectionLabel = { padding: '0 16px 6px', fontSize: 14, lineHeight: '19px', color: T.caption };
				const secondaryStyle = {
					flex: 'none', height: 40, padding: '0 20px', border: 0, borderRadius: 20,
					background: HS.fill, color: T.brand, fontSize: 16, fontWeight: 500, cursor: 'pointer',
				};
				const inputStyle = {
					boxSizing: 'border-box', width: 'calc(100% - 32px)', height: 44, margin: '8px 16px',
					padding: '0 12px', border: 0, borderRadius: 12, background: T.inputBg,
					color: T.text, fontSize: 16, outline: 'none',
				};
				const primaryStyle = {
					height: 40, padding: '0 20px', border: 0, borderRadius: 20,
					background: T.brand, color: T.onColor, fontSize: 16, fontWeight: 500, cursor: 'pointer',
				};
				const hostPrimaryStyle = { ...primaryStyle, background: T.brand, color: T.onColor, border: 0 };
				const form = readForm();
				/*
				 * 2026-12-16：PC 的本机控制改用新原生 CUA（computer_*），
				 * HDC「本机调试/授权操作」只在手机/折叠屏/平板保留。
				 * desktop 用 CuaDeviceCard，不再渲染 localSection。
				 */
				const desktopForm = form === 'desktop';
				const localSupported = mobile(form) || form === 'tablet';
				const canScan = mobile(form) || form === 'tablet';
				const consentEnabled = authenticated;
				const consentActive = authenticated && consent;
				const statusTitle = authenticated ? '已连接' : (authBusy ? '正在授权…' : '未连接');
				const statusSub = authenticated
					? (consentActive ? '调试已授权，AI 操作已开启' : '调试已授权，可开启「授权操作」')
					: '填写无线调试端口后点「授权连接」';
				const statusRow = jsx('div', {
					style: { display: 'flex', alignItems: 'center', gap: 10, padding: '16px' },
				},
					jsx('span', {
						style: {
							width: 8, height: 8, borderRadius: 4, flex: 'none',
							background: authenticated ? HS.success : HS.hint,
						},
					}),
					jsx('span', { style: { flex: 1, minWidth: 0 } },
						jsx('span', { style: { display: 'block', fontSize: 16, lineHeight: '22px', color: HS.text } }, statusTitle),
						jsx('span', { style: { display: 'block', marginTop: 2, fontSize: 12, lineHeight: '16px', color: HS.sub } }, statusSub)));
				const portField = jsx('input', {
					type: 'text', name: 'dshm-debug-port', inputMode: 'numeric', autoComplete: 'off', 'aria-label': '无线调试端口',
					value: portText, placeholder: '端口',
					onChange: (event) => {
						editedPort.current = true;
						const raw = event && event.target ? event.target.value : '';
						const value = String(raw || '').replace(/[^0-9]/g, '').slice(0, 5);
						setPortText(value);
						if (value.length > 0 && validPort(Number(value))) draft.current.draftPort = Number(value);
						else delete draft.current.draftPort;
						setAuthText('');
					},
					onBlur: flushDraft,
					style: {
						width: 104, height: 36, boxSizing: 'border-box', padding: '0 12px',
						border: 0, borderRadius: 12, background: HS.fill, color: HS.text,
						fontSize: 16, textAlign: 'right', outline: 'none',
					},
				});
				const localSection = localSupported ? jsx(React.Fragment, null,
					HCard({
						title: '本机调试',
						children: [
							statusRow,
							HRow({
								title: '无线调试端口',
								desc: '设置 → 系统 → 开发者选项 → 无线调试',
								trailing: portField,
							}),
							jsx('div', { style: { padding: '4px 16px 16px' } },
								HButton({
									block: true,
									disabled: authBusy || authenticated,
									onClick: authorize,
								}, authenticated ? '已授权' : (authBusy ? '正在授权…' : '授权连接'))),
						],
					}),
					HCard({
						title: '本机操作',
						children: [
							HRow({
								title: '授权操作',
								desc: '允许 AI 在当前对话操作本机',
								trailing: HSwitch({ on: consentActive, disabled: !consentEnabled }),
								onClick: () => {
									if (!consentEnabled) { setAuthText('请先完成「授权连接」'); return; }
									toggleConsent();
								},
							}),
							HRow({
								title: '自动重连',
								desc: '启动时连接上次授权的设备',
								trailing: HSwitch({ on: autoReconnect }),
								onClick: () => { void saveLocalSettings({ autoReconnect: !autoReconnect }); },
							}),
						],
					}),
					authText.length > 0 ? jsx('div', {
						style: { padding: '10px 16px 0', fontSize: 12, lineHeight: '18px', color: HS.sub, whiteSpace: 'pre-line' },
					}, authText) : null
				) : jsx('div', {
					style: { padding: '16px', fontSize: 12, lineHeight: '18px', color: HS.sub },
				}, '当前设备不支持本机操控，可直接使用远程连接。');

				/* desktop 走新 CUA；mobile/tablet 保留 HDC 本机调试。 */
				const cuaSection = desktopForm ? jsx(CuaDeviceCard, null) : localSection;

				const remoteInner = jsx('div', null,
					jsx('div', { style: sectionLabel }, '远程其他鸿蒙设备'),
					jsx('p', { style: { ...rowDesc, padding: '0 16px 8px' } }, canScan ? '扫对方「被远程连接」的二维码，或粘贴配对链接；一次配对、端到端加密。' : '粘贴对方设备生成的配对链接，一次配对、端到端加密。'),
					canScan ? jsx('button', {
						type: 'button', onClick: scanRemote,
						style: { ...hostPrimaryStyle, marginTop: 6 }
					}, scanning ? '正在扫码…' : '扫码连接') : null,
					jsx('input', {
						type: 'text', value: remoteUri, placeholder: 'dshkit://pair?...',
						'aria-label': '配对 URL', autoComplete: 'off',
						onChange: (event) => { setRemoteToken(''); setRemoteUri(String(event && event.target ? event.target.value : '')); },
						style: inputStyle
					}),
					needsToken(remoteUri.trim()) ? jsx('input', {
						type: 'password', autoComplete: 'off', value: remoteToken, placeholder: '输入对方的 DSH 启动令牌',
						'aria-label': 'DSH 启动令牌', onChange: (event) => setRemoteToken(event.target.value), style: inputStyle
					}) : null,
					jsx('button', {
						type: 'button', disabled: remoteBusy || scanning || remoteUri.length === 0,
						onClick: () => connectRemote(remoteUri, remoteToken),
						style: { ...secondaryStyle, width: '100%', flex: 'none' }
					}, '连接'),
					jsx('p', { role: 'status', style: { ...rowDesc, color: T.text } }, remoteText),
					history.length > 0 ? jsx('div', { style: rowDesc }, '连接过的设备（再次连接请使用新配对码）：',
						...history.map((device) => jsx('p', { key: device.id }, String(device.name || device.host) + ' · ' + String(device.host) + ':' + String(device.port)))) : null
				);
				const hostDevices = hostInfo && Array.isArray(hostInfo.devices) ? hostInfo.devices : [];
				const hostInner = jsx('div', null,
					jsx('div', { style: sectionLabel }, '被其他鸿蒙设备远程'),
					jsx('p', { style: { margin: '0 0 4px', padding: '0 16px', fontSize: 12, lineHeight: '18px', color: T.sub } },
						'让对方扫码或粘贴配对链接；公网直连需自行准备可入站地址与 TLS 证书。'),
					hostInfo === null ? HRow({
						title: '公网直连', desc: '用公网域名或 IPv6 直连本机',
						trailing: HSwitch({ on: publicMode, disabled: hostBusy }),
						disabled: hostBusy,
						onClick: () => setPublicMode(!publicMode),
					}) : HRow({
						title: '连接方式',
						desc: hostInfo.mode === 'public' ? '公网 TLS 直连' : '局域网连接',
					}),
					publicMode && hostInfo === null ? jsx('div', null,
						jsx('p', { style: { margin: '0 16px 4px', fontSize: 12, lineHeight: '18px', color: T.sub } }, '填写域名或 IPv6 地址，以及匹配的证书与私钥路径。'),
						...[
							['公网域名或 IPv6 地址', publicHost, setPublicHost],
							['Hostkit 监听端口', publicPort, (value) => {
								editedPublicPort.current = true;
								setPublicPort(value);
								if (/^\d{1,5}$/.test(value) && validPort(Number(value))) draft.current.publicPort = Number(value);
								else delete draft.current.publicPort;
							}],
							['证书 PEM 绝对路径', certPath, setCertPath],
							['私钥 PEM 绝对路径', keyPath, setKeyPath]
						].map(([label, value, change]) => jsx('label', { key: label, style: { ...rowDesc, display: 'block' } }, label,
							jsx('input', { type: 'text', value, disabled: hostBusy, autoComplete: 'off', onChange: (event) => change(event.target.value), onBlur: flushDraft, style: inputStyle })))
					) : null,
					HRow({
						title: '包含启动令牌', desc: '仅分享给可信设备',
						trailing: HSwitch({ on: includeToken }),
						onClick: () => setIncludeToken(!includeToken),
					}),
					hostInfo === null ? jsx('button', {
						type: 'button', disabled: hostBusy, onClick: startHost,
						style: { ...hostPrimaryStyle, marginTop: 6 }
					}, hostBusy ? '正在生成…' : '生成配对二维码')
					: jsx('div', null,
						hostInfo.uri ? jsx('div', null, jsx('div', {
							dangerouslySetInnerHTML: { __html: hostInfo.qrSvg || '' },
							style: { display: 'flex', justifyContent: 'center', marginTop: 12 }
						}),
						jsx('button', {
							type: 'button', onClick: copyHostUri,
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 6 }
						}, '复制链接'),
						jsx('p', { style: rowDesc },
							'配对截止：' + new Date(hostInfo.expiresAt).toLocaleTimeString())
						) : jsx('p', { style: rowDesc }, '配对码已使用或过期，请刷新配对码。'),
						hostDevices.length > 0 ? jsx('div', { style: { marginTop: 8 } },
							jsx('div', { style: sectionLabel }, '已配对设备'),
							...hostDevices.map((device) => jsx('div', {
								key: String(device.deviceId),
								style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '0.5px solid ' + T.border }
							},
								jsx('span', { style: { flex: 1, minWidth: 0, fontSize: 13, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis' } },
									String(device.deviceName || device.deviceId)),
								jsx('button', {
									type: 'button', disabled: hostBusy, onClick: () => revokeHost(String(device.deviceId)),
									style: { ...secondaryStyle, flex: 'none', width: 'auto', height: 32, padding: '0 12px', fontSize: 12 }
								}, '撤销')
							))
						) : jsx('p', { style: rowDesc }, '暂无已配对设备。'),
						jsx('button', {
							type: 'button', disabled: hostBusy, onClick: refreshHost,
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 8 }
						}, '刷新配对码'),
						jsx('button', {
							type: 'button', disabled: hostBusy, onClick: stopHost,
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 8 }
						}, '停止被连接')
					),
					jsx('p', { style: { ...rowDesc, color: T.text } }, hostText)
				);
				const remoteGroup = jsx('div', null,
					remoteInner,
					jsx('div', { style: { height: 1, background: T.border, margin: '12px 0' } }),
					hostInner
				);
				/* 打开官方 Remote 界面（完整会话 UI 由 ds-harness-remote 客户端提供）；
				 * 本区只负责配对与被远程状态。DOM 点击为 best-effort：入口在侧栏底部。 */
				const openRemoteUi = () => {
					const candidates = ['remote', '远程'];
					try {
						const nodes = Array.from(document.querySelectorAll('button,a,[role="button"]'));
						for (const node of nodes) {
							const text = String((node.textContent || '')).trim().toLowerCase();
							if (candidates.includes(text)) { node.click(); setOssText('已尝试打开官方 Remote 界面'); return; }
						}
					} catch (e) { /* 忽略 */ }
					setOssText('请点击左侧边栏的「Remote」入口打开完整界面（本区只负责配对）');
				};
				/* 重置 Remote 状态：清空插件存储（含身份/凭据/配对）与自研配对产物，
				 * 并用旧凭据在服务器撤销本设备；之后重启应用即可用官方 UI 重新配对。 */
				const ossCopyPairLink = async () => {
					if (ossBusy) return;
					setOssBusy(true);
					try {
						const result = await ossPost('/dshm-oss/api/pair-link', {});
						if (typeof result.link !== 'string' || result.link.length === 0) {
							setOssText('没有可用的配对链接：请先在官方「Remote」里点「生成配对二维码」，再来复制。');
						} else {
							const copied = await copyText(result.link);
							setOssText((copied ? '配对链接已复制，发给对方（无摄像头的电脑）粘贴：' : '复制失败，请手动选择：') + result.link);
						}
					} catch (error) { setOssText('获取配对链接失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				const ossReset = async () => {
					if (ossBusy) return;
					setOssBusy(true);
					setOssText('正在重置 Remote 状态…');
					try {
						await ossPost('/dshm-oss/api/reset', {});
						setOssText('已重置。请完全退出并重开应用，然后在官方「Remote」中重新配对。');
					} catch (error) { setOssText('重置失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				/* ── 开源方案（ds-harness-remote）：配对 + 受控端自动上线 + 控制端自动连接 ── */
				const ossSection = jsx('div', null,
					jsx('p', { style: { ...rowDesc, color: T.text } }, OSS_DISCLAIMER),
					ossConsent ? jsx('div', null,
						jsx('div', { style: sectionLabel }, '远程端（扫码连接其他设备）'),
						jsx('p', { style: rowDesc }, '让对方在官方「Remote」中生成配对二维码：有摄像头用「扫码配对」，电脑/无摄像头请让对方点「复制配对链接」后把链接发来，粘贴到下面输入框。配对成功后，打开官方「Remote」即可看到该主机，点选进入完整会话界面。'),
						canScan ? jsx('button', {
							type: 'button', disabled: ossBusy || scanning, onClick: ossScan,
							style: { ...hostPrimaryStyle, marginTop: 6 }
						}, scanning ? '正在扫码…' : '扫码配对') : null,
						jsx('input', {
							type: 'text', autoComplete: 'off', value: ossQrText,
							placeholder: '粘贴配对二维码内容（https://…/pair#v1.…）',
							onChange: (event) => setOssQrText(String(event && event.target ? event.target.value : '')),
							style: inputStyle
						}),
						jsx('button', {
							type: 'button', disabled: ossBusy || ossQrText.trim().length === 0,
							onClick: () => { void ossPair(ossQrText.trim()); },
							style: { ...secondaryStyle, width: '100%', flex: 'none' }
						}, '配对'),
						ossVerificationCode.length > 0 ? jsx('div', { style: { textAlign: 'center', marginTop: 8 } },
							jsx('p', { style: rowDesc }, '把此验证码告诉对方，并在其设备上确认：'),
							jsx('p', { style: { fontSize: 28, letterSpacing: 6, fontWeight: 700, color: T.text } }, ossVerificationCode)
						) : null,
						jsx('div', { style: { height: 1, background: T.border, margin: '12px 0' } }),
						jsx('div', { style: sectionLabel }, '被远程端（本机被其他设备远程）'),
						jsx('p', { style: rowDesc }, '在本机官方「Remote」中生成配对二维码，让对方设备扫码，并在本机确认其显示的 8 位验证码。配对后对方即可远程本机。'),
						jsx('button', { type: 'button', onClick: openRemoteUi, style: { ...hostPrimaryStyle, marginTop: 6 } }, '打开 Remote 界面'),
						jsx('button', {
							type: 'button', disabled: ossBusy, onClick: () => { void ossCopyPairLink(); },
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 6 }
						}, '复制配对链接（给电脑粘贴）'),
						jsx('div', { style: { height: 1, background: T.border, margin: '12px 0' } }),
						jsx('button', {
							type: 'button', disabled: ossBusy, onClick: () => { void ossReset(); },
							style: { ...secondaryStyle, width: '100%', flex: 'none' }
						}, '重置 Remote 状态（清空配对与凭据）'),
						jsx('p', { style: rowDesc }, '重置会清空本机在 Remote 插件中的身份、凭据与配对记录，并在服务器撤销本设备；重置后需重启应用并重新配对。'),
						jsx('p', { style: { ...rowDesc, color: T.text } }, ossText),
						jsx('button', {
							type: 'button',
							onClick: () => { try { globalThis.localStorage && globalThis.localStorage.removeItem('dshm-oss-consent'); } catch (_) {} setOssConsent(false); },
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 8 }
						}, '撤回同意')
					) : jsx('div', null,
						jsx('button', {
							type: 'button', onClick: () => setOssModalOpen(true),
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 8 }
						}, '查看风险并启用')
					)
				);
				const ossModal = ossModalOpen ? jsx('section', {
					'aria-label': '开源方案风险告知',
					style: { position: 'fixed', inset: 0, zIndex: 10010, display: 'flex', alignItems: 'center', justifyContent: 'center', background: HS.overlay, padding: 16 }
				},
					jsx('div', { style: { width: '100%', maxWidth: 560, maxHeight: '85%', overflowY: 'auto', background: T.bg, color: T.text, borderRadius: 14, padding: 18, boxSizing: 'border-box' } },
						jsx('h3', { style: { margin: '0 0 10px', fontSize: 16, fontWeight: 700 } }, '启用开源方案（ds-harness-remote）—— 风险告知'),
						jsx('ol', { style: { paddingLeft: 20, margin: '8px 0', fontSize: 13, lineHeight: '20px' } },
							...OSS_RISK_NOTICE.map((text, index) => jsx('li', { key: index, style: { margin: '6px 0' } }, text))
						),
						jsx('button', {
							type: 'button',
							onClick: () => { try { globalThis.localStorage && globalThis.localStorage.setItem('dshm-oss-consent', '1'); } catch (_) {} setOssConsent(true); setOssModalOpen(false); },
							style: { ...hostPrimaryStyle, marginTop: 12 }
						}, '我已知晓并同意'),
						jsx('button', {
							type: 'button', onClick: () => setOssModalOpen(false),
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 8 }
						}, '取消')
					)
				) : null;
				const planTabs = jsx('div', {
					style: {
						display: 'flex', gap: 4, margin: '12px 0', padding: 4,
						borderRadius: 12, background: HS.fill,
					},
				},
					...[
						['native', '鸿蒙设备间（原生）'],
						['oss', '开源方案（扫码配对）']
					].map((pair) => jsx('button', {
						key: pair[0], type: 'button',
						onClick: () => setActivePlan(pair[0] === 'oss' ? 'oss' : 'native'),
						style: {
							flex: 1, height: 36, border: 0, borderRadius: 10, fontSize: 14,
							cursor: 'pointer', background: activePlan === pair[0] ? HS.tabActive : 'transparent',
							color: activePlan === pair[0] ? T.text : T.sub,
							fontWeight: activePlan === pair[0] ? 600 : 400,
							boxShadow: activePlan === pair[0] ? HS.tabShadow : 'none',
						}
					}, pair[1]))
				);
				const openLocal = (location) => {
					if (!file?.visible || file !== officeFile) return;
					try {
						const compat = compatLayer();
						const result = compat?.call(location ? 'openFileLocation' : 'openFilePreview', file.path);
						if (result?.ok && result.value === 'ok') {
							setFileMessage(location ? '已请求打开文件位置。' : '已请求预览本机最新版本。');
							return;
						}
					} catch {}
					setFileMessage('本机无法打开，请在文件管理中检查文件和权限。');
				};
				const openOfficeCopy = (location) => {
					if (!officeJob || typeof officeJob.copy !== 'string' || officeJob.copy.length === 0) return;
					try {
						const compat = compatLayer();
						const result = compat?.call(location ? 'openFileLocation' : 'openFilePreview', officeJob.copy);
						if (result?.ok && result.value === 'ok') { setOfficeText(location ? '已请求打开手机副本位置。' : '已请求预览手机副本。'); return; }
					} catch {}
					setOfficeText('本机无法打开副本，请在文件管理中检查文件和权限。');
				};
				const officeStateText = officeJob ? ({
					sending: '正在发送', watching: '同步监视中', synced: '已同步',
					offline: '电脑离线', conflict: '检测到冲突，已暂停', error: '传输失败',
					paused: '已暂停'
				}[officeJob.state] || String(officeJob.state || '状态未知')) : '';
				const connection = remoteBusy || phase === 'loading' ? '连接中' :
					phase === 'checking' ? '检查中' : phase === 'ready' ? '已连接' :
					phase === 'disconnected' ? '未连接' : phase === 'failed' ? '连接失败' : '状态未知';
				const officeTransferAvailable = mobile(form) && activePlan === 'native';
				const officeJobActive = officeJob && ['sending', 'watching', 'offline', 'conflict', 'paused'].includes(officeJob.state);
				const officeJobMatchesFile = !!(file && officeJob && officeJob.path === file.path);
				const officeConsent = !!(file && officeConsentFile === file);
				const officeCard = (file || officeJob) && jsx('div', {
					style: { flexShrink: 0, maxHeight: '40vh', overflowY: 'auto', overflowWrap: 'anywhere', paddingBottom: 8 }
				}, HCard({
					title: 'Office 文件 · 原生远程工作区' + connection,
					children: [
						file ? HRow({ title: file.name, desc: file.path,
							trailing: HButton({ variant: 'secondary', onClick: () => selectOffice(null) }, '移除') }) : null,
						file?.visible ? jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12 } },
							HButton({ onClick: () => openLocal(false) }, '打开 / 刷新预览'),
							HButton({ variant: 'secondary', onClick: () => openLocal(true) }, '文件管理')) : null,
						file && officeTransferAvailable && !officeJobActive && (!officeJobMatchesFile || officeJob.state === 'error') ? jsx(React.Fragment, null,
							HRow({
								title: '同意将此文件发送到电脑',
								desc: '仅发送当前选中的文件；确认后开始传输。',
								checked: officeConsent,
								trailing: HSwitch({ on: officeConsent }),
								onClick: () => setOfficeConsentFile(officeConsent ? null : file),
							}),
							jsx('div', { style: { padding: '8px 16px' } }, HButton({
								block: true, disabled: !officeConsent || officeBusy,
								onClick: () => { if (file === officeFile && officeConsent) void officeAction('start', file.path); }
							}, officeBusy ? '正在处理…' : '发送到电脑'))
						) : null,
						officeJob ? jsx(React.Fragment, null,
							HRow({ title: '传输状态', desc: officeJob.message || officeStateText }),
							HRow({ title: '状态', desc: officeStateText }),
							HRow({ title: '电脑端文件', desc: officeJob.pcPath ? String(officeJob.pcPath.split('/').pop()) + ' · ' + String(officeJob.pcName || '电脑') + ' · ' + officeJob.pcPath : (officeJob.pcName ? String(officeJob.pcName) + ' · 等待电脑接收' : '尚未发送到电脑') }),
							HRow({ title: '手机副本', desc: officeJob.copy || '尚未生成' }),
							HRow({ title: '版本', desc: officeJob.version == null ? '未知' : String(officeJob.version) }),
							officeJob.state === 'conflict' ? jsx('p', { style: { ...rowDesc, padding: '8px 16px' } }, '检测到电脑端和手机端内容不一致，传输已暂停。继续时会使用新的冲突副本。') : null,
							officeJob.copy ? jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12 } },
								HButton({ onClick: () => openOfficeCopy(false) }, '预览手机副本'),
								HButton({ variant: 'secondary', onClick: () => openOfficeCopy(true) }, '副本位置')) : null,
							jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12 } },
								officeJob.state === 'conflict' ? HButton({ disabled: officeBusy,
									onClick: () => { void officeAction('resume'); }
								}, '继续使用新冲突副本') : null,
								officeJobActive ? HButton({ variant: 'secondary', disabled: officeBusy,
									onClick: () => { void officeAction('stop'); }
								}, '停止同步') : null)
						) : null,
						file ? jsx('p', { role: 'status', style: { ...rowDesc, padding: '8px 16px' } }, fileMessage || (file.visible
							? officeTransferAvailable ? '选择并同意后，将通过原生连接发送到电脑。' : '如需传输，请在文件管理中手动选择文件和接收设备。'
							: '请先从原应用将文件另存到共享目录。')) : null,
						officeText ? jsx('p', { role: 'status', style: { ...rowDesc, padding: '8px 16px', color: HS.danger } }, officeText) : null
					]
				}));
				if (remoteUrl) return jsx('section', {
					'aria-label': '远程工作区',
					style: { position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', flexDirection: 'column', background: T.bg, color: T.text }
				},
					jsx('header', { style: { ...headerStyle, gap: 12, padding: '8px 12px', flexShrink: 0 } },
						jsx('div', null, jsx('h2', { style: titleStyle }, '远程工作区'),
							jsx('p', { role: 'status', style: rowDesc }, remoteText)),
						jsx('button', { type: 'button', 'aria-label': '返回会话', onClick: closePanel, style: closeButton }, '×'),
						jsx('button', { type: 'button', onClick: disconnectRemote,
							style: { ...secondaryStyle, flex: 'none', padding: '0 12px' } }, '断开并返回')),
					officeCard,
					jsx('iframe', { key: 'workspace', referrerPolicy: 'no-referrer', src: remoteUrl, title: '远程工作区',
						style: { width: '100%', flex: 1, minHeight: 0, border: 0, background: T.inputBg } })
				);
				return jsx('section', { style: pageStyle },
					jsx('div', { style: cardStyle },
						jsx('div', { style: headerStyle },
							jsx('h2', { style: titleStyle }, '设备与连接'),
							jsx('button', { type: 'button', 'aria-label': '关闭', onClick: closePanel, style: closeButton }, '×')
						),
						officeCard,
						!file && cuaSection,
						planTabs,
						jsx('div', {
							style: { background: HS.card, borderRadius: HS.radius, marginTop: 4, paddingBottom: 8 },
						}, activePlan === 'native' ? remoteGroup : ossSection),
						file && cuaSection,
					),
					ossModal
				);
			}

			let controlRegistered = false;
			// 后台传输偏好仅在手机端原生确认后写入，不依赖悬浮球开关。
			function transferSnapshot(action) {
				try {
					const compat = compatLayer();
					const result = compat?.call('platformBackgroundTransfer', action);
					const raw = result?.ok ? result.value : '';
					return typeof raw === 'string' ? raw : '';
				} catch (_) { return ''; }
			}
			function transferRow(raw) {
				if (!raw) return null;
				let state;
				try { state = JSON.parse(raw); } catch (_) { return null; }
				if (!state || typeof state.enabled !== 'boolean') return null;
				const labels = new Map([['granted', '系统已批准'], ['denied', '申请未成功'],
					['stopped', '用户已停止'], ['cancelled', '系统已取消']]);
				const event = labels.get(state.event);
				const recent = event && Number.isFinite(state.at) && state.at > 0
					? '最近一次：' + new Date(state.at).toLocaleTimeString() + ' · ' + event : '';
				return HRow({
					title: '后台继续任务',
					checked: state.enabled,
					desc: state.enabled
						? (recent || '切到后台时为运行中的会话申请传输任务')
						: '已关闭：切到后台后回复可能中断',
					trailing: HSwitch({ on: state.enabled }),
					onClick: () => { transferSnapshot('change'); },
				});
			}
			function FloatingPanel() {
				const [transfer, setTransfer] = React.useState('');
				const [enabled, setEnabled] = React.useState(false);
				const [phase, setPhase] = React.useState('idle');
				const [running, setRunning] = React.useState(0);
				const [waiting, setWaiting] = React.useState(0);
				const [title, setTitle] = React.useState('DSHM · 空闲');
				const [content, setContent] = React.useState('');
				const [busy, setBusy] = React.useState(false);
				const [bgColor, setBgColor] = React.useState('#1769df');
				const [fgColor, setFgColor] = React.useState('#ffffff');
				const [opacity, setOpacity] = React.useState(100);
				const [privacy, setPrivacy] = React.useState(false);
				const [ocrBusy, setOcrBusy] = React.useState(false);
				const [ocrText, setOcrText] = React.useState('');
				const ocrPage = React.useRef('');
				const ocrSeq = React.useRef(0);
				const [text, setText] = React.useState('');
				const last = React.useRef('');
				const applyStatus = (s) => {
					if (!s || s.ok !== true) return;
					setEnabled(s.enabled === true);
					setPhase(String(s.state || 'idle'));
					setRunning(Number(s.running) || 0);
					setWaiting(Number(s.waiting) || 0);
					setTitle(String(s.title || '空闲'));
					setContent(String(s.content || ''));
					if (typeof s.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.bgColor)) setBgColor(s.bgColor);
					if (typeof s.fgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.fgColor)) setFgColor(s.fgColor);
					if (typeof s.opacity === 'number' && Number.isFinite(s.opacity)) setOpacity(Math.min(100, Math.max(10, Math.round(s.opacity))));
					setPrivacy(s.privacy === true);
				};
				const load = async () => {
					setTransfer(transferSnapshot('read'));
					try {
						const response = await fetch('/dshm-floating/api/status', { cache: 'no-store' });
						if (response.ok) applyStatus(await response.json());
					} catch (_) { /* 宿主未就绪：保持上次展示 */ }
				};
				/* 图片识别结果接收器（原生异步 OCR → runJavaScript 回传）。 */
				React.useEffect(() => {
					const token = typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function'
						? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')
						: '';
					ocrPage.current = token;
					const receive = (id, result) => {
						if (typeof id !== 'number' || !result || typeof result !== 'object') return;
						setOcrBusy(false);
						const text = typeof result.text === 'string' ? result.text : '';
						setOcrText(text);
						if (typeof result.error === 'string' && result.error.length > 0) setText('图片识别失败：' + result.error);
						else if (text.length === 0) setText('没有识别到文字');
					};
					receive.page = token;
					globalThis.__DSHM_OCR__ = receive;
					return () => { if (globalThis.__DSHM_OCR__ === receive) delete globalThis.__DSHM_OCR__; };
				}, []);
				React.useEffect(() => {
					void load();
					const refreshTransfer = () => setTransfer(transferSnapshot('read'));
					window.addEventListener('dshm-transfer-change', refreshTransfer);
					const timer = setInterval(() => { void load(); }, 3000);
					return () => {
						window.removeEventListener('dshm-transfer-change', refreshTransfer);
						clearInterval(timer);
					};
				}, []);
				/* 2026-12-07：ArkWeb 不弹 <input type=color> 系统色盘 ⇒ 自带色板（点击即应用）+ 自定义 hex 输入。 */
				const BG_SWATCHES = ['#1769df', '#2eb872', '#f59e0b', '#8b5cf6', '#ef4444', '#1f2328', '#6b7280', '#ffffff'];
				const FG_SWATCHES = ['#ffffff', '#1f2328', '#e5e7eb', '#fde68a'];
				const swatch = (kind, color, current) => jsx('button', {
					key: kind + color, type: 'button', title: color,
					onClick: () => { void saveColor(kind, color); },
					style: {
						width: 34, height: 26, borderRadius: 8, border: 0, cursor: 'pointer', flex: 'none',
						background: color,
						outline: String(current).toLowerCase() === color.toLowerCase() ? '2px solid ' + HS.brand : '1px solid ' + HS.swatchOutline,
						outlineOffset: 1,
					},
				});
				const hexInputStyle = { width: 92, height: 30, borderRadius: 8, border: '1px solid ' + HS.divider, background: 'transparent', color: 'inherit', fontFamily: 'monospace', fontSize: 13, padding: '0 8px', boxSizing: 'border-box' };
				const saveColor = async (kind, value) => {
					if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return;
					try {
						const body = {};
						body[kind] = value;
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						if (kind === 'bgColor') setBgColor(result.bgColor || value); else setFgColor(result.fgColor || value);
					} catch (error) {
						setText('颜色保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const saveOpacity = async (value) => {
					const next = Math.min(100, Math.max(10, Math.round(Number(value))));
					setOpacity(next);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ opacity: next })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						if (typeof result.opacity === 'number') setOpacity(result.opacity);
					} catch (error) {
						setText('透明度保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const savePrivacy = async (value) => {
					setPrivacy(value === true);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ privacy: value === true })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setPrivacy(result.privacy === true);
					} catch (error) {
						setText('防截屏设置保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const runOcr = () => {
					const compat = compatLayer();
					if (compat === null || compat.has('platformOcrStart') !== true) {
						setText('当前设备不支持图片文字识别');
						return;
					}
					if (!ocrPage.current) { setText('识别通道未就绪'); return; }
					const id = ++ocrSeq.current;
					setOcrBusy(true);
					setOcrText('');
					setText('');
					const started = compat.call('platformOcrStart', id, ocrPage.current);
					if (started.ok !== true || started.value !== 'ok') {
						setOcrBusy(false);
						setText(started.reason === 'threw' ? '识别失败：' + String(started.error) : '识别未启动，可重试');
					}
				};
				const copyOcr = () => {
					if (ocrText.length === 0) return;
					try {
						if (typeof navigator !== 'undefined' && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
							void navigator.clipboard.writeText(ocrText);
							setText('已复制识别结果');
							return;
						}
					} catch (_) { /* fallback */ }
					try {
						const area = document.createElement('textarea');
						area.value = ocrText;
						document.body.appendChild(area);
						area.select();
						document.execCommand('copy');
						document.body.removeChild(area);
						setText('已复制识别结果');
					} catch (_) { setText('复制失败，请手动选择文本'); }
				};
				const toggle = async () => {
					if (busy) return;
					setBusy(true);
					setText('');
					try {
						const next = !enabled;
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: next })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setEnabled(result.enabled === true);
						setText(result.enabled === true ? '已开启：返回桌面或切到其他应用后，闪控球会显示任务状态。' : '已关闭悬浮球。');
					} catch (error) {
						setText('开关保存失败：' + String(error && error.message ? error.message : error));
					} finally {
						setBusy(false);
					}
				};
				const phaseText = phase === 'waiting' ? '有待授权操作' : phase === 'running' ? '任务执行中' : phase === 'done' ? '刚完成一个任务' : '空闲';
				return jsx('div', { style: { padding: 16, height: '100%', minHeight: '100%', boxSizing: 'border-box', background: HS.bg, color: HS.text, colorScheme: HS.colorScheme, overflowY: 'auto', WebkitOverflowScrolling: 'touch' } },
					jsx('div', { style: { maxWidth: 720, margin: '0 auto', color: HS.text } },
						jsx('div', { style: { padding: '4px 4px 8px' } },
							jsx('h2', { style: { margin: 0, fontSize: 24, lineHeight: '32px', fontWeight: 700, color: HS.text } }, '鸿蒙特性设置')),
						HCard({
							title: '运行状态',
							children: [
								jsx('div', { style: { padding: '14px 16px' } },
									jsx('div', { style: { fontSize: 16, lineHeight: '22px', color: HS.text } }, title),
									jsx('div', { style: { marginTop: 2, fontSize: 12, lineHeight: '16px', color: HS.sub } },
										phaseText + ' · 执行中 ' + running + ' · 待授权 ' + waiting),
									content.length > 0 ? jsx('div', { style: { marginTop: 4, fontSize: 12, lineHeight: '16px', color: HS.sub } }, content) : null),
								transferRow(transfer),
							],
						}),
						HCard({
							title: '显示',
							children: [
								HRow({
									title: '悬浮球',
									desc: '在其他应用上方显示任务状态',
									trailing: HSwitch({ on: enabled, disabled: busy }),
									disabled: busy,
									onClick: toggle,
								}),
								HRow({
									title: '实况窗',
									desc: '权限申请中，后续开放',
								}),
								HRow({
									title: '会话防截屏',
									desc: '截屏与录屏显示黑屏',
									trailing: HSwitch({ on: privacy }),
									onClick: () => { void savePrivacy(!privacy); },
								}),
							],
						}),
						HCard({
							title: '外观',
							children: [
								jsx('div', { style: { padding: '14px 16px' } },
									jsx('div', { style: { fontSize: 16, color: HS.text } }, '背景色'),
									jsx('div', { style: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' } },
										...BG_SWATCHES.map((color) => swatch('bgColor', color, bgColor)),
										jsx('input', { type: 'text', value: bgColor, maxLength: 7, title: '背景色（#RRGGBB）', onChange: (event) => { const v = String(event && event.target ? event.target.value : ''); if (/^#[0-9a-fA-F]{6}$/.test(v)) void saveColor('bgColor', v); }, style: hexInputStyle })),
									jsx('div', { style: { marginTop: 14, fontSize: 16, color: HS.text } }, '文字色'),
									jsx('div', { style: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' } },
										...FG_SWATCHES.map((color) => swatch('fgColor', color, fgColor)),
										jsx('input', { type: 'text', value: fgColor, maxLength: 7, title: '文字色（#RRGGBB）', onChange: (event) => { const v = String(event && event.target ? event.target.value : ''); if (/^#[0-9a-fA-F]{6}$/.test(v)) void saveColor('fgColor', v); }, style: hexInputStyle })),
									jsx('div', { style: { marginTop: 14, fontSize: 16, color: HS.text } }, '透明度'),
									jsx('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 } },
										jsx('input', { type: 'range', min: '10', max: '100', step: '5', value: String(opacity), onChange: (event) => { void saveOpacity(event && event.target ? event.target.value : 100); }, style: { flex: 1, minWidth: 0 } }),
										jsx('span', { style: { width: 44, textAlign: 'right', fontSize: 12, color: HS.sub } }, opacity + '%'))),
							],
						}),
						HCard({
							title: '工具',
							children: [
								jsx('div', { style: { padding: '14px 16px' } },
									jsx('div', { style: { fontSize: 16, color: HS.text } }, '图片文字识别'),
									jsx('div', { style: { marginTop: 2, fontSize: 12, color: HS.sub } }, '端侧识别，不上传'),
									jsx('div', { style: { marginTop: 10 } },
										HButton({ disabled: ocrBusy, onClick: runOcr }, ocrBusy ? '正在识别…' : '选择图片')),
									ocrText.length > 0 ? jsx('div', { style: { marginTop: 10 } },
										jsx('textarea', { readOnly: true, value: ocrText, style: { width: '100%', minHeight: 88, maxHeight: 200, boxSizing: 'border-box', borderRadius: 12, border: 0, background: HS.fill, color: HS.text, fontSize: 14, lineHeight: '20px', padding: 10, resize: 'vertical' } }),
										jsx('div', { style: { marginTop: 8 } }, HButton({ variant: 'secondary', onClick: copyOcr }, '复制'))) : null),
							],
						}),
						text.length > 0 ? jsx('div', { style: { padding: '10px 16px 0', fontSize: 12, lineHeight: '18px', color: HS.sub } }, text) : null
					)
				);
			}
			const registerFloating = () => {
				ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'dshm-floating-ball' }, FloatingPanel)), PKG + ': floating main');
				ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'dshm-floating-ball', order: 3, label: () => '鸿蒙特性设置' }, ({ size }) => jsx('span', { style: { fontSize: size } }, '◉'))), PKG + ': floating sidebar');
			};
			registerFloating();

			const registerControl = () => {
				if (controlRegistered) return;
				controlRegistered = true;
				ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: CONTROL_ID }, ControlPanel)), PKG + ': control main');
				ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: CONTROL_ID, order: 2, label: () => '设备与连接' }, ({ size }) => jsx('span', { style: { fontSize: size } }, '◎'))), PKG + ': control sidebar');
			};
			const readForm = () => {
				try {
					const compat = compatLayer();
					if (compat === null) return '';
					const result = compat.call('platformForm');
					return result.ok === true && typeof result.value === 'string' ? result.value : '';
				} catch (_) { return ''; }
			};
			const shellSupportsControl = () => {
				try {
					const compat = compatLayer();
					return compat !== null && compat.has('deviceControlDiscover') === true;
				} catch (_) { return false; }
			};
			const mobile = (form) => form === 'phone' || form === 'foldable';
			// 三端统一入口：桌面/平板也需要“远程连接”，所以不再按形态闸门注册。
			registerControl();
			ctx.effect(() => {
				if (typeof window.addEventListener !== 'function') return;
				const receive = (event) => {
					if (event.defaultPrevented || !event.cancelable) return;
					const { path, name } = event.detail || {};
					if (typeof path !== 'string' || !path.startsWith('/') || path.length > 4096 ||
						/[\\\x00-\x1f\x7f%?#\u202a-\u202e\u2066-\u2069]/.test(path) ||
						path.slice(1).split('/').some(part => !part || part === '.' || part === '..') ||
						name !== path.slice(path.lastIndexOf('/') + 1) || !/\.(docx?|pptx?|xlsx?|od[stp]|csv)$/i.test(name)) return;
					try {
						if (ctx.layout.selectPanel(CONTROL_ID) === false) return;
					} catch { return; }
					event.preventDefault();
					selectOffice({ name, path, visible: path.startsWith('/storage/Users/currentUser/') });
				};
				window.addEventListener('dshm-office-pc', receive);
				return () => window.removeEventListener('dshm-office-pc', receive);
			}, PKG + ': office pc');
		}

		const inject = ['slots', 'layout'];
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
