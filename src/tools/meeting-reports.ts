/**
 * Meeting reports: finding and reading them back.
 *
 * Teamleader only offers meetings.createReport, which answers with
 * { type: meetingReport, id }. There is no endpoint to read a report. Teamleader
 * renders it as a PDF in the "Afspraakverslagen" folder of the record it was
 * attached to, named like "Afspraakverslag 2026-12-01 17u45 Name.pdf". The report
 * id and the file id are not linked, so after a create we look the PDF up with
 * files.list and remember the pair (hosted server only).
 */

import { z } from 'zod';
import type { TeamleaderClient } from '../client/teamleader.js';
import type { FileSummary } from './files.js';
import type { Pool } from 'mysql2/promise';

export const MEETING_REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const MEETING_REPORT_MAX_TEXT_CHARS = 50_000;
/** Delays before each files.list attempt after a create (ms). Bounded: about 6 s in total. */
export const MEETING_REPORT_LOOKUP_DELAYS_MS = [0, 1000, 2000, 3000];
/** Allowance for clock skew between us and Teamleader when comparing updated_at. */
const CLOCK_SKEW_MS = 2 * 60 * 1000;

// Folder and file name prefixes Teamleader uses for generated reports, per UI language.
const REPORT_FOLDERS = ['afspraakverslagen', 'meeting reports', 'comptes rendus de réunion', 'besprechungsberichte'];
const REPORT_NAME_PREFIXES = ['afspraakverslag', 'meeting report', 'compte rendu', 'besprechungsbericht'];

export type ReportSubjectType = 'contact' | 'company' | 'deal';

export interface ReportFile {
  id: string;
  name: string;
  updated_at: string;
}

export interface MeetingReportFileRow {
  reportId: string;
  meetingId: string;
  subjectType: ReportSubjectType;
  subjectId: string;
  fileId: string;
  fileName: string;
}

/** Report id to PDF file id, per tenant. Holds ids and the file name only, never report text. */
export interface MeetingReportStore {
  save(row: MeetingReportFileRow): Promise<void>;
  find(reportId: string): Promise<MeetingReportFileRow | null>;
  /** Most recently stored report of a meeting. */
  findLatestForMeeting(meetingId: string): Promise<MeetingReportFileRow | null>;
  /** Points every row that holds oldFileId at the new PDF, then stores the new report. */
  replaceFile(oldFileId: string, row: MeetingReportFileRow): Promise<void>;
}

export function isReportPdf(file: Pick<FileSummary, 'name' | 'mime_type' | 'folder'>): boolean {
  const name = (file.name ?? '').toLowerCase();
  const folder = (file.folder ?? '').toLowerCase();
  const isPdf = file.mime_type === 'application/pdf' || name.endsWith('.pdf');
  if (!isPdf) return false;
  return REPORT_FOLDERS.includes(folder) || REPORT_NAME_PREFIXES.some((p) => name.startsWith(p));
}

