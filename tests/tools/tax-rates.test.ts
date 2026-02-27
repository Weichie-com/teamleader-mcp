/**
 * Tests for Tax Rates Tools
 */

import { describe, it, expect } from 'vitest';
import {
  listTaxRates,
  TaxRatesListFilterSchema,
} from '../../src/tools/tax-rates.js';
import { mockTaxRates, createMockFetch } from '../mocks/teamleader.js';
import type { TeamleaderClient } from '../../src/client/teamleader.js';

// Mock client factory
function createMockClient(responses: Record<string, unknown>): TeamleaderClient {
  const mockFetch = createMockFetch(responses);

  return {
    request: async <T>(endpoint: string, body?: Record<string, unknown>) => {
      const response = await mockFetch(`https://api.focus.teamleader.eu/${endpoint}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const data = await response.json();
      return { data: data.data as T, meta: data.meta };
    },
  } as TeamleaderClient;
}

describe('Tax Rates Tools', () => {
  describe('listTaxRates', () => {
    it('should list tax rates without filters', async () => {
      const client = createMockClient({
        'taxRates.list': mockTaxRates.list,
      });

      const result = await listTaxRates(client);

      expect(result.data).toHaveLength(3);
      expect(result.data[0].id).toBe('tax-rate-uuid-21');
      expect(result.data[0].description).toBe('21%');
      expect(result.data[0].rate).toBe(0.21);
    });

    it('should list tax rates with department filter', async () => {
      const client = createMockClient({
        'taxRates.list': mockTaxRates.list,
      });

      const result = await listTaxRates(client, {
        department_id: 'fd48d4a3-b9dc-4eac-8071-5889c9f21e5d',
      });

      expect(result.data).toBeDefined();
    });

    it('should list tax rates with pagination', async () => {
      const client = createMockClient({
        'taxRates.list': mockTaxRates.list,
      });

      const result = await listTaxRates(client, {}, { size: 10, number: 1 });

      expect(result.meta?.page).toBeDefined();
      expect(result.meta?.matches).toBe(3);
    });

    it('should return all Belgian tax rates (21%, 6%, 0%)', async () => {
      const client = createMockClient({
        'taxRates.list': mockTaxRates.list,
      });

      const result = await listTaxRates(client);
      const rates = result.data.map(r => r.rate);

      expect(rates).toContain(0.21);
      expect(rates).toContain(0.06);
      expect(rates).toContain(0);
    });
  });

  describe('Schema Validation', () => {
    describe('TaxRatesListFilterSchema', () => {
      it('should accept empty filter', () => {
        const result = TaxRatesListFilterSchema.parse({});
        expect(result).toEqual({});
      });

      it('should accept valid department_id filter', () => {
        const result = TaxRatesListFilterSchema.parse({
          department_id: 'fd48d4a3-b9dc-4eac-8071-5889c9f21e5d',
        });
        expect(result.department_id).toBe('fd48d4a3-b9dc-4eac-8071-5889c9f21e5d');
      });

      it('should reject invalid department_id', () => {
        expect(() => TaxRatesListFilterSchema.parse({
          department_id: 'not-a-uuid',
        })).toThrow();
      });

      it('should reject unknown filter fields', () => {
        expect(() => TaxRatesListFilterSchema.parse({
          unknown: 'field',
        })).toThrow();
      });
    });
  });
});
