window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-read-aloud",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

/**
 * DSHM 原生朗读/分享插件 —— 浏览器半边。
 *
 * 【入口】官方 `conversation.chat.assistant-actions` 列表槽（与点赞/点踩同一条动作条），
 * 只负责在**已完成**的助手消息上放两枚按钮：
 *   · 朗读 → 能力 `readAloud`（适配层 `__DSHM_COMPAT__.call`）→ Speech Kit TextReader（失败降级 TTS）
 *   · 分享 → 能力 `shareText` → Share Kit 系统面板
 *
 * 【为什么不在 Web 侧合成】Web 侧没有系统 TTS/TextReader；chat-demo 那套 WebAudio +
 * 服务端 TTS 在 DSHM 上既多一次网络与密钥，也绕开了系统的后台/通知/AVSession。
 * 本插件只取正文纯文本，合成、播放、面板、后台全部交给 ArkTS。
 *
 * 【为什么不做 DOM 注入】设置面板的四版 DOM 注入都被 React 重渲染冲掉（docs/311-319）；
 * 动作条同理。走官方 slot，由官方 React 渲染，插件卸载时随 `ctx.slots` 回收。
 *
 * 【正文从哪来】槽入口只收 `messageId`；`useChat` 是会话标准 Hook，按 `legacy.nodes`
 * 找到对应的 assistant 节点，拼 `kind === 'text'` 的块。找不到就禁用按钮（不猜内容）。
 *
 * @module @deepseek-ai/dshm-read-aloud/client
 */

/** 本插件的模块 id / 包名。 */
const PKG = '@deepseek-ai/dshm-read-aloud';

/**
 * 文案命名空间：用自有 ns，避免与别的插件撞名（`locale.register` 对同一 ns 的
 * 同一语言重复注册会直接抛错，撞名会让两个插件互相顶掉）。
 */
const NS = 'dshm.readaloud';

/** 中文文案。key 扁平，占位统一写 `{name}`。 */
const zh = {
	"action.read": "朗读",
	"action.share": "分享",
	"a11y.read": "朗读这条回答",
	"a11y.share": "分享这条回答",
	"a11y.noText": "这条回答没有可朗读的正文",
	"a11y.readUnavailable": "当前无法调用系统朗读",
	"a11y.shareUnavailable": "当前无法调用系统分享",
	"speech.tableSeparator": "，"
};

/** 英文文案。key 与中文一一对应，占位同样写 `{name}`。 */
const en = {
	"action.read": "Read aloud",
	"action.share": "Share",
	"a11y.read": "Read this answer aloud",
	"a11y.share": "Share this answer",
	"a11y.noText": "This answer has no text that can be read aloud",
	"a11y.readUnavailable": "System read-aloud is not available here",
	"a11y.shareUnavailable": "System sharing is not available here",
	"speech.tableSeparator": ", "
};

/**
 * 纯函数兜底取词：只用 zh，按字典里的 `{name}` 占位做替换。
 * locale 服务不可用（或注册失败）时就用它，保证界面仍是中文而不是 key 名。
 */
function fallbackTranslate(key, params) {
	const template = Object.prototype.hasOwnProperty.call(zh, key) ? zh[key] : key;
	if (!params) {
		return template;
	}
	return template.replace(/\{(\w+)\}/g, function (match, name) {
		return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match;
	});
}

/**
 * 取词时再校验一次：绑定版在 ns 没注册上时会原样返回 key，
 * 这种情况退回 zh 兜底，不让界面露出 `action.read` 这种 key。
 */
function pickText(source, key, params) {
	const value = source(key, params);
	if (typeof value === 'string' && value !== key) {
		return value;
	}
	return fallbackTranslate(key, params);
}

/** 当前取词函数；`apply()` 里 locale 可用时替换为绑定版（每次调用按当前语言取词）。 */
let t = fallbackTranslate;

/** 动作条按钮的通用内联样式（官方 action strip 用 hashed CSS，插件不复制它）。 */
const BUTTON_STYLE = {
	display: 'inline-flex',
	alignItems: 'center',
	justifyContent: 'center',
	width: 24,
	height: 24,
	padding: 0,
	border: 0,
	borderRadius: 6,
	background: 'transparent',
	color: 'inherit',
	cursor: 'pointer',
	opacity: 1
};

const DISABLED_STYLE = {
	opacity: 0.4,
	cursor: 'default'
};

/** 从一个 assistant 节点拼出纯文本（只取 text 块，思考/工具不朗读）。 */
function textOfNode(node) {
	if (!node || node.kind !== 'assistant' || !Array.isArray(node.blocks)) {
		return '';
	}
	const parts = [];
	for (let i = 0; i < node.blocks.length; i++) {
		const block = node.blocks[i];
		if (block && block.kind === 'text' && typeof block.text === 'string') {
			parts.push(block.text);
		}
	}
	return parts.join('');
}

/**
 * 把正文 Markdown 变成适合朗读/分享的纯文本。
 *
 * 【为什么在 Web 侧做】ArkTS 侧只有系统 TTS/TextReader，不该再解析 Markdown；
 * chat-demo 的 `filter_markdown` 是服务端能力，端侧没有对应开关。这里做最小清洗：
 * 去掉围栏代码、图片/链接目标、强调标记、标题/列表/引用前缀与表格分隔行；
 * 宁可少读一点，也不要把 `**`、反引号和 URL 念出来。
 */
