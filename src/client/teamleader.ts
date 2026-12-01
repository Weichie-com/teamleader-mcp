/**
 * Teamleader Focus API Client
 * 
 * A typed wrapper around the Teamleader Focus API.
 * Base URL: https://api.focus.teamleader.eu
 * All endpoints use POST with JSON body.
 */

import { z } from 'zod';

// Configuration schema
export const TeamleaderConfigSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  baseUrl: z.string().optional().default('https://api.focus.teamleader.eu'),
  // Allow custom fetch for testing
  fetch: z.function().args(z.any(), z.any()).returns(z.any()).optional(),
});

export type TeamleaderConfig = z.input<typeof TeamleaderConfigSchema>;

// API Response types
export interface ApiResponse<T> {
  data: T;
  meta?: {
    page: {
      size: number;
      number: number;
    };
    matches: number;
  };
  included?: Record<string, unknown[]>;
}

export interface ApiError {
  errors: Array<{
    title: string;
    detail?: string;
    status?: number;
  }>;
}

export interface CreateResponse {
  type: string;
  id: string;
}

// Rate limit info
export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset: string;
}

const RATE_LIMIT_RETRIES = 2;
const RATE_LIMIT_BASE_WAIT_MS = 1000;
const RATE_LIMIT_MAX_WAIT_MS = 10000;

export class TeamleaderApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public errors: ApiError['errors']
  ) {
    super(message);
    this.name = 'TeamleaderApiError';
  }
}

/** files.download hands out presigned S3 URLs on this host. */
const DOWNLOAD_STORAGE_HOSTS = ['teamleader.s3.eu-west-1.amazonaws.com'];

export class TeamleaderClient {
  private config: TeamleaderConfig;
  private lastRateLimit?: RateLimitInfo;

  constructor(config: TeamleaderConfig) {
    this.config = TeamleaderConfigSchema.parse(config);
  }

  /**
   * Get the last rate limit information from API response headers
   */
  getRateLimitInfo(): RateLimitInfo | undefined {
    return this.lastRateLimit;
  }

