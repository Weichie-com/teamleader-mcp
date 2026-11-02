import { describe, it, expect, beforeEach } from 'vitest';
import { createServer, TOOLS } from '../src/server.js';
import { TeamleaderApiError, type TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache } from '../src/tools/list-output.js';
import { TimeTrackingAddSchema } from '../src/tools/timetracking.js';

// Fixes from the failed tool calls analysis of 2/11/2026 (wiki research note tl-mcp-failed-calls).

const COMPANY = 'f29abf48-337d-44b4-aad4-585f5277a456';
const CONTACT = '1106f231-0464-41b7-8b0b-19451af81afe';

function fakeClient(respond?: (endpoint: string, body: any) => unknown) {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return respond ? respond(endpoint, body) : { data: [] };
  };
  return { client: { request: handle, create: handle } as unknown as TeamleaderClient, calls };
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown>) =>
  (createServer(client) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

const tool = (name: string) => TOOLS.find((t: any) => t.name === name) as any;

beforeEach(() => resetPaginationCache());

describe('users_list status', () => {
  it('sends a single status as an array, as users.list expects', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_users_list', { status: 'active' });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('users.list');
    expect(calls[0].body.filter).toEqual({ status: ['active'] });
  });

  it('accepts an array of statuses from the model', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_users_list', { status: ['active', 'deactivated'], term: 'An' });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body.filter).toEqual({ term: 'An', status: ['active', 'deactivated'] });
  });

  it('still rejects an unknown status', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, 'teamleader_users_list', { status: ['gone'] })).rejects.toThrow(/-32602.*status/);
    expect(calls).toHaveLength(0);
  });
});

describe('timetracking_add duration', () => {
  it('does not require ended_at in the input schema', () => {
    expect(tool('teamleader_timetracking_add').inputSchema.required ?? []).not.toContain('ended_at');
  });

  it('sends started_at + duration without ended_at', async () => {
    const { client, calls } = fakeClient(() => ({ data: { type: 'timetracking', id: 'tt-1' } }));
    const res = await callTool(client, 'teamleader_timetracking_add', {
      started_at: '2026-11-01T09:00:00+01:00', duration: 5400, description: 'Support',
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('timeTracking.add');
    expect(calls[0].body).toEqual({ started_at: '2026-11-01T09:00:00+01:00', duration: 5400, description: 'Support', invoiceable: true });
  });

  it('sends started_on + duration without started_at', async () => {
    const { client, calls } = fakeClient(() => ({ data: { type: 'timetracking', id: 'tt-2' } }));
    const res = await callTool(client, 'teamleader_timetracking_add', { started_on: '2026-11-01', duration: 3600 });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body).toEqual({ started_on: '2026-11-01', duration: 3600, invoiceable: true });
  });

  it('keeps started_at + ended_at and drops a duplicate duration and started_on (one body per call)', () => {
    expect(TimeTrackingAddSchema.parse({
      started_at: '2026-11-01T09:00:00+01:00', ended_at: '2026-11-01T10:00:00+01:00', duration: 3600, started_on: '2026-11-01',
    })).toEqual({ started_at: '2026-11-01T09:00:00+01:00', ended_at: '2026-11-01T10:00:00+01:00', invoiceable: true });
  });

  it('prefers started_at over started_on when both come with a duration', () => {
    expect(TimeTrackingAddSchema.parse({ started_at: '2026-11-01T09:00:00+01:00', started_on: '2026-11-01', duration: 60 }))
      .toEqual({ started_at: '2026-11-01T09:00:00+01:00', duration: 60, invoiceable: true });
  });

  it('rejects a call without ended_at and without duration, naming both', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, 'teamleader_timetracking_add', { started_at: '2026-11-01T09:00:00+01:00' }))
      .rejects.toThrow(/-32602.*Give ended_at or duration/);
    expect(calls).toHaveLength(0);
  });

  it('rejects started_on + ended_at and a call without any start', () => {
    expect(() => TimeTrackingAddSchema.parse({ started_on: '2026-11-01', ended_at: '2026-11-01T10:00:00+01:00' })).toThrow(/needs started_at/);
    expect(() => TimeTrackingAddSchema.parse({ duration: 60 })).toThrow(/started_at/);
  });
});

describe('timer_current without a running timer', () => {
  it('returns an empty successful result on the Teamleader 404', async () => {
    const { client } = fakeClient(() => { throw new TeamleaderApiError('You have no running timer', 404, []); });
    const res = await callTool(client, 'teamleader_timer_current', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: null, message: 'No timer is running' });
  });

  it('returns the running timer as before', async () => {
    const timer = { id: 'tm-1', started_at: '2026-11-02T09:00:00+01:00' };
    const { client } = fakeClient(() => ({ data: timer }));
    const res = await callTool(client, 'teamleader_timer_current', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: timer });
  });

  it('still reports other errors', async () => {
    const { client } = fakeClient(() => { throw new TeamleaderApiError('Forbidden', 403, []); });
    await expect(callTool(client, 'teamleader_timer_current', {})).rejects.toThrow(/Teamleader 403/);
  });
});

describe('companies_list name', () => {
  it('maps name to term, the field companies.list searches names with', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_companies_list', { name: 'Depends' });
    expect(res.isError).toBeFalsy();
    expect(calls[0]).toMatchObject({ endpoint: 'companies.list', body: { filter: { term: 'Depends' } } });
    expect(calls[0].body.filter).not.toHaveProperty('name');
  });

  it('keeps an explicit term over name', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_companies_list', { name: 'A', term: 'B' });
    expect(calls[0].body.filter).toEqual({ term: 'B' });
  });

  it('describes term as the name search', () => {
    const t = tool('teamleader_companies_list');
    expect(t.description).toContain('term');
    expect(t.inputSchema.properties.name).toBeDefined();
  });
});

describe('projects_list customer', () => {
  it('maps customer_type + customer_id to filter.customers', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_projects_list', { customer_type: 'company', customer_id: COMPANY });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('projects-v2/projects.list');
    expect(calls[0].body.filter).toEqual({ customers: [{ type: 'company', id: COMPANY }] });
  });

  it('accepts customers directly and merges a single customer into it', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_projects_list', {
      customers: [{ type: 'contact', id: CONTACT }], customer_type: 'company', customer_id: COMPANY, status: 'open',
    });
    expect(calls[0].body.filter).toEqual({ status: 'open', customers: [{ type: 'contact', id: CONTACT }, { type: 'company', id: COMPANY }] });
  });

  it('asks for both fields when only one is given', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, 'teamleader_projects_list', { customer_id: COMPANY }))
      .rejects.toThrow(/-32602.*customer_type and customer_id/);
    expect(calls).toHaveLength(0);
  });

  it('offers the customer fields it describes', () => {
    const props = tool('teamleader_projects_list').inputSchema.properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['customer_type', 'customer_id', 'customers', 'term']));
  });
});
