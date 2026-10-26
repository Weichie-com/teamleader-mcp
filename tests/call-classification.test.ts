import { describe, it, expect } from 'vitest';
import { callKind, chunkToBuffer, classifyApiCall, rpcMethodOf } from '../src/call-classification.js';

const sse = (payload: object) => `event: message\ndata: ${JSON.stringify(payload)}\n\n`;

describe('callKind', () => {
  it('counts only tools/call as a tool call', () => {
    expect(callKind('tools/call')).toBe('tool');
  });

  it.each(['initialize', 'tools/list', 'ping', 'notifications/initialized', 'notifications/cancelled'])(
    'treats %s as protocol traffic',
    (method) => {
      expect(callKind(method)).toBe('protocol');
    }
  );

  it.each(['server/discover', 'foo/bar'])('treats unknown method %s as a client probe', (method) => {
    expect(callKind(method)).toBe('probe');
  });
});

describe('classifyApiCall', () => {
  it('marks a tool call with a JSON-RPC error in a 200 SSE response as failed', () => {
    const body = sse({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'Fake failure' } });
    expect(classifyApiCall('tools/call', body, true)).toEqual({
      method: 'tools/call',
      kind: 'tool',
      success: false,
      errorCode: 'rpc_-32603',
      errorDetail: 'Fake failure',
    });
  });

  it('marks a tool call with a JSON-RPC error in a plain JSON response as failed', () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'x' } });
    expect(classifyApiCall('tools/call', body, true).success).toBe(false);
  });

  it('marks a tool result with isError as failed', () => {
    const body = sse({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: 'boom' }] } });
    expect(classifyApiCall('tools/call', body, true)).toMatchObject({ success: false, errorCode: 'tool_error' });
  });

  it('marks a successful tool call as success', () => {
    const body = sse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '[]' }] } });
    expect(classifyApiCall('tools/call', body, true)).toMatchObject({ kind: 'tool', success: true, errorCode: null });
  });

  it('marks a tool call with an HTTP error as failed', () => {
    expect(classifyApiCall('tools/call', '', false)).toMatchObject({ success: false, errorCode: 'http_error' });
  });

  it('does not count server/discover answered with method-not-found as a failure', () => {
    const body = sse({ jsonrpc: '2.0', id: 9, error: { code: -32601, message: 'Method not found' } });
    expect(classifyApiCall('server/discover', body, true)).toEqual({
      method: 'server/discover',
      kind: 'probe',
      success: true,
      errorCode: 'rpc_-32601',
      errorDetail: null,
    });
  });

  it('does not count a probe refused with HTTP 400 outside a session as a failure', () => {
    expect(classifyApiCall('server/discover', '', false)).toMatchObject({ kind: 'probe', success: true });
  });

  it('keeps protocol errors visible as failures of kind protocol', () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'bad' } });
    expect(classifyApiCall('tools/list', body, true)).toMatchObject({ kind: 'protocol', success: false });
  });
});

describe('rpcMethodOf', () => {
  it('reads the method of a single request and of a batch', () => {
    expect(rpcMethodOf({ method: 'tools/call', params: { name: 'x' } })).toBe('tools/call');
    expect(rpcMethodOf([{ id: 1 }, { method: 'ping' }])).toBe('ping');
    expect(rpcMethodOf(null)).toBeNull();
  });
});

describe('chunkToBuffer', () => {
  it('keeps the bytes of a Uint8Array chunk instead of stringifying it', () => {
    const bytes = new TextEncoder().encode('data: {"error":{}}');
    expect(chunkToBuffer(bytes).toString('utf8')).toBe('data: {"error":{}}');
  });

  it('handles strings and buffers', () => {
    expect(chunkToBuffer('abc').toString()).toBe('abc');
    expect(chunkToBuffer(Buffer.from('xyz')).toString()).toBe('xyz');
  });
});
