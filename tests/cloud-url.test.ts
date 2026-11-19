import { describe, it, expect } from 'vitest';
import { createServer } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { TeamleaderClient as RealClient, TeamleaderApiError } from '../src/client/teamleader.js';
import { getCloudUrl } from '../src/tools/cloud-platforms.js';
import { TOOL_SCOPES, filterToolsByScopes, permits } from '../src/scopes.js';

const QUOTATION = '2a8be124-0000-4000-8000-000000000001';
const URL = 'https://teamleader.cloud/eyJ0eXAiOiJKV1QifQ.payload.sig/';

function fakeClient(answers: Record<string, (body: any) => unknown> = {}) {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    const answer = answers[endpoint];
    return answer ? answer(body) : { data: { url: URL } };
  };
  const client = { request: handle, create: handle } as unknown as TeamleaderClient;
  return { client, calls };
}

function handler(client: TeamleaderClient, method: 'tools/call' | 'tools/list') {
  const server = createServer(client);
  return (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>>;
  })._requestHandlers.get(method)!;
}

async function callTool(client: TeamleaderClient, args: Record<string, unknown>) {
  return handler(client, 'tools/call')(
    { method: 'tools/call', params: { name: 'teamleader_cloud_url', arguments: args } },
    { requestId: 1 }
  );
}

async function listTools() {
  const res = await handler(fakeClient().client, 'tools/list')({ method: 'tools/list', params: {} }, {});
  return res.tools as Array<{ name: string; description: string; inputSchema: any }>;
}

describe('teamleader_cloud_url', () => {
  it('posts type and id to cloudPlatforms.url and returns url, type and id', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, { type: 'quotation', id: QUOTATION });
    expect(res.isError).toBeFalsy();
    expect(calls).toEqual([{ endpoint: 'cloudPlatforms.url', body: { type: 'quotation', id: QUOTATION } }]);
    expect(JSON.parse(res.content[0].text)).toEqual({ type: 'quotation', id: QUOTATION, url: URL });
  });

  it.each(['invoice', 'ticket'])('accepts type %s', async (type) => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, { type, id: QUOTATION });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body).toEqual({ type, id: QUOTATION });
  });

  it('rejects an unknown type without calling Teamleader', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, { type: 'deal', id: QUOTATION })).rejects.toThrow(/Validation error.*type/);
    expect(calls).toHaveLength(0);
  });

  it('rejects a missing or non-uuid id without calling Teamleader', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, { type: 'invoice' })).rejects.toThrow(/Validation error.*id/);
    await expect(callTool(client, { type: 'invoice', id: '123' })).rejects.toThrow(/Validation error.*id/);
    expect(calls).toHaveLength(0);
  });

  it('rejects unknown fields', async () => {
    const { client, calls } = fakeClient();
    await expect(callTool(client, { type: 'invoice', id: QUOTATION, web_url: true })).rejects.toThrow(/web_url.*Allowed keys: type, id/);
    expect(calls).toHaveLength(0);
  });

  it('surfaces a Teamleader error, for example a quotation not available on CloudSign', async () => {
    const { client } = fakeClient({
      'cloudPlatforms.url': () => {
        throw new TeamleaderApiError('Quotation is not available on the cloud platform', 400, [
          { status: 400, title: 'Quotation is not available on the cloud platform' },
        ] as any);
      },
    });
    const res = await callTool(client, { type: 'quotation', id: QUOTATION });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not available/);
  });

  it('calls the real HTTP client with a POST to /cloudPlatforms.url', async () => {
    const seen: Array<{ url: string; init: any }> = [];
    const fetchMock = async (url: string, init: any) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ data: { url: URL } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const client = new RealClient({ accessToken: 'test-token', fetch: fetchMock as unknown as typeof fetch });
    const result = await getCloudUrl(client, { type: 'invoice', id: QUOTATION });
    expect(result).toEqual({ type: 'invoice', id: QUOTATION, url: URL });
    expect(seen[0].url).toMatch(/\/cloudPlatforms\.url$/);
    expect(seen[0].init.method).toBe('POST');
    expect(JSON.parse(seen[0].init.body)).toEqual({ type: 'invoice', id: QUOTATION });
  });

  it('is listed with a required type enum and id, and explains it is not web_url', async () => {
    const tool = (await listTools()).find((t) => t.name === 'teamleader_cloud_url')!;
    expect(tool).toBeDefined();
    expect(tool.inputSchema.required).toEqual(['type', 'id']);
    expect(tool.inputSchema.properties.type.enum).toEqual(['invoice', 'quotation', 'ticket']);
    expect(tool.description).toMatch(/CloudSign/);
    expect(tool.description).toMatch(/web_url/);
    expect(tool.description).toMatch(/same deal/);
  });

  it('is pointed to from quotation_info and invoice_info', async () => {
    const tools = await listTools();
    for (const name of ['teamleader_quotation_info', 'teamleader_invoice_info']) {
      expect(tools.find((t) => t.name === name)!.description).toMatch(/teamleader_cloud_url/);
    }
  });

  it('is a billing read tool for scope filtering', () => {
    expect(TOOL_SCOPES.teamleader_cloud_url).toEqual({ group: 'billing', mode: 'read' });
    expect(permits(['tl:billing.read'], 'teamleader_cloud_url').ok).toBe(true);
    expect(permits(['tl:crm.write'], 'teamleader_cloud_url').ok).toBe(false);
    const visible = filterToolsByScopes([{ name: 'teamleader_cloud_url' }], ['tl:crm.read'], null);
    expect(visible).toHaveLength(0);
  });
});
