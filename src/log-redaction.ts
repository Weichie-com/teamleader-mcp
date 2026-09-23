import { createHash } from 'crypto';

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
