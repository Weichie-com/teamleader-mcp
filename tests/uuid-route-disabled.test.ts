import { readFileSync } from 'fs';
import { AddressInfo } from 'net';
import { Server } from 'http';
import { fileURLToPath } from 'url';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const teamleaderSpy = vi.hoisted(() => vi.fn());
const mysqlSpy = vi.hoisted(() => vi.fn());

vi.mock('../src/client/teamleader.js', () => ({
  TeamleaderClient: vi.fn().mockImplementation(() => {
    teamleaderSpy();
    return {};
  }),
}));
vi.mock('mysql2/promise', () => ({
  default: { createPool: mysqlSpy },
  createPool: mysqlSpy,
}));

import {
  UPGRADE_TOOL_NAME,
  buildUpgradeMessage,
  createDisabledUuidRoute,
  isUuidRouteDisabled,
} from '../src/uuid-route-disabled.js';

const BASE_URL = 'https://teamleadermcp.weichie.app';
const VALID_UUID = '019c5a3e-1111-7222-8333-444455556666';
const INVALID_UUID = 'ffffffff-0000-4000-8000-000000000000';
const ACCEPT = 'application/json, text/event-stream';

let server: Server;
let url: string;
let route: ReturnType<typeof createDisabledUuidRoute>;
const logLines: string[] = [];
const realFetch = globalThis.fetch;
const outboundHosts: string[] = [];

