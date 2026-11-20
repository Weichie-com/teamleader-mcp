/**
 * Time Tracking Tools for Teamleader Focus
 * 
 * API Endpoints:
 * - POST timeTracking.list - List time tracking entries
 * - POST timeTracking.info - Get time tracking details
 * - POST timeTracking.add - Add a time tracking entry
 * - POST timeTracking.update - Update a time tracking entry
 * - POST timeTracking.delete - Delete a time tracking entry
 */

import { z } from 'zod';
import { TeamleaderApiError } from '../client/teamleader.js';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';
import { dateTimeFilter } from './date-filter.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

// timeTracking.add accepts nextgenTask (new projects); update, list and timers do not
const ADD_SUBJECT_TYPES = ['company', 'contact', 'event', 'milestone', 'nextgenTask', 'ticket', 'todo'] as const;
const SUBJECT_TYPES = ['company', 'contact', 'event', 'todo', 'milestone', 'ticket'] as const;

const AddSubjectSchema = z.object({
  type: z.enum(ADD_SUBJECT_TYPES),
  id: z.string().uuid(),
});

const SubjectSchema = z.object({
  type: z.enum(SUBJECT_TYPES),
  id: z.string().uuid(),
});

const CustomFieldValueSchema = z.object({
  id: z.string().uuid(),
  value: z.unknown(),
});

// Filter schema for listing time tracking
export const TimeTrackingListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  user_id: z.string().uuid().optional(),
  started_after: dateTimeFilter('started_after', 'start').optional().describe('Filter on entries started on or after this date (inclusive)'),
  started_before: dateTimeFilter('started_before', 'end').optional().describe('Filter on entries started on or before this date (inclusive)'),
  ended_after: dateTimeFilter('ended_after', 'start').optional().describe('Filter on entries ended on or after this date (inclusive)'),
  ended_before: dateTimeFilter('ended_before', 'end').optional().describe('Filter on entries ended on or before this date (inclusive)'),
  subject: SubjectSchema.optional(),
}).strict();

// Schema for adding a time tracking entry
export const TimeTrackingAddSchema = z.object({
  user_id: z.string().uuid().optional().describe('When not provided, tracks time for current user'),
  work_type_id: z.string().uuid().optional(),
  started_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'started_on must be a date in YYYY-MM-DD format').optional().describe('Date in YYYY-MM-DD format, used with duration instead of started_at'),
  started_at: z.string().optional().describe('ISO 8601 datetime'),
  ended_at: z.string().optional().describe('ISO 8601 datetime'),
  duration: z.number().int().positive().optional().describe('Duration in seconds, used when ended_at is not provided'),
  description: z.string().optional(),
  subject: AddSubjectSchema.optional(),
  invoiceable: z.boolean().optional().default(true),
}).strict()
  .refine((v) => v.started_at !== undefined || v.started_on !== undefined, {
    message: 'Give started_at (with ended_at or duration) or started_on (with duration)',
    path: ['started_at'],
  })
  .refine((v) => v.ended_at !== undefined || v.duration !== undefined, {
    message: 'Give ended_at or duration (in seconds)',
    path: ['ended_at'],
  })
  .refine((v) => v.started_at !== undefined || v.ended_at === undefined, {
    message: 'ended_at needs started_at; with started_on use duration',
    path: ['ended_at'],
  })
  // timeTracking.add takes one of three bodies (official API spec):
  // started_at + ended_at, started_at + duration, or started_on + duration.
  .transform(({ started_at, started_on, ended_at, duration, ...rest }) => {
    if (started_at !== undefined && ended_at !== undefined) return { ...rest, started_at, ended_at };
    if (started_at !== undefined) return { ...rest, started_at, duration: duration as number };
    return { ...rest, started_on: started_on as string, duration: duration as number };
  });

