/**
 * 字符串资源的**取值**入口（E147）。
 *
 * 【为什么需要它】`Text('…')` 这类**渲染绑定**直接写 `$r('app.string.x')` 即可，
 * 系统按当前语言解析；但**运行时状态字符串**（`this.note = …` 这样的 string 字段）
 * 不行——ArkTS 不会把资源引用解析成文本。正确做法是经**资源管理器**取值。
 *
 * 【为什么放在 platform 而不是某个页面】状态文案会出现在多个视图里
 * （Index、SettingsPane、ConversationPane…）；实现只留一份，谁都别再写第二遍——
 * 否则迟早出现"某处取不到就返回 undefined、另一处抛异常"的不一致。
 *
 * 【取不到时不抛】资源缺失或上下文不可用时返回空串，由调用方决定回落到什么文案。
 * 文案取不到**不该让操作失败**——那是本末倒置。
 */
import { common } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0x0000;
const TAG: string = 'DSHM-I18N';

/**
 * 模块级上下文缓存：供没有 Context 形参的平台引擎层（sync/*、system/*）取本地化文案。
 * 由各宿主在拿到 Context 时调用 `bindStringsContext()`（attachAccount / aboutToAppear / onCreate）。
 * 只保存引用用于取字符串，不持有生命周期所有权。
 */
let stringsContext: common.Context | undefined = undefined;

/** 绑定/刷新平台模块的字符串取值上下文（宿主 Context 可用时调用）。 */
export function bindStringsContext(context: common.Context): void {
  if (context !== undefined && context !== null) {
    stringsContext = context;
  }
}

/** 当前绑定的上下文（可能为 undefined）。 */
export function boundStringsContext(): common.Context | undefined {
  return stringsContext;
}

/**
 * 取本地化文本。
 *
 * @param context - UI 上下文（由视图层传入：本模块没有 UI，`getContext()` 在这里拿不到）
 * @param id - 资源引用（`$r('app.string.…')`）
 * @returns 当前语言下的文本；取不到时为空串（**不抛**）
 */
export function localized(context: common.Context, id: Resource): string {
  try {
    return context.resourceManager.getStringSync(id.id);
  } catch (e) {
    const err = e as Error;
    hilog.warn(DOMAIN, TAG, '取字符串资源失败（id=%{public}d）：%{public}s', id.id, err.message);
    return '';
  }
}

/**
 * 取本地化文本，取不到时用 `fallback` 兜底。
 *
 * 【为什么要有兜底版本】绝大多数状态文案"必须有话说"：空白会让人以为操作没发生。
 * 调用方给出与资源内容等价的回落文案即可（通常是英文常量，避免在共享层硬编码中文）。
 */
export function localizedOr(context: common.Context, id: Resource, fallback: string): string {
  const text: string = localized(context, id);
  return text.length > 0 ? text : fallback;
}

/** 取本地化文本并用位置占位符（`%1$s` / `%1$d` / `%2$s`）替换参数。 */
export function localizedArgs(context: common.Context, id: Resource, args: Array<string>,
  fallback?: string): string {
  let text: string = localized(context, id);
  if (text.length === 0) {
    text = fallback ?? '';
  }
  for (let i: number = 0; i < args.length; i++) {
    const n: string = String(i + 1);
    text = text.split('%' + n + '$d').join(args[i]).split('%' + n + '$s').join(args[i]);
  }
  return text;
}

/**
 * 平台模块层取文案：优先显式 `context`，其次模块级缓存上下文；都不可用返回 `fallback`
 * （通常是英文常量——共享层禁止硬编码中文）。
 */
export function t(context: common.Context | undefined, id: Resource, fallback: string): string {
  const ctx: common.Context | undefined = context ?? stringsContext;
  if (ctx === undefined) {
    return fallback;
  }
  const text: string = localized(ctx, id);
  return text.length > 0 ? text : fallback;
}

/** 平台模块层取带占位符文案（优先显式 context → 缓存上下文 → fallback）。 */
export function tf(context: common.Context | undefined, id: Resource, args: Array<string>,
  fallback: string): string {
  const ctx: common.Context | undefined = context ?? stringsContext;
  if (ctx === undefined) {
    return fallback;
  }
  return localizedArgs(ctx, id, args, fallback);
}