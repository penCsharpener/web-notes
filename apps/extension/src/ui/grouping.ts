import { deriveTitle, matches, type Note, toPlainSnippet } from "@wn/shared";
import { isDue, isExpiredNote } from "./note-ui.ts";

export type SheetScope = "page" | "domain" | "all";

export interface NoteGroup {
  id: string;
  /** null = no header (single list) */
  label: string | null;
  notes: Note[];
}

const byUpdated = (a: Note, b: Note): number => Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

/** Grouping and ordering rules of docs/UI.md 5.5. */
export function groupNotes(
  notes: Note[],
  scope: SheetScope,
  ctx: { url: string; hostname: string; now?: number },
): NoteGroup[] {
  const now = ctx.now ?? Date.now();
  const due = notes
    .filter((n) => isDue(n, now) && !isExpiredNote(n, now))
    .sort((a, b) => Date.parse(a.remindAt as string) - Date.parse(b.remindAt as string));
  const dueIds = new Set(due.map((n) => n.id));
  const rest = notes.filter((n) => !dueIds.has(n.id)).sort(byUpdated);
  const groups: NoteGroup[] = [];
  if (due.length) groups.push({ id: "due", label: "Reminders due", notes: due });

  if (scope === "page") {
    if (rest.length) groups.push({ id: "page", label: null, notes: rest });
  } else if (scope === "domain") {
    const here = rest.filter((n) => n.matchMode !== "domain" && matches(n, ctx.url));
    const whole = rest.filter((n) => n.matchMode === "domain");
    const other = rest.filter((n) => !here.includes(n) && !whole.includes(n));
    if (here.length) groups.push({ id: "here", label: "This page", notes: here });
    if (other.length) groups.push({ id: "other", label: "Other pages", notes: other });
    if (whole.length) groups.push({ id: "whole", label: "Whole domain", notes: whole });
  } else {
    const byDomain = new Map<string, Note[]>();
    for (const n of rest) {
      const list = byDomain.get(n.domain) ?? [];
      list.push(n);
      byDomain.set(n.domain, list);
    }
    const ordered = [...byDomain.entries()].sort(([da, a], [db, b]) => {
      const cur = (d: string) => (d === ctx.hostname || ctx.hostname.endsWith(`.${d}`) ? 1 : 0);
      if (cur(da) !== cur(db)) return cur(db) - cur(da);
      return Date.parse((b[0] as Note).updatedAt) - Date.parse((a[0] as Note).updatedAt);
    });
    for (const [domain, list] of ordered)
      groups.push({ id: `d:${domain}`, label: domain, notes: list });
  }
  return groups;
}

/** Text after the title, for the second row line. */
export function excerpt(note: Pick<Note, "body" | "pageTitle">): string {
  const title = deriveTitle(note);
  const plain = toPlainSnippet(note.body, 400);
  const rest = plain.startsWith(title.replace(/…$/, ""))
    ? plain.slice(title.replace(/…$/, "").length).trim()
    : plain;
  return rest;
}

export function middleEllipsis(s: string, max = 48): string {
  if (s.length <= max) return s;
  const keep = max - 1;
  const head = Math.ceil(keep * 0.6);
  return `${s.slice(0, head)}…${s.slice(s.length - (keep - head))}`;
}

/** Client-side filtering used for the "This page" scope (other scopes filter in SQL). */
export function filterLocal(
  notes: Note[],
  f: { q: string; todo: boolean; reminder: boolean; expired: boolean },
  now = Date.now(),
): Note[] {
  const q = f.q.trim().toLowerCase();
  return notes.filter((n) => {
    if (f.todo && !n.isTodo) return false;
    if (f.reminder && !n.remindAt) return false;
    if (f.expired !== isExpiredNote(n, now)) return false;
    if (q && !`${n.body}\n${n.matchKey}\n${n.domain}\n${n.pageTitle}`.toLowerCase().includes(q))
      return false;
    return true;
  });
}
