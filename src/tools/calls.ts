/**
 * Calls Tools for Teamleader Focus
 *
 * API Endpoints (per Teamleader Focus apiary, Nov 2023 + Feb 2024):
 * - POST calls.list      - List calls (filter: relates_to company / dates / outcome)
 * - POST calls.info      - Get call details
 * - POST calls.add       - Schedule/add a new call
 * - POST calls.update    - Update an existing call
 * - POST calls.complete  - Mark a call complete (with optional outcome)
 * - POST calls.delete    - Delete a call (added to the spec after 1.230.0)
 *
 * Note: Teamleader does NOT expose filtering by deal subject.
 * Deals are linked via the top-level `deal_id` field on add/update, and
 * appear as a `deal` object in list/info responses.
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const ParticipantCustomerSchema = z.object({
  type: z.enum(['contact', 'company']).describe('The customer type linked to the call'),
  id: z.string().uuid().describe('The customer UUID'),
});

const AssigneeSchema = z.object({
  type: z.literal('user').describe('Always "user"'),
  id: z.string().uuid().describe('The assignee user UUID'),
});

const RelatesToSchema = z.object({
  type: z.literal('company').describe('Currently only "company" is supported by the API'),
  id: z.string().uuid().describe('The related company UUID'),
});

export const CallsListFilterSchema = z.object({
  relates_to: RelatesToSchema.optional().describe('Filter calls by related company (only "company" supported)'),
  scheduled_after: z.string().optional().describe('ISO date — calls scheduled on or after this date'),
  scheduled_before: z.string().optional().describe('ISO date — calls scheduled on or before this date'),
  call_outcome_id: z.string().uuid().optional().describe('Filter completed calls by outcome UUID'),
}).strict();

export type CallsListFilter = z.infer<typeof CallsListFilterSchema>;

const CustomFieldValueSchema = z.object({
  id: z.string().uuid(),
  value: z.unknown(),
});

export const CallCreateSchema = z.object({
  description: z.string().optional().describe('Description of the call'),
  participant: z.object({
    customer: ParticipantCustomerSchema,
  }).describe('The customer (contact or company) the call is with'),
  due_at: z.string().describe('ISO datetime when the call is scheduled (e.g. 2026-05-04T10:00:00+02:00)'),
  assignee: AssigneeSchema.describe('The user the call is assigned to (required)'),
  deal_id: z.string().uuid().optional().describe('Optional UUID of a deal to link the call to'),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
}).strict();

export type CallCreateInput = z.infer<typeof CallCreateSchema>;

export const CallUpdateSchema = z.object({
  id: z.string().uuid().describe('The UUID of the call to update'),
  description: z.string().optional(),
  participant: z.object({
    customer: ParticipantCustomerSchema,
  }).optional(),
  due_at: z.string().optional(),
  assignee: AssigneeSchema.optional(),
  deal_id: z.string().uuid().nullable().optional().describe('Set to null to unlink the deal'),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
}).strict();

export type CallUpdateInput = z.infer<typeof CallUpdateSchema>;

export const CallCompleteSchema = z.object({
  id: z.string().uuid(),
  call_outcome_id: z.string().uuid().optional().describe('Outcome UUID — fetch from callOutcomes.list'),
  outcome_summary: z.string().optional().describe('Free-text summary of the call outcome'),
}).strict();

export type CallCompleteInput = z.infer<typeof CallCompleteSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Call {
  id: string;
  added_at: string | null;
  completed_at?: string | null;
  participant: {
    customer: { type: 'company' | 'contact'; id: string } | null;
    contact?: { type: 'contact'; id: string } | null;
  } | null;
  description: string | null;
  outcome: { type: 'callOutcome'; id: string } | null;
  outcome_summary?: string | null;
  assignee: { type: 'user'; id: string } | null;
  scheduled_at: string;
  status: 'open' | 'completed';
  deal: { type: 'deal'; id: string } | null;
  custom_fields?: Array<{ id: string; value: unknown }>;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List calls — filter by related company, date range, or outcome.
 */
export async function listCalls(
  client: TeamleaderClient,
  filter: CallsListFilter = {},
  page?: { size?: number; number?: number },
): Promise<ApiResponse<Call[]>> {
  const validatedFilter = CallsListFilterSchema.parse(filter);

  const body: Record<string, unknown> = {};
  if (Object.keys(validatedFilter).length > 0) body.filter = validatedFilter;
  if (page) body.page = { size: page.size || 20, number: page.number || 1 };

  return client.request<Call[]>('calls.list', body);
}

/**
 * Get detailed information about a specific call
 */
export async function getCallInfo(
  client: TeamleaderClient,
  id: string,
): Promise<ApiResponse<Call>> {
  z.string().uuid().parse(id, { path: ['id'] });
  return client.request<Call>('calls.info', { id });
}

/**
 * Add (schedule) a new call.
 */
export async function createCall(
  client: TeamleaderClient,
  input: CallCreateInput,
): Promise<CreateResponse> {
  const validated = CallCreateSchema.parse(input);
  return client.create('calls.add', validated);
}

/**
 * Update an existing call
 */
export async function updateCall(
  client: TeamleaderClient,
  input: CallUpdateInput,
): Promise<void> {
  const validated = CallUpdateSchema.parse(input);
  await client.request('calls.update', validated);
}

/**
 * Mark a call as complete (with optional outcome).
 */
export async function completeCall(
  client: TeamleaderClient,
  input: CallCompleteInput,
): Promise<void> {
  const validated = CallCompleteSchema.parse(input);
  await client.request('calls.complete', validated);
}

/**
 * Delete a call.
 */
export async function deleteCall(client: TeamleaderClient, id: string): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  await client.request('calls.delete', { id });
}
