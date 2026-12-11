/** Date and time helpers shared by the extension and the reader. */

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** "5 minutes ago", "in 2 hours", "yesterday". Falls back to a date for old values. */
export function formatRelativeTime(
  iso: string,
  now: number | Date = Date.now(),
  locale?: string,
): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const nowMs = typeof now === "number" ? now : now.getTime();
  const diff = t - nowMs;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (abs < MINUTE) return rtf.format(0, "second") === "now" ? "now" : rtf.format(0, "second");
  if (abs < HOUR) return rtf.format(Math.round(diff / MINUTE), "minute");
  if (abs < DAY) return rtf.format(Math.round(diff / HOUR), "hour");
  if (abs < 30 * DAY) return rtf.format(Math.round(diff / DAY), "day");
  return formatDate(iso, locale);
}

export function formatDate(iso: string, locale?: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string, locale?: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface DatePreset {
  id: string;
  label: string;
  /** ISO UTC timestamp */
  value: string;
}

function at(base: Date, dayOffset: number, hour: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/** Reminder presets (local time). "This evening" is omitted once 18:00 has passed. */
export function reminderPresets(now: Date = new Date()): DatePreset[] {
  const out: DatePreset[] = [
    { id: "in1h", label: "In 1 hour", value: new Date(now.getTime() + HOUR).toISOString() },
  ];
  const evening = at(now, 0, 18);
  if (evening.getTime() > now.getTime()) {
    out.push({ id: "evening", label: "This evening 18:00", value: evening.toISOString() });
  }
  out.push({ id: "tomorrow", label: "Tomorrow 09:00", value: at(now, 1, 9).toISOString() });
  const toMonday = (8 - now.getDay()) % 7 || 7; // always the next Monday, never today
  out.push({
    id: "nextMonday",
    label: "Next Monday 09:00",
    value: at(now, toMonday, 9).toISOString(),
  });
  return out;
}

/** Expiry presets (local time). */
export function expiryPresets(now: Date = new Date()): DatePreset[] {
  return [
    { id: "1d", label: "In 1 day", value: new Date(now.getTime() + DAY).toISOString() },
    { id: "1w", label: "In 1 week", value: new Date(now.getTime() + 7 * DAY).toISOString() },
    {
      id: "1m",
      label: "In 1 month",
      value: at(addMonths(now, 1), 0, now.getHours()).toISOString(),
    },
  ];
}

function addMonths(d: Date, n: number): Date {
  const r = new Date(d);
  r.setMonth(r.getMonth() + n);
  return r;
}

export type DateRangePresetId = "today" | "7d" | "30d" | "year";
export interface DateRange {
  from: string; // inclusive, ISO UTC
  to: string; // exclusive, ISO UTC
}

/** Filter range presets for the notes list: from = inclusive start, to = exclusive end. */
export function dateRangePreset(id: DateRangePresetId, now: Date = new Date()): DateRange {
  const startOfToday = at(now, 0, 0);
  const tomorrow = at(now, 1, 0);
  switch (id) {
    case "today":
      return { from: startOfToday.toISOString(), to: tomorrow.toISOString() };
    case "7d":
      return { from: at(now, -6, 0).toISOString(), to: tomorrow.toISOString() };
    case "30d":
      return { from: at(now, -29, 0).toISOString(), to: tomorrow.toISOString() };
    case "year":
      return {
        from: new Date(now.getFullYear(), 0, 1).toISOString(),
        to: new Date(now.getFullYear() + 1, 0, 1).toISOString(),
      };
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO UTC -> value for <input type="datetime-local"> (local time, minute precision). */
export function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value (local time) -> ISO UTC, or null when empty/invalid. */
export function fromDatetimeLocalValue(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** expiresAt <= now. */
export function isExpired(expiresAt: string | null, now: number = Date.now()): boolean {
  return expiresAt !== null && Date.parse(expiresAt) <= now;
}
