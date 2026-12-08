"use client";

import { useEffect, useMemo, useState } from "react";
import { CloudOff, Plus } from "lucide-react";
import { cn, toISODate } from "@/lib/utils";
import {
  useLocalUserId,
  useRecurringTodos,
  useStorageAvailable,
  useTodos,
} from "@/lib/local/hooks";
import { materializeRecurringTodos } from "@/lib/local/recurring";
import type { TodoRecord } from "@/lib/local/types";
import { TodoList } from "./TodoList";
import { TodoTree } from "./TodoTree";
import { TodoEditDialog } from "./TodoEditDialog";
import { RecurringTodoList } from "./RecurringTodoList";
import { RecurringTodoDialog } from "./RecurringTodoDialog";

type View = "current" | "dated" | "blocked" | "low" | "repeat" | "tree";

const VIEWS: { key: View; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "dated", label: "Dated" },
  { key: "blocked", label: "Blocked" },
  { key: "low", label: "Low" },
  { key: "repeat", label: "Repeat" },
  { key: "tree", label: "All" },
];

// The chosen view sticks across tab switches (per device, like the draft).
const VIEW_KEY = "todo-view-v1";

function readView(): View {
  if (typeof window === "undefined") return "current";
  const v = window.localStorage.getItem(VIEW_KEY);
  return VIEWS.some((x) => x.key === v) ? (v as View) : "current";
}

export function TodosClient() {
  const userId = useLocalUserId();
  const todos = useTodos(userId);
  const recurringRules = useRecurringTodos(userId);
  const storageOk = useStorageAvailable();
  const [view, setView] = useState<View>(readView);
  // True while the header "+ Add" sheet (create mode) is open.
  const [adding, setAdding] = useState(false);
  const [addingRepeat, setAddingRepeat] = useState(false);
  // The todo whose edit sheet is open (null = closed). Held here, above the
  // lists, so the sheet stays open even when an edit moves the todo out of
  // the view it was opened from.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [today, setToday] = useState(() => toISODate(new Date()));

  // Refresh `today` on visibility/focus so an open tab rolls over at midnight,
  // and materialize any due recurring todos.
  useEffect(() => {
    const syncDate = () => {
      const next = toISODate(new Date());
      setToday((prev) => (prev === next ? prev : next));
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncDate();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", syncDate);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", syncDate);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    void materializeRecurringTodos(userId, today);
  }, [userId, today]);

  const sorted = useMemo(() => sortTodos(todos ?? []), [todos]);
  const byId = useMemo(
    () => new Map(sorted.map((t) => [t.id, t] as const)),
    [sorted],
  );
  const ruleById = useMemo(
    () => new Map((recurringRules ?? []).map((r) => [r.id, r] as const)),
    [recurringRules],
  );
  const openCount = sorted.filter((t) => !t.completed).length;
  const weekOut = toISODate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

  function chooseView(v: View) {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private mode etc. — the choice lasts for this visit.
    }
  }

  if (!userId) {
    return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  }

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-lg font-semibold tracking-tight">Todos</h1>
        {todos !== undefined && (
          <span className="text-sm text-[var(--muted)]">{openCount} open</span>
        )}
        <div className="order-2 flex w-full rounded-lg border border-[var(--border)] p-0.5 text-xs sm:order-none sm:ml-auto sm:w-auto">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              onClick={() => chooseView(v.key)}
              className={cn(
                // flex-1 spreads the labels evenly across the phone's
                // full-width strip (without it they crowd the left edge).
                "flex-1 rounded-md px-1.5 py-1 text-center transition-colors sm:flex-none sm:px-2",
                view === v.key
                  ? "bg-[var(--color-check-soft)] font-semibold text-[var(--color-check)]"
                  : "text-[var(--muted)]",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        {/* Phones: the tabs wrap to their own row below, and order keeps Add
            on the title line (ml-auto = far right). Desktop: tabs ml-auto,
            Add right beside them. */}
        <button
          onClick={() =>
            view === "repeat" ? setAddingRepeat(true) : setAdding(true)
          }
          className="order-1 ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--color-check)] px-2.5 text-xs font-semibold text-white sm:order-none sm:ml-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </header>

      {!storageOk && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-sm text-[var(--muted)]">
          <CloudOff className="h-4 w-4 shrink-0" />
          Offline storage is unavailable in this browser (private mode?) —
          changes can&rsquo;t be saved.
        </p>
      )}

      {todos === undefined ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : view === "repeat" ? (
        <RecurringTodoList
          userId={userId}
          rules={recurringRules ?? []}
          today={today}
          onEdit={setEditingRuleId}
        />
      ) : view === "tree" ? (
        <TodoTree todos={sorted} byId={byId} onEdit={setEditingId} />
      ) : (
        <TodoList
          todos={sorted}
          byId={byId}
          variant={view}
          today={today}
          weekOut={weekOut}
          onEdit={setEditingId}
        />
      )}

      {adding && (
        <TodoEditDialog
          userId={userId}
          todos={sorted}
          onClose={() => setAdding(false)}
        />
      )}

      {addingRepeat && (
        <RecurringTodoDialog
          userId={userId}
          onClose={() => setAddingRepeat(false)}
        />
      )}

      {editingId && (() => {
        const editing = sorted.find((t) => t.id === editingId);
        return editing ? (
          <TodoEditDialog
            userId={userId}
            todo={editing}
            todos={sorted}
            recurringRule={
              editing.recurringId ? ruleById.get(editing.recurringId) : undefined
            }
            onEditRecurring={setEditingRuleId}
            onClose={() => setEditingId(null)}
          />
        ) : null; // deleted mid-edit (another device) — just close
      })()}

      {editingRuleId && (() => {
        const rule = ruleById.get(editingRuleId);
        return rule ? (
          <RecurringTodoDialog
            userId={userId}
            rule={rule}
            onClose={() => setEditingRuleId(null)}
          />
        ) : null;
      })()}
    </div>
  );
}

/** Sort: open first; then within a section, rows never manually placed
 *  (sortOrder 0) by last modified (newest first), followed by manually placed
 *  rows (sortOrder > 0) in their pinned order. A drag renumbers the whole
 *  section, so a section is either recency-ordered or fully manual; rows
 *  fresh into a section (new, or moved by a date/priority/blocker/done
 *  change — those reset sortOrder) surface at the top either way. */
function sortTodos(todos: TodoRecord[]): TodoRecord[] {
  return [...todos].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const pinnedA = a.sortOrder > 0;
    const pinnedB = b.sortOrder > 0;
    if (pinnedA !== pinnedB) return pinnedA ? 1 : -1;
    if (pinnedA && a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return b.updatedAt - a.updatedAt;
  });
}
