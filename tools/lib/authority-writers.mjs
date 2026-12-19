import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { addWorkspaceProofWriter, workspaceB71Sha256, workspaceV11Sha256, workspaceRc2V11Sha256 } from './workspace-proof-writer.mjs';
import { addWorkspaceMkdirReuse, workspaceBeforeMkdirReuseSha256, workspaceRc2BeforeMkdirReuseSha256 } from './workspace-mkdir-reuse.mjs';

// Pin each build as a pair. RC.2 changes per-record JSON formatting and session
// validation/listing (including rewind), but leaves the write sites intact.
// Its expected outputs are the reviewed upstream diff applied to the protected
// B71 writers. A valid file from the other build must never complete this pair.
const contracts = [
  {
    version: '0.2.3-alpha.3',
    workspace: workspaceB71Sha256,
    workspaceV11: workspaceV11Sha256,
    workspaceProof: workspaceBeforeMkdirReuseSha256,
    sessions: '6f2ec2bf2cac034da70c646257935ff68d525cffd121b7e848b32d10de79a58b',
    sessionsV3: 'c43f3e25aa6f5c8e18dc0c3a1805a778e1212e7b5da41a199f6fb80133cd4e1b',
    final: {
      workspace: '5bc05342db5d21dace5f7fb06c0f82826eaa2c6bce03c97772eb3e0a60156806',
      sessions: 'df6ae8d50e1016af454b27bcbf81291afc0fdcf11c8eab5837bc91753c8d322d',
    },
  },
  {
    version: '0.3.0-rc.2',
    workspace: 'dbf03390337fd5d2072cbc27f5029073d1c379f65d75dc60a22811f045952de9',
    workspaceV11: workspaceRc2V11Sha256,
    workspaceProof: workspaceRc2BeforeMkdirReuseSha256,
    sessions: 'dfc53b88323cf9c15b6de16c29a02a816f3f3881d1b9edc216832f38dfb5f51c',
    sessionsV3: 'a8901dd08258ef3084663ebaff79ad72f07457885842708c129e46ff8d2061d1',
    final: {
      workspace: '5dca7647491a0ee98d3eb8453d2ddd05bc79b646569aeb36c69dd8ded4134a6c',
      sessions: 'd5a36b2b38e5f08c28a52887a2390c64afc002bec0548e0a536271b536b57eb2',
    },
  },
  {
    // rc.4's two writer modules are byte-identical to rc.2 (only package.json
    // version advanced), so the reviewed rc.2 transform and outputs carry over.
    version: '0.3.0-rc.4',
    workspace: 'dbf03390337fd5d2072cbc27f5029073d1c379f65d75dc60a22811f045952de9',
    workspaceV11: workspaceRc2V11Sha256,
    workspaceProof: workspaceRc2BeforeMkdirReuseSha256,
    sessions: 'dfc53b88323cf9c15b6de16c29a02a816f3f3881d1b9edc216832f38dfb5f51c',
    sessionsV3: 'a8901dd08258ef3084663ebaff79ad72f07457885842708c129e46ff8d2061d1',
    final: {
      workspace: '5dca7647491a0ee98d3eb8453d2ddd05bc79b646569aeb36c69dd8ded4134a6c',
      sessions: 'd5a36b2b38e5f08c28a52887a2390c64afc002bec0548e0a536271b536b57eb2',
    },
  },
];
const modules = { workspace: 'dsh-storage-json', sessions: 'dsh-session-persistence-jsonl' };
const sha256 = value => createHash('sha256').update(value).digest('hex');
const helper = readFileSync(new URL('./authority-writer-lease.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function replaceOne(source, oldText, newText) {
  assert.equal(source.split(oldText).length, 2, `unexpected anchor ${oldText.slice(0, 110)}`);
  return source.replace(oldText, () => newText);
}

function guardWrites(source, first, next, indent, path, operation, markAtEntry = false, inherited = '') {
  const start = source.indexOf(first);
  const end = source.indexOf(next, start);
  assert.ok(start >= 0 && end > start && source.indexOf(first, start + 1) === -1);
  const wrapped = source.slice(start, end).split('\n').map(line => line ? '\t' + line : '').join('\n');
  return source.slice(0, start) +
    `${indent}return dshmWithAuthorityWriter("sessions", ${path}, "${operation}", async (beforeAuthorityWrite) => {\n` +
    (markAtEntry ? `${indent}\tbeforeAuthorityWrite();\n` : '') +
    wrapped + `${indent}}${inherited ? `, ${inherited}` : ''});\n` + source.slice(end);
}

function transformWriter(kind, source, contract) {
  assert.equal(sha256(source), contract[kind], `unexpected stock ${contract.version} ${kind} writer`);
  let candidate = source;
  let code = helper;
  if (kind === 'workspace') {
    candidate = replaceOne(candidate, 'async function writeAtomic(path, data) {',
      'async function writeAtomic(path, data, beforeAuthorityWrite) {');
    candidate = replaceOne(candidate, '\t\tawait rename(tmp, path);',
      '\t\tbeforeAuthorityWrite?.();\n\t\tawait rename(tmp, path);');
    candidate = replaceOne(candidate,
      '\t\tconst write = writeAtomic(this.path, serialize(this.descriptor.name, this.state));',
      '\t\tconst data = serialize(this.descriptor.name, this.state);\n' +
      '\t\tconst write = this.descriptor.name === "workspace"\n' +
      '\t\t\t? dshmWithAuthorityWriter("workspace", this.path, "publish", (mark) => writeAtomic(this.path, data, mark))\n' +
      '\t\t\t: writeAtomic(this.path, data);');
  } else {
    code += `
async function dshmWin32AuthorityPublish(beforeAuthorityWrite, publish) {
  try {
    await publish();
  } catch (error) {
    if (error?.code !== "EEXIST") beforeAuthorityWrite?.();
    throw error;
  }
  beforeAuthorityWrite?.();
}
`;
    candidate = replaceOne(candidate, 'async function dshmPublishExclusive(fsImpl, from, to) {',
      'async function dshmPublishExclusive(fsImpl, from, to, beforeAuthorityWrite) {');
    candidate = replaceOne(candidate, '\tawait renameFn(from, to);',
      '\tbeforeAuthorityWrite?.();\n\tawait renameFn(from, to);');
    const materialize = '\t\tif (process.platform === "win32") await this.materializeWin32(project, dir, finalPath, meta.id, content);\n' +
      '\t\telse await this.materializePosix(project, dir, finalPath, meta.id, content);';
    candidate = replaceOne(candidate, materialize,
      '\t\tawait dshmWithAuthorityWriter("sessions", this.root, "materialize", (mark) => process.platform === "win32"\n' +
      '\t\t\t? this.materializeWin32(project, dir, finalPath, meta.id, content, mark)\n' +
      '\t\t\t: this.materializePosix(project, dir, finalPath, meta.id, content, mark), inheritedMark);');
    for (const method of ['materializePosix', 'materializeWin32']) {
      candidate = replaceOne(candidate, `async ${method}(project, dir, finalPath, id, content) {`,
        `async ${method}(project, dir, finalPath, id, content, beforeAuthorityWrite) {`);
    }
    candidate = replaceOne(candidate, 'await dshmPublishExclusive({ access, rename }, tmp, finalPath);',
      'await dshmPublishExclusive({ access, rename }, tmp, finalPath, beforeAuthorityWrite);');
    candidate = replaceOne(candidate, 'await publishNewFileWin32(tmp, finalPath);',
      'await dshmWin32AuthorityPublish(beforeAuthorityWrite, () => publishNewFileWin32(tmp, finalPath));');
    candidate = guardWrites(candidate, '\t\tconst handle = await open(path, "a");\n',
      '\t}\n\tasync rollbackAppend(path, size)', '\t\t', 'this.root', 'append', true, 'inheritedMark');
    candidate = guardWrites(candidate, '\t\tawait truncate(path, offset);\n',
      '\t}\n\t/**', '\t\t', 'this.root', 'truncate-tail', true, 'inheritedMark');

    // A torn frame might contain complete recoverable events. Keep the old
    // truncation and their replay under one writer lease so a direct reader
    // cannot observe the shorter, valid intermediate prefix.
    const recovery = [
      '\t\tif (this.state.tornTruncateTo !== void 0) {',
      '\t\t\tawait this.storage.truncateTornTail(this.header, this.state.tornTruncateTo);',
      '\t\t\tthis.state.tornTruncateTo = void 0;',
      '\t\t}',
      '\t\tif (this.state.recoveredTail !== void 0) {',
      '\t\t\tif (this.state.recoveredTail.length > 0) await this.storage.persistBatch(this.header, this.state.recoveredTail, this.state.materialized, this.state.inheritedEventCount);',
      '\t\t\tthis.state.recoveredTail = void 0;',
      '\t\t}',
    ].join('\n');
    candidate = replaceOne(candidate, recovery, [
      '\t\tconst recovered = (this.state.recoveredTail?.length ?? 0) > 0;',
      '\t\tif (this.state.tornTruncateTo !== void 0 && recovered) {',
      '\t\t\tawait this.storage.withTailRecoveryAuthority((mark) => this.recoverPendingTail(mark));',
      '\t\t} else if (this.state.tornTruncateTo !== void 0 || recovered) {',
      '\t\t\tawait this.recoverPendingTail();',
      '\t\t} else this.state.recoveredTail = void 0;',
    ].join('\n'));
    const recoveryHelper = recovery
      .replace('this.state.tornTruncateTo);', 'this.state.tornTruncateTo, inheritedMark);')
      .replace('this.state.inheritedEventCount);', 'this.state.inheritedEventCount, inheritedMark);');
    const recoveryMethodAnchor = '\tasync ensureLease() {';
    candidate = replaceOne(candidate, recoveryMethodAnchor,
      `\tasync recoverPendingTail(inheritedMark) {\n${recoveryHelper}\n\t}\n${recoveryMethodAnchor}`);
    for (const signature of [
      'persistBatch(header, events, isMaterialized, inheritedEventCount)',
      'materialize(meta, inheritedEventCount, events)',
      'appendLines(meta, events)',
      'truncateTornTail(header, truncateTo)',
      'repair(meta, offset)',
    ]) {
      candidate = replaceOne(candidate, `async ${signature} {`, `async ${signature.slice(0, -1)}, inheritedMark) {`);
    }
    for (const target of ['this.appendLines(header, events)', 'this.materialize(header, inheritedEventCount, events)',
      'this.repair(header, truncateTo)']) {
      candidate = replaceOne(candidate, `await ${target};`, `await ${target.slice(0, -1)}, inheritedMark);`);
    }
    candidate = replaceOne(candidate, '\tasync truncateTornTail(header, truncateTo, inheritedMark) {',
      '\twithTailRecoveryAuthority(write) {\n' +
      '\t\treturn dshmWithAuthorityWriter("sessions", this.root, "recover-tail", write);\n' +
      '\t}\n\tasync truncateTornTail(header, truncateTo, inheritedMark) {');
    candidate = replaceOne(candidate,
      '\t\t\tprepared = await prepareJsonlMigration({\n\t\t\t\tsourcePath: selected.sourcePath,',
      '\t\t\tprepared = await prepareJsonlMigration({\n\t\t\t\tauthorityRoot: this.root,\n\t\t\t\tsourcePath: selected.sourcePath,');
    candidate = guardWrites(candidate,
      '\tlet staged = await writeSyncedTemp(currentPath, suffix, compression, artifact, options.format, void 0, internals);\n',
      '}\nasync function prepareMigration(options, internals)', '\t', 'options.authorityRoot', 'migration');
    candidate = replaceOne(candidate, 'async function publishCurrentExclusive(staged, currentPath, internals) {',
      'async function publishCurrentExclusive(staged, currentPath, internals, beforeAuthorityWrite) {');
    candidate = replaceOne(candidate, 'await internals.publishNewWin32(staged, currentPath);',
      'await dshmWin32AuthorityPublish(beforeAuthorityWrite, () => internals.publishNewWin32(staged, currentPath));');
    candidate = replaceOne(candidate, 'await dshmPublishExclusive(internals.fs, staged, currentPath);',
      'await dshmPublishExclusive(internals.fs, staged, currentPath, beforeAuthorityWrite);');
    candidate = replaceOne(candidate, 'await publishCurrentExclusive(staged.path, currentPath, internals);',
      'await publishCurrentExclusive(staged.path, currentPath, internals, beforeAuthorityWrite);');
  }
  const boundary = candidate.indexOf('//#region');
  assert.ok(boundary > 0);
  return candidate.slice(0, boundary) + code + '\n' + candidate.slice(boundary);
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const atomicTail = readFileSync(new URL('./authority-atomic-tail.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function replaceAtomicAnchor(source, anchor, value) {
  assert.equal(source.split(anchor).length, 2, `stale V3 anchor ${anchor.slice(0, 100)}`);
  return source.replace(anchor, () => value);
}

function transformAtomicTail(v3, contract) {
  assert.equal(digest(v3), contract.sessionsV3);
  let source = String(v3);
  const recover = '\t\tif (this.state.tornTruncateTo !== void 0 && recovered) {\n' +
    '\t\t\tawait this.storage.withTailRecoveryAuthority((mark) => this.recoverPendingTail(mark));';
  source = replaceAtomicAnchor(source, recover, `\t\tif (this.state.recoveryDirectoryPending === true) {
\t\t\tawait this.storage.syncRecoveredTailDirectory(this.header);
\t\t\tthis.state.recoveryDirectoryPending = false;
\t\t}
\t\tif (this.state.tornTruncateTo !== void 0 && recovered) {
\t\t\tif (process.platform === "win32") await this.storage.withTailRecoveryAuthority((mark) => this.recoverPendingTail(mark));
\t\t\telse await this.recoverPendingTailAtomically();`);
  const handleAnchor = '\tasync recoverPendingTail(inheritedMark) {';
  source = replaceAtomicAnchor(source, handleAnchor, `\tasync recoverPendingTailAtomically() {
\t\tawait this.storage.publishRecoveredTail(this.header, this.state.tornTruncateTo, this.state.recoveredTail,
\t\t\tthis.state.recoverySourceRevision, () => {
\t\t\t\tthis.state.recoveryDirectoryPending = true;
\t\t\t\tthis.state.recoverySourceRevision = void 0;
\t\t\t\tthis.state.tornTruncateTo = void 0;
\t\t\t\tthis.state.recoveredTail = void 0;
\t\t\t\tthis.state.primed = void 0;
\t\t\t});
\t\tthis.state.recoveryDirectoryPending = false;
\t}
${handleAnchor}`);
  const revision = '\t\t\t\trecoveredTail: stored.recoveredTail,\n\t\t\t\tinheritedEventCount: stored.inheritedEventCount,\n\t\t\t\tprimed: stored';
  source = replaceAtomicAnchor(source, revision, revision.replace('inheritedEventCount: stored.inheritedEventCount,',
    'inheritedEventCount: stored.inheritedEventCount,\n\t\t\t\trecoverySourceRevision: stored.revision,'));
  const backendAnchor = '\twithTailRecoveryAuthority(write) {';
  source = replaceAtomicAnchor(source, backendAnchor, `\tasync publishRecoveredTail(header, prefixLength, events, revision, installed) {
\t\tif (this.compression !== "zstd") throw new Error("atomic tail replay requires zstd session persistence");
\t\tconst tail = await this.encodeEventBatch(events);
\t\tconst path = logPath(this.root, header.cwd, header.id, this.compression);
\t\tthis.coldLogMemo.delete(header.id);
\t\tawait this.withTailRecoveryAuthority((mark) => dshmPublishRecoveredTail(path, prefixLength, tail, revision,
\t\t\tmark, installed, (directory) => this.syncDirPosix(directory)));
\t}
\tasync syncRecoveredTailDirectory(header) {
\t\tconst directory = dirname(logPath(this.root, header.cwd, header.id, this.compression));
\t\tawait this.withTailRecoveryAuthority((mark) => {
\t\t\tmark();
\t\t\treturn this.syncDirPosix(directory);
\t\t});
\t}
${backendAnchor}`);
  const declarations = '//#region lib/types/win32.js';
  return replaceAtomicAnchor(source, declarations, atomicTail + '\n' + declarations);
}

function readMember(file, member) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile()) throw new Error('expected a regular staged file');
    return { data: readFileSync(file), stat };
  } catch (cause) {
    throw new Error(`Authority writer V11 cannot read ${member}: ${cause.message}`, { cause });
  }
}

