#!/usr/bin/env node
/**
 * 门禁：两处"续读/限额"接线必须同时成立（本轮落地，防回退）。
 *
 * ① 自动化任务的「新会话准入间隔」提示
 *    WebUI 在 `target === 'new'` 时显示宿主配置的间隔（TaskDetail.tsx:394 + NewSessionLimit.tsx）。
 *    原生补这一行的三个落点必须同时在：读 `schedule/deliveryLimits`、三态渲染、6 条中英文案。
 *    任一处被删掉，用户在原生里就看不到限流原因，而且**不会报错**——只能靠门禁发现。
 *
 * ② 文件文本预览的"滚到底续读"
 *    WebUI 滚到底自动加载下一页（TextPreview.tsx:384-385）。原生此前只有「下一页」按钮。
 *    这里钉两件事：视图侧 `onReachEnd` 回调存在并挂在列表上；面板侧有"到底"保护
 *    （否则末尾正好整页时，续读会取回空页并把正文清空）。
 *
 * 退出码：0 通过；1 有缺失；3 环境受阻。
 *
 * 用法：
 *   node tools/check-desktop-continuation.mjs
 *   node tools/check-desktop-continuation.mjs --self-test
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCommandCatalogInvalidation } from './check-command-catalog-invalidation.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PANE = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';
const CODE = 'entry/src/main/ets/desktop/DesktopFileCodePreview.ets';
const FILES = 'entry/src/main/ets/desktop/DesktopFilesPane.ets';
const IMAGE = 'entry/src/main/ets/desktop/DesktopImageFilePreview.ets';
const COT = 'entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets';
const CONVERSATION = 'entry/src/main/ets/desktop/DesktopConversation.ets';
const WORKSPACE = 'entry/src/main/ets/desktop/DesktopWorkspaceData.ets';
const REASONING = 'entry/src/main/ets/desktop/DesktopReasoningBody.ets';
const REASONING_STRINGS = 'entry/src/main/resources/base/element/desktop_reasoning_translation.json';
const REASONING_STRINGS_EN = 'entry/src/main/resources/en_US/element/desktop_reasoning_translation.json';
const STRINGS = 'entry/src/main/resources/base/element/string.json';
const STRINGS_EN = 'entry/src/main/resources/en_US/element/string.json';

/**
 * 图片预览右键菜单的三项（对齐 WebUI ImageBody.tsx:162-164 的复制/下载/在文件夹显示）。
 * 任一缺失都不会报错，只是菜单少一项 —— 只能靠门禁发现。
 */
const IMAGE_MENU_KEYS = [
  'desktop_file_preview_copy_image',
  'desktop_reference_download',
  'desktop_reference_show_in_folder',
];

const LIMIT_KEYS = [
  'desktop_schedule_limit_minutes',
  'desktop_schedule_limit_hours',
  'desktop_schedule_limit_seconds',
  'desktop_schedule_limit_loading',
  'desktop_schedule_limit_error',
  'desktop_schedule_limit_retry',
];

