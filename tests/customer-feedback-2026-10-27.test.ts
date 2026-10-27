import { describe, it, expect } from 'vitest';
import { createServer } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { coerceCustomFieldValue, compactDeals } from '../src/tools/deals.js';

const DEAL = '11111111-1111-4111-8111-111111111111';
const CF_BOOL = '22222222-2222-4222-8222-222222222222';
const CF_TEXT = '33333333-3333-4333-8333-333333333333';
const CF_NUM = '44444444-4444-4444-8444-444444444444';
const UUID = '55555555-5555-4555-8555-555555555555';

/** Records every request and answers per endpoint. */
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

async function callTool(client: TeamleaderClient, name: string, args: Record<string, unknown>) {
  const server = createServer(client);
  const handler = (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>>;
  })._requestHandlers.get('tools/call')!;
  return handler({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });
}

function toolSchema(name: string) {
  const server = createServer(fakeClient().client);
  const handler = (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>>;
  })._requestHandlers.get('tools/list')!;
  return handler({ method: 'tools/list', params: {} }, {}).then((r: any) => r.tools.find((t: any) => t.name === name));
}

const dealInfo = () => ({
  data: {
    id: DEAL,
    custom_fields: [
      { definition: { type: 'customFieldDefinition', id: CF_BOOL }, value: false },
      { definition: { type: 'customFieldDefinition', id: CF_TEXT }, value: 'keep me' },
      { definition: { type: 'customFieldDefinition', id: CF_NUM }, value: 3 },
    ],
  },
});
const defs = () => ({ data: [{ id: CF_BOOL, type: 'boolean' }, { id: CF_TEXT, type: 'single_line' }, { id: CF_NUM, type: 'number' }] });

describe('1. deal_update custom fields', () => {
  it('merges the change into the current values so nothing is cleared', async () => {
    const { client, calls } = fakeClient({ 'deals.info': dealInfo, 'customFieldDefinitions.list': defs });
    await callTool(client, 'teamleader_deal_update', { id: DEAL, custom_fields: [{ id: CF_BOOL, value: 'true' }] });
    const update = calls.find((c) => c.endpoint === 'deals.update')!;
    expect(update.body.custom_fields).toEqual([
      { id: CF_BOOL, value: true },
      { id: CF_TEXT, value: 'keep me' },
      { id: CF_NUM, value: 3 },
    ]);
  });

  it('accepts real booleans without a definitions lookup', async () => {
    const { client, calls } = fakeClient({ 'deals.info': dealInfo });
    await callTool(client, 'teamleader_deal_update', { id: DEAL, custom_fields: [{ id: CF_BOOL, value: true }] });
    expect(calls.map((c) => c.endpoint)).toEqual(['deals.info', 'deals.update']);
    expect(calls[1].body.custom_fields[0]).toEqual({ id: CF_BOOL, value: true });
  });

  it('does not touch custom fields when none are sent', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_deal_update', { id: DEAL, title: 'x' });
    expect(calls.map((c) => c.endpoint)).toEqual(['deals.update']);
    expect(calls[0].body.custom_fields).toBeUndefined();
  });

  it('coerces boolean and number strings by field type', () => {
    expect(coerceCustomFieldValue('boolean', 'false')).toBe(false);
    expect(coerceCustomFieldValue('boolean', 'TRUE')).toBe(true);
    expect(coerceCustomFieldValue('money', '1500.50')).toBe(1500.5);
    expect(coerceCustomFieldValue('boolean', true)).toBe(true);
    expect(() => coerceCustomFieldValue('boolean', 'yes please')).toThrow();
    expect(coerceCustomFieldValue('number', '12.5')).toBe(12.5);
    expect(coerceCustomFieldValue('single_line', 'true')).toBe('true');
  });

  it('documents boolean in the JSON schema of custom field values', async () => {
    const tool = await toolSchema('teamleader_deal_update');
    const value = tool.inputSchema.properties.custom_fields.items.properties.value;
    expect(value.oneOf).toContainEqual({ type: 'boolean' });
  });
});

describe('2. purchase order number', () => {
  it('sends purchase_order_number on create and update', async () => {
    const { client, calls } = fakeClient({ 'deals.create': () => ({ data: { id: DEAL } }) });
    await callTool(client, 'teamleader_deal_create', { title: 't', customer_type: 'company', customer_id: UUID, purchase_order_number: 'WV-2026/0123' });
    await callTool(client, 'teamleader_deal_update', { id: DEAL, purchase_order_number: 'WV-2026/0124' });
    expect(calls.find((c) => c.endpoint === 'deals.create')!.body.purchase_order_number).toBe('WV-2026/0123');
    expect(calls.find((c) => c.endpoint === 'deals.update')!.body.purchase_order_number).toBe('WV-2026/0124');
  });

  it('matches PO numbers client-side, case-insensitive, and never sends the PO as filter', async () => {
    const deals = [
      { id: DEAL, title: 'A', status: 'open', purchase_order_number: 'wv-2026/0123' },
      { id: UUID, title: 'B', status: 'open', purchase_order_number: null },
    ];
    const { client, calls } = fakeClient({ 'deals.list': () => ({ data: deals, meta: { matches: 2, page: { size: 100, number: 1 } } }) });
    const res = await callTool(client, 'teamleader_deals_list', { purchase_order_number: 'WV-2026/0123', status: ['open'] });
    expect(calls).toHaveLength(1);
    expect(calls[0].body.filter).toEqual({ status: ['open'] });
    expect(calls[0].body.includes).toBe('pagination');
    expect(res.content[0].text).toContain('PO match on all matching deals');
    expect(res.content[0].text).toContain('- A');
    expect(res.content[0].text).not.toContain('- B');
  });
});

