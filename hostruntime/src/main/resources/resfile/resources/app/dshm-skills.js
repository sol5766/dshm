'use strict';
/**
 * 内置技能同步：resfile/ohos-skills/*.md → $DSH_HOME/skills/（P0-1 修复，2026-09-28）。
 *
 * 【为什么判等必须用内容哈希，不能用字节数 —— 真机证据（2026-09-28 P0-1）】
 * 原实现在 main.js 里逐文件 `if (statSize(dst) === statSize(src)) continue;`。
 * 那一版把 `hdsh-*` 端点名整体改成 `dshm-*`（等长替换），resfile 侧与设备侧
 * 两份 ohos-python.md **字节数完全相同（6262 B）** ⇒ 判定"已是同一份" ⇒ 永不
 * 复制 ⇒ 设备端 skill 至今写着旧端点 `/hdsh-python/*`，而实际端点是
 * `/dshm-python/*`，模型照文档手调必然 404。任何**等长改动**（改名、大小写、
 * 同长度替换）都会命中同一个坑，所以判据换成内容指纹。
 *
 * 【为什么单列一个文件】main.js 末尾是 `start().catch(...)`，require 它会真的
 * 起一个 Host ⇒ PC 侧无法对它做回归。本模块只依赖 node:fs / node:path /
 * node:crypto，可被 tools/check-skill-sync.cjs 直接 require，把"等长改动必须
 * 被检出"做成常驻断言（新增文件记得同步 place-host-app.mjs 与
 * assert-resfile-sync.mjs 两份 FILES 清单）。
 *
 * 【写入策略】先写同目录临时文件再 rename：dstDir 是可被模型直接读的目录，
 * 半截写入会让模型读到截断的 skill；rename 覆盖是原子的。崩溃残留的临时文件
 * 由一个前缀清扫收尾。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/** 临时文件名前缀（进度未完成的中间态；同目录内可见，便于崩溃后清扫）。 */
const TMP_PREFIX = '.dshm-skills-tmp-';

/**
 * 内置技能的平台归属（按 `DSHM_DEVICE_FORM` 过滤）。
 *
 * 【为什么必须过滤】PC/2in1 专属技能（电脑控制、PC 设备实况、端侧 DevEco 判定）出现在
 * 手机/平板上，或手机/平板专属技能（本机设备操控）出现在 PC 上，会让模型选择错误的
 * 工具面并产生无效调用。内置技能是只读随包资源，按运行形态只同步适用的一组；从旧版
 * 升级上来的设备（此前已把全部 11 篇同步进 $DSH_HOME/skills）会在启动时清掉不适用的
 * 内置副本，但**绝不触碰用户自建技能**（不在下表的名字）。
 *   桌面：desktop（2in1 也归一化为 desktop）
 *   移动：phone / tablet / foldable
 */
const ALL_FORMS = ['desktop', 'phone', 'tablet', 'foldable'];
const MOBILE_FORMS = ['phone', 'tablet', 'foldable'];
const SKILL_PLATFORMS = Object.freeze({
  'ohos-pc': Object.freeze(['desktop']),
  'ohos-computer-use': Object.freeze(['desktop']),
  'ohos-deveco': Object.freeze(['desktop']),
  'ohos-device-control': Object.freeze(MOBILE_FORMS),
  'ohos-document-view': Object.freeze(ALL_FORMS),
  'ohos-extensions': Object.freeze(ALL_FORMS),
  'ohos-office': Object.freeze(ALL_FORMS),
  'ohos-plugin-install': Object.freeze(ALL_FORMS),
  'ohos-python': Object.freeze(ALL_FORMS),
  'ohos-shell': Object.freeze(ALL_FORMS),
  'ohos-workspace': Object.freeze(ALL_FORMS),
});

/** 设备形态归一化：2in1/pc → desktop；空值或未知形态返回 ''（不过滤，保持开发态兼容）。 */
function normalizePlatform(value) {
  const form = String(value ?? '').trim().toLowerCase();
  if (form === 'desktop' || form === '2in1' || form === 'pc') return 'desktop';
  if (form === 'phone' || form === 'tablet' || form === 'foldable') return form;
  return '';
}

/** 内置技能是否适用于给定平台；未知技能名按适用处理（避免新增内置技能被静默漏掉）。 */
function skillAppliesToPlatform(name, platform) {
  const key = String(name || '').replace(/\.md$/, '');
  const forms = SKILL_PLATFORMS[key];
  if (!forms) return true;
  const form = normalizePlatform(platform);
  if (form.length === 0) return true;
  return forms.includes(form);
}

/**
 * 内容指纹：sha256(文件字节) 的十六进制。读不到（不存在/是目录/无权限）返回 ''。
 * 返回值 '' 与任何真实指纹都不相等 ⇒ 调用方自然落到"需要复制"分支。
 */
