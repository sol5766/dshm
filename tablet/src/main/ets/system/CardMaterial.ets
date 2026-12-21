/**
 * 卡片沉浸光感材质构造（独立文件，供 Form 卡片页跨目录引用）。
 *
 * 说明：SDK 26.0.0 的 `uiMaterial` 仅命名空间与 `Material` 基类带 `@form` 标注，
 * `ImmersiveMaterial` / `ImmersiveStyle` / `isImmersiveMaterialSupported` 成员漏标，
 * 直接写在卡片页会被卡片编译器误判为「不支持卡片」；而 `systemMaterial` 本身声明
 * `@form`，官方文档亦说明 ImmersiveMaterial 支持 ArkTS 卡片。将构造集中到此文件，
 * 并以 try/catch 兜底：
 *   · API<26 没有 uiMaterial / ImmersiveMaterial 时返回 undefined（调用方退回表面色）；
 *   · 设备不支持沉浸材质时返回 undefined；
 *   · 任何异常都返回 undefined，装饰能力绝不拖垮卡片渲染。
 */
import { uiMaterial } from '@kit.ArkUI';

export function buildCardMaterial(): uiMaterial.Material | undefined {
  try {
    if (typeof uiMaterial.isImmersiveMaterialSupported === 'function'
      && !uiMaterial.isImmersiveMaterialSupported()) {
      return undefined;
    }
    return new uiMaterial.ImmersiveMaterial({
      style: uiMaterial.ImmersiveStyle.REGULAR,
      applyShadow: true,
      interactive: true,
      lightEffect: { color: '#33FFFFFF' }
    });
  } catch (e) {
    return undefined;
  }
}
