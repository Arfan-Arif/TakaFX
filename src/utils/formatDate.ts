const MONTHS = [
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
] as const;

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function expandYear(yearStr: string): number {
  const num = Number.parseInt(yearStr, 10);
  if (yearStr.length === 2) {
    return 2000 + num;
  }
  return num;
}

function formatParts(day: number, monthIndex: number, year: number): string | null {
  if (
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(monthIndex) ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2100
  ) {
    return null;
  }
  const dd = String(day).padStart(2, '0');
  const mmm = MONTHS[monthIndex];
  return `${dd} ${mmm} ${year}`;
}

function parseDateParts(
  raw: string | null | undefined
): { day: number; monthIndex: number; year: number } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^unavailable$/i.test(trimmed)) {
    return null;
  }

  // Strip optional leading weekday (e.g. "Thursday, December 03, 2026")
  const cleaned = trimmed
    .replace(
      /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*,?\s*/i,
      ''
    )
    .replace(/[_]/g, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. DD[- /]Month[- /]YY(YY)  e.g. "3/Dec/26", "03 December 2026", "3-Dec-26"
  const dmyText = cleaned.match(/^(\d{1,2})[\s/-]+([A-Za-z]+)[\s/-]+(\d{2,4})$/);
  if (dmyText) {
    const day = Number.parseInt(dmyText[1], 10);
    const monthIndex = MONTH_MAP[dmyText[2].toLowerCase()];
    const year = expandYear(dmyText[3]);
    if (monthIndex !== undefined) {
      return formatParts(day, monthIndex, year) ? { day, monthIndex, year } : null;
    }
  }

  // 2. Month DD YYYY  e.g. "December 3 2026", "Dec 03 2026"
  const mdyText = cleaned.match(/^([A-Za-z]+)[\s/-]+(\d{1,2})[\s/-]+(\d{2,4})$/);
  if (mdyText) {
    const monthIndex = MONTH_MAP[mdyText[1].toLowerCase()];
    const day = Number.parseInt(mdyText[2], 10);
    const year = expandYear(mdyText[3]);
    if (monthIndex !== undefined) {
      return formatParts(day, monthIndex, year) ? { day, monthIndex, year } : null;
    }
  }

  // 3. YYYY-MM-DD  e.g. "2026-12-03"
  const iso = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    const year = Number.parseInt(iso[1], 10);
    const monthIndex = Number.parseInt(iso[2], 10) - 1;
    const day = Number.parseInt(iso[3], 10);
    return formatParts(day, monthIndex, year) ? { day, monthIndex, year } : null;
  }

  // 4. DD-MM-YYYY or DD/MM/YYYY
  const dmyNum = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyNum) {
    const day = Number.parseInt(dmyNum[1], 10);
    const monthIndex = Number.parseInt(dmyNum[2], 10) - 1;
    const year = expandYear(dmyNum[3]);
    return formatParts(day, monthIndex, year) ? { day, monthIndex, year } : null;
  }

  return null;
}

/**
 * Normalizes varied bank circular date strings (e.g. "3/Dec/26",
 * "Thursday, December 03, 2026", "3-Dec-26", "December 3, 2026")
 * into a single consistent format: "DD MMM YYYY" (e.g. "03 Dec 2026").
 */
export function normalizeDateLabel(raw: string | null | undefined): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  if (!trimmed || /^unavailable$/i.test(trimmed)) {
    return trimmed || '—';
  }
  const parts = parseDateParts(trimmed);
  if (!parts) return trimmed;
  return formatParts(parts.day, parts.monthIndex, parts.year) ?? trimmed;
}

/**
 * Converts a bank date label or ISO string into canonical "YYYY-MM-DD".
 */
export function toIsoDateKey(raw: string | null | undefined): string | null {
  const parts = parseDateParts(raw);
  if (!parts) return null;
  const mm = String(parts.monthIndex + 1).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${parts.year}-${mm}-${dd}`;
}

/**
 * Returns today's calendar date in Asia/Dhaka (UTC+6) as "YYYY-MM-DD".
 */
export function getDhakaTodayIso(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Shifts an ISO date string ("YYYY-MM-DD") by deltaDays using UTC calendar arithmetic.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const ms = Date.UTC(
    Number.parseInt(m[1], 10),
    Number.parseInt(m[2], 10) - 1,
    Number.parseInt(m[3], 10) + deltaDays
  );
  return new Date(ms).toISOString().slice(0, 10);
}
