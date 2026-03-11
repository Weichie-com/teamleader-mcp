/**
 * Custom Field Definitions Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST customFieldDefinitions.list - List custom field definitions
 * - POST customFieldDefinitions.info - Get custom field definition by id
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

export const CustomFieldsListFilterSchema = z.object({
  context: z.enum([
    'contact',
    'company',
    'deal',
    'project',
    'milestone',
    'product',
    'invoice',
    'subscription',
    'creditNote',
    'ticket',
  ]).optional().describe('Filter by the context the custom field belongs to'),
  ids: z.array(z.string().uuid()).optional().describe('Filter by custom field definition UUIDs'),
}).strict();

export type CustomFieldsListFilter = z.infer<typeof CustomFieldsListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface CustomFieldDefinition {
  id: string;
  context: string;
  label: string;
  type: string;
  configuration: {
    options?: Array<{
      id: string;
      value: string;
    }>;
  };
  required: boolean;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List custom field definitions with optional filters and pagination
 */
export async function listCustomFields(
  client: TeamleaderClient,
  filter: CustomFieldsListFilter = {},
  page?: { size?: number; number?: number }
): Promise<ApiResponse<CustomFieldDefinition[]>> {
  const validatedFilter = CustomFieldsListFilterSchema.parse(filter);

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

  return client.request<CustomFieldDefinition[]>('customFieldDefinitions.list', body);
}

/**
 * Get a custom field definition by id
 */
export async function getCustomFieldInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<CustomFieldDefinition>> {
  return client.request<CustomFieldDefinition>('customFieldDefinitions.info', { id });
}
