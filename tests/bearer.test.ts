import { describe, it, expect } from 'vitest';
import {
  classifyToolCall,
  credentialLogRef,
  tokenRejection,
  toolNameOf,
  unauthorizedResponse,
} from '../src/auth/bearer.js';

const now = new Date('2026-09-23T20:00:00Z');
const future = '2026-12-22 20:00:00';
const past = '2026-09-23 19:59:00';

describe('tokenRejection', () => {
  it('accepts a valid token', () => {
    expect(tokenRejection({ expires_at: future, credential_revoked_at: null }, now)).toBeNull();
  });

  it('refuses an unknown token', () => {
    expect(tokenRejection(undefined, now)).toBe('unknown');
  });

  it('refuses an expired token', () => {
    expect(tokenRejection({ expires_at: past, credential_revoked_at: null }, now)).toBe('expired');
  });

  it('refuses a revoked token, even when it has not expired yet', () => {
    expect(tokenRejection({ expires_at: future, credential_revoked_at: '2026-09-23 19:00:00' }, now)).toBe('revoked');
  });

  it('reports revoked over expired', () => {
    expect(tokenRejection({ expires_at: past, credential_revoked_at: '2026-09-23 19:00:00' }, now)).toBe('revoked');
  });
});

describe('unauthorizedResponse', () => {
  it.each(['unknown', 'expired', 'revoked'] as const)('names the reason for %s in WWW-Authenticate', (reason) => {
    const { header, body } = unauthorizedResponse(reason);
    expect(header).toBe(`Bearer realm="Teamleader MCP", error="invalid_token", error_description="${reason}"`);
    expect(body.reason).toBe(reason);
  });

  it('never echoes a token or identifier', () => {
    const { header, body } = unauthorizedResponse('revoked');
    expect(`${header} ${JSON.stringify(body)}`).not.toMatch(/tlmcp_|[0-9a-f]{8}-[0-9a-f]{4}/);
  });
});

describe('classifyToolCall', () => {
  const sse = (payload: unknown) => `event: message\ndata: ${JSON.stringify(payload)}\n\n`;
  const toolResult = (text: string, isError = true) =>
    sse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }], isError } });

  it('marks a successful call ok', () => {
    expect(classifyToolCall(toolResult('[]', false), true)).toEqual({ status: 'ok', errorCode: null });
  });

  it('marks a tool outside the allowlist as denied', () => {
    const body = toolResult('Tool "teamleader_invoice_delete" is not in this credential\'s tool allowlist.');
    expect(classifyToolCall(body, true)).toEqual({ status: 'denied', errorCode: 'not_in_allowlist' });
  });

  it('marks a tool outside the scopes as denied', () => {
    const body = toolResult('Tool "teamleader_deal_update" requires scope "tl:crm.write" which this token does not have.');
    expect(classifyToolCall(body, true)).toEqual({ status: 'denied', errorCode: 'missing_scope' });
  });

  it('marks an unknown tool as denied', () => {
    expect(classifyToolCall(toolResult('Tool "nope" is not recognised.'), true)).toEqual({
      status: 'denied',
      errorCode: 'unknown_tool',
    });
  });

  it('marks a failing tool as error', () => {
    expect(classifyToolCall(toolResult('Teamleader API error 500'), true).status).toBe('error');
    expect(classifyToolCall('', false)).toEqual({ status: 'error', errorCode: 'http_error' });
    expect(classifyToolCall(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32602 } }), true)).toEqual({
      status: 'error',
      errorCode: 'rpc_-32602',
      errorDetail: null,
    });
  });
});

describe('toolNameOf', () => {
  it('reads the tool name of a tools/call request only', () => {
    expect(toolNameOf({ method: 'tools/call', params: { name: 'teamleader_deals_list' } })).toBe('teamleader_deals_list');
    expect(toolNameOf({ method: 'tools/list' })).toBeNull();
    expect(toolNameOf(null)).toBeNull();
  });
});

describe('credentialLogRef', () => {
  it('never contains a UUID', () => {
    const uuid = '019c1234-abcd-7def-8123-456789abcdef';
    const fingerprint = 'a1b2c3d4e5f6a7b8';
    expect(credentialLogRef('pat', 'ab12', fingerprint)).toBe('pat …ab12');
    expect(credentialLogRef('oauth', null, fingerprint)).toBe('oauth #a1b2c3d4');
    expect(credentialLogRef('pat', 'ab12', fingerprint)).not.toContain(uuid);
  });
});

describe('classifyToolResult', () => {
  it('reads the outcome straight from the handler result', async () => {
    const { classifyToolResult } = await import('../src/auth/bearer.js');
    expect(classifyToolResult({ content: [{ type: 'text', text: '{}' }] })).toEqual({ status: 'ok', errorCode: null });
    expect(
      classifyToolResult({ isError: true, content: [{ type: 'text', text: `Tool "x" is not in this credential's tool allowlist.` }] })
    ).toEqual({ status: 'denied', errorCode: 'not_in_allowlist' });
    expect(
      classifyToolResult({ isError: true, content: [{ type: 'text', text: 'Tool "x" requires scope "tl:deals.write" which this token does not have.' }] })
    ).toEqual({ status: 'denied', errorCode: 'missing_scope' });
    expect(classifyToolResult({ isError: true, content: [{ type: 'text', text: 'Teamleader said no' }] })).toEqual({
      status: 'error',
      errorCode: 'tool_error',
      errorDetail: 'Teamleader said no',
    });
  });
});
