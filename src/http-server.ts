/**
 * Teamleader Focus MCP HTTP Server
 *
 * A hosted, multi-tenant MCP server that serves Claude Desktop clients via
 * the Streamable HTTP transport. Each tenant is identified by their UUID in
 * the URL path and authenticated against the MySQL database maintained by
 * the Laravel application.
 *
 * Endpoint: POST|GET|DELETE /mcp/:tenantId
 */

import crypto, { createHash, randomUUID } from 'crypto';
import express, { Request, Response } from 'express';
import mysql, { Pool, RowDataPacket } from 'mysql2/promise';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer, type ToolOutcome } from './server.js';
import { log, logToFile } from './log-redaction.js';
import {
  PLAN_LIMITS,
  blockedCallParams,
  callLimitMessage,
  pauseReason,
  pausedMessage,
  type PauseReason,
  type BlockedCall,
} from './plan-limits.js';
import { createMysqlFileLinkIssuer } from './file-links.js';
import { FailureLimiter, authFailureKeys } from './auth/rate-limit.js';
import { TeamleaderClient } from './client/teamleader.js';
import {
  classifyToolCall,
  credentialLogRef,
  tokenRejection,
  toolNameOf,
  unauthorizedResponse,
  type TokenRejection,
} from './auth/bearer.js';
import { TokenRefresher, type TokenSubject } from './auth/token-refresh.js';
import { createMysqlTokenStore } from './auth/token-store.js';
import { createMysqlMeetingReportStore } from './tools/meeting-reports.js';
import { createDisabledUuidRoute, isUuidRouteDisabled, DisabledUuidRoute } from './uuid-route-disabled.js';
import { createCorsMiddleware, parseAllowedOrigins } from './cors.js';
import { readerPool, type SqlAddon, type SqlAuditEntry } from './sql/sql-tool.js';
import { classifyApiCall, chunkToBuffer, rpcMethodOf, type CallClassification } from './call-classification.js';

// =============================================================================
// Configuration
// =============================================================================

const APP_KEY = process.env.APP_KEY ?? '';

// Public base URL of the Laravel app. Every user-facing link the MCP server
// hands back (billing, migration) is derived from this one value so a wrong
// or missing env can never point customers at a domain that does not exist.
const APP_BASE_URL = (process.env.APP_URL ?? 'https://teamleadermcp.weichie.app').replace(/\/$/, '');
const MIGRATE_URL = process.env.MCP_MIGRATE_URL ?? `${APP_BASE_URL}/migrate`;

// Legacy /mcp/{uuid} endpoint kill switch. On (the default) = every request on
// that path gets a reconnect message and never reaches the database or
// Teamleader. Set UUID_ROUTE_DISABLED=false to bring the old route back.
const UUID_ROUTE_DISABLED = isUuidRouteDisabled();

// Brute-force brake on POST /mcp: failed bearer authentications per client IP
// and per token hint within one minute.
const AUTH_FAILURE_LIMIT = parseInt(process.env.AUTH_FAILURE_LIMIT_PER_MINUTE || '20', 10);
const authFailures = new FailureLimiter(AUTH_FAILURE_LIMIT, 60_000);
// Client -> Traefik -> nginx -> Node: two proxies whose X-Forwarded-For
// entries are trusted, so req.ip is the client and cannot be spoofed.
const TRUST_PROXY_HOPS = parseInt(process.env.TRUST_PROXY_HOPS || '2', 10);

// Whose Teamleader token an OAuth connection calls with. Mirrors
// config/mcp_oauth.php: capture | prefer | require. See docs/OAUTH-STAGING.md.
const USER_TOKEN_PHASE = (process.env.USER_TOKEN_PHASE ?? 'prefer') as
  | 'capture'
  | 'prefer'
  | 'require';

// Dates used only to phrase the legacy-endpoint deprecation messages. Unset =
// the messages omit the date; the active phase comes from UUID_DEPRECATION_PHASE.
// Defaults mirror config/mcp_oauth.php in the Laravel app, which is the source
// of truth for what customers are told. Both read the same env vars, so moving
// the planning moves every message at once — the /migrate page, the dashboard
// banner and the tool errors.
const DEPRECATION_DATES = {
  readonly: process.env.UUID_READONLY_DATE || '2026-09-30',
  shutdown: process.env.UUID_SHUTDOWN_DATE || '2026-10-31',
};
const DB_HOST = process.env.DB_HOST ?? '127.0.0.1';
const DB_PORT = parseInt(process.env.DB_PORT ?? '3306', 10);
const DB_DATABASE = process.env.DB_DATABASE ?? 'teamleader_mcp';
const DB_USERNAME = process.env.DB_USERNAME ?? 'root';
const DB_PASSWORD = process.env.DB_PASSWORD ?? '';
const MCP_PORT = parseInt(process.env.MCP_PORT ?? '3001', 10);
const TEAMLEADER_CLIENT_ID = process.env.TEAMLEADER_CLIENT_ID ?? '';
const TEAMLEADER_CLIENT_SECRET = process.env.TEAMLEADER_CLIENT_SECRET ?? '';

const SESSION_IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000; // 4 hours
const SSE_KEEPALIVE_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes




// =============================================================================
// Types
// =============================================================================

interface TenantRow extends RowDataPacket {
  id: string;
  mcp_uuid: string;
  company_name: string;
  company_id: string;
  user_id: number | null;
  user_email: string | null;
  tl_access_token: string | null;
  tl_refresh_token: string | null;
  tl_token_expires_at: string | null;
  tl_token_invalid_at: string | null;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | null;
  is_active: number;
  plan: string;
  calls_this_month: number;
  trial_ends_at: string | null;
  suspended_at: string | null;
  billing_exempt: number;
  subscription_status: string | null;
}

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  server: Server;
  client: TeamleaderClient;
  mcpUuid: string;
  internalId: string;
  lastActivity: number;
  tokenExpiresAt: number | null;
  /** Whose token this session calls with. Absent on legacy sessions = tenant. */
  subject?: TokenSubject;
  /** JSON-RPC ids of tools/calls whose audit row the tool handler already wrote. */
  auditedRequests?: Set<string | number>;
}

