import { describe, it, expect } from 'vitest';
import { createServer } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';

const DEAL = '11111111-1111-4111-8111-111111111111';
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '33333333-3333-4333-8333-333333333333';
const KELLY = '44444444-4444-4444-8444-444444444444';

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

async function toolSchema(name: string) {
  const server = createServer(fakeClient().client);
  const handler = (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>>;
  })._requestHandlers.get('tools/list')!;
  const res = await handler({ method: 'tools/list', params: {} }, {});
  return res.tools.find((t: any) => t.name === name);
}

const dealInfo = () => ({ data: { id: DEAL, lead: { customer: { type: 'company', id: COMPANY }, contact_person: null } } });

describe('deal contact person', () => {
  it('exposes contact_person_id on deal_create and deal_update', async () => {
    expect((await toolSchema('teamleader_deal_create')).inputSchema.properties.contact_person_id).toBeDefined();
    const update = (await toolSchema('teamleader_deal_update')).inputSchema.properties;
    expect(update.contact_person_id).toBeDefined();
    expect(update.customer_type).toBeDefined();
    expect(update.customer_id).toBeDefined();
  });

  it('sends lead.contact_person_id on create', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_deal_create', { title: 't', customer_type: 'company', customer_id: COMPANY, contact_person_id: KELLY });
    const create = calls.find((c) => c.endpoint === 'deals.create')!;
    expect(create.body.lead).toEqual({ customer: { type: 'company', id: COMPANY }, contact_person_id: KELLY });
  });

  it('leaves contact_person_id out on create when not given', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_deal_create', { title: 't', customer_type: 'company', customer_id: COMPANY });
    expect(calls.find((c) => c.endpoint === 'deals.create')!.body.lead).toEqual({ customer: { type: 'company', id: COMPANY } });
  });

  it('keeps the current customer when only the contact person changes', async () => {
    const { client, calls } = fakeClient({ 'deals.info': dealInfo });
    await callTool(client, 'teamleader_deal_update', { id: DEAL, contact_person_id: KELLY });
    expect(calls.map((c) => c.endpoint)).toEqual(['deals.info', 'deals.update']);
    expect(calls[1].body).toEqual({ id: DEAL, lead: { customer: { type: 'company', id: COMPANY }, contact_person_id: KELLY } });
  });

  it('uses the given customer without a deals.info lookup', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_deal_update', { id: DEAL, customer_type: 'company', customer_id: OTHER_COMPANY, contact_person_id: KELLY });
    expect(calls.map((c) => c.endpoint)).toEqual(['deals.update']);
    expect(calls[0].body.lead).toEqual({ customer: { type: 'company', id: OTHER_COMPANY }, contact_person_id: KELLY });
  });

  it('does not send a lead when no customer or contact person is given', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_deal_update', { id: DEAL, title: 'x' });
    expect(calls.map((c) => c.endpoint)).toEqual(['deals.update']);
    expect(calls[0].body.lead).toBeUndefined();
  });

  it('refuses half a customer', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_deal_update', { id: DEAL, customer_id: OTHER_COMPANY }).catch((e: unknown) => e);
    expect(res instanceof Error ? res.message : JSON.stringify(res)).toMatch(/customer_type and customer_id together/);
    expect(calls.find((c) => c.endpoint === 'deals.update')).toBeUndefined();
  });
});
