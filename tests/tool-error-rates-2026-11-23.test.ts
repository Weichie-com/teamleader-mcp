import { describe, it, expect, beforeEach } from 'vitest';
import { createServer, TOOLS, PROJECT_TASK_FALLBACK_NOTE, PROJECT_TASK_NOT_FOUND, type ScopeContext } from '../src/server.js';
import { TeamleaderApiError, TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache } from '../src/tools/list-output.js';

// Fixes from the tool error rate investigation of 23/11/2026: project_task_info got
// regular task IDs (time entry subject "todo") and failed with a bare 404.

const TASK_ID = '7eb73b2f-1111-4222-8333-944455556666';

type Responder = (endpoint: string, body: any) => unknown;

function fakeClient(respond: Responder) {
  const calls: Array<{ endpoint: string; body: any }> = [];
  const handle = async (endpoint: string, body: any) => {
    calls.push({ endpoint, body });
    return respond(endpoint, body);
  };
  return { client: { request: handle, create: handle } as unknown as TeamleaderClient, calls };
}

const callTool = (client: TeamleaderClient, name: string, args: Record<string, unknown>, context: ScopeContext = {}) =>
  (createServer(client, undefined, context) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

const notFound = () => { throw new TeamleaderApiError('Unknown API error', 404, []); };
const tool = (name: string) => TOOLS.find((t: any) => t.name === name) as any;

beforeEach(() => resetPaginationCache());

describe('project_task_info', () => {
  it('returns a new-project task as before, without touching tasks.info', async () => {
    const task = { id: TASK_ID, title: 'Design' };
    const { client, calls } = fakeClient(() => ({ data: task }));
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID });
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: task });
    expect(calls.map((c) => c.endpoint)).toEqual(['projects-v2/tasks.info']);
  });

  it('answers a regular task ID from tasks.info instead of failing with 404', async () => {
    const task = { id: TASK_ID, title: 'Call back' };
    const { client, calls } = fakeClient((endpoint) => (endpoint === 'tasks.info' ? { data: task } : notFound()));
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID });
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: task, note: PROJECT_TASK_FALLBACK_NOTE });
    expect(calls).toEqual([
      { endpoint: 'projects-v2/tasks.info', body: { id: TASK_ID } },
      { endpoint: 'tasks.info', body: { id: TASK_ID } },
    ]);
  });

  it('says which tool to use when the ID is unknown in both places', async () => {
    const { client } = fakeClient(notFound);
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toBe(`Teamleader 404: ${PROJECT_TASK_NOT_FOUND}`);
  });

  it('does not call tasks.info for a non-UUID id and still gives the hint', async () => {
    const { client, calls } = fakeClient(notFound);
    const res = await callTool(client, 'teamleader_project_task_info', { id: 'not-a-uuid' });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('use teamleader_task_info');
    expect(calls.map((c) => c.endpoint)).toEqual(['projects-v2/tasks.info']);
  });

  it('does not fall back when the token lacks the scope of teamleader_task_info', async () => {
    const { client, calls } = fakeClient((endpoint) => (endpoint === 'tasks.info' ? { data: { id: TASK_ID } } : notFound()));
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID }, { scopes: ['tl:projects.read'] });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(PROJECT_TASK_NOT_FOUND);
    expect(calls.map((c) => c.endpoint)).toEqual(['projects-v2/tasks.info']);
  });

  it('does not fall back when teamleader_task_info is outside the tool allowlist', async () => {
    const { client, calls } = fakeClient((endpoint) => (endpoint === 'tasks.info' ? { data: { id: TASK_ID } } : notFound()));
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID }, {
      scopes: ['tl:projects.read', 'tl:time.read'],
      toolAllowlist: ['teamleader_project_task_info'],
    });
    expect(res.isError).toBe(true);
    expect(calls.map((c) => c.endpoint)).toEqual(['projects-v2/tasks.info']);
  });

  it('falls back when the token has both scopes', async () => {
    const { client } = fakeClient((endpoint) => (endpoint === 'tasks.info' ? { data: { id: TASK_ID } } : notFound()));
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID }, { scopes: ['tl:projects.read', 'tl:time.read'] });
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text).note).toBe(PROJECT_TASK_FALLBACK_NOTE);
  });

  it('audits a fallback as one call of the original tool', async () => {
    const outcomes: any[] = [];
    const onToolOutcome = (o: unknown) => outcomes.push(o);
    const ok = fakeClient((endpoint) => (endpoint === 'tasks.info' ? { data: { id: TASK_ID } } : notFound()));
    await callTool(ok.client, 'teamleader_project_task_info', { id: TASK_ID }, { onToolOutcome });
    const missing = fakeClient(notFound);
    await callTool(missing.client, 'teamleader_project_task_info', { id: TASK_ID }, { onToolOutcome });
    expect(outcomes).toHaveLength(2);
    expect(outcomes.map((o) => o.toolName)).toEqual(['teamleader_project_task_info', 'teamleader_project_task_info']);
    expect(outcomes[0].status).not.toBe(outcomes[1].status);
    expect(outcomes[1].errorCode).toBe('tl_404');
  });

  it('passes other errors through without a fallback', async () => {
    const { client, calls } = fakeClient(() => { throw new TeamleaderApiError('Bad request', 400, []); });
    const res = await callTool(client, 'teamleader_project_task_info', { id: TASK_ID });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toBe('Teamleader 400: Bad request');
    expect(calls).toHaveLength(1);
  });

  it('reports a 403 from the fallback as a rights problem', async () => {
    const { client } = fakeClient((endpoint) => {
      if (endpoint === 'tasks.info') throw new TeamleaderApiError('No access to task', 403, []);
      return notFound();
    });
    await expect(callTool(client, 'teamleader_project_task_info', { id: TASK_ID })).rejects.toThrow(/Teamleader 403/);
  });

  it('tells the model which IDs each task tool takes', () => {
    expect(tool('teamleader_project_task_info').description).toMatch(/nextgenTask/);
    expect(tool('teamleader_project_task_info').description).toMatch(/teamleader_task_info/);
    expect(tool('teamleader_task_info').description).toMatch(/todo/);
  });
});