interface OAuthTokenRow extends RowDataPacket {
  id: string;
  credential_id: string;
  scopes: string;
  expires_at: string;
  tenant_id: string;
  tool_allowlist: string | null;
  credential_revoked_at: string | null;
  credential_kind: string | null;
  token_hint: string | null;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | null;
  plan: string;
  calls_this_month: number;
  is_active: number;
  trial_ends_at: string | null;
  suspended_at: string | null;
  billing_exempt: number;
  subscription_status: string | null;
  internal_id: string;
}

// =============================================================================
// Laravel Token Encryption / Decryption
// =============================================================================

/**
 * Decrypt a value encrypted with Laravel's encrypt() function.
 *
 * Laravel uses AES-256-CBC. The encrypted payload is a base64-encoded JSON
 * object with `iv`, `value`, `mac`, and `tag` fields. The inner value is
 * PHP-serialized after decryption.
 */
function laravelDecrypt(payload: string, appKey: string): string {
  const json = JSON.parse(Buffer.from(payload, 'base64').toString());
  const key = Buffer.from(appKey.replace('base64:', ''), 'base64');
  const iv = Buffer.from(json.iv, 'base64');
  const value = Buffer.from(json.value, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let decrypted = decipher.update(value);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  // Laravel serializes the value with PHP serialize, remove the wrapper
  const str = decrypted.toString();
  // PHP serialized string format: s:LENGTH:"VALUE";
  const match = str.match(/^s:\d+:"(.*)";$/s);
  return match ? match[1] : str;
}

/**
 * Encrypt a value in Laravel's encrypt() format so the Laravel app can
 * decrypt it transparently.
 */
function laravelEncrypt(value: string, appKey: string): string {
  const key = Buffer.from(appKey.replace('base64:', ''), 'base64');
  const iv = crypto.randomBytes(16);
  // PHP serialize format for a string
  const serialized = `s:${Buffer.byteLength(value, 'utf8')}:"${value}";`;
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(serialized, 'utf8');
  encrypted = Buffer.concat([encrypted, cipher.final()]);

  const mac = crypto
    .createHmac('sha256', key)
    .update(Buffer.from(iv.toString('base64')).toString() + encrypted.toString('base64'))
    .digest()
    .toString('hex');

  const payload = {
    iv: iv.toString('base64'),
    value: encrypted.toString('base64'),
    mac,
    tag: '',
  };

  return Buffer.from(JSON.stringify(payload)).toString('base64');
}

// =============================================================================
// Database helpers
// =============================================================================

let pool: Pool;

function createPool(): Pool {
  return mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    database: DB_DATABASE,
    user: DB_USERNAME,
    password: DB_PASSWORD,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });
}

async function getTenant(mcpUuid: string): Promise<TenantRow | undefined> {
  const [rows] = await pool.execute<TenantRow[]>(
    'SELECT id, mcp_uuid, company_name, company_id, access_token, refresh_token, token_expires_at, is_active, plan, calls_this_month, trial_ends_at, suspended_at, billing_exempt, subscription_status FROM tenants WHERE mcp_uuid = ?',
    [mcpUuid]
  );
  return rows[0];
}

async function logApiCall(
  tenantId: string,
  tool: string,
  responseTimeMs: number,
  call: CallClassification,
  // Who to name in the log line. The bearer endpoint passes a credential
  // reference so no tenant UUID ends up in the logs.
  logSubject: string = `tenant ${tenantId}`
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  await pool.execute(
    'INSERT INTO api_calls (tenant_id, tool, method, kind, response_time_ms, success, error_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [tenantId, tool, call.method, call.kind, responseTimeMs, call.success ? 1 : 0, call.errorCode, now, now]
  );
  const outcome = call.success ? 'ok' : `fail ${call.errorCode ?? ''}`.trim();
  const detail = !call.success && call.errorDetail ? `: ${call.errorDetail}` : '';
  const line = `API call logged: ${tool} [${call.kind}] (${responseTimeMs}ms, ${outcome})${detail} for ${logSubject}`;
  log(line);
  // Failures also go to storage/logs, which survives in the app's own log
  // directory next to laravel.log instead of only in the container output.
  if (!call.success) logToFile(line);
}

/**
 * One mcp_audit_log row per tools/call on the bearer endpoint, including
 * calls refused by scope or allowlist ("denied").
 */
async function writeAuditLog(entry: {
  tenantId: string;
  credentialId: string;
  toolName: string;
  status: string;
  responseMs: number;
  errorCode: string | null;
  errorDetail?: string | null;
  endpointKind: string;
}): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  await pool.execute(
    'INSERT INTO mcp_audit_log (tenant_id, credential_id, tool_name, status, response_ms, error_code, error_detail, endpoint_kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [entry.tenantId, entry.credentialId, entry.toolName, entry.status, entry.responseMs, entry.errorCode, entry.status === 'ok' ? null : entry.errorDetail ?? null, entry.endpointKind, now]
  );
}

/**
 * SQL add-on for a tenant, or undefined when it is off, not active yet, or
 * the columns do not exist (an app that has not run the migration). The
 * read-only connection string is stored Laravel-encrypted on the tenant.
 */
async function loadSqlAddon(
  tenantId: string,
  userId: number | null,
  credentialId: string | null,
  accessUserId: number | null,
): Promise<SqlAddon | undefined> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT sql_addon_enabled, sql_addon_status, sql_addon_reader_dsn FROM tenants WHERE id = ?',
      [tenantId]
    );
    const row = rows[0];
    if (!row || !row.sql_addon_enabled || row.sql_addon_status !== 'active' || !row.sql_addon_reader_dsn) return undefined;
    const dsn = laravelDecrypt(row.sql_addon_reader_dsn as string, APP_KEY);
    return {
      tenantId,
      userId,
      credentialId,
      db: readerPool(dsn),
      onAudit: writeSqlQueryLog,
      // One indexed lookup per SQL call: switching the add-on off or out of
      // "active" in the admin stops open sessions too.
      isActive: async () => {
        const [r] = await pool.execute<RowDataPacket[]>(
          'SELECT sql_addon_enabled, sql_addon_status FROM tenants WHERE id = ?',
          [tenantId]
        );
        return !!r[0]?.sql_addon_enabled && r[0]?.sql_addon_status === 'active';
      },
      // The mirror ignores per-user Teamleader rights, so only tenant admins
      // and colleagues with sql_access may query it. Read fresh on every call.
      hasAccess: () => userHasSqlAccess(accessUserId, tenantId),
    };
  } catch (err) {
    log(`SQL add-on lookup failed for tenant ${tenantId}: ${err}`);
    return undefined;
  }
}

