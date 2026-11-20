/**
 * Projects V2 Tools for Teamleader Focus
 * 
 * API Endpoints (New Projects Module):
 * - POST projects-v2/projects.list - List projects
 * - POST projects-v2/projects.info - Get project details
 * - POST projects-v2/projects.create - Create a new project
 * - POST projects-v2/projects.update - Update a project
 * - POST projects-v2/projects.close - Close a project
 * - POST projects-v2/projects.reopen - Reopen a project
 * - POST projects-v2/tasks.list - List project tasks
 * - POST projects-v2/tasks.info - Get task details
 * - POST projects-v2/tasks.create - Create a task
 * - POST projects-v2/tasks.update - Update a task
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const MoneySchema = z.object({
  amount: z.number(),
  currency: z.string().default('EUR'),
});

const CustomerFilterSchema = z.object({
  type: z.enum(['contact', 'company']),
  id: z.string().uuid(),
});

const TimeValueSchema = z.object({
  value: z.number().describe('Value in seconds'),
  unit: z.literal('seconds').default('seconds'),
});

// Project list filter
export const ProjectsListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  status: z.enum(['open', 'planned', 'running', 'overdue', 'over_budget', 'closed']).optional(),
  quotation_ids: z.array(z.string().uuid()).optional(),
  deal_ids: z.array(z.string().uuid()).optional(),
  term: z.string().optional().describe('Filters on project number, title, customer names, assignee names and owner names'),
  customers: z.array(CustomerFilterSchema).optional(),
}).strict();

// Project create schema
export const ProjectCreateSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  owner_ids: z.array(z.string().uuid()).optional().describe('Additional owner user IDs'),
  time_budget: TimeValueSchema.optional(),
  billing_method: z.enum(['time_and_materials', 'fixed_price', 'non_billable']).optional(),
  fixed_price: MoneySchema.optional().describe('Only if billing_method is fixed_price'),
  external_budget: MoneySchema.optional().describe('Also known as "budget"'),
  internal_budget: MoneySchema.optional().describe('Also known as "cost budget"'),
  start_date: z.string().optional().describe('YYYY-MM-DD'),
  end_date: z.string().optional().describe('YYYY-MM-DD'),
  purchase_order_number: z.string().optional(),
  company_entity_id: z.string().uuid().optional().describe('Department ID'),
  customer_ids: z.array(CustomerFilterSchema).optional(),
  color: z.enum([
    '#00B2B2', '#008A8C', '#992600', '#ED9E00', '#D157D3',
    '#A400B2', '#0071F2', '#004DA6', '#64788F', '#C0C0C4',
    '#82828C', '#1A1C20'
  ]).optional(),
}).strict();

// Project update schema
export const ProjectUpdateSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  time_budget: TimeValueSchema.optional().nullable(),
  billing_method: z.enum(['time_and_materials', 'fixed_price', 'non_billable']).optional(),
  fixed_price: MoneySchema.optional().nullable(),
  external_budget: MoneySchema.optional().nullable(),
  internal_budget: MoneySchema.optional().nullable(),
  start_date: z.string().optional().nullable(),
  end_date: z.string().optional().nullable(),
  purchase_order_number: z.string().optional().nullable(),
  company_entity_id: z.string().uuid().optional().nullable(),
  color: z.enum([
    '#00B2B2', '#008A8C', '#992600', '#ED9E00', '#D157D3',
    '#A400B2', '#0071F2', '#004DA6', '#64788F', '#C0C0C4',
    '#82828C', '#1A1C20'
  ]).optional(),
}).strict();

// Task list filter
export const TasksListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional(),
  project_id: z.string().uuid().optional().describe('Filter tasks by project'),
}).strict();

// Task create schema
export const TaskCreateSchema = z.object({
  project_id: z.string().uuid(),
  title: z.string().min(1),
  group_id: z.string().uuid().optional().describe('Project group to add task to'),
  work_type_id: z.string().uuid().optional(),
  description: z.string().optional(),
  billing_method: z.enum([
    'user_rate', 'work_type_rate', 'custom_rate',
    'fixed_price', 'parent_fixed_price', 'non_billable'
  ]).optional(),
  fixed_price: MoneySchema.optional().describe('Only if billing_method is fixed_price'),
  external_budget: MoneySchema.optional(),
  internal_budget: MoneySchema.optional(),
  custom_rate: MoneySchema.optional().describe('Only if billing_method is custom_rate'),
  start_date: z.string().optional().describe('YYYY-MM-DD'),
  end_date: z.string().optional().describe('YYYY-MM-DD'),
  time_estimated: TimeValueSchema.optional(),
  assignee_ids: z.array(z.union([
    z.string().uuid(),
    z.object({ type: z.enum(['user', 'team']), id: z.string().uuid() }).strict(),
  ])).optional().describe('User UUIDs, or {type: "user"|"team", id} objects'),
}).strict();

// Task update schema
export const TaskUpdateSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).optional(),
  group_id: z.string().uuid().optional().nullable(),
  work_type_id: z.string().uuid().optional().nullable(),
  description: z.string().optional().nullable(),
  status: z.enum(['to_do', 'in_progress', 'on_hold', 'done']).optional(),
  billing_method: z.enum([
    'user_rate', 'work_type_rate', 'custom_rate',
    'fixed_price', 'parent_fixed_price', 'non_billable'
  ]).optional(),
  fixed_price: MoneySchema.optional().nullable(),
  external_budget: MoneySchema.optional().nullable(),
  internal_budget: MoneySchema.optional().nullable(),
  custom_rate: MoneySchema.optional().nullable(),
  start_date: z.string().optional().nullable(),
  end_date: z.string().optional().nullable(),
  time_estimated: TimeValueSchema.optional().nullable(),
}).strict();

export type ProjectsListFilter = z.infer<typeof ProjectsListFilterSchema>;
export type TasksListFilter = z.infer<typeof TasksListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

interface ProjectOwner {
  type: 'user';
  id: string;
}

interface ProjectAssignee {
  assignee: {
    type: 'user' | 'team';
    id: string;
  };
  assign_type: 'manual' | 'auto_assigned' | 'manual_and_auto_assigned';
}

interface ProjectCustomer {
  type: 'contact' | 'company';
  id: string;
}

interface TimeValue {
  value: number;
  unit: 'seconds';
}

interface Money {
  amount: number;
  currency: string;
}

export interface Project {
  id: string;
  project_key: number;
  title: string;
  description: string | null;
  status: 'open' | 'closed';
  billing_method: 'time_and_materials' | 'fixed_price' | 'non_billable';
  time_budget: TimeValue | null;
  time_estimated: TimeValue | null;
  time_tracked: TimeValue | null;
  amount_billed: Money | null;
  amount_unbilled: Money | null;
  amount_paid: Money | null;
  external_budget: Money | null;
  external_budget_spent: Money | null;
  internal_budget: Money | null;
  price: Money | null;
  fixed_price: Money | null;
  calculated_price: Money | null;
  cost: Money | null;
  margin: Money | null;
  margin_percentage: number | null;
  start_date: string | null;
  end_date: string | null;
  purchase_order_number?: string | null;
  company_entity: { type: string; id: string } | null;
  owners: ProjectOwner[];
  color: string;
  assignees: ProjectAssignee[];
  customers: ProjectCustomer[];
  deals: { type: 'deal'; id: string }[];
  quotations: { type: 'quotation'; id: string }[];
  web_url?: string;
}

export interface ProjectTask {
  id: string;
  project: { type: 'nextgenProject'; id: string };
  group: { type: 'nextgenProjectGroup'; id: string } | null;
  work_type: { type: 'workType'; id: string } | null;
  status: 'to_do' | 'in_progress' | 'on_hold' | 'done';
  title: string;
  description?: string | null;
  billing_method: string;
  billing_status: string;
  custom_rate: Money | null;
  amount_billed: Money | null;
  external_budget: Money | null;
  external_budget_spent: Money | null;
  internal_budget: Money | null;
  price: Money | null;
  unit_price: Money;
  fixed_price: Money | null;
  cost: Money | null;
  unit_cost: Money | null;
  margin: Money | null;
  margin_percentage: number | null;
  assignees: ProjectAssignee[];
  start_date: string | null;
  end_date: string | null;
  time_estimated: TimeValue | null;
  time_tracked: TimeValue | null;
}

// ============================================================================
// TOOL IMPLEMENTATIONS
// ============================================================================

/**
 * List projects from Teamleader Focus (new projects module)
 */
