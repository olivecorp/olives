"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarOff, Copy, Repeat, Trash2, X } from "lucide-react";
import { addDaysISO, diffDaysISO, type RecurrenceRule } from "@/lib/recurrence";
import {
  createEvent,
  deleteEvent,
  duplicateEvent,
  skipEventOccurrence,
  updateEvent,
} from "@/lib/local/mutations";
import type { EventRecord } from "@/lib/local/types";
import { RecurrencePicker } from "@/components/RecurrencePicker";

/** What the parent opens the dialog with. */
export interface DialogState {
  eventId?: string; // editing an existing event
  date: string; // prefilled day
  startMin?: number | null; // prefilled slot (week-view click)
  occurrenceDate?: string; // clicked occurrence start date for recurring events
}

function minToHHMM(min: number | null): string {
  if (min === null || min < 0) return "";
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

function hhmmToMin(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Create/edit event overlay: title, start/end dates, all-day or start/end time, location, repeat. */
export function EventDialog({
  state,
  event,
  userId,
  onClose,
}: {
  state: DialogState;
  event: EventRecord | undefined; // resolved when state.eventId is set
  userId: string;
  onClose: () => void;
}) {
  const editing = !!state.eventId;
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(event?.date ?? state.date);
  const [endDate, setEndDate] = useState(
    event?.endDate && event.endDate > (event?.date ?? state.date)
      ? event.endDate
      : "",
  );
  const [allDay, setAllDay] = useState(
    event?.allDay ?? (state.startMin === null || state.startMin === undefined),
  );
  const [start, setStart] = useState(
    minToHHMM(event?.startMin ?? state.startMin ?? null) || "09:00",
  );
  const [end, setEnd] = useState(
    minToHHMM(
      event?.endMin ??
        (state.startMin != null ? state.startMin + 60 : null),
    ) || "10:00",
  );
  const [location, setLocation] = useState(event?.location ?? "");
  const [recurrence, setRecurrence] = useState<RecurrenceRule | null>(
    event?.recurrence ?? null,
  );
  const [showRepeat, setShowRepeat] = useState(!!event?.recurrence);

  // Escape closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const spanDays =
    endDate && endDate > date ? diffDaysISO(date, endDate) + 1 : 1;

  function changeStartDate(nextDate: string) {
    if (!nextDate) return;
    if (endDate && endDate > date) {
      const dur = diffDaysISO(date, endDate);
      setEndDate(addDaysISO(nextDate, dur));
    }
    setDate(nextDate);
  }

  function save() {
    const startMin = allDay ? null : hhmmToMin(start);
    let endMin = allDay ? null : hhmmToMin(end);
    if (
      spanDays === 1 &&
      startMin !== null &&
      (endMin === null || endMin <= startMin)
    ) {
      endMin = startMin + 60;
    }
    const normalizedEndDate = endDate && endDate > date ? endDate : null;
    if (editing) {
      void updateEvent(state.eventId!, {
        title: title.trim(),
        date,
        endDate: normalizedEndDate,
        allDay,
        startMin,
        endMin,
        location: location.trim() || null,
        recurrence,
      });
    } else {
      void createEvent(userId, {
        title: title.trim() || "(untitled event)",
        date,
        endDate: normalizedEndDate,
        allDay,
        startMin,
        endMin,
        location: location.trim() || null,
        recurrence,
      });
    }
    onClose(); // instant — the write is local
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-[min(28rem,94vw)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {editing ? "Edit event" : "New event"}
          </h2>
          {editing && event && event.source === "external" && (
            <span className="rounded bg-[var(--color-exempt-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-exempt)]">
              External · added via API
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            autoFocus
            className="h-9 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm outline-none focus:border-[var(--color-check)]"
          />
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => changeStartDate(e.target.value)}
              className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm"
            />
            <label className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2 text-sm text-[var(--muted)]">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
              />
              All day
            </label>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[var(--muted)]">
              End date
            </span>
            <input
              type="date"
              min={date}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              title="Optional end date for multi-day events"
              className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm"
            />
            {spanDays > 1 && (
              <span className="shrink-0 rounded bg-[var(--color-check-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-check)] tabular-nums">
                {spanDays} days
              </span>
            )}
            {endDate && (
              <button
                type="button"
                onClick={() => setEndDate("")}
                aria-label="Clear end date"
                title="Single-day event"
                className="text-[var(--muted)] hover:text-[var(--color-nocheck)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {!allDay && (
            <div className="flex items-center gap-2 text-sm">
              <input
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2"
              />
              <span className="text-[var(--muted)]">→</span>
              <input
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2"
              />
            </div>
          )}
          <input
            value={location ?? ""}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location (optional)"
            className="h-9 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm outline-none focus:border-[var(--color-check)]"
          />

          {!showRepeat ? (
            <button
              type="button"
              onClick={() => setShowRepeat(true)}
              className="inline-flex h-8 items-center gap-1.5 self-start rounded-lg border border-[var(--border)] px-2.5 text-xs text-[var(--muted)] hover:bg-black/5"
            >
              <Repeat className="h-3.5 w-3.5" />
              Add repeat
            </button>
          ) : (
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Repeat
              </span>
              <RecurrencePicker
                value={recurrence}
                anchorDate={date}
                onChange={setRecurrence}
              />
            </div>
          )}

          {editing && event?.recurrence && state.occurrenceDate && (
            <button
              type="button"
              onClick={() => {
                void skipEventOccurrence(state.eventId!, state.occurrenceDate!);
                onClose();
              }}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-xs text-[var(--muted)] hover:bg-black/5 hover:text-[var(--color-nocheck)]"
            >
              <CalendarOff className="h-3.5 w-3.5" />
              Skip occurrence on {format(parseISO(state.occurrenceDate), "d MMM yyyy")}
            </button>
          )}

          <div className="mt-2 flex items-center gap-2">
            <button
              onClick={save}
              className="h-9 flex-1 rounded-lg bg-[var(--color-check)] text-sm font-semibold text-white"
            >
              Save
            </button>
            {editing && (
              <>
                <button
                  onClick={() => {
                    void duplicateEvent(state.eventId!);
                    onClose();
                  }}
                  title="Duplicate to next day"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--muted)] hover:bg-black/5"
                >
                  <Copy className="h-4 w-4" />
                </button>
                <button
                  onClick={() => {
                    void deleteEvent(state.eventId!);
                    onClose();
                  }}
                  title={event?.recurrence ? "Delete series" : "Delete"}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-[var(--color-nocheck)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
