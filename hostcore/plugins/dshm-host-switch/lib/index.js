/**
 * DSHM 主机切换插件 —— 宿主半边（有意为空）。
 *
 * 能力全部在客户端 `lib/client.js`（主机选择器/侧栏标识）与宿主
 * `device-control/hosts.json` + `/dshm-hosts/api/*` + `/__dshm_remote/*` 代理。
 * 保留本模块是为了让 cordis 的 profile 行能正常构造该插件并加载浏览器半边。
 *
 * @module @deepseek-ai/dshm-host-switch
 */

const name = '@deepseek-ai/dshm-host-switch';

function apply() {
}

export { apply, name };
