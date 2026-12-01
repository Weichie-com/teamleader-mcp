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
      const hit = files.find((f) => Date.parse(f.updated_at) >= threshold);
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

  // files.info proves this connection may see the file before we fetch it.
  const info = (await client.request<FileSummary>('files.info', { id: file!.id })).data;
  if (info.size > MEETING_REPORT_MAX_BYTES) {
    throw new Error(`The report PDF is ${info.size} bytes; the maximum is ${MEETING_REPORT_MAX_BYTES} bytes`);
  }
  const link = (await client.request<{ location: string }>('files.download', { id: file!.id })).data;
  const bytes = await client.downloadFromLocation(link.location, MEETING_REPORT_MAX_BYTES);
  const pdf = await extractPdfText(bytes);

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
      const r = (rows as Array<Record<string, string>>)[0];
      if (!r) return null;
      return {
        reportId: r.report_id,
        meetingId: r.meeting_id,
        subjectType: r.subject_type as ReportSubjectType,
        subjectId: r.subject_id,
        fileId: r.file_id,
        fileName: r.file_name,
      };
    },
  };
}
