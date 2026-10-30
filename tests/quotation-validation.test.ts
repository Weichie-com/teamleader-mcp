import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockQuotations, createMockFetch } from './mocks/teamleader.js';
import { createQuotation, updateQuotation } from '../src/tools/quotations.js';
import { TeamleaderClient } from '../src/client/teamleader.js';
import { z } from 'zod';

const DEAL_ID = 'f1dfb84c-3c29-4548-9b9b-9090a080742a';
const QUOTATION_ID = 'f1dfb84c-3c29-4548-9b9b-9090a080742c';
const TAX_RATE_ID = 'f1dfb84c-3c29-4548-9b9b-9090a080742b';

const lineWithDiscount = (value: number) => [
  {
    line_items: [
      {
        quantity: 1,
        description: 'Consulting',
        unit_price: { amount: 100, tax: 'excluding' as const },
        tax_rate_id: TAX_RATE_ID,
        discount: { type: 'percentage' as const, value },
      },
    ],
  },
];

describe('quotation expiry and discount validation', () => {
  let mockFetch: ReturnType<typeof vi.fn>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = vi.fn(createMockFetch({
      'quotations.create': mockQuotations.create,
      'quotations.update': {},
    }));
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  // The same join the MCP server does when it turns a ZodError into the
  // "Validation error: ..." message the model sees.
  const validationMessage = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(z.ZodError);
      return (error as z.ZodError).errors.map((e) => e.message).join(', ');
    }
    throw new Error('expected a validation error');
  };

  const sentBody = () => JSON.parse(mockFetch.mock.calls[0][1].body as string);

  // Each case runs against both tools, the bug hit quotation_create but
  // quotation_update takes the same fields.
  const tools = [
    { name: 'quotation_create', call: (input: Record<string, unknown>) => createQuotation(client, { deal_id: DEAL_ID, ...input } as never) },
    { name: 'quotation_update', call: (input: Record<string, unknown>) => updateQuotation(client, QUOTATION_ID, input as never) },
  ];

  describe.each(tools)('$name', ({ call }) => {
    describe('expiry.expires_after', () => {
      it('accepts a YYYY-MM-DD date and sends it unchanged', async () => {
        await call({ expiry: { expires_after: '2026-11-29', action_after_expiry: 'lock' } });
        expect(sentBody().expiry).toEqual({ expires_after: '2026-11-29', action_after_expiry: 'lock' });
      });

      it('accepts null', async () => {
        await call({ expiry: { expires_after: null, action_after_expiry: 'none' } });
        expect(sentBody().expiry).toEqual({ expires_after: null, action_after_expiry: 'none' });
      });

      it.each(['P30D', '30', '29/11/2026', '2026-11-29T00:00:00Z', '2026-02-30', '2026-13-01', ''])(
        'rejects %j before calling Teamleader',
        async (value) => {
          expect(await validationMessage(call({ expiry: { expires_after: value, action_after_expiry: 'lock' } }))).toMatch(/expires_after must be a date in YYYY-MM-DD format/);
          expect(mockFetch).not.toHaveBeenCalled();
        }
      );

      it('names the duration problem when given P30D', async () => {
        expect(await validationMessage(call({ expiry: { expires_after: 'P30D', action_after_expiry: 'lock' } }))).toMatch(/got "P30D".*Durations like "P30D" are not accepted/);
      });

      it('rejects an unknown action_after_expiry', async () => {
        await validationMessage(call({ expiry: { expires_after: '2026-11-29', action_after_expiry: 'delete' } }));
        expect(mockFetch).not.toHaveBeenCalled();
      });
    });

    describe('line discount', () => {
      it.each([0, 15.5, 100])('accepts %s percent', async (value) => {
        await call({ grouped_lines: lineWithDiscount(value) });
        expect(sentBody().grouped_lines[0].line_items[0].discount).toEqual({ type: 'percentage', value });
      });

      it.each([-5, 100.01, 150])('rejects %s before calling Teamleader', async (value) => {
        expect(await validationMessage(call({ grouped_lines: lineWithDiscount(value) }))).toMatch(/Line discount value must be a percentage between 0 and 100.*negative unit_price/);
        expect(mockFetch).not.toHaveBeenCalled();
      });
    });

    describe('quotation-level discounts', () => {
      it('accepts a percentage, with or without description', async () => {
        await call({ discounts: [{ type: 'percentage', value: 10 }, { type: 'percentage', value: 5, description: 'Loyalty' }] });
        expect(sentBody().discounts).toEqual([
          { type: 'percentage', value: 10 },
          { type: 'percentage', value: 5, description: 'Loyalty' },
        ]);
      });

      it('rejects a value above 100', async () => {
        expect(await validationMessage(call({ discounts: [{ type: 'percentage', value: 250 }] }))).toMatch(/Quotation discount value must be a percentage between 0 and 100, got 250/);
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('rejects type "amount", which Teamleader does not support', async () => {
        expect(await validationMessage(call({ discounts: [{ type: 'amount', value: 50 }] }))).toMatch(/Quotation discount type must be "percentage"/);
        expect(mockFetch).not.toHaveBeenCalled();
      });
    });
  });
});