export async function projectsList(
  client: TeamleaderClient,
  filter?: ProjectsListFilter
): Promise<ApiResponse<Project[]>> {
  const body: Record<string, unknown> = {};
  
  if (filter) {
    const validated = ProjectsListFilterSchema.parse(filter);
    body.filter = validated;
  }
  
  body.page = { size: 100, number: 1 };
  body.includes = 'custom_fields';
  
  return client.request<Project[]>('projects-v2/projects.list', body);
}

/**
 * Get details of a specific project
 */
export async function projectsInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Project>> {
  // projects.info does NOT accept `custom_fields` as an include (that token is
  // only valid on projects.list); custom fields are returned by default here.
  // Sending any unsupported include triggers "includes must be valid", so we
  // send no includes at all.
  return client.request<Project>('projects-v2/projects.info', { id });
}

/**
 * Create a new project
 */
export async function projectsCreate(
  client: TeamleaderClient,
  data: z.infer<typeof ProjectCreateSchema>
): Promise<string> {
  const validated = ProjectCreateSchema.parse(data);
  
  const body: Record<string, unknown> = {
    title: validated.title,
  };
  
  if (validated.description) body.description = validated.description;
  if (validated.owner_ids) body.owner_ids = validated.owner_ids;
  if (validated.time_budget) body.time_budget = validated.time_budget;
  if (validated.billing_method) body.billing_method = validated.billing_method;
  if (validated.fixed_price) body.fixed_price = validated.fixed_price;
  if (validated.external_budget) body.external_budget = validated.external_budget;
  if (validated.internal_budget) body.internal_budget = validated.internal_budget;
  if (validated.start_date) body.start_date = validated.start_date;
  if (validated.end_date) body.end_date = validated.end_date;
  if (validated.purchase_order_number) body.purchase_order_number = validated.purchase_order_number;
  if (validated.company_entity_id) body.company_entity_id = validated.company_entity_id;
  if (validated.customer_ids) body.customer_ids = validated.customer_ids;
  if (validated.color) body.color = validated.color;
  
  const response = await client.request<{ type: string; id: string }>('projects-v2/projects.create', body);
  return response.data.id;
}