beforeAll(async () => {
  route = createDisabledUuidRoute({
    baseUrl: BASE_URL,
    log: (m) => logLines.push(m),
    flushIntervalMs: 0,
  });
  const app = express();
  app.use(express.json());
  app.use(route.router);
  app.use(route.errorHandler);
  app.post('/mcp/:tenantId', (_req, res) => {
    res.status(599).json({ error: 'legacy handler reached' });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (target.hostname !== '127.0.0.1') outboundHosts.push(target.hostname);
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  route.stop();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  logLines.length = 0;
});

function rpc(uuid: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${url}/mcp/${uuid}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: ACCEPT, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1.0.0' },
  },
};

describe('UUID_ROUTE_DISABLED flag', () => {
  it('is on by default and can be switched off', () => {
    expect(isUuidRouteDisabled({})).toBe(true);
    expect(isUuidRouteDisabled({ UUID_ROUTE_DISABLED: 'true' })).toBe(true);
    expect(isUuidRouteDisabled({ UUID_ROUTE_DISABLED: 'false' })).toBe(false);
    expect(isUuidRouteDisabled({ UUID_ROUTE_DISABLED: '0' })).toBe(false);
    expect(isUuidRouteDisabled({ UUID_ROUTE_DISABLED: 'OFF' })).toBe(false);
  });
});

describe('disabled /mcp/{uuid} route', () => {
  it('initialize succeeds with serverInfo and reconnect instructions', async () => {
    const res = await rpc(VALID_UUID, initialize);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(1);
    expect(body.result.protocolVersion).toBe('2025-06-18');
    expect(body.result.serverInfo.name).toBe('teamleader-mcp');
    expect(body.result.capabilities.tools).toBeDefined();
    expect(body.result.instructions).toContain('no longer supported');
    expect(body.result.instructions).toContain(BASE_URL);
    expect(body.result.instructions).toContain(`${BASE_URL}/mcp`);
  });

  it('falls back to the latest protocol version for an unknown one', async () => {
    const res = await rpc(VALID_UUID, { ...initialize, params: { ...initialize.params, protocolVersion: '1999-01-01' } });
    const body = await res.json();
    expect(typeof body.result.protocolVersion).toBe('string');
    expect(body.result.protocolVersion).not.toBe('1999-01-01');
  });

  it('tools/list returns only the upgrade tool', async () => {
    const res = await rpc(VALID_UUID, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const body = await res.json();
    expect(body.result.tools).toHaveLength(1);
    expect(body.result.tools[0].name).toBe(UPGRADE_TOOL_NAME);
    expect(body.result.tools[0].description).toBe(buildUpgradeMessage(BASE_URL));
  });

  it('tools/call returns isError with the explanation and the link, for any tool', async () => {
    for (const name of [UPGRADE_TOOL_NAME, 'teamleader_invoices_list', 'teamleader_company_delete']) {
      const res = await rpc(VALID_UUID, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name, arguments: {} },
      });
      const body = await res.json();
      expect(body.result.isError).toBe(true);
      expect(body.result.content[0].type).toBe('text');
      expect(body.result.content[0].text).toContain('no longer supported');
      expect(body.result.content[0].text).toContain(BASE_URL);
    }
  });

  it('accepts notifications with 202', async () => {
    const res = await rpc(VALID_UUID, { jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.status).toBe(202);
  });

  it('answers a batch per message', async () => {
    const res = await rpc(VALID_UUID, [
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 7, method: 'tools/list' },
    ]);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe(7);
  });

  it('never reaches the legacy handler', async () => {
    const res = await rpc(VALID_UUID, { jsonrpc: '2.0', id: 9, method: 'resources/read', params: { uri: 'x' } });
    expect(res.status).not.toBe(599);
  });

  it('gives a valid and an invalid UUID byte-identical answers', async () => {
    const bodies = [
      initialize,
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'teamleader_users_list', arguments: {} } },
      { hello: 'world' },
    ];
    for (const body of bodies) {
      const a = await rpc(VALID_UUID, body);
      const b = await rpc(INVALID_UUID, body);
      expect(a.status).toBe(b.status);
      expect(a.headers.get('content-type')).toBe(b.headers.get('content-type'));
      expect(await a.text()).toBe(await b.text());
    }
    const getA = await fetch(`${url}/mcp/${VALID_UUID}`);
    const getB = await fetch(`${url}/mcp/${INVALID_UUID}`);
    expect(getA.status).toBe(getB.status);
    expect(await getA.text()).toBe(await getB.text());
  });

  it('GET returns 410 Gone with a short text and the link', async () => {
    const res = await fetch(`${url}/mcp/${VALID_UUID}`, { headers: { accept: 'text/event-stream', 'mcp-session-id': 'abc' } });
    expect(res.status).toBe(410);
    const text = await res.text();
    expect(text).toContain('410 Gone');
    expect(text).toContain(BASE_URL);
    expect(text).not.toContain(VALID_UUID);
  });

  it('DELETE and non-MCP POSTs return 410 Gone', async () => {
    const del = await fetch(`${url}/mcp/${VALID_UUID}`, { method: 'DELETE' });
    expect(del.status).toBe(410);
    const junk = await rpc(VALID_UUID, { hello: 'world' });
    expect(junk.status).toBe(410);
    const malformed = await rpc(VALID_UUID, '{not json');
    expect(malformed.status).toBe(410);
    expect(await malformed.text()).not.toContain(VALID_UUID);
    const empty = await rpc(VALID_UUID, []);
    expect(empty.status).toBe(410);
  });

  it('makes no Teamleader call and no database lookup', async () => {
    await rpc(VALID_UUID, initialize);
    await rpc(VALID_UUID, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    await rpc(VALID_UUID, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'teamleader_invoices_list', arguments: {} } });
    await fetch(`${url}/mcp/${VALID_UUID}`);
    expect(teamleaderSpy).not.toHaveBeenCalled();
    expect(mysqlSpy).not.toHaveBeenCalled();
    expect(outboundHosts).toEqual([]);
  });

  it('logs an anonymous counter and never the UUID', async () => {
    await rpc(VALID_UUID, initialize);
    await rpc(VALID_UUID, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'x', arguments: {} } });
    const counters = route.counters();
    expect(counters.initialize).toBeGreaterThan(0);
    expect(counters.tools_call).toBeGreaterThan(0);
    route.stop();
    const joined = logLines.join('\n');
    expect(joined).toMatch(/\[uuid-route-disabled\] \d+ request\(s\) refused/);
    expect(joined).not.toContain(VALID_UUID);
    expect(joined).not.toContain(INVALID_UUID);
  });
});

describe('http-server wiring', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/http-server.ts', import.meta.url)), 'utf8');

  it('mounts the disabled route before every legacy /mcp/:tenantId handler', () => {
    const mount = source.indexOf('app.use(disabledUuidRoute.router)');
    expect(mount).toBeGreaterThan(-1);
    for (const legacy of [
      "app.options('/mcp/:tenantId'",
      "app.post('/mcp/:tenantId'",
      "app.get('/mcp/:tenantId'",
      "app.delete('/mcp/:tenantId'",
    ]) {
      const at = source.indexOf(legacy);
      expect(at).toBeGreaterThan(mount);
    }
  });

  it('does not log the raw request url on /mcp', () => {
    expect(source).not.toMatch(/\[DEBUG\] \$\{req\.method\} \$\{req\.url\}/);
  });
});
