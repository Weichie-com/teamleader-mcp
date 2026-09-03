import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockCustomFields, createMockFetch } from '../mocks/teamleader.js';
import { listCustomFields, getCustomFieldInfo } from '../../src/tools/custom-fields.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Custom Fields Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'customFieldDefinitions.list': mockCustomFields.list,
      'customFieldDefinitions.info': mockCustomFields.info,
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_custom_fields_list', () => {
    it('should list custom field definitions', async () => {
      const result = await listCustomFields(client);
      expect(result.data).toHaveLength(2);
      expect(result.data[0].label).toBe('Preferred Language');
      expect(result.data[1].label).toBe('Expected Close Date');
    });

    it('should return field types', async () => {
      const result = await listCustomFields(client);
      expect(result.data[0].type).toBe('single_select');
      expect(result.data[1].type).toBe('date');
    });

    it('should return configuration with options for select types', async () => {
      const result = await listCustomFields(client);
      expect(result.data[0].configuration.options).toHaveLength(3);
      expect(result.data[0].configuration.options![0].value).toBe('Dutch');
    });

    it('should filter by context', async () => {
      const filteredMockFetch = createMockFetch({
        'customFieldDefinitions.list': {
          data: [mockCustomFields.list.data[0]],
          meta: { page: { size: 20, number: 1 }, matches: 1 },
        },
      });
      const filteredClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: filteredMockFetch as unknown as typeof fetch,
      });
      const result = await listCustomFields(filteredClient, { context: 'contact' });
      expect(result.data).toHaveLength(1);
    });
  });

  describe('teamleader_custom_field_info', () => {
    it('should get custom field by id', async () => {
      const result = await getCustomFieldInfo(client, '5c1f9d2a-8e4b-4f36-91a7-6b0c8d2e4f13');
      expect(result.data.id).toBe('cf-uuid-1');
      expect(result.data.label).toBe('Preferred Language');
      expect(result.data.required).toBe(false);
    });

    it('should throw on invalid uuid', async () => {
      await expect(getCustomFieldInfo(client, 'invalid')).rejects.toThrow();
    });
  });
});
