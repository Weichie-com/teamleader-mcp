import { describe, it, expect, beforeEach } from 'vitest';
import { createServer } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache } from '../src/tools/list-output.js';

// Failed calls from the 2026-11-20 investigation (mcp_audit_log.error_detail).

const PROJECT = 'a1b2c3d4-0000-4000-8000-000000000001';
const USER = 'a1b2c3d4-0000-4000-8000-000000000002';
const TEAM = 'a1b2c3d4-0000-4000-8000-000000000003';
const DEAL = 'a1b2c3d4-0000-4000-8000-000000000004';
const ENTRY = 'a1b2c3d4-0000-4000-8000-000000000005';
const COMPANY = 'a1b2c3d4-0000-4000-8000-000000000006';

function fakeClient() {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return { data: { type: 'x', id: PROJECT }, meta: { matches: 0 } };
  };
  return { client: { request: handle, create: handle } as unknown as TeamleaderClient, calls };
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown>) =>
  (createServer(client) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

async function errorOf(promise: Promise<any>): Promise<string> {
  try {
    const res = await promise;
    if (res?.isError) return JSON.stringify(res.content);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected the call to fail');
}

beforeEach(() => resetPaginationCache());

describe('project_task_create assignees', () => {
  it('sends the documented projects-v2/tasks.create body: assignees [{ type, id }]', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_project_task_create', { project_id: PROJECT, title: 'Build', assignee_ids: [USER] });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('projects-v2/tasks.create');
    expect(calls[0].body.assignees).toEqual([{ type: 'user', id: USER }]);
  });

  it('accepts {type, id} objects, including teams', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_project_task_create', {
      project_id: PROJECT, title: 'Build', assignee_ids: [USER, { type: 'team', id: TEAM }],
    });
    expect(calls[0].body.assignees).toEqual([{ type: 'user', id: USER }, { type: 'team', id: TEAM }]);
  });
});

describe('company payment_term', () => {
  it('passes payment_term through on create and update', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_company_create', { name: 'Acme', payment_term: { type: 'after_invoice_date', days: 30 } });
    await callTool(client, 'teamleader_company_update', { id: COMPANY, payment_term: { type: 'cash' } });
    expect(calls[0].body.payment_term).toEqual({ type: 'after_invoice_date', days: 30 });
    expect(calls[1].body.payment_term).toEqual({ type: 'cash' });
  });

  it('rejects an unknown payment_term type', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_company_create', { name: 'Acme', payment_term: { type: 'net_30' } }));
    expect(message).toMatch(/payment_term\.type/);
    expect(calls).toHaveLength(0);
  });
});

describe('quotation currency and name', () => {
  it('defaults exchange_rate to 1 for EUR', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_quotation_create', { deal_id: DEAL, currency: { code: 'EUR' } });
    expect(calls[0].body.currency).toEqual({ code: 'EUR', exchange_rate: 1 });
  });

  it('keeps a given exchange_rate and requires one for other currencies', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_quotation_create', { deal_id: DEAL, currency: { code: 'USD', exchange_rate: 1.08 } });
    expect(calls[0].body.currency).toEqual({ code: 'USD', exchange_rate: 1.08 });
    const message = await errorOf(callTool(client, 'teamleader_quotation_create', { deal_id: DEAL, currency: { code: 'USD' } }));
    expect(message).toContain('currency.exchange_rate is required when currency.code is USD');
    expect(calls).toHaveLength(1);
  });

  it('applies the EUR default on update too', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_quotation_update', { id: DEAL, currency: { code: 'eur' } });
    expect(calls[0].body.currency).toEqual({ code: 'EUR', exchange_rate: 1 });
  });

  it.each([
    'Offerte Café 2026-11_v2',
    'Acme Office: overname website, hosting met staging en onderhoud',
    'Offerte Fun & Games uitbreiding',
    "Maison Exemple: plugin update + credit nota's",
    'Mailbox orders@example.com naar SharePoint per project',
    'ShopLink: POS-koppeling digitale cadeaubonnen (Shop.example)',
    'Offerte [WERKVERSIE] 2026/01',
    'Brand™ 2026',
  ])('passes the name %s through unchanged (names Teamleader accepted before)', async (name) => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_quotation_create', { deal_id: DEAL, name });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body.name).toBe(name);
  });

  it.each(['Website 🚀', 'Offerte ✅ klaar', 'Team 👩‍💻', 'Belgie 🇧🇪'])('rejects the emoji name %s before calling Teamleader', async (name) => {
    const { client, calls } = fakeClient();
    for (const tool of ['teamleader_quotation_create', 'teamleader_quotation_update']) {
      const args = tool.endsWith('create') ? { deal_id: DEAL, name } : { id: DEAL, name };
      const message = await errorOf(callTool(client, tool, args));
      expect(message).toContain('name may not contain emoji');
    }
    expect(calls).toHaveLength(0);
  });
});

describe('subscriptions_list status', () => {
  it('no longer offers cancelled', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_subscriptions_list', { status: ['cancelled'] }));
    expect(message).toMatch(/-32602|status/);
    expect(calls).toHaveLength(0);
  });
});

describe('emails_list subject', () => {
  it.each([{}, { subject_type: 'company' }, { subject_id: COMPANY }])('returns -32602 before calling Teamleader for %j', async (args) => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_emails_list', args));
    expect(message).toMatch(/-32602/);
    expect(message).toContain('subject_type and subject_id are both required');
    expect(calls).toHaveLength(0);
  });

  it('sends the filter when both are present', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_emails_list', { subject_type: 'company', subject_id: COMPANY });
    expect(calls[0].body.filter).toEqual({ subject: { type: 'company', id: COMPANY } });
  });
});

describe('timetracking_update started_on', () => {
  it('sends started_on with duration', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_timetracking_update', { id: ENTRY, started_on: '2026-11-15', duration: 3600 });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body).toEqual({ id: ENTRY, started_on: '2026-11-15', duration: 3600 });
  });

  it('rejects a duration-only update with a clear message', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_timetracking_update', { id: ENTRY, duration: 3600 }));
    expect(message).toContain('give started_at (with ended_at or duration) or started_on (with duration)');
    expect(calls).toHaveLength(0);
  });

  it('rejects started_on with ended_at and a malformed started_on', async () => {
    const { client } = fakeClient();
    expect(await errorOf(callTool(client, 'teamleader_timetracking_update', { id: ENTRY, started_on: '2026-11-15', ended_at: '2026-11-15T12:00:00+01:00' })))
      .toContain('ended_at needs started_at');
    expect(await errorOf(callTool(client, 'teamleader_timetracking_update', { id: ENTRY, started_on: '15/11/2026', duration: 60 })))
      .toContain('started_on must be a date in YYYY-MM-DD format');
  });

  it('still allows updates without time fields', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_timetracking_update', { id: ENTRY, description: 'Meeting' });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body).toEqual({ id: ENTRY, description: 'Meeting' });
  });

  it('keeps started_at + ended_at', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_timetracking_update', { id: ENTRY, started_at: '2026-11-15T09:00:00+01:00', ended_at: '2026-11-15T10:00:00+01:00' });
    expect(calls[0].body).toEqual({ id: ENTRY, started_at: '2026-11-15T09:00:00+01:00', ended_at: '2026-11-15T10:00:00+01:00' });
  });
});
