const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Meta/Instagram JSON exports encode UTF-8 byte sequences as Latin-1 code points
 * (e.g. "\u00f0\u009f\u0098\u0082" instead of "😂").
 * This converts Latin-1 byte-strings back into proper UTF-8 strings while
 * leaving already-valid Unicode strings untouched.
 */
export function decodeMetaString(input: string): string {
  if (!input) return input;

  let needsCheck = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code > 255) {
      // Already contains non-Latin-1 Unicode characters (e.g. real emoji or CJK)
      return input;
    }
    if (code >= 0x80) {
      needsCheck = true;
    }
  }

  if (!needsCheck) {
    return input;
  }

  const bytes = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    bytes[i] = input.charCodeAt(i);
  }

  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return input;
  }
}

/**
 * Recursively decodes all string values inside a parsed JSON payload.
 */
export function decodeMetaPayload<T>(value: T): T {
  if (typeof value === 'string') {
    return decodeMetaString(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => decodeMetaPayload(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[decodeMetaString(key)] = decodeMetaPayload(val);
    }
    return out as T;
  }
  return value;
}

export function normalizeArchivePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

/**
 * Normalizes Instagram timestamps (either seconds or milliseconds since epoch) to ms.
 */
export function toMilliseconds(ts: number | undefined | null): number | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return null;
  }
  return ts < 1_000_000_000_000 ? ts * 1000 : ts;
}

export function formatLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatHumanDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatHourLabel(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  if (normalized === 0) return '12 AM';
  if (normalized === 12) return '12 PM';
  return normalized < 12 ? `${normalized} AM` : `${normalized - 12} PM`;
}

export const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
