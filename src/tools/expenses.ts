/**
 * Expenses Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST expenses.list - List expenses
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

export const ExpensesListFilterSchema = z.object({
  term: z.string().optional().describe('Filters by document number and supplier name, case-insensitive'),
  source_types: z.array(z.enum(['incomingInvoice', 'incomingCreditNote', 'receipt'])).optional().describe('Filter by source types'),
  review_statuses: z.array(z.enum(['pending', 'approved', 'refused'])).optional().describe('Filter by review statuses'),
  bookkeeping_statuses: z.array(z.enum(['sent', 'not_sent'])).optional().describe('Filter by bookkeeping statuses'),
  payment_statuses: z.array(z.enum(['paid', 'unpaid'])).optional().describe('Filter by payment statuses'),
  department_ids: z.array(z.string().uuid()).optional().describe('Filter by department UUIDs'),
  supplier: z.object({
    type: z.enum(['company', 'contact']),
    id: z.string().uuid(),
  }).optional().describe('Filter by supplier'),
  document_date: z.object({
    operator: z.enum(['is_empty', 'is_not_empty', 'equals', 'not_equals', 'before', 'after', 'between']).optional(),
    value: z.string().optional(),
    start: z.string().optional(),
    end: z.string().optional(),
  }).optional().describe('Filter by document date'),
  paid_at: z.object({
    operator: z.enum(['is_empty', 'is_not_empty', 'equals', 'not_equals', 'before', 'after', 'between']).optional(),
    value: z.string().optional(),
    start: z.string().optional(),
    end: z.string().optional(),
  }).optional().describe('Filter by paid date'),
}).strict();

export type ExpensesListFilter = z.infer<typeof ExpensesListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Expense {
  source: {
    type: string;
    id: string;
  };
  origin: {
    type: string;
    id: string;
  };
  title: string;
  supplier: {
    type: string;
    id: string;
  } | null;
  document_number: string | null;
  document_date: string | null;
  due_date: string | null;
  currency: {
    code: string;
    exchange_rate?: number;
  };
  total: {
    tax_exclusive: number;
    tax_inclusive: number;
    payable: number;
    taxes: Array<{
      rate: number;
      taxable: number;
      tax: number;
    }>;
  };
  company_entity: {
    type: string;
    id: string;
  } | null;
  file: {
    type: string;
    id: string;
  } | null;
  payment_reference: string | null;
  review_status: 'pending' | 'approved' | 'refused';
  bookkeeping_status: 'not_sent' | 'sent';
  iban_number: string | null;
  payment_status: 'unknown' | 'paid' | 'partially_paid' | 'not_paid';
  paid_amount: number | null;
  paid_at: string | null;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List expenses with optional filters, pagination, and sorting
 */
export async function listExpenses(
  client: TeamleaderClient,
  filter: ExpensesListFilter = {},
  page?: { size?: number; number?: number },
  sort?: Array<{ field: string; order: 'asc' | 'desc' }>
): Promise<ApiResponse<Expense[]>> {
  const validatedFilter = ExpensesListFilterSchema.parse(filter);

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

  if (sort && sort.length > 0) {
    body.sort = sort;
  }

  return client.request<Expense[]>('expenses.list', body);
}
