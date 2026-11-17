/**
 * Teamleader-API-style arguments on list tools.
 *
 * Our list tools take flat arguments (status, customer_type, page_size, ...),
 * but models that know the Teamleader API often send its request shape:
 * { filter: { status: [...], customer: { type, id } }, page: { size, number },
 * sort: [{ field, order }] }. The strict filter schemas rejected that with a
 * bare "Unrecognized key(s) in object: 'filter'", and the model kept retrying.
 *
 * normalizeListArgs() maps those nested objects onto the flat arguments the
 * tool already declares, and refuses unknown keys with a message that lists
 * what is allowed.
 */

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

type ToolProperties = Record<string, unknown>;

// Flat arguments that are not filters: they never come from inside "filter".
const NON_FILTER_KEYS = new Set(['full', 'page_size', 'page_number', 'sort_by', 'sort_order', 'filter', 'page', 'sort']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): McpError {
  return new McpError(ErrorCode.InvalidParams, `Validation error: ${message}`);
}

// Upper bound for a stringified filter, page or sort before we try to parse it.
export const MAX_JSON_ARG_LENGTH = 10 * 1024;

/**
 * Some clients (Claude Code among them) send arguments that are not in the
 * advertised schema as strings, so a filter object arrives as '{"status":["open"]}'.
 * Parse such a string once and hand the result to the regular checks below, so
 * a JSON array is still rejected for filter and page. Invalid JSON or a JSON
 * scalar stays a string and gets the same error as before.
 */
function parseJsonObjectString(name: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (value.length > MAX_JSON_ARG_LENGTH) {
    throw invalid(`${name}: JSON string is too long (${value.length} characters, max ${MAX_JSON_ARG_LENGTH}).`);
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'object' && parsed !== null) return parsed;
  } catch {
    // Fall through: the caller reports the original string.
  }
  return value;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Filter keys a list tool accepts inside "filter", taken from its JSON input schema. */
export function allowedFilterKeys(properties: ToolProperties): string[] {
  const keys = Object.keys(properties).filter((key) => !NON_FILTER_KEYS.has(key));
  if ('customer_type' in properties && 'customer_id' in properties) keys.push('customer');
  return keys;
}

function assign(target: Record<string, unknown>, key: string, value: unknown, source: string): void {
  if (key in target && !sameValue(target[key], value)) {
    throw invalid(`${source} conflicts with the top-level argument ${key}: give it only once.`);
  }
  target[key] = value;
}

/**
 * Returns the arguments with "filter", "page" and "sort" folded into the flat
 * arguments the tool declares. Tools that declare a "filter" property
 * themselves are left alone.
 */
export function normalizeListArgs(
  toolName: string,
  properties: ToolProperties | undefined,
  args: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!args || !properties) return args;
  const hasNested = ('filter' in args && !('filter' in properties))
    || ('page' in args && !('page' in properties) && 'page_size' in properties)
    || ('sort' in args && !('sort' in properties) && 'sort_by' in properties);
  if (!hasNested) return args;

  const { filter: rawFilter, page: rawPage, sort: rawSort, ...out } = args as Record<string, unknown>;
  const filter = 'filter' in properties ? rawFilter : parseJsonObjectString('filter', rawFilter);
  const page = 'page' in properties ? rawPage : parseJsonObjectString('page', rawPage);
  const sort = 'sort' in properties ? rawSort : parseJsonObjectString('sort', rawSort);
  // Keep any nested key the tool itself declares.
  if ('filter' in properties && filter !== undefined) out.filter = filter;
  if ('page' in properties && page !== undefined) out.page = page;
  if ('sort' in properties && sort !== undefined) out.sort = sort;

  if (filter !== undefined && !('filter' in properties)) {
    const allowed = allowedFilterKeys(properties);
    const allowedText = allowed.length ? allowed.join(', ') : '(none, this tool has no filters)';
    if (!isPlainObject(filter)) {
      throw invalid(`filter: expected an object or a JSON string of an object, got ${Array.isArray(filter) ? 'array' : typeof filter}. Allowed filter keys for ${toolName}: ${allowedText}. You can also pass them as top-level arguments.`);
    }
    const unknown = Object.keys(filter).filter((key) => !allowed.includes(key));
    if (unknown.length) {
      throw invalid(`filter: unrecognized key(s) ${unknown.map((key) => `'${key}'`).join(', ')} for ${toolName}. Allowed filter keys: ${allowedText}. You can also pass them as top-level arguments.`);
    }
    for (const [key, value] of Object.entries(filter)) {
      if (key === 'customer') {
        if (!isPlainObject(value) || typeof value.type !== 'string' || typeof value.id !== 'string') {
          throw invalid('filter.customer: expected { type: "contact" | "company", id: "<uuid>" }, or pass customer_type and customer_id as top-level arguments.');
        }
        assign(out, 'customer_type', value.type, 'filter.customer.type');
        assign(out, 'customer_id', value.id, 'filter.customer.id');
        continue;
      }
      assign(out, key, value, `filter.${key}`);
    }
  }

  if (page !== undefined && !('page' in properties) && 'page_size' in properties) {
    if (!isPlainObject(page) || Object.keys(page).some((key) => key !== 'size' && key !== 'number')) {
      throw invalid('page: expected { size, number } (an object or a JSON string of one), or pass page_size and page_number as top-level arguments.');
    }
    if (page.size !== undefined) assign(out, 'page_size', page.size, 'page.size');
    if (page.number !== undefined) assign(out, 'page_number', page.number, 'page.number');
  }

  if (sort !== undefined && !('sort' in properties) && 'sort_by' in properties) {
    const first = Array.isArray(sort) ? sort[0] : sort;
    if (Array.isArray(sort) && sort.length > 1) {
      throw invalid('sort: only one sort field is supported, pass sort_by and sort_order as top-level arguments.');
    }
    if (!isPlainObject(first) || typeof first.field !== 'string' || Object.keys(first).some((key) => key !== 'field' && key !== 'order')) {
      throw invalid('sort: expected [{ field, order }] (or a JSON string of it), or pass sort_by and sort_order as top-level arguments.');
    }
    assign(out, 'sort_by', first.field, 'sort.field');
    if (first.order !== undefined) assign(out, 'sort_order', first.order, 'sort.order');
  }

  return out;
}