async function listReportPdfs(
  client: TeamleaderClient,
  subject: { type: ReportSubjectType; id: string },
): Promise<FileSummary[]> {
  const res = await client.request<FileSummary[]>('files.list', {
    filter: { subject },
    page: { size: 100, number: 1 },
    sort: [{ field: 'updated_at', order: 'desc' }],
  });
  const files = (res.data ?? []).filter(isReportPdf);
  return files.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

export interface LookupOptions {
  delaysMs?: number[];
  /** File ids that can never be the new PDF (the PDF an update replaces). */
  excludeIds?: string[];
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Newest report PDF on the subject updated at or after `since`, retried a few
 * times because Teamleader may render the PDF with a delay.
 */
export async function findNewReportPdf(
  client: TeamleaderClient,
  subject: { type: ReportSubjectType; id: string },
  since: Date,
  options: LookupOptions = {},
): Promise<{ file: ReportFile | null; attempts: number }> {
  const delays = options.delaysMs ?? MEETING_REPORT_LOOKUP_DELAYS_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const threshold = since.getTime() - CLOCK_SKEW_MS;
  let attempts = 0;
  for (const delay of delays) {
    if (delay > 0) await sleep(delay);
    attempts++;
    try {
      const files = await listReportPdfs(client, subject);
      const excluded = new Set(options.excludeIds ?? []);
      const hit = files.find((f) => !excluded.has(f.id) && Date.parse(f.updated_at) >= threshold);
      if (hit) return { file: { id: hit.id, name: hit.name, updated_at: hit.updated_at }, attempts };
    } catch {
      // A failing lookup must never turn a successful create into an error.
    }
  }
  return { file: null, attempts };
}

/** "2026-12-01T17:45:00+01:00" -> { date: "2026-12-01", time: "17u45" } in the meeting's own offset. */
export function reportNameParts(scheduledAt: string): { date: string; time: string | null } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec(scheduledAt);
  if (!m) throw new Error(`Cannot read a date from "${scheduledAt}"`);
  return { date: m[1], time: m[2] ? `${m[2]}u${m[3]}` : null };
}

/** Report PDFs on the subject whose name carries the date (and the time, when it matches). */
export async function searchReportPdfs(
  client: TeamleaderClient,
  subject: { type: ReportSubjectType; id: string },
  date: string,
  time: string | null,
): Promise<ReportFile[]> {
  const files = (await listReportPdfs(client, subject)).filter((f) => f.name.includes(date));
  const exact = time ? files.filter((f) => f.name.includes(`${date} ${time}`)) : [];
  return (exact.length ? exact : files).map((f) => ({ id: f.id, name: f.name, updated_at: f.updated_at }));
}

export interface PdfTextResult {
  text: string;
  pages: number;
  truncated: boolean;
}

/** Text of an untrusted PDF. Size is capped before parsing; unpdf's pdf.js build has no eval path. */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfTextResult> {
  if (bytes.length > MEETING_REPORT_MAX_BYTES) {
    throw new Error(`PDF is ${bytes.length} bytes; the maximum is ${MEETING_REPORT_MAX_BYTES} bytes`);
  }
  if (bytes.length < 5 || Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') {
    throw new Error('The file is not a PDF');
  }
  const { getDocumentProxy, extractText } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { useSystemFonts: false });
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  const clean = String(text).replace(/[ \t]+\n/g, '\n').trim();
  const truncated = clean.length > MEETING_REPORT_MAX_TEXT_CHARS;
  return { text: truncated ? clean.slice(0, MEETING_REPORT_MAX_TEXT_CHARS) : clean, pages: totalPages, truncated };
}

export const MeetingReportInfoSchema = z
  .object({
    report_id: z.string().uuid().optional(),
    meeting_id: z.string().uuid().optional(),
    subject_type: z.enum(['contact', 'company', 'deal']).optional(),
    subject_id: z.string().uuid().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD').optional(),
  })
  .strict()
  .refine((v) => v.report_id || v.meeting_id || (v.subject_type && v.subject_id && v.date), {
    message: 'Give report_id, or meeting_id, or subject_type + subject_id + date',
  })
  .refine((v) => !v.subject_type === !v.subject_id, { message: 'subject_type and subject_id go together' });

export type MeetingReportInfoInput = z.infer<typeof MeetingReportInfoSchema>;

interface MeetingLite {
  scheduled_at: string;
  customer: { type: string; id: string } | null;
}

