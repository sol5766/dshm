#!/usr/bin/env node
/**
 * 门禁：动态反馈播报语义与 QueueDock 动作钮 hover/禁用态（2026-12-16 第 4 轮 任务 3）。
 *
 * 真源（dsh-core-0.3.0-rc.2+dshm.40）：
 *   · dsh-client-ui-primitives/src/client/Toast.tsx:75-83
 *       Toast 根 `<div role="alert">` → 原生 Toast 进入时打断式播报（assertive）。
 *   · dsh-client-ui-conversation/src/client/queue/QueueDock.tsx:206,377
 *       `<span className={css.status} role="status">{t('queue.sending')}</span>` → 原生 Sending() 出现时不打断播报（polite）。
 *   · dsh-client-ui-account-notifications/src/client/AccountNotifications.tsx:167-170
 *       `<div role="status" className={css.copy}>` → 原生通知文案出现时不打断播报（polite）。
 *   · dsh-client-ui-conversation/src/client/queue/QueueDock.module.css:219-248
 *       `.action` 28×28 / border-radius 999px / 透明底；
 *       `:hover:not(:disabled)` background interactive-bg-hover（desktop_surface_hover）；
 *       `:disabled` opacity .45。
 *
 * 平台说明：本仓库 SDK（compatibleSdkVersion 6.1.0(23)）的 ArkUI CommonMethod 不存在
 * `accessibilityLiveRegion` 属性与 `AccessibilityLiveRegion` 枚举（devecocli check arkts 报错），
 * 因此使用 @kit.AccessibilityKit 的官方动态播报事件：
 *   · assertive ↔ accessibility.EventInfo('announceForAccessibility', ...)
 *   · polite    ↔ accessibility.EventInfo('announceForAccessibilityNotInterrupt', ...)
 * 两者均带 textAnnouncedForAccessibility / textResourceAnnouncedForAccessibility。
 *
 * 用法：node tools/check-live-regions.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  queue: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
  toast: 'entry/src/main/ets/desktop/DesktopSessionFeedbackToast.ets',
  notice: 'entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets',
};

function sliceUntil(text, anchor, stopAnchors) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = text.length;
  for (const stop of stopAnchors) {
    const next = text.indexOf(stop, at + anchor.length);
    if (next >= 0 && next < end) { end = next; }
  }
  return text.slice(at, end);
}

function countOf(text, needle) {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at < 0) { return count; }
    count += 1;
    from = at + needle.length;
  }
}

export function judge(sources) {
  const problems = [];
  const { queue, toast, notice } = sources;

  /* ── 1. Toast：进入时断言式播报（Toast.tsx:75-83 role="alert"） ── */
  const toastTail = sliceUntil(toast, 'build() {', ['\n}']);
  if (toastTail.length === 0) {
    problems.push('找不到 DesktopSessionFeedbackToast.build');
  } else {
    if (!/\.accessibilityGroup\(true\)/.test(toastTail) ||
      !/\.accessibilityText\(this\.messageText\(\)\)/.test(toastTail) ||
      !/\.opacity\(this\.noticeOpacity\)/.test(toastTail) ||
      !/\.hitTestBehavior\(HitTestMode\.None\)/.test(toastTail)) {
      problems.push('反馈 Toast 的 accessibilityGroup/accessibilityText/opacity/穿透被回退');
    }
    if (!/'desktopSessionFeedbackWarning'/.test(toastTail) || !/'desktopSessionFeedbackRecorded'/.test(toastTail)) {
      problems.push('反馈 Toast 的警告/记录键被回退');
    }
  }
  if (!/import \{ accessibility \} from '@kit\.AccessibilityKit';/.test(toast)) {
    problems.push('反馈 Toast 未引入 @kit.AccessibilityKit（动态播报 API）');
  }
  const toastAppear = sliceUntil(toast, 'aboutToAppear(): void {', ['\n  }']);
  if (!/this\.announceFeedback\(\);/.test(toastAppear)) {
    problems.push('反馈 Toast 的 aboutToAppear 未触发 announceFeedback()（新 Toast 出现不播报）');
  }
  const toastAnnounce = sliceUntil(toast, 'private announceFeedback(): void {', ['\n  private ']);
  if (toastAnnounce.length === 0) {
    problems.push('找不到 Toast.announceFeedback');
  } else {
    if (!/new accessibility\.EventInfo\('announceForAccessibility',/.test(toastAnnounce)) {
      problems.push('反馈 Toast 播报类型不是 announceForAccessibility（assertive ↔ role="alert"）');
    }
    if (/announceForAccessibilityNotInterrupt/.test(toastAnnounce)) {
      problems.push('反馈 Toast 不得用不打断播报（应为 assertive announceForAccessibility）');
    }
    if (!/context\.applicationInfo\.name/.test(toastAnnounce)) {
      problems.push('反馈 Toast 播报事件缺少 bundleName（context.applicationInfo.name）');
    }
    if (!/event\.textAnnouncedForAccessibility = text;/.test(toastAnnounce)) {
      problems.push('反馈 Toast 播报事件未带 textAnnouncedForAccessibility 文案');
    }
    if (!/accessibility\.sendAccessibilityEvent\(event\)/.test(toastAnnounce)) {
      problems.push('反馈 Toast 未调用 accessibility.sendAccessibilityEvent(event)');
    }
    if (countOf(toastAnnounce, 'EventInfo(') !== 1) {
      problems.push('反馈 Toast 播报事件数量不是 1');
    }
  }
  if (/accessibilityLiveRegion\s*\(/.test(toast)) {
    problems.push('反馈 Toast 使用了 SDK 不存在的 accessibilityLiveRegion 属性（无法编译）');
  }

  /* ── 2. QueueDock Sending()：出现时 polite 播报（QueueDock.tsx:206,377 role="status"） ── */
  if (!/import \{ accessibility \} from '@kit\.AccessibilityKit';/.test(queue)) {
    problems.push('QueueDock 未引入 @kit.AccessibilityKit（动态播报 API）');
  }
  const sending = sliceUntil(queue, 'private Sending() {', ['\n  @Builder', '\n  private Preview']);
  if (sending.length === 0) {
    problems.push('找不到 QueueDock.Sending');
  } else {
    if (!/Text\(\$r\('app\.string\.desktop_queue_sending'\)\)/.test(sending)) {
      problems.push('QueueDock.Sending 的发送中文案被回退');
    }
    if (!/\.key\('desktopQueueSending'\)\.maxLines\(1\)/.test(sending)) {
      problems.push('QueueDock.Sending 的 key/单行设置被回退');
    }
    if (!/\.onAppear\(\(\): void => \{ this\.announceSending\(\); \}\)/.test(sending)) {
      problems.push('QueueDock.Sending 出现时未触发 announceSending() 播报');
    }
  }
  const queueAnnounce = sliceUntil(queue, 'private announceSending(): void {', ['\n  @Builder']);
  if (queueAnnounce.length === 0) {
    problems.push('找不到 QueueDock.announceSending');
  } else {
    if (!/new accessibility\.EventInfo\('announceForAccessibilityNotInterrupt',/.test(queueAnnounce)) {
      problems.push('QueueDock Sending 播报类型不是 announceForAccessibilityNotInterrupt（polite ↔ role="status"）');
    }
    if (/EventInfo\('announceForAccessibility',/.test(queueAnnounce)) {
      problems.push('QueueDock Sending 不得用打断式 announceForAccessibility（应为 polite）');
    }
    if (!/context\.applicationInfo\.name/.test(queueAnnounce)) {
      problems.push('QueueDock Sending 播报事件缺少 bundleName（context.applicationInfo.name）');
    }
    if (!/event\.textResourceAnnouncedForAccessibility = \$r\('app\.string\.desktop_queue_sending'\);/.test(queueAnnounce)) {
      problems.push('QueueDock Sending 播报事件未带 desktop_queue_sending 资源文案');
    }
    if (!/accessibility\.sendAccessibilityEvent\(event\)/.test(queueAnnounce)) {
      problems.push('QueueDock Sending 未调用 accessibility.sendAccessibilityEvent(event)');
    }
    if (countOf(queueAnnounce, 'EventInfo(') !== 1) {
      problems.push('QueueDock Sending 播报事件数量不是 1');
    }
  }
  if (/accessibilityLiveRegion\s*\(/.test(queue)) {
    problems.push('QueueDock 使用了 SDK 不存在的 accessibilityLiveRegion 属性（无法编译）');
  }

  /* ── 3. QueueDock Action()：28×28 圆形 + hover wash + 禁用 .45（QueueDock.module.css:219-248） ── */
  const action = sliceUntil(queue, 'private Action(', ['\n  @Builder']);
  if (action.length === 0) {
    problems.push('找不到 QueueDock.Action');
  } else {
    if (!/Button\(\{ type: ButtonType\.Circle, buttonStyle: ButtonStyleMode\.TEXTUAL \}\)/.test(action)) {
      problems.push('QueueDock.Action 不再是圆形文本按钮（QueueDock.module.css:219-232）');
    }
    if (!/\.key\(key\)\.width\(28\)\.height\(28\)\.padding\(0\)\.(?:focusBox\([^()]*\(\)\)\.)?focusOnTouch\(false\)/.test(action)) {
      problems.push('QueueDock.Action 的 28×28 / padding 0 / focusOnTouch(false) 度量回退');
    }
    if (!/\.accessibilityText\(label\)\.enabled\(enabled && !this\.working\)/.test(action)) {
      problems.push('QueueDock.Action 的无障碍标签或 .enabled(enabled && !this.working) 行为被回退');
    }
    if (!/\.hoverEffect\(HoverEffect\.None\)/.test(action) || /hoverEffect\(HoverEffect\.Auto\)/.test(action)) {
      problems.push('QueueDock.Action 必须关闭系统 hoverEffect（HoverEffect.None），避免叠加系统高亮');
    }
    if (!/\.onHover\(/.test(action)) {
      problems.push('QueueDock.Action 缺少 onHover 状态切换（QueueDock.module.css:234-238）');
    }
    if (!/\.backgroundColor\(this\.hoveredAction === key && enabled && !this\.working \?\s*\n?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(action)) {
      problems.push('QueueDock.Action 的 hover 背景不是仅悬停且可用时铺 desktop_surface_hover（否则透明）');
    }
    if (/\.opacity\(/.test(action)) {
      problems.push('QueueDock.Action 禁用态已由 .enabled(false) 原生单层灰化，不得再叠 .opacity（双重变暗）');
    }
  }
  if (!/@State private hoveredAction: string = '';/.test(queue)) {
    problems.push('QueueDock 缺少 hoveredAction 状态声明（动作钮 hover 无法刷新）');
  }
  if (!/this\.hoveredAction = '';/.test(queue)) {
    problems.push('QueueDock 的 hoveredAction 没有清理路径');
  }

  /* ── 4. 保留折叠头与动作标签/折叠逻辑（不回退） ── */
  const header = sliceUntil(queue, ".key('desktopQueueToggle')", ['\n      }']);
  if (header.length === 0) {
    problems.push('找不到队列坞折叠头 desktopQueueToggle');
  } else {
    if (!/\.width\('100%'\)\.height\(36\)\.padding\(\{ left: 12, right: 12 \}\)/.test(header)) {
      problems.push('队列坞折叠头度量回退（36 高 / padding 0 12）');
    }
    if (!/\.accessibilityText\(\$r\('app\.string\.desktop_queue_count', this\.rows\.length\)\)/.test(header)) {
      problems.push('队列坞折叠头 accessibilityText 被移除');
    }
    if (!/\.accessibilityStateDescription\(this\.listVisible\(\) \? \$r\('app\.string\.desktop_queue_expanded'\) :\s*\n?\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(header)) {
      problems.push('队列坞折叠头 accessibilityStateDescription 被移除');
    }
    if (!/\.onClick\(\(\): void => \{ this\.expanded = !this\.expanded; \}\)/.test(header)) {
      problems.push('队列坞折叠头展开/折叠 onClick 被回退');
    }
    if (!/\.enabled\(!this\.interactionActive\(\)\)/.test(header)) {
      problems.push('队列坞折叠头交互期禁用逻辑被回退');
    }
  }
  for (const [label, re] of [
    ['保存钮 desktopQueueSave', /'desktopQueueSave'/],
    ['取消钮 desktopQueueCancel', /'desktopQueueCancel'/],
    ['编辑钮 desktopQueueEdit-', /'desktopQueueEdit-' \+ row\.id/],
    ['删除钮 desktopQueueRemove-', /'desktopQueueRemove-' \+ row\.id/],
    ['插队钮 desktopQueueSteer-', /'desktopQueueSteer-' \+ row\.id/],
  ]) {
    if (!re.test(queue)) { problems.push('QueueDock 回退：' + label); }
  }

  /* ── 5. AccountNoticeCard：通知文案出现时 polite 播报（AccountNotifications.tsx:167-170 role="status"） ── */
  if (!/import \{ accessibility \} from '@kit\.AccessibilityKit';/.test(notice)) {
    problems.push('AccountNoticeCard 未引入 @kit.AccessibilityKit（动态播报 API）');
  }
  const noticeAnnounce = sliceUntil(notice, 'private announceNotice(): void {', ['\n  private ']);
  if (noticeAnnounce.length === 0) {
    problems.push('找不到 AccountNoticeCard.announceNotice');
  } else {
    if (!/new accessibility\.EventInfo\('announceForAccessibilityNotInterrupt',/.test(noticeAnnounce)) {
      problems.push('AccountNotice 播报类型不是 announceForAccessibilityNotInterrupt（polite ↔ role="status"）');
    }
    if (/EventInfo\('announceForAccessibility',/.test(noticeAnnounce)) {
      problems.push('AccountNotice 不得用打断式 announceForAccessibility（应为 polite）');
    }
    if (!/context\.applicationInfo\.name/.test(noticeAnnounce)) {
      problems.push('AccountNotice 播报事件缺少 bundleName（context.applicationInfo.name）');
    }
    if (!/this\.notice\.title \+ ' ' \+ this\.notice\.body/.test(noticeAnnounce)) {
      problems.push('AccountNotice 播报文案未覆盖标题与正文');
    }
    if (!/event\.textAnnouncedForAccessibility = text;/.test(noticeAnnounce)) {
      problems.push('AccountNotice 播报事件未带 textAnnouncedForAccessibility 文案');
    }
    if (!/accessibility\.sendAccessibilityEvent\(event\)/.test(noticeAnnounce)) {
      problems.push('AccountNotice 未调用 accessibility.sendAccessibilityEvent(event)');
    }
    if (countOf(noticeAnnounce, 'EventInfo(') !== 1) {
      problems.push('AccountNotice 播报事件数量不是 1');
    }
  }
  const noticeVisible = sliceUntil(notice, 'private onVisibility(shown: boolean): void {', ['\n  build() {']);
  if (noticeVisible.length === 0) {
    problems.push('找不到 AccountNoticeCard.onVisibility');
  } else {
    if (!/if \(this\.announcedId !== this\.notice\.id\) \{\s*\n\s*this\.announcedId = this\.notice\.id;\s*\n\s*this\.announceNotice\(\);/.test(noticeVisible)) {
      problems.push('AccountNotice 未在可见且新通知时触发一次 announceNotice()（或缺少去重）');
    }
    if (!/\.postFrameCallback\(new StartupFrameCallback\(\(\): void => \{\s*\n\s*if \(this\.visible\) \{ this\.onDisplayed\(this\.notice\.id\); \}/.test(noticeVisible)) {
      problems.push('AccountNotice 的 onDisplayed 可见上报被回退');
    }
  }
  if (/accessibilityLiveRegion\s*\(/.test(notice)) {
    problems.push('AccountNoticeCard 使用了 SDK 不存在的 accessibilityLiveRegion 属性（无法编译）');
  }
  const noticeCopy = sliceUntil(notice, ".key('desktopAccountNotice')", [
    '\n      // WebUI AccountNotifications.module.css:15-16',
    '\n      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {',
  ]);
  if (noticeCopy.length === 0) {
    problems.push('找不到 AccountNotice 文案容器 desktopAccountNotice');
  } else if (!/\.onVisibleAreaChange\(\[0\], \(visible: boolean\): void => \{ this\.onVisibility\(visible\); \}\)/.test(noticeCopy)) {
    problems.push('AccountNotice 的可见区域回调被回退');
  }
  for (const [label, re] of [
    ['标题键 desktopAccountNoticeTitle', /\.key\('desktopAccountNoticeTitle'\)/],
    ['正文键 desktopAccountNoticeBody', /\.key\('desktopAccountNoticeBody'\)/],
    ['关闭钮 desktopAccountNoticeClose', /\.key\('desktopAccountNoticeClose'\)/],
  ]) {
    if (!re.test(notice)) { problems.push('AccountNotice 回退：' + label); }
  }

  return problems;
}

export function loadSources(root = ROOT) {
  return {
    queue: readFileSync(join(root, FILES.queue), 'utf8'),
    toast: readFileSync(join(root, FILES.toast), 'utf8'),
    notice: readFileSync(join(root, FILES.notice), 'utf8'),
  };
}

function mutate(sources, file, from, to) {
  assert.ok(sources[file].includes(from), `变异锚点不存在：${file} :: ${from}`);
  return { ...sources, [file]: sources[file].replace(from, to) };
}

function selfTest(sources) {
  const arms = [
    ['Toast aboutToAppear 丢掉播报', () => mutate(sources, 'toast',
      'this.updateToastMaxWidth();\n    this.announceFeedback();',
      'this.updateToastMaxWidth();')],
    ['Toast 播报降级为不打断（polite）', () => mutate(sources, 'toast',
      "new accessibility.EventInfo('announceForAccessibility',",
      "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',")],
    ['Toast 丢掉 accessibilityGroup', () => mutate(sources, 'toast',
      '.accessibilityGroup(true)', '')],
    ['Toast 重新引入 SDK 不存在的 accessibilityLiveRegion', () => mutate(sources, 'toast',
      '.accessibilityGroup(true)',
      '.accessibilityGroup(true).accessibilityLiveRegion(AccessibilityLiveRegion.ASSERTIVE)')],
    ['Queue Sending 丢掉 onAppear 播报', () => mutate(sources, 'queue',
      '\n      .onAppear((): void => { this.announceSending(); })', '')],
    ['Queue Sending 播报升级为打断（assertive）', () => mutate(sources, 'queue',
      "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',",
      "new accessibility.EventInfo('announceForAccessibility',")],
    ['Queue Action hoverEffect 回 Auto', () => mutate(sources, 'queue',
      '.hoverEffect(HoverEffect.None)\n  }', '.hoverEffect(HoverEffect.Auto)\n  }')],
    ['Queue Action 丢掉 onHover', () => mutate(sources, 'queue',
      "      .onHover((hovered: boolean): void => {\n        if (hovered) {\n          if (enabled && !this.working) { this.hoveredAction = key; }\n        } else if (this.hoveredAction === key) {\n          this.hoveredAction = '';\n        }\n      })\n",
      '')],
    ['Queue Action hover 底回透明', () => mutate(sources, 'queue',
      "$r('app.color.desktop_surface_hover')", 'Color.Transparent')],
    ['Queue Action hover 不再门控可用态', () => mutate(sources, 'queue',
      'this.hoveredAction === key && enabled && !this.working ?',
      'this.hoveredAction === key ?')],
    ['Queue Action 叠禁用透明度 .45（双重变暗）', () => mutate(sources, 'queue',
      '.accessibilityText(label).enabled(enabled && !this.working).onClick(action)',
      '.accessibilityText(label).enabled(enabled && !this.working).onClick(action)\n      .opacity(enabled && !this.working ? 1 : 0.45)')],
    ['Queue Action 叠禁用透明度 0.4（双重变暗）', () => mutate(sources, 'queue',
      '.accessibilityText(label).enabled(enabled && !this.working).onClick(action)',
      '.accessibilityText(label).enabled(enabled && !this.working).onClick(action)\n      .opacity(enabled && !this.working ? 1 : 0.4)')],
    ['Queue Action 丢掉 enabled 行为', () => mutate(sources, 'queue',
      '.accessibilityText(label).enabled(enabled && !this.working)',
      '.accessibilityText(label).enabled(true)')],
    ['Queue Action 度量回 24', () => mutate(sources, 'queue',
      '.key(key).width(28).height(28)', '.key(key).width(24).height(24)')],
    ['Queue 折叠头丢掉 accessibilityText', () => mutate(sources, 'queue',
      "          .accessibilityText($r('app.string.desktop_queue_count', this.rows.length))\n", '')],
    ['Queue 折叠头丢掉 accessibilityStateDescription', () => mutate(sources, 'queue',
      "          .accessibilityStateDescription(this.listVisible() ? $r('app.string.desktop_queue_expanded') :\n            $r('app.string.desktop_queue_collapsed'))\n", '')],
    ['AccountNotice 丢掉可见时播报', () => mutate(sources, 'notice',
      '        this.announceNotice();\n', '')],
    ['AccountNotice 播报升级为打断（assertive）', () => mutate(sources, 'notice',
      "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',",
      "new accessibility.EventInfo('announceForAccessibility',")],
    ['AccountNotice 丢掉通知 id 去重', () => mutate(sources, 'notice',
      'if (this.announcedId !== this.notice.id) {', 'if (true) {')],
    ['AccountNotice 丢掉正文键', () => mutate(sources, 'notice',
      ".key('desktopAccountNoticeBody')", '')],
  ];
  let bad = 0;
  for (const [name, run] of arms) {
    const problems = judge(run());
    console.log(`  ${problems.length ? '通过' : '失败'}：${name}（${problems.length} 项命中）`);
    if (!problems.length) { bad++; }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== 动态反馈播报语义 / QueueDock 动作 hover 与禁用态 ==');
  for (const problem of problems) { console.error('失败：' + problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：Toast assertive 播报、Queue Sending polite 播报、AccountNotice polite 播报、'
    + 'Queue Action hover wash + 禁用原生单层 + 28×28 与折叠头语义均已对齐。');
}