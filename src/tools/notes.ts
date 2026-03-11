/**
 * Notes Tools for Teamleader Focus
 *
 * API Endpoints:
 * - POST notes.list - List notes for a subject
 * - POST notes.info - Get note details
 * - POST notes.create - Create a note
 * - POST notes.update - Update a note
 * - POST notes.delete - Delete a note
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const SubjectSchema = z.object({
  type: z.enum(['contact', 'company', 'deal', 'project', 'milestone', 'ticket']).describe('The type of subject the note is attached to'),
  id: z.string().uuid().describe('The UUID of the subject'),
});

export const NotesListFilterSchema = z.object({
  subject: SubjectSchema.describe('Filter notes by subject'),
}).strict();

export type NotesListFilter = z.infer<typeof NotesListFilterSchema>;

export const NoteCreateSchema = z.object({
  subject: SubjectSchema.describe('The subject to attach the note to'),
  content: z.string().describe('The note text content'),
  reminder_at: z.string().optional().describe('Optional datetime string for a reminder'),
}).strict();

export type NoteCreateInput = z.infer<typeof NoteCreateSchema>;

export const NoteUpdateSchema = z.object({
  id: z.string().uuid().describe('The UUID of the note to update'),
  content: z.string().describe('The updated note text content'),
  reminder_at: z.string().nullable().optional().describe('Optional datetime string for a reminder, or null to remove'),
}).strict();

export type NoteUpdateInput = z.infer<typeof NoteUpdateSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface Note {
  id: string;
  subject: {
    type: string;
    id: string;
  };
  content: string;
  reminder_at: string | null;
  created_at: string;
  updated_at: string;
  creator: {
    type: string;
    id: string;
  };
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List notes for a subject with optional pagination
 */
export async function listNotes(
  client: TeamleaderClient,
  filter: NotesListFilter,
  page?: { size?: number; number?: number }
): Promise<ApiResponse<Note[]>> {
  const validatedFilter = NotesListFilterSchema.parse(filter);

  const body: Record<string, unknown> = {
    filter: validatedFilter,
  };

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request<Note[]>('notes.list', body);
}

/**
 * Get detailed information about a specific note
 */
export async function getNoteInfo(
  client: TeamleaderClient,
  id: string
): Promise<ApiResponse<Note>> {
  z.string().uuid().parse(id);

  return client.request<Note>('notes.info', { id });
}

/**
 * Create a new note on a subject
 */
export async function createNote(
  client: TeamleaderClient,
  input: NoteCreateInput
): Promise<CreateResponse> {
  const validated = NoteCreateSchema.parse(input);

  const body: Record<string, unknown> = {
    subject: validated.subject,
    content: validated.content,
  };

  if (validated.reminder_at) body.reminder_at = validated.reminder_at;

  return client.create('notes.create', body);
}

/**
 * Update an existing note
 */
export async function updateNote(
  client: TeamleaderClient,
  input: NoteUpdateInput
): Promise<void> {
  const validated = NoteUpdateSchema.parse(input);

  const body: Record<string, unknown> = {
    id: validated.id,
    content: validated.content,
  };

  if (validated.reminder_at !== undefined) body.reminder_at = validated.reminder_at;

  await client.request('notes.update', body);
}

/**
 * Delete a note
 */
export async function deleteNote(
  client: TeamleaderClient,
  id: string
): Promise<void> {
  z.string().uuid().parse(id);

  await client.request('notes.delete', { id });
}
