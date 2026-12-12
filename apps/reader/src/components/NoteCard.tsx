import { deriveTitle, isExpired, type Note, toPlainSnippet } from "@wn/shared";
import { Bell, BellRing, Hourglass, SquareCheck, TextQuote, UserRound } from "lucide-react";
import { cn } from "../lib/cn";
import { showProfileBadge } from "../lib/profiles";
import { formatDays, formatShort } from "../lib/time";

/** Address line of a note: the key, or "domain, whole domain" for domain notes. */
export function keyLabel(n: Pick<Note, "matchMode" | "matchKey" | "domain">): {
  text: string;
  mono: boolean;
} {
  if (n.matchMode === "domain") return { text: `${n.domain}, whole domain`, mono: false };
  return { text: n.matchKey, mono: true };
}

/** The title is the first non-empty line, so the snippet starts after it (unless the title was cut). */
export function dropTitleLine(body: string, title: string): string {
  if (title.endsWith("…")) return body;
  const lines = body.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim() !== "");
  return i < 0 ? body : lines.slice(i + 1).join("\n");
}

export function NoteCard({
  note,
  selected,
  onSelect,
  now,
  manyProfiles = false,
}: {
  note: Note;
  selected: boolean;
  onSelect: () => void;
  now: number;
  manyProfiles?: boolean;
}) {
  const deleted = note.deletedAt !== null;
  const title = deriveTitle(note);
  const snippet = toPlainSnippet(dropTitleLine(note.body, title), 140);
  const key = keyLabel(note);
  const reminderDue = note.remindAt !== null && Date.parse(note.remindAt) <= now && !note.isDone;
  const expired = isExpired(note.expiresAt, now);
  const tags = note.tags.slice(0, 3);
  const profile = showProfileBadge(note.profile, manyProfiles) ? note.profile : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      data-note-id={note.id}
      className={cn(
        "relative block w-full border-b border-line px-4 py-2.5 text-left transition-colors duration-(--duration-fast) ease-(--ease-out)",
        selected
          ? "bg-accent-soft before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-note-400"
          : "hover:bg-surface-2",
      )}
    >
      <div className="flex items-center gap-2">
        <b className={cn("min-w-0 flex-1 truncate font-semibold", deleted && "line-through")}>
          {title}
        </b>
        {deleted && (
          <span className="rounded-full border border-line-strong px-2 text-sm text-danger">
            Deleted
          </span>
        )}
        <span className="shrink-0 text-sm text-muted tabular-nums">
          {formatShort(note.updatedAt, now)}
        </span>
      </div>
      {snippet && <div className="my-0.5 truncate text-sm text-muted">{snippet}</div>}
      <div className="flex items-center gap-2 text-sm">
        <span
          title={key.text}
          className={cn("min-w-0 flex-1 truncate text-faint", key.mono && "font-mono")}
        >
          {key.text}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-muted">
          {note.anchor && <TextQuote size={16} strokeWidth={1.75} aria-label="Anchored to text" />}
          {note.isTodo && (
            <SquareCheck
              size={16}
              strokeWidth={1.75}
              aria-label={note.isDone ? "To-do, done" : "To-do"}
              className={cn(note.isDone && "text-success")}
            />
          )}
          {note.remindAt &&
            (reminderDue ? (
              <BellRing
                size={16}
                strokeWidth={1.75}
                aria-label="Reminder due"
                className="text-danger"
              />
            ) : (
              <Bell size={16} strokeWidth={1.75} aria-label="Reminder" />
            ))}
          {note.expiresAt && (
            <Hourglass
              size={16}
              strokeWidth={1.75}
              aria-label={expired ? "Expired" : `Expires in ${formatDays(note.expiresAt, now)}`}
              className={cn(expired && "text-danger")}
            />
          )}
        </span>
      </div>
      {(tags.length > 0 || profile) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {profile && (
            <span
              title={`Profile: ${profile}`}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2 text-sm text-faint"
            >
              <span className="sr-only">Profile:</span>
              <UserRound size={12} strokeWidth={2} aria-hidden="true" />
              {profile}
            </span>
          )}
          {tags.map((t) => (
            <span key={t} className="rounded-full bg-surface-2 px-2 text-sm text-muted">
              {t}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}
