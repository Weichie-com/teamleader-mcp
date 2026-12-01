/**
 * Meetings Tools for Teamleader Focus
 *
 * API Endpoints (per @teamleader/focus-api-specification 1.251.0):
 * - POST meetings.list          - List meetings (filter: ids, employee, dates, milestone, group, term, recurrence)
 * - POST meetings.info          - Get meeting details
 * - POST meetings.schedule      - Schedule a new meeting
 * - POST meetings.update        - Update a meeting
 * - POST meetings.complete      - Mark a meeting as complete
 * - POST meetings.delete        - Delete a meeting
 * - POST meetings.createReport  - Create a report for a meeting
 *
 * Meetings are not calendar events: events.* is the plain agenda, meetings.*
 * carries a customer, attendees, a project or milestone link and a report.
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const AttendeeSchema = z.object({
  type: z.enum(['user', 'contact']).describe('Attendee type'),
  id: z.string().uuid().describe('Attendee UUID'),
}).strict();

const CustomerSchema = z.object({
  type: z.enum(['contact', 'company']).describe('Customer type'),
  id: z.string().uuid().describe('Customer UUID'),
}).strict();

const AddressSchema = z.object({
  line_1: z.string().nullable(),
  postal_code: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().describe('Country code, e.g. BE'),
  area_level_two_id: z.string().uuid().optional(),
}).strict();

// The spec models location as a oneOf: a bare type, a type with an address,
// or a contact/company id with its address.
const LocationSchema = z.object({
  type: z.string().min(1),
  id: z.string().uuid().optional(),
  address: AddressSchema.optional(),
}).strict().refine((loc) => !loc.id || !!loc.address, {
  message: 'location.address is required when location.id is set',
  path: ['address'],
});

const CustomFieldValueSchema = z.object({
  id: z.string().uuid(),
  value: z.unknown(),
}).strict();

const hasUserAttendee = (attendees: Array<{ type: string }>) => attendees.some((a) => a.type === 'user');

export const MeetingsListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  employee_id: z.string().uuid().optional(),
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  milestone_id: z.string().uuid().optional(),
  group_id: z.string().uuid().optional(),
  term: z.string().optional(),
  recurrence_id: z.string().uuid().optional(),
}).strict().refine((f) => !(f.milestone_id && f.group_id), {
  message: 'group_id cannot be combined with milestone_id',
  path: ['group_id'],
});

export type MeetingsListFilter = z.infer<typeof MeetingsListFilterSchema>;

export const MeetingsListOptionsSchema = z.object({
  page: z.object({ size: z.number().int().positive().optional(), number: z.number().int().positive().optional() }).optional(),
  sort: z.array(z.object({ field: z.literal('scheduled_at'), order: z.enum(['asc', 'desc']).optional() }).strict()).optional(),
  include_tracked_time: z.boolean().optional(),
}).strict();

export type MeetingsListOptions = z.infer<typeof MeetingsListOptionsSchema>;

const linkRules = <T extends { project_id?: string | null; milestone_id?: string | null; group_id?: string | null }>(
  schema: z.ZodType<T>,
) =>
  schema
    .refine((m) => !(m.project_id && m.milestone_id), {
      message: 'project_id and milestone_id are mutually exclusive',
      path: ['milestone_id'],
    })
    .refine((m) => !m.group_id || !!m.project_id, {
      message: 'group_id requires project_id',
      path: ['group_id'],
    });

const MeetingScheduleBase = z.object({
  title: z.string().min(1),
  starts_at: z.string().min(1).describe('ISO 8601 datetime'),
  ends_at: z.string().min(1).describe('ISO 8601 datetime'),
  description: z.string().optional(),
  attendees: z.array(AttendeeSchema).min(1).refine(hasUserAttendee, {
    message: 'at least one user attendee must be present',
  }),
  customer: CustomerSchema.optional(),
  location: LocationSchema.optional(),
  project_id: z.string().uuid().optional(),
  group_id: z.string().uuid().optional(),
  milestone_id: z.string().uuid().optional(),
  deal_id: z.string().uuid().optional(),
  work_order_id: z.string().uuid().optional(),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
}).strict();

export const MeetingScheduleSchema = linkRules(MeetingScheduleBase);
export type MeetingScheduleInput = z.infer<typeof MeetingScheduleBase>;

const MeetingUpdateBase = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).optional(),
  starts_at: z.string().min(1).optional(),
  ends_at: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  attendees: z.array(AttendeeSchema).min(1).refine(hasUserAttendee, {
    message: 'when provided, at least one user attendee must be present',
  }).optional(),
  customer: CustomerSchema.nullable().optional(),
  location: LocationSchema.optional(),
  project_id: z.string().uuid().nullable().optional(),
  group_id: z.string().uuid().nullable().optional(),
  milestone_id: z.string().uuid().nullable().optional(),
  deal_id: z.string().uuid().nullable().optional(),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
}).strict();

export const MeetingUpdateSchema = linkRules(MeetingUpdateBase);
export type MeetingUpdateInput = z.infer<typeof MeetingUpdateBase>;

export const MeetingCreateReportSchema = z.object({
  id: z.string().uuid().describe('Meeting UUID'),
  attach_to: z.object({
    type: z.enum(['contact', 'company', 'deal']),
    id: z.string().uuid(),
  }).strict(),
  summary: z.string().optional(),
  custom_fields: z.array(CustomFieldValueSchema).optional(),
}).strict();

export type MeetingCreateReportInput = z.infer<typeof MeetingCreateReportSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

type Ref<T extends string> = { type: T; id: string };
type Duration = { unit: string; value: number };

export interface Meeting {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  created_by?: Ref<string> | null;
  scheduled_at: string;
  duration: Duration;
  tracked_time?: { total: Duration };
  estimated_time?: { total: Duration } | null;
  customer: Ref<'contact' | 'company'> | null;
  project: Ref<'project'> | null;
  milestone: Ref<'milestone'> | null;
  attendees: Array<Ref<'user' | 'contact'>>;
  status: string;
  recurrence?: Ref<'recurrence'> | null;
  [key: string]: unknown;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

export async function listMeetings(
  client: TeamleaderClient,
  filter: MeetingsListFilter = {},
  options: MeetingsListOptions = {},
): Promise<ApiResponse<Meeting[]>> {
  const validatedFilter = MeetingsListFilterSchema.parse(filter);
  const opts = MeetingsListOptionsSchema.parse(options);

  const body: Record<string, unknown> = {};
  if (Object.keys(validatedFilter).length > 0) body.filter = validatedFilter;
  if (opts.page) body.page = { size: opts.page.size || 20, number: opts.page.number || 1 };
  if (opts.sort?.length) body.sort = opts.sort;
  if (opts.include_tracked_time) body.includes = 'tracked_time';

  return client.request<Meeting[]>('meetings.list', body);
}

export async function getMeetingInfo(
  client: TeamleaderClient,
  id: string,
  includeTrackedTime = false,
): Promise<ApiResponse<Meeting>> {
  z.string().uuid().parse(id, { path: ['id'] });
  const body: Record<string, unknown> = { id };
  if (includeTrackedTime) body.includes = 'tracked_time';
  return client.request<Meeting>('meetings.info', body);
}

// Teamleader rejects an empty string for these fields ("must be a non-empty
// string or must be null"), and models often send "" to mean "no value".
const isBlank = (value: unknown): boolean => typeof value === 'string' && value.trim() === '';

const SCHEDULE_OPTIONAL_STRINGS = [
  'description', 'project_id', 'group_id', 'milestone_id', 'deal_id', 'work_order_id',
] as const;

const UPDATE_NULLABLE_FIELDS = [
  'description', 'project_id', 'group_id', 'milestone_id', 'deal_id',
] as const;

/** Drops blank optional strings so schedule never sends "". */
export function normalizeScheduleInput(input: MeetingScheduleInput): MeetingScheduleInput {
  const out: Record<string, unknown> = { ...input };
  for (const key of SCHEDULE_OPTIONAL_STRINGS) {
    if (isBlank(out[key])) delete out[key];
  }
  return out as MeetingScheduleInput;
}

