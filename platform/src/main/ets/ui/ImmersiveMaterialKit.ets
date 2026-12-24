/**
 * 沉浸光感材质工具（API 26 `uiMaterial`）——**共享单源**。
 *
 * 【为什么独立成文件（2026-10-29，docs/280 步①）】弹窗层/顶栏外壳/
 * 交互控件都要按同一套纪律构造材质，而这套纪律是两条真机血泪换来的：
 *   ① `uiMaterial.ImmersiveStyle` 在未实现该能力的设备上是 `undefined`——真机踩过
 *      `Cannot read property THICK of undefined` ⇒ 组件更新抛错、**闪退循环**（docs/196）；
 *   ② 装饰性能力绝不该让界面起不来 ⇒ **API 判定 + try/catch 双保险**，取不到就
 *      返回 `undefined`（`systemMaterial(undefined)` = 不挂材质，纯色底照常可读）。
 *
 * 【第二个纪律：不整块大面铺】WebApp 曾实测整块铺材质 ⇒ 内容染蓝、文字糊掉
 * （docs/196）；材质只挂弹窗 / 常驻外壳条带 / 小控件。
 *
 * 【第三个纪律：不与 backgroundColor/borderWidth/shadow 同点设置】SDK 原话
 * （`common.d.ts` systemMaterial 注释）：材质会影响这四者，"advised not to use
 * this API together with the aforementioned APIs"；需要底色用 `materialColor`。
 *
 * @module ImmersiveMaterialKit
 */
import { uiMaterial } from '@kit.ArkUI';
import { deviceInfo } from '@kit.BasicServicesKit';

/**
 * 构造沉浸光感材质；**取不到就返回 `undefined`**（调用方把 undefined 传给
 * `systemMaterial` 即"不挂材质"，界面按纯色底渲染——绝不因装饰能力缺席而崩）。
 *
 * @param style 材质档位（THIN/REGULAR/THICK/ULTRA_THIN/ULTRA_THICK）
 * @param interactive 是否带按压触点光感（交互控件用 true；弹窗/外壳用 false）
 *
 * ⚠️ 调用方纪律（2026-11-17 补）：`style` 实参在进入本函数**之前**求值——
 * API<26 设备上 `uiMaterial`/`ImmersiveStyle` 可能是 `undefined`，裸求值
 * `.THIN`/`.THICK` 会当场抛错（本函数内部的 API 判定来不及兜）。
 * 以 `uiMaterial.ImmersiveStyle.X` 作实参的调用点必须先判
 * `deviceInfo.sdkApiVersion >= 26` 再进 try（下方三个包装即此范式）。
 */
/** 当前设备/系统是否真正支持 API 26 沉浸光感材质（供原生界面选择材质或兜底样式）。 */
export function immersiveMaterialSupported(): boolean {
  if (deviceInfo.sdkApiVersion < 26) {
    return false;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function') {
      return uiMaterial.isImmersiveMaterialSupported();
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function immersiveMaterialOf(style: uiMaterial.ImmersiveStyle,
  interactive: boolean): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    const opts: uiMaterial.ImmersiveOptions = {
      style: style,
      applyShadow: true,
      interactive: interactive
    };
    return new uiMaterial.ImmersiveMaterial(opts);
  } catch (e) {
    return undefined;
  }
}

/**
 * 弹窗/半模态 options 用的材质（THICK + 非交互）。
 * `AlertDialogParam.systemMaterial` 等字段直接吃这个函数的返回值；
 * undefined 时该字段**省略**（options 里传 undefined 等于不设置）。
 */
export function dialogMaterial(): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    return immersiveMaterialOf(uiMaterial.ImmersiveStyle.THICK, false);
  } catch (e) {
    return undefined;
  }
}

/**
 * 常驻外壳条带（自绘顶栏）用的材质（THIN + 非交互）。
 * ⚠️ 只挂**条带**，不铺大面（染蓝教训，见文件头注 ②）。
 * 【2026-10-29 16:26 回滚 B】真机实测（docs/282）：A+B 组合让顶栏按钮排版异常
 * （按钮落到会话区）且 REGULAR 在真机上仍未形成可见材质 ⇒ 整体退回 THIN，
 * 恢复到 docs/280 步①② 的状态（用户裁决"先恢复上一版"）。
 */