/** Resolves the input to one report PDF and returns its text. Read-only. */
export async function meetingReportInfo(
  client: TeamleaderClient,
  rawInput: unknown,
  store?: MeetingReportStore,
) {
  const input = MeetingReportInfoSchema.parse(rawInput);
  let file: ReportFile | null = null;
  let others: ReportFile[] = [];
  let source: 'mapping' | 'filename_search';
  let subject: { type: ReportSubjectType; id: string } | null =
    input.subject_type && input.subject_id ? { type: input.subject_type, id: input.subject_id } : null;

  const mapped = input.report_id && store ? await store.find(input.report_id) : null;
  if (mapped) {
    source = 'mapping';
    subject = { type: mapped.subjectType, id: mapped.subjectId };
    file = { id: mapped.fileId, name: mapped.fileName, updated_at: '' };
  } else {
    if (input.report_id && !input.meeting_id && !(subject && input.date)) {
      throw new Error(
        store
          ? 'No PDF is known for this report id (reports created before this server tracked them, or the PDF was not found at create time). Pass meeting_id, or subject_type + subject_id + date, to search by file name.'
          : 'Looking up a report by report id only works on the hosted server. Pass meeting_id, or subject_type + subject_id + date, to search by file name.'
      );
    }
    source = 'filename_search';
    let date = input.date ?? null;
    let time: string | null = null;
    if (input.meeting_id) {
      const meeting = (await client.request<MeetingLite>('meetings.info', { id: input.meeting_id })).data;
      const parts = reportNameParts(meeting.scheduled_at);
      if (!date || date === parts.date) time = parts.time;
      date = date ?? parts.date;
      if (!subject) {
        const c = meeting.customer;
        if (!c || (c.type !== 'contact' && c.type !== 'company')) {
          throw new Error('This meeting has no customer. Pass subject_type and subject_id (the contact, company or deal the report was attached to).');
        }
        subject = { type: c.type, id: c.id };
      }
    }
    const matches = await searchReportPdfs(client, subject!, date!, time);
    if (!matches.length) {
      return {
        found: false,
        subject,
        message: `No meeting report PDF dated ${date} on this ${subject!.type}. A report attached to another record (contact, company or deal) is stored on that record instead.`,
      };
    }
    [file, ...others] = matches;
  }

  let read: Awaited<ReturnType<typeof readReportPdf>>;
  try {
    read = await readReportPdf(client, file!.id);
  } catch (e) {
    if (!(e instanceof EmptyReportPdfError)) throw e;
    return {
      found: true,
      source,
      file_id: file!.id,
      file_name: file!.name,
      subject,
      download_empty: true,
      text: null,
      message: EMPTY_REPORT_PDF_MESSAGE,
      ...(others.length ? { other_matches: others.map((o) => ({ file_id: o.id, file_name: o.name })) } : {}),
    };
  }
  const { info, pdf } = read;

  return {
    found: true,
    source,
    file_id: file!.id,
    file_name: info.name ?? file!.name,
    subject,
    pages: pdf.pages,
    truncated: pdf.truncated,
    text: pdf.text,
    ...(others.length ? { other_matches: others.map((o) => ({ file_id: o.id, file_name: o.name })) } : {}),
  };
}

export const EMPTY_REPORT_PDF_MESSAGE =
  'The report exists in Teamleader, but the API download of its PDF is empty (0 bytes). Teamleader only serves report PDFs reliably through the API shortly after creation; the report itself stays visible in Teamleader. Open it in Teamleader (Files of the record, folder "Afspraakverslagen") to read it.';

export class EmptyReportPdfError extends Error {
  constructor(public readonly fileId: string) {
    super('The report PDF is empty (0 bytes)');
    this.name = 'EmptyReportPdfError';
  }
}

/** Downloads a report PDF and extracts its text. files.info first proves this connection may see the file. */
export async function readReportPdf(client: TeamleaderClient, fileId: string): Promise<{ info: FileSummary; bytes: number; pdf: PdfTextResult }> {
  const info = (await client.request<FileSummary>('files.info', { id: fileId })).data;
  if (info.size > MEETING_REPORT_MAX_BYTES) {
    throw new Error(`The report PDF is ${info.size} bytes; the maximum is ${MEETING_REPORT_MAX_BYTES} bytes`);
  }
  const link = (await client.request<{ location: string }>('files.download', { id: fileId })).data;
  const bytes = await client.downloadFromLocation(link.location, MEETING_REPORT_MAX_BYTES);
  if (bytes.length === 0) throw new EmptyReportPdfError(fileId);
  const pdf = await extractPdfText(bytes);
  return { info, bytes: bytes.length, pdf };
}