/** Turns blank nullable strings into null so update clears the field instead of failing. */
export function normalizeUpdateInput(input: MeetingUpdateInput): MeetingUpdateInput {
  const out: Record<string, unknown> = { ...input };
  for (const key of UPDATE_NULLABLE_FIELDS) {
    if (isBlank(out[key])) out[key] = null;
  }
  return out as MeetingUpdateInput;
}

export async function scheduleMeeting(
  client: TeamleaderClient,
  input: MeetingScheduleInput,
): Promise<CreateResponse> {
  const validated = MeetingScheduleSchema.parse(normalizeScheduleInput(input));
  return client.create('meetings.schedule', validated);
}

export async function updateMeeting(
  client: TeamleaderClient,
  input: MeetingUpdateInput,
): Promise<void> {
  const validated = MeetingUpdateSchema.parse(normalizeUpdateInput(input));
  await client.request('meetings.update', validated);
}

export async function completeMeeting(client: TeamleaderClient, id: string): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  await client.request('meetings.complete', { id });
}

export async function deleteMeeting(client: TeamleaderClient, id: string): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });
  await client.request('meetings.delete', { id });
}

export async function createMeetingReport(
  client: TeamleaderClient,
  input: MeetingCreateReportInput,
): Promise<CreateResponse> {
  const validated = MeetingCreateReportSchema.parse(input);
  return client.create('meetings.createReport', validated);
}
