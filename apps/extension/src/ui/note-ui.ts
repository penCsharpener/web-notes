import type { MatchMode, Note } from "@wn/shared";
import { buildKey, normalizeUrl, validateKey } from "@wn/shared";

export const MODE_OPTIONS: { value: MatchMode; label: string; help: string }[] = [
  {
    value: "exact",
    label: "Exact URL",
    help: "Only this exact address, including everything after ?",
  },
  {
    value: "ignoreQuery",
    label: "Ignore query",
    help: "This address with any ? parameters or # fragment.",
  },
  { value: "pathPrefix", label: "Path prefix", help: "Every page whose address starts with this." },
  { value: "domain", label: "Domain", help: "Every page on this domain." },
  {
    value: "wildcard",
    label: "Wildcard pattern",
    help: "Use * for any text. Example: *.example.com/docs/*",
  },
];

export const MODE_LABEL: Record<MatchMode, string> = {
  exact: "Exact URL",
  ignoreQuery: "Ignore query",
  pathPrefix: "Path prefix",
  domain: "Whole domain",
  wildcard: "Pattern",
};

/** Key validation with the copy from docs/UI.md 5.3. */
export function validateKeyUi(mode: MatchMode, key: string): string | null {
  if (!key.trim()) return "Enter where this note should show.";
  if (mode === "domain" && /[/?#]/.test(key)) return "A domain cannot contain a path.";
  const err = validateKey(mode, key);
  if (!err) return null;
  if (mode === "wildcard") return "This pattern is not valid. Use * as the only wildcard.";
  return err;
}

/** Key to show when the user switches the match mode (UI.md 5.3: pattern keeps the current text). */
export function keyForMode(mode: MatchMode, url: string, current: string): string {
  if (mode === "wildcard") return current || buildKey("wildcard", url);
  return buildKey(mode, url);
}

export function isNavigable(n: Pick<Note, "matchMode" | "matchKey">): boolean {
  if (n.matchMode === "domain") return false;
  if (n.matchMode === "wildcard") return !n.matchKey.includes("*");
  return true;
}

export function hostOf(url: string): string {
  return normalizeUrl(url)?.host ?? "";
}

export function isExpiredNote(n: Pick<Note, "expiresAt">, now = Date.now()): boolean {
  return !!n.expiresAt && Date.parse(n.expiresAt) <= now;
}

export function isDue(n: Pick<Note, "remindAt" | "isDone" | "isTodo">, now = Date.now()): boolean {
  return !!n.remindAt && Date.parse(n.remindAt) <= now && !(n.isTodo && n.isDone);
}

/** Short relative stamp for list rows: "5m", "2h", "Mon", "3 Dec". */
export function shortTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = now - t;
  if (d < 60_000) return "now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  const date = new Date(t);
  if (d < 6 * 86_400_000) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
