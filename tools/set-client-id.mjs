#!/usr/bin/env node
/**
 * 在 `type: "entry"` 模块的 `module.json5` 里注入 / 更新 / 清除 Account Kit 的 `client_id` metadata。
 *
 * 【为什么需要它（2026-12-10 真机实测）】
 * 自签并行包 `com.dshm.dshclient.<自签后缀>` 点「登录华为账号」后，系统侧返回
 *   `Invalid input parameter value. Invalid clientId or profile.`
 * 这句对应官方错误码 **1001502003 输入参数值无效**（《Account Kit 常见问题》account-faq-22），
 * 官方列的四条可能原因里，本工程只剩第一条成立：
 *   ① client_id 未配置或配置错误   ← 本工程 `module.json5` 里**根本没有** client_id
 *   ② Profile 文件无效             ← 已排除：Profile 由 HDC 签发（issuer=app_gallery），
 *                                     bundle / 有效期 / 设备 UDID 白名单 / development-certificate
 *                                     指纹四项全部与本机签名材料一致
 *   ③ 一键登录匿名手机号不对       ← 不适用（本工程走 `createLoginWithHuaweiIDRequest`）
 *   ④ scopes 与 permissions 均为空  ← 不适用（`forceLogin` 请求自带默认 scope）
 *
 * 【官方口径（《配置Client ID》account-client-id）】
 *   · 在 AGC「开发与服务 → 项目 → 应用 → 常规 > 应用」里读 **Client ID** 与 **APP ID**；
 *   · 两者**相同**则**无需配置**；**不同**则必须在 entry 模块 module.json5 里加 metadata
 *     `{ "name": "client_id", "value": "<应用 Client ID>" }`；
 *   · ⚠ 必须用**应用**的 Client ID，错配成**项目** Client ID 会导致接口调用报错。
 *
 * 【为什么是文本手术而不是 JSON5 解析后回写】
 * `entry/src/main/module.json5` 通篇带注释（材质档位、JIT 权限注入、快捷方式等），
 * 任何 parse → stringify 都会把注释清空。所以这里只做**定位 + 局部替换**：
 *   · 只认**模块级** metadata（出现在第一个 `"abilities"` 之前的那一处），
 *     不碰 ability 里的 `ohos.ability.shortcuts`；
 *   · 扫描时跳过字符串、行注释与块注释，避免把注释里的字样当成键。
 *
 * 用法：
 *   node tools/set-client-id.mjs --show                 # 打印当前状态
 *   node tools/set-client-id.mjs --set <应用 Client ID>
 *   node tools/set-client-id.mjs --clear
 *   node tools/set-client-id.mjs --check                # 只校验（缺 client_id 时退出码 1）
 *   追加 --all-entry 可同时处理 phone / tablet 等其它 type=entry 模块
 *   追加 --module <name> 只处理指定模块；追加 --file <path> 直接指定某个 module.json5
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** ── 参数解析 ─────────────────────────────────────────────────────────── */
function parseArgs(argv) {
	const opts = { mode: '', value: '', modules: [], files: [], allEntry: false, force: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--show') opts.mode = 'show';
		else if (a === '--check') opts.mode = 'check';
		else if (a === '--clear') opts.mode = 'clear';
		else if (a === '--all-entry') opts.allEntry = true;
		else if (a === '--force') opts.force = true;
		else if (a === '--set') { opts.mode = 'set'; opts.value = String(argv[++i] ?? ''); }
		else if (a === '--module') opts.modules.push(String(argv[++i] ?? ''));
		else if (a === '--file') opts.files.push(String(argv[++i] ?? ''));
		else { console.error(`未知参数：${a}`); process.exit(2); }
	}
	if (opts.mode === '') { console.error('必须给一个动作：--show / --check / --set <id> / --clear'); process.exit(2); }
	return opts;
}

/** ── 词法扫描：跳过字符串与注释 ───────────────────────────────────────── */
function skipString(src, i) {
	const q = src[i];
	i++;
	while (i < src.length) {
		if (src[i] === '\\') { i += 2; continue; }
		if (src[i] === q) return i + 1;
		i++;
	}
	return i;
}

