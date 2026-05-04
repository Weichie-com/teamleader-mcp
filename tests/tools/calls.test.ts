import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockCalls, createMockFetch } from '../mocks/teamleader.js';
import {
  listCalls,
  getCallInfo,
  createCall,
  updateCall,
  completeCall,
} from '../../src/tools/calls.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

const COMPANY_UUID = '22222222-2222-2222-2222-222222222222';
const CALL_UUID = '11111111-1111-1111-1111-111111111111';
const CONTACT_UUID = '33333333-3333-3333-3333-333333333333';
const ASSIGNEE_UUID = '55555555-5555-5555-5555-555555555555';
const DEAL_UUID = '66666666-6666-6666-6666-666666666666';
const OUTCOME_UUID = '44444444-4444-4444-4444-444444444444';

describe('Calls Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'calls.list': mockCalls.list,
      'calls.info': mockCalls.info,
      'calls.add': mockCalls.create,
      'calls.update': {},
      'calls.complete': {},
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_calls_list', () => {
    it('lists calls filtered by related company', async () => {
      const result = await listCalls(client, {
        relates_to: { type: 'company', id: COMPANY_UUID },
      });
      expect(result.data).toHaveLength(2);
      expect(result.data[0].description).toBe('Follow-up call about project');
    });

    it('exposes pagination metadata', async () => {
      const result = await listCalls(client, {
        relates_to: { type: 'company', id: COMPANY_UUID },
      });
      expect(result.meta?.matches).toBe(2);
    });

    it('returns participant and deal links', async () => {
      const result = await listCalls(client, {});
      expect(result.data[0].participant?.customer?.type).toBe('company');
      expect(result.data[0].deal?.id).toBe(DEAL_UUID);
      expect(result.data[1].deal).toBeNull();
    });

    it('supports date filters', async () => {
      const result = await listCalls(client, {
        scheduled_after: '2026-02-01',
        scheduled_before: '2026-02-28',
      });
      expect(result.data).toHaveLength(2);
    });
  });

  describe('teamleader_call_info', () => {
    it('gets call by id', async () => {
      const result = await getCallInfo(client, CALL_UUID);
      expect(result.data.id).toBe(CALL_UUID);
      expect(result.data.scheduled_at).toBe('2026-02-20T14:00:00+00:00');
      expect(result.data.status).toBe('completed');
    });

    it('throws on invalid uuid', async () => {
      await expect(getCallInfo(client, 'invalid')).rejects.toThrow();
    });
  });

  describe('teamleader_call_create', () => {
    it('schedules a call linked to a contact and a deal', async () => {
      const result = await createCall(client, {
        participant: { customer: { type: 'contact', id: CONTACT_UUID } },
        assignee: { type: 'user', id: ASSIGNEE_UUID },
        due_at: '2026-03-01T10:00:00+01:00',
        description: 'New call',
        deal_id: DEAL_UUID,
      });
      expect(result.type).toBe('call');
      expect(result.id).toBe('88888888-8888-8888-8888-888888888888');
    });

    it('rejects subject-style inputs (regression for the old wrong schema)', async () => {
      await expect(
        // @ts-expect-error — verifying the old shape no longer validates
        createCall(client, { subject: { type: 'deal', id: DEAL_UUID }, description: 'x', made_on: '2026-03-01', duration: 60 }),
      ).rejects.toThrow();
    });
  });

  describe('teamleader_call_update', () => {
    it('updates a call', async () => {
      await expect(
        updateCall(client, { id: CALL_UUID, description: 'Updated' }),
      ).resolves.toBeUndefined();
    });

    it('can unlink a deal by passing deal_id: null', async () => {
      await expect(
        updateCall(client, { id: CALL_UUID, deal_id: null }),
      ).resolves.toBeUndefined();
    });
  });

  describe('teamleader_call_complete', () => {
    it('completes a call with outcome', async () => {
      await expect(
        completeCall(client, {
          id: CALL_UUID,
          call_outcome_id: OUTCOME_UUID,
          outcome_summary: 'Reached, follow-up scheduled',
        }),
      ).resolves.toBeUndefined();
    });
  });
});
