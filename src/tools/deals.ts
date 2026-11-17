/**
 * Deals Tools for Teamleader Focus
 * 
 * API Endpoints:
 * - POST deals.list - List deals
 * - POST deals.info - Get deal details
 * - POST deals.create - Create a new deal
 * - POST deals.update - Update a deal
 * - POST deals.move - Move deal to different phase
 * - POST deals.win - Mark deal as won
 * - POST deals.lose - Mark deal as lost
 * - POST deals.delete - Delete a deal
 * - POST dealPhases.list - List deal phases
 * - POST dealPipelines.list - List deal pipelines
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

const MoneySchema = z.object({
  amount: z.number(),
  currency: z.string().default('EUR'),
});

const CustomFieldValueSchema = z.object({
  id: z.string().uuid(),
  value: z.unknown(),
});

/** Custom field types whose value we coerce from a string. */
const BOOLEAN_STRINGS: Record<string, boolean> = { true: true, false: false, '1': true, '0': false };

/**
 * Coerce a value the model sent as a string into the type Teamleader expects.
 * Booleans accept true/false and "true"/"false"; number, integer and money accept numeric strings.
 */
export function coerceCustomFieldValue(type: string | undefined, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (type === 'boolean') {
    const key = trimmed.toLowerCase();
    if (key in BOOLEAN_STRINGS) return BOOLEAN_STRINGS[key];
    throw new Error(`Custom field of type boolean needs true or false, got a string that is neither.`);
  }
  if ((type === 'number' || type === 'integer' || type === 'money') && trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return Number(trimmed);
  }
  return value;
}

// Filter schema for listing deals
export const DealsListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  term: z.string().optional().describe('Filters on title, reference and customer name'),
  customer: CustomerSchema.optional(),
  phase_id: z.string().uuid().optional(),
  estimated_closing_date: z.string().optional().nullable(),
  estimated_closing_date_from: z.string().optional(),
  estimated_closing_date_until: z.string().optional(),
  responsible_user_id: z.union([
    z.string().uuid(),
    z.array(z.string().uuid()),
  ]).optional(),
  updated_since: z.string().optional(),
  created_before: z.string().optional(),
  status: z.array(z.enum(['open', 'won', 'lost'])).optional(),
  pipeline_ids: z.array(z.string().uuid()).optional(),
}).strict();

/** How many deals.list pages we scan when matching a purchase order number client-side. */
export const PO_SCAN_MAX_PAGES = 10;

// Schema for creating a deal
export const DealCreateSchema = z.object({
  lead: z.object({
    customer: CustomerSchema,
    contact_person_id: z.string().uuid().optional(),
  }),
  title: z.string().min(1),
  summary: z.string().optional(),
  source_id: z.string().uuid().optional(),
  department_id: z.string().uuid().optional(),
  responsible_user_id: z.string().uuid().optional(),
  phase_id: z.string().uuid().optional(),
  estimated_value: MoneySchema.optional(),
  estimated_probability: z.number().min(0).max(1).optional().describe('A number between 0 and 1'),
  estimated_closing_date: z.string().optional(),
  purchase_order_number: z.string().optional(),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
  currency: z.object({
    code: z.string().length(3),
    exchange_rate: z.number(),
  }).optional(),
}).strict();

// Schema for updating a deal
export const DealUpdateSchema = z.object({
  id: z.string().uuid(),
  lead: z.object({
    customer: CustomerSchema,
    contact_person_id: z.string().uuid().optional(),
  }).optional(),
  title: z.string().min(1).optional(),
  summary: z.string().optional().nullable(),
  source_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  responsible_user_id: z.string().uuid().optional().nullable(),
  estimated_value: MoneySchema.optional().nullable(),
  estimated_probability: z.number().min(0).max(1).optional().nullable(),
  estimated_closing_date: z.string().optional().nullable(),
  purchase_order_number: z.string().optional().nullable(),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
  currency: z.object({
    code: z.string().length(3),
    exchange_rate: z.number(),
  }).optional(),
}).strict();

export type DealsListFilter = z.infer<typeof DealsListFilterSchema>;

// deals.list only accepts these sort fields; updated_at gives "The sorting field is invalid".
export const DEAL_SORT_FIELDS = ['created_at', 'weighted_value'] as const;
export type DealSortField = typeof DEAL_SORT_FIELDS[number];
export type DealCreateInput = z.infer<typeof DealCreateSchema>;
export type DealUpdateInput = z.infer<typeof DealUpdateSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Money {
  amount: number;
  currency: string;
}

