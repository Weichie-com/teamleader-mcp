import { classifyToolCall } from './auth/bearer.js';

/**
 * How a logged JSON-RPC request counts on the dashboard:
 * - tool: a tools/call, the only kind that counts towards the error rate
 * - protocol: a method of the MCP spec (initialize, tools/list, ...)
 * - probe: a method we do not implement, such as server/discover, which
 *   clients send to feature-detect; the method-not-found answer is expected
 */
export type CallKind = 'tool' | 'protocol' | 'probe';

export interface CallClassification {
  method: string;
  kind: CallKind;
  success: boolean;
  errorCode: string | null;
  errorDetail: string | null;
}

// Requests and notifications defined by the MCP specification.
const MCP_METHODS = new Set([
  'initialize',
  'ping',
  'tools/list',
  'tools/call',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'resources/subscribe',
  'resources/unsubscribe',
  'prompts/list',
  'prompts/get',
  'logging/setLevel',
  'completion/complete',
  'roots/list',
  'sampling/createMessage',
  'elicitation/create',
]);

export function callKind(method: string): CallKind {
  if (method === 'tools/call') return 'tool';
  if (MCP_METHODS.has(method) || method.startsWith('notifications/')) return 'protocol';
  return 'probe';
}

/**
 * Classify one logged request from its JSON-RPC method and the response body
 * (JSON or SSE). A JSON-RPC error object marks a tool call as failed even when
 * the HTTP status is 200.
 */
export function classifyApiCall(method: string, body: string, httpOk: boolean): CallClassification {
  const kind = callKind(method);
  const outcome = classifyToolCall(body, httpOk);
  const success = kind === 'probe' || outcome.status === 'ok';
  return { method: method.slice(0, 191), kind, success, errorCode: outcome.errorCode, errorDetail: success ? null : outcome.errorDetail ?? null };
}

/** The bare JSON-RPC method of a request body; the first one of a batch. */
export function rpcMethodOf(body: unknown): string | null {
  const items = Array.isArray(body) ? body : [body];
  for (const item of items) {
    const m = (item as { method?: unknown } | null)?.method;
    if (typeof m === 'string') return m;
  }
  return null;
}

/** Response chunks as written by Express or by Hono (Uint8Array). */
export function chunkToBuffer(chunk: unknown, encoding?: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  return Buffer.from(String(chunk), typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
}
