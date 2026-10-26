/**
 * Files Tools for Teamleader Focus
 *
 * API Endpoints (per developer.focus.teamleader.eu):
 * - POST files.list     - List files attached to a subject
 * - POST files.info     - Get metadata for a single file
 * - POST files.download - Request a temporary download URL for a file
 * - POST files.upload   - Request an upload location, then POST the raw bytes to it
 * - POST files.delete   - Permanently delete a single file
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse } from '../client/teamleader.js';

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

const FileSubjectSchema = z.object({
  type: z
    .enum([
      'company',
      'contact',
      'deal',
      'invoice',
      'creditNote',
      'product',
      'project',
      'nextgenProject',
      'ticket',
    ])
    .describe('The type of subject the files are attached to'),
  id: z.string().uuid().describe('The UUID of the subject'),
});

export const FilesListFilterSchema = z
  .object({
    subject: FileSubjectSchema.describe('The subject whose files to list'),
  })
  .strict();

export type FilesListFilter = z.infer<typeof FilesListFilterSchema>;

export const FileInfoSchema = z
  .object({
    id: z.string().uuid().describe('The UUID of the file'),
  })
  .strict();

export type FileInfoInput = z.infer<typeof FileInfoSchema>;

export const FileDownloadSchema = z
  .object({
    id: z.string().uuid().describe('The UUID of the file to download'),
  })
  .strict();

export type FileDownloadInput = z.infer<typeof FileDownloadSchema>;

export const FileDeleteSchema = z
  .object({
    id: z.string().uuid().describe('The UUID of the file to delete'),
  })
  .strict();

export type FileDeleteInput = z.infer<typeof FileDeleteSchema>;

// files.upload accepts fewer subject types than files.list.
export const FILE_UPLOAD_SUBJECT_TYPES = [
  'company',
  'contact',
  'deal',
  'invoice',
  'creditNote',
  'nextgenProject',
  'ticket',
] as const;

// Base64 inflates by a third; 10 MB of file content stays well inside request limits.
export const FILE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export const FileUploadSchema = z
  .object({
    name: z.string().min(1).describe('File name including extension, e.g. Offerte 2026-042.pdf'),
    subject_type: z.enum(FILE_UPLOAD_SUBJECT_TYPES).describe('Entity type to attach the file to'),
    subject_id: z.string().uuid().describe('Entity UUID to attach the file to'),
    folder: z.string().optional().describe('Folder name; defaults to General'),
    content_base64: z.string().min(1).describe('File content, base64 encoded'),
  })
  .strict();

export type FileUploadInput = z.infer<typeof FileUploadSchema>;

// ============================================================================
// RESPONSE TYPES
// ============================================================================

export interface FileSummary {
  id: string;
  subject: {
    type: string;
    id: string;
  } | null;
  name: string;
  mime_type: string;
  size: number;
  updated_at: string;
  uploaded_by: {
    type: string;
    id: string;
  } | null;
  folder: string;
}

export interface FileDownloadLink {
  location: string;
  expires_at: string;
}

// ============================================================================
// TOOL FUNCTIONS
// ============================================================================

/**
 * List files attached to a subject
 */
export async function listFiles(
  client: TeamleaderClient,
  filter: FilesListFilter,
  page?: { size?: number; number?: number }
): Promise<ApiResponse<FileSummary[]>> {
  const validatedFilter = FilesListFilterSchema.parse(filter);

  const body: Record<string, unknown> = {
    filter: validatedFilter,
  };

  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }

  return client.request<FileSummary[]>('files.list', body);
}

/**
 * Get metadata for a single file
 */
export async function fileInfo(
  client: TeamleaderClient,
  input: FileInfoInput
): Promise<ApiResponse<FileSummary>> {
  const validated = FileInfoSchema.parse(input);

  return client.request<FileSummary>('files.info', { id: validated.id });
}

/**
 * Request a temporary download URL for a file. The returned location is
 * short-lived (see expires_at).
 */
export async function downloadFile(
  client: TeamleaderClient,
  input: FileDownloadInput
): Promise<ApiResponse<FileDownloadLink>> {
  const validated = FileDownloadSchema.parse(input);

  return client.request<FileDownloadLink>('files.download', { id: validated.id });
}

/**
 * Upload a file and attach it to a subject. Teamleader returns a temporary
 * location for the first call; the bytes are then POSTed there as a raw body.
 */
export async function uploadFile(
  client: TeamleaderClient,
  input: FileUploadInput
): Promise<{ name: string; subject: { type: string; id: string }; size: number }> {
  const validated = FileUploadSchema.parse(input);

  const cleaned = validated.content_base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    throw new Error('content_base64 is not valid base64');
  }
  const bytes = Uint8Array.from(Buffer.from(cleaned, 'base64'));
  if (bytes.length === 0) {
    throw new Error('content_base64 decodes to an empty file');
  }
  if (bytes.length > FILE_UPLOAD_MAX_BYTES) {
    throw new Error(`File is ${bytes.length} bytes; the maximum is ${FILE_UPLOAD_MAX_BYTES} bytes`);
  }

  const subject = { type: validated.subject_type, id: validated.subject_id };
  const body: Record<string, unknown> = { name: validated.name, subject };
  if (validated.folder) body.folder = validated.folder;

  const link = await client.request<FileDownloadLink>('files.upload', body);
  if (!link.data?.location) {
    throw new Error('Teamleader did not return an upload location');
  }

  await client.uploadToLocation(link.data.location, bytes);

  return { name: validated.name, subject, size: bytes.length };
}

/**
 * Permanently delete a single file. Teamleader answers 204 No Content.
 */
export async function deleteFile(
  client: TeamleaderClient,
  input: FileDeleteInput
): Promise<{ id: string }> {
  const validated = FileDeleteSchema.parse(input);

  await client.request('files.delete', { id: validated.id });

  return { id: validated.id };
}
