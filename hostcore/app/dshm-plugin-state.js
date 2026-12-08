'use strict';
/**
 * 插件状态"单一真源"的纯函数（邀测 #93/#94/#97）。
 *
 * 为什么需要：端侧把"已安装（dependencies 里有）"误显示成"已开启"，而运行态有
 * `enabled`（开关）与 `fiberPhase`（实际挂载）两个独立字段。BUG-REPORT.md 干净重启后
 * 15 个用户插件是 enabled:false + fiberPhase:null，插件页却让用户以为开着。
 *
 * 本模块只做状态归并，不碰文件、不猜上游 API：
 *   declared = 用户行 ∪ 市场行 ∪ dependencies
 *   enabled  = patch 最终 disabled 语义（调用方传入，true=开）
 *   mounted  = loader 里实际存在（调用方传入）
 *   reason   = 为什么不一致（可诊断，不静默）
 */
function pluginState({ id, name, declared = false, enabled = false, mounted = false, loadError = '' }) {
  let reason = '';
  if (!declared) reason = 'not-installed';
  else if (enabled && !mounted) reason = loadError || 'enabled-but-not-mounted';
  else if (!enabled && mounted) reason = 'mounted-but-disabled';
  return {
    id,
    name: name ?? id,
    declared: Boolean(declared),
    enabled: Boolean(enabled),
    mounted: Boolean(mounted),
    reason,
    consistent: reason === '',
  };
}

/** 从"行文本"里读出每行的 id 与 disabled 覆盖（纯文本，不解析完整 YAML）。 */
function parseRowDisabled(text = '') {
  const out = new Map();
  for (const raw of String(text).split('\n')) {
    const m = /^\s*-\s+id:\s*['"]?([^\s'"]+)['"]?/.exec(raw);
    if (m !== null) out.set(m[1], false);
    const d = /^\s*-\s+id:\s*['"]?([^\s'"]+)['"]?|^\s+disabled:\s*(true|false)\b/.exec(raw);
    if (d !== null && d[2] !== undefined) {
      const last = Array.from(out.keys()).pop();
      if (last !== undefined) out.set(last, d[2] === 'true');
    }
  }
  return out;
}

module.exports = { pluginState, parseRowDisabled };
