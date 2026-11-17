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
import { IsoDateSchema, LineDiscountSchema } from './validators.js';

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
  discount: LineDiscountSchema.optional(),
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

// Teamleader replaced the legacy `repeat_after` with a required `billing_cycle`
// on subscriptions.create/update. Periodicity is a "one of" — the allowed
// `period` values depend on the `unit`.
const PeriodicitySchema = z.discriminatedUnion('unit', [
  z.object({ unit: z.literal('week'), period: z.union([z.literal(1), z.literal(2), z.literal(4)]) }),
  z.object({ unit: z.literal('month'), period: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)]) }),
  z.object({ unit: z.literal('year'), period: z.union([z.literal(1), z.literal(2), z.literal(3)]) }),
]);

const BillingCycleSchema = z.object({
  periodicity: PeriodicitySchema,
  days_in_advance: z.union([z.literal(0), z.literal(7), z.literal(14), z.literal(21), z.literal(28)]).default(0),
});

const InvoiceGenerationSchema = z.object({
  action: z.enum(['draft', 'book', 'book_and_send']),
  sending_methods: z.array(z.object({
    method: z.enum(['email', 'postal_service']),
  })).optional(),
  payment_method: z.literal('direct_debit').optional(),
});

/**
 * Build a billing_cycle from the legacy repeat_after value. Teamleader's
 * periodicity only supports week/month/year, so a daily repeat cannot be
 * mapped and the caller must supply billing_cycle directly.
 */
function deriveBillingCycle(
  repeatAfter: z.infer<typeof RepeatAfterSchema> | undefined
): z.infer<typeof BillingCycleSchema> | undefined {
  if (!repeatAfter) return undefined;
  if (repeatAfter.unit === 'day') {
    throw new Error(
      "Teamleader subscriptions don't support a daily billing cycle; provide billing_cycle with unit week, month or year."
    );
  }
  const periodicity = PeriodicitySchema.parse({ unit: repeatAfter.unit, period: repeatAfter.amount });
  return { periodicity, days_in_advance: 0 };
}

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
  starts_on: IsoDateSchema('starts_on').describe('Start date (YYYY-MM-DD)'),
  billing_cycle: BillingCycleSchema.optional().describe('Billing cycle: { periodicity: { unit, period }, days_in_advance }. Required by the Teamleader API; if omitted it is derived from repeat_after.'),
  repeat_after: RepeatAfterSchema.optional().describe('Legacy repeat interval; used to derive billing_cycle when billing_cycle is not given.'),
  invoice_generation: InvoiceGenerationSchema.optional().describe('How invoices are generated: { action: draft|book|book_and_send }. Defaults to { action: "draft" }.'),
  next_renewal_date: IsoDateSchema('next_renewal_date').optional().describe('Next renewal date (YYYY-MM-DD)'),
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
  billing_cycle: BillingCycleSchema.optional().describe('Billing cycle: { periodicity: { unit, period }, days_in_advance }. Can only be changed before any invoices exist.'),
  repeat_after: RepeatAfterSchema.optional().describe('Legacy repeat interval; used to derive billing_cycle when billing_cycle is not given.'),
  invoice_generation: InvoiceGenerationSchema.optional(),
  next_renewal_date: IsoDateSchema('next_renewal_date').optional(),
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
  z.string().uuid().parse(id, { path: ['id'] });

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

  const billing_cycle = validated.billing_cycle ?? deriveBillingCycle(validated.repeat_after);
  if (!billing_cycle) {
    throw new Error(
      'A billing_cycle is required to create a subscription. Provide billing_cycle ({ periodicity: { unit, period }, days_in_advance }) or repeat_after to derive it.'
    );
  }

  const body: Record<string, unknown> = {
    title: validated.title,
    invoicee: validated.invoicee,
    department_id: validated.department_id,
    payment_term: validated.payment_term,
    grouped_lines: validated.grouped_lines,
    starts_on: validated.starts_on,
    billing_cycle,
    invoice_generation: validated.invoice_generation ?? { action: 'draft' as const },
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
  const billing_cycle = validated.billing_cycle ?? deriveBillingCycle(validated.repeat_after);
  if (billing_cycle) body.billing_cycle = billing_cycle;
  if (validated.invoice_generation) body.invoice_generation = validated.invoice_generation;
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
  z.string().uuid().parse(id, { path: ['id'] });

  await client.request('subscriptions.deactivate', { id });
}

