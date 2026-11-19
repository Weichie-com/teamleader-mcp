import { z } from 'zod';
import type { TeamleaderClient } from '../client/teamleader.js';

export const CLOUD_URL_TYPES = ['invoice', 'quotation', 'ticket'] as const;
export type CloudUrlType = (typeof CLOUD_URL_TYPES)[number];

const cloudUrlArgs = z
  .object({
    type: z.enum(CLOUD_URL_TYPES),
    id: z.string().uuid(),
  })
  .strict();

export interface CloudUrlResult {
  type: CloudUrlType;
  id: string;
  url: string;
}

/**
 * Public customer link (Teamleader cloud platform, CloudSign for quotations)
 * for an invoice, quotation or ticket, via POST /cloudPlatforms.url.
 */
export async function getCloudUrl(
  client: TeamleaderClient,
  args: unknown
): Promise<CloudUrlResult> {
  const { type, id } = cloudUrlArgs.parse(args);
  const response = await client.request<{ url: string }>('cloudPlatforms.url', { type, id });
  return { type, id, url: response.data.url };
}
