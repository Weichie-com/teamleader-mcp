import { describe, it, expect, beforeEach } from 'vitest';
import { z } from 'zod';
import { createServer } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache } from '../src/tools/list-output.js';
import { formatZodError } from '../src/tools/validators.js';
import { normalizeListArgs } from '../src/tools/filter-alias.js';

// Prod logs 13/11/2026 (tenant Nationaal Duurzaam Beheer): deals_list rejected a
// Teamleader-API-style "filter" object 14 times in a row, and "Required" errors
// on contact_info and deal_info did not say which field was missing.

const COMPANY = 'f29abf48-337d-44b4-aad4-585f5277a456';
const PHASE = '1106f231-0464-41b7-8b0b-19451af81afe';

function fakeClient() {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return { data: [], meta: { matches: 0 } };
  };
  return { client: { request: handle, create: handle } as unknown as TeamleaderClient, calls };
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown> | undefined) =>
  (createServer(client) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected the call to fail');
}

beforeEach(() => resetPaginationCache());

describe('deals_list filter alias', () => {
  it('maps a Teamleader-style filter object onto the flat arguments', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_deals_list', {
      filter: { status: ['open'], customer: { type: 'company', id: COMPANY }, phase_id: PHASE },
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('deals.list');
    expect(calls[0].body.filter).toEqual({ status: ['open'], customer: { type: 'company', id: COMPANY }, phase_id: PHASE });
  });

  it('maps page and sort objects too', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_deals_list', {
      filter: { status: ['won'] }, page: { size: 50, number: 2 }, sort: [{ field: 'created_at', order: 'desc' }],
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body.page).toEqual({ size: 50, number: 2 });
    expect(calls[0].body.sort).toEqual([{ field: 'created_at', order: 'desc' }]);
  });

  it('rejects an unknown filter key with the list of allowed keys', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter: { status: ['open'], value_from: 1000 } }));
    expect(message).toMatch(/-32602/);
    expect(message).toContain("filter: unrecognized key(s) 'value_from'");
    expect(message).toMatch(/Allowed filter keys: .*status.*customer_type.*customer/);
    expect(message).not.toMatch(/Allowed filter keys:.*page_size/);
    expect(calls).toHaveLength(0);
  });

  it('rejects a filter value that conflicts with the same top-level argument', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { status: ['won'], filter: { status: ['open'] } }));
    expect(message).toContain('filter.status conflicts with the top-level argument status');
  });

  it('rejects a malformed filter.customer', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter: { customer: COMPANY } }));
    expect(message).toContain('filter.customer: expected { type');
  });

  it('works on other list tools with the same pattern (contacts_list)', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_contacts_list', { filter: { term: 'Jan' } });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('contacts.list');
    expect(calls[0].body.filter).toMatchObject({ term: 'Jan' });
  });

  it('leaves tools that declare their own filter property alone', () => {
    const args = { filter: { anything: true } };
    expect(normalizeListArgs('x_list', { filter: {} }, args)).toBe(args);
  });
});

describe('validation errors name the field path', () => {
  it('contact_info without id says id is required', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_contact_info', {}));
    expect(message).toMatch(/-32602/);
    expect(message).toContain('Validation error: id: Required (expected string)');
    expect(calls).toHaveLength(0);
  });

  it('deal_info with a bad id names the field', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deal_info', { id: 'not-a-uuid' }));
    expect(message).toContain('Validation error: id: Invalid uuid');
  });

  it('deal_move names phase_id', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deal_move', { id: COMPANY }));
    expect(message).toContain('phase_id: Required');
  });

  it('unrecognized top-level keys list the tool\'s allowed keys', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { pipeline: 'x' }));
    expect(message).toContain("input: unrecognized key(s) 'pipeline'. Allowed keys: term, purchase_order_number, full, status");
  });

  it('formatZodError lists allowed keys for nested unrecognized keys', () => {
    const schema = z.object({ currency: z.object({ code: z.string() }).strict() });
    const result = schema.safeParse({ currency: { code: 'EUR', rate: 1 } });
    const message = formatZodError((result as z.SafeParseError<unknown>).error, {
      inputSchema: { properties: { currency: { properties: { code: {}, exchange_rate: {} } } } },
    });
    expect(message).toBe("currency: unrecognized key(s) 'rate'. Allowed keys in currency: code, exchange_rate.");
  });

  it('formatZodError never returns a message without a field label', () => {
    const result = z.string().safeParse(undefined);
    expect(formatZodError((result as z.SafeParseError<unknown>).error)).toBe('input: Required (expected string)');
  });
});

// Claude Code serializes arguments that are not in the advertised schema as
// strings, so "filter" arrived as '{"status":["open"]}' and was rejected.
describe('filter, page and sort as JSON strings', () => {
  it('maps a stringified filter on deals_list', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_deals_list', {
      filter: JSON.stringify({ status: ['open'], customer: { type: 'company', id: COMPANY }, phase_id: PHASE }),
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('deals.list');
    expect(calls[0].body.filter).toEqual({ status: ['open'], customer: { type: 'company', id: COMPANY }, phase_id: PHASE });
  });

  it('maps a stringified filter on contacts_list', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_contacts_list', { filter: '{"term":"Jansen"}' });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('contacts.list');
    expect(calls[0].body.filter).toMatchObject({ term: 'Jansen' });
  });

  it('maps stringified page and sort', async () => {
    const { client, calls } = fakeClient();
    const res = await callTool(client, 'teamleader_deals_list', {
      filter: '{"status":["won"]}', page: '{"size":50,"number":2}', sort: '[{"field":"created_at","order":"desc"}]',
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].body.page).toEqual({ size: 50, number: 2 });
    expect(calls[0].body.sort).toEqual([{ field: 'created_at', order: 'desc' }]);
  });

  it('rejects an invalid JSON string with the clear error', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter: '{status: open' }));
    expect(message).toMatch(/-32602/);
    expect(message).toContain('filter: expected an object or a JSON string of an object, got string');
    expect(message).toContain('Allowed filter keys for teamleader_deals_list');
    expect(calls).toHaveLength(0);
  });

  it('rejects a JSON string of an array', async () => {
    const { client, calls } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter: '[{"status":["open"]}]' }));
    expect(message).toContain('filter: expected an object or a JSON string of an object, got array');
    expect(calls).toHaveLength(0);
  });

  it('rejects a JSON string of null or a scalar', async () => {
    const { client } = fakeClient();
    for (const filter of ['null', '42', '"open"']) {
      const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter }));
      expect(message).toContain('filter: expected an object or a JSON string of an object, got string');
    }
  });

  it('rejects an oversized string before parsing', async () => {
    const { client, calls } = fakeClient();
    const filter = JSON.stringify({ term: 'x'.repeat(11 * 1024) });
    const message = await errorOf(callTool(client, 'teamleader_contacts_list', { filter }));
    expect(message).toMatch(/filter: JSON string is too long \(\d+ characters, max 10240\)/);
    expect(calls).toHaveLength(0);
  });

  it('still validates keys inside a stringified filter', async () => {
    const { client } = fakeClient();
    const message = await errorOf(callTool(client, 'teamleader_deals_list', { filter: '{"value_from":1000}' }));
    expect(message).toContain("filter: unrecognized key(s) 'value_from'");
  });

  it('leaves a tool that declares filter itself untouched', () => {
    const args = { filter: '{"a":1}' };
    expect(normalizeListArgs('x', { filter: { type: 'string' } }, args)).toBe(args);
  });
});
