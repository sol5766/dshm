// Restores the eight identity files from tools/qa-identity/backup/manifest.json.
// R63-1: verify every backup file (sha256) BEFORE writing anything, so a
// drifted/corrupted backup aborts without partially restoring or deleting the
// backup. Normal flow (apply -> restore) is unchanged.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BACKUP = path.join(HERE, 'backup');
const MANIFEST = path.join(BACKUP, 'manifest.json');
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

function fail(message) {
  console.error('restore.mjs: ' + message);
  process.exit(1);
}

if (!fs.existsSync(MANIFEST)) {
  fail('没有找到备份清单 ' + path.relative(ROOT, MANIFEST) + '：当前没有未恢复的 QA 身份替换，无需 restore');
}
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
} catch (err) {
  fail('备份清单无法解析: ' + err.message);
}
if (!Array.isArray(manifest) || manifest.length === 0) {
  fail('备份清单为空或格式错误');
}

// Phase 1: verify every row without touching the working tree.
const rows = [];
for (const row of manifest) {
  if (!row || typeof row.rel !== 'string' || typeof row.backup !== 'string' || typeof row.sha !== 'string') {
    fail('备份清单条目格式错误');
  }
  const target = path.resolve(ROOT, row.rel.split(/[\\/]+/).join(path.sep));
  const backupPath = path.resolve(ROOT, row.backup.split(/[\\/]+/).join(path.sep));
  const relToRoot = path.relative(ROOT, target);
  const relToBackup = path.relative(BACKUP, backupPath);
  if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot) || row.rel.includes('..')) {
    fail('清单目标路径越界: ' + row.rel);
  }
  if (relToBackup.startsWith('..') || path.isAbsolute(relToBackup)) {
    fail('清单备份路径越界: ' + row.backup);
  }
  let text;
  try {
    text = fs.readFileSync(backupPath, 'utf8');
  } catch (err) {
    fail('备份文件缺失: ' + row.rel + ' (' + err.message + ')');
  }
  if (sha(text) !== row.sha) { fail('backup drift: ' + row.rel); }
  rows.push({ rel: row.rel, target, text });
}

// Phase 2: all backups verified — write them back, then drop the backup.
try {
  for (const row of rows) {
    fs.writeFileSync(row.target, row.text);
  }
} catch (err) {
  fail('恢复写入失败（备份保留，可修复后重试）: ' + err.message);
}
fs.rmSync(BACKUP, { recursive: true, force: true });
console.log(JSON.stringify({ restored: rows.length, ok: true }));