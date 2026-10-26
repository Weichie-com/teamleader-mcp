/**
 * Date filters for list tools that Teamleader expects as full ISO 8601
 * datetimes with an offset (events.list, timeTracking.list).
 *
 * Clients often send a bare date ("2026-10-26"). That is taken as a day in
 * Belgian time: a lower bound becomes the start of that day, an upper bound
 * its last second. A datetime without offset gets the Europe/Brussels offset
 * of that moment. Anything else is refused with a validation error that does
 * not echo the value.
 */

import { z } from 'zod';

export const FILTER_TIME_ZONE = 'Europe/Brussels';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** Offset of `zone` at the given wall-clock time, as "+01:00". */
export function zoneOffset(year: number, month: number, day: number, hour = 0, minute = 0, zone = FILTER_TIME_ZONE): string {
  // Guess the instant as if the wall time were UTC, then read the zone's offset
  // at that instant. Off by one hour only inside the DST switch hour itself.
  const instant = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(name);
  return m ? `${m[1]}:${m[2] ?? '00'}` : '+00:00';
}

function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Normalise one filter value to ISO 8601 with offset, or return null when it
 * cannot be parsed. `bound` decides where a bare date lands in its day.
 */
export function normalizeDateTime(value: string, bound: 'start' | 'end'): string | null {
  const trimmed = value.trim();

  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const [y, mo, d] = dateOnly.slice(1).map(Number);
    if (!isRealDate(y, mo, d)) return null;
    const time = bound === 'start' ? '00:00:00' : '23:59:59';
    const [h, mi] = bound === 'start' ? [0, 0] : [23, 59];
    return `${trimmed}T${time}${zoneOffset(y, mo, d, h, mi)}`;
  }

  const dt = DATETIME.exec(trimmed);
  if (dt) {
    const [y, mo, d, h, mi] = dt.slice(1, 6).map(Number);
    const s = dt[6] ? Number(dt[6]) : 0;
    if (!isRealDate(y, mo, d) || h > 23 || mi > 59 || s > 59) return null;
    const base = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6] ?? '00'}`;
    const zone = dt[7];
    if (zone === 'Z') return `${base}+00:00`;
    return `${base}${zone ?? zoneOffset(y, mo, d, h, mi)}`;
  }

  return null;
}

/**
 * Zod field for a datetime filter. Parse failures become a normal Zod error,
 * which the server reports as InvalidParams (-32602).
 */
export function dateTimeFilter(field: string, bound: 'start' | 'end') {
  return z.string().transform((value, ctx) => {
    const normalized = normalizeDateTime(value, bound);
    if (normalized === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          `${field} must be a date (YYYY-MM-DD) or an ISO 8601 datetime, ` +
          `e.g. 2026-10-26 or 2026-10-26T09:00:00+01:00`,
      });
      return z.NEVER;
    }
    return normalized;
  });
}
