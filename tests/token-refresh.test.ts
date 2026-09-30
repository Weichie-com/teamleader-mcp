import { describe, it, expect, vi } from 'vitest';
import {
  TokenRefresher,
  type StoredTokens,
  type TokenStore,
  type TokenSubject,
} from '../src/auth/token-refresh.js';
import { createMysqlTokenStore } from '../src/auth/token-store.js';

/** In-memory store with the same compare-and-swap semantics as the MySQL one. */
function memoryStore(initial: Record<string, StoredTokens>) {
  const rows = new Map(Object.entries(initial));
  const invalid = new Set<string>();
  const locks = new Map<string, Promise<void>>();
  const key = (s: TokenSubject) => `${s.kind}:${s.id}`;

  const store: TokenStore = {
    async read(subject) {
      const row = rows.get(key(subject));
      return row ? { ...row } : undefined;
    },
    async save(subject, access, refresh, _expiresAt, expected) {
      const row = rows.get(key(subject));
      if (!row || row.refresh !== expected) return false;
      rows.set(key(subject), { access, refresh });
      invalid.delete(key(subject));
      return true;
    },
    async markUserInvalid(userId, failed) {
      const row = rows.get(`user:${userId}`);
      if (!row || row.refresh !== failed) return false;
      invalid.add(`user:${userId}`);
      return true;
    },
    async withLock(lockKey, fn) {
      while (locks.has(lockKey)) await locks.get(lockKey);
      let release!: () => void;
      locks.set(lockKey, new Promise<void>((r) => (release = r)));
      try {
        return await fn();
      } finally {
        locks.delete(lockKey);
        release();
      }
    },
  };
  return { store, rows, invalid };
}

/**
 * Fake Teamleader token endpoint: rotates the refresh token on every use and
 * rejects a refresh token that was already used, like the real one does.
 */
