import { describe, it, expect, vi } from 'vitest';
import { TeamleaderClient, TeamleaderApiError } from '../src/client/teamleader.js';
import { callLimitMessage } from '../src/plan-limits.js';

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(JSON.stringify(body)),
    json: () => Promise.resolve(body),
    headers: new Map(Object.entries(headers)),
  };
}

describe('plan call cap message', () => {
  it('names the limit, the plan and the upgrade url', () => {
    expect(callLimitMessage('starter', 1000, 'https://x.test/billing/upgrade')).toMatch(
      /^Monthly limit of 1,000 actions reached for plan Starter, upgrade at https:\/\/x\.test\/billing\/upgrade\./
    );
  });
});

describe('Teamleader 429 handling', () => {
  it('backs off and retries until Teamleader accepts', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(429, { errors: [{ title: 'Too Many Requests' }] }, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(reply(200, { data: { id: 'ok' } }));
    const client = new TeamleaderClient({ accessToken: 't', fetch: fetchMock as unknown as typeof fetch });

    const pending = client.request('contacts.info', { id: '1' });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toEqual({ data: { id: 'ok' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('gives up after the retries with a clear 429 error', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(reply(429, {}, {}));
    const client = new TeamleaderClient({ accessToken: 't', fetch: fetchMock as unknown as typeof fetch });

    const pending = client.request('contacts.list');
    const assertion = expect(pending).rejects.toMatchObject({ status: 429, message: expect.stringContaining('rate limit') });
    await vi.advanceTimersByTimeAsync(10000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await expect(pending).rejects.toBeInstanceOf(TeamleaderApiError);
    vi.useRealTimers();
  });
});
