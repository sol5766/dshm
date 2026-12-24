import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const workspaceName = 'workspace';
const workspaceVersion = 2;
const sessionVersion = 4;
const probeSessionId = 'direct-authority-binding-probe';

function exact(instance, owner) {
  return typeof instance === 'object' && instance !== null && typeof owner === 'function' &&
    Object.getPrototypeOf(instance) === owner.prototype;
}

function matchesRoot(configuredRoot, expected) {
  return typeof configuredRoot === 'string' && isAbsolute(configuredRoot) && resolve(configuredRoot) === expected;
}

function inode(stat) {
  return stat.dev.toString() + ':' + stat.ino.toString() + ':' + stat.uid.toString();
}

function readMedium(home, workspaceRoot, workspaceFile, sessionRoot) {
  if (realpathSync(home) !== home) return;
  const root = lstatSync(home, { bigint: true });
  const work = lstatSync(workspaceRoot, { bigint: true });
  const unit = lstatSync(workspaceFile, { bigint: true });
  const sessions = lstatSync(sessionRoot, { bigint: true });
  if (!root.isDirectory() || !work.isDirectory() || !unit.isFile() || !sessions.isDirectory()) return;
  if ([work, unit, sessions].some(stat => stat.dev !== root.dev || stat.uid !== root.uid)) return;
  return [inode(root), inode(work), inode(sessions)];
}

