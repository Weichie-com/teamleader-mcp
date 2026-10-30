import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { createServer } from '../src/server.js';
import { formatZodError } from '../src/tools/validators.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';

const ID = '11111111-1111-4111-8111-111111111111';
const COMPANY = '22222222-2222-4222-8222-222222222222';
const DEPARTMENT = '33333333-3333-4333-8333-333333333333';
const TAX_RATE = '44444444-4444-4444-8444-444444444444';
const DEAL = '55555555-5555-4555-8555-555555555555';
const FIELD = '66666666-6666-4666-8666-666666666666';
const TEMPLATE = '77777777-7777-4777-8777-777777777777';

function fakeClient() {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return { data: { id: ID, type: 'invoice' } };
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

// Runs a tool that must be rejected: returns the message the model sees and
// checks that nothing reached Teamleader.
async function rejected(name: string, args: Record<string, unknown>): Promise<string> {
  const { client, calls } = fakeClient();
  let message: string | undefined;
  try {
    const result = await callTool(client, name, args);
    if (result?.isError) message = result.content.map((c: any) => c.text).join('\n');
  } catch (error) {
    message = (error as Error).message;
  }
  expect(calls).toEqual([]);
  if (message === undefined) throw new Error(`expected ${name} to be rejected`);
  expect(message).toContain('Validation error');
  return message;
}

async function accepted(name: string, args: Record<string, unknown>) {
  const { client, calls } = fakeClient();
  const result = await callTool(client, name, args);
  expect(result?.isError).toBeFalsy();
  expect(calls).toHaveLength(1);
  return calls[0];
}

const lines = (discount?: Record<string, unknown>) => [
  {
    line_items: [
      {
        quantity: 1,
        description: 'Hosting',
        unit_price: { amount: 100, tax: 'excluding' },
        tax_rate_id: TAX_RATE,
        ...(discount ? { discount } : {}),
      },
    ],
  },
];

const invoiceDraft = (extra: Record<string, unknown> = {}) => ({
  customer_type: 'company',
  customer_id: COMPANY,
  department_id: DEPARTMENT,
  payment_term_type: 'after_invoice_date',
  payment_term_days: 30,
  grouped_lines: lines(),
  ...extra,
});

const subscriptionCreate = (extra: Record<string, unknown> = {}) => ({
  title: 'Hosting',
  invoicee: { customer: { type: 'company', id: COMPANY } },
  department_id: DEPARTMENT,
  payment_term: { type: 'cash' },
  grouped_lines: lines(),
  starts_on: '2026-11-01',
  billing_cycle: { periodicity: { unit: 'month', period: 1 }, days_in_advance: 0 },
  ...extra,
});

// Every tool that takes lines, with a valid base input.
const lineTools = [
  { name: 'teamleader_invoice_draft', args: (extra: Record<string, unknown>) => invoiceDraft(extra) },
  { name: 'teamleader_invoice_update', args: (extra: Record<string, unknown>) => ({ id: ID, ...extra }) },
  { name: 'teamleader_subscription_create', args: (extra: Record<string, unknown>) => subscriptionCreate(extra) },
  { name: 'teamleader_subscription_update', args: (extra: Record<string, unknown>) => ({ id: ID, ...extra }) },
];

describe('line discounts on invoices and subscriptions', () => {
  for (const tool of lineTools) {
    describe(tool.name, () => {
      it.each([0, 15.5, 100])('accepts a %s%% line discount', async (value) => {
        const call = await accepted(tool.name, tool.args({ grouped_lines: lines({ type: 'percentage', value }) }));
        expect(call.body.grouped_lines[0].line_items[0].discount).toEqual({ type: 'percentage', value });
      });

      it.each([-5, 100.01, 150])('rejects a %s line discount before calling Teamleader', async (value) => {
        const message = await rejected(tool.name, tool.args({ grouped_lines: lines({ type: 'percentage', value }) }));
        expect(message).toMatch(new RegExp(`Line discount value must be a percentage between 0 and 100, got ${value}.*negative unit_price`));
        expect(message).toContain('grouped_lines.0.line_items.0.discount.value');
      });

      it('rejects a fixed-amount line discount', async () => {
        const message = await rejected(tool.name, tool.args({ grouped_lines: lines({ type: 'amount', value: 50 }) }));
        expect(message).toMatch(/Line discount type must be "percentage"/);
      });

      it('rejects a line discount without a value', async () => {
        const message = await rejected(tool.name, tool.args({ grouped_lines: lines({ type: 'percentage' }) }));
        expect(message).toContain('grouped_lines.0.line_items.0.discount.value: Required');
      });

      it('lists the line discount as percentage 0 to 100 in the tool schema', async () => {
        const schema = await toolSchema(tool.name);
        const discount = schema.inputSchema.properties.grouped_lines.items.properties.line_items.items.properties.discount;
        expect(discount.properties.type.enum).toEqual(['percentage']);
        expect(discount.properties.value.minimum).toBe(0);
        expect(discount.properties.value.maximum).toBe(100);
      });
    });
  }
});

describe('invoice-level discounts', () => {
  const invoiceTools = [
    { name: 'teamleader_invoice_draft', args: (extra: Record<string, unknown>) => invoiceDraft(extra) },
    { name: 'teamleader_invoice_update', args: (extra: Record<string, unknown>) => ({ id: ID, ...extra }) },
  ];

  for (const tool of invoiceTools) {
    describe(tool.name, () => {
      it('sends a percentage discount, description optional', async () => {
        const call = await accepted(tool.name, tool.args({ discounts: [{ type: 'percentage', value: 10 }] }));
        expect(call.body.discounts).toEqual([{ type: 'percentage', value: 10 }]);
      });

      it('rejects type amount, Teamleader does not support it', async () => {
        const message = await rejected(tool.name, tool.args({ discounts: [{ type: 'amount', value: 50, description: 'Fixed' }] }));
        expect(message).toMatch(/Invoice discount type must be "percentage".*negative unit_price/);
      });

      it.each([-1, 250])('rejects a %s invoice discount', async (value) => {
        const message = await rejected(tool.name, tool.args({ discounts: [{ type: 'percentage', value }] }));
        expect(message).toMatch(new RegExp(`Invoice discount value must be a percentage between 0 and 100, got ${value}`));
      });

      it('no longer offers type amount in the tool schema', async () => {
        const schema = await toolSchema(tool.name);
        expect(schema.inputSchema.properties.discounts.items.properties.type.enum).toEqual(['percentage']);
      });
    });
  }
});

describe('date fields', () => {
  const badDates = ['P30D', '2026-02-30', '2026-13-01', '2026-11-29T00:00:00Z', '29/11/2026', ''];

  const dateCases = [
    { tool: 'teamleader_invoice_draft', field: 'invoice_date', args: (value: unknown) => invoiceDraft({ invoice_date: value }) },
    { tool: 'teamleader_invoice_draft', field: 'delivery_date', args: (value: unknown) => invoiceDraft({ delivery_date: value }) },
    { tool: 'teamleader_invoice_update', field: 'invoice_date', args: (value: unknown) => ({ id: ID, invoice_date: value }) },
    { tool: 'teamleader_invoice_update', field: 'delivery_date', args: (value: unknown) => ({ id: ID, delivery_date: value }) },
    { tool: 'teamleader_subscription_create', field: 'starts_on', args: (value: unknown) => subscriptionCreate({ starts_on: value }) },
    { tool: 'teamleader_subscription_create', field: 'next_renewal_date', args: (value: unknown) => subscriptionCreate({ next_renewal_date: value }) },
    { tool: 'teamleader_subscription_update', field: 'next_renewal_date', args: (value: unknown) => ({ id: ID, next_renewal_date: value }) },
  ];

  for (const c of dateCases) {
    describe(`${c.tool} ${c.field}`, () => {
      it('accepts a real date and sends it unchanged', async () => {
        const call = await accepted(c.tool, c.args('2028-02-29'));
        expect(call.body[c.field]).toBe('2028-02-29');
      });

      it.each(badDates)('rejects %j before calling Teamleader', async (value) => {
        const message = await rejected(c.tool, c.args(value));
        expect(message).toContain(`${c.field} must be a date in YYYY-MM-DD format`);
        expect(message).toContain(`got "${value}"`);
      });
    });
  }

  it('delivery_date may be null on invoice_update', async () => {
    const call = await accepted('teamleader_invoice_update', { id: ID, delivery_date: null });
    expect(call.body).toEqual({ id: ID, delivery_date: null });
  });
});

describe('partial updates', () => {
  it('quotation_update with only text sends only the text', async () => {
    const call = await accepted('teamleader_quotation_update', { id: ID, text: 'New intro' });
    expect(call.endpoint).toBe('quotations.update');
    expect(call.body).toEqual({ id: ID, text: 'New intro' });
  });

  it('quotation_update with only an expiry sends only the expiry', async () => {
    const call = await accepted('teamleader_quotation_update', { id: ID, expiry: { expires_after: '2026-11-29', action_after_expiry: 'lock' } });
    expect(call.body).toEqual({ id: ID, expiry: { expires_after: '2026-11-29', action_after_expiry: 'lock' } });
  });

  it('quotation_update with only lines still validates the line discount', async () => {
    const message = await rejected('teamleader_quotation_update', { id: ID, grouped_lines: lines({ type: 'percentage', value: 120 }) });
    expect(message).toMatch(/Line discount value must be a percentage between 0 and 100, got 120/);
  });

  it('quotation_update names the field on a bad expiry action', async () => {
    const message = await rejected('teamleader_quotation_update', { id: ID, expiry: { expires_after: null, action_after_expiry: 'delete' } });
    expect(message).toContain('expiry.action_after_expiry: Invalid enum value');
  });

  it('invoice_update with only a note sends only the note', async () => {
    const call = await accepted('teamleader_invoice_update', { id: ID, note: 'Thanks' });
    expect(call.body).toEqual({ id: ID, note: 'Thanks' });
  });

  it('invoice_update forwards discounts, custom_fields and document_template_id', async () => {
    const call = await accepted('teamleader_invoice_update', {
      id: ID,
      discounts: [{ type: 'percentage', value: 5, description: 'Loyalty' }],
      custom_fields: [{ id: FIELD, value: 'x' }],
      document_template_id: TEMPLATE,
    });
    expect(call.body).toEqual({
      id: ID,
      discounts: [{ type: 'percentage', value: 5, description: 'Loyalty' }],
      custom_fields: [{ id: FIELD, value: 'x' }],
      document_template_id: TEMPLATE,
    });
  });

  it('subscription_update with only a title sends only the title', async () => {
    const call = await accepted('teamleader_subscription_update', { id: ID, title: 'Hosting 2027' });
    expect(call.body).toEqual({ id: ID, title: 'Hosting 2027' });
  });

  it('invoice_draft sends delivery_date', async () => {
    const call = await accepted('teamleader_invoice_draft', invoiceDraft({ delivery_date: '2026-11-15' }));
    expect(call.body.delivery_date).toBe('2026-11-15');
  });

  it('quotation_create still works with a deal and a percentage discount', async () => {
    const call = await accepted('teamleader_quotation_create', { deal_id: DEAL, grouped_lines: lines({ type: 'percentage', value: 10 }) });
    expect(call.endpoint).toBe('quotations.create');
  });
});

describe('formatZodError', () => {
  it('puts the field path in front of default Zod messages', () => {
    const result = z.object({ a: z.object({ b: z.enum(['x']) }), c: z.string() }).safeParse({ a: { b: 'y' } });
    expect(result.success).toBe(false);
    const message = formatZodError((result as z.SafeParseError<unknown>).error);
    expect(message).toContain('a.b: Invalid enum value');
    expect(message).toContain('c: Required');
  });

  it('does not repeat the path when the message already starts with it', () => {
    const result = z.object({ d: z.string().refine(() => false, { message: 'd must be a date' }) }).safeParse({ d: 'P30D' });
    expect(formatZodError((result as z.SafeParseError<unknown>).error)).toBe('d must be a date');
  });
});