export interface Deal {
  id: string;
  title: string;
  summary: string | null;
  reference: string;
  status: 'new' | 'open' | 'won' | 'lost';
  lead: {
    customer: {
      type: 'contact' | 'company';
      id: string;
    };
    contact_person?: {
      type: string;
      id: string;
    } | null;
  };
  department?: {
    type: string;
    id: string;
  };
  estimated_value?: Money;
  estimated_closing_date: string | null;
  estimated_probability: number | null;
  weighted_value?: Money;
  purchase_order_number: string | null;
  current_phase: {
    type: string;
    id: string;
  };
  responsible_user: {
    type: string;
    id: string;
  };
  closed_at: string | null;
  source?: {
    type: string;
    id: string;
  } | null;
  phase_history?: Array<{
    phase: {
      type: string;
      id: string;
    };
    started_at: string;
    started_by: {
      type: string;
      id: string;
    };
  }>;
  quotations?: Array<{
    id: string;
    type: string;
  }>;
  lost_reason: {
    reason: {
      type: string;
      id: string;
    } | null;
    remark: string | null;
  } | null;
  created_at: string;
  updated_at: string;
  web_url: string;
  custom_fields?: Array<{ id: string; value: unknown }>;
  currency_exchange_rate?: {
    from: string;
    to: string;
    rate: number;
  };
  pipeline?: {
    type: string;
    id: string;
  };
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List deals with optional filters
 */
export async function listDeals(
  client: TeamleaderClient,
  filter: DealsListFilter = {},
  page?: { size?: number; number?: number },
  sort?: Array<{ field: DealSortField; order?: 'asc' | 'desc' }>,
  includes?: string[]
): Promise<ApiResponse<Deal[]>> {
  const validatedFilter = DealsListFilterSchema.parse(filter);
  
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
  
  if (sort) {
    body.sort = sort;
  }
  
  if (includes && includes.length > 0) {
    body.includes = includes.join(',');
  }
  
  return client.request<Deal[]>('deals.list', body);
}

/**
 * Find deals whose purchase order number contains the given text (case-insensitive).
 * deals.list has no purchase order filter, so we scan up to PO_SCAN_MAX_PAGES pages of 100.
 */
export async function findDealsByPurchaseOrder(
  client: TeamleaderClient,
  purchaseOrder: string,
  filter: DealsListFilter = {},
  sort?: Array<{ field: DealSortField; order?: 'asc' | 'desc' }>
): Promise<ApiResponse<Deal[]> & { scan: { pages: number; complete: boolean } }> {
  const needle = purchaseOrder.trim().toLowerCase();
  const found: Deal[] = [];
  let pages = 0;
  let complete = false;
  for (let number = 1; number <= PO_SCAN_MAX_PAGES; number++) {
    const res = await listDeals(client, filter, { size: 100, number }, sort);
    pages = number;
    const rows = res.data ?? [];
    for (const deal of rows) {
      if ((deal.purchase_order_number ?? '').toLowerCase().includes(needle)) found.push(deal);
    }
    const total = res.meta?.matches;
    if (rows.length < 100 || (typeof total === 'number' && number * 100 >= total)) {
      complete = true;
      break;
    }
  }
  return { data: found, meta: { page: { size: found.length, number: 1 }, matches: found.length }, scan: { pages, complete } };
}

/**
 * Get deal details by ID
 */
export async function getDealInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Deal>> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  return client.request<Deal>('deals.info', { id });
}

/**
 * Create a new deal
 */
export async function createDeal(
  client: TeamleaderClient,
  input: DealCreateInput
): Promise<CreateResponse> {
  const validated = DealCreateSchema.parse(input);
  if (validated.custom_fields?.length) {
    validated.custom_fields = await coerceCustomFields(client, validated.custom_fields);
  }

  return client.create('deals.create', validated);
}

/**
 * Coerce custom field values to the type of their definition (one customFieldDefinitions.list call).
 */
export async function coerceCustomFields(
  client: TeamleaderClient,
  fields: Array<{ id: string; value?: unknown }>
): Promise<Array<{ id: string; value: unknown }>> {
  const needsLookup = fields.some((f) => typeof f.value === 'string');
  if (!needsLookup) return fields.map((f) => ({ id: f.id, value: f.value }));
  const defs = await client.request<Array<{ id: string; type: string }>>('customFieldDefinitions.list', {
    filter: { ids: fields.map((f) => f.id) },
    page: { size: 100, number: 1 },
  });
  const types = new Map((defs.data ?? []).map((d) => [d.id, d.type]));
  return fields.map((f) => ({ id: f.id, value: coerceCustomFieldValue(types.get(f.id), f.value) }));
}

/**
 * Merge the requested custom field values over the values the deal has now.
 * Teamleader clears custom fields that are left out of deals.update, so we always send the full set.
 */
export async function mergeDealCustomFields(
  client: TeamleaderClient,
  dealId: string,
  changes: Array<{ id: string; value?: unknown }>
): Promise<Array<{ id: string; value: unknown }>> {
  const current = await client.request<{ custom_fields?: Array<{ definition?: { id: string }; id?: string; value: unknown }> }>(
    'deals.info',
    { id: dealId }
  );
  const merged = new Map<string, unknown>();
  for (const field of current.data?.custom_fields ?? []) {
    const id = field.definition?.id ?? field.id;
    if (id) merged.set(id, field.value);
  }
  for (const change of changes) merged.set(change.id, change.value);
  return [...merged].map(([id, value]) => ({ id, value }));
}

/**
 * Build the lead for deals.update. Teamleader requires lead.customer whenever lead is sent,
 * so a contact person change without a customer reuses the current customer of the deal.
 */
