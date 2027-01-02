window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-remote-pc-entry",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

		const PKG = '@deepseek-ai/dshm-remote-pc-entry';
		const CONTROL_ID = 'dshm-device-control';
				const REQUEST_TIMEOUT_MS = 10000;
		const jsx = React.createElement;
		/*
		 * 开源方案（ds-harness-remote）风险告知——用户裁决 2026-12-09（恢复开源/原生双档）。
		 * 五条为硬文案；扫码配对链路为自研（免登录），远程会话连接仍在自研中。
		 */
		const OSS_RISK_NOTICE = [
			'开源协议栈 ds-harness-remote 为第三方 MIT 项目，非本应用代码，其缺陷、漏洞与演进由上游项目与使用者自行承担。',
			'跨网连接需要你自行部署的第三方服务器（会合点）：本应用本地及云端均不设置、不运营任何服务器。',
			'连接信令与可能的中继/TURN 转发经过该服务器；路径暴露程度与可用性取决于你选择的服务器。',
			'同意后为双向开放：本设备可远程其他设备，其他设备也可远程本设备。',
			'因使用开源方案造成的任何损失与本应用无关。',
		];
		const OSS_DISCLAIMER = '本地及云端均不设置服务器；因开源方案造成的损失与本应用无关。';

		/*
		 * ── DSH 原生设计口径 ───────────────────────────────────────────────
		 * 面板与官方设置页同构：直接使用 DSH 主题 token（--dsw-alias-* / --dsw-radius-*），
		 * 不再自带鸿蒙配色或自定义暗色主题。分组标题 13/22、卡片圆角 radius-xl +
		 * settings-card-stroke、行高 14/22 + 12/18 说明、按钮 36 高 radius-md、
		 * 开关 36×20 胶囊滑块，全部对齐官方 settings / primitives。
		 */
		const UI_STYLE_ID = 'dshm-remote-native-ui';
		const UI_CSS = `
[data-slot="sidebar.footer.action"]:has(.dshm-realtime){display:flex!important;flex-direction:column;align-items:center;width:100%;min-width:0}
.dshm-realtime{box-sizing:border-box;align-items:center;display:flex;gap:9px;width:100%;min-width:0;height:38px;margin:4px 3px;padding:0 10px;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,inherit);background:transparent;border:0;border-radius:var(--dsw-radius-md,12px);cursor:pointer;text-align:start}
.dshm-realtime>svg{flex:none}
.dshm-realtime>span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshm-realtime[data-rail]{flex:none;justify-content:center;width:36px;height:36px;padding:0;margin:4px 0}
.dshm-realtime:is(:hover,:active){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-realtime[aria-pressed=true]{color:var(--dsw-alias-brand-primary,#4176e6);background:color-mix(in srgb,currentColor 11%,transparent)}
.dshm-realtime:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4176e6);outline-offset:-2px}
.dshm-realtime:disabled{cursor:wait;opacity:.65}
[data-slot="sidebar.footer.action"]:has(.dshm-moss){display:flex!important;flex-direction:column;align-items:center;width:100%;min-width:0}
.dshm-moss{box-sizing:border-box;align-items:center;display:flex;gap:9px;width:100%;min-width:0;height:38px;margin:4px 3px;padding:0 10px;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,inherit);background:transparent;border:0;border-radius:var(--dsw-radius-md,12px);cursor:pointer;text-align:start}
.dshm-moss>svg{flex:none}
.dshm-moss>span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshm-moss[data-rail]{flex:none;justify-content:center;width:36px;height:36px;padding:0;margin:4px 0}
.dshm-moss:is(:hover,:active){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-moss:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4176e6);outline-offset:-2px}
.dshm-page{box-sizing:border-box;height:100%;min-height:100%;padding:0 clamp(20px,4vw,48px) 48px;overflow-y:auto;-webkit-overflow-scrolling:touch;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-pageInner{display:flex;flex-direction:column;gap:28px;width:100%;max-width:760px;min-width:0;margin:0 auto;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-pageHead{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:calc(28px + var(--dsh-frame-top-clearance,0px));padding-bottom:28px}
.dshm-pageTitle{margin:0;font-size:20px;line-height:28px;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-iconBtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#575d68);font-size:18px;line-height:1;cursor:pointer}
@media (hover:hover){.dshm-iconBtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}}
.dshm-section{display:flex;flex-direction:column;gap:10px;min-width:0}
.dshm-stack{display:flex;flex-direction:column;gap:28px;min-width:0}
.dshm-stackTight{display:flex;flex-direction:column;gap:16px;min-width:0}
.dshm-formCol{display:flex;flex-direction:column;gap:8px;min-width:0}
.dshm-formCol>.dshm-btn{align-self:flex-start}
.dshm-formCol>.dshm-btnBlock{align-self:stretch}
.dshm-groupTitle{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-card{min-width:0;padding:0 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4,rgba(0,0,0,.16)));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2,#fff))}
.dshm-card>*+*{border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dshm-row{display:flex;align-items:center;justify-content:space-between;gap:24px;width:100%;min-height:52px;padding:16px 0;box-sizing:border-box;border:none;background:transparent;text-align:left;font:inherit;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-rowClickable{cursor:pointer}
.dshm-rowClickable:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:2px;border-radius:var(--dsw-radius-sm,8px)}
.dshm-rowMain{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.dshm-rowTitle{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#1f2329);overflow-wrap:anywhere}
.dshm-rowDesc{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere;white-space:pre-line}
.dshm-rowTrailing{flex:none;display:flex;align-items:center;gap:8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#575d68);white-space:nowrap}
.dshm-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere;white-space:pre-line}
.dshm-cardNote{margin:0;padding:0 0 16px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere;white-space:pre-line}
.dshm-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:4px 0 16px}
.dshm-actionsEnd{justify-content:flex-end}
.dshm-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:14px;line-height:22px;white-space:nowrap;cursor:pointer;transition:background 120ms ease}
.dshm-btnPrimary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#1f2329));color:var(--dsw-alias-label-primary-foreground,#fff)}
@media (hover:hover){.dshm-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#2d3138)}}
.dshm-btnSecondary{box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3,rgba(0,0,0,.12))}
@media (hover:hover){.dshm-btnSecondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}}
.dshm-btnSecondary:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.1))}
.dshm-btn:disabled{cursor:not-allowed;opacity:.4}
.dshm-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:2px}
.dshm-btnSmall{height:28px;padding:0 10px;font-size:12px;line-height:18px;border-radius:var(--dsw-radius-sm,8px)}
.dshm-btnBlock{width:100%}
.dshm-input{box-sizing:border-box;height:36px;min-width:0;margin:0;padding:0 10px;border:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.16));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:14px;line-height:22px;outline:none}
.dshm-input::placeholder{color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-input:focus{border-color:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-input:disabled{opacity:.5}
.dshm-inputFull{width:100%}
.dshm-inputNarrow{width:104px;text-align:right}
.dshm-inputCode{width:96px;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:13px}
.dshm-textarea{box-sizing:border-box;width:100%;min-height:88px;max-height:220px;margin:0;padding:10px;border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:14px;line-height:20px;outline:none;resize:vertical}
@media (pointer:coarse){.dshm-input,.dshm-textarea{font-size:16px}}
.dshm-fieldLabel{display:flex;flex-direction:column;gap:6px;padding:12px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-statusRow{display:flex;align-items:center;gap:10px;padding:16px 0}
.dshm-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#c5cad1)}
.dshm-dotOn{background:var(--dsw-alias-state-success-primary,#22c55e)}
.dshm-block{padding:14px 0 16px;min-width:0}
.dshm-subTitle{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-subGap{margin-top:14px}
.dshm-swatches{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
.dshm-swatch{flex:none;width:34px;height:26px;padding:0;border:0;border-radius:var(--dsw-radius-sm,8px);cursor:pointer;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l4,rgba(0,0,0,.16))}
.dshm-swatchActive{box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-2,#fff),0 0 0 4px var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-rangeRow{display:flex;align-items:center;gap:12px;margin-top:8px}
.dshm-range{flex:1;min-width:0;accent-color:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-rangeValue{width:44px;text-align:right;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-segmented{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;width:100%;padding:4px;box-sizing:border-box;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-segBtn{box-sizing:border-box;height:32px;padding:0 16px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#575d68);font:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer}
.dshm-segBtnActive{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1f2329);box-shadow:var(--dsw-elevation-soft,0 1px 3px rgba(0,0,0,.08))}
.dshm-divider{height:.5px;margin:12px 0;background:var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dshm-statusText{margin:0;padding:0 0 14px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#575d68);overflow-wrap:anywhere;white-space:pre-line}
.dshm-statusTextOk{color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-error{color:var(--dsw-alias-state-error-primary,#dc2626)}
.dshm-ok{color:var(--dsw-alias-state-success-primary,#22c55e)}
.dshm-warn{color:var(--dsw-alias-state-warn-label,#b45309)}
.dshm-link{color:var(--dsw-alias-link,#4176e6)}
.dshm-qr{display:flex;justify-content:center;margin:12px 0 8px}
.dshm-qrBox{padding:10px;border-radius:var(--dsw-radius-md,12px);background:#fff}
.dshm-code{margin:0;text-align:center;font-size:28px;line-height:36px;letter-spacing:6px;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-deviceRow{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dshm-deviceName{flex:1;min-width:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#1f2329);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-sectionTabs{margin-bottom:4px}
.dshm-hostRow{display:flex;align-items:center;gap:8px;padding:12px 0;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));flex-wrap:wrap;min-width:0}
.dshm-hostRow:first-of-type{border-top:0}
.dshm-hostMain{flex:1;min-width:140px;display:flex;flex-direction:column;gap:2px;min-width:0}
.dshm-hostNameLine{display:flex;align-items:center;gap:6px;min-width:0}
.dshm-hostName{min-width:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#1f2329);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-hostMeta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere}
.dshm-hostDot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#c5cad1)}
.dshm-hostDotOn{background:var(--dsw-alias-state-success-primary,#22c55e)}
.dshm-hostDotWarn{background:var(--dsw-alias-state-warn-label,#b45309)}
.dshm-hostBadge{flex:none;padding:0 5px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-tertiary,#6f7682);font-size:10px;line-height:16px}
.dshm-hostActions{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.dshm-hostEdit{display:flex;flex:1;min-width:0;align-items:center;gap:4px}
.dshm-scrollBox{flex-shrink:0;max-height:40vh;overflow-y:auto;overflow-wrap:anywhere;padding-bottom:4px}
.dshm-workarea{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-workareaHead{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0;padding:12px 16px;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dshm-workareaMain{flex:1;min-width:0}
.dshm-iframe{width:100%;height:100%;border:0;background:var(--dsw-alias-bg-base,#fff)}
.dshm-modalOverlay{position:fixed;inset:0;z-index:10010;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));backdrop-filter:var(--dsw-mask-blur,none)}
.dshm-modal{box-sizing:border-box;display:flex;flex-direction:column;gap:16px;width:min(520px,100%);max-height:85%;padding:24px;overflow-y:auto;border-radius:var(--dsw-radius-panel,28px);background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#1f2329);box-shadow:var(--dsw-elevation-prominent,0 8px 32px rgba(0,0,0,.18))}
.dshm-modalTitle{margin:0;font-size:16px;line-height:24px;font-weight:500}
.dshm-modalList{display:flex;flex-direction:column;gap:6px;margin:0;padding-left:20px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#575d68)}
.dshm-modalActions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
.dshm-notice{display:flex;align-items:flex-start;gap:8px;margin:0 0 12px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,transparent);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#575d68)}
.dshm-noticeError{color:var(--dsw-alias-state-error-primary,#dc2626)}
.dshm-progress{display:flex;flex-direction:column;gap:6px;padding:4px 0 16px;min-width:0}
.dshm-progressHead{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;line-height:20px}
.dshm-progressTitle{color:var(--dsw-alias-label-primary,#1f2329)}
.dshm-progressStage{flex:none;color:var(--dsw-alias-label-secondary,#575d68)}
.dshm-bar{height:6px;border-radius:3px;overflow:hidden;background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.dshm-barFill{height:100%;background:var(--dsw-alias-state-success-primary,#22c55e);transition:width .2s ease}
.dshm-barWarn{background:var(--dsw-alias-state-warn-primary,#f59e0b)}
.dshm-counts{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-scope{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#575d68)}
.dshm-scopeNo{color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-scopeNote{padding:4px 0 16px}
.dshm-cloudHero{display:flex;flex-direction:column;gap:14px;padding:18px 0 16px;min-width:0}
.dshm-cloudHeroTop{display:flex;align-items:center;gap:12px;min-width:0}
.dshm-cloudIcon{flex:none;display:flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-state-business-tertiary,#e8f0fe);color:var(--dsw-alias-state-business-primary,#4176e6)}
.dshm-cloudHeroText{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.dshm-cloudHeroTitle{font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329);overflow-wrap:anywhere}
.dshm-cloudHeroSub{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere}
.dshm-cloudPill{flex:none;display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11px;line-height:16px;font-weight:500;background:var(--dsw-alias-state-success-tertiary,#e6faed);color:var(--dsw-alias-state-success-primary,#16a34a);white-space:nowrap}
.dshm-cloudPillWarn{background:var(--dsw-alias-state-warn-tertiary,#fef5e7);color:var(--dsw-alias-state-warn-label,#b45309)}
.dshm-cloudActionsRow{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dshm-cloudStats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:14px 0 16px}
.dshm-cloudStat{min-width:0;padding:12px;border-radius:var(--dsw-radius-md,12px);border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-layer-1,transparent)}
.dshm-cloudStatTitle{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#6f7682)}
.dshm-cloudStatValue{margin-top:2px;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dshm-cloudStatHint{margin-top:2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#6f7682);overflow-wrap:anywhere}
@media (max-width:520px){.dshm-cloudStats{grid-template-columns:minmax(0,1fr)}}
/* 远程登录弹窗（ds-harness-remote）：页签是切换 DSHM 配对 / 各扫码登录 / 密码登录的唯一入口。
   平板上视口高度偏矮时，弹窗正文需要滚动，页签容易被滚出视口；这里强制页签保持可见并允许换行，
   同时在矮屏压缩二维码与内边距，让整个登录区一屏放下（PC 高窗口不受影响）。 */
.dshRemoteLoginHeading{display:none !important}
.dshRemoteLoginTabs{display:flex !important;visibility:visible !important;opacity:1 !important;flex-wrap:wrap !important;height:auto !important;overflow:visible !important}
@media (max-height:760px){
.dshRemotePage{max-height:calc(100vh - 16px) !important}
.dshRemotePageBody{padding:12px 20px !important;gap:10px !important}
.dshRemoteEnable{min-height:0 !important;gap:8px !important}
.dshRemoteLoginContent{height:auto !important;min-height:0 !important;max-height:256px !important;padding-top:4px !important;overflow:auto !important}
.dshRemoteLoginTabs>button{min-height:32px !important;padding:4px 10px !important}
.dshRemoteQrLogin{padding-top:0 !important;gap:4px !important}
.dshRemoteQrLogin img,.dshRemoteQrPlaceholder{width:160px !important;height:160px !important}
.dshRemoteLoginContent .dshRemoteQrOpen{min-height:0 !important}
.dshRemoteLoginContent .dshRemoteQrPlaceholder,.dshRemoteLoginContent .dshRemoteInlineSignInQrState{height:160px !important;min-height:160px !important}
.dshRemoteServiceAddress{height:auto !important;min-height:30px !important;margin:0 !important}
}
/* 远程登录页（三端共用）：压缩字号与留白，隐藏与页头重复的登录标题/说明；保留页头「开源项目，欢迎Star~」链接。 */
.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageHeader{min-height:0 !important;padding:10px 16px !important;gap:10px !important}
.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageHeader strong{font-size:14px !important;line-height:1.35 !important}
.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageHeader p{display:none !important}
.dshRemotePage .dshRemoteStarLink{font-size:11px !important;line-height:1.4 !important}
.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageBody{padding:14px 18px 14px !important;gap:10px !important}
.dshRemotePage .dshRemoteEnable{min-height:0 !important;gap:8px !important;margin-top:0 !important}
.dshRemotePage .dshRemoteLoginTabs{margin-bottom:8px !important;padding:2px !important;border-radius:9px !important}
.dshRemotePage .dshRemoteLoginTabs>button{min-height:30px !important;padding:4px 10px !important;font-size:12px !important;line-height:1.35 !important;border-radius:7px !important}
.dshRemotePage .dshRemoteLoginContent{height:auto !important;min-height:0 !important;max-height:none !important;padding-top:2px !important;overflow:visible !important;scrollbar-gutter:auto !important}
.dshRemotePage .dshRemotePairing{padding:2px 0 4px !important;border-bottom:0 !important}
.dshRemotePage .dshRemotePairingHeading{margin-bottom:8px !important}
.dshRemotePage .dshRemotePairingInstructions{font-size:12px !important;line-height:1.55 !important}
.dshRemotePage .dshRemotePairingInstructionPrimary{font-size:13px !important;line-height:1.5 !important;font-weight:600 !important}
.dshRemotePage .dshRemotePairingInstructionSecondary{font-size:11px !important;line-height:1.5 !important}
.dshRemotePage .dshRemotePairingCountdown{font-size:12px !important}
.dshRemotePage .dshRemotePairingQrActions>button{min-height:32px !important;padding:5px 12px !important;font-size:12px !important}
.dshRemotePage .dshRemotePairingActions{margin:8px 0 0 !important}
.dshRemotePage .dshRemotePairingActions>button{min-height:34px !important;padding:6px 14px !important;font-size:12px !important;border-radius:8px !important}
.dshRemotePage .dshRemoteSave{background:var(--dsw-alias-label-primary,#1f2329) !important;color:var(--dsw-alias-label-primary-foreground,#fff) !important}
.dshRemotePage .dshRemotePairingCodeForm>label,.dshRemotePage .dshRemotePairingCodeWarning,.dshRemotePage .dshRemotePairingCodeActions>button{font-size:12px !important}
.dshRemotePage .dshRemotePairingCodeForm input{height:38px !important;font-size:16px !important}
.dshRemotePage .dshRemoteQrLogin>strong{font-size:13px !important}
.dshRemotePage .dshRemoteQrLogin>p,.dshRemotePage .dshRemoteQrOpen,.dshRemotePage .dshRemoteError,.dshRemotePage .dshRemoteNotice{font-size:11px !important}
.dshRemotePage .dshRemoteClientLogin input{height:36px !important;font-size:12px !important}
.dshRemotePage .dshRemoteClientLogin>button{min-height:36px !important;font-size:12px !important}
.dshRemotePage .dshRemoteServiceAddress{height:auto !important;min-height:0 !important;margin:8px 0 0 !important;padding-top:8px !important;font-size:11px !important}
`;
		function installPanelStyles() {
			try {
				if (typeof document === 'undefined' || !document.head) return;
				if (document.getElementById(UI_STYLE_ID)) return;
				const style = document.createElement('style');
				style.id = UI_STYLE_ID;
				style.dataset.plugin = PKG;
				style.textContent = UI_CSS;
				document.head.appendChild(style);
			} catch (_) { /* 样式注入失败不影响面板渲染 */ }
		}
		installPanelStyles();
		/* 远程登录界面诊断：登录区挂载后记一行（排查平板上页签是否被滚出/缺失）。 */
		function watchRemoteLoginUi() {
			try {
				if (typeof document === 'undefined' || typeof MutationObserver !== 'function' || !document.body) return;
				const probe = () => {
					try {
						const page = document.querySelector('.dshRemotePage');
						if (!page || page.dataset.dshmLoginProbe === '1') return;
						if (!page.querySelector('.dshRemoteEnable, .dshRemoteQrLogin, .dshRemoteLoginTabs')) return;
						page.dataset.dshmLoginProbe = '1';
						const heading = page.querySelector('.dshRemoteLoginHeading');
						const tabs = page.querySelector('.dshRemoteLoginTabs');
						const body = page.querySelector('.dshRemotePageBody');
						const rect = tabs ? tabs.getBoundingClientRect() : null;
						console.info('[dshm-remote-login] heading=' + (heading ? '1' : '0')
							+ ' tabs=' + (tabs ? '1' : '0')
							+ ' buttons=' + (tabs ? tabs.querySelectorAll('button').length : 0)
							+ ' tabsBox=' + (rect ? Math.round(rect.width) + 'x' + Math.round(rect.height) : 'na')
							+ ' bodyTop=' + (body ? Math.round(body.scrollTop) : 'na'));
					} catch (_) { /* 诊断失败忽略 */ }
				};
				new MutationObserver(probe).observe(document.body, { childList: true, subtree: true });
				probe();
			} catch (_) { /* 诊断失败不影响面板 */ }
		}
		watchRemoteLoginUi();

		/** DSH 原生风格开关：36×20 轨道 + 16px 滑块（对齐 ui-primitives/Switch）。 */
		function HSwitch(props) {
			const on = props && props.on === true;
			const disabled = props && props.disabled === true;
			return jsx('span', {
				'aria-hidden': 'true',
				style: {
					boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', flex: 'none',
					width: 36, height: 20, padding: 2, borderRadius: 999,
					background: on
						? 'var(--dsw-alias-brand-primary, #1f2329)'
						: 'var(--dsw-alias-border-l3, rgba(0,0,0,0.12))',
					opacity: disabled ? 0.5 : 1,
					transition: 'background 120ms ease',
				},
			}, jsx('span', {
				key: 'thumb',
				style: {
					display: 'block', width: 16, height: 16, borderRadius: '50%',
					background: on
						? 'var(--dsw-alias-label-primary-foreground, #fff)'
						: 'var(--dsw-alias-switch-thumb, #a9afb8)',
					transform: on ? 'translateX(16px)' : 'translateX(0)',
					transition: 'transform 120ms ease, background 120ms ease',
				},
			}));
		}

		/** 设置行：左标题/说明，右开关或自定义尾元素；行间分割线由卡片统一添加。 */
		function HRow(props) {
			const disabled = props && props.disabled === true;
			const clickable = typeof (props && props.onClick) === 'function' && !disabled;
			const body = [
				jsx('div', { key: 'text', className: 'dshm-rowMain' },
					jsx('div', { key: 't', className: 'dshm-rowTitle' }, props.title),
					props.desc
						? jsx('p', { key: 'd', className: 'dshm-rowDesc' }, props.desc)
						: null),
				props.trailing === undefined || props.trailing === null
					? null
					: jsx('div', { key: 'tail', className: 'dshm-rowTrailing' }, props.trailing),
			];
			const common = {
				className: 'dshm-row' + (clickable ? ' dshm-rowClickable' : ''),
				style: disabled ? { opacity: 0.5 } : undefined,
			};
			if (clickable) {
				common.role = typeof props.checked === 'boolean' ? 'switch' : 'button';
				common.tabIndex = 0;
				if (typeof props.checked === 'boolean') common['aria-checked'] = props.checked;
				common.onClick = props.onClick;
				common.onKeyDown = (event) => {
					if (event && (event.key === 'Enter' || event.key === ' ')) {
						if (typeof event.preventDefault === 'function') event.preventDefault();
						props.onClick(event);
					}
				};
			}
			return jsx('div', common, ...body);
		}

		/** 卡片分组：官方设置页同款分组标题 + 圆角描边卡片。 */
		function HCard(props) {
			const raw = Array.isArray(props.children) ? props.children : [props.children];
			const children = raw.filter(Boolean);
			const card = jsx('div', { className: 'dshm-card' }, ...children);
			if (props.title === undefined || props.title === null || props.title === '') return card;
			return jsx('section', { className: 'dshm-section' },
				jsx('h3', { className: 'dshm-groupTitle' }, props.title),
				card);
		}

		/** 官方按钮形态：36 高 radius-md；primary 填充 / secondary 描边。 */
		function HButton(props, child) {
			const primary = props.variant !== 'secondary';
			const disabled = props.disabled === true;
			const className = 'dshm-btn'
				+ (primary ? ' dshm-btnPrimary' : ' dshm-btnSecondary')
				+ (props.block ? ' dshm-btnBlock' : '')
				+ (props.small ? ' dshm-btnSmall' : '');
			return jsx('button', {
				type: 'button', className, disabled, onClick: props.onClick,
				'aria-label': props.ariaLabel,
			}, child === undefined ? props.children : child);
		}

		/** 单行输入：官方 Input 描边 + radius-md。 */
		function HField(props) {
			return jsx('input', {
				type: props.type || 'text',
				name: props.name,
				value: props.value,
				placeholder: props.placeholder,
				inputMode: props.inputMode,
				autoComplete: 'off',
				'aria-label': props.ariaLabel,
				onChange: props.onChange,
				onBlur: props.onBlur,
				className: props.className || 'dshm-input',
				style: props.style,
			});
		}

		function validPort(value) {
			return Number.isInteger(value) && value >= 1 && value <= 65535;
		}

		/* 读取原生侧缓存的网络类型（同步桥；读不到按 unknown 处理）。 */
		function apply(ctx) {
			let settingsWrite = Promise.resolve();
			let officeFile = null;
			let updateOffice;
			const selectOffice = (file) => {
				officeFile = file;
				updateOffice?.(file);
			};
			const reportCloseFailure = (detail) => {
				try {
					if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
						console.error('[' + PKG + '] 关闭面板后未能返回原会话：' + detail);
					}
				} catch (_) { /* 上报本身失败时不再抛出 */ }
			};
			const returnToConversation = () => {
				try {
					const layout = ctx.layout;
					if (layout !== null && typeof layout === 'object' && typeof layout.selectPanel === 'function') {
						layout.selectPanel(null);
						return;
					}
					reportCloseFailure('ctx.layout.selectPanel 不可用');
				} catch (error) {
					reportCloseFailure(String(error && error.message ? error.message : error));
				}
			};

			// 实时操控只由用户显式启停，不读写普通悬浮球偏好。
			function blockRealtimeMic(blocked) {
				// 退出先切断本机收音，不能等 HTTP 或悬浮球轮询。只有用户重新开启成功才解除。
				try { globalThis.__DSHM_BRIDGES__?.blockRealtimeMic?.(blocked ? '1' : '0'); }
				catch { /* 旧壳层仍通过宿主状态关闭 */ }
			}

			// 与 DSH 的工作区快捷键读取同一个主会话。空白聊天也有 ID，不猜最近访问的会话。
			function realtimeSessionId() {
				// 远端工作区只转发 /api，实时操控接口仍在本机。
				if (globalThis.__DSHM_HOST_TRANSPORT__?.activeHostId) throw new Error('请切回平板本机聊天开启MOSS伴随');
				const rows = Object.values(ctx.sessions.list.getSnapshot().byId)
					.filter(row => row.retainedBy?.mainView > 0);
				const current = rows.length === 1 && rows[0];
				if (!current?.id || current.origin === 'side' || current.origin === 'subagent') {
					throw new Error('请先选中一个聊天，再开启MOSS伴随');
				}
				return current.id;
			}

			// 按钮和视口统一使用 CSS 像素，只报当前屏内可见部分。
			function realtimeExitRect(button) {
				if (document.hidden || !button?.isConnected) return;
				const box = button.getBoundingClientRect();
				const vw = window.innerWidth, vh = window.innerHeight;
				if (![box.left, box.top, box.right, box.bottom, vw, vh].every(Number.isFinite)) return;
				const left = Math.max(0, Math.round(box.left)), top = Math.max(0, Math.round(box.top));
				const right = Math.min(vw, Math.round(box.right)), bottom = Math.min(vh, Math.round(box.bottom));
				if (right > left && bottom > top) return { left, top, right, bottom, vw, vh };
			}

			// 桌面快捷方式/原生壳触发的 MOSS伴随：由侧栏插件按当前主会话直接开启实时操控（同源 Cookie）。
			globalThis.__DSHM_REALTIME_START__ = function () {
				try {
					const sid = realtimeSessionId();
					void fetch('/dshm-floating/api/realtime', {
						method: 'POST', cache: 'no-store', mode: 'same-origin',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ enabled: true, sessionId: sid }),
					}).catch(() => {});
					return 'ok';
				} catch (_) {
					return 'error';
				}
			};

			function RealtimeFooter({ wide }) {
				const [enabled, setEnabled] = React.useState(null);
				const [busy, setBusy] = React.useState(false);
				const [error, setError] = React.useState('');
				const pending = React.useRef(null);
				const button = React.useRef(null);
				const reported = React.useRef('');
				const request = async (next, layoutOnly = false) => {
					const writing = typeof next === 'boolean';
					if (pending.current) {
						if (!writing || pending.current.writing) return;
						pending.current.controller.abort();
					}
					const exitRect = (writing ? next : enabled) ? realtimeExitRect(button.current) : undefined;
					const moved = exitRect && JSON.stringify(exitRect) !== reported.current;
					if (layoutOnly && !moved) return;
					const controller = new AbortController();
					pending.current = { writing, controller };
					if (writing) setBusy(true);
					if (next === false) blockRealtimeMic(true);
					const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
					try {
						if (next && !exitRect) throw new Error('请先显示侧栏中的MOSS伴随按钮，再重试');
						const data = writing
							? (next ? { enabled: true, sessionId: realtimeSessionId(), exitRect } : { enabled: false })
							: (moved ? { exitRect } : undefined);
						const response = await fetch('/dshm-floating/api/realtime', {
							method: data ? 'POST' : 'GET', cache: 'no-store', mode: 'same-origin',
							headers: data ? { 'Content-Type': 'application/json' } : undefined,
							body: JSON.stringify(data),
							signal: controller.signal,
						});
						const result = response.status === 404 ? { available: false } : await response.json();
						if (pending.current?.controller !== controller) return;
						if (result.available === false) { setEnabled(null); setError(''); return; }
						if (!response.ok || !result.ok || result.available !== true || typeof result.enabled !== 'boolean') {
							throw new Error(result.error || result.message || '无法确认MOSS伴随状态，请重试');
						}
						if (!result.enabled) reported.current = '';
						else if (data?.exitRect) reported.current = JSON.stringify(data.exitRect);
						if (next === true && result.enabled) blockRealtimeMic(false);
						setEnabled(result.enabled);
						setError('');
					} catch (err) {
						if (pending.current?.controller === controller) {
							setError(controller.signal.aborted ? '请求超时，请重新确认MOSS伴随状态' : String(err.message || err));
						}
					} finally {
						clearTimeout(timer);
						if (pending.current?.controller === controller) {
							pending.current = null;
							if (writing) setBusy(false);
						}
					}
				};
				React.useEffect(() => {
					if (!['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) return;
					const refresh = () => { if (!document.hidden) void request(); };
					refresh();
					window.addEventListener('focus', refresh);
					document.addEventListener('visibilitychange', refresh);
					return () => {
						window.removeEventListener('focus', refresh);
						document.removeEventListener('visibilitychange', refresh);
						pending.current?.controller.abort();
						pending.current = null;
					};
				}, []);
				// 置顶窗的退出按钮不抢焦点，不能只依赖 focus 刷新开启状态。
				React.useEffect(() => {
					if (!enabled) return;
					// 收展动画和窗口调整结束后合并上报；仅位置变化则由原有轮询兜底。
					let delay;
					const resize = () => {
						clearTimeout(delay);
						delay = setTimeout(() => void request(undefined, true), 120);
					};
					const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
					if (button.current) observer?.observe(button.current);
					window.addEventListener('resize', resize);
					resize();
					const timer = setInterval(() => { if (!document.hidden) void request(); }, 1200);
					return () => {
						clearInterval(timer);
						clearTimeout(delay);
						window.removeEventListener('resize', resize);
						observer?.disconnect();
					};
				}, [enabled, wide]);
				if (enabled === null && !error) return null;
				const action = enabled ? '退出MOSS伴随' : '开启MOSS伴随';
				const label = error && !enabled ? '重试MOSS伴随' : action;
				const hint = enabled ? '退出MOSS伴随并停止收音' : '在当前聊天开启MOSS伴随，持续收音，每句话识别完成后自动发送';
				return jsx('button', {
					ref: button, type: 'button', className: 'dshm-realtime', disabled: busy,
					'data-rail': wide ? undefined : '', 'aria-pressed': enabled ?? undefined,
					'aria-label': label, title: error || hint, 'aria-description': error || hint,
					onClick: () => request(enabled === null ? undefined : !enabled),
				},
					jsx('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none',
						stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': true },
						jsx('path', { d: 'M2 10v4m5-9v14M12 2v20M17 7v10m5-8v6' })),
					wide && jsx('span', null, busy ? '切换中…' : error ? label : enabled ? '退出MOSS伴随' : 'MOSS伴随'),
					wide && jsx('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'currentColor',
						opacity: enabled ? 1 : 0.65, 'aria-hidden': true },
						enabled ? jsx('rect', { x: 3, y: 3, width: 10, height: 10, rx: 2 })
							: jsx('path', { d: 'M4 3a1 1 0 0 1 1.5-.86l8 5a1 1 0 0 1 0 1.72l-8 5A1 1 0 0 1 4 13Z' })));
			}

			// MOSS 伴随入口：左侧边栏底部直接拉起三端共用的 MOSS 胶囊/面板。
			function CompanionFooter({ wide }) {
				const open = () => {
					try {
						const bridge = globalThis.__DSHM_BRIDGES__;
						if (bridge && typeof bridge.openCompanion === 'function') bridge.openCompanion();
					} catch { /* 旧壳层无该桥时保持无操作 */ }
				};
				return jsx('button', {
					type: 'button', className: 'dshm-moss', 'data-rail': wide ? undefined : '',
					'aria-label': 'MOSS伴随', title: '打开 MOSS 伴随', onClick: open,
				},
					jsx('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none',
						stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
						jsx('path', { d: 'M2 10v4m5-9v14M12 2v20M17 7v10m5-8v6' })),
					wide && jsx('span', null, 'MOSS伴随'));
			}

			/**
			 * PC / 2in1 的「设备与连接 → 本机控制」：新原生 CUA。
			 *
			 * 电脑控制入口只在「设备与连接」保留这一处；「鸿蒙特性设置」不再重复放卡。
			 * 宿主接口：
			 *   GET  /dshm-computer-control/status
			 *   POST /dshm-computer-control/settings
			 * 两项系统权限都只能在系统设置里手动开启，所以这里把它们拆成两行，
			 * 点「去开启」只跳对应权限页（辅助操作 = openPermissionOnSetting，
			 * 截屏 = 应用信息页）。
			 */
			/**
			 * 「设备与连接 → 控制设备 → 耳机语音」（2026-12-23，三端）。
			 *
			 * 原生桥：`__DSHM_BRIDGES__.headsetVoiceState()` / `headsetVoiceToggle('1'|'0')`。
			 * 耳机语音控制器在 platform 共享层，实际听写/播放/后台任务都由原生完成；
			 * 这里只做开关与状态展示。桥不可用时退回宿主 /dshm-headset/status 只读展示。
			 */
			function HeadsetVoiceCard() {
				const [state, setState] = React.useState(null);
				const [busy, setBusy] = React.useState(false);
				const [note, setNote] = React.useState('');
				const readState = () => {
					try {
						const bridge = globalThis.__DSHM_BRIDGES__;
						if (bridge && typeof bridge.headsetVoiceState === 'function') {
							const raw = bridge.headsetVoiceState();
							const parsed = JSON.parse(String(raw || '{}'));
							if (parsed && typeof parsed === 'object') {
								setState(parsed);
								setNote('');
								return;
							}
						}
					} catch (_) { /* 桥不可用时尝试宿主状态 */ }
					fetch('/dshm-headset/status', { cache: 'no-store' }).then((response) => {
						return response.ok ? response.json() : null;
					}).then((result) => {
						if (result && result.ok === true) setState(result);
					}).catch(() => {});
				};
				React.useEffect(() => {
					let active = true;
					const tick = () => {
						if (active) readState();
					};
					tick();
					const timer = setInterval(tick, 1500);
					const wake = () => { if (typeof document === 'undefined' || !document.hidden) tick(); };
					if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);
					if (typeof window !== 'undefined') window.addEventListener('focus', wake);
					return () => {
						active = false;
						clearInterval(timer);
						if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
						if (typeof window !== 'undefined') window.removeEventListener('focus', wake);
					};
				}, []);
				const toggle = () => {
					if (busy) return;
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (!bridge || typeof bridge.headsetVoiceToggle !== 'function') {
						setNote('当前环境不支持耳机语音原生控制');
						return;
					}
					const enabled = !!(state && state.enabled === true);
					setBusy(true);
					setNote('');
					try {
						bridge.headsetVoiceToggle(enabled ? '0' : '1');
						setNote(enabled ? '正在关闭耳机语音…' : '正在开启耳机语音…');
						setTimeout(() => {
							setBusy(false);
							readState();
						}, 600);
					} catch (error) {
						setBusy(false);
						setNote('操作失败：' + String(error && error.message ? error.message : error));
					}
				};
				const enabled = !!(state && state.enabled === true);
				const phase = state && typeof state.phase === 'string' ? state.phase : 'disabled';
				const phaseLabels = {
					disabled: '已关闭',
					idle: '等待耳机键',
					listening: '正在听写',
					transcribing: '正在识别',
					thinking: '正在执行',
					speaking: '正在播报',
					error: '异常'
				};
				const sessionTitle = state && typeof state.sessionTitle === 'string' && state.sessionTitle.length > 0
					? state.sessionTitle
					: (state && typeof state.sessionId === 'string' && state.sessionId.length > 0 ? state.sessionId : '');
				const errorText = state && typeof state.error === 'string' && state.error.length > 0 ? state.error : '';
				const statusText = errorText.length > 0
					? errorText
					: ((phaseLabels[phase] || phase) + (sessionTitle.length > 0 ? ' · 当前会话：' + sessionTitle : ''));
				return HCard({
					title: '耳机语音',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'开启后按一下耳机键开始听写，再按一下结束录音；识别完成后直接发送到当前选中会话，模型完成后自动播报回复。听写和播报之外不占用麦克风。'),
						HRow({
							title: '启用耳机语音',
							desc: enabled ? '耳机键将由 DSHM 接管，直到关闭' : '关闭时耳机键保持系统/音乐 App 原有行为',
							trailing: HSwitch({ on: enabled, disabled: busy }),
							onClick: toggle
						}),
						jsx('p', {
							className: 'dshm-cardNote',
							style: { paddingBottom: 14 },
							role: 'status'
						}, note.length > 0 ? note : ('状态：' + statusText))
					]
				});
			}

			function CuaDeviceCard() {
				const [cua, setCua] = React.useState(null);
				const [busy, setBusy] = React.useState(false);
				const [note, setNote] = React.useState('');
				React.useEffect(() => {
					let active = true;
					const tick = async () => {
						try {
							const response = await fetch('/dshm-computer-control/status', { cache: 'no-store' });
							if (!response.ok) return;
							const result = await response.json();
							if (active && result && result.ok === true) setCua(result);
						} catch (_) { /* 宿主未就绪：保持上次展示 */ }
					};
					void tick();
					/* 宿主权限状态来自主进程探针，返回页面（窗口重新聚焦/可见）时立刻补一拍。 */
					const wake = () => { if (typeof document === 'undefined' || !document.hidden) void tick(); };
					const timer = setInterval(() => { void tick(); }, 2000);
					if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);
					if (typeof window !== 'undefined') window.addEventListener('focus', wake);
					return () => {
						active = false;
						clearInterval(timer);
						if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
						if (typeof window !== 'undefined') window.removeEventListener('focus', wake);
					};
				}, []);
				const post = async (body, fallbackNote) => {
					if (busy) return;
					setBusy(true);
					setNote('');
					try {
						const response = await fetch('/dshm-computer-control/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || typeof result !== 'object') {
							throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						}
						if (typeof result.supported === 'boolean') setCua(result);
						if (result.ok === false) setNote(String(result.message || result.error || '电脑控制设置未保存'));
						else setNote(String(result.message || fallbackNote || '电脑控制设置已保存'));
					} catch (error) {
						setNote('电脑控制设置失败：' + String(error && error.message ? error.message : error));
					} finally {
						setBusy(false);
					}
				};
				const granted = (kind) => !!(cua && cua.permissions && cua.permissions[kind] === true);
				const permissionRow = (kind, title, desc) => HRow({
					title,
					desc,
					trailing: jsx('span', {
						className: granted(kind) ? 'dshm-ok' : 'dshm-link',
						style: { fontSize: 13, lineHeight: '20px', whiteSpace: 'nowrap' },
					}, granted(kind) ? '已开启' : '去开启'),
					onClick: () => {
						if (granted(kind)) return;
						void post({ action: 'open-permission', permission: kind === 'controlDevice' ? 'control' : 'screen' },
							kind === 'controlDevice' ? '已打开「辅助操作」系统设置页' : '已打开「截屏」系统设置页');
					},
				});
				const enabled = !!(cua && cua.enabled === true);
				const supported = !!cua && cua.supported === true;
				return HCard({
					title: '本机电脑控制（CUA）',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							(supported
								? '由 AI 截屏观察并按坐标点击/输入；仅 2in1/PC 形态安装的 entry 包可用。默认关闭，两项系统权限缺一不可。'
								: '当前安装包或运行形态不支持本机电脑控制：仅 2in1/PC 形态安装的 entry 包可用，平板/手机安装包不注册 computer_* 工具。')
							+ (cua && cua.toolsRegistered === false && supported ? '（computer_* 工具未注册：请重启应用并新建会话）' : '')),
						...(supported ? [
							permissionRow('controlDevice', '辅助操作', '允许 AI 注入鼠标与键盘；需在系统设置手动开启'),
							permissionRow('screenCapture', '截屏', '允许 AI 读取当前屏幕画面；需在系统设置开启'),
						] : []),
						HRow({
							title: '启用电脑控制',
							desc: '打开后 Agent 才能调用 computer_* 工具操作本机',
							trailing: HSwitch({ on: enabled, disabled: busy || !supported }),
							disabled: busy || !supported,
							onClick: () => {
								// 缺权限时点开关直接跳到缺的那一项，而不是只回一条错误。
								const permissions = cua && cua.permissions ? cua.permissions : null;
								if (!enabled && permissions && (!permissions.controlDevice || !permissions.screenCapture)) {
									const kind = permissions.controlDevice ? 'screen' : 'control';
									void post({ action: 'open-permission', permission: kind },
										kind === 'control' ? '已打开「辅助操作」系统设置页' : '已打开「截屏」系统设置页');
									return;
								}
								void post({ enabled: !enabled });
							},
						}),
						note.length > 0 ? jsx('p', {
							className: 'dshm-cardNote', style: { paddingBottom: 14 }, role: 'status',
						}, note) : null,
					],
				});
			}

			/** 「设备与连接 → 浏览器（海泰直连）」：PC 直接经海泰浏览器内置 CDP（9222）驱动，无需扩展。 */
			function BrowserExtensionCard() {
				const [info, setInfo] = React.useState(null);
				const [busy, setBusy] = React.useState(false);
				const [note, setNote] = React.useState('');
				const readInfo = async () => {
					const response = await fetch('/dshm-browser/haitai', { cache: 'no-store' });
					let result = null;
					try { result = await response.json(); } catch (_) { result = null; }
					return { response, result };
				};
				React.useEffect(() => {
					let active = true;
					const tick = async () => {
						try {
							const r = await readInfo();
							if (active && r.response.ok && r.result && r.result.ok === true) setInfo(r.result);
						} catch (_) { /* 宿主未就绪：保持上次展示 */ }
					};
					void tick();
					const timer = setInterval(() => { void tick(); }, 4000);
					return () => { active = false; clearInterval(timer); };
				}, []);
				const waitConnected = async (budgetMs) => {
					const deadline = Date.now() + budgetMs;
					while (Date.now() < deadline) {
						await new Promise((resolve) => setTimeout(resolve, 500));
						const r = await readInfo();
						if (r.response.ok && r.result && r.result.ok === true
							&& r.result.cdp && r.result.cdp.available === true) {
							setInfo(r.result);
							return r.result;
						}
					}
					return null;
				};
				const test = async () => {
					if (busy) return;
					setBusy(true);
					setNote('');
					try {
						const r = await readInfo();
						if (!r.response.ok || !r.result || r.result.ok !== true) {
							throw new Error(String((r.result && r.result.error) || ('HTTP ' + r.response.status)));
						}
						setInfo(r.result);
						let cdp = r.result.cdp && typeof r.result.cdp === 'object' ? r.result.cdp : null;
						if (!(cdp && cdp.available === true)) {
							setNote('未检测到海泰浏览器，正在冷启动…');
							const launchResponse = await fetch('/dshm-browser/launch', { method: 'POST', cache: 'no-store' });
							let launchResult = null;
							try { launchResult = await launchResponse.json(); } catch (_) { launchResult = null; }
							if (!launchResponse.ok || !launchResult || launchResult.ok !== true) {
								throw new Error(String((launchResult && launchResult.error) || ('HTTP ' + launchResponse.status)));
							}
							if (launchResult.alreadyConnected !== true) {
								setNote('已请求启动海泰浏览器，等待调试端口就绪…');
								const connected = await waitConnected(20000);
								if (!connected) {
									const latest = await readInfo();
									const latestCdp = latest.result && latest.result.cdp && typeof latest.result.cdp === 'object'
										? latest.result.cdp : null;
									const why = latestCdp && latestCdp.error ? ('（' + String(latestCdp.error) + '）') : '';
									setNote('已请求启动海泰浏览器，但 20 秒内未检测到 CDP' + why + '；请确认海泰浏览器已打开后重试。');
									return;
								}
								cdp = connected.cdp && typeof connected.cdp === 'object' ? connected.cdp : cdp;
							}
						}
						const current = cdp || {};
						if (current.available === true) {
							setNote('连接正常：已连接海泰浏览器（' + String(current.browser || 'Chromium')
								+ (current.haitaiVersion ? '，海泰 ' + String(current.haitaiVersion) : '')
								+ '，' + String(current.pageCount || 0) + ' 个标签页）');
						} else {
							const why = current.error ? ('（' + String(current.error) + '）') : '';
							setNote('未检测到海泰浏览器 CDP' + why + '，请稍后重试。');
						}
					} catch (error) {
						setNote('连接测试失败：' + String(error && error.message ? error.message : error));
					} finally {
						setBusy(false);
					}
				};
				const supported = !!(info && info.supported === true);
				const cdp = info && info.cdp && typeof info.cdp === 'object' ? info.cdp : null;
				const cdpReady = !!(cdp && cdp.available === true);
				const browser = cdp && typeof cdp.browser === 'string' ? cdp.browser : '';
				const haitaiVersion = cdp && typeof cdp.haitaiVersion === 'string' ? cdp.haitaiVersion : '';
				return HCard({
					title: '浏览器（海泰直连）',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'PC 端浏览器自动化由海泰浏览器内置调试接口（CDP 127.0.0.1:9222）直接驱动，已对齐 HT Web Agent 的动作集（前进/后退/刷新、查找、悬停、滚动、按键、下拉选择、文本选择、HTML、等待、文件上传、JS 对话框、多标签与整页截图），不需要再安装或加载扩展；移动端仍使用应用内浏览器。'),
						...(supported ? [
							HRow({
								title: '海泰浏览器',
								desc: cdpReady
									? ('已连接：' + browser + (haitaiVersion ? '（海泰 ' + haitaiVersion + '）' : '') + '，当前 ' + String(cdp.pageCount || 0) + ' 个标签页。')
									: ('未检测到：' + String((cdp && cdp.error) || '点击「启动并连接」可自动拉起海泰浏览器') + '。'),
								trailing: jsx('span', {
									className: cdpReady ? 'dshm-ok' : 'dshm-link',
									style: { fontSize: 13, lineHeight: '20px', whiteSpace: 'nowrap' },
								}, cdpReady ? '已连接' : '未连接'),
							}),
							HRow({
								title: cdpReady ? '连接测试' : '启动并连接',
								desc: cdpReady
									? '检查海泰浏览器 CDP 是否可用；Agent 的 browser_* 工具会直接在这里操作浏览器。'
									: '海泰浏览器未打开时会主动冷启动它，并等待调试端口 127.0.0.1:9222 就绪。',
								trailing: HButton({
									variant: 'secondary', small: true, disabled: busy, ariaLabel: cdpReady ? '连接测试' : '启动并连接',
									onClick: () => { void test(); },
								}, busy ? '处理中…' : (cdpReady ? '连接测试' : '启动并连接')),
								onClick: () => { void test(); },
								disabled: busy,
							}),
							note.length > 0 ? jsx('p', {
								className: 'dshm-cardNote', style: { paddingBottom: 14 }, role: 'status',
							}, note) : null,
						] : [
							jsx('p', { className: 'dshm-cardNote', style: { paddingBottom: 14 } },
								'当前形态不提供 PC 浏览器直连：仅 PC / 2in1 形态连接海泰浏览器；移动端使用应用内浏览器。'),
						]),
					],
				});
			}

			function panelActiveHostId() {
				try {
					const id = globalThis.sessionStorage && globalThis.sessionStorage.getItem('dshm.activeHostId');
					return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : '';
				} catch (_) { return ''; }
			}
			function panelWriteActiveHost(id, name) {
				try {
					if (!globalThis.sessionStorage) return;
					if (typeof id === 'string' && id.length > 0) {
						globalThis.sessionStorage.setItem('dshm.activeHostId', id);
						globalThis.sessionStorage.setItem('dshm.activeHostName', String(name || '').slice(0, 80));
					} else {
						globalThis.sessionStorage.removeItem('dshm.activeHostId');
						globalThis.sessionStorage.removeItem('dshm.activeHostName');
					}
				} catch (_) { /* 忽略 */ }
			}
			function ControlPanel() {
				const [file, setFile] = React.useState(officeFile);
				const [fileMessage, setFileMessage] = React.useState('');
				const [officeJob, setOfficeJob] = React.useState(null);
				const [officeText, setOfficeText] = React.useState('');
				const [officeBusy, setOfficeBusy] = React.useState(false);
				const [officeConsentFile, setOfficeConsentFile] = React.useState(null);
				const officeBusyRef = React.useRef(false);
				const officeRevision = React.useRef(0);
				const [phase, setPhase] = React.useState('checking');
				React.useEffect(() => {
					updateOffice = setFile;
					setFile(officeFile);
					return () => { if (updateOffice === setFile) updateOffice = undefined; };
				}, []);
				React.useEffect(() => { setFileMessage(''); }, [file]);
				const officeAction = async (action, path) => {
					if (action !== 'status' && officeBusyRef.current) return;
					if (action !== 'status') {
						officeBusyRef.current = true;
						officeRevision.current += 1;
						setOfficeBusy(true);
					}
					const revision = officeRevision.current;
					try {
						const body = { action };
						if (action === 'start') body.path = path;
						const response = await fetch('/dshm-remote/api/office', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || !result.ok) {
							if (action !== 'status' || revision === officeRevision.current) {
								setOfficeText(String((result && result.error) || ('HTTP ' + response.status)));
							}
							return;
						}
						if (action === 'status' && revision !== officeRevision.current) return;
						setOfficeJob(result.job || null);
						setOfficeText('');
					} catch (error) {
						if (action !== 'status' || revision === officeRevision.current) {
							setOfficeText(String(error && error.message ? error.message : error));
						}
					} finally {
						if (action !== 'status') { officeRevision.current += 1; officeBusyRef.current = false; setOfficeBusy(false); }
					}
				};
				React.useEffect(() => {
					if (!mobile(readForm())) return;
					let active = true;
					let timer = 0;
					const refreshOffice = async () => {
						await officeAction('status');
						if (active) timer = setTimeout(refreshOffice, 3000);
					};
					void refreshOffice();
					return () => { active = false; clearTimeout(timer); };
				}, []);
				const readPref = (key, fallback) => { try { const v = globalThis.localStorage && globalThis.localStorage.getItem(key); return typeof v === 'string' && v.length > 0 ? v : fallback; } catch (_) { return fallback; } };
				const writePref = (key, value) => { try { if (globalThis.localStorage) globalThis.localStorage.setItem(key, String(value)); } catch (_) {} };
				const [consent, setConsent] = React.useState(false);
				const [portText, setPortText] = React.useState('');
				const [authText, setAuthText] = React.useState('');
				const [authBusy, setAuthBusy] = React.useState(false);
				const [remoteUri, setRemoteUri] = React.useState('');
				const [remoteToken, setRemoteToken] = React.useState('');
				const [remoteBusy, setRemoteBusy] = React.useState(false);
				const [remoteText, setRemoteText] = React.useState('');
				const [remoteUrl, setRemoteUrl] = React.useState('');
				const [scanning, setScanning] = React.useState(false);
				const [includeToken, setIncludeToken] = React.useState(() => readPref('dshm-device-include-token', '0') === '1');
				const [publicMode, setPublicMode] = React.useState(() => readPref('dshm-device-public-mode', '0') === '1');
				const [publicHost, setPublicHost] = React.useState(() => readPref('dshm-device-public-host', ''));
				const [publicPort, setPublicPort] = React.useState('8798');
				const [certPath, setCertPath] = React.useState(() => readPref('dshm-device-cert', ''));
				const [keyPath, setKeyPath] = React.useState(() => readPref('dshm-device-key', ''));
				const hostRevision = React.useRef(0);
				const hostChanging = React.useRef(false);
				const [hostInfo, setHostInfo] = React.useState(null);
				const [hostBusy, setHostBusy] = React.useState(false);
				const [hostText, setHostText] = React.useState('');
				const [autoReconnect, setAutoReconnect] = React.useState(false);
				const [history, setHistory] = React.useState([]);
				const [activePlan, setActivePlan] = React.useState(() => readPref('dshm-device-plan', 'native') === 'oss' ? 'oss' : 'native');
				const [ossConsent, setOssConsent] = React.useState(false);
				const [ossModalOpen, setOssModalOpen] = React.useState(false);
				const [ossBusy, setOssBusy] = React.useState(false);
				const [ossText, setOssText] = React.useState('');
				const [ossQrText, setOssQrText] = React.useState('');
				const [ossVerificationCode, setOssVerificationCode] = React.useState('');
				const [ossState, setOssState] = React.useState('idle');
				const [ossStack, setOssStack] = React.useState(null);
				const [ossClientReady, setOssClientReady] = React.useState(false);
				const [ossHostBound, setOssHostBound] = React.useState(false);
				const [ossHostOnline, setOssHostOnline] = React.useState(null);
				const editedPort = React.useRef(false);
				const editedPublicPort = React.useRef(false);
				const draft = React.useRef({});
				const [authenticated, setAuthenticated] = React.useState(false);
				const refreshTimer = React.useRef(0);
				React.useEffect(() => { writePref('dshm-device-plan', activePlan); }, [activePlan]);
				React.useEffect(() => { writePref('dshm-device-public-mode', publicMode ? '1' : '0'); }, [publicMode]);
				React.useEffect(() => { writePref('dshm-device-public-host', publicHost); }, [publicHost]);
				React.useEffect(() => { writePref('dshm-device-cert', certPath); }, [certPath]);
				React.useEffect(() => { writePref('dshm-device-key', keyPath); }, [keyPath]);
				React.useEffect(() => { writePref('dshm-device-include-token', includeToken ? '1' : '0'); }, [includeToken]);
				const writeSettings = async (settings) => {
					/* PC 的 HDC 本机通道已停用：不再向 /dshm-device-control/state 写设置。 */
					if (readForm() === 'desktop') return;
					try {
						const response = await fetch('/dshm-device-control/state', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings)
						});
						const result = await response.json();
						if (!response.ok || !result.ok) throw new Error();
						setAutoReconnect(result.autoReconnect === true);
					} catch { setAuthText('连接设置保存失败，请重试。'); }
				};
				const saveLocalSettings = (settings) => {
					settingsWrite = settingsWrite.then(() => writeSettings(settings));
					return settingsWrite;
				};
				const flushDraft = () => {
					const settings = draft.current;
					draft.current = {};
					if (Object.keys(settings).length) void saveLocalSettings(settings);
				};
				const closePanel = () => { selectOffice(null); flushDraft(); returnToConversation(); };

				const authorizePort = async (portValue) => {
					if (!validPort(portValue)) {
						setAuthText('未找到可授权的本机端点，请重试。');
						return;
					}
					setAuthBusy(true);
					setAuthText('正在请求系统授权认证…');
					try {
						const response = await fetch('/dshm-device-control/auth', {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ port: portValue })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result && result.ok) {
							setAuthenticated(true);
							setAuthText('HDC 授权认证成功（已授权）。');
						} else {
							setAuthText('认证失败：' + String((result && result.error) || ('HTTP ' + response.status)));
						}
					} catch (error) {
						setAuthText('认证请求失败：' + String(error && error.message ? error.message : error));
					} finally {
						setAuthBusy(false);
					}
				};

				/*
				 * 授权顺序：先「授权连接」完成系统无线调试授权，再打开「授权操作」允许 AI 操作。
				 * 端口由用户填写（已授权过的端口会回显）；不再自动发现端口。
				 */
				const authorize = () => {
					if (authBusy) return;
					if (authenticated) { setAuthText('已授权，无需重复操作。'); return; }
					const manual = Number(portText);
					if (/^[0-9]{1,5}$/.test(portText) && validPort(manual)) { void authorizePort(manual); return; }
					setAuthText('请先填写无线调试端口。');
				};

				const needsToken = (uri) => {
					try {
						const link = new URL(uri);
						return link.protocol === 'dshkit:' && link.hostname === 'pair' && !link.searchParams.get('dshToken');
					} catch { return false; }
				};
				const connectRemote = async (uri, token = '') => {
					const value = String(uri || '').trim();
					if (value.length === 0) { setRemoteText('请扫码或粘贴配对 URI'); return; }
					if (needsToken(value) && !token.trim()) { setRemoteText('此配对码不含 DSH 启动令牌，请补录后再连接。'); return; }
					setRemoteBusy(true);
					setRemoteText('正在连接…');
					try {
						const response = await fetch('/dshm-remote/api/connect', {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ uri: value, token: token.trim() })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result && result.ok && typeof result.url === 'string') {
							setRemoteUrl(result.url);
							setRemoteToken('');
							setRemoteUri('');
							setRemoteText('已配对，正在加载远程工作区…');
						} else {
							setRemoteText('连接失败：' + String((result && result.error) || ('HTTP ' + response.status)));
						}
					} catch (error) {
						setRemoteText('连接请求失败：' + String(error && error.message ? error.message : error));
					} finally { setRemoteBusy(false); }
				};
				const ossScanPending = React.useRef(false);
				const scanningTimer = React.useRef(0);
				/* 扫码兜底：部分设备扫码界面打不开（如 2in1 无扫码 syscap 时桥挂起），
				   25s 未回结果就复位并提示粘贴，避免永远停在「正在扫码…」。 */
				const scanGuard = (onTimeout) => {
					if (scanningTimer.current !== 0) clearTimeout(scanningTimer.current);
					scanningTimer.current = setTimeout(() => {
						scanningTimer.current = 0;
						onTimeout();
					}, 25000);
				};
				const clearScanGuard = () => {
					if (scanningTimer.current !== 0) { clearTimeout(scanningTimer.current); scanningTimer.current = 0; }
				};
				const scanRemote = () => {
					if (scanning || remoteBusy) return;
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.deviceControlScanQr !== 'function') {
						setRemoteText('当前设备不支持扫码，请粘贴配对 URL');
						return;
					}
					setScanning(true);
					setRemoteText('正在打开扫码…');
					scanGuard(() => { setScanning(false); setRemoteText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对 URL。'); });
					try {
						const accepted = bridge.deviceControlScanQr();
						if (accepted !== 'ok') { clearScanGuard(); setScanning(false); setRemoteText('扫码未启动，可粘贴配对 URL'); }
					} catch (error) {
						clearScanGuard();
						setScanning(false);
						setRemoteText('扫码失败：' + String(error && error.message ? error.message : error) + '；可粘贴配对 URL');
					}
				};
				const disconnectRemote = async () => {
					try {
						const response = await fetch('/dshm-remote/api/disconnect', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
						});
						if (!response.ok) throw new Error('disconnect');
				} catch { setRemoteText('未能断开，请重试。'); return; }
				setPhase('disconnected');
				setRemoteUrl('');
				setRemoteUri('');
				setRemoteToken('');
				setRemoteText('已断开');
				};
				const hostAction = async (action, body) => {
					if (hostChanging.current) return null;
					hostChanging.current = true;
					hostRevision.current += 1;
					setHostBusy(true);
					try {
						const response = await fetch('/dshm-remote/api/host/' + action, {
							method: 'POST', headers: { 'content-type': 'application/json' },
							body: JSON.stringify(body || {})
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (response.ok && result) {
							if (result.running === false) setHostInfo(null);
							else setHostInfo(result);
						} else {
							setHostText('操作失败：' + String((result && result.error) || ('HTTP ' + response.status)));
							return null;
						}
						return result;
					} catch (error) {
						setHostText('请求失败：' + String(error && error.message ? error.message : error));
						return null;
					} finally { hostChanging.current = false; setHostBusy(false); }
				};
				const startHost = async () => {
					setHostText('正在启动…');
					const hasPublicInput = [publicHost, certPath, keyPath].some((value) => value.trim()) || publicPort !== '8798';
					const publicConfig = publicMode && hasPublicInput
						? { advertiseHost: publicHost, port: Number(publicPort), cert: certPath, certKey: keyPath }
						: undefined;
					const result = await hostAction('start', { includeToken, mode: publicMode ? 'public' : 'lan', publicConfig });
					if (result) setHostText('配对码已生成，5 分钟内有效。');
				};
				const refreshHost = async () => {
					setHostText('正在刷新配对码…');
					const result = await hostAction('pair', { includeToken });
					if (result) setHostText('配对码已刷新，5 分钟内有效。');
				};
				const stopHost = async () => {
					const result = await hostAction('stop');
					if (result) setHostText('已停止被连接。');
				};
				const revokeHost = async (deviceId) => {
					const result = await hostAction('revoke', { deviceId });
					if (result) setHostText('已撤销该设备，需重新配对。');
				};
				const copyText = async (text) => {
					if (typeof text !== 'string' || text.length === 0) return false;
					try {
						if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
							await navigator.clipboard.writeText(text);
							return true;
						}
					} catch (_) { /* 回退到 execCommand */ }
					try {
						const area = document.createElement('textarea');
						area.value = text;
						area.setAttribute('readonly', '');
						area.style.position = 'fixed';
						area.style.opacity = '0';
						document.body.appendChild(area);
						area.select();
						const ok = document.execCommand('copy');
						document.body.removeChild(area);
						return ok;
					} catch (_) { return false; }
				};
				const copyHostUri = async () => {
					if (!hostInfo || typeof hostInfo.uri !== 'string' || hostInfo.uri.length === 0) return;
					const ok = await copyText(hostInfo.uri);
					setHostText(ok ? '链接已复制。' : '复制失败，请长按链接手动选择。');
				};
				/* ── 开源方案（自研配对链路，免登录）────────────────────────── */
				const ossPost = async (pathName, body) => {
					const response = await fetch(pathName, {
						method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {})
					});
					const result = await response.json();
					if (!response.ok || !result.ok) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
					return result;
				};
				/* 远程端扫码：使用原生扫码桥 → 服务器 device-pairing 协议（与官方同一协议），
				 * 完成后把客户端凭据同步给官方 Remote 插件（bridge），再由官方 UI 连接对方。 */
				const ossPair = async (qrText) => {
					if (ossBusy) return;
					setOssBusy(true);
					setOssText('正在配对…');
					try {
						const result = await ossPost('/dshm-oss/api/pair', { qrText });
						setOssVerificationCode(String(result.verificationCode || ''));
						setOssState('claimed');
						setOssText('已读取配对码。请把 8 位验证码告诉对方，并在其设备上确认绑定。');
					} catch (error) { setOssText('配对失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				const ossScan = () => {
					if (scanning || ossBusy) return;
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.deviceControlScanQr !== 'function') {
						setOssText('当前设备不支持扫码，请粘贴配对二维码内容。');
						return;
					}
					setScanning(true);
					ossScanPending.current = true;
					setOssText('正在打开扫码…');
					scanGuard(() => { ossScanPending.current = false; setScanning(false); setOssText('扫码界面未打开（该设备可能不支持扫码），请粘贴配对链接。'); });
					try {
						const accepted = bridge.deviceControlScanQr();
						if (accepted !== 'ok') { ossScanPending.current = false; clearScanGuard(); setScanning(false); setOssText('扫码未启动，可粘贴配对码。'); }
					} catch (error) {
						ossScanPending.current = false;
						clearScanGuard();
						setScanning(false);
						setOssText('扫码失败：' + String(error && error.message ? error.message : error) + '；可粘贴配对码。');
					}
				};
				React.useEffect(() => {
					if (!ossConsent || ossState !== 'claimed') return undefined;
					let active = true;
					const timer = setInterval(async () => {
						try {
							const response = await fetch('/dshm-oss/api/pair/status', { cache: 'no-store' });
							const result = response.ok ? await response.json() : null;
							if (!active || !result || !result.ok) return;
							if (result.state === 'completed') {
								setOssState('completed');
								setOssText('配对完成。请打开官方「Remote」界面连接对方设备。');
							} else if (['failed', 'expired', 'cancelled'].includes(result.state)) {
								setOssState(String(result.state));
								setOssText('配对结束：' + String(result.state) + (result.failureReason ? '（' + result.failureReason + '）' : '') + '，可重新扫码。');
							}
						} catch (_) { /* 忽略 */ }
					}, 2500);
					return () => { active = false; clearInterval(timer); };
				}, [ossConsent, ossState]);
				/* 状态轮询：consent 开启即每 8s 拉 /dshm-oss/api/host/state（插件存储诊断随响应体落 hilog）。 */
				React.useEffect(() => {
					if (!ossConsent) return undefined;
					let active = true;
					let timer = 0;
					const load = async () => {
						try { await fetch("/dshm-oss/api/host/state", { cache: "no-store" }); } catch (_) { /* 忽略 */ }
						if (active) timer = setTimeout(load, 8000);
					};
					void load();
					return () => { active = false; clearTimeout(timer); };
				}, [ossConsent]);
				React.useEffect(() => {
					/* 风险同意：本地持久化（撤回即清除），未同意时开源档只显示风险入口。 */
					try { setOssConsent(globalThis.localStorage && globalThis.localStorage.getItem('dshm-oss-consent') === '1'); } catch (_) {}
				}, []);
				React.useEffect(() => {
					let active = true;
					const refreshDevice = async () => {
						/* PC 已改用 CUA，不再轮询 HDC 本机调试状态。 */
						if (readForm() === 'desktop') return;
						try {
							await settingsWrite;
							if (!active) return;
							const response = await fetch('/dshm-device-control/state', { cache: 'no-store' });
							const result = response.ok ? await response.json() : null;
							if (active && result && result.ok) {
								if (!editedPort.current) {
									const port = result.draftPort ?? result.port;
									setPortText(validPort(port) ? String(port) : '');
								}
								if (!editedPublicPort.current && validPort(result.publicPort)) setPublicPort(String(result.publicPort));
								setAutoReconnect(result.autoReconnect === true);
								setAuthenticated(result.authenticated === true);
							}
						} catch (_) {}
						if (active) refreshTimer.current = setTimeout(refreshDevice, 2000);
					};
					void refreshDevice();
					void fetch('/dshm-remote/api/status', { cache: 'no-store' }).then((response) => response.ok ? response.json() : null).then((result) => {
						if (!active) return;
						setPhase(result?.phase);
						if (!result) return;
						if (Array.isArray(result.history)) setHistory(result.history);
						if (result.phase !== 'loading' && result.phase !== 'ready') return;
						return fetch('/dshm-remote/api/resume', { method: 'POST' }).then((response) => response.ok ? response.json() : null).then((resume) => {
							if (active && resume?.ok && typeof resume.url === 'string') setRemoteUrl(resume.url);
						});
					}).catch(() => { if (active) setPhase('unknown'); });
					return () => { active = false; clearTimeout(refreshTimer.current); flushDraft(); };
				}, []);
				React.useEffect(() => {
					const receive = (text) => {
						setScanning(false);
						clearScanGuard();
						if (typeof text !== 'string' || text.length === 0) {
							if (ossScanPending.current) { ossScanPending.current = false; setOssText('扫码已取消。'); }
							else setRemoteText('扫码已取消，可重试或粘贴配对 URL');
							return;
						}
						/* 开源档扫码：结果交给配对流程（原生档继续走 connectRemote）。 */
						if (ossScanPending.current) {
							ossScanPending.current = false;
							setScanning(false);
							clearScanGuard();
							void ossPair(text);
							return;
						}
						setRemoteUri(text);
						setRemoteToken('');
						connectRemote(text);
					};
					globalThis.__DSHM_SCAN_QR__ = receive;
					return () => { if (globalThis.__DSHM_SCAN_QR__ === receive) delete globalThis.__DSHM_SCAN_QR__; };
				}, []);
				React.useEffect(() => {
					let active = true;
					let timer;
					const refresh = async () => {
						const revision = hostRevision.current;
						try {
							if (hostChanging.current) return;
							const response = await fetch('/dshm-remote/api/host/state', { cache: 'no-store' });
							if (!response.ok) return;
							const result = await response.json();
							if (active && revision === hostRevision.current) setHostInfo(result.running ? result : null);
						} catch {} finally {
							if (active) timer = setTimeout(refresh, 2500);
						}
					};
					void refresh();
					return () => { active = false; clearTimeout(timer); };
				}, []);
				React.useEffect(() => {
					if (!remoteUrl) return;
					let active = true;
					let timer;
					const deadline = Date.now() + 30000;
					const refresh = async () => {
						let phase = '';
						try {
							const response = await fetch('/dshm-remote/api/status', { cache: 'no-store' });
							if (response.ok) {
								const result = await response.json();
								phase = result.phase;
								if (active && Array.isArray(result.history)) setHistory(result.history);
							}
						} catch {}
						if (!active) return;
						setPhase(phase);
						if (phase === 'ready') {
							setRemoteText('工作区通道已建立，请在下方操作。');
							if (file) timer = setTimeout(refresh, 5000);
							return;
						}
						if (phase === 'failed' || phase === 'disconnected' || Date.now() >= deadline) {
							setRemoteText('远程工作区未就绪。请断开后，使用对方新生成的配对码重试。');
							return;
						}
						timer = setTimeout(refresh, 1000);
					};
					void refresh();
					return () => { active = false; clearTimeout(timer); };
				}, [remoteUrl, file]);
				/* ── 设备与连接分区：控制设备 / 远程主机 ───────────────────── */
				const [deviceSection, setDeviceSection] = React.useState(readPref('dshm-device-section', 'control') === 'remote' ? 'remote' : 'control');
				const [hostList, setHostList] = React.useState([]);
				const [hostListLoaded, setHostListLoaded] = React.useState(false);
				const [hostListNote, setHostListNote] = React.useState('');
				const [hostListBusy, setHostListBusy] = React.useState('');
				const [hostEditingId, setHostEditingId] = React.useState('');
				const [hostNameDraft, setHostNameDraft] = React.useState('');
				const [hostRemovingId, setHostRemovingId] = React.useState('');
				const [addHostOpen, setAddHostOpen] = React.useState(false);
				React.useEffect(() => {
					writePref('dshm-device-section', deviceSection);
				}, [deviceSection]);
				const refreshHostList = async () => {
					try {
						const response = await fetch('/dshm-hosts/api/list', { cache: 'no-store' });
						if (!response.ok) return;
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (result && result.ok === true && Array.isArray(result.hosts)) {
							setHostList(result.hosts);
							setHostListLoaded(true);
						}
					} catch (_) { /* 忽略 */ }
				};
				React.useEffect(() => {
					let active = true;
					const load = async () => {
						try {
							const response = await fetch('/dshm-hosts/api/list', { cache: 'no-store' });
							if (!response.ok) return;
							let result = null;
							try { result = await response.json(); } catch (_) { result = null; }
							if (active && result && result.ok === true && Array.isArray(result.hosts)) {
								setHostList(result.hosts);
								setHostListLoaded(true);
							}
						} catch (_) { /* 忽略 */ }
					};
					void load();
					let timer = 0;
					if (typeof setInterval === 'function') timer = setInterval(() => { void load(); }, 5000);
					return () => { active = false; if (timer && typeof clearInterval === 'function') clearInterval(timer); };
				}, []);
				React.useEffect(() => {
					const onSection = (event) => {
						const next = event && event.detail === 'remote' ? 'remote' : event && event.detail === 'control' ? 'control' : '';
						if (next.length > 0) setDeviceSection(next);
					};
					if (typeof globalThis.addEventListener !== 'function') return undefined;
					globalThis.addEventListener('dshm-device-section', onSection);
					return () => {
						if (typeof globalThis.removeEventListener === 'function') {
							globalThis.removeEventListener('dshm-device-section', onSection);
						}
					};
				}, []);
				const hostApiPost = async (action, body) => {
					const response = await fetch('/dshm-hosts/api/' + action, {
						method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
					});
					let result = null;
					try { result = await response.json(); } catch (_) { result = null; }
					if (!response.ok || !result) throw new Error('HTTP ' + response.status);
					if (result.ok !== true) throw new Error(String(result.error || '操作失败'));
					return result;
				};
				const applyHostListResult = (result) => {
					if (result && Array.isArray(result.hosts)) {
						setHostList(result.hosts);
						setHostListLoaded(true);
					}
				};
				const switchHostFromPanel = async (host) => {
					if (hostListBusy) return;
					setHostListBusy(host ? host.id : '__local__');
					setHostListNote('');
					try {
						if (host) {
							const result = await hostApiPost('connect', { hostId: host.id });
							if (result.host && result.host.status === 'reauth') throw new Error('该主机需要重新配对');
							panelWriteActiveHost(host.id, host.name);
						} else {
							panelWriteActiveHost('', '');
						}
						try { globalThis.location && typeof globalThis.location.reload === 'function' && globalThis.location.reload(); } catch (_) { /* 忽略 */ }
					} catch (error) {
						setHostListNote('切换失败：' + String(error && error.message ? error.message : error));
					} finally {
						setHostListBusy('');
					}
				};
				const beginHostRename = (host) => {
					setHostEditingId(host.id);
					setHostNameDraft(String(host.name || ''));
					setHostRemovingId('');
					setHostListNote('');
				};
				const saveHostRename = async (host) => {
					const name = String(hostNameDraft || '').trim();
					if (name.length === 0) { setHostListNote('主机名称不能为空'); return; }
					setHostListBusy('rename:' + host.id);
					setHostListNote('');
					try {
						const result = await hostApiPost('rename', { hostId: host.id, name });
						applyHostListResult(result);
						if (panelActiveHostId() === host.id) {
							panelWriteActiveHost(host.id, result.host && result.host.name ? result.host.name : name);
						}
						setHostEditingId('');
						setHostNameDraft('');
					} catch (error) {
						setHostListNote('重命名失败：' + String(error && error.message ? error.message : error));
					} finally {
						setHostListBusy('');
					}
				};
				const removeHostFromPanel = async (host) => {
					setHostListBusy('remove:' + host.id);
					setHostListNote('');
					try {
						const result = await hostApiPost('remove', { hostId: host.id });
						applyHostListResult(result);
						setHostRemovingId('');
						if (panelActiveHostId() === host.id) {
							panelWriteActiveHost('', '');
							try { globalThis.location && typeof globalThis.location.reload === 'function' && globalThis.location.reload(); } catch (_) { /* 忽略 */ }
						}
					} catch (error) {
						setHostListNote('移除失败：' + String(error && error.message ? error.message : error));
					} finally {
						setHostListBusy('');
					}
				};
				const toggleConsent = () => { setConsent(!consent); setAuthText(''); };
				/*
				 * 顺序语义：先「授权连接」完成系统无线调试授权，再打开「授权操作」允许 AI 操作本机。
				 * 端口由用户填写（已授权的端口会回显），不再提供自动发现端口。
				 */
				const form = readForm();
				/*
				 * 2026-12-16：PC 的本机控制改用新原生 CUA（computer_*），
				 * HDC「本机调试/授权操作」只在手机/折叠屏/平板保留。
				 * desktop 用 CuaDeviceCard，不再渲染 localSection。
				 */
				const desktopForm = form === 'desktop';
				const localSupported = mobile(form) || form === 'tablet';
				const canScan = mobile(form) || form === 'tablet';
				const consentEnabled = authenticated;
				const consentActive = authenticated && consent;
				const statusTitle = authenticated ? '已连接' : (authBusy ? '正在授权…' : '未连接');
				const statusSub = authenticated
					? (consentActive ? '调试已授权，AI 操作已开启' : '调试已授权，可开启「授权操作」')
					: '填写无线调试端口后点「授权连接」';
				const statusRow = jsx('div', { className: 'dshm-statusRow' },
					jsx('span', { className: 'dshm-dot' + (authenticated ? ' dshm-dotOn' : '') }),
					jsx('div', { className: 'dshm-rowMain' },
						jsx('div', { className: 'dshm-rowTitle' }, statusTitle),
						jsx('p', { className: 'dshm-rowDesc' }, statusSub)));
				const portField = HField({
					name: 'dshm-debug-port', inputMode: 'numeric', ariaLabel: '无线调试端口',
					value: portText, placeholder: '端口', className: 'dshm-input dshm-inputNarrow',
					onChange: (event) => {
						editedPort.current = true;
						const raw = event && event.target ? event.target.value : '';
						const value = String(raw || '').replace(/[^0-9]/g, '').slice(0, 5);
						setPortText(value);
						if (value.length > 0 && validPort(Number(value))) draft.current.draftPort = Number(value);
						else delete draft.current.draftPort;
						setAuthText('');
					},
					onBlur: flushDraft,
				});
				const localSection = localSupported ? jsx(React.Fragment, null,
					HCard({
						title: '本机调试',
						children: [
							statusRow,
							HRow({
								title: '无线调试端口',
								desc: '设置 → 系统 → 开发者选项 → 无线调试',
								trailing: portField,
							}),
							jsx('div', { className: 'dshm-block' },
								HButton({
									block: true,
									disabled: authBusy || authenticated,
									onClick: authorize,
								}, authenticated ? '已授权' : (authBusy ? '正在授权…' : '授权连接'))),
						],
					}),
					HCard({
						title: '本机操作',
						children: [
							HRow({
								title: '授权操作',
								desc: '允许 AI 在当前对话操作本机',
								checked: consentActive,
								trailing: HSwitch({ on: consentActive, disabled: !consentEnabled }),
								onClick: () => {
									if (!consentEnabled) { setAuthText('请先完成「授权连接」'); return; }
									toggleConsent();
								},
							}),
							HRow({
								title: '自动重连',
								desc: '启动时连接上次授权的设备',
								checked: autoReconnect,
								trailing: HSwitch({ on: autoReconnect }),
								onClick: () => { void saveLocalSettings({ autoReconnect: !autoReconnect }); },
							}),
						],
					}),
					authText.length > 0 ? jsx('p', {
						role: 'status', className: 'dshm-hint', style: { padding: '0 2px' },
					}, authText) : null
				) : jsx('p', { className: 'dshm-hint' }, '当前设备不支持本机操控，可直接使用远程连接。');

				/* desktop 走新 CUA；mobile/tablet 保留 HDC 本机调试。 */
				const cuaSection = desktopForm ? jsx(CuaDeviceCard, null) : localSection;

				const remoteInner = HCard({
					title: '远程其他鸿蒙设备',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							canScan ? '扫对方「被远程连接」的二维码，或粘贴配对链接；一次配对、端到端加密。' : '粘贴对方设备生成的配对链接，一次配对、端到端加密。'),
						jsx('div', { className: 'dshm-block' },
							jsx('div', { className: 'dshm-formCol' },
								canScan ? HButton({
									disabled: scanning, onClick: scanRemote,
								}, scanning ? '正在扫码…' : '扫码连接') : null,
								jsx('input', {
									type: 'text', value: remoteUri, placeholder: 'dshkit://pair?...',
									'aria-label': '配对 URL', autoComplete: 'off',
									className: 'dshm-input dshm-inputFull',
									onChange: (event) => { setRemoteToken(''); setRemoteUri(String(event && event.target ? event.target.value : '')); },
								}),
								needsToken(remoteUri.trim()) ? jsx('input', {
									type: 'password', autoComplete: 'off', value: remoteToken, placeholder: '输入对方的 DSH 启动令牌',
									'aria-label': 'DSH 启动令牌', className: 'dshm-input dshm-inputFull',
									onChange: (event) => setRemoteToken(event.target.value),
								}) : null,
								HButton({
									variant: 'secondary', block: true, disabled: remoteBusy || scanning || remoteUri.length === 0,
									onClick: () => connectRemote(remoteUri, remoteToken),
								}, '连接'),
								jsx('p', { role: 'status', className: 'dshm-statusText dshm-statusTextOk', style: { paddingBottom: 0 } }, remoteText)
							)
						)
					]
				});
				const hostDevices = hostInfo && Array.isArray(hostInfo.devices) ? hostInfo.devices : [];
				const hostInner = HCard({
					title: '被其他鸿蒙设备远程',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'让对方扫码或粘贴配对链接；公网直连需自行准备可入站地址与 TLS 证书。'),
						hostInfo === null ? HRow({
							title: '公网直连', desc: '用公网域名或 IPv6 直连本机',
							checked: publicMode,
							trailing: HSwitch({ on: publicMode, disabled: hostBusy }),
							disabled: hostBusy,
							onClick: () => setPublicMode(!publicMode),
						}) : HRow({
							title: '连接方式',
							desc: hostInfo.mode === 'public' ? '公网 TLS 直连' : '局域网连接',
						}),
						publicMode && hostInfo === null ? jsx('div', { className: 'dshm-block' },
							jsx('div', { className: 'dshm-formCol' },
								jsx('p', { className: 'dshm-hint' }, '填写域名或 IPv6 地址，以及匹配的证书与私钥路径。'),
								...[
									['公网域名或 IPv6 地址', publicHost, setPublicHost],
									['Hostkit 监听端口', publicPort, (value) => {
										editedPublicPort.current = true;
										setPublicPort(value);
										if (/^\d{1,5}$/.test(value) && validPort(Number(value))) draft.current.publicPort = Number(value);
										else delete draft.current.publicPort;
									}],
									['证书 PEM 绝对路径', certPath, setCertPath],
									['私钥 PEM 绝对路径', keyPath, setKeyPath]
								].map(([label, value, change]) => jsx('label', { key: label, className: 'dshm-fieldLabel' }, label,
									jsx('input', { type: 'text', value, disabled: hostBusy, autoComplete: 'off', className: 'dshm-input dshm-inputFull',
										onChange: (event) => change(event.target.value), onBlur: flushDraft })))
							)
						) : null,
						HRow({
							title: '包含启动令牌', desc: '仅分享给可信设备',
							checked: includeToken,
							trailing: HSwitch({ on: includeToken }),
							onClick: () => setIncludeToken(!includeToken),
						}),
						jsx('div', { className: 'dshm-block' },
							jsx('div', { className: 'dshm-formCol' },
								hostInfo === null ? HButton({
									disabled: hostBusy, onClick: startHost,
								}, hostBusy ? '正在生成…' : '生成配对二维码')
								: jsx(React.Fragment, null,
									hostInfo.uri ? jsx(React.Fragment, null,
										jsx('div', { className: 'dshm-qr' },
											jsx('div', { className: 'dshm-qrBox', dangerouslySetInnerHTML: { __html: hostInfo.qrSvg || '' } })),
										HButton({
											variant: 'secondary', block: true, onClick: copyHostUri,
										}, '复制链接'),
										jsx('p', { className: 'dshm-hint' },
											'配对截止：' + new Date(hostInfo.expiresAt).toLocaleTimeString())
									) : jsx('p', { className: 'dshm-hint' }, '配对码已使用或过期，请刷新配对码。'),
									hostDevices.length > 0 ? jsx('div', null,
										jsx('div', { className: 'dshm-groupTitle', style: { paddingTop: 4 } }, '已配对设备'),
										...hostDevices.map((device) => jsx('div', {
											key: String(device.deviceId), className: 'dshm-deviceRow',
										},
											jsx('span', { className: 'dshm-deviceName' }, String(device.deviceName || device.deviceId)),
											HButton({
												variant: 'secondary', small: true, disabled: hostBusy,
												onClick: () => revokeHost(String(device.deviceId)),
											}, '撤销')
										))
									) : jsx('p', { className: 'dshm-hint' }, '暂无已配对设备。'),
									HButton({
										variant: 'secondary', block: true, disabled: hostBusy, onClick: refreshHost,
									}, '刷新配对码'),
									HButton({
										variant: 'secondary', block: true, disabled: hostBusy, onClick: stopHost,
									}, '停止被连接')
								),
								jsx('p', { role: 'status', className: 'dshm-statusText', style: { paddingBottom: 0 } }, hostText)
							)
						)
					]
				});
				const remoteGroup = remoteInner;
				/* 打开官方 Remote 界面（完整会话 UI 由 ds-harness-remote 客户端提供）；
				 * 本区只负责配对与被远程状态。DOM 点击为 best-effort：入口在侧栏底部。 */
				const openRemoteUi = () => {
					const candidates = ['remote', '远程'];
					try {
						const nodes = Array.from(document.querySelectorAll('button,a,[role="button"]'));
						for (const node of nodes) {
							const text = String((node.textContent || '')).trim().toLowerCase();
							if (candidates.includes(text)) { node.click(); setOssText('已尝试打开官方 Remote 界面'); return; }
						}
					} catch (e) { /* 忽略 */ }
					setOssText('请点击左侧边栏的「Remote」入口打开完整界面（本区只负责配对）');
				};
				/* 重置 Remote 状态：清空插件存储（含身份/凭据/配对）与自研配对产物，
				 * 并用旧凭据在服务器撤销本设备；之后重启应用即可用官方 UI 重新配对。 */
				const ossCopyPairLink = async () => {
					if (ossBusy) return;
					setOssBusy(true);
					try {
						const result = await ossPost('/dshm-oss/api/pair-link', {});
						if (typeof result.link !== 'string' || result.link.length === 0) {
							setOssText('没有可用的配对链接：请先在官方「Remote」里点「生成配对二维码」，再来复制。');
						} else {
							const copied = await copyText(result.link);
							setOssText((copied ? '配对链接已复制，发给对方（无摄像头的电脑）粘贴：' : '复制失败，请手动选择：') + result.link);
						}
					} catch (error) { setOssText('获取配对链接失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				const ossReset = async () => {
					if (ossBusy) return;
					setOssBusy(true);
					setOssText('正在重置 Remote 状态…');
					try {
						await ossPost('/dshm-oss/api/reset', {});
						setOssText('已重置。请完全退出并重开应用，然后在官方「Remote」中重新配对。');
					} catch (error) { setOssText('重置失败：' + String(error && error.message ? error.message : error)); }
					finally { setOssBusy(false); }
				};
				/* ── 开源方案（ds-harness-remote）：远程主机配对 / 本机被远程 ── */
				const ossControlledCard = ossConsent ? HCard({
					title: '被远程端（本机被其他设备远程）',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'在本机官方「Remote」中生成配对二维码，让对方设备扫码，并在本机确认其显示的 8 位验证码。配对后对方即可远程本机。'),
						jsx('div', { className: 'dshm-block' },
							jsx('div', { className: 'dshm-formCol' },
								HButton({ onClick: openRemoteUi }, '打开 Remote 界面'),
								HButton({
									variant: 'secondary', block: true, disabled: ossBusy, onClick: () => { void ossCopyPairLink(); },
								}, '复制配对链接（给电脑粘贴）'),
								HButton({
									variant: 'secondary', block: true, disabled: ossBusy, onClick: () => { void ossReset(); },
								}, '重置 Remote 状态（清空配对与凭据）'),
								jsx('p', { className: 'dshm-hint' },
									'重置会清空本机在 Remote 插件中的身份、凭据与配对记录，并在服务器撤销本设备；重置后需重启应用并重新配对。'),
								ossText.length > 0 ? jsx('p', { role: 'status', className: 'dshm-statusText', style: { paddingBottom: 0 } }, ossText) : null,
								HButton({
									variant: 'secondary', block: true,
									onClick: () => { try { globalThis.localStorage && globalThis.localStorage.removeItem('dshm-oss-consent'); } catch (_) {} setOssConsent(false); },
								}, '撤回同意')
							)
						)
					]
				}) : HCard({
					title: '被远程端（开源方案）',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'沿用官方 Remote 开源协议，需要先查看并同意风险告知。'),
						jsx('div', { className: 'dshm-block' },
							HButton({
								variant: 'secondary', block: true, onClick: () => setOssModalOpen(true),
							}, '查看风险并启用'))
					]
				});
				const ossSection = jsx(React.Fragment, null,
					jsx('p', { className: 'dshm-hint', style: { padding: '0 2px' } }, OSS_DISCLAIMER),
					ossConsent ? HCard({
						title: '远程端（扫码连接其他设备）',
						children: [
							jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
								'让对方在官方「Remote」中生成配对二维码：有摄像头用「扫码配对」，电脑/无摄像头请让对方点「复制配对链接」后把链接发来，粘贴到下面输入框。配对完成后会出现在上方「已配对远端主机」，可直接切换主机。'),
							jsx('div', { className: 'dshm-block' },
								jsx('div', { className: 'dshm-formCol' },
									canScan ? HButton({
										disabled: ossBusy || scanning, onClick: ossScan,
									}, scanning ? '正在扫码…' : '扫码配对') : null,
									jsx('input', {
										type: 'text', autoComplete: 'off', value: ossQrText,
										placeholder: '粘贴配对二维码内容（https://…/pair#v1.…）',
										'aria-label': '配对二维码内容',
										className: 'dshm-input dshm-inputFull',
										onChange: (event) => setOssQrText(String(event && event.target ? event.target.value : '')),
									}),
									HButton({
										variant: 'secondary', block: true, disabled: ossBusy || ossQrText.trim().length === 0,
										onClick: () => { void ossPair(ossQrText.trim()); },
									}, '配对'),
									ossVerificationCode.length > 0 ? jsx('div', null,
										jsx('p', { className: 'dshm-hint' }, '把此验证码告诉对方，并在其设备上确认：'),
										jsx('p', { className: 'dshm-code' }, ossVerificationCode)
									) : null,
									ossText.length > 0 ? jsx('p', { role: 'status', className: 'dshm-statusText', style: { paddingBottom: 0 } }, ossText) : null
								)
							)
						]
					}) : HCard({
						title: '开源方案（ds-harness-remote）',
						children: [
							jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } }, OSS_DISCLAIMER),
							jsx('div', { className: 'dshm-block' },
								HButton({
									variant: 'secondary', block: true, onClick: () => setOssModalOpen(true),
								}, '查看风险并启用'))
						]
					})
				);
				const ossModal = ossModalOpen ? jsx('div', {
					className: 'dshm-modalOverlay', role: 'presentation',
				},
					jsx('section', {
						className: 'dshm-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '开源方案风险告知',
					},
						jsx('h3', { className: 'dshm-modalTitle' }, '启用开源方案（ds-harness-remote）—— 风险告知'),
						jsx('ol', { className: 'dshm-modalList' },
							...OSS_RISK_NOTICE.map((text, index) => jsx('li', { key: index }, text))
						),
						jsx('div', { className: 'dshm-modalActions' },
							HButton({
								variant: 'secondary', onClick: () => setOssModalOpen(false),
							}, '取消'),
							HButton({
								onClick: () => { try { globalThis.localStorage && globalThis.localStorage.setItem('dshm-oss-consent', '1'); } catch (_) {} setOssConsent(true); setOssModalOpen(false); },
							}, '我已知晓并同意')
						)
					)
				) : null;
				const hasWatch = typeof globalThis.__DSHM_BRIDGES__?.openWatchDialog === 'function';
				const planTabs = jsx('div', {
					className: 'dshm-segmented', role: 'tablist',
				},
					...[
						['native', hasWatch ? '鸿蒙设备' : '鸿蒙设备间（原生）'],
						['oss', hasWatch ? '开源方案' : '开源方案（扫码配对）'],
						...(hasWatch ? [['watch', '手表配对']] : [])
					].map((pair) => jsx('button', {
						key: pair[0], type: 'button', role: 'tab',
						'aria-selected': activePlan === pair[0],
						className: 'dshm-segBtn' + (activePlan === pair[0] ? ' dshm-segBtnActive' : ''),
						onClick: () => pair[0] === 'watch' ? globalThis.__DSHM_BRIDGES__.openWatchDialog() : setActivePlan(pair[0] === 'oss' ? 'oss' : 'native'),
					}, pair[1]))
				);
				const openLocal = (location) => {
					if (!file?.visible || file !== officeFile) return;
					try {
						const bridge = globalThis.__DSHM_BRIDGES__;
						const result = location ? bridge?.openFileLocation?.(file.path) : bridge?.openFilePreview?.(file.path);
						if (result === 'ok') {
							setFileMessage(location ? '已请求打开文件位置。' : '已请求预览本机最新版本。');
							return;
						}
					} catch {}
					setFileMessage('本机无法打开，请在文件管理中检查文件和权限。');
				};
				const openOfficeCopy = (location) => {
					if (!officeJob || typeof officeJob.copy !== 'string' || officeJob.copy.length === 0) return;
					try {
						const bridge = globalThis.__DSHM_BRIDGES__;
						const result = location ? bridge?.openFileLocation?.(officeJob.copy) : bridge?.openFilePreview?.(officeJob.copy);
						if (result === 'ok') { setOfficeText(location ? '已请求打开手机副本位置。' : '已请求预览手机副本。'); return; }
					} catch {}
					setOfficeText('本机无法打开副本，请在文件管理中检查文件和权限。');
				};
				const officeStateText = officeJob ? ({
					sending: '正在发送', watching: '同步监视中', synced: '已同步',
					offline: '电脑离线', conflict: '检测到冲突，已暂停', error: '传输失败',
					paused: '已暂停'
				}[officeJob.state] || String(officeJob.state || '状态未知')) : '';
				const connection = remoteBusy || phase === 'loading' ? '连接中' :
					phase === 'checking' ? '检查中' : phase === 'ready' ? '已连接' :
					phase === 'disconnected' ? '未连接' : phase === 'failed' ? '连接失败' : '状态未知';
				const officeTransferAvailable = mobile(form) && activePlan === 'native';
				const officeJobActive = officeJob && ['sending', 'watching', 'offline', 'conflict', 'paused'].includes(officeJob.state);
				const officeJobMatchesFile = !!(file && officeJob && officeJob.path === file.path);
				const officeConsent = !!(file && officeConsentFile === file);
				const officeCard = (file || officeJob) && jsx('div', {
					className: 'dshm-scrollBox',
				}, HCard({
					title: 'Office 文件 · 原生远程工作区' + connection,
					children: [
						file ? HRow({ title: file.name, desc: file.path,
							trailing: HButton({ variant: 'secondary', small: true, onClick: () => selectOffice(null) }, '移除') }) : null,
						file?.visible ? jsx('div', { className: 'dshm-actions' },
							HButton({ onClick: () => openLocal(false) }, '打开 / 刷新预览'),
							HButton({ variant: 'secondary', onClick: () => openLocal(true) }, '文件管理')) : null,
						file && officeTransferAvailable && !officeJobActive && (!officeJobMatchesFile || officeJob.state === 'error') ? jsx(React.Fragment, null,
							HRow({
								title: '同意将此文件发送到电脑',
								desc: '仅发送当前选中的文件；确认后开始传输。',
								checked: officeConsent,
								trailing: HSwitch({ on: officeConsent }),
								onClick: () => setOfficeConsentFile(officeConsent ? null : file),
							}),
							jsx('div', { className: 'dshm-block' }, HButton({
								block: true, disabled: !officeConsent || officeBusy,
								onClick: () => { if (file === officeFile && officeConsent) void officeAction('start', file.path); }
							}, officeBusy ? '正在处理…' : '发送到电脑'))
						) : null,
						officeJob ? jsx(React.Fragment, null,
							HRow({ title: '传输状态', desc: officeJob.message || officeStateText }),
							HRow({ title: '状态', desc: officeStateText }),
							HRow({ title: '电脑端文件', desc: officeJob.pcPath ? String(officeJob.pcPath.split('/').pop()) + ' · ' + String(officeJob.pcName || '电脑') + ' · ' + officeJob.pcPath : (officeJob.pcName ? String(officeJob.pcName) + ' · 等待电脑接收' : '尚未发送到电脑') }),
							HRow({ title: '手机副本', desc: officeJob.copy || '尚未生成' }),
							HRow({ title: '版本', desc: officeJob.version == null ? '未知' : String(officeJob.version) }),
							jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } }, '检测到电脑端和手机端内容不一致，传输已暂停。继续时会使用新的冲突副本。'),
							officeJob.copy ? jsx('div', { className: 'dshm-actions' },
								HButton({ onClick: () => openOfficeCopy(false) }, '预览手机副本'),
								HButton({ variant: 'secondary', onClick: () => openOfficeCopy(true) }, '副本位置')) : null,
							jsx('div', { className: 'dshm-actions' },
								officeJob.state === 'conflict' ? HButton({ disabled: officeBusy,
									onClick: () => { void officeAction('resume'); }
								}, '继续使用新冲突副本') : null,
								officeJobActive ? HButton({ variant: 'secondary', disabled: officeBusy,
									onClick: () => { void officeAction('stop'); }
								}, '停止同步') : null)
						) : null,
						file ? jsx('p', { role: 'status', className: 'dshm-cardNote', style: { paddingTop: 14 } }, fileMessage || (file.visible
							? officeTransferAvailable ? '选择并同意后，将通过原生连接发送到电脑。' : '如需传输，请在文件管理中手动选择文件和接收设备。'
							: '请先从原应用将文件另存到共享目录。')) : null,
						officeText ? jsx('p', { role: 'status', className: 'dshm-cardNote dshm-error', style: { paddingTop: 14 } }, officeText) : null
					]
				}));
				const currentActiveHostId = panelActiveHostId();
				const hostDotClass = (status) => 'dshm-hostDot' + (status === 'online' ? ' dshm-hostDotOn'
					: (status === 'reauth' || status === 'incompatible' ? ' dshm-hostDotWarn' : ''));
				const hostStatusLabel = (status) => status === 'online' ? '在线'
					: status === 'reauth' ? '需要重新配对'
					: status === 'incompatible' ? '版本不兼容'
					: status === 'offline' ? '离线' : '未连接';
				const hostRowForPanel = (host) => {
					const editing = hostEditingId === host.id;
					if (editing) {
						return jsx('div', { key: host.id, className: 'dshm-hostRow', 'data-host-id': host.id },
							jsx('div', { className: 'dshm-hostEdit' },
								jsx('input', {
									type: 'text', className: 'dshm-input', value: hostNameDraft, maxLength: 40,
									'aria-label': '主机名称', autoComplete: 'off',
									onChange: (event) => setHostNameDraft(String(event && event.target ? event.target.value : '')),
									onKeyDown: (event) => {
										if (!event) return;
										if (event.key === 'Enter') { event.preventDefault(); void saveHostRename(host); }
										if (event.key === 'Escape') { event.preventDefault(); setHostEditingId(''); setHostNameDraft(''); }
									},
								}),
								HButton({ small: true, disabled: hostListBusy === 'rename:' + host.id, onClick: () => { void saveHostRename(host); } }, '保存'),
								HButton({ variant: 'secondary', small: true, onClick: () => { setHostEditingId(''); setHostNameDraft(''); } }, '取消')
							)
						);
					}
					const removing = hostRemovingId === host.id;
					const isCurrent = host.id === currentActiveHostId;
					return jsx('div', { key: host.id, className: 'dshm-hostRow', 'data-host-id': host.id },
						jsx('div', { className: 'dshm-hostMain' },
							jsx('div', { className: 'dshm-hostNameLine' },
								jsx('span', { className: hostDotClass(host.status), 'aria-hidden': 'true' }),
								jsx('span', { className: 'dshm-hostName' }, String(host.name || host.id)),
								jsx('span', { className: 'dshm-hostBadge' }, host.provider === 'native' ? '原生直连' : '公网'),
								isCurrent ? jsx('span', { className: 'dshm-hostBadge' }, '当前') : null),
							jsx('div', { className: 'dshm-hostMeta' },
								hostStatusLabel(host.status) + (host.remoteCoreVersion ? ' · ' + host.remoteCoreVersion : ''))),
						jsx('div', { className: 'dshm-hostActions' },
							HButton({
								small: true, disabled: Boolean(hostListBusy) || isCurrent,
								onClick: () => { void switchHostFromPanel(host); },
							}, isCurrent ? '使用中' : '切换'),
							HButton({
								variant: 'secondary', small: true, disabled: Boolean(hostListBusy),
								onClick: () => beginHostRename(host),
							}, '重命名'),
							removing ? HButton({
								variant: 'secondary', small: true, disabled: Boolean(hostListBusy),
								onClick: () => { void removeHostFromPanel(host); },
							}, '确认移除') : HButton({
								variant: 'secondary', small: true, disabled: Boolean(hostListBusy),
								onClick: () => { setHostRemovingId(host.id); setHostEditingId(''); setHostListNote(''); },
							}, '移除'),
							removing ? HButton({
								variant: 'secondary', small: true,
								onClick: () => setHostRemovingId(''),
							}, '取消') : null)
					);
				};
				const pairedHostsCard = HCard({
					title: '已配对远端主机',
					children: [
						jsx('p', { className: 'dshm-cardNote', style: { paddingTop: 14 } },
							'这里只显示已配对的远端主机；点击主机后其工作区与会话会映射到主界面，并可自定义名称或移除配对记录。'),
						...hostList.map(hostRowForPanel),
						hostList.length === 0 ? jsx('p', { className: 'dshm-hint', style: { padding: '8px 0' } },
							hostListLoaded ? '暂无已配对远端主机，可点击下方「添加远端主机」。' : '正在读取主机列表…') : null,
						hostListNote.length > 0 ? jsx('p', { role: 'status', className: 'dshm-hint dshm-error', style: { paddingTop: 4 } }, hostListNote) : null,
						jsx('div', { className: 'dshm-actions' },
							currentActiveHostId ? HButton({
								variant: 'secondary', small: true, disabled: Boolean(hostListBusy),
								onClick: () => { void switchHostFromPanel(null); },
							}, '切回本机') : null,
							HButton({
								variant: 'secondary', small: true, disabled: Boolean(hostListBusy),
								onClick: () => { setHostListNote(''); void refreshHostList(); },
							}, '刷新主机列表'),
							HButton({
								variant: 'secondary', small: true,
								onClick: () => setAddHostOpen(!addHostOpen),
							}, addHostOpen ? '收起添加' : '添加远端主机'))
					]
				});
				const sectionTabs = jsx('div', {
					className: 'dshm-segmented dshm-sectionTabs', role: 'tablist', 'aria-label': '设备与连接分区',
				},
					...[
						['control', '控制设备'],
						['remote', '远程主机']
					].map((pair) => jsx('button', {
						key: pair[0], type: 'button', role: 'tab',
						'aria-selected': deviceSection === pair[0],
						className: 'dshm-segBtn' + (deviceSection === pair[0] ? ' dshm-segBtnActive' : ''),
						onClick: () => setDeviceSection(pair[0]),
					}, pair[1]))
				);
				const browserExtSection = desktopForm ? jsx(BrowserExtensionCard, null) : null;
				const controlPane = jsx('div', { className: 'dshm-stack', role: 'tabpanel', 'aria-label': '控制设备' },
					jsx(HeadsetVoiceCard, null),
					typeof globalThis.__DSHM_BRIDGES__?.openWatchDialog === 'function' ? HCard({
						title: '手表遥控',
						children: HRow({ title: '连接附近手表', desc: '管理已配对的手表和语音输入',
							onClick: () => globalThis.__DSHM_BRIDGES__.openWatchDialog() }),
					}) : null,
					cuaSection,
					browserExtSection,
					hostInner,
					ossControlledCard
				);
				const remoteHostsPane = jsx('div', { className: 'dshm-stack', role: 'tabpanel', 'aria-label': '远程主机' },
					pairedHostsCard,
					addHostOpen ? jsx('div', { className: 'dshm-stack' },
						jsx('h3', { className: 'dshm-groupTitle', style: { paddingTop: 4 } }, '添加远端主机'),
						planTabs,
						activePlan === 'native' ? remoteGroup : ossSection) : null
				);
				if (remoteUrl) return jsx('section', {
					'aria-label': '远程工作区',
					className: 'dshm-workarea',
				},
					jsx('header', { className: 'dshm-workareaHead' },
						jsx('div', { className: 'dshm-workareaMain' },
							jsx('h2', { className: 'dshm-pageTitle' }, '远程工作区'),
							jsx('p', { role: 'status', className: 'dshm-hint' }, remoteText)),
						jsx('button', { type: 'button', className: 'dshm-btn dshm-btnSecondary',
							onClick: disconnectRemote }, '断开并返回'),
						jsx('button', { type: 'button', className: 'dshm-iconBtn', 'aria-label': '返回会话', onClick: closePanel }, '×')),
					officeCard,
					jsx('iframe', { key: 'workspace', referrerPolicy: 'no-referrer', src: remoteUrl, title: '远程工作区',
						className: 'dshm-iframe' })
				);
				return jsx('section', { className: 'dshm-page' },
					jsx('div', { className: 'dshm-pageInner' },
						jsx('header', { className: 'dshm-pageHead' },
							jsx('h1', { className: 'dshm-pageTitle' }, '设备与连接'),
							jsx('button', { type: 'button', className: 'dshm-iconBtn', 'aria-label': '关闭', onClick: closePanel }, '×')),
						sectionTabs,
						officeCard,
						deviceSection === 'remote' ? remoteHostsPane : controlPane
					),
					ossModal
				);
			}

						let controlRegistered = false;
			// 后台传输偏好仅在手机端原生确认后写入，不依赖悬浮球开关。
			function transferSnapshot(action) {
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (!bridge || typeof bridge.platformBackgroundTransfer !== 'function') return '';
					const raw = bridge.platformBackgroundTransfer(action);
					return typeof raw === 'string' ? raw : '';
				} catch (_) { return ''; }
			}
			const CLOUD_POLL_MS = 1500;
			const CLOUD_MIN_REFRESH_MS = 800;
			const CLOUD_STAGE_TEXT = {
				scan: '扫描', stage_file: '准备文件', write_db: '写入同步表', cloud_sync: '云端同步', verify: '核对',
				discover: '发现变更', fetch_meta: '取元数据', fetch_asset: '下载内容', ready: '待导入',
				map_workspace: '映射工作区', stage: '暂存', commit: '落位', verify_usable: '可用性验收',
				done: '完成', failed: '失败，可重试'
			};
			const CLOUD_TASK_TEXT = { upload: '上传进度', pull: '拉取进度', import: '导入进度', plugins: '插件安装' };
			let cloudLoginPending = null;

			function cloudBridge() {
				try {
					const b = globalThis.__DSHM_BRIDGES__;
					return b === undefined || b === null ? null : b;
				} catch (e) {
					return null;
				}
			}
			function cloudEmptyState() {
				return {
					ready: false, signedIn: false, maskedUnionId: '', accountLabel: '',
					loggingIn: false, loginNote: '', displayName: '华为账号用户',
					cloudText: '尚未检测', cloudOk: false, cloudBadge: '未检测', enabled: false,
					lastSyncText: '', pendingSessions: 0, pendingBytes: 0, pluginCount: 0,
					plugins: [], units: {}, busy: false, progress: null
				};
			}
			function cloudReadState() {
				const b = cloudBridge();
				if (b === null || typeof b.cloudSyncState !== 'function') return cloudEmptyState();
				let raw = '';
				try { raw = b.cloudSyncState(); } catch (e) { return cloudEmptyState(); }
				if (typeof raw !== 'string' || raw.length === 0) return cloudEmptyState();
				let parsed = null;
				try { parsed = JSON.parse(raw); } catch (e) { return cloudEmptyState(); }
				if (parsed === null || typeof parsed !== 'object' || parsed.ready !== true) return cloudEmptyState();
				const base = cloudEmptyState();
				const pick = (key) => (parsed[key] === undefined || parsed[key] === null ? base[key] : parsed[key]);
				const progress = parsed.progress !== null && typeof parsed.progress === 'object'
					? {
						task: String(parsed.progress.task || ''),
						stage: String(parsed.progress.stage || ''),
						total: Number(parsed.progress.total) || 0,
						succeeded: Number(parsed.progress.succeeded) || 0,
						failed: Number(parsed.progress.failed) || 0,
						skipped: Number(parsed.progress.skipped) || 0,
						note: String(parsed.progress.note || ''),
						finished: parsed.progress.finished === true
					}
					: null;
				const plugins = Array.isArray(parsed.plugins)
					? parsed.plugins
						.filter((p) => p !== null && typeof p === 'object' && typeof p.name === 'string')
						.map((p) => ({
							name: p.name,
							spec: typeof p.spec === 'string' ? p.spec : '',
							kind: typeof p.kind === 'string' ? p.kind : 'npm'
						}))
					: [];
				const units = parsed.units !== null && typeof parsed.units === 'object' ? parsed.units : {};
				return {
					ready: true,
					signedIn: parsed.signedIn === true,
					authExpired: parsed.authExpired === true,
					restoreNote: typeof parsed.restoreNote === 'string' ? parsed.restoreNote : '',
					loggingIn: parsed.loggingIn === true,
					loginNote: typeof parsed.loginNote === 'string' ? parsed.loginNote : '',
					maskedUnionId: String(pick('maskedUnionId')),
					accountLabel: String(pick('accountLabel')),
					displayName: String(pick('displayName')),
					cloudText: String(pick('cloudText')),
					cloudOk: parsed.cloudOk === true,
					cloudBadge: String(pick('cloudBadge')),
					enabled: parsed.enabled === true,
					lastSyncText: String(pick('lastSyncText')),
					pendingSessions: Number(pick('pendingSessions')) || 0,
					pendingBytes: Number(pick('pendingBytes')) || 0,
					pluginCount: Number(pick('pluginCount')) || 0,
					plugins: plugins,
					units: units,
					busy: parsed.busy === true,
					supportsCancel: parsed.supportsCancel === true,
					retryAction: ['upload', 'pull'].includes(parsed.retryAction) ? parsed.retryAction : '',
					progress: progress
				};
			}
			function cloudSendAction(action) {
				const b = cloudBridge();
				if (b === null || typeof b.cloudSyncAction !== 'function') {
					return { ok: false, message: '原生桥未就绪' };
				}
				let raw = '';
				try { raw = b.cloudSyncAction(action); } catch (e) { return { ok: false, message: '动作调用失败' }; }
				if (typeof raw !== 'string' || raw.length === 0) return { ok: false, message: '原生侧没有回执' };
				try {
					const r = JSON.parse(raw);
					return { ok: r.ok === true, code: typeof r.code === 'string' ? r.code : '', message: typeof r.message === 'string' ? r.message : '' };
				} catch (e) {
					return { ok: false, message: '回执格式不可读' };
				}
			}
			function cloudBytesText(bytes) {
				const n = typeof bytes === 'number' && isFinite(bytes) ? bytes : 0;
				if (n < 1024) return n + ' B';
				if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
				if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
				return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
			}
			function cloudUnitText(units, kind) {
				const u = units === null || units === undefined ? undefined : units[kind];
				if (u === undefined || u === null || typeof u.count !== 'number') return '';
				if (u.count === 0) return '尚未同步';
				return '同步表 ' + u.count + ' 项 · ' + cloudBytesText(Number(u.bytes) || 0);
			}
			function cloudRatio(p) {
				if (p === null || p.total <= 0) return 0;
				const done = p.succeeded + p.failed + p.skipped;
				return Math.max(0, Math.min(1, done / p.total));
			}
			function CloudProgressBlock(props) {
				const p = props.p;
				if (p === null) return null;
				const pct = Math.round(cloudRatio(p) * 100);
				const stage = CLOUD_STAGE_TEXT[p.stage] || p.stage || '';
				const title = p.task === 'upload' && p.stage !== 'done' ? '本地处理进度（云端结果见下方）' : (CLOUD_TASK_TEXT[p.task] || '同步进度');
				return jsx('div', { className: 'dshm-progress' },
					jsx('div', { className: 'dshm-progressHead' },
						jsx('span', { className: 'dshm-progressTitle' }, title),
						jsx('span', { className: 'dshm-progressStage' }, stage)),
					jsx('div', { className: 'dshm-bar' },
						jsx('div', {
							className: 'dshm-barFill' + (p.failed > 0 ? ' dshm-barWarn' : ''),
							style: { width: pct + '%' }
						})),
					p.note ? jsx('p', { className: 'dshm-hint' }, p.note) : null,
					jsx('div', { className: 'dshm-counts' },
						jsx('span', null, (p.task === 'upload' && p.stage !== 'done' ? '本地已准备 ' : '成功 ') + p.succeeded),
						p.failed > 0 ? jsx('span', null, '失败 ' + p.failed) : null,
						p.skipped > 0 ? jsx('span', null, '跳过 ' + p.skipped) : null,
						jsx('span', null, (p.succeeded + p.failed + p.skipped) + '/' + p.total))
				);
			}
			function CloudScopeList() {
				const yes = ['会话记录与附件', '工作区元数据', '技能', '插件清单（只记安装地址）'];
				const no = ['核心运行库与缓存', '账号凭据与授权码', '本机绝对路径'];
				const kids = [];
				for (let i = 0; i < yes.length; i++) kids.push(jsx('span', { key: 'y' + i }, '✓ ' + yes[i]));
				for (let i = 0; i < no.length; i++) kids.push(jsx('span', { key: 'n' + i, className: 'dshm-scopeNo' }, '✕ ' + no[i]));
				return jsx('div', { className: 'dshm-scope' }, ...kids);
			}
			function CloudGlyph(size) {
				const px = Number(size) > 0 ? Number(size) : 20;
				return jsx('svg', {
					width: px, height: px, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
					strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
				},
					jsx('path', { d: 'M7 18h10a4 4 0 0 0 .7-7.94A6 6 0 0 0 6.1 9.5 4.5 4.5 0 0 0 7 18z' }),
					jsx('path', { d: 'M12 11v5m0 0l-2-2m2 2l2-2' }));
			}
			function CloudSyncSection() {
				const [state, setState] = React.useState(cloudReadState);
				const [notice, setNotice] = React.useState({ text: '', error: false });
				let lastRefreshAt = 0;
				React.useEffect(() => {
					let timer = 0;
					const visible = () => {
						try { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; }
						catch (e) { return true; }
					};
					const tick = () => {
						if (!visible()) return;
						const now = Date.now();
						if (now - lastRefreshAt < CLOUD_MIN_REFRESH_MS) return;
						lastRefreshAt = now;
						setState(cloudReadState());
					};
					const start = () => { if (timer === 0) timer = setInterval(tick, CLOUD_POLL_MS); };
					const stop = () => { if (timer !== 0) { clearInterval(timer); timer = 0; } };
					const onVisibility = () => {
						if (visible()) { tick(); start(); } else stop();
					};
					start();
					try {
						if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
							document.addEventListener('visibilitychange', onVisibility);
						}
					} catch (e) { /* 无 document：退化为纯定时器 */ }
					return () => {
						stop();
						try {
							if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
								document.removeEventListener('visibilitychange', onVisibility);
							}
						} catch (e) { /* 同上 */ }
					};
				}, []);
				const act = (action, okText) => {
					const r = cloudSendAction(action);
					if (!r.ok) {
						setNotice({ text: r.message || '操作未受理', error: true });
						return;
					}
					if (action === 'login') cloudLoginPending = { at: Date.now(), saw: false };
					setNotice({ text: r.message || okText, error: false });
					setState(cloudReadState());
				};
				React.useEffect(() => {
					if (cloudLoginPending === null) return;
					if (state.signedIn) {
						cloudLoginPending = null;
						setNotice({ text: '已登录华为账号', error: false });
						return;
					}
					if (state.loggingIn) { cloudLoginPending.saw = true; return; }
					if (state.loginNote) {
						cloudLoginPending = null;
						setNotice({ text: state.loginNote, error: true });
						return;
					}
					if (cloudLoginPending.saw) {
						cloudLoginPending = null;
						setNotice({ text: '登录未完成，请重试', error: true });
						return;
					}
					if (Date.now() - cloudLoginPending.at > 90000) {
						cloudLoginPending = null;
						setNotice({ text: '登录未完成：等待系统授权超时，请重试', error: true });
					}
				}, [state]);
				const openBackupInterface = () => {
					const b = cloudBridge();
					if (b === null || typeof b.openCloudBackupSettings !== 'function') {
						setNotice({ text: '当前设备暂不支持跳转到系统云备份设置', error: true });
						return;
					}
					try {
						b.openCloudBackupSettings();
					} catch (e) {
						setNotice({ text: '打不开系统云备份设置：' + String(e && e.message ? e.message : e), error: true });
					}
				};
				if (!state.ready) {
					return HCard({
						title: '云备份',
						children: [jsx('p', { className: 'dshm-hint', style: { padding: '14px 0' } }, '云同步尚未就绪（原生桥未挂载）。')]
					});
				}
				const cards = [];
				const badLogin = state.loginNote || state.restoreNote || '';
				const backupButtonLabel = '开启云备份';
				if (!state.signedIn) {
					cards.push(HCard({
						title: '云备份',
						children: [
							jsx('div', { className: 'dshm-cloudHero' },
								jsx('div', { className: 'dshm-cloudHeroTop' },
									jsx('div', { className: 'dshm-cloudIcon' }, CloudGlyph(20)),
									jsx('div', { className: 'dshm-cloudHeroText' },
										jsx('div', { className: 'dshm-cloudHeroTitle' }, '备份到华为云空间'),
										jsx('div', { className: 'dshm-cloudHeroSub' },
											'登录华为账号后，可将本机数据备份到云端；换一台设备登录同一账号即可恢复并继续工作。'))),
								badLogin.length > 0
									? jsx('p', { className: 'dshm-cloudHeroSub dshm-error', role: 'status' }, badLogin)
									: null,
								jsx('div', { className: 'dshm-cloudActionsRow' },
									HButton({ onClick: () => act('login', '正在登录华为账号…') }, '登录华为账号'),
									HButton({ variant: 'secondary', onClick: openBackupInterface }, backupButtonLabel)),
								jsx('p', { className: 'dshm-cloudHeroSub' },
									'若云同步不可用，请点「开启云备份」到系统「云空间 → 云同步」中打开 DSHM 开关。'))
						]
					}));
				} else {
					const busy = state.busy;
					const lastText = state.lastSyncText.length > 0 ? '最近一次：' + state.lastSyncText : '还没有备份过';
					cards.push(HCard({
						title: '云备份',
						children: [
							jsx('div', { className: 'dshm-cloudHero' },
								jsx('div', { className: 'dshm-cloudHeroTop' },
									jsx('div', { className: 'dshm-cloudIcon' }, CloudGlyph(20)),
									jsx('div', { className: 'dshm-cloudHeroText' },
										jsx('div', { className: 'dshm-cloudHeroTitle' }, state.displayName),
										jsx('div', { className: 'dshm-cloudHeroSub' },
											'华为账号 ' + (state.accountLabel || '已登录') + ' · ' + state.cloudText)),
									jsx('span', { className: 'dshm-cloudPill' + (state.cloudOk ? '' : ' dshm-cloudPillWarn') }, state.cloudBadge)),
								jsx('div', { className: 'dshm-cloudActionsRow' },
									HButton({ disabled: busy || !state.enabled, onClick: () => act('upload') }, busy ? '进行中…' : '备份本机到云端'),
									HButton({ variant: 'secondary', disabled: busy, onClick: () => act('pull') }, busy ? '进行中…' : '从云端恢复'),
									!busy && state.retryAction ? HButton({ variant: 'secondary', disabled: state.retryAction === 'upload' && !state.enabled, onClick: () => act(state.retryAction) }, '重试上次任务') : null,
									busy && state.supportsCancel && !state.progress?.finished ? HButton({ variant: 'secondary', onClick: () => act('cancel') }, '取消当前任务') : null,
									HButton({ variant: 'secondary', onClick: openBackupInterface }, backupButtonLabel)),
								jsx('p', { className: 'dshm-cloudHeroSub' },
									'备份只更新本设备的数据，不会改动同账号其他设备的备份；恢复时不会覆盖本机已有不同内容的文件。'),
								jsx('p', { className: 'dshm-cloudHeroSub' },
									'若云同步不可用，请点「开启云备份」到系统「云空间 → 云同步」中打开 DSHM 开关。'),
								jsx('p', { className: 'dshm-cloudHeroSub' }, lastText)),
							HRow({
								title: '开启云同步',
								desc: state.enabled ? '已开启 · 数据变更后可同步到云端' : '已关闭 · 仅在本机保存，不会上传',
								checked: state.enabled,
								trailing: HSwitch({ on: state.enabled, disabled: busy }),
								disabled: busy,
								onClick: () => act(state.enabled ? 'disable' : 'enable')
							})
						]
					}));
					if (busy || (state.progress && state.progress.finished && state.progress.note)) {
						cards.push(HCard({
							children: [jsx(CloudProgressBlock, { p: state.progress })]
						}));
					}
					const sessionSynced = cloudUnitText(state.units, 'session');
					const workspaceSynced = cloudUnitText(state.units, 'workspace');
					const skillSynced = cloudUnitText(state.units, 'skill');
					const pluginSynced = cloudUnitText(state.units, 'plugin_manifest');
					const pluginHints = [];
					if (state.pluginCount === 0) {
						pluginHints.push('本机没有安装用户插件');
					} else {
						for (let i = 0; i < state.plugins.length; i++) {
							const item = state.plugins[i];
							pluginHints.push(item.name + (item.kind === 'git' ? '（GitHub）' : ''));
						}
						if (state.pluginCount > state.plugins.length) {
							pluginHints.push('…另有 ' + (state.pluginCount - state.plugins.length) + ' 个');
						}
					}
					const pendingText = state.pendingSessions > 0
						? '本机待同步 ' + state.pendingSessions + ' 个 · ' + cloudBytesText(state.pendingBytes)
						: '会话与附件随账号备份';
					const stat = (title, value, hint) => jsx('div', { className: 'dshm-cloudStat' },
						jsx('div', { className: 'dshm-cloudStatTitle' }, title),
						jsx('div', { className: 'dshm-cloudStatValue' }, value),
						jsx('div', { className: 'dshm-cloudStatHint' }, hint));
					cards.push(HCard({
						title: '同步内容',
						children: [
							jsx('div', { className: 'dshm-cloudStats' },
								stat('会话与附件', sessionSynced === '' ? '尚未同步' : sessionSynced, pendingText),
								stat('工作区元数据', workspaceSynced === '' ? '尚未同步' : workspaceSynced, '工作区标题、路径与会话归属'),
								stat('自建技能', skillSynced === '' ? '尚未同步' : skillSynced, '仅同步用户自建技能'),
								stat('插件清单', pluginSynced === '' ? (state.pluginCount === 0 ? '未安装' : state.pluginCount + ' 个') : pluginSynced,
									pluginHints.join(' · ') || '只记录安装地址')),
							jsx('div', { className: 'dshm-actions' },
								HButton({ variant: 'secondary', onClick: () => act('restore', '已打开插件恢复') }, '从云端恢复插件'))
						]
					}));
				}
				const kids = [];
				if (notice.text.length > 0) {
					kids.push(jsx('div', {
						key: 'notice',
						className: 'dshm-notice' + (notice.error ? ' dshm-noticeError' : ''),
						role: 'status'
					},
						jsx('span', { key: 'i' }, notice.error ? '⚠' : '✓'),
						jsx('span', { key: 't' }, notice.text)));
				}
				for (let i = 0; i < cards.length; i++) kids.push(cards[i]);
				kids.push(HCard({
					title: '同步范围',
					children: [
						jsx('div', { className: 'dshm-block' },
							CloudScopeList(),
							jsx('p', { className: 'dshm-hint', style: { marginTop: 8 } },
								'云侧数据归属于你的华为账号；退出登录后本机数据不受影响。'))
					]
				}));
				return jsx(React.Fragment, null, ...kids);
			}

						function transferRow(raw) {
				if (!raw) return null;
				let state;
				try { state = JSON.parse(raw); } catch (_) { return null; }
				if (!state || typeof state.enabled !== 'boolean') return null;
				const labels = new Map([['granted', '系统已批准'], ['denied', '申请未成功'],
					['stopped', '用户已停止'], ['cancelled', '系统已取消']]);
				const event = labels.get(state.event);
				const recent = event && Number.isFinite(state.at) && state.at > 0
					? '最近一次：' + new Date(state.at).toLocaleTimeString() + ' · ' + event : '';
				return HRow({
					title: '后台继续任务',
					checked: state.enabled,
					desc: state.enabled
						? (recent || '切到后台时为运行中的会话申请传输任务')
						: '已关闭：切到后台后回复可能中断',
					trailing: HSwitch({ on: state.enabled }),
					onClick: () => { transferSnapshot('change'); },
				});
			}
			function FloatingPanel() {
				const [transfer, setTransfer] = React.useState('');
				const [enabled, setEnabled] = React.useState(false);
				const [phase, setPhase] = React.useState('idle');
				const [running, setRunning] = React.useState(0);
				const [waiting, setWaiting] = React.useState(0);
				const [title, setTitle] = React.useState('DSHM · 空闲');
				const [content, setContent] = React.useState('');
				const [busy, setBusy] = React.useState(false);
				const [bgColor, setBgColor] = React.useState('#1769df');
				const [fgColor, setFgColor] = React.useState('#ffffff');
				const [opacity, setOpacity] = React.useState(100);
				const [privacy, setPrivacy] = React.useState(false);
				/* 实况窗开关（2026-12-29 权益获批恢复）：写宿主 settings；PC/2in1 不支持，不显示入口。 */
				const [liveView, setLiveView] = React.useState(false);
				const [lvBusy, setLvBusy] = React.useState(false);
				const [ocrBusy, setOcrBusy] = React.useState(false);
				const [ocrText, setOcrText] = React.useState('');
				const ocrPage = React.useRef('');
				const ocrSeq = React.useRef(0);
				const [text, setText] = React.useState('');
				const last = React.useRef('');
				const applyStatus = (s) => {
					if (!s || s.ok !== true) return;
					setEnabled(s.enabled === true);
					setPhase(String(s.state || 'idle'));
					setRunning(Number(s.running) || 0);
					setWaiting(Number(s.waiting) || 0);
					setTitle(String(s.title || '空闲'));
					setContent(String(s.content || ''));
					if (typeof s.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.bgColor)) setBgColor(s.bgColor);
					if (typeof s.fgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.fgColor)) setFgColor(s.fgColor);
					if (typeof s.opacity === 'number' && Number.isFinite(s.opacity)) setOpacity(Math.min(100, Math.max(10, Math.round(s.opacity))));
					setPrivacy(s.privacy === true);
					setLiveView(s.liveViewEnabled === true);
				};
				const load = async () => {
					setTransfer(transferSnapshot('read'));
					try {
						const response = await fetch('/dshm-floating/api/status', { cache: 'no-store' });
						if (response.ok) applyStatus(await response.json());
					} catch (_) { /* 宿主未就绪：保持上次展示 */ }
				};
				/* 图片识别结果接收器（原生异步 OCR → runJavaScript 回传）。 */
				React.useEffect(() => {
					const token = typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function'
						? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')
						: '';
					ocrPage.current = token;
					const receive = (id, result) => {
						if (typeof id !== 'number' || !result || typeof result !== 'object') return;
						setOcrBusy(false);
						const text = typeof result.text === 'string' ? result.text : '';
						setOcrText(text);
						if (typeof result.error === 'string' && result.error.length > 0) setText('图片识别失败：' + result.error);
						else if (text.length === 0) setText('没有识别到文字');
					};
					receive.page = token;
					globalThis.__DSHM_OCR__ = receive;
					return () => { if (globalThis.__DSHM_OCR__ === receive) delete globalThis.__DSHM_OCR__; };
				}, []);
				React.useEffect(() => {
					void load();
					const refreshTransfer = () => setTransfer(transferSnapshot('read'));
					window.addEventListener('dshm-transfer-change', refreshTransfer);
					const timer = setInterval(() => { void load(); }, 3000);
					return () => {
						window.removeEventListener('dshm-transfer-change', refreshTransfer);
						clearInterval(timer);
					};
				}, []);
				/* 2026-12-07：ArkWeb 不弹 <input type=color> 系统色盘 ⇒ 自带色板（点击即应用）+ 自定义 hex 输入。 */
				const BG_SWATCHES = ['#1769df', '#2eb872', '#f59e0b', '#8b5cf6', '#ef4444', '#1f2328', '#6b7280', '#ffffff'];
				const FG_SWATCHES = ['#ffffff', '#1f2328', '#e5e7eb', '#fde68a'];
				const swatch = (kind, color, current) => jsx('button', {
					key: kind + color, type: 'button', title: color,
					className: 'dshm-swatch' + (String(current).toLowerCase() === color.toLowerCase() ? ' dshm-swatchActive' : ''),
					style: { background: color },
					onClick: () => { void saveColor(kind, color); },
				});
				const saveColor = async (kind, value) => {
					if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return;
					try {
						const body = {};
						body[kind] = value;
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						if (kind === 'bgColor') setBgColor(result.bgColor || value); else setFgColor(result.fgColor || value);
					} catch (error) {
						setText('颜色保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const saveOpacity = async (value) => {
					const next = Math.min(100, Math.max(10, Math.round(Number(value))));
					setOpacity(next);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ opacity: next })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						if (typeof result.opacity === 'number') setOpacity(result.opacity);
					} catch (error) {
						setText('透明度保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const savePrivacy = async (value) => {
					setPrivacy(value === true);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ privacy: value === true })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setPrivacy(result.privacy === true);
					} catch (error) {
						setText('防截屏设置保存失败：' + String(error && error.message ? error.message : error));
					}
				};
				const saveLiveView = async (value) => {
					if (lvBusy) return;
					setLvBusy(true);
					try {
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ liveViewEnabled: value === true })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setLiveView(result.liveViewEnabled === true);
						setText(result.liveViewEnabled === true ? '已开启：任务执行时系统状态栏胶囊/通知中心会显示进度（需系统实况窗开关已打开）。' : '已关闭实况窗。');
					} catch (error) {
						setText('实况窗设置保存失败：' + String(error && error.message ? error.message : error));
					} finally {
						setLvBusy(false);
					}
				};
				const runOcr = () => {
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge === null || typeof bridge !== 'object' || typeof bridge.platformOcrStart !== 'function') {
						setText('当前设备不支持图片文字识别');
						return;
					}
					if (!ocrPage.current) { setText('识别通道未就绪'); return; }
					const id = ++ocrSeq.current;
					setOcrBusy(true);
					setOcrText('');
					setText('');
					try {
						const accepted = bridge.platformOcrStart(id, ocrPage.current);
						if (accepted !== 'ok') { setOcrBusy(false); setText('识别未启动，可重试'); }
					} catch (error) {
						setOcrBusy(false);
						setText('识别失败：' + String(error && error.message ? error.message : error));
					}
				};
				const copyOcr = () => {
					if (ocrText.length === 0) return;
					try {
						if (typeof navigator !== 'undefined' && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
							void navigator.clipboard.writeText(ocrText);
							setText('已复制识别结果');
							return;
						}
					} catch (_) { /* fallback */ }
					try {
						const area = document.createElement('textarea');
						area.value = ocrText;
						document.body.appendChild(area);
						area.select();
						document.execCommand('copy');
						document.body.removeChild(area);
						setText('已复制识别结果');
					} catch (_) { setText('复制失败，请手动选择文本'); }
				};
				const toggle = async () => {
					if (busy) return;
					setBusy(true);
					setText('');
					try {
						const next = !enabled;
						const response = await fetch('/dshm-floating/api/settings', {
							method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: next })
						});
						let result = null;
						try { result = await response.json(); } catch (_) { result = null; }
						if (!response.ok || !result || result.ok !== true) throw new Error(String((result && result.error) || ('HTTP ' + response.status)));
						setEnabled(result.enabled === true);
						setText(result.enabled === true ? '已开启：返回桌面或切到其他应用后，闪控球会显示任务状态。' : '已关闭悬浮球。');
					} catch (error) {
						setText('开关保存失败：' + String(error && error.message ? error.message : error));
					} finally {
						setBusy(false);
					}
				};
				const phaseText = phase === 'waiting' ? '有待授权操作' : phase === 'running' ? '任务执行中' : phase === 'done' ? '刚完成一个任务' : '空闲';
				const openRecoveryMode = () => {
					try {
						const bridge = globalThis.__DSHM_BRIDGES__;
						if (bridge !== null && typeof bridge === 'object' && typeof bridge.openRecoveryPanel === 'function') {
							const opened = bridge.openRecoveryPanel();
							if (opened === true) { setText(''); return; }
						}
						setText('当前界面无法打开恢复模式；可使用桌面「恢复模式」快捷方式。');
					} catch (error) {
						setText('打开恢复模式失败：' + String(error && error.message ? error.message : error));
					}
				};
				const colorInput = (kind, value, title) => jsx('input', {
					type: 'text', value, maxLength: 7, title,
					className: 'dshm-input dshm-inputCode', 'aria-label': title,
					onChange: (event) => {
						const v = String(event && event.target ? event.target.value : '');
						if (/^#[0-9a-fA-F]{6}$/.test(v)) void saveColor(kind, v);
					},
				});
				let form = '';
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					if (bridge !== null && typeof bridge === 'object' && typeof bridge.platformForm === 'function') {
						form = String(bridge.platformForm() || '');
					}
				} catch (_) { form = ''; }
				const showLiveView = form === 'phone' || form === 'tablet' || form === 'foldable';
				const displayRows = [
					HRow({
						title: '悬浮球',
						desc: '在其他应用上方显示任务状态',
						checked: enabled,
						trailing: HSwitch({ on: enabled, disabled: busy }),
						disabled: busy,
						onClick: toggle,
					}),
					...(showLiveView ? [HRow({
						title: '实况窗',
						desc: '任务执行时在状态栏胶囊/通知中心显示进度；点击回到 DSHM（需系统实况窗开关已打开）',
						checked: liveView,
						trailing: HSwitch({ on: liveView, disabled: lvBusy }),
						disabled: lvBusy,
						onClick: () => { void saveLiveView(!liveView); },
					})] : []),
					HRow({
						title: '会话防截屏',
						desc: '截屏与录屏显示黑屏',
						checked: privacy,
						trailing: HSwitch({ on: privacy }),
						onClick: () => { void savePrivacy(!privacy); },
					}),
				];
				return jsx('section', { className: 'dshm-page' },
					jsx('div', { className: 'dshm-pageInner' },
						jsx('header', { className: 'dshm-pageHead' },
							jsx('h1', { className: 'dshm-pageTitle' }, '鸿蒙特性设置')),
						HCard({
							title: '运行状态',
							children: [
								jsx('div', { className: 'dshm-block' },
									jsx('div', { className: 'dshm-subTitle' }, title),
									jsx('p', { className: 'dshm-rowDesc' },
										phaseText + ' · 执行中 ' + running + ' · 待授权 ' + waiting),
									content.length > 0
										? jsx('p', { className: 'dshm-hint', style: { marginTop: 4 } }, content)
										: null),
								transferRow(transfer)
							],
						}),
						jsx(CloudSyncSection, null),
						HCard({
							title: '恢复模式',
							children: [
								jsx('div', { className: 'dshm-block' },
									jsx('div', { className: 'dshm-subTitle' }, '本地修复（不启动 Host）'),
									jsx('p', { className: 'dshm-rowDesc' }, '打开原生恢复页：回滚核心、禁用最近插件、恢复上次可用配置/检查点、安全模式与导出诊断。'),
									jsx('div', { style: { marginTop: 10 } },
										HButton({ onClick: openRecoveryMode }, '打开恢复模式')))
							],
						}),
						HCard({
							title: '显示',
							children: displayRows,
						}),
						HCard({
							title: '外观',
							children: [
								jsx('div', { className: 'dshm-block' },
									jsx('div', { className: 'dshm-subTitle' }, '背景色'),
									jsx('div', { className: 'dshm-swatches' },
										...BG_SWATCHES.map((color) => swatch('bgColor', color, bgColor)),
										colorInput('bgColor', bgColor, '背景色（#RRGGBB）')),
									jsx('div', { className: 'dshm-subTitle dshm-subGap' }, '文字色'),
									jsx('div', { className: 'dshm-swatches' },
										...FG_SWATCHES.map((color) => swatch('fgColor', color, fgColor)),
										colorInput('fgColor', fgColor, '文字色（#RRGGBB）')),
									jsx('div', { className: 'dshm-subTitle dshm-subGap' }, '透明度'),
									jsx('div', { className: 'dshm-rangeRow' },
										jsx('input', {
											type: 'range', min: '10', max: '100', step: '5',
											value: String(opacity), 'aria-label': '透明度', className: 'dshm-range',
											onChange: (event) => { void saveOpacity(event && event.target ? event.target.value : 100); },
										}),
										jsx('span', { className: 'dshm-rangeValue' }, opacity + '%')))
							],
						}),
						HCard({
							title: '工具',
							children: [
								jsx('div', { className: 'dshm-block' },
									jsx('div', { className: 'dshm-subTitle' }, '图片文字识别'),
									jsx('p', { className: 'dshm-rowDesc' }, '端侧识别，不上传'),
									jsx('div', { style: { marginTop: 10 } },
										HButton({ disabled: ocrBusy, onClick: runOcr }, ocrBusy ? '正在识别…' : '选择图片')),
									ocrText.length > 0 ? jsx('div', { style: { marginTop: 10 } },
										jsx('textarea', { readOnly: true, value: ocrText, className: 'dshm-textarea', 'aria-label': '识别结果' }),
										jsx('div', { style: { marginTop: 8 } },
											HButton({ variant: 'secondary', onClick: copyOcr }, '复制'))) : null)
							],
						}),
						text.length > 0
							? jsx('p', { className: 'dshm-hint', style: { padding: '0 2px' }, role: 'status' }, text)
							: null
					)
				);
			}

			/** 侧栏图标：与官方面板同等粗细的 24 网格线性 SVG，跟随当前文字颜色。 */
			function PanelGlyph(kind, size) {
				const px = Number(size) > 0 ? Number(size) : 16;
				const common = {
					width: px, height: px, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
					strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
					style: { display: 'block' },
				};
				if (kind === 'device') {
					return jsx('svg', common,
						jsx('rect', { x: 2.5, y: 4, width: 14, height: 10, rx: 2 }),
						jsx('path', { d: 'M6.5 18h5M9 14v4' }),
						jsx('rect', { x: 17, y: 8, width: 4.5, height: 10, rx: 1.2 }));
				}
				if (kind === 'style') {
					return jsx('svg', common,
						jsx('path', { d: 'M4 7h9M4 12h16M4 17h6' }),
						jsx('circle', { cx: 16, cy: 7, r: 2 }),
						jsx('circle', { cx: 13, cy: 17, r: 2 }));
				}
				return jsx('svg', common,
					jsx('path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }),
					jsx('path', { d: 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z' }));
			}
			const registerFloating = () => {
				ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'dshm-floating-ball' }, FloatingPanel)), PKG + ': floating main');
				ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'dshm-floating-ball', order: 3, label: () => '鸿蒙特性设置' }, ({ size, active }) => {
					void active;
					return PanelGlyph('features', size);
				})), PKG + ': floating sidebar');
			};
			registerFloating();

			const readForm = () => {
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					const form = bridge !== null && typeof bridge === 'object'
						&& typeof bridge.platformForm === 'function' ? bridge.platformForm() : '';
					return typeof form === 'string' ? form : '';
				} catch (_) { return ''; }
			};
			// 移动端实时操控（MOSS伴随）只在非桌面形态注册；PC/2in1 走原生伴随浮窗，避免 404 轮询。
			if (readForm() !== 'desktop') {
				ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
					name: 'sidebar.footer.action', id: 'dshm-realtime', order: 1,
				}, RealtimeFooter)), PKG + ': realtime footer');
			}
			// MOSS伴随：PC/2in1 走原生伴随浮窗；移动端只有一个独立入口——侧栏「实时操控」已改名 MOSS伴随。
			if (readForm() === 'desktop') {
				ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
					name: 'sidebar.footer.action', id: 'dshm-companion', order: 0,
				}, CompanionFooter)), PKG + ': companion footer');
			}

			const registerControl = () => {
				if (controlRegistered) return;
				controlRegistered = true;
				ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: CONTROL_ID }, ControlPanel)), PKG + ': control main');
				ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: CONTROL_ID, order: 2, label: () => '设备与连接' }, ({ size, active }) => {
					void active;
					return PanelGlyph('device', size);
				})), PKG + ': control sidebar');
			};
			const shellSupportsControl = () => {
				try {
					const bridge = globalThis.__DSHM_BRIDGES__;
					return bridge !== null && typeof bridge === 'object'
						&& typeof bridge.deviceControlDiscover === 'function';
				} catch (_) { return false; }
			};
			const mobile = (form) => form === 'phone' || form === 'foldable';
			// 三端统一入口：桌面/平板也需要“远程连接”，所以不再按形态闸门注册。
			registerControl();
			ctx.effect(() => {
				if (typeof window.addEventListener !== 'function') return;
				const receive = (event) => {
					if (event.defaultPrevented || !event.cancelable) return;
					const { path, name } = event.detail || {};
					if (typeof path !== 'string' || !path.startsWith('/') || path.length > 4096 ||
						/[\\\x00-\x1f\x7f%?#\u202a-\u202e\u2066-\u2069]/.test(path) ||
						path.slice(1).split('/').some(part => !part || part === '.' || part === '..') ||
						name !== path.slice(path.lastIndexOf('/') + 1) || !/\.(docx?|pptx?|xlsx?|od[stp]|csv)$/i.test(name)) return;
					try {
						if (ctx.layout.selectPanel(CONTROL_ID) === false) return;
					} catch { return; }
					event.preventDefault();
					selectOffice({ name, path, visible: path.startsWith('/storage/Users/currentUser/') });
				};
				window.addEventListener('dshm-office-pc', receive);
				return () => window.removeEventListener('dshm-office-pc', receive);
			}, PKG + ': office pc');
		}

		const inject = ['slots', 'layout', 'sessions'];
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