function planAuthorityMembers(stage) {
  const members = Object.entries(modules).map(([kind, name]) => {
    const member = `node_modules/@deepseek-ai/${name}/lib/index.js`;
    const file = join(stage, member);
    const { data, stat } = readMember(file, member);
    return { kind, member, file, data, stat, before: sha256(data) };
  });
  const identities = members.map(({ kind }) => {
    const name = '@deepseek-ai/' + modules[kind];
    const member = `node_modules/${name}/package.json`;
    const identity = JSON.parse(readMember(join(stage, member), member).data.toString('utf8'));
    if (identity?.name !== name) {
      throw new Error(`Authority writer V11 package mismatch at ${member}: expected name ${name}`);
    }
    return { kind, name, member, version: identity.version };
  });
  const matches = contracts.filter(c =>
    identities.every(({ kind, version }) => version === c.version) &&
    members.every(({ kind, before }) =>
      before === c[kind] || before === c.final[kind] ||
      (kind === 'workspace' && (before === c.workspaceV11 || before === c.workspaceProof))));
  if (matches.length !== 1) {
    const actual = members.map(m => `${m.member} SHA-256 ${m.before}`).join(', ');
    throw new Error(`Authority writer V11 input mismatch: ${actual}. Expected a matched pair for ${contracts.map(c => c.version).join(' or ')}.`);
  }
  const [contract] = matches;
  return members.map(({ kind, member, file, data, stat, before }) => {
    const expected = contract.final[kind];
    if (before === expected) return { kind, member, file, before, expected, bytes: data.length };
    let output;
    try {
      const input = data.toString('utf8');
      if (kind === 'workspace') {
        const writer = before === contract.workspace ? transformWriter(kind, input, contract) : input;
        if (before !== contract.workspaceProof) assert.equal(sha256(writer), contract.workspaceV11);
        const proof = before === contract.workspaceProof ? writer : addWorkspaceProofWriter(writer);
        assert.equal(sha256(proof), contract.workspaceProof);
        output = Buffer.from(addWorkspaceMkdirReuse(proof));
      } else {
        output = Buffer.from(transformAtomicTail(transformWriter(kind, input, contract), contract));
      }
    } catch (cause) {
      throw new Error(`Authority writer V11 failed to transform ${member}: ${cause.message}`, { cause });
    }
    const generated = sha256(output);
    if (generated !== expected) {
      throw new Error(`Authority writer V11 generated a different payload for ${member}. ` +
        `Expected SHA-256 ${expected}, found ${generated}.`);
    }
    return { kind, member, file, before, expected, stat, data, output, bytes: output.length };
  });
}

