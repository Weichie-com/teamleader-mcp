import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockTasks, createMockFetch } from '../mocks/teamleader.js';
import {
  listTasks,
  getTaskInfo,
  createTask,
  updateTask,
  completeTask,
  reopenTask,
  deleteTask,
} from '../../src/tools/tasks.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

// The task tools validate every id argument with z.string().uuid(), so inputs
// must be UUID-shaped. Responses come from the endpoint-keyed mocks, which
// keep their own fixture ids.
const TASK_ID = '9ed76ade-358d-0f7e-b578-3d23c21ff376';
const USER_ID = '7a1c1f6e-2d3b-4c5a-9e8f-0b1d2c3e4f50';
const COMPANY_ID = '3f2a5b1c-6d7e-4f80-9a1b-2c3d4e5f6071';

describe('Tasks Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'tasks.list': mockTasks.list,
      'tasks.info': mockTasks.info,
      'tasks.create': mockTasks.create,
      'tasks.update': {},
      'tasks.complete': {},
      'tasks.reopen': {},
      'tasks.delete': {},
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_tasks_list', () => {
    it('should list tasks without filters', async () => {
      const result = await listTasks(client);
      expect(result.data).toHaveLength(2);
      expect(result.data[0].title).toBe('Send proposal to client');
      expect(result.data[1].title).toBe('Review contract');
    });

    it('should handle pagination metadata', async () => {
      const result = await listTasks(client);
      expect(result.meta?.matches).toBe(2);
    });

    it('should return task status', async () => {
      const result = await listTasks(client);
      expect(result.data[0].status).toBe('to_do');
      expect(result.data[1].status).toBe('done');
    });

    it('should return assignee and customer', async () => {
      const result = await listTasks(client);
      expect(result.data[0].assignee).toEqual({ type: 'user', id: 'user-uuid-1' });
      expect(result.data[0].customer).toEqual({ type: 'company', id: 'company-uuid-1' });
      expect(result.data[1].customer).toBeNull();
    });
  });

  describe('teamleader_task_info', () => {
    it('should get task by id', async () => {
      const result = await getTaskInfo(client, TASK_ID);
      expect(result.data.id).toBe('task-uuid-1');
      expect(result.data.title).toBe('Send proposal to client');
      expect(result.data.due_on).toBe('2026-03-10');
    });

    it('should throw on invalid uuid', async () => {
      await expect(getTaskInfo(client, 'invalid')).rejects.toThrow();
    });
  });

  describe('teamleader_task_create', () => {
    it('should create a task', async () => {
      const result = await createTask(client, {
        title: 'New task',
      });
      expect(result.type).toBe('task');
      expect(result.id).toBe('new-task-uuid');
    });

    it('should create a task with all fields', async () => {
      const result = await createTask(client, {
        title: 'Full task',
        description: 'A detailed task',
        due_on: '2026-04-01',
        assignee: { type: 'user', id: USER_ID },
        customer: { type: 'company', id: COMPANY_ID },
      });
      expect(result.id).toBe('new-task-uuid');
    });
  });

  describe('teamleader_task_update', () => {
    it('should update a task', async () => {
      await expect(updateTask(client, { id: TASK_ID, title: 'Updated' })).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_complete', () => {
    it('should complete a task', async () => {
      await expect(completeTask(client, TASK_ID)).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_reopen', () => {
    it('should reopen a task', async () => {
      await expect(reopenTask(client, TASK_ID)).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_delete', () => {
    it('should delete a task', async () => {
      await expect(deleteTask(client, TASK_ID)).resolves.toBeUndefined();
    });
  });
});
