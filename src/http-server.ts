/**
 * Teamleader Focus MCP HTTP Server
 *
 * A hosted, multi-tenant MCP server that serves Claude Desktop clients via
 * the Streamable HTTP transport. Each tenant is identified by their UUID in
 * the URL path and authenticated against the SQLite database maintained by
 * the Laravel application.
 *
 * Endpoint: POST|GET|DELETE /mcp/:tenantId
 */

import crypto, { randomUUID } from 'crypto';
import express, { Request, Response } from 'express';
import Database from 'better-sqlite3';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './server.js';
import { TeamleaderClient } from './client/teamleader.js';

// =============================================================================
// Configuration
// =============================================================================

const APP_KEY = process.env.APP_KEY ?? '';
const DB_PATH = process.env.DB_PATH ?? '/var/www/html/database/database.sqlite';
const MCP_PORT = parseInt(process.env.MCP_PORT ?? '3001', 10);
const TEAMLEADER_CLIENT_ID = process.env.TEAMLEADER_CLIENT_ID ?? '';
const TEAMLEADER_CLIENT_SECRET = process.env.TEAMLEADER_CLIENT_SECRET ?? '';

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

// =============================================================================
// Types
// =============================================================================

interface TenantRow {
  id: string;
  company_name: string;
  company_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | null;
  is_active: number;
}

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  server: Server;
  client: TeamleaderClient;
  tenantId: string;
  lastActivity: number;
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

function openDatabase(): Database.Database {
  const conn = new Database(DB_PATH, { readonly: false });
  conn.pragma('journal_mode = DELETE');
  conn.pragma('busy_timeout = 5000');
  return conn;
}

function getTenant(tenantId: string): TenantRow | undefined {
  const database = openDatabase();
  try {
    const stmt = database.prepare(
      'SELECT id, company_name, company_id, access_token, refresh_token, token_expires_at, is_active FROM tenants WHERE id = ?'
    );
    return stmt.get(tenantId) as TenantRow | undefined;
  } finally {
    database.close();
  }
}

function updateTenantTokens(
  tenantId: string,
  accessToken: string,
  refreshToken: string,
  expiresAt: string | null
): void {
  const database = openDatabase();
  try {
    const encryptedAccess = laravelEncrypt(accessToken, APP_KEY);
    const encryptedRefresh = laravelEncrypt(refreshToken, APP_KEY);
    const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');

    const stmt = database.prepare(
      `UPDATE tenants SET access_token = ?, refresh_token = ?, token_expires_at = ?, updated_at = ? WHERE id = ?`
    );
    stmt.run(encryptedAccess, encryptedRefresh, expiresAt, now, tenantId);
  } finally {
    database.close();
  }
}