// Schema for updating a time tracking entry
// Time fields are optional on update, but once any of them is sent Teamleader
// wants a complete pair, like on add: started_at + ended_at, started_at +
// duration, or started_on + duration (a duration alone fails with
// "started_on must be present").
const hasTimeFields = (v: { started_at?: string; started_on?: string; ended_at?: string; duration?: number }) =>
  v.started_at !== undefined || v.started_on !== undefined || v.ended_at !== undefined || v.duration !== undefined;

export const TimeTrackingUpdateSchema = z.object({
  id: z.string().uuid(),
  work_type_id: z.string().uuid().optional().nullable(),
  started_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'started_on must be a date in YYYY-MM-DD format').optional().describe('Date in YYYY-MM-DD format, used with duration instead of started_at'),
  started_at: z.string().optional().describe('ISO 8601 datetime'),
  ended_at: z.string().optional().describe('ISO 8601 datetime'),
  duration: z.number().int().positive().optional().describe('Duration in seconds'),
  description: z.string().optional().nullable(),
  subject: SubjectSchema.optional().nullable(),
  invoiceable: z.boolean().optional(),
}).strict()
  .refine((v) => !hasTimeFields(v) || v.started_at !== undefined || v.started_on !== undefined, {
    message: 'When changing the time, give started_at (with ended_at or duration) or started_on (with duration)',
    path: ['started_at'],
  })
  .refine((v) => !hasTimeFields(v) || v.ended_at !== undefined || v.duration !== undefined, {
    message: 'When changing the time, give ended_at or duration (in seconds)',
    path: ['ended_at'],
  })
  .refine((v) => v.started_at !== undefined || v.ended_at === undefined, {
    message: 'ended_at needs started_at; with started_on use duration',
    path: ['ended_at'],
  })
  .transform(({ started_at, started_on, ended_at, duration, ...rest }) => {
    if (started_at !== undefined && ended_at !== undefined) return { ...rest, started_at, ended_at };
    if (started_at !== undefined) return { ...rest, started_at, duration };
    if (started_on !== undefined) return { ...rest, started_on, duration };
    return rest;
  });

export type TimeTrackingListFilter = z.input<typeof TimeTrackingListFilterSchema>;
export type TimeTrackingAddInput = z.input<typeof TimeTrackingAddSchema>;
export type TimeTrackingUpdateInput = z.input<typeof TimeTrackingUpdateSchema>;
export type AddSubjectType = (typeof ADD_SUBJECT_TYPES)[number];
export type SubjectType = (typeof SUBJECT_TYPES)[number];

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Money {
  amount: number;
  currency: string;
}

export interface TimeTracking {
  id: string;
  user: {
    type: string;
    id: string;
  };
  work_type?: {
    type: string;
    id: string;
  } | null;
  started_on: string;
  started_at: string;
  ended_at: string;
  duration: number;  // in seconds
  description: string | null;
  subject?: {
    type: string;
    id: string;
  } | null;
  invoiceable: boolean;
  locked?: boolean;
  updatable?: boolean;
  billing_info?: {
    billed: boolean;
    invoice?: {
      type: string;
      id: string;
    } | null;
  };
  hourly_rate?: Money | null;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/** The only sort field timeTracking.list accepts (official API spec); started_at answers 400. */
export const TIME_TRACKING_SORT_FIELDS = ['starts_on'] as const;
export type TimeTrackingSortField = (typeof TIME_TRACKING_SORT_FIELDS)[number];

/**
 * Build the sort for timeTracking.list. `started_at` was offered by earlier
 * versions of the tool, so it maps to `starts_on` instead of failing.
 */
export function buildTimeTrackingSort(
  sortBy: unknown,
  sortOrder?: unknown
): Array<{ field: TimeTrackingSortField; order: 'asc' | 'desc' }> | undefined {
  if (sortBy === undefined || sortBy === null || sortBy === '') return undefined;
  const field = sortBy === 'started_at' ? 'starts_on' : sortBy;
  if (!TIME_TRACKING_SORT_FIELDS.includes(field as TimeTrackingSortField)) {
    throw new Error(`sort_by must be one of: ${TIME_TRACKING_SORT_FIELDS.join(', ')}`);
  }
  const order = sortOrder === 'desc' ? 'desc' : 'asc';
  return [{ field: field as TimeTrackingSortField, order }];
}

/**
 * List time tracking entries with optional filters
 */
export async function listTimeTracking(
  client: TeamleaderClient,
  filter: TimeTrackingListFilter = {},
  page?: { size?: number; number?: number },
  sort?: Array<{ field: TimeTrackingSortField; order?: 'asc' | 'desc' }>,
  includes?: string[]
): Promise<ApiResponse<TimeTracking[]>> {
  const validatedFilter = TimeTrackingListFilterSchema.parse(filter);
  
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
  
  return client.request<TimeTracking[]>('timeTracking.list', body);
}

/**
 * Get time tracking entry details by ID
 */
export async function getTimeTrackingInfo(
  client: TeamleaderClient,
  id: string,
  includes?: string[]
): Promise<ApiResponse<TimeTracking>> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  const body: Record<string, unknown> = { id };
  
