/**
 * Lookup lists for Teamleader Focus
 *
 * API Endpoints:
 * - POST dealSources.list - Deal sources (deal.source_id)
 * - POST activityTypes.list - Activity types (events)
 * - POST callOutcomes.list - Call outcomes (calls.complete)
 * - POST workTypes.list - Work types (tasks, time tracking)
 */

import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

export const LOOKUP_ENDPOINTS = {
  teamleader_deal_sources_list: { endpoint: 'dealSources.list', term: true },
  teamleader_activity_types_list: { endpoint: 'activityTypes.list', term: false },
  teamleader_call_outcomes_list: { endpoint: 'callOutcomes.list', term: false, noFilter: true },
  teamleader_work_types_list: { endpoint: 'workTypes.list', term: true },
} as const;

export type LookupTool = keyof typeof LOOKUP_ENDPOINTS;

/**
 * List a lookup collection. callOutcomes.list only accepts paging.
 */
export async function listLookup(
  client: TeamleaderClient,
  tool: LookupTool,
  options: { ids?: string[]; term?: string; page_size?: number; page_number?: number } = {}
): Promise<ApiResponse<Array<{ id: string; name: string }>>> {
  const spec = LOOKUP_ENDPOINTS[tool];
  const body: Record<string, unknown> = {
    page: { size: options.page_size || 100, number: options.page_number || 1 },
  };
  if (!('noFilter' in spec)) {
    const filter: Record<string, unknown> = {};
    if (options.ids?.length) filter.ids = options.ids;
    if (spec.term && options.term) filter.term = options.term;
    if (Object.keys(filter).length) body.filter = filter;
  }
  return client.request(spec.endpoint, body);
}
