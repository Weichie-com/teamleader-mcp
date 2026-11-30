import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ZodError } from 'zod';
import { createServer, type ToolOutcome } from '../src/server.js';
import { TeamleaderApiError, type TeamleaderClient } from '../src/client/teamleader.js';
import { listEvents } from '../src/tools/calendar.js';
import { listTimeTracking } from '../src/tools/timetracking.js';
import { normalizeDateTime } from '../src/tools/date-filter.js';
import { errorDetail, ERROR_DETAIL_MAX } from '../src/error-detail.js';
import { classifyToolCall } from '../src/auth/bearer.js';
import { classifyApiCall } from '../src/call-classification.js';
import { logToFile } from '../src/log-redaction.js';

/** A client that records the request body and answers with an empty list. */
function recordingClient() {
  const calls: Array<{ endpoint: string; body: Record<string, any> }> = [];
  const client = {
    request: async (endpoint: string, body: Record<string, any>) => {
      calls.push({ endpoint, body });
      return { data: [] };
    },
  } as unknown as TeamleaderClient;
  return { client, calls };
}

function clientThatThrows(error: unknown): TeamleaderClient {
  const fail = async () => {
    throw error;
  };
  return { request: fail, create: fail, setAccessToken: () => {}, getAccessToken: () => 'token' } as unknown as TeamleaderClient;
}

async function callTool(client: TeamleaderClient, name: string, args: Record<string, unknown> = {}) {
  const events: string[] = [];
  const outcomes: ToolOutcome[] = [];
  const server = createServer(client, undefined, {
    onToolStart: () => events.push('start'),
    onToolOutcome: (o) => {
      events.push('outcome');
      outcomes.push(o);
    },
  });
  const handler = (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>>;
  })._requestHandlers.get('tools/call')!;
  const result = await handler({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 7 }).then(
    (r) => ({ ok: true as const, value: r }),
    (e) => ({ ok: false as const, value: e }),
  );
  return { result, outcomes, events };
}

describe('date filters', () => {
  it('turns a bare date into a Belgian day boundary, winter and summer', () => {
    expect(normalizeDateTime('2026-10-26', 'start')).toBe('2026-10-26T00:00:00+01:00');
    expect(normalizeDateTime('2026-11-02', 'end')).toBe('2026-11-02T23:59:59+01:00');
    expect(normalizeDateTime('2026-07-01', 'start')).toBe('2026-07-01T00:00:00+02:00');
  });

  it('keeps an explicit offset, maps Z to +00:00 and adds the Brussels offset when missing', () => {
    expect(normalizeDateTime('2026-10-26T09:30:00+01:00', 'start')).toBe('2026-10-26T09:30:00+01:00');
    expect(normalizeDateTime('2026-10-26T08:30:00Z', 'start')).toBe('2026-10-26T08:30:00+00:00');
    expect(normalizeDateTime('2026-10-26T09:30', 'end')).toBe('2026-10-26T09:30:00+01:00');
  });

  it('refuses values it cannot read', () => {
    for (const bad of ['next week', '26/10/2026', '2026-13-01', '2026-02-30', '2026-10-26T25:00:00', '']) {
      expect(normalizeDateTime(bad, 'start')).toBeNull();
    }
  });
});

describe('events.list filter mapping', () => {
  it('sends from/to as ends_after/starts_before, normalised', async () => {
    const { client, calls } = recordingClient();
    await listEvents(client, { from: '2026-10-26', to: '2026-11-02' });
    expect(calls[0].body.filter).toEqual({
      ends_after: '2026-10-26T00:00:00+01:00',
      starts_before: '2026-11-02T23:59:59+01:00',
    });
    expect(calls[0].body.filter).not.toHaveProperty('starts_after');
  });

  it('sends link as one object', async () => {
    const { client, calls } = recordingClient();
    const id = '0f3b8a6e-1f2a-4c55-9a77-2b1c3d4e5f60';
    await listEvents(client, { deal_id: id });
    expect(calls[0].body.filter).toEqual({ link: { type: 'deal', id } });
  });

  it('refuses two links at once and unreadable dates, without echoing the value', async () => {
    const { client, calls } = recordingClient();
    const id = '0f3b8a6e-1f2a-4c55-9a77-2b1c3d4e5f60';
    await expect(listEvents(client, { deal_id: id, company_id: id })).rejects.toThrow(ZodError);
    const err = await listEvents(client, { from: 'secret-ish value' }).catch((e) => e);
    expect(err).toBeInstanceOf(ZodError);
    expect(err.errors[0].message).toMatch(/^from must be a date \(YYYY-MM-DD\) or an ISO 8601 datetime/);
    expect(err.errors[0].message).not.toContain('secret-ish');
    expect(calls).toHaveLength(0);
  });

  it('reports an unreadable date as InvalidParams through the server', async () => {
    const { client } = recordingClient();
    const { result, outcomes } = await callTool(client, 'teamleader_events_list', { from: 'tomorrow' });
    expect(result.ok).toBe(false);
    expect(outcomes[0].errorCode).toBe('rpc_-32602');
    expect(outcomes[0].errorDetail).toMatch(/Validation error: from must be a date/);
  });
});

