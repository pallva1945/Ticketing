import { ObjectStorageService, objectStorageClient } from './replit_integrations/object_storage/objectStorage';
import { validateXShopSnapshot, XSHOP_SNAPSHOT_VERSION, XSHOP_SNAPSHOT_TTL, XSHOP_REFRESH_MAX_MS, type XShopSnapshotStore, type XShopRefreshState } from './xshopSnapshotCache';
import type { File } from '@google-cloud/storage';
import { sanitizeXShopHistory, mergeXShopHistory, XSHOP_HISTORY_VERSION } from './xshopRefreshHistory';

// Reserved server-only namespace: never served by /objects/* or public search.
export const XSHOP_PRIVATE_SNAPSHOT_PREFIX = 'server-snapshots';

function privateFile(name: string) {
  const service = new ObjectStorageService();
  const directory = service.getPrivateObjectDir().replace(/\/+$/, '');
  if (!directory.startsWith('/') || directory.split('/').filter(Boolean).length < 2
    || service.getPublicObjectSearchPaths().some(path =>
      directory === path.replace(/\/+$/, '') || directory.startsWith(`${path.replace(/\/+$/, '')}/`))) {
    throw new Error('XShop snapshot requires a private storage directory');
  }
  const [bucket, ...prefix] = directory.slice(1).split('/');
  return objectStorageClient.bucket(bucket).file(`${prefix.join('/')}/${XSHOP_PRIVATE_SNAPSHOT_PREFIX}/${name}`);
}

const privateOptions = {
  resumable: false,
  contentType: 'application/json',
  metadata: {
    cacheControl: 'private, no-store',
    metadata: { 'custom:aclPolicy': JSON.stringify({ visibility: 'private', owner: 'server-xshop' }) },
  },
};

type SnapshotFile = Pick<File, 'save' | 'download' | 'getMetadata'> & {
  // Pin downloads to the generation whose metadata was read.
  bucket: Pick<File['bucket'], 'file'>;
  name: string;
};

// Each environment builds its snapshot from its own database (webhooks reach only the published app):
// the published app keeps the original file names, the workspace uses its own.
const ENV_SUFFIX = process.env.REPLIT_DEPLOYMENT === '1' ? '' : '-dev';

