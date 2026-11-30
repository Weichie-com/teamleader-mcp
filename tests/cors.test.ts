import { AddressInfo } from 'net';
import { Server } from 'http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CORS_ORIGINS, createCorsMiddleware, parseAllowedOrigins } from '../src/cors.js';

let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use(createCorsMiddleware(['https://claude.ai']));
  app.options('/mcp', (_req, res) => res.status(204).end());
  app.post('/mcp', (_req, res) => res.json({ ok: true }));
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(() => {
  server.close();
});

describe('CORS on the MCP endpoint', () => {
  it('never answers with a wildcard origin', async () => {
    const res = await fetch(url, { method: 'POST', headers: { Origin: 'https://evil.test' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('refuses a preflight from an unknown origin', async () => {
    const res = await fetch(url, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.test', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('echoes an allowlisted origin and varies on Origin', async () => {
    const res = await fetch(url, {
      method: 'OPTIONS',
      headers: { Origin: 'https://claude.ai', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://claude.ai');
    expect(res.headers.get('vary')).toContain('Origin');
  });

  it('leaves server to server calls without Origin untouched', async () => {
    const res = await fetch(url, { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('parseAllowedOrigins', () => {
  it('falls back to the defaults when unset or empty', () => {
    expect(parseAllowedOrigins(undefined)).toEqual(DEFAULT_CORS_ORIGINS);
    expect(parseAllowedOrigins('  ')).toEqual(DEFAULT_CORS_ORIGINS);
  });

  it('drops a wildcard and trailing slashes', () => {
    expect(parseAllowedOrigins('*, https://Example.test/ ,')).toEqual(['https://example.test']);
  });
});
