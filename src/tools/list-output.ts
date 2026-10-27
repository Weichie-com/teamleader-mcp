/**
 * Compact output and total count for every *_list tool.
 *
 * Teamleader only returns meta.matches when the request carries
 * `includes=pagination`. The docs list that for a few endpoints only, and an
 * unknown include can answer 400, so we ask for it on every *.list call and
 * remember per endpoint when Teamleader refuses it.
 */

import { TeamleaderApiError, type TeamleaderClient } from '../client/teamleader.js';

/** Endpoints that refused `includes=pagination` in this process. */
const paginationRefused = new Set<string>();

export function resetPaginationCache(): void {
  paginationRefused.clear();
}

export function isListTool(name: string): boolean {
  return name.endsWith('_list');
}

function isListEndpoint(endpoint: string): boolean {
  return /\.list[A-Za-z]*$/.test(endpoint) || endpoint.startsWith('userAvailability.');
}

function withPagination(body: Record<string, unknown> | undefined): Record<string, unknown> {
  const current = typeof body?.includes === 'string' ? body.includes : '';
  if (current.split(',').includes('pagination')) return body ?? {};
  return { ...(body ?? {}), includes: current ? `${current},pagination` : 'pagination' };
}

/**
 * Is this 400 about the include itself? Any other 400 (a bad filter value, an
 * unknown id) must not mark the endpoint for every tenant in this process.
 */
function refusesInclude(error: TeamleaderApiError): boolean {
  const texts = [error.message, ...(error.errors ?? []).map((e: any) => `${e?.title ?? ''} ${e?.detail ?? ''}`)];
  return texts.some((t) => /includ/i.test(t));
}

/**
 * A client that adds `includes=pagination` to list endpoints. On a 400 about
 * the include it retries once with the original body and stops asking for
 * that endpoint. Other 400s go back to the caller unchanged, without a retry.
 */
