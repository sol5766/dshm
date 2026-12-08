import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const settingsFile = 'node_modules/@deepseek-ai/dsh-settings/lib/index.js';
const upstreamHash = '411ae83e6ce9c082ba965f04f9104b42bc3400f98ff4f5546af49c0c54ad7747';
const marker = 'const dshmDescribeForms = Symbol("dshmDescribeForms");';
const describe = '\tdescribe(options) {\n\t\tconst active';
const listForms = '\t\tconst descriptors = this.ownerContext.configEditor.configuration().flatMap(({ entry, inherited, override }) => {';
const renderValues = '\t\t\tconst value = projectForm(form, plainConfig(entry.fiber.effectiveConfig));';

const updateDoc = '\t/** Merge editable fields into an entry\'s config.\n\t* @param ns Profile entry id.\n\t* @param patch Fields to merge.';
const touchMethods = '\t[dshmTouchEntry](entry) {\n'
  + '\t\tconst schema = this.schema(entry);\n'
  + '\t\tif (schema === void 0 || entry.fiber === void 0 || entry.fiber.runtime === null || entry.fiber.state !== 2) return void 0;\n'
  + '\t\tconst form = volatileForm(schema);\n'
  + '\t\tif (form === void 0) return void 0;\n'
  + '\t\tconst raw = JSON.stringify([\n'
  + '\t\t\tentry.fiber.uid,\n'
  + '\t\t\tschema.toJSON(),\n'
  + '\t\t\tentry.options.config ?? {}\n'
  + '\t\t]);\n'
  + '\t\tconst autoGenerate = this.presentations.get(entry.fiber.ctx.fiber)?.auto ?? true;\n'
  + '\t\tconst previous = this.revisions.get(entry.id);\n'
  + '\t\tconst revision = previous === void 0 ? 0 : previous.revision + Number(previous.raw !== raw);\n'
  + '\t\tthis.revisions.set(entry.id, {\n'
  + '\t\t\traw,\n'
  + '\t\t\trevision,\n'
  + '\t\t\tns: entry.options.id,\n'
  + '\t\t\tautoGenerate\n'
  + '\t\t});\n'
  + '\t\tif (previous?.raw !== raw || previous.autoGenerate !== autoGenerate) this.ownerContext.emit("settings/document-updated", entry.options.id, revision);\n'
  + '\t\treturn { ns: entry.options.id, revision };\n'
  + '\t}\n'
  + '\tdescribeNamespace(ns, options) {\n'
  + '\t\tconst entry = this.ownerContext.configEditor.entries().find((row) => row.options.id === ns);\n'
  + '\t\tif (entry === void 0) return void 0;\n'
  + '\t\tconst configuration = this.ownerContext.configEditor.configuration().find((row) => row.entry.id === entry.id);\n'
  + '\t\tif (configuration === void 0) return void 0;\n'
  + '\t\tconst probe = this[dshmTouchEntry](entry);\n'
  + '\t\tif (probe === void 0) return void 0;\n'
  + '\t\tconst schema = this.schema(entry);\n'
  + '\t\tconst form = volatileForm(schema);\n'
  + '\t\tconst value = projectForm(form, plainConfig(entry.fiber.effectiveConfig));\n'
  + '\t\tconst resolved = interpolate(entry.fiber.ctx, configuration.inherited);\n'
  + '\t\tconst base = projectForm(form, plainConfig(inheritedConfig(entry.fiber.runtime, resolved)));\n'
  + '\t\tconst user = projectForm(form, configuration.override);\n'
  + '\t\tconst redacted = redactSecrets(form, value);\n'
  + '\t\treturn {\n'
  + '\t\t\tautoGenerate: this.presentations.get(entry.fiber.ctx.fiber)?.auto ?? true,\n'
  + '\t\t\tns: entry.options.id,\n'
  + '\t\t\tschema: form.toJSON(),\n'
  + '\t\t\trevision: probe.revision,\n'
  + '\t\t\tapplies: "live",\n'
  + '\t\t\tvalue: options?.redactSecrets ? redacted.value : value,\n'
  + '\t\t\tbase: options?.redactSecrets ? redactSecrets(form, base).value : base,\n'
  + '\t\t\tuser: options?.redactSecrets ? redactSecrets(form, user).value : user,\n'
  + '\t\t\t...options?.redactSecrets ? { secrets: redacted.secrets } : {}\n'
  + '\t\t};\n'
  + '\t}\n';

const changes = [
  ['var SettingsForms = class', marker + '\nconst dshmTouchEntry = Symbol("dshmTouchEntry");\nvar SettingsForms = class'],
  ['\t\t\t\tthis.describe();',
    '\t\t\t\tif (globalThis.__dshmStartupSettingsRevisions === true) this[dshmDescribeForms](undefined, false);\n'
    + '\t\t\t\telse this.describe();'],
  [describe, '\tdescribe(options) {\n\t\treturn this[dshmDescribeForms](options, true);\n\t}\n'
    + '\t[dshmDescribeForms](options, includeValues) {\n\t\tconst active'],
  [listForms, '\t\tconst editor = this.ownerContext.configEditor;\n'
    + '\t\tconst entries = includeValues ? editor.configuration() : editor.entries().map(entry => ({ entry }));\n'
    + '\t\tconst descriptors = entries.flatMap(({ entry, inherited, override }) => {'],
  [renderValues, '\t\t\tif (!includeValues) return [];\n' + renderValues],
  [updateDoc, touchMethods + updateDoc],
  ['\t\t\tconst descriptor = this.describe().find((row) => row.ns === ns);',
    '\t\t\tconst descriptor = this[dshmTouchEntry](entry);'],
  ['\t\tthis.describe();\n\t}\n\tschema(entry) {',
    '\t\tthis[dshmTouchEntry](entry);\n\t}\n\tschema(entry) {'],
];

function replaceOne(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Review settings startup anchor: ' + before.trim().slice(0, 64));
  return source.replace(before, () => after);
}

export function settingsStartupSource(source, enabled = true) {
  let original = source;
  if (source.includes(marker)) {
    for (const [before, after] of changes.toReversed()) original = replaceOne(original, after, before);
  }
  if (createHash('sha256').update(original).digest('hex') !== upstreamHash) {
    throw new Error('Review upstream settings revisions and startup configuration projection');
  }
  if (!enabled) return original;
  return changes.reduce((text, [before, after]) => replaceOne(text, before, after), original);
}

export function patchSettingsStartup(stage) {
  const file = join(stage, settingsFile);
  const current = readFileSync(file, 'utf8');
  const next = settingsStartupSource(current);
  if (current === next) return;
  const temp = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(temp, next);
  renameSync(temp, file);
}
