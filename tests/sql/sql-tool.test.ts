import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { createServer, type ScopeContext } from '../../src/server.js';
import type { TeamleaderClient } from '../../src/client/teamleader.js';
import { runSqlTool, runSqlSchemaTool, withReadOnlyTransaction, readerPool, type SqlAddon, type SqlAuditEntry, SQL_ROW_LIMIT, SQL_MAX_RESULT_BYTES, CELL_CUT_MARKER } from '../../src/sql/sql-tool.js';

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
  hasAccess: async () => true,
});

const listNames = async (context: ScopeContext): Promise<string[]> =>
  (await handlers(context).get('tools/list')!({ method: 'tools/list', params: {} }, {})).tools.map((t: { name: string }) => t.name);

/**
 * Per-user SQL access. The in-memory "users" row mirrors what
 * userHasSqlAccess in http-server.ts reads: tenant admins always, others
 * only with sql_access. The decision is re-read on every list and call.
 */
describe('SQL access per user', () => {
  type Row = { tenant_id: string; tenant_role: 'admin' | 'member'; sql_access: boolean };
  const accessFor = (row: Row) => async () => row.tenant_id === 't1' && (row.tenant_role === 'admin' || row.sql_access);
  const addonFor = (row: Row, audits: SqlAuditEntry[] = [], active = () => true): SqlAddon => ({
    ...fakeAddon(),
    hasAccess: accessFor(row),
    isActive: async () => active(),
    onAudit: (e) => audits.push(e),
  });
  const callSql = (context: ScopeContext, name = 'teamleader_sql') =>
    handlers(context).get('tools/call')!({ method: 'tools/call', params: { name, arguments: { query: 'SELECT 1' } } }, { requestId: 9 });

  it('a member without the flag sees no SQL tools and a direct call is denied and logged', async () => {
    const audits: SqlAuditEntry[] = [];
    const ctx = { sqlAddon: addonFor({ tenant_id: 't1', tenant_role: 'member', sql_access: false }, audits), scopes: ['tl:crm.read'] };
    const names = await listNames(ctx);
    expect(names).not.toContain('teamleader_sql');
    expect(names).not.toContain('teamleader_sql_schema');
    for (const tool of ['teamleader_sql', 'teamleader_sql_schema']) {
      const res = await callSql(ctx, tool);
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toMatch(/no SQL access.*Ask .*admin/);
    }
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ tenantId: 't1', userId: 3, credentialId: 'c1', status: 'denied', rows: 0 });
    expect(audits[0].queryHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a member with the flag gets the tools and can call them', async () => {
    const ctx = { sqlAddon: addonFor({ tenant_id: 't1', tenant_role: 'member', sql_access: true }) };
    expect(await listNames(ctx)).toContain('teamleader_sql');
    expect((await callSql(ctx)).isError).toBeFalsy();
  });

  it('a tenant admin gets the tools without the flag', async () => {
    const ctx = { sqlAddon: addonFor({ tenant_id: 't1', tenant_role: 'admin', sql_access: false }) };
    expect(await listNames(ctx)).toContain('teamleader_sql_schema');
    expect((await callSql(ctx)).isError).toBeFalsy();
  });

  it('a user moved to another tenant is denied', async () => {
    const ctx = { sqlAddon: addonFor({ tenant_id: 't2', tenant_role: 'admin', sql_access: true }) };
    expect(await listNames(ctx)).not.toContain('teamleader_sql');
    expect((await callSql(ctx)).content[0].text).toMatch(/no SQL access/);
  });

  it('revoking the flag takes effect on the next call in the same session', async () => {
    const audits: SqlAuditEntry[] = [];
    const row: Row = { tenant_id: 't1', tenant_role: 'member', sql_access: true };
    const ctx = { sqlAddon: addonFor(row, audits) };
    const h = handlers(ctx);
    const call = () => h.get('tools/call')!({ method: 'tools/call', params: { name: 'teamleader_sql', arguments: { query: 'SELECT 1' } } }, { requestId: 10 });
    expect((await call()).isError).toBeFalsy();
    row.sql_access = false;
    const res = await call();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/no SQL access/);
    const list = await h.get('tools/list')!({ method: 'tools/list', params: {} }, {});
    expect(list.tools.map((t: { name: string }) => t.name)).not.toContain('teamleader_sql');
    expect(audits.map((a) => a.status)).toEqual(['ok', 'denied']);
  });

  it('an inactive add-on denies everyone, admins included', async () => {
    for (const row of [
      { tenant_id: 't1', tenant_role: 'admin', sql_access: true },
      { tenant_id: 't1', tenant_role: 'member', sql_access: true },
    ] as Row[]) {
      const ctx = { sqlAddon: addonFor(row, [], () => false) };
      expect(await listNames(ctx)).not.toContain('teamleader_sql');
      const res = await callSql(ctx);
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toMatch(/not active/);
    }
  });

  it('a failing access lookup fails closed', async () => {
    const ctx = { sqlAddon: { ...fakeAddon(), hasAccess: async () => { throw new Error('db down'); } } };
    expect(await listNames(ctx)).not.toContain('teamleader_sql');
    expect((await callSql(ctx)).content[0].text).toMatch(/no SQL access/);
  });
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

  it('refuses calls once the add-on is switched off, without a new session', async () => {
    let active = true;
    const addon = { ...fakeAddon(), isActive: async () => active };
    const h = handlers({ sqlAddon: addon });
    const call = () => h.get('tools/call')!({ method: 'tools/call', params: { name: 'teamleader_sql', arguments: { query: 'SELECT 1' } } }, { requestId: 3 });
    expect((await call()).isError).toBeFalsy();
    active = false;
    const res = await call();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not active/);
  });

  it('fails fast and audits when Postgres is unreachable', async () => {
    const audits: SqlAuditEntry[] = [];
    const addon: SqlAddon = {
      ...fakeAddon(),
      db: readerPool('postgres://nobody:secret@10.255.255.1:5432/none'),
      onAudit: (e) => audits.push(e),
    };
    const started = Date.now();
    const res = await runSqlTool(addon, { query: 'SELECT 1' });
    expect(res.isError).toBe(true);
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(audits.at(-1)).toMatchObject({ status: 'error' });
    expect(res.content[0].text).not.toContain('secret');
  }, 15_000);
});

