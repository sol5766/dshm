#!/usr/bin/env node
/**
 * 门禁：平坦转录面的内联卡片外框与随包 WebUI 逐值对齐（R2）。
 *
 * 【为什么需要】动作卡 / 回合触发卡是消息正文里最常见的内联卡片；它们此前各写各的
 *   圆角 / 描边 / 底色（`Radius.M` + `1px workspace_border` + `workspace_panel`），与随包
 *   WebUI `Card.module.css` / `TurnTriggerNodeView.module.css` 的 0.5px 发丝外框、radius-lg/xl、
 *   layer-1 / markdown-code-block 底色对不上。本门禁把「外框 + body 内距」钉成可判红的断言，
 *   而不是靠截图人眼对照。
 *
 * 【钉什么】
 *   · 动作卡（DesktopActionCardPane.ets）外框：`Radius.L`(16) + `0.5` 宽 `desktop_hairline_l2`
 *     + `desktop_surface_layer1`（WebUI `Card.module.css:1` `.card`：border 0.5 l2 / radius-lg / bg-layer-1）；
 *   · 动作卡 body 内距：`{ top: 12, left: 20, right: 20, bottom: 20 }`（WebUI `.body:2` padding 12px 20px 20px），
 *     至少 2 处（page / summary 分支）；
 *   · 回合触发卡（DesktopTurnTriggerRow.ets）外框：`Radius.XL`(20) + `0.5` 宽 `desktop_hairline_l1`
 *     + `markdown_code_block_fill`（WebUI `TurnTriggerNodeView.module.css:1-5` `.root`：
 *     border 0.5 l1 / radius-xl / turn-trigger-bg||markdown-code-block）。
 *
 * 【不许】回退到 `Radius.M` / `1px` / `workspace_border` / `workspace_panel` 这一组旧外框。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-message-card-frames.mjs
 *   node tools/check-message-card-frames.mjs --root <仓库根目录>
 *   node tools/check-message-card-frames.mjs --self-test
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  actionCard: 'entry/src/main/ets/desktop/DesktopActionCardPane.ets',
  turnTrigger: 'entry/src/main/ets/desktop/DesktopTurnTriggerRow.ets',
};

/** 收集问题，返回数组；空数组即绿。 */
function judge(texts) {
  const problems = [];

  // ---- 动作卡外框（WebUI Card.module.css:1 `.card`）----
  const card = texts.actionCard;
  if (card.length === 0) {
    problems.push(`✗ 缺少受检文件：${FILES.actionCard}`);
  } else {
    if (!/\.borderRadius\(Radius\.L\)/.test(card)) {
      problems.push(`✗ ${FILES.actionCard}：动作卡圆角未取 \`Radius.L\`(16)`
        + '（WebUI `Card.module.css:1` `.card` border-radius: --dsw-radius-lg）');
    }
    if (!/\.border\(\{\s*width:\s*0\.5,\s*color:\s*\$r\('app\.color\.desktop_hairline_l2'\)\s*\}\)/.test(card)) {
      problems.push(`✗ ${FILES.actionCard}：动作卡描边未取 0.5 宽 \`desktop_hairline_l2\``
        + '（WebUI `.card` border: 0.5px solid --dsw-alias-border-l2）');
    }
    if (!/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/.test(card)) {
      problems.push(`✗ ${FILES.actionCard}：动作卡底色未取 \`desktop_surface_layer1\``
        + '（WebUI `.card` background: --dsw-alias-bg-layer-1）');
    }
    const bodyPad = card.match(/\.padding\(\{\s*top:\s*12,\s*left:\s*20,\s*right:\s*20,\s*bottom:\s*20\s*\}\)/g)?.length ?? 0;
    if (bodyPad < 2) {
      problems.push(`✗ ${FILES.actionCard}：动作卡 body 内距 \`{ top:12, left:20, right:20, bottom:20 }\` 仅 ${bodyPad} 处，`
        + '至少 2 处（WebUI `.body` padding 12px 20px 20px；page / summary 分支）');
    }
    // 旧外框不得回流。
    if (/\.borderRadius\(Radius\.M\)\.border\(\{\s*width:\s*1,\s*color:\s*\$r\('app\.color\.workspace_border'\)/.test(card)) {
      problems.push(`✗ ${FILES.actionCard}：动作卡外框回到旧的 \`Radius.M\` + \`1px workspace_border\``);
    }
    if (/\.backgroundColor\(\$r\('app\.color\.workspace_panel'\)\)/.test(card)) {
      problems.push(`✗ ${FILES.actionCard}：动作卡底色仍是 \`workspace_panel\`（应回 layer-1）`);
    }
  }

  // ---- 回合触发卡外框（WebUI TurnTriggerNodeView.module.css:1-5 `.root`）----
  const turn = texts.turnTrigger;
  if (turn.length === 0) {
    problems.push(`✗ 缺少受检文件：${FILES.turnTrigger}`);
  } else {
    if (!/\.borderRadius\(Radius\.XL\)(?=\r?\n\s*\/\/ 对齐)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡圆角未取 \`Radius.XL\`(20)`
        + '（WebUI `.root` border-radius: --dsw-radius-xl）');
    }
    if (!/\.border\(\{\s*width:\s*0\.5,\s*color:\s*\$r\('app\.color\.desktop_hairline_l1'\)\s*\}\)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡描边未取 0.5 宽 \`desktop_hairline_l1\``
        + '（WebUI `.root` border: 0.5px solid --dsw-alias-border-l1）');
    }
    if (!/\.backgroundColor\(this\.surface\(\)\)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡底色未走 \`surface()\``
        + '（WebUI `.root` background: --dsw-alias-turn-trigger-bg || --dsw-alias-markdown-code-block）');
    }
    // design-platform.css:309-310 / 460-461：亮 markdown-code-block→hover wash；暗 interactive-bg-hover→active。
    const surface = turn.slice(turn.indexOf('private surface('), turn.indexOf('\n  }', turn.indexOf('private surface(')));
    for (const [re, label] of [
      [/this\.dark \? \$r\('app\.color\.desktop_surface_hover'\) : \$r\('app\.color\.markdown_code_block_fill'\)/, '亮底 markdown-code-block / 暗底 interactive-bg-hover'],
      [/this\.dark \? \$r\('app\.color\.desktop_surface_active'\) : \$r\('app\.color\.desktop_surface_hover'\)/, 'hover 亮 wash / 暗 active'],
    ]) {
      if (!re.test(surface)) problems.push(`✗ ${FILES.turnTrigger}：回合触发卡底色缺 ${label}`);
    }
    if (!/\.onHover\(\(active: boolean\): void => \{ this\.hovered = active; \}\)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡未绑定 root hover 底色切换`);
    }
    const ink = turn.slice(turn.indexOf('private headerInk('), turn.indexOf('\n  }', turn.indexOf('private headerInk(')));
    if (!/this\.hovered \? \$r\('app\.color\.desktop_surface_label_secondary'\)/.test(ink) ||
      !/app\.color\.desktop_surface_label_tertiary/.test(ink)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡 header 未按 label-tertiary → hover label-secondary 切换`);
    }
    if (/\.backgroundColor\(\$r\('app\.color\.workspace_panel'\)\)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡底色仍是 \`workspace_panel\``);
    }
    if (/\.borderRadius\(Radius\.M\)\.border\(\{\s*width:\s*0\.5,\s*color:\s*\$r\('app\.color\.workspace_border'\)/.test(turn)) {
      problems.push(`✗ ${FILES.turnTrigger}：回合触发卡外框回到旧的 \`Radius.M\` + \`workspace_border\``);
    }
  }

  return problems;
}