/**
 * Same rule as User::hasSqlAccess in the Laravel app: the credential's own
 * user, still in this tenant, and either a tenant admin or flagged. No user
 * (legacy UUID endpoint, tenant-level credential) or any lookup error = no.
 */
async function userHasSqlAccess(userId: number | null, tenantId: string): Promise<boolean> {
  if (userId === null) return false;
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT tenant_id, tenant_role, sql_access FROM users WHERE id = ?',
      [userId]
    );
    const u = rows[0];
    if (!u || u.tenant_id !== tenantId) return false;
    return u.tenant_role === 'admin' || !!u.sql_access;
  } catch (err) {
    log(`SQL access lookup failed for user ${userId}: ${err}`);
    return false;
  }
}

/** One sql_query_log row per teamleader_sql call. The SQL itself is stored as a hash only. Never throws. */
function writeSqlQueryLog(entry: SqlAuditEntry): void {
  const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  pool
    .execute(
      'INSERT INTO sql_query_log (tenant_id, user_id, credential_id, query_hash, row_count, duration_ms, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [entry.tenantId, entry.userId, entry.credentialId, entry.queryHash, entry.rows, entry.ms, entry.status, entry.error, now]
    )
    .catch((err) => log(`Failed to write sql_query_log: ${err}`));
}

async function incrementCallCount(tenantId: string): Promise<void> {
  await pool.execute(
    'UPDATE tenants SET calls_this_month = calls_this_month + 1 WHERE id = ?',
    [tenantId]
  );
}

/** JSON-RPC tools/call result carrying the pause message (not an HTTP error). */
function pausedToolResult(body: unknown, reason: PauseReason, appUrl: string) {
  return {
    jsonrpc: '2.0',
    id: (body as Record<string, unknown>).id ?? null,
    result: {
      content: [{ type: 'text', text: pausedMessage(reason, appUrl) }],
      isError: true,
    },
  };
}

/** Record a tool call refused by the plan (limit or expired trial). Never throws. */
function recordBlockedCall(call: BlockedCall): void {
  pool
    .execute(
      'INSERT INTO blocked_tool_calls (tenant_id, credential_id, user_id, tool_name, plan, reason, call_limit, calls_used, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      blockedCallParams(call)
    )
    .catch((err) => log(`Failed to record blocked call: ${err}`));
}

/**
 * Resolve a bearer token (OAuth access token or personal access token; raw,
 * SHA-256 hashed before lookup) to a credential + tenant row, or to the
 * reason it is refused: unknown, expired, or revoked.
 */
async function resolveOAuthToken(
  rawToken: string
): Promise<{ row: OAuthTokenRow; rejection: null } | { row: null; rejection: TokenRejection }> {
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const [rows] = await pool.execute<OAuthTokenRow[]>(
    `SELECT t.id, t.credential_id, t.scopes, t.expires_at,
            c.tenant_id, c.tool_allowlist, c.revoked_at AS credential_revoked_at,
            c.kind AS credential_kind, c.token_hint,
            c.user_id,
            tn.id AS internal_id, tn.access_token, tn.refresh_token,
            tn.token_expires_at, tn.plan, tn.calls_this_month, tn.is_active, tn.trial_ends_at,
            tn.suspended_at, tn.billing_exempt, tn.subscription_status,
            u.email AS user_email, u.tl_access_token, u.tl_refresh_token,
            u.tl_token_expires_at, u.tl_token_invalid_at
       FROM mcp_access_tokens t
       JOIN mcp_credentials c ON c.id = t.credential_id
       JOIN tenants tn ON tn.id = c.tenant_id
       LEFT JOIN users u ON u.id = c.user_id
      WHERE t.token_hash = ?
      LIMIT 1`,
    [tokenHash]
  );
  const row = rows[0];
  const rejection = tokenRejection(row);
  if (rejection || !row) return { row: null, rejection: rejection ?? 'unknown' };
  return { row, rejection: null };
}

async function touchOAuthCredential(credentialId: string, tokenId: string): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  await pool.execute(
    'UPDATE mcp_credentials SET last_used_at = ? WHERE id = ?',
    [now, credentialId]
  );
  await pool.execute(
    'UPDATE mcp_access_tokens SET last_used_at = ? WHERE id = ?',
    [now, tokenId]
  );
}

// =============================================================================
// Token refresh
// =============================================================================

/**
 * One refresher for the whole process: it single-flights refreshes per token
 * subject and holds a MySQL lock around each, see auth/token-refresh.ts.
 * Created in main() once the pool exists.
 */
let tokenRefresher: TokenRefresher;

async function refreshTeamleaderToken(subject: TokenSubject): Promise<string> {
  return (await tokenRefresher.refresh(subject)).accessToken;
}

// =============================================================================
// Session management
// =============================================================================

/** Map of "tenantId:sessionId" -> SessionEntry */
const sessions = new Map<string, SessionEntry>();

/** Bearer-endpoint session keys hold credential and session UUIDs; hide them. */
function loggableSessionKey(key: string): string {
  return key.startsWith('oauth:') ? 'bearer session' : key;
}

function sessionKey(tenantId: string, sessionId: string): string {
  return `${tenantId}:${sessionId}`;
}

function touchSession(key: string): void {
  const session = sessions.get(key);
  if (session) {
    session.lastActivity = Date.now();
  }
}

/**
 * Periodically clean up idle sessions.
 */
