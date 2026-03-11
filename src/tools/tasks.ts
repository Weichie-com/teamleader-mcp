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
  type: z.literal('user').describe('The type of assignee'),
  id: z.string().uuid().describe('The UUID of the user'),
});

export const TasksListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional().describe('Array of task UUIDs to filter by'),
  term: z.string().optional().describe('Search term to filter tasks'),
  customer: CustomerSchema.optional().describe('Filter by customer (contact or company)'),
  assignee_id: z.string().uuid().optional().describe('Filter by assignee UUID'),
  status: z.enum(['to_do', 'in_progress', 'done', 'blocked']).optional().describe('Filter by task status'),
  due_date_before: z.string().optional().describe('Filter tasks due before this date'),
  due_date_after: z.string().optional().describe('Filter tasks due after this date'),
}).strict();

export type TasksListFilter = z.infer<typeof TasksListFilterSchema>;

export const TaskCreateSchema = z.object({
  title: z.string().describe('The title of the task'),
  description: z.string().optional().describe('The description of the task'),
  due_on: z.string().optional().describe('The due date of the task (date string)'),
  assignee: AssigneeSchema.optional().describe('The user to assign the task to'),
  customer: CustomerSchema.optional().describe('The customer to link the task to'),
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
  z.string().uuid().parse(id);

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

  await client.request('tasks.update', body);
}

/**
 * Mark a task as complete
 */
export async function completeTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('tasks.complete', { id });
}

/**
 * Reopen a completed task
 */
export async function reopenTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('tasks.reopen', { id });
}

/**
 * Delete a task
 */
export async function deleteTask(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('tasks.delete', { id });
}
