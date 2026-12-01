import { describe, it, expect, vi } from 'vitest';
import { TeamleaderClient } from '../../src/client/teamleader.js';
import { createServer } from '../../src/server.js';
import {
  isReportPdf,
  findNewReportPdf,
  reportNameParts,
  searchReportPdfs,
  extractPdfText,
  meetingReportInfo,
  MEETING_REPORT_MAX_BYTES,
  type MeetingReportStore,
  type MeetingReportFileRow,
} from '../../src/tools/meeting-reports.js';

const COMPANY = '22222222-2222-4222-8222-222222222222';
const MEETING = 'f29abf48-337d-44b4-aad4-585f5277a456';
const REPORT = '6a90502e-09eb-4281-ad64-77a383221f28';
const FILE_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const FILE_B = 'aaaaaaaa-0000-4000-8000-000000000002';
const LOCATION = 'https://teamleader.s3.eu-west-1.amazonaws.com/report.pdf?sig=x';

/** Smallest valid PDF with one line of text, xref offsets computed. */
function makePdf(text: string): Uint8Array {
  const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

function file(id: string, name: string, updatedAt: string, extra: Record<string, unknown> = {}) {
  return { id, name, mime_type: 'application/pdf', folder: 'Afspraakverslagen', size: 900, updated_at: updatedAt, subject: null, uploaded_by: null, ...extra };
}

type Handler = (body: any) => unknown;

function fakeClient(handlers: Record<string, Handler>, pdf: Uint8Array = makePdf('MCP test report')) {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://teamleader.s3.')) {
      return new Response(pdf, { status: 200, headers: { 'Content-Length': String(pdf.length) } });
    }
    const endpoint = url.split('/').pop()!;
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ endpoint, body });
    const h = handlers[endpoint];
    if (!h) return new Response(JSON.stringify({ errors: [{ title: 'not mocked' }] }), { status: 404 });
    const res = h(body);
    if (res instanceof Response) return res;
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const client = new TeamleaderClient({ accessToken: 't', fetch: fetchFn as unknown as typeof fetch });
  return { client, calls, fetchFn };
}

function memoryStore(rows: MeetingReportFileRow[] = []): MeetingReportStore & { rows: MeetingReportFileRow[] } {
  return {
    rows,
    async save(row) { rows.push(row); },
    async find(id) { return rows.find((r) => r.reportId === id) ?? null; },
  };
}

const noSleep = { sleep: async () => {} };

describe('isReportPdf', () => {
  it('accepts PDFs in the report folder or with the report name prefix', () => {
    expect(isReportPdf({ name: 'x.pdf', mime_type: 'application/pdf', folder: 'Afspraakverslagen' })).toBe(true);
    expect(isReportPdf({ name: 'Afspraakverslag 2026-12-01 17u45 Y.pdf', mime_type: 'application/pdf', folder: 'General' })).toBe(true);
    expect(isReportPdf({ name: 'Offerte.pdf', mime_type: 'application/pdf', folder: 'General' })).toBe(false);
    expect(isReportPdf({ name: 'Afspraakverslag.docx', mime_type: 'application/msword', folder: 'Afspraakverslagen' })).toBe(false);
  });
});

