/**
 * Files Tools for Teamleader Focus
 *
 * API Endpoints (per developer.focus.teamleader.eu):
 * - POST files.list     - List files attached to a subject
 * - POST files.info     - Get metadata for a single file
 * - POST files.download - Request a temporary download URL for a file
 *
 * Note: files.upload is intentionally not implemented. It is a two-step
 * flow (request an upload URL, then PUT the raw bytes) that needs a binary
 * source the MCP cannot provide from a chat context. Parked until requested.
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