export function shellMaterial(): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    return immersiveMaterialOf(uiMaterial.ImmersiveStyle.THIN, false);
  } catch (e) {
    return undefined;
  }
}

/**
 * 交互控件（按钮/页签）用的材质（REGULAR + 按压触点光感）。
 * 与既有浮层按钮同一套材质参数（先例口径）。
 */
export function controlMaterial(): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    return immersiveMaterialOf(uiMaterial.ImmersiveStyle.REGULAR, true);
  } catch (e) {
    return undefined;
  }
}

/**
 * 系统自适应沉浸材质（API 26）：不指定档位，由系统沉浸光感配置与设备算力档位决定材质
 * 强度（对应 HDS 的 ADAPTIVE 语义）。用于抽屉/半模态等浮层，避免写死档位。
 * 可选 materialColor 只用于小幅调节浮层实心度；透明度不能太低，否则会盖掉材质滤镜/高光。
 */
export function adaptiveMaterial(interactive: boolean,
  materialColor: string = ''): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    const opts: uiMaterial.ImmersiveOptions = {
      applyShadow: true,
      interactive: interactive
    };
    if (materialColor.length > 0) {
      opts.materialColor = materialColor;
    }
    return new uiMaterial.ImmersiveMaterial(opts);
  } catch (e) {
    return undefined;
  }
}

/**
 * 半模态等系统浮层内的主操作按钮材质（API 26）：THICK + 交互形变 + 触点光感 + 彩色材质层。
 * 官方约束：Button 的 systemMaterial 需开启 interactive / lightEffect 才带系统形变与光感反馈；
 * 不再叠加自定义按压缩放、描边或光圈，避免遮挡材质滤镜。
 */
export function actionButtonMaterial(materialColor: string):
  uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    return new uiMaterial.ImmersiveMaterial({
      style: uiMaterial.ImmersiveStyle.THICK,
      materialColor: materialColor,
      applyShadow: true,
      interactive: true,
      lightEffect: { color: '#66FFFFFF' }
    });
  } catch (e) {
    return undefined;
  }
}

/**
 * 带色调/交互参数的原生沉浸材质（API 26），供原生移动界面统一使用。
 * 风格参数用中性字符串表达，调用方不需要接触 `uiMaterial` 枚举（避免低版本求值崩溃）。
 */
export function tintedMaterial(weight: string, interactive: boolean,
  materialColor: string, applyShadow: boolean): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    let style: uiMaterial.ImmersiveStyle = uiMaterial.ImmersiveStyle.REGULAR;
    if (weight === 'ultra_thin') {
      style = uiMaterial.ImmersiveStyle.ULTRA_THIN;
    } else if (weight === 'thin') {
      style = uiMaterial.ImmersiveStyle.THIN;
    } else if (weight === 'thick') {
      style = uiMaterial.ImmersiveStyle.THICK;
    } else if (weight === 'ultra_thick') {
      style = uiMaterial.ImmersiveStyle.ULTRA_THICK;
    }
    const opts: uiMaterial.ImmersiveOptions = {
      style: style,
      applyShadow: applyShadow,
      interactive: interactive
    };
    if (materialColor.length > 0) {
      opts.materialColor = materialColor;
    }
    return new uiMaterial.ImmersiveMaterial(opts);
  } catch (e) {
    return undefined;
  }
}

/**
 * 开关 / 勾选框等双态小控件的沉浸光感材质（API 26）。
 *
 * · 开启态沿用主操作按钮的着色口径：THICK + 半透明强调蓝 + 交互形变与触点光感；
 * · 关闭态用薄玻璃中性色，保留轨道的材质层次而不用死灰纯色；
 * · 低版本 / 不支持材质的设备返回 undefined，调用方按纯色底 + 描边兜底。
 */
export function toggleMaterial(on: boolean, dark: boolean): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    return new uiMaterial.ImmersiveMaterial({
      style: on ? uiMaterial.ImmersiveStyle.THICK : uiMaterial.ImmersiveStyle.THIN,
      materialColor: on ? (dark ? '#B8317AF7' : '#B80A59F7') : (dark ? '#66181A21' : '#99FFFFFF'),
      applyShadow: true,
      interactive: true,
      lightEffect: { color: '#66FFFFFF' }
    });
  } catch (e) {
    return undefined;
  }
}
