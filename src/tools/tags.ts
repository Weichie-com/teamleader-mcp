/**
 * Tags Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST tags.list - List all tags
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

export const TagsListSchema = z.object({}).strict();

export type TagsListFilter = z.infer<typeof TagsListSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Tag {
  id: string;
  tag: string;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List all tags with optional pagination
 */
export async function listTags(
  client: TeamleaderClient,
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Tag[]>> {
  const body: Record<string, unknown> = {};

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request<Tag[]>('tags.list', body);
}
