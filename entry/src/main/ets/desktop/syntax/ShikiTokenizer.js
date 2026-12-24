// Shiki, VS Code TextMate and regex units from packaged vendor-BbxlSmxu.js.map.
// See the Markdown syntax third-party notices for the original licenses.
const performance = globalThis.performance ?? { now: () => Date.now() };
const TOKENIZATION_TIMED_OUT = new Error('Incomplete syntax tokenization');
const units = {
  // ../../../../node_modules/.pnpm/@shikijs+types@4.4.3/node_modules/@shikijs/types/dist/index.mjs
  0: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ShikiError = void 0;
    //#region src/error.ts
    var ShikiError = class extends Error {
        constructor(message) {
            super(message);
            this.name = "ShikiError";
        }
    };
    exports.ShikiError = ShikiError;
  },
  // ../../../../node_modules/.pnpm/@shikijs+vscode-textmate@10.0.2/node_modules/@shikijs/vscode-textmate/dist/index.js
  1: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.disposeOnigString = exports.Theme = exports.Registry = exports.INITIAL = exports.FontStyle = exports.FindOption = exports.EncodedTokenMetadata = void 0;
    // src/utils.ts
    function clone(something) {
        return doClone(something);
    }
    function doClone(something) {
        if (Array.isArray(something)) {
            return cloneArray(something);
        }
        if (something instanceof RegExp) {
            return something;
        }
        if (typeof something === "object") {
            return cloneObj(something);
        }
        return something;
    }
    function cloneArray(arr) {
        let r = [];
        for (let i = 0, len = arr.length; i < len; i++) {
            r[i] = doClone(arr[i]);
        }
        return r;
    }
    function cloneObj(obj) {
        let r = {};
        for (let key in obj) {
            r[key] = doClone(obj[key]);
        }
        return r;
    }
    function mergeObjects(target, ...sources) {
        sources.forEach((source) => {
            for (let key in source) {
                target[key] = source[key];
            }
        });
        return target;
    }
    function basename(path) {
        const idx = ~path.lastIndexOf("/") || ~path.lastIndexOf("\\");
        if (idx === 0) {
            return path;
        }
        else if (~idx === path.length - 1) {
            return basename(path.substring(0, path.length - 1));
        }
        else {
            return path.substr(~idx + 1);
        }
    }
    var CAPTURING_REGEX_SOURCE = /\$(\d+)|\${(\d+):\/(downcase|upcase)}/g;
    var RegexSource = class {
        static hasCaptures(regexSource) {
            if (regexSource === null) {
                return false;
            }
            CAPTURING_REGEX_SOURCE.lastIndex = 0;
            return CAPTURING_REGEX_SOURCE.test(regexSource);
        }
        static replaceCaptures(regexSource, captureSource, captureIndices) {
            return regexSource.replace(CAPTURING_REGEX_SOURCE, (match, index, commandIndex, command) => {
                let capture = captureIndices[parseInt(index || commandIndex, 10)];
                if (capture) {
                    let result = captureSource.substring(capture.start, capture.end);
                    while (result[0] === ".") {
                        result = result.substring(1);
                    }
                    switch (command) {
                        case "downcase":
                            return result.toLowerCase();
                        case "upcase":
                            return result.toUpperCase();
                        default:
                            return result;
                    }
                }
                else {
                    return match;
                }
            });
        }
    };
    function strcmp(a, b) {
        if (a < b) {
            return -1;
        }
        if (a > b) {
            return 1;
        }
        return 0;
    }
    function strArrCmp(a, b) {
        if (a === null && b === null) {
            return 0;
        }
        if (!a) {
            return -1;
        }
        if (!b) {
            return 1;
        }
        let len1 = a.length;
        let len2 = b.length;
        if (len1 === len2) {
            for (let i = 0; i < len1; i++) {
                let res = strcmp(a[i], b[i]);
                if (res !== 0) {
                    return res;
                }
            }
            return 0;
        }
        return len1 - len2;
    }
    function isValidHexColor(hex) {
        if (/^#[0-9a-f]{6}$/i.test(hex)) {
            return true;
        }
        if (/^#[0-9a-f]{8}$/i.test(hex)) {
            return true;
        }
        if (/^#[0-9a-f]{3}$/i.test(hex)) {
            return true;
        }
        if (/^#[0-9a-f]{4}$/i.test(hex)) {
            return true;
        }
        return false;
    }
    function escapeRegExpCharacters(value) {
        return value.replace(/[\-\\\{\}\*\+\?\|\^\$\.\,\[\]\(\)\#\s]/g, "\\$&");
    }
    var CachedFn = class {
        constructor(fn) {
            this.fn = fn;
        }
        cache = /* @__PURE__ */ new Map();
        get(key) {
            if (this.cache.has(key)) {
                return this.cache.get(key);
            }
            const value = this.fn(key);
            this.cache.set(key, value);
            return value;
        }
    };
    // src/theme.ts
    var Theme = class {
        constructor(_colorMap, _defaults, _root) {
            this._colorMap = _colorMap;
            this._defaults = _defaults;
            this._root = _root;
        }
        static createFromRawTheme(source, colorMap) {
            return this.createFromParsedTheme(parseTheme(source), colorMap);
        }
        static createFromParsedTheme(source, colorMap) {
            return resolveParsedThemeRules(source, colorMap);
        }
        _cachedMatchRoot = new CachedFn((scopeName) => this._root.match(scopeName));
        getColorMap() {
            return this._colorMap.getColorMap();
        }
        getDefaults() {
            return this._defaults;
        }
        match(scopePath) {
            if (scopePath === null) {
                return this._defaults;
            }
            const scopeName = scopePath.scopeName;
            const matchingTrieElements = this._cachedMatchRoot.get(scopeName);
            const effectiveRule = matchingTrieElements.find((v) => _scopePathMatchesParentScopes(scopePath.parent, v.parentScopes));
            if (!effectiveRule) {
                return null;
            }
            return new StyleAttributes(effectiveRule.fontStyle, effectiveRule.foreground, effectiveRule.background);
        }
    };
    exports.Theme = Theme;
    var ScopeStack = class _ScopeStack {
        constructor(parent, scopeName) {
            this.parent = parent;
            this.scopeName = scopeName;
        }
        static push(path, scopeNames) {
            for (const name of scopeNames) {
                path = new _ScopeStack(path, name);
            }
            return path;
        }
        static from(...segments) {
            let result = null;
            for (let i = 0; i < segments.length; i++) {
                result = new _ScopeStack(result, segments[i]);
            }
            return result;
        }
        push(scopeName) {
            return new _ScopeStack(this, scopeName);
        }
        getSegments() {
            let item = this;
            const result = [];
            while (item) {
                result.push(item.scopeName);
                item = item.parent;
            }
            result.reverse();
            return result;
        }
        toString() {
            return this.getSegments().join(" ");
        }
        extends(other) {
            if (this === other) {
                return true;
            }
            if (this.parent === null) {
                return false;
            }
            return this.parent.extends(other);
        }
        getExtensionIfDefined(base) {
            const result = [];
            let item = this;
            while (item && item !== base) {
                result.push(item.scopeName);
                item = item.parent;
            }
            return item === base ? result.reverse() : void 0;
        }
    };
    function _scopePathMatchesParentScopes(scopePath, parentScopes) {
        if (parentScopes.length === 0) {
            return true;
        }
        for (let index = 0; index < parentScopes.length; index++) {
            let scopePattern = parentScopes[index];
            let scopeMustMatch = false;
            if (scopePattern === ">") {
                if (index === parentScopes.length - 1) {
                    return false;
                }
                scopePattern = parentScopes[++index];
                scopeMustMatch = true;
            }
            while (scopePath) {
                if (_matchesScope(scopePath.scopeName, scopePattern)) {
                    break;
                }
                if (scopeMustMatch) {
                    return false;
                }
                scopePath = scopePath.parent;
            }
            if (!scopePath) {
                return false;
            }
            scopePath = scopePath.parent;
        }
        return true;
    }
    function _matchesScope(scopeName, scopePattern) {
        return scopePattern === scopeName || scopeName.startsWith(scopePattern) && scopeName[scopePattern.length] === ".";
    }
    var StyleAttributes = class {
        constructor(fontStyle, foregroundId, backgroundId) {
            this.fontStyle = fontStyle;
            this.foregroundId = foregroundId;
            this.backgroundId = backgroundId;
        }
    };
    function parseTheme(source) {
        if (!source) {
            return [];
        }
        if (!source.settings || !Array.isArray(source.settings)) {
            return [];
        }
        let settings = source.settings;
        let result = [], resultLen = 0;
        for (let i = 0, len = settings.length; i < len; i++) {
            let entry = settings[i];
            if (!entry.settings) {
                continue;
            }
            let scopes;
            if (typeof entry.scope === "string") {
                let _scope = entry.scope;
                _scope = _scope.replace(/^[,]+/, "");
                _scope = _scope.replace(/[,]+$/, "");
                scopes = _scope.split(",");
            }
            else if (Array.isArray(entry.scope)) {
                scopes = entry.scope;
            }
            else {
                scopes = [""];
            }
            let fontStyle = -1 /* NotSet */;
            if (typeof entry.settings.fontStyle === "string") {
                fontStyle = 0 /* None */;
                let segments = entry.settings.fontStyle.split(" ");
                for (let j = 0, lenJ = segments.length; j < lenJ; j++) {
                    let segment = segments[j];
                    switch (segment) {
                        case "italic":
                            fontStyle = fontStyle | 1 /* Italic */;
                            break;
                        case "bold":
                            fontStyle = fontStyle | 2 /* Bold */;
                            break;
                        case "underline":
                            fontStyle = fontStyle | 4 /* Underline */;
                            break;
                        case "strikethrough":
                            fontStyle = fontStyle | 8 /* Strikethrough */;
                            break;
                    }
                }
            }
            let foreground = null;
            if (typeof entry.settings.foreground === "string" && isValidHexColor(entry.settings.foreground)) {
                foreground = entry.settings.foreground;
            }
            let background = null;
            if (typeof entry.settings.background === "string" && isValidHexColor(entry.settings.background)) {
                background = entry.settings.background;
            }
            for (let j = 0, lenJ = scopes.length; j < lenJ; j++) {
                let _scope = scopes[j].trim();
                let segments = _scope.split(" ");
                let scope = segments[segments.length - 1];
                let parentScopes = null;
                if (segments.length > 1) {
                    parentScopes = segments.slice(0, segments.length - 1);
                    parentScopes.reverse();
                }
                result[resultLen++] = new ParsedThemeRule(scope, parentScopes, i, fontStyle, foreground, background);
            }
        }
        return result;
    }
    var ParsedThemeRule = class {
        constructor(scope, parentScopes, index, fontStyle, foreground, background) {
            this.scope = scope;
            this.parentScopes = parentScopes;
            this.index = index;
            this.fontStyle = fontStyle;
            this.foreground = foreground;
            this.background = background;
        }
    };
    var FontStyle = /* @__PURE__ */ ((FontStyle2) => {
        FontStyle2[FontStyle2["NotSet"] = -1] = "NotSet";
        FontStyle2[FontStyle2["None"] = 0] = "None";
        FontStyle2[FontStyle2["Italic"] = 1] = "Italic";
        FontStyle2[FontStyle2["Bold"] = 2] = "Bold";
        FontStyle2[FontStyle2["Underline"] = 4] = "Underline";
        FontStyle2[FontStyle2["Strikethrough"] = 8] = "Strikethrough";
        return FontStyle2;
    })(FontStyle || {});
    exports.FontStyle = FontStyle;
    function resolveParsedThemeRules(parsedThemeRules, _colorMap) {
        parsedThemeRules.sort((a, b) => {
            let r = strcmp(a.scope, b.scope);
            if (r !== 0) {
                return r;
            }
            r = strArrCmp(a.parentScopes, b.parentScopes);
            if (r !== 0) {
                return r;
            }
            return a.index - b.index;
        });
        let defaultFontStyle = 0 /* None */;
        let defaultForeground = "#000000";
        let defaultBackground = "#ffffff";
        while (parsedThemeRules.length >= 1 && parsedThemeRules[0].scope === "") {
            let incomingDefaults = parsedThemeRules.shift();
            if (incomingDefaults.fontStyle !== -1 /* NotSet */) {
                defaultFontStyle = incomingDefaults.fontStyle;
            }
            if (incomingDefaults.foreground !== null) {
                defaultForeground = incomingDefaults.foreground;
            }
            if (incomingDefaults.background !== null) {
                defaultBackground = incomingDefaults.background;
            }
        }
        let colorMap = new ColorMap(_colorMap);
        let defaults = new StyleAttributes(defaultFontStyle, colorMap.getId(defaultForeground), colorMap.getId(defaultBackground));
        let root = new ThemeTrieElement(new ThemeTrieElementRule(0, null, -1 /* NotSet */, 0, 0), []);
        for (let i = 0, len = parsedThemeRules.length; i < len; i++) {
            let rule = parsedThemeRules[i];
            root.insert(0, rule.scope, rule.parentScopes, rule.fontStyle, colorMap.getId(rule.foreground), colorMap.getId(rule.background));
        }
        return new Theme(colorMap, defaults, root);
    }
    var ColorMap = class {
        _isFrozen;
        _lastColorId;
        _id2color;
        _color2id;
        constructor(_colorMap) {
            this._lastColorId = 0;
            this._id2color = [];
            this._color2id = /* @__PURE__ */ Object.create(null);
            if (Array.isArray(_colorMap)) {
                this._isFrozen = true;
                for (let i = 0, len = _colorMap.length; i < len; i++) {
                    this._color2id[_colorMap[i]] = i;
                    this._id2color[i] = _colorMap[i];
                }
            }
            else {
                this._isFrozen = false;
            }
        }
        getId(color) {
            if (color === null) {
                return 0;
            }
            color = color.toUpperCase();
            let value = this._color2id[color];
            if (value) {
                return value;
            }
            if (this._isFrozen) {
                throw new Error(`Missing color in color map - ${color}`);
            }
            value = ++this._lastColorId;
            this._color2id[color] = value;
            this._id2color[value] = color;
            return value;
        }
        getColorMap() {
            return this._id2color.slice(0);
        }
    };
    var emptyParentScopes = Object.freeze([]);
    var ThemeTrieElementRule = class _ThemeTrieElementRule {
        scopeDepth;
        parentScopes;
        fontStyle;
        foreground;
        background;
        constructor(scopeDepth, parentScopes, fontStyle, foreground, background) {
            this.scopeDepth = scopeDepth;
            this.parentScopes = parentScopes || emptyParentScopes;
            this.fontStyle = fontStyle;
            this.foreground = foreground;
            this.background = background;
        }
        clone() {
            return new _ThemeTrieElementRule(this.scopeDepth, this.parentScopes, this.fontStyle, this.foreground, this.background);
        }
        static cloneArr(arr) {
            let r = [];
            for (let i = 0, len = arr.length; i < len; i++) {
                r[i] = arr[i].clone();
            }
            return r;
        }
        acceptOverwrite(scopeDepth, fontStyle, foreground, background) {
            if (this.scopeDepth > scopeDepth) {
                console.log("how did this happen?");
            }
            else {
                this.scopeDepth = scopeDepth;
            }
            if (fontStyle !== -1 /* NotSet */) {
                this.fontStyle = fontStyle;
            }
            if (foreground !== 0) {
                this.foreground = foreground;
            }
            if (background !== 0) {
                this.background = background;
            }
        }
    };
    var ThemeTrieElement = class _ThemeTrieElement {
        constructor(_mainRule, rulesWithParentScopes = [], _children = {}) {
            this._mainRule = _mainRule;
            this._children = _children;
            this._rulesWithParentScopes = rulesWithParentScopes;
        }
        _rulesWithParentScopes;
        static _cmpBySpecificity(a, b) {
            if (a.scopeDepth !== b.scopeDepth) {
                return b.scopeDepth - a.scopeDepth;
            }
            let aParentIndex = 0;
            let bParentIndex = 0;
            while (true) {
                if (a.parentScopes[aParentIndex] === ">") {
                    aParentIndex++;
                }
                if (b.parentScopes[bParentIndex] === ">") {
                    bParentIndex++;
                }
                if (aParentIndex >= a.parentScopes.length || bParentIndex >= b.parentScopes.length) {
                    break;
                }
                const parentScopeLengthDiff = b.parentScopes[bParentIndex].length - a.parentScopes[aParentIndex].length;
                if (parentScopeLengthDiff !== 0) {
                    return parentScopeLengthDiff;
                }
                aParentIndex++;
                bParentIndex++;
            }
            return b.parentScopes.length - a.parentScopes.length;
        }
        match(scope) {
            if (scope !== "") {
                let dotIndex = scope.indexOf(".");
                let head;
                let tail;
                if (dotIndex === -1) {
                    head = scope;
                    tail = "";
                }
                else {
                    head = scope.substring(0, dotIndex);
                    tail = scope.substring(dotIndex + 1);
                }
                if (this._children.hasOwnProperty(head)) {
                    return this._children[head].match(tail);
                }
            }
            const rules = this._rulesWithParentScopes.concat(this._mainRule);
            rules.sort(_ThemeTrieElement._cmpBySpecificity);
            return rules;
        }
        insert(scopeDepth, scope, parentScopes, fontStyle, foreground, background) {
            if (scope === "") {
                this._doInsertHere(scopeDepth, parentScopes, fontStyle, foreground, background);
                return;
            }
            let dotIndex = scope.indexOf(".");
            let head;
            let tail;
            if (dotIndex === -1) {
                head = scope;
                tail = "";
            }
            else {
                head = scope.substring(0, dotIndex);
                tail = scope.substring(dotIndex + 1);
            }
            let child;
            if (this._children.hasOwnProperty(head)) {
                child = this._children[head];
            }
            else {
                child = new _ThemeTrieElement(this._mainRule.clone(), ThemeTrieElementRule.cloneArr(this._rulesWithParentScopes));
                this._children[head] = child;
            }
            child.insert(scopeDepth + 1, tail, parentScopes, fontStyle, foreground, background);
        }
        _doInsertHere(scopeDepth, parentScopes, fontStyle, foreground, background) {
            if (parentScopes === null) {
                this._mainRule.acceptOverwrite(scopeDepth, fontStyle, foreground, background);
                return;
            }
            for (let i = 0, len = this._rulesWithParentScopes.length; i < len; i++) {
                let rule = this._rulesWithParentScopes[i];
                if (strArrCmp(rule.parentScopes, parentScopes) === 0) {
                    rule.acceptOverwrite(scopeDepth, fontStyle, foreground, background);
                    return;
                }
            }
            if (fontStyle === -1 /* NotSet */) {
                fontStyle = this._mainRule.fontStyle;
            }
            if (foreground === 0) {
                foreground = this._mainRule.foreground;
            }
            if (background === 0) {
                background = this._mainRule.background;
            }
            this._rulesWithParentScopes.push(new ThemeTrieElementRule(scopeDepth, parentScopes, fontStyle, foreground, background));
        }
    };
    // src/encodedTokenAttributes.ts
    var EncodedTokenMetadata = class _EncodedTokenMetadata {
        static toBinaryStr(encodedTokenAttributes) {
            return encodedTokenAttributes.toString(2).padStart(32, "0");
        }
        static print(encodedTokenAttributes) {
            const languageId = _EncodedTokenMetadata.getLanguageId(encodedTokenAttributes);
            const tokenType = _EncodedTokenMetadata.getTokenType(encodedTokenAttributes);
            const fontStyle = _EncodedTokenMetadata.getFontStyle(encodedTokenAttributes);
            const foreground = _EncodedTokenMetadata.getForeground(encodedTokenAttributes);
            const background = _EncodedTokenMetadata.getBackground(encodedTokenAttributes);
            console.log({
                languageId,
                tokenType,
                fontStyle,
                foreground,
                background
            });
        }
        static getLanguageId(encodedTokenAttributes) {
            return (encodedTokenAttributes & 255 /* LANGUAGEID_MASK */) >>> 0 /* LANGUAGEID_OFFSET */;
        }
        static getTokenType(encodedTokenAttributes) {
            return (encodedTokenAttributes & 768 /* TOKEN_TYPE_MASK */) >>> 8 /* TOKEN_TYPE_OFFSET */;
        }
        static containsBalancedBrackets(encodedTokenAttributes) {
            return (encodedTokenAttributes & 1024 /* BALANCED_BRACKETS_MASK */) !== 0;
        }
        static getFontStyle(encodedTokenAttributes) {
            return (encodedTokenAttributes & 30720 /* FONT_STYLE_MASK */) >>> 11 /* FONT_STYLE_OFFSET */;
        }
        static getForeground(encodedTokenAttributes) {
            return (encodedTokenAttributes & 16744448 /* FOREGROUND_MASK */) >>> 15 /* FOREGROUND_OFFSET */;
        }
        static getBackground(encodedTokenAttributes) {
            return (encodedTokenAttributes & 4278190080 /* BACKGROUND_MASK */) >>> 24 /* BACKGROUND_OFFSET */;
        }
        /**
         * Updates the fields in `metadata`.
         * A value of `0`, `NotSet` or `null` indicates that the corresponding field should be left as is.
         */
        static set(encodedTokenAttributes, languageId, tokenType, containsBalancedBrackets, fontStyle, foreground, background) {
            let _languageId = _EncodedTokenMetadata.getLanguageId(encodedTokenAttributes);
            let _tokenType = _EncodedTokenMetadata.getTokenType(encodedTokenAttributes);
            let _containsBalancedBracketsBit = _EncodedTokenMetadata.containsBalancedBrackets(encodedTokenAttributes) ? 1 : 0;
            let _fontStyle = _EncodedTokenMetadata.getFontStyle(encodedTokenAttributes);
            let _foreground = _EncodedTokenMetadata.getForeground(encodedTokenAttributes);
            let _background = _EncodedTokenMetadata.getBackground(encodedTokenAttributes);
            if (languageId !== 0) {
                _languageId = languageId;
            }
            if (tokenType !== 8 /* NotSet */) {
                _tokenType = fromOptionalTokenType(tokenType);
            }
            if (containsBalancedBrackets !== null) {
                _containsBalancedBracketsBit = containsBalancedBrackets ? 1 : 0;
            }
            if (fontStyle !== -1 /* NotSet */) {
                _fontStyle = fontStyle;
            }
            if (foreground !== 0) {
                _foreground = foreground;
            }
            if (background !== 0) {
                _background = background;
            }
            return (_languageId << 0 /* LANGUAGEID_OFFSET */ | _tokenType << 8 /* TOKEN_TYPE_OFFSET */ | _containsBalancedBracketsBit << 10 /* BALANCED_BRACKETS_OFFSET */ | _fontStyle << 11 /* FONT_STYLE_OFFSET */ | _foreground << 15 /* FOREGROUND_OFFSET */ | _background << 24 /* BACKGROUND_OFFSET */) >>> 0;
        }
    };
    exports.EncodedTokenMetadata = EncodedTokenMetadata;
    function toOptionalTokenType(standardType) {
        return standardType;
    }
    function fromOptionalTokenType(standardType) {
        return standardType;
    }
    // src/matcher.ts
    function createMatchers(selector, matchesName) {
        const results = [];
        const tokenizer = newTokenizer(selector);
        let token = tokenizer.next();
        while (token !== null) {
            let priority = 0;
            if (token.length === 2 && token.charAt(1) === ":") {
                switch (token.charAt(0)) {
                    case "R":
                        priority = 1;
                        break;
                    case "L":
                        priority = -1;
                        break;
                    default:
                        console.log(`Unknown priority ${token} in scope selector`);
                }
                token = tokenizer.next();
            }
            let matcher = parseConjunction();
            results.push({ matcher, priority });
            if (token !== ",") {
                break;
            }
            token = tokenizer.next();
        }
        return results;
        function parseOperand() {
            if (token === "-") {
                token = tokenizer.next();
                const expressionToNegate = parseOperand();
                return (matcherInput) => !!expressionToNegate && !expressionToNegate(matcherInput);
            }
            if (token === "(") {
                token = tokenizer.next();
                const expressionInParents = parseInnerExpression();
                if (token === ")") {
                    token = tokenizer.next();
                }
                return expressionInParents;
            }
            if (isIdentifier(token)) {
                const identifiers = [];
                do {
                    identifiers.push(token);
                    token = tokenizer.next();
                } while (isIdentifier(token));
                return (matcherInput) => matchesName(identifiers, matcherInput);
            }
            return null;
        }
        function parseConjunction() {
            const matchers = [];
            let matcher = parseOperand();
            while (matcher) {
                matchers.push(matcher);
                matcher = parseOperand();
            }
            return (matcherInput) => matchers.every((matcher2) => matcher2(matcherInput));
        }
        function parseInnerExpression() {
            const matchers = [];
            let matcher = parseConjunction();
            while (matcher) {
                matchers.push(matcher);
                if (token === "|" || token === ",") {
                    do {
                        token = tokenizer.next();
                    } while (token === "|" || token === ",");
                }
                else {
                    break;
                }
                matcher = parseConjunction();
            }
            return (matcherInput) => matchers.some((matcher2) => matcher2(matcherInput));
        }
    }
    function isIdentifier(token) {
        return !!token && !!token.match(/[\w\.:]+/);
    }
    function newTokenizer(input) {
        let regex = /([LR]:|[\w\.:][\w\.:\-]*|[\,\|\-\(\)])/g;
        let match = regex.exec(input);
        return {
            next: () => {
                if (!match) {
                    return null;
                }
                const res = match[0];
                match = regex.exec(input);
                return res;
            }
        };
    }
    // src/onigLib.ts
    var FindOption = /* @__PURE__ */ ((FindOption2) => {
        FindOption2[FindOption2["None"] = 0] = "None";
        FindOption2[FindOption2["NotBeginString"] = 1] = "NotBeginString";
        FindOption2[FindOption2["NotEndString"] = 2] = "NotEndString";
        FindOption2[FindOption2["NotBeginPosition"] = 4] = "NotBeginPosition";
        FindOption2[FindOption2["DebugCall"] = 8] = "DebugCall";
        return FindOption2;
    })(FindOption || {});
    exports.FindOption = FindOption;
    function disposeOnigString(str) {
        if (typeof str.dispose === "function") {
            str.dispose();
        }
    }
    exports.disposeOnigString = disposeOnigString;
    // src/grammar/grammarDependencies.ts
    var TopLevelRuleReference = class {
        constructor(scopeName) {
            this.scopeName = scopeName;
        }
        toKey() {
            return this.scopeName;
        }
    };
    var TopLevelRepositoryRuleReference = class {
        constructor(scopeName, ruleName) {
            this.scopeName = scopeName;
            this.ruleName = ruleName;
        }
        toKey() {
            return `${this.scopeName}#${this.ruleName}`;
        }
    };
    var ExternalReferenceCollector = class {
        _references = [];
        _seenReferenceKeys = /* @__PURE__ */ new Set();
        get references() {
            return this._references;
        }
        visitedRule = /* @__PURE__ */ new Set();
        add(reference) {
            const key = reference.toKey();
            if (this._seenReferenceKeys.has(key)) {
                return;
            }
            this._seenReferenceKeys.add(key);
            this._references.push(reference);
        }
    };
    var ScopeDependencyProcessor = class {
        constructor(repo, initialScopeName) {
            this.repo = repo;
            this.initialScopeName = initialScopeName;
            this.seenFullScopeRequests.add(this.initialScopeName);
            this.Q = [new TopLevelRuleReference(this.initialScopeName)];
        }
        seenFullScopeRequests = /* @__PURE__ */ new Set();
        seenPartialScopeRequests = /* @__PURE__ */ new Set();
        Q;
        processQueue() {
            const q = this.Q;
            this.Q = [];
            const deps = new ExternalReferenceCollector();
            for (const dep of q) {
                collectReferencesOfReference(dep, this.initialScopeName, this.repo, deps);
            }
            for (const dep of deps.references) {
                if (dep instanceof TopLevelRuleReference) {
                    if (this.seenFullScopeRequests.has(dep.scopeName)) {
                        continue;
                    }
                    this.seenFullScopeRequests.add(dep.scopeName);
                    this.Q.push(dep);
                }
                else {
                    if (this.seenFullScopeRequests.has(dep.scopeName)) {
                        continue;
                    }
                    if (this.seenPartialScopeRequests.has(dep.toKey())) {
                        continue;
                    }
                    this.seenPartialScopeRequests.add(dep.toKey());
                    this.Q.push(dep);
                }
            }
        }
    };
    function collectReferencesOfReference(reference, baseGrammarScopeName, repo, result) {
        const selfGrammar = repo.lookup(reference.scopeName);
        if (!selfGrammar) {
            if (reference.scopeName === baseGrammarScopeName) {
                throw new Error(`No grammar provided for <${baseGrammarScopeName}>`);
            }
            return;
        }
        const baseGrammar = repo.lookup(baseGrammarScopeName);
        if (reference instanceof TopLevelRuleReference) {
            collectExternalReferencesInTopLevelRule({ baseGrammar, selfGrammar }, result);
        }
        else {
            collectExternalReferencesInTopLevelRepositoryRule(reference.ruleName, { baseGrammar, selfGrammar, repository: selfGrammar.repository }, result);
        }
        const injections = repo.injections(reference.scopeName);
        if (injections) {
            for (const injection of injections) {
                result.add(new TopLevelRuleReference(injection));
            }
        }
    }
    function collectExternalReferencesInTopLevelRepositoryRule(ruleName, context, result) {
        if (context.repository && context.repository[ruleName]) {
            const rule = context.repository[ruleName];
            collectExternalReferencesInRules([rule], context, result);
        }
    }
    function collectExternalReferencesInTopLevelRule(context, result) {
        if (context.selfGrammar.patterns && Array.isArray(context.selfGrammar.patterns)) {
            collectExternalReferencesInRules(context.selfGrammar.patterns, { ...context, repository: context.selfGrammar.repository }, result);
        }
        if (context.selfGrammar.injections) {
            collectExternalReferencesInRules(Object.values(context.selfGrammar.injections), { ...context, repository: context.selfGrammar.repository }, result);
        }
    }
    function collectExternalReferencesInRules(rules, context, result) {
        for (const rule of rules) {
            if (result.visitedRule.has(rule)) {
                continue;
            }
            result.visitedRule.add(rule);
            const patternRepository = rule.repository ? mergeObjects({}, context.repository, rule.repository) : context.repository;
            if (Array.isArray(rule.patterns)) {
                collectExternalReferencesInRules(rule.patterns, { ...context, repository: patternRepository }, result);
            }
            const include = rule.include;
            if (!include) {
                continue;
            }
            const reference = parseInclude(include);
            switch (reference.kind) {
                case 0 /* Base */:
                    collectExternalReferencesInTopLevelRule({ ...context, selfGrammar: context.baseGrammar }, result);
                    break;
                case 1 /* Self */:
                    collectExternalReferencesInTopLevelRule(context, result);
                    break;
                case 2 /* RelativeReference */:
                    collectExternalReferencesInTopLevelRepositoryRule(reference.ruleName, { ...context, repository: patternRepository }, result);
                    break;
                case 3 /* TopLevelReference */:
                case 4 /* TopLevelRepositoryReference */:
                    const selfGrammar = reference.scopeName === context.selfGrammar.scopeName ? context.selfGrammar : reference.scopeName === context.baseGrammar.scopeName ? context.baseGrammar : void 0;
                    if (selfGrammar) {
                        const newContext = { baseGrammar: context.baseGrammar, selfGrammar, repository: patternRepository };
                        if (reference.kind === 4 /* TopLevelRepositoryReference */) {
                            collectExternalReferencesInTopLevelRepositoryRule(reference.ruleName, newContext, result);
                        }
                        else {
                            collectExternalReferencesInTopLevelRule(newContext, result);
                        }
                    }
                    else {
                        if (reference.kind === 4 /* TopLevelRepositoryReference */) {
                            result.add(new TopLevelRepositoryRuleReference(reference.scopeName, reference.ruleName));
                        }
                        else {
                            result.add(new TopLevelRuleReference(reference.scopeName));
                        }
                    }
                    break;
            }
        }
    }
    var BaseReference = class {
        kind = 0 /* Base */;
    };
    var SelfReference = class {
        kind = 1 /* Self */;
    };
    var RelativeReference = class {
        constructor(ruleName) {
            this.ruleName = ruleName;
        }
        kind = 2 /* RelativeReference */;
    };
    var TopLevelReference = class {
        constructor(scopeName) {
            this.scopeName = scopeName;
        }
        kind = 3 /* TopLevelReference */;
    };
    var TopLevelRepositoryReference = class {
        constructor(scopeName, ruleName) {
            this.scopeName = scopeName;
            this.ruleName = ruleName;
        }
        kind = 4 /* TopLevelRepositoryReference */;
    };
    function parseInclude(include) {
        if (include === "$base") {
            return new BaseReference();
        }
        else if (include === "$self") {
            return new SelfReference();
        }
        const indexOfSharp = include.indexOf("#");
        if (indexOfSharp === -1) {
            return new TopLevelReference(include);
        }
        else if (indexOfSharp === 0) {
            return new RelativeReference(include.substring(1));
        }
        else {
            const scopeName = include.substring(0, indexOfSharp);
            const ruleName = include.substring(indexOfSharp + 1);
            return new TopLevelRepositoryReference(scopeName, ruleName);
        }
    }
    // src/rule.ts
    var HAS_BACK_REFERENCES = /\\(\d+)/;
    var BACK_REFERENCING_END = /\\(\d+)/g;
    var ruleIdSymbol = Symbol("RuleId");
    var endRuleId = -1;
    var whileRuleId = -2;
    function ruleIdFromNumber(id) {
        return id;
    }
    function ruleIdToNumber(id) {
        return id;
    }
    var Rule = class {
        $location;
        id;
        _nameIsCapturing;
        _name;
        _contentNameIsCapturing;
        _contentName;
        constructor($location, id, name, contentName) {
            this.$location = $location;
            this.id = id;
            this._name = name || null;
            this._nameIsCapturing = RegexSource.hasCaptures(this._name);
            this._contentName = contentName || null;
            this._contentNameIsCapturing = RegexSource.hasCaptures(this._contentName);
        }
        get debugName() {
            const location = this.$location ? `${basename(this.$location.filename)}:${this.$location.line}` : "unknown";
            return `${this.constructor.name}#${this.id} @ ${location}`;
        }
        getName(lineText, captureIndices) {
            if (!this._nameIsCapturing || this._name === null || lineText === null || captureIndices === null) {
                return this._name;
            }
            return RegexSource.replaceCaptures(this._name, lineText, captureIndices);
        }
        getContentName(lineText, captureIndices) {
            if (!this._contentNameIsCapturing || this._contentName === null) {
                return this._contentName;
            }
            return RegexSource.replaceCaptures(this._contentName, lineText, captureIndices);
        }
    };
    var CaptureRule = class extends Rule {
        retokenizeCapturedWithRuleId;
        constructor($location, id, name, contentName, retokenizeCapturedWithRuleId) {
            super($location, id, name, contentName);
            this.retokenizeCapturedWithRuleId = retokenizeCapturedWithRuleId;
        }
        dispose() {
        }
        collectPatterns(grammar, out) {
            throw new Error("Not supported!");
        }
        compile(grammar, endRegexSource) {
            throw new Error("Not supported!");
        }
        compileAG(grammar, endRegexSource, allowA, allowG) {
            throw new Error("Not supported!");
        }
    };
    var MatchRule = class extends Rule {
        _match;
        captures;
        _cachedCompiledPatterns;
        constructor($location, id, name, match, captures) {
            super($location, id, name, null);
            this._match = new RegExpSource(match, this.id);
            this.captures = captures;
            this._cachedCompiledPatterns = null;
        }
        dispose() {
            if (this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns.dispose();
                this._cachedCompiledPatterns = null;
            }
        }
        get debugMatchRegExp() {
            return `${this._match.source}`;
        }
        collectPatterns(grammar, out) {
            out.push(this._match);
        }
        compile(grammar, endRegexSource) {
            return this._getCachedCompiledPatterns(grammar).compile(grammar);
        }
        compileAG(grammar, endRegexSource, allowA, allowG) {
            return this._getCachedCompiledPatterns(grammar).compileAG(grammar, allowA, allowG);
        }
        _getCachedCompiledPatterns(grammar) {
            if (!this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns = new RegExpSourceList();
                this.collectPatterns(grammar, this._cachedCompiledPatterns);
            }
            return this._cachedCompiledPatterns;
        }
    };
    var IncludeOnlyRule = class extends Rule {
        hasMissingPatterns;
        patterns;
        _cachedCompiledPatterns;
        constructor($location, id, name, contentName, patterns) {
            super($location, id, name, contentName);
            this.patterns = patterns.patterns;
            this.hasMissingPatterns = patterns.hasMissingPatterns;
            this._cachedCompiledPatterns = null;
        }
        dispose() {
            if (this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns.dispose();
                this._cachedCompiledPatterns = null;
            }
        }
        collectPatterns(grammar, out) {
            for (const pattern of this.patterns) {
                const rule = grammar.getRule(pattern);
                rule.collectPatterns(grammar, out);
            }
        }
        compile(grammar, endRegexSource) {
            return this._getCachedCompiledPatterns(grammar).compile(grammar);
        }
        compileAG(grammar, endRegexSource, allowA, allowG) {
            return this._getCachedCompiledPatterns(grammar).compileAG(grammar, allowA, allowG);
        }
        _getCachedCompiledPatterns(grammar) {
            if (!this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns = new RegExpSourceList();
                this.collectPatterns(grammar, this._cachedCompiledPatterns);
            }
            return this._cachedCompiledPatterns;
        }
    };
    var BeginEndRule = class extends Rule {
        _begin;
        beginCaptures;
        _end;
        endHasBackReferences;
        endCaptures;
        applyEndPatternLast;
        hasMissingPatterns;
        patterns;
        _cachedCompiledPatterns;
        constructor($location, id, name, contentName, begin, beginCaptures, end, endCaptures, applyEndPatternLast, patterns) {
            super($location, id, name, contentName);
            this._begin = new RegExpSource(begin, this.id);
            this.beginCaptures = beginCaptures;
            this._end = new RegExpSource(end ? end : "\uFFFF", -1);
            this.endHasBackReferences = this._end.hasBackReferences;
            this.endCaptures = endCaptures;
            this.applyEndPatternLast = applyEndPatternLast || false;
            this.patterns = patterns.patterns;
            this.hasMissingPatterns = patterns.hasMissingPatterns;
            this._cachedCompiledPatterns = null;
        }
        dispose() {
            if (this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns.dispose();
                this._cachedCompiledPatterns = null;
            }
        }
        get debugBeginRegExp() {
            return `${this._begin.source}`;
        }
        get debugEndRegExp() {
            return `${this._end.source}`;
        }
        getEndWithResolvedBackReferences(lineText, captureIndices) {
            return this._end.resolveBackReferences(lineText, captureIndices);
        }
        collectPatterns(grammar, out) {
            out.push(this._begin);
        }
        compile(grammar, endRegexSource) {
            return this._getCachedCompiledPatterns(grammar, endRegexSource).compile(grammar);
        }
        compileAG(grammar, endRegexSource, allowA, allowG) {
            return this._getCachedCompiledPatterns(grammar, endRegexSource).compileAG(grammar, allowA, allowG);
        }
        _getCachedCompiledPatterns(grammar, endRegexSource) {
            if (!this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns = new RegExpSourceList();
                for (const pattern of this.patterns) {
                    const rule = grammar.getRule(pattern);
                    rule.collectPatterns(grammar, this._cachedCompiledPatterns);
                }
                if (this.applyEndPatternLast) {
                    this._cachedCompiledPatterns.push(this._end.hasBackReferences ? this._end.clone() : this._end);
                }
                else {
                    this._cachedCompiledPatterns.unshift(this._end.hasBackReferences ? this._end.clone() : this._end);
                }
            }
            if (this._end.hasBackReferences) {
                if (this.applyEndPatternLast) {
                    this._cachedCompiledPatterns.setSource(this._cachedCompiledPatterns.length() - 1, endRegexSource);
                }
                else {
                    this._cachedCompiledPatterns.setSource(0, endRegexSource);
                }
            }
            return this._cachedCompiledPatterns;
        }
    };
    var BeginWhileRule = class extends Rule {
        _begin;
        beginCaptures;
        whileCaptures;
        _while;
        whileHasBackReferences;
        hasMissingPatterns;
        patterns;
        _cachedCompiledPatterns;
        _cachedCompiledWhilePatterns;
        constructor($location, id, name, contentName, begin, beginCaptures, _while, whileCaptures, patterns) {
            super($location, id, name, contentName);
            this._begin = new RegExpSource(begin, this.id);
            this.beginCaptures = beginCaptures;
            this.whileCaptures = whileCaptures;
            this._while = new RegExpSource(_while, whileRuleId);
            this.whileHasBackReferences = this._while.hasBackReferences;
            this.patterns = patterns.patterns;
            this.hasMissingPatterns = patterns.hasMissingPatterns;
            this._cachedCompiledPatterns = null;
            this._cachedCompiledWhilePatterns = null;
        }
        dispose() {
            if (this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns.dispose();
                this._cachedCompiledPatterns = null;
            }
            if (this._cachedCompiledWhilePatterns) {
                this._cachedCompiledWhilePatterns.dispose();
                this._cachedCompiledWhilePatterns = null;
            }
        }
        get debugBeginRegExp() {
            return `${this._begin.source}`;
        }
        get debugWhileRegExp() {
            return `${this._while.source}`;
        }
        getWhileWithResolvedBackReferences(lineText, captureIndices) {
            return this._while.resolveBackReferences(lineText, captureIndices);
        }
        collectPatterns(grammar, out) {
            out.push(this._begin);
        }
        compile(grammar, endRegexSource) {
            return this._getCachedCompiledPatterns(grammar).compile(grammar);
        }
        compileAG(grammar, endRegexSource, allowA, allowG) {
            return this._getCachedCompiledPatterns(grammar).compileAG(grammar, allowA, allowG);
        }
        _getCachedCompiledPatterns(grammar) {
            if (!this._cachedCompiledPatterns) {
                this._cachedCompiledPatterns = new RegExpSourceList();
                for (const pattern of this.patterns) {
                    const rule = grammar.getRule(pattern);
                    rule.collectPatterns(grammar, this._cachedCompiledPatterns);
                }
            }
            return this._cachedCompiledPatterns;
        }
        compileWhile(grammar, endRegexSource) {
            return this._getCachedCompiledWhilePatterns(grammar, endRegexSource).compile(grammar);
        }
        compileWhileAG(grammar, endRegexSource, allowA, allowG) {
            return this._getCachedCompiledWhilePatterns(grammar, endRegexSource).compileAG(grammar, allowA, allowG);
        }
        _getCachedCompiledWhilePatterns(grammar, endRegexSource) {
            if (!this._cachedCompiledWhilePatterns) {
                this._cachedCompiledWhilePatterns = new RegExpSourceList();
                this._cachedCompiledWhilePatterns.push(this._while.hasBackReferences ? this._while.clone() : this._while);
            }
            if (this._while.hasBackReferences) {
                this._cachedCompiledWhilePatterns.setSource(0, endRegexSource ? endRegexSource : "\uFFFF");
            }
            return this._cachedCompiledWhilePatterns;
        }
    };
    var RuleFactory = class _RuleFactory {
        static createCaptureRule(helper, $location, name, contentName, retokenizeCapturedWithRuleId) {
            return helper.registerRule((id) => {
                return new CaptureRule($location, id, name, contentName, retokenizeCapturedWithRuleId);
            });
        }
        static getCompiledRuleId(desc, helper, repository) {
            if (!desc.id) {
                helper.registerRule((id) => {
                    desc.id = id;
                    if (desc.match) {
                        return new MatchRule(desc.$vscodeTextmateLocation, desc.id, desc.name, desc.match, _RuleFactory._compileCaptures(desc.captures, helper, repository));
                    }
                    if (typeof desc.begin === "undefined") {
                        if (desc.repository) {
                            repository = mergeObjects({}, repository, desc.repository);
                        }
                        let patterns = desc.patterns;
                        if (typeof patterns === "undefined" && desc.include) {
                            patterns = [{ include: desc.include }];
                        }
                        return new IncludeOnlyRule(desc.$vscodeTextmateLocation, desc.id, desc.name, desc.contentName, _RuleFactory._compilePatterns(patterns, helper, repository));
                    }
                    if (desc.while) {
                        return new BeginWhileRule(desc.$vscodeTextmateLocation, desc.id, desc.name, desc.contentName, desc.begin, _RuleFactory._compileCaptures(desc.beginCaptures || desc.captures, helper, repository), desc.while, _RuleFactory._compileCaptures(desc.whileCaptures || desc.captures, helper, repository), _RuleFactory._compilePatterns(desc.patterns, helper, repository));
                    }
                    return new BeginEndRule(desc.$vscodeTextmateLocation, desc.id, desc.name, desc.contentName, desc.begin, _RuleFactory._compileCaptures(desc.beginCaptures || desc.captures, helper, repository), desc.end, _RuleFactory._compileCaptures(desc.endCaptures || desc.captures, helper, repository), desc.applyEndPatternLast, _RuleFactory._compilePatterns(desc.patterns, helper, repository));
                });
            }
            return desc.id;
        }
        static _compileCaptures(captures, helper, repository) {
            let r = [];
            if (captures) {
                let maximumCaptureId = 0;
                for (const captureId in captures) {
                    if (captureId === "$vscodeTextmateLocation") {
                        continue;
                    }
                    const numericCaptureId = parseInt(captureId, 10);
                    if (numericCaptureId > maximumCaptureId) {
                        maximumCaptureId = numericCaptureId;
                    }
                }
                for (let i = 0; i <= maximumCaptureId; i++) {
                    r[i] = null;
                }
                for (const captureId in captures) {
                    if (captureId === "$vscodeTextmateLocation") {
                        continue;
                    }
                    const numericCaptureId = parseInt(captureId, 10);
                    let retokenizeCapturedWithRuleId = 0;
                    if (captures[captureId].patterns) {
                        retokenizeCapturedWithRuleId = _RuleFactory.getCompiledRuleId(captures[captureId], helper, repository);
                    }
                    r[numericCaptureId] = _RuleFactory.createCaptureRule(helper, captures[captureId].$vscodeTextmateLocation, captures[captureId].name, captures[captureId].contentName, retokenizeCapturedWithRuleId);
                }
            }
            return r;
        }
        static _compilePatterns(patterns, helper, repository) {
            let r = [];
            if (patterns) {
                for (let i = 0, len = patterns.length; i < len; i++) {
                    const pattern = patterns[i];
                    let ruleId = -1;
                    if (pattern.include) {
                        const reference = parseInclude(pattern.include);
                        switch (reference.kind) {
                            case 0 /* Base */:
                            case 1 /* Self */:
                                ruleId = _RuleFactory.getCompiledRuleId(repository[pattern.include], helper, repository);
                                break;
                            case 2 /* RelativeReference */:
                                let localIncludedRule = repository[reference.ruleName];
                                if (localIncludedRule) {
                                    ruleId = _RuleFactory.getCompiledRuleId(localIncludedRule, helper, repository);
                                }
                                else {
                                }
                                break;
                            case 3 /* TopLevelReference */:
                            case 4 /* TopLevelRepositoryReference */:
                                const externalGrammarName = reference.scopeName;
                                const externalGrammarInclude = reference.kind === 4 /* TopLevelRepositoryReference */ ? reference.ruleName : null;
                                const externalGrammar = helper.getExternalGrammar(externalGrammarName, repository);
                                if (externalGrammar) {
                                    if (externalGrammarInclude) {
                                        let externalIncludedRule = externalGrammar.repository[externalGrammarInclude];
                                        if (externalIncludedRule) {
                                            ruleId = _RuleFactory.getCompiledRuleId(externalIncludedRule, helper, externalGrammar.repository);
                                        }
                                        else {
                                        }
                                    }
                                    else {
                                        ruleId = _RuleFactory.getCompiledRuleId(externalGrammar.repository.$self, helper, externalGrammar.repository);
                                    }
                                }
                                else {
                                }
                                break;
                        }
                    }
                    else {
                        ruleId = _RuleFactory.getCompiledRuleId(pattern, helper, repository);
                    }
                    if (ruleId !== -1) {
                        const rule = helper.getRule(ruleId);
                        let skipRule = false;
                        if (rule instanceof IncludeOnlyRule || rule instanceof BeginEndRule || rule instanceof BeginWhileRule) {
                            if (rule.hasMissingPatterns && rule.patterns.length === 0) {
                                skipRule = true;
                            }
                        }
                        if (skipRule) {
                            continue;
                        }
                        r.push(ruleId);
                    }
                }
            }
            return {
                patterns: r,
                hasMissingPatterns: (patterns ? patterns.length : 0) !== r.length
            };
        }
    };
    var RegExpSource = class _RegExpSource {
        source;
        ruleId;
        hasAnchor;
        hasBackReferences;
        _anchorCache;
        constructor(regExpSource, ruleId) {
            if (regExpSource && typeof regExpSource === "string") {
                const len = regExpSource.length;
                let lastPushedPos = 0;
                let output = [];
                let hasAnchor = false;
                for (let pos = 0; pos < len; pos++) {
                    const ch = regExpSource.charAt(pos);
                    if (ch === "\\") {
                        if (pos + 1 < len) {
                            const nextCh = regExpSource.charAt(pos + 1);
                            if (nextCh === "z") {
                                output.push(regExpSource.substring(lastPushedPos, pos));
                                output.push("$(?!\\n)(?<!\\n)");
                                lastPushedPos = pos + 2;
                            }
                            else if (nextCh === "A" || nextCh === "G") {
                                hasAnchor = true;
                            }
                            pos++;
                        }
                    }
                }
                this.hasAnchor = hasAnchor;
                if (lastPushedPos === 0) {
                    this.source = regExpSource;
                }
                else {
                    output.push(regExpSource.substring(lastPushedPos, len));
                    this.source = output.join("");
                }
            }
            else {
                this.hasAnchor = false;
                this.source = regExpSource;
            }
            if (this.hasAnchor) {
                this._anchorCache = this._buildAnchorCache();
            }
            else {
                this._anchorCache = null;
            }
            this.ruleId = ruleId;
            if (typeof this.source === "string") {
                this.hasBackReferences = HAS_BACK_REFERENCES.test(this.source);
            }
            else {
                this.hasBackReferences = false;
            }
        }
        clone() {
            return new _RegExpSource(this.source, this.ruleId);
        }
        setSource(newSource) {
            if (this.source === newSource) {
                return;
            }
            this.source = newSource;
            if (this.hasAnchor) {
                this._anchorCache = this._buildAnchorCache();
            }
        }
        resolveBackReferences(lineText, captureIndices) {
            if (typeof this.source !== "string") {
                throw new Error("This method should only be called if the source is a string");
            }
            let capturedValues = captureIndices.map((capture) => {
                return lineText.substring(capture.start, capture.end);
            });
            BACK_REFERENCING_END.lastIndex = 0;
            return this.source.replace(BACK_REFERENCING_END, (match, g1) => {
                return escapeRegExpCharacters(capturedValues[parseInt(g1, 10)] || "");
            });
        }
        _buildAnchorCache() {
            if (typeof this.source !== "string") {
                throw new Error("This method should only be called if the source is a string");
            }
            let A0_G0_result = [];
            let A0_G1_result = [];
            let A1_G0_result = [];
            let A1_G1_result = [];
            let pos, len, ch, nextCh;
            for (pos = 0, len = this.source.length; pos < len; pos++) {
                ch = this.source.charAt(pos);
                A0_G0_result[pos] = ch;
                A0_G1_result[pos] = ch;
                A1_G0_result[pos] = ch;
                A1_G1_result[pos] = ch;
                if (ch === "\\") {
                    if (pos + 1 < len) {
                        nextCh = this.source.charAt(pos + 1);
                        if (nextCh === "A") {
                            A0_G0_result[pos + 1] = "\uFFFF";
                            A0_G1_result[pos + 1] = "\uFFFF";
                            A1_G0_result[pos + 1] = "A";
                            A1_G1_result[pos + 1] = "A";
                        }
                        else if (nextCh === "G") {
                            A0_G0_result[pos + 1] = "\uFFFF";
                            A0_G1_result[pos + 1] = "G";
                            A1_G0_result[pos + 1] = "\uFFFF";
                            A1_G1_result[pos + 1] = "G";
                        }
                        else {
                            A0_G0_result[pos + 1] = nextCh;
                            A0_G1_result[pos + 1] = nextCh;
                            A1_G0_result[pos + 1] = nextCh;
                            A1_G1_result[pos + 1] = nextCh;
                        }
                        pos++;
                    }
                }
            }
            return {
                A0_G0: A0_G0_result.join(""),
                A0_G1: A0_G1_result.join(""),
                A1_G0: A1_G0_result.join(""),
                A1_G1: A1_G1_result.join("")
            };
        }
        resolveAnchors(allowA, allowG) {
            if (!this.hasAnchor || !this._anchorCache || typeof this.source !== "string") {
                return this.source;
            }
            if (allowA) {
                if (allowG) {
                    return this._anchorCache.A1_G1;
                }
                else {
                    return this._anchorCache.A1_G0;
                }
            }
            else {
                if (allowG) {
                    return this._anchorCache.A0_G1;
                }
                else {
                    return this._anchorCache.A0_G0;
                }
            }
        }
    };
    var RegExpSourceList = class {
        _items;
        _hasAnchors;
        _cached;
        _anchorCache;
        constructor() {
            this._items = [];
            this._hasAnchors = false;
            this._cached = null;
            this._anchorCache = {
                A0_G0: null,
                A0_G1: null,
                A1_G0: null,
                A1_G1: null
            };
        }
        dispose() {
            this._disposeCaches();
        }
        _disposeCaches() {
            if (this._cached) {
                this._cached.dispose();
                this._cached = null;
            }
            if (this._anchorCache.A0_G0) {
                this._anchorCache.A0_G0.dispose();
                this._anchorCache.A0_G0 = null;
            }
            if (this._anchorCache.A0_G1) {
                this._anchorCache.A0_G1.dispose();
                this._anchorCache.A0_G1 = null;
            }
            if (this._anchorCache.A1_G0) {
                this._anchorCache.A1_G0.dispose();
                this._anchorCache.A1_G0 = null;
            }
            if (this._anchorCache.A1_G1) {
                this._anchorCache.A1_G1.dispose();
                this._anchorCache.A1_G1 = null;
            }
        }
        push(item) {
            this._items.push(item);
            this._hasAnchors = this._hasAnchors || item.hasAnchor;
        }
        unshift(item) {
            this._items.unshift(item);
            this._hasAnchors = this._hasAnchors || item.hasAnchor;
        }
        length() {
            return this._items.length;
        }
        setSource(index, newSource) {
            if (this._items[index].source !== newSource) {
                this._disposeCaches();
                this._items[index].setSource(newSource);
            }
        }
        compile(onigLib) {
            if (!this._cached) {
                let regExps = this._items.map((e) => e.source);
                this._cached = new CompiledRule(onigLib, regExps, this._items.map((e) => e.ruleId));
            }
            return this._cached;
        }
        compileAG(onigLib, allowA, allowG) {
            if (!this._hasAnchors) {
                return this.compile(onigLib);
            }
            else {
                if (allowA) {
                    if (allowG) {
                        if (!this._anchorCache.A1_G1) {
                            this._anchorCache.A1_G1 = this._resolveAnchors(onigLib, allowA, allowG);
                        }
                        return this._anchorCache.A1_G1;
                    }
                    else {
                        if (!this._anchorCache.A1_G0) {
                            this._anchorCache.A1_G0 = this._resolveAnchors(onigLib, allowA, allowG);
                        }
                        return this._anchorCache.A1_G0;
                    }
                }
                else {
                    if (allowG) {
                        if (!this._anchorCache.A0_G1) {
                            this._anchorCache.A0_G1 = this._resolveAnchors(onigLib, allowA, allowG);
                        }
                        return this._anchorCache.A0_G1;
                    }
                    else {
                        if (!this._anchorCache.A0_G0) {
                            this._anchorCache.A0_G0 = this._resolveAnchors(onigLib, allowA, allowG);
                        }
                        return this._anchorCache.A0_G0;
                    }
                }
            }
        }
        _resolveAnchors(onigLib, allowA, allowG) {
            let regExps = this._items.map((e) => e.resolveAnchors(allowA, allowG));
            return new CompiledRule(onigLib, regExps, this._items.map((e) => e.ruleId));
        }
    };
    var CompiledRule = class {
        constructor(onigLib, regExps, rules) {
            this.regExps = regExps;
            this.rules = rules;
            this.scanner = onigLib.createOnigScanner(regExps);
        }
        scanner;
        dispose() {
            if (typeof this.scanner.dispose === "function") {
                this.scanner.dispose();
            }
        }
        toString() {
            const r = [];
            for (let i = 0, len = this.rules.length; i < len; i++) {
                r.push("   - " + this.rules[i] + ": " + this.regExps[i]);
            }
            return r.join("\n");
        }
        findNextMatchSync(string, startPosition, options) {
            const result = this.scanner.findNextMatchSync(string, startPosition, options);
            if (!result) {
                return null;
            }
            return {
                ruleId: this.rules[result.index],
                captureIndices: result.captureIndices
            };
        }
    };
    // src/grammar/basicScopesAttributeProvider.ts
    var BasicScopeAttributes = class {
        constructor(languageId, tokenType) {
            this.languageId = languageId;
            this.tokenType = tokenType;
        }
    };
    var BasicScopeAttributesProvider = class _BasicScopeAttributesProvider {
        _defaultAttributes;
        _embeddedLanguagesMatcher;
        constructor(initialLanguageId, embeddedLanguages) {
            this._defaultAttributes = new BasicScopeAttributes(initialLanguageId, 8 /* NotSet */);
            this._embeddedLanguagesMatcher = new ScopeMatcher(Object.entries(embeddedLanguages || {}));
        }
        getDefaultAttributes() {
            return this._defaultAttributes;
        }
        getBasicScopeAttributes(scopeName) {
            if (scopeName === null) {
                return _BasicScopeAttributesProvider._NULL_SCOPE_METADATA;
            }
            return this._getBasicScopeAttributes.get(scopeName);
        }
        static _NULL_SCOPE_METADATA = new BasicScopeAttributes(0, 0);
        _getBasicScopeAttributes = new CachedFn((scopeName) => {
            const languageId = this._scopeToLanguage(scopeName);
            const standardTokenType = this._toStandardTokenType(scopeName);
            return new BasicScopeAttributes(languageId, standardTokenType);
        });
        /**
         * Given a produced TM scope, return the language that token describes or null if unknown.
         * e.g. source.html => html, source.css.embedded.html => css, punctuation.definition.tag.html => null
         */
        _scopeToLanguage(scope) {
            return this._embeddedLanguagesMatcher.match(scope) || 0;
        }
        _toStandardTokenType(scopeName) {
            const m = scopeName.match(_BasicScopeAttributesProvider.STANDARD_TOKEN_TYPE_REGEXP);
            if (!m) {
                return 8 /* NotSet */;
            }
            switch (m[1]) {
                case "comment":
                    return 1 /* Comment */;
                case "string":
                    return 2 /* String */;
                case "regex":
                    return 3 /* RegEx */;
                case "meta.embedded":
                    return 0 /* Other */;
            }
            throw new Error("Unexpected match for standard token type!");
        }
        static STANDARD_TOKEN_TYPE_REGEXP = /\b(comment|string|regex|meta\.embedded)\b/;
    };
    var ScopeMatcher = class {
        values;
        scopesRegExp;
        constructor(values) {
            if (values.length === 0) {
                this.values = null;
                this.scopesRegExp = null;
            }
            else {
                this.values = new Map(values);
                const escapedScopes = values.map(([scopeName, value]) => escapeRegExpCharacters(scopeName));
                escapedScopes.sort();
                escapedScopes.reverse();
                this.scopesRegExp = new RegExp(`^((${escapedScopes.join(")|(")}))($|\\.)`, "");
            }
        }
        match(scope) {
            if (!this.scopesRegExp) {
                return void 0;
            }
            const m = scope.match(this.scopesRegExp);
            if (!m) {
                return void 0;
            }
            return this.values.get(m[1]);
        }
    };
    // src/debug.ts
    var DebugFlags = {
        InDebugMode: typeof process !== "undefined" && !!process.env["VSCODE_TEXTMATE_DEBUG"]
    };
    var UseOnigurumaFindOptions = false;
    // src/grammar/tokenizeString.ts
    var TokenizeStringResult = class {
        constructor(stack, stoppedEarly) {
            this.stack = stack;
            this.stoppedEarly = stoppedEarly;
        }
    };
    function _tokenizeString(grammar, lineText, isFirstLine, linePos, stack, lineTokens, checkWhileConditions, timeLimit) {
        const lineLength = lineText.content.length;
        let STOP = false;
        let anchorPosition = -1;
        if (checkWhileConditions) {
            const whileCheckResult = _checkWhileConditions(grammar, lineText, isFirstLine, linePos, stack, lineTokens);
            stack = whileCheckResult.stack;
            linePos = whileCheckResult.linePos;
            isFirstLine = whileCheckResult.isFirstLine;
            anchorPosition = whileCheckResult.anchorPosition;
        }
        const startTime = Date.now();
        while (!STOP) {
            if (timeLimit !== 0) {
                const elapsedTime = Date.now() - startTime;
                if (elapsedTime > timeLimit) {
                    return new TokenizeStringResult(stack, true);
                }
            }
            scanNext();
        }
        return new TokenizeStringResult(stack, false);
        function scanNext() {
            if (false) {
                console.log("");
                console.log(`@@scanNext ${linePos}: |${lineText.content.substr(linePos).replace(/\n$/, "\\n")}|`);
            }
            const r = matchRuleOrInjections(grammar, lineText, isFirstLine, linePos, stack, anchorPosition);
            if (!r) {
                lineTokens.produce(stack, lineLength);
                STOP = true;
                return;
            }
            const captureIndices = r.captureIndices;
            const matchedRuleId = r.matchedRuleId;
            const hasAdvanced = captureIndices && captureIndices.length > 0 ? captureIndices[0].end > linePos : false;
            if (matchedRuleId === endRuleId) {
                const poppedRule = stack.getRule(grammar);
                if (false) {
                    console.log("  popping " + poppedRule.debugName + " - " + poppedRule.debugEndRegExp);
                }
                lineTokens.produce(stack, captureIndices[0].start);
                stack = stack.withContentNameScopesList(stack.nameScopesList);
                handleCaptures(grammar, lineText, isFirstLine, stack, lineTokens, poppedRule.endCaptures, captureIndices);
                lineTokens.produce(stack, captureIndices[0].end);
                const popped = stack;
                stack = stack.parent;
                anchorPosition = popped.getAnchorPos();
                if (!hasAdvanced && popped.getEnterPos() === linePos) {
                    if (false) {
                        console.error("[1] - Grammar is in an endless loop - Grammar pushed & popped a rule without advancing");
                    }
                    stack = popped;
                    lineTokens.produce(stack, lineLength);
                    STOP = true;
                    return;
                }
            }
            else {
                const _rule = grammar.getRule(matchedRuleId);
                lineTokens.produce(stack, captureIndices[0].start);
                const beforePush = stack;
                const scopeName = _rule.getName(lineText.content, captureIndices);
                const nameScopesList = stack.contentNameScopesList.pushAttributed(scopeName, grammar);
                stack = stack.push(matchedRuleId, linePos, anchorPosition, captureIndices[0].end === lineLength, null, nameScopesList, nameScopesList);
                if (_rule instanceof BeginEndRule) {
                    const pushedRule = _rule;
                    if (false) {
                        console.log("  pushing " + pushedRule.debugName + " - " + pushedRule.debugBeginRegExp);
                    }
                    handleCaptures(grammar, lineText, isFirstLine, stack, lineTokens, pushedRule.beginCaptures, captureIndices);
                    lineTokens.produce(stack, captureIndices[0].end);
                    anchorPosition = captureIndices[0].end;
                    const contentName = pushedRule.getContentName(lineText.content, captureIndices);
                    const contentNameScopesList = nameScopesList.pushAttributed(contentName, grammar);
                    stack = stack.withContentNameScopesList(contentNameScopesList);
                    if (pushedRule.endHasBackReferences) {
                        stack = stack.withEndRule(pushedRule.getEndWithResolvedBackReferences(lineText.content, captureIndices));
                    }
                    if (!hasAdvanced && beforePush.hasSameRuleAs(stack)) {
                        if (false) {
                            console.error("[2] - Grammar is in an endless loop - Grammar pushed the same rule without advancing");
                        }
                        stack = stack.pop();
                        lineTokens.produce(stack, lineLength);
                        STOP = true;
                        return;
                    }
                }
                else if (_rule instanceof BeginWhileRule) {
                    const pushedRule = _rule;
                    if (false) {
                        console.log("  pushing " + pushedRule.debugName);
                    }
                    handleCaptures(grammar, lineText, isFirstLine, stack, lineTokens, pushedRule.beginCaptures, captureIndices);
                    lineTokens.produce(stack, captureIndices[0].end);
                    anchorPosition = captureIndices[0].end;
                    const contentName = pushedRule.getContentName(lineText.content, captureIndices);
                    const contentNameScopesList = nameScopesList.pushAttributed(contentName, grammar);
                    stack = stack.withContentNameScopesList(contentNameScopesList);
                    if (pushedRule.whileHasBackReferences) {
                        stack = stack.withEndRule(pushedRule.getWhileWithResolvedBackReferences(lineText.content, captureIndices));
                    }
                    if (!hasAdvanced && beforePush.hasSameRuleAs(stack)) {
                        if (false) {
                            console.error("[3] - Grammar is in an endless loop - Grammar pushed the same rule without advancing");
                        }
                        stack = stack.pop();
                        lineTokens.produce(stack, lineLength);
                        STOP = true;
                        return;
                    }
                }
                else {
                    const matchingRule = _rule;
                    if (false) {
                        console.log("  matched " + matchingRule.debugName + " - " + matchingRule.debugMatchRegExp);
                    }
                    handleCaptures(grammar, lineText, isFirstLine, stack, lineTokens, matchingRule.captures, captureIndices);
                    lineTokens.produce(stack, captureIndices[0].end);
                    stack = stack.pop();
                    if (!hasAdvanced) {
                        if (false) {
                            console.error("[4] - Grammar is in an endless loop - Grammar is not advancing, nor is it pushing/popping");
                        }
                        stack = stack.safePop();
                        lineTokens.produce(stack, lineLength);
                        STOP = true;
                        return;
                    }
                }
            }
            if (captureIndices[0].end > linePos) {
                linePos = captureIndices[0].end;
                isFirstLine = false;
            }
        }
    }
    function _checkWhileConditions(grammar, lineText, isFirstLine, linePos, stack, lineTokens) {
        let anchorPosition = stack.beginRuleCapturedEOL ? 0 : -1;
        const whileRules = [];
        for (let node = stack; node; node = node.pop()) {
            const nodeRule = node.getRule(grammar);
            if (nodeRule instanceof BeginWhileRule) {
                whileRules.push({
                    rule: nodeRule,
                    stack: node
                });
            }
        }
        for (let whileRule = whileRules.pop(); whileRule; whileRule = whileRules.pop()) {
            const { ruleScanner, findOptions } = prepareRuleWhileSearch(whileRule.rule, grammar, whileRule.stack.endRule, isFirstLine, linePos === anchorPosition);
            const r = ruleScanner.findNextMatchSync(lineText, linePos, findOptions);
            if (false) {
                console.log("  scanning for while rule");
                console.log(ruleScanner.toString());
            }
            if (r) {
                const matchedRuleId = r.ruleId;
                if (matchedRuleId !== whileRuleId) {
                    stack = whileRule.stack.pop();
                    break;
                }
                if (r.captureIndices && r.captureIndices.length) {
                    lineTokens.produce(whileRule.stack, r.captureIndices[0].start);
                    handleCaptures(grammar, lineText, isFirstLine, whileRule.stack, lineTokens, whileRule.rule.whileCaptures, r.captureIndices);
                    lineTokens.produce(whileRule.stack, r.captureIndices[0].end);
                    anchorPosition = r.captureIndices[0].end;
                    if (r.captureIndices[0].end > linePos) {
                        linePos = r.captureIndices[0].end;
                        isFirstLine = false;
                    }
                }
            }
            else {
                if (false) {
                    console.log("  popping " + whileRule.rule.debugName + " - " + whileRule.rule.debugWhileRegExp);
                }
                stack = whileRule.stack.pop();
                break;
            }
        }
        return { stack, linePos, anchorPosition, isFirstLine };
    }
    function matchRuleOrInjections(grammar, lineText, isFirstLine, linePos, stack, anchorPosition) {
        const matchResult = matchRule(grammar, lineText, isFirstLine, linePos, stack, anchorPosition);
        const injections = grammar.getInjections();
        if (injections.length === 0) {
            return matchResult;
        }
        const injectionResult = matchInjections(injections, grammar, lineText, isFirstLine, linePos, stack, anchorPosition);
        if (!injectionResult) {
            return matchResult;
        }
        if (!matchResult) {
            return injectionResult;
        }
        const matchResultScore = matchResult.captureIndices[0].start;
        const injectionResultScore = injectionResult.captureIndices[0].start;
        if (injectionResultScore < matchResultScore || injectionResult.priorityMatch && injectionResultScore === matchResultScore) {
            return injectionResult;
        }
        return matchResult;
    }
    function matchRule(grammar, lineText, isFirstLine, linePos, stack, anchorPosition) {
        const rule = stack.getRule(grammar);
        const { ruleScanner, findOptions } = prepareRuleSearch(rule, grammar, stack.endRule, isFirstLine, linePos === anchorPosition);
        const r = ruleScanner.findNextMatchSync(lineText, linePos, findOptions);
        if (r) {
            return {
                captureIndices: r.captureIndices,
                matchedRuleId: r.ruleId
            };
        }
        return null;
    }
    function matchInjections(injections, grammar, lineText, isFirstLine, linePos, stack, anchorPosition) {
        let bestMatchRating = Number.MAX_VALUE;
        let bestMatchCaptureIndices = null;
        let bestMatchRuleId;
        let bestMatchResultPriority = 0;
        const scopes = stack.contentNameScopesList.getScopeNames();
        for (let i = 0, len = injections.length; i < len; i++) {
            const injection = injections[i];
            if (!injection.matcher(scopes)) {
                continue;
            }
            const rule = grammar.getRule(injection.ruleId);
            const { ruleScanner, findOptions } = prepareRuleSearch(rule, grammar, null, isFirstLine, linePos === anchorPosition);
            const matchResult = ruleScanner.findNextMatchSync(lineText, linePos, findOptions);
            if (!matchResult) {
                continue;
            }
            if (false) {
                console.log(`  matched injection: ${injection.debugSelector}`);
                console.log(ruleScanner.toString());
            }
            const matchRating = matchResult.captureIndices[0].start;
            if (matchRating >= bestMatchRating) {
                continue;
            }
            bestMatchRating = matchRating;
            bestMatchCaptureIndices = matchResult.captureIndices;
            bestMatchRuleId = matchResult.ruleId;
            bestMatchResultPriority = injection.priority;
            if (bestMatchRating === linePos) {
                break;
            }
        }
        if (bestMatchCaptureIndices) {
            return {
                priorityMatch: bestMatchResultPriority === -1,
                captureIndices: bestMatchCaptureIndices,
                matchedRuleId: bestMatchRuleId
            };
        }
        return null;
    }
    function prepareRuleSearch(rule, grammar, endRegexSource, allowA, allowG) {
        if (UseOnigurumaFindOptions) {
            const ruleScanner2 = rule.compile(grammar, endRegexSource);
            const findOptions = getFindOptions(allowA, allowG);
            return { ruleScanner: ruleScanner2, findOptions };
        }
        const ruleScanner = rule.compileAG(grammar, endRegexSource, allowA, allowG);
        return { ruleScanner, findOptions: 0 /* None */ };
    }
    function prepareRuleWhileSearch(rule, grammar, endRegexSource, allowA, allowG) {
        if (UseOnigurumaFindOptions) {
            const ruleScanner2 = rule.compileWhile(grammar, endRegexSource);
            const findOptions = getFindOptions(allowA, allowG);
            return { ruleScanner: ruleScanner2, findOptions };
        }
        const ruleScanner = rule.compileWhileAG(grammar, endRegexSource, allowA, allowG);
        return { ruleScanner, findOptions: 0 /* None */ };
    }
    function getFindOptions(allowA, allowG) {
        let options = 0 /* None */;
        if (!allowA) {
            options |= 1 /* NotBeginString */;
        }
        if (!allowG) {
            options |= 4 /* NotBeginPosition */;
        }
        return options;
    }
    function handleCaptures(grammar, lineText, isFirstLine, stack, lineTokens, captures, captureIndices) {
        if (captures.length === 0) {
            return;
        }
        const lineTextContent = lineText.content;
        const len = Math.min(captures.length, captureIndices.length);
        const localStack = [];
        const maxEnd = captureIndices[0].end;
        for (let i = 0; i < len; i++) {
            const captureRule = captures[i];
            if (captureRule === null) {
                continue;
            }
            const captureIndex = captureIndices[i];
            if (captureIndex.length === 0) {
                continue;
            }
            if (captureIndex.start > maxEnd) {
                break;
            }
            while (localStack.length > 0 && localStack[localStack.length - 1].endPos <= captureIndex.start) {
                lineTokens.produceFromScopes(localStack[localStack.length - 1].scopes, localStack[localStack.length - 1].endPos);
                localStack.pop();
            }
            if (localStack.length > 0) {
                lineTokens.produceFromScopes(localStack[localStack.length - 1].scopes, captureIndex.start);
            }
            else {
                lineTokens.produce(stack, captureIndex.start);
            }
            if (captureRule.retokenizeCapturedWithRuleId) {
                const scopeName = captureRule.getName(lineTextContent, captureIndices);
                const nameScopesList = stack.contentNameScopesList.pushAttributed(scopeName, grammar);
                const contentName = captureRule.getContentName(lineTextContent, captureIndices);
                const contentNameScopesList = nameScopesList.pushAttributed(contentName, grammar);
                const stackClone = stack.push(captureRule.retokenizeCapturedWithRuleId, captureIndex.start, -1, false, null, nameScopesList, contentNameScopesList);
                const onigSubStr = grammar.createOnigString(lineTextContent.substring(0, captureIndex.end));
                _tokenizeString(grammar, onigSubStr, isFirstLine && captureIndex.start === 0, captureIndex.start, stackClone, lineTokens, false,
                /* no time limit */
                0);
                disposeOnigString(onigSubStr);
                continue;
            }
            const captureRuleScopeName = captureRule.getName(lineTextContent, captureIndices);
            if (captureRuleScopeName !== null) {
                const base = localStack.length > 0 ? localStack[localStack.length - 1].scopes : stack.contentNameScopesList;
                const captureRuleScopesList = base.pushAttributed(captureRuleScopeName, grammar);
                localStack.push(new LocalStackElement(captureRuleScopesList, captureIndex.end));
            }
        }
        while (localStack.length > 0) {
            lineTokens.produceFromScopes(localStack[localStack.length - 1].scopes, localStack[localStack.length - 1].endPos);
            localStack.pop();
        }
    }
    var LocalStackElement = class {
        scopes;
        endPos;
        constructor(scopes, endPos) {
            this.scopes = scopes;
            this.endPos = endPos;
        }
    };
    // src/grammar/grammar.ts
    function createGrammar(scopeName, grammar, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors, grammarRepository, onigLib) {
        return new Grammar(scopeName, grammar, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors, grammarRepository, onigLib);
    }
    function collectInjections(result, selector, rule, ruleFactoryHelper, grammar) {
        const matchers = createMatchers(selector, nameMatcher);
        const ruleId = RuleFactory.getCompiledRuleId(rule, ruleFactoryHelper, grammar.repository);
        for (const matcher of matchers) {
            result.push({
                debugSelector: selector,
                matcher: matcher.matcher,
                ruleId,
                grammar,
                priority: matcher.priority
            });
        }
    }
    function nameMatcher(identifers, scopes) {
        if (scopes.length < identifers.length) {
            return false;
        }
        let lastIndex = 0;
        return identifers.every((identifier) => {
            for (let i = lastIndex; i < scopes.length; i++) {
                if (scopesAreMatching(scopes[i], identifier)) {
                    lastIndex = i + 1;
                    return true;
                }
            }
            return false;
        });
    }
    function scopesAreMatching(thisScopeName, scopeName) {
        if (!thisScopeName) {
            return false;
        }
        if (thisScopeName === scopeName) {
            return true;
        }
        const len = scopeName.length;
        return thisScopeName.length > len && thisScopeName.substr(0, len) === scopeName && thisScopeName[len] === ".";
    }
    var Grammar = class {
        constructor(_rootScopeName, grammar, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors, grammarRepository, _onigLib) {
            this._rootScopeName = _rootScopeName;
            this.balancedBracketSelectors = balancedBracketSelectors;
            this._onigLib = _onigLib;
            this._basicScopeAttributesProvider = new BasicScopeAttributesProvider(initialLanguage, embeddedLanguages);
            this._rootId = -1;
            this._lastRuleId = 0;
            this._ruleId2desc = [null];
            this._includedGrammars = {};
            this._grammarRepository = grammarRepository;
            this._grammar = initGrammar(grammar, null);
            this._injections = null;
            this._tokenTypeMatchers = [];
            if (tokenTypes) {
                for (const selector of Object.keys(tokenTypes)) {
                    const matchers = createMatchers(selector, nameMatcher);
                    for (const matcher of matchers) {
                        this._tokenTypeMatchers.push({
                            matcher: matcher.matcher,
                            type: tokenTypes[selector]
                        });
                    }
                }
            }
        }
        _rootId;
        _lastRuleId;
        _ruleId2desc;
        _includedGrammars;
        _grammarRepository;
        _grammar;
        _injections;
        _basicScopeAttributesProvider;
        _tokenTypeMatchers;
        get themeProvider() {
            return this._grammarRepository;
        }
        dispose() {
            for (const rule of this._ruleId2desc) {
                if (rule) {
                    rule.dispose();
                }
            }
        }
        createOnigScanner(sources) {
            return this._onigLib.createOnigScanner(sources);
        }
        createOnigString(sources) {
            return this._onigLib.createOnigString(sources);
        }
        getMetadataForScope(scope) {
            return this._basicScopeAttributesProvider.getBasicScopeAttributes(scope);
        }
        _collectInjections() {
            const grammarRepository = {
                lookup: (scopeName2) => {
                    if (scopeName2 === this._rootScopeName) {
                        return this._grammar;
                    }
                    return this.getExternalGrammar(scopeName2);
                },
                injections: (scopeName2) => {
                    return this._grammarRepository.injections(scopeName2);
                }
            };
            const result = [];
            const scopeName = this._rootScopeName;
            const grammar = grammarRepository.lookup(scopeName);
            if (grammar) {
                const rawInjections = grammar.injections;
                if (rawInjections) {
                    for (let expression in rawInjections) {
                        collectInjections(result, expression, rawInjections[expression], this, grammar);
                    }
                }
                const injectionScopeNames = this._grammarRepository.injections(scopeName);
                if (injectionScopeNames) {
                    injectionScopeNames.forEach((injectionScopeName) => {
                        const injectionGrammar = this.getExternalGrammar(injectionScopeName);
                        if (injectionGrammar) {
                            const selector = injectionGrammar.injectionSelector;
                            if (selector) {
                                collectInjections(result, selector, injectionGrammar, this, injectionGrammar);
                            }
                        }
                    });
                }
            }
            result.sort((i1, i2) => i1.priority - i2.priority);
            return result;
        }
        getInjections() {
            if (this._injections === null) {
                this._injections = this._collectInjections();
            }
            return this._injections;
        }
        registerRule(factory) {
            const id = ++this._lastRuleId;
            const result = factory(ruleIdFromNumber(id));
            this._ruleId2desc[id] = result;
            return result;
        }
        getRule(ruleId) {
            return this._ruleId2desc[ruleIdToNumber(ruleId)];
        }
        getExternalGrammar(scopeName, repository) {
            if (this._includedGrammars[scopeName]) {
                return this._includedGrammars[scopeName];
            }
            else if (this._grammarRepository) {
                const rawIncludedGrammar = this._grammarRepository.lookup(scopeName);
                if (rawIncludedGrammar) {
                    this._includedGrammars[scopeName] = initGrammar(rawIncludedGrammar, repository && repository.$base);
                    return this._includedGrammars[scopeName];
                }
            }
            return void 0;
        }
        tokenizeLine(lineText, prevState, timeLimit = 0) {
            const r = this._tokenize(lineText, prevState, false, timeLimit);
            return {
                tokens: r.lineTokens.getResult(r.ruleStack, r.lineLength),
                ruleStack: r.ruleStack,
                stoppedEarly: r.stoppedEarly
            };
        }
        tokenizeLine2(lineText, prevState, timeLimit = 0) {
            const r = this._tokenize(lineText, prevState, true, timeLimit);
            return {
                tokens: r.lineTokens.getBinaryResult(r.ruleStack, r.lineLength),
                ruleStack: r.ruleStack,
                stoppedEarly: r.stoppedEarly
            };
        }
        _tokenize(lineText, prevState, emitBinaryTokens, timeLimit) {
            if (this._rootId === -1) {
                this._rootId = RuleFactory.getCompiledRuleId(this._grammar.repository.$self, this, this._grammar.repository);
                this.getInjections();
            }
            let isFirstLine;
            if (!prevState || prevState === StateStackImpl.NULL) {
                isFirstLine = true;
                const rawDefaultMetadata = this._basicScopeAttributesProvider.getDefaultAttributes();
                const defaultStyle = this.themeProvider.getDefaults();
                const defaultMetadata = EncodedTokenMetadata.set(0, rawDefaultMetadata.languageId, rawDefaultMetadata.tokenType, null, defaultStyle.fontStyle, defaultStyle.foregroundId, defaultStyle.backgroundId);
                const rootScopeName = this.getRule(this._rootId).getName(null, null);
                let scopeList;
                if (rootScopeName) {
                    scopeList = AttributedScopeStack.createRootAndLookUpScopeName(rootScopeName, defaultMetadata, this);
                }
                else {
                    scopeList = AttributedScopeStack.createRoot("unknown", defaultMetadata);
                }
                prevState = new StateStackImpl(null, this._rootId, -1, -1, false, null, scopeList, scopeList);
            }
            else {
                isFirstLine = false;
                prevState.reset();
            }
            lineText = lineText + "\n";
            const onigLineText = this.createOnigString(lineText);
            const lineLength = onigLineText.content.length;
            const lineTokens = new LineTokens(emitBinaryTokens, lineText, this._tokenTypeMatchers, this.balancedBracketSelectors);
            const r = _tokenizeString(this, onigLineText, isFirstLine, 0, prevState, lineTokens, true, timeLimit);
            disposeOnigString(onigLineText);
            return {
                lineLength,
                lineTokens,
                ruleStack: r.stack,
                stoppedEarly: r.stoppedEarly
            };
        }
    };
    function initGrammar(grammar, base) {
        grammar = clone(grammar);
        grammar.repository = grammar.repository || {};
        grammar.repository.$self = {
            $vscodeTextmateLocation: grammar.$vscodeTextmateLocation,
            patterns: grammar.patterns,
            name: grammar.scopeName
        };
        grammar.repository.$base = base || grammar.repository.$self;
        return grammar;
    }
    var AttributedScopeStack = class _AttributedScopeStack {
        /**
         * Invariant:
         * ```
         * if (parent && !scopePath.extends(parent.scopePath)) {
         * 	throw new Error();
         * }
         * ```
         */
        constructor(parent, scopePath, tokenAttributes) {
            this.parent = parent;
            this.scopePath = scopePath;
            this.tokenAttributes = tokenAttributes;
        }
        static fromExtension(namesScopeList, contentNameScopesList) {
            let current = namesScopeList;
            let scopeNames = namesScopeList?.scopePath ?? null;
            for (const frame of contentNameScopesList) {
                scopeNames = ScopeStack.push(scopeNames, frame.scopeNames);
                current = new _AttributedScopeStack(current, scopeNames, frame.encodedTokenAttributes);
            }
            return current;
        }
        static createRoot(scopeName, tokenAttributes) {
            return new _AttributedScopeStack(null, new ScopeStack(null, scopeName), tokenAttributes);
        }
        static createRootAndLookUpScopeName(scopeName, tokenAttributes, grammar) {
            const rawRootMetadata = grammar.getMetadataForScope(scopeName);
            const scopePath = new ScopeStack(null, scopeName);
            const rootStyle = grammar.themeProvider.themeMatch(scopePath);
            const resolvedTokenAttributes = _AttributedScopeStack.mergeAttributes(tokenAttributes, rawRootMetadata, rootStyle);
            return new _AttributedScopeStack(null, scopePath, resolvedTokenAttributes);
        }
        get scopeName() {
            return this.scopePath.scopeName;
        }
        toString() {
            return this.getScopeNames().join(" ");
        }
        equals(other) {
            return _AttributedScopeStack.equals(this, other);
        }
        static equals(a, b) {
            do {
                if (a === b) {
                    return true;
                }
                if (!a && !b) {
                    return true;
                }
                if (!a || !b) {
                    return false;
                }
                if (a.scopeName !== b.scopeName || a.tokenAttributes !== b.tokenAttributes) {
                    return false;
                }
                a = a.parent;
                b = b.parent;
            } while (true);
        }
        static mergeAttributes(existingTokenAttributes, basicScopeAttributes, styleAttributes) {
            let fontStyle = -1 /* NotSet */;
            let foreground = 0;
            let background = 0;
            if (styleAttributes !== null) {
                fontStyle = styleAttributes.fontStyle;
                foreground = styleAttributes.foregroundId;
                background = styleAttributes.backgroundId;
            }
            return EncodedTokenMetadata.set(existingTokenAttributes, basicScopeAttributes.languageId, basicScopeAttributes.tokenType, null, fontStyle, foreground, background);
        }
        pushAttributed(scopePath, grammar) {
            if (scopePath === null) {
                return this;
            }
            if (scopePath.indexOf(" ") === -1) {
                return _AttributedScopeStack._pushAttributed(this, scopePath, grammar);
            }
            const scopes = scopePath.split(/ /g);
            let result = this;
            for (const scope of scopes) {
                result = _AttributedScopeStack._pushAttributed(result, scope, grammar);
            }
            return result;
        }
        static _pushAttributed(target, scopeName, grammar) {
            const rawMetadata = grammar.getMetadataForScope(scopeName);
            const newPath = target.scopePath.push(scopeName);
            const scopeThemeMatchResult = grammar.themeProvider.themeMatch(newPath);
            const metadata = _AttributedScopeStack.mergeAttributes(target.tokenAttributes, rawMetadata, scopeThemeMatchResult);
            return new _AttributedScopeStack(target, newPath, metadata);
        }
        getScopeNames() {
            return this.scopePath.getSegments();
        }
        getExtensionIfDefined(base) {
            const result = [];
            let self = this;
            while (self && self !== base) {
                result.push({
                    encodedTokenAttributes: self.tokenAttributes,
                    scopeNames: self.scopePath.getExtensionIfDefined(self.parent?.scopePath ?? null)
                });
                self = self.parent;
            }
            return self === base ? result.reverse() : void 0;
        }
    };
    var StateStackImpl = class _StateStackImpl {
        /**
         * Invariant:
         * ```
         * if (contentNameScopesList !== nameScopesList && contentNameScopesList?.parent !== nameScopesList) {
         * 	throw new Error();
         * }
         * if (this.parent && !nameScopesList.extends(this.parent.contentNameScopesList)) {
         * 	throw new Error();
         * }
         * ```
         */
        constructor(parent, ruleId, enterPos, anchorPos, beginRuleCapturedEOL, endRule, nameScopesList, contentNameScopesList) {
            this.parent = parent;
            this.ruleId = ruleId;
            this.beginRuleCapturedEOL = beginRuleCapturedEOL;
            this.endRule = endRule;
            this.nameScopesList = nameScopesList;
            this.contentNameScopesList = contentNameScopesList;
            this.depth = this.parent ? this.parent.depth + 1 : 1;
            this._enterPos = enterPos;
            this._anchorPos = anchorPos;
        }
        _stackElementBrand = void 0;
        // TODO remove me
        static NULL = new _StateStackImpl(null, 0, 0, 0, false, null, null, null);
        /**
         * The position on the current line where this state was pushed.
         * This is relevant only while tokenizing a line, to detect endless loops.
         * Its value is meaningless across lines.
         */
        _enterPos;
        /**
         * The captured anchor position when this stack element was pushed.
         * This is relevant only while tokenizing a line, to restore the anchor position when popping.
         * Its value is meaningless across lines.
         */
        _anchorPos;
        /**
         * The depth of the stack.
         */
        depth;
        equals(other) {
            if (other === null) {
                return false;
            }
            return _StateStackImpl._equals(this, other);
        }
        static _equals(a, b) {
            if (a === b) {
                return true;
            }
            if (!this._structuralEquals(a, b)) {
                return false;
            }
            return AttributedScopeStack.equals(a.contentNameScopesList, b.contentNameScopesList);
        }
        /**
         * A structural equals check. Does not take into account `scopes`.
         */
        static _structuralEquals(a, b) {
            do {
                if (a === b) {
                    return true;
                }
                if (!a && !b) {
                    return true;
                }
                if (!a || !b) {
                    return false;
                }
                if (a.depth !== b.depth || a.ruleId !== b.ruleId || a.endRule !== b.endRule) {
                    return false;
                }
                a = a.parent;
                b = b.parent;
            } while (true);
        }
        clone() {
            return this;
        }
        static _reset(el) {
            while (el) {
                el._enterPos = -1;
                el._anchorPos = -1;
                el = el.parent;
            }
        }
        reset() {
            _StateStackImpl._reset(this);
        }
        pop() {
            return this.parent;
        }
        safePop() {
            if (this.parent) {
                return this.parent;
            }
            return this;
        }
        push(ruleId, enterPos, anchorPos, beginRuleCapturedEOL, endRule, nameScopesList, contentNameScopesList) {
            return new _StateStackImpl(this, ruleId, enterPos, anchorPos, beginRuleCapturedEOL, endRule, nameScopesList, contentNameScopesList);
        }
        getEnterPos() {
            return this._enterPos;
        }
        getAnchorPos() {
            return this._anchorPos;
        }
        getRule(grammar) {
            return grammar.getRule(this.ruleId);
        }
        toString() {
            const r = [];
            this._writeString(r, 0);
            return "[" + r.join(",") + "]";
        }
        _writeString(res, outIndex) {
            if (this.parent) {
                outIndex = this.parent._writeString(res, outIndex);
            }
            res[outIndex++] = `(${this.ruleId}, ${this.nameScopesList?.toString()}, ${this.contentNameScopesList?.toString()})`;
            return outIndex;
        }
        withContentNameScopesList(contentNameScopeStack) {
            if (this.contentNameScopesList === contentNameScopeStack) {
                return this;
            }
            return this.parent.push(this.ruleId, this._enterPos, this._anchorPos, this.beginRuleCapturedEOL, this.endRule, this.nameScopesList, contentNameScopeStack);
        }
        withEndRule(endRule) {
            if (this.endRule === endRule) {
                return this;
            }
            return new _StateStackImpl(this.parent, this.ruleId, this._enterPos, this._anchorPos, this.beginRuleCapturedEOL, endRule, this.nameScopesList, this.contentNameScopesList);
        }
        // Used to warn of endless loops
        hasSameRuleAs(other) {
            let el = this;
            while (el && el._enterPos === other._enterPos) {
                if (el.ruleId === other.ruleId) {
                    return true;
                }
                el = el.parent;
            }
            return false;
        }
        toStateStackFrame() {
            return {
                ruleId: ruleIdToNumber(this.ruleId),
                beginRuleCapturedEOL: this.beginRuleCapturedEOL,
                endRule: this.endRule,
                nameScopesList: this.nameScopesList?.getExtensionIfDefined(this.parent?.nameScopesList ?? null) ?? [],
                contentNameScopesList: this.contentNameScopesList?.getExtensionIfDefined(this.nameScopesList) ?? []
            };
        }
        static pushFrame(self, frame) {
            const namesScopeList = AttributedScopeStack.fromExtension(self?.nameScopesList ?? null, frame.nameScopesList);
            return new _StateStackImpl(self, ruleIdFromNumber(frame.ruleId), frame.enterPos ?? -1, frame.anchorPos ?? -1, frame.beginRuleCapturedEOL, frame.endRule, namesScopeList, AttributedScopeStack.fromExtension(namesScopeList, frame.contentNameScopesList));
        }
    };
    var BalancedBracketSelectors = class {
        balancedBracketScopes;
        unbalancedBracketScopes;
        allowAny = false;
        constructor(balancedBracketScopes, unbalancedBracketScopes) {
            this.balancedBracketScopes = balancedBracketScopes.flatMap((selector) => {
                if (selector === "*") {
                    this.allowAny = true;
                    return [];
                }
                return createMatchers(selector, nameMatcher).map((m) => m.matcher);
            });
            this.unbalancedBracketScopes = unbalancedBracketScopes.flatMap((selector) => createMatchers(selector, nameMatcher).map((m) => m.matcher));
        }
        get matchesAlways() {
            return this.allowAny && this.unbalancedBracketScopes.length === 0;
        }
        get matchesNever() {
            return this.balancedBracketScopes.length === 0 && !this.allowAny;
        }
        match(scopes) {
            for (const excluder of this.unbalancedBracketScopes) {
                if (excluder(scopes)) {
                    return false;
                }
            }
            for (const includer of this.balancedBracketScopes) {
                if (includer(scopes)) {
                    return true;
                }
            }
            return this.allowAny;
        }
    };
    var LineTokens = class {
        constructor(emitBinaryTokens, lineText, tokenTypeOverrides, balancedBracketSelectors) {
            this.balancedBracketSelectors = balancedBracketSelectors;
            this._emitBinaryTokens = emitBinaryTokens;
            this._tokenTypeOverrides = tokenTypeOverrides;
            if (false) {
                this._lineText = lineText;
            }
            else {
                this._lineText = null;
            }
            this._tokens = [];
            this._binaryTokens = [];
            this._lastTokenEndIndex = 0;
        }
        _emitBinaryTokens;
        /**
         * defined only if `false`.
         */
        _lineText;
        /**
         * used only if `_emitBinaryTokens` is false.
         */
        _tokens;
        /**
         * used only if `_emitBinaryTokens` is true.
         */
        _binaryTokens;
        _lastTokenEndIndex;
        _tokenTypeOverrides;
        produce(stack, endIndex) {
            this.produceFromScopes(stack.contentNameScopesList, endIndex);
        }
        produceFromScopes(scopesList, endIndex) {
            if (this._lastTokenEndIndex >= endIndex) {
                return;
            }
            if (this._emitBinaryTokens) {
                let metadata = scopesList?.tokenAttributes ?? 0;
                let containsBalancedBrackets = false;
                if (this.balancedBracketSelectors?.matchesAlways) {
                    containsBalancedBrackets = true;
                }
                if (this._tokenTypeOverrides.length > 0 || this.balancedBracketSelectors && !this.balancedBracketSelectors.matchesAlways && !this.balancedBracketSelectors.matchesNever) {
                    const scopes2 = scopesList?.getScopeNames() ?? [];
                    for (const tokenType of this._tokenTypeOverrides) {
                        if (tokenType.matcher(scopes2)) {
                            metadata = EncodedTokenMetadata.set(metadata, 0, toOptionalTokenType(tokenType.type), null, -1 /* NotSet */, 0, 0);
                        }
                    }
                    if (this.balancedBracketSelectors) {
                        containsBalancedBrackets = this.balancedBracketSelectors.match(scopes2);
                    }
                }
                if (containsBalancedBrackets) {
                    metadata = EncodedTokenMetadata.set(metadata, 0, 8 /* NotSet */, containsBalancedBrackets, -1 /* NotSet */, 0, 0);
                }
                if (this._binaryTokens.length > 0 && this._binaryTokens[this._binaryTokens.length - 1] === metadata) {
                    this._lastTokenEndIndex = endIndex;
                    return;
                }
                this._binaryTokens.push(this._lastTokenEndIndex);
                this._binaryTokens.push(metadata);
                this._lastTokenEndIndex = endIndex;
                return;
            }
            const scopes = scopesList?.getScopeNames() ?? [];
            this._tokens.push({
                startIndex: this._lastTokenEndIndex,
                endIndex,
                // value: lineText.substring(lastTokenEndIndex, endIndex),
                scopes
            });
            this._lastTokenEndIndex = endIndex;
        }
        getResult(stack, lineLength) {
            if (this._tokens.length > 0 && this._tokens[this._tokens.length - 1].startIndex === lineLength - 1) {
                this._tokens.pop();
            }
            if (this._tokens.length === 0) {
                this._lastTokenEndIndex = -1;
                this.produce(stack, lineLength);
                this._tokens[this._tokens.length - 1].startIndex = 0;
            }
            return this._tokens;
        }
        getBinaryResult(stack, lineLength) {
            if (this._binaryTokens.length > 0 && this._binaryTokens[this._binaryTokens.length - 2] === lineLength - 1) {
                this._binaryTokens.pop();
                this._binaryTokens.pop();
            }
            if (this._binaryTokens.length === 0) {
                this._lastTokenEndIndex = -1;
                this.produce(stack, lineLength);
                this._binaryTokens[this._binaryTokens.length - 2] = 0;
            }
            const result = new Uint32Array(this._binaryTokens.length);
            for (let i = 0, len = this._binaryTokens.length; i < len; i++) {
                result[i] = this._binaryTokens[i];
            }
            return result;
        }
    };
    // src/registry.ts
    var SyncRegistry = class {
        constructor(theme, _onigLib) {
            this._onigLib = _onigLib;
            this._theme = theme;
        }
        _grammars = /* @__PURE__ */ new Map();
        _rawGrammars = /* @__PURE__ */ new Map();
        _injectionGrammars = /* @__PURE__ */ new Map();
        _theme;
        dispose() {
            for (const grammar of this._grammars.values()) {
                grammar.dispose();
            }
        }
        setTheme(theme) {
            this._theme = theme;
        }
        getColorMap() {
            return this._theme.getColorMap();
        }
        /**
         * Add `grammar` to registry and return a list of referenced scope names
         */
        addGrammar(grammar, injectionScopeNames) {
            this._rawGrammars.set(grammar.scopeName, grammar);
            if (injectionScopeNames) {
                this._injectionGrammars.set(grammar.scopeName, injectionScopeNames);
            }
        }
        /**
         * Lookup a raw grammar.
         */
        lookup(scopeName) {
            return this._rawGrammars.get(scopeName);
        }
        /**
         * Returns the injections for the given grammar
         */
        injections(targetScope) {
            return this._injectionGrammars.get(targetScope);
        }
        /**
         * Get the default theme settings
         */
        getDefaults() {
            return this._theme.getDefaults();
        }
        /**
         * Match a scope in the theme.
         */
        themeMatch(scopePath) {
            return this._theme.match(scopePath);
        }
        /**
         * Lookup a grammar.
         */
        grammarForScopeName(scopeName, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors) {
            if (!this._grammars.has(scopeName)) {
                let rawGrammar = this._rawGrammars.get(scopeName);
                if (!rawGrammar) {
                    return null;
                }
                this._grammars.set(scopeName, createGrammar(scopeName, rawGrammar, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors, this, this._onigLib));
            }
            return this._grammars.get(scopeName);
        }
    };
    // src/index.ts
    var Registry = class {
        _options;
        _syncRegistry;
        _ensureGrammarCache;
        constructor(options) {
            this._options = options;
            this._syncRegistry = new SyncRegistry(Theme.createFromRawTheme(options.theme, options.colorMap), options.onigLib);
            this._ensureGrammarCache = /* @__PURE__ */ new Map();
        }
        dispose() {
            this._syncRegistry.dispose();
        }
        /**
         * Change the theme. Once called, no previous `ruleStack` should be used anymore.
         */
        setTheme(theme, colorMap) {
            this._syncRegistry.setTheme(Theme.createFromRawTheme(theme, colorMap));
        }
        /**
         * Returns a lookup array for color ids.
         */
        getColorMap() {
            return this._syncRegistry.getColorMap();
        }
        /**
         * Load the grammar for `scopeName` and all referenced included grammars asynchronously.
         * Please do not use language id 0.
         */
        loadGrammarWithEmbeddedLanguages(initialScopeName, initialLanguage, embeddedLanguages) {
            return this.loadGrammarWithConfiguration(initialScopeName, initialLanguage, { embeddedLanguages });
        }
        /**
         * Load the grammar for `scopeName` and all referenced included grammars asynchronously.
         * Please do not use language id 0.
         */
        loadGrammarWithConfiguration(initialScopeName, initialLanguage, configuration) {
            return this._loadGrammar(initialScopeName, initialLanguage, configuration.embeddedLanguages, configuration.tokenTypes, new BalancedBracketSelectors(configuration.balancedBracketSelectors || [], configuration.unbalancedBracketSelectors || []));
        }
        /**
         * Load the grammar for `scopeName` and all referenced included grammars asynchronously.
         */
        loadGrammar(initialScopeName) {
            return this._loadGrammar(initialScopeName, 0, null, null, null);
        }
        _loadGrammar(initialScopeName, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors) {
            const dependencyProcessor = new ScopeDependencyProcessor(this._syncRegistry, initialScopeName);
            while (dependencyProcessor.Q.length > 0) {
                dependencyProcessor.Q.map((request) => this._loadSingleGrammar(request.scopeName));
                dependencyProcessor.processQueue();
            }
            return this._grammarForScopeName(initialScopeName, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors);
        }
        _loadSingleGrammar(scopeName) {
            if (!this._ensureGrammarCache.has(scopeName)) {
                this._doLoadSingleGrammar(scopeName);
                this._ensureGrammarCache.set(scopeName, true);
            }
        }
        _doLoadSingleGrammar(scopeName) {
            const grammar = this._options.loadGrammar(scopeName);
            if (grammar) {
                const injections = typeof this._options.getInjections === "function" ? this._options.getInjections(scopeName) : void 0;
                this._syncRegistry.addGrammar(grammar, injections);
            }
        }
        /**
         * Adds a rawGrammar.
         */
        addGrammar(rawGrammar, injections = [], initialLanguage = 0, embeddedLanguages = null) {
            this._syncRegistry.addGrammar(rawGrammar, injections);
            return this._grammarForScopeName(rawGrammar.scopeName, initialLanguage, embeddedLanguages);
        }
        /**
         * Get the grammar for `scopeName`. The grammar must first be created via `loadGrammar` or `addGrammar`.
         */
        _grammarForScopeName(scopeName, initialLanguage = 0, embeddedLanguages = null, tokenTypes = null, balancedBracketSelectors = null) {
            return this._syncRegistry.grammarForScopeName(scopeName, initialLanguage, embeddedLanguages, tokenTypes, balancedBracketSelectors);
        }
    };
    exports.Registry = Registry;
    var INITIAL = StateStackImpl.NULL;
    exports.INITIAL = INITIAL;
  },
  // ../../../../node_modules/.pnpm/@shikijs+primitive@4.4.3/node_modules/@shikijs/primitive/dist/index.mjs
  2: function (exports, load) {
    "use strict";
    var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        var desc = Object.getOwnPropertyDescriptor(m, k);
        if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
          desc = { enumerable: true, get: function() { return m[k]; } };
        }
        Object.defineProperty(o, k2, desc);
    }) : (function(o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        o[k2] = m[k];
    }));
    var __exportStar = (this && this.__exportStar) || function(m, exports) {
        for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.tokenizeWithTheme = exports.toArray = exports.splitLines = exports.setLastGrammarStateToMap = exports.resolveThemes = exports.resolveLangs = exports.resolveLangAlias = exports.resolveColorReplacements = exports.normalizeTheme = exports.normalizeGetter = exports.isSpecialTheme = exports.isSpecialLang = exports.isPlainLang = exports.isNoneTheme = exports.getLastGrammarStateFromMap = exports.getLastGrammarState = exports.getGrammarStack = exports.createShikiPrimitiveAsync = exports.createShikiPrimitive = exports.createShikiInternalSync = exports.createShikiInternal = exports.codeToTokensWithThemes = exports.codeToTokensBase = exports.applyColorReplacements = exports.alignThemesTokenization = exports.Resolver = exports.Registry = exports.GrammarState = void 0;
    const types_1 = load(0);
    const vscode_textmate_1 = load(1);
    __exportStar(load(0), exports);
    //#region src/utils/colors.ts
    function resolveColorReplacements(theme, options) {
        const replacements = typeof theme === "string" ? {} : { ...theme.colorReplacements };
        const themeName = typeof theme === "string" ? theme : theme.name;
        for (const [key, value] of Object.entries(options?.colorReplacements || {}))
            if (typeof value === "string")
                replacements[key] = value;
            else if (key === themeName)
                Object.assign(replacements, value);
        return replacements;
    }
    exports.resolveColorReplacements = resolveColorReplacements;
    function applyColorReplacements(color, replacements) {
        if (!color)
            return color;
        return replacements?.[color?.toLowerCase()] || color;
    }
    exports.applyColorReplacements = applyColorReplacements;
    //#endregion
    //#region src/utils/general.ts
    function toArray(x) {
        return Array.isArray(x) ? x : [x];
    }
    exports.toArray = toArray;
    /**
    * Normalize a getter to a promise.
    */
    async function normalizeGetter(p) {
        return Promise.resolve(typeof p === "function" ? p() : p).then((r) => r.default || r);
    }
    exports.normalizeGetter = normalizeGetter;
    /**
    * Check if the language is plaintext that is ignored by Shiki.
    *
    * Hard-coded plain text languages: `plaintext`, `txt`, `text`, `plain`.
    */
    function isPlainLang(lang) {
        return !lang || [
            "plaintext",
            "txt",
            "text",
            "plain"
        ].includes(lang);
    }
    exports.isPlainLang = isPlainLang;
    /**
    * Check if the language is specially handled or bypassed by Shiki.
    *
    * Hard-coded languages: `ansi` and plaintexts like `plaintext`, `txt`, `text`, `plain`.
    */
    function isSpecialLang(lang) {
        return lang === "ansi" || isPlainLang(lang);
    }
    exports.isSpecialLang = isSpecialLang;
    /**
    * Check if the theme is specially handled or bypassed by Shiki.
    *
    * Hard-coded themes: `none`.
    */
    function isNoneTheme(theme) {
        return theme === "none";
    }
    exports.isNoneTheme = isNoneTheme;
    /**
    * Check if the theme is specially handled or bypassed by Shiki.
    *
    * Hard-coded themes: `none`.
    */
    function isSpecialTheme(theme) {
        return isNoneTheme(theme);
    }
    exports.isSpecialTheme = isSpecialTheme;
    //#endregion
    //#region src/utils/strings.ts
    /**
    * Split a string into lines, each line preserves the line ending.
    *
    * @param code - The code string to split into lines
    * @param preserveEnding - Whether to preserve line endings in the result
    * @returns Array of tuples containing [line content, offset index]
    *
    * @example
    * ```ts
    * splitLines('hello\nworld', false)
    * // => [['hello', 0], ['world', 6]]
    *
    * splitLines('hello\nworld', true)
    * // => [['hello\n', 0], ['world', 6]]
    * ```
    */
    const RE_NEWLINE = /(\r?\n)/g;
    function splitLines(code, preserveEnding = false) {
        if (code.length === 0)
            return [["", 0]];
        const parts = code.split(RE_NEWLINE);
        let index = 0;
        const lines = [];
        for (let i = 0; i < parts.length; i += 2) {
            const line = preserveEnding ? parts[i] + (parts[i + 1] || "") : parts[i];
            lines.push([line, index]);
            index += parts[i].length;
            index += parts[i + 1]?.length || 0;
        }
        return lines;
    }
    exports.splitLines = splitLines;
    //#endregion
    //#region src/textmate/normalize-theme.ts
    /**
    * https://github.com/microsoft/vscode/blob/f7f05dee53fb33fe023db2e06e30a89d3094488f/src/vs/platform/theme/common/colorRegistry.ts#L258-L268
    */
    const VSCODE_FALLBACK_EDITOR_FG = {
        light: "#333333",
        dark: "#bbbbbb"
    };
    const VSCODE_FALLBACK_EDITOR_BG = {
        light: "#fffffe",
        dark: "#1e1e1e"
    };
    const RESOLVED_KEY = "__shiki_resolved";
    /**
    * Normalize a textmate theme to shiki theme
    */
    function normalizeTheme(rawTheme) {
        if (rawTheme?.[RESOLVED_KEY])
            return rawTheme;
        const theme = { ...rawTheme };
        if (theme.tokenColors && !theme.settings) {
            theme.settings = theme.tokenColors;
            delete theme.tokenColors;
        }
        theme.type ||= "dark";
        theme.colorReplacements = { ...theme.colorReplacements };
        theme.settings ||= [];
        let { bg, fg } = theme;
        if (!bg || !fg) {
            /**
            * First try:
            * Theme might contain a global `tokenColor` without `name` or `scope`
            * Used as default value for foreground/background
            */
            const globalSetting = theme.settings ? theme.settings.find((s) => !s.name && !s.scope) : void 0;
            if (globalSetting?.settings?.foreground)
                fg = globalSetting.settings.foreground;
            if (globalSetting?.settings?.background)
                bg = globalSetting.settings.background;
            /**
            * Second try:
            * If there's no global `tokenColor` without `name` or `scope`
            * Use `editor.foreground` and `editor.background`
            */
            if (!fg && theme?.colors?.["editor.foreground"])
                fg = theme.colors["editor.foreground"];
            if (!bg && theme?.colors?.["editor.background"])
                bg = theme.colors["editor.background"];
            /**
            * Last try:
            * If there's no fg/bg color specified in theme, use default
            */
            if (!fg)
                fg = theme.type === "light" ? VSCODE_FALLBACK_EDITOR_FG.light : VSCODE_FALLBACK_EDITOR_FG.dark;
            if (!bg)
                bg = theme.type === "light" ? VSCODE_FALLBACK_EDITOR_BG.light : VSCODE_FALLBACK_EDITOR_BG.dark;
            theme.fg = fg;
            theme.bg = bg;
        }
        if (!(theme.settings[0] && theme.settings[0].settings && !theme.settings[0].scope))
            theme.settings.unshift({ settings: {
                    foreground: theme.fg,
                    background: theme.bg
                } });
        let replacementCount = 0;
        const replacementMap = /* @__PURE__ */ new Map();
        function getReplacementColor(value) {
            if (replacementMap.has(value))
                return replacementMap.get(value);
            replacementCount += 1;
            const hex = `#${replacementCount.toString(16).padStart(8, "0").toLowerCase()}`;
            if (theme.colorReplacements?.[`#${hex}`])
                return getReplacementColor(value);
            replacementMap.set(value, hex);
            return hex;
        }
        theme.settings = theme.settings.map((setting) => {
            const replaceFg = setting.settings?.foreground && !setting.settings.foreground.startsWith("#");
            const replaceBg = setting.settings?.background && !setting.settings.background.startsWith("#");
            if (!replaceFg && !replaceBg)
                return setting;
            const clone = {
                ...setting,
                settings: { ...setting.settings }
            };
            if (replaceFg) {
                const replacement = getReplacementColor(setting.settings.foreground);
                theme.colorReplacements[replacement] = setting.settings.foreground;
                clone.settings.foreground = replacement;
            }
            if (replaceBg) {
                const replacement = getReplacementColor(setting.settings.background);
                theme.colorReplacements[replacement] = setting.settings.background;
                clone.settings.background = replacement;
            }
            return clone;
        });
        for (const key of Object.keys(theme.colors || {}))
            if (key === "editor.foreground" || key === "editor.background" || key.startsWith("terminal.ansi")) {
                if (!theme.colors[key]?.startsWith("#")) {
                    const replacement = getReplacementColor(theme.colors[key]);
                    theme.colorReplacements[replacement] = theme.colors[key];
                    theme.colors[key] = replacement;
                }
            }
        Object.defineProperty(theme, RESOLVED_KEY, {
            enumerable: false,
            writable: false,
            value: true
        });
        return theme;
    }
    exports.normalizeTheme = normalizeTheme;
    //#endregion
    //#region src/textmate/getters-resolve.ts
    /**
    * Resolve
    */
    async function resolveLangs(langs) {
        return [...new Set((await Promise.all(langs.filter((l) => !isSpecialLang(l)).map(async (lang) => await normalizeGetter(lang).then((r) => Array.isArray(r) ? r : [r])))).flat())];
    }
    exports.resolveLangs = resolveLangs;
    async function resolveThemes(themes) {
        return (await Promise.all(themes.map(async (theme) => isSpecialTheme(theme) ? null : normalizeTheme(await normalizeGetter(theme))))).filter((i) => !!i);
    }
    exports.resolveThemes = resolveThemes;
    //#endregion
    //#region src/utils/alias.ts
    function resolveLangAlias(name, alias) {
        if (!alias)
            return name;
        if (alias[name]) {
            const resolved = /* @__PURE__ */ new Set([name]);
            while (alias[name]) {
                name = alias[name];
                if (resolved.has(name))
                    throw new types_1.ShikiError(`Circular alias \`${[...resolved].join(" -> ")} -> ${name}\``);
                resolved.add(name);
            }
        }
        return name;
    }
    exports.resolveLangAlias = resolveLangAlias;
    //#endregion
    //#region src/textmate/registry.ts
    var Registry = class extends vscode_textmate_1.Registry {
        _resolver;
        _themes;
        _langs;
        _alias;
        _resolvedThemes = /* @__PURE__ */ new Map();
        _resolvedGrammars = /* @__PURE__ */ new Map();
        _langMap = /* @__PURE__ */ new Map();
        _langGraph = /* @__PURE__ */ new Map();
        _textmateThemeCache = /* @__PURE__ */ new WeakMap();
        _loadedThemesCache = null;
        _loadedLanguagesCache = null;
        constructor(_resolver, _themes, _langs, _alias = {}) {
            super(_resolver);
            this._resolver = _resolver;
            this._themes = _themes;
            this._langs = _langs;
            this._alias = _alias;
            this._themes.map((t) => this.loadTheme(t));
            this.loadLanguages(this._langs);
        }
        getTheme(theme) {
            if (typeof theme === "string")
                return this._resolvedThemes.get(theme);
            else
                return this.loadTheme(theme);
        }
        loadTheme(theme) {
            const _theme = normalizeTheme(theme);
            if (_theme.name) {
                this._resolvedThemes.set(_theme.name, _theme);
                this._loadedThemesCache = null;
            }
            return _theme;
        }
        getLoadedThemes() {
            if (!this._loadedThemesCache)
                this._loadedThemesCache = [...this._resolvedThemes.keys()];
            return this._loadedThemesCache;
        }
        setTheme(theme) {
            let textmateTheme = this._textmateThemeCache.get(theme);
            if (!textmateTheme) {
                textmateTheme = vscode_textmate_1.Theme.createFromRawTheme(theme);
                this._textmateThemeCache.set(theme, textmateTheme);
            }
            this._syncRegistry.setTheme(textmateTheme);
        }
        getGrammar(name) {
            name = resolveLangAlias(name, this._alias);
            return this._resolvedGrammars.get(name);
        }
        loadLanguage(lang) {
            if (this.getGrammar(lang.name))
                return;
            const embeddedLazilyBy = new Set([...this._langMap.values()].filter((i) => i.embeddedLangsLazy?.includes(lang.name)));
            this._resolver.addLanguage(lang);
            const grammarConfig = {
                balancedBracketSelectors: lang.balancedBracketSelectors || ["*"],
                unbalancedBracketSelectors: lang.unbalancedBracketSelectors || []
            };
            this._syncRegistry._rawGrammars.set(lang.scopeName, lang);
            const g = this.loadGrammarWithConfiguration(lang.scopeName, 1, grammarConfig);
            g.name = lang.name;
            this._resolvedGrammars.set(lang.name, g);
            if (lang.aliases)
                lang.aliases.forEach((alias) => {
                    this._alias[alias] = lang.name;
                });
            this._loadedLanguagesCache = null;
            if (embeddedLazilyBy.size)
                for (const e of embeddedLazilyBy) {
                    this._resolvedGrammars.delete(e.name);
                    this._loadedLanguagesCache = null;
                    this._syncRegistry?._injectionGrammars?.delete(e.scopeName);
                    this._syncRegistry?._grammars?.delete(e.scopeName);
                    this.loadLanguage(this._langMap.get(e.name));
                }
        }
        dispose() {
            super.dispose();
            this._resolvedThemes.clear();
            this._resolvedGrammars.clear();
            this._langMap.clear();
            this._langGraph.clear();
            this._loadedThemesCache = null;
        }
        loadLanguages(langs) {
            for (const lang of langs)
                this.resolveEmbeddedLanguages(lang);
            const langsGraphArray = [...this._langGraph.entries()];
            const missingLangs = langsGraphArray.filter(([_, lang]) => !lang);
            if (missingLangs.length) {
                const dependents = langsGraphArray.filter(([_, lang]) => {
                    if (!lang)
                        return false;
                    return (lang.embeddedLanguages || lang.embeddedLangs)?.some((l) => missingLangs.map(([name]) => name).includes(l));
                }).filter((lang) => !missingLangs.includes(lang));
                throw new types_1.ShikiError(`Missing languages ${missingLangs.map(([name]) => `\`${name}\``).join(", ")}, required by ${dependents.map(([name]) => `\`${name}\``).join(", ")}`);
            }
            for (const [_, lang] of langsGraphArray)
                this._resolver.addLanguage(lang);
            for (const [_, lang] of langsGraphArray)
                this.loadLanguage(lang);
        }
        getLoadedLanguages() {
            if (!this._loadedLanguagesCache)
                this._loadedLanguagesCache = [... /* @__PURE__ */new Set([...this._resolvedGrammars.keys(), ...Object.keys(this._alias)])];
            return this._loadedLanguagesCache;
        }
        resolveEmbeddedLanguages(lang) {
            this._langMap.set(lang.name, lang);
            this._langGraph.set(lang.name, lang);
            const embedded = lang.embeddedLanguages ?? lang.embeddedLangs;
            if (embedded)
                for (const embeddedLang of embedded)
                    this._langGraph.set(embeddedLang, this._langMap.get(embeddedLang));
        }
    };
    exports.Registry = Registry;
    //#endregion
    //#region src/textmate/resolver.ts
    var Resolver = class {
        _langs = /* @__PURE__ */ new Map();
        _scopeToLang = /* @__PURE__ */ new Map();
        _injections = /* @__PURE__ */ new Map();
        _onigLib;
        constructor(engine, langs) {
            this._onigLib = {
                createOnigScanner: (patterns) => engine.createScanner(patterns),
                createOnigString: (s) => engine.createString(s)
            };
            langs.forEach((i) => this.addLanguage(i));
        }
        get onigLib() {
            return this._onigLib;
        }
        getLangRegistration(langIdOrAlias) {
            return this._langs.get(langIdOrAlias);
        }
        loadGrammar(scopeName) {
            return this._scopeToLang.get(scopeName);
        }
        addLanguage(l) {
            this._langs.set(l.name, l);
            if (l.aliases)
                l.aliases.forEach((a) => {
                    this._langs.set(a, l);
                });
            this._scopeToLang.set(l.scopeName, l);
            if (l.injectTo)
                l.injectTo.forEach((i) => {
                    if (!this._injections.get(i))
                        this._injections.set(i, []);
                    this._injections.get(i).push(l.scopeName);
                });
        }
        getInjections(scopeName) {
            const scopeParts = scopeName.split(".");
            let injections = [];
            for (let i = 1; i <= scopeParts.length; i++) {
                const subScopeName = scopeParts.slice(0, i).join(".");
                injections = [...injections, ...this._injections.get(subScopeName) || []];
            }
            return injections;
        }
    };
    exports.Resolver = Resolver;
    //#endregion
    //#region src/constructors/primitive.ts
    let instancesCount = 0;
    /**
    * Get the minimal shiki primitive instance.
    *
    * Requires to provide the engine and all themes and languages upfront.
    */
    function createShikiPrimitive(options) {
        instancesCount += 1;
        if (options.warnings !== false && instancesCount >= 10 && instancesCount % 10 === 0)
            console.warn(`[Shiki] ${instancesCount} instances have been created. Shiki is supposed to be used as a singleton, consider refactoring your code to cache your highlighter instance; Or call \`highlighter.dispose()\` to release unused instances.`);
        let isDisposed = false;
        if (!options.engine)
            throw new types_1.ShikiError("`engine` option is required for synchronous mode");
        const langs = (options.langs || []).flat(1);
        const themes = (options.themes || []).flat(1).map(normalizeTheme);
        const _registry = new Registry(new Resolver(options.engine, langs), themes, langs, options.langAlias);
        let _lastTheme;
        function resolveLangAlias$1(name) {
            return resolveLangAlias(name, options.langAlias);
        }
        function getLanguage(name) {
            ensureNotDisposed();
            const _lang = _registry.getGrammar(typeof name === "string" ? name : name.name);
            if (!_lang)
                throw new types_1.ShikiError(`Language \`${name}\` not found, you may need to load it first`);
            return _lang;
        }
        function getTheme(name) {
            if (name === "none")
                return {
                    bg: "",
                    fg: "",
                    name: "none",
                    settings: [],
                    type: "dark"
                };
            ensureNotDisposed();
            const _theme = _registry.getTheme(name);
            if (!_theme)
                throw new types_1.ShikiError(`Theme \`${name}\` not found, you may need to load it first`);
            return _theme;
        }
        function setTheme(name) {
            ensureNotDisposed();
            const theme = getTheme(name);
            if (_lastTheme !== name) {
                _registry.setTheme(theme);
                _lastTheme = name;
            }
            return {
                theme,
                colorMap: _registry.getColorMap()
            };
        }
        function getLoadedThemes() {
            ensureNotDisposed();
            return _registry.getLoadedThemes();
        }
        function getLoadedLanguages() {
            ensureNotDisposed();
            return _registry.getLoadedLanguages();
        }
        function loadLanguageSync(...langs) {
            ensureNotDisposed();
            _registry.loadLanguages(langs.flat(1));
        }
        async function loadLanguage(...langs) {
            return loadLanguageSync(await resolveLangs(langs));
        }
        function loadThemeSync(...themes) {
            ensureNotDisposed();
            for (const theme of themes.flat(1))
                _registry.loadTheme(theme);
        }
        async function loadTheme(...themes) {
            ensureNotDisposed();
            return loadThemeSync(await resolveThemes(themes));
        }
        function ensureNotDisposed() {
            if (isDisposed)
                throw new types_1.ShikiError("Shiki instance has been disposed");
        }
        function dispose() {
            if (isDisposed)
                return;
            isDisposed = true;
            _registry.dispose();
            instancesCount -= 1;
        }
        return {
            setTheme,
            getTheme,
            getLanguage,
            getLoadedThemes,
            getLoadedLanguages,
            resolveLangAlias: resolveLangAlias$1,
            loadLanguage,
            loadLanguageSync,
            loadTheme,
            loadThemeSync,
            dispose,
            [Symbol.dispose]: dispose
        };
    }
    exports.createShikiPrimitive = createShikiPrimitive;
    /**
    * @deprecated Use `createShikiPrimitive` instead.
    */
    const createShikiInternalSync = createShikiPrimitive;
    exports.createShikiInternalSync = createShikiInternalSync;
    //#endregion
    //#region src/constructors/async.ts
    /**
    * Get the minimal shiki primitive instance.
    */
    async function createShikiPrimitiveAsync(options) {
        if (!options.engine)
            console.warn("`engine` option is required. Use `createOnigurumaEngine` or `createJavaScriptRegexEngine` to create an engine.");
        const [themes, langs, engine] = await Promise.all([
            resolveThemes(options.themes || []),
            resolveLangs(options.langs || []),
            options.engine
        ]);
        return createShikiPrimitive({
            ...options,
            themes,
            langs,
            engine
        });
    }
    exports.createShikiPrimitiveAsync = createShikiPrimitiveAsync;
    /**
    * @deprecated Use `createShikiPrimitiveAsync` instead.
    */
    const createShikiInternal = createShikiPrimitiveAsync;
    exports.createShikiInternal = createShikiInternal;
    //#endregion
    //#region src/textmate/grammar-state.ts
    const _grammarStateMap = /* @__PURE__ */ new WeakMap();
    function setLastGrammarStateToMap(keys, state) {
        _grammarStateMap.set(keys, state);
    }
    exports.setLastGrammarStateToMap = setLastGrammarStateToMap;
    function getLastGrammarStateFromMap(keys) {
        return _grammarStateMap.get(keys);
    }
    exports.getLastGrammarStateFromMap = getLastGrammarStateFromMap;
    /**
    * GrammarState is a special reference object that holds the state of a grammar.
    *
    * It's used to highlight code snippets that are part of the target language.
    */
    var GrammarState = class GrammarState {
        /**
        * Theme to Stack mapping
        */
        _stacks = {};
        lang;
        get themes() {
            return Object.keys(this._stacks);
        }
        get theme() {
            return this.themes[0];
        }
        get _stack() {
            return this._stacks[this.theme];
        }
        /**
        * Static method to create a initial grammar state.
        */
        static initial(lang, themes) {
            return new GrammarState(Object.fromEntries(toArray(themes).map((theme) => [theme, vscode_textmate_1.INITIAL])), lang);
        }
        constructor(...args) {
            if (args.length === 2) {
                const [stacksMap, lang] = args;
                this.lang = lang;
                this._stacks = stacksMap;
            }
            else {
                const [stack, lang, theme] = args;
                this.lang = lang;
                this._stacks = { [theme]: stack };
            }
        }
        /**
        * Get the internal stack object.
        * @internal
        */
        getInternalStack(theme = this.theme) {
            return this._stacks[theme];
        }
        getScopes(theme = this.theme) {
            return getScopes(this._stacks[theme]);
        }
        toJSON() {
            return {
                lang: this.lang,
                theme: this.theme,
                themes: this.themes,
                scopes: this.getScopes()
            };
        }
    };
    exports.GrammarState = GrammarState;
    function getScopes(stack) {
        const scopes = [];
        const visited = /* @__PURE__ */ new Set();
        function pushScope(stack) {
            if (visited.has(stack))
                return;
            visited.add(stack);
            const name = stack?.nameScopesList?.scopeName;
            if (name)
                scopes.push(name);
            if (stack.parent)
                pushScope(stack.parent);
        }
        pushScope(stack);
        return scopes;
    }
    function getGrammarStack(state, theme) {
        if (!(state instanceof GrammarState))
            throw new types_1.ShikiError("Invalid grammar state");
        return state.getInternalStack(theme);
    }
    exports.getGrammarStack = getGrammarStack;
    //#endregion
    //#region src/highlight/code-to-tokens-base.ts
    const RE_COMMA = /,/;
    const RE_SPACE = / /;
    /**
    * Code to tokens, with a simple theme.
    */
    function codeToTokensBase(primitive, code, options = {}) {
        const { theme: themeName = primitive.getLoadedThemes()[0] } = options;
        if (isPlainLang(primitive.resolveLangAlias(options.lang || "text")) || isNoneTheme(themeName))
            return splitLines(code).map((line) => [{
                    content: line[0],
                    offset: line[1]
                }]);
        const { theme, colorMap } = primitive.setTheme(themeName);
        const _grammar = primitive.getLanguage(options.lang || "text");
        if (options.grammarState) {
            if (options.grammarState.lang !== _grammar.name)
                throw new types_1.ShikiError(`Grammar state language "${options.grammarState.lang}" does not match highlight language "${_grammar.name}"`);
            if (!options.grammarState.themes.includes(theme.name))
                throw new types_1.ShikiError(`Grammar state themes "${options.grammarState.themes}" do not contain highlight theme "${theme.name}"`);
        }
        return tokenizeWithTheme(code, _grammar, theme, colorMap, options);
    }
    exports.codeToTokensBase = codeToTokensBase;
    function getLastGrammarState(...args) {
        if (args.length === 2)
            return getLastGrammarStateFromMap(args[1]);
        const [primitive, code, options = {}] = args;
        const { lang = "text", theme: themeName = primitive.getLoadedThemes()[0] } = options;
        if (isPlainLang(lang) || isNoneTheme(themeName))
            throw new types_1.ShikiError("Plain language does not have grammar state");
        if (lang === "ansi")
            throw new types_1.ShikiError("ANSI language does not have grammar state");
        const { theme, colorMap } = primitive.setTheme(themeName);
        const _grammar = primitive.getLanguage(lang);
        return new GrammarState(_tokenizeWithTheme(code, _grammar, theme, colorMap, options).stateStack, _grammar.name, theme.name);
    }
    exports.getLastGrammarState = getLastGrammarState;
    function tokenizeWithTheme(code, grammar, theme, colorMap, options) {
        const result = _tokenizeWithTheme(code, grammar, theme, colorMap, options);
        const grammarState = new GrammarState(result.stateStack, grammar.name, theme.name);
        setLastGrammarStateToMap(result.tokens, grammarState);
        return result.tokens;
    }
    exports.tokenizeWithTheme = tokenizeWithTheme;
    function _tokenizeWithTheme(code, grammar, theme, colorMap, options) {
        const colorReplacements = resolveColorReplacements(theme, options);
        const { tokenizeMaxLineLength = 0, tokenizeTimeLimit = 500, includeExplanation = false } = options;
        const lines = splitLines(code);
        let stateStack = options.grammarState ? getGrammarStack(options.grammarState, theme.name) ?? vscode_textmate_1.INITIAL : options.grammarContextCode != null ? _tokenizeWithTheme(options.grammarContextCode, grammar, theme, colorMap, {
            ...options,
            grammarState: void 0,
            grammarContextCode: void 0
        }).stateStack : vscode_textmate_1.INITIAL;
        let actual = [];
        const final = [];
        for (let i = 0, len = lines.length; i < len; i++) {
            const [line, lineOffset] = lines[i];
            if (line === "") {
                actual = [];
                final.push([]);
                continue;
            }
            if (tokenizeMaxLineLength > 0 && line.length >= tokenizeMaxLineLength) {
                actual = [];
                final.push([{
                        content: line,
                        offset: lineOffset,
                        color: "",
                        fontStyle: 0
                    }]);
                continue;
            }
            let resultWithScopes;
            let tokensWithScopes;
            let tokensWithScopesIndex;
            if (includeExplanation && includeExplanation !== "tokenType") {
                resultWithScopes = grammar.tokenizeLine(line, stateStack, tokenizeTimeLimit);
                tokensWithScopes = resultWithScopes.tokens;
                tokensWithScopesIndex = 0;
            }
            const result = grammar.tokenizeLine2(line, stateStack, tokenizeTimeLimit);
            if (result.stoppedEarly) { throw TOKENIZATION_TIMED_OUT; }
            const tokensLength = result.tokens.length / 2;
            for (let j = 0; j < tokensLength; j++) {
                const startIndex = result.tokens[2 * j];
                const nextStartIndex = j + 1 < tokensLength ? result.tokens[2 * j + 2] : line.length;
                if (startIndex === nextStartIndex)
                    continue;
                const metadata = result.tokens[2 * j + 1];
                const color = applyColorReplacements(colorMap[vscode_textmate_1.EncodedTokenMetadata.getForeground(metadata)], colorReplacements);
                const fontStyle = vscode_textmate_1.EncodedTokenMetadata.getFontStyle(metadata);
                const token = {
                    content: line.substring(startIndex, nextStartIndex),
                    offset: lineOffset + startIndex,
                    color,
                    fontStyle
                };
                if (includeExplanation === "tokenType")
                    token.type = vscode_textmate_1.EncodedTokenMetadata.getTokenType(metadata);
                else if (includeExplanation) {
                    const themeSettingsSelectors = [];
                    if (includeExplanation !== "scopeName")
                        for (const setting of theme.settings) {
                            let selectors;
                            switch (typeof setting.scope) {
                                case "string":
                                    selectors = setting.scope.split(RE_COMMA).map((scope) => scope.trim());
                                    break;
                                case "object":
                                    selectors = setting.scope;
                                    break;
                                default: continue;
                            }
                            themeSettingsSelectors.push({
                                settings: setting,
                                selectors: selectors.map((selector) => selector.split(RE_SPACE))
                            });
                        }
                    token.explanation = [];
                    let offset = 0;
                    while (startIndex + offset < nextStartIndex) {
                        const tokenWithScopes = tokensWithScopes[tokensWithScopesIndex];
                        const tokenWithScopesText = line.substring(tokenWithScopes.startIndex, tokenWithScopes.endIndex);
                        offset += tokenWithScopesText.length;
                        token.explanation.push({
                            content: tokenWithScopesText,
                            scopes: includeExplanation === "scopeName" ? explainThemeScopesNameOnly(tokenWithScopes.scopes) : explainThemeScopesFull(themeSettingsSelectors, tokenWithScopes.scopes)
                        });
                        tokensWithScopesIndex += 1;
                    }
                }
                actual.push(token);
            }
            final.push(actual);
            actual = [];
            stateStack = result.ruleStack;
        }
        return {
            tokens: final,
            stateStack
        };
    }
    function explainThemeScopesNameOnly(scopes) {
        return scopes.map((scope) => ({ scopeName: scope }));
    }
    function explainThemeScopesFull(themeSelectors, scopes) {
        const result = [];
        for (let i = 0, len = scopes.length; i < len; i++) {
            const scope = scopes[i];
            result[i] = {
                scopeName: scope,
                themeMatches: explainThemeScope(themeSelectors, scope, scopes.slice(0, i))
            };
        }
        return result;
    }
    function matchesOne(selector, scope) {
        return selector === scope || scope.substring(0, selector.length) === selector && scope[selector.length] === ".";
    }
    function matches(selectors, scope, parentScopes) {
        if (!matchesOne(selectors.at(-1), scope))
            return false;
        let selectorParentIndex = selectors.length - 2;
        let parentIndex = parentScopes.length - 1;
        while (selectorParentIndex >= 0 && parentIndex >= 0) {
            if (matchesOne(selectors[selectorParentIndex], parentScopes[parentIndex]))
                selectorParentIndex -= 1;
            parentIndex -= 1;
        }
        if (selectorParentIndex === -1)
            return true;
        return false;
    }
    function explainThemeScope(themeSettingsSelectors, scope, parentScopes) {
        const result = [];
        for (const { selectors, settings } of themeSettingsSelectors)
            for (const selectorPieces of selectors)
                if (matches(selectorPieces, scope, parentScopes)) {
                    result.push(settings);
                    break;
                }
        return result;
    }
    //#endregion
    //#region src/highlight/code-to-tokens-themes.ts
    /**
    * Get tokens with multiple themes
    */
    function codeToTokensWithThemes(primitive, code, options, codeToTokensBaseFn = codeToTokensBase) {
        const themes = Object.entries(options.themes).filter((i) => i[1]).map((i) => ({
            color: i[0],
            theme: i[1]
        }));
        const themedTokens = themes.map((t) => {
            const tokens = codeToTokensBaseFn(primitive, code, {
                ...options,
                theme: t.theme
            });
            return {
                tokens,
                state: getLastGrammarStateFromMap(tokens),
                theme: typeof t.theme === "string" ? t.theme : t.theme.name
            };
        });
        const tokens = alignThemesTokenization(...themedTokens.map((i) => i.tokens));
        const mergedTokens = tokens[0].map((line, lineIdx) => line.map((_token, tokenIdx) => {
            const mergedToken = {
                content: _token.content,
                variants: {},
                offset: _token.offset
            };
            if ("includeExplanation" in options && options.includeExplanation)
                mergedToken.explanation = _token.explanation;
            tokens.forEach((t, themeIdx) => {
                const { content: _, explanation: __, offset: ___, ...styles } = t[lineIdx][tokenIdx];
                mergedToken.variants[themes[themeIdx].color] = styles;
            });
            return mergedToken;
        }));
        const mergedGrammarState = themedTokens[0].state ? new GrammarState(Object.fromEntries(themedTokens.map((s) => [s.theme, s.state?.getInternalStack(s.theme)])), themedTokens[0].state.lang) : void 0;
        if (mergedGrammarState)
            setLastGrammarStateToMap(mergedTokens, mergedGrammarState);
        return mergedTokens;
    }
    exports.codeToTokensWithThemes = codeToTokensWithThemes;
    /**
    * Break tokens from multiple themes into same tokenization.
    *
    * For example, given two themes that tokenize `console.log("hello")` as:
    *
    * - `console . log (" hello ")` (6 tokens)
    * - `console .log ( "hello" )` (5 tokens)
    *
    * This function will return:
    *
    * - `console . log ( " hello " )` (8 tokens)
    * - `console . log ( " hello " )` (8 tokens)
    */
    function alignThemesTokenization(...themes) {
        const outThemes = themes.map(() => []);
        const count = themes.length;
        for (let i = 0; i < themes[0].length; i++) {
            const lines = themes.map((t) => t[i]);
            const outLines = outThemes.map(() => []);
            outThemes.forEach((t, i) => t.push(outLines[i]));
            const indexes = lines.map(() => 0);
            const current = lines.map((l) => l[0]);
            while (current.every((t) => t)) {
                const minLength = Math.min(...current.map((t) => t.content.length));
                for (let n = 0; n < count; n++) {
                    const token = current[n];
                    if (token.content.length === minLength) {
                        outLines[n].push(token);
                        indexes[n] += 1;
                        current[n] = lines[n][indexes[n]];
                    }
                    else {
                        outLines[n].push({
                            ...token,
                            content: token.content.slice(0, minLength)
                        });
                        current[n] = {
                            ...token,
                            content: token.content.slice(minLength),
                            offset: token.offset + minLength
                        };
                    }
                }
            }
        }
        return outThemes;
    }
    exports.alignThemesTokenization = alignThemesTokenization;
  },
  // ../../../../node_modules/.pnpm/@shikijs+engine-javascript@4.4.3/node_modules/@shikijs/engine-javascript/dist/scanner-DX8LRFGE.mjs
  48: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.t = void 0;
    //#region src/scanner.ts
    const MAX = 4294967295;
    var JavaScriptScanner = class {
        patterns;
        options;
        regexps;
        constructor(patterns, options = {}) {
            this.patterns = patterns;
            this.options = options;
            const { forgiving = false, cache, regexConstructor } = options;
            if (!regexConstructor)
                throw new Error("Option `regexConstructor` is not provided");
            this.regexps = patterns.map((p) => {
                if (typeof p !== "string")
                    return p;
                const cached = cache?.get(p);
                if (cached) {
                    if (cached instanceof RegExp)
                        return cached;
                    if (forgiving)
                        return null;
                    throw cached;
                }
                try {
                    const regex = regexConstructor(p);
                    cache?.set(p, regex);
                    return regex;
                }
                catch (e) {
                    cache?.set(p, e);
                    if (forgiving)
                        return null;
                    throw e;
                }
            });
        }
        findNextMatchSync(string, startPosition, _options) {
            const str = typeof string === "string" ? string : string.content;
            const pending = [];
            function toResult(index, match, offset = 0) {
                return {
                    index,
                    captureIndices: match.indices.map((indice) => {
                        if (indice == null)
                            return {
                                start: MAX,
                                end: MAX,
                                length: 0
                            };
                        return {
                            start: indice[0] + offset,
                            end: indice[1] + offset,
                            length: indice[1] - indice[0]
                        };
                    })
                };
            }
            for (let i = 0; i < this.regexps.length; i++) {
                const regexp = this.regexps[i];
                if (!regexp)
                    continue;
                try {
                    regexp.lastIndex = startPosition;
                    const match = regexp.exec(str);
                    if (!match)
                        continue;
                    if (match.index === startPosition)
                        return toResult(i, match, 0);
                    pending.push([
                        i,
                        match,
                        0
                    ]);
                }
                catch (e) {
                    if (this.options.forgiving)
                        continue;
                    throw e;
                }
            }
            if (pending.length) {
                const minIndex = Math.min(...pending.map((m) => m[1].index));
                for (const [i, match, offset] of pending)
                    if (match.index === minIndex)
                        return toResult(i, match, offset);
            }
            return null;
        }
    };
    exports.t = JavaScriptScanner;
  },
  // ../../../../node_modules/.pnpm/oniguruma-parser@0.12.2/node_modules/oniguruma-parser/dist/utils.js
  49: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.throwIfNullish = exports.r = exports.PosixClassNames = exports.getOrInsert = exports.cpOf = void 0;
    function r(e) { if ([...e].length !== 1)
        throw new Error(`Expected "${e}" to be a single code point`); return e.codePointAt(0); }
    exports.cpOf = r;
    function l(e, t, n) { return e.has(t) || e.set(t, n), e.get(t); }
    exports.getOrInsert = l;
    const i = new Set(["alnum", "alpha", "ascii", "blank", "cntrl", "digit", "graph", "lower", "print", "punct", "space", "upper", "word", "xdigit"]), o = String.raw;
    exports.PosixClassNames = i;
    exports.r = o;
    function u(e, t) { if (e == null)
        throw new Error(t ?? "Value expected"); return e; }
    exports.throwIfNullish = u;
  },
  // ../../../../node_modules/.pnpm/oniguruma-parser@0.12.2/node_modules/oniguruma-parser/dist/tokenizer/tokenize.js
  50: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.tokenize = void 0;
    const utils_js_1 = load(49);
    const m = (0, utils_js_1.r) `\[\^?`, b = `c.? | C(?:-.?)?|${(0, utils_js_1.r) `[pP]\{(?:\^?[-\x20_]*[A-Za-z][-\x20\w]*\})?`}|${(0, utils_js_1.r) `x[89A-Fa-f]\p{AHex}(?:\\x[89A-Fa-f]\p{AHex})*`}|${(0, utils_js_1.r) `u(?:\p{AHex}{4})? | x\{[^\}]*\}? | x\p{AHex}{0,2}`}|${(0, utils_js_1.r) `o\{[^\}]*\}?`}|${(0, utils_js_1.r) `\d{1,3}`}`, y = /[?*+][?+]?|\{(?:\d+(?:,\d*)?|,\d+)\}\??/, C = new RegExp((0, utils_js_1.r) `
      \\ (?:
        ${b}
        | [gk]<[^>]*>?
        | [gk]'[^']*'?
        | .
      )
      | \( (?:
        \? (?:
          [:=!>({]
          | <[=!]
          | <[^>]*>
          | '[^']*'
          | ~\|?
          | #(?:[^)\\]|\\.?)*
          | [^:)]*[:)]
        )?
        | \*[^\)]*\)?
      )?
      | (?:${y.source})+
      | ${m}
      | .
    `.replace(/\s+/g, ""), "gsu"), T = new RegExp((0, utils_js_1.r) `
      \\ (?:
        ${b}
        | .
      )
      | \[:(?:\^?\p{Alpha}+|\^):\]
      | ${m}
      | &&
      | .
    `.replace(/\s+/g, ""), "gsu");
    function M(e, n = {}) { const t = { flags: "", ...n, rules: { captureGroup: !1, singleline: !1, ...n.rules } }; if (typeof e != "string")
        throw new Error("String expected as pattern"); const o = Y(t.flags), s = [o.extended], a = { captureGroup: t.rules.captureGroup, getCurrentModX() { return s.at(-1); }, numOpenGroups: 0, popModX() { s.pop(); }, pushModX(u) { s.push(u); }, replaceCurrentModX(u) { s[s.length - 1] = u; }, singleline: t.rules.singleline }; let r = [], i; for (C.lastIndex = 0; i = C.exec(e);) {
        const u = F(a, e, i[0], C.lastIndex);
        u.tokens ? r.push(...u.tokens) : u.token && r.push(u.token), u.lastIndex !== void 0 && (C.lastIndex = u.lastIndex);
    } const l = []; let c = 0; r.filter(u => u.type === "GroupOpen").forEach(u => { u.kind === "capturing" ? u.number = ++c : u.raw === "(" && l.push(u); }), c || l.forEach((u, S) => { u.kind = "capturing", u.number = S + 1; }); const g = c || l.length; return { tokens: r.map(u => u.type === "EscapedNumber" ? ee(u, g) : u).flat(), flags: o }; }
    exports.tokenize = M;
    function F(e, n, t, o) {
        const [s, a] = t;
        if (t === "[" || t === "[^") {
            const r = K(n, t, o);
            return { tokens: r.tokens, lastIndex: r.lastIndex };
        }
        if (s === "\\") {
            if ("AbBGyYzZ".includes(a))
                return { token: w(t, t) };
            if (/^\\g[<']/.test(t)) {
                if (!/^\\g(?:<[^>]+>|'[^']+')$/.test(t))
                    throw new Error(`Invalid group name "${t}"`);
                return { token: R(t) };
            }
            if (/^\\k[<']/.test(t)) {
                if (!/^\\k(?:<[^>]+>|'[^']+')$/.test(t))
                    throw new Error(`Invalid group name "${t}"`);
                return { token: A(t) };
            }
            if (a === "K")
                return { token: I("keep", t) };
            if (a === "N" || a === "R")
                return { token: k("newline", t, { negate: a === "N" }) };
            if (a === "O")
                return { token: k("any", t) };
            if (a === "X")
                return { token: k("text_segment", t) };
            const r = x(t, { inCharClass: !1 });
            return Array.isArray(r) ? { tokens: r } : { token: r };
        }
        if (s === "(") {
            if (a === "*")
                return { token: j(t) };
            if (t === "(?{")
                throw new Error(`Unsupported callout "${t}"`);
            if (t.startsWith("(?#")) {
                if (n[o] !== ")")
                    throw new Error('Unclosed comment group "(?#"');
                return { lastIndex: o + 1 };
            }
            if (/^\(\?[-imx]+[:)]$/.test(t))
                return { token: L(t, e) };
            if (e.pushModX(e.getCurrentModX()), e.numOpenGroups++, t === "(" && !e.captureGroup || t === "(?:")
                return { token: f("group", t) };
            if (t === "(?>")
                return { token: f("atomic", t) };
            if (t === "(?=" || t === "(?!" || t === "(?<=" || t === "(?<!")
                return { token: f(t[2] === "<" ? "lookbehind" : "lookahead", t, { negate: t.endsWith("!") }) };
            if (t === "(" && e.captureGroup || t.startsWith("(?<") && t.endsWith(">") || t.startsWith("(?'") && t.endsWith("'"))
                return { token: f("capturing", t, { ...t !== "(" && { name: t.slice(3, -1) } }) };
            if (t.startsWith("(?~")) {
                if (t === "(?~|")
                    throw new Error(`Unsupported absence function kind "${t}"`);
                return { token: f("absence_repeater", t) };
            }
            throw t === "(?(" ? new Error(`Unsupported conditional "${t}"`) : new Error(`Invalid or unsupported group option "${t}"`);
        }
        if (t === ")") {
            if (e.popModX(), e.numOpenGroups--, e.numOpenGroups < 0)
                throw new Error('Unmatched ")"');
            return { token: Q(t) };
        }
        if (e.getCurrentModX()) {
            if (t === "#") {
                const r = n.indexOf(`
    `, o);
                return { lastIndex: r === -1 ? n.length : r };
            }
            if (/^\s$/.test(t)) {
                const r = /\s+/y;
                return r.lastIndex = o, { lastIndex: r.exec(n) ? r.lastIndex : o };
            }
        }
        if (t === ".")
            return { token: k("dot", t) };
        if (t === "^" || t === "$") {
            const r = e.singleline ? { "^": (0, utils_js_1.r) `\A`, $: (0, utils_js_1.r) `\Z` }[t] : t;
            return { token: w(r, t) };
        }
        return t === "|" ? { token: P(t) } : y.test(t) ? { tokens: te(t) } : { token: d((0, utils_js_1.cpOf)(t), t) };
    }
    function K(e, n, t) { const o = [E(n[1] === "^", n)]; let s = 1, a; for (T.lastIndex = t; a = T.exec(e);) {
        const r = a[0];
        if (r[0] === "[" && r[1] !== ":")
            s++, o.push(E(r[1] === "^", r));
        else if (r === "]") {
            if (o.at(-1).type === "CharacterClassOpen")
                o.push(d(93, r));
            else if (s--, o.push(z(r)), !s)
                break;
        }
        else {
            const i = X(r);
            Array.isArray(i) ? o.push(...i) : o.push(i);
        }
    } return { tokens: o, lastIndex: T.lastIndex || e.length }; }
    function X(e) { if (e[0] === "\\")
        return x(e, { inCharClass: !0 }); if (e[0] === "[") {
        const n = /\[:(?<negate>\^?)(?<name>[a-z]+):\]/.exec(e);
        if (!n || !utils_js_1.PosixClassNames.has(n.groups.name))
            throw new Error(`Invalid POSIX class "${e}"`);
        return k("posix", e, { value: n.groups.name, negate: !!n.groups.negate });
    } return e === "-" ? U(e) : e === "&&" ? H(e) : d((0, utils_js_1.cpOf)(e), e); }
    function x(e, { inCharClass: n }) { const t = e[1]; if (t === "c" || t === "C")
        return Z(e); if ("dDhHsSwW".includes(t))
        return q(e); if (e.startsWith((0, utils_js_1.r) `\o{`))
        throw new Error(`Incomplete, invalid, or unsupported octal code point "${e}"`); if (/^\\[pP]\{/.test(e)) {
        if (e.length === 3)
            throw new Error(`Incomplete or invalid Unicode property "${e}"`);
        return V(e);
    } if (/^\\x[89A-Fa-f]\p{AHex}/u.test(e))
        try {
            const o = e.split(/\\x/).slice(1).map(i => parseInt(i, 16)), s = new TextDecoder("utf-8", { ignoreBOM: !0, fatal: !0 }).decode(new Uint8Array(o)), a = new TextEncoder;
            return [...s].map(i => { const l = [...a.encode(i)].map(c => `\\x${c.toString(16)}`).join(""); return d((0, utils_js_1.cpOf)(i), l); });
        }
        catch {
            throw new Error(`Multibyte code "${e}" incomplete or invalid in Oniguruma`);
        } if (t === "u" || t === "x")
        return d(J(e), e); if ($.has(t))
        return d($.get(t), e); if (/\d/.test(t))
        return W(n, e); if (e === "\\")
        throw new Error((0, utils_js_1.r) `Incomplete escape "\"`); if (t === "M")
        throw new Error(`Unsupported meta "${e}"`); if ([...e].length === 2)
        return d(e.codePointAt(1), e); throw new Error(`Unexpected escape "${e}"`); }
    function P(e) { return { type: "Alternator", raw: e }; }
    function w(e, n) { return { type: "Assertion", kind: e, raw: n }; }
    function A(e) { return { type: "Backreference", raw: e }; }
    function d(e, n) { return { type: "Character", value: e, raw: n }; }
    function z(e) { return { type: "CharacterClassClose", raw: e }; }
    function U(e) { return { type: "CharacterClassHyphen", raw: e }; }
    function H(e) { return { type: "CharacterClassIntersector", raw: e }; }
    function E(e, n) { return { type: "CharacterClassOpen", negate: e, raw: n }; }
    function k(e, n, t = {}) { return { type: "CharacterSet", kind: e, ...t, raw: n }; }
    function I(e, n, t = {}) { return e === "keep" ? { type: "Directive", kind: e, raw: n } : { type: "Directive", kind: e, flags: (0, utils_js_1.throwIfNullish)(t.flags), raw: n }; }
    function W(e, n) { return { type: "EscapedNumber", inCharClass: e, raw: n }; }
    function Q(e) { return { type: "GroupClose", raw: e }; }
    function f(e, n, t = {}) { return { type: "GroupOpen", kind: e, ...t, raw: n }; }
    function D(e, n, t, o) { return { type: "NamedCallout", kind: e, tag: n, arguments: t, raw: o }; }
    function _(e, n, t, o) { return { type: "Quantifier", kind: e, min: n, max: t, raw: o }; }
    function R(e) { return { type: "Subroutine", raw: e }; }
    const B = new Set(["COUNT", "CMP", "ERROR", "FAIL", "MAX", "MISMATCH", "SKIP", "TOTAL_COUNT"]), $ = new Map([["a", 7], ["b", 8], ["e", 27], ["f", 12], ["n", 10], ["r", 13], ["t", 9], ["v", 11]]);
    function Z(e) { const n = e[1] === "c" ? e[2] : e[3]; if (!n || !/[A-Za-z]/.test(n))
        throw new Error(`Unsupported control character "${e}"`); return d((0, utils_js_1.cpOf)(n.toUpperCase()) - 64, e); }
    function L(e, n) { let { on: t, off: o } = /^\(\?(?<on>[imx]*)(?:-(?<off>[-imx]*))?/.exec(e).groups; o ??= ""; const s = (n.getCurrentModX() || t.includes("x")) && !o.includes("x"), a = v(t), r = v(o), i = {}; if (a && (i.enable = a), r && (i.disable = r), e.endsWith(")"))
        return n.replaceCurrentModX(s), I("flags", e, { flags: i }); if (e.endsWith(":"))
        return n.pushModX(s), n.numOpenGroups++, f("group", e, { ...(a || r) && { flags: i } }); throw new Error(`Unexpected flag modifier "${e}"`); }
    function j(e) { const n = /\(\*(?<name>[A-Za-z_]\w*)?(?:\[(?<tag>(?:[A-Za-z_]\w*)?)\])?(?:\{(?<args>[^}]*)\})?\)/.exec(e); if (!n)
        throw new Error(`Incomplete or invalid named callout "${e}"`); const { name: t, tag: o, args: s } = n.groups; if (!t)
        throw new Error(`Invalid named callout "${e}"`); if (o === "")
        throw new Error(`Named callout tag with empty value not allowed "${e}"`); const a = s ? s.split(",").filter(g => g !== "").map(g => /^[+-]?\d+$/.test(g) ? +g : g) : [], [r, i, l] = a, c = B.has(t) ? t.toLowerCase() : "custom"; switch (c) {
        case "fail":
        case "mismatch":
        case "skip":
            if (a.length > 0)
                throw new Error(`Named callout arguments not allowed "${a}"`);
            break;
        case "error":
            if (a.length > 1)
                throw new Error(`Named callout allows only one argument "${a}"`);
            if (typeof r == "string")
                throw new Error(`Named callout argument must be a number "${r}"`);
            break;
        case "max":
            if (!a.length || a.length > 2)
                throw new Error(`Named callout must have one or two arguments "${a}"`);
            if (typeof r == "string" && !/^[A-Za-z_]\w*$/.test(r))
                throw new Error(`Named callout argument one must be a tag or number "${r}"`);
            if (a.length === 2 && (typeof i == "number" || !/^[<>X]$/.test(i)))
                throw new Error(`Named callout optional argument two must be '<', '>', or 'X' "${i}"`);
            break;
        case "count":
        case "total_count":
            if (a.length > 1)
                throw new Error(`Named callout allows only one argument "${a}"`);
            if (a.length === 1 && (typeof r == "number" || !/^[<>X]$/.test(r)))
                throw new Error(`Named callout optional argument must be '<', '>', or 'X' "${r}"`);
            break;
        case "cmp":
            if (a.length !== 3)
                throw new Error(`Named callout must have three arguments "${a}"`);
            if (typeof r == "string" && !/^[A-Za-z_]\w*$/.test(r))
                throw new Error(`Named callout argument one must be a tag or number "${r}"`);
            if (typeof i == "number" || !/^(?:[<>!=]=|[<>])$/.test(i))
                throw new Error(`Named callout argument two must be '==', '!=', '>', '<', '>=', or '<=' "${i}"`);
            if (typeof l == "string" && !/^[A-Za-z_]\w*$/.test(l))
                throw new Error(`Named callout argument three must be a tag or number "${l}"`);
            break;
        case "custom": throw new Error(`Undefined callout name "${t}"`);
        default: throw new Error(`Unexpected named callout kind "${c}"`);
    } return D(c, o ?? null, s?.split(",") ?? null, e); }
    function O(e) { let n = null, t, o; if (e[0] === "{") {
        const { minStr: s, maxStr: a } = /^\{(?<minStr>\d*)(?:,(?<maxStr>\d*))?/.exec(e).groups, r = 1e5;
        if (+s > r || a && +a > r)
            throw new Error("Quantifier value unsupported in Oniguruma");
        if (t = +s, o = a === void 0 ? +s : a === "" ? 1 / 0 : +a, t > o && (n = "possessive", [t, o] = [o, t]), e.endsWith("?")) {
            if (n === "possessive")
                throw new Error('Unsupported possessive interval quantifier chain with "?"');
            n = "lazy";
        }
        else
            n || (n = "greedy");
    }
    else
        t = e[0] === "+" ? 1 : 0, o = e[0] === "?" ? 1 : 1 / 0, n = e[1] === "+" ? "possessive" : e[1] === "?" ? "lazy" : "greedy"; return _(n, t, o, e); }
    function q(e) { const n = e[1].toLowerCase(); return k({ d: "digit", h: "hex", s: "space", w: "word" }[n], e, { negate: e[1] !== n }); }
    function V(e) { const { p: n, neg: t, value: o } = /^\\(?<p>[pP])\{(?<neg>\^?)(?<value>[^}]+)/.exec(e).groups; return k("property", e, { value: o, negate: n === "P" && !t || n === "p" && !!t }); }
    function v(e) { const n = {}; return e.includes("i") && (n.ignoreCase = !0), e.includes("m") && (n.dotAll = !0), e.includes("x") && (n.extended = !0), Object.keys(n).length ? n : null; }
    function Y(e) { const n = { ignoreCase: !1, dotAll: !1, extended: !1, digitIsAscii: !1, posixIsAscii: !1, spaceIsAscii: !1, wordIsAscii: !1, textSegmentMode: null }; for (let t = 0; t < e.length; t++) {
        const o = e[t];
        if (!"imxDPSWy".includes(o))
            throw new Error(`Invalid flag "${o}"`);
        if (o === "y") {
            if (!/^y{[gw]}/.test(e.slice(t)))
                throw new Error('Invalid or unspecified flag "y" mode');
            n.textSegmentMode = e[t + 2] === "g" ? "grapheme" : "word", t += 3;
            continue;
        }
        n[{ i: "ignoreCase", m: "dotAll", x: "extended", D: "digitIsAscii", P: "posixIsAscii", S: "spaceIsAscii", W: "wordIsAscii" }[o]] = !0;
    } return n; }
    function J(e) { if (/^(?:\\u(?!\p{AHex}{4})|\\x(?!\p{AHex}{1,2}|\{\p{AHex}{1,8}\}))/u.test(e))
        throw new Error(`Incomplete or invalid escape "${e}"`); const n = e[2] === "{" ? /^\\x\{\s*(?<hex>\p{AHex}+)/u.exec(e).groups.hex : e.slice(2); return parseInt(n, 16); }
    function ee(e, n) { const { raw: t, inCharClass: o } = e, s = t.slice(1); if (!o && (s !== "0" && s.length === 1 || s[0] !== "0" && +s <= n))
        return [A(t)]; const a = [], r = s.match(/^[0-7]+|\d/g); for (let i = 0; i < r.length; i++) {
        const l = r[i];
        let c;
        if (i === 0 && l !== "8" && l !== "9") {
            if (c = parseInt(l, 8), c > 127)
                throw new Error((0, utils_js_1.r) `Octal encoded byte above 177 unsupported "${t}"`);
        }
        else
            c = (0, utils_js_1.cpOf)(l);
        a.push(d(c, (i === 0 ? "\\" : "") + l));
    } return a; }
    function te(e) { const n = [], t = new RegExp(y, "gy"); let o; for (; o = t.exec(e);) {
        const s = o[0];
        if (s[0] === "{") {
            const a = /^\{(?<min>\d+),(?<max>\d+)\}\??$/.exec(s);
            if (a) {
                const { min: r, max: i } = a.groups;
                if (+r > +i && s.endsWith("?")) {
                    t.lastIndex--, n.push(O(s.slice(0, -1)));
                    continue;
                }
            }
        }
        n.push(O(s));
    } return n; }
  },
  // ../../../../node_modules/.pnpm/oniguruma-parser@0.12.2/node_modules/oniguruma-parser/dist/parser/node-utils.js
  51: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.isQuantifiable = exports.isAlternativeContainer = exports.hasOnlyChild = void 0;
    function o(e, t) { if (!Array.isArray(e.body))
        throw new Error("Expected node with body array"); if (e.body.length !== 1)
        return !1; const r = e.body[0]; return !t || Object.keys(t).every(n => t[n] === r[n]); }
    exports.hasOnlyChild = o;
    function a(e) { return !(!i.has(e.type) || e.type === "AbsenceFunction" && e.kind !== "repeater"); }
    exports.isAlternativeContainer = a;
    const i = new Set(["AbsenceFunction", "CapturingGroup", "Group", "LookaroundAssertion", "Regex"]);
    function s(e) { return y.has(e.type); }
    exports.isQuantifiable = s;
    const y = new Set(["AbsenceFunction", "Backreference", "CapturingGroup", "Character", "CharacterClass", "CharacterSet", "Group", "Quantifier", "Subroutine"]);
  },
  // ../../../../node_modules/.pnpm/oniguruma-parser@0.12.2/node_modules/oniguruma-parser/dist/parser/parse.js
  52: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.slug = exports.parse = exports.isQuantifiable = exports.isAlternativeContainer = exports.hasOnlyChild = exports.createUnicodeProperty = exports.createSubroutine = exports.createRegex = exports.createQuantifier = exports.createPosixClass = exports.createNamedCallout = exports.createLookaroundAssertion = exports.createGroup = exports.createFlags = exports.createDirective = exports.createCharacterSet = exports.createCharacterClassRange = exports.createCharacterClass = exports.createCharacter = exports.createCapturingGroup = exports.createBackreference = exports.createAssertion = exports.createAlternative = exports.createAbsenceFunction = void 0;
    const tokenize_js_1 = load(50);
    const utils_js_1 = load(49);
    const node_utils_js_1 = load(51);
    Object.defineProperty(exports, "hasOnlyChild", { enumerable: true, get: function () { return node_utils_js_1.hasOnlyChild; } });
    Object.defineProperty(exports, "isAlternativeContainer", { enumerable: true, get: function () { return node_utils_js_1.isAlternativeContainer; } });
    Object.defineProperty(exports, "isQuantifiable", { enumerable: true, get: function () { return node_utils_js_1.isQuantifiable; } });
    function J(e, r = {}) { const n = { flags: "", normalizeUnknownPropertyNames: !1, skipBackrefValidation: !1, skipLookbehindValidation: !1, skipPropertyNameValidation: !1, unicodePropertyMap: null, ...r, rules: { captureGroup: !1, singleline: !1, ...r.rules } }, o = (0, tokenize_js_1.tokenize)(e, { flags: n.flags, rules: { captureGroup: n.rules.captureGroup, singleline: n.rules.singleline } }), i = (p, N) => { const u = o.tokens[t.nextIndex]; switch (t.parent = p, t.nextIndex++, u.type) {
        case "Alternator": return b();
        case "Assertion": return W(u);
        case "Backreference": return X(u, t);
        case "Character": return m(u.value, { useLastValid: !!N.isCheckingRangeEnd });
        case "CharacterClassHyphen": return ee(u, t, N);
        case "CharacterClassOpen": return re(u, t, N);
        case "CharacterSet": return ne(u, t);
        case "Directive": return I(u.kind, { flags: u.flags });
        case "GroupOpen": return te(u, t, N);
        case "NamedCallout": return U(u.kind, u.tag, u.arguments);
        case "Quantifier": return oe(u, t);
        case "Subroutine": return ae(u, t);
        default: throw new Error(`Unexpected token type "${u.type}"`);
    } }, t = { capturingGroups: [], hasNumberedRef: !1, namedGroupsByName: new Map, nextIndex: 0, normalizeUnknownPropertyNames: n.normalizeUnknownPropertyNames, parent: null, skipBackrefValidation: n.skipBackrefValidation, skipLookbehindValidation: n.skipLookbehindValidation, skipPropertyNameValidation: n.skipPropertyNameValidation, subroutines: [], tokens: o.tokens, unicodePropertyMap: n.unicodePropertyMap, walk: i }, d = B(T(o.flags)); let s = d.body[0]; for (; t.nextIndex < o.tokens.length;) {
        const p = i(s, {});
        p.type === "Alternative" ? (d.body.push(p), s = p) : s.body.push(p);
    } const { capturingGroups: a, hasNumberedRef: l, namedGroupsByName: c, subroutines: f } = t; if (l && c.size && !n.rules.captureGroup)
        throw new Error("Numbered backref/subroutine not allowed when using named capture"); for (const { ref: p } of f)
        if (typeof p == "number") {
            if (p > a.length)
                throw new Error("Subroutine uses a group number that's not defined");
            p && (a[p - 1].isSubroutined = !0);
        }
        else if (c.has(p)) {
            if (c.get(p).length > 1)
                throw new Error((0, utils_js_1.r) `Subroutine uses a duplicate group name "\g<${p}>"`);
            c.get(p)[0].isSubroutined = !0;
        }
        else
            throw new Error((0, utils_js_1.r) `Subroutine uses a group name that's not defined "\g<${p}>"`); return d; }
    exports.parse = J;
    function W({ kind: e }) { return F((0, utils_js_1.throwIfNullish)({ "^": "line_start", $: "line_end", "\\A": "string_start", "\\b": "word_boundary", "\\B": "word_boundary", "\\G": "search_start", "\\y": "text_segment_boundary", "\\Y": "text_segment_boundary", "\\z": "string_end", "\\Z": "string_end_newline" }[e], `Unexpected assertion kind "${e}"`), { negate: e === (0, utils_js_1.r) `\B` || e === (0, utils_js_1.r) `\Y` }); }
    function X({ raw: e }, r) { const n = /^\\k[<']/.test(e), o = n ? e.slice(3, -1) : e.slice(1), i = (t, d = !1) => { const s = r.capturingGroups.length; let a = !1; if (t > s)
        if (r.skipBackrefValidation)
            a = !0;
        else
            throw new Error(`Not enough capturing groups defined to the left "${e}"`); return r.hasNumberedRef = !0, k(d ? s + 1 - t : t, { orphan: a }); }; if (n) {
        const t = /^(?<sign>-?)0*(?<num>[1-9]\d*)$/.exec(o);
        if (t)
            return i(+t.groups.num, !!t.groups.sign);
        if (/[-+]/.test(o))
            throw new Error(`Invalid backref name "${e}"`);
        if (!r.namedGroupsByName.has(o))
            throw new Error(`Group name not defined to the left "${e}"`);
        return k(o);
    } return i(+o); }
    function ee(e, r, n) { const { tokens: o, walk: i } = r, t = r.parent, d = t.body.at(-1), s = o[r.nextIndex]; if (!n.isCheckingRangeEnd && d && d.type !== "CharacterClass" && d.type !== "CharacterClassRange" && s && s.type !== "CharacterClassOpen" && s.type !== "CharacterClassClose" && s.type !== "CharacterClassIntersector") {
        const a = i(t, { ...n, isCheckingRangeEnd: !0 });
        if (d.type === "Character" && a.type === "Character")
            return t.body.pop(), L(d, a);
        throw new Error("Invalid character class range");
    } return m((0, utils_js_1.cpOf)("-")); }
    function re({ negate: e }, r, n) { const { tokens: o, walk: i } = r, t = [C()], d = o[r.nextIndex]; let s = z(d); for (; s.type !== "CharacterClassClose";) {
        if (s.type === "CharacterClassIntersector")
            t.push(C()), r.nextIndex++;
        else {
            const l = t.at(-1);
            l.body.push(i(l, n));
        }
        s = z(o[r.nextIndex], d);
    } const a = C({ negate: e }); return t.length === 1 ? a.body = t[0].body : (a.kind = "intersection", a.body = t.map(l => l.body.length === 1 ? l.body[0] : l)), r.nextIndex++, a; }
    function ne({ kind: e, negate: r, value: n }, o) { const { normalizeUnknownPropertyNames: i, skipPropertyNameValidation: t, unicodePropertyMap: d } = o; if (e === "property") {
        const s = w(n);
        if (utils_js_1.PosixClassNames.has(s) && !d?.has(s))
            e = "posix", n = s;
        else
            return Q(n, { negate: r, normalizeUnknownPropertyNames: i, skipPropertyNameValidation: t, unicodePropertyMap: d });
    } return e === "posix" ? R(n, { negate: r }) : E(e, { negate: r }); }
    function te(e, r, n) { const { tokens: o, capturingGroups: i, namedGroupsByName: t, skipLookbehindValidation: d, walk: s } = r, a = ie(e), l = a.type === "AbsenceFunction", c = $(a), f = c && a.negate; if (a.type === "CapturingGroup" && (i.push(a), a.name && (0, utils_js_1.getOrInsert)(t, a.name, []).push(a)), l && n.isInAbsenceFunction)
        throw new Error("Nested absence function not supported by Oniguruma"); let p = D(o[r.nextIndex]); for (; p.type !== "GroupClose";) {
        if (p.type === "Alternator")
            a.body.push(b()), r.nextIndex++;
        else {
            const N = a.body.at(-1), u = s(N, { ...n, isInAbsenceFunction: n.isInAbsenceFunction || l, isInLookbehind: n.isInLookbehind || c, isInNegLookbehind: n.isInNegLookbehind || f });
            if (N.body.push(u), (c || n.isInLookbehind) && !d) {
                const v = "Lookbehind includes a pattern not allowed by Oniguruma";
                if (f || n.isInNegLookbehind) {
                    if (M(u) || u.type === "CapturingGroup")
                        throw new Error(v);
                }
                else if (M(u) || $(u) && u.negate)
                    throw new Error(v);
            }
        }
        p = D(o[r.nextIndex]);
    } return r.nextIndex++, a; }
    function oe({ kind: e, min: r, max: n }, o) { const i = o.parent, t = i.body.at(-1); if (!t || !(0, node_utils_js_1.isQuantifiable)(t))
        throw new Error("Quantifier requires a repeatable token"); const d = _(e, r, n, t); return i.body.pop(), d; }
    function ae({ raw: e }, r) { const { capturingGroups: n, subroutines: o } = r; let i = e.slice(3, -1); const t = /^(?<sign>[-+]?)0*(?<num>[1-9]\d*)$/.exec(i); if (t) {
        const s = +t.groups.num, a = n.length;
        if (r.hasNumberedRef = !0, i = { "": s, "+": a + s, "-": a + 1 - s }[t.groups.sign], i < 1)
            throw new Error("Invalid subroutine number");
    }
    else
        i === "0" && (i = 0); const d = O(i); return o.push(d), d; }
    function G(e, r) { if (e !== "repeater")
        throw new Error(`Unexpected absence function kind "${e}"`); return { type: "AbsenceFunction", kind: e, body: h(r?.body) }; }
    exports.createAbsenceFunction = G;
    function b(e) { return { type: "Alternative", body: V(e?.body) }; }
    exports.createAlternative = b;
    function F(e, r) { const n = { type: "Assertion", kind: e }; return (e === "word_boundary" || e === "text_segment_boundary") && (n.negate = !!r?.negate), n; }
    exports.createAssertion = F;
    function k(e, r) { const n = !!r?.orphan; return { type: "Backreference", ref: e, ...n && { orphan: n } }; }
    exports.createBackreference = k;
    function P(e, r) { const n = { name: void 0, isSubroutined: !1, ...r }; if (n.name !== void 0 && !se(n.name))
        throw new Error(`Group name "${n.name}" invalid in Oniguruma`); return { type: "CapturingGroup", number: e, ...n.name && { name: n.name }, ...n.isSubroutined && { isSubroutined: n.isSubroutined }, body: h(r?.body) }; }
    exports.createCapturingGroup = P;
    function m(e, r) { const n = { useLastValid: !1, ...r }; if (e > 1114111) {
        const o = e.toString(16);
        if (n.useLastValid)
            e = 1114111;
        else
            throw e > 1310719 ? new Error(`Invalid code point out of range "\\x{${o}}"`) : new Error(`Invalid code point out of range in JS "\\x{${o}}"`);
    } return { type: "Character", value: e }; }
    exports.createCharacter = m;
    function C(e) { const r = { kind: "union", negate: !1, ...e }; return { type: "CharacterClass", kind: r.kind, negate: r.negate, body: V(e?.body) }; }
    exports.createCharacterClass = C;
    function L(e, r) { if (r.value < e.value)
        throw new Error("Character class range out of order"); return { type: "CharacterClassRange", min: e, max: r }; }
    exports.createCharacterClassRange = L;
    function E(e, r) { const n = !!r?.negate, o = { type: "CharacterSet", kind: e }; return (e === "digit" || e === "hex" || e === "newline" || e === "space" || e === "word") && (o.negate = n), (e === "text_segment" || e === "newline" && !n) && (o.variableLength = !0), o; }
    exports.createCharacterSet = E;
    function I(e, r = {}) { if (e === "keep")
        return { type: "Directive", kind: e }; if (e === "flags")
        return { type: "Directive", kind: e, flags: (0, utils_js_1.throwIfNullish)(r.flags) }; throw new Error(`Unexpected directive kind "${e}"`); }
    exports.createDirective = I;
    function T(e) { return { type: "Flags", ...e }; }
    exports.createFlags = T;
    function A(e) { const r = e?.atomic, n = e?.flags; if (r && n)
        throw new Error("Atomic group cannot have flags"); return { type: "Group", ...r && { atomic: r }, ...n && { flags: n }, body: h(e?.body) }; }
    exports.createGroup = A;
    function K(e) { const r = { behind: !1, negate: !1, ...e }; return { type: "LookaroundAssertion", kind: r.behind ? "lookbehind" : "lookahead", negate: r.negate, body: h(e?.body) }; }
    exports.createLookaroundAssertion = K;
    function U(e, r, n) { return { type: "NamedCallout", kind: e, tag: r, arguments: n }; }
    exports.createNamedCallout = U;
    function R(e, r) { const n = !!r?.negate; if (!utils_js_1.PosixClassNames.has(e))
        throw new Error(`Invalid POSIX class "${e}"`); return { type: "CharacterSet", kind: "posix", value: e, negate: n }; }
    exports.createPosixClass = R;
    function _(e, r, n, o) { if (r > n)
        throw new Error("Invalid reversed quantifier range"); return { type: "Quantifier", kind: e, min: r, max: n, body: o }; }
    exports.createQuantifier = _;
    function B(e, r) { return { type: "Regex", body: h(r?.body), flags: e }; }
    exports.createRegex = B;
    function O(e) { return { type: "Subroutine", ref: e }; }
    exports.createSubroutine = O;
    function Q(e, r) { const n = { negate: !1, normalizeUnknownPropertyNames: !1, skipPropertyNameValidation: !1, unicodePropertyMap: null, ...r }; let o = n.unicodePropertyMap?.get(w(e)); if (!o) {
        if (n.normalizeUnknownPropertyNames)
            o = de(e);
        else if (n.unicodePropertyMap && !n.skipPropertyNameValidation)
            throw new Error((0, utils_js_1.r) `Invalid Unicode property "\p{${e}}"`);
    } return { type: "CharacterSet", kind: "property", value: o ?? e, negate: n.negate }; }
    exports.createUnicodeProperty = Q;
    function ie({ flags: e, kind: r, name: n, negate: o, number: i }) { switch (r) {
        case "absence_repeater": return G("repeater");
        case "atomic": return A({ atomic: !0 });
        case "capturing": return P(i, { name: n });
        case "group": return A({ flags: e });
        case "lookahead":
        case "lookbehind": return K({ behind: r === "lookbehind", negate: o });
        default: throw new Error(`Unexpected group kind "${r}"`);
    } }
    function h(e) { if (e === void 0)
        e = [b()];
    else if (!Array.isArray(e) || !e.length || !e.every(r => r.type === "Alternative"))
        throw new Error("Invalid body; expected array of one or more Alternative nodes"); return e; }
    function V(e) { if (e === void 0)
        e = [];
    else if (!Array.isArray(e) || !e.every(r => !!r.type))
        throw new Error("Invalid body; expected array of nodes"); return e; }
    function M(e) { return e.type === "LookaroundAssertion" && e.kind === "lookahead"; }
    function $(e) { return e.type === "LookaroundAssertion" && e.kind === "lookbehind"; }
    function se(e) { return /^[\p{Alpha}\p{Pc}][^)]*$/u.test(e); }
    function de(e) { return e.trim().replace(/[- _]+/g, "_").replace(/[A-Z][a-z]+(?=[A-Z])/g, "$&_").replace(/[A-Za-z]+/g, r => r[0].toUpperCase() + r.slice(1).toLowerCase()); }
    function w(e) { return e.replace(/[- _]+/g, "").toLowerCase(); }
    exports.slug = w;
    function z(e, r) { const n = r; return (0, utils_js_1.throwIfNullish)(e, `Unclosed character class${n?.type === "Character" && n.value === 93 && n.raw === "]" ? ' (started with "]")' : ""}`); }
    function D(e) { return (0, utils_js_1.throwIfNullish)(e, "Unclosed group"); }
  },
  // ../../../../node_modules/.pnpm/oniguruma-parser@0.12.2/node_modules/oniguruma-parser/dist/traverser/traverse.js
  53: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.traverse = void 0;
    const utils_js_1 = load(49);
    function S(a, v, N = null) { function b(e, s) { for (let t = 0; t < e.length; t++) {
        const r = n(e[t], s, t, e);
        t = Math.max(-1, t + r);
    } } function n(e, s = null, t = null, r = null) { let i = 0, c = !1; const d = { node: e, parent: s, key: t, container: r, root: a, remove() { x(r).splice(Math.max(0, l(t) + i), 1), i--, c = !0; }, removeAllNextSiblings() { return x(r).splice(l(t) + 1); }, removeAllPrevSiblings() { const o = l(t) + i; return i -= o, x(r).splice(0, Math.max(0, o)); }, replaceWith(o, m = {}) { const y = !!m.traverse; r ? r[Math.max(0, l(t) + i)] = o : (0, utils_js_1.throwIfNullish)(s, "Can't replace root node")[t] = o, y && n(o, s, t, r), c = !0; }, replaceWithMultiple(o, m = {}) { const y = !!m.traverse; if (x(r).splice(Math.max(0, l(t) + i), 1, ...o), i += o.length - 1, y) {
            let g = 0;
            for (let p = 0; p < o.length; p++)
                g += n(o[p], s, l(t) + p + g, r);
        } c = !0; }, skip() { c = !0; } }, { type: f } = e, u = v["*"], h = v[f], R = typeof u == "function" ? u : u?.enter, P = typeof h == "function" ? h : h?.enter; if (R?.(d, N), P?.(d, N), !c)
        switch (f) {
            case "AbsenceFunction":
            case "Alternative":
            case "CapturingGroup":
            case "CharacterClass":
            case "Group":
            case "LookaroundAssertion":
                b(e.body, e);
                break;
            case "Assertion":
            case "Backreference":
            case "Character":
            case "CharacterSet":
            case "Directive":
            case "Flags":
            case "NamedCallout":
            case "Subroutine": break;
            case "CharacterClassRange":
                n(e.min, e, "min"), n(e.max, e, "max");
                break;
            case "Quantifier":
                n(e.body, e, "body");
                break;
            case "Regex":
                b(e.body, e), n(e.flags, e, "flags");
                break;
            default: throw new Error(`Unexpected node type "${f}"`);
        } return h?.exit?.(d, N), u?.exit?.(d, N), i; } return n(a), a; }
    exports.traverse = S;
    function x(a) { if (!Array.isArray(a))
        throw new Error("Container expected"); return a; }
    function l(a) { if (typeof a != "number")
        throw new Error("Numeric key expected"); return a; }
  },
  // ../../../../node_modules/.pnpm/regex@6.1.0/node_modules/regex/src/utils-internals.js
  54: function (exports, load) {
    "use strict";
    // Separating some utils for improved tree shaking of the `./internals` export
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.spliceStr = exports.noncapturingDelim = exports.incrementIfAtLeast = void 0;
    const noncapturingDelim = String.raw `\(\?(?:[:=!>A-Za-z\-]|<[=!]|\(DEFINE\))`;
    exports.noncapturingDelim = noncapturingDelim;
    /**
    Updates the array in place by incrementing each value greater than or equal to the threshold.
    @param {Array<number>} arr
    @param {number} threshold
    */
    function incrementIfAtLeast(arr, threshold) {
        for (let i = 0; i < arr.length; i++) {
            if (arr[i] >= threshold) {
                arr[i]++;
            }
        }
    }
    exports.incrementIfAtLeast = incrementIfAtLeast;
    /**
    @param {string} str
    @param {number} pos
    @param {string} oldValue
    @param {string} newValue
    @returns {string}
    */
    function spliceStr(str, pos, oldValue, newValue) {
        return str.slice(0, pos) + newValue + str.slice(pos + oldValue.length);
    }
    exports.spliceStr = spliceStr;
  },
  // ../../../../node_modules/.pnpm/regex-utilities@2.3.0/node_modules/regex-utilities/src/index.js
  55: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.getGroupContents = exports.hasUnescaped = exports.execUnescaped = exports.forEachUnescaped = exports.replaceUnescaped = exports.Context = void 0;
    // Constant properties for tracking regex syntax context
    exports.Context = Object.freeze({
        DEFAULT: 'DEFAULT',
        CHAR_CLASS: 'CHAR_CLASS',
    });
    /**
    Replaces all unescaped instances of a regex pattern in the given context, using a replacement
    string or callback.

    Doesn't skip over complete multicharacter tokens (only `\` plus its folowing char) so must be used
    with knowledge of what's safe to do given regex syntax. Assumes UnicodeSets-mode syntax.
    @param {string} expression Search target
    @param {string} needle Search as a regex pattern, with flags `su` applied
    @param {string | (match: RegExpExecArray, details: {
      context: 'DEFAULT' | 'CHAR_CLASS';
      negated: boolean;
    }) => string} replacement
    @param {'DEFAULT' | 'CHAR_CLASS'} [context] All contexts if not specified
    @returns {string} Updated expression
    @example
    const str = '.\\.\\\\.[[\\.].].';
    replaceUnescaped(str, '\\.', '@');
    // → '@\\.\\\\@[[\\.]@]@'
    replaceUnescaped(str, '\\.', '@', Context.DEFAULT);
    // → '@\\.\\\\@[[\\.].]@'
    replaceUnescaped(str, '\\.', '@', Context.CHAR_CLASS);
    // → '.\\.\\\\.[[\\.]@].'
    */
    function replaceUnescaped(expression, needle, replacement, context) {
        const re = new RegExp(String.raw `${needle}|(?<$skip>\[\^?|\\?.)`, 'gsu');
        const negated = [false];
        let numCharClassesOpen = 0;
        let result = '';
        for (const match of expression.matchAll(re)) {
            const { 0: m, groups: { $skip } } = match;
            if (!$skip && (!context || (context === exports.Context.DEFAULT) === !numCharClassesOpen)) {
                if (replacement instanceof Function) {
                    result += replacement(match, {
                        context: numCharClassesOpen ? exports.Context.CHAR_CLASS : exports.Context.DEFAULT,
                        negated: negated[negated.length - 1],
                    });
                }
                else {
                    result += replacement;
                }
                continue;
            }
            if (m[0] === '[') {
                numCharClassesOpen++;
                negated.push(m[1] === '^');
            }
            else if (m === ']' && numCharClassesOpen) {
                numCharClassesOpen--;
                negated.pop();
            }
            result += m;
        }
        return result;
    }
    exports.replaceUnescaped = replaceUnescaped;
    /**
    Runs a callback for each unescaped instance of a regex pattern in the given context.

    Doesn't skip over complete multicharacter tokens (only `\` plus its folowing char) so must be used
    with knowledge of what's safe to do given regex syntax. Assumes UnicodeSets-mode syntax.
    @param {string} expression Search target
    @param {string} needle Search as a regex pattern, with flags `su` applied
    @param {(match: RegExpExecArray, details: {
      context: 'DEFAULT' | 'CHAR_CLASS';
      negated: boolean;
    }) => void} callback
    @param {'DEFAULT' | 'CHAR_CLASS'} [context] All contexts if not specified
    */
    function forEachUnescaped(expression, needle, callback, context) {
        // Do this the easy way
        replaceUnescaped(expression, needle, callback, context);
    }
    exports.forEachUnescaped = forEachUnescaped;
    /**
    Returns a match object for the first unescaped instance of a regex pattern in the given context, or
    `null`.

    Doesn't skip over complete multicharacter tokens (only `\` plus its folowing char) so must be used
    with knowledge of what's safe to do given regex syntax. Assumes UnicodeSets-mode syntax.
    @param {string} expression Search target
    @param {string} needle Search as a regex pattern, with flags `su` applied
    @param {number} [pos] Offset to start the search
    @param {'DEFAULT' | 'CHAR_CLASS'} [context] All contexts if not specified
    @returns {RegExpExecArray | null}
    */
    function execUnescaped(expression, needle, pos = 0, context) {
        // Quick partial test; avoid the loop if not needed
        if (!(new RegExp(needle, 'su').test(expression))) {
            return null;
        }
        const re = new RegExp(`${needle}|(?<$skip>\\\\?.)`, 'gsu');
        re.lastIndex = pos;
        let numCharClassesOpen = 0;
        let match;
        while (match = re.exec(expression)) {
            const { 0: m, groups: { $skip } } = match;
            if (!$skip && (!context || (context === exports.Context.DEFAULT) === !numCharClassesOpen)) {
                return match;
            }
            if (m === '[') {
                numCharClassesOpen++;
            }
            else if (m === ']' && numCharClassesOpen) {
                numCharClassesOpen--;
            }
            // Avoid an infinite loop on zero-length matches
            if (re.lastIndex == match.index) {
                re.lastIndex++;
            }
        }
        return null;
    }
    exports.execUnescaped = execUnescaped;
    /**
    Checks whether an unescaped instance of a regex pattern appears in the given context.

    Doesn't skip over complete multicharacter tokens (only `\` plus its folowing char) so must be used
    with knowledge of what's safe to do given regex syntax. Assumes UnicodeSets-mode syntax.
    @param {string} expression Search target
    @param {string} needle Search as a regex pattern, with flags `su` applied
    @param {'DEFAULT' | 'CHAR_CLASS'} [context] All contexts if not specified
    @returns {boolean} Whether the pattern was found
    */
    function hasUnescaped(expression, needle, context) {
        // Do this the easy way
        return !!execUnescaped(expression, needle, 0, context);
    }
    exports.hasUnescaped = hasUnescaped;
    /**
    Extracts the full contents of a group (subpattern) from the given expression, accounting for
    escaped characters, nested groups, and character classes. The group is identified by the position
    where its contents start (the string index just after the group's opening delimiter). Returns the
    rest of the string if the group is unclosed.

    Assumes UnicodeSets-mode syntax.
    @param {string} expression Search target
    @param {number} contentsStartPos
    @returns {string}
    */
    function getGroupContents(expression, contentsStartPos) {
        const token = /\\?./gsu;
        token.lastIndex = contentsStartPos;
        let contentsEndPos = expression.length;
        let numCharClassesOpen = 0;
        // Starting search within an open group, after the group's opening
        let numGroupsOpen = 1;
        let match;
        while (match = token.exec(expression)) {
            const [m] = match;
            if (m === '[') {
                numCharClassesOpen++;
            }
            else if (!numCharClassesOpen) {
                if (m === '(') {
                    numGroupsOpen++;
                }
                else if (m === ')') {
                    numGroupsOpen--;
                    if (!numGroupsOpen) {
                        contentsEndPos = match.index;
                        break;
                    }
                }
            }
            else if (m === ']') {
                numCharClassesOpen--;
            }
        }
        return expression.slice(contentsStartPos, contentsEndPos);
    }
    exports.getGroupContents = getGroupContents;
  },
  // ../../../../node_modules/.pnpm/regex@6.1.0/node_modules/regex/src/atomic.js
  56: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.possessive = exports.atomic = void 0;
    const utils_internals_js_1 = load(54);
    const regex_utilities_1 = load(55);
    /**
    @import {PluginData, PluginResult} from './regex.js';
    */
    const atomicPluginToken = new RegExp(String.raw `(?<noncapturingStart>${utils_internals_js_1.noncapturingDelim})|(?<capturingStart>\((?:\?<[^>]+>)?)|\\?.`, 'gsu');
    /**
    Apply transformations for atomic groups: `(?>…)`.
    @param {string} expression
    @param {PluginData} [data]
    @returns {Required<PluginResult>}
    */
    function atomic(expression, data) {
        const hiddenCaptures = data?.hiddenCaptures ?? [];
        // Capture transfer is used by <github.com/slevithan/oniguruma-to-es>
        let captureTransfers = data?.captureTransfers ?? new Map();
        if (!/\(\?>/.test(expression)) {
            return {
                pattern: expression,
                captureTransfers,
                hiddenCaptures,
            };
        }
        const aGDelim = '(?>';
        const emulatedAGDelim = '(?:(?=(';
        const captureNumMap = [0];
        const addedHiddenCaptures = [];
        let numCapturesBeforeAG = 0;
        let numAGs = 0;
        let aGPos = NaN;
        let hasProcessedAG;
        do {
            hasProcessedAG = false;
            let numCharClassesOpen = 0;
            let numGroupsOpenInAG = 0;
            let inAG = false;
            let match;
            atomicPluginToken.lastIndex = Number.isNaN(aGPos) ? 0 : aGPos + emulatedAGDelim.length;
            while (match = atomicPluginToken.exec(expression)) {
                const { 0: m, index, groups: { capturingStart, noncapturingStart } } = match;
                if (m === '[') {
                    numCharClassesOpen++;
                }
                else if (!numCharClassesOpen) {
                    if (m === aGDelim && !inAG) {
                        aGPos = index;
                        inAG = true;
                    }
                    else if (inAG && noncapturingStart) {
                        numGroupsOpenInAG++;
                    }
                    else if (capturingStart) {
                        if (inAG) {
                            numGroupsOpenInAG++;
                        }
                        else {
                            numCapturesBeforeAG++;
                            captureNumMap.push(numCapturesBeforeAG + numAGs);
                        }
                    }
                    else if (m === ')' && inAG) {
                        if (!numGroupsOpenInAG) {
                            numAGs++;
                            const addedCaptureNum = numCapturesBeforeAG + numAGs;
                            // Replace `expression` and use `<$$N>` as a temporary wrapper for the backref so it
                            // can avoid backref renumbering afterward. Wrap the whole substitution (including the
                            // lookahead and following backref) in a noncapturing group to handle following
                            // quantifiers and literal digits
                            expression = `${expression.slice(0, aGPos)}${emulatedAGDelim}${expression.slice(aGPos + aGDelim.length, index)}))<$$${addedCaptureNum}>)${expression.slice(index + 1)}`;
                            hasProcessedAG = true;
                            addedHiddenCaptures.push(addedCaptureNum);
                            (0, utils_internals_js_1.incrementIfAtLeast)(hiddenCaptures, addedCaptureNum);
                            if (captureTransfers.size) {
                                const newCaptureTransfers = new Map();
                                captureTransfers.forEach((from, to) => {
                                    newCaptureTransfers.set(to >= addedCaptureNum ? to + 1 : to, from.map(f => f >= addedCaptureNum ? f + 1 : f));
                                });
                                captureTransfers = newCaptureTransfers;
                            }
                            break;
                        }
                        numGroupsOpenInAG--;
                    }
                }
                else if (m === ']') {
                    numCharClassesOpen--;
                }
            }
            // Start over from the beginning of the atomic group's contents, in case the processed group
            // contains additional atomic groups
        } while (hasProcessedAG);
        hiddenCaptures.push(...addedHiddenCaptures);
        // Second pass to adjust numbered backrefs
        expression = (0, regex_utilities_1.replaceUnescaped)(expression, String.raw `\\(?<backrefNum>[1-9]\d*)|<\$\$(?<wrappedBackrefNum>\d+)>`, ({ 0: m, groups: { backrefNum, wrappedBackrefNum } }) => {
            if (backrefNum) {
                const bNum = +backrefNum;
                if (bNum > captureNumMap.length - 1) {
                    throw new Error(`Backref "${m}" greater than number of captures`);
                }
                return `\\${captureNumMap[bNum]}`;
            }
            return `\\${wrappedBackrefNum}`;
        }, regex_utilities_1.Context.DEFAULT);
        return {
            pattern: expression,
            captureTransfers,
            hiddenCaptures,
        };
    }
    exports.atomic = atomic;
    const baseQuantifier = String.raw `(?:[?*+]|\{\d+(?:,\d*)?\})`;
    // Complete tokenizer for base syntax; doesn't (need to) know about character-class-only syntax
    const possessivePluginToken = new RegExp(String.raw `
    \\(?: \d+
      | c[A-Za-z]
      | [gk]<[^>]+>
      | [pPu]\{[^\}]+\}
      | u[A-Fa-f\d]{4}
      | x[A-Fa-f\d]{2}
      )
    | \((?: \? (?: [:=!>]
      | <(?:[=!]|[^>]+>)
      | [A-Za-z\-]+:
      | \(DEFINE\)
      ))?
    | (?<qBase>${baseQuantifier})(?<qMod>[?+]?)(?<invalidQ>[?*+\{]?)
    | \\?.
    `.replace(/\s+/g, ''), 'gsu');
    /**
    Transform posessive quantifiers into atomic groups. The posessessive quantifiers are:
    `?+`, `*+`, `++`, `{N}+`, `{N,}+`, `{N,N}+`.
    This follows Java, PCRE, Perl, and Python.
    Possessive quantifiers in Oniguruma and Onigmo are only: `?+`, `*+`, `++`.
    @param {string} expression
    @returns {PluginResult}
    */
    function possessive(expression) {
        if (!(new RegExp(`${baseQuantifier}\\+`).test(expression))) {
            return {
                pattern: expression,
            };
        }
        const openGroupIndices = [];
        let lastGroupIndex = null;
        let lastCharClassIndex = null;
        let lastToken = '';
        let numCharClassesOpen = 0;
        let match;
        possessivePluginToken.lastIndex = 0;
        while (match = possessivePluginToken.exec(expression)) {
            const { 0: m, index, groups: { qBase, qMod, invalidQ } } = match;
            if (m === '[') {
                if (!numCharClassesOpen) {
                    lastCharClassIndex = index;
                }
                numCharClassesOpen++;
            }
            else if (m === ']') {
                if (numCharClassesOpen) {
                    numCharClassesOpen--;
                    // Unmatched `]`
                }
                else {
                    lastCharClassIndex = null;
                }
            }
            else if (!numCharClassesOpen) {
                if (qMod === '+' && lastToken && !lastToken.startsWith('(')) {
                    // Invalid following quantifier would become valid via the wrapping group
                    if (invalidQ) {
                        throw new Error(`Invalid quantifier "${m}"`);
                    }
                    let charsAdded = -1; // -1 for removed trailing `+`
                    // Possessivizing fixed repetition quantifiers like `{2}` does't change their behavior, so
                    // avoid doing so (convert them to greedy)
                    if (/^\{\d+\}$/.test(qBase)) {
                        expression = (0, utils_internals_js_1.spliceStr)(expression, index + qBase.length, qMod, '');
                    }
                    else {
                        if (lastToken === ')' || lastToken === ']') {
                            const nodeIndex = lastToken === ')' ? lastGroupIndex : lastCharClassIndex;
                            // Unmatched `)` would break out of the wrapping group and mess with handling.
                            // Unmatched `]` wouldn't be a problem, but it's unnecessary to have dedicated support
                            // for unescaped `]++` since this won't work with flag u or v anyway
                            if (nodeIndex === null) {
                                throw new Error(`Invalid unmatched "${lastToken}"`);
                            }
                            expression = `${expression.slice(0, nodeIndex)}(?>${expression.slice(nodeIndex, index)}${qBase})${expression.slice(index + m.length)}`;
                        }
                        else {
                            expression = `${expression.slice(0, index - lastToken.length)}(?>${lastToken}${qBase})${expression.slice(index + m.length)}`;
                        }
                        charsAdded += 4; // `(?>)`
                    }
                    possessivePluginToken.lastIndex += charsAdded;
                }
                else if (m[0] === '(') {
                    openGroupIndices.push(index);
                }
                else if (m === ')') {
                    lastGroupIndex = openGroupIndices.length ? openGroupIndices.pop() : null;
                }
            }
            lastToken = m;
        }
        return {
            pattern: expression,
        };
    }
    exports.possessive = possessive;
  },
  // ../../../../node_modules/.pnpm/regex-recursion@6.0.2/node_modules/regex-recursion/src/index.js
  57: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.recursion = void 0;
    const regex_utilities_1 = load(55);
    const r = String.raw;
    const gRToken = r `\\g<(?<gRNameOrNum>[^>&]+)&R=(?<gRDepth>[^>]+)>`;
    const recursiveToken = r `\(\?R=(?<rDepth>[^\)]+)\)|${gRToken}`;
    const namedCaptureDelim = r `\(\?<(?![=!])(?<captureName>[^>]+)>`;
    const captureDelim = r `${namedCaptureDelim}|(?<unnamed>\()(?!\?)`;
    const token = new RegExp(r `${namedCaptureDelim}|${recursiveToken}|\(\?|\\?.`, 'gsu');
    const overlappingRecursionMsg = 'Cannot use multiple overlapping recursions';
    /**
    @param {string} pattern
    @param {{
      flags?: string;
      captureTransfers?: Map<number, Array<number>>;
      hiddenCaptures?: Array<number>;
      mode?: 'plugin' | 'external';
    }} [data]
    @returns {{
      pattern: string;
      captureTransfers: Map<number, Array<number>>;
      hiddenCaptures: Array<number>;
    }}
    */
    function recursion(pattern, data) {
        const { hiddenCaptures, mode } = {
            hiddenCaptures: [],
            mode: 'plugin',
            ...data,
        };
        // Capture transfer is used by <github.com/slevithan/oniguruma-to-es>
        let captureTransfers = data?.captureTransfers ?? new Map();
        // Keep the initial fail-check (which avoids unneeded processing) as fast as possible by testing
        // without the accuracy improvement of using `hasUnescaped` with `Context.DEFAULT`
        if (!(new RegExp(recursiveToken, 'su').test(pattern))) {
            return {
                pattern,
                captureTransfers,
                hiddenCaptures,
            };
        }
        if (mode === 'plugin' && (0, regex_utilities_1.hasUnescaped)(pattern, r `\(\?\(DEFINE\)`, regex_utilities_1.Context.DEFAULT)) {
            throw new Error('DEFINE groups cannot be used with recursion');
        }
        const addedHiddenCaptures = [];
        const hasNumberedBackref = (0, regex_utilities_1.hasUnescaped)(pattern, r `\\[1-9]`, regex_utilities_1.Context.DEFAULT);
        const groupContentsStartPos = new Map();
        const openGroups = [];
        let hasRecursed = false;
        let numCharClassesOpen = 0;
        let numCapturesPassed = 0;
        let match;
        token.lastIndex = 0;
        while ((match = token.exec(pattern))) {
            const { 0: m, groups: { captureName, rDepth, gRNameOrNum, gRDepth } } = match;
            if (m === '[') {
                numCharClassesOpen++;
            }
            else if (!numCharClassesOpen) {
                // `(?R=N)`
                if (rDepth) {
                    assertMaxInBounds(rDepth);
                    if (hasRecursed) {
                        throw new Error(overlappingRecursionMsg);
                    }
                    if (hasNumberedBackref) {
                        // Could add support for numbered backrefs with extra effort, but it's probably not worth
                        // it. To trigger this error, the regex must include recursion and one of the following:
                        // - An interpolated regex that contains a numbered backref (since other numbered
                        //   backrefs are prevented by implicit flag n).
                        // - A numbered backref, when flag n is explicitly disabled.
                        // Note that Regex+'s extended syntax (atomic groups and sometimes subroutines) can also
                        // add numbered backrefs, but those work fine because external plugins like this one run
                        // *before* the transformation of built-in syntax extensions
                        throw new Error(
                        // When used in `external` mode by transpilers other than Regex+, backrefs might have
                        // gone through conversion from named to numbered, so avoid a misleading error
                        `${mode === 'external' ? 'Backrefs' : 'Numbered backrefs'} cannot be used with global recursion`);
                    }
                    const left = pattern.slice(0, match.index);
                    const right = pattern.slice(token.lastIndex);
                    if ((0, regex_utilities_1.hasUnescaped)(right, recursiveToken, regex_utilities_1.Context.DEFAULT)) {
                        throw new Error(overlappingRecursionMsg);
                    }
                    const reps = +rDepth - 1;
                    pattern = makeRecursive(left, right, reps, false, hiddenCaptures, addedHiddenCaptures, numCapturesPassed);
                    captureTransfers = mapCaptureTransfers(captureTransfers, left, reps, addedHiddenCaptures.length, 0, numCapturesPassed);
                    // No need to parse further
                    break;
                    // `\g<name&R=N>`, `\g<number&R=N>`
                }
                else if (gRNameOrNum) {
                    assertMaxInBounds(gRDepth);
                    let isWithinReffedGroup = false;
                    for (const g of openGroups) {
                        if (g.name === gRNameOrNum || g.num === +gRNameOrNum) {
                            isWithinReffedGroup = true;
                            if (g.hasRecursedWithin) {
                                throw new Error(overlappingRecursionMsg);
                            }
                            break;
                        }
                    }
                    if (!isWithinReffedGroup) {
                        throw new Error(r `Recursive \g cannot be used outside the referenced group "${mode === 'external' ? gRNameOrNum : r `\g<${gRNameOrNum}&R=${gRDepth}>`}"`);
                    }
                    const startPos = groupContentsStartPos.get(gRNameOrNum);
                    const groupContents = (0, regex_utilities_1.getGroupContents)(pattern, startPos);
                    if (hasNumberedBackref &&
                        (0, regex_utilities_1.hasUnescaped)(groupContents, r `${namedCaptureDelim}|\((?!\?)`, regex_utilities_1.Context.DEFAULT)) {
                        throw new Error(
                        // When used in `external` mode by transpilers other than Regex+, backrefs might have
                        // gone through conversion from named to numbered, so avoid a misleading error
                        `${mode === 'external' ? 'Backrefs' : 'Numbered backrefs'} cannot be used with recursion of capturing groups`);
                    }
                    const groupContentsLeft = pattern.slice(startPos, match.index);
                    const groupContentsRight = groupContents.slice(groupContentsLeft.length + m.length);
                    const numAddedHiddenCapturesPreExpansion = addedHiddenCaptures.length;
                    const reps = +gRDepth - 1;
                    const expansion = makeRecursive(groupContentsLeft, groupContentsRight, reps, true, hiddenCaptures, addedHiddenCaptures, numCapturesPassed);
                    captureTransfers = mapCaptureTransfers(captureTransfers, groupContentsLeft, reps, addedHiddenCaptures.length - numAddedHiddenCapturesPreExpansion, numAddedHiddenCapturesPreExpansion, numCapturesPassed);
                    const pre = pattern.slice(0, startPos);
                    const post = pattern.slice(startPos + groupContents.length);
                    // Modify the string we're looping over
                    pattern = `${pre}${expansion}${post}`;
                    // Step forward for the next loop iteration
                    token.lastIndex += expansion.length - m.length - groupContentsLeft.length - groupContentsRight.length;
                    openGroups.forEach(g => g.hasRecursedWithin = true);
                    hasRecursed = true;
                }
                else if (captureName) {
                    numCapturesPassed++;
                    groupContentsStartPos.set(String(numCapturesPassed), token.lastIndex);
                    groupContentsStartPos.set(captureName, token.lastIndex);
                    openGroups.push({
                        num: numCapturesPassed,
                        name: captureName,
                    });
                }
                else if (m[0] === '(') {
                    const isUnnamedCapture = m === '(';
                    if (isUnnamedCapture) {
                        numCapturesPassed++;
                        groupContentsStartPos.set(String(numCapturesPassed), token.lastIndex);
                    }
                    openGroups.push(isUnnamedCapture ? { num: numCapturesPassed } : {});
                }
                else if (m === ')') {
                    openGroups.pop();
                }
            }
            else if (m === ']') {
                numCharClassesOpen--;
            }
        }
        hiddenCaptures.push(...addedHiddenCaptures);
        return {
            pattern,
            captureTransfers,
            hiddenCaptures,
        };
    }
    exports.recursion = recursion;
    /**
    @param {string} max
    */
    function assertMaxInBounds(max) {
        const errMsg = `Max depth must be integer between 2 and 100; used ${max}`;
        if (!/^[1-9]\d*$/.test(max)) {
            throw new Error(errMsg);
        }
        max = +max;
        if (max < 2 || max > 100) {
            throw new Error(errMsg);
        }
    }
    /**
    @param {string} left
    @param {string} right
    @param {number} reps
    @param {boolean} isSubpattern
    @param {Array<number>} hiddenCaptures
    @param {Array<number>} addedHiddenCaptures
    @param {number} numCapturesPassed
    @returns {string}
    */
    function makeRecursive(left, right, reps, isSubpattern, hiddenCaptures, addedHiddenCaptures, numCapturesPassed) {
        const namesInRecursed = new Set();
        // Can skip this work if not needed
        if (isSubpattern) {
            (0, regex_utilities_1.forEachUnescaped)(left + right, namedCaptureDelim, ({ groups: { captureName } }) => {
                namesInRecursed.add(captureName);
            }, regex_utilities_1.Context.DEFAULT);
        }
        const rest = [
            reps,
            isSubpattern ? namesInRecursed : null,
            hiddenCaptures,
            addedHiddenCaptures,
            numCapturesPassed,
        ];
        // Depth 2: 'left(?:left(?:)right)right'
        // Depth 3: 'left(?:left(?:left(?:)right)right)right'
        // Empty group in the middle separates tokens and absorbs a following quantifier if present
        return `${left}${repeatWithDepth(`(?:${left}`, 'forward', ...rest)}(?:)${repeatWithDepth(`${right})`, 'backward', ...rest)}${right}`;
    }
    /**
    @param {string} pattern
    @param {'forward' | 'backward'} direction
    @param {number} reps
    @param {Set<string> | null} namesInRecursed
    @param {Array<number>} hiddenCaptures
    @param {Array<number>} addedHiddenCaptures
    @param {number} numCapturesPassed
    @returns {string}
    */
    function repeatWithDepth(pattern, direction, reps, namesInRecursed, hiddenCaptures, addedHiddenCaptures, numCapturesPassed) {
        const startNum = 2;
        const getDepthNum = i => direction === 'forward' ? (i + startNum) : (reps - i + startNum - 1);
        let result = '';
        for (let i = 0; i < reps; i++) {
            const depthNum = getDepthNum(i);
            result += (0, regex_utilities_1.replaceUnescaped)(pattern, r `${captureDelim}|\\k<(?<backref>[^>]+)>`, ({ 0: m, groups: { captureName, unnamed, backref } }) => {
                if (backref && namesInRecursed && !namesInRecursed.has(backref)) {
                    // Don't alter backrefs to groups outside the recursed subpattern
                    return m;
                }
                const suffix = `_$${depthNum}`;
                if (unnamed || captureName) {
                    const addedCaptureNum = numCapturesPassed + addedHiddenCaptures.length + 1;
                    addedHiddenCaptures.push(addedCaptureNum);
                    incrementIfAtLeast(hiddenCaptures, addedCaptureNum);
                    return unnamed ? m : `(?<${captureName}${suffix}>`;
                }
                return r `\k<${backref}${suffix}>`;
            }, regex_utilities_1.Context.DEFAULT);
        }
        return result;
    }
    /**
    Updates the array in place by incrementing each value greater than or equal to the threshold.
    @param {Array<number>} arr
    @param {number} threshold
    */
    function incrementIfAtLeast(arr, threshold) {
        for (let i = 0; i < arr.length; i++) {
            if (arr[i] >= threshold) {
                arr[i]++;
            }
        }
    }
    /**
    @param {Map<number, Array<number>>} captureTransfers
    @param {string} left
    @param {number} reps
    @param {number} numCapturesAddedInExpansion
    @param {number} numAddedHiddenCapturesPreExpansion
    @param {number} numCapturesPassed
    @returns {Map<number, Array<number>>}
    */
    function mapCaptureTransfers(captureTransfers, left, reps, numCapturesAddedInExpansion, numAddedHiddenCapturesPreExpansion, numCapturesPassed) {
        if (captureTransfers.size && numCapturesAddedInExpansion) {
            let numCapturesInLeft = 0;
            (0, regex_utilities_1.forEachUnescaped)(left, captureDelim, () => numCapturesInLeft++, regex_utilities_1.Context.DEFAULT);
            // Is 0 for global recursion
            const recursionDelimCaptureNum = numCapturesPassed - numCapturesInLeft + numAddedHiddenCapturesPreExpansion;
            const newCaptureTransfers = new Map();
            captureTransfers.forEach((from, to) => {
                const numCapturesInRight = (numCapturesAddedInExpansion - (numCapturesInLeft * reps)) / reps;
                const numCapturesAddedInLeft = numCapturesInLeft * reps;
                const newTo = to > (recursionDelimCaptureNum + numCapturesInLeft) ? to + numCapturesAddedInExpansion : to;
                const newFrom = [];
                for (const f of from) {
                    // Before the recursed subpattern
                    if (f <= recursionDelimCaptureNum) {
                        newFrom.push(f);
                        // After the recursed subpattern
                    }
                    else if (f > (recursionDelimCaptureNum + numCapturesInLeft + numCapturesInRight)) {
                        newFrom.push(f + numCapturesAddedInExpansion);
                        // Within the recursed subpattern, on the left of the recursion token
                    }
                    else if (f <= (recursionDelimCaptureNum + numCapturesInLeft)) {
                        for (let i = 0; i <= reps; i++) {
                            newFrom.push(f + (numCapturesInLeft * i));
                        }
                        // Within the recursed subpattern, on the right of the recursion token
                    }
                    else {
                        for (let i = 0; i <= reps; i++) {
                            newFrom.push(f + numCapturesAddedInLeft + (numCapturesInRight * i));
                        }
                    }
                }
                newCaptureTransfers.set(newTo, newFrom);
            });
            return newCaptureTransfers;
        }
        return captureTransfers;
    }
  },
  // ../../../../node_modules/.pnpm/oniguruma-to-es@4.3.6/node_modules/oniguruma-to-es/dist/esm/index.js
  58: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.toRegExpDetails = exports.toRegExp = exports.EmulatedRegExp = void 0;
    // src/utils.js
    var cp = String.fromCodePoint;
    var r = String.raw;
    var envFlags = {};
    var globalRegExp = globalThis.RegExp;
    envFlags.flagGroups = (() => {
        try {
            new globalRegExp("(?i:)");
        }
        catch {
            return false;
        }
        return true;
    })();
    envFlags.unicodeSets = (() => {
        try {
            new globalRegExp("[[]]", "v");
        }
        catch {
            return false;
        }
        return true;
    })();
    envFlags.bugFlagVLiteralHyphenIsRange = envFlags.unicodeSets ? (() => {
        try {
            new globalRegExp(r `[\d\-a]`, "v");
        }
        catch {
            return true;
        }
        return false;
    })() : false;
    envFlags.bugNestedClassIgnoresNegation = envFlags.unicodeSets && new globalRegExp("[[^a]]", "v").test("a");
    function getNewCurrentFlags(current, { enable, disable }) {
        return {
            dotAll: !disable?.dotAll && !!(enable?.dotAll || current.dotAll),
            ignoreCase: !disable?.ignoreCase && !!(enable?.ignoreCase || current.ignoreCase)
        };
    }
    function getOrInsert(map, key, defaultValue) {
        if (!map.has(key)) {
            map.set(key, defaultValue);
        }
        return map.get(key);
    }
    function isMinTarget(target, min) {
        return EsVersion[target] >= EsVersion[min];
    }
    function throwIfNullish(value, msg) {
        if (value == null) {
            throw new Error(msg ?? "Value expected");
        }
        return value;
    }
    // src/options.js
    var EsVersion = {
        ES2025: 2025,
        ES2024: 2024,
        ES2018: 2018
    };
    var Target = (
    /** @type {const} */
    {
        auto: "auto",
        ES2025: "ES2025",
        ES2024: "ES2024",
        ES2018: "ES2018"
    });
    function getOptions(options = {}) {
        if ({}.toString.call(options) !== "[object Object]") {
            throw new Error("Unexpected options");
        }
        if (options.target !== void 0 && !Target[options.target]) {
            throw new Error(`Unexpected target "${options.target}"`);
        }
        const opts = {
            // Sets the level of emulation rigor/strictness.
            accuracy: "default",
            // Disables advanced emulation that relies on returning a `RegExp` subclass, resulting in
            // certain patterns not being emulatable.
            avoidSubclass: false,
            // Oniguruma flags; a string with `i`, `m`, `x`, `D`, `S`, `W`, `y{g}` in any order (all
            // optional). Oniguruma's `m` is equivalent to JavaScript's `s` (`dotAll`).
            flags: "",
            // Include JavaScript flag `g` (`global`) in the result.
            global: false,
            // Include JavaScript flag `d` (`hasIndices`) in the result.
            hasIndices: false,
            // Delay regex construction until first use if the transpiled pattern is at least this length.
            lazyCompileLength: Infinity,
            // JavaScript version used for generated regexes. Using `auto` detects the best value based on
            // your environment. Later targets allow faster processing, simpler generated source, and
            // support for additional features.
            target: "auto",
            // Disables minifications that simplify the pattern without changing the meaning.
            verbose: false,
            ...options,
            // Advanced options that override standard behavior, error checking, and flags when enabled.
            rules: {
                // Useful with TextMate grammars that merge backreferences across patterns.
                allowOrphanBackrefs: false,
                // Use ASCII `\b` and `\B`, which increases search performance of generated regexes.
                asciiWordBoundaries: false,
                // Allow unnamed captures and numbered calls (backreferences and subroutines) when using
                // named capture. This is Oniguruma option `ONIG_OPTION_CAPTURE_GROUP`; on by default in
                // `vscode-oniguruma`.
                captureGroup: false,
                // Change the recursion depth limit from Oniguruma's `20` to an integer `2`–`20`.
                recursionLimit: 20,
                // `^` as `\A`; `$` as`\Z`. Improves search performance of generated regexes without changing
                // the meaning if searching line by line. This is Oniguruma option `ONIG_OPTION_SINGLELINE`.
                singleline: false,
                ...options.rules
            }
        };
        if (opts.target === "auto") {
            opts.target = envFlags.flagGroups ? "ES2025" : envFlags.unicodeSets ? "ES2024" : "ES2018";
        }
        return opts;
    }
    // src/unicode.js
    const parser_1 = load(52);
    var asciiSpaceChar = "[	-\r ]";
    var CharsWithoutIgnoreCaseExpansion = /* @__PURE__ */ new Set([
        cp(304),
        // İ
        cp(305)
        // ı
    ]);
    var defaultWordChar = r `[\p{L}\p{M}\p{N}\p{Pc}]`;
    function getIgnoreCaseMatchChars(char) {
        if (CharsWithoutIgnoreCaseExpansion.has(char)) {
            return [char];
        }
        const set = /* @__PURE__ */ new Set();
        const lower = char.toLowerCase();
        const upper = lower.toUpperCase();
        const title = LowerToTitleCaseMap.get(lower);
        const altLower = LowerToAlternativeLowerCaseMap.get(lower);
        const altUpper = LowerToAlternativeUpperCaseMap.get(lower);
        if ([...upper].length === 1) {
            set.add(upper);
        }
        altUpper && set.add(altUpper);
        title && set.add(title);
        set.add(lower);
        altLower && set.add(altLower);
        return [...set];
    }
    var JsUnicodePropertyMap = /* @__PURE__ */ new Map(`C Other
    Cc Control cntrl
    Cf Format
    Cn Unassigned
    Co Private_Use
    Cs Surrogate
    L Letter
    LC Cased_Letter
    Ll Lowercase_Letter
    Lm Modifier_Letter
    Lo Other_Letter
    Lt Titlecase_Letter
    Lu Uppercase_Letter
    M Mark Combining_Mark
    Mc Spacing_Mark
    Me Enclosing_Mark
    Mn Nonspacing_Mark
    N Number
    Nd Decimal_Number digit
    Nl Letter_Number
    No Other_Number
    P Punctuation punct
    Pc Connector_Punctuation
    Pd Dash_Punctuation
    Pe Close_Punctuation
    Pf Final_Punctuation
    Pi Initial_Punctuation
    Po Other_Punctuation
    Ps Open_Punctuation
    S Symbol
    Sc Currency_Symbol
    Sk Modifier_Symbol
    Sm Math_Symbol
    So Other_Symbol
    Z Separator
    Zl Line_Separator
    Zp Paragraph_Separator
    Zs Space_Separator
    ASCII
    ASCII_Hex_Digit AHex
    Alphabetic Alpha
    Any
    Assigned
    Bidi_Control Bidi_C
    Bidi_Mirrored Bidi_M
    Case_Ignorable CI
    Cased
    Changes_When_Casefolded CWCF
    Changes_When_Casemapped CWCM
    Changes_When_Lowercased CWL
    Changes_When_NFKC_Casefolded CWKCF
    Changes_When_Titlecased CWT
    Changes_When_Uppercased CWU
    Dash
    Default_Ignorable_Code_Point DI
    Deprecated Dep
    Diacritic Dia
    Emoji
    Emoji_Component EComp
    Emoji_Modifier EMod
    Emoji_Modifier_Base EBase
    Emoji_Presentation EPres
    Extended_Pictographic ExtPict
    Extender Ext
    Grapheme_Base Gr_Base
    Grapheme_Extend Gr_Ext
    Hex_Digit Hex
    IDS_Binary_Operator IDSB
    IDS_Trinary_Operator IDST
    ID_Continue IDC
    ID_Start IDS
    Ideographic Ideo
    Join_Control Join_C
    Logical_Order_Exception LOE
    Lowercase Lower
    Math
    Noncharacter_Code_Point NChar
    Pattern_Syntax Pat_Syn
    Pattern_White_Space Pat_WS
    Quotation_Mark QMark
    Radical
    Regional_Indicator RI
    Sentence_Terminal STerm
    Soft_Dotted SD
    Terminal_Punctuation Term
    Unified_Ideograph UIdeo
    Uppercase Upper
    Variation_Selector VS
    White_Space space
    XID_Continue XIDC
    XID_Start XIDS`.split(/\s/).map((p) => [(0, parser_1.slug)(p), p]));
    var LowerToAlternativeLowerCaseMap = /* @__PURE__ */ new Map([
        ["s", cp(383)],
        // s, ſ
        [cp(383), "s"]
        // ſ, s
    ]);
    var LowerToAlternativeUpperCaseMap = /* @__PURE__ */ new Map([
        [cp(223), cp(7838)],
        // ß, ẞ
        [cp(107), cp(8490)],
        // k, K (Kelvin)
        [cp(229), cp(8491)],
        // å, Å (Angstrom)
        [cp(969), cp(8486)]
        // ω, Ω (Ohm)
    ]);
    var LowerToTitleCaseMap = new Map([
        titleEntry(453),
        titleEntry(456),
        titleEntry(459),
        titleEntry(498),
        ...titleRange(8072, 8079),
        ...titleRange(8088, 8095),
        ...titleRange(8104, 8111),
        titleEntry(8124),
        titleEntry(8140),
        titleEntry(8188)
    ]);
    var PosixClassMap = /* @__PURE__ */ new Map([
        ["alnum", r `[\p{Alpha}\p{Nd}]`],
        ["alpha", r `\p{Alpha}`],
        ["ascii", r `\p{ASCII}`],
        ["blank", r `[\p{Zs}\t]`],
        ["cntrl", r `\p{Cc}`],
        ["digit", r `\p{Nd}`],
        ["graph", r `[\P{space}&&\P{Cc}&&\P{Cn}&&\P{Cs}]`],
        ["lower", r `\p{Lower}`],
        ["print", r `[[\P{space}&&\P{Cc}&&\P{Cn}&&\P{Cs}]\p{Zs}]`],
        ["punct", r `[\p{P}\p{S}]`],
        // Updated value from Onig 6.9.9; changed from Unicode `\p{punct}`
        ["space", r `\p{space}`],
        ["upper", r `\p{Upper}`],
        ["word", r `[\p{Alpha}\p{M}\p{Nd}\p{Pc}]`],
        ["xdigit", r `\p{AHex}`]
    ]);
    function range(start, end) {
        const range2 = [];
        for (let i = start; i <= end; i++) {
            range2.push(i);
        }
        return range2;
    }
    function titleEntry(codePoint) {
        const char = cp(codePoint);
        return [char.toLowerCase(), char];
    }
    function titleRange(start, end) {
        return range(start, end).map((codePoint) => titleEntry(codePoint));
    }
    var UnicodePropertiesWithSpecificCase = /* @__PURE__ */ new Set([
        "Lower",
        "Lowercase",
        "Upper",
        "Uppercase",
        "Ll",
        "Lowercase_Letter",
        "Lt",
        "Titlecase_Letter",
        "Lu",
        "Uppercase_Letter"
        // The `Changes_When_*` properties (and their aliases) could be included, but they're very rare.
        // Some other properties include a handful of chars with specific cases only, but these chars are
        // generally extreme edge cases and using such properties case insensitively generally produces
        // undesired behavior anyway
    ]);
    // src/transform.js
    const parser_2 = load(52);
    const traverser_1 = load(53);
    function transform(ast, options) {
        const opts = {
            // A couple edge cases exist where options `accuracy` and `bestEffortTarget` are used:
            // - `CharacterSet` kind `text_segment` (`\X`): An exact representation would require heavy
            //   Unicode data; a best-effort approximation requires knowing the target.
            // - `CharacterSet` kind `posix` with values `graph` and `print`: Their complex Unicode
            //   representations would be hard to change to ASCII versions after the fact in the generator
            //   based on `target`/`accuracy`, so produce the appropriate structure here.
            accuracy: "default",
            asciiWordBoundaries: false,
            avoidSubclass: false,
            bestEffortTarget: "ES2025",
            ...options
        };
        addParentProperties(ast);
        const firstPassState = {
            accuracy: opts.accuracy,
            asciiWordBoundaries: opts.asciiWordBoundaries,
            avoidSubclass: opts.avoidSubclass,
            flagDirectivesByAlt: /* @__PURE__ */ new Map(),
            jsGroupNameMap: /* @__PURE__ */ new Map(),
            minTargetEs2024: isMinTarget(opts.bestEffortTarget, "ES2024"),
            passedLookbehind: false,
            strategy: null,
            // Subroutines can appear before the groups they ref, so collect reffed nodes for a second pass
            subroutineRefMap: /* @__PURE__ */ new Map(),
            supportedGNodes: /* @__PURE__ */ new Set(),
            digitIsAscii: ast.flags.digitIsAscii,
            spaceIsAscii: ast.flags.spaceIsAscii,
            wordIsAscii: ast.flags.wordIsAscii
        };
        (0, traverser_1.traverse)(ast, FirstPassVisitor, firstPassState);
        const globalFlags = {
            dotAll: ast.flags.dotAll,
            ignoreCase: ast.flags.ignoreCase
        };
        const secondPassState = {
            currentFlags: globalFlags,
            prevFlags: null,
            globalFlags,
            groupOriginByCopy: /* @__PURE__ */ new Map(),
            groupsByName: /* @__PURE__ */ new Map(),
            multiplexCapturesToLeftByRef: /* @__PURE__ */ new Map(),
            openRefs: /* @__PURE__ */ new Map(),
            reffedNodesByReferencer: /* @__PURE__ */ new Map(),
            subroutineRefMap: firstPassState.subroutineRefMap
        };
        (0, traverser_1.traverse)(ast, SecondPassVisitor, secondPassState);
        const thirdPassState = {
            groupsByName: secondPassState.groupsByName,
            highestOrphanBackref: 0,
            numCapturesToLeft: 0,
            reffedNodesByReferencer: secondPassState.reffedNodesByReferencer
        };
        (0, traverser_1.traverse)(ast, ThirdPassVisitor, thirdPassState);
        ast._originMap = secondPassState.groupOriginByCopy;
        ast._strategy = firstPassState.strategy;
        return ast;
    }
    var FirstPassVisitor = {
        AbsenceFunction({ node, parent, replaceWith }) {
            const { body, kind } = node;
            if (kind === "repeater") {
                const innerGroup = (0, parser_2.createGroup)();
                innerGroup.body[0].body.push(
                // Insert own alts as `body`
                (0, parser_2.createLookaroundAssertion)({ negate: true, body }), (0, parser_2.createUnicodeProperty)("Any"));
                const outerGroup = (0, parser_2.createGroup)();
                outerGroup.body[0].body.push((0, parser_2.createQuantifier)("greedy", 0, Infinity, innerGroup));
                replaceWith(setParentDeep(outerGroup, parent), { traverse: true });
            }
            else {
                throw new Error(`Unsupported absence function "(?~|"`);
            }
        },
        Alternative: {
            enter({ node, parent, key }, { flagDirectivesByAlt }) {
                const flagDirectives = node.body.filter((el) => el.kind === "flags");
                for (let i = key + 1; i < parent.body.length; i++) {
                    const forwardSiblingAlt = parent.body[i];
                    getOrInsert(flagDirectivesByAlt, forwardSiblingAlt, []).push(...flagDirectives);
                }
            },
            exit({ node }, { flagDirectivesByAlt }) {
                if (flagDirectivesByAlt.get(node)?.length) {
                    const flags = getCombinedFlagModsFromFlagNodes(flagDirectivesByAlt.get(node));
                    if (flags) {
                        const flagGroup = (0, parser_2.createGroup)({ flags });
                        flagGroup.body[0].body = node.body;
                        node.body = [setParentDeep(flagGroup, node)];
                    }
                }
            }
        },
        Assertion({ node, parent, key, container, root, remove, replaceWith }, state) {
            const { kind, negate } = node;
            const { asciiWordBoundaries, avoidSubclass, supportedGNodes, wordIsAscii } = state;
            if (kind === "text_segment_boundary") {
                throw new Error(`Unsupported text segment boundary "\\${negate ? "Y" : "y"}"`);
            }
            else if (kind === "line_end") {
                replaceWith(setParentDeep((0, parser_2.createLookaroundAssertion)({ body: [
                        (0, parser_2.createAlternative)({ body: [(0, parser_2.createAssertion)("string_end")] }),
                        (0, parser_2.createAlternative)({ body: [(0, parser_2.createCharacter)(10)] })
                        // `\n`
                    ] }), parent));
            }
            else if (kind === "line_start") {
                replaceWith(setParentDeep(parseFragment(r `(?<=\A|\n(?!\z))`, { skipLookbehindValidation: true }), parent));
            }
            else if (kind === "search_start") {
                if (supportedGNodes.has(node)) {
                    root.flags.sticky = true;
                    remove();
                }
                else {
                    const prev = container[key - 1];
                    if (prev && isAlwaysNonZeroLength(prev)) {
                        replaceWith(setParentDeep((0, parser_2.createLookaroundAssertion)({ negate: true }), parent));
                    }
                    else if (avoidSubclass) {
                        throw new Error(r `Uses "\G" in a way that requires a subclass`);
                    }
                    else {
                        replaceWith(setParent((0, parser_2.createAssertion)("string_start"), parent));
                        state.strategy = "clip_search";
                    }
                }
            }
            else if (kind === "string_end" || kind === "string_start") {
            }
            else if (kind === "string_end_newline") {
                replaceWith(setParentDeep(parseFragment(r `(?=\n?\z)`), parent));
            }
            else if (kind === "word_boundary") {
                if (!wordIsAscii && !asciiWordBoundaries) {
                    const b = `(?:(?<=${defaultWordChar})(?!${defaultWordChar})|(?<!${defaultWordChar})(?=${defaultWordChar}))`;
                    const B = `(?:(?<=${defaultWordChar})(?=${defaultWordChar})|(?<!${defaultWordChar})(?!${defaultWordChar}))`;
                    replaceWith(setParentDeep(parseFragment(negate ? B : b), parent));
                }
            }
            else {
                throw new Error(`Unexpected assertion kind "${kind}"`);
            }
        },
        Backreference({ node }, { jsGroupNameMap }) {
            let { ref } = node;
            if (typeof ref === "string" && !isValidJsGroupName(ref)) {
                ref = getAndStoreJsGroupName(ref, jsGroupNameMap);
                node.ref = ref;
            }
        },
        CapturingGroup({ node }, { jsGroupNameMap, subroutineRefMap }) {
            let { name } = node;
            if (name && !isValidJsGroupName(name)) {
                name = getAndStoreJsGroupName(name, jsGroupNameMap);
                node.name = name;
            }
            subroutineRefMap.set(node.number, node);
            if (name) {
                subroutineRefMap.set(name, node);
            }
        },
        CharacterClassRange({ node, parent, replaceWith }) {
            if (parent.kind === "intersection") {
                const cc = (0, parser_2.createCharacterClass)({ body: [node] });
                replaceWith(setParentDeep(cc, parent), { traverse: true });
            }
        },
        CharacterSet({ node, parent, replaceWith }, { accuracy, minTargetEs2024, digitIsAscii, spaceIsAscii, wordIsAscii }) {
            const { kind, negate, value } = node;
            if (digitIsAscii && (kind === "digit" || value === "digit")) {
                replaceWith(setParent((0, parser_2.createCharacterSet)("digit", { negate }), parent));
                return;
            }
            if (spaceIsAscii && (kind === "space" || value === "space")) {
                replaceWith(setParentDeep(setNegate(parseFragment(asciiSpaceChar), negate), parent));
                return;
            }
            if (wordIsAscii && (kind === "word" || value === "word")) {
                replaceWith(setParent((0, parser_2.createCharacterSet)("word", { negate }), parent));
                return;
            }
            if (kind === "any") {
                replaceWith(setParent((0, parser_2.createUnicodeProperty)("Any"), parent));
            }
            else if (kind === "digit") {
                replaceWith(setParent((0, parser_2.createUnicodeProperty)("Nd", { negate }), parent));
            }
            else if (kind === "dot") {
            }
            else if (kind === "text_segment") {
                if (accuracy === "strict") {
                    throw new Error(r `Use of "\X" requires non-strict accuracy`);
                }
                const eBase = "\\p{Emoji}(?:\\p{EMod}|\\uFE0F\\u20E3?|[\\x{E0020}-\\x{E007E}]+\\x{E007F})?";
                const emoji = r `\p{RI}{2}|${eBase}(?:\u200D${eBase})*`;
                replaceWith(setParentDeep(parseFragment(
                // Close approximation of an extended grapheme cluster; see <unicode.org/reports/tr29/>
                r `(?>\r\n|${minTargetEs2024 ? r `\p{RGI_Emoji}` : emoji}|\P{M}\p{M}*)`,
                // Allow JS property `RGI_Emoji` through
                { skipPropertyNameValidation: true }), parent));
            }
            else if (kind === "hex") {
                replaceWith(setParent((0, parser_2.createUnicodeProperty)("AHex", { negate }), parent));
            }
            else if (kind === "newline") {
                replaceWith(setParentDeep(parseFragment(negate ? "[^\n]" : "(?>\r\n?|[\n\v\f\x85\u2028\u2029])"), parent));
            }
            else if (kind === "posix") {
                if (!minTargetEs2024 && (value === "graph" || value === "print")) {
                    if (accuracy === "strict") {
                        throw new Error(`POSIX class "${value}" requires min target ES2024 or non-strict accuracy`);
                    }
                    let ascii = {
                        graph: "!-~",
                        print: " -~"
                    }[value];
                    if (negate) {
                        ascii = `\0-${cp(ascii.codePointAt(0) - 1)}${cp(ascii.codePointAt(2) + 1)}-\u{10FFFF}`;
                    }
                    replaceWith(setParentDeep(parseFragment(`[${ascii}]`), parent));
                }
                else {
                    replaceWith(setParentDeep(setNegate(parseFragment(PosixClassMap.get(value)), negate), parent));
                }
            }
            else if (kind === "property") {
                if (!JsUnicodePropertyMap.has((0, parser_2.slug)(value))) {
                    node.key = "sc";
                }
            }
            else if (kind === "space") {
                replaceWith(setParent((0, parser_2.createUnicodeProperty)("space", { negate }), parent));
            }
            else if (kind === "word") {
                replaceWith(setParentDeep(setNegate(parseFragment(defaultWordChar), negate), parent));
            }
            else {
                throw new Error(`Unexpected character set kind "${kind}"`);
            }
        },
        Directive({ node, parent, root, remove, replaceWith, removeAllPrevSiblings, removeAllNextSiblings }) {
            const { kind, flags } = node;
            if (kind === "flags") {
                if (!flags.enable && !flags.disable) {
                    remove();
                }
                else {
                    const flagGroup = (0, parser_2.createGroup)({ flags });
                    flagGroup.body[0].body = removeAllNextSiblings();
                    replaceWith(setParentDeep(flagGroup, parent), { traverse: true });
                }
            }
            else if (kind === "keep") {
                const firstAlt = root.body[0];
                const hasWrapperGroup = root.body.length === 1 && // Not emulatable if within a `CapturingGroup`
                    (0, parser_2.hasOnlyChild)(firstAlt, { type: "Group" }) && firstAlt.body[0].body.length === 1;
                const topLevel = hasWrapperGroup ? firstAlt.body[0] : root;
                if (parent.parent !== topLevel || topLevel.body.length > 1) {
                    throw new Error(r `Uses "\K" in a way that's unsupported`);
                }
                const lookbehind = (0, parser_2.createLookaroundAssertion)({ behind: true });
                lookbehind.body[0].body = removeAllPrevSiblings();
                replaceWith(setParentDeep(lookbehind, parent));
            }
            else {
                throw new Error(`Unexpected directive kind "${kind}"`);
            }
        },
        Flags({ node, parent }) {
            if (node.posixIsAscii) {
                throw new Error('Unsupported flag "P"');
            }
            if (node.textSegmentMode === "word") {
                throw new Error('Unsupported flag "y{w}"');
            }
            [
                "digitIsAscii",
                // Flag D
                "extended",
                // Flag x
                "posixIsAscii",
                // Flag P
                "spaceIsAscii",
                // Flag S
                "wordIsAscii",
                // Flag W
                "textSegmentMode"
                // Flag y{g} or y{w}
            ].forEach((f) => delete node[f]);
            Object.assign(node, {
                // JS flag g; no Onig equiv
                global: false,
                // JS flag d; no Onig equiv
                hasIndices: false,
                // JS flag m; no Onig equiv but its behavior is always on in Onig. Onig's only line break
                // char is line feed, unlike JS, so this flag isn't used since it would produce inaccurate
                // results (also allows `^` and `$` to be used in the generator for string start and end)
                multiline: false,
                // JS flag y; no Onig equiv, but used for `\G` emulation
                sticky: node.sticky ?? false
                // Note: Regex+ doesn't allow explicitly adding flags it handles implicitly, so leave out
                // properties `unicode` (JS flag u) and `unicodeSets` (JS flag v). Keep the existing values
                // for `ignoreCase` (flag i) and `dotAll` (JS flag s, but Onig flag m)
            });
            parent.options = {
                disable: {
                    // Onig uses different rules for flag x than Regex+, so disable the implicit flag
                    x: true,
                    // Onig has no flag to control "named capture only" mode but contextually applies its
                    // behavior when named capturing is used, so disable Regex+'s implicit flag for it
                    n: true
                },
                force: {
                    // Always add flag v because we're generating an AST that relies on it (it enables JS
                    // support for Onig features nested classes, intersection, Unicode properties, etc.).
                    // However, the generator might disable flag v based on its `target` option
                    v: true
                }
            };
        },
        Group({ node }) {
            if (!node.flags) {
                return;
            }
            const { enable, disable } = node.flags;
            enable?.extended && delete enable.extended;
            disable?.extended && delete disable.extended;
            enable?.dotAll && disable?.dotAll && delete enable.dotAll;
            enable?.ignoreCase && disable?.ignoreCase && delete enable.ignoreCase;
            enable && !Object.keys(enable).length && delete node.flags.enable;
            disable && !Object.keys(disable).length && delete node.flags.disable;
            !node.flags.enable && !node.flags.disable && delete node.flags;
        },
        LookaroundAssertion({ node }, state) {
            const { kind } = node;
            if (kind === "lookbehind") {
                state.passedLookbehind = true;
            }
        },
        NamedCallout({ node, parent, replaceWith }) {
            const { kind } = node;
            if (kind === "fail") {
                replaceWith(setParentDeep((0, parser_2.createLookaroundAssertion)({ negate: true }), parent));
            }
            else {
                throw new Error(`Unsupported named callout "(*${kind.toUpperCase()}"`);
            }
        },
        Quantifier({ node }) {
            if (node.body.type === "Quantifier") {
                const group = (0, parser_2.createGroup)();
                group.body[0].body.push(node.body);
                node.body = setParentDeep(group, node);
            }
        },
        Regex: {
            enter({ node }, { supportedGNodes }) {
                const leadingGs = [];
                let hasAltWithLeadG = false;
                let hasAltWithoutLeadG = false;
                for (const alt of node.body) {
                    if (alt.body.length === 1 && alt.body[0].kind === "search_start") {
                        alt.body.pop();
                    }
                    else {
                        const leadingG = getLeadingG(alt.body);
                        if (leadingG) {
                            hasAltWithLeadG = true;
                            Array.isArray(leadingG) ? leadingGs.push(...leadingG) : leadingGs.push(leadingG);
                        }
                        else {
                            hasAltWithoutLeadG = true;
                        }
                    }
                }
                if (hasAltWithLeadG && !hasAltWithoutLeadG) {
                    leadingGs.forEach((g) => supportedGNodes.add(g));
                }
            },
            exit(_, { accuracy, passedLookbehind, strategy }) {
                if (accuracy === "strict" && passedLookbehind && strategy) {
                    throw new Error(r `Uses "\G" in a way that requires non-strict accuracy`);
                }
            }
        },
        Subroutine({ node }, { jsGroupNameMap }) {
            let { ref } = node;
            if (typeof ref === "string" && !isValidJsGroupName(ref)) {
                ref = getAndStoreJsGroupName(ref, jsGroupNameMap);
                node.ref = ref;
            }
        }
    };
    var SecondPassVisitor = {
        Backreference({ node }, { multiplexCapturesToLeftByRef, reffedNodesByReferencer }) {
            const { orphan, ref } = node;
            if (!orphan) {
                reffedNodesByReferencer.set(node, [...multiplexCapturesToLeftByRef.get(ref).map(({ node: node2 }) => node2)]);
            }
        },
        CapturingGroup: {
            enter({ node, parent, replaceWith, skip }, { groupOriginByCopy, groupsByName, multiplexCapturesToLeftByRef, openRefs, reffedNodesByReferencer }) {
                const origin = groupOriginByCopy.get(node);
                if (origin && openRefs.has(node.number)) {
                    const recursion2 = setParent(createRecursion(node.number), parent);
                    reffedNodesByReferencer.set(recursion2, openRefs.get(node.number));
                    replaceWith(recursion2);
                    return;
                }
                openRefs.set(node.number, node);
                multiplexCapturesToLeftByRef.set(node.number, []);
                if (node.name) {
                    getOrInsert(multiplexCapturesToLeftByRef, node.name, []);
                }
                const multiplexNodes = multiplexCapturesToLeftByRef.get(node.name ?? node.number);
                for (let i = 0; i < multiplexNodes.length; i++) {
                    const multiplex = multiplexNodes[i];
                    if (
                    // This group is from subroutine expansion, and there's a multiplex value from either the
                    // origin node or a prior subroutine expansion group with the same origin
                    origin === multiplex.node || origin && origin === multiplex.origin || // This group is not from subroutine expansion, and it comes after a subroutine expansion
                        // group that refers to this group
                        node === multiplex.origin) {
                        multiplexNodes.splice(i, 1);
                        break;
                    }
                }
                multiplexCapturesToLeftByRef.get(node.number).push({ node, origin });
                if (node.name) {
                    multiplexCapturesToLeftByRef.get(node.name).push({ node, origin });
                }
                if (node.name) {
                    const groupsWithSameName = getOrInsert(groupsByName, node.name, /* @__PURE__ */ new Map());
                    let hasDuplicateNameToRemove = false;
                    if (origin) {
                        hasDuplicateNameToRemove = true;
                    }
                    else {
                        for (const groupInfo of groupsWithSameName.values()) {
                            if (!groupInfo.hasDuplicateNameToRemove) {
                                hasDuplicateNameToRemove = true;
                                break;
                            }
                        }
                    }
                    groupsByName.get(node.name).set(node, { node, hasDuplicateNameToRemove });
                }
            },
            exit({ node }, { openRefs }) {
                if (openRefs.get(node.number) === node) {
                    openRefs.delete(node.number);
                }
            }
        },
        Group: {
            enter({ node }, state) {
                state.prevFlags = state.currentFlags;
                if (node.flags) {
                    state.currentFlags = getNewCurrentFlags(state.currentFlags, node.flags);
                }
            },
            exit(_, state) {
                state.currentFlags = state.prevFlags;
            }
        },
        Subroutine({ node, parent, replaceWith }, state) {
            const { isRecursive, ref } = node;
            if (isRecursive) {
                let reffed = parent;
                while (reffed = reffed.parent) {
                    if (reffed.type === "CapturingGroup" && (reffed.name === ref || reffed.number === ref)) {
                        break;
                    }
                }
                state.reffedNodesByReferencer.set(node, reffed);
                return;
            }
            const reffedGroupNode = state.subroutineRefMap.get(ref);
            const isGlobalRecursion = ref === 0;
            const expandedSubroutine = isGlobalRecursion ? createRecursion(0) : (
            // The reffed group might itself contain subroutines, which are expanded during sub-traversal
            cloneCapturingGroup(reffedGroupNode, state.groupOriginByCopy, null));
            let replacement = expandedSubroutine;
            if (!isGlobalRecursion) {
                const reffedGroupFlagMods = getCombinedFlagModsFromFlagNodes(getAllParents(reffedGroupNode, (p) => p.type === "Group" && !!p.flags));
                const reffedGroupFlags = reffedGroupFlagMods ? getNewCurrentFlags(state.globalFlags, reffedGroupFlagMods) : state.globalFlags;
                if (!areFlagsEqual(reffedGroupFlags, state.currentFlags)) {
                    replacement = (0, parser_2.createGroup)({
                        flags: getFlagModsFromFlags(reffedGroupFlags)
                    });
                    replacement.body[0].body.push(expandedSubroutine);
                }
            }
            replaceWith(setParentDeep(replacement, parent), { traverse: !isGlobalRecursion });
        }
    };
    var ThirdPassVisitor = {
        Backreference({ node, parent, replaceWith }, state) {
            if (node.orphan) {
                state.highestOrphanBackref = Math.max(state.highestOrphanBackref, node.ref);
                return;
            }
            const reffedNodes = state.reffedNodesByReferencer.get(node);
            const participants = reffedNodes.filter((reffed) => canParticipateWithNode(reffed, node));
            if (!participants.length) {
                replaceWith(setParentDeep((0, parser_2.createLookaroundAssertion)({ negate: true }), parent));
            }
            else if (participants.length > 1) {
                const group = (0, parser_2.createGroup)({
                    atomic: true,
                    body: participants.reverse().map((reffed) => (0, parser_2.createAlternative)({
                        body: [(0, parser_2.createBackreference)(reffed.number)]
                    }))
                });
                replaceWith(setParentDeep(group, parent));
            }
            else {
                node.ref = participants[0].number;
            }
        },
        CapturingGroup({ node }, state) {
            node.number = ++state.numCapturesToLeft;
            if (node.name) {
                if (state.groupsByName.get(node.name).get(node).hasDuplicateNameToRemove) {
                    delete node.name;
                }
            }
        },
        Regex: {
            exit({ node }, state) {
                const numCapsNeeded = Math.max(state.highestOrphanBackref - state.numCapturesToLeft, 0);
                for (let i = 0; i < numCapsNeeded; i++) {
                    const emptyCapture = (0, parser_2.createCapturingGroup)();
                    node.body.at(-1).body.push(emptyCapture);
                }
            }
        },
        Subroutine({ node }, state) {
            if (!node.isRecursive || node.ref === 0) {
                return;
            }
            node.ref = state.reffedNodesByReferencer.get(node).number;
        }
    };
    function addParentProperties(root) {
        (0, traverser_1.traverse)(root, {
            "*"({ node, parent }) {
                node.parent = parent;
            }
        });
    }
    function areFlagsEqual(a, b) {
        return a.dotAll === b.dotAll && a.ignoreCase === b.ignoreCase;
    }
    function canParticipateWithNode(capture, node) {
        let rightmostPoint = node;
        do {
            if (rightmostPoint.type === "Regex") {
                return false;
            }
            if (rightmostPoint.type === "Alternative") {
                continue;
            }
            if (rightmostPoint === capture) {
                return false;
            }
            const kidsOfParent = getKids(rightmostPoint.parent);
            for (const kid of kidsOfParent) {
                if (kid === rightmostPoint) {
                    break;
                }
                if (kid === capture || isAncestorOf(kid, capture)) {
                    return true;
                }
            }
        } while (rightmostPoint = rightmostPoint.parent);
        throw new Error("Unexpected path");
    }
    function cloneCapturingGroup(obj, originMap, up, up2) {
        const store = Array.isArray(obj) ? [] : {};
        for (const [key, value] of Object.entries(obj)) {
            if (key === "parent") {
                store.parent = Array.isArray(up) ? up2 : up;
            }
            else if (value && typeof value === "object") {
                store[key] = cloneCapturingGroup(value, originMap, store, up);
            }
            else {
                if (key === "type" && value === "CapturingGroup") {
                    originMap.set(store, originMap.get(obj) ?? obj);
                }
                store[key] = value;
            }
        }
        return store;
    }
    function createRecursion(ref) {
        const node = (0, parser_2.createSubroutine)(ref);
        node.isRecursive = true;
        return node;
    }
    function getAllParents(node, filterFn) {
        const results = [];
        while (node = node.parent) {
            if (!filterFn || filterFn(node)) {
                results.push(node);
            }
        }
        return results;
    }
    function getAndStoreJsGroupName(name, map) {
        if (map.has(name)) {
            return map.get(name);
        }
        const jsName = `$${map.size}_${name.replace(/^[^$_\p{IDS}]|[^$\u200C\u200D\p{IDC}]/ug, "_")}`;
        map.set(name, jsName);
        return jsName;
    }
    function getCombinedFlagModsFromFlagNodes(flagNodes) {
        const flagProps = ["dotAll", "ignoreCase"];
        const combinedFlags = { enable: {}, disable: {} };
        flagNodes.forEach(({ flags }) => {
            flagProps.forEach((prop) => {
                if (flags.enable?.[prop]) {
                    delete combinedFlags.disable[prop];
                    combinedFlags.enable[prop] = true;
                }
                if (flags.disable?.[prop]) {
                    combinedFlags.disable[prop] = true;
                }
            });
        });
        if (!Object.keys(combinedFlags.enable).length) {
            delete combinedFlags.enable;
        }
        if (!Object.keys(combinedFlags.disable).length) {
            delete combinedFlags.disable;
        }
        if (combinedFlags.enable || combinedFlags.disable) {
            return combinedFlags;
        }
        return null;
    }
    function getFlagModsFromFlags({ dotAll, ignoreCase }) {
        const mods = {};
        if (dotAll || ignoreCase) {
            mods.enable = {};
            dotAll && (mods.enable.dotAll = true);
            ignoreCase && (mods.enable.ignoreCase = true);
        }
        if (!dotAll || !ignoreCase) {
            mods.disable = {};
            !dotAll && (mods.disable.dotAll = true);
            !ignoreCase && (mods.disable.ignoreCase = true);
        }
        return mods;
    }
    function getKids(node) {
        if (!node) {
            throw new Error("Node expected");
        }
        const { body } = node;
        return Array.isArray(body) ? body : body ? [body] : null;
    }
    function getLeadingG(els) {
        const firstToConsider = els.find((el) => el.kind === "search_start" || isLoneGLookaround(el, { negate: false }) || !isAlwaysZeroLength(el));
        if (!firstToConsider) {
            return null;
        }
        if (firstToConsider.kind === "search_start") {
            return firstToConsider;
        }
        if (firstToConsider.type === "LookaroundAssertion") {
            return firstToConsider.body[0].body[0];
        }
        if (firstToConsider.type === "CapturingGroup" || firstToConsider.type === "Group") {
            const gNodesForGroup = [];
            for (const alt of firstToConsider.body) {
                const leadingG = getLeadingG(alt.body);
                if (!leadingG) {
                    return null;
                }
                Array.isArray(leadingG) ? gNodesForGroup.push(...leadingG) : gNodesForGroup.push(leadingG);
            }
            return gNodesForGroup;
        }
        return null;
    }
    function isAncestorOf(node, descendant) {
        const kids = getKids(node) ?? [];
        for (const kid of kids) {
            if (kid === descendant || isAncestorOf(kid, descendant)) {
                return true;
            }
        }
        return false;
    }
    function isAlwaysZeroLength({ type }) {
        return type === "Assertion" || type === "Directive" || type === "LookaroundAssertion";
    }
    function isAlwaysNonZeroLength(node) {
        const types = [
            "Character",
            "CharacterClass",
            "CharacterSet"
        ];
        return types.includes(node.type) || node.type === "Quantifier" && node.min && types.includes(node.body.type);
    }
    function isLoneGLookaround(node, options) {
        const opts = {
            negate: null,
            ...options
        };
        return node.type === "LookaroundAssertion" && (opts.negate === null || node.negate === opts.negate) && node.body.length === 1 && (0, parser_2.hasOnlyChild)(node.body[0], {
            type: "Assertion",
            kind: "search_start"
        });
    }
    function isValidJsGroupName(name) {
        return /^[$_\p{IDS}][$\u200C\u200D\p{IDC}]*$/u.test(name);
    }
    function parseFragment(pattern, options) {
        const ast = (0, parser_2.parse)(pattern, {
            ...options,
            // Providing a custom set of Unicode property names avoids converting some JS Unicode
            // properties (ex: `\p{Alpha}`) to Onig POSIX classes
            unicodePropertyMap: JsUnicodePropertyMap
        });
        const alts = ast.body;
        if (alts.length > 1 || alts[0].body.length > 1) {
            return (0, parser_2.createGroup)({ body: alts });
        }
        return alts[0].body[0];
    }
    function setNegate(node, negate) {
        node.negate = negate;
        return node;
    }
    function setParent(node, parent) {
        node.parent = parent;
        return node;
    }
    function setParentDeep(node, parent) {
        addParentProperties(node);
        node.parent = parent;
        return node;
    }
    // src/generate.js
    const parser_3 = load(52);
    const traverser_2 = load(53);
    function generate(ast, options) {
        const opts = getOptions(options);
        const minTargetEs2024 = isMinTarget(opts.target, "ES2024");
        const minTargetEs2025 = isMinTarget(opts.target, "ES2025");
        const recursionLimit = opts.rules.recursionLimit;
        if (!Number.isInteger(recursionLimit) || recursionLimit < 2 || recursionLimit > 20) {
            throw new Error("Invalid recursionLimit; use 2-20");
        }
        let hasCaseInsensitiveNode = null;
        let hasCaseSensitiveNode = null;
        if (!minTargetEs2025) {
            const iStack = [ast.flags.ignoreCase];
            (0, traverser_2.traverse)(ast, FlagModifierVisitor, {
                getCurrentModI: () => iStack.at(-1),
                popModI() {
                    iStack.pop();
                },
                pushModI(isIOn) {
                    iStack.push(isIOn);
                },
                setHasCasedChar() {
                    if (iStack.at(-1)) {
                        hasCaseInsensitiveNode = true;
                    }
                    else {
                        hasCaseSensitiveNode = true;
                    }
                }
            });
        }
        const appliedGlobalFlags = {
            dotAll: ast.flags.dotAll,
            // - Turn global flag i on if a case insensitive node was used and no case sensitive nodes were
            //   used (to avoid unnecessary node expansion).
            // - Turn global flag i off if a case sensitive node was used (since case sensitivity can't be
            //   forced without the use of ES2025 flag groups)
            ignoreCase: !!((ast.flags.ignoreCase || hasCaseInsensitiveNode) && !hasCaseSensitiveNode)
        };
        let lastNode = ast;
        const state = {
            accuracy: opts.accuracy,
            appliedGlobalFlags,
            captureMap: /* @__PURE__ */ new Map(),
            currentFlags: {
                dotAll: ast.flags.dotAll,
                ignoreCase: ast.flags.ignoreCase
            },
            inCharClass: false,
            lastNode,
            originMap: ast._originMap,
            recursionLimit,
            useAppliedIgnoreCase: !!(!minTargetEs2025 && hasCaseInsensitiveNode && hasCaseSensitiveNode),
            useFlagMods: minTargetEs2025,
            useFlagV: minTargetEs2024,
            verbose: opts.verbose
        };
        function gen(node) {
            state.lastNode = lastNode;
            lastNode = node;
            const fn = throwIfNullish(generator[node.type], `Unexpected node type "${node.type}"`);
            return fn(node, state, gen);
        }
        const result = {
            pattern: ast.body.map(gen).join("|"),
            // Could reset `lastNode` at this point via `lastNode = ast`, but it isn't needed by flags
            flags: gen(ast.flags),
            options: { ...ast.options }
        };
        if (!minTargetEs2024) {
            delete result.options.force.v;
            result.options.disable.v = true;
            result.options.unicodeSetsPlugin = null;
        }
        result._captureTransfers = /* @__PURE__ */ new Map();
        result._hiddenCaptures = [];
        state.captureMap.forEach((value, key) => {
            if (value.hidden) {
                result._hiddenCaptures.push(key);
            }
            if (value.transferTo) {
                getOrInsert(result._captureTransfers, value.transferTo, []).push(key);
            }
        });
        return result;
    }
    var FlagModifierVisitor = {
        "*": {
            enter({ node }, state) {
                if (isAnyGroup(node)) {
                    const currentModI = state.getCurrentModI();
                    state.pushModI(node.flags ? getNewCurrentFlags({ ignoreCase: currentModI }, node.flags).ignoreCase : currentModI);
                }
            },
            exit({ node }, state) {
                if (isAnyGroup(node)) {
                    state.popModI();
                }
            }
        },
        Backreference(_, state) {
            state.setHasCasedChar();
        },
        Character({ node }, state) {
            if (charHasCase(cp(node.value))) {
                state.setHasCasedChar();
            }
        },
        CharacterClassRange({ node, skip }, state) {
            skip();
            if (getCasesOutsideCharClassRange(node, { firstOnly: true }).length) {
                state.setHasCasedChar();
            }
        },
        CharacterSet({ node }, state) {
            if (node.kind === "property" && UnicodePropertiesWithSpecificCase.has(node.value)) {
                state.setHasCasedChar();
            }
        }
    };
    var generator = {
        /**
        @param {AlternativeNode} node
        */
        Alternative({ body }, _, gen) {
            return body.map(gen).join("");
        },
        /**
        @param {AssertionNode} node
        */
        Assertion({ kind, negate }) {
            if (kind === "string_end") {
                return "$";
            }
            if (kind === "string_start") {
                return "^";
            }
            if (kind === "word_boundary") {
                return negate ? r `\B` : r `\b`;
            }
            throw new Error(`Unexpected assertion kind "${kind}"`);
        },
        /**
        @param {BackreferenceNode} node
        */
        Backreference({ ref }, state) {
            if (typeof ref !== "number") {
                throw new Error("Unexpected named backref in transformed AST");
            }
            if (!state.useFlagMods && state.accuracy === "strict" && state.currentFlags.ignoreCase && !state.captureMap.get(ref).ignoreCase) {
                throw new Error("Use of case-insensitive backref to case-sensitive group requires target ES2025 or non-strict accuracy");
            }
            return "\\" + ref;
        },
        /**
        @param {CapturingGroupNode} node
        */
        CapturingGroup(node, state, gen) {
            const { body, name, number } = node;
            const data = { ignoreCase: state.currentFlags.ignoreCase };
            const origin = state.originMap.get(node);
            if (origin) {
                data.hidden = true;
                if (number > origin.number) {
                    data.transferTo = origin.number;
                }
            }
            state.captureMap.set(number, data);
            return `(${name ? `?<${name}>` : ""}${body.map(gen).join("|")})`;
        },
        /**
        @param {CharacterNode} node
        */
        Character({ value }, state) {
            const char = cp(value);
            const escaped = getCharEscape(value, {
                escDigit: state.lastNode.type === "Backreference",
                inCharClass: state.inCharClass,
                useFlagV: state.useFlagV
            });
            if (escaped !== char) {
                return escaped;
            }
            if (state.useAppliedIgnoreCase && state.currentFlags.ignoreCase && charHasCase(char)) {
                const cases = getIgnoreCaseMatchChars(char);
                return state.inCharClass ? cases.join("") : cases.length > 1 ? `[${cases.join("")}]` : cases[0];
            }
            return char;
        },
        /**
        @param {CharacterClassNode} node
        */
        CharacterClass(node, state, gen) {
            const { kind, negate, parent } = node;
            let { body } = node;
            if (kind === "intersection" && !state.useFlagV) {
                throw new Error("Use of character class intersection requires min target ES2024");
            }
            if (envFlags.bugFlagVLiteralHyphenIsRange && state.useFlagV && body.some(isLiteralHyphen)) {
                body = [(0, parser_3.createCharacter)(45), ...body.filter((kid) => !isLiteralHyphen(kid))];
            }
            const genClass = () => `[${negate ? "^" : ""}${body.map(gen).join(kind === "intersection" ? "&&" : "")}]`;
            if (!state.inCharClass) {
                if (
                // Already established `kind !== 'intersection'` if `!state.useFlagV`; don't check again
                (!state.useFlagV || envFlags.bugNestedClassIgnoresNegation) && !negate) {
                    const negatedChildClasses = body.filter((kid) => kid.type === "CharacterClass" && kid.kind === "union" && kid.negate);
                    if (negatedChildClasses.length) {
                        const group = (0, parser_3.createGroup)();
                        const groupFirstAlt = group.body[0];
                        group.parent = parent;
                        groupFirstAlt.parent = group;
                        body = body.filter((kid) => !negatedChildClasses.includes(kid));
                        node.body = body;
                        if (body.length) {
                            node.parent = groupFirstAlt;
                            groupFirstAlt.body.push(node);
                        }
                        else {
                            group.body.pop();
                        }
                        negatedChildClasses.forEach((cc) => {
                            const newAlt = (0, parser_3.createAlternative)({ body: [cc] });
                            cc.parent = newAlt;
                            newAlt.parent = group;
                            group.body.push(newAlt);
                        });
                        return gen(group);
                    }
                }
                state.inCharClass = true;
                const result = genClass();
                state.inCharClass = false;
                return result;
            }
            const firstEl = body[0];
            if (
            // Already established that the parent is a char class via `inCharClass`; don't check again
            kind === "union" && !negate && firstEl && // Allows many nested classes to work with `target` ES2018 which doesn't support nesting
                ((!state.useFlagV || !state.verbose) && parent.kind === "union" && !(envFlags.bugFlagVLiteralHyphenIsRange && state.useFlagV) || !state.verbose && parent.kind === "intersection" && // JS doesn't allow intersection with union or ranges
                    body.length === 1 && firstEl.type !== "CharacterClassRange")) {
                return body.map(gen).join("");
            }
            if (!state.useFlagV && parent.type === "CharacterClass") {
                throw new Error("Uses nested character class in a way that requires min target ES2024");
            }
            return genClass();
        },
        /**
        @param {CharacterClassRangeNode} node
        */
        CharacterClassRange(node, state) {
            const min = node.min.value;
            const max = node.max.value;
            const escOpts = {
                escDigit: false,
                inCharClass: true,
                useFlagV: state.useFlagV
            };
            const minStr = getCharEscape(min, escOpts);
            const maxStr = getCharEscape(max, escOpts);
            const extraChars = /* @__PURE__ */ new Set();
            if (state.useAppliedIgnoreCase && state.currentFlags.ignoreCase) {
                const charsOutsideRange = getCasesOutsideCharClassRange(node);
                const ranges = getCodePointRangesFromChars(charsOutsideRange);
                ranges.forEach((value) => {
                    extraChars.add(Array.isArray(value) ? `${getCharEscape(value[0], escOpts)}-${getCharEscape(value[1], escOpts)}` : getCharEscape(value, escOpts));
                });
            }
            return `${minStr}-${maxStr}${[...extraChars].join("")}`;
        },
        /**
        @param {CharacterSetNode} node
        */
        CharacterSet({ kind, negate, value, key }, state) {
            if (kind === "dot") {
                return state.currentFlags.dotAll ? state.appliedGlobalFlags.dotAll || state.useFlagMods ? "." : "[^]" : (
                // Onig's only line break char is line feed, unlike JS
                r `[^\n]`);
            }
            if (kind === "digit") {
                return negate ? r `\D` : r `\d`;
            }
            if (kind === "property") {
                if (state.useAppliedIgnoreCase && state.currentFlags.ignoreCase && UnicodePropertiesWithSpecificCase.has(value)) {
                    throw new Error(`Unicode property "${value}" can't be case-insensitive when other chars have specific case`);
                }
                return `${negate ? r `\P` : r `\p`}{${key ? `${key}=` : ""}${value}}`;
            }
            if (kind === "word") {
                return negate ? r `\W` : r `\w`;
            }
            throw new Error(`Unexpected character set kind "${kind}"`);
        },
        /**
        @param {FlagsNode} node
        */
        Flags(node, state) {
            return (
            // The transformer should never turn on the properties for flags d, g, m since Onig doesn't
            // have equivs. Flag m is never used since Onig uses different line break chars than JS
            // (node.hasIndices ? 'd' : '') +
            // (node.global ? 'g' : '') +
            // (node.multiline ? 'm' : '') +
            (state.appliedGlobalFlags.ignoreCase ? "i" : "") + (node.dotAll ? "s" : "") + (node.sticky ? "y" : ""));
        },
        /**
        @param {GroupNode} node
        */
        Group({ atomic: atomic2, body, flags, parent }, state, gen) {
            const currentFlags = state.currentFlags;
            if (flags) {
                state.currentFlags = getNewCurrentFlags(currentFlags, flags);
            }
            const contents = body.map(gen).join("|");
            const result = !state.verbose && body.length === 1 && // Single alt
                parent.type !== "Quantifier" && !atomic2 && (!state.useFlagMods || !flags) ? contents : `(?${getGroupPrefix(atomic2, flags, state.useFlagMods)}${contents})`;
            state.currentFlags = currentFlags;
            return result;
        },
        /**
        @param {LookaroundAssertionNode} node
        */
        LookaroundAssertion({ body, kind, negate }, _, gen) {
            const prefix = `${kind === "lookahead" ? "" : "<"}${negate ? "!" : "="}`;
            return `(?${prefix}${body.map(gen).join("|")})`;
        },
        /**
        @param {QuantifierNode} node
        */
        Quantifier(node, _, gen) {
            return gen(node.body) + getQuantifierStr(node);
        },
        /**
        @param {SubroutineNode & {isRecursive: true}} node
        */
        Subroutine({ isRecursive, ref }, state) {
            if (!isRecursive) {
                throw new Error("Unexpected non-recursive subroutine in transformed AST");
            }
            const limit = state.recursionLimit;
            return ref === 0 ? `(?R=${limit})` : r `\g<${ref}&R=${limit}>`;
        }
    };
    var BaseEscapeChars = /* @__PURE__ */ new Set([
        "$",
        "(",
        ")",
        "*",
        "+",
        ".",
        "?",
        "[",
        "\\",
        "]",
        "^",
        "{",
        "|",
        "}"
    ]);
    var CharClassEscapeChars = /* @__PURE__ */ new Set([
        "-",
        "\\",
        "]",
        "^",
        // Literal `[` doesn't require escaping with flag u, but this can help work around regex source
        // linters and regex syntax processors that expect unescaped `[` to create a nested class
        "["
    ]);
    var CharClassEscapeCharsFlagV = /* @__PURE__ */ new Set([
        "(",
        ")",
        "-",
        "/",
        "[",
        "\\",
        "]",
        "^",
        "{",
        "|",
        "}",
        // Double punctuators; also includes already-listed `-` and `^`
        "!",
        "#",
        "$",
        "%",
        "&",
        "*",
        "+",
        ",",
        ".",
        ":",
        ";",
        "<",
        "=",
        ">",
        "?",
        "@",
        "`",
        "~"
    ]);
    var CharCodeEscapeMap = /* @__PURE__ */ new Map([
        [9, r `\t`],
        // horizontal tab
        [10, r `\n`],
        // line feed
        [11, r `\v`],
        // vertical tab
        [12, r `\f`],
        // form feed
        [13, r `\r`],
        // carriage return
        [8232, r `\u2028`],
        // line separator
        [8233, r `\u2029`],
        // paragraph separator
        [65279, r `\uFEFF`]
        // ZWNBSP/BOM
    ]);
    var casedRe = /^\p{Cased}$/u;
    function charHasCase(char) {
        return casedRe.test(char);
    }
    function getCasesOutsideCharClassRange(node, options) {
        const firstOnly = !!options?.firstOnly;
        const min = node.min.value;
        const max = node.max.value;
        const found = [];
        if (min < 65 && (max === 65535 || max >= 131071) || min === 65536 && max >= 131071) {
            return found;
        }
        for (let i = min; i <= max; i++) {
            const char = cp(i);
            if (!charHasCase(char)) {
                continue;
            }
            const charsOutsideRange = getIgnoreCaseMatchChars(char).filter((caseOfChar) => {
                const num = caseOfChar.codePointAt(0);
                return num < min || num > max;
            });
            if (charsOutsideRange.length) {
                found.push(...charsOutsideRange);
                if (firstOnly) {
                    break;
                }
            }
        }
        return found;
    }
    function getCharEscape(codePoint, { escDigit, inCharClass, useFlagV }) {
        if (CharCodeEscapeMap.has(codePoint)) {
            return CharCodeEscapeMap.get(codePoint);
        }
        if (
        // Control chars, etc.; condition modeled on the Chrome developer console's display for strings
        codePoint < 32 || codePoint > 126 && codePoint < 160 || // Unicode planes 4-16; unassigned, special purpose, and private use area
            codePoint > 262143 || // Avoid corrupting a preceding backref by immediately following it with a literal digit
            escDigit && isDigitCharCode(codePoint)) {
            return codePoint > 255 ? `\\u{${codePoint.toString(16).toUpperCase()}}` : `\\x${codePoint.toString(16).toUpperCase().padStart(2, "0")}`;
        }
        const escapeChars = inCharClass ? useFlagV ? CharClassEscapeCharsFlagV : CharClassEscapeChars : BaseEscapeChars;
        const char = cp(codePoint);
        return (escapeChars.has(char) ? "\\" : "") + char;
    }
    function getCodePointRangesFromChars(chars) {
        const codePoints = chars.map((char) => char.codePointAt(0)).sort((a, b) => a - b);
        const values = [];
        let start = null;
        for (let i = 0; i < codePoints.length; i++) {
            if (codePoints[i + 1] === codePoints[i] + 1) {
                start ??= codePoints[i];
            }
            else if (start === null) {
                values.push(codePoints[i]);
            }
            else {
                values.push([start, codePoints[i]]);
                start = null;
            }
        }
        return values;
    }
    function getGroupPrefix(atomic2, flagMods, useFlagMods) {
        if (atomic2) {
            return ">";
        }
        let mods = "";
        if (flagMods && useFlagMods) {
            const { enable, disable } = flagMods;
            mods = (enable?.ignoreCase ? "i" : "") + (enable?.dotAll ? "s" : "") + (disable ? "-" : "") + (disable?.ignoreCase ? "i" : "") + (disable?.dotAll ? "s" : "");
        }
        return `${mods}:`;
    }
    function getQuantifierStr({ kind, max, min }) {
        let base;
        if (!min && max === 1) {
            base = "?";
        }
        else if (!min && max === Infinity) {
            base = "*";
        }
        else if (min === 1 && max === Infinity) {
            base = "+";
        }
        else if (min === max) {
            base = `{${min}}`;
        }
        else {
            base = `{${min},${max === Infinity ? "" : max}}`;
        }
        return base + {
            greedy: "",
            lazy: "?",
            possessive: "+"
        }[kind];
    }
    function isAnyGroup({ type }) {
        return type === "CapturingGroup" || type === "Group" || type === "LookaroundAssertion";
    }
    function isDigitCharCode(value) {
        return value > 47 && value < 58;
    }
    function isLiteralHyphen({ type, value }) {
        return type === "Character" && value === 45;
    }
    // src/subclass.js
    var EmulatedRegExp = class _EmulatedRegExp extends RegExp {
        /**
        @type {Map<number, {
          hidden?: true;
          transferTo?: number;
        }>}
        */
        #captureMap = /* @__PURE__ */ new Map();
        /**
        @type {RegExp | EmulatedRegExp | null}
        */
        #compiled = null;
        /**
        @type {string}
        */
        #pattern;
        /**
        @type {Map<number, string>?}
        */
        #nameMap = null;
        /**
        @type {string?}
        */
        #strategy = null;
        /**
        Can be used to serialize the instance.
        @type {EmulatedRegExpOptions}
        */
        rawOptions = {};
        // Override the getter with one that works with lazy-compiled regexes
        get source() {
            return this.#pattern || "(?:)";
        }
        /**
        @overload
        @param {string} pattern
        @param {string} [flags]
        @param {EmulatedRegExpOptions} [options]
        */
        /**
        @overload
        @param {EmulatedRegExp} pattern
        @param {string} [flags]
        */
        constructor(pattern, flags, options) {
            const lazyCompile = !!options?.lazyCompile;
            if (pattern instanceof RegExp) {
                if (options) {
                    throw new Error("Cannot provide options when copying a regexp");
                }
                const re = pattern;
                super(re, flags);
                this.#pattern = re.source;
                if (re instanceof _EmulatedRegExp) {
                    this.#captureMap = re.#captureMap;
                    this.#nameMap = re.#nameMap;
                    this.#strategy = re.#strategy;
                    this.rawOptions = re.rawOptions;
                }
            }
            else {
                const opts = {
                    hiddenCaptures: [],
                    strategy: null,
                    transfers: [],
                    ...options
                };
                super(lazyCompile ? "" : pattern, flags);
                this.#pattern = pattern;
                this.#captureMap = createCaptureMap(opts.hiddenCaptures, opts.transfers);
                this.#strategy = opts.strategy;
                this.rawOptions = options ?? {};
            }
            if (!lazyCompile) {
                this.#compiled = this;
            }
        }
        /**
        Called internally by all String/RegExp methods that use regexes.
        @override
        @param {string} str
        @returns {RegExpExecArray?}
        */
        exec(str) {
            if (!this.#compiled) {
                const { lazyCompile, ...rest } = this.rawOptions;
                this.#compiled = new _EmulatedRegExp(this.#pattern, this.flags, rest);
            }
            const useLastIndex = this.global || this.sticky;
            const pos = this.lastIndex;
            if (this.#strategy === "clip_search" && useLastIndex && pos) {
                this.lastIndex = 0;
                const match = this.#execCore(str.slice(pos));
                if (match) {
                    adjustMatchDetailsForOffset(match, pos, str, this.hasIndices);
                    this.lastIndex += pos;
                }
                return match;
            }
            return this.#execCore(str);
        }
        /**
        Adds support for hidden and transfer captures.
        @param {string} str
        @returns
        */
        #execCore(str) {
            this.#compiled.lastIndex = this.lastIndex;
            const match = super.exec.call(this.#compiled, str);
            this.lastIndex = this.#compiled.lastIndex;
            if (!match || !this.#captureMap.size) {
                return match;
            }
            const matchCopy = [...match];
            match.length = 1;
            let indicesCopy;
            if (this.hasIndices) {
                indicesCopy = [...match.indices];
                match.indices.length = 1;
            }
            const mappedNums = [0];
            for (let i = 1; i < matchCopy.length; i++) {
                const { hidden, transferTo } = this.#captureMap.get(i) ?? {};
                if (hidden) {
                    mappedNums.push(null);
                }
                else {
                    mappedNums.push(match.length);
                    match.push(matchCopy[i]);
                    if (this.hasIndices) {
                        match.indices.push(indicesCopy[i]);
                    }
                }
                if (transferTo && matchCopy[i] !== void 0) {
                    const to = mappedNums[transferTo];
                    if (!to) {
                        throw new Error(`Invalid capture transfer to "${to}"`);
                    }
                    match[to] = matchCopy[i];
                    if (this.hasIndices) {
                        match.indices[to] = indicesCopy[i];
                    }
                    if (match.groups) {
                        if (!this.#nameMap) {
                            this.#nameMap = createNameMap(this.source);
                        }
                        const name = this.#nameMap.get(transferTo);
                        if (name) {
                            match.groups[name] = matchCopy[i];
                            if (this.hasIndices) {
                                match.indices.groups[name] = indicesCopy[i];
                            }
                        }
                    }
                }
            }
            return match;
        }
    };
    exports.EmulatedRegExp = EmulatedRegExp;
    function adjustMatchDetailsForOffset(match, offset, input, hasIndices) {
        match.index += offset;
        match.input = input;
        if (hasIndices) {
            const indices = match.indices;
            for (let i = 0; i < indices.length; i++) {
                const arr = indices[i];
                if (arr) {
                    indices[i] = [arr[0] + offset, arr[1] + offset];
                }
            }
            const groupIndices = indices.groups;
            if (groupIndices) {
                Object.keys(groupIndices).forEach((key) => {
                    const arr = groupIndices[key];
                    if (arr) {
                        groupIndices[key] = [arr[0] + offset, arr[1] + offset];
                    }
                });
            }
        }
    }
    function createCaptureMap(hiddenCaptures, transfers) {
        const captureMap = /* @__PURE__ */ new Map();
        for (const num of hiddenCaptures) {
            captureMap.set(num, {
                hidden: true
            });
        }
        for (const [to, from] of transfers) {
            for (const num of from) {
                getOrInsert(captureMap, num, {}).transferTo = to;
            }
        }
        return captureMap;
    }
    function createNameMap(pattern) {
        const re = /(?<capture>\((?:\?<(?![=!])(?<name>[^>]+)>|(?!\?)))|\\?./gsu;
        const map = /* @__PURE__ */ new Map();
        let numCharClassesOpen = 0;
        let numCaptures = 0;
        let match;
        while (match = re.exec(pattern)) {
            const { 0: m, groups: { capture, name } } = match;
            if (m === "[") {
                numCharClassesOpen++;
            }
            else if (!numCharClassesOpen) {
                if (capture) {
                    numCaptures++;
                    if (name) {
                        map.set(numCaptures, name);
                    }
                }
            }
            else if (m === "]") {
                numCharClassesOpen--;
            }
        }
        return map;
    }
    // src/index.js
    const parser_4 = load(52);
    const internals_1 = load(56);
    const regex_recursion_1 = load(57);
    function toRegExp(pattern, options) {
        const d = toRegExpDetails(pattern, options);
        if (d.options) {
            return new EmulatedRegExp(d.pattern, d.flags, d.options);
        }
        return new RegExp(d.pattern, d.flags);
    }
    exports.toRegExp = toRegExp;
    function toRegExpDetails(pattern, options) {
        const opts = getOptions(options);
        const onigurumaAst = (0, parser_4.parse)(pattern, {
            flags: opts.flags,
            normalizeUnknownPropertyNames: true,
            rules: {
                captureGroup: opts.rules.captureGroup,
                singleline: opts.rules.singleline
            },
            skipBackrefValidation: opts.rules.allowOrphanBackrefs,
            unicodePropertyMap: JsUnicodePropertyMap
        });
        const regexPlusAst = transform(onigurumaAst, {
            accuracy: opts.accuracy,
            asciiWordBoundaries: opts.rules.asciiWordBoundaries,
            avoidSubclass: opts.avoidSubclass,
            bestEffortTarget: opts.target
        });
        const generated = generate(regexPlusAst, opts);
        const recursionResult = (0, regex_recursion_1.recursion)(generated.pattern, {
            captureTransfers: generated._captureTransfers,
            hiddenCaptures: generated._hiddenCaptures,
            mode: "external"
        });
        const possessiveResult = (0, internals_1.possessive)(recursionResult.pattern);
        const atomicResult = (0, internals_1.atomic)(possessiveResult.pattern, {
            captureTransfers: recursionResult.captureTransfers,
            hiddenCaptures: recursionResult.hiddenCaptures
        });
        const details = {
            pattern: atomicResult.pattern,
            flags: `${opts.hasIndices ? "d" : ""}${opts.global ? "g" : ""}${generated.flags}${generated.options.disable.v ? "u" : "v"}`
        };
        if (opts.avoidSubclass) {
            if (opts.lazyCompileLength !== Infinity) {
                throw new Error("Lazy compilation requires subclass");
            }
        }
        else {
            const hiddenCaptures = atomicResult.hiddenCaptures.sort((a, b) => a - b);
            const transfers = Array.from(atomicResult.captureTransfers);
            const strategy = regexPlusAst._strategy;
            const lazyCompile = details.pattern.length >= opts.lazyCompileLength;
            if (hiddenCaptures.length || transfers.length || strategy || lazyCompile) {
                details.options = {
                    ...hiddenCaptures.length && { hiddenCaptures },
                    ...transfers.length && { transfers },
                    ...strategy && { strategy },
                    ...lazyCompile && { lazyCompile }
                };
            }
        }
        return details;
    }
    exports.toRegExpDetails = toRegExpDetails;
  },
  // ../../../../node_modules/.pnpm/@shikijs+engine-javascript@4.4.3/node_modules/@shikijs/engine-javascript/dist/engine-compile.mjs
  59: function (exports, load) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.defaultJavaScriptRegexConstructor = exports.createJavaScriptRegexEngine = void 0;
    const scanner_DX8LRFGE_mjs_1 = load(48);
    const oniguruma_to_es_1 = load(58);
    //#region src/engine-compile.ts
    /**
    * The default regex constructor for the JavaScript RegExp engine.
    */
    function defaultJavaScriptRegexConstructor(pattern, options) {
        return (0, oniguruma_to_es_1.toRegExp)(pattern, {
            global: true,
            hasIndices: true,
            lazyCompileLength: 3e3,
            rules: {
                allowOrphanBackrefs: true,
                asciiWordBoundaries: true,
                captureGroup: true,
                recursionLimit: 5,
                singleline: true
            },
            ...options
        });
    }
    exports.defaultJavaScriptRegexConstructor = defaultJavaScriptRegexConstructor;
    /**
    * Use the modern JavaScript RegExp engine to implement the OnigScanner.
    *
    * As Oniguruma supports some features that can't be emulated using native JavaScript regexes, some
    * patterns are not supported. Errors will be thrown when parsing TextMate grammars with
    * unsupported patterns, and when the grammar includes patterns that use invalid Oniguruma syntax.
    * Set `forgiving` to `true` to ignore these errors and skip any unsupported or invalid patterns.
    */
    function createJavaScriptRegexEngine(options = {}) {
        const _options = {
            target: "auto",
            cache: /* @__PURE__ */ new Map(),
            ...options
        };
        _options.regexConstructor ||= (pattern) => defaultJavaScriptRegexConstructor(pattern, { target: _options.target });
        return {
            createScanner(patterns) {
                return new scanner_DX8LRFGE_mjs_1.t(patterns, _options);
            },
            createString(s) {
                return { content: s };
            }
        };
    }
    exports.createJavaScriptRegexEngine = createJavaScriptRegexEngine;
  }
};
const loaded = new Map();
function load(index) {
  if (!loaded.has(index)) {
    const exports = {};
    loaded.set(index, exports);
    units[index](exports, load);
  }
  return loaded.get(index);
}
function createCssVariablesTheme(options = {}) {
	const { name = "css-variables", variablePrefix = "--shiki-", fontStyle = true } = options;
	const variable = (name) => {
		if (options.variableDefaults?.[name]) return `var(${variablePrefix}${name}, ${options.variableDefaults[name]})`;
		return `var(${variablePrefix}${name})`;
	};
	const theme = {
		name,
		type: "dark",
		colors: {
			"editor.foreground": variable("foreground"),
			"editor.background": variable("background"),
			"terminal.ansiBlack": variable("ansi-black"),
			"terminal.ansiRed": variable("ansi-red"),
			"terminal.ansiGreen": variable("ansi-green"),
			"terminal.ansiYellow": variable("ansi-yellow"),
			"terminal.ansiBlue": variable("ansi-blue"),
			"terminal.ansiMagenta": variable("ansi-magenta"),
			"terminal.ansiCyan": variable("ansi-cyan"),
			"terminal.ansiWhite": variable("ansi-white"),
			"terminal.ansiBrightBlack": variable("ansi-bright-black"),
			"terminal.ansiBrightRed": variable("ansi-bright-red"),
			"terminal.ansiBrightGreen": variable("ansi-bright-green"),
			"terminal.ansiBrightYellow": variable("ansi-bright-yellow"),
			"terminal.ansiBrightBlue": variable("ansi-bright-blue"),
			"terminal.ansiBrightMagenta": variable("ansi-bright-magenta"),
			"terminal.ansiBrightCyan": variable("ansi-bright-cyan"),
			"terminal.ansiBrightWhite": variable("ansi-bright-white")
		},
		tokenColors: [
			{
				scope: [
					"keyword.operator.accessor",
					"meta.group.braces.round.function.arguments",
					"meta.template.expression",
					"markup.fenced_code meta.embedded.block"
				],
				settings: { foreground: variable("foreground") }
			},
			{
				scope: "emphasis",
				settings: { fontStyle: "italic" }
			},
			{
				scope: [
					"strong",
					"markup.heading.markdown",
					"markup.bold.markdown"
				],
				settings: { fontStyle: "bold" }
			},
			{
				scope: ["markup.italic.markdown"],
				settings: { fontStyle: "italic" }
			},
			{
				scope: "meta.link.inline.markdown",
				settings: {
					fontStyle: "underline",
					foreground: variable("token-link")
				}
			},
			{
				scope: [
					"string",
					"markup.fenced_code",
					"markup.inline"
				],
				settings: { foreground: variable("token-string") }
			},
			{
				scope: ["comment", "string.quoted.docstring.multi"],
				settings: { foreground: variable("token-comment") }
			},
			{
				scope: [
					"constant.numeric",
					"constant.language",
					"constant.other.placeholder",
					"constant.character.format.placeholder",
					"variable.language.this",
					"variable.other.object",
					"variable.other.class",
					"variable.other.constant",
					"meta.property-name",
					"meta.property-value",
					"support"
				],
				settings: { foreground: variable("token-constant") }
			},
			{
				scope: [
					"keyword",
					"storage.modifier",
					"storage.type",
					"storage.control.clojure",
					"entity.name.function.clojure",
					"entity.name.tag.yaml",
					"support.function.node",
					"support.type.property-name.json",
					"punctuation.separator.key-value",
					"punctuation.definition.template-expression"
				],
				settings: { foreground: variable("token-keyword") }
			},
			{
				scope: "variable.parameter.function",
				settings: { foreground: variable("token-parameter") }
			},
			{
				scope: [
					"support.function",
					"entity.name.type",
					"entity.other.inherited-class",
					"meta.function-call",
					"meta.instance.constructor",
					"entity.other.attribute-name",
					"entity.name.function",
					"constant.keyword.clojure"
				],
				settings: { foreground: variable("token-function") }
			},
			{
				scope: [
					"entity.name.tag",
					"string.quoted",
					"string.regexp",
					"string.interpolated",
					"string.template",
					"string.unquoted.plain.out.yaml",
					"keyword.other.template"
				],
				settings: { foreground: variable("token-string-expression") }
			},
			{
				scope: [
					"punctuation.definition.arguments",
					"punctuation.definition.dict",
					"punctuation.separator",
					"meta.function-call.arguments"
				],
				settings: { foreground: variable("token-punctuation") }
			},
			{
				scope: ["markup.underline.link", "punctuation.definition.metadata.markdown"],
				settings: { foreground: variable("token-link") }
			},
			{
				scope: ["beginning.punctuation.definition.list.markdown"],
				settings: { foreground: variable("token-string") }
			},
			{
				scope: [
					"punctuation.definition.string.begin.markdown",
					"punctuation.definition.string.end.markdown",
					"string.other.link.title.markdown",
					"string.other.link.description.markdown"
				],
				settings: { foreground: variable("token-keyword") }
			},
			{
				scope: [
					"markup.inserted",
					"meta.diff.header.to-file",
					"punctuation.definition.inserted"
				],
				settings: { foreground: variable("token-inserted") }
			},
			{
				scope: [
					"markup.deleted",
					"meta.diff.header.from-file",
					"punctuation.definition.deleted"
				],
				settings: { foreground: variable("token-deleted") }
			},
			{
				scope: ["markup.changed", "punctuation.definition.changed"],
				settings: { foreground: variable("token-changed") }
			}
		]
	};
	if (!fontStyle) theme.tokenColors = theme.tokenColors?.map((tokenColor) => {
		if (tokenColor.settings?.fontStyle) delete tokenColor.settings.fontStyle;
		return tokenColor;
	});
	return theme;
}
const { createShikiPrimitive, codeToTokensBase, getLastGrammarState } = load(2);
const { createJavaScriptRegexEngine, defaultJavaScriptRegexConstructor } = load(59);
export function createSyntaxTokenizer() {
  const engine = createJavaScriptRegexEngine({
    forgiving: true,
    regexConstructor: pattern => defaultJavaScriptRegexConstructor(pattern, { lazyCompileLength: Number.POSITIVE_INFINITY })
  });
  const primitive = createShikiPrimitive({ themes: [createCssVariablesTheme()], langs: [], engine });
  return {
    register: grammars => primitive.loadLanguageSync(...grammars),
    tokenize: (code, lang, grammarState, tokenizeTimeLimit) => codeToTokensBase(primitive, code, {
      lang, theme: 'css-variables', tokenizeMaxLineLength: 1000, grammarState, tokenizeTimeLimit
    }),
    grammarState: tokens => getLastGrammarState(primitive, tokens),
    timedOut: error => error === TOKENIZATION_TIMED_OUT
  };
}
