'use strict';

const { createHash } = require('node:crypto');
const { lstat, readFile } = require('node:fs/promises');
const { basename, dirname, join } = require('node:path');

function workspaceFile(homeDir) {
  return join(homeDir, 'storages', 'workspace.json');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ids(value) {
  return Array.isArray(value) && value.every(id => typeof id === 'string') &&
    new Set(value).size === value.length;
}

function settledWorkspace(serialized) {
  const value = JSON.parse(serialized);
  const global = value?.global;
  const rows = value?.tables?.workspaces;
  if (value?.unit?.name !== 'workspace' || value.unit.version !== 2 ||
      !isRecord(global) || global.initialized !== true || Object.hasOwn(global, 'pendingMutation') ||
      !ids(global.workspaceIds) || !ids(global.archivedSessionIds) || !ids(global.pinnedSessionIds) ||
      !isRecord(rows) || Object.keys(rows).length !== global.workspaceIds.length) return undefined;
  const archived = new Set(global.archivedSessionIds);
  if (global.pinnedSessionIds.some(id => archived.has(id))) return undefined;
  for (const id of global.workspaceIds) {
    const row = rows[id];
    if (!Object.hasOwn(rows, id) || !isRecord(row) || typeof row.path !== 'string' ||
        typeof row.title !== 'string' || !ids(row.sessionIds) ||
        typeof row.createdAt !== 'string' || typeof row.updatedAt !== 'string') return undefined;
  }
  return { global, rows };
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function supportsWorkspaceRecovery(binding) {
  return typeof binding?.dshStageWorkspaceWrite === 'function' &&
    typeof binding.dshCompleteWorkspaceWrite === 'function' &&
    typeof binding.dshPlanWorkspaceRecovery === 'function' &&
    typeof binding.dshRetireWorkspaceRecovery === 'function';
}

function prepareWorkspaceWriteProof(homeDir, binding, handle, request) {
  const file = workspaceFile(homeDir);
  if (!supportsWorkspaceRecovery(binding) || request.kind !== 'workspace' ||
      request.operation !== 'publish' || request.path !== file) return undefined;

  let prepared = false;
  return {
    stage(temporary, contents) {
      try {
        if (prepared || typeof temporary !== 'string' || dirname(temporary) !== dirname(file) ||
            temporary === file || !settledWorkspace(contents)) return false;
        prepared = binding.dshStageWorkspaceWrite(handle, basename(temporary), sha256(contents)) === true;
        return prepared;
      } catch (_) {
        return false;
      }
    },
    complete() {
      if (!prepared) return false;
      prepared = false;
      try { return binding.dshCompleteWorkspaceWrite(handle) === true; } catch (_) { return false; }
    },
  };
}

function equalIds(left, right) {
  return Array.isArray(left) && left.length === right.length && left.every((item, at) => item === right[at]);
}

function matchesLiveRegistry(registry, data) {
  const live = registry.list();
  if (!Array.isArray(live) || !equalIds(live.map(row => row.id), data.global.workspaceIds) ||
      !equalIds(registry.archivedSessionIds, data.global.archivedSessionIds) ||
      !equalIds(registry.pinnedSessionIds, data.global.pinnedSessionIds)) return false;
  return live.every(row => {
    const stored = data.rows[row.id];
    return row.title === stored.title && row.path === stored.path && equalIds(row.sessionIds, stored.sessionIds);
  });
}

async function retireVerifiedWorkspaceWrites({ homeDir, binding, registry }) {
  if (!supportsWorkspaceRecovery(binding) || typeof registry?.list !== 'function') {
    return { status: -1, retired: 0 };
  }
  try {
    const file = workspaceFile(homeDir);
    const before = await lstat(file, { bigint: true });
    if (!before.isFile()) return { status: -1, retired: 0 };
    const raw = await readFile(file);
    const after = await lstat(file, { bigint: true });
    if (!after.isFile() || after.ino !== before.ino || after.dev !== before.dev ||
        after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs ||
        after.size !== before.size || after.size !== BigInt(raw.byteLength)) return { status: -1, retired: 0 };
    const state = settledWorkspace(raw);
    if (!state || !matchesLiveRegistry(registry, state)) return { status: -1, retired: 0 };
    const digest = sha256(raw);
    const plan = binding.dshPlanWorkspaceRecovery(homeDir, digest);
    if (typeof plan !== 'string' || !plan) return { status: 0, retired: 0 };
    const [status, retired] = binding.dshRetireWorkspaceRecovery(homeDir, digest, plan);
    if (![1, 0, -1].includes(status) || !Number.isSafeInteger(retired) || retired < 0) return { status: -1, retired: 0 };
    return { status, retired };
  } catch (_) {
    return { status: -1, retired: 0 };
  }
}

module.exports = { prepareWorkspaceWriteProof, retireVerifiedWorkspaceWrites };
