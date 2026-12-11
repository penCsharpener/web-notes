import { TRACKING_PARAMS } from "./constants";
import type { MatchMode } from "./types";

export interface NormalizedUrl {
  /** lowercase hostname, leading "www." stripped, ":port" appended if non-default */
  host: string;
  /** same without port (used for Note.domain) */
  hostname: string;
  /** pathname, always starts with "/", trailing "/" removed unless path === "/" */
  path: string;
  /** canonical query without "?" ("" if none) */
  query: string;
  /** "#/..." or "#!/..." if the hash looks like a SPA route, else "" */
  hashRoute: string;
  /** host + path + (query ? "?" + query : "") + hashRoute  <- exact key */
  full: string;
  /** host + path + hashRouteWithoutQuery  <- ignoreQuery key */
  noQuery: string;
}

function isTrackingParam(key: string): boolean {
  return key.startsWith("utm_") || TRACKING_PARAMS.includes(key);
}

export function normalizeUrl(input: string): NormalizedUrl | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const host = hostname + (url.port ? `:${url.port}` : "");

  let path = url.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "") path = "/";

  const pairs: [string, string][] = [];
  for (const [k, v] of url.searchParams) {
    if (!isTrackingParam(k)) pairs.push([k, v]);
  }
  pairs.sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0,
  );
  const query = new URLSearchParams(pairs).toString();

  let hashRoute = "";
  let hashRouteWithoutQuery = "";
  if (url.hash.startsWith("#/") || url.hash.startsWith("#!/")) {
    hashRoute = url.hash;
    const q = hashRoute.indexOf("?");
    hashRouteWithoutQuery = q < 0 ? hashRoute : hashRoute.slice(0, q);
  }

  return {
    host,
    hostname,
    path,
    query,
    hashRoute,
    full: host + path + (query ? `?${query}` : "") + hashRoute,
    noQuery: host + path + hashRouteWithoutQuery,
  };
}

/** Key for `mode` built from the current URL. Returns "" if the URL is not http(s). */
export function buildKey(mode: MatchMode, url: string | NormalizedUrl): string {
  const n = typeof url === "string" ? normalizeUrl(url) : url;
  if (!n) return "";
  switch (mode) {
    case "exact":
      return n.full;
    case "ignoreQuery":
      return n.noQuery;
    case "pathPrefix":
      return n.host + n.path;
    case "domain":
      return n.host;
    case "wildcard":
      return `${n.noQuery}*`;
  }
}

function hostPartEnd(key: string): number {
  const m = /[/?#]/.exec(key);
  return m ? m.index : key.length;
}

/** Runs when the user edits a key. */
export function normalizeKeyInput(mode: MatchMode, raw: string): string {
  let key = raw.trim().replace(/^https?:\/\//i, "");
  const end = hostPartEnd(key);
  let host = key.slice(0, end).toLowerCase();
  const rest = key.slice(end);
  host = host.startsWith("*.")
    ? `*.${host.slice(2).replace(/^www\./, "")}`
    : host.replace(/^www\./, "");
  key = host + rest;
  if (mode === "pathPrefix") key = key.replace(/\/+$/, "");
  return key;
}

/** Returns an error message, or null when the key is valid. */
export function validateKey(mode: MatchMode, key: string): string | null {
  if (key.length === 0) return "Key must not be empty.";
  if (/\s/.test(key)) return "Key must not contain whitespace.";
  if (key.length > 2048) return "Key must be at most 2048 characters.";
  switch (mode) {
    case "exact":
    case "ignoreQuery":
    case "pathPrefix": {
      const host = key.slice(0, hostPartEnd(key));
      if (host.length === 0) return "Key needs a host.";
      if (host.includes("*")) return "Host must not contain '*' in this mode.";
      return null;
    }
    case "domain":
      return /^(\*\.)?[a-z0-9.-]+(:\d+)?$/.test(key)
        ? null
        : "Domain must look like example.com or *.example.com.";
    case "wildcard":
      return key.replace(/\*/g, "").length >= 3
        ? null
        : "Pattern needs at least 3 characters that are not '*'.";
  }
}

export function domainFromKey(_mode: MatchMode, key: string): string {
  let host = key.slice(0, hostPartEnd(key)).replace(/:\d+$/, "");
  if (host.startsWith("*.")) host = host.slice(2);
  return host.includes("*") ? "*" : host;
}

const GLOB_CACHE_MAX = 500;
const globCache = new Map<string, RegExp>();

function globToRegExp(glob: string): RegExp {
  const cached = globCache.get(glob);
  if (cached) return cached;
  const source = glob.replace(/[.+?^${}()|[\]\\/-]/g, "\\$&").replace(/\*/g, ".*");
  const re = new RegExp(`^${source}$`);
  if (globCache.size >= GLOB_CACHE_MAX) {
    const oldest = globCache.keys().next().value;
    if (oldest !== undefined) globCache.delete(oldest);
  }
  globCache.set(glob, re);
  return re;
}

export function matches(note: { matchMode: MatchMode; matchKey: string }, url: string): boolean {
  const n = normalizeUrl(url);
  if (!n) return false;
  switch (note.matchMode) {
    case "exact":
      return n.full === note.matchKey;
    case "ignoreQuery":
      return n.noQuery === note.matchKey;
    case "pathPrefix": {
      const i = note.matchKey.indexOf("/");
      const kHost = i < 0 ? note.matchKey : note.matchKey.slice(0, i);
      const kPath = i < 0 ? "/" : note.matchKey.slice(i);
      if (n.host !== kHost) return false;
      const p = n.path + (n.hashRoute.split("?")[0] ?? "");
      return kPath === "/" || p === kPath || p.startsWith(`${kPath}/`) || p.startsWith(`${kPath}#`);
    }
    case "domain": {
      const k = note.matchKey;
      if (k.startsWith("*.")) {
        const base = k.slice(2);
        return n.host === base || n.host.endsWith(`.${base}`);
      }
      return n.host === k;
    }
    case "wildcard":
      return globToRegExp(note.matchKey).test(n.full);
  }
}

/** Every dot-suffix of the hostname plus "*". */
export function candidateDomains(hostname: string): string[] {
  const h = hostname.toLowerCase().replace(/^www\./, "");
  const parts = h.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) out.push(parts.slice(i).join("."));
  out.push("*");
  return out;
}

export function specificity(note: { matchMode: MatchMode; matchKey: string }): number {
  switch (note.matchMode) {
    case "exact":
      return 5000;
    case "ignoreQuery":
      return 4000;
    case "pathPrefix":
      return 3000 + note.matchKey.length;
    case "wildcard":
      return 2000 + note.matchKey.replace(/\*/g, "").length;
    case "domain":
      return note.matchKey.startsWith("*.") ? 900 : 1000;
  }
}

/** Specificity descending, then updatedAt descending. Returns a new array. */
export function sortBySpecificity<
  T extends { matchMode: MatchMode; matchKey: string; updatedAt: string },
>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => {
    const d = specificity(b) - specificity(a);
    if (d !== 0) return d;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}
