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
		let nextRequestId = 0;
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

		function validPort(value) {
			return Number.isInteger(value) && value >= 1 && value <= 65535;
		}

		/* 读取原生侧缓存的网络类型（同步桥；读不到按 unknown 处理）。 */
		function detectNetworkType() {
			try {
				const bridges = globalThis.__DSHM_BRIDGES__;
				if (bridges !== null && typeof bridges === 'object' && typeof bridges.platformNetworkType === 'function') {
					const value = String(bridges.platformNetworkType());
					if (['wifi', 'cellular', 'ethernet', 'other', 'none'].includes(value)) return value;
				}
			} catch (_) { /* 桥不可用：按未知处理 */ }
			return 'unknown';
		}

		/*
		 * 查找失败时的因果提示（2026-12-07 用户要求）：
		 * 开发者模式 → 无线调试 → 网络环境（**无线调试只能在 Wi-Fi 下开启**）。
		 * 能检测到的只有网络类型；开发者模式/无线调试开关只能给出确认步骤。
		 */
		function debugHintText(networkType) {
			const lines = [
				'未发现本机调试端口，请按因果顺序确认：',
				'① 已打开「开发者模式」：设置 → 系统 → 开发者选项（没有的话先在“关于本机”连点 7 次版本号）；',
				'② 已打开「无线调试」：设置 → 系统 → 开发者选项 → 无线调试；'
			];
			if (networkType === 'cellular') {
				lines.push('③ 当前是移动数据网络 —— 无线调试只能在 Wi-Fi 环境下开启，请连接 Wi-Fi 后重试；');
			} else if (networkType === 'wifi') {
				lines.push('③ 当前已是 Wi-Fi：请确认与目标电脑/平板在同一局域网，并在系统弹窗点“允许”；');
			} else if (networkType === 'none') {
				lines.push('③ 当前没有可用网络：请先连接 Wi-Fi（无线调试只能在 Wi-Fi 下开启）；');
			} else if (networkType === 'ethernet') {
				lines.push('③ 当前是有线网络：无线调试需要 Wi-Fi 环境，请连接 Wi-Fi 后重试；');
			} else {
				lines.push('③ 无线调试只能在 Wi-Fi 环境下开启，请确认已连接 Wi-Fi（当前网络类型未知）；');
			}
			lines.push('④ 端口每次重开无线调试都会变化，确认以上条件后点「查找端口」重试。');
			return lines.join('\n');
		}

		function endpointText(state) {
			if (state === null) return '尚未请求连接。';
			if (state.stage === 30 && validPort(state.port)) return '已发现本机调试端点，尚未完成系统授权。';
			if (state.stage === 35 && validPort(state.port)) return '本机调试端点可连通，尚未完成系统授权。';
			if (state.stage === 36) return '本机调试端点不可连通，请确认系统已开启无线调试。';
			if (state.stage === 31 || state.stage === 34) return '未能自动发现调试端点，请确认系统已开启无线调试后重试。';
			if (state.stage === 32) return '本机有程序应答，但不是可用的调试端点。';
			return '本机端点发现失败，可重试。';
		}

		function apply(ctx) {
			let panelSession = null;
			let settingsWrite = Promise.resolve();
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

			function ControlPanel() {
				const [consent, setConsent] = React.useState(false);
				const [pending, setPending] = React.useState(false);
				const [state, setState] = React.useState(null);
				const [portText, setPortText] = React.useState('');
				const [authText, setAuthText] = React.useState('');
				const [authBusy, setAuthBusy] = React.useState(false);
				const pendingAuth = React.useRef(false);
				const [remoteUri, setRemoteUri] = React.useState('');
				const [remoteToken, setRemoteToken] = React.useState('');
				const [remoteBusy, setRemoteBusy] = React.useState(false);
				const [remoteText, setRemoteText] = React.useState('');
				const [remoteUrl, setRemoteUrl] = React.useState('');
				const [scanning, setScanning] = React.useState(false);
				const [includeToken, setIncludeToken] = React.useState(false);
				const [publicMode, setPublicMode] = React.useState(false);
				const [publicHost, setPublicHost] = React.useState('');
				const [publicPort, setPublicPort] = React.useState('8798');
				const [certPath, setCertPath] = React.useState('');
				const [keyPath, setKeyPath] = React.useState('');
				const hostRevision = React.useRef(0);
				const hostChanging = React.useRef(false);
				const [hostInfo, setHostInfo] = React.useState(null);
				const [hostBusy, setHostBusy] = React.useState(false);
				const [hostText, setHostText] = React.useState('');
				const [autoReconnect, setAutoReconnect] = React.useState(false);
				const [history, setHistory] = React.useState([]);
				const [activePlan, setActivePlan] = React.useState('native');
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
				const writeSettings = async (settings) => {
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
				const closePanel = () => { flushDraft(); returnToConversation(); };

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

				React.useEffect(() => {
					const session = { alive: true, allowed: false, pending: 0, timer: null, epoch: 0 };
					panelSession = session;
					const receive = (id, next) => {
						if (!session.alive || !session.allowed || !session.pending || session.pending !== id) return;
						session.pending = 0;
						if (session.timer !== null) clearTimeout(session.timer);
						session.timer = null;
						const result = next && typeof next === 'object' ? next : { stage: 33, port: 0 };
						setState(result);
						setPending(false);
						if ((result.stage === 30 || result.stage === 35) && validPort(result.port) && pendingAuth.current) {
							pendingAuth.current = false;
							void authorizePort(result.port);
						} else if (pendingAuth.current) {
							pendingAuth.current = false;
							setAuthText('未找到可授权的本机端点，请重试。');
						}
					};
					receive.page = typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function'
						? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')
						: '';
					globalThis.__DSHM_DEVICE_DISCOVER__ = receive;
					return () => {
						session.alive = false;
						session.allowed = false;
						session.pending = 0;
						if (session.timer !== null) clearTimeout(session.timer);
						if (globalThis.__DSHM_DEVICE_DISCOVER__ === receive) delete globalThis.__DSHM_DEVICE_DISCOVER__;
						if (panelSession === session) panelSession = null;
					};
				}, []);

				const begin = (invoke) => {
					const session = panelSession;
					if (pending || !session || !session.alive || session.pending) return;
					const page = globalThis.__DSHM_DEVICE_DISCOVER__ && globalThis.__DSHM_DEVICE_DISCOVER__.page;
					if (typeof page !== 'string' || page.length === 0) { setState({ stage: 33, port: 0 }); return; }
					const id = ++nextRequestId;
					session.pending = id;
					setPending(true);
					setState(null);
					let accepted = 'error';
					try {
						const bridges = globalThis.__DSHM_BRIDGES__;
						accepted = invoke(bridges, id, page);
					} catch (_) { accepted = 'error'; }
					if (accepted !== 'ok') {
						session.pending = 0;
						setPending(false);
						setState({ stage: 33, port: 0 });
						return;
					}
					if (session.pending === id) {
						session.timer = setTimeout(() => {
							if (!session.alive || session.pending !== id) return;
							session.pending = 0;
							session.timer = null;
							setPending(false);
							setState({ stage: 33, port: 0 });
						}, REQUEST_TIMEOUT_MS);
					}
				};

				/*
				 * 端口发现（2026-12-07）：**宿主侧发现优先**。
				 * 宿主用 toybox netstat 取全部 LISTEN 端口（不限于 0.0.0.0），再对每个候选做
				 * 一次最小 hdc 握手（回帧头必须是 "HW"）⇒ 只有真正的 hdcd 会被认出来，
				 * 不会把 DSH 宿主端口误当调试端口。它不依赖网页回调注入，比原生桥稳定。
				 * 宿主不可用（极端情况）时才回退原生桥，旧路径保留。
				 */
				const discoverViaHost = async () => {
					if (pending) return false;
					const session = panelSession;
					if (!session || !session.alive) return false;
					const epoch = session.epoch;
					setPending(true);
					setState(null);
					setAuthText('正在查找本机调试端口…');
					let found = 0;
					try {
						const response = await fetch('/dshm-device-control/discover', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result && result.ok === true && validPort(Number(result.port))) found = Number(result.port);
					} catch (_) { found = 0; }
					/* 授权撤销/面板卸载后，迟到的发现结果一律丢弃（与旧的会话回调同口径）。 */
					if (panelSession !== session || !session.alive || session.epoch !== epoch) { setPending(false); return false; }
					if (found > 0) {
						/* 找到即回填输入框（用户要求）：可见文字仍是星号，draft 同步落盘。 */
						setState({ stage: 30, port: found });
						setPortText(String(found));
						editedPort.current = true;
						draft.current.draftPort = found;
						setAuthText('已找到本机调试端口（已回填），可直接授权连接。');
						setPending(false);
						if (pendingAuth.current) { pendingAuth.current = false; void authorizePort(found); }
						return true;
					}
					setPending(false);
					setState({ stage: 31, port: 0 });
					setAuthText(debugHintText(detectNetworkType()));
					pendingAuth.current = false;
					return false;
				};
				const discover = () => { void discoverViaHost(); };

				const probe = () => {
					const value = String(portText || '').trim();
					if (value.length === 0) { discover(); return; }
					const port = Number(value);
					if (!/^[0-9]{1,5}$/.test(value) || !validPort(port)) {
						setAuthText('请输入 1–65535 之间的端口。');
						return;
					}
					begin((bridges, id, page) => (
						bridges !== null && typeof bridges === 'object' && typeof bridges.deviceControlProbe === 'function'
							? bridges.deviceControlProbe(id, page, port) : 'error'
					));
				};
				/*
				 * 授权顺序（2026-12-07 用户要求）：
				 *   ① 先点「授权连接」：没有端口就自动查找，然后走系统 HDC 授权；
				 *      首次会弹“无线调试授权”弹窗，已信任过则宿主直接回授权成功；
				 *   ② 已授权时再点只提示“已授权”，不重复折腾系统弹窗；
				 *   ③ 最后才由用户打开「授权操作」（AI 操作许可）。
				 */
				const authorize = () => {
					if (authBusy || pending) return;
					if (authenticated) { setAuthText('已授权（无需重复授权）。'); return; }
					const manual = Number(portText);
					if (/^[0-9]{1,5}$/.test(portText) && validPort(manual)) { void authorizePort(manual); return; }
					if (state && validPort(state.port)) { void authorizePort(state.port); return; }
					pendingAuth.current = true;
					setAuthText('正在查找本机调试端点并准备授权…');
					discover();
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
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.deviceControlScanQr !== 'function') {
						setRemoteText('当前设备不支持扫码，请粘贴配对 URL');
						return;
					}
					setScanning(true);
					setRemoteText('正在打开扫码…');
					scanGuard(() => { setScanning(false); setRemoteText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对 URL。'); });
					try {
						const accepted = bridge.deviceControlScanQr();
						if (accepted !== 'ok') { clearScanGuard(); setScanning(false); setRemoteText('扫码未启动，可粘贴配对 URL'); }
					} catch (error) {
						clearScanGuard();
						setScanning(false);
						setRemoteText('扫码失败：' + String(error && error.message ? error.message : error) + '；可粘贴配对 URL');
					}
				};
				const disconnectRemote = async () => {
					try {
						const response = await fetch('/dshm-remote/api/disconnect', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
						});
						if (!response.ok) throw new Error('disconnect');
				} catch { setRemoteText('未能断开，请重试。'); return; }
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
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.deviceControlScanQr !== 'function') {
						setOssText('当前设备不支持扫码，请粘贴配对二维码内容。');
						return;
					}
					setScanning(true);
					ossScanPending.current = true;
					setOssText('正在打开扫码…');
					scanGuard(() => { ossScanPending.current = false; setScanning(false); setOssText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对链接。'); });
					try {
						const accepted = bridge.deviceControlScanQr();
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
						if (!active || !result) return;
						if (Array.isArray(result.history)) setHistory(result.history);
						if (result.phase !== 'loading' && result.phase !== 'ready') return;
						return fetch('/dshm-remote/api/resume', { method: 'POST' }).then((response) => response.ok ? response.json() : null).then((resume) => {
							if (active && resume?.ok && typeof resume.url === 'string') setRemoteUrl(resume.url);
						});
					}).catch(() => {});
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
						if (phase === 'ready') { setRemoteText('工作区通道已建立，请在下方操作。'); return; }
						if (phase === 'failed' || phase === 'disconnected' || Date.now() >= deadline) {
							setRemoteText('远程工作区未就绪。请断开后，使用对方新生成的配对码重试。');
							return;
						}
						timer = setTimeout(refresh, 1000);
					};
					void refresh();
					return () => { active = false; clearTimeout(timer); };
				}, [remoteUrl]);
				const toggleConsent = () => {
					const next = !consent;
					setConsent(next);
						setState(null);
						setPending(false);
						setAuthText('');
						pendingAuth.current = false;
						const session = panelSession;
					if (session) {
						session.epoch += 1;
						session.allowed = next;
						session.pending = 0;
						if (session.timer !== null) clearTimeout(session.timer);
						session.timer = null;
					}
				};

				const T = {
					bg: 'var(--dsw-alias-bg-base, #f5f6f8)',
					card: 'var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, #ffffff))',
					stroke: 'var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #e5e7eb))',
					text: 'var(--dsw-alias-label-primary, #1f2328)',
					sub: 'var(--dsw-alias-label-secondary, #6b7280)',
					caption: 'var(--dsw-alias-label-caption, #8a8f98)',
					success: 'var(--dsw-alias-state-success-primary, #2eb872)',
					tertiary: 'var(--dsw-alias-label-tertiary, #b0b4ba)',
					border: 'var(--dsw-alias-border-l2, #e5e7eb)',
					brand: 'var(--dsw-alias-brand-primary, #4d7cfe)',
					onColor: 'var(--dsw-alias-label-on-color, #ffffff)',
					inputBg: 'var(--dsw-alias-bg-layer-1, #f5f6f8)'
				};
				const pageStyle = {
					padding: 20, height: '100%', minHeight: '100%', boxSizing: 'border-box',
					background: T.bg, overflowY: 'auto', WebkitOverflowScrolling: 'touch'
				};
				const cardStyle = {
					maxWidth: 640, margin: '0 auto', background: T.card, border: 'none',
					borderRadius: 'var(--dsw-radius-xl, 20px)', padding: '4px 20px 20px', color: T.text
				};
				const headerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0 4px' };
				const titleStyle = { margin: 0, fontSize: 18, fontWeight: 600, color: T.text };
				const iconButton = {
					border: 0, borderRadius: 'var(--dsw-radius-md, 12px)', background: 'transparent', color: T.sub,
					fontSize: 14, cursor: 'pointer', padding: '6px 8px'
				};
				const closeButton = { ...iconButton, width: 32, height: 32, fontSize: 20, lineHeight: 1 };
				const rowDesc = { margin: '4px 0 0', fontSize: 12, lineHeight: '18px', color: T.sub };
				const sectionLabel = { padding: '12px 0 0', fontSize: 12, lineHeight: '18px', color: T.caption };
				const endpointTextStyle = { margin: '4px 0 10px', fontSize: 13, lineHeight: '19px', color: T.sub };
				const secondaryStyle = {
					flex: 1, height: 40, border: '0.5px solid ' + T.border, borderRadius: 'var(--dsw-radius-md, 12px)',
					background: 'transparent', color: T.text, fontSize: 14, cursor: 'pointer'
				};
				const inputStyle = {
					boxSizing: 'border-box', width: '100%', height: 44, margin: '10px 0', padding: '0 12px',
					border: '0.5px solid ' + T.border, borderRadius: 'var(--dsw-radius-md, 12px)',
					background: T.inputBg, color: T.text, fontSize: 14, outline: 'none'
				};
				const primaryStyle = {
					width: '100%', height: 44, border: 0, borderRadius: 'var(--dsw-radius-lg, 16px)',
					background: 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #4d7cfe))',
					color: T.onColor, fontSize: 15, fontWeight: 500, cursor: 'pointer'
				};
				const hostPrimaryStyle = {
					...primaryStyle, background: '#1769df', color: '#ffffff', fontWeight: 600,
					border: '1px solid #1769df', opacity: 1, WebkitTextFillColor: '#ffffff'
				};
				const form = readForm();
				const localSupported = shellSupportsControl() || mobile(form);
				const canScan = mobile(form) || form === 'tablet';
				/*
				 * 顺序语义（2026-12-07 用户要求）：**授权连接**是第一步（系统无线调试授权），
				 * **授权操作**是最后一步（允许 AI 执行本机操作）。两者不再互相前置依赖。
				 */
				const consentEnabled = authenticated;
				const consentActive = authenticated && consent;
				const connected = authenticated;
				const statusTitle = connected ? '设备已连接' : (authBusy || pending ? '正在连接…' : '尚未连接');
				const statusSub = connected
					? (consentActive ? '当前对话已启用设备操控' : '已授权；开启下方「授权操作」后可使用')
					: '先点「授权连接」完成系统调试授权';
				const statusColor = connected ? T.success : T.tertiary;
				const endpointSummary = connected
					? '本机调试端点已授权。如需让 AI 执行本机操作，请开启下方「授权操作」。'
					: (pending
						? '正在查找本机调试端点…'
						: (state ? endpointText(state) : '点击「授权连接」自动查找本机调试端口并完成系统授权。'));
				const statusRow = jsx('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 10, paddingTop: 12 } },
					jsx('span', { style: { width: 8, height: 8, borderRadius: 4, marginTop: 7, flex: 'none', background: statusColor } }),
					jsx('div', { style: { flex: 1, minWidth: 0 } },
						jsx('div', { style: { fontSize: 15, fontWeight: 600, color: T.text } }, statusTitle),
						jsx('div', { style: rowDesc }, statusSub)
					)
				);
				const consentRow = jsx('button', {
					type: 'button',
					onClick: () => {
						if (!consentEnabled) { setAuthText('请先完成上方「授权连接」。'); return; }
						toggleConsent();
					},
					style: {
						display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between',
						gap: 16, border: 0, borderTop: '0.5px solid ' + T.border, background: 'transparent',
						padding: '10px 0', cursor: consentEnabled ? 'pointer' : 'default', textAlign: 'left',
						opacity: consentEnabled ? 1 : 0.55
					}
				},
					jsx('span', { style: { flex: 1, minWidth: 0 } },
						jsx('span', { style: { display: 'block', fontSize: 14, lineHeight: '20px', fontWeight: 500, color: T.text } }, '授权操作'),
						jsx('span', { style: { display: 'block', marginTop: 4, fontSize: 12, lineHeight: '18px', color: T.sub } }, consentEnabled ? '仅对当前对话生效' : '先完成上方「授权连接」')
					),
					jsx('span', {
						style: {
							width: 44, height: 26, borderRadius: 13, position: 'relative', display: 'inline-block',
							flex: 'none',
							/* 2026-12-07：开启态必须是**深色轨道**（此前用主题 brand 变量，浅色主题下轨道发白，
							   白色旋钮跟着看不出开/关）。这里固定高对比蓝，与「查找端口」按钮同色。 */
							background: consentActive ? '#1769df' : '#c7ccd4',
							transition: 'background 0.2s'
						}
					},
						jsx('span', {
							style: {
								position: 'absolute', top: 3, left: consentActive ? 21 : 3, width: 20, height: 20,
								borderRadius: 10, background: '#ffffff',
								border: consentActive ? '1px solid rgba(255,255,255,0.85)' : '1px solid rgba(0,0,0,0.10)',
								boxShadow: '0 1px 3px rgba(0,0,0,0.28)', transition: 'left 0.2s'
							}
						})
					)
				);
				const localSection = localSupported ? jsx('div', null,
					jsx('div', { style: sectionLabel }, '设备控制'),
					jsx('p', { style: endpointTextStyle }, endpointSummary),
					jsx('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
						jsx('div', { style: { position: 'relative', flex: 1, minWidth: 0 } },
							jsx('input', {
								type: 'text', name: 'dshm-debug-port', inputMode: 'numeric', autoComplete: 'off',
								value: portText, placeholder: '输入调试端口',
									onChange: (event) => {
										editedPort.current = true;
										const raw = event && event.target ? event.target.value : '';
										const value = String(raw || '').replace(/[^0-9]/g, '').slice(0, 5);
										setPortText(value);
										if (!value || validPort(Number(value))) draft.current.draftPort = Number(value);
										else delete draft.current.draftPort;
										setState(null);
										setAuthText('');
										pendingAuth.current = false;
										if (panelSession) {
											panelSession.pending = 0;
											if (panelSession.timer !== null) clearTimeout(panelSession.timer);
											panelSession.timer = null;
										}
										setPending(false);
									},
									onBlur: flushDraft,
								style: {
									...inputStyle, width: '100%', margin: 0,
									color: portText.length > 0 ? 'transparent' : T.text, caretColor: T.text
								}
							}),
							portText.length > 0 ? jsx('span', {
								style: {
									position: 'absolute', left: 12, top: 0, height: 44, lineHeight: '44px',
									letterSpacing: 2, color: T.text, pointerEvents: 'none', fontSize: 14
								}
							}, '*'.repeat(portText.length)) : null
						),
						jsx('button', {
							type: 'button', disabled: pending, onClick: discover,
							style: { ...secondaryStyle, flex: 'none', width: 112 }
						}, pending ? '正在查找…' : '查找端口')
					),
					jsx('button', {
						type: 'button', disabled: authBusy || pending, onClick: authorize,
						style: { ...hostPrimaryStyle, marginTop: 8 }
					}, authBusy ? '正在授权…' : (authenticated ? '已授权' : '授权连接')),
					jsx('details', { style: { ...rowDesc, marginTop: 8, padding: '8px 0', color: T.text } },
						jsx('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 14 } }, '打开无线调试指南'),
						jsx('ol', { style: { ...rowDesc, paddingLeft: 20 } },
							jsx('li', null, '在设备上打开「设置 → 系统 → 开发者选项 → 无线调试」。没有开发者选项时，先在「关于本机」里连续点 7 次版本号开启。'),
							jsx('li', null, '打开无线调试，并让设备与电脑处于同一局域网；系统弹出「允许调试」时选允许。'),
							jsx('li', null, '无线调试端口每次关闭/重开都会变化：点上方「查找端口」重新发现，再点「授权连接」。'),
							jsx('li', null, '首次连接会在设备上弹出授权框，需当场点「允许」；没弹出时检查系统是否拦截，或重开一次无线调试。')
						),
						jsx('p', { style: rowDesc }, '查找端口只连接本机回环 127.0.0.1，不会访问外网，也不会上传任何调试数据。')
					),
					consentRow,
					jsx('label', { style: { ...rowDesc, display: 'block', color: T.text } },
						jsx('input', { type: 'checkbox', checked: autoReconnect, onChange: (event) => { void saveLocalSettings({ autoReconnect: event.target.checked }); } }),
						'启动时尝试重连上次已授权的本机设备'),
					jsx('p', { style: { ...rowDesc, color: T.text, whiteSpace: 'pre-line' } }, authText)
				) : jsx('p', { style: rowDesc }, '当前设备不支持本机操控，可直接使用远程连接。');
				const foldedGuide = (summaryText, paragraphs) => jsx('details', { style: { margin: '4px 0 8px', padding: '4px 0', color: T.text } },
					jsx('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13 } }, summaryText),
					...paragraphs.map((text, index) => jsx('p', { key: index, style: rowDesc }, text)));
				const remoteInner = jsx('div', null,
					jsx('div', { style: sectionLabel }, '远程其他鸿蒙设备'),
					foldedGuide('说明与操作指引', [
						canScan ? '扫码对方「被远程连接」里的二维码，或粘贴配对 URI；扫码失败时可直接粘贴 URL。' : '粘贴对方设备生成的配对 URI。',
						'本方案用于鸿蒙设备之间（DSHM ↔ DSHM）：让对方在其「被远程连接」生成配对码即可，一次配对、端到端加密。',
						'扫码或粘贴对方的配对链接即可，一次配对、端到端加密。'
					]),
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
					foldedGuide('说明与操作指引', [
						'让对方保持打开本面板，用其设备扫码，或将链接粘贴到其「远程连接」。',
						'公网直连不提供穿透或中继；无法入站时继续使用局域网，或让两端接入同一组网 VPN。'
					]),
					hostInfo === null ? jsx('label', { style: { ...rowDesc, display: 'block', color: T.text } },
						jsx('input', { type: 'checkbox', checked: publicMode, disabled: hostBusy, onChange: (event) => setPublicMode(event.target.checked) }),
						'使用公网直连')
						: jsx('p', { style: rowDesc }, hostInfo.mode === 'public' ? '当前模式：公网 TLS 直连' : '当前模式：局域网连接'),
					jsx('details', { style: { ...rowDesc, marginTop: 8, padding: '8px 0', color: T.text } },
						jsx('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 14 } }, '公网访问指南'),
						jsx('ol', { style: { ...rowDesc, paddingLeft: 20 } },
							jsx('li', null, '在被连接设备上准备可入站的公网域名或 IPv6 地址。手机有 IPv6，不代表被连接设备能从公网访问。'),
							jsx('li', null, '准备与该地址匹配的可信 TLS 证书和私钥。勾选「使用公网直连」，填写地址、Hostkit 端口和本机 PEM 文件路径。'),
							jsx('li', null, '只开放 Hostkit 的 TLS 监听端口，不开放 DSH 工作区或无线调试端口。生成新二维码后，用手机切换到移动数据，在「远程连接」扫码或粘贴配对链接。')
						)
					),
					publicMode && hostInfo === null ? jsx('div', null,
						jsx('p', { style: rowDesc }, '填写对方可访问的公网域名或 IPv6 地址，以及本机可信 TLS 证书和私钥的 PEM 文件路径。证书必须匹配地址。'),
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
					jsx('label', { style: { ...rowDesc, display: 'block', color: T.text } },
						jsx('input', { type: 'checkbox', checked: includeToken, onChange: (event) => setIncludeToken(event.target.checked) }),
						'下次生成时包含启动令牌（仅分享给可信设备）'),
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
					style: { position: 'fixed', inset: 0, zIndex: 10010, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', padding: 16 }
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
				const planTabs = jsx('div', { style: { display: 'flex', gap: 8, margin: '4px 0 10px' } },
					...[
						['native', '鸿蒙设备间（原生）'],
						['oss', '开源方案（扫码配对）']
					].map((pair) => jsx('button', {
						key: pair[0], type: 'button',
						onClick: () => setActivePlan(pair[0] === 'oss' ? 'oss' : 'native'),
						style: {
							flex: 1, padding: '9px 10px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer',
							border: '1px solid ' + (activePlan === pair[0] ? '#1769df' : T.border),
							background: activePlan === pair[0] ? '#1769df' : 'transparent',
							color: activePlan === pair[0] ? '#ffffff' : T.text
						}
					}, pair[1]))
				);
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
					jsx('iframe', { referrerPolicy: 'no-referrer', src: remoteUrl, title: '远程工作区',
						style: { width: '100%', flex: 1, minHeight: 0, border: 0, background: T.inputBg } })
				);
				return jsx('section', { style: pageStyle },
					jsx('div', { style: cardStyle },
						jsx('div', { style: headerStyle },
							jsx('h2', { style: titleStyle }, '设备与连接'),
							jsx('button', { type: 'button', 'aria-label': '关闭', onClick: closePanel, style: closeButton }, '×')
						),
						statusRow,
						localSection,
						jsx('div', { style: { height: 1, background: T.border, margin: '16px 0' } }),
						planTabs,
						activePlan === 'native' ? remoteGroup : ossSection,
						jsx('button', {
							type: 'button', onClick: closePanel,
							style: { ...secondaryStyle, width: '100%', flex: 'none', marginTop: 10 }
						}, '完成')
					),
					ossModal
				);
			}

			let controlRegistered = false;
			// 后台传输偏好仅在手机端原生确认后写入，不依赖悬浮球或实况窗开关。
			function transferSnapshot(action) {
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (!bridge || typeof bridge.platformBackgroundTransfer !== 'function') return '';
					const raw = bridge.platformBackgroundTransfer(action);
					return typeof raw === 'string' ? raw : '';
				} catch (_) { return ''; }
			}
			function transferRow(raw, styles) {
				if (!raw) return null;
				let state;
				try { state = JSON.parse(raw); } catch (_) { return null; }
				if (!state || typeof state.enabled !== 'boolean') return null;
				const labels = new Map([['granted', '系统已批准'], ['denied', '申请未成功'],
					['stopped', '用户已停止'], ['cancelled', '系统已取消']]);
				const event = labels.get(state.event);
				const recent = event && Number.isFinite(state.at) && state.at > 0
					? '最近一次后台事件 · ' + new Date(state.at).toLocaleTimeString() + ' · ' + event : '';
				return jsx('button', { type: 'button', role: 'switch', 'aria-checked': state.enabled,
					onClick: () => { transferSnapshot('change'); }, style: styles.row },
					jsx('span', { style: { flex: 1, minWidth: 0 } },
						jsx('span', { style: styles.rowTitle }, '后台继续任务'),
						jsx('span', { style: styles.rowDesc }, state.enabled
							? '切到后台时，为运行中的会话申请数据传输任务。实际运行受系统调度影响。'
							: '已关闭。切到后台后，回复可能暂停或中断。'),
						recent ? jsx('span', { style: styles.rowDesc }, recent) : null
					),
					jsx('span', { style: { ...styles.track, background: state.enabled ? '#1769df' : '#c7ccd4' } },
						jsx('span', { style: { ...styles.knob, left: state.enabled ? 21 : 3 } }))
				);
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
				/* 实况窗开关（2026-12-11，issue #32）：与悬浮球同面板同口径，写宿主 settings。 */
				const [liveView, setLiveView] = React.useState(false);
				const [lvBusy, setLvBusy] = React.useState(false);
				const [ocrBusy, setOcrBusy] = React.useState(false);
				const [ocrText, setOcrText] = React.useState('');
				const ocrPage = React.useRef('');
				const ocrSeq = React.useRef(0);
				const [text, setText] = React.useState('');
				const last = React.useRef('');
				const styles = {
					page: { padding: 20, height: '100%', minHeight: '100%', boxSizing: 'border-box', background: 'var(--dsw-alias-bg-base, #f5f6f8)', overflowY: 'auto' },
					card: { maxWidth: 640, margin: '0 auto', background: 'var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, #ffffff))', borderRadius: 'var(--dsw-radius-xl, 20px)', padding: '20px', color: 'var(--dsw-alias-label-primary, #1f2328)' },
					label: { fontSize: 12, fontWeight: 600, letterSpacing: 1, color: 'var(--dsw-alias-label-secondary, #6b7280)' },
					line: { marginTop: 6, fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary, #6b7280)' },
					title: { marginTop: 10, fontSize: 18, fontWeight: 700 },
					row: { display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 16, border: 0, borderTop: '0.5px solid var(--dsw-alias-border-l2, #e5e7eb)', background: 'transparent', padding: '12px 0', cursor: busy ? 'default' : 'pointer', textAlign: 'left', opacity: busy ? 0.6 : 1 },
					rowTitle: { display: 'block', fontSize: 14, fontWeight: 500 },
					rowDesc: { display: 'block', marginTop: 4, fontSize: 12, color: 'var(--dsw-alias-label-secondary, #6b7280)' },
					track: { width: 44, height: 26, borderRadius: 13, position: 'relative', display: 'inline-block', flex: 'none', background: enabled ? '#1769df' : '#c7ccd4', transition: 'background 0.2s' },
					knob: { position: 'absolute', top: 3, left: enabled ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: '#ffffff', border: enabled ? '1px solid rgba(255,255,255,0.85)' : '1px solid rgba(0,0,0,0.10)', boxShadow: '0 1px 3px rgba(0,0,0,0.28)', transition: 'left 0.2s' },
				};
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
					setLiveView(s.liveViewEnabled === true);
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
						outline: String(current).toLowerCase() === color.toLowerCase() ? '2px solid #1769df' : '1px solid rgba(0,0,0,0.18)',
						outlineOffset: 1,
					},
				});
				const hexInputStyle = { width: 92, height: 30, borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)', background: 'transparent', color: 'inherit', fontFamily: 'monospace', fontSize: 13, padding: '0 8px', boxSizing: 'border-box' };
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
				const saveLiveView = async (value) => {
					setLvBusy(true);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ liveViewEnabled: value === true })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setLiveView(result.liveViewEnabled === true);
						setText(result.liveViewEnabled === true ? '已开启：任务执行时系统状态栏胶囊/通知中心会显示进度（需系统实况窗开关与权益）。' : '已关闭实况窗。');
					} catch (error) {
						setText('实况窗设置保存失败：' + String(error && error.message ? error.message : error));
					} finally {
						setLvBusy(false);
					}
				};
				const runOcr = () => {
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.platformOcrStart !== 'function') {
						setText('当前设备不支持图片文字识别');
						return;
					}
					if (!ocrPage.current) { setText('识别通道未就绪'); return; }
					const id = ++ocrSeq.current;
					setOcrBusy(true);
					setOcrText('');
					setText('');
					try {
						const accepted = bridge.platformOcrStart(id, ocrPage.current);
						if (accepted !== 'ok') { setOcrBusy(false); setText('识别未启动，可重试'); }
					} catch (error) {
						setOcrBusy(false);
						setText('识别失败：' + String(error && error.message ? error.message : error));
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
				return jsx('div', { style: styles.page },
					jsx('div', { style: styles.card },
						jsx('div', { style: styles.label }, '鸿蒙特性设置'),
						jsx('div', { style: styles.title }, title),
						jsx('div', { style: styles.line }, content.length > 0 ? content : '当前没有执行中的任务'),
						jsx('div', { style: styles.line }, '状态：' + phaseText + ' · 执行中 ' + running + ' 个会话 · 待授权 ' + waiting + ' 个'),
						transferRow(transfer, styles),
						jsx('button', { type: 'button', onClick: toggle, disabled: busy, style: styles.row },
							jsx('span', { style: { flex: 1, minWidth: 0 } },
								jsx('span', { style: styles.rowTitle }, '开启悬浮球'),
								jsx('span', { style: styles.rowDesc }, '在其他应用上方显示 DSHM 任务状态；点击闪控球回到 DSHM')
							),
							jsx('span', { style: styles.track }, jsx('span', { style: styles.knob }))
						),
						jsx('button', { type: 'button', onClick: () => { void saveLiveView(!liveView); }, disabled: lvBusy, style: { ...styles.row, opacity: lvBusy ? 0.6 : 1 } },
							jsx('span', { style: { flex: 1, minWidth: 0 } },
								jsx('span', { style: styles.rowTitle }, '开启实况窗'),
								jsx('span', { style: styles.rowDesc }, '任务执行时在系统状态栏胶囊/锁屏/通知中心显示进度；点击回到 DSHM。需系统实况窗开关打开（部分设备需 AGC 权益，未获批时自动隐藏）')
							),
							jsx('span', { style: { ...styles.track, background: liveView ? '#1769df' : '#c7ccd4' } }, jsx('span', { style: { ...styles.knob, left: liveView ? 21 : 3 } }))
						),
						jsx('div', { style: { ...styles.row, flexDirection: 'column', alignItems: 'stretch' } },
							jsx('span', { style: styles.rowTitle }, '配色'),
							jsx('span', { style: styles.rowDesc }, '点击色块即可修改（当前选中项有蓝框）；也可以直接填 #RRGGBB'),
							jsx('div', { style: { display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' } },
								...BG_SWATCHES.map((color) => swatch('bgColor', color, bgColor)),
								jsx('input', { type: 'text', value: bgColor, maxLength: 7, title: '背景色（#RRGGBB）', onChange: (event) => { const v = String(event && event.target ? event.target.value : ''); if (/^#[0-9a-fA-F]{6}$/.test(v)) void saveColor('bgColor', v); }, style: hexInputStyle })
							),
							jsx('span', { style: { ...styles.rowDesc, marginTop: 10 } }, '文字色'),
							jsx('div', { style: { display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', alignItems: 'center' } },
								...FG_SWATCHES.map((color) => swatch('fgColor', color, fgColor)),
								jsx('input', { type: 'text', value: fgColor, maxLength: 7, title: '文字色（#RRGGBB）', onChange: (event) => { const v = String(event && event.target ? event.target.value : ''); if (/^#[0-9a-fA-F]{6}$/.test(v)) void saveColor('fgColor', v); }, style: hexInputStyle })
							)
						),
						jsx('div', { style: { ...styles.row, flexDirection: 'column', alignItems: 'stretch' } },
							jsx('span', { style: styles.rowTitle }, '透明度'),
							jsx('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 } },
								jsx('input', { type: 'range', min: '10', max: '100', step: '5', value: String(opacity), onChange: (event) => { void saveOpacity(event && event.target ? event.target.value : 100); }, style: { flex: 1, minWidth: 0 } }),
								jsx('span', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary, #6b7280)', width: 44, textAlign: 'right', flex: 'none' } }, opacity + '%')
							),
							jsx('span', { style: styles.rowDesc }, '10%–100%；系统不支持半透明时会自动按不透明显示')
						),
						jsx('button', { type: 'button', onClick: () => { void savePrivacy(!privacy); }, style: styles.row },
							jsx('span', { style: { flex: 1, minWidth: 0 } },
								jsx('span', { style: styles.rowTitle }, '会话防截屏'),
								jsx('span', { style: styles.rowDesc }, '开启后系统截屏/录屏将显示黑屏（隐私保护）')
							),
							jsx('span', { style: { ...styles.track, background: privacy ? '#1769df' : '#c7ccd4' } }, jsx('span', { style: { ...styles.knob, left: privacy ? 21 : 3 } }))
						),
						jsx('div', { style: { ...styles.row, flexDirection: 'column', alignItems: 'stretch' } },
							jsx('span', { style: styles.rowTitle }, '图片文字识别'),
							jsx('span', { style: styles.rowDesc }, '从相册选一张图，识别其中文字（端侧识别，不上传）'),
							jsx('button', { type: 'button', onClick: runOcr, disabled: ocrBusy, style: { marginTop: 10, height: 38, borderRadius: 10, border: '0', background: '#1769df', color: '#ffffff', fontWeight: 600, fontSize: 14, cursor: 'pointer', opacity: ocrBusy ? 0.6 : 1 } },
								ocrBusy ? '正在识别…' : '选择图片并识别'),
							ocrText.length > 0 ? jsx('div', { style: { marginTop: 10 } },
								jsx('textarea', { readOnly: true, value: ocrText, style: { width: '100%', minHeight: 88, maxHeight: 200, boxSizing: 'border-box', borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)', background: 'var(--dsw-alias-bg-layer-1, #f5f6f8)', color: 'inherit', fontSize: 13, lineHeight: '20px', padding: 8, resize: 'vertical' } }),
								jsx('button', { type: 'button', onClick: copyOcr, style: { marginTop: 8, height: 34, borderRadius: 9, border: '1px solid #1769df', background: 'transparent', color: '#1769df', fontWeight: 600, fontSize: 13, cursor: 'pointer' } }, '复制识别结果')
							) : null
						),
						jsx('p', { style: styles.line }, '说明：上面显示会话标题、下面显示任务状态/时间；点击球回 DSHM；不支持把文件拖到球上。部分设备或系统版本不支持时会自动隐藏。'),
						text.length > 0 ? jsx('p', { style: styles.line }, text) : null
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
					const bridge = globalThis.__DSHM_BRIDGES__;
					const form = bridge !== null && typeof bridge === 'object'
						&& typeof bridge.platformForm === 'function' ? bridge.platformForm() : '';
					return typeof form === 'string' ? form : '';
				} catch (_) { return ''; }
			};
			const shellSupportsControl = () => {
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					return bridge !== null && typeof bridge === 'object'
						&& typeof bridge.deviceControlDiscover === 'function';
				} catch (_) { return false; }
			};
			const mobile = (form) => form === 'phone' || form === 'foldable';
			// 三端统一入口：桌面/平板也需要“远程连接”，所以不再按形态闸门注册。
			registerControl();
		}

		const inject = ['slots', 'layout'];
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
