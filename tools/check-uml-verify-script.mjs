#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import execution from '../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs';
import protocol from '../hostcore/plugins/dshm-vm-bash/lib/uml-exec-protocol.cjs';

const src = readFileSync(new URL('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs', import.meta.url), 'utf8');
const verify = execution.verifyWorkspace;
let command;
await verify({ exec(text) { command = text; return { code: 0, stdout: 'DSHM_HOSTFS_VERIFIED' }; } });
const match = /^\/bin\/sh <<'DSHM_VERIFY_EOF'\n([\s\S]*)\nDSHM_VERIFY_EOF$/.exec(command);
assert.ok(match, 'script must come from trusted console input');
execFileSync('/bin/sh', ['-n'], { input: match[1] });
const { wire } = protocol.encodeCommand(command);
assert.ok(wire.split('\n').every(line => Buffer.byteLength(line) < 1024));
execFileSync('/bin/sh', ['-n'], { input: wire });
await assert.rejects(verify({ exec: () => ({ code: 0, stdout: '' }) }));
assert.match(src, /await verifyWorkspace\(sess, wantNetwork, false\)/);
console.log('PASS verifier syntax, console delivery, marker and startup inventory exclusion');
