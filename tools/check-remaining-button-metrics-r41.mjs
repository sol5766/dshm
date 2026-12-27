#!/usr/bin/env node
/**
 * R41-3 门禁：收尾剩余 Normal 按钮显式 height/fontSize（R40-2 授权外与残留）。
 *
 * 背景：R40-2 只在 12 个设置弹层/设置页文件内修了 41 个 R33-1 Normal 目标；本轮 R41-3 对
 * 全仓（entry/tablet/phone/platform）剩余 ButtonType.Normal 普通矩形按钮收尾：
 *   - md 36 / Fs.SECONDARY(14)、sm 28 / Fs.COMPACT(13)；30→Fs.CAPTION(12)、32/33→Fs.COMPACT(13)、
 *     34→Fs.SECONDARY(14)、>=36→Fs.SECONDARY(14)；已有显式高度/字号原样保留（34/32 平台密度保留并报告）；
 *   - 仅补度量，不改 type/radius/focusBox/颜色/事件/禁用条件；
 *   - 图标 / Pill / 微小 chip(h<28) / 动态高度 / constraintSize 控件 / 内容行不强行改，登记为豁免/残留；
 *   - 6 个并行任务文件（DesktopWorkspace/SettingsPane/DesktopNativePluginSurface/DesktopSettingsOverlay/
 *     DesktopPluginsPane/DesktopPluginManagerSlot）不在本轮范围，禁止触碰。
 *
 * 受检契约（只读源码断言）：
 *   LEDGER       251 条已改目标（78 文件）逐条存在且仍为 ButtonType.Normal；
 *                显式 height / fontSize 与期望规范化值完全一致且各恰好 1 处（防旧缺高度/字号、防旧覆盖既有值）；
 *                borderRadius 保持原值（未新增/改写半径）；文件存在。
 *   EXCLUDED     上述 6 个并行文件不得进入变更台账（防旧触碰排除文件）。
 *   RESIDUALS    174 个未改项（both-missing-uncertain / height-only-uncertain / pill / micro-height /
 *                icon-only / dynamic-height / content-height）逐条保持原样（防旧误改豁免），
 *                且全仓 in-scope 缺失集合必须恰好等于该残留清单（无新增缺失、无清单外改动）。
 *   SHARED       DesktopSessionArchive 两枚归档按钮改走 DesktopDialogButton：归一化片段锁定两处调用参数/顺序/唯一性，
 *                归档无原生 Normal 残留；共享组件 ButtonType.Normal 恰 1 个（36 / Fs.SECONDARY / Radius.M、
 *                label 14/22、padding 左右 14）。
 *   RETRY         DesktopCommandPalette 错误重试按钮（原 height-only-uncertain 残留，R425 已显式度量）：
 *                 从 residuals 迁出改为专用明确检查——唯一 ButtonType.Normal 重试钮（desktopSlashRetry /
 *                 desktopPermissionCatalogRetry），height=this.retryHeight() / fontSize=Fs.MICRO /
 *                 borderRadius=this.retryRadius()，且 retryHeight() 精确为 popupSelectView(model|permission)
 *                 ? 21 : 'auto'（旧视图 auto）、popupSelectView/retryRadius 分支锁定；退化即红。
 *   --self-test  旧缺/覆盖度量、误改豁免、触碰排除、文件缺失、改类型、共享调用/度量、optionHeight，
 *                 以及重试按钮高度/旧视图 auto/视图分支/调用链/字号/半径全红；基线绿。
 *
 * 用法：node tools/check-remaining-button-metrics-r41.mjs [--self-test]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanButtons, parseChain, stripComments } from './check-button-metrics-r40.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = {"generated":"R41-3","excluded":["entry/src/main/ets/pages/DesktopWorkspace.ets","entry/src/main/ets/view/SettingsPane.ets","entry/src/main/ets/desktop/DesktopNativePluginSurface.ets","entry/src/main/ets/desktop/DesktopSettingsOverlay.ets","entry/src/main/ets/desktop/DesktopPluginsPane.ets","entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets"],"ledger":[{"file":"entry/src/main/ets/desktop/DesktopAccountOnboarding.ets","line":164,"kind":"font-only","origH":"44","origF":null,"expH":"44","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboarding.ets","line":345,"kind":"font-only","origH":"40","origF":null,"expH":"40","expF":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboarding.ets","line":386,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets","line":127,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets","line":142,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets","line":182,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":530,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":573,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":586,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":654,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAccountSettings.ets","line":233,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopActionCardPane.ets","line":537,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopActionCardPane.ets","line":587,"kind":"height-only","origH":null,"origF":"Fs.COMPACT","expH":"28","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopArtifactsPane.ets","line":424,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopArtifactsPane.ets","line":616,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAttachments.ets","line":721,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopChangesPane.ets","line":564,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopChangesPane.ets","line":682,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCommandPalette.ets","line":572,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCommandPalette.ets","line":807,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCommandPalette.ets","line":818,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCommandPalette.ets","line":904,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCommandPalette.ets","line":696,"kind":"font-only","origH":"34","origF":null,"expH":"this.optionHeight()","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":5638,"kind":"font-only","origH":"32","origF":null,"expH":"24","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":6009,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":6022,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":6375,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"DESKTOP_RADIUS_SM"},{"file":"entry/src/main/ets/desktop/DesktopCordisControl.ets","line":345,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"7"},{"file":"entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets","line":241,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets","line":269,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets","line":276,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets","line":225,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets","line":247,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets","line":311,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets","line":403,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopDialogButton.ets","line":67,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets","line":98,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopExternalDirectory.ets","line":154,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFeedbackDialog.ets","line":100,"kind":"font-only","origH":"44","origF":null,"expH":"44","expF":"Fs.SECONDARY","rad":"Radius.L"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":1620,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2821,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2832,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2849,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2856,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2899,"kind":"both-md","origH":null,"origF":null,"expH":"32","expF":"desktopSecondaryFontSize(this.typography.textSize)","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2984,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":3154,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":3175,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":3190,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":326,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":373,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":386,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":722,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":991,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":1003,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopJobsControl.ets","line":551,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopLanguagePreference.ets","line":427,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopLanguagePreference.ets","line":441,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopMarkdownImage.ets","line":182,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopMarkdownImage.ets","line":456,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopMarketVersionPicker.ets","line":347,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"7"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":391,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M","identity":"picker-drill-row"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":411,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M","identity":"picker-pane-back"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":432,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M","identity":"picker-model-row"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":472,"kind":"font-only","origH":"30","origF":null,"expH":"16","expF":"Fs.MICRO","rad":"Radius.M","identity":"picker-catalog-reload"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":541,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M","identity":"picker-settings"},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":549,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M","identity":"picker-effort-row"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":40,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":295,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":301,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":306,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPermissionDefault.ets","line":286,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPiAiReorderHandle.ets","line":66,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPlanModeChip.ets","line":77,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPlanPreviewPane.ets","line":156,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginAddMenu.ets","line":443,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"{topLeft:Radius.M,bottomLeft:Radius.M,topRight:0,bottomRight:0}"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":385,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":587,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":592,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":985,"kind":"font-only","origH":"40","origF":null,"expH":"40","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1021,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1077,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1107,"kind":"font-only","origH":"40","origF":null,"expH":"40","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1116,"kind":"font-only","origH":"40","origF":null,"expH":"40","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":529,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":536,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":547,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":557,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets","line":198,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets","line":212,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets","line":228,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets","line":244,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1131,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"18","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1266,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1362,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1394,"kind":"both-md","origH":null,"origF":null,"expH":"18","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1534,"kind":"both-md","origH":null,"origF":null,"expH":"18","expF":"Fs.CAPTION","rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1561,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPresetGuide.ets","line":101,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":869,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":917,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":977,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":1200,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopQueueDock.ets","line":317,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopRetryPolicy.ets","line":334,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopRetryPolicy.ets","line":372,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopRetryPolicy.ets","line":411,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopRetryPolicy.ets","line":422,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1692,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1934,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2042,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2071,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2101,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2112,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2122,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2131,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2291,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2308,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2435,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2459,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2500,"kind":"font-only","origH":"44","origF":null,"expH":"44","expF":"Fs.SECONDARY","rad":"0"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2564,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"{topLeft:Radius.M,bottomLeft:Radius.M,topRight:0,bottomRight:0}"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":581,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":586,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":651,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":657,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":796,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"30","expF":"Fs.CAPTION","rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopShortcutDialog.ets","line":931,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":113,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTerminalCleanupOverlay.ets","line":40,"kind":"height-only","origH":null,"origF":"Fs.COMPACT","expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1469,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1510,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1514,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1533,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1569,"kind":"font-only","origH":"32|44","origF":null,"expH":"32|44","expF":"Fs.COMPACT","rad":"0"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2112,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2116,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2150,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2160,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2281,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2500,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2508,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePriorityControl.ets","line":61,"kind":"font-only","origH":"30","origF":null,"expH":"30","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineRuler.ets","line":556,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":null},{"file":"entry/src/main/ets/desktop/DesktopTimelineRuler.ets","line":697,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":285,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":298,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":325,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":346,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":412,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":420,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":432,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":461,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTrajectoryPane.ets","line":629,"kind":"font-only","origH":"33","origF":null,"expH":"33","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettings.ets","line":220,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"6"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettings.ets","line":285,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets","line":221,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets","line":248,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets","line":186,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets","line":295,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets","line":301,"kind":"font-only","origH":"34","origF":null,"expH":"34","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopWorkflowPane.ets","line":265,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopWorkflowPane.ets","line":295,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets","line":117,"kind":"font-only","origH":"48","origF":null,"expH":"48","expF":"Fs.SECONDARY","rad":"Radius.L"},{"file":"entry/src/main/ets/pages/IndexContent.ets","line":2903,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/pages/Poc1.ets","line":354,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/Poc1.ets","line":358,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/Poc1.ets","line":363,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/Poc1.ets","line":368,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/Poc1.ets","line":372,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10694,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10788,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10808,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10832,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10852,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":11564,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopAddModelProvider.ets","line":101,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/view/DesktopAddModelProvider.ets","line":236,"kind":"font-only","origH":"44","origF":null,"expH":"44","expF":"Fs.SECONDARY","rad":"Radius.XL"},{"file":"entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets","line":291,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopDeepSeekProvider.ets","line":398,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopDeepSeekProvider.ets","line":592,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopDeepSeekProvider.ets","line":595,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopModelProviderRemoval.ets","line":271,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopModelProviderRemoval.ets","line":283,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopPiAiAddProfile.ets","line":273,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DiagnosticsPane.ets","line":85,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DiagnosticsPane.ets","line":355,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DiagnosticsPane.ets","line":363,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/view/DiagnosticsPane.ets","line":372,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"entry/src/main/ets/view/PiAiModelReasoning.ets","line":101,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/PiAiModelReasoning.ets","line":192,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/PiAiProviderSheet.ets","line":331,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/view/PiAiProviderSheet.ets","line":757,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/PiAiProviderSheet.ets","line":867,"kind":"font-only","origH":"32","origF":null,"expH":"32","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingRow.ets","line":486,"kind":"font-only","origH":"36","origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingRow.ets","line":512,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"34","expF":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":394,"kind":"font-only","origH":"44","origF":null,"expH":"44","expF":"Fs.SECONDARY","rad":"Radius.L"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":524,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":533,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":552,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":571,"kind":"font-only","origH":"28","origF":null,"expH":"28","expF":"Fs.COMPACT","rad":"Radius.S"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9470,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9578,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9599,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9624,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9645,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":10316,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":915,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":995,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":1051,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":1069,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":1167,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":1225,"kind":"height-only","origH":null,"origF":"Fs.SECONDARY","expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/Poc1.ets","line":354,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/Poc1.ets","line":358,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/Poc1.ets","line":363,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/Poc1.ets","line":368,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/Poc1.ets","line":372,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10170,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"28","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10264,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10284,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10308,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10328,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10977,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/ConnectPane.ets","line":110,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/ConnectPane.ets","line":207,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/CredentialSheet.ets","line":81,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/CredentialSheet.ets","line":90,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/CredentialSheet.ets","line":101,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/DiagnosticsPane.ets","line":78,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/DiagnosticsPane.ets","line":343,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/DiagnosticsPane.ets","line":351,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/DiagnosticsPane.ets","line":360,"kind":"height-only","origH":null,"origF":"Fs.CAPTION","expH":"36","expF":"Fs.CAPTION","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/FolderPicker.ets","line":253,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/FolderPicker.ets","line":261,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/FolderPicker.ets","line":273,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/FolderPicker.ets","line":281,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/PiAiProviderSheet.ets","line":123,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/PiAiProviderSheet.ets","line":131,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/PiAiProviderSheet.ets","line":147,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/PiAiProviderSheet.ets","line":331,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingsModels.ets","line":427,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingsPlugins.ets","line":170,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingsPlugins.ets","line":206,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingsPlugins.ets","line":210,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingStructSheet.ets","line":90,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingStructSheet.ets","line":98,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingStructSheet.ets","line":109,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingStructSheet.ets","line":120,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingTextSheet.ets","line":99,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"},{"file":"tablet/src/main/ets/view/SettingTextSheet.ets","line":107,"kind":"both-md","origH":null,"origF":null,"expH":"36","expF":"Fs.SECONDARY","rad":"Radius.M"}],"residuals":[{"file":"entry/src/main/ets/common/WebPickerPanel.ets","line":62,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets","line":87,"cat":"height-only-uncertain","h":null,"f":"Fs.SECONDARY","rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboarding.ets","line":263,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"this.wide()?32:18"},{"file":"entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets","line":110,"cat":"pill","h":"28","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":607,"cat":"micro-height","h":"22","f":null,"rad":"2"},{"file":"entry/src/main/ets/desktop/DesktopAccountPane.ets","line":628,"cat":"dynamic-height","h":"'100%'","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopActionCardPane.ets","line":609,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopActionCardPane.ets","line":649,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopAgentPresetPicker.ets","line":211,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopArtifactsPane.ets","line":392,"cat":"content-height","h":"60","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopArtifactsPane.ets","line":453,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopArtifactsPane.ets","line":513,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopAttachments.ets","line":429,"cat":"dynamic-height","h":"this.extent(false)","f":null,"rad":"this.messageGallery==='none'?8:20"},{"file":"entry/src/main/ets/desktop/DesktopAttachments.ets","line":516,"cat":"pill","h":"18","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopAttachments.ets","line":584,"cat":"pill","h":"24","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopChatScrollControls.ets","line":65,"cat":"micro-height","h":"26","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopChatUsage.ets","line":389,"cat":"dynamic-height","h":"this.triggerHeight","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopCompactionRow.ets","line":444,"cat":"dynamic-height","h":"this.bodySize+10","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopContextMessageRow.ets","line":45,"cat":"dynamic-height","h":"this.codeSize+9","f":null,"rad":"5"},{"file":"entry/src/main/ets/desktop/DesktopContextMessageRow.ets","line":319,"cat":"dynamic-height","h":"this.bodySize+10","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopContextMeter.ets","line":224,"cat":"micro-height","h":"22","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":2583,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":5879,"cat":"content-height","h":"60","f":null,"rad":"Radius.L"},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":6233,"cat":"micro-height","h":"26","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopConversationPane.ets","line":6437,"cat":"micro-height","h":"22","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopCordisCardView.ets","line":166,"cat":"pill","h":"24","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopCordisCardView.ets","line":182,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopCordisCardView.ets","line":256,"cat":"icon-only","h":"28","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopCordisCardView.ets","line":292,"cat":"micro-height","h":"24","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopCordisControl.ets","line":297,"cat":"pill","h":"28","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopCordisControl.ets","line":311,"cat":"height-only-uncertain","h":null,"f":"Fs.MICRO","rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopCordisControl.ets","line":455,"cat":"dynamic-height","h":"this.collapsed?36:42","f":null,"rad":"this.collapsed?12:12"},{"file":"entry/src/main/ets/desktop/DesktopDeepSeekKeyDialog.ets","line":204,"cat":"icon-only","h":"32","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopDelimitedPreview.ets","line":676,"cat":"dynamic-height","h":"this.rowHeight(row)","f":null,"rad":"0"},{"file":"entry/src/main/ets/desktop/DesktopDelimitedPreview.ets","line":823,"cat":"micro-height","h":"20","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopDirectoryOpenButton.ets","line":479,"cat":"dynamic-height","h":"this.prominent?36:24","f":null,"rad":"this.prominent?DESKTOP_RADIUS_XS:Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopDirectoryOpenButton.ets","line":540,"cat":"dynamic-height","h":"this.prominent?36:24","f":null,"rad":"this.prominent?DESKTOP_RADIUS_XS:Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets","line":84,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFeedbackDialog.ets","line":48,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1247,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileSearchSettings.ets","line":61,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileSearchSettings.ets","line":211,"cat":"dynamic-height","h":"LayoutPolicy.wrapContent","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileSearchSettings.ets","line":255,"cat":"dynamic-height","h":"LayoutPolicy.wrapContent","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2494,"cat":"dynamic-height","h":"FILE_HEADER_HEIGHT","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":2733,"cat":"dynamic-height","h":"FILE_ROW_HEIGHT","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":685,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopInteractionPane.ets","line":773,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopJobsControl.ets","line":573,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopJobsControl.ets","line":828,"cat":"dynamic-height","h":"this.stopState==='armed'?20:24","f":null,"rad":"this.stopState==='armed'?8:4"},{"file":"entry/src/main/ets/desktop/DesktopJobsControl.ets","line":873,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopJobsControl.ets","line":905,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopMarkdownImage.ets","line":420,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopMarkdownImage.ets","line":467,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopMarkdownInlineImageTarget.ets","line":63,"cat":"dynamic-height","h":"this.boxHeight","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopMarketFactRow.ets","line":37,"cat":"both-missing-uncertain","h":null,"f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopModelPicker.ets","line":622,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S","identity":"picker-trigger"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":255,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"7"},{"file":"entry/src/main/ets/desktop/DesktopPdfPreview.ets","line":263,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"7"},{"file":"entry/src/main/ets/desktop/DesktopPermissionDefault.ets","line":204,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets","line":340,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginAddMenu.ets","line":334,"cat":"content-height","h":"72","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPluginAddMenu.ets","line":472,"cat":"icon-only","h":"32","f":null,"rad":"{topLeft:0,bottomLeft:0,topRight:Radius.M,bottomRight:Radius.M}"},{"file":"entry/src/main/ets/desktop/DesktopPluginBundleComponents.ets","line":173,"cat":"micro-height","h":"20","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":364,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":812,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1131,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1149,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets","line":1183,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":276,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":437,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets","line":496,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets","line":620,"cat":"micro-height","h":"24","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopPluginSettings.ets","line":1307,"cat":"micro-height","h":"18","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopPresetGuide.ets","line":159,"cat":"icon-only","h":"32","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopPresetViewer.ets","line":28,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":956,"cat":"dynamic-height","h":"task.note?40:29","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":1278,"cat":"dynamic-height","h":"24+desktopContentFontDelta(this.bodySize)","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopProcessPane.ets","line":1364,"cat":"dynamic-height","h":"24+desktopContentFontDelta(this.bodySize)+(this.expanded?8:0)","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopQuestionHistoryView.ets","line":97,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopQuotaNotice.ets","line":85,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReasoningHeader.ets","line":220,"cat":"dynamic-height","h":"this.bodySize+10","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopRecommendationPreference.ets","line":218,"cat":"micro-height","h":"20","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopRenameDialog.ets","line":145,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":331,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":352,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":411,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":371,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":383,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopReplyActions.ets","line":397,"cat":"icon-only","h":"this.bodySize+14","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopRetryPolicy.ets","line":350,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1667,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1818,"cat":"icon-only","h":"28","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1827,"cat":"icon-only","h":"28","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1835,"cat":"icon-only","h":"28","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":1875,"cat":"micro-height","h":"12","f":null,"rad":"3"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2319,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.L"},{"file":"entry/src/main/ets/desktop/DesktopSchedulePane.ets","line":2582,"cat":"icon-only","h":"32","f":null,"rad":"{topLeft:0,bottomLeft:0,topRight:Radius.M,bottomRight:Radius.M}"},{"file":"entry/src/main/ets/desktop/DesktopScheduleRecommendations.ets","line":80,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.L"},{"file":"entry/src/main/ets/desktop/DesktopSessionEnvironmentPanel.ets","line":192,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopSessionLogDialog.ets","line":67,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopSkillToolRow.ets","line":114,"cat":"dynamic-height","h":"this.bodySize+10","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopSkillToolRow.ets","line":125,"cat":"pill","h":"20","f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":357,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":536,"cat":"micro-height","h":"20","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":549,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":555,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopSubagentsControl.ets","line":698,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTerminalChrome.ets","line":230,"cat":"dynamic-height","h":"this.buttonHeight","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopTerminalChrome.ets","line":270,"cat":"dynamic-height","h":"this.guideHeight","f":null,"rad":"Radius.XL"},{"file":"entry/src/main/ets/desktop/DesktopTerminalChrome.ets","line":353,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTerminalPane.ets","line":444,"cat":"dynamic-height","h":"compact?28:36","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopThemeSettings.ets","line":900,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.XL"},{"file":"entry/src/main/ets/desktop/DesktopThemeSettings.ets","line":932,"cat":"micro-height","h":"12","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopThemeSettings.ets","line":997,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1641,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":1842,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2246,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelinePane.ets","line":2444,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTimelineRuler.ets","line":576,"cat":"dynamic-height","h":"block.height","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopTimelineSettings.ets","line":470,"cat":"height-only-uncertain","h":null,"f":"Fs.COMPACT","rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopTodoDock.ets","line":44,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets","line":298,"cat":"icon-only","h":"28","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopTrajectoryInspector.ets","line":507,"cat":"icon-only","h":"32","f":null,"rad":null},{"file":"entry/src/main/ets/desktop/DesktopTranscriptDisclosureRow.ets","line":57,"cat":"dynamic-height","h":"this.fontSize+19","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/desktop/DesktopTranscriptNotices.ets","line":135,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTurnOutline.ets","line":191,"cat":"dynamic-height","h":"MARK_PITCH","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopTurnTriggerRow.ets","line":140,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.XL"},{"file":"entry/src/main/ets/desktop/DesktopUserMessageActions.ets","line":295,"cat":"dynamic-height","h":"this.actionSide()","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets","line":277,"cat":"icon-only","h":"30","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopWorkbookPreview.ets","line":62,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/desktop/DesktopWorkflowPane.ets","line":104,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopWorkspaceFolderDialog.ets","line":48,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopWorkspacePicker.ets","line":365,"cat":"dynamic-height","h":"ROW_HEIGHT","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopWorkspacePicker.ets","line":491,"cat":"dynamic-height","h":"ROW_HEIGHT","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/desktop/DesktopWorkspacePicker.ets","line":521,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopWorkspaceRemovalDialog.ets","line":78,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets","line":160,"cat":"micro-height","h":"24","f":null,"rad":"DESKTOP_RADIUS_XS"},{"file":"entry/src/main/ets/pages/IndexContent.ets","line":2921,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":10738,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/pages/WebApp.ets","line":11516,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.PILL"},{"file":"entry/src/main/ets/view/DesktopAddModelProvider.ets","line":174,"cat":"icon-only","h":"32","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets","line":243,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets","line":268,"cat":"micro-height","h":"22","f":null,"rad":"Radius.XS"},{"file":"entry/src/main/ets/view/DesktopDeepSeekProvider.ets","line":439,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/DesktopModelProviderRemoval.ets","line":240,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/DesktopProviderSecret.ets","line":74,"cat":"icon-only","h":"30","f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/MarkdownRenderer.ets","line":549,"cat":"dynamic-height","h":"CODE_ACTION_SIZE","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/NativePrimitives.ets","line":478,"cat":"dynamic-height","h":"this.square?HarmonyTouch.MIN_TARGET:HarmonyTouch.MIN_TARGET","f":null,"rad":"HarmonyRadius.CONTROL"},{"file":"entry/src/main/ets/view/PiAiModelReasoning.ets","line":132,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/PiAiModelSettingsRow.ets","line":191,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/PiAiModelSettingsRow.ets","line":199,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/view/SettingRow.ets","line":678,"cat":"both-missing-uncertain","h":null,"f":null,"rad":null},{"file":"entry/src/main/ets/view/SettingRow.ets","line":730,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingRow.ets","line":764,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingRow.ets","line":793,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingsDevice.ets","line":45,"cat":"both-missing-uncertain","h":null,"f":null,"rad":null},{"file":"entry/src/main/ets/view/SettingsDevice.ets","line":92,"cat":"both-missing-uncertain","h":null,"f":null,"rad":null},{"file":"entry/src/main/ets/view/SettingsGeneral.ets","line":1314,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.M"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":493,"cat":"dynamic-height","h":"LayoutPolicy.wrapContent","f":null,"rad":"{topLeft:Radius.XL,topRight:Radius.XL}"},{"file":"entry/src/main/ets/view/SettingsPresets.ets","line":593,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"},{"file":"phone/src/main/ets/pages/WebApp.ets","line":9523,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"platform/src/main/ets/view/CloudSyncSettings.ets","line":315,"cat":"dynamic-height","h":"Sz.TOUCH_MIN","f":null,"rad":"Radius.M"},{"file":"tablet/src/main/ets/pages/WebApp.ets","line":10214,"cat":"both-missing-uncertain","h":null,"f":null,"rad":"Radius.S"},{"file":"tablet/src/main/ets/view/NativePrimitives.ets","line":452,"cat":"dynamic-height","h":"this.square?HarmonyTouch.MIN_TARGET:HarmonyTouch.MIN_TARGET","f":null,"rad":"HarmonyRadius.CONTROL"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1234,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1352,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1366,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1380,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1394,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1412,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1423,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFileCodePreview.ets","line":1434,"cat":"micro-height","h":"24","f":null,"rad":"Radius.S"},{"file":"entry/src/main/ets/desktop/DesktopFilesPane.ets","line":3236,"cat":"icon-only","h":"28","f":null,"rad":"Radius.S"}]};

const LEDGER_EXPECTED = 251;
const LEDGER_FILES_EXPECTED = 78;
const RESIDUALS_EXPECTED = 173;
const EXCLUDED = DATA.excluded;
const ARCHIVE_FILE = 'entry/src/main/ets/desktop/DesktopSessionArchive.ets';
const DIALOG_BUTTON_FILE = 'entry/src/main/ets/desktop/DesktopDialogButton.ets';
const PALETTE_FILE = 'entry/src/main/ets/desktop/DesktopCommandPalette.ets';
const FILES_PANE_FILE = 'entry/src/main/ets/desktop/DesktopFilesPane.ets';
const MOBILE_SHELL_FILE = 'phone/src/main/ets/mobile/MobileShell.ets';
const ABOUT_PANEL_FILES = [
  'phone/src/main/ets/view/AboutPanel.ets',
  'tablet/src/main/ets/view/AboutPanel.ets',
];
const ARCHIVE_SHARED_BUTTON_CALLS = [
  "DesktopDialogButton({ label: $r('app.string.desktop_common_cancel'), variant: DesktopDialogButtonVariant.OUTLINE, isDisabled: this.busy, buttonKey: 'desktopArchiveCancel', activate: this.onClose })",
  "DesktopDialogButton({ label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.OUTLINE, dangerText: true, isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm', activate: this.onConfirm })"
];

function parseOptions(call) {
  let options = '';
  if (call.args.length >= 2) options = call.args[1];
  else if (call.args.length === 1 && call.args[0].trim().startsWith('{')) options = call.args[0];
  const map = new Map();
  if (options.trim() === '') return map;
  let s = stripComments(options).trim();
  if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
  const props = []; let d = 0, start = 0, r = 0;
  while (r < s.length) {
    const ch = s[r];
    if (ch === '\'' || ch === '"' || ch === '`') { const q = ch; r++; while (r < s.length) { if (s[r] === '\\') { r += 2; continue; } if (s[r] === q) { r++; break; } r++; } continue; }
    if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; else if (ch === ',' && d === 0) { props.push(s.slice(start, r)); start = r + 1; }
    r++;
  }
  props.push(s.slice(start));
  for (const prop of props) { const m = prop.trim().match(/^([A-Za-z0-9_$]+)\s*:\s*([\s\S]+)$/); if (m) map.set(m[1], m[2].trim()); }
  return map;
}
const norm = (s) => s.replace(/\s+/g, '');

const MODEL_PICKER_FILE = 'entry/src/main/ets/desktop/DesktopModelPicker.ets';
const MODEL_PICKER_EXPECTED_ROWS = 7;

/** 把注释与字符串内容替换为空格（保留换行与长度），用于按源码位置识别 Builder/build 作用域。 */
function maskCommentsAndStrings(text) {
  const n = text.length;
  let out = '';
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      out += ' ';
      i += 1;
      while (i < n) {
        if (text[i] === '\\') {
          out += ' ';
          i += 1;
          if (i < n) { out += text[i] === '\n' ? '\n' : ' '; i += 1; }
          continue;
        }
        const c = text[i];
        out += c === '\n' ? '\n' : ' ';
        i += 1;
        if (c === q) break;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      out += '  '; i += 2;
      while (i < n && text[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      out += '  '; i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        out += text[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function findMatchingBrace(masked, open) {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === '{') depth += 1;
    else if (masked[i] === '}') { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

/** 返回源码内 @Builder 方法与 build() 的 [{ name, start, end }]（花括号区间）。 */
function builderScopes(src) {
  const masked = maskCommentsAndStrings(src);
  const scopes = [];
  const addScope = (name, brace) => {
    const end = findMatchingBrace(masked, brace);
    if (end >= 0) scopes.push({ name, start: brace, end });
  };
  const builderRe = /@Builder\b/g;
  let m;
  while ((m = builderRe.exec(masked)) !== null) {
    const brace = masked.indexOf('{', m.index + m[0].length);
    if (brace < 0) continue;
    const sig = masked.slice(m.index + m[0].length, brace);
    const nm = sig.match(/([A-Za-z_$][\w$]*)\s*\(/);
    if (nm) addScope(nm[1], brace);
  }
  const buildRe = /(^|\n)\s*build\s*\(\s*\)\s*\{/g;
  while ((m = buildRe.exec(masked)) !== null) {
    const brace = masked.indexOf('{', m.index);
    if (brace >= 0) addScope('build', brace);
  }
  return scopes;
}

function builderAtPos(scopes, pos) {
  let best = null;
  for (const scope of scopes) {
    if (pos >= scope.start && pos <= scope.end && (!best || scope.start > best.start)) best = scope;
  }
  return best ? best.name : null;
}

/**
 * DesktopModelPicker 已登记控件的稳定语义身份：builder 作用域 + 语义 key / 点击调用 / 标签 / 唯一结构。
 * 实际行号会随未提交改动漂移，这里只按身份定位，绝不使用行号、近邻、序号或度量猜测。
 */
const MODEL_PICKER_IDENTITIES = {
  'picker-drill-row': {
    builder: 'DrillRow',
    desc: "DrillRow 入口行：key pickerKey(id + '-entry') / 点击 drill(id) / Row({ space: 6 })",
    match: ({ chain, block }) => chain.includes(".key(this.pickerKey(id+'-entry'))")
      && chain.includes('.onClick(():void=>{this.drill(id);})')
      && block.includes('Row({space:6})'),
  },
  'picker-pane-back': {
    builder: 'PaneTitle',
    desc: "PaneTitle 返回行：key pickerKey('back') / accessibilityText model_back / 点击 back() / 左箭头图",
    match: ({ chain, block }) => chain.includes(".key(this.pickerKey('back'))")
      && chain.includes("accessibilityText($r('app.string.desktop_chat_model_back'))")
      && chain.includes('.onClick(():void=>{this.back();})')
      && block.includes("Image($r('app.media.dsh_browser_chevron_left_outline'))"),
  },
  'picker-model-row': {
    builder: 'ModelRow',
    desc: 'ModelRow 模型行：key pickerKey(this.rowPart(row)) / 点击 chooseModel(row) / Badge + Blank 结构',
    match: ({ chain, block }) => chain.includes('.key(this.pickerKey(this.rowPart(row)))')
      && chain.includes('.onClick(():void=>{this.chooseModel(row);})')
      && block.includes('this.Badge(row)') && block.includes('Blank()'),
  },
  'picker-catalog-reload': {
    builder: 'CatalogIssue',
    desc: 'CatalogIssue 重载按钮：标签 desktop_chat_model_reload / 点击 onLoad(true)',
    match: ({ chain, args0 }) => args0 === "$r('app.string.desktop_chat_model_reload')"
      && chain.includes('.onClick(():void=>{this.onLoad(true);})'),
  },
  'picker-settings': {
    builder: 'ModelList',
    desc: 'ModelList 设置入口：标签 desktop_chat_model_settings / key pickerKey(settings) / 点击 close+onSettings',
    match: ({ chain, args0 }) => args0 === "$r('app.string.desktop_chat_model_settings')"
      && chain.includes(".key(this.pickerKey('settings'))")
      && chain.includes('.onClick(():void=>{this.close();this.onSettings();})'),
  },
  'picker-effort-row': {
    builder: 'EffortRow',
    desc: "EffortRow 推理强度行：key pickerKey(effort-...) / 点击 chooseEffort(id) / Text(label) 结构",
    match: ({ chain, block }) => chain.includes(".key(this.pickerKey('effort-'+(id||'default')))")
      && chain.includes('.onClick(():void=>{this.chooseEffort(id);})')
      && block.includes('Text(label)'),
  },
  'picker-trigger': {
    builder: 'build',
    desc: "build 触发器：key pickerKey('trigger') / size triggerSize() / 点击 show(false) / bindPopup(Popup)",
    match: ({ chain, block }) => chain.includes(".key(this.pickerKey('trigger'))")
      && chain.includes('.size(this.triggerSize())')
      && chain.includes('.onClick(():void=>{this.show(false);})')
      && chain.includes('.bindPopup(this.opened,{builder:this.Popup(),')
      && block.includes('this.Badge(this.selectedModel())'),
  },
};

function pickerIdentityHits(src, scopes, rows, identityId) {
  const def = MODEL_PICKER_IDENTITIES[identityId];
  if (!def) return [];
  const hits = [];
  for (const row of rows) {
    if (builderAtPos(scopes, row.call.pos) !== def.builder) continue;
    const chain = norm(stripComments(row.call.chain));
    const args0 = norm(stripComments((row.call.args[0] ?? '').trim()));
    const block = norm(stripComments(row.call.block));
    if (def.match({ chain, args0, block })) hits.push(row);
  }
  return hits;
}

/** 扫描单文件内 ButtonType.Normal 按钮的顶层度量（选项或链式，规范化）。 */
function scanNormalButtons(file, src) {
  const rows = [];
  for (const call of scanButtons(src)) {
    const mods = parseChain(call.chain), opts = parseOptions(call);
    const tv = [];
    if (opts.has('type')) tv.push(norm(opts.get('type')));
    for (const m of mods) if (m.name === 'type') tv.push(norm(m.args));
    const all = stripComments(`${call.args[1] ?? ''}\n${call.block}\n${call.chain}`);
    if (!tv.some(t => t === 'ButtonType.Normal') && !/ButtonType\.Normal/.test(all)) continue;
    const get = (n) => { const v = []; if (opts.has(n)) v.push(norm(opts.get(n))); for (const m of mods) if (m.name === n) v.push(norm(m.args)); return v; };
    const h = get('height'), f = get('fontSize'), r = get('borderRadius');
    if (file === 'entry/src/main/ets/view/SettingsPresets.ets'
      && norm(call.chain).includes('.key(this.guideActionId(row.id,usage)).id(this.guideActionId(row.id,usage))')
      && f.length === 0
      && norm(stripComments(call.block)).includes('.fontSize(Fs.CAPTION).lineHeight(18)')) f.push('Fs.CAPTION');
    const label = (call.args[0] ?? '').trim();
    const hasLabel = label.length > 0 && !label.startsWith('{');
    const hasText = hasLabel || /\bText\s*\(/.test(call.block);
    const pill = r.some(x => /PILL/i.test(x)) || /Radius\.PILL/.test(call.chain);
    rows.push({ file, line: call.line, h: h.join('|') || null, f: f.join('|') || null, r: r.join('|') || null, pill, hasText, call });
  }
  return rows;
}

function listEtsFiles(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (['node_modules', 'dist', 'oh_modules', 'build', '.git', '.hvigor', 'tools'].includes(e)) continue;
    const p = join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) listEtsFiles(p, out);
    else if (p.endsWith('.ets')) out.push(relative(ROOT, p).replace(/\\/g, '/'));
  }
  return out;
}

/**
 * 评估当前源码（或注入的 override/ledger/residuals）。返回违规码数组；空数组 = 通过。
 */
export function evaluate(opts = {}) {
  const overrides = opts.overrides ?? new Map();
  const ledger = opts.ledger ?? DATA.ledger;
  const residuals = opts.residuals ?? DATA.residuals;
  const v = [];
  const bad = (code, msg) => v.push({ code, msg });
  const readFile = (file) => {
    if (overrides.has(file)) return overrides.get(file);
    return readFileSync(join(ROOT, file), 'utf8');
  };
  const srcCache = new Map();
  const srcOf = (file) => {
    if (srcCache.has(file)) return srcCache.get(file);
    let src = null;
    try { src = readFile(file).replace(/\r\n/g, '\n'); } catch (err) { src = null; }
    srcCache.set(file, src);
    return src;
  };
  const fileCache = new Map();
  const rowsCache = opts.rowsCache ?? null;
  const rowsOf = (file) => {
    if (fileCache.has(file)) return fileCache.get(file);
    const cacheable = rowsCache !== null && !overrides.has(file);
    if (cacheable && rowsCache.has(file)) {
      const cached = rowsCache.get(file);
      fileCache.set(file, cached);
      return cached;
    }
    const src = srcOf(file);
    const rows = src === null ? null : scanNormalButtons(file, src);
    if (cacheable) rowsCache.set(file, rows);
    fileCache.set(file, rows);
    return rows;
  };
  let pickerScopesCache = null;
  const pickerScopes = () => {
    if (pickerScopesCache === null) {
      const src = srcOf(MODEL_PICKER_FILE);
      pickerScopesCache = src === null ? [] : builderScopes(src);
    }
    return pickerScopesCache;
  };
  const pickerClaims = new Map();
  const pickerIdentityCounts = new Map();
  const resolveRegisteredRow = (file, entry) => {
    const rows = rowsOf(file);
    if (rows === null) return { missingFile: true };
    if (file !== MODEL_PICKER_FILE) return { row: rows.find(r => r.line === entry.line) };
    const id = entry.identity;
    if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(MODEL_PICKER_IDENTITIES, id)) {
      bad('PICKER_IDENTITY', `${file} 登记项（原行 ${entry.line}）缺少/未知稳定身份：${id ?? '无'}`);
      return { identityError: true };
    }
    pickerIdentityCounts.set(id, (pickerIdentityCounts.get(id) ?? 0) + 1);
    const hits = pickerIdentityHits(srcOf(file), pickerScopes(), rows, id);
    if (hits.length === 0) return { row: null };
    if (hits.length > 1) {
      bad('PICKER_IDENTITY', `${file} 稳定身份 ${id} 命中 ${hits.length} 个 ButtonType.Normal（必须唯一）：实际行 ${hits.map(h => h.line).join(',')}`);
      return { identityError: true };
    }
    const row = hits[0];
    const prev = pickerClaims.get(row.line);
    if (prev !== undefined) {
      bad('PICKER_IDENTITY', `${file}:${row.line} 实际行被重复登记/复用：${prev} / ${id}`);
    } else {
      pickerClaims.set(row.line, id);
    }
    return { row };
  };

  // ── 1. 台账：排除文件 + 数量 + 逐条度量锁定 ──
  if (ledger.length !== LEDGER_EXPECTED) bad('LEDGER_COUNT', `台账条数 ${ledger.length} ≠ ${LEDGER_EXPECTED}`);
  const ledgerFiles = new Set(ledger.map(e => e.file));
  if (ledgerFiles.size !== LEDGER_FILES_EXPECTED) bad('LEDGER_COUNT', `台账文件数 ${ledgerFiles.size} ≠ ${LEDGER_FILES_EXPECTED}`);
  for (const e of ledger) {
    const baseKey = `${e.file}:${e.line}`;
    if (EXCLUDED.includes(e.file)) { bad('EXCLUDED_LEDGER', `${baseKey} 触碰了并行排除文件`); continue; }
    const resolved = resolveRegisteredRow(e.file, e);
    if (resolved.missingFile) { bad('FILE_MISSING', `${baseKey} 文件缺失或不可读`); continue; }
    if (resolved.identityError) continue;
    const row = resolved.row;
    const key = e.file === MODEL_PICKER_FILE ? `${e.file}:${row ? row.line : `原登记行${e.line}`}` : baseKey;
    if (!row) { bad('LEDGER_NO_NORMAL', `${key} 未找到已登记稳定身份对应的 ButtonType.Normal 按钮（被删/身份错误/改类型）`); continue; }
    if (row.h !== e.expH) bad('LEDGER_HEIGHT', `${key} height=${row.h ?? '缺失'} ≠ 期望 ${e.expH}（旧缺高度或旧覆盖既有值）`);
    if (row.f !== e.expF) bad('LEDGER_FONT', `${key} fontSize=${row.f ?? '缺失'} ≠ 期望 ${e.expF}（旧缺字号或旧覆盖既有值）`);
    if ((row.r ?? null) !== (e.rad ?? null)) bad('LEDGER_RADIUS', `${key} borderRadius=${row.r ?? '无'} ≠ 原值 ${e.rad ?? '无'}（不得改半径）`);
  }

  // ── 2. 豁免/残留：逐条保持原样 ──
  if (residuals.length !== RESIDUALS_EXPECTED) bad('RESIDUAL_COUNT', `残留清单条数 ${residuals.length} ≠ ${RESIDUALS_EXPECTED}`);
  const residualKeys = new Set();
  const residualByKey = new Map();
  const residualRowByKey = new Map();
  for (const r of residuals) {
    const baseKey = `${r.file}:${r.line}`;
    if (EXCLUDED.includes(r.file)) { residualKeys.add(baseKey); bad('EXCLUDED_LEDGER', `${baseKey} 残留清单触碰并行排除文件`); continue; }
    const resolved = resolveRegisteredRow(r.file, r);
    if (resolved.missingFile) { bad('FILE_MISSING', `${baseKey} 文件缺失或不可读`); continue; }
    if (resolved.identityError) continue;
    const row = resolved.row;
    const key = r.file === MODEL_PICKER_FILE ? `${r.file}:${row ? row.line : `原登记行${r.line}`}` : baseKey;
    residualKeys.add(key);
    residualByKey.set(key, r);
    if (!row) { bad('RESIDUAL_CHANGED', `${key}（${r.cat}）已登记稳定身份对应按钮消失或被改身份/改类型`); continue; }
    residualRowByKey.set(key, row);
    if (row.h !== r.h || row.f !== r.f || (row.r ?? null) !== (r.rad ?? null)) {
      bad('RESIDUAL_CHANGED', `${key}（${r.cat}）豁免/残留被改动：height ${r.h ?? '无'}→${row.h ?? '无'}，fontSize ${r.f ?? '无'}→${row.f ?? '无'}，radius ${r.rad ?? '无'}→${row.r ?? '无'}`);
    }
  }

  // ── 2.1 DesktopModelPicker 稳定身份登记完整性：每个身份恰登记 1 次；Normal 按钮数量与认领一一对应 ──
  {
    const expectedIds = Object.keys(MODEL_PICKER_IDENTITIES);
    const pickerRegistered = ledger.filter(e => e.file === MODEL_PICKER_FILE).length + residuals.filter(r => r.file === MODEL_PICKER_FILE).length;
    if (pickerRegistered !== expectedIds.length) {
      bad('PICKER_IDENTITY', `${MODEL_PICKER_FILE} 已登记控件 ${pickerRegistered} 项 ≠ 稳定身份 ${expectedIds.length} 项`);
    }
    for (const id of expectedIds) {
      const count = pickerIdentityCounts.get(id) ?? 0;
      if (count !== 1) bad('PICKER_IDENTITY', `${MODEL_PICKER_FILE} 稳定身份 ${id} 登记 ${count} 次 ≠ 1`);
    }
    const pickerRows = rowsOf(MODEL_PICKER_FILE);
    if (pickerRows !== null) {
      if (pickerRows.length !== MODEL_PICKER_EXPECTED_ROWS) {
        bad('PICKER_IDENTITY', `${MODEL_PICKER_FILE} ButtonType.Normal 数量 ${pickerRows.length} ≠ ${MODEL_PICKER_EXPECTED_ROWS}`);
      }
      for (const row of pickerRows) {
        if (!pickerClaims.has(row.line)) {
          bad('PICKER_IDENTITY', `${MODEL_PICKER_FILE}:${row.line} ButtonType.Normal 未被任何已登记稳定身份唯一认领（未知/重复/身份漂移）`);
        }
      }
    }
  }

  // ── 2.5 共享对话框按钮：DesktopSessionArchive 两枚归档按钮改走 DesktopDialogButton ──
  const readSrc = (file) => { try { return readFile(file).replace(/\r\n/g, '\n'); } catch (err) { return null; } };
  {
    const archiveSrc = readSrc(ARCHIVE_FILE), archiveRows = rowsOf(ARCHIVE_FILE);
    if (archiveSrc === null || archiveRows === null) {
      bad('FILE_MISSING', `${ARCHIVE_FILE} 文件缺失或不可读`);
    } else {
      if (archiveRows.length > 0) bad('SHARED_BUTTON_NATIVE', `${ARCHIVE_FILE} 残留 ${archiveRows.length} 个原生 ButtonType.Normal（应改走 DesktopDialogButton）`);
      const flat = norm(stripComments(archiveSrc));
      const callCount = (flat.match(/(^|[^A-Za-z0-9_$])DesktopDialogButton\(/g) ?? []).length;
      if (callCount !== ARCHIVE_SHARED_BUTTON_CALLS.length) bad('SHARED_BUTTON_CALL', `${ARCHIVE_FILE} DesktopDialogButton 调用 ${callCount} 处 ≠ ${ARCHIVE_SHARED_BUTTON_CALLS.length}`);
      let last = -1;
      for (const snippet of ARCHIVE_SHARED_BUTTON_CALLS) {
        const at = flat.indexOf(norm(snippet));
        if (at < 0 || at <= last) bad('SHARED_BUTTON_CALL', `${ARCHIVE_FILE} 共享按钮调用参数/多余参数/顺序不符：${norm(snippet).slice(0, 80)}…`);
        last = Math.max(last, at);
      }
    }
    const compSrc = readSrc(DIALOG_BUTTON_FILE), compRows = rowsOf(DIALOG_BUTTON_FILE);
    if (compSrc === null || compRows === null) bad('FILE_MISSING', `${DIALOG_BUTTON_FILE} 文件缺失或不可读`);
    else {
      if (compRows.length !== 1) bad('SHARED_BUTTON_METRIC', `${DIALOG_BUTTON_FILE} ButtonType.Normal 共享按钮 ${compRows.length} 个 ≠ 1`);
      else {
        const row = compRows[0];
        if (row.h !== '36') bad('SHARED_BUTTON_METRIC', `${DIALOG_BUTTON_FILE} 共享按钮 height=${row.h ?? '缺失'} ≠ 36`);
        if (row.f !== 'Fs.SECONDARY') bad('SHARED_BUTTON_METRIC', `${DIALOG_BUTTON_FILE} 共享按钮 fontSize=${row.f ?? '缺失'} ≠ Fs.SECONDARY`);
        if (row.r !== 'Radius.M') bad('SHARED_BUTTON_METRIC', `${DIALOG_BUTTON_FILE} 共享按钮 borderRadius=${row.r ?? '缺失'} ≠ Radius.M`);
      }
      const compFlat = norm(stripComments(compSrc));
      for (const needle of ['Text(this.label).fontSize(Fs.SECONDARY).lineHeight(22)', '.padding({left:14,right:14,top:0,bottom:0})']) {
        if (!compFlat.includes(needle)) bad('SHARED_BUTTON_METRIC', `${DIALOG_BUTTON_FILE} 共享按钮度量片段缺失：${needle}`);
      }
    }
  }

  // ── 2.6 命令面板行高：命令/选择项共用 optionHeight()（commands 34，model/permission 26，其他 28）──
  {
    const paletteSrc = readSrc(PALETTE_FILE);
    if (paletteSrc === null) bad('FILE_MISSING', `${PALETTE_FILE} 文件缺失或不可读`);
    else {
      const flat = norm(stripComments(paletteSrc));
      if (!flat.includes("privateoptionHeight():number{returnthis.viewMode==='commands'?34:this.viewMode==='model'||this.viewMode==='permission'?26:28;}")) {
        bad('OPTION_HEIGHT_METHOD', `${PALETTE_FILE} optionHeight() 应为 commands 34 / model、permission 26 / 其他 28`);
      }
      if (!flat.includes('.height(this.optionHeight())')) {
        bad('OPTION_HEIGHT_APPLIED', `${PALETTE_FILE} 命令/选择项行未使用 .height(this.optionHeight())`);
      }
    }
  }

  // ── 2.7 命令面板错误重试按钮：唯一由 residuals 迁出的已解决残留（R425 显式度量）──
  // 原残留：DesktopCommandPalette.ets height-only-uncertain（h=null / Fs.MICRO / Radius.M）。
  // 现为显式 height(this.retryHeight())、fontSize(Fs.MICRO)、borderRadius(this.retryRadius())：
  // model/permission（popupSelectView）精确 21，旧视图（commands/reference 等）精确 'auto'。
  {
    const paletteSrc = readSrc(PALETTE_FILE);
    if (paletteSrc === null) bad('FILE_MISSING', `${PALETTE_FILE} 文件缺失或不可读`);
    else {
      const flat = norm(stripComments(paletteSrc));
      const paletteRows = rowsOf(PALETTE_FILE) ?? [];
      const retryRows = paletteRows.filter(r => {
        const ch = norm(r.call.chain);
        return ch.includes("'desktopSlashRetry'") || ch.includes("'desktopPermissionCatalogRetry'");
      });
      if (retryRows.length !== 1) {
        bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} 重试按钮 ${retryRows.length} 个 ≠ 1（唯一显式度量按钮被删/改类型/复制）`);
      } else {
        const row = retryRows[0];
        const ch = norm(row.call.chain);
        if (row.h !== 'this.retryHeight()') bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} 重试按钮 height=${row.h ?? '缺失'} ≠ this.retryHeight()（旧缺高度或改固定值）`);
        if (row.f !== 'Fs.MICRO') bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} 重试按钮 fontSize=${row.f ?? '缺失'} ≠ Fs.MICRO`);
        if (row.r !== 'this.retryRadius()') bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} 重试按钮 borderRadius=${row.r ?? '缺失'} ≠ this.retryRadius()`);
        for (const needle of [
          ".key(this.viewMode==='permission'?'desktopPermissionCatalogRetry':'desktopSlashRetry')",
          '.fontSize(Fs.MICRO)',
          '.height(this.retryHeight())',
          '.onClick(this.onRetry)',
          '.borderRadius(this.retryRadius())',
        ]) {
          if (!ch.includes(needle)) bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} 重试按钮调用链缺少/改错：${needle}`);
        }
      }
      const methodChecks = [
        ["privatepopupSelectView():boolean{returnthis.viewMode==='model'||this.viewMode==='permission';}", 'popupSelectView() 应仅 model/permission 为真'],
        ["privateretryHeight():Length{returnthis.popupSelectView()?21:'auto';}", "retryHeight() 应为 popupSelectView ? 21 : 'auto'"],
        ["privateretryRadius():number{returnthis.popupSelectView()?Radius.S:Radius.M;}", 'retryRadius() 应为 popupSelectView ? Radius.S : Radius.M'],
      ];
      for (const [needle, label] of methodChecks) {
        if (!flat.includes(needle)) bad('RETRY_BUTTON_METRIC', `${PALETTE_FILE} ${label}`);
      }
    }
  }

  // ── 2.8 专用度量保护：6 个无显式 height/fontSize 但以 constraintSize / 子 Text / 固定图标盒承载度量的按钮 ──
  // 不加入 residuals（禁止直接豁免）：逐文件校验类型、符号/key、结构、数量与实际度量，任何缺失均失败；
  // 只有通过对应专用断言的精确行才从 UNREGISTERED_MISSING 中识别，新增遗漏仍会失败。
  const dedicatedProtectedKeys = new Set();
  {
    // MobileShell：审批/选择三按钮，显式 .constraintSize({ minHeight: 44 }) + fontSize 13/13/12，无显式 height/radius。
    const src = readSrc(MOBILE_SHELL_FILE), rows = rowsOf(MOBILE_SHELL_FILE);
    const fail = (msg) => bad('MOBILE_SHELL_METRIC', `${MOBILE_SHELL_FILE} ${msg}`);
    if (src === null || rows === null) bad('FILE_MISSING', `${MOBILE_SHELL_FILE} 文件缺失或不可读`);
    else {
      const flat = norm(stripComments(src));
      if (rows.length !== 3) fail(`ButtonType.Normal 数量 ${rows.length} ≠ 3（拒绝/允许/choice.label）`);
      const specs = [
        { label: "Button('拒绝')", args0: "'拒绝'", font: '13', weight: '500', onClick: '.onClick(()=>{this.decidePending(item,false);})' },
        { label: "Button('允许')", args0: "'允许'", font: '13', weight: '600', onClick: '.onClick(()=>{this.decidePending(item,true);})' },
        { label: 'Button(choice.label)', args0: 'choice.label', font: '12', weight: '500', onClick: '.onClick(()=>{this.answerPending(item,choice.id);})' },
      ];
      const seenLines = new Set();
      for (const spec of specs) {
        const hits = rows.filter(r => (r.call.args[0] ?? '').trim() === spec.args0);
        if (hits.length !== 1) { fail(`${spec.label} 匹配数量 ${hits.length} ≠ 1`); continue; }
        const row = hits[0];
        seenLines.add(row.line);
        if (row.h !== null) fail(`${spec.label} 应使用 constraintSize({minHeight:44})，不得显式 height=${row.h}`);
        if (row.f !== spec.font) fail(`${spec.label} fontSize=${row.f ?? '缺失'} ≠ ${spec.font}`);
        const ch = norm(row.call.chain);
        for (const needle of [
          '.type(ButtonType.Normal)',
          `.fontSize(${spec.font})`,
          `.fontWeight(${spec.weight})`,
          '.constraintSize({minHeight:44})',
          '.layoutWeight(1)',
          spec.onClick,
        ]) {
          if (!ch.includes(needle)) fail(`${spec.label} 调用链缺少/改错：${needle}`);
        }
        dedicatedProtectedKeys.add(`${MOBILE_SHELL_FILE}:${row.line}`);
      }
      if (seenLines.size !== 3 && rows.length === 3) fail('三个审批按钮未能唯一对应到三行');
      for (const needle of [
        "if(item.kind===PendingKind.APPROVAL){Row({space:10}){Button('拒绝')",
        "})Button('允许')",
        "}else{Row({space:8}){ForEach(item.choices.slice(0,3),(choice:PendingChoice)=>{Button(choice.label)",
        '},(choice:PendingChoice)=>choice.id)',
      ]) {
        if (!flat.includes(needle)) fail(`结构缺失/改错：${needle}`);
      }
    }
  }
  {
    // AboutPanel（phone + tablet）：自绘 Button({ type: ButtonType.Normal }) 高度 48、圆角 L，子 Text('开源组件声明') 使用 Fs.BODY。
    for (const file of ABOUT_PANEL_FILES) {
      const src = readSrc(file), rows = rowsOf(file);
      const fail = (msg) => bad('ABOUT_PANEL_METRIC', `${file} ${msg}`);
      if (src === null || rows === null) { bad('FILE_MISSING', `${file} 文件缺失或不可读`); continue; }
      if (rows.length !== 2) fail(`ButtonType.Normal 数量 ${rows.length} ≠ 2（自绘声明入口 + link.label）`);
      const selfRows = rows.filter(r => {
        const a0 = (r.call.args[0] ?? '').trim();
        return a0.startsWith('{') && /\bText\s*\(/.test(r.call.block);
      });
      if (selfRows.length !== 1) { fail(`自绘声明 Button 数量 ${selfRows.length} ≠ 1`); continue; }
      const row = selfRows[0];
      if (row.h !== '48') fail(`自绘声明 Button height=${row.h ?? '缺失'} ≠ 48`);
      if (row.f !== null) fail(`自绘声明 Button 字号应由子 Text 承载，不得显式 fontSize=${row.f}`);
      if (row.r !== 'Radius.L') fail(`自绘声明 Button borderRadius=${row.r ?? '缺失'} ≠ Radius.L`);
      const args = norm(row.call.args.join(','));
      if (args !== '{type:ButtonType.Normal}') fail(`自绘声明 Button 类型/参数不符：${args}`);
      const block = norm(stripComments(row.call.block));
      if (!block.includes("Text('开源组件声明').fontSize(Fs.BODY)")) fail('自绘声明 Button 子 Text 文案/字号缺失或改错（应为 开源组件声明 + Fs.BODY）');
      if (!block.includes('Row({space:Sp.S})')) fail('自绘声明 Button 子结构缺少 Row({ space: Sp.S })');
      if (!block.includes("SymbolGlyph($r('sys.symbol.doc_text')).fontSize(Fs.TITLE_M)")) fail('自绘声明 Button 缺少 doc_text 图标');
      if (!block.includes("SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(Fs.CAPTION)")) fail('自绘声明 Button 缺少 chevron_right 图标');
      const ch = norm(row.call.chain);
      for (const needle of [
        ".width('100%').height(48)",
        '.borderRadius(Radius.L)',
        '.backgroundColor(this.groupBg())',
        '.onClick(():void=>{this.switchPage(true);})',
      ]) {
        if (!ch.includes(needle)) fail(`自绘声明 Button 调用链缺少/改错：${needle}`);
      }
      if (rows.filter(r => (r.call.args[0] ?? '').trim() === 'link.label').length !== 1) fail('link.label 链接按钮数量 ≠ 1');
      dedicatedProtectedKeys.add(`${file}:${row.line}`);
    }
  }
  {
    // DesktopFilesPane 文件行动作：20vp 点击区 / 14vp 图标 / 4vp 圆角，透明 labeled Button 独占命中与焦点，图标 Stack 仅装饰。
    const src = readSrc(FILES_PANE_FILE), rows = rowsOf(FILES_PANE_FILE);
    const fail = (msg) => bad('FILES_ROW_ACTION_METRIC', `${FILES_PANE_FILE} ${msg}`);
    if (src === null || rows === null) bad('FILE_MISSING', `${FILES_PANE_FILE} 文件缺失或不可读`);
    else {
      const flat = norm(stripComments(src));
      for (const [name, value] of [['FILE_ROW_ACTION_BUTTON', '20'], ['FILE_ROW_ACTION_RADIUS', '4'], ['FILE_ROW_ACTION_ICON', '14']]) {
        if (!new RegExp(`const${name}:number=${value};`).test(flat)) fail(`常量 ${name} 必须精确声明为 ${value}`);
      }
      const start = flat.indexOf('@ComponentstructDesktopFileRowActionButton');
      if (start < 0) fail('缺少 DesktopFileRowActionButton 组件');
      else {
        const comp = flat.slice(start);
        const buttonCount = (comp.match(/(^|[^A-Za-z0-9_$])Button\(/g) ?? []).length;
        if (buttonCount !== 1) fail(`组件内 Button 数量 ${buttonCount} ≠ 1`);
        const buttonBoxCount = comp.split('.width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON)').length - 1;
        if (buttonBoxCount !== 2) fail(`FILE_ROW_ACTION_BUTTON 宽高（按钮 + 外层 Stack）出现 ${buttonBoxCount} 次 ≠ 2`);
        const iconBoxCount = comp.split('.width(FILE_ROW_ACTION_ICON).height(FILE_ROW_ACTION_ICON)').length - 1;
        if (iconBoxCount !== 1) fail(`FILE_ROW_ACTION_ICON 宽高（图标 Stack）出现 ${iconBoxCount} 次 ≠ 1`);
        if (comp.includes('.fontSize(')) fail('图标动作按钮不得有显式 fontSize（应保持 icon-only 残留登记）');
        for (const needle of [
          "Button('',{type:ButtonType.Normal,buttonStyle:ButtonStyleMode.TEXTUAL})",
          ".key('desktopFileRowAction-'+this.rowPath+'-'+this.actionId)",
          ".id('desktopFileRowAction-'+this.rowPath+'-'+this.actionId+this.focusScope)",
          '.width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON).padding(0)',
          '.borderRadius(FILE_ROW_ACTION_RADIUS)',
          '.focusable(true).tabIndex(0)',
          '.accessibilityText(this.label)',
          '.onClick(():void=>{this.onInvoke(this.actionId);})',
          'DesktopPluginArtwork({icon:this.iconData,artworkSize:FILE_ROW_ACTION_ICON,allowFallback:false})',
          'DesktopPluginArtwork({icon:this.hoverIconData,artworkSize:FILE_ROW_ACTION_ICON,allowFallback:false})',
          '}.width(FILE_ROW_ACTION_ICON).height(FILE_ROW_ACTION_ICON).hitTestBehavior(HitTestMode.BLOCK_DESCENDANTS).focusable(false).tabIndex(-1)',
          '}.width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON)',
        ]) {
          if (!comp.includes(needle)) fail(`组件结构/点击区/图标缺失或改错：${needle}`);
        }
      }
      const actionRows = rows.filter(r => norm(r.call.chain).includes("'desktopFileRowAction-'"));
      if (actionRows.length !== 1) fail(`desktopFileRowAction ButtonType.Normal 数量 ${actionRows.length} ≠ 1`);
      else {
        const row = actionRows[0];
        if (row.h !== 'FILE_ROW_ACTION_BUTTON') fail(`desktopFileRowAction height=${row.h ?? '缺失'} ≠ FILE_ROW_ACTION_BUTTON`);
        if (row.f !== null) fail(`desktopFileRowAction fontSize=${row.f ?? '缺失'} ≠ 缺失（icon-only）`);
        if (row.r !== 'FILE_ROW_ACTION_RADIUS') fail(`desktopFileRowAction borderRadius=${row.r ?? '缺失'} ≠ FILE_ROW_ACTION_RADIUS`);
        const ch = norm(row.call.chain);
        for (const needle of [
          ".key('desktopFileRowAction-'+this.rowPath+'-'+this.actionId)",
          ".id('desktopFileRowAction-'+this.rowPath+'-'+this.actionId+this.focusScope)",
          '.width(FILE_ROW_ACTION_BUTTON).height(FILE_ROW_ACTION_BUTTON).padding(0)',
          '.borderRadius(FILE_ROW_ACTION_RADIUS)',
          '.focusable(true).tabIndex(0)',
          '.onClick(():void=>{this.onInvoke(this.actionId);})',
        ]) {
          if (!ch.includes(needle)) fail(`desktopFileRowAction 调用链缺少/改错：${needle}`);
        }
        dedicatedProtectedKeys.add(`${FILES_PANE_FILE}:${row.line}`);
      }
    }
  }
  for (const key of dedicatedProtectedKeys) {
    if (residualKeys.has(key)) bad('DEDICATED_RESIDUAL', `${key} 已由专用度量断言保护，不得登记到 residuals 豁免清单`);
  }

  // ── 3. 全仓 in-scope 缺失集合必须恰好等于残留清单 ──
  const missingKeys = new Set();
  for (const file of listEtsFiles(ROOT)) {
    if (EXCLUDED.includes(file)) continue;
    const rows = rowsOf(file);
    if (!rows) continue;
    for (const row of rows) {
      if (row.h && row.f) continue;
      const key = `${file}:${row.line}`;
      missingKeys.add(key);
      if (!residualKeys.has(key) && !dedicatedProtectedKeys.has(key)) bad('UNREGISTERED_MISSING', `${key} 缺失显式 height/fontSize 且未登记豁免/残留（h=${row.h ?? '-'} f=${row.f ?? '-'}）`);
    }
  }
  for (const key of residualKeys) {
    if (!missingKeys.has(key)) {
      const r = residualByKey.get(key);
      if (!r) continue;
      const row = residualRowByKey.get(key) ?? null;
      if (row && row.h && row.f) bad('RESIDUAL_MISSING', `${key}（${r.cat}）清单登记为未改，但已出现显式 height+fontSize（疑似越权改动豁免）`);
    }
  }
  return v;
}

function makeMutator(file, line) {
  const orig = readFileSync(join(ROOT, file), 'utf8');
  const call = scanButtons(orig.replace(/\r\n/g, '\n')).find(c => c.line === line);
  if (!call) throw new Error(`self-test: 找不到 ${file}:${line}`);
  return (fn) => {
    const src = orig.replace(/\r\n/g, '\n');
    const chain = src.slice(call.chainStart, call.chainEnd);
    const newChain = fn(chain);
    return new Map([[file, src.slice(0, call.chainStart) + newChain + src.slice(call.chainEnd)]]);
  };
}

export function selfTest() {
  let ok = true;
  const report = (name, passed, detail) => {
    console.log(`${passed ? 'PASS' : 'FAIL'} self-test ${name}${detail ? ' :: ' + detail : ''}`);
    if (!passed) ok = false;
  };
  // 自检同一进程内磁盘源码不变：未注入 override 的文件复用只读扫描结果，仅加速，不改变任何判定。
  const diskRowsCache = new Map();
  const evalWithCache = (opts = {}) => evaluate({ ...opts, rowsCache: diskRowsCache });
  const baseV = evalWithCache();
  report('baseline-green', baseV.length === 0, baseV.length ? `${baseV.length} violations (${baseV[0].code}: ${baseV[0].msg})` : `ledger ${DATA.ledger.length}/${LEDGER_FILES_EXPECTED} files, residuals ${DATA.residuals.length}`);
  const expectRed = (name, code, mutation) => {
    const v = evalWithCache(mutation);
    const hit = v.find(x => x.code === code);
    report(name, Boolean(hit), hit ? hit.msg : `期望 ${code}，实际 [${[...new Set(v.map(x => x.code))].join(',') || '无违规'}]`);
  };

  // 1. 旧缺 height（both-md 目标删掉新增 .height(36)）
  {
    const e = DATA.ledger.find(x => x.kind === 'both-md');
    const mut = makeMutator(e.file, e.line);
    expectRed('old-missing-height', 'LEDGER_HEIGHT', { overrides: mut(ch => ch.replace('.height(36)', '')) });
  }
  // 2. 旧缺 fontSize（同目标删掉新增 .fontSize(Fs.SECONDARY)）
  {
    const e = DATA.ledger.find(x => x.kind === 'both-md');
    const mut = makeMutator(e.file, e.line);
    expectRed('old-missing-fontSize', 'LEDGER_FONT', { overrides: mut(ch => ch.replace('.fontSize(Fs.SECONDARY)', '')) });
  }
  // 3. 旧覆盖既有 height（font-only 目标把锁定既有 28 改成 36）
  {
    const e = DATA.ledger.find(x => x.kind === 'font-only' && x.origH === '28');
    const mut = makeMutator(e.file, e.line);
    expectRed('old-override-existing-height', 'LEDGER_HEIGHT', { overrides: mut(ch => ch.replace('.height(28)', '.height(36)')) });
  }
  // 4. 旧覆盖既有 fontSize（height-only 目标把锁定既有 Fs.CAPTION 改成 Fs.SECONDARY）
  {
    const e = DATA.ledger.find(x => x.kind === 'height-only' && x.origF === 'Fs.CAPTION');
    const mut = makeMutator(e.file, e.line);
    expectRed('old-override-existing-fontSize', 'LEDGER_FONT', { overrides: mut(ch => ch.replace('.fontSize(Fs.CAPTION)', '.fontSize(Fs.SECONDARY)')) });
  }
  // 5. 旧误改 pill 豁免（给 pill 残留补 fontSize）
  {
    const r = DATA.residuals.find(x => x.cat === 'pill');
    const mut = makeMutator(r.file, r.line);
    expectRed('old-mis-edit-pill-exempt', 'RESIDUAL_CHANGED', { overrides: mut(ch => ch + '.fontSize(Fs.SECONDARY)') });
  }
  // 6. 旧误改 icon 豁免（给 icon 残留补 height+fontSize）
  {
    const r = DATA.residuals.find(x => x.cat === 'icon-only');
    const mut = makeMutator(r.file, r.line);
    expectRed('old-mis-edit-icon-exempt', 'RESIDUAL_CHANGED', { overrides: mut(ch => ch + '.height(28).fontSize(Fs.CAPTION)') });
  }
  // 7. 旧触碰并行排除文件（台账注入 DesktopWorkspace.ets）
  expectRed('old-touch-excluded-file', 'EXCLUDED_LEDGER', {
    ledger: [...DATA.ledger, { file: EXCLUDED[0], line: 1, kind: 'both-md', origH: null, origF: null, expH: '36', expF: 'Fs.SECONDARY', rad: null }],
  });
  // 8. 台账文件缺失
  expectRed('ledger-file-missing', 'FILE_MISSING', {
    ledger: [...DATA.ledger, { file: 'entry/src/main/ets/__r41_missing__.ets', line: 1, kind: 'both-md', origH: null, origF: null, expH: '36', expF: 'Fs.SECONDARY', rad: null }],
  });
  // 9. 旧改 ButtonType（把台账目标改回 Capsule；type 可能在选项对象或链式，改整段调用）
  {
    const e = DATA.ledger.find(x => x.kind === 'both-md');
    const origSrc = readFileSync(join(ROOT, e.file), 'utf8').replace(/\r\n/g, '\n');
    const call = scanButtons(origSrc).find(c => c.line === e.line);
    if (!call) throw new Error('self-test: 找不到按钮 ' + e.file + ':' + e.line);
    const callText = origSrc.slice(call.pos, call.chainEnd);
    const newCall = callText.replace('ButtonType.Normal', 'ButtonType.Capsule');
    const mutated = origSrc.slice(0, call.pos) + newCall + origSrc.slice(call.chainEnd);
    expectRed('old-change-ButtonType', 'LEDGER_NO_NORMAL', { overrides: new Map([[e.file, mutated]]) });
  }
  // 10. 旧改错共享按钮调用（归档确认钮 buttonKey 被改）
  const archiveOrig = readFileSync(join(ROOT, ARCHIVE_FILE), 'utf8').replace(/\r\n/g, '\n');
  const badCall = archiveOrig.replace("buttonKey: 'desktopArchiveConfirm'", "buttonKey: 'desktopArchiveMerged'");
  if (badCall === archiveOrig) throw new Error('self-test: 找不到 desktopArchiveConfirm 共享按钮调用');
  expectRed('old-wrong-shared-button-call', 'SHARED_BUTTON_CALL', { overrides: new Map([[ARCHIVE_FILE, badCall]]) });
  // 11/12. 旧改共享组件高度（36→32）/ 水平 padding（14→10）
  const dialogOrig = readFileSync(join(ROOT, DIALOG_BUTTON_FILE), 'utf8').replace(/\r\n/g, '\n');
  const badH = dialogOrig.replace('.height(36)', '.height(32)');
  const badPad = dialogOrig.replace('.padding({ left: 14, right: 14, top: 0, bottom: 0 })',
    '.padding({ left: 10, right: 10, top: 0, bottom: 0 })');
  if (badH === dialogOrig || badPad === dialogOrig) throw new Error('self-test: 找不到 DesktopDialogButton 高度/水平 padding');
  expectRed('old-shared-metric-height', 'SHARED_BUTTON_METRIC', { overrides: new Map([[DIALOG_BUTTON_FILE, badH]]) });
  expectRed('old-shared-metric-padding', 'SHARED_BUTTON_METRIC', { overrides: new Map([[DIALOG_BUTTON_FILE, badPad]]) });
  // 13/14. optionHeight 分支 34→32 / OptionRow 行高退回 34
  const paletteOrig = readFileSync(join(ROOT, PALETTE_FILE), 'utf8').replace(/\r\n/g, '\n');
  const badOptionHeight = paletteOrig.replace("this.viewMode === 'commands' ? 34 : this.viewMode === 'model'", "this.viewMode === 'commands' ? 32 : this.viewMode === 'model'");
  const badOptionApply = paletteOrig.replace(".width('100%').height(this.optionHeight())", ".width('100%').height(34)");
  if (badOptionHeight === paletteOrig || badOptionApply === paletteOrig) throw new Error('self-test: 找不到 optionHeight 分支/应用');
  expectRed('option-height-method', 'OPTION_HEIGHT_METHOD', { overrides: new Map([[PALETTE_FILE, badOptionHeight]]) });
  expectRed('option-height-applied', 'OPTION_HEIGHT_APPLIED', { overrides: new Map([[PALETTE_FILE, badOptionApply]]) });
  // 15-20. 重试按钮（原残留迁出）：model/permission 21、旧视图 auto、视图分支、调用链、字号、半径
  const retryRow = scanNormalButtons(PALETTE_FILE, paletteOrig).find(r => {
    const ch = norm(r.call.chain);
    return ch.includes("'desktopSlashRetry'") || ch.includes("'desktopPermissionCatalogRetry'");
  });
  if (!retryRow) throw new Error('self-test: 找不到 DesktopCommandPalette 重试按钮');
  const retryMut = makeMutator(PALETTE_FILE, retryRow.line);
  const badRetryPopup = paletteOrig.replace("return this.popupSelectView() ? 21 : 'auto';", "return this.popupSelectView() ? 20 : 'auto';");
  const badRetryLegacy = paletteOrig.replace("return this.popupSelectView() ? 21 : 'auto';", "return this.popupSelectView() ? 21 : 21;");
  const badRetryMode = paletteOrig.replace("return this.viewMode === 'model' || this.viewMode === 'permission';", "return this.viewMode === 'model';");
  if (badRetryPopup === paletteOrig || badRetryLegacy === paletteOrig || badRetryMode === paletteOrig) throw new Error('self-test: 找不到重试按钮 retryHeight/popupSelectView 分支');
  expectRed('retry-height-popup-21', 'RETRY_BUTTON_METRIC', { overrides: new Map([[PALETTE_FILE, badRetryPopup]]) });
  expectRed('retry-height-legacy-auto', 'RETRY_BUTTON_METRIC', { overrides: new Map([[PALETTE_FILE, badRetryLegacy]]) });
  expectRed('retry-popup-view-mode', 'RETRY_BUTTON_METRIC', { overrides: new Map([[PALETTE_FILE, badRetryMode]]) });
  expectRed('retry-height-chain', 'RETRY_BUTTON_METRIC', { overrides: retryMut(ch => ch.replace('.height(this.retryHeight())', '.height(21)')) });
  expectRed('retry-font-size', 'RETRY_BUTTON_METRIC', { overrides: retryMut(ch => ch.replace('.fontSize(Fs.MICRO)', '.fontSize(Fs.SECONDARY)')) });
  expectRed('retry-radius-chain', 'RETRY_BUTTON_METRIC', { overrides: retryMut(ch => ch.replace('.borderRadius(this.retryRadius())', '.borderRadius(Radius.M)')) });

  // ── 21+ 已核实旧值更新：新期望值必须精确锁定，改回旧值/任意其他值均红 ──
  const mutateLedger = (name, code, file, line, fn) => {
    const e = DATA.ledger.find(x => x.file === file && x.line === line);
    if (!e) throw new Error(`self-test ${name}: 找不到台账 ${file}:${line}`);
    expectRed(name, code, { overrides: makeMutator(file, line)(fn) });
  };
  const mutateResidual = (name, code, file, line, fn) => {
    const e = DATA.residuals.find(x => x.file === file && x.line === line);
    if (!e) throw new Error(`self-test ${name}: 找不到残留 ${file}:${line}`);
    expectRed(name, code, { overrides: makeMutator(file, line)(fn) });
  };
  const mutateSource = (name, code, file, replaceFn) => {
    const orig = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
    const mutated = replaceFn(orig);
    if (mutated === orig) throw new Error(`self-test ${name}: 未找到可替换源码 ${file}`);
    expectRed(name, code, { overrides: new Map([[file, mutated]]) });
  };
  const pickerSrcNow = () => readFileSync(join(ROOT, MODEL_PICKER_FILE), 'utf8').replace(/\r\n/g, '\n');
  const pickerRowByIdentity = (identity, src = pickerSrcNow()) => {
    const rows = scanNormalButtons(MODEL_PICKER_FILE, src);
    const hits = pickerIdentityHits(src, builderScopes(src), rows, identity);
    if (hits.length !== 1) throw new Error(`self-test: DesktopModelPicker 稳定身份 ${identity} 命中 ${hits.length} ≠ 1`);
    return hits[0];
  };
  const mutatePickerLedger = (name, code, identity, fn) => {
    const e = DATA.ledger.find(x => x.file === MODEL_PICKER_FILE && x.identity === identity);
    if (!e) throw new Error(`self-test ${name}: 找不到台账稳定身份 ${identity}`);
    const row = pickerRowByIdentity(identity);
    expectRed(name, code, { overrides: makeMutator(MODEL_PICKER_FILE, row.line)(fn) });
  };
  const mutatePickerResidual = (name, code, identity, fn) => {
    const e = DATA.residuals.find(x => x.file === MODEL_PICKER_FILE && x.identity === identity);
    if (!e) throw new Error(`self-test ${name}: 找不到残留稳定身份 ${identity}`);
    const row = pickerRowByIdentity(identity);
    expectRed(name, code, { overrides: makeMutator(MODEL_PICKER_FILE, row.line)(fn) });
  };
  // FilesPane preview retry 32 / typography expression（r666 WebUI .retry 32 / 13），恢复旧 36/Fs.SECONDARY 必须红
  mutateLedger('updated-files-retry-height', 'LEDGER_HEIGHT',
    'entry/src/main/ets/desktop/DesktopFilesPane.ets', 2899, ch => ch.replace('.height(32)', '.height(36)'));
  mutateLedger('updated-files-retry-font', 'LEDGER_FONT',
    'entry/src/main/ets/desktop/DesktopFilesPane.ets', 2899,
    ch => ch.replace('.fontSize(desktopSecondaryFontSize(this.typography.textSize))', '.fontSize(Fs.SECONDARY)'));
  // FilesPane 3190 desktopWorkbookOpenSystem（替换旧 2639 文本刷新钮，已补 36/Fs.SECONDARY）
  mutateLedger('updated-files-open-system-height', 'LEDGER_HEIGHT',
    'entry/src/main/ets/desktop/DesktopFilesPane.ets', 3190, ch => ch.replace('.height(36)', '.height(32)'));
  mutateLedger('updated-files-open-system-font', 'LEDGER_FONT',
    'entry/src/main/ets/desktop/DesktopFilesPane.ets', 3190, ch => ch.replace('.fontSize(Fs.SECONDARY)', '.fontSize(Fs.CAPTION)'));
  // ConversationPane TeamCommand（r667 WebUI 24）+ ViewTab 残留 26：按唯一 Builder 作用域定位，避免前方增删行导致常量漂移
  const CONV_FILE = 'entry/src/main/ets/desktop/DesktopConversationPane.ets';
  const convRowByBuilder = (builder) => {
    const src = readFileSync(join(ROOT, CONV_FILE), 'utf8').replace(/\r\n/g, '\n');
    const rows = scanNormalButtons(CONV_FILE, src);
    const scopes = builderScopes(src);
    const hits = rows.filter(r => builderAtPos(scopes, r.call.pos) === builder);
    if (hits.length !== 1) throw new Error(`self-test: DesktopConversationPane ${builder} 内 ButtonType.Normal 命中 ${hits.length} ≠ 1`);
    return hits[0];
  };
  mutateLedger('updated-conv-team-height', 'LEDGER_HEIGHT',
    CONV_FILE, convRowByBuilder('TeamCommand').line, ch => ch.replace('.height(24)', '.height(32)'));
  mutateResidual('updated-conv-tab-height', 'RESIDUAL_CHANGED',
    CONV_FILE, convRowByBuilder('ViewTab').line, ch => ch.replace('.height(26)', '.height(25)'));
  // UserMessageActions copy 按钮残留 actionSide()（等价默认 28，但不得回退旧 bodySize+14 文本）
  mutateResidual('updated-user-copy-height', 'RESIDUAL_CHANGED',
    'entry/src/main/ets/desktop/DesktopUserMessageActions.ets', 295,
    ch => ch.replace('.height(this.actionSide())', '.height(this.bodySize+14)'));
  // DesktopModelPicker CatalogIssue retry 16/Fs.MICRO（r667 WebUI .retry 11/16；按稳定身份定位，不按 HEAD/工作树行号）
  mutatePickerLedger('updated-picker-retry-height', 'LEDGER_HEIGHT', 'picker-catalog-reload',
    ch => ch.replace('.height(16)', '.height(30)'));
  mutatePickerLedger('updated-picker-retry-font', 'LEDGER_FONT', 'picker-catalog-reload',
    ch => ch.replace('.fontSize(Fs.MICRO)', '.fontSize(Fs.CAPTION)'));
  // DesktopPluginSettings：reset 18 / billing 13 / revert 18+Fs.CAPTION / guide residual 18
  mutateLedger('updated-plugin-reset-height', 'LEDGER_HEIGHT',
    'entry/src/main/ets/desktop/DesktopPluginSettings.ets', 1131, ch => ch.replace('.height(18)', '.height(28)'));
  mutateLedger('updated-plugin-billing-font', 'LEDGER_FONT',
    'entry/src/main/ets/desktop/DesktopPluginSettings.ets', 1362, ch => ch.replace('.fontSize(Fs.COMPACT)', '.fontSize(Fs.SECONDARY)'));
  mutateLedger('updated-plugin-revert-height', 'LEDGER_HEIGHT',
    'entry/src/main/ets/desktop/DesktopPluginSettings.ets', 1394, ch => ch.replace('.height(18)', '.height(36)'));
  mutateLedger('updated-plugin-revert-font', 'LEDGER_FONT',
    'entry/src/main/ets/desktop/DesktopPluginSettings.ets', 1394, ch => ch.replace('.fontSize(Fs.CAPTION)', '.fontSize(Fs.SECONDARY)'));
  mutateResidual('updated-plugin-guide-height', 'RESIDUAL_CHANGED',
    'entry/src/main/ets/desktop/DesktopPluginSettings.ets', 1307, ch => ch.replace('.height(18)', '.height(22)'));
  // SettingRow fields input 13
  mutateLedger('updated-setting-link-font', 'LEDGER_FONT',
    'entry/src/main/ets/view/SettingRow.ets', 512, ch => ch.replace('.fontSize(Fs.COMPACT)', '.fontSize(Fs.SECONDARY)'));

  // ── 36+ 6 个专用保护项负例（禁止直接加豁免；类型/符号/结构/数量/度量任一缺失或篡改必须红） ──
  // MobileShell 三按钮：拒绝/允许/choice.label；显式 minHeight 44 + 字号 13/13/12
  const shellOrig = readFileSync(join(ROOT, MOBILE_SHELL_FILE), 'utf8').replace(/\r\n/g, '\n');
  const shellRows = scanNormalButtons(MOBILE_SHELL_FILE, shellOrig);
  const rejectRow = shellRows.find(r => (r.call.args[0] ?? '').trim() === "'拒绝'");
  const rejectRow2 = shellRows.find(r => (r.call.args[0] ?? '').trim() === "'允许'");
  if (shellRows.length !== 3 || !rejectRow || !rejectRow2) throw new Error('self-test: 找不到 MobileShell 三个审批按钮');
  const rejectMut = makeMutator(MOBILE_SHELL_FILE, rejectRow.line);
  const allowMut = makeMutator(MOBILE_SHELL_FILE, rejectRow2.line);
  expectRed('protect-mobile-shell-font', 'MOBILE_SHELL_METRIC', {
    overrides: rejectMut(ch => ch.replace('.fontSize(13)', '.fontSize(14)')),
  });
  expectRed('protect-mobile-shell-allow-font', 'MOBILE_SHELL_METRIC', {
    overrides: allowMut(ch => ch.replace('.fontSize(13)', '.fontSize(12)')),
  });
  expectRed('protect-mobile-shell-minHeight', 'MOBILE_SHELL_METRIC', {
    overrides: rejectMut(ch => ch.replace('.constraintSize({ minHeight: 44 })', '.constraintSize({ minHeight: 43 })')),
  });
  expectRed('protect-mobile-shell-type', 'MOBILE_SHELL_METRIC', {
    overrides: rejectMut(ch => ch.replace('.type(ButtonType.Normal)', '.type(ButtonType.Capsule)')),
  });
  mutateSource('protect-mobile-shell-extra', 'MOBILE_SHELL_METRIC', MOBILE_SHELL_FILE, src => {
    const old = "Button('拒绝')";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: MobileShell 拒绝按钮替换点不唯一');
    return src.replace(old, "Button('其他', { type: ButtonType.Normal }).height(44).fontSize(12)\n          Button('拒绝')");
  });
  // 两端 AboutPanel 自绘声明 Button：Normal / height 48 / Radius.L / 子 Text Fs.BODY / switchPage(true)
  for (const [tag, file] of [['phone', ABOUT_PANEL_FILES[0]], ['tablet', ABOUT_PANEL_FILES[1]]]) {
    mutateSource(`protect-about-${tag}-height`, 'ABOUT_PANEL_METRIC', file, src => {
      const old = ".width('100%').height(48)";
      if (src.split(old).length - 1 !== 1) throw new Error(`self-test: ${file} 高度 48 替换点不唯一`);
      return src.replace(old, ".width('100%').height(46)");
    });
    mutateSource(`protect-about-${tag}-child-font`, 'ABOUT_PANEL_METRIC', file, src => {
      const old = "Text('开源组件声明').fontSize(Fs.BODY)";
      if (src.split(old).length - 1 !== 1) throw new Error(`self-test: ${file} 子 Text 字号替换点不唯一`);
      return src.replace(old, "Text('开源组件声明').fontSize(Fs.CAPTION)");
    });
    mutateSource(`protect-about-${tag}-type`, 'ABOUT_PANEL_METRIC', file, src => {
      const old = 'Button({ type: ButtonType.Normal }) {';
      if (src.split(old).length - 1 !== 1) throw new Error(`self-test: ${file} 自绘 Button 类型替换点不唯一`);
      return src.replace(old, 'Button({ type: ButtonType.Capsule }) {');
    });
    mutateSource(`protect-about-${tag}-click`, 'ABOUT_PANEL_METRIC', file, src => {
      const old = '.onClick((): void => { this.switchPage(true); })';
      if (src.split(old).length - 1 !== 1) throw new Error(`self-test: ${file} 自绘 Button 点击替换点不唯一`);
      return src.replace(old, '.onClick((): void => { this.switchPage(false); })');
    });
  }
  // DesktopFilesPane 文件行动作图标：常量 20/14/4 + 按钮宽高/padding/圆角/焦点/图标盒/点击
  for (const [name, old, neu] of [
    ['protect-files-row-action-const-button', 'const FILE_ROW_ACTION_BUTTON: number = 20;', 'const FILE_ROW_ACTION_BUTTON: number = 18;'],
    ['protect-files-row-action-const-radius', 'const FILE_ROW_ACTION_RADIUS: number = 4;', 'const FILE_ROW_ACTION_RADIUS: number = 2;'],
    ['protect-files-row-action-const-icon', 'const FILE_ROW_ACTION_ICON: number = 14;', 'const FILE_ROW_ACTION_ICON: number = 12;'],
  ]) {
    mutateSource(name, 'FILES_ROW_ACTION_METRIC', FILES_PANE_FILE, src => {
      if (src.split(old).length - 1 !== 1) throw new Error(`self-test: ${name} 常量替换点不唯一`);
      return src.replace(old, neu);
    });
  }
  const fpOrig = readFileSync(join(ROOT, FILES_PANE_FILE), 'utf8').replace(/\r\n/g, '\n');
  const actionRow = scanNormalButtons(FILES_PANE_FILE, fpOrig).find(r => norm(r.call.chain).includes("'desktopFileRowAction-'"));
  if (!actionRow) throw new Error('self-test: 找不到 DesktopFileRowAction Button');
  const actionMut = makeMutator(FILES_PANE_FILE, actionRow.line);
  expectRed('protect-files-row-action-padding', 'FILES_ROW_ACTION_METRIC', {
    overrides: actionMut(ch => ch.replace('.padding(0)', '.padding(2)')),
  });
  expectRed('protect-files-row-action-click', 'FILES_ROW_ACTION_METRIC', {
    overrides: actionMut(ch => ch.replace('.onClick((): void => { this.onInvoke(this.actionId); })', '.onClick((): void => { this.onFocusAction(this.actionId); })')),
  });
  mutateSource('protect-files-row-action-type', 'FILES_ROW_ACTION_METRIC', FILES_PANE_FILE, src => {
    const old = "Button('', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: 行内动作 Button 类型替换点不唯一');
    return src.replace(old, "Button('', { type: ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL })");
  });
  mutateSource('protect-files-row-action-hit', 'FILES_ROW_ACTION_METRIC', FILES_PANE_FILE, src => {
    const old = '}.width(FILE_ROW_ACTION_ICON).height(FILE_ROW_ACTION_ICON)\n        .hitTestBehavior(HitTestMode.BLOCK_DESCENDANTS).focusable(false).tabIndex(-1)';
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: 行内动作图标 Stack 命中行为替换点不唯一');
    return src.replace(old, '}.width(FILE_ROW_ACTION_ICON).height(FILE_ROW_ACTION_ICON)\n        .focusable(false).tabIndex(-1)');
  });
  mutateSource('protect-files-row-action-extra-button', 'FILES_ROW_ACTION_METRIC', FILES_PANE_FILE, src => {
    const old = "Stack({ alignContent: Alignment.Center }) {\n        DesktopPluginArtwork({ icon: this.iconData, artworkSize: FILE_ROW_ACTION_ICON, allowFallback: false })";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: 行内动作组件结构替换点不唯一');
    return src.replace(old, "Stack({ alignContent: Alignment.Center }) {\n        Button('x', { type: ButtonType.Normal }).height(20).fontSize(12)\n        DesktopPluginArtwork({ icon: this.iconData, artworkSize: FILE_ROW_ACTION_ICON, allowFallback: false })");
  });
  // DesktopModelPicker 稳定身份负例：丢失/改身份/错误 builder/错误标签/重复身份必须红；前置空行只移行号不得误报。
  mutateSource('picker-identity-lost', 'LEDGER_NO_NORMAL', MODEL_PICKER_FILE, src => {
    const old = ".key(this.pickerKey(id + '-entry'))";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: DrillRow 身份 key 替换点不唯一');
    return src.replace(old, ".key(this.pickerKey(id + '-entry-lost'))");
  });
  mutateSource('picker-residual-identity-lost', 'RESIDUAL_CHANGED', MODEL_PICKER_FILE, src => {
    const old = ".key(this.pickerKey('trigger'))";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: trigger 身份 key 替换点不唯一');
    return src.replace(old, ".key(this.pickerKey('trigger-lost'))");
  });
  mutateSource('picker-identity-wrong-builder', 'LEDGER_NO_NORMAL', MODEL_PICKER_FILE, src => {
    const old = 'private DrillRow(id: string, label: ResourceStr, value: ResourceStr) {';
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: DrillRow builder 声明替换点不唯一');
    return src.replace(old, 'private DrillRowMoved(id: string, label: ResourceStr, value: ResourceStr) {');
  });
  mutateSource('picker-identity-wrong-label', 'LEDGER_NO_NORMAL', MODEL_PICKER_FILE, src => {
    const old = "$r('app.string.desktop_chat_model_reload')";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: CatalogIssue 标签替换点不唯一');
    return src.replace(old, "$r('app.string.desktop_chat_model_reload_x')");
  });
  mutateSource('picker-identity-duplicate', 'PICKER_IDENTITY', MODEL_PICKER_FILE, src => {
    const old = "\n  }\n\n  @Builder\n  private PaneTitle(title: ResourceStr) {";
    if (src.split(old).length - 1 !== 1) throw new Error('self-test: DrillRow 重复身份注入点不唯一');
    return src.replace(old, "\n      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Row({ space: 6 }) { Text(label) }\n      }.key(this.pickerKey(id + '-entry')).height(34).borderRadius(Radius.M).onClick((): void => { this.drill(id); })\n  }\n\n  @Builder\n  private PaneTitle(title: ResourceStr) {");
  });
  {
    const orig = pickerSrcNow();
    const shifted = evalWithCache({ overrides: new Map([[MODEL_PICKER_FILE, '\n\n\n\n' + orig]]) });
    report('picker-leading-blank-lines-green', shifted.length === 0,
      shifted.length ? `${shifted.length} violations (${shifted[0].code}: ${shifted[0].msg})` : '前置 4 行空行后身份定位仍全部命中');
  }
  return ok;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--self-test')) {
    const ok = selfTest();
    console.log(ok ? 'R41-3 self-test: PASS（基线绿 + 注入全红）' : 'R41-3 self-test: FAIL');
    process.exit(ok ? 0 : 1);
  }
  const violations = evaluate();
  if (violations.length > 0) {
    console.error(`FAIL R41-3 剩余 Normal 按钮度量门禁：${violations.length} 项违规`);
    for (const x of violations.slice(0, 40)) console.error(`  - [${x.code}] ${x.msg}`);
    if (violations.length > 40) console.error(`  ... 另有 ${violations.length - 40} 项`);
    process.exit(1);
  }
  const kinds = {};
  for (const e of DATA.ledger) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  const cats = {};
  for (const r of DATA.residuals) cats[r.cat] = (cats[r.cat] || 0) + 1;
  console.log(`PASS R41-3 剩余 Normal 按钮度量门禁：台账 ${DATA.ledger.length} 钮 / ${LEDGER_FILES_EXPECTED} 文件（${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(' + ')}），残留 ${DATA.residuals.length} 钮保持原样（${Object.entries(cats).map(([k, n]) => `${k} ${n}`).join(' / ')}），共享对话框按钮 2 处调用与 DesktopDialogButton 度量已校验，6 个并行排除文件未触碰。`);
}