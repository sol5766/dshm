window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-office-system-preview",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
/**
 * DSHM 端侧的 Office **系统预览** 插件 —— 浏览器半边。
 *
 * ── 为什么需要它（缺口的事实，已核实）──────────────────────
 * · 侧栏文档预览的实现选择在
 *   `@deepseek-ai/dsh-client-ui-sidebar-documentpreview/lib/client.js:604-618`：
 *   `candidates = matchingDocumentPreviews(definitions, file.path)`，`selected = candidates[0]`。
 *   而 `matchingDocumentPreviews`（`:286-293`）的排序键是
 *   `right.rank - left.rank || right.length - left.length || left.order - right.order`，
 *   其中 `rank = definition.priority === "builtin" ? 0 : 1`（`:291`）
 *   ⇒ **一个 `priority` 非 `builtin` 的同后缀实现，一定排在内置实现前面**。
 * · 内置 office 实现（`:5639-5699`，id `…/office`，`extensions = ["doc","docx","ppt","pptx"]`）
 *   的读取函数是一个恒 reject 的桩：`:5652 let read = unavailable;`，只有
 *   `:5700 ctx.inject(["remote","remote.officeToPdf","remote.workspaceFiles"], …)`
 *   完备后才会被换成真实现——而 `remote.officeToPdf` 的宿主提供者
 *   `@deepseek-ai/libreoffice-kit` 的 `resolveEngine()`（`lib/index.js:1267`）在
 *   `openharmony-arm64` 上直接 `:1288 throw new Error(\`Unsupported LibreOfficeKit host: …\`)`
 *   ⇒ 结构性不可达。结果就是用户看到的
 *   `Office 预览不可用。请在运行 DeepSeek Harness 的主机上启用文档预览服务。`
 *   （zh 字典 `:5112`），外加「一直渲染中」——因为内置实现用的是 `loading:"renderer"`
 *   （`:5661`），而 renderer 模式下正文只在 `content !== void 0` 时才渲染，
 *   桩永远不产出内容，正文区于是长期空转。
 *
 * ── 本插件做什么 ──────────────────────────────────────────
 * 认领 `doc/docx/ppt/pptx` 四个后缀（`priority` 非 `builtin` ⇒ 一定赢 `candidates[0]`），
 * 用 `loading:"bytes-complete"` 让侧栏先把文件整读一遍（`readBytes`，上限 32 MiB，
 * 见 `@deepseek-ai/dsh-api-workspace-files/lib/index.js:385`）：读成功 ⇒ 正文直接渲染本插件
 * 的面板（不再是空转的转圈）；读失败 ⇒ `actions.failed` 落到 `:996-1017` 的空态失败块，
 * `emptyFailureRecourse("workspace-file/too-large") === "open"`（`:173-181`）
 * ⇒ 仍会渲染 `.unpreviewable` 槽里的按钮。两条路径都给得出「用系统预览打开」。
 * 正文与两个工具栏槽各给一个入口，都走适配层能力 `openFilePreview`（`__DSHM_COMPAT__.call`，
 * 落点是 ArkTS 桥 `WebApp.ets:1251`），
 * 由 `platform/src/main/ets/system/FilePreview.ets` 调 `PreviewKit` 弹系统预览窗。
 *
 * ── 纪律 ──────────────────────────────────────────────────
 * · **不改上游 dsh、不新增权限、不碰任何既有目录。**
 * · **绝不阻断启动**：`apply()` 只做注册；注册失败包在 `ctx.effect` 里由 cordis 回收。
 * · **只认领 `doc/docx/ppt/pptx`**。`xls/xlsx/csv/tsv` 归内置 Excel——那是纯客户端实现
 *   （`:5853-5880`，`LazyExcelBody`），端侧本来就正常；认领会把它顶掉。
 * · **`loading` 必须是 `bytes-complete`，不能是 `renderer`**：renderer 模式要求正文自己
 *   回执（`actions.rendered(tabId, revision, version)`，`:1331-1336` 且非 renderer 模式直接
 *   早退），且 `content === void 0` 时正文既不转圈也不渲染槽 ⇒ 空白。
 * · **不重复声明那四个子槽**（`sidebar.right.tab.document{,.actions,.unpreviewable,.action}`）：
 *   它们由上游 `TextPreview` 的父条目声明（`:6827-6846`），重复声明会被
 *   `slots/lib/index.js:191-194` 抛 `slot "…" is already declared`。
 * · **locale 用自有 ns**：上游 `sidebarOffice` 已注册（`:5641`）同 locale 会
 *   `locale namespace "…" already has locale "…"`（`dsh-client-locale/lib/client.js:1387-1412`）。
 *
 * @module dshm-office-system-preview/client
 */

const NS = "dshmOfficeSystemPreview";
const ID = "@deepseek-ai/dshm-office-system-preview/office";

/**
 * 本插件认领的后缀。
 *
 * 【2026-10-05 扩围：从 4 个后缀扩到「所有端侧内联渲染器坏掉的后缀」】
 * 起因：`workspaceFiles/readBytes` 被客户端 100% 取消（真机 `dshm-host.log`：
 * 139 请求 / 3 成功（全在 10-04）/ 136 取消），而下列实现全部用 `loading:"bytes-complete"`
 * ⇒ 它们的内联预览**全部打不开**（HTML / 图片 / PDF / 内置 Excel）。
 * 本插件正文**不渲染文件内容**，只用 `text-pages`（走正常可用的 `workspaceFiles/read`）
 * 落到上游"不支持/失败"空态，而**那两个分支都会渲染 `.actions` 槽**（上游
 * `dsh-client-ui-sidebar-documentpreview/lib/client.js:798/953`）⇒ 我们的
 * 「系统预览」按钮出现，点击走 ArkTS 桥弹系统预览窗（Office 侧已真机验收 7/7 ok）。
 *
 * 这是"把不可用变成可用"：等 `readBytes` 修好之后，若要回到内联渲染，
 * 把下面这些后缀从清单里删掉即可（文档见 docs/95 §10）。
 */
