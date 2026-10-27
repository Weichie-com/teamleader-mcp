import { describe, it, expect, beforeEach } from 'vitest';
import { createServer, TOOLS } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { compactRow, resetPaginationCache } from '../src/tools/list-output.js';
import { buildTimeTrackingSort } from '../src/tools/timetracking.js';

const USER = { type: 'user', id: '66abace2-62af-0836-a927-fe3f44b9b47b' };

function fakeClient() {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return { data: [] };
  };
  return { client: { request: handle, create: handle } as unknown as TeamleaderClient, calls };
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown>) =>
  (createServer(client) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

beforeEach(() => resetPaginationCache());

describe('timetracking_list compact label', () => {
  const entry = { id: 'te-1', user: USER, started_on: '2026-10-27', started_at: '2026-10-27T09:15:00+01:00', duration: 5400, description: null };

  it('shows date and duration instead of the user id when there is no description', () => {
    const line = compactRow(entry).split('\n')[0];
    expect(line).toBe('- 27/10/2026, 1u30 (id te-1)');
    expect(line).not.toContain(USER.id);
  });

  it('puts the description first', () => {
    expect(compactRow({ ...entry, description: 'Fix login\nsecond line' }).split('\n')[0]).toBe('- Fix login (27/10/2026, 1u30) (id te-1)');
  });

  it('falls back to started_on and formats short and whole-hour durations', () => {
    expect(compactRow({ ...entry, started_at: null, duration: 2700 }).split('\n')[0]).toBe('- 27/10/2026, 45min (id te-1)');
    expect(compactRow({ ...entry, duration: 7200 }).split('\n')[0]).toBe('- 27/10/2026, 2u (id te-1)');
    expect(compactRow({ ...entry, duration: 3900 }).split('\n')[0]).toBe('- 27/10/2026, 1u05 (id te-1)');
  });

  it('leaves other rows alone', () => {
    expect(compactRow({ id: 'd-1', title: 'Deal', duration: 60 }).split('\n')[0]).toBe('- Deal (id d-1)');
  });
});

describe('timetracking_list sort', () => {
  it('offers only starts_on, the field from the API spec', () => {
    const tool = TOOLS.find((t: any) => t.name === 'teamleader_timetracking_list') as any;
    expect(tool.inputSchema.properties.sort_by.enum).toEqual(['starts_on']);
  });

  it('maps the old started_at value to starts_on and rejects unknown fields', () => {
    expect(buildTimeTrackingSort('started_at', 'desc')).toEqual([{ field: 'starts_on', order: 'desc' }]);
    expect(buildTimeTrackingSort('starts_on')).toEqual([{ field: 'starts_on', order: 'asc' }]);
    expect(buildTimeTrackingSort(undefined)).toBeUndefined();
    expect(() => buildTimeTrackingSort('duration')).toThrow(/starts_on/);
  });

  it('sends starts_on to timeTracking.list', async () => {
    const { client, calls } = fakeClient();
    await callTool(client, 'teamleader_timetracking_list', { sort_by: 'started_at', sort_order: 'desc' });
    const call = calls.find((c) => c.endpoint === 'timeTracking.list');
    expect(call?.body.sort).toEqual([{ field: 'starts_on', order: 'desc' }]);
  });
});
