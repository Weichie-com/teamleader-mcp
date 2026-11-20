import { describe, it, expect, beforeEach } from 'vitest';
import { createServer, TOOLS } from '../src/server.js';
import type { TeamleaderClient } from '../src/client/teamleader.js';
import { resetPaginationCache } from '../src/tools/list-output.js';

// Every property a tool advertises in its JSON input schema must be accepted by
// the strict Zod schema behind it. Prod 2026-11-18: company_create advertised
// payment_term, the Zod schema rejected it as an unrecognized key.

type Node = {
  type?: string;
  enum?: unknown[];
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  anyOf?: Node[];
  oneOf?: Node[];
  description?: string;
};

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function sample(name: string, node: Node): unknown {
  if (node.enum?.length) return node.enum[0];
  const variant = node.anyOf?.[0] ?? node.oneOf?.[0];
  if (variant && !node.type) return sample(name, variant);
  switch (node.type) {
    case 'number':
    case 'integer':
      return 1;
    case 'boolean':
      return true;
    case 'array':
      return node.items ? [sample(name, node.items)] : [];
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const key of node.required ?? []) {
        if (node.properties?.[key]) out[key] = sample(key, node.properties[key]);
      }
      return out;
    }
    default: {
      const desc = node.description ?? '';
      if (/(^|_)ids?$/.test(name) || /uuid/i.test(desc)) return UUID;
      if (/_at$|datetime/i.test(name) || /ISO 8601/i.test(desc)) return '2026-11-20T10:00:00+01:00';
      if (/date|_on$|_from$|_until$|_to$/.test(name) || /YYYY-MM-DD/.test(desc)) return '2026-11-20';
      if (/email/.test(name)) return 'test@example.com';
      if (/url|website/.test(name)) return 'https://example.com';
      return 'test';
    }
  }
}

function fakeClient(): TeamleaderClient {
  const handle = async () => ({ data: [], meta: { matches: 0 } });
  return { request: handle, create: handle, download: handle } as unknown as TeamleaderClient;
}

const callTool = (name: string, args: Record<string, unknown>) =>
  (createServer(fakeClient()) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
    ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, { requestId: 1 });

async function messageOf(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    const res = await callTool(name, args);
    return res?.isError ? JSON.stringify(res.content) : '';
  } catch (error) {
    return (error as Error).message;
  }
}

beforeEach(() => resetPaginationCache());

describe('JSON input schema vs Zod schema', () => {
  it('every advertised property is accepted by the tool', async () => {
    const drift: string[] = [];
    for (const tool of TOOLS as Array<{ name: string; inputSchema: Node }>) {
      const schema = tool.inputSchema;
      const props = schema.properties ?? {};
      const base: Record<string, unknown> = {};
      for (const key of schema.required ?? []) {
        if (props[key]) base[key] = sample(key, props[key]);
      }
      for (const [key, node] of Object.entries(props)) {
        const message = await messageOf(tool.name, { ...base, [key]: sample(key, node) });
        if (/unrecogni[sz]ed key/i.test(message) && message.includes(`'${key}'`)) {
          drift.push(`${tool.name}.${key}`);
        }
      }
    }
    expect(drift).toEqual([]);
  }, 60_000);
});
