#!/usr/bin/env node
/**
 * 门禁：平台 `Radius.XS` 与 WebUI `--dsw-radius-xs`（4px）保持一致，并钉住 6→4 收敛中
 * 语义上不属于 radius-xs 的显式例外（药丸 / sm / md / 6px 勾选框 / 7px 下拉）。
 *
 * 背景（第 5 轮视觉审计第 18 条）：
 *   - WebUI `dsh-client-ui-theme/src/styles/base.css:18`：`--dsw-radius-xs: 4px`；
 *   - `platform/src/main/ets/ui/Tokens.ets` 的 `Radius.XS` 曾为 6，原生比 WebUI 圆 2px；
 *   - `entry/src/main/ets/desktop/DesktopSurfaceTokens.ets` 已有 `DESKTOP_RADIUS_XS = 4`。
 *
 * 判据：
 *   1. `Radius.XS === 4` 且 `DESKTOP_RADIUS_XS === 4`；
 *   2. `entry/src/main/ets/**` 里所有代码行 `Radius.XS` 的逐文件计数与审过的清单一致
 *      （新增/回退/漏改都会红；注释行不计）；
 *   3. 显式例外站点必须保持各自的 WebUI 半径语义（Tag/胶囊 999、Button sm 8、
 *      timeline/phase md 12、勾选框 6px、Cordis 版本下拉 7px），且不再写回 `Radius.XS`；
 *      两处字面量例外必须带 `// radius-xs-exempt:` 理由；
 *      例外：DesktopPluginSettings 目录加载失败重试钮 `pluginSettingCatalogRetry` 为
 *      `.catalogError button`（SubagentModelSelectionFields.module.css:46-61：无底、无边、
 *      padding 0），radius=4 仅作用于焦点环，故该文件只允许这一处 `Radius.XS`；
 *   4. `DesktopInteractionPane` 的「推荐」徽标与 `MarkdownRenderer` 的行内代码注释同步为 r4。
 *
 * 用法：
 *   node tools/check-radius-xs.mjs              # 检查
 *   node tools/check-radius-xs.mjs --self-test  # 判红自检（真实文件内存变异）
 *
 * 退出码：0 通过；1 判定失败；2 前置缺失。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_FILE = join(ROOT, 'platform', 'src', 'main', 'ets', 'ui', 'Tokens.ets');
const SURFACE_TOKENS_FILE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopSurfaceTokens.ets');
const SCAN_DIR = join(ROOT, 'entry', 'src', 'main', 'ets');

export const EXPECTED_RADIUS_XS = 4;

/** 审过的 `Radius.XS` 代码使用点（逐文件计数）。 */
export const RADIUS_XS_USAGE = {
  'entry/src/main/ets/desktop/DesktopActionCardPane.ets': 1,
  'entry/src/main/ets/desktop/DesktopConversationPane.ets': 3,
  'entry/src/main/ets/desktop/DesktopDelimitedPreview.ets': 1,
  'entry/src/main/ets/desktop/DesktopInteractionPane.ets': 1,
  'entry/src/main/ets/desktop/DesktopJobsControl.ets': 2,
  'entry/src/main/ets/desktop/DesktopMarketFactRow.ets': 1,
  'entry/src/main/ets/desktop/DesktopPiAiReorderHandle.ets': 1,
  'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets': 2,
  'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets': 1,
  'entry/src/main/ets/desktop/DesktopPluginSettings.ets': 1,
  'entry/src/main/ets/desktop/DesktopPluginsPane.ets': 6,
  'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets': 2,
  'entry/src/main/ets/desktop/DesktopReasoningHeader.ets': 1,
  'entry/src/main/ets/desktop/DesktopShortcutDialog.ets': 1,
  'entry/src/main/ets/desktop/DesktopSkillToolRow.ets': 1,
  'entry/src/main/ets/desktop/DesktopTranscriptDisclosureRow.ets': 1,
  'entry/src/main/ets/desktop/DesktopUserMessageActions.ets': 1,
  'entry/src/main/ets/pages/Poc1.ets': 1,
  'entry/src/main/ets/view/CorePane.ets': 2,
  'entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets': 1,
  'entry/src/main/ets/view/DetailPane.ets': 2,
  'entry/src/main/ets/view/PendingPane.ets': 1,
  'entry/src/main/ets/view/TimelineOverview.ets': 1,
};