/** 跳过一段空白 / 注释，返回下一个有效字符下标（越过它）。 */
function skipTrivia(src, i, end) {
	while (i < end) {
		const c = src[i];
		if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
		if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? end : n + 1; continue; }
		if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? end : n + 2; continue; }
		break;
	}
	return i;
}

/** 从 `openIdx`（`[` 或 `{`）起做括号配对，返回配对闭合符下标；失败返回 -1。 */
function matchBracket(src, openIdx, open, close, end) {
	let depth = 0;
	let i = openIdx;
	while (i < end) {
		const c = src[i];
		if (c === '"' || c === "'") { i = skipString(src, i); continue; }
		if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? end : n + 1; continue; }
		if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? end : n + 2; continue; }
		if (c === open) depth++;
		else if (c === close) { depth--; if (depth === 0) return i; }
		i++;
	}
	return -1;
}

/** 找键名 `"key"` 的下标（跳过字符串与注释），找不到返回 -1。 */
function findKey(src, key, from, end) {
	const needle = `"${key}"`;
	let i = from;
	while (i < end) {
		const c = src[i];
		if (c === '"' || c === "'") {
			if (c === '"' && src.startsWith(needle, i)) {
				const after = skipTrivia(src, i + needle.length, end);
				if (src[after] === ':') return i;
			}
			i = skipString(src, i);
			continue;
		}
		if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? end : n + 1; continue; }
		if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? end : n + 2; continue; }
		i++;
	}
	return -1;
}

/** 读键名对应的字符串值；不是字符串返回 null。 */
function readStringValue(src, keyIdx, end) {
	/* keyIdx 指向键名的起始引号：先越过整个键名字符串，再找冒号，最后读值 */
	const afterKey = skipString(src, keyIdx);
	const colon = skipTrivia(src, afterKey, end);
	if (src[colon] !== ':') return null;
	const start = skipTrivia(src, colon + 1, end);
	if (src[start] !== '"' && src[start] !== "'") return null;
	const stop = skipString(src, start);
	return src.slice(start + 1, stop - 1);
}

/** ── 定位模块级 metadata 数组 ─────────────────────────────────────────── */
function locateModuleMetadata(src) {
	const end = src.length;
	const abilitiesIdx = findKey(src, 'abilities', 0, end);
	const metaIdx = findKey(src, 'metadata', 0, end);
	if (metaIdx < 0) return null;
	/* 第一处 metadata 若在 abilities 之后，说明它是 ability 里的，不是模块级 */
	if (abilitiesIdx >= 0 && metaIdx > abilitiesIdx) return null;
	const colon = skipTrivia(src, metaIdx + '"metadata"'.length, end);
	const open = skipTrivia(src, colon + 1, end);
	if (src[open] !== '[') return null;
	const close = matchBracket(src, open, '[', ']', end);
	if (close < 0) return null;
	const lineStart = src.lastIndexOf('\n', metaIdx) + 1;
	const keyIndent = (src.slice(lineStart, metaIdx).match(/^[ \t]*/) ?? [''])[0];
	return { metaIdx, open, close, keyIndent };
}

/** 列出数组里的直接对象子元素 `[start, end]`（end 为 `}` 下标）。 */
function listObjects(src, open, close) {
	const objs = [];
	let i = open + 1;
	while (i < close) {
		const c = src[i];
		if (c === '"' || c === "'") { i = skipString(src, i); continue; }
		if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? close : n + 1; continue; }
		if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? close : n + 2; continue; }
		if (c === '{') {
			const e = matchBracket(src, i, '{', '}', close);
			if (e < 0) break;
			objs.push([i, e]);
			i = e + 1;
			continue;
		}
		i++;
	}
	return objs;
}

/** 找数组里 `name === client_id` 的那个对象。 */
function findClientIdObject(src, span) {
	for (const [s, e] of listObjects(src, span.open, span.close)) {
		const nameIdx = findKey(src, 'name', s, e + 1);
		if (nameIdx < 0) continue;
		if (readStringValue(src, nameIdx, e + 1) === 'client_id') return [s, e];
	}
	return null;
}

/**
 * 探测数组里**已有元素**的缩进，插入时照抄——本仓库 `module.json5` 用两个空格，
 * 而 `tools/` 下的脚本习惯用 Tab，硬编码任一种都会把文件风格搅乱。
 */
