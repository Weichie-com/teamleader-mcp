import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockUsers, createMockFetch } from '../mocks/teamleader.js';
import { listUsers, getUserInfo, getCurrentUser, listTeams, listDepartments } from '../../src/tools/users.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Users Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'users.list': mockUsers.list,
      'users.info': mockUsers.info,
      'users.me': mockUsers.me,
      'teams.list': mockUsers.teams,
      'departments.list': mockUsers.departments,
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_users_list', () => {
    it('should list all users without filters', async () => {
      const result = await listUsers(client, {});

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(2);
      expect(result.data[0].first_name).toBe('Johan');
      expect(result.data[0].status).toBe('active');
      expect(result.data[1].first_name).toBe('Marie');
      expect(result.data[1].status).toBe('deactivated');
    });

    it('should handle pagination metadata', async () => {
      const result = await listUsers(client, {});

      expect(result.meta?.matches).toBe(2);
      expect(result.meta?.page.number).toBe(1);
      expect(result.meta?.page.size).toBe(20);
    });

    it('should pass page options', async () => {
      const result = await listUsers(client, {}, { size: 10, number: 2 });

      expect(result.data).toBeDefined();
    });

    it('should filter users by status', async () => {
      const filteredMockFetch = createMockFetch({
        'users.list': {
          data: [mockUsers.list.data[0]],
          meta: { page: { size: 20, number: 1 }, matches: 1 },
        },
      });
      const filteredClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: filteredMockFetch as unknown as typeof fetch,
      });

      const result = await listUsers(filteredClient, { status: 'active' });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].status).toBe('active');
    });
  });

  describe('teamleader_users_info', () => {
    it('should get user details by id', async () => {
      const result = await getUserInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');

      expect(result.data.id).toBe('user-uuid-1');
      expect(result.data.first_name).toBe('Johan');
      expect(result.data.last_name).toBe('De Smedt');
      expect(result.data.email).toBe('johan.desmedt@example.com');
    });

    it('should include all user fields', async () => {
      const result = await getUserInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const user = result.data;

      expect(user).toHaveProperty('id');
      expect(user).toHaveProperty('account');
      expect(user).toHaveProperty('first_name');
      expect(user).toHaveProperty('last_name');
      expect(user).toHaveProperty('email');
      expect(user).toHaveProperty('language');
      expect(user).toHaveProperty('status');
      expect(user).toHaveProperty('function');
      expect(user).toHaveProperty('phone_numbers');
      expect(user).toHaveProperty('avatar_url');
    });

    it('should validate id is a UUID', async () => {
      await expect(getUserInfo(client, 'invalid-not-uuid')).rejects.toThrow();
    });
  });

  describe('teamleader_users_me', () => {
    it('should return the current authenticated user', async () => {
      const result = await getCurrentUser(client);

      expect(result.data).toBeDefined();
      expect(result.data.id).toBe('user-uuid-1');
      expect(result.data.first_name).toBe('Johan');
      expect(result.data.last_name).toBe('De Smedt');
      expect(result.data.email).toBe('johan.desmedt@example.com');
    });
  });

  describe('teamleader_teams_list', () => {
    it('should return all teams', async () => {
      const result = await listTeams(client);

      expect(result.data).toBeDefined();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe('team-uuid-1');
      expect(result.data[0].name).toBe('Development Team');
      expect(result.data[0].members).toHaveLength(2);
      expect(result.data[0].members[0]).toEqual({ type: 'user', id: 'user-uuid-1' });
    });
  });

  describe('teamleader_departments_list', () => {
    it('should return all departments', async () => {
      const result = await listDepartments(client);

      expect(result.data).toBeDefined();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe('department-uuid-1');
      expect(result.data[0].name).toBe('Main Department');
      expect(result.data[0].currency).toBe('EUR');
      expect(result.data[0].vat_number).toBe('BE0899623035');
      expect(result.data[0].status).toBe('active');
    });
  });
});