/**
 * 语义迁出 `Radius.XS` 的显式例外 / 注释同步点。
 * `includes` 里的 `count:N` 表示该子串至少出现 N 次。
 */
export const EXCEPTIONS = [
  {
    file: 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets',
    label: 'WebUI 勾选框固定 6px（DesktopOnboarding.module.css:338 `.indicator`）',
    includes: ['// radius-xs-exempt:', '.borderRadius(6)', 'DesktopOnboarding.module.css:338'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets',
    label: 'ConnectorAccountBadgeEntry 用 Tag 药丸（Tag.module.css:4）',
    includes: ['.borderRadius(Radius.PILL)', 'desktopConnectorBadge'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
    label: '行内动作钮 .actionButton 为 999px 药丸；版本下拉 select 为 7px',
    includes: ['.borderRadius(Radius.PILL)', '.borderRadius(7)', '// radius-xs-exempt:', 'CordisPanel.module.css'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets',
    label: '缩放钮为 Button size=sm（radius-sm 8）',
    includes: ['count:2 .borderRadius(Radius.S)'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopFileCodePreview.ets',
    label: 'CodeCard `.action` 为 24×24 容器 + radius-sm 8（CodeCard.module.css:56-64）',
    includes: ['.key(\'desktopFileCodeCopy\').width(24).height(24).padding(0).borderRadius(Radius.S)'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopFileSearchSettings.ets',
    label: 'TextPreview `.tool` 为 radius-sm 8（TextPreview.module.css:334-348）',
    includes: ['.key(this.toolKey).width(28).height(28).padding(0).borderRadius(Radius.S)'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
    label: '覆写标签均为 Tag tone=neutral（Tag.module.css:4 药丸 999px）；仅目录加载失败重试钮允许 Radius.XS（.catalogError button 无底无边，radius=4 仅影响焦点环）',
    includes: [
      'count:2 .borderRadius(Radius.PILL)',
      // 钉死唯一允许的 Radius.XS 位置：目录加载失败重试钮 pluginSettingCatalogRetry 的完整链。
      "Button($r('app.string.desktop_web_provider_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n" +
        "          .key('pluginSettingCatalogRetry').enabled(!this.saving)\n" +
        '          .focusBox(desktopFocusBox()).focusOnTouch(false)\n' +
        '          .height(18).padding(0).borderRadius(Radius.XS).fontSize(Fs.CAPTION)',
    ],
    excludes: [],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopRecommendationPreference.ets',
    label: '信息钮为 Button size=sm（Card.tsx:190-193；radius-sm 8）',
    includes: ['.key(DETAILS_BUTTON_ID).id(DETAILS_BUTTON_ID).width(20).height(20).padding(0).borderRadius(Radius.S)'],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopTimelinePane.ets',
    label: 'timeline task / history summary 为 radius-md 12（timeline.css:152,243）',
    includes: [
      '.padding(3).borderRadius(Radius.M).key(\'desktopTimelineTask-\' + task.id)',
      '.key(\'desktopTimelineTaskHistoryToggle\').borderRadius(Radius.M)',
    ],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopWorkflowPane.ets',
    label: 'memberButton 为 radius-sm 8；phaseHeader 为 radius-md 12',
    includes: [
      '.borderRadius(Radius.S).focusOnTouch(false)',
      '.key(\'desktopWorkflowPhase-\' + phase.key).height(32).padding({ left: 4, right: 8 }).width(\'100%\').borderRadius(Radius.M)',
    ],
    excludes: ['Radius.XS'],
  },
  {
    file: 'entry/src/main/ets/desktop/DesktopInteractionPane.ets',
    label: '「推荐」徽标为 QuestionComposer `.badge` radius-xs 4',
    includes: ['r4（--dsw-radius-xs = 4）'],
    excludes: ['r6、'],
  },
  {
    file: 'entry/src/main/ets/view/MarkdownRenderer.ets',
    label: '行内代码半径注释与平台 Radius.XS 同步',
    includes: ['行内代码圆角 radius-xs = 4（与平台 Radius.XS 一致）'],
    excludes: ['平台 Radius.XS 为 6'],
  },
];

/** 解析 `Radius.XS` 数值。 */
export function parseRadiusXs(text) {
  const hit = text.match(/static\s+readonly\s+XS\s*:\s*number\s*=\s*(\d+)/);
  return hit === null ? null : Number(hit[1]);
}

/** 解析导出的 number 常量。 */
export function parseConst(text, name) {
  const re = new RegExp(`export\\s+const\\s+${name}\\s*:\\s*number\\s*=\\s*(\\d+)`);
  const hit = text.match(re);
  return hit === null ? null : Number(hit[1]);
}

/** 统计代码行里的 `Radius.XS`（整行注释与块注释续行不计）。 */
export function countCodeRadiusXs(text) {
  let count = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) { continue; }
    if (/\bRadius\.XS\b/.test(line)) { count += 1; }
  }
  return count;
}

/** 扫描全部 `.ets`，返回 map<相对路径, 内容>。 */
export function loadEts() {
  const files = {};
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      const info = statSync(full);
      if (info.isDirectory()) { walk(full); continue; }
      if (!name.endsWith('.ets')) { continue; }
      const rel = relative(ROOT, full).split('\\').join('/');
      files[rel] = readFileSync(full, 'utf8');
    }
  };
  walk(SCAN_DIR);
  return files;
}

/** 核心校验：输入可注入，便于自检变异。返回问题列表。 */
export function runChecks({ tokensText, surfaceText, files }) {
  const problems = [];
  const xs = parseRadiusXs(tokensText);
  if (xs === null) {
    problems.push('✗ platform Tokens.ets 未找到 `Radius.XS` 数值');
  } else if (xs !== EXPECTED_RADIUS_XS) {
    problems.push(`✗ platform Radius.XS = ${xs}，应等于 ${EXPECTED_RADIUS_XS}（WebUI --dsw-radius-xs，base.css:18）`);
  }
  const surfaceXs = parseConst(surfaceText, 'DESKTOP_RADIUS_XS');
  if (surfaceXs === null) {
    problems.push('✗ DesktopSurfaceTokens.ets 未找到 `DESKTOP_RADIUS_XS` 数值');
  } else if (surfaceXs !== EXPECTED_RADIUS_XS) {
    problems.push(`✗ DESKTOP_RADIUS_XS = ${surfaceXs}，应等于 ${EXPECTED_RADIUS_XS}`);
  }

  const actual = {};
  for (const [rel, text] of Object.entries(files)) {
    const count = countCodeRadiusXs(text);
    if (count > 0) { actual[rel] = count; }
  }
  for (const [rel, expected] of Object.entries(RADIUS_XS_USAGE)) {
    const got = actual[rel] ?? 0;
    if (got !== expected) {
      problems.push(`✗ ${rel}: Radius.XS 代码使用数 ${got}，预期 ${expected}（审过的语义清单见 tools/check-radius-xs.mjs）`);
    }
  }
  for (const [rel, got] of Object.entries(actual)) {
    if (!(rel in RADIUS_XS_USAGE)) {
      problems.push(`✗ ${rel}: 新增了未审过的 Radius.XS 使用（${got} 处）；请核对 WebUI 是否为 radius-xs 4，再更新清单`);
    }
  }

  for (const rule of EXCEPTIONS) {
    const text = files[rule.file];
    if (text === undefined) {
      problems.push(`✗ ${rule.file}: 文件缺失（例外规则：${rule.label}）`);
      continue;
    }
    for (const token of rule.includes ?? []) {
      let needle = token;
      let min = 1;
      const countMatch = token.match(/^count:(\d+)\s+(.+)$/);
      if (countMatch !== null) {
        min = Number(countMatch[1]);
        needle = countMatch[2];
      }
      const occurrences = text.split(needle).length - 1;
      if (occurrences < min) {
        problems.push(`✗ ${rule.file}: 缺少 "${needle}"（需 ≥${min} 次，实际 ${occurrences}；${rule.label}）`);
      }
    }
    for (const token of rule.excludes ?? []) {
      if (text.includes(token)) {
        problems.push(`✗ ${rule.file}: 出现禁止片段 "${token}"（${rule.label}）`);
      }
    }
  }
  return problems;
}

function loadReal() {
  if (!existsSync(TOKENS_FILE)) { console.error(`❌ 缺少 ${TOKENS_FILE}`); process.exit(2); }
  if (!existsSync(SURFACE_TOKENS_FILE)) { console.error(`❌ 缺少 ${SURFACE_TOKENS_FILE}`); process.exit(2); }
  if (!existsSync(SCAN_DIR)) { console.error(`❌ 缺少 ${SCAN_DIR}`); process.exit(2); }
  return {
    tokensText: readFileSync(TOKENS_FILE, 'utf8'),
    surfaceText: readFileSync(SURFACE_TOKENS_FILE, 'utf8'),
    files: loadEts(),
  };
}

function cloneReal(real) {
  return { tokensText: real.tokensText, surfaceText: real.surfaceText, files: { ...real.files } };
}

function selfTest(real) {
  let failed = 0;
  const cases = [];
  const expectPass = (name, input) => {
    const problems = runChecks(input);
    cases.push([name, problems.length === 0, problems.join('；') || '无问题']);
  };
  const expectFail = (name, input, pattern) => {
    const problems = runChecks(input);
    const ok = problems.length > 0 && problems.some((p) => pattern.test(p));
    cases.push([name, ok, problems.join('；') || '未判红']);
  };

  expectPass('真实文件基线通过', cloneReal(real));

  const mToken = cloneReal(real);
  mToken.tokensText = mToken.tokensText.replace(/(static\s+readonly\s+XS\s*:\s*number\s*=\s*)\d+/, '$16');
  expectFail('Radius.XS 回退 6 判红', mToken, /Radius\.XS = 6/);

  const mSurface = cloneReal(real);
  mSurface.surfaceText = mSurface.surfaceText.replace(/(const\s+DESKTOP_RADIUS_XS\s*:\s*number\s*=\s*)\d+/, '$16');
  expectFail('DESKTOP_RADIUS_XS 回退 6 判红', mSurface, /DESKTOP_RADIUS_XS = 6/);

  const mOnboarding = cloneReal(real);
  const onboardingKey = 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets';
  mOnboarding.files[onboardingKey] = mOnboarding.files[onboardingKey]
    .replace('.borderRadius(6)', '.borderRadius(Radius.XS)');
  expectFail('勾选框 6px 例外回退 Radius.XS 判红', mOnboarding, /DesktopAccountOnboarding\.ets/);

  const mOnboardingMarker = cloneReal(real);
  mOnboardingMarker.files[onboardingKey] = mOnboardingMarker.files[onboardingKey]
    .replace('// radius-xs-exempt:', '// 说明:');
  expectFail('6px 例外缺 radius-xs-exempt 标记判红', mOnboardingMarker, /radius-xs-exempt/);

  const mConnector = cloneReal(real);
  const connectorKey = 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets';
  mConnector.files[connectorKey] = mConnector.files[connectorKey]
    .replace('.borderRadius(Radius.PILL)', '.borderRadius(Radius.XS)');
  expectFail('Connector 药丸回退 Radius.XS 判红', mConnector, /DesktopConnectorAccountView\.ets/);

  const mCordis = cloneReal(real);
  const cordisKey = 'entry/src/main/ets/desktop/DesktopCordisControl.ets';
  mCordis.files[cordisKey] = mCordis.files[cordisKey]
    .replace('.borderRadius(7)', '.borderRadius(Radius.XS)');
  expectFail('Cordis 7px 下拉回退 Radius.XS 判红', mCordis, /DesktopCordisControl\.ets/);

  const mPluginSettings = cloneReal(real);
  const pluginSettingsKey = 'entry/src/main/ets/desktop/DesktopPluginSettings.ets';
  mPluginSettings.files[pluginSettingsKey] = mPluginSettings.files[pluginSettingsKey]
    .replace('.borderRadius(Radius.PILL)', '.borderRadius(Radius.XS)');
  expectFail('PluginSettings 覆写 Tag 回退 Radius.XS 判红', mPluginSettings, /DesktopPluginSettings\.ets/);

  const catalogRetryChain = '          .key(\'pluginSettingCatalogRetry\').enabled(!this.saving)\n' +
    '          .focusBox(desktopFocusBox()).focusOnTouch(false)\n' +
    '          .height(18).padding(0).borderRadius(Radius.XS).fontSize(Fs.CAPTION)';

  const mCatalogRetryLost = cloneReal(real);
  mCatalogRetryLost.files[pluginSettingsKey] = mCatalogRetryLost.files[pluginSettingsKey]
    .replace('.height(18).padding(0).borderRadius(Radius.XS)', '.height(18).padding(0).borderRadius(Radius.S)');
  expectFail('目录重试钮丢 Radius.XS 判红', mCatalogRetryLost, /DesktopPluginSettings\.ets: Radius\.XS 代码使用数 0，预期 1/);

  const mCatalogRetryMoved = cloneReal(real);
  mCatalogRetryMoved.files[pluginSettingsKey] = mCatalogRetryMoved.files[pluginSettingsKey]
    .replace(catalogRetryChain, catalogRetryChain.replace('Radius.XS', 'Radius.S'))
    .replace(
      ".key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M)",
      ".key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.XS)");
  expectFail('目录重试钮 Radius.XS 移到其它位置判红', mCatalogRetryMoved, /DesktopPluginSettings\.ets: 缺少 "Button/);

  const mCatalogRetryExtra = cloneReal(real);
  mCatalogRetryExtra.files[pluginSettingsKey] = `${mCatalogRetryExtra.files[pluginSettingsKey]}\n.borderRadius(Radius.XS)\n`;
  expectFail('PluginSettings 额外新增 Radius.XS 判红', mCatalogRetryExtra, /DesktopPluginSettings\.ets: Radius\.XS 代码使用数 2，预期 1/);

  const mZoom = cloneReal(real);
  const zoomKey = 'entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets';
  mZoom.files[zoomKey] = mZoom.files[zoomKey]
    .replace('.borderRadius(Radius.S)', '.borderRadius(Radius.XS)');
  expectFail('缩放钮 sm→xs 回退判红', mZoom, /DesktopDocumentZoomControls\.ets/);

  const mCopy = cloneReal(real);
  const codeKey = 'entry/src/main/ets/desktop/DesktopFileCodePreview.ets';
  mCopy.files[codeKey] = mCopy.files[codeKey]
    .replace(".key('desktopFileCodeCopy').width(24).height(24)", ".key('desktopFileCodeCopy').width(28).height(28)");
  expectFail('文件预览复制钮回 28×28 判红', mCopy, /DesktopFileCodePreview\.ets/);

  const mExtra = cloneReal(real);
  const actionCardKey = 'entry/src/main/ets/desktop/DesktopActionCardPane.ets';
  mExtra.files[actionCardKey] = `${mExtra.files[actionCardKey]}\n.borderRadius(Radius.XS)\n`;
  expectFail('未审过新增 Radius.XS 判红', mExtra, /DesktopActionCardPane\.ets: Radius\.XS 代码使用数 2，预期 1/);

  const mNewFile = cloneReal(real);
  mNewFile.files['entry/src/main/ets/desktop/DesktopNewThing.ets'] = '.borderRadius(Radius.XS)\n';
  expectFail('新文件引入 Radius.XS 判红', mNewFile, /新增了未审过的 Radius\.XS 使用/);

  const mComment = cloneReal(real);
  mComment.files['entry/src/main/ets/view/MarkdownRenderer.ets'] = `${mComment.files['entry/src/main/ets/view/MarkdownRenderer.ets']}\n/** 注释里提 Radius.XS 不算使用 */\n`;
  expectPass('注释行 Radius.XS 不计入清单', mComment);

  for (const [name, ok, detail] of cases) {
    if (ok) { console.log(`  ok    ${name}`); } else {
      failed += 1;
      console.log(`  FAIL  ${name}（${detail}）`);
    }
  }
  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  console.log(`自检通过（${cases.length} 项：基线 + 判红变异）`);
}

function main() {
  const args = process.argv.slice(2);
  const real = loadReal();
  if (args.includes('--self-test')) { selfTest(real); return; }
  const problems = runChecks(real);
  if (problems.length > 0) {
    for (const problem of problems) { console.error(`  ${problem}`); }
    console.error('处置：Radius.XS 保持 4；语义为药丸/其它 WebUI 半径的用对应令牌或显式例外并更新本门禁清单。');
    process.exit(1);
  }
  console.log(`✓ Radius.XS 对齐：Radius.XS=${EXPECTED_RADIUS_XS}，${Object.keys(RADIUS_XS_USAGE).length} 个文件 / ${Object.values(RADIUS_XS_USAGE).reduce((a, b) => a + b, 0)} 处审过使用，${EXCEPTIONS.length} 组显式例外成立`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-radius-xs.mjs')) { main(); }