describe('timer_current empty answers', () => {
  const realClient = (status: number, body: string) =>
    new TeamleaderClient({
      accessToken: 'test',
      baseUrl: 'https://api.focus.teamleader.eu',
      fetch: (async () => new Response(status === 204 ? null : body, { status })) as unknown as typeof fetch,
    } as any);

  it('treats a 204 with an empty body as no running timer', async () => {
    const res = await callTool(realClient(204, ''), 'teamleader_timer_current', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: null, message: 'No timer is running' });
  });

  it('treats data: null as no running timer', async () => {
    const res = await callTool(realClient(200, '{"data":null}'), 'teamleader_timer_current', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text)).toEqual({ data: null, message: 'No timer is running' });
  });

  it('treats the real Teamleader 404 body as no running timer', async () => {
    const res = await callTool(realClient(404, '{"errors":[{"code":404,"title":"You have no running timer","status":404}]}'), 'teamleader_timer_current', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(res.content[0].text).message).toBe('No timer is running');
  });
});

describe('timetracking_list request shape', () => {
  it('widens date-only bounds to whole days, sends user and subject as Teamleader filters and sorts on starts_on', async () => {
    const { client, calls } = fakeClient(() => ({ data: [] }));
    const res = await callTool(client, 'teamleader_timetracking_list', {
      user_id: '66abace2-62af-0836-a927-fe3f44b9b47b',
      started_after: '2026-11-01',
      started_before: '2026-11-23',
      subject_type: 'todo',
      subject_id: TASK_ID,
      sort_by: 'starts_on',
      sort_order: 'desc',
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0].endpoint).toBe('timeTracking.list');
    expect(calls[0].body.filter).toMatchObject({
      user_id: '66abace2-62af-0836-a927-fe3f44b9b47b',
      started_after: '2026-11-01T00:00:00+01:00',
      started_before: '2026-11-23T23:59:59+01:00',
      subject: { type: 'todo', id: TASK_ID },
    });
    expect(calls[0].body.sort).toEqual([{ field: 'starts_on', order: 'desc' }]);
  });
});