/**
 * Update an existing project
 */
export async function projectsUpdate(
  client: TeamleaderClient,
  data: z.infer<typeof ProjectUpdateSchema>
): Promise<void> {
  const validated = ProjectUpdateSchema.parse(data);
  await client.request('projects-v2/projects.update', validated);
}

/**
 * Close a project
 */
export async function projectsClose(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  await client.request('projects-v2/projects.close', { id });
}

/**
 * Reopen a closed project
 */
export async function projectsReopen(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  await client.request('projects-v2/projects.reopen', { id });
}

/**
 * List tasks from a project
 */
export async function tasksList(
  client: TeamleaderClient,
  filter?: TasksListFilter
): Promise<ApiResponse<ProjectTask[]>> {
  const body: Record<string, unknown> = {};
  
  if (filter) {
    const validated = TasksListFilterSchema.parse(filter);
    body.filter = validated;
  }
  
  body.page = { size: 100, number: 1 };
  
  return client.request<ProjectTask[]>('projects-v2/tasks.list', body);
}

/**
 * Get details of a specific task
 */
export async function tasksInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<ProjectTask>> {
  return client.request<ProjectTask>('projects-v2/tasks.info', { id });
}

/**
 * Create a new task in a project
 */
export async function tasksCreate(
  client: TeamleaderClient,
  data: z.infer<typeof TaskCreateSchema>
): Promise<string> {
  const validated = TaskCreateSchema.parse(data);
  
  const body: Record<string, unknown> = {
    project_id: validated.project_id,
    title: validated.title,
  };
  
  if (validated.group_id) body.group_id = validated.group_id;
  if (validated.work_type_id) body.work_type_id = validated.work_type_id;
  if (validated.description) body.description = validated.description;
  if (validated.billing_method) body.billing_method = validated.billing_method;
  if (validated.fixed_price) body.fixed_price = validated.fixed_price;
  if (validated.external_budget) body.external_budget = validated.external_budget;
  if (validated.internal_budget) body.internal_budget = validated.internal_budget;
  if (validated.custom_rate) body.custom_rate = validated.custom_rate;
  if (validated.start_date) body.start_date = validated.start_date;
  if (validated.end_date) body.end_date = validated.end_date;
  if (validated.time_estimated) body.time_estimated = validated.time_estimated;
  if (validated.assignee_ids) {
    // projects-v2/tasks.create wants [{ type, id }]; the nested { assignee: {...} } shape is the response format.
    body.assignees = validated.assignee_ids.map(a =>
      typeof a === 'string' ? { type: 'user', id: a } : { type: a.type, id: a.id }
    );
  }
  
  const response = await client.request<{ type: string; id: string }>('projects-v2/tasks.create', body);
  return response.data.id;
}

/**
 * Update an existing task
 */
export async function tasksUpdate(
  client: TeamleaderClient,
  data: z.infer<typeof TaskUpdateSchema>
): Promise<void> {
  const validated = TaskUpdateSchema.parse(data);
  await client.request('projects-v2/tasks.update', validated);
}
