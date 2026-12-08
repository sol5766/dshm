/**
 * 打开外部链接（P2：Markdown 正文里的 `[文字](链接)`）。
 *
 * 【为什么需要这一层】会话正文里的链接如果只是"染成品牌色 + 下划线"却不能点，
 * 那就是本仓最忌讳的**假入口**（看着能点、点了没反应）。而"点了复制链接"又是**语义降级**：
 * 用户点链接的意图是"去看那个页面"。
 *
 * 【为什么用 `openLink` 而不是自己拼 Want】`openLink` 是系统给出的"用默认方式打开链接"
 * 那一件事（浏览器 / 已注册的应用链接），不需要我们猜 action 与 entity；
 * `appLinkingOnly: false` 表示"没有应用能接管时就用浏览器打开"，这正是我们要的兜底。
 *
 * 【失败不抛】调用方拿 `false` 去给一句提示（"无法打开该链接"），
 * 而不是把一个未捕获的异常丢进渲染循环。
 */

import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/openlink';

/**
 * EntryAbility 在 onCreate 时把自己的 UIAbilityContext 存进 AppStorage 的键。
 * 网页侧（ArkWeb 同步桥回调）拿不到可靠的 UIAbilityContext，靠这个兜底。
 */
export const OPEN_LINK_CTX_KEY: string = 'dshm.ability.context';

/** 只放行 http/https：其它 scheme（file:、want:、javascript:…）一律拒绝 */
export function isOpenableUrl(url: string): boolean {
  const lower: string = url.trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

/**
 * 用系统默认方式打开一个外部链接；返回是否成功。
 *
 * @param url 目标地址（非 http/https 会被直接拒绝）
 * @param context 可选的 UIAbilityContext。不传走 `getContext()`（页面/组件语境可用）；
 *        **从 EntryAbility 的 onCreate 里启动的常驻轮询（OpenLinkBridge）必须显式传** ——
 *        真机教训（语音桥同款）：在 onCreate 那个阶段 `getContext()` 拿不到可靠的
 *        UIAbilityContext，传到定时器里会更不可靠；显式传入才能保证 `openLink` 有 ctx 可用。
 */
export async function openExternalUrl(url: string, context?: common.UIAbilityContext): Promise<boolean> {
  if (!isOpenableUrl(url)) {
    hilog.warn(DOMAIN, TAG, 'rejected non-http url');
    return false;
  }
  /*
   * 【2026-12-01 真机修复：平板/手机上「登录不跳浏览器」】
   * 原来只用 `context ?? getContext()`。从 ArkWeb 的同步桥回调里调进来时，
   * `getContext()` 拿到的**不一定是 UIAbilityContext**（可能是应用级 context），
   * `openLink` 于是抛错，而这里只打一条 warn ⇒ 用户侧只看到"点了没反应"。
   * 现在按「显式传入 → AppStorage 里由 EntryAbility 存的 ctx → getContext()」三路取，
   * 并在拿不到 UIAbilityContext 时把原因说清楚（失败不再静默）。
   */
  try {
    let abilityCtx: common.UIAbilityContext | undefined = context;
    if (abilityCtx === undefined) {
      const stored = AppStorage.get<common.UIAbilityContext>(OPEN_LINK_CTX_KEY);
      if (stored !== undefined) {
        abilityCtx = stored;
      }
    }
    if (abilityCtx === undefined) {
      const fallback = getContext() as common.UIAbilityContext;
      abilityCtx = fallback;
    }
    if (abilityCtx === undefined) {
      hilog.error(DOMAIN, TAG, 'openLink 没有可用的 UIAbilityContext：url=%{public}s', url);
      return false;
    }
    await abilityCtx.openLink(url.trim(), { appLinkingOnly: false });
    hilog.info(DOMAIN, TAG, 'openLink ok: %{public}s', url);
    return true;
  } catch (err) {
    const e = err as BusinessError;
    /* 失败必须可见：以前这里只有 warn，真机上表现为"点了没反应、日志也找不到"。 */
    hilog.error(DOMAIN, TAG, 'openLink failed: code=%{public}d msg=%{public}s url=%{public}s',
      e.code, e.message, url);
    return false;
  }
}
