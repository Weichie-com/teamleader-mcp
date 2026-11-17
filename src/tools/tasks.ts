/**
 * Tasks Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST tasks.list - List tasks with filters
 * - POST tasks.info - Get task details
 * - POST tasks.create - Create a task
 * - POST tasks.update - Update a task
 * - POST tasks.complete - Mark task as complete
 * - POST tasks.reopen - Reopen a completed task
 * - POST tasks.delete - Delete a task
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const CustomerSchema = z.object({
  type: z.enum(['contact', 'company']).describe('The type of customer'),
  id: z.string().uuid().describe('The UUID of the customer'),
});

const AssigneeSchema = z.object({
  type: z.enum(['user', 'team']).describe('The type of assignee'),
  id: z.string().uuid().describe('The UUID of the user'),
});

// Field names follow tasks.list in the Teamleader Focus API. Unknown filter
// keys are ignored by Teamleader without an error, so they must match exactly.
export const TasksListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional().describe('Array of task UUIDs to filter by'),
  term: z.string().optional().describe('Searches for a term in the description'),
  customer: CustomerSchema.optional().describe('Filter by customer (contact or company)'),
  user_id: z.string().uuid().nullable().optional().describe('Tasks assigned to this user or to one of their teams; null for unassigned'),
  milestone_id: z.string().uuid().optional().describe('Filter by legacy project milestone'),
  completed: z.boolean().optional().describe('true for completed tasks, false for open tasks'),
  scheduled: z.boolean().optional().describe('Filter on scheduled tasks'),
  due_by: z.string().optional().describe('Tasks due on or before this date (YYYY-MM-DD)'),
  due_from: z.string().optional().describe('Tasks due on or after this date (YYYY-MM-DD)'),
}).strict();

export const TASK_SORT_FIELDS = ['created_at', 'due_on'] as const;

/**
 * Map the flat MCP tool arguments of teamleader_tasks_list onto the
 * tasks.list request. Also accepts the older argument names (status,
 * due_date_before, due_date_after, assignee_id) so existing prompts keep working.
 */
export function buildTasksListArgs(args: Record<string, unknown>): {
  filter?: TasksListFilter;
  page?: { size?: number; number?: number };
  sort?: { field: string; order?: 'asc' | 'desc' }[];
} {
  const filter: Record<string, unknown> = {};

  if (args.ids) filter.ids = args.ids;
  if (args.term) filter.term = args.term;
  if (args.customer_type && args.customer_id) {
    filter.customer = { type: args.customer_type, id: args.customer_id };
  }

  const userId = args.user_id ?? args.assignee_id;
  if (userId !== undefined) filter.user_id = userId;
  if (args.milestone_id) filter.milestone_id = args.milestone_id;

  if (typeof args.completed === 'boolean') {
    filter.completed = args.completed;
  } else if (args.status === 'done' || args.status === 'completed') {
    filter.completed = true;
  } else if (args.status === 'to_do' || args.status === 'open') {
    filter.completed = false;
  } else if (args.status !== undefined) {
    throw new Error(`Unsupported task status "${String(args.status)}". Teamleader tasks are only open or completed; use completed=true or completed=false.`);
  }
  if (typeof args.scheduled === 'boolean') filter.scheduled = args.scheduled;

  const dueBy = args.due_by ?? args.due_date_before;
  const dueFrom = args.due_from ?? args.due_date_after;
  if (dueBy) filter.due_by = dueBy;
  if (dueFrom) filter.due_from = dueFrom;

  const result: ReturnType<typeof buildTasksListArgs> = {};
  if (Object.keys(filter).length > 0) result.filter = filter as TasksListFilter;
  if (args.page_size || args.page_number) {
    result.page = { size: (args.page_size as number) || 20, number: (args.page_number as number) || 1 };
  }
  if (args.sort_by) {
    if (!(TASK_SORT_FIELDS as readonly string[]).includes(args.sort_by as string)) {
      throw new Error(`Unsupported sort field "${String(args.sort_by)}" for tasks. Teamleader only sorts tasks on: ${TASK_SORT_FIELDS.join(', ')}.`);
    }
    result.sort = [{ field: args.sort_by as string, order: (args.sort_order as 'asc' | 'desc') || 'asc' }];
  }
  return result;
}

export type TasksListFilter = z.infer<typeof TasksListFilterSchema>;

export const TaskCreateSchema = z.object({
  title: z.string().describe('The title of the task'),
  description: z.string().optional().describe('The description of the task'),
  due_on: z.string().optional().describe('The due date of the task (date string)'),
  assignee: AssigneeSchema.optional().describe('The user to assign the task to'),
  customer: CustomerSchema.optional().describe('The customer to link the task to'),
  deal_id: z.string().uuid().optional().describe('The deal to link the task to'),
  project_id: z.string().uuid().optional().describe('The project (new projects module) to link the task to'),
  milestone_id: z.string().uuid().optional().describe('The milestone (legacy projects module) to link the task to'),
  ticket_id: z.string().uuid().optional().describe('The ticket to link the task to'),
  work_type_id: z.string().uuid().optional().describe('The work type of the task'),
  estimated_duration: z.object({
    unit: z.literal('min'),
    value: z.number().nonnegative(),
  }).optional().describe('Estimated duration in minutes'),
  status: z.literal('to_do').optional().describe('The initial status of the task'),
}).strict();