const EXTENSIONS = [
  // 【2026-10-05 认领收窄为 Office-only（9 项）】
  // 只认领端侧**没有引擎、必须借系统预览**的类型。图片/PDF/HTML/表格/SVG 交回上游：
  // 上游对它们有内联渲染器（走 bytes-complete ⇒ workspaceFiles/readBytes），若被我们认领成
  // text-pages，那条"跨进程取字节"的路就永远不被走到 —— 既拿不到内联，也测不出它的真实现状。
  // 注：md 不在内（系统预览不支持 markdown），走内置文本渲染。
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "odt",
  "ods",
  "odp"
];

function handheld() {
	try {
		const result = compatLayer()?.call('platformHandheld');
		return result?.ok === true && result.value === true;
	}
	catch { return false; }
}

const mobileFormats = ["doc", "docx", "ppt", "pptx"];
const h = react.createElement;
let probeSequence = 0;

function usePreviewAvailable(path) {
	const [supported, setSupported] = react.useState(false);
	react.useEffect(() => {
		setSupported(false);
		const compat = compatLayer();
		if (!path || !compat?.has('probeOfficePreview')) return;
		const id = `office${++probeSequence}`;
		const done = event => {
			if (event.detail?.id !== id) return;
			cleanup();
			setSupported(event.detail.available === true);
		};
		const cleanup = () => {
			clearTimeout(timer);
			window.removeEventListener('dshm-office-probe', done);
		};
		const timer = setTimeout(cleanup, 4000);
		window.addEventListener('dshm-office-probe', done);
		try {
			const result = compat.call('probeOfficePreview', path, id);
			if (!result.ok || result.value !== 'ok') cleanup();
		}
		catch { cleanup(); }
		return cleanup;
	}, [path]);
	return supported;
}

function OfficeSheet({ path, close, t }) {
	const dialog = react.useRef(null);
	const [doc, setDoc] = react.useState(null);
	const [draft, setDraft] = react.useState(new Map());
	const [error, setError] = react.useState('');
	const [busy, setBusy] = react.useState(false);
	const [saved, setSaved] = react.useState(null);
	const [query, setQuery] = react.useState('');
	const [page, setPage] = react.useState(0);
	const searchTimer = react.useRef(null);
	const previewPath = saved?.path || path;
	const available = usePreviewAvailable(previewPath);
	const editable = /\.(docx|pptx|xlsx)$/i.test(path);
	const pending = react.useRef(null);
	const versionRef = react.useRef(null);
	async function request(action, paging = {}) {
		if (pending.current) return;
		const controller = new AbortController();
		pending.current = controller;
		const timer = setTimeout(() => controller.abort(), 310000);
		setBusy(true);
		setError('');
		try {
			const response = await fetch('/dshm-office/content', {
				method: 'POST', headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(action === 'read'
					? { path, action, page: paging.page ?? page, query: paging.query ?? query }
					: { path, action, version: doc.version, changes: Array.from(draft, ([id, value]) => ({ id, value })) }),
				signal: controller.signal, redirect: 'error'
			});
			if (!response.headers.get('content-type')?.includes('json')) throw new Error(t('mobile.unavailable'));
			const result = await response.json();
			if (!response.ok || !result.ok) throw new Error(result.error || t('mobile.unavailable'));
				if (action === 'read') {
				if (versionRef.current !== null && versionRef.current !== result.version) {
					setDraft(new Map());
					setError(t('mobile.stale'));
				}
				versionRef.current = result.version;
				setDoc(result);
			} else { setSaved(result); setDraft(new Map()); }
		} catch (failure) {
			setError(failure.name === 'AbortError' ? t('mobile.timeout') : failure.message);
		} finally {
			clearTimeout(timer);
			pending.current = null;
			setBusy(false);
		}
	}
	react.useEffect(() => {
		const sheet = dialog.current;
		sheet.showModal();
		if (editable) void request('read');
		return () => { clearTimeout(searchTimer.current); pending.current?.abort(); sheet.close(); };
	}, []);
	function dismiss() {
		if (busy && doc) return;
		if (!draft.size || window.confirm(t('mobile.discard'))) close();
	}
	function connect() {
		const target = saved?.path || path;
		const event = new CustomEvent('dshm-office-pc', { cancelable: true, detail: { path: target, name: basenameOf(target) } });
		if (window.dispatchEvent(event)) setError(t('mobile.offline'));
		else close();
	}
	const items = doc?.items || [];
	const button = (title, onClick, disabled = false, primary = false) => h('button', {
		type: 'button', onClick, disabled, className: primary ? 'primary' : ''
	}, title);
	return h('dialog', { ref: dialog, className: 'dshmOfficeSheet', 'aria-label': basenameOf(path),
		onCancel: e => { e.preventDefault(); dismiss(); } },
		h('header', null, h('strong', null, basenameOf(path)), button(t('mobile.close'), dismiss, busy && !!doc)),
		h('section', null,
			h('p', null, editable ? t('mobile.scope') : t('mobile.legacy')),
			/\.xlsx$/i.test(path) && h('p', null, t('mobile.formula')),
			available && button(t('mobile.preview'), () => {
				const failure = invokeSystemPreview(previewPath);
				if (failure) setError(describeFailure(t, failure));
			}),
			h(FileLocationButton, { absolutePath: saved?.path || path, t }),
			busy && h('p', { role: 'status' }, t(doc ? 'mobile.saving' : 'mobile.reading')),
			saved && h('div', { role: 'status' }, h('strong', null, t('mobile.saved')), h('p', null, saved.path), saved.summary,
				h('p', null, h('a', { href: saved.download, download: basenameOf(saved.path) }, t('mobile.download')))),
			doc && !saved && h('fieldset', { disabled: busy },
				h('input', { type: 'search', placeholder: t('mobile.search'), value: query,
					onChange: e => {
						const value = e.target.value;
						setQuery(value);
						setPage(0);
						clearTimeout(searchTimer.current);
						searchTimer.current = setTimeout(() => void request('read', { query: value, page: 0 }), 250);
					} }),
				doc.summary && h('p', null, doc.summary),
				!items.length && h('p', null, t('mobile.empty')),
				items.map(item => h('label', { key: item.id }, `${item.label} · ${item.id}`,
					h('textarea', { rows: 2, value: draft.get(item.id) ?? item.value, readOnly: item.readOnly === true,
						onChange: e => {
							const next = new Map(draft);
							if (e.target.value === String(item.value)) next.delete(item.id);
							else next.set(item.id, e.target.value);
							setDraft(next);
						} }),
					h('button', { type: 'button', className: 'dshmOfficeQuote', onClick: () => {
						const outcome = insertIntoComposer(referenceText(path, item.id, item.value));
						if (outcome !== true) setError(outcome === 'copied' ? '已复制引用到剪贴板，请粘贴到输入框' : '无法写入输入框：请复制引用内容后手动粘贴');
					} }, '引用到对话'))),
				doc.pages > 1 && h('nav', null, button('‹', () => { const next = page - 1; setPage(next); void request('read', { page: next }); }, !page),
					`${page + 1} / ${doc.pages}`, button('›', () => { const next = page + 1; setPage(next); void request('read', { page: next }); }, page + 1 >= doc.pages))),
			error && editable && !saved && button(t('mobile.retry'), () => request('read'), busy)),
		error && h('p', { role: 'alert' }, error),
		h('footer', null, button(t('mobile.pc'), connect, busy && !!doc || draft.size > 0),
			doc && !saved && button(`${t('mobile.save')} (${draft.size})`, () => request('edit'), busy || !draft.size, true)));
}

