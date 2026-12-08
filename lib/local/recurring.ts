import { toISODate } from "../utils";
import {
  addDaysISO,
  deterministicTodoId,
  latestOccurrenceOnOrBefore,
} from "../recurrence";
import { getDb } from "./db";
import { nowMs } from "./id";
import { schedulePush } from "./sync";
import type { TodoRecord } from "./types";

// Earliest possible instant when local calendar date `occ` exists anywhere on
// Earth (UTC+14 midnight = UTC midnight minus 14h). Using this as the initial
// createdAt/updatedAt of auto-materialized todos guarantees two things:
//   1. Two devices offline on the same day produce identical deterministic rows.
//   2. Any real user edit (toggle/edit/delete at nowMs()) has a strictly newer
//      updatedAt and always wins LWW against another device's auto-spawn.
function deterministicSpawnMs(occISO: string): number {
  return Date.parse(`${occISO}T00:00:00Z`) - 14 * 3_600_000;
}

// Coalesce concurrent calls (mount + pullOnce + visibilitychange).
let running: Promise<number> | null = null;

/**
 * Materialize any due recurring todo occurrences up to `todayISO` (defaults to
 * local today). Safe to call repeatedly — idempotent across reloads and across
 * devices via deterministic UUIDs and `lastGeneratedDate`.
 *
 * Returns the number of new todo items created.
 */
export function materializeRecurringTodos(
  userId: string,
  todayISO?: string,
): Promise<number> {
  if (typeof window === "undefined") return Promise.resolve(0);
  if (running) return running;
  running = runMaterialize(userId, todayISO).finally(() => {
    running = null;
  });
  return running;
}

async function runMaterialize(
  userId: string,
  todayISO?: string,
): Promise<number> {
  const db = getDb();
  const today = todayISO ?? toISODate(new Date());
  let created = 0;
  let changed = false;

  await db.transaction(
    "rw",
    db.recurringTodos,
    db.todos,
    db.outbox,
    async () => {
      const rules = await db.recurringTodos
        .where("userId")
        .equals(userId)
        .toArray();
      const active = rules.filter((r) => !r.deleted && !r.paused);
      if (active.length === 0) return;

      const allTodos = await db.todos
        .where("userId")
        .equals(userId)
        .toArray();
      const todoById = new Map(allTodos.map((t) => [t.id, t]));
      const openByRecurringId = new Set<string>();
      const openTexts = new Set<string>();
      for (const t of allTodos) {
        if (t.deleted || t.completed) continue;
        if (t.recurringId) openByRecurringId.add(t.recurringId);
        const norm = t.text.trim().toLowerCase();
        if (norm) openTexts.add(norm);
      }

      const now = nowMs();

      for (const r of active) {
        const minDate = r.lastGeneratedDate
          ? addDaysISO(r.lastGeneratedDate, 1)
          : r.startDate;
        const occ = latestOccurrenceOnOrBefore(
          r.recurrence,
          r.startDate,
          today,
          minDate,
        );
        if (!occ) continue;

        const id = deterministicTodoId(r.id, occ);
        if (todoById.has(id)) {
          if (!r.lastGeneratedDate || r.lastGeneratedDate < occ) {
            await db.recurringTodos.put({
              ...r,
              lastGeneratedDate: occ,
              updatedAt: now,
            });
            await db.outbox.put({
              id: `recurringTodos:${r.id}`,
              table: "recurringTodos",
              recordId: r.id,
              queuedAt: now,
            });
            changed = true;
          }
          continue;
        }

        const normText = r.text.trim().toLowerCase();
        if (
          r.skipIfOpen &&
          (openByRecurringId.has(r.id) || (normText && openTexts.has(normText)))
        ) {
          // An open copy is already present — skip without advancing
          // lastGeneratedDate so clearing/completing it today can still spawn
          // today's item if needed, while avoiding duplicate clutter.
          continue;
        }

        const spawnMs = deterministicSpawnMs(occ);
        const todo: TodoRecord = {
          id,
          userId,
          text: r.text,
          completed: false,
          completedAt: null,
          date: r.assignDate ? occ : null,
          blockerId: null,
          blockerText: r.blockerText ?? null,
          priority: r.priority ?? null,
          sortOrder: 0,
          recurringId: r.id,
          createdAt: spawnMs,
          updatedAt: spawnMs,
          deleted: false,
        };
        await db.todos.put(todo);
        await db.outbox.put({
          id: `todos:${id}`,
          table: "todos",
          recordId: id,
          queuedAt: now,
        });

        await db.recurringTodos.put({
          ...r,
          lastGeneratedDate: occ,
          updatedAt: now,
        });
        await db.outbox.put({
          id: `recurringTodos:${r.id}`,
          table: "recurringTodos",
          recordId: r.id,
          queuedAt: now,
        });

        todoById.set(id, todo);
        openByRecurringId.add(r.id);
        if (normText) openTexts.add(normText);
        created++;
        changed = true;
      }
    },
  );

  if (changed) schedulePush();
  return created;
}
