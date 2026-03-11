import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockTags, createMockFetch } from '../mocks/teamleader.js';
import { listTags } from '../../src/tools/tags.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Tags Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'tags.list': mockTags.list,
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_tags_list', () => {
    it('should list all tags', async () => {
      const result = await listTags(client);
      expect(result.data).toHaveLength(3);
      expect(result.data[0].tag).toBe('VIP');
      expect(result.data[1].tag).toBe('Partner');
      expect(result.data[2].tag).toBe('Lead');
    });

    it('should handle pagination metadata', async () => {
      const result = await listTags(client);
      expect(result.meta?.matches).toBe(3);
    });

    it('should support pagination params', async () => {
      const result = await listTags(client, { size: 10, number: 1 });
      expect(result.data).toBeDefined();
    });
  });
});