function MobileEntry({ absolutePath, t }) {
	const [open, setOpen] = react.useState(false);
	return h(react.Fragment, null,
		h(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: 'ghost', size: 'sm', onClick: () => setOpen(true) },
			t(/\.(docx|xlsx|pptx)$/i.test(absolutePath) ? 'mobile.edit' : 'mobile.open')),
		open && h(OfficeSheet, { path: absolutePath, close: () => setOpen(false), t }));
}

/** 注入的样式：正文面板 + 两个工具栏按钮的外观（配色全部走设计 token）。 */
const css = ".dshmOfficeSystemPreview_empty{box-sizing:border-box;height:100%;color:var(--dsw-alias-label-secondary);font-family:var(--dsw-font-family);font-size:var(--dsh-content-font-size-secondary,13px);text-align:center;white-space:normal;flex-direction:column;justify-content:center;align-items:center;gap:14px;padding:0 24px;line-height:1.6;display:flex}.dshmOfficeSystemPreview_icon{opacity:.6;filter:grayscale();flex:none}.dshmOfficeSystemPreview_name{margin:0;color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size,14px);word-break:break-all}.dshmOfficeSystemPreview_hint{margin:0;max-width:34em}.dshmOfficeSystemPreview_meta{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px}.dshmOfficeSystemPreview_failure{margin:0;max-width:34em;color:var(--dsw-alias-state-warn-label)}";

const tagId = "@deepseek-ai/dshm-office-system-preview/OfficeSystemPreview.module.css";
if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
	const tag = document.createElement("style");
	// data-plugin 必须是**本插件包名**：dsh-client-modules/lib/client.js:194-197 的
	// removeOwnedStyles(id) 按 `style[data-plugin=<模块 id>]` 精确摘除，写错就漏摘。
	tag.dataset.plugin = "@deepseek-ai/dshm-office-system-preview";
	tag.dataset.pluginCss = tagId;
	tag.textContent = css + `
.dshmOfficeSheet{width:min(620px,95vw);height:85dvh;max-height:95dvh;border:0;padding:0;border-radius:18px;background:Canvas;color:CanvasText;color-scheme:light dark;font:inherit;overflow:hidden;overflow-wrap:anywhere}
.dshmOfficeSheet[open]{display:flex;flex-direction:column}.dshmOfficeSheet::backdrop{background:#12223870}
.dshmOfficeSheet :is(header,footer,nav){display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;flex-wrap:wrap}
.dshmOfficeSheet header strong{flex:1;min-width:0}.dshmOfficeSheet section{overflow:auto;flex:1;padding:0 16px;overscroll-behavior:contain}
.dshmOfficeSheet p{font-size:14px;line-height:1.6;margin:8px 0}.dshmOfficeSheet [role=alert]{padding:0 16px;max-height:20%;overflow:auto;color:var(--dsw-alias-state-warn-label)}
.dshmOfficeSheet fieldset{padding:0;border:0;min-width:0}.dshmOfficeSheet label{display:block;margin:14px 0;font-size:13px;font-weight:500}
.dshmOfficeSheet :is(input,textarea){box-sizing:border-box;width:100%;border:1px solid #8886;border-radius:9px;font:inherit;font-size:16px;color:inherit;background:transparent;padding:10px;margin-top:5px}
.dshmOfficeSheet button{border:0;border-radius:22px;padding:0 14px;min-height:42px;background:#8882;color:inherit;font:inherit;cursor:pointer}.dshmOfficeSheet button.primary{color:white;background:#145bc2}.dshmOfficeSheet button:disabled{opacity:.48}
.dshmOfficeQuote{margin-top:6px;min-height:32px;font-size:12px;padding:0 10px}
.dshmOfficeReveal{width:min(680px,95vw);height:85dvh;max-height:95dvh;border:0;padding:0;border-radius:18px;background:Canvas;color:CanvasText;color-scheme:light dark;font:inherit;overflow:hidden;overflow-wrap:anywhere}
.dshmOfficeReveal[open]{display:flex;flex-direction:column}.dshmOfficeReveal::backdrop{background:#12223870}
.dshmOfficeReveal header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px}.dshmOfficeReveal header strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshmOfficeReveal section{overflow:auto;flex:1;padding:0 16px 12px;overscroll-behavior:contain}
.dshmOfficeReveal p{font-size:13px;line-height:1.6;margin:8px 0}
.dshmOfficeRevealNote{padding:8px 12px;border-radius:10px;background:#8881}
.dshmOfficeRevealItem{margin:12px 0;padding:10px 12px;border-radius:10px;border:1px solid #8883}
.dshmOfficeRevealItem.focus{border-color:#145bc2;box-shadow:0 0 0 2px #145bc233;background:#145bc20d}
.dshmOfficeRevealItem .head{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary);flex-wrap:wrap}
.dshmOfficeRevealItem .head code{font-size:11px;opacity:.8}.dshmOfficeRevealItem .head button{margin-left:auto;border:0;border-radius:18px;padding:6px 12px;min-height:32px;background:#8882;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dshmOfficeRevealItem .value{font-size:14px;line-height:1.6;margin-top:6px;white-space:pre-wrap}
.dshmOfficeReveal button.primary{border:0;border-radius:22px;padding:0 14px;min-height:40px;background:#145bc2;color:#fff;font:inherit;cursor:pointer}
.dshmOfficeRevealStatus{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:0 16px 8px}`;
	document.head.appendChild(tag);
}

