/**
 * Legacy /mcp/{uuid} endpoint, switched off.
 *
 * For 29 tenants the mcp_uuid equals the tenant id, which also shows up in
 * Slack, Mollie and the logs, so the UUID can no longer count as a secret.
 * While UUID_ROUTE_DISABLED is on, every request on /mcp/{uuid} is answered
 * here without touching the database or Teamleader:
 *
 * - initialize succeeds, with instructions that tell the user to reconnect
 * - tools/list returns a single connection_upgrade_required tool
 * - tools/call returns isError with the same explanation
 * - anything that is not a JSON-RPC POST gets 410 Gone
 *
 * The UUID is never read, looked up or logged, so a valid and an invalid UUID
 * get byte-identical answers. Only an anonymous counter per method is kept.
 *
 * Roll back by setting UUID_ROUTE_DISABLED=false and restarting the server.
 */

import express, { Request, Response } from 'express';
import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from '@modelcontextprotocol/sdk/types.js';

export const UPGRADE_TOOL_NAME = 'connection_upgrade_required';

export function isUuidRouteDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.UUID_ROUTE_DISABLED ?? 'true').trim().toLowerCase();
  return !['false', '0', 'no', 'off'].includes(raw);
}

export function buildUpgradeMessage(baseUrl: string): string {
  const base = baseUrl.replace(/\/$/, '');
  return [
    'This Teamleader MCP connection method is no longer supported and has been switched off.',
    `A safer upgrade is ready: sign in with your own Teamleader account through OAuth at ${base}`,
    'To reconnect:',
    '1. Remove the current Teamleader connector (its URL ends in /mcp/ followed by a long code).',
    `2. Add a new custom connector with the URL ${base}/mcp`,
    '3. Sign in with Teamleader when asked and approve access.',
    `Step-by-step guide: ${base}/migrate`,
  ].join('\n');
}

type Counters = Record<string, number>;

export interface DisabledUuidRouteOptions {
  baseUrl: string;
  log?: (message: string) => void;
  /** How often the anonymous counter is written to the log. 0 disables it. */
  flushIntervalMs?: number;
}

export interface DisabledUuidRoute {
  router: express.Router;
  errorHandler: express.ErrorRequestHandler;
  counters: () => Counters;
  stop: () => void;
}

interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

function isJsonRpcMessage(value: unknown): value is JsonRpcMessage {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as JsonRpcMessage).jsonrpc === '2.0' &&
    typeof (value as JsonRpcMessage).method === 'string'
  );
}

export function createDisabledUuidRoute(options: DisabledUuidRouteOptions): DisabledUuidRoute {
  const message = buildUpgradeMessage(options.baseUrl);
  const goneText = `410 Gone. This Teamleader MCP connection method has been switched off. Reconnect with OAuth at ${options.baseUrl.replace(/\/$/, '')}\n`;
  const log = options.log ?? (() => {});
  let counters: Counters = {};

  const count = (bucket: string): void => {
    counters[bucket] = (counters[bucket] ?? 0) + 1;
  };

  const flush = (): void => {
    const entries = Object.entries(counters);
    if (entries.length === 0) return;
    const total = entries.reduce((sum, [, n]) => sum + n, 0);
    const detail = entries.map(([k, n]) => `${k}=${n}`).join(' ');
    log(`[uuid-route-disabled] ${total} request(s) refused: ${detail}`);
    counters = {};
  };

  const flushIntervalMs = options.flushIntervalMs ?? 10 * 60 * 1000;
  const timer = flushIntervalMs > 0 ? setInterval(flush, flushIntervalMs) : null;
  timer?.unref();

  const upgradeTool = {
    name: UPGRADE_TOOL_NAME,
    title: 'Reconnect Teamleader',
    description: message,
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  };

  const answer = (msg: JsonRpcMessage): object | null => {
    const method = msg.method as string;
    const hasId = msg.id !== undefined && msg.id !== null;

    if (!hasId) {
      count('notification');
      return null;
    }

    const id = msg.id;
    switch (method) {
      case 'initialize': {
        count('initialize');
        const requested = (msg.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
        const protocolVersion =
          typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: {
              name: 'teamleader-mcp',
              title: 'Teamleader Focus (reconnect required)',
              version: '2.4.3',
            },
            instructions: `${message}\n\nTell the user this message in full before doing anything else. No Teamleader data is available on this connection.`,
          },
        };
      }
      case 'ping':
        count('ping');
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        count('tools_list');
        return { jsonrpc: '2.0', id, result: { tools: [upgradeTool] } };
      case 'tools/call':
        count('tools_call');
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: message }], isError: true },
        };
      case 'resources/list':
        count('other');
        return { jsonrpc: '2.0', id, result: { resources: [] } };
      case 'prompts/list':
        count('other');
        return { jsonrpc: '2.0', id, result: { prompts: [] } };
      default:
        count('other');
        return { jsonrpc: '2.0', id, error: { code: -32601, message } };
    }
  };

  const gone = (res: Response, bucket: string): void => {
    count(bucket);
    res.status(410).type('text/plain').send(goneText);
  };

  const router = express.Router();

  router.options('/mcp/:legacyId', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  router.post('/mcp/:legacyId', (req: Request, res: Response) => {
    const body = req.body;
    const batch = Array.isArray(body);
    const messages: unknown[] = batch ? body : [body];

    if (messages.length === 0 || !messages.every(isJsonRpcMessage)) {
      gone(res, 'non_mcp');
      return;
    }

    const replies = (messages as JsonRpcMessage[])
      .map(answer)
      .filter((r): r is object => r !== null);

    if (replies.length === 0) {
      res.status(202).end();
      return;
    }
    res.status(200).json(batch ? replies : replies[0]);
  });

  router.all('/mcp/:legacyId', (req: Request, res: Response) => {
    gone(res, req.method.toLowerCase());
  });

  // Body-parser errors are raised before the router runs and skip it, so
  // this handler is mounted at app level. It keeps a malformed body on the
  // legacy path away from the default error handler, which echoes the path.
  const errorHandler: express.ErrorRequestHandler = (err, req, res, next) => {
    if (!/^\/mcp\/[^/]+/.test(req.path) || res.headersSent) {
      next(err);
      return;
    }
    gone(res, 'non_mcp');
  };

  return {
    router,
    errorHandler,
    counters: () => ({ ...counters }),
    stop: () => {
      if (timer) clearInterval(timer);
      flush();
    },
  };
}
