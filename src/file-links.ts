/**
 * File links: short-lived secret URLs on our own domain for moving files in
 * and out of Teamleader without pushing the bytes through the model.
 *
 * The MCP tool writes a row in `file_links` (Laravel table) holding only the
 * SHA-256 of a 256-bit secret, bound to the tenant, the Teamleader token owner
 * and one subject or file. Laravel serves /files/upload/{secret} and
 * /files/download/{secret} and streams to or from Teamleader.
 */

import { createHash, randomBytes } from 'crypto';
import { z } from 'zod';
import type { Pool } from 'mysql2/promise';

export const FILE_LINK_MAX_BYTES = 20 * 1024 * 1024;
export const UPLOAD_LINK_TTL_MS = 10 * 60 * 1000;
export const DOWNLOAD_LINK_TTL_MS = 15 * 60 * 1000;
/** New links per tenant per 10 minutes. */
export const FILE_LINKS_PER_TENANT_WINDOW = 60;

// Keep in sync with App\Services\FileLinks\FileTypes (Laravel checks the bytes too).
export const FILE_LINK_ALLOWED_EXTENSIONS = [
  'pdf', 'png', 'jpg', 'jpeg', 'heic', 'webp', 'dwg', 'dxf', 'zip', 'docx', 'xlsx',
] as const;

export const FILE_LINK_SUBJECT_TYPES = ['deal', 'company', 'contact', 'project'] as const;

/** Our subject names to the ones files.upload expects. */
const TEAMLEADER_SUBJECT_TYPE: Record<(typeof FILE_LINK_SUBJECT_TYPES)[number], string> = {
  deal: 'deal',
  company: 'company',
  contact: 'contact',
  project: 'nextgenProject',
};

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export const FileUploadLinkSchema = z
  .object({
    subject_type: z.enum(FILE_LINK_SUBJECT_TYPES),
    subject_id: z.string().uuid(),
    file_name: z
      .string()
      .min(1)
      .max(200)
      .refine((n) => !/[\\/\u0000-\u001f]/.test(n), 'file_name must be a plain name without slashes or control characters')
      .refine(
        (n) => (FILE_LINK_ALLOWED_EXTENSIONS as readonly string[]).includes(fileExtension(n)),
        `file_name must end in one of: ${FILE_LINK_ALLOWED_EXTENSIONS.join(', ')}`
      ),
    folder: z.string().min(1).max(100).optional(),
  })
  .strict();

export type FileUploadLinkInput = z.infer<typeof FileUploadLinkSchema>;

export interface FileLinkRow {
  kind: 'upload' | 'download';
  subjectType?: string;
  subjectId?: string;
  fileName?: string;
  folder?: string;
  fileId?: string;
  maxBytes?: number;
  expiresAt: Date;
}

/** Issues file links for one connection (tenant + token owner). */
export interface FileLinkIssuer {
  baseUrl: string;
  /** Stores the binding and returns the secret for the URL. */
  issue(row: FileLinkRow): Promise<string>;
}

export function newLinkSecret(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}

function sqlDate(d: Date): string {
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

export function createMysqlFileLinkIssuer(
  pool: Pool,
  owner: { tenantId: string; userId: number | null; credentialId: string | null },
  baseUrl: string,
): FileLinkIssuer {
  return {
    baseUrl,
    async issue(row) {
      const since = sqlDate(new Date(Date.now() - 10 * 60 * 1000));
      const [rows] = await pool.execute(
        'SELECT COUNT(*) AS n FROM file_links WHERE tenant_id = ? AND created_at > ?',
        [owner.tenantId, since]
      );
      const issued = Number((rows as Array<{ n: number }>)[0]?.n ?? 0);
      if (issued >= FILE_LINKS_PER_TENANT_WINDOW) {
        throw new Error(`Too many file links for this company (${FILE_LINKS_PER_TENANT_WINDOW} per 10 minutes). Wait a few minutes and try again.`);
      }

      const { token, hash } = newLinkSecret();
      const now = sqlDate(new Date());
      await pool.execute(
        `INSERT INTO file_links
           (token_hash, kind, tenant_id, user_id, credential_id, subject_type, subject_id,
            file_name, folder, file_id, max_bytes, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hash, row.kind, owner.tenantId, owner.userId, owner.credentialId,
          row.subjectType ?? null, row.subjectId ?? null, row.fileName ?? null, row.folder ?? null,
          row.fileId ?? null, row.maxBytes ?? null, sqlDate(row.expiresAt), now, now,
        ]
      );
      return token;
    },
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export async function buildUploadLink(issuer: FileLinkIssuer, input: unknown, now = Date.now()) {
  const v = FileUploadLinkSchema.parse(input);
  const expiresAt = new Date(now + UPLOAD_LINK_TTL_MS);
  const subjectType = TEAMLEADER_SUBJECT_TYPE[v.subject_type];
  const token = await issuer.issue({
    kind: 'upload',
    subjectType,
    subjectId: v.subject_id,
    fileName: v.file_name,
    folder: v.folder,
    maxBytes: FILE_LINK_MAX_BYTES,
    expiresAt,
  });
  const url = `${issuer.baseUrl}/files/upload/${token}`;

  return {
    url,
    method: 'PUT',
    also_accepted: 'POST with the raw file as body, or POST multipart/form-data with field "file". No extra headers needed: the URL is the credential.',
    max_bytes: FILE_LINK_MAX_BYTES,
    expires_at: expiresAt.toISOString(),
    single_use: true,
    subject: { type: subjectType, id: v.subject_id },
    file_name: v.file_name,
    allowed_types: FILE_LINK_ALLOWED_EXTENSIONS,
    example_curl: `curl -sS --fail-with-body -T ${shellQuote(v.file_name)} ${shellQuote(url)}`,
    instructions:
      'Run the curl from a shell that has the file (replace the local path if it differs). ' +
      'The response JSON holds file_id, subject and name of the file stored in Teamleader; check them. ' +
      'The link works once and expires in 10 minutes. The name stored in Teamleader is file_name above, whatever the local file is called.',
  };
}

export async function buildDownloadLink(
  issuer: FileLinkIssuer,
  file: { id: string; name?: string; size?: number; mime_type?: string },
  now = Date.now(),
) {
  const expiresAt = new Date(now + DOWNLOAD_LINK_TTL_MS);
  const token = await issuer.issue({ kind: 'download', fileId: file.id, expiresAt });
  const url = `${issuer.baseUrl}/files/download/${token}`;
  const localName = (file.name ?? 'download').replace(/[\\/\u0000-\u001f]/g, '_');

  return {
    url,
    method: 'GET',
    expires_at: expiresAt.toISOString(),
    file: { id: file.id, name: file.name ?? null, size: file.size ?? null, mime_type: file.mime_type ?? null },
    example_curl: `curl -sS --fail-with-body -o ${shellQuote(localName)} ${shellQuote(url)}`,
    instructions: 'The link streams the file from Teamleader and stays valid for 15 minutes. No extra headers needed.',
  };
}