const zh = {
	'mobile.edit': '预览与编辑', 'mobile.open': '打开方式', 'mobile.pc': '连接电脑', 'mobile.close': '关闭',
	'mobile.scope': '按内容编辑，另存副本。未显示的版式、图片和嵌入对象可能无法完整保留。',
	'mobile.legacy': '此格式请用支持的系统预览，或连接电脑后在电脑工作区打开。',
	'mobile.formula': '公式不会在这里重算。', 'mobile.saved': '已保存副本', 'mobile.save': '保存副本',
	'mobile.search': '查找位置或原文', 'mobile.empty': '没有匹配的内容', 'mobile.retry': '重新读取', 'mobile.download': '下载已保存副本', 'mobile.preview': '预览当前副本', 'mobile.stale': '原件已变化，未保存的修改已清除，请重新编辑。',
	'mobile.saving': '正在校验并保存副本…', 'mobile.reading': '正在读取文档…', 'mobile.discard': '放弃未保存的修改？',
	'mobile.timeout': '操作超时，请先检查工作区是否已生成副本。', 'mobile.unavailable': '文档服务不可用，请检查工作区授权或连接电脑。',
	'mobile.offline': '请从侧栏「设备与连接」连接电脑。',
	"viewer.label": "系统预览",
	"open.action": "系统预览",
	"open.empty": "系统预览",
	"location.action": "文件管理",
	"location.done": "已在系统文件管理界面中打开这个文件的位置。",
	"location.noPath": "还没拿到这个文件的绝对路径，稍后再试。",
	"location.noBridge": "当前不在 DSHM 客户端里，无法打开文件管理界面。",
	"location.empty": "文件路径为空，文件管理未受理。",
	"location.nouri": "系统没把这个路径转成文件 URI，文件管理未受理。",
	"location.context": "当前页面没有可用的窗口上下文。",
	"location.threw": "调用文件管理时出错：{message}",
	"body.hint": "这个文件由系统的文档预览窗打开，侧边栏不内嵌渲染。",
	"body.done": "已请求系统预览。",
	"error.noPath": "还没拿到这个文件的绝对路径，稍后再试。",
	"error.noBridge": "当前不在 DSHM 客户端里，无法调用系统预览。",
	"error.empty": "文件路径为空，系统预览未受理。",
	"error.nouri": "系统没把这个路径转成可委托的 URI，预览未受理。",
	"error.threw": "调用系统预览时出错：{message}"
};

const en = {
	'mobile.edit': 'Preview & edit', 'mobile.open': 'Open with', 'mobile.pc': 'Connect PC', 'mobile.close': 'Close',
	'mobile.scope': 'Edit content in a copy. Layout, images and embedded objects may change.',
	'mobile.legacy': 'Use system preview if available, or open the file in a connected PC workspace.',
	'mobile.formula': 'Formulas are not recalculated here.', 'mobile.saved': 'Copy saved', 'mobile.save': 'Save copy',
	'mobile.search': 'Find location or original text', 'mobile.empty': 'No matching content', 'mobile.retry': 'Reload', 'mobile.download': 'Download saved copy', 'mobile.preview': 'Preview current copy', 'mobile.stale': 'The source changed. Unsaved edits were cleared; edit again.',
	'mobile.saving': 'Checking and saving…', 'mobile.reading': 'Reading document…', 'mobile.discard': 'Discard unsaved edits?',
	'mobile.timeout': 'Timed out. Check the workspace for a new copy first.', 'mobile.unavailable': 'Check workspace access or connect a PC.',
	'mobile.offline': 'Connect a PC from Devices & connections.',
	"viewer.label": "System preview",
	"open.action": "System preview",
	"open.empty": "System preview",
	"location.action": "Files",
	"location.done": "Opened this file's location in the system file manager.",
	"location.noPath": "The file's absolute path is not available yet. Try again in a moment.",
	"location.noBridge": "Not running inside the DSHM client, so Files cannot be opened.",
	"location.empty": "The file path was empty; Files declined it.",
	"location.nouri": "The path could not be turned into a file URI; Files declined it.",
	"location.context": "The current page has no usable window context.",
	"location.threw": "Opening Files failed: {message}",
	"body.hint": "This file opens in the system document preview window; the sidebar does not render it inline.",
	"body.done": "System preview requested.",
	"error.noPath": "The file's absolute path is not available yet. Try again in a moment.",
	"error.noBridge": "Not running inside the DSHM client, so the system preview cannot be invoked.",
	"error.empty": "The file path was empty; the system preview declined it.",
	"error.nouri": "The path could not be turned into a delegatable URI; the preview declined it.",
	"error.threw": "Calling the system preview failed: {message}"
};

