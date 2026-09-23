import { describe, it, expect, vi } from 'vitest';
import { fingerprint, log, redactSecrets } from '../src/log-redaction.js';

const sessionId = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const pat = 'tlmcp_Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6J7k8L9z0X1c2V3b4';

describe('redactSecrets', () => {
  it('replaces a session id with a stable fingerprint', () => {
    const line = redactSecrets(`Session closed: oauth:${sessionId}`);
    expect(line).not.toContain(sessionId);
    expect(line).toContain(`#${fingerprint(sessionId)}`);
    expect(redactSecrets(sessionId.toUpperCase())).toBe(`#${fingerprint(sessionId)}`);
  });

  it('drops personal access tokens, bearer headers and JWTs', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl';
    const line = redactSecrets(`Authorization: Bearer ${pat} and ${jwt} and ${pat}`);
    expect(line).not.toContain(pat.slice(6));
    expect(line).not.toContain(jwt);
    expect(line).toContain('Bearer <redacted>');
  });

  it('drops token values in JSON and query strings', () => {
    const line = redactSecrets(
      'Token refresh failed (400): {"access_token":"abc123secret","refresh_token":"def456"} ?code=xyz789&state=1'
    );
    expect(line).not.toMatch(/abc123secret|def456|xyz789/);
    expect(line).toContain('state=1');
  });

  it('leaves ordinary lines alone', () => {
    const line = '[DEBUG] POST /mcp - Accept: application/json | Session: set';
    expect(redactSecrets(line)).toBe(line);
  });
});

describe('log', () => {
  it('writes every line through the redaction', () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      log(`[DEBUG] POST /mcp - Session: ${sessionId} | Authorization: Bearer ${pat}`);
      const written = String(write.mock.calls[0][0]);
      expect(written).not.toContain(sessionId);
      expect(written).not.toContain(pat);
      expect(written).not.toContain('tlmcp_Q1');
    } finally {
      write.mockRestore();
    }
  });
});
