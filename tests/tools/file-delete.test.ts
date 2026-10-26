import { describe, it, expect } from 'vitest';
import { TeamleaderClient } from '../../src/client/teamleader.js';
import { deleteFile } from '../../src/tools/files.js';
import { TOOLS } from '../../src/server.js';
import { TOOL_SCOPES } from '../../src/scopes.js';

/**
 * teamleader_file_delete: records the exact request sent to Teamleader.
 * Any URL that is not explicitly stubbed fails the test.
 */

const API = 'https://api.focus.teamleader.eu';
const FILE_ID = 'a2086c6e-621f-0e73-af83-c4c312248099';

interface Recorded {
  url: string;
  json?: Record<string, unknown>;
}

function recordingClient(stubs: Record<string, { status?: number; body?: unknown }>) {
  const calls: Recorded[] = [];
  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    const stub = stubs[url];
    if (!stub) {
      throw new Error(`Stray request to ${url}`);
    }
    const json = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, json });
    return new Response(stub.body === undefined ? null : JSON.stringify(stub.body), {
      status: stub.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const client = new TeamleaderClient({ accessToken: 'test-token', fetch: fetchFn as unknown as typeof fetch });
  return { client, calls };
}

describe('teamleader_file_delete', () => {
  it('posts the single id to files.delete and handles 204', async () => {
    const { client, calls } = recordingClient({ [`${API}/files.delete`]: { status: 204 } });

    const result = await deleteFile(client, { id: FILE_ID });

    expect(result).toEqual({ id: FILE_ID });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${API}/files.delete`);
    expect(calls[0].json).toEqual({ id: FILE_ID });
  });

  it('rejects a non-uuid id without calling Teamleader', async () => {
    const { client, calls } = recordingClient({});
    await expect(deleteFile(client, { id: 'not-a-uuid' })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('rejects a list of ids and extra fields', async () => {
    const { client, calls } = recordingClient({});
    await expect(deleteFile(client, { id: [FILE_ID] } as unknown as { id: string })).rejects.toThrow();
    await expect(deleteFile(client, { id: FILE_ID, ids: [FILE_ID] } as unknown as { id: string })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('surfaces a Teamleader error', async () => {
    const { client } = recordingClient({
      [`${API}/files.delete`]: { status: 404, body: { errors: [{ title: 'File not found' }] } },
    });
    await expect(deleteFile(client, { id: FILE_ID })).rejects.toThrow();
  });

  it('is registered with a single required id and a permanent-delete warning', () => {
    const tool = TOOLS.find((t) => t.name === 'teamleader_file_delete');
    expect(tool).toBeDefined();
    const schema = tool!.inputSchema as { properties: Record<string, unknown>; required?: string[] };
    expect(Object.keys(schema.properties)).toEqual(['id']);
    expect(schema.required).toEqual(['id']);
    expect(tool!.description).toMatch(/permanently delete/i);
    expect(tool!.description).toMatch(/no bulk/i);
  });

  it('is a write tool in the files scope group', () => {
    expect(TOOL_SCOPES.teamleader_file_delete).toEqual({ group: 'files', mode: 'write' });
  });
});
