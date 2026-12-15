'use strict';
/*
 * profile overlay YAML 写盘护栏（Issue #22 / #25，2026-12-11）
 *
 * 【要解决什么】宿主在运行期会改写 profile 的 `cordis.patch.yml`（市场启停、延迟挂载、
 * 插件移除、用户行迁移）。一旦生成的文本出现**重复 mapping key**（或缺 `- id:` 头的
 * 续行被带回），下一次启动核心解析直接 `YAMLParseError: Map keys must be unique`，
 * BOOT_45_PROFILE_START 失败、3120 永远不起——而写盘当下没有任何校验。
 *
 * 【做法】写盘前用**与核心同一个解析器**（核心树里的 `js-yaml`）解析一次：
 *   · 解析通过 ⇒ 走原子写（tmp + rename），与既有行为一致；
 *   · 解析失败 ⇒ **不覆盖**旧文件，返回失败原因（调用方只记日志）。
 * 解析器不可用（理论上不会）时降级为“不校验直接写”，并在返回值里标 `unavailable`，
 * 避免把“环境缺依赖”误判成“配置坏”。
 */
const fs = require('node:fs');
const path = require('node:path');

let cachedYaml;
let yamlLookupDone = false;

function loadYaml() {
  if (yamlLookupDone) return cachedYaml;
  yamlLookupDone = true;
  const candidates = [];
  const coreDir = process.env.DSHM_CORE_DIR || process.env.DSH_CORE_DIR || '';
  if (coreDir.length > 0) candidates.push(path.join(coreDir, 'node_modules', 'yaml'));
  candidates.push(path.join(__dirname, '..', '..', 'node_modules', 'yaml'));
  for (const candidate of candidates) {
    try {
      cachedYaml = require(candidate);
      return cachedYaml;
    } catch (e) { /* 换下一个候选 */ }
  }
  cachedYaml = null;
  return null;
}

/**
 * 校验 overlay 文本能否被核心解析器接受。
 * @param {string} text - 待写盘的 YAML 文本。
 * @returns {{ok:boolean, reason?:string, unavailable?:boolean}}
 */
function checkOverlayText(text) {
  const yaml = loadYaml();
  if (yaml === null) {
    return { ok: true, unavailable: true };
  }
  try {
    /* 与 hostcore/app/main.js 的 validatePatch 同款判据：uniqueKeys: true 判重。 */
    if (typeof yaml.parseDocument === 'function') {
      const document = yaml.parseDocument(text, { uniqueKeys: true });
      if (document.errors.length === 0) return { ok: true };
      const error = document.errors[0];
      return { ok: false, reason: String(error && error.message ? error.message : error).slice(0, 240) };
    }
    if (typeof yaml.load === 'function') {
      yaml.load(text);
      return { ok: true };
    }
    return { ok: true, unavailable: true };
  } catch (error) {
    const message = String(error && error.message ? error.message : error);
    return { ok: false, reason: message.slice(0, 240) };
  }
}

/**
 * 带校验的原子写。失败时旧文件保持不动。
 * @param {string} file - 目标文件。
 * @param {string} text - 新内容。
 * @returns {{ok:boolean, reason?:string, unavailable?:boolean}}
 */
function writeOverlaySync(file, text) {
  const verdict = checkOverlayText(text);
  if (!verdict.ok) return verdict;
  const tmp = `${file}.dshm-guard-${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
  return verdict;
}

module.exports = { checkOverlayText, writeOverlaySync };
