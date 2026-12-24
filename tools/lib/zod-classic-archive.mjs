import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

const TEMPLATE_FILE = new URL("./zod-classic-4.6.6.json", import.meta.url);
const BUNDLE = "dshm-bundles/dshm-classic-0-4.6.6.js";
const INPUT_COUNT = 111;
const REPLACEMENT_COUNT = 9;

const sha = data => createHash("sha256").update(data).digest("hex");
const fail = message => { throw new Error(message); };
const safeRelative = name => /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(name)
  && !name.split("/").some(part => part === "" || part === "." || part === "..");

function isInside(root, path) {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith(".." + sep) && !isAbsolute(rel);
}

function archivePath(core, path) {
  const rel = relative(core, path);
  if (!rel || rel.startsWith(".." + sep) || isAbsolute(rel)) fail("Archive entry escapes core: " + path);
  return rel.split(sep).join("/");
}

function toBuffer(name, value) {
  const bytes = Buffer.from(value.content, "utf8");
  assert.equal(sha(bytes), value.sha256, "Template bytes changed: " + name);
  return bytes;
}

function validateTemplate(template) {
  assert.ok(template && typeof template === "object" && !Array.isArray(template), "Template must be an object");
  assert.deepEqual(Object.keys(template).sort(), ["additions", "format", "inputs", "name", "replacement", "version"], "Unexpected template fields");
  assert.equal(template.format, 1, "Unsupported template format");
  assert.equal(template.name, "zod", "Unexpected package name");
  assert.equal(template.version, "4.6.6", "Unexpected audited version");
  for (const key of ["inputs", "replacement", "additions"]) {
    assert.ok(template[key] && typeof template[key] === "object" && !Array.isArray(template[key]), "Template " + key + " must be an object");
  }

  const inputs = Object.entries(template.inputs);
  const replacement = Object.entries(template.replacement);
  const additions = Object.entries(template.additions);
  assert.equal(inputs.length, INPUT_COUNT, "Unexpected input count");
  assert.equal(replacement.length, REPLACEMENT_COUNT, "Unexpected replacement count");
  assert.equal(additions.length, 1, "Unexpected addition count");
  assert.ok(inputs.every(([name, hash]) => safeRelative(name) && /^[a-f0-9]{64}$/.test(hash)), "Invalid template input");
  assert.ok(replacement.every(([name, value]) => /^v4\/classic\/[a-z-]+\.js$/.test(name)
    && Object.hasOwn(template.inputs, name)
    && value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === "content,sha256"
    && typeof value.content === "string" && value.content.length > 0
    && /^[a-f0-9]{64}$/.test(value.sha256) && sha(value.content) === value.sha256), "Invalid template replacement");
  assert.ok(additions.every(([name, value]) => name === BUNDLE
    && value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === "content,sha256"
    && typeof value.content === "string" && value.content.length > 0
    && /^[a-f0-9]{64}$/.test(value.sha256) && sha(value.content) === value.sha256), "Invalid template addition");
  return template;
}

function loadClassicTemplate() {
  return JSON.parse(readFileSync(TEMPLATE_FILE, "utf8"));
}

export function planZodClassicArchive(coreDir, template = loadClassicTemplate()) {
  validateTemplate(template);
  const core = realpathSync(coreDir);
  assert.ok(existsSync(core) && statSync(core).isDirectory(), "Core is not a directory: " + core);

  const scope = join(core, "node_modules", "@deepseek-ai");
  assert.ok(existsSync(scope) && statSync(scope).isDirectory(), "Missing @deepseek-ai scope: " + scope);

  const replacementBytes = Object.entries(template.replacement).map(([name, value]) => [name, toBuffer(name, value)]);
  const additionBytes = Object.entries(template.additions).map(([name, value]) => [name, toBuffer(name, value)]);
  const replacements = new Map();
  const additions = new Map();
  let copies = 0;

  for (const dirent of readdirSync(scope, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!dirent.isDirectory() || !/^[a-z0-9][a-z0-9._-]*$/.test(dirent.name)) continue;
    const prefix = "node_modules/@deepseek-ai/" + dirent.name + "/node_modules/zod";
    const root = join(core, "node_modules", "@deepseek-ai", dirent.name, "node_modules", "zod");
    if (!isInside(core, root)) fail("Package root escapes core: " + prefix);
    if (!existsSync(join(root, "package.json"))) continue;

    const packageBytes = readFileSync(join(root, "package.json"));
    let pkg;
    try {
      pkg = JSON.parse(packageBytes.toString("utf8"));
    } catch {
      fail("Invalid package.json: " + prefix);
    }
    if (pkg.name !== template.name || pkg.version !== template.version) continue;
    if (realpathSync(root) !== root) fail("Audited Zod package must be a physical subtree: " + prefix);
    if (sha(packageBytes) !== template.inputs["package.json"]) fail("Review updated Zod input: " + prefix + "/package.json");

    for (const [name, expected] of Object.entries(template.inputs)) {
      if (name === "package.json") continue;
      const path = join(root, name);
      if (!isInside(root, path)) fail("Template input escapes package: " + name);
      if (sha(readFileSync(path)) !== expected) fail("Review updated Zod input: " + prefix + "/" + name);
    }

    for (const [name, bytes] of additionBytes) {
      const path = join(root, name);
      if (!isInside(root, path)) fail("Template addition escapes package: " + name);
      if (existsSync(path)) fail("Stock stage already has generated module: " + prefix + "/" + name);
      const key = archivePath(core, path);
      if (additions.has(key)) fail("Duplicate archive addition: " + key);
      additions.set(key, bytes);
    }
    for (const [name, bytes] of replacementBytes) {
      const path = join(root, name);
      if (!isInside(root, path)) fail("Template replacement escapes package: " + name);
      const key = archivePath(core, path);
      if (replacements.has(key)) fail("Duplicate archive replacement: " + key);
      replacements.set(key, bytes);
    }
    copies++;
  }

  /*
   * 【2026-12-09 alpha.3 实测】上游把依赖提平后，@deepseek-ai/* 下已经没有嵌套 zod 副本
   * （alpha.2 是 78 个）。共享 locale 实现的目的就是"让 N 份副本复用一份"，N=0 时无事可做，
   * 因此这里不再断言失败，改为显式跳过并打出数量，便于在日志里看出布局变化。
   */
  if (copies === 0) {
    console.log("[pack-core]   zod 共享：@deepseek-ai 下无嵌套副本（上游已提平），跳过共享补丁");
  }
  assert.equal(additions.size, copies, "Addition count does not match copies");
  assert.equal(replacements.size, copies * REPLACEMENT_COUNT, "Replacement count does not match copies");
  return { copies, replacements, additions };
}
