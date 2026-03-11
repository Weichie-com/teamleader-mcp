import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNotes, createMockFetch } from '../mocks/teamleader.js';
import { listNotes, getNoteInfo, createNote, updateNote, deleteNote } from '../../src/tools/notes.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Notes Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'notes.list': mockNotes.list,
      'notes.info': mockNotes.info,
      'notes.create': mockNotes.create,
      'notes.update': {},
      'notes.delete': {},
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_notes_list', () => {
    it('should list notes with subject filter', async () => {
      const result = await listNotes(client, {
        subject: { type: 'contact', id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a' },
      });

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(2);
      expect(result.data[0].content).toBe('Follow up on the proposal by end of week.');
      expect(result.data[1].content).toBe('Client prefers email communication over phone.');
    });

    it('should handle pagination', async () => {
      const result = await listNotes(
        client,
        { subject: { type: 'contact', id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a' } },
        { size: 10, number: 2 }
      );

      expect(result.data).toBeDefined();
      expect(result.meta?.matches).toBe(2);
      expect(result.meta?.page.number).toBe(1);
      expect(result.meta?.page.size).toBe(20);
    });
  });

  describe('teamleader_note_info', () => {
    it('should get note details by id', async () => {
      const result = await getNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');

      expect(result.data.id).toBe('note-uuid-1');
      expect(result.data.content).toBe('Follow up on the proposal by end of week.');
      expect(result.data.reminder_at).toBe('2026-02-10T09:00:00+01:00');
      expect(result.data.creator).toEqual({ type: 'user', id: 'user-uuid-1' });
    });

    it('should validate id is a UUID', async () => {
      await expect(getNoteInfo(client, 'invalid-not-uuid')).rejects.toThrow();
    });
  });

  describe('teamleader_note_create', () => {
    it('should create a note with subject and content', async () => {
      const result = await createNote(client, {
        subject: { type: 'contact', id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a' },
        content: 'New important note about this contact.',
      });

      expect(result.type).toBe('note');
      expect(result.id).toBe('new-note-uuid');
    });
  });

  describe('teamleader_note_update', () => {
    it('should update a note by id', async () => {
      await expect(
        updateNote(client, {
          id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
          content: 'Updated note content.',
        })
      ).resolves.toBeUndefined();
    });
  });

  describe('teamleader_note_delete', () => {
    it('should delete a note by id', async () => {
      await expect(
        deleteNote(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a')
      ).resolves.toBeUndefined();
    });
  });
});