/** 路径的末段（`/` 与 `\` 都认）。空路径回空串。 */
function basenameOf(path) {
	const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
	return cut <= 0 ? path : path.slice(cut);
}

/**
 * 调 ArkTS 桥弹系统预览窗。
 *
 * 【为什么适配层要在点击时现取】`__DSHM_COMPAT__` 由 `javaScriptOnDocumentStart`
 * 注入（`WebApp.ets` 的 `PLUGIN_COMPAT_JS`），模块求值期拿到的引用可能在页面重载后失效；
 * 且非 DSHM 环境（桌面浏览器）根本没有这个全局对象——现取才能区分这两种情况。
 *
 * @param absolutePath - 宿主给的绝对路径。
 * @returns 失败时的 locale key（含插值的已解析文本），成功返回 `null`。
 */
/** 现取适配层：缺了就返回 null（浏览器里开、或页面重载期间的旧引用）。 */
function compatLayer() {
	try {
		const layer = globalThis.__DSHM_COMPAT__;
		return layer !== null && typeof layer === 'object' && typeof layer.call === 'function' ? layer : null;
	} catch (error) {
		return null;
	}
}

function invokeSystemPreview(absolutePath) {
	const target = typeof absolutePath === "string" ? absolutePath.trim() : "";
	if (target.length === 0) return { key: "error.noPath" };
	const compat = compatLayer();
	if (compat === null) return { key: "error.noBridge" };
	const result = compat.call("openFilePreview", target);
	if (result.ok !== true) {
		// threw = 桥在但调用失败；missing = 这台设备/这套壳没有该能力。两者用户可见文案不同。
		return result.reason === "threw"
			? { key: "error.threw", params: { message: String(result.error) } }
			: { key: "error.noBridge" };
	}
	// 桥的返回契约见 WebApp.ets:1251-1266：'ok' 成功，其余为拒绝原因。
	const status = result.value;
	if (status === "ok") return null;
	return { key: status === "empty" ? "error.empty" : "error.nouri" };
}

/** 是否属于用户可见目录；应用沙箱路径不伪装成文件管理可浏览位置。 */
function isUserVisiblePath(path) {
	if (typeof path !== "string") return false;
	const root = "/storage/Users/currentUser/";
	const target = path.trim();
	if (!target.startsWith(root)) return false;
	return !target.slice(root.length).split("/").some((segment) => segment === ".." || segment === ".");
}

/** 在系统文件管理界面中定位到当前文件。 */
function invokeFileLocation(absolutePath) {
	const target = typeof absolutePath === "string" ? absolutePath.trim() : "";
	if (target.length === 0) return { key: "location.noPath" };
	const compat = compatLayer();
	if (compat === null) return { key: "location.noBridge" };
	const result = compat.call("openFileLocation", target);
	if (result.ok !== true) {
		return result.reason === "threw"
			? { key: "location.threw", params: { message: String(result.error) } }
			: { key: "location.noBridge" };
	}
	const status = result.value;
	if (status === "ok") return null;
	if (status === "empty") return { key: "location.empty" };
	if (status === "context") return { key: "location.context" };
	return { key: status === "nouri" ? "location.nouri" : "location.threw", params: { message: String(status) } };
}

function FileLocationButton(props) {
	const t = props.t;
	const absolutePath = props.absolutePath;
	const prominent = props.prominent === true;
	const [banner, setBanner] = react.useState(null);
	const seq = react.useRef(0);
	if (!isUserVisiblePath(absolutePath)) return null;
	const announce = (text) => {
		seq.current += 1;
		setBanner({ seq: seq.current, text });
	};
	return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
		children: [
			react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				"data-dshm-file-location": prominent ? "empty-action" : "action",
				onClick: () => {
					const failure = invokeFileLocation(absolutePath);
					announce(failure === null
						? t("location.done")
						: t(failure.key, failure.params));
				},
				children: t("location.action")
			}),
			banner === null ? null : react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Toast, {
				text: banner.text,
				icon: react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}),
				holdMs: 4000,
				onDone: () => {
					setBanner(null);
				}
			}, banner.seq)
		]
	});
}

/** 把 invokeSystemPreview 的返回值译成一句可显示的文案。 */
function describeFailure(t, failure) {
	return failure === null ? null : t(failure.key, failure.params);
}

/**
 * 工具栏上的「系统预览」按钮（`.actions` 与 `.unpreviewable` 两个槽共用）。
 *
 * 两个槽的 owner 都是 `{absolutePath}`（`documentpreview/lib/client.js:643` 的 `fileOwner`），
 * 因此路径直接来自 props，不需要再走 `useResource`。
 *
 * @param props - owner 给的 `absolutePath`，加上 entry 级 `t`。
 * @returns 按钮本体，失败时附带一个临时的横幅。
 */
function SystemPreviewButton(props) {
	if (handheld() && /\.(docx?|pptx?|xlsx?|od[stp]|csv)$/i.test(props.absolutePath)) {
		return h(MobileEntry, { ...props, key: props.absolutePath });
	}
	return h(DesktopPreviewButton, props);
}

