/**
 * P1.1 · 命令面板物理键盘焦点工程修复（R211 离线静态契约）。
 *
 * 存在理由：
 *   随包 WebUI 的加号/斜杠菜单由输入卡持有焦点，方向键 / Enter / Escape / Tab 在菜单内闭环；
 *   原生 ArkUI 此前根 Column/List 未挂容器级 onKeyEvent，行按钮持有焦点后按键回落输入卡，
 *   弹层又只在 model/permission 可聚焦，commands/reference 焦点停在 rootWebArea，
 *   Tab/方向/Enter/Escape 无法在面板内动作（见 docs/PARITY-AND-PLUGIN-GAPS.md R210 补记）。
 *
 * 判据：
 *   C1 根容器可聚焦并挂容器级 onKeyEvent，containerKey 转交既有 onKey（paletteKey）动作；
 *   C2 挂载后首轮焦点调度（定时器 + 轮次守卫），导航后焦点环跟随高亮行；
 *   C3 面板行 / 贡献行可聚焦：稳定焦点 key + 禁用行移出 Tab 序列；
 *   C4 弹层（加号锚点 / 输入卡锚点）均可聚焦，无残留 paletteChoiceFocusable 接线；
 *   C5 窄窗宽度约束保留：minWidth 220、maxWidth 100%（窄视口 320×640 不溢出）。
 *   C6 风险确认首焦对齐原版 acknowledgement checkbox：firstFocusKey 先检查 riskPreset 落
 *      desktopPermissionRiskAck；riskPreset 的 watch 复用 schedulePanelFocus；普通 model/permission
 *      与旧 revision guard 口径不变（R259 窄门禁）。
 *
 * 退出码：0 通过；1 契约失败；3 前置源码缺失。
 * 用法：
 *   node tools/check-palette-keyboard-focus-r211.mjs
 *   node tools/check-palette-keyboard-focus-r211.mjs --self-test   # 合成变异体逐条必须判红
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

const FILES = {
  palette: 'entry/src/main/ets/desktop/DesktopCommandPalette.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets'
};

function loadSource(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** 收集一条判据结果；不满足即记问题。 */
function need(problems, id, condition, message) {
  if (!condition) problems.push(`✗ [${id}] ${message}`);
}

/** 按签名截取结构体方法体（到下一个 `\n  }` 为止）；找不到返回空串。 */
function sliceMethod(text, signature) {
  const start = text.indexOf(signature);
  if (start < 0) return '';
  const end = text.indexOf('\n  }', start + signature.length);
  return end < 0 ? '' : text.slice(start, end + 4);
}

function judge(sources) {
  const problems = [];
  const { palette, pane } = sources;

  // ── C1 根容器容器级键盘兜底 ──────────────────────────────────────────────────
  need(problems, 'C1',
    palette.includes('.focusable(true)\n    .onAppear((): void => { this.schedulePanelFocus(); })'),
    '面板根容器未置为可聚焦（根节点 .focusable(true) 缺失）');
  need(problems, 'C1',
    palette.includes('.onKeyEvent((event: KeyEvent): boolean => this.containerKey(event))'),
    '面板根容器未挂容器级 onKeyEvent（containerKey）');
  need(problems, 'C1',
    palette.includes('private containerKey(event: KeyEvent): boolean {') &&
      palette.includes('const consumed: boolean = this.onKey(event);'),
    'containerKey 未转交既有 onKey（paletteKey）动作，按键动作未收口到父级');

  // ── C2 首轮焦点调度与焦点跟随 ────────────────────────────────────────────────
  const scheduleBody = sliceMethod(palette, 'private schedulePanelFocus(): void');
  need(problems, 'C2',
    scheduleBody.length > 0 &&
      scheduleBody.includes('requestFocus(target)') &&
      scheduleBody.includes('this.focusRevision !== revision'),
    '面板挂载后首轮焦点调度缺失（schedulePanelFocus / requestFocus / 轮次守卫不全）');
  need(problems, 'C2',
    palette.includes('private focusHighlightedRow(): void') &&
      palette.includes('private rowFocusKey(index: number): string') &&
      palette.includes("'desktopPaletteChoice-' + index") &&
      palette.includes("'desktopSlashOption-' + row.id"),
    '高亮行焦点映射缺失：rowFocusKey / focusHighlightedRow 或行焦点 key 不稳定');

  // ── C3 面板行 / 贡献行可聚焦 ────────────────────────────────────────────────
  need(problems, 'C3',
    palette.includes(".key('desktopSlashOption-' + row.id)") &&
      palette.includes('.enabled(row.disabled !== true).focusable(row.disabled !== true)'),
    '命令 / 贡献行未按禁用态移出 Tab 序列（focusable 守卫缺失）');
  need(problems, 'C3',
    palette.includes(".key('desktopPaletteChoice-' + index)") &&
      palette.includes('.focusOnTouch(false).focusable(true).focusBox(desktopFocusBox())'),
    '引用候选行未显式可聚焦（focusable(true) 缺失）');

  // ── C4 弹层可聚焦接线 ──────────────────────────────────────────────────────
  const popupFocusableCount = pane.split('focusable: true,').length - 1;
  need(problems, 'C4',
    popupFocusableCount >= 2,
    `两个面板弹层（加号锚点 / 输入卡锚点）必须均可聚焦（当前 ${popupFocusableCount} 处）`);
  need(problems, 'C4',
    !pane.includes('paletteChoiceFocusable'),
    '残留旧的 paletteChoiceFocusable 接线（弹层可聚焦口径已收口为 true）');

  // ── C5 窄窗宽度约束 ────────────────────────────────────────────────────────
  need(problems, 'C5',
    palette.includes('constraintSize({ minWidth: 220, maxWidth: \'100%\' })'),
    '面板窄窗宽度约束缺失（minWidth 220 / maxWidth 100% 被改）');

  // ── C6 风险确认首焦对齐原版 acknowledgement checkbox（R259 窄门禁）─────────────
  const firstFocusBody = sliceMethod(palette, 'private firstFocusKey(): string');
  const riskAckBranch = "if (this.riskPreset) { return 'desktopPermissionRiskAck'; }";
  const modelModeBranch = "if (this.viewMode === 'model' || this.viewMode === 'permission') {";
  const modelSearchReturn = "return this.handheldDevice() ? this.initialRowFocusKey() : 'desktopSlashSearch';";
  const riskAckIndex = firstFocusBody.indexOf(riskAckBranch);
  const modelModeIndex = firstFocusBody.indexOf(modelModeBranch);
  need(problems, 'C6',
    firstFocusBody.length > 0 &&
      riskAckIndex >= 0 &&
      modelModeIndex >= 0 &&
      riskAckIndex < modelModeIndex &&
      palette.includes("Checkbox().key('desktopPermissionRiskAck')"),
    '风险确认首焦未先检查 riskPreset 落 acknowledgement 勾选框（desktopPermissionRiskAck 缺失或顺序被改）');
  need(problems, 'C6',
    palette.includes("@Prop @Watch('onRiskPresetChanged') riskPreset: string = '';") &&
      sliceMethod(palette, 'private onRiskPresetChanged(): void').includes('this.schedulePanelFocus();') &&
      !sliceMethod(palette, 'private onRiskPresetChanged(): void').includes('requestFocus('),
    'riskPreset 的 watch 未复用现有 schedulePanelFocus（或另起了一套焦点调度）');
  need(problems, 'C6',
    firstFocusBody.includes(modelModeBranch) &&
      firstFocusBody.includes(modelSearchReturn) &&
      scheduleBody.includes("if (!this.riskPreset && this.viewMode !== 'model' && this.viewMode !== 'permission') { return; }") &&
      scheduleBody.includes('this.focusRevision !== revision'),
    '普通 model/permission 首焦或旧 revision guard / 早退口径被改');

  return problems;
}

