/**
 * Scope registry — maps each MCP tool name to {group, mode}.
 *
 * Groups mirror config/mcp_oauth.php in the parent Laravel app:
 *   crm | billing | time | projects | notes_calls | custom_fields | files | admin
 *
 * Modes: 'read' (list / info / search) vs 'write' (create / update / delete /
 * tag / move / win / lose / book / send / register-payment / complete / etc).
 *
 * Token scopes follow `tl:<group>.<mode>`; write implies read.
 */

export type ToolGroup =
  | 'crm'
  | 'billing'
  | 'time'
  | 'projects'
  | 'notes_calls'
  | 'custom_fields'
  | 'files'
  | 'admin'
  | 'meta'; // tools always available regardless of scopes (e.g. migration helper)

export type ToolMode = 'read' | 'write';

export interface ToolTag {
  group: ToolGroup;
  mode: ToolMode;
}

/**
 * Single source of truth — keep aligned with the TOOLS array in server.ts.
 * Tools not listed here default to deny.
 */
export const TOOL_SCOPES: Record<string, ToolTag> = {
  // CRM — companies, contacts, deals, tags, deal phases, lost reasons
  teamleader_companies_list: { group: 'crm', mode: 'read' },
  teamleader_company_info: { group: 'crm', mode: 'read' },
  teamleader_company_create: { group: 'crm', mode: 'write' },
  teamleader_company_update: { group: 'crm', mode: 'write' },
  teamleader_company_delete: { group: 'crm', mode: 'write' },
  teamleader_company_tag: { group: 'crm', mode: 'write' },
  teamleader_company_untag: { group: 'crm', mode: 'write' },
  teamleader_contacts_list: { group: 'crm', mode: 'read' },
  teamleader_contact_info: { group: 'crm', mode: 'read' },
  teamleader_contact_create: { group: 'crm', mode: 'write' },
  teamleader_contact_update: { group: 'crm', mode: 'write' },
  teamleader_contact_tag: { group: 'crm', mode: 'write' },
  teamleader_contact_untag: { group: 'crm', mode: 'write' },
  teamleader_contact_delete: { group: 'crm', mode: 'write' },
  teamleader_contact_link_to_company: { group: 'crm', mode: 'write' },
  teamleader_deals_list: { group: 'crm', mode: 'read' },
  teamleader_deal_info: { group: 'crm', mode: 'read' },
  teamleader_deal_create: { group: 'crm', mode: 'write' },
  teamleader_deal_update: { group: 'crm', mode: 'write' },
  teamleader_deal_delete: { group: 'crm', mode: 'write' },
  teamleader_deal_move: { group: 'crm', mode: 'write' },
  teamleader_deal_win: { group: 'crm', mode: 'write' },
  teamleader_deal_lose: { group: 'crm', mode: 'write' },
  teamleader_deal_phases_list: { group: 'crm', mode: 'read' },
  teamleader_deal_pipelines_list: { group: 'crm', mode: 'read' },
  teamleader_deal_lost_reasons_list: { group: 'crm', mode: 'read' },
  teamleader_tags_list: { group: 'crm', mode: 'read' },
  teamleader_deal_sources_list: { group: 'crm', mode: 'read' },
  teamleader_activity_types_list: { group: 'crm', mode: 'read' },
  teamleader_call_outcomes_list: { group: 'crm', mode: 'read' },
  teamleader_work_types_list: { group: 'crm', mode: 'read' },
  teamleader_plannable_items_list: { group: 'projects', mode: 'read' },
  teamleader_reservations_list: { group: 'projects', mode: 'read' },
  teamleader_user_availability: { group: 'projects', mode: 'read' },
  teamleader_user_days_off_list: { group: 'projects', mode: 'read' },
  teamleader_closing_days_list: { group: 'projects', mode: 'read' },
  teamleader_day_off_types_list: { group: 'projects', mode: 'read' },

  // Billing — invoices, credit notes, quotations, products, tax rates, subscriptions
  teamleader_invoices_list: { group: 'billing', mode: 'read' },
  teamleader_invoice_info: { group: 'billing', mode: 'read' },
  teamleader_invoice_download: { group: 'billing', mode: 'read' },
  teamleader_invoice_draft: { group: 'billing', mode: 'write' },
  teamleader_invoice_update: { group: 'billing', mode: 'write' },
  teamleader_invoice_copy: { group: 'billing', mode: 'write' },
  teamleader_invoice_book: { group: 'billing', mode: 'write' },
  teamleader_invoice_delete: { group: 'billing', mode: 'write' },
  teamleader_invoice_register_payment: { group: 'billing', mode: 'write' },
  teamleader_invoice_send: { group: 'billing', mode: 'write' },
  teamleader_credit_notes_list: { group: 'billing', mode: 'read' },
  teamleader_credit_note_info: { group: 'billing', mode: 'read' },
  teamleader_credit_note_download: { group: 'billing', mode: 'read' },
  teamleader_quotations_list: { group: 'billing', mode: 'read' },
  teamleader_quotation_info: { group: 'billing', mode: 'read' },
  teamleader_quotation_download: { group: 'billing', mode: 'read' },
  teamleader_quotation_create: { group: 'billing', mode: 'write' },
  teamleader_quotation_update: { group: 'billing', mode: 'write' },
  teamleader_quotation_send: { group: 'billing', mode: 'write' },
  teamleader_quotation_accept: { group: 'billing', mode: 'write' },
  teamleader_quotation_delete: { group: 'billing', mode: 'write' },
  // Customer link for invoices, quotations and tickets. Billing: two of the
  // three types are billing documents and there is no tickets group.
  teamleader_cloud_url: { group: 'billing', mode: 'read' },
  teamleader_products_list: { group: 'billing', mode: 'read' },
  teamleader_product_info: { group: 'billing', mode: 'read' },
  teamleader_product_create: { group: 'billing', mode: 'write' },
  teamleader_product_update: { group: 'billing', mode: 'write' },
  teamleader_product_delete: { group: 'billing', mode: 'write' },
  teamleader_tax_rates_list: { group: 'billing', mode: 'read' },
  teamleader_subscriptions_list: { group: 'billing', mode: 'read' },
  teamleader_subscription_info: { group: 'billing', mode: 'read' },
  teamleader_subscription_create: { group: 'billing', mode: 'write' },
  teamleader_subscription_update: { group: 'billing', mode: 'write' },
  teamleader_subscription_deactivate: { group: 'billing', mode: 'write' },
  teamleader_expenses_list: { group: 'billing', mode: 'read' },

  // Time & calendar — events, timetracking, timers
  teamleader_events_list: { group: 'time', mode: 'read' },
  teamleader_event_info: { group: 'time', mode: 'read' },
  teamleader_event_create: { group: 'time', mode: 'write' },
  teamleader_event_update: { group: 'time', mode: 'write' },
  teamleader_event_cancel: { group: 'time', mode: 'write' },
  teamleader_timetracking_list: { group: 'time', mode: 'read' },
  teamleader_timetracking_info: { group: 'time', mode: 'read' },
  teamleader_timetracking_add: { group: 'time', mode: 'write' },
  teamleader_timetracking_update: { group: 'time', mode: 'write' },
  teamleader_timetracking_delete: { group: 'time', mode: 'write' },
  teamleader_timer_current: { group: 'time', mode: 'read' },
  teamleader_timer_start: { group: 'time', mode: 'write' },
  teamleader_timer_stop: { group: 'time', mode: 'write' },
  teamleader_timer_resume: { group: 'time', mode: 'write' },
  teamleader_timer_update: { group: 'time', mode: 'write' },

  // Meetings: customer meetings in the agenda, same group as calendar events
  teamleader_meetings_list: { group: 'time', mode: 'read' },
  teamleader_meeting_info: { group: 'time', mode: 'read' },
  teamleader_meeting_schedule: { group: 'time', mode: 'write' },
  teamleader_meeting_update: { group: 'time', mode: 'write' },
  teamleader_meeting_complete: { group: 'time', mode: 'write' },
  teamleader_meeting_delete: { group: 'time', mode: 'write' },
  teamleader_meeting_create_report: { group: 'time', mode: 'write' },
  teamleader_meeting_report_info: { group: 'time', mode: 'read' },
  // Deletes a file, so it needs files write, not only time write
  teamleader_meeting_report_update: { group: 'files', mode: 'write' },

  // Projects v2
  teamleader_projects_list: { group: 'projects', mode: 'read' },
  teamleader_project_info: { group: 'projects', mode: 'read' },
  teamleader_project_create: { group: 'projects', mode: 'write' },
  teamleader_project_update: { group: 'projects', mode: 'write' },
  teamleader_project_close: { group: 'projects', mode: 'write' },
  teamleader_project_reopen: { group: 'projects', mode: 'write' },
  teamleader_project_tasks_list: { group: 'projects', mode: 'read' },
  teamleader_project_task_info: { group: 'projects', mode: 'read' },
  teamleader_project_task_create: { group: 'projects', mode: 'write' },
  teamleader_project_task_update: { group: 'projects', mode: 'write' },

  // Standalone tasks (treated as time-mgmt context, not project tasks)
  teamleader_tasks_list: { group: 'time', mode: 'read' },
  teamleader_task_info: { group: 'time', mode: 'read' },
  teamleader_task_create: { group: 'time', mode: 'write' },
  teamleader_task_update: { group: 'time', mode: 'write' },
  teamleader_task_complete: { group: 'time', mode: 'write' },
  teamleader_task_reopen: { group: 'time', mode: 'write' },
  teamleader_task_delete: { group: 'time', mode: 'write' },

  // Notes, calls, email tracking
  teamleader_notes_list: { group: 'notes_calls', mode: 'read' },
  teamleader_note_create: { group: 'notes_calls', mode: 'write' },
  teamleader_note_update: { group: 'notes_calls', mode: 'write' },
  teamleader_note_delete: { group: 'notes_calls', mode: 'write' },
  teamleader_calls_list: { group: 'notes_calls', mode: 'read' },
  teamleader_call_info: { group: 'notes_calls', mode: 'read' },
  teamleader_call_create: { group: 'notes_calls', mode: 'write' },
  teamleader_call_update: { group: 'notes_calls', mode: 'write' },
  teamleader_call_complete: { group: 'notes_calls', mode: 'write' },
  teamleader_call_delete: { group: 'notes_calls', mode: 'write' },
  teamleader_emails_list: { group: 'notes_calls', mode: 'read' },
  teamleader_email_track: { group: 'notes_calls', mode: 'write' },

  // Custom fields
  teamleader_custom_fields_list: { group: 'custom_fields', mode: 'read' },
  teamleader_custom_field_info: { group: 'custom_fields', mode: 'read' },
  teamleader_custom_field_create: { group: 'custom_fields', mode: 'write' },

  // Files — attachments across companies, contacts, deals, invoices,
  // credit notes, products, projects and tickets. Own group: a token scoped
  // to CRM alone should not be able to pull invoice attachments.
  teamleader_files_list: { group: 'files', mode: 'read' },
  teamleader_file_info: { group: 'files', mode: 'read' },
  teamleader_file_download: { group: 'files', mode: 'read' },
  teamleader_file_upload: { group: 'files', mode: 'write' },
  teamleader_file_upload_link: { group: 'files', mode: 'write' },
  teamleader_file_delete: { group: 'files', mode: 'write' },

  // Admin / org
  teamleader_users_list: { group: 'admin', mode: 'read' },
  teamleader_user_info: { group: 'admin', mode: 'read' },
  teamleader_user_me: { group: 'admin', mode: 'read' },
  teamleader_teams_list: { group: 'admin', mode: 'read' },
  teamleader_departments_list: { group: 'admin', mode: 'read' },

  // SQL add-on (read-only mirror). Only listed when the tenant has the add-on active.
  teamleader_sql: { group: 'crm', mode: 'read' },
  teamleader_sql_schema: { group: 'crm', mode: 'read' },

  // Widgets (MCP Apps)
  teamleader_show_deal_pipeline_ui: { group: 'crm', mode: 'read' },
};

