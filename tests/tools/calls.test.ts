import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockCalls, createMockFetch } from '../mocks/teamleader.js';
import {
  listCalls,
  getCallInfo,
  createCall,
  updateCall,
  deleteCall,
} from '../../src/tools/calls.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Calls Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'calls.list': mockCalls.list,
      'calls.info': mockCalls.info,
      'calls.create': mockCalls.create,
      'calls.update': {},
      'calls.delete': {},
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_calls_list', () => {
    it('should list calls with subject filter', async () => {
      const result = await listCalls(client, { subject: { type: 'contact', id: 'contact-uuid-1' } });
      expect(result.data).toHaveLength(2);
      expect(result.data[0].description).toBe('Follow-up call about project');
    });

    it('should handle pagination metadata', async () => {
      const result = await listCalls(client, { subject: { type: 'contact', id: 'contact-uuid-1' } });
      expect(result.meta?.matches).toBe(2);
    });

    it('should return call duration and outcome', async () => {
      const result = await listCalls(client, { subject: { type: 'contact', id: 'contact-uuid-1' } });
      expect(result.data[0].duration).toBe(300);
      expect(result.data[0].outcome).not.toBeNull();
      expect(result.data[1].outcome).toBeNull();
    });
  });

  describe('teamleader_call_info', () => {
    it('should get call by id', async () => {
      const result = await getCallInfo(client, 'call-uuid-1');
      expect(result.data.id).toBe('call-uuid-1');
      expect(result.data.description).toBe('Follow-up call about project');
      expect(result.data.duration).toBe(300);
    });

    it('should throw on invalid uuid', async () => {
      await expect(getCallInfo(client, 'invalid')).rejects.toThrow();
    });
  });

  describe('teamleader_call_create', () => {
    it('should create a call', async () => {
      const result = await createCall(client, {
        subject: { type: 'contact', id: 'contact-uuid-1' },
        description: 'New call',
        made_on: '2026-03-01T10:00:00+01:00',
        duration: 180,
      });
      expect(result.type).toBe('call');
      expect(result.id).toBe('new-call-uuid');
    });
  });

  describe('teamleader_call_update', () => {
    it('should update a call', async () => {
      await expect(updateCall(client, { id: 'call-uuid-1', description: 'Updated' })).resolves.toBeUndefined();
    });
  });

  describe('teamleader_call_delete', () => {
    it('should delete a call', async () => {
      await expect(deleteCall(client, 'call-uuid-1')).resolves.toBeUndefined();
    });
  });
});
