import { describe, it, expect, beforeEach } from 'vitest';
import { createServer } from '../src/server.js';
import { TeamleaderApiError, type TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache, compactList } from '../src/tools/list-output.js';
import { TOOL_SCOPES } from '../src/scopes.js';

const UUID = '55555555-5555-4555-8555-555555555555';

function fakeClient(answers: Record<string, (body: any) => unknown> = {}) {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    const answer = answers[endpoint];
    return answer ? answer(body) : { data: [] };
  };
  const client = { request: handle, create: handle } as unknown as TeamleaderClient;
  return { client, calls };
}

function handlers(client: TeamleaderClient) {
  return (createServer(client) as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>>;
  })._requestHandlers;
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown>) =>
  handlers(client).get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

beforeEach(() => resetPaginationCache());

describe('7. compact output and total for every list tool', () => {
  it('asks for includes=pagination and shows the total in compact text', async () => {
    const { client, calls } = fakeClient({
      'companies.list': () => ({ data: [{ id: UUID, name: 'Acme', status: 'active' }], meta: { matches: 7, page: { size: 20, number: 1 } } }),
    });
    const res = await callTool(client, 'teamleader_companies_list', {});
    expect(calls[0].body.includes).toBe('pagination');
    const text: string = res.content[0].text;
    expect(text).toContain('7 match(es) in total; showing 1');
    expect(text).toContain(`- Acme (id ${UUID})`);
  });

  it('returns raw JSON with full=true and does not pass full to Teamleader', async () => {
    const { client, calls } = fakeClient({ 'contacts.list': () => ({ data: [{ id: UUID, first_name: 'An' }] }) });
    const res = await callTool(client, 'teamleader_contacts_list', { full: true });
    expect(JSON.parse(res.content[0].text).data[0].first_name).toBe('An');
    expect(JSON.stringify(calls[0].body)).not.toContain('full');
  });

  it('retries without the include on a 400 and stops asking for that endpoint', async () => {
    const { client, calls } = fakeClient({
      'tags.list': (body) => {
        if (body?.includes) throw new TeamleaderApiError('includes must be valid', 400, []);
        return { data: [{ tag: 'vip' }] };
      },
    });
    const first = await callTool(client, 'teamleader_tags_list', {});
    expect(first.isError).toBeFalsy();
    expect(first.content[0].text).toContain('gives no total');
    expect(first.content[0].text).toContain('- vip');
    await callTool(client, 'teamleader_tags_list', {});
    expect(calls.map((c) => Boolean(c.body?.includes))).toEqual([true, false, false]);
  });

  it('does not retry or remember a 400 that is not about the include', async () => {
    const { client, calls } = fakeClient({
      'tags.list': () => {
        throw new TeamleaderApiError('filter.term must be a string', 400, []);
      },
    });
    const first = await callTool(client, 'teamleader_tags_list', {});
    expect(first.isError).toBe(true);
    await callTool(client, 'teamleader_tags_list', {});
    expect(calls.map((c) => Boolean(c.body?.includes))).toEqual([true, true]);
  });

  it('adds full to the schema of every list tool', async () => {
    const res = await handlers(fakeClient().client).get('tools/list')!({ method: 'tools/list', params: {} }, {});
    const lists = res.tools.filter((t: any) => t.name.endsWith('_list'));
    expect(lists.length).toBeGreaterThan(30);
    for (const t of lists) expect(t.inputSchema.properties.full, t.name).toBeDefined();
  });

  it('keeps an existing include and appends pagination', async () => {
    const { client, calls } = fakeClient();
    const proxied = (await import('../src/tools/list-output.js')).paginationClient(client);
    await proxied.request('projects.list', { includes: 'custom_fields' });
    expect(calls[0].body.includes).toBe('custom_fields,pagination');
    await proxied.request('projects.info', { id: UUID });
    expect(calls[1].body.includes).toBeUndefined();
  });
});