// ============================================================================
// UPDATE: Teamleader cannot edit a report, so create a new one, then delete the old PDF
// ============================================================================

export const MeetingReportUpdateSchema = z
  .object({
    id: z.string().uuid(),
    attach_to: z.object({ type: z.enum(['contact', 'company', 'deal']), id: z.string().uuid() }),
    summary: z.string().optional(),
    custom_fields: z.array(z.object({ id: z.string().uuid(), value: z.unknown() })).optional(),
    previous_report_id: z.string().uuid().optional(),
    previous_file_id: z.string().uuid().optional(),
  })
  .strict();

export type MeetingReportUpdateInput = z.infer<typeof MeetingReportUpdateSchema>;

export interface MeetingReportUpdateDeps {
  createReport: (input: { id: string; attach_to: { type: ReportSubjectType; id: string }; summary?: string; custom_fields?: Array<{ id: string; value?: unknown }> }) => Promise<{ data?: { id?: string } }>;
  store?: MeetingReportStore;
  lookup?: LookupOptions;
}

export interface MeetingReportUpdateResult {
  report_id: string | null;
  file_id: string | null;
  file_name: string | null;
  new_pdf_bytes: number | null;
  previous_file_id: string;
  previous_file_deleted: boolean;
  warnings: string[];
}

/**
 * Order is the whole point: resolve and check the old PDF, create the new report,
 * prove the new PDF exists and has content, and only then delete the old PDF.
 * Any failure before the delete leaves the old PDF in place.
 */
export async function updateMeetingReport(
  client: TeamleaderClient,
  rawInput: unknown,
  deps: MeetingReportUpdateDeps,
): Promise<MeetingReportUpdateResult> {
  const input = MeetingReportUpdateSchema.parse(rawInput);
  const subject = input.attach_to;
  const store = deps.store;

  // 1. Which PDF does this update replace?
  let previousFileId = input.previous_file_id ?? null;
  if (!previousFileId && input.previous_report_id) {
    const row = store ? await store.find(input.previous_report_id) : null;
    if (!row) throw new Error('No PDF is known for previous_report_id. Pass previous_file_id (find it with teamleader_meeting_report_info). Nothing was created or deleted.');
    previousFileId = row.fileId;
  }
  if (!previousFileId) {
    const row = store ? await store.findLatestForMeeting(input.id) : null;
    if (!row) throw new Error('No earlier report PDF is known for this meeting. Pass previous_file_id (find it with teamleader_meeting_report_info), or use teamleader_meeting_create_report for a first report. Nothing was created or deleted.');
    previousFileId = row.fileId;
  }

  // 2. Never delete anything that is not a report PDF on this same record.
  const previous = (await client.request<FileSummary>('files.info', { id: previousFileId })).data;
  if (!isReportPdf(previous)) {
    throw new Error(`File ${previousFileId} is not a meeting report PDF. Nothing was created or deleted.`);
  }
  if (!previous.subject || previous.subject.type !== subject.type || previous.subject.id !== subject.id) {
    throw new Error(`File ${previousFileId} is not attached to this ${subject.type}. Nothing was created or deleted.`);
  }

  // 3. Create the new report. If this throws, nothing has been deleted.
  const startedAt = new Date();
  const created = await deps.createReport({
    id: input.id,
    attach_to: subject,
    ...(input.summary !== undefined ? { summary: input.summary } : {}),
    ...(input.custom_fields ? { custom_fields: input.custom_fields } : {}),
  });
  const reportId = created.data?.id ?? null;
  const base = { report_id: reportId, previous_file_id: previousFileId };

  // 4. Find the new PDF (not the old one) and prove it has readable content.
  const lookup = await findNewReportPdf(client, subject, startedAt, { ...deps.lookup, excludeIds: [previousFileId] });
  if (!lookup.file) {
    return { ...base, file_id: null, file_name: null, new_pdf_bytes: null, previous_file_deleted: false, warnings: ['The new report was created, but its PDF did not show up within a few seconds. The previous PDF was NOT deleted, so the record now has both. Check with teamleader_meeting_report_info and delete the old PDF with teamleader_file_delete once the new one is there.'] };
  }
  let newBytes: number;
  try {
    newBytes = (await readReportPdf(client, lookup.file.id)).bytes;
  } catch (e) {
    return { ...base, file_id: lookup.file.id, file_name: lookup.file.name, new_pdf_bytes: null, previous_file_deleted: false, warnings: [`The new report PDF could not be read (${(e as Error).message}). The previous PDF was NOT deleted.`] };
  }

  // 5. Only now delete the old PDF.
  const warnings: string[] = [];
  let deleted = false;
  try {
    await client.request('files.delete', { id: previousFileId });
    deleted = true;
  } catch (e) {
    warnings.push(`The new report is in place, but deleting the previous PDF failed (${(e as Error).message}). Both PDFs are on the record now.`);
  }

  // 6. Teamleader names every report of a meeting the same; check the new PDF survived the delete.
  if (deleted) {
    try {
      newBytes = (await readReportPdf(client, lookup.file.id)).bytes;
    } catch (e) {
      warnings.push(`After deleting the previous PDF, the new PDF can no longer be read (${(e as Error).message}). Tell the user: the report content may be lost and must be checked in Teamleader.`);
    }
  }

  // 7. The new PDF replaces the old one in the mapping.
  if (store && reportId) {
    try {
      await store.replaceFile(previousFileId, {
        reportId,
        meetingId: input.id,
        subjectType: subject.type,
        subjectId: subject.id,
        fileId: lookup.file.id,
        fileName: lookup.file.name,
      });
    } catch {
      // Reading back falls back to a name search.
    }
  }

  return { ...base, file_id: lookup.file.id, file_name: lookup.file.name, new_pdf_bytes: newBytes, previous_file_deleted: deleted, warnings };
}