function DesktopPreviewButton(props) {
	const t = props.t;
	const absolutePath = props.absolutePath;
	const prominent = props.prominent === true;
	const [banner, setBanner] = react.useState(null);
	const seq = react.useRef(0);
	const announce = (text) => {
		seq.current += 1;
		setBanner({ seq: seq.current, text });
	};
	return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
		children: [
			react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: prominent ? "primary" : "ghost",
				size: "sm",
				icon: react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 14 }),
				"data-dshm-office-preview": prominent ? "empty-action" : "action",
				onClick: () => {
					announce(describeFailure(t, invokeSystemPreview(absolutePath)) ?? t("body.done"));
				},
				children: prominent ? t("open.empty") : t("open.action")
			}),
			react_jsx_runtime.jsx(FileLocationButton, {
				absolutePath,
				t,
				prominent
			}),
			banner === null ? null : react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Toast, {
				text: banner.text,
				icon: react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}),
				holdMs: 4000,
				onDone: () => {
					setBanner(null);
				}
			}, banner.seq)
		]
	});
}

/** `.actions`（正常态与 unsupported 态的标题栏）里的紧凑入口。 */
function HeaderAction(props) {
	return react_jsx_runtime.jsx(SystemPreviewButton, { absolutePath: props.absolutePath, t: props.t });
}

/** `.unpreviewable`（空态失败块）里的主入口。 */
function EmptyAction(props) {
	return react_jsx_runtime.jsx(SystemPreviewButton, { absolutePath: props.absolutePath, t: props.t, prominent: true });
}

/**
 * 正文面板。
 *
 * owner props 见 `documentpreview/lib/client.js:971-985`：
 * `{resourceAddress, content, wrap, scrollportRef, addResource, setResources}`。
 * 绝对路径取法与上游 `MarkdownBody`（`:1554-1555`）一致：
 * `useResource(resourceAddress).value?.absolutePath`（`useResource` 是
 * `@deepseek-ai/dsh-client-resources` 经 `slots.provideRoot` 提供的根级 keyedHook）。
 *
 * @param props - 上述 owner props 加上 entry 级 `t`。
 * @returns 一个「不内嵌渲染、交给系统预览」的面板。
 */
function OfficeBody(props) {
	const t = props.t;
	const content = props.content;
	const resource = props.useResource(props.resourceAddress).value;
	const absolutePath = resource?.absolutePath;
	react.useEffect(() => {
		if (absolutePath && content?.kind === "renderer") content.loaded(resource.version);
	}, [content, absolutePath, resource?.version]);
	const [banner, setBanner] = react.useState(null);
	const seq = react.useRef(0);
	const name = basenameOf(typeof absolutePath === "string" ? absolutePath : "");
	if (handheld() && absolutePath) return h('div', { className: 'dshmOfficeSystemPreview_empty' },
		h('strong', null, name), h(MobileEntry, { key: absolutePath, absolutePath, t }));
	const bytes = content !== void 0 && content.kind === "bytes" && content.data !== void 0 ? content.data.byteLength : void 0;
	const announce = (text) => {
		seq.current += 1;
		setBanner({ seq: seq.current, text });
	};
	const run = () => {
		const failure = invokeSystemPreview(absolutePath);
		if (failure !== null) {
			announce(describeFailure(t, failure));
			return;
		}
		announce(t("body.done"));
	};
	return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
		children: [
			react_jsx_runtime.jsxs("div", {
				className: "dshmOfficeSystemPreview_empty",
				"data-dshm-office-preview": "body",
				children: [
					react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.FileTypeIcon, {
						kind: _deepseek_ai_dsh_client_ui_primitives.classifyFileType(name.length === 0 ? "file" : name),
						size: 36,
						className: "dshmOfficeSystemPreview_icon"
					}),
					name.length === 0 ? null : react_jsx_runtime.jsx("p", { className: "dshmOfficeSystemPreview_name", children: name }),
					react_jsx_runtime.jsx("p", { className: "dshmOfficeSystemPreview_hint", children: t("body.hint") }),
					bytes === void 0 ? null : react_jsx_runtime.jsx("p", {
						className: "dshmOfficeSystemPreview_meta",
						children: _deepseek_ai_dsh_client_ui_primitives.fileSizeText(bytes)
					}),
					react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "primary",
						size: "sm",
						icon: react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 14 }),
						"data-dshm-office-preview": "body-action",
						onClick: run,
						children: t("open.action")
					})
				]
			}),
			banner === null ? null : react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.Toast, {
				text: banner.text,
				icon: react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}),
				holdMs: 4000,
				onDone: () => {
					setBanner(null);
				}
			}, banner.seq)
		]
	});
}

/** 需要的浏览器侧服务：槽位注册、文案、实现注册表（由上游 sidebar-documentpreview 提供）。 */
const inject = ["slots", "locale", "documentPreviews"];

/** 生成可直接放进对话输入框的文档引用文本：路径 + 锚点 + 摘录。 */
function referenceText(path, anchor, value) {
	const excerpt = String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, 400);
	const quoted = excerpt.length === 0 ? '' : '\n> ' + excerpt.replace(/\n/g, '\n> ');
	return `[文档引用] ${path}#${anchor}${quoted}\n`;
}

/** 找到当前会话输入框的 Lexical 编辑器（或兼容 contenteditable）。 */
function composerEditor() {
	const seats = document.querySelectorAll('[data-composer-seat], [class*="composerSeat"]');
	for (let i = 0; i < seats.length; i += 1) {
		const editor = seats[i].querySelector('[data-lexical-editor="true"], [contenteditable="true"]');
		if (editor) return editor;
	}
	const editors = document.querySelectorAll('[data-lexical-editor="true"], [contenteditable="true"]');
	return editors.length > 0 ? editors[editors.length - 1] : null;
}