function equalItems(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function failed(reason) {
  return { eligible: false, reason };
}

/**
 * This decoder is for B71's observed implementation shape. Pass the actual
 * constructors from the already trusted running core. No configuration is
 * loaded, no backend is opened, and no session content is read here.
 */
export function createEffectiveStorageInspector(owners) {
  const { Storage, DomainFacility, JsonStorageBackend, WorkspaceRegistry,
    JsonlSessionPersistence, SessionQueryEngine, SqliteSessionQueryEngine, storageBackendServiceKey, workspaceDomainSpec } = owners;

  function queryOwner(query) {
    if (exact(query, SessionQueryEngine)) return SessionQueryEngine;
    if (!exact(query, SqliteSessionQueryEngine) || query.config?.path !== ':memory:' ||
        query.config.openAt !== 'never' || query._closed !== false || query._db !== undefined || query._ready !== undefined) return undefined;
    const derived = SqliteSessionQueryEngine.prototype;
    const base = SessionQueryEngine.prototype;
    if (Object.getPrototypeOf(derived) !== base || derived.observeSession !== base.observeSession ||
        derived.listSessions !== base.listSessions || derived.readTitleSnapshots !== base.readTitleSnapshots) return undefined;
    return SqliteSessionQueryEngine;
  }

  function activeScopes(ctx) {
    const workspace = ctx.get('workspaceController');
    const sessions = ctx.get('sessionController');
    if (!exact(workspace, owners.WorkspaceController) || !exact(sessions, owners.SessionController)) return;
    const branches = [workspace.feed, workspace.commands, sessions.webController,
      sessions.historyController, sessions.listState];
    if (branches.some(api => typeof api?.ctx?.get !== 'function')) return;
    return branches;
  }

  function inspect(ctx, expectedHome, requireActiveApi) {
    try {
      if (typeof expectedHome !== 'string' || !isAbsolute(expectedHome) || resolve(expectedHome) !== expectedHome) {
        return failed('missing-canonical-home');
      }
      if (workspaceDomainSpec?.name !== workspaceName || workspaceDomainSpec?.version !== workspaceVersion) {
        return failed('unsupported-workspace-schema');
      }
      const api = requireActiveApi ? activeScopes(ctx) : undefined;
      if (requireActiveApi && api === undefined) return failed('active-api-consumers-missing');
      const registry = (api?.[0].ctx ?? ctx).get('workspaceRegistry');
      const sessionQuery = (api?.[2].ctx ?? ctx).get('sessionQuery');
      const owner = queryOwner(sessionQuery);
      if (!exact(registry, WorkspaceRegistry) || registry.state?.initialized !== true || owner === undefined) {
        return failed('workspace-or-session-consumer-unavailable');
      }

      const sqliteOwner = owner === SqliteSessionQueryEngine;
      const searchBinding = sqliteOwner ? sessionQuery._persistenceBinding : undefined;
      if (sqliteOwner && typeof searchBinding?.identity !== 'symbol') return failed('session-query-index-binding');

      if (api !== undefined) {
        const commandRegistry = api[1].ctx.get('workspaceRegistry');
        const queryPeers = api.slice(3).map(consumer => consumer.ctx.get('sessionQuery'));
        if (!exact(commandRegistry, WorkspaceRegistry) || commandRegistry.table !== registry.table ||
          commandRegistry.global !== registry.global ||
          !queryPeers.every(peer => queryOwner(peer) === owner && peer._observations === sessionQuery._observations &&
            peer._corpus === sessionQuery._corpus &&
            (!sqliteOwner || peer._persistenceBinding?.identity === searchBinding.identity))) {
          return failed('active-api-consumers-diverge');
        }
      }

      const facility = registry.ctx.get('storageDomain');
      const storage = facility?.ctx.get('storage');
      if (!exact(facility, DomainFacility) || !exact(storage, Storage) ||
        storage.domain !== facility) {
        return failed('workspace-domain-unavailable');
      }
      const name = facility.config.routes?.[workspaceName] ?? facility.config.backend;
      if (name !== 'json') return failed('workspace-backend-route');
      const backend = storage.backend.get(name);
      const workspaceRoot = join(expectedHome, 'storages');
      const workspaceFile = join(workspaceRoot, 'workspace.json');
      if (!exact(backend, JsonStorageBackend) || backend.closed !== false ||
        facility.ctx.get(storageBackendServiceKey(name)) !== backend ||
        !matchesRoot(backend.root, workspaceRoot)) {
        return failed('workspace-backend-binding');
      }

      const domain = facility.get(workspaceName);
      const unit = domain?.unit;
      const descriptor = unit?.descriptor;
      if (domain?.name !== workspaceName || domain.closed !== false || domain.disposing !== false ||
        domain.failure !== undefined || domain.global !== registry.global ||
        domain.table('workspaces') !== registry.table ||
        backend.open.get(workspaceName) !== unit || unit.closed !== false ||
        unit.path !== workspaceFile || descriptor?.name !== workspaceName || descriptor.version !== workspaceVersion ||
        (descriptor.layout !== undefined && descriptor.layout !== 'single') || descriptor.hasGlobal !== true ||
        !Array.isArray(descriptor.tables) || !equalItems(descriptor.tables, ['workspaces'])) {
        return failed('workspace-open-unit-binding');
      }

      const persistence = registry.ctx.get('sessionPersistence');
      const sessionRoot = join(expectedHome, 'sessions');
      if (!exact(persistence, JsonlSessionPersistence) || typeof persistence.identity !== 'symbol' ||
        persistence.root !== sessionRoot || !matchesRoot(persistence.config?.root, sessionRoot)) {
        return failed('session-provider-binding');
      }
      // Cordis can legally return different proxies in each consumer scope.
      const peers = [sessionQuery.ctx.get('sessionPersistence'),
        sessionQuery._observations?.ctx.get('sessionPersistence'), sessionQuery._corpus?._persistence];
      if (sqliteOwner) peers.push(searchBinding.service);
      if (!peers.every(peer => exact(peer, JsonlSessionPersistence) && peer.identity === persistence.identity &&
        peer.root === sessionRoot && peer.compression === persistence.compression)) {
        return failed('session-provider-binding');
      }

      const encoding = persistence.compression;
      if ((encoding !== 'zstd' && encoding !== 'none') ||
        encoding !== (persistence.config.compression ?? 'zstd') ||
        persistence.generationFormat?.currentVersion !== sessionVersion) {
        return failed('session-encoding-binding');
      }
      const sample = persistence.locate({ id: probeSessionId });
      const suffix = encoding === 'zstd' ? 'session.v4.jsonl.zstd' : 'session.v4.jsonl';
      if (sample.kind !== 'jsonl' || sample.path !== join(sessionRoot, '_no-cwd', probeSessionId, suffix)) {
        return failed('session-file-mapping');
      }

      const medium = readMedium(expectedHome, workspaceRoot, workspaceFile, sessionRoot);
      if (medium === undefined) return failed('local-storage-medium-unavailable');
      const binding = Object.freeze({ home: expectedHome,
        workspace: Object.freeze({ backend: name, file: workspaceFile, layout: 'single', version: workspaceVersion }),
        sessions: Object.freeze({ backend: 'jsonl', root: sessionRoot, encoding, version: sessionVersion }),
      });
      return {
        eligible: true,
        binding,
        refs: [registry.table, registry.global, facility, storage.backend, backend, domain, unit,
          owner, sessionQuery._observations, sessionQuery._corpus, searchBinding?.identity, persistence.identity, ...(api ?? [])],
        medium,
      };
    } catch (_) {
      return failed('effective-storage-unavailable');
    }
  }

  function capture(ctx, expectedHome, requireActiveApi) {
    const start = inspect(ctx, expectedHome, requireActiveApi);
    if (!start.eligible) return Object.freeze(start);
    return Object.freeze({
      eligible: true,
      binding: start.binding,
      confirm() {
        const now = inspect(ctx, expectedHome, requireActiveApi);
        return now.eligible && now.binding.sessions.encoding === start.binding.sessions.encoding &&
          equalItems(now.refs, start.refs) && equalItems(now.medium, start.medium);
      },
    });
  }

  return Object.freeze({
    captureActiveReads(ctx, home) { return capture(ctx, home, true); },
    captureConsumers(ctx, home) { return capture(ctx, home, false); },
  });
}
