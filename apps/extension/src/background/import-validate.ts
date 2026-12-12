import {
  DEFAULT_PROFILE,
  isValidProfile,
  MATCH_MODES,
  MAX_BODY_CHARS,
  type Note,
  validateKey,
} from "@wn/shared";
import { isHttpUrl } from "../lib/url-safe.ts";

const isDate = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isNullableDate = (v: unknown): boolean => v === null || v === undefined || isDate(v);
const isStr = (v: unknown): v is string => typeof v === "string";

/**
 * Returns the sanitized note, or null when the entry is malformed. Notes without a profile (exports
 * from before profiles) get `fallbackProfile`; an invalid profile makes the entry invalid.
 */
export function validateImportedNote(
  raw: unknown,
  fallbackProfile: string = DEFAULT_PROFILE,
): Note | null {
  if (!raw || typeof raw !== "object") return null;
  const n = raw as Record<string, unknown>;
  if (!isStr(n.id) || !n.id || n.id.length > 64) return null;
  if (!isStr(n.matchMode) || !(MATCH_MODES as readonly string[]).includes(n.matchMode)) return null;
  if (!isStr(n.matchKey) || validateKey(n.matchMode as Note["matchMode"], n.matchKey)) return null;
  if (!isStr(n.domain) || !isHttpUrl(n.url)) return null;
  if (!isStr(n.body) || n.body.length > MAX_BODY_CHARS) return null;
  if (n.pageTitle !== undefined && !isStr(n.pageTitle)) return null;
  if (!Array.isArray(n.tags) || !n.tags.every(isStr)) return null;
  if (typeof n.isTodo !== "boolean" || typeof n.isDone !== "boolean") return null;
  if (!isDate(n.createdAt) || !isDate(n.updatedAt)) return null;
  if (!isNullableDate(n.remindAt) || !isNullableDate(n.expiresAt) || !isNullableDate(n.deletedAt))
    return null;
  if (typeof n.version !== "number" || !Number.isInteger(n.version) || n.version < 1) return null;
  if (!isStr(n.deviceId)) return null;
  if (n.anchor != null && typeof n.anchor !== "object") return null;
  if (n.profile != null && n.profile !== "" && !(isStr(n.profile) && isValidProfile(n.profile)))
    return null;
  return {
    ...(n as unknown as Note),
    pageTitle: (n.pageTitle as string | undefined) ?? "",
    anchor: (n.anchor as Note["anchor"]) ?? null,
    remindAt: (n.remindAt as string | null | undefined) ?? null,
    expiresAt: (n.expiresAt as string | null | undefined) ?? null,
    deletedAt: (n.deletedAt as string | null | undefined) ?? null,
    seq: typeof n.seq === "number" ? n.seq : null,
    profile: isStr(n.profile) && n.profile ? n.profile : fallbackProfile,
  };
}