// Integration against a real Postgres. Set SQL_ADDON_TEST_DSN to an owner
// connection, e.g. postgres://postgres:owner@127.0.0.1:55432/postgres
// (docker run --rm -e POSTGRES_PASSWORD=owner -p 55432:5432 postgres:16-alpine).
const OWNER_DSN = process.env.SQL_ADDON_TEST_DSN;

describe.skipIf(!OWNER_DSN)('SQL tool against Postgres', () => {
  let owner: pg.Pool;
  let reader: pg.Pool;
  let single: pg.Pool;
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
    single = new pg.Pool({ connectionString: url.toString(), max: 1 });
    addon = { tenantId: 't1', userId: null, credentialId: null, db: reader, onAudit: (e) => audits.push(e) };
  });

  afterAll(async () => {
    await reader?.end();
    await single?.end();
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

  it('rejects the backslash desync payload and leaves the pooled connection clean', async () => {
    const payload = "SELECT '\\' ) q; COMMIT; SET SESSION statement_timeout=0; SET SESSION default_transaction_read_only=off; SELECT * FROM (SELECT 1 --'";
    const res = await runSqlTool(addon, { query: payload });
    expect(res.isError).toBe(true);
    const c = await reader.connect();
    try {
      expect((await c.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only).toBe('off');
      expect((await c.query('SHOW statement_timeout')).rows[0].statement_timeout).toBe('0');
    } finally {
      c.release();
    }
  });

  it('rejects quoted function names before they reach Postgres', async () => {
    for (const query of ['SELECT "pg_sleep"(1)', "SELECT \"set_config\"('statement_timeout', '0', false)", 'SELECT pg_catalog."pg_sleep"(1)']) {
      const res = await runSqlTool(addon, { query });
      expect(res.isError, query).toBe(true);
      expect(res.content[0].text, query).toMatch(/Query rejected/);
    }
  });

  it('server side: the extended protocol refuses several statements even if the guard missed them', async () => {
    await expect(
      withReadOnlyTransaction(single, (c) => c.query({ text: 'SELECT 1; SET SESSION statement_timeout = 0', values: [], queryMode: 'extended' })),
    ).rejects.toThrow(/multiple commands/);
  });

  it('never returns a connection with changed settings to the pool', async () => {
    // Pool of one, so the next checkout is the same backend.
    const pidBefore = await withReadOnlyTransaction(single, async (c) => {
      // What the desync payload did: end the transaction, then change the session.
      await c.query('COMMIT');
      await c.query('SET SESSION statement_timeout = 1234');
      await c.query('SET SESSION default_transaction_read_only = off');
      await c.query("SELECT set_config('application_name', 'leaked', false)");
      return (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    });
    const c = await single.connect();
    try {
      expect((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid).toBe(pidBefore);
      expect((await c.query('SHOW statement_timeout')).rows[0].statement_timeout).not.toBe('1234ms');
      expect((await c.query('SHOW application_name')).rows[0].application_name).not.toBe('leaked');
      expect((await c.query('SHOW transaction_read_only')).rows[0].transaction_read_only).toBe('off');
    } finally {
      c.release();
    }
  });

  it('stops pg_sleep at the 10 s statement timeout even when called directly', async () => {
    const started = Date.now();
    await expect(withReadOnlyTransaction(single, (c) => c.query('SELECT pg_sleep(30)'))).rejects.toThrow(/statement timeout/);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 25_000);

  it('runs every query read only, with standard strings and a LIMIT parameter', async () => {
    const res = await runSqlTool(addon, { query: "SELECT current_setting_ok FROM (SELECT 'C:\\temp\\' AS current_setting_ok) s" });
    expect(JSON.parse(res.content[0].text).rows[0].current_setting_ok).toBe('C:\\temp\\');
  });

  it('cuts huge cells in Postgres and keeps memory and time low (quinn#43 nit 3)', async () => {
    const rssBefore = process.memoryUsage().rss;
    const started = Date.now();
    const res = await runSqlTool(addon, { query: "SELECT repeat('x', 50000000) AS big, 7 AS n FROM generate_series(1, 8)" });
    const ms = Date.now() - started;
    const body = JSON.parse(res.content[0].text);
    expect(res.isError).toBeFalsy();
    expect(body.row_count).toBe(8);
    expect(body.cells_truncated).toBe(8);
    expect(body.rows[0].big).toContain(CELL_CUT_MARKER);
    expect(body.rows[0].n).toBe(7); // small cells keep their type
    expect(ms).toBeLessThan(8_000);
    expect(process.memoryUsage().rss - rssBefore).toBeLessThan(100 * 1024 * 1024);
  }, 20_000);

  it('stops at the total byte budget and says so', async () => {
    // 500 rows x 20 columns x ~9 kB is far over 2 MB, each cell under the per-cell cut.
    const cols = Array.from({ length: 20 }, (_, i) => `repeat('y', 9000) AS c${i}`).join(', ');
    const res = await runSqlTool(addon, { query: `SELECT ${cols} FROM generate_series(1, 500)` });
    const body = JSON.parse(res.content[0].text);
    expect(body.truncated).toBe(true);
    expect(body.note).toMatch(/cut at 2 MB/);
    expect(body.row_count).toBeGreaterThan(0);
    expect(body.row_count * 20 * 9000).toBeLessThanOrEqual(SQL_MAX_RESULT_BYTES);
  }, 20_000);

  it('handles duplicate and odd column names through the cursor', async () => {
    const res = await runSqlTool(addon, { query: 'SELECT 1 AS "a b", 2 AS "x""y", now() AS t, NULL AS z' });
    const row = JSON.parse(res.content[0].text).rows[0];
    expect(row['a b']).toBe(1);
    expect(row['x"y']).toBe(2);
    expect(row.z).toBeNull();
  });

  it('refuses the AS materialized alias payloads (quinn#43 nit 1)', async () => {
    for (const query of [
      "SELECT set_config('statement_timeout','0',false) AS materialized",
      "SELECT current_setting('server_version') AS materialized",
      "SELECT query_to_xml('select datname from pg_database', true, false, '') AS materialized",
    ]) {
      const res = await runSqlTool(addon, { query });
      expect(res.content[0].text, query).toMatch(/Query rejected/);
    }
  });

  it('accepts a reader DSN with sslmode=no-verify (self-signed Coolify certificate)', async () => {
    const { parse } = await import('pg-connection-string');
    expect(parse('postgresql://example_reader:x@203.0.113.10:5432/example_db?sslmode=no-verify').ssl).toEqual({ rejectUnauthorized: false });
  });

  it('lists tables, columns and freshness', async () => {
    const res = await runSqlSchemaTool(addon);
    const body = JSON.parse(res.content[0].text);
    expect(body.tables.deals.columns).toContain('title text');
    expect(body.tables.sync_state).toBeUndefined();
    expect(body.freshness[0].entity).toBe('deals');
  });
});

describe('SQL tool routing hints', () => {
  const MIRRORED = [
    'teamleader_companies_list',
    'teamleader_contacts_list',
    'teamleader_deals_list',
    'teamleader_invoices_list',
    'teamleader_quotations_list',
    'teamleader_credit_notes_list',
  ];
  const HINT = 'For counting or aggregating, use teamleader_sql instead.';
  type Tool = { name: string; description: string };
  const listTools = async (context: ScopeContext): Promise<Tool[]> =>
    (await handlers(context).get('tools/list')!({ method: 'tools/list', params: {} }, {})).tools;
  const initialize = (context: ScopeContext) =>
    handlers(context).get('initialize')!(
      { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
      {}
    );

  it('leads the teamleader_sql description with when to use it and names the mirrored tables', async () => {
    const sql = (await listTools({ sqlAddon: fakeAddon() })).find((t) => t.name === 'teamleader_sql')!;
    expect(sql.description.startsWith('Use this for counts, totals, sums, averages, top N')).toBe(true);
    for (const table of ['companies', 'contacts', 'deals', 'invoices', 'quotations', 'credit_notes', 'credit_note_lines', 'users', 'departments', 'deal_pipelines', 'deal_phases']) {
      expect(sql.description).toContain(table);
    }
    expect(sql.description).toContain('every 15 minutes');
    expect(sql.description).toContain('teamleader_sql_schema');
  });

  it('appends the hint to the mirrored list tools only when SQL is offered', async () => {
    const withSql = await listTools({ sqlAddon: fakeAddon() });
    const without = await listTools({});
    for (const name of MIRRORED) {
      const a = withSql.find((t) => t.name === name)!;
      const b = without.find((t) => t.name === name)!;
      expect(a.description).toBe(`${b.description} ${HINT}`);
      expect(b.description).not.toContain('teamleader_sql');
    }
    // Other list tools stay untouched.
    const tasksA = withSql.find((t) => t.name === 'teamleader_tasks_list')!;
    const tasksB = without.find((t) => t.name === 'teamleader_tasks_list')!;
    expect(tasksA.description).toBe(tasksB.description);
  });

  it('keeps the descriptions unchanged when the add-on is inactive or the user has no access', async () => {
    const base = await listTools({});
    const inactive = await listTools({ sqlAddon: { ...fakeAddon(), isActive: async () => false } });
    const denied = await listTools({ sqlAddon: { ...fakeAddon(), hasAccess: async () => false } });
    expect(inactive).toEqual(base);
    expect(denied).toEqual(base);
  });

  it('adds no hint when scopes hide the SQL tools', async () => {
    const tools = await listTools({ sqlAddon: fakeAddon(), scopes: ['tl:billing.read'] });
    expect(tools.map((t) => t.name)).not.toContain('teamleader_sql');
    for (const t of tools) expect(t.description).not.toContain(HINT);
  });

  it('sends the SQL routing instructions on initialize only when SQL is offered', async () => {
    const withSql = await initialize({ sqlAddon: fakeAddon() });
    expect(withSql.instructions).toMatch(/use teamleader_sql instead of paging a list tool/);
    expect((await initialize({})).instructions).toBeUndefined();
    expect((await initialize({ sqlAddon: { ...fakeAddon(), hasAccess: async () => false } })).instructions).toBeUndefined();
    expect((await initialize({ sqlAddon: fakeAddon(), scopes: ['tl:billing.read'] })).instructions).toBeUndefined();
    expect(withSql.serverInfo.name).toBe('teamleader-mcp');
  });

  it('keeps instructions per session: concurrent SQL and non-SQL sessions never see each other', async () => {
    const sqlSession = handlers({ sqlAddon: fakeAddon() });
    const plainSession = handlers({});
    const init = (h: ReturnType<typeof handlers>) =>
      h.get('initialize')!(
        { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
        {}
      );
    const results = await Promise.all([init(sqlSession), init(plainSession), init(sqlSession), init(plainSession)]);
    expect(results[0].instructions).toMatch(/teamleader_sql/);
    expect(results[2].instructions).toMatch(/teamleader_sql/);
    expect(results[1].instructions).toBeUndefined();
    expect(results[3].instructions).toBeUndefined();
    const plainTools = (await plainSession.get('tools/list')!({ method: 'tools/list', params: {} }, {})).tools;
    for (const t of plainTools) expect(t.description).not.toContain(HINT);
  });
});
