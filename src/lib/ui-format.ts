/**
 * Pure presentation formatters for dates, timestamps, city/route titles,
 * and shared UI styling constants. Keeps developer formats out of rendered UI.
 */

const UPPERCASE_TOKENS = new Set([
  'AC',
  'VIP',
  'EV',
  'ISBT',
  'NH',
  'GPS',
  'USB',
  'UPI',
  'GST',
  'PNR',
  'GDS',
  'POS',
  'B2B',
  'D2C',
  'KA',
  'MH',
  'MP',
  'DL',
  'RJ',
  'UP',
  'GJ',
  'TN',
  'AP',
  'TS',
]);

const LOWERCASE_CONNECTORS = new Set(['of', 'and', 'at', 'near', 'via', 'in', 'on']);

const SHORT_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const DAY_MONTH_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const TIMESTAMP_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** Shared tag style reserved strictly for PNR codes and bus license plates. */
export const IDENTIFIER_TAG_CLASS =
  'inline-flex items-center rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide text-zinc-700';

/** Shared elevated whisper card surface matching #FAFAFA canvas. */
export const SURFACE_CARD_CLASS =
  'rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_12px_rgba(0,0,0,0.02)]';

/** Interactive hover transition for clickable / selectable cards. */
export const SURFACE_CARD_INTERACTIVE_CLASS =
  'rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_12px_rgba(0,0,0,0.02)] transition-[box-shadow,border-color] duration-200 hover:border-black/[0.1] hover:shadow-[0_2px_4px_rgba(0,0,0,0.05),0_8px_20px_rgba(0,0,0,0.04)]';

/** Converts YYYY-MM-DD strings into "Sat, 12 Dec" or "Today · 12 Dec". */
export function formatDisplayDate(
  dateStr: string | null | undefined,
  todayDateStr?: string | null,
): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return trimmed;
  }

  if (todayDateStr && trimmed === todayDateStr.trim()) {
    return `Today · ${DAY_MONTH_FMT.format(utc)}`;
  }

  return SHORT_DATE_FMT.format(utc);
}

/** Converts Date or ISO timestamps into clean "12 Dec, 2:30 pm" labels. */
export function formatDisplayTimestamp(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  return TIMESTAMP_FMT.format(d);
}

/** Auto Title-Case helper for city names, stops, points, driver names, and titles. */
export function toDisplayTitle(value: string | null | undefined): string {
  if (!value) return '';
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) return '';

  const words = normalized.split(' ');
  return words
    .map((word, idx) => {
      // Preserve patterns like "2+1", "2x2", or strings containing numbers with letters cleanly
      if (/^\d+\+\d+$/.test(word) || /^\d+x\d+$/i.test(word)) {
        return word.toLowerCase();
      }
      return word
        .split('-')
        .map((segment) => {
          const upper = segment.toUpperCase();
          if (UPPERCASE_TOKENS.has(upper)) {
            return upper;
          }
          const lower = segment.toLowerCase();
          if (idx > 0 && idx < words.length - 1 && LOWERCASE_CONNECTORS.has(lower)) {
            return lower;
          }
          // Preserve explicit camel/mixed casing like "McDowell" if already intentional? No, Title Case word:
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join('-');
    })
    .join(' ');
}

/** Formats an origin and destination into "Indore → Guna". */
export function formatCityPair(
  originCity: string | null | undefined,
  destinationCity: string | null | undefined,
): string {
  const from = toDisplayTitle(originCity);
  const to = toDisplayTitle(destinationCity);
  if (from && to) return `${from} → ${to}`;
  return from || to;
}

/**
 * Formats a route name into clean Title Case and normalizes "to" / "->" / "-" city pairs
 * into a sleek "→" separator (e.g., "indore to guna" -> "Indore → Guna").
 */
export function formatRouteDisplay(
  routeName: string | null | undefined,
  originCity?: string | null,
  destinationCity?: string | null,
): string {
  if (originCity && destinationCity && !hasDistinctRouteSubtitle(routeName, originCity, destinationCity)) {
    return formatCityPair(originCity, destinationCity);
  }

  const raw = (routeName ?? '').trim();
  if (!raw) {
    return formatCityPair(originCity, destinationCity);
  }

  // Replace arrow patterns or standalone " to " between city chunks with " → "
  const parts = raw
    .split(/\s*(?:->|→|—|\bto\b)\s*/i)
    .map((part) => toDisplayTitle(part))
    .filter(Boolean);

  if (parts.length >= 2) {
    return parts.join(' → ');
  }

  return toDisplayTitle(raw);
}

function simplifyComparable(val: string): string {
  return val
    .toLowerCase()
    .replace(/\b(to|via)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Returns true only when `routeName` carries additional distinguishing info beyond
 * the plain "Origin -> Destination" city pair (prevents redundant duplicate lines).
 */
export function hasDistinctRouteSubtitle(
  routeName: string | null | undefined,
  originCity: string | null | undefined,
  destinationCity: string | null | undefined,
): boolean {
  if (!routeName || !originCity || !destinationCity) return false;
  const r = simplifyComparable(routeName);
  const pair = `${simplifyComparable(originCity)}${simplifyComparable(destinationCity)}`;
  return Boolean(r) && r !== pair;
}

/** Formats bus number plates consistently as uppercase compact strings. */
export function formatBusPlate(busNumber: string | null | undefined): string {
  if (!busNumber) return '';
  return busNumber.trim().toUpperCase();
}
