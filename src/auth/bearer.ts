/**
 * Pure helpers for the bearer-token endpoint (POST /mcp): why a token is
 * refused, what goes in the audit log, and how a credential is named in the
 * logs. Kept free of I/O so they can be unit tested.
 */

import { errorDetail, TEAMLEADER_ERROR_PREFIX } from '../error-detail.js';

export type TokenRejection = 'unknown' | 'expired' | 'revoked';

export interface BearerTokenState {
  expires_at: string | Date;
  credential_revoked_at: string | Date | null;
}

/**
 * Decide whether a looked-up token row may be used. A revoked credential wins
 * over expiry, so a revoked and expired token reads as "revoked".
 */
export function tokenRejection(row: BearerTokenState | undefined, now: Date = new Date()): TokenRejection | null {
  if (!row) return 'unknown';
  if (row.credential_revoked_at) return 'revoked';
  if (new Date(row.expires_at) < now) return 'expired';
  return null;
}

const REJECTION_MESSAGES: Record<TokenRejection, string> = {
  unknown: 'Token unknown',
  expired: 'Token expired',
  revoked: 'Token revoked',
};

/** 401 response parts for a refused token (RFC 6750 section 3). */
export function unauthorizedResponse(reason: TokenRejection): { header: string; body: { error: string; reason: TokenRejection } } {
  return {
    header: `Bearer realm="Teamleader MCP", error="invalid_token", error_description="${reason}"`,
    body: { error: REJECTION_MESSAGES[reason], reason },
  };
}

export type AuditStatus = 'ok' | 'error' | 'denied';

export interface AuditOutcome {
  status: AuditStatus;
  errorCode: string | null;
  /** Status and message of a failure, see error-detail.ts. Never arguments or bodies. */
  errorDetail?: string | null;
}

// Refusal texts produced by the tools/call handler in server.ts.
const DENIAL_PATTERNS: Array<[RegExp, string]> = [
  [/is not in this credential's tool allowlist/, 'not_in_allowlist'],
  [/requires scope "/, 'missing_scope'],
  [/is not recognised/, 'unknown_tool'],
];

/**
 * Classify a tools/call response body (JSON or SSE) for mcp_audit_log. A tool
 * refused by scope or allowlist is "denied", not "error".
 */
export function classifyToolCall(body: string, httpOk: boolean): AuditOutcome {
  if (!httpOk) return { status: 'error', errorCode: 'http_error' };

  for (const payload of jsonPayloads(body)) {
    if (payload?.error && typeof payload.error === 'object') {
      const message = typeof payload.error.message === 'string' ? payload.error.message : null;
      const tl = message ? /^(?:MCP error -?\d+: )?Teamleader (\d{3}): /.exec(message) : null;
      return {
        status: 'error',
        errorCode: tl ? `tl_${tl[1]}` : `rpc_${payload.error.code ?? 'error'}`,
        errorDetail: errorDetail(message),
      };
    }
    if (payload?.result?.isError === true) return classifyToolResult(payload.result);
  }
  return { status: 'ok', errorCode: null };
}

/** Classify the result object a tools/call handler returned. */
export function classifyToolResult(result: unknown): AuditOutcome {
  const r = result as { isError?: unknown; content?: unknown } | null;
  if (!r || r.isError !== true) return { status: 'ok', errorCode: null };
  const text = (Array.isArray(r.content) ? r.content : [])
    .map((c: { text?: unknown }) => (typeof c?.text === 'string' ? c.text : ''))
    .join(' ');
  for (const [pattern, code] of DENIAL_PATTERNS) {
    if (pattern.test(text)) return { status: 'denied', errorCode: code };
  }
  const tl = TEAMLEADER_ERROR_PREFIX.exec(text);
  if (tl) return { status: 'error', errorCode: `tl_${tl[1]}`, errorDetail: errorDetail(text) };
  return { status: 'error', errorCode: 'tool_error', errorDetail: errorDetail(text) };
}

function jsonPayloads(body: string): any[] {
  const lines = body.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6));
  const candidates = lines.length > 0 ? lines : [body];
  const parsed: any[] = [];
  for (const candidate of candidates) {
    try {
      parsed.push(JSON.parse(candidate));
    } catch {
      // not JSON, skip
    }
  }
  return parsed;
}

/** Name of the tool in a tools/call request, if any. */
export function toolNameOf(body: unknown): string | null {
  const b = body as { method?: unknown; params?: { name?: unknown } } | null;
  if (!b || b.method !== 'tools/call') return null;
  return typeof b.params?.name === 'string' ? b.params.name.slice(0, 191) : null;
}

/**
 * How a credential appears in the logs: never its UUID, never its tenant.
 * A PAT is named by its hint (last 4 characters, also shown in the
 * dashboard); an OAuth credential by a short one-way fingerprint.
 */
export function credentialLogRef(kind: string | null, tokenHint: string | null, fingerprint: string): string {
  if (kind === 'pat' && tokenHint) return `pat …${tokenHint}`;
  return `${kind === 'pat' ? 'pat' : 'oauth'} #${fingerprint.slice(0, 8)}`;
}
