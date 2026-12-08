"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, Trash2, X } from "lucide-react";
import { cn, toISODate } from "@/lib/utils";
import type { RecurrenceRule } from "@/lib/recurrence";
import {
  createRecurringTodo,
  deleteRecurringTodo,
  updateRecurringTodo,
} from "@/lib/local/mutations";
import { materializeRecurringTodos } from "@/lib/local/recurring";
import type { RecurringTodoRecord } from "@/lib/local/types";
import { RecurrencePicker } from "@/components/RecurrencePicker";

const PRIORITIES = [
  { value: null, label: "None" },
  { value: "high", label: "High" },
  { value: "external", label: "External" },
  { value: "low", label: "Low" },
] as const;

const DEFAULT_RULE: RecurrenceRule = { freq: "daily", interval: 1 };

/**
 * Create/edit dialog for a recurring todo rule (template).
 * Saves on Done/Add, then runs materializeRecurringTodos so a rule due
 * today immediately appears in the todo list (unless already present).
 */
export function RecurringTodoDialog({
  userId,
  rule,
  onClose,
}: {
  userId: string;
  rule?: RecurringTodoRecord;
  onClose: () => void;
}) {
  const today = toISODate(new Date());
  const [text, setText] = useState(rule?.text ?? "");
  const [startDate, setStartDate] = useState(rule?.startDate ?? today);
  const [priority, setPriority] = useState<"high" | "low" | "external" | null>(
    rule?.priority ?? null,
  );
  const [recurrence, setRecurrence] = useState<RecurrenceRule>(
    rule?.recurrence ?? DEFAULT_RULE,
  );
  const [assignDate, setAssignDate] = useState(rule?.assignDate ?? true);
  const [skipIfOpen, setSkipIfOpen] = useState(rule?.skipIfOpen ?? true);
  const [paused, setPaused] = useState(rule?.paused ?? false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
    if (!window.matchMedia("(pointer: coarse)").matches) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save() {
    const trimmed = text.trim();
    if (!trimmed) {
      onClose();
      return;
    }
    if (rule) {
      await updateRecurringTodo(rule.id, {
        text: trimmed,
        startDate,
        priority,
        recurrence,
        assignDate,
        skipIfOpen,
        paused,
      });
    } else {
      await createRecurringTodo(userId, {
        text: trimmed,
        startDate,
        priority,
        recurrence,
        assignDate,
        skipIfOpen,
        paused,
      });
    }
    if (!paused) void materializeRecurringTodos(userId);
    onClose();
  }

  function remove() {
    if (!rule) return;
    if (
      window.confirm(
        "Delete this recurring rule? Existing todos already created will stay.",
      )
    ) {
      onClose();
      void deleteRecurringTodo(rule.id);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={rule ? "Edit recurring todo" : "New recurring todo"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-xl sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            {rule ? "Edit recurring todo" : "New recurring todo"}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-[var(--muted)] hover:text-[var(--color-nocheck)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <textarea
          ref={textRef}
          value={text}
          rows={1}
          onChange={(e) => {
            setText(e.target.value);
            const el = e.currentTarget;
            el.style.height = "0px";
            el.style.height = `${el.scrollHeight}px`;
          }}
          placeholder="e.g. Pay bills, Do posture exercises…"
          className="min-h-9 w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm outline-none focus:border-[var(--color-check)]"
        />

        <div className="mt-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Starts
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => e.target.value && setStartDate(e.target.value)}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-sm text-[var(--muted)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Repeat
            </span>
            <RecurrencePicker
              value={recurrence}
              anchorDate={startDate}
              onChange={(next) => next && setRecurrence(next)}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Priority
            </span>
            <div
              className="flex rounded-lg border border-[var(--border)] p-0.5 text-xs"
              role="radiogroup"
              aria-label="Priority"
            >
              {PRIORITIES.map((p) => {
                const active = priority === p.value;
                return (
                  <button
                    key={p.label}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPriority(p.value)}
                    className={cn(
                      "rounded-md px-2.5 py-1 transition-colors",
                      active
                        ? p.value === "high"
                          ? "bg-[var(--color-nocheck-soft)] font-semibold text-[var(--color-nocheck)]"
                          : p.value === "external"
                            ? "bg-[var(--color-exempt-soft)] font-semibold text-[var(--color-exempt)]"
                            : "bg-black/5 font-semibold"
                        : "text-[var(--muted)] hover:bg-black/5",
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={skipIfOpen}
                onChange={(e) => setSkipIfOpen(e.target.checked)}
              />
              <span>Skip adding if an uncompleted copy is already present</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={assignDate}
                onChange={(e) => setAssignDate(e.target.checked)}
              />
              <span>Set due date on each added todo</span>
            </label>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {rule && (
              <>
                <button
                  type="button"
                  onClick={remove}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm text-[var(--muted)] hover:bg-black/5 hover:text-[var(--color-nocheck)]"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setPaused((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--muted)] hover:bg-black/5"
                >
                  {paused ? (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </>
                  )}
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!text.trim()}
            className="h-9 rounded-lg bg-[var(--color-check)] px-4 text-sm font-semibold text-white transition-opacity disabled:opacity-40"
          >
            {rule ? "Save" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
