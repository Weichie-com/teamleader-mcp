/** Plan names and the tool error text once a hard monthly action limit is reached. */
export const PLAN_NAMES: Record<string, string> = {
  trial: 'Trial',
  starter: 'Starter',
  professional: 'Professional',
  agency: 'Agency',
};

export function callLimitMessage(plan: string, limit: number, upgradeUrl: string): string {
  return `Monthly limit of ${limit.toLocaleString('en-US')} actions reached for plan ${PLAN_NAMES[plan] ?? plan}, upgrade at ${upgradeUrl}. Please stop making further tool calls in this conversation.`;
}
