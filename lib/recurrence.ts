// Pure recurrence rule types, date math, and formatting helpers.
// Shared by client (calendar unified feed, recurring todo materializer, UI)
// and server (/api/cron/notify, /api/sync/push validation). Zero DOM or
// Node-only dependencies; all date math runs in UTC calendar days so DST
// transitions never shift a date.

export type RecurrenceFrequency =
  | "daily"
  | "weekly"
  | "monthly_day"
  | "monthly_end"
  | "yearly";

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  /** Repeat every N periods (>= 1). */
  interval: number;
  /** For "weekly": JS weekday indices 0 (Sun) .. 6 (Sat). Empty/omitted = anchor weekday. */
  weekdays?: number[];
  /** For "monthly_day": day of month 1..31 (clamped to month length). */
  monthDay?: number;
  /** For "monthly_end": days before month end (0 = last day, 1 = month end - 1 day, ...). */
  monthEndOffset?: number;
  /** Optional inclusive end date ("YYYY-MM-DD"). */
  until?: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function parseISOParts(iso: string): { y: number; m: number; d: number } {
  return {
    y: Number(iso.slice(0, 4)),
    m: Number(iso.slice(5, 7)),
    d: Number(iso.slice(8, 10)),
  };
}

export function formatISOParts(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function isoToUtcMs(iso: string): number {
  const { y, m, d } = parseISOParts(iso);
  return Date.UTC(y, m - 1, d);
}

export function addDaysISO(iso: string, delta: number): string {
  const dt = new Date(isoToUtcMs(iso) + delta * DAY_MS);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  return Math.round((isoToUtcMs(toISO) - isoToUtcMs(fromISO)) / DAY_MS);
}

export function weekdayOfISO(iso: string): number {
  return new Date(isoToUtcMs(iso)).getUTCDay();
}

/** Validate an unknown JSON value as a RecurrenceRule (used by /api/sync/push). */
export function isValidRecurrenceRule(v: unknown): v is RecurrenceRule {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  if (
    r.freq !== "daily" &&
    r.freq !== "weekly" &&
    r.freq !== "monthly_day" &&
    r.freq !== "monthly_end" &&
    r.freq !== "yearly"
  ) {
    return false;
  }
  if (typeof r.interval !== "number" || !Number.isInteger(r.interval) || r.interval < 1 || r.interval > 365) {
    return false;
  }
  if (r.weekdays !== undefined) {
    if (
      !Array.isArray(r.weekdays) ||
      r.weekdays.some((d) => typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 6)
    ) {
      return false;
    }
  }
  if (r.monthDay !== undefined) {
    if (typeof r.monthDay !== "number" || !Number.isInteger(r.monthDay) || r.monthDay < 1 || r.monthDay > 31) {
      return false;
    }
  }
  if (r.monthEndOffset !== undefined) {
    if (
      typeof r.monthEndOffset !== "number" ||
      !Number.isInteger(r.monthEndOffset) ||
      r.monthEndOffset < 0 ||
      r.monthEndOffset > 30
    ) {
      return false;
    }
  }
  if (r.until !== undefined && r.until !== null) {
    if (typeof r.until !== "string" || !ISO_DATE_RE.test(r.until)) return false;
  }
  return true;
}

/** True iff `targetISO` is a scheduled occurrence of `rule` anchored at `startISO`. */
export function matchesRecurrence(
  rule: RecurrenceRule,
  startISO: string,
  targetISO: string,
): boolean {
  if (targetISO < startISO) return false;
  if (rule.until && targetISO > rule.until) return false;
  const interval = Math.max(1, Math.floor(rule.interval || 1));

  switch (rule.freq) {
    case "daily":
      return diffDaysISO(startISO, targetISO) % interval === 0;

    case "weekly": {
      const days =
        rule.weekdays && rule.weekdays.length > 0
          ? rule.weekdays
          : [weekdayOfISO(startISO)];
      if (!days.includes(weekdayOfISO(targetISO))) return false;
      if (interval === 1) return true;
      const startMon = addDaysISO(startISO, -((weekdayOfISO(startISO) + 6) % 7));
      const targetMon = addDaysISO(targetISO, -((weekdayOfISO(targetISO) + 6) % 7));
      const weeks = Math.round(diffDaysISO(startMon, targetMon) / 7);
      return weeks % interval === 0;
    }

    case "monthly_day": {
      const s = parseISOParts(startISO);
      const t = parseISOParts(targetISO);
      const months = (t.y - s.y) * 12 + (t.m - s.m);
      if (months < 0 || months % interval !== 0) return false;
      const dim = daysInMonth(t.y, t.m);
      const want = Math.min(Math.max(1, rule.monthDay ?? s.d), dim);
      return t.d === want;
    }

    case "monthly_end": {
      const s = parseISOParts(startISO);
      const t = parseISOParts(targetISO);
      const months = (t.y - s.y) * 12 + (t.m - s.m);
      if (months < 0 || months % interval !== 0) return false;
      const dim = daysInMonth(t.y, t.m);
      const offset = Math.min(Math.max(0, rule.monthEndOffset ?? 0), dim - 1);
      return t.d === dim - offset;
    }

    case "yearly": {
      const s = parseISOParts(startISO);
      const t = parseISOParts(targetISO);
      const years = t.y - s.y;
      if (years < 0 || years % interval !== 0) return false;
      const dim = daysInMonth(t.y, t.m);
      return t.m === s.m && t.d === Math.min(s.d, dim);
    }
  }
}

/**
 * Latest occurrence in `[max(startISO, minISO), min(targetISO, until)]`, or null.
 * Used by the recurring todo materializer so missing a day catches up to the
 * most recent occurrence without spawning a pile of historical rows.
 */
export function latestOccurrenceOnOrBefore(
  rule: RecurrenceRule,
  startISO: string,
  targetISO: string,
  minISO?: string,
): string | null {
  const lower = minISO && minISO > startISO ? minISO : startISO;
  const upper = rule.until && rule.until < targetISO ? rule.until : targetISO;
  if (upper < lower) return null;

  const interval = Math.max(1, Math.floor(rule.interval || 1));

  if (rule.freq === "daily") {
    const diff = diffDaysISO(startISO, upper);
    const cand = addDaysISO(upper, -(diff % interval));
    return cand >= lower ? cand : null;
  }

  if (rule.freq === "weekly") {
    const maxScan = 7 * interval + 7;
    for (let i = 0; i <= maxScan; i++) {
      const cand = addDaysISO(upper, -i);
      if (cand < lower) return null;
      if (matchesRecurrence(rule, startISO, cand)) return cand;
    }
    return null;
  }

  if (rule.freq === "monthly_day" || rule.freq === "monthly_end") {
    const s = parseISOParts(startISO);
    const u = parseISOParts(upper);
    let months = (u.y - s.y) * 12 + (u.m - s.m);
    if (months < 0) return null;
    months -= months % interval;
    for (let step = 0; step < 3 && months >= 0; step++) {
      const totalMonths = s.y * 12 + (s.m - 1) + months;
      const y = Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      const dim = daysInMonth(y, m);
      const d =
        rule.freq === "monthly_day"
          ? Math.min(Math.max(1, rule.monthDay ?? s.d), dim)
          : dim - Math.min(Math.max(0, rule.monthEndOffset ?? 0), dim - 1);
      const cand = formatISOParts(y, m, d);
      if (cand <= upper) return cand >= lower ? cand : null;
      months -= interval;
    }
    return null;
  }

  // yearly
  const s = parseISOParts(startISO);
  const u = parseISOParts(upper);
  let years = u.y - s.y;
  if (years < 0) return null;
  years -= years % interval;
  for (let step = 0; step < 2 && years >= 0; step++) {
    const y = s.y + years;
    const dim = daysInMonth(y, s.m);
    const cand = formatISOParts(y, s.m, Math.min(s.d, dim));
    if (cand <= upper) return cand >= lower ? cand : null;
    years -= interval;
  }
  return null;
}

/** Next occurrence >= `fromISO` (capped at 4 years ahead), or null. */
export function nextOccurrenceOnOrAfter(
  rule: RecurrenceRule,
  startISO: string,
  fromISO: string,
): string | null {
  const lower = fromISO > startISO ? fromISO : startISO;
  if (rule.until && lower > rule.until) return null;

  const interval = Math.max(1, Math.floor(rule.interval || 1));

  if (rule.freq === "daily") {
    const diff = diffDaysISO(startISO, lower);
    const rem = diff % interval;
    const cand = rem === 0 ? lower : addDaysISO(lower, interval - rem);
    return !rule.until || cand <= rule.until ? cand : null;
  }

  if (rule.freq === "weekly") {
    const maxScan = 7 * interval + 7;
    for (let i = 0; i <= maxScan; i++) {
      const cand = addDaysISO(lower, i);
      if (rule.until && cand > rule.until) return null;
      if (matchesRecurrence(rule, startISO, cand)) return cand;
    }
    return null;
  }

  if (rule.freq === "monthly_day" || rule.freq === "monthly_end") {
    const s = parseISOParts(startISO);
    const l = parseISOParts(lower);
    let months = (l.y - s.y) * 12 + (l.m - s.m);
    const rem = months % interval;
    if (rem !== 0) months += interval - rem;
    for (let step = 0; step < 48; step++) {
      const totalMonths = s.y * 12 + (s.m - 1) + months;
      const y = Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      const dim = daysInMonth(y, m);
      const d =
        rule.freq === "monthly_day"
          ? Math.min(Math.max(1, rule.monthDay ?? s.d), dim)
          : dim - Math.min(Math.max(0, rule.monthEndOffset ?? 0), dim - 1);
      const cand = formatISOParts(y, m, d);
      if (rule.until && cand > rule.until) return null;
      if (cand >= lower) return cand;
      months += interval;
    }
    return null;
  }

  // yearly
  const s = parseISOParts(startISO);
  const l = parseISOParts(lower);
  let years = l.y - s.y;
  const rem = years % interval;
  if (rem !== 0) years += interval - rem;
  for (let step = 0; step < 10; step++) {
    const y = s.y + years;
    const dim = daysInMonth(y, s.m);
    const cand = formatISOParts(y, s.m, Math.min(s.d, dim));
    if (rule.until && cand > rule.until) return null;
    if (cand >= lower) return cand;
    years += interval;
  }
  return null;
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** Human-readable summary of a RecurrenceRule for badges and lists. */
export function formatRecurrence(
  rule: RecurrenceRule,
  anchorISO?: string,
): string {
  const n = Math.max(1, Math.floor(rule.interval || 1));
  switch (rule.freq) {
    case "daily":
      return n === 1 ? "Every day" : `Every ${n} days`;
    case "weekly": {
      const days =
        rule.weekdays && rule.weekdays.length > 0
          ? [...rule.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
          : anchorISO
            ? [weekdayOfISO(anchorISO)]
            : [];
      const dayLabel = days.map((d) => SHORT_DAYS[d]).join(", ");
      const prefix = n === 1 ? "Weekly" : `Every ${n} weeks`;
      return dayLabel ? `${prefix} · ${dayLabel}` : prefix;
    }
    case "monthly_day": {
      const day = rule.monthDay ?? (anchorISO ? parseISOParts(anchorISO).d : 1);
      const prefix = n === 1 ? "Monthly" : `Every ${n} months`;
      return `${prefix} · ${ordinal(day)}`;
    }
    case "monthly_end": {
      const off = rule.monthEndOffset ?? 0;
      const prefix = n === 1 ? "Monthly" : `Every ${n} months`;
      if (off === 0) return `${prefix} · Last day`;
      return `${prefix} · Month end − ${off} ${off === 1 ? "day" : "days"}`;
    }
    case "yearly":
      return n === 1 ? "Yearly" : `Every ${n} years`;
  }
}

/**
 * Deterministic UUID v4/v5-shaped identifier from (recurringId, occurrenceDate).
 * Guarantees two devices offline on the same day produce the exact same `id`
 * for a spawned todo so LWW sync never creates duplicates.
 */
export function deterministicTodoId(
  recurringId: string,
  occurrenceDate: string,
): string {
  const input = `olives-todo:${recurringId}:${occurrenceDate}`;
  const bytes = new Uint8Array(16);
  // Four independent 32-bit FNV-1a passes with distinct seeds -> 128 bits.
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let pass = 0; pass < 4; pass++) {
    let h = seeds[pass] >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + pass * 31;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    // Finalizer mix
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    bytes[pass * 4] = (h >>> 24) & 0xff;
    bytes[pass * 4 + 1] = (h >>> 16) & 0xff;
    bytes[pass * 4 + 2] = (h >>> 8) & 0xff;
    bytes[pass * 4 + 3] = h & 0xff;
  }
  // Set RFC 4122 version (5) and variant (10xx) bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
