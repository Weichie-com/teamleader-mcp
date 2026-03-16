/**
 * Custom Field Definitions Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST customFieldDefinitions.list - List custom field definitions
 * - POST customFieldDefinitions.info - Get custom field definition by id
 * - POST customFieldDefinitions.create - Create a custom field definition
 * - POST customFieldDefinitions.update - Update a custom field definition
 * - POST customFieldDefinitions.delete - Delete a custom field definition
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

const CustomFieldContext = z.enum([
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
]);

const CustomFieldType = z.enum([
  'single_line',
  'multi_line',
  'single_select',
  'multi_select',
  'date',
  'money',
  'number',
  'boolean',
  'url',
  'email',
  'integer',
]);

export const CustomFieldCreateSchema = z.object({
  context: CustomFieldContext.describe('Entity type this custom field belongs to'),
  label: z.string().describe('Label for the custom field'),
  type: CustomFieldType.describe('Data type of the custom field'),
  required: z.boolean().optional().describe('Whether the field is required'),
  configuration: z.object({
    options: z.array(z.string()).optional().describe('Options for single_select or multi_select fields'),
  }).optional().describe('Configuration (e.g. options for select fields)'),
}).strict();

export type CustomFieldCreateInput = z.infer<typeof CustomFieldCreateSchema>;

export const CustomFieldUpdateSchema = z.object({
  id: z.string().uuid().describe('Custom field definition UUID'),
  label: z.string().optional().describe('New label for the custom field'),
  required: z.boolean().optional().describe('Whether the field is required'),
  configuration: z.object({
    options: z.array(z.string()).optional().describe('Options for single_select or multi_select fields'),
  }).optional().describe('Configuration (e.g. options for select fields)'),
}).strict();

export type CustomFieldUpdateInput = z.infer<typeof CustomFieldUpdateSchema>;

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

/**
 * Create a custom field definition
 */
export async function createCustomField(
  client: TeamleaderClient,
  input: CustomFieldCreateInput
): Promise<ApiResponse<CustomFieldDefinition>> {
  const validated = CustomFieldCreateSchema.parse(input);
  return client.request<CustomFieldDefinition>('customFieldDefinitions.create', validated);
}

/**
 * Update a custom field definition
 */
export async function updateCustomField(
  client: TeamleaderClient,
  input: CustomFieldUpdateInput
): Promise<void> {
  const validated = CustomFieldUpdateSchema.parse(input);
  await client.request('customFieldDefinitions.update', validated);
}

/**
 * Delete a custom field definition
 */
export async function deleteCustomField(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  await client.request('customFieldDefinitions.delete', { id });
}
