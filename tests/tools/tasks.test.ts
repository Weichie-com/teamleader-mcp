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
      const result = await getTaskInfo(client, 'task-uuid-1');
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
        assignee: { type: 'user', id: 'user-uuid-1' },
        customer: { type: 'company', id: 'company-uuid-1' },
      });
      expect(result.id).toBe('new-task-uuid');
    });
  });

  describe('teamleader_task_update', () => {
    it('should update a task', async () => {
      await expect(updateTask(client, { id: 'task-uuid-1', title: 'Updated' })).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_complete', () => {
    it('should complete a task', async () => {
      await expect(completeTask(client, 'task-uuid-1')).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_reopen', () => {
    it('should reopen a task', async () => {
      await expect(reopenTask(client, 'task-uuid-1')).resolves.toBeUndefined();
    });
  });

  describe('teamleader_task_delete', () => {
    it('should delete a task', async () => {
      await expect(deleteTask(client, 'task-uuid-1')).resolves.toBeUndefined();
    });
  });
});