function detectIndent(src, span) {
	const keyIndent = span.keyIndent;
	const fallbackUnit = keyIndent.includes('\t') ? '\t' : '  ';
	const fallback = {
		childIndent: keyIndent + fallbackUnit,
		fieldIndent: keyIndent + fallbackUnit + fallbackUnit
	};
	const objs = listObjects(src, span.open, span.close);
	if (objs.length === 0) return fallback;
	const [s, e] = objs[0];
	/* 已有元素和 `[` 同行（单行数组）时没有可抄的缩进 */
	if (src.lastIndexOf('\n', s) < span.open) return fallback;
	const childIndent = (src.slice(src.lastIndexOf('\n', s) + 1, s).match(/^[ \t]*/) ?? [''])[0];
	let fieldIndent = childIndent + fallbackUnit;
	const keyIdx = findKey(src, 'name', s, e + 1);
	if (keyIdx >= 0 && src.lastIndexOf('\n', keyIdx) > s) {
		const cand = (src.slice(src.lastIndexOf('\n', keyIdx) + 1, keyIdx).match(/^[ \t]*/) ?? [''])[0];
		if (cand.length > childIndent.length) fieldIndent = cand;
	}
	return { childIndent, fieldIndent };
}

/** ── 三个动作 ─────────────────────────────────────────────────────────── */
function showState(file) {
	const src = readFileSync(file, 'utf8');
	const span = locateModuleMetadata(src);
	if (!span) return { found: false, reason: '未找到模块级 metadata 数组' };
	const obj = findClientIdObject(src, span);
	if (!obj) return { found: false, reason: '模块级 metadata 里没有 client_id' };
	const valueIdx = findKey(src, 'value', obj[0], obj[1] + 1);
	const value = valueIdx < 0 ? null : readStringValue(src, valueIdx, obj[1] + 1);
	return { found: true, value };
}

function setClientId(file, value) {
	const src = readFileSync(file, 'utf8');
	const span = locateModuleMetadata(src);
	if (!span) throw new Error(`${file}：未找到模块级 metadata 数组`);
	const obj = findClientIdObject(src, span);
	if (obj) {
		const valueIdx = findKey(src, 'value', obj[0], obj[1] + 1);
		if (valueIdx >= 0) {
			const colon = skipTrivia(src, valueIdx + '"value"'.length, obj[1] + 1);
			const start = skipTrivia(src, colon + 1, obj[1] + 1);
			const stop = skipString(src, start);
			const next = src.slice(0, start) + `"${value}"` + src.slice(stop);
			writeFileSync(file, next, 'utf8');
			return 'updated';
		}
		/* 有 name 没 value：在 `}` 前补一行 value */
		const lineStart = src.lastIndexOf('\n', obj[1]) + 1;
		const closeIndent = (src.slice(lineStart, obj[1]).match(/^[ \t]*/) ?? [''])[0];
		const unit = closeIndent.includes('\t') ? '\t' : '  ';
		const fieldIndent = closeIndent + unit;
		const before = src.slice(0, obj[1]);
		const trimmed = before.replace(/[ \t]*$/, '');
		const needsComma = !trimmed.endsWith(',') && !trimmed.endsWith('{');
		const next = trimmed + (needsComma ? ',' : '') + `\n${fieldIndent}"value": "${value}"\n${closeIndent}` + src.slice(obj[1]);
		writeFileSync(file, next, 'utf8');
		return 'updated';
	}
	/* 没有就插到数组最前面：避开「末尾元素有没有逗号」这件事 */
	const { childIndent, fieldIndent } = detectIndent(src, span);
	/*
	 * `[` 后面本来就是换行才补一个前导换行；单行数组（`[{…}]`）不能补，
	 * 否则 `--clear` 之后会多出一个换行，往返就不逐字节一致了。
	 */
	const lead = src[span.open + 1] === '\n' || src[span.open + 1] === '\r' ? '\n' : '';
	const block = `${lead}${childIndent}{\n${fieldIndent}"name": "client_id",\n${fieldIndent}"value": "${value}"\n${childIndent}},`;
	const next = src.slice(0, span.open + 1) + block + src.slice(span.open + 1);
	writeFileSync(file, next, 'utf8');
	return 'inserted';
}

