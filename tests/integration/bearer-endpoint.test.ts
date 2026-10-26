/**
 * POST /mcp against a real database: audit rows, rate limiting and log
 * redaction, with the built server (dist/http-server.js) as a child process.
 *
 * Skipped unless TLMCP_IT_DB_PORT is set. To run it:
 *   docker run -d --rm --name tlmcp-it-db -e MARIADB_ROOT_PASSWORD=itpass \
 *     -e MARIADB_DATABASE=tlmcp_it -p 127.0.0.1:33099:3306 mariadb:11
 *   (parent repo) DB_HOST=127.0.0.1 DB_PORT=33099 DB_DATABASE=tlmcp_it \
 *     DB_USERNAME=root DB_PASSWORD=itpass php artisan migrate --force
 *   npm run build && TLMCP_IT_DB_PORT=33099 npx vitest run tests/integration
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'child_process';
import { createHash, createCipheriv, randomBytes, randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import path from 'path';
import mysql from 'mysql2/promise';

const DB_PORT = process.env.TLMCP_IT_DB_PORT;
const DB = {
  host: process.env.TLMCP_IT_DB_HOST ?? '127.0.0.1',
  port: Number(DB_PORT ?? 0),
  database: process.env.TLMCP_IT_DB_DATABASE ?? 'tlmcp_it',
  user: process.env.TLMCP_IT_DB_USERNAME ?? 'root',
  password: process.env.TLMCP_IT_DB_PASSWORD ?? 'itpass',
};
const PORT = 3399 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}/mcp`;
const APP_KEY = `base64:${randomBytes(32).toString('base64')}`;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function laravelEncrypt(value: string): string {
  const key = Buffer.from(APP_KEY.slice(7), 'base64');
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(`s:${Buffer.byteLength(value)}:"${value}";`), cipher.final()]);
  return Buffer.from(JSON.stringify({ iv: iv.toString('base64'), value: encrypted.toString('base64'), mac: '', tag: '' })).toString('base64');
}

const sqlDate = (d: Date) => d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');

async function seedPat(db: mysql.Connection, tenantId: string, scopes: string[], allowlist: string[] | null) {
  const token = `tlmcp_${randomBytes(24).toString('hex')}`;
  const credentialId = randomUUID();
  const expires = sqlDate(new Date(Date.now() + 30 * 86400_000));
  await db.execute(
    `INSERT INTO mcp_credentials (id, tenant_id, user_id, created_by_user_id, oauth_client_id, kind, label, token_hint, scopes, tool_allowlist, expires_at, created_at, updated_at)
     VALUES (?, ?, NULL, NULL, NULL, 'pat', 'it', ?, ?, ?, ?, NOW(), NOW())`,
    [credentialId, tenantId, token.slice(-4), JSON.stringify(scopes), allowlist ? JSON.stringify(allowlist) : null, expires]
  );
  await db.execute(
    `INSERT INTO mcp_access_tokens (id, credential_id, token_hash, scopes, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
    [randomUUID(), credentialId, createHash('sha256').update(token).digest('hex'), JSON.stringify(scopes), expires]
  );
  return { token, credentialId };
}

async function rpc(token: string, body: object, sessionId?: string, ip = '198.51.100.1') {
  const res = await fetch(BASE, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
      'x-forwarded-for': `${ip}, 10.0.0.1`,
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
    },
    body: JSON.stringify(body),
  });
  return { res, text: await res.text() };
}

async function openSession(token: string): Promise<string> {
  const { res } = await rpc(token, {
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'it', version: '1' } },
  });
  expect(res.status).toBe(200);
  const sessionId = res.headers.get('mcp-session-id');
  expect(sessionId).toBeTruthy();
  await rpc(token, { jsonrpc: '2.0', method: 'notifications/initialized' }, sessionId!);
  return sessionId!;
}

let nextId = 1;
const callTool = (token: string, sessionId: string, name: string) =>
  rpc(token, { jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: {} } }, sessionId);

async function auditRows(db: mysql.Connection, credentialId: string, expected: number) {
  for (let i = 0; i < 50; i++) {
    const [rows] = await db.execute<mysql.RowDataPacket[]>(
      'SELECT tool_name, status, error_code, endpoint_kind FROM mcp_audit_log WHERE credential_id = ? ORDER BY id',
      [credentialId]
    );
    if (rows.length >= expected) return rows;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('audit rows did not arrive');
}

describe.skipIf(!DB_PORT)('POST /mcp against a real database', () => {
  let db: mysql.Connection;
  let server: ChildProcess;
  let stderr = '';
  let tenantId: string;
  let mcpUuid: string;
  let patA: { token: string; credentialId: string };
  let patB: { token: string; credentialId: string };

  beforeAll(async () => {
    db = await mysql.createConnection(DB);
    for (const table of ['mcp_audit_log', 'api_calls', 'mcp_access_tokens', 'mcp_credentials', 'tenants']) {
      await db.query(`DELETE FROM ${table}`);
    }
    tenantId = randomUUID();
    mcpUuid = randomUUID();
    await db.execute(
      `INSERT INTO tenants (id, mcp_uuid, company_name, company_id, access_token, refresh_token, token_expires_at, is_active, plan, calls_this_month, subscription_status, created_at, updated_at)
       VALUES (?, ?, 'IT BV', 'tl-it', ?, ?, ?, 1, 'business', 0, 'active', NOW(), NOW())`,
      [tenantId, mcpUuid, laravelEncrypt('fake-access'), laravelEncrypt('fake-refresh'), sqlDate(new Date(Date.now() + 3600_000))]
    );
    patA = await seedPat(db, tenantId, ['tl:crm.read'], ['teamleader_companies_list', 'teamleader_deals_list']);
    patB = await seedPat(db, tenantId, ['tl:crm.read'], null);

    server = spawn(process.execPath, ['--import', './tests/integration/fake-teamleader.mjs', 'dist/http-server.js'], {
      cwd: root,
      env: {
        ...process.env,
        TZ: 'UTC',
        MCP_PORT: String(PORT),
        APP_KEY,
        DB_HOST: DB.host,
        DB_PORT: String(DB.port),
        DB_DATABASE: DB.database,
        DB_USERNAME: DB.user,
        DB_PASSWORD: DB.password,
        AUTH_FAILURE_LIMIT_PER_MINUTE: '20',
        // On, so the legacy route's session logging is covered too.
        UUID_ROUTE_DISABLED: 'false',
      },
    });
    server.stderr!.on('data', (chunk) => (stderr += chunk));
    for (let i = 0; i < 100; i++) {
      if (stderr.includes('Endpoint: POST /mcp')) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`server did not start:\n${stderr}`);
  }, 20_000);

  afterAll(async () => {
    server?.kill();
    await db?.end();
  });

  it('writes the real outcome of every tools/call to the audit log', async () => {
    const sessionA = await openSession(patA.token);
    await callTool(patA.token, sessionA, 'teamleader_companies_list');
    await callTool(patA.token, sessionA, 'teamleader_deals_list');
    const refused = await callTool(patA.token, sessionA, 'teamleader_invoice_delete');
    expect(refused.text).toContain('not in this credential');

    const sessionB = await openSession(patB.token);
    await callTool(patB.token, sessionB, 'teamleader_deal_delete');
    await callTool(patB.token, sessionB, 'no_such_tool');

    const rowsA = await auditRows(db, patA.credentialId, 3);
    expect(rowsA.map((r) => [r.tool_name, r.status, r.error_code, r.endpoint_kind])).toEqual([
      ['teamleader_companies_list', 'ok', null, 'pat'],
      ['teamleader_deals_list', 'error', expect.stringMatching(/^(tool_error|rpc_)/), 'pat'],
      ['teamleader_invoice_delete', 'denied', 'not_in_allowlist', 'pat'],
    ]);
    const rowsB = await auditRows(db, patB.credentialId, 2);
    expect(rowsB.map((r) => [r.tool_name, r.status, r.error_code])).toEqual([
      ['teamleader_deal_delete', 'denied', 'missing_scope'],
      ['no_such_tool', 'denied', 'unknown_tool'],
    ]);

    // Exactly one row per call: the fallback path must not double-write.
    await new Promise((r) => setTimeout(r, 300));
    const [[{ n }]] = await db.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS n FROM mcp_audit_log');
    expect(n).toBe(5);
  });

  it('logs tool errors as failed and probes apart from tool calls in api_calls', async () => {
    await db.query('DELETE FROM api_calls');
    const session = await openSession(patB.token);
    const probe = await rpc(patB.token, { jsonrpc: '2.0', id: nextId++, method: 'server/discover', params: {} }, session);
    expect(probe.text).toContain('-32601');
    await callTool(patB.token, session, 'teamleader_companies_list');
    const failed = await callTool(patB.token, session, 'teamleader_deals_list');
    expect(failed.text).toContain('-32603');
    expect(failed.res.status).toBe(200);

    let rows: mysql.RowDataPacket[] = [];
    for (let i = 0; i < 50 && rows.length < 5; i++) {
      await new Promise((r) => setTimeout(r, 100));
      [rows] = await db.query<mysql.RowDataPacket[]>('SELECT tool, method, kind, success, error_code FROM api_calls ORDER BY id');
    }
    expect(rows.map((r) => [r.tool, r.method, r.kind, r.success, r.error_code])).toEqual([
      ['initialize', 'initialize', 'protocol', 1, null],
      ['notifications/initialized', 'notifications/initialized', 'protocol', 1, null],
      ['server/discover', 'server/discover', 'probe', 1, 'rpc_-32601'],
      ['tools/call:teamleader_companies_list', 'tools/call', 'tool', 1, null],
      ['tools/call:teamleader_deals_list', 'tools/call', 'tool', 0, 'rpc_-32603'],
    ]);
  });

  it('never logs a session id or a token', async () => {
    const sessionId = await openSession(patA.token);
    await callTool(patA.token, sessionId, 'teamleader_companies_list');
    // The legacy route keys its sessions on tenant UUID plus session id.
    const legacy = await fetch(`${BASE}/${mcpUuid}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 0,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'it', version: '1' } },
      }),
    });
    expect(legacy.status).toBe(200);
    const legacySession = legacy.headers.get('mcp-session-id')!;
    expect(legacySession).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(stderr).toContain('New session created');
    expect(stderr).not.toContain(legacySession);
    expect(stderr).not.toContain(mcpUuid);
    expect(stderr).toContain('[DEBUG] POST /mcp');
    expect(stderr).toContain('Session: set');
    expect(stderr).not.toContain(sessionId);
    for (const secret of [patA.token, patB.token, patA.credentialId, tenantId]) {
      expect(stderr).not.toContain(secret);
    }
    expect(stderr).not.toMatch(/tlmcp_[A-Za-z0-9]{8}/);
    expect(stderr).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });

  it('answers 429 with Retry-After after 20 failed bearer attempts from one IP', async () => {
    const ip = '203.0.113.10';
    for (let i = 0; i < 20; i++) {
      const { res } = await rpc(`tlmcp_${randomBytes(24).toString('hex')}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, undefined, ip);
      expect(res.status).toBe(401);
    }
    const blocked = await rpc(`tlmcp_${randomBytes(24).toString('hex')}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, undefined, ip);
    expect(blocked.res.status).toBe(429);
    expect(Number(blocked.res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(Number(blocked.res.headers.get('retry-after'))).toBeLessThanOrEqual(60);

    // Another client is unaffected.
    const other = await openSession(patA.token);
    expect(other).toBeTruthy();
  });

  it('answers 429 when one token hint fails from many IPs', async () => {
    const suffix = 'Zq9x';
    for (let i = 0; i < 20; i++) {
      const guess = `tlmcp_${randomBytes(20).toString('hex')}${suffix}`;
      const { res } = await rpc(guess, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, undefined, `192.0.2.${i + 1}`);
      expect(res.status).toBe(401);
    }
    const blocked = await rpc(`tlmcp_${randomBytes(20).toString('hex')}${suffix}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, undefined, '192.0.2.200');
    expect(blocked.res.status).toBe(429);
    expect(blocked.res.headers.get('retry-after')).toBeTruthy();
  });
});
