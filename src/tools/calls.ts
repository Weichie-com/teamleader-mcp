/**
 * Calls Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST calls.list - List calls for a subject
 * - POST calls.info - Get call details
 * - POST calls.create - Create/log a call
 * - POST calls.update - Update a call
 * - POST calls.delete - Delete a call
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const SubjectSchema = z.object({
  type: z.enum(['contact', 'company', 'deal']).describe('The type of subject the call is linked to'),
  id: z.string().uuid().describe('The UUID of the subject'),
});

export const CallsListFilterSchema = z.object({
  subject: SubjectSchema.describe('Filter calls by subject'),
}).strict();

export type CallsListFilter = z.infer<typeof CallsListFilterSchema>;

export const CallCreateSchema = z.object({
  subject: SubjectSchema.describe('The subject to link the call to'),
  description: z.string().describe('Description of the call'),
  outcome_id: z.string().uuid().optional().describe('Optional UUID reference to a call outcome'),
  made_on: z.string().describe('Datetime string of when the call was made'),
  duration: z.number().describe('Duration of the call in seconds'),
  note: z.string().optional().describe('Optional note for the call'),
}).strict();

export type CallCreateInput = z.infer<typeof CallCreateSchema>;

export const CallUpdateSchema = z.object({
  id: z.string().uuid().describe('The UUID of the call to update'),
  description: z.string().optional().describe('Updated description of the call'),
  outcome_id: z.string().uuid().optional().describe('Updated UUID reference to a call outcome'),
  made_on: z.string().optional().describe('Updated datetime string of when the call was made'),
  duration: z.number().optional().describe('Updated duration of the call in seconds'),
  note: z.string().optional().describe('Updated note for the call'),
}).strict();

export type CallUpdateInput = z.infer<typeof CallUpdateSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Call {
  id: string;
  subject: {
    type: string;
    id: string;
  };
  description: string;
  outcome: {
    type: string;
    id: string;
  } | null;
  made_on: string;
  duration: number;
  note: string | null;
  creator: {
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
 * List calls for a subject with optional pagination
 */
export async function listCalls(
  client: TeamleaderClient,
  filter: CallsListFilter,
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Call[]>> {
  const validatedFilter = CallsListFilterSchema.parse(filter);

  const body: Record<string, unknown> = {
    filter: validatedFilter,
  };

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request<Call[]>('calls.list', body);
}

/**
 * Get detailed information about a specific call
 */
export async function getCallInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Call>> {
  z.string().uuid().parse(id);

  return client.request<Call>('calls.info', { id });
}

/**
 * Create/log a new call
 */
export async function createCall(
  client: TeamleaderClient,
  input: CallCreateInput
): Promise<CreateResponse> {
  const validated = CallCreateSchema.parse(input);

  const body: Record<string, unknown> = {
    subject: validated.subject,
    description: validated.description,
    made_on: validated.made_on,
    duration: validated.duration,
  };

  if (validated.outcome_id) body.outcome_id = validated.outcome_id;
  if (validated.note) body.note = validated.note;

  return client.create('calls.create', body);
}

/**
 * Update an existing call
 */
export async function updateCall(
  client: TeamleaderClient,
  input: CallUpdateInput
): Promise<void> {
  const validated = CallUpdateSchema.parse(input);

  const body: Record<string, unknown> = {
    id: validated.id,
  };

  if (validated.description !== undefined) body.description = validated.description;
  if (validated.outcome_id !== undefined) body.outcome_id = validated.outcome_id;
  if (validated.made_on !== undefined) body.made_on = validated.made_on;
  if (validated.duration !== undefined) body.duration = validated.duration;
  if (validated.note !== undefined) body.note = validated.note;

  await client.request('calls.update', body);
}

/**
 * Delete a call
 */
export async function deleteCall(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('calls.delete', { id });
}
