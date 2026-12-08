"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatRecurrence,
  parseISOParts,
  weekdayOfISO,
  type RecurrenceFrequency,
  type RecurrenceRule,
} from "@/lib/recurrence";

const FREQS: { key: "none" | RecurrenceFrequency; label: string }[] = [
  { key: "none", label: "None" },
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly_day", label: "Monthly" },
  { key: "monthly_end", label: "Month end" },
  { key: "yearly", label: "Yearly" },
];

// Monday-first weekday pills, storing JS getUTCDay() indices (0=Sun..6=Sat).
const WEEKDAY_PILLS: { day: number; label: string }[] = [
  { day: 1, label: "M" },
  { day: 2, label: "T" },
  { day: 3, label: "W" },
  { day: 4, label: "T" },
  { day: 5, label: "F" },
  { day: 6, label: "S" },
  { day: 0, label: "S" },
];

/**
 * Compact recurrence editor shared by EventDialog (Calendar) and
 * TodoEditDialog (Todos). Supports daily, weekly (with weekday pills),
 * monthly on day N (e.g. 25th), monthly relative to month end (e.g.
 * "month end - 1 day"), and yearly, plus interval and optional end date.
 */
export function RecurrencePicker({
  value,
  anchorDate,
  onChange,
}: {
  value: RecurrenceRule | null;
  /** Anchor YYYY-MM-DD used as defaults when switching modes. */
  anchorDate: string;
  onChange: (next: RecurrenceRule | null) => void;
}) {
  const activeKey = value?.freq ?? "none";
  const anchorDay = parseISOParts(anchorDate).d;
  const anchorWeekday = weekdayOfISO(anchorDate);

  function selectFreq(key: "none" | RecurrenceFrequency) {
    if (key === "none") {
      onChange(null);
      return;
    }
    const base: RecurrenceRule = {
      freq: key,
      interval: value?.interval ?? 1,
      until: value?.until ?? null,
    };
    if (key === "weekly") {
      base.weekdays =
        value?.weekdays && value.weekdays.length > 0
          ? value.weekdays
          : [anchorWeekday];
    } else if (key === "monthly_day") {
      base.monthDay = value?.monthDay ?? anchorDay;
    } else if (key === "monthly_end") {
      base.monthEndOffset = value?.monthEndOffset ?? 0;
    }
    onChange(base);
  }

  function toggleWeekday(day: number) {
    if (!value) return;
    const cur =
      value.weekdays && value.weekdays.length > 0
        ? value.weekdays
        : [anchorWeekday];
    const has = cur.includes(day);
    // Keep at least one weekday selected.
    const next = has
      ? cur.length > 1
        ? cur.filter((d) => d !== day)
        : cur
      : [...cur, day];
    onChange({ ...value, weekdays: next });
  }

  const unitLabel =
    value?.freq === "daily"
      ? value.interval === 1
        ? "day"
        : "days"
      : value?.freq === "weekly"
        ? value.interval === 1
          ? "week"
          : "weeks"
        : value?.freq === "yearly"
          ? value.interval === 1
            ? "year"
            : "years"
          : value?.interval === 1
            ? "month"
            : "months";

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border)] p-0.5 text-xs sm:grid-cols-6">
        {FREQS.map((f) => {
          const active = activeKey === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => selectFreq(f.key)}
              className={cn(
                "rounded-md px-1.5 py-1 text-center transition-colors",
                active
                  ? "bg-[var(--color-check-soft)] font-semibold text-[var(--color-check)]"
                  : "text-[var(--muted)] hover:bg-black/5",
              )}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {value && (
        <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[var(--muted)]">
              <span>Every</span>
              <input
                type="number"
                min={1}
                max={365}
                value={value.interval}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(365, Number(e.target.value) || 1));
                  onChange({ ...value, interval: n });
                }}
                className="h-7 w-14 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 text-center text-sm text-[var(--foreground)]"
              />
              <span>{unitLabel}</span>
            </label>

            {value.freq === "monthly_day" && (
              <label className="flex items-center gap-1.5 text-[var(--muted)]">
                <span>On day</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={value.monthDay ?? anchorDay}
                  onChange={(e) => {
                    const d = Math.max(1, Math.min(31, Number(e.target.value) || 1));
                    onChange({ ...value, monthDay: d });
                  }}
                  className="h-7 w-14 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 text-center text-sm text-[var(--foreground)]"
                />
              </label>
            )}

            {value.freq === "monthly_end" && (
              <label className="flex items-center gap-1.5 text-[var(--muted)]">
                <span>Month end −</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={value.monthEndOffset ?? 0}
                  onChange={(e) => {
                    const off = Math.max(0, Math.min(30, Number(e.target.value) || 0));
                    onChange({ ...value, monthEndOffset: off });
                  }}
                  className="h-7 w-14 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 text-center text-sm text-[var(--foreground)]"
                />
                <span>{(value.monthEndOffset ?? 0) === 1 ? "day" : "days"}</span>
              </label>
            )}
          </div>

          {value.freq === "weekly" && (
            <div className="flex items-center justify-between gap-1">
              <span className="text-[var(--muted)]">On</span>
              <div className="flex gap-1">
                {WEEKDAY_PILLS.map((p) => {
                  const selected = (
                    value.weekdays && value.weekdays.length > 0
                      ? value.weekdays
                      : [anchorWeekday]
                  ).includes(p.day);
                  return (
                    <button
                      key={p.day}
                      type="button"
                      onClick={() => toggleWeekday(p.day)}
                      className={cn(
                        "flex h-7 w-7 items-center justify-center rounded-md border text-xs font-medium transition-colors",
                        selected
                          ? "border-[var(--color-check)] bg-[var(--color-check-soft)] text-[var(--color-check)]"
                          : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)]",
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="truncate font-medium text-[var(--color-check)]">
              {formatRecurrence(value, anchorDate)}
            </span>
            <div className="flex items-center gap-1">
              <span className="text-[var(--muted)]">Until</span>
              <input
                type="date"
                min={anchorDate}
                value={value.until ?? ""}
                onChange={(e) =>
                  onChange({ ...value, until: e.target.value || null })
                }
                className="h-7 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 text-xs text-[var(--muted)]"
              />
              {value.until && (
                <button
                  type="button"
                  onClick={() => onChange({ ...value, until: null })}
                  aria-label="Clear end date"
                  title="Clear end date"
                  className="text-[var(--muted)] hover:text-[var(--color-nocheck)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