function startSessionCleanup(): void {
  setInterval(() => {
    const now = Date.now();
    for (const [key, session] of sessions) {
      if (now - session.lastActivity > SESSION_IDLE_TIMEOUT_MS) {
        log(`Cleaning up idle session: ${loggableSessionKey(key)}`);
        session.transport.close().catch((err) => {
          log(`Error closing transport for session ${loggableSessionKey(key)}: ${err}`);
        });
        sessions.delete(key);
      }
    }
  }, 60_000); // Check every minute
}

// =============================================================================
// Proactive token refresh
// =============================================================================

async function ensureFreshToken(session: SessionEntry): Promise<void> {
  if (!session.tokenExpiresAt) return;
  const bufferMs = 5 * 60 * 1000; // 5 minutes before expiry
  if (Date.now() + bufferMs < session.tokenExpiresAt) return;

  const subject: TokenSubject = session.subject ?? { kind: 'tenant', id: session.internalId };

  // Refresh whichever token this session actually calls with. Refreshing the
  // tenant's would leave a personal session holding an expired token.
  const accessToken = await refreshTeamleaderToken(subject);
  session.client.setAccessToken(accessToken);
  session.tokenExpiresAt = Date.now() + 3600 * 1000;
  log(
    `Proactively refreshed token for ${
      subject.kind === 'user' ? `user ${subject.email ?? subject.id}` : `tenant ${session.internalId}`
    }`
  );
}

// =============================================================================
// Helpers
// =============================================================================


/**
 * Safely extract a single string value from an Express route param
 * (which can be string | string[] in @types/express v5).
 */
function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

/**
 * Safely extract a single string value from an HTTP header
 * (which can be string | string[] | undefined).
 */
