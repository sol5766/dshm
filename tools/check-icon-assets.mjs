#!/usr/bin/env node
/*
 * 图标资源门禁。
 *
 *   · AppScope、entry、phone 的前景和背景逐字节相同
 *   · entry、phone 保留同尺寸、逐字节相同的 RGB 单层兼容图
 *   · `startIcon.png` / `logo_dark.png` 必须**已是品牌标**（不得回退成历史鲸鱼），
 *     且两者逐字节相同（同一品牌标的两处落地）
 *
 * 这三类不一致都不会让构建失败、也不会在运行时立刻报错 —— 只会在
 * 用户"换个入口打开"或"看启动画面"时表现为奇怪的观感问题。
 * 所以用门禁钉住。
 *
 * 退出码：0 通过 / 1 有问题。
 */
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const ROOT = process.cwd();
const MEDIA = join(ROOT, 'entry', 'src', 'main', 'resources', 'base', 'media');
const PHONE_MEDIA = join(ROOT, 'phone', 'src', 'main', 'resources', 'base', 'media');
const APP_MEDIA = join(ROOT, 'AppScope', 'resources', 'base', 'media');
const ORIG = join(ROOT, 'third_party', 'brand-original');

const problems = [];
const notes = [];

const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

function requireFile(p, why) {
  if (!existsSync(p)) {
    problems.push(`缺文件：${p.replace(ROOT, '')}（${why}）`);
    return false;
  }
  return true;
}

/* ── ① 各模块中同名的图标资源必须逐字节相同 ── */
for (const name of ['foreground.png', 'background.png', 'app_icon.png']) {
  const layered = name !== 'app_icon.png';
  const copies = (layered ? [APP_MEDIA, MEDIA, PHONE_MEDIA] : [MEDIA, PHONE_MEDIA]).map(dir => join(dir, name));
  if (!copies.map(path => requireFile(path, '应用图标')).every(Boolean)) continue;
  const [first, ...others] = copies.map(path => readFileSync(path));
  const modules = layered ? 'AppScope、entry、phone' : 'entry、phone';
  if (others.every(other => first.equals(other))) {
    notes.push(`${name}：${modules} 逐字节一致`);
  } else {
    problems.push(`${name}：${modules} 的资源不一致`);
  }
}

/* ── ② 启动资源必须**已是品牌标**（不得回退成历史鲸鱼），且两处逐字节相同 ──
 *
 * 2026-10-11 用户要求把品牌标"一并改掉" ⇒ 旧约束"启动画面用原版"作废。
 * `third_party/brand-original/` 转为**历史留档**，只作防回退的反向判据。
 */
const splashPaths = ['startIcon.png', 'logo_dark.png'].map((n) => join(MEDIA, n));
let splashOk = true;
for (const name of ['startIcon.png', 'logo_dark.png']) {
  const p = join(MEDIA, name);
  if (!requireFile(p, '启动画面资源')) { splashOk = false; continue; }
  const o = join(ORIG, name);
  if (!existsSync(o)) {
    notes.push(`${name}：无 brand-original 历史正本可比（跳过防回退校验，仅记存在）`);
    continue;
  }
  if (sha256(p) === sha256(o)) {
    problems.push(`${name}：**仍是历史鲸鱼**（与 brand-original 一致）。`
      + '品牌标要求"一并改掉"；请跑 python tools/make-icon.py 重新出图');
    splashOk = false;
  } else {
    notes.push(`${name}：已非历史鲸鱼（品牌标生效）`);
  }
}
// startIcon 与 logo_dark 是同一品牌标的两处落地，必须逐字节相同。
if (splashOk && splashPaths.every((p) => existsSync(p))) {
  if (readFileSync(splashPaths[0]).equals(readFileSync(splashPaths[1]))) {
    notes.push('startIcon.png ↔ logo_dark.png：逐字节一致');
  } else {
    problems.push('startIcon.png 与 logo_dark.png **不一致**'
      + '（同一品牌标的两处落地必须相同，否则启动窗口与启动页标识不同）');
  }
}

/* ── ③ 分层图标和单层兼容图的 PNG 形态 ── */
function pngShape(bytes) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(signature) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') return undefined;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const color = bytes[25];
  if (!width || !height || bytes[24] !== 8 || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1) return undefined;

  let hasData = false;
  let hasTransparencyChunk = false;
  for (let cursor = 33; cursor + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(cursor);
    const type = bytes.toString('ascii', cursor + 4, cursor + 8);
    cursor += size + 12;
    if (cursor > bytes.length || type === 'IHDR') return undefined;
    if (type === 'IDAT' && size > 0) hasData = true;
    if (type === 'tRNS') hasTransparencyChunk = true;
    if (type === 'IEND') {
      return size === 0 && hasData && cursor === bytes.length ? { width, height, color, hasTransparencyChunk } : undefined;
    }
  }
  return undefined;
}

const shapes = new Map();
for (const name of ['foreground.png', 'background.png', 'app_icon.png']) {
  const file = join(MEDIA, name);
  if (!existsSync(file)) continue;
  const shape = pngShape(readFileSync(file));
  if (!shape) {
    problems.push(`${name}：缺少有效的 8 位 PNG 文件结构`);
    continue;
  }
  shapes.set(name, shape);
}
const foreground = shapes.get('foreground.png');
const background = shapes.get('background.png');
const flat = shapes.get('app_icon.png');
if (foreground && (foreground.color !== 6 || foreground.hasTransparencyChunk)) {
  problems.push('foreground.png：前景必须使用 RGBA');
}
if (background && (![2, 6].includes(background.color) || background.hasTransparencyChunk)) {
  problems.push('background.png：背景必须使用 RGB 或 RGBA');
}
if (flat && (flat.color !== 2 || flat.hasTransparencyChunk)) {
  problems.push('app_icon.png：单层兼容图必须使用不透明 RGB');
}
if (foreground && background && flat) {
  if (foreground.width !== foreground.height || [background, flat].some(shape =>
    shape.width !== foreground.width || shape.height !== foreground.height)) {
    problems.push('foreground.png、background.png、app_icon.png：必须为同尺寸方形图标');
  } else {
    notes.push(`分层图与单层兼容图尺寸一致（${foreground.width}×${foreground.height}）`);
  }
}

/* ── 输出 ── */
console.log('图标资源门禁');
for (const n of notes) console.log('  ok  ：' + n);
if (problems.length === 0) {
  console.log(`  ✓ 通过（${notes.length} 项）`);
  process.exit(0);
}
console.log('');
for (const p of problems) console.log('  ✗ ' + p);
console.log(`  RESULT: FAIL (${problems.length})`);
process.exit(1);
