import { DEFAULT_PROFILE, type MatchMode, normalizeProfile, type Settings } from "@wn/shared";

/** Button position as ratios of the viewport (center of the button). */
export interface ButtonPos {
  edge: "left" | "right" | null;
  xRatio: number;
  yRatio: number;
}

/** DESIGN.md `Settings` plus the extra switches from docs/UI.md section 5.6. */
export type ExtSettings = Omit<Settings, "globalButtonPosition"> & {
  /** null = default (bottom right, 24px from the edges) */
  globalButtonPosition: ButtonPos | null;
  snapToEdges: boolean;
  showNoteCount: boolean;
  showAddOnSelection: boolean;
  /** Optional reader address; empty = same as the server URL. */
  readerUrl: string;
  /** Profile of this browser: new notes get it, only its notes are shown and pulled. */
  profile: string;
};

export const SETTINGS_KEY = "wn.settings";
export const POSITIONS_KEY = "wn.buttonPositions";
export const SYNC_STATE_KEY = "wn.syncState";
export const PENDING_OPEN_KEY = "wn.pendingOpen";
export const SYNC_LOCK_KEY = "wn.syncLock";

export const SYNC_INTERVALS = [1, 5, 15, 30, 60] as const;
const MATCH_MODES: MatchMode[] = ["exact", "ignoreQuery", "pathPrefix", "domain", "wildcard"];
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function defaultSettings(ids: { userId: string; deviceId: string }): ExtSettings {
  return {
    userId: ids.userId,
    deviceId: ids.deviceId,
    serverUrl: "",
    syncEnabled: true,
    syncIntervalMin: 5,
    positionScope: "perSite",
    globalButtonPosition: null,
    disabledHosts: [],
    fadeWhenIdle: true,
    defaultMatchMode: "exact",
    autoCleanExpired: true,
    showReminders: true,
    theme: "system",
    snapToEdges: true,
    showNoteCount: true,
    showAddOnSelection: true,
    readerUrl: "",
    profile: DEFAULT_PROFILE,
  };
}

export function isGuid(v: string): boolean {
  return GUID_RE.test(v);
}

/** Trim, strip braces, lower-case. Returns null when not a GUID. */
export function parseGuid(raw: string): string | null {
  const v = raw
    .trim()
    .replace(/^\{|\}$/g, "")
    .trim()
    .toLowerCase();
  return isGuid(v) ? v : null;
}

/** Server URL rules (docs/UI.md 5.6): https, or http only on localhost/127.0.0.1. */
export function validateServerUrl(raw: string): string | null {
  const v = raw.trim();
  if (v === "") return null; // sync not configured
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "Enter a full address starting with https:// or http://";
  }
  if (u.protocol === "https:") return null;
  if (u.protocol === "http:") return null; // self-hosted VPN servers are usually plain http (DECISIONS.md)
  return "Enter a full address starting with https:// or http://";
}

export function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

const num = (v: unknown, d: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : d;
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
const str = (v: unknown, d: string): string => (typeof v === "string" ? v : d);

/** Merge a stored (possibly partial or older) object over the defaults and sanitize it. */
export function mergeSettings(
  raw: unknown,
  ids: { userId: string; deviceId: string },
): ExtSettings {
  const d = defaultSettings(ids);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const gp = r.globalButtonPosition as Partial<ButtonPos> | null | undefined;
  const interval = num(r.syncIntervalMin, d.syncIntervalMin);
  return {
    userId: typeof r.userId === "string" && isGuid(r.userId) ? r.userId : d.userId,
    deviceId: typeof r.deviceId === "string" && r.deviceId ? r.deviceId : d.deviceId,
    serverUrl: normalizeServerUrl(str(r.serverUrl, d.serverUrl)),
    syncEnabled: bool(r.syncEnabled, d.syncEnabled),
    syncIntervalMin: (SYNC_INTERVALS as readonly number[]).includes(interval)
      ? (interval as ExtSettings["syncIntervalMin"])
      : d.syncIntervalMin,
    positionScope: r.positionScope === "global" ? "global" : "perSite",
    globalButtonPosition: gp && typeof gp === "object" ? sanitizePos(gp) : null,
    disabledHosts: Array.isArray(r.disabledHosts)
      ? [...new Set(r.disabledHosts.filter((h): h is string => typeof h === "string"))]
      : [],
    fadeWhenIdle: bool(r.fadeWhenIdle, d.fadeWhenIdle),
    defaultMatchMode: MATCH_MODES.includes(r.defaultMatchMode as MatchMode)
      ? (r.defaultMatchMode as MatchMode)
      : d.defaultMatchMode,
    autoCleanExpired: bool(r.autoCleanExpired, d.autoCleanExpired),
    showReminders: bool(r.showReminders, d.showReminders),
    theme: r.theme === "light" || r.theme === "dark" ? r.theme : "system",
    snapToEdges: bool(r.snapToEdges, d.snapToEdges),
    showNoteCount: bool(r.showNoteCount, d.showNoteCount),
    showAddOnSelection: bool(r.showAddOnSelection, d.showAddOnSelection),
    readerUrl: normalizeServerUrl(str(r.readerUrl, d.readerUrl)),
    // settings stored before profiles existed have none: they belong to "default"
    profile: (typeof r.profile === "string" && normalizeProfile(r.profile)) || d.profile,
  };
}

export function sanitizePos(p: Partial<ButtonPos>): ButtonPos {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return {
    edge: p.edge === "left" || p.edge === "right" ? p.edge : null,
    xRatio: clamp(num(p.xRatio, 1)),
    yRatio: clamp(num(p.yRatio, 1)),
  };
}

/** Browser storage access, injectable for tests. */
export interface KeyValueArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function newIds(): { userId: string; deviceId: string } {
  return { userId: crypto.randomUUID(), deviceId: crypto.randomUUID() };
}

/** Read settings; creates and persists defaults (with fresh ids) when missing. */
export async function loadSettings(
  area: KeyValueArea = chrome.storage.local,
): Promise<ExtSettings> {
  const stored = (await area.get(SETTINGS_KEY))[SETTINGS_KEY];
  const merged = mergeSettings(stored, newIds());
  if (!stored) await area.set({ [SETTINGS_KEY]: merged });
  return merged;
}

export async function saveSettings(
  patch: Partial<ExtSettings>,
  area: KeyValueArea = chrome.storage.local,
): Promise<ExtSettings> {
  const cur = await loadSettings(area);
  const next = mergeSettings({ ...cur, ...patch }, cur);
  await area.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function loadPositions(
  area: KeyValueArea = chrome.storage.local,
): Promise<Record<string, ButtonPos>> {
  const raw = (await area.get(POSITIONS_KEY))[POSITIONS_KEY];
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, ButtonPos> = {};
  for (const [k, v] of Object.entries(raw as Record<string, Partial<ButtonPos>>)) {
    if (v && typeof v === "object") out[k] = sanitizePos(v);
  }
  return out;
}

export async function savePosition(
  host: string,
  pos: ButtonPos | null,
  area: KeyValueArea = chrome.storage.local,
): Promise<void> {
  const all = await loadPositions(area);
  if (pos) all[host] = pos;
  else delete all[host];
  await area.set({ [POSITIONS_KEY]: all });
}
