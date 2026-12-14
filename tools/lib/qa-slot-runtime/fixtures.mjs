/**
 * 合成测试夹具：不依赖任何第三方插件包，按契约 kind 生成"原包形状"的贡献。
 *
 * 夹具刻意保持最小：每个贡献只产出可数的节点，便于断言"到底有没有画出来"。
 * 空夹具（`emptyContribution`）是"空注册遮挡"场景的输入；高优先级夹具用来证明
 * `entriesOfSlot` 的赢家选择真的生效。
 */
import { RANK } from './slots.mjs';

export const SYNTHETIC_PLUGIN = 'qa-slot-runtime-synthetic';

/** 一条正常贡献：`count` 个节点，带稳定标签。 */
export function contribution(label, count = 1) {
  const nodes = Array.from({ length: Math.max(0, count) }, (_unused, index) => `${label}:${index}`);
  return {
    priority: RANK.extension,
    render: () => nodes
  };
}

/** 高优先级但空渲染：真实插件"注册了但这段没有内容"的形态。 */
export function emptyContribution() {
  return {
    priority: RANK.extension,
    render: () => []
  };
}

/** 会抛错的贡献：渲染异常不能把原生兜底一起带走，也不能被算成"已显示"。 */
export function throwingContribution() {
  return {
    priority: RANK.extension,
    render: () => { throw new Error('synthetic-render-failure'); }
  };
}

/** 原生/原版兜底：优先级最低，只在没有有效插件贡献时可见。 */
export function stockFallback(count = 1) {
  return {
    priority: RANK.fallback,
    render: () => Array.from({ length: count }, (_unused, index) => `stock:${index}`)
  };
}

/** 按槽位 kind 生成合适的键（list/chain 不需要 key；single/hoc 固定；keyed 用合成键）。 */
export function keyFor(kind, label = 'synthetic') {
  if (kind === 'keyed') { return `${label}-key`; }
  if (kind === 'list' || kind === 'chain') { return ''; }
  return '::single';
}
