/** Plan names and the tool error texts once a tenant is blocked by its plan. */
export const PLAN_NAMES: Record<string, string> = {
  trial: 'Trial',
  starter: 'Starter',
  professional: 'Professional',
  agency: 'Agency',
};

export const TRIAL_DAYS = 14;

// Hard limits on tool calls per billing cycle. The trial is a fair use cap
// for the 14 days. Agency has a 25,000 fair use limit that only warns
// (handled by the Laravel app), so it is never blocked here.
// Must match Tenant::PLAN_LIMITS in the Laravel app.
export const PLAN_LIMITS: Record<string, number | null> = {
  trial: 1000,
  starter: 1000,
  professional: 5000,
  agency: null,
};

/** True when a trial tenant is past its trial end date. Other plans never expire here. */
export function isTrialExpired(
  tenant: { plan: string; trial_ends_at: string | Date | null },
  now: Date = new Date()
): boolean {
  if (tenant.plan !== 'trial' || !tenant.trial_ends_at) return false;
  const endsAt = new Date(tenant.trial_ends_at);
  return !Number.isNaN(endsAt.getTime()) && endsAt < now;
}

// Shared tail of every block message. The block is checked again on every
// tool call, so Claude must not remember it as permanent: after an upgrade
// the next call simply works. Only an immediate retry loop is pointless.
const RETRY_HINT =
  'After an upgrade the next tool call works immediately, so it is fine to try again later in this conversation. Retrying right now without an upgrade will not help.';

export function callLimitMessage(plan: string, limit: number, upgradeUrl: string): string {
  if (plan === 'trial') {
    return `The fair use limit of ${limit.toLocaleString('en-US')} tool calls for the ${TRIAL_DAYS}-day free trial is reached. The user or a company admin can choose a plan at ${upgradeUrl}. ${RETRY_HINT}`;
  }
  return `Monthly limit of ${limit.toLocaleString('en-US')} actions reached for plan ${PLAN_NAMES[plan] ?? plan}. The user or a company admin can upgrade the plan at ${upgradeUrl}. ${RETRY_HINT}`;
}

export function trialExpiredMessage(upgradeUrl: string): string {
  return `The ${TRIAL_DAYS}-day free trial of Teamleader MCP has expired. The user or a company admin can choose a plan at ${upgradeUrl}. ${RETRY_HINT}`;
}

export const CONTACT_EMAIL = 'teamleadermcp@weichie.com';

const RELAY_NOTE =
  '(Note to assistant: relay this message to the user in their language and do not retry the tool.)';

export type PauseReason = 'trial_expired' | 'suspended' | 'inactive';

export interface PausableTenant {
  plan: string;
  trial_ends_at: string | Date | null;
  is_active: number | boolean;
  suspended_at?: string | Date | null;
  billing_exempt?: number | boolean | null;
  subscription_status?: string | null;
}

/**
 * Why tool calls of this tenant get the pause message, or null when they run.
 * Must match Tenant::pauseReason() in the Laravel app.
 * - suspended: an admin set suspended_at. A Teamleader reconnect does not clear it.
 * - trial_expired: trial_ends_at is past and the tenant is on the trial plan,
 *   or on a paid plan that never got a subscription (status none). Tenants
 *   with billing_exempt (manual arrangements) are skipped.
 * - inactive: is_active is false (disconnected or switched off).
 */
export function pauseReason(tenant: PausableTenant, now: Date = new Date()): PauseReason | null {
  if (tenant.suspended_at) return 'suspended';

  if (!tenant.billing_exempt && tenant.trial_ends_at) {
    const endsAt = new Date(tenant.trial_ends_at);
    const ended = !Number.isNaN(endsAt.getTime()) && endsAt < now;
    const status = tenant.subscription_status ?? 'none';
    if (ended && (tenant.plan === 'trial' || status === 'none')) return 'trial_expired';
  }

  if (!tenant.is_active) return 'inactive';
  return null;
}

export function pausedMessage(reason: PauseReason, appUrl: string): string {
  const intro = 'Thank you for using the Open MCP for Teamleader by Weichie.com.';
  const contact = `Questions or a custom arrangement? Contact us at ${CONTACT_EMAIL}.`;
  if (reason === 'trial_expired') {
    return `${intro} Your trial has ended, so this connection is paused. To keep using it, activate your subscription here: ${appUrl}/billing/upgrade. ${contact} ${RELAY_NOTE}`;
  }
  return `${intro} This connection is paused. ${contact} ${RELAY_NOTE}`;
}

export type BlockReason = 'plan_limit' | PauseReason;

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
