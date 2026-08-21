// lib/reports.ts

/**
 * Date handling for reports.
 *
 * The business runs on East Africa Time. The server may not. Every
 * "today" and every daily bucket in here is Nairobi's, not UTC's —
 * otherwise the owner's Monday total quietly includes three hours
 * of Sunday evening.
 */

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

export type Granularity = "day" | "week" | "month";

export type DateRange = {
  from: Date;
  to: Date;
  label: string;
};

/** Midnight in Nairobi, expressed as a UTC instant. */
export function startOfNairobiDay(date = new Date()): Date {
  const shifted = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - NAIROBI_OFFSET_MS);
}

export function endOfNairobiDay(date = new Date()): Date {
  const start = startOfNairobiDay(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/** "2026-08-21" for a given instant, in Nairobi terms. */
export function nairobiDateKey(date: Date): string {
  const shifted = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Resolves ?period=today|week|month|year or explicit ?from=&to=.
 * Explicit dates win when both are present.
 */
export function resolveRange(searchParams: URLSearchParams): DateRange {
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (from || to) {
    return {
      from: from ? startOfNairobiDay(new Date(from)) : new Date(0),
      to: to ? endOfNairobiDay(new Date(to)) : endOfNairobiDay(),
      label: "Custom range",
    };
  }

  const period = searchParams.get("period") ?? "today";
  const now = new Date();

  switch (period) {
    case "week": {
      // Rolling 7 days including today — a car wash's week isn't
      // calendar-aligned, and "last 7 days" is what gets asked for.
      const start = startOfNairobiDay(
        new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000)
      );
      return { from: start, to: endOfNairobiDay(now), label: "Last 7 days" };
    }

    case "month": {
      const start = startOfNairobiDay(
        new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000)
      );
      return { from: start, to: endOfNairobiDay(now), label: "Last 30 days" };
    }

    case "year": {
      const shifted = new Date(now.getTime() + NAIROBI_OFFSET_MS);
      const jan = new Date(
        Date.UTC(shifted.getUTCFullYear(), 0, 1) - NAIROBI_OFFSET_MS
      );
      return { from: jan, to: endOfNairobiDay(now), label: "This year" };
    }

    case "yesterday": {
      const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      return {
        from: startOfNairobiDay(yesterday),
        to: endOfNairobiDay(yesterday),
        label: "Yesterday",
      };
    }

    default:
      return {
        from: startOfNairobiDay(now),
        to: endOfNairobiDay(now),
        label: "Today",
      };
  }
}

/** Bucket key for grouping: day, ISO week, or month. */
export function bucketKey(date: Date, granularity: Granularity): string {
  const key = nairobiDateKey(date);

  if (granularity === "day") return key;
  if (granularity === "month") return key.slice(0, 7);

  // Week: label by the Monday it belongs to
  const shifted = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  const weekday = (shifted.getUTCDay() + 6) % 7; // Mon = 0
  const monday = new Date(shifted.getTime() - weekday * 24 * 60 * 60 * 1000);
  return monday.toISOString().slice(0, 10);
}

/**
 * Every bucket in the range, including empty ones. A chart that
 * silently skips a zero-revenue day tells a comforting lie.
 */
export function emptyBuckets(
  range: DateRange,
  granularity: Granularity
): string[] {
  const keys: string[] = [];
  const step = 24 * 60 * 60 * 1000;

  let cursor = range.from.getTime();
  const end = range.to.getTime();
  const seen = new Set<string>();

  while (cursor <= end) {
    const key = bucketKey(new Date(cursor), granularity);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
    cursor += step;
  }

  return keys;
}

export function money(value: unknown): string {
  return Number(value ?? 0).toFixed(2);
}