function logApiCall(
  tenantId: string,
  tool: string,
  responseTimeMs: number,
  success: boolean
): void {
  const database = openDatabase();
  try {
    const now = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
    const stmt = database.prepare(
      `INSERT INTO api_calls (tenant_id, tool, response_time_ms, success, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    stmt.run(tenantId, tool, responseTimeMs, success ? 1 : 0, now, now);
    log(`API call logged: ${tool} (${responseTimeMs}ms, ${success ? 'ok' : 'fail'}) for tenant ${tenantId}`);
  } finally {
    database.close();
  }
}

// =============================================================================
// Token refresh
// =============================================================================

async function refreshTeamleaderToken(
  tenantId: string,
  encryptedRefreshToken: string
): Promise<{ accessToken: string; refreshToken: string }> {
  const currentRefreshToken = laravelDecrypt(encryptedRefreshToken, APP_KEY);

  const response = await fetch('https://focus.teamleader.eu/oauth2/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: TEAMLEADER_CLIENT_ID,
      client_secret: TEAMLEADER_CLIENT_SECRET,
      refresh_token: currentRefreshToken,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Token refresh failed (${response.status}): ${body}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  // Compute expiry timestamp
  const expiresAt = new Date(Date.now() + data.expires_in * 1000)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, '');

  // Persist new tokens to the database (encrypted for Laravel)
  updateTenantTokens(tenantId, data.access_token, data.refresh_token, expiresAt);

  log(`Token refreshed for tenant ${tenantId}`);

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
  };
}

// =============================================================================
// Session management
// =============================================================================

/** Map of "tenantId:sessionId" -> SessionEntry */
const sessions = new Map<string, SessionEntry>();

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
        log(`Cleaning up idle session: ${key}`);
        session.transport.close().catch((err) => {
          log(`Error closing transport for session ${key}: ${err}`);
        });
        sessions.delete(key);
      }
    }
  }, 60_000); // Check every minute
}

// =============================================================================
// Helpers
// =============================================================================

function log(message: string): void {
  const timestamp = new Date().toISOString();
  process.stderr.write(`[${timestamp}] ${message}\n`);
}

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

// =============================================================================
// Express application
// =============================================================================

async function createApp(): Promise<express.Application> {
  const app = express();

  // Parse JSON bodies for MCP protocol messages
  app.use(express.json());

  // CORS headers for MCP protocol
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
    res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
    next();
  });

  // Handle OPTIONS preflight
  app.options('/mcp/:tenantId', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  // Health check
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', sessions: sessions.size });
  });

  // -------------------------------------------------------------------------
  // MCP endpoint: POST /mcp/:tenantId
  // -------------------------------------------------------------------------
  app.post('/mcp/:tenantId', async (req: Request, res: Response) => {
    const tenantId = paramStr(req.params.tenantId);
    const startTime = Date.now();
    const method = extractMethodName(req.body);
    log(`POST /mcp/${tenantId} — method: ${method ?? 'unknown'}`);

    try {
      // Look up tenant
      const tenant = getTenant(tenantId);
      if (!tenant) {
        res.status(404).json({ error: 'Tenant not found' });
        return;
      }
      if (!tenant.is_active) {
        res.status(403).json({ error: 'Tenant is deactivated' });
        return;
      }

      // Check for existing session
      const existingSessionId = headerStr(req.headers['mcp-session-id']);

      if (existingSessionId) {
        const key = sessionKey(tenantId, existingSessionId);
        const session = sessions.get(key);
        if (session) {
          touchSession(key);

          // Extract method name from JSON-RPC body for logging
          const methodName = extractMethodName(req.body);

          await session.transport.handleRequest(req, res, req.body);

          // Log the API call
          if (methodName) {
            const elapsed = Date.now() - startTime;
            try {
              logApiCall(tenantId, methodName, elapsed, true);
            } catch (logErr) {
              log(`Failed to log API call: ${logErr}`);
            }
          }
          return;
        }
        // Session not found - fall through to create a new one
        // (the client may be re-initializing)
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
      const refreshCallback = async (): Promise<string> => {
        // Re-read the tenant from DB to get current refresh token
        const currentTenant = getTenant(tenantId);
        if (!currentTenant || !currentTenant.refresh_token) {
          throw new Error('No refresh token available');
        }
        const result = await refreshTeamleaderToken(tenantId, currentTenant.refresh_token);
        return result.accessToken;
      };

      // Create MCP server
      const server = createServer(client, refreshCallback);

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
          tenantId,
          lastActivity: Date.now(),
        });
        log(`New session created: ${key}`);
      }

      // Log the request
      const methodName = extractMethodName(req.body);
      if (methodName) {
        const elapsed = Date.now() - startTime;
        try {
          logApiCall(tenantId, methodName, elapsed, true);
        } catch (logErr) {
          log(`Failed to log API call: ${logErr}`);
        }
      }
    } catch (err) {
      const methodName = extractMethodName(req.body);
      if (methodName) {
        const elapsed = Date.now() - startTime;
        try {
          logApiCall(tenantId, methodName, elapsed, false);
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

    try {
      await session.transport.handleRequest(req, res);
    } catch (err) {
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

  return app;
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

  // Verify database is accessible
  try {
    const database = openDatabase();
    const result = database.prepare('SELECT COUNT(*) as count FROM tenants').get() as { count: number };
    log(`Database connected. ${result.count} tenant(s) registered.`);
    database.close();
  } catch (err) {
    log(`FATAL: Cannot connect to database at ${DB_PATH}: ${err}`);
    process.exit(1);
  }

  // Start session cleanup timer
  startSessionCleanup();

  // Create and start the Express app
  const app = await createApp();

  app.listen(MCP_PORT, '0.0.0.0', () => {
    log(`Teamleader MCP HTTP server listening on port ${MCP_PORT}`);
    log(`Endpoint: POST|GET|DELETE /mcp/:tenantId`);
    log(`Health:   GET /health`);
  });
}

main().catch((err) => {
  log(`FATAL: ${err}`);
  process.exit(1);
});