/**
 * 把引用文本送进官方 composer。
 * 首选合成 paste（与 KNOCK 文件投喂同路，Lexical 认 clipboardData）；失败退 execCommand；
 * 都不行则复制到剪贴板，让用户手动粘贴。返回值区分三种结果。
 */
function insertIntoComposer(text) {
	try {
		const editor = composerEditor();
		if (editor) {
			try { editor.focus(); } catch (error) { /* 忽略焦点失败 */ }
			let inserted = false;
			try {
				const data = new DataTransfer();
				data.setData('text/plain', text);
				const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
				editor.dispatchEvent(event);
				inserted = event.defaultPrevented === true;
			} catch (error) { inserted = false; }
			if (!inserted) {
				try { inserted = document.execCommand('insertText', false, text) === true; } catch (error) { inserted = false; }
			}
			if (inserted) return true;
		}
	} catch (error) { /* 走剪贴板退路 */ }
	try {
		if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
			void navigator.clipboard.writeText(text);
			return 'copied';
		}
	} catch (error) { /* 剪贴板不可用 */ }
	return 'failed';
}

/** 模型 doc_reveal 驱动的查看器：轮询 /dshm-office/view，打开带锚点高亮的对话框。 */
function startOfficeViewBridge() {
	if (typeof document === 'undefined' || typeof fetch !== 'function') return;
	if (window.__DSHM_OFFICE_VIEW_BRIDGE__) return;
	window.__DSHM_OFFICE_VIEW_BRIDGE__ = true;
	let lastSeq = -1;
	let busy = false;
	let dialog = null;
	let bodyEl = null;
	let titleEl = null;
	let statusEl = null;

	function ensureDialog() {
		if (dialog) return dialog;
		dialog = document.createElement('dialog');
		dialog.className = 'dshmOfficeReveal';
		const header = document.createElement('header');
		titleEl = document.createElement('strong');
		const closeButton = document.createElement('button');
		closeButton.type = 'button';
		closeButton.className = 'primary';
		closeButton.textContent = '关闭';
		closeButton.addEventListener('click', () => dialog.close());
		header.appendChild(titleEl);
		header.appendChild(closeButton);
		bodyEl = document.createElement('section');
		statusEl = document.createElement('div');
		statusEl.className = 'dshmOfficeRevealStatus';
		dialog.appendChild(header);
		dialog.appendChild(bodyEl);
		dialog.appendChild(statusEl);
		dialog.addEventListener('cancel', (event) => { event.preventDefault(); dialog.close(); });
		document.body.appendChild(dialog);
		return dialog;
	}

	function clear(node) {
		while (node.firstChild) node.removeChild(node.firstChild);
	}

	function showStatus(text) {
		if (statusEl) statusEl.textContent = text;
	}

	function appendItem(container, path, item, focusId) {
		const itemEl = document.createElement('article');
		itemEl.className = 'dshmOfficeRevealItem' + (item.id === focusId ? ' focus' : '');
		const head = document.createElement('div');
		head.className = 'head';
		const label = document.createElement('span');
		label.textContent = item.label || item.id;
		const code = document.createElement('code');
		code.textContent = item.id;
		const quoteButton = document.createElement('button');
		quoteButton.type = 'button';
		quoteButton.textContent = '引用到对话';
		quoteButton.addEventListener('click', () => {
			const outcome = insertIntoComposer(referenceText(path, item.id, item.value));
			showStatus(outcome === true ? `已插入引用：${item.id}` : outcome === 'copied' ? '已复制引用到剪贴板，请粘贴到输入框' : '无法写入输入框：请手动复制引用');
		});
		head.appendChild(label);
		head.appendChild(code);
		head.appendChild(quoteButton);
		const value = document.createElement('div');
		value.className = 'value';
		value.textContent = String(item.value ?? '');
		itemEl.appendChild(head);
		itemEl.appendChild(value);
		container.appendChild(itemEl);
		if (item.id === focusId) {
			setTimeout(() => { try { itemEl.scrollIntoView({ block: 'center' }); } catch (error) { /* 忽略 */ } }, 30);
		}
		return itemEl;
	}

	async function openReveal(event) {
		try {
			const modal = ensureDialog();
			titleEl.textContent = basenameOf(event.path || '文档');
			clear(bodyEl);
			showStatus(event.note ? event.note : '');
			if (event.quote) {
				const note = document.createElement('p');
				note.className = 'dshmOfficeRevealNote';
				note.textContent = `“${event.quote}”`;
				bodyEl.appendChild(note);
			}
			if (!modal.open) {
				try { modal.showModal(); } catch (error) { modal.setAttribute('open', ''); }
			}
			const response = await fetch('/dshm-office/content', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ path: event.path, action: 'read', page: 0, query: '', anchor: event.anchor || '' }),
				credentials: 'same-origin',
				redirect: 'error'
			});
			if (!response.headers.get('content-type')?.includes('json')) throw new Error('文档服务未返回 JSON');
			const result = await response.json();
			if (!response.ok || !result.ok) throw new Error(result.error || '文档读取失败');
			const summary = document.createElement('p');
			summary.textContent = `${result.summary || ''}${result.total ? ` · 共 ${result.total} 条` : ''}${result.focus ? ` · 定位 ${result.focus}` : ''}`;
			bodyEl.appendChild(summary);
			const items = Array.isArray(result.items) ? result.items : [];
			if (items.length === 0) {
				const empty = document.createElement('p');
				empty.textContent = '没有可显示的内容。';
				bodyEl.appendChild(empty);
			}
			const focusId = result.focus || (items.find(item => item.id === event.anchor || String(item.id).startsWith(`${event.anchor}:`))?.id || '');
			for (const item of items) appendItem(bodyEl, event.path, item, focusId);
			if (!event.note) showStatus(focusId ? `已定位：${focusId}` : '已打开文档视图');
		} catch (error) {
			try {
				const modal = ensureDialog();
				clear(bodyEl);
				const message = document.createElement('p');
				message.textContent = `无法打开文档视图：${error instanceof Error ? error.message : String(error)}`;
				bodyEl.appendChild(message);
				if (!modal.open) {
					try { modal.showModal(); } catch (e) { modal.setAttribute('open', ''); }
				}
			} catch (e) { /* 忽略 */ }
		}
	}

	async function poll() {
		if (busy || document.visibilityState === 'hidden') return;
		busy = true;
		try {
			if (lastSeq < 0) {
				const response = await fetch('/dshm-office/view', { cache: 'no-store', credentials: 'same-origin' });
				if (response.ok) {
					const data = await response.json();
					if (data && data.ok === true) lastSeq = Number(data.seq) || 0;
				}
				return;
			}
			const response = await fetch(`/dshm-office/view?since=${encodeURIComponent(String(lastSeq))}`, { cache: 'no-store', credentials: 'same-origin' });
			if (!response.ok) return;
			const data = await response.json();
			if (!data || data.ok !== true) return;
			const events = Array.isArray(data.events) ? data.events : [];
			for (const event of events) {
				if (Number(event.seq) > lastSeq) lastSeq = Number(event.seq);
				await openReveal(event);
			}
			if (Number(data.seq) > lastSeq) lastSeq = Number(data.seq);
		} catch (error) { /* 宿主未就绪：下一拍再试 */ }
		finally { busy = false; }
	}

	setInterval(() => { void poll(); }, 1200);
	document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') void poll(); });
	void poll();
}

