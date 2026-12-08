// Local-first record types for the productivity sections (todos / calendar /
// notes). This shape is the wire format too — /api/sync/* pass these records
// through unchanged; only lib/db.ts maps them to snake_case Postgres rows.
//
// Conventions:
//   id         — crypto.randomUUID(), generated client-side
//   updatedAt  — CLIENT clock (ms epoch); the last-write-wins arbiter
//   deleted    — soft-delete tombstone (tombstones sync, rows never vanish
//                mid-flight on another device)
//   dates      — local "YYYY-MM-DD" strings (lib/utils.ts toISODate)
//   times      — minutes from midnight (no timezone serialization anywhere)

import type { RecurrenceRule } from "../recurrence";

export interface BaseRecord {
  id: string;
  userId: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

export interface TodoRecord extends BaseRecord {
  text: string;
  completed: boolean;
  completedAt: number | null;
  /** Optional due date ("YYYY-MM-DD"); dated todos appear in the unified feed. */
  date: string | null;
  /** Single blocker: this todo depends on that todo. No FK — see plan. */
  blockerId: string | null;
  /** Free-text blocker that isn't a todo ("waiting on the visa"). Set XOR
   *  blockerId; unblocks only when cleared manually. */
  blockerText: string | null;
  /** Priority tag: "high" pins the todo above Current's date buckets, "low"
   *  moves it to the Low view (excluded from Current/Dated/Blocked),
   *  "external" (the external API's tag) pins above High. Absent on rows
   *  created before the field existed — comparisons are equality, so
   *  undefined behaves as null. */
  priority: "high" | "low" | "external" | null;
  /** Manual position within a list section (1 = first). 0 = never placed —
   *  the row then orders by last-modified. Dragging a grip renumbers the
   *  whole section; edits that move the row to another section (date,
   *  priority, blocker, done) reset it to 0. Section-scoped: numbers from
   *  one section mean nothing in another. */
  sortOrder: number;
  /** RecurringTodoRecord.id if this todo was spawned from a recurring rule. */
  recurringId?: string | null;
}

export interface RecurringTodoRecord extends BaseRecord {
  text: string;
  priority: "high" | "low" | "external" | null;
  blockerText: string | null;
  recurrence: RecurrenceRule;
  /** First date ("YYYY-MM-DD") the rule is active from. */
  startDate: string;
  /** If true, spawned todos get `date = occurrenceDate`; if false, `date = null`. */
  assignDate: boolean;
  /** If true, skip adding when an open todo from this rule (or same text) exists. */
  skipIfOpen: boolean;
  /** Latest occurrence date ("YYYY-MM-DD") already generated. */
  lastGeneratedDate: string | null;
  paused: boolean;
}

export interface EventRecord extends BaseRecord {
  title: string;
  description: string;
  date: string; // "YYYY-MM-DD" (start date)
  /** Inclusive end date ("YYYY-MM-DD") for multi-day events; null = single-day. */
  endDate?: string | null;
  allDay: boolean;
  startMin: number | null; // 0–1439; null when allDay
  endMin: number | null;
  location: string | null;
  /** "manual" today; future importers use "gmail" | "whatsapp" | "instagram". */
  source: string;
  /** Dedup key from the external system (null for manual events). */
  externalId: string | null;
  /** Optional recurrence schedule for repeating events. */
  recurrence?: RecurrenceRule | null;
  /** Occurrence start dates ("YYYY-MM-DD") skipped from a recurring series. */
  excludedDates?: string[];
}

export interface FolderRecord extends BaseRecord {
  name: string;
  /** Parent folder id — folders nest in the sidebar. No FK (see blockerId). */
  parentId: string | null;
  /** Manual position among its siblings (1 = first). 0 = never placed —
   *  siblings then order by name. Dragging a grip renumbers the whole
   *  sibling group, pinning it in the arranged order. Sibling-scoped, like
   *  TodoRecord.sortOrder. */
  sortOrder: number;
}

export interface NoteRecord extends BaseRecord {
  folderId: string | null;
  title: string;
  /** Tiptap JSON document (editor.getJSON()); passthrough outside the editor. */
  content: unknown;
  /** Optional date; dated notes appear in the unified feed. */
  date: string | null;
  /** Manual position within its folder section (1 = first). 0 = never
   *  placed — the row then orders by last-modified (newest first). Dragging
   *  a grip renumbers the whole section; moving the note to another folder
   *  resets it to 0. Section-scoped, like TodoRecord.sortOrder. */
  sortOrder: number;
}

export type TableName = "todos" | "events" | "notes" | "folders" | "recurringTodos";

export type AnyRecord =
  | TodoRecord
  | EventRecord
  | NoteRecord
  | FolderRecord
  | RecurringTodoRecord;

/** Body of POST /api/sync/push (one batch of current row states). */
export interface SyncChanges {
  todos: TodoRecord[];
  events: EventRecord[];
  notes: NoteRecord[];
  folders: FolderRecord[];
  recurringTodos: RecurringTodoRecord[];
}

/** Body of GET /api/sync/pull. */
export interface SyncPullResponse {
  cursor: number; // server ms epoch to use as the next `since`
  todos: TodoRecord[];
  events: EventRecord[];
  notes: NoteRecord[];
  folders: FolderRecord[];
  recurringTodos: RecurringTodoRecord[];
}

export const EMPTY_CHANGES: SyncChanges = {
  todos: [],
  events: [],
  notes: [],
  folders: [],
  recurringTodos: [],
};

/** Outbox row: one per dirty record. id = `${table}:${recordId}` so repeated
 *  edits of the same record collapse into a single pending entry. */
export interface OutboxEntry {
  id: string;
  table: TableName;
  recordId: string;
  queuedAt: number;
}
