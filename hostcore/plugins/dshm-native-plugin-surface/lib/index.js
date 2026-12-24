/**
 * DSHM 端侧的 **原生设置页插件面**（宿主半边）。
 *
 * 这个包只是"让浏览器半边被 Loader 发现"的载体：浏览器半边经
 * `package.json` 的 `dsh.client` + `exports["./client"]` 注册（与
 * `dshm-office-system-preview` / `dshm-remote-pc-entry` 同构）。
 * 宿主半边**什么都不做**：不读环境变量、不建文件、不联网、不改 profile。
 *
 * 真正的入口在 `lib/client.js`，它只在原生在 document start 写入
 * `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = "settings"` 时才注册任何槽位；
 * 其它任何环境（桌面网页、手机浏览器、没有该全局的壳）都是零副作用。
 *
 * @module dshm-native-plugin-surface
 */

/** Loader 条目的诊断名（与 cordis.patch.yml 里的 `id` 一致）。 */
const name = "dshm-native-plugin-surface";

/** Host plugin body — no host-side behavior for this surface plugin. */
function apply() {}

export { apply, name };