function headerStr(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Intercept data written to an Express response to capture the SSE body.
 * Returns a function that retrieves the captured chunks after the response is done.
 */
function isHttpOk(res: Response): boolean {
  return res.statusCode >= 200 && res.statusCode < 400;
}

/**
 * Run a bookkeeping step once the response is complete. In SSE mode
 * transport.handleRequest() returns before the body is written, so reading
 * the captured body any earlier sees an empty string.
 */
function onResponseDone(res: Response, task: () => Promise<void>): void {
  res.once('close', () => {
    task().catch((err) => log(`Failed to log API call: ${err}`));
  });
}

function interceptResponse(res: Response): () => string {
  const chunks: Buffer[] = [];
  const originalWrite = res.write.bind(res);
  const originalEnd = res.end.bind(res);

  res.write = function (chunk: any, ...args: any[]): boolean {
    if (chunk) {
      chunks.push(chunkToBuffer(chunk, args[0]));
    }
    return originalWrite(chunk, ...args);
  } as any;

  res.end = function (chunk?: any, ...args: any[]): any {
    if (chunk) {
      chunks.push(chunkToBuffer(chunk, args[0]));
    }
    return originalEnd(chunk, ...args);
  } as any;

  return () => Buffer.concat(chunks).toString('utf8');
}

/**
 * Check if a request is a tools/call method (the kind that should be rate-limited).
 */
function isToolsCall(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const msg = body as Record<string, unknown>;
  if (msg.method === 'tools/call') return true;
  if (Array.isArray(body)) {
    return body.some(
      (item) => item && typeof item === 'object' && (item as Record<string, unknown>).method === 'tools/call'
    );
  }
  return false;
}

// =============================================================================
// Express application
// =============================================================================

async function createApp(): Promise<express.Application> {
  const app = express();
  app.set('trust proxy', TRUST_PROXY_HOPS);

  // Parse JSON bodies for MCP protocol messages
  app.use(express.json());

  // Request logging for MCP endpoint debugging
  // The legacy path segment is a tenant secret, so it never reaches the log.
  app.use('/mcp', (req: Request, _res: Response, next) => {
    const path = req.path === '/' ? '' : '/<redacted>';
    const sessionForLog = req.headers['mcp-session-id'] ? 'set' : 'none';
    log(`[DEBUG] ${req.method} /mcp${path} — Accept: ${req.headers['accept']} | Session: ${sessionForLog} | Content-Type: ${req.headers['content-type']} | User-Agent: ${req.headers['user-agent']}`);
    next();
  });

  // CORS only for allowlisted browser origins, see src/cors.ts.
  app.use(createCorsMiddleware(parseAllowedOrigins(process.env.MCP_CORS_ALLOWED_ORIGINS)));

  let disabledUuidRoute: DisabledUuidRoute | null = null;
  if (UUID_ROUTE_DISABLED) {
    disabledUuidRoute = createDisabledUuidRoute({ baseUrl: APP_BASE_URL, log });
    app.use(disabledUuidRoute.router);
    app.use(disabledUuidRoute.errorHandler);
    log('Legacy /mcp/{uuid} route is disabled (UUID_ROUTE_DISABLED)');
  }

  // Handle OPTIONS preflight
  app.options('/mcp/:tenantId', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  // Health check
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      sessions: sessions.size,
      uuid_route_disabled: UUID_ROUTE_DISABLED,
      ...(disabledUuidRoute ? { uuid_route_refused: disabledUuidRoute.counters() } : {}),
    });
  });

  // -------------------------------------------------------------------------
  // MCP endpoint: POST /mcp/:tenantId
  // -------------------------------------------------------------------------
  app.post('/mcp/:tenantId', async (req: Request, res: Response) => {
    const tenantId = paramStr(req.params.tenantId);
    const startTime = Date.now();
    const method = extractMethodName(req.body);
    log(`POST /mcp/${tenantId} — method: ${method ?? 'unknown'}`);

    let tenant: TenantRow | undefined;
    try {
      // Look up tenant
      tenant = await getTenant(tenantId);
      if (!tenant) {
        res.status(404).json({ error: 'Tenant not found' });
        return;
      }
      // Paused tenant (suspended, inactive, or trial ended without a
      // subscription): initialize and tools/list keep working, every tool
      // call gets a normal result with the pause message instead of a 403.
      const uuidPause = pauseReason(tenant);
      if (uuidPause) {
        if (isToolsCall(req.body)) {
          recordBlockedCall({
            tenantId: tenant.id,
            credentialId: null,
            userId: null,
            toolName: toolNameOf(req.body),
            plan: tenant.plan,
            reason: uuidPause,
            callLimit: tenant.plan in PLAN_LIMITS ? PLAN_LIMITS[tenant.plan] : PLAN_LIMITS.trial,
            callsUsed: tenant.calls_this_month,
          });
          res.status(200).json(pausedToolResult(req.body, uuidPause, process.env.APP_URL ?? 'https://teamleadermcp.weichie.app'));
          return;
        }
      }

      // Plan limit enforcement: only check for tools/call requests
      const planLimit = tenant.plan in PLAN_LIMITS ? PLAN_LIMITS[tenant.plan] : PLAN_LIMITS.trial;
      if (isToolsCall(req.body) && planLimit !== null && tenant.calls_this_month >= planLimit) {
        // Return a proper JSON-RPC response so Claude Desktop understands the error
        const requestId = (req.body as Record<string, unknown>).id ?? null;
        const upgradeUrl = `${process.env.APP_URL ?? 'https://teamleadermcp.weichie.app'}/billing/upgrade`;
        recordBlockedCall({
          tenantId: tenant.id,
          credentialId: null,
          userId: null,
          toolName: toolNameOf(req.body),
          plan: tenant.plan,
          reason: 'plan_limit',
          callLimit: planLimit,
          callsUsed: tenant.calls_this_month,
        });
        res.status(200).json({
          jsonrpc: '2.0',
          id: requestId,
          result: {
            content: [
              {
                type: 'text',
                text: callLimitMessage(tenant.plan, planLimit, upgradeUrl),
              },
            ],
            isError: true,
          },
        });
        return;
      }

      // Check for existing session
      const existingSessionId = headerStr(req.headers['mcp-session-id']);

      if (existingSessionId) {
        const key = sessionKey(tenantId, existingSessionId);
        const session = sessions.get(key);
        if (session) {
          touchSession(key);

          // Proactively refresh token if close to expiry
          await ensureFreshToken(session);

          // Extract method name from JSON-RPC body for logging
          const methodName = extractMethodName(req.body);

          // Intercept response body to detect tool-level errors
          const getBody = interceptResponse(res);

          await session.transport.handleRequest(req, res, req.body);

          // Log the API call and increment counter
          if (methodName) {
            const elapsed = Date.now() - startTime;
            const httpOk = res.statusCode >= 200 && res.statusCode < 400;
            try {
              await logApiCall(tenant.id, methodName, elapsed, classifyRequest(req.body, getBody(), httpOk));
              if (isToolsCall(req.body)) {
                await incrementCallCount(tenant.id);
              }
            } catch (logErr) {
              log(`Failed to log API call: ${logErr}`);
            }
          }
          return;
        }
        // Session not found — tell the client to re-initialize
        log(`Stale session ID ${existingSessionId} for tenant ${tenantId}, returning 404 to trigger re-init`);
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Session not found. Please re-initialize.' },
          id: (req.body as Record<string, unknown>)?.id ?? null,
        });
        return;
      }

      // Decrypt tokens
      let accessToken: string;
      try {
        accessToken = laravelDecrypt(tenant.access_token, APP_KEY);
      } catch (decryptErr) {
        log(`Token decryption failed for tenant ${tenantId}: ${decryptErr}`);
        res.status(500).json({ error: 'Failed to decrypt tenant credentials' });
        return;
      }

      // Create Teamleader client
      const client = new TeamleaderClient({ accessToken });

      // Build token refresh callback
      const tenantSubject: TokenSubject = { kind: 'tenant', id: tenant.id };
      const refreshCallback = (): Promise<string> => refreshTeamleaderToken(tenantSubject);

      // Create MCP server — for UUID endpoints, derive deprecation context
      // from env so we can flip phases (none → readonly → migrate-only)
      // without a deploy.
      const deprecationPhase =
        (process.env.UUID_DEPRECATION_PHASE as 'none' | 'readonly' | 'migrate-only' | undefined) ?? 'none';
      // Legacy UUID URLs carry no user, so SQL is never offered there.
      const sqlAddon = await loadSqlAddon(tenant.id, null, null, null);
      const server = createServer(client, refreshCallback, {
        fileLinks: createMysqlFileLinkIssuer(pool, { tenantId: tenant.id, userId: null, credentialId: null }, APP_BASE_URL),
        meetingReports: createMysqlMeetingReportStore(pool, tenant.id),
        sqlAddon,
        deprecationPhase,
        migrateUrl: MIGRATE_URL,
        deprecationDates: DEPRECATION_DATES,
      });

      // Create transport
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
      });

      // Wire up close handler
      transport.onclose = () => {
        const sid = transport.sessionId;
        if (sid) {
          const key = sessionKey(tenantId, sid);
          sessions.delete(key);
          log(`Session closed: ${key}`);
        }
      };

      // Connect server to transport
      await server.connect(transport);

      // Intercept response body to detect tool-level errors
      const getBody = interceptResponse(res);

      // Handle the request (which triggers initialization and sets
      // the session ID on the transport)
      await transport.handleRequest(req, res, req.body);

      // Now store the session
      const newSessionId = transport.sessionId;
      if (newSessionId) {
        const key = sessionKey(tenantId, newSessionId);
        sessions.set(key, {
          transport,
          server,
          client,
          mcpUuid: tenantId,
          internalId: tenant.id,
          lastActivity: Date.now(),
          tokenExpiresAt: tenant.token_expires_at ? new Date(tenant.token_expires_at).getTime() : null,
        });
        log(`New session created: ${key}`);
      }

      // Log the request and increment counter
      const methodName = extractMethodName(req.body);
      if (methodName) {
        const elapsed = Date.now() - startTime;
        const httpOk = res.statusCode >= 200 && res.statusCode < 400;
        try {
          await logApiCall(tenant.id, methodName, elapsed, classifyRequest(req.body, getBody(), httpOk));
          if (isToolsCall(req.body)) {
            await incrementCallCount(tenant.id);
          }
        } catch (logErr) {
          log(`Failed to log API call: ${logErr}`);
        }
      }
    } catch (err) {
      const methodName = extractMethodName(req.body);
      if (methodName && tenant) {
        const elapsed = Date.now() - startTime;
        try {
          await logApiCall(tenant.id, methodName, elapsed, classifyRequest(req.body, '', false));
        } catch (logErr) {
          log(`Failed to log API call: ${logErr}`);
        }
      }

      log(`Error handling POST /mcp/${tenantId}: ${err}`);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  });

  // -------------------------------------------------------------------------
  // MCP endpoint: GET /mcp/:tenantId (SSE stream for server-initiated messages)
  // -------------------------------------------------------------------------
  app.get('/mcp/:tenantId', async (req: Request, res: Response) => {
    const tenantId = paramStr(req.params.tenantId);
    const existingSessionId = headerStr(req.headers['mcp-session-id']);

    if (!existingSessionId) {
      res.status(400).json({ error: 'Missing mcp-session-id header' });
      return;
    }

    const key = sessionKey(tenantId, existingSessionId);
    const session = sessions.get(key);

    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    touchSession(key);

    // Start SSE keepalive pings to prevent session idle cleanup
    // and keep TCP/proxy connections alive
    const keepaliveInterval = setInterval(() => {
      try {
        if (!res.writableEnded) {
          res.write(': keepalive\n\n');
          touchSession(key);
        } else {
          clearInterval(keepaliveInterval);
        }
      } catch {
        clearInterval(keepaliveInterval);
      }
    }, SSE_KEEPALIVE_INTERVAL_MS);

    res.on('close', () => {
      clearInterval(keepaliveInterval);
      log(`SSE connection closed for session: ${key}`);
    });

    try {
      await session.transport.handleRequest(req, res);
    } catch (err) {
      clearInterval(keepaliveInterval);
      log(`Error handling GET /mcp/${tenantId}: ${err}`);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  });

  // -------------------------------------------------------------------------
  // MCP endpoint: DELETE /mcp/:tenantId (session termination)
  // -------------------------------------------------------------------------
  app.delete('/mcp/:tenantId', async (req: Request, res: Response) => {
    const tenantId = paramStr(req.params.tenantId);
    const existingSessionId = headerStr(req.headers['mcp-session-id']);

    if (!existingSessionId) {
      res.status(400).json({ error: 'Missing mcp-session-id header' });
      return;
    }

    const key = sessionKey(tenantId, existingSessionId);
    const session = sessions.get(key);

    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    try {
      await session.transport.handleRequest(req, res);
      sessions.delete(key);
      log(`Session terminated by client: ${key}`);
    } catch (err) {
      log(`Error handling DELETE /mcp/${tenantId}: ${err}`);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  });

  // -------------------------------------------------------------------------
  // OAuth-authenticated MCP endpoint: POST /mcp (no tenant in URL — token does
  // the work). Bearer token → mcp_access_tokens lookup → credential + tenant +
  // scope context. Scope context is passed to createServer so tools/list and
  // tools/call are filtered to the credential's grant.
  // -------------------------------------------------------------------------
  app.options('/mcp', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  app.post('/mcp', async (req: Request, res: Response) => {
    const startTime = Date.now();
    const authHeader = headerStr(req.headers['authorization']);
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res
        .status(401)
        .set('WWW-Authenticate', 'Bearer realm="Teamleader MCP", error="invalid_token"')
        .json({ error: 'Bearer token required' });
      return;
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();

    const limiterKeys = authFailureKeys(req.ip, rawToken);
    const retryAfter = Math.max(...limiterKeys.map((key) => authFailures.retryAfter(key)));
    if (retryAfter > 0) {
      res
        .status(429)
        .set('Retry-After', String(retryAfter))
        .json({ error: 'Too many failed authentication attempts. Try again later.' });
      return;
    }

    const resolved = await resolveOAuthToken(rawToken);
    if (resolved.rejection !== null) {
      for (const key of limiterKeys) authFailures.recordFailure(key);
      const { header, body } = unauthorizedResponse(resolved.rejection);
      res.status(401).set('WWW-Authenticate', header).json(body);
      return;
    }
    const tokenRow = resolved.row;
    const credentialKind = tokenRow.credential_kind ?? 'oauth';
    // Named in logs instead of any tenant, credential or session UUID.
    const credentialRef = credentialLogRef(
      credentialKind,
      tokenRow.token_hint,
      createHash('sha256').update(tokenRow.credential_id).digest('hex')
    );
    const auditToolOutcome = (outcome: ToolOutcome): void => {
      writeAuditLog({
        tenantId: tenant.id,
        credentialId: tokenRow.credential_id,
        toolName: outcome.toolName.slice(0, 191),
        status: outcome.status,
        responseMs: outcome.responseMs,
        errorCode: outcome.errorCode,
        errorDetail: outcome.errorDetail,
        endpointKind: credentialKind,
      }).catch((err) => log(`Failed to write audit log: ${err}`));
    };
    // Runs once the response is complete. The audit row normally comes from
    // the tool handler (auditToolOutcome); this only covers a tools/call that
    // never reached it, such as a malformed request refused by the SDK.
    const recordCall = async (
      methodName: string,
      elapsed: number,
      httpOk: boolean,
      body: string,
      auditedRequests: Set<string | number>
    ): Promise<void> => {
      await logApiCall(tenant.id, methodName, elapsed, classifyRequest(req.body, body, httpOk), credentialRef);
      const toolName = toolNameOf(req.body);
      if (toolName) {
        await incrementCallCount(tenant.id);
        const requestId = (req.body as { id?: string | number }).id;
        if (requestId !== undefined && auditedRequests.delete(requestId)) {
          await touchOAuthCredential(tokenRow.credential_id, tokenRow.id);
          return;
        }
        const outcome = classifyToolCall(body, httpOk);
        await writeAuditLog({
          tenantId: tenant.id,
          credentialId: tokenRow.credential_id,
          toolName,
          status: outcome.status,
          responseMs: elapsed,
          errorCode: outcome.errorCode,
          errorDetail: outcome.errorDetail,
          endpointKind: credentialKind,
        });
      }
      await touchOAuthCredential(tokenRow.credential_id, tokenRow.id);
    };

    // Build tenant view for downstream helpers (mirrors UUID-path shape).
    const tenant: TenantRow = {
      id: tokenRow.internal_id,
      mcp_uuid: tokenRow.internal_id, // not used here, reused as namespace key
      company_name: '',
      company_id: '',
      access_token: tokenRow.access_token,
      refresh_token: tokenRow.refresh_token,
      token_expires_at: tokenRow.token_expires_at,
      is_active: tokenRow.is_active,
      plan: tokenRow.plan,
      calls_this_month: tokenRow.calls_this_month,
      trial_ends_at: tokenRow.trial_ends_at,
      suspended_at: tokenRow.suspended_at,
      billing_exempt: tokenRow.billing_exempt,
      subscription_status: tokenRow.subscription_status,
    } as TenantRow;

    // Paused tenant (suspended, inactive, or trial ended without a
    // subscription): only tool calls are refused, with a normal tool result.
    // initialize and tools/list keep working, so the connector still
    // connects and the user sees the message on the first tool call.
    const oauthPause = pauseReason(tenant);
    if (oauthPause && isToolsCall(req.body)) {
      recordBlockedCall({
        tenantId: tenant.id,
        credentialId: tokenRow.credential_id,
        userId: (tokenRow.user_id as number | null) ?? null,
        toolName: toolNameOf(req.body),
        plan: tenant.plan,
        reason: oauthPause,
        callLimit: tenant.plan in PLAN_LIMITS ? PLAN_LIMITS[tenant.plan] : PLAN_LIMITS.trial,
        callsUsed: tenant.calls_this_month,
      });
      res.status(200).json(pausedToolResult(req.body, oauthPause, APP_BASE_URL));
      return;
    }

    const planLimit = tenant.plan in PLAN_LIMITS ? PLAN_LIMITS[tenant.plan] : PLAN_LIMITS.trial;
    if (isToolsCall(req.body) && planLimit !== null && tenant.calls_this_month >= planLimit) {
      const requestId = (req.body as Record<string, unknown>).id ?? null;
      const upgradeUrl = `${APP_BASE_URL}/billing/upgrade`;
      recordBlockedCall({
        tenantId: tenant.id,
        credentialId: tokenRow.credential_id,
        userId: (tokenRow.user_id as number | null) ?? null,
        toolName: toolNameOf(req.body),
        plan: tenant.plan,
        reason: 'plan_limit',
        callLimit: planLimit,
        callsUsed: tenant.calls_this_month,
      });
      res.status(200).json({
        jsonrpc: '2.0',
        id: requestId,
        result: {
          content: [{ type: 'text', text: callLimitMessage(tenant.plan, planLimit, upgradeUrl) }],
          isError: true,
        },
      });
      return;
    }

    const scopes = JSON.parse(tokenRow.scopes) as string[];
    const toolAllowlist = tokenRow.tool_allowlist ? (JSON.parse(tokenRow.tool_allowlist) as string[]) : null;

    // Sessions are namespaced per credential, not per tenant — multiple
    // credentials within the same tenant get isolated MCP sessions.
    const namespaceKey = `oauth:${tokenRow.credential_id}`;
    const existingSessionId = headerStr(req.headers['mcp-session-id']);

    try {
      if (existingSessionId) {
        const key = sessionKey(namespaceKey, existingSessionId);
        const session = sessions.get(key);
        if (session) {
          touchSession(key);
          await ensureFreshToken(session);
          const methodName = extractMethodName(req.body);
          const getBody = interceptResponse(res);
          const audited = session.auditedRequests ?? new Set<string | number>();
          if (methodName) {
            onResponseDone(res, () => recordCall(methodName, Date.now() - startTime, isHttpOk(res), getBody(), audited));
          }
          await session.transport.handleRequest(req, res, req.body);
          return;
        }
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Session not found. Please re-initialize.' },
          id: (req.body as Record<string, unknown>)?.id ?? null,
        });
        return;
      }

      // New session: decide whose Teamleader token this connection calls with.
      // A personal token makes Teamleader apply that person's own rights; the
      // tenant token is the company-wide one and reaches everything.
      const hasUserToken =
        tokenRow.user_id !== null &&
        tokenRow.tl_access_token !== null &&
        tokenRow.tl_token_invalid_at === null;

      let subject: TokenSubject;
      if (USER_TOKEN_PHASE !== 'capture' && hasUserToken) {
        subject = { kind: 'user', id: tokenRow.user_id as number, email: tokenRow.user_email };
      } else if (USER_TOKEN_PHASE === 'require') {
        // No personal token and no falling back — say so instead of quietly
        // handing over company-wide access.
        res.status(403).json({
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message:
              `This connection has no Teamleader account of its own to act as. Reconnect at ${APP_BASE_URL}/migrate to link yours.`,
          },
          id: (req.body as Record<string, unknown>)?.id ?? null,
        });
        return;
      } else {
        subject = { kind: 'tenant', id: tenant.id };
        // Counted in the logs so the fallback can be retired on evidence.
        log(
          `[user-token-fallback] ${credentialRef} (user ${
            tokenRow.user_email ?? tokenRow.user_id ?? 'none'
          }) is calling with the tenant token`
        );
      }

      const encryptedAccess =
        subject.kind === 'user' ? (tokenRow.tl_access_token as string) : tenant.access_token;

      let accessToken: string;
      try {
        accessToken = laravelDecrypt(encryptedAccess, APP_KEY);
      } catch (decryptErr) {
        log(`Token decryption failed for ${subject.kind} of ${credentialRef}: ${decryptErr}`);
        res.status(500).json({ error: 'Failed to decrypt credentials' });
        return;
      }
      const client = new TeamleaderClient({ accessToken });
      // Always by the internal tenant id (subject.id), never via mcp_uuid, and
      // never from the token snapshot taken when this session opened.
      const refreshCallback = (): Promise<string> => refreshTeamleaderToken(subject);

      const auditedRequests = new Set<string | number>();
      const sqlAddon = await loadSqlAddon(
        tenant.id,
        subject.kind === 'user' ? subject.id : null,
        tokenRow.credential_id,
        // Access follows the person the credential belongs to, also when the
        // session falls back to the tenant token.
        (tokenRow.user_id as number | null) ?? null
      );
      const server = createServer(client, refreshCallback, {
        sqlAddon,
        scopes,
        toolAllowlist,
        // Bound to whose token this session uses, so the upload acts with the same rights.
        meetingReports: createMysqlMeetingReportStore(pool, tenant.id),
        fileLinks: createMysqlFileLinkIssuer(
          pool,
          { tenantId: tenant.id, userId: subject.kind === 'user' ? subject.id : null, credentialId: tokenRow.credential_id },
          APP_BASE_URL
        ),
        // Marked at the start, not at the outcome: when the client drops the
        // connection first, the response closes before the handler is done,
        // and a mark set only at the outcome made recordCall write a second,
        // fallback audit row for the same call.
        onToolStart: (requestId) => auditedRequests.add(requestId),
        onToolOutcome: auditToolOutcome,
        // OAuth endpoint is not deprecated — only UUID is.
        deprecationPhase: 'none',
        migrateUrl: MIGRATE_URL,
        // Named in a refusal, so the message says whose rights fell short.
        actor: subject.kind === 'user' ? { email: tokenRow.user_email } : null,
      });

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
      });
      transport.onclose = () => {
        const sid = transport.sessionId;
        if (sid) {
          const key = sessionKey(namespaceKey, sid);
          sessions.delete(key);
          log(`Bearer session closed (${credentialRef})`);
        }
      };
      await server.connect(transport);
      const getBody = interceptResponse(res);
      const methodName = extractMethodName(req.body);
      if (methodName) {
        onResponseDone(res, () => recordCall(methodName, Date.now() - startTime, isHttpOk(res), getBody(), auditedRequests));
      }
      await transport.handleRequest(req, res, req.body);
      const newSessionId = transport.sessionId;
      if (newSessionId) {
        const key = sessionKey(namespaceKey, newSessionId);
        sessions.set(key, {
          transport,
          server,
          client,
          mcpUuid: namespaceKey,
          internalId: tenant.id,
          lastActivity: Date.now(),
          subject,
          auditedRequests,
          tokenExpiresAt:
            subject.kind === 'user'
              ? tokenRow.tl_token_expires_at
                ? new Date(tokenRow.tl_token_expires_at).getTime()
                : null
              : tenant.token_expires_at
                ? new Date(tenant.token_expires_at).getTime()
                : null,
        });
        log(
          `New bearer session created for ${credentialRef} (acting as ${
            subject.kind === 'user' ? tokenRow.user_email ?? `user ${subject.id}` : 'the company'
          })`
        );
      }

    } catch (err) {
      log(`Error handling POST /mcp (${credentialRef}): ${err}`);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  });

  return app;
}

