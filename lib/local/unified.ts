import { addDaysISO, diffDaysISO, matchesRecurrence } from "../recurrence";
import type { EventRecord, NoteRecord, TodoRecord } from "./types";

// Unified calendar feed: events + dated todos + dated notes side by side.
// Pure functions only — the calendar views live-query the data and call these.

export type FeedKind = "event" | "todo" | "note";

export interface FeedEntry {
  kind: FeedKind;
  id: string;
  title: string;
  /** Display time "HH:MM", or null for all-day / no-time items. */
  time: string | null;
  allDay: boolean;
  startMin: number | null;
  endMin?: number | null;
  /** Present when an event spans multiple days (1-based day index + total days). */
  span?: { day: number; total: number };
  /** Occurrence start date ("YYYY-MM-DD") for events (used when skipping a recurring occurrence). */
  occurrenceDate?: string;
  /** True when the event comes from a recurring rule. */
  recurring?: boolean;
  /** Todos only. */
  completed?: boolean;
  /** Events only: added via the external API (/api/v1/external/events). */
  external?: boolean;
}

/** Display title — external events carry an "EXTERNAL: " prefix (after the
 *  time, wherever one shows) so their provenance is visible at a glance. */
export function feedTitle(f: FeedEntry): string {
  return f.external ? `EXTERNAL: ${f.title}` : f.title;
}

export interface UnifiedData {
  events: EventRecord[];
  todos: TodoRecord[];
  notes: NoteRecord[];
}

function minutesLabel(min: number | null): string | null {
  if (min === null) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const SORT_END = 10_000; // after any real minute (0–1439)
const MAX_MULTI_DAY_SPAN = 90;

function pushEventForDay(
  entries: FeedEntry[],
  e: EventRecord,
  dateISO: string,
  occStart: string,
  durationDays: number,
  recurring: boolean,
) {
  const total = durationDays + 1;
  const day = diffDaysISO(occStart, dateISO) + 1;
  const span = total > 1 ? { day, total } : undefined;

  let allDay = e.allDay;
  let startMin: number | null = e.allDay ? null : (e.startMin ?? null);
  let endMin: number | null = e.allDay ? null : (e.endMin ?? null);
  let time: string | null = e.allDay ? null : minutesLabel(e.startMin);

  if (!e.allDay && total > 1) {
    if (day === 1) {
      startMin = e.startMin ?? 0;
      endMin = 1440;
      time = minutesLabel(startMin);
    } else if (day < total) {
      allDay = true;
      startMin = null;
      endMin = null;
      time = null;
    } else {
      startMin = 0;
      endMin = e.endMin ?? 1440;
      time = `→${minutesLabel(endMin) ?? "24:00"}`;
    }
  }

  entries.push({
    kind: "event",
    id: e.id,
    title: e.title || "(untitled event)",
    time,
    allDay,
    startMin,
    endMin,
    span,
    occurrenceDate: occStart,
    recurring,
    external: e.source === "external",
  });
}

/** One day's entries, all-day first then by start time, then by kind. */
export function buildDayFeed(dateISO: string, data: UnifiedData): FeedEntry[] {
  const entries: FeedEntry[] = [];

  for (const e of data.events) {
    if (e.deleted) continue;
    const duration =
      e.endDate && e.endDate > e.date
        ? Math.min(diffDaysISO(e.date, e.endDate), MAX_MULTI_DAY_SPAN)
        : 0;

    if (!e.recurrence) {
      const endISO = duration > 0 ? addDaysISO(e.date, duration) : e.date;
      if (dateISO >= e.date && dateISO <= endISO) {
        pushEventForDay(entries, e, dateISO, e.date, duration, false);
      }
      continue;
    }

    const excluded = e.excludedDates?.length ? new Set(e.excludedDates) : null;
    for (let offset = 0; offset <= duration; offset++) {
      const occStart = offset === 0 ? dateISO : addDaysISO(dateISO, -offset);
      if (excluded?.has(occStart)) continue;
      if (matchesRecurrence(e.recurrence, e.date, occStart)) {
        pushEventForDay(entries, e, dateISO, occStart, duration, true);
      }
    }
  }

  for (const t of data.todos) {
    if (t.deleted || t.date !== dateISO) continue;
    entries.push({
      kind: "todo",
      id: t.id,
      title: t.text || "(untitled todo)",
      time: null,
      allDay: true, // todos are day-scoped, rendered like all-day items
      startMin: null,
      completed: t.completed,
    });
  }
  for (const n of data.notes) {
    if (n.deleted || n.date !== dateISO) continue;
    entries.push({
      kind: "note",
      id: n.id,
      title: n.title || "(untitled note)",
      time: null,
      allDay: true,
      startMin: null,
    });
  }

  entries.sort((a, b) => {
    const ka = a.allDay ? -1 : (a.startMin ?? SORT_END);
    const kb = b.allDay ? -1 : (b.startMin ?? SORT_END);
    if (ka !== kb) return ka - kb;
    return a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title);
  });
  return entries;
}

/** Feeds for every day in [fromISO, toISO] inclusive — Map may miss empty days. */
export function buildRangeFeeds(
  fromISO: string,
  toISO: string,
  data: UnifiedData,
): Map<string, FeedEntry[]> {
  const out = new Map<string, FeedEntry[]>();
  let cur = fromISO;
  // Hard cap guards against a corrupt range looping forever.
  for (let i = 0; i < 400 && cur <= toISO; i++) {
    const feed = buildDayFeed(cur, data);
    if (feed.length > 0) out.set(cur, feed);
    cur = addDaysISO(cur, 1);
  }
  return out;
}