describe('findNewReportPdf', () => {
  const since = new Date('2026-12-01T20:00:00Z');

  it('returns the newest report PDF updated after the create, first try', async () => {
    const { client, calls } = fakeClient({
      'files.list': () => ({ data: [
        file(FILE_A, 'Afspraakverslag 2026-11-01 10u00 Y.pdf', '2026-11-01T10:00:00+00:00'),
        file(FILE_B, 'Afspraakverslag 2026-12-01 21u00 Y.pdf', '2026-12-01T20:00:03+00:00'),
        file('cccccccc-0000-4000-8000-000000000003', 'Offerte.pdf', '2026-12-01T20:00:05+00:00', { folder: 'General' }),
      ] }),
    });
    const res = await findNewReportPdf(client, { type: 'company', id: COMPANY }, since, noSleep);
    expect(res).toEqual({ file: { id: FILE_B, name: 'Afspraakverslag 2026-12-01 21u00 Y.pdf', updated_at: '2026-12-01T20:00:03+00:00' }, attempts: 1 });
    expect(calls[0].body).toEqual({ filter: { subject: { type: 'company', id: COMPANY } }, page: { size: 100, number: 1 }, sort: [{ field: 'updated_at', order: 'desc' }] });
  });

  it('retries while the PDF is not there yet', async () => {
    let n = 0;
    const sleep = vi.fn(async () => {});
    const { client } = fakeClient({
      'files.list': () => (++n < 3 ? { data: [] } : { data: [file(FILE_A, 'Afspraakverslag 2026-12-01 21u00 Y.pdf', '2026-12-01T20:00:04+00:00')] }),
    });
    const res = await findNewReportPdf(client, { type: 'deal', id: COMPANY }, since, { sleep, delaysMs: [0, 10, 20, 30] });
    expect(res.file?.id).toBe(FILE_A);
    expect(res.attempts).toBe(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([10, 20]);
  });

  it('gives up after the bounded attempts and ignores old reports', async () => {
    const { client, calls } = fakeClient({
      'files.list': () => ({ data: [file(FILE_A, 'Afspraakverslag 2026-11-01 10u00 Y.pdf', '2026-11-01T10:00:00+00:00')] }),
    });
    const res = await findNewReportPdf(client, { type: 'company', id: COMPANY }, since, noSleep);
    expect(res).toEqual({ file: null, attempts: 4 });
    expect(calls).toHaveLength(4);
  });

  it('swallows listing errors so the create stays successful', async () => {
    const { client } = fakeClient({ 'files.list': () => new Response('{"errors":[{"title":"forbidden"}]}', { status: 403 }) });
    const res = await findNewReportPdf(client, { type: 'company', id: COMPANY }, since, noSleep);
    expect(res.file).toBeNull();
  });
});

describe('reportNameParts and searchReportPdfs', () => {
  it('reads date and time in the meeting offset', () => {
    expect(reportNameParts('2026-12-01T17:45:00+01:00')).toEqual({ date: '2026-12-01', time: '17u45' });
    expect(reportNameParts('2026-12-01')).toEqual({ date: '2026-12-01', time: null });
    expect(() => reportNameParts('yesterday')).toThrow();
  });

  it('prefers the exact date and time, falls back to the date', async () => {
    const { client } = fakeClient({
      'files.list': () => ({ data: [
        file(FILE_A, 'Afspraakverslag 2026-12-01 09u00 Y.pdf', '2026-12-01T09:10:00+00:00'),
        file(FILE_B, 'Afspraakverslag 2026-12-01 17u45 Y.pdf', '2026-12-01T17:50:00+00:00'),
      ] }),
    });
    const exact = await searchReportPdfs(client, { type: 'company', id: COMPANY }, '2026-12-01', '17u45');
    expect(exact.map((f) => f.id)).toEqual([FILE_B]);
    const byDate = await searchReportPdfs(client, { type: 'company', id: COMPANY }, '2026-12-01', '12u00');
    expect(byDate.map((f) => f.id)).toEqual([FILE_B, FILE_A]);
  });
});

describe('extractPdfText', () => {
  it('extracts text from a PDF', async () => {
    const res = await extractPdfText(makePdf('MCP test report, can be deleted'));
    expect(res.text).toContain('MCP test report, can be deleted');
    expect(res.pages).toBe(1);
    expect(res.truncated).toBe(false);
  });

  it('refuses non-PDF bytes and oversized input before parsing', async () => {
    await expect(extractPdfText(new Uint8Array(Buffer.from('<html>')))).rejects.toThrow(/not a PDF/);
    await expect(extractPdfText(new Uint8Array(MEETING_REPORT_MAX_BYTES + 1))).rejects.toThrow(/maximum/);
  });
});

describe('meetingReportInfo', () => {
  const download = () => ({ data: { location: LOCATION, expires_at: '2026-12-01T21:00:00+00:00' } });
  const info = (name: string) => () => ({ data: file(FILE_A, name, '2026-12-01T17:50:00+00:00') });

  it('uses the stored mapping for a report id', async () => {
    const store = memoryStore([{ reportId: REPORT, meetingId: MEETING, subjectType: 'company', subjectId: COMPANY, fileId: FILE_A, fileName: 'Afspraakverslag 2026-12-01 17u45 Y.pdf' }]);
    const { client, calls } = fakeClient({ 'files.info': info('Afspraakverslag 2026-12-01 17u45 Y.pdf'), 'files.download': download });
    const res = await meetingReportInfo(client, { report_id: REPORT }, store);
    expect(res).toMatchObject({ found: true, source: 'mapping', file_id: FILE_A, file_name: 'Afspraakverslag 2026-12-01 17u45 Y.pdf', subject: { type: 'company', id: COMPANY } });
    expect((res as { text: string }).text).toContain('MCP test report');
    expect(calls.map((c) => c.endpoint)).toEqual(['files.info', 'files.download']);
  });

  it('falls back to a file name search from the meeting', async () => {
    const { client, calls } = fakeClient({
      'meetings.info': () => ({ data: { id: MEETING, scheduled_at: '2026-12-01T17:45:00+01:00', customer: { type: 'company', id: COMPANY } } }),
      'files.list': () => ({ data: [
        file(FILE_A, 'Afspraakverslag 2026-12-01 17u45 Y.pdf', '2026-12-01T17:50:00+00:00'),
        file(FILE_B, 'Afspraakverslag 2026-11-30 17u45 Y.pdf', '2026-11-30T17:50:00+00:00'),
      ] }),
      'files.info': info('Afspraakverslag 2026-12-01 17u45 Y.pdf'),
      'files.download': download,
    });
    const res = await meetingReportInfo(client, { report_id: REPORT, meeting_id: MEETING }, memoryStore());
    expect(res).toMatchObject({ found: true, source: 'filename_search', file_id: FILE_A });
    expect(res).not.toHaveProperty('other_matches');
    expect(calls.find((c) => c.endpoint === 'files.list')!.body.filter.subject).toEqual({ type: 'company', id: COMPANY });
  });

  it('searches the given subject and date for older reports', async () => {
    const { client } = fakeClient({
      'files.list': () => ({ data: [file(FILE_A, 'Afspraakverslag 2026-12-01 17u45 Y.pdf', '2026-12-01T17:50:00+00:00'), file(FILE_B, 'Afspraakverslag 2026-12-01 09u00 Y.pdf', '2026-12-01T09:05:00+00:00')] }),
      'files.info': info('Afspraakverslag 2026-12-01 17u45 Y.pdf'),
      'files.download': download,
    });
    const res = await meetingReportInfo(client, { subject_type: 'deal', subject_id: COMPANY, date: '2026-12-01' });
    expect(res).toMatchObject({ found: true, file_id: FILE_A, other_matches: [{ file_id: FILE_B }] });
  });

  it('says clearly when nothing matches', async () => {
    const { client } = fakeClient({ 'files.list': () => ({ data: [] }) });
    const res = await meetingReportInfo(client, { subject_type: 'company', subject_id: COMPANY, date: '2026-12-01' });
    expect(res).toMatchObject({ found: false });
  });

  it('explains what to pass when a report id is unknown', async () => {
    const { client } = fakeClient({});
    await expect(meetingReportInfo(client, { report_id: REPORT }, memoryStore())).rejects.toThrow(/meeting_id/);
    await expect(meetingReportInfo(client, { report_id: REPORT })).rejects.toThrow(/hosted server/);
  });

  it('validates the input shape', async () => {
    const { client } = fakeClient({});
    await expect(meetingReportInfo(client, {})).rejects.toThrow();
    await expect(meetingReportInfo(client, { subject_type: 'company', date: '2026-12-01' })).rejects.toThrow();
  });

  it('refuses a download location outside Teamleader storage', async () => {
    const store = memoryStore([{ reportId: REPORT, meetingId: MEETING, subjectType: 'company', subjectId: COMPANY, fileId: FILE_A, fileName: 'a.pdf' }]);
    const { client } = fakeClient({ 'files.info': info('a.pdf'), 'files.download': () => ({ data: { location: 'https://evil.example.com/x.pdf' } }) });
    await expect(meetingReportInfo(client, { report_id: REPORT }, store)).rejects.toThrow(/unexpected location host/);
  });

  it('refuses an oversized download', async () => {
    const store = memoryStore([{ reportId: REPORT, meetingId: MEETING, subjectType: 'company', subjectId: COMPANY, fileId: FILE_A, fileName: 'a.pdf' }]);
    const { client } = fakeClient({ 'files.info': () => ({ data: file(FILE_A, 'a.pdf', '2026-12-01T17:50:00+00:00', { size: MEETING_REPORT_MAX_BYTES + 1 }) }), 'files.download': download });
    await expect(meetingReportInfo(client, { report_id: REPORT }, store)).rejects.toThrow(/maximum/);
  });
});

describe('server wiring', () => {
  const callTool = (server: unknown, name: string, args: Record<string, unknown>) =>
    (server as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
      ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, {});

  it('stores the report to PDF mapping after a create, ids and name only', async () => {
    const store = memoryStore();
    const { client } = fakeClient({
      'meetings.createReport': () => ({ data: { type: 'meetingReport', id: REPORT } }),
      'files.list': () => ({ data: [file(FILE_A, 'Afspraakverslag 2026-12-01 17u45 Y.pdf', new Date().toISOString())] }),
    });
    const server = createServer(client, undefined, { meetingReports: store });
    const res = await callTool(server, 'teamleader_meeting_create_report', { id: MEETING, attach_to_type: 'company', attach_to_id: COMPANY, summary: 'secret text' });
    expect(JSON.parse(res.content[0].text)).toMatchObject({ data: { id: REPORT }, file_id: FILE_A });
    expect(store.rows).toEqual([{ reportId: REPORT, meetingId: MEETING, subjectType: 'company', subjectId: COMPANY, fileId: FILE_A, fileName: 'Afspraakverslag 2026-12-01 17u45 Y.pdf' }]);
    expect(JSON.stringify(store.rows)).not.toContain('secret text');
  });

  it('keeps the create successful when the store fails', async () => {
    const store: MeetingReportStore = { save: async () => { throw new Error('db down'); }, find: async () => null };
    const { client } = fakeClient({
      'meetings.createReport': () => ({ data: { type: 'meetingReport', id: REPORT } }),
      'files.list': () => ({ data: [file(FILE_A, 'Afspraakverslag 2026-12-01 17u45 Y.pdf', new Date().toISOString())] }),
    });
    const server = createServer(client, undefined, { meetingReports: store });
    const res = await callTool(server, 'teamleader_meeting_create_report', { id: MEETING, attach_to_type: 'company', attach_to_id: COMPANY });
    expect(JSON.parse(res.content[0].text)).toMatchObject({ data: { id: REPORT }, file_id: FILE_A });
  });

  it('keeps the create successful when the PDF is not found within the retries', async () => {
    const { client, calls } = fakeClient({
      'meetings.createReport': () => ({ data: { type: 'meetingReport', id: REPORT } }),
      'files.list': () => ({ data: [] }),
    });
    const res = await callTool(createServer(client), 'teamleader_meeting_create_report', { id: MEETING, attach_to_type: 'deal', attach_to_id: COMPANY });
    const body = JSON.parse(res.content[0].text);
    expect(body).toMatchObject({ data: { id: REPORT }, file_id: null });
    expect(body.file_note).toMatch(/did not show up/);
    expect(calls.filter((c) => c.endpoint === 'files.list')).toHaveLength(4);
  }, 15000);
});