function loadSources(root) {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    texts[key] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  }
  return texts;
}

function run(root) {
  const problems = judge(loadSources(root));
  if (problems.length) {
    for (const p of problems) console.error(p);
    return 1;
  }
  console.log('消息内联卡片外框契约通过（动作卡 Radius.L + l2 + layer1 + body 12/20/20；回合触发 Radius.XL + l1 + markdown-code-block）。');
  return 0;
}

const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg >= 0 ? resolve(process.argv[rootArg + 1]) : DEFAULT_ROOT;

if (process.argv.includes('--self-test')) {
  const base = loadSources(ROOT);
  const mutations = [
    ['actionCard', /\.borderRadius\(Radius\.L\)/, '.borderRadius(Radius.M)', /动作卡圆角/],
    ['actionCard', /desktop_hairline_l2/, 'desktop_hairline_l3', /动作卡描边/],
    ['actionCard', /app\.color\.desktop_surface_layer1/, 'app.color.workspace_panel', /动作卡底色未取|仍是/],
    ['actionCard', /top:\s*12,\s*left:\s*20,\s*right:\s*20,\s*bottom:\s*20/g, 'top: 8, left: 12, right: 12, bottom: 12', /body 内距/],
    ['turnTrigger', /\.borderRadius\(Radius\.XL\)(?=\r?\n\s*\/\/ 对齐)/, '.borderRadius(Radius.M)', /回合触发卡圆角/],
    ['turnTrigger', /desktop_hairline_l1/, 'desktop_hairline_l4', /回合触发卡描边/],
    ['turnTrigger', /\.backgroundColor\(this\.surface\(\)\)/, '.backgroundColor($r(\'app.color.markdown_code_block_fill\'))', /回合触发卡底色/],
    ['turnTrigger', /this\.dark \? \$r\('app\.color\.desktop_surface_hover'\) : \$r\('app\.color\.markdown_code_block_fill'\)/, '$r(\'app.color.markdown_code_block_fill\')', /回合触发卡底色缺/],
    ['turnTrigger', /app\.color\.desktop_surface_label_secondary/, 'app.color.workspace_border', /header 未按/],
    ['turnTrigger', /\.onHover\(\(active: boolean\): void => \{ this\.hovered = active; \}\)/, '', /root hover/],
  ];
  let missed = 0;
  for (const [key, find, repl, expect] of mutations) {
    const mutated = { ...base, [key]: base[key].replace(find, repl) };
    if (mutated[key] === base[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key} ${find}）`);
      missed += 1;
      continue;
    }
    const problems = judge(mutated);
    if (!problems.some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${find} → ${repl}）`);
      missed += 1;
    }
  }
  // 二次自检：用临时目录读盘 + judge，确保路径/解析链路也被覆盖（不打印，仅断言判红）。
  const tmp = mkdtempSync(join(tmpdir(), 'card-frames-'));
  try {
    for (const [key, rel] of Object.entries(FILES)) {
      const abs = join(tmp, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, key === 'actionCard' ? base.actionCard.replace(/Radius\.L/, 'Radius.M') : base.turnTrigger);
    }
    if (judge(loadSources(tmp)).length === 0) {
      console.error('✗ 自检：actionCard 变异体经完整读盘后未判红');
      missed += 1;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (missed > 0) {
    process.exit(3);
  }
  console.log('自检通过：10 个变异体全部判红。');
  process.exit(0);
}

process.exit(run(ROOT));
