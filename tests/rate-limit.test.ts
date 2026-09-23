import { describe, it, expect } from 'vitest';
import { FailureLimiter, authFailureKeys } from '../src/auth/rate-limit.js';

describe('FailureLimiter', () => {
  const t0 = 1_000_000;

  it('blocks a key after the limit and names the seconds left', () => {
    const limiter = new FailureLimiter(20, 60_000);
    for (let i = 0; i < 19; i++) limiter.recordFailure('ip:1.2.3.4', t0);
    expect(limiter.retryAfter('ip:1.2.3.4', t0)).toBe(0);
    limiter.recordFailure('ip:1.2.3.4', t0);
    expect(limiter.retryAfter('ip:1.2.3.4', t0 + 15_000)).toBe(45);
  });

  it('lets the key try again once the window is over', () => {
    const limiter = new FailureLimiter(2, 60_000);
    limiter.recordFailure('k', t0);
    limiter.recordFailure('k', t0);
    expect(limiter.retryAfter('k', t0 + 59_999)).toBe(1);
    expect(limiter.retryAfter('k', t0 + 60_000)).toBe(0);
    limiter.recordFailure('k', t0 + 60_000);
    expect(limiter.retryAfter('k', t0 + 60_000)).toBe(0);
  });

  it('keeps keys apart', () => {
    const limiter = new FailureLimiter(1, 60_000);
    limiter.recordFailure('ip:a', t0);
    expect(limiter.retryAfter('ip:a', t0)).toBeGreaterThan(0);
    expect(limiter.retryAfter('ip:b', t0)).toBe(0);
  });

  it('stays bounded under a spray of keys', () => {
    const limiter = new FailureLimiter(1, 60_000, 100);
    for (let i = 0; i < 1000; i++) limiter.recordFailure(`ip:${i}`, t0);
    expect((limiter as unknown as { windows: Map<string, unknown> }).windows.size).toBeLessThanOrEqual(100);
  });
});

describe('authFailureKeys', () => {
  it('keys on the IP and the last 4 characters of the token, never the token', () => {
    const keys = authFailureKeys('203.0.113.9', 'tlmcp_abcdefghijklmnopWXYZ');
    expect(keys).toEqual(['ip:203.0.113.9', 'hint:WXYZ']);
    expect(keys.join(' ')).not.toContain('tlmcp_');
  });

  it('skips the hint for a token too short to have one', () => {
    expect(authFailureKeys(undefined, 'ab')).toEqual(['ip:unknown']);
  });
});
