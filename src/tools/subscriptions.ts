/**
 * Subscriptions Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST subscriptions.list - List subscriptions
 * - POST subscriptions.info - Get subscription details
 * - POST subscriptions.create - Create a subscription
 * - POST subscriptions.update - Update a subscription
 * - POST subscriptions.deactivate - Deactivate a subscription
 * - POST subscriptions.delete - Delete a subscription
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
  unit_of_measure_id: z.string().uuid().optional().nullable(),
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

const RepeatAfterSchema = z.object({
  amount: z.number().positive(),
  unit: z.enum(['day', 'week', 'month', 'year']),
});

// Filter schemas
export const SubscriptionsListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  term: z.string().optional().describe('Search term'),
  status: z.array(z.enum(['active', 'deactivated', 'cancelled'])).optional(),
  department_id: z.string().uuid().optional(),
  customer: CustomerSchema.optional(),
  updated_since: z.string().optional(),
}).strict();

export const SubscriptionCreateSchema = z.object({
  title: z.string(),
  invoicee: InvoiceeSchema,
  department_id: z.string().uuid(),
  payment_term: PaymentTermSchema,
  currency: z.object({
    code: z.string().default('EUR'),
    exchange_rate: z.number().optional(),
  }).optional(),
  grouped_lines: z.array(GroupedLinesSchema),
  note: z.string().optional(),
  starts_on: z.string().describe('Start date (YYYY-MM-DD)'),
  repeat_after: RepeatAfterSchema,
  next_renewal_date: z.string().optional().describe('Next renewal date (YYYY-MM-DD)'),
  send_automatically: z.boolean().optional(),
  document_template_id: z.string().uuid().optional(),
}).strict();

export const SubscriptionUpdateSchema = z.object({
  id: z.string().uuid(),
  title: z.string().optional(),
  invoicee: InvoiceeSchema.optional(),
  department_id: z.string().uuid().optional(),
  payment_term: PaymentTermSchema.optional(),
  currency: z.object({
    code: z.string().default('EUR'),
    exchange_rate: z.number().optional(),
  }).optional(),
  grouped_lines: z.array(GroupedLinesSchema).optional(),
  note: z.string().optional(),
  repeat_after: RepeatAfterSchema.optional(),
  next_renewal_date: z.string().optional(),
  send_automatically: z.boolean().optional(),
  document_template_id: z.string().uuid().optional(),
}).strict();

export type SubscriptionsListFilter = z.infer<typeof SubscriptionsListFilterSchema>;
export type SubscriptionCreateInput = z.infer<typeof SubscriptionCreateSchema>;
export type SubscriptionUpdateInput = z.infer<typeof SubscriptionUpdateSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Money {
  amount: number;
  currency: string;
}

export interface SubscriptionLineItem {
  product: { type: string; id: string } | null;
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
}

export interface SubscriptionGroupedLine {
  section: {
    title: string;
  };
  line_items: SubscriptionLineItem[];
}

export interface Subscription {
  id: string;
  title: string;
  department: {
    type: string;
    id: string;
  };
  status: 'active' | 'deactivated' | 'cancelled';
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
  };
  starts_on: string;
  repeat_after: {
    amount: number;
    unit: 'day' | 'week' | 'month' | 'year';
  };
  next_renewal_date: string | null;
  send_automatically: boolean;
  total: {
    tax_exclusive: Money;
    tax_inclusive: Money;
  };
  grouped_lines?: SubscriptionGroupedLine[];
  payment_term?: {
    type: string;
    days?: number;
  };
  note?: string | null;
  currency?: string;
  document_template?: {
    type: string;
    id: string;
  };
  created_at: string;
  updated_at: string;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List subscriptions with optional filters
 */
export async function listSubscriptions(
  client: TeamleaderClient,
  filter: SubscriptionsListFilter = {},
  page?: { size?: number; number?: number },
  sort?: Array<{ field: string; order: 'asc' | 'desc' }>
): Promise<ApiResponse<Subscription[]>> {
  const validatedFilter = SubscriptionsListFilterSchema.parse(filter);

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

  return client.request<Subscription[]>('subscriptions.list', body);
}

/**
 * Get subscription details by ID
 */
export async function getSubscriptionInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Subscription>> {
  z.string().uuid().parse(id);

  return client.request<Subscription>('subscriptions.info', { id });
}

/**
 * Create a new subscription
 */
export async function createSubscription(
  client: TeamleaderClient,
  input: SubscriptionCreateInput
): Promise<CreateResponse> {
  const validated = SubscriptionCreateSchema.parse(input);

  const body: Record<string, unknown> = {
    title: validated.title,
    invoicee: validated.invoicee,
    department_id: validated.department_id,
    payment_term: validated.payment_term,
    grouped_lines: validated.grouped_lines,
    starts_on: validated.starts_on,
    repeat_after: validated.repeat_after,
  };

  if (validated.currency) body.currency = validated.currency;
  if (validated.note) body.note = validated.note;
  if (validated.next_renewal_date) body.next_renewal_date = validated.next_renewal_date;
  if (validated.send_automatically !== undefined) body.send_automatically = validated.send_automatically;
  if (validated.document_template_id) body.document_template_id = validated.document_template_id;

  return client.create('subscriptions.create', body);
}

/**
 * Update a subscription
 */
export async function updateSubscription(
  client: TeamleaderClient,
  input: SubscriptionUpdateInput
): Promise<void> {
  const validated = SubscriptionUpdateSchema.parse(input);

  const body: Record<string, unknown> = { id: validated.id };

  if (validated.title) body.title = validated.title;
  if (validated.invoicee) body.invoicee = validated.invoicee;
  if (validated.department_id) body.department_id = validated.department_id;
  if (validated.payment_term) body.payment_term = validated.payment_term;
  if (validated.grouped_lines) body.grouped_lines = validated.grouped_lines;
  if (validated.repeat_after) body.repeat_after = validated.repeat_after;
  if (validated.next_renewal_date) body.next_renewal_date = validated.next_renewal_date;
  if (validated.send_automatically !== undefined) body.send_automatically = validated.send_automatically;
  if (validated.document_template_id) body.document_template_id = validated.document_template_id;
  if (validated.currency) body.currency = validated.currency;
  if (validated.note !== undefined) body.note = validated.note;

  await client.request('subscriptions.update', body);
}

/**
 * Deactivate a subscription
 */
export async function deactivateSubscription(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('subscriptions.deactivate', { id });
}

/**
 * Delete a subscription
 */
export async function deleteSubscription(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('subscriptions.delete', { id });
}
