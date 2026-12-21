/**
 * DSHM 云同步插件 —— 浏览器半边（已迁移）。
 *
 * 云同步 UI 已从官方设置分区迁入「鸿蒙特性设置」（由
 * `@deepseek-ai/dshm-remote-pc-entry` 客户端统一渲染，三端同一套 DSH 原生样式）。
 * 本插件保留宿主挂载与包身份，不再向 `settings.section` 注册任何分区，
 * 避免设置里出现重复入口。
 *
 * 真正的登录/同步/导入仍由 ArkTS 侧执行，经 `__DSHM_BRIDGES__` 桥交互；
 * 浏览器侧逻辑见 `hostcore/plugins/dshm-remote-pc-entry/lib/client.js`。
 *
 * @module dshm-cloud-sync/client
 */

function apply() {
	/* 有意留空：入口已迁移到「鸿蒙特性设置」，本客户端模块只保留空壳以维持包身份。 */
}

const inject = ['slots'];