function classifyRequest(body: unknown, responseBody: string, httpOk: boolean): CallClassification {
  return classifyApiCall(rpcMethodOf(body) ?? 'unknown', responseBody, httpOk);
}

/**
 * Extract a loggable name from a JSON-RPC request body.
 * For tools/call → "tools/call:tool_name", otherwise the method name itself
 * (e.g. "initialize", "tools/list").
 */
function extractMethodName(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;

  // Handle single request
  const msg = body as Record<string, unknown>;
  if (typeof msg.method === 'string') {
    if (msg.method === 'tools/call' && msg.params && typeof msg.params === 'object') {
      const params = msg.params as Record<string, unknown>;
      const toolName = params.name as string | undefined;
      return toolName ? `tools/call:${toolName}` : 'tools/call';
    }
    return msg.method;
  }

  // Handle batched requests — log the first meaningful method
  if (Array.isArray(body)) {
    for (const item of body) {
      if (item && typeof item === 'object') {
        const m = (item as Record<string, unknown>).method;
        if (typeof m === 'string') {
          if (m === 'tools/call') {
            const params = (item as Record<string, unknown>).params as Record<string, unknown> | undefined;
            const toolName = params?.name as string | undefined;
            return toolName ? `tools/call:${toolName}` : 'tools/call';
          }
          return m;
        }
      }
    }
  }

  return null;
}