describe('3. task_update links', () => {
  it('passes deal_id, work_type_id and estimated duration', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_task_update', { id: UUID, deal_id: DEAL, work_type_id: CF_BOOL, estimated_duration_minutes: 30 });
    expect(calls[0]).toEqual({
      endpoint: 'tasks.update',
      body: { id: UUID, deal_id: DEAL, work_type_id: CF_BOOL, estimated_duration: { unit: 'min', value: 30 } },
    });
  });
});

describe('4. contacts', () => {
  const address = { type: 'primary', address: { line_1: 'Dok Noord 3A', postal_code: '9000', city: 'Gent', country: 'BE' } };
  it('sends addresses and remarks on create and update', async () => {
    const { client, calls } = fakeClient({ 'contacts.add': () => ({ data: { id: UUID } }) });
    await callTool(client, 'teamleader_contact_create', { first_name: 'A', last_name: 'B', addresses: [address], remarks: 'Met at expo' });
    await callTool(client, 'teamleader_contact_update', { id: UUID, addresses: [address], remarks: '' });
    expect(calls[0].body).toMatchObject({ addresses: [address], remarks: 'Met at expo' });
    expect(calls[1].body).toMatchObject({ id: UUID, addresses: [address], remarks: '' });
  });

  it('rejects an address without country', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_contact_update', { id: UUID, addresses: [{ type: 'primary', address: { line_1: 'x', postal_code: '1', city: 'y' } }] }).catch((e: unknown) => e);
    expect(calls).toHaveLength(0);
    expect(res).toBeTruthy();
  });

  it('tags and untags', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_contact_tag', { id: UUID, tags: ['vip'] });
    await callTool(client, 'teamleader_contact_untag', { id: UUID, tags: ['vip'] });
    expect(calls).toEqual([
      { endpoint: 'contacts.tag', body: { id: UUID, tags: ['vip'] } },
      { endpoint: 'contacts.untag', body: { id: UUID, tags: ['vip'] } },
    ]);
  });
});

describe('5. lookup lists', () => {
  it.each([
    ['teamleader_deal_sources_list', 'dealSources.list', { term: 'web' }, { filter: { term: 'web' } }],
    ['teamleader_work_types_list', 'workTypes.list', { ids: [UUID] }, { filter: { ids: [UUID] } }],
    ['teamleader_activity_types_list', 'activityTypes.list', { term: 'ignored' }, {}],
    ['teamleader_call_outcomes_list', 'callOutcomes.list', { ids: [UUID] }, {}],
  ])('%s calls %s', async (tool, endpoint, args, extra) => {
    const { client, calls } = fakeClient();
    await callTool(client, tool, args);
    expect(calls[0]).toEqual({ endpoint, body: { page: { size: 100, number: 1 }, ...extra, includes: 'pagination' } });
  });
});

describe('7. compact deals list', () => {
  it('returns about 5 lines per deal plus the total by default', async () => {
    const { client, calls } = fakeClient({
      'deals.list': () => ({ data: [{ id: DEAL, title: 'A', reference: '1', status: 'open', purchase_order_number: 'WV-2026/0001' }], meta: { matches: 42, page: { size: 20, number: 1 } } }),
    });
    const res = await callTool(client, 'teamleader_deals_list', {});
    expect(calls[0].body.includes).toBe('pagination');
    const text: string = res.content[0].text;
    expect(text.split('\n')[0]).toContain('42 deal(s) match in total');
    expect(text.split('\n')).toHaveLength(6);
    expect(text).toContain('PO: WV-2026/0001');
  });

  it('returns raw JSON with full=true', async () => {
    const { client } = fakeClient({ 'deals.list': () => ({ data: [], meta: { matches: 0 } }) });
    const res = await callTool(client, 'teamleader_deals_list', { full: true });
    expect(JSON.parse(res.content[0].text)).toEqual({ data: [], meta: { matches: 0 } });
  });

  it('compactDeals copes without meta', () => {
    expect(compactDeals({ data: [] })).toContain('Showing 0 deal(s)');
  });
});
