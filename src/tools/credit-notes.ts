/**
 * Credit Notes Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST creditNotes.list - List credit notes
 * - POST creditNotes.info - Get credit note details
 * - POST creditNotes.create - Create a credit note
 * - POST creditNotes.download - Download credit note PDF
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const CustomerSchema = z.object({
  type: z.enum(['contact', 'company']),
  id: z.string().uuid(),
});

// Filter schemas
export const CreditNotesListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  term: z.string().optional().describe('Search term for credit note number, customer name, etc.'),
  department_id: z.string().uuid().optional(),
  status: z.enum(['draft', 'booked']).optional(),
  invoice_id: z.string().uuid().optional(),
  customer: CustomerSchema.optional(),
  updated_since: z.string().optional(),
}).strict();

export type CreditNotesListFilter = z.infer<typeof CreditNotesListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Money {
  amount: number;
  currency: string;
}

export interface CreditNoteLineItem {
  product: { type: string; id: string } | null;
  product_category: { type: string; id: string } | null;
  quantity: number;
  description: string;
  extended_description: string | null;
  unit: { type: string; id: string } | null;
  unit_price: {
    amount: number;
    tax: 'excluding' | 'including';
  };
  tax: {
    type: string;
    id: string;
  };
  discount: {
    type: 'percentage';
    value: number;
  } | null;
  total: {
    tax_exclusive: Money;
    tax_exclusive_before_discount: Money;
    tax_inclusive: Money;
    tax_inclusive_before_discount: Money;
  };
}

export interface CreditNoteGroupedLine {
  section: {
    title: string;
  };
  line_items: CreditNoteLineItem[];
}

export interface CreditNote {
  id: string;
  department: {
    type: string;
    id: string;
  };
  credit_note_number: string | null;
  credit_note_date: string | null;
  status: 'draft' | 'booked';
  invoice: { type: string; id: string } | null;
  invoicee: {
    name: string;
    vat_number: string | null;
    customer: {
      type: string;
      id: string;
    };
    for_attention_of: {
      name: string | null;
      contact: { type: string; id: string } | null;
    } | null;
    email?: string | null;
  };
  total: {
    tax_exclusive: Money;
    tax_inclusive: Money;
    payable: Money;
    taxes: Array<{
      rate: number;
      taxable: Money;
      tax: Money;
    }>;
  };
  grouped_lines?: CreditNoteGroupedLine[];
  payment_term?: {
    type: string;
    days?: number;
  };
  note?: string | null;
  currency?: string;
  currency_exchange_rate: {
    from: string;
    to: string;
    rate: number;
  };
  file: { type: string; id: string } | null;
  custom_fields?: Array<{ id: string; value: unknown }>;
  created_at: string;
  updated_at: string;
  web_url?: string;
  document_template?: {
    type: string;
    id: string;
  };
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List credit notes with optional filters
 */
export async function listCreditNotes(
  client: TeamleaderClient,
  filter: CreditNotesListFilter = {},
  page?: { size?: number; number?: number },
  sort?: Array<{ field: string; order: 'asc' | 'desc' }>
): Promise<ApiResponse<CreditNote[]>> {
  const validatedFilter = CreditNotesListFilterSchema.parse(filter);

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

  return client.request<CreditNote[]>('creditNotes.list', body);
}

/**
 * Get credit note details by ID
 */
export async function getCreditNoteInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<CreditNote>> {
  z.string().uuid().parse(id, { path: ['id'] });

  return client.request<CreditNote>('creditNotes.info', { id });
}

/**
 * Get download URL for a credit note PDF
 */
export async function downloadCreditNote(
  client: TeamleaderClient,
  id: string,
  format: 'pdf' = 'pdf'
): Promise<ApiResponse<{ location: string }>> {
  z.string().uuid().parse(id, { path: ['id'] });

  return client.request<{ location: string }>('creditNotes.download', { id, format });
}