function fakeTeamleader(validRefresh: string) {
  let current = validRefresh;
  let n = 0;
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const presented = new URLSearchParams(String(init?.body)).get('refresh_token') ?? '';
    calls.push(presented);
    await new Promise((r) => setTimeout(r, 20));
    if (presented !== current) {
      return new Response(JSON.stringify({ error: 'invalid_grant', hint: 'Token has been revoked' }), { status: 400 });
    }
    n += 1;
    current = `refresh-${n}`;
    return new Response(JSON.stringify({ access_token: `access-${n}`, refresh_token: current, expires_in: 3600 }), {
      status: 200,
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, rotateElsewhere: () => (current = `refresh-elsewhere`) };
}

function refresherFor(store: TokenStore, fetchImpl: typeof fetch, logs: string[] = []) {
  return new TokenRefresher({
    store,
    fetchImpl,
    clientId: 'id',
    clientSecret: 'secret',
    decrypt: (v) => v,
    encrypt: (v) => v,
    log: (m) => logs.push(m),
    tenantRef: () => 'abcd1234',
  });
}

const user: TokenSubject = { kind: 'user', id: 7, email: 'someone@example.com' };

describe('TokenRefresher single flight', () => {
  it('makes one Teamleader call for two simultaneous refreshes and both callers succeed', async () => {
    const { store, rows, invalid } = memoryStore({ 'user:7': { access: 'access-0', refresh: 'refresh-0' } });
    const tl = fakeTeamleader('refresh-0');
    const refresher = refresherFor(store, tl.fetchImpl);

    const [a, b] = await Promise.all([refresher.refresh(user), refresher.refresh(user)]);

    expect(tl.fetchImpl).toHaveBeenCalledTimes(1);
    expect(a.accessToken).toBe('access-1');
    expect(b.accessToken).toBe('access-1');
    expect(rows.get('user:7')).toEqual({ access: 'access-1', refresh: 'refresh-1' });
    expect(invalid.size).toBe(0);
  });

  it('two refreshers sharing one store (two instances) also make one call, via the lock', async () => {
    const { store, rows, invalid } = memoryStore({ 'user:7': { access: 'access-0', refresh: 'refresh-0' } });
    const tl = fakeTeamleader('refresh-0');

    const [a, b] = await Promise.all([
      refresherFor(store, tl.fetchImpl).refresh(user),
      refresherFor(store, tl.fetchImpl).refresh(user),
    ]);

    expect(tl.fetchImpl).toHaveBeenCalledTimes(1);
    expect([a.accessToken, b.accessToken]).toEqual(['access-1', 'access-1']);
    expect(rows.get('user:7')?.refresh).toBe('refresh-1');
    expect(invalid.size).toBe(0);
  });

  it('keeps tenants and users apart', async () => {
    const { store } = memoryStore({
      'user:7': { access: 'u-a', refresh: 'refresh-0' },
      'tenant:t-1': { access: 't-a', refresh: 'refresh-0' },
    });
    const tl = fakeTeamleader('refresh-0');
    const refresher = refresherFor(store, tl.fetchImpl);
    await refresher.refresh(user);
    await expect(refresher.refresh({ kind: 'tenant', id: 't-1' })).rejects.toThrow(/400/);
    expect(tl.fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('TokenRefresher on a 400', () => {
  it('re-reads the store and uses the newer token when another writer won, without marking invalid', async () => {
    const { store, rows, invalid } = memoryStore({ 'user:7': { access: 'access-0', refresh: 'refresh-0' } });
    const logs: string[] = [];
    // Teamleader already rotated refresh-0 via a writer that bypassed our lock,
    // and that writer stores its result while our request is in flight.
    const fetchImpl = vi.fn(async () => {
      rows.set('user:7', { access: 'access-winner', refresh: 'refresh-winner' });
      return new Response('{"errors":[{"title":"Token has been revoked"}]}', { status: 400 });
    }) as unknown as typeof fetch;

    const result = await refresherFor(store, fetchImpl, logs).refresh(user);

    expect(result.accessToken).toBe('access-winner');
    expect(invalid.size).toBe(0);
    expect(logs.some((l) => l.includes('lost a race'))).toBe(true);
  });

  it('marks the user invalid only when the stored refresh token is still the one that failed', async () => {
    const { store, invalid } = memoryStore({ 'user:7': { access: 'access-0', refresh: 'refresh-dead' } });
    const tl = fakeTeamleader('refresh-something-else');

    await expect(refresherFor(store, tl.fetchImpl).refresh(user)).rejects.toThrow(/Token refresh failed \(400\)/);
    expect(invalid.has('user:7')).toBe(true);
  });

  it('does not mark a user invalid on a Teamleader outage', async () => {
    const { store, invalid } = memoryStore({ 'user:7': { access: 'a', refresh: 'r' } });
    const fetchImpl = vi.fn(async () => new Response('down', { status: 503 })) as unknown as typeof fetch;
    await expect(refresherFor(store, fetchImpl).refresh(user)).rejects.toThrow(/503/);
    expect(invalid.size).toBe(0);
  });

  it('logs a dead tenant token clearly instead of failing silently', async () => {
    const { store } = memoryStore({ 'tenant:t-1': { access: 'a', refresh: 'refresh-dead' } });
    const logs: string[] = [];
    const tl = fakeTeamleader('refresh-other');
    await expect(refresherFor(store, tl.fetchImpl, logs).refresh({ kind: 'tenant', id: 't-1' })).rejects.toThrow(/400/);
    expect(logs.some((l) => l.startsWith('[tenant-token-dead]') && l.includes('#abcd1234'))).toBe(true);
    expect(logs.join('\n')).not.toContain('t-1');
  });

  it('fails loudly when the tenant row is missing, with no fallback token', async () => {
    const { store } = memoryStore({});
    const tl = fakeTeamleader('x');
    await expect(refresherFor(store, tl.fetchImpl).refresh({ kind: 'tenant', id: 'gone' })).rejects.toThrow(
      /No token row found for tenant/
    );
    expect(tl.fetchImpl).not.toHaveBeenCalled();
  });
});

describe('createMysqlTokenStore', () => {
  function fakePool(rows: Record<string, unknown>[] = [], affectedRows = 1) {
    const sql: { query: string; params: unknown[] }[] = [];
    const pool = {
      execute: vi.fn(async (query: string, params: unknown[]) => {
        sql.push({ query, params });
        return query.trim().startsWith('SELECT') ? [rows, []] : [{ affectedRows }, []];
      }),
      getConnection: vi.fn(async () => ({
        query: vi.fn(async (query: string, params: unknown[]) => {
          sql.push({ query, params });
          return [[{ got: 1 }], []];
        }),
        release: vi.fn(),
      })),
    };
    return { pool, sql };
  }

  it('looks a tenant up by its internal id, not by mcp_uuid', async () => {
    const { pool, sql } = fakePool([{ access: 'a', refresh: 'r' }]);
    const store = createMysqlTokenStore(pool as never);

    const tokens = await store.read({ kind: 'tenant', id: 'internal-uuid-1' });

    expect(tokens).toEqual({ access: 'a', refresh: 'r' });
    expect(sql[0].query).toMatch(/FROM tenants WHERE id = \?/);
    expect(sql[0].query).not.toMatch(/mcp_uuid/);
    expect(sql[0].params).toEqual(['internal-uuid-1']);
  });

  it('saves with a compare-and-swap on the refresh token', async () => {
    const { pool, sql } = fakePool([], 0);
    const store = createMysqlTokenStore(pool as never);
    const saved = await store.save({ kind: 'tenant', id: 't' }, 'a2', 'r2', '2026-09-30 12:00:00', 'r1');
    expect(saved).toBe(false);
    expect(sql[0].query).toMatch(/WHERE id = \? AND refresh_token = \?/);
    expect(sql[0].params.slice(-2)).toEqual(['t', 'r1']);
  });

  it('marks a user invalid only for the refresh token that failed', async () => {
    const { pool, sql } = fakePool();
    await createMysqlTokenStore(pool as never).markUserInvalid(7, 'r-failed');
    expect(sql[0].query).toMatch(/WHERE id = \? AND tl_refresh_token = \?/);
    expect(sql[0].params.slice(-2)).toEqual([7, 'r-failed']);
  });

  it('holds a named MySQL lock around the work and releases it', async () => {
    const { pool, sql } = fakePool();
    const out = await createMysqlTokenStore(pool as never).withLock('user:7', async () => 'done');
    expect(out).toBe('done');
    expect(sql.map((s) => s.query)).toEqual(['SELECT GET_LOCK(?, ?) AS got', 'SELECT RELEASE_LOCK(?)']);
    expect(sql[0].params[0]).toBe('tlmcp_refresh:user:7');
  });
});
