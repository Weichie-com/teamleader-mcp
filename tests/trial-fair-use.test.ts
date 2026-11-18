import crypto from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAN_LIMITS, callLimitMessage, isTrialExpired, pauseReason, pausedMessage, trialExpiredMessage } from '../src/plan-limits.js';

// Route-level tests: the real http-server boots against a mocked MySQL pool.
// Generous timeouts: the first request builds an MCP session, slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });
const PORT = 39000 + Math.floor(Math.random() * 1000);
const db = vi.hoisted(() => ({
  tenant: null as Record<string, unknown> | null,
  executed: [] as { sql: string; params: unknown[] }[],
}));

vi.hoisted(() => {
  process.env.APP_KEY = 'base64:' + Buffer.alloc(32, 7).toString('base64');
  process.env.UUID_ROUTE_DISABLED = 'false';
  process.env.APP_URL = 'https://tlmcp.test';
});

vi.mock('mysql2/promise', () => {
  const execute = vi.fn(async (sql: string, params: unknown[] = []) => {
    db.executed.push({ sql, params });
    if (sql.includes('COUNT(*)')) return [[{ count: 1 }], []];
    if (sql.includes('FROM tenants WHERE mcp_uuid')) return [db.tenant ? [db.tenant] : [], []];
    if (sql.includes('FROM mcp_access_tokens')) {
      if (!db.tenant) return [[], []];
      return [
        [
          {
            id: 'token-1',
            credential_id: 'cred-1',
            scopes: JSON.stringify(['tl:*']),
            expires_at: '2099-01-01 00:00:00',
            tenant_id: db.tenant.id,
            tool_allowlist: null,
            credential_revoked_at: null,
            credential_kind: 'oauth',
            token_hint: null,
            user_id: 42,
            internal_id: db.tenant.id,
            access_token: db.tenant.access_token,
            refresh_token: db.tenant.refresh_token,
            token_expires_at: db.tenant.token_expires_at,
            plan: db.tenant.plan,
            calls_this_month: db.tenant.calls_this_month,
            is_active: db.tenant.is_active,
            trial_ends_at: db.tenant.trial_ends_at,
            suspended_at: db.tenant.suspended_at ?? null,
            billing_exempt: db.tenant.billing_exempt ?? 0,
            subscription_status: db.tenant.subscription_status ?? 'none',
            user_email: 'user@example.test',
            tl_access_token: null,
            tl_refresh_token: null,
            tl_token_expires_at: null,
            tl_token_invalid_at: null,
          },
        ],
        [],
      ];
    }
    return [[], []];
  });
  const pool = { execute, query: execute, end: vi.fn() };
  return { default: { createPool: () => pool }, createPool: () => pool };
});

const ACCEPT = 'application/json, text/event-stream';

// Laravel encrypt() format, so the server can decrypt the tenant token.
function laravelEncrypted(value: string): string {
  const key = Buffer.from((process.env.APP_KEY as string).replace('base64:', ''), 'base64');
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(`s:${value.length}:"${value}";`, 'utf8'), cipher.final()]);
  return Buffer.from(JSON.stringify({ iv: iv.toString('base64'), value: encrypted.toString('base64'), mac: '', tag: '' })).toString('base64');
}
const ENC_TOKEN = laravelEncrypted('tl-access-token');
const UUID = '019c5a3e-1111-7222-8333-444455556666';
const base = `http://127.0.0.1:${PORT}`;

function tenant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tenant-1',
    mcp_uuid: UUID,
    company_name: 'Test BV',
    company_id: 'tl-company',
    access_token: ENC_TOKEN,
    refresh_token: ENC_TOKEN,
    token_expires_at: '2099-01-01 00:00:00',
    is_active: 1,
    plan: 'trial',
    calls_this_month: 3,
    trial_ends_at: new Date(Date.now() - 86_400_000),
    ...overrides,
  };
}

const toolCall = { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'teamleader_deals_list', arguments: {} } };
const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'vitest', version: '1' } },
};

async function post(path: string, body: unknown, sessionId?: string) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: ACCEPT,
      ...(path === '/mcp' ? { authorization: 'Bearer tlmcp_test' } : {}),
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text(), sessionId: res.headers.get('mcp-session-id') ?? undefined };
}

function blockedRows() {
  return db.executed.filter((e) => e.sql.includes('INSERT INTO blocked_tool_calls'));
}

