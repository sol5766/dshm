import { join } from 'node:path';
import { applyPlans, planWrite } from './safe-apply.mjs';

const digest = /^[a-f0-9]{64}$/;

function member(descriptor) {
  if (!descriptor || !Number.isSafeInteger(descriptor.bytes) || descriptor.bytes <= 0 ||
      typeof descriptor.sha256 !== 'string' || !digest.test(descriptor.sha256)) {
    throw new Error('Invalid storage authority writer descriptor');
  }
  return { bytes: descriptor.bytes, sha256: descriptor.sha256 };
}

export function writeStorageAuthorityCapability(resourceDir, coreVersion, archiveSha256, writers) {
  if (typeof coreVersion !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(coreVersion) ||
      coreVersion.includes('..') || typeof archiveSha256 !== 'string' || !digest.test(archiveSha256)) {
    throw new Error('Invalid storage authority core identity');
  }
  const manifest = {
    formatVersion: 1,
    protocol: 'dshm-home-authority-v1',
    coreVersion,
    coreIdentity: 'sha256:' + archiveSha256,
    workspaceWriter: member(writers?.workspaceWriter),
    sessionWriter: member(writers?.sessionWriter),
  };
  const path = join(resourceDir, 'resources', 'app', 'dshm-storage-authority.json');
  const content = JSON.stringify(manifest, null, 2) + '\n';
  const plan = planWrite(path, content);
  applyPlans([plan], { content: new Map([[path, content]]) });
  return { path, changed: plan.changed };
}
