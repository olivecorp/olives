"use client";

import { format, parseISO } from "date-fns";
import { Pause, Play, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatRecurrence,
  nextOccurrenceOnOrAfter,
} from "@/lib/recurrence";
import { updateRecurringTodo } from "@/lib/local/mutations";
import { materializeRecurringTodos } from "@/lib/local/recurring";
import type { RecurringTodoRecord } from "@/lib/local/types";

/**
 * List of recurring todo rules shown under the "Repeat" tab on /todos.
 * Active rules sort before paused ones; tapping a row opens RecurringTodoDialog.
 */
export function RecurringTodoList({
  userId,
  rules,
  today,
  onEdit,
}: {
  userId: string;
  rules: RecurringTodoRecord[];
  today: string;
  onEdit: (id: string) => void;
}) {
  if (rules.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No recurring todos yet — tap + Add to schedule one (e.g. every day, 25th
        of each month, or month end − 1 day).
      </p>
    );
  }

  const sorted = [...rules].sort((a, b) => {
    if (a.paused !== b.paused) return a.paused ? 1 : -1;
    return b.updatedAt - a.updatedAt;
  });

  return (
    <ul className="divide-y divide-[var(--border)]">
      {sorted.map((r) => {
        const next = r.paused
          ? null
          : nextOccurrenceOnOrAfter(r.recurrence, r.startDate, today);
        return (
          <li key={r.id} className="flex items-start gap-2.5 py-2">
            <button
              type="button"
              onClick={async () => {
                const nextPaused = !r.paused;
                await updateRecurringTodo(r.id, { paused: nextPaused });
                if (!nextPaused) void materializeRecurringTodos(userId, today);
              }}
              title={r.paused ? "Resume rule" : "Pause rule"}
              aria-label={r.paused ? "Resume rule" : "Pause rule"}
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border)] transition-colors hover:bg-black/5",
                r.paused
                  ? "text-[var(--muted)]"
                  : "text-[var(--color-check)]",
              )}
            >
              {r.paused ? (
                <Play className="h-3.5 w-3.5" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onEdit(r.id)}
              className={cn(
                "flex min-w-0 flex-1 flex-col gap-0.5 text-left",
                r.paused && "opacity-60",
              )}
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {r.text || "(untitled)"}
                </span>
                {r.priority === "high" && (
                  <span className="rounded bg-[var(--color-nocheck-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-nocheck)]">
                    High
                  </span>
                )}
                {r.priority === "external" && (
                  <span className="rounded bg-[var(--color-exempt-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-exempt)]">
                    External
                  </span>
                )}
                {r.priority === "low" && (
                  <span className="rounded bg-black/5 px-1.5 py-0.5 text-xs font-medium text-[var(--muted)]">
                    Low
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <Repeat className="h-3 w-3" />
                  {formatRecurrence(r.recurrence, r.startDate)}
                </span>
                {r.paused ? (
                  <span className="rounded bg-black/5 px-1.5 py-0.5 font-medium">
                    Paused
                  </span>
                ) : next ? (
                  <span>Next: {format(parseISO(next), "d MMM")}</span>
                ) : null}
                {r.skipIfOpen && <span>· skip if open</span>}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