describe('8. planning tools (read-only)', () => {
  it('reservations_list sends filters and page, compact rows', async () => {
    const { client, calls } = fakeClient({
      'reservations.list': () => ({ data: [{ id: UUID, date: '2026-10-28', duration: { unit: 'minutes', value: 120 }, assignee: { type: 'user', id: UUID }, plannable_item: { type: 'plannableItem', id: UUID } }] }),
    });
    const res = await callTool(client, 'teamleader_reservations_list', { start_date: '2026-10-27', end_date: '2026-10-31', assignees: [{ type: 'user', id: UUID }] });
    expect(calls[0]).toMatchObject({ endpoint: 'reservations.list', body: { filter: { start_date: '2026-10-27', end_date: '2026-10-31', assignees: [{ type: 'user', id: UUID }] }, page: { size: 20, number: 1 } } });
    expect(res.content[0].text).toContain('duration: 120 minutes');
  });

  it('user_availability uses total by default and daily on request', async () => {
    const { client, calls } = fakeClient({
      'userAvailability.total': () => ({ data: [{ user: { type: 'user', id: UUID }, availability: { net_time_available: { unit: 'minutes', value: 2400 }, planned_time: { unit: 'minutes', value: 600 } } }] }),
    });
    const res = await callTool(client, 'teamleader_user_availability', { start_date: '2026-10-27', end_date: '2026-10-31' });
    expect(calls[0]).toMatchObject({ endpoint: 'userAvailability.total', body: { period: { start_date: '2026-10-27', end_date: '2026-10-31' } } });
    expect(res.content[0].text).toContain('net: 2400 minutes | planned: 600 minutes');
    await callTool(client, 'teamleader_user_availability', { start_date: '2026-10-27', end_date: '2026-10-31', mode: 'daily' });
    expect(calls[1].endpoint).toBe('userAvailability.daily');
  });

  it('user_days_off_list, closing_days_list, plannable_items_list and day_off_types_list call the right endpoints', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_user_days_off_list', { user_id: UUID, starts_after: '2026-01-01' });
    await callTool(client, 'teamleader_closing_days_list', { date_after: '2026-01-01' });
    await callTool(client, 'teamleader_plannable_items_list', { types: ['task'] });
    await callTool(client, 'teamleader_day_off_types_list', {});
    expect(calls.map((c) => c.endpoint)).toEqual(['users.listDaysOff', 'closingDays.list', 'plannableItems.list', 'dayOffTypes.list']);
    expect(calls[0].body).toMatchObject({ id: UUID, filter: { starts_after: '2026-01-01' } });
    expect(calls[1].body.filter).toEqual({ date_after: '2026-01-01' });
  });

  it('all planning tools are read scopes', () => {
    for (const t of ['teamleader_plannable_items_list', 'teamleader_reservations_list', 'teamleader_user_availability', 'teamleader_user_days_off_list', 'teamleader_closing_days_list', 'teamleader_day_off_types_list']) {
      expect((TOOL_SCOPES as any)[t]?.mode, t).toBe('read');
    }
  });

  it('compactList leaves non-list results as JSON', () => {
    expect(compactList({ data: { id: UUID } })).toContain('"id"');
  });
});

describe('compact labels', () => {
  it('uses the description of a time entry, not its subject object', () => {
    const text = compactList({
      data: [{ id: 't1', subject: { type: 'company', id: 'c1' }, description: 'Fix login\nsecond line', user: { type: 'user', id: 'u1' } }],
    });
    expect(text).toContain('- Fix login (id t1)');
    expect(text).not.toContain('[object Object]');
  });

  it('labels a draft invoice without a number by its invoicee', () => {
    const text = compactList({
      data: [{ id: 'i1', invoice_number: null, status: 'draft', invoicee: { name: 'Acme', customer: { type: 'company', id: 'c1' } } }],
    });
    expect(text).toContain('- Draft for Acme (id i1)');
  });

  it('keeps the invoice number as label when there is one', () => {
    const text = compactList({ data: [{ id: 'i2', invoice_number: '2026 / 12', status: 'outstanding', invoicee: { name: 'Acme' } }] });
    expect(text).toContain('- 2026 / 12 (id i2)');
  });
});
