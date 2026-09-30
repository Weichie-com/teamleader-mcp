/**
 * MySQL-backed TokenStore for the Laravel-owned `users` and `tenants` tables.
 *
 * Tenants are always looked up by their internal id (tenants.id). The mcp_uuid
 * belongs to the legacy URL route and is not what a TokenSubject carries.
 */
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { subjectKey, type StoredTokens, type TokenStore, type TokenSubject } from './token-refresh.js';

type Queryable = Pick<Pool, 'execute' | 'getConnection'>;

const LOCK_TIMEOUT_SECONDS = 15;

function sqlNow(): string {
  return new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

export function refreshLockName(subject: TokenSubject | string): string {
  const key = typeof subject === 'string' ? subject : subjectKey(subject);
  // MySQL lock names are capped at 64 characters; a tenant key is 43.
  return `tlmcp_refresh:${key}`.slice(0, 64);
}

export function createMysqlTokenStore(pool: Queryable): TokenStore {
  return {
    async read(subject: TokenSubject): Promise<StoredTokens | undefined> {
      if (subject.kind === 'user') {
        const [rows] = await pool.execute<RowDataPacket[]>(
          'SELECT tl_access_token AS access, tl_refresh_token AS refresh FROM users WHERE id = ? LIMIT 1',
          [subject.id]
        );
        return rows[0] as StoredTokens | undefined;
      }
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT access_token AS access, refresh_token AS refresh FROM tenants WHERE id = ? LIMIT 1',
        [subject.id]
      );
      return rows[0] as StoredTokens | undefined;
    },

    async save(subject, encryptedAccess, encryptedRefresh, expiresAt, expectedRefresh): Promise<boolean> {
      const now = sqlNow();
      // Compare-and-swap on the refresh token: a newer grant stored meanwhile
      // (re-auth, another instance) is never overwritten by an older rotation.
      const [result] =
        subject.kind === 'user'
          ? await pool.execute<ResultSetHeader>(
              `UPDATE users
                  SET tl_access_token = ?, tl_refresh_token = ?, tl_token_expires_at = ?,
                      tl_token_invalid_at = NULL, updated_at = ?
                WHERE id = ? AND tl_refresh_token = ?`,
              [encryptedAccess, encryptedRefresh, expiresAt, now, subject.id, expectedRefresh]
            )
          : await pool.execute<ResultSetHeader>(
              `UPDATE tenants
                  SET access_token = ?, refresh_token = ?, token_expires_at = ?, updated_at = ?
                WHERE id = ? AND refresh_token = ?`,
              [encryptedAccess, encryptedRefresh, expiresAt, now, subject.id, expectedRefresh]
            );
      return result.affectedRows > 0;
    },

    async markUserInvalid(userId, failedRefresh): Promise<boolean> {
      const now = sqlNow();
      const [result] = await pool.execute<ResultSetHeader>(
        'UPDATE users SET tl_token_invalid_at = ?, updated_at = ? WHERE id = ? AND tl_refresh_token = ?',
        [now, now, userId, failedRefresh]
      );
      return result.affectedRows > 0;
    },

    async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
      // GET_LOCK is tied to the connection, so hold one for the whole refresh.
      const conn: PoolConnection = await pool.getConnection();
      const name = refreshLockName(key);
      try {
        const [rows] = await conn.query<RowDataPacket[]>('SELECT GET_LOCK(?, ?) AS got', [name, LOCK_TIMEOUT_SECONDS]);
        if (Number(rows[0]?.got) !== 1) {
          throw new Error('Timed out waiting for the token refresh lock');
        }
        try {
          return await fn();
        } finally {
          await conn.query('SELECT RELEASE_LOCK(?)', [name]);
        }
      } finally {
        conn.release();
      }
    },
  };
}