function clearClientId(file) {
	const src = readFileSync(file, 'utf8');
	const span = locateModuleMetadata(src);
	if (!span) throw new Error(`${file}：未找到模块级 metadata 数组`);
	const obj = findClientIdObject(src, span);
	if (!obj) return 'absent';
	/*
	 * 按「整行」删：起点 = 对象所在行的行首，终点 = `}`（及其同行逗号）之后的换行。
	 * 这样删完不会留下半截缩进，也不会给前一个元素留下悬空逗号（JSON5 允许尾逗号）。
	 */
	let start = src.lastIndexOf('\n', obj[0]) + 1;
	if (start <= span.open) {
		/* 对象和 `[` 同行：只回退到 `[` 之后的空白，绝不删掉 `[` */
		start = obj[0];
		while (start > span.open + 1 && (src[start - 1] === ' ' || src[start - 1] === '\t')) start--;
	}
	let end = obj[1] + 1;
	if (src[end] === ',') end++;
	while (end < span.close && (src[end] === ' ' || src[end] === '\t')) end++;
	if (src[end] === '\n') end++;
	const next = src.slice(0, start) + src.slice(end);
	writeFileSync(file, next, 'utf8');
	return 'removed';
}

/** ── 模块发现 ─────────────────────────────────────────────────────────── */
function moduleJson5Path(name) {
	return join(ROOT, name, 'src', 'main', 'module.json5');
}

function moduleType(file) {
	const src = readFileSync(file, 'utf8');
	const idx = findKey(src, 'type', 0, src.length);
	return idx < 0 ? '' : (readStringValue(src, idx, src.length) ?? '');
}

function resolveTargets(opts) {
	if (opts.files.length > 0) {
		return opts.files.map((f) => ({ name: f, file: resolve(f) }));
	}
	if (opts.modules.length > 0) {
		return opts.modules.map((m) => ({ name: m, file: moduleJson5Path(m) }));
	}
	const names = readdirSync(ROOT, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name)
		.filter((n) => existsSync(moduleJson5Path(n)));
	const entries = names
		.map((n) => ({ name: n, file: moduleJson5Path(n), type: moduleType(moduleJson5Path(n)) }))
		.filter((m) => m.type === 'entry');
	entries.sort((a, b) => (a.name === 'entry' ? -1 : b.name === 'entry' ? 1 : a.name.localeCompare(b.name)));
	return opts.allEntry ? entries : entries.filter((m) => m.name === 'entry');
}

/** ── 主流程 ───────────────────────────────────────────────────────────── */
const opts = parseArgs(process.argv.slice(2));
const targets = resolveTargets(opts);
if (targets.length === 0) { console.error('没有找到 type=entry 的模块'); process.exit(2); }

if (opts.mode === 'set') {
	if (!/^\d{6,}$/.test(opts.value) && !opts.force) {
		console.error(`Client ID 形态不对：${JSON.stringify(opts.value)}`);
		console.error('AGC 的应用 Client ID 是一串纯数字（与 APP ID 同形）。确认无误请加 --force。');
		process.exit(2);
	}
}

let failed = false;
for (const t of targets) {
	if (!existsSync(t.file)) { console.error(`✗ ${t.name}：${t.file} 不存在`); failed = true; continue; }
	try {
		if (opts.mode === 'show') {
			const s = showState(t.file);
			console.log(s.found ? `${t.name}: client_id = ${JSON.stringify(s.value)}` : `${t.name}: ${s.reason}`);
		} else if (opts.mode === 'check') {
			const s = showState(t.file);
			if (s.found) console.log(`✅ ${t.name}: client_id = ${JSON.stringify(s.value)}`);
			else { console.error(`❌ ${t.name}: ${s.reason}`); failed = true; }
		} else if (opts.mode === 'set') {
			const how = setClientId(t.file, opts.value);
			const s = showState(t.file);
			console.log(`✅ ${t.name}: ${how} → client_id = ${JSON.stringify(s.value)}`);
		} else if (opts.mode === 'clear') {
			const how = clearClientId(t.file);
			console.log(`✅ ${t.name}: ${how}`);
		}
	} catch (e) {
		console.error(`✗ ${t.name}：${e instanceof Error ? e.message : String(e)}`);
		failed = true;
	}
}
process.exit(failed ? 1 : 0);
