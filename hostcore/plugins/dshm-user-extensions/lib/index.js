/**
 * DSHM 用户技能与命令设置分区（宿主半边）。
 *
 * 能力全部在浏览器半边（lib/client.js）与宿主 API（hostcore/app/dshm-extensions.cjs）。
 * 宿主半边保持空 apply，只为让 profile 的 insert 行能构造该插件、客户端 bundle 进加载图
 * （与 dshm-cloud-sync / dshm-office-system-preview 同构，见 check-plugin-module-format 门禁）。
 *
 * @module dshm-user-extensions
 */

const name = '@deepseek-ai/dshm-user-extensions';

function apply() {
}

export { apply, name };