  if (includes && includes.length > 0) {
    body.includes = includes.join(',');
  }
  
  return client.request<TimeTracking>('timeTracking.info', body);
}

/**
 * Add a new time tracking entry
 */
export async function addTimeTracking(
  client: TeamleaderClient,
  input: TimeTrackingAddInput
): Promise<CreateResponse> {
  const validated = TimeTrackingAddSchema.parse(input);
  
  return client.create('timeTracking.add', validated);
}

/**
 * Update an existing time tracking entry
 */
export async function updateTimeTracking(
  client: TeamleaderClient,
  input: TimeTrackingUpdateInput
): Promise<void> {
  const validated = TimeTrackingUpdateSchema.parse(input);
  
  await client.request('timeTracking.update', validated);
}

/**
 * Delete a time tracking entry
 */
export async function deleteTimeTracking(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  await client.request('timeTracking.delete', { id });
}

// ============================================================================
// TIMER FUNCTIONS
// ============================================================================

/**
 * Get the current running timer for the authenticated user
 */
export async function getCurrentTimer(
  client: TeamleaderClient
): Promise<ApiResponse<TimeTracking | null>> {
  try {
    return await client.request<TimeTracking | null>('timers.current', {});
  } catch (error) {
    // Teamleader answers 404 "You have no running timer" when nothing runs: that is an empty result
    if (error instanceof TeamleaderApiError && error.status === 404) {
      return { data: null };
    }
    throw error;
  }
}

/**
 * Start a timer
 */
export async function startTimer(
  client: TeamleaderClient,
  workTypeId?: string,
  description?: string,
  subject?: { type: SubjectType; id: string },
  invoiceable?: boolean
): Promise<CreateResponse> {
  const body: Record<string, unknown> = {};
  
  if (workTypeId) {
    z.string().uuid().parse(workTypeId, { path: ['work_type_id'] });
    body.work_type_id = workTypeId;
  }
  if (description) body.description = description;
  if (subject) body.subject = subject;
  if (invoiceable !== undefined) body.invoiceable = invoiceable;
  
  return client.create('timers.start', body);
}

/**
 * Update a running timer
 */
export async function updateTimer(
  client: TeamleaderClient,
  id: string,
  updates: {
    work_type_id?: string | null;
    description?: string | null;
    subject?: { type: SubjectType; id: string } | null;
    invoiceable?: boolean;
    started_at?: string;
  }
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  await client.request('timers.update', { id, ...updates });
}

/**
 * Stop a running timer
 */
export async function stopTimer(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  
  await client.request('timers.stop', { id });
}

/**
 * Resume a previously stopped time tracking entry by id. Note: the
 * Teamleader Focus endpoint lives under timeTracking, not timers.
 */
export async function resumeTimer(
  client: TeamleaderClient,
  id: string,
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });

  await client.request('timeTracking.resume', { id });
}
