import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * CORS for the MCP endpoints.
 *
 * This used to answer every origin with `Access-Control-Allow-Origin: *`,
 * so any web page a user visited could script calls to /mcp and read the
 * answers (the legacy /mcp/{uuid} URL carried the tenant secret in the path).
 * MCP clients such as Claude call from their servers and send no Origin
 * header, so they do not need CORS at all. Browsers only get CORS headers
 * for an allowlisted origin, and a preflight from any other origin is refused.
 */

export const DEFAULT_CORS_ORIGINS = ['https://claude.ai', 'https://claude.com'];

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === '') return [...DEFAULT_CORS_ORIGINS];
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, '').toLowerCase())
    .filter((origin) => origin !== '' && origin !== '*');
}

export function createCorsMiddleware(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins.map((origin) => origin.toLowerCase()));

  return (req: Request, res: Response, next: NextFunction) => {
    res.vary('Origin');
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.toLowerCase() : undefined;

    if (origin === undefined) {
      next();
      return;
    }

    if (!allowed.has(origin)) {
      if (req.method === 'OPTIONS') {
        res.status(403).end();
        return;
      }
      next();
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', req.headers.origin as string);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
    res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
    next();
  };
}