function contentFingerprint(p) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  } catch (e) {
    return '';
  }
}

/** 目录内是否已有该名字的普通文件（`.md` 之外的目录/符号链接一律不算）。 */
function isRegularFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch (e) {
    return false;
  }
}

/** 清扫上次崩溃残留的临时文件（尽力而为，失败不影响同步）。 */
function sweepTmp(dstDir) {
  let names = [];
  try {
    names = fs.readdirSync(dstDir);
  } catch (e) {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(TMP_PREFIX)) {
      continue;
    }
    try {
      fs.rmSync(path.join(dstDir, name), { force: true });
    } catch (e) {
      // 删不掉就留着，下次启动再试
    }
  }
}

/**
 * 把 srcDir 下的 `*.md` 按当前平台同步到 dstDir（平铺，不递归子目录）。
 *
 * 判等：内容指纹相同 ⇒ 跳过（真幂等，不做任何写入）；否则复制。
 * 因此"等长改动"（大小相同、内容不同）**必定**被复制。
 * 平台过滤：不适用于 options.platform 的内置技能不同步，并清理此前遗留在 dstDir 的
 * 同名内置副本；用户技能（SKILL_PLATFORMS 未列名）原样保留。
 *
 * @param {string} srcDir
 * @param {string} dstDir
 * @param {string|{platform?: string}} [options] 设备形态（desktop/phone/tablet/foldable）
 * @returns {{copied: string[], unchanged: string[], skipped: string[], removed: string[],
 *   failed: {name: string, error: string}[], platform: string}}
 *   copied/unchanged/skipped/removed 均为文件名（不含目录）。
 *   **不抛错**：单个文件失败记入 failed，其余文件继续（skill 同步不该阻塞启动）。
 */
function syncSkills(srcDir, dstDir, options) {
  const copied = [];
  const unchanged = [];
  const skipped = [];
  const removed = [];
  const failed = [];
  const platform = normalizePlatform(typeof options === 'string' ? options : (options && options.platform));
  let names = [];
  try {
    names = fs.readdirSync(srcDir);
  } catch (e) {
    failed.push({ name: '', error: 'readdir 失败：' + String(e && e.message ? e.message : e) });
    return { copied, unchanged, skipped, removed, failed, platform };
  }
  try {
    fs.mkdirSync(dstDir, { recursive: true });
  } catch (e) {
    failed.push({ name: '', error: '创建目标目录失败：' + String(e && e.message ? e.message : e) });
    return { copied, unchanged, skipped, removed, failed, platform };
  }
  sweepTmp(dstDir);
  const removeStaleBuiltin = (name) => {
    if (!SKILL_PLATFORMS[name.replace(/\.md$/, '')]) return;
    const target = path.join(dstDir, name);
    if (!isRegularFile(target)) return;
    try {
      fs.rmSync(target, { force: true });
      removed.push(name);
    } catch (e) {
      failed.push({ name, error: '清理平台不适用技能失败：' + String(e && e.message ? e.message : e) });
    }
  };
  // 旧版本曾同步全部内置技能：源目录里仍有、但本平台不适用的条目先清理目标副本。
  for (const name of names.slice().sort()) {
    if (!name.endsWith('.md')) continue;
    const src = path.join(srcDir, name);
    if (!isRegularFile(src)) continue;
    if (skillAppliesToPlatform(name, platform)) continue;
    skipped.push(name);
    removeStaleBuiltin(name);
  }
  for (const name of names.slice().sort()) {
    if (!name.endsWith('.md')) {
      continue;
    }
    const src = path.join(srcDir, name);
    if (!isRegularFile(src)) {
      continue; // 目录名以 .md 结尾之类：不当技能
    }
    if (!skillAppliesToPlatform(name, platform)) {
      continue; // 已在上面的平台清理循环中登记 skipped/removed
    }
    const dst = path.join(dstDir, name);
    const srcHash = contentFingerprint(src);
    if (srcHash.length > 0 && isRegularFile(dst) && contentFingerprint(dst) === srcHash) {
      unchanged.push(name); // 内容逐字节相同：真幂等
      continue;
    }
    const tmp = path.join(dstDir, TMP_PREFIX + name);
    try {
      fs.copyFileSync(src, tmp);
      fs.renameSync(tmp, dst); // 同目录 rename：覆盖原子
      copied.push(name);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch (e2) {
        // 清不掉就算了，sweepTmp 下次收
      }
      failed.push({ name, error: String(e && e.message ? e.message : e) });
    }
  }
  return { copied, unchanged, skipped, removed, failed, platform };
}

module.exports = {
  contentFingerprint,
  syncSkills,
  skillAppliesToPlatform,
  normalizePlatform,
  SKILL_PLATFORMS,
  TMP_PREFIX,
};
