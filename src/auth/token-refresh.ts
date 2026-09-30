/**
 * Upstream Teamleader token refresh, safe under concurrency.
 *
 * Teamleader rotates the refresh token on every use and rejects the old one
 * with a 400. Two requests refreshing the same token at once therefore used to
 * end with one winner and one loser, and the loser marked a perfectly healthy
 * user token as invalid. This module makes sure that cannot happen:
 *
 * 1. Single flight per subject inside this process: concurrent callers share
 *    one in-flight refresh and all get its result.
 * 2. A DB-level lock per subject (MySQL GET_LOCK) around read, refresh and
 *    write, so a second instance cannot rotate the same token in parallel.
 *    After the lock is taken the stored tokens are read again: if another
 *    holder rotated them while we waited, their access token is reused.
 * 3. On a 400/401 the stored tokens are read once more. Only when the stored
 *    refresh token is still the one that failed is the user marked invalid
 *    (compare-and-swap in the UPDATE itself).
 *
 * Stored values are Laravel-encrypted ciphertexts. They are compared as-is:
 * every write uses a fresh IV, so an unchanged ciphertext means "not rewritten".
 */

/**
 * Whose Teamleader tokens a session is using. A tenant subject is the company
 * token stored when the account connected (id = internal tenants.id, never the
 * mcp_uuid); a user subject is one person's own token.
 */
export type TokenSubject =
  | { kind: 'tenant'; id: string }
  | { kind: 'user'; id: number; email: string | null };

export interface StoredTokens {
  /** Encrypted access token, or null when none is stored. */
  access: string | null;
  /** Encrypted refresh token, or null when none is stored. */
  refresh: string | null;
}

export interface TokenStore {
  /** Current stored tokens for the subject; undefined when the row does not exist. */
  read(subject: TokenSubject): Promise<StoredTokens | undefined>;
  /**
   * Write new tokens only if the stored refresh token is still `expectedRefresh`.
   * Returns false when another writer got there first.
   */
  save(
    subject: TokenSubject,
    encryptedAccess: string,
    encryptedRefresh: string,
    expiresAt: string,
    expectedRefresh: string
  ): Promise<boolean>;
  /** Mark a user token invalid only if the stored refresh token is still `failedRefresh`. */
  markUserInvalid(userId: number, failedRefresh: string): Promise<boolean>;
  /** Run `fn` while holding a cross-instance lock for `key`. */
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export interface TokenRefresherOptions {
  store: TokenStore;
  clientId: string;
  clientSecret: string;
  decrypt: (payload: string) => string;
  encrypt: (value: string) => string;
  log: (message: string) => void;
  /** Hash used to name a tenant in logs without printing its id. */
  tenantRef: (tenantId: string) => string;
  fetchImpl?: typeof fetch;
  tokenUrl?: string;
  now?: () => number;
}

export interface RefreshResult {
  accessToken: string;
  /** False when the token came from another refresh (in-flight, other instance, or a lost race). */
  refreshedHere: boolean;
}

export const TEAMLEADER_TOKEN_URL = 'https://focus.teamleader.eu/oauth2/access_token';

export function subjectKey(subject: TokenSubject): string {
  return `${subject.kind}:${subject.id}`;
}

function sqlDate(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

export class TokenRefresher {
  private readonly inFlight = new Map<string, Promise<RefreshResult>>();
  private readonly fetchImpl: typeof fetch;
  private readonly tokenUrl: string;
  private readonly now: () => number;

  constructor(private readonly opts: TokenRefresherOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((...args) => fetch(...args));
    this.tokenUrl = opts.tokenUrl ?? TEAMLEADER_TOKEN_URL;
    this.now = opts.now ?? Date.now;
  }

  /** Refresh the subject's access token, sharing any refresh already running. */
  refresh(subject: TokenSubject): Promise<RefreshResult> {
    const key = subjectKey(subject);
    const running = this.inFlight.get(key);
    if (running) return running.then((r) => ({ ...r, refreshedHere: false }));

    const promise = this.refreshLocked(subject, key).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  private describe(subject: TokenSubject): string {
    return subject.kind === 'user'
      ? `user ${subject.email ?? subject.id}`
      : `tenant #${this.opts.tenantRef(subject.id)}`;
  }

  private async refreshLocked(subject: TokenSubject, key: string): Promise<RefreshResult> {
    const { store } = this.opts;
    const seen = await store.read(subject);

    return store.withLock(key, async () => {
      const stored = await store.read(subject);
      if (!stored) {
        throw new Error(`No token row found for ${this.describe(subject)}`);
      }
      if (!stored.refresh) {
        throw new Error(`No refresh token available for ${this.describe(subject)}`);
      }
      // Another instance rotated the tokens while we waited for the lock.
      if (seen?.refresh && stored.refresh !== seen.refresh && stored.access) {
        this.opts.log(`Token for ${this.describe(subject)} was refreshed elsewhere; reusing it`);
        return { accessToken: this.opts.decrypt(stored.access), refreshedHere: false };
      }
      return this.callTeamleader(subject, stored.refresh);
    });
  }

  private async callTeamleader(subject: TokenSubject, encryptedRefresh: string): Promise<RefreshResult> {
    const { store, decrypt, encrypt, log } = this.opts;

    const response = await this.fetchImpl(this.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.opts.clientId,
        client_secret: this.opts.clientSecret,
        refresh_token: decrypt(encryptedRefresh),
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      const rejected = response.status === 400 || response.status === 401;

      if (rejected) {
        // A newer grant may have been stored meanwhile (a re-auth, or a refresh
        // that bypassed the lock). If so, that one wins and nothing is invalid.
        const now = await store.read(subject);
        if (now?.refresh && now.refresh !== encryptedRefresh && now.access) {
          log(`Refresh for ${this.describe(subject)} lost a race; using the token stored meanwhile`);
          return { accessToken: decrypt(now.access), refreshedHere: false };
        }

        if (subject.kind === 'user') {
          // Teamleader will not renew this person's access: they left, or an
          // admin revoked it. Mark it so the dashboard can say so and so we
          // stop retrying a token that is never coming back.
          await store.markUserInvalid(subject.id, encryptedRefresh);
        } else {
          log(
            `[tenant-token-dead] Teamleader rejected the refresh token of ${this.describe(subject)} ` +
              `(${response.status}); the company account must reconnect`
          );
        }
      }
      throw new Error(`Token refresh failed (${response.status}): ${body}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token: string;
      expires_in: number;
    };
    const expiresAt = sqlDate(this.now() + data.expires_in * 1000);

    const saved = await store.save(
      subject,
      encrypt(data.access_token),
      encrypt(data.refresh_token),
      expiresAt,
      encryptedRefresh
    );
    if (saved) {
      log(`Token refreshed for ${this.describe(subject)}`);
    } else {
      // A re-auth stored a new grant while we were refreshing. Keep theirs;
      // the access token we just got is still valid for this call.
      log(`Token refreshed for ${this.describe(subject)}, but a newer grant was stored meanwhile; kept that one`);
    }
    return { accessToken: data.access_token, refreshedHere: true };
  }
}