export async function resolveDealLead(
  client: TeamleaderClient,
  dealId: string,
  args: { customer_type?: 'contact' | 'company'; customer_id?: string; contact_person_id?: string }
): Promise<DealUpdateInput['lead'] | undefined> {
  const { customer_type, customer_id, contact_person_id } = args;
  if (!customer_type && !customer_id && !contact_person_id) return undefined;
  if (!customer_type !== !customer_id) {
    throw new Error('Send customer_type and customer_id together to change the customer of a deal.');
  }
  let customer = customer_type && customer_id ? { type: customer_type, id: customer_id } : undefined;
  if (!customer) {
    const current = await client.request<{ lead?: { customer?: { type: 'contact' | 'company'; id: string } } }>(
      'deals.info',
      { id: dealId }
    );
    customer = current.data?.lead?.customer;
    if (!customer) throw new Error(`Deal ${dealId} has no customer, send customer_type and customer_id as well.`);
  }
  return { customer, ...(contact_person_id ? { contact_person_id } : {}) };
}

/**
 * Update an existing deal
 */
export async function updateDeal(
  client: TeamleaderClient,
  input: DealUpdateInput
): Promise<void> {
  const validated = DealUpdateSchema.parse(input);
  if (validated.custom_fields?.length) {
    const coerced = await coerceCustomFields(client, validated.custom_fields);
    validated.custom_fields = await mergeDealCustomFields(client, validated.id, coerced);
  }

  await client.request('deals.update', validated);
}

/**
 * Move a deal to a different phase
 */
export async function moveDeal(
  client: TeamleaderClient,
  id: string,
  phaseId: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  z.string().uuid().parse(phaseId, { path: ['phase_id'] });
  
  await client.request('deals.move', { id, phase_id: phaseId });
}

/**
 * Mark a deal as won
 */
export async function winDeal(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  await client.request('deals.win', { id });
}

/**
 * Mark a deal as lost
 */
export async function loseDeal(
  client: TeamleaderClient,
  id: string,
  reasonId?: string,
  extraInfo?: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  if (reasonId) z.string().uuid().parse(reasonId, { path: ['reason_id'] });
  
  const body: Record<string, unknown> = { id };
  if (reasonId) body.reason_id = reasonId;
  if (extraInfo) body.extra_info = extraInfo;
  
  await client.request('deals.lose', body);
}

/**
 * Delete a deal
 */
export async function deleteDeal(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  await client.request('deals.delete', { id });
}

/**
 * List deal phases
 */
export async function listDealPhases(
  client: TeamleaderClient,
  filter?: { ids?: string[]; deal_pipeline_id?: string },
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Array<{
  id: string;
  name: string;
  actions?: string[];
  requires_attention_after?: {
    amount: number;
    unit: 'days' | 'weeks';
  };
  probability?: number;
}>>> {
  const body: Record<string, unknown> = {};
  
  if (filter) {
    body.filter = filter;
  }
  
  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }
  
  return client.request('dealPhases.list', body);
}

/**
 * List deal pipelines
 */
export async function listDealPipelines(
  client: TeamleaderClient,
  filter?: { ids?: string[] },
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Array<{
  id: string;
  name: string;
  status?: 'open' | 'archived';
  phases?: Array<{ type: 'dealPhase'; id: string }>;
  created_at?: string;
}>>> {
  const body: Record<string, unknown> = {};

  if (filter) {
    body.filter = filter;
  }

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request('dealPipelines.list', body);
}

/**
 * List lost reasons
 */
export async function listLostReasons(
  client: TeamleaderClient,
  filter?: { ids?: string[] },
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Array<{
  id: string;
  name: string;
}>>> {
  const body: Record<string, unknown> = {};
  
  if (filter) {
    body.filter = filter;
  }
  
  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }
  
  return client.request('lostReasons.list', body);
}

/**
 * Compact text for a deals list: about 5 lines per deal, plus the total count.
 * Customer and phase stay ids; resolve them with deal_info or deal_phases_list when needed.
 */
export function compactDeals(result: ApiResponse<Deal[]>): string {
  const rows = result.data ?? [];
  const total = result.meta?.matches;
  const page = result.meta?.page;
  const header = typeof total === 'number'
    ? `${total} deal(s) match in total; showing ${rows.length}${page ? ` (page ${page.number}, size ${page.size})` : ''}. Use full=true for raw JSON.`
    : `Showing ${rows.length} deal(s). Use full=true for raw JSON.`;
  const money = (m?: Money) => (m ? `${m.amount} ${m.currency}` : '-');
  const blocks = rows.map((d) => [
    `- ${d.title} [${d.reference ?? '-'}] ${d.status}`,
    `  id: ${d.id}`,
    `  customer: ${d.lead?.customer?.type ?? '-'} ${d.lead?.customer?.id ?? '-'} | phase: ${d.current_phase?.id ?? '-'}`,
    `  value: ${money(d.estimated_value)} | closing: ${d.estimated_closing_date ?? '-'} | PO: ${d.purchase_order_number ?? '-'}`,
    `  updated: ${d.updated_at ?? '-'} | ${d.web_url ?? ''}`,
  ].join('\n'));
  return [header, ...blocks].join('\n');
}
