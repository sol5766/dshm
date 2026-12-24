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
  interactive: boolean, tint?: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    const opts: uiMaterial.ImmersiveOptions = {
      style: style,
      applyShadow: true,
      interactive: interactive
    };
    /* 需要底色时只走 materialColor（SDK：材质不要与 backgroundColor 同点设置）。 */
    if (tint !== undefined) {
      opts.materialColor = tint;
    }
    return new uiMaterial.ImmersiveMaterial(opts);
  } catch (e) {
    return undefined;
  }
}

/**
 * 弹窗/半模态 options 用的材质（THICK + 非交互）。
 * `AlertDialogParam.systemMaterial` 等字段直接吃这个函数的返回值；
 * undefined 时该字段**省略**（options 里传 undefined 等于不设置）。
 *
 * 【PEND-01：API<26 / 能力缺席时的回退面口径】本函数在 SDK<26 或 try/catch
 * 失败时返回 `undefined`。此时**自定义弹窗**（`prompt.openCustomDialog` 的 builder）
 * 不许再落不透明的 `workspace_panel` 实底，改贴随包 WebUI 模态卡片
 * `dsh-client-ui-primitives/src/client/Modal.module.css:33-48` 的 `.dialog` 配方：
 *   · 底色 `--dsw-alias-bg-layer-2` → 原生 `app.color.desktop_surface_layer2`；
 *   · 0.5px `--dsw-alias-border-l4` 发丝描边 → `app.color.desktop_hairline_l4`
 *     （宽度 `DESKTOP_HAIRLINE_BORDER`）；
 *   · `--dsw-elevation-prominent` 投影 → `app.color.desktop_surface_shadow_prominent`；
 *   · 圆角 `--dsw-radius-panel` = 28 → `DESKTOP_RADIUS_PANEL`。
 * 系统 `showAlertDialog` 仍走系统默认面，不套这张回退卡；API≥26 继续走上面的
 * 沉浸光感路径，行为不变。三端（entry / tablet 镜像 / phone 薄壳）共用本文件，
 * 口径只在此处定一份。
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

/** 厚材质压低底层正文的对比度，把输入文字和停靠条文字留在前景。 */
export function composerMaterial(): uiMaterial.ImmersiveMaterial | undefined {
  return composerImmersiveMaterial(false);
}

/**
 * 交互按钮用的「品牌玻璃」材质：REGULAR + 按压挤压形变（`interactive`）+ 点光源（`lightEffect`）。
 *
 * 纪律：`tint` **必须带 alpha**（材质是过滤层，纯色会挡住过滤），且本材质只在**系统表面**
 * （Navigation 标题栏 / 菜单 / 弹层）里出层；挂到普通内容区组件上是不渲染的（2026-12-08 真机实测）。
 */
export function actionButtonMaterial(materialColor: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    if (typeof materialColor === 'string') {
      // 上游手机壳主操作按钮口径：THICK + 交互形变 + 触点光感 + 彩色材质层（沉浸光感统一）。
      return new uiMaterial.ImmersiveMaterial({
        style: uiMaterial.ImmersiveStyle.THICK,
        materialColor: materialColor,
        applyShadow: true,
        interactive: true,
        lightEffect: { color: '#66FFFFFF' }
      });
    }
    return new uiMaterial.ImmersiveMaterial({
      style: uiMaterial.ImmersiveStyle.REGULAR,
      materialColor: materialColor,
      applyShadow: true,
      interactive: true,
      lightEffect: {}
    });
  } catch (e) {
    return undefined;
  }
}

export function composerButtonMaterial(tint?: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {
  return composerImmersiveMaterial(true, tint);
}

/**
 * R42-1：页面树设置面板恢复 bindSheet 同档沉浸光感（THICK + 非交互 + materialColor tint + 材质阴影）。
 *
 * 与 `dialogMaterial()` 的差别：
 *   · 显式检查 `isImmersiveMaterialSupported()` 与 `getMaterialInfo().state === DISABLE`；任一不满足
 *     返回 `undefined`，由调用方走 `backdropBlur` + 半透明 tint 的回退玻璃（R30 真机在 API 26 但
 *     `isImmersiveMaterialSupported()=false` 的 2in1 上把 `systemMaterial` 当已生效，结果面板透明）；
 *   · `tint` **必须带 alpha**（材质过滤层不能被纯色堵死）；调用方必须提供非透明回退，绝不让面板无底色。
 *   · SDK 纪律：挂 `systemMaterial` 的节点不与 `backgroundColor`/`borderWidth`/`shadow` 同点设置。
 */
export function settingsGlassMaterial(tint: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (!uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    if (uiMaterial.getMaterialInfo().state === uiMaterial.MaterialState.DISABLE) {
      return undefined;
    }
    return new uiMaterial.ImmersiveMaterial({
      style: uiMaterial.ImmersiveStyle.THICK,
      materialColor: tint,
      applyShadow: true,
      interactive: false,
      lightEffect: null
    });
  } catch (e) {
    return undefined;
  }
}

function composerImmersiveMaterial(interactive: boolean, tint?: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {
  if (deviceInfo.sdkApiVersion < 26) {
    return undefined;
  }
  try {
    if (!uiMaterial.isImmersiveMaterialSupported()) { return undefined; }
    return new uiMaterial.ImmersiveMaterial({
      style: interactive ? uiMaterial.ImmersiveStyle.REGULAR : uiMaterial.ImmersiveStyle.THICK,
      materialColor: tint,
      applyShadow: false,
      interactive: interactive,
      lightEffect: interactive ? {} : null
    });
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
