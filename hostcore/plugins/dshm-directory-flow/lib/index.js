/**
 * DSHM 目录选择流程插件 —— 宿主半边。
 *
 * 能力全部在浏览器半边（`lib/client.js`）：把官方工作区的三个 `directoryFlow`
 * 槽位注册成 native 流程，调用 WebApp 注入的 `__DSH_DIRECTORY_PICKER__.pick()`
 * （ArkTS 的 DocumentViewPicker）。宿主进程不需要参与，所以这里是空 apply()。
 *
 * @module dshm-directory-flow
 */

const name = '@deepseek-ai/dshm-directory-flow';

function apply() {
}

export { apply, name };
