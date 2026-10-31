/** Plan names and the tool error texts once a tenant is blocked by its plan. */
export const PLAN_NAMES: Record<string, string> = {
  trial: 'Trial',
  starter: 'Starter',
  professional: 'Professional',
  agency: 'Agency',
};

// Shared tail of every block message. The block is checked again on every
// tool call, so Claude must not remember it as permanent: after an upgrade
// the next call simply works. Only an immediate retry loop is pointless.
const RETRY_HINT =
  'After an upgrade the next tool call works immediately, so it is fine to try again later in this conversation. Retrying right now without an upgrade will not help.';

export function callLimitMessage(plan: string, limit: number, upgradeUrl: string): string {
  return `Monthly limit of ${limit.toLocaleString('en-US')} actions reached for plan ${PLAN_NAMES[plan] ?? plan}. The user or a company admin can upgrade the plan at ${upgradeUrl}. ${RETRY_HINT}`;
}

export function trialExpiredMessage(upgradeUrl: string): string {
  return `The 14-day trial of Teamleader MCP has expired. The user or a company admin can choose a plan at ${upgradeUrl}. ${RETRY_HINT}`;
}

export type BlockReason = 'plan_limit' | 'trial_expired';

/** One row for the blocked_tool_calls table. */
export interface BlockedCall {
  tenantId: string;
  credentialId: string | null;
  userId: number | null;
  toolName: string | null;
  plan: string;
  reason: BlockReason;
  callLimit: number | null;
  callsUsed: number;
}

export function blockedCallParams(call: BlockedCall, now: Date = new Date()): (string | number | null)[] {
  const createdAt = now.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  return [
    call.tenantId,
    call.credentialId,
    call.userId,
    call.toolName ? call.toolName.slice(0, 255) : null,
    call.plan,
    call.reason,
    call.callLimit,
    call.callsUsed,
    createdAt,
  ];
}
