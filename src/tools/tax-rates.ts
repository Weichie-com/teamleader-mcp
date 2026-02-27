/**
 * Tax Rates Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST taxRates.list - List tax rates
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

export const TaxRatesListFilterSchema = z.object({
  department_id: z.string().uuid().optional().describe('Filter by department UUID'),
}).strict();

export type TaxRatesListFilter = z.infer<typeof TaxRatesListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface TaxRate {
  id: string;
  description: string;
  rate: number;
  department?: {
    type: string;
    id: string;
  };
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List tax rates with optional filters
 */
export async function listTaxRates(
  client: TeamleaderClient,
  filter: TaxRatesListFilter = {},
  page?: { size?: number; number?: number }
): Promise<ApiResponse<TaxRate[]>> {
  const validatedFilter = TaxRatesListFilterSchema.parse(filter);

  const body: Record<string, unknown> = {};

  if (Object.keys(validatedFilter).length > 0) {
    body.filter = validatedFilter;
  }

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request<TaxRate[]>('taxRates.list', body);
}
