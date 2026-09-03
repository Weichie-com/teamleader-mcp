import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMockFetch } from '../mocks/teamleader.js';
import { listFiles, fileInfo, downloadFile } from '../../src/tools/files.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

const SUBJECT_ID = '2659dc4d-444b-4ced-b51c-b87591f604d7';
const FILE_ID = 'a856642a-a476-4b69-8e42-e7d1badb2ce9';

const mockFiles = {
  list: {
    data: [
      {
        id: FILE_ID,
        subject: { type: 'project', id: SUBJECT_ID },
        name: 'meeting-report.pdf',
        mime_type: 'application/pdf',
        size: 1024,
        updated_at: '2019-10-15T17:30:58+00:00',
        uploaded_by: { type: 'user', id: 'user-uuid' },
        folder: 'Documents',
      },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 1 },
  },
  info: {
    data: {
      id: FILE_ID,
      subject: { type: 'project', id: SUBJECT_ID },
      name: 'meeting-report.pdf',
      mime_type: 'application/pdf',
      size: 1024,
      updated_at: '2019-10-15T17:30:58+00:00',
      uploaded_by: { type: 'user', id: 'user-uuid' },
      folder: 'Documents',
    },
  },
  download: {
    data: {
      location: 'https://cdn.teamleader.eu/file',
      expires_at: '2018-02-05T16:44:33+00:00',
    },
  },
};

describe('Files Tools', () => {
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    const mockFetch = createMockFetch({
      'files.list': mockFiles.list,
      'files.info': mockFiles.info,
      'files.download': mockFiles.download,
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_files_list', () => {
    it('should list files for a subject', async () => {
      const result = await listFiles(client, {
        subject: { type: 'project', id: SUBJECT_ID },
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].name).toBe('meeting-report.pdf');
      expect(result.data[0].folder).toBe('Documents');
    });

    it('should reject an invalid subject id', async () => {
      await expect(
        listFiles(client, { subject: { type: 'project', id: 'not-a-uuid' } })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_file_info', () => {
    it('should return file metadata by id', async () => {
      const result = await fileInfo(client, { id: FILE_ID });
      expect(result.data.id).toBe(FILE_ID);
      expect(result.data.size).toBe(1024);
    });
  });

  describe('teamleader_file_download', () => {
    it('should return a temporary download link', async () => {
      const result = await downloadFile(client, { id: FILE_ID });
      expect(result.data.location).toBe('https://cdn.teamleader.eu/file');
      expect(result.data.expires_at).toBe('2018-02-05T16:44:33+00:00');
    });
  });
});
