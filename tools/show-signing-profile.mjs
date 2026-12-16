#!/usr/bin/env node
/**
 * 打印签名 Profile（.p7b）的可读信息：bundle / 类型 / app-id / UDID 数 / allowed-acls。
 *
 * 用途：新增 ACL 后，先证明新生成的 debug Profile 真的带上了目标权限，再去打包。
 * 直接 `cat` p7b 是乱码；这里只解析内嵌的 provision JSON，不验签（验签另用 hap-sign-tool）。
 *
 * 用法：node tools/show-signing-profile.mjs <file.p7b>
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('用法：node tools/show-signing-profile.mjs <file.p7b>');
  process.exit(2);
}

const text = readFileSync(file).toString('latin1');
const start = text.indexOf('{"version-name"');
if (start < 0) {
  console.error(`❌ ${file} 里找不到 provision JSON（不是有效的 p7b？）`);
  process.exit(1);
}

let depth = 0;
let end = -1;
let inString = false;
let escaped = false;
for (let i = start; i < text.length; i += 1) {
  const ch = text[i];
  if (inString) {
    if (escaped) escaped = false;
    else if (ch === '\\') escaped = true;
    else if (ch === '"') inString = false;
    continue;
  }
  if (ch === '"') inString = true;
  else if (ch === '{') depth += 1;
  else if (ch === '}') {
    depth -= 1;
    if (depth === 0) { end = i; break; }
  }
}

if (end < 0) {
  console.error(`❌ ${file} 的 provision JSON 不完整`);
  process.exit(1);
}

const profile = JSON.parse(text.slice(start, end + 1));
const info = profile['bundle-info'] ?? {};
const acls = profile.acls?.['allowed-acls'] ?? [];
const devices = profile['debug-info']?.['device-ids'] ?? [];

console.log(`file       ${file}`);
console.log(`bundle     ${info['bundle-name'] ?? ''}`);
console.log(`type       ${profile.type ?? ''}`);
console.log(`app-id     ${info['app-identifier'] ?? ''}`);
console.log(`team-id    ${info['developer-id'] ?? ''}`);
console.log(`validity   ${profile.validity?.['not-before'] ?? ''} → ${profile.validity?.['not-after'] ?? ''}`);
console.log(`devices    ${devices.length}`);
console.log(`acls       ${acls.length}`);
for (const acl of acls) console.log(`  - ${acl}`);
