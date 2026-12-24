import fuzzysort from "./fuzzysort.js";
//#region lib/types/index.js
/**
* Multilingual fuzzy search over an in-memory list.
*
* A {@link TextSearchIndex} prepares every key of a list once, then answers
* any number of queries over that list. `fuzzy` keys (names, titles, labels,
* readable ids) match as substrings or as fuzzysort subsequences that start at
* a word start, so `cpt` finds `compact` while `fab` does not match inside
* `Refactor build`. `substring` keys (descriptions, prompts, paths, opaque
* ids) match only as a contiguous substring of each query term: a subsequence
* scattered across a long sentence is noise. Every key may carry several
* values, such as every language of a localized title. Both key kinds ignore
* case, width (NFKC), U+0300–U+036F diacritics, and the stroke of letters such
* as `ł` and `ø`. Matching requires every whitespace-separated query term to
* match some key of the item.
*
* Each term scores by its best tier: a fuzzy-key prefix, then a fuzzy-key
* substring, then a fuzzy subsequence ordered by fuzzysort score, then a
* substring-key hit. Equal scores keep the build order, so a term that
* prefixes every name leaves the list in product order.
*
* @module @deepseek-ai/dsh-util-text-search
*/
/** Tier bases; a fuzzy subsequence hit adds its fuzzysort score in [0, 1) to its base. */
const FUZZY_PREFIX = 4;
const FUZZY_SUBSTRING = 3;
const FUZZY_SUBSEQUENCE = 2;
const SUBSTRING = 1;
/**
* Every language of a localized value.
* @param text - plain or localized text.
* @returns the plain string, or every locale's value; none when absent.
*/
function localizedValues(text) {
	if (text === void 0) return [];
	return typeof text === "string" ? [text] : Object.values(text);
}
const WORD_CHAR = /[\p{L}\p{N}]/u;
const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;
/** Scripts written without spaces between words; each of their characters starts a word. */
const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u;
/** The code point starting at UTF-16 offset `index`, which callers keep inside `text`. */
function codePointAt(text, index) {
	return String.fromCodePoint(text.codePointAt(index));
}
/** The code point ending just before UTF-16 offset `index`. */
function codePointBefore(text, index) {
	const low = text.charCodeAt(index - 1);
	return codePointAt(text, low >= 56320 && low <= 57343 && index >= 2 ? index - 2 : index - 1);
}
/**
* Whether the code point at UTF-16 offset `index` of `text` starts a word: after a separator,
* at a camel-case hump, or in an unspaced script.
*/
function wordStart(text, index) {
	if (index === 0) return true;
	const char = codePointAt(text, index);
	const previous = codePointBefore(text, index);
	return !WORD_CHAR.test(previous) || UNSPACED.test(char) || UPPER.test(char) && LOWER.test(previous);
}
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
/** Combining diacritical marks; other scripts' combining marks, such as kana voicing or Indic vowel signs, change the letter and stay. */
const DIACRITIC = /[\u0300-\u036f]/gu;
/** Letters with a built-in stroke that decomposition leaves intact, mapped to their base letter. */
const STROKED = {
	"ø": "o",
	"Ø": "O",
	"ł": "l",
	"Ł": "L",
	"đ": "d",
	"Đ": "D",
	"ð": "d",
	"Ð": "D",
	"ı": "i",
	"ħ": "h",
	"Ħ": "H",
	"ŧ": "t",
	"Ŧ": "T"
};
const STROKED_CHAR = /[øØłŁđĐðÐıħĦŧŦ]/gu;
/** Width- and diacritic-insensitive form that keeps case, so camel-case humps survive for word starts. */
function strip(value) {
	if (PRINTABLE_ASCII.test(value)) return value;
	return value.normalize("NFKD").replace(DIACRITIC, "").normalize("NFKC").replace(STROKED_CHAR, (char) => STROKED[char]);
}
/** Case-, width-, and diacritic-insensitive form used for substring tests. */
function fold(value) {
	return strip(value).toLowerCase();
}
/**
* Prepare one item's keys, reusing an earlier index's preparation of the same string.
* @param keys - the item's search text.
* @param reuse - preparations of the index being updated, if any.
* @param into - preparations of the index being built; receives every string this item uses.
*/
function prepareKeys(keys, reuse, into) {
	return {
		fuzzy: (keys.fuzzy ?? []).flatMap((value) => {
			if (value === void 0 || value === "") return [];
			let name = into.fuzzy.get(value) ?? reuse?.fuzzy.get(value);
			if (name === void 0) {
				const stripped = strip(value);
				name = {
					stripped,
					folded: stripped.toLowerCase(),
					starts: void 0,
					tails: /* @__PURE__ */ new Map()
				};
			}
			into.fuzzy.set(value, name);
			return [name];
		}),
		substring: (keys.substring ?? []).flatMap((value) => {
			if (value === void 0 || value === "") return [];
			const folded = into.substring.get(value) ?? reuse?.substring.get(value) ?? fold(value);
			into.substring.set(value, folded);
			return [folded];
		})
	};
}
/** Prepare every item's keys. */
function build(items, keys, reuse) {
	const preparations = {
		fuzzy: /* @__PURE__ */ new Map(),
		substring: /* @__PURE__ */ new Map()
	};
	return {
		keys: items.map((item) => prepareKeys(keys(item), reuse, preparations)),
		preparations
	};
}
/** Whether every character of `term` occurs in `text` in order; a cheap filter before fuzzysort. */
function inOrder(term, text) {
	let at = 0;
	for (const char of term) {
		at = text.indexOf(char, at);
		if (at === -1) return false;
		at += char.length;
	}
	return true;
}
/**
* The best fuzzysort score of a term over the subsequences of `name` that start at a word start.
* fuzzysort reports one alignment per target, so each word start whose character equals the term's
* first character is tried as its own target.
*/
function fuzzyNameScore(term, name) {
	if (!inOrder(term.folded, name.folded)) return void 0;
	if (name.starts === void 0) {
		const starts = [];
		let index = 0;
		for (const char of name.stripped) {
			if (wordStart(name.stripped, index)) starts.push(index);
			index += char.length;
		}
		name.starts = starts;
	}
	const first = codePointAt(term.stripped, 0).toLowerCase();
	let best;
	for (const start of name.starts) {
		if (codePointAt(name.stripped, start).toLowerCase() !== first) continue;
		let tail = name.tails.get(start);
		if (tail === void 0) {
			tail = fuzzysort.prepare(name.stripped.slice(start));
			name.tails.set(start, tail);
		}
		const result = fuzzysort.single(term.stripped, tail);
		if (result !== null && wordStart(name.stripped, start + result.indexes[0])) best = best === void 0 ? result.score : Math.max(best, result.score);
	}
	return best;
}
/** The best score of one term over one item's keys, or undefined when no key matches. */
function termScore(term, keys) {
	let best;
	const take = (score) => {
		best = best === void 0 ? score : Math.max(best, score);
	};
	for (const name of keys.fuzzy) {
		const at = name.folded.indexOf(term.folded);
		if (at === 0) take(FUZZY_PREFIX);
		else if (at > 0) take(FUZZY_SUBSTRING);
		else {
			const score = fuzzyNameScore(term, name);
			if (score !== void 0) take(FUZZY_SUBSEQUENCE + Math.min(score, .99));
		}
	}
	for (const text of keys.substring) if (text.includes(term.folded)) take(SUBSTRING);
	return best;
}
/**
* Search index over one list. The constructor prepares every key of every
* item; {@link TextSearchIndex.search} then answers queries without
* re-reading the items or their keys. An index holds its list by reference and
* never changes: callers must not mutate the list or its items, and call
* {@link TextSearchIndex.update} with a new list when the list or any item's
* keys change.
*/
var TextSearchIndex = class TextSearchIndex {
	#items;
	#keys;
	#preparations;
	/**
	* Prepare every key of every item.
	* @param items - candidates in their display order, which ties keep.
	* @param keys - the search text of one item, called once per item here.
	*/
	constructor(items, keys) {
		const built = build(items, keys, void 0);
		this.#items = items;
		this.#keys = built.keys;
		this.#preparations = built.preparations;
	}
	/**
	* Build the index of a changed list. Items added, removed, reordered, or
	* changed are all expressed by the complete new list; a key string that this
	* index already prepared is reused instead of prepared again, and strings no
	* item uses any more are not carried over. This index stays valid.
	* @param items - the complete new list in display order.
	* @param keys - the search text of one item, called once per item here.
	* @returns a new index over `items`.
	*/
	update(items, keys) {
		const next = new TextSearchIndex([], keys);
		const built = build(items, keys, this.#preparations);
		next.#items = items;
		next.#keys = built.keys;
		next.#preparations = built.preparations;
		return next;
	}
	/**
	* Filter and rank the indexed items by a query.
	* @param query - the user's search text.
	* @returns the build list itself when the query is blank or holds only
	* combining marks; otherwise the items matching every query term, best total
	* score first and build order on ties.
	*/
	search(query) {
		const terms = query.trim().split(/\s+/u).map((term) => ({
			stripped: strip(term),
			folded: fold(term)
		})).filter((term) => term.folded !== "");
		if (terms.length === 0) return this.#items;
		const ranked = [];
		this.#keys.forEach((itemKeys, index) => {
			let score = 0;
			for (const term of terms) {
				const hit = termScore(term, itemKeys);
				if (hit === void 0) return;
				score += hit;
			}
			ranked.push({
				index,
				score
			});
		});
		ranked.sort((left, right) => right.score - left.score || left.index - right.index);
		return ranked.map((entry) => this.#items[entry.index]);
	}
};
//#endregion
export { TextSearchIndex, localizedValues };
