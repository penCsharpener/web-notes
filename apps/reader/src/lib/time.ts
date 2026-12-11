const DAY = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Compact list timestamp: "now", "5m", "3h", "Mon", "3 Dec", "3 Dec 2025". */
export function formatShort(iso: string, now: number = Date.now(), locale?: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const diff = now - t;
  if (diff < 60_000 && diff > -60_000) return "now";
  if (diff >= 60_000 && diff < 3_600_000) return `${Math.round(diff / 60_000)}m`;
  if (diff >= 3_600_000 && diff < DAY) return `${Math.floor(diff / 3_600_000)}h`;
  const d = new Date(t);
  const today = startOfDay(new Date(now));
  if (diff >= 0 && today - startOfDay(d) < 7 * DAY) {
    return d.toLocaleDateString(locale, { weekday: "short" });
  }
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export type GroupLabel = "Today" | "Yesterday" | "This week" | "This month" | "Earlier";

/** Bucket for the date-grouped list. Future timestamps count as Today. */
export function groupLabel(iso: string, now: number = Date.now()): GroupLabel {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "Earlier";
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(new Date(t))) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  if (days < 31) return "This month";
  return "Earlier";
}

/** "in 3d" / "3d ago" style for the expiry badge. */
export function formatDays(iso: string, now: number = Date.now()): string {
  const days = Math.ceil((Date.parse(iso) - now) / DAY);
  return days > 0 ? `${days}d` : "0d";
}
