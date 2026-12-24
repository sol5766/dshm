window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-user-extensions",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

		/**
		 * 设置面板里的「技能与命令」分区。
		 *
		 * 数据面走同源 fetch（宿主 hostcore/app/dshm-extensions.cjs 的 /dshm-ext/*）：
		 *   GET  /dshm-ext/list
		 *   POST /dshm-ext/save-skill      {name, description, whenToUse, body, originalName?} 或 {raw}
		 *   POST /dshm-ext/delete-skill    {name}
		 *   POST /dshm-ext/save-command    {name, description, body, originalName?} 或 {raw}
		 *   POST /dshm-ext/delete-command  {name}
		 *
		 * 技能写入 $DSH_HOME/skills，上游 dsh-skill-filesystem 发现；命令写入 $DSH_HOME/commands，
		 * 由 dshm-user-commands 插件注册进上游 commands（约 2 秒轮询变化）。
		 */
		const PKG = '@deepseek-ai/dshm-user-extensions';
		const CSS_TAG = PKG + '/UserExtensions.module.css';
		const NS = 'settings.userextensions';
		const h = React.createElement;

		const CSS = [
			'.dshmExt{display:flex;flex-direction:column;gap:16px;padding:4px 0 20px;color:var(--dsw-alias-label-primary);font-size:14px}',
			'.dshmExtHint{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
			'.dshmExtCard{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}',
			'.dshmExtCardHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}',
			'.dshmExtCardHead strong{font-size:15px;font-weight:600}',
			'.dshmExtRow{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:10px;background:var(--dsw-alias-bg-l3, rgba(127,127,127,.08))}',
			'.dshmExtRowHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
			'.dshmExtRowName{font-weight:600;font-size:13px}',
			'.dshmExtBadge{font-size:11px;padding:1px 7px;border-radius:9px;background:rgba(127,127,127,.16);color:var(--dsw-alias-label-secondary)}',
			'.dshmExtRowDesc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}',
			'.dshmExtRowMeta{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
			'.dshmExtActions{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap}',
			'.dshmExt button{border:0;border-radius:16px;padding:5px 12px;min-height:30px;font:inherit;font-size:12px;cursor:pointer;background:rgba(127,127,127,.16);color:inherit}',
			'.dshmExt button.primary{background:#145bc2;color:#fff}',
			'.dshmExt button.danger{color:#c62828}',
			'.dshmExt button:disabled{opacity:.5;cursor:default}',
			'.dshmExtForm{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;border:1px dashed var(--dsw-alias-border-l2)}',
			'.dshmExtForm label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
			'.dshmExtForm input,.dshmExtForm textarea{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l2,#8886);border-radius:8px;padding:8px;font:inherit;font-size:13px;line-height:1.5;color:inherit;background:transparent}',
			'.dshmExtForm textarea{min-height:84px;resize:vertical}',
			'.dshmExtError{margin:0;color:#c62828;font-size:12px;white-space:pre-wrap}',
			'.dshmExtNotice{margin:0;color:#2e7d32;font-size:12px;white-space:pre-wrap}',
			'.dshmDevGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}',
			'.dshmDevCard{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:3px;min-width:0}',
			'.dshmDevLabel{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
			'.dshmDevValue{font-size:13px;font-weight:600;overflow-wrap:anywhere}',
			'.dshmDevDetail{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
			'.dshmDevOk{color:#2e7d32}.dshmDevFail{color:#c62828}'
		].join('');

		function request(path, options) {
			return fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {}))
				.then((response) => response.json().catch(() => null).then((body) => {
					if (!response.ok || !body || body.ok !== true) {
						const message = body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`;
						throw new Error(message);
					}
					return body;
				}));
		}

		function post(path, body) {
			return request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
		}

		function emptySkillForm() {
			return { originalName: '', name: '', description: '', whenToUse: '', body: '' };
		}

		function emptyCommandForm() {
			return { originalName: '', name: '', description: '', body: '' };
		}

		function readForm() {
			try {
				const compat = globalThis.__DSHM_COMPAT__;
				if (!compat || typeof compat.call !== 'function') return '';
				const result = compat.call('platformForm');
				return result.ok === true && typeof result.value === 'string' ? result.value : '';
			} catch (_) { return ''; }
		}

		/**
		 * PC / 2in1 专属「开发环境」诊断分区（仅 desktop 注册；手机/平板不显示）。
		 * 数据来自 Host /dshm-pc-env/status；刷新按钮 POST /dshm-pc-env/refresh（同源）。
		 */
		function DevEnvSection() {
			const [data, setData] = React.useState(null);
			const [error, setError] = React.useState('');
			const [notice, setNotice] = React.useState('');
			const [busy, setBusy] = React.useState(false);
			const load = React.useCallback(() => request('/dshm-pc-env/status').then((result) => {
				setData(result);
				setError('');
			}).catch((failure) => setError(String(failure && failure.message ? failure.message : failure))), []);
			React.useEffect(() => { void load(); }, [load]);
			const refresh = () => {
				if (busy) return;
				setBusy(true); setError(''); setNotice('');
				request('/dshm-pc-env/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
					.then(() => { setNotice('已刷新登录 shell 环境、工具链探针、权限读数与包装器。'); return load(); })
					.catch((failure) => setError(String(failure && failure.message ? failure.message : failure)))
					.finally(() => setBusy(false));
			};
			const tc = data && data.toolchain ? data.toolchain : null;
			const shell = data && data.shellEnv ? data.shellEnv : null;
			const perms = data && data.permissions ? data.permissions : (tc && tc.permissions ? tc.permissions : null);
			const permReady = Boolean(perms && perms.fresh === true);
			const permDetail = (text) => permReady
				? text
				: (perms && perms.available ? '权限探针已过期（30 秒内无心跳）；请点击刷新或确认应用主进程正在运行'
					: '等待主进程写入权限探针（permission-probe.json）');
			const permValue = (value) => !perms ? '尚未探测' : (!perms.fresh ? '探针未就绪' : (value ? '已授权' : '未授权'));
			const wrappers = data && data.wrappers && Array.isArray(data.wrappers.wrappers) ? data.wrappers.wrappers : [];
			const card = (label, value, detail, ok) => h('div', { className: 'dshmDevCard', key: label },
				h('div', { className: 'dshmDevLabel' }, label),
				h('div', { className: 'dshmDevValue ' + (ok === true ? 'dshmDevOk' : ok === false ? 'dshmDevFail' : '') }, value),
				detail ? h('div', { className: 'dshmDevDetail' }, detail) : null);
			const toolCard = (label, item, extra) => {
				if (!item) return card(label, '尚未探测', '启动后约数秒自动完成；可点击刷新', null);
				const probe = item.probe || {};
				const ok = item.exists === false ? false : (probe.ok === true || item.readable === true && probe.ok === undefined);
				const ver = item.version ? ' v' + item.version : '';
				const detail = (probe.ok === false ? (probe.detail || probe.error || probe.errorCode || '执行失败') : '')
					|| (item.auth ? '登录状态：' + item.auth.state + (item.auth.note ? '（' + item.auth.note + '）' : '') : '')
					|| (extra || '');
				return card(label, ok ? ('可用' + ver) : ('不可用' + ver), detail, ok);
			};
			const sdk = tc ? tc.sdk : null;
			return h('div', { className: 'dshmExt' },
				error ? h('p', { className: 'dshmExtError', role: 'alert' }, error) : null,
				notice ? h('p', { className: 'dshmExtNotice', role: 'status' }, notice) : null,
				h('div', { className: 'dshmExtCard' },
					h('div', { className: 'dshmExtCardHead' },
						h('strong', null, '开发环境（PC / 2in1）'),
						h('button', { type: 'button', className: 'primary', disabled: busy, onClick: refresh }, busy ? '刷新中…' : '刷新环境与探针')),
					h('p', { className: 'dshmExtHint' }, '诊断登录 shell 快照、DevEco CLT、devecocli 签名状态、Harmonybrew、PC 开发权限与运行时包装器；刷新会重新捕获 .zshenv / .zshrc、重跑探针并读取权限心跳。'),
					shell ? card('登录 shell 环境',
						shell.ok ? ('已加载（' + (shell.source || 'unknown') + '）') : '未加载',
						(shell.snapshot && shell.snapshot.capturedAt ? '捕获于 ' + shell.snapshot.capturedAt + '；' : '')
							+ (shell.applied && shell.applied.length ? '已合并：' + shell.applied.join('、') : '')
							+ (shell.error ? '；' + shell.error : ''),
						shell.ok === true) : null,
					h('div', { className: 'dshmDevGrid' },
						card('ALLOW_USE_BM', permValue(perms && perms.allowUseBm),
							permDetail('ohos.permission.ALLOW_USE_BM · bm 本地构建产物安装、更新、查询与清缓存'),
							perms ? (perms.fresh ? perms.allowUseBm === true : null) : null),
						card('LOCAL_DEBUG_OTHER_APPS', permValue(perms && perms.localDebugOtherApps),
							permDetail('ohos.permission.LOCAL_DEBUG_OTHER_APPS · aa 启动/停止本机 Ability 调试（海泰浏览器登录、BrowserUSE）'),
							perms ? (perms.fresh ? perms.localDebugOtherApps === true : null) : null),
						toolCard('CLT node', tc ? tc.node : null),
						toolCard('hvigor', tc ? tc.hvigor : null),
						toolCard('ohpm', tc ? tc.ohpm : null),
						toolCard('devecocli', tc ? tc.devecocli : null),
						card('SDK', sdk ? (sdk.apiVersion ? 'API ' + sdk.apiVersion : '未识别') : '尚未探测',
							sdk ? ((sdk.version || '') + (sdk.source ? ' · ' + sdk.source : '') + (sdk.error ? ' · ' + sdk.error : '')) : '', sdk ? Boolean(sdk.apiVersion) : null),
						card('Harmonybrew', tc && tc.brew && tc.brew.exists ? '已发现' : (tc ? '未发现' : '尚未探测'),
							tc && tc.brew ? (tc.brew.prefix + (tc.brew.bin ? ' · bin ' + tc.brew.bin.entryCount + ' 项 / 可执行 ' + tc.brew.bin.executableCount : '')) : '', tc && tc.brew ? tc.brew.exists : null),
						card('hdc', tc && tc.hdc ? (tc.hdc.available ? '已有包装器/命令' : '未检测到') : '尚未探测', tc && tc.hdc ? tc.hdc.note : '', tc && tc.hdc ? tc.hdc.available : null)
					),
					wrappers.length > 0 ? h('div', null,
						h('div', { className: 'dshmExtRowName', style: { marginBottom: '6px' } }, '运行时包装器'),
						h('div', { className: 'dshmDevGrid' },
							...wrappers.map((item) => {
								const probe = item.probe || null;
								return card('/' + item.name,
									!item.available ? '未生成' : (probe ? (probe.ok ? '可用' + (probe.version ? ' · ' + probe.version : '') : '执行失败') : '已生成（待探测）'),
									probe && !probe.ok ? (probe.detail || probe.error || '') : (item.toolPath || ''),
									!item.available ? false : (probe ? probe.ok === true : null));
							}))) : null,
					h('p', { className: 'dshmExtHint' }, '包装器位于应用 bin 目录，仅 PC 生效；手机 / 平板不注册该分区。') )
			);
		}

		function UserExtensionsSection() {
			const [data, setData] = React.useState(null);
			const [error, setError] = React.useState('');
			const [notice, setNotice] = React.useState('');
			const [busy, setBusy] = React.useState(false);
			const [skillForm, setSkillForm] = React.useState(null);
			const [commandForm, setCommandForm] = React.useState(null);
			const [importText, setImportText] = React.useState('');

			const reload = React.useCallback(() => {
				return request('/dshm-ext/list').then((result) => {
					setData(result);
					setError('');
				}).catch((failure) => setError(String(failure && failure.message ? failure.message : failure)));
			}, []);

			React.useEffect(() => { void reload(); }, [reload]);

			const run = (promise, successText) => {
				if (busy) return;
				setBusy(true);
				setError('');
				setNotice('');
				promise.then(() => {
					setNotice(successText);
					return reload();
				}).catch((failure) => setError(String(failure && failure.message ? failure.message : failure)))
					.finally(() => setBusy(false));
			};

			const submitSkill = (event) => {
				if (event) event.preventDefault();
				if (!skillForm) return;
				const payload = {
					name: skillForm.name.trim(),
					description: skillForm.description,
					whenToUse: skillForm.whenToUse,
					body: skillForm.body
				};
				if (skillForm.originalName) payload.originalName = skillForm.originalName;
				run(post('/dshm-ext/save-skill', payload).then((result) => {
					setSkillForm(null);
					return result;
				}), `技能 ${skillForm.name.trim()} 已保存。新技能由上游技能提供方自动发现。`);
			};

			const submitCommand = (event) => {
				if (event) event.preventDefault();
				if (!commandForm) return;
				const payload = {
					name: commandForm.name.trim(),
					description: commandForm.description,
					body: commandForm.body
				};
				if (commandForm.originalName) payload.originalName = commandForm.originalName;
				run(post('/dshm-ext/save-command', payload).then((result) => {
					setCommandForm(null);
					return result;
				}), `命令 /${commandForm.name.trim()} 已保存。约 2 秒内出现在斜杠命令菜单。`);
			};

			const importSkill = () => {
				const raw = importText.trim();
				if (!raw) { setError('请先粘贴完整的 SKILL.md 内容'); return; }
				run(post('/dshm-ext/save-skill', { raw }).then((result) => {
					setImportText('');
					return result;
				}), '已导入 SKILL.md。');
			};

			const removeSkill = (skill) => {
				if (!window.confirm(`删除用户技能 ${skill.name}？内置技能不可删除。`)) return;
				run(post('/dshm-ext/delete-skill', { name: skill.name }), `已删除技能 ${skill.name}`);
			};

			const removeCommand = (command) => {
				if (!window.confirm(`删除用户命令 /${command.name}？`)) return;
				run(post('/dshm-ext/delete-command', { name: command.name }), `已删除命令 /${command.name}`);
			};

			const skills = data && Array.isArray(data.skills) ? data.skills : [];
			const commands = data && Array.isArray(data.commands) ? data.commands : [];

			const skillEditor = skillForm ? h('form', { className: 'dshmExtForm', onSubmit: submitSkill },
				h('label', null, '技能名（小写字母/数字/_/-）',
					h('input', { value: skillForm.name, disabled: busy, placeholder: 'my-skill',
						onChange: (event) => setSkillForm({ ...skillForm, name: event.target.value }) })),
				h('label', null, 'description（什么时候用这个技能，越具体越容易触发）',
					h('textarea', { value: skillForm.description, disabled: busy,
						onChange: (event) => setSkillForm({ ...skillForm, description: event.target.value }) })),
				h('label', null, 'whenToUse（可选：补充触发条件）',
					h('textarea', { value: skillForm.whenToUse, disabled: busy,
						onChange: (event) => setSkillForm({ ...skillForm, whenToUse: event.target.value }) })),
				h('label', null, '技能正文（Markdown 指令；可引用工作区文件与工具）',
					h('textarea', { value: skillForm.body, disabled: busy, style: { minHeight: '160px' },
						onChange: (event) => setSkillForm({ ...skillForm, body: event.target.value }) })),
				h('div', { className: 'dshmExtActions', style: { marginLeft: 0 } },
					h('button', { type: 'submit', className: 'primary', disabled: busy }, skillForm.originalName ? '保存修改' : '创建技能'),
					h('button', { type: 'button', disabled: busy, onClick: () => setSkillForm(null) }, '取消'))
			) : null;

			const commandEditor = commandForm ? h('form', { className: 'dshmExtForm', onSubmit: submitCommand },
				h('label', null, '命令名（不含斜杠；小写字母/数字/_-）',
					h('input', { value: commandForm.name, disabled: busy, placeholder: 'review',
						onChange: (event) => setCommandForm({ ...commandForm, name: event.target.value }) })),
				h('label', null, 'description（斜杠菜单里显示的说明）',
					h('textarea', { value: commandForm.description, disabled: busy,
						onChange: (event) => setCommandForm({ ...commandForm, description: event.target.value }) })),
				h('label', null, '提示词正文（用 $ARGUMENTS 代表 /命令 后面的输入）',
					h('textarea', { value: commandForm.body, disabled: busy, style: { minHeight: '120px' },
						onChange: (event) => setCommandForm({ ...commandForm, body: event.target.value }) })),
				h('div', { className: 'dshmExtActions', style: { marginLeft: 0 } },
					h('button', { type: 'submit', className: 'primary', disabled: busy }, commandForm.originalName ? '保存修改' : '创建命令'),
					h('button', { type: 'button', disabled: busy, onClick: () => setCommandForm(null) }, '取消'))
			) : null;

			return h('div', { className: 'dshmExt' },
				error ? h('p', { className: 'dshmExtError', role: 'alert' }, error) : null,
				notice ? h('p', { className: 'dshmExtNotice', role: 'status' }, notice) : null,
				h('div', { className: 'dshmExtCard' },
					h('div', { className: 'dshmExtCardHead' },
						h('strong', null, `技能（${skills.length}）`),
						h('button', { type: 'button', className: 'primary', disabled: busy || !data,
							onClick: () => setSkillForm(emptySkillForm()) }, '新建技能')),
					h('p', { className: 'dshmExtHint' }, '内置 ohos-* 技能只读；用户技能保存在应用数据目录的 dsh/home/skills/，由上游技能系统自动发现。工作区专属技能可手动放到 <工作区>/.dsh/skills/。'),
					skillEditor,
					skills.length === 0 ? h('p', { className: 'dshmExtHint' }, data ? '还没有技能。' : '正在读取…') : null,
					skills.map((skill) => h('div', { className: 'dshmExtRow', key: 'skill:' + skill.name },
						h('div', { className: 'dshmExtRowHead' },
							h('span', { className: 'dshmExtRowName' }, skill.name),
							h('span', { className: 'dshmExtBadge' }, skill.source === 'builtin' ? '内置' : '用户'),
							skill.error ? h('span', { className: 'dshmExtBadge' }, '解析异常') : null,
							skill.source !== 'builtin' ? h('div', { className: 'dshmExtActions' },
								h('button', { type: 'button', disabled: busy, onClick: () => setSkillForm({
									originalName: skill.name, name: skill.name, description: skill.description || '',
									whenToUse: skill.whenToUse || '', body: skill.body || ''
								}) }, '编辑'),
								h('button', { type: 'button', className: 'danger', disabled: busy, onClick: () => removeSkill(skill) }, '删除')
							) : null),
						skill.description ? h('div', { className: 'dshmExtRowDesc' }, skill.description) : null,
						skill.whenToUse ? h('div', { className: 'dshmExtRowMeta' }, '适用：' + skill.whenToUse) : null,
						skill.error ? h('div', { className: 'dshmExtError' }, skill.error) : null
					)),
					h('div', { className: 'dshmExtForm' },
						h('label', null, '导入 SKILL.md（粘贴完整 Markdown；frontmatter 需含 name 与 description）',
							h('textarea', { value: importText, disabled: busy, style: { minHeight: '110px' },
								placeholder: '---\nname: my-skill\ndescription: ...\nwhenToUse: ...\n---\n# ...',
								onChange: (event) => setImportText(event.target.value) })),
						h('div', { className: 'dshmExtActions', style: { marginLeft: 0 } },
							h('button', { type: 'button', className: 'primary', disabled: busy || importText.trim().length === 0, onClick: importSkill }, '导入为技能')))
				),
				h('div', { className: 'dshmExtCard' },
					h('div', { className: 'dshmExtCardHead' },
						h('strong', null, `命令（${commands.length}）`),
						h('button', { type: 'button', className: 'primary', disabled: busy || !data,
							onClick: () => setCommandForm(emptyCommandForm()) }, '新建命令')),
					h('p', { className: 'dshmExtHint' }, '用户命令保存在 dsh/home/commands/*.md。输入 /命令名 触发，正文里的 $ARGUMENTS 会替换为后面的输入；内置命令（/goal /compact 等）不可覆盖，重名会被跳过。命令名只能是扁平小写名，不支持冒号嵌套。'),
					commandEditor,
					commands.length === 0 ? h('p', { className: 'dshmExtHint' }, data ? '还没有用户命令。' : '正在读取…') : null,
					commands.map((command) => h('div', { className: 'dshmExtRow', key: 'command:' + command.name },
						h('div', { className: 'dshmExtRowHead' },
							h('span', { className: 'dshmExtRowName' }, '/' + command.name),
							h('span', { className: 'dshmExtBadge' }, '用户'),
							command.error ? h('span', { className: 'dshmExtBadge' }, '解析异常') : null,
							h('div', { className: 'dshmExtActions' },
								h('button', { type: 'button', disabled: busy, onClick: () => setCommandForm({
									originalName: command.name, name: command.name, description: command.description || '', body: command.body || ''
								}) }, '编辑'),
								h('button', { type: 'button', className: 'danger', disabled: busy, onClick: () => removeCommand(command) }, '删除'))),
						command.description ? h('div', { className: 'dshmExtRowDesc' }, command.description) : null,
						command.error ? h('div', { className: 'dshmExtError' }, command.error) : null
					))
				),
				h('p', { className: 'dshmExtHint' }, '技能文件目录：' + (data ? data.skillsDir : '…') + ' · 命令目录：' + (data ? data.commandsDir : '…'))
			);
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
				id: 'dshm-user-extensions',
				order: 55,
				label: () => '技能与命令',
				locale: NS
			}, UserExtensionsSection)), 'dshm-user-extensions: settings section');
			if (readForm() === 'desktop') {
				ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
					name: 'settings.section',
					id: 'dshm-dev-env',
					order: 56,
					label: () => '开发环境',
					locale: NS
				}, DevEnvSection)), 'dshm-user-extensions: dev env settings section (desktop only)');
			}
		}

		const inject = ['slots'];
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