function checkMemberHash(edit, expected, operation) {
  const observed = sha256(readMember(edit.file, edit.member).data);
  if (observed !== expected) {
    throw new Error(`Authority writer V11 ${operation} found a changed ${edit.member}. ` +
      `Expected SHA-256 ${expected}, found ${observed}.`);
  }
}

function writeStagedMember(file, bytes, mode) {
  writeFileSync(file, bytes, { flag: 'wx', mode });
  chmodSync(file, mode);
}

function restoreMembers(edits) {
  const errors = [];
  for (const edit of [...edits].reverse()) {
    if (!edit.publicationAttempted) continue;
    try {
      const observed = sha256(readMember(edit.file, edit.member).data);
      if (observed === edit.before) continue;
      if (observed !== edit.expected) throw new Error(`staged member changed to SHA-256 ${observed}`);
      renameSync(edit.backup, edit.file);
      edit.backup = undefined;
      checkMemberHash(edit, edit.before, 'rollback readback');
    } catch (cause) {
      edit.keepBackup = edit.backup !== undefined;
      const backup = edit.keepBackup ? ` Check staged backup ${edit.backup}.` : '';
      errors.push(new Error(`Authority writer V11 could not verify rollback of ${edit.member}: ${cause.message}.${backup}`, { cause }));
    }
  }
  return errors;
}