describe('timeTracking.list date filters', () => {
  it('normalises bare dates to datetimes with offset', async () => {
    const { client, calls } = recordingClient();
    await listTimeTracking(client, { started_after: '2026-10-01', started_before: '2026-10-31' });
    expect(calls[0].body.filter).toEqual({
      started_after: '2026-10-01T00:00:00+02:00',
      started_before: '2026-10-31T23:59:59+01:00',
    });
  });
});

describe('Teamleader errors reach the client readable', () => {
  it('turns a Teamleader 400 into a tool error with tl_400', async () => {
    const { result, outcomes, events } = await callTool(
      clientThatThrows(new TeamleaderApiError('filter.ends_after must be a valid date', 400, [])),
      'teamleader_events_list',
    );
    expect(result).toEqual({
      ok: true,
      value: { content: [{ type: 'text', text: 'Teamleader 400: filter.ends_after must be a valid date' }], isError: true },
    });
    expect(outcomes[0]).toMatchObject({
      status: 'error',
      errorCode: 'tl_400',
      errorDetail: 'Teamleader 400: filter.ends_after must be a valid date',
    });
    expect(events).toEqual(['start', 'outcome']);
  });

  it('keeps -32603 for real internal errors, with the exception as detail', async () => {
    const { result, outcomes } = await callTool(clientThatThrows(new TypeError('x is not a function')), 'teamleader_events_list');
    expect(result.ok).toBe(false);
    expect(outcomes[0]).toMatchObject({ errorCode: 'rpc_-32603', errorDetail: 'TypeError: x is not a function' });
  });

  it('classifies the response body the same way for api_calls', () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      result: { isError: true, content: [{ type: 'text', text: 'Teamleader 404: Not found' }] },
    });
    expect(classifyToolCall(body, true)).toEqual({ status: 'error', errorCode: 'tl_404', errorDetail: 'Teamleader 404: Not found' });
    expect(classifyApiCall('tools/call', body, true)).toMatchObject({ success: false, errorCode: 'tl_404', errorDetail: 'Teamleader 404: Not found' });
    const ok = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{}' }] } });
    expect(classifyApiCall('tools/call', ok, true).errorDetail).toBeNull();
  });
});

describe('error_detail', () => {
  it('is cut to 500 characters and never carries a bearer token', () => {
    const long = errorDetail(`Bearer abc.def.ghi ${'x'.repeat(2000)}`)!;
    expect(long.length).toBe(ERROR_DETAIL_MAX);
    expect(long).not.toContain('abc.def.ghi');
    expect(errorDetail('')).toBeNull();
    expect(errorDetail(null)).toBeNull();
  });

  it('drops e-mail addresses and echoed values', () => {
    const detail = errorDetail("Teamleader 403: Teamleader refused this request for jan@example.com. Invalid enum value. Expected 'a' | 'b', received 'Geheim'")!;
    expect(detail).not.toContain('jan@example.com');
    expect(detail).not.toContain('Geheim');
    expect(detail).toContain('<email>');
    expect(detail).toMatch(/^Teamleader 403: /);
  });

  it('can be written to a log file in storage/logs', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mcp-log-')), 'mcp.log');
    logToFile('API call logged: x [tool] (1ms, fail tl_400): Teamleader 400: nope', file);
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        expect(readFileSync(file, 'utf8')).toMatch(/fail tl_400\): Teamleader 400: nope\n$/);
        resolve();
      }, 50),
    );
  });
});