function toRow(r: Record<string, string> | undefined): MeetingReportFileRow | null {
  if (!r) return null;
  return {
    reportId: r.report_id,
    meetingId: r.meeting_id,
    subjectType: r.subject_type as ReportSubjectType,
    subjectId: r.subject_id,
    fileId: r.file_id,
    fileName: r.file_name,
  };
}

export function createMysqlMeetingReportStore(pool: Pool, tenantId: string): MeetingReportStore {
  return {
    async save(row) {
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      await pool.execute(
        `INSERT INTO meeting_report_files
           (tenant_id, report_id, meeting_id, subject_type, subject_id, file_id, file_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE file_id = VALUES(file_id), file_name = VALUES(file_name), updated_at = VALUES(updated_at)`,
        [tenantId, row.reportId, row.meetingId, row.subjectType, row.subjectId, row.fileId, row.fileName, now, now]
      );
    },
    async find(reportId) {
      const [rows] = await pool.execute(
        `SELECT report_id, meeting_id, subject_type, subject_id, file_id, file_name
           FROM meeting_report_files WHERE tenant_id = ? AND report_id = ? LIMIT 1`,
        [tenantId, reportId]
      );
      return toRow((rows as Array<Record<string, string>>)[0]);
    },
    async findLatestForMeeting(meetingId) {
      const [rows] = await pool.execute(
        `SELECT report_id, meeting_id, subject_type, subject_id, file_id, file_name
           FROM meeting_report_files WHERE tenant_id = ? AND meeting_id = ?
           ORDER BY updated_at DESC, id DESC LIMIT 1`,
        [tenantId, meetingId]
      );
      return toRow((rows as Array<Record<string, string>>)[0]);
    },
    async replaceFile(oldFileId, row) {
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      await pool.execute(
        `UPDATE meeting_report_files SET file_id = ?, file_name = ?, updated_at = ?
          WHERE tenant_id = ? AND file_id = ?`,
        [row.fileId, row.fileName, now, tenantId, oldFileId]
      );
      await this.save(row);
    },
  };
}
