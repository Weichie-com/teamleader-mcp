import { createHash } from 'crypto';
import { appendFile, existsSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

// Every line the hosted server logs goes through redactSecrets(). Session ids
// and tenant/credential UUIDs become a short one-way fingerprint, so lines
// about the same session can still be correlated; tokens are dropped outright.

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const PAT = /\btlmcp_[A-Za-z0-9]+/g;
const BEARER = /\bBearer\s+[^\s"',;]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g;
const TOKEN_FIELD =
  /(["']?(?:access_token|refresh_token|id_token|client_secret|token|code)["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi;

export function fingerprint(value: string): string {
  return createHash('sha256').update(value.toLowerCase()).digest('hex').slice(0, 8);
}

export function redactSecrets(message: string): string {
  return message
    .replace(TOKEN_FIELD, '$1<redacted>')
    .replace(PAT, 'tlmcp_<redacted>')
    .replace(BEARER, 'Bearer <redacted>')
    .replace(JWT, '<redacted-jwt>')
    .replace(UUID, (id) => `#${fingerprint(id)}`);
}

export function log(message: string): void {
  const timestamp = new Date().toISOString();
  process.stderr.write(`[${timestamp}] ${redactSecrets(message)}\n`);
}

/**
 * File next to laravel.log that receives failed calls, so they are in
 * storage/logs and not only in the container output. MCP_LOG_FILE overrides
 * the path; an empty MCP_LOG_FILE switches it off. Off under the test runner.
 */
function defaultLogFile(): string | null {
  if (process.env.MCP_LOG_FILE !== undefined) return process.env.MCP_LOG_FILE || null;
  if (process.env.VITEST) return null;
  // dist/log-redaction.js -> <app>/storage/logs
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../storage/logs');
  return existsSync(dir) ? resolve(dir, 'mcp.log') : null;
}

let logFile: string | null | undefined;

export function logToFile(message: string, path: string | null = (logFile ??= defaultLogFile())): void {
  if (!path) return;
  const timestamp = new Date().toISOString();
  appendFile(path, `[${timestamp}] ${redactSecrets(message)}\n`, { mode: 0o640 }, () => {
    // Logging must never break a request; the stderr line already exists.
  });
}
