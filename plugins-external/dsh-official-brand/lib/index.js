/**
 * dsh-official-brand —— 宿主半边。
 *
 * 【为什么几乎是空的】本插件的全部能力都在浏览器半边（`lib/client.js` 接管
 * `data-dshm-brand` 开关、回写官方标题与页面图标）。宿主进程不需要参与，
 * 所以这里只导出最小的 `apply()`，把插件挂进 cordis 生命周期 —— 与上游
 * `@deepseek-ai/dsh-client-ui-brand-official/lib/index.js` 的写法一致。
 *
 * 【为什么必须是 ESM】`package.json` 是 `"type": "module"`。在 ESM 里写
 * `exports.apply = apply` 不会报错，`exports` 只是个未定义变量，赋值静默失败
 * ⇒ `import()` 拿到空模块 ⇒ cordis 拿不到 `apply` ⇒ 插件永远不被构造，
 * 而且日志干净。所以这里用 `export`。
 */

/** 包名（与 `package.json` 的 `name` 逐字一致）。 */
const name = 'dsh-official-brand';

/** 宿主侧无操作：能力全部在浏览器半边。 */
function apply() {
  /* 有意留空：见文件头注。 */
}

export { apply, name };