// ── 自检：合成变异体必须判红 ──────────────────────────────────────────────────

function selfTestMutations(sources) {
  const mutations = [];
  const push = (name, patch) => { mutations.push({ name, patch }); };

  // ① 根容器摘掉容器级 onKeyEvent：C1 判红。
  push('根容器移除 onKeyEvent(containerKey)', (src) => src.replace(
    '.onKeyEvent((event: KeyEvent): boolean => this.containerKey(event))', ''));

  // ② containerKey 不再转交 onKey：C1 判红。
  push('containerKey 不再转交 onKey 动作', (src) => src.replace(
    'const consumed: boolean = this.onKey(event);', 'const consumed: boolean = false;'));

  // ③ 根容器移除 focusable(true)：C1 判红。
  push('根容器移除 focusable(true)', (src) => src.replace(
    '    .focusable(true)\n    .onAppear((): void => { this.schedulePanelFocus(); })',
    '    .onAppear((): void => { this.schedulePanelFocus(); })'));

  // ④ 命令/贡献行禁用态不再移出 Tab 序列：C3 判红。
  push('贡献行 focusable 守卫被抹掉', (src) => src.replace(
    '.enabled(row.disabled !== true).focusable(row.disabled !== true)',
    '.enabled(row.disabled !== true)'));

  // ⑤ 弹层回退到旧的条件可聚焦接线：C4 判红。
  push('弹层 focusable 回退旧 helper 接线', (src) => src.replaceAll('focusable: true,',
    'focusable: this.paletteChoiceFocusable(),'));

  // ⑥ 首轮焦点调度不再 requestFocus：C2 判红。
  push('schedulePanelFocus 去掉 requestFocus', (src) => {
    const method = sliceMethod(src, 'private schedulePanelFocus(): void');
    if (!method) return src;
    const withoutFocus = method.replace('.requestFocus(target)', '');
    return src.replace(method, () => withoutFocus);
  });

  // ⑦ 风险确认首焦回退到搜索框：C6 判红。
  push('风险确认首焦回退搜索框', (src) => src.replace(
    "if (this.riskPreset) { return 'desktopPermissionRiskAck'; }",
    "if (this.riskPreset) { return 'desktopSlashSearch'; }"));

  const results = [];
  for (const mutation of mutations) {
    const next = { ...sources };
    for (const key of Object.keys(next)) {
      next[key] = mutation.patch(next[key]);
    }
    const problems = judge(next);
    results.push({ name: mutation.name, red: problems.length > 0, problems });
  }
  return results;
}

// ── 入口 ──────────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2));
const missing = Object.entries(FILES).filter(([, file]) => !existsSync(join(ROOT, file))).map(([key]) => key);
if (missing.length > 0) {
  console.error(`✗ 前置源码缺失：${missing.join(', ')}`);
  process.exit(3);
}

const sources = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, loadSource(file)]));
const problems = judge(sources);

for (const problem of problems) console.log(problem);

if (args.has('--self-test')) {
  const results = selfTestMutations(sources);
  let selfFailed = 0;
  for (const result of results) {
    if (!result.red) {
      selfFailed += 1;
      console.log(`✗ 自检变异体未判红：${result.name}`);
    } else {
      console.log(`✓ 自检变异体判红：${result.name}`);
    }
  }
  if (problems.length > 0 || selfFailed > 0) { process.exit(1); }
  console.log(`\nR211 门禁通过：静态 0 问题，自检 ${results.length} 条变异体全部判红`);
  process.exit(0);
}

if (problems.length > 0) { process.exit(1); }
console.log('\nR211 门禁通过：静态 0 问题');
