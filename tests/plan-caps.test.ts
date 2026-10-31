import { describe, it, expect, vi } from 'vitest';
import { TeamleaderClient, TeamleaderApiError } from '../src/client/teamleader.js';
import { blockedCallParams, callLimitMessage, trialExpiredMessage } from '../src/plan-limits.js';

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
      /^Monthly limit of 1,000 actions reached for plan Starter\. The user or a company admin can upgrade the plan at https:\/\/x\.test\/billing\/upgrade\./
    );
  });

  it('says a later retry works after an upgrade and never tells Claude to stop', () => {
    for (const text of [callLimitMessage('trial', 25, 'https://x.test/u'), trialExpiredMessage('https://x.test/u')]) {
      expect(text).toContain('After an upgrade the next tool call works immediately');
      expect(text).toContain('Retrying right now without an upgrade will not help');
      expect(text).toContain('https://x.test/u');
      expect(text).not.toMatch(/stop making|further tool calls/i);
    }
  });
});

describe('blocked call record', () => {
  it('maps a blocked call to the insert parameters in column order', () => {
    const params = blockedCallParams(
      {
        tenantId: 'tenant-1',
        credentialId: 'cred-1',
        userId: 60,
        toolName: 'teamleader_contacts_list',
        plan: 'trial',
        reason: 'plan_limit',
        callLimit: 25,
        callsUsed: 25,
      },
      new Date('2026-10-30T09:08:00.123Z')
    );
    expect(params).toEqual([
      'tenant-1', 'cred-1', 60, 'teamleader_contacts_list', 'trial', 'plan_limit', 25, 25, '2026-10-30 09:08:00',
    ]);
  });

  it('keeps unknown credential, user and tool as null', () => {
    const params = blockedCallParams({
      tenantId: 't', credentialId: null, userId: null, toolName: null,
      plan: 'trial', reason: 'trial_expired', callLimit: 25, callsUsed: 3,
    });
    expect(params.slice(1, 4)).toEqual([null, null, null]);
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