function speechTextOf(markdown) {
	let text = String(markdown || '');
	text = text.replace(/```[\s\S]*?```/g, '\n');
	text = text.replace(/~~~[\s\S]*?~~~/g, '\n');
	text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
	text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
	text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
	text = text.replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '');
	text = text.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, '');
	text = text.replace(/\|/g, t('speech.tableSeparator'));
	text = text.replace(/(\*\*|__|~~|\*|_|`)/g, '');
	text = text.replace(/[ \t]+\n/g, '\n');
	text = text.replace(/\n{3,}/g, '\n\n');
	return text.trim();
}

/** 在会话快照里按 messageId 找助手正文；找不到返回空串。 */
function findAssistantText(snapshot, messageId) {
	if (!snapshot || !snapshot.legacy || !Array.isArray(snapshot.legacy.nodes)) {
		return '';
	}
	const nodes = snapshot.legacy.nodes;
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i];
		if (node && node.kind === 'assistant' && node.messageId === messageId) {
			return textOfNode(node);
		}
	}
	return '';
}

/** 扬声器图标（16×16，跟随 currentColor）。 */
function speakerIcon() {
	return React.createElement('svg', {
		width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
		stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
		'aria-hidden': 'true'
	},
		React.createElement('path', { d: 'M4 9v6h4l5 4V5L8 9H4z' }),
		React.createElement('path', { d: 'M16.5 8.5a5 5 0 0 1 0 7' }),
		React.createElement('path', { d: 'M19 6a8.5 8.5 0 0 1 0 12' })
	);
}

/** 分享图标（16×16）。 */
function shareIcon() {
	return React.createElement('svg', {
		width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
		stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
		'aria-hidden': 'true'
	},
		React.createElement('path', { d: 'M12 3v11' }),
		React.createElement('path', { d: 'M8 7l4-4 4 4' }),
		React.createElement('path', { d: 'M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6' })
	);
}

/**
 * 动作条入口的防御壳：`useChat` 是会话标准 Hook，但插件可能被装到非会话槽位
 * 或未来上游改了 props 形状。缺它时**整条返回 null**（不调 Hook、不炸动作条）。
 */
function ReadAloudAction(props) {
	if (typeof props.useChat !== 'function') {
		return null;
	}
	return React.createElement(ReadAloudButtons, props);
}

/**
 * 一条助手消息的两枚动作。`useChat` 由会话标准 props 注入；桥由 ArkTS 的
 * `javaScriptProxy` 注册。两者任一缺失都禁用按钮，不静默失败。
 */
function ReadAloudButtons(props) {
	const messageId = props.messageId;
	const selector = React.useMemo(function () {
		return function (snapshot) {
			return findAssistantText(snapshot, messageId);
		};
	}, [messageId]);
	const text = props.useChat(selector);
	const spoken = React.useMemo(function () {
		return speechTextOf(text);
	}, [text]);
	/* 能力探测走适配层：桥名与降级说明只在那里维护；compat 缺失（浏览器里开）按无能力处理。 */
	const compat = typeof globalThis !== 'undefined' ? globalThis.__DSHM_COMPAT__ : undefined;
	const hasText = spoken.length > 0;
	const canRead = hasText && compat !== undefined && compat.has('readAloud');
	const canShare = hasText && compat !== undefined && compat.has('shareText');

	const onRead = React.useCallback(function () {
		if (!canRead) {
			return;
		}
		// call 永不抛：缺能力/抛错由兼容层记降级；动作条不加回执，避免破坏官方按钮行的排版
		compat.call('readAloud', spoken);
	}, [compat, canRead, spoken]);

	const onShare = React.useCallback(function () {
		if (!canShare) {
			return;
		}
		// 同上：分享失败只在平台层留痕，这里同样不抛
		compat.call('shareText', spoken);
	}, [compat, canShare, spoken]);

	const readLabel = canRead
		? t('a11y.read')
		: hasText ? t('a11y.readUnavailable') : t('a11y.noText');
	const shareLabel = canShare
		? t('a11y.share')
		: hasText ? t('a11y.shareUnavailable') : t('a11y.noText');

	return React.createElement('span', {
		'data-dshm-read-aloud': '1',
		style: { display: 'inline-flex', alignItems: 'center', gap: 2 }
	},
		React.createElement('button', {
			type: 'button',
			title: t('action.read'),
			'aria-label': readLabel,
			disabled: !canRead,
			onClick: onRead,
			style: canRead ? BUTTON_STYLE : Object.assign({}, BUTTON_STYLE, DISABLED_STYLE)
		}, speakerIcon()),
		React.createElement('button', {
			type: 'button',
			title: t('action.share'),
			'aria-label': shareLabel,
			disabled: !canShare,
			onClick: onShare,
			style: canShare ? BUTTON_STYLE : Object.assign({}, BUTTON_STYLE, DISABLED_STYLE)
		}, shareIcon())
	);
}

/** 注册动作条入口（官方 list slot；插件卸载时由 cordis 回收）。 */
function apply(ctx) {
	/*
	 * 文案跟随界面语言（与 dshm-office-system-preview 同序）：先注册字典，再取绑定版。
	 * 整段 try/catch —— locale 不可用或 ns 被占用时 t 保持 zh 纯函数兜底，
	 * 动作条照常注册，朗读/分享功能不受影响。
	 */
	try {
		ctx.effect(() => ctx.locale.register(NS, {
			zh,
			en
		}), 'dshm-read-aloud: dictionaries');
		const bound = ctx.locale.bind(NS);
		t = function (key, params) {
			return pickText(bound, key, params);
		};
	} catch (error) {
		// 文案失败不影响动作条：t 仍是上面的 zh 兜底
	}
	ctx.slots.inject('conversation.chat.assistant-actions', function () {
		return ctx.slots.register({
			name: 'conversation.chat.assistant-actions',
			id: 'dshm-read-aloud',
			order: 20
		}, ReadAloudAction);
	});
}

/** 本插件依赖的客户端服务。 */
const inject = ['slots', 'locale'];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