/** 纯判据：入参是各文件的文本，返回缺失项。自检靠变异这些文本。 */
export function analyze(input) {
  const problems = [];

  // ① 准入间隔
  if (!input.pane.includes('schedule/deliveryLimits')) {
    problems.push(`${PANE}: 没有读 schedule/deliveryLimits`);
  }
  if (!input.pane.includes('private loadDeliveryLimits(')) {
    problems.push(`${PANE}: 缺 loadDeliveryLimits()`);
  }
  if (!input.pane.includes("this.targetKind === 'new'")) {
    problems.push(`${PANE}: 准入间隔没有限定在「每次运行都新建会话」`);
  }
  for (const state of ['desktopScheduleLimitLoading', 'desktopScheduleLimitError', 'desktopScheduleLimitRetry']) {
    if (!input.pane.includes(state)) { problems.push(`${PANE}: 缺三态之一 ${state}`); }
  }
  for (const key of LIMIT_KEYS) {
    if (!input.base.includes(`"${key}"`)) { problems.push(`${STRINGS}: 缺资源键 ${key}`); }
    if (!input.en.includes(`"${key}"`)) { problems.push(`${STRINGS_EN}: 缺资源键 ${key}`); }
  }

  // ② 预览续读
  if (!input.code.includes('onReachEnd')) {
    problems.push(`${CODE}: 缺 onReachEnd 回调`);
  }
  if (!/\.onReachEnd\(\(\): void => \{ this\.onReachEnd\(\); \}\)/.test(input.code)) {
    problems.push(`${CODE}: onReachEnd 没有挂到列表上`);
  }
  if (!input.files.includes('private loadMorePreview(')) {
    problems.push(`${FILES}: 缺 loadMorePreview()`);
  }
  // 用词边界：`previewEndedRemoved` 这类改名也要能判红，不能被子串匹配放过。
  if (!/\bpreviewEnded\b/.test(input.files)) {
    problems.push(`${FILES}: 缺"已经到底"保护（末尾整页时会被空页覆盖）`);
  }
  if (!input.files.includes("onReachEnd: (): void => { this.loadMorePreview(); }")) {
    problems.push(`${FILES}: 面板没有把 onReachEnd 接到续读`);
  }
  // 累计追加：正文累加、首行不变、视图侧增量插入缺一不可，否则会退化成"整页替换/回顶"。
  if (!/\bpreviewText\b/.test(input.files)) { problems.push(`${FILES}: 缺正文累加（previewText）`); }
  if (!/\bpreviewFirst\b/.test(input.files)) { problems.push(`${FILES}: 缺首行保持（previewFirst）`); }
  if (!input.code.includes('append(rows')) { problems.push(`${CODE}: 缺增量追加（append）`); }
  if (!/\blastSource\b/.test(input.code)) { problems.push(`${CODE}: 缺续读识别（lastSource）`); }

  const htmlViewer = input.files.match(/\.key\('desktopHtmlPreviewSource'\)([\s\S]*?)desktopMenuOptions\(/)?.[1] ?? '';
  if (!htmlViewer.includes('.bindMenu([') ||
      !htmlViewer.includes('desktop_html_preview_rendered') || !htmlViewer.includes('desktop_html_preview_source') ||
      !htmlViewer.includes('if (this.sourceHtml) { this.toggleHtmlSource(); }') ||
      !htmlViewer.includes('if (!this.sourceHtml) { this.toggleHtmlSource(); }')) {
    problems.push(FILES + ': 缺少 HTML 查看器菜单或按目标切换的动作');
  }

  // ③ 图片拖出与右键菜单
  if (!input.image.includes('.draggable(this.path.length > 0)')) {
    problems.push(`${IMAGE}: 图片不是可拖出状态（draggable 未按 path 打开）`);
  }
  if (!input.image.includes('.onDragStart(')) {
    problems.push(`${IMAGE}: 缺 onDragStart（拖起来没有载荷）`);
  }
  if (!input.image.includes('new unifiedDataChannel.File()') || /record\.uri = (uriFromPath|dragFileUri)\(this\.path\)/.test(input.image) === false) {
    problems.push(`${IMAGE}: 拖拽载荷不是文件 URI（外部应用收不到文件）`);
  }
  if (!input.image.includes('event.setData(data)') || !input.image.includes('DragResult.DROP_ENABLED')) {
    problems.push(`${IMAGE}: 没有把载荷交给系统（setData / DROP_ENABLED）`);
  }
  if (!input.image.includes('DragResult.DROP_DISABLED')) {
    problems.push(`${IMAGE}: 构造载荷失败时没有置 DROP_DISABLED（会给出空拖拽）`);
  }
  // 左键归拖出，平移只能走触摸：留着 MOUSE 会让拖出与平移互相抢手势。
  if (input.image.includes('allowedTypes([SourceTool.MOUSE])')) {
    problems.push(`${IMAGE}: 平移仍占用鼠标左键（与拖出冲突）`);
  }
  if (!input.image.includes('allowedTypes([SourceTool.Finger])')) {
    problems.push(`${IMAGE}: 平移未限定为触摸（触摸拖不动画布）`);
  }
  /*
   * 拖出的两个真机缺陷回归：
   * ① 预览拿到的是工作区相对路径（裸文件名）⇒ 生成的 URI 丢掉目录层级，接收方报 13900002；
   * ② 载荷没授予读权限 ⇒ 即使 URI 正确，接收方也读不到。
   */
  if (!input.files.includes('path: this.absolutePathOf(')) {
    problems.push(`${FILES}: 预览没有把相对路径解析成绝对路径（拖出会生成不可打开的 URI）`);
  }
  if (!input.image.includes("'file://docs'")) {
    problems.push(`${IMAGE}: 用户目录文件没有用 file://docs 形态的 URI`);
  }
  if (!input.image.includes('UriPermission.READ')) {
    problems.push(`${IMAGE}: 拖拽载荷没有授予读权限（接收方打不开文件）`);
  }
  for (const key of IMAGE_MENU_KEYS) {
    if (!input.image.includes(`app.string.${key}`)) {
      problems.push(`${IMAGE}: 右键菜单缺 ${key}`);
    }
    if (!input.base.includes(`"${key}"`)) {
      problems.push(`${STRINGS}: 缺资源键 ${key}`);
    }
    if (!input.en.includes(`"${key}"`)) {
      problems.push(`${STRINGS_EN}: 缺资源键 ${key}`);
    }
  }

  /*
   * ④ 思考翻译：原生**必须**真的渲染译文。
   *
   * 早前这里误判成"原生不渲染"，还加过一条"仅 WebUI 生效"的说明——那是假阴性：
   * `DesktopReasoningBody` 本来就调 `cotTranslation/translate`，带译文/原文切换、加载态与
   * 失败重试。门禁改为钉住这条渲染链路，并禁止把那条错误说明加回来。
   */
  if (!input.reasoning.includes('cotTranslation/translate')) {
    problems.push(`${REASONING}: 没有调用 cotTranslation/translate（译文渲染链路断了）`);
  }
  if (!input.reasoning.includes('desktop_reasoning_show_translation')) {
    problems.push(`${REASONING}: 缺"显示译文"切换`);
  }
  if (!input.reasoning.includes('desktop_reasoning_translation_retry')) {
    problems.push(`${REASONING}: 缺失败重试入口`);
  }
  for (const key of ['desktop_reasoning_show_translation', 'desktop_reasoning_translation_failed', 'desktop_reasoning_translation_retry']) {
    for (const [label, text] of [['base', input.reasoningBase], ['en_US', input.reasoningEn]]) {
      if (!text.includes(`"${key}"`)) { problems.push(`${label}: 缺资源键 ${key}`); }
    }
  }
  if (input.cot.includes('desktop_cot_translation_native_scope')) {
    problems.push(`${COT}: 仍写着"仅 WebUI 生效"——原生会渲染译文，这句是误导`);
  }

  // ⑤ 预设切换只失效该会话的命令目录；全局 commands/change 才全量失效。
  problems.push(...analyzeCommandCatalogInvalidation({
    conversation: input.conversation,
    workspace: input.workspace,
  }));

  return problems;
}

function collect() {
  const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
  return {
    pane: read(PANE),
    code: read(CODE),
    files: read(FILES),
    image: read(IMAGE),
    cot: read(COT),
    conversation: read(CONVERSATION),
    workspace: read(WORKSPACE),
    reasoning: read(REASONING),
    reasoningBase: read(REASONING_STRINGS),
    reasoningEn: read(REASONING_STRINGS_EN),
    base: read(STRINGS),
    en: read(STRINGS_EN),
  };
}

function selfTest(base) {
  const cases = [
    ['删掉准入间隔的端点读取', (s) => { s.pane = s.pane.split('schedule/deliveryLimits').join('schedule/catalog'); }, 'schedule/deliveryLimits'],
    ['删掉失败态的重试按钮', (s) => { s.pane = s.pane.replace(/desktopScheduleLimitRetry/g, ''); }, 'desktopScheduleLimitRetry'],
    ['删掉英文资源键', (s) => { s.en = s.en.replace(/"desktop_schedule_limit_hours"/, '"desktop_schedule_limit_hours_renamed"'); }, 'desktop_schedule_limit_hours'],
    ['预览列表不挂 onReachEnd', (s) => { s.code = s.code.replace('.onReachEnd((): void => { this.onReachEnd(); })', ''); }, 'onReachEnd'],
    ['去掉"已经到底"保护', (s) => { s.files = s.files.replace(/previewEnded/g, 'previewEndedRemoved'); }, '已经到底'],
    ['正文不再累加（回到整页替换）', (s) => { s.files = s.files.replace(/previewText/g, 'previewTextGone'); }, 'previewText'],
    ['视图侧改成全量重载（不再增量追加）', (s) => { s.code = s.code.replace(/append\(rows/g, 'reset(rows'); }, '增量追加'],
    ['HTML 查看器回到直接切换', (s) => { s.files = s.files.replace(".key('desktopHtmlPreviewSource')", ".key('desktopHtmlPreviewToggle')"); }, 'HTML 查看器菜单'],
    ['图片关掉拖出', (s) => { s.image = s.image.replace('.draggable(this.path.length > 0)', '.draggable(false)'); }, '可拖出'],
    ['拖拽载荷退回非文件', (s) => { s.image = s.image.split('record.uri = ').join('record.uriSkipped = '); }, '文件 URI'],
    ['载荷失败不再置 DROP_DISABLED', (s) => { s.image = s.image.replace('DragResult.DROP_DISABLED', 'DragResult.DROP_ENABLED'); }, 'DROP_DISABLED'],
    ['平移改回占用鼠标左键', (s) => { s.image = s.image.replace('SourceTool.Finger', 'SourceTool.MOUSE'); }, '鼠标左键'],
    ['右键菜单丢掉「下载」', (s) => { s.image = s.image.replace('app.string.desktop_reference_download', 'app.string.desktop_reference_show_in_folder'); }, 'desktop_reference_download'],
    ['英文丢掉「下载」文案', (s) => { s.en = s.en.replace('"desktop_reference_download"', '"desktop_reference_download_renamed"'); }, 'desktop_reference_download'],
    ['预览回退成相对路径', (s) => { s.files = s.files.replace('path: this.absolutePathOf(', 'path: ('); }, '绝对路径'],
    ['用户文件不用 file://docs', (s) => { s.image = s.image.replace("'file://docs'", "''"); }, 'file://docs'],
    ['拖拽载荷去掉读权限', (s) => { s.image = s.image.replace('UriPermission.READ', 'UriPermission.NONE'); }, '读权限'],
    ['译文渲染不再调宿主', (s) => { s.reasoning = s.reasoning.split('cotTranslation/translate').join('reasoning/noop'); }, 'cotTranslation/translate'],
    ['删掉失败重试入口', (s) => { s.reasoning = s.reasoning.split('desktop_reasoning_translation_retry').join('desktop_reasoning_retry_removed'); }, '失败重试'],
    ['把"仅 WebUI 生效"的说明加回来', (s) => { s.cot = s.cot + '\n// desktop_cot_translation_native_scope\n'; }, '误导'],
  ];
  let passed = 0;
  for (const [label, mutate, expect] of cases) {
    const copy = { ...base };
    mutate(copy);
    const problems = analyze(copy);
    if (!problems.some((problem) => problem.includes(expect))) {
      console.error(`自检失败：${label} 没有判红（期望命中「${expect}」）`);
      return 1;
    }
    passed += 1;
  }
  if (analyze(base).length > 0) {
    console.error('自检失败：未变异基线就没过：' + analyze(base).join('；'));
    return 1;
  }
  console.log(`✅ 自检通过：${passed}/${cases.length} 个变异体全部判红，未变异基线通过。`);
  return 0;
}

const argv = process.argv.slice(2);
for (const rel of [PANE, CODE, FILES, STRINGS, STRINGS_EN]) {
  if (!existsSync(join(ROOT, rel))) {
    console.error(`环境受阻：找不到 ${rel}`);
    process.exit(3);
  }
}
const input = collect();
if (argv.includes('--self-test')) { process.exit(selfTest(input)); }
const problems = analyze(input);
if (problems.length === 0) {
  console.log('✅ 通过：新会话准入间隔（三态 + 中英文案）、文件预览续读（含到底保护）与图片拖出/右键三项接线完整。');
  process.exit(0);
}
console.error('❌ 接线缺失：');
for (const problem of problems) { console.error('  · ' + problem); }
process.exit(1);