  /**
   * POST with backoff on 429. Teamleader counts requests per access token,
   * so a burst from one colleague waits for its own window. After the last
   * retry the 429 surfaces as a TeamleaderApiError with a readable message.
   */
  private async send(fetchFn: typeof fetch, url: string, body: string | undefined): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.config.accessToken}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body,
      });

      if (response.status !== 429) {
        return response;
      }

      const retryAfter = Number(response.headers.get('Retry-After'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, RATE_LIMIT_MAX_WAIT_MS)
        : RATE_LIMIT_BASE_WAIT_MS * 2 ** attempt;

      if (attempt >= RATE_LIMIT_RETRIES) {
        const seconds = Math.ceil(waitMs / 1000);
        throw new TeamleaderApiError(
          `Teamleader rate limit reached for your company: the limit applies to this integration for the whole Teamleader account, shared by all colleagues. Wait about ${seconds} seconds and try again, and avoid many calls in a row.`,
          429,
          []
        );
      }

      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  /**
   * Make an API request to Teamleader Focus
   */
  async request<T>(endpoint: string, body?: Record<string, unknown>): Promise<ApiResponse<T>> {
    const url = `${this.config.baseUrl}/${endpoint}`;
    const fetchFn = this.config.fetch || fetch;

    const response = await this.send(fetchFn, url, body ? JSON.stringify(body) : undefined);

    // Parse rate limit headers
    this.lastRateLimit = {
      limit: parseInt(response.headers.get('X-RateLimit-Limit') || '200'),
      remaining: parseInt(response.headers.get('X-RateLimit-Remaining') || '200'),
      reset: response.headers.get('X-RateLimit-Reset') || '',
    };

    // Handle empty responses (204 No Content for delete operations)
    const text = await response.text();
    const data = text ? JSON.parse(text) : {};

    if (!response.ok) {
      const apiError = data as ApiError;
      const errorMessage = apiError.errors?.[0]?.title || 'Unknown API error';
      throw new TeamleaderApiError(errorMessage, response.status, apiError.errors || []);
    }

    return data as ApiResponse<T>;
  }

  /**
   * Make a create request (returns type + id)
   */
  async create(endpoint: string, body: Record<string, unknown>): Promise<CreateResponse> {
    const url = `${this.config.baseUrl}/${endpoint}`;
    const fetchFn = this.config.fetch || fetch;

    const response = await this.send(fetchFn, url, JSON.stringify(body));

    // Parse rate limit headers
    this.lastRateLimit = {
      limit: parseInt(response.headers.get('X-RateLimit-Limit') || '200'),
      remaining: parseInt(response.headers.get('X-RateLimit-Remaining') || '200'),
      reset: response.headers.get('X-RateLimit-Reset') || '',
    };

    const data = await response.json();

    if (!response.ok) {
      const apiError = data as ApiError;
      const errorMessage = apiError.errors?.[0]?.title || 'Unknown API error';
      throw new TeamleaderApiError(errorMessage, response.status, apiError.errors || []);
    }

    return data as CreateResponse;
  }

  /**
   * Send raw bytes to a temporary upload location returned by files.upload.
   * Only Teamleader hosts are accepted so the bearer token never leaves Teamleader.
   */
  /**
   * Download a file from a files.download location (presigned, so no token is
   * sent). Host allowlisted, redirects refused, body capped at maxBytes.
   */
  async downloadFromLocation(location: string, maxBytes: number): Promise<Uint8Array> {
    const url = new URL(location);
    const host = url.hostname.toLowerCase();
    const allowed = host === 'teamleader.eu' || host.endsWith('.teamleader.eu') || DOWNLOAD_STORAGE_HOSTS.includes(host);
    if (url.protocol !== 'https:' || url.port !== '' || !allowed) {
      throw new Error(`Refusing to download from unexpected location host "${url.hostname}"`);
    }
    const fetchFn = this.config.fetch || fetch;
    const response = await fetchFn(url.toString(), { method: 'GET', redirect: 'error' });
    if (!response.ok) {
      throw new TeamleaderApiError(`File download failed with HTTP ${response.status}`, response.status, []);
    }
    const declared = Number(response.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`File is ${declared} bytes; the maximum is ${maxBytes} bytes`);
    }
    if (!response.body) {
      const buf = new Uint8Array(await response.arrayBuffer());
      if (buf.length > maxBytes) throw new Error(`File is larger than ${maxBytes} bytes`);
      return buf;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`File is larger than ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { out.set(c, offset); offset += c.length; }
    return out;
  }

  async uploadToLocation(location: string, bytes: Uint8Array): Promise<void> {
    const url = new URL(location);
    if (url.protocol !== 'https:' || !(url.hostname === 'teamleader.eu' || url.hostname.endsWith('.teamleader.eu'))) {
      throw new Error(`Refusing to upload to unexpected location host "${url.hostname}"`);
    }
    const fetchFn = this.config.fetch || fetch;

    const response = await fetchFn(url.toString(), {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.config.accessToken}`,
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
    });

    if (!response.ok) {
      const text = await response.text();
      let message = `File upload failed with HTTP ${response.status}`;
      let errors: ApiError['errors'] = [];
      try {
        const data = JSON.parse(text) as ApiError;
        errors = data.errors || [];
        if (errors[0]?.title) message = errors[0].title;
      } catch {
        // non-JSON error body
      }
      throw new TeamleaderApiError(message, response.status, errors);
    }
  }

  /**
   * Update the access token (after refresh)
   */
  setAccessToken(token: string): void {
    this.config.accessToken = token;
  }

  /**
   * Get the current access token
   */
  getAccessToken(): string {
    return this.config.accessToken;
  }
}
