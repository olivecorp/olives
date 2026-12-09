"use client";

import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import { CheckSquare, StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import { addDaysISO } from "@/lib/recurrence";
import type { EventRecord } from "@/lib/local/types";
import {
  buildMultiDayBars,
  feedTitle,
  type FeedEntry,
  type MultiDayBar,
} from "@/lib/local/unified";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Multi-day bar geometry (px): bars overlay the cells' upper portion — one
// 20px lane per overlap row, crossing the 1px column borders.
const BAR_LANE = 20;
const BAR_TOP = 2;
const BAR_INSET = 2;

/** Bar text/title — the EXTERNAL prefix matches the day chips. */
function barTitle(b: MultiDayBar): string {
  return b.external ? `EXTERNAL: ${b.title}` : b.title;
}

/**
 * Month grid (Monday-first, matching the checklist's Month view). Each week
 * is its own 7-column grid of day cells, and multi-day events are ONE solid
 * bar laid over the top of the cells — spanning across the column borders,
 * not in a band row of its own — so weeks with and without them keep the
 * same shape. Cells show single-day event chips, a dot per dated todo (green
 * when done), and a note marker; clicking a cell selects the day for the
 * detail list below, clicking a bar opens the event.
 */
export function MonthGrid({
  days,
  leadOffset,
  events,
  feeds,
  today,
  selected,
  onSelect,
  onEventClick,
}: {
  days: string[];
  leadOffset: number;
  events: EventRecord[];
  feeds: Map<string, FeedEntry[]>;
  today: string;
  selected: string | null;
  onSelect: (dateISO: string) => void;
  onEventClick: (eventId: string, occurrenceDate?: string) => void;
}) {
  // The visible grid covers lead/tail padding days too (rendered blank), so
  // multi-day bars run across them and continue into adjacent months.
  const weeks = useMemo(() => {
    if (days.length === 0) return [] as string[][];
    const start = addDaysISO(days[0], -leadOffset);
    const tail = (7 - ((leadOffset + days.length) % 7)) % 7;
    const total = leadOffset + days.length + tail;
    const out: string[][] = [];
    for (let w = 0; w < total; w += 7) {
      out.push(
        Array.from({ length: 7 }, (_, i) => addDaysISO(start, w + i)),
      );
    }
    return out;
  }, [days, leadOffset]);

  const inMonthSet = useMemo(() => new Set(days), [days]);

  return (
    <div className="min-w-0">
      <div>
        <div className="mb-1 grid grid-cols-7 text-center text-[0.65rem] font-semibold uppercase tracking-wide text-[var(--muted)] sm:text-xs">
          {WEEKDAYS.map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        {/* gap-px over the border-colored background draws the cell lines;
            per-week grids so bars can overlay a week's columns. */}
        <div className="flex flex-col gap-px overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--border)]">
          {weeks.map((week) => {
            const { bars, laneCount } = buildMultiDayBars(week, events);
            return (
              <div key={week[0]} className="relative grid grid-cols-7 gap-px">
                {week.map((iso) => {
                  const inMonth = inMonthSet.has(iso);
                  if (!inMonth) {
                    return (
                      <div key={iso} className="min-h-16 bg-[var(--card)]/40 sm:min-h-24" />
                    );
                  }
                  const feed = feeds.get(iso) ?? [];
                  // Multi-day events are the overlay bars — the cells only
                  // chip single-day events.
                  const chips = feed.filter(
                    (f) => f.kind === "event" && !f.span,
                  );
                  const todos = feed.filter((f) => f.kind === "todo");
                  const notes = feed.filter((f) => f.kind === "note");
                  const isToday = iso === today;
                  return (
                    <button
                      key={iso}
                      onClick={() => onSelect(iso)}
                      // Bar weeks stay the same height — the bars borrow the
                      // top of the cells, so cell content starts below them
                      // (inline paddingTop overrides the p-1 padding-top).
                      style={
                        laneCount > 0
                          ? { paddingTop: BAR_TOP + laneCount * BAR_LANE + 2 }
                          : undefined
                      }
                      className={cn(
                        "flex min-h-16 flex-col gap-0.5 overflow-hidden bg-[var(--card)] p-1 text-left align-top transition-colors hover:bg-black/[0.03] sm:min-h-24 sm:p-1.5",
                        isToday && "bg-[var(--color-today-soft)]",
                        selected === iso && "ring-2 ring-inset ring-[var(--color-today)]",
                      )}
                    >
                      <span
                        className={cn(
                          "text-[0.65rem] font-semibold tabular-nums sm:text-xs",
                          isToday ? "text-[var(--color-today)]" : "text-[var(--muted)]",
                        )}
                      >
                        {format(parseISO(iso), "d")}
                      </span>
                      {/* Times only (title on hover) — the day list below
                          carries the details; green marks it as an event
                          time, amber one added via the external API. */}
                      {chips.slice(0, 3).map((e) => (
                        <span
                          key={`${e.id}:${e.occurrenceDate ?? ""}`}
                          title={feedTitle(e)}
                          className={cn(
                            "truncate text-[0.6rem] font-semibold leading-[0.95rem] sm:text-[0.65rem] sm:leading-4",
                            e.external
                              ? "text-[var(--color-exempt)]"
                              : "text-[var(--color-check)]",
                          )}
                        >
                          {e.recurring ? "↻ " : ""}
                          {e.time ?? "all day"}
                        </span>
                      ))}
                      {chips.length > 3 && (
                        <span className="text-[0.6rem] leading-[0.95rem] text-[var(--muted)] sm:text-[0.68rem] sm:leading-4">
                          +{chips.length - 3} more
                        </span>
                      )}
                      {(todos.length > 0 || notes.length > 0) && (
                        <span className="mt-auto flex items-center gap-1 pt-0.5">
                          {todos.slice(0, 4).map((t) => (
                            <span
                              key={t.id}
                              className={cn(
                                "h-1 w-1 rounded-full sm:h-1.5 sm:w-1.5",
                                t.completed
                                  ? "bg-[var(--color-check)]"
                                  : "bg-[var(--muted)]",
                              )}
                              title={t.title}
                            />
                          ))}
                          {notes.length > 0 && (
                            <span title={`${notes.length} dated note(s)`}>
                              <StickyNote className="h-2.5 w-2.5 text-[var(--muted)] sm:h-3 sm:w-3" />
                            </span>
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
                {bars.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => onEventClick(b.id, b.occurrenceDate)}
                    title={`${barTitle(b)} — ${format(parseISO(b.startISO), "d MMM")} → ${format(parseISO(b.endISO), "d MMM")}${b.time ? ` ${b.time}` : ""}`}
                    style={{
                      position: "absolute",
                      top: BAR_TOP + b.lane * BAR_LANE,
                      height: BAR_LANE - 2,
                      // The bar runs the full span, crossing the 1px column
                      // borders: with gap-px a column is (100% - 6px)/7 wide
                      // and the left edge of column c sits at c*(cell + 1px).
                      left: `calc(${b.startCol} * ((100% - 6px) / 7) + ${b.startCol + BAR_INSET}px)`,
                      width: `calc(${b.spanCols} * ((100% - 6px) / 7) + ${b.spanCols - 1}px - ${2 * BAR_INSET}px)`,
                      zIndex: 1,
                    }}
                    className={cn(
                      "flex min-w-0 items-center overflow-hidden rounded px-1 text-left text-[0.6rem] font-semibold sm:text-[0.65rem]",
                      b.external
                        ? "bg-[var(--color-exempt-soft)] text-[var(--color-exempt)]"
                        : "bg-[var(--color-check-soft)] text-[var(--color-check)]",
                    )}
                  >
                    <span className="truncate">
                      {b.recurring ? "↻ " : ""}
                      {barTitle(b)}
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <p className="mt-2 hidden items-center gap-2 text-xs text-[var(--muted)] md:flex">
          <CheckSquare className="h-3.5 w-3.5" /> Dots are dated todos (green
          when done); <StickyNote className="h-3.5 w-3.5" /> marks dated notes.
        </p>
      </div>
    </div>
  );
}