// =============================================================================
// Startup
// =============================================================================

async function main(): Promise<void> {
  // Validate required configuration
  if (!APP_KEY) {
    log('FATAL: APP_KEY environment variable is required for token decryption');
    process.exit(1);
  }

  if (!TEAMLEADER_CLIENT_ID || !TEAMLEADER_CLIENT_SECRET) {
    log('WARNING: TEAMLEADER_CLIENT_ID and/or TEAMLEADER_CLIENT_SECRET not set. Token refresh will fail.');
  }

  // Create MySQL connection pool
  pool = createPool();
  tokenRefresher = new TokenRefresher({
    store: createMysqlTokenStore(pool),
    clientId: TEAMLEADER_CLIENT_ID,
    clientSecret: TEAMLEADER_CLIENT_SECRET,
    decrypt: (payload) => laravelDecrypt(payload, APP_KEY),
    encrypt: (value) => laravelEncrypt(value, APP_KEY),
    log,
    tenantRef: (tenantId) => createHash('sha256').update(tenantId).digest('hex').slice(0, 8),
  });

  // Verify database is accessible
  try {
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) as count FROM tenants');
    log(`Database connected (${DB_HOST}:${DB_PORT}/${DB_DATABASE}). ${rows[0].count} tenant(s) registered.`);
  } catch (err) {
    log(`FATAL: Cannot connect to database at ${DB_HOST}:${DB_PORT}/${DB_DATABASE}: ${err}`);
    process.exit(1);
  }

  // Start session cleanup timer
  startSessionCleanup();

  // Create and start the Express app
  const app = await createApp();

  app.listen(MCP_PORT, '0.0.0.0', () => {
    log(`Teamleader MCP HTTP server listening on port ${MCP_PORT}`);
    log(`Endpoint: POST /mcp (OAuth)${UUID_ROUTE_DISABLED ? '' : ', POST|GET|DELETE /mcp/:tenantId'}`);
    log(`Health:   GET /health`);
  });
}

main().catch((err) => {
  log(`FATAL: ${err}`);
  process.exit(1);
});