export function permits(
  tokenScopes: readonly string[],
  toolName: string,
): { ok: true } | { ok: false; reason: 'unknown_tool' | 'missing_scope'; needed?: string } {
  const tag = TOOL_SCOPES[toolName];
  if (!tag) return { ok: false, reason: 'unknown_tool' };

  if (tag.group === 'meta') return { ok: true };

  const needed = `tl:${tag.group}.${tag.mode}`;
  if (tokenScopes.includes(needed)) return { ok: true };
  // write implies read
  if (
    tag.mode === 'read' &&
    tokenScopes.includes(`tl:${tag.group}.write`)
  ) {
    return { ok: true };
  }
  return { ok: false, reason: 'missing_scope', needed };
}

/**
 * Filter a TOOLS array down to what the given scope set allows. Used for the
 * `tools/list` MCP response — the LLM only sees what it can actually call.
 */
export function filterToolsByScopes<T extends { name: string }>(
  tools: T[],
  tokenScopes: readonly string[],
  toolAllowlist: readonly string[] | null,
): T[] {
  return tools.filter((t) => {
    if (toolAllowlist && !toolAllowlist.includes(t.name)) return false;
    return permits(tokenScopes, t.name).ok;
  });
}

/**
 * Mode lookup, for the legacy UUID readonly phase: returns 'write' for any
 * tool that mutates Teamleader, so the HTTP server can refuse write calls on
 * legacy endpoints while UUID_DEPRECATION_PHASE is 'readonly'.
 */
export function toolMode(toolName: string): ToolMode | undefined {
  return TOOL_SCOPES[toolName]?.mode;
}