/**
 * 浏览器半边入口。
 * @param ctx - 客户端根上下文。
 */
function apply(ctx) {
	/*
	 * 【2026-10-05 加固：每一步各自隔离 + 认领后缀提到最前】
	 *
	 * 原实现把四个 `ctx.effect(...)` 顺序排下来。`ctx.effect` 是**同步立即执行**的，
	 * 所以其中任何一步抛错都会让整个 `apply()` 中断，后面的注册全部不生效——而
	 * 「认领 doc/docx/ppt/pptx」恰好排在第二步（文案之后）。一旦前两步里任一处抛错，
	 * 用户看到的就是内置 office 实现的
	 * 「Office 预览不可用。请在运行 DeepSeek Harness 的主机上启用文档预览服务。」
	 * 而且浏览器里没有任何会被 ArkTS 侧 `.onConsole` 抓到的痕迹（未捕获异常不走那条路），
	 * 真机上表现为"点开 PPT 没反应、也查不出原因"。
	 *
	 * 现在：
	 *   ① `documentPreviews.register` 提到最前（决定用哪个实现，最关键）；
	 *   ② 每一段独立 try/catch，互不连坐；
	 *   ③ 文案用闭包变量兜底，`locale` 失败也照样能认领（title 退化为静态字符串）。
	 */
	const extensions = handheld() ? mobileFormats : EXTENSIONS;
	let titleText = "系统预览";
	try {
		ctx.effect(() => ctx.locale.register(NS, {
			zh,
			en
		}), "dshm-office-system-preview: dictionaries");
		titleText = ctx.locale.bind(NS)(handheld() ? 'mobile.open' : 'viewer.label');
	} catch (error) {
		// 文案失败不影响认领：title 退化成下面的静态字符串
	}
	try {
		ctx.effect(() => ctx.documentPreviews.register({
			id: ID,
			extensions,
			// binaryExtensions 必须是 extensions 的子集（registry 会校验），这里相等：
			// 这四个后缀的字节从来不是可读文本。
			binaryExtensions: extensions,
			// 非 "builtin" ⇒ 排序 rank 1，一定排在 rank 0 的内置 office 实现之前。
			priority: "extension",
			title: () => titleText,
			// System preview opens the original file using its resource metadata.
			loading: "renderer",
			wrap: false
		}), "dshm-office-system-preview: metadata");
	} catch (error) {
		// 认领失败 ⇒ 内置实现继续接管（用户会看到"Office 预览不可用"），
		// 但仍然把下面的槽位注册完，工具栏/空态按钮至少还有机会出现。
	}
	/**
	 * 注册一个槽位，**单个失败不影响其它**。
	 * @param name - 槽位名。
	 * @param field - 该槽位用来对齐的字段名（正文槽是 `key`，两个按钮槽是 `id`）。
	 * @param value - 字段值（一律是本插件标识）。
	 * @param component - 槽位组件。
	 * @param label - cordis effect 标签。
	 */
	const registerSlot = (name, field, value, component, label) => {
		try {
			ctx.effect(() => ctx.slots.inject(name, () => ctx.slots.register({
				name,
				[field]: value,
				locale: NS
			}, component)), label);
		} catch (error) {
			// 单个槽位失败（例如槽位已被别人声明）不影响其它槽位
		}
	};
	registerSlot("sidebar.right.tab.document", "key", ID, OfficeBody, "dshm-office-system-preview: body");
	registerSlot("sidebar.right.tab.document.actions", "id", "dshm-office-system-preview", HeaderAction, "dshm-office-system-preview: header action");
	registerSlot("sidebar.right.tab.document.unpreviewable", "id", "dshm-office-system-preview", EmptyAction, "dshm-office-system-preview: empty action");
	try { startOfficeViewBridge(); } catch (error) { /* 轮询桥失败不影响预览 */ }
}

exports.apply = apply;
exports.inject = inject;
return module.exports;
}
});

//# sourceMappingURL=client.js.map
