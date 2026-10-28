import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import type { Pool } from 'mysql2/promise';
import { createServer, type ScopeContext } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { toolMode } from '../src/scopes.js';
import {
  buildUploadLink,
  createMysqlFileLinkIssuer,
  newLinkSecret,
  FILE_LINK_MAX_BYTES,
  FILE_LINKS_PER_TENANT_WINDOW,
  type FileLinkIssuer,
  type FileLinkRow,
} from '../src/file-links.js';

const DEAL = '11111111-1111-4111-8111-111111111111';
const FILE = '22222222-2222-4222-8222-222222222222';
const BASE = 'https://teamleadermcp.weichie.app';

function fakeIssuer() {
  const rows: FileLinkRow[] = [];
  const issuer: FileLinkIssuer = {
    baseUrl: BASE,
    async issue(row) {
      rows.push(row);
      return 'S'.repeat(43);
    },
  };
  return { issuer, rows };
}

function fakeClient(answers: Record<string, (body: any) => unknown> = {}) {
  const calls: string[] = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push(endpoint);
    return answers[endpoint] ? answers[endpoint](body) : { data: [] };
  };
  return { client: { request: handle } as unknown as TeamleaderClient, calls };
}

function handlerOf(server: unknown, method: string) {
  return (server as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get(method)!;
}

async function callTool(client: TeamleaderClient, name: string, args: Record<string, unknown>, context: ScopeContext = {}) {
  return handlerOf(createServer(client, undefined, context), 'tools/call')(
    { method: 'tools/call', params: { name, arguments: args } },
    { requestId: 1 }
  );
}

const textOf = (res: any) => res.content[0].text as string;

describe('teamleader_file_upload_link', () => {
  it('returns a one-time PUT link on our domain with limits and a curl example', async () => {
    const { issuer, rows } = fakeIssuer();
    const now = Date.parse('2026-10-28T12:00:00Z');
    const link = await buildUploadLink(issuer, { subject_type: 'deal', subject_id: DEAL, file_name: "Plan Yves's gelijkvloers.pdf" }, now);

    expect(link.url).toBe(`${BASE}/files/upload/${'S'.repeat(43)}`);
    expect(link.method).toBe('PUT');
    expect(link.max_bytes).toBe(50 * 1024 * 1024);
    expect(link.expires_at).toBe('2026-10-28T12:10:00.000Z');
    expect(link.subject).toEqual({ type: 'deal', id: DEAL });
    expect(link.example_curl).toBe(`curl -sS --fail-with-body -T 'Plan Yves'\\''s gelijkvloers.pdf' '${link.url}'`);
    expect(rows[0]).toMatchObject({ kind: 'upload', subjectType: 'deal', subjectId: DEAL, maxBytes: FILE_LINK_MAX_BYTES });
  });

  it('maps project to the nextgenProject subject Teamleader expects', async () => {
    const { issuer, rows } = fakeIssuer();
    await buildUploadLink(issuer, { subject_type: 'project', subject_id: DEAL, file_name: 'werf.jpg', folder: 'Werfbezoek' });
    expect(rows[0]).toMatchObject({ subjectType: 'nextgenProject', folder: 'Werfbezoek' });
  });

  it('rejects types outside the allowlist, paths and bad ids before issuing anything', async () => {
    const { issuer, rows } = fakeIssuer();
    await expect(buildUploadLink(issuer, { subject_type: 'deal', subject_id: DEAL, file_name: 'tool.exe' })).rejects.toThrow(/must end in one of/);
    await expect(buildUploadLink(issuer, { subject_type: 'deal', subject_id: DEAL, file_name: '../etc/x.pdf' })).rejects.toThrow(/slashes/);
    await expect(buildUploadLink(issuer, { subject_type: 'invoice', subject_id: DEAL, file_name: 'a.pdf' })).rejects.toThrow();
    await expect(buildUploadLink(issuer, { subject_type: 'deal', subject_id: 'nope', file_name: 'a.pdf' })).rejects.toThrow();
    expect(rows).toHaveLength(0);
  });

  it('is a write tool in the files group and listed with its schema', async () => {
    expect(toolMode('teamleader_file_upload_link')).toBe('write');
    const list = await handlerOf(createServer(fakeClient().client), 'tools/list')({ method: 'tools/list', params: {} }, {});
    const tool = list.tools.find((t: any) => t.name === 'teamleader_file_upload_link');
    expect(tool.inputSchema.required).toEqual(['subject_type', 'subject_id', 'file_name']);
    expect(tool.inputSchema.properties.subject_type.enum).toEqual(['deal', 'company', 'contact', 'project']);
  });

  it('says it needs the hosted server when no issuer is wired (stdio CLI)', async () => {
    const res = await callTool(fakeClient().client, 'teamleader_file_upload_link', { subject_type: 'deal', subject_id: DEAL, file_name: 'a.pdf' })
      .catch((e: Error) => e);
    expect(String(res instanceof Error ? res.message : textOf(res))).toMatch(/only available on the hosted server/);
  });
});

describe('teamleader_file_download', () => {
  const answers = {
    'files.info': () => ({ data: { id: FILE, name: 'Offerte 042.pdf', size: 1234, mime_type: 'application/pdf' } }),
    'files.download': () => ({ data: { location: 'https://cdn.teamleader.eu/secret-60s', expires_at: 'x' } }),
  };

  it('returns our 15-minute proxied link and never the Teamleader URL', async () => {
    const { client, calls } = fakeClient(answers);
    const { issuer, rows } = fakeIssuer();
    const res = await callTool(client, 'teamleader_file_download', { id: FILE }, { fileLinks: issuer });
    const out = JSON.parse(textOf(res));

    expect(out.url).toBe(`${BASE}/files/download/${'S'.repeat(43)}`);
    expect(out.file).toEqual({ id: FILE, name: 'Offerte 042.pdf', size: 1234, mime_type: 'application/pdf' });
    expect(out.example_curl).toContain("-o 'Offerte 042.pdf'");
    expect(textOf(res)).not.toContain('cdn.teamleader.eu');
    expect(calls).toEqual(['files.info']);
    expect(rows[0]).toMatchObject({ kind: 'download', fileId: FILE });
    expect(rows[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(14 * 60 * 1000);
  });

  it('keeps the Teamleader link in the stdio CLI', async () => {
    const res = await callTool(fakeClient(answers).client, 'teamleader_file_download', { id: FILE });
    expect(textOf(res)).toContain('cdn.teamleader.eu');
  });
});

describe('mysql issuer', () => {
  function fakePool(issuedRecently = 0) {
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      async execute(sql: string, params: unknown[]) {
        statements.push({ sql, params });
        return sql.startsWith('SELECT COUNT') ? [[{ n: issuedRecently }]] : [{ affectedRows: 1 }];
      },
    } as unknown as Pool;
    return { pool, statements };
  }

  it('stores only the SHA-256 of a 256-bit secret, bound to tenant, user and credential', async () => {
    const { pool, statements } = fakePool();
    const issuer = createMysqlFileLinkIssuer(pool, { tenantId: 'tenant-1', userId: 7, credentialId: 'cred-1' }, BASE);
    const token = await issuer.issue({ kind: 'upload', subjectType: 'deal', subjectId: DEAL, fileName: 'a.pdf', expiresAt: new Date() });

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const insert = statements.find((s) => s.sql.includes('INSERT INTO file_links'))!;
    expect(insert.params[0]).toBe(createHash('sha256').update(token).digest('hex'));
    expect(insert.params).not.toContain(token);
    expect(insert.params.slice(1, 5)).toEqual(['upload', 'tenant-1', 7, 'cred-1']);
  });

  it('refuses new links once a tenant hit the per-10-minute limit', async () => {
    const { pool, statements } = fakePool(FILE_LINKS_PER_TENANT_WINDOW);
    const issuer = createMysqlFileLinkIssuer(pool, { tenantId: 't', userId: null, credentialId: null }, BASE);
    await expect(issuer.issue({ kind: 'download', fileId: FILE, expiresAt: new Date() })).rejects.toThrow(/Too many file links/);
    expect(statements.some((s) => s.sql.includes('INSERT'))).toBe(false);
  });

  it('generates distinct secrets', () => {
    expect(newLinkSecret().token).not.toBe(newLinkSecret().token);
  });
});
