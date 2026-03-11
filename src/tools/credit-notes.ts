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
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const CustomerSchema = z.object({
  type: z.enum(['contact', 'company']),
  id: z.string().uuid(),
});

const UnitPriceSchema = z.object({
  amount: z.number(),
  tax: z.enum(['excluding', 'including']).default('excluding'),
});

const LineItemSchema = z.object({
  quantity: z.number().positive(),
  description: z.string(),
  extended_description: z.string().optional(),
  unit_price: UnitPriceSchema,
  tax_rate_id: z.string().uuid(),
  discount: z.object({
    value: z.number(),
    type: z.enum(['percentage']),
  }).optional(),
  product_id: z.string().uuid().optional(),
});

const GroupedLinesSchema = z.object({
  section: z.object({
    title: z.string(),
  }).optional(),
  line_items: z.array(LineItemSchema),
});

const ForAttentionOfSchema = z.union([
  z.object({ name: z.string() }),
  z.object({ contact_id: z.string().uuid() }),
]);

const InvoiceeSchema = z.object({
  customer: CustomerSchema,
  for_attention_of: ForAttentionOfSchema.optional(),
});

const PaymentTermSchema = z.object({
  type: z.enum(['cash', 'end_of_month', 'after_invoice_date']),
  days: z.number().optional(),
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

export const CreditNoteCreateSchema = z.object({
  credit_note_date: z.string().describe('Credit note date (YYYY-MM-DD)'),
  department_id: z.string().uuid(),
  invoicee: InvoiceeSchema,
  grouped_lines: z.array(GroupedLinesSchema),
  payment_term: PaymentTermSchema,
  note: z.string().optional(),
  invoice_id: z.string().uuid().optional().describe('Link to original invoice'),
  document_template_id: z.string().uuid().optional(),
}).strict();

export type CreditNotesListFilter = z.infer<typeof CreditNotesListFilterSchema>;
export type CreditNoteCreateInput = z.infer<typeof CreditNoteCreateSchema>;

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
  z.string().uuid().parse(id);

  return client.request<CreditNote>('creditNotes.info', { id });
}

/**
 * Create a credit note
 */
export async function createCreditNote(
  client: TeamleaderClient,
  input: CreditNoteCreateInput
): Promise<CreateResponse> {
  const validated = CreditNoteCreateSchema.parse(input);

  const body: Record<string, unknown> = {
    credit_note_date: validated.credit_note_date,
    department_id: validated.department_id,
    invoicee: validated.invoicee,
    grouped_lines: validated.grouped_lines,
    payment_term: validated.payment_term,
  };

  if (validated.note) body.note = validated.note;
  if (validated.invoice_id) body.invoice_id = validated.invoice_id;
  if (validated.document_template_id) body.document_template_id = validated.document_template_id;

  return client.create('creditNotes.create', body);
}

/**
 * Get download URL for a credit note PDF
 */
export async function downloadCreditNote(
  client: TeamleaderClient,
  id: string,
  format: 'pdf' = 'pdf'
): Promise<ApiResponse<{ location: string }>> {
  z.string().uuid().parse(id);

  return client.request<{ location: string }>('creditNotes.download', { id, format });
}
