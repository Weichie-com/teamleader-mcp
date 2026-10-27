/**
 * Planning (read-only) for Teamleader Focus
 *
 * API Endpoints:
 * - POST plannableItems.list - Tasks, meetings, calls and days off that can be planned
 * - POST reservations.list - Planned time blocks
 * - POST userAvailability.daily / userAvailability.total - Available versus planned time per user
 * - POST users.listDaysOff - Days off of one user
 * - POST closingDays.list - Closing days of the account
 * - POST dayOffTypes.list - Day off types
 *
 * Docs: https://developer.focus.teamleader.eu/docs/api/<endpoint-name>
 */

import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

export type Assignee = { type: 'user' | 'team'; id: string };

export interface PlanningListOptions {
  page_size?: number;
  page_number?: number;
}

const page = (o: PlanningListOptions) => ({ size: o.page_size || 20, number: o.page_number || 1 });

function compactFilter(filter: Record<string, unknown>): Record<string, unknown> | undefined {
  const out = Object.fromEntries(
    Object.entries(filter).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))
  );
  return Object.keys(out).length ? out : undefined;
}

export async function listPlannableItems(
  client: TeamleaderClient,
  filter: {
    ids?: string[];
    types?: string[];
    term?: string;
    start_date?: string;
    end_date?: string;
    project_ids?: string[];
    assignees?: Assignee[];
    work_type_ids?: string[];
    completion_statuses?: string[];
    planned_time_statuses?: string[];
  },
  options: PlanningListOptions = {}
): Promise<ApiResponse<unknown[]>> {
  const body: Record<string, unknown> = { page: page(options) };
  const f = compactFilter(filter);
  if (f) body.filter = f;
  return client.request('plannableItems.list', body);
}

export async function listReservations(
  client: TeamleaderClient,
  filter: {
    plannable_item_ids?: string[];
    project_ids?: string[];
    work_type_ids?: string[];
    start_date?: string;
    end_date?: string;
    assignees?: Assignee[];
    source_types?: string[];
    term?: string;
  },
  options: PlanningListOptions = {}
): Promise<ApiResponse<unknown[]>> {
  const body: Record<string, unknown> = { page: page(options) };
  const f = compactFilter(filter);
  if (f) body.filter = f;
  return client.request('reservations.list', body);
}

/** Daily allows at most 100 days per call, total allows 20.000. */
export async function userAvailability(
  client: TeamleaderClient,
  mode: 'daily' | 'total',
  period: { start_date: string; end_date: string },
  assignees: Assignee[] | undefined,
  options: PlanningListOptions = {}
): Promise<ApiResponse<unknown[]>> {
  const body: Record<string, unknown> = { period, page: page(options) };
  if (assignees?.length) body.filter = { assignees };
  return client.request(`userAvailability.${mode}`, body);
}

export async function listUserDaysOff(
  client: TeamleaderClient,
  userId: string,
  filter: { starts_after?: string; ends_before?: string },
  options: PlanningListOptions = {}
): Promise<ApiResponse<unknown[]>> {
  const body: Record<string, unknown> = { id: userId, page: page(options) };
  const f = compactFilter(filter);
  if (f) body.filter = f;
  return client.request('users.listDaysOff', body);
}

export async function listClosingDays(
  client: TeamleaderClient,
  filter: { date_after?: string; date_before?: string },
  options: PlanningListOptions = {}
): Promise<ApiResponse<unknown[]>> {
  const body: Record<string, unknown> = { page: page(options) };
  const f = compactFilter(filter);
  if (f) body.filter = f;
  return client.request('closingDays.list', body);
}

export async function listDayOffTypes(client: TeamleaderClient): Promise<ApiResponse<unknown[]>> {
  return client.request('dayOffTypes.list', {});
}
