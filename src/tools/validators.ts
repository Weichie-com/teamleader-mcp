/**
 * Shared Zod validators for document tools (quotations, invoices, subscriptions).
 *
 * Teamleader answers bad input with a bare 400, so these checks run before the
 * call and give the model a message that names the field, the value and the fix.
 */

import { z } from 'zod';

const FIXED_AMOUNT_HINT = 'Teamleader has no fixed-amount discount: for a fixed amount off, lower the unit_price or add a separate line with a negative unit_price.';

// Teamleader only accepts percentage discounts (0 to 100), on lines and on
// the document itself.
export const PercentageSchema = (label: string) =>
  z.number().refine((value) => Number.isFinite(value) && value >= 0 && value <= 100, (value) => ({
    message: `${label} value must be a percentage between 0 and 100, got ${value}. ${FIXED_AMOUNT_HINT}`,
  }));

// Line discount, the same shape on quotations, invoices and subscriptions.
export const LineDiscountSchema = z.object({
  value: PercentageSchema('Line discount'),
  type: z.enum(['percentage'], {
    errorMap: () => ({ message: `Line discount type must be "percentage". ${FIXED_AMOUNT_HINT}` }),
  }),
});

// Document-level discount (CommercialDiscount in the Teamleader docs).
export const CommercialDiscountSchema = (document: 'Quotation' | 'Invoice') =>
  z.object({
    description: z.string().optional(),
    type: z.enum(['percentage'], {
      errorMap: () => ({ message: `${document} discount type must be "percentage", Teamleader does not support fixed-amount discounts. For a fixed amount off, add a line with a negative unit_price.` }),
    }),
    value: PercentageSchema(`${document} discount`),
  });

const isCalendarDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Teamleader wants a calendar date ("2026-11-29"), not a duration like "P30D",
// a timestamp or an impossible date like 2026-02-30.
export const IsoDateSchema = (field: string, options: { nullable?: boolean } = {}) =>
  z.string().refine(isCalendarDate, (value) => ({
    message: `${field} must be a date in YYYY-MM-DD format (e.g. "2026-11-29")${options.nullable ? ' or null' : ''}, got "${value}". Durations like "P30D" are not accepted: compute the date yourself.`,
  }));

type JsonSchemaNode = {
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode;
  required?: string[];
};

// Follows a zod issue path through the tool's JSON input schema, so we can
// tell the model which keys are allowed at that spot.
export function schemaNodeAt(schema: unknown, path: Array<string | number>): JsonSchemaNode | undefined {
  let node = schema as JsonSchemaNode | undefined;
  for (const segment of path) {
    if (!node) return undefined;
    if (typeof segment === 'number') node = node.items;
    else if (node.properties?.[segment]) node = node.properties[segment];
    else if (node.items?.properties?.[segment]) node = node.items.properties[segment];
    else return undefined;
  }
  return node;
}

export function allowedKeysAt(schema: unknown, path: Array<string | number>): string[] | undefined {
  const node = schemaNodeAt(schema, path);
  return node?.properties ? Object.keys(node.properties) : undefined;
}

export interface FormatZodErrorOptions {
  /** JSON input schema of the tool, used to list allowed keys. */
  inputSchema?: unknown;
}

// Turns a ZodError into the text the model sees. Every issue names its field
// path ("input" when the whole argument object is meant), and unrecognized
// keys come with the list of keys that are allowed at that level, so the
// model can fix the call instead of retrying blindly.
export function formatZodError(error: z.ZodError, options: FormatZodErrorOptions = {}): string {
  return error.errors
    .map((issue) => {
      const path = issue.path.join('.');
      const label = path || 'input';
      if (issue.code === 'unrecognized_keys') {
        const keys = issue.keys.map((key) => `'${key}'`).join(', ');
        const allowed = allowedKeysAt(options.inputSchema, issue.path);
        const where = path ? ` in ${path}` : '';
        const hint = allowed
          ? `Allowed keys${where}: ${allowed.join(', ') || '(none)'}.`
          : 'Remove them and retry.';
        return `${label}: unrecognized key(s) ${keys}. ${hint}`;
      }
      let message = issue.message;
      if (issue.code === 'invalid_type' && issue.received === 'undefined') {
        message = `Required (expected ${issue.expected})`;
      }
      if (path && message.startsWith(path)) return message;
      return `${label}: ${message}`;
    })
    .join('; ');
}
