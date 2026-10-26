import { describe, it, expect } from 'vitest';
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from '../src/server.js';
import { TeamleaderApiError, type TeamleaderClient } from '../src/client/teamleader.js';

/**
 * Teamleader has no API that reports what a user may do, so a 403 at call time
 * is the only place a permission is ever observed. These tests pin how that
 * refusal reaches the assistant: as a rights problem naming the person, not as
 * a generic API failure it might retry.
 */

function clientThatFails(error: unknown): TeamleaderClient {
  return {
    request: async () => {
      throw error;
    },
    create: async () => {
      throw error;
    },
    setAccessToken: () => {},
    getAccessToken: () => 'token',
  } as unknown as TeamleaderClient;
}

/** Call a tool through a server the way the transport would. */
async function callTool(
  client: TeamleaderClient,
  context: Parameters<typeof createServer>[2],
  toolName = 'teamleader_invoices_list',
) {
  const server = createServer(client, undefined, context);
  // The request handler registered for tools/call is what we want to exercise.
  const handler = (server as unknown as {
    _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>>;
  })._requestHandlers.get('tools/call');

  if (!handler) throw new Error('tools/call handler not registered');

  return handler(
    { method: 'tools/call', params: { name: toolName, arguments: {} } },
    {} as unknown,
  );
}

describe('a Teamleader 403', () => {
  const forbidden = new TeamleaderApiError('Insufficient permissions', 403, []);

  it('names the person whose rights fell short', async () => {
    await expect(
      callTool(clientThatFails(forbidden), {
        scopes: ['tl:billing.read'],
        actor: { email: 'lotte@weichie.com' },
      }),
    ).rejects.toThrow(/lotte@weichie\.com/);
  });

  it('tells the assistant not to retry, and who can fix it', async () => {
    await expect(
      callTool(clientThatFails(forbidden), {
        scopes: ['tl:billing.read'],
        actor: { email: 'lotte@weichie.com' },
      }),
    ).rejects.toThrow(/administrator can grant it.*no point in retrying/s);
  });

  it('still reads sensibly when the call runs as the company', async () => {
    await expect(
      callTool(clientThatFails(forbidden), { scopes: ['tl:billing.read'], actor: null }),
    ).rejects.toThrow(/Teamleader refused this request\./);
  });

  it('surfaces as an MCP error, not a raw API error', async () => {
    const err = await callTool(clientThatFails(forbidden), {
      scopes: ['tl:billing.read'],
      actor: { email: 'lotte@weichie.com' },
    }).catch((e) => e);

    expect(err).toBeInstanceOf(McpError);
    expect((err as McpError).code).toBe(ErrorCode.InvalidRequest);
  });

  it('leaves other API failures alone', async () => {
    // A 500 is not a rights problem and must not be dressed up as one.
    const server = clientThatFails(new TeamleaderApiError('Server error', 500, []));

    await expect(
      callTool(server, { scopes: ['tl:billing.read'], actor: { email: 'lotte@weichie.com' } }),
    ).resolves.toEqual({ content: [{ type: 'text', text: 'Teamleader 500: Server error' }], isError: true });
  });

  it('is audited as tl_403 with the refusal as detail', async () => {
    const outcomes: Array<{ errorCode: string | null; errorDetail?: string | null }> = [];
    await callTool(clientThatFails(forbidden), {
      scopes: ['tl:billing.read'],
      actor: null,
      onToolOutcome: (o) => outcomes.push(o),
    }).catch(() => undefined);

    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].errorCode).toBe('tl_403');
    expect(outcomes[0].errorDetail).toMatch(/^MCP error -32600: Teamleader 403: Teamleader refused this request\. Insufficient permissions\./);
  });
});