export function createXShopSnapshotStore(
  resolveFile: () => SnapshotFile = () => privateFile(`xshop-v${XSHOP_SNAPSHOT_VERSION}${ENV_SUFFIX}.json`),
  now = Date.now,
  resolveHistoryFile: () => Pick<File, 'save' | 'download' | 'getMetadata'> = () => privateFile(`xshop-history-v${XSHOP_HISTORY_VERSION}${ENV_SUFFIX}.json`),
): XShopSnapshotStore {
  async function read() {
    const file = resolveFile();
    for (let attempt = 0; attempt < 12; attempt++) {
      let generation: string;
      try {
        const [metadata] = await file.getMetadata();
        if (!metadata.generation) throw new Error('Missing XShop snapshot generation');
        generation = String(metadata.generation);
      } catch (error) {
        if ((error as { code?: number }).code === 404) {
          return { state: { data: null, revision: null, lease: null, retryAfter: 0 } as XShopRefreshState, generation: 0 };
        }
        throw error;
      }
      try {
        const [content] = await file.bucket.file(file.name, { generation }).download();
        const envelope = JSON.parse(content.toString('utf8'));
        if (envelope.version !== XSHOP_SNAPSHOT_VERSION) throw new Error('Unsupported XShop snapshot version');
        let data = envelope.data ?? null;
        if (data !== null) {
          try {
            validateXShopSnapshot(data);
          } catch {
            // A damaged payload is unavailable, not a permanent lockout.
            // Retain valid coordination metadata and the exact generation so
            // repair still requires an exclusive, fenced refresh lease.
            data = null;
          }
        }
        const state: XShopRefreshState = {
          data,
          revision: envelope.revision ?? null,
          lease: envelope.lease ?? null,
          retryAfter: envelope.retryAfter ?? 0,
        };
        if ((state.lease && (typeof state.lease.owner !== 'string' || !Number.isFinite(state.lease.expiresAt)
          || (state.lease.startedAt !== undefined && !Number.isFinite(state.lease.startedAt))))
          || !Number.isFinite(state.retryAfter)
          || (state.revision !== null && typeof state.revision !== 'string')) {
          throw new Error('Invalid XShop coordination state');
        }
        return { state, generation };
      } catch (error) {
        // Replacement may remove the generation between metadata and download.
        // Retry the head, but never treat that race as an empty snapshot.
        if ((error as { code?: number }).code !== 404) {
          throw error;
        }
      }
    }
    throw new Error('XShop snapshot read contention');
  }

  async function mutate(change: (state: XShopRefreshState) => boolean | Promise<boolean>) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const { state, generation } = await read();
      if (!await change(state)) return { changed: false, state };
      const data = state.data;
      const snapshot = data ? (({ snapshotStatus: _status, ...rest }) => rest)(data) : null;
      try {
        await resolveFile().save(JSON.stringify({ version: XSHOP_SNAPSHOT_VERSION, ...state, data: snapshot }), {
          resumable: false,
          contentType: 'application/json',
          preconditionOpts: { ifGenerationMatch: generation },
          metadata: {
            cacheControl: 'private, no-store',
            metadata: { 'custom:aclPolicy': JSON.stringify({ visibility: 'private', owner: 'server-xshop' }) },
          },
        });
        return { changed: true, state };
      } catch (error) {
        if ((error as { code?: number }).code !== 412) throw error;
      }
    }
    throw new Error('XShop snapshot coordination contention');
  }

  return {
    async readHistory() {
      try {
        const [content] = await resolveHistoryFile().download();
        const envelope = JSON.parse(content.toString('utf8'));
        if (envelope.version !== XSHOP_HISTORY_VERSION) throw new Error('Unsupported XShop history version');
        return sanitizeXShopHistory(envelope.attempts);
      } catch (error) {
        if ((error as { code?: number }).code === 404) return [];
        throw error;
      }
    },
    async writeHistory(attempts) {
      const incoming = sanitizeXShopHistory(attempts);
      const file = resolveHistoryFile();
      for (let retry = 0; retry < 5; retry++) {
        let saved: ReturnType<typeof sanitizeXShopHistory> = [], generation = 0;
        try {
          const [metadata] = await file.getMetadata();
          generation = Number(metadata.generation);
          if (!Number.isSafeInteger(generation) || generation <= 0) throw new Error('Invalid history generation');
          const [content] = await file.download();
          const envelope = JSON.parse(content.toString('utf8'));
          if (envelope.version !== XSHOP_HISTORY_VERSION) throw new Error('Unsupported XShop history version');
          saved = sanitizeXShopHistory(envelope.attempts);
        } catch (error) {
          if ((error as { code?: number }).code !== 404) throw error;
          generation = 0;
        }
        try {
          await file.save(JSON.stringify({
            version: XSHOP_HISTORY_VERSION, attempts: mergeXShopHistory(saved, incoming),
          }), { ...privateOptions, preconditionOpts: { ifGenerationMatch: generation } });
          return;
        } catch (error) {
          if ((error as { code?: number }).code !== 412 || retry === 4) throw error;
        }
      }
    },
    async readState() { return (await read()).state; },
    async acquire(owner, ttl, revision, force) {
      return (await mutate(async state => {
        let clearedStuckLease = false;
        if (state.lease && state.lease.expiresAt > now()) {
          // Older deployments had renewable leases without an absolute bound.
          // Only recover one when private history proves its actual start time.
          let startedAt = state.lease.startedAt;
          if (startedAt === undefined) {
            const history = await this.readHistory!();
            const recorded = history?.find(attempt => attempt.id === state.lease!.owner);
            if (recorded) startedAt = Date.parse(recorded.startedAt);
          }
          if (startedAt === undefined || now() - startedAt < XSHOP_REFRESH_MAX_MS) return false;
          state.lease = null;
          clearedStuckLease = true;
        }
        // A peer already completed the refresh requested against this revision.
        if (state.data && state.revision !== revision) return clearedStuckLease;
        if (!force && (state.retryAfter > now()
          || (state.data && now() - Date.parse(state.data.lastUpdated) < XSHOP_SNAPSHOT_TTL))) return clearedStuckLease;
        state.lease = { owner, startedAt: now(), expiresAt: now() + Math.min(ttl, XSHOP_REFRESH_MAX_MS) };
        return true;
      })).state;
    },
    async renew(owner, ttl) {
      return (await mutate(state => {
        if (state.lease?.owner !== owner || state.lease.expiresAt <= now()) return false;
        const deadline = (state.lease.startedAt ?? now()) + XSHOP_REFRESH_MAX_MS;
        if (now() >= deadline) return false;
        state.lease.expiresAt = Math.min(now() + ttl, deadline);
        return true;
      })).changed;
    },
    async commit(owner, data) {
      validateXShopSnapshot(data);
      return (await mutate(state => {
        if (state.lease?.owner !== owner || state.lease.expiresAt <= now()
          || (state.lease.startedAt !== undefined && now() - state.lease.startedAt >= XSHOP_REFRESH_MAX_MS)
          || (state.data && Date.parse(data.lastUpdated) < Date.parse(state.data.lastUpdated))) return false;
        state.data = data;
        state.revision = owner;
        state.lease = null;
        state.retryAfter = 0;
        return true;
      })).changed;
    },
    async release(owner, retryAfter = 0) {
      await mutate(state => {
        if (state.lease?.owner !== owner || state.lease.expiresAt <= now()) return false;
        state.lease = null;
        state.retryAfter = retryAfter;
        return true;
      });
    },
  };
}

export const xshopSnapshotStore = createXShopSnapshotStore();

// Published readers never pull orders from the provider themselves. Include only
// sanitized API diagnostics from the writer, never its snapshot or payloads.
export async function writerRunHistory() {
  const store = createXShopSnapshotStore(undefined, Date.now, () =>
    privateFile(`xshop-history-v${XSHOP_HISTORY_VERSION}-dev.json`));
  return (await store.readHistory!()).filter(a=>a.run?.mode==='incremental'||a.run?.mode==='full');
}
