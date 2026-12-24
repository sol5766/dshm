// ===== 共享页面状态机（救援面板与正常页启动器互斥的唯一判定）=====
// 目标：标准失败页 / pending-only 只能出现救援入口；健康页只能出现安全中心启动器；
// loading 与未知状态不挂载任何入口；救援/面板自身的 input/textarea 不算健康 UI。
(function () {
  "use strict";
  try {
    if (window.__DSHM_PAGE_STATE__) return;
  } catch (error) {
    return;
  }
  var HEALTHY_UI_SELECTOR = '[role="tree"],textarea,[contenteditable="true"],[role="textbox"],input:not([type="hidden"])';
  // 本插件自己创建的 DOM 不得被误判为“健康 UI”或“页面已进入正常状态”。
  var OWNED_SELECTOR = '#dshm-boot-rescue-overlay,[data-dshm-boot-rescue],.dbr-overlay,[data-dshm-security-launcher],.dshm-sec-launcher,.dshm-sec-overlay,[data-dshm-security-panel],.dshm-sec-panel';
  var FAILURE_PATTERNS = [
    /Failed to load plugins/i,
    /web boot:\s*\d+\s+entr(?:y|ies)\s+did not activate/i,
    /pending \(waiting for service/i,
    /failed to import loader entry/i,
    /failed to apply loader entry/i,
    /failed to resolve loader entry/i,
    /failed to initialize loader entry/i,
    /client-modules:\s*bundle script\s+\S+\s+failed to load/i,
    /import failed\b/i
  ];
  var listeners = [];
  var lastState = null;
  var observer = null;
  var emitTimer = null;
  var stopTimer = null;
  var MAX_WATCH_MS = 120000;

  function isOwned(element) {
    try {
      return !!(element && element.closest && element.closest(OWNED_SELECTOR));
    } catch (error) {
      return false;
    }
  }

  function rootElement() {
    return document.getElementById("root") || document.body || null;
  }

  function rootText() {
    try {
      var root = rootElement();
      return root ? String(root.textContent || "").slice(0, 12000) : "";
    } catch (error) {
      return "";
    }
  }

  function failureTextPresent(text) {
    for (var index = 0; index < FAILURE_PATTERNS.length; index += 1) {
      if (FAILURE_PATTERNS[index].test(text)) return true;
    }
    return false;
  }

  function healthyUiPresent() {
    try {
      var nodes = document.querySelectorAll(HEALTHY_UI_SELECTOR);
      for (var index = 0; index < nodes.length; index += 1) {
        if (!isOwned(nodes[index])) return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  // 明确的启动失败容器/标记：优先于“正文关键词”，且文本作用域限制在失败容器内，
  // 避免健康页聊天正文讨论事故文案时误判为失败页。
  function failureContainerPresent() {
    try {
      var nodes = document.querySelectorAll("[data-dsh-boot],[data-dsh-boot-failed],[data-dshm-boot-failed]");
      for (var index = 0; index < nodes.length; index += 1) {
        var node = nodes[index];
        if (!node || isOwned(node)) continue;
        if (failureTextPresent(String(node.textContent || ""))) return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  function computeState() {
    try {
      if (!rootElement()) return "unknown";
      // 1) 明确启动失败容器/标记：优先 failure。
      if (failureContainerPresent()) return "failure";
      var text = rootText();
      var healthy = healthyUiPresent();
      // 2) 已确认存在非本插件的健康 UI 时，不得仅因聊天正文出现事故关键词判 failure；
      //    但非健康页（含 pending-only）仍允许用正文失败信号判 failure。
      if (!healthy && failureTextPresent(text)) return "failure";
      if (document.querySelector("[data-dsh-boot-spinner]")) return "loading";
      if (/Loading plugins/i.test(text)) return "loading";
      if (healthy) return "healthy";
      return "unknown";
    } catch (error) {
      return "unknown";
    }
  }

  function emit() {
    var next = computeState();
    if (next === lastState) return;
    lastState = next;
    for (var index = 0; index < listeners.length; index += 1) {
      try {
        listeners[index](next);
      } catch (error) {
        // 监听器异常不得影响页面
      }
    }
  }

  function scheduleEmit() {
    if (emitTimer) return;
    emitTimer = window.setTimeout(function () {
      emitTimer = null;
      emit();
    }, 50);
  }

  function startObserver() {
    try {
      if (observer || typeof MutationObserver === "undefined") {
        emit();
        return;
      }
      var target = document.documentElement || document.body;
      if (!target) return;
      observer = new MutationObserver(scheduleEmit);
      observer.observe(target, { childList: true, characterData: true, subtree: true, attributes: true });
      stopTimer = window.setTimeout(function () {
        try {
          if (observer) observer.disconnect();
        } catch (error) {
          // ignore
        }
        observer = null;
      }, MAX_WATCH_MS);
      emit();
    } catch (error) {
      // ignore
    }
  }

  window.__DSHM_PAGE_STATE__ = {
    get: computeState,
    refresh: emit,
    isOwned: isOwned,
    HEALTHY_UI_SELECTOR: HEALTHY_UI_SELECTOR,
    onChange: function (listener) {
      if (typeof listener !== "function") return;
      listeners.push(listener);
      try {
        listener(computeState());
      } catch (error) {
        // ignore
      }
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  else startObserver();
})();

// dshm-boot-rescue — 失败页救援脚本（单文件、零依赖，由宿主 tapIndex 注入浏览器）。
//
// 失败页识别契约。关键行为：
//   * 只在 DSHM「插件加载失败页」挂载：根文本含 "Failed to load plugins" 且没有健康 UI 时。
//     失败页 root 在 #root 内、标题是一个 div，因此这里只按根节点文本检测。
//   * 已知失败文案全部识别：failed to import loader entry、failed to apply / resolve /
//     initialize loader entry、client-modules: bundle script ... failed to load、
//     web boot: N entries did not activate、<name>: pending (waiting for service: ...)。
//   * 插件启停只在进程启动时拼装，本页面里做任何重载都不会生效 —— 脚本从不触发页面重载，
//     只写带标记的停用行并提示「停用后请划掉后台重新打开应用」。
//   * 只用 var/function 传统语法（ArkWeb 兼容）；全部逻辑 try/catch；零遥测。
(function () {
  "use strict";

  try {
    if (window.__DSHM_BOOT_RESCUE__) return;
    window.__DSHM_BOOT_RESCUE__ = true;
  } catch (error) {
    return;
  }

  // ── 1. 常量 ───────────────────────────────────────────────────────────────
  var API_STATE = "/dshm-boot-rescue/state";
  var API_BACKUP_STATE = "/dshm-boot-rescue/backup/api/state";
  var API_BACKUP_EMERGENCY = "/dshm-boot-rescue/backup/api/emergency";
  var API_DISABLE = "/dshm-boot-rescue/disable";
  var API_RESTORE = "/dshm-boot-rescue/restore";
  var API_HEALTH = "/dshm-boot-rescue/health";
  // 失败页标题：「Failed to load plugins」渲染在 #root 内的一个 div 里，不是语义标题元素。
  var FAILURE_TITLE = "Failed to load plugins";
  // 健康 DSHM 界面一定存在树控件或可编辑控件；聊天里引用错误文本时用它排除误挂。
  var HEALTHY_UI_SELECTOR = '[role="tree"],textarea,[contenteditable="true"],[role="textbox"],input:not([type="hidden"])';
  var PREVIEW_ATTR = "data-dshm-boot-rescue-preview";
  var MAX_SELECTION = 32;
  var MAX_WATCH_MS = 120000;
  var MAX_FAILURE_TEXT = 12000;
  var RESTART_GUIDE = "停用后请划掉后台重新打开应用";
  var RESTART_DETAIL = "插件启停只在进程启动时拼装，重新打开本页面不会生效";
  var PREVIEW_NOTICE = "只读自检：不会修改任何配置";
  // 严格 rows-only：本版本不再有 patch-fallback 降级模式，面板也不展示该模式承诺。
  var SERVICE_DOWN_TITLE = "救援服务暂时不可用";
  var EMERGENCY_POLL_MS = 1200;
  var EMERGENCY_POLL_MAX = 600;
  // 已知失败文案逐条识别（name 只用于诊断；不要求每条同时出现）：
  //   failed to import loader entry <name> (<pkg>)
  //   failed to apply / resolve / initialize loader entry <name> (<pkg>)
  //   client-modules: bundle script <url> failed to load
  //   web boot: N entries did not activate（整体错误，不单独提取名字）
  //   <name>: pending (waiting for service: <service>)
  var LOADER_HINT_PATTERNS = [
    /failed to import loader entry\s+([^\s(]+)(?:\s+\(([^)]+)\))?/i,
    /failed to apply loader entry\s+([^\s(]+)(?:\s+\(([^)]+)\))?/i,
    /failed to resolve loader entry\s+([^\s(]+)(?:\s+\(([^)]+)\))?/i,
    /failed to initialize loader entry\s+([^\s(]+)(?:\s+\(([^)]+)\))?/i
  ];
  var BUNDLE_HINT_PATTERN = /client-modules:\s*bundle script\s+([^\s]+)\s+failed to load/i;
  var ACTIVATION_PATTERN = /web boot:\s*\d+\s+entr(?:y|ies)\s+did not activate/i;
  var PENDING_HINT_PATTERN = /([^\s:]+):\s*pending \(waiting for service[^)]*\)/i;
  // dsh 0.2.1 的失败项实际文案是 "<name>: import failed: <message>" /
  // "<name>: import failed (see console for the import error)"（见核心 bundle 的 bZ()）。
  var IMPORT_FAILED_PATTERN = /([^\s:]+):\s*import failed\b/i;

  // ── 2. 运行时状态 ─────────────────────────────────────────────────────────
  var INSERTED = false;
  var observer = null;
  var watchStopTimer = null;
  var mountTimer = null;
  var restoreConfirmTimer = null;
  var panel = null;
  var isPreview = false;
  var failureText = "";
  var model = {
    version: "", generatedAt: "", mode: "rows", writable: true,
    readOnlyReason: "", readOnlyReasonCode: "", warning: "",
    rowsPath: "", profileDir: "",
    entries: [], rescueRows: {}, rescueLegacyRows: {}, rescueAnomalies: [], suspects: {}, selected: {},
    filter: "user", query: "", busy: false, confirmRestore: false,
    statusText: "", statusTone: "",
    backup: null, coexistence: null, task: null, emergencyArmed: false,
    jobTimer: null, jobAttempts: 0, jobFailures: 0,
    jobRequestInFlight: false, jobGeneration: 0
  };

  // ── 3. 通用工具 ───────────────────────────────────────────────────────────
  function esc(value) {
    try {
      return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (character) {
        return character === "&" ? "&amp;" : character === "<" ? "&lt;" : character === ">" ? "&gt;" : character === '"' ? "&quot;" : "&#39;";
      });
    } catch (error) {
      return "";
    }
  }

  function normalizeText(value) {
    try {
      return String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").trim();
    } catch (error) {
      return "";
    }
  }

  function asStringArray(value) {
    var output = [];
    var index;
    try {
      if (typeof value === "string") value = [value];
      if (!value || !value.length) return output;
      for (index = 0; index < value.length; index++) {
        var item = String(value[index] === undefined || value[index] === null ? "" : value[index]).trim();
        if (item && output.indexOf(item) === -1) output.push(item);
      }
    } catch (error) {
      return [];
    }
    return output;
  }

  function formatTime(value) {
    try {
      var date = new Date(value);
      if (isNaN(date.getTime())) return "";
      var pad = function (number) { return number < 10 ? "0" + number : String(number); };
      return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " +
        pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
    } catch (error) {
      return "";
    }
  }

  function errorMessage(error) {
    return error && error.message ? String(error.message) : "未知错误";
  }

  // ── 4. 条目判定 ───────────────────────────────────────────────────────────
  function groupKey(entry) {
    try {
      return String(entry.groupId || entry.packageName || entry.name || entry.id || "");
    } catch (error) {
      return "";
    }
  }

  function aliasesOf(raw) {
    var output = [];
    try {
      var list = raw && raw.aliases;
      for (var index = 0; list && index < list.length; index++) {
        var value = String(list[index] === undefined || list[index] === null ? "" : list[index]).trim();
        if (value && output.indexOf(value) === -1) output.push(value);
      }
    } catch (error) {
      return [];
    }
    return output;
  }

  // 防御式合并同 id 条目（服务端已去重，这里只做兜底）。
  function normalizeEntries(list) {
    var output = [];
    var byId = {};
    if (!list || !list.length) return output;
    try {
      for (var index = 0; index < list.length; index++) {
        var raw = list[index];
        if (!raw || !raw.id) continue;
        var id = String(raw.id);
        var entry = byId[id];
        if (!entry) {
          entry = {
            id: id, groupId: String(raw.groupId || ""),
            name: String(raw.name || raw.packageName || id), packageName: String(raw.packageName || ""),
            aliases: aliasesOf(raw), builtin: !!raw.builtin, protected: !!raw.protected,
            protectedReason: String(raw.protectedReason || ""), installed: raw.installed !== false,
            hasUserRow: !!raw.hasUserRow, disabled: !!raw.disabled,
            disabledByRescue: !!raw.disabledByRescue, actionable: raw.actionable !== false,
            legacyRescueMarker: !!raw.legacyRescueMarker,
            rescueMarkerAnomaly: String(raw.rescueMarkerAnomaly || ""),
            reason: String(raw.reason || "")
          };
          byId[id] = entry;
          output.push(entry);
          continue;
        }
        var extraAliases = aliasesOf(raw);
        for (var aliasIndex = 0; aliasIndex < extraAliases.length; aliasIndex++) {
          if (entry.aliases.indexOf(extraAliases[aliasIndex]) === -1) entry.aliases.push(extraAliases[aliasIndex]);
        }
        entry.hasUserRow = entry.hasUserRow || !!raw.hasUserRow;
        entry.installed = entry.installed || raw.installed !== false;
        entry.disabled = entry.disabled || !!raw.disabled;
        entry.disabledByRescue = entry.disabledByRescue || !!raw.disabledByRescue;
        entry.legacyRescueMarker = entry.legacyRescueMarker || !!raw.legacyRescueMarker;
        if (!entry.rescueMarkerAnomaly && raw.rescueMarkerAnomaly) entry.rescueMarkerAnomaly = String(raw.rescueMarkerAnomaly);
        entry.builtin = entry.builtin || !!raw.builtin;
        entry.protected = entry.protected || !!raw.protected;
        entry.actionable = entry.actionable && raw.actionable !== false;
        if (!entry.reason && raw.reason) entry.reason = String(raw.reason);
        if (!entry.protectedReason && raw.protectedReason) entry.protectedReason = String(raw.protectedReason);
      }
    } catch (error) {
      return output;
    }
    return output;
  }

  function findEntry(id) {
    try {
      for (var index = 0; index < model.entries.length; index++) {
        if (model.entries[index].id === id) return model.entries[index];
      }
    } catch (error) {
      return null;
    }
    return null;
  }

  function isRescueDisabled(entry) {
    try {
      return !!entry.disabledByRescue || !!model.rescueRows[entry.id];
    } catch (error) {
      return false;
    }
  }

  function isRescueLegacy(entry) {
    try {
      return !!entry.legacyRescueMarker || !!model.rescueLegacyRows[entry.id];
    } catch (error) {
      return false;
    }
  }

  // 可写 + 非内置/受保护 + 未被救援停用 + 未被配置禁用。
  function isActionable(entry) {
    try {
      if (!entry || !model.writable || entry.actionable === false) return false;
      if (entry.builtin || entry.protected) return false;
      if (isRescueDisabled(entry) || entry.disabled) return false;
      return true;
    } catch (error) {
      return false;
    }
  }

  function isUserEntry(entry) {
    return !entry.builtin && !entry.protected;
  }

  // ── 5. 失败页检测与疑似识别（SPEC 4.2）────────────────────────────────────
  function hasKnownFailure(text) {
    try {
      var index;
      for (index = 0; index < LOADER_HINT_PATTERNS.length; index++) {
        if (LOADER_HINT_PATTERNS[index].test(text)) return true;
      }
      return BUNDLE_HINT_PATTERN.test(text) || ACTIVATION_PATTERN.test(text) || PENDING_HINT_PATTERN.test(text)
        || IMPORT_FAILED_PATTERN.test(text);
    } catch (error) {
      return false;
    }
  }

  // 从 client-modules 的 bundle URL 里尽力取出包名 / 插件 id。
  function packageNamesFromUrl(url) {
    var names = [];
    try {
      var value = String(url || "");
      try { value = decodeURIComponent(value); } catch (decodeError) { /* 用原始值继续 */ }
      var match = /\/plugins\/([^\/\s?#]+)\//.exec(value);
      if (match && match[1]) names.push(match[1]);
      match = /node_modules\/((?:@[^\/\s?#]+\/)?[^\/\s?#]+)/.exec(value);
      if (match && match[1]) names.push(match[1]);
      var file = value.split(/[?#]/)[0].split("/").pop() || "";
      if (file) {
        var base = file.replace(/\.(?:js|cjs|mjs|json)(?:\.map)?$/i, "");
        if (base) names.push(base);
      }
    } catch (error) {
      return names;
    }
    return names;
  }

  function collectHints(text) {
    var hints = [];
    var index;
    var match;
    try {
      for (index = 0; index < LOADER_HINT_PATTERNS.length; index++) {
        var pattern = new RegExp(LOADER_HINT_PATTERNS[index].source, "gi");
        while ((match = pattern.exec(text))) {
          if (match[1]) hints.push(match[1]);
          if (match[2]) hints.push(match[2]);
        }
      }
      var bundlePattern = new RegExp(BUNDLE_HINT_PATTERN.source, "gi");
      while ((match = bundlePattern.exec(text))) {
        var names = packageNamesFromUrl(match[1]);
        for (index = 0; index < names.length; index++) hints.push(names[index]);
      }
      var pendingPattern = new RegExp(PENDING_HINT_PATTERN.source, "gi");
      while ((match = pendingPattern.exec(text))) {
        if (match[1]) hints.push(match[1]);
      }
      var importFailedPattern = new RegExp(IMPORT_FAILED_PATTERN.source, "gi");
      while ((match = importFailedPattern.exec(text))) {
        if (match[1]) hints.push(match[1]);
      }
    } catch (error) {
      return hints;
    }
    return hints;
  }

  function identifySuspects(entries, text) {
    var suspects = {};
    var index;
    try {
      var hints = collectHints(text);
      var lowerText = String(text || "").toLowerCase();
      var lowerHints = [];
      for (index = 0; index < hints.length; index++) {
        var hint = String(hints[index] === undefined || hints[index] === null ? "" : hints[index]).trim().toLowerCase();
        if (hint) lowerHints.push(hint);
      }
      for (index = 0; index < entries.length; index++) {
        var entry = entries[index];
        var values = [entry.id, entry.name, entry.packageName].concat(entry.aliases || []);
        for (var valueIndex = 0; valueIndex < values.length; valueIndex++) {
          var value = String(values[valueIndex] === undefined || values[valueIndex] === null ? "" : values[valueIndex]).trim().toLowerCase();
          if (value && lowerHints.indexOf(value) !== -1) { suspects[entry.id] = true; break; }
        }
      }
      // 兜底：较长且带 -/@/. 的 alias 出现在失败页文本里即命中（短 alias 只认精确命中）。
      for (index = 0; index < entries.length; index++) {
        if (suspects[entries[index].id]) continue;
        var aliases = entries[index].aliases || [];
        for (var aliasIndex = 0; aliasIndex < aliases.length; aliasIndex++) {
          var alias = String(aliases[aliasIndex] || "").trim().toLowerCase();
          if (alias.length >= 5 && /[-@.]/.test(alias) && lowerText.indexOf(alias) !== -1) {
            suspects[entries[index].id] = true;
            break;
          }
        }
      }
      // 整插件：命中 entry 的同 groupId 条目全部视为疑似（整组停用）。
      var groups = {};
      for (index = 0; index < entries.length; index++) {
        if (suspects[entries[index].id]) groups[groupKey(entries[index])] = true;
      }
      for (index = 0; index < entries.length; index++) {
        if (groups[groupKey(entries[index])]) suspects[entries[index].id] = true;
      }
    } catch (error) {
      return suspects;
    }
    return suspects;
  }

  // 返回失败页根节点；健康 UI、空页、加载页一律返回 null（永不挂载）。
  function findFailureRoot() {
    try {
      var root = document.getElementById("root") || document.body;
      if (!root || !root.querySelector) return null;
      if (healthyUiPresent()) return null;
      var text = normalizeText(root.textContent || "");
      if (!text) return null;
      failureText = text.slice(0, MAX_FAILURE_TEXT);
      // 兜底要求：有标题即挂载，不依赖细节文案；已知失败正则只作附加信号。
      if (text.indexOf(FAILURE_TITLE) === -1 && !hasKnownFailure(text)) return null;
      return root;
    } catch (error) {
      return null;
    }
  }

  // ── 6. state 归一化（SPEC 5.2）────────────────────────────────────────────
  function normalizeState(state) {
    try {
      var data = state || {};
      model.version = String(data.version || "");
      model.generatedAt = String(data.generatedAt || "");
      model.mode = String(data.mode || "rows");
      model.writable = data.writable !== false;
      model.readOnlyReason = String(data.readOnlyReason || "");
      model.readOnlyReasonCode = String(data.readOnlyReasonCode || "");
      model.warning = String(data.warning || "");
      model.rowsPath = String(data.rowsPath || "");
      model.profileDir = String(data.profileDir || "");
      model.entries = normalizeEntries(data.entries);
      model.backup = data.backup && typeof data.backup === "object" ? data.backup : null;
      model.coexistence = data.coexistence || (model.backup && model.backup.coexistence) || null;
      model.rescueRows = {};
      model.rescueLegacyRows = {};
      model.rescueAnomalies = [];
      var index;
      var rescue = asStringArray(data.rescueRows);
      for (index = 0; index < rescue.length; index++) model.rescueRows[rescue[index]] = true;
      var legacy = asStringArray(data.rescueLegacyRows);
      for (index = 0; index < legacy.length; index++) model.rescueLegacyRows[legacy[index]] = true;
      if (Array.isArray(data.rescueAnomalies)) {
        for (index = 0; index < data.rescueAnomalies.length; index++) {
          var anomaly = data.rescueAnomalies[index];
          if (anomaly && typeof anomaly === "object" && anomaly.id) {
            model.rescueAnomalies.push({ id: String(anomaly.id), reason: String(anomaly.reason || "invalid marker"), line: anomaly.line });
          }
        }
      }
      for (index = 0; index < model.entries.length; index++) {
        if (model.rescueRows[model.entries[index].id]) model.entries[index].disabledByRescue = true;
        if (model.rescueLegacyRows[model.entries[index].id]) model.entries[index].legacyRescueMarker = true;
      }
      model.suspects = identifySuspects(model.entries, failureText);
      model.selected = {};
      model.query = "";
      model.busy = false;
      model.confirmRestore = false;
      model.statusText = "";
      model.statusTone = "";
      var actionableSuspects = 0;
      for (index = 0; index < model.entries.length; index++) {
        var suspectEntry = model.entries[index];
        if (model.suspects[suspectEntry.id] && isActionable(suspectEntry)) actionableSuspects++;
      }
      // 有「可操作」疑似时默认看「疑似故障」，否则默认「用户插件」。
      // 疑似高亮与诊断条不受影响：全部疑似项都受保护/不可操作时不再落入空标签页。
      model.filter = actionableSuspects ? "suspect" : "user";
      // 自动勾选所有可操作的疑似项（最多 32 项）。
      var selected = 0;
      for (index = 0; index < model.entries.length; index++) {
        var entry = model.entries[index];
        if (!model.suspects[entry.id] || !isActionable(entry)) continue;
        if (selected >= MAX_SELECTION) break;
        model.selected[entry.id] = true;
        selected++;
      }
    } catch (error) {
      model.entries = [];
      model.suspects = {};
      model.selected = {};
    }
  }

  // ── 7. 样式（固定覆盖层 + 暗色适配，类前缀统一 dbr-）──────────────────────
  function detectDark() {
    try {
      if (document.body && document.body.hasAttribute("data-ds-dark-theme")) return true;
      if (document.documentElement && document.documentElement.hasAttribute("data-ds-dark-theme")) return true;
      if (document.documentElement) {
        var explicit = document.documentElement.getAttribute("data-theme") || document.documentElement.getAttribute("data-color-scheme");
        if (explicit === "dark") return true;
        if (explicit === "light") return false;
      }
      return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch (error) {
      return false;
    }
  }

  function injectStyles() {
    try {
      if (document.getElementById("dshm-boot-rescue-styles")) return;
      var style = document.createElement("style");
      style.id = "dshm-boot-rescue-styles";
      style.textContent = [
        ".dbr-overlay{--dbr-bg:#fff;--dbr-raised:#f5f6f8;--dbr-hover:#edf1f5;--dbr-border:#dde2e8;--dbr-border-strong:#c4ccd5;--dbr-text:#1c232b;--dbr-muted:#68727e;--dbr-faint:#8a939e;--dbr-accent:#c4543a;--dbr-accent-hover:#ab452d;--dbr-accent-ink:#fff;--dbr-warn-bg:#fff6e8;--dbr-warn-border:#ecc78d;--dbr-warn-text:#8a4a15;--dbr-danger:#c34a4a;--dbr-ok:#2b8f68;position:fixed;inset:0;z-index:2147483000;overflow:auto;overscroll-behavior:contain;padding:24px 12px 56px;background:rgba(10,14,20,.5);color:var(--dbr-text);font:13px/1.55 'HarmonyOS Sans',Inter,system-ui,-apple-system,'Segoe UI',sans-serif;text-align:left;-webkit-overflow-scrolling:touch}",
        ".dbr-overlay.dbr-dark{--dbr-bg:#1a1d21;--dbr-raised:#24272c;--dbr-hover:#2b2f35;--dbr-border:#33383f;--dbr-border-strong:#464d56;--dbr-text:#eef1f4;--dbr-muted:#a6aeb8;--dbr-faint:#7e8893;--dbr-accent:#e07a5f;--dbr-accent-hover:#ea8b72;--dbr-accent-ink:#17191c;--dbr-warn-bg:#2c241c;--dbr-warn-border:#6b4a27;--dbr-warn-text:#f1bd80;--dbr-danger:#e06868;--dbr-ok:#54b98d;background:rgba(0,0,0,.6)}",
        ".dbr-overlay *,.dbr-overlay *:before,.dbr-overlay *:after{box-sizing:border-box}.dbr-overlay [hidden]{display:none!important}.dbr-overlay button,.dbr-overlay input{font:inherit;color:inherit}.dbr-overlay button{appearance:none;border:0;background:transparent;cursor:pointer}.dbr-svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;display:block;flex:0 0 auto}",
        ".dbr-card{width:min(760px, calc(100% - 24px));margin:0 auto;background:var(--dbr-bg);border:1px solid var(--dbr-border);border-radius:18px;box-shadow:0 18px 60px rgba(8,12,18,.28);overflow:hidden}",
        ".dbr-head{display:flex;align-items:flex-start;gap:14px;padding:20px 22px 16px;border-bottom:1px solid var(--dbr-border)}",
        ".dbr-emblem{width:42px;height:42px;display:flex;align-items:center;justify-content:center;flex:0 0 auto;color:var(--dbr-accent);background:var(--dbr-raised);border:1px solid var(--dbr-border);border-radius:12px}.dbr-emblem .dbr-svg{width:23px;height:23px}",
        ".dbr-head-main{min-width:0;flex:1}.dbr-kicker{display:flex;align-items:center;gap:8px;color:var(--dbr-muted);font-size:10px;font-weight:700;letter-spacing:.12em}.dbr-live{display:inline-flex;align-items:center;gap:5px;letter-spacing:0;font-weight:600;text-transform:none}.dbr-dot{width:6px;height:6px;border-radius:50%;background:var(--dbr-ok);box-shadow:0 0 0 3px rgba(43,143,104,.14)}.dbr-live.dbr-readonly-state .dbr-dot{background:var(--dbr-warn-text);box-shadow:0 0 0 3px rgba(210,138,62,.16)}.dbr-live.dbr-degraded-state .dbr-dot{background:var(--dbr-danger);box-shadow:0 0 0 3px rgba(195,74,74,.16)}.dbr-live.dbr-preview-state .dbr-dot{background:var(--dbr-faint);box-shadow:none}",
        ".dbr-title{font-size:19px;line-height:1.35;font-weight:650;letter-spacing:-.01em;margin-top:3px}.dbr-subtitle{margin-top:3px;color:var(--dbr-muted);font-size:12px}.dbr-version{margin-top:3px;color:var(--dbr-faint);font:10px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}",
        ".dbr-preview{flex:0 0 auto;padding:3px 9px;border:1px solid var(--dbr-warn-border);border-radius:999px;background:var(--dbr-warn-bg);color:var(--dbr-warn-text);font-size:10px;font-weight:650;white-space:nowrap}",
        ".dbr-diagnosis{display:flex;align-items:center;gap:11px;margin:14px 20px 0;padding:11px 12px;border:1px solid var(--dbr-warn-border);border-radius:11px;background:var(--dbr-warn-bg);color:var(--dbr-warn-text)}.dbr-diagnosis .dbr-svg{flex:0 0 auto}.dbr-diagnosis-text{min-width:0;flex:1}.dbr-diagnosis-text strong{display:block;font-size:12px}.dbr-diagnosis-text span{display:block;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace}.dbr-diagnosis-note{flex:0 0 auto;font-size:10px;font-weight:650}",
        ".dbr-warning{display:flex;align-items:flex-start;gap:10px;margin:12px 20px 0;padding:11px 12px;border:1px solid var(--dbr-warn-border);border-left:3px solid var(--dbr-danger);border-radius:10px;background:var(--dbr-warn-bg);color:var(--dbr-warn-text)}.dbr-warning .dbr-svg{margin-top:1px;color:var(--dbr-danger)}.dbr-warning-text strong{display:block;font-size:12px}.dbr-warning-text span{display:block;margin-top:2px;font-size:11.5px;line-height:1.5}",
        ".dbr-notice{display:flex;flex-direction:column;gap:2px;margin:14px 20px 0;padding:11px 13px;border-left:3px solid var(--dbr-accent);border-radius:8px;background:var(--dbr-raised)}.dbr-notice strong{font-size:12.5px}.dbr-notice span{color:var(--dbr-muted);font-size:11.5px}",
        ".dbr-controls{padding:14px 20px 8px}.dbr-search{width:100%;height:40px;padding:0 12px;color:var(--dbr-text);background:var(--dbr-raised);border:1px solid var(--dbr-border-strong);border-radius:10px;outline:none}.dbr-search::placeholder{color:var(--dbr-faint)}.dbr-search:focus{border-color:var(--dbr-accent);box-shadow:0 0 0 3px rgba(196,84,58,.16)}",
        ".dbr-tabs{display:flex;align-items:center;gap:3px;margin-top:10px;overflow-x:auto;scrollbar-width:none}.dbr-tabs::-webkit-scrollbar{display:none}.dbr-tab{min-height:32px;padding:5px 10px;border-radius:8px;color:var(--dbr-muted);font-size:11.5px;white-space:nowrap}.dbr-tab:hover{background:var(--dbr-hover)}.dbr-tab[aria-selected='true']{color:var(--dbr-text);background:var(--dbr-raised);font-weight:650}",
        ".dbr-list-meta{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 20px;min-height:30px;color:var(--dbr-muted);font-size:11px}.dbr-meta-actions{display:flex;gap:12px}.dbr-text-btn{padding:3px 0;color:var(--dbr-muted);font-size:11px}.dbr-text-btn:hover{color:var(--dbr-text)}.dbr-text-btn[disabled]{opacity:.4;cursor:not-allowed}",
        ".dbr-list{max-height:42vh;overflow:auto;padding:0 12px 8px;scrollbar-color:var(--dbr-border-strong) transparent}",
        ".dbr-item{display:flex;align-items:center;gap:10px;min-height:54px;padding:7px 9px;border:1px solid transparent;border-radius:10px}.dbr-item+.dbr-item{margin-top:3px}.dbr-item:hover{background:var(--dbr-hover)}.dbr-item.dbr-selected{border-color:var(--dbr-accent);background:var(--dbr-raised)}.dbr-item.dbr-suspect:not(.dbr-selected){border-color:var(--dbr-warn-border)}.dbr-item-main{display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer}.dbr-item-main.dbr-inert{cursor:default}",
        ".dbr-check{width:18px;height:18px;flex:0 0 auto;accent-color:var(--dbr-accent);cursor:pointer}.dbr-check[disabled]{cursor:not-allowed;opacity:.4}.dbr-plugin{display:flex;flex-direction:column;min-width:0;flex:1;gap:1px}.dbr-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:600}.dbr-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dbr-muted);font:10.5px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}",
        ".dbr-badges{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px;flex:0 1 auto;max-width:46%}.dbr-badge{padding:2px 7px;border:1px solid var(--dbr-border);border-radius:999px;background:var(--dbr-raised);color:var(--dbr-muted);font-size:10px;font-weight:600;white-space:nowrap}.dbr-badge-warn{border-color:var(--dbr-warn-border);background:var(--dbr-warn-bg);color:var(--dbr-warn-text)}.dbr-badge-info{border-color:var(--dbr-border-strong);color:var(--dbr-text)}.dbr-badge-muted{opacity:.85}",
        ".dbr-row-btn{flex:0 0 auto;min-height:28px;padding:3px 9px;border:1px solid var(--dbr-border-strong);border-radius:7px;font-size:11px;font-weight:600;white-space:nowrap}.dbr-row-btn:hover{background:var(--dbr-hover)}.dbr-row-btn[disabled]{opacity:.4;cursor:not-allowed}.dbr-empty{padding:28px 12px;text-align:center;color:var(--dbr-muted);font-size:12px}",
        ".dbr-readonly{margin:12px 20px 0;padding:12px 14px;border:1px solid var(--dbr-warn-border);border-radius:10px;background:var(--dbr-warn-bg);color:var(--dbr-warn-text);font-size:11.5px;line-height:1.55}.dbr-readonly-title{font-size:12px;font-weight:650;margin-bottom:4px}.dbr-readonly p{margin:4px 0 0}.dbr-readonly code,.dbr-fallback code{display:inline-block;padding:1px 5px;border-radius:5px;background:rgba(0,0,0,.06);font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;word-break:break-all}",
        ".dbr-dark .dbr-readonly code,.dbr-dark .dbr-fallback code{background:rgba(255,255,255,.08)}",
        ".dbr-foot{display:flex;flex-direction:column;gap:10px;margin-top:14px;padding:14px 20px 16px;border-top:1px solid var(--dbr-border);background:var(--dbr-raised)}.dbr-status{min-height:18px;color:var(--dbr-muted);font-size:11.5px}.dbr-status[data-tone='error']{color:var(--dbr-danger)}.dbr-status[data-tone='success']{color:var(--dbr-ok)}.dbr-status[data-tone='warn']{color:var(--dbr-warn-text)}.dbr-status[data-tone='preview']{color:var(--dbr-warn-text)}.dbr-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}",
        ".dbr-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:7px 14px;border:1px solid var(--dbr-border-strong);border-radius:10px;background:var(--dbr-bg);font-size:12px;font-weight:600;white-space:nowrap}.dbr-btn:hover{background:var(--dbr-hover)}.dbr-btn .dbr-svg{width:15px;height:15px}.dbr-btn.dbr-primary{border-color:var(--dbr-accent);background:var(--dbr-accent);color:var(--dbr-accent-ink)}.dbr-btn.dbr-primary:hover{background:var(--dbr-accent-hover);border-color:var(--dbr-accent-hover)}.dbr-btn.dbr-restore-confirm{border-color:var(--dbr-warn-border);background:var(--dbr-warn-bg);color:var(--dbr-warn-text)}.dbr-btn[disabled]{opacity:.45;cursor:not-allowed}",
        ".dbr-overlay button:focus-visible,.dbr-overlay input:focus-visible{outline:2px solid var(--dbr-accent);outline-offset:2px}",
        ".dbr-fallback-body{padding:24px}.dbr-fallback-body p{margin:10px 0 0;color:var(--dbr-muted);font-size:12px;line-height:1.6}.dbr-fallback-body .dbr-title{font-size:17px}.dbr-hint{color:var(--dbr-warn-text)!important}",
        "@media(max-width:640px){.dbr-overlay{padding:12px 8px 32px}.dbr-card{width:calc(100% - 16px);border-radius:14px}.dbr-head{padding:16px 15px 13px}.dbr-controls{padding:12px 15px 6px}.dbr-diagnosis,.dbr-notice,.dbr-warning,.dbr-readonly{margin-left:15px;margin-right:15px}.dbr-list-meta{padding:0 15px}.dbr-list{padding-left:7px;padding-right:7px;max-height:38vh}.dbr-foot{padding:12px 15px 14px}.dbr-actions{display:grid;grid-template-columns:1fr 1fr}.dbr-actions .dbr-primary{grid-column:1/-1}.dbr-btn{min-height:42px}.dbr-badges{max-width:38%}}",
        "@media(prefers-reduced-motion:reduce){.dbr-overlay *{animation:none!important;transition:none!important}}"
      ].join("");
      style.textContent += [
        ".dbr-emergency{margin:12px 20px 0;padding:12px 13px;border:1px solid var(--dbr-border);border-radius:12px;background:var(--dbr-raised)}",
        ".dbr-emergency-head{display:flex;align-items:flex-start;gap:10px}.dbr-emergency-title{font-size:13px;font-weight:700;flex:1}.dbr-emergency-note{margin-top:7px;color:var(--dbr-muted);font-size:11.5px;line-height:1.5}",
        ".dbr-emergency .dbr-btn{margin-top:9px}",
        ".dbr-emergency-actions{display:flex;flex-wrap:wrap;gap:8px}.dbr-emergency-actions .dbr-btn{margin-top:9px}",
        ".dbr-rescue-state{display:flex;align-items:flex-start;gap:10px;margin:14px 20px 0;padding:11px 13px;border:1px solid var(--dbr-warn-border);border-left:4px solid var(--dbr-danger);border-radius:10px;background:var(--dbr-warn-bg);color:var(--dbr-warn-text)}",
        ".dbr-rescue-state strong{flex:0 0 auto;font-size:12.5px;white-space:nowrap}",
        ".dbr-rescue-state span{min-width:0;font-size:11.5px;line-height:1.5}",
        ".dbr-help{margin:12px 20px 0;border:1px solid var(--dbr-border-strong);border-radius:12px;background:var(--dbr-bg);overflow:hidden}",
        ".dbr-help>summary{display:flex;align-items:center;gap:8px;list-style:none;cursor:pointer;padding:11px 13px;background:var(--dbr-raised);border-left:4px solid var(--dbr-accent);font-size:12.5px;font-weight:700;color:var(--dbr-text)}",
        ".dbr-help>summary::-webkit-details-marker{display:none}",
        ".dbr-help>summary:before{content:'?';display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:0 0 auto;border-radius:50%;background:var(--dbr-accent);color:var(--dbr-accent-ink);font-size:11px;font-weight:700}",
        ".dbr-help[open]>summary{border-bottom:1px solid var(--dbr-border)}",
        ".dbr-help-body{padding:10px 14px 13px;color:var(--dbr-muted);font-size:12px;line-height:1.65}",
        ".dbr-help-body h4{margin:11px 0 3px;color:var(--dbr-text);font-size:12px;font-weight:700}.dbr-help-body h4:first-child{margin-top:0}",
        ".dbr-help-body p{margin:3px 0}.dbr-help-body ol,.dbr-help-body ul{margin:4px 0;padding-left:19px}.dbr-help-body li{margin:2px 0}",
        ".dbr-selectable{cursor:pointer;transition:background .15s ease,border-color .15s ease}.dbr-selectable:hover{background:var(--dbr-hover);border-color:var(--dbr-border-strong)}.dbr-selectable:active{background:var(--dbr-raised)}.dbr-selectable:focus-visible{outline:2px solid var(--dbr-accent);outline-offset:2px}.dbr-selectable[aria-disabled='true']{cursor:not-allowed;opacity:.6}",
        ".dbk-job{margin-top:8px;padding:10px 11px;border:1px solid var(--dbr-border);border-radius:10px;background:var(--dbr-bg)}",
        ".dbk-job-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:650}.dbk-job-phase{color:var(--dbr-muted);font-size:11px;font-weight:500;white-space:nowrap}",
        ".dbk-bar{height:7px;margin-top:8px;overflow:hidden;border-radius:999px;background:var(--dbr-border)}",
        ".dbk-bar-inner{height:100%;width:0;border-radius:inherit;background:var(--dbr-accent);transition:width .2s ease}",
        ".dbk-bar.dbk-indeterminate .dbk-bar-inner{width:35%!important;animation:dbk-indeterminate 1.15s ease-in-out infinite}",
        ".dbk-job-message{margin-top:7px;color:var(--dbr-muted);font-size:11.5px;line-height:1.5;word-break:break-word}.dbk-job-result{margin-top:7px;padding-top:7px;border-top:1px solid var(--dbr-border);color:var(--dbr-text);font-size:11.5px;line-height:1.55;word-break:break-word}",
        ".dbk-job-error{color:var(--dbr-danger)}",
        "@keyframes dbk-indeterminate{0%{transform:translateX(-110%)}50%{transform:translateX(140%)}100%{transform:translateX(-110%)}}",
        "@media(prefers-reduced-motion:reduce){.dbk-bar.dbk-indeterminate .dbk-bar-inner{animation:none;width:100%!important;opacity:.55}}"
      ].join("");
      document.head.appendChild(style);
    } catch (error) {
      // 样式失败不影响功能：面板仍可操作，只是无样式。
    }
  }

  // ── 8. 同源 API ───────────────────────────────────────────────────────────
  function api(url, options) {
    try {
      var init = { credentials: "same-origin" };
      if (options) {
        if (options.method) init.method = options.method;
        if (options.headers) init.headers = options.headers;
        if (options.body !== undefined) init.body = options.body;
      }
      return fetch(url, init).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (body) {
          if (!response.ok || (body && body.ok === false)) {
            var failure = new Error((body && body.error) || ("HTTP " + response.status));
            failure.code = (body && body.code) || "";
            throw failure;
          }
          return body || {};
        });
      });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  function postJSON(url, payload) {
    return api(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload || {}) });
  }

  // ── 8b. 备份任务卡片 / 失败页紧急备份 ─────────────────────────────────────
  function realPercent(job) {
    try {
      if (!job || typeof job.percent !== "number" || !isFinite(job.percent)) return null;
      return Math.max(0, Math.min(100, Math.round(job.percent)));
    } catch (error) {
      return null;
    }
  }

  function formatBytes(value) {
    try {
      var n = Number(value);
      if (!isFinite(n) || n < 0) return "";
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
      return (n / (1024 * 1024)).toFixed(1) + " MiB";
    } catch (error) {
      return "";
    }
  }

  function jobStageLabel(phase) {
    var value = typeof phase === "string" ? phase : "";
    if (value === "queued") return "排队";
    if (value === "finalizing") return "收尾中";
    if (value === "scanning") return "扫描会话/目录";
    if (value === "staging") return "暂存与校验";
    if (value === "packing") return "打包 ZIP";
    if (value === "verifying" || value === "verify") return "写后校验";
    if (value === "applying") return "应用/复验";
    if (value === "done" || value === "completed") return "已完成";
    if (value === "failed" || value === "error") return "失败";
    return "";
  }

  function taskPhaseLabel(task) {
    if (!task) return "";
    if (task.state === "submitting") return "正在提交";
    if (task.state === "done") return "已完成";
    if (task.state === "failed") {
      var failedStage = jobStageLabel(task.failedPhase);
      return failedStage ? "失败于" + failedStage : "失败";
    }
    if (task.state === "timeout") return "已停止自动刷新";
    var stage = jobStageLabel(task.phase);
    return stage || "阶段未知";
  }

  function taskResultText(task) {
    if (!task) return "";
    if (task.state === "failed") {
      var details = [];
      if (task.verify && Array.isArray(task.verify.errors) && task.verify.errors.length > 0) {
        details.push(task.verify.errors.slice(0, 5).join("；"));
      }
      if (task.error && task.error.reportText) details.push(String(task.error.reportText));
      return details.join("\n");
    }
    // timeout 主提示由 message 渲染一次；有 message 时 result 不再重复。
    // 保留失败页无 message 时的既有 fallback 文案（兼容旧行为）。
    if (task.state === "timeout") return task.message ? "" : "进度更新超时，请刷新状态，勿重复提交。";
    if (task.state !== "done") return "";
    var result = task.result || {};
    if (task.kind === "restore") {
      return "恢复已完成。恢复完成后必须冷重启；冷重启前不要新建会话、工作区或修改工作区文件。";
    }
    if (task.kind === "emergency" || task.kind === "manual" || task.kind === "baseline") {
      var name = String(result.name || result.file || "").split("/").pop();
      var parts = [];
      if (name) parts.push("文件：" + name);
      if (result.size) parts.push("大小：" + formatBytes(result.size));
      if (result.sha256) parts.push("SHA-256：" + String(result.sha256).slice(0, 16) + "…");
      return "备份已完成" + (parts.length ? "（" + parts.join(" · ") + "）" : "") + "。请妥善保管，不要上传公开仓库或对话。";
    }
    return task.message || "已完成。";
  }

  function renderTaskCard(task) {
    if (!task) return "";
    var pct = typeof task.percent === "number" ? task.percent : null;
    var hasPct = pct !== null && isFinite(pct);
    var terminal = task.state === "failed" || task.state === "timeout";
    var bar = hasPct || terminal
      ? '<div class="dbk-bar" role="progressbar" aria-label="任务进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + (hasPct ? pct : 0) + '"><div class="dbk-bar-inner" style="width:' + (hasPct ? pct : 0) + '%"></div></div>'
      : '<div class="dbk-bar dbk-indeterminate" role="progressbar" aria-label="任务处理中"><div class="dbk-bar-inner"></div></div>';
    var percentLine = hasPct ? " · " + pct + "%" : "";
    var message = task.message || "";
    if (task.state === "failed" && !message) message = "任务失败，请查看错误详情。";
    if (task.state === "timeout" && !message) message = "已停止自动刷新；Host 任务可能仍在处理，请手动刷新状态。";
    var result = task.state === "done" || task.state === "failed" || task.state === "timeout" ? taskResultText(task) : "";
    var tone = task.state === "failed" || task.state === "timeout" ? " dbk-job-error" : "";
    return '<div class="dbk-job' + tone + '" data-role="job-card">' +
      '<div class="dbk-job-title"><span>' + esc(task.label || "任务") + '</span><span class="dbk-job-phase">' + esc(taskPhaseLabel(task)) + percentLine + '</span></div>' +
      bar +
      (message ? '<div class="dbk-job-message">' + esc(message) + '</div>' : "") +
      (result ? '<div class="dbk-job-result">' + esc(result) + '</div>' : "") +
      '</div>';
  }

  function emergencyState() {
    var backup = model.backup;
    var coexist = model.coexistence || (backup && backup.coexistence) || null;
    if (!backup || backup.unavailable === true) {
      return { ok: false, reason: (backup && backup.error) || "备份服务不可用" };
    }
    if (!coexist) return { ok: false, reason: "共存状态未知，备份写入关闭" };
    var coexistState = typeof coexist.state === "string" ? coexist.state : "";
    if (coexistState !== "absent") {
      var knownStates = ["enabled", "disabled", "registered-unmounted"];
      return { ok: false, reason: knownStates.indexOf(coexistState) !== -1 ? (coexist.reason || "旧备份插件共存，备份写入关闭") : "旧备份插件状态未知，备份写入关闭" };
    }
    if (coexist.writeAllowed !== true) {
      return { ok: false, reason: coexist.reason || "旧备份插件共存，备份写入关闭" };
    }
    if (backup.writeAllowed !== true) {
      return { ok: false, reason: backup.writeBlockedReason || "备份服务当前不允许写入" };
    }
    if (backup.job && backup.job.running === true) {
      return { ok: false, reason: "已有备份/恢复任务运行中" };
    }
    return { ok: true, reason: "" };
  }

  function setEmergencyTask(task) {
    model.task = task || null;
    renderEmergencyCard();
  }

  function updateTaskFromJob(job) {
    var task = model.task;
    if (!task || !job) return;
    // 失败页紧急备份也做 jobId 绑定：旧 Host job 不能覆盖新提交/其他任务。
    if (!task.jobId || task.jobId !== job.id) return;
    task.label = "紧急备份";
    task.kind = "emergency";
    task.phase = job && job.phase ? String(job.phase) : "";
    task.failedPhase = job && job.failedPhase ? String(job.failedPhase) : "";
    task.percent = realPercent(job);
    task.message = job && job.message ? String(job.message) : "等待 Host 任务状态…";
    task.result = job && job.result ? job.result : null;
    if (job && (job.phase === "done" || job.phase === "completed")) task.state = "done";
    else if (job && (job.phase === "failed" || job.phase === "error" || job.error)) task.state = "failed";
    else task.state = "running";
    model.task = task;
  }

  function stopEmergencyPolling() {
    model.jobGeneration += 1;
    model.jobRequestInFlight = false;
    if (model.jobTimer) {
      window.clearTimeout(model.jobTimer);
      model.jobTimer = null;
    }
  }

  function startEmergencyPolling() {
    stopEmergencyPolling();
    model.jobAttempts = 0;
    model.jobFailures = 0;
    if (!model.task && model.backup && model.backup.job && model.backup.job.running === true) {
      model.task = { label: "紧急备份", kind: "emergency", state: "running", jobId: model.backup.job.id };
      updateTaskFromJob(model.backup.job);
    }
    scheduleEmergencyPoll();
  }

  function scheduleEmergencyPoll() {
    if (!INSERTED || !model.task || model.task.state !== "running") return;
    if (model.jobAttempts >= EMERGENCY_POLL_MAX) {
      model.task.state = "timeout";
      model.task.message = "已停止自动刷新；Host 任务可能仍在处理，请手动刷新状态。";
      renderEmergencyCard();
      return;
    }
    if (model.jobTimer || model.jobRequestInFlight) return;
    var generation = model.jobGeneration;
    model.jobTimer = window.setTimeout(function () {
      model.jobTimer = null;
      if (generation !== model.jobGeneration || model.jobRequestInFlight) return;
      model.jobRequestInFlight = true;
      model.jobAttempts += 1;
      api(API_BACKUP_STATE).then(function (payload) {
        if (generation !== model.jobGeneration) return;
        if (!payload || typeof payload !== "object") throw new Error("备份状态为空");
        if (payload.writeAllowed !== undefined) model.backup = payload;
        if (payload.coexistence) model.coexistence = payload.coexistence;
        var job = payload.job;
        if (job) updateTaskFromJob(job);
        renderPanel();
        model.jobRequestInFlight = false;
        if (model.task && model.task.state === "running") scheduleEmergencyPoll();
      }, function () {
        if (generation !== model.jobGeneration) return;
        model.jobRequestInFlight = false;
        model.jobFailures += 1;
        if (!model.task) return;
        model.task.state = "running";
        model.task.message = "进度更新暂时失败，正在重试";
        renderEmergencyCard();
        scheduleEmergencyPoll();
      });
    }, EMERGENCY_POLL_MS);
  }

  function renderEmergencyCard() {
    if (!panel) return;
    try {
      var info = emergencyState();
      var note = panel.querySelector('[data-role="emergency-note"]');
      if (!info.ok) model.emergencyArmed = false;
      var active = model.task && (model.task.state === "submitting" || model.task.state === "running");
      if (active) model.emergencyArmed = false;
      if (note) note.textContent = !info.ok ? "当前不可用：" + info.reason : (model.emergencyArmed ? "紧急备份包含明文聊天和工作区内容，不会标记为健康基线。再次点击确认后提交。" : "建议先备份，再执行救援。紧急备份不会标记为健康基线。");
      var button = panel.querySelector('[data-act="emergency"]');
      if (button) {
        button.disabled = !info.ok || model.busy || !!active || isPreview;
        button.textContent = model.task && model.task.state === "running" ? "紧急备份中…" : (active ? "正在提交…" : (model.emergencyArmed ? "再次点击确认紧急备份" : "紧急备份"));
        button.title = info.ok ? "创建一次紧急备份；不会标记为健康基线" : info.reason;
      }
      var taskNode = panel.querySelector('[data-role="emergency-task"]');
      if (taskNode) taskNode.innerHTML = renderTaskCard(model.task);
    } catch (error) {
      // 单个卡片失败不影响救援列表
    }
  }

  function submitEmergency() {
    var info = emergencyState();
    if (!info.ok) {
      setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "failed", message: "紧急备份不可用：" + info.reason, percent: null });
      return;
    }
    if (model.task && (model.task.state === "submitting" || model.task.state === "running")) {
      setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "failed", message: "已有任务进行中，请等待完成。", percent: null });
      return;
    }
    if (!model.emergencyArmed) {
      model.emergencyArmed = true;
      setEmergencyTask(null);
      renderEmergencyCard();
      return;
    }
    model.emergencyArmed = false;
    setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "submitting", message: "正在提交…", percent: null });
    postJSON(API_BACKUP_EMERGENCY, { origin: "failure-page" }).then(function (payload) {
      if (!payload || payload.started !== true) {
        setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "failed", message: String(payload && payload.reason ? payload.reason : "Host 未开始紧急备份"), percent: null });
        return;
      }
      setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "running", message: "任务已提交，等待 Host 任务状态…", percent: null, jobId: payload.jobId });
      startEmergencyPolling();
    }).catch(function (error) {
      setEmergencyTask({ label: "紧急备份", kind: "emergency", state: "failed", message: errorMessage(error), percent: null });
    });
  }

  function taskBusy() {
    try {
      if (model.busy) return true;
      if (model.task && (model.task.state === "submitting" || model.task.state === "running")) return true;
      if (model.backup && model.backup.job && model.backup.job.running === true) return true;
      return false;
    } catch (error) {
      return true;
    }
  }

  // ── 9. 数据视图 ───────────────────────────────────────────────────────────
  function countSelected() {
    try { return Object.keys(model.selected).length; } catch (error) { return 0; }
  }

  function countRescueRows() {
    try { return Object.keys(model.rescueRows).length; } catch (error) { return 0; }
  }

  function countLegacyRescueRows() {
    try { return Object.keys(model.rescueLegacyRows).length; } catch (error) { return 0; }
  }

  function countRescueAnomalies() {
    try { return Array.isArray(model.rescueAnomalies) ? model.rescueAnomalies.length : 0; } catch (error) { return 0; }
  }

  function rescueActionLabel(confirming, active, legacy) {
    if (confirming) return "再次点击确认恢复/清理（5秒内）";
    if (active && legacy) return "恢复救援停用项（" + active + "）·清理遗留救援标记（" + legacy + "）";
    if (active) return "恢复救援停用项（" + active + "）";
    if (legacy) return "清理遗留救援标记（" + legacy + "）";
    return "恢复救援停用项";
  }

  function selectedActionableIds() {
    var ids = [];
    try {
      for (var index = 0; index < model.entries.length; index++) {
        var entry = model.entries[index];
        if (model.selected[entry.id] && isActionable(entry)) ids.push(entry.id);
      }
    } catch (error) {
      return ids;
    }
    return ids;
  }

  function suspectEntries() {
    var output = [];
    try {
      for (var index = 0; index < model.entries.length; index++) {
        if (model.suspects[model.entries[index].id]) output.push(model.entries[index]);
      }
    } catch (error) {
      return output;
    }
    return output;
  }

  function suspectText() {
    var suspects = suspectEntries();
    var names = [];
    for (var index = 0; index < suspects.length; index++) {
      names.push((suspects[index].name || suspects[index].id) + " [" + suspects[index].id + "]");
    }
    return names.join(", ");
  }

  function filteredEntries() {
    var output = [];
    try {
      var query = model.query.trim().toLowerCase();
      for (var index = 0; index < model.entries.length; index++) {
        var entry = model.entries[index];
        if (query) {
          var haystack = [entry.name, entry.id, entry.packageName].concat(entry.aliases || []).join(" ").toLowerCase();
          if (haystack.indexOf(query) !== -1) output.push(entry);
          continue;
        }
        if (model.filter === "suspect" && !model.suspects[entry.id]) continue;
        if (model.filter === "user" && !isUserEntry(entry)) continue;
        if (model.filter === "rescue" && !isRescueDisabled(entry) && !isRescueLegacy(entry) && !entry.disabled) continue;
        output.push(entry);
      }
      output.sort(function (left, right) {
        var suspectDelta = (model.suspects[right.id] ? 1 : 0) - (model.suspects[left.id] ? 1 : 0);
        if (suspectDelta) return suspectDelta;
        var actionableDelta = (isActionable(right) ? 1 : 0) - (isActionable(left) ? 1 : 0);
        if (actionableDelta) return actionableDelta;
        var leftName = String(left.name || left.id).toLowerCase();
        var rightName = String(right.name || right.id).toLowerCase();
        return leftName < rightName ? -1 : leftName > rightName ? 1 : 0;
      });
    } catch (error) {
      return output;
    }
    return output;
  }

  // ── 10. 面板渲染 ──────────────────────────────────────────────────────────
  var ICONS = {
    rescue: '<svg class="dbr-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.4"/><path d="M5.7 5.7 9.3 9.3m5.4 5.4 3.6 3.6m0-12.6-3.6 3.6m-5.4 5.4-3.6 3.6"/></svg>',
    warning: '<svg class="dbr-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 4.1 2.6 17.5A1.7 1.7 0 0 0 4.1 20h15.8a1.7 1.7 0 0 0 1.5-2.5L13.7 4.1a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3.4v.01"/></svg>',
    copy: '<svg class="dbr-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
    arrow: '<svg class="dbr-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>'
  };

  function buildOverlay() {
    injectStyles();
    var overlay = document.createElement("div");
    overlay.className = "dbr-overlay" + (detectDark() ? " dbr-dark" : "");
    overlay.id = "dshm-boot-rescue-overlay";
    overlay.innerHTML = [
      '<section class="dbr-card" role="dialog" aria-labelledby="dbr-title">',
      '<header class="dbr-head">',
      '<div class="dbr-emblem">' + ICONS.rescue + '</div>',
      '<div class="dbr-head-main">',
      '<div class="dbr-kicker">DSHM BOOT RESCUE<span class="dbr-live" data-role="service-state"><span class="dbr-dot"></span><span data-role="service-label">救援服务在线</span></span></div>',
      '<div class="dbr-title" id="dbr-title">启动恢复中心</div>',
      '<div class="dbr-subtitle">插件加载中断。这里可以定位故障插件并临时停用，让 DSHM 恢复启动。</div>',
      '<div class="dbr-version" data-role="version"></div>',
      '</div>',
      '<span class="dbr-preview" data-role="preview-badge" hidden>只读自检</span>',
      '</header>',
      '<div class="dbr-rescue-state" data-role="rescue-state"><strong>紧急救援状态</strong><span>插件加载失败，DSHM 无法正常启动。请先看下面的救援使用说明，再动手处理。</span></div>',
      '<div class="dbr-diagnosis" data-role="diagnosis" hidden>' + ICONS.warning + '<div class="dbr-diagnosis-text"><strong>已定位疑似故障插件</strong><span data-role="suspects"></span></div><span class="dbr-diagnosis-note">已自动勾选</span></div>',
      '<div class="dbr-warning" data-role="warning" hidden>' + ICONS.warning + '<div class="dbr-warning-text"><strong data-role="warning-title">降级模式警示</strong><span data-role="warning-text"></span></div></div>',
      '<div class="dbr-notice"><strong>' + RESTART_GUIDE + '</strong><span>' + RESTART_DETAIL + '</span></div>',
      '<details class="dbr-help" data-role="rescue-help">',
      '<summary class="dbr-help-summary">救援使用说明（先看这里）</summary>',
      '<div class="dbr-help-body">',
      '<h4>1. 现在是什么情况</h4><p>DSHM 启动时没能加载某些插件，所以正常聊天界面起不来。这个页面是救援页，只负责让你先恢复启动，不会自动修复或删除插件。</p>',
      '<h4>2. 怎么做紧急备份</h4><p>点“紧急备份”，第一次只是准备；看清提示后再点一次确认才会开始。等进度走完再继续。紧急备份包含明文聊天和工作区内容，不会标记为健康基线。</p>',
      '<h4>3. 怎么选择备份并恢复</h4><p>本次救援页只提供“紧急备份”；备份/恢复、预览和跨版本确认需在应用能正常启动后从安全中心进入。恢复只能用于全新的空实例。</p>',
      '<h4>4. 什么时候用“停用”</h4><p>只在确认某个第三方插件导致启动失败时，勾选它并点“停用所选并等待重启”。不要停用 @deepseek-ai/* 内置行、救援插件自身或你不认识的行。</p>',
      '<h4>5. 恢复前要注意什么</h4><p>先备份；确认目标是全新实例；恢复前和恢复过程中不要新建会话、工作区或修改工作区文件；不要在主力实例上试验。</p>',
      '<h4>6. 恢复后检查什么</h4><p>立即划掉后台重新打开应用（冷重启），然后核对会话、工作区、附件和文件是否都在；跨版本恢复还必须人工确认兼容性。应用正常启动后可在安全中心查看最近一次结果。</p>',
      '</div></details>',
      '<section class="dbr-emergency" data-role="emergency">',
      '<div class="dbr-emergency-head"><div class="dbr-emergency-title">建议先备份，再执行救援</div></div>',
      '<div class="dbr-emergency-note" data-role="emergency-note"></div>',
      '<div class="dbr-emergency-actions">',
      '<button class="dbr-btn" data-act="emergency" type="button">紧急备份</button>',
      '</div>',
      '<div data-role="emergency-task"></div>',
      '</section>',
      '<div class="dbr-controls">',
      '<input class="dbr-search" data-role="search" type="search" autocomplete="off" spellcheck="false" placeholder="搜索插件名称、包名或入口 id" aria-label="搜索插件">',
      '<div class="dbr-tabs" role="tablist" aria-label="插件范围">',
      '<button class="dbr-tab" data-filter="suspect" role="tab" type="button">疑似故障</button>',
      '<button class="dbr-tab" data-filter="user" role="tab" type="button">用户插件</button>',
      '<button class="dbr-tab" data-filter="rescue" role="tab" type="button">已停用</button>',
      '<button class="dbr-tab" data-filter="all" role="tab" type="button">全部</button>',
      '</div>',
      '</div>',
      '<div class="dbr-list-meta"><span data-role="summary"></span><span class="dbr-meta-actions"><button class="dbr-text-btn" data-act="select-visible" type="button">选择当前可用项</button><button class="dbr-text-btn" data-act="clear" type="button">清除选择</button></span></div>',
      '<div class="dbr-list" data-role="list" role="list"></div>',
      '<div class="dbr-readonly" data-role="readonly" hidden></div>',
      '<footer class="dbr-foot">',
      '<div class="dbr-status" data-role="status" role="status" aria-live="polite"></div>',
      '<div class="dbr-actions">',
      '<button class="dbr-btn" data-act="copy" type="button">' + ICONS.copy + '<span>复制诊断</span></button>',
      '<button class="dbr-btn" data-act="restore-all" type="button"><span data-role="restore-label">恢复救援停用项</span></button>',
      '<button class="dbr-btn dbr-primary" data-act="disable" type="button"><span data-role="disable-label">停用所选并等待重启</span>' + ICONS.arrow + '</button>',
      '</div>',
      '</footer>',
      '</section>'
    ].join("");
    // 真实异常（非只读自检）时自动展开详细救援说明；只读自检默认折叠。
    try {
      var help = overlay.querySelector('[data-role="rescue-help"]');
      if (help) help.open = !isPreview;
    } catch (error) {
      // ignore
    }
    return overlay;
  }

  function entryMarkup(entry) {
    var suspect = !!model.suspects[entry.id];
    var rescueDisabled = isRescueDisabled(entry);
    var rescueLegacy = isRescueLegacy(entry);
    var markerAnomaly = !!entry.rescueMarkerAnomaly;
    var selected = !!model.selected[entry.id];
    var actionable = isActionable(entry);
    var classes = "dbr-item" + (selected ? " dbr-selected" : "") + (suspect ? " dbr-suspect" : "");
    var badges = [];
    if (suspect) badges.push('<span class="dbr-badge dbr-badge-warn">疑似故障</span>');
    if (rescueDisabled) badges.push('<span class="dbr-badge dbr-badge-info">已由救援停用</span>');
    else if (rescueLegacy) badges.push('<span class="dbr-badge dbr-badge-info">已重新启用，残留救援标记</span>');
    else if (markerAnomaly) badges.push('<span class="dbr-badge dbr-badge-muted" title="' + esc(entry.rescueMarkerAnomaly) + '">救援标记异常（只读）</span>');
    else if (entry.disabled) badges.push('<span class="dbr-badge">配置已禁用</span>');
    if (entry.builtin) {
      badges.push('<span class="dbr-badge dbr-badge-muted" title="内置受保护条目，救援脚本不会修改">内置受保护</span>');
    } else if (entry.protected) {
      badges.push('<span class="dbr-badge dbr-badge-muted" title="' + esc(entry.protectedReason || "") + '">' + (entry.protectedReason === "self" ? "救援自身" : "受保护") + '</span>');
    } else if (!actionable && !rescueDisabled && !rescueLegacy && !markerAnomaly && entry.reason) {
      badges.push('<span class="dbr-badge dbr-badge-muted" title="' + esc(entry.reason) + '">未映射</span>');
    }
    var meta = [];
    if (entry.packageName && entry.packageName !== entry.id) meta.push("包名 " + entry.packageName);
    meta.push("入口 id: " + entry.id);
    if (entry.hasUserRow) meta.push("已有用户行");
    var checkbox = '<input class="dbr-check" type="checkbox" data-id="' + esc(entry.id) + '"' + (selected ? " checked" : "") + (actionable && !model.busy && !isPreview ? "" : " disabled") + ' aria-label="选择 ' + esc(entry.name || entry.id) + '">';
    return '<div class="' + classes + '" role="listitem" data-id="' + esc(entry.id) + '">' +
      '<label class="dbr-item-main' + (actionable ? "" : " dbr-inert") + '">' + checkbox +
      '<span class="dbr-plugin"><span class="dbr-name" title="' + esc(entry.name || entry.id) + '">' + esc(entry.name || entry.id) + '</span>' +
      '<span class="dbr-meta" title="' + esc(meta.join(" · ")) + '">' + esc(meta.join(" · ")) + '</span></span></label>' +
      '<span class="dbr-badges">' + badges.join("") + '</span></div>';
  }

  function defaultStatus() {
    if (isPreview) return { text: PREVIEW_NOTICE, tone: "preview" };
    if (!model.writable) return { text: model.readOnlyReason || "当前无法安全修改配置，已进入只读模式。", tone: "error" };
    var selected = countSelected();
    if (selected) return { text: "已选择 " + selected + " 个插件；只会写入带救援标记的临时停用行。", tone: "" };
    var rescueCount = countRescueRows();
    var legacyCount = countLegacyRescueRows();
    var anomalyCount = countRescueAnomalies();
    if (rescueCount && legacyCount) return { text: "当前有 " + rescueCount + " 个活跃救援停用项，另有 " + legacyCount + " 个已重新启用的遗留救援标记待清理。", tone: "" };
    if (rescueCount) return { text: "当前有 " + rescueCount + " 个插件由救援停用。", tone: "" };
    if (legacyCount) return { text: "当前有 " + legacyCount + " 个已重新启用的遗留救援标记；清理只移除标记，不改变 disabled:false。", tone: "warn" };
    if (anomalyCount) return { text: "检测到 " + anomalyCount + " 个救援标记结构异常，已保持只读，未自动改写。", tone: "warn" };
    return { text: "选择疑似故障插件后执行停用；不会删除插件或用户数据。", tone: "" };
  }

  function paintStatus() {
    if (!panel) return;
    try {
      var element = panel.querySelector('[data-role="status"]');
      if (!element) return;
      var text = model.statusText;
      var tone = model.statusTone;
      if (!text) {
        var preset = defaultStatus();
        text = preset.text;
        tone = preset.tone;
      }
      element.textContent = text;
      element.setAttribute("data-tone", tone || "");
    } catch (error) {
      // 状态渲染失败不抛出
    }
  }

  function setStatus(text, tone) {
    model.statusText = text || "";
    model.statusTone = tone || "";
    paintStatus();
  }

  function renderPanel() {
    if (!panel) return;
    try {
      // 统一复位所有按钮：setBusy(true) 会禁用全部按钮，重渲染若只细化部分按钮，
      // 标签页等按钮会永久保持禁用。先按 busy 复位，再由下面的具体逻辑细化。
      var allButtons = panel.querySelectorAll("button");
      for (var allIndex = 0; allIndex < allButtons.length; allIndex++) allButtons[allIndex].disabled = !!model.busy;
      // 顶部状态 + 版本小字
      var label = "救援服务在线";
      var stateClass = "dbr-live";
      if (isPreview) { label = "只读自检"; stateClass += " dbr-preview-state"; }
      else if (!model.writable) { label = "救援服务只读"; stateClass += " dbr-readonly-state"; }
      var serviceLabel = panel.querySelector('[data-role="service-label"]');
      if (serviceLabel) serviceLabel.textContent = label;
      var serviceState = panel.querySelector('[data-role="service-state"]');
      if (serviceState) serviceState.className = stateClass;
      var versionLine = model.version ? "版本 " + model.version : "";
      if (model.generatedAt) {
        var stamp = formatTime(model.generatedAt);
        if (stamp) versionLine += (versionLine ? " · " : "") + "生成于 " + stamp;
      }
      var versionElement = panel.querySelector('[data-role="version"]');
      if (versionElement) versionElement.textContent = versionLine;
      var previewBadge = panel.querySelector('[data-role="preview-badge"]');
      if (previewBadge) previewBadge.hidden = !isPreview;

      // 疑似诊断条
      var suspects = suspectEntries();
      var diagnosis = panel.querySelector('[data-role="diagnosis"]');
      if (diagnosis) diagnosis.hidden = !suspects.length;
      var suspectNames = [];
      for (var index = 0; index < suspects.length; index++) suspectNames.push(suspects[index].name || suspects[index].id);
      var suspectElement = panel.querySelector('[data-role="suspects"]');
      if (suspectElement) suspectElement.textContent = suspectNames.join(" · ");

      // 警告（严格 rows-only：不再有 patch-fallback 降级模式）
      var warningText = model.warning;
      var warningBox = panel.querySelector('[data-role="warning"]');
      if (warningBox) warningBox.hidden = !warningText;
      var warningTitle = panel.querySelector('[data-role="warning-title"]');
      if (warningTitle) warningTitle.textContent = "提示";
      var warningElement = panel.querySelector('[data-role="warning-text"]');
      if (warningElement) warningElement.textContent = warningText;

      // 失败页紧急备份（仅在原救援操作之前；不自动提交）
      renderEmergencyCard();

      // 标签页
      var tabs = panel.querySelectorAll(".dbr-tab");
      for (var tabIndex = 0; tabIndex < tabs.length; tabIndex++) {
        tabs[tabIndex].setAttribute("aria-selected", tabs[tabIndex].getAttribute("data-filter") === model.filter ? "true" : "false");
      }

      // 列表
      var visible = filteredEntries();
      var html = [];
      var actionableVisible = 0;
      for (var listIndex = 0; listIndex < visible.length; listIndex++) {
        html.push(entryMarkup(visible[listIndex]));
        if (isActionable(visible[listIndex])) actionableVisible++;
      }
      var list = panel.querySelector('[data-role="list"]');
      if (list) list.innerHTML = visible.length ? html.join("") : '<div class="dbr-empty">当前范围内没有匹配的插件</div>';
      var summary = panel.querySelector('[data-role="summary"]');
      if (summary) summary.textContent = "显示 " + visible.length + " 项 · 可操作 " + actionableVisible + " 项 · 已选择 " + countSelected() + " 项";
      var selectVisible = panel.querySelector('[data-act="select-visible"]');
      if (selectVisible) selectVisible.disabled = model.busy || !model.writable || isPreview || actionableVisible === 0;
      var clear = panel.querySelector('[data-act="clear"]');
      if (clear) clear.disabled = model.busy || countSelected() === 0;

      // 只读原因 + 手改指引
      var readonlyBox = panel.querySelector('[data-role="readonly"]');
      if (readonlyBox) {
        if (model.writable) {
          readonlyBox.hidden = true;
          readonlyBox.innerHTML = "";
        } else {
          var target = "";
          if (model.rowsPath) target = model.rowsPath;
          else if (model.profileDir) target = model.profileDir.replace(/\/+$/, "") + "/.dshm-plugin-rows.yml";
          else target = "当前 profile 目录下的 .dshm-plugin-rows.yml";
          readonlyBox.hidden = false;
          readonlyBox.innerHTML = '<div class="dbr-readonly-title">只读模式：按钮已禁用，不会写入任何配置</div>' +
            '<p>原因：' + esc(model.readOnlyReason || "当前无法安全修改配置，已进入只读模式。") + '</p>' +
            '<p>手改指引：编辑 <code>' + esc(target) + '</code>，为故障插件追加 <code>- id: &lt;entry id&gt;</code> 与 <code>&nbsp;&nbsp;disabled: true</code> 两行后保存；或到系统设置 → 插件 中卸载该插件。</p>';
        }
      }

      // 底部按钮
      var selectedCount = countSelected();
      var rescueCount = countRescueRows();
      var legacyRescueCount = countLegacyRescueRows();
      var disableButton = panel.querySelector('[data-act="disable"]');
      var restoreButton = panel.querySelector('[data-act="restore-all"]');
      var disableLabel = panel.querySelector('[data-role="disable-label"]');
      var restoreLabel = panel.querySelector('[data-role="restore-label"]');
      if (disableLabel) disableLabel.textContent = "停用所选并等待重启" + (selectedCount ? "（" + selectedCount + "）" : "");
      if (restoreLabel) restoreLabel.textContent = rescueActionLabel(model.confirmRestore, rescueCount, legacyRescueCount);
      if (disableButton) disableButton.disabled = model.busy || taskBusy() || !model.writable || isPreview || selectedCount === 0;
      if (restoreButton) {
        restoreButton.disabled = model.busy || taskBusy() || !model.writable || isPreview || (rescueCount + legacyRescueCount) === 0;
        restoreButton.className = "dbr-btn" + (model.confirmRestore ? " dbr-restore-confirm" : "");
      }
      var copyButton = panel.querySelector('[data-act="copy"]');
      if (copyButton) copyButton.disabled = model.busy;

      paintStatus();
    } catch (error) {
      // 单次渲染失败不影响宿主页面
    }
  }

  // ── 11. 挂载 / 回退 ───────────────────────────────────────────────────────
  function wireEvents() {
    if (!panel) return;
    panel.addEventListener("input", onPanelInput);
    panel.addEventListener("change", onPanelChange);
    panel.addEventListener("click", onPanelClick);
  }

  function appendOverlay(overlay, interactive) {
    try {
      var host = document.body || document.getElementById("root") || document.documentElement;
      if (!host || !overlay) return false;
      host.appendChild(overlay);
      try { window.__DSHM_BOOT_RESCUE_ACTIVE__ = true; } catch (activeError) { /* ignore */ }
      if (interactive) {
        panel = overlay;
        wireEvents();
        renderPanel();
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  // 服务不可用回退面板：不猜路径，只给同源 health 与手改指引。
  function buildFallback(error) {
    injectStyles();
    var overlay = document.createElement("div");
    overlay.className = "dbr-overlay" + (detectDark() ? " dbr-dark" : "");
    overlay.id = "dshm-boot-rescue-overlay";
    overlay.innerHTML = [
      '<section class="dbr-card dbr-fallback" role="dialog" aria-label="' + SERVICE_DOWN_TITLE + '">',
      '<div class="dbr-fallback-body">',
      '<div class="dbr-title">' + SERVICE_DOWN_TITLE + '</div>',
      '<p>无法读取救援状态：<code>' + esc(errorMessage(error)) + '</code></p>',
      '<p>可以尝试：打开 <code>' + API_HEALTH + '</code> 检查救援服务；或手动编辑当前 profile 的用户行文件，为故障插件追加 <code>- id: &lt;entry id&gt;</code> 与 <code>&nbsp;&nbsp;disabled: true</code> 两行；也可以在系统设置 → 插件 中卸载该插件。</p>',
      '<p class="dbr-hint">' + RESTART_GUIDE + '。' + RESTART_DETAIL + '。</p>',
      '</div></section>'
    ].join("");
    return overlay;
  }

  // ── 12. 写操作（成功后不重载页面，只更新 UI + 重启指引）──────────────────
  function setBusy(busy) {
    model.busy = !!busy;
    if (!panel) return;
    if (busy) {
      var buttons = panel.querySelectorAll("button");
      for (var index = 0; index < buttons.length; index++) buttons[index].disabled = true;
    } else {
      renderPanel();
    }
  }

  function markDisabled(ids, data) {
    var changed = {};
    var index;
    try {
      for (index = 0; index < ids.length; index++) changed[String(ids[index])] = true;
      var added = asStringArray(data && data.disabled);
      for (index = 0; index < added.length; index++) changed[added[index]] = true;
      var already = asStringArray(data && data.already);
      for (index = 0; index < already.length; index++) changed[already[index]] = true;
      var reactivated = asStringArray(data && data.reactivated);
      for (index = 0; index < reactivated.length; index++) {
        changed[reactivated[index]] = true;
        delete model.rescueLegacyRows[reactivated[index]];
      }
      if (data && data.rescueRows) {
        model.rescueRows = {};
        var rows = asStringArray(data.rescueRows);
        for (index = 0; index < rows.length; index++) model.rescueRows[rows[index]] = true;
      }
      var keys = Object.keys(changed);
      for (index = 0; index < keys.length; index++) {
        model.rescueRows[keys[index]] = true;
        var entry = findEntry(keys[index]);
        if (entry) {
          entry.disabledByRescue = true;
          entry.disabled = true;
        }
      }
      if (data && data.mode) model.mode = String(data.mode);
      if (data && data.warning) model.warning = String(data.warning);
    } catch (error) {
      return changed;
    }
    return changed;
  }

  // 写操作成功后拉取一次权威 state：以服务端 entries 为准重渲染，避免本地猜测与真实用户行不符。
  // 刷新失败时不得把结果未知写成成功；调用方可传入明确的刷新失败文案。
  function refreshAfterWrite(message, tone, refreshFailureMessage) {
    var previousFilter = model.filter;
    var previousQuery = model.query;
    api(API_STATE).then(function (state) {
      try {
        normalizeState(state);
        model.filter = previousFilter;
        model.query = previousQuery;
        model.selected = {};
        var search = panel ? panel.querySelector('[data-role="search"]') : null;
        if (search) search.value = model.query;
        setStatus(message, tone);
        renderPanel();
      } catch (error) {
        setStatus(refreshFailureMessage || message, refreshFailureMessage ? "error" : tone);
        setBusy(false);
      }
    }).catch(function () {
      setStatus(refreshFailureMessage || message, refreshFailureMessage ? "error" : tone);
      setBusy(false);
    });
  }

  function doDisable() {
    if (isPreview) {
      setStatus(PREVIEW_NOTICE, "preview");
      return;
    }
    if (!model.writable) {
      setStatus(model.readOnlyReason || "当前为只读模式，无法写入配置。", "error");
      return;
    }
    var ids = selectedActionableIds();
    if (!ids.length) {
      setStatus("请先选择要停用的插件。", "error");
      return;
    }
    if (ids.length > MAX_SELECTION) {
      setStatus("单次最多停用 " + MAX_SELECTION + " 个插件，请分批操作。", "error");
      return;
    }
    setBusy(true);
    setStatus("正在写入临时停用行…", "");
    postJSON(API_DISABLE, { ids: ids }).then(function (result) {
      var data = result || {};
      markDisabled(ids, data);
      model.selected = {};
      model.confirmRestore = false;
      var addedCount = asStringArray(data.disabled).length;
      var reactivatedCount = asStringArray(data.reactivated).length;
      var message = (addedCount ? "已停用 " + addedCount + " 个插件。"
        : reactivatedCount ? "已重新停用 " + reactivatedCount + " 个插件（复用遗留标记，未追加重复行）。"
          : "所选插件已在救援停用列表中。") + RESTART_GUIDE + "。" + RESTART_DETAIL + "。";
      refreshAfterWrite(message, "success");
    }).catch(function (error) {
      setStatus("停用失败：" + errorMessage(error), "error");
      setBusy(false);
    });
  }

  function doRestore(ids) {
    if (isPreview) {
      setStatus(PREVIEW_NOTICE, "preview");
      return;
    }
    if (!model.writable) {
      setStatus(model.readOnlyReason || "当前为只读模式，无法写入配置。", "error");
      return;
    }
    var restoringAll = !ids || !ids.length;
    var payload = restoringAll ? {} : { ids: ids };
    setBusy(true);
    setStatus("正在恢复活跃救援停用项并清理遗留标记…", "");
    postJSON(API_RESTORE, payload).then(function (result) {
      var data = result || {};
      var restored = Array.isArray(data.restored) ? data.restored.map(String) : [];
      var cleanedMarkers = Array.isArray(data.cleanedMarkers) ? data.cleanedMarkers.map(String) : [];
      var anomalies = Array.isArray(data.anomalies) ? data.anomalies : [];
      model.selected = {};
      model.confirmRestore = false;
      if (data.mode) model.mode = String(data.mode);
      var changed = data.changed === true || restored.length > 0 || cleanedMarkers.length > 0;
      var message = "";
      if (restored.length) {
        message += "已恢复 " + restored.length + " 个救援停用项。" + RESTART_GUIDE + "。";
      }
      if (cleanedMarkers.length) {
        message += "已清理 " + cleanedMarkers.length + " 个遗留救援标记；相关 entry 仍保持 disabled:false，不属于恢复启用。";
      }
      if (!changed) {
        message = "没有实际变更：没有可恢复的活跃救援项，也没有可清理的遗留标记。";
      }
      if (anomalies.length) {
        message += "另有 " + anomalies.length + " 个救援标记结构异常，已保持只读，未自动改写。";
      }
      var tone = restored.length || cleanedMarkers.length ? "success" : "warn";
      refreshAfterWrite(message, tone, "写入请求已返回，但权威状态刷新失败；恢复/清理结果未确认，请手动刷新状态。");
    }).catch(function (error) {
      setStatus("恢复失败：" + errorMessage(error), "error");
      setBusy(false);
    });
  }

  // ── 13. 复制诊断 ──────────────────────────────────────────────────────────
  function buildReport() {
    var lines = [];
    try {
      lines.push("DSHM 启动救援诊断");
      lines.push("版本: " + (model.version || "未知"));
      lines.push("时间: " + (formatTime(model.generatedAt) || new Date().toISOString()));
      lines.push("模式: " + (model.mode || "rows"));
      lines.push("只读: " + (model.writable ? "否" : "是"));
      if (!model.writable) lines.push("只读原因: " + (model.readOnlyReason || "未提供"));
      lines.push("rowsPath: " + (model.rowsPath || "未提供"));
      lines.push("profileDir: " + (model.profileDir || "未提供"));
      lines.push("疑似故障: " + (suspectText() || "未识别"));
      lines.push("已由救援停用（活跃）: " + (Object.keys(model.rescueRows).join(", ") || "无"));
      lines.push("已重新启用的遗留救援标记: " + (Object.keys(model.rescueLegacyRows).join(", ") || "无"));
      var anomalyNames = [];
      for (var anomalyIndex = 0; anomalyIndex < model.rescueAnomalies.length; anomalyIndex++) {
        var anomalyItem = model.rescueAnomalies[anomalyIndex];
        anomalyNames.push(String(anomalyItem.id || "?") + "（" + String(anomalyItem.reason || "invalid") + "）");
      }
      lines.push("救援标记异常: " + (anomalyNames.join("; ") || "无"));
      if (model.warning) lines.push("降级警示: " + model.warning);
      lines.push("失败页文本: " + (failureText || "未捕获"));
      if (isPreview) lines.push(PREVIEW_NOTICE);
    } catch (error) {
      return "DSHM 启动救援诊断（收集失败）";
    }
    return lines.join("\n");
  }

  function copyDiagnostics() {
    var report = buildReport();
    var done = function () { setStatus("诊断信息已复制到剪贴板。", "success"); };
    var fallback = function () {
      var area = null;
      var copied = false;
      try {
        area = document.createElement("textarea");
        area.value = report;
        area.setAttribute("readonly", "readonly");
        area.style.position = "fixed";
        area.style.top = "-1000px";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        copied = !!document.execCommand("copy");
      } catch (error) {
        copied = false;
      }
      try {
        if (area && area.parentNode) area.parentNode.removeChild(area);
      } catch (removeError) {
        // 忽略清理失败
      }
      if (copied) done();
      else setStatus("剪贴板不可用，请手动复制诊断信息。", "error");
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(report).then(done, fallback);
      else fallback();
    } catch (error) {
      fallback();
    }
  }

  // ── 14. 事件 ──────────────────────────────────────────────────────────────
  function closestButton(node) {
    try {
      while (node && node !== panel) {
        if (node.nodeType === 1 && node.tagName === "BUTTON") return node;
        node = node.parentNode;
      }
    } catch (error) {
      return null;
    }
    return null;
  }

  function onPanelInput(event) {
    try {
      var target = event.target;
      if (!target || target.getAttribute("data-role") !== "search") return;
      model.query = String(target.value || "");
      model.statusText = "";
      model.statusTone = "";
      renderPanel();
    } catch (error) {
      // 搜索渲染失败不影响操作
    }
  }

  function onPanelChange(event) {
    try {
      var target = event.target;
      if (!target || !target.classList || !target.classList.contains("dbr-check")) return;
      if (isPreview) return;
      var id = target.getAttribute("data-id");
      if (!id) return;
      if (target.checked) {
        if (countSelected() >= MAX_SELECTION) {
          target.checked = false;
          setStatus("单次最多停用 " + MAX_SELECTION + " 个插件，请分批操作。", "error");
          return;
        }
        model.selected[id] = true;
      } else {
        delete model.selected[id];
      }
      model.statusText = "";
      model.statusTone = "";
      renderPanel();
    } catch (error) {
      // 选择状态异常时保持原状
    }
  }

  function clearRestoreTimer() {
    if (restoreConfirmTimer) {
      window.clearTimeout(restoreConfirmTimer);
      restoreConfirmTimer = null;
    }
  }

  function onPanelClick(event) {
    try {
      var button = closestButton(event.target);
      if (!button || button.disabled) return;
      var filter = button.getAttribute("data-filter");
      if (filter) {
        model.filter = filter;
        model.query = "";
        var search = panel.querySelector('[data-role="search"]');
        if (search) search.value = "";
        model.statusText = "";
        model.statusTone = "";
        renderPanel();
        return;
      }
      var action = button.getAttribute("data-act");
      if (action === "emergency") {
        submitEmergency();
        return;
      }
      if (action === "select-visible") {
        var room = MAX_SELECTION - countSelected();
        if (room <= 0) {
          setStatus("单次最多停用 " + MAX_SELECTION + " 个插件，请先清除部分选择。", "error");
          return;
        }
        var visible = filteredEntries();
        var added = 0;
        var skipped = 0;
        for (var index = 0; index < visible.length; index++) {
          var entry = visible[index];
          if (!isActionable(entry) || model.selected[entry.id]) continue;
          if (added >= room) { skipped++; continue; }
          model.selected[entry.id] = true;
          added++;
        }
        model.statusText = "";
        model.statusTone = "";
        renderPanel();
        if (skipped) setStatus("已选择前 " + added + " 项；单次最多 " + MAX_SELECTION + " 项。", "warn");
      } else if (action === "clear") {
        model.selected = {};
        model.statusText = "";
        model.statusTone = "";
        renderPanel();
      } else if (action === "copy") {
        copyDiagnostics();
      } else if (action === "disable") {
        doDisable();
      } else if (action === "restore-all") {
        if (!model.writable) {
          setStatus(model.readOnlyReason || "当前为只读模式，无法写入配置。", "error");
          return;
        }
        if ((countRescueRows() + countLegacyRescueRows()) === 0) return;
        if (!model.confirmRestore) {
          model.confirmRestore = true;
          clearRestoreTimer();
          restoreConfirmTimer = window.setTimeout(function () {
            restoreConfirmTimer = null;
            model.confirmRestore = false;
            if (panel && !model.busy) renderPanel();
          }, 5000);
          setStatus("再次点击确认恢复/清理（5 秒内有效）；活跃项会被恢复，遗留标记只移除标记、保留 disabled:false。", "warn");
          renderPanel();
        } else {
          clearRestoreTimer();
          model.confirmRestore = false;
          doRestore(null);
        }
      }
    } catch (error) {
      setStatus("操作失败：" + errorMessage(error), "error");
    }
  }

  // ── 15. 侦测 / 挂载生命周期 ───────────────────────────────────────────────
  function stopWatching() {
    try {
      if (observer) observer.disconnect();
    } catch (error) {
      // 忽略断开失败
    }
    observer = null;
    if (watchStopTimer) { window.clearTimeout(watchStopTimer); watchStopTimer = null; }
    if (mountTimer) { window.clearTimeout(mountTimer); mountTimer = null; }
  }

  function scheduleMount() {
    if (INSERTED || mountTimer) return;
    mountTimer = window.setTimeout(function () {
      mountTimer = null;
      try { mount(); } catch (error) { stopWatching(); }
    }, 100);
  }

  // 健康 UI 已出现时说明不是失败页；排除本插件自己创建的 input/textarea 等 DOM。
  function healthyUiPresent() {
    try {
      var shared = window.__DSHM_PAGE_STATE__;
      if (shared && typeof shared.get === "function") {
        return shared.get() === "healthy";
      }
      var nodes = document.querySelectorAll(HEALTHY_UI_SELECTOR);
      for (var index = 0; index < nodes.length; index += 1) {
        var node = nodes[index];
        if (node && node.closest && node.closest('#dshm-boot-rescue-overlay,.dbr-overlay,.dshm-sec-overlay,.dshm-sec-launcher')) continue;
        return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  function mount() {
    try {
      if (INSERTED) return;
      var root = findFailureRoot();
      if (!root) {
        if (healthyUiPresent()) stopWatching();
        return;
      }
      INSERTED = true;
      isPreview = !!(document.body && document.body.hasAttribute(PREVIEW_ATTR));
      // 一旦决定挂载就停止观察，避免自身 DOM 变更反复触发。
      stopWatching();
      api(API_STATE).then(function (state) {
        try {
          normalizeState(state);
          appendOverlay(buildOverlay(), true);
          if (model.backup && model.backup.job && model.backup.job.running === true) startEmergencyPolling();
        } catch (error) {
          appendOverlay(buildFallback(error), false);
        }
      }).catch(function (error) {
        appendOverlay(buildFallback(error), false);
      });
    } catch (error) {
      stopWatching();
    }
  }

  function startWatching() {
    try {
      if (INSERTED) return;
      // 首次检查：DOMContentLoaded 后立即执行一次。
      mount();
      if (INSERTED || observer || typeof MutationObserver === "undefined") return;
      var target = document.documentElement || document.body;
      if (!target) return;
      // 只观察、不轮询；失败页可能在首次检查之后才渲染出来。
      observer = new MutationObserver(scheduleMount);
      observer.observe(target, { childList: true, characterData: true, subtree: true });
      // 观察上限 120000ms，超时后永久停止，避免长期占用渲染进程。
      watchStopTimer = window.setTimeout(stopWatching, MAX_WATCH_MS);
    } catch (error) {
      stopWatching();
    }
  }

  function boot() {
    try {
      if (document.body && document.body.hasAttribute(PREVIEW_ATTR)) isPreview = true;
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startWatching, { once: true });
      else startWatching();
    } catch (error) {
      stopWatching();
    }
  }

  function removeRescueEntry() {
    stopEmergencyPolling();
    try {
      var node = document.getElementById("dshm-boot-rescue-overlay");
      if (node && node.parentNode) node.parentNode.removeChild(node);
    } catch (error) {
      // ignore
    }
    INSERTED = false;
    try { window.__DSHM_BOOT_RESCUE_ACTIVE__ = false; } catch (activeError) { /* ignore */ }
  }

  function onPageStateChange(state) {
    try {
      if (state === "failure") {
        if (!INSERTED) startWatching();
        return;
      }
      // 健康页/加载页/未知状态：救援入口不得残留。
      removeRescueEntry();
      stopWatching();
    } catch (error) {
      // ignore
    }
  }

  boot();
  try {
    var pageStateApi = window.__DSHM_PAGE_STATE__;
    if (pageStateApi && typeof pageStateApi.onChange === "function") {
      pageStateApi.onChange(onPageStateChange);
    }
  } catch (pageStateError) {
    // ignore：旧页面/异常环境下仍按 boot 的初始探测工作
  }
})();

// ===== dshm-boot-rescue 正常页统一面板（与失败页救援脚本同文件、零依赖） =====
// 约束：只用 var/function 传统语法；无 JSX/无构建；全部逻辑 try/catch；零遥测；
// 不使用 setInterval、不自动刷新页面；所有写操作显式确认并由宿主复核。
(function () {
  "use strict";

  try {
    if (window.__DSHM_SECURITY_PANEL__) return;
    window.__DSHM_SECURITY_PANEL__ = true;
  } catch (error) {
    return;
  }

  var API = "/dshm-boot-rescue";
  var LAUNCH_DELAY_MS = 1200;
  var HEALTH_TIMEOUT_MS = 4000;
  var JOB_POLL_MS = 1200;
  var JOB_POLL_MAX = 600;
  var FAILURE_TITLE = "Failed to load plugins";
  var HEALTHY_UI_SELECTOR = '[role="tree"],textarea,[contenteditable="true"],[role="textbox"],input:not([type="hidden"])';
  var PANEL_ATTR = "data-dshm-security-panel";
  var STYLE_ATTR = "data-dshm-security-panel-style";
  var RUNTIME_VERSION_ATTR = "data-dshm-security-runtime-version";
  var LAUNCHER_DRAG_THRESHOLD = 7;
  var RESTART_GUIDE = "写入成功≠故障已修复：请划掉后台重新打开应用（冷重启）；重启前不要新建会话。";
  // 气泡外观偏好：只影响气泡外观与是否显示，不参与任何安全判定、备份/恢复或救援逻辑。
  // 仅保存到本机 Host 私有 bubble-ui.json（页面重载/冷重启恢复）；不使用浏览器持久化存储。
  var DEFAULT_BUBBLE_TEXT = "安全中心";
  var DEFAULT_BUBBLE_BG = "#1d232b";
  var DEFAULT_BUBBLE_FG = "#ffffff";
  var DEFAULT_BUBBLE_SCALE = 100;
  var BUBBLE_SCALE_MIN = 50;
  var BUBBLE_SCALE_MAX = 200;
  var BUBBLE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
  var BUBBLE_IMAGE_TYPES = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "image/gif": "GIF" };
  var BUBBLE_BG_PRESETS = ["#1d232b", "#ffffff", "#c4543a", "#2b8f68", "#2f6fed", "#7a4fd6", "#f3d19e", "#ff7ab6"];
  var BUBBLE_FG_PRESETS = ["#ffffff", "#1d232b", "#ffeebb", "#ffd6d6", "#d6f5ff", "#e8ffe8", "#ffd6f5", "#f3d19e"];

  function sanitizeBubbleText(value, fallback) {
    try {
      var text = String(value === undefined || value === null ? "" : value)
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) return fallback;
      return text.length > 12 ? text.slice(0, 12) : text;
    } catch (error) {
      return fallback;
    }
  }

  var uiPrefs = {
    hideBubble: true,
    text: DEFAULT_BUBBLE_TEXT,
    bg: DEFAULT_BUBBLE_BG,
    fg: DEFAULT_BUBBLE_FG,
    scale: DEFAULT_BUBBLE_SCALE
  };

  var model = {
    open: false,
    entryMode: "bubble",
    tab: "status",
    emergency: false,
    helpOpen: false,
    helpAutoOpenPending: false,
    focusSection: "",
    busy: false,
    data: null,
    status: "",
    tone: "",
    selectedEntry: "",
    selectedBackup: "",
    preview: null,
    jobTimer: null,
    jobAttempts: 0,
    jobFailures: 0,
    jobRequestInFlight: false,
    jobGeneration: 0,
    task: null,
    backupMessage: "", backupTone: "", previewView: false, restoreArmed: false,
    // r17 跨版本恢复：勾选与“二次确认”状态必须与具体 previewId/版本元组绑定；
    // 更换备份、重新预览或版本信息变化后立即清除。
    crossVersionAck: false, crossVersionAckKey: "",
    stateError: "", emergencyArmed: false,
    bgDraft: null, fgDraft: null, bgError: "", fgError: "",
    image: null, imageError: "", imageSeq: 0, imageBusy: false,
    imageReader: null, imageDecoder: null,
    prefsRevision: 0, prefsLoaded: false, prefsLoadPromise: null, prefsLoadSeq: 0,
    prefsLoadSettled: false, prefsLoadOk: false,
    prefsDirty: { text: false, bg: false, fg: false, scale: false, hideBubble: false, image: false },
    pendingStoredImage: null, storedImageToken: 0,
    prefsSaveTimer: null, prefsSaveInFlight: false, prefsSavePending: false, prefsSaveError: "",
    launcher: null,
    panel: null,
    sidebarEntry: null,
    sidebarObserver: null,
    edgeEntry: null,
    runtimeVersion: "",
    launcherPositioned: false,
    launcherCleanup: null
  };

  var SEC_TAB_SPECS = [
    ["rescue", "救援"],
    ["backup", "备份/恢复"],
    ["status", "状态/诊断"],
    ["help", "使用说明"],
    ["bubble", "气泡设置"]
  ];
  var SEC_TAB_MAP = { rescue: true, backup: true, status: true, help: true, bubble: true };

  function pageState() {
    try {
      var shared = window.__DSHM_PAGE_STATE__;
      if (shared && typeof shared.get === "function") return shared.get();
    } catch (error) {
      // fallthrough
    }
    return "unknown";
  }

  function isFailurePage() {
    return pageState() === "failure";
  }

  function rescueEntryActive() {
    try {
      return window.__DSHM_BOOT_RESCUE_ACTIVE__ === true;
    } catch (error) {
      return false;
    }
  }

  function request(method, path, body, timeoutMs) {
    var init = {
      method: method,
      cache: "no-store",
      credentials: "same-origin",
      headers: { "accept": "application/json" }
    };
    if (body !== undefined && body !== null) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    var controller = null;
    var timer = null;
    var limit = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : HEALTH_TIMEOUT_MS * 3;
    function clearTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
    try {
      if (typeof AbortController === "function") {
        controller = new AbortController();
        init.signal = controller.signal;
        timer = setTimeout(function () {
          timer = null;
          try { controller.abort(); } catch (_) { /* ignore */ }
        }, limit);
      }
    } catch (_) {
      controller = null;
    }
    var pending = fetch(API + path, init).then(function (response) {
      return response.text().then(function (text) {
        var payload = null;
        try { payload = text ? JSON.parse(text) : null; } catch (_) { payload = null; }
        if (!response.ok) {
          var error = new Error(payload && payload.error ? payload.error : "HTTP " + response.status);
          error.code = payload && payload.code ? payload.code : "HTTP_" + response.status;
          error.status = response.status;
          error.payload = payload;
          throw error;
        }
        if (!text || payload === null) {
          var protocolError = new Error("服务返回无法解析的数据");
          protocolError.code = "INVALID_RESPONSE";
          protocolError.status = response.status;
          throw protocolError;
        }
        return payload;
      });
    });
    return pending.then(function (value) {
      clearTimer();
      return value;
    }, function (error) {
      clearTimer();
      // 中止只表示“结果未知”，绝不能映射成容量超限/备份损坏/HASH 不匹配。
      if (error && (error.name === "AbortError" || error.code === "ABORT_ERR")) {
        var aborted = new Error("请求已中止：结果未知（Host 可能仍在处理；不代表备份损坏）");
        aborted.code = "REQUEST_ABORTED";
        aborted.status = 0;
        throw aborted;
      }
      throw error;
    });
  }

  function setStatus(text, tone) {
    model.status = String(text || "");
    model.tone = tone || "";
    renderStatusOnly();
  }

  function renderStatusOnly() {
    try {
      var node = document.querySelector("[" + PANEL_ATTR + '="status"]');
      if (!node) return;
      node.textContent = model.status;
      node.className = "dshm-sec-status" + (model.tone ? " dshm-sec-status-" + model.tone : "");
    } catch (error) {
      // ignore
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function button(label, options) {
    var opts = options || {};
    var node = el("button", "dshm-sec-btn" + (opts.primary ? " dshm-sec-btn-primary" : "") + (opts.danger ? " dshm-sec-btn-danger" : ""), label);
    node.type = "button";
    node.disabled = opts.disabled === true;
    if (opts.title) node.title = String(opts.title);
    if (typeof opts.onClick === "function" && opts.disabled !== true) {
      node.addEventListener("click", function () {
        try { opts.onClick(); } catch (error) { setStatus("操作异常：" + errorMessage(error), "error"); }
      });
    }
    return node;
  }

  function errorMessage(error) {
    try {
      return error && error.message ? String(error.message) : String(error);
    } catch (_) {
      return "未知错误";
    }
  }

  function ensureStyle() {
    try {
      if (document.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = document.createElement("style");
      style.setAttribute(STYLE_ATTR, "1");
      style.textContent = [
        ".dshm-sec-launcher{position:fixed;right:18px;bottom:18px;z-index:2147483000;border:1px solid rgba(0,0,0,.18);border-radius:999px;background:#1d232b;color:#fff;font:600 13px/1 system-ui,sans-serif;padding:11px 16px;box-shadow:0 6px 18px rgba(0,0,0,.22);cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}",
        ".dshm-sec-launcher:focus-visible{outline:3px solid #2f6fed;outline-offset:3px}",
        ".dshm-sec-launcher-dragging{cursor:grabbing;opacity:.92}",
        ".dshm-sec-overlay{position:fixed;inset:0;z-index:2147483001;background:rgba(15,20,26,.42);display:flex;align-items:stretch;justify-content:flex-end;padding:var(--dshm-decor-height,0px) 0 0 0;box-sizing:border-box}",
        ".dshm-sec-panel{width:min(480px,100vw);max-width:100vw;min-width:0;height:100%;max-height:none;box-sizing:border-box;display:flex;flex-direction:column;background:#fbfcfd;color:#1d232b;border-left:1px solid rgba(0,0,0,.14);box-shadow:-18px 0 48px rgba(0,0,0,.22);overflow:hidden;text-size-adjust:100%;-webkit-text-size-adjust:100%}",
        ".dshm-sec-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(0,0,0,.08);background:#fff;min-width:0}",
        ".dshm-sec-title{font:700 14px/1.3 system-ui,sans-serif;flex:1}",
        ".dshm-sec-title-row{display:flex;align-items:center;gap:8px}",
        ".dshm-sec-title-row>div:first-child{flex:1;font:700 15px/1.3 'HarmonyOS Sans',system-ui,sans-serif}",
        ".dshm-sec-sub{font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#6b7682}",
        ".dshm-sec-close{border:0;background:transparent;font-size:18px;line-height:1;cursor:pointer;color:#6b7682}",
        ".dshm-sec-tabs{display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(0,0,0,.08);background:#fff;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;min-width:0;max-width:100%;box-sizing:border-box;flex:0 0 auto;touch-action:pan-x;overscroll-behavior-x:contain}",
        ".dshm-sec-tabs::-webkit-scrollbar{display:none}",
        ".dshm-sec-tab{flex:0 0 auto;min-width:max-content;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:32px;border:1px solid rgba(0,0,0,.12);background:#f2f4f7;border-radius:999px;padding:6px 12px;font-weight:600;font-size:12px;font-family:'HarmonyOS Sans',system-ui,sans-serif;line-height:1.2;cursor:pointer;color:#33404d;white-space:nowrap;text-size-adjust:100%;-webkit-text-size-adjust:100%}",
        ".dshm-sec-tab.active{background:#1d232b;color:#fff;border-color:#1d232b}",
        ".dshm-sec-tab:focus-visible{outline:2px solid #2f6fed;outline-offset:2px}",
        ".dshm-sec-task-area{flex:0 0 auto;padding:0 14px;background:#fbfcfd}",
        ".dshm-sec-swatches{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 4px}",
        ".dshm-sec-swatch{width:30px;height:30px;padding:0;border:2px solid transparent;border-radius:8px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.14);cursor:pointer;touch-action:manipulation}",
        ".dshm-sec-swatch[aria-pressed='true']{border-color:#2f6fed;box-shadow:0 0 0 2px rgba(47,111,237,.32),inset 0 0 0 1px rgba(0,0,0,.14)}",
        ".dshm-sec-swatch:focus-visible{outline:2px solid #2f6fed;outline-offset:2px}",
        ".dshm-sec-hex{flex:0 1 120px;min-width:100px;height:34px;padding:0 9px;border:1px solid rgba(0,0,0,.16);border-radius:8px;background:#fff;color:#1d232b;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace}",
        ".dshm-sec-hex:focus{outline:2px solid #2f6fed;outline-offset:1px}",
        ".dshm-sec-error{flex:1 1 100%;color:#8a1f11;font:11.5px/1.4 'HarmonyOS Sans',system-ui,sans-serif}",
        ".dshm-sec-file{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
        ".dshm-sec-image-name{flex:1 1 100%;color:#56616d;font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;word-break:break-all}",
        ".dshm-sec-range{flex:1;min-width:160px;accent-color:#2f6fed}",
        ".dshm-sec-scale{min-width:44px;text-align:right;font:600 12px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#1d232b}",
        ".dshm-sec-body{padding:12px 14px;overflow-y:auto;overflow-x:hidden;min-width:0;max-width:100%;box-sizing:border-box;font:12px/1.55 system-ui,sans-serif}",
        ".dshm-sec-note{padding:9px 10px;border-radius:10px;background:#fff7e6;border:1px solid #f3d19e;color:#6b4a09;margin:0 0 10px;font-size:12px}",
        ".dshm-sec-note-error{background:#fff1f0;border-color:#ffb3a7;color:#8a1f11}",
        ".dshm-sec-note-ok{background:#f0f9f2;border-color:#b7e1c1;color:#1f5f33}",
        ".dshm-sec-card{border:1px solid rgba(0,0,0,.1);border-radius:12px;padding:10px 12px;margin-bottom:10px;background:#fff}",
        ".dshm-sec-section-title{display:flex;align-items:center;gap:7px;margin:4px 0 8px;font:700 12px/1.3 'HarmonyOS Sans',system-ui,sans-serif;color:#1d232b}",
        ".dshm-sec-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border:1px solid #b7e1c1;border-radius:999px;background:#f0f9f2;color:#1f5f33;font:600 10.5px/1.5 'HarmonyOS Sans',system-ui,sans-serif;white-space:nowrap}",
        ".dshm-sec-badge-emergency{border-color:#ffb3a7;background:#fff1f0;color:#8a1f11}",
        ".dshm-sec-badge-normal{border-color:#b7e1c1;background:#f0f9f2;color:#1f5f33}",
        ".dshm-sec-emergency-banner{margin:0 0 10px;padding:11px 12px;border:1px solid #ffb3a7;border-left:4px solid #c34a4a;border-radius:10px;background:#fff1f0;color:#8a1f11}",
        ".dshm-sec-emergency-banner strong{display:block;font-size:12.5px}",
        ".dshm-sec-emergency-banner span{display:block;margin-top:3px;font-size:11.5px;line-height:1.5}",
        ".dshm-sec-help{border:1px solid rgba(0,0,0,.12);border-radius:12px;background:#fff;margin-bottom:10px;overflow:hidden}",
        ".dshm-sec-help>summary{display:flex;align-items:center;gap:8px;list-style:none;cursor:pointer;padding:11px 12px;background:#f2f6fb;border-left:4px solid #1d232b;font:700 12.5px/1.3 'HarmonyOS Sans',system-ui,sans-serif;color:#1d232b}",
        ".dshm-sec-help>summary::-webkit-details-marker{display:none}",
        ".dshm-sec-help>summary:before{content:'?';display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:0 0 auto;border-radius:50%;background:#1d232b;color:#fff;font:700 11px/1 'HarmonyOS Sans',system-ui,sans-serif}",
        ".dshm-sec-help[open]>summary{border-bottom:1px solid rgba(0,0,0,.1)}",
        ".dshm-sec-help-body{padding:10px 13px 12px;font:12px/1.65 'HarmonyOS Sans',system-ui,sans-serif;color:#33404d}",
        ".dshm-sec-help-body h4{margin:11px 0 3px;font:700 12px/1.4 'HarmonyOS Sans',system-ui,sans-serif;color:#1d232b}",
        ".dshm-sec-help-body h4:first-child{margin-top:0}",
        ".dshm-sec-help-body p{margin:3px 0}",
        ".dshm-sec-help-body ol,.dshm-sec-help-body ul{margin:4px 0;padding-left:19px}",
        ".dshm-sec-help-body li{margin:2px 0}",
        ".dshm-sec-hint{color:#6b7682}",
        ".dshm-sec-details{margin-top:8px;border:1px solid rgba(0,0,0,.1);border-radius:8px;background:#f8fafc;overflow:hidden}",
        ".dshm-sec-details>summary{cursor:pointer;padding:7px 9px;font:600 11.5px/1.4 'HarmonyOS Sans',system-ui,sans-serif;color:#33404d;list-style:none}",
        ".dshm-sec-details>summary::-webkit-details-marker{display:none}",
        ".dshm-sec-details>summary:before{content:'▸ ';color:#6b7682}",
        ".dshm-sec-details[open]>summary:before{content:'▾ '}",
        ".dshm-sec-details-body{padding:0 9px 9px}",
        ".dshm-sec-pre{margin:6px 0 0;padding:8px;border-radius:7px;background:#eef2f6;color:#33404d;font:11px/1.55 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow:auto}",
        ".dshm-sec-field{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}",
        ".dshm-sec-field>label{min-width:80px;font-weight:600}",
        ".dshm-sec-input{flex:1;min-width:130px;height:34px;padding:0 9px;border:1px solid rgba(0,0,0,.16);border-radius:8px;background:#fff;color:#1d232b;font:12px/1.4 'HarmonyOS Sans',system-ui,sans-serif}",
        ".dshm-sec-input:focus{outline:2px solid #1d232b;outline-offset:1px}",
        ".dshm-sec-bubble-preview{display:inline-flex;align-items:center;justify-content:center;min-width:88px;min-height:36px;padding:9px 15px;border-radius:999px;border:1px solid rgba(0,0,0,.18);font:600 12.5px/1 'HarmonyOS Sans',system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.18)}",
        ".dshm-sec-switch{display:inline-flex;align-items:center;gap:8px;font-weight:600}",
        ".dshm-sec-nav-entry{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;margin-top:2px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#1d232b);font:600 13px/1.2 'HarmonyOS Sans',system-ui,sans-serif;cursor:pointer;text-align:left;box-sizing:border-box}",
        ".dshm-sec-nav-entry:hover{background:var(--dsw-alias-interactive-bg-secondary-hover,rgba(0,0,0,.06))}",
        ".dshm-sec-nav-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#1d232b);outline-offset:2px}",
        ".dshm-sec-nav-entry .dshm-sec-nav-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:0 0 auto}",
        ".dshm-sec-nav-entry .dshm-sec-nav-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
        ".dshm-sec-nav-entry.dshm-sec-nav-narrow{justify-content:center;padding:0;margin-top:4px}",
        ".dshm-sec-nav-entry.dshm-sec-nav-narrow .dshm-sec-nav-label{display:none}",
        ".dshm-sec-edge-entry{position:fixed;right:0;top:42%;z-index:2147482998;writing-mode:vertical-rl;text-orientation:upright;letter-spacing:.12em;padding:12px 7px;border:1px solid rgba(0,0,0,.18);border-right:0;border-radius:10px 0 0 10px;background:#1d232b;color:#fff;font:600 12px/1 'HarmonyOS Sans',system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.22);cursor:pointer}",
        "@media(max-width:560px){.dshm-sec-panel{width:100%;border-left:0}}",
        ".dshm-sec-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}",
        ".dshm-sec-btn{border:1px solid rgba(0,0,0,.16);background:#fff;border-radius:8px;padding:7px 11px;font:600 12px system-ui,sans-serif;cursor:pointer;color:#26313c}",
        ".dshm-sec-btn:disabled{opacity:.45;cursor:not-allowed}",
        ".dshm-sec-btn-primary{background:#1d232b;color:#fff;border-color:#1d232b}",
        ".dshm-sec-btn-danger{background:#fff1f0;color:#8a1f11;border-color:#ffb3a7}",
        ".dshm-sec-list{margin:0;padding:0;list-style:none;max-height:220px;overflow:auto}",
        ".dshm-sec-item{display:flex;gap:8px;align-items:flex-start;padding:7px 6px;border-radius:8px}",
        ".dshm-sec-item:nth-child(odd){background:#f6f8fa}",
        ".dshm-sec-mono{font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#56616d;word-break:break-all}",
        ".dshm-sec-status{min-height:18px;margin-top:8px;font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#56616d;white-space:pre-wrap}",
        ".dshm-sec-status-error{color:#8a1f11}",".dshm-sec-status-ok{color:#1f5f33}",
        ".dshm-sec-checkbox{margin-top:2px}",
        ".dshm-sec-selectable{cursor:pointer;transition:background .15s ease,border-color .15s ease}.dshm-sec-selectable:hover{background:#eef3f8}.dshm-sec-selectable:active{background:#e4ebf2}.dshm-sec-selectable:focus-visible{outline:2px solid #1d232b;outline-offset:2px}.dshm-sec-selectable.dshm-sec-selected{background:#e8f0f8;border:1px solid #8fb4d6}.dshm-sec-selectable[aria-disabled='true']{cursor:not-allowed;opacity:.55}",
        ".dbk-job{margin:10px 0;padding:11px 12px;border:1px solid rgba(0,0,0,.12);border-radius:12px;background:#fff}",
        ".dbk-job-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font:700 12px system-ui,sans-serif}.dbk-job-phase{color:#6b7682;font:500 11px system-ui,sans-serif;white-space:nowrap}",
        ".dbk-bar{height:7px;margin-top:8px;overflow:hidden;border-radius:999px;background:#e6eaef}.dbk-bar-inner{height:100%;width:0;border-radius:inherit;background:#1d232b;transition:width .2s ease}",
        ".dbk-bar.dbk-indeterminate .dbk-bar-inner{width:35%!important;animation:dbk-indeterminate 1.15s ease-in-out infinite}",
        ".dbk-job-message{margin-top:7px;color:#56616d;font:11.5px/1.5 system-ui,sans-serif;word-break:break-word}.dbk-job-result{margin-top:7px;padding-top:7px;border-top:1px solid #e6eaef;color:#26313c;font:11.5px/1.55 system-ui,sans-serif;word-break:break-word}.dbk-job-error{color:#8a1f11}",
        "@keyframes dbk-indeterminate{0%{transform:translateX(-110%)}50%{transform:translateX(140%)}100%{transform:translateX(-110%)}}",
        "@media(prefers-reduced-motion:reduce){.dbk-bar.dbk-indeterminate .dbk-bar-inner{animation:none;width:100%!important;opacity:.55}}"
      ].join("\n");
      document.head.appendChild(style);
    } catch (error) {
      // ignore
    }
  }

  function normalizeRuntimeVersion(payload) {
    try {
      if (!payload || typeof payload !== "object" || payload.ok !== true) return "";
      var value = payload.version;
      if (typeof value !== "string") return "";
      value = value.trim();
      if (value.length === 0 || value.length > 120) return "";
      return value;
    } catch (error) {
      return "";
    }
  }

  function renderRuntimeVersion() {
    try {
      var node = model.panel && model.panel.versionNode;
      if (node) node.textContent = "运行版本：" + (model.runtimeVersion || "未知");
    } catch (error) {
      // ignore
    }
  }

  function setRuntimeVersion(value) {
    model.runtimeVersion = typeof value === "string" ? value : "";
    renderRuntimeVersion();
  }

  function launcherVisible() {
    return model.launcher && model.launcher.parentNode;
  }

  function viewportSize() {
    var width = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
    var height = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
    return { width: width, height: height };
  }

  function clampLauncherPosition(left, top, width, height) {
    var viewport = viewportSize();
    var maxLeft = Math.max(0, viewport.width - width);
    var maxTop = Math.max(0, viewport.height - height);
    return {
      left: Math.min(Math.max(0, left), maxLeft),
      top: Math.min(Math.max(0, top), maxTop)
    };
  }

  function setLauncherPosition(node, left, top) {
    node.style.left = Math.round(left) + "px";
    node.style.top = Math.round(top) + "px";
    node.style.right = "auto";
    node.style.bottom = "auto";
    model.launcherPositioned = true;
  }

  function clampCurrentLauncher() {
    try {
      if (!model.launcher || !model.launcherPositioned) return;
      var rect = model.launcher.getBoundingClientRect();
      var position = clampLauncherPosition(rect.left, rect.top, rect.width, rect.height);
      setLauncherPosition(model.launcher, position.left, position.top);
    } catch (error) {
      // ignore
    }
  }

  // 气泡外观只写行内样式/文本，不改变点击行为、拖拽和入口逻辑。
  function bubbleScale() {
    var value = Number(uiPrefs.scale);
    if (!isFinite(value)) value = DEFAULT_BUBBLE_SCALE;
    if (value < BUBBLE_SCALE_MIN) value = BUBBLE_SCALE_MIN;
    if (value > BUBBLE_SCALE_MAX) value = BUBBLE_SCALE_MAX;
    return value / 100;
  }

  function applyLauncherAppearance(node) {
    if (!node) return;
    try {
      var scale = bubbleScale();
      node.style.boxSizing = "border-box";
      node.style.overflow = "hidden";
      node.setAttribute("aria-label", uiPrefs.text);
      node.title = uiPrefs.text;
      if (model.image) {
        // 图片模式：透明、无相框、等比 contain；不叠加文字。
        node.textContent = "";
        node.style.color = "transparent";
        node.style.background = "transparent";
        node.style.backgroundImage = 'url("' + model.image.url + '")';
        node.style.backgroundSize = "contain";
        node.style.backgroundPosition = "center";
        node.style.backgroundRepeat = "no-repeat";
        node.style.backgroundOrigin = "border-box";
        node.style.backgroundClip = "border-box";
        node.style.border = "0";
        node.style.borderRadius = "0";
        node.style.boxShadow = "none";
        node.style.backdropFilter = "none";
        node.style.filter = "none";
        node.style.overflow = "visible";
        node.style.minWidth = "0";
        node.style.minHeight = "0";
        node.style.width = Math.round(48 * scale) + "px";
        node.style.height = Math.round(48 * scale) + "px";
        node.style.padding = "0";
        node.style.fontSize = "0";
        node.style.lineHeight = "0";
      } else {
        node.textContent = uiPrefs.text;
        node.style.backgroundImage = "none";
        node.style.background = uiPrefs.bg;
        node.style.color = uiPrefs.fg;
        node.style.width = "";
        node.style.height = "";
        node.style.minWidth = "";
        node.style.minHeight = Math.round(36 * scale) + "px";
        node.style.padding = Math.round(11 * scale) + "px " + Math.round(16 * scale) + "px";
        node.style.fontSize = Math.round(13 * scale * 10) / 10 + "px";
        node.style.lineHeight = "1";
        node.style.borderRadius = "999px";
        node.style.border = "1px solid rgba(0,0,0,.18)";
        node.style.boxShadow = "";
        node.style.backdropFilter = "";
        node.style.filter = "";
        node.style.backgroundOrigin = "";
        node.style.backgroundClip = "";
        node.style.overflow = "";
      }
    } catch (error) {
      // ignore
    }
  }

  function setLauncherHidden(hidden) {
    uiPrefs.hideBubble = hidden === true;
    markUiPrefsChanged("hideBubble");
    if (uiPrefs.hideBubble) {
      removeLauncher();
      removeEdgeEntry();
    } else {
      showLauncher();
    }
    ensureSidebarEntry();
    renderBubbleSettingsOnly();
  }

  function showLauncher() {
    try {
      if (pageState() !== "healthy" || rescueEntryActive()) return;
      if (uiPrefs.hideBubble === true) return;
      if (launcherVisible()) return;
      ensureStyle();
      var node = el("button", "dshm-sec-launcher", uiPrefs.text);
      node.type = "button";
      node.setAttribute("data-dshm-security-launcher", "1");
      applyLauncherAppearance(node);
      var suppressClick = false;
      var activePointer = null;

      function onViewportChange() {
        clampCurrentLauncher();
      }

      function releasePointerCapture(pointerId) {
        try {
          if (node.hasPointerCapture && node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
        } catch (error) {
          // ignore
        }
      }

      function finishPointer(event) {
        if (!activePointer || !event || event.pointerId !== activePointer.pointerId) return;
        var moved = activePointer.moved;
        activePointer = null;
        releasePointerCapture(event.pointerId);
        try { node.classList.remove("dshm-sec-launcher-dragging"); } catch (error) { /* ignore */ }
        if (moved) suppressClick = true;
      }

      node.addEventListener("click", function (event) {
        if (suppressClick && event && event.detail > 0) {
          suppressClick = false;
          return;
        }
        suppressClick = false;
        openPanel({ mode: "bubble" });
      });

      node.addEventListener("pointerdown", function (event) {
        try {
          if (activePointer) return;
          if (!event.isPrimary) return;
          if (event.pointerType === "mouse" && event.button !== 0) return;
          suppressClick = false;
          var rect = node.getBoundingClientRect();
          activePointer = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startLeft: rect.left,
            startTop: rect.top,
            moved: false
          };
          if (node.setPointerCapture) node.setPointerCapture(event.pointerId);
        } catch (error) {
          activePointer = null;
        }
      });

      node.addEventListener("pointermove", function (event) {
        try {
          if (!activePointer || event.pointerId !== activePointer.pointerId) return;
          var dx = event.clientX - activePointer.startX;
          var dy = event.clientY - activePointer.startY;
          if (!activePointer.moved && (dx * dx + dy * dy) < (LAUNCHER_DRAG_THRESHOLD * LAUNCHER_DRAG_THRESHOLD)) return;
          if (!activePointer.moved) {
            activePointer.moved = true;
            node.classList.add("dshm-sec-launcher-dragging");
          }
          var position = clampLauncherPosition(activePointer.startLeft + dx, activePointer.startTop + dy, node.offsetWidth, node.offsetHeight);
          setLauncherPosition(node, position.left, position.top);
          if (event.cancelable) event.preventDefault();
        } catch (error) {
          // ignore
        }
      });

      node.addEventListener("pointerup", finishPointer);
      node.addEventListener("pointercancel", function (event) {
        try {
          if (activePointer && event && event.pointerId === activePointer.pointerId) {
            suppressClick = true;
            finishPointer(event);
          }
        } catch (error) {
          // ignore
        }
      });
      node.addEventListener("lostpointercapture", function (event) {
        try {
          if (activePointer && event && event.pointerId === activePointer.pointerId) finishPointer(event);
        } catch (error) {
          // ignore
        }
      });

      window.addEventListener("resize", onViewportChange);
      window.addEventListener("orientationchange", onViewportChange);
      model.launcherCleanup = function () {
        try {
          if (activePointer) {
            releasePointerCapture(activePointer.pointerId);
            activePointer = null;
          }
          node.classList.remove("dshm-sec-launcher-dragging");
        } catch (error) {
          // ignore
        }
        try { window.removeEventListener("resize", onViewportChange); } catch (error) { /* ignore */ }
        try { window.removeEventListener("orientationchange", onViewportChange); } catch (error) { /* ignore */ }
      };
      document.body.appendChild(node);
      model.launcher = node;
      model.launcherPositioned = false;
    } catch (error) {
      // ignore
    }
  }

  function openPanel(options) {
    var opts = options || {};
    try {
      var wasOpen = model.open === true;
      if (opts.mode === "sidebar") model.entryMode = "sidebar";
      else if (opts.mode === "bubble") model.entryMode = "bubble";
      // 真实异常（失败页/救援已挂载）或多入口显式要求时进入紧急救援态。
      model.emergency = opts.emergency === true || isFailurePage() || rescueEntryActive();
      if (!wasOpen) {
        // 正常态默认进入“状态/诊断”，真实紧急态默认进入“救援”。
        model.tab = model.emergency ? "rescue" : "status";
        model.helpOpen = opts.openHelp === true;
        // 紧急说明只在“首次进入紧急态”自动展开一次；之后由用户手动控制。
        model.helpAutoOpenPending = model.emergency === true;
      }
      if (opts.section === "backup") model.tab = "backup";
      else if (opts.section === "status") model.tab = "status";
      else if (opts.section === "help") model.tab = "help";
      else if (opts.section === "bubble") model.tab = "bubble";
      else if (opts.section === "rescue") model.tab = "rescue";
      model.focusSection = typeof opts.section === "string" ? opts.section : "";
      ensureStyle();
      if (!model.panel) buildPanel();
      if (!model.open) {
        model.open = true;
        document.body.appendChild(model.panel.overlay);
      }
      renderPanel();
      refreshState();
      focusPanelSection(model.focusSection);
    } catch (error) {
      // ignore
    }
  }

  function focusPanelSection(section) {
    if (!section || !model.panel || !model.panel.body) return;
    try {
      var node = model.panel.body.querySelector('[data-section="' + section + '"]');
      if (node && typeof node.scrollIntoView === "function") {
        node.scrollIntoView({ block: "start" });
      }
    } catch (error) {
      // ignore
    }
  }

  function closePanel() {
    try {
      model.open = false;
      model.helpOpen = false;
      model.helpAutoOpenPending = false;
      model.bgDraft = null;
      model.fgDraft = null;
      model.bgError = "";
      model.fgError = "";
      stopJobPolling();
      if (model.panel && model.panel.overlay && model.panel.overlay.parentNode) {
        model.panel.overlay.parentNode.removeChild(model.panel.overlay);
      }
    } catch (error) {
      // ignore
    }
  }

  function buildPanel() {
    var overlay = el("div", "dshm-sec-overlay");
    var panel = el("div", "dshm-sec-panel");
    var head = el("div", "dshm-sec-head");
    var titles = el("div", "dshm-sec-title");
    var titleRow = el("div", "dshm-sec-title-row");
    var title = el("div", "", "DSHM 安全中心");
    var badge = el("span", "dshm-sec-badge dshm-sec-badge-normal", "正常");
    badge.setAttribute("data-role", "state-badge");
    titleRow.appendChild(title);
    titleRow.appendChild(badge);
    var sub = el("div", "dshm-sec-sub", "状态 / 诊断 · 备份 / 恢复 · 使用说明");
    var runtimeVersion = el("div", "dshm-sec-sub", "运行版本：未知");
    runtimeVersion.setAttribute(RUNTIME_VERSION_ATTR, "1");
    titles.appendChild(titleRow);
    titles.appendChild(sub);
    titles.appendChild(runtimeVersion);
    var close = el("button", "dshm-sec-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "关闭");
    close.addEventListener("click", closePanel);
    head.appendChild(titles);
    head.appendChild(close);

    var tabs = el("div", "dshm-sec-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "安全中心");
    var tabNodes = {};
    var tabButtons = [];
    for (var tabIndex = 0; tabIndex < SEC_TAB_SPECS.length; tabIndex += 1) {
      (function (key, label, index) {
        var tab = el("button", "dshm-sec-tab", label);
        tab.type = "button";
        tab.setAttribute("role", "tab");
        tab.setAttribute("data-tab", key);
        tab.setAttribute("id", "dshm-sec-tab-" + key);
        tab.setAttribute("aria-controls", "dshm-sec-panel-" + key);
        tab.setAttribute("aria-selected", "false");
        tab.tabIndex = -1;
        tab.addEventListener("click", function () {
          model.tab = key;
          renderPanel();
        });
        tab.addEventListener("keydown", function (event) {
          var next = -1;
          if (event.key === "ArrowRight") next = (index + 1) % tabButtons.length;
          else if (event.key === "ArrowLeft") next = (index - 1 + tabButtons.length) % tabButtons.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabButtons.length - 1;
          if (next < 0) return;
          if (event.preventDefault) event.preventDefault();
          model.tab = SEC_TAB_SPECS[next][0];
          renderPanel();
          try { tabButtons[next].focus(); } catch (error) { /* ignore */ }
        });
        tabs.appendChild(tab);
        tabNodes[key] = tab;
        tabButtons.push(tab);
      })(SEC_TAB_SPECS[tabIndex][0], SEC_TAB_SPECS[tabIndex][1], tabIndex);
    }

    var body = el("div", "dshm-sec-body");
    body.setAttribute("role", "tabpanel");
    body.setAttribute("tabindex", "0");
    var status = el("div", "dshm-sec-status");
    status.setAttribute(PANEL_ATTR, "status");
    var taskArea = el("div", "dshm-sec-task-area");

    panel.appendChild(head);
    panel.appendChild(tabs);
    panel.appendChild(status);
    panel.appendChild(body);
    panel.appendChild(taskArea);
    overlay.appendChild(panel);
    overlay.addEventListener("click", function (event) {
      if (event && event.target === overlay) closePanel();
    });
    model.panel = { overlay: overlay, panel: panel, tabs: tabNodes, tabButtons: tabButtons, body: body, status: status, taskArea: taskArea, versionNode: runtimeVersion, badge: badge };
    renderRuntimeVersion();
  }

  function refreshStateIfNeeded() {
    if (model.open && !model.data) refreshState();
  }

  function refreshState() {
    if (!model.open) return Promise.resolve();
    return request("GET", "/state").then(function (payload) {
      model.data = payload || {};
      model.stateError = "";
      var currentBackup = backupState();
      // 刷新时先做任务身份归一化（不接管旧 done job 污染新 submitting 任务），再渲染。
      reconcileTaskWithJob(currentBackup && currentBackup.job, { allowAdopt: true });
      renderPanel();
      // 重新打开/手动刷新时：Host 有运行中任务，或本地仍持有已绑定 jobId 的 pending 任务
      // （Host 可能还没切到新 job）都要继续轮询；已有计时器/在途请求时不建第二条链。
      var pendingBoundTask = !!(model.task && model.task.jobId && (model.task.state === "running" || model.task.state === "submitting" || model.task.state === "timeout"));
      var hostRunning = !!(currentBackup && currentBackup.job && currentBackup.job.running === true);
      if ((hostRunning || pendingBoundTask) && !model.jobTimer && !model.jobRequestInFlight) startJobPolling();
      return payload;
    }).catch(function (error) {
      model.data = null;
      model.stateError = errorMessage(error);
      renderPanel();
      setStatus("状态读取失败：" + model.stateError, "error");
    });
  }

  function backupState() {
    var data = model.data || {};
    return data.backup && typeof data.backup === "object" ? data.backup : null;
  }

  function jobRunning(job) {
    return !!(job && job.running === true);
  }

  function taskBusy() {
    try {
      if (model.busy) return true;
      if (model.task && (model.task.state === "submitting" || model.task.state === "running")) return true;
      return jobRunning(backupState() && backupState().job);
    } catch (error) {
      return true;
    }
  }

  function taskPercent(job) {
    try {
      if (!job || typeof job.percent !== "number" || !isFinite(job.percent)) return null;
      return Math.max(0, Math.min(100, Math.round(job.percent)));
    } catch (error) {
      return null;
    }
  }

  function formatSize(value) {
    try {
      var n = Number(value);
      if (!isFinite(n) || n < 0) return "";
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
      return (n / (1024 * 1024)).toFixed(1) + " MiB";
    } catch (error) {
      return "";
    }
  }

  function jobStageLabel(phase) {
    var value = typeof phase === "string" ? phase : "";
    if (value === "queued") return "排队";
    if (value === "finalizing") return "收尾中";
    if (value === "scanning") return "扫描会话/目录";
    if (value === "staging") return "暂存与校验";
    if (value === "packing") return "打包 ZIP";
    if (value === "verifying" || value === "verify") return "写后校验";
    if (value === "applying") return "应用/复验";
    if (value === "done" || value === "completed") return "已完成";
    if (value === "failed" || value === "error") return "失败";
    return "";
  }

  function taskPhaseLabel(task) {
    if (!task) return "";
    if (task.state === "submitting") return "正在提交";
    if (task.state === "done") return "已完成";
    if (task.state === "failed") {
      var failedStage = jobStageLabel(task.failedPhase);
      return failedStage ? "失败于" + failedStage : "失败";
    }
    if (task.state === "timeout") return "已停止自动刷新";
    var stage = jobStageLabel(task.phase);
    if (stage) return stage;
    return "阶段未知";
  }

  function taskResultText(task) {
    if (!task) return "";
    if (task.state === "failed") {
      var details = [];
      if (task.kind === "verify" && task.verify && Array.isArray(task.verify.errors) && task.verify.errors.length > 0) {
        details.push(task.verify.errors.slice(0, 5).join("；"));
      }
      if (task.error && task.error.reportText) details.push(String(task.error.reportText));
      return details.join("\n");
    }
    // timeout 固定提示只由 message 显示一次；result 返回空，避免同一句重复。
    if (task.state === "timeout") return "";
    if (task.state !== "done") return "";
    if (task.kind === "verify") {
      var verdict = task.verify || {};
      if (verdict.ok === true) return "校验通过：备份包可读，SHA-256 与清单一致。";
      var verifyErrors = Array.isArray(verdict.errors) ? verdict.errors.slice(0, 5).join("；") : "";
      return "校验未通过（完整性失败）：文件可能损坏或与清单不一致。" + (verifyErrors ? "\n" + verifyErrors : "");
    }
    if (task.kind === "inspect") return "只读预览已生成，尚未写入目标。";
    if (task.kind === "restore") return "恢复已完成。必须立即冷重启；冷重启前不要新建会话、工作区或修改工作区文件。";
    if (task.kind === "manual" || task.kind === "emergency" || task.kind === "baseline") {
      var r = task.result || {};
      var name = String(r.name || r.file || "").split("/").pop();
      var parts = [];
      if (name) parts.push("文件：" + name);
      if (r.size) parts.push("大小：" + formatSize(r.size));
      if (r.sha256) parts.push("SHA-256：" + String(r.sha256).slice(0, 16) + "…");
      return "备份已完成" + (parts.length ? "（" + parts.join(" · ") + "）" : "") + "。请妥善保管，不要上传公开仓库或对话。";
    }
    return task.message || "已完成。";
  }

  function escapeText(value) {
    try {
      return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (character) {
        return character === "&" ? "&amp;" : character === "<" ? "&lt;" : character === ">" ? "&gt;" : character === '"' ? "&quot;" : "&#39;";
      });
    } catch (error) {
      return "";
    }
  }

  function jobKindLabel(kind) {
    if (kind === "restore") return "恢复";
    if (kind === "emergency") return "紧急备份";
    if (kind === "baseline") return "基线备份";
    if (kind === "verify") return "校验备份";
    if (kind === "inspect") return "检查/预览";
    return "手动备份";
  }

  var BACKUP_TASK_KINDS = { manual: true, baseline: true, emergency: true, verify: true, inspect: true, restore: true };

  function isBackupTaskKind(kind) {
    return !!(kind && BACKUP_TASK_KINDS[kind] === true);
  }

  function taskKindFromJob(job) {
    if (!job) return "manual";
    if (job.kind === "restore" || job.kind === "emergency" || job.kind === "baseline" || job.kind === "verify" || job.kind === "inspect") return job.kind;
    return "manual";
  }

  /** 把 Host job 的状态归一化到 task；只由 reconcile 调用，不在 render 中改名。 */
  function applyJobToTask(task, job) {
    if (!task || !job) return;
    task.jobId = job.id;
    task.phase = job.phase ? String(job.phase) : "";
    task.failedPhase = job.failedPhase ? String(job.failedPhase) : "";
    task.percent = taskPercent(job);
    task.message = job.message ? String(job.message) : (job.error ? errorMessage(job.error) : "等待 Host 任务状态…");
    task.result = job.result || null;
    task.error = job.error || null;
    task.jobWarnings = Array.isArray(job.warnings) ? job.warnings : [];
    if (job.phase === "done" || job.phase === "completed") task.state = "done";
    else if (job.phase === "failed" || job.phase === "error" || job.error) task.state = "failed";
    else task.state = "running";
    // 只读任务结果 → 前端状态；保持“执行失败”与“完整性失败”区分。
    if (job.phase === "done" && job.result) {
      if (job.kind === "verify" && job.result.verify) {
        task.verify = job.result.verify;
        task.state = job.result.verify.ok === true ? "done" : "failed";
        task.message = job.result.verify.ok === true ? "校验通过" : "校验未通过（完整性失败，文件可能损坏或与清单不一致）";
      } else if (job.kind === "inspect" && job.result.preview && job.result.previewId) {
        model.preview = job.result.preview;
        model.preview.previewId = job.result.previewId;
        model.previewFile = String(job.result.preview.file || model.previewFile || "");
        model.previewView = true;
        model.restoreArmed = false;
        // 每次重新预览都清除旧勾选/旧二次确认（即便 previewId 字符串巧合相同）。
        model.crossVersionAck = false;
        model.crossVersionAckKey = "";
      }
    }
    if (job.error && job.error.code === "REQUEST_ABORTED") {
      task.state = "failed";
      task.message = "请求中止：结果未知（不代表备份损坏）；Host 任务可能仍在处理。";
    }
  }

  function makeTaskFromJob(job) {
    var kind = taskKindFromJob(job);
    var task = { label: jobKindLabel(job.kind), kind: kind, state: "running", jobId: job.id };
    applyJobToTask(task, job);
    return task;
  }

  /**
   * 任务身份绑定：pending 任务只能被相同 jobId 的 Host job 更新；旧 done/failed job
   * 不得覆盖新 submitting/running 任务。非同源 rescue/disable/rollback 不被 backup job 覆盖。
   * allowAdopt 仅用于刷新/首次打开：无任务、或上一个已完成任务且 Host 有新的 running 任务时
   * 明确收养并写入 jobId。
   */
  function reconcileTaskWithJob(job, options) {
    if (!job) return;
    var allowAdopt = !!(options && options.allowAdopt === true);
    var task = model.task;
    if (!task) {
      if (allowAdopt) model.task = makeTaskFromJob(job);
      return;
    }
    if (!isBackupTaskKind(task.kind)) return; // rescue/disable/rollback 不归 backup job 管
    var pending = task.state === "submitting" || task.state === "running";
    if (pending) {
      // POST 尚未返回 jobId：不得让任何旧 job 提前映射为 done/failed。
      if (!task.jobId) return;
      if (task.jobId !== job.id) return;
      applyJobToTask(task, job);
      return;
    }
    if (task.state === "timeout") {
      if (task.jobId && task.jobId === job.id) applyJobToTask(task, job);
      return;
    }
    // 上一个任务已 done；只有明确允许收养且 Host 有新的 running 任务时才收养。
    if (allowAdopt && task.state === "done" && job.running === true && job.id !== task.jobId) {
      model.task = makeTaskFromJob(job);
    }
  }

  function renderTaskCard(body) {
    var backup = backupState();
    if (!model.task) return;
    var task = model.task;
    var pct = task.percent;
    var hasPct = typeof pct === "number" && isFinite(pct);
    var terminal = task.state === "failed" || task.state === "timeout";
    // 失败/超时后停止不确定进度动画；有真实百分比则静态保留，并明确“失败于某阶段”。
    var bar = hasPct || terminal
      ? '<div class="dbk-bar" role="progressbar" aria-label="任务进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + (hasPct ? pct : 0) + '"><div class="dbk-bar-inner" style="width:' + (hasPct ? pct : 0) + '%"></div></div>'
      : '<div class="dbk-bar dbk-indeterminate" role="progressbar" aria-label="任务处理中"><div class="dbk-bar-inner"></div></div>';
    var message = task.message || "";
    if (task.state === "failed" && !message) message = "任务失败，请查看错误详情。";
    if (task.state === "timeout" && !message) message = "已停止自动刷新；Host 任务可能仍在处理，请手动刷新状态。";
    // failed/timeout 也渲染详情：verify 完整性失败会被映射为 failed，
    // 不能因为只看 done 而把后端具体错误（如 synthetic SHA mismatch）隐藏掉。
    var result = task.state === "done" || task.state === "failed" || task.state === "timeout" ? taskResultText(task) : "";
    // 完成状态也必须展示 job.warnings（例如 verify 结果已得到但 state.json 保存失败），
    // 不能只把 stateWarning 留在 task.result 里让前端永远不读。
    if ((task.state === "done" || terminal) && Array.isArray(task.jobWarnings) && task.jobWarnings.length > 0) {
      message += (message ? "\n" : "") + task.jobWarnings.join("\n");
    }
    var tone = task.state === "failed" || task.state === "timeout" ? " dbk-job-error" : "";
    var card = el("div", "dshm-sec-card dbk-job" + tone);
    card.setAttribute("data-role", "job-card");
    card.innerHTML = '<div class="dbk-job-title"><span>' + escapeText(task.label || "任务") + '</span><span class="dbk-job-phase">' + escapeText(taskPhaseLabel(task)) + (hasPct ? " · " + pct + "%" : "") + '</span></div>' + bar +
      (message ? '<div class="dbk-job-message">' + escapeText(message) + '</div>' : "") +
      (result ? '<div class="dbk-job-result">' + escapeText(result) + '</div>' : "");
    var hostJob = backup && backup.job && task.jobId && backup.job.id === task.jobId ? backup.job : null;
    if (hostJob) {
      var metaParts = [];
      if (hostJob.startedAt) metaParts.push("开始时间：" + fmtTimeText(hostJob.startedAt));
      if (hostJob.id) metaParts.push("任务号 " + String(hostJob.id).slice(0, 8));
      if (metaParts.length) card.appendChild(el("div", "dbk-job-meta", metaParts.join(" · ")));
    }
    body.appendChild(card);
  }

  function setTask(task) {
    model.task = task || null;
    renderPanel();
  }

  function capturePanelFocus() {
    try {
      var active = document.activeElement;
      if (!active || !model.panel || !model.panel.panel.contains(active)) return null;
      var act = active.getAttribute ? active.getAttribute("data-act") : null;
      if (!act) return null;
      return {
        act: act,
        value: typeof active.value === "string" ? active.value : null,
        start: typeof active.selectionStart === "number" ? active.selectionStart : null,
        end: typeof active.selectionEnd === "number" ? active.selectionEnd : null
      };
    } catch (error) {
      return null;
    }
  }

  function restorePanelFocus(snapshot) {
    if (!snapshot || !model.panel) return;
    try {
      var node = model.panel.panel.querySelector('[data-act="' + snapshot.act + '"]');
      if (!node) return;
      if (snapshot.value !== null && typeof node.value === "string" && node.value !== snapshot.value) node.value = snapshot.value;
      if (typeof node.focus === "function") node.focus();
      if (snapshot.start !== null && snapshot.end !== null && typeof node.setSelectionRange === "function") {
        node.setSelectionRange(snapshot.start, snapshot.end);
      }
    } catch (error) {
      // ignore
    }
  }

  function updateTabUI(tab) {
    try {
      var buttons = model.panel.tabButtons || [];
      var activeButton = null;
      for (var i = 0; i < buttons.length; i += 1) {
        var key = buttons[i].getAttribute("data-tab");
        var active = key === tab;
        buttons[i].className = "dshm-sec-tab" + (active ? " active" : "");
        buttons[i].setAttribute("aria-selected", active ? "true" : "false");
        buttons[i].tabIndex = active ? 0 : -1;
        if (active) activeButton = buttons[i];
      }
      if (activeButton && typeof activeButton.scrollIntoView === "function") {
        activeButton.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      var body = model.panel.body;
      body.setAttribute("id", "dshm-sec-panel-" + tab);
      body.setAttribute("aria-labelledby", "dshm-sec-tab-" + tab);
      body.setAttribute("data-tab", tab);
    } catch (error) {
      // ignore
    }
  }

  function renderPanel() {
    var focusSnapshot = capturePanelFocus();
    try {
      if (!model.panel) return;
      var emergency = model.emergency === true;
      if (!SEC_TAB_MAP[model.tab]) model.tab = emergency ? "rescue" : "status";
      var tab = model.tab;
      try {
        model.panel.panel.setAttribute("data-mode", emergency ? "emergency" : "normal");
        if (model.panel.badge) {
          model.panel.badge.textContent = emergency ? "紧急救援" : "正常";
          model.panel.badge.className = "dshm-sec-badge " + (emergency ? "dshm-sec-badge-emergency" : "dshm-sec-badge-normal");
        }
      } catch (badgeError) {
        // ignore
      }
      updateTabUI(tab);

      var body = model.panel.body;
      while (body.firstChild) body.removeChild(body.firstChild);
      if (tab === "rescue") renderRescueTab(body);
      else if (tab === "backup") renderBackup(body);
      else if (tab === "status") renderDiagnostics(body);
      else if (tab === "help") renderHelpTab(body);
      else renderBubbleSettings(body);

      // 全局状态与任务卡片位于标签内容之外，切换标签不会丢失任务展示。
      var taskArea = model.panel.taskArea;
      while (taskArea.firstChild) taskArea.removeChild(taskArea.firstChild);
      renderTaskCard(taskArea);

      var statusNode = model.panel.status;
      statusNode.textContent = model.status;
      statusNode.className = "dshm-sec-status" + (model.tone ? " dshm-sec-status-" + model.tone : "");
      restorePanelFocus(focusSnapshot);
      if (model.focusSection) {
        var focus = model.focusSection;
        model.focusSection = "";
        setTimeout(function () { focusPanelSection(focus); }, 0);
      }
    } catch (error) {
      setStatus("面板渲染异常：" + errorMessage(error), "error");
    }
  }

  function dataReady() {
    return !!(model.data && model.data.ok !== false);
  }

  function renderRescueTab(body) {
    if (model.emergency === true) {
      // 紧急态：说明在上，救援操作在下；不重复渲染其他标签内容。
      renderEmergencyBanner(body);
      renderHelp(body);
      renderRescue(body);
      var linkCard = el("div", "dshm-sec-card");
      linkCard.appendChild(el("div", "dshm-sec-sub", "紧急备份、备份校验与恢复在“备份/恢复”标签页；本页只处理故障插件的停用与回滚。"));
      var linkRow = el("div", "dshm-sec-row");
      linkRow.appendChild(button("去备份/恢复", {
        onClick: function () { model.tab = "backup"; renderPanel(); }
      }));
      linkCard.appendChild(linkRow);
      body.appendChild(linkCard);
      return;
    }
    var data = model.data || {};
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "rescue");
    card.appendChild(el("div", "dshm-sec-section-title", "救援"));
    card.appendChild(el("div", "dshm-sec-note", "当前未检测到紧急救援状态。正常状态不显示停用操作；只有进入真实失败页救援后，才会出现停用故障插件的按钮。"));
    var row = el("div", "dshm-sec-row");
    row.appendChild(el("span", "dshm-sec-sub", "救援服务：" + (!dataReady() ? "状态不可用" : (data.writable === true ? "可写" : "只读/不可写"))));
    row.appendChild(button("查看状态/诊断", {
      onClick: function () { model.tab = "status"; renderPanel(); }
    }));
    card.appendChild(row);
    body.appendChild(card);
    renderRescueCleanup(body);
  }

  function renderHelpTab(body) {
    if (model.emergency === true) {
      // 紧急说明已在“救援”标签页展示，这里只给入口，不重复长文。
      var card = el("div", "dshm-sec-card");
      card.setAttribute("data-section", "help");
      card.appendChild(el("div", "dshm-sec-section-title", "使用说明"));
      card.appendChild(el("div", "dshm-sec-note", "当前为紧急救援状态，详细救援说明已显示在“救援”标签页；本页不再重复展示。"));
      var row = el("div", "dshm-sec-row");
      row.appendChild(button("去救援", {
        onClick: function () { model.tab = "rescue"; renderPanel(); }
      }));
      card.appendChild(row);
      body.appendChild(card);
      return;
    }
    renderHelp(body);
  }

  function renderRescue(body) {
    var data = model.data || {};
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "rescue");
    card.appendChild(el("div", "dshm-sec-section-title", "异常救援操作（仅在紧急救援状态显示）"));
    var mode = String(data.mode || "unknown");
    var writable = data.writable === true;
    card.appendChild(el("div", "dshm-sec-sub", "模式：" + mode + " · 写入：" + (writable ? "可用" : "只读/不可用")));
    if (data.readOnlyReason) {
      var note = el("div", "dshm-sec-note dshm-sec-note-error", String(data.readOnlyReason));
      card.appendChild(note);
    }
    if (!dataReady()) {
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "救援状态暂不可用：Host 可能尚未启动，或本页不是由宿主注入的安全中心页面。"));
      body.appendChild(card);
      return;
    }
    var entries = Array.isArray(data.entries) ? data.entries : [];
    card.appendChild(el("div", "", "疑似故障插件的 loader 行（仅展示可操作项；未映射真实 entry id 的候选已拒绝写入）："));
    var list = el("ul", "dshm-sec-list");
    var actionable = 0;
    for (var i = 0; i < entries.length; i += 1) {
      var entry = entries[i] || {};
      if (entry.actionable !== true) continue;
      actionable += 1;
      var entryId = String(entry.id || "");
      var selected = model.selectedEntry === entryId;
      var item = el("li", "dshm-sec-item dshm-sec-selectable" + (selected ? " dshm-sec-selected" : ""));
      item.setAttribute("role", "radio");
      item.setAttribute("aria-checked", selected ? "true" : "false");
      item.setAttribute("aria-label", "选择插件 " + String(entry.name || entry.packageName || entryId));
      item.tabIndex = 0;
      if (!writable || model.busy || taskBusy()) item.setAttribute("aria-disabled", "true");
      var radio = el("input", "dshm-sec-checkbox");
      radio.type = "radio";
      radio.name = "dshm-sec-entry";
      radio.value = entryId;
      radio.checked = selected;
      radio.disabled = !writable || model.busy || taskBusy();
      (function (id, radioNode, itemNode) {
        function select() {
          if (!writable || model.busy || taskBusy()) return;
          model.selectedEntry = id;
          renderPanel();
        }
        radioNode.addEventListener("change", function () { model.selectedEntry = id; renderPanel(); });
        itemNode.addEventListener("click", function (event) {
          if (event && (event.target === radioNode || (event.target && event.target.tagName === "INPUT"))) return;
          select();
        });
        itemNode.addEventListener("keydown", function (event) {
          if (!event) return;
          if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
            event.preventDefault();
            select();
          }
        });
      })(entryId, radio, item);
      var meta = el("div", "");
      meta.appendChild(el("div", "dshm-sec-mono", String(entry.id || "?")));
      meta.appendChild(el("div", "dshm-sec-sub", "package=" + String(entry.packageName || "-") + " · name=" + String(entry.name || "-") + " · 风险=" + String(entry.risk || "-")));
      item.appendChild(radio);
      item.appendChild(meta);
      list.appendChild(item);
    }
    if (actionable === 0) {
      card.appendChild(el("div", "dshm-sec-note", "没有可操作的第三方插件行。救援只处理用户明确选择、且能证明 id 映射的第三方行；不会停用自己、@deepseek-ai/* 内置或无法确认的核心行。"));
    } else {
      card.appendChild(list);
    }
    var row = el("div", "dshm-sec-row");
    row.appendChild(button("停用选中行（单层写入）", {
      primary: true,
      disabled: !writable || taskBusy(),
      title: writable ? "写入 .dshm-plugin-rows.yml；写入后需冷重启；不会自动叠加 home patch 或 bundles 层" : "当前为只读/不可用状态",
      onClick: disableSelected
    }));
    row.appendChild(button("回滚本插件救援写入", {
      disabled: !writable || taskBusy(),
      title: writable ? "只删除本插件精确标记块；回滚可能重新启用故障插件" : "当前为只读/不可用状态",
      onClick: restoreRescue
    }));
    var rescueRefresh = button("刷新状态", { disabled: model.busy, onClick: refreshState });
    rescueRefresh.setAttribute("data-role", "rescue-refresh");
    row.appendChild(rescueRefresh);
    card.appendChild(row);
    card.appendChild(el("div", "dshm-sec-note", "救援每次只执行一个经确认的写入层：默认仅写 profile 的 .dshm-plugin-rows.yml（单层）。不会在 rows 失败后自动升级到 home patch 或 bundles 层。写入成功不代表故障已修复；请冷重启，重启后回到本面板确认 loader 行已 disabled。"));
    body.appendChild(card);
  }

  function backupWriteAllowed(backup, coexist) {
    try {
      var cs = coexist && typeof coexist.state === "string" ? coexist.state : "";
      return !!(backup && backup.writeAllowed === true && coexist && coexist.writeAllowed === true && cs === "absent");
    } catch (error) { return false; }
  }

  function restoreGate() {
    var backup = backupState();
    var gate = backup && backup.restoreWriteGate;
    if (gate && gate.enabled === true) return { enabled: true, reason: "" };
    return {
      enabled: false,
      reason: (gate && gate.reason) || "Host 未返回恢复写入状态；为安全起见按关闭处理",
    };
  }

  function coexistLabel(state) {
    if (state === "absent") return "已移除";
    if (state === "enabled") return "仍存在并启用";
    if (state === "disabled") return "仍存在但已停用";
    if (state === "registered-unmounted") return "仍存在，未挂载";
    return "状态未知";
  }

  function fmtTimeText(value) {
    try {
      var d = new Date(value);
      if (isNaN(d.getTime())) return "—";
      function p(n) { return n < 10 ? "0" + n : String(n); }
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
    } catch (error) { return "—"; }
  }

  function setBackupMessage(text, tone) {
    model.backupMessage = String(text || "");
    model.backupTone = tone || "";
    renderPanel();
  }

  var TRIGGER_SOURCE_LABELS = {
    "user-manual": "手动备份",
    "startup-baseline": "启动自动基线",
    "host-loader-failure": "异常抢备（宿主插件失败）",
    "user-emergency-normal": "手动紧急备份（正常页）",
    "user-emergency-failure-page": "手动紧急备份（失败页）",
  };

  function triggerSourceText(item) {
    var source = item && item.triggerSource ? String(item.triggerSource) : "";
    if (!source) return "历史备份，来源未记录";
    return "来源：" + String(TRIGGER_SOURCE_LABELS[source] || source);
  }

  function durationText(ms) {
    var value = Number(ms);
    if (!isFinite(value) || value < 0) return "—";
    if (value >= 3600000) return Math.round(value / 3600000) + " 小时";
    if (value >= 60000) return Math.round(value / 60000) + " 分钟";
    return Math.round(value / 1000) + " 秒";
  }

  function renderBackup(body) {
    var data = model.data || {};
    var backup = backupState();
    var coexist = data.coexistence || (backup ? backup.coexistence : null);
    var have = !!(backup && backup.unavailable !== true);
    var writeAllowed = backupWriteAllowed(backup, coexist);
    var writable = writeAllowed;
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "backup");
    card.appendChild(el("div", "dshm-sec-section-title", "备份与恢复"));
    var status = "正在连接备份服务…";
    var tone = "warn";
    if (model.stateError) { status = "备份服务连接失败：" + model.stateError; tone = "error"; }
    else if (!have) { status = "备份服务不可用"; tone = "error"; }
    else if (writable) { status = "备份服务在线 · 可写入"; tone = "ok"; }
    else { status = "备份服务只读：" + (coexist ? String(coexist.reason || coexistLabel(coexist.state)) : "共存状态未知"); }
    card.appendChild(el("div", "dshm-sec-note" + (tone === "error" ? " dshm-sec-note-error" : (tone === "ok" ? " dshm-sec-note-ok" : "")), status));
    if (!have) { body.appendChild(card); return; }
    if (coexist && typeof coexist.state === "string" && coexist.state !== "absent" && !writeAllowed) {
      var knownCoexist = ["enabled", "disabled", "registered-unmounted"].indexOf(coexist.state) !== -1;
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error",
        knownCoexist
          ? "检测到旧备份插件，备份写入处于共存只读模式。" + String(coexist.reason || "")
          : "旧备份插件状态未知，备份写入关闭。" + String(coexist.reason || "")));
    } else if (!coexist && !writeAllowed) {
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "旧备份插件状态未知，备份写入关闭。"));
    }
    var core = backup.core || backup.versions || data.core || {};
    var coreVersion = core.coreVersion || core.version || backup.coreVersion || backup.version || "—";
    var nodeVersion = core.nodeVersion || backup.nodeVersion || "—";
    var meta = [["核心版本", coreVersion], ["Node 版本", nodeVersion], ["备份目录", backup.backupDir || "—"]];
    for (var m = 0; m < meta.length; m += 1) {
      var mr = el("div", "dshm-sec-row");
      mr.appendChild(el("strong", "", meta[m][0] + "："));
      mr.appendChild(el("span", "dshm-sec-mono", String(meta[m][1])));
      card.appendChild(mr);
    }
    var copyRow = el("div", "dshm-sec-row");
    copyRow.appendChild(button("复制备份目录", { disabled: !backup.backupDir, onClick: function () { copyBackupDir(backup.backupDir); } }));
    card.appendChild(copyRow);
    if (model.backupMessage) card.appendChild(el("div", "dshm-sec-note" + (model.backupTone === "error" ? " dshm-sec-note-error" : (model.backupTone === "ok" ? " dshm-sec-note-ok" : "")), model.backupMessage));
    card.appendChild(el("div", "dshm-sec-sub", "备份包含明文聊天和工作区内容，请妥善保管；不要上传公开仓库或对话。"));
    var ops = el("div", "dshm-sec-row");
    var taskState = model.task ? model.task.state : "";
    var manualLabel = taskState === "submitting" ? "正在提交…" : (taskState === "running" ? "备份中…" : "立即备份");
    var emergencyLabel = taskState === "submitting" ? "正在提交…" : (taskState === "running" ? "紧急备份中…" : (model.emergencyArmed ? "再次点击确认紧急备份" : "紧急备份"));
    ops.appendChild(button(manualLabel, { primary: true, disabled: !writeAllowed || taskBusy(), onClick: startManualBackup }));
    ops.appendChild(button(emergencyLabel, { disabled: !writeAllowed || taskBusy(), onClick: startEmergencyNormal }));
    var backupRefresh = button("刷新备份状态", { disabled: model.busy, onClick: refreshState });
    backupRefresh.setAttribute("data-role", "backup-refresh");
    ops.appendChild(backupRefresh);
    card.appendChild(ops);
    if (model.emergencyArmed) card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "紧急备份包含明文聊天和工作区内容，不会标记为健康基线。再次点击确认按钮才会提交。"));
    body.appendChild(card);
    var base = backup.baseline || null;
    var baseCard = el("div", "dshm-sec-card");
    baseCard.appendChild(el("div", "", "最近健康基线"));
    if (!base) baseCard.appendChild(el("div", "dshm-sec-sub", "暂无基线"));
    else {
      baseCard.appendChild(el("div", "dshm-sec-mono", String(base.name || base.file || "—")));
      baseCard.appendChild(el("div", "dshm-sec-sub", "时间 " + fmtTimeText(base.createdAt) + " · 大小 " + formatSize(base.size) + " · " + (base.verified === true ? "曾于 " + fmtTimeText(base.verifiedAt) + " 校验通过" : "当前未重新校验")));
      baseCard.appendChild(el("div", "dshm-sec-sub", triggerSourceText(base)));
    }
    baseCard.appendChild(el("div", "", "最近手动备份"));
    var manual = backup.lastManual || null;
    baseCard.appendChild(el("div", "dshm-sec-sub", manual ? String(manual.name || manual.file || "—") + " · " + fmtTimeText(manual.createdAt) + " · " + formatSize(manual.size) + " · " + triggerSourceText(manual) : "暂无手动备份"));
    var emergency = backup.emergency || null;
    if (emergency) baseCard.appendChild(el("div", "dshm-sec-sub", "最近异常抢备：" + String(emergency.name || emergency.file || "—") + " · " + fmtTimeText(emergency.at || emergency.createdAt) + (emergency.size ? " · " + formatSize(emergency.size) : "") + " · " + triggerSourceText(emergency)));
    body.appendChild(baseCard);
    var baselineCfg = backup.baselineConfig && typeof backup.baselineConfig === "object" ? backup.baselineConfig : null;
    var baselineCard = el("div", "dshm-sec-card");
    baselineCard.setAttribute("data-role", "baseline-status");
    baselineCard.appendChild(el("div", "", "自动基线备份"));
    if (!baselineCfg) {
      baselineCard.appendChild(el("div", "dshm-sec-sub", "状态未知（Host 未返回基线配置）"));
    } else if (baselineCfg.enabled === true) {
      baselineCard.appendChild(el("div", "dshm-sec-note dshm-sec-note-ok", "已明确开启（config.json 设置了 baseline.enabled=true）"));
      baselineCard.appendChild(el("div", "dshm-sec-sub", "启动后延迟 " + durationText(baselineCfg.delayMs) + " · 最小间隔 " + durationText(baselineCfg.minIntervalMs)));
      if (baselineCfg.autoWritePaused === true) {
        baselineCard.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "配置已损坏：本次运行已暂停自动基线：" + String(baselineCfg.loadError || "")));
      }
      if (baselineCfg.lastTriggerSource && baselineCfg.lastTriggerAt) {
        baselineCard.appendChild(el("div", "dshm-sec-sub", "最近一次自动基线：" + fmtTimeText(baselineCfg.lastTriggerAt) + " · " + triggerSourceText({ triggerSource: baselineCfg.lastTriggerSource })));
      } else {
        baselineCard.appendChild(el("div", "dshm-sec-sub", "本次运行尚未生成自动基线。"));
      }
    } else {
      // 关闭时不得显示“将在启动后自动备份”。
      baselineCard.appendChild(el("div", "dshm-sec-sub", "关闭（默认）：不会在启动后自动备份。只有 config.json 明确设置 baseline.enabled=true 才会自动运行。"));
      if (baselineCfg.sourcePresent === true) {
        baselineCard.appendChild(el("div", "dshm-sec-sub", "已读取 config.json，但未明确开启自动基线。"));
      } else {
        baselineCard.appendChild(el("div", "dshm-sec-sub", "未发现 config.json（不会自动创建）。"));
      }
      if (baselineCfg.autoWritePaused === true) {
        baselineCard.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "配置损坏：自动基线与自动异常抢备已暂停（手动备份仍可用）：" + String(baselineCfg.loadError || "")));
      }
    }
    body.appendChild(baselineCard);
    var hostDiag = backup.hostFailureDiagnosis && typeof backup.hostFailureDiagnosis === "object" ? backup.hostFailureDiagnosis : null;
    if (hostDiag) {
      var diagCard = el("div", "dshm-sec-card");
      diagCard.setAttribute("data-role", "host-failure-diagnosis");
      diagCard.appendChild(el("div", "", "最近一次宿主插件失败诊断"));
      diagCard.appendChild(el("div", "dshm-sec-sub",
        "结论：" + (hostDiag.decision === "triggered"
          ? "按 fiber.state=3 触发自动异常抢备"
          : hostDiag.decision === "diagnostic-only"
            ? "仅诊断（非关键/遥测失败或 no-fiber 不触发自动异常抢备）"
            : "无失败条目")));
      if (hostDiag.reason) diagCard.appendChild(el("div", "dshm-sec-sub", "原因：" + String(hostDiag.reason)));
      if (hostDiag.triggerSource) diagCard.appendChild(el("div", "dshm-sec-sub", triggerSourceText({ triggerSource: hostDiag.triggerSource })));
      var failedItems = Array.isArray(hostDiag.failedEntries) ? hostDiag.failedEntries : [];
      for (var hf = 0; hf < failedItems.length; hf += 1) {
        var fi = failedItems[hf] || {};
        diagCard.appendChild(el("div", "dshm-sec-sub", "触发条目：" + String(fi.name || fi.id || "—") + " · state " + String(fi.state || "—")));
      }
      var nonCriticalItems = Array.isArray(hostDiag.nonCriticalFailedEntries) ? hostDiag.nonCriticalFailedEntries : [];
      if (nonCriticalItems.length) {
        diagCard.appendChild(el("div", "dshm-sec-sub", "仅诊断条目（遥测/非关键失败，不触发备份）：" + String(nonCriticalItems.length) + " 个"));
      }
      var noFiberItems = Array.isArray(hostDiag.noFiberEntries) ? hostDiag.noFiberEntries : [];
      if (noFiberItems.length) {
        diagCard.appendChild(el("div", "dshm-sec-sub", "仅诊断条目（no-fiber，不触发备份）：" + String(noFiberItems.length) + " 个"));
      }
      if (hostDiag.emergency && hostDiag.emergency.started === true) {
        diagCard.appendChild(el("div", "dshm-sec-sub", "已提交异常抢备任务：" + String(hostDiag.emergency.jobId || "—")));
      } else if (hostDiag.emergency) {
        diagCard.appendChild(el("div", "dshm-sec-sub", "未提交异常抢备：" + String(hostDiag.emergency.reason || "—")));
      }
      body.appendChild(diagCard);
    }
    renderRestoreResult(body, backup);
    if (!(backup.restore && (backup.restore.lastResult || backup.restore.pendingRestart === true))) {
      var emptyResult = el("div", "dshm-sec-card");
      emptyResult.setAttribute("data-section", "restore-result");
      emptyResult.appendChild(el("div", "", "最近一次恢复结果"));
      emptyResult.appendChild(el("div", "dshm-sec-sub", "暂无恢复记录。完成一次恢复后，这里会显示成功或失败的摘要和可展开的详细路径。"));
      body.appendChild(emptyResult);
    }
    if (model.previewView && model.preview) { renderPreviewView(body, backup, writable); return; }
    var list = Array.isArray(backup.backups) ? backup.backups.slice() : [];
    list.sort(function (a, b) { var av = a && a.createdAt ? Date.parse(a.createdAt) : 0; var bv = b && b.createdAt ? Date.parse(b.createdAt) : 0; return (isFinite(bv) ? bv : 0) - (isFinite(av) ? av : 0); });
    if (list.length > 20) list = list.slice(0, 20);
    var listCard = el("div", "dshm-sec-card");
    listCard.appendChild(el("div", "", "备份列表（最多显示 20 条）"));
    if (!list.length) listCard.appendChild(el("div", "dshm-sec-sub", "暂无备份。"));
    for (var i = 0; i < list.length; i += 1) {
      (function (item) {
        var file = String(item.file || item.name || "");
        var row = el("div", "dshm-sec-item dshm-sec-selectable" + (model.selectedBackup === file ? " dshm-sec-selected" : ""));
        row.tabIndex = 0; row.setAttribute("role", "option"); row.setAttribute("aria-selected", model.selectedBackup === file ? "true" : "false");
        var main = el("div", "");
        main.appendChild(el("div", "dshm-sec-mono", String(item.name || file || "未命名备份")));
        main.appendChild(el("div", "dshm-sec-sub", String(item.kind || "备份") + " · " + fmtTimeText(item.createdAt) + " · " + formatSize(item.size) + " · " + (item.verified === true ? "曾于 " + fmtTimeText(item.verifiedAt) + " 校验通过" : (item.hasSidecar === true ? "仅有旁文件（本次未重新校验）" : "当前未校验"))));
        main.appendChild(el("div", "dshm-sec-sub", triggerSourceText(item)));
        row.appendChild(main);
        var previewBtn = button("预览", { disabled: taskBusy() || !file, onClick: function () { selectBackupFile(file); inspectSelectedBackup(); } });
        var rowCross = isCrossVersionPreview(model.preview);
        var previewValid = !!(
          model.preview &&
          model.previewFile === file &&
          model.preview.canRestore === true &&
          (model.preview.versionLevel === "exact" || rowCross) &&
          model.preview.targetFresh === true &&
          !(Array.isArray(model.preview.conflicts) && model.preview.conflicts.length) &&
          String(model.preview.previewId || "") &&
          (!rowCross || (model.crossVersionAck === true && model.crossVersionAckKey === previewAckKey(model.preview)))
        );
        var gate = restoreGate();
        var restoreBtn = button("恢复", { disabled: !writeAllowed || taskBusy() || !previewValid || !gate.enabled, title: !gate.enabled ? gate.reason : (previewValid ? "打开该备份的预览并确认恢复" : "必须先预览该备份，且可写入、可恢复"), onClick: function () { if (!previewValid || !gate.enabled) return; model.previewView = true; model.restoreArmed = false; renderPanel(); } });
        row.appendChild(previewBtn); row.appendChild(restoreBtn);
        function choose() { if (!taskBusy()) { selectBackupFile(file); renderPanel(); } }
        row.addEventListener("click", function (event) { if (event && (event.target === previewBtn || event.target === restoreBtn)) return; choose(); });
        row.addEventListener("keydown", function (event) { if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) { event.preventDefault(); choose(); } });
        listCard.appendChild(row);
      })(list[i]);
    }
    var vr = el("div", "dshm-sec-row");
    vr.appendChild(button("校验选中备份", { disabled: !model.selectedBackup || taskBusy(), onClick: verifySelectedBackup }));
    listCard.appendChild(vr);
    body.appendChild(listCard);
  }

  function selectBackupFile(file) {
    model.selectedBackup = String(file || "");
    model.preview = null; model.previewFile = ""; model.previewView = false; model.restoreArmed = false;
    // 更换备份后，跨版本勾选与旧确认一律失效。
    model.crossVersionAck = false; model.crossVersionAckKey = "";
    model.backupMessage = ""; model.backupTone = "";
  }

  function copyBackupDir(dir) {
    if (!dir) { setBackupMessage("没有可复制的备份目录。", "error"); return; }
    function ok() { setBackupMessage("已复制备份目录：" + dir, "ok"); }
    function fail() { setBackupMessage("复制失败，请手动选择并复制：" + dir, "error"); }
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(String(dir)).then(ok, function () { legacyCopy(String(dir), ok, fail); });
        return;
      }
    } catch (error) { /* fall through */ }
    legacyCopy(String(dir), ok, fail);
  }

  function legacyCopy(text, ok, fail) {
    try {
      var area = document.createElement("textarea");
      area.value = text; area.setAttribute("readonly", "readonly"); area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select();
      var copied = document.execCommand && document.execCommand("copy");
      document.body.removeChild(area);
      if (copied) ok(); else fail();
    } catch (error) { fail(); }
  }

  function previewText(value) {
    try {
      if (value === undefined || value === null) return "";
      if (typeof value === "string") return value;
      return JSON.stringify(value);
    } catch (error) { return ""; }
  }

  function previewLines(card, label, list) {
    if (!Array.isArray(list) || !list.length) return;
    card.appendChild(el("div", "dshm-sec-sub", label));
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i];
      var text = item && typeof item === "object" ? previewText(item) : String(item || "");
      if (text) card.appendChild(el("div", "dshm-sec-sub", text));
    }
  }

  // 服务端会在 preview.crossVersionRisks 返回结构化风险；这里只保留同样的兜底文案
  // （风险列表本身不参与任何安全判定，服务端确认独立校验）。
  var CROSS_VERSION_RISK_TEXTS = [
    "会话可能无法打开，部分事件可能无法显示，或事件字段语义可能不兼容",
    "工作区、注册表、排序或状态信息可能无法被目标核心正确识别",
    "附件和工作区文件虽然写入成功，但引用关系可能不被目标核心识别",
    "本工具不恢复插件程序、插件配置或凭据",
    "文件复验成功不等于目标核心已通过兼容性验收",
    "冷启动后可能出现数据缺失、功能异常或启动问题",
    "写入中途失败或进程崩溃时，不保证所有情况都能自动完整回滚",
  ];

  function versionText(value) {
    if (value === undefined || value === null || value === "") return "未知";
    return String(value);
  }

  function isCrossVersionPreview(p) {
    return !!(p && (p.restoreMode === "cross-version" || p.crossVersionRequired === true || p.versionLevel === "core-mismatch"));
  }

  /** 勾选/确认状态绑定 previewId + 完整版本元组：任一变化都清除旧确认。 */
  function previewAckKey(p) {
    var versions = p && p.versions && typeof p.versions === "object" ? p.versions : {};
    var source = versions.source && typeof versions.source === "object" ? versions.source : {};
    var target = versions.target && typeof versions.target === "object" ? versions.target : {};
    var fields = ["coreVersion", "upstreamDshVersion", "sessionFormatVersion", "workspaceDomainVersion"];
    var parts = [];
    for (var i = 0; i < fields.length; i += 1) parts.push(versionText(source[fields[i]]) + "|" + versionText(target[fields[i]]));
    return String((p && p.previewId) || "") + "#" + parts.join("~");
  }

  function syncCrossVersionAck(p) {
    var key = previewAckKey(p);
    if (model.crossVersionAckKey !== key) {
      model.crossVersionAckKey = key;
      model.crossVersionAck = false;
      model.restoreArmed = false;
    }
    return key;
  }

  function renderPreviewView(body, backup, writable) {
    var p = model.preview || {};
    syncCrossVersionAck(p);
    var cross = isCrossVersionPreview(p);
    var card = el("div", "dshm-sec-card");
    card.appendChild(el("div", "", "恢复预览"));
    var summary = el("div", "dshm-sec-card");
    function row(label, value) {
      var line = el("div", "dshm-sec-row");
      line.appendChild(el("strong", "", label + "："));
      line.appendChild(el("span", "dshm-sec-mono", String(value === undefined || value === null ? "—" : value)));
      summary.appendChild(line);
    }
    row("文件", String(p.file || model.previewFile || "—"));
    row("类型", String((p.manifest && p.manifest.kind) || p.kind || "—"));
    row("创建时间", String((p.manifest && p.manifest.createdAt) || p.createdAt || "—"));
    row("大小", formatSize(p.size));
    row("SHA-256", String(p.sha256 || "").slice(0, 20) + (p.sha256 ? "…" : ""));
    card.appendChild(summary);
    var c = p.counts || {};
    card.appendChild(el("div", "dshm-sec-sub", "会话 " + String(c.sessions || 0) + " · 可恢复会话 " + String(c.restorableSessions || 0) + " · 工作区 " + String(c.workspaces || 0) + " · 文件 " + String(c.workspaceFiles || 0) + " · 附件 " + String(c.attachments || 0)));
    card.appendChild(el("div", "dshm-sec-sub", "目标全新：" + (p.targetFresh === true ? "是" : "否") + " · 版本级别：" + String(p.versionLevel || "unknown") + " · 恢复模式：" + (cross ? "跨版本" : "同版本") + " · 可恢复：" + (p.canRestore === true ? "是" : "否")));
    if (cross) {
      // 危险提示：必须与 exact 流程明确区分。
      var danger = el("div", "dshm-sec-note dshm-sec-note-error", "核心版本不一致，本次属于跨版本恢复，不属于同版本恢复。");
      danger.setAttribute("data-role", "cross-version-danger");
      card.appendChild(danger);
      var versions = p.versions && typeof p.versions === "object" ? p.versions : {};
      var source = versions.source && typeof versions.source === "object" ? versions.source : {};
      var targetV = versions.target && typeof versions.target === "object" ? versions.target : {};
      var versionCard = el("div", "dshm-sec-card");
      versionCard.setAttribute("data-role", "cross-version-versions");
      versionCard.appendChild(el("div", "", "版本对照（来源 → 目标）"));
      var versionRows = [
        ["核心版本", source.coreVersion, targetV.coreVersion],
        ["上游 DSH 版本", source.upstreamDshVersion, targetV.upstreamDshVersion],
        ["会话格式版本", source.sessionFormatVersion, targetV.sessionFormatVersion],
        ["工作区格式版本", source.workspaceDomainVersion, targetV.workspaceDomainVersion],
      ];
      for (var vi = 0; vi < versionRows.length; vi += 1) {
        versionCard.appendChild(
          el("div", "dshm-sec-sub", versionRows[vi][0] + "：" + versionText(versionRows[vi][1]) + " → " + versionText(versionRows[vi][2]))
        );
      }
      card.appendChild(versionCard);
      card.appendChild(el("div", "dshm-sec-sub", "跨版本风险"));
      var risks = Array.isArray(p.crossVersionRisks) && p.crossVersionRisks.length ? p.crossVersionRisks : [];
      if (!risks.length) {
        risks = CROSS_VERSION_RISK_TEXTS.map(function (text) { return { text: text }; });
      }
      var riskList = el("div", "dshm-sec-card");
      riskList.setAttribute("data-role", "cross-version-risks");
      for (var ri = 0; ri < risks.length; ri += 1) {
        var riskText = risks[ri] && typeof risks[ri] === "object" ? risks[ri].text : risks[ri];
        riskList.appendChild(el("div", "dshm-sec-sub", "· " + String(riskText || "")));
      }
      card.appendChild(riskList);
      var ackRow = document.createElement("label");
      ackRow.className = "dshm-sec-row";
      ackRow.setAttribute("data-role", "cross-version-ack");
      var ackBox = document.createElement("input");
      ackBox.type = "checkbox";
      ackBox.checked = model.crossVersionAck === true;
      ackBox.setAttribute("data-act", "cross-version-ack");
      ackBox.addEventListener("change", function () {
        model.crossVersionAck = ackBox.checked === true;
        // 勾选变化后必须重新完成二次确认，旧确认立即失效。
        model.restoreArmed = false;
        renderPanel();
      });
      ackRow.appendChild(ackBox);
      ackRow.appendChild(el("span", "", "我已阅读并理解上述跨版本风险"));
      card.appendChild(ackRow);
    }
    var mapping = Array.isArray(p.mapping) ? p.mapping : [];
    if (mapping.length) {
      card.appendChild(el("div", "dshm-sec-sub", "路径映射"));
      for (var mi = 0; mi < mapping.length; mi += 1) {
        var m = mapping[mi] || {};
        card.appendChild(el("div", "dshm-sec-sub", String(m.from || "—") + " → " + String(m.to || "—") + " · " + String(m.mode || "—")));
      }
    }
    var manifest = p.manifest;
    if (manifest && typeof manifest === "object") {
      card.appendChild(el("div", "dshm-sec-sub", "manifest：format " + String(manifest.format || "—") + " · formatVersion " + String(manifest.formatVersion || "—") + " · kind " + String(manifest.kind || "—") + " · createdAt " + String(manifest.createdAt || "—")));
      if (manifest.source) card.appendChild(el("div", "dshm-sec-sub", "source：" + previewText(manifest.source)));
      previewLines(card, "manifest warnings", manifest.warnings);
      previewLines(card, "manifest exclusions", manifest.exclusions);
    }
    if (Array.isArray(p.skippedSessions) && p.skippedSessions.length) {
      card.appendChild(el("div", "dshm-sec-sub", "跳过会话"));
      for (var si = 0; si < p.skippedSessions.length; si += 1) {
        var skipped = p.skippedSessions[si] || {};
        card.appendChild(el("div", "dshm-sec-sub", "id " + String(skipped.id || "—") + " · " + String(skipped.reason || "—")));
      }
    }
    previewLines(card, "冲突", p.conflicts);
    previewLines(card, "版本警告", p.versionWarnings);
    previewLines(card, "警告", p.warnings);
    previewLines(card, "manifest 警告", manifest && manifest.warnings);
    previewLines(card, "目标全新原因", p.targetFreshReasons);
    var gate = restoreGate();
    var ackOk = !cross || model.crossVersionAck === true;
    var valid = gate.enabled && writable && p.canRestore === true && ackOk && p.targetFresh === true &&
      !(Array.isArray(p.conflicts) && p.conflicts.length) && !!String(p.previewId || "");
    if (!gate.enabled) {
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "恢复写入未开放：" + gate.reason));
    } else if (!valid) {
      if (cross && model.crossVersionAck !== true) {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "请先勾选“我已阅读并理解上述跨版本风险”，再完成一次明确的二次确认。"));
      } else {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "当前预览不允许恢复：需要全新目标、同版本或已确认的跨版本、无冲突、有效 previewId 且可写入。"));
      }
    } else if (cross) {
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "跨版本恢复：提交后仍需再次点击确认。恢复写入及文件复验成功不代表目标核心已通过兼容性验收，完成后必须立即冷重启并人工核对。"));
    } else {
      card.appendChild(el("div", "dshm-sec-note", "恢复写入已开放：提交前请确认目标为全新实例，恢复完成后必须立即冷重启。"));
    }
    var rowActions = el("div", "dshm-sec-row");
    rowActions.appendChild(button("返回备份列表", { onClick: function () { model.previewView = false; model.restoreArmed = false; renderPanel(); } }));
    var restoreLabel = model.task && model.task.kind === "restore" && model.task.state === "running" ? "恢复中…" : (model.restoreArmed ? "再次点击确认恢复" : (cross ? "确认跨版本恢复" : "确认恢复"));
    rowActions.appendChild(button(restoreLabel, {
      danger: true,
      disabled: !valid || taskBusy(),
      onClick: function () {
        if (!valid) return;
        if (cross && model.crossVersionAck !== true) {
          setBackupMessage("必须先勾选“我已阅读并理解上述跨版本风险”。", "error");
          return;
        }
        if (!model.restoreArmed) {
          model.restoreArmed = true;
          setBackupMessage(cross ? "再次点击“再次点击确认恢复”才会提交跨版本恢复任务。" : "再次点击“再次点击确认恢复”才会创建恢复任务。", "warn");
          return;
        }
        model.restoreArmed = false;
        startRestore();
      }
    }));
    card.appendChild(rowActions);
    body.appendChild(card);
  }

  function renderRestoreResult(body, backup) {
    var restore = backup && backup.restore ? backup.restore : null;
    if (!restore || (!restore.lastResult && restore.pendingRestart !== true)) return;
    var result = restore.lastResult || {};
    if (!restore.lastResult) {
      // 只有冷重启标记、没有结果记录：既不能宣称完成，也不能编造失败。
      var pendingCard = el("div", "dshm-sec-card");
      pendingCard.setAttribute("data-section", "restore-result");
      pendingCard.appendChild(el("div", "", "恢复后尚未冷重启"));
      pendingCard.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "检测到恢复后的冷重启标记。请立即冷重启，并在重启后核对会话、工作区、附件和文件。"));
      body.appendChild(pendingCard);
      return;
    }
    var ok = result.ok === true;
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "restore-result");
    card.appendChild(el("div", "", ok ? "最近一次恢复结果" : "最近一次恢复失败"));
    // 摘要始终可见；路径、清单和完整报告默认折叠，但内容完整保留。
    var detailBody = null;
    var detailNode = null;
    function detailArea() {
      if (detailBody) return detailBody;
      var details = document.createElement("details");
      details.className = "dshm-sec-details";
      details.setAttribute("data-role", "restore-result-details");
      details.appendChild(el("summary", "", "查看完整详情（文件路径、清单与报告）"));
      detailBody = el("div", "dshm-sec-details-body");
      details.appendChild(detailBody);
      detailNode = details;
      return detailBody;
    }
    function detailReport(text) {
      if (!text) return;
      var pre = document.createElement("pre");
      pre.className = "dshm-sec-pre";
      pre.textContent = String(text);
      detailArea().appendChild(pre);
    }
    var counts = result.counts || {};
    var parts = [];
    function count(label, values) {
      for (var i = 0; i < values.length; i += 1) {
        if (typeof values[i] !== "undefined" && values[i] !== null) return label + " " + String(values[i]);
      }
      return "";
    }
    if (ok) {
      var sessionText = count("会话", [counts.sessions, result.restoredSessions]);
      var workspaceText = count("工作区", [counts.workspaces, result.restoredWorkspaces]);
      var fileText = count("文件", [counts.files, result.restoredWorkspaceFiles, result.restoredFiles]);
      var attachText = count("附件", [counts.attachments, result.restoredAttachments]);
      [sessionText, workspaceText, fileText, attachText].forEach(function (value) { if (value) parts.push(value); });
      if (parts.length) card.appendChild(el("div", "dshm-sec-sub", parts.join(" · ")));
      if ((Array.isArray(result.skipped) && result.skipped.length) || (Array.isArray(result.warnings) && result.warnings.length) || result.reportText) {
        previewLines(detailArea(), "跳过", result.skipped);
        previewLines(detailArea(), "警告", result.warnings);
        detailReport(result.reportText);
      }
      if (result.crossVersion === true || result.restoreMode === "cross-version") {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error",
          String(result.crossVersionNotice || "跨版本恢复写入及文件复验成功。此结果不代表目标核心已通过兼容性验收。必须立即冷重启，并在重启后核对会话、工作区、附件和文件。")));
      }
      if (restore.pendingRestart === true || result.pendingRestart === true || result.needsColdRestart === true) {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "恢复已完成，必须立即冷重启；重启前不要新建会话、工作区或修改工作区文件。"));
      }
    } else {
      // 失败反馈：绝不显示“恢复已完成”。
      var failureHead = "恢复失败" + (result.code ? "（" + String(result.code) + "）" : "") + "：" + String(result.error || result.message || "原因未知");
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", failureHead));
      if (result.stage) card.appendChild(el("div", "dshm-sec-sub", "失败阶段：" + String(result.stage)));
      var rolledBack = result.rolledBack === true;
      var noTargetChanges = result.noTargetChanges === true;
      if (noTargetChanges) {
        card.appendChild(el("div", "dshm-sec-sub", "未写入目标：本次恢复失败，没有修改目标会话/工作区/registry。"));
      } else if (rolledBack) {
        card.appendChild(el("div", "dshm-sec-sub", "已完整回滚：本次恢复失败，但已确认回滚到恢复前状态。"));
      } else {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "回滚未完成：目标可能已被部分修改。请立即冷重启并人工核对下方详情中的路径。"));
      }
      if (Array.isArray(result.rollbackFailures) && result.rollbackFailures.length) {
        detailArea().appendChild(el("div", "dshm-sec-sub", "回滚失败路径"));
        for (var rf = 0; rf < result.rollbackFailures.length; rf += 1) {
          var item = result.rollbackFailures[rf] || {};
          detailArea().appendChild(el("div", "dshm-sec-sub", String(item.path || "—") + "（" + String(item.error || "unknown") + "）"));
        }
      }
      if (Array.isArray(result.rollbackWarnings) && result.rollbackWarnings.length) {
        previewLines(detailArea(), "回滚警告", result.rollbackWarnings);
      }
      if (result.registrySnapshotPath) detailArea().appendChild(el("div", "dshm-sec-sub", "恢复前 registry 快照：" + String(result.registrySnapshotPath)));
      if (result.needsColdRestart === true) {
        card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "目标可能已被改变，必须立即冷重启；重启后核对会话、工作区、附件和文件。"));
      }
      if (result.reportText) detailReport(result.reportText);
    }
    if (detailNode) card.appendChild(detailNode);
    body.appendChild(card);
  }

  function startManualBackup() {
    var backup = backupState();
    var coexist = (model.data && model.data.coexistence) || (backup && backup.coexistence);
    if (!backupWriteAllowed(backup, coexist)) { setBackupMessage("当前不可写入：需要旧备份插件 absent、备份与共存均允许写入且无运行中任务。", "error"); return; }
    if (taskBusy()) { setBackupMessage("已有任务进行中，请等待完成后再提交备份。", "warn"); return; }
    model.task = { label: "手动备份", kind: "manual", state: "submitting", message: "正在提交备份任务…", percent: null };
    model.backupMessage = "正在提交备份任务…"; model.backupTone = "warn"; model.busy = true; renderPanel();
    request("POST", "/backup/api/backup", { kind: "manual", confirm: true }).then(function (payload) {
      if (!payload || !payload.jobId) throw new Error("Host 未返回任务编号");
      model.task = { label: "手动备份", kind: "manual", state: "running", message: "任务已提交，等待 Host 进度…", percent: null, jobId: payload.jobId };
      model.backupMessage = "任务已提交（任务号 " + String(payload.jobId).slice(0, 8) + "），等待进度。"; model.backupTone = "ok";
      startJobPolling(); renderPanel();
    }).catch(function (error) {
      model.task = { label: "手动备份", kind: "manual", state: "failed", message: errorMessage(error), percent: null };
      model.backupMessage = error && error.status === 409 ? "已有任务进行中，请等待完成或稍后刷新。" : "备份请求失败：" + errorMessage(error);
      model.backupTone = "error";
      if (error && error.status === 409) refreshState();
      renderPanel();
    }).then(function () { model.busy = false; renderPanel(); });
  }

  function startEmergencyNormal() {
    var backup = backupState();
    var coexist = (model.data && model.data.coexistence) || (backup && backup.coexistence);
    if (!backupWriteAllowed(backup, coexist)) { setBackupMessage("当前不可写入紧急备份：需要旧备份插件 absent、备份与共存均允许写入。", "error"); return; }
    if (taskBusy()) { setBackupMessage("已有任务进行中，请等待完成后再提交紧急备份。", "warn"); return; }
    if (!model.emergencyArmed) { model.emergencyArmed = true; setBackupMessage("紧急备份包含明文聊天和工作区内容，不会标记为健康基线。再次点击确认后提交。", "warn"); return; }
    model.emergencyArmed = false;
    model.task = { label: "紧急备份", kind: "emergency", state: "submitting", message: "正在提交紧急备份…", percent: null };
    model.backupMessage = "正在提交紧急备份任务…"; model.backupTone = "warn"; model.busy = true; renderPanel();
    request("POST", "/backup/api/emergency", { origin: "normal" }).then(function (payload) {
      if (!payload || payload.started !== true) throw new Error(String(payload && payload.reason ? payload.reason : "Host 未开始紧急备份"));
      model.task = { label: "紧急备份", kind: "emergency", state: "running", message: "任务已提交，等待 Host 进度…", percent: null, jobId: payload.jobId };
      model.backupMessage = "紧急备份任务已提交，等待进度。"; model.backupTone = "ok";
      startJobPolling(); renderPanel();
    }).catch(function (error) {
      model.task = { label: "紧急备份", kind: "emergency", state: "failed", message: errorMessage(error), percent: null };
      model.backupMessage = "紧急备份失败：" + errorMessage(error); model.backupTone = "error"; renderPanel();
    }).then(function () { model.busy = false; renderPanel(); });
  }

  function startRestore() {
    var p = model.preview || {};
    var backup = backupState();
    var coexist = (model.data && model.data.coexistence) || (backup && backup.coexistence);
    var gate = restoreGate();
    if (!gate.enabled) { setBackupMessage("恢复写入未开放：" + gate.reason, "error"); return; }
    if (!backupWriteAllowed(backup, coexist)) { setBackupMessage("当前不可写入恢复：需要旧备份插件 absent 且备份/共存均允许写入。", "error"); return; }
    if (taskBusy()) { setBackupMessage("已有任务进行中，请等待完成后再提交恢复。", "warn"); return; }
    var cross = isCrossVersionPreview(p);
    // 预览/版本变化时清除旧勾选与旧二次确认。
    syncCrossVersionAck(p);
    if (
      p.canRestore !== true ||
      p.targetFresh !== true ||
      (Array.isArray(p.conflicts) && p.conflicts.length) ||
      !String(p.previewId || "") ||
      (p.versionLevel !== "exact" && !cross) ||
      (cross && model.crossVersionAck !== true)
    ) {
      setBackupMessage(
        cross
          ? "跨版本恢复不可提交：必须先勾选“我已阅读并理解上述跨版本风险”，并满足全新目标、无冲突、预览有效。"
          : "预览不可恢复：必须全新目标、同版本、无冲突且持有有效 previewId。",
        "error"
      );
      return;
    }
    // 跨版本确认由服务端独立校验；这里按预览模式显式提交，不能只靠前端声称。
    var restorePayload = { confirm: true, previewId: String(p.previewId || "") };
    if (cross) restorePayload.crossVersionConfirm = true;
    model.task = { label: "恢复", kind: "restore", state: "submitting", message: "正在提交恢复任务…", percent: null };
    model.backupMessage = "正在提交恢复任务…"; model.backupTone = "warn"; model.busy = true; renderPanel();
    request("POST", "/backup/api/restore", restorePayload).then(function (response) {
      if (!response || !response.jobId) throw new Error("Host 未返回恢复任务编号");
      model.task = { label: "恢复", kind: "restore", state: "running", message: cross ? "跨版本恢复任务已提交，完成后必须立即冷重启并人工核对。" : "恢复任务已提交，完成后必须立即冷重启。", percent: null, jobId: response.jobId };
      model.backupMessage = cross
        ? "跨版本恢复任务已提交；写入成功不代表目标核心兼容性验收通过，完成后必须立即冷重启并核对会话/工作区/附件/文件。"
        : "恢复任务已提交；恢复完成后必须立即冷重启。";
      model.backupTone = "ok";
      startJobPolling(); renderPanel();
    }).catch(function (error) {
      model.task = { label: "恢复", kind: "restore", state: "failed", message: errorMessage(error), percent: null };
      var codeText = error && error.code ? "（" + String(error.code) + "）" : "";
      model.backupMessage = "恢复启动失败" + codeText + "：" + errorMessage(error); model.backupTone = "error"; renderPanel();
    }).then(function () { model.busy = false; renderPanel(); });
  }

  function verifySelectedBackup() {
    var file = String(model.selectedBackup || "");
    if (!file) { setBackupMessage("请先点击选中一条备份记录。", "warn"); return; }
    if (taskBusy()) return;
    model.task = { label: "校验备份", kind: "verify", state: "submitting", message: "正在提交校验任务…", percent: null };
    model.backupMessage = "正在提交校验任务…"; model.backupTone = "warn"; model.busy = true; renderPanel();
    request("POST", "/backup/api/verify", { file: file }).then(function (payload) {
      if (!payload || !payload.jobId) throw new Error("Host 未返回校验任务编号");
      model.task = { label: "校验备份", kind: "verify", state: "running", message: "校验任务已提交，等待 Host 结果…", percent: null, jobId: payload.jobId };
      model.backupMessage = "校验任务已提交（任务号 " + String(payload.jobId).slice(0, 8) + "），等待结果。"; model.backupTone = "ok";
      startJobPolling(); renderPanel();
    }).catch(function (error) {
      var aborted = error && (error.code === "REQUEST_ABORTED" || error.name === "AbortError");
      model.task = { label: "校验备份", kind: "verify", state: "failed", message: aborted ? "请求中止：校验结果未知（不代表备份损坏）；请刷新状态或重新校验。" : "校验任务启动失败：" + errorMessage(error), percent: null };
      model.backupMessage = model.task.message; model.backupTone = "error";
      if (!aborted) refreshState();
    }).then(function () { model.busy = false; renderPanel(); });
  }

  function inspectSelectedBackup() {
    var file = String(model.selectedBackup || "");
    if (!file) { setBackupMessage("请先点击选中一条备份记录。", "warn"); return; }
    if (taskBusy()) return;
    model.task = { label: "检查/预览", kind: "inspect", state: "submitting", message: "正在提交只读预览任务…", percent: null };
    model.backupMessage = "正在提交只读预览任务…"; model.backupTone = "warn"; model.busy = true; renderPanel();
    request("POST", "/backup/api/inspect", { file: file }).then(function (payload) {
      if (!payload || !payload.jobId) throw new Error("Host 未返回预览任务编号");
      model.task = { label: "检查/预览", kind: "inspect", state: "running", message: "预览任务已提交，等待 Host 结果…", percent: null, jobId: payload.jobId };
      model.backupMessage = "预览任务已提交，等待结果。"; model.backupTone = "ok";
      startJobPolling(); renderPanel();
    }).catch(function (error) {
      var aborted = error && (error.code === "REQUEST_ABORTED" || error.name === "AbortError");
      model.preview = null; model.previewView = false;
      model.task = { label: "检查/预览", kind: "inspect", state: "failed", message: aborted ? "请求中止：预览结果未知（不代表备份损坏）；请刷新状态或重新预览。" : "预览任务启动失败：" + errorMessage(error), percent: null };
      model.backupMessage = model.task.message; model.backupTone = "error";
      if (!aborted) refreshState();
    }).then(function () { model.busy = false; renderPanel(); });
  }

  // ── 15b. 使用说明 / 气泡设置 / 两态提示 ─────────────────────────────────
  function renderEmergencyBanner(body) {
    var banner = el("div", "dshm-sec-emergency-banner");
    banner.setAttribute("data-role", "emergency-banner");
    banner.appendChild(el("strong", "", "紧急救援状态"));
    banner.appendChild(el("span", "", "检测到插件加载异常。请先做“紧急备份”，再按下面已自动展开的使用说明处理故障插件；不要直接恢复或覆盖当前实例。"));
    body.appendChild(banner);
  }

  function normalRescueActionLabel(active, legacy) {
    if (active && legacy) return "恢复救援停用项（" + active + "）·清理遗留救援标记（" + legacy + "）";
    if (active) return "恢复救援停用项（" + active + "）";
    if (legacy) return "清理遗留救援标记（" + legacy + "）";
    return "恢复救援停用项";
  }

  // 正常态不提供“停用”按钮，但如果之前救援写入过临时停用行，必须留一个恢复入口，
  // 否则成功救援并冷重启后用户将无法撤销救援写入。
  function renderRescueCleanup(body) {
    var data = model.data || {};
    var rows = Array.isArray(data.rescueRows) ? data.rescueRows : [];
    var legacyRows = Array.isArray(data.rescueLegacyRows) ? data.rescueLegacyRows : [];
    var anomalies = Array.isArray(data.rescueAnomalies) ? data.rescueAnomalies : [];
    if (!rows.length && !legacyRows.length && !anomalies.length) return;
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "rescue-cleanup");
    card.appendChild(el("div", "dshm-sec-section-title", "救援写入待清理"));
    if (rows.length) {
      card.appendChild(el("div", "dshm-sec-note", "检测到 " + rows.length + " 个活跃救援停用项。确认 DSHM 已能正常启动后，可以恢复这些临时停用行；恢复可能重新启用故障插件。"));
    }
    if (legacyRows.length) {
      card.appendChild(el("div", "dshm-sec-note", "检测到 " + legacyRows.length + " 个已重新启用的遗留救援标记（disabled:false）。清理只移除本插件标记，保留现有 id 和 disabled:false，不等于再次恢复启用。"));
    }
    if (anomalies.length) {
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", anomalies.length + " 个救援标记结构异常，已保持只读，不会自动删除或改写。"));
    }
    if ((rows.length || legacyRows.length) && data.writable !== true) {
      // 只读/不可写时不显示可执行写入按钮，只说明原因；服务端 /restore 仍会独立复核。
      card.appendChild(el("div", "dshm-sec-note dshm-sec-note-error", "当前状态只读或不可写，暂时不能回滚救援写入。" + (data.readOnlyReason ? "原因：" + String(data.readOnlyReason) : "")));
    } else if (rows.length || legacyRows.length) {
      var busy = model.busy || taskBusy();
      var row = el("div", "dshm-sec-row");
      row.appendChild(button(normalRescueActionLabel(rows.length, legacyRows.length), {
        disabled: busy,
        title: busy ? "当前有任务进行中或面板忙碌，完成后再操作" : "只处理本插件精确标记：活跃项恢复；遗留项仅清理标记",
        onClick: restoreRescue
      }));
      card.appendChild(row);
      if (busy) card.appendChild(el("div", "dshm-sec-sub", "当前有任务进行中，完成后再操作；不会绕过服务端检查。"));
    }
    var names = [];
    for (var i = 0; i < rows.length; i += 1) {
      var item = rows[i];
      var name = typeof item === "string" ? item : String((item && (item.id || item.name)) || "");
      if (name) names.push("活跃：" + name);
    }
    for (var j = 0; j < legacyRows.length; j += 1) {
      var legacyItem = legacyRows[j];
      var legacyName = typeof legacyItem === "string" ? legacyItem : String((legacyItem && (legacyItem.id || legacyItem.name)) || "");
      if (legacyName) names.push("遗留：" + legacyName);
    }
    if (names.length) card.appendChild(el("div", "dshm-sec-sub", names.join(" · ")));
    body.appendChild(card);
  }

  function helpSection(container, title) {
    container.appendChild(el("h4", "", title));
  }

  function helpParagraph(container, text) {
    container.appendChild(el("p", "", text));
  }

  function helpSteps(container, ordered, items) {
    var list = el(ordered === true ? "ol" : "ul", "");
    for (var i = 0; i < items.length; i += 1) list.appendChild(el("li", "", items[i]));
    container.appendChild(list);
  }

  function renderCompactHelp(container) {
    helpSection(container, "先看最常用的四步");
    helpSteps(container, false, [
      "先看上面的“状态 / 诊断”：确认救援、备份服务和旧备份插件状态是否正常。",
      "要留后路就先点“紧急备份”；第一次点击只是准备，再点一次确认后才会开始。",
      "恢复只用于全新的空实例：选中备份 → 预览 → 确认 → 恢复；完成后必须冷重启。",
      "更完整的说明在侧边栏“安全中心”里；本说明只讲最常用、最关键的操作。"
    ]);
    helpParagraph(container, "提示：备份包含明文聊天和工作区内容，请不要上传到公开仓库或对话。");
  }

  function renderFullHelp(container, emergency) {
    if (emergency) {
      helpSection(container, "现在是什么情况");
      helpParagraph(container, "DSHM 检测到插件加载失败，正常界面起不来，所以显示救援页。这里的操作只负责“让 DSHM 先启动”，不会自动修复或删除插件本身。");
      helpSection(container, "怎么做紧急备份");
      helpSteps(container, true, [
        "点“紧急备份”。第一次点击只是准备，不会马上开始。",
        "看清提示后，再点一次确认。",
        "等待进度走完；不要关闭页面或重复提交。紧急备份包含明文内容，不会标记为健康基线。"
      ]);
      helpSection(container, "怎么选择备份并恢复");
      helpSteps(container, true, [
        "本次救援页不提供恢复按钮；先让 DSHM 正常启动，再从安全中心的“备份/恢复”进入。",
        "在备份列表里选中一条备份。",
        "先点“预览”，确认目标全新、版本一致、无冲突、容量足够。",
        "按提示确认恢复；跨版本必须先勾选风险并再次确认。"
      ]);
      helpSection(container, "什么时候用“停用”");
      helpParagraph(container, "只在确认某个第三方插件导致启动失败时使用：勾选它并点“停用所选并等待重启”。不要停用 @deepseek-ai/* 内置行、救援插件自身或无法确认来源的行。停错了可以点“恢复救援停用项”回滚。");
      helpSection(container, "恢复前要注意什么");
      helpParagraph(container, "先备份；确认目标是全新的空实例；恢复前和恢复过程中不要新建会话、工作区或修改工作区文件；不要在主力实例上试验。");
      helpSection(container, "恢复后检查什么");
      helpParagraph(container, "写入成功后立即划掉后台重新打开应用（冷重启）；重启后核对会话、工作区、附件和文件是否都在；跨版本恢复还必须人工确认兼容性。最近一次结果可在“备份与恢复”里查看。");
      helpSection(container, "重要提醒");
      helpSteps(container, false, [
        "停用或回滚后必须冷重启，并在重启后重新检查是否生效。",
        "备份包含明文聊天和工作区内容，应妥善保管，不要上传公开仓库或对话。",
        "恢复只能用于全新实例；跨版本恢复不代表兼容性验收通过。",
        "恢复完成后立即冷重启，不要继续使用当前实例。",
        "紧急备份不等于健康基线。"
      ]);
      return;
    }
    helpSection(container, "这个面板是做什么的");
    helpParagraph(container, "它把 DSHM 的安全相关操作放在一个地方：看当前状态、做紧急备份、把备份恢复到全新实例，以及启动失败时的插件救援。所有写入都只在本机进行，需要你明确确认。");

    helpSection(container, "状态 / 诊断怎么看");
    helpParagraph(container, "最上面的“状态 / 诊断”列出运行版本、救援是否可写、备份服务状态、旧备份插件、当前任务和是否需要冷重启。绿色是正常，黄色或红色是需要处理的提示。看不懂时先截图或复制诊断，不要直接点恢复。");

    helpSection(container, "气泡有什么用");
    helpParagraph(container, "安全中心气泡默认不显示，可在侧边栏“安全中心”或下面的“气泡设置”中按需开启。开启后气泡可随时点开本面板；隐藏只影响显示，不影响自动备份、异常检测和救援，手动功能仍可从侧边栏“安全中心”进入。");

    helpSection(container, "紧急备份怎么用");
    helpSteps(container, true, [
      "点“紧急备份”。第一次点击只是准备，不会马上开始。",
      "看清提示后，再点一次“再次点击确认紧急备份”。",
      "等待进度条走完；不要关闭页面或重复提交。"
    ]);
    helpParagraph(container, "紧急备份会包含明文聊天和工作区内容，不会标记为健康基线。");

    helpSection(container, "备份恢复怎么做");
    helpSteps(container, true, [
      "在“备份列表”里点一条备份，先点“预览”。",
      "预览会检查文件完整性、目标是否全新、版本是否一致、路径冲突和容量。",
      "同版本备份确认后即可恢复；跨版本必须先勾选风险，再点一次确认。",
      "恢复完成后立即冷重启，并核对会话、工作区、附件和文件。"
    ]);
    helpParagraph(container, "恢复只能用于全新的空实例；不要在日常使用的实例上试验，也不要在恢复前、恢复中或恢复后的冷重启前新建会话、改动工作区文件。");

    helpSection(container, "异常救援怎么用（只在紧急救援状态出现）");
    helpParagraph(container, "只有检测到插件加载失败、进入紧急救援状态时，面板才会显示“停用选中行”和“回滚本插件救援写入”。正常状态不会显示停用按钮；如果之前救援写入过临时停用行，正常态会显示“救援写入待清理”，可在那时回滚。");
    helpSteps(container, false, [
      "勾选疑似故障的第三方插件，点“停用选中行”。",
      "冷重启后回到本面板，只读确认 loader 行是否已停用。",
      "如果确认是误停用，再点“回滚本插件救援写入”，并再次冷重启。"
    ]);
    helpParagraph(container, "不要停用 @deepseek-ai/* 内置行、救援插件自身或无法确认来源的行。");

    helpSection(container, "最近一次恢复结果怎么看");
    helpParagraph(container, "成功或失败的摘要、会话/工作区/文件数量、是否需要冷重启会直接显示。文件路径、跳过清单和完整报告等大段内容默认折叠，点“查看完整详情”展开，内容不会被截断。");

    helpSection(container, "重要提醒");
    helpSteps(container, false, [
      "停用或回滚后必须冷重启，并在重启后重新检查是否生效。",
      "备份包含明文聊天和工作区内容，应妥善保管，不要上传公开仓库或对话。",
      "恢复只能用于全新、同核心版本的实例；跨版本恢复必须额外确认，且不代表兼容性验收通过。",
      "执行恢复前、恢复过程中以及恢复完成后的冷重启前，不得创建任何对话、工作区或修改工作区文件。",
      "恢复完成后立即冷重启，不要继续使用当前实例。",
      "紧急备份不等于健康基线。"
    ]);
  }

  function renderHelp(body) {
    var emergency = model.emergency === true;
    var details = document.createElement("details");
    details.className = "dshm-sec-help";
    details.setAttribute("data-section", "help");
    details.setAttribute("data-role", "help");
    if (emergency && model.helpAutoOpenPending === true) {
      model.helpAutoOpenPending = false;
      model.helpOpen = true;
    }
    var open = model.helpOpen === true;
    if (open) details.open = true;
    var summaryText;
    if (emergency) summaryText = open ? "救援使用说明（可收起）" : "救援使用说明（点这里展开）";
    else if (model.entryMode === "bubble") summaryText = "使用说明 · 最常用的操作（点这里展开）";
    else summaryText = "详细使用说明（点这里展开）";
    details.appendChild(el("summary", "", summaryText));
    var content = el("div", "dshm-sec-help-body");
    if (!emergency && model.entryMode === "bubble") renderCompactHelp(content);
    else renderFullHelp(content, emergency);
    details.appendChild(content);
    details.addEventListener("toggle", function () {
      model.helpOpen = details.open === true;
    });
    body.appendChild(details);
  }

  function applyPreviewAppearance(node) {
    if (!node) return;
    try {
      var scale = bubbleScale();
      node.style.boxSizing = "border-box";
      node.style.overflow = "hidden";
      node.setAttribute("aria-label", uiPrefs.text);
      node.title = uiPrefs.text;
      if (model.image) {
        node.textContent = "";
        node.style.background = "transparent";
        node.style.backgroundImage = 'url("' + model.image.url + '")';
        node.style.backgroundSize = "contain";
        node.style.backgroundPosition = "center";
        node.style.backgroundRepeat = "no-repeat";
        node.style.backgroundOrigin = "border-box";
        node.style.backgroundClip = "border-box";
        node.style.border = "0";
        node.style.borderRadius = "0";
        node.style.boxShadow = "none";
        node.style.backdropFilter = "none";
        node.style.filter = "none";
        node.style.overflow = "visible";
        node.style.minWidth = "0";
        node.style.minHeight = "0";
        node.style.width = Math.round(48 * scale) + "px";
        node.style.height = Math.round(48 * scale) + "px";
        node.style.padding = "0";
        node.style.fontSize = "0";
        node.style.lineHeight = "0";
      } else {
        node.textContent = uiPrefs.text;
        node.style.backgroundImage = "none";
        node.style.background = uiPrefs.bg;
        node.style.color = uiPrefs.fg;
        node.style.width = "";
        node.style.height = "";
        node.style.minWidth = "";
        node.style.minHeight = Math.round(30 * scale) + "px";
        node.style.padding = Math.round(9 * scale) + "px " + Math.round(14 * scale) + "px";
        node.style.fontSize = Math.round(12 * scale * 10) / 10 + "px";
        node.style.lineHeight = "1";
        node.style.borderRadius = "999px";
        node.style.border = "1px solid rgba(0,0,0,.18)";
        node.style.boxShadow = "";
        node.style.backdropFilter = "";
        node.style.filter = "";
        node.style.backgroundOrigin = "";
        node.style.backgroundClip = "";
        node.style.overflow = "";
      }
    } catch (error) {
      // ignore
    }
  }

  function updateBubblePreview() {
    try {
      var node = model.panel && model.panel.body ? model.panel.body.querySelector('[data-role="bubble-preview"]') : null;
      applyPreviewAppearance(node);
    } catch (error) {
      // ignore
    }
  }

  function renderBubbleSettingsOnly() {
    try {
      if (model.panel) renderPanel();
    } catch (error) {
      // ignore
    }
  }

  function normalizeHexColor(value) {
    try {
      var text = String(value === undefined || value === null ? "" : value).trim();
      if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase();
    } catch (error) {
      // ignore
    }
    return null;
  }

  function syncSwatches(kind) {
    try {
      var act = kind + "-swatch";
      var current = kind === "bg" ? uiPrefs.bg : uiPrefs.fg;
      var nodes = model.panel.body.querySelectorAll('[data-act="' + act + '"]');
      for (var i = 0; i < nodes.length; i += 1) {
        var color = String(nodes[i].getAttribute("data-color") || "").toLowerCase();
        nodes[i].setAttribute("aria-pressed", color === current ? "true" : "false");
      }
    } catch (error) {
      // ignore
    }
  }

  function syncImageUI() {
    try {
      var body = model.panel && model.panel.body;
      if (!body) return;
      var nameNode = body.querySelector('[data-role="image-name"]');
      if (nameNode) {
        if (model.imageBusy) nameNode.textContent = "正在读取图片……";
        else if (model.pendingStoredImage) nameNode.textContent = "正在恢复已保存图片……";
        else if (model.image) {
          nameNode.textContent = String(model.image.name) + " · " + formatSize(model.image.size) + " · " + String(BUBBLE_IMAGE_TYPES[model.image.type] || "图片");
        } else nameNode.textContent = "未选择图片";
      }
      var errorNode = body.querySelector('[data-role="image-error"]');
      if (errorNode) errorNode.textContent = model.imageError || "";
      var clear = body.querySelector('[data-act="bubble-image-clear"]');
      if (clear) clear.disabled = !model.image && model.imageBusy !== true && !model.pendingStoredImage;
    } catch (error) {
      // ignore
    }
  }

  function normalizeRemoteUiPrefs(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var text = sanitizeBubbleText(raw.text, DEFAULT_BUBBLE_TEXT);
    var bg = normalizeHexColor(raw.bg) || DEFAULT_BUBBLE_BG;
    var fg = normalizeHexColor(raw.fg) || DEFAULT_BUBBLE_FG;
    var scale = Number(raw.scale);
    if (!isFinite(scale) || Math.round(scale) !== scale || scale < BUBBLE_SCALE_MIN || scale > BUBBLE_SCALE_MAX) scale = DEFAULT_BUBBLE_SCALE;
    var image = null;
    if (raw.image && typeof raw.image === "object") {
      var dataUrl = String(raw.image.dataUrl || "");
      var type = String(raw.image.type || "").toLowerCase();
      var size = Number(raw.image.size);
      var name = String(raw.image.name || "image");
      if (BUBBLE_IMAGE_TYPES[type] && /^data:image\/(?:png|jpeg|webp|gif);base64,/.test(dataUrl) && isFinite(size) && size > 0 && size <= BUBBLE_IMAGE_MAX_BYTES) {
        image = { url: dataUrl, name: name, type: type, size: size };
      }
    }
    return { text: text, bg: bg, fg: fg, scale: scale, hideBubble: raw.hideBubble === true, image: image };
  }

  function storedImageIsCurrent(token, imageToken, selectionSeq) {
    return token === model.prefsLoadSeq &&
      imageToken === model.storedImageToken &&
      model.imageSeq === selectionSeq &&
      model.prefsDirty.image !== true;
  }

  function decodeStoredImage(image, token, selectionSeq) {
    var imageToken = ++model.storedImageToken;
    model.pendingStoredImage = image;
    model.imageError = "";
    syncImageUI();
    var fail = function (message) {
      if (!storedImageIsCurrent(token, imageToken, selectionSeq)) return;
      model.pendingStoredImage = null;
      model.imageError = message || "已保存的图片无法解码，已保留文字气泡。";
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      syncImageUI();
    };
    if (typeof Image !== "function") {
      fail("已保存的图片无法在当前环境解码，已保留文字气泡。");
      return;
    }
    var probe = new Image();
    probe.onload = function () {
      if (!storedImageIsCurrent(token, imageToken, selectionSeq)) return;
      var width = Number(probe.naturalWidth) || 0;
      var height = Number(probe.naturalHeight) || 0;
      if (!(width > 0 && height > 0)) {
        fail("已保存的图片无法解码，已保留文字气泡。");
        return;
      }
      if (!model.image) {
        model.image = { url: image.url, name: image.name, type: image.type, size: image.size, width: width, height: height };
      }
      model.pendingStoredImage = null;
      model.imageError = "";
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      syncImageUI();
    };
    probe.onerror = function () {
      fail("已保存的图片无法解码，已保留文字气泡。");
    };
    try {
      probe.src = image.url;
    } catch (error) {
      fail("已保存的图片无法解码，已保留文字气泡。");
    }
  }

  function applyRemoteUiPrefs(prefs, token) {
    if (!prefs || token !== model.prefsLoadSeq) return;
    var dirty = model.prefsDirty;
    if (dirty.text !== true) uiPrefs.text = prefs.text;
    if (dirty.bg !== true) uiPrefs.bg = prefs.bg;
    if (dirty.fg !== true) uiPrefs.fg = prefs.fg;
    if (dirty.scale !== true) uiPrefs.scale = prefs.scale;
    if (dirty.hideBubble !== true) uiPrefs.hideBubble = prefs.hideBubble;
    if (uiPrefs.hideBubble === true) {
      removeLauncher();
      removeEdgeEntry();
    } else {
      showLauncher();
    }
    ensureSidebarEntry();
    applyLauncherAppearance(model.launcher);
    if (dirty.image !== true) {
      if (prefs.image) {
        if (!model.image && !model.pendingStoredImage) {
          decodeStoredImage(prefs.image, token, model.imageSeq);
        }
      } else {
        model.pendingStoredImage = null;
        model.storedImageToken += 1;
        model.image = null;
        model.imageError = "";
        updateBubblePreview();
        syncImageUI();
      }
    }
    if (model.open) renderPanel();
  }

  function ensureUiPrefsLoaded() {
    if (model.prefsLoadPromise) return model.prefsLoadPromise;
    var token = ++model.prefsLoadSeq;
    model.prefsLoadPromise = request("GET", "/ui-prefs").then(function (payload) {
      model.prefsLoaded = true;
      if (token !== model.prefsLoadSeq) {
        model.prefsLoadSettled = true;
        return;
      }
      var prefs = normalizeRemoteUiPrefs(payload && payload.prefs);
      if (prefs) applyRemoteUiPrefs(prefs, token);
      model.prefsLoadSettled = true;
      model.prefsLoadOk = prefs !== null;
      if (model.prefsSavePending) flushUiPrefsSave();
    }).catch(function () {
      // 读取失败不阻断安全中心、失败页救援或其他 Host 状态加载。
      model.prefsLoaded = true;
      model.prefsLoadSettled = true;
      model.prefsLoadOk = false;
      if (model.prefsSavePending) flushUiPrefsSave();
    });
    return model.prefsLoadPromise;
  }

  function buildUiPrefsPayload() {
    var scale = Number(uiPrefs.scale);
    if (!isFinite(scale)) scale = DEFAULT_BUBBLE_SCALE;
    scale = Math.max(BUBBLE_SCALE_MIN, Math.min(BUBBLE_SCALE_MAX, Math.round(scale)));
    return {
      text: sanitizeBubbleText(uiPrefs.text, DEFAULT_BUBBLE_TEXT),
      bg: normalizeHexColor(uiPrefs.bg) || DEFAULT_BUBBLE_BG,
      fg: normalizeHexColor(uiPrefs.fg) || DEFAULT_BUBBLE_FG,
      scale: scale,
      hideBubble: uiPrefs.hideBubble === true,
      image: (model.image || model.pendingStoredImage) ? {
        dataUrl: (model.image || model.pendingStoredImage).url,
        name: String((model.image || model.pendingStoredImage).name || "image"),
        type: String((model.image || model.pendingStoredImage).type || ""),
        size: Number((model.image || model.pendingStoredImage).size) || 0,
      } : null,
    };
  }

  function syncPrefsSaveUI() {
    try {
      var node = model.panel && model.panel.body ? model.panel.body.querySelector('[data-role="prefs-save-error"]') : null;
      if (!node) return;
      node.textContent = model.prefsSaveError || "";
      node.style.display = model.prefsSaveError ? "" : "none";
    } catch (error) {
      // ignore
    }
  }

  function flushUiPrefsSave() {
    if (!model.prefsSavePending) return;
    if (!model.prefsLoadSettled) {
      if (!model.prefsLoadPromise) ensureUiPrefsLoaded();
      return;
    }
    if (!model.prefsLoadOk) {
      model.prefsSavePending = false;
      model.prefsSaveError = "本页已生效，但保存失败，重启后可能恢复。";
      syncPrefsSaveUI();
      setStatus(model.prefsSaveError, "error");
      return;
    }
    model.prefsSavePending = false;
    var revision = model.prefsRevision;
    var payload = null;
    try {
      payload = buildUiPrefsPayload();
    } catch (error) {
      model.prefsSaveError = "本页已生效，但保存失败，重启后可能恢复。";
      syncPrefsSaveUI();
      return;
    }
    model.prefsSaveInFlight = true;
    request("PUT", "/ui-prefs", payload).then(function (response) {
      model.prefsSaveInFlight = false;
      if (!response || response.ok !== true) throw new Error("Host 未确认保存");
      if (model.prefsRevision !== revision) {
        model.prefsSavePending = true;
        flushUiPrefsSave();
        return;
      }
      model.prefsSaveError = "";
      syncPrefsSaveUI();
    }).catch(function () {
      model.prefsSaveInFlight = false;
      if (model.prefsRevision !== revision) {
        model.prefsSavePending = true;
        flushUiPrefsSave();
        return;
      }
      model.prefsSaveError = "本页已生效，但保存失败，重启后可能恢复。";
      syncPrefsSaveUI();
      setStatus(model.prefsSaveError, "error");
    });
  }

  function scheduleUiPrefsSave() {
    try {
      if (model.prefsSaveTimer) clearTimeout(model.prefsSaveTimer);
      model.prefsSaveTimer = setTimeout(function () {
        model.prefsSaveTimer = null;
        model.prefsSavePending = true;
        if (!model.prefsSaveInFlight) flushUiPrefsSave();
      }, 300);
    } catch (error) {
      model.prefsSavePending = true;
      if (!model.prefsSaveInFlight) flushUiPrefsSave();
    }
  }

  function markUiPrefsChanged(field) {
    if (field === "appearance") {
      model.prefsDirty.text = true;
      model.prefsDirty.bg = true;
      model.prefsDirty.fg = true;
      model.prefsDirty.scale = true;
      model.prefsDirty.image = true;
    } else if (field && model.prefsDirty[field] !== undefined) {
      model.prefsDirty[field] = true;
    }
    model.prefsRevision += 1;
    model.prefsSaveError = "";
    syncPrefsSaveUI();
    scheduleUiPrefsSave();
  }

  function cancelImageIo() {
    try {
      if (model.imageReader && typeof model.imageReader.abort === "function") model.imageReader.abort();
    } catch (error) {
      // ignore
    }
    model.imageReader = null;
    try {
      if (model.imageDecoder) {
        model.imageDecoder.onload = null;
        model.imageDecoder.onerror = null;
      }
    } catch (error) {
      // ignore
    }
    model.imageDecoder = null;
    model.storedImageToken += 1;
    model.pendingStoredImage = null;
    model.imageBusy = false;
  }

  function invalidateImageSelection() {
    model.imageSeq += 1;
    cancelImageIo();
    return model.imageSeq;
  }

  function failImageSelection(seq, message) {
    if (seq !== model.imageSeq) return;
    model.imageBusy = false;
    model.imageReader = null;
    model.imageDecoder = null;
    model.imageError = message;
    syncImageUI();
  }

  function decodeImageData(url, seq, file, kind) {
    if (typeof Image !== "function") {
      failImageSelection(seq, "当前环境无法执行图片解码；此前有效图片保持不变。");
      return;
    }
    var image = new Image();
    model.imageDecoder = image;
    image.onload = function () {
      if (seq !== model.imageSeq) return;
      model.imageDecoder = null;
      var width = Number(image.naturalWidth) || 0;
      var height = Number(image.naturalHeight) || 0;
      if (!(width > 0 && height > 0)) {
        failImageSelection(seq, "图片内容无法解码或已损坏；此前有效图片保持不变。");
        return;
      }
      model.image = {
        url: url,
        name: String(file.name || "image"),
        size: Number(file.size) || 0,
        type: kind,
        width: width,
        height: height
      };
      model.imageError = "";
      model.imageBusy = false;
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      syncImageUI();
      markUiPrefsChanged("image");
    };
    image.onerror = function () {
      if (seq !== model.imageSeq) return;
      model.imageDecoder = null;
      failImageSelection(seq, "图片内容无法解码或已损坏；此前有效图片保持不变。");
    };
    try {
      image.src = url;
    } catch (error) {
      if (seq !== model.imageSeq) return;
      model.imageDecoder = null;
      failImageSelection(seq, "图片内容无法解码或已损坏；此前有效图片保持不变。");
    }
  }

  function syncScaleUI() {
    try {
      var node = model.panel && model.panel.body ? model.panel.body.querySelector('[data-role="scale-value"]') : null;
      if (node) node.textContent = String(uiPrefs.scale) + "%";
    } catch (error) {
      // ignore
    }
  }

  function applyColorValue(kind, color) {
    if (kind !== "bg" && kind !== "fg") return;
    uiPrefs[kind] = color;
    model[kind + "Draft"] = null;
    model[kind + "Error"] = "";
    applyLauncherAppearance(model.launcher);
    updateBubblePreview();
    syncSwatches(kind);
    markUiPrefsChanged(kind);
    try {
      var input = model.panel.body.querySelector('[data-act="' + kind + '-hex"]');
      if (input) input.value = color;
      var errorNode = model.panel.body.querySelector('[data-role="' + kind + '-error"]');
      if (errorNode) errorNode.textContent = "";
    } catch (error) {
      // ignore
    }
  }

  function handleColorInput(kind, input, errorNode) {
    var raw = String(input.value || "");
    model[kind + "Draft"] = raw;
    var color = normalizeHexColor(raw);
    if (!color) {
      model[kind + "Error"] = "请输入有效的 #RRGGBB，例如 #2f6fed；当前气泡颜色保持不变。";
      if (errorNode) errorNode.textContent = model[kind + "Error"];
      return;
    }
    uiPrefs[kind] = color;
    model[kind + "Error"] = "";
    if (errorNode) errorNode.textContent = "";
    applyLauncherAppearance(model.launcher);
    updateBubblePreview();
    syncSwatches(kind);
    markUiPrefsChanged(kind);
  }

  function renderColorGroup(container, label, kind, presets) {
    var field = el("div", "dshm-sec-field");
    field.appendChild(el("label", "", label));
    var row = el("div", "dshm-sec-swatches");
    var current = kind === "bg" ? uiPrefs.bg : uiPrefs.fg;
    for (var i = 0; i < presets.length; i += 1) {
      (function (color) {
        var swatch = el("button", "dshm-sec-swatch");
        swatch.type = "button";
        swatch.style.background = color;
        swatch.setAttribute("data-act", kind + "-swatch");
        swatch.setAttribute("data-color", color);
        swatch.setAttribute("aria-label", label + " " + color);
        swatch.setAttribute("aria-pressed", color === current ? "true" : "false");
        swatch.addEventListener("click", function () {
          applyColorValue(kind, color);
        });
        row.appendChild(swatch);
      })(presets[i]);
    }
    field.appendChild(row);
    var input = el("input", "dshm-sec-hex");
    input.type = "text";
    input.maxLength = 7;
    input.value = model[kind + "Draft"] !== null ? model[kind + "Draft"] : current;
    input.setAttribute("data-act", kind + "-hex");
    input.setAttribute("aria-label", label + "十六进制");
    var errorNode = el("div", "dshm-sec-error");
    errorNode.setAttribute("data-role", kind + "-error");
    errorNode.textContent = model[kind + "Error"] || "";
    input.addEventListener("input", function () {
      handleColorInput(kind, input, errorNode);
    });
    input.addEventListener("change", function () {
      var color = normalizeHexColor(input.value);
      if (color) {
        uiPrefs[kind] = color;
        model[kind + "Draft"] = null;
        model[kind + "Error"] = "";
        input.value = color;
        if (errorNode) errorNode.textContent = "";
        applyLauncherAppearance(model.launcher);
        updateBubblePreview();
        syncSwatches(kind);
        markUiPrefsChanged(kind);
      }
    });
    field.appendChild(input);
    field.appendChild(errorNode);
    container.appendChild(field);
  }

  function imageKind(file) {
    try {
      var type = String(file && file.type ? file.type : "").toLowerCase();
      if (BUBBLE_IMAGE_TYPES[type]) return type;
      var name = String(file && file.name ? file.name : "").toLowerCase();
      if (/\.png$/.test(name)) return "image/png";
      if (/\.jpe?g$/.test(name)) return "image/jpeg";
      if (/\.webp$/.test(name)) return "image/webp";
      if (/\.gif$/.test(name)) return "image/gif";
    } catch (error) {
      // ignore
    }
    return "";
  }

  function handleImageFile(file, input) {
    if (!file) return;
    var seq = ++model.imageSeq;
    cancelImageIo();
    model.imageError = "";
    var kind = imageKind(file);
    if (!kind) {
      failImageSelection(seq, "不支持的图片类型：仅支持 PNG、JPEG、WebP、GIF；此前有效图片保持不变。");
      return;
    }
    if (Number(file.size) > BUBBLE_IMAGE_MAX_BYTES) {
      failImageSelection(seq, "图片超过 2 MiB 限制（当前 " + formatSize(file.size) + "）；此前有效图片保持不变。");
      return;
    }
    if (typeof FileReader !== "function") {
      failImageSelection(seq, "当前页面不支持本机图片读取；此前有效图片保持不变。");
      return;
    }
    model.imageBusy = true;
    syncImageUI();
    var reader = new FileReader();
    model.imageReader = reader;
    reader.onload = function () {
      if (seq !== model.imageSeq) return;
      model.imageReader = null;
      try {
        var url = String(reader.result || "");
        if (!/^data:image\//i.test(url)) {
          failImageSelection(seq, "读取到的图片数据无效；此前有效图片保持不变。");
          return;
        }
        decodeImageData(url, seq, file, kind);
      } catch (error) {
        failImageSelection(seq, "图片内容无法解码或已损坏；此前有效图片保持不变。");
      }
    };
    reader.onerror = function () {
      if (seq !== model.imageSeq) return;
      model.imageReader = null;
      failImageSelection(seq, "读取图片失败，请重新选择；此前有效图片保持不变。");
    };
    reader.onabort = function () {
      if (seq !== model.imageSeq) return;
      model.imageReader = null;
      model.imageBusy = false;
      syncImageUI();
    };
    try {
      reader.readAsDataURL(file);
    } catch (error) {
      if (seq !== model.imageSeq) return;
      model.imageReader = null;
      failImageSelection(seq, "读取图片失败：" + errorMessage(error));
    }
  }

  function resetAppearance() {
    invalidateImageSelection();
    uiPrefs.text = DEFAULT_BUBBLE_TEXT;
    uiPrefs.bg = DEFAULT_BUBBLE_BG;
    uiPrefs.fg = DEFAULT_BUBBLE_FG;
    uiPrefs.scale = DEFAULT_BUBBLE_SCALE;
    model.image = null;
    model.imageError = "";
    model.bgDraft = null;
    model.fgDraft = null;
    model.bgError = "";
    model.fgError = "";
    applyLauncherAppearance(model.launcher);
    markUiPrefsChanged("appearance");
    renderPanel();
  }

  function renderBubbleSettings(body) {
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "bubble");
    card.appendChild(el("div", "dshm-sec-section-title", "气泡设置"));
    card.appendChild(el("div", "dshm-sec-sub", "只改变气泡的显示与外观，不影响点击行为、功能入口，也不影响自动备份、异常检测或救援。"));

    var showField = el("div", "dshm-sec-field");
    var showLabel = document.createElement("label");
    showLabel.className = "dshm-sec-switch";
    var showBox = document.createElement("input");
    showBox.type = "checkbox";
    showBox.checked = uiPrefs.hideBubble !== true;
    showBox.setAttribute("data-act", "bubble-visible");
    showBox.addEventListener("change", function () {
      setLauncherHidden(showBox.checked !== true);
    });
    showLabel.appendChild(showBox);
    showLabel.appendChild(el("span", "", "显示安全中心气泡"));
    showField.appendChild(showLabel);
    card.appendChild(showField);
    card.appendChild(el("div", "dshm-sec-sub", "隐藏后气泡不再占用屏幕空间；手动功能仍可从侧边栏“安全中心”进入。若侧边栏暂不可用且气泡已隐藏，请重新显示气泡后再操作。"));
    card.appendChild(el("div", "dshm-sec-sub", "外观设置保存到本机 Host 的插件私有外观文件；不上传网络，页面重载或 DSHM 冷重启后仍会恢复。"));

    var textField = el("div", "dshm-sec-field");
    textField.appendChild(el("label", "", "气泡文字"));
    var textInput = el("input", "dshm-sec-input");
    textInput.type = "text";
    textInput.maxLength = 12;
    textInput.value = uiPrefs.text;
    textInput.setAttribute("data-act", "bubble-text");
    textInput.setAttribute("aria-label", "气泡文字");
    textInput.addEventListener("input", function () {
      var raw = String(textInput.value || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ");
      if (raw.length > 12) {
        raw = raw.slice(0, 12);
        textInput.value = raw;
      }
      uiPrefs.text = raw;
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      markUiPrefsChanged("text");
    });
    textInput.addEventListener("change", function () {
      uiPrefs.text = sanitizeBubbleText(textInput.value, DEFAULT_BUBBLE_TEXT);
      textInput.value = uiPrefs.text;
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      markUiPrefsChanged("text");
    });
    textField.appendChild(textInput);
    card.appendChild(textField);
    card.appendChild(el("div", "dshm-sec-sub", "图片模式下不叠加气泡文字；这里的文字继续作为无障碍名称和 title。"));

    renderColorGroup(card, "背景颜色", "bg", BUBBLE_BG_PRESETS);
    renderColorGroup(card, "文字颜色", "fg", BUBBLE_FG_PRESETS);

    var imageField = el("div", "dshm-sec-field");
    imageField.appendChild(el("label", "", "气泡图片"));
    var fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.className = "dshm-sec-file";
    fileInput.setAttribute("accept", "image/png,image/jpeg,image/webp,image/gif");
    fileInput.setAttribute("data-act", "bubble-image-file");
    fileInput.setAttribute("aria-label", "选择气泡图片");
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
      handleImageFile(file, fileInput);
      try { fileInput.value = ""; } catch (error) { /* ignore */ }
    });
    imageField.appendChild(fileInput);
    imageField.appendChild(button("上传图片", {
      onClick: function () {
        try { fileInput.click(); } catch (error) { setStatus("无法打开文件选择器：" + errorMessage(error), "error"); }
      }
    }));
    var clearImage = button("清除图片", {
      onClick: function () {
        invalidateImageSelection();
        model.image = null;
        model.imageError = "";
        applyLauncherAppearance(model.launcher);
        updateBubblePreview();
        syncImageUI();
        markUiPrefsChanged("image");
      }
    });
    clearImage.disabled = !model.image && model.imageBusy !== true && !model.pendingStoredImage;
    clearImage.setAttribute("data-act", "bubble-image-clear");
    imageField.appendChild(clearImage);
    var imageName = el("div", "dshm-sec-image-name", model.imageBusy
      ? "正在读取图片……"
      : (model.pendingStoredImage
        ? "正在恢复已保存图片……"
        : (model.image
        ? String(model.image.name) + " · " + formatSize(model.image.size) + " · " + String(BUBBLE_IMAGE_TYPES[model.image.type] || "图片")
        : "未选择图片")));
    imageName.setAttribute("data-role", "image-name");
    imageField.appendChild(imageName);
    var imageError = el("div", "dshm-sec-error");
    imageError.setAttribute("data-role", "image-error");
    imageError.textContent = model.imageError || "";
    imageField.appendChild(imageError);
    card.appendChild(imageField);
    card.appendChild(el("div", "dshm-sec-sub", "图片仅在本机页面通过 FileReader 读取并校验，随后保存到插件私有外观文件；不上传网络，不进入会话/工作区/备份包；支持 PNG、JPEG、WebP、GIF，单张不超过 2 MiB。"));

    var sizeField = el("div", "dshm-sec-field");
    sizeField.appendChild(el("label", "", "气泡大小"));
    var range = document.createElement("input");
    range.type = "range";
    range.className = "dshm-sec-range";
    range.min = String(BUBBLE_SCALE_MIN);
    range.max = String(BUBBLE_SCALE_MAX);
    range.step = "5";
    range.value = String(uiPrefs.scale);
    range.setAttribute("data-act", "bubble-scale");
    range.setAttribute("aria-label", "气泡大小百分比");
    var scaleValue = el("span", "dshm-sec-scale", String(uiPrefs.scale) + "%");
    scaleValue.setAttribute("data-role", "scale-value");
    range.addEventListener("input", function () {
      var value = Number(range.value);
      if (!isFinite(value)) value = DEFAULT_BUBBLE_SCALE;
      value = Math.max(BUBBLE_SCALE_MIN, Math.min(BUBBLE_SCALE_MAX, Math.round(value)));
      uiPrefs.scale = value;
      range.value = String(value);
      scaleValue.textContent = String(value) + "%";
      applyLauncherAppearance(model.launcher);
      updateBubblePreview();
      markUiPrefsChanged("scale");
    });
    sizeField.appendChild(range);
    sizeField.appendChild(scaleValue);
    card.appendChild(sizeField);

    var previewField = el("div", "dshm-sec-field");
    previewField.appendChild(el("label", "", "效果预览"));
    var preview = el("span", "dshm-sec-bubble-preview", uiPrefs.text);
    preview.setAttribute("data-role", "bubble-preview");
    applyPreviewAppearance(preview);
    previewField.appendChild(preview);
    card.appendChild(previewField);

    var saveError = el("div", "dshm-sec-note dshm-sec-note-error", model.prefsSaveError || "");
    saveError.setAttribute("data-role", "prefs-save-error");
    if (!model.prefsSaveError) saveError.style.display = "none";
    card.appendChild(saveError);

    var actions = el("div", "dshm-sec-row");
    actions.appendChild(button("恢复默认外观", {
      onClick: resetAppearance
    }));
    actions.appendChild(button("刷新状态", { disabled: model.busy, onClick: refreshState }));
    card.appendChild(actions);
    card.appendChild(el("div", "dshm-sec-sub", "颜色、文字、图片、大小和显示状态保存在本机 Host 私有外观文件；不上传网络，页面重载或 DSHM 冷重启后仍会恢复。"));
    body.appendChild(card);
  }

  function renderDiagnostics(body) {
    var data = model.data || {};
    var backup = backupState();
    var coexist = data.coexistence || (backup ? backup.coexistence : null);
    var card = el("div", "dshm-sec-card");
    card.setAttribute("data-section", "status");
    card.appendChild(el("div", "dshm-sec-section-title", "状态 / 诊断"));
    card.appendChild(el("div", "", "运行摘要"));
    function summaryRow(label, value) {
      var row = el("div", "dshm-sec-row");
      row.appendChild(el("strong", "", label + "："));
      row.appendChild(el("span", "", value));
      card.appendChild(row);
    }
    var rescueStatus = !dataReady() ? "不可用" : (data.writable === true ? "可用" : "只读");
    var coexistState = coexist && typeof coexist.state === "string" ? coexist.state : "";
    var coexistKnown = ["absent", "enabled", "disabled", "registered-unmounted"].indexOf(coexistState) !== -1;
    var backupStatus = "不可用";
    if (backup && backup.unavailable !== true) {
      if (!coexistKnown) backupStatus = "状态未知/只读不可用";
      else if (backup.writeAllowed === true) backupStatus = "可写入";
      else if (coexistState !== "absent") backupStatus = "共存只读";
      else backupStatus = "只读/不可用";
    }
    var oldStatus = "状态未知";
    if (coexistState === "absent") oldStatus = "已移除";
    else if (coexistState === "enabled") oldStatus = "仍存在并启用";
    else if (coexistState === "disabled") oldStatus = "仍存在但已停用";
    else if (coexistState === "registered-unmounted") oldStatus = "仍存在，未挂载";
    var taskStatus = "空闲";
    if (model.task) {
      taskStatus = taskPhaseLabel(model.task) + (typeof model.task.percent === "number" ? " " + model.task.percent + "%" : "");
    } else if (backup && backup.job) {
      taskStatus = String(backup.job.phase || "进行中");
    }
    summaryRow("运行版本", String(data.version || "未知"));
    summaryRow("救援", rescueStatus);
    summaryRow("备份", backupStatus);
    summaryRow("旧备份插件", oldStatus);
    summaryRow("当前任务", taskStatus);
    summaryRow("等待冷重启", backup && backup.restore && backup.restore.pendingRestart === true ? "是，必须冷重启" : "否");
    body.appendChild(card);
  }

  function disableSelected() {
    var id = String(model.selectedEntry || "");
    if (!id) { setStatus("先选择要停用的插件行。", "error"); return; }
    if (!window.confirm("停用 " + id + " ？\n\n只写入一个加载层（.dshm-plugin-rows.yml），不会自动叠加 home patch 或 bundles。写入后需要划掉后台重新打开应用。")) return;
    model.task = { label: "停用插件", kind: "rescue", state: "submitting", message: "正在提交停用写入…", percent: null };
    model.busy = true;
    renderPanel();
    request("POST", "/disable", { ids: [id] }).then(function (payload) {
      model.task = { label: "停用插件", kind: "rescue", state: "done", message: "已写入，待冷重启；重启后只读确认是否生效。", percent: null };
      setStatus("已写入停用行：" + id + "（mode=" + String(payload && payload.mode) + "）。" + RESTART_GUIDE, "ok");
      return refreshState();
    }).catch(function (error) {
      model.task = { label: "停用插件", kind: "rescue", state: "failed", message: errorMessage(error), percent: null };
      setStatus("停用失败：" + errorMessage(error), "error");
    }).then(function () {
      model.busy = false;
      renderPanel();
    });
  }

  function restoreRescue() {
    if (!window.confirm("回滚本插件写入的救援停用行？\n\n只删除本插件精确标记块；回滚可能重新启用故障插件。")) return;
    model.task = { label: "回滚救援写入", kind: "rescue", state: "submitting", message: "正在提交回滚写入…", percent: null };
    model.busy = true;
    renderPanel();
    request("POST", "/restore", {}).then(function (payload) {
      var restored = Array.isArray(payload && payload.restored) ? payload.restored.map(String) : [];
      var cleaned = Array.isArray(payload && payload.cleanedMarkers) ? payload.cleanedMarkers.map(String) : [];
      var anomalies = payload && Array.isArray(payload.anomalies) ? payload.anomalies : [];
      var message = "";
      if (restored.length) message += "已恢复 " + restored.length + " 个救援停用项。" + RESTART_GUIDE + "。";
      if (cleaned.length) message += "已清理 " + cleaned.length + " 个遗留救援标记；相关 entry 仍保持 disabled:false。";
      if (!restored.length && !cleaned.length) message = "没有实际变更：没有可恢复的活跃救援项，也没有可清理的遗留标记。";
      if (anomalies.length) message += "另有 " + anomalies.length + " 个异常标记未处理。";
      model.task = { label: "回滚救援写入", kind: "rescue", state: "done", message: message, percent: null };
      setStatus(message, restored.length || cleaned.length ? "ok" : "warn");
      return refreshState().then(function () {
        if (model.stateError) {
          model.task = { label: "回滚救援写入", kind: "rescue", state: "failed", message: "写入请求已返回，但状态刷新失败；结果未确认，请手动刷新。", percent: null };
          renderPanel();
        }
      });
    }).catch(function (error) {
      model.task = { label: "回滚救援写入", kind: "rescue", state: "failed", message: errorMessage(error), percent: null };
      setStatus("回滚失败：" + errorMessage(error), "error");
    }).then(function () {
      model.busy = false;
      renderPanel();
    });
  }

  function stopJobPolling() {
    // generation 递增让所有在途响应对应的旧链失效；关闭面板/重开/手动刷新都不会
    // 出现“旧响应覆盖新状态”或第二条轮询链。
    model.jobGeneration += 1;
    model.jobRequestInFlight = false;
    if (model.jobTimer) {
      clearTimeout(model.jobTimer);
      model.jobTimer = null;
    }
  }

  function startJobPolling() {
    stopJobPolling();
    model.jobAttempts = 0;
    model.jobFailures = 0;
    scheduleJobPoll();
  }

  function scheduleJobPoll() {
    if (!model.open) return;
    if (model.jobAttempts >= JOB_POLL_MAX) {
      if (model.task && (model.task.state === "running" || model.task.state === "submitting")) {
        // 只是停止自动获取；Host 任务可能仍在处理，不能据此判定 Host 失败。
        model.task.state = "timeout";
        model.task.message = "已停止自动刷新；Host 任务可能仍在处理，请手动刷新状态。";
        renderPanel();
      }
      return;
    }
    // single-flight：已有计时器或在途请求时不再创建新链。
    if (model.jobTimer || model.jobRequestInFlight) return;
    var generation = model.jobGeneration;
    model.jobTimer = setTimeout(function () {
      model.jobTimer = null;
      if (generation !== model.jobGeneration || model.jobRequestInFlight) return;
      model.jobRequestInFlight = true;
      model.jobAttempts += 1;
      request("GET", "/backup/api/state").then(function (payload) {
        if (generation !== model.jobGeneration) return null;
        if (!model.data) model.data = {};
        model.data.backup = payload;
        reconcileTaskWithJob(payload && payload.job, { allowAdopt: true });
        renderPanel();
        return payload && payload.job ? payload.job : null;
      }).then(function (job) {
        if (generation !== model.jobGeneration) return;
        model.jobRequestInFlight = false;
        if (!model.open) return;
        var pending = !!(model.task && (model.task.state === "running" || model.task.state === "submitting"));
        // 已绑定 jobId 的新任务可能在 Host 上还没出现，或轮询先看到旧 job：
        // 不能因为旧 job 已完成就停止等待新 job。
        var waitingForBoundJob = pending && model.task.jobId && (!job || job.id !== model.task.jobId);
        if (job && job.running === true) {
          scheduleJobPoll();
        } else if (waitingForBoundJob) {
          scheduleJobPoll();
        } else if (job) {
          stopJobPolling();
          refreshState();
        } else if (pending) {
          scheduleJobPoll();
        }
      }, function () {
        if (generation !== model.jobGeneration) return;
        model.jobRequestInFlight = false;
        model.jobFailures += 1;
        if (model.task && (model.task.state === "running" || model.task.state === "submitting")) {
          model.task.message = "进度更新暂时失败，正在重试";
          renderPanel();
        }
        if (model.jobAttempts < JOB_POLL_MAX) {
          scheduleJobPoll();
        } else if (model.task && model.task.state === "running") {
          model.task.state = "timeout";
          model.task.message = "已停止自动刷新；Host 任务可能仍在处理，请手动刷新状态。";
          renderPanel();
        }
      });
    }, JOB_POLL_MS);
  }

  // ── 16b. DSHM 侧边栏“安全中心”入口（纯 DOM 注入，不依赖 dsh.client） ─────
  // 目的：气泡只是快捷入口；隐藏气泡后，用户仍能从 DSHM 侧边栏打开同一套手动功能。
  // 侧边栏由 React 渲染，可能重绘；用 MutationObserver 低频率补挂，不修改应用状态。
  function findSidebarNav() {
    try {
      var toggles = document.querySelectorAll("[data-sidebar-toggle]");
      for (var index = 0; index < toggles.length; index += 1) {
        var node = toggles[index];
        for (var depth = 0; node && depth < 10; depth += 1) {
          var nav = node.querySelector ? node.querySelector("nav") : null;
          if (nav) return nav;
          node = node.parentElement || null;
        }
      }
    } catch (error) {
      // ignore
    }
    return null;
  }

  function buildSidebarEntry() {
    var entry = el("button", "dshm-sec-nav-entry");
    entry.type = "button";
    entry.setAttribute("data-dshm-security-sidebar", "1");
    entry.setAttribute("aria-label", "安全中心");
    entry.title = "安全中心";
    var icon = el("span", "dshm-sec-nav-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5.5c0 4.2-3 8-7 9.5-4-1.5-7-5.3-7-9.5V6z"/><path d="M8.8 12.1l2.1 2.1 4.3-4.4"/></svg>';
    entry.appendChild(icon);
    entry.appendChild(el("span", "dshm-sec-nav-label", "安全中心"));
    entry.addEventListener("click", function () {
      openPanel({ mode: "sidebar" });
    });
    return entry;
  }

  function updateSidebarEntryLayout() {
    try {
      var entry = model.sidebarEntry;
      var nav = findSidebarNav();
      if (!entry || !nav) return;
      var width = 0;
      try {
        var rect = nav.getBoundingClientRect ? nav.getBoundingClientRect() : null;
        width = rect && rect.width ? rect.width : 0;
      } catch (error) {
        width = 0;
      }
      if (width > 0 && width < 110) entry.classList.add("dshm-sec-nav-narrow");
      else entry.classList.remove("dshm-sec-nav-narrow");
    } catch (error) {
      // ignore
    }
  }

  function startSidebarObserver() {
    if (model.sidebarObserver || typeof MutationObserver === "undefined" || !document.body) return;
    var scheduled = false;
    try {
      var observer = new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        setTimeout(function () {
          scheduled = false;
          try {
            if (pageState() !== "healthy" || rescueEntryActive()) return;
            var nav = findSidebarNav();
            if (!nav) {
              // 用户明确隐藏气泡后，兜底悬浮入口不得再被观察器/重绘补挂出来。
              if (uiPrefs.hideBubble === true) removeEdgeEntry();
              else if (!model.edgeEntry) mountEdgeEntry();
              return;
            }
            if (model.sidebarEntry && model.sidebarEntry.parentNode === nav) {
              updateSidebarEntryLayout();
              return;
            }
            ensureSidebarEntry();
          } catch (error) {
            // ignore
          }
        }, 350);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      model.sidebarObserver = observer;
    } catch (error) {
      model.sidebarObserver = null;
    }
  }

  function mountEdgeEntry() {
    try {
      if (model.edgeEntry || uiPrefs.hideBubble === true || pageState() !== "healthy" || rescueEntryActive()) return;
      ensureStyle();
      var entry = el("button", "dshm-sec-edge-entry", "安全中心");
      entry.type = "button";
      entry.setAttribute("data-dshm-security-edge", "1");
      entry.setAttribute("aria-label", "打开安全中心");
      entry.addEventListener("click", function () {
        openPanel({ mode: "sidebar" });
      });
      document.body.appendChild(entry);
      model.edgeEntry = entry;
    } catch (error) {
      // ignore
    }
  }

  function removeEdgeEntry() {
    try {
      if (model.edgeEntry && model.edgeEntry.parentNode) model.edgeEntry.parentNode.removeChild(model.edgeEntry);
    } catch (error) {
      // ignore
    }
    model.edgeEntry = null;
  }

  function ensureSidebarEntry() {
    try {
      if (pageState() !== "healthy" || rescueEntryActive()) {
        removeSidebarEntry();
        return;
      }
      ensureStyle();
      var nav = findSidebarNav();
      if (!nav) {
        if (uiPrefs.hideBubble === true) removeEdgeEntry();
        else mountEdgeEntry();
        startSidebarObserver();
        return;
      }
      removeEdgeEntry();
      if (model.sidebarEntry && model.sidebarEntry.parentNode === nav) {
        updateSidebarEntryLayout();
        startSidebarObserver();
        return;
      }
      if (model.sidebarEntry && model.sidebarEntry.parentNode) {
        model.sidebarEntry.parentNode.removeChild(model.sidebarEntry);
      }
      var entry = buildSidebarEntry();
      var more = nav.querySelector ? nav.querySelector('button[aria-haspopup="menu"]') : null;
      if (more && more.parentNode === nav) nav.insertBefore(entry, more);
      else nav.appendChild(entry);
      model.sidebarEntry = entry;
      updateSidebarEntryLayout();
      startSidebarObserver();
    } catch (error) {
      // ignore：侧边栏注入失败不影响气泡、救援或任何安全功能
    }
  }

  function removeSidebarEntry() {
    try {
      if (model.sidebarEntry && model.sidebarEntry.parentNode) model.sidebarEntry.parentNode.removeChild(model.sidebarEntry);
    } catch (error) {
      // ignore
    }
    model.sidebarEntry = null;
    removeEdgeEntry();
  }

  function bootstrap() {
    try {
      if (pageState() !== "healthy" || rescueEntryActive()) return;
      request("GET", "/health").then(function (payload) {
        setRuntimeVersion(normalizeRuntimeVersion(payload));
        if (payload && payload.ok === true && pageState() === "healthy" && !rescueEntryActive()) {
          showLauncher();
          ensureSidebarEntry();
          // 侧边栏/面板可能晚于健康探测渲染：低频率补挂几次，之后交给 MutationObserver。
          setTimeout(ensureSidebarEntry, 700);
          setTimeout(ensureSidebarEntry, 2200);
        }
      }).catch(function () {
        setRuntimeVersion("");
        // Host 不可用：不显示虚假在线状态，也不显示面板
      });
    } catch (error) {
      // ignore
    }
  }

  function removeLauncher() {
    try {
      if (model.launcherCleanup) model.launcherCleanup();
    } catch (error) {
      // ignore
    }
    try {
      if (model.launcher && model.launcher.parentNode) model.launcher.parentNode.removeChild(model.launcher);
    } catch (error) {
      // ignore
    }
    model.launcher = null;
    model.launcherCleanup = null;
    model.launcherPositioned = false;
  }

  function onPageStateChange(state) {
    try {
      if (state === "healthy" && !rescueEntryActive()) {
        setTimeout(bootstrap, 0);
        return;
      }
      // 失败页/pending-only、loading、未知状态：安全中心启动器不得残留。
      removeLauncher();
      removeSidebarEntry();
      if ((state === "failure" || state === "loading") && model.open) closePanel();
    } catch (error) {
      // ignore
    }
  }

  // 供失败页救援界面打开“备份与恢复/状态诊断”视图；只暴露打开与关闭，不暴露任何写操作。
  try {
    window.__DSHM_SECURITY_CENTER__ = {
      open: function (options) { openPanel(options || {}); },
      close: function () { closePanel(); }
    };
  } catch (error) {
    // ignore
  }

  function start() {
    try {
      try { window.addEventListener("resize", updateSidebarEntryLayout); } catch (error) { /* ignore */ }
      setTimeout(ensureUiPrefsLoaded, 300);
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () {
          setTimeout(bootstrap, LAUNCH_DELAY_MS);
          try {
            var api = window.__DSHM_PAGE_STATE__;
            if (api && typeof api.onChange === "function") api.onChange(onPageStateChange);
          } catch (error) {
            // ignore
          }
        });
      } else {
        setTimeout(bootstrap, LAUNCH_DELAY_MS);
        try {
          var api = window.__DSHM_PAGE_STATE__;
          if (api && typeof api.onChange === "function") api.onChange(onPageStateChange);
        } catch (error) {
          // ignore
        }
      }
    } catch (error) {
      // ignore
    }
  }

  start();
})();