function removeStaging(directory, edits) {
  const failures = [];
  for (const edit of edits) {
    const paths = edit.keepBackup ? [edit.replacement] : [edit.backup, edit.replacement];
    for (const file of paths) {
      if (!file) continue;
      try { unlinkSync(file); } catch (cause) { if (cause.code !== 'ENOENT') failures.push(cause); }
    }
  }
  if (failures.length === 0 && !edits.some(edit => edit.keepBackup)) {
    try { rmdirSync(directory); } catch (cause) { failures.push(cause); }
  }
  return failures;
}

/** Apply the verified two-member V11 overlay after the ordinary OHOS patches. */
export function patchAuthorityWriters(stage, log = () => {}) {
  const root = resolve(stage);
  const plan = planAuthorityMembers(root);
  const edits = plan.filter(member => member.output !== undefined);
  if (edits.length > 0) {
    // Keep staged files out of the archive source even if packaging is interrupted.
    const directory = mkdtempSync(join(dirname(root), '.dshm-authority-writers-'));
    let failure;
    const errors = [];
    try {
      const device = lstatSync(directory).dev;
      for (const edit of edits) {
        if (edit.stat.dev !== device) throw new Error(`Authority writer V11 staging crosses volumes for ${edit.member}`);
        edit.backup = join(directory, `${edit.kind}.original`);
        edit.replacement = join(directory, `${edit.kind}.v11`);
        const mode = edit.stat.mode & 0o777;
        writeStagedMember(edit.backup, edit.data, mode);
        writeStagedMember(edit.replacement, edit.output, mode);
      }
      for (const edit of plan) checkMemberHash(edit, edit.before, 'preflight');
      for (const edit of edits) {
        edit.publicationAttempted = true;
        renameSync(edit.replacement, edit.file);
      }
      for (const edit of plan) checkMemberHash(edit, edit.expected, 'readback');
    } catch (cause) {
      failure = new Error(`Authority writer V11 could not publish the pair: ${cause.message}`, { cause });
      errors.push(...restoreMembers(edits));
    }
    errors.push(...removeStaging(directory, edits));
    if (errors.length > 0) {
      throw new AggregateError(failure ? [failure, ...errors] : errors,
        `Authority writer V11 staging or rollback failed at ${directory}`);
    }
    if (failure) throw failure;
  }
  log(`[pack-core]   authority writer V11: ${edits.length} replaced, ${plan.length - edits.length} already verified`);
  const record = ({ bytes, expected }) => ({ bytes, sha256: expected });
  return {
    workspaceWriter: record(plan.find(edit => edit.kind === 'workspace')),
    sessionWriter: record(plan.find(edit => edit.kind === 'sessions')),
  };
}
