import { TeamleaderApiError } from './client/teamleader.js';
import { redactSecrets } from './log-redaction.js';

/** Longest error_detail stored in mcp_audit_log and written to the log. */
export const ERROR_DETAIL_MAX = 500;

// The 403 text names the user's e-mail address, and Zod enum errors echo the
// value they got ("received 'x'"). Neither belongs in a log or audit row.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const RECEIVED_VALUE = /received '[^']*'/g;

/**
 * What a failed tool call is allowed to leave behind: a status and a message,
 * never tokens, request or response bodies, or argument values. Secrets that
 * slip into a message are redacted, whitespace is collapsed, and the result is
 * cut to ERROR_DETAIL_MAX characters.
 */
export function errorDetail(text: string | null | undefined): string | null {
  if (!text) return null;
  const clean = redactSecrets(text)
    .replace(EMAIL, '<email>')
    .replace(RECEIVED_VALUE, "received '<value>'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  return clean.length > ERROR_DETAIL_MAX ? `${clean.slice(0, ERROR_DETAIL_MAX - 3)}...` : clean;
}

/** The text a client sees for a Teamleader API error: "Teamleader 400: <message>". */
export function teamleaderErrorText(error: TeamleaderApiError): string {
  return `Teamleader ${error.status}: ${error.message || 'Unknown API error'}`;
}

/** Matches the start of teamleaderErrorText(), to recover the status from a response body. */
export const TEAMLEADER_ERROR_PREFIX = /^Teamleader (\d{3}): /;
