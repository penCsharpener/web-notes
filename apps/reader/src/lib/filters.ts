import {
  type DeletedFilter,
  type ExpiryFilter,
  isValidProfile,
  type ReminderFilter,
  type SortOrder,
  type TodoFilter,
} from "@wn/shared";

/**
 * Reader filter state. Names match the API query parameters (section 8.4).
 * Text values use "" for "not set"; defaults are omitted from the URL.
 * The reader's own default for `expiry` is "active" (docs/UI.md 6.2), the API default is "all",
 * so the API query always carries `expiry` explicitly.
 */
export interface Filter {
  q: string;
  key: string;
  domain: string;
  includeSubdomains: boolean;
  todo: TodoFilter;
  reminder: ReminderFilter;
  expiry: ExpiryFilter;
  tags: string[];
  dateField: "updated" | "created" | "remind";
  from: string; // ISO UTC, inclusive, "" = unset
  to: string; // ISO UTC, exclusive, "" = unset
  deleted: DeletedFilter;
  sort: SortOrder;
  page: number;
  /** Single profile to show; null = all profiles. */
  profile: string | null;
}

export const PAGE_SIZE = 50;

export const DEFAULT_FILTER: Filter = {
  q: "",
  key: "",
  domain: "",
  includeSubdomains: false,
  todo: "all",
  reminder: "all",
  expiry: "active",
  tags: [],
  dateField: "updated",
  from: "",
  to: "",
  deleted: "exclude",
  sort: "updated_desc",
  page: 1,
  profile: null,
};

const TODO: readonly TodoFilter[] = ["all", "only", "open", "done"];
const REMINDER: readonly ReminderFilter[] = ["all", "has", "none", "upcoming", "past"];
const EXPIRY: readonly ExpiryFilter[] = ["all", "active", "expired", "expiring"];
const DELETED: readonly DeletedFilter[] = ["exclude", "include", "only"];
const SORT: readonly SortOrder[] = [
  "updated_desc",
  "updated_asc",
  "created_desc",
  "remind_asc",
  "relevance",
];
const DATE_FIELD: readonly Filter["dateField"][] = ["updated", "created", "remind"];

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** A valid profile name (trimmed, lowercased) or null for "all profiles". */
function parseProfile(value: string | null): string | null {
  const name = (value ?? "").trim().toLowerCase();
  return name && isValidProfile(name) ? name : null;
}

function validIso(value: string | null): string {
  return value && !Number.isNaN(Date.parse(value)) ? value : "";
}

/** Fix combinations the API rejects. */
export function normalizeFilter(f: Filter): Filter {
  let { sort } = f;
  if (sort === "relevance" && !f.q.trim()) sort = DEFAULT_FILTER.sort;
  let { from, to } = f;
  if (from && to && Date.parse(from) >= Date.parse(to)) to = "";
  if (!f.domain) return { ...f, sort, from, to, includeSubdomains: false };
  return { ...f, sort, from, to };
}

/** URL query -> filter. Unknown or invalid values fall back to defaults. */
export function parseFilter(params: URLSearchParams): Filter {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  const tags = [
    ...new Set(
      params
        .getAll("tags")
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  return normalizeFilter({
    q: params.get("q") ?? "",
    key: params.get("key") ?? "",
    domain: (params.get("domain") ?? "").trim().toLowerCase(),
    includeSubdomains: params.get("includeSubdomains") === "true",
    todo: pick(params.get("todo"), TODO, DEFAULT_FILTER.todo),
    reminder: pick(params.get("reminder"), REMINDER, DEFAULT_FILTER.reminder),
    expiry: pick(params.get("expiry"), EXPIRY, DEFAULT_FILTER.expiry),
    tags,
    dateField: pick(params.get("dateField"), DATE_FIELD, DEFAULT_FILTER.dateField),
    from: validIso(params.get("from")),
    to: validIso(params.get("to")),
    deleted: pick(params.get("deleted"), DELETED, DEFAULT_FILTER.deleted),
    sort: pick(params.get("sort"), SORT, DEFAULT_FILTER.sort),
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    profile: parseProfile(params.get("profile")),
  });
}

/** Filter -> URL query, defaults omitted, same names as the API. */
export function filterToParams(filter: Filter): URLSearchParams {
  const f = normalizeFilter(filter);
  const d = DEFAULT_FILTER;
  const p = new URLSearchParams();
  if (f.profile) p.set("profile", f.profile);
  if (f.q.trim()) p.set("q", f.q);
  if (f.key.trim()) p.set("key", f.key);
  if (f.domain) p.set("domain", f.domain);
  if (f.domain && f.includeSubdomains) p.set("includeSubdomains", "true");
  if (f.todo !== d.todo) p.set("todo", f.todo);
  if (f.reminder !== d.reminder) p.set("reminder", f.reminder);
  if (f.expiry !== d.expiry) p.set("expiry", f.expiry);
  for (const t of f.tags) p.append("tags", t);
  if (f.dateField !== d.dateField) p.set("dateField", f.dateField);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.deleted !== d.deleted) p.set("deleted", f.deleted);
  if (f.sort !== d.sort) p.set("sort", f.sort);
  if (f.page > 1) p.set("page", String(f.page));
  return p;
}

/** Query for GET /api/notes: only non-default values, but `expiry` and `pageSize` are explicit. */
export function filterToApiQuery(filter: Filter): URLSearchParams {
  const p = filterToParams(filter);
  p.set("expiry", filter.expiry);
  p.set("pageSize", String(PAGE_SIZE));
  return p;
}

/** Number of non-default filter controls (search text and sort are not counted). */
export function activeFilterCount(f: Filter): number {
  let n = 0;
  if (f.profile) n++;
  if (f.domain) n++;
  if (f.key.trim()) n++;
  if (f.todo !== "all") n++;
  if (f.reminder !== "all") n++;
  if (f.expiry !== DEFAULT_FILTER.expiry) n++;
  if (f.tags.length > 0) n++;
  if (f.from || f.to) n++;
  if (f.deleted !== "exclude") n++;
  return n;
}

/** True when anything (including q) differs from the defaults except sort and page. */
export function hasAnyFilter(f: Filter): boolean {
  return activeFilterCount(f) > 0 || f.q.trim() !== "";
}

/** Query for GET /api/domains and /api/tags: only the profile filter, so counts match the list. */
export function profileQuery(profile: string | null): URLSearchParams | undefined {
  return profile ? new URLSearchParams({ profile }) : undefined;
}

/** Reset everything except the sort order. The search text is kept only when `keepQuery`. */
export function resetFilters(f: Filter, keepQuery = false): Filter {
  return normalizeFilter({ ...DEFAULT_FILTER, sort: f.sort, q: keepQuery ? f.q : "" });
}

/** A filter change returns to page 1 unless the patch sets the page itself. */
export function patchFilter(f: Filter, patch: Partial<Filter>): Filter {
  return normalizeFilter({ ...f, page: 1, ...patch });
}

/** "YYYY-MM-DD" (local) -> ISO UTC at local 00:00. */
export function localDateToIso(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toISOString();
}

/** "YYYY-MM-DD" (local) -> ISO UTC at the next local 00:00 (exclusive end). */
export function localDateToIsoEnd(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d + 1).toISOString();
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO UTC -> "YYYY-MM-DD" in local time, for <input type="date">. */
export function isoToLocalDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** An exclusive end at local midnight is shown as the previous day. */
export function isoEndToLocalDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() - 1);
  return isoToLocalDate(d.toISOString());
}