export type TaskCreateInput = z.infer<typeof TaskCreateSchema>;

export const TaskUpdateSchema = z.object({
  id: z.string().uuid().describe('The UUID of the task to update'),
  title: z.string().optional().describe('The updated title of the task'),
  description: z.string().optional().describe('The updated description of the task'),
  due_on: z.string().optional().describe('The updated due date of the task (date string)'),
  assignee: AssigneeSchema.optional().describe('The updated assignee of the task'),
  customer: CustomerSchema.optional().describe('The updated customer linked to the task'),
  deal_id: z.string().uuid().optional().describe('The deal to link the task to'),
  project_id: z.string().uuid().optional().describe('The project (new projects module) to link the task to'),
  milestone_id: z.string().uuid().optional().describe('The milestone (legacy projects module) to link the task to'),
  ticket_id: z.string().uuid().optional().describe('The ticket to link the task to'),
  work_type_id: z.string().uuid().optional().describe('The work type of the task'),
  estimated_duration: z.object({
    unit: z.literal('min'),
    value: z.number().nonnegative(),
  }).optional().describe('Estimated duration in minutes'),
}).strict();

export type TaskUpdateInput = z.infer<typeof TaskUpdateSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Task {
  id: string;
  title: string;
  description: string | null;
  due_on: string | null;
  assignee: {
    type: string;
    id: string;
  } | null;
  customer: {
    type: string;
    id: string;
  } | null;
  status: 'to_do' | 'in_progress' | 'done' | 'blocked';
  completed_at: string | null;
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
 * List tasks with optional filters, pagination, and sorting
 */
export async function listTasks(
  client: TeamleaderClient,
  filter?: TasksListFilter,
  page?: { size?: number; number?: number },
  sort?: { field: string; order?: 'asc' | 'desc' }[]
): Promise<ApiResponse<Task[]>> {
  const body: Record<string, unknown> = {};

  if (filter) {
    body.filter = TasksListFilterSchema.parse(filter);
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

  return client.request<Task[]>('tasks.list', body);
}

/**
 * Get detailed information about a specific task
 */
export async function getTaskInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Task>> {
  z.string().uuid().parse(id, { path: ['id'] });

  return client.request<Task>('tasks.info', { id });
}

/**
 * Create a new task
 */
export async function createTask(
  client: TeamleaderClient,
  input: TaskCreateInput
): Promise<CreateResponse> {
  const validated = TaskCreateSchema.parse(input);

  const body: Record<string, unknown> = {
    title: validated.title,
  };

  if (validated.description) body.description = validated.description;
  if (validated.due_on) body.due_on = validated.due_on;
  if (validated.assignee) body.assignee = validated.assignee;
  if (validated.customer) body.customer = validated.customer;
  if (validated.deal_id) body.deal_id = validated.deal_id;
  if (validated.project_id) body.project_id = validated.project_id;
  if (validated.milestone_id) body.milestone_id = validated.milestone_id;
  if (validated.ticket_id) body.ticket_id = validated.ticket_id;
  if (validated.work_type_id) body.work_type_id = validated.work_type_id;
  if (validated.estimated_duration) body.estimated_duration = validated.estimated_duration;
  if (validated.status) body.status = validated.status;

  return client.create('tasks.create', body);
}

/**
 * Update an existing task
 */
export async function updateTask(
  client: TeamleaderClient,
  input: TaskUpdateInput
): Promise<void> {
  const validated = TaskUpdateSchema.parse(input);

  const body: Record<string, unknown> = {
    id: validated.id,
  };

  if (validated.title !== undefined) body.title = validated.title;
  if (validated.description !== undefined) body.description = validated.description;
  if (validated.due_on !== undefined) body.due_on = validated.due_on;
  if (validated.assignee !== undefined) body.assignee = validated.assignee;
  if (validated.customer !== undefined) body.customer = validated.customer;
  for (const key of ['deal_id', 'project_id', 'milestone_id', 'ticket_id', 'work_type_id', 'estimated_duration'] as const) {
    if (validated[key] !== undefined) body[key] = validated[key];
  }

  await client.request('tasks.update', body);
}

/**
 * Mark a task as complete
 */
export async function completeTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });

  await client.request('tasks.complete', { id });
}

/**
 * Reopen a completed task
 */
export async function reopenTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });

  await client.request('tasks.reopen', { id });
}

/**
 * Delete a task
 */
export async function deleteTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id, { path: ['id'] });

  await client.request('tasks.delete', { id });
}