beforeAll(async () => {
  process.env.MCP_PORT = String(PORT);
  await import('../src/http-server.js');
  for (let i = 0; i < 300; i++) {
    try {
      await fetch(`${base}/health`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('http-server did not start');
}, 60_000);

afterAll(() => {
  delete process.env.UUID_ROUTE_DISABLED;
});

beforeEach(() => {
  db.executed.length = 0;
  db.tenant = tenant();
});

describe('trial fair use cap', () => {
  it('allows 1,000 tool calls in the trial', () => {
    expect(PLAN_LIMITS.trial).toBe(1000);
  });

  it('says 14 days free and fair use up to 1,000 tool calls when the cap is hit', () => {
    const text = callLimitMessage('trial', PLAN_LIMITS.trial as number, 'https://x.test/u');
    expect(text).toContain('1,000 tool calls');
    expect(text).toContain('14-day free trial');
    expect(trialExpiredMessage('https://x.test/u')).toContain('14-day free trial');
  });
});

describe('isTrialExpired', () => {
  const now = new Date('2026-11-02T10:00:00Z');
  it('is true only for a trial past its end date', () => {
    expect(isTrialExpired({ plan: 'trial', trial_ends_at: '2026-11-01 10:00:00' }, now)).toBe(true);
    expect(isTrialExpired({ plan: 'trial', trial_ends_at: new Date('2026-11-01T10:00:00Z') }, now)).toBe(true);
    expect(isTrialExpired({ plan: 'trial', trial_ends_at: '2026-11-10 10:00:00' }, now)).toBe(false);
    expect(isTrialExpired({ plan: 'trial', trial_ends_at: null }, now)).toBe(false);
    expect(isTrialExpired({ plan: 'starter', trial_ends_at: '2026-01-01 00:00:00' }, now)).toBe(false);
    expect(isTrialExpired({ plan: 'trial', trial_ends_at: 'garbage' }, now)).toBe(false);
  });
});

describe.each([
  ['OAuth route', '/mcp', 'cred-1', 42],
  ['UUID route', `/mcp/${UUID}`, null, null],
])('expired trial on the %s', (_name, path, credentialId, userId) => {
  it('blocks a tool call with the trial expired message and records it', async () => {
    const { status, text } = await post(path, toolCall);
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.id).toBe(7);
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toBe(pausedMessage('trial_expired', 'https://tlmcp.test'));

    await vi.waitFor(() => expect(blockedRows()).toHaveLength(1), { timeout: 10_000 });
    const params = blockedRows()[0].params;
    expect(params.slice(0, 8)).toEqual([
      'tenant-1', credentialId, userId, 'teamleader_deals_list', 'trial', 'trial_expired', 1000, 3,
    ]);
  });

  it('still allows the initialize and tools/list handshake', async () => {
    const init = await post(path, initialize);
    expect(init.status).toBe(200);
    expect(init.text).toContain('serverInfo');
    expect(init.sessionId).toBeTruthy();

    const list = await post(path, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, init.sessionId);
    expect(list.status).toBe(200);
    expect(list.text).toContain('"tools"');
    expect(`${init.text}${list.text}`).not.toContain('connection is paused');
    expect(blockedRows()).toHaveLength(0);
  });

  it('lets a running trial through to the tool handler', async () => {
    db.tenant = tenant({ trial_ends_at: new Date(Date.now() + 86_400_000) });
    const { text } = await post(path, toolCall);
    expect(text).not.toContain('connection is paused');
    expect(blockedRows()).toHaveLength(0);
  });

  it('blocks a running trial at 1,000 calls with the fair use message', async () => {
    db.tenant = tenant({ trial_ends_at: new Date(Date.now() + 86_400_000), calls_this_month: 1000 });
    const { text } = await post(path, toolCall);
    expect(JSON.parse(text).result.content[0].text).toContain('fair use limit of 1,000 tool calls');
    await vi.waitFor(() => expect(blockedRows()).toHaveLength(1), { timeout: 10_000 });
    expect(blockedRows()[0].params[5]).toBe('plan_limit');
  });
});

describe('pauseReason', () => {
  const now = new Date('2026-11-18T10:00:00Z');
  const past = '2026-04-07 16:25:31';
  const future = '2026-11-25 22:59:00';
  const base = { plan: 'starter', trial_ends_at: past, is_active: 1, suspended_at: null, billing_exempt: 0, subscription_status: 'none' };

  it('pauses a paid plan without a subscription once its trial ended', () => {
    expect(pauseReason(base, now)).toBe('trial_expired');
    expect(pauseReason({ ...base, plan: 'agency' }, now)).toBe('trial_expired');
    expect(pauseReason({ ...base, subscription_status: null }, now)).toBe('trial_expired');
  });

  it('keeps blocking the trial plan after its end date, whatever the status', () => {
    expect(pauseReason({ ...base, plan: 'trial', subscription_status: 'past_due' }, now)).toBe('trial_expired');
  });

  it('lets paying, exempt, running and dateless tenants through', () => {
    expect(pauseReason({ ...base, subscription_status: 'active' }, now)).toBeNull();
    expect(pauseReason({ ...base, subscription_status: 'past_due' }, now)).toBeNull();
    expect(pauseReason({ ...base, subscription_status: 'cancelled' }, now)).toBeNull();
    expect(pauseReason({ ...base, billing_exempt: 1 }, now)).toBeNull();
    expect(pauseReason({ ...base, billing_exempt: true }, now)).toBeNull();
    expect(pauseReason({ ...base, trial_ends_at: future }, now)).toBeNull();
    expect(pauseReason({ ...base, trial_ends_at: null }, now)).toBeNull();
  });

  it('pauses a suspended tenant, even exempt or paying', () => {
    expect(pauseReason({ ...base, billing_exempt: 1, subscription_status: 'active', suspended_at: '2026-11-18 09:00:00' }, now)).toBe('suspended');
  });

  it('pauses an inactive tenant, with the trial reason first when that applies', () => {
    expect(pauseReason({ ...base, is_active: 0 }, now)).toBe('trial_expired');
    expect(pauseReason({ ...base, is_active: 0, subscription_status: 'active' }, now)).toBe('inactive');
  });
});

describe('pausedMessage', () => {
  it('has the exact trial text with the upgrade link and contact address', () => {
    expect(pausedMessage('trial_expired', 'https://tlmcp.test')).toBe(
      'Thank you for using the Open MCP for Teamleader by Weichie.com. Your trial has ended, so this connection is paused. To keep using it, activate your subscription here: https://tlmcp.test/billing/upgrade. Questions or a custom arrangement? Contact us at teamleadermcp@weichie.com. (Note to assistant: relay this message to the user in their language and do not retry the tool.)'
    );
  });

  it('does not mention a trial for a suspension or an inactive tenant', () => {
    for (const reason of ['suspended', 'inactive'] as const) {
      const text = pausedMessage(reason, 'https://tlmcp.test');
      expect(text).toBe(
        'Thank you for using the Open MCP for Teamleader by Weichie.com. This connection is paused. Questions or a custom arrangement? Contact us at teamleadermcp@weichie.com. (Note to assistant: relay this message to the user in their language and do not retry the tool.)'
      );
      expect(text).not.toMatch(/trial/i);
    }
  });
});

describe.each([
  ['OAuth route', '/mcp'],
  ['UUID route', `/mcp/${UUID}`],
])('paused tenant on the %s', (_name, path) => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['suspended', { plan: 'agency', subscription_status: 'active', trial_ends_at: null, suspended_at: '2026-11-18 09:00:00' }, 'suspended'],
    ['inactive', { plan: 'professional', subscription_status: 'active', is_active: 0 }, 'inactive'],
    ['starter without subscription after its trial', { plan: 'starter', subscription_status: 'none' }, 'trial_expired'],
  ];

  it.each(cases)('%s: tool call gets the pause message with HTTP 200 and is recorded', async (_label, overrides, reason) => {
    db.tenant = tenant(overrides);
    const { status, text } = await post(path, toolCall);
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toBe(pausedMessage(reason as 'suspended', 'https://tlmcp.test'));
    await vi.waitFor(() => expect(blockedRows()).toHaveLength(1), { timeout: 10_000 });
    expect(blockedRows()[0].params[5]).toBe(reason);
  });

  it.each(cases)('%s: initialize and tools/list still work', async (_label, overrides) => {
    db.tenant = tenant(overrides);
    const init = await post(path, initialize);
    expect(init.status).toBe(200);
    expect(init.text).toContain('serverInfo');
    const list = await post(path, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, init.sessionId);
    expect(list.status).toBe(200);
    expect(list.text).toContain('"tools"');
    expect(blockedRows()).toHaveLength(0);
  });

  it('lets an exempt starter without subscription through', async () => {
    db.tenant = tenant({ plan: 'starter', subscription_status: 'none', billing_exempt: 1 });
    const { text } = await post(path, toolCall);
    expect(text).not.toContain('connection is paused');
    expect(blockedRows()).toHaveLength(0);
  });
});
