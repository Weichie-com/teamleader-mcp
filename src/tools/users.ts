/**
 * Users, Teams & Departments Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST users.list - List users
 * - POST users.info - Get user by id
 * - POST users.me - Get current authenticated user
 * - POST teams.list - List all teams
 * - POST departments.list - List all departments
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const UserStatusSchema = z.enum(['active', 'deactivated']);

export const UsersListFilterSchema = z.object({
  ids: z.array(z.string().uuid()).optional().describe('Filter by user UUIDs'),
  term: z.string().optional().describe('Search term to filter users'),
  // users.list wants filter.status as an array; the model may send one value or an array
  status: z.union([UserStatusSchema, z.array(UserStatusSchema).min(1)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional()
    .describe('Filter by user status, one value or an array'),
}).strict();

export type UsersListFilter = z.input<typeof UsersListFilterSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface User {
  id: string;
  account: {
    type: string;
    id: string;
  };
  first_name: string;
  last_name: string;
  email: string;
  language: string;
  status: string;
  function: string | null;
  phone_numbers: Array<{
    type: string;
    number: string;
  }>;
  avatar_url: string | null;
}

export interface Team {
  id: string;
  name: string;
  members: Array<{
    type: string;
    id: string;
  }>;
}

export interface Department {
  id: string;
  name: string;
  currency: string;
  vat_number: string | null;
  status: string;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List users with optional filters and pagination
 */
export async function listUsers(
  client: TeamleaderClient,
  filter: UsersListFilter = {},
  page?: { size?: number; number?: number }
): Promise<ApiResponse<User[]>> {
  const validatedFilter = UsersListFilterSchema.parse(filter);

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

  return client.request<User[]>('users.list', body);
}

/**
 * Get a single user by id
 */
export async function getUserInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<User>> {
  z.string().uuid().parse(id, { path: ['id'] });

  return client.request<User>('users.info', { id });
}

/**
 * Get the current authenticated user
 */
export async function getCurrentUser(
  client: TeamleaderClient
): Promise<ApiResponse<User>> {
  return client.request<User>('users.me', {});
}

/**
 * List all teams
 */
export async function listTeams(
  client: TeamleaderClient
): Promise<ApiResponse<Team[]>> {
  return client.request<Team[]>('teams.list', {});
}

/**
 * List all departments
 */
export async function listDepartments(
  client: TeamleaderClient
): Promise<ApiResponse<Department[]>> {
  return client.request<Department[]>('departments.list', {});
}