export function paginationClient(client: TeamleaderClient): TeamleaderClient {
  const request = async (endpoint: string, body?: Record<string, unknown>) => {
    if (!isListEndpoint(endpoint) || paginationRefused.has(endpoint)) {
      return client.request(endpoint, body);
    }
    try {
      return await client.request(endpoint, withPagination(body));
    } catch (error) {
      if (error instanceof TeamleaderApiError && error.status === 400 && refusesInclude(error)) {
        paginationRefused.add(endpoint);
        return client.request(endpoint, body);
      }
      throw error;
    }
  };
  return new Proxy(client, {
    get(target, prop) {
      if (prop === 'request') return request;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

type Row = Record<string, any>;

const ref = (v: any) => (v && typeof v === 'object' && v.id ? `${v.type ?? ''} ${v.id}`.trim() : undefined);
const minutes = (v: any) => (v && typeof v === 'object' && typeof v.value === 'number' ? `${v.value} ${v.unit ?? ''}`.trim() : undefined);
const money = (v: any) => {
  if (!v || typeof v !== 'object') return undefined;
  const m = v.tax_exclusive ?? v;
  return m && typeof m === 'object' && m.amount !== undefined ? `${m.amount} ${m.currency ?? ''}`.trim() : undefined;
};

/** The first value that is a non-empty string or a number; objects (like a time entry's subject) never become a label. */
const firstText = (...values: any[]) => values.find((v) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number');

/** DD/MM/YYYY from the date part of an ISO string, without a timezone shift. */
const dayMonthYear = (v: any) => {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : undefined;
};

/** Seconds as 1u30, 2u or 45min. */
const hoursMinutes = (seconds: number) => {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}u` : `${h}u${String(m).padStart(2, '0')}`;
};

/**
 * A time entry carries its duration as a number of seconds. The list only has
 * ids for the user and subject, so the label is the description (if any)
 * followed by the date and the duration.
 */
function timeEntryLabel(row: Row): string | undefined {
  if (typeof row.duration !== 'number' || (!row.started_at && !row.started_on)) return undefined;
  const when = [dayMonthYear(row.started_at) ?? dayMonthYear(row.started_on), hoursMinutes(row.duration)].filter(Boolean).join(', ');
  const description = typeof row.description === 'string' ? row.description.trim().split('\n')[0] : '';
  return description ? `${description.slice(0, 100)} (${when})` : when;
}

function label(row: Row): string {
  const timeEntry = timeEntryLabel(row);
  if (timeEntry) return timeEntry;
  const person = [row.first_name, row.last_name].filter(Boolean).join(' ');
  const invoicee = row.invoicee?.name ? `${row.status === 'draft' ? 'Draft' : 'No number'} for ${row.invoicee.name}` : undefined;
  return String(
    firstText(
      row.title, row.name, row.label, row.tag, person, row.invoice_number, row.credit_note_number, invoicee,
      row.subject, row.description, row.date, row.user?.id, row.id
    ) ?? '(item)'
  ).split('\n')[0].slice(0, 120);
}

/** One or two short lines per row: label, id and the fields that matter for scanning a list. */
export function compactRow(row: Row): string {
  const parts: string[] = [];
  const add = (key: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== '') parts.push(`${key}: ${value}`);
  };
  add('ref', row.reference ?? row.invoice_number);
  add('status', row.status ?? row.completion_status);
  add('email', row.emails?.[0]?.email ?? row.email);
  add('customer', ref(row.customer) ?? ref(row.lead?.customer) ?? ref(row.invoicee?.customer));
  add('subject', ref(row.subject) ?? ref(row.source) ?? ref(row.plannable_item));
  add('user', ref(row.user) ?? ref(row.assignee));
  add('date', row.date ?? row.invoice_date ?? row.due_on ?? row.due_date);
  add('start', row.starts_at ?? row.started_at ?? row.starts_on);
  add('end', row.ends_at ?? row.ended_at ?? row.ends_on);
  add('duration', minutes(row.duration) ?? minutes(row.total_duration));
  add('planned', minutes(row.planned_duration));
  add('unplanned', minutes(row.unplanned_duration));
  const a = row.availability;
  add('gross', minutes(a?.gross_time_available));
  add('net', minutes(a?.net_time_available));
  add('planned', minutes(a?.planned_time));
  add('unplanned', minutes(a?.unplanned_time));
  if (Array.isArray(row.availabilities)) {
    add('days', row.availabilities.map((d: Row) => `${d.date} net ${minutes(d.availability?.net_time_available) ?? '-'}, planned ${minutes(d.availability?.planned_time) ?? '-'}`).join('; '));
  }
  add('total', money(row.total) ?? money(row.estimated_value));
  add('type', row.leave_type ? ref(row.leave_type) : typeof row.type === 'string' ? row.type : undefined);
  const head = `- ${label(row)}${row.id ? ` (id ${row.id})` : ''}`;
  return parts.length ? `${head}\n  ${parts.join(' | ')}` : head;
}

/** Compact text for a Teamleader list response; anything that is not a list goes back as JSON. */
export function compactList(result: any): string {
  if (!result || !Array.isArray(result.data)) return JSON.stringify(result, null, 2);
  const rows: Row[] = result.data;
  const total = result.meta?.matches;
  const page = result.meta?.page;
  const pageText = page ? ` (page ${page.number}, size ${page.size})` : '';
  const header = typeof total === 'number'
    ? `${total} match(es) in total; showing ${rows.length}${pageText}. Use full=true for raw JSON.`
    : `Showing ${rows.length} item(s)${pageText}; Teamleader gives no total for this list. Use full=true for raw JSON.`;
  const extra = Object.keys(result).filter((k) => !['data', 'meta', 'included'].includes(k));
  const notes = extra.map((k) => `${k}: ${typeof result[k] === 'string' ? result[k] : JSON.stringify(result[k])}`);
  return [header, ...notes, ...rows.map(compactRow)].join('\n');
}

/** Turn the JSON text of a list tool result into compact text. Text that is not JSON stays as it is. */
export function compactToolResult<T extends { content: Array<{ type: string; text?: string }>; isError?: boolean }>(result: T): T {
  if (result.isError || result.content?.length !== 1 || typeof result.content[0].text !== 'string') return result;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.content[0].text);
  } catch {
    return result;
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as any).data)) return result;
  return { ...result, content: [{ type: 'text', text: compactList(parsed) }] };
}

export const FULL_PROPERTY = {
  type: 'boolean',
  description: 'Return the raw Teamleader JSON. Default false: a compact summary of one or two lines per item plus the total number of matches when Teamleader reports it.',
};
