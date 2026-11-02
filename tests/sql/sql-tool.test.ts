import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { createServer, type ScopeContext } from '../../src/server.js';
import type { TeamleaderClient } from '../../src/client/teamleader.js';
import { runSqlTool, runSqlSchemaTool, type SqlAddon, type SqlAuditEntry, SQL_ROW_LIMIT } from '../../src/sql/sql-tool.js';

const client = { request: async () => ({ data: [] }), setAccessToken: () => {}, getAccessToken: () => 'x' } as unknown as TeamleaderClient;

function handlers(context: ScopeContext) {
  const server = createServer(client, undefined, context);
  return (server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })._requestHandlers;
}

const fakeAddon = (): SqlAddon => ({
  tenantId: 't1',
  userId: 3,
  credentialId: 'c1',
  db: { connect: async () => ({ query: async () => ({ rows: [{ n: 1 }] }), release: () => {} }) },
});

describe('SQL tool registration', () => {
  it('does not list the SQL tools without the add-on', async () => {
    const list = await handlers({}).get('tools/list')!({ method: 'tools/list', params: {} }, {});
    const names = list.tools.map((t: { name: string }) => t.name);
    expect(names).not.toContain('teamleader_sql');
    expect(names).not.toContain('teamleader_sql_schema');
  });

  it('refuses a direct call without the add-on', async () => {
    const res = await handlers({}).get('tools/call')!({ method: 'tools/call', params: { name: 'teamleader_sql', arguments: { query: 'SELECT 1' } } }, { requestId: 1 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not active/);
  });

  it('lists both SQL tools when the add-on is active', async () => {
    const list = await handlers({ sqlAddon: fakeAddon() }).get('tools/list')!({ method: 'tools/list', params: {} }, {});
    const names = list.tools.map((t: { name: string }) => t.name);
    expect(names).toContain('teamleader_sql');
    expect(names).toContain('teamleader_sql_schema');
  });

  it('respects scopes: hidden without a crm scope, visible with tl:crm.read', async () => {
    const without = await handlers({ sqlAddon: fakeAddon(), scopes: ['tl:billing.read'] }).get('tools/list')!({ method: 'tools/list', params: {} }, {});
    expect(without.tools.map((t: { name: string }) => t.name)).not.toContain('teamleader_sql');
    const withCrm = await handlers({ sqlAddon: fakeAddon(), scopes: ['tl:crm.read'] }).get('tools/list')!({ method: 'tools/list', params: {} }, {});
    expect(withCrm.tools.map((t: { name: string }) => t.name)).toContain('teamleader_sql');
  });

  it('rejects a write through the tool and audits it', async () => {
    const audits: SqlAuditEntry[] = [];
    const addon = { ...fakeAddon(), onAudit: (e: SqlAuditEntry) => audits.push(e) };
    const res = await handlers({ sqlAddon: addon }).get('tools/call')!({ method: 'tools/call', params: { name: 'teamleader_sql', arguments: { query: 'DELETE FROM deals' } } }, { requestId: 2 });
    expect(res.isError).toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ tenantId: 't1', userId: 3, status: 'rejected', rows: 0 });
    expect(audits[0].queryHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

// Integration against a real Postgres. Set SQL_ADDON_TEST_DSN to an owner
// connection, e.g. postgres://postgres:owner@127.0.0.1:55432/postgres
// (docker run --rm -e POSTGRES_PASSWORD=owner -p 55432:5432 postgres:16-alpine).
const OWNER_DSN = process.env.SQL_ADDON_TEST_DSN;

describe.skipIf(!OWNER_DSN)('SQL tool against Postgres', () => {
  let owner: pg.Pool;
  let reader: pg.Pool;
  let addon: SqlAddon;
  const audits: SqlAuditEntry[] = [];

  beforeAll(async () => {
    owner = new pg.Pool({ connectionString: OWNER_DSN });
    await owner.query(`
      DROP SCHEMA IF EXISTS tl_mirror CASCADE;
      DROP ROLE IF EXISTS tl_reader_test;
      CREATE SCHEMA tl_mirror;
      CREATE TABLE tl_mirror.deals (id uuid PRIMARY KEY, title text, value numeric);
      CREATE TABLE tl_mirror.sync_state (entity text PRIMARY KEY, last_synced_at timestamptz, row_count int);
      INSERT INTO tl_mirror.deals SELECT gen_random_uuid(), 'Deal ' || g, g FROM generate_series(1, 600) g;
      INSERT INTO tl_mirror.sync_state VALUES ('deals', now(), 600);
      CREATE ROLE tl_reader_test LOGIN PASSWORD 'reader';
      GRANT USAGE ON SCHEMA tl_mirror TO tl_reader_test;
      GRANT SELECT ON ALL TABLES IN SCHEMA tl_mirror TO tl_reader_test;
    `);
    const url = new URL(OWNER_DSN!);
    url.username = 'tl_reader_test';
    url.password = 'reader';
    reader = new pg.Pool({ connectionString: url.toString() });
    addon = { tenantId: 't1', userId: null, credentialId: null, db: reader, onAudit: (e) => audits.push(e) };
  });

  afterAll(async () => {
    await reader?.end();
    await owner?.query('DROP SCHEMA IF EXISTS tl_mirror CASCADE; DROP ROLE IF EXISTS tl_reader_test;');
    await owner?.end();
  });

  it('runs a SELECT and caps rows at the limit', async () => {
    const res = await runSqlTool(addon, { query: 'SELECT title, value FROM deals ORDER BY value' });
    const body = JSON.parse(res.content[0].text);
    expect(body.row_count).toBe(SQL_ROW_LIMIT);
    expect(body.truncated).toBe(true);
    expect(audits.at(-1)).toMatchObject({ status: 'ok', rows: SQL_ROW_LIMIT });
  });

  it('runs a WITH query with a trailing comment', async () => {
    const res = await runSqlTool(addon, { query: 'WITH big AS (SELECT * FROM deals WHERE value > 590) SELECT count(*)::int AS n FROM big -- ten' });
    expect(JSON.parse(res.content[0].text).rows[0].n).toBe(10);
  });

  it('times out long queries', async () => {
    // pg_sleep is blocked by the guard, so burn time with a big cross join instead.
    const res = await runSqlTool(addon, { query: 'SELECT count(*) FROM generate_series(1, 100000) a, generate_series(1, 100000) b' });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/statement timeout/);
  }, 20_000);

  it('cannot write even if the guard were bypassed (read-only role and transaction)', async () => {
    const c = await reader.connect();
    try {
      await c.query('BEGIN READ ONLY');
      await expect(c.query("INSERT INTO tl_mirror.deals VALUES (gen_random_uuid(), 'x', 1)")).rejects.toThrow();
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('lists tables, columns and freshness', async () => {
    const res = await runSqlSchemaTool(addon);
    const body = JSON.parse(res.content[0].text);
    expect(body.tables.deals.columns).toContain('title text');
    expect(body.tables.sync_state).toBeUndefined();
    expect(body.freshness[0].entity).toBe('deals');
  });
});
